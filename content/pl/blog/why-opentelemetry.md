---
title: "Dlaczego Twoja aplikacja PHP potrzebuje OpenTelemetry"
date: 2026-12-06
description: "Dlaczego śledzenie rozproszone ma znaczenie w PHP, jak Rapira eksportuje natywne ślady OTLP bez rozszerzeń APM .so dostawców oraz gotowe przykłady konfiguracji i kodu PHP."
author: Rapira Team
image: /blog/why-opentelemetry/preview.jpg
imageDark: /blog/why-opentelemetry/preview-dark.jpg
---

Logi rejestrują pojedyncze awarie, a metryki pokazują zagregowane skoki opóźnień. Żadne z nich nie śledzi pojedynczego żądania przez proxy, workera PHP, zapytanie do bazy danych i kolejne API. Śledzenie rozproszone OpenTelemetry łączy każdy etap pod jednym kontekstem W3C `traceparent`, dzięki czemu widzisz, gdzie upłynął czas.

Rapira wbudowuje śledzenie OpenTelemetry bezpośrednio w serwer Rust na oficjalnym pakiecie OpenTelemetry Rust SDK (`0.33.1`). Śledzenie pozostaje domyślnie wyłączone z zerowym narzutem w czasie działania, dopóki nie włączysz sekcji `[otel]` lub nie ustawisz zmiennych środowiskowych `OTEL_*`.

> [!NOTE]
> Natywne śledzenie OpenTelemetry jest dostępne w wersji Rapira `v0.11.0` i nowszych.

## Pomiń rozszerzenia APM `.so` dostawców

Nie potrzebujesz osobnych rozszerzeń PHP dla Datadog (`ddtrace.so`) ani New Relic (`newrelic.so`), aby śledzić aplikacje w Rapirze. Włącz `[otel]` w pliku `rapira.toml`, aby wysyłać standardowe ślady OTLP (`http/protobuf`, `http/json` lub `grpc`). Eksportuj bezpośrednio do Datadog, New Relic, Honeycomb, Grafana Cloud, Jaegera lub OpenTelemetry Collectora.

- **Brak powiązania z ABI PHP i mniejsze zużycie RAM:** Jeden współdzielony `BatchSpanProcessor` w Ruście obsługuje każdy wątek workera HTTP i gRPC bez ładowania ani ponownej kompilacji rozszerzeń ZTS `.so` dla każdego workera przy aktualizacjach PHP.
- **Brak blokującego I/O gniazd w workerach PHP:** Wątki PHP skupiają się na obsłudze żądań, podczas gdy środowisko I/O w Ruście grupuje w pakiety i eksportuje spany asynchronicznie.
- **Brak uzależnienia od dostawcy:** Zmieniaj backendy obserwowalności, aktualizując jedynie `endpoint` i jeden nagłówek bez dotykania kodu PHP ani budowania kontenerów.
- **Zmierzony niski narzut:** W przypiętych do rdzeni benchmarkach 4-workerowego trybu HTTP Dispatcher (`582,876 req/s` przy wyłączonym śledzeniu) spany hosta dodają `2.42%` narzutu na przepustowość z `OTEL_TRACES_SAMPLER=always_off` (`0%` rejestrowania). Najgorszy przypadek próbkowania `100%` (`always_on`) dodaje `4.20%`, a próbkowanie proporcjonalne pozostaje między tymi granicami.

## Skonfiguruj `[otel]` w `rapira.toml`

Dodaj `[otel]` obok `[http]` lub `[grpc]` w pliku `rapira.toml`:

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

Sekcja `[otel]` przyjmuje tylko cztery klucze: `endpoint`, `protocol` (`"http/protobuf"`, `"http/json"` lub `"grpc"`), `service_name` oraz `[otel.headers]`. Standardowe zmienne środowiskowe `OTEL_*` konfigurują próbkowanie (`OTEL_TRACES_SAMPLER`, `OTEL_TRACES_SAMPLER_ARG`), grupowanie w pakiety (`OTEL_BSP_*`), kompresję (`OTEL_EXPORTER_OTLP_COMPRESSION`) i nagłówki (`OTEL_EXPORTER_OTLP_HEADERS`, które łączą się z pasującymi kluczami `[otel.headers]` i je nadpisują).

Gdy OpenTelemetry jest aktywne, Rapira automatycznie tworzy spany `SpanKind::Server` dla żądań HTTP, gRPC, gRPC-Web oraz Connect. Host zastępuje przychodzący nagłówek `traceparent` własnym kontekstem spanu (`-01` przy próbkowaniu lub `-00` bez próbkowania), zachowując `tracestate` i `baggage`.

