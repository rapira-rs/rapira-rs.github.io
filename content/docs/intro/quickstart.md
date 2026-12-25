---
title: Quickstart
description: Run a PHP application in Classic and Worker modes. Store settings in rapira.toml.
---

This guide runs a PHP script in Classic mode and then converts it to Worker mode. Install [Rapira](/docs/intro/installation) before you begin.

## Classic mode

Classic mode runs any existing PHP application without code changes. Rapira runs the entry script again for each request, like php-fpm.

Create `public/index.php`:

```php
<?php
header('Content-Type: text/plain');
echo "Hello, " . ($_GET['name'] ?? 'anonymous') . "!\n";
echo "Method: {$_SERVER['REQUEST_METHOD']}\n";
```

Create `rapira.toml` next to `public/`. Set `mode` to `"classic"` and point `entrypoint` to the entry script:

```toml
[http]
listen = "127.0.0.1:8000"

[http.pool]
entrypoint = "public/index.php"
mode = "classic"
```

Start the server:

```sh
rapira serve rapira.toml
```

Rapira binds `127.0.0.1:8000`. Send a request from another terminal:

{{< code-group >}}
{{< code-tab label="Linux / macOS" >}}
```bash
curl 'http://127.0.0.1:8000/?name=world'
```
{{< /code-tab >}}
{{< code-tab label="Windows" >}}
```powershell
curl.exe 'http://127.0.0.1:8000/?name=world'
```
{{< /code-tab >}}
{{< /code-group >}}

```text
Hello, world!
Method: GET
```

Worker threads stay active between requests with an initialized PHP interpreter in each thread. Classic mode clears request state after each request, including variables, the autoloader, and framework objects.

## Worker mode

Worker mode initializes the script once and handles requests in a loop. Rapira refills superglobals for each request and keeps `echo` and `header()` working. See [Execution modes](/docs/execution-modes).

Create `worker.php` in the project root:

```php
<?php

// This value remains available for each request in this worker.
$handled = 0;

$handler = static function () use (&$handled): void {
    $handled++;
    header('Content-Type: text/plain');
    echo "Hello, " . ($_GET['name'] ?? 'anonymous') . "!\n";
    echo "this worker handled {$handled} request(s)\n";
};

while (\Rapira\handle_request($handler)) {
    gc_collect_cycles();
}
```

`\Rapira\handle_request()` waits for a request, runs the handler, and returns `true`. It returns `false` when the worker stops or restarts the app, ending the loop. Call `\Rapira\handle_request()` only from the top-level script loop; calling it in other modes throws `Rapira\Exception\NotInWorkerModeError`.

Rapira provides `\Rapira\handle_request()` through its built-in PHP module, so this example needs no autoloader. Applications with Composer dependencies must load `vendor/autoload.php` before the loop.

Stop the Classic server with `Ctrl-C`. Update `rapira.toml` to Worker mode:

```toml
[http]
listen = "127.0.0.1:8000"

[http.pool]
entrypoint = "worker.php"
mode = "worker"
```

Start Rapira again:

```sh
rapira serve rapira.toml
```

Send the request several times:

{{< code-group >}}
{{< code-tab label="Linux / macOS" >}}
```bash
curl 'http://127.0.0.1:8000/?name=world'
```
{{< /code-tab >}}
{{< code-tab label="Windows" >}}
```powershell
curl.exe 'http://127.0.0.1:8000/?name=world'
```
{{< /code-tab >}}
{{< /code-group >}}

Each worker thread tracks its own counter as it pulls requests from the pool queue. By default, Rapira matches the worker count to available CPUs. Set `workers = 1` in `[http.pool]` to run one worker. See [Process model](/docs/process-model).

Objects created before the `while` loop stay in memory until the app restarts, including the Composer autoloader, container, connections, routes, and templates. Only request state resets on each iteration.

> [!WARNING]
> Reset request state that persists in memory, such as static properties, globals, and open transactions. See [Worker mode](/docs/worker).

Call `rapira_finish_request()` to flush the response before the handler finishes post-response work. See [Finishing the response early](/docs/http#finishing-the-response-early).

## Configuration file

`rapira serve` accepts only the configuration file path. Rapira rejects unknown keys at startup. See [Configuration](/docs/configuration) and [Command line](/docs/cli).

> [!NOTE]
> Relative `http.pool.entrypoint` paths resolve against the directory that contains `rapira.toml`, not the current working directory.

## Stopping the server

Press `Ctrl-C` to stop the server cleanly. On Linux and macOS, the first `SIGINT` or `SIGTERM` (and on Windows, `Ctrl-C` or `Ctrl-Break`) closes listeners, drains open connections, and stops PHP. Pressing `Ctrl-C` a second time forces an immediate exit with code `130`. See [Signals](/docs/process-model#signals).

## Next steps

- [Worker mode](/docs/worker): persistent loop contract, state cleanup, and app recycling.
- [Dispatcher mode](/docs/dispatcher): streaming responses, uploads, and `sendFile()`.
- [Frameworks](/docs/frameworks/): integration guides for Symfony, Laravel, and Yii3.
