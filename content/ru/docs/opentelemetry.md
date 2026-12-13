---
title: OpenTelemetry
description: "Настройка встроенного экспорта трейсов OpenTelemetry OTLP в Rapira: параметры [otel], переменные окружения OTEL_*, распространение контекста W3C, экспорт спанов из PHP и провайдеры наблюдаемости."
---

Rapira включает встроенную распределённую трассировку OpenTelemetry на базе официального OpenTelemetry Rust SDK (`0.33.1`). Один общий асинхронный `BatchSpanProcessor` экспортирует трейсы по OTLP (`http/protobuf`, `http/json` или `grpc`) для HTTP, gRPC, gRPC-Web, Connect и вызовов PHP `Rapira\OpenTelemetry\export_span()`.

По умолчанию OpenTelemetry отключён и не создаёт накладных расходов во время работы. Использование одного общего экспортёра на стороне хоста исключает затраты памяти PHP-расширений APM в каждом воркере и убирает блокирующий сокетный ввод-вывод из PHP-воркеров.

> [!NOTE]
> Нативная трассировка OpenTelemetry доступна в Rapira `v0.11.0` и новее.

## Включение OpenTelemetry {#enabling}

Добавьте `[otel]` рядом с `[http]` или `[grpc]` в `rapira.toml`:

```toml
[http]
listen = "127.0.0.1:8000"

[http.pool]
entrypoint = "index.php"

[otel]
endpoint = "http://127.0.0.1:4318"
protocol = "http/protobuf"
service_name = "my-php-app"
```

