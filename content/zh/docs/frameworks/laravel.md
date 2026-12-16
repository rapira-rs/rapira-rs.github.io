---
title: Laravel
description: 使用基于 Laravel Octane 的 rapira/laravel 桥接包，在 Classic、Worker 和 Dispatcher 模式下运行 Laravel。
---

[`rapira/laravel`](https://github.com/rapira-rs/laravel) 扩展包将 Laravel 集成到 Rapira。单个入口脚本即可根据 `http.pool.mode` 选择服务全部三种[执行模式](/zh/docs/execution-modes)，无需修改应用代码。

在 Worker 和 Dispatcher 模式下，应用只启动一次并保留在内存中，而 [Laravel Octane](https://laravel.com/docs/octane) worker 会在请求之间重置请求状态。Octane 作为依赖项安装；请勿运行 `octane:start`，因为 Rapira 取代了 Octane 服务器。

## 环境要求

- PHP 8.4 或更高版本。
- Laravel 11、12 或 13。
- Rapira 0.9 或更高版本。请参阅[安装](/zh/docs/intro/installation)。

提供 HTTP 服务无需主机 `php` 二进制文件。请使用 `rapira php artisan` 运行 `artisan`（在 Rapira v0.12.0 及更高版本中可用）。请使用标准 Docker 镜像或主机 `php` 二进制文件运行 Composer。请参阅[运行 PHP CLI 命令](/zh/docs/cli/#php-cli)。

全新的 `laravel/laravel` 应用需要 `pdo_sqlite`（所有 Rapira 发布均已包含）。如果[从源码构建](/zh/docs/intro/build-from-source)，请启用驱动所需的扩展。

## 安装

安装桥接包并发布 `worker.php` 和 `rapira.toml`：

```sh
composer require rapira/laravel
php artisan vendor:publish --tag=rapira
```

`worker.php` 服务所有三种模式：

```php
<?php

declare(strict_types=1);

use Rapira\Laravel\Runner;

require __DIR__ . '/vendor/autoload.php';

(new Runner(__DIR__))->run();
```

向 `Runner` 传入应用根目录（包含 `bootstrap/app.php` 的目录）。初始 `rapira.toml` 配置了 Dispatcher 模式：

```toml
[http]
listen = "127.0.0.1:8000"
middleware = ["static"]

[http.static]
root = "public"

[http.pool]
entrypoint = "worker.php"
# "dispatcher"、"worker" 或 "classic"：同一个 worker.php 支持全部三种模式。
mode = "dispatcher"
```

启动服务器：

```sh
rapira serve rapira.toml
```

服务器监听 `http://127.0.0.1:8000/`。按 `Ctrl-C` 停止它。相对 `entrypoint` 路径以包含 `rapira.toml` 的目录为基准解析；请参阅[配置](/zh/docs/configuration)。

## 执行模式

无需编辑 `worker.php` 即可更改 `http.pool.mode`：

| 模式 | 应用生命周期 | 请求来源 |
| --- | --- | --- |
| `classic` | 单次请求 | 由 Rapira 填充的超全局变量 |
| `worker` | worker 线程上的应用周期 | 由 Rapira 填充的超全局变量 |
| `dispatcher` | worker 线程上的应用周期 | `Rapira\Http\Exchange` 对象 |

- **Classic 模式**复刻 `public/index.php`（加载 `bootstrap/app.php`、处理请求、发送响应、调用 `terminate()`、遵循 `storage/framework/maintenance.php`）并在每次请求后丢弃状态。请参阅 [Classic 模式](/zh/docs/classic)。
- **Worker 模式**在每个 worker 线程上保留一个应用实例，通过 `Request::capture()` 捕获超全局变量，并通过 `header()` 和输出缓冲区写入响应。请参阅 [Worker 模式](/zh/docs/worker)。
- **Dispatcher 模式**（默认）从 HTTP [dispatcher](/zh/docs/dispatcher) 接收 `Rapira\Http\Exchange` 对象，构造 `Illuminate\Http\Request`，并直接写入 exchange。

Laravel 桥接包在每个 worker 线程上一次处理一个请求，Octane 在每次请求后重置应用状态。

### Dispatcher 模式下的超全局变量

在 Dispatcher 模式下，Rapira 和桥接包均不会填充 `$_GET`、`$_POST`、`$_COOKIE`、`$_FILES` 或每次请求的 `$_SERVER` 键。标准的 Laravel `Request`、`Response`、session 和 cookie API 无需超全局变量即可工作。

如果你的应用或某个扩展包直接读取超全局变量、通过 `header()`/`setcookie()` 发送响应头或调用原生 `session_start()`，请切换到 Worker 模式。

桥接包会将 `SCRIPT_NAME` 设为 `/index.php` 并将 `DOCUMENT_ROOT` 设为 `public/`，并按与 `public/index.php` 处理请求时相同的方式将请求头映射为 `Request` 上的 `HTTP_*` 键。

## 请求之间的状态

在 Worker 和 Dispatcher 模式下，Octane 为每个应用实例引导应用一次并将其克隆到单次请求沙箱中，随后运行 `warm` 和 `flush` 监听器以重置请求状态。发布 `config/octane.php` 可自定义监听器：

```sh
php artisan vendor:publish --tag=octane-config
```

`config/octane.php` 中与服务器相关的键不适用；请在 `rapira.toml` 中配置 Rapira。

Octane 不会重置静态属性、全局变量或持有请求/容器引用的单例。请参阅 [Dependency injection and Octane](https://laravel.com/docs/octane#dependency-injection-and-octane) 和[框架集成](/zh/docs/frameworks/)。`Octane::concurrently()` 在 Rapira 上按顺序执行，且 Octane 的 Swoole 缓存存储与 `Octane::table()` 不可用。

## 路由与 URL

Rapira 将每个非静态请求路由到 `worker.php`。生成的 URL 为绝对 URL，且绝不包含 `worker.php` 或 `index.php`。

初始 `rapira.toml` 通过[静态文件中间件](/zh/docs/static-files)提供 `public/` 下的文件；也可改用 CDN 或反向代理。Laravel 的 `/up` 路由返回 `200`，或者使用 Rapira 的 `/livez` 和 `/readyz` 探针（请参阅[指标和健康检查](/zh/docs/observability)）。

由于 Rapira 仅接受明文 HTTP，即使存在 `X-Forwarded-Proto`，Laravel 看到的也是 `http`。请在 [TLS 代理](/zh/docs/deployment)后方配置 Laravel [可信代理](https://laravel.com/docs/requests#configuring-trusted-proxies)。

## Session、CSRF 与表单

Laravel session 和 CSRF 令牌通过已配置的 session 驱动正常工作，无需额外的 Rapira 设置。带嵌套字段的表单数据和文件上传在全部三种模式下均可使用。在 Dispatcher 模式下，桥接包会为 `POST`、`PUT`、`PATCH` 和 `DELETE` 解析表单请求体。

`http.max_body_size_mb` 在 PHP 运行前限制总请求体（默认 `8` MiB；更大的请求体返回 `413`）。在 Dispatcher 模式下，还应调整 [`[http.uploads]`](/zh/docs/configuration#the-http-uploads-table) 中的限制，例如 `max_file_size_mb`（默认 `2` MiB）。在 Classic 和 Worker 模式下，请增大 `php.ini` 中的 `post_max_size` 和 `upload_max_filesize`。请参阅[请求体](/zh/docs/http#request-bodies)。

## 响应

桥接包支持缓冲响应、流式响应（`response()->stream()`）和文件响应（`response()->download()` / `response()->file()`，在 Dispatcher 模式下通过 `Exchange::sendFile()` 发送并在需要时回退到 PHP）。使用 `ob_flush()`/`flush()` 进行增量分块流式传输需要 Dispatcher 模式；Classic 和 Worker 模式会缓冲完整响应，直到处理函数返回或调用 `rapira_finish_request()`。控制器中的 `echo` 输出会打印在缓冲和流式响应体之前。

在 Classic 和 Worker 模式下，桥接包会在发送响应后调用 [`rapira_finish_request()`](/zh/docs/http#finishing-the-response-early)。可终止中间件和 Octane 清理随后会在客户端收到响应体之后运行。

## 错误

路由异常会返回 Laravel 的 `500` 响应并保持 worker 继续运行。如果异常逸出了 HTTP 内核（例如来自流式回调），Octane 会报告该异常并返回纯文本 `500`（仅当 `app.debug` 为 `true` 时包含详情），随后退出 worker 循环以便 Rapira 在同一线程上干净地重启应用。

## 生产环境

在启动 Rapira 前预热 Laravel 缓存：

```sh
rapira php artisan config:cache
rapira php artisan route:cache
```

在 `rapira.toml` 中配置 worker 数量和回收策略：

```toml
[http.pool]
entrypoint = "worker.php"
mode = "dispatcher"
workers = 4
max_requests = 500
```

`max_requests` 在达到随机化次数（最高 `1.5 × max_requests`）后回收每个应用实例以限制内存增长。请参阅[进程模型](/zh/docs/process-model)。

部署后发送 `SIGUSR2` 重载应用并重置 OPcache。有关 `opcache.file_cache`、`opcache.restrict_api` 和 `opcache.preload` 的重启规则，请参阅[零停机部署](/zh/docs/deployment#zero-downtime-deploys)。

在只读的 [Distroless 容器](/zh/docs/intro/installation#distroless)中，请在运行 `rapira php artisan config:cache` 前设置 `LOG_CHANNEL=stderr`，并运行 `rapira php artisan view:cache`。请使用外部 session、cache 和 queue 驱动（或可写的外部数据库）代替 SQLite，并在运行时以可写方式挂载 `/tmp`。

Laravel 的 `/up` 健康检查会使用 `tempnam()` 编译未缓存的 vendor Blade 视图，这需要可写的 `/app/storage/framework/views` 挂载。由于空 `tmpfs` 会遮蔽构建期已编译的视图，请使用 Rapira 的 `/livez` 和 `/readyz` 探针或非 Blade 健康检查路由以保持视图目录只读。如果使用基于文件的 session 或 cache 驱动，请以可写方式挂载 `/app/storage`。

## 开发

在 Worker 和 Dispatcher 模式下，修改 PHP 代码后请重启 Rapira。如需在开发期间自动重载，请在 `[http.pool]` 下设置 `mode = "classic"` 同时保持 `entrypoint = "worker.php"`。

<section class="faq-section">
<details class="faq-item">
<summary>可以不使用桥接包以 Classic 模式运行 Laravel 吗？</summary>
<div class="faq-answer">

可以。在 `[http.pool]` 下设置 `entrypoint = "public/index.php"` 和 `mode = "classic"` 即可不使用 `rapira/laravel` 直接运行 Laravel 标准入口脚本。Worker 和 Dispatcher 模式需要桥接包。

</div>
</details>
</section>
