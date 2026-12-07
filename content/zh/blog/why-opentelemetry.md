---
title: "为什么你的 PHP 应用需要 OpenTelemetry"
date: 2026-12-06
description: "分布式追踪在 PHP 中的重要性、Rapira 如何在无需厂商 APM .so 扩展的情况下导出原生 OTLP 追踪，以及开箱即用的配置和 PHP 示例。"
author: Rapira Team
image: /blog/why-opentelemetry/preview.jpg
imageDark: /blog/why-opentelemetry/preview-dark.jpg
---

日志记录单次故障，指标呈现聚合后的延迟峰值。两者都无法追踪单个请求跨越代理、PHP worker、数据库查询和下游 API 的全过程。OpenTelemetry 分布式追踪通过同一个 W3C `traceparent` 上下文将每一跳连接起来，让你清晰看到耗时分布。

Rapira 基于官方 OpenTelemetry Rust SDK（`0.33.1`）将 OpenTelemetry 追踪直接内置于 Rust 服务器中。追踪默认处于关闭状态且具有零运行时开销，直到你启用 `[otel]` 或设置 `OTEL_*` 环境变量为止。

> [!NOTE]
> 原生 OpenTelemetry 追踪在 Rapira `v0.11.0` 及更高版本中可用。

## 无需厂商 APM `.so` 扩展

在 Rapira 上追踪应用无需单独安装 Datadog（`ddtrace.so`）或 New Relic（`newrelic.so`）PHP 扩展。在 `rapira.toml` 中启用 `[otel]`，即可发送标准 OTLP 追踪数据（`http/protobuf`、`http/json` 或 `grpc`）。数据可直接导出至 Datadog、New Relic、Honeycomb、Grafana Cloud、Jaeger 或 OpenTelemetry Collector。

- **零 PHP ABI 耦合与更低内存占用**：一个共享的 Rust `BatchSpanProcessor` 服务所有 HTTP 和 gRPC worker 线程，PHP 升级时无需为每个 worker 加载或重新编译 ZTS `.so` 扩展。
- **PHP worker 中无阻塞式 socket I/O**：PHP 线程专注于处理请求，而 Rust I/O 运行时负责异步批处理并导出 span。
- **无厂商锁定**：只需更新 `endpoint` 和一个请求头即可切换可观测性后端，无需改动 PHP 代码或容器构建。
- **实测低开销**：在绑定核心的 4 worker HTTP dispatcher 基准测试中（关闭追踪时为 `582,876 req/s`），使用 `OTEL_TRACES_SAMPLER=always_off`（记录 `0%`）时宿主 span 带来 `2.42%` 的吞吐量开销。最坏情况下的 `100%` 采样（`always_on`）增加 `4.20%`，而比例采样位于这两者之间。

## 在 `rapira.toml` 中配置 `[otel]`

在 `rapira.toml` 的 `[http]` 或 `[grpc]` 旁添加 `[otel]`：

```toml
[http]
listen = "127.0.0.1:8000"

[http.pool]
entrypoint = "index.php"

[otel]
endpoint = "http://127.0.0.1:4318"
protocol = "http/protobuf"
service_name = "orders-api"
```

`[otel]` 配置节仅接受四个键：`endpoint`、`protocol`（`"http/protobuf"`、`"http/json"` 或 `"grpc"`）、`service_name` 和 `[otel.headers]`。标准的 `OTEL_*` 环境变量用于配置采样（`OTEL_TRACES_SAMPLER`、`OTEL_TRACES_SAMPLER_ARG`）、批处理（`OTEL_BSP_*`）、压缩（`OTEL_EXPORTER_OTLP_COMPRESSION`）以及请求头（`OTEL_EXPORTER_OTLP_HEADERS`，它会与 `[otel.headers]` 合并并覆盖其中匹配的键）。

启用 OpenTelemetry 后，Rapira 会自动为 HTTP、gRPC、gRPC-Web 和 Connect 请求创建 `SpanKind::Server` span。宿主会使用自身的 span 上下文替换传入的 `traceparent`（采样时为 `-01`，未采样时为 `-00`），同时保留 `tracestate` 和 `baggage`。

