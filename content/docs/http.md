---
title: HTTP requests and responses
description: "How Rapira maps HTTP requests to PHP and returns responses, including headers, body limits, framing, and rapira_finish_request()."
---

Rapira's HTTP server uses [hyper](https://hyper.rs) for HTTP/1.1 and HTTP/1.0, the `h2` crate for optional HTTP/2, and `quinn` with `h3` for optional experimental HTTP/3 over QUIC. All three drivers share dedicated single-threaded I/O shards (one per CPU, `1` to `16`). Built-in middleware ([static files](/docs/static-files) and [compression](/docs/configuration#http-compress)) can answer or transform requests before PHP runs.

On Linux and macOS, Rapira monitors each HTTP I/O thread, even when no clients connect. If a thread stops unexpectedly, Rapira logs its number and stops the server with [exit code `1`](/docs/cli/#exit-codes).

> [!NOTE]
> TCP listeners terminate TLS 1.2 or later and mTLS with [`[http.tls]`](/docs/configuration#http-tls). You can also terminate TLS at a [reverse proxy](/docs/deployment) over loopback or a Unix socket. `unix:` listeners do not support `[http.tls]`.

## TLS and mTLS {#tls}

Configure [`[http.tls]`](/docs/configuration#http-tls) to terminate TLS 1.2 or later and optional or required mTLS on a TCP listener. The HTTP listener advertises ALPN `http/1.1` by default, or `h2` and `http/1.1` when `[http.http2]` is configured. When `[http.http3]` is configured, it reuses `[http.tls]` certificates and mTLS settings over UDP with TLS 1.3 and ALPN `h3` regardless of `min_version`. Rapira rejects `[http.tls]` on `unix:` listeners at startup.

Set `cert` to a PEM leaf certificate chain and `key` to the matching PEM private key. Set `min_version` to `"1.2"` (the default) or `"1.3"`. `handshake_timeout_secs` defaults to `10` seconds.

Set `client_auth` to `"none"` (the default), `"optional"`, or `"required"`. When `client_auth` is `"optional"` or `"required"`, set `client_ca` to a PEM CA certificate bundle. Rapira rejects `client_ca` when `client_auth` is `"none"`.

On TLS connections in Dispatcher mode, Rapira populates [`Request::$tls`](/docs/dispatcher#tls-metadata) and sets the `https` scheme on `Request::$uri` without filling per-request `$_SERVER` keys. In Classic and Worker modes, Rapira sets `$_SERVER['HTTPS']` to `on` and `$_SERVER['REQUEST_SCHEME']` to `https`. In all modes, OpenTelemetry HTTP server spans record `url.scheme` as `"https"`.

Rapira reads PEM files once at startup. Restart Rapira to load renewed certificates.

## HTTP/2 {#http2}

Add [`[http.http2]`](/docs/configuration#http-http2) to enable HTTP/2. Rapira keeps HTTP/2 disabled by default, even when `[http.tls]` is configured. When both `[http.tls]` and `[http.http2]` are set, ALPN routes each connection to HTTP/2 or HTTP/1.1.

Set `h2c = true` to accept plaintext HTTP/2 prior-knowledge connections on TCP or `unix:` listeners. Rapira inspects the connection preface to separate `h2c` from HTTP/1.x traffic. Rapira does not support HTTP/1.1 `Upgrade: h2c`.

Each HTTP/2 connection multiplexes up to `concurrent_streams_limit` (default `100`, max `1024`) concurrent streams. Stream errors reset only the affected stream without closing sibling streams.

Rapira sends HTTP/2 `PING` probes after `keepalive_interval_secs` (default `10`) without received bytes. It closes the connection when no reply arrives within `keepalive_timeout_secs` (default `10`). On shutdown, Rapira sends `GOAWAY` and drains in-flight streams without adding `Connection: close`.

In Dispatcher mode, HTTP/2 supports `103 Early Hints` via `writeHead(103, ...)` and trailing headers via `writeTrailers()`. Rapira preserves the `Trailer` header on HTTP/2 responses and drops trailers on `204`, `304`, and `HEAD` responses.

## HTTP/3 {#http3}

Add [`[http.http3]`](/docs/configuration#http-http3) to enable experimental HTTP/3 over QUIC (`h3` `0.0.x`). Rapira keeps HTTP/3 disabled by default, even when `[http.tls]` is configured.

`[http.http3]` requires `[http.tls]` and rejects `unix:` listeners at startup. It forces TLS 1.3 with ALPN `h3` regardless of `http.tls.min_version`. Rapira disables 0-RTT early data, QUIC datagrams, and WebTransport.

By default, the UDP socket binds the same address as the bound TCP listener. Set `listen` to override the UDP bind address.

When `alt_svc_max_age_secs` is nonzero (default `86400`), Rapira adds `Alt-Svc: h3=":<port>"; ma=<seconds>` to HTTPS HTTP/1.1 and HTTP/2 responses. Existing `Alt-Svc` headers from PHP or middleware stay unchanged. Set `alt_svc_port` to override the advertised port. Set `alt_svc_max_age_secs = 0` to omit the header.

Each HTTP/3 connection multiplexes up to `concurrent_streams_limit` (default `100`, max `1024`) bidirectional streams. Idle QUIC connections close after `idle_timeout_secs` (default `60`) without packets. On shutdown, Rapira sends `GOAWAY`, waits briefly to drain in-flight streams and peer ACKs, and omits `Connection: close`.

In Dispatcher mode, HTTP/3 supports `103 Early Hints` via `writeHead(103, ...)` and trailing headers via `writeTrailers()`. `Request::$tls->cipher` is `null` on HTTP/3 because `quinn` does not expose the negotiated cipher suite.

## Request checks

Rapira validates every request before invoking PHP and rejects invalid requests at the HTTP layer.

Rapira passes `CONNECT` requests to PHP like other methods without creating tunnels; after a `2xx` response to `CONNECT`, Rapira closes the connection.

Rapira accepts absolute-form request targets such as `GET http://host.example/admin?x=1 HTTP/1.1`. `Request::$authority` uses `Host` when present, or the URI authority on HTTP/1.0 requests without `Host`. PHP receives the origin-form path and query in `$_SERVER['REQUEST_URI']`, while `Request::$target` in Dispatcher mode keeps the full target.

On HTTP/2 and HTTP/3, Rapira validates `:authority` and `Host`. If both are present, their host (ASCII case-insensitive) and port must match. If neither is present, Rapira returns `400`. `Request::$authority` prefers `:authority` and falls back to `Host`. `Request::$target` holds `:path`, or `:authority` for `CONNECT`.

`http.keepalive_timeout_secs` (default `60` seconds) limits idle keep-alive waits, header reads, and gaps between request body frames. Rapira returns `408` and closes the connection if an HTTP/1.x or HTTP/2 request body frame stalls past the limit. On HTTP/3, it limits request header reads and body frame gaps (`408`), while `http.http3.idle_timeout_secs` limits idle QUIC connections:

```toml
[http]
keepalive_timeout_secs = 60
```

## Header names and `$_SERVER` keys

CGI converts a header name to uppercase, replaces `-` with `_`, and adds `HTTP_` ([RFC 3875 §4.1.18](https://www.rfc-editor.org/rfc/rfc3875#section-4.1.18)), so `X-Forwarded-For` becomes `HTTP_X_FORWARDED_FOR`. PHP also replaces `.` with `_`, mapping three distinct wire names to the same key:

| On the wire | In PHP |
| --- | --- |
| `X-Forwarded-For` | `$_SERVER['HTTP_X_FORWARDED_FOR']` |
| `X_Forwarded_For` | `$_SERVER['HTTP_X_FORWARDED_FOR']` |
| `X.Forwarded.For` | `$_SERVER['HTTP_X_FORWARDED_FOR']` |

In Classic and Worker modes, Rapira allows only `A-Z`, `a-z`, `0-9`, and `-` in request header names. It drops any header with another character (such as `_`, `.`, or `~`) before PHP runs. You cannot disable this check or allow exceptions. Dispatcher mode keeps all header names because it does not copy headers into `$_SERVER`.

> [!WARNING]
> This check prevents header-smuggling attacks where a client sends `X_Forwarded_For` past a proxy that filters only `X-Forwarded-For`. Rename any custom proxy header that uses underscores to use hyphens before it reaches Rapira.

Rapira also sets CGI server variables:

- `SERVER_NAME` uses `http.server_name` (default `localhost`).
- `SERVER_PORT` uses `http.server_port` (default: TCP listen port, or `80` for a Unix socket).
- `SERVER_PROTOCOL` is `HTTP/1.0`, `HTTP/1.1`, `HTTP/2.0`, or `HTTP/3.0`.
- In Classic and Worker modes, Rapira populates `$_SERVER['HTTP_HOST']` from HTTP/2 or HTTP/3 `:authority` when `Host` is absent.
- For Unix socket clients, `REMOTE_ADDR` is `127.0.0.1` and `REMOTE_PORT` is `0`.
- `PATH_INFO` is unset. In Classic and Worker modes, Rapira sets `$_SERVER['HTTPS']` to `on` and `$_SERVER['REQUEST_SCHEME']` to `https` on TLS connections. On plain HTTP connections, `$_SERVER['HTTPS']` is empty and `REQUEST_SCHEME` is `http`. Configure your application to read forwarded headers when a proxy terminates TLS.

When [OpenTelemetry](/docs/opentelemetry/#host-spans) is enabled, Rapira replaces incoming `traceparent` headers with the host server span context while preserving `tracestate` and `baggage`. When OpenTelemetry is disabled, trace headers pass to PHP unchanged.

## Repeated headers

HTTP permits repeated headers, while CGI stores one string per key. Rapira combines repeated headers by syntax:

- **List headers:** Joined with `, ` (for example, two `Accept` lines become `text/*, image/*`; [RFC 9110 §5.3](https://www.rfc-editor.org/rfc/rfc9110#section-5.3)).
- **`Cookie`:** Joined with `; ` for PHP's cookie parser.
- **Single-value headers:** Keeps only the first `Authorization`, `Proxy-Authorization`, `Content-Type`, `Content-Length`, `Referer`, or `From` line.
- **`Host`:** Multiple `Host` lines return `400` ([RFC 9112 §3.2](https://www.rfc-editor.org/rfc/rfc9112#section-3.2)).

Conflicting `Content-Length` lines return `400` before header processing. Header values pass to PHP as unmodified raw bytes, preserving Latin-1 cookies and signed header values.

## Request bodies {#request-bodies}

Rapira enforces `http.max_body_size_mb` (default `8` MiB, matching PHP's default `post_max_size`) on the total body before PHP runs. Raw bodies and Classic/Worker bodies buffer in memory; Dispatcher mode spools `multipart/form-data` file parts to disk under `http.uploads.dir`. Bodies over the limit receive `413` and close the connection immediately.

Rapira checks the size twice: first against declared `Content-Length`, and again as body chunks arrive for chunked requests.

Rapira supports `Expect: 100-continue` on HTTP/1.1, HTTP/2, and HTTP/3. It checks `Content-Length` before replying `100 Continue`, so oversized uploads fail with `413` before sending data. Rapira ignores `Expect: 100-continue` on HTTP/1.0 ([RFC 9110 §10.1.1](https://www.rfc-editor.org/rfc/rfc9110#section-10.1.1)).

```toml
[http]
max_body_size_mb = 8
```

## Response transmission {#response-transmission}

Response buffering depends on the execution mode:

- **Classic and Worker modes:** Rapira buffers the response in memory up to 1 GiB until the script ends or calls `rapira_finish_request()`. Calling PHP `flush()` or enabling `ob_implicit_flush(true)` sends the response head and buffered bytes immediately and starts streaming. After the first flush, Rapira coalesces writes up to 64 KiB, drains on each `flush()`, and streams larger writes directly. If an unflushed response exceeds 1 GiB, Rapira aborts the request with an incomplete response.
- **Dispatcher mode:** Rapira sends the head on the first body write or `Exchange::flush()`, then streams each chunk as PHP writes it.

`http.write_timeout_secs` (default `30` seconds) limits how long one client write can stall. On HTTP/1.x, Rapira closes the connection. On HTTP/2, stalled stream capacity resets that stream with `CANCEL`, and stalled socket writes close the connection. On HTTP/3, stalled stream writes reset that stream with `H3_REQUEST_CANCELLED`.

Rapira controls HTTP message framing. It strips `Content-Length` and connection-specific headers (`Transfer-Encoding`, `Connection`, `Keep-Alive`, `Upgrade`, `TE`, `Proxy-Connection`; [RFC 9110 §7.6.1](https://www.rfc-editor.org/rfc/rfc9110#section-7.6.1)). It strips `Trailer` on HTTP/1.x and preserves `Trailer` on HTTP/2 and HTTP/3. It also strips any header named in `Connection`. Rapira then applies its own framing so `Connection: content-length` cannot break message boundaries:

- **Classic and Worker modes (unflushed):** Sets `Content-Length` to the buffered body length.
- **Classic and Worker modes (streamed with `flush()`):** Uses a valid declared `Content-Length` header when PHP sends one. Otherwise it uses chunked transfer coding on HTTP/1.1, close-delimited on HTTP/1.0, or `DATA` frames on HTTP/2 and HTTP/3. If the stream ends short of a declared `Content-Length`, Rapira closes HTTP/1.x connections, resets HTTP/2 streams with `INTERNAL_ERROR`, or resets HTTP/3 streams with `H3_INTERNAL_ERROR`. If PHP writes past it, Rapira logs a warning and drops the extra bytes.
- **Dispatcher mode with declared `Content-Length`:** Uses the declared length. If the body finishes short, Rapira closes HTTP/1.x connections, resets HTTP/2 streams with `INTERNAL_ERROR`, or resets HTTP/3 streams with `H3_INTERNAL_ERROR`. If PHP writes past the declared length, Rapira sends only the bytes that fit, ends the response, and throws `ContentLengthExceededError`.
- **Dispatcher mode with single final write:** Computes `Content-Length` automatically when the first `writeBody()` or `sendFile()` ends the response before Rapira sends the head. A trailers-only response sends `Content-Length: 0` on HTTP/1.x and ends with trailing `HEADERS` on HTTP/2 and HTTP/3.
- **Dispatcher mode streaming or early `flush()`:** Uses chunked transfer coding on HTTP/1.1, close-delimited on HTTP/1.0, or `DATA` frames on HTTP/2 and HTTP/3.

For `204` and `304` responses, Rapira always removes `Content-Length` and sends no body. For `HEAD` PHP responses, Rapira sends no body and never computes `Content-Length` from discarded output. Rapira keeps a `Content-Length` explicitly declared by PHP unless the status is `204`/`304` or `[http.compress]` applies. For eligible `304` responses and unknown-length `HEAD` responses, `[http.compress]` omits `Content-Encoding` and adds `Vary: Accept-Encoding`. It also weakens strong `ETag` values when the client accepts compression.

For [static files](/docs/static-files/), `HEAD` returns the file length only if Rapira selects the uncompressed response. If Rapira selects compression, it sends `Content-Encoding` and omits `Content-Length`.

Rapira forwards other PHP headers unchanged, including repeated `Set-Cookie`, `Vary`, and `Link` headers. In Classic and Worker modes, invalid response headers are dropped with a `debug` log record while the rest of the response still sends. In Dispatcher mode, HTTP/2 and HTTP/3 deliver `103 Early Hints` and trailers, while HTTP/1.x drops them.

If a worker stops or hits a fatal error after output starts, Rapira cuts HTTP/1.x connections without a terminator. On HTTP/2, it resets only that stream with `INTERNAL_ERROR`. On HTTP/3, it resets only that stream with `H3_INTERNAL_ERROR`. An uncaught Worker-mode exception after output starts does the same, so the client detects the incomplete response.

In Classic and Worker modes, `flush()` runs any `header_register_callback()` handler and locks response headers (`headers_sent()` returns `true`). When a client disconnects during a streamed write, `connection_aborted()` returns `1` and Rapira stops PHP unless `ignore_user_abort(true)` is set.

## Error responses

When Rapira rejects a request before PHP sends a response head, it sends an empty-body error response with `cache-control: private, no-store`. On HTTP/1.x, it also sends `connection: close`:

| Status | Cause |
| --- | --- |
| `400` | Duplicate `Host`, missing or empty `Host` on HTTP/1.1, missing or mismatched HTTP/2 or HTTP/3 `:authority` and `Host`, or failed body read. In Dispatcher mode, invalid multipart bodies, repeated `Content-Type` on multipart requests, or duplicate parameter names also return `400`. |
| `408` | Request body stalled past `http.keepalive_timeout_secs`. |
| `413` | Body exceeds `http.max_body_size_mb` or an `[http.uploads]` limit. |
| `431` | HTTP/1.x request head exceeds 64 KiB, HTTP/2 header list exceeds `http.http2.header_list_limit_bytes`, or HTTP/3 header list exceeds `http.http3.header_list_limit_bytes`. |
| `500` | Dispatcher upload spool failure, compression failure, dropped Dispatcher exchange before head, or PHP failure before head. |
| `502` | Worker pool stopped or PHP worker exited before sending the response head, or PHP sent a final status below `200` (such as `101`). |
| `503` | Pool queue stayed full for 30 seconds, or no worker is ready during boot-failure backoff. The 64 MiB request body budget or per-connection HTTP/2 or HTTP/3 body buffer can also be full. In Dispatcher mode, the budget also covers unread exchanges until `$exchange->getRequest()` runs. |

Classic/Worker `503` responses during boot-failure backoff omit `cache-control: private, no-store` and keep the connection open unless draining. `502` responses for a PHP status below `200` behave the same way.

## Finishing the response early {#finishing-the-response-early}

`rapira_finish_request(): bool` flushes output buffers and sends the response immediately. The handler can then run post-response tasks (webhooks, audit logs, cache writes) without delaying the client. Rapira does not provide php-fpm's `fastcgi_finish_request()`; replace it with `rapira_finish_request()`:

```php
<?php

header('Content-Type: text/plain');
echo "Order accepted\n";

rapira_finish_request();

// Runs after the client receives the response.
$mailer->sendConfirmation($order);
$metrics->flush();
```

`rapira_finish_request()` works in Classic and Worker modes. It throws `\Error` in Dispatcher mode (finalize the exchange instead) and in CLI mode. See [`rapira.stub.php`](https://github.com/rapira-rs/rapira/blob/main/crates/sapi/rapira.stub.php).

Three limits apply:

- **No later output:** Rapira discards any output printed after `rapira_finish_request()`.
- **No added concurrency:** The worker stays busy until the handler returns and cannot accept its next request early. Move slow jobs to a background queue. See [Process model](/docs/process-model).
- **Output-buffer handler failures:** If an `ob_start()` callback fails or calls `exit()` during `rapira_finish_request()`, Rapira suppresses fallback output and headers and sends `500`. Execution unwinds past any surrounding `try`/`catch`, and Worker mode recycles the app instance.
