---
title: Laravel
description: Uruchamianie Laravela w trybach Classic, Worker i Dispatcher z mostem rapira/laravel opartym na Laravel Octane.
---

Pakiet [`rapira/laravel`](https://github.com/rapira-rs/laravel) integruje Laravela z Rapirą. Jeden skrypt wejściowy obsługuje wszystkie trzy [tryby wykonania](/pl/docs/execution-modes) wybierane przez `http.pool.mode` bez zmian w kodzie aplikacji.

W trybach Worker i Dispatcher aplikacja uruchamia się raz i pozostaje w pamięci, podczas gdy worker [Laravel Octane](https://laravel.com/docs/octane) resetuje stan żądania między żądaniami. Octane jest instalowany jako zależność; nie uruchamiaj `octane:start`, ponieważ Rapira zastępuje serwer Octane.

## Wymagania

- PHP 8.4 lub nowsze.
- Laravel 11, 12 lub 13.
- Rapira 0.9 lub nowsza. Zobacz [Instalacja](/pl/docs/intro/installation).

Obsługa HTTP nie wymaga pliku binarnego `php` na hoście. Uruchamiaj `artisan` za pomocą polecenia `rapira php artisan`, dostępnego w wersji Rapira v0.12.0 i nowszych. Uruchamiaj Composera za pomocą standardowego obrazu Docker lub pliku binarnego `php` na hoście. Zobacz [Uruchamianie poleceń PHP CLI](/pl/docs/cli/#php-cli).

Świeża aplikacja `laravel/laravel` wymaga `pdo_sqlite` (dołączonego we wszystkich wydaniach Rapiry). Jeśli [budujesz ze źródeł](/pl/docs/intro/build-from-source), włącz rozszerzenia wymagane przez swoje sterowniki.

## Instalacja

Zainstaluj most i opublikuj `worker.php` oraz `rapira.toml`:

```sh
composer require rapira/laravel
php artisan vendor:publish --tag=rapira
```

`worker.php` obsługuje wszystkie trzy tryby:

```php
<?php

declare(strict_types=1);

use Rapira\Laravel\Runner;

require __DIR__ . '/vendor/autoload.php';

(new Runner(__DIR__))->run();
```

Przekaż katalog główny aplikacji (katalog zawierający `bootstrap/app.php`) do `Runner`. Początkowy `rapira.toml` konfiguruje tryb Dispatcher:

```toml
[http]
listen = "127.0.0.1:8000"
middleware = ["static"]

[http.static]
root = "public"

[http.pool]
entrypoint = "worker.php"
# "dispatcher", "worker" lub "classic": ten sam worker.php obsługuje wszystkie trzy.
mode = "dispatcher"
```

Uruchom serwer:

```sh
rapira serve rapira.toml
```

Serwer nasłuchuje pod adresem `http://127.0.0.1:8000/`. Naciśnij `Ctrl-C`, aby go zatrzymać. Względne ścieżki `entrypoint` rozwiązują się względem katalogu zawierającego `rapira.toml`; zobacz [Konfiguracja](/pl/docs/configuration).

## Tryby wykonania

Zmieniaj `http.pool.mode` bez edycji `worker.php`:

| Tryb | Czas życia aplikacji | Źródło żądania |
| --- | --- | --- |
| `classic` | Jedno żądanie | Zmienne superglobalne wypełniane przez Rapirę |
| `worker` | Cykl aplikacji w wątku workera | Zmienne superglobalne wypełniane przez Rapirę |
| `dispatcher` | Cykl aplikacji w wątku workera | Obiekty `Rapira\Http\Exchange` |

- **Tryb Classic** odwzorowuje `public/index.php` (wczytuje `bootstrap/app.php`, obsługuje żądanie, wysyła odpowiedź, wywołuje `terminate()`, respektuje `storage/framework/maintenance.php`) i usuwa stan po każdym żądaniu. Zobacz [Tryb Classic](/pl/docs/classic).
- **Tryb Worker** utrzymuje jedną instancję aplikacji na wątek workera, przechwytuje zmienne superglobalne przez `Request::capture()` i zapisuje odpowiedzi przez `header()` oraz bufory wyjścia. Zobacz [Tryb Worker](/pl/docs/worker).
- **Tryb Dispatcher** (domyślny) odbiera obiekty `Rapira\Http\Exchange` z [dyspozytora](/pl/docs/dispatcher) HTTP, buduje `Illuminate\Http\Request` i zapisuje bezpośrednio do obiektu wymiany.

Most dla Laravela obsługuje jedno żądanie naraz w każdym wątku workera, a Octane resetuje stan aplikacji po każdym żądaniu.

### Zmienne superglobalne w trybie Dispatcher

W trybie Dispatcher ani Rapira, ani most nie wypełniają `$_GET`, `$_POST`, `$_COOKIE`, `$_FILES` ani kluczy żądania w `$_SERVER`. Standardowe interfejsy Laravela dla `Request`, `Response`, sesji i ciasteczek działają bez zmiennych superglobalnych.

Przełącz się na tryb Worker, jeśli Twoja aplikacja lub pakiet czyta zmienne superglobalne bezpośrednio, wysyła nagłówki przez `header()`/`setcookie()` lub wywołuje natywne `session_start()`.

Most ustawia `SCRIPT_NAME` na `/index.php` oraz `DOCUMENT_ROOT` na `public/`. Mapuje nagłówki na klucze `HTTP_*` w `Request` tak, jakby żądanie obsłużył `public/index.php`.

## Stan między żądaniami

W trybach Worker i Dispatcher Octane uruchamia aplikację raz na instancję aplikacji i klonuje ją do piaskownicy dla pojedynczego żądania. Następnie Octane uruchamia listenery `warm` i `flush`, aby zresetować stan żądania. Opublikuj `config/octane.php`, aby dostosować listenery:

```sh
php artisan vendor:publish --tag=octane-config
```

Klucze specyficzne dla serwera w `config/octane.php` nie obowiązują; konfiguruj Rapirę w `rapira.toml`.

Octane nie resetuje właściwości statycznych, zmiennych globalnych ani singletonów przechowujących referencje do żądania lub kontenera. Zobacz [Dependency injection and Octane](https://laravel.com/docs/octane#dependency-injection-and-octane) oraz [Integracja z frameworkami](/pl/docs/frameworks/). `Octane::concurrently()` działa w Rapirze sekwencyjnie, a magazyn cache Swoole w Octane i `Octane::table()` są niedostępne.

## Routing i adresy URL

Rapira kieruje każde niestatyczne żądanie do `worker.php`. Wygenerowane adresy URL są bezwzględne i nigdy nie zawierają `worker.php` ani `index.php`.

Początkowy `rapira.toml` serwuje `public/` przez [middleware plików statycznych](/pl/docs/static-files); zamiast tego zasoby może serwować CDN lub reverse proxy. Trasa `/up` Laravela zwraca `200`, albo użyj sond `/livez` i `/readyz` Rapiry (zobacz [Metryki i kontrole stanu](/pl/docs/observability)).

Ponieważ Rapira przyjmuje wyłącznie nieszyfrowany HTTP, Laravel widzi `http`, nawet gdy obecny jest `X-Forwarded-Proto`. Skonfiguruj [zaufane proxy](https://laravel.com/docs/requests#configuring-trusted-proxies) Laravela za [proxy TLS](/pl/docs/deployment).

## Sesje, CSRF i formularze

Sesje Laravela i tokeny CSRF działają przez skonfigurowany sterownik sesji bez dodatkowych ustawień Rapiry. Dane formularzy z zagnieżdżonymi polami oraz przesyłanie plików działają we wszystkich trzech trybach. W trybie Dispatcher most parsuje treści formularzy dla `POST`, `PUT`, `PATCH` i `DELETE`.

`http.max_body_size_mb` ogranicza całkowitą treść żądania przed uruchomieniem PHP (domyślnie `8` MiB; większe treści otrzymują `413`). W trybie Dispatcher dostosuj także limity [`[http.uploads]`](/pl/docs/configuration#the-http-uploads-table), takie jak `max_file_size_mb` (domyślnie `2` MiB). W trybach Classic i Worker zwiększ `post_max_size` i `upload_max_filesize` w `php.ini`. Zobacz [Treść żądania](/pl/docs/http#request-bodies).

## Odpowiedzi

Most obsługuje odpowiedzi buforowane, odpowiedzi strumieniowe (`response()->stream()`) oraz odpowiedzi plikowe (`response()->download()` / `response()->file()`, wysyłane przez `Exchange::sendFile()` w trybie Dispatcher z rezerwą w PHP). Przyrostowe strumieniowanie fragmentów za pomocą `ob_flush()`/`flush()` wymaga trybu Dispatcher; tryby Classic i Worker buforują całą odpowiedź, dopóki handler nie zwróci sterowania lub nie wywoła `rapira_finish_request()`. Wyjście kontrolera z `echo` wypisuje się przed treścią odpowiedzi buforowanych i strumieniowych.

W trybach Classic i Worker most wywołuje [`rapira_finish_request()`](/pl/docs/http#finishing-the-response-early) po wysłaniu odpowiedzi. Middleware terminable i sprzątanie Octane wykonują się wtedy po odebraniu treści przez klienta.

## Błędy

Wyjątki tras zwracają odpowiedź `500` Laravela i utrzymują działanie workera. Jeśli wyjątek wydostanie się poza kernel HTTP (na przykład z callbacku strumieniowego), Octane raportuje go i zwraca `500` jako zwykły tekst (ze szczegółami wyłącznie wtedy, gdy `app.debug` wynosi `true`). Następnie Octane wychodzi z pętli workera, aby Rapira czysto zrestartowała aplikację w tym samym wątku.

## Produkcja

Rozgrzej pamięci podręczne Laravela przed uruchomieniem Rapiry:

```sh
rapira php artisan config:cache
rapira php artisan route:cache
```

Skonfiguruj liczbę workerów i recykling w `rapira.toml`:

```toml
[http.pool]
entrypoint = "worker.php"
mode = "dispatcher"
workers = 4
max_requests = 500
```

`max_requests` poddaje recyklingowi każdą instancję aplikacji po losowej liczbie żądań (do `1.5 × max_requests`), aby ograniczać wzrost pamięci. Zobacz [Model procesów](/pl/docs/process-model).

Po wdrożeniu wyślij `SIGUSR2`, aby przeładować aplikacje i zresetować OPcache. Reguły restartu dla `opcache.file_cache`, `opcache.restrict_api` i `opcache.preload` opisuje [Wdrożenia bez przestoju](/pl/docs/deployment#zero-downtime-deploys).

W [kontenerze Distroless](/pl/docs/intro/installation#distroless) tylko do odczytu ustaw `LOG_CHANNEL=stderr` przed uruchomieniem `rapira php artisan config:cache`. Uruchom także `rapira php artisan view:cache`. Używaj zewnętrznych sterowników sesji, pamięci podręcznej i kolejek (lub zapisywalnej zewnętrznej bazy danych) zamiast SQLite. Zamontuj `/tmp` z prawem zapisu w czasie działania.

Kontrola stanu `/up` Laravela kompiluje niescache'owany widok Blade z katalogu vendor za pomocą `tempnam()`, co wymaga zapisywalnego punktu montowania `/app/storage/framework/views`. Ponieważ pusty `tmpfs` ukrywa widoki skompilowane podczas budowania, użyj sond `/livez` i `/readyz` Rapiry albo trasy kontroli stanu bez Blade, aby zachować widoki tylko do odczytu. Jeśli używasz sterowników sesji lub pamięci podręcznej opartych na plikach, zamontuj `/app/storage` z prawem zapisu.

## Programowanie

W trybach Worker i Dispatcher zrestartuj Rapirę po zmianach w kodzie PHP. Aby automatycznie przeładowywać kod podczas programowania, ustaw `mode = "classic"` pod `[http.pool]`, zachowując `entrypoint = "worker.php"`.

<section class="faq-section">
<details class="faq-item">
<summary>Czy mogę uruchomić Laravela w trybie Classic bez mostu?</summary>
<div class="faq-answer">

Tak. Ustaw `entrypoint = "public/index.php"` i `mode = "classic"` pod `[http.pool]`, aby uruchomić standardowy skrypt wejściowy Laravela bez `rapira/laravel`. Tryby Worker i Dispatcher wymagają mostu.

</div>
</details>
</section>
