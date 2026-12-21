---
title: 日志
description: Rapira 日志级别、按目标覆盖、PHP 诊断信息、应用日志记录、格式及 RUST_LOG。
---

Rapira 将所有日志记录写入 stderr：服务器事件、线程池状态、HTTP 和 gRPC 事件、PHP 诊断信息以及应用消息。当 `php.ini` 中的 `error_log` 为空（默认）时，PHP 会将诊断信息路由到此日志。

默认级别为 `error`。修改 `rapira.toml` 中的 `[log]` 或设置 `RUST_LOG` 以调整详细程度。

## 级别与格式

在 `rapira.toml` 的 `[log]` 下配置 stderr 日志：

```toml
[log]
level = "error"   # error、warn、info、debug 或 trace。默认：error。
format = "plain"  # plain 或 json。默认：plain。
```

`level` 设置所有目标的最低日志级别（`error` 最安静，`trace` 记录所有日志）。`format` 选择可读的终端文本行或每行一个 JSON 对象。请参阅[配置](/zh/docs/configuration)。

## 按目标覆盖 {#per-target-overrides}

`[log.targets]` 为特定目标覆盖全局 `level`：

```toml
[log]
level = "error"

[log.targets]
php = "debug"
http = "warn"
```

键**按前缀**匹配，因此 `h2` 也会匹配 `h2::codec` 和 `h2::proto`。