## 将追踪数据发送到 Datadog、New Relic 和 OTLP 收集器

将 `[otel]` 指向你的收集器或厂商 OTLP 端点。从密钥管理器向 `OTEL_EXPORTER_OTLP_HEADERS` 传入凭据。

### Datadog

Datadog 直接 OTLP 摄取仅支持 `http/protobuf` 和 `http/json`（如需使用 `grpc`，请指向本地 `http://127.0.0.1:4317` 上的 Datadog Agent）。设置站点基础 URL 并传入 `dd-api-key`：

```toml
[otel]
endpoint = "https://otlp.datadoghq.com"   # EU1 使用 otlp.datadoghq.eu，或使用 otlp.us3/us5/ap1.datadoghq.com。
protocol = "http/protobuf"
service_name = "orders-api"
```

```bash
OTEL_EXPORTER_OTLP_HEADERS="dd-api-key=<DATADOG_API_KEY>" \
rapira serve rapira.toml
```

如果希望 Datadog 直接摄取生成追踪指标，请在 `OTEL_EXPORTER_OTLP_HEADERS` 中添加 `,compute_stats=true`（例如 `OTEL_EXPORTER_OTLP_HEADERS="dd-api-key=<DATADOG_API_KEY>,compute_stats=true"`）。

### New Relic

New Relic 在 `https://otlp.nr-data.net`（美国）或 `https://otlp.eu01.nr-data.net`（欧洲）上接受 `http/protobuf`（建议在公网环境下使用）和 `grpc`，并附带 `api-key` 请求头：

```toml
[otel]
endpoint = "https://otlp.nr-data.net"
protocol = "http/protobuf"
service_name = "orders-api"
```

```bash
OTEL_EXPORTER_OTLP_HEADERS="api-key=<NEW_RELIC_LICENSE_KEY>" \
rapira serve rapira.toml
```

### OpenTelemetry Collector、Jaeger、Honeycomb 与 Grafana Cloud

对于本地 OpenTelemetry Collector 或 Jaeger v2，请设置 `endpoint = "http://127.0.0.1:4318"` 和 `protocol = "http/protobuf"`。使用 `protocol = "grpc"` 导出时，请改用 `http://127.0.0.1:4317`。

- **Honeycomb**：使用 `endpoint = "https://api.honeycomb.io"`（欧洲区域使用 `https://api.eu1.honeycomb.io`），并设置 `OTEL_EXPORTER_OTLP_HEADERS="x-honeycomb-team=<HONEYCOMB_API_KEY>"`。
- **Grafana Cloud**：使用 `http/protobuf`，设置 `endpoint = "https://otlp-gateway-prod-<region>.grafana.net/otlp/v1/traces"` 和 `OTEL_EXPORTER_OTLP_HEADERS="Authorization=Basic%20<base64(instance_id:api_token)>"`。请保留 `/v1/traces`，因为 Rapira 仅在 TOML 路径为空或 `/` 时才会自动追加该后缀。

## 控制追踪采样

在服务器环境中设置 `OTEL_TRACES_SAMPLER`，以控制 Rapira 记录和导出的请求比例。未设置时，OpenTelemetry Rust SDK `0.33.1` 默认使用 `parentbased_always_on`：

- **`parentbased_always_on`（默认）**：存在传入 `traceparent` 时遵循其采样标志，对不带 `traceparent` 的根请求进行 `100%` 采样。
- **`always_on`**：记录并导出 `100%` 的 span，在传出的 `traceparent` 中写入 `-01`，并忽略传入的未采样（`-00`）请求头。此模式会产生最高的 CPU 和 OTLP 导出负载。
- **`always_off`**：记录 `0%` 的 span，跳过 span 属性记录和 OTLP 导出。Rapira 仍会生成 trace ID 和 span ID，并在传出的 `traceparent` 中写入 `-00`。
- **`parentbased_traceidratio`**：遵循传入的 `traceparent` 标志，并按 `OTEL_TRACES_SAMPLER_ARG`（`0.0` 到 `1.0`）指定的固定比例采样根请求。例如，`0.1` 会记录 `10%` 的根追踪，使开销保持在 `always_off` 与 `always_on` 之间。

