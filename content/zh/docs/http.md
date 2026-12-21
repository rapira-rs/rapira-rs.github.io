---
title: HTTP 请求与响应
description: "Rapira 如何将 HTTP 请求映射到 PHP 并返回响应，包括请求头、请求体限制、分帧和 rapira_finish_request()。"
---

Rapira 的 HTTP 服务器在专用的单线程 I/O 分片（每个 CPU 一个，范围 `1` 到 `16`）上使用 [hyper](https://hyper.rs) 提供 HTTP/1.1 和 HTTP/1.0 服务。内置中间件（[静态文件](/zh/docs/static-files)和[压缩](/zh/docs/configuration#http-compress)）可以在 PHP 运行前应答或转换请求。

在 Linux 和 macOS 上，即使没有客户端连接，Rapira 也会监控每个 HTTP I/O 线程。如果某个线程意外退出，Rapira 会记录其编号，并以[退出码 `1`](/zh/docs/cli/#exit-codes) 停止服务器。

> [!NOTE]
> HTTP 服务器仅接受明文 HTTP。请在[反向代理](/zh/docs/deployment)处终结 TLS。

## 请求检查

Rapira 会在调用 PHP 之前校验每个请求，并在 HTTP 层拒绝无效请求。

Rapira 会像其他方法一样将 `CONNECT` 请求传给 PHP，而不建立隧道；对 `CONNECT` 返回 `2xx` 响应后，Rapira 会关闭连接。

Rapira 接受绝对形式的请求目标，例如 `GET http://host.example/admin?x=1 HTTP/1.1`。存在 `Host` 时 `Request::$authority` 使用 `Host`，否则在无 `Host` 的 HTTP/1.0 请求上使用 URI authority。PHP 在 `$_SERVER['REQUEST_URI']` 中收到 origin 形式的路径和查询字符串，而 Dispatcher 模式下的 `Request::$target` 会保留完整目标。

`http.keepalive_timeout_secs`（默认 `60` 秒）限制空闲 keep-alive 等待、请求头读取以及请求体帧之间的间隔。如果请求体帧未在限制时间内到达，Rapira 返回 `408` 并关闭连接：

```toml
[http]
keepalive_timeout_secs = 60
```

## 请求头名称与 `$_SERVER` 键

CGI 将请求头名称转为大写、将 `-` 替换为 `_` 并加上 `HTTP_`（[RFC 3875 §4.1.18](https://www.rfc-editor.org/rfc/rfc3875#section-4.1.18)），因此 `X-Forwarded-For` 变为 `HTTP_X_FORWARDED_FOR`。PHP 还会将 `.` 替换为 `_`，从而把三个不同的网络名称映射到同一个键：

| 网络报文名称 | 在 PHP 中 |
| --- | --- |
| `X-Forwarded-For` | `$_SERVER['HTTP_X_FORWARDED_FOR']` |
| `X_Forwarded_For` | `$_SERVER['HTTP_X_FORWARDED_FOR']` |
| `X.Forwarded.For` | `$_SERVER['HTTP_X_FORWARDED_FOR']` |

在 Classic 和 Worker 模式下，Rapira 仅允许请求头名称中出现 `A-Z`、`a-z`、`0-9` 和 `-`。在 PHP 运行前会丢弃带有其他字符（如 `_`、`.` 或 `~`）的任何请求头，该检查无法禁用或添加例外。Dispatcher 模式保留所有请求头名称，因为它不将请求头复制到 `$_SERVER`。

> [!WARNING]
> 此检查可防止请求头走私攻击：即客户端向只过滤 `X-Forwarded-For` 的代理发送 `X_Forwarded_For`。在到达 Rapira 之前，请将使用下划线的自定义代理请求头重命名为连字符格式。

Rapira 还会设置 CGI 服务器变量：

- `SERVER_NAME` 使用 `http.server_name`（默认 `localhost`）。
- `SERVER_PORT` 使用 `http.server_port`（默认：TCP 监听端口，Unix socket 时为 `80`）。
- 对于 Unix socket 客户端，`REMOTE_ADDR` 为 `127.0.0.1`，`REMOTE_PORT` 为 `0`。
- `PATH_INFO` 不设置。`$_SERVER['HTTPS']` 始终为空，`REQUEST_SCHEME` 始终为 `http`。在 TLS 代理后端运行时，请配置应用读取转发请求头。

启用 [OpenTelemetry](/zh/docs/opentelemetry/#host-spans) 时，Rapira 会将传入的 `traceparent` 请求头替换为宿主服务端 span 上下文，同时保留 `tracestate` 和 `baggage`。禁用 OpenTelemetry 时，追踪请求头会原样传递给 PHP。

## 重复请求头

HTTP 允许重复的请求头，而 CGI 为每个键保存单个字符串。Rapira 按语法合并重复请求头：

- **列表请求头：**使用 `, ` 连接（例如两条 `Accept` 行合并为 `text/*, image/*`；[RFC 9110 §5.3](https://www.rfc-editor.org/rfc/rfc9110#section-5.3)）。
- **`Cookie`：**使用 `; ` 连接，以适配 PHP 的 cookie 解析器。
- **单值请求头：**仅保留第一行 `Authorization`、`Proxy-Authorization`、`Content-Type`、`Content-Length`、`Referer` 或 `From`。
- **`Host`：**多行 `Host` 直接返回 `400`（[RFC 9112 §3.2](https://www.rfc-editor.org/rfc/rfc9112#section-3.2)）。

相互冲突的 `Content-Length` 行会在请求头处理前直接返回 `400`。请求头的值会作为未修改的原始字节传给 PHP，从而保留 Latin-1 cookie 和签名请求头值。

## 请求体 {#request-bodies}

Rapira 在 PHP 运行前对总请求体强制执行 `http.max_body_size_mb`（默认 `8` MiB，与 PHP 默认 `post_max_size` 一致）。原始请求体以及 Classic/Worker 请求体缓存在内存中；Dispatcher 模式将 `multipart/form-data` 文件部分暂存到 `http.uploads.dir` 下的磁盘目录。超出限制的请求体收到 `413` 并立即关闭连接。

Rapira 会检查两次大小：先检查声明的 `Content-Length`，并在分块（chunked）请求的请求体块到达时再次检查。

Rapira 在 HTTP/1.1 上支持 `Expect: 100-continue`，并在回复 `100 Continue` 之前检查 `Content-Length`，因此超大的上传会在发送数据前收到 `413`。在 HTTP/1.0 上，Rapira 忽略 `Expect: 100-continue`（[RFC 9110 §10.1.1](https://www.rfc-editor.org/rfc/rfc9110#section-10.1.1)）。

```toml
[http]
max_body_size_mb = 8
```

## 响应传输 {#response-transmission}

响应缓冲取决于执行模式：

- **Classic 和 Worker 模式：**Rapira 在内存中将响应缓冲至最多 1 GiB，直到脚本结束或调用 `rapira_finish_request()`。调用 PHP `flush()` 或启用 `ob_implicit_flush(true)` 会立即发送响应头和已缓冲字节并开始流式传输。首次刷新后，Rapira 将写入合并至 64 KiB，每次调用 `flush()` 时清空缓冲，并直接流式发送更大的写入。如果未刷新的响应超过 1 GiB，Rapira 会中止请求并返回不完整的响应。
- **Dispatcher 模式：**Rapira 在第一次写入响应体或调用 `Exchange::flush()` 时发送响应头，并在 PHP 写入每个分块时流式发送。

`http.write_timeout_secs`（默认 `30` 秒）限制单次客户端写入可停滞的最长时间，超时后 Rapira 关闭连接。

Rapira 控制 HTTP 消息分帧。它会移除 `Content-Length` 和逐跳连接头（`Transfer-Encoding`、`Connection`、`Keep-Alive`、`Upgrade`、`Trailer`、`TE`、`Proxy-Connection`；[RFC 9110 §7.6.1](https://www.rfc-editor.org/rfc/rfc9110#section-7.6.1)），同时移除 `Connection` 中列出的任何请求头。随后 Rapira 应用自己的分帧方式，使 `Connection: content-length` 无法破坏消息边界：

- **Classic 和 Worker 模式（未刷新）：**将 `Content-Length` 设为已缓冲的响应体长度。
- **Classic 和 Worker 模式（使用 `flush()` 流式传输）：**当 PHP 发送有效的 `Content-Length` 头时使用声明的长度，否则在 HTTP/1.1 上使用 chunked 传输编码（在 HTTP/1.0 上通过关闭连接界定）。如果流在达到声明的 `Content-Length` 前结束，Rapira 会关闭连接。如果 PHP 写入超出该长度，Rapira 会记录一条警告并丢弃多余字节。
- **Dispatcher 模式且声明了 `Content-Length`：**使用声明的长度。如果响应体提前结束，Rapira 关闭连接；如果 PHP 写入超过声明长度，Rapira 仅发送符合长度的字节、结束响应并抛出 `ContentLengthExceededError`。
- **Dispatcher 模式且单次终结写入：**如果第一次 `writeBody()` 或 `sendFile()` 在 Rapira 发送响应头前直接结束响应，则自动计算 `Content-Length`。仅包含 trailer 的响应会得到 `Content-Length: 0`。
- **Dispatcher 模式流式写入或提前 `flush()`：**在 HTTP/1.1 上使用 chunked 传输编码，在 HTTP/1.0 上于响应体后关闭连接。

对于 `204` 和 `304` 响应，Rapira 始终移除 `Content-Length` 且不发送响应体。对于 `HEAD` PHP 响应，Rapira 不发送响应体，也从不根据被丢弃的输出计算 `Content-Length`。除非状态为 `204`/`304` 或 `[http.compress]` 适用，否则 Rapira 会保留 PHP 显式声明的 `Content-Length`。对于符合条件的 `304` 响应和长度未知的 `HEAD` 响应，`[http.compress]` 会省略 `Content-Encoding` 并添加 `Vary: Accept-Encoding`。当客户端接受压缩时，它还会弱化强 `ETag` 值。

对于[静态文件](/zh/docs/static-files/)，只有当 Rapira 选择未压缩的响应时，`HEAD` 才会返回文件大小。如果 Rapira 选择压缩，则会发送 `Content-Encoding` 并省略 `Content-Length`。

Rapira 原样转发其他 PHP 响应头，包括重复的 `Set-Cookie`、`Vary` 和 `Link` 头。在 Classic 和 Worker 模式下，无效响应头会被丢弃并记录一条 `debug` 日志，同时继续发送其余响应。Rapira 不会向客户端发送来自 PHP 的 `1xx` 临时响应（如 `103 Early Hints`）或 HTTP trailer。

如果 worker 在输出开始后停止或遇到致命错误，Rapira 会直接切断连接而不发送结束标记。Worker 模式下输出开始后的未捕获异常也是如此，使客户端能检测到响应不完整。

在 Classic 和 Worker 模式下，`flush()` 会运行已注册的 `header_register_callback()` 处理函数并锁定响应头（`headers_sent()` 返回 `true`）。当客户端在流式写入期间断开连接时，`connection_aborted()` 返回 `1`，除非设置了 `ignore_user_abort(true)`，否则 Rapira 会停止执行 PHP。

## 错误响应

当 Rapira 在 PHP 发送响应头前拒绝请求时，会发送带有 `cache-control: private, no-store` 和 `connection: close` 的空体错误响应：

| 状态码 | 原因 |
| --- | --- |
| `400` | 重复的 `Host`、HTTP/1.1 上缺失/空的 `Host`、请求体读取失败，或（Dispatcher 模式下）无效的 multipart 请求体、multipart 请求中重复的 `Content-Type`，或 `Content-Type` 及各部分请求头中的重复参数名。 |
| `408` | 请求体停滞超过 `http.keepalive_timeout_secs`。 |
| `413` | 请求体超出 `http.max_body_size_mb` 或 `[http.uploads]` 限制。 |
| `431` | 请求头超过 64 KiB。 |
| `500` | Dispatcher 上传暂存失败、压缩失败、在响应头前释放 Dispatcher exchange，或在响应头前 PHP 发生故障。 |
| `502` | worker 线程池已停止、PHP worker 在发送响应头前退出，或 PHP 发送了低于 `200` 的最终状态码（例如 `101`）。 |
| `503` | 线程池队列满载持续 30 秒、64 MiB 请求体预算已满，或在启动失败退避期间没有就绪的 worker。在 Dispatcher 模式下，该预算还涵盖未读取的 exchange，直到 `$exchange->getRequest()` 运行为止。 |

Classic/Worker 在启动失败退避期间返回的 `503` 响应会省略 `cache-control: private, no-store`，且除非正在排空，否则保持连接打开。针对低于 `200` 的 PHP 状态码返回的 `502` 响应也是如此。

## 提前结束响应 {#finishing-the-response-early}

`rapira_finish_request(): bool` 刷新输出缓冲区并立即发送响应。随后处理函数无需让客户端等待即可执行响应后任务（webhook、审计日志、缓存写入）。Rapira 不提供 php-fpm 的 `fastcgi_finish_request()`，请使用 `rapira_finish_request()` 替代：

```php
<?php

header('Content-Type: text/plain');
echo "Order accepted\n";

rapira_finish_request();

// 在客户端收到响应后运行。
$mailer->sendConfirmation($order);
$metrics->flush();
```

`rapira_finish_request()` 可在 Classic 和 Worker 模式下使用，在 Dispatcher 模式下会抛出 `\Error`（请改为直接终结 exchange）。请参阅 [`rapira.stub.php`](https://github.com/rapira-rs/rapira/blob/main/crates/sapi/rapira.stub.php)。

适用以下三条限制：

- **之后不再输出：**Rapira 会丢弃在 `rapira_finish_request()` 之后打印的任何输出。
- **不增加并发：**worker 在处理函数返回前仍处于占用状态，无法提前接收下一个请求。请将耗时任务移至后台队列。请参阅[进程模型](/zh/docs/process-model)。
- **输出缓冲处理函数失败：**如果 `ob_start()` 回调在 `rapira_finish_request()` 期间失败或调用 `exit()`，Rapira 会抑制兜底输出与响应头，并发送 `500`。执行会向外展开并跳过任何外围 `try`/`catch`，且 Worker 模式会回收该应用实例。
