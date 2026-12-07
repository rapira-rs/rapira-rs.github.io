---
title: gRPC
description: "通过 PHP dispatcher 提供一元和服务端流式 gRPC、gRPC-Web 和 Connect 调用，并使用 grpcurl 或 curl 调用。"
---

Rapira 通过 PHP 提供一元和服务端流式 RPC 调用。单个监听器在 TCP 或 Unix socket 上通过 HTTP/1.1 或明文 HTTP/2 接受 gRPC、gRPC-Web 和 Connect 调用。一元调用携带一个请求和一个响应消息；服务端流式调用携带一个请求和零个或多个响应消息。

gRPC 线程池使用 Dispatcher 模式并将二进制 protobuf 字节传递给 PHP。每个 worker 线程可通过 PHP Fibers 同时持有最多 128 个并发调用。Rapira 不支持客户端流式或双向流式方法，也不终结 TLS。

## 运行回显服务

安装 Rapira、[buf](https://buf.build/docs/installation/)（用于构建描述符集）和 [grpcurl](https://github.com/fullstorydev/grpcurl#installation)（用于客户端测试）。本示例直接回显原始请求字节，无需生成 PHP 类或安装 PHP gRPC 扩展。

创建以下目录结构：

```text
app/
├── proto/
│   └── echo.proto
├── grpc.php
└── rapira.toml
```

### 定义服务

保存 `proto/echo.proto`：

```protobuf
syntax = "proto3";

package example.v1;

option php_namespace = "Example\\V1";
option php_metadata_namespace = "Example\\Metadata";

service Echo {
  rpc Echo(EchoMessage) returns (EchoMessage);
}

message EchoMessage {
  string text = 1;
}
```

HTTP 路由为 `/example.v1.Echo/Echo`。PHP 收到的方法名不含前导斜杠：`example.v1.Echo/Echo`。

### 构建描述符集

Rapira 从包含所有导入文件的二进制 `google.protobuf.FileDescriptorSet` 中加载模式定义。在 `app/` 下构建它：

```sh
buf build proto --as-file-descriptor-set -o api.binpb
```

或使用带 `--include_imports` 的 `protoc` 构建：

```sh
protoc --include_imports --descriptor_set_out=api.binpb -I proto proto/echo.proto
```

Rapira 运行时不需要 `protoc` 可执行文件。

### 编写 PHP dispatcher

保存 `grpc.php`：

```php
<?php

use Rapira\Exception\ClosedException;
use Rapira\Exception\WorkDiscardedException;

$dispatcher = Rapira\get_dispatcher();

try {
    while (true) {
        $call = $dispatcher->receive();

        try {
            $metadata = $call->getResponseMetadata();
            $metadata->addHeader('x-server', 'rapira');
            $metadata->addTrailer('x-result', 'echoed');
            $call->respond($call->getMessage());
        } catch (WorkDiscardedException) {
            continue;
        }
    }
} catch (ClosedException) {
    return;
}
```

`ClosedException` 在停机或应用重启期间结束循环。`WorkDiscardedException` 表示 Rapira 已取消该调用。

### 配置监听器和线程池

保存 `rapira.toml`：

```toml
[grpc]
listen = "127.0.0.1:50051"
descriptor_set = "api.binpb"
reflection = true

[grpc.pool]
entrypoint = "grpc.php"
mode = "dispatcher"
workers = 2
```

相对的 `descriptor_set` 路径以包含 `rapira.toml` 的目录为基准解析。该键也接受 HTTP(S) URL；请参阅[从 URL 加载描述符集](#descriptor-set-url)。仅运行 gRPC 的服务器不需要 `[http]` 配置节。

从 `app/` 启动服务器：

```sh
rapira serve rapira.toml
```

### 调用服务

在另一个终端中列出所提供的服务：

```sh
grpcurl -plaintext 127.0.0.1:50051 list
```

调用 `Echo`：

{{< code-group >}}
{{< code-tab label="Linux / macOS" >}}
```bash
grpcurl -plaintext -d '{"text":"hello"}' 127.0.0.1:50051 example.v1.Echo/Echo
```
{{< /code-tab >}}
{{< code-tab label="Windows" >}}
```powershell
'{"text":"hello"}' | grpcurl -plaintext -d '@' 127.0.0.1:50051 example.v1.Echo/Echo
```
{{< /code-tab >}}
{{< /code-group >}}

```json
{
  "text": "hello"
}
```

`grpcurl` 通过反射读取模式定义。在地址前传入 `-v` 可查看响应头和尾部字段。

Connect 客户端可以直接发送 JSON；Rapira 会为 PHP 将 JSON 转换为二进制 protobuf，并将 PHP 的二进制回复转换回 JSON：

{{< code-group >}}
{{< code-tab label="Linux / macOS" >}}
```bash
curl -H 'Content-Type: application/json' -d '{"text":"hello"}' http://127.0.0.1:50051/example.v1.Echo/Echo
```
{{< /code-tab >}}
{{< code-tab label="Windows" >}}
```powershell
'{"text":"hello"}' | curl.exe -H "Content-Type: application/json" -d '@-' http://127.0.0.1:50051/example.v1.Echo/Echo
```
{{< /code-tab >}}
{{< /code-group >}}

## 使用生成的 PHP 消息类

当处理函数需要读取或修改 protobuf 字段时，请使用 `protoc` 和 Composer 生成 PHP 类。在 `app/` 下运行以下命令：

```sh
composer require google/protobuf
mkdir generated
protoc --proto_path=proto --php_out=generated proto/echo.proto
```

将命名空间添加到 `composer.json` 的 `autoload.psr-4`：

```json
{
  "autoload": {
    "psr-4": {
      "Example\\V1\\": "generated/Example/V1/",
      "Example\\Metadata\\": "generated/Example/Metadata/"
    }
  }
}
```

重新生成自动加载器：

```sh
composer dump-autoload
```

在 `grpc.php` 的循环前加载它：

```php
require __DIR__ . '/vendor/autoload.php';
```

替换内层 `try` 块中的 `$call->respond(...)` 行：

```php
$message = new Example\V1\EchoMessage();
$message->mergeFromString($call->getMessage());
$message->setText(strtoupper($message->getText()));
$call->respond($message->serializeToString());
```

重启服务器。现在调用 `Echo` 会返回 `{"text":"HELLO"}`。在生产处理函数中，请捕获 protobuf 解析异常并调用 `$call->fail(new Rapira\Grpc\Status(StatusCode::InvalidArgument, 'invalid request'))`。请参阅 [PHP 生成代码指南](https://protobuf.dev/reference/php/php-generated/)。

## 服务端流式调用 {#server-streaming}

Rapira 通过 gRPC、二进制 gRPC-Web 和 Connect 流式传输提供服务端流式 RPC。向服务端流式方法发送 Connect 一元请求会返回 `UNIMPLEMENTED`（HTTP `501`）。

向 `proto/echo.proto` 添加服务端流式方法：

```protobuf
service Echo {
  rpc Echo(EchoMessage) returns (EchoMessage);
  rpc Watch(EchoMessage) returns (stream EchoMessage);
}
```

重新构建描述符集：

```sh
buf build proto --as-file-descriptor-set -o api.binpb
```

在 `grpc.php` 中通过向 `ServerStreamingCall::respond()` 传入一个产出二进制 protobuf 字符串的 `\Generator` 来分派 `UnaryCall` 和 `ServerStreamingCall`：

```php
<?php

use Rapira\Exception\ClosedException;
use Rapira\Exception\WorkDiscardedException;
use Rapira\Grpc\ServerStreamingCall;
use Rapira\Grpc\UnaryCall;

$dispatcher = Rapira\get_dispatcher();

try {
    while (true) {
        $call = $dispatcher->receive();

        try {
            if ($call instanceof ServerStreamingCall) {
                $call->getResponseMetadata()->addHeader('x-stream', '1');
                $call->respond((static function (string $request): \Generator {
                    for ($i = 0; $i < 3; $i++) {
                        yield $request;
                    }
                })($call->getMessage()));
            } elseif ($call instanceof UnaryCall) {
                $call->respond($call->getMessage());
            }
        } catch (WorkDiscardedException) {
            continue;
        }
    }
} catch (ClosedException) {
    return;
}
```

调用 `Watch`：

{{< code-group >}}
{{< code-tab label="Linux / macOS" >}}
```bash
grpcurl -plaintext -d '{"text":"hello"}' 127.0.0.1:50051 example.v1.Echo/Watch
```
{{< /code-tab >}}
{{< code-tab label="Windows" >}}
```powershell
'{"text":"hello"}' | grpcurl -plaintext -d '@' 127.0.0.1:50051 example.v1.Echo/Watch
```
{{< /code-tab >}}
{{< /code-group >}}

服务端流式调用规则：

- Rapira 在每次 `yield` 之间应用背压，使 worker 不会在内存中缓冲无界流。
- 第一次 `yield` 会提交响应头，并锁定成功 `OK` 流的尾部字段。在第一次 `yield` 之后调用 `addHeader()` 或 `addBinaryHeader()` 会抛出 `Rapira\Grpc\Exception\HeadersAlreadyCommittedError`，且 `OK` 流会忽略在第一次 `yield` 之后添加的尾部字段。
- 调用 `fail()` 会发送所有尾部字段，包括在第一次 `yield` 之后添加的尾部字段。未产出任何元素就结束的生成器会发送其响应头和全部尾部字段。
- 客户端取消、断开连接或截止时间到期会在 `yield` 处抛出 `WorkDiscardedException`。
- 如果生成器抛出其他可抛出对象，该异常会从 `respond()` 逸出并使调用保持未终结状态，以便调用 `fail()`。在生成器内部递归调用 `respond()` 会抛出 `Rapira\Exception\AlreadyFinalizedError`，传入已在另一个 Fiber 上运行的生成器会抛出 `\Error`。

## Dispatcher 接口约定

在 gRPC 线程池中，`\Rapira\get_dispatcher()` 返回 `Rapira\Grpc\GrpcDispatcher`。在循环前加载自动加载器和共享服务。

| API | 行为 |
| --- | --- |
| `name()` | 返回 `"grpc"`。 |
| `getInfo(): GrpcDispatcherInfo` | 返回 `pendingCount()`（等待中的调用数）和 `activeCount()`（`0` 到 `128` 个未终结调用）。 |
| `receive(int $timeout = -1)` | 返回下一个 `UnaryCall` 或 `ServerStreamingCall`。超时单位为微秒（`-1` 无限等待）；到达上限时抛出 `Rapira\Exception\TimeoutException`。 |
| `tryReceive()` | 不等待直接返回 `UnaryCall`、`ServerStreamingCall` 或 `null`（包括已达 `128` 个调用上限时）。 |
| `getServices()` | 列出带 `MethodInfo` 项的 `ServiceInfo` 对象（`inputType`、`outputType` 及 `MethodKind`：`Unary`、`ServerStreaming`、`ClientStreaming`、`BidiStreaming`）。首次调用前即可使用。 |
| `$call->getContext()` | 返回 `Rapira\Grpc\Call\Context`（`method`、`metadata`、`remote`、`protocol`、`receivedAt`、`deadline`、`tls`）。 |
| `$call->getMessage()` | 返回二进制 protobuf 请求字符串。 |
| `$call->respond(...)` | 用序列化的 protobuf 字符串终结 `UnaryCall`，或在 `ServerStreamingCall` 上驱动 `\Generator`。 |
| `$call->fail(Status $status)` | 使用 gRPC 错误状态终结调用。 |
| `$call->isCancelled()` | 报告客户端取消、连接关闭或截止时间到期。 |
| `$call->isFinalized()` | 报告调用是否已结束。 |

重复终结会抛出 `Rapira\Exception\AlreadyFinalizedError`。取消后再响应会抛出 `WorkDiscardedException`。

如果 PHP 丢弃未终结的调用或抛出未捕获的异常，客户端会收到不带 PHP 消息的 `INTERNAL`（`internal error`）。

多方法服务请按 `$call->getContext()->method` 进行路由。`$call->getContext()->protocol` 为 `Grpc`、`GrpcWeb` 或 `Connect`（`Protocol::Rest` 是 Rapira 不会发出的保留枚举项）。在下一次迭代前重置单次调用状态。gRPC dispatcher 不会填充 HTTP 超全局变量。

## 并发调用 {#concurrent-calls}

每个 worker 线程可同时为基于 Fiber 的处理程序持有最多 `128` 个未终结的调用。达到 `128` 容量上限时，`tryReceive()` 返回 `null`，`receive(0)` 抛出 `Rapira\Exception\TimeoutException`，阻塞式 `receive()` 抛出 `\Error`。

本示例在可复用 Fiber 池中使用非阻塞套接字与 `stream_select()` 并发处理 `UnaryCall` 与 `ServerStreamingCall` 请求：

```php
<?php

declare(strict_types=1);

// grpc-concurrent.php
use Rapira\Exception\ClosedException;
use Rapira\Exception\RapiraThrowable;
use Rapira\Exception\WorkDiscardedException;
use Rapira\Grpc\GrpcDispatcher;
use Rapira\Grpc\Responder;
use Rapira\Grpc\ServerStreamingCall;
use Rapira\Grpc\Status;
use Rapira\Grpc\StatusCode;
use Rapira\Grpc\UnaryCall;
use Rapira\LogLevel;

const MAX_CONCURRENT = 64; // 每个 worker 线程不得超过 128。
const POLL_TIMEOUT_US = 1_000;

function fetchBackend(string $addr, string $payload): string
{
    $sock = @stream_socket_client(
        $addr,
        $errno,
        $errstr,
        0,
        STREAM_CLIENT_CONNECT | STREAM_CLIENT_ASYNC_CONNECT,
    );
    if ($sock === false) {
        throw new \RuntimeException("backend connect failed: {$errstr} ({$errno})");
    }
    stream_set_blocking($sock, false);

    try {
        $len = strlen($payload);
        if ($len === 0) {
            \Fiber::suspend(['w', $sock]); // 等待异步连接完成。
        } else {
            $offset = 0;
            while ($offset < $len) {
                \Fiber::suspend(['w', $sock]);
                $written = @fwrite($sock, substr($payload, $offset));
                if ($written === false || $written === 0) {
                    throw new \RuntimeException('backend write failed');
                }
                $offset += $written;
            }
        }
        @stream_socket_shutdown($sock, STREAM_SHUT_WR);

        $reply = '';
        while (!feof($sock)) {
            \Fiber::suspend(['r', $sock]);
            $chunk = @fread($sock, 8192);
            if ($chunk === false) {
                throw new \RuntimeException('backend read failed');
            }
            $reply .= $chunk;
        }
        return $reply;
    } finally {
        fclose($sock);
    }
}

function handleCall(Responder $call, string $backend): void
{
    try {
        if ($call instanceof ServerStreamingCall) {
            $request = $call->getMessage();
            // 每次调用创建独立的生成器；切勿在多个 Fiber 间共享同一个生成器。
            $call->respond((static function () use ($call, $backend, $request): \Generator {
                for ($i = 0; $i < 3; $i++) {
                    $reply = fetchBackend($backend, $request);
                    if ($call->isCancelled()) {
                        return;
                    }
                    yield $reply;
                }
            })());
        } elseif ($call instanceof UnaryCall) {
            $reply = fetchBackend($backend, $call->getMessage());
            if (!$call->isCancelled()) {
                $call->respond($reply);
            }
        }
    } catch (WorkDiscardedException) {
        // 客户端已取消调用或截止时间已到期。
    } catch (\Throwable $e) {
        \Rapira\log('gRPC call failed', LogLevel::Error, ['exception' => $e]);
        if (!$call->isFinalized()) {
            try {
                $call->fail(new Status(StatusCode::Internal, 'internal error'));
            } catch (RapiraThrowable) {
            }
        }
    }
}

/** @var GrpcDispatcher $dispatcher */
$dispatcher = \Rapira\get_dispatcher();
$backend = 'tcp://127.0.0.1:9002';

$idle = [];
for ($i = 0; $i < MAX_CONCURRENT; $i++) {
    $fiber = new \Fiber(static function () use ($backend): void {
        while (true) {
            /** @var Responder $call */
            $call = \Fiber::suspend();
            try {
                handleCall($call, $backend);
            } finally {
                // 在挂起 Fiber 前清空调用引用，使 Rapira 立即释放槽位。
                $call = null;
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

$dispatch = static function (Responder $call) use (&$active, &$idle, $step): void {
    $active++;
    $step(array_pop($idle), $call);
};

while (true) {
    if ($active === 0) {
        if ($closed) {
            break;
        }
        try {
            $dispatch($dispatcher->receive());
        } catch (ClosedException) {
            break;
        }
    }

    if (!$closed) {
        try {
            while ($idle !== [] && ($call = $dispatcher->tryReceive()) !== null) {
                $dispatch($call);
                $call = null;
            }
        } catch (ClosedException) {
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
            continue;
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

在并发 Fiber 处理程序中请遵守以下 gRPC 规则：

- **在挂起前清空调用与元数据引用：** 在 Fiber 的 `finally` 块中设置 `$call = null`。同时清除保存 `$call->getResponseMetadata()` 的变量，因为它返回 `$call` 对象本身。
- **为每个流创建新生成器：** 切勿在 Fiber 之间共享同一个 `\Generator`。传入已在另一个 Fiber 中运行的生成器会抛出 `\Error`。
- **异步等待后检查取消状态：** 每次 I/O 等待后调用 `$call->isCancelled()`，以便在截止时间已到期时跳过不必要的工作。在 `respond()` 和 `fail()` 外捕获 `WorkDiscardedException`。
- **注意流式响应背压：** 当慢客户端停止读取时，`ServerStreamingCall::respond()` 会阻塞 worker 线程并暂停同一线程上的其他 Fiber。

有关 Fiber 池化细节、`EINTR` 处理以及何时使用顺序 `receive()` 循环，请参阅[并发 exchange](/zh/docs/dispatcher/#concurrent-exchanges)。

## 返回错误与详细信息

对于预期的应用错误请使用 `fail()`：

```php
$call->fail(new Rapira\Grpc\Status(
    Rapira\Grpc\StatusCode::InvalidArgument,
    'text is required',
));
```

`StatusCode` 包含 16 个 gRPC 错误码，没有 `Ok` 成员。成功的 `respond()` 发送 `OK`，`fail()` 发送错误状态。

`Status` 的可选第三个参数接受 `Rapira\Grpc\ErrorDetail` 对象列表（protobuf 类型 URL 加序列化的消息字节）。gRPC 和 gRPC-Web 在 `grpc-status-details-bin` 中发送详细信息；Connect 将它们包含在 JSON 错误体中。请通过构造函数创建 `ErrorDetail`；`ReflectionClass::newInstanceWithoutConstructor()` 会抛出 `ReflectionException`。

Rapira 不会自动捕获 `Rapira\Grpc\Exception\GrpcException`。请自行捕获并将 `$e->status` 传给 `fail()`。

在以下情况下，Rapira 会在 PHP 运行前返回 `UNAVAILABLE`：

- 线程池队列持续满载 30 秒，或 64 MiB 待处理请求体预算已满。
- 线程池正在停止。
- 启动失败退避期间没有就绪的 worker。

拦截器也可以在 PHP 运行前以自定义状态（例如 `UNAUTHENTICATED`）拒绝调用。请参阅[拦截器](#interceptors)。

## 元数据 {#metadata}

从 `$call->getContext()->metadata` 读取请求元数据。`values($name)` 按到达顺序返回 `$name` 的所有值（不区分大小写）。只读的 `entries` 数组以小写名称存储键。

Rapira 会移除传输层请求头（`grpc-timeout`、`content-type`、`te`），并丢弃非可打印 ASCII 的文本值。对于 `-bin` 键，Rapira 按 `,` 分割值、对每段进行 base64 解码为原始字节，并丢弃解码失败的段。启用 [OpenTelemetry](/zh/docs/opentelemetry/#host-spans) 时，Rapira 会将传入的 `traceparent` 元数据替换为宿主服务端 span 上下文，同时保留 `tracestate` 和 `baggage`。禁用 OpenTelemetry 时，追踪请求头会原样传递给 PHP。

在调用 `respond()` 或 `fail()` 前设置响应元数据：

```php
$requestId = $call->getContext()->metadata->values('x-request-id')[0] ?? '';
$metadata = $call->getResponseMetadata();
$metadata->addHeader('x-request-id', $requestId);
$metadata->addBinaryHeader('x-token-bin', "\x00\xff");
$metadata->addTrailer('x-result', 'completed');
```

`addHeader()` 和 `addTrailer()` 接受可打印 ASCII（含空字符串），并在发送时去除首尾空格。对于以 `-bin` 结尾的二进制字节字段请使用 `addBinaryHeader()` 和 `addBinaryTrailer()`。

Rapira 将响应元数据名称转为小写。名称只能包含 `0-9`、`a-z`、`_`、`-` 和 `.`（[gRPC HTTP/2 协议](https://github.com/grpc/grpc/blob/master/doc/PROTOCOL-HTTP2.md#requests)）。传入传输层名称、无效名称、无效值或将 `-bin` 名称传给文本方法会抛出 `\ValueError`。重复名称会追加值。

`headers()` 和 `trailers()` 返回快照。Connect 会把每个尾部字段作为带 `trailer-` 前缀的头部发送。在 `grpcurl` 中使用 `-H 'x-request-id: demo-1'` 发送请求元数据。

> [!NOTE]
> `$call->getResponseMetadata()` 返回调用对象本身（`UnaryCall` 或 `ServerStreamingCall`）。不要在调用终结后继续保留该引用，否则调用会在迭代之间一直存活。

## 拦截器 {#interceptors}

在 `grpc.interceptors` 中按执行顺序列出拦截器，每个拦截器各有对应的配置表。Rapira 内置了 `auth` 拦截器。

### 身份验证 {#authentication}

`auth` 要求每次调用都携带已配置的 bearer 令牌。在令牌文件中每行存放一个令牌：

```text
# rapira gRPC tokens
2f1c9a7e4b0d4c8f9e3a
ci.deploy-token
```

Rapira 会去除每行首尾空白，并忽略空行与 `#` 注释。令牌可包含 `A-Z`、`a-z`、`0-9`、`-`、`.`、`_`、`~`、`+` 和 `/`，末尾可选带 `=`。在 `rapira.toml` 中启用该拦截器：

```toml
[grpc]
descriptor_set = "api.binpb"
interceptors = ["auth"]

[grpc.auth]
tokens_file = "grpc-tokens"
```

相对 `tokens_file` 路径以 `rapira.toml` 所在目录为基准解析。请参阅[`[grpc.auth]` 表](/zh/docs/configuration#grpc-auth)。

客户端必须发送一条格式为 `Bearer <token>` 的 `authorization` 元数据值：

{{< code-group >}}
{{< code-tab label="Linux / macOS" >}}
```bash
grpcurl -plaintext -H 'authorization: Bearer ci.deploy-token' 127.0.0.1:50051 list
```
{{< /code-tab >}}
{{< code-tab label="Windows" >}}
```powershell
grpcurl -plaintext -H "authorization: Bearer ci.deploy-token" 127.0.0.1:50051 list
```
{{< /code-tab >}}
{{< /code-group >}}

由于监听器使用明文传输，请在不受信任的网络客户端前部署 [TLS 代理](#protocols-and-limits)（[RFC 6750 §5.3](https://www.rfc-editor.org/rfc/rfc6750#section-5.3)）。

缺失或无效的令牌会在 Rapira 读取请求体或调用 PHP 前返回 `UNAUTHENTICATED`（对于 Connect 一元调用，返回带 `WWW-Authenticate: Bearer` 的 HTTP `401`）。

- `grpc.health.v1.Health` 不需要令牌，以便 [Kubernetes gRPC 探针](https://kubernetes.io/docs/tasks/configure-pod-container/configure-liveness-readiness-startup-probes/#define-a-grpc-liveness-probe)无需元数据即可工作。
- 反射需要令牌。
- 未认证地调用未知方法会返回 `UNAUTHENTICATED`，而不是 `UNIMPLEMENTED`。
- 已认证的调用仍会将 `authorization` 元数据传递给 PHP。

Rapira 在启动时加载一次令牌文件，并以常量时间比较 SHA-256 摘要。不可读的文件、空文件和无效令牌会导致启动失败。更新令牌后请重启 Rapira；重载会保留初始令牌集合。

## 截止时间与取消

客户端使用 `grpc-timeout`（gRPC、gRPC-Web）或 `connect-timeout-ms`（Connect）设置超时。`grpc.default_timeout_secs` 在客户端未指定超时时设置兜底截止时间，而 `grpc.max_timeout_secs` 用于限制客户端超时上限。两者默认均未设置（无截止时间且无读取请求限时）；面对不可信客户端时请同时设置两者。

`$call->getContext()->deadline` 保存秒级 Unix 时间戳形式的截止时间，或 `null`。`receivedAt` 保存 Rapira 读完请求消息的时间戳。

测试两秒截止时间：

{{< code-group >}}
{{< code-tab label="Linux / macOS" >}}
```bash
grpcurl -plaintext -max-time 2 -d '{"text":"hello"}' 127.0.0.1:50051 example.v1.Echo/Echo
```
{{< /code-tab >}}
{{< code-tab label="Windows" >}}
```powershell
'{"text":"hello"}' | grpcurl -plaintext -max-time 2 -d '@' 127.0.0.1:50051 example.v1.Echo/Echo
```
{{< /code-tab >}}
{{< /code-group >}}

截止时间到期时，客户端收到 `DEADLINE_EXCEEDED`，且 `isCancelled()` 返回 `true`。Rapira 无法抢占正在运行的 PHP 代码，因此请在耗时操作期间检查 `isCancelled()`，并在响应调用外围捕获 `WorkDiscardedException`。

`receive()` 的超时仅限制空闲等待，不影响调用截止时间。请使用 `grpc.pool.request_terminate_timeout_secs` 设置墙钟看门狗超时。

## 从 URL 加载描述符集 {#descriptor-set-url}

任何以 `http://` 或 `https://` 开头的 `descriptor_set` 值都会被视为 URL（类似于 [Buf 镜像输入](https://buf.build/docs/reference/inputs/#image-formats)）；其他值均作为文件路径：

```toml
[grpc]
descriptor_set = "https://schemas.example.com/billing/v42/api.binpb"
```

Rapira 在启动时、worker 启动之前通过一次 GET 请求下载描述符集。任何下载失败都会以退出码 `1` 退出且不重试，Rapira 也不会保存本地副本。

- 响应体必须是未压缩的二进制 `FileDescriptorSet`。
- Rapira 最多跟随 10 次重定向（包括从 `https://` 重定向到 `http://`）。HTTP 状态码 `400` 及以上会导致启动失败。
- HTTPS 使用系统信任库。在 Linux 上可设置 `SSL_CERT_FILE` 或 `SSL_CERT_DIR` 指定自定义 CA；在 macOS 和 Windows 上 Rapira 使用系统证书存储并忽略这些环境变量。
- URL 用户信息（`https://user:password@host/api.binpb`）会作为 HTTP Basic 凭据发送。日志会剥离用户信息和查询字符串。
- 代理设置读取 `ALL_PROXY`、`HTTPS_PROXY`、`HTTP_PROXY` 和 `NO_PROXY`。
- 连接、响应头和响应体各自有 30 秒超时限制；描述符集最大为 64 MiB。

> [!WARNING]
> Rapira 不校验描述符集的校验和或签名。请使用永不重定向至 `http://` 的可信 `https://` 主机。请在 URL 路径中为每个模式版本编号，而不要原地覆盖同一 URL，以确保每个服务器实例加载一致的模式定义。

## 服务与反射

Rapira 在启动时加载一次描述符集；无效集合、缺失导入、下载失败或配置了未知服务都会导致启动失败。修改模式后请重启 Rapira，因为重载会保留已加载的集合。

默认情况下，Rapira 仅提供集合中未被其他文件导入的文件所定义的服务，跳过 `google/longrunning/operations.proto` 等被导入的依赖文件。设置 `grpc.services`（例如 `["billing.v1.InvoiceService"]`）可只提供子集或提供被导入文件中的服务。

客户端流式方法、双向流式方法、未提供的服务以及未知方法会返回 `UNIMPLEMENTED`。启动时会为所提供服务中的每个客户端流式或双向流式方法记录警告日志。

Rapira 默认禁用反射。设置 `reflection = true` 会启用 `grpc.reflection.v1` 和 `grpc.reflection.v1alpha`，公开描述符集中的所有文件和符号。

当 `reflection = false` 时，向 `grpcurl` 传入 proto 文件：

{{< code-group >}}
{{< code-tab label="Linux / macOS" >}}
```bash
grpcurl -plaintext -import-path proto -proto echo.proto -d '{"text":"hello"}' 127.0.0.1:50051 example.v1.Echo/Echo
```
{{< /code-tab >}}
{{< code-tab label="Windows" >}}
```powershell
'{"text":"hello"}' | grpcurl -plaintext -import-path proto -proto echo.proto -d '@' 127.0.0.1:50051 example.v1.Echo/Echo
```
{{< /code-tab >}}
{{< /code-group >}}

## 健康检查

Rapira 在 gRPC 监听器上提供 [gRPC 健康检查协议](https://github.com/grpc/grpc/blob/master/doc/health-checking.md)（`grpc.health.v1.Health`）。`Check` 和 `Watch` 对 `""` 和每个所提供服务返回 `SERVING`，并在停机期间返回 `NOT_SERVING`。

健康检查服务不会探测 PHP；如果 PHP 启动失败，健康状态仍保持 `SERVING`，而 RPC 调用会返回 `UNAVAILABLE`。`grpc.services` 不能列出内置的健康检查或反射服务。

无需模式即可通过 Connect JSON 检查健康状态：

{{< code-group >}}
{{< code-tab label="Linux / macOS" >}}
```bash
curl -H 'Content-Type: application/json' -d '{}' http://127.0.0.1:50051/grpc.health.v1.Health/Check
```
{{< /code-tab >}}
{{< code-tab label="Windows" >}}
```powershell
'{}' | curl.exe -H "Content-Type: application/json" -d '@-' http://127.0.0.1:50051/grpc.health.v1.Health/Check
```
{{< /code-tab >}}
{{< /code-group >}}

## 协议与限制 {#protocols-and-limits}

- 请使用二进制 gRPC-Web（`application/grpc-web+proto`）。Rapira 不支持 gRPC-Web 文本模式，并返回 `UNIMPLEMENTED`。
- 请在反向代理上配置 CORS 预检处理；Rapira 不应答 CORS 预检请求。
- 无效的 Connect JSON 会在 PHP 运行前返回 `INVALID_ARGUMENT`。JSON 解码器忽略未知字段，但会拒绝未知枚举名称。
- 带有 `option idempotency_level = NO_SIDE_EFFECTS;` 的方法也接受 Connect `GET` 请求。
- 消息支持 gzip 压缩；其他编码返回 `UNIMPLEMENTED`。
- PHP 服务请求具有固定的 4 MiB 请求体限制和 4 MiB 解压后消息限制（超出限制返回 `RESOURCE_EXHAUSTED`）。
- 无法编码为 Connect JSON 的 PHP 响应会返回 `INTERNAL` 并记录警告（二进制 protobuf 跳过 JSON 转换）。
- Connect JSON 请求解码将每个字段的已解码元素内存限制为 32 MiB，并将 protobuf 嵌套深度限制为 100。超出任一限制的请求会在 PHP 运行前返回 `INVALID_ARGUMENT`。面向不可信客户端时，请在 Rapira 前部署代理以限制解压后的请求大小。
- `$call->getContext()->tls` 始终为 `null`。请在代理处终结 TLS（原生 gRPC 需配置代理以 HTTP/2 回源到 Rapira）。
- HTTP/2 keepalive 在空闲 `grpc.keepalive_interval_secs`（默认 `10` 秒）后发送 PING，如果在 `grpc.keepalive_timeout_secs`（默认 `10` 秒）内未收到应答则关闭连接。这些键不适用于 HTTP/1.1 客户端。

## 同时运行 HTTP 与 gRPC

单份配置可以同时启用 `[http]` 和 `[grpc]`。每个插件在同一个服务器进程内各自运行独立的监听器、入口脚本、队列和 worker 线程池。`[grpc.pool]` 接受与 `[http.pool]` 相同的键，但 `mode = "dispatcher"`。请参阅[配置](/zh/docs/configuration#grpc)和[进程模型](/zh/docs/process-model)。

## Windows 说明

Windows 提供相同的 gRPC 监听器、`[grpc.auth]` 拦截器和 PHP API，但有以下差异：

- `grpc.listen` 仅接受 TCP 地址（不支持 `unix:` socket）。
- `grpc.pool.execution_clock` 接受 `"cpu"` 以保持配置兼容，但实际使用墙钟计时器。
- Windows 没有 `SIGHUP` 或 `SIGUSR2` 重载信号；修改代码或配置后请重启 Rapira。

## IDE 存根

将 [`rapira.stub.php`](https://github.com/rapira-rs/rapira/blob/main/crates/sapi/rapira.stub.php)、[`rapira_grpc.stub.php`](https://github.com/rapira-rs/rapira/blob/main/crates/plugins/grpc/rapira_grpc.stub.php) 和 [`rapira_exception.stub.php`](https://github.com/rapira-rs/rapira/blob/main/crates/sapi/rapira_exception.stub.php) 添加到项目中，以获得 IDE 补全。

<section class="faq-section">
<details class="faq-item">
<summary>入站大小限制如何生效？</summary>
<div class="faq-answer">

4 MiB 的请求体限制包含 5 字节的消息帧前缀。内置的健康检查和反射服务将入站消息限制为 16 KiB。这两个限制均不限制响应大小。

</div>
</details>
<details class="faq-item">
<summary>JSON 响应中的 <code>google.protobuf.Any</code> 有哪些限制？</summary>
<div class="faq-answer">

Connect JSON 响应编码会以独立的 32 MiB 预算解码每个 `google.protobuf.Any` 负载。超出该预算会返回 `INTERNAL` 并记录警告。二进制 protobuf 客户端跳过此转换。

</div>
</details>
</section>
