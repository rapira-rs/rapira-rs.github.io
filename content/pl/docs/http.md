---
title: Żądania i odpowiedzi HTTP
description: "Jak Rapira odwzorowuje żądania HTTP na PHP i zwraca odpowiedzi, w tym nagłówki, limity treści, ramkowanie i rapira_finish_request()."
---

Serwer HTTP Rapiry używa [hyper](https://hyper.rs) na dedykowanych jednowątkowych shardach I/O (po jednym na CPU, od `1` do `16`) i obsługuje HTTP/1.1 oraz HTTP/1.0. Wbudowane middleware ([pliki statyczne](/pl/docs/static-files) i [kompresja](/pl/docs/configuration#http-compress)) może odpowiedzieć na żądania lub je przekształcić przed uruchomieniem PHP.

W systemach Linux i macOS Rapira monitoruje każdy wątek I/O serwera HTTP, nawet gdy żaden klient się nie łączy. Jeśli wątek nieoczekiwanie zakończy pracę, Rapira zapisuje jego numer w dzienniku i zatrzymuje serwer z [kodem wyjścia `1`](/pl/docs/cli/#exit-codes).

> [!NOTE]
> Serwer HTTP przyjmuje wyłącznie nieszyfrowany HTTP. Zakończ TLS na [reverse proxy](/pl/docs/deployment).

## Kontrola żądań

Rapira waliduje każde żądanie przed wywołaniem PHP i odrzuca nieprawidłowe żądania w warstwie HTTP.

Rapira przekazuje żądania `CONNECT` do PHP tak jak inne metody bez tworzenia tuneli; po odpowiedzi `2xx` na `CONNECT` Rapira zamyka połączenie.

Rapira akceptuje cele żądania w formie bezwzględnej, takie jak `GET http://host.example/admin?x=1 HTTP/1.1`. `Request::$authority` używa nagłówka `Host`, gdy jest obecny, lub części authority URI w żądaniach HTTP/1.0 bez `Host`. PHP otrzymuje ścieżkę i zapytanie w formie origin-form w `$_SERVER['REQUEST_URI']`, podczas gdy `Request::$target` w trybie Dispatcher zachowuje pełny cel.

`http.keepalive_timeout_secs` (domyślnie `60` sekund) ogranicza bezczynne oczekiwanie keep-alive, odczyty nagłówków i przerwy między ramkami treści żądania. Rapira zwraca `408` i zamyka połączenie, jeśli ramka treści żądania nie dotrze przed upływem limitu:

```toml
[http]
keepalive_timeout_secs = 60
```

## Nazwy nagłówków i klucze `$_SERVER`

CGI zamienia nazwę nagłówka na wielkie litery, zastępuje `-` znakiem `_` i dodaje `HTTP_` ([RFC 3875 §4.1.18](https://www.rfc-editor.org/rfc/rfc3875#section-4.1.18)), więc `X-Forwarded-For` staje się `HTTP_X_FORWARDED_FOR`. PHP dodatkowo zamienia `.` na `_`, mapując trzy różne nazwy sieciowe na ten sam klucz:

| W sieci | W PHP |
| --- | --- |
| `X-Forwarded-For` | `$_SERVER['HTTP_X_FORWARDED_FOR']` |
| `X_Forwarded_For` | `$_SERVER['HTTP_X_FORWARDED_FOR']` |
| `X.Forwarded.For` | `$_SERVER['HTTP_X_FORWARDED_FOR']` |

W trybach Classic i Worker Rapira dopuszcza w nazwach nagłówków żądań wyłącznie znaki `A-Z`, `a-z`, `0-9` i `-`. Usuwa każdy nagłówek z innym znakiem (takim jak `_`, `.` lub `~`) przed uruchomieniem PHP. Nie można wyłączyć tej kontroli ani zezwolić na wyjątki. Tryb Dispatcher zachowuje wszystkie nazwy nagłówków, ponieważ nie kopiuje nagłówków do `$_SERVER`.

> [!WARNING]
> Ta kontrola zapobiega atakom przemycania nagłówków, w których klient wysyła `X_Forwarded_For` obok proxy filtrującego wyłącznie `X-Forwarded-For`. Zmień nazwy własnych nagłówków proxy używających podkreśleń na nazwy z łącznikami, zanim dotrą do Rapiry.

Rapira ustawia również zmienne serwera CGI:

- `SERVER_NAME` używa `http.server_name` (domyślnie `localhost`).
- `SERVER_PORT` używa `http.server_port` (domyślnie: port nasłuchu TCP albo `80` dla gniazda Unix).
- Dla klientów na gnieździe Unix `REMOTE_ADDR` wynosi `127.0.0.1`, a `REMOTE_PORT` wynosi `0`.
- `PATH_INFO` nie jest ustawiane. `$_SERVER['HTTPS']` jest zawsze puste, a `REQUEST_SCHEME` to zawsze `http`. Skonfiguruj aplikację, aby odczytywała nagłówki przekazane zza proxy TLS.

Gdy włączone jest [OpenTelemetry](/pl/docs/opentelemetry/#host-spans), Rapira zastępuje przychodzące nagłówki `traceparent` kontekstem spanu serwera hosta, zachowując `tracestate` i `baggage`. Gdy OpenTelemetry jest wyłączone, nagłówki śledzenia trafiają do PHP bez zmian.

## Powtarzane nagłówki

HTTP dopuszcza powtarzane nagłówki, podczas gdy CGI przechowuje jeden ciąg na klucz. Rapira łączy powtarzane nagłówki zgodnie ze składnią:

- **Nagłówki listowe:** łączone przez `, ` (na przykład dwie linie `Accept` stają się `text/*, image/*`; [RFC 9110 §5.3](https://www.rfc-editor.org/rfc/rfc9110#section-5.3)).
- **`Cookie`:** łączone przez `; ` dla parsera ciasteczek PHP.
- **Nagłówki jednowartościowe:** zachowują wyłącznie pierwszą linię `Authorization`, `Proxy-Authorization`, `Content-Type`, `Content-Length`, `Referer` lub `From`.
- **`Host`:** wiele linii `Host` zwraca `400` ([RFC 9112 §3.2](https://www.rfc-editor.org/rfc/rfc9112#section-3.2)).

Sprzeczne linie `Content-Length` zwracają `400` przed przetwarzaniem nagłówków. Wartości nagłówków trafiają do PHP jako niezmodyfikowane surowe bajty, zachowując ciasteczka Latin-1 oraz podpisane wartości nagłówków.

## Treść żądania {#request-bodies}

Rapira egzekwuje `http.max_body_size_mb` (domyślnie `8` MiB, zgodnie z domyślną wartością `post_max_size` w PHP) na całkowitej treści przed uruchomieniem PHP. Surowe treści oraz treści w trybach Classic i Worker są buforowane w pamięci; tryb Dispatcher zapisuje części plikowe `multipart/form-data` na dysku w `http.uploads.dir`. Treści przekraczające limit otrzymują `413` i natychmiast zamykają połączenie.

Rapira sprawdza rozmiar dwukrotnie: najpierw względem zadeklarowanego `Content-Length`, a następnie przy odbiorze fragmentów treści dla żądań chunked.

Rapira obsługuje `Expect: 100-continue` w HTTP/1.1 i sprawdza `Content-Length` przed odpowiedzią `100 Continue`, dzięki czemu zbyt duże przesyłki kończą się kodem `413` przed wysłaniem danych. Rapira ignoruje `Expect: 100-continue` w HTTP/1.0 ([RFC 9110 §10.1.1](https://www.rfc-editor.org/rfc/rfc9110#section-10.1.1)).

```toml
[http]
max_body_size_mb = 8
```

## Przesyłanie odpowiedzi {#response-transmission}

Buforowanie odpowiedzi zależy od trybu wykonania:

- **Tryby Classic i Worker:** Rapira buforuje odpowiedź w pamięci do 1 GiB do zakończenia skryptu lub wywołania `rapira_finish_request()`. Wywołanie PHP `flush()` lub włączenie `ob_implicit_flush(true)` natychmiast wysyła nagłówek odpowiedzi i zbuforowane bajty oraz rozpoczyna strumieniowanie. Po pierwszym wywołaniu `flush()` Rapira łączy zapisy do 64 KiB, opróżnia bufor przy każdym `flush()` i przesyła większe zapisy bezpośrednio. Jeśli odpowiedź bez `flush()` przekroczy 1 GiB, Rapira przerywa żądanie z niekompletną odpowiedzią.
- **Tryb Dispatcher:** Rapira wysyła nagłówek przy pierwszym zapisie treści lub `Exchange::flush()`, a następnie strumieniuje każdy fragment w miarę jego zapisywania przez PHP.

`http.write_timeout_secs` (domyślnie `30` sekund) ogranicza czas, przez jaki pojedynczy zapis do klienta może stać w miejscu, zanim Rapira zamknie połączenie.

Rapira kontroluje ramkowanie wiadomości HTTP. Usuwa `Content-Length` oraz nagłówki specyficzne dla połączenia (`Transfer-Encoding`, `Connection`, `Keep-Alive`, `Upgrade`, `Trailer`, `TE`, `Proxy-Connection`; [RFC 9110 §7.6.1](https://www.rfc-editor.org/rfc/rfc9110#section-7.6.1)). Usuwa także każdy nagłówek wymieniony w `Connection`. Następnie Rapira stosuje własne ramkowanie, dzięki czemu `Connection: content-length` nie może zepsuć granic wiadomości:

- **Tryby Classic i Worker (bez `flush()`):** ustawia `Content-Length` na długość zbuforowanej treści.
- **Tryby Classic i Worker (strumieniowane przez `flush()`):** używa poprawnego zadeklarowanego nagłówka `Content-Length`, gdy PHP go wyśle, albo kodowania transferu chunked w HTTP/1.1 (zakończenia przez zamknięcie połączenia w HTTP/1.0). Jeśli strumień zakończy się przed zadeklarowanym `Content-Length`, Rapira zamyka połączenie. Jeśli PHP zapisze powyżej tej długości, Rapira zapisuje ostrzeżenie w logu i odrzuca nadmiarowe bajty.
- **Tryb Dispatcher z zadeklarowanym `Content-Length`:** używa zadeklarowanej długości. Jeśli treść skończy się przedwcześnie, Rapira zamyka połączenie. Jeśli PHP zapisze powyżej zadeklarowanej długości, Rapira wysyła tylko mieszczące się bajty, kończy odpowiedź i rzuca `ContentLengthExceededError`.
- **Tryb Dispatcher z pojedynczym końcowym zapisem:** oblicza `Content-Length` automatycznie, gdy pierwsze `writeBody()` lub `sendFile()` kończy odpowiedź przed wysłaniem nagłówka przez Rapirę. Odpowiedź zawierająca wyłącznie trailery dostaje `Content-Length: 0`.
- **Strumieniowanie w trybie Dispatcher lub wczesne `flush()`:** używa kodowania transferu chunked w HTTP/1.1 oraz zamyka połączenie po treści w HTTP/1.0.

Dla odpowiedzi `204` i `304` Rapira zawsze usuwa `Content-Length` i nie wysyła treści. Dla odpowiedzi PHP na `HEAD` Rapira nie wysyła treści i nigdy nie wylicza `Content-Length` z odrzuconego wyjścia. Rapira zachowuje `Content-Length` jawnie zadeklarowany przez PHP, chyba że status to `204`/`304` lub ma zastosowanie `[http.compress]`. Dla kwalifikujących się odpowiedzi `304` oraz odpowiedzi `HEAD` o nieznanej długości `[http.compress]` pomija `Content-Encoding` i dodaje `Vary: Accept-Encoding`. Osłabia także silne wartości `ETag`, gdy klient akceptuje kompresję.

Dla [plików statycznych](/pl/docs/static-files/) `HEAD` zwraca rozmiar pliku tylko wtedy, gdy Rapira wybierze odpowiedź bez kompresji. Jeśli Rapira wybierze kompresję, wysyła `Content-Encoding` i pomija `Content-Length`.

Rapira przekazuje pozostałe nagłówki PHP bez zmian, w tym powtarzane nagłówki `Set-Cookie`, `Vary` i `Link`. W trybach Classic i Worker nieprawidłowe nagłówki odpowiedzi są odrzucane z wpisem logu `debug`, podczas gdy reszta odpowiedzi nadal zostaje wysłana. Rapira nie emituje tymczasowych odpowiedzi `1xx` (`103 Early Hints`) ani trailerów HTTP z PHP.

Jeśli worker zatrzyma się lub napotka błąd krytyczny po rozpoczęciu wyjścia, Rapira przerywa połączenie bez terminatora. Nieprzechwycony wyjątek w trybie Worker po rozpoczęciu wyjścia działa tak samo, dzięki czemu klient wykrywa niekompletną odpowiedź.

W trybach Classic i Worker `flush()` uruchamia zarejestrowany callback `header_register_callback()` i blokuje nagłówki odpowiedzi (`headers_sent()` zwraca `true`). Gdy klient rozłączy się podczas zapisu strumieniowego, `connection_aborted()` zwraca `1`, a Rapira zatrzymuje PHP, chyba że ustawiono `ignore_user_abort(true)`.

## Odpowiedzi błędów

Gdy Rapira odrzuci żądanie przed wysłaniem nagłówka odpowiedzi przez PHP, wysyła odpowiedź błędu bez treści z nagłówkami `cache-control: private, no-store` oraz `connection: close`:

| Status | Przyczyna |
| --- | --- |
| `400` | Zduplikowany `Host`, brakujący/pusty `Host` w HTTP/1.1, nieudany odczyt treści lub (w trybie Dispatcher) nieprawidłowa treść multipart, powtórzony `Content-Type` dla żądań multipart albo zduplikowane nazwy parametrów w `Content-Type` lub nagłówkach części. |
| `408` | Treść żądania zablokowała się powyżej `http.keepalive_timeout_secs`. |
| `413` | Treść przekracza `http.max_body_size_mb` lub limit `[http.uploads]`. |
| `431` | Nagłówek żądania przekracza 64 KiB. |
| `500` | Błąd buforowania uploadu w trybie Dispatcher, błąd kompresji, zwolniona wymiana Dispatcher przed nagłówkiem lub błąd PHP przed nagłówkiem. |
| `502` | Pula workerów została zatrzymana, worker PHP zakończył pracę przed wysłaniem nagłówka odpowiedzi albo PHP wysłał końcowy status poniżej `200` (taki jak `101`). |
| `503` | Kolejka puli pozostała pełna przez 30 sekund, budżet 64 MiB treści żądań jest pełny albo żaden worker nie jest gotowy w trakcie opóźnienia po nieudanym rozruchu. W trybie Dispatcher budżet obejmuje również nieodczytane wymiany do czasu wywołania `$exchange->getRequest()`. |

Odpowiedzi `503` dla trybów Classic i Worker podczas opóźnienia po nieudanym rozruchu pomijają `cache-control: private, no-store` i utrzymują otwarte połączenie, chyba że trwa wygaszanie. Odpowiedzi `502` dla statusu PHP poniżej `200` zachowują się tak samo.

## Wczesne kończenie odpowiedzi {#finishing-the-response-early}

`rapira_finish_request(): bool` opróżnia bufory wyjścia i natychmiast wysyła odpowiedź. Handler może wtedy wykonać zadania po odpowiedzi (webhooki, logi audytu, zapisy w pamięci podręcznej) bez opóźniania klienta. Rapira nie udostępnia funkcji `fastcgi_finish_request()` z php-fpm; zastąp ją przez `rapira_finish_request()`:

```php
<?php

header('Content-Type: text/plain');
echo "Order accepted\n";

rapira_finish_request();

// Działa po odebraniu odpowiedzi przez klienta.
$mailer->sendConfirmation($order);
$metrics->flush();
```

`rapira_finish_request()` działa w trybach Classic i Worker, a w trybie Dispatcher rzuca `\Error` (zamiast tego sfinalizuj wymianę). Zobacz [`rapira.stub.php`](https://github.com/rapira-rs/rapira/blob/main/crates/sapi/rapira.stub.php).

Obowiązują trzy ograniczenia:

- **Brak późniejszego wyjścia:** Rapira odrzuca każde wyjście wypisane po `rapira_finish_request()`.
- **Brak dodatkowej współbieżności:** worker pozostaje zajęty aż do powrotu z handlera i nie może wcześniej przyjąć kolejnego żądania. Przenieś wolne zadania do kolejki w tle. Zobacz [Model procesów](/pl/docs/process-model).
- **Błędy handlera bufora wyjścia:** jeśli callback `ob_start()` zawiedzie lub wywoła `exit()` podczas `rapira_finish_request()`, Rapira tłumi wyjście rezerwowe oraz nagłówki i wysyła `500`. Wykonanie odwija stos poza każdy otaczający blok `try`/`catch`, a tryb Worker poddaje instancję aplikacji recyklingowi.