## Wysyłaj ślady do Datadog, New Relic i kolektorów OTLP

Skieruj `[otel]` na swój kolektor lub punkt końcowy OTLP dostawcy. Przekazuj dane uwierzytelniające w zmiennej `OTEL_EXPORTER_OTLP_HEADERS` z menedżera sekretów.

### Datadog

Bezpośrednie przyjmowanie OTLP w Datadog obsługuje wyłącznie `http/protobuf` i `http/json` (dla `grpc` użyj lokalnego agenta Datadog pod adresem `http://127.0.0.1:4317`). Ustaw bazowy URL swojej witryny i przekaż `dd-api-key`:

```toml
[otel]
endpoint = "https://otlp.datadoghq.com"   # Użyj otlp.datadoghq.eu dla EU1 albo otlp.us3/us5/ap1.datadoghq.com.
protocol = "http/protobuf"
service_name = "orders-api"
```

```bash
OTEL_EXPORTER_OTLP_HEADERS="dd-api-key=<DATADOG_API_KEY>" \
rapira serve rapira.toml
```

Dodaj `,compute_stats=true` do `OTEL_EXPORTER_OTLP_HEADERS` (na przykład `OTEL_EXPORTER_OTLP_HEADERS="dd-api-key=<DATADOG_API_KEY>,compute_stats=true"`), jeśli chcesz, aby bezpośrednie przyjmowanie w Datadog generowało metryki ze śladów.

### New Relic

New Relic akceptuje `http/protobuf` (zalecane przez publiczny internet) oraz `grpc` pod adresem `https://otlp.nr-data.net` (US) lub `https://otlp.eu01.nr-data.net` (EU) z nagłówkiem `api-key`:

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

### OpenTelemetry Collector, Jaeger, Honeycomb i Grafana Cloud

Dla lokalnego OpenTelemetry Collectora lub Jaegera v2 ustaw `endpoint = "http://127.0.0.1:4318"` z `protocol = "http/protobuf"`. Użyj `http://127.0.0.1:4317` przy eksporcie z `protocol = "grpc"`.

- **Honeycomb:** Użyj `endpoint = "https://api.honeycomb.io"` (albo `https://api.eu1.honeycomb.io` dla EU) z `OTEL_EXPORTER_OTLP_HEADERS="x-honeycomb-team=<HONEYCOMB_API_KEY>"`.
- **Grafana Cloud:** Użyj `http/protobuf` z `endpoint = "https://otlp-gateway-prod-<region>.grafana.net/otlp/v1/traces"` oraz `OTEL_EXPORTER_OTLP_HEADERS="Authorization=Basic%20<base64(instance_id:api_token)>"`. Dołącz `/v1/traces`, ponieważ Rapira dopisuje tę ścieżkę automatycznie tylko dla pustych ścieżek TOML lub ścieżki `/`.

## Kontrola próbkowania śladów

Ustaw `OTEL_TRACES_SAMPLER` w środowisku serwera, aby kontrolować, jaką część żądań Rapira rejestruje i eksportuje. Gdy zmienna nie jest ustawiona, OpenTelemetry Rust SDK `0.33.1` używa domyślnie `parentbased_always_on`:

- **`parentbased_always_on` (domyślny):** Podąża za flagą próbkowania z przychodzącego nagłówka `traceparent`, gdy jest obecny, i próbkuje `100%` żądań głównych bez `traceparent`.
- **`always_on`:** Rejestruje i eksportuje `100%` spanów, zapisuje `-01` w wychodzącym nagłówku `traceparent` i ignoruje przychodzące niepróbkowane nagłówki (`-00`). Ten tryb generuje największe obciążenie CPU i eksportu OTLP.
- **`always_off`:** Rejestruje `0%` spanów i pomija atrybuty spana oraz eksport OTLP. Rapira nadal generuje identyfikatory śladu i spana oraz zapisuje `-00` w wychodzącym `traceparent`.
- **`parentbased_traceidratio`:** Podąża za przychodzącą flagą `traceparent` i próbkuje stały ułamek żądań głównych określony przez `OTEL_TRACES_SAMPLER_ARG` (`0.0` do `1.0`). Na przykład `0.1` rejestruje `10%` śladów głównych i utrzymuje narzut między `always_off` a `always_on`.

W usługach produkcyjnych o dużym ruchu dodaj próbkowanie proporcjonalne i kompresję gzip wraz z nagłówkiem swojego dostawcy przed uruchomieniem Rapiry:

```bash
OTEL_TRACES_SAMPLER=parentbased_traceidratio \
OTEL_TRACES_SAMPLER_ARG=0.1 \
OTEL_EXPORTER_OTLP_COMPRESSION=gzip \
OTEL_EXPORTER_OTLP_HEADERS="<HEADER_NAME>=<API_KEY>" \
rapira serve rapira.toml
```

## Emituj spany podrzędne z PHP

Zainstaluj [`rapira/opentelemetry`](https://github.com/rapira-rs/sdk-php), aby połączyć oficjalne SDK OpenTelemetry dla PHP z hostem Rapira:

```bash
composer require rapira/opentelemetry
```

Aby automatycznie skonfigurować OpenTelemetry PHP SDK przez zmienne środowiskowe, włącz automatyczne ładowanie SDK w `[http.pool.env]` (lub `[grpc.pool.env]`):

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

Zmienne puli workerów dotyczą wyłącznie PHP i nie nadpisują `OTEL_TRACES_EXPORTER` w procesie Rusta. Przypnij `OTEL_PROPAGATORS` i `OTEL_TRACES_SAMPLER`, aby PHP czytało nagłówek `traceparent` z hosta i nie próbkowało śladów podwójnie, gdy host używa `traceidratio`. Automatyczne ładowanie SDK inicjalizuje wyłącznie OpenTelemetry SDK. Aby uzyskać automatyczne spany frameworków lub baz danych, zainstaluj rozszerzenie ZTS `opentelemetry` (zobacz [Rozszerzenia PHP](/pl/docs/php-extensions/)) oraz odpowiednie pakiety `open-telemetry/opentelemetry-auto-*`.

> [!WARNING]
> **Tryb Worker: utwórz providery SDK przed pętlą żądań**
>
> SDK tworzy swoje providery przy pierwszym użyciu i rejestruje funkcję shutdown, która je zatrzymuje. W trybie Worker Rapira uruchamia [funkcję shutdown](/pl/docs/worker/#shutdown-functions) zarejestrowaną wewnątrz handlera na końcu tego żądania. Jeśli SDK zostanie po raz pierwszy użyte w handlerze, PHP przestanie eksportować spany po pierwszym żądaniu. Wywołaj `Globals::tracerProvider()` przed pętlą:
>
> ```php
> \OpenTelemetry\API\Globals::tracerProvider();
>
> while (\Rapira\handle_request($handler)) {
> }
> ```

Gdy tworzysz spany ręcznie, połącz `SimpleSpanProcessor` z `RapiraSpanExporter` oraz próbkowaniem `ParentBased`. Odczytaj przychodzący kontekst W3C przez `HeadersGetter::instance()`, który obsługuje `$_SERVER` (Classic i Worker), `$exchange->getRequest()->headers` (HTTP Dispatcher) oraz `$call->getContext()->metadata` (gRPC):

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

// Przekaż $_SERVER (Classic/Worker), $exchange->getRequest()->headers (HTTP Dispatcher)
// lub $call->getContext()->metadata (gRPC / gRPC-Web / Connect).
$parent = TraceContextPropagator::getInstance()->extract($_SERVER, HeadersGetter::instance());

$span = $tracer->spanBuilder('db.select.orders')
    ->setParent($parent)
    ->setSpanKind(SpanKind::KIND_CLIENT)
    ->setAttribute('db.system.name', 'postgresql')
    ->setAttribute('order.id', 42)
    ->startSpan();
$scope = $span->activate();
try {
    // Tutaj wykonaj zapytania do bazy danych lub wywołania zewnętrznych API.
} finally {
    $scope->detach();
    $span->end();
}
```

`ParentBased` automatycznie podąża za decyzją hosta w `traceparent` bez ręcznego dzielenia nagłówka. `SimpleSpanProcessor` przekazuje zakończone, próbkowane spany przez `RapiraSpanExporter` do funkcji `Rapira\OpenTelemetry\export_span()`, która nigdy nie blokuje ani nie rzuca wyjątków (no-op przy wyłączonym OpenTelemetry). Gdy kolejka hosta się zapełni lub ID spana jest nieprawidłowe, Rapira odrzuca span i zwiększa licznik `rapira_otel_spans_dropped_total` w `[observability.metrics]`.

Przeczytaj strony [Konfiguracja](/pl/docs/configuration/), [Metryki i kontrole stanu](/pl/docs/observability/) oraz [Logi](/pl/docs/logging/), aby poznać powiązane ustawienia serwera.
