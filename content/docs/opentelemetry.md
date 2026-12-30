---
title: OpenTelemetry
description: "Configure native OpenTelemetry OTLP trace export in Rapira: [otel] settings, OTEL_* environment variables, W3C propagation, PHP span export, and observability providers."
---

Rapira includes native OpenTelemetry distributed tracing built on the official OpenTelemetry Rust SDK (`0.33.1`). One shared async `BatchSpanProcessor` exports traces over OTLP (`http/protobuf`, `http/json`, or `grpc`) for HTTP, gRPC, gRPC-Web, Connect, and PHP `Rapira\OpenTelemetry\export_span()` calls.

OpenTelemetry is disabled by default with zero runtime overhead. Using one shared host exporter avoids per-worker PHP APM extension memory overhead and removes blocking socket I/O from PHP workers.

> [!NOTE]
> Native OpenTelemetry tracing is available in Rapira `v0.11.0` and later.

## Enabling OpenTelemetry {#enabling}

Add `[otel]` alongside `[http]` or `[grpc]` in `rapira.toml`:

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

A configuration file with `[otel]` alone fails startup; configure `[http]` or `[grpc]` in the same file. See [The `[otel]` section](/docs/configuration/#otel) for the TOML schema.

Rapira activates or disables OpenTelemetry at startup using these rules:

- **Explicit opt-out:** `OTEL_SDK_DISABLED=true` or `OTEL_TRACES_EXPORTER=none` disables OpenTelemetry even when `[otel]` is present. Valid values (ASCII case-insensitive) are `"true"` or `"false"` for `OTEL_SDK_DISABLED` and `"otlp"` or `"none"` for `OTEL_TRACES_EXPORTER`; any other non-blank value fails startup.
- **TOML section present:** Adding `[otel]` (even an empty `[otel]` table) activates OpenTelemetry unless an opt-out variable disables it.
- **Environment activation:** Without `[otel]`, setting `OTEL_TRACES_EXPORTER=otlp`, `OTEL_EXPORTER_OTLP_TRACES_ENDPOINT`, or `OTEL_EXPORTER_OTLP_ENDPOINT` to a non-blank value activates OpenTelemetry.
- **Default off:** When `[otel]` and the activation environment variables are absent, OpenTelemetry stays disabled and incoming trace headers pass to PHP unchanged.

## Configuration and `OTEL_*` environment variables {#configuration}

The `[otel]` table accepts only four keys: `endpoint`, `protocol`, `service_name`, and `[otel.headers]`. Rapira rejects any unknown key under `[otel]` at startup. Configure sampling, batching, compression, export timeouts, span limits, and resource attributes through standard `OTEL_*` environment variables.

Values in `rapira.toml` interact with environment variables as follows:

- **Endpoint:** `otel.endpoint` overrides `OTEL_EXPORTER_OTLP_TRACES_ENDPOINT` and `OTEL_EXPORTER_OTLP_ENDPOINT`.
- **Protocol:** `otel.protocol` overrides `OTEL_EXPORTER_OTLP_TRACES_PROTOCOL` and `OTEL_EXPORTER_OTLP_PROTOCOL`. Supported values are `"http/protobuf"` (default), `"http/json"`, and `"grpc"`.
- **Service name:** `otel.service_name` overrides `OTEL_SERVICE_NAME` and `service.name` in `OTEL_RESOURCE_ATTRIBUTES`. When all three are unset, the SDK sets `service.name` to `unknown_service:<executable>` (typically `unknown_service:rapira`). When `otel.service_name` is unset and both `OTEL_SERVICE_NAME` and `OTEL_RESOURCE_ATTRIBUTES` set `service.name`, `OTEL_RESOURCE_ATTRIBUTES` takes precedence in OpenTelemetry Rust SDK `0.33.1`.
- **Headers:** `[otel.headers]` merges with `OTEL_EXPORTER_OTLP_TRACES_HEADERS` (or `OTEL_EXPORTER_OTLP_HEADERS` when `OTEL_EXPORTER_OTLP_TRACES_HEADERS` is unset). When both set the same header name, `[otel.headers]` overrides the environment variable.

`otel.endpoint` in `rapira.toml` requires an `http://` or `https://` URL with a host. For `http/protobuf` and `http/json`, Rapira appends `/v1/traces` only when the URL path is empty or `/`; non-root paths stay unchanged. For `grpc`, Rapira removes a trailing `/` when the query and fragment are empty.

When `otel.endpoint` is unset, `OTEL_EXPORTER_OTLP_TRACES_ENDPOINT` uses its full URL unchanged, and `OTEL_EXPORTER_OTLP_ENDPOINT` appends `/v1/traces` for HTTP protocols. When no endpoint is configured, the SDK defaults to `http://localhost:4318/v1/traces` for HTTP and `http://localhost:4317` for gRPC.

HTTP exporters use TLS for `https://` endpoints and plain TCP for `http://` endpoints using the system certificate store. For `grpc`, Rapira always enables TLS with the system certificate store on `https://` endpoints. On schemeless environment endpoints, Rapira enables TLS unless the active `INSECURE` variable is `"true"`: `OTEL_EXPORTER_OTLP_TRACES_INSECURE` overrides `OTEL_EXPORTER_OTLP_INSECURE` whenever it is set (even if empty or `"false"`). Explicit non-`https` endpoints with `://` (such as `http://`, `unix://`, or `dns:///`) and the default `http://localhost:4317` do not use TLS. Endpoints without `://` (including `unix:` without `//`) count as schemeless and enable TLS unless the active `INSECURE` variable is `"true"`. Rapira does not read `OTEL_EXPORTER_OTLP_CERTIFICATE`, `OTEL_EXPORTER_OTLP_CLIENT_CERTIFICATE`, or `OTEL_EXPORTER_OTLP_CLIENT_KEY`; add private root CAs to the operating system trust store.

Signal-specific `OTEL_EXPORTER_OTLP_TRACES_*` variables override generic `OTEL_EXPORTER_OTLP_*` variables:

| Variable | Default | Meaning |
| --- | --- | --- |
| `OTEL_SDK_DISABLED` | `false` | Set `"true"` to disable OpenTelemetry even when `[otel]` is present. |
| `OTEL_TRACES_EXPORTER` | unset | Set `"otlp"` to activate without `[otel]`, or `"none"` to disable. |
| `OTEL_EXPORTER_OTLP_ENDPOINT` / `OTEL_EXPORTER_OTLP_TRACES_ENDPOINT` | `http://localhost:4318/v1/traces` (`http/*`), `http://localhost:4317` (`grpc`) | Base or signal-specific collector URL when `otel.endpoint` is unset. |
| `OTEL_EXPORTER_OTLP_PROTOCOL` / `OTEL_EXPORTER_OTLP_TRACES_PROTOCOL` | `"http/protobuf"` | Transport protocol (`"http/protobuf"`, `"http/json"`, or `"grpc"`) when `otel.protocol` is unset. |
| `OTEL_EXPORTER_OTLP_HEADERS` / `OTEL_EXPORTER_OTLP_TRACES_HEADERS` | empty | Comma-separated `key=value` metadata headers (URL-encoded values); `[otel.headers]` overrides matching environment keys. |
| `OTEL_EXPORTER_OTLP_INSECURE` / `OTEL_EXPORTER_OTLP_TRACES_INSECURE` | `false` | Set `"true"` to disable TLS on schemeless `grpc` environment endpoints (`OTEL_EXPORTER_OTLP_TRACES_INSECURE` overrides `OTEL_EXPORTER_OTLP_INSECURE` whenever set). |
| `OTEL_EXPORTER_OTLP_COMPRESSION` / `OTEL_EXPORTER_OTLP_TRACES_COMPRESSION` | unset | Payload compression (`"gzip"`, `"zstd"`, or `"none"`). |
| `OTEL_EXPORTER_OTLP_TIMEOUT` / `OTEL_EXPORTER_OTLP_TRACES_TIMEOUT` | `10000` | OTLP export HTTP or gRPC request timeout in milliseconds. |
| `OTEL_SERVICE_NAME` | unset | Sets `service.name` when `otel.service_name` is unset. |
| `OTEL_RESOURCE_ATTRIBUTES` | unset | Comma-separated `key=value` resource attributes such as `deployment.environment.name=production`. |
| `OTEL_TRACES_SAMPLER` | `"parentbased_always_on"` | Exact case-sensitive sampler: `always_on`, `always_off`, `traceidratio`, `parentbased_always_on`, `parentbased_always_off`, or `parentbased_traceidratio`. |
| `OTEL_TRACES_SAMPLER_ARG` | `1.0` | Sampling probability (`0.0` to `1.0`) for `traceidratio` and `parentbased_traceidratio`. |
| `OTEL_BSP_SCHEDULE_DELAY` | `5000` | Maximum delay in milliseconds before exporting a batch. |
| `OTEL_BSP_MAX_QUEUE_SIZE` | `2048` | Maximum spans queued in memory before `BatchSpanProcessor` drops new spans. |
| `OTEL_BSP_MAX_EXPORT_BATCH_SIZE` | `512` | Maximum spans sent in one export batch (clamped to `OTEL_BSP_MAX_QUEUE_SIZE`). |
| `OTEL_BSP_EXPORT_TIMEOUT` | `30000` | Batch processor export deadline in milliseconds. |
| `OTEL_BSP_MAX_CONCURRENT_EXPORTS` | `1` | Maximum concurrent async export tasks in `BatchSpanProcessor`. |
| `OTEL_SPAN_ATTRIBUTE_COUNT_LIMIT` | `128` | Maximum attributes recorded on each host HTTP or gRPC span. |
| `OTEL_SPAN_EVENT_COUNT_LIMIT` | `128` | Maximum events recorded on each host span. |
| `OTEL_SPAN_LINK_COUNT_LIMIT` | `128` | Maximum links recorded on each host span. |

Set `OTEL_*` variables in the server process environment before starting `rapira serve`. Do not put them in `[http.pool.env]` or `[grpc.pool.env]` because the host runtime reads them before worker pools start:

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

### Trace sampling {#sampling}

Set `OTEL_TRACES_SAMPLER` in the server environment to control which requests Rapira records and exports. When unset or unrecognized, OpenTelemetry Rust SDK `0.33.1` defaults to `parentbased_always_on`.

| Sampler | Incoming `traceparent` | Root requests (no `traceparent`) | Behavior |
| --- | --- | --- | --- |
| `parentbased_always_on` (default) | Follows `-01` or `-00` | Samples `100%` | Records sampled traces and writes `-01` or `-00` in outbound `traceparent`. |
| `parentbased_always_off` | Follows `-01` or `-00` | Records `0%` | Records only requests that arrive with a sampled (`-01`) remote parent. |
| `parentbased_traceidratio` | Follows `-01` or `-00` | Samples `OTEL_TRACES_SAMPLER_ARG` fraction | Samples a fixed fraction of root requests (for example `0.1` for `10%`). |
| `always_on` | Ignores parent flag | Samples `100%` | Records and exports `100%` of spans and writes `-01`, even when an incoming header is `-00`. |
| `always_off` | Ignores parent flag | Records `0%` | Skips span attributes and OTLP export, while still generating IDs and writing `-00` in outbound `traceparent`. |
| `traceidratio` | Ignores parent flag | Samples `OTEL_TRACES_SAMPLER_ARG` fraction | Samples a fixed fraction of all requests by trace ID regardless of the incoming parent flag. |

`always_on` produces the highest CPU and OTLP export load because Rapira records and exports every span. `always_off` records no host spans (`RapiraSpanExporter` with `ParentBased` drops unsampled parents, while direct `Rapira\OpenTelemetry\export_span()` calls bypass host sampling), so production ratio sampling such as `parentbased_traceidratio` with `OTEL_TRACES_SAMPLER_ARG=0.1` keeps overhead between those two bounds. If `OTEL_TRACES_SAMPLER_ARG` is unset or invalid, ratio samplers fall back to `1.0` (`100%`).

## Observability providers {#providers}

Configure Rapira's native OTLP exporter instead of loading vendor PHP `.so` extensions such as `newrelic.so` or `ddtrace.so`. A single host `BatchSpanProcessor` sends batches asynchronously on the server I/O runtime. This design avoids per-worker extension memory overhead and prevents blocking collector socket I/O inside PHP worker threads.

> [!TIP]
> Pass API keys in `OTEL_EXPORTER_OTLP_HEADERS` or `OTEL_EXPORTER_OTLP_TRACES_HEADERS` from your secret manager instead of storing secrets in `rapira.toml`.

### OpenTelemetry Collector {#provider-otel-collector}

Point Rapira at a local or sidecar OpenTelemetry Collector over `http/protobuf` (port `4318`) or `grpc` (port `4317`):

```toml
[otel]
endpoint = "http://127.0.0.1:4318"
protocol = "http/protobuf"
service_name = "my-php-app"
```

For `grpc` over plain TCP, set `endpoint = "http://127.0.0.1:4317"` and `protocol = "grpc"`. OpenTelemetry Collector `v0.104.0` and newer bind `localhost` by default. When running the Collector in another container or pod, configure its `otlp` receiver to bind `0.0.0.0:4318` or `0.0.0.0:4317`.

### New Relic {#provider-new-relic}

New Relic accepts OTLP over HTTPS on `https://otlp.nr-data.net` (US) or `https://otlp.eu01.nr-data.net` (EU) with the `api-key` header. Use `http/protobuf` over the public internet, or `grpc` on port `443` or `4317`:

```toml
[otel]
endpoint = "https://otlp.nr-data.net"
protocol = "http/protobuf"
service_name = "my-php-app"

# Or put api-key in OTEL_EXPORTER_OTLP_HEADERS instead of [otel.headers].
# [otel.headers]
# api-key = "<NEW_RELIC_LICENSE_KEY>"
```

Start the server with your New Relic Ingest License key in `OTEL_EXPORTER_OTLP_HEADERS`:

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

If you configure `OTEL_EXPORTER_OTLP_TRACES_ENDPOINT` without `[otel].endpoint`, include `/v1/traces` (for example `https://otlp.nr-data.net/v1/traces`).

### Datadog {#provider-datadog}

Send OTLP traces to a local Datadog Agent (configured with `otlp_config.receiver.protocols` in `datadog.yaml`) over `http/protobuf` (`http://127.0.0.1:4318`) or `grpc` (`http://127.0.0.1:4317`).

Direct Datadog OTLP intake supports `http/protobuf` and `http/json` only (not `grpc`). Configure your Datadog site URL and pass your `dd-api-key` header:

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

Use the base URL for your Datadog site: `https://otlp.datadoghq.com` (US1), `https://otlp.us3.datadoghq.com` (US3), `https://otlp.us5.datadoghq.com` (US5), `https://otlp.datadoghq.eu` (EU1), or `https://otlp.ap1.datadoghq.com` (AP1). Add `,compute_stats=true` to `OTEL_EXPORTER_OTLP_HEADERS` (for example `OTEL_EXPORTER_OTLP_HEADERS="dd-api-key=<DATADOG_API_KEY>,compute_stats=true"`) if you want Datadog direct intake to compute trace metrics.

### Honeycomb {#provider-honeycomb}

Honeycomb accepts `http/protobuf` or `grpc` on `https://api.honeycomb.io` (US) or `https://api.eu1.honeycomb.io` (EU) with the `x-honeycomb-team` header:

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

Modern Honeycomb Environments route traces using `service.name`. For `grpc`, set `endpoint = "https://api.honeycomb.io:443"` and `protocol = "grpc"`. Classic accounts also require the `x-honeycomb-dataset` header.

### Grafana Cloud and Tempo {#provider-grafana-cloud}

Grafana Cloud's direct OTLP gateway accepts `http/protobuf` over HTTPS (run Grafana Alloy or an OpenTelemetry Collector locally when exporting over `grpc`). Rapira appends `/v1/traces` to `otel.endpoint` only when the URL path is empty or `/`. Include `/v1/traces` after `/otlp` in `rapira.toml`:

```toml
[otel]
endpoint = "https://otlp-gateway-prod-us-central-0.grafana.net/otlp/v1/traces"
protocol = "http/protobuf"
service_name = "my-php-app"
```

Replace `prod-us-central-0` with your Grafana Cloud stack region. Pass `Basic%20<base64(instance_id:api_token)>` in `OTEL_EXPORTER_OTLP_HEADERS`:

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

If you omit `otel.endpoint` and set `OTEL_EXPORTER_OTLP_ENDPOINT` to `https://otlp-gateway-prod-us-central-0.grafana.net/otlp`, the exporter appends `/v1/traces` automatically. For self-hosted Tempo, point `endpoint` at your Tempo or Collector OTLP listener (`4318` for HTTP or `4317` for gRPC).

### Jaeger {#provider-jaeger}

Jaeger v2 receives OTLP natively on port `4318` (`http/protobuf` or `http/json`) and port `4317` (`grpc`):

```toml
[otel]
endpoint = "http://127.0.0.1:4317"
protocol = "grpc"
service_name = "my-php-app"
```

## Host server spans and W3C context propagation {#host-spans}

When OpenTelemetry is enabled, Rapira extracts incoming W3C `traceparent` and `tracestate` headers. If a request sends multiple `traceparent` headers, Rapira ignores the incoming parent context and starts a fresh root trace. Multiple `tracestate` headers join with `,` in arrival order for parent context extraction. The host starts a `SpanKind::Server` span under scope `rapira` (Semantic Conventions `1.42.0`).

Before invoking PHP, Rapira replaces any incoming `traceparent` header with the active host span context (`00-<trace_id>-<host_span_id>-01` when sampled, or `-00` when unsampled). Client `tracestate` and `baggage` headers pass through unchanged. Unsampled requests skip span attribute recording and export, while still forwarding the `-00` `traceparent` header. When OpenTelemetry is disabled, client headers pass to PHP untouched.

Read the propagated headers in PHP by pool mode:

| Protocol / Mode | `traceparent` | `tracestate` / `baggage` |
| --- | --- | --- |
| HTTP Classic and Worker | `$_SERVER['HTTP_TRACEPARENT']` | `$_SERVER['HTTP_TRACESTATE']`, `$_SERVER['HTTP_BAGGAGE']` |
| HTTP Dispatcher | `$exchange->getRequest()->headers['traceparent'][0]` | `$exchange->getRequest()->headers['tracestate']`, `$exchange->getRequest()->headers['baggage']` |
| gRPC / gRPC-Web / Connect | `$call->getContext()->metadata->values('traceparent')[0]` | `$call->getContext()->metadata->values('tracestate')`, `$call->getContext()->metadata->values('baggage')` |

### HTTP server spans {#http-spans}

Rapira creates a server span for every parsed HTTP request, including `[http.static]` responses and host-level `400`, `408`, `413`, `500`, `502`, and `503` rejections. Rapira does not trace unparseable wire bytes rejected before HTTP parsing or `[observability]` requests (`/metrics`, `/livez`, `/readyz`).

The span name is the canonical HTTP method (`GET`, `HEAD`, `POST`, `PUT`, `DELETE`, `CONNECT`, `OPTIONS`, `TRACE`, `PATCH`, or `QUERY`), or `"HTTP"` for any other method. Recorded attributes include `http.request.method`, `http.request.method_original` (for non-canonical methods), `http.response.status_code`, `url.path`, and `url.query`. Rapira also sets `url.scheme` (`"https"` on TLS, `"http"` on plaintext) and `network.protocol.version` (`"1.0"`, `"1.1"`, `"2"`, or `"3"`). Rapira also records `server.address`, `server.port`, `client.address`, `client.port` (omitted on Unix sockets), and `user_agent.original`. Rapira exports `url.query` verbatim without redaction or a disable toggle, so keep secrets out of query strings or scrub them in an OpenTelemetry Collector.

Responses with status `500` to `599` set `error.type` to the status string and mark the span as `Error`. Responses from `100` to `499` leave the span status `Unset`. Connection, stream, and write failures end the span as `Error` with `error.type` set to `stream_aborted`, `write_timeout`, `response_write_error`, `connection_replaced`, `connection_closed`, or `client_disconnected`.

### gRPC, gRPC-Web, and Connect server spans {#grpc-spans}

Rapira creates a server span for every unary and server-streaming call dispatched to PHP. Rapira does not trace `grpc.health.v1.Health`, reflection (`grpc.reflection.v1` and `v1alpha`), unknown paths, interceptor rejections (such as `[grpc.auth]`), or unsupported streaming calls.

The span name is `rpc.method` without a leading slash (for example `example.v1.Echo/Echo`). Recorded attributes are `rpc.system.name` (`"grpc"` for gRPC and gRPC-Web, `"connectrpc"` for Connect), `rpc.method`, and `rpc.response.status_code`. Rapira also records `server.address`, `server.port`, `client.address`, and `client.port` when using TCP.

Error codes `Unknown`, `DeadlineExceeded`, `Unimplemented`, `Internal`, `Unavailable`, and `DataLoss` set `error.type` and mark the span status as `Error`. `OK` and client-side error codes (`Canceled`, `InvalidArgument`, `NotFound`, `AlreadyExists`, `PermissionDenied`, `ResourceExhausted`, `FailedPrecondition`, `Aborted`, `OutOfRange`, `Unauthenticated`) leave the span status `Unset`. When a client disconnects before completion, Rapira ends the span with `DEADLINE_EXCEEDED` (status `Error`) if the call deadline expired, or `CANCELLED` (`Unset`) otherwise.

## Exporting PHP spans {#php-api}

Install [`rapira/opentelemetry`](https://github.com/rapira-rs/sdk-php) to connect the official OpenTelemetry PHP SDK (`open-telemetry/sdk`) to the host `BatchSpanProcessor`:

```bash
composer require rapira/opentelemetry
```

To configure the OpenTelemetry PHP SDK automatically through environment variables, enable SDK autoloading inside `[http.pool.env]` or `[grpc.pool.env]` in `rapira.toml`:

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

Workers inherit the host `OTEL_*` environment. Pin `OTEL_TRACES_EXPORTER = "rapira"` so the SDK does not send spans directly to OTLP past the host. Pin `OTEL_PROPAGATORS = "tracecontext,baggage"` so PHP reads the host `traceparent` instead of `none`, `b3`, or `jaeger`. Pin `OTEL_TRACES_SAMPLER = "parentbased_always_on"` so a host `traceidratio` sampler does not sample PHP traces twice. `OTEL_SERVICE_NAME` and `OTEL_RESOURCE_ATTRIBUTES` have no effect in PHP because the host owns the `Resource`. `OTEL_SDK_DISABLED=true` disables tracing in PHP too, and span or attribute limits (`OTEL_SPAN_*`, `OTEL_ATTRIBUTE_*`) are safe to inherit.

Worker pool `[*.pool.env]` variables apply inside PHP workers only and do not overwrite `OTEL_TRACES_EXPORTER` on the Rust host process. SDK autoloading initializes the OpenTelemetry SDK only. For automatic framework or database spans, install the `opentelemetry` ZTS extension (see [PHP extensions](/docs/php-extensions/)) and matching `open-telemetry/opentelemetry-auto-*` packages.

> [!WARNING]
> **Worker mode: create the SDK providers before the request loop**
>
> The SDK creates its providers at their first use and registers a shutdown function that stops them. In Worker mode, Rapira runs a [shutdown function](/docs/worker/#shutdown-functions) that the handler registers at the end of that request. If the first use of the SDK is in the handler, PHP stops exporting spans after the first request. Call `Globals::tracerProvider()` before the loop:
>
> ```php
> \OpenTelemetry\API\Globals::tracerProvider();
>
> while (\Rapira\handle_request($handler)) {
> }
> ```

When you instrument application code directly, use `SimpleSpanProcessor` with `RapiraSpanExporter` and `ParentBased`. Extract incoming context with `HeadersGetter::instance()`, which accepts `$_SERVER` (Classic and Worker), `$exchange->getRequest()->headers` (HTTP Dispatcher), PSR-7 header arrays, and `$call->getContext()->metadata` (gRPC):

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

// Pass $_SERVER (Classic/Worker), $exchange->getRequest()->headers (HTTP Dispatcher),
// or $call->getContext()->metadata (gRPC / gRPC-Web / Connect).
$parent = TraceContextPropagator::getInstance()->extract($_SERVER, HeadersGetter::instance());

$span = $tracer->spanBuilder('app.checkout')
    ->setParent($parent)
    ->setSpanKind(SpanKind::KIND_INTERNAL)
    ->setAttribute('order.id', 'ord-42')
    ->setAttribute('tags', ['fast', 'eu'])
    ->startSpan();
$scope = $span->activate();
try {
    // Run application work here.
    $span->addEvent('payment.authorized', ['provider' => 'stripe']);
} finally {
    $scope->detach();
    $span->end();
}
```

On the PHP side, `parentbased_always_on`, `parentbased_always_off`, and `parentbased_traceidratio` all follow the host `-01` or `-00` decision carried in `traceparent`. Always use `SimpleSpanProcessor` (`OTEL_PHP_TRACES_PROCESSOR=simple`) because the Rapira host already batches spans across all worker threads.

### Low-level runtime API {#php-low-level-api}

Underneath `RapiraSpanExporter`, the built-in `Rapira\OpenTelemetry` extension API exposes one function and seven readonly value types and enums:

| Symbol | Signature / Cases |
| --- | --- |
| `Rapira\OpenTelemetry\export_span` | `export_span(Trace\Span $span): void` |
| `Rapira\OpenTelemetry\Scope` | `new Scope(string $name, ?string $version = null, ?string $schemaUrl = null, array $attributes = [])` |
| `Rapira\OpenTelemetry\Trace\Span` | `new Span(string $traceId, string $spanId, ?string $parentSpanId, string $name, SpanKind $kind, int $startTime, int $endTime, Scope $scope, Status $status = new Status(), array $attributes = [], array $events = [], array $links = [], bool $parentIsRemote = false, string $traceState = '', int $droppedAttributesCount = 0, int $droppedEventsCount = 0, int $droppedLinksCount = 0)` |
| `Rapira\OpenTelemetry\Trace\SpanKind` | `Internal`, `Server`, `Client`, `Producer`, `Consumer` |
| `Rapira\OpenTelemetry\Trace\Status` | `new Status(StatusCode $code = StatusCode::Unset, string $description = '')` |
| `Rapira\OpenTelemetry\Trace\StatusCode` | `Unset`, `Ok`, `Error` |
| `Rapira\OpenTelemetry\Trace\Event` | `new Event(string $name, int $time, array $attributes = [], int $droppedAttributesCount = 0)` |
| `Rapira\OpenTelemetry\Trace\Link` | `new Link(string $traceId, string $spanId, int $traceFlags = 0, bool $isRemote = false, string $traceState = '', array $attributes = [], int $droppedAttributesCount = 0)` |

The host enforces these rules when normalizing and queuing PHP spans:

- **Timestamps:** `$startTime`, `$endTime`, and `Event::$time` use integer nanoseconds since the Unix epoch. Negative values clamp to `0`.
- **ID validation:** `$traceId` requires 32 lowercase hex digits and `$spanId` requires 16 lowercase hex digits, both non-zero. Invalid or all-zero IDs drop the span, log a warning on `otel`, and increment `rapira_otel_spans_dropped_total`. An invalid or all-zero `$parentSpanId` logs a warning and turns the span into a root span. Invalid `Link` IDs drop only that link (all-zero link IDs are allowed).
- **Sampling and limits:** `export_span()` submits spans directly with the sampled flag (`0x01`), bypassing host samplers and `OTEL_SPAN_*_COUNT_LIMIT`. `RapiraSpanExporter` and `ParentBased` filter unsampled traces automatically before calling `export_span()`. Rapira exports `Status::$description` only when `$code === StatusCode::Error`.
- **Non-blocking and non-throwing:** Type mismatches in PHP constructors or `export_span()` throw `\TypeError`. For any `Span` object, `export_span()` never blocks and never throws. When OpenTelemetry is disabled, it returns as a no-op. When the batch queue is full, it drops the span and increments `rapira_otel_spans_dropped_total`.
- **Attributes:** Homogeneous 0-based lists of `bool`, `int`, `float` (including mixed `int` and `float`), or `string` export as native OTLP arrays. Associative, sparse, nested, or mixed arrays encode as JSON strings (`NAN`, `INF`, and `-INF` become strings). Setting an attribute value to `null` removes any earlier key with the same normalized name without incrementing `droppedAttributesCount`. Objects, resources, cyclic arrays, arrays nested past depth 63, and graphs over 65,536 nodes drop that attribute and increment `droppedAttributesCount`. Invalid UTF-8 bytes convert to `U+FFFD`.

Add [`rapira_otel.stub.php`](https://github.com/rapira-rs/rapira/blob/main/crates/sapi/rapira_otel.stub.php) and [`rapira.stub.php`](https://github.com/rapira-rs/rapira/blob/main/crates/sapi/rapira.stub.php) to your project for IDE completion.

## Monitoring, logging, and shutdown {#monitoring}

- **Dropped span metric:** When both `[observability.metrics]` and OpenTelemetry are enabled, `/metrics` exposes the `rapira_otel_spans_dropped_total` counter (no labels). It counts PHP spans rejected for invalid IDs and sampled host or PHP spans dropped when the bounded `BatchSpanProcessor` queue is full. See [Metrics and health checks](/docs/observability/).
- **Log target:** OpenTelemetry warnings (invalid PHP span IDs and shutdown flush timeouts) log under the `otel` target at `warn` level. See [Logging](/docs/logging/#per-target-overrides).
- **Shutdown flush:** After PHP workers stop, Rapira sends the queued spans, including the last partial batch. If the queue is full, only the shutdown thread waits for space. Rapira waits for all exports in progress until the server stop deadline. The time limit in `[server].stop_timeout_secs` (default `30` seconds) includes the time to drain connections. If the deadline expires during that drain, Rapira exits without waiting for exports.

> [!TIP]
> Set `OTEL_TRACES_SAMPLER=parentbased_traceidratio` and `OTEL_TRACES_SAMPLER_ARG=0.1` in high-throughput production services. Sampling reduces the risk of full-queue drops; monitor `rapira_otel_spans_dropped_total` on `/metrics`.

<section class="faq-section">
<details class="faq-item">
<summary>Does Rapira export OpenTelemetry metrics or logs over OTLP?</summary>
<div class="faq-answer">

No. Rapira exports distributed traces over OTLP only. Use `[observability.metrics]` for Prometheus metrics and `[log]` for stderr logs.

</div>
</details>
<details class="faq-item">
<summary>Does reloading Rapira with SIGUSR2 or SIGHUP reload [otel] configuration?</summary>
<div class="faq-answer">

No. Reload signals recycle PHP workers only. Restart Rapira after changing `[otel]` in `rapira.toml` or `OTEL_*` environment variables.

</div>
</details>
<details class="faq-item">
<summary>Why does Grafana Cloud return 404 when configured in [otel].endpoint?</summary>
<div class="faq-answer">

Rapira appends `/v1/traces` to `otel.endpoint` only when the URL path is empty or `/`. Because Grafana Cloud uses `/otlp`, set `endpoint = "https://otlp-gateway-prod-<region>.grafana.net/otlp/v1/traces"` in `rapira.toml`, or use `OTEL_EXPORTER_OTLP_ENDPOINT` without `otel.endpoint`.

</div>
</details>
</section>
