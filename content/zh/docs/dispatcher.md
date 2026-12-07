---
title: Dispatcher 模式
description: "Rapira HTTP dispatcher 循环、Request 和 Exchange API、文件上传、sendFile() 及 dispatcher 异常。"
---

Dispatcher 模式与 [Worker 模式](/zh/docs/worker)一样在请求之间保持 PHP 应用处于已初始化状态，但通过 `\Rapira\get_dispatcher()->receive()` 以对象形式传递每个请求，而不是重新填充超全局变量。本指南涵盖 HTTP dispatcher；gRPC 调用 API 请参阅 [gRPC](/zh/docs/grpc)，全部模式对比请参阅[执行模式](/zh/docs/execution-modes)。

## 接收循环

初始化应用、获取 dispatcher，并循环接收直到 Rapira 将其关闭：

```php
<?php
// worker.php
use Rapira\Exception\ClosedException;
use Rapira\Exception\WorkDiscardedException;
use Rapira\LogLevel;

require __DIR__ . '/vendor/autoload.php';

$app = new App(); // worker 创建此对象一次并复用它。
$dispatcher = \Rapira\get_dispatcher();

while (true) {
    try {
        $exchange = $dispatcher->receive();
    } catch (ClosedException) {
        break; // 不会再有请求到达此 worker。
    }

    try {
        $body = $app->handle($exchange->getRequest());
        $exchange->writeHead(200, ['content-type' => ['text/plain']]);
        $exchange->writeBody($body); // $eos 默认为 true，因此本次调用直接结束响应。
    } catch (WorkDiscardedException) {
        // 客户端在响应结束前已断开连接。
    } catch (\Throwable $e) {
        \Rapira\log('request failed', LogLevel::Error, ['exception' => $e]);
    }

    unset($exchange); // 如果响应尚未结束，Rapira 会发送 500 或截断响应。
}
```

Dispatcher 是默认模式。在 `rapira.toml` 的 `[http.pool]` 中显式设置它：

```toml
[http]
listen = "127.0.0.1:8000"

[http.pool]
entrypoint = "app/worker.php"
mode = "dispatcher"
```

```sh
rapira serve rapira.toml
```

