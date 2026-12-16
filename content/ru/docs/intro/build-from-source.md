---
title: Сборка из исходников
description: Требования и инструкции для компиляции Rapira на Linux, macOS и Windows.
---

Собирайте Rapira из исходников на Linux, macOS или Windows, если готовые пакеты не подходят для вашей среды. Для сборки требуются Rust, компилятор C23, `libclang` и встраиваемая библиотека ZTS PHP.

## Когда собирать из исходников

- **Неподдерживаемая платформа:** для вашей архитектуры процессора или ОС нет готового артефакта.
- **Старые системные библиотеки:** ваш дистрибутив Linux не соответствует минимальным требованиям к glibc или OpenSSL из раздела [Установка](/ru/docs/intro/installation/).
- **Статически слинкованные расширения PHP:** вам нужны дополнительные расширения вне [встроенного набора](/ru/docs/intro/installation/#the-bundled-php-runtime), скомпилированные напрямую в `libphp`. См. [Расширения PHP](/ru/docs/php-extensions/), чтобы устанавливать или загружать динамические ZTS-расширения без пересборки Rapira.
- **Локальные патчи:** вы изменяете Rapira или вам требуется изменение, ещё не вошедшее в релиз.

## Инструменты сборки

- **Rust stable:** установите через [rustup](https://rustup.rs/). `rust-toolchain.toml` автоматически выбирает канал stable.
- **Компилятор C23:** компилирует C-интерфейс Rapira с заголовками PHP. На Linux используйте GCC 14 или новее либо Clang 18 или новее. На macOS используйте Xcode Command Line Tools. На Windows используйте Visual Studio C++ Build Tools.
- **libclang:** используется Bindgen для генерации привязок Zend API. Bindgen передаёт `-std=gnu23`, поэтому сборкам на Linux требуется `libclang` 18 или новее (задайте `LIBCLANG_PATH`, если системный пакет `libclang-dev` старше, например `libclang` 14 в Ubuntu 22.04). Установите `libclang-dev` на Debian/Ubuntu, `clang-devel` на Fedora, `clang` на Arch, Xcode Command Line Tools на macOS или LLVM (`clang.exe` и `libclang.dll`) на Windows.

## PHP с embed SAPI

Соберите потокобезопасный (ZTS) PHP 8.4, 8.5 или 8.6 с флагами `--enable-zts --enable-embed=shared --disable-zend-signals`. Эти флаги собирают `libphp.so` на Linux или `libphp.dylib` на macOS. Статические сборки для Linux используют `--enable-embed=static` (`libphp.a`). Сборки для Windows создают `php8ts.dll` и `php8ts.lib`.

Для работы нескольких воркеров с OPcache требуется PHP 8.4.29, 8.5.14, 8.6.1 или новее. Подробности и обходные пути см. в разделе [Выбор версии PHP](/ru/docs/intro/installation/#choosing-a-php-version).

> [!NOTE]
> **Требуется ZTS PHP**
>
> Rapira требует потокобезопасный (ZTS) PHP на Linux, macOS и Windows и отклоняет заголовки непотокобезопасного (NTS) PHP на этапе сборки. Большинство пакетов embed в дистрибутивах Linux собраны как NTS, поэтому собирайте ZTS PHP из исходников.

> [!WARNING]
> **На macOS нет готового пакета embed SAPI**
>
> Формула Homebrew `php` не включает embed SAPI. Соберите PHP из исходников на macOS.

### Сборка PHP из исходников

Соберите ZTS PHP из исходников, чтобы использовать несколько воркеров или собственные расширения. Файл `.github/php-configure-flags.txt` перечисляет параметры configure для встроенных расширений (`bcmath`, `intl`, `pdo_pgsql`, `pgsql`, `sodium`).

Установите зависимости для сборки PHP:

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
# Установите PowerShell 7, Visual Studio C++ Build Tools (MSVC + Windows SDK),
# LLVM (clang.exe + libclang.dll) и CMake (для зависимостей ARM64 PHP 8.4/8.5).
# Выполните эти команды в одной нативной сессии PowerShell 7:
git clone https://github.com/rapira-rs/rapira-windows.git
cd rapira-windows
$php = .\ci\resolve-php.ps1 -Branch 8.6 | ConvertFrom-Json
$arch = [Runtime.InteropServices.RuntimeInformation]::OSArchitecture.ToString().ToLowerInvariant()
$install = Join-Path ([IO.Path]::GetTempPath()) "rapira-php-$($php.php_version)-$arch"
.\ci\build-php.ps1 -PhpVersion $php.php_version -SourceUrl $php.source_url -SourceSha256 $php.source_sha256 -InstallDirectory $install
```
{{< /code-tab >}}
{{< /code-group >}}

На Linux и macOS запустите `make php` из каталога исходников Rapira с отдельной копией `php-src`:

```bash
make php PHP_SRC=/path/to/php-src
```

Эта цель собирает ZTS PHP с разделяемой библиотекой embed в `$HOME/.local/share/php-zts` и включает `sodium` в `etc/php/conf.d`. Задайте `PHP_PREFIX`, чтобы установить в другой каталог.

Чтобы собрать напрямую внутри `php-src`:

```bash
export PHP_PREFIX="$HOME/.local/share/php-zts"
./buildconf --force
./configure --prefix="$PHP_PREFIX" $(tr '\n' ' ' < /path/to/rapira/.github/php-configure-flags.txt)
make -j"$(getconf _NPROCESSORS_ONLN)"
make install
```

Прямые сборки через `./configure` пропускают `igbinary`. На macOS передайте в `./configure` параметры `--with-iconv="$(xcrun --show-sdk-path)/usr"` и `--with-gettext="$(brew --prefix gettext)"`. Чтобы собрать точный релизный набор расширений (включая проверенный `igbinary` на PHP 8.4 и PHP 8.5), запустите [`.github/build-php.sh`](https://github.com/rapira-rs/rapira/blob/main/.github/build-php.sh).

### Символическая ссылка `libphp.so` на Debian и Ubuntu

Компоновщик ищет `-lphp` (`libphp.so` на Linux, `libphp.dylib` на macOS) в `lib` и `lib64` внутри префикса PHP. Debian и Ubuntu поставляют только версионированные имена вроде `libphp8.4.so`. Создайте символическую ссылку `libphp.so`:

```bash
sudo ln -sf /usr/lib/libphp8.4.so /usr/lib/libphp.so
```

Без прав root поместите ссылку в каталог пользователя и укажите на него компоновщику и загрузчику:

```bash
mkdir -p ~/.local/phplib
ln -sf /usr/lib/libphp8.4.so ~/.local/phplib/libphp.so
export RUSTFLAGS="--cfg tokio_unstable -L native=$HOME/.local/phplib"
export LD_LIBRARY_PATH="$HOME/.local/phplib:/usr/lib"
```

## Сборка Rapira {#building-rapira}

Укажите в `PHP_CONFIG` путь к установленному `php-config` на Linux или macOS (или передайте пути к PHP devel/runtime в `dev.ps1` на Windows), затем выполните сборку:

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
# Выполните в той же сессии PowerShell 7 внутри rapira-windows после сборки PHP:
.\dev.ps1 -Devel $env:PHP_DEVEL_DIR -Runtime $env:PHP_RUNTIME -Task build -Release
```
{{< /code-tab >}}
{{< /code-group >}}

Сохраняйте `--cfg tokio_unstable` в `RUSTFLAGS` на Linux, чтобы модуль чтения файлов Tokio использовал `io_uring`, когда это разрешает ядро. Если системный компилятор C или `libclang` на Linux старше GCC 14 или Clang 18, задайте `CC=gcc-14` (или `CC=clang-18`) и `LIBCLANG_PATH` перед запуском `cargo build --release`. Cargo записывает исполняемый файл в `target/release/rapira` на Linux и macOS либо `target\x86_64-pc-windows-msvc\release\rapira.exe` (`aarch64-pc-windows-msvc` на ARM64) на Windows.

> [!TIP]
> Запустите `make test` на Linux или macOS (или `.\dev.ps1 -Devel ... -Runtime ... -Task test` на Windows), чтобы проверить конфигурацию сборки.

### Сборка с PGO (Linux) {#pgo}

На Linux `x86_64` и `aarch64` вы можете применить профильную оптимизацию (Profile-Guided Optimization, PGO), чтобы повысить пропускную способность и снизить хвостовую задержку. Передайте `--target "$TRIPLE"` в Cargo, чтобы флаги PGO не применялись к сборочным скриптам или процедурным макросам. Cargo записывает итоговый бинарник в `target/$TRIPLE/release/rapira`. Выполните шаги из раздела [Сборка Rapira](#building-rapira), чтобы задать `PHP_CONFIG` и `LD_LIBRARY_PATH` перед этими командами.

#### Использование опубликованного профиля

CI публикует нативные профили Linux для `x86_64` и `aarch64` в [релиз `pgo` репозитория `rapira-rs/benchmarks`](https://github.com/rapira-rs/benchmarks/releases/tag/pgo). Выполните `rustc -vV` на сборочном хосте. Выберите в `pgo-index.json` архив, который соответствует вашим параметрам `target`, релизу `rustc` и `LLVM version`. Не применяйте профиль `x86_64` к сборке `aarch64`.

Распакуйте подходящий архив. Убедитесь, что поля его файла `pgo.json` совпадают с выводом `rustc -vV`. Затем скомпилируйте Rapira с флагами `-Cprofile-use` и `-Cllvm-args=-disable-vp`:

```bash
mkdir -p /tmp/rapira-pgo
tar xzf pgo-<sha7>-<digest8>-linux-x86_64.tar.gz -C /tmp/rapira-pgo
TRIPLE="$(rustc -vV | awk '/^host:/ { print $2 }')"
RUSTFLAGS="--cfg tokio_unstable -Cprofile-use=/tmp/rapira-pgo/merged.profdata -Cllvm-args=-disable-vp" \
  cargo build --release --locked --bin rapira --target "$TRIPLE"
```

#### Сбор профиля для вашей нагрузки

Установите компонент `llvm-tools` для Rust, чтобы версия `llvm-profdata` совпадала с версией LLVM в вашем `rustc`:

```bash
rustup component add llvm-tools
TRIPLE="$(rustc -vV | awk '/^host:/ { print $2 }')"
LLVM_PROFDATA="$(rustc --print sysroot)/lib/rustlib/$TRIPLE/bin/llvm-profdata"
mkdir -p /tmp/rapira-pgo-data
```

Соберите инструментированный бинарник в непрерывном режиме профилирования LLVM (`-Cllvm-args=-runtime-counter-relocation -Cllvm-args=-disable-vp`):

```bash
RUSTFLAGS="--cfg tokio_unstable -Cprofile-generate=/tmp/rapira-pgo-data -Cllvm-args=-runtime-counter-relocation -Cllvm-args=-disable-vp" \
  cargo build --release --locked --bin rapira --target "$TRIPLE"
```

Запустите инструментированный бинарник с переменной `LLVM_PROFILE_FILE` в непрерывном режиме (`%c`). Отправьте репрезентативный трафик на ваше приложение:

```bash
LLVM_PROFILE_FILE="/tmp/rapira-pgo-data/rapira-%p%c.profraw" \
  "./target/$TRIPLE/release/rapira" serve /path/to/app/rapira.toml
```

Остановите сервер после завершения трафика. Объедините файлы `.profraw` в `merged.profdata`. Затем пересоберите Rapira с флагом `-Cprofile-use`:

```bash
"$LLVM_PROFDATA" merge -o /tmp/rapira-pgo-data/merged.profdata /tmp/rapira-pgo-data/*.profraw
RUSTFLAGS="--cfg tokio_unstable -Cprofile-use=/tmp/rapira-pgo-data/merged.profdata -Cllvm-args=-disable-vp" \
  cargo build --release --locked --bin rapira --target "$TRIPLE"
```

Непрерывный режим (`%c`) отображает счётчики напрямую на диск, поэтому завершение процессов через `_exit` не теряет данные профиля. Поскольку непрерывный режим отключает профилирование значений на Linux, передавайте `-Cllvm-args=-disable-vp` как при инструментировании, так и при финальной компиляции.

## Запуск бинарника

Rapira загружает библиотеку PHP при запуске (`libphp.so`, `libphp.dylib` или `php8ts.dll`). Если библиотека находится вне стандартного пути поиска, задайте путь динамического загрузчика. Библиотека во время выполнения должна совпадать по минорной версии PHP со сборкой времени компиляции, иначе Rapira завершится при запуске.

Создайте `rapira.toml` рядом с `worker.php` из раздела [Быстрый старт](/ru/docs/intro/quickstart/):

```toml
[http]
listen = "127.0.0.1:8000"

[http.pool]
entrypoint = "worker.php"
mode = "worker"
```

Запустите скомпилированный сервер:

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

На PHP 8.4 загружайте `opcache.so` (Linux и macOS) или `php_opcache.dll` (Windows) через `zend_extension` в `php.ini`. См. [php.ini](/ru/docs/intro/installation/#php-ini).

## Участие в разработке Rapira

Запустите `make test` (`make test_unit` и `make test_e2e`) на Linux или macOS либо `.\dev.ps1 -Devel $env:PHP_DEVEL_DIR -Runtime $env:PHP_RUNTIME -Task test` на Windows. В [CONTRIBUTING.md](https://github.com/rapira-rs/rapira/blob/main/CONTRIBUTING.md) описаны генерация стабов (`make stubs`), покрытие, тестовые фикстуры gRPC, проверки линтера и цели фаззинга.
