---
title: Symfony
description: 在 Worker 模式下运行 Symfony，包括 worker 脚本、请求间服务重置以及容器中的 .env 值。
---

Symfony 无需修改应用代码即可在 Worker 模式下运行。使用 `worker.php` 脚本替代 `public/index.php`，在每个 worker 线程中引导内核一次，并为每个请求调用 `handle()`。

## Worker 模式下的行为

worker 脚本在循环外引导内核一次。自动加载器、容器、路由器、事件分发器和连接会一直保留在内存中直到 worker 重启。请参阅 [Worker 模式](/zh/docs/worker)和[执行模式](/zh/docs/execution-modes)。

对于每个请求，处理函数从超全局变量构造 `Request`，依次调用 `handle()`、`send()` 和 `terminate()`，并调用 `services_resetter` 重置有状态服务。原生 PHP session 在请求之间隔离各个客户端。每个 worker 线程运行一个内核，线程之间不共享 PHP 对象。请参阅[进程模型](/zh/docs/process-model)。

## 前置条件

安装 [Rapira](/zh/docs/intro/installation)，并将 `worker.php` 放在 `composer.json` 旁。提供 HTTP 服务无需主机 `php` 二进制文件。请使用 `rapira php bin/console` 运行 `bin/console`（在 Rapira v0.12.0 及更高版本中可用）。请使用标准 Docker 镜像或主机 `php` 二进制文件运行 Composer。请参阅[运行 PHP CLI 命令](/zh/docs/cli/#php-cli)。

Symfony 需要原生 `ctype` 和 `iconv` 扩展（所有 Rapira 发布版本均已包含）。请在主机 PHP CLI 上以及[从源码构建](/zh/docs/intro/build-from-source)时启用这两个扩展。

worker 使用 `symfony/dotenv` 读取 `.env`，而不使用 `symfony/runtime`。请为 `bin/console` 和 `public/index.php` 保留 `symfony/runtime`；如果部署环境已提供全部环境变量，也可移除 Dotenv 调用。

## worker 脚本

在项目根目录保存 `worker.php`（同时适用于 Symfony 7 和 Symfony 8）：

```php
<?php

declare(strict_types=1);

use App\Kernel;
use Symfony\Component\Dotenv\Dotenv;
use Symfony\Component\HttpFoundation\Request;

require __DIR__ . '/vendor/autoload.php';

// public/index.php 将此步骤委托给 symfony/runtime；worker 仅在启动时运行一次。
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
        // 即使 send() 或 terminate() 抛出异常，也重置所有标记了 kernel.reset 的服务。
        if ($container->has('services_resetter')) {
            $container->get('services_resetter')->reset();
        }
    }
};

while (\Rapira\handle_request($handler)) {
    gc_collect_cycles();
}
```

该 worker 的关键部分：

- **`(new Dotenv())->bootEnv(...)`：**在引导内核前加载一次 `.env`。Rapira 在请求之间保留 `$_ENV` 的值。
- **每个应用实例一个内核：**`new Kernel(...)`、`boot()` 和 `getContainer()` 在循环前运行一次，并读取 `$_SERVER['APP_ENV']`。
- **`$container->has('services_resetter')`：**使用公开的服务 ID 而不是特定版本的类名。即使缺少该服务，同一份脚本在 Symfony 7 和 8 上都能无误运行。
- **请求循环：**`\Rapira\handle_request()` 对每个请求执行 `$handler`，并在停止或重启时返回 `false`。请参阅 [Worker 模式](/zh/docs/worker)。

排查内存泄漏时，可以测试 `$container->reset()`（清除已实例化服务）或 `$kernel->reboot(null)`（重建容器；随后需通过 `$kernel->getContainer()` 重新获取容器）。生产环境切勿在每次请求时调用两者。

## `$_ENV` 与进程环境

即使设置了 `variables_order = "GPCS"` 和 `auto_globals_jit = On`，Rapira 也会保留 `$_ENV` 直到 worker 重启。

由于 `GPCS` 包含 `S`，`$_SERVER` 在第一个请求前包含启动与线程池环境变量。Dotenv 不会覆盖 `$_SERVER` 或 `$_ENV` 中已存在的变量，因此环境变量始终优先于 `.env`。

仅当应用代码使用 `getenv()` 读取 Dotenv 值时才调用 `usePutenv()`：

```php
(new Dotenv())->usePutenv()->bootEnv(__DIR__ . '/.env');
```

`usePutenv()` 会写入 Rapira 的线程本地 `putenv()` 层而不会修改操作系统进程环境，因此它在 ZTS worker 线程间是安全的。Symfony `%env(...)%` 无需此调用即可读取 `$_ENV`。Symfony Process 只会将 `$_SERVER` 或 `$_ENV` 中存在的键转发给子进程；如果子进程需要 `PATH` 或 `HOME` 等键，请将其添加到 `[http.pool.env]`，或在 `variables_order` 中加上 `E`。

生产环境中请在 [`[http.pool.env]`](/zh/docs/configuration#http-pool-env)、systemd 或容器运行时中设置变量，而不是依赖 `.env`。

## 启动 Rapira

在 `worker.php` 旁创建 `rapira.toml`：

```toml
[http]
listen = "127.0.0.1:8000"

[http.pool]
entrypoint = "worker.php"
mode = "worker"
```

启动服务器：

```sh
rapira serve rapira.toml
```

使用 `curl -i http://127.0.0.1:8000/`（Windows 上使用 `curl.exe`）验证，然后按 `Ctrl-C` 停止 Rapira。

由于 `$_SERVER['SCRIPT_NAME']` 为 `/worker.php` 且不匹配 URI 前缀，Symfony 会将基础 URL 设为 `""`。路由和 `generateUrl()` 无需 `/worker.php` 或覆盖 `$_SERVER` 即可正常工作。

## 生产环境

在启动 Rapira 前安装生产依赖并预热缓存：

```sh
composer install --no-dev --optimize-autoloader
APP_ENV=prod rapira php bin/console cache:warmup
```

将 `DEFAULT_URI` 设为你的应用源站（Symfony 默认将 `router.default_uri` 设为 `http://localhost` 用于控制台和邮件 URL）。

使用生产环境 `rapira.toml`：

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

`max_requests` 通过回收每个应用实例来限制内存泄漏，而 `request_terminate_timeout_secs` 为每个请求设置墙钟看门狗。请参阅[配置](/zh/docs/configuration)和[进程模型](/zh/docs/process-model)。

部署后发送 `SIGUSR2` 重载应用并重置 OPcache。有关 `opcache.file_cache`、`opcache.restrict_api` 和 `opcache.preload` 的重启规则，请参阅[零停机部署](/zh/docs/deployment#zero-downtime-deploys)。

在只读的 [Distroless 容器](/zh/docs/intro/installation#distroless)中，请在 builder 阶段预热 `var/cache/prod`，并在运行时以可写方式挂载 `/tmp`。由于 Symfony 默认将 `FilesystemAdapter` 缓存池写入缓存目录，请在 `cache:warmup` 前以及运行时设置 `APP_SHARE_DIR=var/share`，然后将 `/app/var/share` 挂载为可写（`--tmpfs /app/var/share:rw,mode=1777`）；或者配置外部缓存后端以保持 `/app/var/cache/prod` 只读。

## 请求之间的状态重置

`services_resetter` 会对每个标记为 `kernel.reset` 的服务（如缓冲日志处理器和调试收集器）调用 `reset()`。它不会重置静态属性、全局变量、库注册表或 `ini_set()` 更改；请在应用代码中重置这些状态。请参阅[框架集成](/zh/docs/frameworks/)。

如果进程内存随时间增长，说明应用代码或某个 bundle 保留了请求状态。请使用[存活对象检查](/zh/docs/worker#object-inspection)和 `max_requests` 来定位并限制泄漏。

## 响应后的任务

在 `$response->send()` 和 `$kernel->terminate()` 之间调用 [`rapira_finish_request()`](/zh/docs/http#finishing-the-response-early)，可在响应后监听器运行前先行发送响应。worker 在 `terminate()` 返回前仍保持占用。

## 开发

在 Worker 模式下，修改 PHP 代码后请重启 Rapira。如需在开发期间自动加载代码变更，请在 `[http.pool]` 下设置 `entrypoint = "public/index.php"` 和 `mode = "classic"`。Classic 模式为每个请求运行全新应用，因此保存的修改立即生效。

## 错误与日志

Symfony 会处理未捕获的异常并返回自己的 `500` 页面（`dev` 显示详情，`prod` 显示通用错误页）。`finally` 块会重置服务，worker 继续处理后续请求。Rapira 会将未处理的 PHP 错误记录到 stderr；请参阅[日志](/zh/docs/logging)。
