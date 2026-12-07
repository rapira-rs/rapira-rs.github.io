---
title: Tryb Dispatcher
description: "Pętla dyspozytora HTTP w Rapirze, API Request i Exchange, przesyłanie plików, sendFile() i wyjątki dyspozytora."
---

Tryb Dispatcher utrzymuje zainicjalizowaną aplikację PHP między żądaniami tak jak [tryb Worker](/pl/docs/worker), ale zamiast ponownego wypełniania zmiennych superglobalnych dostarcza każde żądanie jako obiekt przez `\Rapira\get_dispatcher()->receive()`. Ten przewodnik opisuje dyspozytor HTTP; API wywołań gRPC opisuje strona [gRPC](/pl/docs/grpc), a porównanie wszystkich trybów zawiera strona [Tryby wykonania](/pl/docs/execution-modes).

## Pętla odbioru

Zainicjalizuj aplikację, pobierz dyspozytora i wykonuj pętlę, dopóki Rapira go nie zamknie:

```php
<?php
// worker.php
use Rapira\Exception\ClosedException;
use Rapira\Exception\WorkDiscardedException;
use Rapira\LogLevel;

require __DIR__ . '/vendor/autoload.php';

$app = new App(); // Worker tworzy ten obiekt raz i używa go ponownie.
$dispatcher = \Rapira\get_dispatcher();

while (true) {
    try {
        $exchange = $dispatcher->receive();
    } catch (ClosedException) {
        break; // Do tego workera nie dotrą już żadne żądania.
    }

    try {
        $body = $app->handle($exchange->getRequest());
        $exchange->writeHead(200, ['content-type' => ['text/plain']]);
        $exchange->writeBody($body); // $eos ma domyślnie wartość true, więc to wywołanie kończy odpowiedź.
    } catch (WorkDiscardedException) {
        // Klient rozłączył się przed końcem odpowiedzi.
    } catch (\Throwable $e) {
        \Rapira\log('request failed', LogLevel::Error, ['exception' => $e]);
    }

    unset($exchange); // Jeśli odpowiedź się nie zakończyła, Rapira wysyła 500 lub ucina odpowiedź.
}
```

Dispatcher jest trybem domyślnym. Ustaw go jawnie w `[http.pool]` pliku `rapira.toml`:

```toml
[http]
listen = "127.0.0.1:8000"

[http.pool]
entrypoint = "app/worker.php"
mode = "dispatcher"
```

```sh
rapira serve rapira.toml
```

