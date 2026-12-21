---
title: Model procesów
description: Jednoprocesowa architektura Rapiry, wątki workerów ZTS PHP, rozmiar puli, recykling, watchdog i sygnały.
---

Rapira uruchamia jeden proces serwera dla wszystkich włączonych protokołów. Proces zarządza nasłuchami, zainicjalizowanym silnikiem PHP, plikiem pidfile i jedną bezpieczną wątkowo (ZTS) pulą workerów PHP dla każdego włączonego protokołu. Każda pula ma ograniczoną kolejkę i stałą liczbę wątków workerów.

HTTP i [gRPC](/pl/docs/grpc) uruchamiają osobne nasłuchy, skrypty wejściowe, kolejki i pule (`[http.pool]` oraz `[grpc.pool]`). W trybie Dispatcher każdy wątek workera może utrzymywać do 128 współbieżnych jednostek. Pula gRPC zawsze używa trybu Dispatcher.

Gdy skonfigurowano `[observability]`, Rapira uruchamia dedykowany wątek bez PHP (`rapira-obs`) wewnątrz tego samego procesu. Przeładowania na niego nie wpływają. Zobacz [Metryki i kontrole stanu](/pl/docs/observability).

Ten jednoprocesowy model wątków jest identyczny w trybach [Classic](/pl/docs/classic), [Worker](/pl/docs/worker) i [Dispatcher](/pl/docs/dispatcher); `http.pool.mode` zmienia wyłącznie sposób, w jaki wątek workera wykonuje PHP. Zobacz [Tryby wykonania](/pl/docs/execution-modes).

## Serwer i workery

Uruchamianie przebiega w tej kolejności:

1. **Walidacja konfiguracji.** Start kończy się błędem przy nieprawidłowych kluczach, ścieżkach lub wartościach.
2. **Powiązanie nasłuchów.** Konflikty portów lub gniazd powodują błąd przed inicjalizacją PHP.
3. **Jednorazowa inicjalizacja PHP.** Wątek główny uruchamia `MINIT` i tworzy współdzieloną pamięć OPcache.
4. **Uruchomienie środowisk I/O i wątków workerów.** Każda pula uruchamia skonfigurowane wątki workerów PHP.

{{< process-diagram server_title="proces serwera" server_sub="wątek główny · sygnały · MINIT" io_label="shardy I/O HTTP (1..=16) / współdzielone asynchroniczne środowisko I/O" queue_label="kolejka puli" worker_label="wątek workera PHP" pull_label="pobieranie" >}}

Wtyczka HTTP uruchamia dedykowane jednowątkowe shardy I/O (po jednym na CPU, ograniczone do zakresu `1` do `16`). Wtyczka gRPC i asynchroniczne wtyczki klienckie (takie jak [sterownik klucz-wartość](/pl/docs/kv/) `redis`) współdzielą wielowątkowe środowisko I/O (po jednym wątku na CPU). Każdy wątek workera PHP pobiera jednostki pracy z kolejki swojej puli.

Każdy wątek workera PHP ma własny katalog roboczy oraz lokalną dla wątku warstwę `putenv()`. Wszystkie wątki współdzielą identyfikator procesu, tablicę deskryptorów plików, `umask()` i `setlocale()`. Przy zamykaniu wątek główny wykonuje zamykanie modułów PHP (`MSHUTDOWN`) po zakończeniu wszystkich wątków workerów.

## Zarządzanie pulą {#pool-management}

