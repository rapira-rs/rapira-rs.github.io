---
title: Compilar desde el código
description: Requisitos e instrucciones para compilar Rapira en Linux, macOS y Windows.
---

Compila Rapira desde el código fuente en Linux, macOS o Windows cuando los paquetes precompilados no se adapten a tu entorno. La compilación requiere Rust, una cadena de herramientas de C23, `libclang` y una biblioteca de PHP ZTS apta para incrustación.

## Cuándo compilar desde el código

- **Plataforma no admitida:** Tu arquitectura de CPU o sistema operativo no tiene un artefacto precompilado.
- **Bibliotecas del host más antiguas:** Tu distribución de Linux no cumple los requisitos mínimos de glibc u OpenSSL indicados en [Instalación](/es/docs/intro/installation).
- **Extensiones de PHP enlazadas estáticamente:** Quieres extensiones adicionales fuera del [conjunto incluido](/es/docs/intro/installation#the-bundled-php-runtime) compiladas directamente dentro de `libphp`. Consulta [Extensiones de PHP](/es/docs/php-extensions/) para instalar o cargar extensiones ZTS dinámicas sin recompilar Rapira.
- **Parches locales:** Modificas Rapira o necesitas un cambio aún no publicado.

## La cadena de herramientas

- **Rust estable:** Instálalo mediante [rustup](https://rustup.rs/). `rust-toolchain.toml` selecciona el canal estable automáticamente.
- **Compilador de C23:** Compila la interfaz de C de Rapira contra las cabeceras de PHP. En Linux, usa GCC 14 o posterior, o Clang 18 o posterior. En macOS, usa Xcode Command Line Tools. En Windows, usa Visual Studio C++ Build Tools.
- **libclang:** Bindgen lo usa para generar los bindings de la API de Zend. Bindgen pasa `-std=gnu23`, por lo que las compilaciones en Linux requieren `libclang` 18 o posterior (define `LIBCLANG_PATH` si el paquete `libclang-dev` del sistema es anterior, como `libclang` 14 en Ubuntu 22.04). Instala `libclang-dev` en Debian/Ubuntu, `clang-devel` en Fedora, `clang` en Arch, Xcode Command Line Tools en macOS o LLVM (`clang.exe` y `libclang.dll`) en Windows.

## PHP con el SAPI embed

Compila PHP thread-safe (ZTS) 8.4, 8.5 u 8.6 con `--enable-zts --enable-embed=shared --disable-zend-signals`. Estas opciones crean `libphp.so` en Linux o `libphp.dylib` en macOS. Las compilaciones estáticas de Linux usan `--enable-embed=static` (`libphp.a`). Las compilaciones de Windows generan `php8ts.dll` y `php8ts.lib`.

OPcache con múltiples workers requiere PHP 8.4.29, 8.5.14, 8.6.1 o posterior. Consulta [Elegir la versión de PHP](/es/docs/intro/installation#choosing-a-php-version) para conocer los detalles y alternativas.

> [!NOTE]
> **Alternativa con PHP NTS (solo Linux y macOS)**
>
> Los paquetes embed de las distribuciones suelen ser non-thread-safe (NTS). Una compilación NTS ejecuta un pool con un solo worker, avisa si `workers` supera `1` y rechaza un segundo pool de PHP. Las compilaciones de Windows requieren ZTS y rechazan cabeceras NTS en tiempo de compilación.

Instala un paquete embed NTS de una distribución Linux solo si te basta un único worker en un único pool:

```bash
sudo apt install php8.4-dev libphp8.4-embed   # Debian/Ubuntu (deb.sury.org / ppa:ondrej)
sudo dnf install php-devel php-embedded       # Fedora
sudo pacman -S php php-embed                  # Arch
```

> [!WARNING]
> **macOS no tiene un SAPI embed empaquetado**
>
> La fórmula `php` de Homebrew omite el SAPI embed. Compila PHP desde el código fuente en macOS.

### Compilar PHP desde el código fuente

Compila PHP ZTS desde el código fuente para usar múltiples workers o extensiones personalizadas. `.github/php-configure-flags.txt` enumera las opciones de configuración de las extensiones incluidas (`bcmath`, `intl`, `pdo_pgsql`, `pgsql`, `sodium`).

Instala las dependencias de compilación de PHP:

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
# Instala PowerShell 7, Visual Studio C++ Build Tools (MSVC + Windows SDK),
# LLVM (clang.exe + libclang.dll) y CMake (para las dependencias de ARM64 PHP 8.4/8.5).
# Ejecuta estos comandos en una sola sesión nativa de PowerShell 7:
git clone https://github.com/rapira-rs/rapira-windows.git
cd rapira-windows
$php = .\ci\resolve-php.ps1 -Branch 8.6 | ConvertFrom-Json
$arch = [Runtime.InteropServices.RuntimeInformation]::OSArchitecture.ToString().ToLowerInvariant()
$install = Join-Path ([IO.Path]::GetTempPath()) "rapira-php-$($php.php_version)-$arch"
.\ci\build-php.ps1 -PhpVersion $php.php_version -SourceUrl $php.source_url -SourceSha256 $php.source_sha256 -InstallDirectory $install
```
{{< /code-tab >}}
{{< /code-group >}}

En Linux y macOS, ejecuta `make php` desde el directorio de código fuente de Rapira usando una copia dedicada de `php-src`:

```bash
make php PHP_SRC=/path/to/php-src
```

Este objetivo compila PHP ZTS con la biblioteca embed compartida en `$HOME/.local/share/php-zts` y activa `sodium` en `etc/php/conf.d`. Define `PHP_PREFIX` para instalar en otra ruta.

Para compilar directamente dentro de `php-src`:

```bash
export PHP_PREFIX="$HOME/.local/share/php-zts"
./buildconf --force
./configure --prefix="$PHP_PREFIX" $(tr '\n' ' ' < /path/to/rapira/.github/php-configure-flags.txt)
make -j"$(getconf _NPROCESSORS_ONLN)"
make install
```

Las compilaciones directas con `./configure` omiten `igbinary`. En macOS, pasa `--with-iconv="$(xcrun --show-sdk-path)/usr"` y `--with-gettext="$(brew --prefix gettext)"` a `./configure`. Para obtener el conjunto exacto de extensiones de las versiones (incluido `igbinary` verificado en PHP 8.4 y PHP 8.5), ejecuta [`.github/build-php.sh`](https://github.com/rapira-rs/rapira/blob/main/.github/build-php.sh).

### Enlace simbólico `libphp.so` simple en Debian y Ubuntu

El enlazador busca `-lphp` (`libphp.so` en Linux, `libphp.dylib` en macOS) en `lib` y `lib64` bajo el prefijo de PHP. Debian y Ubuntu solo distribuyen nombres con versión como `libphp8.4.so`. Crea un enlace simbólico `libphp.so`:

```bash
sudo ln -sf /usr/lib/libphp8.4.so /usr/lib/libphp.so
```

Sin acceso root, coloca el enlace simbólico en un directorio del usuario y apunta el enlazador y el cargador hacia él:

```bash
mkdir -p ~/.local/phplib
ln -sf /usr/lib/libphp8.4.so ~/.local/phplib/libphp.so
export RUSTFLAGS="--cfg tokio_unstable -L native=$HOME/.local/phplib"
export LD_LIBRARY_PATH="$HOME/.local/phplib:/usr/lib"
```

## Compilar Rapira

Define `PHP_CONFIG` apuntando al `php-config` instalado en Linux o macOS (o pasa las rutas de desarrollo y runtime de PHP a `dev.ps1` en Windows) y compila:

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
# Ejecuta esto en la misma sesión de PowerShell 7 dentro de rapira-windows tras compilar PHP:
.\dev.ps1 -Devel $env:PHP_DEVEL_DIR -Runtime $env:PHP_RUNTIME -Task build -Release
```
{{< /code-tab >}}
{{< /code-group >}}

Conserva `--cfg tokio_unstable` en `RUSTFLAGS` en Linux para que el lector de archivos de Tokio use `io_uring` cuando el kernel lo permita. Si el compilador de C o `libclang` predeterminados del sistema en Linux son anteriores a GCC 14 o Clang 18, exporta `CC=gcc-14` (o `CC=clang-18`) y `LIBCLANG_PATH` antes de ejecutar `cargo build --release`. Cargo escribe el ejecutable en `target/release/rapira` en Linux y macOS, o en `target\x86_64-pc-windows-msvc\release\rapira.exe` (`aarch64-pc-windows-msvc` en ARM64) en Windows.

> [!TIP]
> Ejecuta `make test` en Linux o macOS (o `.\dev.ps1 -Devel ... -Runtime ... -Task test` en Windows) para validar la configuración de compilación.

## Ejecutar el binario

Rapira carga su biblioteca de PHP en el arranque (`libphp.so`, `libphp.dylib` o `php8ts.dll`). Si la biblioteca está fuera de una ruta de búsqueda estándar, configura la ruta del cargador dinámico. La biblioteca en tiempo de ejecución debe coincidir con la versión menor de PHP usada al compilar; si no, Rapira termina en el arranque.

Crea `rapira.toml` junto a `worker.php` de [Inicio rápido](/es/docs/intro/quickstart):

```toml
[http]
listen = "127.0.0.1:8000"

[http.pool]
entrypoint = "worker.php"
mode = "worker"
```

Inicia el servidor compilado:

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

En PHP 8.4, carga `opcache.so` (Linux y macOS) o `php_opcache.dll` (Windows) mediante `zend_extension` en `php.ini`. Consulta [php.ini](/es/docs/intro/installation#php-ini).

## Contribuir a Rapira

Ejecuta `make test` (`make test_unit` y `make test_e2e`) en Linux o macOS, o `.\dev.ps1 -Devel $env:PHP_DEVEL_DIR -Runtime $env:PHP_RUNTIME -Task test` en Windows. Consulta [CONTRIBUTING.md](https://github.com/rapira-rs/rapira/blob/main/CONTRIBUTING.md) para ver la generación de stubs (`make stubs`), la cobertura, los fixtures de gRPC, las comprobaciones de lint y los objetivos de fuzzing.
