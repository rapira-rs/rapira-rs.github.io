---
title: Установка
description: Установите Rapira на Linux, macOS, Windows или в Docker. Проверьте контрольные суммы и настройте php.ini.
---

Каждый пакет или архив Rapira включает исполняемый файл `rapira` и встроенную потокобезопасную (ZTS) среду выполнения PHP. Для обслуживания HTTP и gRPC не требуется отдельный бинарник `php` на хосте. Пакеты, архивы и образы Distroless не включают `php-fpm` и запускают PHP-скрипты через `rapira php` в Rapira v0.12.0 и новее. См. [Запуск команд PHP CLI](/ru/docs/cli/#php-cli).

<section class="faq-section">
<details class="faq-item">
<summary>Что такое <code>libphp</code> и зачем Rapira включает PHP в поставку?</summary>
<div class="faq-answer">

PHP собирает несколько серверных интерфейсов (SAPI). `cli` создаёт `php`, `fpm` создаёт `php-fpm`, а `embed` создаёт разделяемую библиотеку (`libphp.so`, `libphp.dylib` или `php8ts.dll`). Rapira использует embed SAPI, чтобы сервер напрямую управлял жизненным циклом запросов без FastCGI и сокетов.

Большинство операционных систем не поставляют потокобезопасную (ZTS) сборку embed PHP. PHP из Homebrew не содержит embed SAPI, а пакеты дистрибутивов вроде `libphpX.Y-embed`, `php-embedded` и `php-embed` обычно непотокобезопасны (NTS). Каждый релиз Rapira собирает ZTS PHP из официального архива исходников PHP и поставляет его вместе с бинарником.

</div>
</details>
</section>

## Выбор версии PHP {#choosing-a-php-version}

Имя каждого файла релиза содержит `php8.4`, `php8.5` или `php8.6`. Выбирайте `php8.6`, если приложению не требуются PHP 8.4 или PHP 8.5 (например, для `igbinary`).

Для запуска нескольких воркеров с включённым OPcache требуется [исправление блокировки потоков PHP](https://github.com/php/php-src/commit/36c6d1f500f7ec477f6eae0b0f5c46b041d82347) из PHP 8.4.29, 8.5.14, 8.6.1 или новее. На более старых патч-релизах (например, PHP 8.6.0) сборки для Linux и macOS завершаются с кодом `1`, если OPcache работает более чем с одним воркером. Поскольку PHP 8.5 и PHP 8.6 включают OPcache по умолчанию, на неисправленных патч-релизах используйте один из вариантов:

- Обновитесь до PHP 8.4.29, 8.5.14, 8.6.1 или новее.
- Задайте общее число воркеров во всех пулах равным `1`.
- Установите `opcache.enable = 0` в `php.ini`.

Rapira не использует и не изменяет установленный системный PHP, `php-fpm` или PHP из Homebrew. Запускайте `bin/console` и `artisan` с помощью `rapira php`, а для Composer используйте бинарник `php` на хосте или стандартный образ Docker. См. [Запуск команд PHP CLI](/ru/docs/cli/#php-cli).

<section class="faq-section">
<details class="faq-item">
<summary>Почему для каждой минорной версии PHP нужна своя сборка Rapira?</summary>
<div class="faq-answer">

Двоичный интерфейс PHP (ABI) меняется между минорными версиями. Каждый бинарник `rapira` слинкован с одной минорной версией PHP и не может подменять рантаймы разных минорных версий.

</div>
</details>
<details class="faq-item">
<summary>Как переключить минорную версию PHP?</summary>
<div class="faq-answer">

В случае пакетов `.deb` или `.rpm` установите пакет для целевой версии PHP. Менеджер пакетов автоматически заменит предыдущий пакет Rapira. Все версии используют одни и те же пути и объявляют `provides`, `conflicts` и `replaces` (или `obsoletes` для RPM). В Homebrew формулы `rapira` и `rapira-php85` конфликтуют по бинарнику `rapira`. Отключите ссылки активной формулы перед установкой или подключением другой формулы. Установки из архивов располагаются в отдельных каталогах и могут сосуществовать на одном хосте.

</div>
</details>
</section>

## Артефакты релиза

Откройте [страницу загрузки](/ru/download/), чтобы выбрать операционную систему, архитектуру, версию PHP и формат пакета, а также скопировать контрольную сумму SHA-256.

- **Linux:** `.deb`, `.rpm`, [Homebrew](#homebrew) (`x86_64` и `arm64`, PHP 8.5 и PHP 8.6), динамические `.tar.gz` и [статические бинарники для Linux](#static-linux) (`-static.tar.gz`, только PHP 8.5 и PHP 8.6).
- **macOS:** [Homebrew](#homebrew) (PHP 8.5 и PHP 8.6) и архивы `.tar.gz` для Apple Silicon (`aarch64`) под macOS 26 или новее.
- **Windows:** установщик PowerShell и архивы `.zip` для `x86_64` (Windows 10, Windows 11, Windows Server) и `arm64` (Windows 11).

Пакеты, архивы, статические бинарники и образы Docker с glibc (`trixie` и `distroless`) для Linux (`x86_64` и `arm64`) используют профильную оптимизацию (Profile-Guided Optimization, PGO) в Rapira v0.12.0 и новее. CI собирает каждый нативный профиль на реальных нагрузках HTTP, gRPC и баз данных. Сборки Alpine (`musl`), macOS и Windows не используют PGO.

Проверяйте каждый скачанный файл по файлу `SHA256SUMS.txt` до установки. См. [Проверка контрольных сумм](#verifying-checksums).

## Debian и Ubuntu

Скачайте пакет `.deb` и установите его с помощью `apt`:

```bash
curl -LO https://github.com/rapira-rs/rapira/releases/download/v0.12.0/rapira-php8.6_0.12.0-1_amd64.deb
sudo apt install ./rapira-php8.6_0.12.0-1_amd64.deb
rapira --version
```

Пакет устанавливает `/usr/bin/rapira`, `/usr/lib/rapira/libphp.so` (плюс необходимые библиотеки и `opcache.so` на PHP 8.4) и документацию в `/usr/share/doc/rapira/`. Он не устанавливает юнит systemd, `rapira.toml` и `php.ini`. Настройка systemd описана в разделе [Запуск в продакшене](/ru/docs/deployment/).

Пакетам для PHP 8.4 и PHP 8.5 требуются glibc 2.34 и OpenSSL 3.0 или новее (Debian 12, Ubuntu 22.04, Ubuntu 24.04). Пакетам для PHP 8.6 требуются glibc 2.34 и OpenSSL 3.3 или новее (Debian 13, Ubuntu 26.04). На Debian 12 или Ubuntu 24.04 устанавливайте пакеты PHP 8.4 или PHP 8.5 либо используйте [статический бинарник для Linux](#static-linux).

## RHEL, Rocky и Fedora

Скачайте пакет `.rpm` и установите его с помощью `dnf`:

```bash
curl -LO https://github.com/rapira-rs/rapira/releases/download/v0.12.0/rapira-php8.6-0.12.0-1.x86_64.rpm
sudo dnf install ./rapira-php8.6-0.12.0-1.x86_64.rpm
rapira --version
```

Пакеты RPM для PHP 8.4 и PHP 8.5 требуют glibc 2.34 и OpenSSL 3.0 или новее (RHEL 9, Rocky 9, AlmaLinux 9, Fedora). Пакеты RPM для PHP 8.6 требуют OpenSSL 3.3 и RHEL 9.7 или новее.

## Homebrew {#homebrew}

Установите Rapira из [rapira-rs/homebrew-tap](https://github.com/rapira-rs/homebrew-tap) на macOS Apple Silicon (macOS 26 или новее) и Linux (`x86_64` и `arm64`):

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

Формула `rapira` устанавливает встроенный ZTS PHP 8.6, а `rapira-php85` устанавливает встроенный ZTS PHP 8.5. Обе формулы используют официальные релизные архивы: динамические сборки на macOS и [статические бинарники для Linux](#static-linux) на Linux. Ни одна из формул не зависит от формулы `php` в Homebrew. Для PHP 8.4 используйте пакет `.deb`, пакет `.rpm` или архив.

Каждая формула устанавливает файлы в каталог `libexec` Homebrew и создаёт символическую ссылку в `bin` только для `rapira`. Перед установкой или подключением другой версии PHP отключите ссылки активной формулы:

```bash
brew unlink rapira
brew install rapira-rs/tap/rapira-php85
# Или подключите формулу, если rapira-php85 уже установлена:
brew link rapira-php85
```

## Архивы для Linux, macOS и Windows

Каждый архив распаковывается в самодостаточный каталог:

- **Linux и macOS (`.tar.gz`):** `bin/rapira`, `lib/rapira/` (`libphp.so` или `libphp.dylib`, библиотеки рантайма и `opcache.so` на PHP 8.4), `share/php/PHP_VERSION.txt`, `share/rapira/pgo.json` (в архивах для Linux с PGO-оптимизацией), `README.md` и `LICENSE`.
- **Windows (`.zip`):** `rapira.exe`, `php8ts.dll`, библиотеки DLL рантайма, `ext\`, `php.ini`, `PHP_VERSION.txt`, `README.md` и `LICENSE`.

Установите Rapira для вашей платформы:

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

### Статические бинарники для Linux {#static-linux}

Тегированные релизы включают статические архивы для Linux для PHP 8.5 и PHP 8.6 на архитектурах `x86_64` и `aarch64` (`-static.tar.gz`). Каждый архив статически линкует `libphp.a` и библиотеки расширений в один исполняемый файл `rapira` без каталога `lib/rapira/`. Статические архивы в Rapira v0.12.0 и новее используют нативные профили PGO для Linux и записывают сведения о происхождении в `share/rapira/pgo.json`. Ночные сборки не содержат статических архивов.

Установите статический бинарник в `PATH`:

```bash
curl -LO https://github.com/rapira-rs/rapira/releases/download/v0.12.0/rapira-v0.12.0-php8.6-linux-x86_64-static.tar.gz
tar xzf rapira-v0.12.0-php8.6-linux-x86_64-static.tar.gz
sudo install -m 0755 rapira-v0.12.0-php8.6-linux-x86_64-static/bin/rapira /usr/local/bin/rapira
rapira --version
```

Статический бинарник требует glibc 2.34 или новее и не требует совпадения версии OpenSSL на хосте. Он экспортирует символы PHP, чтобы внешние расширения через `dlopen()` по-прежнему могли загружаться. См. [Автономные статические и динамические бинарники](/ru/docs/php-extensions/#standalone). Если `SSL_CERT_FILE` и `SSL_CERT_DIR` не заданы, Rapira при запуске проверяет стандартные системные пути к хранилищу CA. Объедините статический бинарник с [`rapira pack`](/ru/docs/packing/), чтобы собрать один самодостаточный исполняемый файл для вашего PHP-приложения.

### Установка без прав root или администратора

Сохраните весь распакованный каталог в профиле пользователя и добавьте бинарник в пользовательский `PATH`:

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
# Устанавливает в %LOCALAPPDATA%\Programs\Rapira и обновляет пользовательский PATH без прав администратора.
irm https://rapira.rs/install.ps1 | iex
rapira --version
```
{{< /code-tab >}}
{{< /code-group >}}

Добавьте `$HOME/.local/bin` в `PATH` на Linux или macOS, если ваша оболочка ещё не включает этот каталог.

> [!WARNING]
> Динамические сборки находят встроенные библиотеки PHP относительно исполняемого файла. Не нарушайте структуру распакованного каталога. На Linux и macOS создавайте символическую ссылку на `bin/rapira` вместо копирования `bin/rapira` в `/usr/local/bin/`.

<section class="faq-section">
<details class="faq-item">
<summary>Почему символическая ссылка работает, а копирование <code>bin/rapira</code> приводит к ошибке?</summary>
<div class="faq-answer">

Динамические бинарники содержат относительный rpath (`$ORIGIN/../lib/rapira` на Linux, `@loader_path/../lib/rapira` на macOS). Загрузчик разрешает символическую ссылку до вычисления rpath, поэтому бинарник находит соседний каталог `lib/rapira`. Скопированный в `/usr/local/bin` бинарник не имеет рядом каталога `lib/rapira` и не может загрузить `libphp`.

</div>
</details>
<details class="faq-item">
<summary>Какие системные библиотеки требуются динамическим архивам?</summary>
<div class="faq-answer">

- **Linux:** `lib/rapira/` включает `libphp.so`, ICU, libxml2, SQLite и libpq. Хост должен предоставлять OpenSSL 3.0 (OpenSSL 3.3+ для PHP 8.6), libcurl, zlib и libstdc++. Пакеты `.deb` и `.rpm` объявляют эти зависимости автоматически.
- **macOS:** `lib/rapira/` включает `libphp.dylib` и все несистемные библиотеки.
- **Windows:** установите [Microsoft Visual C++ Redistributable](https://learn.microsoft.com/en-us/cpp/windows/latest-supported-vc-redist) для вашей архитектуры (`x64` или `ARM64`).

</div>
</details>
</section>

## Подробности для Windows {#windows}

Установщик PowerShell работает в Windows PowerShell 5.1 и PowerShell 7:

```powershell
irm https://rapira.rs/install.ps1 | iex
```

Установщик определяет вашу архитектуру (`x86_64` или `arm64`), скачивает последний стабильный релиз и проверяет контрольную сумму SHA-256. Он распаковывает комплект в `%LOCALAPPDATA%\Programs\Rapira`, настраивает `extension_dir` в `php.ini` и добавляет этот каталог в пользовательский `PATH`. Установка завершается с ошибкой, если целевой каталог уже существует.

После установки запускайте Rapira из любого каталога:

```powershell
rapira serve C:\app\rapira.toml
```

Чтобы выбрать конкретную версию PHP (`8.4`, `8.5` или `8.6`) или другой каталог установки, скачайте `install.ps1` и передайте `-PhpVersion` или `-InstallDirectory`. Если вы распаковываете архив `.zip` для Windows со [страницы загрузки](/ru/download/) вручную, держите `rapira.exe`, `php8ts.dll`, DLL рантайма, `ext\` и `php.ini` в одном каталоге. Запускайте `.\rapira.exe` из этого каталога либо задайте в `php.ini` абсолютный путь для `extension_dir`.

## Проверка контрольных сумм {#verifying-checksums}

Перед установкой проверьте скачанный файл по файлу контрольных сумм релиза:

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

Репозиторий `ghcr.io/rapira-rs/rapira` публикует мультиархитектурные образы (`linux/amd64` и `linux/arm64`) для PHP 8.4, 8.5 и 8.6. Доступные варианты: Debian Trixie (`trixie`, по умолчанию), Alpine (`alpine`, `musl`) и Distroless Debian 13 (`distroless`, `nonroot`). Стандартные образы `trixie` и `alpine` строятся на [официальных образах PHP](https://hub.docker.com/_/php): `php:8.4-zts-trixie`, `php:8.5-zts-trixie` и `php:8.6-cli-trixie` для Debian, а также `php:8.4-zts-alpine`, `php:8.5-zts-alpine` и `php:8.6-cli-alpine` для Alpine. Официальные образы PHP 8.6 CLI включают ZTS и библиотеку embed. Добавляйте своё приложение поверх образа:

> [!NOTE]
> **Обновляетесь с v0.9?** Теперь это полный образ Debian Trixie с ZTS PHP вместо заготовки `scratch` для `COPY --from`. См. [Ломающие изменения и руководство по обновлению](/ru/docs/releases/#v0-10-0-breaking-changes).

```dockerfile
FROM ghcr.io/rapira-rs/rapira:php8.6
COPY . /app
```

Контейнер запускает `rapira serve /app/rapira.toml`. Запускайте контейнеры с `docker run --init`, чтобы процесс init убирал завершившиеся дочерние процессы. Поместите `rapira.toml` в `/app`:

```toml
[http]
listen = ":8000"

[http.pool]
entrypoint = "/app/public/index.php"
mode = "classic"
```

Каждый образ содержит `/usr/local/bin/rapira`, `/usr/local/lib/libphp.so`, встроенные расширения и `/usr/local/etc/php/conf.d`. Константа `PHP_VERSION` хранит точную патч-версию PHP, а стандартные образы `trixie` и `alpine` также задают переменную окружения `PHP_VERSION`. В PHP 8.4 OPcache поставляется как `opcache.so` с включающим INI-файлом. PHP 8.5 и 8.6 встраивают OPcache в `libphp.so`.

Все образы (`trixie`, `alpine` и Distroless) поддерживают `rapira php` для скриптов, `bin/console` и `artisan`. Стандартные образы `trixie` и `alpine` сохраняют `/usr/local/bin/php` для Composer, но не включают сам Composer. См. [Запуск PHP CLI команд](/ru/docs/cli/#php-cli).

Все образы включают `bcmath`, `intl`, `mbstring`, `pdo_pgsql`, `pgsql` и `sodium`. Образы PHP 8.6 собирают `mbstring` с `--disable-mbregex` (без Oniguruma). Образы PHP 8.4 и PHP 8.5 также включают `igbinary`. Rapira не поставляет расширение `redis`.

Стандартные образы `trixie` и `alpine` сохраняют официальные вспомогательные скрипты PHP: `docker-php-ext-install`, `docker-php-ext-enable`, `docker-php-ext-configure`, `docker-php-source` и `docker-php-entrypoint`. Устанавливайте только совместимые с ZTS расширения:

```dockerfile
FROM ghcr.io/rapira-rs/rapira:php8.6
RUN docker-php-ext-install pdo_mysql
COPY . /app
```

В образах PHP 8.6 отсутствуют `pecl` и `pear`, как и в официальных образах PHP 8.6. Используйте [PIE](https://github.com/php/pie) на PHP 8.6 или `pecl` на PHP 8.4 и 8.5 для сторонних расширений (например, `mongodb` и `amqp`). См. [Стандартный образ Docker](/ru/docs/php-extensions/#standard-docker).

Образы Docker с glibc (`trixie` и `distroless`) для `amd64` и `arm64` используют нативные профили PGO для Linux в Rapira v0.12.0 и новее, а также в ночных сборках. Образы Alpine (`musl`) не используют PGO. Ночные образы с glibc переключаются на компиляцию без PGO, если новый тулчейн Rust выходит до появления подходящего профиля. Docker монтирует профиль только во время компиляции, поэтому файлы профиля не попадают в слои образа.

Все публикуемые теги являются мультиархитектурными индексами образов OCI (`linux/amd64` и `linux/arm64`). Вариант по умолчанию - `trixie`, а версия PHP по умолчанию для сокращённых тегов - `8.6`:

| Тег | Назначение |
| --- | --- |
| `X.Y.Z-php<minor>-trixie`, `X.Y.Z-php<minor>-alpine`, `X.Y.Z-php<minor>-distroless` | Один релиз для конкретной минорной версии PHP (`8.4`, `8.5`, `8.6`) и варианта. Для самого нового релиза обновление базового образа сдвигает эти теги на пересобранный образ. |
| `X.Y-php<minor>-trixie`, `X.Y-php<minor>-alpine`, `X.Y-php<minor>-distroless` | Самый новый стабильный релиз для этой версии `X.Y`, минорной версии PHP и варианта. |
| `php<minor>-trixie`, `php<minor>-alpine`, `php<minor>-distroless` | Самый новый стабильный релиз для этой минорной версии PHP и варианта. |
| `X.Y.Z-php<minor>`, `X.Y-php<minor>`, `php<minor>` | Псевдонимы варианта по умолчанию (`trixie`) для каждой минорной версии PHP. |
| `X.Y.Z`, `X.Y`, `latest` | Сокращённые теги для PHP по умолчанию (`8.6`) и варианта по умолчанию (`trixie`) в v0.12.0 и новее. |
| `X.Y.Z-trixie`, `X.Y.Z-alpine`, `X.Y.Z-distroless`, `X.Y-trixie`, `X.Y-alpine`, `X.Y-distroless`, `trixie`, `alpine`, `distroless` | Сокращённые теги вариантов для PHP по умолчанию (`8.6`) в v0.12.0 и новее. |
| `nightly-php<minor>-trixie`, `nightly-php<minor>-alpine`, `nightly-php<minor>-distroless`, `nightly-php<minor>` | Самая новая ночная сборка для каждой минорной версии PHP и варианта (`nightly-php<minor>` - псевдоним `trixie`). |
| `nightly`, `nightly-trixie`, `nightly-alpine`, `nightly-distroless` | Самая новая ночная сборка для минорной версии PHP по умолчанию (`8.6`); `nightly` - псевдоним `trixie`. |

В Rapira v0.12.0 и новее CI загружает образы для отдельных архитектур по дайджесту и не публикует теги `-amd64` или `-arm64`. В продакшене закрепляйте тег с явной минорной версией PHP (например, `0.12-php8.6-alpine` или `php8.6-distroless`). Это предотвращает изменение ABI PHP при будущем обновлении версии PHP по умолчанию.

### Базовые образы и автоматические обновления {#base-images}

Образы Debian Trixie используют [официальные образы PHP](https://hub.docker.com/_/php) (`php:8.4-zts-trixie`, `php:8.5-zts-trixie` и `php:8.6-cli-trixie`). Образы Alpine используют `php:8.4-zts-alpine`, `php:8.5-zts-alpine` и `php:8.6-cli-alpine`. Образы Distroless используют `gcr.io/distroless/cc-debian13:nonroot`. Рабочий процесс GitHub Actions отслеживает их дайджесты. Когда базовый образ обновляется, CI пересобирает самый новый релиз Rapira на этом дайджесте и сдвигает его теги. Образы получают патчи PHP и исправления базовой ОС без нового релиза Rapira.

### Образы Alpine {#alpine}

Теги `-alpine` используют Alpine Linux (`musl`) на базе официальных образов PHP для Alpine. Каждый образ включает `/usr/local/bin/rapira`, `/usr/local/bin/php`, те же встроенные расширения PHP, вспомогательные скрипты `docker-php-ext-*` и `apk` вместо `apt-get`. Образы Alpine меньше образов Debian Trixie и не используют PGO.

```dockerfile
FROM ghcr.io/rapira-rs/rapira:php8.6-alpine
COPY . /app
```

### Образы Distroless {#distroless}

Теги `-distroless` используют `gcr.io/distroless/cc-debian13:nonroot` на финальном этапе. Каждый образ содержит `/usr/local/bin/rapira`, `/usr/local/lib/libphp.so`, тот же набор встроенных расширений PHP, что и стандартный образ, `/usr/local/etc/php/conf.d`, сертификаты CA (`/etc/ssl/certs/ca-certificates.crt`) и данные часовых поясов. Контейнер запускается от имени UID `65532` (`nonroot`) с `WORKDIR /app` и выполняет `rapira serve /app/rapira.toml`.

В образах Distroless отсутствуют `/bin/sh`, `apt`, `php` CLI и `docker-php-ext-install`. Соберите зависимости, пакеты Composer и кеши фреймворка на этапе сборки на базе Debian `trixie` (например, `php8.6` или `php8.6-trixie`, не `-alpine`). Затем скопируйте приложение в образ Distroless:

```dockerfile
FROM ghcr.io/rapira-rs/rapira:php8.6 AS builder
WORKDIR /app
COPY . /app
# Выполните здесь Composer и прогрев кеша фреймворка.

FROM ghcr.io/rapira-rs/rapira:php8.6-distroless
COPY --from=builder /app /app
```

Чтобы добавить расширения PHP (например, `mongodb` или `amqp`) в контейнер Distroless, скомпилируйте их на этапе сборки на базе Debian `trixie`. Скопируйте файлы `.so`, `.ini` и все дополнительные разделяемые библиотеки рантайма в образ Distroless. См. [Образ Docker Distroless](/ru/docs/php-extensions/#distroless-docker) и [Запуск команд PHP CLI](/ru/docs/cli/#php-cli).

Запускайте контейнер с корневой файловой системой только для чтения и монтированием `/tmp` для записи:

```bash
docker run --init --read-only --tmpfs /tmp:rw,mode=1777 -p 8000:8000 my-app
```

Смонтируйте пути для записи рабочих файлов вроде логов, сессий или кешей либо отправляйте их в `stderr` и внешнее хранилище. При запуске без `--read-only` назначьте UID `65532` владельцем доступных для записи каталогов через `COPY --from=builder --chown=65532:65532`.

Режим Dispatcher по умолчанию сохраняет временные файлы multipart-загрузок в `/tmp`, поэтому `/tmp` должен оставаться доступным для записи, если `http.uploads.dir` не указывает в другое место. Поскольку в Distroless отсутствует `/bin/sh`, вызовы PHP `exec()`, `shell_exec()`, `system()`, `passthru()`, `popen()` и строковая форма `proc_open()` завершаются с ошибкой `ENOENT`. Используйте массив в `proc_open()` для прямого запуска исполняемого файла.

На PHP 8.5 и PHP 8.6 вы можете запустить `rapira pack` на этапе сборки, а затем скопировать в образ Distroless только упакованный бинарник без каталога `/app`. См. [Упаковка приложения](/ru/docs/packing/).

### Проверка происхождения образа {#verify-image-provenance}

В Rapira v0.12.0 и новее CI прикрепляет подписанную аттестацию происхождения сборки SLSA v1.0 к каждому индексу OCI в GHCR. Ночные сборки также содержат эту аттестацию. Проверьте образ перед развёртыванием с помощью [GitHub CLI](https://cli.github.com/):

```bash
gh attestation verify oci://ghcr.io/rapira-rs/rapira:latest -R rapira-rs/rapira
```

Замените `latest` на тег релиза Rapira v0.12.0 или новее (например, `0.12.0`, `php8.6-distroless` или `php8.6-alpine`) либо на тег `nightly` (`nightly-alpine`).

<section class="faq-section">
<details class="faq-item">
<summary>На что указывает ночной тег?</summary>
<div class="faq-answer">

Каждый успешный запуск CI в ветке `main` публикует неизменяемые теги `X.Y.Z-nightly.<short-sha>-php<minor>-trixie`, `X.Y.Z-nightly.<short-sha>-php<minor>-alpine`, `X.Y.Z-nightly.<short-sha>-php<minor>-distroless` и `X.Y.Z-nightly.<short-sha>-php<minor>`, где `<short-sha>` - первые семь символов SHA коммита. Плавающие псевдонимы (например, `nightly`, `nightly-alpine`, `nightly-distroless` и `nightly-php8.6`) указывают на эту сборку. Реестр хранит десять самых новых ночных сборок.

</div>
</details>
</section>

## Встроенный рантайм PHP {#the-bundled-php-runtime}

Релизные пакеты и архивы собирают PHP с `--disable-all` и следующим набором расширений:

- **Основа рантайма:** `session`, `filter`, `mbstring` (без `mbregex` на Linux и macOS), `iconv`, `ctype`, `tokenizer`, `fileinfo`, `phar` и `posix` (Linux и macOS).
- **OPcache и PCRE:** на Linux и macOS включён JIT. На PHP 8.4 OPcache поставляется отдельным файлом `opcache.so` (или `php_opcache.dll` на Windows). См. [php.ini](#php-ini).
- **Сеть и сжатие:** `openssl`, `curl`, `zlib`, `sockets`, `ftp`.
- **XML:** `libxml`, `dom`, `xml`, `simplexml`, `xmlreader`, `xmlwriter`.
- **Базы данных:** `PDO`, `pdo_sqlite`, `pdo_pgsql`, `sqlite3`, `pgsql`.
- **Математика и интернационализация:** `bcmath`, `intl`.
- **Сериализация:** `igbinary` на PHP 8.4 и PHP 8.5. Rapira не включает `redis`.
- **Криптография:** `sodium`.
- **Разделяемая память и IPC (Linux и macOS):** `shmop`, `sysvmsg`, `sysvsem`, `sysvshm`.
- **Даты, метаданные и переводы:** `calendar`, `exif`, `gettext`.
- **Интерфейс внешних функций:** `ffi`.
- **Базовые компоненты PHP:** `Core`, `standard`, `SPL`, `date`, `json`, `hash`, `random`, `Reflection`.

Релизы для Linux и macOS, а также образы Docker для PHP 8.6 собирают `mbstring` с флагом `--disable-mbregex`. В них отсутствуют Oniguruma и функции `mb_ereg*()` и `mb_split()`. Используйте вместо них функции PCRE с модификатором `/u`; модификатор `/u` требует корректный UTF-8, поэтому сначала преобразуйте строки в других кодировках в UTF-8.

Чтобы добавить расширения вне этого набора, такие как `pdo_mysql`, `mongodb` или `amqp`, установите или загрузите ZTS-расширения без пересборки Rapira. См. [Расширения PHP](/ru/docs/php-extensions/). Собирайте из исходников только в том случае, если хотите статически слинковать дополнительные расширения с `libphp`. См. [Сборка из исходников](/ru/docs/intro/build-from-source/).

Проверяйте точную патч-версию PHP в `PHP_VERSION.txt`, через `PHP_VERSION` или `phpinfo()`, либо через метку `php_version` метрики `rapira_build_info` при включении `[observability.metrics]`. `rapira --version` выводит только версию Rapira.

<section class="faq-section">
<details class="faq-item">
<summary>Почему <code>PHP_SAPI</code> возвращает <code>fastcgi</code> на PHP 8.4?</summary>
<div class="faq-answer">

PHP 8.4 ограничивает запуск OPcache фиксированным списком имён SAPI, поэтому Rapira регистрируется как `fastcgi` на PHP 8.4. В PHP 8.5 и PHP 8.6 это ограничение снято, поэтому `PHP_SAPI` и `php_sapi_name()` возвращают `rapira`. `phpinfo()` сообщает *Server API* как `Rapira` во всех версиях. Если ваш код проверяет `PHP_SAPI`, принимайте оба значения.

</div>
</details>
</section>

## php.ini {#php-ini}

Пакеты и архивы для Linux и macOS не включают `php.ini`; PHP использует встроенные значения по умолчанию, кроме `display_errors=0` и `log_errors=1` (см. [Логирование](/ru/docs/logging/)). Архивы для Windows включают `php.ini`, который подключает встроенные расширения DLL. Настройка в `php.ini` переопределяет значения по умолчанию в Rapira. Укажите в `PHPRC` путь к файлу или каталогу:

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

Задайте `PHP_INI_SCAN_DIR`, чтобы загружать дополнительные файлы `.ini` из каталога. См. [Автономные статические и динамические бинарники](/ru/docs/php-extensions/#standalone) о загрузке внешних ZTS-расширений `.so` через `php.ini`.

На Linux и macOS с PHP 8.4 OPcache поставляется отдельным файлом `opcache.so`, который PHP не загружает автоматически. Добавьте его абсолютный путь в `php.ini`:

```ini
; пакет deb или RPM
zend_extension=/usr/lib/rapira/opcache.so
; архив в /opt/rapira
;zend_extension=/opt/rapira/lib/rapira/opcache.so
```

PHP 8.5 и PHP 8.6 включают OPcache в `libphp`, поэтому опустите эту строку.

Упакованный исполняемый файл игнорирует файлы `php.ini` на хосте и `PHP_INI_SCAN_DIR`, если не задано непустое значение `PHPRC`. Передайте `--php-ini` команде `rapira pack`, чтобы встроить `php.ini` приложения. См. [Упаковка приложения](/ru/docs/packing/#php-ini-opcache).

<section class="faq-section">
<details class="faq-item">
<summary>Где PHP ищет <code>php.ini</code> по умолчанию?</summary>
<div class="faq-answer">

Сначала PHP проверяет `PHPRC`, затем скомпилированный путь по умолчанию. В [статических бинарниках для Linux](#static-linux) это `/etc/rapira/php` и `/etc/rapira/php/conf.d`. В Windows PHP проверяет каталог, в котором лежит `rapira.exe`. В динамических сборках для Linux и macOS путь этапа сборки обычно отсутствует на целевом хосте. Rapira не читает `php.ini` из текущего рабочего каталога.

</div>
</details>
<details class="faq-item">
<summary>Почему файл называется <code>php.ini</code>, а не <code>php-rapira.ini</code>?</summary>
<div class="faq-answer">

PHP сначала проверяет `php-<sapi-name>.ini`, а затем `php.ini`. Поскольку имя SAPI равно `fastcgi` на PHP 8.4 и `rapira` на PHP 8.5 и PHP 8.6, обычный `php.ini` работает во всех версиях PHP.

</div>
</details>
</section>

## Поддержка платформ и обновления

Используйте Linux для развёртываний в продакшене. Используйте сборки для macOS и Windows для локальной разработки.

- **Пакеты Linux:** репозитории `apt` и `yum` пока отсутствуют. Для обновления на месте скачайте и установите новый файл `.deb` или `.rpm`.
- **Homebrew:** обновляйте на месте командами `brew update` и `brew upgrade rapira` (или `rapira-php85`).
- **Архивы:** распакуйте новую версию рядом со старым каталогом и переключите символическую ссылку. Сохраните предыдущий каталог для отката.
- **Ночные сборки:** успешные запуски CI в `main` загружают оптимизированные с помощью PGO архивы для Linux и контрольные суммы в предрелиз `nightly` (без `.deb`, `.rpm` и статических архивов Linux). Ночные сборки переключаются на компиляцию без PGO, если новый тулчейн Rust выходит раньше, чем CI публикует подходящий профиль. Ссылки на ночные архивы доступны на [странице загрузки](/ru/download/), а ночные теги контейнеров - в разделе [Docker](#docker).
- **macOS:** поддерживает **Apple Silicon** (`aarch64`) на **macOS 26 или новее**. Сборки для Intel нет. Бинарник подписан ad hoc подписью без нотаризации, поэтому macOS может запросить подтверждение при первом запуске.
- **Windows:** поддерживает `x86_64` на Windows 10, Windows 11 и Windows Server, а также `arm64` на Windows 11. Требуется [Microsoft Visual C++ Redistributable](https://learn.microsoft.com/en-us/cpp/windows/latest-supported-vc-redist).
