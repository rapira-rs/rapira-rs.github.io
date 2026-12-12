---
title: Execution modes
description: "Classic, Worker, and Dispatcher behavior, selection, and runtime identification."
---

The HTTP pool runs PHP in one of three execution modes. The [gRPC pool](/docs/grpc) always uses Dispatcher mode.

| Mode | Behavior |
| --- | --- |
| [Classic](/docs/classic) | Runs the entry script in a fresh PHP request each time, like php-fpm. |
| [Worker](/docs/worker) | Initializes the application once and loops over requests while refilling PHP superglobals. |
| [Dispatcher](/docs/dispatcher) | Initializes the application once and delivers each request as an object through an API call. |

These mode names are `http.pool.mode` values and `Rapira\Mode` enum cases. Classic clears application state after each request. Worker and Dispatcher keep one initialized application across requests.

## Classic

Rapira runs the entry script in a fresh PHP request each time, refills superglobals, sends the response, and clears request state. Persistent connections and extension state remain on the worker thread. Existing php-fpm applications run without code changes, with PHP embedded directly in the server process instead of over FastCGI. See [Classic mode](/docs/classic).

## Worker

Worker mode uses the same superglobals and output functions (`echo`, `header()`) as Classic mode. The entry script initializes the application once and waits in a loop. For each request, Rapira refills superglobals and calls the handler.

Initialization runs once per app instance rather than per request, which reduces request latency. Static properties, singletons, and global state persist across requests. Set [`http.pool.max_requests`](/docs/configuration#http-pool) to recycle app instances and bound memory leaks. See [Worker mode](/docs/worker) and [HTTP](/docs/http).

## Dispatcher

In Dispatcher mode, the entry script receives each work unit through `\Rapira\get_dispatcher()->receive()`. HTTP pools deliver `Rapira\Http\Exchange` objects (wrapping a `Rapira\Http\Request` and response methods). gRPC pools deliver `Rapira\Grpc\UnaryCall` or `Rapira\Grpc\ServerStreamingCall` objects.

Rapira does not populate superglobals in this mode. Code that reads superglobals requires Worker mode or an adapter. PHP output from `echo` goes to the `php` log target at `info` level instead of the client.

A dispatcher worker thread can hold up to 128 concurrent work units across PHP Fibers when you pull work with `tryReceive()`. Calling `receive()` blocks the worker thread while waiting. At 128 open units, `tryReceive()` returns `null`, `receive(0)` throws `Rapira\Exception\TimeoutException`, and `receive()` with a nonzero timeout throws `\Error`. Increase `http.pool.workers` or `grpc.pool.workers` to add parallel worker threads. See [Dispatcher mode](/docs/dispatcher) and [gRPC](/docs/grpc).

## `$_SERVER` before the first request {#server-before-the-first-request}

In Worker and Dispatcher modes, the entry script starts before the first request. At startup, Rapira fills `$_SERVER` like the PHP CLI does for `php entrypoint.php`:

| Key | Value |
| --- | --- |
| Pool and process environment variables | Values from [`[http.pool.env]`](/docs/configuration#http-pool-env), `[grpc.pool.env]`, or the startup environment |
| `PHP_SELF`, `SCRIPT_NAME`, `SCRIPT_FILENAME`, `PATH_TRANSLATED` | Absolute path of the entry script |
| `DOCUMENT_ROOT` | Empty string |
| `REQUEST_TIME`, `REQUEST_TIME_FLOAT` | Start time of the entry script |
| `argv` | List containing the absolute path of the entry script |
| `argc` | `1` |

`$_SERVER` receives environment variables when `variables_order` includes `S`. `$_ENV` receives them only when `variables_order` includes `E` (production `GPCS` omits `E`). The entry script path replaces any same-named environment variable, such as `SCRIPT_FILENAME`. `$argv` and `$argc` match `$_SERVER`.

In Dispatcher mode, `$_SERVER` keeps these startup values until the entry script restarts, and request data lives on the request object. In Worker mode, Rapira refills `$_SERVER` with [`[http.pool.env]`](/docs/configuration#http-pool-env) entries and request data on each request. Request variables override same-named pool entries, and `SCRIPT_NAME` holds `/<entry-script>`. In Classic mode, each request's `$_SERVER` also contains only [`[http.pool.env]`](/docs/configuration#http-pool-env) entries and no other process environment variable.

## Reading the mode at runtime {#reading-the-mode-at-runtime}

`\Rapira\get_mode()` returns the pool mode as a `Rapira\Mode` enum case (`Classic`, `Worker`, or `Dispatcher`). It takes no arguments and never throws. Rapira reads the mode once at startup and ignores reloads, so restart the server to change it.

```php
<?php
// entry.php

use Rapira\Mode;

$app = require __DIR__ . '/bootstrap.php';

match (\Rapira\get_mode()) {
    Mode::Classic => $app->handleOnce(),
    Mode::Worker => $app->runWorkerLoop(),
    Mode::Dispatcher => $app->runDispatcherLoop(),
};
```

## Mode selection

The `mode` key in `[http.pool]` selects the HTTP mode (default `"dispatcher"`). Set it explicitly in `rapira.toml`:

```toml
[http]
listen = "127.0.0.1:8000"

[http.pool]
entrypoint = "public/index.php"
mode = "classic"                      # "classic", "worker", or "dispatcher". Default: "dispatcher".
```

```sh
rapira serve rapira.toml
```

The HTTP pool supports all three modes. The gRPC pool supports only `"dispatcher"` and rejects other values at startup.

In Worker and Dispatcher modes, the entry script must loop over incoming requests. If a plain php-fpm script exits before accepting a request, Rapira counts a failed boot. See [Pool management](/docs/process-model#pool-management).

Use Classic when global state cannot persist between requests. Use Worker when an application reads superglobals and resets request state cleanly (see [Frameworks](/docs/frameworks/)). One mode applies to an entire pool. HTTP and gRPC pools can use different modes in one server. Run incompatible HTTP routes in a separate Classic instance.

> [!TIP]
> Start with Classic when migrating from php-fpm. Switch to Worker after you confirm that the application resets request state between requests.
