---
title: Configuration
description: "All rapira.toml keys, types, defaults, and validation rules."
---

Pass the configuration file path as the sole argument to `rapira serve` (a packed executable loads its embedded `rapira.toml` automatically; see [Packing an application](/docs/packing)):

```sh
rapira serve /etc/rapira/rapira.toml
```

Configure at least one protocol section: `[http]`, `[grpc]`, or both. Optional sections are `[kv.<name>]` (key-value storage), `[observability]` (metrics and health probes), `[otel]` (OpenTelemetry trace export), `[server]` (server-wide settings), and `[log]` (stderr logging). Omitted keys use built-in defaults.

> [!NOTE]
> **Upgrading from v0.9?** v0.10 renames `[supervisor]` to `[server]`, `process_control_timeout_secs` to `stop_timeout_secs`, and `processes` to `workers`, and removes `max_memory_mb` and `io_threads`. See [Breaking changes and how to upgrade](/docs/releases/#v0-10-0-breaking-changes).

## Complete `rapira.toml`

Each enabled pool requires `entrypoint`. Some features pair a list entry with a table: `"static"` requires `[http.static]` (with `root`), `"compress"` accepts an optional `[http.compress]` table, and gRPC `"auth"` requires `[grpc.auth]`.

```toml
[http]
listen = "127.0.0.1:8000"
server_name = "localhost"             # Optional. Sets SERVER_NAME for PHP.
server_port = 8000                    # Optional. Defaults to the TCP listen port.
max_body_size_mb = 8                  # Optional. Returns 413 for larger request bodies.
write_timeout_secs = 30               # Optional. Closes stalled connections or resets HTTP/2 or HTTP/3 streams.
keepalive_timeout_secs = 60           # Optional. Limits idle waits and request reads.
middleware = ["compress", "static"]   # Optional. Runs outermost-first.

[http.static]                         # Required when middleware contains "static".
root = "public"                       # Required. Relative paths use this file's directory.
forbid = [".php"]                     # Optional. Suffixes never served as static files.

[http.compress]                       # Optional when middleware contains "compress".
min_size = 1024                       # Optional. Minimum response size in bytes.
gzip_level = 4                        # Optional. Compression level 1..=9.
zstd_level = 3                        # Optional. Compression level 1..=19.

[http.tls]                            # Optional. TLS and mTLS for TCP listeners only.
cert = "server.pem"                   # Required. PEM leaf certificate and chain.
key = "server.key"                    # Required. PEM private key.
# client_ca = "ca.pem"                # Required for "optional" or "required"; rejected for "none".
client_auth = "none"                  # Optional. "none", "optional", or "required".
min_version = "1.2"                   # Optional. "1.2" or "1.3".
handshake_timeout_secs = 10           # Optional. Handshake limit in seconds (1..=86400).

[http.http2]                          # Optional. Disabled by default even with [http.tls].
h2c = false                           # Optional. Enables plaintext prior-knowledge HTTP/2.
concurrent_streams_limit = 100        # Optional. Max concurrent streams (1..=1024).
header_list_limit_bytes = 65536       # Optional. Max HPACK-decoded header list (1..=16777216).
keepalive_interval_secs = 10          # Optional. Idle PING interval in seconds (1..=86400).
keepalive_timeout_secs = 10           # Optional. PING response timeout in seconds (1..=86400).

[http.http3]                          # Optional experimental HTTP/3 over QUIC. Requires [http.tls].
# listen = "0.0.0.0:443"              # Optional UDP bind override. Defaults to the bound TCP address.
# alt_svc_port = 443                  # Optional Alt-Svc port override. Defaults to the bound UDP port.
alt_svc_max_age_secs = 86400          # Optional Alt-Svc max-age (0..=31536000). 0 omits Alt-Svc.
concurrent_streams_limit = 100        # Optional. Max concurrent bidi streams (1..=1024).
header_list_limit_bytes = 65536       # Optional. Max decoded header list bytes (1..=16777216).
idle_timeout_secs = 60                # Optional. QUIC idle connection timeout (1..=86400).

[http.sendfile]                       # Optional. Sets the sendFile() root in Dispatcher mode.
root = "public"                       # Optional. Defaults to the entry script directory.

[http.uploads]                        # Optional. Multipart limits in Dispatcher mode.
dir = "/var/spool/rapira"             # Optional. Defaults to the system temporary directory.
max_file_size_mb = 2                  # Optional. Limits one file part.
max_field_size_kb = 256               # Optional. Limits one field part.
max_files = 20                        # Optional. Limits file parts per request.
max_parts = 1024                      # Optional. Limits all parts per request.
max_part_headers = 32                 # Optional. Limits headers per part.

[http.pool]                           # Worker pool for the HTTP listener.
entrypoint = "index.php"              # Relative paths use this file's directory.
mode = "dispatcher"                   # "classic", "worker", or "dispatcher". Default: "dispatcher".
workers = 4                           # Fixed worker thread count.
max_requests = 0                      # Recycles the app after this unit count. 0 disables.
max_boot_failures = 5                 # Consecutive boot failures before exit 70. 0 allows unlimited retries.
request_terminate_timeout_secs = 0    # Wall-clock watchdog limit per unit. 0 disables.
execution_clock = "wall"              # "wall" or "cpu" for Linux per-thread timers. Default: "wall".

[http.pool.env]                       # Optional. Pool environment variables for PHP.
APP_ENV = "prod"

[grpc]
listen = "127.0.0.1:50051"
descriptor_set = "api.binpb"          # Required. File path or http(s) URL of a FileDescriptorSet.
services = ["example.v1.Echo"]        # Optional. Defaults to top-level services in the set.
reflection = false
default_timeout_secs = 30             # Optional. Deadline when client sends no timeout.
max_timeout_secs = 60                 # Optional. Upper cap for client timeouts.
keepalive_interval_secs = 10          # Optional. Idle seconds before an HTTP/2 PING.
keepalive_timeout_secs = 10           # Optional. Closes connections that miss PING replies.
interceptors = ["auth"]               # Optional. Runs in list order.

[grpc.auth]                           # Required when interceptors contains "auth".
tokens_file = "grpc-tokens"           # Required. One bearer token per line.

[grpc.tls]                            # Optional. TLS and mTLS for TCP listeners only.
cert = "server.pem"                   # Required. PEM leaf certificate and chain.
key = "server.key"                    # Required. PEM private key.
# client_ca = "ca.pem"                # Required for "optional" or "required"; rejected for "none".
client_auth = "none"                  # Optional. "none", "optional", or "required".
min_version = "1.2"                   # Optional. "1.2" or "1.3".
handshake_timeout_secs = 10           # Optional. Handshake limit in seconds (1..=86400).

[grpc.pool]
entrypoint = "grpc.php"
mode = "dispatcher"                   # Required mode for gRPC.
workers = 4
max_requests = 0
max_boot_failures = 5
request_terminate_timeout_secs = 0
execution_clock = "wall"

[observability]                       # Optional. Dedicated non-PHP thread for metrics and probes.
listen = "127.0.0.1:9180"             # Required.
keepalive_timeout_secs = 60           # Optional.

[observability.metrics]               # Enables GET /metrics. Enable this, probes, or both.

[observability.probes]                # Enables GET /livez and GET /readyz.

[otel]                                # Optional. OpenTelemetry OTLP trace export.
endpoint = "http://127.0.0.1:4318"    # Optional. Defaults to OTEL_* env, localhost:4318 (HTTP), or localhost:4317 (gRPC).
protocol = "http/protobuf"            # "http/protobuf", "http/json", or "grpc".
service_name = "my-php-app"           # Optional. Overrides OTEL_SERVICE_NAME.

[otel.headers]                        # Optional. Metadata headers for OTLP requests.
authorization = "Bearer ..."

[kv.cache]                            # Optional. Shared in-memory KV storage.
driver = "memory"
memory_limit_mb = 64                  # Optional. Weight limit in MiB. Default: 64.
key_limit_bytes = 4096                # Optional. Maximum key bytes. Default: 4096.
sweep_interval_sec = 60               # Optional. Expiry sweep interval in seconds. 0 disables.

[kv.sessions]                         # Optional. Redis or Valkey KV storage.
driver = "redis"
url = "redis://127.0.0.1:6379/0"      # One of url, cluster, or sentinel is required.
prefix = "sess:"                      # Optional. Byte prefix prepended to keys.
timeout_ms = 5000                     # Optional. Per-operation timeout in ms.
connect_timeout_ms = 2000             # Optional. Startup connect timeout in ms.

[server]                              # Optional. Server-wide settings.
pidfile = "/run/rapira.pid"           # Optional. Relative paths use this file's directory.
stop_timeout_secs = 30                # Total deadline for connection drain and PHP shutdown.

[log]                                 # Optional. Stderr logging.
level = "error"                       # "error", "warn", "info", "debug", or "trace". Default: "error".
format = "plain"                      # "plain" or "json". Default: "plain".

[log.targets]                         # Optional. Per-target level overrides.
php = "debug"
http = "warn"
```

## The `[http]` section

Defines the HTTP listener, CGI server identity, body limits, and middleware chain.

| Key | Type | Default | Meaning |
| --- | --- | --- | --- |
| `listen` | string | `"127.0.0.1:8000"` | Bind address: `host:port` (IPv4 or bracketed IPv6 like `[::1]:8000`), `:port` (all IPv4), `[::]:8080` (all IPv6), or `unix:/run/rapira.sock` (Linux and macOS only; Windows supports TCP only). Rejects host names and bare ports. |
| `server_name` | string | `"localhost"` | Value for `$_SERVER['SERVER_NAME']`. |
| `server_port` | integer | listen port, or `80` for `unix:` | Value for `$_SERVER['SERVER_PORT']`. Set when a proxy uses a different port. |
| `max_body_size_mb` | integer | `8` | Maximum request body in MiB (minimum `1`). Larger bodies receive `413`. |
| `write_timeout_secs` | integer | `30` | Maximum stalled write duration (`1` through `86400`) before closing the connection, resetting the HTTP/2 stream with `CANCEL`, or resetting the HTTP/3 stream with `H3_REQUEST_CANCELLED`. |
| `keepalive_timeout_secs` | integer | `60` | Time limit (`1` through `86400`) for idle keep-alive waits, header reads, and gaps between request body frames. A stalled body receives `408` before close. |
| `middleware` | list of strings | empty | Middleware running before PHP in list order (`"static"`, `"compress"`). Rejects duplicates, unknown names, missing required tables, and unused middleware tables. |

### The `[http.tls]` table {#http-tls}

Terminates TLS 1.2 or later and optional or required mTLS on TCP listeners. The HTTP listener advertises ALPN `http/1.1` by default, or `h2` and `http/1.1` when `[http.http2]` is configured. When `[http.http3]` is configured, it reuses `[http.tls]` over UDP with TLS 1.3 and ALPN `h3`. Rapira rejects `[http.tls]` on `unix:` listeners at startup.

| Key | Type | Default | Meaning |
| --- | --- | --- | --- |
| `cert` | string | required | PEM leaf certificate and optional intermediate chain. Relative paths use the configuration file directory as their base. |
| `key` | string | required | PEM private key matching `cert`. Relative paths use the configuration file directory as their base. |
| `client_ca` | string | unset | PEM CA certificate bundle for client verification. Required when `client_auth` is `"optional"` or `"required"`, and rejected when `client_auth` is `"none"`. |
| `client_auth` | string | `"none"` | Client certificate policy: `"none"`, `"optional"`, or `"required"`. |
| `min_version` | string | `"1.2"` | Minimum TLS version: `"1.2"` or `"1.3"`. |
| `handshake_timeout_secs` | integer | `10` | Maximum TLS handshake duration (`1` through `86400`). |

Rapira reads TLS PEM files once at startup. Restart Rapira to load renewed certificates. See [TLS and mTLS](/docs/http#tls).

### The `[http.http2]` table {#http-http2}

Enables HTTP/2 on the HTTP listener. Rapira disables HTTP/2 by default, even when `[http.tls]` is configured. Add `[http.http2]` with `[http.tls]` or set `h2c = true` for plaintext prior-knowledge connections. Rapira rejects `[http.http2]` without `[http.tls]` when `h2c` is `false`. Rapira also rejects `h2c = true` together with `[http.tls]`.

| Key | Type | Default | Meaning |
| --- | --- | --- | --- |
| `h2c` | boolean | `false` | Enables plaintext HTTP/2 prior-knowledge connections on TCP or `unix:` listeners. |
| `concurrent_streams_limit` | integer | `100` | Maximum concurrent streams per connection (`1` through `1024`). |
| `header_list_limit_bytes` | integer | `65536` | Maximum HPACK-decoded request header list size in bytes (`1` through `16777216`). |
| `keepalive_interval_secs` | integer | `10` | Idle seconds without received bytes before Rapira sends an HTTP/2 `PING` (`1` through `86400`). |
| `keepalive_timeout_secs` | integer | `10` | Seconds to wait for a `PING` answer before closing the connection (`1` through `86400`). |

See [HTTP/2](/docs/http#http2).

### The `[http.http3]` table {#http-http3}

Enables experimental HTTP/3 over QUIC (`h3` `0.0.x`). Rapira disables HTTP/3 by default, even when `[http.tls]` is configured. `[http.http3]` requires `[http.tls]` and rejects `unix:` listeners at startup. It forces TLS 1.3 and ALPN `h3`, and disables 0-RTT early data, QUIC datagrams, and WebTransport.

| Key | Type | Default | Meaning |
| --- | --- | --- | --- |
| `listen` | string | bound TCP address | Optional UDP bind address (`host:port`). Rejects `unix:` sockets. |
| `alt_svc_port` | integer | bound UDP port | Optional advertised port for `Alt-Svc` (`1` through `65535`). |
| `alt_svc_max_age_secs` | integer | `86400` | `Alt-Svc` `ma` value in seconds (`0` through `31536000`). Set `0` to omit `Alt-Svc`. |
| `concurrent_streams_limit` | integer | `100` | Maximum concurrent bidirectional streams per connection (`1` through `1024`). |
| `header_list_limit_bytes` | integer | `65536` | Maximum decoded request header list size in bytes (`1` through `16777216`). |
| `idle_timeout_secs` | integer | `60` | Seconds without QUIC packets before closing an idle connection (`1` through `86400`). |

See [HTTP/3](/docs/http#http3).

### The `[http.static]` table

Serves matching `GET` and `HEAD` files before PHP runs. Hidden paths, directory paths, and non-matching requests pass to PHP. See [Static files](/docs/static-files).

| Key | Type | Default | Meaning |
| --- | --- | --- | --- |
| `root` | string | required | Served directory. Relative paths use the configuration file directory as their base. Must exist and be searchable at startup. |
| `forbid` | list of strings | `[".php"]` | Suffixes never served as static files. Each entry starts with `.`, has at least two characters, and contains no `/` or whitespace. Matching is ASCII case-insensitive; an explicit list replaces the default. |

### The `[http.compress]` table {#http-compress}

Compresses HTTP responses with `zstd` or `gzip` according to `Accept-Encoding`. Add `"compress"` to `http.middleware` to enable defaults. The `[http.compress]` table is optional. `http.middleware` runs outermost-first. Put `"compress"` before `"static"` (`["compress", "static"]`) to compress static files and PHP responses. Put `"compress"` after `"static"` to compress only PHP responses.

Rapira compresses only `2xx` responses other than `204` through `206`. It skips `Cache-Control: no-transform`, existing `Content-Encoding` or `Content-Range`, `Content-Digest` or `Repr-Digest`, and Dispatcher `sendFile()` byte slices. Full-file `sendFile()` calls and streaming Dispatcher responses compress normally. For non-`304` `HEAD` responses, Rapira checks `min_size` against the omitted body length when available, and omits `Content-Encoding` when no length is known. Eligible `304` and unknown-length `HEAD` responses still receive `Vary: Accept-Encoding`. Rapira weakens their strong `ETag` values when the client accepts compression.

| Key | Type | Default | Meaning |
| --- | --- | --- | --- |
| `min_size` | integer | `1024` | Minimum response size in bytes before compression applies. |
| `gzip_level` | integer | `4` | Gzip compression level (`1` through `9`). |
| `zstd_level` | integer | `3` | Zstd compression level (`1` through `19`). |

### The `[http.sendfile]` table {#the-http-sendfile-table}

Restricts which directory `Rapira\Http\Exchange::sendFile()` may read in Dispatcher mode. Classic and Worker modes reject this table at startup. Rapira resolves the root once per app instance on the first `sendFile()` call and resolves each requested path on every call. Symlink changes to the root take effect on the next app start or reload.

| Key | Type | Default | Meaning |
| --- | --- | --- | --- |
| `root` | string | `http.pool.entrypoint` directory | Allowed root directory for `sendFile()`. Relative paths use the configuration file directory as their base. |

`root` must exist, be a directory, and grant search permission at startup (on host disk or inside `/app` in VFS mode).

### The `[http.uploads]` table {#the-http-uploads-table}

Sets limits for host-side `multipart/form-data` parsing in Dispatcher mode. Classic and Worker modes parse multipart bodies in PHP using `php.ini` limits and reject this table at startup.

| Key | Type | Default | Meaning |
| --- | --- | --- | --- |
| `dir` | string | system temp directory | Base directory for uploads. Relative paths start at the configuration file directory. Each server holds an exclusive lock on `rapira-spool-<pid>` or `rapira-spool-<pid>-<n>` if the name is in use. At startup, Rapira removes stale directories only if it can lock them. At shutdown, Rapira removes its directory after it releases the last upload. |
| `max_file_size_mb` | integer | `2` | Maximum single file part in MiB. |
| `max_field_size_kb` | integer | `256` | Maximum single form field in KiB. |
| `max_files` | integer | `20` | Maximum file parts per request. |
| `max_parts` | integer | `1024` | Maximum total parts per request. |
| `max_part_headers` | integer | `32` | Maximum headers per part. |

Every limit must be at least `1`. Requests over any limit receive `413`.

### The `[http.pool]` table {#http-pool}

Configures the HTTP PHP worker thread pool. See [Process model](/docs/process-model).

| Key | Type | Default | Meaning |
| --- | --- | --- | --- |
| `entrypoint` | string | required | PHP entry script path (readable regular file). Relative paths use the configuration file directory as their base. |
| `mode` | `"classic"` \| `"worker"` \| `"dispatcher"` | `"dispatcher"` | Execution mode (`classic`, `worker`, or `dispatcher`). See [Execution modes](/docs/execution-modes). |
| `workers` | integer | available CPUs, or `1` | Worker thread count (minimum `1`). Using more than one worker across all pools with OPcache enabled requires PHP 8.4.29+, 8.5.14+, or 8.6.1+; on older patch releases, set total workers to `1` or set `opcache.enable = 0` in `php.ini`. |
| `max_requests` | integer | `0` | App recycle threshold in Worker and Dispatcher modes. Rapira adds a random offset up to half the limit to avoid simultaneous recycles. Classic ignores it; `0` disables it. |
| `max_boot_failures` | integer | `5` | Consecutive failed boots before exit `70` (when the pool has served no unit). A successful boot resets the count. Classic ignores it; `0` disables the limit. |
| `request_terminate_timeout_secs` | integer | `0` | Wall-clock watchdog limit (`0` through `86400`) per unit. Interrupts PHP and wakes blocked writes at the limit; exits `124` if every worker stays blocked 5 seconds later. `0` disables. |
| `execution_clock` | `"wall"` \| `"cpu"` | `"wall"` | Clock for PHP `max_execution_time` on Linux builds with per-thread timers. `"wall"` counts elapsed time. `"cpu"` counts only worker thread CPU time, excluding `sleep()` and I/O waits. Non-Linux builds accept `"cpu"` and use platform timer behavior. |
| `[http.pool.env]` | table of string to string | empty | Pool environment variables for PHP. See [The `[http.pool.env]` table](#http-pool-env). |

### The `[http.pool.env]` table {#http-pool-env}

Keys are environment variable names and values must be strings (non-strings fail startup). Rapira does not expand `$VAR` or `${VAR}` in values.

```toml
[http.pool.env]
APP_ENV = "prod"
APP_DEBUG = "0"
```

Startup rejects empty names, names containing `=` or NUL, and values containing NUL.

Pool variables apply only to their own pool (`[http.pool.env]` is isolated from gRPC workers and `[grpc.pool.env]` from HTTP workers). Pool entries override same-named startup environment variables. Other startup variables stay visible to `getenv()`, boot `$_SERVER`, and boot `$_ENV` (when `variables_order` includes `E`).

In Classic and Worker modes, each request's `$_SERVER` includes `[http.pool.env]` entries and no other process environment variables. Request variables override same-named pool entries (for example, `SERVER_SOFTWARE = "x"` still gives `$_SERVER['SERVER_SOFTWARE'] === 'Rapira'`, while `getenv('SERVER_SOFTWARE')` returns `'x'`). In Dispatcher mode, `$_SERVER` keeps its startup values including `[http.pool.env]`.

`getenv()` checks thread-local `putenv()` writes first, then `[http.pool.env]`, then the process startup environment. `putenv()` lasts for one request in Classic mode and one app instance in Worker or Dispatcher mode without mutating the OS environment. `${NAME}` in `parse_ini_file()` and `parse_ini_string()` reads the same layered table. Native libraries and child processes without an explicit environment inherit only the OS startup environment. Pass `getenv()` to `proc_open()` to forward pool and `putenv()` values.

Process-startup variables such as `LD_PRELOAD` or `MIMALLOC_*`, `${VAR}` in `php.ini`, and `MINIT` extension lookups run before worker threads enter their pools. None of them see `[http.pool.env]`.

## The `[grpc]` section {#grpc}

Enables gRPC, gRPC-Web, and Connect on one listener. See [gRPC](/docs/grpc).

| Key | Type | Default | Meaning |
| --- | --- | --- | --- |
| `listen` | string | `"127.0.0.1:50051"` | TCP address or `unix:` socket path (same syntax as `http.listen`; TCP only on Windows). |
| `descriptor_set` | string | required | File path or `http://`/`https://` URL of a binary `google.protobuf.FileDescriptorSet` with imports (`buf build --as-file-descriptor-set` or `protoc --include_imports`). See [Load from a URL](/docs/grpc#descriptor-set-url). |
| `services` | list of strings | unset | Fully qualified service names to serve. Defaults to services in files that no other file in the set imports. Must be non-empty when set. |
| `reflection` | boolean | `false` | Enables `grpc.reflection.v1` and `v1alpha`. |
| `default_timeout_secs` | integer | unset | Deadline for calls without a client timeout. Unset means no deadline. |
| `max_timeout_secs` | integer | unset | Cap for client timeouts. Unset means no cap. |
| `keepalive_interval_secs` | integer | `10` | Idle seconds (`1` through `86400`) before an HTTP/2 keepalive PING (HTTP/2 only). |
| `keepalive_timeout_secs` | integer | `10` | Seconds (`1` through `86400`) to wait for a PING reply before closing. |
| `interceptors` | list of strings | empty | Pre-PHP interceptors in list order (`"auth"` only). Rejects duplicates, unknown names, missing tables, and unused `[grpc.auth]`. |

Startup fails if Rapira cannot read, download, or decode the descriptor set, if imports are missing, or if the set defines no servable service. Startup also fails if `services` lists a missing name, a duplicate name, or the built-in health or reflection service, or if `default_timeout_secs` exceeds `max_timeout_secs`.

### The `[grpc.auth]` table {#grpc-auth}

Requires a valid bearer token before invoking PHP. See [Authentication](/docs/grpc#authentication).

| Key | Type | Default | Meaning |
| --- | --- | --- | --- |
| `tokens_file` | string | required | Path to a file with one [RFC 6750 bearer token](https://www.rfc-editor.org/rfc/rfc6750#section-2.1) per line (at least one token). Relative paths use the configuration file directory as their base. Trims whitespace and skips blank lines and `#` comments. |

### The `[grpc.tls]` table {#grpc-tls}

Uses the same keys, defaults, and validation rules as [`[http.tls]`](#http-tls). The gRPC listener advertises ALPN `h2` and `http/1.1` and populates `$call->getContext()->tls`. Rapira rejects `[grpc.tls]` on `unix:` listeners at startup.

### The `[grpc.pool]` table {#grpc-pool}

Uses the same keys and defaults as [`[http.pool]`](#http-pool) with required `entrypoint` and `mode = "dispatcher"` (Rapira rejects Classic and Worker modes). `[grpc.pool.env]` follows the same rules as [`[http.pool.env]`](#http-pool-env).

HTTP and gRPC can run together in one server with separate pools and entry scripts. Rapira reads the descriptor set, tokens file, and TLS PEM files once at startup; restart Rapira after changing them.

## The `[observability]` section {#observability}

Starts a dedicated non-PHP thread (`rapira-obs`) serving metrics and health probes over HTTP. Requires `[http]` or `[grpc]` in the same file. See [Metrics and health checks](/docs/observability).

| Key | Type | Default | Meaning |
| --- | --- | --- | --- |
| `listen` | string | required | Bind address using `http.listen` syntax (TCP only on Windows). Must not conflict with `http` or `grpc`. |
| `keepalive_timeout_secs` | integer | `60` | Time limit (`1` through `86400`) for idle waits and header reads. |
| `[observability.metrics]` | empty table | absent | Enables `GET /metrics` in Prometheus text format. |
| `[observability.probes]` | empty table | absent | Enables `GET /livez` and `GET /readyz`. |

Enable at least one sub-table. Neither sub-table accepts keys.

## The `[otel]` section {#otel}

Configures OTLP trace export for host HTTP and gRPC server spans and PHP `Rapira\OpenTelemetry\export_span()` calls. Requires `[http]` or `[grpc]` in the same file. See [OpenTelemetry](/docs/opentelemetry/).

| Key | Type | Default | Meaning |
| --- | --- | --- | --- |
| `endpoint` | string | unset | OTLP `http://` or `https://` URL with host. Appends `/v1/traces` on empty or `/` paths for HTTP protocols, and removes a trailing `/` for `grpc`. Overrides `OTEL_EXPORTER_OTLP_TRACES_ENDPOINT` and `OTEL_EXPORTER_OTLP_ENDPOINT`. |
| `protocol` | `"http/protobuf"` \| `"http/json"` \| `"grpc"` | `"http/protobuf"` | OTLP transport protocol. Overrides `OTEL_EXPORTER_OTLP_TRACES_PROTOCOL` and `OTEL_EXPORTER_OTLP_PROTOCOL`. |
| `service_name` | string | unset | Non-empty `service.name` resource attribute. Overrides `OTEL_SERVICE_NAME` and `OTEL_RESOURCE_ATTRIBUTES`. Defaults to `unknown_service:<executable>` (typically `unknown_service:rapira`) when all three are unset. |
| `[otel.headers]` | table of string to string | empty | HTTP or gRPC metadata headers sent with OTLP exports. Merges with `OTEL_EXPORTER_OTLP_TRACES_HEADERS` (or `OTEL_EXPORTER_OTLP_HEADERS` when unset); `[otel.headers]` overrides matching environment keys. |

Rapira activates OpenTelemetry when `[otel]` is present, `OTEL_TRACES_EXPORTER=otlp`, or an OTLP endpoint variable is non-empty, unless `OTEL_SDK_DISABLED=true` or `OTEL_TRACES_EXPORTER=none`. Configure sampling, batching, compression, export timeouts, span limits, and resource attributes through standard `OTEL_*` environment variables. See [Configuration and `OTEL_*` environment variables](/docs/opentelemetry/#configuration).

## The `[kv]` section {#kv}

Configures named key-value storages accessed from PHP through `\Rapira\Kv\get_client()`. Requires `[http]` or `[grpc]` in the same file. Add one or more `[kv.<name>]` sub-tables with a required `driver` key (`"memory"` or `"redis"`). An empty `[kv]` table fails startup. See [Key-value storage](/docs/kv/).

### `driver = "memory"` {#kv-memory}

| Key | Type | Default | Meaning |
| --- | --- | --- | --- |
| `driver` | string | required | Must be `"memory"`. |
| `memory_limit_mb` | integer | `64` | Maximum byte weight in MiB across all shards (minimum `1`). |
| `key_limit_bytes` | integer | `4096` | Maximum key length in bytes (minimum `1`). |
| `value_limit_mb` | integer | per-shard cap | Maximum value size in MiB (minimum `1`). Default subtracts `key_limit_bytes` and `128` bytes overhead from shard admission capacity. |
| `sweep_interval_sec` | integer | `60` | Background expiry scan interval in seconds (`0` through `86400`; `0` disables). |

### `driver = "redis"` {#kv-redis}

| Key | Type | Default | Meaning |
| --- | --- | --- | --- |
| `driver` | string | required | Must be `"redis"`. |
| `url` | string | unset | Standalone `redis://`, `rediss://`, or `redis+unix://` URL (`redis+unix://` is Linux and macOS only). |
| `cluster` | list of strings | unset | Non-empty list of Redis Cluster seed URLs. |
| `sentinel` | list of strings | unset | Non-empty list of Redis Sentinel URLs (requires `service_name`). |
| `service_name` | string | unset | Sentinel primary service name (Sentinel mode only). |
| `username` | string | unset | Redis ACL username. |
| `password` | string | unset | Redis password (redacted from startup errors and logs). |
| `db` | integer | `0` (or URL path) | Database index (`>= 0`; rejected in Cluster mode). |
| `prefix` | string | `""` | Byte prefix prepended to every key and stripped from results. |
| `timeout_ms` | integer | `5000` | Per-operation timeout in milliseconds (`1` through `86400000`). |
| `connect_timeout_ms` | integer | `2000` | Startup, Cluster recovery, and Sentinel refresh connection timeout in milliseconds (`1` through `86400000`). |
| `resp3` | boolean | URL parameter (or `false`) | `true` enables RESP3 in all topologies; `false` forces RESP2 in standalone and Cluster modes; omitting `resp3` inherits the URL protocol and rejects mixed Cluster seed protocols. |
| `key_limit_bytes` | integer | `524288` | Maximum key length in bytes (minimum `1`; default 512 KiB). |
| `value_limit_mb` | integer | `512` | Maximum value size in MiB (`1` through `512`). |

## The `[server]` section {#server}

Server-wide process settings. See [Running in production](/docs/deployment).

| Key | Type | Default | Meaning |
| --- | --- | --- | --- |
| `pidfile` | string | none | Regular file for the server PID. Relative paths start in the configuration file directory. If set, each running server needs a separate file. |
| `stop_timeout_secs` | integer | `30` | Total shutdown deadline in seconds (`1` through `86400`). |

Connections drain for `stop_timeout_secs - 5` seconds, or half of `stop_timeout_secs` when below 10 seconds. Default `30` seconds gives 25 seconds for drain and 5 seconds for PHP shutdown.

## The `[log]` section {#log}

Controls stderr logging. See [Logging](/docs/logging).

| Key | Type | Default | Meaning |
| --- | --- | --- | --- |
| `level` | `"error"` \| `"warn"` \| `"info"` \| `"debug"` \| `"trace"` | `"error"` | Global log level across all targets. |
| `format` | `"plain"` \| `"json"` | `"plain"` | Readable terminal lines (`plain`) or one JSON object per line (`json`). |
| `[log.targets]` | table of target to level | empty | Prefix-matched level overrides per target. See [Per-target overrides](/docs/logging#per-target-overrides). |

`[log.targets]` keys must start with a letter, digit, or `_` and contain only letters, digits, `_`, `:`, `.`, or `-`. Quote keys containing `:` or `.` in TOML:

```toml
[log.targets]
"h2::proto" = "debug"
```

`RUST_LOG` replaces `level` and `[log.targets]` for one run. `NO_COLOR` disables ANSI colors in `plain` format when non-empty.

## Validation rules

Rapira rejects unknown tables, unknown keys, misplaced keys, and invalid values at startup instead of falling back to defaults. The only open-key tables are `[http.pool.env]`, `[grpc.pool.env]`, `[otel.headers]`, `[kv]` (whose keys name `[kv.<name>]` storage tables with strict per-driver keys), and `[log.targets]`. Pool `env` tables reject empty names, names with `=` or NUL, and values with NUL. `[otel.headers]` requires valid HTTP header names and values. `[log.targets]` accepts target names matching [`[log]`](#log).

Worker counts, body sizes, and upload limits must be at least `1`. Every `*_secs` key and `sweep_interval_sec` accept `1` through `86400`, except `alt_svc_max_age_secs` accepts `0` through `31536000`, and `request_terminate_timeout_secs` and `sweep_interval_sec` also accept `0`. Every `*_ms` key accepts `1` through `86400000`.

> [!WARNING]
> Rapira reads `rapira.toml` once at startup. Reload signals (`SIGHUP`, `SIGUSR2`) do not reload configuration; restart Rapira after editing `rapira.toml`.

## Relative paths {#relative-paths}

Relative paths resolve against the directory containing `rapira.toml` for: pool entrypoints, file-path `grpc.descriptor_set`, `grpc.auth.tokens_file`, `http.tls.{cert,key,client_ca}`, `grpc.tls.{cert,key,client_ca}`, `server.pidfile`, `http.static.root`, `http.sendfile.root`, `http.uploads.dir`, and relative `unix:` listener paths. A `grpc.descriptor_set` starting with `http://` or `https://` is a URL, not a file path.

When a packed binary runs from the `/app` VFS, relative paths resolve under `/app` for entrypoints, `http.static.root`, `http.sendfile.root`, file-path `grpc.descriptor_set`, and `grpc.auth.tokens_file`. `http.uploads.dir`, `server.pidfile`, and `unix:` sockets always use writable host paths. `http.tls.{cert,key,client_ca}` and `grpc.tls.{cert,key,client_ca}` always read from the host filesystem, not from `/app`. Use absolute host paths for TLS PEM files in VFS mode. See [Packing an application](/docs/packing#vfs).

> [!TIP]
> Keeping `rapira.toml` inside your application directory lets you write portable relative paths that keep working when you move the directory.
