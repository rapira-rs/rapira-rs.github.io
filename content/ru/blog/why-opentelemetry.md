---
title: "Зачем вашему PHP-приложению OpenTelemetry"
date: 2026-12-06
description: "Зачем нужна распределённая трассировка в PHP, как Rapira экспортирует нативные OTLP-трейсы без APM-расширений .so от вендоров, и готовые примеры конфигурации и PHP-кода."
author: Rapira Team
image: /blog/why-opentelemetry/preview.jpg
imageDark: /blog/why-opentelemetry/preview-dark.jpg
---

Логи фиксируют отдельные сбои, а метрики показывают агрегированные скачки задержек. Ни те, ни другие не отслеживают один запрос через прокси, воркер PHP, запрос к базе данных и нижестоящий API. Распределённая трассировка OpenTelemetry связывает каждый шаг единым контекстом W3C `traceparent`, чтобы вы видели, куда ушло время.

Rapira встраивает трассировку OpenTelemetry непосредственно в Rust-сервер на базе официального OpenTelemetry Rust SDK (`0.33.1`). По умолчанию трассировка отключена и не создаёт накладных расходов во время выполнения, пока вы не включите `[otel]` или не зададите переменные окружения `OTEL_*`.

> [!NOTE]
> Нативная трассировка OpenTelemetry доступна в Rapira `v0.11.0` и новее.

## Откажитесь от APM-расширений `.so` от вендоров

Для трассировки приложений на Rapira вам не нужны отдельные PHP-расширения Datadog (`ddtrace.so`) или New Relic (`newrelic.so`). Включите `[otel]` в `rapira.toml`, чтобы отправлять стандартные OTLP-трейсы (`http/protobuf`, `http/json` или `grpc`). Экспортируйте данные напрямую в Datadog, New Relic, Honeycomb, Grafana Cloud, Jaeger или OpenTelemetry Collector.

- **Отсутствие привязки к PHP ABI и меньшее потребление RAM:** Один общий Rust-компонент `BatchSpanProcessor` обслуживает все потоки-воркеры HTTP и gRPC без загрузки и перекомпиляции ZTS-расширений `.so` для каждого воркера при обновлениях PHP.
- **Никакого блокирующего сокетного I/O в воркерах PHP:** Потоки PHP продолжают заниматься обработкой запросов, пока среда выполнения I/O на Rust асинхронно объединяет спаны в пакеты и экспортирует их.
- **Отсутствие привязки к вендору:** Переключайте бэкенды наблюдаемости, обновив `endpoint` и один заголовок, без изменения PHP-кода и пересборки образов контейнеров.
- **Измеренные низкие накладные расходы:** В бенчмарках HTTP Dispatcher с 4 закреплёнными воркерами (`582,876 req/s` при отключённой трассировке) спаны хоста добавляют `2.42%` накладных расходов на пропускную способность при `OTEL_TRACES_SAMPLER=always_off` (`0%` записи). В наихудшем случае со `100%` семплированием (`always_on`) накладные расходы составляют `4.20%`, а долевое семплирование остаётся между этими границами.

## Настройка `[otel]` в `rapira.toml`

Добавьте `[otel]` рядом с `[http]` или `[grpc]` в `rapira.toml`:

```toml
[http]
listen = "127.0.0.1:8000"

[http.pool]
entrypoint = "index.php"

[otel]
endpoint = "http://127.0.0.1:4318"
protocol = "http/protobuf"
service_name = "orders-api"
```

Секция `[otel]` принимает только четыре ключа: `endpoint`, `protocol` (`"http/protobuf"`, `"http/json"` или `"grpc"`), `service_name` и `[otel.headers]`. Стандартные переменные окружения `OTEL_*` настраивают семплирование (`OTEL_TRACES_SAMPLER`, `OTEL_TRACES_SAMPLER_ARG`), пакетирование (`OTEL_BSP_*`), сжатие (`OTEL_EXPORTER_OTLP_COMPRESSION`) и заголовки (`OTEL_EXPORTER_OTLP_HEADERS`, которые объединяются с `[otel.headers]` и переопределяют совпадающие ключи).

