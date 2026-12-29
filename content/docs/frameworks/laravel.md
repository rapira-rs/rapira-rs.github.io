---
title: Laravel
description: Running Laravel in Classic, Worker, and Dispatcher modes with the rapira/laravel bridge on top of Laravel Octane.
---

The [`rapira/laravel`](https://github.com/rapira-rs/laravel) package integrates Laravel with Rapira. One entry script serves all three [execution modes](/docs/execution-modes) selected by `http.pool.mode` without changing application code.

In Worker and Dispatcher modes, the application boots once and stays in memory while the [Laravel Octane](https://laravel.com/docs/octane) worker resets request state between requests. Octane is installed as a dependency; do not run `octane:start` because Rapira replaces the Octane server.

## Requirements

- PHP 8.4 or newer.
- Laravel 11, 12, or 13.
- Rapira 0.9 or newer. See [Installation](/docs/intro/installation).

Serving HTTP requires no host `php` binary. Run `artisan` with `rapira php artisan`, available in Rapira v0.12.0 and later. Run Composer with the standard Docker image or a host `php` binary. See [Running PHP CLI commands](/docs/cli/#php-cli).

A fresh `laravel/laravel` app requires `pdo_sqlite` (included in all Rapira releases). If you [build from source](/docs/intro/build-from-source), enable the extensions your drivers require.

## Installation

Install the bridge and publish `worker.php` and `rapira.toml`:

```sh
composer require rapira/laravel
php artisan vendor:publish --tag=rapira
```

`worker.php` serves all three modes:

```php
<?php

declare(strict_types=1);

use Rapira\Laravel\Runner;

require __DIR__ . '/vendor/autoload.php';

(new Runner(__DIR__))->run();
```

Pass the application root (the directory containing `bootstrap/app.php`) to `Runner`. The starter `rapira.toml` configures Dispatcher mode:

```toml
[http]
listen = "127.0.0.1:8000"
middleware = ["static"]

[http.static]
root = "public"

[http.pool]
entrypoint = "worker.php"
# "dispatcher", "worker", or "classic": the same worker.php serves all three.
mode = "dispatcher"
```

Start the server:

```sh
rapira serve rapira.toml
```

The server listens on `http://127.0.0.1:8000/`. Press `Ctrl-C` to stop it. Relative `entrypoint` paths resolve against the directory containing `rapira.toml`; see [Configuration](/docs/configuration).

## Execution modes

Change `http.pool.mode` without editing `worker.php`:

| Mode | Application lifetime | Request source |
| --- | --- | --- |
| `classic` | One request | Superglobals filled by Rapira |
| `worker` | App cycle on a worker thread | Superglobals filled by Rapira |
| `dispatcher` | App cycle on a worker thread | `Rapira\Http\Exchange` objects |

- **Classic mode** mirrors `public/index.php` (loads `bootstrap/app.php`, handles the request, sends the response, calls `terminate()`, honors `storage/framework/maintenance.php`) and discards state after each request. See [Classic mode](/docs/classic).
- **Worker mode** keeps one app instance per worker thread, captures superglobals with `Request::capture()`, and writes responses through `header()` and output buffers. See [Worker mode](/docs/worker).
- **Dispatcher mode** (default) receives `Rapira\Http\Exchange` objects from the HTTP [dispatcher](/docs/dispatcher), builds an `Illuminate\Http\Request`, and writes directly to the exchange.

The Laravel bridge handles one request at a time on each worker thread, and Octane resets application state after each request.

### Superglobals in Dispatcher mode

In Dispatcher mode, neither Rapira nor the bridge fills `$_GET`, `$_POST`, `$_COOKIE`, `$_FILES`, or per-request `$_SERVER` keys. Standard Laravel `Request`, `Response`, session, and cookie APIs work without superglobals.

Switch to Worker mode if your application or a package reads superglobals directly, sends headers via `header()`/`setcookie()`, or calls native `session_start()`.

The bridge sets `SCRIPT_NAME` to `/index.php` and `DOCUMENT_ROOT` to `public/`. It maps headers to `HTTP_*` keys on `Request` as if `public/index.php` handled the request.

## State between requests

In Worker and Dispatcher modes, Octane boots the application once per app instance and clones it into a per-request sandbox. Octane then runs `warm` and `flush` listeners to reset request state. Publish `config/octane.php` to customize listeners:

```sh
php artisan vendor:publish --tag=octane-config
```

Server-specific keys in `config/octane.php` do not apply; configure Rapira in `rapira.toml`.

Octane does not reset static properties, globals, or singletons holding request or container references. See [Dependency injection and Octane](https://laravel.com/docs/octane#dependency-injection-and-octane) and [Framework integration](/docs/frameworks/). `Octane::concurrently()` runs sequentially on Rapira, and Octane's Swoole cache store and `Octane::table()` are unavailable.

## Routing and URLs

Rapira routes every non-static request to `worker.php`. Generated URLs are absolute and never include `worker.php` or `index.php`.

The starter `rapira.toml` serves `public/` via the [static file middleware](/docs/static-files); a CDN or reverse proxy can serve assets instead. Laravel's `/up` route returns `200`, or use Rapira's `/livez` and `/readyz` probes (see [Metrics and health checks](/docs/observability)).

With [`[http.tls]`](/docs/configuration#http-tls), Rapira sets `$_SERVER['HTTPS']` and `$_SERVER['REQUEST_SCHEME']` in Classic and Worker modes. In Dispatcher mode, Rapira sets `https` on `Request::$uri` and populates `Request::$tls` without filling per-request `$_SERVER` keys. When a [TLS proxy](/docs/deployment) terminates TLS instead, Laravel sees `http` until you configure Laravel [trusted proxies](https://laravel.com/docs/requests#configuring-trusted-proxies).

## Sessions, CSRF, and forms

Laravel sessions and CSRF tokens work through the configured session driver with no extra Rapira settings. Form data with nested fields and file uploads work in all three modes. In Dispatcher mode, the bridge parses form bodies for `POST`, `PUT`, `PATCH`, and `DELETE`.

`http.max_body_size_mb` limits total request bodies before PHP runs (default `8` MiB; larger bodies receive `413`). In Dispatcher mode, also adjust [`[http.uploads]`](/docs/configuration#the-http-uploads-table) limits such as `max_file_size_mb` (default `2` MiB). In Classic and Worker modes, increase `post_max_size` and `upload_max_filesize` in `php.ini`. See [Request bodies](/docs/http#request-bodies).

## Responses

The bridge supports buffered responses, streamed responses (`response()->stream()`), and file responses (`response()->download()` / `response()->file()`, sent via `Exchange::sendFile()` in Dispatcher mode with PHP fallback). Call `ob_flush()` and `flush()` inside a streamed callback to send chunks incrementally in all three modes. Controller `echo` output prints before buffered and streamed response bodies.

In Classic and Worker modes, the bridge calls [`rapira_finish_request()`](/docs/http#finishing-the-response-early) after sending the response. Terminable middleware and Octane cleanup then run after the client receives the body.

## Errors

Route exceptions return Laravel's `500` response and keep the worker running. If an exception escapes the HTTP kernel (such as from a streamed callback), Octane reports it and returns plain-text `500`. Details appear only when `app.debug` is `true`. Octane then exits the worker loop so Rapira restarts the app cleanly on the same thread.

## Production

Warm Laravel caches before starting Rapira:

```sh
rapira php artisan config:cache
rapira php artisan route:cache
```

Configure worker count and recycling in `rapira.toml`:

```toml
[http.pool]
entrypoint = "worker.php"
mode = "dispatcher"
workers = 4
max_requests = 500
```

`max_requests` recycles each app instance after a randomized count (up to `1.5 × max_requests`) to bound memory growth. See [Process model](/docs/process-model).

After a deployment, send `SIGUSR2` to reload the apps and reset OPcache. See [Zero-downtime deploys](/docs/deployment#zero-downtime-deploys) for `opcache.file_cache`, `opcache.restrict_api`, and `opcache.preload` restart rules.

In a read-only [Distroless container](/docs/intro/installation#distroless), set `LOG_CHANNEL=stderr` before running `rapira php artisan config:cache`. Also run `rapira php artisan view:cache`. Use external session, cache, and queue drivers (or a writable external database) instead of SQLite. Mount `/tmp` writable at runtime.

Laravel's `/up` health check compiles an uncached vendor Blade view with `tempnam()`, which requires a writable `/app/storage/framework/views` mount. Because an empty `tmpfs` hides build-time compiled views, use Rapira's `/livez` and `/readyz` probes or a non-Blade health route to keep views read-only. If you use file-backed session or cache drivers, mount `/app/storage` writable.

## Development

In Worker and Dispatcher modes, restart Rapira after PHP code changes. For automatic reload during development, set `mode = "classic"` under `[http.pool]` while keeping `entrypoint = "worker.php"`.

<section class="faq-section">
<details class="faq-item">
<summary>Can I run Laravel in Classic mode without the bridge?</summary>
<div class="faq-answer">

Yes. Set `entrypoint = "public/index.php"` and `mode = "classic"` under `[http.pool]` to run Laravel's standard entry script without `rapira/laravel`. Worker and Dispatcher modes require the bridge.

</div>
</details>
</section>
