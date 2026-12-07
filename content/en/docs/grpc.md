---
title: gRPC
description: "Serve unary and server-streaming gRPC, gRPC-Web, and Connect calls from a PHP dispatcher, and call them with grpcurl or curl."
---

Rapira serves unary and server-streaming RPC calls from PHP. One listener accepts gRPC, gRPC-Web, and Connect calls over HTTP/1.1 or cleartext HTTP/2 on TCP or Unix sockets. A unary call carries one request and one response message; a server-streaming call carries one request and zero or more response messages.

The gRPC pool uses Dispatcher mode and passes binary protobuf bytes to PHP. Each worker thread can hold up to 128 concurrent calls with PHP Fibers. Rapira does not support client-streaming or bidirectional streaming methods, and does not terminate TLS.

## Run an echo service

Install Rapira, [buf](https://buf.build/docs/installation/) (to build the descriptor set), and [grpcurl](https://github.com/fullstorydev/grpcurl#installation) for client testing. This example echoes raw request bytes and requires no generated PHP classes or PHP gRPC extension.

Create this directory layout:

```text
app/
├── proto/
│   └── echo.proto
├── grpc.php
└── rapira.toml
```

### Define the service

Save `proto/echo.proto`:

```protobuf
syntax = "proto3";

package example.v1;

option php_namespace = "Example\\V1";
option php_metadata_namespace = "Example\\Metadata";

service Echo {
  rpc Echo(EchoMessage) returns (EchoMessage);
}

message EchoMessage {
  string text = 1;
}
```

The HTTP route is `/example.v1.Echo/Echo`. PHP receives the method name without the leading slash: `example.v1.Echo/Echo`.

### Build the descriptor set

Rapira loads the schema from a binary `google.protobuf.FileDescriptorSet` containing all imported files. Build it from `app/`:

```sh
buf build proto --as-file-descriptor-set -o api.binpb
```

Or build it with `protoc` using `--include_imports`:

```sh
protoc --include_imports --descriptor_set_out=api.binpb -I proto proto/echo.proto
```

Rapira needs no `protoc` executable at runtime.

### Write the PHP dispatcher

Save `grpc.php`:

```php
<?php

use Rapira\Exception\ClosedException;
use Rapira\Exception\WorkDiscardedException;

$dispatcher = Rapira\get_dispatcher();

try {
    while (true) {
        $call = $dispatcher->receive();

        try {
            $metadata = $call->getResponseMetadata();
            $metadata->addHeader('x-server', 'rapira');
            $metadata->addTrailer('x-result', 'echoed');
            $call->respond($call->getMessage());
        } catch (WorkDiscardedException) {
            continue;
        }
    }
} catch (ClosedException) {
    return;
}
```

`ClosedException` ends the loop during shutdown or app restart. `WorkDiscardedException` means Rapira already cancelled the call.

### Configure the listener and pool

Save `rapira.toml`:

```toml
[grpc]
listen = "127.0.0.1:50051"
descriptor_set = "api.binpb"
reflection = true

[grpc.pool]
entrypoint = "grpc.php"
mode = "dispatcher"
workers = 2
```

A relative `descriptor_set` path resolves against the directory containing `rapira.toml`. It also accepts an HTTP(S) URL; see [Load the descriptor set from a URL](#descriptor-set-url). A gRPC-only server needs no `[http]` section.

Start the server from `app/`:

```sh
rapira serve rapira.toml
```

### Call the service

List served services from another terminal:

```sh
grpcurl -plaintext 127.0.0.1:50051 list
```

Call `Echo`:

{{< code-group >}}
{{< code-tab label="Linux / macOS" >}}
```bash
grpcurl -plaintext -d '{"text":"hello"}' 127.0.0.1:50051 example.v1.Echo/Echo
```
{{< /code-tab >}}
{{< code-tab label="Windows" >}}
```powershell
'{"text":"hello"}' | grpcurl -plaintext -d '@' 127.0.0.1:50051 example.v1.Echo/Echo
```
{{< /code-tab >}}
{{< /code-group >}}

```json
{
  "text": "hello"
}
```

`grpcurl` reads the schema through reflection. Pass `-v` before the address to inspect response headers and trailers.

Connect clients can send JSON directly; Rapira converts JSON to binary protobuf for PHP and converts PHP's binary reply back to JSON:

{{< code-group >}}
{{< code-tab label="Linux / macOS" >}}
```bash
curl -H 'Content-Type: application/json' -d '{"text":"hello"}' http://127.0.0.1:50051/example.v1.Echo/Echo
```
{{< /code-tab >}}
{{< code-tab label="Windows" >}}
```powershell
'{"text":"hello"}' | curl.exe -H "Content-Type: application/json" -d '@-' http://127.0.0.1:50051/example.v1.Echo/Echo
```
{{< /code-tab >}}
{{< /code-group >}}

## Use generated PHP messages

Generate PHP classes with `protoc` and Composer when handlers must read or modify protobuf fields. Run these commands from `app/`:

```sh
composer require google/protobuf
mkdir generated
protoc --proto_path=proto --php_out=generated proto/echo.proto
```

Add the namespaces to `autoload.psr-4` in `composer.json`:

```json
{
  "autoload": {
    "psr-4": {
      "Example\\V1\\": "generated/Example/V1/",
      "Example\\Metadata\\": "generated/Example/Metadata/"
    }
  }
}
```

Rebuild the autoloader:

```sh
composer dump-autoload
```

Load it before the loop in `grpc.php`:

```php
require __DIR__ . '/vendor/autoload.php';
```

Replace the `$call->respond(...)` line inside the inner `try` block:

```php
$message = new Example\V1\EchoMessage();
$message->mergeFromString($call->getMessage());
$message->setText(strtoupper($message->getText()));
$call->respond($message->serializeToString());
```

Restart the server. Calling `Echo` now returns `{"text":"HELLO"}`. In production handlers, catch protobuf parse exceptions and call `$call->fail(new Rapira\Grpc\Status(StatusCode::InvalidArgument, 'invalid request'))`. See the [PHP generated code guide](https://protobuf.dev/reference/php/php-generated/).

## Server-streaming calls {#server-streaming}

Rapira serves server-streaming RPCs over gRPC, binary gRPC-Web, and Connect streaming. A Connect unary request to a server-streaming method returns `UNIMPLEMENTED` (HTTP `501`).

Add a server-streaming method to `proto/echo.proto`:

```protobuf
service Echo {
  rpc Echo(EchoMessage) returns (EchoMessage);
  rpc Watch(EchoMessage) returns (stream EchoMessage);
}
```

Rebuild the descriptor set:

```sh
buf build proto --as-file-descriptor-set -o api.binpb
```

Dispatch `UnaryCall` and `ServerStreamingCall` in `grpc.php` by passing a `\Generator` yielding binary protobuf strings to `ServerStreamingCall::respond()`:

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

Call `Watch`:

{{< code-group >}}
{{< code-tab label="Linux / macOS" >}}
```bash
grpcurl -plaintext -d '{"text":"hello"}' 127.0.0.1:50051 example.v1.Echo/Watch
```
{{< /code-tab >}}
{{< code-tab label="Windows" >}}
```powershell
'{"text":"hello"}' | grpcurl -plaintext -d '@' 127.0.0.1:50051 example.v1.Echo/Watch
```
{{< /code-tab >}}
{{< /code-group >}}

Server-streaming rules:

- Rapira applies backpressure between yields so the worker does not buffer an unbounded stream in memory.
- The first `yield` commits response headers and locks trailers for a successful `OK` stream. Calling `addHeader()` or `addBinaryHeader()` after the first `yield` throws `Rapira\Grpc\Exception\HeadersAlreadyCommittedError`, and an `OK` stream ignores trailers added after the first `yield`.
- Calling `fail()` sends all trailers, including those added after the first `yield`. A generator that finishes without yielding sends its headers and all trailers.
- Client cancellation, disconnect, or deadline expiration throws `WorkDiscardedException` at `yield`.
- If the generator throws another throwable, it escapes `respond()` and leaves the call unfinalized so you can call `fail()`. Calling `respond()` recursively inside a generator throws `Rapira\Exception\AlreadyFinalizedError`, and passing a generator already running on another Fiber throws `\Error`.

## Dispatcher contract

`\Rapira\get_dispatcher()` returns `Rapira\Grpc\GrpcDispatcher` in a gRPC pool. Load your autoloader and shared services before the loop.

| API | Behavior |
| --- | --- |
| `name()` | Returns `"grpc"`. |
| `getInfo(): GrpcDispatcherInfo` | Returns `pendingCount()` (waiting calls) and `activeCount()` (`0` to `128` unsettled calls). |
| `receive(int $timeout = -1)` | Returns the next `UnaryCall` or `ServerStreamingCall`. Timeout is in microseconds (`-1` waits indefinitely); throws `Rapira\Exception\TimeoutException` at the limit. |
| `tryReceive()` | Returns a `UnaryCall`, `ServerStreamingCall`, or `null` without waiting (including at the `128`-call limit). |
| `getServices()` | Lists served `ServiceInfo` objects with `MethodInfo` entries (`inputType`, `outputType`, and `MethodKind`: `Unary`, `ServerStreaming`, `ClientStreaming`, `BidiStreaming`). Available before the first call. |
| `$call->getContext()` | Returns `Rapira\Grpc\Call\Context` (`method`, `metadata`, `remote`, `protocol`, `receivedAt`, `deadline`, `tls`). |
| `$call->getMessage()` | Returns the binary protobuf request string. |
| `$call->respond(...)` | Finalizes a `UnaryCall` with a serialized protobuf string, or drives a `\Generator` on a `ServerStreamingCall`. |
| `$call->fail(Status $status)` | Finalizes the call with a gRPC error status. |
| `$call->isCancelled()` | Reports client cancellation, closed connection, or expired deadline. |
| `$call->isFinalized()` | Reports whether the call has ended. |

A second finalization throws `Rapira\Exception\AlreadyFinalizedError`. Responding after cancellation throws `WorkDiscardedException`.

If PHP drops a call without finalizing it, or throws an uncaught throwable, the client receives `INTERNAL` (`internal error`) without the PHP message.

Route multi-method services by `$call->getContext()->method`. `$call->getContext()->protocol` is `Grpc`, `GrpcWeb`, or `Connect` (`Protocol::Rest` is a reserved case that Rapira does not emit). Reset per-call state before the next iteration. The gRPC dispatcher does not fill HTTP superglobals.

## Concurrent calls {#concurrent-calls}

Each worker thread can hold up to `128` unsettled calls concurrently for Fiber-based handlers. At capacity `128`, `tryReceive()` returns `null`, `receive(0)` throws `Rapira\Exception\TimeoutException`, and blocking `receive()` throws `\Error`.

This example handles `UnaryCall` and `ServerStreamingCall` requests concurrently in pooled Fibers using non-blocking sockets and `stream_select()`:

```php
<?php

declare(strict_types=1);

// grpc-concurrent.php
use Rapira\Exception\ClosedException;
use Rapira\Exception\RapiraThrowable;
use Rapira\Exception\WorkDiscardedException;
use Rapira\Grpc\GrpcDispatcher;
use Rapira\Grpc\Responder;
use Rapira\Grpc\ServerStreamingCall;
use Rapira\Grpc\Status;
use Rapira\Grpc\StatusCode;
use Rapira\Grpc\UnaryCall;
use Rapira\LogLevel;

const MAX_CONCURRENT = 64; // Must stay at or below 128 per worker thread.
const POLL_TIMEOUT_US = 1_000;

function fetchBackend(string $addr, string $payload): string
{
    $sock = @stream_socket_client(
        $addr,
        $errno,
        $errstr,
        0,
        STREAM_CLIENT_CONNECT | STREAM_CLIENT_ASYNC_CONNECT,
    );
    if ($sock === false) {
        throw new \RuntimeException("backend connect failed: {$errstr} ({$errno})");
    }
    stream_set_blocking($sock, false);

    try {
        $len = strlen($payload);
        if ($len === 0) {
            \Fiber::suspend(['w', $sock]); // Wait for the async connect to finish.
        } else {
            $offset = 0;
            while ($offset < $len) {
                \Fiber::suspend(['w', $sock]);
                $written = @fwrite($sock, substr($payload, $offset));
                if ($written === false || $written === 0) {
                    throw new \RuntimeException('backend write failed');
                }
                $offset += $written;
            }
        }
        @stream_socket_shutdown($sock, STREAM_SHUT_WR);

        $reply = '';
        while (!feof($sock)) {
            \Fiber::suspend(['r', $sock]);
            $chunk = @fread($sock, 8192);
            if ($chunk === false) {
                throw new \RuntimeException('backend read failed');
            }
            $reply .= $chunk;
        }
        return $reply;
    } finally {
        fclose($sock);
    }
}

function handleCall(Responder $call, string $backend): void
{
    try {
        if ($call instanceof ServerStreamingCall) {
            $request = $call->getMessage();
            // Create a fresh generator per call; never share one generator across Fibers.
            $call->respond((static function () use ($call, $backend, $request): \Generator {
                for ($i = 0; $i < 3; $i++) {
                    $reply = fetchBackend($backend, $request);
                    if ($call->isCancelled()) {
                        return;
                    }
                    yield $reply;
                }
            })());
        } elseif ($call instanceof UnaryCall) {
            $reply = fetchBackend($backend, $call->getMessage());
            if (!$call->isCancelled()) {
                $call->respond($reply);
            }
        }
    } catch (WorkDiscardedException) {
        // The client cancelled the call or its deadline expired.
    } catch (\Throwable $e) {
        \Rapira\log('gRPC call failed', LogLevel::Error, ['exception' => $e]);
        if (!$call->isFinalized()) {
            try {
                $call->fail(new Status(StatusCode::Internal, 'internal error'));
            } catch (RapiraThrowable) {
            }
        }
    }
}

/** @var GrpcDispatcher $dispatcher */
$dispatcher = \Rapira\get_dispatcher();
$backend = 'tcp://127.0.0.1:9002';

$idle = [];
for ($i = 0; $i < MAX_CONCURRENT; $i++) {
    $fiber = new \Fiber(static function () use ($backend): void {
        while (true) {
            /** @var Responder $call */
            $call = \Fiber::suspend();
            try {
                handleCall($call, $backend);
            } finally {
                // Release the call before parking so Rapira frees the slot immediately.
                $call = null;
            }
        }
    });
    $fiber->start();
    $idle[] = $fiber;
}

$reads = [];
$writes = [];
$waiters = [];
$active = 0;
$closed = false;

$step = static function (\Fiber $fiber, mixed $value = null) use (&$active, &$idle, &$reads, &$writes, &$waiters): void {
    $wait = $fiber->resume($value);
    if ($wait === null) {
        $active--;
        $idle[] = $fiber;
        return;
    }
    [$op, $stream] = $wait;
    $id = (int) $stream;
    if ($op === 'r') {
        $reads[$id] = $stream;
    } else {
        $writes[$id] = $stream;
    }
    $waiters[$id] = $fiber;
};

$dispatch = static function (Responder $call) use (&$active, &$idle, $step): void {
    $active++;
    $step(array_pop($idle), $call);
};

while (true) {
    if ($active === 0) {
        if ($closed) {
            break;
        }
        try {
            $dispatch($dispatcher->receive());
        } catch (ClosedException) {
            break;
        }
    }

    if (!$closed) {
        try {
            while ($idle !== [] && ($call = $dispatcher->tryReceive()) !== null) {
                $dispatch($call);
                $call = null;
            }
        } catch (ClosedException) {
            $closed = true;
        }
    }

    if ($active === 0) {
        continue;
    }

    $r = $reads;
    $w = $writes;
    $e = [];
    $block = $closed || $idle === [];
    error_clear_last();
    $ready = @stream_select($r, $w, $e, $block ? null : 0, $block ? null : POLL_TIMEOUT_US);
    if ($ready === false) {
        $err = error_get_last();
        error_clear_last();
        if ($err !== null && str_contains($err['message'], '[4]')) {
            continue;
        }
        throw new \RuntimeException($err['message'] ?? 'stream_select failed');
    }
    if ($ready === 0) {
        continue;
    }

    foreach ($r as $stream) {
        $id = (int) $stream;
        $fiber = $waiters[$id];
        unset($reads[$id], $waiters[$id]);
        $step($fiber);
    }
    foreach ($w as $stream) {
        $id = (int) $stream;
        $fiber = $waiters[$id];
        unset($writes[$id], $waiters[$id]);
        $step($fiber);
    }
}
```

Follow these gRPC rules in concurrent Fiber handlers:

- **Release call and metadata references before parking:** Set `$call = null` in the Fiber `finally` block. Also clear any variable holding `$call->getResponseMetadata()` because it returns `$call` itself.
- **Create a fresh generator for each stream:** Never share one `\Generator` across Fibers. Passing a generator already running on another Fiber throws `\Error`.
- **Check cancellation after async waits:** Call `$call->isCancelled()` after each I/O wait so expired deadlines skip unneeded work. Catch `WorkDiscardedException` around `respond()` and `fail()`.
- **Account for streaming backpressure:** When a slow client stops reading, `ServerStreamingCall::respond()` blocks the worker thread and pauses other Fibers on that thread.

See [Concurrent exchanges](/docs/dispatcher/#concurrent-exchanges) for Fiber pooling details, `EINTR` handling, and when to prefer a sequential `receive()` loop.

## Return errors and details

Use `fail()` for expected application errors:

```php
$call->fail(new Rapira\Grpc\Status(
    Rapira\Grpc\StatusCode::InvalidArgument,
    'text is required',
));
```

`StatusCode` contains the 16 gRPC error codes and has no `Ok` case. A successful `respond()` sends `OK`, and `fail()` sends error statuses.

An optional third argument to `Status` accepts a list of `Rapira\Grpc\ErrorDetail` objects (protobuf type URL plus serialized message bytes). gRPC and gRPC-Web send details in `grpc-status-details-bin`; Connect includes them in the JSON error body. Construct `ErrorDetail` directly; `ReflectionClass::newInstanceWithoutConstructor()` throws `ReflectionException`.

Rapira does not catch `Rapira\Grpc\Exception\GrpcException` automatically. Catch it and pass `$e->status` to `fail()`.

Rapira returns `UNAVAILABLE` before PHP runs when:

- The pool queue stays full for 30 seconds or the 64 MiB pending body budget fills.
- The pool is stopping.
- No worker is ready during boot-failure backoff.

An interceptor can also reject a call before PHP runs with its own status, such as `UNAUTHENTICATED`. See [Interceptors](#interceptors).

## Metadata {#metadata}

Read request metadata from `$call->getContext()->metadata`. `values($name)` returns all values for `$name` in arrival order (case-insensitive). The read-only `entries` array stores lowercase names.

Rapira strips transport headers (`grpc-timeout`, `content-type`, `te`) and drops non-printable ASCII text values. For `-bin` keys, Rapira splits values on `,`, base64-decodes each piece into raw bytes, and drops pieces that fail to decode. When [OpenTelemetry](/docs/opentelemetry/#host-spans) is enabled, Rapira replaces incoming `traceparent` metadata with the host server span context while preserving `tracestate` and `baggage`. When OpenTelemetry is disabled, trace headers pass to PHP unchanged.

Set response metadata before calling `respond()` or `fail()`:

```php
$requestId = $call->getContext()->metadata->values('x-request-id')[0] ?? '';
$metadata = $call->getResponseMetadata();
$metadata->addHeader('x-request-id', $requestId);
$metadata->addBinaryHeader('x-token-bin', "\x00\xff");
$metadata->addTrailer('x-result', 'completed');
```

`addHeader()` and `addTrailer()` accept printable ASCII (including empty strings), trimming leading and trailing spaces on send. Use `addBinaryHeader()` and `addBinaryTrailer()` with names ending in `-bin` for binary bytes.

Rapira lowercases response metadata names. Names may contain only `0-9`, `a-z`, `_`, `-`, and `.` ([gRPC HTTP/2 protocol](https://github.com/grpc/grpc/blob/master/doc/PROTOCOL-HTTP2.md#requests)). Transport names, invalid names, invalid values, or `-bin` names passed to text methods throw `\ValueError`. Repeated names append values.

`headers()` and `trailers()` return snapshots. Connect sends each trailer as a header prefixed with `trailer-`. Send request metadata in `grpcurl` with `-H 'x-request-id: demo-1'`.

> [!NOTE]
> `$call->getResponseMetadata()` returns the call object itself (`UnaryCall` or `ServerStreamingCall`). Do not retain that reference past call finalization, or the call stays alive across iterations.

## Interceptors {#interceptors}

List interceptors in `grpc.interceptors` in execution order, each with its own configuration table. Rapira includes the `auth` interceptor.

### Authentication {#authentication}

`auth` requires a configured bearer token on each call. Store one token per line in a token file:

```text
# rapira gRPC tokens
2f1c9a7e4b0d4c8f9e3a
ci.deploy-token
```

Rapira trims whitespace from each line and ignores blank lines and `#` comments. Tokens may contain `A-Z`, `a-z`, `0-9`, `-`, `.`, `_`, `~`, `+`, and `/`, with optional trailing `=`. Enable the interceptor in `rapira.toml`:

```toml
[grpc]
descriptor_set = "api.binpb"
interceptors = ["auth"]

[grpc.auth]
tokens_file = "grpc-tokens"
```

A relative `tokens_file` path resolves against the `rapira.toml` directory. See [The `[grpc.auth]` table](/docs/configuration#grpc-auth).

Clients send one `authorization` metadata value as `Bearer <token>`:

{{< code-group >}}
{{< code-tab label="Linux / macOS" >}}
```bash
grpcurl -plaintext -H 'authorization: Bearer ci.deploy-token' 127.0.0.1:50051 list
```
{{< /code-tab >}}
{{< code-tab label="Windows" >}}
```powershell
grpcurl -plaintext -H "authorization: Bearer ci.deploy-token" 127.0.0.1:50051 list
```
{{< /code-tab >}}
{{< /code-group >}}

Because the listener uses cleartext, put a [TLS proxy](#protocols-and-limits) in front of untrusted network clients ([RFC 6750 §5.3](https://www.rfc-editor.org/rfc/rfc6750#section-5.3)).

Missing or invalid tokens return `UNAUTHENTICATED` (HTTP `401` with `WWW-Authenticate: Bearer` for Connect unary calls) before Rapira reads the body or invokes PHP.

- `grpc.health.v1.Health` requires no token so [Kubernetes gRPC probes](https://kubernetes.io/docs/tasks/configure-pod-container/configure-liveness-readiness-startup-probes/#define-a-grpc-liveness-probe) work without metadata.
- Reflection requires a token.
- An unauthenticated call to an unknown method returns `UNAUTHENTICATED`, not `UNIMPLEMENTED`.
- PHP still receives the `authorization` metadata on authenticated calls.

Rapira loads the token file once at startup and compares SHA-256 digests in constant time. Unreadable files, empty files, and invalid tokens fail startup. Restart Rapira to load changed tokens; reloads keep the initial set.

## Deadlines and cancellation

Clients set timeouts with `grpc-timeout` (gRPC, gRPC-Web) or `connect-timeout-ms` (Connect). `grpc.default_timeout_secs` sets a fallback deadline when clients send none, and `grpc.max_timeout_secs` caps client timeouts. Both default to unset (no deadline and no request-read time limit); set both for untrusted clients.

`$call->getContext()->deadline` holds the deadline as a Unix timestamp in seconds or `null`. `receivedAt` holds the timestamp when Rapira finished reading the request message.

Test a two-second deadline:

{{< code-group >}}
{{< code-tab label="Linux / macOS" >}}
```bash
grpcurl -plaintext -max-time 2 -d '{"text":"hello"}' 127.0.0.1:50051 example.v1.Echo/Echo
```
{{< /code-tab >}}
{{< code-tab label="Windows" >}}
```powershell
'{"text":"hello"}' | grpcurl -plaintext -max-time 2 -d '@' 127.0.0.1:50051 example.v1.Echo/Echo
```
{{< /code-tab >}}
{{< /code-group >}}

When a deadline expires, the client receives `DEADLINE_EXCEEDED` and `isCancelled()` returns `true`. Rapira cannot preempt running PHP code, so check `isCancelled()` during long operations and catch `WorkDiscardedException` around response calls.

The `receive()` timeout limits only idle waits and does not affect call deadlines. Use `grpc.pool.request_terminate_timeout_secs` for a wall-clock watchdog limit.

## Load the descriptor set from a URL {#descriptor-set-url}

Any `descriptor_set` value starting with `http://` or `https://` is treated as a URL (like a [Buf image input](https://buf.build/docs/reference/inputs/#image-formats)); all other values are file paths:

```toml
[grpc]
descriptor_set = "https://schemas.example.com/billing/v42/api.binpb"
```

Rapira downloads the descriptor set with one GET request at startup before workers start. Any download failure exits with code `1` without retries, and Rapira saves no local copy.

- The response body must be an uncompressed binary `FileDescriptorSet`.
- Rapira follows up to 10 redirects (including `https://` to `http://`). HTTP status `400` or higher fails startup.
- HTTPS uses the system trust store. On Linux, set `SSL_CERT_FILE` or `SSL_CERT_DIR` for a custom CA. On macOS and Windows, Rapira uses the OS certificate store and ignores those variables.
- URL userinfo (`https://user:password@host/api.binpb`) sends HTTP Basic credentials. Logs strip userinfo and query strings.
- Proxy settings read `ALL_PROXY`, `HTTPS_PROXY`, `HTTP_PROXY`, and `NO_PROXY`.
- Connect, response headers, and body each have a 30-second timeout; maximum set size is 64 MiB.

> [!WARNING]
> Rapira does not verify descriptor set checksums or signatures. Use a trusted `https://` host that never redirects to `http://`. Version every schema URL in the path instead of overwriting one URL in place so every server instance loads the same schema.

## Services and reflection

Rapira loads the descriptor set once at startup; invalid sets, missing imports, failed downloads, or unknown configured services fail startup. Restart Rapira after schema changes because reloads keep the loaded set.

By default, Rapira serves services from files that no other file in the set imports, skipping imported dependencies such as `google/longrunning/operations.proto`. Set `grpc.services` (for example `["billing.v1.InvoiceService"]`) to serve a subset or an imported service.

Client-streaming methods, bidirectional streaming methods, unserved services, and unknown methods return `UNIMPLEMENTED`. Startup logs a warning for each client-streaming or bidirectional method in a served service.

Rapira disables reflection by default. Setting `reflection = true` enables `grpc.reflection.v1` and `grpc.reflection.v1alpha`, exposing every file and symbol in the descriptor set.

With `reflection = false`, pass the proto files to `grpcurl`:

{{< code-group >}}
{{< code-tab label="Linux / macOS" >}}
```bash
grpcurl -plaintext -import-path proto -proto echo.proto -d '{"text":"hello"}' 127.0.0.1:50051 example.v1.Echo/Echo
```
{{< /code-tab >}}
{{< code-tab label="Windows" >}}
```powershell
'{"text":"hello"}' | grpcurl -plaintext -import-path proto -proto echo.proto -d '@' 127.0.0.1:50051 example.v1.Echo/Echo
```
{{< /code-tab >}}
{{< /code-group >}}

## Health checks

Rapira serves the [gRPC health checking protocol](https://github.com/grpc/grpc/blob/master/doc/health-checking.md) (`grpc.health.v1.Health`) on the gRPC listener. `Check` and `Watch` return `SERVING` for `""` and each served service, and `NOT_SERVING` during shutdown.

The health service does not probe PHP; if PHP fails to boot, health stays `SERVING` while RPC calls return `UNAVAILABLE`. `grpc.services` cannot list the built-in health or reflection services.

Check health via Connect JSON without a schema:

{{< code-group >}}
{{< code-tab label="Linux / macOS" >}}
```bash
curl -H 'Content-Type: application/json' -d '{}' http://127.0.0.1:50051/grpc.health.v1.Health/Check
```
{{< /code-tab >}}
{{< code-tab label="Windows" >}}
```powershell
'{}' | curl.exe -H "Content-Type: application/json" -d '@-' http://127.0.0.1:50051/grpc.health.v1.Health/Check
```
{{< /code-tab >}}
{{< /code-group >}}

## Protocols and limits {#protocols-and-limits}

- Use binary gRPC-Web (`application/grpc-web+proto`). Rapira does not support gRPC-Web text mode and returns `UNIMPLEMENTED`.
- Configure CORS preflight handling at your reverse proxy; Rapira does not answer CORS preflight requests.
- Invalid Connect JSON returns `INVALID_ARGUMENT` before PHP runs. The JSON decoder ignores unknown fields but rejects unknown enum names.
- Methods with `option idempotency_level = NO_SIDE_EFFECTS;` also accept Connect `GET` requests.
- Messages support gzip compression; other encodings return `UNIMPLEMENTED`.
- PHP service requests have fixed 4 MiB body and 4 MiB decompressed-message limits (`RESOURCE_EXHAUSTED` above the limit).
- A PHP response that fails Connect JSON encoding returns `INTERNAL` and logs a warning (binary protobuf skips JSON conversion).
- Connect JSON request decoding limits decoded element memory to 32 MiB per field and protobuf nesting depth to 100. Requests that exceed either limit return `INVALID_ARGUMENT` before PHP runs. For untrusted clients, put a proxy in front of Rapira to limit decompressed request size.
- `$call->getContext()->tls` is always `null`. Terminate TLS at a proxy (using HTTP/2 upstream to Rapira for native gRPC).
- HTTP/2 keepalive sends a PING after `grpc.keepalive_interval_secs` idle (default `10` s) and closes the connection after `grpc.keepalive_timeout_secs` (default `10` s) without an answer. These keys do not apply to HTTP/1.1 clients.

## HTTP and gRPC together

One configuration can enable both `[http]` and `[grpc]`. Each plugin runs its own listener, entry script, queue, and worker pool inside one server process. `[grpc.pool]` accepts the same keys as `[http.pool]` with `mode = "dispatcher"`. See [Configuration](/docs/configuration#grpc) and [Process model](/docs/process-model).

## Windows notes

Windows serves the same gRPC listener, `[grpc.auth]` interceptor, and PHP API with these differences:

- `grpc.listen` accepts TCP addresses only (`unix:` sockets are unsupported).
- `grpc.pool.execution_clock` accepts `"cpu"` for configuration parity while using wall-clock timers.
- Windows has no `SIGHUP` or `SIGUSR2` reload signals; restart Rapira after code or configuration changes.

## IDE stubs

Add [`rapira.stub.php`](https://github.com/rapira-rs/rapira/blob/main/crates/sapi/rapira.stub.php), [`rapira_grpc.stub.php`](https://github.com/rapira-rs/rapira/blob/main/crates/plugins/grpc/rapira_grpc.stub.php), and [`rapira_exception.stub.php`](https://github.com/rapira-rs/rapira/blob/main/crates/sapi/rapira_exception.stub.php) to your project for IDE completion.

<section class="faq-section">
<details class="faq-item">
<summary>How do incoming size limits apply?</summary>
<div class="faq-answer">

The 4 MiB request-body limit includes the five-byte message frame prefix. Built-in health and reflection services limit incoming messages to 16 KiB. Neither limit restricts response size.

</div>
</details>
<details class="faq-item">
<summary>What limits apply to <code>google.protobuf.Any</code> in JSON responses?</summary>
<div class="faq-answer">

Connect JSON response encoding decodes each `google.protobuf.Any` payload under a separate 32 MiB budget. Exceeding that budget returns `INTERNAL` and logs a warning. Binary protobuf clients skip this conversion.

</div>
</details>
</section>
