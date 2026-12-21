---
title: 版本发布
description: "Rapira 各版本的重要变更、破坏性变更、升级指南与示例。"
---

打开[下载页](/zh/download/)获取 Linux、macOS 和 Windows 的二进制文件、软件包和 SHA-256 校验和。

## v0.12.0 {#v0-12-0}

Rapira v0.12.0 新增带内存和 Redis/Valkey 驱动的原生键值存储、共享异步句柄 `Rapira\Future` 以及 `rapira php` CLI 子命令。该版本还新增 Classic 和 Worker 模式的 `flush()` 流式输出、Linux `x86_64` 与 `arm64` 的 PGO 发布构建、带 SLSA 溯源证明的多架构 Alpine musl Docker 镜像、符合 RFC 9110 的直接静态文件服务，以及启动时提升 `RLIMIT_NOFILE`。

### 键值存储、`Rapira\Future` 与单句柄超时 {#v0-12-0-kv icon="layers" badge="major"}

在 `rapira.toml` 的 `[kv.<name>]` 小节中使用内置 `memory` 或 `redis`（独立、Cluster 与 Sentinel）驱动配置命名存储，并在 Classic、Worker 或 Dispatcher 模式中通过 `\Rapira\Kv\get_client()` 访问。每个存储操作都返回一个 `\Rapira\Future`（`isComplete()` 与 `await()`），`KvStorage::withTimeout(?int $timeout)` 会从调用开始对连接、重连和响应全程设置超时。请参阅[键值存储](/zh/docs/kv/)与[`[kv]` 小节](/zh/docs/configuration/#kv)。

### 内置 `rapira php` CLI 子命令 {#v0-12-0-cli icon="package" badge="major"}

使用 `rapira php [-c PATH] [-n] [-d KEY=VAL] <SCRIPT> [ARGS...]` 在经典模式（`PHP_SAPI === "cli"`）下运行独立 CLI 脚本，使用标准 CLI INI 默认值且不注册服务器插件类。请参阅[运行 PHP CLI 命令](/zh/docs/cli/#php-cli)。

### Classic 与 Worker 模式下的 `flush()` 流式输出 {#v0-12-0-flush icon="stream"}

在 Classic 或 Worker 模式下调用 `\flush()` 会立即提交响应头并按块流式输出，支持 64 KiB 写入合并、`Content-Length` 校验和客户端断开中止处理，同时对未刷新响应保留零拷贝缓冲。请参阅[响应传输](/zh/docs/http/#response-transmission)与[流式输出与大响应](/zh/docs/classic/#large-responses)。

### Linux PGO 构建、Alpine musl 镜像与 SLSA 溯源证明 {#v0-12-0-packages icon="bolt"}

Linux `x86_64` 和 `arm64` 发布二进制文件（动态与静态）以及 Debian Trixie/Distroless Docker 镜像现已启用原生 Profile-Guided Optimization。多架构（`amd64` 与 `arm64`）Alpine musl 镜像（`php8.4-alpine`、`php8.5-alpine`、`php8.6-alpine`）通过 Docker Bake 加入 Debian Trixie 和 Distroless 矩阵，并将已签名的 SLSA v1.0 构建溯源证明推送至 GHCR。请参阅 [Docker](/zh/docs/intro/installation/#docker) 与[校验和验证](/zh/docs/intro/installation/#verifying-checksums)。

### 运行时、HTTP、静态文件、gRPC 与 OpenTelemetry 改进 {#v0-12-0-fixes icon="package"}

- **启动提升 `RLIMIT_NOFILE` 与 `EMFILE` 日志：**在 Unix 启动时将软文件描述符上限提升至最高 `min(rlim_max, 524288)` 且不会降低更高的限制，并以 `error` 级别限频记录 `accept` 中的 `EMFILE`/`ENFILE` 耗尽。
- **直接 RFC 9110 静态文件服务：**使用直接服务替换 `tower-http::ServeDir`，提供基于内容哈希的强 ETag、可复用字节范围缓冲区以及所选响应校验。
- **HTTP、上传与 gRPC 加固：**在 Dispatcher 完成交换前保留上传临时文件，批量解析 multipart（批量吞吐量提升 `+274%`），拒绝重复的 multipart 参数，支持超过 4 GiB 的 multipart 偏移量，在 4 MiB 消息限制内允许 5 字节 gRPC 帧前缀，并在响应编码阶段持续执行截止时间。
- **PID 文件、Unix 套接字、VFS 与 OpenTelemetry：**锁定 PID 文件并串行化 Unix 套接字启动，隔离每个句柄的 `php://input` 游标，对齐 `/app` VFS 的 `glob()` 并移除 `php_strlcat` 以兼容 glibc 2.38+，在停止截止时间内完成待处理的 OTLP span 导出，并将 `rustls` TLS 从 `ring` 切换到 `aws-lc-rs`。

## v0.11.0 {#v0-11-0}

Rapira v0.11.0 新增原生 OpenTelemetry 追踪及 PHP span 导出，并允许每个 HTTP 或 gRPC dispatcher worker 线程借助 PHP Fibers 同时处理最多 128 个并发工作单元。该版本还移除了非线程安全（NTS）PHP 支持、移除 Oniguruma（`--disable-mbregex`）、采用 C23、限制 Connect JSON 解码内存并提升了静态文件缓存未命中的吞吐量。

### 破坏性变更与升级指南 {#v0-11-0-breaking-changes icon="warning" badge="breaking"}

#### 1. 必须使用 ZTS PHP（已移除 NTS） {icon="warning"}

Rapira 移除了 NTS PHP 回退路径与 NTS 构建目标。自建版本必须使用 `--enable-zts --disable-zend-signals` 链接线程安全（ZTS）PHP，且编译时会拒绝 NTS 头文件。请参阅[从源码构建](/zh/docs/intro/build-from-source/)和[安装](/zh/docs/intro/installation/)。

#### 2. 移除 `mbregex` 和 Oniguruma {icon="warning"}

Linux 和 macOS 发布压缩包、PHP 构建标志以及 PHP 8.6 Docker 镜像均使用 `--disable-mbregex` 构建 `mbstring` 并移除了 Oniguruma。请先将非 UTF-8 字符串转换为 UTF-8，再改用带 `/u` 修饰符的 PCRE 函数替代 `mb_ereg*()` 和 `mb_split()`。请参阅[安装](/zh/docs/intro/installation/)。

#### 3. 源码构建需要 C23 编译器与 `libclang` 18 {icon="warning"}

C SAPI 源码与 Bindgen 现已传入 `-std=gnu23`。在 Linux 上从源码构建需要 GCC 14 或更高版本（或 Clang 18 或更高版本）以及 `libclang` 18 或更高版本（如果系统 `libclang-dev` 软件包较旧，请设置 `LIBCLANG_PATH`）。请参阅[从源码构建](/zh/docs/intro/build-from-source/)。

---

### 原生 OpenTelemetry 追踪与 PHP span 导出 {#v0-11-0-otel icon="layers" badge="major"}

Rapira 新增内置 OpenTelemetry 链路追踪导出，可通过 `[otel]` 或标准 `OTEL_*` 环境变量配置 OTLP（`http/protobuf`、`http/json` 或 `grpc`，对 `unix:` 套接字端点自动禁用 TLS）。服务器会生成 HTTP 和 gRPC 宿主 span，提取并替换传入的 W3C `traceparent` 请求头同时保留 `tracestate` 和 `baggage`，并在 `/metrics` 中暴露 `rapira_otel_spans_dropped_total`。

PHP 应用可通过 [`rapira/opentelemetry`](https://github.com/rapira-rs/sdk-php) 或内置运行时 API `Rapira\OpenTelemetry\export_span()` 发送子 span。在 Worker 模式下，请在 `handle_request()` 循环前调用 `\OpenTelemetry\API\Globals::tracerProvider()`，以免 SDK 的 shutdown 回调在第一个请求结束后停止导出。请参阅 [OpenTelemetry](/zh/docs/opentelemetry/) 和 [shutdown 函数](/zh/docs/worker/#shutdown-functions)。

### 基于 PHP Fibers 的并发 dispatcher 工作单元 {#v0-11-0-dispatcher icon="bolt" badge="major"}

每个 HTTP 和 gRPC dispatcher worker 线程最多可同时持有 128 个未终结工作单元，使 PHP Fiber 事件循环能够通过 `tryReceive()` 多路复用 I/O 密集型任务。Rapira 会为每个单元保留请求体预算租约直至 PHP 读取负载，在缓存后立即释放 Rust 端请求体和 multipart 缓冲区，在并发单元完成时延长 `max_execution_time` 与看门狗活动时间，并在非正常请求关闭期间回收泄漏的 Fiber C 栈。

请参阅 [Dispatcher 模式](/zh/docs/dispatcher/#concurrent-exchanges)和 [gRPC](/zh/docs/grpc/#concurrent-calls)。

### Connect JSON 限制、静态文件性能与运行时修复 {#v0-11-0-fixes icon="package"}

- **Connect JSON 浮点往返精度与解码限制：** 通过 `serde_json` 的 `float_roundtrip` 精确保留 17 位浮点数与 `FLT_MAX`，并在单次流式解析中将 Connect JSON 请求解码限制为每字段 32 MiB 和嵌套深度 100。
- **`ErrorDetail` 反射防护与流式 Fiber 安全：** 阻止在 `ErrorDetail` 上调用 `ReflectionClass::newInstanceWithoutConstructor()`，并防止 `ServerStreamingCall::respond()` 恢复已在另一个 Fiber 上运行的生成器。
- **静态文件未命中吞吐量：** 规范化路径前先检查文件元数据、缓存未命中时跳过写锁、提前拒绝尾部斜杠请求，并按 `(dev, ino)` 与 TTL 缓存规范化静态根目录。
- **VFS 与运行时稳定性：** 在 `/app` VFS 打开器中先解析悬空符号链接再检查 `open_basedir`，在 `listen()` 前应用 Unix 套接字权限，在阻塞繁忙接收期间将排队单元让渡给空闲 worker，并在超时后提前中止响应写入。

## v0.10.0 {#v0-10-0}

Rapira v0.10.0 迁移到单进程 ZTS worker 线程运行时，并增加了 gRPC 服务端流式传输和远程描述符 URL 支持。它还引入了带有内存 `/app` VFS 的 `rapira pack`、内置 HTTP 压缩中间件、PHP 8.6、静态 Linux 二进制文件以及 Distroless 容器镜像。

### 破坏性变更与升级指南 {#v0-10-0-breaking-changes icon="warning" badge="breaking"}

#### 1. 更新 `rapira.toml` 的服务器与线程池键 {icon="warning"}

Rapira 会在启动时拒绝未知的键。请对 `rapira.toml` 应用以下重命名和移除操作：

- 将 `[supervisor]` 重命名为 `[server]`。
- 将 `process_control_timeout_secs` 重命名为 `stop_timeout_secs`。
- 将 `[http.pool].processes` 和 `[grpc.pool].processes` 重命名为 `workers`。
- 移除 `[http.pool].max_memory_mb`、`[grpc.pool].max_memory_mb` 和 `[http].io_threads`。
- 检查 `[http]`、`[grpc]` 和 `[observability]` 中的相对 `unix:` 监听路径。它们现在以 `rapira.toml` 所在目录为基准解析，而不再以当前工作目录为基准。

升级前（v0.9）：

```toml
[supervisor]
pidfile = "/run/rapira.pid"
process_control_timeout_secs = 30

[http]
listen = "127.0.0.1:8000"
io_threads = 2

[http.pool]
entrypoint = "public/index.php"
mode = "worker"
processes = 4
max_memory_mb = 256
```

升级后（v0.10）：

```toml
[server]
pidfile = "/run/rapira.pid"
stop_timeout_secs = 30

[http]
listen = "127.0.0.1:8000"

[http.pool]
entrypoint = "public/index.php"
mode = "worker"
workers = 4
```

所有受支持的键请参阅[配置](/zh/docs/configuration/)。

#### 2. 将自托管的嵌入式 PHP 切换为 ZTS 并检查 OPcache 版本 {icon="warning"}

单个服务器进程现在将 PHP worker 作为[线程](/zh/docs/process-model/)运行。发布版二进制文件、软件包和容器镜像已随附线程安全（ZTS）PHP。

- 在 Linux 和 macOS 上从源码构建时，请使用 `--enable-zts --disable-zend-signals --enable-embed=shared` 配置 PHP。请参阅[从源码构建](/zh/docs/intro/build-from-source/)。
- 在 Linux 或 macOS 上自定义构建的 NTS `libphp` 仍可运行，但只允许一个线程池，并将 `workers` 限制为 `1`。

> [!WARNING]
> **多 worker 启用 OPcache 的版本要求**
>
> 在启用 OPcache 的情况下，所有线程池的总 worker 数超过 1 个时，需要 PHP **8.4.29**、**8.5.14**、**8.6.1** 或更高版本。在较旧的补丁版本上，请将总 worker 数设为 `1`，或设置 `opcache.enable = 0`。

#### 3. 更新 Dockerfile 以使用完整的 ZTS 镜像并适配 `redis` 移除 {icon="warning"}

`ghcr.io/rapira-rs/rapira` 标签（`php8.4`、`php8.5`、`php8.6`）现在是完整的 Debian Trixie ZTS 镜像，而不再是用于 `COPY --from` 的 `scratch` 产物镜像。它们基于[官方 PHP 镜像](https://hub.docker.com/_/php)（`php:8.4-zts-trixie`、`php:8.5-zts-trixie` 和 `php:8.6-cli-trixie`）构建。Rapira 也移除了 `redis` PHP 扩展，因为 `redis` 在 ZTS PHP 下不安全。

请将 `COPY --from` 镜像层替换为 `FROM ghcr.io/rapira-rs/rapira:php8.6` 或 `FROM ghcr.io/rapira-rs/rapira:php8.6-distroless`：

```dockerfile
FROM ghcr.io/rapira-rs/rapira:php8.6
WORKDIR /app
COPY . /app
CMD ["rapira", "serve", "/app/rapira.toml"]
```

> [!WARNING]
> 请将 `redis` 扩展替换为 Predis 等纯 PHP 客户端，或构建支持 ZTS 的扩展。请参阅 [Docker](/zh/docs/intro/installation/#docker) 和 [Distroless](/zh/docs/intro/installation/#distroless)。

#### 4. 移除已删除的 Prometheus 指标 {icon="warning"}

由于 worker 现在作为单一进程内的线程运行，Rapira 从 `/metrics` 中移除了以下按进程统计的指标系列：

- `rapira_worker_exits_total`
- `rapira_worker_rss_bytes`
- `rapira_worker_pss_bytes`

请从 Prometheus 仪表板和告警规则中删除这些指标系列，并改用容器或主机指标监控进程内存。请参阅[指标和健康检查](/zh/docs/observability/)。

#### 5. 不要在调用结束之后继续保留 `$call->getResponseMetadata()` {icon="warning"}

在 gRPC 插件中，`$call->getResponseMetadata()` 返回调用对象本身（`UnaryCall` 或 `ServerStreamingCall`）。不要将该返回值保存在对象属性或静态变量中跨迭代保留。

```php
$call->getResponseMetadata()->addHeader('x-server', 'rapira');
$call->respond($payload);
```

请参阅[元数据](/zh/docs/grpc/#metadata)。

#### 6. 在 HTTP Dispatcher 模式下校验 `Content-Length` 头 {icon="warning"}

如果 `content-length` 重复或不是非负整数，`Exchange::writeHead()` 会抛出 `\ValueError`。请在调用 `writeHead()` 前移除重复的 `Content-Length` 项。请参阅 [Dispatcher 模式](/zh/docs/dispatcher/)。

---

### gRPC 服务端流式传输与远程描述符集 {#v0-10-0-grpc icon="stream" badge="major"}

Rapira 通过 gRPC、二进制 gRPC-Web 和 Connect 流式传输提供服务端流式 RPC。`GrpcDispatcher::receive()` 返回 `UnaryCall` 或 `ServerStreamingCall`。

在 `proto/echo.proto` 中定义一个服务端流式方法并构建描述符集：

```protobuf
syntax = "proto3";

package example.v1;

service Echo {
  rpc Echo(EchoMessage) returns (EchoMessage);
  rpc Watch(EchoMessage) returns (stream EchoMessage);
}

message EchoMessage {
  string text = 1;
}
```

```sh
buf build proto --as-file-descriptor-set -o api.binpb
```

在 `grpc.php` 中，通过向 `ServerStreamingCall::respond()` 传入一个 `\Generator` 来同时处理一元调用和服务端流式调用：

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

你可以在启动时从 `http://` 或 `https://` URL 加载 `[grpc].descriptor_set`。`auth` 拦截器使用常量时间 SHA-256 比较来验证 bearer 令牌：

```toml
[grpc]
listen = "127.0.0.1:50051"
descriptor_set = "https://schemas.example.com/echo/v1/api.binpb"
reflection = true
interceptors = ["auth"]

[grpc.auth]
tokens_file = "grpc-tokens"

[grpc.pool]
entrypoint = "grpc.php"
mode = "dispatcher"
workers = 2
```

使用 `grpcurl` 测试流式端点：

```sh
grpcurl -plaintext -H 'authorization: Bearer ci.deploy-token' -d '{"text":"hello"}' 127.0.0.1:50051 example.v1.Echo/Watch
```

请参阅[服务端流式调用](/zh/docs/grpc/#server-streaming)、[从 URL 加载描述符集](/zh/docs/grpc/#descriptor-set-url)和[身份验证](/zh/docs/grpc/#authentication)。

### 使用 `rapira pack` 和 `/app` VFS 打包应用 {#v0-10-0-pack icon="package" badge="major"}

`rapira pack` 将你的 PHP 应用、`rapira.toml` 以及可选的 `php.ini` 嵌入到 64 位 Linux ELF 或 macOS Mach-O 的 `rapira` 二进制文件中。

打包一个应用目录，然后直接从内存中运行生成的可执行文件：

```bash
rapira pack . -o dist/my-app --php-ini php.ini
./dist/my-app
```

将[静态 Linux 二进制文件](/zh/docs/intro/installation/#static-linux)与 `--base` 结合使用，可创建嵌入了 PHP 和应用的单个自包含可执行文件：

```bash
rapira pack . -o dist/my-app --base ./rapira-v0.10.0-php8.6-linux-x86_64-static/bin/rapira
./dist/my-app
```

> [!NOTE]
> **内存 `/app` VFS 需要 PHP 8.5 或更高版本**
>
> 在 PHP 8.5 和 PHP 8.6 上，打包后的可执行文件会在内存中将你的文件以只读方式挂载到 `/app`，无需提取到磁盘。它支持 PHP 流、`stat`、`glob`、`SplFileInfo`、`SplFileObject`、`opcache.preload`、`open_basedir`、静态文件以及 `Exchange::sendFile()`。

在 PHP 8.4 上，或当应用需要磁盘上的文件时，使用 `--extract-dir` 或 `RAPIRA_EXTRACT_DIR` 将应用包提取一次：

```bash
./dist/my-app --extract-dir /var/cache/my-app
```

请参阅[打包应用](/zh/docs/packing/)、[内存中的 `/app` VFS](/zh/docs/packing/#vfs) 和[提取到磁盘](/zh/docs/packing/#extract-dir)。

### 单进程 ZTS 运行时与线程池控制 {#v0-10-0-runtime icon="layers" badge="major"}

v0.10 增加了[线程池环境变量](/zh/docs/configuration/#http-pool-env)、CPU 执行时钟、启动失败退避、[存活对象检查](/zh/docs/worker/#object-inspection)以及协调的 OPcache 重载。

在 `rapira.toml` 中配置线程池环境变量、CPU 时间测量和启动失败限制：

```toml
[server]
pidfile = "/run/rapira.pid"
stop_timeout_secs = 30

[http]
listen = "127.0.0.1:8000"

[http.pool]
entrypoint = "public/index.php"
mode = "worker"
workers = 4
execution_clock = "cpu"
max_boot_failures = 5
request_terminate_timeout_secs = 30

[http.pool.env]
APP_ENV = "prod"
APP_DEBUG = "0"
```

在 Worker 或 Dispatcher 模式下检查存活的 PHP 对象，同时不增加强引用：

```php
$counts = \Rapira\count_objects();
\Rapira\log('live objects', \Rapira\LogLevel::Info, [
    'orders' => $counts[App\Order::class] ?? 0,
]);

$instances = \Rapira\get_objects([App\Order::class]);
foreach ($instances as $order => $_) {
    // 以弱引用方式检查每个保留的对象。
}
```

在 Linux 和 macOS 上，切换符号链接部署的发布版本，并通过协调的 OPcache 重置重载每个线程池：

```bash
ln -sfn /srv/releases/2026-12-03 /srv/current
kill -HUP "$(cat /run/rapira.pid)"
```

请参阅[进程模型](/zh/docs/process-model/)、[`[http.pool]` 表](/zh/docs/configuration/#http-pool)和[退出码](/zh/docs/cli/#exit-codes)。

### HTTP 压缩中间件与 I/O 性能 {#v0-10-0-http icon="bolt"}

HTTP 连接运行在专用的单线程 `LocalSet` I/O 分片上，具有流式 multipart 解析和零拷贝原始请求体分片特性。

在 `http.middleware` 中添加 `"compress"` 以启用内置的 `zstd` 和 `gzip` 响应压缩：

```toml
[http]
listen = "127.0.0.1:8000"
middleware = ["compress", "static"]

[http.compress]
min_size = 1024
gzip_level = 4
zstd_level = 3

[http.static]
root = "public"
forbid = [".php"]
```

> [!TIP]
> 在 `http.middleware` 中将 `"compress"` 放在 `"static"` 之前，以同时压缩静态文件和 PHP 响应。

使用 `curl` 验证压缩效果：

{{< code-group >}}
{{< code-tab label="Linux / macOS" >}}
```bash
curl -i -H 'Accept-Encoding: zstd, gzip' http://127.0.0.1:8000/app.js
```
{{< /code-tab >}}
{{< code-tab label="Windows" >}}
```powershell
curl.exe -i -H "Accept-Encoding: zstd, gzip" http://127.0.0.1:8000/app.js
```
{{< /code-tab >}}
{{< /code-group >}}

静态中间件在服务器进程内共享其文件缓存，并通过文件标识检测原子重命名。它还将主机磁盘和 `/app` VFS 上的符号链接限制在配置的静态根目录内。

请参阅[`[http.compress]` 表](/zh/docs/configuration/#http-compress)、[HTTP 请求与响应](/zh/docs/http/)和[静态文件](/zh/docs/static-files/)。

### 静态 Linux 二进制文件、Distroless 镜像与 PHP 8.6 {#v0-10-0-distribution icon="download"}

v0.10 增加了 PHP 8.6 构建和静态单二进制 Linux 压缩包（适用于 PHP 8.5 和 8.6 的 `-static.tar.gz`）。它还提供了基于 `gcr.io/distroless/cc-debian13:nonroot` 的非 root Distroless 容器镜像。当官方 PHP 或 Distroless 基础镜像更新时，容器镜像会自动重建。

下载并验证静态 Linux 二进制文件：

```bash
curl -LO https://github.com/rapira-rs/rapira/releases/download/v0.10.0/rapira-v0.10.0-php8.6-linux-x86_64-static.tar.gz
curl -LO https://github.com/rapira-rs/rapira/releases/download/v0.10.0/rapira-v0.10.0-SHA256SUMS.txt
sha256sum -c --ignore-missing rapira-v0.10.0-SHA256SUMS.txt
tar xzf rapira-v0.10.0-php8.6-linux-x86_64-static.tar.gz
./rapira-v0.10.0-php8.6-linux-x86_64-static/bin/rapira --version
```

在只读 Distroless 容器中运行应用：

```dockerfile
FROM ghcr.io/rapira-rs/rapira:php8.6 AS builder
WORKDIR /src
COPY . /src
RUN rapira pack /src -o /usr/local/bin/my-app

FROM ghcr.io/rapira-rs/rapira:php8.6-distroless
COPY --from=builder /usr/local/bin/my-app /usr/local/bin/my-app
ENTRYPOINT ["/usr/local/bin/my-app"]
CMD []
```

```bash
docker build -t my-app .
docker run --init --read-only --tmpfs /tmp:rw,mode=1777 -p 8000:8000 my-app
```

请参阅[静态 Linux 二进制文件](/zh/docs/intro/installation/#static-linux)、[Distroless](/zh/docs/intro/installation/#distroless) 和[下载页](/zh/download/)。

## 早期版本 {#earlier-releases}

- **[v0.9.2](https://github.com/rapira-rs/rapira/releases/tag/v0.9.2)**（2026-11-01）：达到 `max_requests` 及重载时回收应用、`HttpDispatcherInfo::serverName()` 和 `serverPort()`、HTTP/gRPC 排空修复以及 Sodium 扩展。请阅读 [Rapira 0.9.2 发布文章](/zh/blog/rapira-0-9-2/)。
- **[v0.9.1](https://github.com/rapira-rs/rapira/releases/tag/v0.9.1)**（2026-10-07）：修复了 x86-64 发布构建中 `isCancelled()` 和 `isFinalized()` 的崩溃问题，以及 HTTP/1.1 `Transfer-Encoding` 和 `Connection` 头处理问题。
- **[v0.9.0](https://github.com/rapira-rs/rapira/releases/tag/v0.9.0)**（2026-10-05）：独立的 HTTP 与 gRPC worker 池、带 bearer 令牌验证的一元 gRPC/gRPC-Web/Connect 插件、Prometheus `/metrics`、`/livez` 和 `/readyz` 探针，以及随附的 PHP 扩展。
- **[v0.8.1](https://github.com/rapira-rs/rapira/releases/tag/v0.8.1)**（2026-09-05）：改进了 Linux 上 HTTP 连接在 worker 之间的分发。
- **[v0.8.0](https://github.com/rapira-rs/rapira/releases/tag/v0.8.0)**（2026-09-02）：Hyper 与 Tower HTTP/1.1 服务器、`\Rapira\Mode` 运行时 API，以及带内存缓存的静态文件服务。