| 目标 | 覆盖范围 |
| --- | --- |
| `rapira` | 服务器启动、`SIGUSR1` 线程池状态、worker 生命周期、看门狗超时、未等待的 `Future` 失败、停机 |
| `http` | HTTP 监听器、请求头处理、静态文件、停机 |
| `grpc` | gRPC 监听器、传输故障、停机 |
| `net` | 监听器的 accept 循环和 accept 错误（`EMFILE` 和 `ENFILE` 记录为 `error`，持续发生时每 5 秒记录一次；其他临时错误记录为 `warn`） |
| `observability` | [指标与探针监听器](/zh/docs/observability)：监听器、排空、故障 |
| `otel` | [OpenTelemetry](/zh/docs/opentelemetry/#monitoring)：无效 PHP span ID 警告与停机刷新警告 |
| `kv` | [键值存储](/zh/docs/kv/#logging-and-shutdown)：存储启动、Sentinel 刷新警告与停机警告 |
| `php` | 来自 PHP 的输出与诊断信息 |
| `app` | 通过 `\Rapira\log()` 写入的应用记录 |

Rapira 不写入按请求记录的访问日志。依赖库会在各自 Rust 模块路径下发出日志记录，且同样适用前缀匹配规则。

## PHP 诊断信息

Rapira 将 PHP 诊断信息映射到 `php` 目标：

| 诊断信息 | 级别 |
| --- | --- |
| 致命错误：`E_ERROR`、`E_PARSE`、`E_CORE_ERROR`、`E_COMPILE_ERROR`、`E_USER_ERROR`、`E_RECOVERABLE_ERROR` | `error` |
| 警告：`E_WARNING`、`E_CORE_WARNING`、`E_COMPILE_WARNING`、`E_USER_WARNING` | `warn` |
| 提示：`E_NOTICE`、`E_USER_NOTICE` | `info` |
| 弃用：`E_DEPRECATED`、`E_USER_DEPRECATED` | `debug` |

弃用使用 `debug` 级别，以免第三方库弃用信息淹没警告和错误。

当 [`error_reporting`](https://www.php.net/manual/en/function.error-reporting.php) 屏蔽某条诊断信息时，Rapira 会将其降级为 `trace`：

```php
<?php
error_reporting(E_ALL & ~E_DEPRECATED & ~E_USER_DEPRECATED);
```

设置 `level = "trace"` 可记录被屏蔽的诊断信息。如果 PHP 未自行记录诊断信息，Worker 模式会在启动后、每次请求后以及退出时记录最后一条；Dispatcher 模式仅在入口脚本退出时检查；Classic 模式不记录被屏蔽的诊断信息。

即使在 `error_reporting(0)` 下，致命错误依然保持 `error` 级别。`E_CORE_ERROR` 和 `E_CORE_WARNING` 也会忽略脚本掩码，因为 PHP 在脚本运行前就会触发它们。

> [!NOTE]
> Rapira 默认设置 `display_errors = 0` 和 `log_errors = 1`，使 PHP 将诊断信息发送到日志而不是 HTTP 响应。`php.ini` 中的设置会覆盖这两个默认值。

HTTP 响应之外的 PHP 输出（例如 Worker 启动阶段的 `echo` 或 [Dispatcher 模式](/zh/docs/dispatcher)下的任何 `echo`）会以 `info` 级别记入 `php` 目标。在 `[log.targets]` 下设置 `php = "info"` 可显示它们。

## 应用日志

`\Rapira\log()` 在所有执行模式下向 `app` 目标写入记录，参数包括消息文本、可选的 `\Rapira\LogLevel`（默认 `Info`）以及可选的上下文数组：

```php
<?php

\Rapira\log('order placed');
\Rapira\log('payment declined', \Rapira\LogLevel::Warning);
\Rapira\log('cache miss', \Rapira\LogLevel::Debug, ['key' => 'user:42', 'ttl' => 300]);
```

| `LogLevel` 枚举值 | 记录级别 |
| --- | --- |
| `Error` | `error` |
| `Warning` | `warn` |
| `Info` | `info` |
| `Debug` | `debug` |
| `Trace` | `trace` |

由于默认级别为 `error`，请在 `[log.targets]` 下设置 `app = "info"` 以记录 `Info` 调用。

Rapira 将上下文数组编码为 `context` 字段中的 JSON 文本。在 JSON 日志输出中，`fields.context` 是一个 JSON 字符串，如有需要请在日志收集器中解析它：

```php
<?php

\Rapira\log('checkout failed', \Rapira\LogLevel::Error, [
    'order' => 41,
    'totals' => ['net' => 1250, 'tax' => 250],
]);
```

由于 `json_encode()` 会将 `Throwable` 转为 `{}`，Rapira 会自动展开顶层的 `Throwable` 值。展开后的对象包含类名、消息、错误码、文件、行号以及最多四层不带栈跟踪的 `previous` 异常。嵌套的 `Throwable` 值仍编码为 `{}`：

```php
<?php

try {
    $gateway->charge($order);
} catch (\Throwable $e) {
    \Rapira\log('charge failed', \Rapira\LogLevel::Error, ['exception' => $e]);
}
```

`\Rapira\log()` 从不抛出异常。如果某个值的 `jsonSerialize()` 抛出异常，Rapira 会为该键写入 `null` 并保留其余部分。

## 格式

将 stderr 重定向到文件或由服务管理器收集。请参阅[生产环境部署](/zh/docs/deployment)。

**`plain`** 打印带时间戳、级别、目标和消息的可读行：

```text
2026-07-30T09:12:34.567890Z ERROR php: …
```

仅当 stderr 是终端时才输出颜色。将 [`NO_COLOR`](https://no-color.org/) 设为任意非空值可禁用颜色。

**`json`** 每行打印一个无颜色的 JSON 对象，包含 RFC 3339 UTC 微秒级 `timestamp`、`level`、`target` 和 `fields`：

```text
{"timestamp":…,"level":"ERROR","fields":{"message":…},"target":…}
```

Rapira 会转义消息中的换行符（例如 PHP 栈跟踪），使每条记录始终保持为单行。

## `RUST_LOG`

设置 `RUST_LOG` 可在不编辑 `rapira.toml` 的情况下覆盖日志过滤器：

{{< code-group >}}
{{< code-tab label="Linux / macOS" >}}
```bash
RUST_LOG=info rapira serve rapira.toml
RUST_LOG=error,rapira=debug,php=info rapira serve rapira.toml
RUST_LOG=warn,rapira=trace,http=debug rapira serve rapira.toml
```
{{< /code-tab >}}
{{< code-tab label="Windows" >}}
```powershell
$env:RUST_LOG = "info"
rapira serve rapira.toml

$env:RUST_LOG = "error,rapira=debug,php=info"
rapira serve rapira.toml

Remove-Item Env:RUST_LOG
```
{{< /code-tab >}}
{{< /code-group >}}

在 `RUST_LOG` 中省略的目标不会发出任何日志。例如，`RUST_LOG=php=info` 会隐藏 `rapira` 和 `http` 错误；请添加裸兜底级别（如 `error,php=info`）以保留其他目标。

> [!WARNING]
> 非空的 `RUST_LOG` 会完全**替换** `level` 和 `[log.targets]`（不影响 `format`）。取消设置 `RUST_LOG` 或将其设为空值即可恢复 `rapira.toml` 中的过滤器。

<section class="faq-section">
<details class="faq-item">
<summary>Rapira 如何序列化大型或非 UTF-8 的日志上下文？</summary>
<div class="faq-answer">

Rapira 会先规范化上下文数组的私有副本而不修改调用方数据，随后使用 `JSON_PARTIAL_OUTPUT_ON_ERROR` 进行编码。资源句柄、无效 UTF-8 字符串、`NAN`、`INF`、`-INF`、纯枚举（pure enum）、循环引用以及嵌套过深的值会变为 `null`。其他键保持完整。Rapira 不会截断数组或字符串，因此请记录标识符而非大型对象。

</div>
</details>
</section>
