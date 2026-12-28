---
title: "Why your PHP app needs OpenTelemetry"
date: 2026-12-06
description: "Why distributed tracing matters in PHP, how Rapira exports native OTLP traces without vendor APM .so extensions, and ready-to-use config and PHP examples."
author: Rapira Team
image: /blog/why-opentelemetry/preview.jpg
imageDark: /blog/why-opentelemetry/preview-dark.jpg
tags: ["otel", "php", "rust"]
---

Logs record individual failures, and metrics show aggregate latency spikes. Neither follows one request across proxy, PHP worker, database query, and downstream API. OpenTelemetry distributed tracing connects every hop under one W3C `traceparent` context so you see where time went.

Rapira builds OpenTelemetry tracing directly into the Rust server on the official OpenTelemetry Rust SDK (`0.33.1`). Tracing stays off by default with zero runtime overhead until you enable `[otel]` or set `OTEL_*` environment variables.

> [!NOTE]
> Native OpenTelemetry tracing is available in Rapira `v0.11.0` and later.

## Skip vendor APM `.so` extensions

You do not need separate Datadog (`ddtrace.so`) or New Relic (`newrelic.so`) PHP extensions to trace applications on Rapira. Enable `[otel]` in `rapira.toml` to send standard OTLP traces (`http/protobuf`, `http/json`, or `grpc`). Export straight to Datadog, New Relic, Honeycomb, Grafana Cloud, Jaeger, or an OpenTelemetry Collector.

- **Zero PHP ABI coupling and lower RAM use:** One shared Rust `BatchSpanProcessor` serves every HTTP and gRPC worker thread without loading or recompiling per-worker ZTS `.so` extensions across PHP updates.
- **No blocking socket I/O in PHP workers:** PHP threads stay focused on handling requests while the Rust I/O runtime batches and exports spans asynchronously.
- **No vendor lock-in:** Switch observability backends by updating `endpoint` and one header without touching PHP code or container builds.
- **Measured low overhead:** In pinned 4-worker HTTP dispatcher benchmarks (`582,876 req/s` disabled), host spans add `2.42%` throughput overhead with `OTEL_TRACES_SAMPLER=always_off` (`0%` recorded). Worst-case `100%` sampling (`always_on`) adds `4.20%`, and ratio sampling stays between those bounds.

## Configure `[otel]` in `rapira.toml`

Add `[otel]` alongside `[http]` or `[grpc]` in `rapira.toml`:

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

The `[otel]` section accepts only four keys: `endpoint`, `protocol` (`"http/protobuf"`, `"http/json"`, or `"grpc"`), `service_name`, and `[otel.headers]`. Standard `OTEL_*` environment variables configure sampling (`OTEL_TRACES_SAMPLER`, `OTEL_TRACES_SAMPLER_ARG`), batching (`OTEL_BSP_*`), compression (`OTEL_EXPORTER_OTLP_COMPRESSION`), and headers (`OTEL_EXPORTER_OTLP_HEADERS`, which merge with `[otel.headers]`; `[otel.headers]` overrides matching environment keys).

When OpenTelemetry is active, Rapira automatically creates `SpanKind::Server` spans for HTTP, gRPC, gRPC-Web, and Connect requests. The host replaces incoming `traceparent` with its own span context (`-01` when sampled or `-00` when unsampled) while preserving `tracestate` and `baggage`.

## Send traces to Datadog, New Relic, and OTLP collectors

Point `[otel]` at your collector or vendor OTLP endpoint. Pass credentials in `OTEL_EXPORTER_OTLP_HEADERS` from your secret manager.

### Datadog

Direct Datadog OTLP intake supports `http/protobuf` and `http/json` only (use a local Datadog Agent on `http://127.0.0.1:4317` for `grpc`). Set your site base URL and pass `dd-api-key`:

```toml
[otel]
endpoint = "https://otlp.datadoghq.com"   # Use otlp.datadoghq.eu for EU1, or otlp.us3/us5/ap1.datadoghq.com.
protocol = "http/protobuf"
service_name = "orders-api"
```

```bash
OTEL_EXPORTER_OTLP_HEADERS="dd-api-key=<DATADOG_API_KEY>" \
rapira serve rapira.toml
```

Add `,compute_stats=true` to `OTEL_EXPORTER_OTLP_HEADERS` (for example `OTEL_EXPORTER_OTLP_HEADERS="dd-api-key=<DATADOG_API_KEY>,compute_stats=true"`) if you want Datadog direct intake to generate trace metrics.

### New Relic

New Relic accepts `http/protobuf` (recommended over the public internet) and `grpc` on `https://otlp.nr-data.net` (US) or `https://otlp.eu01.nr-data.net` (EU) with the `api-key` header:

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

### OpenTelemetry Collector, Jaeger, Honeycomb, and Grafana Cloud