- **Nieudane rozruchy:** w trybach Worker i Dispatcher zakończenie pracy przed przyjęciem jednostki liczy się jako nieudany rozruch. Opóźnienie ponownej próby zaczyna się od `500` ms, podwaja przy każdym kolejnym błędzie i zatrzymuje na `5` sekundach. Przychodzące jednostki w czasie opóźnienia nie wywołują wcześniejszego rozruchu. Dopóki żaden worker w puli nie jest gotowy, zakolejkowane jednostki otrzymują HTTP `503` lub gRPC `UNAVAILABLE`. Każdy udany rozruch zeruje licznik i opóźnienie.
- **Zatrzymanie po nieudanym rozruchu:** `max_boot_failures` ogranicza kolejne nieudane rozruchy (domyślnie `5`; `0` wyłącza). Osiągnięcie limitu przed obsłużeniem jakiejkolwiek jednostki przez pulę kończy działanie serwera z kodem `70`. Gdy pula obsłużyła już jednostkę, uszkodzeni workerzy ponawiają próby z narastającym opóźnieniem zamiast zatrzymywać serwer.
- **Recykling aplikacji:** w trybach Worker i Dispatcher `max_requests` ogranicza liczbę jednostek na instancję aplikacji. Każdy worker poddaje aplikację recyklingowi w tym samym wątku po losowej liczbie do `1.5 × max_requests`, aby workerzy nie poddawali się recyklingowi jednocześnie. Nasłuchy, połączenia i zakolejkowane jednostki pozostają nienaruszone. Tryb Classic ignoruje ten klucz.
- **Watchdog limitu czasu żądania:** `request_terminate_timeout_secs` ustawia limit czasu rzeczywistego na jednostkę. Po limicie watchdog przerywa PHP i wybudza zablokowane zapisy odpowiedzi (natywne blokujące I/O może czekać dalej, więc ustaw również limity czasu na gniazdach i bazie danych). Po kolejnych pięciu sekundach Rapira loguje raz wciąż zablokowanego workera, podczas gdy pozostali obsługują ruch. Rapira kończy pracę z kodem `124` tylko wtedy, gdy każdy worker w puli pozostaje zablokowany po okresie dodatkowym.
- **Sygnał watchdoga (`SIGRTMAX`):** na platformach z `SIGRTMAX` włączony watchdog rezerwuje go przy starcie. Start zawodzi, jeśli wątek główny blokuje, obsługuje lub ignoruje `SIGRTMAX`. Pozostaw `SIGRTMAX` wolny w aplikacjach i rozszerzeniach. macOS i Windows używają flag przerwań PHP bez natywnego sygnału wybudzenia.
- **Zegary wykonania (`execution_clock`):** na Linuksie z timerami PHP per wątek `max_execution_time` domyślnie używa czasu rzeczywistego i zatrzymuje się podczas oczekiwania na pracę lub miejsce w strumieniu odpowiedzi. Ustaw `execution_clock = "cpu"`, aby zliczać wyłącznie czas CPU wątku workera, wyłączając `sleep()` i oczekiwania bazy danych. Windows używa zegarów czasu rzeczywistego i ignoruje `"cpu"`. Gdy timery per wątek są niedostępne w wieloworkerowych pulach, Rapira ustawia `max_execution_time=0` oraz `max_input_time=-1`, podczas gdy `request_terminate_timeout_secs` nadal obowiązuje.

## Rozmiar puli

Zarówno `http.pool.workers`, jak i `grpc.pool.workers` przyjmują domyślnie jeden wątek workera na dostępny rdzeń CPU (respektując limity CPU kontenera). W trybach Classic i Worker każdy worker obsługuje jedno żądanie naraz. W trybie Dispatcher jeden wątek workera może utrzymywać do 128 współbieżnych jednostek przez PHP Fibers. Obciążenia ograniczone przez I/O często zyskują na większej liczbie workerów niż rdzeni CPU, podczas gdy obciążenia ograniczone przez CPU zwykle nie.

