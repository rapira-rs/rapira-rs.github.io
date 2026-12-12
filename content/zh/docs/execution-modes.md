---
title: 执行模式
description: "Classic、Worker 和 Dispatcher 模式的行为、选择与运行时识别。"
---

HTTP 线程池使用三种执行模式之一运行 PHP。[gRPC 线程池](/zh/docs/grpc)始终使用 Dispatcher 模式。

| 模式 | 行为 |
| --- | --- |
| [Classic](/zh/docs/classic) | 每次在新的 PHP 请求中运行入口脚本，与 php-fpm 相同。 |
| [Worker](/zh/docs/worker) | 初始化应用一次，并在循环中处理请求，同时重新填充 PHP 超全局变量。 |
| [Dispatcher](/zh/docs/dispatcher) | 初始化应用一次，并通过 API 调用将每个请求作为对象传递。 |

这些模式名称是 `http.pool.mode` 的取值，也是 `Rapira\Mode` 枚举的成员。Classic 在每次请求后清除应用状态；Worker 和 Dispatcher 在多次请求之间保留同一个已初始化的应用。

## Classic

Rapira 每次在新的 PHP 请求中运行入口脚本，重新填充超全局变量，发送响应并清除请求状态。持久连接和扩展状态会保留在 worker 线程上。现有的 php-fpm 应用无需修改代码即可运行，且 PHP 直接嵌入在服务器进程中，不通过 FastCGI 通信。请参阅 [Classic 模式](/zh/docs/classic)。

## Worker

Worker 模式使用与 Classic 模式相同的超全局变量和输出函数（`echo`、`header()`）。入口脚本初始化应用一次并在循环中等待。对于每个请求，Rapira 重新填充超全局变量并调用处理函数。

每个应用实例仅在启动时初始化一次，而不是每次请求都初始化，从而降低了请求延迟。静态属性、单例和全局状态会在请求之间保留。设置 [`http.pool.max_requests`](/zh/docs/configuration#http-pool) 可定期回收应用实例并限制内存泄漏的影响。请参阅 [Worker 模式](/zh/docs/worker)和 [HTTP](/zh/docs/http)。

## Dispatcher

在 Dispatcher 模式下，入口脚本通过 `\Rapira\get_dispatcher()->receive()` 获取每个工作单元。HTTP 线程池传递 `Rapira\Http\Exchange` 对象（封装了 `Rapira\Http\Request` 和响应方法）；gRPC 线程池传递 `Rapira\Grpc\UnaryCall` 或 `Rapira\Grpc\ServerStreamingCall` 对象。

Rapira 在此模式下不填充超全局变量。读取超全局变量的代码需要 Worker 模式或适配器。来自 `echo` 的 PHP 输出不会发往客户端，而是以 `info` 级别写入 `php` 日志目标。

使用 `tryReceive()` 拉取任务时，Dispatcher 模式下的单个 worker 线程可通过 PHP Fibers 持有最多 128 个并发工作单元。调用 `receive()` 会在等待时阻塞 worker 线程。在已打开 128 个单元时，`tryReceive()` 返回 `null`，`receive(0)` 抛出 `Rapira\Exception\TimeoutException`，而带有非零超时的 `receive()` 会抛出 `\Error`。如需增加并行 worker 线程数，请增大 `http.pool.workers` 或 `grpc.pool.workers`。请参阅 [Dispatcher 模式](/zh/docs/dispatcher)和 [gRPC](/zh/docs/grpc)。

## 第一个请求之前的 `$_SERVER` {#server-before-the-first-request}

在 Worker 和 Dispatcher 模式下，入口脚本会在第一个请求到来之前启动。启动时，Rapira 会按 PHP CLI 执行 `php entrypoint.php` 的方式填充 `$_SERVER`：

| 键 | 值 |
| --- | --- |
| 线程池和进程环境变量 | 来自 [`[http.pool.env]`](/zh/docs/configuration#http-pool-env)、`[grpc.pool.env]` 或启动环境的值 |
| `PHP_SELF`、`SCRIPT_NAME`、`SCRIPT_FILENAME`、`PATH_TRANSLATED` | 入口脚本的绝对路径 |
| `DOCUMENT_ROOT` | 空字符串 |
| `REQUEST_TIME`、`REQUEST_TIME_FLOAT` | 入口脚本启动时间 |
| `argv` | 包含入口脚本绝对路径的列表 |
| `argc` | `1` |

当 `variables_order` 包含 `S` 时，`$_SERVER` 接收环境变量；只有当 `variables_order` 包含 `E` 时，`$_ENV` 才接收环境变量（生产环境配置 `GPCS` 不含 `E`）。入口脚本路径会替换同名的环境变量，例如 `SCRIPT_FILENAME`。`$argv` 和 `$argc` 与 `$_SERVER` 一致。

在 Dispatcher 模式下，`$_SERVER` 会保留这些启动值直到入口脚本重启，请求数据保存在请求对象上。在 Worker 模式下，Rapira 为每个请求使用 [`[http.pool.env]`](/zh/docs/configuration#http-pool-env) 条目和请求数据重新填充 `$_SERVER`；请求变量会覆盖同名线程池条目，`SCRIPT_NAME` 保存 `/<entry-script>`。在 Classic 模式下，每个请求的 `$_SERVER` 也只包含 [`[http.pool.env]`](/zh/docs/configuration#http-pool-env) 条目，不包含其他进程环境变量。

## 在运行时读取模式 {#reading-the-mode-at-runtime}

`\Rapira\get_mode()` 以 `Rapira\Mode` 枚举成员（`Classic`、`Worker` 或 `Dispatcher`）返回线程池模式。它不接受参数，也不会抛出异常。Rapira 在启动时读取一次模式并忽略重载，因此更改模式需要重启服务器。

```php
<?php
// entry.php

use Rapira\Mode;

$app = require __DIR__ . '/bootstrap.php';

match (\Rapira\get_mode()) {
    Mode::Classic => $app->handleOnce(),
    Mode::Worker => $app->runWorkerLoop(),
    Mode::Dispatcher => $app->runDispatcherLoop(),
};
```

## 模式选择

`[http.pool]` 中的 `mode` 键选择 HTTP 模式（默认 `"dispatcher"`）。请在 `rapira.toml` 中显式设置它：

```toml
[http]
listen = "127.0.0.1:8000"

[http.pool]
entrypoint = "public/index.php"
mode = "classic"                      # "classic"、"worker" 或 "dispatcher"。默认："dispatcher"。
```

```sh
rapira serve rapira.toml
```

HTTP 线程池支持全部三种模式。gRPC 线程池仅支持 `"dispatcher"`，并在启动时拒绝其他值。

在 Worker 和 Dispatcher 模式下，入口脚本必须循环处理传入的请求。如果普通的 php-fpm 脚本在接收请求前退出，Rapira 会记为一次启动失败。请参阅[线程池管理](/zh/docs/process-model#pool-management)。

当全局状态不能在请求之间保留时，请使用 Classic。当应用读取超全局变量且能彻底重置请求状态时，请使用 Worker（请参阅[框架集成](/zh/docs/frameworks/)）。单个模式作用于整个线程池；HTTP 和 gRPC 线程池可以在同一台服务器中使用不同模式。请在单独的 Classic 实例中运行不兼容的 HTTP 路由。

> [!TIP]
> 从 php-fpm 迁移时可先使用 Classic 模式。确认应用能在请求之间彻底重置请求状态后，再切换到 Worker 模式。
