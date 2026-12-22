---
title: 配置
description: "rapira.toml 的所有键、类型、默认值与校验规则。"
---

将配置文件路径作为唯一参数传给 `rapira serve`（打包后的可执行文件会自动加载嵌入的 `rapira.toml`；请参阅[打包应用](/zh/docs/packing)）：

```sh
rapira serve /etc/rapira/rapira.toml
```

请至少配置一个协议配置节：`[http]`、`[grpc]`，或同时配置两者。可选配置节包括 `[kv.<name>]`（键值存储）、`[observability]`（指标与健康探针）、`[otel]`（OpenTelemetry 链路追踪导出）、`[server]`（服务器级设置）和 `[log]`（stderr 日志）。省略的键将使用内置默认值。

> [!NOTE]
> **从 v0.9 升级？** v0.10 将 `[supervisor]` 重命名为 `[server]`，将 `process_control_timeout_secs` 重命名为 `stop_timeout_secs`，将 `processes` 重命名为 `workers`，并移除了 `max_memory_mb` 和 `io_threads`。请参阅[破坏性变更与升级指南](/zh/docs/releases/#v0-10-0-breaking-changes)。

## 完整的 `rapira.toml`

每个启用的线程池都需要 `entrypoint`。部分功能需要将列表项与配置表配对：`"static"` 需要 `[http.static]`（带 `root`），`"compress"` 接受可选的 `[http.compress]` 表，而 gRPC 的 `"auth"` 需要 `[grpc.auth]`。

```toml
[http]
listen = "127.0.0.1:8000"
server_name = "localhost"             # 可选。为 PHP 设置 SERVER_NAME。
server_port = 8000                    # 可选。默认使用 TCP 监听端口。
max_body_size_mb = 8                  # 可选。更大的请求体返回 413。
write_timeout_secs = 30               # 可选。写入停滞超时后关闭连接。
keepalive_timeout_secs = 60           # 可选。限制空闲等待与请求读取时间。
middleware = ["compress", "static"]   # 可选。按从外到内顺序执行。

[http.static]                         # 当 middleware 包含 "static" 时必填。
root = "public"                       # 必填。相对路径以本文件所在目录为基准。
forbid = [".php"]                     # 可选。永不作为静态文件提供的后缀列表。

[http.compress]                       # 当 middleware 包含 "compress" 时可选。
min_size = 1024                       # 可选。最小响应压缩大小（字节）。
gzip_level = 4                        # 可选。Gzip 压缩级别 1..=9。
zstd_level = 3                        # 可选。Zstd 压缩级别 1..=19。

[http.sendfile]                       # 可选。设置 Dispatcher 模式下 sendFile() 的根目录。
root = "public"                       # 可选。默认为入口脚本所在目录。

[http.uploads]                        # 可选。Dispatcher 模式下的 multipart 限制。
dir = "/var/spool/rapira"             # 可选。默认为系统临时目录。
max_file_size_mb = 2                  # 可选。限制单个文件部分大小。
max_field_size_kb = 256               # 可选。限制单个字段部分大小。
max_files = 20                        # 可选。限制单次请求的文件部分数。
max_parts = 1024                      # 可选。限制单次请求的总部分数。
max_part_headers = 32                 # 可选。限制每个部分的头部数。

[http.pool]                           # HTTP 监听器的 worker 线程池。
entrypoint = "index.php"              # 相对路径以本文件所在目录为基准。
mode = "dispatcher"                   # "classic"、"worker" 或 "dispatcher"。默认："dispatcher"。
workers = 4                           # 固定 worker 线程数。
max_requests = 0                      # 处理指定数量的工作单元后回收应用。0 表示禁用。
max_boot_failures = 5                 # 触发退出码 70 前允许的连续启动失败次数。0 表示无限重试。
request_terminate_timeout_secs = 0    # 单个工作单元的墙钟看门狗上限。0 表示禁用。
execution_clock = "wall"              # Linux 每线程计时器使用 "wall" 或 "cpu"。默认："wall"。

[http.pool.env]                       # 可选。提供给 PHP 的线程池环境变量。
APP_ENV = "prod"

[grpc]
listen = "127.0.0.1:50051"
descriptor_set = "api.binpb"          # 必填。FileDescriptorSet 的文件路径或 http(s) URL。
services = ["example.v1.Echo"]        # 可选。默认为集合中的顶层服务。
reflection = false
default_timeout_secs = 30             # 可选。客户端未发送超时时的截止时间。
max_timeout_secs = 60                 # 可选。客户端超时的上限。
keepalive_interval_secs = 10          # 可选。发送 HTTP/2 PING 前的空闲秒数。
keepalive_timeout_secs = 10           # 可选。未收到 PING 应答后关闭连接的秒数。
interceptors = ["auth"]               # 可选。按列表顺序执行。

[grpc.auth]                           # 当 interceptors 包含 "auth" 时必填。
tokens_file = "grpc-tokens"           # 必填。每行一个 bearer 令牌。

[grpc.pool]
entrypoint = "grpc.php"
mode = "dispatcher"                   # gRPC 的必需模式。
workers = 4
max_requests = 0
max_boot_failures = 5
request_terminate_timeout_secs = 0
execution_clock = "wall"

[observability]                       # 可选。用于指标和探针的专用非 PHP 线程。
listen = "127.0.0.1:9180"             # 必填。
keepalive_timeout_secs = 60           # 可选。

[observability.metrics]               # 启用 GET /metrics。可单独启用此表、probes 表或两者。

[observability.probes]                # 启用 GET /livez 和 GET /readyz。

[otel]                                # 可选。OpenTelemetry OTLP 链路追踪导出。
endpoint = "http://127.0.0.1:4318"    # 可选。默认使用 OTEL_* 环境变量、localhost:4318（HTTP）或 localhost:4317（gRPC）。
protocol = "http/protobuf"            # "http/protobuf"、"http/json" 或 "grpc"。
service_name = "my-php-app"           # 可选。覆盖 OTEL_SERVICE_NAME。

[otel.headers]                        # 可选。用于 OTLP 请求的元数据头。
authorization = "Bearer ..."

[kv.cache]                            # 可选。共享内存 KV 存储。
driver = "memory"
memory_limit_mb = 64                  # 可选。权重上限（MiB）。默认：64。
key_limit_bytes = 4096                # 可选。最大键字节数。默认：4096。
sweep_interval_sec = 60               # 可选。过期扫描间隔（秒）。0 表示禁用。

[kv.sessions]                         # 可选。Redis 或 Valkey KV 存储。
driver = "redis"
url = "redis://127.0.0.1:6379/0"      # url、cluster 或 sentinel 必须设置其一。
prefix = "sess:"                      # 可选。附加到键前的字节前缀。
timeout_ms = 5000                     # 可选。单次操作超时（毫秒）。
connect_timeout_ms = 2000             # 可选。启动连接超时（毫秒）。

[server]                              # 可选。服务器级设置。
pidfile = "/run/rapira.pid"           # 可选。相对路径以本文件所在目录为基准。
stop_timeout_secs = 30                # 连接排空和 PHP 关闭的总截止时间。

[log]                                 # 可选。Stderr 日志设置。
level = "error"                       # "error"、"warn"、"info"、"debug" 或 "trace"。默认："error"。
format = "plain"                      # "plain" 或 "json"。默认："plain"。

[log.targets]                         # 可选。按目标覆盖日志级别。
php = "debug"
http = "warn"
```

## `[http]` 小节

定义 HTTP 监听器、CGI 服务器标识、请求体限制以及中间件链。

| 键 | 类型 | 默认值 | 含义 |
| --- | --- | --- | --- |
| `listen` | 字符串 | `"127.0.0.1:8000"` | 绑定地址：`host:port`（IPv4 或带方括号的 IPv6 如 `[::1]:8000`）、`:port`（所有 IPv4）、`[::]:8080`（所有 IPv6）或 `unix:/run/rapira.sock`（仅限 Linux 和 macOS；Windows 仅支持 TCP）。拒绝主机名和无冒号的裸端口。 |
| `server_name` | 字符串 | `"localhost"` | `$_SERVER['SERVER_NAME']` 的值。 |
| `server_port` | 整数 | 监听端口，`unix:` 时为 `80` | `$_SERVER['SERVER_PORT']` 的值。当代理使用不同端口时进行设置。 |
| `max_body_size_mb` | 整数 | `8` | 最大请求体大小，单位 MiB（最小 `1`）。更大的请求体收到 `413`。 |
| `write_timeout_secs` | 整数 | `30` | 关闭连接前允许写入停滞的最长秒数（`1` 到 `86400`）。 |
| `keepalive_timeout_secs` | 整数 | `60` | 空闲 keep-alive 等待、请求头读取以及请求体帧间隔的时间限制（`1` 到 `86400`）。停滞的请求体在关闭前收到 `408`。 |
| `middleware` | 字符串列表 | 空 | 按列表顺序在 PHP 运行前执行的中间件（`"static"`、`"compress"`）。拒绝重复项、未知名称、缺失的必需配置表以及未使用的中间件配置表。 |

### `[http.static]` 表

在 PHP 运行前提供匹配的 `GET` 和 `HEAD` 文件。隐藏路径、目录路径和不匹配的请求会交给 PHP。请参阅[静态文件](/zh/docs/static-files)。

| 键 | 类型 | 默认值 | 含义 |
| --- | --- | --- | --- |
| `root` | 字符串 | 必填 | 提供服务的目录。相对路径以配置文件所在目录为基准。启动时必须存在且具有搜索权限。 |
| `forbid` | 字符串列表 | `[".php"]` | 绝不作为静态文件提供的后缀。每项必须以 `.` 开头、至少两个字符且不含 `/` 或空白字符。采用 ASCII 大小写不敏感匹配；显式列表会替换默认值。 |

### `[http.compress]` 表 {#http-compress}

根据 `Accept-Encoding` 使用 `zstd` 或 `gzip` 压缩 HTTP 响应。将 `"compress"` 添加到 `http.middleware` 即可启用默认设置；`[http.compress]` 表本身是可选的。`http.middleware` 按从外到内执行。将 `"compress"` 放在 `"static"` 之前（`["compress", "static"]`）可同时压缩静态文件和 PHP 响应；放在 `"static"` 之后则仅压缩 PHP 响应。

Rapira 仅压缩除 `204` 到 `206` 之外的 `2xx` 响应。它会跳过 `Cache-Control: no-transform`、已有的 `Content-Encoding` 或 `Content-Range`、`Content-Digest` 或 `Repr-Digest`，以及 Dispatcher 的 `sendFile()` 字节切片。完整文件的 `sendFile()` 调用和流式 Dispatcher 响应会正常压缩。对于非 `304` 的 `HEAD` 响应，Rapira 会在已知被省略响应体长度时对照该长度检查 `min_size`，并在长度未知时省略 `Content-Encoding`。符合条件的 `304` 和长度未知的 `HEAD` 响应仍会收到 `Vary: Accept-Encoding`。当客户端接受压缩时，Rapira 会弱化它们的强 `ETag` 值。

| 键 | 类型 | 默认值 | 含义 |
| --- | --- | --- | --- |
| `min_size` | 整数 | `1024` | 触发压缩的最小响应字节大小。 |
| `gzip_level` | 整数 | `4` | Gzip 压缩级别（`1` 到 `9`）。 |
| `zstd_level` | 整数 | `3` | Zstd 压缩级别（`1` 到 `19`）。 |

### `[http.sendfile]` 表 {#the-http-sendfile-table}

限制 Dispatcher 模式下 `Rapira\Http\Exchange::sendFile()` 可以读取的目录。Classic 和 Worker 模式接受此表但不起作用。Rapira 在每个应用实例首次调用 `sendFile()` 时解析一次根目录，并在每次调用时解析请求的路径。根目录的符号链接更改会在下次应用启动或重载时生效。

| 键 | 类型 | 默认值 | 含义 |
| --- | --- | --- | --- |
| `root` | 字符串 | `http.pool.entrypoint` 所在目录 | `sendFile()` 允许访问的根目录。相对路径以配置文件所在目录为基准。 |

如果在首次调用 `sendFile()` 时根目录不存在，Rapira 会记录一条警告，并在下次应用启动或重载前拒绝所有路径。请在启动 Rapira 前创建该目录。

### `[http.uploads]` 表 {#the-http-uploads-table}

设置 Dispatcher 模式下宿主侧解析 `multipart/form-data` 的限制。Classic 和 Worker 模式使用 `php.ini` 限制在 PHP 中解析 multipart 请求体，并在启动时拒绝此表。

| 键 | 类型 | 默认值 | 含义 |
| --- | --- | --- | --- |
| `dir` | 字符串 | 系统临时目录 | 上传文件的基础目录。相对路径以配置文件所在目录为基准。每个服务器都会对所选目录 `rapira-spool-<pid>`（如果该名称已被占用，则为 `rapira-spool-<pid>-<n>`）持有排他锁。启动时，Rapira 只删除能锁定的过期目录。停机时，Rapira 会在释放最后一个上传文件后删除自己的目录。 |
| `max_file_size_mb` | 整数 | `2` | 单个文件部分最大大小，单位 MiB。 |
| `max_field_size_kb` | 整数 | `256` | 单个表单字段部分最大大小，单位 KiB。 |
| `max_files` | 整数 | `20` | 每次请求最多包含的文件部分数量。 |
| `max_parts` | 整数 | `1024` | 每次请求允许的总部分数量。 |
| `max_part_headers` | 整数 | `32` | 每个部分允许的头部数量。 |

每项限制必须至少为 `1`。超出任一限制的请求都会收到 `413`。

### `[http.pool]` 表 {#http-pool}

配置 HTTP PHP worker 线程池。请参阅[进程模型](/zh/docs/process-model)。

| 键 | 类型 | 默认值 | 含义 |
| --- | --- | --- | --- |
| `entrypoint` | 字符串 | 必填 | PHP 入口脚本路径（可读普通文件）。相对路径以配置文件所在目录为基准。 |
| `mode` | `"classic"` \| `"worker"` \| `"dispatcher"` | `"dispatcher"` | 执行模式（`classic`、`worker` 或 `dispatcher`）。请参阅[执行模式](/zh/docs/execution-modes)。 |
| `workers` | 整数 | 可用 CPU 数，或 `1` | worker 线程数（最小 `1`）。在启用 OPcache 时，所有线程池的总 worker 数超过 1 个需要 PHP 8.4.29+、8.5.14+ 或 8.6.1+；在更旧的补丁版本上，请将总 worker 数设为 `1` 或在 `php.ini` 中设置 `opcache.enable = 0`。 |
| `max_requests` | 整数 | `0` | Worker 和 Dispatcher 模式下的应用回收阈值。Rapira 会加上最大不超过阈值一半的随机偏移量，以避免同时回收。Classic 模式忽略此项；`0` 表示禁用。 |
| `max_boot_failures` | 整数 | `5` | 触发退出码 `70` 前允许的连续启动失败次数（当线程池尚未服务任何工作单元时）。一次成功启动会重置计数。Classic 模式忽略此项；`0` 表示不限制。 |
| `request_terminate_timeout_secs` | 整数 | `0` | 单个工作单元的墙钟时间看门狗上限（`0` 到 `86400`）。到达上限时中断 PHP 并唤醒阻塞的写入；若 5 秒后所有 worker 仍处于阻塞状态则以 `124` 退出。`0` 表示禁用。 |
| `execution_clock` | `"wall"` \| `"cpu"` | `"wall"` | 在带每线程计时器的 Linux 构建上用于 PHP `max_execution_time` 的时钟。`"wall"` 计算经过时间；`"cpu"` 仅计算 worker 线程 CPU 时间，不计入 `sleep()` 和 I/O 等待。非 Linux 构建接受 `"cpu"` 并采用平台计时器行为。 |
| `[http.pool.env]` | 字符串到字符串的表 | 空 | 提供给 PHP 的线程池环境变量。请参阅[`[http.pool.env]` 表](#http-pool-env)。 |

### `[http.pool.env]` 表 {#http-pool-env}

键为环境变量名，值必须为字符串（非字符串会导致启动失败）。Rapira 不会在值中展开 `$VAR` 或 `${VAR}`。

```toml
[http.pool.env]
APP_ENV = "prod"
APP_DEBUG = "0"
```

启动时会拒绝空名称、包含 `=` 或 NUL 的名称，以及包含 NUL 的值。

线程池变量仅作用于各自所属的线程池（`[http.pool.env]` 对 gRPC worker 不可见，`[grpc.pool.env]` 对 HTTP worker 不可见）。线程池条目覆盖同名启动环境变量。其他启动变量对 `getenv()`、启动时的 `$_SERVER` 以及在 `variables_order` 包含 `E` 时的启动 `$_ENV` 仍然可见。

在 Classic 和 Worker 模式下，每个请求的 `$_SERVER` 包含 `[http.pool.env]` 条目，而不包含其他进程环境变量。请求变量会覆盖同名线程池条目（例如设置 `SERVER_SOFTWARE = "x"` 时，`$_SERVER['SERVER_SOFTWARE'] === 'Rapira'`，而 `getenv('SERVER_SOFTWARE')` 返回 `'x'`）。在 Dispatcher 模式下，`$_SERVER` 保留包含 `[http.pool.env]` 的启动值。

`getenv()` 按顺序检查线程本地 `putenv()` 写入、`[http.pool.env]` 和进程启动环境。`putenv()` 在 Classic 模式下对单次请求有效，在 Worker 或 Dispatcher 模式下对单个应用实例有效，且不会修改操作系统环境。`parse_ini_file()` 和 `parse_ini_string()` 中的 `${NAME}` 读取同一分层表。未显式传入环境的原生库和子进程仅继承操作系统启动环境；请将 `getenv()` 传给 `proc_open()` 以转发线程池和 `putenv()` 的值。

进程启动变量（如 `LD_PRELOAD` 或 `MIMALLOC_*`）、`php.ini` 中的 `${VAR}` 以及 `MINIT` 扩展查找都在 worker 线程进入线程池之前运行，它们均看不到 `[http.pool.env]`。

## `[grpc]` 小节 {#grpc}

在单个监听器上启用 gRPC、gRPC-Web 和 Connect。请参阅 [gRPC](/zh/docs/grpc)。

| 键 | 类型 | 默认值 | 含义 |
| --- | --- | --- | --- |
| `listen` | 字符串 | `"127.0.0.1:50051"` | TCP 地址或 `unix:` socket 路径（与 `http.listen` 语法相同；Windows 仅支持 TCP）。 |
| `descriptor_set` | 字符串 | 必填 | 包含导入文件的二进制 `google.protobuf.FileDescriptorSet` 文件路径或 `http://`/`https://` URL（`buf build --as-file-descriptor-set` 或 `protoc --include_imports`）。请参阅[从 URL 加载](/zh/docs/grpc#descriptor-set-url)。 |
| `services` | 字符串列表 | 未设置 | 要提供的完全限定服务名称。默认提供集合中未被其他文件导入的文件里的服务。设置时不能为空。 |
| `reflection` | 布尔值 | `false` | 启用 `grpc.reflection.v1` 和 `v1alpha`。 |
| `default_timeout_secs` | 整数 | 未设置 | 客户端未设置超时时的调用截止时间。未设置表示无截止时间。 |
| `max_timeout_secs` | 整数 | 未设置 | 客户端超时的上限。未设置表示无上限。 |
| `keepalive_interval_secs` | 整数 | `10` | 发送 HTTP/2 keepalive PING 前的空闲秒数（`1` 到 `86400`，仅 HTTP/2）。 |
| `keepalive_timeout_secs` | 整数 | `10` | 在关闭连接前等待 PING 应答的秒数（`1` 到 `86400`）。 |
| `interceptors` | 字符串列表 | 空 | 按列表顺序在 PHP 前运行的拦截器（仅支持 `"auth"`）。拒绝重复项、未知名称、缺失配置表以及未使用的 `[grpc.auth]`。 |

如果 Rapira 无法读取、下载或解码描述符集、缺少导入、或集合未定义任何可提供服务，启动都会失败。如果 `services` 列出了缺失名称、重复名称或内置的健康检查/反射服务，或 `default_timeout_secs` 超过 `max_timeout_secs`，启动也会失败。

### `[grpc.auth]` 表 {#grpc-auth}

在调用 PHP 前要求有效的 bearer 令牌。请参阅[身份验证](/zh/docs/grpc#authentication)。

| 键 | 类型 | 默认值 | 含义 |
| --- | --- | --- | --- |
| `tokens_file` | 字符串 | 必填 | 每行存放一个 [RFC 6750 bearer 令牌](https://www.rfc-editor.org/rfc/rfc6750#section-2.1)的文件路径（至少包含一个令牌）。相对路径以配置文件所在目录为基准。会去除首尾空白并跳过空行和 `#` 注释。 |

### `[grpc.pool]` 表 {#grpc-pool}

使用与 [`[http.pool]`](#http-pool) 相同的键和默认值，且必须设置 `entrypoint` 和 `mode = "dispatcher"`（Rapira 会拒绝 Classic 和 Worker 模式）。`[grpc.pool.env]` 遵循与 [`[http.pool.env]`](#http-pool-env) 相同的规则。

HTTP 和 gRPC 可以在同一台服务器中各自使用独立线程池和入口脚本同时运行。Rapira 在启动时读取一次描述符集和令牌文件；更改后请重启 Rapira。

## `[observability]` 小节 {#observability}

启动一个专用的非 PHP 线程（`rapira-obs`），通过 HTTP 提供指标和健康探针。需要同一配置中存在 `[http]` 或 `[grpc]`。请参阅[指标和健康检查](/zh/docs/observability)。

| 键 | 类型 | 默认值 | 含义 |
| --- | --- | --- | --- |
| `listen` | 字符串 | 必填 | 使用 `http.listen` 语法的绑定地址（Windows 仅支持 TCP）。不得与 `http` 或 `grpc` 冲突。 |
| `keepalive_timeout_secs` | 整数 | `60` | 空闲等待和请求头读取的时间限制（`1` 到 `86400`）。 |
| `[observability.metrics]` | 空表 | 不存在 | 以 Prometheus 文本格式启用 `GET /metrics`。 |
| `[observability.probes]` | 空表 | 不存在 | 启用 `GET /livez` 和 `GET /readyz`。 |

请至少启用其中一个子表。两个子表均不接受任何键。

## `[otel]` 小节 {#otel}

配置用于宿主 HTTP 与 gRPC 服务端 span 以及 PHP `Rapira\OpenTelemetry\export_span()` 调用的 OTLP 链路追踪导出。需要在同一文件中配置 `[http]` 或 `[grpc]`。请参阅 [OpenTelemetry](/zh/docs/opentelemetry/)。

| 键 | 类型 | 默认值 | 含义 |
| --- | --- | --- | --- |
| `endpoint` | 字符串 | 未设置 | 带主机名的 OTLP `http://` 或 `https://` URL。对于 HTTP 协议，当路径为空或 `/` 时追加 `/v1/traces`；对于 `grpc`，会移除末尾的 `/`。覆盖 `OTEL_EXPORTER_OTLP_TRACES_ENDPOINT` 和 `OTEL_EXPORTER_OTLP_ENDPOINT`。 |
| `protocol` | `"http/protobuf"` \| `"http/json"` \| `"grpc"` | `"http/protobuf"` | OTLP 传输协议。覆盖 `OTEL_EXPORTER_OTLP_TRACES_PROTOCOL` 和 `OTEL_EXPORTER_OTLP_PROTOCOL`。 |
| `service_name` | 字符串 | 未设置 | 非空的 `service.name` 资源属性。覆盖 `OTEL_SERVICE_NAME` 和 `OTEL_RESOURCE_ATTRIBUTES`。三者均未设置时默认为 `unknown_service:<executable>`（通常为 `unknown_service:rapira`）。 |
| `[otel.headers]` | 字符串到字符串的表 | 空 | 随 OTLP 导出请求发送的 HTTP 或 gRPC 元数据头。与 `OTEL_EXPORTER_OTLP_TRACES_HEADERS`（若未设置，则为 `OTEL_EXPORTER_OTLP_HEADERS`）合并；环境变量中的请求头会覆盖同名键。 |

当存在 `[otel]`、`OTEL_TRACES_EXPORTER=otlp` 或 OTLP 端点变量非空时，Rapira 会启用 OpenTelemetry，除非设置了 `OTEL_SDK_DISABLED=true` 或 `OTEL_TRACES_EXPORTER=none`。通过标准 `OTEL_*` 环境变量配置采样、批处理、压缩、导出超时、span 限制和资源属性。请参阅[配置与 `OTEL_*` 环境变量](/zh/docs/opentelemetry/#configuration)。

## `[kv]` 小节 {#kv}

配置通过 `\Rapira\Kv\get_client()` 从 PHP 访问的命名键值存储。需要在同一文件中配置 `[http]` 或 `[grpc]`。添加一个或多个 `[kv.<name>]` 子表并指定必填的 `driver` 键（`"memory"` 或 `"redis"`）。空的 `[kv]` 表会导致启动失败。请参阅[键值存储](/zh/docs/kv/)。

### `driver = "memory"` {#kv-memory}

| 键 | 类型 | 默认值 | 含义 |
| --- | --- | --- | --- |
| `driver` | 字符串 | 必填 | 必须为 `"memory"`。 |
| `memory_limit_mb` | 整数 | `64` | 所有分片的总字节权重上限，单位 MiB（最小 `1`）。 |
| `key_limit_bytes` | 整数 | `4096` | 最大键长度，单位字节（最小 `1`）。 |
| `value_limit_mb` | 整数 | 每分片上限 | 值的最大大小，单位 MiB（最小 `1`）。默认值从分片准入容量中减去 `key_limit_bytes` 和 `128` 字节开销。 |
| `sweep_interval_sec` | 整数 | `60` | 后台过期扫描间隔，单位秒（`0` 到 `86400`；`0` 表示禁用）。 |

### `driver = "redis"` {#kv-redis}

| 键 | 类型 | 默认值 | 含义 |
| --- | --- | --- | --- |
| `driver` | 字符串 | 必填 | 必须为 `"redis"`。 |
| `url` | 字符串 | 未设置 | 独立模式 `redis://`、`rediss://` 或 `redis+unix://` URL（`redis+unix://` 仅支持 Linux 和 macOS）。 |
| `cluster` | 字符串列表 | 未设置 | 非空的 Redis Cluster 种子 URL 列表。 |
| `sentinel` | 字符串列表 | 未设置 | 非空的 Redis Sentinel URL 列表（需要 `service_name`）。 |
| `service_name` | 字符串 | 未设置 | Sentinel 主节点服务名称（仅限 Sentinel 模式）。 |
| `username` | 字符串 | 未设置 | Redis ACL 用户名。 |
| `password` | 字符串 | 未设置 | Redis 密码（会在启动错误和日志中脱敏）。 |
| `db` | 整数 | `0`（或 URL 路径） | 数据库索引（`>= 0`；Cluster 模式下拒绝此键）。 |
| `prefix` | 字符串 | `""` | 附加到每个键前面并在结果中剥离的字节前缀。 |
| `timeout_ms` | 整数 | `5000` | 单次操作超时时间，单位毫秒（`1` 到 `86400000`）。 |
| `connect_timeout_ms` | 整数 | `2000` | 启动、Cluster 恢复与 Sentinel 刷新连接超时时间，单位毫秒（`1` 到 `86400000`）。 |
| `resp3` | 布尔值 | URL 参数（或 `false`） | `true` 在所有拓扑中启用 RESP3；`false` 在独立模式和 Cluster 模式下强制使用 RESP2；省略 `resp3` 时继承 URL 协议并拒绝混合的 Cluster 种子协议。 |
| `key_limit_bytes` | 整数 | `524288` | 最大键长度，单位字节（最小 `1`；默认 512 KiB）。 |
| `value_limit_mb` | 整数 | `512` | 值的最大大小，单位 MiB（`1` 到 `512`）。 |

## `[server]` 小节 {#server}

服务器级进程设置。请参阅[生产环境部署](/zh/docs/deployment)。

| 键 | 类型 | 默认值 | 含义 |
| --- | --- | --- | --- |
| `pidfile` | 字符串 | 无 | 存放服务器 PID 的普通文件。相对路径以配置文件所在目录为基准。如果已设置，每个运行中的服务器都需要独立的文件。 |
| `stop_timeout_secs` | 整数 | `30` | 停机总截止时间，单位秒（`1` 到 `86400`）。 |

连接排空持续 `stop_timeout_secs - 5` 秒，当低于 10 秒时为 `stop_timeout_secs` 的一半。默认 `30` 秒提供 25 秒排空时间和 5 秒 PHP 关闭时间。

## `[log]` 小节 {#log}

控制 stderr 日志记录。请参阅[日志](/zh/docs/logging)。

| 键 | 类型 | 默认值 | 含义 |
| --- | --- | --- | --- |
| `level` | `"error"` \| `"warn"` \| `"info"` \| `"debug"` \| `"trace"` | `"error"` | 覆盖所有目标的全局日志级别。 |
| `format` | `"plain"` \| `"json"` | `"plain"` | 可读终端输出行（`plain`）或每行一个 JSON 对象（`json`）。 |
| `[log.targets]` | 目标到级别的表 | 空 | 按目标前缀匹配的级别覆盖。请参阅[按目标覆盖](/zh/docs/logging#per-target-overrides)。 |

`[log.targets]` 的键必须以字母、数字或 `_` 开头，且只能包含字母、数字、`_`、`:`、`.` 或 `-`。在 TOML 中包含 `:` 或 `.` 的键必须加引号：

```toml
[log.targets]
"h2::proto" = "debug"
```

`RUST_LOG` 会在单次运行中替换 `level` 和 `[log.targets]`。非空的 `NO_COLOR` 会禁用 `plain` 格式中的 ANSI 颜色。

## 校验规则

Rapira 在启动时会拒绝未知的表、未知的键、位置错误的键和无效的值，而不是回退到默认值。唯一允许开放键名的表是 `[http.pool.env]`、`[grpc.pool.env]`、`[otel.headers]`、`[kv]`（其键用于命名具有严格按驱动限定键的 `[kv.<name>]` 存储表）和 `[log.targets]`。线程池 `env` 表会拒绝空名称、包含 `=` 或 NUL 的名称以及包含 NUL 的值。`[otel.headers]` 要求有效的 HTTP 请求头名称和值。`[log.targets]` 接受符合[`[log]`](#log)规则的目标名称。

worker 数量、请求体大小和上传限制必须至少为 `1`。每个 `*_secs` 键和 `sweep_interval_sec` 接受 `1` 到 `86400`，其中 `request_terminate_timeout_secs` 和 `sweep_interval_sec` 也接受 `0`。每个 `*_ms` 键接受 `1` 到 `86400000`。

> [!WARNING]
> Rapira 仅在启动时读取一次 `rapira.toml`。重载信号（`SIGHUP`、`SIGUSR2`）不会重新加载配置；修改 `rapira.toml` 后请重启 Rapira。

## 相对路径 {#relative-paths}

以下配置项的相对路径均以 `rapira.toml` 所在目录为基准解析：线程池入口脚本、文件路径形式的 `grpc.descriptor_set`、`grpc.auth.tokens_file`、`server.pidfile`、`http.static.root`、`http.sendfile.root`、`http.uploads.dir` 以及相对 `unix:` 监听路径。以 `http://` 或 `https://` 开头的 `grpc.descriptor_set` 是 URL，而非文件路径。

当打包后的二进制文件从 `/app` VFS 运行时，入口脚本、`http.static.root`、`http.sendfile.root`、文件路径形式的 `grpc.descriptor_set` 以及 `grpc.auth.tokens_file` 的相对路径会在 `/app` 下解析。`http.uploads.dir`、`server.pidfile` 和 `unix:` 套接字始终使用可写的主机路径。请参阅[打包应用](/zh/docs/packing#vfs)。

> [!TIP]
> 将 `rapira.toml` 放在应用目录内可以让你编写可移植的相对路径，在移动目录后依然有效。
