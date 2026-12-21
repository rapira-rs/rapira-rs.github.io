---
title: 进程模型
description: Rapira 的单进程架构、ZTS PHP worker 线程、线程池大小、回收、看门狗与信号。
---

Rapira 为所有启用的协议运行单个服务器进程。该进程持有监听器、已初始化的 PHP 引擎、pidfile，以及每个启用协议对应的一个线程安全（ZTS）PHP worker 线程池。每个线程池都有一个有界队列和固定数量的 worker 线程。

HTTP 和 [gRPC](/zh/docs/grpc) 各自运行独立的监听器、入口脚本、队列和线程池（`[http.pool]` 和 `[grpc.pool]`）。在 Dispatcher 模式下，每个 worker 线程可持有最多 128 个并发工作单元。gRPC 线程池始终使用 Dispatcher 模式。

当配置了 `[observability]` 时，Rapira 会在同一进程内启动一个专用的非 PHP 线程（`rapira-obs`）。重载不会影响该线程。请参阅[指标和健康检查](/zh/docs/observability)。

此单进程线程模型在 [Classic](/zh/docs/classic)、[Worker](/zh/docs/worker) 和 [Dispatcher](/zh/docs/dispatcher) 模式下完全相同；`http.pool.mode` 仅改变 worker 线程执行 PHP 的方式。请参阅[执行模式](/zh/docs/execution-modes)。

## 服务器与 worker

启动按以下顺序进行：

1. **校验配置。** 无效的键、路径或值会导致启动失败。
2. **绑定监听器。** 端口或套接字冲突会在 PHP 初始化前导致失败。
3. **仅初始化 PHP 一次。** 主线程运行 `MINIT` 并创建共享的 OPcache 内存。
4. **启动 I/O 运行时与 worker 线程。** 每个线程池创建其配置的 PHP worker 线程。

{{< process-diagram server_title="服务器进程" server_sub="主线程 · 信号 · MINIT" io_label="HTTP I/O 分片 (1..=16) / 共享异步 I/O 运行时" queue_label="线程池队列" worker_label="PHP worker 线程" pull_label="拉取" >}}

HTTP 插件运行专用的单线程 I/O 分片（每个 CPU 一个，限制在 `1` 到 `16` 之间）。gRPC 插件和异步客户端插件（例如 `redis` [键值驱动](/zh/docs/kv/)）共享一个多线程 I/O 运行时（每个 CPU 一个线程）。每个 PHP worker 线程从其线程池队列拉取工作单元。

每个 PHP worker 线程都有独立的工作目录和线程本地 `putenv()` 层。所有线程共享进程 ID、文件描述符表、`umask()` 和 `setlocale()`。停机时，主线程在所有 worker 线程汇合（join）后运行 PHP 模块关闭（`MSHUTDOWN`）。

## 线程池管理 {#pool-management}

- **启动失败：**在 Worker 和 Dispatcher 模式下，在接收工作单元前退出会记为一次启动失败。重试延迟从 `500` ms 开始，每次连续失败后翻倍，上限为 `5` 秒。退避期间到达的工作单元不会提前触发启动。当线程池中没有就绪的 worker 时，排队的工作单元会收到 HTTP `503` 或 gRPC `UNAVAILABLE`。任何一次成功启动都会重置失败计数和延迟。
- **启动失败时停止：**`max_boot_failures` 限制连续启动失败次数（默认 `5`；`0` 表示禁用）。如果线程池在服务任何工作单元前达到此上限，服务器会以退出码 `70` 退出。一旦线程池服务过工作单元，失败的 worker 会继续按退避间隔重试，而不会停止服务器。
- **应用回收：**在 Worker 和 Dispatcher 模式下，`max_requests` 限制每个应用实例处理的工作单元数。每个 worker 会在最高 `1.5 × max_requests` 的随机计数后在同一线程上回收应用，以避免多个 worker 同时回收。监听器、连接和排队工作单元保持不变。Classic 模式忽略此键。
- **请求超时看门狗：**`request_terminate_timeout_secs` 为每个工作单元设置墙钟时间上限。到达上限时，看门狗会中断 PHP 并唤醒阻塞的响应写入（原生阻塞 I/O 仍可能继续等待，因此也请设置套接字和数据库超时）。再过 5 秒后，Rapira 会为仍阻塞的 worker 记录一条日志，同时其他 worker 继续提供服务。仅当某个线程池中的所有 worker 在宽限期后仍处于阻塞状态时，Rapira 才以退出码 `124` 退出。
- **看门狗信号（`SIGRTMAX`）：**在支持 `SIGRTMAX` 的平台上，启用的看门狗会在启动时保留该信号。如果主线程阻塞、处理或忽略了 `SIGRTMAX`，启动会失败。请在应用和扩展中保留 `SIGRTMAX` 空闲。macOS 和 Windows 使用 PHP 中断标志，不使用原生唤醒信号。
- **执行计时器（`execution_clock`）：**在支持每线程 PHP 计时器的 Linux 上，`max_execution_time` 默认使用墙钟时间，并在等待任务或响应流空间时暂停。设置 `execution_clock = "cpu"` 可只计算 worker 线程的 CPU 时间，不计入 `sleep()` 和数据库等待。Windows 使用墙钟计时器并忽略 `"cpu"`。在多 worker 线程池中若无法使用每线程计时器，Rapira 会设置 `max_execution_time=0` 和 `max_input_time=-1`，同时 `request_terminate_timeout_secs` 依然有效。

