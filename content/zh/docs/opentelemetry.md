---
title: OpenTelemetry
description: "在 Rapira 中配置原生 OpenTelemetry OTLP 链路追踪导出：[otel] 设置、OTEL_* 环境变量、W3C 上下文传播、PHP span 导出以及可观测性提供商。"
---

Rapira 内置基于官方 OpenTelemetry Rust SDK（`0.33.1`）构建的原生 OpenTelemetry 分布式链路追踪。单个共享的异步 `BatchSpanProcessor` 通过 OTLP（`http/protobuf`、`http/json` 或 `grpc`）为 HTTP、gRPC、gRPC-Web、Connect 以及 PHP 的 `Rapira\OpenTelemetry\export_span()` 调用导出链路追踪数据。

OpenTelemetry 默认处于禁用状态，具有零运行时开销。使用单个共享宿主导出器可避免每个 worker 加载 PHP APM 扩展带来的内存开销，并消除 PHP worker 中的阻塞套接字 I/O。

> [!NOTE]
> 原生 OpenTelemetry 追踪在 Rapira `v0.11.0` 及更高版本中可用。

## 启用 OpenTelemetry {#enabling}

在 `rapira.toml` 中与 `[http]` 或 `[grpc]` 并列添加 `[otel]`：

```toml
[http]
listen = "127.0.0.1:8000"

[http.pool]
entrypoint = "index.php"

[otel]
endpoint = "http://127.0.0.1:4318"
protocol = "http/protobuf"
service_name = "my-php-app"
```

