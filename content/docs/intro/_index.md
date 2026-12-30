---
title: What is Rapira?
description: Rapira is a PHP application server written in Rust. It supports Classic, Worker, and Dispatcher modes.
aliases: ["/docs/"]
---

The RoadRunner maintainers design and implement Rapira, a PHP application server written in Rust. One server process runs HTTP and [gRPC](/docs/grpc) pools of embedded thread-safe (ZTS) PHP worker threads. Each protocol has its own listener, queue, and worker pool.

Serving HTTP and gRPC requires no separate `php` binary on the host because Rapira embeds or bundles `libphp`. To add extensions such as `mongodb` or `amqp`, install or load ZTS extensions in Docker or via `php.ini`. See [PHP extensions](/docs/php-extensions/). Run `bin/console`, `artisan`, or PHP scripts directly with `rapira php`, available in Rapira v0.12.0 and later. Run Composer with Docker or a host `php` binary. See [Running PHP CLI commands](/docs/cli/#php-cli).

## HTTP

Rapira includes an HTTP server using dedicated single-threaded I/O shards. It serves HTTP/1.1, HTTP/1.0, optional HTTP/2 via [`[http.http2]`](/docs/configuration#http-http2), and optional experimental HTTP/3 over QUIC via [`[http.http3]`](/docs/configuration#http-http3). It listens on plain TCP, Unix sockets, or native TLS and mTLS with [`[http.tls]`](/docs/configuration#http-tls). You can also put a [TLS termination proxy](/docs/deployment) in front of Rapira.

Rapira supports three [PHP execution modes](/docs/execution-modes). Classic and Worker handle one request at a time per worker thread, while Dispatcher handles up to 128 concurrent requests per worker thread with PHP Fibers:

- **Classic:** Rapira runs the entry script in a fresh PHP request each time, like php-fpm.
- **Worker:** Rapira initializes the application once and loops over requests while refilling PHP superglobals.
- **Dispatcher:** Rapira initializes the application once and delivers each request as an object through a PHP API call.

## gRPC

Rapira serves gRPC, gRPC-Web, and Connect calls on one listener. PHP receives and returns binary protobuf messages through a Dispatcher pool. The server loads service schemas from a binary descriptor set before workers start.

HTTP and gRPC can run together in one server with separate entry scripts. See [gRPC](/docs/grpc) for setup and client examples.

## Metrics and health checks

An optional `[observability]` section starts a separate non-PHP listener thread. `[observability.metrics]` enables Prometheus metrics at `/metrics`. `[observability.probes]` enables `/livez` and `/readyz` health probes. See [Metrics and health checks](/docs/observability).

## OpenTelemetry

An optional `[otel]` section (or `OTEL_TRACES_EXPORTER=otlp`, `OTEL_EXPORTER_OTLP_TRACES_ENDPOINT`, or `OTEL_EXPORTER_OTLP_ENDPOINT`) exports distributed traces over OTLP (`http/protobuf`, `http/json`, or `grpc`) in Rapira `v0.11.0` and later. Rapira creates host server spans for HTTP and gRPC requests, replaces incoming `traceparent` headers, and lets PHP submit child spans via `Rapira\OpenTelemetry\export_span()`. See [OpenTelemetry](/docs/opentelemetry/).

## Key-value storage

Optional `[kv.<name>]` tables configure shared key-value storages backed by process-wide in-memory caching (`memory`) or Redis and Valkey (`redis`) in Rapira `v0.12.0` and later. PHP accesses configured storages in any execution mode through `\Rapira\Kv\get_client()` and collects results with `Rapira\Future`. See [Key-value storage](/docs/kv/).
