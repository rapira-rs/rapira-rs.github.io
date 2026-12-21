---
title: Wydania
description: "Najważniejsze informacje o wydaniach, zmiany niezgodne wstecz, przewodniki aktualizacji i przykłady dla wydań Rapiry."
---

Otwórz stronę [Pobierz](/pl/download/), aby uzyskać pliki binarne, pakiety oraz sumy kontrolne SHA-256 dla Linuksa, macOS i Windowsa.

## v0.12.0 {#v0-12-0}

Rapira v0.12.0 dodaje natywny magazyn klucz-wartość ze sterownikami w pamięci i Redis/Valkey, współdzielony asynchroniczny uchwyt `Rapira\Future` oraz podpolecenie CLI `rapira php`. Dodaje też strumieniowanie `flush()` w trybach Classic i Worker, kompilacje wydawnicze Linux `x86_64` i `arm64` z PGO, wieloarchitekturowe obrazy Docker Alpine musl z poświadczeniem pochodzenia SLSA, bezpośrednie serwowanie plików statycznych zgodne z RFC 9110 oraz podnoszenie `RLIMIT_NOFILE` przy starcie.

### Magazyn klucz-wartość, `Rapira\Future` i limity czasu na uchwyt {#v0-12-0-kv icon="layers" badge="major"}

