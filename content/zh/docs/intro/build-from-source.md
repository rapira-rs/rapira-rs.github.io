---
title: 从源码构建
description: 在 Linux、macOS 和 Windows 上编译 Rapira 的环境要求与操作步骤。
---

当预编译软件包不适合你的环境时，可以在 Linux、macOS 或 Windows 上从源码编译 Rapira。构建需要 Rust、C23 工具链、`libclang` 以及可嵌入的 ZTS PHP 库。

## 何时需要从源码构建

- **不受支持的平台：**你的 CPU 架构或操作系统没有预编译产物。
- **较旧的主机库：**你的 Linux 发行版不满足[安装](/zh/docs/intro/installation)中列出的 glibc 或 OpenSSL 最低要求。
- **静态链接的 PHP 扩展：**你需要将[随附扩展集](/zh/docs/intro/installation#the-bundled-php-runtime)以外的额外扩展直接编译进 `libphp`。如需在不重新构建 Rapira 的情况下安装或加载动态 ZTS 扩展，请参阅 [PHP 扩展](/zh/docs/php-extensions/)。
- **本地补丁：**你修改了 Rapira 或需要使用尚未发布的变更。

## 工具链

- **Rust stable：**通过 [rustup](https://rustup.rs/) 安装。`rust-toolchain.toml` 会自动选择 stable 通道。
- **C23 编译器：**针对 PHP 头文件编译 Rapira 的 C 接口。在 Linux 上使用 GCC 14 或更高版本，或 Clang 18 或更高版本。在 macOS 上使用 Xcode Command Line Tools。在 Windows 上使用 Visual Studio C++ Build Tools。
- **libclang：**由 Bindgen 用于生成 Zend API 绑定。Bindgen 会传入 `-std=gnu23`，因此 Linux 构建需要 `libclang` 18 或更高版本（如果系统自带的 `libclang-dev` 软件包版本较旧，例如 Ubuntu 22.04 上的 `libclang` 14，请设置 `LIBCLANG_PATH`）。在 Debian/Ubuntu 上安装 `libclang-dev`，在 Fedora 上安装 `clang-devel`，在 Arch 上安装 `clang`，在 macOS 上安装 Xcode Command Line Tools，在 Windows 上安装 LLVM（`clang.exe` 和 `libclang.dll`）。

## 带 embed SAPI 的 PHP

使用 `--enable-zts --enable-embed=shared --disable-zend-signals` 构建线程安全（ZTS）PHP 8.4、8.5 或 8.6。这些标志会在 Linux 上生成 `libphp.so`，在 macOS 上生成 `libphp.dylib`。静态 Linux 构建使用 `--enable-embed=static`（`libphp.a`）。Windows 构建生成 `php8ts.dll` 和 `php8ts.lib`。

多 worker 启用 OPcache 需要 PHP 8.4.29、8.5.14、8.6.1 或更高版本。详情与变通方法请参阅[选择 PHP 版本](/zh/docs/intro/installation#choosing-a-php-version)。

> [!NOTE]
> **必须使用 ZTS PHP**
>
> Rapira 在 Linux、macOS 和 Windows 上均要求线程安全（ZTS）PHP，并在编译时拒绝非线程安全（NTS）头文件。大多数 Linux 发行版提供的 embed 软件包为 NTS，因此请从源码编译 ZTS PHP。

> [!WARNING]
> **macOS 没有打包的 embed SAPI**
>
> Homebrew 的 `php` formula 省略了 embed SAPI。请在 macOS 上从源码构建 PHP。

### 从源码构建 PHP

如需多 worker 或自定义扩展，请从源码构建 ZTS PHP。`.github/php-configure-flags.txt` 列出了随附扩展（`bcmath`、`intl`、`pdo_pgsql`、`pgsql`、`sodium`）的 configure 选项。

安装 PHP 构建依赖：

{{< code-group >}}
{{< code-tab label="Linux (Debian / Ubuntu)" >}}
```bash
sudo apt-get update
sudo apt-get install -y build-essential pkg-config curl git autoconf bison re2c libclang-dev llvm-dev libssl-dev libcurl4-openssl-dev libxml2-dev libsqlite3-dev zlib1g-dev libffi-dev libicu-dev libpq-dev libargon2-dev libreadline-dev libsodium-dev
```
{{< /code-tab >}}
{{< code-tab label="macOS" >}}
```bash
brew install autoconf bison re2c pkg-config openssl@3 curl libxml2 sqlite libffi gettext icu4c libpq argon2 readline libsodium
export PATH="$(brew --prefix bison)/bin:$PATH"
for lib in openssl@3 curl libxml2 sqlite libffi icu4c libpq libsodium; do
    PKG_CONFIG_PATH="$(brew --prefix "$lib")/lib/pkgconfig${PKG_CONFIG_PATH:+:$PKG_CONFIG_PATH}"
done
export PKG_CONFIG_PATH
```
{{< /code-tab >}}
{{< code-tab label="Windows" >}}
```powershell
# 安装 PowerShell 7、Visual Studio C++ Build Tools（MSVC + Windows SDK）、
# LLVM（clang.exe + libclang.dll）以及 CMake（用于 ARM64 PHP 8.4/8.5 依赖项）。
# 在同一个原生 PowerShell 7 会话中运行以下命令：
git clone https://github.com/rapira-rs/rapira-windows.git
cd rapira-windows
$php = .\ci\resolve-php.ps1 -Branch 8.6 | ConvertFrom-Json
$arch = [Runtime.InteropServices.RuntimeInformation]::OSArchitecture.ToString().ToLowerInvariant()
$install = Join-Path ([IO.Path]::GetTempPath()) "rapira-php-$($php.php_version)-$arch"
.\ci\build-php.ps1 -PhpVersion $php.php_version -SourceUrl $php.source_url -SourceSha256 $php.source_sha256 -InstallDirectory $install
```
{{< /code-tab >}}
{{< /code-group >}}

在 Linux 和 macOS 上，从 Rapira 源码目录针对独立的 `php-src` 检出运行 `make php`：

```bash
make php PHP_SRC=/path/to/php-src
```

该目标会在 `$HOME/.local/share/php-zts` 下构建带共享 embed 库的 ZTS PHP，并在 `etc/php/conf.d` 中启用 `sodium`。设置 `PHP_PREFIX` 可安装到其他路径。

直接在 `php-src` 内构建：

```bash
export PHP_PREFIX="$HOME/.local/share/php-zts"
./buildconf --force
./configure --prefix="$PHP_PREFIX" $(tr '\n' ' ' < /path/to/rapira/.github/php-configure-flags.txt)
make -j"$(getconf _NPROCESSORS_ONLN)"
make install
```

直接执行 `./configure` 构建会跳过 `igbinary`。在 macOS 上，请向 `./configure` 传入 `--with-iconv="$(xcrun --show-sdk-path)/usr"` 和 `--with-gettext="$(brew --prefix gettext)"`。如需匹配完整的发布版扩展集（包括 PHP 8.4 和 PHP 8.5 上经验证的 `igbinary`），请运行 [`.github/build-php.sh`](https://github.com/rapira-rs/rapira/blob/main/.github/build-php.sh)。

### Debian 与 Ubuntu 上的 `libphp.so` 无版本符号链接

链接器会在 PHP 前缀下的 `lib` 和 `lib64` 中搜索 `-lphp`（Linux 为 `libphp.so`，macOS 为 `libphp.dylib`）。Debian 和 Ubuntu 仅提供 `libphp8.4.so` 等带版本号的名称。请创建 `libphp.so` 符号链接：

```bash
sudo ln -sf /usr/lib/libphp8.4.so /usr/lib/libphp.so
```

没有 root 权限时，请将符号链接放在用户目录中，并将链接器和加载器指向该目录：

```bash
mkdir -p ~/.local/phplib
ln -sf /usr/lib/libphp8.4.so ~/.local/phplib/libphp.so
export RUSTFLAGS="--cfg tokio_unstable -L native=$HOME/.local/phplib"
export LD_LIBRARY_PATH="$HOME/.local/phplib:/usr/lib"
```

## 构建 Rapira {#building-rapira}

在 Linux 或 macOS 上将 `PHP_CONFIG` 设为已安装的 `php-config`（或在 Windows 上将 PHP devel/runtime 路径传给 `dev.ps1`），然后进行构建：

{{< code-group >}}
{{< code-tab label="Linux" >}}
```bash
git clone https://github.com/rapira-rs/rapira.git
cd rapira
export PHP_CONFIG="${PHP_CONFIG:-${PHP_PREFIX:-$HOME/.local/share/php-zts}/bin/php-config}"
PHP_PREFIX_DIR="$("$PHP_CONFIG" --prefix)"
PHP_LIB_DIR="$PHP_PREFIX_DIR/lib"
[ -d "$PHP_PREFIX_DIR/lib64" ] && PHP_LIB_DIR="$PHP_PREFIX_DIR/lib64:$PHP_LIB_DIR"
export LD_LIBRARY_PATH="$PHP_LIB_DIR${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"
export RUSTFLAGS="${RUSTFLAGS:+$RUSTFLAGS }--cfg tokio_unstable"
cargo build --release
```
{{< /code-tab >}}
{{< code-tab label="macOS" >}}
```bash
git clone https://github.com/rapira-rs/rapira.git
cd rapira
export PHP_CONFIG="${PHP_CONFIG:-${PHP_PREFIX:-$HOME/.local/share/php-zts}/bin/php-config}"
cargo build --release
```
{{< /code-tab >}}
{{< code-tab label="Windows" >}}
```powershell
# 构建 PHP 后，在 rapira-windows 目录下的同一个 PowerShell 7 会话中运行：
.\dev.ps1 -Devel $env:PHP_DEVEL_DIR -Runtime $env:PHP_RUNTIME -Task build -Release
```
{{< /code-tab >}}
{{< /code-group >}}

在 Linux 上请在 `RUSTFLAGS` 中保留 `--cfg tokio_unstable`，以便内核允许时 Tokio 文件读取器能够使用 `io_uring`。如果 Linux 上的系统默认 C 编译器或 `libclang` 版本低于 GCC 14 或 Clang 18，请在运行 `cargo build --release` 前导出 `CC=gcc-14`（或 `CC=clang-18`）和 `LIBCLANG_PATH`。Cargo 会将可执行文件写入 Linux 和 macOS 上的 `target/release/rapira`，或 Windows 上的 `target\x86_64-pc-windows-msvc\release\rapira.exe`（ARM64 上为 `aarch64-pc-windows-msvc`）。

> [!TIP]
> 在 Linux 或 macOS 上运行 `make test`（或在 Windows 上运行 `.\dev.ps1 -Devel ... -Runtime ... -Task test`）以验证构建配置。

### 使用 PGO 构建（Linux） {#pgo}

在 Linux `x86_64` 和 `aarch64` 上，你可以应用配置文件引导优化（PGO）来提升吞吐量和尾延迟。向 Cargo 传入 `--target "$TRIPLE"`，以免 PGO 标志应用于构建脚本或过程宏。Cargo 会将生成的二进制文件写入 `target/$TRIPLE/release/rapira`。在执行以下步骤前，请先按照[构建 Rapira](#building-rapira)设置 `PHP_CONFIG` 和 `LD_LIBRARY_PATH`。

#### 使用已发布的配置文件

CI 会将原生 `x86_64` 和 `aarch64` Linux 配置文件发布到 [`rapira-rs/benchmarks` 中的 `pgo` 发布](https://github.com/rapira-rs/benchmarks/releases/tag/pgo)。在构建主机上运行 `rustc -vV`。在 `pgo-index.json` 中选择与你的 `target`、`rustc` 版本和 `LLVM version` 匹配的归档文件。切勿将 `x86_64` 配置文件应用于 `aarch64` 构建。

解压匹配的归档文件。验证其中的 `pgo.json` 字段与 `rustc -vV` 一致。然后使用 `-Cprofile-use` 和 `-Cllvm-args=-disable-vp` 编译 Rapira：

```bash
mkdir -p /tmp/rapira-pgo
tar xzf pgo-<sha7>-<digest8>-linux-x86_64.tar.gz -C /tmp/rapira-pgo
TRIPLE="$(rustc -vV | awk '/^host:/ { print $2 }')"
RUSTFLAGS="--cfg tokio_unstable -Cprofile-use=/tmp/rapira-pgo/merged.profdata -Cllvm-args=-disable-vp" \
  cargo build --release --locked --bin rapira --target "$TRIPLE"
```

#### 为你的工作负载采集配置文件

安装 Rust 的 `llvm-tools` 组件，使 `llvm-profdata` 与你的 `rustc` LLVM 版本匹配：

```bash
rustup component add llvm-tools
TRIPLE="$(rustc -vV | awk '/^host:/ { print $2 }')"
LLVM_PROFDATA="$(rustc --print sysroot)/lib/rustlib/$TRIPLE/bin/llvm-profdata"
mkdir -p /tmp/rapira-pgo-data
```

使用 LLVM 连续配置文件模式（`-Cllvm-args=-runtime-counter-relocation -Cllvm-args=-disable-vp`）构建带插桩的二进制文件：

```bash
RUSTFLAGS="--cfg tokio_unstable -Cprofile-generate=/tmp/rapira-pgo-data -Cllvm-args=-runtime-counter-relocation -Cllvm-args=-disable-vp" \
  cargo build --release --locked --bin rapira --target "$TRIPLE"
```

使用处于连续模式（`%c`）的 `LLVM_PROFILE_FILE` 启动带插桩的二进制文件。向你的应用发送具有代表性的流量：

```bash
LLVM_PROFILE_FILE="/tmp/rapira-pgo-data/rapira-%p%c.profraw" \
  "./target/$TRIPLE/release/rapira" serve /path/to/app/rapira.toml
```

流量完成后停止服务器。将 `.profraw` 文件合并为 `merged.profdata`。然后使用 `-Cprofile-use` 重新构建 Rapira：

```bash
"$LLVM_PROFDATA" merge -o /tmp/rapira-pgo-data/merged.profdata /tmp/rapira-pgo-data/*.profraw
RUSTFLAGS="--cfg tokio_unstable -Cprofile-use=/tmp/rapira-pgo-data/merged.profdata -Cllvm-args=-disable-vp" \
  cargo build --release --locked --bin rapira --target "$TRIPLE"
```

连续模式（`%c`）将计数器直接映射到磁盘，因此通过 `_exit` 退出进程不会丢失配置文件数据。由于连续模式会在 Linux 上禁用值剖析，请在插桩构建和最终编译期间都传入 `-Cllvm-args=-disable-vp`。

## 运行二进制文件

Rapira 在启动时加载其 PHP 库（`libphp.so`、`libphp.dylib` 或 `php8ts.dll`）。如果该库不在标准搜索路径中，请设置动态加载器路径。运行时库必须与编译时使用的 PHP 次版本匹配，否则 Rapira 会在启动时退出。

在[快速开始](/zh/docs/intro/quickstart)的 `worker.php` 旁创建 `rapira.toml`：

```toml
[http]
listen = "127.0.0.1:8000"

[http.pool]
entrypoint = "worker.php"
mode = "worker"
```

启动编译好的服务器：

{{< code-group >}}
{{< code-tab label="Linux" >}}
```bash
PHP_PREFIX_DIR="$("$PHP_CONFIG" --prefix)"
PHP_LIB_DIR="$PHP_PREFIX_DIR/lib"
[ -d "$PHP_PREFIX_DIR/lib64" ] && PHP_LIB_DIR="$PHP_PREFIX_DIR/lib64:$PHP_LIB_DIR"
LD_LIBRARY_PATH="$PHP_LIB_DIR${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}" ./target/release/rapira serve /path/to/app/rapira.toml
```
{{< /code-tab >}}
{{< code-tab label="macOS" >}}
```bash
PHP_PREFIX_DIR="$("$PHP_CONFIG" --prefix)"
DYLD_LIBRARY_PATH="$PHP_PREFIX_DIR/lib${DYLD_LIBRARY_PATH:+:$DYLD_LIBRARY_PATH}" ./target/release/rapira serve /path/to/app/rapira.toml
```
{{< /code-tab >}}
{{< code-tab label="Windows" >}}
```powershell
$env:Path = "$env:PHP_RUNTIME;$env:Path"
.\target\x86_64-pc-windows-msvc\release\rapira.exe serve C:\app\rapira.toml
```
{{< /code-tab >}}
{{< /code-group >}}

在 PHP 8.4 上，请在 `php.ini` 中通过 `zend_extension` 加载 `opcache.so`（Linux 和 macOS）或 `php_opcache.dll`（Windows）。请参阅 [php.ini](/zh/docs/intro/installation#php-ini)。

## 参与 Rapira 本身的开发

在 Linux 或 macOS 上运行 `make test`（`make test_unit` 和 `make test_e2e`），或在 Windows 上运行 `.\dev.ps1 -Devel $env:PHP_DEVEL_DIR -Runtime $env:PHP_RUNTIME -Task test`。有关 stub 生成（`make stubs`）、覆盖率、gRPC 测试夹具、lint 检查和模糊测试目标，请参阅 [CONTRIBUTING.md](https://github.com/rapira-rs/rapira/blob/main/CONTRIBUTING.md)。
