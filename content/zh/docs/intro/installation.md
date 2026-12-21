---
title: 安装
description: 在 Linux、macOS、Windows 或 Docker 上安装 Rapira，验证校验和并配置 php.ini。
---

每个 Rapira 软件包或归档文件都随附 `rapira` 可执行文件和嵌入式的线程安全（ZTS）PHP 运行时。提供 HTTP 和 gRPC 服务无需在主机上单独安装 `php` 二进制文件。软件包、归档文件和 Distroless 镜像不包含 `php-fpm`，并在 Rapira v0.12.0 及更高版本中通过 `rapira php` 运行 PHP 脚本。请参阅[运行 PHP CLI 命令](/zh/docs/cli/#php-cli)。

<section class="faq-section">
<details class="faq-item">
<summary>什么是 <code>libphp</code>，为什么 Rapira 要随附 PHP？</summary>
<div class="faq-answer">

PHP 可以构建多种服务器应用程序编程接口（SAPI）。`cli` 生成 `php`，`fpm` 生成 `php-fpm`，`embed` 生成共享库（`libphp.so`、`libphp.dylib` 或 `php8ts.dll`）。Rapira 使用 embed SAPI，以便服务器直接控制请求生命周期，而无需 FastCGI 或 socket。

大多数操作系统都不提供线程安全（ZTS）的 PHP embed 构建。Homebrew PHP 不包含 embed SAPI，而发行版软件包（例如 `libphpX.Y-embed`、`php-embedded` 和 `php-embed`）通常是非线程安全（NTS）的。每次 Rapira 发布都会从 PHP 官方源码归档构建 ZTS PHP 并随二进制文件一起打包。

</div>
</details>
</section>

## 选择 PHP 版本 {#choosing-a-php-version}

每个发布文件名都包含 `php8.4`、`php8.5` 或 `php8.6`。除非应用需要 PHP 8.4 或 PHP 8.5（例如 `igbinary`），否则请选择 `php8.6`。

启用 OPcache 运行多个 worker 需要来自 PHP 8.4.29、8.5.14 或 8.6.1 及更高版本的 [PHP 线程锁修复](https://github.com/php/php-src/commit/36c6d1f500f7ec477f6eae0b0f5c46b041d82347)。在较旧的补丁版本（例如 PHP 8.6.0）上，当 OPcache 启用且 worker 超过 1 个时，Linux 和 macOS 构建会以退出码 `1` 退出。由于 PHP 8.5 和 PHP 8.6 默认启用 OPcache，在未包含修复的补丁版本上请采取以下任一措施：

- 升级到 PHP 8.4.29、8.5.14、8.6.1 或更高版本。
- 将所有线程池的 worker 总数设为 `1`。
- 在 `php.ini` 中设置 `opcache.enable = 0`。

Rapira 不会使用或修改系统已安装的 PHP、`php-fpm` 或 Homebrew PHP。请使用 `rapira php` 运行 `bin/console` 和 `artisan`，或使用主机 `php` 二进制文件或标准 Docker 镜像运行 Composer。请参阅[运行 PHP CLI 命令](/zh/docs/cli/#php-cli)。

<section class="faq-section">
<details class="faq-item">
<summary>为什么每个 PHP 次版本都有独立的 Rapira 构建？</summary>
<div class="faq-answer">

PHP 二进制接口（ABI）会在次版本之间发生变化。每个 `rapira` 二进制文件都链接到一个 PHP 次版本，不能跨次版本替换运行时。

</div>
</details>
<details class="faq-item">
<summary>如何切换 PHP 次版本？</summary>
<div class="faq-answer">

使用 `.deb` 或 `.rpm` 软件包时，只需安装目标 PHP 版本的软件包，包管理器会自动替换之前的 Rapira 软件包。所有版本共享相同路径，并声明了 `provides`、`conflicts` 和 `replaces`（RPM 中为 `obsoletes`）。使用 Homebrew 时，`rapira` 和 `rapira-php85` 在 `rapira` 二进制文件上互斥。在安装或链接另一个 formula 之前，请先取消链接当前活跃的 formula。归档安装位于不同目录中，可在同一主机上共存。

</div>
</details>
</section>

## 发布产物

使用[下载页](/zh/download/)选择操作系统、架构、PHP 版本和包格式，并复制 SHA-256 校验和。

- **Linux：**`.deb`、`.rpm`、[Homebrew](#homebrew)（`x86_64` 和 `arm64`，PHP 8.5 和 PHP 8.6）、动态 `.tar.gz` 和[静态 Linux 二进制文件](#static-linux)（`-static.tar.gz`，仅限 PHP 8.5 和 PHP 8.6）。
- **macOS：**[Homebrew](#homebrew)（PHP 8.5 和 PHP 8.6）以及适用于 macOS 26 或更高版本的 Apple Silicon（`aarch64`）`.tar.gz` 归档文件。
- **Windows：**适用于 `x86_64`（Windows 10、Windows 11、Windows Server）和 `arm64`（Windows 11）的 PowerShell 安装脚本和 `.zip` 归档文件。

在 Rapira v0.12.0 及更高版本中，Linux `x86_64` 和 `arm64` 软件包、归档文件、静态二进制文件和 glibc Docker 镜像（`trixie` 和 `distroless`）使用配置文件引导优化（PGO）。CI 在真实的 HTTP、gRPC 和数据库工作负载上采集每个原生配置文件。Alpine（`musl`）、macOS 和 Windows 构建不使用 PGO。

安装前，请根据对应的 `SHA256SUMS.txt` 文件校验每个下载文件。请参阅[验证校验和](#verifying-checksums)。

## Debian 与 Ubuntu

下载 `.deb` 软件包并使用 `apt` 安装：

```bash
curl -LO https://github.com/rapira-rs/rapira/releases/download/v0.11.0/rapira-php8.6_0.11.0-1_amd64.deb
sudo apt install ./rapira-php8.6_0.11.0-1_amd64.deb
rapira --version
```

该软件包安装 `/usr/bin/rapira`、`/usr/lib/rapira/libphp.so`（以及所需的库和 PHP 8.4 上的 `opcache.so`）以及 `/usr/share/doc/rapira/` 下的文档。它不会安装 systemd 单元、`rapira.toml` 或 `php.ini`。systemd 配置请参阅[生产环境部署](/zh/docs/deployment)。

PHP 8.4 和 PHP 8.5 软件包需要 glibc 2.34 及 OpenSSL 3.0 或更高版本（Debian 12、Ubuntu 22.04、Ubuntu 24.04）。PHP 8.6 软件包需要 glibc 2.34 及 OpenSSL 3.3 或更高版本（Debian 13、Ubuntu 26.04）。在 Debian 12 或 Ubuntu 24.04 上，请安装 PHP 8.4 或 PHP 8.5 软件包，或使用[静态 Linux 二进制文件](#static-linux)。

## RHEL、Rocky 与 Fedora

下载 `.rpm` 软件包并使用 `dnf` 安装：

```bash
curl -LO https://github.com/rapira-rs/rapira/releases/download/v0.11.0/rapira-php8.6-0.11.0-1.x86_64.rpm
sudo dnf install ./rapira-php8.6-0.11.0-1.x86_64.rpm
rapira --version
```

PHP 8.4 和 PHP 8.5 RPM 需要 glibc 2.34 及 OpenSSL 3.0 或更高版本（RHEL 9、Rocky 9、AlmaLinux 9、Fedora）。PHP 8.6 RPM 需要 OpenSSL 3.3 及 RHEL 9.7 或更高版本。

## Homebrew {#homebrew}

在 Apple Silicon macOS（macOS 26 或更高版本）和 Linux（`x86_64` 与 `arm64`）上通过 [rapira-rs/homebrew-tap](https://github.com/rapira-rs/homebrew-tap) 安装 Rapira：

{{< code-group >}}
{{< code-tab label="PHP 8.6" >}}
```bash
brew install rapira-rs/tap/rapira
rapira --version
```
{{< /code-tab >}}
{{< code-tab label="PHP 8.5" >}}
```bash
brew install rapira-rs/tap/rapira-php85
rapira --version
```
{{< /code-tab >}}
{{< /code-group >}}

`rapira` formula 安装内置 ZTS PHP 8.6，`rapira-php85` formula 安装内置 ZTS PHP 8.5。两个 formula 均使用官方发布归档：macOS 上使用动态打包归档，Linux 上使用[静态 Linux 二进制文件](#static-linux)。两个 formula 均不依赖 Homebrew 的 `php` formula。如需 PHP 8.4，请使用 `.deb` 软件包、`.rpm` 软件包或归档文件。

每个 formula 都将文件安装在 Homebrew 的 `libexec` 目录下，并仅将 `rapira` 链接到 `bin`。在安装或链接另一个 PHP 版本之前，请先取消链接当前活跃的 formula：

```bash
brew unlink rapira
brew install rapira-rs/tap/rapira-php85
# 或者如果已安装 rapira-php85，请直接链接：
brew link rapira-php85
```

## Linux、macOS 与 Windows 压缩包

每个归档文件都会解压到一个自包含目录：

- **Linux 和 macOS（`.tar.gz`）：**`bin/rapira`、`lib/rapira/`（`libphp.so` 或 `libphp.dylib`、运行时库以及 PHP 8.4 上的 `opcache.so`）、`share/php/PHP_VERSION.txt`、`share/rapira/pgo.json`（在 PGO 优化的 Linux 归档文件中）、`README.md` 和 `LICENSE`。
- **Windows（`.zip`）：**`rapira.exe`、`php8ts.dll`、运行时 DLL、`ext\`、`php.ini`、`PHP_VERSION.txt`、`README.md` 和 `LICENSE`。

按平台安装 Rapira：

{{< code-group >}}
{{< code-tab label="Linux" >}}
```bash
curl -LO https://github.com/rapira-rs/rapira/releases/download/v0.11.0/rapira-v0.11.0-php8.6-linux-x86_64.tar.gz
tar xzf rapira-v0.11.0-php8.6-linux-x86_64.tar.gz
sudo mv rapira-v0.11.0-php8.6-linux-x86_64 /opt/rapira
sudo ln -s /opt/rapira/bin/rapira /usr/local/bin/rapira
rapira --version
```
{{< /code-tab >}}
{{< code-tab label="macOS" >}}
```bash
curl -LO https://github.com/rapira-rs/rapira/releases/download/v0.11.0/rapira-v0.11.0-php8.6-macos-aarch64.tar.gz
tar xzf rapira-v0.11.0-php8.6-macos-aarch64.tar.gz
sudo mv rapira-v0.11.0-php8.6-macos-aarch64 /opt/rapira
sudo ln -s /opt/rapira/bin/rapira /usr/local/bin/rapira
rapira --version
```
{{< /code-tab >}}
{{< code-tab label="Windows" >}}
```powershell
irm https://rapira.rs/install.ps1 | iex
rapira --version
```
{{< /code-tab >}}
{{< /code-group >}}

### 静态 Linux 二进制文件 {#static-linux}

带标签的发布包含适用于 PHP 8.5 和 PHP 8.6、架构为 `x86_64` 和 `aarch64` 的静态 Linux 归档文件（`-static.tar.gz`）。每个归档文件将 `libphp.a` 及其扩展库链接到单个 `rapira` 可执行文件中，没有 `lib/rapira/` 目录。在 Rapira v0.12.0 及更高版本中，静态归档文件使用原生 Linux PGO 配置文件，并在 `share/rapira/pgo.json` 中记录来源信息。nightly 构建不包含静态归档文件。

将静态二进制文件安装到 `PATH`：

```bash
curl -LO https://github.com/rapira-rs/rapira/releases/download/v0.11.0/rapira-v0.11.0-php8.6-linux-x86_64-static.tar.gz
tar xzf rapira-v0.11.0-php8.6-linux-x86_64-static.tar.gz
sudo install -m 0755 rapira-v0.11.0-php8.6-linux-x86_64-static/bin/rapira /usr/local/bin/rapira
rapira --version
```

静态二进制文件要求 glibc 2.34 或更高版本，并且不要求主机 OpenSSL 版本匹配。它会导出 PHP 符号，以便外部 `dlopen()` 扩展仍可加载。请参阅[独立静态与动态二进制文件](/zh/docs/php-extensions/#standalone)。如果未设置 `SSL_CERT_FILE` 或 `SSL_CERT_DIR`，Rapira 会在启动时探测标准的系统 CA 证书包路径。将静态二进制文件与 [`rapira pack`](/zh/docs/packing) 结合使用，即可为你的 PHP 应用构建单个自包含的可执行文件。

### 无 root 或管理员权限安装

将完整的解压目录保存在用户目录中，并将二进制文件添加到用户的 `PATH`：

{{< code-group >}}
{{< code-tab label="Linux" >}}
```bash
mkdir -p "$HOME/.local/opt" "$HOME/.local/bin"
mv rapira-v0.11.0-php8.6-linux-x86_64 "$HOME/.local/opt/rapira"
ln -s "$HOME/.local/opt/rapira/bin/rapira" "$HOME/.local/bin/rapira"
"$HOME/.local/bin/rapira" --version
```
{{< /code-tab >}}
{{< code-tab label="macOS" >}}
```bash
mkdir -p "$HOME/.local/opt" "$HOME/.local/bin"
mv rapira-v0.11.0-php8.6-macos-aarch64 "$HOME/.local/opt/rapira"
ln -s "$HOME/.local/opt/rapira/bin/rapira" "$HOME/.local/bin/rapira"
"$HOME/.local/bin/rapira" --version
```
{{< /code-tab >}}
{{< code-tab label="Windows" >}}
```powershell
# 安装到 %LOCALAPPDATA%\Programs\Rapira 并更新当前用户的 PATH，无需管理员权限。
irm https://rapira.rs/install.ps1 | iex
rapira --version
```
{{< /code-tab >}}
{{< /code-group >}}

在 Linux 或 macOS 上，如果 shell 尚未包含 `$HOME/.local/bin`，请将其添加到 `PATH`。

> [!WARNING]
> 动态构建相对于可执行文件定位随附的 PHP 库。请保持解压目录完整。在 Linux 和 macOS 上，请创建指向 `bin/rapira` 的符号链接，而不要把 `bin/rapira` 复制到 `/usr/local/bin/`。

<section class="faq-section">
<details class="faq-item">
<summary>为什么符号链接可用，而复制 <code>bin/rapira</code> 会失败？</summary>
<div class="faq-answer">

动态二进制文件嵌入了相对 rpath（Linux 为 `$ORIGIN/../lib/rapira`，macOS 为 `@loader_path/../lib/rapira`）。加载器先解析符号链接，再解析 rpath，因此二进制文件能找到旁边的 `lib/rapira` 目录。复制到 `/usr/local/bin` 的二进制文件旁边没有 `lib/rapira` 目录，因此无法加载 `libphp`。

</div>
</details>
<details class="faq-item">
<summary>动态归档文件需要哪些系统库？</summary>
<div class="faq-answer">

- **Linux：**`lib/rapira/` 包含 `libphp.so`、ICU、libxml2、SQLite 和 libpq。主机必须提供 OpenSSL 3.0（PHP 8.6 需要 OpenSSL 3.3+）、libcurl、zlib 和 libstdc++。`.deb` 和 `.rpm` 软件包会自动声明这些依赖项。
- **macOS：**`lib/rapira/` 包含 `libphp.dylib` 和所有非系统库。
- **Windows：**安装与你的架构（`x64` 或 `ARM64`）匹配的 [Microsoft Visual C++ Redistributable](https://learn.microsoft.com/en-us/cpp/windows/latest-supported-vc-redist)。

</div>
</details>
</section>

## Windows 详情 {#windows}

PowerShell 安装程序适用于 Windows PowerShell 5.1 和 PowerShell 7：

```powershell
irm https://rapira.rs/install.ps1 | iex
```

安装程序会检测架构（`x86_64` 或 `arm64`）、下载最新稳定版并验证 SHA-256 校验和。它会将文件包解压到 `%LOCALAPPDATA%\Programs\Rapira`，在 `php.ini` 中配置 `extension_dir`，并将该文件夹添加到用户的 `PATH`。如果目标目录已存在，安装会失败。

安装后可从任意目录运行 Rapira：

```powershell
rapira serve C:\app\rapira.toml
```

如需选择特定 PHP 版本（`8.4`、`8.5` 或 `8.6`）或其他安装目录，请下载 `install.ps1` 并传入 `-PhpVersion` 或 `-InstallDirectory`。如果从[下载页](/zh/download/)手动解压 Windows `.zip` 归档文件，请将 `rapira.exe`、`php8ts.dll`、运行时 DLL、`ext\` 和 `php.ini` 放在同一个文件夹中。从该文件夹运行 `.\rapira.exe`，或者在 `php.ini` 中将 `extension_dir` 设为 `ext` 的绝对路径。

## 验证校验和 {#verifying-checksums}

安装前请根据发布校验和文件验证下载的文件：

{{< code-group >}}
{{< code-tab label="Linux" >}}
```bash
curl -LO https://github.com/rapira-rs/rapira/releases/download/v0.11.0/rapira-v0.11.0-SHA256SUMS.txt
sha256sum -c --ignore-missing rapira-v0.11.0-SHA256SUMS.txt
```
{{< /code-tab >}}
{{< code-tab label="macOS" >}}
```bash
curl -LO https://github.com/rapira-rs/rapira/releases/download/v0.11.0/rapira-v0.11.0-SHA256SUMS.txt
grep rapira-v0.11.0-php8.6-macos-aarch64.tar.gz rapira-v0.11.0-SHA256SUMS.txt | shasum -a 256 -c
```
{{< /code-tab >}}
{{< code-tab label="Windows" >}}
```powershell
$file = "rapira-v0.11.0-php8.6-windows-x86_64.zip"
$expected = "<sha256-from-download-page>"
if ((Get-FileHash $file -Algorithm SHA256).Hash -ne $expected) { throw "Checksum mismatch" }
```
{{< /code-tab >}}
{{< /code-group >}}

## Docker {#docker}

`ghcr.io/rapira-rs/rapira` 仓库发布适用于 PHP 8.4、8.5 和 8.6 的多架构镜像（`linux/amd64` 和 `linux/arm64`）。可选套件为 Debian Trixie（`trixie`，默认）、Alpine（`alpine`、`musl`）和 Distroless Debian 13（`distroless`、`nonroot`）。标准 `trixie` 和 `alpine` 镜像基于[官方 PHP 镜像](https://hub.docker.com/_/php)构建：Debian 使用 `php:8.4-zts-trixie`、`php:8.5-zts-trixie` 和 `php:8.6-cli-trixie`，Alpine 使用 `php:8.4-zts-alpine`、`php:8.5-zts-alpine` 和 `php:8.6-cli-alpine`。官方 PHP 8.6 CLI 镜像已包含 ZTS 和 embed 库。请直接在该镜像之上添加你的应用：

> [!NOTE]
> **从 v0.9 升级？** 该镜像现在是一个完整的 Debian Trixie ZTS PHP 镜像，而不再是用于 `COPY --from` 的 `scratch` 产物镜像。请参阅[破坏性变更与升级指南](/zh/docs/releases/#v0-10-0-breaking-changes)。

```dockerfile
FROM ghcr.io/rapira-rs/rapira:php8.6
COPY . /app
```

容器启动 `rapira serve /app/rapira.toml`。请使用 `docker run --init` 启动容器，以便 init 进程回收已退出的子进程。将 `rapira.toml` 放在 `/app` 中：

```toml
[http]
listen = ":8000"

[http.pool]
entrypoint = "/app/public/index.php"
mode = "classic"
```

每个镜像都包含 `/usr/local/bin/rapira`、`/usr/local/lib/libphp.so`、随附扩展以及 `/usr/local/etc/php/conf.d`。`PHP_VERSION` 常量保存准确的 PHP 补丁版本，标准 `trixie` 和 `alpine` 镜像还会设置 `PHP_VERSION` 环境变量。在 PHP 8.4 上，OPcache 作为 `opcache.so` 分发并附带启用它的 INI 文件；在 PHP 8.5 和 PHP 8.6 上，OPcache 内置于 `libphp.so` 中。

所有镜像（`trixie`、`alpine` 和 Distroless）都支持通过 `rapira php` 运行脚本、`bin/console` 和 `artisan`。标准 `trixie` 和 `alpine` 镜像保留 `/usr/local/bin/php` 供 Composer 使用，但不包含 Composer 本身。请参阅[运行 PHP CLI 命令](/zh/docs/cli/#php-cli)。

所有镜像都包含 `bcmath`、`intl`、`mbstring`、`pdo_pgsql`、`pgsql` 和 `sodium`。PHP 8.6 镜像使用 `--disable-mbregex` 构建 `mbstring`（不含 Oniguruma）。PHP 8.4 和 PHP 8.5 镜像还包含 `igbinary`。Rapira 不随附 `redis` 扩展。

标准 `trixie` 和 `alpine` 镜像保留官方 PHP 辅助脚本：`docker-php-ext-install`、`docker-php-ext-enable`、`docker-php-ext-configure`、`docker-php-source` 和 `docker-php-entrypoint`。请仅安装兼容 ZTS 的扩展：

```dockerfile
FROM ghcr.io/rapira-rs/rapira:php8.6
RUN docker-php-ext-install pdo_mysql
COPY . /app
```

PHP 8.6 镜像不含 `pecl` 和 `pear`，与官方 PHP 8.6 镜像保持一致。对于第三方扩展（例如 `mongodb` 和 `amqp`），请在 PHP 8.6 上使用 [PIE](https://github.com/php/pie)，或在 PHP 8.4 和 8.5 上使用 `pecl`。请参阅[标准 Docker 镜像](/zh/docs/php-extensions/#standard-docker)。

在 Rapira v0.12.0 及更高版本以及 nightly 构建中，`amd64` 和 `arm64` 架构的 glibc Docker 镜像（`trixie` 和 `distroless`）均使用原生 Linux PGO 配置文件。Alpine（`musl`）镜像不使用 PGO。如果新的 Rust 工具链发布时还没有匹配的配置文件，nightly glibc 镜像会回退到非 PGO 编译。Docker 仅在编译期间挂载配置文件，因此配置文件不会进入镜像层。

所有已发布的标签均为多架构 OCI 镜像索引（`linux/amd64` 和 `linux/arm64`）。默认套件为 `trixie`，简写标签的默认 PHP 版本为 `8.6`：

| 标签 | 目标 |
| --- | --- |
| `X.Y.Z-php<minor>-trixie`、`X.Y.Z-php<minor>-alpine`、`X.Y.Z-php<minor>-distroless` | 特定 PHP 次版本（`8.4`、`8.5`、`8.6`）和套件的单个发布版本。对于最新版本，上游基础镜像更新会将这些标签移动到重新构建的镜像。 |
| `X.Y-php<minor>-trixie`、`X.Y-php<minor>-alpine`、`X.Y-php<minor>-distroless` | 对应 `X.Y` 版本、PHP 次版本和套件的最新稳定版本。 |
| `php<minor>-trixie`、`php<minor>-alpine`、`php<minor>-distroless` | 对应 PHP 次版本和套件的最新稳定版本。 |
| `X.Y.Z-php<minor>`、`X.Y-php<minor>`、`php<minor>` | 各 PHP 次版本的默认套件（`trixie`）别名。 |
| `X.Y.Z`、`X.Y`、`latest` | v0.12.0 及更高版本中默认 PHP（`8.6`）和默认套件（`trixie`）的简写标签。 |
| `X.Y.Z-trixie`、`X.Y.Z-alpine`、`X.Y.Z-distroless`、`X.Y-trixie`、`X.Y-alpine`、`X.Y-distroless`、`trixie`、`alpine`、`distroless` | v0.12.0 及更高版本中默认 PHP（`8.6`）的套件简写标签。 |
| `nightly-php<minor>-trixie`、`nightly-php<minor>-alpine`、`nightly-php<minor>-distroless`、`nightly-php<minor>` | 各 PHP 次版本和套件的最新 nightly 构建（`nightly-php<minor>` 是 `trixie` 的别名）。 |
| `nightly`、`nightly-trixie`、`nightly-alpine`、`nightly-distroless` | 默认 PHP 次版本（`8.6`）的最新 nightly 构建；`nightly` 是 `trixie` 的别名。 |

在 Rapira v0.12.0 及更高版本中，CI 按摘要推送各架构镜像，不再发布 `-amd64` 或 `-arm64` 标签。请在生产环境中固定显式的 PHP 次版本标签（例如 `0.12-php8.6-alpine` 或 `php8.6-distroless`），以防止后续默认 PHP 更新改变你的 PHP ABI。

### 基础镜像与自动更新 {#base-images}

Debian Trixie 镜像使用[官方 PHP 镜像](https://hub.docker.com/_/php)（`php:8.4-zts-trixie`、`php:8.5-zts-trixie` 和 `php:8.6-cli-trixie`）。Alpine 镜像使用 `php:8.4-zts-alpine`、`php:8.5-zts-alpine` 和 `php:8.6-cli-alpine`。Distroless 镜像使用 `gcr.io/distroless/cc-debian13:nonroot`。GitHub Actions 工作流监控这些上游摘要。当基础镜像更新时，CI 会在该摘要上重新构建最新的 Rapira 发布版本并移动对应标签。无需发布新版 Rapira，镜像即可获得 PHP 补丁和基础操作系统修复。

### Alpine 镜像 {#alpine}

`-alpine` 标签基于官方 PHP Alpine 镜像使用 Alpine Linux（`musl`）。每个镜像都包含 `/usr/local/bin/rapira`、`/usr/local/bin/php`、相同的随附 PHP 扩展、`docker-php-ext-*` 辅助脚本以及用于替代 `apt-get` 的 `apk`。Alpine 镜像比 Debian Trixie 镜像更小，且不使用 PGO。

```dockerfile
FROM ghcr.io/rapira-rs/rapira:php8.6-alpine
COPY . /app
```

### Distroless 镜像 {#distroless}

`-distroless` 标签使用 `gcr.io/distroless/cc-debian13:nonroot` 作为最终阶段。每个镜像都包含 `/usr/local/bin/rapira`、`/usr/local/lib/libphp.so`、与标准镜像相同的随附 PHP 扩展、`/usr/local/etc/php/conf.d`、CA 证书（`/etc/ssl/certs/ca-certificates.crt`）以及时区数据。容器以 UID `65532`（`nonroot`）运行，工作目录为 `WORKDIR /app`，并启动 `rapira serve /app/rapira.toml`。

Distroless 镜像不包含 `/bin/sh`、`apt`、`php` CLI 和 `docker-php-ext-install`。请在 Debian `trixie` builder 阶段（例如 `php8.6` 或 `php8.6-trixie`，而非 `-alpine`）构建依赖项、Composer 包和框架缓存，再将应用复制到 Distroless 镜像中：

```dockerfile
FROM ghcr.io/rapira-rs/rapira:php8.6 AS builder
WORKDIR /app
COPY . /app
# 在此处运行 Composer 和框架缓存预热。

FROM ghcr.io/rapira-rs/rapira:php8.6-distroless
COPY --from=builder /app /app
```

如需向 Distroless 容器添加 PHP 扩展（例如 `mongodb` 或 `amqp`），请在 Debian `trixie` builder 阶段编译它们，并将 `.so`、`.ini` 以及其他运行时共享库复制到 Distroless 中。请参阅 [Distroless Docker 镜像](/zh/docs/php-extensions/#distroless-docker)和[运行 PHP CLI 命令](/zh/docs/cli/#php-cli)。

使用只读根文件系统和可写 `/tmp` 挂载运行容器：

```bash
docker run --init --read-only --tmpfs /tmp:rw,mode=1777 -p 8000:8000 my-app
```

为日志、session 或缓存等运行时文件挂载可写路径，或将其输出到 `stderr` 和外部存储。如果不使用 `--read-only` 运行，请通过 `COPY --from=builder --chown=65532:65532` 将可写目录的所有权授予 UID `65532`。

Dispatcher 模式默认将 multipart 上传暂存到 `/tmp` 下，因此除非 `http.uploads.dir` 指向其他路径，否则 `/tmp` 必须保持可写。由于 Distroless 不含 `/bin/sh`，PHP 的 `exec()`、`shell_exec()`、`system()`、`passthru()`、`popen()` 和字符串形式的 `proc_open()` 会因 `ENOENT` 失败。请使用数组形式的 `proc_open()` 直接运行可执行文件。

在 PHP 8.5 和 PHP 8.6 上，你可以在 builder 阶段运行 `rapira pack`，然后仅将打包后的二进制文件复制到 Distroless 镜像中，无需 `/app` 目录。请参阅[打包应用](/zh/docs/packing)。

### 验证镜像来源 {#verify-image-provenance}

在 Rapira v0.12.0 及更高版本中，CI 为 GHCR 中的每个 OCI 索引附加已签名的 SLSA v1.0 构建来源证明（build provenance attestation）。Nightly 构建也包含此证明。部署前请使用 [GitHub CLI](https://cli.github.com/) 验证镜像：

```bash
gh attestation verify oci://ghcr.io/rapira-rs/rapira:latest -R rapira-rs/rapira
```

将 `latest` 替换为 Rapira v0.12.0 或更新版本的发布标签（例如 `0.12.0`、`php8.6-distroless` 或 `php8.6-alpine`），或 `nightly` 标签（`nightly-alpine`）。

<section class="faq-section">
<details class="faq-item">
<summary>nightly 标签指向什么？</summary>
<div class="faq-answer">

`main` 分支上每次成功的 CI 运行都会发布不可变标签 `X.Y.Z-nightly.<short-sha>-php<minor>-trixie`、`X.Y.Z-nightly.<short-sha>-php<minor>-alpine`、`X.Y.Z-nightly.<short-sha>-php<minor>-distroless` 和 `X.Y.Z-nightly.<short-sha>-php<minor>`，其中 `<short-sha>` 为 7 位提交 SHA。动态别名（例如 `nightly`、`nightly-alpine`、`nightly-distroless` 和 `nightly-php8.6`）指向该构建。registry 保留最新的 10 个 nightly 构建。

</div>
</details>
</section>

## 随附的 PHP 运行时 {#the-bundled-php-runtime}

发布软件包和归档文件使用 `--disable-all` 及以下扩展集构建 PHP：

- **运行时基础：**`session`、`filter`、`mbstring`（Linux 和 macOS 上不含 `mbregex`）、`iconv`、`ctype`、`tokenizer`、`fileinfo`、`phar` 和 `posix`（Linux 和 macOS）。
- **OPcache 和 PCRE：**在 Linux 和 macOS 上启用 JIT。在 PHP 8.4 上，OPcache 作为独立的 `opcache.so`（Windows 上为 `php_opcache.dll`）分发。请参阅 [php.ini](#php-ini)。
- **网络与压缩：**`openssl`、`curl`、`zlib`、`sockets`、`ftp`。
- **XML：**`libxml`、`dom`、`xml`、`simplexml`、`xmlreader`、`xmlwriter`。
- **数据库：**`PDO`、`pdo_sqlite`、`pdo_pgsql`、`sqlite3`、`pgsql`。
- **数学和国际化：**`bcmath`、`intl`。
- **序列化：**在 PHP 8.4 和 PHP 8.5 上包含 `igbinary`。Rapira 不随附 `redis`。
- **密码学：**`sodium`。
- **共享内存和 IPC（Linux 和 macOS）：**`shmop`、`sysvmsg`、`sysvsem`、`sysvshm`。
- **日期、图像元数据和翻译：**`calendar`、`exif`、`gettext`。
- **外部函数接口：**`ffi`。
- **核心 PHP 组件：**`Core`、`standard`、`SPL`、`date`、`json`、`hash`、`random`、`Reflection`。

Linux 和 macOS 发布版以及 PHP 8.6 Docker 镜像使用 `--disable-mbregex` 构建 `mbstring`。它们不包含 Oniguruma 以及 `mb_ereg*()` 和 `mb_split()` 函数。请改用带 `/u` 修饰符的 PCRE 函数；`/u` 要求输入为有效的 UTF-8，因此请先将非 UTF-8 字符串转换为 UTF-8。

如需添加此集合以外的扩展（例如 `pdo_mysql`、`mongodb` 或 `amqp`），无需重新构建 Rapira 即可安装或加载 ZTS 扩展。请参阅 [PHP 扩展](/zh/docs/php-extensions/)。仅当需要将额外扩展静态链接到 `libphp` 中时，才需从源码编译。请参阅[从源码构建](/zh/docs/intro/build-from-source)。

可在 `PHP_VERSION.txt` 中、通过 `PHP_VERSION` 或 `phpinfo()`，或在启用 `[observability.metrics]` 时通过 `rapira_build_info` 的 `php_version` 标签查看准确的 PHP 补丁版本。`rapira --version` 仅打印 Rapira 版本。

<section class="faq-section">
<details class="faq-item">
<summary>为什么在 PHP 8.4 上 <code>PHP_SAPI</code> 返回 <code>fastcgi</code>？</summary>
<div class="faq-answer">

PHP 8.4 将 OPcache 启动限制在固定 SAPI 名称列表中，因此 Rapira 在 PHP 8.4 上注册为 `fastcgi`。PHP 8.5 和 PHP 8.6 移除了该限制，因此 `PHP_SAPI` 和 `php_sapi_name()` 返回 `rapira`。`phpinfo()` 在所有版本上都将 *Server API* 报告为 `Rapira`。如果代码检查 `PHP_SAPI`，请同时接受这两个值。

</div>
</details>
</section>

## php.ini {#php-ini}

Linux 和 macOS 软件包及归档文件不包含 `php.ini`；除 `display_errors=0` 和 `log_errors=1` 外，PHP 使用内置默认值（请参阅[日志](/zh/docs/logging)）。Windows 归档文件包含启用随附 DLL 扩展的 `php.ini`。`php.ini` 中的设置会覆盖 Rapira 的默认值。将 `PHPRC` 指向文件或目录：

{{< code-group >}}
{{< code-tab label="Linux / macOS" >}}
```bash
PHPRC=/etc/rapira/php.ini rapira serve /etc/rapira/rapira.toml
```
{{< /code-tab >}}
{{< code-tab label="Windows" >}}
```powershell
$env:PHPRC = "C:\app\php.ini"
rapira serve C:\app\rapira.toml
```
{{< /code-tab >}}
{{< /code-group >}}

设置 `PHP_INI_SCAN_DIR` 可从指定目录加载额外的 `.ini` 文件。如需通过 `php.ini` 加载外部 ZTS `.so` 扩展，请参阅[独立静态与动态二进制文件](/zh/docs/php-extensions/#standalone)。

在 Linux 和 macOS 上使用 PHP 8.4 时，OPcache 是独立的 `opcache.so` 文件，PHP 不会自动加载。请在 `php.ini` 中添加其绝对路径：

```ini
; deb 或 RPM 软件包
zend_extension=/usr/lib/rapira/opcache.so
; 位于 /opt/rapira 的压缩包
;zend_extension=/opt/rapira/lib/rapira/opcache.so
```

PHP 8.5 和 PHP 8.6 已将 OPcache 内置在 `libphp` 中，因此请省略该行。

除非设置了非空的 `PHPRC` 值，否则打包后的可执行文件会忽略主机 `php.ini` 文件和 `PHP_INI_SCAN_DIR`。请向 `rapira pack` 传入 `--php-ini` 以嵌入应用 `php.ini`。请参阅[打包应用](/zh/docs/packing#php-ini-opcache)。

<section class="faq-section">
<details class="faq-item">
<summary>PHP 默认在哪些位置查找 <code>php.ini</code>？</summary>
<div class="faq-answer">

PHP 先检查 `PHPRC`，然后检查其编译时默认路径。在[静态 Linux 二进制文件](#static-linux)上，默认路径为 `/etc/rapira/php` 和 `/etc/rapira/php/conf.d`。在 Windows 上，PHP 检查包含 `rapira.exe` 的目录。在动态 Linux 和 macOS 构建上，构建时路径通常在目标主机上不存在。Rapira 不会从当前工作目录读取 `php.ini`。

</div>
</details>
<details class="faq-item">
<summary>为什么文件命名为 <code>php.ini</code> 而不是 <code>php-rapira.ini</code>？</summary>
<div class="faq-answer">

PHP 先检查 `php-<sapi-name>.ini`，然后检查 `php.ini`。由于 PHP 8.4 上的 SAPI 名称是 `fastcgi`，而 PHP 8.5 和 PHP 8.6 上是 `rapira`，因此使用普通的 `php.ini` 可兼容所有 PHP 版本。

</div>
</details>
</section>

## 平台支持与更新

生产部署请使用 Linux。macOS 和 Windows 构建用于本地开发。

- **Linux 软件包：**尚无 `apt` 或 `yum` 软件源。请下载并安装新的 `.deb` 或 `.rpm` 文件进行就地升级。
- **Homebrew：**运行 `brew update` 和 `brew upgrade rapira`（或 `rapira-php85`）进行就地升级。
- **归档文件：**将新版本解压到旧目录旁边并切换符号链接，保留上一个目录以便回滚。
- **Nightly 构建：**`main` 分支上成功的 CI 运行会将 PGO 优化的 Linux 归档文件和校验和上传到 `nightly` 预发布（不包含 `.deb`、`.rpm` 或静态 Linux 归档文件）。如果新的 Rust 工具链发布时 CI 尚未发布匹配的配置文件，nightly 构建会回退到非 PGO 编译。nightly 归档链接见[下载页](/zh/download/)，nightly 容器标签见 [Docker](#docker)。
- **macOS：**支持 **macOS 26 或更高版本**上的 **Apple Silicon**（`aarch64`），不提供 Intel 构建。二进制文件采用未经公证的 ad hoc 签名，因此首次运行时 macOS 可能会提示确认。
- **Windows：**支持 Windows 10、Windows 11 和 Windows Server 上的 `x86_64`，以及 Windows 11 上的 `arm64`。需要安装 [Microsoft Visual C++ Redistributable](https://learn.microsoft.com/en-us/cpp/windows/latest-supported-vc-redist)。
