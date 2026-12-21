---
title: OpenTelemetry
description: "Konfiguracja natywnego eksportu śladów OpenTelemetry OTLP w Rapirze: ustawienia [otel], zmienne środowiskowe OTEL_*, propagacja W3C, eksport spanów PHP i dostawcy observability."
---

Rapira zawiera natywne śledzenie rozproszone OpenTelemetry zbudowane na oficjalnym OpenTelemetry Rust SDK (`0.33.1`). Jeden współdzielony asynchroniczny `BatchSpanProcessor` eksportuje ślady przez OTLP (`http/protobuf`, `http/json` lub `grpc`) dla HTTP, gRPC, gRPC-Web, Connect oraz wywołań PHP `Rapira\OpenTelemetry\export_span()`.

OpenTelemetry jest domyślnie wyłączone i nie wprowadza żadnego narzutu w czasie działania. Użycie jednego współdzielonego eksportera po stronie hosta eliminuje narzut pamięciowy rozszerzeń APM PHP przypadający na każdego workera i usuwa blokujące operacje I/O na gniazdach z workerów PHP.

> [!NOTE]
> Natywne śledzenie OpenTelemetry jest dostępne w wersji Rapira `v0.11.0` i nowszych.

## Włączanie OpenTelemetry {#enabling}

Dodaj `[otel]` obok `[http]` lub `[grpc]` w pliku `rapira.toml`:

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

