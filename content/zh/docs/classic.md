---
title: Classic 模式
description: "Classic 模式为每个请求在全新状态下运行普通 PHP 入口脚本。"
---

Classic 模式为每个 HTTP 请求在全新的 PHP 请求中运行标准 PHP 入口脚本（例如 `public/index.php`）。Rapira 重新填充超全局变量、运行脚本、将其输出作为响应发送并清除请求状态。大多数 php-fpm 应用无需修改代码即可在 Classic 模式下运行。

## 每个请求使用全新状态

每个请求都运行完整的 PHP 请求生命周期：初始化、脚本执行与关闭。PHP 在下一个请求前丢弃全局变量、静态属性、依赖注入容器、ORM 身份映射（identity map）以及 `ini_set()` 的修改。持久连接和扩展状态会保留在 worker 线程上。

每个请求在解析后的入口脚本目录中启动。请求结束时，PHP 恢复运行入口脚本前保存的目录（通常为服务器启动目录），随后运行 shutdown 回调和最终析构函数。请在 shutdown 代码中使用绝对路径，例如 `__DIR__ . '/var/last.log'`。

每个 PHP worker 线程保留各自的工作目录。不带 `$cwd` 调用 `proc_open()` 会在服务器启动目录中启动子进程；传入 `getcwd()` 作为 `$cwd` 可使用应用目录。`exec()`、`shell_exec()` 和 `popen()` 使用 PHP 工作目录。

Rapira 不提供 php-fpm 的 `fastcgi_finish_request()`。请使用 [`rapira_finish_request()`](/zh/docs/http#finishing-the-response-early) 在脚本退出前发送响应。

## 模式选择

在 `rapira.toml` 的 `[http.pool]` 下设置 `mode = "classic"`。仅 HTTP 线程池支持 Classic 模式。请参阅[配置](/zh/docs/configuration#http-pool)。

Classic 入口脚本就是标准 PHP：

```php
<?php
// index.php
header('Content-Type: text/plain');
echo "Hello, " . ($_GET['name'] ?? 'anonymous') . "!\n";
echo "Method: {$_SERVER['REQUEST_METHOD']}\n";
```

配置 `rapira.toml`：

```toml
[http]
listen = "127.0.0.1:8000"

[http.pool]
entrypoint = "public/index.php"
mode = "classic"
```

使用 `rapira serve rapira.toml` 启动服务器。相对 `http.pool.entrypoint` 以包含 `rapira.toml` 的目录为基准解析。每个 worker 一次处理一个请求，因此 `http.pool.workers` 决定最大并发数。请参阅[进程模型](/zh/docs/process-model)。

## 入口脚本

Rapira 不会将 URL 映射到 PHP 文件。每个请求都运行配置的入口脚本，客户端路径位于 `$_SERVER['REQUEST_URI']` 中。

[静态文件中间件](/zh/docs/static-files)会在 PHP 运行前返回匹配的 `GET` 和 `HEAD` 文件。也可以通过 CDN 或[反向代理](/zh/docs/deployment)提供静态资源。

`SCRIPT_FILENAME` 保存入口脚本的绝对路径；`SCRIPT_NAME` 保存带前导斜杠的文件名（例如 `/index.php`）；`DOCUMENT_ROOT` 保存入口脚本所在目录。

## 上传

PHP 解析 `multipart/form-data` 请求体并填充 `$_FILES`，同时应用 `php.ini` 中的 `upload_max_filesize` 和 `post_max_size`。

Rapira 在 PHP 运行前对完整请求体强制执行 `http.max_body_size_mb`（默认 `8` MiB），并对更大的请求体返回 `413`。当需要允许更大的上传时，请增大 `http.max_body_size_mb` 以匹配 `post_max_size`。请参阅[请求体](/zh/docs/http#request-bodies)。

`[http.uploads]` 表仅适用于 Dispatcher 模式；在 Classic 模式下 Rapira 会拒绝该表。请参阅[`[http.uploads]` 表](/zh/docs/configuration#the-http-uploads-table)。

## OPcache

Rapira 在 worker 启动前初始化一次 PHP，因此所有 worker 线程共享一块 OPcache 内存区域。启用 OPcache 后，请求会复用编译好的字节码，而不会重新编译未修改的脚本。OPcache 重载规则请参阅[生产环境部署](/zh/docs/deployment)。

## 流式响应与大型响应 {#large-responses}

Classic 模式在内存中将未刷新的响应缓冲至脚本结束或调用 `rapira_finish_request()`，上限为 1 GiB。调用 `flush()` 可立即发送响应头并流式传输分块，不受 1 GiB 上限限制。启用 `ob_implicit_flush(true)` 会在每次输出写入后自动刷新。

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

启用 PHP 输出缓冲（`ob_start()`）时，请在 `flush()` 之前调用 `ob_flush()`。如需零拷贝文件流式传输（`Exchange::sendFile()`），请使用 [Dispatcher 模式](/zh/docs/dispatcher#send-a-file)或反向代理响应头（例如 `X-Accel-Redirect`）。请参阅[响应传输](/zh/docs/http#response-transmission)。

## Classic 模式与 Worker 模式对比

当应用或库在静态属性或全局变量中保存请求数据，或希望以最少更改从 php-fpm 迁移时，请使用 Classic 模式。待应用能够彻底重置请求状态后，再切换到 [Worker 模式](/zh/docs/worker)以避免每次请求的启动开销。

> [!NOTE]
> 在 Classic 模式下，`\Rapira\handle_request()` 会抛出 `Rapira\Exception\NotInWorkerModeError`。Classic 脚本在每个请求结束时退出，无法运行请求循环。
