---
title: Symfony
description: Uruchamianie Symfony w trybie Worker ze skryptem workera, resetowaniem usług między żądaniami i wartościami .env w kontenerze.
---

Symfony działa w trybie Worker bez zmian w kodzie aplikacji. Skrypt `worker.php` zastępuje `public/index.php`, uruchamia kernel raz na wątek workera i wywołuje `handle()` dla każdego żądania.

## Zachowanie w trybie Worker

Skrypt workera uruchamia kernel raz poza pętlą. Autoloader, kontener, router, event dispatcher i połączenia pozostają w pamięci do restartu workera. Zobacz [Tryb Worker](/pl/docs/worker) i [Tryby wykonania](/pl/docs/execution-modes).

Dla każdego żądania handler buduje `Request` ze zmiennych superglobalnych, wywołuje `handle()`, `send()` oraz `terminate()`, a następnie wywołuje `services_resetter`, aby zresetować usługi stanowe. Natywne sesje PHP izolują każdego klienta między żądaniami. Każdy wątek workera uruchamia jeden kernel bez współdzielenia obiektów PHP między wątkami. Zobacz [Model procesów](/pl/docs/process-model).

## Wymagania wstępne

Zainstaluj [Rapirę](/pl/docs/intro/installation) i umieść `worker.php` obok `composer.json`. Obsługa HTTP nie wymaga pliku binarnego `php` na hoście. Uruchamiaj `bin/console` za pomocą polecenia `rapira php bin/console`, dostępnego w wersji Rapira v0.12.0 i nowszych. Uruchamiaj Composera za pomocą standardowego obrazu Docker lub pliku binarnego `php` na hoście. Zobacz [Uruchamianie poleceń PHP CLI](/pl/docs/cli/#php-cli).

Symfony wymaga natywnych rozszerzeń `ctype` i `iconv` (dołączonych we wszystkich wydaniach Rapiry). Włącz oba w PHP CLI na hoście oraz podczas [budowania ze źródeł](/pl/docs/intro/build-from-source).

Worker używa `symfony/dotenv` do odczytu `.env` bez `symfony/runtime`. Zachowaj `symfony/runtime` dla `bin/console` i `public/index.php`, albo usuń wywołanie Dotenv, jeśli środowisko wdrożeniowe dostarcza wszystkie zmienne.

## Skrypt workera

Zapisz `worker.php` w katalogu głównym projektu (działa zarówno z Symfony 7, jak i z Symfony 8):

```php
<?php

declare(strict_types=1);

use App\Kernel;
use Symfony\Component\Dotenv\Dotenv;
use Symfony\Component\HttpFoundation\Request;

require __DIR__ . '/vendor/autoload.php';

// public/index.php deleguje to do symfony/runtime; worker wykonuje to raz przy starcie.
(new Dotenv())->bootEnv(__DIR__ . '/.env');

$kernel = new Kernel($_SERVER['APP_ENV'], (bool) $_SERVER['APP_DEBUG']);
$kernel->boot();
$container = $kernel->getContainer();

$handler = static function () use ($kernel, $container): void {
    $request = Request::createFromGlobals();

    try {
        $response = $kernel->handle($request);
        $response->send();
        $kernel->terminate($request, $response);
    } finally {
        // Resetuje każdą usługę oznaczoną tagiem kernel.reset, nawet gdy send() lub terminate() rzuci wyjątek.
        if ($container->has('services_resetter')) {
            $container->get('services_resetter')->reset();
        }
    }
};

while (\Rapira\handle_request($handler)) {
    gc_collect_cycles();
}
```

Kluczowe elementy tego workera:

- **`(new Dotenv())->bootEnv(...)`:** wczytuje `.env` raz przed uruchomieniem kernela. Rapira zachowuje wartości `$_ENV` między żądaniami.
- **Jeden kernel na instancję aplikacji:** `new Kernel(...)`, `boot()` i `getContainer()` wykonują się raz przed pętlą i odczytują `$_SERVER['APP_ENV']`.
- **`$container->has('services_resetter')`:** używa publicznego identyfikatora usługi zamiast nazwy klasy zależnej od wersji. Ten sam skrypt działa w Symfony 7 i 8 bez błędów, gdy usługi brakuje.
- **Pętla żądań:** `\Rapira\handle_request()` uruchamia `$handler` dla każdego żądania i zwraca `false` przy zatrzymaniu lub restarcie. Zobacz [Tryb Worker](/pl/docs/worker).

Podczas debugowania wycieku możesz przetestować `$container->reset()` (czyści utworzone usługi) lub `$kernel->reboot(null)` (przebudowuje kontener; potem pobierz nowy kontener przez `$kernel->getContainer()`). Nie używaj żadnego z nich dla każdego żądania na produkcji.

## `$_ENV` i środowisko procesu

Rapira zachowuje `$_ENV` do restartu workera, nawet przy `variables_order = "GPCS"` i `auto_globals_jit = On`.

Ponieważ `GPCS` zawiera `S`, `$_SERVER` zawiera środowisko startowe i puli przed pierwszym żądaniem. Dotenv nie nadpisuje zmiennych już obecnych w `$_SERVER` lub `$_ENV`, więc zmienne środowiskowe zawsze mają pierwszeństwo przed `.env`.

Wywołaj `usePutenv()` wyłącznie wtedy, gdy kod aplikacji odczytuje wartości Dotenv przez `getenv()`:

```php
(new Dotenv())->usePutenv()->bootEnv(__DIR__ . '/.env');
```

`usePutenv()` zapisuje do lokalnej dla wątku warstwy `putenv()` Rapiry bez mutowania środowiska procesu systemu operacyjnego, więc jest bezpieczne między wątkami workerów ZTS. `%env(...)%` w Symfony odczytuje `$_ENV` bez tego wywołania. Symfony Process przekazuje do procesów potomnych wyłącznie klucze obecne w `$_SERVER` lub `$_ENV`. Dodaj klucze takie jak `PATH` lub `HOME` do `[http.pool.env]` albo dodaj `E` do `variables_order`, jeśli procesy potomne ich potrzebują.

Na produkcji ustawiaj zmienne w [`[http.pool.env]`](/pl/docs/configuration#http-pool-env), systemd lub środowisku uruchomieniowym kontenera zamiast w `.env`.

## Uruchamianie Rapiry

Utwórz `rapira.toml` obok `worker.php`:

```toml
[http]
listen = "127.0.0.1:8000"

[http.pool]
entrypoint = "worker.php"
mode = "worker"
```

Uruchom serwer:

```sh
rapira serve rapira.toml
```

Zweryfikuj przez `curl -i http://127.0.0.1:8000/` (lub `curl.exe` na Windowsie), a następnie naciśnij `Ctrl-C`, aby zatrzymać Rapirę.

Ponieważ `$_SERVER['SCRIPT_NAME']` to `/worker.php` i nie pasuje do prefiksu URI, Symfony ustawia bazowy URL na `""`. Routing i `generateUrl()` działają bez `/worker.php` ani nadpisywań `$_SERVER`.

## Produkcja

Zainstaluj zależności produkcyjne i rozgrzej pamięć podręczną przed uruchomieniem Rapiry:

```sh
composer install --no-dev --optimize-autoloader
APP_ENV=prod rapira php bin/console cache:warmup
```

Ustaw `DEFAULT_URI` na origin swojej aplikacji (Symfony przyjmuje domyślnie `http://localhost` dla `router.default_uri` w URL-ach konsoli i e-maili).

Użyj produkcyjnego `rapira.toml`:

```toml
[http]
listen = "127.0.0.1:8000"

[http.pool]
entrypoint = "worker.php"
mode = "worker"
workers = 4
max_requests = 500
request_terminate_timeout_secs = 30

[http.pool.env]
APP_ENV = "prod"
```

`max_requests` ogranicza wycieki pamięci przez poddawanie recyklingowi każdej instancji aplikacji, a `request_terminate_timeout_secs` ustawia watchdoga czasu rzeczywistego na żądanie. Zobacz [Konfiguracja](/pl/docs/configuration) i [Model procesów](/pl/docs/process-model).

Po wdrożeniu wyślij `SIGUSR2`, aby przeładować aplikacje i zresetować OPcache. Reguły restartu dla `opcache.file_cache`, `opcache.restrict_api` i `opcache.preload` opisuje [Wdrożenia bez przestoju](/pl/docs/deployment#zero-downtime-deploys).

W [kontenerze Distroless](/pl/docs/intro/installation#distroless) tylko do odczytu rozgrzej zawczasu `var/cache/prod` w etapie budującym. Zamontuj `/tmp` z prawem zapisu w czasie działania. Ponieważ Symfony domyślnie zapisuje pule `FilesystemAdapter` w katalogu pamięci podręcznej, ustaw `APP_SHARE_DIR=var/share` przed `cache:warmup` oraz w czasie działania. Następnie zamontuj `/app/var/share` z prawem zapisu (`--tmpfs /app/var/share:rw,mode=1777`). Możesz też skonfigurować zewnętrzny backend pamięci podręcznej, pozostawiając `/app/var/cache/prod` tylko do odczytu.

## Co resetuje się między żądaniami

`services_resetter` wywołuje `reset()` dla każdej usługi oznaczonej tagiem `kernel.reset` (takiej jak buforowane handlery logów i kolektory debugowania). Nie resetuje właściwości statycznych, zmiennych globalnych, rejestrów bibliotek ani zmian `ini_set()`; resetuj je w kodzie aplikacji. Zobacz [Integracja z frameworkami](/pl/docs/frameworks/).

Jeśli zużycie pamięci procesu rośnie w czasie, kod aplikacji lub pakiet zatrzymuje stan żądania. Użyj [inspekcji żywych obiektów](/pl/docs/worker#object-inspection) oraz `max_requests`, aby odizolować i ograniczyć wycieki.

## Praca po odpowiedzi

Wywołaj [`rapira_finish_request()`](/pl/docs/http#finishing-the-response-early) między `$response->send()` a `$kernel->terminate()`, aby dostarczyć odpowiedź przed uruchomieniem listenerów po odpowiedzi. Worker pozostaje zajęty aż do powrotu z `terminate()`.

## Programowanie

W trybie Worker zrestartuj Rapirę po zmianach w kodzie PHP. Aby automatycznie przeładowywać kod podczas programowania, ustaw `entrypoint = "public/index.php"` i `mode = "classic"` w `[http.pool]`. Tryb Classic uruchamia świeżą aplikację dla każdego żądania, więc zapisane zmiany działają od razu.

## Błędy i logi

Symfony obsługuje nieprzechwycone wyjątki i zwraca własną stronę `500` (`dev` pokazuje szczegóły; `prod` pokazuje ogólną stronę). Blok `finally` resetuje usługi, a worker dalej obsługuje żądania. Rapira loguje nieobsłużone błędy PHP na stderr; zobacz [Logi](/pl/docs/logging).