Когда OpenTelemetry активен, Rapira автоматически создаёт спаны `SpanKind::Server` для запросов HTTP, gRPC, gRPC-Web и Connect. Хост заменяет входящий заголовок `traceparent` собственным контекстом спана (`-01`, если трейс семплирован, или `-00`, если нет), сохраняя `tracestate` и `baggage`.

## Отправка трейсов в Datadog, New Relic и коллекторы OTLP

Направьте `[otel]` на ваш коллектор или OTLP-эндпоинт вендора. Передайте учётные данные в `OTEL_EXPORTER_OTLP_HEADERS` из вашего менеджера секретов.

### Datadog

Прямой приём OTLP в Datadog поддерживает только `http/protobuf` и `http/json` (для `grpc` используйте локальный Datadog Agent на `http://127.0.0.1:4317`). Задайте базовый URL вашего сайта Datadog и передайте `dd-api-key`:

```toml
[otel]
endpoint = "https://otlp.datadoghq.com"   # Используйте otlp.datadoghq.eu для EU1 или otlp.us3/us5/ap1.datadoghq.com.
protocol = "http/protobuf"
service_name = "orders-api"
```

```bash
OTEL_EXPORTER_OTLP_HEADERS="dd-api-key=<DATADOG_API_KEY>" \
rapira serve rapira.toml
```

Добавьте `,compute_stats=true` в `OTEL_EXPORTER_OTLP_HEADERS` (например, `OTEL_EXPORTER_OTLP_HEADERS="dd-api-key=<DATADOG_API_KEY>,compute_stats=true"`), если хотите, чтобы прямой приём Datadog генерировал метрики по трейсам.

### New Relic

New Relic принимает `http/protobuf` (рекомендуется для публичного интернета) и `grpc` по адресу `https://otlp.nr-data.net` (US) или `https://otlp.eu01.nr-data.net` (EU) с заголовком `api-key`:

```toml
[otel]
endpoint = "https://otlp.nr-data.net"
protocol = "http/protobuf"
service_name = "orders-api"
```

```bash
OTEL_EXPORTER_OTLP_HEADERS="api-key=<NEW_RELIC_LICENSE_KEY>" \
rapira serve rapira.toml
```

### OpenTelemetry Collector, Jaeger, Honeycomb и Grafana Cloud

Для локального OpenTelemetry Collector или Jaeger v2 задайте `endpoint = "http://127.0.0.1:4318"` и `protocol = "http/protobuf"`. Используйте `http://127.0.0.1:4317` при экспорте по `protocol = "grpc"`.

- **Honeycomb:** Используйте `endpoint = "https://api.honeycomb.io"` (или `https://api.eu1.honeycomb.io` для EU) и `OTEL_EXPORTER_OTLP_HEADERS="x-honeycomb-team=<HONEYCOMB_API_KEY>"`.
- **Grafana Cloud:** Используйте `http/protobuf` с `endpoint = "https://otlp-gateway-prod-<region>.grafana.net/otlp/v1/traces"` и `OTEL_EXPORTER_OTLP_HEADERS="Authorization=Basic%20<base64(instance_id:api_token)>"`. Укажите `/v1/traces`, так как Rapira добавляет этот путь автоматически только для пустого пути или `/` в TOML.

## Управление семплированием трейсов

Задайте `OTEL_TRACES_SAMPLER` в окружении сервера, чтобы определить, какую долю запросов Rapira записывает и экспортирует. Если переменная не задана, OpenTelemetry Rust SDK `0.33.1` использует `parentbased_always_on` по умолчанию:

- **`parentbased_always_on` (по умолчанию):** Следует флагу семплирования из входящего `traceparent`, если заголовок присутствует, и семплирует `100%` корневых запросов без `traceparent`.
- **`always_on`:** Записывает и экспортирует `100%` спанов, ставит `-01` в исходящем `traceparent` и игнорирует входящие несемплированные (`-00`) заголовки. Этот режим создаёт максимальную нагрузку на CPU и экспорт OTLP.
- **`always_off`:** Записывает `0%` спанов и пропускает запись атрибутов и экспорт по OTLP. Rapira всё равно генерирует идентификаторы трейса и спана и записывает `-00` в исходящий `traceparent`.
- **`parentbased_traceidratio`:** Следует входящему флагу `traceparent` и семплирует фиксированную долю корневых запросов, заданную в `OTEL_TRACES_SAMPLER_ARG` (от `0.0` до `1.0`). Например, значение `0.1` записывает `10%` корневых трейсов и удерживает накладные расходы между `always_off` и `always_on`.

