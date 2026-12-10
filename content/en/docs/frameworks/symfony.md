---
title: Symfony
description: Running Symfony in Worker mode with a worker script, service resets between requests, and .env values in the container.
---

Symfony runs in Worker mode without application code changes. A `worker.php` script replaces `public/index.php`, boots the kernel once per worker thread, and calls `handle()` for each request.

## Behavior in Worker mode

The worker script boots the kernel once outside the loop. The autoloader, container, router, event dispatcher, and connections stay in memory until the worker restarts. See [Worker mode](/docs/worker) and [Execution modes](/docs/execution-modes).

For each request, the handler builds a `Request` from superglobals, calls `handle()`, `send()`, and `terminate()`, and calls `services_resetter` to reset stateful services. Native PHP sessions isolate each client across requests. Each worker thread runs one kernel without sharing PHP objects across threads. See [Process model](/docs/process-model).

## Prerequisites

Install [Rapira](/docs/intro/installation) and place `worker.php` next to `composer.json`. Serving HTTP requires no host `php` binary. Run `bin/console` with `rapira php bin/console`, available in Rapira v0.12.0 and later. Run Composer with the standard Docker image or a host `php` binary. See [Running PHP CLI commands](/docs/cli/#php-cli).

Symfony requires native `ctype` and `iconv` extensions (included in all Rapira releases). Enable both on a host PHP CLI and when [building from source](/docs/intro/build-from-source).

The worker uses `symfony/dotenv` to read `.env` without `symfony/runtime`. Keep `symfony/runtime` for `bin/console` and `public/index.php`, or remove the Dotenv call if your deployment environment supplies all variables.

## The worker script

Save `worker.php` in the project root (works for both Symfony 7 and Symfony 8):

```php
<?php

declare(strict_types=1);

use App\Kernel;
use Symfony\Component\Dotenv\Dotenv;
use Symfony\Component\HttpFoundation\Request;

require __DIR__ . '/vendor/autoload.php';

// public/index.php delegates this to symfony/runtime; the worker runs it once at boot.
(new Dotenv())->bootEnv(__DIR__ . '/.env');

$kernel = new Kernel($_SERVER['APP_ENV'], (bool) $_SERVER['APP_DEBUG']);
$kernel->boot();
$container = $kernel->getContainer();

$handler = static function () use ($kernel, $container): void {
    $request = Request::createFromGlobals();

    try {
        $response = $kernel->handle($request);
        $response->send();
        $kernel->terminate($request, $response);
    } finally {
        // Resets every service tagged with kernel.reset, even if send() or terminate() throws.
        if ($container->has('services_resetter')) {
            $container->get('services_resetter')->reset();
        }
    }
};

while (\Rapira\handle_request($handler)) {
    gc_collect_cycles();
}
```

Key parts of this worker:

- **`(new Dotenv())->bootEnv(...)`:** Loads `.env` once before booting the kernel. Rapira keeps `$_ENV` values across requests.
- **One kernel per app instance:** `new Kernel(...)`, `boot()`, and `getContainer()` run once before the loop and read `$_SERVER['APP_ENV']`.
- **`$container->has('services_resetter')`:** Uses the public service ID rather than a version-specific class name. The same script works on Symfony 7 and 8 without errors if the service is absent.
- **Request loop:** `\Rapira\handle_request()` runs `$handler` per request and returns `false` on stop or restart. See [Worker mode](/docs/worker).

When debugging a leak, you can test `$container->reset()` (clears instantiated services) or `$kernel->reboot(null)` (rebuilds the container; fetch the new container via `$kernel->getContainer()` afterward). Do not use either on every request in production.

## `$_ENV` and the process environment

Rapira preserves `$_ENV` until the worker restarts, even with `variables_order = "GPCS"` and `auto_globals_jit = On`.

Because `GPCS` includes `S`, `$_SERVER` holds the startup and pool environment before the first request. Dotenv does not overwrite variables already present in `$_SERVER` or `$_ENV`, so environment variables always override `.env`.

Call `usePutenv()` only if application code reads Dotenv values with `getenv()`:

```php
(new Dotenv())->usePutenv()->bootEnv(__DIR__ . '/.env');
```

`usePutenv()` writes into Rapira's thread-local `putenv()` layer without mutating the OS process environment, so it is safe across ZTS worker threads. Symfony `%env(...)%` reads `$_ENV` without this call. Symfony Process forwards only keys present in `$_SERVER` or `$_ENV` to child processes. Add keys such as `PATH` or `HOME` to `[http.pool.env]`, or add `E` to `variables_order`, if child processes need them.

In production, set variables in [`[http.pool.env]`](/docs/configuration#http-pool-env), systemd, or your container runtime rather than `.env`.

## Starting Rapira

Create `rapira.toml` next to `worker.php`:

```toml
[http]
listen = "127.0.0.1:8000"

[http.pool]
entrypoint = "worker.php"
mode = "worker"
```

Start the server:

```sh
rapira serve rapira.toml
```

Verify with `curl -i http://127.0.0.1:8000/` (or `curl.exe` on Windows), then press `Ctrl-C` to stop Rapira.

Because `$_SERVER['SCRIPT_NAME']` is `/worker.php` and does not match the URI prefix, Symfony sets the base URL to `""`. Routing and `generateUrl()` work without `/worker.php` or `$_SERVER` overrides.

## Production

Install production dependencies and warm the cache before starting Rapira:

```sh
composer install --no-dev --optimize-autoloader
APP_ENV=prod rapira php bin/console cache:warmup
```

Set `DEFAULT_URI` to your application origin (Symfony defaults `router.default_uri` to `http://localhost` for console and email URLs).

Use a production `rapira.toml`:

```toml
[http]
listen = "127.0.0.1:8000"

[http.pool]
entrypoint = "worker.php"
mode = "worker"
workers = 4
max_requests = 500
request_terminate_timeout_secs = 30

[http.pool.env]
APP_ENV = "prod"
```

`max_requests` bounds memory leaks by recycling each app instance, and `request_terminate_timeout_secs` sets a wall-clock watchdog per request. See [Configuration](/docs/configuration) and [Process model](/docs/process-model).

After a deployment, send `SIGUSR2` to reload the apps and reset OPcache. See [Zero-downtime deploys](/docs/deployment#zero-downtime-deploys) for `opcache.file_cache`, `opcache.restrict_api`, and `opcache.preload` restart rules.

In a read-only [Distroless container](/docs/intro/installation#distroless), pre-warm `var/cache/prod` in the builder stage. Mount `/tmp` writable at runtime. Because Symfony writes `FilesystemAdapter` pools to the cache directory by default, set `APP_SHARE_DIR=var/share` before `cache:warmup` and at runtime. Then mount `/app/var/share` writable (`--tmpfs /app/var/share:rw,mode=1777`). Or configure an external cache backend while keeping `/app/var/cache/prod` read-only.

## What resets between requests

`services_resetter` calls `reset()` on every service tagged `kernel.reset` (such as buffered log handlers and debug collectors). It does not reset static properties, globals, library registries, or `ini_set()` changes; reset those in application code. See [Framework integration](/docs/frameworks/).

If process memory grows over time, application code or a bundle is retaining request state. Use [live object inspection](/docs/worker#object-inspection) and `max_requests` to isolate and bound leaks.

## Work after the response

Call [`rapira_finish_request()`](/docs/http#finishing-the-response-early) between `$response->send()` and `$kernel->terminate()` to deliver the response before post-response listeners run. The worker stays busy until `terminate()` returns.

## Development

In Worker mode, restart Rapira after PHP code changes. For automatic code reload during development, set `entrypoint = "public/index.php"` and `mode = "classic"` under `[http.pool]`. Classic mode runs a fresh application per request so saved edits take effect immediately.

## Errors and logs

Symfony handles uncaught exceptions and returns its own `500` page (`dev` shows details; `prod` shows a generic page). The `finally` block resets services and the worker keeps serving. Rapira logs unhandled PHP errors to stderr; see [Logging](/docs/logging).
