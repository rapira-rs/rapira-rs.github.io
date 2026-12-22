---
title: 生产环境部署
description: 生产环境 Linux systemd unit 与 Windows 服务配置、配置目录布局、反向代理、零停机重载、JSON 日志、健康检查、指标与 worker 回收。
---

本指南展示如何结合 systemd、反向代理、JSON 日志、健康探针和 worker 回收进行生产环境 Linux 部署。请先按[安装](/zh/docs/intro/installation)安装 Rapira。

容器部署请使用 `ghcr.io/rapira-rs/rapira`（`trixie`、`alpine` 或非 root `distroless` 标签，例如 `php8.6-distroless` 和 `distroless`），配合 `--read-only --tmpfs /tmp:rw,mode=1777`。请始终传入 `--init` 以便 init 进程回收已退出的子进程，并使用容器运行时的重启策略替代 systemd。请参阅 [Docker](/zh/docs/intro/installation#docker)、[Alpine 镜像](/zh/docs/intro/installation#alpine)和 [Distroless 镜像](/zh/docs/intro/installation#distroless)。

## systemd unit

Rapira 直接替代 php-fpm。systemd 直接监控单个 `rapira` 进程，无需单独的进程管理器。

`.deb` 和 `.rpm` 软件包安装 `/usr/bin/rapira` 及其嵌入式 PHP 运行时，不包含服务 unit 或 `php.ini`。请参阅[安装](/zh/docs/intro/installation)。

创建 `/etc/systemd/system/rapira.service`：

```ini
[Unit]
Description=Rapira PHP application server
After=network.target

[Service]
Type=exec
WorkingDirectory=/srv/app
ExecStart=/usr/bin/rapira serve /etc/rapira/rapira.toml
ExecReload=/bin/kill -USR2 $MAINPID
KillMode=mixed
Restart=on-failure
RuntimeDirectory=rapira
Environment=PHPRC=/etc/rapira

[Install]
WantedBy=multi-user.target
```

重新加载 systemd 并启动服务：

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now rapira
```

关键 unit 设置：

- `Type=exec`：Rapira 在前台运行，因此 `$MAINPID` 即服务器进程。
- `ExecReload`：`systemctl reload rapira` 发送 `SIGUSR2` 执行零停机重载。
- `KillMode=mixed`：仅向 Rapira 发送 `SIGTERM`，使 `proc_open()` 子进程在排空期间继续运行，然后在 Rapira 退出或 `TimeoutStopSec` 到期后发送 `SIGKILL`。
- `Restart=on-failure`：仅在崩溃后重启，正常停止后不重启。
- `RuntimeDirectory=rapira`：启动时创建 `/run/rapira` 并在停止时删除（下文用于存放 pidfile 和 Unix 套接字）。
- `Environment=PHPRC`：将 PHP 指向 `/etc/rapira/php.ini`。

请在 unit 上设置 `MemoryMax=` 和 `CPUQuota=`（或容器限制）以约束服务器资源。

所有监听器、客户端套接字和 ZTS PHP worker 共享同一个进程文件描述符表。Rapira 在启动时将软限制 `RLIMIT_NOFILE` 提高到接近硬限制，最高为 `524288`。要支持更高的并发，请在 systemd 中设置 `LimitNOFILE=`，或在容器中使用 `--ulimit nofile=` 提高硬限制。

> [!TIP]
> **以非 root 用户运行**
>
> 在 `[Service]` 下设置 `User=` 和 `Group=`。systemd 会将 `/run/rapira/`（`RuntimeDirectory`）的所有权授予该用户，使其无需 `/run` 写权限即可创建 pidfile 和 Unix 套接字。

要在同一台主机上运行多个应用，请使用带 `RuntimeDirectory=rapira-%i` 的模板 unit（例如 `rapira@.service`）。为每个实例分配独立的配置文件、监听地址以及用于套接字和 pidfile 的 `/run/rapira-<instance>/` 路径。

## Windows 服务 {#windows-service}

在 Windows 上，Rapira 在前台运行，并响应 `Ctrl-C` 和 `Ctrl-Break` 控制台控制事件停止。使用 [WinSW](https://github.com/winsw/winsw) 等 Windows 服务包装器将 `rapira.exe serve` 作为 Windows 服务运行。

在服务命令中传入 `rapira.toml` 的绝对路径。配置包装器在停机期间发送控制台控制事件。将服务停止超时设置为大于 `[server].stop_timeout_secs`，以便 Rapira 完成连接排空和 PHP 关闭。

Windows 不存在重载信号，因此部署新代码或配置时请重启服务。Windows 上的监听器仅接受 TCP 地址（`host:port` 或 `:port`）。

## 配置路径

这种布局将 `rapira.toml` 和 `php.ini` 放在 `/etc/rapira/` 中，并设置 `PHPRC=/etc/rapira`。未打包的 `rapira` 二进制文件没有编译期内置配置路径；请将任意文件传给 `rapira serve` 并设置 `PHPRC` 让 PHP 找到 `php.ini`。如需将配置与代码嵌入单个可执行文件，请参阅[打包应用](/zh/docs/packing)。

Rapira 在没有 `php.ini` 时也能运行，并默认将 PHP 错误写入日志而不是打印在响应中。创建 `/etc/rapira/php.ini` 以配置 OPcache、`memory_limit` 或时区。在 PHP 8.4 上，请通过 `zend_extension` 加载 `opcache.so`（PHP 8.5 和 PHP 8.6 将 OPcache 内置在 `libphp` 中；请参阅 [php.ini](/zh/docs/intro/installation#php-ini)）。

相对路径（`entrypoint`、`server.pidfile`、相对 `unix:` 套接字）以包含 `rapira.toml` 的目录为基准解析。当 `rapira.toml` 位于应用目录外的 `/etc/rapira/` 中时，请使用绝对路径的 `entrypoint`。

每个 Classic 请求以及每个 Worker 或 Dispatcher 应用实例都在解析后的入口脚本目录中启动，PHP 文件操作使用该线程本地目录。不带 `$cwd` 调用 `proc_open()` 会在 systemd 的 `WorkingDirectory=` 中启动子进程；传入 `getcwd()` 作为 `$cwd` 可使用应用目录。请参阅[配置](/zh/docs/configuration)。

## 反向代理

Rapira 仅接受明文 HTTP，不终结 TLS。请在 Rapira 前通过环回地址或 Unix 套接字部署 [TLS 终止代理](https://en.wikipedia.org/wiki/TLS_termination_proxy)（nginx、Caddy、HAProxy 或云负载均衡器）：

```toml
[http]
listen = "127.0.0.1:8000"
# listen = "unix:/run/rapira/rapira.sock"
```

Rapira 在检查套接字路径和启动监听器时锁定 `<socket>.rapira-lock`。本例中的锁文件为 `/run/rapira/rapira.sock.rapira-lock`。监听器启动后，Rapira 释放锁。两次启动之间请保留该文件。

Rapira 使用 `0666` 模式创建 Unix 套接字。请通过目录权限限制访问：设置 `RuntimeDirectoryMode=0750`，并将 `Group=` 设为包含代理用户的组。启动时，Rapira 仅在已有路径为非活跃 Unix 套接字时才将其移除，同时保留普通文件、符号链接和活跃监听器。

请使用带连字符的代理请求头（例如 `X-Forwarded-For`），切勿使用下划线（`X_Forwarded_For`）。在 Classic 和 Worker 模式下，Rapira 会剔除名称中包含 ASCII 字母、数字和连字符以外字符的请求头。请参阅[请求头名称与 `$_SERVER` 键](/zh/docs/http)。

可使用[静态文件中间件](/zh/docs/static-files)、反向代理或 CDN 提供静态文件。

## 零停机部署 {#zero-downtime-deploys}

部署新代码，然后重载 Rapira：

```bash
sudo systemctl reload rapira
```

`SIGUSR2` 会在不关闭监听器或丢弃请求的情况下就地回收每个应用实例。请参阅[重载会重启应用](/zh/docs/process-model#a-reload-restarts-the-apps)。

如果不使用 systemd，请在已存在的目录中配置 `server.pidfile`（目录缺失会导致启动失败），然后直接发送 `SIGUSR2`：

```toml
[server]
pidfile = "/run/rapira/rapira.pid"
stop_timeout_secs = 30
```

```bash
kill -USR2 "$(cat /run/rapira/rapira.pid)"
```

Rapira 在启动 PHP 前锁定 PID 文件并清除旧内容。第二个服务器无法使用同一个已锁定的文件启动。在 Windows 上，Rapira 以只读共享模式打开 PID 文件，使其他工具可以读取 PID，同时阻止并发写入、删除和替换。PHP 启动完成前，文件为空。随后 Rapira 写入自己的 PID。

Rapira 在正常停机以及宿主直接退出（`70`、`101`、`124`、`130`）时移除自己的 PID 文件。在 Linux 和 macOS 上，如果你替换了该文件，Rapira 会保留新文件。发生 `SIGKILL`、Windows 上的外部强制终止、崩溃或断电后，下次启动会清除并复用已解锁的文件。

`stop_timeout_secs`（默认 `30` 秒）限制总停机时间（排空占用 `stop_timeout_secs - 5` 秒，低于 `10` 秒时占用一半）。请将 systemd 的 `TimeoutStopSec` 设得高于 `stop_timeout_secs`。

对于使用符号链接的发布目录，请先切换符号链接再立即重载。worker 会解析新目标并更新工作目录和默认 sendfile 根目录，同时在设置 `opcache.validate_timestamps = 0` 时重置 OPcache（除非设置了 `opcache.file_cache` 或 `opcache.restrict_api`）。在重载执行前，因其他原因（如 `max_requests`）回收的 worker 会以新版本启动。在重载完成前，线程池会短暂同时运行两个版本。

> [!WARNING]
> **哪些内容不会随重载生效**
>
> 重载仅回收 PHP 应用而不重启服务器进程。修改以下任意内容后请重启 Rapira：
>
> - `rapira` 二进制文件、嵌入的 `/app` VFS 应用包、`rapira.toml`、`php.ini` 或 `OTEL_*` 环境变量。编辑 unit 中的 `Environment=` 行后，请先运行 `sudo systemctl daemon-reload`，再运行 `sudo systemctl restart rapira`。
> - `grpc.descriptor_set`（文件或 URL）、`[grpc.auth]` 令牌文件或 `opcache.preload` 脚本。
> - 设置了 `opcache.validate_timestamps = 0` 且启用了 `opcache.restrict_api` 时的 PHP 代码。
> - 设置了 `opcache.validate_timestamps = 0` 且启用了 `opcache.file_cache` 时的 PHP 代码。请在重载或重启前清空文件缓存目录，或将每次发布部署到新目录中。

## 日志

Rapira 将日志写入 **stderr**，systemd 会将其收集到 journald。生产环境请使用 JSON 格式：

```toml
[log]
level = "info"
format = "json"
```

每行是一个 JSON 对象（RFC 3339 UTC `timestamp`、`level`、`target`、`fields`），换行符已转义：

```bash
journalctl -u rapira -f
```

使用日志收集器读取 journal，或直接将 Rapira 的 stderr 发送到收集器。请参阅[日志](/zh/docs/logging)。

## 健康检查与指标

启用 `[observability]` 在独立的非 PHP 线程上暴露 `/livez`、`/readyz` 和 Prometheus `/metrics`：

```toml
[observability]
listen = "127.0.0.1:9180"

[observability.metrics]

[observability.probes]
```

由于 `[observability]` 不带身份验证或 TLS，请将其绑定到环回地址或 Unix 套接字。请参阅[指标和健康检查](/zh/docs/observability)。

## OpenTelemetry 链路追踪

在 `rapira.toml` 中启用 `[otel]`，无需加载厂商 `.so` 扩展即可通过 OTLP 导出宿主与 PHP span：

```toml
[otel]
endpoint = "https://otlp-collector.example.com"
protocol = "http/protobuf"
service_name = "orders-api"
```

在 systemd unit 中传入比例采样和压缩配置。请从权限为 `0600` 的环境文件（`EnvironmentFile=`）加载提供商 API 密钥，以防本地用户通过 `systemctl show` 读取密钥：

```ini
EnvironmentFile=/etc/rapira/otel.env
Environment=OTEL_TRACES_SAMPLER=parentbased_traceidratio
Environment=OTEL_TRACES_SAMPLER_ARG=0.1
Environment=OTEL_EXPORTER_OTLP_COMPRESSION=gzip
```

将 `OTEL_EXPORTER_OTLP_HEADERS=api-key=...` 写入模式为 `0600` 的 `/etc/rapira/otel.env` 文件中。编辑 unit 文件后，请先运行 `sudo systemctl daemon-reload`，再运行 `sudo systemctl restart rapira`。

关于提供商端点、W3C 链路追踪上下文传播以及 PHP span 导出 API，请参阅 [OpenTelemetry](/zh/docs/opentelemetry/)。

## 回收与请求超时

在 [Worker 和 Dispatcher 模式](/zh/docs/execution-modes)下，在 `[http.pool]` 和 `[grpc.pool]` 中设置回收和看门狗限制：

```toml
[http.pool]
max_requests = 500
request_terminate_timeout_secs = 30
```

`max_requests` 在随机计数（最高 `1.5 × max_requests`）后回收每个应用实例，以在不丢弃请求的前提下释放泄漏的 PHP 内存。它不会释放原生 C 或扩展泄漏，且 Classic 模式会忽略它。`request_terminate_timeout_secs` 会中断卡住的 PHP 工作单元，若所有 worker 在 5 秒宽限期后仍处于阻塞状态则以 `124` 退出。

在 `php.ini` 中设置 `memory_limit`，同时为 Rapira 进程设置容器或 systemd 内存限制。请参阅[进程模型](/zh/docs/process-model)。
