---
title: Worker mode
description: "A Rapira worker loop, the handle_request() contract, persistent state, and common errors."
---

Worker mode keeps the PHP application initialized on each worker thread between requests. The script boots the application once and processes requests in a loop while Rapira refills superglobals. Unlike [Classic mode](/docs/classic), application state stays in memory, so the worker script must reset per-request state. See [Execution modes](/docs/execution-modes) and [Frameworks](/docs/frameworks/).

## The persistent loop

Initialize the application, define a request handler, and call `\Rapira\handle_request()` until `handle_request()` returns `false`:

```php
<?php
// worker.php
require __DIR__ . '/vendor/autoload.php';

$app = new App(); // The worker creates this object once and reuses it.

$handler = static function () use ($app): void {
    header('Content-Type: text/plain');
    http_response_code(200);
    echo $app->handle($_SERVER['REQUEST_URI']);
};

while (\Rapira\handle_request($handler)) {
    gc_collect_cycles();
}
```

Dispatcher is the default mode. Select Worker mode with `mode = "worker"` in `[http.pool]` of `rapira.toml`:

```toml
[http]
listen = "127.0.0.1:8000"

[http.pool]
entrypoint = "app/worker.php"
mode = "worker"
```

```sh
rapira serve rapira.toml
```

See [Configuration](/docs/configuration#http-pool) for all pool keys.

## The `handle_request()` contract

`\Rapira\handle_request(callable $handler): bool` behaves as follows:

- **Waits with zero CPU:** Blocks the worker thread until a request arrives.
- **Refills superglobals:** Populates `$_GET`, `$_POST`, `$_SERVER`, `$_COOKIE`, `$_FILES`, and `$_REQUEST` before running the handler.
- **Calls `$handler` with no arguments:** Use `function (): void` and capture dependencies with `use`. Rapira ignores any return value.
- **Sends handler output:** `echo`, `print`, `header()`, `http_response_code()`, and `setcookie()` build the response. See [HTTP](/docs/http).
- **Signals shutdown:** Returns `true` after each request and `false` when the worker stops or restarts the app. Exit the loop and script on `false`.
- **Top-level loop only:** Calling `handle_request()` inside its handler, a shutdown function, or a destructor throws `\Error`.

After each handler returns, Rapira runs request shutdown functions, flushes output buffers, closes the session, sends the response, and restores runtime INI changes.

Before the first `handle_request()` call, `$_SERVER` holds the startup and pool environment plus the entry script path, like the PHP CLI. See [`$_SERVER` before the first request](/docs/execution-modes#server-before-the-first-request).

## One loop per worker

Run one `handle_request()` loop with one router handler per worker script. In this example, the second loop starts only after the first `handle_request()` loop returns `false` during shutdown or app restart:

```php
while (\Rapira\handle_request($api)) {
}

// Reached only during shutdown.
while (\Rapira\handle_request($web)) {
}
```

## State that remains between requests

Objects created outside the handler persist until the app cycle ends, including the autoloader, container, configuration, routes, connections, and caches. Values created inside the handler belong to one request and free when their last references disappear.

Each app instance starts in the resolved entry script directory, and `chdir()` persists across later requests of that app instance. Calling `proc_open()` without `$cwd` starts the child in the server startup directory. Pass `getcwd()` as `$cwd` to use the application directory.

Open `php://input` inside the handler for each request. Reusing a handle from an earlier request or boot can read the wrong body or fail.

Rapira restores runtime INI changes made during a request after the response finishes. This covers `ini_set()`, `error_reporting()`, `set_time_limit()`, `set_include_path()`, and `session_set_save_handler()` calls made inside the handler. INI settings and `session_set_save_handler()` calls made before the loop stay active as the baseline for the cycle. When the cycle ends, PHP restores those settings to the `php.ini` startup values. If a request raises `memory_limit` and keeps live memory above the baseline, the worker recycles cleanly after sending the response.

> [!WARNING]
> Static properties, singletons, and registries persist across requests. Use [Classic mode](/docs/classic) until your application resets global state cleanly.

## Shutdown functions {#shutdown-functions}

A worker cycle runs from entry script start to exit. PHP runs shutdown functions registered before the loop once at the end of the cycle. PHP runs shutdown functions registered inside the handler at the end of that request in the app's current directory.

At the end of the cycle, PHP restores the directory saved before running the entry script (usually the server startup directory). PHP then runs initialization shutdown callbacks and final destructors in registration order, followed by callbacks registered after the loop. Use absolute paths such as `__DIR__ . '/var/last.log'` in cycle shutdown code.

```php
register_shutdown_function(static function (): void {
    // Runs once when the worker cycle ends.
});

$handler = static function (): void {
    register_shutdown_function(static function (): void {
        // Runs at the end of this request.
    });
};

while (\Rapira\handle_request($handler)) {
}
```

PHP destroys an object only when no references to it remain, not automatically at the end of a request. Objects held outside the handler run `__destruct()` once when the worker cycle ends.

An uncaught exception in a request shutdown function invokes the `set_exception_handler()` callback. Without one, Rapira logs the error and returns `500`, or cuts the response if output already started. The worker loop continues, but PHP skips remaining shutdown functions for that request.

<section class="faq-section">
<details class="faq-item">
<summary>Why does an initialization shutdown function not run after the first request?</summary>
<div class="faq-answer">

PHP stores shutdown functions in request state and clears them during request shutdown. At the first `handle_request()` call, Rapira saves and removes initialization callbacks so each request runs only its own callbacks. At the end of the cycle, Rapira restores the saved callbacks plus any callbacks registered after the loop.

</div>
</details>
</section>

## Streaming and large responses {#large-responses}

Worker mode buffers an unflushed response in memory until the handler returns or calls `rapira_finish_request()`, up to a 1 GiB cap. Call `flush()` to send headers immediately and stream chunks without hitting the 1 GiB cap. Enabling `ob_implicit_flush(true)` flushes after each output write.

```php
<?php
// stream-worker.php
$handler = static function (): void {
    header('Content-Type: text/event-stream');
    header('Cache-Control: no-cache');

    for ($i = 1; $i <= 3; $i++) {
        echo "data: event {$i}\n\n";
        flush();
        sleep(1);
    }
};

while (\Rapira\handle_request($handler)) {
}
```

When PHP output buffering is active (`ob_start()`), call `ob_flush()` before `flush()`. If the client disconnects during streaming, Rapira ends only the current request and keeps the worker loop running unless `ignore_user_abort(true)` is set. For zero-copy file streaming (`Exchange::sendFile()`), use [Dispatcher mode](/docs/dispatcher#send-a-file) or a reverse proxy header such as `X-Accel-Redirect`. See [Response transmission](/docs/http#response-transmission).

## Worker mode only

`\Rapira\handle_request()` throws `Rapira\Exception\NotInWorkerModeError` in Classic and Dispatcher modes. All Rapira exception classes implement `Rapira\Exception\RapiraThrowable`. Usage errors such as nested `handle_request()` calls throw plain `\Error` or `\ValueError`, which `catch (RapiraThrowable)` does not catch.

Use `\Rapira\get_mode()` in scripts that support multiple modes. See [Reading the mode at runtime](/docs/execution-modes#reading-the-mode-at-runtime).

## Common problems

- **Leaked request state:** Reset growing static arrays, request objects stored in singletons, and per-user logger context inside the handler. Set `http.pool.max_requests` to recycle each app instance after `max_requests` to `1.5 × max_requests` requests and bound memory leaks.
- **Uncollected reference cycles:** Reference counting frees acyclic objects immediately, while cyclic graphs wait for the cycle collector. Calling `gc_collect_cycles()` between requests keeps collection timing predictable.
- **Stalled requests:** Set `http.pool.request_terminate_timeout_secs` to interrupt PHP and wake blocked response writes when a request exceeds the limit. See [Pool management](/docs/process-model#pool-management) for the watchdog grace period and exit code `124`.
- **Failed boots:** If the script exits before calling `handle_request()`, Rapira retries with backoff. After `http.pool.max_boot_failures` (default `5`) before serving any request, Rapira exits with code `70`. See [Pool management](/docs/process-model#pool-management).
- **Uncaught exceptions vs fatal errors:** An uncaught handler exception invokes `set_exception_handler()` or returns `500` (or cuts an already-started response) without ending the loop. `exit()` and `die()` end only the current request and send current output. A fatal error ends the script and restarts it cleanly.
- **Post-response work:** Call [`rapira_finish_request()`](/docs/http#finishing-the-response-early) to send the response before running post-response tasks.

## Inspecting live objects {#object-inspection}

Use two runtime functions to inspect retained objects in Worker and Dispatcher modes:

- `\Rapira\count_objects(): array` returns `array<class-string, int<1, max>>` of live objects in the process per class without adding strong references.
- `\Rapira\get_objects(array $classes = []): \WeakMap` returns a `\WeakMap<object, null>` of live objects, optionally filtered by class or interface names via `instanceof` without triggering autoloading.

```php
$counts = \Rapira\count_objects();
\Rapira\log('live objects', \Rapira\LogLevel::Debug, [
    'orders' => $counts[App\Order::class] ?? 0,
]);

$leaked = \Rapira\get_objects([App\Order::class]);
foreach ($leaked as $order => $_) {
    // Inspect retained instances weakly without preventing collection.
}
```

Both functions include objects in uncollected reference cycles until PHP collects them. Passing a non-string entry in `$classes` throws `\TypeError`.

## IDE stubs

Add [`rapira.stub.php`](https://github.com/rapira-rs/rapira/blob/main/crates/sapi/rapira.stub.php) and [`rapira_exception.stub.php`](https://github.com/rapira-rs/rapira/blob/main/crates/sapi/rapira_exception.stub.php) to your project for IDE type completion.
