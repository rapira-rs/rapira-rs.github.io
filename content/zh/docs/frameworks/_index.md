---
title: 框架集成
description: "框架 worker 循环、请求状态、常驻状态、错误处理、静态文件与 OPcache。"
---

框架应用使用现有入口脚本即可在 Classic 模式下无修改运行。在 Worker 模式下，worker 会在请求之间将应用状态保留在内存中。以下规则适用于所有框架。

## Classic 模式与 Worker 模式

**Classic 模式**为每个 HTTP 请求在全新的 PHP 请求中运行现有的 `public/index.php`。请参阅 [Classic 模式](/zh/docs/classic)。下文仅静态文件、TLS 和 OPcache 部分适用于 Classic 模式。

**Worker 模式**初始化应用一次并在循环中调用 `\Rapira\handle_request()`，在请求之间保留应用状态。请参阅[执行模式](/zh/docs/execution-modes)和 [Worker 模式](/zh/docs/worker)。

同一个代码库可以在项目根目录同时保留 `public/index.php` 和 `worker.php`，并通过 `http.pool.mode` 和 `http.pool.entrypoint` 进行切换。

每个 worker 都在解析后的入口脚本目录中启动。`worker.php` 中的相对路径以项目根目录为基准解析，`public/index.php` 中的相对路径以 `public/` 为基准解析。在 Worker 和 Dispatcher 模式下，`chdir()` 在同一应用实例的后续请求中保持生效。在 Classic 模式下，每次请求会在执行 shutdown 回调前恢复保存的启动目录。

## Worker 循环

所有框架都遵循相同的 worker 循环：

```php
<?php
// worker.php
require __DIR__ . '/vendor/autoload.php';

$app = new App(); // 每个应用实例创建一次并复用。

$handler = static function () use ($app): void {
    header('Content-Type: text/plain');
    http_response_code(200);
    echo $app->handle($_SERVER['REQUEST_URI']);
};

while (\Rapira\handle_request($handler)) {
    gc_collect_cycles();
}
```

脚本的工作方式：

