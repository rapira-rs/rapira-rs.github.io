---
title: Wdrożenie produkcyjne
description: Produkcyjna konfiguracja jednostki systemd w Linuksie i usługi Windows, układ konfiguracji, reverse proxy, przeładowania bez przestoju, logi JSON, kontrole stanu, metryki i recykling workerów.
---

Ten przewodnik przedstawia produkcyjne wdrożenie na Linuksie z użyciem systemd, reverse proxy, logów JSON, sond stanu i recyklingu workerów. Najpierw zainstaluj Rapirę zgodnie z instrukcją [Instalacja](/pl/docs/intro/installation).

Dla kontenerów użyj `ghcr.io/rapira-rs/rapira` (tagów `trixie`, `alpine` lub `distroless` bez uprawnień roota, na przykład `php8.6-distroless` i `distroless`) z `--read-only --tmpfs /tmp:rw,mode=1777`. Zawsze przekazuj `--init`, aby proces init zbierał zakończone procesy potomne. Użyj polityki restartów środowiska uruchomieniowego kontenerów zamiast systemd. Zobacz [Docker](/pl/docs/intro/installation#docker), [Obrazy Alpine](/pl/docs/intro/installation#alpine) i [Obrazy Distroless](/pl/docs/intro/installation#distroless).

## Jednostka systemd

Rapira zastępuje php-fpm. Systemd monitoruje pojedynczy proces `rapira` bezpośrednio bez osobnego menedżera procesów.

Pakiety `.deb` i `.rpm` instalują `/usr/bin/rapira` oraz osadzone środowisko uruchomieniowe PHP bez jednostki usługi ani `php.ini`. Zobacz [Instalacja](/pl/docs/intro/installation).

Utwórz `/etc/systemd/system/rapira.service`:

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

Przeładuj systemd i uruchom usługę:

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now rapira
```

Kluczowe ustawienia jednostki:

- `Type=exec`: Rapira działa na pierwszym planie, więc `$MAINPID` to proces serwera.
- `ExecReload`: `systemctl reload rapira` wysyła `SIGUSR2` w celu przeładowania bez przestoju.
- `KillMode=mixed`: wysyła `SIGTERM` wyłącznie do Rapiry, aby potomkowie `proc_open()` działali dalej podczas wygaszania, a po zakończeniu Rapiry lub upływie `TimeoutStopSec` wysyła `SIGKILL`.
- `Restart=on-failure`: restartuje po awariach bez restartu po normalnym zatrzymaniu.
- `RuntimeDirectory=rapira`: tworzy `/run/rapira` przy starcie i usuwa go przy zatrzymaniu (używany niżej dla pidfile i gniazda Unix).
- `Environment=PHPRC`: wskazuje PHP na `/etc/rapira/php.ini`.

Ustaw `MemoryMax=` i `CPUQuota=` w jednostce (lub limity kontenera), aby ograniczyć zasoby serwera.

Wszystkie nasłuchy, gniazda klientów i workery PHP ZTS współdzielą jedną tablicę deskryptorów plików procesu. Rapira podnosi przy starcie miękki limit `RLIMIT_NOFILE` w stronę twardego limitu, maksymalnie do `524288`. Podnieś twardy limit przez `LimitNOFILE=` w systemd lub `--ulimit nofile=` w kontenerach, aby obsłużyć większą współbieżność.

> [!TIP]
> **Uruchamianie jako użytkownik inny niż root**
>
> Ustaw `User=` i `Group=` w sekcji `[Service]`. Systemd nadaje temu użytkownikowi własność `/run/rapira/` (`RuntimeDirectory`), dzięki czemu może tworzyć pidfile i gniazda Unix bez praw zapisu do `/run`.

Aby uruchamiać wiele aplikacji na jednym hoście, użyj jednostki szablonowej, takiej jak `rapira@.service`, z `RuntimeDirectory=rapira-%i`. Nadaj każdej instancji własny plik konfiguracyjny, adres nasłuchu oraz ścieżki `/run/rapira-<instance>/` dla gniazd i plików pidfile.

## Usługa Windows {#windows-service}

Na Windowsie Rapira działa na pierwszym planie i zatrzymuje się po zdarzeniach sterowania konsolą `Ctrl-C` oraz `Ctrl-Break`. Użyj wrappera usług Windows, takiego jak [WinSW](https://github.com/winsw/winsw), aby uruchamiać `rapira.exe serve` jako usługę Windows.

Przekaż bezwzględną ścieżkę do `rapira.toml` w poleceniu usługi. Skonfiguruj wrapper tak, aby wysyłał zdarzenie sterowania konsolą podczas zamykania. Ustaw limit czasu zatrzymania usługi wyższy niż `[server].stop_timeout_secs`, aby Rapira dokończyła wygaszanie połączeń i zamknięcie PHP.

Na Windowsie zrestartuj usługę, aby wdrożyć nowy kod lub konfigurację, ponieważ sygnały przeładowania nie istnieją. Adresy nasłuchu na Windowsie akceptują wyłącznie adresy TCP (`host:port` lub `:port`).

## Ścieżki konfiguracji

Ten układ umieszcza `rapira.toml` i `php.ini` w `/etc/rapira/` oraz ustawia `PHPRC=/etc/rapira`. Niespakowany plik binarny `rapira` nie ma wkompilowanej ścieżki konfiguracji; przekaż dowolny plik do `rapira serve` i ustaw `PHPRC`, aby PHP znalazło `php.ini`. Zobacz [Pakowanie aplikacji](/pl/docs/packing), aby osadzić konfigurację i kod w jednym pliku wykonywalnym.

Rapira działa bez `php.ini` i domyślnie loguje błędy PHP zamiast wypisywać je w odpowiedziach. Utwórz `/etc/rapira/php.ini`, aby skonfigurować OPcache, `memory_limit` lub strefy czasowe. W PHP 8.4 ładuj `opcache.so` przez `zend_extension` (PHP 8.5 i PHP 8.6 zawierają OPcache w `libphp`; zobacz [php.ini](/pl/docs/intro/installation#php-ini)).

Ścieżki względne (`entrypoint`, `server.pidfile`, względne gniazda `unix:`) rozwiązują się względem katalogu zawierającego `rapira.toml`. Gdy `rapira.toml` znajduje się w `/etc/rapira/` poza katalogiem aplikacji, użyj bezwzględnej ścieżki `entrypoint`.

Każde żądanie Classic oraz każda instancja aplikacji Worker lub Dispatcher startuje w rozwiązanym katalogu skryptu wejściowego, a operacje plikowe PHP używają tego lokalnego dla wątku katalogu. Wywołanie `proc_open()` bez `$cwd` uruchamia potomków w `WorkingDirectory=` systemd. Przekaż `getcwd()` jako `$cwd`, aby użyć katalogu aplikacji. Zobacz [Konfiguracja](/pl/docs/configuration).

## Reverse proxy

Rapira przyjmuje czysty HTTP i nie kończy TLS. Umieść [proxy kończące TLS](https://en.wikipedia.org/wiki/TLS_termination_proxy) (nginx, Caddy, HAProxy lub chmurowy load balancer) przed Rapirą przez pętlę zwrotną lub gniazdo Unix:

```toml
[http]
listen = "127.0.0.1:8000"
# listen = "unix:/run/rapira/rapira.sock"
```

Rapira blokuje plik `<socket>.rapira-lock` na czas sprawdzania ścieżki gniazda i uruchamiania nasłuchu. W tym przykładzie plik blokady to `/run/rapira/rapira.sock.rapira-lock`. Rapira zwalnia blokadę po rozpoczęciu nasłuchu. Pozostaw plik na miejscu między uruchomieniami.

Rapira tworzy gniazda Unix z uprawnieniami `0666`. Ogranicz dostęp uprawnieniami katalogu: ustaw `RuntimeDirectoryMode=0750` i ustaw `Group=` na grupę zawierającą użytkownika proxy. Przy starcie Rapira usuwa istniejącą ścieżkę tylko wtedy, gdy jest nieaktywnym gniazdem Unix, zachowując zwykłe pliki, dowiązania symboliczne i aktywne nasłuchy.

Używaj nagłówków proxy z łącznikami, takich jak `X-Forwarded-For`, nigdy z podkreśleniami (`X_Forwarded_For`). W trybach Classic i Worker Rapira usuwa nagłówki żądań zawierające znaki inne niż litery ASCII, cyfry i łączniki. Zobacz [Nazwy nagłówków i klucze `$_SERVER`](/pl/docs/http).

Serwuj pliki statyczne przez [middleware plików statycznych](/pl/docs/static-files), reverse proxy lub CDN.

## Wdrożenia bez przestoju {#zero-downtime-deploys}

Wdróż nowy kod, a następnie przeładuj Rapirę:

```bash
sudo systemctl reload rapira
```

`SIGUSR2` poddaje recyklingowi każdą instancję aplikacji w miejscu bez zamykania nasłuchów ani gubienia żądań. Zobacz [Przeładowanie restartuje aplikacje](/pl/docs/process-model#a-reload-restarts-the-apps).

Bez systemd skonfiguruj `server.pidfile` w istniejącym katalogu (start kończy się błędem, jeśli katalog nie istnieje) i wysyłaj `SIGUSR2` bezpośrednio:

```toml
[server]
pidfile = "/run/rapira/rapira.pid"
stop_timeout_secs = 30
```

```bash
kill -USR2 "$(cat /run/rapira/rapira.pid)"
```

Rapira blokuje plik PID i usuwa wszelką nieaktualną zawartość przed uruchomieniem PHP. Drugi serwer nie może wystartować z tym samym zablokowanym plikiem. Na Windowsie Rapira otwiera plik PID w trybie współdzielenia tylko do odczytu, dzięki czemu inne narzędzia mogą odczytać PID, przy jednoczesnym blokowaniu równoczesnego zapisu, usuwania i zastępowania. Plik pozostaje pusty do czasu uruchomienia PHP. Następnie Rapira zapisuje w nim swój PID.

Rapira usuwa swój plik PID przy normalnym zamknięciu oraz bezpośrednich wyjściach hosta (`70`, `101`, `124`, `130`). Na Linuksie i macOS, jeśli zastąpisz plik innym, Rapira pozostawi nowy plik na miejscu. Po `SIGKILL`, zewnętrznym wymuszonym zakończeniu procesu na Windowsie, awarii lub utracie zasilania kolejne uruchomienie wyczyści i ponownie użyje odblokowanego pliku.

`stop_timeout_secs` (domyślnie `30` s) ogranicza całkowity czas zamykania (wygaszanie otrzymuje `stop_timeout_secs - 5` s lub połowę przy wartości poniżej `10` s). Ustaw `TimeoutStopSec` w systemd powyżej `stop_timeout_secs`.

Dla katalogów wydań z dowiązaniem symbolicznym przełącz dowiązanie symboliczne i natychmiast przeładuj. Workery rozwiązują nowy cel oraz aktualizują swój katalog roboczy i domyślny katalog główny sendfile. Resetują też OPcache przy `opcache.validate_timestamps = 0`, chyba że ustawiono `opcache.file_cache` lub `opcache.restrict_api`. Zanim przeładowanie się wykona, worker poddany recyklingowi z innego powodu (takiego jak `max_requests`) uruchomi się na nowym wydaniu. Pula tymczasowo obsługuje dwie wersje do zakończenia przeładowania.

> [!WARNING]
> **Czego przeładowanie nie przeładowuje**
>
> Przeładowanie poddaje recyklingowi aplikacje PHP bez restartowania procesu serwera. Zrestartuj Rapirę po zmianie któregokolwiek z poniższych:
>
> - Plik binarny `rapira`, osadzona paczka VFS `/app`, `rapira.toml`, `php.ini` lub zmienne środowiskowe `OTEL_*`. Po edycji wierszy `Environment=` w jednostce uruchom `sudo systemctl daemon-reload` przed `sudo systemctl restart rapira`.
> - `grpc.descriptor_set` (plik lub URL), plik tokenów `[grpc.auth]` lub skrypty `opcache.preload`.
> - Kod PHP przy `opcache.validate_timestamps = 0` i ustawionym `opcache.restrict_api`.
> - Kod PHP przy `opcache.validate_timestamps = 0` i włączonym `opcache.file_cache`. Wyczyść katalog plikowej pamięci podręcznej przed przeładowaniem lub restartem, albo wdrażaj każde wydanie do nowego katalogu.

## Logi

Rapira zapisuje logi na **stderr**, które systemd przechwytuje w journald. Na produkcji używaj formatu JSON:

```toml
[log]
level = "info"
format = "json"
```

Każdy wiersz to jeden obiekt JSON (`timestamp` w RFC 3339 UTC, `level`, `target`, `fields`) z ekranowanymi znakami nowej linii:

```bash
journalctl -u rapira -f
```

Czytaj dziennik swoim kolektorem logów lub wysyłaj stderr Rapiry bezpośrednio do kolektora. Zobacz [Logi](/pl/docs/logging).

## Kontrole stanu i metryki

Włącz `[observability]`, aby udostępnić `/livez`, `/readyz` oraz `/metrics` Prometheusa w osobnym wątku bez PHP:

```toml
[observability]
listen = "127.0.0.1:9180"

[observability.metrics]

[observability.probes]
```

Binduj `[observability]` do pętli zwrotnej lub gniazda Unix, ponieważ nie ma uwierzytelniania ani TLS. Zobacz [Metryki i kontrole stanu](/pl/docs/observability).

## Śledzenie OpenTelemetry

Włącz `[otel]` w `rapira.toml`, aby eksportować spany hosta i PHP przez OTLP bez rozszerzeń `.so` dostawców:

```toml
[otel]
endpoint = "https://otlp-collector.example.com"
protocol = "http/protobuf"
service_name = "orders-api"
```

Przekazuj próbkowanie proporcjonalne i kompresję w jednostce systemd. Wczytuj klucze API dostawców z pliku zmiennych środowiskowych (`EnvironmentFile=`) o uprawnieniach `0600`, aby lokalni użytkownicy nie mogli odczytać sekretów przez `systemctl show`:

```ini
EnvironmentFile=/etc/rapira/otel.env
Environment=OTEL_TRACES_SAMPLER=parentbased_traceidratio
Environment=OTEL_TRACES_SAMPLER_ARG=0.1
Environment=OTEL_EXPORTER_OTLP_COMPRESSION=gzip
```

Umieść `OTEL_EXPORTER_OTLP_HEADERS=api-key=...` w pliku `/etc/rapira/otel.env` z uprawnieniami `0600`. Po edycji pliku jednostki uruchom `sudo systemctl daemon-reload` przed `sudo systemctl restart rapira`.

Zobacz [OpenTelemetry](/pl/docs/opentelemetry/), aby poznać punkty końcowe dostawców, propagację śladów W3C oraz API eksportu spanów PHP.

## Recykling i limity czasu żądań

W [trybach Worker i Dispatcher](/pl/docs/execution-modes) ustaw limity recyklingu i watchdoga w `[http.pool]` i `[grpc.pool]`:

```toml
[http.pool]
max_requests = 500
request_terminate_timeout_secs = 30
```

`max_requests` poddaje recyklingowi każdą instancję aplikacji po losowej liczbie (do `1.5 × max_requests`), aby zwalniać wyciekającą pamięć PHP bez gubienia żądań. Nie zwalnia wycieków natywnego C ani rozszerzeń, a tryb Classic go ignoruje. `request_terminate_timeout_secs` przerywa zawieszone jednostki PHP i kończy działanie z kodem `124`, jeśli każdy worker pozostaje zablokowany po 5-sekundowym okresie dodatkowym.

Ustaw `memory_limit` w `php.ini`. Ustaw także limity pamięci kontenera lub systemd dla procesu Rapiry. Zobacz [Model procesów](/pl/docs/process-model).