Wszystkie klucze puli opisuje [Konfiguracja](/pl/docs/configuration#http-pool).

## Odbiór żądania

`\Rapira\get_dispatcher()` zwraca `Rapira\Http\HttpDispatcher` w puli HTTP. Rzuca `Rapira\Exception\NoDispatcherError` w trybach Classic i Worker. Użyj `\Rapira\get_mode()` w skryptach obsługujących wiele trybów.

| Metoda | Zachowanie |
| --- | --- |
| `receive(int $timeout = -1): Exchange` | Czeka na następne żądanie. Limit czasu jest w mikrosekundach (`-1` czeka bez końca, `0` zwraca natychmiast). Rzuca `Rapira\Exception\TimeoutException` po przekroczeniu limitu czasu. |
| `tryReceive(): ?Exchange` | Zwraca następne żądanie albo `null` bez czekania (w tym gdy ten worker utrzymuje już `128` niezakończonych wymian). |
| `getInfo(): HttpDispatcherInfo` | Zwraca `pendingCount()` (zakolejkowane żądania dla tego workera) oraz `activeCount()` (`0` do `128` niezakończonych wymian). |
| `name(): string` | Zwraca `"http"`. |

`receive()` blokuje wątek workera PHP bez zużycia CPU podczas oczekiwania i pomija zakolejkowane żądania, których klienci już się rozłączyli. `max_execution_time` w PHP zatrzymuje się podczas bezczynnego oczekiwania w `receive()` lub oczekiwania na miejsce w strumieniu odpowiedzi i resetuje się, gdy bezczynny worker przyjmie żądanie. Gdy kilka wymian działa współbieżnie i jedna z nich się zakończy przy innych wciąż otwartych, Rapira wydłuża `max_execution_time` na podstawie bieżącego limitu PHP bez nadpisywania `set_time_limit()`. Zobacz [Zarządzanie pulą](/pl/docs/process-model#pool-management), aby poznać `execution_clock` oraz działanie timera przy wielu workerach.

## Współbieżne wymiany {#concurrent-exchanges}

Każdy wątek workera może utrzymywać jednocześnie do `128` niezakończonych wymian, dzięki czemu pętla zdarzeń na PHP Fibers może multipleksować żądania ograniczone przez I/O. Wywołuj `tryReceive()` wewnątrz pętli Fiberów, aby pobierać kolejne żądania bez blokowania wątku workera.

Po osiągnięciu limitu `128` wymian `tryReceive()` zwraca `null`, `receive(0)` rzuca `Rapira\Exception\TimeoutException`, a `receive()` z dowolnym innym limitem czasu rzuca `\Error`. Zdarzenia sterujące (przeładowanie, zamknięcie i zaplanowane restarty OPcache) wyprzedzają sprawdzanie limitu i dostarczane są natychmiast.

Rapira utrzymuje rezerwację budżetu treści żądania dla każdej jednostki, dopóki `$exchange->getRequest()` nie skopiuje danych do PHP lub wymiana nie zostanie zwolniona, i od razu zwalnia bufory treści oraz multipart po stronie Rusta po ich odczytaniu przez PHP.

Te wywołania finalizują wymianę:

- `writeBody()` lub `sendFile()` z `$eos = true` (domyślnie).
- `writeTrailers()`.

Usunięcie ostatniej referencji do otwartej wymiany (na przykład przez `unset($exchange)`) kończy odpowiedź. Jeśli PHP nie wysłał nagłówka, Rapira wysyła `500` z pustą treścią. Jeśli PHP już wysłał nagłówek, Rapira ucina odpowiedź. Jeśli błąd lub zamknięcie awaryjne pozostawi zawieszone Fibery, Rapira odzyskuje ich wyciekłe stosy C podczas nieczystego zamykania żądania.

Wysłanie wszystkich zadeklarowanych bajtów `Content-Length` z `$eos = false` nie finalizuje wymiany; sfinalizuj ją, aby zwolnić miejsce i rezerwację budżetu. Zamknięcie połączenia po całkowitym dostarczeniu odpowiedzi nie anuluje wymiany, podczas gdy wcześniejsze rozłączenie może ją anulować.

`http.pool.request_terminate_timeout_secs` zaczyna odliczanie po powrocie z `receive()` lub `tryReceive()`. Watchdog odświeża aktywność, gdy współbieżne jednostki się kończą, i wybudza zablokowane zapisy odpowiedzi po osiągnięciu limitu. Zobacz [Zarządzanie pulą](/pl/docs/process-model#pool-management).

### Przykład pętli zdarzeń z Fiberami {#fiber-example}

Ten przykład obsługuje jednocześnie do `64` żądań HTTP w jednym wątku workera. Wykorzystuje ponownie stałą pulę PHP Fibers i nakłada nieblokujące odczyty TCP z serwera upstream za pomocą `stream_select()`.

```php
<?php

declare(strict_types=1);

// worker.php
use Rapira\Exception\ClosedException;
use Rapira\Exception\RapiraThrowable;
use Rapira\Exception\WorkDiscardedException;
use Rapira\Http\Exchange;
use Rapira\Http\HttpDispatcher;
use Rapira\LogLevel;

const MAX_CONCURRENT = 64; // Maksymalnie 128 na jeden wątek workera.
const POLL_TIMEOUT_US = 1_000; // Wybudzaj stream_select() co 1 ms, aby sprawdzać tryReceive().

function fetchUpstream(string $addr, string $path): string
{
    $sock = @stream_socket_client(
        $addr,
        $errno,
        $errstr,
        0,
        STREAM_CLIENT_CONNECT | STREAM_CLIENT_ASYNC_CONNECT,
    );
    if ($sock === false) {
        throw new \RuntimeException("upstream connect failed: {$errstr} ({$errno})");
    }
    stream_set_blocking($sock, false);

    try {
        $req = "GET {$path} HTTP/1.1\r\nHost: upstream\r\nConnection: close\r\n\r\n";
        $offset = 0;
        $len = strlen($req);
        while ($offset < $len) {
            \Fiber::suspend(['w', $sock]);
            $written = @fwrite($sock, substr($req, $offset));
            if ($written === false || $written === 0) {
                throw new \RuntimeException('upstream write failed');
            }
            $offset += $written;
        }

        $response = '';
        while (!feof($sock)) {
            \Fiber::suspend(['r', $sock]);
            $chunk = @fread($sock, 8192);
            if ($chunk === false) {
                throw new \RuntimeException('upstream read failed');
            }
            $response .= $chunk;
        }

        return explode("\r\n\r\n", $response, 2)[1] ?? $response;
    } finally {
        fclose($sock);
    }
}

/** @var HttpDispatcher $dispatcher */
$dispatcher = \Rapira\get_dispatcher();
$upstream = 'tcp://127.0.0.1:9001';

// Utwórz pulę wielokrotnego użytku, aby nie alokować stosu C o rozmiarze 2 MiB dla każdego żądania.
$idle = [];
for ($i = 0; $i < MAX_CONCURRENT; $i++) {
    $fiber = new \Fiber(static function () use ($upstream): void {
        while (true) {
            /** @var Exchange $exchange */
            $exchange = \Fiber::suspend();
            try {
                $body = fetchUpstream($upstream, $exchange->getRequest()->target);
                if (!$exchange->isCancelled()) {
                    $exchange->writeHead(200, ['content-type' => ['text/plain']]);
                    $exchange->writeBody($body);
                }
            } catch (WorkDiscardedException) {
                // Klient rozłączył się przed zakończeniem odpowiedzi.
            } catch (\Throwable $e) {
                \Rapira\log('request failed', LogLevel::Error, ['exception' => $e]);
                if (!$exchange->isFinalized()) {
                    try {
                        $exchange->writeHead(500, ['content-type' => ['text/plain']]);
                        $exchange->writeBody("internal error\n");
                    } catch (RapiraThrowable) {
                    }
                }
            } finally {
                // Wyczyść referencję przed zawieszeniem, aby Rapira od razu zwolniła slot.
                $exchange = null;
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

$dispatch = static function (Exchange $exchange) use (&$active, &$idle, $step): void {
    $active++;
    $step(array_pop($idle), $exchange);
};

while (true) {
    if ($active === 0) {
        if ($closed) {
            break;
        }
        try {
            $dispatch($dispatcher->receive()); // Śpij z zerowym zużyciem CPU w czasie bezczynności.
        } catch (ClosedException) {
            break;
        }
    }

    if (!$closed) {
        try {
            while ($idle !== [] && ($exchange = $dispatcher->tryReceive()) !== null) {
                $dispatch($exchange);
                $exchange = null; // Usuń referencję z pętli, aby tylko Fiber utrzymywał wymianę.
            }
        } catch (ClosedException) {
            // Przestań przyjmować nowe żądania i dokończ aktywne Fibery poniżej.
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
            continue; // Ponów po EINTR wywołanym sygnałem przeładowania lub zatrzymania.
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

Stosuj te zasady podczas pisania współbieżnej pętli na Fiberach:

- **Wykorzystuj ponownie pulę Fiberów:** utworzenie nowego obiektu `\Fiber` dla każdego żądania alokuje i zwalnia stos C o rozmiarze 2 MiB. Stała pula do `128` obiektów eliminuje ten narzut.
- **Śpij w bezczynności i odpytuj pod obciążeniem:** wywołaj `receive()`, gdy żaden Fiber nie jest aktywny, aby czekać bez zużycia CPU. Gdy Fibery czekają na gniazda, przekaż krótki limit czasu do `stream_select()`, aby pętla sprawdzała `tryReceive()`. Przekaż `null` podczas opróżniania lub po zapełnieniu puli. Ponawiaj `stream_select()` po `EINTR`.
- **Zwalniaj referencje przed zaparkowaniem:** ustaw `$exchange = null` w bloku `finally` Fibera oraz w pętli odbioru. Rapira zwalnia slot i pliki tymczasowe uploadu natychmiast po usunięciu ostatniej referencji.
- **Dokończ aktywne Fibery po `ClosedException`:** po wystąpieniu `ClosedException` przerwij wywołania `tryReceive()`. Zakończ wszystkie działające Fibery przed wyjściem z pętli.
- **Zachowaj sekwencyjną obsługę zadań CPU i blokującego I/O:** sterowniki blokujące (takie jak standardowe PDO) oraz kod obciążający CPU nie nakładają się w Fiberach. W takich przypadkach użyj sekwencyjnej pętli `receive()` i skaluj współbieżność przez `http.pool.workers`.

> [!TIP]
> **Użycie `revolt/event-loop` lub Amphp**
> Nieblokujące biblioteki PHP oparte na `revolt/event-loop` działają według tego samego cyklu. Czekaj w `receive()`, gdy brak aktywnych żądań. Wywołuj `tryReceive()` na krótkim powtarzalnym timerze, gdy żądania działają. Dokończ aktywne Fibery po `ClosedException`.

## Koniec pętli

Podczas zamykania Rapira zamyka dyspozytora. Gdy Rapira zamknie dyspozytora i opróżni jego kolejkę, `receive()` i `tryReceive()` rzucają `Rapira\Exception\ClosedException`. Po `http.pool.max_requests` lub przeładowaniu dyspozytor zamyka się natychmiast dla bieżącej instancji aplikacji. Zakolejkowane żądania czekają na kolejną instancję aplikacji w tym samym wątku. Przechwyć `ClosedException` i wyjdź z pętli, aby skrypt wejściowy się zakończył.

Nieprzechwycony wyjątek lub błąd krytyczny restartuje skrypt wejściowy w tym samym wątku workera. Klient dowolnej otwartej wymiany otrzymuje błąd lub niekompletną odpowiedź.

<section class="faq-section">
<details class="faq-item">
<summary>Co się dzieje, gdy skrypt wejściowy zakończy działanie przed <code>ClosedException</code>?</summary>
<div class="faq-answer">

Jeśli skrypt obsłużył już co najmniej jedno żądanie, Rapira restartuje go w tym samym wątku workera. Jeśli zakończył działanie przed obsłużeniem jakiegokolwiek żądania, Rapira zlicza nieudany rozruch i ponawia próby z narastającym opóźnieniem. Zanim pula obsłuży pierwsze żądanie, osiągnięcie `http.pool.max_boot_failures` kończy działanie z kodem `70`. Zobacz [Zarządzanie pulą](/pl/docs/process-model#pool-management).

</div>
</details>
</section>

## Żądanie

`$exchange->getRequest()` zwraca obiekt `Rapira\Http\Request` tylko do odczytu (ten sam obiekt przy kolejnych wywołaniach):

| Właściwość | Typ | Wartość |
| --- | --- | --- |
| `method` | `string` | Metoda żądania, taka jak `GET`. |
| `uri` | `string` | Bezwzględny URI, taki jak `http://example.com/a?b=1`. Schemat to zawsze `http`; brakująca część authority przyjmuje domyślnie adres serwera. |
| `target` | `string` | Surowy cel żądania, taki jak `/a?b=1` dla żądań w formie origin-form. |
| `authority` | `?string` | Wartość nagłówka `Host`, albo authority URI w żądaniu HTTP/1.0 w formie bezwzględnej bez `Host`; `null`, gdy żadne nie występuje. |
| `protocol` | `string` | `HTTP/1.1` lub `HTTP/1.0`. |
| `headers` | `array<string, list<string>>` | Nagłówki żądania z nazwami pisanymi małymi literami i listami wartości. |
| `body` | `string` lub `Multipart` | Surowy ciąg treści albo `Rapira\Http\Multipart` dla `multipart/form-data`. |
| `remote` | `InetAddress` lub `UnixAddress` | Adres klienta (`ip`/`port` lub `path`). |
| `server` | `InetAddress` lub `UnixAddress` | Adres nasłuchu. |
| `tls` | `?Rapira\Tls` | Zawsze `null` (Rapira nie ma nasłuchu TLS). |
| `receivedAt` | `float` | Znacznik czasu Unix w sekundach z chwili odbioru żądania przez Rapirę. |

Rapira wczytuje surowe treści oraz pola multipart do pamięci przed przekazaniem żądania do PHP, a pliki multipart zapisuje tymczasowo na dysk. `http.max_body_size_mb` ogranicza całkowity rozmiar treści. Zobacz [HTTP](/pl/docs/http).

`$_SERVER` zachowuje wartości startowe między żądaniami w trybie Dispatcher. Zobacz [`$_SERVER` przed pierwszym żądaniem](/pl/docs/execution-modes#server-before-the-first-request).

## Odpowiedź

`Rapira\Http\Exchange` używa typu `array<string, list<string>>` dla `$headers` i `$trailers`:

| Metoda | Zachowanie |
| --- | --- |
| `writeHead(int $status, array $headers = []): void` | Ustawia status (`100` do `599`) i nagłówki. Rapira nie przekazuje nagłówków `1xx`, a `101` wysyła do klienta `502`. Wysyłane przy pierwszym zapisie treści, `flush()` lub `writeTrailers()`. |
| `writeBody(string $content, bool $eos = true): void` | Zapisuje bajty treści. Domyślnie ustawia status `200`, jeśli wywołano bez `writeHead()`. Przekaż `$eos = false`, aby strumieniować kolejne fragmenty. |
| `sendFile(string $path, int $offset = 0, ?int $length = null, bool $eos = true): void` | Strumieniuje plik lub zakres bajtów jako dane treści. Zobacz [Wysyłanie pliku](#send-a-file). |
| `writeTrailers(array $trailers): void` | Finalizuje odpowiedź po `writeHead()` lub zapisie treści. Rapira nie przesyła trailerów HTTP do klienta. |
| `flush(): void` | Natychmiast wysyła nagłówek odpowiedzi (status `200`, jeśli nie uruchomiono `writeHead()`). |
| `isFinalized(): bool` | Zwraca `true`, gdy PHP sfinalizuje wymianę lub Rapira wykryje anulowanie. |
| `isCancelled(): bool` | Zwraca `true`, gdy Rapira wykryje anulowanie przed całkowitym dostarczeniem. |

Ustaw `content-length` w `writeHead()`, gdy znasz całkowity rozmiar. Zapis powyżej tej długości wysyła tylko mieszczące się bajty, kończy odpowiedź i rzuca `ContentLengthExceededError`. Bez `content-length` Rapira automatycznie dzieli treść na ramki. Zobacz [Przesyłanie odpowiedzi](/pl/docs/http#response-transmission).

Aby strumieniować odpowiedź, wywołuj `writeBody()` z `$eos = false` dla każdego fragmentu. Następnie wywołaj `writeBody('')`, aby zakończyć odpowiedź.

Jeśli wolny klient zapełni kanał odpowiedzi, zapisy blokują wątek workera PHP do chwili zwolnienia miejsca lub zamknięcia kanału. Blokuje to wszystkie Fibery w tym wątku workera.

## Przesyłane pliki

Rapira parsuje treści `multipart/form-data` przed przekazaniem żądania do PHP i ustawia `Request::$body` na `Rapira\Http\Multipart`:

| Klasa | Właściwości |
| --- | --- |
| `Multipart` | `fields` (lista `FormField`), `files` (lista `UploadedFile`). |
| `FormField` | `name`, `value`, `headers`. |
| `UploadedFile` | `name`, `clientFilename`, `clientMediaType`, `headers`, `tmpPath`, `size`. |

W ujętym w cudzysłów parametrze `name` lub `filename` nagłówka `content-disposition` Rapira zamienia `\\` na `\` oraz `\"` na `"`. Odpowiada to działaniu PHP w trybach Classic i Worker i pozostawia inne ukośniki odwrotne bez zmian. Końcowy `\` w wartości w cudzysłowie maskuje zamykający cudzysłów, powodując `400` lub włączenie kolejnych parametrów do wartości.

Rapira zapisuje każdy przesłany plik w numerowanym podkatalogu `rapira-spool-<pid>` w `http.uploads.dir` i udostępnia jego ścieżkę w `UploadedFile::$tmpPath`. Rapira usuwa pliki tymczasowe po zakończeniu odpowiedzi. Przenieś plik przez `rename()` przed sfinalizowaniem odpowiedzi, aby go zachować.

Rapira zwraca `400` dla nieprawidłowych treści multipart oraz `413`, gdy żądanie przekracza limity [`[http.uploads]`](/pl/docs/configuration#the-http-uploads-table), bez wywoływania PHP.

## Wysyłanie pliku {#send-a-file}

`sendFile()` czyta wyłącznie pliki wewnątrz katalogu głównego sendfile (domyślnie katalog `http.pool.entrypoint`). Ścieżki względne zaczynają się w katalogu roboczym PHP, a `chdir()` utrzymuje się między wymianami w tej samej instancji aplikacji. Rapira rozwiązuje dowiązania symboliczne przed sprawdzeniem zawierania oraz rozwiązuje katalog główny raz na instancję aplikacji, więc wdrożenia przez dowiązanie symboliczne zaczynają działać po przeładowaniu. Zobacz [Tabela `[http.sendfile]`](/pl/docs/configuration#the-http-sendfile-table).

Host otwiera plik bezpośrednio, więc `open_basedir` w PHP nie ogranicza `sendFile()`; zawieranie wymusza katalog główny sendfile.

Rapira weryfikuje ścieżkę i otwiera plik w dwóch osobnych krokach. Proces z prawem zapisu w katalogu głównym sendfile mógłby podmienić dowiązanie symboliczne między tymi krokami. Ogranicz prawa zapisu do katalogu głównego sendfile i jego podkatalogów wyłącznie do zaufanych użytkowników.

W spakowanym pliku binarnym działającym z VFS `/app` w pamięci `sendFile()` rozwiązuje katalogi główne `/app` oraz ścieżki względne względem katalogu roboczego VFS. Strumieniuje bajty bezpośrednio z pamięci bez otwierania pliku na dysku i bez wyścigu dowiązań symbolicznych. Katalogi główne VFS i hosta pozostają odizolowane: katalogi główne `/app` odrzucają pliki hosta, a katalogi główne hosta odrzucają pliki `/app`. Zobacz [VFS `/app` w pamięci](/pl/docs/packing#vfs).

`sendFile()` rzuca `Rapira\Http\Exception\FileNotSendableException` bez zapisu danych, gdy:

- Ścieżka rozwiązuje się poza katalogiem głównym sendfile.
- Plik nie istnieje lub nie jest zwykłym plikiem.
- `$offset` lub `$length` wykracza poza koniec pliku.

Przekazanie `$offset < 0`, `$length < 1` lub `$path` zawierającego bajt NUL rzuca `\ValueError`.

Rapira nie ustawia `content-type`, `etag` ani nagłówków zakresu dla `sendFile()`. Ustaw je za pomocą `writeHead()`:

```php
$exchange->writeHead(200, ['content-type' => ['application/pdf']]);
$exchange->sendFile(__DIR__ . '/files/report.pdf');
```

## Wyjątki

Wszystkie klasy wyjątków `Rapira\*` implementują `Rapira\Exception\RapiraThrowable`; zwykłe `\Error` i `\ValueError` go nie implementują.

| Wyjątek | Rzucany przez | Przyczyna |
| --- | --- | --- |
| `Rapira\Exception\ClosedException` | `receive()`, `tryReceive()` | Rapira zamknęła dyspozytora; do tej instancji aplikacji nie dotrą już żądania. |
| `Rapira\Exception\TimeoutException` | `receive()` | Żadne żądanie nie nadeszło przed upływem limitu czasu (lub wywołano `receive(0)` przy limicie `128` wymian). |
| `Rapira\Exception\NoDispatcherError` | `\Rapira\get_dispatcher()` | Pula nie działa w trybie Dispatcher. |
| `Rapira\Exception\WorkDiscardedException` | Metody zapisu | Rapira anulowała wymianę, zanim PHP ją sfinalizował. |
| `Rapira\Exception\AlreadyFinalizedError` | `writeBody()`, `sendFile()`, `writeTrailers()`, `flush()` | Odpowiedź już się zakończyła. |
| `Rapira\Http\Exception\HeadAlreadyWrittenError` | `writeHead()` | PHP już ustawił nagłówek lub zakończył odpowiedź. |
| `Rapira\Http\Exception\HeadNotWrittenError` | `writeTrailers()` | Nie zapisano jeszcze ani nagłówka, ani treści. |
| `Rapira\Http\Exception\ContentLengthExceededError` | `writeBody()`, `sendFile()` | Zapis przekracza zadeklarowaną wartość `content-length`. |
| `Rapira\Http\Exception\FileNotSendableException` | `sendFile()` | Pliku brakuje, leży poza katalogiem głównym, nie jest zwykłym plikiem albo jest krótszy niż żądano. |
| `\Error` | `receive()` | Worker utrzymuje już `128` niezakończonych wymian. |
| `\Error` | `rapira_finish_request()` | Niedostępne w trybie Dispatcher; zamiast tego sfinalizuj wymianę. |
| `\ValueError` | Różne metody | Nieprawidłowy argument: status spoza `100..599`, powtórzony lub nieprawidłowy `content-length`, nieprawidłowe pole nagłówka lub trailera (np. `content-type` w trailerach) albo nieprawidłowe `$offset`/`$length`/`$path` w `sendFile()`. |

## Wyjście z `echo`

W trybie Dispatcher `echo`, `print` oraz inne wyjście PHP trafia do celu logowania `php` na poziomie `info` zamiast do klienta. Domyślny poziom logowania `error` je ukrywa; zobacz [Nadpisania dla poszczególnych celów](/pl/docs/logging#per-target-overrides).

## Stuby dla IDE

Dodaj [`rapira.stub.php`](https://github.com/rapira-rs/rapira/blob/main/crates/sapi/rapira.stub.php), [`rapira_http.stub.php`](https://github.com/rapira-rs/rapira/blob/main/crates/plugins/http/rapira_http.stub.php) oraz [`rapira_exception.stub.php`](https://github.com/rapira-rs/rapira/blob/main/crates/sapi/rapira_exception.stub.php) do swojego projektu, aby uzyskać podpowiadanie w IDE.
