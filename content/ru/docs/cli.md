---
title: Командная строка
description: "Команды rapira serve и rapira pack, --extract-dir, относительные пути, сигналы остановки и коды завершения."
---

Исполняемый файл `rapira` предоставляет две подкоманды:

```sh
rapira serve <CONFIG>
rapira pack <APP_DIR> -o <PATH>
```

`rapira serve` загружает `CONFIG`, подготавливает плагины, запускает PHP и обслуживает запросы на переднем плане. `CONFIG` - обязательный путь к файлу конфигурации (подойдёт любое имя файла; в этой документации используется `rapira.toml`).

`rapira pack` встраивает каталог PHP-приложения и его `rapira.toml` в автономный исполняемый файл. Запуск упакованного бинарника без аргументов обслуживает бандл из VFS `/app` в памяти. Передайте `--extract-dir <DIR>` или задайте `RAPIRA_EXTRACT_DIR`, чтобы распаковать бандл и запускать с диска. См. [Упаковка приложения](/ru/docs/packing/).

Запустите неупакованный бинарник `rapira` без аргументов, чтобы вывести справку по использованию. Выполните `rapira serve --help` или `rapira pack --help` для справки по подкомандам и `rapira --version` для просмотра установленной версии.

`rapira serve` не принимает флагов конфигурации; задавайте режимы, число воркеров и адреса прослушивания в `rapira.toml`. `RUST_LOG` и `NO_COLOR` переопределяют логирование в stderr, `PHPRC` и `PHP_INI_SCAN_DIR` управляют поиском `php.ini`, а переменные `OTEL_*` настраивают [OpenTelemetry](/ru/docs/opentelemetry/#configuration). См. [Конфигурация](/ru/docs/configuration/).

## Запуск команд PHP CLI {#php-cli}

Для обслуживания HTTP и gRPC через Rapira бинарник `php` на хосте не требуется. Rapira встраивает `libphp` в статические бинарники либо поставляет его в составе пакетов, архивов и Docker-образов.

В настоящее время `rapira` предоставляет только `rapira serve` и `rapira pack` и пока не имеет подкоманды для запуска PHP CLI ([rapira#374](https://github.com/rapira-rs/rapira/issues/374)). Пакеты (`.deb`, `.rpm`), архивы (`.tar.gz`, `.zip`), статические бинарники для Linux и образы Docker `-distroless` не содержат бинарника `php` CLI.

Запускайте Symfony `bin/console`, Laravel `artisan`, Composer, миграции или отдельные PHP-скрипты одним из следующих способов:

- **Стандартные образы Docker:** образы `trixie` и `alpine` из `ghcr.io/rapira-rs/rapira` включают `/usr/local/bin/php` с той же версией PHP и встроенными расширениями, но не содержат Composer. При необходимости скопируйте Composer в образ (`COPY --from=composer:2 /usr/bin/composer /usr/local/bin/composer`). В развёртываниях Distroless выполняйте команды сборки (`composer install`, `cache:warmup`, `config:cache`) на этапе сборки на базе Debian `trixie`. Задачи времени выполнения (например, миграции) запускайте в стандартном контейнере `trixie` или `alpine`, собранном с теми же расширениями и файлами приложения.
- **PHP CLI на хосте:** установите отдельный бинарник `php` CLI на хост-машину. Rapira не читает установленный на хосте `php` и не конфликтует с ним.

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
| `0` | Корректная остановка. `--help`, `--version` и неупакованный `rapira` без аргументов также завершаются с кодом `0`. |
| `1` | Ошибка запуска или работы, записанная в stderr. Примеры: неверная конфигурация, нечитаемый файл, ошибка привязки адреса, ошибка настройки PHP или `SIGRTMAX`, сбой слушателя, некорректный `--extract-dir` или VFS на PHP 8.4 без `--extract-dir`. |
| `2` | Неверные аргументы командной строки, например неизвестная опция или отсутствующий `CONFIG`. |
| `70` | Резидентный воркер достиг `max_boot_failures` до того, как пул обслужил единицу работы. |
| `101` | Паника потока PHP-воркера. |
| `124` | Все воркеры одного пула оставались заблокированными дольше 5-секундного льготного периода watchdog после `request_terminate_timeout_secs`. |
| `130` | Второй `SIGTERM` или `SIGINT` (либо `Ctrl-C` / `Ctrl-Break` на Windows) поступил во время остановки и принудительно завершил процесс. |
