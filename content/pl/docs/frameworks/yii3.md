---
title: Yii3
description: Uruchamianie Yii3 w trybie Worker z rezydentnym HttpApplicationRunner, StateResetter albo runnerem per żądanie.
---

Yii3 obsługuje trwałe workery za pomocą dwóch publicznych interfejsów API (zgodnych z oficjalnym projektem [`yiisoft/yii-runner-roadrunner`](https://github.com/yiisoft/yii-runner-roadrunner)):

- `ApplicationRunner::getContainer()` udostępnia kontener DI bez podklas i dostępu do stanu prywatnego.
- `Yiisoft\Di\StateResetter` uruchamia wszystkie zarejestrowane callbacki resetujące w jednym wywołaniu `reset()` po każdym żądaniu.

Usługi przechowujące stan żądania rejestrują callback `'reset' => function (): void { ... }` w swojej definicji DI (`yiisoft/session` i `yiisoft/router` robią to automatycznie). Zobacz [Integracja z frameworkami](/pl/docs/frameworks/) i [Tryb Worker](/pl/docs/worker).

## Wymagania wstępne

Zainstaluj [Rapirę](/pl/docs/intro/installation). Poniższe przykłady używają szablonu [`yiisoft/app`](https://github.com/yiisoft/app) z `worker.php` w katalogu głównym projektu obok `composer.json`. Obsługa HTTP nie wymaga pliku binarnego `php` na hoście. Uruchamiaj skrypty PHP i polecenia konsolowe za pomocą polecenia `rapira php`, dostępnego w wersji Rapira v0.12.0 i nowszych. Uruchamiaj Composera za pomocą standardowego obrazu Docker lub pliku binarnego `php` na hoście. Zobacz [Uruchamianie poleceń PHP CLI](/pl/docs/cli/#php-cli).

## Rezydentny worker

Używaj tego wariantu domyślnie. Zapisz `worker.php` w katalogu głównym projektu:

```php
<?php

declare(strict_types=1);

use App\Environment;
use Yiisoft\Di\StateResetter;
use Yiisoft\Yii\Runner\Http\HttpApplicationRunner;

require_once __DIR__ . '/src/bootstrap.php';

$runner = new HttpApplicationRunner(
    rootPath: __DIR__,
    debug: Environment::appDebug(),
    checkEvents: Environment::appDebug(),
    environment: Environment::appEnv(),
);
$container = $runner->getContainer();

$handler = static function () use ($runner, $container): void {
    try {
        $runner->run();
    } finally {
        // Wykonuje się nawet wtedy, gdy run() rzuci wyjątek, resetując usługi stanowe przed następnym żądaniem.
        $container->get(StateResetter::class)->reset();
    }
};

while (\Rapira\handle_request($handler)) {
    gc_collect_cycles();
}
```

Jak działa ten skrypt:

- **`src/bootstrap.php`** wczytuje autoloader Composera, odczytuje `.env`, gdy istnieje, i wywołuje `Environment::prepare()`.
- **Jeden runner na instancję aplikacji** ponownie wykorzystuje argumenty `rootPath`, `debug`, `checkEvents` i `environment` z `public/index.php` bez przebudowywania kontenera przy każdym żądaniu.
- **`run()` i `reset()`** obsługują każde żądanie, a następnie uruchamiają wszystkie zarejestrowane callbacki `StateResetter`.

## Runner per żądanie

Jeśli kolejność inicjalizacji lub konfiguracja żądania uniemożliwia pełny callback `StateResetter`, utwórz `HttpApplicationRunner` wewnątrz handlera, aby obiekty kontenera żyły przez jedno żądanie:

```php
<?php

declare(strict_types=1);

use App\Environment;
use Yiisoft\Yii\Runner\Http\HttpApplicationRunner;

require_once __DIR__ . '/src/bootstrap.php';

$handler = static function (): void {
    $runner = new HttpApplicationRunner(
        rootPath: __DIR__,
        debug: Environment::appDebug(),
        checkEvents: Environment::appDebug(),
        environment: Environment::appEnv(),
    );
    $runner->run();
};

while (\Rapira\handle_request($handler)) {
    gc_collect_cycles();
}
```

Właściwości statyczne, zmienne globalne i stan bootstrapu nadal utrzymują się między żądaniami i muszą być resetowane w kodzie aplikacji. Przebudowywanie kontenerów przy każdym żądaniu dodaje narzut i powoduje cykliczny wzrost pamięci, dopóki PHP nie zbierze starych grafów obiektów, więc ustaw `http.pool.max_requests`, aby okresowo poddawać aplikacje recyklingowi. Zobacz [Pamięć i recykling](/pl/docs/frameworks/#memory-and-recycling).

W przeciwieństwie do [trybu Classic](/pl/docs/classic), autoloader, bootstrap i pętla żądań pozostają rezydentne.

## Uruchamianie Rapiry

Utwórz `rapira.toml` obok `worker.php`:

```toml
[http]
listen = "127.0.0.1:8000"

[http.pool]
entrypoint = "worker.php"
mode = "worker"
```

```sh
rapira serve rapira.toml
```

Na produkcji dodaj liczbę workerów, recykling, limit czasu watchdoga oraz logowanie JSON:

```toml
[http]
listen = "127.0.0.1:8000"

[http.pool]
entrypoint = "/srv/app/worker.php"
mode = "worker"
workers = 8
max_requests = 500
request_terminate_timeout_secs = 30

[log]
level = "info"
format = "json"
```

Zobacz [Konfiguracja](/pl/docs/configuration) i [Wdrożenie produkcyjne](/pl/docs/deployment).

## Pliki statyczne

Serwuj `public/` (`favicon.ico`, `robots.txt`, opublikowane zasoby) przez [middleware plików statycznych](/pl/docs/static-files), CDN lub reverse proxy:

```toml
[http]
listen = "127.0.0.1:8000"
middleware = ["static"]

[http.static]
root = "public"
```

Domyślna lista `forbid` blokuje `public/index.php`.

## Routing, sesje i błędy

- **Routing działa bez nadpisywań `$_SERVER`:** Rapira ustawia `SCRIPT_NAME` na `/worker.php`, a FastRoute trasuje na podstawie `REQUEST_URI` bez modyfikacji `SCRIPT_NAME`, `REQUEST_URI` ani `DOCUMENT_ROOT`.
- **Wygenerowane adresy URL pomijają `worker.php`:** `UrlGeneratorInterface::generate()` zwraca zwykłe ścieżki aplikacji.
- **Sesje izolują każdego klienta:** oba warianty workera utrzymują stan sesji odseparowany między klientami.
- **Tokeny CSRF działają bez zmian:** `CsrfTokenMiddleware` przechowuje token w sesji. Jeśli tryb Worker odrzuca POST, sprawdź, czy formularz wysyła token CSRF zamiast edytować `worker.php`.
- **Dane żądania mapują się do `ServerRequest`:** `$_POST`, treści JSON z `php://input` i przesłane pliki tymczasowe wypełniają `ServerRequest` PSR-7.
- **Wyjątki akcji utrzymują pracę workera:** `ErrorCatcher` formatuje odpowiedź `500` i loguje wyjątek. Błędy krytyczne powodujące recykling aplikacji opisuje [Tryb Worker](/pl/docs/worker).

## Alternatywa w trybie Classic

Aby uruchamiać Yii3 bez `worker.php`, wskaż `public/index.php` w `[http.pool]` z `mode = "classic"`. Zachowaj `public/index.php` dla trybu Classic i wbudowanego serwera PHP. Zobacz [Tryb Classic](/pl/docs/classic).

<section class="faq-section">
<details class="faq-item">
<summary>Które części szablonu pomija <code>worker.php</code>?</summary>
<div class="faq-answer">

Szablon przekazuje `temporaryErrorHandler` (logger `StreamTarget`) i ładuje `c3.php`, gdy włączone jest `APP_C3`. Bez `temporaryErrorHandler` metoda `HttpApplicationRunner::createTemporaryErrorHandler()` używa `NullLogger` i nie loguje błędów konfiguracji ani tworzenia kontenera. Przekaż handler z szablonu, jeśli potrzebujesz tych logów startowych.

</div>
</details>
<details class="faq-item">
<summary>Czy trwały runner odczytuje bieżące żądanie?</summary>
<div class="faq-answer">

Tak. `run()` nie zapisuje żądania ze startu w pamięci podręcznej. Każde wywołanie rozwiązuje `RequestFactory`, aby zbudować nowy `ServerRequest` PSR-7 ze zmiennych superglobalnych i `php://input`, rejestruje handler błędów, wywołuje `runBootstrap()` i uruchamia `checkEvents()`, gdy jest włączone. Zobacz [Tryb Worker](/pl/docs/worker).

</div>
</details>
<details class="faq-item">
<summary>Czy muszę zmieniać sprawdzenie <code>cli-server</code> w <code>public/index.php</code>?</summary>
<div class="faq-answer">

Nie. `worker.php` nie uruchamia `public/index.php`. W trybie Classic Rapira nigdy nie wchodzi w gałąź `cli-server`, ponieważ `PHP_SAPI` wynosi `fastcgi` w PHP 8.4 oraz `rapira` w PHP 8.5 i PHP 8.6. Zobacz [Instalacja](/pl/docs/intro/installation).

</div>
</details>
</section>