Plik konfiguracyjny zawierający samo `[otel]` powoduje błąd startu; skonfiguruj `[http]` lub `[grpc]` w tym samym pliku. Schemat TOML opisuje [Sekcja `[otel]`](/pl/docs/configuration/#otel).

Rapira włącza lub wyłącza OpenTelemetry przy starcie zgodnie z poniższymi regułami:

- **Jawne wyłączenie:** `OTEL_SDK_DISABLED=true` lub `OTEL_TRACES_EXPORTER=none` wyłącza OpenTelemetry nawet wtedy, gdy obecna jest sekcja `[otel]`. Prawidłowe wartości (bez rozróżniania wielkości liter ASCII) to `"true"` lub `"false"` dla `OTEL_SDK_DISABLED` oraz `"otlp"` lub `"none"` dla `OTEL_TRACES_EXPORTER`; każda inna niepusta wartość (poza samymi białymi znakami) powoduje błąd startu.
- **Obecna sekcja TOML:** dodanie `[otel]` (nawet pustej tabeli `[otel]`) aktywuje OpenTelemetry, chyba że zmienna wyłączająca je dezaktywuje.
- **Aktywacja przez środowisko:** bez `[otel]` ustawienie `OTEL_TRACES_EXPORTER=otlp`, `OTEL_EXPORTER_OTLP_TRACES_ENDPOINT` lub `OTEL_EXPORTER_OTLP_ENDPOINT` na niepustą wartość (inną niż same białe znaki) aktywuje OpenTelemetry.
- **Domyślnie wyłączone:** gdy brak `[otel]` oraz zmiennych aktywujących w środowisku, OpenTelemetry pozostaje wyłączone, a przychodzące nagłówki śledzenia trafiają do PHP bez zmian.

## Konfiguracja i zmienne środowiskowe `OTEL_*` {#configuration}

Tabela `[otel]` przyjmuje tylko cztery klucze: `endpoint`, `protocol`, `service_name` oraz `[otel.headers]`. Rapira odrzuca każdy nieznany klucz pod `[otel]` przy starcie. Próbkowanie, grupowanie w partie, kompresję, limity czasu eksportu, limity spanów i atrybuty zasobu konfiguruj za pomocą standardowych zmiennych środowiskowych `OTEL_*`.

Wartości w `rapira.toml` współdziałają ze zmiennymi środowiskowymi w następujący sposób:

- **Punkt końcowy:** `otel.endpoint` nadpisuje `OTEL_EXPORTER_OTLP_TRACES_ENDPOINT` oraz `OTEL_EXPORTER_OTLP_ENDPOINT`.
- **Protokół:** `otel.protocol` nadpisuje `OTEL_EXPORTER_OTLP_TRACES_PROTOCOL` oraz `OTEL_EXPORTER_OTLP_PROTOCOL`. Obsługiwane wartości to `"http/protobuf"` (domyślna), `"http/json"` i `"grpc"`.
- **Nazwa usługi:** `otel.service_name` nadpisuje `OTEL_SERVICE_NAME` oraz `service.name` w `OTEL_RESOURCE_ATTRIBUTES`. Gdy wszystkie trzy nie są ustawione, SDK ustawia `service.name` na `unknown_service:<executable>` (zwykle `unknown_service:rapira`). Gdy `otel.service_name` nie jest ustawione, a zarówno `OTEL_SERVICE_NAME`, jak i `OTEL_RESOURCE_ATTRIBUTES` ustawiają `service.name`, w OpenTelemetry Rust SDK `0.33.1` pierwszeństwo ma `OTEL_RESOURCE_ATTRIBUTES`.
- **Nagłówki:** `[otel.headers]` łączy się ze zmienną `OTEL_EXPORTER_OTLP_TRACES_HEADERS` (lub `OTEL_EXPORTER_OTLP_HEADERS`, gdy `OTEL_EXPORTER_OTLP_TRACES_HEADERS` nie jest ustawiona). Gdy oba źródła ustawiają tę samą nazwę nagłówka, zmienna środowiskowa nadpisuje `[otel.headers]`.

Klucz `otel.endpoint` w `rapira.toml` wymaga adresu URL `http://` lub `https://` z nazwą hosta. Dla `http/protobuf` i `http/json` Rapira dopisuje `/v1/traces` tylko wtedy, gdy ścieżka URL jest pusta lub wynosi `/`; ścieżki inne niż główna pozostają bez zmian. Dla `grpc` Rapira usuwa końcowy znak `/`, gdy zapytanie i fragment są puste.

Gdy `otel.endpoint` nie jest ustawiony, `OTEL_EXPORTER_OTLP_TRACES_ENDPOINT` używa swojego pełnego adresu URL bez zmian, a `OTEL_EXPORTER_OTLP_ENDPOINT` dopisuje `/v1/traces` dla protokołów HTTP. Gdy żaden punkt końcowy nie jest skonfigurowany, SDK przyjmuje domyślnie `http://localhost:4318/v1/traces` dla HTTP oraz `http://localhost:4317` dla gRPC.

Eksportery HTTP używają TLS z systemowego magazynu certyfikatów dla punktów końcowych `https://` oraz zwykłego TCP dla punktów końcowych `http://`. Dla `grpc` Rapira zawsze włącza TLS z systemowym magazynem certyfikatów na punktach końcowych `https://`. Na bezschematowych punktach końcowych ze zmiennych środowiskowych Rapira włącza TLS, chyba że aktywna zmienna `INSECURE` ma wartość `"true"`: `OTEL_EXPORTER_OTLP_TRACES_INSECURE` nadpisuje `OTEL_EXPORTER_OTLP_INSECURE` zawsze, gdy jest ustawiona (nawet jeśli jest pusta lub ma wartość `"false"`). Zwykłe punkty końcowe gRPC `http://`, punkty końcowe `unix:` lub `unix://` ze zmiennych środowiskowych oraz domyślny `http://localhost:4317` nie używają TLS. Rapira nie odczytuje `OTEL_EXPORTER_OTLP_CERTIFICATE`, `OTEL_EXPORTER_OTLP_CLIENT_CERTIFICATE` ani `OTEL_EXPORTER_OTLP_CLIENT_KEY`; dodaj prywatne główne urzędy certyfikacji (CA) do magazynu zaufanych certyfikatów systemu operacyjnego.

Zmienne specyficzne dla sygnału `OTEL_EXPORTER_OTLP_TRACES_*` nadpisują ogólne zmienne `OTEL_EXPORTER_OTLP_*`:

| Zmienna | Domyślnie | Znaczenie |
| --- | --- | --- |
| `OTEL_SDK_DISABLED` | `false` | Ustaw `"true"`, aby wyłączyć OpenTelemetry nawet wtedy, gdy obecna jest sekcja `[otel]`. |
| `OTEL_TRACES_EXPORTER` | nieustawiona | Ustaw `"otlp"`, aby aktywować bez `[otel]`, lub `"none"`, aby wyłączyć. |
| `OTEL_EXPORTER_OTLP_ENDPOINT` / `OTEL_EXPORTER_OTLP_TRACES_ENDPOINT` | `http://localhost:4318/v1/traces` (`http/*`), `http://localhost:4317` (`grpc`) | Bazowy lub specyficzny dla sygnału adres URL kolektora, gdy `otel.endpoint` nie jest ustawiony. |
| `OTEL_EXPORTER_OTLP_PROTOCOL` / `OTEL_EXPORTER_OTLP_TRACES_PROTOCOL` | `"http/protobuf"` | Protokół transportowy (`"http/protobuf"`, `"http/json"` lub `"grpc"`), gdy `otel.protocol` nie jest ustawiony. |
| `OTEL_EXPORTER_OTLP_HEADERS` / `OTEL_EXPORTER_OTLP_TRACES_HEADERS` | pusta | Rozdzielone przecinkami nagłówki metadanych `key=value` (wartości zakodowane jako URL); nadpisuje `[otel.headers]` dla pasujących kluczy. |
| `OTEL_EXPORTER_OTLP_INSECURE` / `OTEL_EXPORTER_OTLP_TRACES_INSECURE` | `false` | Ustaw `"true"`, aby wyłączyć TLS na bezschematowych punktach końcowych `grpc` ze zmiennych środowiskowych (`OTEL_EXPORTER_OTLP_TRACES_INSECURE` nadpisuje `OTEL_EXPORTER_OTLP_INSECURE`, gdy jest ustawiona). |
| `OTEL_EXPORTER_OTLP_COMPRESSION` / `OTEL_EXPORTER_OTLP_TRACES_COMPRESSION` | nieustawiona | Kompresja ładunku (`"gzip"`, `"zstd"` lub `"none"`). |
| `OTEL_EXPORTER_OTLP_TIMEOUT` / `OTEL_EXPORTER_OTLP_TRACES_TIMEOUT` | `10000` | Limit czasu żądania eksportu OTLP HTTP lub gRPC w milisekundach. |
| `OTEL_SERVICE_NAME` | nieustawiona | Ustawia `service.name`, gdy `otel.service_name` nie jest ustawione. |
| `OTEL_RESOURCE_ATTRIBUTES` | nieustawiona | Rozdzielone przecinkami atrybuty zasobu `key=value`, takie jak `deployment.environment.name=production`. |
| `OTEL_TRACES_SAMPLER` | `"parentbased_always_on"` | Dokładna nazwa samplera z rozróżnianiem wielkości liter: `always_on`, `always_off`, `traceidratio`, `parentbased_always_on`, `parentbased_always_off` lub `parentbased_traceidratio`. |
| `OTEL_TRACES_SAMPLER_ARG` | `1.0` | Prawdopodobieństwo próbkowania (`0.0` do `1.0`) dla `traceidratio` i `parentbased_traceidratio`. |
| `OTEL_BSP_SCHEDULE_DELAY` | `5000` | Maksymalne opóźnienie w milisekundach przed eksportem partii. |
| `OTEL_BSP_MAX_QUEUE_SIZE` | `2048` | Maksymalna liczba spanów kolejkowanych w pamięci, zanim `BatchSpanProcessor` odrzuci nowe spany. |
| `OTEL_BSP_MAX_EXPORT_BATCH_SIZE` | `512` | Maksymalna liczba spanów wysyłanych w jednej partii eksportu (ograniczona do `OTEL_BSP_MAX_QUEUE_SIZE`). |
| `OTEL_BSP_EXPORT_TIMEOUT` | `30000` | Termin ważności eksportu w procesorze partii w milisekundach. |
| `OTEL_BSP_MAX_CONCURRENT_EXPORTS` | `1` | Maksymalna liczba równoległych asynchronicznych zadań eksportu w `BatchSpanProcessor`. |
| `OTEL_SPAN_ATTRIBUTE_COUNT_LIMIT` | `128` | Maksymalna liczba atrybutów rejestrowanych na każdym spanie HTTP lub gRPC po stronie hosta. |
| `OTEL_SPAN_EVENT_COUNT_LIMIT` | `128` | Maksymalna liczba zdarzeń rejestrowanych na każdym spanie po stronie hosta. |
| `OTEL_SPAN_LINK_COUNT_LIMIT` | `128` | Maksymalna liczba powiązań (links) rejestrowanych na każdym spanie po stronie hosta. |

Ustawiaj zmienne `OTEL_*` w środowisku procesu serwera przed uruchomieniem `rapira serve`. Nie umieszczaj ich w `[http.pool.env]` ani `[grpc.pool.env]`, ponieważ środowisko uruchomieniowe hosta odczytuje je przed startem pul workerów:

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

### Próbkowanie śladów {#sampling}

Ustaw `OTEL_TRACES_SAMPLER` w środowisku serwera, aby kontrolować, które żądania Rapira rejestruje i eksportuje. Gdy zmienna nie jest ustawiona lub ma nierozpoznaną wartość, OpenTelemetry Rust SDK `0.33.1` używa domyślnie `parentbased_always_on`.

| Sampler | Przychodzący `traceparent` | Żądania główne (bez `traceparent`) | Zachowanie |
| --- | --- | --- | --- |
| `parentbased_always_on` (domyślny) | Podąża za `-01` lub `-00` | Próbkuje `100%` | Rejestruje próbkowane ślady i zapisuje `-01` lub `-00` w wychodzącym `traceparent`. |
| `parentbased_always_off` | Podąża za `-01` lub `-00` | Rejestruje `0%` | Rejestruje tylko żądania przychodzące z próbkowanym (`-01`) zdalnym rodzicem. |
| `parentbased_traceidratio` | Podąża za `-01` lub `-00` | Próbkuje ułamek `OTEL_TRACES_SAMPLER_ARG` | Próbkuje stały ułamek żądań głównych (na przykład `0.1` dla `10%`). |
| `always_on` | Ignoruje flagę rodzica | Próbkuje `100%` | Rejestruje i eksportuje `100%` spanów oraz zapisuje `-01`, nawet gdy przychodzący nagłówek ma `-00`. |
| `always_off` | Ignoruje flagę rodzica | Rejestruje `0%` | Pomija atrybuty spana i eksport OTLP, ale nadal generuje identyfikatory i zapisuje `-00` w wychodzącym `traceparent`. |
| `traceidratio` | Ignoruje flagę rodzica | Próbkuje ułamek `OTEL_TRACES_SAMPLER_ARG` | Próbkuje stały ułamek wszystkich żądań według ID śladu niezależnie od przychodzącej flagi rodzica. |

Tryb `always_on` generuje największe obciążenie CPU i eksportu OTLP, ponieważ Rapira rejestruje i eksportuje każdy span. Tryb `always_off` nie rejestruje żadnych spanów hosta (`RapiraSpanExporter` z `ParentBased` odrzuca niepróbkowanych rodziców, natomiast bezpośrednie wywołania `Rapira\OpenTelemetry\export_span()` omijają próbkowanie hosta), więc produkcyjne próbkowanie proporcjonalne, takie jak `parentbased_traceidratio` z `OTEL_TRACES_SAMPLER_ARG=0.1`, utrzymuje narzut między tymi dwiema granicami. Gdy `OTEL_TRACES_SAMPLER_ARG` nie jest ustawiona lub jest nieprawidłowa, samplery proporcjonalne wracają do `1.0` (`100%`).

## Dostawcy observability {#providers}

Skonfiguruj natywny eksporter OTLP Rapiry zamiast ładować rozszerzenia `.so` dostawców dla PHP, takie jak `newrelic.so` lub `ddtrace.so`. Pojedynczy `BatchSpanProcessor` po stronie hosta wysyła partie asynchronicznie w środowisku I/O serwera. Takie rozwiązanie eliminuje narzut pamięciowy rozszerzeń przypadający na każdego workera i zapobiega blokującym operacjom I/O do kolektora wewnątrz wątków workerów PHP.

> [!TIP]
> Przekazuj klucze API w `OTEL_EXPORTER_OTLP_HEADERS` lub `OTEL_EXPORTER_OTLP_TRACES_HEADERS` ze swojego menedżera sekretów zamiast zapisywać sekrety w `rapira.toml`.

### OpenTelemetry Collector {#provider-otel-collector}

Skieruj Rapirę do lokalnego lub pomocniczego (sidecar) kolektora OpenTelemetry Collector przez `http/protobuf` (port `4318`) lub `grpc` (port `4317`):

```toml
[otel]
endpoint = "http://127.0.0.1:4318"
protocol = "http/protobuf"
service_name = "my-php-app"
```

Dla `grpc` po zwykłym TCP ustaw `endpoint = "http://127.0.0.1:4317"` oraz `protocol = "grpc"`. OpenTelemetry Collector `v0.104.0` i nowsze wersje domyślnie wiążą adres `localhost`. Gdy uruchamiasz Collector w innym kontenerze lub podzie, skonfiguruj jego odbiornik `otlp`, aby wiązał `0.0.0.0:4318` lub `0.0.0.0:4317`.

### New Relic {#provider-new-relic}

New Relic przyjmuje OTLP przez HTTPS pod adresem `https://otlp.nr-data.net` (US) lub `https://otlp.eu01.nr-data.net` (EU) z nagłówkiem `api-key`. Przez publiczny internet używaj `http/protobuf`, albo `grpc` na porcie `443` lub `4317`:

```toml
[otel]
endpoint = "https://otlp.nr-data.net"
protocol = "http/protobuf"
service_name = "my-php-app"

# Lub umieść api-key w OTEL_EXPORTER_OTLP_HEADERS zamiast w [otel.headers].
# [otel.headers]
# api-key = "<NEW_RELIC_LICENSE_KEY>"
```

Uruchom serwer z kluczem New Relic Ingest License w `OTEL_EXPORTER_OTLP_HEADERS`:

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

Jeśli konfigurujesz `OTEL_EXPORTER_OTLP_TRACES_ENDPOINT` bez `[otel].endpoint`, dołącz `/v1/traces` (na przykład `https://otlp.nr-data.net/v1/traces`).

### Datadog {#provider-datadog}

Wysyłaj ślady OTLP do lokalnego agenta Datadog Agent (skonfigurowanego przez `otlp_config.receiver.protocols` w `datadog.yaml`) przez `http/protobuf` (`http://127.0.0.1:4318`) lub `grpc` (`http://127.0.0.1:4317`).

Bezpośrednie przyjmowanie OTLP w Datadog obsługuje wyłącznie `http/protobuf` i `http/json` (bez `grpc`). Skonfiguruj adres URL swojej witryny Datadog i przekaż nagłówek `dd-api-key`:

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

Użyj bazowego adresu URL dla swojej witryny Datadog: `https://otlp.datadoghq.com` (US1), `https://otlp.us3.datadoghq.com` (US3), `https://otlp.us5.datadoghq.com` (US5), `https://otlp.datadoghq.eu` (EU1) lub `https://otlp.ap1.datadoghq.com` (AP1). Dodaj `,compute_stats=true` do `OTEL_EXPORTER_OTLP_HEADERS` (na przykład `OTEL_EXPORTER_OTLP_HEADERS="dd-api-key=<DATADOG_API_KEY>,compute_stats=true"`), jeśli chcesz, aby bezpośredni punkt przyjmowania Datadog obliczał metryki ze śladów.

### Honeycomb {#provider-honeycomb}

Honeycomb przyjmuje `http/protobuf` lub `grpc` pod adresem `https://api.honeycomb.io` (US) lub `https://api.eu1.honeycomb.io` (EU) z nagłówkiem `x-honeycomb-team`:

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

Nowoczesne środowiska Honeycomb Environments kierują ślady na podstawie `service.name`. Dla `grpc` ustaw `endpoint = "https://api.honeycomb.io:443"` oraz `protocol = "grpc"`. Konta Classic wymagają dodatkowo nagłówka `x-honeycomb-dataset`.

### Grafana Cloud i Tempo {#provider-grafana-cloud}

Bezpośrednia brama OTLP w Grafana Cloud przyjmuje `http/protobuf` przez HTTPS (przy eksporcie przez `grpc` uruchom lokalnie Grafana Alloy lub OpenTelemetry Collector). Rapira dopisuje `/v1/traces` do `otel.endpoint` tylko wtedy, gdy ścieżka URL jest pusta lub wynosi `/`. W `rapira.toml` podaj `/v1/traces` po `/otlp`:

```toml
[otel]
endpoint = "https://otlp-gateway-prod-us-central-0.grafana.net/otlp/v1/traces"
protocol = "http/protobuf"
service_name = "my-php-app"
```

Zastąp `prod-us-central-0` regionem swojego stosu Grafana Cloud. Przekaż `Basic%20<base64(instance_id:api_token)>` w `OTEL_EXPORTER_OTLP_HEADERS`:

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

Jeśli pominiesz `otel.endpoint` i ustawisz `OTEL_EXPORTER_OTLP_ENDPOINT` na `https://otlp-gateway-prod-us-central-0.grafana.net/otlp`, eksporter automatycznie dopisze `/v1/traces`. W przypadku samodzielnie hostowanego Tempo skieruj `endpoint` na nasłuch OTLP Twojego Tempo lub kolektora (`4318` dla HTTP lub `4317` dla gRPC).

### Jaeger {#provider-jaeger}

Jaeger v2 natywnie odbiera OTLP na porcie `4318` (`http/protobuf` lub `http/json`) oraz porcie `4317` (`grpc`):

```toml
[otel]
endpoint = "http://127.0.0.1:4317"
protocol = "grpc"
service_name = "my-php-app"
```

## Spany serwera hosta i propagacja kontekstu W3C {#host-spans}

Gdy OpenTelemetry jest włączone, Rapira wyodrębnia przychodzące nagłówki W3C `traceparent` i `tracestate`. Host rozpoczyna span `SpanKind::Server` w zakresie `rapira` (Semantic Conventions `1.42.0`).

Przed wywołaniem PHP Rapira zastępuje każdy przychodzący nagłówek `traceparent` kontekstem aktywnego spanu hosta (`00-<trace_id>-<host_span_id>-01`, gdy jest próbkowany, lub `-00`, gdy nie jest próbkowany). Nagłówki `tracestate` i `baggage` klienta przechodzą bez zmian. Żądania nieobjęte próbkowaniem pomijają rejestrowanie atrybutów spanu i eksport, ale nadal przekazują dalej nagłówek `traceparent` z sufiksem `-00`. Gdy OpenTelemetry jest wyłączone, nagłówki klienta trafiają do PHP w nienaruszonej postaci.

Odczytuj propagowane nagłówki w PHP zależnie od trybu puli:

| Protokół / Tryb | `traceparent` | `tracestate` / `baggage` |
| --- | --- | --- |
| HTTP Classic i Worker | `$_SERVER['HTTP_TRACEPARENT']` | `$_SERVER['HTTP_TRACESTATE']`, `$_SERVER['HTTP_BAGGAGE']` |
| HTTP Dispatcher | `$exchange->getRequest()->headers['traceparent'][0]` | `$exchange->getRequest()->headers['tracestate']`, `$exchange->getRequest()->headers['baggage']` |
| gRPC / gRPC-Web / Connect | `$call->getContext()->metadata->values('traceparent')[0]` | `$call->getContext()->metadata->values('tracestate')`, `$call->getContext()->metadata->values('baggage')` |

### Spany serwera HTTP {#http-spans}

Rapira tworzy span serwera dla każdego sparsowanego żądania HTTP, w tym dla odpowiedzi `[http.static]` oraz odrzuceń po stronie hosta o kodach `400`, `408`, `413`, `500`, `502` i `503`. Rapira nie śledzi nieparsowalnych bajtów sieciowych odrzuconych przed parsowaniem HTTP ani żądań `[observability]` (`/metrics`, `/livez`, `/readyz`).

Nazwą spanu jest kanoniczna metoda HTTP (`GET`, `HEAD`, `POST`, `PUT`, `DELETE`, `CONNECT`, `OPTIONS`, `TRACE`, `PATCH` lub `QUERY`), albo `"HTTP"` dla każdej innej metody. Rejestrowane atrybuty obejmują `http.request.method`, `http.request.method_original` (dla metod niekanonicznych), `http.response.status_code`, `url.scheme`, `url.path`, `url.query` oraz `network.protocol.version`. Rapira rejestruje także `server.address`, `server.port`, `client.address`, `client.port` (pomijane dla gniazd Unix) oraz `user_agent.original`. Rapira eksportuje `url.query` dosłownie, bez maskowania ani przełącznika wyłączającego, więc trzymaj sekrety poza ciągami zapytania lub oczyszczaj je w OpenTelemetry Collectorze.

Odpowiedzi ze statusem od `500` do `599` ustawiają `error.type` na tekstową wartość statusu i oznaczają span jako `Error`. Odpowiedzi od `100` do `499` pozostawiają status spanu jako `Unset`. Błędy połączenia, strumienia i zapisu kończą span ze statusem `Error` i atrybutem `error.type` ustawionym na `stream_aborted`, `write_timeout`, `response_write_error`, `connection_replaced`, `connection_closed` lub `client_disconnected`.

### Spany serwera gRPC, gRPC-Web i Connect {#grpc-spans}

Rapira tworzy span serwera dla każdego wywołania unarnego i strumieniowego z serwera przekazanego do PHP. Rapira nie śledzi `grpc.health.v1.Health`, refleksji (`grpc.reflection.v1` i `v1alpha`), nieznanych ścieżek, odrzuceń przez interceptory (takich jak `[grpc.auth]`) ani nieobsługiwanych wywołań strumieniowych.

Nazwą spanu jest `rpc.method` bez początkowego ukośnika (na przykład `example.v1.Echo/Echo`). Rejestrowane atrybuty to `rpc.system.name` (`"grpc"` dla gRPC i gRPC-Web, `"connectrpc"` dla Connect), `rpc.method` oraz `rpc.response.status_code`. Przy użyciu TCP Rapira rejestruje również `server.address`, `server.port`, `client.address` i `client.port`.

Kody błędów `Unknown`, `DeadlineExceeded`, `Unimplemented`, `Internal`, `Unavailable` i `DataLoss` ustawiają `error.type` oraz oznaczają status spanu jako `Error`. `OK` oraz kody błędów po stronie klienta (`Canceled`, `InvalidArgument`, `NotFound`, `AlreadyExists`, `PermissionDenied`, `ResourceExhausted`, `FailedPrecondition`, `Aborted`, `OutOfRange`, `Unauthenticated`) pozostawiają status spanu jako `Unset`. Gdy klient rozłączy się przed zakończeniem, Rapira kończy span kodem `DEADLINE_EXCEEDED` (status `Error`), jeśli upłynął termin ważności wywołania, albo `CANCELLED` (`Unset`) w przeciwnym razie.

## Eksportowanie spanów PHP {#php-api}

Zainstaluj [`rapira/opentelemetry`](https://github.com/rapira-rs/sdk-php), aby połączyć oficjalne SDK OpenTelemetry dla PHP (`open-telemetry/sdk`) z procesorem `BatchSpanProcessor` po stronie hosta:

```bash
composer require rapira/opentelemetry
```

Aby konfigurować SDK OpenTelemetry dla PHP automatycznie przez zmienne środowiskowe, włącz automatyczne ładowanie SDK w sekcji `[http.pool.env]` lub `[grpc.pool.env]` w `rapira.toml`:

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

Workery dziedziczą środowisko `OTEL_*` hosta. Przypnij `OTEL_TRACES_EXPORTER = "rapira"`, aby SDK nie wysyłało spanów bezpośrednio przez OTLP z pominięciem hosta. Przypnij `OTEL_PROPAGATORS = "tracecontext,baggage"`, aby PHP czytało nagłówek `traceparent` z hosta zamiast `none`, `b3` lub `jaeger`. Przypnij `OTEL_TRACES_SAMPLER = "parentbased_always_on"`, aby hostowy próbnik `traceidratio` nie próbkował śladów PHP po raz drugi. Zmienne `OTEL_SERVICE_NAME` i `OTEL_RESOURCE_ATTRIBUTES` nie mają efektu w PHP, ponieważ `Resource` należy do hosta. `OTEL_SDK_DISABLED=true` wyłącza śledzenie również w PHP, a limity spanów i atrybutów (`OTEL_SPAN_*`, `OTEL_ATTRIBUTE_*`) można bezpiecznie dziedziczyć.

Zmienne `[*.pool.env]` działają wyłącznie wewnątrz workerów PHP i nie nadpisują `OTEL_TRACES_EXPORTER` w procesie hosta Rusta. Automatyczne ładowanie SDK inicjalizuje wyłącznie OpenTelemetry SDK. Aby uzyskiwać automatyczne spany frameworka lub bazy danych, zainstaluj rozszerzenie ZTS `opentelemetry` (zobacz [Rozszerzenia PHP](/pl/docs/php-extensions/)) oraz pasujące pakiety `open-telemetry/opentelemetry-auto-*`.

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

Gdy instrumentujesz aplikację bezpośrednio, użyj `SimpleSpanProcessor` z `RapiraSpanExporter` oraz `ParentBased`. Pobieraj kontekst przychodzący przez `HeadersGetter::instance()`, który obsługuje `$_SERVER` (Classic i Worker), `$exchange->getRequest()->headers` (HTTP Dispatcher), tablice nagłówków PSR-7 oraz `$call->getContext()->metadata` (gRPC):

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

// Przekaż $_SERVER (Classic/Worker), $exchange->getRequest()->headers (HTTP Dispatcher)
// lub $call->getContext()->metadata (gRPC / gRPC-Web / Connect).
$parent = TraceContextPropagator::getInstance()->extract($_SERVER, HeadersGetter::instance());

$span = $tracer->spanBuilder('app.checkout')
    ->setParent($parent)
    ->setSpanKind(SpanKind::KIND_INTERNAL)
    ->setAttribute('order.id', 'ord-42')
    ->setAttribute('tags', ['fast', 'eu'])
    ->startSpan();
$scope = $span->activate();
try {
    // Wykonaj tutaj logikę aplikacji.
    $span->addEvent('payment.authorized', ['provider' => 'stripe']);
} finally {
    $scope->detach();
    $span->end();
}
```

Po stronie PHP samplery `parentbased_always_on`, `parentbased_always_off` i `parentbased_traceidratio` podążają za flagą `-01` lub `-00` w nagłówku `traceparent`. Zawsze używaj `SimpleSpanProcessor` (`OTEL_PHP_TRACES_PROCESSOR=simple`), ponieważ host Rapira grupuje już spany ze wszystkich wątków workerów.

### Niskopoziomowe API środowiska uruchomieniowego {#php-low-level-api}

Pod warstwą `RapiraSpanExporter` wbudowane API `Rapira\OpenTelemetry` udostępnia jedną funkcję oraz siedem typów wartości `readonly` i typów wyliczeniowych:

| Symbol | Sygnatura / Przypadki |
| --- | --- |
| `Rapira\OpenTelemetry\export_span` | `export_span(Trace\Span $span): void` |
| `Rapira\OpenTelemetry\Scope` | `new Scope(string $name, ?string $version = null, ?string $schemaUrl = null, array $attributes = [])` |
| `Rapira\OpenTelemetry\Trace\Span` | `new Span(string $traceId, string $spanId, ?string $parentSpanId, string $name, SpanKind $kind, int $startTime, int $endTime, Scope $scope, Status $status = new Status(), array $attributes = [], array $events = [], array $links = [], bool $parentIsRemote = false, string $traceState = '', int $droppedAttributesCount = 0, int $droppedEventsCount = 0, int $droppedLinksCount = 0)` |
| `Rapira\OpenTelemetry\Trace\SpanKind` | `Internal`, `Server`, `Client`, `Producer`, `Consumer` |
| `Rapira\OpenTelemetry\Trace\Status` | `new Status(StatusCode $code = StatusCode::Unset, string $description = '')` |
| `Rapira\OpenTelemetry\Trace\StatusCode` | `Unset`, `Ok`, `Error` |
| `Rapira\OpenTelemetry\Trace\Event` | `new Event(string $name, int $time, array $attributes = [], int $droppedAttributesCount = 0)` |
| `Rapira\OpenTelemetry\Trace\Link` | `new Link(string $traceId, string $spanId, int $traceFlags = 0, bool $isRemote = false, string $traceState = '', array $attributes = [], int $droppedAttributesCount = 0)` |

Host egzekwuje następujące reguły podczas normalizacji i kolejkowania spanów PHP:

- **Znaczniki czasu:** `$startTime`, `$endTime` i `Event::$time` używają całkowitych nanosekund od epoki Uniksa. Wartości ujemne są obcinane do `0`.
- **Walidacja identyfikatorów:** `$traceId` wymaga 32 małych cyfr szesnastkowych, a `$spanId` wymaga 16 małych cyfr szesnastkowych, w obu przypadkach niezerowych. Nieprawidłowe lub złożone z samych zer identyfikatory odrzucają span, zapisują ostrzeżenie w celu `otel` i zwiększają licznik `rapira_otel_spans_dropped_total`. Nieprawidłowy lub złożony z samych zer `$parentSpanId` zapisuje ostrzeżenie i zamienia span w span główny. Nieprawidłowe identyfikatory `Link` odrzucają wyłącznie to powiązanie (identyfikatory złożone z samych zer są dozwolone).
- **Próbkowanie i limity:** `export_span()` wysyła spany bezpośrednio z flagą próbkowania (`0x01`), z pominięciem samplerów hosta oraz `OTEL_SPAN_*_COUNT_LIMIT`. `RapiraSpanExporter` i `ParentBased` automatycznie odfiltrowują niepróbkowane ślady przed wywołaniem `export_span()`. Rapira eksportuje `Status::$description` tylko wtedy, gdy `$code === StatusCode::Error`.
- **Brak blokowania i brak wyjątków:** niezgodność typów w konstruktorach PHP lub w `export_span()` rzuca `\TypeError`. Dla dowolnego obiektu `Span` funkcja `export_span()` nigdy nie blokuje i nigdy nie rzuca wyjątków. Gdy OpenTelemetry jest wyłączone, wraca bez wykonania żadnej operacji. Gdy kolejka partii jest pełna, odrzuca span i zwiększa `rapira_otel_spans_dropped_total`.
- **Atrybuty:** jednorodne listy indeksowane od `0` zawierające `bool`, `int`, `float` (w tym mieszane `int` i `float`) albo `string` są eksportowane jako natywne tablice OTLP. Tablice asocjacyjne, rzadkie, zagnieżdżone lub mieszane są kodowane jako ciągi JSON (`NAN`, `INF` oraz `-INF` stają się ciągami znaków). Ustawienie wartości atrybutu na `null` usuwa każdy wcześniejszy klucz o tej samej znormalizowanej nazwie bez zwiększania `droppedAttributesCount`. Obiekty, zasoby (resources), tablice cykliczne, tablice zagnieżdżone powyżej głębokości 63 oraz grafy przekraczające 65 536 węzłów powodują odrzucenie tego atrybutu i zwiększenie `droppedAttributesCount`. Nieprawidłowe bajty UTF-8 są zamieniane na `U+FFFD`.

Dodaj [`rapira_otel.stub.php`](https://github.com/rapira-rs/rapira/blob/main/crates/sapi/rapira_otel.stub.php) oraz [`rapira.stub.php`](https://github.com/rapira-rs/rapira/blob/main/crates/sapi/rapira.stub.php) do swojego projektu, aby uzyskać podpowiedzi w IDE.

## Monitorowanie, logowanie i zamykanie {#monitoring}

- **Metryka odrzuconych spanów:** gdy włączone są zarówno `[observability.metrics]`, jak i OpenTelemetry, `/metrics` udostępnia licznik `rapira_otel_spans_dropped_total` (bez etykiet). Zlicza on spany PHP odrzucone z powodu nieprawidłowych identyfikatorów oraz próbkowane spany hosta lub PHP odrzucone po zapełnieniu ograniczonej kolejki `BatchSpanProcessor`. Zobacz [Metryki i kontrole stanu](/pl/docs/observability/).
- **Cel logowania:** ostrzeżenia OpenTelemetry (nieprawidłowe identyfikatory spanów PHP oraz przekroczenia czasu opróżniania bufora przy zamykaniu) logują się pod celem `otel` na poziomie `warn`. Zobacz [Logi](/pl/docs/logging/#per-target-overrides).
- **Opróżnianie przy zamykaniu:** po zatrzymaniu workerów PHP Rapira wysyła spany z kolejki, w tym ostatnią niepełną partię. Jeśli kolejka jest pełna, tylko wątek zamykający serwer czeka na wolne miejsce. Rapira czeka na zakończenie wszystkich trwających eksportów do upływu limitu czasu zatrzymania serwera. Limit `[server].stop_timeout_secs` (domyślnie `30` sekund) obejmuje czas wygaszania połączeń. Jeśli limit upłynie podczas wygaszania połączeń, Rapira kończy działanie bez oczekiwania na eksporty.

> [!TIP]
> Ustaw `OTEL_TRACES_SAMPLER=parentbased_traceidratio` oraz `OTEL_TRACES_SAMPLER_ARG=0.1` w usługach produkcyjnych o dużym ruchu. Próbkowanie zmniejsza ryzyko odrzucenia spanów z powodu pełnej kolejki; monitoruj `rapira_otel_spans_dropped_total` pod ścieżką `/metrics`.

<section class="faq-section">
<details class="faq-item">
<summary>Czy Rapira eksportuje metryki lub logi OpenTelemetry przez OTLP?</summary>
<div class="faq-answer">

Nie. Rapira eksportuje przez OTLP wyłącznie ślady rozproszone. Użyj `[observability.metrics]` dla metryk Prometheus oraz `[log]` dla logów na stderr.

</div>
</details>
<details class="faq-item">
<summary>Czy przeładowanie Rapiry sygnałem SIGUSR2 lub SIGHUP przeładowuje konfigurację [otel]?</summary>
<div class="faq-answer">

Nie. Sygnały przeładowania poddają recyklingowi wyłącznie workery PHP. Zrestartuj Rapirę po zmianie `[otel]` w `rapira.toml` lub zmiennych środowiskowych `OTEL_*`.

</div>
</details>
<details class="faq-item">
<summary>Dlaczego Grafana Cloud zwraca 404 po skonfigurowaniu w [otel].endpoint?</summary>
<div class="faq-answer">

Rapira dopisuje `/v1/traces` do `otel.endpoint` tylko wtedy, gdy ścieżka URL jest pusta lub wynosi `/`. Ponieważ Grafana Cloud używa `/otlp`, ustaw `endpoint = "https://otlp-gateway-prod-<region>.grafana.net/otlp/v1/traces"` w `rapira.toml` albo użyj `OTEL_EXPORTER_OTLP_ENDPOINT` bez `otel.endpoint`.

</div>
</details>
</section>
