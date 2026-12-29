---
title: Framework integration
description: "Framework worker loops, request state, persistent state, error handling, static files, and OPcache."
---

A framework application runs unchanged in Classic mode with its existing entry script. In Worker mode, the worker keeps application state in memory between requests. These rules apply to all frameworks.

## Classic and Worker modes

**Classic mode** runs your existing `public/index.php` in a fresh PHP request for each HTTP request. See [Classic mode](/docs/classic). Only the static files, TLS, and OPcache sections below apply to Classic mode.

**Worker mode** initializes the application once and calls `\Rapira\handle_request()` in a loop, keeping application state between requests. See [Execution modes](/docs/execution-modes) and [Worker mode](/docs/worker).

One codebase can keep both `public/index.php` and `worker.php` in the project root and switch via `http.pool.mode` and `http.pool.entrypoint`.

Each worker starts in the resolved entry script directory. Relative paths in `worker.php` resolve against the project root, and relative paths in `public/index.php` resolve against `public/`. In Worker and Dispatcher modes, `chdir()` persists for later requests of that app instance. In Classic mode, each request restores the saved startup directory before running shutdown callbacks.

## Worker loop

All frameworks follow the same worker loop:

```php
<?php
// worker.php
require __DIR__ . '/vendor/autoload.php';

$app = new App(); // Created once per app instance and reused.

$handler = static function () use ($app): void {
    header('Content-Type: text/plain');
    http_response_code(200);
    echo $app->handle($_SERVER['REQUEST_URI']);
};

while (\Rapira\handle_request($handler)) {
    gc_collect_cycles();
}
```

How the script works:

- **`require .../vendor/autoload.php`** loads the autoloader once until the worker restarts.
- **`$app = new App()`** boots the application or framework kernel before the loop.
- **`$handler = static function () use ($app): void`** defines a zero-argument handler reading superglobals and writing responses via `header()`, `http_response_code()`, and `echo`. See [HTTP](/docs/http).
- **`while (\Rapira\handle_request($handler))`** waits for each request, refills superglobals, runs `$handler`, and returns `true` (or `false` on stop/restart). Call it only from the top-level script loop; outside Worker mode it throws `Rapira\Exception\NotInWorkerModeError`.
- **`gc_collect_cycles()`** collects reference cycles between requests (does not fix leaks; see [Memory and recycling](#memory-and-recycling)).

Inside the handler, `SCRIPT_NAME` is `/worker.php`, `DOCUMENT_ROOT` is the script directory, and `REQUEST_URI` is the client path. Frameworks that route on `REQUEST_URI` generate URLs without `/worker.php`; check whether your framework reads `SCRIPT_NAME` before integrating it.

Before the first request, `$_SERVER` holds the startup and pool environment, `SCRIPT_NAME` holds the absolute script path, and `DOCUMENT_ROOT` is empty. During a request, `$_SERVER` holds [`[http.pool.env]`](/docs/configuration#http-pool-env) entries and request variables without the OS process environment (request variables override same-named pool entries). Read process environment variables before the loop or call `getenv()` in the handler, and do not compute a URL prefix from `$_SERVER` before the loop. See [`$_SERVER` before the first request](/docs/execution-modes#server-before-the-first-request).

## Per-request and resident state

Rapira rebuilds the left column for every request; the right column stays in memory between requests:

| New for every request | Remains between requests |
| --- | --- |
| `$_GET`, `$_POST`, `$_SERVER`, `$_COOKIE`: refilled with request data and [`[http.pool.env]`](/docs/configuration#http-pool-env) entries | Composer autoloader and loaded classes |
| `php://input`, `CONTENT_TYPE`, and `CONTENT_LENGTH` | `static` properties and variables |
| `$_FILES` and uploaded temporary files | Objects created before the loop (container, kernel, application) |
| Session data (`session_start()`, cookies) | Open resources (database connections, cache clients, streams) |
| Status code, headers, `setcookie()`, and output buffers | Resident ZTS PHP worker thread |
| Shutdown functions registered **inside** the handler | `$_ENV` values loaded before the loop |
| `max_execution_time` timer, re-armed per request | |

Rapira starts a fresh `max_execution_time` timer for each request and pauses it while waiting for work or response stream space. `http.pool.execution_clock` defaults to `"wall"`; set `"cpu"` on Linux for worker thread CPU time. When per-thread timers are unavailable in multi-worker pools, Rapira sets `max_execution_time=0` and `max_input_time=-1` while `request_terminate_timeout_secs` still applies.

> [!WARNING]
> **Resident objects do not run destructors after each request**
>
> PHP calls `__destruct()` only when no references remain or when the worker cycle ends. Reset per-request state inside the handler, not in destructors.

> [!WARNING]
> **Register request shutdown functions inside the handler**
>
> PHP runs shutdown functions registered outside the handler once when the worker cycle ends. PHP runs shutdown functions registered inside the handler at the end of that request.

> [!WARNING]
> **`$_ENV` persists between requests**
>
> Rapira does not rebuild `$_ENV` per request. Load environment config before the loop and never store request data in `$_ENV`. `putenv()` updates a thread-local layer for `getenv()` without modifying the OS process environment; pass `getenv()` to `proc_open()` when children need those values. In production, set variables in [`[http.pool.env]`](/docs/configuration#http-pool-env), systemd, or your container runtime.

## Error handling

- **`exit` or `die` inside the handler** sends the current status and output, increments `handled`, and keeps the worker running. If an `ob_start()` callback calls `exit()` during teardown or `rapira_finish_request()`, Rapira cuts started output or suppresses fallback output and returns `500`. Rapira increments `errors`, and Worker mode recycles the app when called inside `rapira_finish_request()`.
- **An uncaught exception or `Error`** invokes `set_exception_handler()` if registered. Otherwise it keeps any non-`200` status and headers already set, or returns `500` (empty body with `display_errors = 0`). If output already started, Rapira cuts the response. It increments `errors` and keeps the worker running.
- **A PHP fatal error** ends the persistent script, restarts the app on the same thread, and increments `recycles`. See [Process model](/docs/process-model).

## Static files {#static-files}

Serve framework assets from `public/` with the [static file middleware](/docs/static-files), a reverse proxy, or a CDN:

```toml
[http]
middleware = ["static"]

[http.static]
root = "public"
```

The default `forbid` list blocks `.php` files, and directory URLs always fall through to your entry script. See [Running in production](/docs/deployment).

## TLS and proxies

With [`[http.tls]`](/docs/configuration#http-tls), Rapira sets `$_SERVER['HTTPS']` to `on` and `$_SERVER['REQUEST_SCHEME']` to `https` in Classic and Worker modes. In Dispatcher mode, Rapira sets the `https` scheme on `Request::$uri` and populates `Request::$tls` without filling per-request `$_SERVER` keys. When a proxy terminates TLS over loopback or a Unix socket, Rapira sees plain HTTP. Forward hyphenated headers such as `X-Forwarded-Proto` and `X-Forwarded-For`. Configure framework trusted proxies. See [HTTP](/docs/http) and [Running in production](/docs/deployment).

## Memory and recycling {#memory-and-recycling}

Creating the application inside the handler builds a fresh object graph per request. Reference cycles can delay freeing until the cycle collector runs, so peak memory can exceed single-request memory even without a leak. Calling `gc_collect_cycles()` does not reclaim graphs still referenced by later initialization.

Set `memory_limit` above measured peak memory. Configure `http.pool.max_requests` to recycle each worker after `max_requests + 1` to `1.5 × max_requests` requests without dropping requests:

```toml
[http.pool]
max_requests = 100
```

Even when framework memory stays stable, keep `max_requests` enabled to bound unexpected growth. See [Configuration](/docs/configuration) and [Process model](/docs/process-model).

## OPcache and changed code

All worker threads share one OPcache memory region initialized on the main thread. On PHP 8.4, load `opcache.so` via `zend_extension` in `php.ini` (PHP 8.5 and PHP 8.6 bundle OPcache in `libphp`; see [php.ini](/docs/intro/installation#php-ini)).

In production with `opcache.validate_timestamps = 0`, a `SIGUSR2` reload empties OPcache and loads new code unless `opcache.file_cache` or `opcache.restrict_api` is enabled. Changes to `opcache.preload` scripts require a full restart. See [Zero-downtime deploys](/docs/deployment#zero-downtime-deploys).

During development, restart Rapira (`Ctrl-C`, then `rapira serve rapira.toml`) to reload resident Worker code, or switch temporarily to [Classic mode](/docs/classic).

## Framework guides

- **[Symfony](/docs/frameworks/symfony):** Persistent kernel with `services_resetter` for Symfony 7 and 8.
- **[Laravel](/docs/frameworks/laravel):** `rapira/laravel` bridge running Classic, Worker, and Dispatcher modes on Laravel Octane.
- **[Yii3](/docs/frameworks/yii3):** Persistent `HttpApplicationRunner` with `StateResetter`, or per-request runner.

Other frameworks can follow the same loop. Start by creating the application inside the handler; once that works, move initialization outside the loop and reset request state after each request. Use [Classic mode](/docs/classic) if the application or a dependency retains unsafe global state.
