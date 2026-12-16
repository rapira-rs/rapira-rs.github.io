---
title: Integracja z frameworkami
description: "Pętle workera dla frameworków, stan żądania, stan trwały, obsługa błędów, pliki statyczne i OPcache."
---

Aplikacja frameworkowa działa bez zmian w trybie Classic z istniejącym skryptem wejściowym. W trybie Worker worker utrzymuje stan aplikacji w pamięci między żądaniami. Te reguły dotyczą wszystkich frameworków.

## Tryby Classic i Worker

**Tryb Classic** uruchamia istniejący plik `public/index.php` w nowym żądaniu PHP dla każdego żądania HTTP. Zobacz [Tryb Classic](/pl/docs/classic). Do trybu Classic odnoszą się wyłącznie poniższe sekcje o plikach statycznych, TLS i OPcache.

**Tryb Worker** inicjalizuje aplikację raz i wywołuje `\Rapira\handle_request()` w pętli, zachowując stan aplikacji między żądaniami. Zobacz [Tryby wykonania](/pl/docs/execution-modes) i [Tryb Worker](/pl/docs/worker).

Jedna baza kodu może przechowywać zarówno `public/index.php`, jak i `worker.php` w katalogu głównym projektu oraz przełączać je przez `http.pool.mode` i `http.pool.entrypoint`.

Każdy worker startuje w rozwiązanym katalogu skryptu wejściowego. Ścieżki względne w `worker.php` rozwiązują się względem katalogu głównego projektu, a ścieżki względne w `public/index.php` względem `public/`. W trybach Worker i Dispatcher `chdir()` utrzymuje się dla kolejnych żądań tej instancji aplikacji. W trybie Classic każde żądanie przywraca zapisany katalog startowy przed uruchomieniem callbacków shutdown.

## Pętla workera

Wszystkie frameworki stosują tę samą pętlę workera:

```php
<?php
// worker.php
require __DIR__ . '/vendor/autoload.php';

$app = new App(); // Tworzony raz na instancję aplikacji i używany ponownie.

$handler = static function () use ($app): void {
    header('Content-Type: text/plain');
    http_response_code(200);
    echo $app->handle($_SERVER['REQUEST_URI']);
};

while (\Rapira\handle_request($handler)) {
    gc_collect_cycles();
}
```

Jak działa ten skrypt:

