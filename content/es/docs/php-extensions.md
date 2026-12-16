---
title: Extensiones de PHP
description: Instala extensiones de PHP ZTS adicionales en imágenes Docker de Rapira, contenedores Distroless y binarios independientes.
---

Las versiones de Rapira incluyen un [conjunto incluido de extensiones de PHP ZTS](/es/docs/intro/installation/#the-bundled-php-runtime) (`bcmath`, `intl`, `mbstring`, `pdo_pgsql`, `pgsql`, `sodium`, además de `igbinary` en PHP 8.4 y 8.5). Para añadir extensiones como `pdo_mysql`, `mongodb` o `amqp`, instala o carga extensiones ZTS en Docker o mediante `php.ini`. No necesitas recompilar Rapira salvo que quieras enlazar extensiones adicionales de forma estática en `libphp`.

## Imagen Docker estándar {#standard-docker}

`ghcr.io/rapira-rs/rapira` publica imágenes estándar basadas en las imágenes oficiales de PHP ZTS sobre Debian Trixie (`php:8.4-zts-trixie`, `php:8.5-zts-trixie` y `php:8.6-cli-trixie`, variante predeterminada) y Alpine (`php:8.4-zts-alpine`, `php:8.5-zts-alpine` y `php:8.6-cli-alpine`). Ambas variantes conservan `phpize`, `php-config`, las cabeceras de PHP en `/usr/local/include/php` y los scripts auxiliares oficiales de PHP (`docker-php-ext-install`, `docker-php-ext-configure`, `docker-php-ext-enable` y `docker-php-source`). Las imágenes de Debian Trixie incluyen herramientas de compilación de C (`gcc`, `make`, `autoconf` y `pkg-config`). Las imágenes de Alpine omiten esas herramientas de compilación por defecto. `docker-php-ext-install` instala y elimina `$PHPIZE_DEPS` automáticamente. Ejecuta `apk add --no-cache --virtual .build-deps $PHPIZE_DEPS` antes de compilar con `pie`, `pecl` o manualmente con `phpize`. Como `php-config` apunta a la compilación ZTS, las extensiones se compilan para ZTS automáticamente.

### Extensiones principales de PHP {#core-docker}

Ejecuta `docker-php-ext-install` para compilar extensiones incluidas en el archivo de código fuente de PHP (por ejemplo, `pdo_mysql`, `gd` o `zip`). Instala antes los paquetes `-dev` necesarios con `apt-get` (Debian Trixie) o `apk add --no-cache` (Alpine) cuando una extensión requiera bibliotecas del sistema.

```dockerfile
FROM ghcr.io/rapira-rs/rapira:php8.6
RUN docker-php-ext-install pdo_mysql
COPY . /app
```

### Extensiones de PECL y PIE {#pecl-pie-docker}

Instala extensiones de terceros (por ejemplo, `mongodb` y `amqp`) con [PIE](https://github.com/php/pie) o `pecl`. Las imágenes de PHP 8.6 omiten `pecl` y `pear`, igual que las imágenes oficiales de PHP 8.6. Usa PIE en PHP 8.4, 8.5 y 8.6. Usa `pecl` en PHP 8.4 y 8.5.

{{< code-group >}}
{{< code-tab label="PIE en Trixie (PHP 8.4 - 8.6)" >}}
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
{{< code-tab label="PIE en Alpine (PHP 8.4 - 8.6)" >}}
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
{{< code-tab label="PECL en Trixie (PHP 8.4 y 8.5)" >}}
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

- **Montaje de compilación de PIE:** La opción `--mount` monta `pie` desde `ghcr.io/php/pie:bin` solo durante ese paso `RUN`. Instala `unzip` antes de `pie install` para que PIE pueda extraer archivos zip (Alpine también necesita el paquete `unzip` porque el `unzip` de BusyBox rechaza el orden de opciones que usa PIE). PIE compila para ZTS y ejecuta `docker-php-ext-enable` automáticamente.
- **Preguntas interactivas de PECL:** Redirige `/dev/null` a `pecl install` para que las preguntas interactivas de configuración acepten los valores predeterminados. Después ejecuta `docker-php-ext-enable` para escribir los archivos `.ini` en `/usr/local/etc/php/conf.d/`.
- **Bibliotecas de runtime:** Incluye explícitamente los paquetes de bibliotecas de runtime (`librabbitmq4` en Debian Trixie; `libsasl` y `rabbitmq-c` en Alpine). De lo contrario, purgar los paquetes `-dev` o `.build-deps` elimina bibliotecas compartidas que las extensiones compiladas necesitan en tiempo de ejecución.
- **Compilación manual desde tarball:** También puedes compilar cualquier extensión desde su archivo de código fuente sin `pecl` ni PIE. Desempaquétalo en `/usr/src/php/ext/<name>` y ejecuta `docker-php-ext-install <name>`. O ejecuta `phpize`, `./configure`, `make`, `make install` y `docker-php-ext-enable <name>`.

## Imagen Docker Distroless {#distroless-docker}

Las etiquetas Distroless (`-distroless`) usan `gcr.io/distroless/cc-debian13:nonroot` y omiten `/bin/sh`, `apt`, `phpize`, `pecl` y `docker-php-ext-install`. Compila las extensiones adicionales en una etapa de compilación Debian `trixie` usando la imagen glibc correspondiente de `ghcr.io/rapira-rs/rapira` (no `-alpine`). Después prepara los archivos `.so` compilados, los archivos `.ini` y cualquier biblioteca compartida de runtime nueva para copiarlos en la etapa Distroless:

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
# Ejecuta Composer y el precalentamiento de caché del framework aquí.

FROM ghcr.io/rapira-rs/rapira:php8.6-distroless
COPY --from=builder /ext-rootfs/ /
COPY --from=builder /app /app
```

Sigue estas reglas al añadir extensiones a una imagen Distroless:

- **Haz coincidir la versión menor de PHP y la biblioteca C:** Empareja una etiqueta de compilación Debian `trixie` con la etiqueta Distroless correspondiente (por ejemplo, `php8.6` o `php8.6-trixie` con `php8.6-distroless`). No compiles extensiones para Distroless en una etapa `-alpine` (`musl`).
- **Extensiones sin nuevas bibliotecas C:** Extensiones como `pdo_mysql` o `apcu` solo necesitan su archivo `.so` en `$(php-config --extension-dir)` y su archivo `.ini` en `/usr/local/etc/php/conf.d/`.
- **Extensiones con bibliotecas C adicionales:** Extensiones como `amqp` enlazan bibliotecas externas como `librabbitmq.so.4` que Distroless no incluye. Copia esas bibliotecas desde `ldd` en `/usr/lib/...` para que PHP pueda cargar la extensión.
- **Enlace simbólico `/lib` en Distroless:** Normaliza las rutas `/lib/*` a `/usr/lib/*` antes de copiar para que `COPY` no sobrescriba el enlace simbólico `/lib` en Distroless. Establece el modo `0644` para que el UID `65532` (`nonroot`) pueda leer todos los archivos copiados.

## Binarios independientes estáticos y dinámicos {#standalone}

Los paquetes, archivos comprimidos y binarios estáticos independientes de Rapira exportan los símbolos de PHP y Zend para poder cargar extensiones ZTS externas `.so` (o `.dll` en Windows) en tiempo de ejecución:

- **Binarios dinámicos:** Las compilaciones `.deb`, `.rpm`, `.tar.gz` para Linux y macOS y `.zip` para Windows enlazan `libphp.so`, `libphp.dylib` o `php8ts.dll`, que expone todos los símbolos de PHP y Zend.
- **Binarios estáticos para Linux:** Las compilaciones `-static.tar.gz` (PHP 8.5 y 8.6) incrustan `libphp.a` con enlazado whole-archive y `-Wl,--export-dynamic`. Las extensiones cargadas con `dlopen()` resuelven los símbolos de PHP directamente desde el ejecutable `rapira`.

Activa las extensiones en `php.ini`. Después pasa `PHPRC` o `PHP_INI_SCAN_DIR` al iniciar Rapira:

```ini
; Usa una ruta absoluta cuando el extension_dir compilado no exista en el host.
extension=/opt/rapira-ext/mongodb.so
extension=/opt/rapira-ext/amqp.so

; O define extension_dir una vez:
; extension_dir=/opt/rapira-ext
; extension=mongodb.so
; extension=amqp.so

; Carga extensiones de Zend (como opcache.so en PHP 8.4 o xdebug.so) con zend_extension:
; zend_extension=/opt/rapira-ext/xdebug.so
```

```bash
PHPRC=/etc/rapira/php.ini PHP_INI_SCAN_DIR=/etc/rapira/conf.d rapira serve /etc/rapira/rapira.toml
```

PHP usa estos valores predeterminados de configuración en las compilaciones independientes:

- **Binarios estáticos para Linux:** Cuando `PHPRC` no está definido, PHP lee `/etc/rapira/php/php.ini` y `/etc/rapira/php/conf.d`. Su `extension_dir` compilado apunta a un directorio del entorno de compilación, así que define `extension_dir` o usa rutas `.so` absolutas.
- **Compilaciones dinámicas para Linux y macOS:** Las rutas integradas de INI y `extension_dir` apuntan a directorios del entorno de compilación. Define `PHPRC` para el descubrimiento de `php.ini`, `PHP_INI_SCAN_DIR` para archivos `.ini` adicionales y especifica las rutas de las extensiones explícitamente.
- **Archivos comprimidos para Windows:** PHP lee `php.ini` en la misma carpeta que `rapira.exe` y carga extensiones ZTS `.dll` desde `ext\`. Ejecuta `.\rapira.exe` desde esa carpeta o define `extension_dir` con la ruta absoluta a `ext`.
- **Ejecutables empaquetados:** Los binarios creados con `rapira pack` ignoran los archivos `php.ini` del host y `PHP_INI_SCAN_DIR` salvo que definas un `PHPRC` no vacío. También puedes incrustar un `php.ini` con `--php-ini` que apunte a archivos `.so` en el host. Consulta [Empaquetar una aplicación](/es/docs/packing/#php-ini-opcache).
- **Directorio de trabajo:** Rapira ignora `php.ini` en el directorio de trabajo actual.

### Coincidencia obligatoria de ABI y ZTS {#abi-requirements}

Cada extensión externa `.so` o `.dll` debe coincidir con el binario de Rapira en estos cinco criterios:

- **Seguridad de hilos (thread safety):** La extensión debe compilarse para ZTS (`TS`), no para NTS.
- **Versión menor de PHP y Extension API:** Compila contra la misma versión menor de PHP y el mismo número de Extension API.
- **Tipo de compilación:** Usa una compilación release (`no-debug-zts`), no una compilación de depuración de PHP.
- **Sistema operativo, arquitectura y biblioteca C:** Haz coincidir el sistema operativo del host, la arquitectura de CPU y la biblioteca C. Los binarios independientes para Linux, las imágenes Debian Trixie y las imágenes Distroless usan Linux glibc (`x86_64` o `aarch64`). Las imágenes Docker de Alpine usan Linux musl (`x86_64` o `aarch64`). macOS apunta a `aarch64` y Windows apunta a MSVC (`x64` o `arm64`).
- **Bibliotecas de runtime del host:** Instala cualquier biblioteca compartida en C que la extensión enlace dinámicamente (como `librabbitmq.so.4` para `amqp`, o `libssl.so.3` en hosts que ejecutan un binario estático).

Haz coincidir el número de Extension API con tu versión de PHP:

| Versión de PHP en Rapira | Extension API (`no-debug-zts-<API>`) |
| --- | --- |
| PHP 8.4 | `20240924` (`no-debug-zts-20240924`) |
| PHP 8.5 | `20250925` (`no-debug-zts-20250925`) |
| PHP 8.6 | `20261112` (`no-debug-zts-20261112`) |

Compila extensiones `.so` para Linux dentro de la imagen `ghcr.io/rapira-rs/rapira` correspondiente (`trixie` para destinos glibc y Distroless, o `alpine` para Alpine). Como alternativa, usa binarios ZTS precompilados con el número de Extension API y la biblioteca C coincidentes. Comprueba que la extensión se cargó con `extension_loaded()` o `phpinfo()`. Revisa stderr al arrancar para ver errores de carga de módulos.

## Compilación estática desde el código {#from-source}

Para enlazar extensiones adicionales directamente en `libphp` sin archivos `.so` en tiempo de ejecución, compila PHP ZTS y Rapira desde el código fuente. Consulta [Compilar desde el código](/es/docs/intro/build-from-source/).
