---
title: Командная строка
description: "Команды rapira serve, rapira pack и rapira php, --extract-dir, относительные пути, сигналы остановки и коды завершения."
---

Исполняемый файл `rapira` предоставляет три подкоманды:

```sh
rapira serve <CONFIG>
rapira pack <APP_DIR> -o <PATH>
rapira php [-c PATH] [-n] [-d KEY[=VAL]] <SCRIPT> [ARGS]...
```

`rapira serve` загружает `CONFIG`, подготавливает плагины, запускает PHP и обслуживает запросы на переднем плане. `CONFIG` - обязательный путь к файлу конфигурации (подойдёт любое имя файла; в этой документации используется `rapira.toml`).

`rapira pack` встраивает каталог PHP-приложения и его `rapira.toml` в автономный исполняемый файл. Запуск упакованного бинарника без аргументов обслуживает бандл из VFS `/app` в памяти. Передайте `--extract-dir <DIR>` или задайте `RAPIRA_EXTRACT_DIR`, чтобы распаковать бандл и запускать с диска. См. [Упаковка приложения](/ru/docs/packing/).

`rapira php` запускает PHP-скрипт в режиме CLI (`PHP_SAPI === "cli"`). Подкоманда доступна в Rapira v0.12.0 и новее. См. [Запуск команд PHP CLI](/ru/docs/cli/#php-cli).

Запустите неупакованный бинарник `rapira` без аргументов, чтобы вывести справку по использованию. Выполните `rapira serve --help`, `rapira pack --help` или `rapira php --help` для справки по подкомандам и `rapira --version` для просмотра установленной версии.

`rapira serve` не принимает флагов конфигурации; задавайте режимы, число воркеров и адреса прослушивания в `rapira.toml`. `RUST_LOG` и `NO_COLOR` переопределяют логирование в stderr, `PHPRC` и `PHP_INI_SCAN_DIR` управляют поиском `php.ini`, а переменные `OTEL_*` настраивают [OpenTelemetry](/ru/docs/opentelemetry/#configuration). См. [Конфигурация](/ru/docs/configuration/).

## Запуск команд PHP CLI {#php-cli}

Для обслуживания HTTP и gRPC через Rapira бинарник `php` на хосте не требуется. Rapira встраивает `libphp` в статические бинарники либо поставляет его в составе пакетов, архивов и Docker-образов.

Подкоманда `rapira php`, доступная в Rapira v0.12.0 и новее, запускает Symfony `bin/console`, Laravel `artisan` и PHP-скрипты напрямую через `libphp`. Она задаёт `PHP_SAPI` равным `"cli"`, передаёт `$argv` и `$argc`, не изменяет рабочий каталог и пропускает строки shebang `#!`. По умолчанию она задаёт `max_execution_time=0` и `opcache.enable_cli=1`, а также записывает ошибки и небуферизованный вывод в `stderr` и `stdout`.

Передавайте опции `-c`, `-n` и `-d` перед `<SCRIPT>`. Аргументы после `<SCRIPT>` передаются в PHP в `$argv` без изменений.

```sh
rapira php bin/console cache:warmup
rapira php artisan migrate --force
rapira php -n -d memory_limit=512M script.php --flag
```

Подкоманда `rapira php` поддерживает следующие опции:

- `-c <PATH>`: путь к файлу или каталогу `php.ini`.
- `-n`: игнорировать файлы `php.ini` и дополнительные каталоги сканирования `.ini`.
- `-d <KEY[=VAL]>`: задать INI-директиву (`key=val` или `key` для значения `1`).

`rapira php` выполняет только классические PHP-скрипты и не регистрирует классы серверных плагинов, такие как `Rapira\Http\*` и `Rapira\Grpc\*`. Классы серверных плагинов доступны только в `rapira serve`. Логирование в stderr по умолчанию использует уровень `warn` и учитывает `RUST_LOG`. Трассировка OpenTelemetry в CLI-запусках отключена, поэтому Rapira игнорирует переменные `OTEL_*` на хосте, а вызовы `\Rapira\OpenTelemetry\export_span()` ничего не делают. После запуска скрипта отправка `SIGINT`, `SIGTERM`, `SIGQUIT` или `SIGHUP` на Linux и macOS немедленно завершает `rapira php` с кодом `128 + signal`. На Windows нажатие `Ctrl-C` или `Ctrl-Break` немедленно останавливает `rapira php` с кодом `130`.

Инструменты, запускающие отдельный бинарник `php` из `PATH`, такие как Composer, используют `/usr/local/bin/php` в стандартных образах Docker или бинарник `php` на хосте. Стандартный образ не включает Composer, `unzip` и PHP-расширение `zip`. Установите `unzip`, когда добавляете `COPY --from=composer:2 /usr/bin/composer /usr/local/bin/composer`, так как класс PHP `ZipArchive` (расширение `zip`) не сохраняет символические ссылки и права на выполнение. В сборках Distroless запускайте Composer на этапе сборки. Запускайте миграции и консольные задачи с помощью `rapira php` в образе времени выполнения.

Образы `trixie` и `alpine` включают `/usr/local/bin/php` с той же версией PHP и встроенными расширениями. В сборках Distroless выполняйте команды сборки (`composer install`, `cache:warmup`, `config:cache`) на этапе сборки Debian `trixie`.

## Относительные пути

Относительные пути в `rapira.toml` используют каталог файла конфигурации в качестве базового, а не текущий рабочий каталог. Полный список ключей см. в разделе [Относительные пути](/ru/docs/configuration/#relative-paths).

## Пример

Этот `rapira.toml` обслуживает HTTP в режиме Dispatcher (по умолчанию):

```toml
[http]
listen = "127.0.0.1:8000"

[http.pool]
entrypoint = "app/dispatcher.php"
```

Задайте `mode = "worker"` или `mode = "classic"` в `[http.pool]`, чтобы выбрать другой режим. См. [Режимы выполнения](/ru/docs/execution-modes/).

Запустите сервер:

```sh
rapira serve rapira.toml
```

Отправьте запрос:

{{< code-group >}}
{{< code-tab label="Linux / macOS" >}}
```bash
curl http://127.0.0.1:8000/
```
{{< /code-tab >}}
{{< code-tab label="Windows" >}}
```powershell
curl.exe http://127.0.0.1:8000/
```
{{< /code-tab >}}
{{< /code-group >}}

Входные скрипты для Classic и Worker приведены в разделе [Быстрый старт](/ru/docs/intro/quickstart/), а для Dispatcher - в разделе [Режим Dispatcher](/ru/docs/dispatcher/) (или `dispatcher-sync.php` в [`examples/`](https://github.com/rapira-rs/rapira/tree/main/examples)).

## Остановка сервера

На Linux и macOS первый сигнал `SIGTERM`, `SIGINT` или `SIGQUIT` начинает контролируемую остановку. На Windows ту же остановку запускают `Ctrl-C` и `Ctrl-Break`. Rapira закрывает слушатели, завершает открытые соединения и останавливает PHP в пределах `[server].stop_timeout_secs`.

Повторный `SIGTERM` или `SIGINT` (или повторный `Ctrl-C` / `Ctrl-Break` на Windows) во время завершения соединений вызывает немедленный выход с кодом `130`. См. [Сигналы](/ru/docs/process-model/#signals).

## Коды завершения {#exit-codes}

| Код | Значение |
| --- | --- |
| `0` | Корректная остановка или выход скрипта `rapira php` с кодом `0`. `--help`, `--version` и неупакованный `rapira` без аргументов также завершаются с кодом `0`. |
| `1` | Ошибка запуска или работы, записанная в stderr. Примеры: нечитаемый `rapira.toml` или PHP-скрипт, неверная конфигурация, ошибка привязки адреса, ошибка настройки PHP или `SIGRTMAX`, сбой слушателя, некорректный `--extract-dir` или VFS на PHP 8.4 без `--extract-dir`. |
| `2` | Неверные аргументы командной строки, например неизвестная опция или отсутствующий `CONFIG` либо `SCRIPT`. |
| `70` | Резидентный воркер достиг `max_boot_failures` до того, как пул обслужил единицу работы. |
| `101` | Паника потока PHP-воркера. |
| `124` | Все воркеры одного пула оставались заблокированными дольше 5-секундного льготного периода watchdog после `request_terminate_timeout_secs`. |
| `130` | Второй `SIGTERM` или `SIGINT` (либо `Ctrl-C` / `Ctrl-Break` на Windows) принудительно завершил остановку, либо `Ctrl-C` / `Ctrl-Break` остановил `rapira php` на Windows. |
| `255` | В `rapira php`: неперехваченное исключение PHP, фатальная ошибка, синтаксическая ошибка или прерванная запись в закрытый канал вывода. |

Команда `rapira php` возвращает младший байт кода выхода PHP (от `0` до `255`). На Linux и macOS сигналы `SIGINT`, `SIGTERM`, `SIGQUIT` и `SIGHUP` завершают выполнение с кодом `128 + signal`. На Windows `Ctrl-C` и `Ctrl-Break` завершают выполнение с кодом `130`.
