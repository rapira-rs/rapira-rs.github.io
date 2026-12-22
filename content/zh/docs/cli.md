---
title: 命令行
description: "rapira serve、rapira pack 和 rapira php 命令、--extract-dir、相对路径、停止信号与退出码。"
---

`rapira` 可执行文件提供三个子命令：

```sh
rapira serve <CONFIG>
rapira pack <APP_DIR> -o <PATH>
rapira php [-c PATH] [-n] [-d KEY[=VAL]] <SCRIPT> [ARGS]...
```

`rapira serve` 加载 `CONFIG`、准备插件、启动 PHP 并在前台处理请求。`CONFIG` 是必填的配置文件路径（任意文件名均可；本文档均使用 `rapira.toml`）。

`rapira pack` 将 PHP 应用目录及其 `rapira.toml` 嵌入到单个独立可执行文件中。不带参数运行打包后的可执行文件会从内存中的 `/app` VFS 提供该应用包服务；传入 `--extract-dir <DIR>` 或设置 `RAPIRA_EXTRACT_DIR` 则将其提取到磁盘并运行。请参阅[打包应用](/zh/docs/packing)。

`rapira php` 以 CLI 模式（`PHP_SAPI === "cli"`）运行 PHP 脚本，该命令在 Rapira v0.12.0 及更高版本中可用。请参阅[运行 PHP CLI 命令](/zh/docs/cli/#php-cli)。

不带参数运行未打包的 `rapira` 二进制文件可打印用法帮助。运行 `rapira serve --help`、`rapira pack --help` 或 `rapira php --help` 可查看子命令帮助。运行 `rapira --version` 可查看已安装版本。

`rapira serve` 不接受配置标志；请在 `rapira.toml` 中设置执行模式、worker 数量和监听地址。`RUST_LOG` 和 `NO_COLOR` 会覆盖 stderr 日志设置，`PHPRC` 和 `PHP_INI_SCAN_DIR` 控制 `php.ini` 查找，而 `OTEL_*` 变量用于配置 [OpenTelemetry](/zh/docs/opentelemetry/#configuration)。请参阅[配置](/zh/docs/configuration)。

## 运行 PHP CLI 命令 {#php-cli}

使用 Rapira 提供 HTTP 和 gRPC 服务无需在主机上安装 `php` 二进制文件。Rapira 在静态二进制文件中嵌入 `libphp`，或在软件包、归档文件和 Docker 镜像中随附它。

`rapira php` 在 Rapira v0.12.0 及更高版本中可用，直接通过 `libphp` 运行 Symfony `bin/console`、Laravel `artisan` 和 PHP 脚本。它将 `PHP_SAPI` 设为 `"cli"`、转发 `$argv` 和 `$argc`、保持工作目录不变，并跳过 `#!` shebang 行。它默认设置 `max_execution_time=0` 和 `opcache.enable_cli=1`，并将错误和无缓冲输出写入 `stderr` 和 `stdout`。

请将 `-c`、`-n` 和 `-d` 选项放在 `<SCRIPT>` 之前。`<SCRIPT>` 之后的参数会原样传递给 PHP 的 `$argv`。

```sh
rapira php bin/console cache:warmup
rapira php artisan migrate --force
rapira php -n -d memory_limit=512M script.php --flag
```

`rapira php` 支持以下选项：

- `-c <PATH>`：`php.ini` 文件或目录的路径。
- `-n`：忽略 `php.ini` 文件和额外的 `.ini` 扫描目录。
- `-d <KEY[=VAL]>`：设置 INI 指令（`key=val`，或仅传 `key` 表示 `1`）。

`rapira php` 仅运行经典 PHP 脚本，不会注册 `Rapira\Http\*` 和 `Rapira\Grpc\*` 等服务器插件类。服务器插件类仅在 `rapira serve` 中可用。stderr 日志默认级别为 `warn`，并遵循 `RUST_LOG`。CLI 运行禁用 OpenTelemetry 追踪，因此 Rapira 会忽略主机的 `OTEL_*` 变量，且 `\Rapira\OpenTelemetry\export_span()` 不执行任何操作。脚本启动后，在 Linux 和 macOS 上发送 `SIGINT`、`SIGTERM`、`SIGQUIT` 或 `SIGHUP` 会以退出码 `128 + signal` 立即终止 `rapira php`。在 Windows 上，按下 `Ctrl-C` 或 `Ctrl-Break` 会以退出码 `130` 立即停止 `rapira php`。

像 Composer 这类从 `PATH` 启动独立 `php` 二进制文件的工具，可在标准 Docker 镜像中使用 `/usr/local/bin/php`，或使用主机 `php` 二进制文件。标准镜像不包含 Composer、`unzip` 和 PHP `zip` 扩展。使用 `COPY --from=composer:2 /usr/bin/composer /usr/local/bin/composer` 添加 Composer 时，请安装 `unzip`，因为 PHP 的 `ZipArchive`（`zip` 扩展）不会保留符号链接或可执行权限。在 Distroless 构建中，请在 builder 阶段运行 Composer。在运行时镜像中，请使用 `rapira php` 运行迁移和控制台任务。

`trixie` 和 `alpine` 镜像包含相同 PHP 版本和随附扩展的 `/usr/local/bin/php`。在 Distroless 部署中，请在 Debian `trixie` builder 阶段运行构建命令（`composer install`、`cache:warmup`、`config:cache`）。

## 相对路径

`rapira.toml` 中的相对路径以配置文件所在目录为基准，而不是当前工作目录。完整键列表请参阅[相对路径](/zh/docs/configuration#relative-paths)。

## 示例

以下 `rapira.toml` 以 Dispatcher 模式（默认模式）提供 HTTP 服务：

```toml
[http]
listen = "127.0.0.1:8000"

[http.pool]
entrypoint = "app/dispatcher.php"
```

在 `[http.pool]` 中设置 `mode = "worker"` 或 `mode = "classic"` 可选择其他模式。请参阅[执行模式](/zh/docs/execution-modes)。

启动服务器：

```sh
rapira serve rapira.toml
```

发送请求：

{{< code-group >}}
{{< code-tab label="Linux / macOS" >}}
```bash
curl http://127.0.0.1:8000/
```
{{< /code-tab >}}
{{< code-tab label="Windows" >}}
```powershell
curl.exe http://127.0.0.1:8000/
```
{{< /code-tab >}}
{{< /code-group >}}

Classic 和 Worker 入口脚本请参阅[快速开始](/zh/docs/intro/quickstart)，Dispatcher 脚本请参阅 [Dispatcher 模式](/zh/docs/dispatcher)（或 [`examples/`](https://github.com/rapira-rs/rapira/tree/main/examples) 中的 `dispatcher-sync.php`）。

## 停止服务器

在 Linux 和 macOS 上，第一个 `SIGTERM`、`SIGINT` 或 `SIGQUIT` 会触发受控停止。在 Windows 上，`Ctrl-C` 和 `Ctrl-Break` 会触发相同的停止流程。Rapira 关闭监听器、排空已打开的连接，并在 `[server].stop_timeout_secs` 时间内关闭 PHP。

排空期间收到第二个 `SIGTERM` 或 `SIGINT`（或在 Windows 上再次按下 `Ctrl-C` / `Ctrl-Break`）会强制以退出码 `130` 立即退出。请参阅[信号](/zh/docs/process-model#signals)。

## 退出码 {#exit-codes}

| 退出码 | 含义 |
| --- | --- |
| `0` | 正常停止，或 `rapira php` 脚本以 `0` 退出。`--help`、`--version` 以及不带参数的未打包 `rapira` 也以 `0` 退出。 |
| `1` | 启动或运行时故障，输出到 stderr。示例：`rapira.toml` 或 PHP 脚本不可读、配置无效、绑定错误、PHP 或 `SIGRTMAX` 设置错误、监听器故障、无效的 `--extract-dir`，或在 PHP 8.4 上不带 `--extract-dir` 使用 VFS。 |
| `2` | 无效的命令行参数，例如未知选项或缺少 `CONFIG` 或 `SCRIPT`。 |
| `70` | 常驻 worker 在其线程池服务任何工作单元前达到 `max_boot_failures`。 |
| `101` | PHP worker 线程发生 panic。 |
| `124` | 某个线程池中的所有 worker 在超过 `request_terminate_timeout_secs` 后的 5 秒看门狗宽限期过后仍处于阻塞状态。 |
| `130` | 停机期间收到第二个 `SIGTERM` 或 `SIGINT`（或 Windows 上的 `Ctrl-C` / `Ctrl-Break`）强制退出，或 Windows 上的 `Ctrl-C` / `Ctrl-Break` 停止了 `rapira php`。 |
| `255` | 在 `rapira php` 中，未捕获的 PHP 异常、致命错误、解析错误，或在已关闭的输出管道上中止写入。 |

`rapira php` 命令返回其 PHP 退出状态的低字节（`0` 到 `255`）。在 Linux 和 macOS 上，信号 `SIGINT`、`SIGTERM`、`SIGQUIT` 和 `SIGHUP` 会以退出码 `128 + signal` 退出。在 Windows 上，`Ctrl-C` 和 `Ctrl-Break` 会以退出码 `130` 退出。