Liczby workerów pozostają stałe podczas działania serwera. Skaluj wydajność poziomo, uruchamiając więcej instancji Rapiry. Zobacz [Konfiguracja](/pl/docs/configuration#http-pool).

## Sygnały {#signals}

Na Linuksie i macOS wysyłaj sygnały do procesu `rapira` (ustaw `server.pidfile` dla skryptów). Na Windowsie `Ctrl-C` i `Ctrl-Break` uruchamiają kontrolowane zatrzymanie (drugie zdarzenie wymusza wyjście `130`), a sygnały `SIGUSR1`, `SIGUSR2` i `SIGHUP` nie istnieją:

| Sygnał | Działanie serwera |
| --- | --- |
| `SIGTERM`, `SIGINT` | Zamyka nasłuchy, wygasza połączenia i zatrzymuje workerów. Drugi sygnał wymusza wyjście `130`. |
| `SIGQUIT` | Wykonuje to samo wygaszanie i zatrzymanie. Drugi `SIGQUIT` nie wywołuje żadnego efektu. |
| `SIGUSR2`, `SIGHUP` | Przeładowuje aplikację w każdym workerze każdej puli. |
| `SIGUSR1` | Loguje stan puli i workerów. |

```bash
kill -USR2 "$(cat /run/rapira.pid)"   # Przeładuj aplikację w każdym workerze.
kill -USR1 "$(cat /run/rapira.pid)"   # Zapisz stan puli w logu.
kill -TERM "$(cat /run/rapira.pid)"   # Wygaś połączenia i zatrzymaj.
```

### Zatrzymywanie

Po sygnale `SIGTERM`, `SIGINT`, `SIGQUIT` (lub `Ctrl-C` / `Ctrl-Break` na Windowsie) Rapira przestaje przyjmować nowe połączenia. Wygasza otwarte połączenia przez `[server].stop_timeout_secs - 5` sekund (lub połowę limitu, gdy poniżej 10 sekund). Domyślne `30` sekund daje 25 sekund na wygaszanie i 5 sekund na zamknięcie PHP. Po zatrzymaniu workerów PHP Rapira wygasza trwające w tle operacje `Future`, zamyka [magazyny klucz-wartość](/pl/docs/kv/#logging-and-shutdown) oraz opróżnia zbuforowane spany [OpenTelemetry](/pl/docs/opentelemetry/#monitoring) w pozostałym budżecie czasu `stop_timeout_secs`.

Jeśli upłynie limit czasu zatrzymania, Rapira kończy działanie natychmiast (kod `0` przy zatrzymaniu przez operatora albo `1` po awarii nasłuchu). Zobacz [Kody wyjścia](/pl/docs/cli#exit-codes).

### Przeładowanie restartuje aplikacje {#a-reload-restarts-the-apps}

Na Linuksie i macOS sygnał `SIGUSR2` lub `SIGHUP` poddaje recyklingowi aplikację w każdym wątku workera. Przed ponownym uruchomieniem skryptu wejściowego każdy worker rozwiązuje dowiązania symboliczne w ścieżce skryptu. Następnie czyści pamięć podręczną realpath PHP i przechodzi do rozwiązanego katalogu. Nasłuchy, połączenia i zakolejkowane jednostki pozostają otwarte.

Tryb Classic podchwytuje zmienione pliki bez przeładowania, chyba że ustawisz `opcache.validate_timestamps = 0`. Wszystkie tryby wymagają przeładowania po przełączeniu dowiązania symbolicznego w ścieżce skryptu wejściowego. Tryby Worker i Dispatcher trzymają kod w pamięci, więc przeładuj po każdym wdrożeniu. Zobacz [Wdrożenie produkcyjne](/pl/docs/deployment#zero-downtime-deploys).

Przeładowanie uruchamia `opcache_reset()` w jednym workerze, gdy pozostali czekają, ładując nowy kod nawet przy `opcache.validate_timestamps = 0` (`opcache_get_status()['manual_restarts']` rośnie). Gdy ustawisz `opcache.restrict_api`, przeładowania nie resetują OPcache; zrestartuj Rapirę po każdym wdrożeniu, jeśli `opcache.validate_timestamps = 0`. Przy `opcache.file_cache` i `opcache.validate_timestamps = 0` wyczyść plikową pamięć podręczną przed przeładowaniem lub restartem; zobacz [Wdrożenie produkcyjne](/pl/docs/deployment#zero-downtime-deploys).

Rapira ignoruje sygnały przeładowania podczas zamykania.

> [!NOTE]
> Przeładowanie poddaje recyklingowi aplikacje PHP bez restartowania procesu serwera. Zrestartuj Rapirę, aby zastosować zmiany w pliku binarnym, osadzonej paczce VFS `/app`, `rapira.toml`, `php.ini`, `grpc.descriptor_set`, `grpc.auth.tokens_file` lub plikach `opcache.preload`. Zobacz [Pakowanie aplikacji](/pl/docs/packing#php-ini-opcache).

Jeśli kod PHP wywoła `opcache_reset()` lub OPcache się zapełni, OPcache planuje restart, a Rapira przeładowuje każdą pulę z ostrzeżeniem. Rapira ustawia domyślnie `opcache.force_restart_timeout` na `0` (można nadpisać w `php.ini`). Zostaw `0`, aby OPcache nie zabijał aktywnych workerów podczas restartu.

### Zapisywanie stanu do logu

`SIGUSR1` loguje stan puli i workerów na celu `rapira` na poziomie `info`:

```text
pool=http workers=4 pending=0 failed_on_full_queue=0 refused=0
pool=http worker=0 state=idle handled=1500 errors=2 recycles=0 last_activity_ms=42100
```

| Stan | Znaczenie |
| --- | --- |
| `starting` | Aplikacja jeszcze się nie uruchomiła albo jej ostatni rozruch się nie powiódł. |
| `idle` | Oczekuje na pracę. |
| `active` | Przetwarza jednostkę pracy. |
| `draining` | Kończy pracę przed zatrzymaniem. |

`recycles` zlicza recyklingi aplikacji w tym wątku workera (z powodu `max_requests`, błędów krytycznych lub przeładowań).

> [!TIP]
> Ponieważ domyślny poziom logowania to `error`, ustaw `rapira = "info"` pod `[log.targets]`, aby zobaczyć wyjście stanu `SIGUSR1`. Zobacz [Logi](/pl/docs/logging).

<section class="faq-section">
<details class="faq-item">
<summary>Czy Rapira używa przezroczystych dużych stron (transparent huge pages)?</summary>
<div class="faq-answer">

Nie. Na Linuksie Rapira wyłącza przezroczyste duże strony dla swojego procesu przed startem PHP, a procesy potomne dziedziczą to ustawienie. `USE_ZEND_ALLOC_HUGE_PAGES=1` i `opcache.huge_code_pages` nie otrzymują przezroczystych dużych stron, choć mogą korzystać z jawnych dużych stron zarezerwowanych przez `vm.nr_hugepages`.

</div>
</details>
<details class="faq-item">
<summary>Jak Rapira obsługuje limit otwartych deskryptorów plików?</summary>
<div class="faq-answer">

Na Linuksie i macOS polecenie `rapira serve` oraz osadzone paczki podnoszą przy starcie miękki limit `RLIMIT_NOFILE` w stronę twardego limitu. Automatyczne podniesienie zatrzymuje się na `524288`, a Rapira nigdy nie obniża wyższego miękkiego limitu. Polecenia `rapira php` i `rapira pack` zachowują limit odziedziczony z powłoki. Na macOS jądro nadal wymusza `kern.maxfilesperproc` na otwartych deskryptorach. Podnieś twardy limit w systemd lub środowisku uruchomieniowym kontenerów, gdy gniazda klientów i workery PHP potrzebują więcej deskryptorów.

</div>
</details>
<details class="faq-item">
<summary>Czy Rapira może działać jako PID 1 w kontenerze?</summary>
<div class="faq-answer">

Nie wtedy, gdy PHP uruchamia procesy potomne. Uruchamiaj kontenery poleceniem `docker run --init`, aby proces init zbierał zakończone procesy potomne.

</div>
</details>
</section>