- **`require .../vendor/autoload.php`** 加载自动加载器一次，直到 worker 重启。
- **`$app = new App()`** 在循环前启动应用或框架内核。
- **`$handler = static function () use ($app): void`** 定义一个零参数处理函数，读取超全局变量并通过 `header()`、`http_response_code()` 和 `echo` 写入响应。请参阅 [HTTP](/zh/docs/http)。
- **`while (\Rapira\handle_request($handler))`** 等待每个请求、重新填充超全局变量、运行 `$handler` 并返回 `true`（停止或重启时返回 `false`）。只能从顶层脚本循环调用；在 Worker 模式之外调用会抛出 `Rapira\Exception\NotInWorkerModeError`。
- **`gc_collect_cycles()`** 在请求之间回收循环引用（不会修复泄漏；请参阅[内存与回收](#memory-and-recycling)）。

在处理函数内部，`SCRIPT_NAME` 为 `/worker.php`，`DOCUMENT_ROOT` 为脚本目录，`REQUEST_URI` 为客户端路径。基于 `REQUEST_URI` 路由的框架会生成不含 `/worker.php` 的 URL；集成前请检查你的框架是否读取 `SCRIPT_NAME`。

在第一个请求之前，`$_SERVER` 包含启动与线程池环境，`SCRIPT_NAME` 为脚本的绝对路径，且 `DOCUMENT_ROOT` 为空。请求期间，`$_SERVER` 包含 [`[http.pool.env]`](/zh/docs/configuration#http-pool-env) 条目和请求变量，不包含操作系统进程环境（请求变量会覆盖同名线程池条目）。请在循环前读取进程环境变量或在处理器中调用 `getenv()`，不要在循环前根据 `$_SERVER` 计算 URL 前缀。请参阅[第一个请求之前的 `$_SERVER`](/zh/docs/execution-modes#server-before-the-first-request)。

## 单次请求状态与常驻状态

Rapira 为每个请求重建左列内容；右列内容在请求之间保留在内存中：

| 每个请求重建 | 在请求之间保留 |
| --- | --- |
| `$_GET`、`$_POST`、`$_SERVER`、`$_COOKIE`：使用请求数据和 [`[http.pool.env]`](/zh/docs/configuration#http-pool-env) 条目重新填充 | Composer 自动加载器与已加载的类 |
| `php://input`、`CONTENT_TYPE` 和 `CONTENT_LENGTH` | `static` 属性和变量 |
| `$_FILES` 与上传临时文件 | 循环前创建的对象（容器、内核、应用） |
| Session 数据（`session_start()`、cookie） | 打开的资源（数据库连接、缓存客户端、流） |
| 状态码、响应头、`setcookie()` 与输出缓冲区 | 常驻 ZTS PHP worker 线程 |
| 在处理函数**内部**注册的 shutdown 函数 | 循环前加载的 `$_ENV` 值 |
| 每次请求重置的 `max_execution_time` 计时器 | |

Rapira 为每个请求启动新的 `max_execution_time` 计时器，并在等待工作任务或响应流空间时暂停它。`http.pool.execution_clock` 默认为 `"wall"`；在 Linux 上可设为 `"cpu"` 以仅统计 worker 线程 CPU 时间。当多 worker 线程池无法使用每线程计时器时，Rapira 会设置 `max_execution_time=0` 和 `max_input_time=-1`，同时 `request_terminate_timeout_secs` 依然有效。

> [!WARNING]
> **常驻对象不会在每次请求后执行析构函数**
>
> PHP 仅在不再保留任何引用或 worker 周期结束时才调用 `__destruct()`。请在处理器内部重置单次请求状态，而不是依赖析构函数。

> [!WARNING]
> **请在处理器内部注册单次请求的 shutdown 函数**
>
> PHP 会在 worker 周期结束时执行一次在处理器外注册的 shutdown 函数，并在每次请求结束时执行该请求在处理器内部注册的 shutdown 函数。

> [!WARNING]
> **`$_ENV` 在请求之间保留**
>
> Rapira 不会为每个请求重建 `$_ENV`。请在循环前加载环境配置，切勿将请求数据存入 `$_ENV`。`putenv()` 会更新供 `getenv()` 读取的线程本地层而不修改操作系统进程环境；当子进程需要这些值时，请将 `getenv()` 传给 `proc_open()`。生产环境中请在 [`[http.pool.env]`](/zh/docs/configuration#http-pool-env)、systemd 或容器运行时中设置变量。

## 错误处理

- **处理器中的 `exit` 或 `die`** 会发送当前状态与输出、增加 `handled` 计数，并让 worker 继续运行。如果 `ob_start()` 回调在清理阶段或 `rapira_finish_request()` 期间调用 `exit()`，Rapira 会截断已开始的输出或抑制兜底输出并返回 `500`。Rapira 会增加 `errors` 计数，且在 `rapira_finish_request()` 内部调用时，Worker 模式会回收应用。
- **未捕获的异常或 `Error`** 在已注册时调用 `set_exception_handler()`；否则会保留已设置的非 `200` 状态码和响应头，或返回 `500`（当 `display_errors = 0` 时为空响应体）。如果输出已经开始，Rapira 会截断响应。它会增加 `errors` 计数并让 worker 继续运行。
- **PHP 致命错误** 会终止常驻脚本、在同一线程上重启应用，并增加 `recycles` 计数。请参阅[进程模型](/zh/docs/process-model)。

## 静态文件 {#static-files}

使用[静态文件中间件](/zh/docs/static-files)、反向代理或 CDN 从 `public/` 提供框架资源：

```toml
[http]
middleware = ["static"]

[http.static]
root = "public"
```

默认的 `forbid` 列表会屏蔽 `.php` 文件，且目录 URL 始终会交由入口脚本处理。请参阅[生产环境部署](/zh/docs/deployment)。

## TLS 与代理

Rapira 仅接受明文 HTTP，因此 `$_SERVER['HTTPS']` 始终为空且 `$_SERVER['REQUEST_SCHEME']` 始终为 `http`。请通过环回地址或 Unix 套接字在代理处终结 TLS，转发带连字符的请求头（`X-Forwarded-Proto`、`X-Forwarded-For`），并配置框架的可信代理。请参阅 [HTTP](/zh/docs/http) 和[生产环境部署](/zh/docs/deployment)。

## 内存与回收 {#memory-and-recycling}

在处理函数内部创建应用会为每个请求构造全新的对象图。循环引用可能延迟释放直到循环回收器运行，因此即使没有内存泄漏，峰值内存也可能高于单次请求内存。调用 `gc_collect_cycles()` 无法回收仍被后续初始化引用的对象图。

请将 `memory_limit` 设在实测峰值内存之上。配置 `http.pool.max_requests` 在 `max_requests + 1` 到 `1.5 × max_requests` 个请求后回收每个 worker 而不丢弃请求：

```toml
[http.pool]
max_requests = 100
```

即使框架内存保持稳定，也建议启用 `max_requests` 以约束意外的内存增长。请参阅[配置](/zh/docs/configuration)和[进程模型](/zh/docs/process-model)。

## OPcache 与代码变更

所有 worker 线程共享在主线程初始化的同一块 OPcache 内存区域。在 PHP 8.4 上，请在 `php.ini` 中通过 `zend_extension` 加载 `opcache.so`（PHP 8.5 和 PHP 8.6 将 OPcache 内置在 `libphp` 中；请参阅 [php.ini](/zh/docs/intro/installation#php-ini)）。

在启用 `opcache.validate_timestamps = 0` 的生产环境中，除非启用了 `opcache.file_cache` 或 `opcache.restrict_api`，否则发送 `SIGUSR2` 重载会清空 OPcache 并加载新代码。更改 `opcache.preload` 脚本需要完整重启。请参阅[零停机部署](/zh/docs/deployment#zero-downtime-deploys)。

开发期间，请重启 Rapira（先 `Ctrl-C`，再执行 `rapira serve rapira.toml`）以重新加载常驻 Worker 代码，或临时切换到 [Classic 模式](/zh/docs/classic)。

## 框架指南

- **[Symfony](/zh/docs/frameworks/symfony)：**面向 Symfony 7 和 8 的常驻内核与 `services_resetter` 集成。
- **[Laravel](/zh/docs/frameworks/laravel)：**基于 Laravel Octane 在 Classic、Worker 和 Dispatcher 模式下运行的 `rapira/laravel` 桥接包。
- **[Yii3](/zh/docs/frameworks/yii3)：**带 `StateResetter` 的常驻 `HttpApplicationRunner`，或每请求 runner。

其他框架可遵循同样的循环结构。可先在处理函数内部创建应用；验证通过后再将初始化移出循环，并在每次请求后重置请求状态。如果应用或依赖项保留了不安全的全局状态，请使用 [Classic 模式](/zh/docs/classic)。
