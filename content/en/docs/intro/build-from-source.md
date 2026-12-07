---
title: Build from source
description: Requirements and instructions to compile Rapira on Linux, macOS, and Windows.
---

Compile Rapira from source on Linux, macOS, or Windows when prebuilt packages do not fit your environment. The build requires Rust, a C23 toolchain, `libclang`, and an embeddable ZTS PHP library.

## When to build from source

- **Unsupported platform:** Your CPU architecture or OS has no prebuilt artifact.
- **Older host libraries:** Your Linux distribution does not meet the glibc or OpenSSL minimums in [Installation](/docs/intro/installation).
- **Statically linked PHP extensions:** You want extra extensions outside the [bundled set](/docs/intro/installation#the-bundled-php-runtime) compiled directly into `libphp`. See [PHP extensions](/docs/php-extensions/) to install or load dynamic ZTS extensions without rebuilding Rapira.
- **Local patches:** You modify Rapira or need an unreleased change.

## The toolchain

- **Rust stable:** Install via [rustup](https://rustup.rs/). `rust-toolchain.toml` selects the stable channel automatically.
- **C23 compiler:** Compiles Rapira's C interface against PHP headers. On Linux, use GCC 14 or newer, or Clang 18 or newer. On macOS, use Xcode Command Line Tools. On Windows, use Visual Studio C++ Build Tools.
- **libclang:** Used by Bindgen to generate Zend API bindings. Bindgen passes `-std=gnu23`, so Linux builds require `libclang` 18 or newer (set `LIBCLANG_PATH` if the system `libclang-dev` package is older, such as `libclang` 14 on Ubuntu 22.04). Install `libclang-dev` on Debian/Ubuntu, `clang-devel` on Fedora, `clang` on Arch, Xcode Command Line Tools on macOS, or LLVM (`clang.exe` and `libclang.dll`) on Windows.

## PHP with the embed SAPI

Build thread-safe (ZTS) PHP 8.4, 8.5, or 8.6 with `--enable-zts --enable-embed=shared --disable-zend-signals`. These flags build `libphp.so` on Linux or `libphp.dylib` on macOS. Static Linux builds use `--enable-embed=static` (`libphp.a`). Windows builds produce `php8ts.dll` and `php8ts.lib`.

Multi-worker OPcache requires PHP 8.4.29, 8.5.14, 8.6.1, or newer. See [Choosing a PHP version](/docs/intro/installation#choosing-a-php-version) for details and workarounds.

> [!NOTE]
> **NTS PHP fallback (Linux and macOS only)**
>
> Distribution embed packages are usually non-thread-safe (NTS). An NTS build runs one pool with one worker, warns if `workers` exceeds `1`, and rejects a second PHP pool. Windows builds require ZTS and reject NTS headers at compile time.

Install a Linux distribution NTS embed package only if one worker in one pool is enough:

```bash
sudo apt install php8.4-dev libphp8.4-embed   # Debian/Ubuntu (deb.sury.org / ppa:ondrej)
sudo dnf install php-devel php-embedded       # Fedora
sudo pacman -S php php-embed                  # Arch
```

> [!WARNING]
> **macOS has no packaged embed SAPI**
>
> The Homebrew `php` formula omits the embed SAPI. Build PHP from source on macOS.

### Building PHP from source

Build ZTS PHP from source for multiple workers or custom extensions. `.github/php-configure-flags.txt` lists the configure options for bundled extensions (`bcmath`, `intl`, `pdo_pgsql`, `pgsql`, `sodium`).

Install PHP build dependencies:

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
# Install PowerShell 7, Visual Studio C++ Build Tools (MSVC + Windows SDK),
# LLVM (clang.exe + libclang.dll), and CMake (for ARM64 PHP 8.4/8.5 dependencies).
# Run these commands in one native PowerShell 7 session:
git clone https://github.com/rapira-rs/rapira-windows.git
cd rapira-windows
$php = .\ci\resolve-php.ps1 -Branch 8.6 | ConvertFrom-Json
$arch = [Runtime.InteropServices.RuntimeInformation]::OSArchitecture.ToString().ToLowerInvariant()
$install = Join-Path ([IO.Path]::GetTempPath()) "rapira-php-$($php.php_version)-$arch"
.\ci\build-php.ps1 -PhpVersion $php.php_version -SourceUrl $php.source_url -SourceSha256 $php.source_sha256 -InstallDirectory $install
```
{{< /code-tab >}}
{{< /code-group >}}

On Linux and macOS, run `make php` from the Rapira source directory against a dedicated `php-src` checkout:

```bash
make php PHP_SRC=/path/to/php-src
```

This target builds ZTS PHP with the shared embed library under `$HOME/.local/share/php-zts` and enables `sodium` in `etc/php/conf.d`. Set `PHP_PREFIX` to install elsewhere.

To build directly inside `php-src`:

```bash
export PHP_PREFIX="$HOME/.local/share/php-zts"
./buildconf --force
./configure --prefix="$PHP_PREFIX" $(tr '\n' ' ' < /path/to/rapira/.github/php-configure-flags.txt)
make -j"$(getconf _NPROCESSORS_ONLN)"
make install
```

Direct `./configure` builds skip `igbinary`. On macOS, pass `--with-iconv="$(xcrun --show-sdk-path)/usr"` and `--with-gettext="$(brew --prefix gettext)"` to `./configure`. To match the exact release extension set (including verified `igbinary` on PHP 8.4 and PHP 8.5), run [`.github/build-php.sh`](https://github.com/rapira-rs/rapira/blob/main/.github/build-php.sh).

### Plain `libphp.so` symlink on Debian and Ubuntu

The linker searches `lib` and `lib64` under the PHP prefix for `-lphp` (`libphp.so` on Linux, `libphp.dylib` on macOS). Debian and Ubuntu ship only versioned names such as `libphp8.4.so`. Create a `libphp.so` symlink:

```bash
sudo ln -sf /usr/lib/libphp8.4.so /usr/lib/libphp.so
```

Without root access, put the symlink in a user directory and point the linker and loader to it:

```bash
mkdir -p ~/.local/phplib
ln -sf /usr/lib/libphp8.4.so ~/.local/phplib/libphp.so
export RUSTFLAGS="--cfg tokio_unstable -L native=$HOME/.local/phplib"
export LD_LIBRARY_PATH="$HOME/.local/phplib:/usr/lib"
```

## Building Rapira

Set `PHP_CONFIG` to your installed `php-config` on Linux or macOS (or pass your PHP devel/runtime paths to `dev.ps1` on Windows), then build:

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
# Run in the same PowerShell 7 session inside rapira-windows after building PHP:
.\dev.ps1 -Devel $env:PHP_DEVEL_DIR -Runtime $env:PHP_RUNTIME -Task build -Release
```
{{< /code-tab >}}
{{< /code-group >}}

Keep `--cfg tokio_unstable` in `RUSTFLAGS` on Linux so the Tokio file reader can use `io_uring` when the kernel allows it. If the default system C compiler or `libclang` on Linux is older than GCC 14 or Clang 18, export `CC=gcc-14` (or `CC=clang-18`) and `LIBCLANG_PATH` before running `cargo build --release`. Cargo writes the executable to `target/release/rapira` on Linux and macOS, or `target\x86_64-pc-windows-msvc\release\rapira.exe` (`aarch64-pc-windows-msvc` on ARM64) on Windows.

> [!TIP]
> Run `make test` on Linux or macOS (or `.\dev.ps1 -Devel ... -Runtime ... -Task test` on Windows) to validate your build configuration.

## Running the binary

Rapira loads its PHP library at startup (`libphp.so`, `libphp.dylib`, or `php8ts.dll`). If the library sits outside a standard search path, set the dynamic loader path. The runtime library must match the PHP minor version used at compile time, or Rapira exits at startup.

Create `rapira.toml` next to `worker.php` from [Quickstart](/docs/intro/quickstart):

```toml
[http]
listen = "127.0.0.1:8000"

[http.pool]
entrypoint = "worker.php"
mode = "worker"
```

Start the compiled server:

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

On PHP 8.4, load `opcache.so` (Linux and macOS) or `php_opcache.dll` (Windows) via `zend_extension` in `php.ini`. See [php.ini](/docs/intro/installation#php-ini).

## Contributing to Rapira

Run `make test` (`make test_unit` and `make test_e2e`) on Linux or macOS, or `.\dev.ps1 -Devel $env:PHP_DEVEL_DIR -Runtime $env:PHP_RUNTIME -Task test` on Windows. See [CONTRIBUTING.md](https://github.com/rapira-rs/rapira/blob/main/CONTRIBUTING.md) for stub generation (`make stubs`), coverage, gRPC fixtures, lint checks, and fuzz targets.
