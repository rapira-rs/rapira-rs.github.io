---
title: Yii3
description: 在 Worker 模式下使用常驻 HttpApplicationRunner 与 StateResetter，或使用每请求 runner 运行 Yii3。
---

Yii3 通过两项公开 API 支持常驻 worker（与官方 [`yiisoft/yii-runner-roadrunner`](https://github.com/yiisoft/yii-runner-roadrunner) 设计一致）：

- `ApplicationRunner::getContainer()` 暴露 DI 容器，无需子类化或访问私有状态。
- `Yiisoft\Di\StateResetter` 在每次请求后通过一次 `reset()` 调用运行所有已注册的重置回调。

持有请求状态的服务在其 DI 定义中注册 `'reset' => function (): void { ... }` 回调（`yiisoft/session` 和 `yiisoft/router` 会自动执行此操作）。请参阅[框架集成](/zh/docs/frameworks/)和 [Worker 模式](/zh/docs/worker)。

## 前置条件

安装 [Rapira](/zh/docs/intro/installation)。以下示例使用 [`yiisoft/app`](https://github.com/yiisoft/app) 模板，并将 `worker.php` 放在项目根目录 `composer.json` 旁。提供 HTTP 服务无需主机 `php` 二进制文件。请使用 `rapira php` 运行 PHP 脚本和控制台命令（在 Rapira v0.12.0 及更高版本中可用）。请使用标准 Docker 镜像或主机 `php` 二进制文件运行 Composer。请参阅[运行 PHP CLI 命令](/zh/docs/cli/#php-cli)。

## 常驻 worker

默认推荐使用此设计。将 `worker.php` 保存在项目根目录：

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
        // 即使 run() 抛出异常也会运行，在下一个请求前重置有状态服务。
        $container->get(StateResetter::class)->reset();
    }
};

while (\Rapira\handle_request($handler)) {
    gc_collect_cycles();
}
```

脚本的工作方式：

- **`src/bootstrap.php`** 加载 Composer 自动加载器，在存在 `.env` 时读取它，并调用 `Environment::prepare()`。
- **每个应用实例一个 runner** 复用 `public/index.php` 中的 `rootPath`、`debug`、`checkEvents` 和 `environment` 参数，无需每次请求重建容器。
- **`run()` 与 `reset()`** 处理每个请求，并在之后运行所有已注册的 `StateResetter` 回调。

## 每请求 runner

如果初始化顺序或请求设置导致无法完整编写 `StateResetter` 回调，请在处理器内部创建 `HttpApplicationRunner`，使容器对象仅在单次请求中存活：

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

静态属性、全局变量和引导状态仍会在请求之间保留，必须在应用代码中重置。每次请求重建容器会增加开销，并导致循环内存增长直到 PHP 回收旧对象图，因此请设置 `http.pool.max_requests` 定期回收应用。请参阅[内存与回收](/zh/docs/frameworks/#memory-and-recycling)。

与 [Classic 模式](/zh/docs/classic)不同，自动加载器、引导文件和请求循环保持常驻。

## 启动 Rapira

在 `worker.php` 旁创建 `rapira.toml`：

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

生产环境请添加 worker 数量、回收、看门狗超时和 JSON 日志：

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

请参阅[配置](/zh/docs/configuration)和[生产环境部署](/zh/docs/deployment)。

## 静态文件

使用[静态文件中间件](/zh/docs/static-files)、CDN 或反向代理从 `public/` 提供文件（`favicon.ico`、`robots.txt`、已发布资源）：

```toml
[http]
listen = "127.0.0.1:8000"
middleware = ["static"]

[http.static]
root = "public"
```

默认的 `forbid` 列表会屏蔽 `public/index.php`。

## 路由、Session 与错误

- **路由无需覆写 `$_SERVER`：**Rapira 将 `SCRIPT_NAME` 设为 `/worker.php`，FastRoute 直接基于 `REQUEST_URI` 路由，无需修改 `SCRIPT_NAME`、`REQUEST_URI` 或 `DOCUMENT_ROOT`。
- **生成的 URL 不含 `worker.php`：**`UrlGeneratorInterface::generate()` 返回常规应用路径。
- **Session 隔离各客户端：**两种 worker 设计都能在客户端之间隔离 session 状态。
- **CSRF 令牌无需修改即可工作：**`CsrfTokenMiddleware` 将令牌存储在 session 中。如果 Worker 模式拒绝 POST 请求，请检查表单是否发送了 CSRF 令牌，而不要修改 `worker.php`。
- **请求数据映射到 `ServerRequest`：**`$_POST`、`php://input` JSON 请求体和上传临时文件会填充到 PSR-7 `ServerRequest`。
- **Action 异常保持 worker 运行：**`ErrorCatcher` 格式化 `500` 响应并记录异常。会回收应用的致命错误请参阅 [Worker 模式](/zh/docs/worker)。

## Classic 模式替代方案

如需在不使用 `worker.php` 的情况下运行 Yii3，请将 `[http.pool]` 指向 `public/index.php` 并设置 `mode = "classic"`。保留 `public/index.php` 用于 Classic 模式和 PHP 内置服务器。请参阅 [Classic 模式](/zh/docs/classic)。

<section class="faq-section">
<details class="faq-item">
<summary><code>worker.php</code> 省略了模板的哪些部分？</summary>
<div class="faq-answer">

模板传入了 `temporaryErrorHandler`（一个 `StreamTarget` 日志器），并在启用 `APP_C3` 时加载 `c3.php`。如果未传入 `temporaryErrorHandler`，`HttpApplicationRunner::createTemporaryErrorHandler()` 会使用 `NullLogger`，不会记录配置或容器创建期间的错误。如果需要这些启动日志，请传入模板处理器。

</div>
</details>
<details class="faq-item">
<summary>常驻 runner 会读取当前请求吗？</summary>
<div class="faq-answer">

会。`run()` 不会缓存启动时的请求。每次调用都会解析 `RequestFactory` 以从超全局变量和 `php://input` 构造全新的 PSR-7 `ServerRequest`、注册错误处理器、调用 `runBootstrap()` 并在启用时运行 `checkEvents()`。请参阅 [Worker 模式](/zh/docs/worker)。

</div>
</details>
<details class="faq-item">
<summary>是否必须修改 <code>public/index.php</code> 中的 <code>cli-server</code> 检查？</summary>
<div class="faq-answer">

不需要。`worker.php` 不运行 `public/index.php`。在 Classic 模式下，Rapira 绝不会进入 `cli-server` 分支，因为 `PHP_SAPI` 在 PHP 8.4 上是 `fastcgi`，在 PHP 8.5 和 PHP 8.6 上是 `rapira`。请参阅[安装](/zh/docs/intro/installation)。

</div>
</details>
</section>
