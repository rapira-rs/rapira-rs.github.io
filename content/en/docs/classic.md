---
title: Classic mode
description: Classic mode runs an ordinary PHP entry script with new state for each request.
---

Classic mode runs a standard PHP entry script such as `public/index.php` in a fresh PHP request for each HTTP request. Rapira refills the superglobals, runs the script, sends its output as the response, and clears request state. Most php-fpm applications run in Classic mode with no code changes.

## New state for each request

Each request runs a full PHP request cycle: initialization, script execution, and shutdown. PHP discards globals, static properties, the dependency injection container, ORM identity maps, and `ini_set()` changes before the next request. Persistent connections and extension state remain on the worker thread.

Each request starts in the resolved entry script directory. At the end of a request, PHP restores the directory saved before running the entry script (usually the server startup directory). PHP then runs shutdown callbacks and final destructors. Use absolute paths such as `__DIR__ . '/var/last.log'` in shutdown code.

Each PHP worker thread keeps its own working directory. Calling `proc_open()` without `$cwd` starts the child process in the server startup directory. Pass `getcwd()` as `$cwd` to use the application directory. `exec()`, `shell_exec()`, and `popen()` use the PHP working directory.

Rapira does not provide php-fpm's `fastcgi_finish_request()`. Use [`rapira_finish_request()`](/docs/http#finishing-the-response-early) to send the response before the script exits.

## Mode selection

Set `mode = "classic"` under `[http.pool]` in `rapira.toml`. Only the HTTP pool supports Classic mode. See [Configuration](/docs/configuration#http-pool).

A Classic entry script is standard PHP:

```php
<?php
// index.php
header('Content-Type: text/plain');
echo "Hello, " . ($_GET['name'] ?? 'anonymous') . "!\n";
echo "Method: {$_SERVER['REQUEST_METHOD']}\n";
```

Configure `rapira.toml`:

```toml
[http]
listen = "127.0.0.1:8000"

[http.pool]
entrypoint = "public/index.php"
mode = "classic"
```

Start the server with `rapira serve rapira.toml`. A relative `http.pool.entrypoint` resolves against the directory that contains `rapira.toml`. Each worker handles one request at a time, so `http.pool.workers` sets maximum concurrency. See [Process model](/docs/process-model).

## Entry script

Rapira does not map URLs to PHP files. Every request runs the configured entry script with the client path in `$_SERVER['REQUEST_URI']`.

The [static file middleware](/docs/static-files) serves matching `GET` and `HEAD` files before PHP runs. Alternatively, serve static assets through a CDN or [reverse proxy](/docs/deployment).

`SCRIPT_FILENAME` holds the absolute entry script path. `SCRIPT_NAME` holds its file name with a leading slash, such as `/index.php`. `DOCUMENT_ROOT` holds the entry script directory.

## Uploads

PHP parses `multipart/form-data` bodies and fills `$_FILES`, applying `upload_max_filesize` and `post_max_size` from `php.ini`.

Rapira enforces `http.max_body_size_mb` (default `8` MiB) on the full request body before PHP runs and returns `413` for larger bodies. Increase `http.max_body_size_mb` to match `post_max_size` when allowing larger uploads. See [Request bodies](/docs/http#request-bodies).

The `[http.uploads]` table applies only to Dispatcher mode. Rapira rejects it in Classic mode. See [The `[http.uploads]` table](/docs/configuration#the-http-uploads-table).

## OPcache

Rapira initializes PHP once before workers start, so all worker threads share one OPcache memory region. With OPcache enabled, requests reuse compiled bytecode instead of recompiling unchanged scripts. See [Running in production](/docs/deployment) for OPcache reload rules.

## Streaming and large responses {#large-responses}

Classic mode buffers an unflushed response in memory until the script ends or calls `rapira_finish_request()`, up to a 1 GiB cap. Call `flush()` to send headers immediately and stream chunks without hitting the 1 GiB cap. Enabling `ob_implicit_flush(true)` flushes after each output write.

```php
<?php
// stream.php
header('Content-Type: text/event-stream');
header('Cache-Control: no-cache');

for ($i = 1; $i <= 3; $i++) {
    echo "data: event {$i}\n\n";
    flush();
    sleep(1);
}
```

When PHP output buffering is active (`ob_start()`), call `ob_flush()` before `flush()`. For zero-copy file streaming (`Exchange::sendFile()`), use [Dispatcher mode](/docs/dispatcher#send-a-file) or a reverse proxy header such as `X-Accel-Redirect`. See [Response transmission](/docs/http#response-transmission).

## Classic versus Worker mode

Use Classic mode when an application or library stores request data in static properties or globals, or when migrating from php-fpm with minimal changes. Switch to [Worker mode](/docs/worker) once the application resets request state cleanly to avoid per-request bootstrap overhead.

> [!NOTE]
> `\Rapira\handle_request()` throws `Rapira\Exception\NotInWorkerModeError` in Classic mode. A Classic script exits at the end of each request and cannot run a request loop.
