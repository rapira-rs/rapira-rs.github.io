---
title: HTTP requests and responses
description: "How Rapira maps HTTP requests to PHP and returns responses, including headers, body limits, framing, and rapira_finish_request()."
---

Rapira's HTTP server uses [hyper](https://hyper.rs) on dedicated single-threaded I/O shards (one per CPU, `1` to `16`). It serves HTTP/1.1 and HTTP/1.0. Built-in middleware ([static files](/docs/static-files) and [compression](/docs/configuration#http-compress)) can answer or transform requests before PHP runs.

On Linux and macOS, Rapira monitors each HTTP I/O thread, even when no clients connect. If a thread stops unexpectedly, Rapira logs its number and stops the server with [exit code `1`](/docs/cli/#exit-codes).

> [!NOTE]
> TCP listeners terminate TLS 1.2 or later and mTLS with [`[http.tls]`](/docs/configuration#http-tls). You can also terminate TLS at a [reverse proxy](/docs/deployment) over loopback or a Unix socket. `unix:` listeners do not support `[http.tls]`.

## TLS and mTLS {#tls}

Configure [`[http.tls]`](/docs/configuration#http-tls) to terminate TLS 1.2 or later and optional or required mTLS on a TCP listener. The HTTP listener advertises ALPN `http/1.1`. Rapira rejects `[http.tls]` on `unix:` listeners at startup.

Set `cert` to a PEM leaf certificate chain and `key` to the matching PEM private key. Set `min_version` to `"1.2"` (the default) or `"1.3"`. `handshake_timeout_secs` defaults to `10` seconds.

Set `client_auth` to `"none"` (the default), `"optional"`, or `"required"`. When `client_auth` is `"optional"` or `"required"`, set `client_ca` to a PEM CA certificate bundle. Rapira rejects `client_ca` when `client_auth` is `"none"`.

On TLS connections in Dispatcher mode, Rapira populates [`Request::$tls`](/docs/dispatcher#tls-metadata) and sets the `https` scheme on `Request::$uri` without filling per-request `$_SERVER` keys. In Classic and Worker modes, Rapira sets `$_SERVER['HTTPS']` to `on` and `$_SERVER['REQUEST_SCHEME']` to `https`. In all modes, OpenTelemetry HTTP server spans record `url.scheme` as `"https"`.

Rapira reads PEM files once at startup. Restart Rapira to load renewed certificates.

## Request checks

Rapira validates every request before invoking PHP and rejects invalid requests at the HTTP layer.

Rapira passes `CONNECT` requests to PHP like other methods without creating tunnels; after a `2xx` response to `CONNECT`, Rapira closes the connection.

Rapira accepts absolute-form request targets such as `GET http://host.example/admin?x=1 HTTP/1.1`. `Request::$authority` uses `Host` when present, or the URI authority on HTTP/1.0 requests without `Host`. PHP receives the origin-form path and query in `$_SERVER['REQUEST_URI']`, while `Request::$target` in Dispatcher mode keeps the full target.

`http.keepalive_timeout_secs` (default `60` seconds) limits idle keep-alive waits, header reads, and gaps between request body frames. Rapira returns `408` and closes the connection if a request body frame does not arrive within the limit:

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

Rapira supports `Expect: 100-continue` on HTTP/1.1 and checks `Content-Length` before replying `100 Continue`, so oversized uploads fail with `413` before sending data. Rapira ignores `Expect: 100-continue` on HTTP/1.0 ([RFC 9110 §10.1.1](https://www.rfc-editor.org/rfc/rfc9110#section-10.1.1)).

```toml
[http]
max_body_size_mb = 8
```

## Response transmission {#response-transmission}

Response buffering depends on the execution mode:

- **Classic and Worker modes:** Rapira buffers the response in memory up to 1 GiB until the script ends or calls `rapira_finish_request()`. Calling PHP `flush()` or enabling `ob_implicit_flush(true)` sends the response head and buffered bytes immediately and starts streaming. After the first flush, Rapira coalesces writes up to 64 KiB, drains on each `flush()`, and streams larger writes directly. If an unflushed response exceeds 1 GiB, Rapira aborts the request with an incomplete response.
- **Dispatcher mode:** Rapira sends the head on the first body write or `Exchange::flush()`, then streams each chunk as PHP writes it.

`http.write_timeout_secs` (default `30` seconds) limits how long one client write can stall before Rapira closes the connection.

Rapira controls HTTP message framing. It strips `Content-Length` and connection-specific headers (`Transfer-Encoding`, `Connection`, `Keep-Alive`, `Upgrade`, `Trailer`, `TE`, `Proxy-Connection`; [RFC 9110 §7.6.1](https://www.rfc-editor.org/rfc/rfc9110#section-7.6.1)). It also strips any header named in `Connection`. Rapira then applies its own framing so `Connection: content-length` cannot break message boundaries:

- **Classic and Worker modes (unflushed):** Sets `Content-Length` to the buffered body length.
- **Classic and Worker modes (streamed with `flush()`):** Uses a valid declared `Content-Length` header when PHP sends one, or chunked transfer coding on HTTP/1.1 (close-delimited on HTTP/1.0). If the stream ends short of a declared `Content-Length`, Rapira closes the connection. If PHP writes past it, Rapira logs a warning and drops the extra bytes.
- **Dispatcher mode with declared `Content-Length`:** Uses the declared length. If the body finishes short, Rapira closes the connection. If PHP writes past the declared length, Rapira sends only the bytes that fit, ends the response, and throws `ContentLengthExceededError`.
- **Dispatcher mode with single final write:** Computes `Content-Length` automatically when the first `writeBody()` or `sendFile()` ends the response before Rapira sends the head. A trailers-only response gets `Content-Length: 0`.
- **Dispatcher mode streaming or early `flush()`:** Uses chunked transfer coding on HTTP/1.1 and closes the connection after the body on HTTP/1.0.

For `204` and `304` responses, Rapira always removes `Content-Length` and sends no body. For `HEAD` PHP responses, Rapira sends no body and never computes `Content-Length` from discarded output. Rapira keeps a `Content-Length` explicitly declared by PHP unless the status is `204`/`304` or `[http.compress]` applies. For eligible `304` responses and unknown-length `HEAD` responses, `[http.compress]` omits `Content-Encoding` and adds `Vary: Accept-Encoding`. It also weakens strong `ETag` values when the client accepts compression.

For [static files](/docs/static-files/), `HEAD` returns the file length only if Rapira selects the uncompressed response. If Rapira selects compression, it sends `Content-Encoding` and omits `Content-Length`.

Rapira forwards other PHP headers unchanged, including repeated `Set-Cookie`, `Vary`, and `Link` headers. In Classic and Worker modes, invalid response headers are dropped with a `debug` log record while the rest of the response still sends. Rapira does not emit interim `1xx` responses (`103 Early Hints`) or HTTP trailers from PHP.

If a worker stops or hits a fatal error after output starts, Rapira cuts the connection without a terminator. An uncaught Worker-mode exception after output starts does the same, so the client detects the incomplete response.

In Classic and Worker modes, `flush()` runs any `header_register_callback()` handler and locks response headers (`headers_sent()` returns `true`). When a client disconnects during a streamed write, `connection_aborted()` returns `1` and Rapira stops PHP unless `ignore_user_abort(true)` is set.

## Error responses

When Rapira rejects a request before PHP sends a response head, it sends an empty-body error response with `cache-control: private, no-store` and `connection: close`:

| Status | Cause |
| --- | --- |
| `400` | Duplicate `Host`, missing/empty `Host` on HTTP/1.1, failed body read, or (in Dispatcher mode) invalid multipart body, repeated `Content-Type` on multipart requests, or duplicate parameter names in `Content-Type` or part headers. |
| `408` | Request body stalled past `http.keepalive_timeout_secs`. |
| `413` | Body exceeds `http.max_body_size_mb` or an `[http.uploads]` limit. |
| `431` | Request head exceeds 64 KiB. |
| `500` | Dispatcher upload spool failure, compression failure, dropped Dispatcher exchange before head, or PHP failure before head. |
| `502` | Worker pool stopped or PHP worker exited before sending the response head, or PHP sent a final status below `200` (such as `101`). |
| `503` | Pool queue stayed full for 30 seconds, the 64 MiB request body budget is full, or no worker is ready during boot-failure backoff. In Dispatcher mode, the budget also covers unread exchanges until `$exchange->getRequest()` runs. |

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
