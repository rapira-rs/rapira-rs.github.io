---
title: Yii3
description: Running Yii3 in Worker mode with a resident HttpApplicationRunner, StateResetter, or a per-request runner.
---

Yii3 supports persistent workers using two public APIs (matching the official [`yiisoft/yii-runner-roadrunner`](https://github.com/yiisoft/yii-runner-roadrunner) design):

- `ApplicationRunner::getContainer()` exposes the DI container without subclasses or private state access.
- `Yiisoft\Di\StateResetter` runs all registered reset callbacks in one `reset()` call after each request.

Services holding request state register a `'reset' => function (): void { ... }` callback in their DI definition (`yiisoft/session` and `yiisoft/router` do this automatically). See [Framework integration](/docs/frameworks/) and [Worker mode](/docs/worker).

## Prerequisites

Install [Rapira](/docs/intro/installation). These examples use the [`yiisoft/app`](https://github.com/yiisoft/app) template with `worker.php` in the project root next to `composer.json`. Serving HTTP requires no host `php` binary. Run PHP scripts and console commands with `rapira php`, available in Rapira v0.12.0 and later. Run Composer with the standard Docker image or a host `php` binary. See [Running PHP CLI commands](/docs/cli/#php-cli).

## Resident worker

Use this design by default. Save `worker.php` in the project root:

```php
<?php

declare(strict_types=1);

use App\Environment;
use Yiisoft\Di\StateResetter;
use Yiisoft\Yii\Runner\Http\HttpApplicationRunner;

require_once __DIR__ . '/src/bootstrap.php';

$runner = new HttpApplicationRunner(
    rootPath: __DIR__,
    debug: Environment::appDebug(),
    checkEvents: Environment::appDebug(),
    environment: Environment::appEnv(),
);
$container = $runner->getContainer();

$handler = static function () use ($runner, $container): void {
    try {
        $runner->run();
    } finally {
        // Runs even if run() throws, resetting stateful services before the next request.
        $container->get(StateResetter::class)->reset();
    }
};

while (\Rapira\handle_request($handler)) {
    gc_collect_cycles();
}
```

How the script works:

- **`src/bootstrap.php`** loads the Composer autoloader, reads `.env` when present, and calls `Environment::prepare()`.
- **One runner per app instance** reuses the `rootPath`, `debug`, `checkEvents`, and `environment` arguments from `public/index.php` without rebuilding the container on every request.
- **`run()` and `reset()`** handle each request and run all registered `StateResetter` callbacks afterward.

## Per-request runner

If initialization order or request setup prevents a complete `StateResetter` callback, create `HttpApplicationRunner` inside the handler so container objects live for one request:

```php
<?php

declare(strict_types=1);

use App\Environment;
use Yiisoft\Yii\Runner\Http\HttpApplicationRunner;

require_once __DIR__ . '/src/bootstrap.php';

$handler = static function (): void {
    $runner = new HttpApplicationRunner(
        rootPath: __DIR__,
        debug: Environment::appDebug(),
        checkEvents: Environment::appDebug(),
        environment: Environment::appEnv(),
    );
    $runner->run();
};

while (\Rapira\handle_request($handler)) {
    gc_collect_cycles();
}
```

Static properties, globals, and bootstrap state still persist across requests and must be reset in application code. Rebuilding containers each request adds overhead and causes cyclic memory growth until PHP collects old object graphs, so set `http.pool.max_requests` to recycle apps periodically. See [Memory and recycling](/docs/frameworks/#memory-and-recycling).

Unlike [Classic mode](/docs/classic), the autoloader, bootstrap, and request loop remain resident.

## Starting Rapira

Create `rapira.toml` next to `worker.php`:

```toml
[http]
listen = "127.0.0.1:8000"

[http.pool]
entrypoint = "worker.php"
mode = "worker"
```

```sh
rapira serve rapira.toml
```

For production, add worker count, recycling, watchdog timeout, and JSON logging:

```toml
[http]
listen = "127.0.0.1:8000"

[http.pool]
entrypoint = "/srv/app/worker.php"
mode = "worker"
workers = 8
max_requests = 500
request_terminate_timeout_secs = 30

[log]
level = "info"
format = "json"
```

See [Configuration](/docs/configuration) and [Running in production](/docs/deployment).

## Static files

Serve `public/` (`favicon.ico`, `robots.txt`, published assets) with the [static file middleware](/docs/static-files), a CDN, or a reverse proxy:

```toml
[http]
listen = "127.0.0.1:8000"
middleware = ["static"]

[http.static]
root = "public"
```

The default `forbid` list blocks `public/index.php`.

## Routing, sessions, and errors

- **Routing works without `$_SERVER` overrides:** Rapira sets `SCRIPT_NAME` to `/worker.php` and FastRoute routes on `REQUEST_URI` without modifying `SCRIPT_NAME`, `REQUEST_URI`, or `DOCUMENT_ROOT`.
- **Generated URLs omit `worker.php`:** `UrlGeneratorInterface::generate()` returns normal application paths.
- **Sessions isolate each client:** Both worker designs keep session state separated across clients.
- **CSRF tokens work unchanged:** `CsrfTokenMiddleware` stores the token in the session. If Worker mode rejects a POST, verify that the form sends the CSRF token instead of editing `worker.php`.
- **Request data maps into `ServerRequest`:** `$_POST`, `php://input` JSON bodies, and uploaded temporary files populate the PSR-7 `ServerRequest`.
- **Action exceptions keep the worker running:** `ErrorCatcher` formats the `500` response and logs the exception. See [Worker mode](/docs/worker) for fatal errors that recycle an app.

## Classic mode alternative

To run Yii3 without `worker.php`, point `[http.pool]` at `public/index.php` with `mode = "classic"`. Keep `public/index.php` for Classic mode and the PHP built-in server. See [Classic mode](/docs/classic).

<section class="faq-section">
<details class="faq-item">
<summary>Which template parts does <code>worker.php</code> omit?</summary>
<div class="faq-answer">

The template passes `temporaryErrorHandler` (a `StreamTarget` logger) and loads `c3.php` when `APP_C3` is enabled. Without `temporaryErrorHandler`, `HttpApplicationRunner::createTemporaryErrorHandler()` uses a `NullLogger` and does not log configuration or container creation errors. Pass the template handler if you need those startup logs.

</div>
</details>
<details class="faq-item">
<summary>Does a persistent runner read the current request?</summary>
<div class="faq-answer">

Yes. `run()` does not cache a request from startup. Each call resolves `RequestFactory` to build a fresh PSR-7 `ServerRequest` from superglobals and `php://input`, registers the error handler, calls `runBootstrap()`, and runs `checkEvents()` when enabled. See [Worker mode](/docs/worker).

</div>
</details>
<details class="faq-item">
<summary>Must I change the <code>cli-server</code> check in <code>public/index.php</code>?</summary>
<div class="faq-answer">

No. `worker.php` does not run `public/index.php`. In Classic mode, Rapira never enters the `cli-server` branch. `PHP_SAPI` is `fastcgi` on PHP 8.4 and `rapira` on PHP 8.5 and 8.6. See [Installation](/docs/intro/installation).

</div>
</details>
</section>