Файл конфигурации только с `[otel]` завершает запуск сбоем; настройте `[http]` или `[grpc]` в том же файле. Схему TOML см. в разделе [Секция `[otel]`](/ru/docs/configuration/#otel).

Rapira включает или отключает OpenTelemetry при запуске по следующим правилам:

- **Явное отключение:** `OTEL_SDK_DISABLED=true` или `OTEL_TRACES_EXPORTER=none` отключают OpenTelemetry даже при наличии `[otel]`. Допустимые значения (без учёта регистра ASCII) - `"true"` или `"false"` для `OTEL_SDK_DISABLED` и `"otlp"` или `"none"` для `OTEL_TRACES_EXPORTER`; любое другое непустое значение (не состоящее из одних пробелов) завершает запуск сбоем.
- **Наличие секции TOML:** добавление `[otel]` (даже пустой таблицы `[otel]`) активирует OpenTelemetry, если только её не отключает переменная явного отключения.
- **Активация через окружение:** без `[otel]` установка `OTEL_TRACES_EXPORTER=otlp`, `OTEL_EXPORTER_OTLP_TRACES_ENDPOINT` или `OTEL_EXPORTER_OTLP_ENDPOINT` в непустое значение (не состоящее из одних пробелов) активирует OpenTelemetry.
- **Отключено по умолчанию:** когда `[otel]` и переменные активации в окружении отсутствуют, OpenTelemetry остаётся отключённым, а входящие заголовки трассировки передаются в PHP без изменений.

## Конфигурация и переменные окружения `OTEL_*` {#configuration}

Таблица `[otel]` принимает только четыре ключа: `endpoint`, `protocol`, `service_name` и `[otel.headers]`. Rapira отклоняет любой неизвестный ключ внутри `[otel]` при запуске. Настраивайте семплирование, батчинг, сжатие, таймауты экспорта, лимиты спанов и атрибуты ресурса через стандартные переменные окружения `OTEL_*`.

Значения в `rapira.toml` взаимодействуют с переменными окружения следующим образом:

- **Эндпоинт (`endpoint`):** `otel.endpoint` переопределяет `OTEL_EXPORTER_OTLP_TRACES_ENDPOINT` и `OTEL_EXPORTER_OTLP_ENDPOINT`.
- **Протокол (`protocol`):** `otel.protocol` переопределяет `OTEL_EXPORTER_OTLP_TRACES_PROTOCOL` и `OTEL_EXPORTER_OTLP_PROTOCOL`. Поддерживаются значения `"http/protobuf"` (по умолчанию), `"http/json"` и `"grpc"`.
- **Имя сервиса (`service_name`):** `otel.service_name` переопределяет `OTEL_SERVICE_NAME` и `service.name` в `OTEL_RESOURCE_ATTRIBUTES`. Когда все три параметра не заданы, SDK устанавливает `service.name` в `unknown_service:<executable>` (обычно `unknown_service:rapira`). Когда `otel.service_name` не задан, а `OTEL_SERVICE_NAME` и `OTEL_RESOURCE_ATTRIBUTES` одновременно задают `service.name`, приоритет в OpenTelemetry Rust SDK `0.33.1` имеет `OTEL_RESOURCE_ATTRIBUTES`.
- **Заголовки (`headers`):** `[otel.headers]` объединяется с `OTEL_EXPORTER_OTLP_TRACES_HEADERS` (или `OTEL_EXPORTER_OTLP_HEADERS`, если `OTEL_EXPORTER_OTLP_TRACES_HEADERS` не задана). Если в обоих местах задано одно и то же имя заголовка, переменная окружения переопределяет `[otel.headers]`.

`otel.endpoint` в `rapira.toml` требует URL со схемой `http://` или `https://` и хостом. Для `http/protobuf` и `http/json` Rapira добавляет `/v1/traces` только когда путь URL пуст или равен `/`; некорневые пути остаются без изменений. Для `grpc` Rapira удаляет завершающий `/`, когда параметры запроса (query) и фрагмент пусты.

Когда `otel.endpoint` не задан, `OTEL_EXPORTER_OTLP_TRACES_ENDPOINT` использует свой полный URL без изменений, а `OTEL_EXPORTER_OTLP_ENDPOINT` добавляет `/v1/traces` для протоколов HTTP. Когда эндпоинт не настроен, SDK по умолчанию использует `http://localhost:4318/v1/traces` для HTTP и `http://localhost:4317` для gRPC.

Экспортёры HTTP используют TLS для эндпоинтов `https://` и обычный TCP для эндпоинтов `http://`, опираясь на системное хранилище сертификатов. Для `grpc` Rapira всегда включает TLS с системным хранилищем сертификатов на эндпоинтах `https://`. На эндпоинтах из переменных окружения без схемы Rapira включает TLS, если только действующая переменная `INSECURE` не равна `"true"`: `OTEL_EXPORTER_OTLP_TRACES_INSECURE` переопределяет `OTEL_EXPORTER_OTLP_INSECURE`, когда задана (даже если она пуста или равна `"false"`). Обычные `http://` эндпоинты gRPC, эндпоинты `unix:` и `unix://` из переменных окружения и адрес по умолчанию `http://localhost:4317` не используют TLS. Rapira не читает `OTEL_EXPORTER_OTLP_CERTIFICATE`, `OTEL_EXPORTER_OTLP_CLIENT_CERTIFICATE` и `OTEL_EXPORTER_OTLP_CLIENT_KEY`; добавляйте частные корневые сертификаты ЦС в хранилище доверенных сертификатов операционной системы.

Специфичные для сигнала переменные `OTEL_EXPORTER_OTLP_TRACES_*` переопределяют общие переменные `OTEL_EXPORTER_OTLP_*`:

| Переменная | По умолчанию | Назначение |
| --- | --- | --- |
| `OTEL_SDK_DISABLED` | `false` | Установите `"true"`, чтобы отключить OpenTelemetry даже при наличии `[otel]`. |
| `OTEL_TRACES_EXPORTER` | не задана | Установите `"otlp"`, чтобы активировать без `[otel]`, или `"none"`, чтобы отключить. |
| `OTEL_EXPORTER_OTLP_ENDPOINT` / `OTEL_EXPORTER_OTLP_TRACES_ENDPOINT` | `http://localhost:4318/v1/traces` (`http/*`), `http://localhost:4317` (`grpc`) | Базовый или специфичный для сигнала URL коллектора, когда `otel.endpoint` не задан. |
| `OTEL_EXPORTER_OTLP_PROTOCOL` / `OTEL_EXPORTER_OTLP_TRACES_PROTOCOL` | `"http/protobuf"` | Транспортный протокол (`"http/protobuf"`, `"http/json"` или `"grpc"`), когда `otel.protocol` не задан. |
| `OTEL_EXPORTER_OTLP_HEADERS` / `OTEL_EXPORTER_OTLP_TRACES_HEADERS` | пусто | Заголовки метаданных `key=value` через запятую (значения в URL-кодировке); переопределяют `[otel.headers]` при совпадении ключей. |
| `OTEL_EXPORTER_OTLP_INSECURE` / `OTEL_EXPORTER_OTLP_TRACES_INSECURE` | `false` | Установите `"true"`, чтобы отключить TLS на эндпоинтах `grpc` из переменных окружения без схемы (`OTEL_EXPORTER_OTLP_TRACES_INSECURE` переопределяет `OTEL_EXPORTER_OTLP_INSECURE`, когда задана). |
| `OTEL_EXPORTER_OTLP_COMPRESSION` / `OTEL_EXPORTER_OTLP_TRACES_COMPRESSION` | не задана | Сжатие полезной нагрузки (`"gzip"`, `"zstd"` или `"none"`). |
| `OTEL_EXPORTER_OTLP_TIMEOUT` / `OTEL_EXPORTER_OTLP_TRACES_TIMEOUT` | `10000` | Таймаут HTTP- или gRPC-запроса экспорта OTLP в миллисекундах. |
| `OTEL_SERVICE_NAME` | не задана | Задаёт `service.name`, когда `otel.service_name` не задан. |
| `OTEL_RESOURCE_ATTRIBUTES` | не задана | Атрибуты ресурса `key=value` через запятую, например `deployment.environment.name=production`. |
| `OTEL_TRACES_SAMPLER` | `"parentbased_always_on"` | Точный регистрозависимый семплер: `always_on`, `always_off`, `traceidratio`, `parentbased_always_on`, `parentbased_always_off` или `parentbased_traceidratio`. |
| `OTEL_TRACES_SAMPLER_ARG` | `1.0` | Вероятность семплирования (от `0.0` до `1.0`) для `traceidratio` и `parentbased_traceidratio`. |
| `OTEL_BSP_SCHEDULE_DELAY` | `5000` | Максимальная задержка в миллисекундах до экспорта батча. |
| `OTEL_BSP_MAX_QUEUE_SIZE` | `2048` | Максимальное число спанов в очереди в памяти до того, как `BatchSpanProcessor` начнёт отбрасывать новые спаны. |
| `OTEL_BSP_MAX_EXPORT_BATCH_SIZE` | `512` | Максимальное число спанов, отправляемых в одном батче экспорта (ограничивается значением `OTEL_BSP_MAX_QUEUE_SIZE`). |
| `OTEL_BSP_EXPORT_TIMEOUT` | `30000` | Дедлайн экспорта в пакетном обработчике в миллисекундах. |
| `OTEL_BSP_MAX_CONCURRENT_EXPORTS` | `1` | Максимальное число одновременных асинхронных задач экспорта в `BatchSpanProcessor`. |
| `OTEL_SPAN_ATTRIBUTE_COUNT_LIMIT` | `128` | Максимальное число атрибутов, записываемых на каждом HTTP- или gRPC-спане хоста. |
| `OTEL_SPAN_EVENT_COUNT_LIMIT` | `128` | Максимальное число событий, записываемых на каждом спане хоста. |
| `OTEL_SPAN_LINK_COUNT_LIMIT` | `128` | Максимальное число ссылок, записываемых на каждом спане хоста. |

Задавайте переменные `OTEL_*` в окружении процесса сервера перед запуском `rapira serve`. Не помещайте их в `[http.pool.env]` или `[grpc.pool.env]`, так как среда выполнения хоста читает их до запуска пулов воркеров:

{{< code-group >}}
{{< code-tab label="Linux / macOS" >}}
```bash
OTEL_TRACES_SAMPLER=parentbased_traceidratio \
OTEL_TRACES_SAMPLER_ARG=0.1 \
OTEL_EXPORTER_OTLP_COMPRESSION=gzip \
OTEL_RESOURCE_ATTRIBUTES=deployment.environment.name=production,service.version=1.4.0 \
rapira serve rapira.toml
```
{{< /code-tab >}}
{{< code-tab label="Windows" >}}
```powershell
$env:OTEL_TRACES_SAMPLER = "parentbased_traceidratio"
$env:OTEL_TRACES_SAMPLER_ARG = "0.1"
$env:OTEL_EXPORTER_OTLP_COMPRESSION = "gzip"
$env:OTEL_RESOURCE_ATTRIBUTES = "deployment.environment.name=production,service.version=1.4.0"
rapira serve rapira.toml
```
{{< /code-tab >}}
{{< /code-group >}}

### Семплирование трейсов {#sampling}

Задайте `OTEL_TRACES_SAMPLER` в окружении сервера, чтобы определить, какие запросы Rapira записывает и экспортирует. Если переменная не задана или содержит неизвестное значение, OpenTelemetry Rust SDK `0.33.1` использует `parentbased_always_on` по умолчанию.

| Семплер | Входящий `traceparent` | Корневые запросы (без `traceparent`) | Поведение |
| --- | --- | --- | --- |
| `parentbased_always_on` (по умолчанию) | Следует `-01` или `-00` | Семплирует `100%` | Записывает семплированные трейсы и ставит `-01` или `-00` в исходящий `traceparent`. |
| `parentbased_always_off` | Следует `-01` или `-00` | Записывает `0%` | Записывает только запросы, пришедшие с семплированным (`-01`) удалённым родителем. |
| `parentbased_traceidratio` | Следует `-01` или `-00` | Семплирует долю `OTEL_TRACES_SAMPLER_ARG` | Семплирует фиксированную долю корневых запросов (например, `0.1` для `10%`). |
| `always_on` | Игнорирует флаг родителя | Семплирует `100%` | Записывает и экспортирует `100%` спанов и ставит `-01`, даже если входящий заголовок содержит `-00`. |
| `always_off` | Игнорирует флаг родителя | Записывает `0%` | Пропускает запись атрибутов и экспорт по OTLP, но по-прежнему генерирует идентификаторы и ставит `-00` в исходящий `traceparent`. |
| `traceidratio` | Игнорирует флаг родителя | Семплирует долю `OTEL_TRACES_SAMPLER_ARG` | Семплирует фиксированную долю всех запросов по ID трейса независимо от входящего флага родителя. |

Режим `always_on` создаёт максимальную нагрузку на CPU и экспорт по OTLP, поскольку Rapira записывает и экспортирует каждый спан. Режим `always_off` не записывает спаны хоста (`RapiraSpanExporter` с `ParentBased` отбрасывает несемплированных родителей, тогда как прямые вызовы `Rapira\OpenTelemetry\export_span()` обходят семплирование хоста), поэтому долевое семплирование в продакшене, например `parentbased_traceidratio` с `OTEL_TRACES_SAMPLER_ARG=0.1`, удерживает накладные расходы между этими двумя границами. Если `OTEL_TRACES_SAMPLER_ARG` не задана или некорректна, долевые семплеры возвращаются к значению `1.0` (`100%`).

## Провайдеры наблюдаемости {#providers}

Настройте встроенный экспортёр OTLP в Rapira вместо загрузки сторонних расширений PHP `.so`, таких как `newrelic.so` или `ddtrace.so`. Один `BatchSpanProcessor` хоста отправляет батчи асинхронно на сервере ввода-вывода. Такая архитектура исключает затраты памяти расширений на каждый воркер и предотвращает блокирующий сокетный ввод-вывод к коллектору внутри потоков PHP-воркеров.

> [!TIP]
> Передавайте API-ключи в `OTEL_EXPORTER_OTLP_HEADERS` или `OTEL_EXPORTER_OTLP_TRACES_HEADERS` из менеджера секретов вместо хранения секретов в `rapira.toml`.

### OpenTelemetry Collector {#provider-otel-collector}

Направьте Rapira в локальный или sidecar OpenTelemetry Collector по `http/protobuf` (порт `4318`) или `grpc` (порт `4317`):

```toml
[otel]
endpoint = "http://127.0.0.1:4318"
protocol = "http/protobuf"
service_name = "my-php-app"
```

Для `grpc` по обычному TCP задайте `endpoint = "http://127.0.0.1:4317"` и `protocol = "grpc"`. OpenTelemetry Collector версии `v0.104.0` и новее по умолчанию привязывается к `localhost`. При запуске коллектора в другом контейнере или поде настройте его приёмник `otlp` на привязку к `0.0.0.0:4318` или `0.0.0.0:4317`.

### New Relic {#provider-new-relic}

New Relic принимает OTLP по HTTPS на `https://otlp.nr-data.net` (США) или `https://otlp.eu01.nr-data.net` (ЕС) с заголовком `api-key`. Используйте `http/protobuf` через публичный интернет либо `grpc` на порту `443` или `4317`:

```toml
[otel]
endpoint = "https://otlp.nr-data.net"
protocol = "http/protobuf"
service_name = "my-php-app"

# Либо передайте api-key в OTEL_EXPORTER_OTLP_HEADERS вместо [otel.headers].
# [otel.headers]
# api-key = "<NEW_RELIC_LICENSE_KEY>"
```

Запустите сервер с вашим ключом New Relic Ingest License в `OTEL_EXPORTER_OTLP_HEADERS`:

{{< code-group >}}
{{< code-tab label="Linux / macOS" >}}
```bash
OTEL_EXPORTER_OTLP_HEADERS="api-key=<NEW_RELIC_LICENSE_KEY>" \
rapira serve rapira.toml
```
{{< /code-tab >}}
{{< code-tab label="Windows" >}}
```powershell
$env:OTEL_EXPORTER_OTLP_HEADERS = "api-key=<NEW_RELIC_LICENSE_KEY>"
rapira serve rapira.toml
```
{{< /code-tab >}}
{{< /code-group >}}

Если вы задаёте `OTEL_EXPORTER_OTLP_TRACES_ENDPOINT` без `[otel].endpoint`, включите `/v1/traces` (например `https://otlp.nr-data.net/v1/traces`).

### Datadog {#provider-datadog}

Отправляйте трейсы OTLP в локальный Datadog Agent (настроенный через `otlp_config.receiver.protocols` в `datadog.yaml`) по `http/protobuf` (`http://127.0.0.1:4318`) или `grpc` (`http://127.0.0.1:4317`).

Прямой приём OTLP в Datadog поддерживает только `http/protobuf` и `http/json` (не `grpc`). Укажите URL вашего сайта Datadog и передайте заголовок `dd-api-key`:

```toml
[otel]
endpoint = "https://otlp.datadoghq.com"
protocol = "http/protobuf"
service_name = "my-php-app"
```

{{< code-group >}}
{{< code-tab label="Linux / macOS" >}}
```bash
OTEL_EXPORTER_OTLP_HEADERS="dd-api-key=<DATADOG_API_KEY>" \
rapira serve rapira.toml
```
{{< /code-tab >}}
{{< code-tab label="Windows" >}}
```powershell
$env:OTEL_EXPORTER_OTLP_HEADERS = "dd-api-key=<DATADOG_API_KEY>"
rapira serve rapira.toml
```
{{< /code-tab >}}
{{< /code-group >}}

Используйте базовый URL для вашего сайта Datadog: `https://otlp.datadoghq.com` (US1), `https://otlp.us3.datadoghq.com` (US3), `https://otlp.us5.datadoghq.com` (US5), `https://otlp.datadoghq.eu` (EU1) или `https://otlp.ap1.datadoghq.com` (AP1). Добавьте `,compute_stats=true` в `OTEL_EXPORTER_OTLP_HEADERS` (например `OTEL_EXPORTER_OTLP_HEADERS="dd-api-key=<DATADOG_API_KEY>,compute_stats=true"`), если хотите, чтобы прямой приём Datadog вычислял метрики трейсов.

### Honeycomb {#provider-honeycomb}

Honeycomb принимает `http/protobuf` или `grpc` на `https://api.honeycomb.io` (США) или `https://api.eu1.honeycomb.io` (ЕС) с заголовком `x-honeycomb-team`:

```toml
[otel]
endpoint = "https://api.honeycomb.io"
protocol = "http/protobuf"
service_name = "my-php-app"
```

{{< code-group >}}
{{< code-tab label="Linux / macOS" >}}
```bash
OTEL_EXPORTER_OTLP_HEADERS="x-honeycomb-team=<HONEYCOMB_API_KEY>" \
rapira serve rapira.toml
```
{{< /code-tab >}}
{{< code-tab label="Windows" >}}
```powershell
$env:OTEL_EXPORTER_OTLP_HEADERS = "x-honeycomb-team=<HONEYCOMB_API_KEY>"
rapira serve rapira.toml
```
{{< /code-tab >}}
{{< /code-group >}}

Современные Honeycomb Environments маршрутизируют трейсы по `service.name`. Для `grpc` задайте `endpoint = "https://api.honeycomb.io:443"` и `protocol = "grpc"`. Классическим аккаунтам также требуется заголовок `x-honeycomb-dataset`.

### Grafana Cloud и Tempo {#provider-grafana-cloud}

Прямой шлюз OTLP в Grafana Cloud принимает `http/protobuf` по HTTPS (запустите Grafana Alloy или OpenTelemetry Collector локально при экспорте по `grpc`). Rapira добавляет `/v1/traces` к `otel.endpoint` только когда путь URL пуст или равен `/`. Укажите `/v1/traces` после `/otlp` в `rapira.toml`:

```toml
[otel]
endpoint = "https://otlp-gateway-prod-us-central-0.grafana.net/otlp/v1/traces"
protocol = "http/protobuf"
service_name = "my-php-app"
```

Замените `prod-us-central-0` на регион вашего стека Grafana Cloud. Передайте `Basic%20<base64(instance_id:api_token)>` в `OTEL_EXPORTER_OTLP_HEADERS`:

{{< code-group >}}
{{< code-tab label="Linux / macOS" >}}
```bash
OTEL_EXPORTER_OTLP_HEADERS="Authorization=Basic%20$(printf '%s:%s' '<INSTANCE_ID>' '<API_TOKEN>' | base64 | tr -d '\n')" \
rapira serve rapira.toml
```
{{< /code-tab >}}
{{< code-tab label="Windows" >}}
```powershell
$pair = "<INSTANCE_ID>:<API_TOKEN>"
$b64 = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($pair))
$env:OTEL_EXPORTER_OTLP_HEADERS = "Authorization=Basic%20$b64"
rapira serve rapira.toml
```
{{< /code-tab >}}
{{< /code-group >}}

Если опустить `otel.endpoint` и задать `OTEL_EXPORTER_OTLP_ENDPOINT` равным `https://otlp-gateway-prod-us-central-0.grafana.net/otlp`, экспортёр добавит `/v1/traces` автоматически. Для собственного развёртывания Tempo направьте `endpoint` на слушатель OTLP вашего Tempo или коллектора (`4318` для HTTP или `4317` для gRPC).

### Jaeger {#provider-jaeger}

Jaeger v2 принимает OTLP нативно на порту `4318` (`http/protobuf` или `http/json`) и порту `4317` (`grpc`):

```toml
[otel]
endpoint = "http://127.0.0.1:4317"
protocol = "grpc"
service_name = "my-php-app"
```

## Серверные спаны хоста и распространение контекста W3C {#host-spans}

Когда OpenTelemetry включён, Rapira извлекает входящие заголовки W3C `traceparent` и `tracestate`. Хост запускает спан `SpanKind::Server` в области `rapira` (Semantic Conventions `1.42.0`).

Перед вызовом PHP Rapira заменяет любой входящий заголовок `traceparent` на контекст активного спана хоста (`00-<trace_id>-<host_span_id>-01`, когда запрос семплирован, или `-00`, когда не семплирован). Клиентские заголовки `tracestate` и `baggage` передаются без изменений. Несемплированные запросы пропускают запись атрибутов спана и экспорт, но по-прежнему передают заголовок `traceparent` с суффиксом `-00`. Когда OpenTelemetry отключён, клиентские заголовки передаются в PHP без изменений.

Читайте переданные заголовки в PHP в зависимости от режима пула:

| Протокол / режим | `traceparent` | `tracestate` / `baggage` |
| --- | --- | --- |
| HTTP Classic и Worker | `$_SERVER['HTTP_TRACEPARENT']` | `$_SERVER['HTTP_TRACESTATE']`, `$_SERVER['HTTP_BAGGAGE']` |
| HTTP Dispatcher | `$exchange->getRequest()->headers['traceparent'][0]` | `$exchange->getRequest()->headers['tracestate']`, `$exchange->getRequest()->headers['baggage']` |
| gRPC / gRPC-Web / Connect | `$call->getContext()->metadata->values('traceparent')[0]` | `$call->getContext()->metadata->values('tracestate')`, `$call->getContext()->metadata->values('baggage')` |

### Серверные спаны HTTP {#http-spans}

Rapira создаёт серверный спан для каждого разобранного HTTP-запроса, включая ответы `[http.static]` и отказы уровня хоста `400`, `408`, `413`, `500`, `502` и `503`. Rapira не трассирует некорректные сетевые байты, отклонённые до разбора HTTP, и запросы к `[observability]` (`/metrics`, `/livez`, `/readyz`).

Имя спана - канонический HTTP-метод (`GET`, `HEAD`, `POST`, `PUT`, `DELETE`, `CONNECT`, `OPTIONS`, `TRACE`, `PATCH` или `QUERY`) либо `"HTTP"` для любого другого метода. Записываемые атрибуты включают `http.request.method`, `http.request.method_original` (для неканонических методов), `http.response.status_code`, `url.scheme`, `url.path`, `url.query` и `network.protocol.version`. Rapira также записывает `server.address`, `server.port`, `client.address`, `client.port` (опускается на Unix-сокетах) и `user_agent.original`. Rapira экспортирует `url.query` как есть, без маскирования и без параметра отключения, поэтому не передавайте секреты в строках запроса или очищайте их в OpenTelemetry Collector.

Ответы со статусом от `500` до `599` задают `error.type` равным строке статуса и отмечают спан как `Error`. Ответы со статусом от `100` до `499` оставляют статус спана `Unset`. Ошибки соединения, потока и записи завершают спан со статусом `Error`, задавая `error.type` равным `stream_aborted`, `write_timeout`, `response_write_error`, `connection_replaced`, `connection_closed` или `client_disconnected`.

### Серверные спаны gRPC, gRPC-Web и Connect {#grpc-spans}

Rapira создаёт серверный спан для каждого унарного и серверно-потокового вызова, переданного в PHP. Rapira не трассирует `grpc.health.v1.Health`, рефлексию (`grpc.reflection.v1` и `v1alpha`), неизвестные пути, отказы интерцепторов (например `[grpc.auth]`) и неподдерживаемые потоковые вызовы.

Имя спана - это `rpc.method` без начального слеша (например `example.v1.Echo/Echo`). Записываемые атрибуты: `rpc.system.name` (`"grpc"` для gRPC и gRPC-Web, `"connectrpc"` для Connect), `rpc.method` и `rpc.response.status_code`. При использовании TCP Rapira также записывает `server.address`, `server.port`, `client.address` и `client.port`.

Коды ошибок `Unknown`, `DeadlineExceeded`, `Unimplemented`, `Internal`, `Unavailable` и `DataLoss` задают `error.type` и отмечают статус спана как `Error`. `OK` и клиентские коды ошибок (`Canceled`, `InvalidArgument`, `NotFound`, `AlreadyExists`, `PermissionDenied`, `ResourceExhausted`, `FailedPrecondition`, `Aborted`, `OutOfRange`, `Unauthenticated`) оставляют статус спана `Unset`. Когда клиент отключается до завершения вызова, Rapira завершает спан со статусом `DEADLINE_EXCEEDED` (статус `Error`), если дедлайн вызова истёк, или `CANCELLED` (`Unset`) в противном случае.

## Экспорт спанов из PHP {#php-api}

Установите [`rapira/opentelemetry`](https://github.com/rapira-rs/sdk-php), чтобы подключить официальный OpenTelemetry PHP SDK (`open-telemetry/sdk`) к `BatchSpanProcessor` хоста:

```bash
composer require rapira/opentelemetry
```

Чтобы автоматически настраивать OpenTelemetry PHP SDK через переменные окружения, включите автозагрузку SDK в `[http.pool.env]` или `[grpc.pool.env]` в `rapira.toml`:

```toml
[http.pool.env]
OTEL_PHP_AUTOLOAD_ENABLED = "true"
OTEL_TRACES_EXPORTER = "rapira"
OTEL_PHP_TRACES_PROCESSOR = "simple"
OTEL_PROPAGATORS = "tracecontext,baggage"
OTEL_TRACES_SAMPLER = "parentbased_always_on"
OTEL_METRICS_EXPORTER = "none"
OTEL_LOGS_EXPORTER = "none"
```

Воркеры наследуют переменные окружения `OTEL_*` от хоста. Закрепите `OTEL_TRACES_EXPORTER = "rapira"`, чтобы SDK не отправлял спаны напрямую по OTLP в обход хоста. Закрепите `OTEL_PROPAGATORS = "tracecontext,baggage"`, чтобы PHP читал `traceparent` от хоста вместо `none`, `b3` или `jaeger`. Закрепите `OTEL_TRACES_SAMPLER = "parentbased_always_on"`, чтобы хостовый семплер `traceidratio` не семплировал трейсы PHP повторно. Переменные `OTEL_SERVICE_NAME` и `OTEL_RESOURCE_ATTRIBUTES` не действуют в PHP, так как `Resource` принадлежит хосту. `OTEL_SDK_DISABLED=true` отключает трассировку и в PHP, а лимиты спанов и атрибутов (`OTEL_SPAN_*`, `OTEL_ATTRIBUTE_*`) можно наследовать.

Переменные `[*.pool.env]` применяются только внутри PHP-воркеров и не перезаписывают `OTEL_TRACES_EXPORTER` в основном Rust-процессе хоста. Автозагрузка SDK инициализирует только сам OpenTelemetry SDK. Для автоматических спанов фреймворков или баз данных установите ZTS-расширение `opentelemetry` (см. [Расширения PHP](/ru/docs/php-extensions/)) и соответствующие пакеты `open-telemetry/opentelemetry-auto-*`.

> [!WARNING]
> **Режим Worker: создайте провайдеры SDK до цикла запросов**
>
> SDK создаёт свои провайдеры при первом использовании и регистрирует shutdown-функцию, которая их останавливает. В режиме Worker Rapira выполняет [shutdown-функцию](/ru/docs/worker/#shutdown-functions), зарегистрированную внутри обработчика, в конце этого запроса. Если SDK впервые используется в обработчике, PHP перестаёт экспортировать спаны после первого запроса. Вызовите `Globals::tracerProvider()` до цикла:
>
> ```php
> \OpenTelemetry\API\Globals::tracerProvider();
>
> while (\Rapira\handle_request($handler)) {
> }
> ```

При ручной инструментации используйте `SimpleSpanProcessor` с `RapiraSpanExporter` и `ParentBased`. Извлекайте входящий контекст с помощью `HeadersGetter::instance()`, который поддерживает `$_SERVER` (Classic и Worker), `$exchange->getRequest()->headers` (HTTP Dispatcher), массивы заголовков PSR-7 и `$call->getContext()->metadata` (gRPC):

```php
<?php

require __DIR__ . '/vendor/autoload.php';

use OpenTelemetry\API\Trace\Propagation\TraceContextPropagator;
use OpenTelemetry\API\Trace\SpanKind;
use OpenTelemetry\SDK\Trace\Sampler\AlwaysOnSampler;
use OpenTelemetry\SDK\Trace\Sampler\ParentBased;
use OpenTelemetry\SDK\Trace\SpanProcessor\SimpleSpanProcessor;
use OpenTelemetry\SDK\Trace\TracerProvider;
use Rapira\Sdk\OpenTelemetry\Propagation\HeadersGetter;
use Rapira\Sdk\OpenTelemetry\RapiraSpanExporter;

$tracerProvider = TracerProvider::builder()
    ->addSpanProcessor(new SimpleSpanProcessor(new RapiraSpanExporter()))
    ->setSampler(new ParentBased(new AlwaysOnSampler()))
    ->build();

$tracer = $tracerProvider->getTracer('app.tracing', '1.0.0');

// Передайте $_SERVER (Classic/Worker), $exchange->getRequest()->headers (HTTP Dispatcher)
// или $call->getContext()->metadata (gRPC / gRPC-Web / Connect).
$parent = TraceContextPropagator::getInstance()->extract($_SERVER, HeadersGetter::instance());

$span = $tracer->spanBuilder('app.checkout')
    ->setParent($parent)
    ->setSpanKind(SpanKind::KIND_INTERNAL)
    ->setAttribute('order.id', 'ord-42')
    ->setAttribute('tags', ['fast', 'eu'])
    ->startSpan();
$scope = $span->activate();
try {
    // Выполните здесь работу приложения.
    $span->addEvent('payment.authorized', ['provider' => 'stripe']);
} finally {
    $scope->detach();
    $span->end();
}
```

На стороне PHP семплеры `parentbased_always_on`, `parentbased_always_off` и `parentbased_traceidratio` следуют решению `-01` или `-00` в `traceparent`. Всегда используйте `SimpleSpanProcessor` (`OTEL_PHP_TRACES_PROCESSOR=simple`), так как хост Rapira уже объединяет в батчи спаны всех потоков воркеров.

### Низкоуровневый API среды выполнения {#php-low-level-api}

Под слоем `RapiraSpanExporter` встроенное API `Rapira\OpenTelemetry` предоставляет одну функцию и семь readonly-типов значений и перечислений:

| Символ | Сигнатура / варианты |
| --- | --- |
| `Rapira\OpenTelemetry\export_span` | `export_span(Trace\Span $span): void` |
| `Rapira\OpenTelemetry\Scope` | `new Scope(string $name, ?string $version = null, ?string $schemaUrl = null, array $attributes = [])` |
| `Rapira\OpenTelemetry\Trace\Span` | `new Span(string $traceId, string $spanId, ?string $parentSpanId, string $name, SpanKind $kind, int $startTime, int $endTime, Scope $scope, Status $status = new Status(), array $attributes = [], array $events = [], array $links = [], bool $parentIsRemote = false, string $traceState = '', int $droppedAttributesCount = 0, int $droppedEventsCount = 0, int $droppedLinksCount = 0)` |
| `Rapira\OpenTelemetry\Trace\SpanKind` | `Internal`, `Server`, `Client`, `Producer`, `Consumer` |
| `Rapira\OpenTelemetry\Trace\Status` | `new Status(StatusCode $code = StatusCode::Unset, string $description = '')` |
| `Rapira\OpenTelemetry\Trace\StatusCode` | `Unset`, `Ok`, `Error` |
| `Rapira\OpenTelemetry\Trace\Event` | `new Event(string $name, int $time, array $attributes = [], int $droppedAttributesCount = 0)` |
| `Rapira\OpenTelemetry\Trace\Link` | `new Link(string $traceId, string $spanId, int $traceFlags = 0, bool $isRemote = false, string $traceState = '', array $attributes = [], int $droppedAttributesCount = 0)` |

Хост применяет следующие правила при нормализации и постановке спанов PHP в очередь:

- **Временные метки:** `$startTime`, `$endTime` и `Event::$time` используют целые наносекунды с начала эпохи Unix. Отрицательные значения ограничиваются до `0`.
- **Проверка ID:** `$traceId` требует 32 шестнадцатеричные цифры в нижнем регистре, а `$spanId` - 16 шестнадцатеричных цифр в нижнем регистре; оба должны быть ненулевыми. Некорректные или полностью нулевые ID отбрасывают спан, записывают предупреждение в цель `otel` и увеличивают счётчик `rapira_otel_spans_dropped_total`. Некорректный или полностью нулевой `$parentSpanId` записывает предупреждение и превращает спан в корневой. Некорректные ID в `Link` отбрасывают только эту ссылку (полностью нулевые ID ссылок разрешены).
- **Семплирование и лимиты:** `export_span()` отправляет спаны напрямую с флагом семплирования (`0x01`), минуя семплеры хоста и `OTEL_SPAN_*_COUNT_LIMIT`. `RapiraSpanExporter` и `ParentBased` автоматически отфильтровывают несемплированные трейсы перед вызовом `export_span()`. Rapira экспортирует `Status::$description` только когда `$code === StatusCode::Error`.
- **Без блокировок и исключений:** несоответствие типов в конструкторах PHP или `export_span()` выбрасывает `\TypeError`. Для любого объекта `Span` вызов `export_span()` никогда не блокируется и никогда не выбрасывает исключений. Когда OpenTelemetry отключён, он возвращается как пустая операция (no-op). Когда очередь батчей заполнена, он отбрасывает спан и увеличивает `rapira_otel_spans_dropped_total`.
- **Атрибуты:** однородные списки с индексацией от 0, содержащие `bool`, `int`, `float` (включая смешанные `int` и `float`) или `string`, экспортируются как нативные массивы OTLP. Ассоциативные, разреженные, вложенные или смешанные массивы кодируются как строки JSON (`NAN`, `INF` и `-INF` становятся строками). Присвоение значения `null` атрибуту удаляет любой более ранний ключ с тем же нормализованным именем без увеличения `droppedAttributesCount`. Объекты, ресурсы, циклические массивы, массивы с глубиной вложения больше 63 и графы более чем из 65 536 узлов приводят к отбрасыванию этого атрибута и увеличению `droppedAttributesCount`. Некорректные байты UTF-8 преобразуются в `U+FFFD`.

Добавьте [`rapira_otel.stub.php`](https://github.com/rapira-rs/rapira/blob/main/crates/sapi/rapira_otel.stub.php) и [`rapira.stub.php`](https://github.com/rapira-rs/rapira/blob/main/crates/sapi/rapira.stub.php) в свой проект для автодополнения в IDE.

## Мониторинг, логирование и остановка {#monitoring}

- **Метрика отброшенных спанов:** когда включены и `[observability.metrics]`, и OpenTelemetry, `/metrics` отдаёт счётчик `rapira_otel_spans_dropped_total` (без меток). Он подсчитывает спаны PHP, отклонённые из-за некорректных ID, а также семплированные спаны хоста или PHP, отброшенные при переполнении ограниченной очереди `BatchSpanProcessor`. См. [Метрики и проверки состояния](/ru/docs/observability/).
- **Цель логирования:** предупреждения OpenTelemetry (некорректные ID спанов PHP и таймауты сброса при остановке) записываются в цель `otel` на уровне `warn`. См. [Логирование](/ru/docs/logging/#per-target-overrides).
- **Сброс при остановке:** после остановки PHP-воркеров Rapira отправляет спаны из очереди, включая последний неполный батч. Если очередь заполнена, только поток остановки сервера ждёт свободного места. Rapira ждёт завершения всех текущих операций экспорта до истечения срока остановки сервера. Лимит `[server].stop_timeout_secs` (по умолчанию `30` секунд) включает время на завершение соединений. Если лимит истекает на этом этапе, Rapira завершает работу, не дожидаясь экспорта.

> [!TIP]
> Задавайте `OTEL_TRACES_SAMPLER=parentbased_traceidratio` и `OTEL_TRACES_SAMPLER_ARG=0.1` в высоконагруженных сервисах в продакшене. Семплирование снижает риск потери спанов при переполнении очереди; отслеживайте `rapira_otel_spans_dropped_total` на `/metrics`.

<section class="faq-section">
<details class="faq-item">
<summary>Экспортирует ли Rapira метрики или логи OpenTelemetry по OTLP?</summary>
<div class="faq-answer">

Нет. Rapira экспортирует по OTLP только распределённые трейсы. Используйте `[observability.metrics]` для метрик Prometheus и `[log]` для логов в stderr.

</div>
</details>
<details class="faq-item">
<summary>Перезагружают ли сигналы SIGUSR2 или SIGHUP конфигурацию [otel]?</summary>
<div class="faq-answer">

Нет. Сигналы перезагрузки пересоздают только PHP-воркеры. Перезапустите Rapira после изменения `[otel]` в `rapira.toml` или переменных окружения `OTEL_*`.

</div>
</details>
<details class="faq-item">
<summary>Почему Grafana Cloud возвращает 404 при настройке в [otel].endpoint?</summary>
<div class="faq-answer">

Rapira добавляет `/v1/traces` к `otel.endpoint` только когда путь URL пуст или равен `/`. Поскольку Grafana Cloud использует `/otlp`, задайте `endpoint = "https://otlp-gateway-prod-<region>.grafana.net/otlp/v1/traces"` в `rapira.toml` либо используйте `OTEL_EXPORTER_OTLP_ENDPOINT` без `otel.endpoint`.

</div>
</details>
</section>