在高流量的生产服务中，启动 Rapira 前请同时添加比例采样、gzip 压缩以及你的服务商请求头：

```bash
OTEL_TRACES_SAMPLER=parentbased_traceidratio \
OTEL_TRACES_SAMPLER_ARG=0.1 \
OTEL_EXPORTER_OTLP_COMPRESSION=gzip \
OTEL_EXPORTER_OTLP_HEADERS="<HEADER_NAME>=<API_KEY>" \
rapira serve rapira.toml
```

## 从 PHP 发出子 span

安装 [`rapira/opentelemetry`](https://github.com/rapira-rs/sdk-php)，将官方 OpenTelemetry PHP SDK 接入 Rapira 宿主：

```bash
composer require rapira/opentelemetry
```

若需通过环境变量自动配置 OpenTelemetry PHP SDK，请在 `[http.pool.env]`（或 `[grpc.pool.env]`）中启用 SDK 自动加载：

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

Worker 进程池环境变量仅作用于 PHP worker，不会覆盖 Rust 宿主进程上的 `OTEL_TRACES_EXPORTER`。请固定 `OTEL_PROPAGATORS` 和 `OTEL_TRACES_SAMPLER`，使 PHP 读取宿主的 `traceparent`，并在宿主使用 `traceidratio` 时避免对链路进行二次采样。SDK 自动加载仅初始化 OpenTelemetry SDK。若需自动生成框架或数据库 span，请安装 `opentelemetry` ZTS 扩展（请参阅 [PHP 扩展](/zh/docs/php-extensions/)）及对应的 `open-telemetry/opentelemetry-auto-*` 软件包。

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

手动创建 span 时，请将 `SimpleSpanProcessor` 与 `RapiraSpanExporter` 和 `ParentBased` 配合使用。使用 `HeadersGetter::instance()` 提取传入的 W3C 上下文，它同时支持 `$_SERVER`（Classic 和 Worker 模式）、`$exchange->getRequest()->headers`（HTTP Dispatcher 模式）和 `$call->getContext()->metadata`（gRPC 模式）：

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

$tracer = $tracerProvider->getTracer('orders.db', '1.0.0');

// 传入 $_SERVER（Classic/Worker）、$exchange->getRequest()->headers（HTTP Dispatcher），
// 或 $call->getContext()->metadata（gRPC / gRPC-Web / Connect）。
$parent = TraceContextPropagator::getInstance()->extract($_SERVER, HeadersGetter::instance());

$span = $tracer->spanBuilder('db.select.orders')
    ->setParent($parent)
    ->setSpanKind(SpanKind::KIND_CLIENT)
    ->setAttribute('db.system.name', 'postgresql')
    ->setAttribute('order.id', 42)
    ->startSpan();
$scope = $span->activate();
try {
    // 在此处执行数据库查询或外部 API 调用。
} finally {
    $scope->detach();
    $span->end();
}
```

`ParentBased` 会自动遵循 `traceparent` 中的宿主采样决策，无需手动解析请求头。`SimpleSpanProcessor` 将已结束且被采样的 span 通过 `RapiraSpanExporter` 交给 `Rapira\OpenTelemetry\export_span()`，该函数永不阻塞也不抛异常（禁用 OpenTelemetry 时为空操作）。如果宿主队列已满或 ID 无效，Rapira 会丢弃该 span 并在 `[observability.metrics]` 上递增 `rapira_otel_spans_dropped_total`。

有关服务器的相关设置，请参阅[配置](/zh/docs/configuration/)、[指标和健康检查](/zh/docs/observability/)和[日志](/zh/docs/logging/)。
