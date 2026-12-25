---
title: Releases
description: "Release highlights, breaking changes, upgrade guides, and examples for Rapira releases."
---

Open the [Download](/download/) page for Linux, macOS, and Windows binaries, packages, and SHA-256 checksums.

## v0.12.0 {#v0-12-0}

Rapira v0.12.0 adds native key-value storage with in-memory and Redis/Valkey drivers, the shared `Rapira\Future` async handle, and the `rapira php` CLI subcommand. It also adds Classic and Worker `flush()` streaming, Linux `x86_64` and `arm64` PGO release builds, multi-arch Alpine musl Docker images with SLSA provenance, direct RFC 9110 static file serving, and startup `RLIMIT_NOFILE` raising.

### Key-value storage, `Rapira\Future`, and per-handle timeouts {#v0-12-0-kv icon="layers" badge="major"}

Configure named storages under `[kv.<name>]` in `rapira.toml` with the built-in `memory` or `redis` (standalone, Cluster, and Sentinel) drivers and access them from Classic, Worker, or Dispatcher mode through `\Rapira\Kv\get_client()`. Every storage operation returns a `\Rapira\Future` (`isComplete()` and `await()`), and `KvStorage::withTimeout(?int $timeout)` bounds operations from invocation across connect, reconnect, and response. See [Key-value storage](/docs/kv/) and [The `[kv]` section](/docs/configuration/#kv).

### Built-in `rapira php` CLI subcommand {#v0-12-0-cli icon="package" badge="major"}

Run standalone CLI scripts with `rapira php [-c PATH] [-n] [-d KEY=VAL] <SCRIPT> [ARGS...]` in classic mode (`PHP_SAPI === "cli"`) with standard CLI INI defaults and no server plugin classes. See [Running PHP CLI commands](/docs/cli/#php-cli).

### Streaming output on `flush()` in Classic and Worker modes {#v0-12-0-flush icon="stream"}

Calling `\flush()` in Classic or Worker mode commits headers and streams output chunk by chunk with 64 KiB write coalescing, `Content-Length` enforcement, and client-disconnect abort handling while keeping zero-copy buffering for non-flushed responses. See [Response transmission](/docs/http/#response-transmission) and [Streaming and large responses](/docs/classic/#large-responses).

### Linux PGO builds, Alpine musl images, and SLSA provenance {#v0-12-0-packages icon="bolt"}

Linux `x86_64` and `arm64` release binaries (dynamic and static) and Debian Trixie/Distroless Docker images now ship with native Profile-Guided Optimization. Multi-arch (`amd64` and `arm64`) Alpine musl images (`php8.4-alpine`, `php8.5-alpine`, `php8.6-alpine`) join Debian Trixie and Distroless via Docker Bake, with signed SLSA v1.0 provenance attestations pushed to GHCR. See [Docker](/docs/intro/installation/#docker) and [Verifying checksums](/docs/intro/installation/#verifying-checksums).

### Runtime, HTTP, static files, gRPC, and OpenTelemetry improvements {#v0-12-0-fixes icon="package"}

- **Startup `RLIMIT_NOFILE` and `EMFILE` logging:** Raises the soft file descriptor limit up to `min(rlim_max, 524288)` on Unix startup without lowering higher limits and logs `EMFILE`/`ENFILE` accept exhaustion at `error` level with rate limiting.
- **Direct RFC 9110 static file serving:** Replaces `tower-http::ServeDir` with direct serving, content-hashed strong ETags, reusable byte-range buffers, and response-selection validation.
- **HTTP, uploads, and gRPC hardening:** Keeps upload spool files alive until Dispatcher finalizes the exchange, batches multipart parsing (`+274%` batched throughput), rejects repeated multipart parameters, supports multipart offsets above 4 GiB, allows the 5-byte gRPC frame prefix within the 4 MiB message limit, and enforces deadlines through response encoding.
- **Pidfiles, Unix sockets, VFS, and OpenTelemetry:** Locks pidfiles and serializes Unix socket startup, isolates per-handle `php://input` cursors, aligns `/app` VFS `glob()` and removes `php_strlcat` for glibc 2.38+ compatibility, finishes pending OTLP span exports within the stop deadline, and switches `rustls` TLS from `ring` to `aws-lc-rs`.

## v0.11.0 {#v0-11-0}

Rapira v0.11.0 adds native OpenTelemetry tracing with PHP span export and allows each HTTP or gRPC dispatcher worker thread to handle up to 128 concurrent units with PHP Fibers. It also removes non-thread-safe (NTS) PHP support, drops Oniguruma (`--disable-mbregex`), adopts C23, bounds Connect JSON decode memory, and accelerates static-file cache misses.

### Breaking changes and how to upgrade {#v0-11-0-breaking-changes icon="warning" badge="breaking"}

#### 1. ZTS PHP required (NTS removed) {icon="warning"}

Rapira removes NTS PHP fallback paths and NTS build targets. Self-hosted builds must link thread-safe (ZTS) PHP with `--enable-zts --disable-zend-signals` and reject NTS headers at build time. See [Build from source](/docs/intro/build-from-source/) and [Installation](/docs/intro/installation/).

#### 2. `mbregex` and Oniguruma removed {icon="warning"}

Linux and macOS release archives, PHP build flags, and PHP 8.6 Docker images build `mbstring` with `--disable-mbregex` and drop Oniguruma. Replace `mb_ereg*()` and `mb_split()` calls with PCRE functions using the `/u` modifier after converting non-UTF-8 strings to UTF-8. See [Installation](/docs/intro/installation/).

#### 3. C23 compiler and `libclang` 18 required for source builds {icon="warning"}

C SAPI sources and Bindgen now pass `-std=gnu23`. Building from source on Linux requires GCC 14 or newer (or Clang 18 or newer) and `libclang` 18 or newer (`LIBCLANG_PATH` when the system `libclang-dev` package is older). See [Build from source](/docs/intro/build-from-source/).

---

### Native OpenTelemetry tracing and PHP span export {#v0-11-0-otel icon="layers" badge="major"}

Rapira adds built-in OpenTelemetry trace export configured via `[otel]` or standard `OTEL_*` environment variables over OTLP (`http/protobuf`, `http/json`, or `grpc`, with TLS disabled on `unix:` socket endpoints). The server emits HTTP and gRPC host spans, extracts and replaces incoming W3C `traceparent` headers while preserving `tracestate` and `baggage`, and exposes `rapira_otel_spans_dropped_total` on `/metrics`.

PHP applications can emit child spans through [`rapira/opentelemetry`](https://github.com/rapira-rs/sdk-php) or the built-in `Rapira\OpenTelemetry\export_span()` runtime API. In Worker mode, call `\OpenTelemetry\API\Globals::tracerProvider()` before the `handle_request()` loop so SDK shutdown callbacks do not stop export after the first request. See [OpenTelemetry](/docs/opentelemetry/) and [Shutdown functions](/docs/worker/#shutdown-functions).

### Concurrent dispatcher units with PHP Fibers {#v0-11-0-dispatcher icon="bolt" badge="major"}

Each HTTP and gRPC dispatcher worker thread can hold up to 128 unsettled units concurrently so PHP Fiber event loops can multiplex I/O-bound work via `tryReceive()`. Rapira reserves per-unit body budget leases until PHP reads the payload, releases Rust body and multipart buffers right after memoization, extends `max_execution_time` and watchdog activity as concurrent units settle, and reclaims leaked Fiber C stacks during unclean request shutdown.

See [Dispatcher mode](/docs/dispatcher/#concurrent-exchanges) and [gRPC](/docs/grpc/#concurrent-calls).

### Connect JSON limits, static-file speed, and runtime fixes {#v0-11-0-fixes icon="package"}

- **Connect JSON float round-tripping and decode bounds:** Preserves 17-digit doubles and `FLT_MAX` cleanly via `serde_json` `float_roundtrip`, and limits Connect JSON request decoding to 32 MiB per field and protobuf nesting depth 100 in one streaming pass.
- **`ErrorDetail` reflection and streaming Fiber safety:** Blocks `ReflectionClass::newInstanceWithoutConstructor()` on `ErrorDetail` and prevents `ServerStreamingCall::respond()` from resuming a generator already running on another Fiber.
- **Static-file miss-path throughput:** Probes metadata before path canonicalization, skips write locks on misses, rejects trailing slashes early, and caches the canonical root by `(dev, ino)` and TTL.
- **VFS and runtime stability:** Resolves dangling symlinks before `open_basedir` checks in `/app` VFS openers, applies Unix socket permissions before `listen()`, yields queued units to idle workers during blocking busy receives, and stops timed-out response writes early.

## v0.10.0 {#v0-10-0}

Rapira v0.10.0 moves to a single-process ZTS worker thread runtime and adds gRPC server streaming and remote descriptor URLs. It also adds `rapira pack` with an in-memory `/app` VFS, built-in HTTP compression middleware, PHP 8.6, static Linux binaries, and Distroless container images.

### Breaking changes and how to upgrade {#v0-10-0-breaking-changes icon="warning" badge="breaking"}

#### 1. Update `rapira.toml` server and pool keys {icon="warning"}

Rapira rejects unknown keys at startup. Apply these renames and removals to `rapira.toml`:

- Rename `[supervisor]` to `[server]`.
- Rename `process_control_timeout_secs` to `stop_timeout_secs`.
- Rename `[http.pool].processes` and `[grpc.pool].processes` to `workers`.
- Remove `[http.pool].max_memory_mb`, `[grpc.pool].max_memory_mb`, and `[http].io_threads`.
- Check relative `unix:` listen paths in `[http]`, `[grpc]`, and `[observability]`. They now resolve against the directory of `rapira.toml` instead of the current working directory.

Before (v0.9):

```toml
[supervisor]
pidfile = "/run/rapira.pid"
process_control_timeout_secs = 30

[http]
listen = "127.0.0.1:8000"
io_threads = 2

[http.pool]
entrypoint = "public/index.php"
mode = "worker"
processes = 4
max_memory_mb = 256
```

After (v0.10):

```toml
[server]
pidfile = "/run/rapira.pid"
stop_timeout_secs = 30

[http]
listen = "127.0.0.1:8000"

[http.pool]
entrypoint = "public/index.php"
mode = "worker"
workers = 4
```

See [Configuration](/docs/configuration/) for every supported key.

#### 2. Switch self-hosted PHP embeds to ZTS and check OPcache versions {icon="warning"}

One server process now runs PHP workers as [threads](/docs/process-model/). Release binaries, packages, and container images ship thread-safe (ZTS) PHP.

- On Linux and macOS source builds, configure PHP with `--enable-zts --disable-zend-signals --enable-embed=shared`. See [Build from source](/docs/intro/build-from-source/).
- A custom NTS `libphp` build on Linux or macOS still runs, but allows only one pool and clamps `workers` to `1`.

> [!WARNING]
> **OPcache multi-worker requirement**
>
> Running more than one worker across all pools with OPcache enabled requires PHP **8.4.29**, **8.5.14**, **8.6.1**, or newer. On older patch releases, set total workers to `1` or set `opcache.enable = 0`.

#### 3. Update Dockerfiles for complete ZTS images and `redis` removal {icon="warning"}

`ghcr.io/rapira-rs/rapira` tags (`php8.4`, `php8.5`, `php8.6`) are now complete Debian Trixie ZTS images instead of a `scratch` payload for `COPY --from`. They build on the [official PHP images](https://hub.docker.com/_/php) (`php:8.4-zts-trixie`, `php:8.5-zts-trixie`, and `php:8.6-cli-trixie`). Rapira also removed the `redis` PHP extension because `redis` is unsafe under ZTS PHP.

Replace `COPY --from` layers with `FROM ghcr.io/rapira-rs/rapira:php8.6` or `FROM ghcr.io/rapira-rs/rapira:php8.6-distroless`:

```dockerfile
FROM ghcr.io/rapira-rs/rapira:php8.6
WORKDIR /app
COPY . /app
CMD ["rapira", "serve", "/app/rapira.toml"]
```

> [!WARNING]
> Replace the `redis` extension with a pure-PHP client such as Predis, or build a ZTS-safe extension. See [Docker](/docs/intro/installation/#docker) and [Distroless](/docs/intro/installation/#distroless).

#### 4. Remove deleted Prometheus metrics {icon="warning"}

Because workers run as threads in one process, Rapira removed these per-process metric families from `/metrics`:

- `rapira_worker_exits_total`
- `rapira_worker_rss_bytes`
- `rapira_worker_pss_bytes`

Remove these series from Prometheus dashboards and alert rules. Monitor process memory through container or host metrics instead. See [Metrics and health checks](/docs/observability/).

#### 5. Do not retain `$call->getResponseMetadata()` past call finalization {icon="warning"}

In the gRPC plugin, `$call->getResponseMetadata()` returns the call object itself (`UnaryCall` or `ServerStreamingCall`). Do not store that return value in a property or static variable across iterations.

```php
$call->getResponseMetadata()->addHeader('x-server', 'rapira');
$call->respond($payload);
```

See [Metadata](/docs/grpc/#metadata).

#### 6. Validate `Content-Length` headers in HTTP Dispatcher mode {icon="warning"}

`Exchange::writeHead()` throws `\ValueError` if `content-length` repeats or is not a non-negative integer. Remove duplicate `Content-Length` entries before calling `writeHead()`. See [Dispatcher mode](/docs/dispatcher/).

---

### gRPC server streaming and remote descriptor sets {#v0-10-0-grpc icon="stream" badge="major"}

Rapira serves server-streaming RPCs over gRPC, binary gRPC-Web, and Connect streaming. `GrpcDispatcher::receive()` returns either a `UnaryCall` or a `ServerStreamingCall`.

Define a server-streaming method in `proto/echo.proto` and build the descriptor set:

```protobuf
syntax = "proto3";

package example.v1;

service Echo {
  rpc Echo(EchoMessage) returns (EchoMessage);
  rpc Watch(EchoMessage) returns (stream EchoMessage);
}

message EchoMessage {
  string text = 1;
}
```

```sh
buf build proto --as-file-descriptor-set -o api.binpb
```

Handle unary and server-streaming calls in `grpc.php` by passing a `\Generator` to `ServerStreamingCall::respond()`:

```php
<?php

use Rapira\Exception\ClosedException;
use Rapira\Exception\WorkDiscardedException;
use Rapira\Grpc\ServerStreamingCall;
use Rapira\Grpc\UnaryCall;

$dispatcher = Rapira\get_dispatcher();

try {
    while (true) {
        $call = $dispatcher->receive();

        try {
            if ($call instanceof ServerStreamingCall) {
                $call->getResponseMetadata()->addHeader('x-stream', '1');
                $call->respond((static function (string $request): \Generator {
                    for ($i = 0; $i < 3; $i++) {
                        yield $request;
                    }
                })($call->getMessage()));
            } elseif ($call instanceof UnaryCall) {
                $call->respond($call->getMessage());
            }
        } catch (WorkDiscardedException) {
            continue;
        }
    }
} catch (ClosedException) {
    return;
}
```

You can load `[grpc].descriptor_set` from an `http://` or `https://` URL at startup. The `auth` interceptor checks bearer tokens with constant-time SHA-256 comparison:

```toml
[grpc]
listen = "127.0.0.1:50051"
descriptor_set = "https://schemas.example.com/echo/v1/api.binpb"
reflection = true
interceptors = ["auth"]

[grpc.auth]
tokens_file = "grpc-tokens"

[grpc.pool]
entrypoint = "grpc.php"
mode = "dispatcher"
workers = 2
```

Test the streaming endpoint with `grpcurl`:

```sh
grpcurl -plaintext -H 'authorization: Bearer ci.deploy-token' -d '{"text":"hello"}' 127.0.0.1:50051 example.v1.Echo/Watch
```

See [Server-streaming calls](/docs/grpc/#server-streaming), [Load the descriptor set from a URL](/docs/grpc/#descriptor-set-url), and [Authentication](/docs/grpc/#authentication).

### Packing applications with `rapira pack` and `/app` VFS {#v0-10-0-pack icon="package" badge="major"}

`rapira pack` embeds your PHP application, `rapira.toml`, and an optional `php.ini` into a 64-bit Linux ELF or macOS Mach-O `rapira` executable.

Pack an application directory, then run the output binary directly from memory:

```bash
rapira pack . -o dist/my-app --php-ini php.ini
./dist/my-app
```

Combine a [static Linux binary](/docs/intro/installation/#static-linux) with `--base` to create one self-contained executable with PHP and your application embedded:

```bash
rapira pack . -o dist/my-app --base ./rapira-v0.10.0-php8.6-linux-x86_64-static/bin/rapira
./dist/my-app
```

> [!NOTE]
> **In-memory `/app` VFS requires PHP 8.5 or newer**
>
> On PHP 8.5 and PHP 8.6, the packed executable mounts your files read-only in memory at `/app` without extracting files. It supports PHP streams, `stat`, `glob`, `SplFileInfo`, `SplFileObject`, `opcache.preload`, `open_basedir`, static files, and `Exchange::sendFile()`.

On PHP 8.4, or when an application needs files on disk, extract the bundle once with `--extract-dir` or `RAPIRA_EXTRACT_DIR`:

```bash
./dist/my-app --extract-dir /var/cache/my-app
```

See [Packing an application](/docs/packing/), [In-memory `/app` VFS](/docs/packing/#vfs), and [Extract to disk](/docs/packing/#extract-dir).

### Single-process ZTS runtime and pool controls {#v0-10-0-runtime icon="layers" badge="major"}

v0.10 adds [pool environment variables](/docs/configuration/#http-pool-env), CPU execution clocks, boot failure backoff, [live object inspection](/docs/worker/#object-inspection), and coordinated OPcache reloads.

Configure pool environment variables, CPU time measurement, and boot limits in `rapira.toml`:

```toml
[server]
pidfile = "/run/rapira.pid"
stop_timeout_secs = 30

[http]
listen = "127.0.0.1:8000"

[http.pool]
entrypoint = "public/index.php"
mode = "worker"
workers = 4
execution_clock = "cpu"
max_boot_failures = 5
request_terminate_timeout_secs = 30

[http.pool.env]
APP_ENV = "prod"
APP_DEBUG = "0"
```

Inspect live PHP objects in Worker or Dispatcher mode without adding strong references:

```php
$counts = \Rapira\count_objects();
\Rapira\log('live objects', \Rapira\LogLevel::Info, [
    'orders' => $counts[App\Order::class] ?? 0,
]);

$instances = \Rapira\get_objects([App\Order::class]);
foreach ($instances as $order => $_) {
    // Inspect each retained object weakly.
}
```

On Linux and macOS, switch a symlinked deployment release and reload every pool with coordinated OPcache resets:

```bash
ln -sfn /srv/releases/2026-12-03 /srv/current
kill -HUP "$(cat /run/rapira.pid)"
```

See [Process model](/docs/process-model/), [The `[http.pool]` table](/docs/configuration/#http-pool), and [Exit codes](/docs/cli/#exit-codes).

### HTTP compression middleware and I/O performance {#v0-10-0-http icon="bolt"}

HTTP connections run on dedicated single-threaded `LocalSet` I/O shards with streaming multipart parsing and zero-copy raw body chunks.

Enable built-in `zstd` and `gzip` response compression with `"compress"` in `http.middleware`:

```toml
[http]
listen = "127.0.0.1:8000"
middleware = ["compress", "static"]

[http.compress]
min_size = 1024
gzip_level = 4
zstd_level = 3

[http.static]
root = "public"
forbid = [".php"]
```

> [!TIP]
> Put `"compress"` before `"static"` in `http.middleware` to compress both static files and PHP responses.

Verify compression with `curl`:

{{< code-group >}}
{{< code-tab label="Linux / macOS" >}}
```bash
curl -i -H 'Accept-Encoding: zstd, gzip' http://127.0.0.1:8000/app.js
```
{{< /code-tab >}}
{{< code-tab label="Windows" >}}
```powershell
curl.exe -i -H "Accept-Encoding: zstd, gzip" http://127.0.0.1:8000/app.js
```
{{< /code-tab >}}
{{< /code-group >}}

The static middleware shares its file cache across the server process and detects atomic renames by file identity. It also confines symbolic links inside the configured static root on both disk and `/app` VFS.

See [The `[http.compress]` table](/docs/configuration/#http-compress), [HTTP requests and responses](/docs/http/), and [Static files](/docs/static-files/).

### Static Linux binaries, Distroless images, and PHP 8.6 {#v0-10-0-distribution icon="download"}

v0.10 adds PHP 8.6 builds and static single-binary Linux tarballs (`-static.tar.gz` for PHP 8.5 and 8.6). It also ships non-root Distroless container images on `gcr.io/distroless/cc-debian13:nonroot`. Container images rebuild automatically when the official PHP or Distroless base images update.

Download and verify a static Linux binary:

```bash
curl -LO https://github.com/rapira-rs/rapira/releases/download/v0.10.0/rapira-v0.10.0-php8.6-linux-x86_64-static.tar.gz
curl -LO https://github.com/rapira-rs/rapira/releases/download/v0.10.0/rapira-v0.10.0-SHA256SUMS.txt
sha256sum -c --ignore-missing rapira-v0.10.0-SHA256SUMS.txt
tar xzf rapira-v0.10.0-php8.6-linux-x86_64-static.tar.gz
./rapira-v0.10.0-php8.6-linux-x86_64-static/bin/rapira --version
```

Run an application in a read-only Distroless container:

```dockerfile
FROM ghcr.io/rapira-rs/rapira:php8.6 AS builder
WORKDIR /src
COPY . /src
RUN rapira pack /src -o /usr/local/bin/my-app

FROM ghcr.io/rapira-rs/rapira:php8.6-distroless
COPY --from=builder /usr/local/bin/my-app /usr/local/bin/my-app
ENTRYPOINT ["/usr/local/bin/my-app"]
CMD []
```

```bash
docker build -t my-app .
docker run --init --read-only --tmpfs /tmp:rw,mode=1777 -p 8000:8000 my-app
```

See [Static Linux binaries](/docs/intro/installation/#static-linux), [Distroless](/docs/intro/installation/#distroless), and [Download](/download/).

## Earlier releases {#earlier-releases}

- **[v0.9.2](https://github.com/rapira-rs/rapira/releases/tag/v0.9.2)** (2026-11-01): App recycling at `max_requests` and on reload, `HttpDispatcherInfo::serverName()` and `serverPort()`, HTTP/gRPC drain fixes, and the Sodium extension. Read the [Rapira 0.9.2 post](/blog/rapira-0-9-2/).
- **[v0.9.1](https://github.com/rapira-rs/rapira/releases/tag/v0.9.1)** (2026-10-07): Fixed `isCancelled()` and `isFinalized()` crashes in x86-64 release builds and HTTP/1.1 `Transfer-Encoding` and `Connection` header handling.
- **[v0.9.0](https://github.com/rapira-rs/rapira/releases/tag/v0.9.0)** (2026-10-05): Independent HTTP and gRPC worker pools, unary gRPC/gRPC-Web/Connect plugin with bearer-token auth, Prometheus `/metrics`, `/livez` and `/readyz` probes, and bundled PHP extensions.
- **[v0.8.1](https://github.com/rapira-rs/rapira/releases/tag/v0.8.1)** (2026-09-05): Improved HTTP connection distribution across workers on Linux.
- **[v0.8.0](https://github.com/rapira-rs/rapira/releases/tag/v0.8.0)** (2026-09-02): Hyper and Tower HTTP/1.1 server, `\Rapira\Mode` runtime API, and static file serving with an in-memory cache.
