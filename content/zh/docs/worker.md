---
title: Worker 模式
description: "Rapira worker 循环、handle_request() 契约、持久状态与常见错误。"
---

Worker 模式在每个 worker 线程上于请求之间保持 PHP 应用处于已初始化状态。脚本启动应用一次，并在循环中处理请求，同时 Rapira 重新填充超全局变量。与 [Classic 模式](/zh/docs/classic)不同，应用状态会保留在内存中，因此 worker 脚本必须重置单次请求的状态。请参阅[执行模式](/zh/docs/execution-modes)和[框架集成](/zh/docs/frameworks/)。

## 常驻循环

初始化应用、定义请求处理函数，并循环调用 `\Rapira\handle_request()` 直到 `handle_request()` 返回 `false`：

```php
<?php
// worker.php
require __DIR__ . '/vendor/autoload.php';

$app = new App(); // worker 创建此对象一次并复用它。

$handler = static function () use ($app): void {
    header('Content-Type: text/plain');
    http_response_code(200);
    echo $app->handle($_SERVER['REQUEST_URI']);
};

while (\Rapira\handle_request($handler)) {
    gc_collect_cycles();
}
```

Dispatcher 是默认模式。在 `rapira.toml` 的 `[http.pool]` 中设置 `mode = "worker"` 以选择 Worker 模式：

```toml
[http]
listen = "127.0.0.1:8000"

[http.pool]
entrypoint = "app/worker.php"
mode = "worker"
```

```sh
rapira serve rapira.toml
```