所有线程池键请参阅[配置](/zh/docs/configuration#http-pool)。

## 接收请求

在 HTTP 线程池中，`\Rapira\get_dispatcher()` 返回 `Rapira\Http\HttpDispatcher`。在 Classic 和 Worker 模式下会抛出 `Rapira\Exception\NoDispatcherError`。在支持多种模式的脚本中请使用 `\Rapira\get_mode()`。

| 方法 | 行为 |
| --- | --- |
| `receive(int $timeout = -1): Exchange` | 等待下一个请求。超时单位为微秒（`-1` 无限等待，`0` 立即返回）。超时抛出 `Rapira\Exception\TimeoutException`。 |
| `tryReceive(): ?Exchange` | 不等待直接返回下一个请求或 `null`（包括此 worker 已持有 `128` 个未终结 exchange 时的情况）。 |
| `getInfo(): HttpDispatcherInfo` | 返回 `pendingCount()`（此 worker 的排队请求数）和 `activeCount()`（`0` 到 `128` 个未终结 exchange）。 |
| `name(): string` | 返回 `"http"`。 |

`receive()` 在等待期间以零 CPU 阻塞 PHP worker 线程，并跳过客户端已断开的排队请求。在空闲状态下于 `receive()` 中等待或等待响应流空间时，PHP 的 `max_execution_time` 会暂停，并在空闲 worker 接收请求时重置。当多个 exchange 并发运行且其中一个完成而其他仍处于打开状态时，Rapira 会根据当前有效的 PHP 限制延长 `max_execution_time`，而不会覆盖 `set_time_limit()`。`execution_clock` 和多 worker 计时器行为请参阅[线程池管理](/zh/docs/process-model#pool-management)。

## 并发 exchange {#concurrent-exchanges}

每个 worker 线程最多可同时持有 `128` 个未终结的 exchange，以便基于 PHP Fiber 的事件循环能够多路复用 I/O 密集型请求。请在 Fiber 循环内使用 `tryReceive()` 拉取更多请求，而不会阻塞 worker 线程。

达到 `128` 个 exchange 上限时，`tryReceive()` 返回 `null`，`receive(0)` 抛出 `Rapira\Exception\TimeoutException`，而带有其他超时的 `receive()` 会抛出 `\Error`。控制事件（重载、关闭以及 OPcache 定时重启）优先于容量检查，仍会立即送达。

Rapira 会保留每个单元的请求体预算租约，直到 `$exchange->getRequest()` 将负载复制到 PHP 或 exchange 被丢弃为止，并在 PHP 读取后立即释放 Rust 端请求体和 multipart 缓冲区。

以下调用会终结 exchange：

- 带 `$eos = true`（默认）的 `writeBody()` 或 `sendFile()`。
- `writeTrailers()`。

释放打开的 exchange 的最后一个引用（例如使用 `unset($exchange)`）会结束响应；若 PHP 尚未发送响应头，Rapira 发送空响应体 `500`；若已发送响应头，Rapira 截断响应。如果发生错误或致命退出导致仍有已挂起的 Fiber，Rapira 会在非正常请求关闭期间回收泄漏的 Fiber C 栈。

即使使用 `$eos = false` 写完了声明的 `Content-Length` 全部字节，也不会终结 exchange；请显式终结以释放槽位和预算租约。完整响应送达后关闭连接不会取消 exchange，而提前断开连接可能会取消它。

`http.pool.request_terminate_timeout_secs` 从 `receive()` 或 `tryReceive()` 返回时开始计时。当并发单元终结时，看门狗会刷新活动时间戳，并在达到上限时唤醒阻塞的响应写入。请参阅[线程池管理](/zh/docs/process-model#pool-management)。

### Fiber 事件循环示例 {#fiber-example}

本示例在一个 worker 线程上并发处理最多 `64` 个 HTTP 请求。它复用固定数量的 PHP Fiber 池，并通过 `stream_select()` 重叠非阻塞上游 TCP 读取。

```php
<?php

declare(strict_types=1);

// worker.php
use Rapira\Exception\ClosedException;
use Rapira\Exception\RapiraThrowable;
use Rapira\Exception\WorkDiscardedException;
use Rapira\Http\Exchange;
use Rapira\Http\HttpDispatcher;
use Rapira\LogLevel;

const MAX_CONCURRENT = 64; // 每个 worker 线程不得超过 128。
const POLL_TIMEOUT_US = 1_000; // 每 1 毫秒唤醒一次 stream_select() 以轮询 tryReceive()。

function fetchUpstream(string $addr, string $path): string
{
    $sock = @stream_socket_client(
        $addr,
        $errno,
        $errstr,
        0,
        STREAM_CLIENT_CONNECT | STREAM_CLIENT_ASYNC_CONNECT,
    );
    if ($sock === false) {
        throw new \RuntimeException("upstream connect failed: {$errstr} ({$errno})");
    }
    stream_set_blocking($sock, false);

    try {
        $req = "GET {$path} HTTP/1.1\r\nHost: upstream\r\nConnection: close\r\n\r\n";
        $offset = 0;
        $len = strlen($req);
        while ($offset < $len) {
            \Fiber::suspend(['w', $sock]);
            $written = @fwrite($sock, substr($req, $offset));
            if ($written === false || $written === 0) {
                throw new \RuntimeException('upstream write failed');
            }
            $offset += $written;
        }

        $response = '';
        while (!feof($sock)) {
            \Fiber::suspend(['r', $sock]);
            $chunk = @fread($sock, 8192);
            if ($chunk === false) {
                throw new \RuntimeException('upstream read failed');
            }
            $response .= $chunk;
        }

        return explode("\r\n\r\n", $response, 2)[1] ?? $response;
    } finally {
        fclose($sock);
    }
}

/** @var HttpDispatcher $dispatcher */
$dispatcher = \Rapira\get_dispatcher();
$upstream = 'tcp://127.0.0.1:9001';

// 预先创建可复用 Fiber，避免每个请求都分配和释放 2 MiB C 栈。
$idle = [];
for ($i = 0; $i < MAX_CONCURRENT; $i++) {
    $fiber = new \Fiber(static function () use ($upstream): void {
        while (true) {
            /** @var Exchange $exchange */
            $exchange = \Fiber::suspend();
            try {
                $body = fetchUpstream($upstream, $exchange->getRequest()->target);
                if (!$exchange->isCancelled()) {
                    $exchange->writeHead(200, ['content-type' => ['text/plain']]);
                    $exchange->writeBody($body);
                }
            } catch (WorkDiscardedException) {
                // 客户端在响应完成前已断开连接。
            } catch (\Throwable $e) {
                \Rapira\log('request failed', LogLevel::Error, ['exception' => $e]);
                if (!$exchange->isFinalized()) {
                    try {
                        $exchange->writeHead(500, ['content-type' => ['text/plain']]);
                        $exchange->writeBody("internal error\n");
                    } catch (RapiraThrowable) {
                    }
                }
            } finally {
                // 在挂起 Fiber 前清空引用，使 Rapira 立即释放槽位。
                $exchange = null;
            }
        }
    });
    $fiber->start();
    $idle[] = $fiber;
}

$reads = [];
$writes = [];
$waiters = [];
$active = 0;
$closed = false;

$step = static function (\Fiber $fiber, mixed $value = null) use (&$active, &$idle, &$reads, &$writes, &$waiters): void {
    $wait = $fiber->resume($value);
    if ($wait === null) {
        $active--;
        $idle[] = $fiber;
        return;
    }
    [$op, $stream] = $wait;
    $id = (int) $stream;
    if ($op === 'r') {
        $reads[$id] = $stream;
    } else {
        $writes[$id] = $stream;
    }
    $waiters[$id] = $fiber;
};

$dispatch = static function (Exchange $exchange) use (&$active, &$idle, $step): void {
    $active++;
    $step(array_pop($idle), $exchange);
};

while (true) {
    if ($active === 0) {
        if ($closed) {
            break;
        }
        try {
            $dispatch($dispatcher->receive()); // 空闲时阻塞等待，零 CPU 占用。
        } catch (ClosedException) {
            break;
        }
    }

    if (!$closed) {
        try {
            while ($idle !== [] && ($exchange = $dispatcher->tryReceive()) !== null) {
                $dispatch($exchange);
                $exchange = null; // 清除循环中的临时引用，仅由 Fiber 持有 exchange。
            }
        } catch (ClosedException) {
            // 停止接收新请求，并在下方排空所有运行中的 Fiber。
            $closed = true;
        }
    }

    if ($active === 0) {
        continue;
    }

    $r = $reads;
    $w = $writes;
    $e = [];
    $block = $closed || $idle === [];
    error_clear_last();
    $ready = @stream_select($r, $w, $e, $block ? null : 0, $block ? null : POLL_TIMEOUT_US);
    if ($ready === false) {
        $err = error_get_last();
        error_clear_last();
        if ($err !== null && str_contains($err['message'], '[4]')) {
            continue; // 重载或停止信号触发 EINTR 时直接重试。
        }
        throw new \RuntimeException($err['message'] ?? 'stream_select failed');
    }
    if ($ready === 0) {
        continue;
    }

    foreach ($r as $stream) {
        $id = (int) $stream;
        $fiber = $waiters[$id];
        unset($reads[$id], $waiters[$id]);
        $step($fiber);
    }
    foreach ($w as $stream) {
        $id = (int) $stream;
        $fiber = $waiters[$id];
        unset($writes[$id], $waiters[$id]);
        $step($fiber);
    }
}
```

编写并发 Fiber 循环时请遵守以下规则：

- **复用 Fiber 池：** 每次请求新建 `\Fiber` 都会分配并释放 2 MiB C 栈。使用不超过 `128` 的固定池可消除这部分开销。
- **空闲时阻塞，忙碌时轮询：** 当没有活跃 Fiber 时调用 `receive()`，以零 CPU 占用休眠。当 Fiber 等待套接字时，为 `stream_select()` 设置短超时以继续轮询 `tryReceive()`。排空期间或达到池上限时传入 `null` 超时。遇到 `EINTR` 时重试 `stream_select()`。
- **在挂起前清除引用：** 在 Fiber 的 `finally` 块与接收循环中设置 `$exchange = null`。当最后一个引用释放后，Rapira 会立即释放槽位和上传临时文件。
- **在 `ClosedException` 后排空活跃 Fiber：** 捕获 `ClosedException` 后停止调用 `tryReceive()`。在退出循环前完成所有进行中的 Fiber。
- **CPU 密集型与阻塞型处理器保持顺序执行：** 阻塞驱动（例如标准 PDO）与 CPU 密集型任务无法在 Fiber 中重叠执行。此类负载请继续使用顺序 `receive()` 循环，并通过 `http.pool.workers` 扩展并发度。

> [!TIP]
> **使用 `revolt/event-loop` 或 Amphp**
> 基于 `revolt/event-loop` 的非阻塞 PHP 库遵循相同的生命周期。无活跃请求时阻塞在 `receive()`。有请求运行时通过短周期定时器轮询 `tryReceive()`。捕获 `ClosedException` 后排空活跃 Fiber。

## 循环如何结束

停机期间，Rapira 会关闭 dispatcher。当 dispatcher 关闭且队列排空后，`receive()` 和 `tryReceive()` 会抛出 `Rapira\Exception\ClosedException`。在达到 `http.pool.max_requests` 或重载时，当前应用实例的 dispatcher 会立即关闭，排队请求会等待同一线程上的下一个应用实例。请捕获 `ClosedException` 并退出循环，让入口脚本正常结束。

未捕获的异常或致命错误会在同一 worker 线程上重启入口脚本。任何未终结 exchange 的客户端都会收到错误或不完整的响应。

<section class="faq-section">
<details class="faq-item">
<summary>入口脚本在收到 <code>ClosedException</code> 前退出会发生什么？</summary>
<div class="faq-answer">

如果脚本已处理至少一个请求，Rapira 会在同一 worker 线程上重启它。如果在处理任何请求前退出，Rapira 会记为一次启动失败并按退避间隔重试。在线程池尚未服务任何请求前，达到 `http.pool.max_boot_failures` 会以退出码 `70` 退出。请参阅[线程池管理](/zh/docs/process-model#pool-management)。

</div>
</details>
</section>

## 请求

`$exchange->getRequest()` 返回只读的 `Rapira\Http\Request`（多次调用返回同一对象）：

| 属性 | 类型 | 值 |
| --- | --- | --- |
| `method` | `string` | 请求方法，例如 `GET`。 |
| `uri` | `string` | 绝对 URI，例如 `http://example.com/a?b=1`。scheme 始终为 `http`；缺失 authority 时默认使用服务器地址。 |
| `target` | `string` | 原始请求目标，例如 origin-form 请求的 `/a?b=1`。 |
| `authority` | `?string` | `Host` 头值，或无 `Host` 的 HTTP/1.0 absolute-form 请求的 URI authority；两者都缺失时为 `null`。 |
| `protocol` | `string` | `HTTP/1.1` 或 `HTTP/1.0`。 |
| `headers` | `array<string, list<string>>` | 请求头，名称为小写，值为列表。 |
| `body` | `string` 或 `Multipart` | 原始请求体字符串，或 `multipart/form-data` 对应的 `Rapira\Http\Multipart`。 |
| `remote` | `InetAddress` 或 `UnixAddress` | 客户端地址（`ip`/`port` 或 `path`）。 |
| `server` | `InetAddress` 或 `UnixAddress` | 监听器地址。 |
| `tls` | `?Rapira\Tls` | 始终为 `null`（Rapira 没有 TLS 监听器）。 |
| `receivedAt` | `float` | Rapira 收到请求时的 Unix 秒级时间戳。 |

Rapira 在 PHP 收到请求前将原始请求体和 multipart 字段读入内存，并将 multipart 文件暂存到磁盘。`http.max_body_size_mb` 限制请求体总大小。请参阅 [HTTP](/zh/docs/http)。

在 Dispatcher 模式下，`$_SERVER` 在请求之间保持启动时的值。请参阅[第一个请求之前的 `$_SERVER`](/zh/docs/execution-modes#server-before-the-first-request)。

## 响应

`Rapira\Http\Exchange` 为 `$headers` 和 `$trailers` 使用 `array<string, list<string>>`：

| 方法 | 行为 |
| --- | --- |
| `writeHead(int $status, array $headers = []): void` | 设置状态码（`100` 到 `599`）和响应头。Rapira 不转发 `1xx` 响应头，且 `101` 会向客户端返回 `502`。随第一次写响应体、`flush()` 或 `writeTrailers()` 发送。 |
| `writeBody(string $content, bool $eos = true): void` | 写入响应体字节。若未先调用 `writeHead()` 则默认状态为 `200`。传入 `$eos = false` 可流式写入更多分块。 |
| `sendFile(string $path, int $offset = 0, ?int $length = null, bool $eos = true): void` | 将文件或字节范围作为响应体流式发送。请参阅[发送文件](#send-a-file)。 |
| `writeTrailers(array $trailers): void` | 在 `writeHead()` 或写响应体之后终结响应。Rapira 不向客户端发送 HTTP trailer。 |
| `flush(): void` | 立即发送响应头（未调用 `writeHead()` 时状态为 `200`）。 |
| `isFinalized(): bool` | 当 PHP 终结 exchange 或 Rapira 检测到取消时返回 `true`。 |
| `isCancelled(): bool` | 当 Rapira 在完整送达前检测到取消时返回 `true`。 |

已知总大小时，请在 `writeHead()` 中设置 `content-length`。写入超出该长度只会发送剩余可容纳的字节、结束响应并抛出 `ContentLengthExceededError`。未指定 `content-length` 时，Rapira 自动对响应体分帧。请参阅[响应传输](/zh/docs/http#response-transmission)。

如需流式发送响应，请对每个分块以 `$eos = false` 调用 `writeBody()`，然后调用 `writeBody('')` 结束响应。

如果慢速客户端占满响应通道，写入操作会阻塞 PHP worker 线程直到出现可用空间或通道关闭。这会阻塞该 worker 线程中的所有 Fiber。

## 上传

Rapira 在 PHP 收到请求前解析 `multipart/form-data` 请求体，并将 `Request::$body` 设为 `Rapira\Http\Multipart`：

| 类 | 属性 |
| --- | --- |
| `Multipart` | `fields`（`FormField` 列表）、`files`（`UploadedFile` 列表）。 |
| `FormField` | `name`、`value`、`headers`。 |
| `UploadedFile` | `name`、`clientFilename`、`clientMediaType`、`headers`、`tmpPath`、`size`。 |

在 `content-disposition` 带引号的 `name` 或 `filename` 参数内，Rapira 将 `\\` 反转义为 `\`、将 `\"` 反转义为 `"`。这与 Classic 和 Worker 模式下的 PHP 一致，并保留其他反斜杠不变。引号值末尾的 `\` 会转义闭合引号，导致 `400` 或将后续参数并入该值。

Rapira 将每个上传文件写入 `http.uploads.dir` 下 `rapira-spool-<pid>` 的编号子目录中，并通过 `UploadedFile::$tmpPath` 暴露其路径。响应结束时 Rapira 会删除临时文件；请在终结响应前用 `rename()` 移动文件以保留它。

对于格式错误的 multipart 请求体，Rapira 返回 `400`；超出 [`[http.uploads]`](/zh/docs/configuration#the-http-uploads-table) 限制时直接返回 `413`，不会调用 PHP。

## 发送文件 {#send-a-file}

`sendFile()` 仅读取 sendfile 根目录内的文件（默认：`http.pool.entrypoint` 所在目录）。相对路径从 PHP 工作目录开始解析，且 `chdir()` 在同一应用实例的多个 exchange 间持续生效。Rapira 先解析符号链接再检查包含关系，并针对每个应用实例解析一次根目录，从而使符号链接部署在重载后生效。请参阅[`[http.sendfile]` 表](/zh/docs/configuration#the-http-sendfile-table)。

该文件由宿主直接打开，因此 PHP `open_basedir` 不限制 `sendFile()`；由 sendfile 根目录强制约束边界。

Rapira 分两步校验路径和打开文件。sendfile 根目录内的写入者可能在两步之间替换为符号链接，因此请将 sendfile 根目录及其子目录的写入权限限制给受信任用户。

在使用内存 `/app` VFS 运行的打包二进制文件中，`sendFile()` 会相对于 VFS 工作目录解析 `/app` 根目录和相对路径，直接从内存流式发送字节而无需打开磁盘或存在符号链接竞态。VFS 与宿主根目录彼此隔离：`/app` 根目录拒绝宿主文件，宿主根目录拒绝 `/app` 文件。请参阅[内存中的 `/app` VFS](/zh/docs/packing#vfs)。

在以下情况中，`sendFile()` 不写入任何数据并抛出 `Rapira\Http\Exception\FileNotSendableException`：

- 路径解析到 sendfile 根目录之外。
- 文件不存在或不是普通文件。
- `$offset` 或 `$length` 超出文件末尾。

传入 `$offset < 0`、`$length < 1` 或包含 NUL 字节的 `$path` 会抛出 `\ValueError`。

Rapira 不会为 `sendFile()` 自动设置 `content-type`、`etag` 或范围请求头。请通过 `writeHead()` 设置：

```php
$exchange->writeHead(200, ['content-type' => ['application/pdf']]);
$exchange->sendFile(__DIR__ . '/files/report.pdf');
```

## 异常

所有 `Rapira\*` 异常类都实现了 `Rapira\Exception\RapiraThrowable`；普通 `\Error` 和 `\ValueError` 不实现它。

| 异常 | 抛出方 | 原因 |
| --- | --- | --- |
| `Rapira\Exception\ClosedException` | `receive()`、`tryReceive()` | Rapira 关闭了 dispatcher；不会再有请求到达当前应用实例。 |
| `Rapira\Exception\TimeoutException` | `receive()` | 在超时前没有请求到达（或在已达 `128` 个 exchange 上限时调用了 `receive(0)`）。 |
| `Rapira\Exception\NoDispatcherError` | `\Rapira\get_dispatcher()` | 线程池未运行在 Dispatcher 模式。 |
| `Rapira\Exception\WorkDiscardedException` | 写入方法 | 在 PHP 终结 exchange 之前，Rapira 取消了该 exchange。 |
| `Rapira\Exception\AlreadyFinalizedError` | `writeBody()`、`sendFile()`、`writeTrailers()`、`flush()` | 响应已经结束。 |
| `Rapira\Http\Exception\HeadAlreadyWrittenError` | `writeHead()` | PHP 已设置响应头或已结束响应。 |
| `Rapira\Http\Exception\HeadNotWrittenError` | `writeTrailers()` | 尚未写入响应头或响应体。 |
| `Rapira\Http\Exception\ContentLengthExceededError` | `writeBody()`、`sendFile()` | 写入超过了声明的 `content-length`。 |
| `Rapira\Http\Exception\FileNotSendableException` | `sendFile()` | 文件缺失、在根目录之外、不是普通文件或长度不足请求范围。 |
| `\Error` | `receive()` | worker 已持有 `128` 个未终结的 exchange。 |
| `\Error` | `rapira_finish_request()` | Dispatcher 模式下不可用；请直接终结 exchange。 |
| `\ValueError` | 多个方法 | 参数无效：状态码不在 `100..599` 范围内、重复或无效的 `content-length`、无效的头或 trailer 字段（例如 trailer 中的 `content-type`），或无效的 `sendFile()` `$offset`/`$length`/`$path`。 |

## `echo` 输出

在 Dispatcher 模式下，`echo`、`print` 和其他 PHP 输出不会发送给客户端，而是以 `info` 级别写入 `php` 日志目标。默认 `error` 日志级别会隐藏它们；请参阅[按目标覆盖](/zh/docs/logging#per-target-overrides)。

## IDE 存根

将 [`rapira.stub.php`](https://github.com/rapira-rs/rapira/blob/main/crates/sapi/rapira.stub.php)、[`rapira_http.stub.php`](https://github.com/rapira-rs/rapira/blob/main/crates/plugins/http/rapira_http.stub.php) 和 [`rapira_exception.stub.php`](https://github.com/rapira-rs/rapira/blob/main/crates/sapi/rapira_exception.stub.php) 添加到项目中，以获得 IDE 补全。
