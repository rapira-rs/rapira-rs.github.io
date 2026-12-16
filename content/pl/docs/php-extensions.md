---
title: Rozszerzenia PHP
description: Instalacja dodatkowych rozszerzeń PHP ZTS w obrazach Docker Rapiry, kontenerach Distroless i samodzielnych binarkach.
---

Wydania Rapiry zawierają [dołączony zestaw rozszerzeń PHP ZTS](/pl/docs/intro/installation/#the-bundled-php-runtime) (`bcmath`, `intl`, `mbstring`, `pdo_pgsql`, `pgsql`, `sodium`, a także `igbinary` w PHP 8.4 i 8.5). Aby dodać rozszerzenia takie jak `pdo_mysql`, `mongodb` lub `amqp`, zainstaluj lub załaduj rozszerzenia ZTS w Dockerze albo przez `php.ini`. Nie musisz ponownie kompilować Rapiry, chyba że chcesz mieć dodatkowe rozszerzenia statycznie wlinkowane w `libphp`.

## Standardowy obraz Docker {#standard-docker}

`ghcr.io/rapira-rs/rapira` publikuje standardowe obrazy oparte na oficjalnych obrazach PHP ZTS dla Debiana Trixie (`php:8.4-zts-trixie`, `php:8.5-zts-trixie` i `php:8.6-cli-trixie`, domyślny) oraz Alpine (`php:8.4-zts-alpine`, `php:8.5-zts-alpine` i `php:8.6-cli-alpine`). Oba warianty zachowują `phpize`, `php-config`, nagłówki PHP w `/usr/local/include/php` oraz oficjalne skrypty pomocnicze PHP (`docker-php-ext-install`, `docker-php-ext-configure`, `docker-php-ext-enable` i `docker-php-source`). Obrazy Debiana Trixie zawierają narzędzia budowania C (`gcc`, `make`, `autoconf` i `pkg-config`). Obrazy Alpine domyślnie nie zawierają tych narzędzi budowania. `docker-php-ext-install` automatycznie instaluje i usuwa `$PHPIZE_DEPS`. Uruchom `apk add --no-cache --virtual .build-deps $PHPIZE_DEPS` przed kompilacjami z użyciem `pie`, `pecl` lub ręcznego `phpize`. Ponieważ `php-config` wskazuje na kompilację ZTS, rozszerzenia kompilują się dla ZTS automatycznie.

### Podstawowe rozszerzenia PHP {#core-docker}

Uruchom `docker-php-ext-install`, aby skompilować rozszerzenia dołączone do archiwum źródeł PHP (na przykład `pdo_mysql`, `gd` lub `zip`). Zainstaluj najpierw wymagane pakiety `-dev` za pomocą `apt-get` (Debian Trixie) lub `apk add --no-cache` (Alpine), gdy rozszerzenie potrzebuje bibliotek systemowych.

```dockerfile
FROM ghcr.io/rapira-rs/rapira:php8.6
RUN docker-php-ext-install pdo_mysql
COPY . /app
```

### Rozszerzenia PECL i PIE {#pecl-pie-docker}

Zainstaluj zewnętrzne rozszerzenia (na przykład `mongodb` i `amqp`) za pomocą [PIE](https://github.com/php/pie) lub `pecl`. Obrazy PHP 8.6 nie zawierają `pecl` ani `pear`, zgodnie z oficjalnymi obrazami PHP 8.6. Użyj PIE w PHP 8.4, 8.5 i 8.6. Użyj `pecl` w PHP 8.4 i 8.5.

{{< code-group >}}
{{< code-tab label="PIE w Trixie (PHP 8.4 - 8.6)" >}}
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
{{< code-tab label="PIE w Alpine (PHP 8.4 - 8.6)" >}}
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
{{< code-tab label="PECL w Trixie (PHP 8.4 i 8.5)" >}}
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

- **Montowanie budowania PIE:** flaga `--mount` montuje `pie` z `ghcr.io/php/pie:bin` wyłącznie na czas tego kroku `RUN`. Zainstaluj `unzip` przed `pie install`, aby PIE mogło rozpakowywać archiwa zip (Alpine również potrzebuje pakietu `unzip`, ponieważ `unzip` z BusyBoxa odrzuca kolejność opcji używaną przez PIE). PIE kompiluje dla ZTS i uruchamia `docker-php-ext-enable` automatycznie.
- **Pytania PECL:** przekieruj `/dev/null` do `pecl install`, aby interaktywne pytania konfiguracji przyjmowały wartości domyślne. Następnie uruchom `docker-php-ext-enable`, aby zapisać pliki `.ini` w `/usr/local/etc/php/conf.d/`.
- **Biblioteki uruchomieniowe:** wymień jawnie pakiety bibliotek uruchomieniowych (`librabbitmq4` w Debianie Trixie; `libsasl` i `rabbitmq-c` w Alpine). W przeciwnym razie odinstalowanie pakietów `-dev` lub `.build-deps` usuwa biblioteki współdzielone wymagane przez skompilowane rozszerzenia w czasie działania.
- **Ręczne budowanie z archiwum źródeł:** możesz też zbudować dowolne rozszerzenie z jego archiwum źródeł bez `pecl` i PIE. Rozpakuj je do `/usr/src/php/ext/<name>` i uruchom `docker-php-ext-install <name>`. Albo uruchom `phpize`, `./configure`, `make`, `make install` i `docker-php-ext-enable <name>`.

## Obraz Docker Distroless {#distroless-docker}

Tagi Distroless (`-distroless`) używają `gcr.io/distroless/cc-debian13:nonroot` i nie zawierają `/bin/sh`, `apt`, `phpize`, `pecl` ani `docker-php-ext-install`. Kompiluj dodatkowe rozszerzenia w etapie budującym opartym na Debianie `trixie`, używając pasującego obrazu glibc `ghcr.io/rapira-rs/rapira` (nie `-alpine`). Następnie skopiuj skompilowane pliki `.so`, pliki `.ini` oraz wszystkie nowe biblioteki współdzielone czasu wykonania do obrazu Distroless:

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
# Uruchom tutaj Composera i rozgrzewanie pamięci podręcznej frameworka.

FROM ghcr.io/rapira-rs/rapira:php8.6-distroless
COPY --from=builder /ext-rootfs/ /
COPY --from=builder /app /app
```

Pamiętaj o tych zasadach podczas dodawania rozszerzeń do obrazu Distroless:

- **Dopasuj wersję pomocniczą PHP i bibliotekę C:** połącz tag budujący Debiana `trixie` z odpowiadającym mu tagiem Distroless (na przykład `php8.6` lub `php8.6-trixie` z `php8.6-distroless`). Nie buduj rozszerzeń dla Distroless w etapie `-alpine` (`musl`).
- **Rozszerzenia bez nowych bibliotek C:** rozszerzenia takie jak `pdo_mysql` lub `apcu` wymagają wyłącznie własnego pliku `.so` w `$(php-config --extension-dir)` oraz pliku `.ini` w `/usr/local/etc/php/conf.d/`.
- **Rozszerzenia z dodatkowymi bibliotekami C:** rozszerzenia takie jak `amqp` linkują zewnętrzne biblioteki, takie jak `librabbitmq.so.4`, których Distroless nie zawiera. Skopiuj te biblioteki z `ldd` do `/usr/lib/...`, aby PHP mogło załadować rozszerzenie.
- **Dowiązanie symboliczne `/lib` w Distroless:** znormalizuj ścieżki `/lib/*` do `/usr/lib/*` przed kopiowaniem, aby `COPY` nie nadpisało dowiązania symbolicznego `/lib` w Distroless. Ustaw uprawnienia `0644`, aby UID `65532` (`nonroot`) mógł odczytać każdy skopiowany plik.

## Samodzielne binarki statyczne i dynamiczne {#standalone}

Samodzielne pakiety, archiwa oraz statyczne binarki Rapiry eksportują symbole PHP i Zend, dzięki czemu zewnętrzne rozszerzenia ZTS `.so` (lub `.dll` na Windowsie) mogą ładować się w czasie działania:

- **Binarki dynamiczne:** kompilacje `.deb`, `.rpm`, `.tar.gz` dla Linuksa i macOS oraz `.zip` dla Windowsa linkują `libphp.so`, `libphp.dylib` lub `php8ts.dll`, co udostępnia wszystkie symbole PHP i Zend.
- **Statyczne binarki dla Linuksa:** kompilacje `-static.tar.gz` (PHP 8.5 i 8.6) osadzają `libphp.a` z linkowaniem whole-archive oraz `-Wl,--export-dynamic`. Rozszerzenia ładowane przez `dlopen()` rozwiązują symbole PHP bezpośrednio z pliku wykonywalnego `rapira`.

Włącz rozszerzenia w `php.ini`, a następnie przekaż `PHPRC` lub `PHP_INI_SCAN_DIR` podczas uruchamiania Rapiry:

```ini
; Użyj ścieżki bezwzględnej, gdy wkompilowany extension_dir nie istnieje na hoście.
extension=/opt/rapira-ext/mongodb.so
extension=/opt/rapira-ext/amqp.so

; Albo ustaw extension_dir raz:
; extension_dir=/opt/rapira-ext
; extension=mongodb.so
; extension=amqp.so

; Ładuj rozszerzenia Zend (takie jak opcache.so w PHP 8.4 lub xdebug.so) przez zend_extension:
; zend_extension=/opt/rapira-ext/xdebug.so
```

```bash
PHPRC=/etc/rapira/php.ini PHP_INI_SCAN_DIR=/etc/rapira/conf.d rapira serve /etc/rapira/rapira.toml
```

PHP używa następujących domyślnych ścieżek konfiguracji w samodzielnych kompilacjach:

- **Statyczne binarki dla Linuksa:** gdy `PHPRC` jest nieustawiona, PHP odczytuje `/etc/rapira/php/php.ini` i `/etc/rapira/php/conf.d`. Wkompilowany `extension_dir` wskazuje na katalog z czasu budowania, więc ustaw `extension_dir` albo użyj bezwzględnych ścieżek `.so`.
- **Dynamiczne kompilacje dla Linuksa i macOS:** wbudowane ścieżki INI i `extension_dir` wskazują na katalogi z czasu budowania. Ustaw `PHPRC` do wyszukiwania `php.ini`. Ustaw `PHP_INI_SCAN_DIR` dla dodatkowych plików `.ini`. Jawnie podaj ścieżki rozszerzeń.
- **Archiwa dla Windowsa:** PHP odczytuje `php.ini` z tego samego folderu co `rapira.exe` i ładuje rozszerzenia ZTS `.dll` z katalogu `ext\`. Uruchom `.\rapira.exe` z tego folderu albo ustaw `extension_dir` na bezwzględną ścieżkę katalogu `ext`.
- **Spakowane pliki wykonywalne:** pliki binarne utworzone przez `rapira pack` ignorują pliki `php.ini` hosta i `PHP_INI_SCAN_DIR`, chyba że ustawisz niepustą wartość `PHPRC`. Możesz też osadzić `php.ini` przez `--php-ini`, który wskazuje na pliki `.so` na hoście. Zobacz [Pakowanie aplikacji](/pl/docs/packing/#php-ini-opcache).
- **Katalog roboczy:** Rapira ignoruje `php.ini` w bieżącym katalogu roboczym.

### Wymagana zgodność ABI i ZTS {#abi-requirements}

Każde zewnętrzne rozszerzenie `.so` lub `.dll` musi być zgodne z plikiem binarnym Rapiry pod względem wszystkich pięciu kryteriów:

- **Bezpieczeństwo wątkowe (ZTS):** rozszerzenie musi być zbudowane dla ZTS (`TS`), a nie NTS.
- **Wersja pomocnicza PHP i Extension API:** kompiluj względem tej samej wersji pomocniczej PHP i tego samego numeru Extension API.
- **Typ kompilacji:** użyj kompilacji release (`no-debug-zts`), a nie kompilacji debug PHP.
- **System operacyjny, architektura i biblioteka C:** dopasuj system operacyjny hosta, architekturę procesora i bibliotekę C. Samodzielne binarki dla Linuksa, obrazy Debiana Trixie oraz obrazy Distroless używają Linuksa glibc (`x86_64` lub `aarch64`). Obrazy Docker Alpine używają Linuksa musl (`x86_64` lub `aarch64`). Na macOS celem jest `aarch64`, a na Windowsie MSVC (`x64` lub `arm64`).
- **Biblioteki uruchomieniowe hosta:** zainstaluj wszystkie współdzielone biblioteki C, z którymi rozszerzenie linkuje się dynamicznie (takie jak `librabbitmq.so.4` dla `amqp` lub `libssl.so.3` na hostach uruchamiających statyczną binarkę).

Dopasuj numer Extension API do swojej wersji PHP:

| Wersja PHP w Rapirze | Extension API (`no-debug-zts-<API>`) |
| --- | --- |
| PHP 8.4 | `20240924` (`no-debug-zts-20240924`) |
| PHP 8.5 | `20250925` (`no-debug-zts-20250925`) |
| PHP 8.6 | `20261112` (`no-debug-zts-20261112`) |

Buduj linuksowe rozszerzenia `.so` wewnątrz pasującego obrazu `ghcr.io/rapira-rs/rapira` (`trixie` dla celów glibc i Distroless albo `alpine` dla Alpine). Możesz też użyć gotowych binarek ZTS z pasującym numerem Extension API i biblioteką C. Zweryfikuj załadowanie rozszerzenia za pomocą `extension_loaded()` lub `phpinfo()`. W razie błędów ładowania modułu sprawdź stderr przy starcie.

## Statyczna kompilacja ze źródeł {#from-source}

Aby linkować dodatkowe rozszerzenia bezpośrednio w `libphp` bez plików `.so` czasu wykonania, zbuduj ZTS PHP i Rapirę ze źródeł. Zobacz [Budowanie ze źródeł](/pl/docs/intro/build-from-source/).
