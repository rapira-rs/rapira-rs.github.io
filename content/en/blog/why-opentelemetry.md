---
title: "Why your PHP app needs OpenTelemetry"
date: 2026-12-06
description: "Why distributed tracing matters in PHP, how Rapira exports native OTLP traces without vendor APM .so extensions, and ready-to-use config and PHP examples."
author: Rapira Team
image: /blog/why-opentelemetry/preview.jpg
imageDark: /blog/why-opentelemetry/preview-dark.jpg
---

Logs record individual failures, and metrics show aggregate latency spikes. Neither follows one request across proxy, PHP worker, database query, and downstream API. OpenTelemetry distributed tracing connects every hop under one W3C `traceparent` context so you see where time went.

Rapira builds OpenTelemetry tracing directly into the Rust server on the official OpenTelemetry Rust SDK (`0.33.1`). Tracing stays off by default with zero runtime overhead until you enable `[otel]` or set `OTEL_*` environment variables.

> [!NOTE]
> Native OpenTelemetry tracing ships in Rapira `v0.11.0` ([`rapira-rs/rapira#53`](https://github.com/rapira-rs/rapira/issues/53)).

## Skip vendor APM `.so` extensions

You do not need separate Datadog (`ddtrace.so`) or New Relic (`newrelic.so`) PHP extensions to trace applications on Rapira. Enable `[otel]` in `rapira.toml` to send standard OTLP traces (`http/protobuf`, `http/json`, or `grpc`). Export straight to Datadog, New Relic, Honeycomb, Grafana Cloud, Jaeger, or an OpenTelemetry Collector.

- **Zero PHP ABI coupling and lower RAM use:** One shared Rust `BatchSpanProcessor` serves every HTTP and gRPC worker thread without loading or recompiling per-worker ZTS `.so` extensions across PHP updates.
- **No blocking socket I/O in PHP workers:** PHP threads stay focused on handling requests while the Rust I/O runtime batches and exports spans asynchronously.
- **No vendor lock-in:** Switch observability backends by updating `endpoint` and one header without touching PHP code or container builds.
- **Measured low overhead:** In pinned 4-worker HTTP dispatcher benchmarks (`575,416 req/s` disabled), host spans add `2.63%` throughput overhead with `OTEL_TRACES_SAMPLER=always_off` and `10.18%` at `100%` sampling (`always_on`).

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

The `[otel]` section accepts only four keys: `endpoint`, `protocol` (`"http/protobuf"`, `"http/json"`, or `"grpc"`), `service_name`, and `[otel.headers]`. Standard `OTEL_*` environment variables configure sampling (`OTEL_TRACES_SAMPLER`, `OTEL_TRACES_SAMPLER_ARG`), batching (`OTEL_BSP_*`), compression (`OTEL_EXPORTER_OTLP_COMPRESSION`), and headers (`OTEL_EXPORTER_OTLP_HEADERS`, which merge with and override matching `[otel.headers]` keys).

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

Add `,compute_stats=true` to `OTEL_EXPORTER_OTLP_TRACES_HEADERS` if you want Datadog direct intake to generate trace metrics.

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

In high-traffic production services, add ratio sampling and gzip compression before starting Rapira:

```bash
OTEL_TRACES_SAMPLER=parentbased_traceidratio \
OTEL_TRACES_SAMPLER_ARG=0.1 \
OTEL_EXPORTER_OTLP_COMPRESSION=gzip \
OTEL_EXPORTER_OTLP_HEADERS="api-key=<KEY>" \
rapira serve rapira.toml
```

## Emit child spans from PHP

PHP workers receive the updated `traceparent` header in `$_SERVER['HTTP_TRACEPARENT']` (Classic and Worker), `$exchange->getRequest()->headers['traceparent'][0]` (HTTP Dispatcher), or `$call->getContext()->metadata->values('traceparent')[0]` (gRPC). Check the `-01` sampled flag and submit child spans through `Rapira\OpenTelemetry\export_span()`:

```php
<?php

use Rapira\OpenTelemetry\Scope;
use Rapira\OpenTelemetry\Trace\Event;
use Rapira\OpenTelemetry\Trace\Span;
use Rapira\OpenTelemetry\Trace\SpanKind;
use Rapira\OpenTelemetry\Trace\Status;
use Rapira\OpenTelemetry\Trace\StatusCode;
use function Rapira\OpenTelemetry\export_span;

$parts = explode('-', $_SERVER['HTTP_TRACEPARENT'] ?? '');

// Emit child spans only when the host sampled the trace (-01).
if (count($parts) === 4 && $parts[3] === '01') {
    $startNs = (int) round(microtime(true) * 1_000_000_000);
    $startMono = hrtime(true);

    // Run database queries or external API calls here.
    $eventNs = $startNs + (hrtime(true) - $startMono);
    $endNs = $startNs + (hrtime(true) - $startMono);

    export_span(new Span(
        traceId: $parts[1],
        spanId: bin2hex(random_bytes(8)),
        parentSpanId: $parts[2],
        name: 'db.select.orders',
        kind: SpanKind::Client,
        startTime: $startNs,
        endTime: $endNs,
        scope: new Scope('orders.db', '1.0.0'),
        status: new Status(StatusCode::Ok),
        attributes: ['db.system.name' => 'postgresql', 'order.id' => 42],
        events: [new Event('query.completed', $eventNs)],
    ));
}
```

`export_span()` never blocks and never throws for valid `Span` objects, and becomes a no-op when OpenTelemetry is disabled. If you pass an invalid ID or the bounded `BatchSpanProcessor` queue fills, Rapira drops the span safely. Each drop increments `rapira_otel_spans_dropped_total` on `[observability.metrics]`.

Read [Configuration](/docs/configuration/), [Metrics and health checks](/docs/observability/), and [Logging](/docs/logging/) for related server settings, or follow [`rapira-rs/rapira#53`](https://github.com/rapira-rs/rapira/issues/53) for implementation details.