For a local OpenTelemetry Collector or Jaeger v2, set `endpoint = "http://127.0.0.1:4318"` with `protocol = "http/protobuf"`. Use `http://127.0.0.1:4317` when exporting with `protocol = "grpc"`.

- **Honeycomb:** Use `endpoint = "https://api.honeycomb.io"` (or `https://api.eu1.honeycomb.io` for EU) with `OTEL_EXPORTER_OTLP_HEADERS="x-honeycomb-team=<HONEYCOMB_API_KEY>"`.
- **Grafana Cloud:** Use `http/protobuf` with `endpoint = "https://otlp-gateway-prod-<region>.grafana.net/otlp/v1/traces"` and `OTEL_EXPORTER_OTLP_HEADERS="Authorization=Basic%20<base64(instance_id:api_token)>"`. Include `/v1/traces` because Rapira appends it automatically only for empty or `/` TOML paths.

## Control trace sampling

Set `OTEL_TRACES_SAMPLER` in the server environment to control how many requests Rapira records and exports. When unset, OpenTelemetry Rust SDK `0.33.1` defaults to `parentbased_always_on`:

- **`parentbased_always_on` (default):** Follows an incoming `traceparent` sampling flag when present, and samples `100%` of root requests without `traceparent`.
- **`always_on`:** Records and exports `100%` of spans, writes `-01` in outbound `traceparent`, and ignores incoming unsampled (`-00`) headers. This mode produces the highest CPU and OTLP export load.
- **`always_off`:** Records `0%` of spans and skips span attributes and OTLP export. Rapira still generates trace and span IDs and writes `-00` in outbound `traceparent`.
- **`parentbased_traceidratio`:** Follows an incoming `traceparent` flag, and samples a fixed fraction of root requests set by `OTEL_TRACES_SAMPLER_ARG` (`0.0` to `1.0`). For example, `0.1` records `10%` of root traces and keeps overhead between `always_off` and `always_on`.

In high-traffic production services, add ratio sampling and gzip compression alongside your provider's header before starting Rapira:

```bash
OTEL_TRACES_SAMPLER=parentbased_traceidratio \
OTEL_TRACES_SAMPLER_ARG=0.1 \
OTEL_EXPORTER_OTLP_COMPRESSION=gzip \
OTEL_EXPORTER_OTLP_HEADERS="<HEADER_NAME>=<API_KEY>" \
rapira serve rapira.toml
```

## Emit child spans from PHP

Install [`rapira/opentelemetry`](https://github.com/rapira-rs/sdk-php) to connect the official OpenTelemetry PHP SDK to the Rapira host:

```bash
composer require rapira/opentelemetry
```

To configure the OpenTelemetry PHP SDK automatically through environment variables, enable SDK autoloading inside `[http.pool.env]` (or `[grpc.pool.env]`):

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

Worker pool environment entries apply to PHP workers only and do not overwrite `OTEL_TRACES_EXPORTER` on the Rust host process. Pin `OTEL_PROPAGATORS` and `OTEL_TRACES_SAMPLER` so PHP reads the host `traceparent` and does not sample traces twice when the host uses `traceidratio`. SDK autoloading initializes the OpenTelemetry SDK only. For automatic framework or database spans, install the `opentelemetry` ZTS extension (see [PHP extensions](/docs/php-extensions/)) and matching `open-telemetry/opentelemetry-auto-*` packages.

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

When you create spans manually, configure `SimpleSpanProcessor` with `RapiraSpanExporter` and `ParentBased`. Extract the incoming W3C context with `HeadersGetter::instance()`, which supports `$_SERVER` (Classic and Worker), `$exchange->getRequest()->headers` (HTTP Dispatcher), and `$call->getContext()->metadata` (gRPC):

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

// Pass $_SERVER (Classic/Worker), $exchange->getRequest()->headers (HTTP Dispatcher),
// or $call->getContext()->metadata (gRPC / gRPC-Web / Connect).
$parent = TraceContextPropagator::getInstance()->extract($_SERVER, HeadersGetter::instance());

$span = $tracer->spanBuilder('db.select.orders')
    ->setParent($parent)
    ->setSpanKind(SpanKind::KIND_CLIENT)
    ->setAttribute('db.system.name', 'postgresql')
    ->setAttribute('order.id', 42)
    ->startSpan();
$scope = $span->activate();
try {
    // Run database queries or external API calls here.
} finally {
    $scope->detach();
    $span->end();
}
```

`ParentBased` follows the host sampling decision in `traceparent` automatically without manual header parsing. `SimpleSpanProcessor` passes finished sampled spans through `RapiraSpanExporter` into `Rapira\OpenTelemetry\export_span()`, which never blocks and never throws (no-op when disabled). If the host queue fills or a span carries invalid IDs, Rapira drops it and increments `rapira_otel_spans_dropped_total` on `[observability.metrics]`.

Read [Configuration](/docs/configuration/), [Metrics and health checks](/docs/observability/), and [Logging](/docs/logging/) for related server settings.
