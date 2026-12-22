---
title: Запуск в продакшене
description: Настройка юнита systemd в Linux и службы Windows в продакшене, структура конфигурации, обратный прокси, перезагрузки без простоя, логи в JSON, проверки состояния, метрики и перезапуск воркеров.
---

Это руководство описывает развёртывание на Linux в продакшене с помощью systemd, обратного прокси, логов JSON, проб состояния и перезапуска воркеров. Сначала установите Rapira, как описано в разделе [Установка](/ru/docs/intro/installation/).

Для контейнеров используйте `ghcr.io/rapira-rs/rapira` (теги `trixie`, `alpine` или `distroless` без прав root, например `php8.6-distroless` и `distroless`) с `--read-only --tmpfs /tmp:rw,mode=1777`. Всегда передавайте `--init`, чтобы процесс init убирал завершившиеся дочерние процессы. Используйте политику перезапуска среды контейнеризации вместо systemd. См. [Docker](/ru/docs/intro/installation/#docker), [Образы Alpine](/ru/docs/intro/installation/#alpine) и [Образы Distroless](/ru/docs/intro/installation/#distroless).

## Юнит systemd

Rapira заменяет php-fpm. Systemd отслеживает один процесс `rapira` напрямую без отдельного менеджера процессов.

Пакеты `.deb` и `.rpm` устанавливают `/usr/bin/rapira` и встроенный рантайм PHP без юнита службы или `php.ini`. См. [Установка](/ru/docs/intro/installation/).

Создайте `/etc/systemd/system/rapira.service`:

```ini
[Unit]
Description=Rapira PHP application server
After=network.target

[Service]
Type=exec
WorkingDirectory=/srv/app
ExecStart=/usr/bin/rapira serve /etc/rapira/rapira.toml
ExecReload=/bin/kill -USR2 $MAINPID
KillMode=mixed
Restart=on-failure
RuntimeDirectory=rapira
Environment=PHPRC=/etc/rapira

[Install]
WantedBy=multi-user.target
```

Перезагрузите конфигурацию systemd и запустите службу:

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now rapira
```

Ключевые параметры юнита:

- `Type=exec`: Rapira работает на переднем плане, поэтому `$MAINPID` - это процесс сервера.
- `ExecReload`: `systemctl reload rapira` отправляет `SIGUSR2` для перезагрузки без простоя.
- `KillMode=mixed`: отправляет `SIGTERM` только в Rapira, чтобы дочерние процессы `proc_open()` продолжали работать при завершении соединений, затем отправляет `SIGKILL` после выхода Rapira или истечения `TimeoutStopSec`.
- `Restart=on-failure`: перезапускает после падений, не перезапуская при обычной остановке.
- `RuntimeDirectory=rapira`: создаёт `/run/rapira` при запуске и удаляет при остановке (используется ниже для pid-файла и Unix-сокета).
- `Environment=PHPRC`: указывает PHP на `/etc/rapira/php.ini`.

Задайте `MemoryMax=` и `CPUQuota=` в юните (или лимиты контейнера), чтобы ограничить ресурсы сервера.

Все слушатели, клиентские сокеты и потоки ZTS PHP-воркеров используют общую таблицу файловых дескрипторов процесса. При запуске Rapira повышает мягкий лимит `RLIMIT_NOFILE` в сторону жёсткого лимита, вплоть до `524288`. Для более высокой конкурентности повысьте жёсткий лимит параметром `LimitNOFILE=` в systemd или флагом `--ulimit nofile=` в контейнерах.

> [!TIP]
> **Запуск от непривилегированного пользователя**
>
> Задайте `User=` и `Group=` в `[Service]`. Systemd передаст этому пользователю владение `/run/rapira/` (`RuntimeDirectory`), чтобы он мог создавать pid-файлы и Unix-сокеты без прав записи в `/run`.

Для запуска нескольких приложений на одном хосте используйте шаблонный юнит вроде `rapira@.service` с параметром `RuntimeDirectory=rapira-%i`. Задайте для каждого экземпляра собственный файл конфигурации, адрес прослушивания и пути `/run/rapira-<instance>/` для сокетов и pid-файлов.

## Служба Windows {#windows-service}

На Windows Rapira работает на переднем плане и останавливается по событиям управления консолью `Ctrl-C` и `Ctrl-Break`. Используйте обёртку служб Windows, например [WinSW](https://github.com/winsw/winsw), чтобы запускать `rapira.exe serve` как службу Windows.

Передайте абсолютный путь к `rapira.toml` в команде запуска службы. Настройте обёртку на отправку события управления консолью при остановке. Задайте таймаут остановки службы больше `[server].stop_timeout_secs`, чтобы Rapira успела завершить соединения и остановить PHP.

На Windows перезапускайте службу для развёртывания нового кода или конфигурации, так как сигналы перезагрузки отсутствуют. Слушатели на Windows принимают только TCP-адреса (`host:port` или `:port`).

## Пути конфигурации

Такая схема размещает `rapira.toml` и `php.ini` в `/etc/rapira/` и задаёт `PHPRC=/etc/rapira`. Неупакованный бинарник `rapira` не имеет вшитого пути конфигурации; передайте любой файл в `rapira serve` и задайте `PHPRC`, чтобы PHP нашёл `php.ini`. О встраивании конфигурации и кода в один исполняемый файл см. [Упаковка приложения](/ru/docs/packing/).

Rapira работает и без `php.ini` и по умолчанию логирует ошибки PHP вместо их вывода в ответах. Создайте `/etc/rapira/php.ini`, чтобы настроить OPcache, `memory_limit` или часовые пояса. На PHP 8.4 загружайте `opcache.so` через `zend_extension` (PHP 8.5 и PHP 8.6 включают OPcache в `libphp`; см. [php.ini](/ru/docs/intro/installation/#php-ini)).

Относительные пути (`entrypoint`, `server.pidfile`, относительные сокеты `unix:`) разрешаются относительно каталога, содержащего `rapira.toml`. Когда `rapira.toml` лежит в `/etc/rapira/` вне каталога приложения, используйте абсолютный путь `entrypoint`.

Каждый запрос Classic и каждый экземпляр приложения Worker или Dispatcher начинается в разрешённом каталоге входного скрипта, и файловые операции PHP используют этот локальный для потока каталог. Вызов `proc_open()` без `$cwd` запускает дочерние процессы в `WorkingDirectory=` юнита systemd. Передайте `getcwd()` как `$cwd`, чтобы использовать каталог приложения. См. [Конфигурация](/ru/docs/configuration/).

## Обратный прокси

Rapira принимает только незашифрованный HTTP и не завершает TLS. Поставьте [прокси завершения TLS](https://en.wikipedia.org/wiki/TLS_termination_proxy) (nginx, Caddy, HAProxy или облачный балансировщик нагрузки) перед Rapira по loopback или Unix-сокету:

```toml
[http]
listen = "127.0.0.1:8000"
# listen = "unix:/run/rapira/rapira.sock"
```

Rapira блокирует файл `<socket>.rapira-lock` на время проверки пути сокета и запуска прослушивания. В этом примере путь к файлу блокировки: `/run/rapira/rapira.sock.rapira-lock`. После запуска слушателя Rapira снимает блокировку. Не удаляйте файл между запусками.

Rapira создаёт Unix-сокеты с правами `0666`. Ограничьте доступ через права каталога: задайте `RuntimeDirectoryMode=0750` и укажите в `Group=` группу, содержащую пользователя прокси. При запуске Rapira удаляет существующий путь только в том случае, если это неактивный Unix-сокет, сохраняя обычные файлы, символические ссылки и активные слушатели.

Используйте заголовки прокси с дефисами вроде `X-Forwarded-For`, а не с подчёркиваниями (`X_Forwarded_For`). В режимах Classic и Worker Rapira удаляет заголовки запроса, содержащие символы, отличные от букв ASCII, цифр и дефиса. См. [Имена заголовков и ключи `$_SERVER`](/ru/docs/http/).

Отдавайте статические файлы через [middleware статических файлов](/ru/docs/static-files/), обратный прокси или CDN.

## Деплой без простоя {#zero-downtime-deploys}

Выложите новый код, затем перезагрузите Rapira:

```bash
sudo systemctl reload rapira
```

`SIGUSR2` перезапускает каждый экземпляр приложения на месте без закрытия слушателей и потери запросов. См. [Перезагрузка перезапускает приложения](/ru/docs/process-model/#a-reload-restarts-the-apps).

Без systemd настройте `server.pidfile` в существующем каталоге (при отсутствии каталога запуск завершается сбоем) и отправьте `SIGUSR2` напрямую:

```toml
[server]
pidfile = "/run/rapira/rapira.pid"
stop_timeout_secs = 30
```

```bash
kill -USR2 "$(cat /run/rapira/rapira.pid)"
```

Rapira блокирует pid-файл и очищает устаревшее содержимое перед запуском PHP. Второй сервер не может запуститься с тем же заблокированным файлом. На Windows Rapira открывает pid-файл с общим доступом только на чтение, поэтому другие инструменты могут читать PID, а одновременная запись, удаление и замена блокируются. До завершения запуска PHP файл остаётся пустым. Затем Rapira записывает в него свой PID.

Rapira удаляет свой pid-файл при нормальной остановке и прямых выходах хоста (`70`, `101`, `124`, `130`). На Linux и macOS, если заменить файл, Rapira сохранит новый файл. После `SIGKILL`, внешнего принудительного завершения на Windows, сбоя или отключения питания следующий запуск очистит и повторно использует разблокированный файл.

`stop_timeout_secs` (по умолчанию `30` с) ограничивает общее время остановки (завершение соединений получает `stop_timeout_secs - 5` с или половину при значении меньше `10` с). Задайте `TimeoutStopSec` в systemd выше `stop_timeout_secs`.

Для каталогов релизов на символических ссылках переключите ссылку и сразу выполните перезагрузку. Воркеры разрешают новую цель и обновляют свой рабочий каталог и корень sendfile по умолчанию. Они также сбрасывают OPcache при `opcache.validate_timestamps = 0`, если не заданы `opcache.file_cache` или `opcache.restrict_api`. До выполнения перезагрузки воркер, перезапустившийся по другой причине (например `max_requests`), стартует уже на новом релизе. До завершения перезагрузки пул временно работает на двух версиях.

> [!WARNING]
> **Что не обновляет перезагрузка**
>
> Перезагрузка перезапускает PHP-приложения без перезапуска процесса сервера. Перезапустите Rapira после изменения любого из перечисленного:
>
> - Бинарник `rapira`, встроенный бандл VFS `/app`, `rapira.toml`, `php.ini` или переменные окружения `OTEL_*`. После редактирования строк `Environment=` в юните выполните `sudo systemctl daemon-reload` перед `sudo systemctl restart rapira`.
> - `grpc.descriptor_set` (файл или URL), файл токенов `[grpc.auth]` или скрипты `opcache.preload`.
> - Код PHP, когда `opcache.validate_timestamps = 0` и задан `opcache.restrict_api`.
> - Код PHP, когда `opcache.validate_timestamps = 0` и включён `opcache.file_cache`. Очистите каталог файлового кеша перед перезагрузкой или перезапуском либо разворачивайте каждый релиз в новый каталог.

## Логи

Rapira пишет логи в **stderr**, который systemd собирает в journald. В продакшене используйте формат JSON:

```toml
[log]
level = "info"
format = "json"
```

Каждая строка является одним JSON-объектом (`timestamp` в RFC 3339 UTC, `level`, `target`, `fields`) с экранированными переводами строк:

```bash
journalctl -u rapira -f
```

Читайте журнал сборщиком логов или направляйте stderr Rapira напрямую в сборщик. См. [Логирование](/ru/docs/logging/).

## Проверки состояния и метрики

Включите `[observability]`, чтобы отдавать `/livez`, `/readyz` и `/metrics` Prometheus в отдельном потоке без PHP:

```toml
[observability]
listen = "127.0.0.1:9180"

[observability.metrics]

[observability.probes]
```

Привязывайте `[observability]` к loopback или Unix-сокету, так как там нет аутентификации и TLS. См. [Метрики и проверки состояния](/ru/docs/observability/).

## Трассировка OpenTelemetry

Включите `[otel]` в `rapira.toml`, чтобы экспортировать спаны хоста и PHP по OTLP без сторонних расширений `.so`:

```toml
[otel]
endpoint = "https://otlp-collector.example.com"
protocol = "http/protobuf"
service_name = "orders-api"
```

Передавайте долевое семплирование и сжатие в юните systemd. Загружайте API-ключи провайдеров из файла окружения с правами `0600` (`EnvironmentFile=`), чтобы локальные пользователи не могли прочитать секреты через `systemctl show`:

```ini
EnvironmentFile=/etc/rapira/otel.env
Environment=OTEL_TRACES_SAMPLER=parentbased_traceidratio
Environment=OTEL_TRACES_SAMPLER_ARG=0.1
Environment=OTEL_EXPORTER_OTLP_COMPRESSION=gzip
```

Поместите `OTEL_EXPORTER_OTLP_HEADERS=api-key=...` в файл `/etc/rapira/otel.env` с правами `0600`. После редактирования файла юнита выполните `sudo systemctl daemon-reload` перед `sudo systemctl restart rapira`.

См. [OpenTelemetry](/ru/docs/opentelemetry/) для эндпоинтов провайдеров, передачи контекста трассировки W3C и PHP API экспорта спанов.

## Перезапуск приложений и таймауты запросов

В [режимах Worker и Dispatcher](/ru/docs/execution-modes/) задайте порог перезапуска и лимиты watchdog в `[http.pool]` и `[grpc.pool]`:

```toml
[http.pool]
max_requests = 500
request_terminate_timeout_secs = 30
```

`max_requests` перезапускает каждый экземпляр приложения после случайного числа запросов (до `1.5 × max_requests`), чтобы освобождать утёкшую память PHP без потери запросов. Он не освобождает утечки нативного C или расширений, и режим Classic его игнорирует. `request_terminate_timeout_secs` прерывает зависшие единицы PHP и завершается с кодом `124`, если все воркеры остаются заблокированы после 5-секундного льготного периода.

Задайте `memory_limit` в `php.ini`. Также настройте лимиты памяти контейнера или systemd для процесса Rapira. См. [Модель процессов](/ru/docs/process-model/).
