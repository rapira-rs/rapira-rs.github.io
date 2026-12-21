---
title: PHP 扩展
description: 在 Rapira Docker 镜像、Distroless 容器和独立二进制文件中安装额外的 ZTS PHP 扩展。
---

Rapira 发布版本包含[随附的 ZTS PHP 扩展集](/zh/docs/intro/installation/#the-bundled-php-runtime)（`bcmath`、`intl`、`mbstring`、`pdo_pgsql`、`pgsql`、`sodium`，以及 PHP 8.4 和 8.5 上的 `igbinary`）。如需添加 `pdo_mysql`、`mongodb` 或 `amqp` 等扩展，可在 Docker 中安装或通过 `php.ini` 加载 ZTS 扩展。除非需要将额外扩展静态链接到 `libphp` 中，否则无需重新编译 Rapira。

## 标准 Docker 镜像 {#standard-docker}

`ghcr.io/rapira-rs/rapira` 基于官方 Debian Trixie（`php:8.4-zts-trixie`、`php:8.5-zts-trixie` 和 `php:8.6-cli-trixie`，默认）以及 Alpine（`php:8.4-zts-alpine`、`php:8.5-zts-alpine` 和 `php:8.6-cli-alpine`）ZTS PHP 镜像发布标准镜像。两个套件都保留 `phpize`、`php-config`、位于 `/usr/local/include/php` 下的 PHP 头文件以及官方 PHP 辅助脚本（`docker-php-ext-install`、`docker-php-ext-configure`、`docker-php-ext-enable` 和 `docker-php-source`）。Debian Trixie 镜像包含 C 构建工具（`gcc`、`make`、`autoconf` 和 `pkg-config`）。Alpine 镜像默认不包含这些构建工具。`docker-php-ext-install` 会自动安装并在完成后移除 `$PHPIZE_DEPS`。在运行 `pie`、`pecl` 或手动 `phpize` 构建之前，请先运行 `apk add --no-cache --virtual .build-deps $PHPIZE_DEPS`。由于 `php-config` 指向 ZTS 构建，扩展会自动为 ZTS 编译。

### 核心 PHP 扩展 {#core-docker}

运行 `docker-php-ext-install` 可编译 PHP 源码归档中包含的扩展（例如 `pdo_mysql`、`gd` 或 `zip`）。当扩展需要系统库时，请先使用 `apt-get`（Debian Trixie）或 `apk add --no-cache`（Alpine）安装所需的 `-dev` 软件包。

```dockerfile
FROM ghcr.io/rapira-rs/rapira:php8.6
RUN docker-php-ext-install pdo_mysql
COPY . /app
```

### PECL 与 PIE 扩展 {#pecl-pie-docker}

使用 [PIE](https://github.com/php/pie) 或 `pecl` 安装第三方扩展（例如 `mongodb` 和 `amqp`）。PHP 8.6 镜像不含 `pecl` 和 `pear`，与官方 PHP 8.6 镜像保持一致。在 PHP 8.4、8.5 和 8.6 上可使用 PIE，在 PHP 8.4 和 8.5 上可使用 `pecl`。

{{< code-group >}}
{{< code-tab label="Trixie 上的 PIE (PHP 8.4 - 8.6)" >}}
```dockerfile
FROM ghcr.io/rapira-rs/rapira:php8.6

RUN --mount=type=bind,from=ghcr.io/php/pie:bin,source=/pie,target=/usr/local/bin/pie \
    set -eux; \
    apt-get update; \
    apt-get install -y --no-install-recommends \
        cmake librabbitmq4 librabbitmq-dev libsasl2-dev libssl-dev unzip; \
    pie install --no-cache php-amqp/php-amqp; \
    pie install --no-cache mongodb/mongodb-extension; \
    apt-get purge -y --auto-remove -o APT::AutoRemove::RecommendsImportant=false \
        cmake librabbitmq-dev libsasl2-dev libssl-dev unzip; \
    rm -rf /var/lib/apt/lists/*

COPY . /app
```
{{< /code-tab >}}
{{< code-tab label="Alpine 上的 PIE (PHP 8.4 - 8.6)" >}}
```dockerfile
FROM ghcr.io/rapira-rs/rapira:php8.6-alpine

RUN --mount=type=bind,from=ghcr.io/php/pie:bin,source=/pie,target=/usr/local/bin/pie \
    set -eux; \
    apk add --no-cache libsasl rabbitmq-c; \
    apk add --no-cache --virtual .build-deps \
        $PHPIZE_DEPS cyrus-sasl-dev openssl-dev rabbitmq-c-dev unzip; \
    pie install --no-cache php-amqp/php-amqp; \
    pie install --no-cache mongodb/mongodb-extension; \
    apk del --no-network .build-deps

COPY . /app
```
{{< /code-tab >}}
{{< code-tab label="Trixie 上的 PECL (PHP 8.4 和 8.5)" >}}
```dockerfile
FROM ghcr.io/rapira-rs/rapira:php8.5

RUN set -eux; \
    apt-get update; \
    apt-get install -y --no-install-recommends \
        cmake librabbitmq4 librabbitmq-dev libsasl2-dev libssl-dev; \
    pecl install amqp mongodb < /dev/null; \
    docker-php-ext-enable amqp mongodb; \
    apt-get purge -y --auto-remove -o APT::AutoRemove::RecommendsImportant=false \
        cmake librabbitmq-dev libsasl2-dev libssl-dev; \
    rm -rf /var/lib/apt/lists/*

COPY . /app
```
{{< /code-tab >}}
{{< /code-group >}}

- **PIE 构建挂载：**`--mount` 标志仅在该 `RUN` 步骤期间从 `ghcr.io/php/pie:bin` 挂载 `pie`。请在运行 `pie install` 前安装 `unzip`，以便 PIE 解压 zip 归档文件（Alpine 也需要 `unzip` 软件包，因为 BusyBox `unzip` 会拒绝 PIE 使用的选项顺序）。PIE 会为 ZTS 编译并自动运行 `docker-php-ext-enable`。
- **PECL 交互提示：**将 `/dev/null` 重定向到 `pecl install`，以便交互式配置提示自动采用默认值。然后运行 `docker-php-ext-enable`，在 `/usr/local/etc/php/conf.d/` 下写入 `.ini` 文件。
- **运行时库：**显式列出运行时库软件包（Debian Trixie 上为 `librabbitmq4`；Alpine 上为 `libsasl` 和 `rabbitmq-c`）。否则清除 `-dev` 软件包或 `.build-deps` 会一并移除已编译扩展在运行时所需的共享库。
- **手动源码归档构建：**你也可以不使用 `pecl` 或 PIE，直接从源码归档构建任意扩展。将其解压到 `/usr/src/php/ext/<name>` 并运行 `docker-php-ext-install <name>`，或者运行 `phpize`、`./configure`、`make`、`make install` 和 `docker-php-ext-enable <name>`。

## Distroless Docker 镜像 {#distroless-docker}

Distroless 标签（`-distroless`）使用 `gcr.io/distroless/cc-debian13:nonroot`，不包含 `/bin/sh`、`apt`、`phpize`、`pecl` 和 `docker-php-ext-install`。请在使用对应 `ghcr.io/rapira-rs/rapira` glibc 镜像的 Debian `trixie` builder 阶段（而非 `-alpine`）编译额外扩展。然后将编译好的 `.so` 文件、`.ini` 文件以及新增的运行时共享库复制到 Distroless 镜像中：

```dockerfile
FROM ghcr.io/rapira-rs/rapira:php8.6 AS builder

RUN --mount=type=bind,from=ghcr.io/php/pie:bin,source=/pie,target=/usr/local/bin/pie \
    set -eux; \
    apt-get update; \
    apt-get install -y --no-install-recommends \
        cmake librabbitmq-dev libsasl2-dev libssl-dev unzip; \
    pie install --no-cache php-amqp/php-amqp; \
    pie install --no-cache mongodb/mongodb-extension; \
    ext_dir="$(php-config --extension-dir)"; \
    mkdir -p "/ext-rootfs${ext_dir}" /ext-rootfs/usr/local/etc/php; \
    cp -a "${ext_dir}/amqp.so" "${ext_dir}/mongodb.so" "/ext-rootfs${ext_dir}/"; \
    cp -a /usr/local/etc/php/conf.d /ext-rootfs/usr/local/etc/php/conf.d; \
    ldd "${ext_dir}/amqp.so" "${ext_dir}/mongodb.so" \
        | awk '$2 == "=>" && $3 ~ /^\// && $3 !~ /^\/usr\/local\// && $1 !~ /^(libc|libm|libmvec|libdl|libpthread|librt|libutil|libresolv|libnsl|libanl|libnss_|ld-linux|libgcc_s|libstdc\+\+|libgomp|libssl|libcrypto|libz|libzstd)\.so/ { print $1 " " $3 }' \
        | sort -u \
        | while read -r soname path; do \
            case "$path" in \
                /lib/*) dst="/ext-rootfs/usr${path}" ;; \
                *) dst="/ext-rootfs${path}" ;; \
            esac; \
            dir="$(dirname "$dst")"; \
            mkdir -p "$dir"; \
            cp -L "$path" "${dir}/${soname}"; \
            chmod 0644 "${dir}/${soname}"; \
          done; \
    chmod 0644 "/ext-rootfs${ext_dir}"/*.so /ext-rootfs/usr/local/etc/php/conf.d/*.ini

WORKDIR /app
COPY . /app
# 在此处运行 Composer 和框架缓存预热。

FROM ghcr.io/rapira-rs/rapira:php8.6-distroless
COPY --from=builder /ext-rootfs/ /
COPY --from=builder /app /app
```

向 Distroless 镜像添加扩展时请注意以下规则：

- **匹配 PHP 次版本与 C 库：**将 Debian `trixie` builder 标签与对应的 Distroless 标签配对（例如 `php8.6` 或 `php8.6-trixie` 与 `php8.6-distroless`）。请勿在 `-alpine`（`musl`）阶段中构建 Distroless 扩展。
- **不依赖新 C 库的扩展：**`pdo_mysql` 或 `apcu` 等扩展仅需将 `.so` 文件放在 `$(php-config --extension-dir)` 中，并将 `.ini` 文件放在 `/usr/local/etc/php/conf.d/` 中。
- **依赖额外 C 库的扩展：**`amqp` 等扩展会链接 Distroless 未随附的外部库（如 `librabbitmq.so.4`）。请通过 `ldd` 找出这些库并复制到 `/usr/lib/...`，以便 PHP 加载扩展。
- **Distroless `/lib` 符号链接：**复制前将 `/lib/*` 路径规范化为 `/usr/lib/*`，避免 `COPY` 覆盖 Distroless 中的 `/lib` 符号链接。将权限设为 `0644`，确保 UID `65532`（`nonroot`）可以读取每个复制的文件。

## 独立静态与动态二进制文件 {#standalone}

独立的 Rapira 软件包、归档文件和静态二进制文件会导出 PHP 和 Zend 符号，以便在运行时加载外部 ZTS `.so`（或 Windows `.dll`）扩展：

- **动态二进制文件：**`.deb`、`.rpm`、Linux 和 macOS `.tar.gz` 以及 Windows `.zip` 构建链接 `libphp.so`、`libphp.dylib` 或 `php8ts.dll`，其中暴露了全部 PHP 和 Zend 符号。
- **静态 Linux 二进制文件：**`-static.tar.gz` 构建（PHP 8.5 和 8.6）通过整库链接（whole-archive）和 `-Wl,--export-dynamic` 嵌入 `libphp.a`。通过 `dlopen()` 加载的扩展直接从 `rapira` 可执行文件解析 PHP 符号。

在 `php.ini` 中启用扩展，并在启动 Rapira 时传入 `PHPRC` 或 `PHP_INI_SCAN_DIR`：

```ini
; 当编译内置的 extension_dir 在主机上不存在时，使用绝对路径。
extension=/opt/rapira-ext/mongodb.so
extension=/opt/rapira-ext/amqp.so

; 或者统一设置一次 extension_dir：
; extension_dir=/opt/rapira-ext
; extension=mongodb.so
; extension=amqp.so

; 使用 zend_extension 加载 Zend 扩展（例如 PHP 8.4 上的 opcache.so 或 xdebug.so）：
; zend_extension=/opt/rapira-ext/xdebug.so
```

```bash
PHPRC=/etc/rapira/php.ini PHP_INI_SCAN_DIR=/etc/rapira/conf.d rapira serve /etc/rapira/rapira.toml
```

PHP 在各类独立构建中使用以下默认配置：

- **静态 Linux 二进制文件：**未设置 `PHPRC` 时，PHP 会读取 `/etc/rapira/php/php.ini` 和 `/etc/rapira/php/conf.d`。其编译内置的 `extension_dir` 指向构建时目录，因此请设置 `extension_dir` 或使用绝对 `.so` 路径。
- **动态 Linux 和 macOS 构建：**内置 INI 与 `extension_dir` 路径指向构建时目录。请设置 `PHPRC` 以查找 `php.ini`，设置 `PHP_INI_SCAN_DIR` 以加载额外的 `.ini` 文件，并显式指定扩展路径。
- **Windows 压缩包：**PHP 会读取与 `rapira.exe` 同一文件夹中的 `php.ini`，并从 `ext\` 加载 ZTS `.dll` 扩展。请从该文件夹运行 `.\rapira.exe`，或将 `extension_dir` 设置为 `ext` 的绝对路径。
- **打包后的可执行文件：**除非设置了非空的 `PHPRC`，否则使用 `rapira pack` 创建的二进制文件会忽略主机 `php.ini` 文件和 `PHP_INI_SCAN_DIR`。你也可以通过 `--php-ini` 嵌入指向主机 `.so` 文件的 `php.ini`。请参阅[打包应用](/zh/docs/packing/#php-ini-opcache)。
- **工作目录：**Rapira 会忽略当前工作目录中的 `php.ini`。

### 所需的 ABI 与 ZTS 匹配要求 {#abi-requirements}

每个外部 `.so` 或 `.dll` 扩展必须在以下全部五项条件上与 Rapira 二进制文件匹配：

- **线程安全：**扩展必须针对 ZTS（`TS`）构建，而不是 NTS。
- **PHP 次版本与 Extension API：**针对相同的 PHP 次版本和 Extension API 编号编译。
- **构建类型：**使用 release 构建（`no-debug-zts`），而不是 PHP debug 构建。
- **操作系统、架构与 C 库：**匹配主机操作系统、CPU 架构和 C 库。独立 Linux 二进制文件、Debian Trixie 镜像和 Distroless 镜像使用 Linux glibc（`x86_64` 或 `aarch64`）。Alpine Docker 镜像使用 Linux musl（`x86_64` 或 `aarch64`）。macOS 目标为 `aarch64`，Windows 目标为 MSVC（`x64` 或 `arm64`）。
- **主机运行时库：**安装扩展动态链接的所有共享 C 库（例如 `amqp` 所需的 `librabbitmq.so.4`，或在运行静态二进制文件的主机上安装 `libssl.so.3`）。

核对你的 PHP 版本对应的 Extension API 编号：

| Rapira PHP 版本 | Extension API (`no-debug-zts-<API>`) |
| --- | --- |
| PHP 8.4 | `20240924` (`no-debug-zts-20240924`) |
| PHP 8.5 | `20250925` (`no-debug-zts-20250925`) |
| PHP 8.6 | `20261112` (`no-debug-zts-20261112`) |

在匹配的 `ghcr.io/rapira-rs/rapira` 镜像（glibc 目标和 Distroless 使用 `trixie`，Alpine 使用 `alpine`）内构建 Linux `.so` 扩展，或使用具有匹配 Extension API 编号和 C 库的预构建 ZTS 二进制文件。通过 `extension_loaded()` 或 `phpinfo()` 验证扩展是否已加载，并在启动时检查 stderr 是否存在模块加载错误。

## 从源码静态编译 {#from-source}

如需将额外扩展直接静态链接到 `libphp` 中而无需运行时 `.so` 文件，请从源码构建 ZTS PHP 和 Rapira。请参阅[从源码构建](/zh/docs/intro/build-from-source/)。
