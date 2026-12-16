---
title: Budowanie ze źródeł
description: Wymagania i instrukcje kompilacji Rapiry na Linuksie, macOS i Windowsie.
---

Kompiluj Rapirę ze źródeł na Linuksie, macOS lub Windowsie, gdy gotowe pakiety nie pasują do Twojego środowiska. Budowanie wymaga Rusta, zestawu narzędzi C23, `libclang` oraz biblioteki PHP ZTS z obsługą osadzania (embed).

## Kiedy budować ze źródeł

- **Nieobsługiwana platforma:** Twoja architektura procesora lub system operacyjny nie ma gotowego artefaktu.
- **Starsze biblioteki hosta:** Twoja dystrybucja Linuksa nie spełnia minimalnych wymagań glibc lub OpenSSL podanych na stronie [Instalacja](/pl/docs/intro/installation).
- **Statycznie linkowane rozszerzenia PHP:** chcesz wkompilować dodatkowe rozszerzenia spoza [dołączonego zestawu](/pl/docs/intro/installation#the-bundled-php-runtime) bezpośrednio w `libphp`. Zobacz [Rozszerzenia PHP](/pl/docs/php-extensions/), aby zainstalować lub załadować dynamiczne rozszerzenia ZTS bez ponownego budowania Rapiry.
- **Lokalne poprawki:** modyfikujesz Rapirę lub potrzebujesz jeszcze niewydanej zmiany.

## Zestaw narzędzi

- **Rust stable:** zainstaluj przez [rustup](https://rustup.rs/). Plik `rust-toolchain.toml` automatycznie wybiera kanał stable.
- **Kompilator C23:** kompiluje interfejs C Rapiry z nagłówkami PHP. Na Linuksie użyj GCC 14 lub nowszego albo Clanga 18 lub nowszego. Na macOS użyj Xcode Command Line Tools. Na Windowsie użyj Visual Studio C++ Build Tools.
- **libclang:** używany przez Bindgen do generowania wiązań Zend API. Bindgen przekazuje flagę `-std=gnu23`, więc kompilacje na Linuksie wymagają `libclang` 18 lub nowszego (ustaw `LIBCLANG_PATH`, jeśli systemowy pakiet `libclang-dev` jest starszy, na przykład `libclang` 14 w Ubuntu 22.04). Zainstaluj `libclang-dev` na Debianie/Ubuntu, `clang-devel` na Fedorze, `clang` na Archu, Xcode Command Line Tools na macOS lub LLVM (`clang.exe` i `libclang.dll`) na Windowsie.

## PHP z SAPI embed

Zbuduj bezpieczne wątkowo (ZTS) PHP 8.4, 8.5 lub 8.6 z flagami `--enable-zts --enable-embed=shared --disable-zend-signals`. Te flagi budują `libphp.so` na Linuksie lub `libphp.dylib` na macOS. Statyczne kompilacje dla Linuksa używają `--enable-embed=static` (`libphp.a`). Kompilacje dla Windowsa tworzą `php8ts.dll` i `php8ts.lib`.

Wieloworkerowy OPcache wymaga PHP 8.4.29, 8.5.14, 8.6.1 lub nowszego. Szczegóły i obejścia opisuje sekcja [Wybór wersji PHP](/pl/docs/intro/installation#choosing-a-php-version).

> [!NOTE]
> **Wymagane ZTS PHP**
>
> Rapira wymaga bezpiecznego wątkowo (ZTS) PHP na Linuksie, macOS i Windowsie oraz odrzuca nagłówki niewspółbieżne wątkowo (NTS) w czasie kompilacji. Większość pakietów embed w dystrybucjach Linuksa to kompilacje NTS, więc zbuduj ZTS PHP ze źródeł.

> [!WARNING]
> **macOS nie ma pakietu z SAPI embed**
>
> Formuła `php` z Homebrew pomija SAPI embed. Na macOS zbuduj PHP ze źródeł.

### Budowanie PHP ze źródeł

Zbuduj ZTS PHP ze źródeł dla wielu workerów lub własnych rozszerzeń. Plik `.github/php-configure-flags.txt` zawiera opcje configure dla dołączonych rozszerzeń (`bcmath`, `intl`, `pdo_pgsql`, `pgsql`, `sodium`).

Zainstaluj zależności potrzebne do budowania PHP:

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
# Zainstaluj PowerShell 7, Visual Studio C++ Build Tools (MSVC + Windows SDK),
# LLVM (clang.exe + libclang.dll) oraz CMake (dla zależności ARM64 PHP 8.4/8.5).
# Uruchom te polecenia w jednej natywnej sesji PowerShell 7:
git clone https://github.com/rapira-rs/rapira-windows.git
cd rapira-windows
$php = .\ci\resolve-php.ps1 -Branch 8.6 | ConvertFrom-Json
$arch = [Runtime.InteropServices.RuntimeInformation]::OSArchitecture.ToString().ToLowerInvariant()
$install = Join-Path ([IO.Path]::GetTempPath()) "rapira-php-$($php.php_version)-$arch"
.\ci\build-php.ps1 -PhpVersion $php.php_version -SourceUrl $php.source_url -SourceSha256 $php.source_sha256 -InstallDirectory $install
```
{{< /code-tab >}}
{{< /code-group >}}

Na Linuksie i macOS uruchom `make php` z katalogu źródeł Rapiry na osobnym klonie `php-src`:

```bash
make php PHP_SRC=/path/to/php-src
```

Ten cel buduje ZTS PHP ze współdzieloną biblioteką embed w `$HOME/.local/share/php-zts` i włącza `sodium` w `etc/php/conf.d`. Ustaw `PHP_PREFIX`, aby zainstalować w innym miejscu.

Aby budować bezpośrednio wewnątrz `php-src`:

```bash
export PHP_PREFIX="$HOME/.local/share/php-zts"
./buildconf --force
./configure --prefix="$PHP_PREFIX" $(tr '\n' ' ' < /path/to/rapira/.github/php-configure-flags.txt)
make -j"$(getconf _NPROCESSORS_ONLN)"
make install
```

Bezpośrednie kompilacje przez `./configure` pomijają `igbinary`. Na macOS przekaż `--with-iconv="$(xcrun --show-sdk-path)/usr"` oraz `--with-gettext="$(brew --prefix gettext)"` do `./configure`. Aby uzyskać dokładnie ten sam zestaw rozszerzeń co w wydaniu (włącznie ze zweryfikowanym `igbinary` dla PHP 8.4 i PHP 8.5), uruchom [`.github/build-php.sh`](https://github.com/rapira-rs/rapira/blob/main/.github/build-php.sh).

### Zwykłe dowiązanie symboliczne `libphp.so` na Debianie i Ubuntu

Linker szuka `-lphp` (`libphp.so` na Linuksie, `libphp.dylib` na macOS) w `lib` i `lib64` w prefiksie PHP. Debian i Ubuntu dostarczają wyłącznie nazwy z wersją, takie jak `libphp8.4.so`. Utwórz dowiązanie symboliczne `libphp.so`:

```bash
sudo ln -sf /usr/lib/libphp8.4.so /usr/lib/libphp.so
```

Bez dostępu do roota umieść dowiązanie symboliczne w katalogu użytkownika i wskaż je linkerowi oraz loaderowi:

```bash
mkdir -p ~/.local/phplib
ln -sf /usr/lib/libphp8.4.so ~/.local/phplib/libphp.so
export RUSTFLAGS="--cfg tokio_unstable -L native=$HOME/.local/phplib"
export LD_LIBRARY_PATH="$HOME/.local/phplib:/usr/lib"
```

## Budowanie Rapiry {#building-rapira}

Ustaw `PHP_CONFIG` na zainstalowane `php-config` na Linuksie lub macOS (albo przekaż ścieżki devel/runtime PHP do `dev.ps1` na Windowsie), a następnie zbuduj:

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
# Uruchom w tej samej sesji PowerShell 7 wewnątrz rapira-windows po zbudowaniu PHP:
.\dev.ps1 -Devel $env:PHP_DEVEL_DIR -Runtime $env:PHP_RUNTIME -Task build -Release
```
{{< /code-tab >}}
{{< /code-group >}}

Zachowaj `--cfg tokio_unstable` w `RUSTFLAGS` na Linuksie, aby czytnik plików Tokio mógł używać `io_uring`, gdy jądro na to pozwala. Jeśli domyślny systemowy kompilator C lub `libclang` na Linuksie jest starszy niż GCC 14 lub Clang 18, wyeksportuj `CC=gcc-14` (lub `CC=clang-18`) oraz `LIBCLANG_PATH` przed uruchomieniem `cargo build --release`. Cargo zapisuje plik wykonywalny w `target/release/rapira` na Linuksie i macOS albo w `target\x86_64-pc-windows-msvc\release\rapira.exe` (`aarch64-pc-windows-msvc` na ARM64) na Windowsie.

> [!TIP]
> Uruchom `make test` na Linuksie lub macOS (albo `.\dev.ps1 -Devel ... -Runtime ... -Task test` na Windowsie), aby zweryfikować konfigurację budowania.

### Budowanie z PGO (Linux) {#pgo}

Na Linuksie `x86_64` i `aarch64` możesz zastosować optymalizację sterowaną profilem (PGO), aby poprawić przepustowość i opóźnienia ogonowe (tail latency). Przekaż `--target "$TRIPLE"` do Cargo, aby flagi PGO nie miały zastosowania do skryptów budowania ani makr proceduralnych. Cargo zapisuje wynikowy plik binarny w `target/$TRIPLE/release/rapira`. Postępuj zgodnie z sekcją [Budowanie Rapiry](#building-rapira), aby ustawić `PHP_CONFIG` i `LD_LIBRARY_PATH` przed tymi krokami.

#### Używanie opublikowanego profilu

CI publikuje natywne profile dla Linuksa `x86_64` i `aarch64` w [wydaniu `pgo` w repozytorium `rapira-rs/benchmarks`](https://github.com/rapira-rs/benchmarks/releases/tag/pgo). Uruchom `rustc -vV` na hoście budującym. Wybierz archiwum w `pgo-index.json`, które pasuje do Twojego pola `target`, wydania `rustc` oraz `LLVM version`. Nie stosuj profilu `x86_64` do kompilacji `aarch64`.

Rozpakuj pasujące archiwum. Sprawdź, czy pola w jego pliku `pgo.json` pasują do wyniku `rustc -vV`. Następnie skompiluj Rapirę z flagami `-Cprofile-use` i `-Cllvm-args=-disable-vp`:

```bash
mkdir -p /tmp/rapira-pgo
tar xzf pgo-<sha7>-<digest8>-linux-x86_64.tar.gz -C /tmp/rapira-pgo
TRIPLE="$(rustc -vV | awk '/^host:/ { print $2 }')"
RUSTFLAGS="--cfg tokio_unstable -Cprofile-use=/tmp/rapira-pgo/merged.profdata -Cllvm-args=-disable-vp" \
  cargo build --release --locked --bin rapira --target "$TRIPLE"
```

#### Zbieranie profilu dla własnego obciążenia

Zainstaluj komponent `llvm-tools` Rusta, aby `llvm-profdata` pasowało do wersji LLVM Twojego kompilatora `rustc`:

```bash
rustup component add llvm-tools
TRIPLE="$(rustc -vV | awk '/^host:/ { print $2 }')"
LLVM_PROFDATA="$(rustc --print sysroot)/lib/rustlib/$TRIPLE/bin/llvm-profdata"
mkdir -p /tmp/rapira-pgo-data
```

Zbuduj instrumentowany plik binarny w trybie ciągłego profilowania LLVM (`-Cllvm-args=-runtime-counter-relocation -Cllvm-args=-disable-vp`):

```bash
RUSTFLAGS="--cfg tokio_unstable -Cprofile-generate=/tmp/rapira-pgo-data -Cllvm-args=-runtime-counter-relocation -Cllvm-args=-disable-vp" \
  cargo build --release --locked --bin rapira --target "$TRIPLE"
```

Uruchom instrumentowany plik binarny ze zmienną `LLVM_PROFILE_FILE` w trybie ciągłym (`%c`). Wyślij reprezentatywny ruch do swojej aplikacji:

```bash
LLVM_PROFILE_FILE="/tmp/rapira-pgo-data/rapira-%p%c.profraw" \
  "./target/$TRIPLE/release/rapira" serve /path/to/app/rapira.toml
```

Zatrzymaj serwer po zakończeniu ruchu. Scal pliki `.profraw` w plik `merged.profdata`. Następnie przebuduj Rapirę z flagą `-Cprofile-use`:

```bash
"$LLVM_PROFDATA" merge -o /tmp/rapira-pgo-data/merged.profdata /tmp/rapira-pgo-data/*.profraw
RUSTFLAGS="--cfg tokio_unstable -Cprofile-use=/tmp/rapira-pgo-data/merged.profdata -Cllvm-args=-disable-vp" \
  cargo build --release --locked --bin rapira --target "$TRIPLE"
```

Tryb ciągły (`%c`) mapuje liczniki bezpośrednio na dysk, dzięki czemu zakończenia procesów przez `_exit` nie gubią danych profilu. Ponieważ tryb ciągły wyłącza profilowanie wartości na Linuksie, przekazuj `-Cllvm-args=-disable-vp` zarówno podczas instrumentacji, jak i kompilacji końcowej.

## Uruchamianie pliku binarnego

Rapira ładuje bibliotekę PHP przy starcie (`libphp.so`, `libphp.dylib` lub `php8ts.dll`). Jeśli biblioteka leży poza standardową ścieżką wyszukiwania, ustaw ścieżkę dynamicznego loadera. Biblioteka uruchomieniowa musi odpowiadać wersji pomocniczej PHP użytej podczas kompilacji, w przeciwnym razie Rapira kończy działanie przy starcie.

Utwórz `rapira.toml` obok `worker.php` z [Szybkiego startu](/pl/docs/intro/quickstart):

```toml
[http]
listen = "127.0.0.1:8000"

[http.pool]
entrypoint = "worker.php"
mode = "worker"
```

Uruchom skompilowany serwer:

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

W PHP 8.4 załaduj `opcache.so` (Linux i macOS) lub `php_opcache.dll` (Windows) przez `zend_extension` w `php.ini`. Zobacz [php.ini](/pl/docs/intro/installation#php-ini).

## Współtworzenie Rapiry

Uruchom `make test` (`make test_unit` i `make test_e2e`) na Linuksie lub macOS albo `.\dev.ps1 -Devel $env:PHP_DEVEL_DIR -Runtime $env:PHP_RUNTIME -Task test` na Windowsie. Zobacz [CONTRIBUTING.md](https://github.com/rapira-rs/rapira/blob/main/CONTRIBUTING.md), aby dowiedzieć się więcej o generowaniu stubów (`make stubs`), pokryciu, fiksturach gRPC, sprawdzaniu lintera i celach fuzzingu.