仅包含 `[otel]` 的配置文件会在启动时失败；请在同一文件中配置 `[http]` 或 `[grpc]`。有关 TOML 模式定义，请参阅[`[otel]` 小节](/zh/docs/configuration/#otel)。

Rapira 在启动时按以下规则启用或禁用 OpenTelemetry：

- **显式停用：**即使存在 `[otel]`，设置 `OTEL_SDK_DISABLED=true` 或 `OTEL_TRACES_EXPORTER=none` 也会禁用 OpenTelemetry。`OTEL_SDK_DISABLED` 的有效值（ASCII 不区分大小写）为 `"true"` 或 `"false"`，`OTEL_TRACES_EXPORTER` 的有效值为 `"otlp"` 或 `"none"`；任何其他非空白值都会导致启动失败。
- **存在 TOML 配置节：**添加 `[otel]`（即使是空的 `[otel]` 表）即会启用 OpenTelemetry，除非停用变量将其禁用。
- **环境变量启用：**未配置 `[otel]` 时，将 `OTEL_TRACES_EXPORTER=otlp`、`OTEL_EXPORTER_OTLP_TRACES_ENDPOINT` 或 `OTEL_EXPORTER_OTLP_ENDPOINT` 设为非空白值即可启用 OpenTelemetry。
- **默认关闭：**当 `[otel]` 和上述启用环境变量均不存在时，OpenTelemetry 保持禁用状态，传入的追踪请求头会原样传递给 PHP。

## 配置与 `OTEL_*` 环境变量 {#configuration}

`[otel]` 表仅接受四个键：`endpoint`、`protocol`、`service_name` 和 `[otel.headers]`。Rapira 在启动时会拒绝 `[otel]` 下的任何未知键。采样、批处理、压缩、导出超时、span 限制和资源属性请通过标准 `OTEL_*` 环境变量进行配置。

`rapira.toml` 中的值与环境变量按以下方式交互：

- **端点：**`otel.endpoint` 会覆盖 `OTEL_EXPORTER_OTLP_TRACES_ENDPOINT` 和 `OTEL_EXPORTER_OTLP_ENDPOINT`。
- **协议：**`otel.protocol` 会覆盖 `OTEL_EXPORTER_OTLP_TRACES_PROTOCOL` 和 `OTEL_EXPORTER_OTLP_PROTOCOL`。支持的值为 `"http/protobuf"`（默认）、`"http/json"` 和 `"grpc"`。
- **服务名称：**`otel.service_name` 会覆盖 `OTEL_SERVICE_NAME` 以及 `OTEL_RESOURCE_ATTRIBUTES` 中的 `service.name`。当这三者均未设置时，SDK 会将 `service.name` 设为 `unknown_service:<executable>`（通常为 `unknown_service:rapira`）。当未设置 `otel.service_name` 且 `OTEL_SERVICE_NAME` 与 `OTEL_RESOURCE_ATTRIBUTES` 同时设置了 `service.name` 时，在 OpenTelemetry Rust SDK `0.33.1` 中以 `OTEL_RESOURCE_ATTRIBUTES` 为准。
- **请求头：**`[otel.headers]` 会与 `OTEL_EXPORTER_OTLP_TRACES_HEADERS`（若未设置 `OTEL_EXPORTER_OTLP_TRACES_HEADERS`，则为 `OTEL_EXPORTER_OTLP_HEADERS`）合并。当两者设置了相同的请求头名称时，环境变量会覆盖 `[otel.headers]`。

`rapira.toml` 中的 `otel.endpoint` 需要一个带主机名的 `http://` 或 `https://` URL。对于 `http/protobuf` 和 `http/json`，Rapira 仅在 URL 路径为空或 `/` 时追加 `/v1/traces`；非根路径保持不变。对于 `grpc`，当查询参数和片段为空时，Rapira 会移除末尾的 `/`。

当未设置 `otel.endpoint` 时，`OTEL_EXPORTER_OTLP_TRACES_ENDPOINT` 原样使用其完整 URL，而 `OTEL_EXPORTER_OTLP_ENDPOINT` 在使用 HTTP 协议时会追加 `/v1/traces`。当未配置任何端点时，SDK 对 HTTP 默认使用 `http://localhost:4318/v1/traces`，对 gRPC 默认使用 `http://localhost:4317`。

HTTP 导出器使用系统证书存储对 `https://` 端点启用 TLS，并对 `http://` 端点使用明文 TCP。对于 `grpc`，Rapira 始终使用系统证书存储对 `https://` 端点启用 TLS。对于无协议方案的环境变量端点，除非生效的 `INSECURE` 变量为 `"true"`，否则 Rapira 会启用 TLS：只要设置了 `OTEL_EXPORTER_OTLP_TRACES_INSECURE`（即使为空或 `"false"`），它就会覆盖 `OTEL_EXPORTER_OTLP_INSECURE`。明文 `http://` gRPC 端点、`unix:` 或 `unix://` 环境变量端点以及默认的 `http://localhost:4317` 不使用 TLS。Rapira 不读取 `OTEL_EXPORTER_OTLP_CERTIFICATE`、`OTEL_EXPORTER_OTLP_CLIENT_CERTIFICATE` 或 `OTEL_EXPORTER_OTLP_CLIENT_KEY`；请将私有根 CA 添加到操作系统信任存储中。

特定于信号的 `OTEL_EXPORTER_OTLP_TRACES_*` 变量会覆盖通用的 `OTEL_EXPORTER_OTLP_*` 变量：

| 变量 | 默认值 | 含义 |
| --- | --- | --- |
| `OTEL_SDK_DISABLED` | `false` | 设为 `"true"` 时，即使存在 `[otel]` 也会禁用 OpenTelemetry。 |
| `OTEL_TRACES_EXPORTER` | 未设置 | 设为 `"otlp"` 可在没有 `[otel]` 时启用，设为 `"none"` 可禁用。 |
| `OTEL_EXPORTER_OTLP_ENDPOINT` / `OTEL_EXPORTER_OTLP_TRACES_ENDPOINT` | `http://localhost:4318/v1/traces`（`http/*`），`http://localhost:4317`（`grpc`） | 未设置 `otel.endpoint` 时的基础或信号专用收集器 URL。 |
| `OTEL_EXPORTER_OTLP_PROTOCOL` / `OTEL_EXPORTER_OTLP_TRACES_PROTOCOL` | `"http/protobuf"` | 未设置 `otel.protocol` 时的传输协议（`"http/protobuf"`、`"http/json"` 或 `"grpc"`）。 |
| `OTEL_EXPORTER_OTLP_HEADERS` / `OTEL_EXPORTER_OTLP_TRACES_HEADERS` | 空 | 以逗号分隔的 `key=value` 元数据头（值经 URL 编码）；同名键会覆盖 `[otel.headers]`。 |
| `OTEL_EXPORTER_OTLP_INSECURE` / `OTEL_EXPORTER_OTLP_TRACES_INSECURE` | `false` | 设为 `"true"` 以禁用无协议方案 `grpc` 环境变量端点的 TLS（只要设置了 `OTEL_EXPORTER_OTLP_TRACES_INSECURE`，就会覆盖 `OTEL_EXPORTER_OTLP_INSECURE`）。 |
| `OTEL_EXPORTER_OTLP_COMPRESSION` / `OTEL_EXPORTER_OTLP_TRACES_COMPRESSION` | 未设置 | 负载压缩方式（`"gzip"`、`"zstd"` 或 `"none"`）。 |
| `OTEL_EXPORTER_OTLP_TIMEOUT` / `OTEL_EXPORTER_OTLP_TRACES_TIMEOUT` | `10000` | OTLP 导出 HTTP 或 gRPC 请求超时时间（毫秒）。 |
| `OTEL_SERVICE_NAME` | 未设置 | 未设置 `otel.service_name` 时设置 `service.name`。 |
| `OTEL_RESOURCE_ATTRIBUTES` | 未设置 | 以逗号分隔的 `key=value` 资源属性，例如 `deployment.environment.name=production`。 |
| `OTEL_TRACES_SAMPLER` | `"parentbased_always_on"` | 精确区分大小写的采样器：`always_on`、`always_off`、`traceidratio`、`parentbased_always_on`、`parentbased_always_off` 或 `parentbased_traceidratio`。 |
| `OTEL_TRACES_SAMPLER_ARG` | `1.0` | `traceidratio` 和 `parentbased_traceidratio` 的采样概率（`0.0` 到 `1.0`）。 |
| `OTEL_BSP_SCHEDULE_DELAY` | `5000` | 导出批次前的最大延迟时间（毫秒）。 |
| `OTEL_BSP_MAX_QUEUE_SIZE` | `2048` | `BatchSpanProcessor` 丢弃新 span 前可在内存中排队的最大 span 数。 |
| `OTEL_BSP_MAX_EXPORT_BATCH_SIZE` | `512` | 单次导出批次发送的最大 span 数（受限于 `OTEL_BSP_MAX_QUEUE_SIZE`）。 |
| `OTEL_BSP_EXPORT_TIMEOUT` | `30000` | 批处理器的导出截止时间（毫秒）。 |
| `OTEL_BSP_MAX_CONCURRENT_EXPORTS` | `1` | `BatchSpanProcessor` 中的最大并发异步导出任务数。 |
| `OTEL_SPAN_ATTRIBUTE_COUNT_LIMIT` | `128` | 每个宿主 HTTP 或 gRPC span 记录的最大属性数。 |
| `OTEL_SPAN_EVENT_COUNT_LIMIT` | `128` | 每个宿主 span 记录的最大事件数。 |
| `OTEL_SPAN_LINK_COUNT_LIMIT` | `128` | 每个宿主 span 记录的最大链接数。 |

请在启动 `rapira serve` 前于服务器进程环境中设置 `OTEL_*` 变量。不要将它们放在 `[http.pool.env]` 或 `[grpc.pool.env]` 中，因为宿主运行时会在 worker 线程池启动前读取这些变量：

{{< code-group >}}
{{< code-tab label="Linux / macOS" >}}
```bash
OTEL_TRACES_SAMPLER=parentbased_traceidratio \
OTEL_TRACES_SAMPLER_ARG=0.1 \
OTEL_EXPORTER_OTLP_COMPRESSION=gzip \
OTEL_RESOURCE_ATTRIBUTES=deployment.environment.name=production,service.version=1.4.0 \
rapira serve rapira.toml
```
{{< /code-tab >}}
{{< code-tab label="Windows" >}}
```powershell
$env:OTEL_TRACES_SAMPLER = "parentbased_traceidratio"
$env:OTEL_TRACES_SAMPLER_ARG = "0.1"
$env:OTEL_EXPORTER_OTLP_COMPRESSION = "gzip"
$env:OTEL_RESOURCE_ATTRIBUTES = "deployment.environment.name=production,service.version=1.4.0"
rapira serve rapira.toml
```
{{< /code-tab >}}
{{< /code-group >}}

### 追踪采样 {#sampling}

在服务器环境中设置 `OTEL_TRACES_SAMPLER`，以控制 Rapira 记录和导出哪些请求。未设置或值无法识别时，OpenTelemetry Rust SDK `0.33.1` 默认使用 `parentbased_always_on`。

| 采样器 | 传入的 `traceparent` | 根请求（无 `traceparent`） | 行为 |
| --- | --- | --- | --- |
| `parentbased_always_on`（默认） | 遵循 `-01` 或 `-00` | 采样 `100%` | 记录已采样的追踪，并在传出的 `traceparent` 中写入 `-01` 或 `-00`。 |
| `parentbased_always_off` | 遵循 `-01` 或 `-00` | 记录 `0%` | 仅记录携带已采样（`-01`）远程父上下文的请求。 |
| `parentbased_traceidratio` | 遵循 `-01` 或 `-00` | 按 `OTEL_TRACES_SAMPLER_ARG` 比例采样 | 按固定比例采样根请求（例如 `0.1` 表示 `10%`）。 |
| `always_on` | 忽略父标志 | 采样 `100%` | 记录并导出 `100%` 的 span 并写入 `-01`，即使传入请求头为 `-00`。 |
| `always_off` | 忽略父标志 | 记录 `0%` | 跳过 span 属性记录和 OTLP 导出，但仍会生成 ID 并在传出的 `traceparent` 中写入 `-00`。 |
| `traceidratio` | 忽略父标志 | 按 `OTEL_TRACES_SAMPLER_ARG` 比例采样 | 按 trace ID 以固定比例采样所有请求，忽略传入的父标志。 |

`always_on` 会产生最高的 CPU 和 OTLP 导出负载，因为 Rapira 会记录并导出每一个 span。`always_off` 不记录宿主 span（`RapiraSpanExporter` 配合 `ParentBased` 会丢弃未采样的父级，而直接调用 `Rapira\OpenTelemetry\export_span()` 会绕过宿主采样），因此在生产中使用比例采样（例如 `parentbased_traceidratio` 配合 `OTEL_TRACES_SAMPLER_ARG=0.1`）会将开销保持在这两者之间。如果未设置或设置了无效的 `OTEL_TRACES_SAMPLER_ARG`，比例采样器会回退到 `1.0`（`100%`）。

## 可观测性提供商 {#providers}

请配置 Rapira 原生 OTLP 导出器，而不要加载厂商 PHP `.so` 扩展（例如 `newrelic.so` 或 `ddtrace.so`）。单个宿主 `BatchSpanProcessor` 会在服务器 I/O 运行时上异步发送批次数据。这种设计避免了每个 worker 加载扩展的内存开销，并防止在 PHP worker 线程内因连接收集器套接字而发生阻塞 I/O。

> [!TIP]
> 请从密钥管理器通过 `OTEL_EXPORTER_OTLP_HEADERS` 或 `OTEL_EXPORTER_OTLP_TRACES_HEADERS` 传入 API 密钥，不要将密钥保存在 `rapira.toml` 中。

### OpenTelemetry Collector {#provider-otel-collector}

通过 `http/protobuf`（端口 `4318`）或 `grpc`（端口 `4317`）将 Rapira 指向本地或 sidecar OpenTelemetry Collector：

```toml
[otel]
endpoint = "http://127.0.0.1:4318"
protocol = "http/protobuf"
service_name = "my-php-app"
```

若要在明文 TCP 上使用 `grpc`，请设置 `endpoint = "http://127.0.0.1:4317"` 和 `protocol = "grpc"`。OpenTelemetry Collector `v0.104.0` 及更新版本默认绑定 `localhost`。在另一个容器或 Pod 中运行 Collector 时，请将其 `otlp` receiver 配置为绑定 `0.0.0.0:4318` 或 `0.0.0.0:4317`。

### New Relic {#provider-new-relic}

New Relic 通过 `https://otlp.nr-data.net`（美国）或 `https://otlp.eu01.nr-data.net`（欧洲）上的 HTTPS 接收 OTLP 数据，并需要 `api-key` 请求头。在公网上使用 `http/protobuf`，或在端口 `443` 或 `4317` 上使用 `grpc`：

```toml
[otel]
endpoint = "https://otlp.nr-data.net"
protocol = "http/protobuf"
service_name = "my-php-app"

# 或者将 api-key 放在 OTEL_EXPORTER_OTLP_HEADERS 中，而非 [otel.headers]。
# [otel.headers]
# api-key = "<NEW_RELIC_LICENSE_KEY>"
```

在 `OTEL_EXPORTER_OTLP_HEADERS` 中传入你的 New Relic Ingest License 密钥来启动服务器：

{{< code-group >}}
{{< code-tab label="Linux / macOS" >}}
```bash
OTEL_EXPORTER_OTLP_HEADERS="api-key=<NEW_RELIC_LICENSE_KEY>" \
rapira serve rapira.toml
```
{{< /code-tab >}}
{{< code-tab label="Windows" >}}
```powershell
$env:OTEL_EXPORTER_OTLP_HEADERS = "api-key=<NEW_RELIC_LICENSE_KEY>"
rapira serve rapira.toml
```
{{< /code-tab >}}
{{< /code-group >}}

如果在未配置 `[otel].endpoint` 的情况下配置了 `OTEL_EXPORTER_OTLP_TRACES_ENDPOINT`，请包含 `/v1/traces`（例如 `https://otlp.nr-data.net/v1/traces`）。

### Datadog {#provider-datadog}

通过 `http/protobuf`（`http://127.0.0.1:4318`）或 `grpc`（`http://127.0.0.1:4317`）将 OTLP 链路追踪发送到本地 Datadog Agent（需要在 `datadog.yaml` 中配置 `otlp_config.receiver.protocols`）。

Datadog OTLP 直连接收端点仅支持 `http/protobuf` 和 `http/json`（不支持 `grpc`）。请配置你的 Datadog 站点 URL 并传入 `dd-api-key` 请求头：

```toml
[otel]
endpoint = "https://otlp.datadoghq.com"
protocol = "http/protobuf"
service_name = "my-php-app"
```

{{< code-group >}}
{{< code-tab label="Linux / macOS" >}}
```bash
OTEL_EXPORTER_OTLP_HEADERS="dd-api-key=<DATADOG_API_KEY>" \
rapira serve rapira.toml
```
{{< /code-tab >}}
{{< code-tab label="Windows" >}}
```powershell
$env:OTEL_EXPORTER_OTLP_HEADERS = "dd-api-key=<DATADOG_API_KEY>"
rapira serve rapira.toml
```
{{< /code-tab >}}
{{< /code-group >}}

请使用对应 Datadog 站点的基础 URL：`https://otlp.datadoghq.com`（US1）、`https://otlp.us3.datadoghq.com`（US3）、`https://otlp.us5.datadoghq.com`（US5）、`https://otlp.datadoghq.eu`（EU1）或 `https://otlp.ap1.datadoghq.com`（AP1）。如果希望 Datadog 直连接收端点计算链路追踪指标，请在 `OTEL_EXPORTER_OTLP_HEADERS` 中追加 `,compute_stats=true`（例如 `OTEL_EXPORTER_OTLP_HEADERS="dd-api-key=<DATADOG_API_KEY>,compute_stats=true"`）。

### Honeycomb {#provider-honeycomb}

Honeycomb 通过 `https://api.honeycomb.io`（美国）或 `https://api.eu1.honeycomb.io`（欧洲）接收 `http/protobuf` 或 `grpc`，并需要 `x-honeycomb-team` 请求头：

```toml
[otel]
endpoint = "https://api.honeycomb.io"
protocol = "http/protobuf"
service_name = "my-php-app"
```

{{< code-group >}}
{{< code-tab label="Linux / macOS" >}}
```bash
OTEL_EXPORTER_OTLP_HEADERS="x-honeycomb-team=<HONEYCOMB_API_KEY>" \
rapira serve rapira.toml
```
{{< /code-tab >}}
{{< code-tab label="Windows" >}}
```powershell
$env:OTEL_EXPORTER_OTLP_HEADERS = "x-honeycomb-team=<HONEYCOMB_API_KEY>"
rapira serve rapira.toml
```
{{< /code-tab >}}
{{< /code-group >}}

新版 Honeycomb Environments 使用 `service.name` 路由链路追踪。若使用 `grpc`，请设置 `endpoint = "https://api.honeycomb.io:443"` 和 `protocol = "grpc"`。Classic 账号还需要 `x-honeycomb-dataset` 请求头。

### Grafana Cloud 与 Tempo {#provider-grafana-cloud}

Grafana Cloud 的直连 OTLP 网关通过 HTTPS 接收 `http/protobuf`（若需通过 `grpc` 导出，请在本地运行 Grafana Alloy 或 OpenTelemetry Collector）。Rapira 仅在 URL 路径为空或 `/` 时向 `otel.endpoint` 追加 `/v1/traces`。请在 `rapira.toml` 的 `/otlp` 后包含 `/v1/traces`：

```toml
[otel]
endpoint = "https://otlp-gateway-prod-us-central-0.grafana.net/otlp/v1/traces"
protocol = "http/protobuf"
service_name = "my-php-app"
```

将 `prod-us-central-0` 替换为你的 Grafana Cloud stack 区域。在 `OTEL_EXPORTER_OTLP_HEADERS` 中传入 `Basic%20<base64(instance_id:api_token)>`：

{{< code-group >}}
{{< code-tab label="Linux / macOS" >}}
```bash
OTEL_EXPORTER_OTLP_HEADERS="Authorization=Basic%20$(printf '%s:%s' '<INSTANCE_ID>' '<API_TOKEN>' | base64 | tr -d '\n')" \
rapira serve rapira.toml
```
{{< /code-tab >}}
{{< code-tab label="Windows" >}}
```powershell
$pair = "<INSTANCE_ID>:<API_TOKEN>"
$b64 = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($pair))
$env:OTEL_EXPORTER_OTLP_HEADERS = "Authorization=Basic%20$b64"
rapira serve rapira.toml
```
{{< /code-tab >}}
{{< /code-group >}}

如果省略 `otel.endpoint` 并将 `OTEL_EXPORTER_OTLP_ENDPOINT` 设为 `https://otlp-gateway-prod-us-central-0.grafana.net/otlp`，导出器会自动追加 `/v1/traces`。对于自托管 Tempo，请将 `endpoint` 指向你的 Tempo 或 Collector OTLP 监听器（HTTP 使用 `4318`，gRPC 使用 `4317`）。

### Jaeger {#provider-jaeger}

Jaeger v2 原生在端口 `4318`（`http/protobuf` 或 `http/json`）和端口 `4317`（`grpc`）接收 OTLP：

```toml
[otel]
endpoint = "http://127.0.0.1:4317"
protocol = "grpc"
service_name = "my-php-app"
```

## 宿主服务端 span 与 W3C 上下文传播 {#host-spans}

启用 OpenTelemetry 后，Rapira 会提取传入的 W3C `traceparent` 和 `tracestate` 请求头。宿主在作用域 `rapira` 下启动一个 `SpanKind::Server` span（Semantic Conventions `1.42.0`）。

在调用 PHP 前，Rapira 会将任何传入的 `traceparent` 请求头替换为当前的宿主 span 上下文（已采样时为 `00-<trace_id>-<host_span_id>-01`，未采样时为 `-00`）。客户端的 `tracestate` 和 `baggage` 请求头会原样透传。未采样的请求会跳过 span 属性记录与导出，但仍会转发带有 `-00` 的 `traceparent` 请求头。禁用 OpenTelemetry 时，客户端请求头会原封不动地传递给 PHP。

在 PHP 中按线程池模式读取传播后的请求头：

| 协议 / 模式 | `traceparent` | `tracestate` / `baggage` |
| --- | --- | --- |
| HTTP Classic 与 Worker | `$_SERVER['HTTP_TRACEPARENT']` | `$_SERVER['HTTP_TRACESTATE']`、`$_SERVER['HTTP_BAGGAGE']` |
| HTTP Dispatcher | `$exchange->getRequest()->headers['traceparent'][0]` | `$exchange->getRequest()->headers['tracestate']`、`$exchange->getRequest()->headers['baggage']` |
| gRPC / gRPC-Web / Connect | `$call->getContext()->metadata->values('traceparent')[0]` | `$call->getContext()->metadata->values('tracestate')`、`$call->getContext()->metadata->values('baggage')` |

### HTTP 服务端 span {#http-spans}

Rapira 会为每个已解析的 HTTP 请求创建服务端 span，包括 `[http.static]` 响应以及宿主级别的 `400`、`408`、`413`、`500`、`502` 和 `503` 拒绝响应。Rapira 不会追踪在 HTTP 解析前被拒绝的无法解析网络字节，也不会追踪 `[observability]` 请求（`/metrics`、`/livez`、`/readyz`）。

span 名称为规范 HTTP 方法（`GET`、`HEAD`、`POST`、`PUT`、`DELETE`、`CONNECT`、`OPTIONS`、`TRACE`、`PATCH` 或 `QUERY`），其他方法则为 `"HTTP"`。记录的属性包括 `http.request.method`、`http.request.method_original`（用于非规范方法）、`http.response.status_code`、`url.scheme`、`url.path`、`url.query` 和 `network.protocol.version`。Rapira 还会记录 `server.address`、`server.port`、`client.address`、`client.port`（Unix 套接字下省略）以及 `user_agent.original`。Rapira 会原样导出 `url.query`，不进行脱敏处理且不提供禁用开关，因此请勿将机密信息放入查询字符串中，或在 OpenTelemetry Collector 中对其进行脱敏清理。

状态码为 `500` 到 `599` 的响应会将 `error.type` 设为状态码字符串，并将 span 状态标记为 `Error`。状态码为 `100` 到 `499` 的响应使 span 状态保持为 `Unset`。连接、流和写入失败会将 span 以 `Error` 状态结束，并将 `error.type` 设为 `stream_aborted`、`write_timeout`、`response_write_error`、`connection_replaced`、`connection_closed` 或 `client_disconnected`。

### gRPC、gRPC-Web 与 Connect 服务端 span {#grpc-spans}

Rapira 会为分派到 PHP 的每次一元调用和服务端流式调用创建服务端 span。Rapira 不会追踪 `grpc.health.v1.Health`、反射服务（`grpc.reflection.v1` 和 `v1alpha`）、未知路径、拦截器拒绝（例如 `[grpc.auth]`）或不支持的流式调用。

span 名称为去掉前导斜杠的 `rpc.method`（例如 `example.v1.Echo/Echo`）。记录的属性为 `rpc.system.name`（gRPC 和 gRPC-Web 为 `"grpc"`，Connect 为 `"connectrpc"`）、`rpc.method` 和 `rpc.response.status_code`。使用 TCP 时，Rapira 还会记录 `server.address`、`server.port`、`client.address` 和 `client.port`。

错误码 `Unknown`、`DeadlineExceeded`、`Unimplemented`、`Internal`、`Unavailable` 和 `DataLoss` 会设置 `error.type` 并将 span 状态标记为 `Error`。`OK` 和客户端错误码（`Canceled`、`InvalidArgument`、`NotFound`、`AlreadyExists`、`PermissionDenied`、`ResourceExhausted`、`FailedPrecondition`、`Aborted`、`OutOfRange`、`Unauthenticated`）使 span 状态保持为 `Unset`。当客户端在完成前断开连接时，如果调用截止时间已过，Rapira 会以 `DEADLINE_EXCEEDED`（状态 `Error`）结束 span；否则以 `CANCELLED`（`Unset`）结束。

## 导出 PHP span {#php-api}

安装 [`rapira/opentelemetry`](https://github.com/rapira-rs/sdk-php)，将官方 OpenTelemetry PHP SDK（`open-telemetry/sdk`）接入宿主 `BatchSpanProcessor`：

```bash
composer require rapira/opentelemetry
```

若需通过环境变量自动配置 OpenTelemetry PHP SDK，请在 `rapira.toml` 的 `[http.pool.env]` 或 `[grpc.pool.env]` 中启用 SDK 自动加载：

```toml
[http.pool.env]
OTEL_PHP_AUTOLOAD_ENABLED = "true"
OTEL_TRACES_EXPORTER = "rapira"
OTEL_PHP_TRACES_PROCESSOR = "simple"
OTEL_PROPAGATORS = "tracecontext,baggage"
OTEL_TRACES_SAMPLER = "parentbased_always_on"
OTEL_METRICS_EXPORTER = "none"
OTEL_LOGS_EXPORTER = "none"
```

worker 会继承宿主的 `OTEL_*` 环境变量。请固定 `OTEL_TRACES_EXPORTER = "rapira"`，防止 SDK 绕过宿主直接向 OTLP 发送 span。请固定 `OTEL_PROPAGATORS = "tracecontext,baggage"`，使 PHP 读取宿主的 `traceparent` 而不是 `none`、`b3` 或 `jaeger`。请固定 `OTEL_TRACES_SAMPLER = "parentbased_always_on"`，避免宿主的 `traceidratio` 采样器对 PHP 链路进行二次采样。`OTEL_SERVICE_NAME` 和 `OTEL_RESOURCE_ATTRIBUTES` 在 PHP 侧无效，因为 `Resource` 由宿主控制。`OTEL_SDK_DISABLED=true` 同样会关闭 PHP 追踪，而 span 与属性限制（`OTEL_SPAN_*`、`OTEL_ATTRIBUTE_*`）可安全继承。

Worker 进程池中的 `[*.pool.env]` 变量仅作用于 PHP worker，不会覆盖 Rust 宿主进程上的 `OTEL_TRACES_EXPORTER`。SDK 自动加载仅负责初始化 OpenTelemetry SDK。若需自动采集框架或数据库 span，请安装 `opentelemetry` ZTS 扩展（请参阅 [PHP 扩展](/zh/docs/php-extensions/)）以及对应的 `open-telemetry/opentelemetry-auto-*` 扩展包。

> [!WARNING]
> **Worker 模式：在请求循环之前创建 SDK provider**
>
> SDK 在首次使用时创建 provider，并注册一个用于停止它们的 shutdown 函数。在 Worker 模式下，Rapira 会在请求结束时执行处理函数内注册的 [shutdown 函数](/zh/docs/worker/#shutdown-functions)。如果首次使用 SDK 发生在处理函数中，PHP 会在第一个请求之后停止导出 span。请在循环之前调用 `Globals::tracerProvider()`：
>
> ```php
> \OpenTelemetry\API\Globals::tracerProvider();
>
> while (\Rapira\handle_request($handler)) {
> }
> ```

手动埋点应用代码时，请将 `SimpleSpanProcessor` 与 `RapiraSpanExporter` 和 `ParentBased` 配合使用。通过 `HeadersGetter::instance()` 提取传入上下文，它支持 `$_SERVER`（Classic 和 Worker 模式）、`$exchange->getRequest()->headers`（HTTP Dispatcher）、PSR-7 请求头数组以及 `$call->getContext()->metadata`（gRPC）：

```php
<?php

require __DIR__ . '/vendor/autoload.php';

use OpenTelemetry\API\Trace\Propagation\TraceContextPropagator;
use OpenTelemetry\API\Trace\SpanKind;
use OpenTelemetry\SDK\Trace\Sampler\AlwaysOnSampler;
use OpenTelemetry\SDK\Trace\Sampler\ParentBased;
use OpenTelemetry\SDK\Trace\SpanProcessor\SimpleSpanProcessor;
use OpenTelemetry\SDK\Trace\TracerProvider;
use Rapira\Sdk\OpenTelemetry\Propagation\HeadersGetter;
use Rapira\Sdk\OpenTelemetry\RapiraSpanExporter;

$tracerProvider = TracerProvider::builder()
    ->addSpanProcessor(new SimpleSpanProcessor(new RapiraSpanExporter()))
    ->setSampler(new ParentBased(new AlwaysOnSampler()))
    ->build();

$tracer = $tracerProvider->getTracer('app.tracing', '1.0.0');

// 传入 $_SERVER（Classic/Worker）、$exchange->getRequest()->headers（HTTP Dispatcher）
// 或 $call->getContext()->metadata（gRPC / gRPC-Web / Connect）。
$parent = TraceContextPropagator::getInstance()->extract($_SERVER, HeadersGetter::instance());

$span = $tracer->spanBuilder('app.checkout')
    ->setParent($parent)
    ->setSpanKind(SpanKind::KIND_INTERNAL)
    ->setAttribute('order.id', 'ord-42')
    ->setAttribute('tags', ['fast', 'eu'])
    ->startSpan();
$scope = $span->activate();
try {
    // 在此处执行应用逻辑。
    $span->addEvent('payment.authorized', ['provider' => 'stripe']);
} finally {
    $scope->detach();
    $span->end();
}
```

在 PHP 侧，`parentbased_always_on`、`parentbased_always_off` 和 `parentbased_traceidratio` 都会遵循 `traceparent` 中的宿主 `-01` 或 `-00` 决策。请始终使用 `SimpleSpanProcessor`（`OTEL_PHP_TRACES_PROCESSOR=simple`），因为 Rapira 宿主已经在所有 worker 线程之间统一批处理 span。

### 底层运行时 API {#php-low-level-api}

在 `RapiraSpanExporter` 之下，内置的 `Rapira\OpenTelemetry` 扩展 API 提供了一个函数以及七个只读值类型和枚举：

| 符号 | 签名 / 枚举成员 |
| --- | --- |
| `Rapira\OpenTelemetry\export_span` | `export_span(Trace\Span $span): void` |
| `Rapira\OpenTelemetry\Scope` | `new Scope(string $name, ?string $version = null, ?string $schemaUrl = null, array $attributes = [])` |
| `Rapira\OpenTelemetry\Trace\Span` | `new Span(string $traceId, string $spanId, ?string $parentSpanId, string $name, SpanKind $kind, int $startTime, int $endTime, Scope $scope, Status $status = new Status(), array $attributes = [], array $events = [], array $links = [], bool $parentIsRemote = false, string $traceState = '', int $droppedAttributesCount = 0, int $droppedEventsCount = 0, int $droppedLinksCount = 0)` |
| `Rapira\OpenTelemetry\Trace\SpanKind` | `Internal`, `Server`, `Client`, `Producer`, `Consumer` |
| `Rapira\OpenTelemetry\Trace\Status` | `new Status(StatusCode $code = StatusCode::Unset, string $description = '')` |
| `Rapira\OpenTelemetry\Trace\StatusCode` | `Unset`, `Ok`, `Error` |
| `Rapira\OpenTelemetry\Trace\Event` | `new Event(string $name, int $time, array $attributes = [], int $droppedAttributesCount = 0)` |
| `Rapira\OpenTelemetry\Trace\Link` | `new Link(string $traceId, string $spanId, int $traceFlags = 0, bool $isRemote = false, string $traceState = '', array $attributes = [], int $droppedAttributesCount = 0)` |

宿主在规范化和排队 PHP span 时执行以下规则：

- **时间戳：**`$startTime`、`$endTime` 和 `Event::$time` 使用自 Unix 纪元起的整数纳秒。负值会被钳位为 `0`。
- **ID 校验：**`$traceId` 需要 32 位小写十六进制数字，`$spanId` 需要 16 位小写十六进制数字，且均不能全为零。无效或全零的 ID 会导致丢弃该 span、在 `otel` 目标上记录警告并递增 `rapira_otel_spans_dropped_total`。无效或全零的 `$parentSpanId` 会记录警告，并将该 span 转为根 span。无效的 `Link` ID 仅会丢弃该链接（允许全零的链接 ID）。
- **采样与限制：**`export_span()` 直接以已采样标志（`0x01`）提交 span，绕过宿主采样器和 `OTEL_SPAN_*_COUNT_LIMIT`。`RapiraSpanExporter` 和 `ParentBased` 会在调用 `export_span()` 前自动过滤未采样的追踪。Rapira 仅在 `$code === StatusCode::Error` 时导出 `Status::$description`。
- **非阻塞且不抛异常：**PHP 构造函数或 `export_span()` 中的类型不匹配会抛出 `\TypeError`。对于任何 `Span` 对象，`export_span()` 从不阻塞且从不抛出异常。禁用 OpenTelemetry 时，它作为空操作返回。批处理队列已满时，它会丢弃该 span 并递增 `rapira_otel_spans_dropped_total`。
- **属性：**由 `bool`、`int`、`float`（包括混合的 `int` 和 `float`）或 `string` 组成的同构从 0 开始索引的列表会导出为原生 OTLP 数组。关联数组、稀疏数组、嵌套数组或混合类型数组会编码为 JSON 字符串（`NAN`、`INF` 和 `-INF` 会变为字符串）。将属性值设为 `null` 会移除先前具有相同规范化名称的键，且不会递增 `droppedAttributesCount`。对象、资源、循环数组、嵌套深度超过 63 的数组以及节点数超过 65,536 的图会丢弃该属性并递增 `droppedAttributesCount`。无效 UTF-8 字节会转换为 `U+FFFD`。

将 [`rapira_otel.stub.php`](https://github.com/rapira-rs/rapira/blob/main/crates/sapi/rapira_otel.stub.php) 和 [`rapira.stub.php`](https://github.com/rapira-rs/rapira/blob/main/crates/sapi/rapira.stub.php) 添加到项目中即可获得 IDE 自动补全。

## 监控、日志与停机 {#monitoring}

- **已丢弃 span 指标**：当同时启用 `[observability.metrics]` 和 OpenTelemetry 时，`/metrics` 会暴露 `rapira_otel_spans_dropped_total` 计数器（无标签）。它统计因 ID 无效而被拒绝的 PHP span，以及因有界 `BatchSpanProcessor` 队列已满而被丢弃的已采样宿主或 PHP span。请参阅[指标和健康检查](/zh/docs/observability/)。
- **日志目标**：OpenTelemetry 警告（无效的 PHP span ID 和停机刷新超时）以 `warn` 级别记录在 `otel` 目标下。请参阅[日志](/zh/docs/logging/#per-target-overrides)。
- **停机刷新**：PHP worker 停止后，Rapira 会发送队列中的 span，包括最后一个未满的批次。如果队列已满，只有停机线程会等待队列腾出空间。Rapira 会等待所有正在进行的导出完成，最长等到服务器停机期限。`[server].stop_timeout_secs`（默认 `30` 秒）包含排空连接所需的时间。如果在排空连接期间达到期限，Rapira 会直接退出，不再等待导出。

> [!TIP]
> 在高吞吐生产服务中，请设置 `OTEL_TRACES_SAMPLER=parentbased_traceidratio` 和 `OTEL_TRACES_SAMPLER_ARG=0.1`。采样可降低队列满载导致丢弃的风险；请同时在 `/metrics` 上监控 `rapira_otel_spans_dropped_total`。

<section class="faq-section">
<details class="faq-item">
<summary>Rapira 是否通过 OTLP 导出 OpenTelemetry 指标或日志？</summary>
<div class="faq-answer">

不。Rapira 仅通过 OTLP 导出分布式链路追踪。Prometheus 指标请使用 `[observability.metrics]`，stderr 日志请使用 `[log]`。

</div>
</details>
<details class="faq-item">
<summary>使用 SIGUSR2 或 SIGHUP 重载 Rapira 会重新加载 [otel] 配置吗？</summary>
<div class="faq-answer">

不会。重载信号仅回收 PHP worker。修改 `rapira.toml` 中的 `[otel]` 或 `OTEL_*` 环境变量后，请重启 Rapira。

</div>
</details>
<details class="faq-item">
<summary>为什么在 [otel].endpoint 中配置 Grafana Cloud 会返回 404？</summary>
<div class="faq-answer">

Rapira 仅在 URL 路径为空或 `/` 时向 `otel.endpoint` 追加 `/v1/traces`。由于 Grafana Cloud 使用 `/otlp`，请在 `rapira.toml` 中设置 `endpoint = "https://otlp-gateway-prod-<region>.grafana.net/otlp/v1/traces"`，或者不使用 `otel.endpoint` 而改用 `OTEL_EXPORTER_OTLP_ENDPOINT`。

</div>
</details>
</section>
