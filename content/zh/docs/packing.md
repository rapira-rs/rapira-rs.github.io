---
title: 打包应用
description: 将 PHP 应用打包成独立的 Rapira 可执行文件，并从内存中的 /app VFS 或提取目录运行。
---

`rapira pack` 将 PHP 应用目录及其 `rapira.toml` 嵌入到 `rapira` 可执行文件的副本中。不带参数运行打包后的可执行文件，即可从内存中的 `/app` 虚拟文件系统（VFS）直接运行应用，无需向磁盘提取文件。

当运行环境使用 PHP 8.4 或需要文件位于磁盘上时，请传入 `--extract-dir` 或设置 `RAPIRA_EXTRACT_DIR`。Rapira 随后会将应用包提取一次并从磁盘运行。

## 创建打包的可执行文件

打包包含 `rapira.toml` 和 PHP 文件的应用目录：

```bash
rapira pack . -o dist/my-app
```

不带参数运行打包后的可执行文件：

```bash
./dist/my-app
```

| 选项 | 默认值 | 含义 |
| --- | --- | --- |
| `APP_DIR` | 必填 | 包含 PHP 应用和 `rapira.toml` 的目录。 |
| `-o, --output <PATH>` | 必填 | 输出可执行文件路径。Rapira 会原子写入该二进制文件（在 Linux 和 macOS 上权限为 `0755`）。 |
| `--base <BINARY>` | 当前运行的 `rapira` | 用于嵌入应用包的干净 `rapira` 可执行文件。 |
| `--config <REL>` | `rapira.toml` | 相对于 `APP_DIR` 的 `rapira.toml` 路径。 |
| `--php-ini <REL>` | 未设置 | 相对于 `APP_DIR` 的可选 `php.ini` 路径。 |
| `--level <1..=22>` | `3` | 嵌入负载的 Zstd 压缩级别。 |

Rapira 在写入前会校验 `rapira.toml`，并要求包含 `[http]` 或 `[grpc]`。`--config` 和 `--php-ini` 均拒绝开头或结尾的斜杠、反斜杠、`//` 以及 `.` 或 `..` 路径段（请传入 `rapira.toml`，不要传入 `./rapira.toml`）。如果传入 `--php-ini`，该文件必须作为普通文件存在于 `APP_DIR` 内。

如果 `--output` 位于 `APP_DIR` 内，Rapira 会自动跳过它以避免将自身打包进去。运行 `./my-app serve /path/to/rapira.toml` 会忽略嵌入的应用包并使用该外部配置文件。Rapira 拒绝重新打包已经打包的可执行文件；从已打包的二进制文件运行 `pack` 时，请通过 `--base` 指定干净的 `rapira` 二进制文件。

