---
title: Расширения PHP
description: Установите дополнительные ZTS-расширения PHP в Docker-образы Rapira, контейнеры Distroless и автономные бинарники.
---

Релизы Rapira содержат [встроенный набор ZTS-расширений PHP](/ru/docs/intro/installation/#the-bundled-php-runtime) (`bcmath`, `intl`, `mbstring`, `pdo_pgsql`, `pgsql`, `sodium`, а также `igbinary` на PHP 8.4 и 8.5). Чтобы добавить такие расширения, как `pdo_mysql`, `mongodb` или `amqp`, установите или загрузите ZTS-расширения в Docker либо через `php.ini`. Перекомпилировать Rapira не нужно, если только вы не хотите статически слинковать дополнительные расширения с `libphp`.

## Стандартный образ Docker {#standard-docker}

`ghcr.io/rapira-rs/rapira` публикует стандартные образы на основе официальных образов ZTS PHP для Debian Trixie (`php:8.4-zts-trixie`, `php:8.5-zts-trixie` и `php:8.6-cli-trixie`, по умолчанию) и Alpine (`php:8.4-zts-alpine`, `php:8.5-zts-alpine` и `php:8.6-cli-alpine`). Оба варианта сохраняют `phpize`, `php-config`, заголовочные файлы PHP в `/usr/local/include/php` и официальные вспомогательные скрипты PHP (`docker-php-ext-install`, `docker-php-ext-configure`, `docker-php-ext-enable` и `docker-php-source`). Образы Debian Trixie включают инструменты сборки C (`gcc`, `make`, `autoconf` и `pkg-config`). Образы Alpine по умолчанию не содержат эти инструменты сборки. `docker-php-ext-install` устанавливает и удаляет `$PHPIZE_DEPS` автоматически. Выполните `apk add --no-cache --virtual .build-deps $PHPIZE_DEPS` перед запуском `pie`, `pecl` или ручной сборкой с `phpize`. Поскольку `php-config` указывает на сборку ZTS, расширения автоматически компилируются для ZTS.

### Базовые расширения PHP {#core-docker}

Запустите `docker-php-ext-install`, чтобы скомпилировать расширения, входящие в архив исходников PHP (например, `pdo_mysql`, `gd` или `zip`). Если расширению требуются системные библиотеки, сначала установите нужные пакеты `-dev` с помощью `apt-get` (Debian Trixie) или `apk add --no-cache` (Alpine).

```dockerfile
FROM ghcr.io/rapira-rs/rapira:php8.6
RUN docker-php-ext-install pdo_mysql
COPY . /app
```

### Расширения PECL и PIE {#pecl-pie-docker}

Устанавливайте сторонние расширения (например, `mongodb` и `amqp`) с помощью [PIE](https://github.com/php/pie) или `pecl`. В образах PHP 8.6 отсутствуют `pecl` и `pear`, как и в официальных образах PHP 8.6. Используйте PIE на PHP 8.4, 8.5 и 8.6 либо `pecl` на PHP 8.4 и 8.5.

{{< code-group >}}
{{< code-tab label="PIE на Trixie (PHP 8.4 - 8.6)" >}}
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
{{< code-tab label="PIE на Alpine (PHP 8.4 - 8.6)" >}}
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
{{< code-tab label="PECL на Trixie (PHP 8.4 и 8.5)" >}}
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

- **Монтирование PIE на этапе сборки:** флаг `--mount` монтирует `pie` из `ghcr.io/php/pie:bin` только на время этого шага `RUN`. Установите `unzip` перед `pie install`, чтобы PIE мог распаковывать zip-архивы (в Alpine также требуется пакет `unzip`, поскольку BusyBox `unzip` отклоняет порядок опций, который использует PIE). PIE компилирует под ZTS и автоматически запускает `docker-php-ext-enable`.
- **Запросы PECL:** перенаправьте `/dev/null` в `pecl install`, чтобы интерактивные запросы configure принимали значения по умолчанию. Затем запустите `docker-php-ext-enable` для записи `.ini`-файлов в `/usr/local/etc/php/conf.d/`.
- **Библиотеки рантайма:** явно перечислите пакеты библиотек рантайма (`librabbitmq4` на Debian Trixie; `libsasl` и `rabbitmq-c` на Alpine). Иначе удаление пакетов `-dev` или `.build-deps` убирает разделяемые библиотеки, необходимые скомпилированным расширениям во время выполнения.
- **Ручная сборка из архива исходников:** расширение также можно собрать из архива с исходниками без `pecl` и PIE. Распакуйте архив в `/usr/src/php/ext/<name>` и запустите `docker-php-ext-install <name>`. Либо скомпилируйте исходники с помощью `phpize`, `./configure`, `make` и `make install`, а затем включите расширение командой `docker-php-ext-enable <name>`.

## Образ Docker Distroless {#distroless-docker}

Теги Distroless (`-distroless`) используют `gcr.io/distroless/cc-debian13:nonroot` и не содержат `/bin/sh`, `apt`, `phpize`, `pecl` и `docker-php-ext-install`. Скомпилируйте дополнительные расширения на этапе сборки на базе Debian `trixie` с помощью соответствующего образа glibc из `ghcr.io/rapira-rs/rapira` (не `-alpine`). Затем перенесите скомпилированные файлы `.so`, файлы `.ini` и все новые разделяемые библиотеки рантайма на этап Distroless:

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
# Выполните здесь Composer и прогрев кеша фреймворка.

FROM ghcr.io/rapira-rs/rapira:php8.6-distroless
COPY --from=builder /ext-rootfs/ /
COPY --from=builder /app /app
```

Соблюдайте следующие правила при добавлении расширений в образ Distroless:

- **Совпадение минорной версии PHP и библиотеки C:** используйте тег этапа сборки на базе Debian `trixie` в паре с соответствующим тегом Distroless (например, `php8.6` или `php8.6-trixie` с `php8.6-distroless`). Не собирайте расширения для Distroless на этапе `-alpine` (`musl`).
- **Расширения без новых библиотек C:** расширениям вроде `pdo_mysql` или `apcu` нужны только их файл `.so` в `$(php-config --extension-dir)` и файл `.ini` в `/usr/local/etc/php/conf.d/`.
- **Расширения с дополнительными библиотеками C:** расширения вроде `amqp` линкуются с внешними библиотеками вроде `librabbitmq.so.4`, которых нет в Distroless. Скопируйте эти библиотеки из вывода `ldd` в `/usr/lib/...`, чтобы PHP смог загрузить расширение.
- **Символическая ссылка `/lib` в Distroless:** нормализуйте пути `/lib/*` в `/usr/lib/*` перед копированием, чтобы `COPY` не перезаписал символическую ссылку `/lib` в Distroless. Установите права `0644`, чтобы UID `65532` (`nonroot`) мог читать каждый скопированный файл.

## Автономные статические и динамические бинарники {#standalone}

Автономные пакеты, архивы и статические бинарники Rapira экспортируют символы PHP и Zend, чтобы внешние ZTS-расширения `.so` (или `.dll` на Windows) могли загружаться во время выполнения:

- **Динамические бинарники:** сборки `.deb`, `.rpm`, `.tar.gz` для Linux и macOS, а также `.zip` для Windows линкуются с `libphp.so`, `libphp.dylib` или `php8ts.dll`, которые предоставляют все символы PHP и Zend.
- **Статические бинарники для Linux:** сборки `-static.tar.gz` (PHP 8.5 и 8.6) встраивают `libphp.a` с полной линковкой архива (`whole-archive`) и `-Wl,--export-dynamic`. Расширения, загруженные через `dlopen()`, разрешают символы PHP напрямую из исполняемого файла `rapira`.

Включите расширения в `php.ini`. Затем передайте `PHPRC` или `PHP_INI_SCAN_DIR` при запуске Rapira:

```ini
; Используйте абсолютный путь, если скомпилированный extension_dir не существует на хосте.
extension=/opt/rapira-ext/mongodb.so
extension=/opt/rapira-ext/amqp.so

; Либо задайте extension_dir один раз:
; extension_dir=/opt/rapira-ext
; extension=mongodb.so
; extension=amqp.so

; Загружайте расширения Zend (например, opcache.so на PHP 8.4 или xdebug.so) через zend_extension:
; zend_extension=/opt/rapira-ext/xdebug.so
```

```bash
PHPRC=/etc/rapira/php.ini PHP_INI_SCAN_DIR=/etc/rapira/conf.d rapira serve /etc/rapira/rapira.toml
```

В автономных сборках PHP использует следующие пути конфигурации по умолчанию:

- **Статические бинарники для Linux:** когда `PHPRC` не задан, PHP читает `/etc/rapira/php/php.ini` и `/etc/rapira/php/conf.d`. Скомпилированный `extension_dir` указывает на каталог этапа сборки, поэтому задайте `extension_dir` или используйте абсолютные пути к `.so`.
- **Динамические сборки для Linux и macOS:** встроенные пути INI и `extension_dir` указывают на каталоги этапа сборки. Задайте `PHPRC` для поиска `php.ini`. Задайте `PHP_INI_SCAN_DIR` для дополнительных файлов `.ini`. Укажите пути к расширениям явно.
- **Архивы для Windows:** PHP читает `php.ini` из того же каталога, где лежит `rapira.exe`, и загружает ZTS-расширения `.dll` из `ext\`. Запускайте `.\rapira.exe` из этого каталога или задайте в `extension_dir` абсолютный путь к `ext`.
- **Упакованные исполняемые файлы:** бинарники, созданные с помощью `rapira pack`, игнорируют файлы `php.ini` хоста и `PHP_INI_SCAN_DIR`, если не задано непустое значение `PHPRC`. Вы также можете встроить файл `php.ini` с помощью `--php-ini`, указывающий на файлы `.so` на хосте. См. [Упаковка приложения](/ru/docs/packing/#php-ini-opcache).
- **Рабочий каталог:** Rapira игнорирует `php.ini` в текущем рабочем каталоге.

### Обязательное совпадение ABI и ZTS {#abi-requirements}

Каждое внешнее расширение `.so` или `.dll` должно совпадать с бинарником Rapira по всем пяти критериям:

- **Потокобезопасность:** расширение должно быть собрано для ZTS (`TS`), а не NTS.
- **Минорная версия PHP и Extension API:** компилируйте под ту же минорную версию PHP и тот же номер Extension API.
- **Тип сборки:** используйте релизную сборку (`no-debug-zts`), а не отладочную сборку PHP.
- **ОС, архитектура и библиотека C:** обеспечьте совпадение ОС хоста, архитектуры процессора и библиотеки C. Автономные бинарники для Linux, образы Debian Trixie и образы Distroless используют Linux glibc (`x86_64` или `aarch64`). Образы Docker Alpine используют Linux musl (`x86_64` или `aarch64`). Сборки для macOS рассчитаны на `aarch64`, а для Windows - на MSVC (`x64` или `arm64`).
- **Библиотеки рантайма на хосте:** установите все разделяемые библиотеки C, с которыми расширение слинковано динамически (например, `librabbitmq.so.4` для `amqp` или `libssl.so.3` на хостах со статическим бинарником).

Подберите номер Extension API для вашей версии PHP:

| Версия PHP в Rapira | Extension API (`no-debug-zts-<API>`) |
| --- | --- |
| PHP 8.4 | `20240924` (`no-debug-zts-20240924`) |
| PHP 8.5 | `20250925` (`no-debug-zts-20250925`) |
| PHP 8.6 | `20261112` (`no-debug-zts-20261112`) |

Собирайте `.so`-расширения для Linux внутри соответствующего образа `ghcr.io/rapira-rs/rapira` (`trixie` для целей на базе glibc и Distroless или `alpine` для Alpine). Либо используйте готовые бинарники ZTS с совпадающим номером Extension API и библиотекой C. Проверьте загрузку расширения с помощью `extension_loaded()` или `phpinfo()`. При ошибках загрузки модулей проверяйте stderr при запуске.

## Статическая компиляция из исходников {#from-source}

Чтобы слинковать дополнительные расширения напрямую в `libphp` без файлов `.so` во время выполнения, соберите ZTS PHP и Rapira из исходников. См. [Сборка из исходников](/ru/docs/intro/build-from-source/).
