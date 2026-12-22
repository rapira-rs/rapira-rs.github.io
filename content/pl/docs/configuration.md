---
title: Konfiguracja
description: "Wszystkie klucze rapira.toml, typy, wartości domyślne i reguły walidacji."
---

Przekaż ścieżkę pliku konfiguracyjnego jako jedyny argument do `rapira serve` (spakowany plik wykonywalny wczytuje osadzony `rapira.toml` automatycznie; zobacz [Pakowanie aplikacji](/pl/docs/packing)):

```sh
rapira serve /etc/rapira/rapira.toml
```

Skonfiguruj co najmniej jedną sekcję protokołu: `[http]`, `[grpc]` lub obie. Opcjonalne sekcje to `[kv.<name>]` (magazyn klucz-wartość), `[observability]` (metryki i sondy stanu), `[otel]` (eksport śladów OpenTelemetry), `[server]` (ustawienia całego serwera) i `[log]` (logowanie na stderr). Pominięte klucze używają wbudowanych wartości domyślnych.

> [!NOTE]
> **Aktualizujesz z v0.9?** v0.10 zmienia nazwę `[supervisor]` na `[server]`, `process_control_timeout_secs` na `stop_timeout_secs` oraz `processes` na `workers`, a także usuwa `max_memory_mb` i `io_threads`. Zobacz [Zmiany niezgodne wstecz i aktualizacja](/pl/docs/releases/#v0-10-0-breaking-changes).

## Kompletny `rapira.toml`

Każda włączona pula wymaga `entrypoint`. Niektóre funkcje łączą wpis na liście z tabelą: `"static"` wymaga `[http.static]` (z `root`), `"compress"` przyjmuje opcjonalną tabelę `[http.compress]`, a `"auth"` w gRPC wymaga `[grpc.auth]`.

```toml
[http]
listen = "127.0.0.1:8000"
server_name = "localhost"             # Opcjonalny. Ustawia SERVER_NAME dla PHP.
server_port = 8000                    # Opcjonalny. Domyślnie port nasłuchu TCP.
max_body_size_mb = 8                  # Opcjonalny. Zwraca 413 dla większych treści żądań.
write_timeout_secs = 30               # Opcjonalny. Zamyka połączenia po zablokowanym zapisie.
keepalive_timeout_secs = 60           # Opcjonalny. Ogranicza bezczynne oczekiwanie i odczyty żądań.
middleware = ["compress", "static"]   # Opcjonalny. Działa od warstwy zewnętrznej do wewnętrznej.

[http.static]                         # Wymagana, gdy middleware zawiera "static".
root = "public"                       # Wymagany. Ścieżki względne używają katalogu tego pliku.
forbid = [".php"]                     # Opcjonalny. Przyrostki nigdy nieserwowane jako pliki statyczne.

[http.compress]                       # Opcjonalna, gdy middleware zawiera "compress".
min_size = 1024                       # Opcjonalny. Minimalny rozmiar odpowiedzi w bajtach.
gzip_level = 4                        # Opcjonalny. Poziom kompresji 1..=9.
zstd_level = 3                        # Opcjonalny. Poziom kompresji 1..=19.

[http.sendfile]                       # Opcjonalna. Ustawia katalog główny sendFile() w trybie Dispatcher.
root = "public"                       # Opcjonalny. Domyślnie katalog skryptu wejściowego.

[http.uploads]                        # Opcjonalna. Limity multipart w trybie Dispatcher.
dir = "/var/spool/rapira"             # Opcjonalny. Domyślnie katalog tymczasowy systemu.
max_file_size_mb = 2                  # Opcjonalny. Ogranicza jedną część plikową.
max_field_size_kb = 256               # Opcjonalny. Ogranicza jedną część z polem.
max_files = 20                        # Opcjonalny. Ogranicza części plikowe w żądaniu.
max_parts = 1024                      # Opcjonalny. Ogranicza wszystkie części w żądaniu.
max_part_headers = 32                 # Opcjonalny. Ogranicza nagłówki w części.

[http.pool]                           # Pula workerów dla nasłuchu HTTP.
entrypoint = "index.php"              # Ścieżki względne używają katalogu tego pliku.
mode = "dispatcher"                   # "classic", "worker" lub "dispatcher". Domyślnie: "dispatcher".
workers = 4                           # Stała liczba wątków workerów.
max_requests = 0                      # Poddaje aplikację recyklingowi po tej liczbie jednostek. 0 wyłącza.
max_boot_failures = 5                 # Kolejne nieudane rozruchy przed wyjściem 70. 0 pozwala na nieskończone próby.
request_terminate_timeout_secs = 0    # Limit watchdoga czasu rzeczywistego na jednostkę. 0 wyłącza.
execution_clock = "wall"              # "wall" lub "cpu" dla linuksowych timerów per wątek. Domyślnie: "wall".

[http.pool.env]                       # Opcjonalna. Zmienne środowiskowe puli dla PHP.
APP_ENV = "prod"

[grpc]
listen = "127.0.0.1:50051"
descriptor_set = "api.binpb"          # Wymagany. Ścieżka pliku lub URL http(s) do FileDescriptorSet.
services = ["example.v1.Echo"]        # Opcjonalny. Domyślnie usługi najwyższego poziomu w zestawie.
reflection = false
default_timeout_secs = 30             # Opcjonalny. Termin ważności, gdy klient nie wyśle limitu czasu.
max_timeout_secs = 60                 # Opcjonalny. Górny limit dla limitów czasu klienta.
keepalive_interval_secs = 10          # Opcjonalny. Sekundy bezczynności przed HTTP/2 PING.
keepalive_timeout_secs = 10           # Opcjonalny. Zamyka połączenia bez odpowiedzi na PING.
interceptors = ["auth"]               # Opcjonalny. Działają w kolejności listy.

[grpc.auth]                           # Wymagana, gdy interceptors zawiera "auth".
tokens_file = "grpc-tokens"           # Wymagany. Jeden token bearer w wierszu.

[grpc.pool]
entrypoint = "grpc.php"
mode = "dispatcher"                   # Wymagany tryb dla gRPC.
workers = 4
max_requests = 0
max_boot_failures = 5
request_terminate_timeout_secs = 0
execution_clock = "wall"

[observability]                       # Opcjonalna. Dedykowany wątek bez PHP dla metryk i sond.
listen = "127.0.0.1:9180"             # Wymagany.
keepalive_timeout_secs = 60           # Opcjonalny.

[observability.metrics]               # Włącza GET /metrics. Włącz tę sekcję, sondy lub obie.

[observability.probes]                # Włącza GET /livez i GET /readyz.

[otel]                                # Opcjonalna. Eksport śladów OpenTelemetry OTLP.
endpoint = "http://127.0.0.1:4318"    # Opcjonalny. Domyślnie zmienne OTEL_*, localhost:4318 (HTTP) lub localhost:4317 (gRPC).
protocol = "http/protobuf"            # "http/protobuf", "http/json" lub "grpc".
service_name = "my-php-app"           # Opcjonalna. Nadpisuje OTEL_SERVICE_NAME.

[otel.headers]                        # Opcjonalna. Nagłówki metadanych dla żądań OTLP.
authorization = "Bearer ..."

[kv.cache]                            # Opcjonalna. Współdzielony magazyn KV w pamięci.
driver = "memory"
memory_limit_mb = 64                  # Opcjonalny. Limit wagi w MiB. Domyślnie: 64.
key_limit_bytes = 4096                # Opcjonalny. Maksymalna długość klucza w bajtach. Domyślnie: 4096.
sweep_interval_sec = 60               # Opcjonalny. Interwał czyszczenia wygasłych wpisów w sekundach. 0 wyłącza.

[kv.sessions]                         # Opcjonalna. Magazyn KV oparty na Redis lub Valkey.
driver = "redis"
url = "redis://127.0.0.1:6379/0"      # Wymagany jest jeden z kluczy: url, cluster lub sentinel.
prefix = "sess:"                      # Opcjonalny. Prefiks bajtowy dodawany przed kluczami.
timeout_ms = 5000                     # Opcjonalny. Limit czasu na operację w ms.
connect_timeout_ms = 2000             # Opcjonalny. Limit czasu połączenia przy starcie w ms.

[server]                              # Opcjonalna. Ustawienia całego serwera.
pidfile = "/run/rapira.pid"           # Opcjonalny. Ścieżki względne używają katalogu tego pliku.
stop_timeout_secs = 30                # Łączny termin na wygaszenie połączeń i zamknięcie PHP.

[log]                                 # Opcjonalna. Logowanie na stderr.
level = "error"                       # "error", "warn", "info", "debug" lub "trace". Domyślnie: "error".
format = "plain"                      # "plain" lub "json". Domyślnie: "plain".

[log.targets]                         # Opcjonalna. Nadpisania poziomu dla poszczególnych celów.
php = "debug"
http = "warn"
```

## Sekcja `[http]`

Definiuje nasłuch HTTP, tożsamość serwera CGI, limity treści i łańcuch middleware.

| Klucz | Typ | Domyślnie | Znaczenie |
| --- | --- | --- | --- |
| `listen` | tekst | `"127.0.0.1:8000"` | Adres bindowania: `host:port` (IPv4 lub IPv6 w nawiasach, jak `[::1]:8000`), `:port` (wszystkie IPv4), `[::]:8080` (wszystkie IPv6) albo `unix:/run/rapira.sock` (tylko Linux i macOS; Windows obsługuje tylko TCP). Odrzuca nazwy hostów i same numery portów. |
| `server_name` | tekst | `"localhost"` | Wartość dla `$_SERVER['SERVER_NAME']`. |
| `server_port` | liczba całkowita | port nasłuchu lub `80` dla `unix:` | Wartość dla `$_SERVER['SERVER_PORT']`. Ustaw, gdy proxy używa innego portu. |
| `max_body_size_mb` | liczba całkowita | `8` | Maksymalna treść żądania w MiB (minimum `1`). Większe treści otrzymują `413`. |
| `write_timeout_secs` | liczba całkowita | `30` | Maksymalny czas zablokowanego zapisu (`1` do `86400`) przed zamknięciem połączenia. |
| `keepalive_timeout_secs` | liczba całkowita | `60` | Limit czasu (`1` do `86400`) dla bezczynnego oczekiwania keep-alive, odczytu nagłówków i przerw między ramkami treści żądania. Zablokowana treść otrzymuje `408` przed zamknięciem. |
| `middleware` | lista tekstów | pusta | Middleware działające przed PHP w kolejności listy (`"static"`, `"compress"`). Odrzuca duplikaty, nieznane nazwy, brakujące wymagane tabele i nieużywane tabele middleware. |

### Tabela `[http.static]`

Serwuje pasujące pliki dla `GET` i `HEAD` przed uruchomieniem PHP. Ukryte ścieżki, ścieżki katalogów i niepasujące żądania trafiają do PHP. Zobacz [Pliki statyczne](/pl/docs/static-files).

| Klucz | Typ | Domyślnie | Znaczenie |
| --- | --- | --- | --- |
| `root` | tekst | wymagany | Serwowany katalog. Ścieżki względne używają katalogu pliku konfiguracyjnego jako podstawy. Musi istnieć i być przeszukiwalny przy starcie. |
| `forbid` | lista tekstów | `[".php"]` | Przyrostki nigdy nieserwowane jako pliki statyczne. Każdy wpis zaczyna się od `.`, ma co najmniej dwa znaki i nie zawiera `/` ani białych znaków. Dopasowanie nie rozróżnia wielkości liter ASCII; jawna lista zastępuje domyślną. |

### Tabela `[http.compress]` {#http-compress}

Kompresuje odpowiedzi HTTP algorytmem `zstd` lub `gzip` zgodnie z `Accept-Encoding`. Dodaj `"compress"` do `http.middleware`, aby włączyć ustawienia domyślne. Tabela `[http.compress]` jest opcjonalna. `http.middleware` działa od warstwy zewnętrznej do wewnętrznej. Umieść `"compress"` przed `"static"` (`["compress", "static"]`), aby kompresować pliki statyczne i odpowiedzi PHP. Umieść `"compress"` po `"static"`, aby kompresować tylko odpowiedzi PHP.

Rapira kompresuje wyłącznie odpowiedzi `2xx` inne niż od `204` do `206`. Pomija `Cache-Control: no-transform`, istniejące `Content-Encoding` lub `Content-Range`, `Content-Digest` lub `Repr-Digest` oraz wycinki bajtów `sendFile()` w trybie Dispatcher. Wywołania `sendFile()` dla całego pliku oraz odpowiedzi strumieniowe w trybie Dispatcher są kompresowane normalnie. Dla odpowiedzi `HEAD` innych niż `304` Rapira sprawdza `min_size` względem pominiętej długości treści, jeśli jest dostępna, i pomija `Content-Encoding`, gdy długość nie jest znana. Kwalifikujące się odpowiedzi `304` oraz odpowiedzi `HEAD` o nieznanej długości nadal otrzymują `Vary: Accept-Encoding`. Rapira osłabia ich silne wartości `ETag`, gdy klient akceptuje kompresję.

| Klucz | Typ | Domyślnie | Znaczenie |
| --- | --- | --- | --- |
| `min_size` | liczba całkowita | `1024` | Minimalny rozmiar odpowiedzi w bajtach przed zastosowaniem kompresji. |
| `gzip_level` | liczba całkowita | `4` | Poziom kompresji gzip (`1` do `9`). |
| `zstd_level` | liczba całkowita | `3` | Poziom kompresji zstd (`1` do `19`). |

### Tabela `[http.sendfile]` {#the-http-sendfile-table}

Ogranicza katalog, z którego `Rapira\Http\Exchange::sendFile()` może czytać w trybie Dispatcher. Tryby Classic i Worker przyjmują tę tabelę bez efektu. Rapira rozwiązuje katalog główny raz na instancję aplikacji przy pierwszym wywołaniu `sendFile()`, a każdą żądaną ścieżkę rozwiązuje przy każdym wywołaniu. Zmiany dowiązań symbolicznych katalogu głównego zaczynają działać przy następnym starcie lub przeładowaniu aplikacji.

| Klucz | Typ | Domyślnie | Znaczenie |
| --- | --- | --- | --- |
| `root` | tekst | katalog `http.pool.entrypoint` | Dozwolony katalog główny dla `sendFile()`. Ścieżki względne używają katalogu pliku konfiguracyjnego jako podstawy. |

Jeśli katalog główny nie istnieje przy pierwszym wywołaniu `sendFile()`, Rapira zapisuje ostrzeżenie w logu. Następnie odrzuca każdą ścieżkę do kolejnego startu lub przeładowania aplikacji. Utwórz katalog przed uruchomieniem Rapiry.

### Tabela `[http.uploads]` {#the-http-uploads-table}

Ustawia limity parsowania `multipart/form-data` po stronie hosta w trybie Dispatcher. Tryby Classic i Worker parsują treści multipart w PHP z użyciem limitów z `php.ini` i odrzucają tę tabelę przy starcie.

| Klucz | Typ | Domyślnie | Znaczenie |
| --- | --- | --- | --- |
| `dir` | tekst | systemowy katalog tymczasowy | Katalog bazowy przesyłanych plików. Ścieżki względne zaczynają się w katalogu pliku konfiguracyjnego. Każdy serwer utrzymuje wyłączną blokadę katalogu `rapira-spool-<pid>` lub `rapira-spool-<pid>-<n>`, jeśli nazwa jest zajęta. Przy uruchomieniu Rapira usuwa nieaktualne katalogi tylko wtedy, gdy może je zablokować. Podczas zamykania Rapira usuwa swój katalog po zwolnieniu ostatniego przesłanego pliku. |
| `max_file_size_mb` | liczba całkowita | `2` | Maksymalny rozmiar jednej części plikowej w MiB. |
| `max_field_size_kb` | liczba całkowita | `256` | Maksymalny rozmiar jednego pola formularza w KiB. |
| `max_files` | liczba całkowita | `20` | Maksymalna liczba części plikowych w żądaniu. |
| `max_parts` | liczba całkowita | `1024` | Maksymalna łączna liczba części w żądaniu. |
| `max_part_headers` | liczba całkowita | `32` | Maksymalna liczba nagłówków w części. |

Każdy limit musi wynosić co najmniej `1`. Żądania przekraczające dowolny limit otrzymują `413`.

### Tabela `[http.pool]` {#http-pool}

Konfiguruje pulę wątków workerów PHP dla HTTP. Zobacz [Model procesów](/pl/docs/process-model).

| Klucz | Typ | Domyślnie | Znaczenie |
| --- | --- | --- | --- |
| `entrypoint` | tekst | wymagany | Ścieżka skryptu wejściowego PHP (zwykły plik z prawem odczytu). Ścieżki względne używają katalogu pliku konfiguracyjnego jako podstawy. |
| `mode` | `"classic"` \| `"worker"` \| `"dispatcher"` | `"dispatcher"` | Tryb wykonania (`classic`, `worker` lub `dispatcher`). Zobacz [Tryby wykonania](/pl/docs/execution-modes). |
| `workers` | liczba całkowita | dostępne rdzenie CPU lub `1` | Liczba wątków workerów (minimum `1`). Użycie więcej niż jednego workera we wszystkich pulach z włączonym OPcache wymaga PHP 8.4.29+, 8.5.14+ lub 8.6.1+; w starszych wydaniach poprawkowych ustaw łączną liczbę workerów na `1` albo ustaw `opcache.enable = 0` w `php.ini`. |
| `max_requests` | liczba całkowita | `0` | Próg recyklingu aplikacji w trybach Worker i Dispatcher. Rapira dodaje losowe przesunięcie do połowy limitu, aby uniknąć jednoczesnych recyklingów. Classic ignoruje go; `0` go wyłącza. |
| `max_boot_failures` | liczba całkowita | `5` | Kolejne nieudane rozruchy przed wyjściem `70` (gdy pula nie obsłużyła jeszcze żadnej jednostki). Udany rozruch resetuje licznik. Classic ignoruje go; `0` wyłącza limit. |
| `request_terminate_timeout_secs` | liczba całkowita | `0` | Limit watchdoga czasu rzeczywistego (`0` do `86400`) na jednostkę. Przerywa PHP i wybudza zablokowane zapisy po limicie; wychodzi z kodem `124`, jeśli każdy worker pozostaje zablokowany po kolejnych 5 sekundach. `0` wyłącza. |
| `execution_clock` | `"wall"` \| `"cpu"` | `"wall"` | Zegar dla `max_execution_time` w PHP na kompilacjach dla Linuksa z timerami per wątek. `"wall"` zlicza czas rzeczywisty. `"cpu"` zlicza wyłącznie czas CPU wątku workera, wyłączając `sleep()` i oczekiwanie I/O. Kompilacje inne niż Linux przyjmują `"cpu"` i używają zachowania timera platformy. |
| `[http.pool.env]` | tabela tekst na tekst | pusta | Zmienne środowiskowe puli dla PHP. Zobacz [Tabela `[http.pool.env]`](#http-pool-env). |

### Tabela `[http.pool.env]` {#http-pool-env}

Klucze są nazwami zmiennych środowiskowych, a wartości muszą być ciągami znaków (wartości innego typu powodują błąd startu). Rapira nie rozwija `$VAR` ani `${VAR}` w wartościach.

```toml
[http.pool.env]
APP_ENV = "prod"
APP_DEBUG = "0"
```

Start odrzuca puste nazwy, nazwy zawierające `=` lub NUL oraz wartości zawierające NUL.

Zmienne puli dotyczą wyłącznie własnej puli (`[http.pool.env]` jest odizolowana od workerów gRPC, a `[grpc.pool.env]` od workerów HTTP). Wpisy puli nadpisują zmienne środowiskowe startowe o tej samej nazwie. Pozostałe zmienne startowe pozostają widoczne dla `getenv()`, startowego `$_SERVER` i startowego `$_ENV` (gdy `variables_order` zawiera `E`).

W trybach Classic i Worker tablica `$_SERVER` każdego żądania zawiera wpisy `[http.pool.env]` i żadnych innych zmiennych środowiskowych procesu. Zmienne żądania nadpisują wpisy puli o tej samej nazwie (na przykład `SERVER_SOFTWARE = "x"` nadal daje `$_SERVER['SERVER_SOFTWARE'] === 'Rapira'`, podczas gdy `getenv('SERVER_SOFTWARE')` zwraca `'x'`). W trybie Dispatcher `$_SERVER` zachowuje swoje wartości startowe wraz z `[http.pool.env]`.

`getenv()` sprawdza najpierw lokalne dla wątku zapisy `putenv()`, potem `[http.pool.env]`, a następnie środowisko startowe procesu. `putenv()` trwa przez jedno żądanie w trybie Classic i jedną instancję aplikacji w trybie Worker lub Dispatcher bez zmieniania środowiska systemu operacyjnego. `${NAME}` w `parse_ini_file()` i `parse_ini_string()` czyta tę samą warstwową tabelę. Biblioteki natywne oraz procesy potomne bez jawnego środowiska dziedziczą wyłącznie środowisko startowe systemu operacyjnego. Przekaż `getenv()` do `proc_open()`, aby przekazać dalej wartości puli i `putenv()`.

Zmienne startowe procesu, takie jak `LD_PRELOAD` lub `MIMALLOC_*`, `${VAR}` w `php.ini` oraz odczyty rozszerzeń w `MINIT` uruchamiają się przed wejściem wątków workerów do swoich pul. Żadne z nich nie widzi `[http.pool.env]`.

## Sekcja `[grpc]` {#grpc}

Włącza gRPC, gRPC-Web i Connect na jednym nasłuchu. Zobacz [gRPC](/pl/docs/grpc).

| Klucz | Typ | Domyślnie | Znaczenie |
| --- | --- | --- | --- |
| `listen` | tekst | `"127.0.0.1:50051"` | Adres TCP lub ścieżka gniazda `unix:` (taka sama składnia jak `http.listen`; wyłącznie TCP na Windowsie). |
| `descriptor_set` | tekst | wymagany | Ścieżka pliku lub URL `http://`/`https://` binarnego `google.protobuf.FileDescriptorSet` z importami (`buf build --as-file-descriptor-set` lub `protoc --include_imports`). Zobacz [Wczytywanie z adresu URL](/pl/docs/grpc#descriptor-set-url). |
| `services` | lista tekstów | nieustawiony | W pełni kwalifikowane nazwy obsługiwanych usług. Domyślnie usługi w plikach nieimportowanych przez żaden inny plik w zestawie. Musi być niepusta, gdy jest ustawiona. |
| `reflection` | boolean | `false` | Włącza `grpc.reflection.v1` i `v1alpha`. |
| `default_timeout_secs` | liczba całkowita | nieustawiony | Termin ważności dla wywołań bez limitu czasu klienta. Brak ustawienia oznacza brak terminu ważności. |
| `max_timeout_secs` | liczba całkowita | nieustawiony | Górny limit dla limitów czasu klienta. Brak ustawienia oznacza brak górnego limitu. |
| `keepalive_interval_secs` | liczba całkowita | `10` | Sekundy bezczynności (`1` do `86400`) przed wysłaniem HTTP/2 keepalive PING (tylko HTTP/2). |
| `keepalive_timeout_secs` | liczba całkowita | `10` | Sekundy (`1` do `86400`) oczekiwania na odpowiedź na PING przed zamknięciem połączenia. |
| `interceptors` | lista tekstów | pusta | Interceptory przed PHP w kolejności listy (tylko `"auth"`). Odrzuca duplikaty, nieznane nazwy, brakujące tabele i nieużywaną sekcję `[grpc.auth]`. |

Start kończy się błędem, jeśli Rapira nie może odczytać, pobrać lub zdekodować zestawu deskryptorów, jeśli brakuje importów albo zestaw nie definiuje żadnej usługi do obsługi. Start kończy się błędem również wtedy, gdy `services` wymienia brakującą nazwę, duplikat lub wbudowaną usługę kontroli stanu albo refleksji, lub gdy `default_timeout_secs` przekracza `max_timeout_secs`.

### Tabela `[grpc.auth]` {#grpc-auth}

Wymaga prawidłowego tokena bearer przed wywołaniem PHP. Zobacz [Uwierzytelnianie](/pl/docs/grpc#authentication).

| Klucz | Typ | Domyślnie | Znaczenie |
| --- | --- | --- | --- |
| `tokens_file` | tekst | wymagany | Ścieżka do pliku z jednym [tokenem bearer RFC 6750](https://www.rfc-editor.org/rfc/rfc6750#section-2.1) na wiersz (co najmniej jeden token). Ścieżki względne używają katalogu pliku konfiguracyjnego jako podstawy. Przycina białe znaki oraz pomija puste wiersze i komentarze `#`. |

### Tabela `[grpc.pool]` {#grpc-pool}

Używa tych samych kluczy i wartości domyślnych co [`[http.pool]`](#http-pool) z wymaganym `entrypoint` i `mode = "dispatcher"` (Rapira odrzuca tryby Classic i Worker). `[grpc.pool.env]` stosuje te same reguły co [`[http.pool.env]`](#http-pool-env).

HTTP i gRPC mogą działać razem w jednym serwerze z osobnymi pulami i skryptami wejściowymi. Rapira wczytuje zestaw deskryptorów i plik tokenów raz przy starcie; zrestartuj Rapirę po ich zmianie.

## Sekcja `[observability]` {#observability}

Uruchamia dedykowany wątek bez PHP (`rapira-obs`) serwujący metryki oraz sondy stanu przez HTTP. Wymaga `[http]` lub `[grpc]` w tym samym pliku. Zobacz [Metryki i kontrole stanu](/pl/docs/observability).

| Klucz | Typ | Domyślnie | Znaczenie |
| --- | --- | --- | --- |
| `listen` | tekst | wymagany | Adres bindowania w składni `http.listen` (wyłącznie TCP na Windowsie). Nie może kolidować z `http` ani `grpc`. |
| `keepalive_timeout_secs` | liczba całkowita | `60` | Limit czasu (`1` do `86400`) dla bezczynnego oczekiwania i odczytów nagłówków. |
| `[observability.metrics]` | pusta tabela | nieobecna | Włącza `GET /metrics` w formacie tekstowym Prometheus. |
| `[observability.probes]` | pusta tabela | nieobecna | Włącza `GET /livez` i `GET /readyz`. |

Włącz co najmniej jedną podtabelę. Żadna podtabela nie przyjmuje kluczy.

## Sekcja `[otel]` {#otel}

Konfiguruje eksport śladów OTLP dla spanów serwera HTTP i gRPC po stronie hosta oraz wywołań PHP `Rapira\OpenTelemetry\export_span()`. Wymaga `[http]` lub `[grpc]` w tym samym pliku. Zobacz [OpenTelemetry](/pl/docs/opentelemetry/).

| Klucz | Typ | Domyślnie | Znaczenie |
| --- | --- | --- | --- |
| `endpoint` | tekst | nieustawiony | Adres URL OTLP `http://` lub `https://` z nazwą hosta. Dopisuje `/v1/traces` dla pustych ścieżek lub `/` w protokołach HTTP oraz usuwa końcowy `/` dla `grpc`. Nadpisuje `OTEL_EXPORTER_OTLP_TRACES_ENDPOINT` i `OTEL_EXPORTER_OTLP_ENDPOINT`. |
| `protocol` | `"http/protobuf"` \| `"http/json"` \| `"grpc"` | `"http/protobuf"` | Protokół transportowy OTLP. Nadpisuje `OTEL_EXPORTER_OTLP_TRACES_PROTOCOL` i `OTEL_EXPORTER_OTLP_PROTOCOL`. |
| `service_name` | tekst | nieustawiony | Niepusty atrybut zasobu `service.name`. Nadpisuje `OTEL_SERVICE_NAME` i `OTEL_RESOURCE_ATTRIBUTES`. Gdy wszystkie trzy nie są ustawione, domyślna wartość to `unknown_service:<executable>` (zazwyczaj `unknown_service:rapira`). |
| `[otel.headers]` | tabela tekst na tekst | pusta | Nagłówki metadanych HTTP lub gRPC wysyłane z eksportami OTLP. Łączy się z `OTEL_EXPORTER_OTLP_TRACES_HEADERS` (lub `OTEL_EXPORTER_OTLP_HEADERS`, gdy nie jest ustawiona); nagłówki ze zmiennych środowiskowych nadpisują pasujące klucze. |

Rapira aktywuje OpenTelemetry, gdy obecna jest sekcja `[otel]`, ustawiono `OTEL_TRACES_EXPORTER=otlp` lub niepusta jest zmienna punktu końcowego OTLP, chyba że `OTEL_SDK_DISABLED=true` albo `OTEL_TRACES_EXPORTER=none`. Próbkowanie, grupowanie w partie, kompresję, limity czasu eksportu, limity spanów i atrybuty zasobu konfiguruj za pomocą standardowych zmiennych środowiskowych `OTEL_*`. Zobacz [Konfiguracja i zmienne środowiskowe `OTEL_*`](/pl/docs/opentelemetry/#configuration).

## Sekcja `[kv]` {#kv}

Konfiguruje nazwane magazyny klucz-wartość dostępne z PHP przez `\Rapira\Kv\get_client()`. Wymaga `[http]` lub `[grpc]` w tym samym pliku. Dodaj jedną lub więcej podtabel `[kv.<name>]` z wymaganym kluczem `driver` (`"memory"` lub `"redis"`). Pusta tabela `[kv]` powoduje błąd startu. Zobacz [Magazyn klucz-wartość](/pl/docs/kv/).

### `driver = "memory"` {#kv-memory}

| Klucz | Typ | Domyślnie | Znaczenie |
| --- | --- | --- | --- |
| `driver` | tekst | wymagany | Musi mieć wartość `"memory"`. |
| `memory_limit_mb` | liczba całkowita | `64` | Maksymalna waga w bajtach w MiB na wszystkich shardach (minimum `1`). |
| `key_limit_bytes` | liczba całkowita | `4096` | Maksymalna długość klucza w bajtach (minimum `1`). |
| `value_limit_mb` | liczba całkowita | limit shardu | Maksymalny rozmiar wartości w MiB (minimum `1`). Domyślnie odejmuje `key_limit_bytes` i `128` bajtów narzutu od pojemności przyjmowania shardu. |
| `sweep_interval_sec` | liczba całkowita | `60` | Interwał skanowania wygasłych wpisów w tle w sekundach (`0` do `86400`; `0` wyłącza). |

### `driver = "redis"` {#kv-redis}

| Klucz | Typ | Domyślnie | Znaczenie |
| --- | --- | --- | --- |
| `driver` | tekst | wymagany | Musi mieć wartość `"redis"`. |
| `url` | tekst | nieustawiony | Adres URL w trybie standalone: `redis://`, `rediss://` lub `redis+unix://` (`redis+unix://` działa tylko na Linuksie i macOS). |
| `cluster` | lista tekstów | nieustawiony | Niepusta lista początkowych adresów URL dla Redis Cluster. |
| `sentinel` | lista tekstów | nieustawiony | Niepusta lista adresów URL Redis Sentinel (wymaga `service_name`). |
| `service_name` | tekst | nieustawiony | Nazwa usługi głównego węzła (primary) Sentinel (tylko w trybie Sentinel). |
| `username` | tekst | nieustawiony | Nazwa użytkownika ACL w Redis. |
| `password` | tekst | nieustawiony | Hasło Redis (ukrywane w błędach startu i logach). |
| `db` | liczba całkowita | `0` (lub ścieżka URL) | Indeks bazy danych (`>= 0`; odrzucany w trybie Cluster). |
| `prefix` | tekst | `""` | Prefiks bajtowy dodawany przed każdym kluczem i usuwany z wyników. |
| `timeout_ms` | liczba całkowita | `5000` | Limit czasu na operację w milisekundach (`1` do `86400000`). |
| `connect_timeout_ms` | liczba całkowita | `2000` | Limit czasu połączenia przy starcie, odzyskiwaniu Cluster i odświeżaniu Sentinel w milisekundach (`1` do `86400000`). |
| `resp3` | boolean | parametr URL (lub `false`) | `true` włącza RESP3 we wszystkich topologiach; `false` wymusza RESP2 w trybie standalone i Cluster; pominięcie `resp3` dziedziczy protokół z URL i odrzuca mieszane protokoły węzłów początkowych Cluster. |
| `key_limit_bytes` | liczba całkowita | `524288` | Maksymalna długość klucza w bajtach (minimum `1`; domyślnie 512 KiB). |
| `value_limit_mb` | liczba całkowita | `512` | Maksymalny rozmiar wartości w MiB (`1` do `512`). |

## Sekcja `[server]` {#server}

Ustawienia procesu dla całego serwera. Zobacz [Wdrożenie produkcyjne](/pl/docs/deployment).

| Klucz | Typ | Domyślnie | Znaczenie |
| --- | --- | --- | --- |
| `pidfile` | tekst | brak | Zwykły plik z PID serwera. Ścieżki względne zaczynają się w katalogu pliku konfiguracyjnego. Jeśli ustawiono, każdy działający serwer potrzebuje osobnego pliku. |
| `stop_timeout_secs` | liczba całkowita | `30` | Łączny termin zamknięcia w sekundach (`1` do `86400`). |

Połączenia wygasają przez `stop_timeout_secs - 5` sekund lub przez połowę `stop_timeout_secs`, gdy wartość jest poniżej 10 sekund. Domyślne `30` sekund daje 25 sekund na wygaszanie i 5 sekund na zamknięcie PHP.

## Sekcja `[log]` {#log}

Steruje logowaniem na stderr. Zobacz [Logi](/pl/docs/logging).

| Klucz | Typ | Domyślnie | Znaczenie |
| --- | --- | --- | --- |
| `level` | `"error"` \| `"warn"` \| `"info"` \| `"debug"` \| `"trace"` | `"error"` | Globalny poziom logowania dla wszystkich celów. |
| `format` | `"plain"` \| `"json"` | `"plain"` | Czytelne linie terminalowe (`plain`) lub jeden obiekt JSON na wiersz (`json`). |
| `[log.targets]` | tabela cel na poziom | pusta | Nadpisania poziomu dopasowywane po prefiksie dla poszczególnych celów. Zobacz [Nadpisania dla poszczególnych celów](/pl/docs/logging#per-target-overrides). |

Klucze `[log.targets]` muszą zaczynać się od litery, cyfry lub `_` i zawierać wyłącznie litery, cyfry, `_`, `:`, `.` albo `-`. W TOML ujmuj w cudzysłów klucze zawierające `:` lub `.`:

```toml
[log.targets]
"h2::proto" = "debug"
```

`RUST_LOG` zastępuje `level` i `[log.targets]` dla jednego uruchomienia. Niepusty `NO_COLOR` wyłącza kolory ANSI w formacie `plain`.

## Reguły walidacji

Rapira odrzuca nieznane tabele, nieznane klucze, błędnie umieszczone klucze i nieprawidłowe wartości przy starcie zamiast wracać do wartości domyślnych. Jedynymi tabelami z otwartymi kluczami są `[http.pool.env]`, `[grpc.pool.env]`, `[otel.headers]`, `[kv]` (której klucze nazywają tabele magazynów `[kv.<name>]` ze ścisłymi kluczami dla każdego sterownika) i `[log.targets]`. Tabele `env` pul odrzucają puste nazwy, nazwy z `=` lub NUL oraz wartości z NUL. `[otel.headers]` wymaga prawidłowych nazw i wartości nagłówków HTTP. `[log.targets]` akceptuje nazwy celów zgodne z [`[log]`](#log).

Liczby workerów, rozmiary treści i limity uploadu muszą wynosić co najmniej `1`. Każdy klucz `*_secs` i `sweep_interval_sec` akceptują zakres od `1` do `86400`, a `request_terminate_timeout_secs` i `sweep_interval_sec` akceptują też `0`. Każdy klucz `*_ms` akceptuje zakres od `1` do `86400000`.

> [!WARNING]
> Rapira odczytuje `rapira.toml` raz przy starcie. Sygnały przeładowania (`SIGHUP`, `SIGUSR2`) nie wczytują ponownie konfiguracji; zrestartuj Rapirę po edycji `rapira.toml`.

## Ścieżki względne {#relative-paths}

Ścieżki względne rozwiązują się względem katalogu zawierającego `rapira.toml` dla: punktów wejścia pul, ścieżek plikowych `grpc.descriptor_set`, `grpc.auth.tokens_file`, `server.pidfile`, `http.static.root`, `http.sendfile.root`, `http.uploads.dir` oraz względnych ścieżek nasłuchu `unix:`. Wartość `grpc.descriptor_set` zaczynająca się od `http://` lub `https://` jest adresem URL, a nie ścieżką pliku.

Gdy spakowany plik binarny działa z VFS `/app`, ścieżki względne rozwiązują się pod `/app` dla punktów wejścia, `http.static.root`, `http.sendfile.root`, ścieżek plikowych `grpc.descriptor_set` i `grpc.auth.tokens_file`. `http.uploads.dir`, `server.pidfile` i gniazda `unix:` zawsze używają zapisywalnych ścieżek hosta. Zobacz [Pakowanie aplikacji](/pl/docs/packing#vfs).

> [!TIP]
> Trzymanie `rapira.toml` wewnątrz katalogu aplikacji pozwala zapisywać przenośne ścieżki względne, które nadal działają po przeniesieniu katalogu.
