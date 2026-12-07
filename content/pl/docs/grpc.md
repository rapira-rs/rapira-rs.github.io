---
title: gRPC
description: "Obsługuj unarne oraz strumieniowe z serwera wywołania gRPC, gRPC-Web i Connect z dyspozytora PHP i wywołuj je przez grpcurl lub curl."
---

Rapira obsługuje unarne oraz strumieniowe z serwera wywołania RPC w PHP. Jeden nasłuch przyjmuje wywołania gRPC, gRPC-Web i Connect przez HTTP/1.1 lub nieszyfrowany HTTP/2 na gniazdach TCP lub Unix. Wywołanie unarne przenosi jeden komunikat żądania i jeden komunikat odpowiedzi; wywołanie strumieniowe z serwera przenosi jeden komunikat żądania oraz zero lub więcej komunikatów odpowiedzi.

Pula gRPC używa trybu Dispatcher i przekazuje do PHP binarne bajty protobuf. Każdy wątek workera może utrzymywać do 128 współbieżnych wywołań z PHP Fibers. Rapira nie obsługuje metod strumieniowych od klienta ani dwukierunkowych metod strumieniowych i nie kończy TLS.

## Uruchomienie usługi echo

Zainstaluj Rapirę, [buf](https://buf.build/docs/installation/) (do budowania zestawu deskryptorów) oraz [grpcurl](https://github.com/fullstorydev/grpcurl#installation) do testowania z klienta. Ten przykład odsyła surowe bajty żądania i nie wymaga wygenerowanych klas PHP ani rozszerzenia gRPC dla PHP.

Utwórz ten układ katalogów:

```text
app/
├── proto/
│   └── echo.proto
├── grpc.php
└── rapira.toml
```

### Definicja usługi

Zapisz `proto/echo.proto`:

```protobuf
syntax = "proto3";

package example.v1;

option php_namespace = "Example\\V1";
option php_metadata_namespace = "Example\\Metadata";

service Echo {
  rpc Echo(EchoMessage) returns (EchoMessage);
}

message EchoMessage {
  string text = 1;
}
```

Trasa HTTP to `/example.v1.Echo/Echo`. PHP otrzymuje nazwę metody bez początkowego ukośnika: `example.v1.Echo/Echo`.

### Budowanie zestawu deskryptorów

Rapira wczytuje schemat z binarnego `google.protobuf.FileDescriptorSet` zawierającego wszystkie importowane pliki. Zbuduj go z katalogu `app/`:

```sh
buf build proto --as-file-descriptor-set -o api.binpb
```

Lub zbuduj go za pomocą `protoc` z flagą `--include_imports`:

```sh
protoc --include_imports --descriptor_set_out=api.binpb -I proto proto/echo.proto
```

Rapira nie potrzebuje pliku wykonywalnego `protoc` w czasie działania.

### Napisz dyspozytor PHP

Zapisz `grpc.php`:

```php
<?php

use Rapira\Exception\ClosedException;
use Rapira\Exception\WorkDiscardedException;

$dispatcher = Rapira\get_dispatcher();

try {
    while (true) {
        $call = $dispatcher->receive();

        try {
            $metadata = $call->getResponseMetadata();
            $metadata->addHeader('x-server', 'rapira');
            $metadata->addTrailer('x-result', 'echoed');
            $call->respond($call->getMessage());
        } catch (WorkDiscardedException) {
            continue;
        }
    }
} catch (ClosedException) {
    return;
}
```

`ClosedException` kończy pętlę podczas zamykania lub restartu aplikacji. `WorkDiscardedException` oznacza, że Rapira już anulowała wywołanie.

### Skonfiguruj nasłuch i pulę

Zapisz `rapira.toml`:

```toml
[grpc]
listen = "127.0.0.1:50051"
descriptor_set = "api.binpb"
reflection = true

[grpc.pool]
entrypoint = "grpc.php"
mode = "dispatcher"
workers = 2
```

Względna ścieżka `descriptor_set` rozwiązuje się względem katalogu zawierającego `rapira.toml`. Przyjmuje również adres URL HTTP(S); zobacz [Wczytywanie zestawu deskryptorów z adresu URL](#descriptor-set-url). Serwer obsługujący wyłącznie gRPC nie wymaga sekcji `[http]`.

Uruchom serwer z `app/`:

```sh
rapira serve rapira.toml
```

### Wywołaj usługę

Wyświetl listę obsługiwanych usług z innego terminala:

```sh
grpcurl -plaintext 127.0.0.1:50051 list
```

Wywołaj `Echo`:

{{< code-group >}}
{{< code-tab label="Linux / macOS" >}}
```bash
grpcurl -plaintext -d '{"text":"hello"}' 127.0.0.1:50051 example.v1.Echo/Echo
```
{{< /code-tab >}}
{{< code-tab label="Windows" >}}
```powershell
'{"text":"hello"}' | grpcurl -plaintext -d '@' 127.0.0.1:50051 example.v1.Echo/Echo
```
{{< /code-tab >}}
{{< /code-group >}}

```json
{
  "text": "hello"
}
```

`grpcurl` pobiera schemat przez refleksję. Przekaż `-v` przed adresem, aby podejrzeć nagłówki i trailery odpowiedzi.

Klienci Connect mogą wysyłać JSON bezpośrednio; Rapira konwertuje JSON na binarny protobuf dla PHP i konwertuje binarną odpowiedź PHP z powrotem na JSON:

{{< code-group >}}
{{< code-tab label="Linux / macOS" >}}
```bash
curl -H 'Content-Type: application/json' -d '{"text":"hello"}' http://127.0.0.1:50051/example.v1.Echo/Echo
```
{{< /code-tab >}}
{{< code-tab label="Windows" >}}
```powershell
'{"text":"hello"}' | curl.exe -H "Content-Type: application/json" -d '@-' http://127.0.0.1:50051/example.v1.Echo/Echo
```
{{< /code-tab >}}
{{< /code-group >}}

## Używanie wygenerowanych komunikatów PHP

Wygeneruj klasy PHP za pomocą `protoc` i Composera, gdy handlery muszą odczytywać lub modyfikować pola protobuf. Uruchom te polecenia z `app/`:

```sh
composer require google/protobuf
mkdir generated
protoc --proto_path=proto --php_out=generated proto/echo.proto
```

Dodaj przestrzenie nazw do `autoload.psr-4` w `composer.json`:

```json
{
  "autoload": {
    "psr-4": {
      "Example\\V1\\": "generated/Example/V1/",
      "Example\\Metadata\\": "generated/Example/Metadata/"
    }
  }
}
```

Przebuduj autoloader:

```sh
composer dump-autoload
```

Wczytaj go przed pętlą w `grpc.php`:

```php
require __DIR__ . '/vendor/autoload.php';
```

Zastąp wiersz `$call->respond(...)` wewnątrz wewnętrznego bloku `try`:

```php
$message = new Example\V1\EchoMessage();
$message->mergeFromString($call->getMessage());
$message->setText(strtoupper($message->getText()));
$call->respond($message->serializeToString());
```

Zrestartuj serwer. Wywołanie `Echo` zwraca teraz `{"text":"HELLO"}`. W handlerach produkcyjnych przechwytuj wyjątki parsowania protobuf i wywołuj `$call->fail(new Rapira\Grpc\Status(StatusCode::InvalidArgument, 'invalid request'))`. Zobacz [przewodnik po wygenerowanym kodzie PHP](https://protobuf.dev/reference/php/php-generated/).

## Wywołania strumieniowe z serwera {#server-streaming}

Rapira obsługuje wywołania RPC strumieniowe z serwera przez gRPC, binarny gRPC-Web i strumieniowy Connect. Unarne żądanie Connect do metody strumieniowej z serwera zwraca `UNIMPLEMENTED` (HTTP `501`).

Dodaj metodę strumieniową z serwera do `proto/echo.proto`:

```protobuf
service Echo {
  rpc Echo(EchoMessage) returns (EchoMessage);
  rpc Watch(EchoMessage) returns (stream EchoMessage);
}
```

Przebuduj zestaw deskryptorów:

```sh
buf build proto --as-file-descriptor-set -o api.binpb
```

Obsługuj `UnaryCall` i `ServerStreamingCall` w `grpc.php`, przekazując `\Generator` zwracający przez `yield` binarne ciągi protobuf do `ServerStreamingCall::respond()`:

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

Wywołaj `Watch`:

{{< code-group >}}
{{< code-tab label="Linux / macOS" >}}
```bash
grpcurl -plaintext -d '{"text":"hello"}' 127.0.0.1:50051 example.v1.Echo/Watch
```
{{< /code-tab >}}
{{< code-tab label="Windows" >}}
```powershell
'{"text":"hello"}' | grpcurl -plaintext -d '@' 127.0.0.1:50051 example.v1.Echo/Watch
```
{{< /code-tab >}}
{{< /code-group >}}

Zasady wywołań strumieniowych z serwera:

- Rapira stosuje kontrolę przepływu (backpressure) między wywołaniami `yield`, dzięki czemu worker nie buforuje nieograniczonego strumienia w pamięci.
- Pierwsze `yield` zatwierdza nagłówki odpowiedzi i blokuje trailery dla pomyślnego strumienia `OK`. Wywołanie `addHeader()` lub `addBinaryHeader()` po pierwszym `yield` rzuca `Rapira\Grpc\Exception\HeadersAlreadyCommittedError`, a strumień `OK` ignoruje trailery dodane po pierwszym `yield`.
- Wywołanie `fail()` wysyła wszystkie trailery, w tym te dodane po pierwszym `yield`. Generator, który kończy pracę bez żadnego `yield`, wysyła swoje nagłówki oraz wszystkie trailery.
- Anulowanie przez klienta, rozłączenie lub upływ terminu ważności rzuca `WorkDiscardedException` w miejscu `yield`.
- Jeśli generator rzuci inny obiekt throwable, opuszcza on `respond()` i pozostawia wywołanie niesfinalizowane, abyś mógł wywołać `fail()`. Rekurencyjne wywołanie `respond()` wewnątrz generatora rzuca `Rapira\Exception\AlreadyFinalizedError`, a przekazanie generatora uruchomionego już na innym Fiberze rzuca `\Error`.

## Kontrakt dyspozytora

`\Rapira\get_dispatcher()` zwraca `Rapira\Grpc\GrpcDispatcher` w puli gRPC. Wczytaj autoloader oraz współdzielone usługi przed pętlą.

| API | Zachowanie |
| --- | --- |
| `name()` | Zwraca `"grpc"`. |
| `getInfo(): GrpcDispatcherInfo` | Zwraca `pendingCount()` (oczekujące wywołania) oraz `activeCount()` (`0` do `128` niezakończonych wywołań). |
| `receive(int $timeout = -1)` | Zwraca następny `UnaryCall` lub `ServerStreamingCall`. Limit czasu jest w mikrosekundach (`-1` czeka bez końca); po osiągnięciu limitu rzuca `Rapira\Exception\TimeoutException`. |
| `tryReceive()` | Zwraca `UnaryCall`, `ServerStreamingCall` albo `null` bez czekania (także przy limicie `128` wywołań). |
| `getServices()` | Zwraca listę obsługiwanych obiektów `ServiceInfo` z wpisami `MethodInfo` (`inputType`, `outputType` i `MethodKind`: `Unary`, `ServerStreaming`, `ClientStreaming`, `BidiStreaming`). Dostępne przed pierwszym wywołaniem. |
| `$call->getContext()` | Zwraca `Rapira\Grpc\Call\Context` (`method`, `metadata`, `remote`, `protocol`, `receivedAt`, `deadline`, `tls`). |
| `$call->getMessage()` | Zwraca binarny ciąg żądania protobuf. |
| `$call->respond(...)` | Finalizuje `UnaryCall` zserializowanym ciągiem protobuf lub napędza `\Generator` na `ServerStreamingCall`. |
| `$call->fail(Status $status)` | Finalizuje wywołanie ze statusem błędu gRPC. |
| `$call->isCancelled()` | Zgłasza anulowanie przez klienta, zamknięte połączenie lub upływ terminu ważności. |
| `$call->isFinalized()` | Zgłasza, czy wywołanie się zakończyło. |

Druga finalizacja rzuca `Rapira\Exception\AlreadyFinalizedError`. Odpowiedź po anulowaniu rzuca `WorkDiscardedException`.

Jeśli PHP porzuci wywołanie bez jego sfinalizowania lub rzuci nieprzechwycony obiekt throwable, klient otrzymuje `INTERNAL` (`internal error`) bez komunikatu PHP.

Kieruj usługi wielometodowe według `$call->getContext()->method`. `$call->getContext()->protocol` to `Grpc`, `GrpcWeb` albo `Connect` (`Protocol::Rest` jest zarezerwowanym przypadkiem, którego Rapira nie emituje). Resetuj stan wywołania przed następną iteracją. Dyspozytor gRPC nie wypełnia zmiennych superglobalnych HTTP.

## Współbieżne wywołania {#concurrent-calls}

Każdy wątek workera może utrzymywać jednocześnie do `128` niezakończonych wywołań dla handlerów opartych na Fiberach. Przy pojemności `128` wywołanie `tryReceive()` zwraca `null`, `receive(0)` rzuca `Rapira\Exception\TimeoutException`, a blokujące `receive()` rzuca `\Error`.

Ten przykład obsługuje żądania `UnaryCall` i `ServerStreamingCall` współbieżnie w puli Fiberów z użyciem nieblokujących gniazd i `stream_select()`:

```php
<?php

declare(strict_types=1);

// grpc-concurrent.php
use Rapira\Exception\ClosedException;
use Rapira\Exception\RapiraThrowable;
use Rapira\Exception\WorkDiscardedException;
use Rapira\Grpc\GrpcDispatcher;
use Rapira\Grpc\Responder;
use Rapira\Grpc\ServerStreamingCall;
use Rapira\Grpc\Status;
use Rapira\Grpc\StatusCode;
use Rapira\Grpc\UnaryCall;
use Rapira\LogLevel;

const MAX_CONCURRENT = 64; // Maksymalnie 128 na jeden wątek workera.
const POLL_TIMEOUT_US = 1_000;

function fetchBackend(string $addr, string $payload): string
{
    $sock = @stream_socket_client(
        $addr,
        $errno,
        $errstr,
        0,
        STREAM_CLIENT_CONNECT | STREAM_CLIENT_ASYNC_CONNECT,
    );
    if ($sock === false) {
        throw new \RuntimeException("backend connect failed: {$errstr} ({$errno})");
    }
    stream_set_blocking($sock, false);

    try {
        $len = strlen($payload);
        if ($len === 0) {
            \Fiber::suspend(['w', $sock]); // Poczekaj na zakończenie połączenia asynchronicznego.
        } else {
            $offset = 0;
            while ($offset < $len) {
                \Fiber::suspend(['w', $sock]);
                $written = @fwrite($sock, substr($payload, $offset));
                if ($written === false || $written === 0) {
                    throw new \RuntimeException('backend write failed');
                }
                $offset += $written;
            }
        }
        @stream_socket_shutdown($sock, STREAM_SHUT_WR);

        $reply = '';
        while (!feof($sock)) {
            \Fiber::suspend(['r', $sock]);
            $chunk = @fread($sock, 8192);
            if ($chunk === false) {
                throw new \RuntimeException('backend read failed');
            }
            $reply .= $chunk;
        }
        return $reply;
    } finally {
        fclose($sock);
    }
}

function handleCall(Responder $call, string $backend): void
{
    try {
        if ($call instanceof ServerStreamingCall) {
            $request = $call->getMessage();
            // Twórz nowy generator dla każdego wywołania; nigdy nie współdziel jednego między Fiberami.
            $call->respond((static function () use ($call, $backend, $request): \Generator {
                for ($i = 0; $i < 3; $i++) {
                    $reply = fetchBackend($backend, $request);
                    if ($call->isCancelled()) {
                        return;
                    }
                    yield $reply;
                }
            })());
        } elseif ($call instanceof UnaryCall) {
            $reply = fetchBackend($backend, $call->getMessage());
            if (!$call->isCancelled()) {
                $call->respond($reply);
            }
        }
    } catch (WorkDiscardedException) {
        // Klient anulował wywołanie lub minął jego termin.
    } catch (\Throwable $e) {
        \Rapira\log('gRPC call failed', LogLevel::Error, ['exception' => $e]);
        if (!$call->isFinalized()) {
            try {
                $call->fail(new Status(StatusCode::Internal, 'internal error'));
            } catch (RapiraThrowable) {
            }
        }
    }
}

/** @var GrpcDispatcher $dispatcher */
$dispatcher = \Rapira\get_dispatcher();
$backend = 'tcp://127.0.0.1:9002';

$idle = [];
for ($i = 0; $i < MAX_CONCURRENT; $i++) {
    $fiber = new \Fiber(static function () use ($backend): void {
        while (true) {
            /** @var Responder $call */
            $call = \Fiber::suspend();
            try {
                handleCall($call, $backend);
            } finally {
                // Wyczyść referencję wywołania przed zawieszeniem, aby Rapira od razu zwolniła slot.
                $call = null;
            }
        }
    });
    $fiber->start();
    $idle[] = $fiber;
}

$reads = [];
$writes = [];
$waiters = [];
$active = 0;
$closed = false;

$step = static function (\Fiber $fiber, mixed $value = null) use (&$active, &$idle, &$reads, &$writes, &$waiters): void {
    $wait = $fiber->resume($value);
    if ($wait === null) {
        $active--;
        $idle[] = $fiber;
        return;
    }
    [$op, $stream] = $wait;
    $id = (int) $stream;
    if ($op === 'r') {
        $reads[$id] = $stream;
    } else {
        $writes[$id] = $stream;
    }
    $waiters[$id] = $fiber;
};

$dispatch = static function (Responder $call) use (&$active, &$idle, $step): void {
    $active++;
    $step(array_pop($idle), $call);
};

while (true) {
    if ($active === 0) {
        if ($closed) {
            break;
        }
        try {
            $dispatch($dispatcher->receive());
        } catch (ClosedException) {
            break;
        }
    }

    if (!$closed) {
        try {
            while ($idle !== [] && ($call = $dispatcher->tryReceive()) !== null) {
                $dispatch($call);
                $call = null;
            }
        } catch (ClosedException) {
            $closed = true;
        }
    }

    if ($active === 0) {
        continue;
    }

    $r = $reads;
    $w = $writes;
    $e = [];
    $block = $closed || $idle === [];
    error_clear_last();
    $ready = @stream_select($r, $w, $e, $block ? null : 0, $block ? null : POLL_TIMEOUT_US);
    if ($ready === false) {
        $err = error_get_last();
        error_clear_last();
        if ($err !== null && str_contains($err['message'], '[4]')) {
            continue;
        }
        throw new \RuntimeException($err['message'] ?? 'stream_select failed');
    }
    if ($ready === 0) {
        continue;
    }

    foreach ($r as $stream) {
        $id = (int) $stream;
        $fiber = $waiters[$id];
        unset($reads[$id], $waiters[$id]);
        $step($fiber);
    }
    foreach ($w as $stream) {
        $id = (int) $stream;
        $fiber = $waiters[$id];
        unset($writes[$id], $waiters[$id]);
        $step($fiber);
    }
}
```

Stosuj te zasady gRPC we współbieżnych handlerach opartych na Fiberach:

- **Zwalniaj referencje wywołania i metadanych przed zaparkowaniem:** ustaw `$call = null` w bloku `finally` Fibera. Wyczyść również zmienne przechowujące `$call->getResponseMetadata()`, ponieważ zwraca ono ten sam obiekt `$call`.
- **Twórz nowy generator dla każdego strumienia:** nigdy nie współdziel jednego `\Generator` między Fiberami. Przekazanie generatora już działającego w innym Fiberze rzuca `\Error`.
- **Sprawdzaj anulowanie po oczekiwaniu asynchronicznym:** wywołuj `$call->isCancelled()` po każdym oczekiwaniu I/O, aby pominąć zbędną pracę po upływie terminu. Przechwytuj `WorkDiscardedException` wokół `respond()` oraz `fail()`.
- **Uwzględnij przeciwciśnienie przy strumieniowaniu:** gdy powolny klient przestaje odbierać dane, `ServerStreamingCall::respond()` blokuje wątek workera i wstrzymuje pozostałe Fibery w tym wątku.

Zobacz [Współbieżne wymiany](/pl/docs/dispatcher/#concurrent-exchanges), aby poznać szczegóły puli Fiberów, obsługę `EINTR` oraz przypadki, w których lepiej użyć sekwencyjnej pętli `receive()`.

## Zwracanie błędów i szczegółów

Użyj `fail()` dla oczekiwanych błędów aplikacji:

```php
$call->fail(new Rapira\Grpc\Status(
    Rapira\Grpc\StatusCode::InvalidArgument,
    'text is required',
));
```

`StatusCode` zawiera 16 kodów błędów gRPC i nie ma przypadku `Ok`. Pomyślne `respond()` wysyła `OK`, a `fail()` wysyła statusy błędów.

Opcjonalny trzeci argument `Status` przyjmuje listę obiektów `Rapira\Grpc\ErrorDetail` (URL typu protobuf oraz bajty zserializowanego komunikatu). gRPC i gRPC-Web wysyłają szczegóły w `grpc-status-details-bin`; Connect dołącza je w treści błędu JSON. Twórz `ErrorDetail` przez konstruktor; `ReflectionClass::newInstanceWithoutConstructor()` rzuca `ReflectionException`.

Rapira nie przechwytuje `Rapira\Grpc\Exception\GrpcException` automatycznie. Przechwyć go i przekaż `$e->status` do `fail()`.

Rapira zwraca `UNAVAILABLE` przed uruchomieniem PHP, gdy:

- Kolejka puli pozostaje pełna przez 30 sekund albo wyczerpie się budżet 64 MiB oczekujących treści.
- Pula się zatrzymuje.
- Żaden worker nie jest gotowy podczas opóźnienia po nieudanym rozruchu.

Interceptor może również odrzucić wywołanie przed uruchomieniem PHP z własnym statusem, takim jak `UNAUTHENTICATED`. Zobacz [Interceptory](#interceptors).

## Metadane {#metadata}

Odczytuj metadane żądania z `$call->getContext()->metadata`. `values($name)` zwraca wszystkie wartości dla `$name` w kolejności nadejścia (bez rozróżniania wielkości liter). Tablica `entries` tylko do odczytu przechowuje nazwy pisanymi małymi literami.

Rapira usuwa nagłówki transportowe (`grpc-timeout`, `content-type`, `te`) i odrzuca niedrukowalne wartości tekstowe ASCII. Dla kluczy `-bin` Rapira dzieli wartości po znaku `,`, dekoduje każdy fragment z base64 do surowych bajtów i odrzuca fragmenty, których nie da się zdekodować. Gdy włączone jest [OpenTelemetry](/pl/docs/opentelemetry/#host-spans), Rapira zastępuje przychodzące metadane `traceparent` kontekstem spanu serwera hosta, zachowując `tracestate` i `baggage`. Gdy OpenTelemetry jest wyłączone, nagłówki śledzenia trafiają do PHP bez zmian.

Ustaw metadane odpowiedzi przed wywołaniem `respond()` lub `fail()`:

```php
$requestId = $call->getContext()->metadata->values('x-request-id')[0] ?? '';
$metadata = $call->getResponseMetadata();
$metadata->addHeader('x-request-id', $requestId);
$metadata->addBinaryHeader('x-token-bin', "\x00\xff");
$metadata->addTrailer('x-result', 'completed');
```

`addHeader()` i `addTrailer()` przyjmują drukowalne znaki ASCII (w tym puste ciągi), przycinając wiodące i końcowe spacje przy wysyłaniu. Użyj `addBinaryHeader()` i `addBinaryTrailer()` z nazwami kończącymi się na `-bin` dla surowych bajtów binarnych.

Rapira zamienia nazwy metadanych odpowiedzi na małe litery. Nazwy mogą zawierać wyłącznie `0-9`, `a-z`, `_`, `-` i `.` ([protokół gRPC HTTP/2](https://github.com/grpc/grpc/blob/master/doc/PROTOCOL-HTTP2.md#requests)). Nazwy transportowe, nieprawidłowe nazwy, nieprawidłowe wartości albo nazwy `-bin` przekazane do metod tekstowych rzucają `\ValueError`. Powtórzone nazwy dopisują kolejne wartości.

`headers()` i `trailers()` zwracają migawki. Connect wysyła każdy trailer jako nagłówek z prefiksem `trailer-`. Przekaż metadane żądania w `grpcurl` przez `-H 'x-request-id: demo-1'`.

> [!NOTE]
> `$call->getResponseMetadata()` zwraca sam obiekt wywołania (`UnaryCall` lub `ServerStreamingCall`). Nie zatrzymuj tej referencji po finalizacji wywołania, inaczej obiekt wywołania pozostanie żywy między iteracjami.

## Interceptory {#interceptors}

Wymień interceptory w `grpc.interceptors` w kolejności wykonania, każdy z własną tabelą konfiguracji. Rapira zawiera interceptor `auth`.

### Uwierzytelnianie {#authentication}

`auth` wymaga skonfigurowanego tokena bearer w każdym wywołaniu. Zapisuj jeden token na linię w pliku tokenów:

```text
# tokeny gRPC Rapiry
2f1c9a7e4b0d4c8f9e3a
ci.deploy-token
```

Rapira przycina białe znaki z każdej linii oraz pomija puste linie i komentarze `#`. Tokeny mogą zawierać `A-Z`, `a-z`, `0-9`, `-`, `.`, `_`, `~`, `+` i `/`, z opcjonalnym końcowym `=`. Włącz interceptor w `rapira.toml`:

```toml
[grpc]
descriptor_set = "api.binpb"
interceptors = ["auth"]

[grpc.auth]
tokens_file = "grpc-tokens"
```

Względna ścieżka `tokens_file` rozwiązuje się względem katalogu `rapira.toml`. Zobacz [Tabela `[grpc.auth]`](/pl/docs/configuration#grpc-auth).

Klienci wysyłają jedną wartość metadanych `authorization` jako `Bearer <token>`:

{{< code-group >}}
{{< code-tab label="Linux / macOS" >}}
```bash
grpcurl -plaintext -H 'authorization: Bearer ci.deploy-token' 127.0.0.1:50051 list
```
{{< /code-tab >}}
{{< code-tab label="Windows" >}}
```powershell
grpcurl -plaintext -H "authorization: Bearer ci.deploy-token" 127.0.0.1:50051 list
```
{{< /code-tab >}}
{{< /code-group >}}

Ponieważ nasłuch używa nieszyfrowanego ruchu, umieść [proxy TLS](#protocols-and-limits) przed niezaufanymi klientami sieciowymi ([RFC 6750 §5.3](https://www.rfc-editor.org/rfc/rfc6750#section-5.3)).

Brakujące lub nieprawidłowe tokeny zwracają `UNAUTHENTICATED` (HTTP `401` z `WWW-Authenticate: Bearer` dla unarnych wywołań Connect), zanim Rapira odczyta treść lub wywoła PHP.

- `grpc.health.v1.Health` nie wymaga tokena, aby [sondy gRPC w Kubernetes](https://kubernetes.io/docs/tasks/configure-pod-container/configure-liveness-readiness-startup-probes/#define-a-grpc-liveness-probe) działały bez metadanych.
- Refleksja wymaga tokena.
- Nieuwierzytelnione wywołanie nieznanej metody zwraca `UNAUTHENTICATED`, a nie `UNIMPLEMENTED`.
- PHP nadal otrzymuje metadane `authorization` w uwierzytelnionych wywołaniach.

Rapira wczytuje plik tokenów raz przy starcie i porównuje skróty SHA-256 w czasie stałym. Nieczytelne pliki, puste pliki i nieprawidłowe tokeny powodują błąd startu. Zrestartuj Rapirę, aby wczytać zmienione tokeny; przeładowania zachowują początkowy zestaw.

## Terminy ważności i anulowanie

Klienci ustawiają limity czasu przez `grpc-timeout` (gRPC, gRPC-Web) lub `connect-timeout-ms` (Connect). `grpc.default_timeout_secs` ustawia rezerwowy termin ważności, gdy klient go nie wyśle, a `grpc.max_timeout_secs` ogranicza limity czasu klientów od góry. Oba są domyślnie nieustawione (brak terminu ważności i brak limitu czasu odczytu żądania); ustaw oba dla niezaufanych klientów.

`$call->getContext()->deadline` przechowuje termin ważności jako uniksowy znacznik czasu w sekundach lub `null`. `receivedAt` przechowuje znacznik czasu zakończenia odczytu komunikatu żądania przez Rapirę.

Przetestuj dwusekundowy termin ważności:

{{< code-group >}}
{{< code-tab label="Linux / macOS" >}}
```bash
grpcurl -plaintext -max-time 2 -d '{"text":"hello"}' 127.0.0.1:50051 example.v1.Echo/Echo
```
{{< /code-tab >}}
{{< code-tab label="Windows" >}}
```powershell
'{"text":"hello"}' | grpcurl -plaintext -max-time 2 -d '@' 127.0.0.1:50051 example.v1.Echo/Echo
```
{{< /code-tab >}}
{{< /code-group >}}

Gdy termin ważności wygaśnie, klient otrzymuje `DEADLINE_EXCEEDED`, a `isCancelled()` zwraca `true`. Rapira nie może wywłaszczyć działającego kodu PHP, więc sprawdzaj `isCancelled()` podczas długich operacji i przechwytuj `WorkDiscardedException` wokół wywołań odpowiedzi.

Limit czasu `receive()` ogranicza wyłącznie bezczynne oczekiwanie i nie wpływa na terminy ważności wywołań. Użyj `grpc.pool.request_terminate_timeout_secs` dla limitu watchdoga czasu rzeczywistego.

## Wczytywanie zestawu deskryptorów z adresu URL {#descriptor-set-url}

Każda wartość `descriptor_set` zaczynająca się od `http://` lub `https://` jest traktowana jako URL (jak [wejście obrazu Buf](https://buf.build/docs/reference/inputs/#image-formats)); wszystkie inne wartości to ścieżki plikowe:

```toml
[grpc]
descriptor_set = "https://schemas.example.com/billing/v42/api.binpb"
```

Rapira pobiera zestaw deskryptorów jednym żądaniem GET przy starcie przed uruchomieniem workerów. Każdy błąd pobierania kończy się kodem wyjścia `1` bez ponawiania prób, a Rapira nie zapisuje lokalnej kopii.

- Treść odpowiedzi musi być nieskompresowanym binarnym `FileDescriptorSet`.
- Rapira podąża za maksymalnie 10 przekierowaniami (w tym z `https://` na `http://`). Status HTTP `400` lub wyższy powoduje błąd startu.
- HTTPS korzysta z systemowego magazynu zaufania. Na Linuksie ustaw `SSL_CERT_FILE` lub `SSL_CERT_DIR` dla własnego urzędu CA. Na macOS i Windowsie Rapira używa magazynu certyfikatów systemu operacyjnego i ignoruje te zmienne.
- Dane userinfo w URL (`https://user:password@host/api.binpb`) wysyłają uwierzytelnienie HTTP Basic. Logi usuwają userinfo i ciągi zapytań.
- Ustawienia proxy odczytują `ALL_PROXY`, `HTTPS_PROXY`, `HTTP_PROXY` i `NO_PROXY`.
- Połączenie, nagłówki odpowiedzi i treść mają po 30 sekund limitu czasu; maksymalny rozmiar zestawu to 64 MiB.

> [!WARNING]
> Rapira nie weryfikuje sum kontrolnych ani podpisów zestawu deskryptorów. Używaj zaufanego hosta `https://`, który nigdy nie przekierowuje na `http://`. Wersjonuj każdy adres URL schematu w ścieżce zamiast nadpisywać jeden adres URL w miejscu, aby każda instancja serwera wczytywała ten sam schemat.

## Usługi i refleksja

Rapira wczytuje zestaw deskryptorów raz przy starcie; nieprawidłowe zestawy, brakujące importy, nieudane pobrania lub nieznane skonfigurowane usługi powodują błąd startu. Zrestartuj Rapirę po zmianach schematu, ponieważ przeładowania zachowują wczytany zestaw.

Domyślnie Rapira obsługuje usługi z plików, których nie importuje żaden inny plik w zestawie, pomijając importowane zależności takie jak `google/longrunning/operations.proto`. Ustaw `grpc.services` (na przykład `["billing.v1.InvoiceService"]`), aby obsłużyć podzbiór lub importowaną usługę.

Metody strumieniowe od klienta, metody dwukierunkowo strumieniowe, nieobsługiwane usługi i nieznane metody zwracają `UNIMPLEMENTED`. Start zapisuje w logu ostrzeżenie dla każdej metody strumieniowej od klienta lub dwukierunkowej w obsługiwanej usłudze.

Rapira domyślnie wyłącza refleksję. Ustawienie `reflection = true` włącza `grpc.reflection.v1` i `grpc.reflection.v1alpha`, udostępniając każdy plik i symbol z zestawu deskryptorów.

Przy `reflection = false` przekaż pliki proto do `grpcurl`:

{{< code-group >}}
{{< code-tab label="Linux / macOS" >}}
```bash
grpcurl -plaintext -import-path proto -proto echo.proto -d '{"text":"hello"}' 127.0.0.1:50051 example.v1.Echo/Echo
```
{{< /code-tab >}}
{{< code-tab label="Windows" >}}
```powershell
'{"text":"hello"}' | grpcurl -plaintext -import-path proto -proto echo.proto -d '@' 127.0.0.1:50051 example.v1.Echo/Echo
```
{{< /code-tab >}}
{{< /code-group >}}

## Kontrole stanu

Rapira obsługuje [protokół kontroli stanu gRPC](https://github.com/grpc/grpc/blob/master/doc/health-checking.md) (`grpc.health.v1.Health`) na nasłuchu gRPC. `Check` i `Watch` zwracają `SERVING` dla `""` oraz każdej obsługiwanej usługi, a `NOT_SERVING` podczas zamykania.

Usługa kontroli stanu nie sonduje PHP; jeśli PHP nie zdoła się uruchomić, stan pozostaje `SERVING`, podczas gdy wywołania RPC zwracają `UNAVAILABLE`. `grpc.services` nie może wymieniać wbudowanych usług kontroli stanu ani refleksji.

Sprawdź stan przez Connect JSON bez schematu:

{{< code-group >}}
{{< code-tab label="Linux / macOS" >}}
```bash
curl -H 'Content-Type: application/json' -d '{}' http://127.0.0.1:50051/grpc.health.v1.Health/Check
```
{{< /code-tab >}}
{{< code-tab label="Windows" >}}
```powershell
'{}' | curl.exe -H "Content-Type: application/json" -d '@-' http://127.0.0.1:50051/grpc.health.v1.Health/Check
```
{{< /code-tab >}}
{{< /code-group >}}

## Protokoły i limity {#protocols-and-limits}

- Używaj binarnego gRPC-Web (`application/grpc-web+proto`). Rapira nie obsługuje trybu tekstowego gRPC-Web i zwraca `UNIMPLEMENTED`.
- Skonfiguruj obsługę żądań wstępnych CORS na swoim reverse proxy; Rapira nie odpowiada na żądania wstępne CORS.
- Nieprawidłowy Connect JSON zwraca `INVALID_ARGUMENT` przed uruchomieniem PHP. Dekoder JSON ignoruje nieznane pola, ale odrzuca nieznane nazwy enum.
- Metody z `option idempotency_level = NO_SIDE_EFFECTS;` przyjmują również żądania Connect `GET`.
- Komunikaty obsługują kompresję gzip; inne kodowania zwracają `UNIMPLEMENTED`.
- Żądania usług PHP mają stałe limity 4 MiB treści oraz 4 MiB zdekompresowanego komunikatu (`RESOURCE_EXHAUSTED` powyżej limitu).
- Odpowiedź PHP, której nie udaje się zakodować jako Connect JSON, zwraca `INTERNAL` i loguje ostrzeżenie (binarny protobuf pomija konwersję JSON).
- Dekodowanie żądań Connect JSON ogranicza pamięć zdekodowanych elementów do 32 MiB na pole oraz głębokość zagnieżdżenia protobuf do 100. Żądania przekraczające którykolwiek z tych limitów zwracają `INVALID_ARGUMENT` przed uruchomieniem PHP. Dla niezaufanych klientów umieść przed Rapirą proxy ograniczające rozmiar zdekompresowanego żądania.
- `$call->getContext()->tls` wynosi zawsze `null`. Zakończ TLS na proxy (używając HTTP/2 jako upstream do Rapiry dla natywnego gRPC).
- Keepalive HTTP/2 wysyła PING po czasie bezczynności `grpc.keepalive_interval_secs` (domyślnie `10` s) i zamyka połączenie po `grpc.keepalive_timeout_secs` (domyślnie `10` s) bez odpowiedzi. Te klucze nie dotyczą klientów HTTP/1.1.

## HTTP i gRPC razem

Jedna konfiguracja może włączyć zarówno `[http]`, jak i `[grpc]`. Każda wtyczka uruchamia własny nasłuch, skrypt wejściowy, kolejkę i pulę workerów w jednym procesie serwera. `[grpc.pool]` przyjmuje te same klucze co `[http.pool]` z `mode = "dispatcher"`. Zobacz [Konfiguracja](/pl/docs/configuration#grpc) i [Model procesów](/pl/docs/process-model).

## Uwagi dla Windowsa

Windows udostępnia ten sam nasłuch gRPC, interceptor `[grpc.auth]` oraz API PHP z następującymi różnicami:

- `grpc.listen` akceptuje wyłącznie adresy TCP (gniazda `unix:` nie są obsługiwane).
- `grpc.pool.execution_clock` akceptuje `"cpu"` dla spójności konfiguracji, używając jednocześnie zegarów czasu rzeczywistego.
- Windows nie ma sygnałów przeładowania `SIGHUP` ani `SIGUSR2`; zrestartuj Rapirę po zmianach kodu lub konfiguracji.

## Stuby dla IDE

Dodaj [`rapira.stub.php`](https://github.com/rapira-rs/rapira/blob/main/crates/sapi/rapira.stub.php), [`rapira_grpc.stub.php`](https://github.com/rapira-rs/rapira/blob/main/crates/plugins/grpc/rapira_grpc.stub.php) i [`rapira_exception.stub.php`](https://github.com/rapira-rs/rapira/blob/main/crates/sapi/rapira_exception.stub.php) do swojego projektu, aby uzyskać uzupełnianie w IDE.

<section class="faq-section">
<details class="faq-item">
<summary>Jak działają limity rozmiaru przychodzących danych?</summary>
<div class="faq-answer">

Limit 4 MiB treści żądania obejmuje pięciobajtowy prefiks ramki komunikatu. Wbudowane usługi kontroli stanu i refleksji ograniczają przychodzące komunikaty do 16 KiB. Żaden z tych limitów nie ogranicza rozmiaru odpowiedzi.

</div>
</details>
<details class="faq-item">
<summary>Jakie limity dotyczą <code>google.protobuf.Any</code> w odpowiedziach JSON?</summary>
<div class="faq-answer">

Kodowanie odpowiedzi Connect JSON dekoduje każdy ładunek `google.protobuf.Any` z osobnym budżetem 32 MiB. Przekroczenie tego budżetu zwraca `INTERNAL` i loguje ostrzeżenie. Klienci binarnego protobuf pomijają tę konwersję.

</div>
</details>
</section>
