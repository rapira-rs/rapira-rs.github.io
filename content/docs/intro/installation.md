---
title: Installation
description: Install Rapira on Linux, macOS, Windows, or Docker. Verify checksums and configure php.ini.
---

Each Rapira package or archive bundles the `rapira` executable and an embedded thread-safe (ZTS) PHP runtime. Serving HTTP and gRPC requires no separate `php` binary on the host. Packages, archives, and Distroless images omit `php-fpm`, and run PHP scripts via `rapira php` in Rapira v0.12.0 and later. See [Running PHP CLI commands](/docs/cli/#php-cli).

<section class="faq-section">
<details class="faq-item">
<summary>What is <code>libphp</code>, and why does Rapira bundle PHP?</summary>
<div class="faq-answer">

PHP builds several Server Application Programming Interfaces (SAPIs). `cli` produces `php`, `fpm` produces `php-fpm`, and `embed` produces a shared library (`libphp.so`, `libphp.dylib`, or `php8ts.dll`). Rapira uses the embed SAPI so the server controls request lifecycles directly without FastCGI or sockets.

Most operating systems do not ship a thread-safe (ZTS) embed build of PHP. Homebrew PHP omits the embed SAPI, and distribution packages such as `libphpX.Y-embed`, `php-embedded`, and `php-embed` are usually non-thread-safe (NTS). Each Rapira release builds ZTS PHP from the official PHP source archive and bundles it with the binary.

</div>
</details>
</section>

## Choosing a PHP version {#choosing-a-php-version}

Each release file name contains `php8.4`, `php8.5`, or `php8.6`. Select `php8.6` unless your application needs PHP 8.4 or PHP 8.5 (for example, `igbinary`).

Running multiple workers with OPcache enabled requires the [PHP thread-locking fix](https://github.com/php/php-src/commit/36c6d1f500f7ec477f6eae0b0f5c46b041d82347) from PHP 8.4.29, 8.5.14, or 8.6.1 and newer. Older patch releases (such as PHP 8.6.0) exit with code `1` on Linux and macOS when OPcache runs with multiple workers. Because PHP 8.5 and 8.6 enable OPcache by default, apply one of these options on unfixed releases:

- Upgrade to PHP 8.4.29, 8.5.14, 8.6.1, or newer.
- Set total workers across all pools to `1`.
- Set `opcache.enable = 0` in `php.ini`.

Rapira does not use or modify any installed system PHP, `php-fpm`, or Homebrew PHP. Run `bin/console` and `artisan` with `rapira php`, or use a host `php` binary or standard Docker image for Composer. See [Running PHP CLI commands](/docs/cli/#php-cli).

<section class="faq-section">
<details class="faq-item">
<summary>Why does each PHP minor version have its own Rapira build?</summary>
<div class="faq-answer">

The PHP binary interface (ABI) changes between minor versions. Each `rapira` binary links to one PHP minor version and cannot swap runtimes across minor versions.

</div>
</details>
<details class="faq-item">
<summary>How do I switch PHP minor versions?</summary>
<div class="faq-answer">

With `.deb` or `.rpm` packages, install the package for the target PHP version. The package manager replaces the previous Rapira package automatically. All versions share the same paths and declare `provides`, `conflicts`, and `replaces` (or `obsoletes` for RPM). With Homebrew, `rapira` and `rapira-php85` conflict on the `rapira` binary. Unlink the active formula before you install or link the other formula. Archive installations live in separate directories and can coexist on the same host.

</div>
</details>
</section>

## Release artifacts

Use the [Download page](/download/) to pick your operating system, architecture, PHP version, and package format, and to copy the SHA-256 checksum.

- **Linux:** `.deb`, `.rpm`, [Homebrew](#homebrew) (`x86_64` and `arm64`, PHP 8.5 and PHP 8.6), dynamic `.tar.gz`, and [static Linux binaries](#static-linux) (`-static.tar.gz`, PHP 8.5 and PHP 8.6 only).
- **macOS:** [Homebrew](#homebrew) (PHP 8.5 and PHP 8.6) and Apple Silicon (`aarch64`) `.tar.gz` archives for macOS 26 or newer.
- **Windows:** PowerShell installer and `.zip` archives for `x86_64` (Windows 10, Windows 11, Windows Server) and `arm64` (Windows 11).

Linux `x86_64` and `arm64` packages, archives, static binaries, and glibc Docker images (`trixie` and `distroless`) use Profile-Guided Optimization (PGO) in Rapira v0.12.0 and later. CI collects each native profile on real HTTP, gRPC, and database workloads. Alpine (`musl`), macOS, and Windows builds do not use PGO.

Verify every downloaded file against its `SHA256SUMS.txt` file before installation. See [Verifying checksums](#verifying-checksums).

## Debian and Ubuntu

Download the `.deb` package and install it with `apt`:

```bash
curl -LO https://github.com/rapira-rs/rapira/releases/download/v0.12.0/rapira-php8.6_0.12.0-1_amd64.deb
sudo apt install ./rapira-php8.6_0.12.0-1_amd64.deb
rapira --version
```

The package installs `/usr/bin/rapira`, `/usr/lib/rapira/libphp.so` (plus required libraries and `opcache.so` on PHP 8.4), and documentation under `/usr/share/doc/rapira/`. It does not install a systemd unit, `rapira.toml`, or `php.ini`. See [Running in production](/docs/deployment) for systemd setup.

PHP 8.4 and 8.5 packages require glibc 2.34 and OpenSSL 3.0+ (Debian 12, Ubuntu 22.04, Ubuntu 24.04). PHP 8.6 packages require glibc 2.34 and OpenSSL 3.3+ (Debian 13, Ubuntu 26.04). On Debian 12 or Ubuntu 24.04, install PHP 8.4 or 8.5 packages, or use a [static Linux binary](#static-linux).

## RHEL, Rocky, and Fedora

Download the `.rpm` package and install it with `dnf`:

```bash
curl -LO https://github.com/rapira-rs/rapira/releases/download/v0.12.0/rapira-php8.6-0.12.0-1.x86_64.rpm
sudo dnf install ./rapira-php8.6-0.12.0-1.x86_64.rpm
rapira --version
```

PHP 8.4 and PHP 8.5 RPMs require glibc 2.34 and OpenSSL 3.0 or newer (RHEL 9, Rocky 9, AlmaLinux 9, Fedora). PHP 8.6 RPMs require OpenSSL 3.3 and RHEL 9.7 or newer.

## Homebrew {#homebrew}

Install Rapira from [rapira-rs/homebrew-tap](https://github.com/rapira-rs/homebrew-tap) on Apple Silicon macOS (macOS 26 or newer) and Linux (`x86_64` and `arm64`):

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

The `rapira` formula installs embedded ZTS PHP 8.6, and `rapira-php85` installs embedded ZTS PHP 8.5. Both formulas use the official release archives: dynamic bundles on macOS and [static Linux binaries](#static-linux) on Linux. Neither formula depends on the Homebrew `php` formula. For PHP 8.4, use a `.deb` package, an `.rpm` package, or an archive.

Each formula installs its files under Homebrew's `libexec` directory and links only `rapira` into `bin`. Unlink the active formula before you install or link the other PHP version:

```bash
brew unlink rapira
brew install rapira-rs/tap/rapira-php85
# Or link it if rapira-php85 is already installed:
brew link rapira-php85
```

## Archives on Linux, macOS, and Windows

Each archive unpacks into a self-contained directory:

- **Linux and macOS (`.tar.gz`):** `bin/rapira`, `lib/rapira/` (`libphp.so` or `libphp.dylib`, runtime libraries, and `opcache.so` on PHP 8.4), `share/php/PHP_VERSION.txt`, `share/rapira/pgo.json` (on PGO-optimized Linux archives), `README.md`, and `LICENSE`.
- **Windows (`.zip`):** `rapira.exe`, `php8ts.dll`, runtime DLLs, `ext\`, `php.ini`, `PHP_VERSION.txt`, `README.md`, and `LICENSE`.

Install Rapira for your platform:

{{< code-group >}}
{{< code-tab label="Linux" >}}
```bash
curl -LO https://github.com/rapira-rs/rapira/releases/download/v0.12.0/rapira-v0.12.0-php8.6-linux-x86_64.tar.gz
tar xzf rapira-v0.12.0-php8.6-linux-x86_64.tar.gz
sudo mv rapira-v0.12.0-php8.6-linux-x86_64 /opt/rapira
sudo ln -s /opt/rapira/bin/rapira /usr/local/bin/rapira
rapira --version
```
{{< /code-tab >}}
{{< code-tab label="macOS" >}}
```bash
curl -LO https://github.com/rapira-rs/rapira/releases/download/v0.12.0/rapira-v0.12.0-php8.6-macos-aarch64.tar.gz
tar xzf rapira-v0.12.0-php8.6-macos-aarch64.tar.gz
sudo mv rapira-v0.12.0-php8.6-macos-aarch64 /opt/rapira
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

### Static Linux binaries {#static-linux}

Tagged releases include static Linux archives for PHP 8.5 and PHP 8.6 on `x86_64` and `aarch64` (`-static.tar.gz`). Each archive links `libphp.a` and its extension libraries into one `rapira` executable with no `lib/rapira/` directory. Static archives in Rapira v0.12.0 and later use native Linux PGO profiles and record provenance in `share/rapira/pgo.json`. Nightly builds do not include static archives.

Install the static binary on `PATH`:

```bash
curl -LO https://github.com/rapira-rs/rapira/releases/download/v0.12.0/rapira-v0.12.0-php8.6-linux-x86_64-static.tar.gz
tar xzf rapira-v0.12.0-php8.6-linux-x86_64-static.tar.gz
sudo install -m 0755 rapira-v0.12.0-php8.6-linux-x86_64-static/bin/rapira /usr/local/bin/rapira
rapira --version
```

The static binary requires glibc 2.34 or newer and does not require a host OpenSSL version match. It exports PHP symbols so external `dlopen()` extensions still load. See [Standalone static and dynamic binaries](/docs/php-extensions/#standalone). If you do not set `SSL_CERT_FILE` or `SSL_CERT_DIR`, Rapira probes standard system CA bundle paths at startup. Combine a static binary with [`rapira pack`](/docs/packing) to build one self-contained executable for your PHP application.

### Installation without root or administrator privileges

Keep the complete unpacked directory in your user profile and add the binary to your user `PATH`:

{{< code-group >}}
{{< code-tab label="Linux" >}}
```bash
mkdir -p "$HOME/.local/opt" "$HOME/.local/bin"
mv rapira-v0.12.0-php8.6-linux-x86_64 "$HOME/.local/opt/rapira"
ln -s "$HOME/.local/opt/rapira/bin/rapira" "$HOME/.local/bin/rapira"
"$HOME/.local/bin/rapira" --version
```
{{< /code-tab >}}
{{< code-tab label="macOS" >}}
```bash
mkdir -p "$HOME/.local/opt" "$HOME/.local/bin"
mv rapira-v0.12.0-php8.6-macos-aarch64 "$HOME/.local/opt/rapira"
ln -s "$HOME/.local/opt/rapira/bin/rapira" "$HOME/.local/bin/rapira"
"$HOME/.local/bin/rapira" --version
```
{{< /code-tab >}}
{{< code-tab label="Windows" >}}
```powershell
# Installs to %LOCALAPPDATA%\Programs\Rapira and updates your user PATH without administrator privileges.
irm https://rapira.rs/install.ps1 | iex
rapira --version
```
{{< /code-tab >}}
{{< /code-group >}}

Add `$HOME/.local/bin` to `PATH` on Linux or macOS if your shell does not include it.

> [!WARNING]
> Dynamic builds locate their bundled PHP libraries relative to the executable. Keep the unpacked directory intact. On Linux and macOS, create a symbolic link to `bin/rapira` instead of copying `bin/rapira` to `/usr/local/bin/`.

<section class="faq-section">
<details class="faq-item">
<summary>Why does a symbolic link work when copying <code>bin/rapira</code> fails?</summary>
<div class="faq-answer">

Dynamic binaries embed a relative rpath (`$ORIGIN/../lib/rapira` on Linux, `@loader_path/../lib/rapira` on macOS). The loader resolves a symbolic link before it resolves the rpath, so the binary finds the adjacent `lib/rapira` directory. A copied binary in `/usr/local/bin` has no adjacent `lib/rapira` directory and fails to load `libphp`.

</div>
</details>
<details class="faq-item">
<summary>Which host libraries do dynamic archives require?</summary>
<div class="faq-answer">

- **Linux:** `lib/rapira/` bundles `libphp.so`, ICU, libxml2, SQLite, and libpq. The host must provide OpenSSL 3.0 (OpenSSL 3.3+ for PHP 8.6), libcurl, zlib, and libstdc++. `.deb` and `.rpm` packages declare these dependencies automatically.
- **macOS:** `lib/rapira/` bundles `libphp.dylib` and all non-system libraries.
- **Windows:** Install the [Microsoft Visual C++ Redistributable](https://learn.microsoft.com/en-us/cpp/windows/latest-supported-vc-redist) matching your architecture (`x64` or `ARM64`).

</div>
</details>
</section>

## Windows details {#windows}

The PowerShell installer works in Windows PowerShell 5.1 and PowerShell 7:

```powershell
irm https://rapira.rs/install.ps1 | iex
```

The installer detects your architecture (`x86_64` or `arm64`), downloads the latest stable release, and verifies the SHA-256 checksum. It unpacks the bundle into `%LOCALAPPDATA%\Programs\Rapira`, configures `extension_dir` in `php.ini`, and adds that folder to your user `PATH`. It fails if the target directory already exists.

Run Rapira from any directory after installation:

```powershell
rapira serve C:\app\rapira.toml
```

To pick a specific PHP version (`8.4`, `8.5`, or `8.6`) or another install directory, download `install.ps1` and pass `-PhpVersion` or `-InstallDirectory`. If you extract a Windows `.zip` archive manually from the [Download page](/download/), keep `rapira.exe`, `php8ts.dll`, runtime DLLs, `ext\`, and `php.ini` in the same folder. Run `.\rapira.exe` from that folder, or set `extension_dir` in `php.ini` to the absolute `ext` path.

## Verifying checksums {#verifying-checksums}

Verify your downloaded file against the release checksum file before installation:

{{< code-group >}}
{{< code-tab label="Linux" >}}
```bash
curl -LO https://github.com/rapira-rs/rapira/releases/download/v0.12.0/rapira-v0.12.0-SHA256SUMS.txt
sha256sum -c --ignore-missing rapira-v0.12.0-SHA256SUMS.txt
```
{{< /code-tab >}}
{{< code-tab label="macOS" >}}
```bash
curl -LO https://github.com/rapira-rs/rapira/releases/download/v0.12.0/rapira-v0.12.0-SHA256SUMS.txt
grep rapira-v0.12.0-php8.6-macos-aarch64.tar.gz rapira-v0.12.0-SHA256SUMS.txt | shasum -a 256 -c
```
{{< /code-tab >}}
{{< code-tab label="Windows" >}}
```powershell
$file = "rapira-v0.12.0-php8.6-windows-x86_64.zip"
$expected = "<sha256-from-download-page>"
if ((Get-FileHash $file -Algorithm SHA256).Hash -ne $expected) { throw "Checksum mismatch" }
```
{{< /code-tab >}}
{{< /code-group >}}

## Docker {#docker}

The `ghcr.io/rapira-rs/rapira` repository publishes multi-architecture images (`linux/amd64` and `linux/arm64`) for PHP 8.4, 8.5, and 8.6. Available suites are Debian Trixie (`trixie`, default), Alpine (`alpine`, `musl`), and Distroless Debian 13 (`distroless`, `nonroot`). Standard `trixie` and `alpine` images build on the [official PHP images](https://hub.docker.com/_/php): `php:8.4-zts-trixie`, `php:8.5-zts-trixie`, and `php:8.6-cli-trixie` for Debian, and `php:8.4-zts-alpine`, `php:8.5-zts-alpine`, and `php:8.6-cli-alpine` for Alpine. Official PHP 8.6 CLI images include ZTS and the embed library. Add your application directly on top of the image:

> [!NOTE]
> **Upgrading from v0.9?** The image is now a complete Debian Trixie ZTS PHP image instead of a `scratch` payload for `COPY --from`. See [Breaking changes and how to upgrade](/docs/releases/#v0-10-0-breaking-changes).

```dockerfile
FROM ghcr.io/rapira-rs/rapira:php8.6
COPY . /app
```

The container starts `rapira serve /app/rapira.toml`. Start containers with `docker run --init` so an init process reaps exited child processes. Place `rapira.toml` in `/app`:

```toml
[http]
listen = ":8000"

[http.pool]
entrypoint = "/app/public/index.php"
mode = "classic"
```

Each image contains `/usr/local/bin/rapira`, `/usr/local/lib/libphp.so`, bundled extensions, and `/usr/local/etc/php/conf.d`. The `PHP_VERSION` constant holds the exact PHP patch version, and standard `trixie` and `alpine` images also set the `PHP_VERSION` environment variable. On PHP 8.4, OPcache ships as `opcache.so` with an enabling INI file. PHP 8.5 and 8.6 build OPcache into `libphp.so`.

All images (`trixie`, `alpine`, and Distroless) support `rapira php` for scripts, `bin/console`, and `artisan`. Standard `trixie` and `alpine` images keep `/usr/local/bin/php` for Composer but omit Composer itself. See [Running PHP CLI commands](/docs/cli/#php-cli).

All images bundle `bcmath`, `intl`, `mbstring`, `pdo_pgsql`, `pgsql`, and `sodium`. PHP 8.6 images build `mbstring` with `--disable-mbregex` (no Oniguruma). PHP 8.4 and PHP 8.5 images also bundle `igbinary`. Rapira does not bundle the `redis` extension.

Standard `trixie` and `alpine` images keep the official PHP helper scripts: `docker-php-ext-install`, `docker-php-ext-enable`, `docker-php-ext-configure`, `docker-php-source`, and `docker-php-entrypoint`. Install only ZTS-compatible extensions:

```dockerfile
FROM ghcr.io/rapira-rs/rapira:php8.6
RUN docker-php-ext-install pdo_mysql
COPY . /app
```

PHP 8.6 images omit `pecl` and `pear`, matching the official PHP 8.6 images. Use [PIE](https://github.com/php/pie) on PHP 8.6, or `pecl` on PHP 8.4 and 8.5, for third-party extensions (for example, `mongodb` and `amqp`). See [Standard Docker image](/docs/php-extensions/#standard-docker).

Both `amd64` and `arm64` glibc Docker images (`trixie` and `distroless`) use native Linux PGO profiles in Rapira v0.12.0 and later, and in nightly builds. Alpine (`musl`) images do not use PGO. Nightly glibc images fall back to non-PGO compilation if a new Rust toolchain is released before a matching profile exists. Docker mounts the profile only during compilation, so profile files do not enter image layers.

All published tags are multi-architecture OCI image indexes (`linux/amd64` and `linux/arm64`). The default suite is `trixie`, and the default PHP version for shorthand tags is `8.6`:

| Tag | Target |
| --- | --- |
| `X.Y.Z-php<minor>-trixie`, `X.Y.Z-php<minor>-alpine`, `X.Y.Z-php<minor>-distroless` | One release for a specific PHP minor (`8.4`, `8.5`, `8.6`) and suite. For the newest release, an upstream base update moves these tags to a rebuilt image. |
| `X.Y-php<minor>-trixie`, `X.Y-php<minor>-alpine`, `X.Y-php<minor>-distroless` | Newest stable release for that `X.Y` version, PHP minor, and suite. |
| `php<minor>-trixie`, `php<minor>-alpine`, `php<minor>-distroless` | Newest stable release for that PHP minor and suite. |
| `X.Y.Z-php<minor>`, `X.Y-php<minor>`, `php<minor>` | Default-suite (`trixie`) aliases for each PHP minor. |
| `X.Y.Z`, `X.Y`, `latest` | Default-PHP (`8.6`) and default-suite (`trixie`) shorthands in v0.12.0 and later. |
| `X.Y.Z-trixie`, `X.Y.Z-alpine`, `X.Y.Z-distroless`, `X.Y-trixie`, `X.Y-alpine`, `X.Y-distroless`, `trixie`, `alpine`, `distroless` | Default-PHP (`8.6`) suite shorthands in v0.12.0 and later. |
| `nightly-php<minor>-trixie`, `nightly-php<minor>-alpine`, `nightly-php<minor>-distroless`, `nightly-php<minor>` | Newest nightly build for each PHP minor and suite (`nightly-php<minor>` aliases `trixie`). |
| `nightly`, `nightly-trixie`, `nightly-alpine`, `nightly-distroless` | Newest nightly build for the default PHP minor (`8.6`); `nightly` aliases `trixie`. |

In Rapira v0.12.0 and later, CI pushes per-architecture images by digest and does not publish `-amd64` or `-arm64` tags. Pin an explicit PHP minor tag in production (for example, `0.12-php8.6-alpine` or `php8.6-distroless`). That prevents a future default PHP update from changing your PHP ABI.

### Base images and automatic updates {#base-images}

Debian Trixie images use the [official PHP images](https://hub.docker.com/_/php) (`php:8.4-zts-trixie`, `php:8.5-zts-trixie`, and `php:8.6-cli-trixie`). Alpine images use `php:8.4-zts-alpine`, `php:8.5-zts-alpine`, and `php:8.6-cli-alpine`. Distroless images use `gcr.io/distroless/cc-debian13:nonroot`. A GitHub Actions workflow monitors those upstream digests. When a base image updates, CI rebuilds the newest Rapira release on that digest and moves its tags. Images receive PHP patches and base OS fixes without a new Rapira release.

### Alpine images {#alpine}

`-alpine` tags use Alpine Linux (`musl`) with the official PHP Alpine images. Each image includes `/usr/local/bin/rapira`, `/usr/local/bin/php`, the same bundled PHP extensions, `docker-php-ext-*` helpers, and `apk` instead of `apt-get`. Alpine images are smaller than Debian Trixie images, and they do not use PGO.

```dockerfile
FROM ghcr.io/rapira-rs/rapira:php8.6-alpine
COPY . /app
```

### Distroless images {#distroless}

`-distroless` tags use `gcr.io/distroless/cc-debian13:nonroot` as the final stage. Each image contains `/usr/local/bin/rapira`, `/usr/local/lib/libphp.so`, the same bundled PHP extensions as the standard image, `/usr/local/etc/php/conf.d`, CA certificates (`/etc/ssl/certs/ca-certificates.crt`), and time zone data. The container runs as UID `65532` (`nonroot`) with `WORKDIR /app` and starts `rapira serve /app/rapira.toml`.

Distroless images omit `/bin/sh`, `apt`, the `php` CLI, and `docker-php-ext-install`. Build dependencies, Composer packages, and framework caches in a Debian `trixie` builder stage (for example, `php8.6` or `php8.6-trixie`, not `-alpine`). Then copy the application into the Distroless image:

```dockerfile
FROM ghcr.io/rapira-rs/rapira:php8.6 AS builder
WORKDIR /app
COPY . /app
# Run Composer and framework cache warmup here.

FROM ghcr.io/rapira-rs/rapira:php8.6-distroless
COPY --from=builder /app /app
```

To add PHP extensions (for example, `mongodb` or `amqp`) to a Distroless container, compile them in the Debian `trixie` builder stage. Copy the `.so`, `.ini`, and any extra runtime shared libraries into Distroless. See [Distroless Docker image](/docs/php-extensions/#distroless-docker) and [Running PHP CLI commands](/docs/cli/#php-cli).

Run the container with a read-only root filesystem and a writable `/tmp` mount:

```bash
docker run --init --read-only --tmpfs /tmp:rw,mode=1777 -p 8000:8000 my-app
```

Mount writable paths for runtime files such as logs, sessions, or caches, or send them to `stderr` and external storage. If you run without `--read-only`, give UID `65532` ownership of writable directories with `COPY --from=builder --chown=65532:65532`.

Dispatcher mode spools multipart uploads under `/tmp` by default, so `/tmp` must stay writable unless `http.uploads.dir` points elsewhere. Because Distroless omits `/bin/sh`, PHP `exec()`, `shell_exec()`, `system()`, `passthru()`, `popen()`, and string-form `proc_open()` fail with `ENOENT`. Use array-form `proc_open()` to run an executable directly.

On PHP 8.5 and PHP 8.6, you can run `rapira pack` in the builder stage. Then copy only the packed binary into the Distroless image with no `/app` directory. See [Packing an application](/docs/packing).

### Verifying image provenance {#verify-image-provenance}

In Rapira v0.12.0 and later, CI attaches a signed SLSA v1.0 build provenance attestation to each OCI index in GHCR. Nightly builds also include this attestation. Verify an image before deployment with the [GitHub CLI](https://cli.github.com/):

```bash
gh attestation verify oci://ghcr.io/rapira-rs/rapira:latest -R rapira-rs/rapira
```

Replace `latest` with a release tag from Rapira v0.12.0 or newer (for example, `0.12.0`, `php8.6-distroless`, or `php8.6-alpine`), or a `nightly` tag (`nightly-alpine`).

<section class="faq-section">
<details class="faq-item">
<summary>What does a nightly tag point at?</summary>
<div class="faq-answer">

Each successful CI run on `main` publishes immutable `X.Y.Z-nightly.<short-sha>-php<minor>-trixie`, `X.Y.Z-nightly.<short-sha>-php<minor>-alpine`, `X.Y.Z-nightly.<short-sha>-php<minor>-distroless`, and `X.Y.Z-nightly.<short-sha>-php<minor>` tags, where `<short-sha>` is the seven-character commit SHA. Moving aliases (for example, `nightly`, `nightly-alpine`, `nightly-distroless`, and `nightly-php8.6`) point to that build. The registry keeps the ten newest nightly builds.

</div>
</details>
</section>

## The bundled PHP runtime {#the-bundled-php-runtime}

Release packages and archives build PHP with `--disable-all` and this extension set:

- **Runtime basics:** `session`, `filter`, `mbstring` (without `mbregex` on Linux and macOS), `iconv`, `ctype`, `tokenizer`, `fileinfo`, `phar`, and `posix` (Linux and macOS).
- **OPcache and PCRE:** JIT enabled on Linux and macOS. On PHP 8.4, OPcache ships as a separate `opcache.so` (or `php_opcache.dll` on Windows). See [php.ini](#php-ini).
- **Networking and compression:** `openssl`, `curl`, `zlib`, `sockets`, `ftp`.
- **XML:** `libxml`, `dom`, `xml`, `simplexml`, `xmlreader`, `xmlwriter`.
- **Databases:** `PDO`, `pdo_sqlite`, `pdo_pgsql`, `sqlite3`, `pgsql`.
- **Math and internationalization:** `bcmath`, `intl`.
- **Serialization:** `igbinary` on PHP 8.4 and PHP 8.5. Rapira does not bundle `redis`.
- **Cryptography:** `sodium`.
- **Shared memory and IPC (Linux and macOS):** `shmop`, `sysvmsg`, `sysvsem`, `sysvshm`.
- **Dates, metadata, and translations:** `calendar`, `exif`, `gettext`.
- **Foreign function interface:** `ffi`.
- **Core PHP components:** `Core`, `standard`, `SPL`, `date`, `json`, `hash`, `random`, `Reflection`.

Linux and macOS releases and PHP 8.6 Docker images build `mbstring` with `--disable-mbregex`. They omit Oniguruma and the `mb_ereg*()` and `mb_split()` functions. Use PCRE functions with the `/u` modifier instead; `/u` requires valid UTF-8 input, so convert non-UTF-8 strings to UTF-8 first.

To add extensions outside this set, such as `pdo_mysql`, `mongodb`, or `amqp`, install or load ZTS extensions without rebuilding Rapira. See [PHP extensions](/docs/php-extensions/). Compile from source only if you want extra extensions statically linked into `libphp`. See [Build from source](/docs/intro/build-from-source).

Check the exact PHP patch version in `PHP_VERSION.txt`, via `PHP_VERSION` or `phpinfo()`, or through the `php_version` label of `rapira_build_info` when you enable `[observability.metrics]`. `rapira --version` prints only the Rapira version.

<section class="faq-section">
<details class="faq-item">
<summary>Why does <code>PHP_SAPI</code> return <code>fastcgi</code> on PHP 8.4?</summary>
<div class="faq-answer">

PHP 8.4 restricts OPcache startup to a fixed list of SAPI names, so Rapira registers as `fastcgi` on PHP 8.4. PHP 8.5 and PHP 8.6 removed that restriction, so `PHP_SAPI` and `php_sapi_name()` return `rapira`. `phpinfo()` reports *Server API* as `Rapira` on all versions. Accept both values if your code checks `PHP_SAPI`.

</div>
</details>
</section>

## php.ini {#php-ini}

Linux and macOS packages and archives include no `php.ini`; PHP uses built-in defaults except `display_errors=0` and `log_errors=1` (see [Logging](/docs/logging)). Windows archives include a `php.ini` that enables bundled DLL extensions. A setting in `php.ini` overrides Rapira's defaults. Point `PHPRC` to a file or directory:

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

Set `PHP_INI_SCAN_DIR` to load additional `.ini` files from a directory. See [Standalone static and dynamic binaries](/docs/php-extensions/#standalone) to load external ZTS `.so` extensions via `php.ini`.

On Linux and macOS with PHP 8.4, OPcache is a separate `opcache.so` file that PHP does not load automatically. Add its absolute path to `php.ini`:

```ini
; deb or RPM package
zend_extension=/usr/lib/rapira/opcache.so
; tarball in /opt/rapira
;zend_extension=/opt/rapira/lib/rapira/opcache.so
```

PHP 8.5 and PHP 8.6 include OPcache in `libphp`, so omit this line.

A packed executable ignores host `php.ini` files and `PHP_INI_SCAN_DIR` unless you set a non-empty `PHPRC` value. Pass `--php-ini` to `rapira pack` to embed an application `php.ini`. See [Packing an application](/docs/packing#php-ini-opcache).

<section class="faq-section">
<details class="faq-item">
<summary>Where does PHP search for <code>php.ini</code> by default?</summary>
<div class="faq-answer">

PHP checks `PHPRC` first, then its compiled default path. On [static Linux binaries](#static-linux), that default path is `/etc/rapira/php` and `/etc/rapira/php/conf.d`. On Windows, PHP checks the directory that contains `rapira.exe`. On dynamic Linux and macOS builds, the build-time path usually does not exist on the target host. Rapira does not read `php.ini` from the current working directory.

</div>
</details>
<details class="faq-item">
<summary>Why name the file <code>php.ini</code> instead of <code>php-rapira.ini</code>?</summary>
<div class="faq-answer">

PHP checks `php-<sapi-name>.ini` and then `php.ini`. The SAPI name is `fastcgi` on PHP 8.4 and `rapira` on PHP 8.5 and 8.6. Plain `php.ini` works across all PHP versions.

</div>
</details>
</section>

## Platform support and updates

Use Linux for production deployments. Use macOS and Windows builds for local development.

- **Linux packages:** No `apt` or `yum` repository exists yet. Download and install the new `.deb` or `.rpm` file to upgrade in place.
- **Homebrew:** Upgrade in place with `brew update` and `brew upgrade rapira` (or `rapira-php85`).
- **Archives:** Extract the new version beside the old directory and switch the symbolic link. Keep the previous directory for rollback.
- **Nightly builds:** Successful CI runs on `main` upload PGO-optimized Linux archives and checksums to the `nightly` prerelease (without `.deb`, `.rpm`, or static Linux archives). Nightly builds fall back to non-PGO compilation if a new Rust toolchain ships before CI publishes a matching profile. Use the [Download page](/download/) for nightly archive links and [Docker](#docker) for nightly container tags.
- **macOS:** Supports **Apple Silicon** (`aarch64`) on **macOS 26 or newer**. There is no Intel build. The binary uses an ad hoc signature without notarization, so macOS can prompt for confirmation on first run.
- **Windows:** Supports `x86_64` on Windows 10, Windows 11, and Windows Server, and `arm64` on Windows 11. Requires the [Microsoft Visual C++ Redistributable](https://learn.microsoft.com/en-us/cpp/windows/latest-supported-vc-redist).