所有线程池键请参阅[配置](/zh/docs/configuration#http-pool)。

## `handle_request()` 契约

`\Rapira\handle_request(callable $handler): bool` 的行为如下：

- **零 CPU 等待：**阻塞 worker 线程直到有请求到达。
- **重新填充超全局变量：**在运行处理函数前填充 `$_GET`、`$_POST`、`$_SERVER`、`$_COOKIE`、`$_FILES` 和 `$_REQUEST`。
- **无参调用 `$handler`：**使用 `function (): void` 签名，并通过 `use` 捕获依赖项。Rapira 会忽略返回值。
- **发送处理函数输出：**`echo`、`print`、`header()`、`http_response_code()` 和 `setcookie()` 构造响应。请参阅 [HTTP](/zh/docs/http)。
- **通知关闭：**每个请求后返回 `true`；当 worker 停止或重启应用时返回 `false`。收到 `false` 时请退出循环与脚本。
- **仅限顶层循环：**在处理函数内部、shutdown 函数或析构函数中调用 `handle_request()` 会抛出 `\Error`。

每次处理函数返回后，Rapira 会运行请求 shutdown 函数、刷新输出缓冲、关闭 session、发送响应并恢复运行时 INI 更改。

在第一次调用 `handle_request()` 之前，`$_SERVER` 保存启动与线程池环境变量以及入口脚本路径，与 PHP CLI 相同。请参阅[第一个请求之前的 `$_SERVER`](/zh/docs/execution-modes#server-before-the-first-request)。

## 每个 worker 一个循环

每个 worker 脚本应运行一个带单一路由处理函数的 `handle_request()` 循环。在以下示例中，第二个循环仅在停机或应用重启期间第一个 `handle_request()` 循环返回 `false` 后才会执行：

```php
while (\Rapira\handle_request($api)) {
}

// 仅在停机阶段到达此处。
while (\Rapira\handle_request($web)) {
}
```

## 请求之间保留的状态

在处理函数外部创建的对象会一直保留到应用周期结束，包括自动加载器、容器、配置、路由、连接和缓存。在处理函数内部创建的值属于单个请求，并在最后一个引用消失时释放。

每个应用实例都在解析后的入口脚本目录中启动，且 `chdir()` 会在同一应用实例的后续请求中保留。不带 `$cwd` 调用 `proc_open()` 会在服务器启动目录中启动子进程；传入 `getcwd()` 作为 `$cwd` 可使用应用目录。

请为每个请求在处理函数内部打开 `php://input`。复用先前请求或启动阶段的句柄可能会读取到错误的请求体或失败。

Rapira 会在响应结束后恢复请求期间所做的运行时 INI 更改。这包括在处理函数内调用的 `ini_set()`、`error_reporting()`、`set_time_limit()`、`set_include_path()` 和 `session_set_save_handler()`。在循环之前设置的 INI 项和 `session_set_save_handler()` 调用会作为该周期的基线保持生效。周期结束时，PHP 会将这些设置恢复为 `php.ini` 启动值。如果请求提高了 `memory_limit` 并将存活内存保留在基线之上，worker 会在发送响应后干净地回收重启。

> [!WARNING]
> 静态属性、单例和注册表会在请求之间保留。在应用能够彻底重置全局状态之前，请使用 [Classic 模式](/zh/docs/classic)。

## shutdown 函数 {#shutdown-functions}

worker 周期从入口脚本启动运行到退出。PHP 会在周期结束时执行一次在循环之前注册的 shutdown 函数，并在每次请求结束时于应用当前目录中执行该次请求在处理函数内注册的 shutdown 函数。

周期结束时，PHP 恢复运行入口脚本前保存的目录（通常为服务器启动目录）。随后 PHP 按注册顺序执行初始化阶段注册的 shutdown 回调和最终析构函数，之后再执行循环后注册的回调。请在周期 shutdown 代码中使用绝对路径，例如 `__DIR__ . '/var/last.log'`。

```php
register_shutdown_function(static function (): void {
    // 在 worker 周期结束时运行一次。
});

$handler = static function (): void {
    register_shutdown_function(static function (): void {
        // 在当前请求结束时运行。
    });
};

while (\Rapira\handle_request($handler)) {
}
```

PHP 仅在不再存在任何引用时销毁对象，而不会在请求结束时自动销毁。由处理函数外部持有的对象会在 worker 周期结束时运行一次 `__destruct()`。

请求 shutdown 函数中未捕获的异常会触发 `set_exception_handler()` 回调；如果没有注册回调，Rapira 会记录错误并返回 `500`（若已开始输出则截断响应）。worker 循环继续运行，但 PHP 会跳过该请求剩余的 shutdown 函数。

<section class="faq-section">
<details class="faq-item">
<summary>为什么初始化阶段的 shutdown 函数不在第一次请求后运行？</summary>
<div class="faq-answer">

PHP 将 shutdown 函数保存在请求状态中，并在请求关闭阶段清除它们。在首次调用 `handle_request()` 时，Rapira 会保存并移除初始化回调，从而使每个请求只执行自己注册的回调。在周期结束时，Rapira 会恢复已保存的回调以及循环后注册的回调。

</div>
</details>
</section>

## 流式响应与大型响应 {#large-responses}

Worker 模式在内存中将未刷新的响应缓冲至处理函数返回或调用 `rapira_finish_request()`，上限为 1 GiB。调用 `flush()` 可立即发送响应头并流式传输分块，不受 1 GiB 上限限制。启用 `ob_implicit_flush(true)` 会在每次输出写入后自动刷新。

```php
<?php
// stream-worker.php
$handler = static function (): void {
    header('Content-Type: text/event-stream');
    header('Cache-Control: no-cache');

    for ($i = 1; $i <= 3; $i++) {
        echo "data: event {$i}\n\n";
        flush();
        sleep(1);
    }
};

while (\Rapira\handle_request($handler)) {
}
```

启用 PHP 输出缓冲（`ob_start()`）时，请在 `flush()` 之前调用 `ob_flush()`。如果客户端在流式传输期间断开连接，除非设置了 `ignore_user_abort(true)`，否则 Rapira 仅结束当前请求并保持 worker 循环继续运行。如需零拷贝文件流式传输（`Exchange::sendFile()`），请使用 [Dispatcher 模式](/zh/docs/dispatcher#send-a-file)或反向代理响应头（例如 `X-Accel-Redirect`）。请参阅[响应传输](/zh/docs/http#response-transmission)。

## 仅限 Worker 模式

在 Classic 和 Dispatcher 模式下，`\Rapira\handle_request()` 会抛出 `Rapira\Exception\NotInWorkerModeError`。所有 Rapira 异常类都实现了 `Rapira\Exception\RapiraThrowable`。嵌套调用 `handle_request()` 等使用错误会抛出普通 `\Error` 或 `\ValueError`，`catch (RapiraThrowable)` 不会捕获它们。

在支持多种模式的脚本中请使用 `\Rapira\get_mode()`。请参阅[在运行时读取模式](/zh/docs/execution-modes#reading-the-mode-at-runtime)。

## 常见问题

- **请求状态泄漏：**在处理函数内部重置不断增长的静态数组、存储在单例中的请求对象以及按请求变化的日志上下文。设置 `http.pool.max_requests` 可在 `max_requests` 到 `1.5 × max_requests` 个请求后回收每个应用实例并限制内存泄漏。
- **未回收的循环引用：**引用计数会立即释放无环对象，而循环引用图需等待循环回收器。在请求之间调用 `gc_collect_cycles()` 可使回收时机更可控。
- **请求卡住：**设置 `http.pool.request_terminate_timeout_secs` 可在请求超出限制时中断 PHP 并唤醒阻塞的响应写入。看门狗宽限期和退出码 `124` 请参阅[线程池管理](/zh/docs/process-model#pool-management)。
- **启动失败：**如果脚本在调用 `handle_request()` 前退出，Rapira 会带退避间隔重试。若在服务任何请求前达到 `http.pool.max_boot_failures`（默认 `5`），Rapira 会以退出码 `70` 退出。请参阅[线程池管理](/zh/docs/process-model#pool-management)。
- **未捕获异常与致命错误：**处理函数中未捕获的异常会触发 `set_exception_handler()` 或返回 `500`（或截断已开始输出的响应），而不会终止循环。`exit()` 和 `die()` 仅结束当前请求并发送已有输出。致命错误会终止脚本并干净地重启它。
- **响应后任务：**在运行响应后任务前调用 [`rapira_finish_request()`](/zh/docs/http#finishing-the-response-early) 先发送响应。

## 检查存活对象 {#object-inspection}

在 Worker 和 Dispatcher 模式下可使用两个运行时函数检查保留的对象：

- `\Rapira\count_objects(): array` 按类返回进程中存活对象的 `array<class-string, int<1, max>>`，不增加强引用。
- `\Rapira\get_objects(array $classes = []): \WeakMap` 返回存活对象的 `\WeakMap<object, null>`，可选地通过 `instanceof` 按类名或接口名过滤且不触发自动加载。

```php
$counts = \Rapira\count_objects();
\Rapira\log('live objects', \Rapira\LogLevel::Debug, [
    'orders' => $counts[App\Order::class] ?? 0,
]);

$leaked = \Rapira\get_objects([App\Order::class]);
foreach ($leaked as $order => $_) {
    // 以弱引用方式检查保留的实例，避免阻止垃圾回收。
}
```

这两个函数在 PHP 回收循环引用前都会包含其中的对象。向 `$classes` 传入非字符串项会抛出 `\TypeError`。

## IDE 存根

将 [`rapira.stub.php`](https://github.com/rapira-rs/rapira/blob/main/crates/sapi/rapira.stub.php) 和 [`rapira_exception.stub.php`](https://github.com/rapira-rs/rapira/blob/main/crates/sapi/rapira_exception.stub.php) 添加到项目中，以获得 IDE 类型补全。