В высоконагруженных продакшен-сервисах добавьте семплирование по доле запросов и сжатие gzip вместе с заголовком вашего провайдера перед запуском Rapira:

```bash
OTEL_TRACES_SAMPLER=parentbased_traceidratio \
OTEL_TRACES_SAMPLER_ARG=0.1 \
OTEL_EXPORTER_OTLP_COMPRESSION=gzip \
OTEL_EXPORTER_OTLP_HEADERS="<HEADER_NAME>=<API_KEY>" \
rapira serve rapira.toml
```

## Отправка дочерних спанов из PHP

Установите [`rapira/opentelemetry`](https://github.com/rapira-rs/sdk-php), чтобы подключить официальный OpenTelemetry PHP SDK к хосту Rapira:

```bash
composer require rapira/opentelemetry
```

Чтобы автоматически настроить OpenTelemetry PHP SDK через переменные окружения, включите автозагрузчик SDK в `[http.pool.env]` (или `[grpc.pool.env]`):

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

Переменные окружения пула воркеров действуют только внутри PHP и не перезаписывают `OTEL_TRACES_EXPORTER` для самого Rust-хоста. Закрепите `OTEL_PROPAGATORS` и `OTEL_TRACES_SAMPLER`, чтобы PHP читал `traceparent` от хоста и не семплировал трейсы повторно, когда хост использует `traceidratio`. Автозагрузчик SDK инициализирует только OpenTelemetry SDK. Для автоматического создания спанов фреймворков или баз данных установите ZTS-расширение `opentelemetry` (см. [Расширения PHP](/ru/docs/php-extensions/)) и соответствующие пакеты `open-telemetry/opentelemetry-auto-*`.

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

При ручном создании спанов настройте `SimpleSpanProcessor` с `RapiraSpanExporter` и семплером `ParentBased`. Извлекайте входящий W3C-контекст с помощью `HeadersGetter::instance()`, который поддерживает `$_SERVER` (Classic и Worker), `$exchange->getRequest()->headers` (HTTP Dispatcher) и `$call->getContext()->metadata` (gRPC):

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

$tracer = $tracerProvider->getTracer('orders.db', '1.0.0');

// Передайте $_SERVER (Classic/Worker), $exchange->getRequest()->headers (HTTP Dispatcher)
// или $call->getContext()->metadata (gRPC / gRPC-Web / Connect).
$parent = TraceContextPropagator::getInstance()->extract($_SERVER, HeadersGetter::instance());

$span = $tracer->spanBuilder('db.select.orders')
    ->setParent($parent)
    ->setSpanKind(SpanKind::KIND_CLIENT)
    ->setAttribute('db.system.name', 'postgresql')
    ->setAttribute('order.id', 42)
    ->startSpan();
$scope = $span->activate();
try {
    // Выполните здесь запросы к базе данных или вызовы внешних API.
} finally {
    $scope->detach();
    $span->end();
}
```

`ParentBased` автоматически следует решению хоста из `traceparent` без ручного разбора строки заголовка. `SimpleSpanProcessor` передаёт завершённые семплированные спаны через `RapiraSpanExporter` в `Rapira\OpenTelemetry\export_span()`, которая никогда не блокируется и не выбрасывает исключений (и ничего не делает при отключённом OpenTelemetry). Если очередь хоста переполнена или передан некорректный ID, Rapira отбрасывает спан и увеличивает `rapira_otel_spans_dropped_total` в `[observability.metrics]`.

Прочитайте разделы [Конфигурация](/ru/docs/configuration/), [Метрики и проверки состояния](/ru/docs/observability/) и [Логирование](/ru/docs/logging/), чтобы узнать о смежных настройках сервера.
