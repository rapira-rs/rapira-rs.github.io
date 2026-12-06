---
title: PHP extensions
description: Install additional ZTS PHP extensions in Rapira Docker images, Distroless containers, and standalone binaries.
---

Rapira releases include a [bundled set of ZTS PHP extensions](/docs/intro/installation/#the-bundled-php-runtime) (`bcmath`, `intl`, `mbstring`, `pdo_pgsql`, `pgsql`, `sodium`, plus `igbinary` on PHP 8.4 and 8.5). To add extensions such as `pdo_mysql`, `mongodb`, or `amqp`, install or load ZTS extensions in Docker or through `php.ini`. You do not need to recompile Rapira unless you want extra extensions statically linked into `libphp`.

## Standard Docker image {#standard-docker}

`ghcr.io/rapira-rs/rapira` builds on official Debian Trixie ZTS PHP images (`php:8.4-zts-trixie`, `php:8.5-zts-trixie`, and `php:8.6-cli-trixie`). The standard image keeps `phpize`, `php-config`, PHP headers under `/usr/local/include/php`, and C build tools (`gcc`, `make`, `autoconf`, and `pkg-config`). It also keeps the official PHP helper scripts: `docker-php-ext-install`, `docker-php-ext-configure`, `docker-php-ext-enable`, and `docker-php-source`. Because `php-config` points to the ZTS build, extensions compile for ZTS automatically.

### Core PHP extensions {#core-docker}

Run `docker-php-ext-install` to compile extensions bundled in the PHP source archive, such as `pdo_mysql`, `gd`, or `zip`. Install required Debian `-dev` packages with `apt-get` first when an extension needs system libraries.

```dockerfile
FROM ghcr.io/rapira-rs/rapira:php8.6
RUN docker-php-ext-install pdo_mysql
COPY . /app
```

### PECL and PIE extensions {#pecl-pie-docker}

Install third-party extensions such as `mongodb` and `amqp` with [PIE](https://github.com/php/pie) or `pecl`. PHP 8.6 images omit `pecl` and `pear`, matching the official `php:8.6-cli-trixie` image. Use PIE on PHP 8.4, 8.5, and 8.6. Use `pecl` on PHP 8.4 and 8.5.

{{< code-group >}}
{{< code-tab label="PIE (PHP 8.4 - 8.6)" >}}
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
{{< code-tab label="PECL (PHP 8.4 and 8.5)" >}}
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

- **PIE build mount:** The `--mount` flag mounts `pie` from `ghcr.io/php/pie:bin` only during that `RUN` step. Install `unzip` before `pie install` so PIE can extract zip archives. PIE compiles for ZTS and runs `docker-php-ext-enable` automatically.
- **PECL prompts:** Redirect `/dev/null` into `pecl install` so interactive configure prompts accept default values. Then run `docker-php-ext-enable` to write `.ini` files under `/usr/local/etc/php/conf.d/`.
- **Runtime libraries:** List `librabbitmq4` explicitly in `apt-get install`. Otherwise `apt-get purge --auto-remove librabbitmq-dev` removes the runtime library that `amqp.so` requires.
- **Manual tarball builds:** You can also build an extension from its source archive without `pecl` or PIE. Unpack the archive into `/usr/src/php/ext/<name>`. Then run `docker-php-ext-install <name>`. Alternatively, compile the source with `phpize`, `./configure`, `make`, and `make install`. Then enable it with `docker-php-ext-enable <name>`.

## Distroless Docker image {#distroless-docker}

Distroless tags (`-distroless`) use `gcr.io/distroless/cc-debian13:nonroot` and omit `/bin/sh`, `apt`, `phpize`, `pecl`, and `docker-php-ext-install`. Compile extra extensions in a builder stage using the matching standard `ghcr.io/rapira-rs/rapira` image. Then copy the compiled `.so` files, `.ini` files, and any new runtime shared libraries into the Distroless image:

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
# Run Composer and framework cache warmup here.

FROM ghcr.io/rapira-rs/rapira:php8.6-distroless
COPY --from=builder /ext-rootfs/ /
COPY --from=builder /app /app
```

Follow these rules when you add extensions to a Distroless image:

- **Match PHP minor versions:** Pair the builder tag with the matching Distroless tag, such as `php8.6` with `php8.6-distroless`.
- **Extensions without new C libraries:** Extensions such as `pdo_mysql` or `apcu` need only their `.so` file in `$(php-config --extension-dir)` and `.ini` file in `/usr/local/etc/php/conf.d/`.
- **Extensions with extra C libraries:** Extensions such as `amqp` link external libraries, such as `librabbitmq.so.4`, that Distroless does not ship. Copy those libraries from `ldd` into `/usr/lib/...` so PHP can load the extension.
- **Distroless `/lib` symlink:** Normalize `/lib/*` paths to `/usr/lib/*` before copying so `COPY` does not overwrite the `/lib` symlink in Distroless. Set mode `0644` so UID `65532` (`nonroot`) can read every copied file.

## Standalone static and dynamic binaries {#standalone}

Standalone Rapira packages, archives, and static binaries export PHP and Zend symbols so external ZTS `.so` (or Windows `.dll`) extensions can load at runtime:

- **Dynamic binaries:** `.deb`, `.rpm`, Linux and macOS `.tar.gz`, and Windows `.zip` builds link `libphp.so`, `libphp.dylib`, or `php8ts.dll`, which exposes all PHP and Zend symbols.
- **Static Linux binaries:** `-static.tar.gz` builds (PHP 8.5 and 8.6) embed `libphp.a` with whole-archive linking and `-Wl,--export-dynamic`. Extensions loaded with `dlopen()` resolve PHP symbols directly from the `rapira` executable.

Enable extensions in `php.ini`. Then pass `PHPRC` or `PHP_INI_SCAN_DIR` when you start Rapira:

```ini
; Use an absolute path when compiled-in extension_dir does not exist on the host.
extension=/opt/rapira-ext/mongodb.so
extension=/opt/rapira-ext/amqp.so

; Or set extension_dir once:
; extension_dir=/opt/rapira-ext
; extension=mongodb.so
; extension=amqp.so

; Load Zend extensions (such as opcache.so on PHP 8.4 or xdebug.so) with zend_extension:
; zend_extension=/opt/rapira-ext/xdebug.so
```

```bash
PHPRC=/etc/rapira/php.ini PHP_INI_SCAN_DIR=/etc/rapira/conf.d rapira serve /etc/rapira/rapira.toml
```

PHP uses these configuration defaults across standalone builds:

- **Static Linux binaries:** When you do not set `PHPRC`, PHP reads `/etc/rapira/php/php.ini` and `/etc/rapira/php/conf.d`. The compiled `extension_dir` points to a build-time directory, so set `extension_dir` or use absolute `.so` paths.
- **Dynamic Linux and macOS builds:** Built-in INI and `extension_dir` paths point to build-time directories. Set `PHPRC` for `php.ini` discovery. Set `PHP_INI_SCAN_DIR` for additional `.ini` files. Specify extension paths explicitly.
- **Windows archives:** PHP reads `php.ini` in the same folder as `rapira.exe` and loads ZTS `.dll` extensions from `ext\`. Run `.\rapira.exe` from that folder, or set `extension_dir` to the absolute `ext` path.
- **Packed executables:** Binaries created with `rapira pack` ignore host `php.ini` files and `PHP_INI_SCAN_DIR` unless you set a non-empty `PHPRC`. You can also embed a `php.ini` with `--php-ini` that points to `.so` files on the host. See [Packing an application](/docs/packing/#php-ini-opcache).
- **Working directory:** Rapira ignores `php.ini` in the current working directory.

### Required ABI and ZTS match {#abi-requirements}

Every external `.so` or `.dll` extension must match the Rapira binary on all five criteria:

- **Thread safety:** Build the extension for ZTS (`TS`), not NTS.
- **PHP minor version and Extension API:** Compile against the same PHP minor version and Extension API number.
- **Build type:** Use a release build (`no-debug-zts`), not a PHP debug build.
- **OS, architecture, and C library:** Match the host OS, CPU architecture, and C library. Supported targets are Linux glibc (`x86_64` or `aarch64`, not musl), macOS `aarch64`, and Windows MSVC (`x64` or `arm64`).
- **Host runtime libraries:** Install all shared C libraries that the extension links dynamically. Examples include `librabbitmq.so.4` for `amqp`, or `libssl.so.3` with a static binary.

Match the Extension API number for your PHP version:

| Rapira PHP version | Extension API (`no-debug-zts-<API>`) |
| --- | --- |
| PHP 8.4 | `20240924` (`no-debug-zts-20240924`) |
| PHP 8.5 | `20250925` (`no-debug-zts-20250925`) |
| PHP 8.6 | `20261112` (`no-debug-zts-20261112`) |

Build compatible Linux `.so` extensions inside the matching `ghcr.io/rapira-rs/rapira` Docker image. Or use prebuilt ZTS binaries with the matching Extension API number. Verify that the extension loaded with `extension_loaded()` or `phpinfo()`. Check stderr at startup for module load errors.

## Static compilation from source {#from-source}

To link extra extensions directly into `libphp` with no runtime `.so` files, build ZTS PHP and Rapira from source. See [Build from source](/docs/intro/build-from-source/).