Konfiguruj nazwane magazyny w sekcji `[kv.<name>]` pliku `rapira.toml` za pomocą wbudowanych sterowników `memory` lub `redis` (standalone, Cluster i Sentinel) i korzystaj z nich w trybach Classic, Worker lub Dispatcher przez `\Rapira\Kv\get_client()`. Każda operacja magazynu zwraca `\Rapira\Future` (`isComplete()` i `await()`), a `KvStorage::withTimeout(?int $timeout)` ogranicza czas operacji od chwili wywołania przez połączenie, ponowne połączenie i odpowiedź. Zobacz [Magazyn klucz-wartość](/pl/docs/kv/) oraz [Sekcja `[kv]`](/pl/docs/configuration/#kv).

### Wbudowane podpolecenie CLI `rapira php` {#v0-12-0-cli icon="package" badge="major"}

Uruchamiaj samodzielne skrypty CLI poleceniem `rapira php [-c PATH] [-n] [-d KEY=VAL] <SCRIPT> [ARGS...]` w trybie klasycznym (`PHP_SAPI === "cli"`) ze standardowymi domyślnymi ustawieniami INI dla CLI i bez klas wtyczek serwerowych. Zobacz [Uruchamianie poleceń PHP CLI](/pl/docs/cli/#php-cli).

### Strumieniowanie wyjścia przez `flush()` w trybach Classic i Worker {#v0-12-0-flush icon="stream"}

Wywołanie `\flush()` w trybie Classic lub Worker wysyła nagłówki i przesyła dane porcjami z łączeniem zapisów do 64 KiB, egzekwowaniem `Content-Length` i obsługą przerwania przy rozłączeniu klienta, zachowując bezkopiowe buforowanie dla odpowiedzi bez `flush()`. Zobacz [Transmisja odpowiedzi](/pl/docs/http/#response-transmission) oraz [Strumieniowanie i duże odpowiedzi](/pl/docs/classic/#large-responses).

### Kompilacje Linux z PGO, obrazy Alpine musl i poświadczenia SLSA {#v0-12-0-packages icon="bolt"}

Pliki binarne dla Linuksa `x86_64` i `arm64` (dynamiczne i statyczne) oraz obrazy Docker Debian Trixie/Distroless są teraz budowane z natywną optymalizacją Profile-Guided Optimization. Wieloarchitekturowe obrazy (`amd64` i `arm64`) Alpine musl (`php8.4-alpine`, `php8.5-alpine`, `php8.6-alpine`) dołączają do Debian Trixie i Distroless dzięki Docker Bake, z podpisanymi poświadczeniami pochodzenia SLSA v1.0 publikowanymi w GHCR. Zobacz [Docker](/pl/docs/intro/installation/#docker) i [Weryfikacja sum kontrolnych](/pl/docs/intro/installation/#verifying-checksums).

### Usprawnienia runtime, HTTP, plików statycznych, gRPC i OpenTelemetry {#v0-12-0-fixes icon="package"}

- **Podnoszenie `RLIMIT_NOFILE` przy starcie i logowanie `EMFILE`:** Podnosi miękki limit deskryptorów plików do `min(rlim_max, 524288)` przy starcie na systemach Unix bez obniżania wyższych limitów i loguje wyczerpanie `EMFILE`/`ENFILE` w `accept` na poziomie `error` z ograniczaniem częstotliwości.
- **Bezpośrednie serwowanie plików statycznych zgodne z RFC 9110:** Zastępuje `tower-http::ServeDir` bezpośrednim serwowaniem, silnymi ETagami z hashu zawartości, buforami zakresów bajtów wielokrotnego użytku i walidacją wybranej odpowiedzi.
- **Utwardzenie HTTP, przesyłania plików i gRPC:** Zachowuje pliki tymczasowe spool do zakończenia wymiany w trybie Dispatcher, przetwarza multipart wsadowo (`+274%` przepustowości wsadowej), odrzuca powtórzone parametry multipart, obsługuje przesunięcia multipart powyżej 4 GiB, dopuszcza 5-bajtowy nagłówek ramki gRPC w ramach limitu wiadomości 4 MiB oraz egzekwuje limity czasu aż do zakodowania odpowiedzi.
- **Pliki PID, gniazda Unix, VFS i OpenTelemetry:** Blokuje pliki PID i serializuje uruchamianie gniazd Unix, izoluje kursory `php://input` na uchwyt, wyrównuje `glob()` w VFS `/app` i usuwa `php_strlcat` dla zgodności z glibc 2.38+, kończy oczekujące eksporty spanów OTLP w ramach limitu zatrzymania oraz przełącza TLS w `rustls` z `ring` na `aws-lc-rs`.

## v0.11.0 {#v0-11-0}

Rapira v0.11.0 dodaje natywne śledzenie OpenTelemetry z eksportem spanów z PHP oraz pozwala każdemu wątkowi workera dyspozytora HTTP lub gRPC obsługiwać do 128 współbieżnych jednostek z PHP Fibers. Usuwa również wsparcie dla niewspółbieżnego wątkowo (NTS) PHP, usuwa Onigurumę (`--disable-mbregex`), przyjmuje standard C23, ogranicza pamięć dekodowania Connect JSON i przyspiesza chybienia pamięci podręcznej plików statycznych.

### Zmiany niezgodne wstecz i aktualizacja {#v0-11-0-breaking-changes icon="warning" badge="breaking"}

#### 1. Wymagane ZTS PHP (usunięto NTS) {icon="warning"}

Rapira usuwa ścieżki awaryjne NTS PHP oraz cele kompilacji NTS. Własne kompilacje muszą linkować bezpieczne wątkowo (ZTS) PHP z `--enable-zts --disable-zend-signals` i odrzucają nagłówki NTS w czasie kompilacji. Zobacz [Budowanie ze źródeł](/pl/docs/intro/build-from-source/) oraz [Instalacja](/pl/docs/intro/installation/).

#### 2. Usunięto `mbregex` i Onigurumę {icon="warning"}

Archiwa wydań dla Linuksa i macOS, flagi kompilacji PHP oraz obrazy Docker dla PHP 8.6 budują `mbstring` z `--disable-mbregex` i pomijają Onigurumę. Zastąp wywołania `mb_ereg*()` i `mb_split()` funkcjami PCRE z modyfikatorem `/u` po uprzedniej konwersji ciągów spoza UTF-8 na UTF-8. Zobacz [Instalacja](/pl/docs/intro/installation/).

#### 3. Kompilator C23 i `libclang` 18 wymagane do kompilacji ze źródeł {icon="warning"}

Źródła C SAPI oraz Bindgen przekazują teraz `-std=gnu23`. Kompilacja ze źródeł na Linuksie wymaga GCC 14 lub nowszego (albo Clanga 18 lub nowszego) oraz `libclang` 18 lub nowszego (`LIBCLANG_PATH`, gdy systemowy pakiet `libclang-dev` jest starszy). Zobacz [Budowanie ze źródeł](/pl/docs/intro/build-from-source/).

---

### Natywne śledzenie OpenTelemetry i eksport spanów PHP {#v0-11-0-otel icon="layers" badge="major"}

Rapira dodaje wbudowany eksport śladów OpenTelemetry konfigurowany przez `[otel]` lub standardowe zmienne środowiskowe `OTEL_*` przez OTLP (`http/protobuf`, `http/json` lub `grpc`, z wyłączonym TLS dla gniazd `unix:`). Serwer emituje spany hosta HTTP i gRPC, wyodrębnia i zastępuje przychodzące nagłówki W3C `traceparent` z zachowaniem `tracestate` i `baggage` oraz udostępnia licznik `rapira_otel_spans_dropped_total` pod `/metrics`.

Aplikacje PHP mogą wysyłać spany podrzędne przez [`rapira/opentelemetry`](https://github.com/rapira-rs/sdk-php) lub wbudowane API uruchomieniowe `Rapira\OpenTelemetry\export_span()`. W trybie Worker wywołaj `\OpenTelemetry\API\Globals::tracerProvider()` przed pętlą `handle_request()`, aby funkcja shutdown SDK nie zatrzymała eksportu po pierwszym żądaniu. Zobacz [OpenTelemetry](/pl/docs/opentelemetry/) oraz [Funkcje shutdown](/pl/docs/worker/#shutdown-functions).

### Współbieżne jednostki dyspozytora z PHP Fibers {#v0-11-0-dispatcher icon="bolt" badge="major"}

Każdy wątek workera dyspozytora HTTP i gRPC może utrzymywać jednocześnie do 128 niezakończonych jednostek, pozwalając pętlom zdarzeń na PHP Fibers multipleksować zadania ograniczone przez I/O przez `tryReceive()`. Rapira rezerwuje budżet treści żądania dla każdej jednostki do odczytania danych przez PHP, natychmiast zwalnia bufory treści i multipart po stronie Rusta po memoizacji, przedłuża `max_execution_time` oraz aktywność watchdoga przy zamykaniu współbieżnych jednostek i odzyskuje wyciekłe stosy C Fiberów podczas nieczystego zamykania żądania.

Zobacz [Tryb Dispatcher](/pl/docs/dispatcher/#concurrent-exchanges) oraz [gRPC](/pl/docs/grpc/#concurrent-calls).

### Limity Connect JSON, szybkość plików statycznych i poprawki runtime {#v0-11-0-fixes icon="package"}

- **Precyzja liczb zmiennoprzecinkowych i limity dekodowania Connect JSON:** zachowuje 17-cyfrowe liczby `double` i `FLT_MAX` przez `float_roundtrip` w `serde_json` oraz ogranicza dekodowanie żądań Connect JSON do 32 MiB na pole i głębokości zagnieżdżenia protobuf 100 w jednym przebiegu strumieniowym.
- **Ochrona refleksji `ErrorDetail` i bezpieczeństwo strumieniowania na Fiberach:** blokuje `ReflectionClass::newInstanceWithoutConstructor()` na `ErrorDetail` i uniemożliwia `ServerStreamingCall::respond()` wznowienie generatora działającego już na innym Fiberze.
- **Wydajność chybień plików statycznych:** sprawdza metadane przed kanonizacją ścieżki, pomija blokady zapisu przy chybieniach, wcześnie odrzuca żądania z końcowym ukośnikiem i buforuje kanoniczny katalog główny według `(dev, ino)` oraz TTL.
- **Stabilność VFS i środowiska wykonawczego:** rozwiązuje wiszące dowiązania symboliczne przed sprawdzaniem `open_basedir` w VFS `/app`, ustawia uprawnienia gniazda Unix przed `listen()`, przekazuje zakolejkowane jednostki wolnym workerom podczas blokującego zajętego odbioru i wcześnie przerywa zapisy odpowiedzi po przekroczeniu limitu czasu.

## v0.10.0 {#v0-10-0}

Rapira v0.10.0 przechodzi na jednoprocesowe środowisko uruchomieniowe wątków roboczych ZTS oraz dodaje strumieniowanie z serwera w gRPC i zdalne adresy URL dla zestawów deskryptorów. Dodaje też `rapira pack` z systemem plików VFS `/app` w pamięci, wbudowane middleware kompresji HTTP, PHP 8.6, statyczne binarki dla Linuksa i obrazy kontenerów Distroless.

### Zmiany niezgodne wstecz i aktualizacja {#v0-10-0-breaking-changes icon="warning" badge="breaking"}

#### 1. Zaktualizuj klucze serwera i puli w `rapira.toml` {icon="warning"}

Rapira odrzuca nieznane klucze podczas startu. Zastosuj te zmiany nazw i usunięcia w `rapira.toml`:

- Zmień nazwę `[supervisor]` na `[server]`.
- Zmień nazwę `process_control_timeout_secs` na `stop_timeout_secs`.
- Zmień nazwę `[http.pool].processes` i `[grpc.pool].processes` na `workers`.
- Usuń `[http.pool].max_memory_mb`, `[grpc.pool].max_memory_mb` oraz `[http].io_threads`.
- Sprawdź względne ścieżki nasłuchu `unix:` w `[http]`, `[grpc]` i `[observability]`. Rozwiązują się teraz względem katalogu `rapira.toml`, a nie bieżącego katalogu roboczego.

Przed (v0.9):

```toml
[supervisor]
pidfile = "/run/rapira.pid"
process_control_timeout_secs = 30

[http]
listen = "127.0.0.1:8000"
io_threads = 2

[http.pool]
entrypoint = "public/index.php"
mode = "worker"
processes = 4
max_memory_mb = 256
```

Po (v0.10):

```toml
[server]
pidfile = "/run/rapira.pid"
stop_timeout_secs = 30

[http]
listen = "127.0.0.1:8000"

[http.pool]
entrypoint = "public/index.php"
mode = "worker"
workers = 4
```

Zobacz [Konfiguracja](/pl/docs/configuration/), aby poznać każdy obsługiwany klucz.

#### 2. Przełącz samodzielnie hostowane kompilacje PHP embed na ZTS i sprawdź wersje OPcache {icon="warning"}

Jeden proces serwera uruchamia teraz workery PHP jako [wątki](/pl/docs/process-model/). Pliki binarne wydań, pakiety i obrazy kontenerów dostarczają PHP bezpieczne wątkowo (ZTS).

- Podczas budowania ze źródeł na Linuksie i macOS skonfiguruj PHP z `--enable-zts --disable-zend-signals --enable-embed=shared`. Zobacz [Budowanie ze źródeł](/pl/docs/intro/build-from-source/).
- Własna kompilacja NTS `libphp` na Linuksie lub macOS nadal działa, ale pozwala tylko na jedną pulę i ogranicza `workers` do `1`.

> [!WARNING]
> **Wymaganie OPcache dla wielu workerów**
>
> Uruchamianie więcej niż jednego workera we wszystkich pulach przy włączonym OPcache wymaga PHP **8.4.29**, **8.5.14**, **8.6.1** lub nowszego. W starszych wydaniach poprawkowych ustaw łączną liczbę workerów na `1` albo ustaw `opcache.enable = 0`.

#### 3. Zaktualizuj pliki Dockerfile dla pełnych obrazów ZTS i usunięcia `redis` {icon="warning"}

Tagi `ghcr.io/rapira-rs/rapira` (`php8.4`, `php8.5`, `php8.6`) to teraz kompletne obrazy Debiana Trixie z ZTS zamiast warstwy `scratch` dla `COPY --from`. Bazują na [oficjalnych obrazach PHP](https://hub.docker.com/_/php) (`php:8.4-zts-trixie`, `php:8.5-zts-trixie` i `php:8.6-cli-trixie`). Rapira usunęła także rozszerzenie PHP `redis`, ponieważ `redis` nie jest bezpieczne w PHP ZTS.

Zastąp warstwy `COPY --from` instrukcją `FROM ghcr.io/rapira-rs/rapira:php8.6` lub `FROM ghcr.io/rapira-rs/rapira:php8.6-distroless`:

```dockerfile
FROM ghcr.io/rapira-rs/rapira:php8.6
WORKDIR /app
COPY . /app
CMD ["rapira", "serve", "/app/rapira.toml"]
```

> [!WARNING]
> Zastąp rozszerzenie `redis` klientem w czystym PHP, takim jak Predis, albo zbuduj rozszerzenie bezpieczne dla ZTS. Zobacz [Docker](/pl/docs/intro/installation/#docker) i [Distroless](/pl/docs/intro/installation/#distroless).

#### 4. Usuń wycofane metryki Prometheus {icon="warning"}

Ponieważ workery działają jako wątki w jednym procesie, Rapira usunęła z `/metrics` następujące rodziny metryk dla poszczególnych procesów:

- `rapira_worker_exits_total`
- `rapira_worker_rss_bytes`
- `rapira_worker_pss_bytes`

Usuń te serie z dashboardów Prometheus i reguł alertów. Monitoruj pamięć procesu za pomocą metryk kontenera lub hosta. Zobacz [Metryki i kontrole stanu](/pl/docs/observability/).

#### 5. Nie przechowuj `$call->getResponseMetadata()` po finalizacji wywołania {icon="warning"}

We wtyczce gRPC metoda `$call->getResponseMetadata()` zwraca sam obiekt wywołania (`UnaryCall` lub `ServerStreamingCall`). Nie przechowuj tej wartości zwracanej we właściwości ani w zmiennej statycznej między iteracjami.

```php
$call->getResponseMetadata()->addHeader('x-server', 'rapira');
$call->respond($payload);
```

Zobacz [Metadane](/pl/docs/grpc/#metadata).

#### 6. Waliduj nagłówki `Content-Length` w trybie HTTP Dispatcher {icon="warning"}

`Exchange::writeHead()` rzuca `\ValueError`, jeśli `content-length` powtarza się lub nie jest nieujemną liczbą całkowitą. Usuń duplikaty `Content-Length` przed wywołaniem `writeHead()`. Zobacz [Tryb Dispatcher](/pl/docs/dispatcher/).

---

### Strumieniowanie z serwera w gRPC i zdalne zestawy deskryptorów {#v0-10-0-grpc icon="stream" badge="major"}

Rapira obsługuje wywołania RPC strumieniowe z serwera przez gRPC, binarny gRPC-Web oraz strumieniowy Connect. `GrpcDispatcher::receive()` zwraca `UnaryCall` albo `ServerStreamingCall`.

Zdefiniuj metodę strumieniową z serwera w `proto/echo.proto` i zbuduj zestaw deskryptorów:

```protobuf
syntax = "proto3";

package example.v1;

service Echo {
  rpc Echo(EchoMessage) returns (EchoMessage);
  rpc Watch(EchoMessage) returns (stream EchoMessage);
}

message EchoMessage {
  string text = 1;
}
```

```sh
buf build proto --as-file-descriptor-set -o api.binpb
```

Obsłuż wywołania unarne i strumieniowe z serwera w `grpc.php`, przekazując `\Generator` do `ServerStreamingCall::respond()`:

```php
<?php

use Rapira\Exception\ClosedException;
use Rapira\Exception\WorkDiscardedException;
use Rapira\Grpc\ServerStreamingCall;
use Rapira\Grpc\UnaryCall;

$dispatcher = Rapira\get_dispatcher();

try {
    while (true) {
        $call = $dispatcher->receive();

        try {
            if ($call instanceof ServerStreamingCall) {
                $call->getResponseMetadata()->addHeader('x-stream', '1');
                $call->respond((static function (string $request): \Generator {
                    for ($i = 0; $i < 3; $i++) {
                        yield $request;
                    }
                })($call->getMessage()));
            } elseif ($call instanceof UnaryCall) {
                $call->respond($call->getMessage());
            }
        } catch (WorkDiscardedException) {
            continue;
        }
    }
} catch (ClosedException) {
    return;
}
```

Możesz wczytać `[grpc].descriptor_set` z adresu URL `http://` lub `https://` przy starcie. Interceptor `auth` sprawdza tokeny bearer poprzez porównanie SHA-256 w czasie stałym:

```toml
[grpc]
listen = "127.0.0.1:50051"
descriptor_set = "https://schemas.example.com/echo/v1/api.binpb"
reflection = true
interceptors = ["auth"]

[grpc.auth]
tokens_file = "grpc-tokens"

[grpc.pool]
entrypoint = "grpc.php"
mode = "dispatcher"
workers = 2
```

Przetestuj strumieniowy punkt końcowy za pomocą `grpcurl`:

```sh
grpcurl -plaintext -H 'authorization: Bearer ci.deploy-token' -d '{"text":"hello"}' 127.0.0.1:50051 example.v1.Echo/Watch
```

Zobacz [Wywołania strumieniowe z serwera](/pl/docs/grpc/#server-streaming), [Wczytywanie zestawu deskryptorów z adresu URL](/pl/docs/grpc/#descriptor-set-url) oraz [Uwierzytelnianie](/pl/docs/grpc/#authentication).

### Pakowanie aplikacji przez `rapira pack` i VFS `/app` {#v0-10-0-pack icon="package" badge="major"}

`rapira pack` osadza aplikację PHP, `rapira.toml` oraz opcjonalny `php.ini` w 64-bitowym pliku wykonywalnym `rapira` ELF dla Linuksa lub Mach-O dla macOS.

Spakuj katalog aplikacji, a następnie uruchom wynikowy plik binarny bezpośrednio z pamięci:

```bash
rapira pack . -o dist/my-app --php-ini php.ini
./dist/my-app
```

Połącz [statyczną binarkę dla Linuksa](/pl/docs/intro/installation/#static-linux) z `--base`, aby utworzyć jeden samowystarczalny plik wykonywalny z osadzonym PHP i aplikacją:

```bash
rapira pack . -o dist/my-app --base ./rapira-v0.10.0-php8.6-linux-x86_64-static/bin/rapira
./dist/my-app
```

> [!NOTE]
> **VFS `/app` w pamięci wymaga PHP 8.5 lub nowszego**
>
> W PHP 8.5 i PHP 8.6 spakowany plik wykonywalny montuje pliki tylko do odczytu w pamięci pod `/app` bez rozpakowywania plików. Obsługuje strumienie PHP, `stat`, `glob`, `SplFileInfo`, `SplFileObject`, `opcache.preload`, `open_basedir`, pliki statyczne i `Exchange::sendFile()`.

W PHP 8.4, lub gdy aplikacja wymaga plików na dysku, rozpakuj paczkę jednorazowo za pomocą `--extract-dir` lub `RAPIRA_EXTRACT_DIR`:

```bash
./dist/my-app --extract-dir /var/cache/my-app
```

Zobacz [Pakowanie aplikacji](/pl/docs/packing/), [VFS `/app` w pamięci](/pl/docs/packing/#vfs) oraz [Rozpakowanie na dysk](/pl/docs/packing/#extract-dir).

### Jednoprocesowe środowisko uruchomieniowe ZTS i kontrola pul {#v0-10-0-runtime icon="layers" badge="major"}

v0.10 dodaje [zmienne środowiskowe puli](/pl/docs/configuration/#http-pool-env), zegary wykonywania CPU, opóźnienie po nieudanych rozruchach, [inspekcję żywych obiektów](/pl/docs/worker/#object-inspection) oraz skoordynowane przeładowania OPcache.

Skonfiguruj zmienne środowiskowe puli, pomiar czasu CPU i limity rozruchu w `rapira.toml`:

```toml
[server]
pidfile = "/run/rapira.pid"
stop_timeout_secs = 30

[http]
listen = "127.0.0.1:8000"

[http.pool]
entrypoint = "public/index.php"
mode = "worker"
workers = 4
execution_clock = "cpu"
max_boot_failures = 5
request_terminate_timeout_secs = 30

[http.pool.env]
APP_ENV = "prod"
APP_DEBUG = "0"
```

Sprawdzaj żywe obiekty PHP w trybie Worker lub Dispatcher bez dodawania silnych referencji:

```php
$counts = \Rapira\count_objects();
\Rapira\log('live objects', \Rapira\LogLevel::Info, [
    'orders' => $counts[App\Order::class] ?? 0,
]);

$instances = \Rapira\get_objects([App\Order::class]);
foreach ($instances as $order => $_) {
    // Sprawdzaj każdy zachowany obiekt przez słabe referencje.
}
```

Na Linuksie i macOS przełącz wydanie wdrożone przez dowiązanie symboliczne i przeładuj każdą pulę ze skoordynowanym resetem OPcache:

```bash
ln -sfn /srv/releases/2026-12-03 /srv/current
kill -HUP "$(cat /run/rapira.pid)"
```

Zobacz [Model procesów](/pl/docs/process-model/), [Tabela `[http.pool]`](/pl/docs/configuration/#http-pool) oraz [Kody wyjścia](/pl/docs/cli/#exit-codes).

### Middleware kompresji HTTP i wydajność I/O {#v0-10-0-http icon="bolt"}

Połączenia HTTP działają w dedykowanych jednowątkowych shardach I/O `LocalSet` ze strumieniowym parsowaniem multipart i bezkopiowymi fragmentami surowej treści.

Włącz wbudowaną kompresję odpowiedzi `zstd` i `gzip` za pomocą `"compress"` w `http.middleware`:

```toml
[http]
listen = "127.0.0.1:8000"
middleware = ["compress", "static"]

[http.compress]
min_size = 1024
gzip_level = 4
zstd_level = 3

[http.static]
root = "public"
forbid = [".php"]
```

> [!TIP]
> Umieść `"compress"` przed `"static"` w `http.middleware`, aby kompresować zarówno pliki statyczne, jak i odpowiedzi PHP.

Zweryfikuj kompresję za pomocą `curl`:

{{< code-group >}}
{{< code-tab label="Linux / macOS" >}}
```bash
curl -i -H 'Accept-Encoding: zstd, gzip' http://127.0.0.1:8000/app.js
```
{{< /code-tab >}}
{{< code-tab label="Windows" >}}
```powershell
curl.exe -i -H "Accept-Encoding: zstd, gzip" http://127.0.0.1:8000/app.js
```
{{< /code-tab >}}
{{< /code-group >}}

Middleware statyczne współdzieli pamięć podręczną plików w procesie serwera i wykrywa atomowe zmiany nazw po tożsamości pliku. Ogranicza również dowiązania symboliczne do skonfigurowanego katalogu głównego plików statycznych zarówno na dysku, jak i w VFS `/app`.

Zobacz [Tabela `[http.compress]`](/pl/docs/configuration/#http-compress), [Żądania i odpowiedzi HTTP](/pl/docs/http/) oraz [Pliki statyczne](/pl/docs/static-files/).

### Statyczne binarki dla Linuksa, obrazy Distroless i PHP 8.6 {#v0-10-0-distribution icon="download"}

v0.10 dodaje kompilacje PHP 8.6 i statyczne jednobinarne archiwa dla Linuksa (`-static.tar.gz` dla PHP 8.5 i 8.6). Dostarcza także obrazy kontenerów Distroless bez uprawnień roota oparte na `gcr.io/distroless/cc-debian13:nonroot`. Obrazy kontenerów przebudowują się automatycznie, gdy oficjalne obrazy bazowe PHP lub Distroless zostaną zaktualizowane.

Pobierz i zweryfikuj statyczną binarkę dla Linuksa:

```bash
curl -LO https://github.com/rapira-rs/rapira/releases/download/v0.10.0/rapira-v0.10.0-php8.6-linux-x86_64-static.tar.gz
curl -LO https://github.com/rapira-rs/rapira/releases/download/v0.10.0/rapira-v0.10.0-SHA256SUMS.txt
sha256sum -c --ignore-missing rapira-v0.10.0-SHA256SUMS.txt
tar xzf rapira-v0.10.0-php8.6-linux-x86_64-static.tar.gz
./rapira-v0.10.0-php8.6-linux-x86_64-static/bin/rapira --version
```

Uruchom aplikację w kontenerze Distroless tylko do odczytu:

```dockerfile
FROM ghcr.io/rapira-rs/rapira:php8.6 AS builder
WORKDIR /src
COPY . /src
RUN rapira pack /src -o /usr/local/bin/my-app

FROM ghcr.io/rapira-rs/rapira:php8.6-distroless
COPY --from=builder /usr/local/bin/my-app /usr/local/bin/my-app
ENTRYPOINT ["/usr/local/bin/my-app"]
CMD []
```

```bash
docker build -t my-app .
docker run --init --read-only --tmpfs /tmp:rw,mode=1777 -p 8000:8000 my-app
```

Zobacz [Statyczne binarki dla Linuksa](/pl/docs/intro/installation/#static-linux), [Distroless](/pl/docs/intro/installation/#distroless) oraz [Pobierz](/pl/download/).

## Wcześniejsze wydania {#earlier-releases}

- **[v0.9.2](https://github.com/rapira-rs/rapira/releases/tag/v0.9.2)** (2026-11-01): recykling aplikacji po `max_requests` i przy przeładowaniu, `HttpDispatcherInfo::serverName()` i `serverPort()`, poprawki wygaszania HTTP/gRPC oraz rozszerzenie Sodium. Przeczytaj [wpis o Rapirze 0.9.2](/pl/blog/rapira-0-9-2/).
- **[v0.9.1](https://github.com/rapira-rs/rapira/releases/tag/v0.9.1)** (2026-10-07): naprawiono awarie `isCancelled()` i `isFinalized()` w kompilacjach wydaniowych x86-64 oraz obsługę nagłówków HTTP/1.1 `Transfer-Encoding` i `Connection`.
- **[v0.9.0](https://github.com/rapira-rs/rapira/releases/tag/v0.9.0)** (2026-10-05): niezależne pule workerów HTTP i gRPC, unarna wtyczka gRPC/gRPC-Web/Connect z uwierzytelnianiem tokenem bearer, `/metrics` Prometheus, sondy `/livez` i `/readyz` oraz dołączone rozszerzenia PHP.
- **[v0.8.1](https://github.com/rapira-rs/rapira/releases/tag/v0.8.1)** (2026-09-05): ulepszony podział połączeń HTTP między workerami na Linuksie.
- **[v0.8.0](https://github.com/rapira-rs/rapira/releases/tag/v0.8.0)** (2026-09-02): serwer HTTP/1.1 oparty na Hyper i Tower, API czasu uruchomienia `\Rapira\Mode` oraz serwowanie plików statycznych z pamięcią podręczną w pamięci.