## 线程池大小

`http.pool.workers` 和 `grpc.pool.workers` 默认均为每个可用 CPU 一个 worker 线程（遵循容器 CPU 限制）。在 Classic 和 Worker 模式下，每个 worker 一次处理一个请求。在 Dispatcher 模式下，每个 worker 线程可通过 PHP Fibers 持有最多 128 个并发工作单元。I/O 密集型负载通常能从多于 CPU 核心数的 worker 中受益，而 CPU 密集型负载通常不能。

服务器运行期间 worker 数量保持固定。请通过运行更多 Rapira 实例来水平扩展容量。请参阅[配置](/zh/docs/configuration#http-pool)。

## 信号 {#signals}

在 Linux 和 macOS 上，向 `rapira` 进程发送信号（为脚本设置 `server.pidfile`）。在 Windows 上，`Ctrl-C` 和 `Ctrl-Break` 会触发受控停止（第二次触发会强制以退出码 `130` 退出），且不存在 `SIGUSR1`、`SIGUSR2` 和 `SIGHUP`：

| 信号 | 服务器动作 |
| --- | --- |
| `SIGTERM`、`SIGINT` | 关闭监听器、排空连接并停止 worker。第二个信号强制以退出码 `130` 退出。 |
| `SIGQUIT` | 执行相同的排空与停止操作。第二个 `SIGQUIT` 无效果。 |
| `SIGUSR2`、`SIGHUP` | 在每个线程池的每个 worker 中重载应用。 |
| `SIGUSR1` | 将线程池和 worker 状态写入日志。 |

```bash
kill -USR2 "$(cat /run/rapira.pid)"   # 在每个 worker 中重载应用。
kill -USR1 "$(cat /run/rapira.pid)"   # 记录线程池状态。
kill -TERM "$(cat /run/rapira.pid)"   # 排空连接并停止。
```

### 停止

收到 `SIGTERM`、`SIGINT`、`SIGQUIT`（或 Windows 上的 `Ctrl-C` / `Ctrl-Break`）时，Rapira 会停止接受新连接。它会在 `[server].stop_timeout_secs - 5` 秒内（当超时低于 10 秒时为超时的一半）排空打开的连接。默认 `30` 秒提供 25 秒排空时间和 5 秒 PHP 关闭时间。PHP worker 停止后，Rapira 会在剩余的 `stop_timeout_secs` 时间预算内排空进行中的后台 `Future` 操作、关闭[键值存储](/zh/docs/kv/#logging-and-shutdown)，并刷新缓冲的 [OpenTelemetry](/zh/docs/opentelemetry/#monitoring) span。

如果停止超时到期，Rapira 会立即退出（操作员触发的停止退出码为 `0`，监听器故障后为 `1`）。请参阅[退出码](/zh/docs/cli#exit-codes)。

### 重载会重启应用 {#a-reload-restarts-the-apps}

在 Linux 和 macOS 上，`SIGUSR2` 或 `SIGHUP` 会在每个 worker 线程上回收应用。在重启入口脚本之前，每个 worker 会解析脚本路径中的符号链接，清除 PHP realpath 缓存并进入解析后的目录。监听器、连接和排队工作单元保持打开状态。

除非设置了 `opcache.validate_timestamps = 0`，否则 Classic 模式无需重载即可加载修改后的文件。切换入口脚本路径中的符号链接后，所有模式都需要重载。Worker 和 Dispatcher 模式将代码保留在内存中，因此每次部署后都需要重载。请参阅[生产环境部署](/zh/docs/deployment#zero-downtime-deploys)。

重载会在一个 worker 上执行 `opcache_reset()` 同时让其他 worker 等待，从而即使在 `opcache.validate_timestamps = 0` 时也能加载新代码（`opcache_get_status()['manual_restarts']` 计数递增）。如果设置了 `opcache.restrict_api`，重载不会重置 OPcache；当 `opcache.validate_timestamps = 0` 时，请在每次部署后重启 Rapira。如果同时启用了 `opcache.file_cache` 和 `opcache.validate_timestamps = 0`，请在重载或重启前清空文件缓存目录；请参阅[生产环境部署](/zh/docs/deployment#zero-downtime-deploys)。

Rapira 在停机期间忽略重载信号。

> [!NOTE]
> 重载仅回收 PHP 应用而不重启服务器进程。如果修改了二进制文件、嵌入的 `/app` VFS 应用包、`rapira.toml`、`php.ini`、`grpc.descriptor_set`、`grpc.auth.tokens_file` 或 `opcache.preload` 文件，请重启 Rapira。请参阅[打包应用](/zh/docs/packing#php-ini-opcache)。

如果 PHP 代码调用了 `opcache_reset()` 或 OPcache 缓存已满，OPcache 会安排一次重启，Rapira 会发出警告并重载所有线程池。Rapira 将 `opcache.force_restart_timeout` 默认设为 `0`（可在 `php.ini` 中覆盖）。请保持为 `0`，避免 OPcache 在重启期间终止活动 worker。

### 将状态写入日志

`SIGUSR1` 以 `info` 级别在 `rapira` 目标上记录线程池和 worker 状态：

```text
pool=http workers=4 pending=0 failed_on_full_queue=0 refused=0
pool=http worker=0 state=idle handled=1500 errors=2 recycles=0 last_activity_ms=42100
```

| 状态 | 含义 |
| --- | --- |
| `starting` | 应用尚未启动，或上一次启动失败。 |
| `idle` | 正在等待工作任务。 |
| `active` | 正在处理工作单元。 |
| `draining` | 正在完成当前任务准备停止。 |

`recycles` 统计该 worker 线程上的应用回收次数（来自 `max_requests`、致命错误或重载）。

> [!TIP]
> 由于默认日志级别为 `error`，请在 `[log.targets]` 下设置 `rapira = "info"` 以查看 `SIGUSR1` 状态输出。请参阅[日志](/zh/docs/logging)。

<section class="faq-section">
<details class="faq-item">
<summary>Rapira 是否使用透明大页？</summary>
<div class="faq-answer">

不使用。在 Linux 上，Rapira 会在 PHP 启动前为其进程禁用透明大页，子进程也会继承该设置。`USE_ZEND_ALLOC_HUGE_PAGES=1` 和 `opcache.huge_code_pages` 不会获得透明大页，但可以使用通过 `vm.nr_hugepages` 预留的显式大页。

</div>
</details>
<details class="faq-item">
<summary>Rapira 如何处理打开文件描述符限制？</summary>
<div class="faq-answer">

在 Linux 和 macOS 上，`rapira serve` 和嵌入应用包会在启动时将软限制 `RLIMIT_NOFILE` 提高到接近硬限制。自动提高的上限为 `524288`，且 Rapira 不会降低更高的软限制。`rapira php` 和 `rapira pack` 保留从 shell 继承的限制。在 macOS 上，内核仍会对打开的描述符强制执行 `kern.maxfilesperproc`。当客户端套接字和 PHP worker 需要更多描述符时，请在 systemd 或容器运行时中提高硬限制。

</div>
</details>
<details class="faq-item">
<summary>Rapira 能否在容器中作为 PID 1 运行？</summary>
<div class="faq-answer">

当 PHP 会创建子进程时不能。请使用 `docker run --init` 运行容器，以便 init 进程回收已退出的子进程。

</div>
</details>
</section>