- **`require .../vendor/autoload.php`** wczytuje autoloader raz do momentu restartu workera.
- **`$app = new App()`** uruchamia aplikację lub kernel frameworka przed pętlą.
- **`$handler = static function () use ($app): void`** definiuje bezargumentowy handler czytający zmienne superglobalne i zapisujący odpowiedzi przez `header()`, `http_response_code()` i `echo`. Zobacz [HTTP](/pl/docs/http).
- **`while (\Rapira\handle_request($handler))`** czeka na każde żądanie, wypełnia na nowo zmienne superglobalne, uruchamia `$handler` i zwraca `true` (lub `false` przy zatrzymaniu/restarcie). Wywołuj ją wyłącznie z pętli najwyższego poziomu skryptu; poza trybem Worker rzuca `Rapira\Exception\NotInWorkerModeError`.
- **`gc_collect_cycles()`** zbiera cykle referencji między żądaniami (nie naprawia wycieków; zobacz [Pamięć i recykling](#memory-and-recycling)).

Wewnątrz handlera `SCRIPT_NAME` ma wartość `/worker.php`, `DOCUMENT_ROOT` to katalog skryptu, a `REQUEST_URI` to ścieżka klienta. Frameworki trasujące na podstawie `REQUEST_URI` generują adresy URL bez `/worker.php`; przed integracją sprawdź, czy Twój framework czyta `SCRIPT_NAME`.

Przed pierwszym żądaniem `$_SERVER` zawiera środowisko startowe i puli, `SCRIPT_NAME` zawiera bezwzględną ścieżkę skryptu, a `DOCUMENT_ROOT` jest pusty. Podczas żądania `$_SERVER` zawiera wpisy [`[http.pool.env]`](/pl/docs/configuration#http-pool-env) oraz zmienne żądania bez środowiska procesu systemu operacyjnego (zmienne żądania nadpisują wpisy puli o tej samej nazwie). Odczytuj zmienne środowiskowe procesu przed pętlą lub wywołuj `getenv()` w handlerze i nie wyliczaj prefiksu URL z `$_SERVER` przed pętlą. Zobacz [`$_SERVER` przed pierwszym żądaniem](/pl/docs/execution-modes#server-before-the-first-request).

## Stan żądania i stan rezydentny

Rapira odbudowuje lewą kolumnę dla każdego żądania; prawa kolumna pozostaje w pamięci między żądaniami:

| Nowe dla każdego żądania | Pozostaje między żądaniami |
| --- | --- |
| `$_GET`, `$_POST`, `$_SERVER`, `$_COOKIE`: wypełniane na nowo danymi żądania i wpisami [`[http.pool.env]`](/pl/docs/configuration#http-pool-env) | Autoloader Composera i wczytane klasy |
| `php://input`, `CONTENT_TYPE` i `CONTENT_LENGTH` | Właściwości i zmienne `static` |
| `$_FILES` i przesłane pliki tymczasowe | Obiekty utworzone przed pętlą (kontener, kernel, aplikacja) |
| Dane sesji (`session_start()`, ciasteczka) | Otwarte zasoby (połączenia z bazą danych, klienci pamięci podręcznej, strumienie) |
| Kod statusu, nagłówki, `setcookie()` i bufory wyjścia | Rezydentny wątek workera ZTS PHP |
| Funkcje shutdown zarejestrowane **wewnątrz** handlera | Wartości `$_ENV` wczytane przed pętlą |
| Zegar `max_execution_time`, uzbrajany ponownie dla każdego żądania | |

Rapira uruchamia nowy zegar `max_execution_time` dla każdego żądania i zatrzymuje go podczas oczekiwania na pracę lub miejsce w strumieniu odpowiedzi. `http.pool.execution_clock` ma domyślnie wartość `"wall"`; ustaw `"cpu"` na Linuksie dla czasu CPU wątku workera. Gdy zegary per wątek są niedostępne w pulach wieloworkerowych, Rapira ustawia `max_execution_time=0` i `max_input_time=-1`, podczas gdy `request_terminate_timeout_secs` nadal obowiązuje.

> [!WARNING]
> **Rezydentne obiekty nie uruchamiają destruktorów po każdym żądaniu**
>
> PHP wywołuje `__destruct()` dopiero wtedy, gdy nie pozostają żadne referencje lub gdy kończy się cykl workera. Resetuj stan żądania wewnątrz handlera, a nie w destruktorach.

> [!WARNING]
> **Rejestruj funkcje shutdown żądania wewnątrz handlera**
>
> PHP uruchamia funkcje shutdown zarejestrowane poza handlerem raz na końcu cyklu workera. PHP uruchamia funkcje shutdown zarejestrowane wewnątrz handlera na końcu tego żądania.

> [!WARNING]
> **`$_ENV` utrzymuje się między żądaniami**
>
> Rapira nie odbudowuje `$_ENV` dla każdego żądania. Wczytaj konfigurację środowiska przed pętlą i nigdy nie zapisuj danych żądania w `$_ENV`. `putenv()` aktualizuje warstwę lokalną dla wątku dla `getenv()` bez modyfikowania środowiska procesu systemu operacyjnego; przekaż `getenv()` do `proc_open()`, gdy procesy potomne potrzebują tych wartości. Na produkcji ustawiaj zmienne w [`[http.pool.env]`](/pl/docs/configuration#http-pool-env), systemd lub środowisku uruchomieniowym kontenera.

## Obsługa błędów

- **`exit` lub `die` wewnątrz handlera** wysyła bieżący status i wyjście, zwiększa `handled` i utrzymuje pracę workera. Jeśli callback `ob_start()` wywoła `exit()` podczas zamykania żądania lub `rapira_finish_request()`, Rapira ucina rozpoczęte wyjście albo tłumi wyjście rezerwowe i zwraca `500`. Rapira zwiększa `errors`, a tryb Worker poddaje aplikację recyklingowi przy wywołaniu wewnątrz `rapira_finish_request()`.
- **Nieprzechwycony wyjątek lub `Error`** wywołuje `set_exception_handler()`, jeśli jest zarejestrowany. W przeciwnym razie zachowuje ustawiony już status inny niż `200` i nagłówki albo zwraca `500` (pusta treść z `display_errors = 0`). Jeśli wyjście już się rozpoczęło, Rapira ucina odpowiedź. Zwiększa `errors` i utrzymuje pracę workera.
- **Błąd krytyczny PHP** kończy skrypt rezydentny, restartuje aplikację w tym samym wątku i zwiększa `recycles`. Zobacz [Model procesów](/pl/docs/process-model).

## Pliki statyczne {#static-files}

Serwuj zasoby frameworka z `public/` za pomocą [middleware plików statycznych](/pl/docs/static-files), reverse proxy lub CDN:

```toml
[http]
middleware = ["static"]

[http.static]
root = "public"
```

Domyślna lista `forbid` blokuje pliki `.php`, a adresy URL katalogów zawsze trafiają do skryptu wejściowego. Zobacz [Wdrożenie produkcyjne](/pl/docs/deployment).

## TLS i proxy

Rapira przyjmuje wyłącznie nieszyfrowany HTTP, więc `$_SERVER['HTTPS']` jest zawsze puste, a `$_SERVER['REQUEST_SCHEME']` ma zawsze wartość `http`. Zakończ TLS na proxy przez pętlę zwrotną lub gniazdo Unix, przekazuj nagłówki z łącznikami (`X-Forwarded-Proto`, `X-Forwarded-For`) i skonfiguruj zaufane proxy we frameworku. Zobacz [HTTP](/pl/docs/http) i [Wdrożenie produkcyjne](/pl/docs/deployment).

## Pamięć i recykling {#memory-and-recycling}

Tworzenie aplikacji wewnątrz handlera buduje nowy graf obiektów dla każdego żądania. Cykle referencji mogą opóźniać zwalnianie do uruchomienia kolektora cykli, więc szczytowe zużycie pamięci może przekroczyć pamięć pojedynczego żądania nawet bez wycieku. Wywołanie `gc_collect_cycles()` nie odzyskuje grafów wciąż wskazywanych przez późniejszą inicjalizację.

Ustaw `memory_limit` powyżej zmierzonej pamięci szczytowej. Skonfiguruj `http.pool.max_requests`, aby poddawać każdego workera recyklingowi po `max_requests + 1` do `1.5 × max_requests` żądań bez gubienia żądań:

```toml
[http.pool]
max_requests = 100
```

Nawet gdy pamięć frameworka pozostaje stabilna, zostaw `max_requests` włączone, aby ograniczać niespodziewany wzrost. Zobacz [Konfiguracja](/pl/docs/configuration) i [Model procesów](/pl/docs/process-model).

## OPcache i zmieniony kod

Wszystkie wątki workerów współdzielą jeden obszar pamięci OPcache zainicjalizowany w wątku głównym. W PHP 8.4 ładuj `opcache.so` przez `zend_extension` w `php.ini` (PHP 8.5 i PHP 8.6 zawierają OPcache w `libphp`; zobacz [php.ini](/pl/docs/intro/installation#php-ini)).

Na produkcji przy `opcache.validate_timestamps = 0` przeładowanie `SIGUSR2` opróżnia OPcache i wczytuje nowy kod, chyba że włączono `opcache.file_cache` lub `opcache.restrict_api`. Zmiany w skryptach `opcache.preload` wymagają pełnego restartu. Zobacz [Wdrożenia bez przestoju](/pl/docs/deployment#zero-downtime-deploys).

Podczas programowania zrestartuj Rapirę (`Ctrl-C`, potem `rapira serve rapira.toml`), aby przeładować rezydentny kod workera, lub przełącz się tymczasowo na [tryb Classic](/pl/docs/classic).

## Przewodniki po frameworkach

- **[Symfony](/pl/docs/frameworks/symfony):** trwały kernel z `services_resetter` dla Symfony 7 i 8.
- **[Laravel](/pl/docs/frameworks/laravel):** mostek `rapira/laravel` uruchamiający tryby Classic, Worker i Dispatcher w Laravel Octane.
- **[Yii3](/pl/docs/frameworks/yii3):** trwały `HttpApplicationRunner` z `StateResetter` lub runner per żądanie.

Inne frameworki mogą stosować tę samą pętlę. Zacznij od tworzenia aplikacji wewnątrz handlera; gdy to zadziała, przenieś inicjalizację poza pętlę i resetuj stan żądania po każdym żądaniu. Użyj [trybu Classic](/pl/docs/classic), jeśli aplikacja lub zależność zatrzymuje niebezpieczny stan globalny.
