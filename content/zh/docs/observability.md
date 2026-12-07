---
title: 指标和健康检查
description: "[observability] 监听器：/livez、/readyz 和 /metrics 端点、Kubernetes 探针、Prometheus 抓取与指标参考。"
---

`[observability]` 配置节会启动一个专用的非 PHP 线程（`rapira-obs`），基于进程内线程池计数器提供健康探针和 Prometheus 指标。请参阅[进程模型](/zh/docs/process-model)。在 Windows 上，`[observability]` 仅支持 TCP 地址（不支持 `unix:` socket）。

## 启用端点

在 `[http]` 或 `[grpc]` 旁添加 `[observability]` 和至少一个子表（`metrics` 或 `probes`）：

```toml
[http]
listen = "127.0.0.1:8000"

[http.pool]
entrypoint = "index.php"

[observability]
listen = "127.0.0.1:9180"

[observability.metrics]   # GET /metrics

[observability.probes]    # GET /livez 和 GET /readyz
```

两个子表均不接受键。请使用与 `[http]` 和 `[grpc]` 不同的 `listen` 地址。请参阅[`[observability]` 小节](/zh/docs/configuration#observability)。

启动服务器，然后查询各个端点：

{{< code-group >}}
{{< code-tab label="Linux / macOS" >}}
```bash
curl -i http://127.0.0.1:9180/livez
curl -i http://127.0.0.1:9180/readyz
curl http://127.0.0.1:9180/metrics
```
{{< /code-tab >}}
{{< code-tab label="Windows" >}}
```powershell
curl.exe -i http://127.0.0.1:9180/livez
curl.exe -i http://127.0.0.1:9180/readyz
curl.exe http://127.0.0.1:9180/metrics
```
{{< /code-tab >}}
{{< /code-group >}}

监听器事件记录在 `observability` 目标下。请参阅[日志](/zh/docs/logging)。

## 端点

监听器通过明文 HTTP/1.1 仅提供以下端点：

| 请求 | 启用配置 | 状态码 | 响应体 |
| --- | --- | --- | --- |
| `GET /livez` | `[observability.probes]` | 始终为 `200` | `ok` |
| `GET /readyz` | `[observability.probes]` | `200` 或 `503` | `ok`，或每个未就绪线程池一行 `pool <name>: no ready worker` |
| `GET /metrics` | `[observability.metrics]` | `200` | Prometheus 文本格式 |

所有其他方法、未知路径以及未启用子表的路径均返回空响应体 `404`。探针响应使用带尾部换行的 `text/plain; charset=utf-8`；`/metrics` 使用 `text/plain; version=0.0.4; charset=utf-8`。

## 存活与就绪

只要服务器在响应，`/livez` 就会返回 `200`，并在停机时停止。

`/readyz` 检查每个已启用的 PHP 线程池（先 `http`，再 `grpc`）。当线程池中至少有一个 worker 处于 `idle` 或 `active` 状态时即判定为就绪；`starting` 和 `draining` 状态的 worker 不计入。在以下情况下 `/readyz` 返回 `503`：

- worker 仍在启动中（在 Worker 和 Dispatcher 模式下，入口脚本尚未完成引导）。
- 入口脚本启动失败且没有就绪 worker（worker 会按退避延迟重试，一旦引导成功即变为就绪）。
- 线程池中的所有 worker 都在排空。

在重载期间，当线程池中的每个 worker 都在回收并启动新应用时（包括单 worker 线程池），`/readyz` 会返回 `503`。只要至少有一个 worker 就绪即恢复返回 `200`。如果新应用启动失败，`/readyz` 会保持 `503` 直到有一次启动成功。请参阅[信号](/zh/docs/process-model#signals)。

停机开始时，可观测性监听器会停止接受新连接（现有 keep-alive 连接在排空期间会收到 `503`）。如果 worker 在其线程池服务任何工作单元前达到 `max_boot_failures`，Rapira 会以退出码 `70` 退出。请参阅[退出码](/zh/docs/cli#exit-codes)。

### Kubernetes 探针

由于 kubelet 会探测 pod IP，请绑定 `:9180` 而非环回地址，并不要在 Service 上暴露该端口：

```toml
[observability]
listen = ":9180"

[observability.probes]
```

```yaml
containers:
  - name: app
    image: registry.example.com/app:latest
    livenessProbe:
      httpGet:
        path: /livez
        port: 9180
      periodSeconds: 10
    readinessProbe:
      httpGet:
        path: /readyz
        port: 9180
      periodSeconds: 5
```

## Prometheus 指标

从同一主机上的 Prometheus 服务器抓取 `/metrics`（或将 `127.0.0.1` 替换为可达的私有地址）：

```yaml
scrape_configs:
  - job_name: rapira
    static_configs:
      - targets: ["127.0.0.1:9180"]
```

`pool` 标签值为 `http` 或 `grpc`。一个工作单元指一个 HTTP exchange 或一个 gRPC 调用：

| 指标 | 类型 | 标签 | 含义 |
| --- | --- | --- | --- |
| `rapira_workers` | gauge | `pool`、`state` | 各状态下的 worker 数量（`starting`、`idle`、`active`、`draining`）。 |
| `rapira_workers_configured` | gauge | `pool` | 为该线程池配置的 `workers` 数量。 |
| `rapira_requests_total` | counter | `pool` | 由 worker 处理或被宿主拒绝的工作单元数。 |
| `rapira_requests_failed_total` | counter | `pool` | 宿主未能完成的工作单元数（丢失调用或队列饱和拒绝）。 |
| `rapira_requests_failed_on_full_queue_total` | counter | `pool` | 线程池队列持续满载 30 秒后被拒绝的工作单元数。 |
| `rapira_requests_queued` | gauge | `pool` | 在线程池队列中等待的工作单元数。 |
| `rapira_script_restarts_total` | counter | `pool` | worker 线程上的应用回收次数（`max_requests`、重载或致命错误）。 |
| `rapira_build_info` | gauge | `version`、`php_version` | Rapira 及链接的 PHP 版本（值始终为 `1`）。 |
| `rapira_otel_spans_dropped_total` | counter | 无 | 因 ID 无效或批处理队列已满而被丢弃的 OpenTelemetry span。 |

`rapira_otel_spans_dropped_total` 仅在启用 [OpenTelemetry](/zh/docs/opentelemetry/#monitoring) 时出现。请求计数器仅统计 PHP 线程池工作，不包含在分派到 PHP 之前已处理的流量（如静态文件、格式错误的 HTTP 请求、gRPC 认证拒绝、无效 JSON、健康检查和反射）。已完成的 gRPC `fail()` 计为已处理而非宿主失败，且后续 Connect JSON 转换错误也不会增加 `rapira_requests_failed_total`。不要使用 `rapira_requests_failed_total` 统计非 OK 的 gRPC 状态。

计数器仅在服务器重启时重置。抓取操作直接读取进程内内存，不访问 `/proc`。

## 安全

可观测性端点不带身份验证或 TLS，且 `/metrics` 会公开 Rapira 和 PHP 版本以及线程池计数。请绑定到环回地址或私有网络地址（`:port` 会绑定所有 IPv4 接口）。在 Linux 和 macOS 上，`unix:` 套接字使用 `0666` 权限模式，因此请通过父目录权限限制访问。
