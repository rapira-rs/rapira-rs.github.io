---
title: Tryb Classic
description: Tryb Classic uruchamia zwykły skrypt wejściowy PHP z nowym stanem dla każdego żądania.
---

Tryb Classic uruchamia standardowy skrypt wejściowy PHP, taki jak `public/index.php`, w nowym żądaniu PHP dla każdego żądania HTTP. Rapira ponownie wypełnia zmienne superglobalne, uruchamia skrypt, wysyła jego wyjście jako odpowiedź i czyści stan żądania. Większość aplikacji php-fpm działa w trybie Classic bez zmian w kodzie.

## Nowy stan dla każdego żądania

Każde żądanie przechodzi pełny cykl żądania PHP: inicjalizację, wykonanie skryptu i zamknięcie. PHP usuwa zmienne globalne, właściwości statyczne, kontener wstrzykiwania zależności, mapy tożsamości ORM oraz zmiany `ini_set()` przed następnym żądaniem. Trwałe połączenia i stan rozszerzeń pozostają w wątku workera.

Każde żądanie startuje w rozwiązanym katalogu skryptu wejściowego. Na końcu żądania PHP przywraca katalog zapisany przed uruchomieniem skryptu wejściowego (zwykle katalog uruchomienia serwera). Następnie PHP wykonuje callbacki zamykające (shutdown) oraz końcowe destruktory. W kodzie shutdown używaj ścieżek bezwzględnych, takich jak `__DIR__ . '/var/last.log'`.

Każdy wątek workera PHP utrzymuje własny katalog roboczy. Wywołanie `proc_open()` bez `$cwd` uruchamia proces potomny w katalogu startowym serwera. Przekaż `getcwd()` jako `$cwd`, aby użyć katalogu aplikacji. `exec()`, `shell_exec()` i `popen()` korzystają z katalogu roboczego PHP.

Rapira nie udostępnia funkcji `fastcgi_finish_request()` z php-fpm. Użyj [`rapira_finish_request()`](/pl/docs/http#finishing-the-response-early), aby wysłać odpowiedź przed zakończeniem skryptu.

## Wybór trybu

Ustaw `mode = "classic"` w sekcji `[http.pool]` pliku `rapira.toml`. Tylko pula HTTP obsługuje tryb Classic. Zobacz [Konfiguracja](/pl/docs/configuration#http-pool).

Skrypt wejściowy trybu Classic to zwykły PHP:

```php
<?php
// index.php
header('Content-Type: text/plain');
echo "Hello, " . ($_GET['name'] ?? 'anonymous') . "!\n";
echo "Method: {$_SERVER['REQUEST_METHOD']}\n";
```

Skonfiguruj `rapira.toml`:

```toml
[http]
listen = "127.0.0.1:8000"

[http.pool]
entrypoint = "public/index.php"
mode = "classic"
```

Uruchom serwer poleceniem `rapira serve rapira.toml`. Względna wartość `http.pool.entrypoint` rozwiązuje się względem katalogu zawierającego `rapira.toml`. Każdy worker obsługuje jedno żądanie naraz, więc `http.pool.workers` określa maksymalną współbieżność. Zobacz [Model procesów](/pl/docs/process-model).

## Skrypt wejściowy

Rapira nie mapuje adresów URL na pliki PHP. Każde żądanie uruchamia skonfigurowany skrypt wejściowy ze ścieżką klienta w `$_SERVER['REQUEST_URI']`.

[Middleware plików statycznych](/pl/docs/static-files) obsługuje pasujące pliki dla żądań `GET` i `HEAD` przed uruchomieniem PHP. Alternatywnie serwuj zasoby statyczne przez CDN lub [reverse proxy](/pl/docs/deployment).

`SCRIPT_FILENAME` zawiera bezwzględną ścieżkę skryptu wejściowego. `SCRIPT_NAME` zawiera jego nazwę pliku z początkowym ukośnikiem, na przykład `/index.php`. `DOCUMENT_ROOT` zawiera katalog skryptu wejściowego.

## Przesyłanie plików

PHP parsuje treści `multipart/form-data` i wypełnia `$_FILES`, stosując `upload_max_filesize` i `post_max_size` z `php.ini`.

Rapira egzekwuje `http.max_body_size_mb` (domyślnie `8` MiB) dla całej treści żądania przed uruchomieniem PHP i zwraca `413` dla większych treści. Zwiększ `http.max_body_size_mb` do wartości `post_max_size`, gdy zezwalasz na większe pliki. Zobacz [Treść żądania](/pl/docs/http#request-bodies).

Tabela `[http.uploads]` dotyczy wyłącznie trybu Dispatcher. Rapira odrzuca ją w trybie Classic. Zobacz [Tabela `[http.uploads]`](/pl/docs/configuration#the-http-uploads-table).

## OPcache

Rapira inicjalizuje PHP raz przed startem workerów, więc wszystkie wątki workerów współdzielą jeden obszar pamięci OPcache. Z włączonym OPcache żądania ponownie używają skompilowanego bajtkodu zamiast ponownej kompilacji niezmienionych skryptów. Reguły przeładowania OPcache opisuje strona [Wdrożenie produkcyjne](/pl/docs/deployment).

## Strumieniowanie i duże odpowiedzi {#large-responses}

Tryb Classic buforuje odpowiedź bez `flush()` w pamięci do zakończenia skryptu lub wywołania `rapira_finish_request()`, aż do limitu 1 GiB. Wywołaj `flush()`, aby natychmiast wysłać nagłówki i strumieniować fragmenty bez ograniczenia 1 GiB. Włączenie `ob_implicit_flush(true)` opróżnia wyjście po każdym zapisie.

```php
<?php
// stream.php
header('Content-Type: text/event-stream');
header('Cache-Control: no-cache');

for ($i = 1; $i <= 3; $i++) {
    echo "data: event {$i}\n\n";
    flush();
    sleep(1);
}
```

Gdy buforowanie wyjścia PHP jest aktywne (`ob_start()`), wywołaj `ob_flush()` przed `flush()`. Do strumieniowania plików bez kopiowania (`Exchange::sendFile()`) użyj [trybu Dispatcher](/pl/docs/dispatcher#send-a-file) lub nagłówka reverse proxy, takiego jak `X-Accel-Redirect`. Zobacz [Przesyłanie odpowiedzi](/pl/docs/http#response-transmission).

## Tryb Classic a tryb Worker

Użyj trybu Classic, gdy aplikacja lub biblioteka zapisuje dane żądania we właściwościach statycznych albo zmiennych globalnych, lub gdy migrujesz z php-fpm przy minimalnych zmianach. Przełącz się na [tryb Worker](/pl/docs/worker), gdy aplikacja czysto resetuje stan żądania, aby uniknąć narzutu inicjalizacji dla każdego żądania.

> [!NOTE]
> `\Rapira\handle_request()` rzuca `Rapira\Exception\NotInWorkerModeError` w trybie Classic. Skrypt trybu Classic kończy działanie wraz z końcem każdego żądania i nie może uruchamiać pętli żądań.