> [!NOTE]
> `rapira pack` 只将应用嵌入到基础二进制文件中，不会打包共享库。向 `--base` 传入[静态 Linux 发布二进制文件](/zh/docs/intro/installation/#static-linux)，即可得到同时嵌入了 PHP 的单个自包含文件。如果基础二进制文件动态链接了 `libphp.so`，请在主机上保留匹配的 `libphp.so`。或者，在具有相同 PHP 次版本和 C 库的 `ghcr.io/rapira-rs/rapira` 镜像中运行它。
>
> 在 Windows 上，请将 `php8ts.dll` 和其运行时 DLL 保留在打包后的可执行文件同目录中或 `PATH` 中。请将 `ext\` 保留在打包后的可执行文件同目录中。否则，请在 `--php-ini` 嵌入或 `PHPRC` 指定的 `php.ini` 文件中设置绝对路径的 `extension_dir`。PHP 不会在 `PATH` 中查找扩展。并在目标主机上安装匹配的 [Microsoft Visual C++ Redistributable](https://learn.microsoft.com/en-us/cpp/windows/latest-supported-vc-redist)。

## 支持的目标平台与应用包限制

`rapira pack` 支持 **64 位 ELF**（Linux）、**64 位小端序 Mach-O**（macOS）以及 **64 位 PE（`PE64`）**（Windows x64 和 ARM64）可执行文件。

在 macOS 上，Rapira 将应用包置于 `__LINKEDIT` 内 `LC_CODE_SIGNATURE` 之前的位置，并写入 ad-hoc SHA-256 签名，使二进制文件无需额外签名步骤即可运行。它会使 `LC_SYMTAB` 与签名边界保持对齐，因此 `codesign --force` 不会破坏嵌入的应用包。

在 Windows 上，Rapira 将应用包作为 `PE64` 覆盖尾部数据追加，并在嵌入前移除已有的 Authenticode 签名表。打包后仍可使用 Authenticode 签名打包的可执行文件，因为 Rapira 会在 `IMAGE_DIRECTORY_ENTRY_SECURITY` 之前定位尾部数据。

应用包限制与校验：

- **最大清单大小：**64 MiB。
- **最大未压缩负载：**1 GiB。
- **完整性：**Rapira 在解码时校验未压缩长度和 SHA-256 摘要。
- **路径与元数据：**所有文件路径和符号链接目标必须是有效的 UTF-8。Rapira 保留修改时间和权限位（`0777`）。
- **符号链接：**支持保持在 `APP_DIR` 内的相对符号链接（最大深度 40）。绝对链接和逃逸出 `APP_DIR` 的链接在 `pack` 和解码期间都会失败。
- **特殊文件：**Rapira 拒绝 FIFO、套接字和设备节点。

## 内存中的 `/app` VFS {#vfs}

在不带 `--extract-dir` 或 `RAPIRA_EXTRACT_DIR` 的情况下运行打包的可执行文件，会将应用包挂载在内存中的 `/app` 并加载 `/app/<config>`。`/app/...` 和 `file:///app/...` 均在 VFS 内解析。

> [!NOTE]
> 内存 VFS 需要 **PHP 8.5 或更高版本**。在 PHP 8.4 上，不带 `--extract-dir` 或 `RAPIRA_EXTRACT_DIR` 运行打包的可执行文件会以退出码 `1` 退出。

`/app` 之外的路径和非 `file` 协议（`php://`、`phar://`、`http://`）会原样传递给 PHP 和主机文件系统。

### 只读文件系统

`/app` VFS 严格只读。`stat` 会清除写权限位（`mode & 0555`），且 `/app` 内的 `is_writable()`、`is_writeable()` 和 `SplFileInfo::isWritable()` 均返回 `false`。

针对 `/app` 执行以下操作会以 `EROFS`（`Read-only file system`）失败：

- 使用写入模式（`w`、`a`、`x`、`c`、`+`）打开文件或调用 `file_put_contents()`。
- 源路径或目标路径位于 `/app` 内的 `unlink()`、`mkdir()`、`rmdir()` 和 `rename()`。
- `touch()`、`chmod()`、`chown()`、`lchown()`、`chgrp()` 和 `lchgrp()`。
- 链接路径位于 `/app` 内的 `symlink()`（主机指向 `/app/...` 的符号链接可以正常工作）。
- 目标或链接位于 `/app` 内的 `link()`。

请将日志、session、缓存和上传等运行时文件写入可写的主机目录（`/tmp`）或外部存储。

### 工作目录、`include_path` 和 `open_basedir`

每个 worker 在其 `/app` 入口脚本对应的 VFS 目录中启动。`getcwd()` 返回虚拟 `/app` 路径，`chdir()` 可在 `/app` 与主机目录之间自由切换。

`include`、`require`、`include_once`、`require_once` 以及启用 `use_include_path` 的 `fopen()` 会针对 VFS 工作目录解析相对路径，而不会将 `.` 泄漏到主机工作目录。`include_path` 中显式的主机路径仍在主机上解析。

PHP `open_basedir` 适用于 VFS 文件打开、`stat`、`copy()`、`linkinfo()`、目录读取、`glob()`、`glob://`、`GlobIterator`、`realpath()`、`readlink()`、`chdir()`、`SplFileInfo` 和 `SplFileObject`。

将 `$useIncludePath` 设为 `true`，即可通过 `SplFileObject` 或 `SplFileInfo::openFile()` 搜索 `include_path`。对于绝对路径和以 `./` 或 `../` 开头的路径，PHP 会跳过此搜索。`getPathname()` 会保留传入的名称。

如果传入的路径指向目录，PHP 会在搜索前抛出 `LogicException`。如果只有搜索 `include_path` 才能找到该目录，PHP 可以用只读模式打开它。此时，`fread()` 会返回 `false` 并报告目录读取错误。

### 支持的 PHP API 与子进程

VFS 挂钩覆盖普通文件流（`fopen`、`file_get_contents`、`parse_ini_file`、`fseek`、`feof`、带 `LOCK_SH`/`LOCK_UN` 的共享 `flock`）、`stat` 函数、`copy`、`linkinfo`、`realpath`、`readlink`、`SplFileInfo` 和 `SplFileObject`。目录遍历涵盖 `opendir`、`scandir`、`DirectoryIterator`、`FilesystemIterator` 和 `RecursiveDirectoryIterator`。模式匹配支持 `glob()`、`glob://` 和 `GlobIterator`（`GLOB_MARK`、`GLOB_NOSORT`、`GLOB_NOCHECK`、`GLOB_NOESCAPE`、`GLOB_BRACE`、`GLOB_ONLYDIR`）。排他锁 `flock(..., LOCK_EX)` 会以 `EROFS` 失败。

使用 `GLOB_BRACE` 时，`glob()` 会按给定顺序处理各个备选模式，并保留重复的匹配项。默认情况下，它会分别对每个模式的匹配项进行排序。`GLOB_NOCHECK` 会将没有匹配项的模式保留在原位置。随后，PHP 会对所有结果（包括这些模式）应用 `open_basedir` 和 `GLOB_ONLYDIR`。

`/app` VFS 仅存在于 Rapira 和 PHP 内部。通过 `proc_open()`、`exec()` 或原生扩展启动的子进程只能看到主机文件系统，并继承主机进程的工作目录。

## 配置、静态文件与 `sendFile()`

嵌入的 `rapira.toml` 中的相对路径相对于 `/app/<config>` 所在目录解析。以下键直接从 `/app` 读取：

- `http.pool.entrypoint` 和 `grpc.pool.entrypoint`
- `http.static.root`
- `http.sendfile.root`
- `grpc.descriptor_set`（文件路径）
- `grpc.auth.tokens_file`

以下键始终使用可写的主机路径：

- `http.uploads.dir`（默认为主机临时目录）
- `server.pidfile`
- `[http]`、`[grpc]` 和 `[observability]` 中的 `unix:` 监听套接字

当 `http.static.root` 指向 `/app` 下时，[静态文件中间件](/zh/docs/static-files)直接从内存提供不可变的 VFS 字节。它避免了磁盘系统调用，并绕过了磁盘文件缓存限制（1 秒 TTL、单文件 256 KiB、总计 16 MiB）。

在 Dispatcher 模式下，[`Exchange::sendFile()`](/zh/docs/dispatcher#send-a-file) 会相对于 VFS 工作目录解析 `/app` 根目录和相对路径，并从内存流式发送字节。VFS 根目录与主机根目录相互隔离：`/app` 根目录拒绝主机路径，主机根目录拒绝 `/app` 路径。

## `php.ini` 与 OPcache {#php-ini-opcache}

当 `PHPRC` 未设置或为空时，打包后的可执行文件会忽略主机 `php.ini` 文件和 `PHP_INI_SCAN_DIR`：

- 若指定了 `--php-ini <REL>`，Rapira 会加载该嵌入文件（VFS 模式下内联加载，`--extract-dir` 模式下从磁盘加载）。
- 若未指定 `--php-ini`，PHP 使用内置默认值加上 Rapira 的 `display_errors=0` 和 `log_errors=1`。

当你设置了非空 `PHPRC` 时，主机的 `PHPRC` 和 `PHP_INI_SCAN_DIR` 会覆盖嵌入的 `php.ini`。

在 VFS 模式下，Rapira 会在初始化前自动配置 OPcache：

- 设置 `opcache.validate_timestamps = 0`、`opcache.validate_permission = 0`、`opcache.file_update_protection = 0` 和 `opcache.revalidate_path = 1`。
- 在 `opcache.preload` 运行前安装所有 VFS 挂钩，使 `/app` 内的预加载脚本正常工作。
- 将清单 SHA-256 混入 `zend_system_id`，使不同打包版本之间的 `opcache.file_cache` 条目永不冲突。

> [!NOTE]
> 多 worker 启用 OPcache 需要 PHP 8.4.29、8.5.14、8.6.1 或更高版本（PHP 8.5 和 PHP 8.6 默认启用 OPcache）。较旧的补丁版本（如 PHP 8.6.0）会在启动时失败，除非总 worker 数为 `1`，或通过 `--php-ini` 或 `PHPRC` 设置 `opcache.enable = 0`。

由于 `/app` VFS 不可变，重载（`SIGUSR2` 或 `SIGHUP`）会使用同一个应用包重置 OPcache 并回收应用。要部署新代码，请替换并重启可执行文件。

## 使用 `--extract-dir` 提取到磁盘 {#extract-dir}

传入 `--extract-dir <DIR>` 或设置 `RAPIRA_EXTRACT_DIR` 以从磁盘而非 VFS 运行：

```bash
./my-app --extract-dir /var/cache/my-app
```

```bash
RAPIRA_EXTRACT_DIR=/var/cache/my-app ./my-app
```

`--extract-dir` 覆盖 `RAPIRA_EXTRACT_DIR`，且 Rapira 会忽略空的 `RAPIRA_EXTRACT_DIR`。

Rapira 会原子地提取到 `<DIR>/<first-16-hex-of-manifest-sha256>/`。如果包内的配置文件（`rapira.toml`，或 `--config` 路径）已存在，则会直接复用该目录。新的打包版本会提取到新的哈希目录。

`--extract-dir` 适用于 PHP 8.4、PHP 8.5 和 PHP 8.6，且仅在不带子命令运行打包后的可执行文件时生效。在 `serve`、`pack` 或 `php` 之前传入 `--extract-dir`，或在未打包的二进制文件上使用它，都会以退出码 `1` 退出。在 `rapira php` 中，`php` 之后的 `--extract-dir` 不是 Rapira 选项；Rapira 会将其视为 `<SCRIPT>` 或脚本参数。

## 在容器中运行打包后的二进制文件

在 builder 阶段打包应用，然后只将打包后的二进制文件复制到不含 `/app` 目录的 [Distroless 镜像](/zh/docs/intro/installation#distroless)中：

```dockerfile
FROM ghcr.io/rapira-rs/rapira:php8.6 AS builder
WORKDIR /src
COPY . /src
# 在此处安装 Composer 依赖并预热框架缓存。
RUN rapira pack /src -o /usr/local/bin/my-app

FROM ghcr.io/rapira-rs/rapira:php8.6-distroless
COPY --from=builder /usr/local/bin/my-app /usr/local/bin/my-app
ENTRYPOINT ["/usr/local/bin/my-app"]
CMD []
```

使用 `--init`、只读根文件系统以及可写的 `/tmp` 挂载运行容器：

```bash
docker run --init --read-only --tmpfs /tmp:rw,mode=1777 -p 8000:8000 my-app
```

对于 [Laravel](/zh/docs/frameworks/laravel) 和 [Symfony](/zh/docs/frameworks/symfony)，请在运行 `rapira pack` 前预热配置、路由和模板缓存。将日志输出到 `stderr`，并将运行时缓存、session 和队列存放到 `/tmp` 或外部存储中。
