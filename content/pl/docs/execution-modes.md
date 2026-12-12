---
title: Tryby wykonania
description: "Działanie trybów Classic, Worker i Dispatcher, wybór trybu i identyfikacja w czasie działania."
---

Pula HTTP uruchamia PHP w jednym z trzech trybów wykonania. [Pula gRPC](/pl/docs/grpc) zawsze używa trybu Dispatcher.

| Tryb | Zachowanie |
| --- | --- |
| [Classic](/pl/docs/classic) | Za każdym razem uruchamia skrypt wejściowy w nowym żądaniu PHP, jak php-fpm. |
| [Worker](/pl/docs/worker) | Inicjalizuje aplikację raz i obsługuje żądania w pętli, wypełniając na nowo zmienne superglobalne PHP. |
| [Dispatcher](/pl/docs/dispatcher) | Inicjalizuje aplikację raz i dostarcza każde żądanie jako obiekt przez wywołanie API. |

Te nazwy trybów to wartości `http.pool.mode` oraz przypadki typu wyliczeniowego `Rapira\Mode`. Classic czyści stan aplikacji po każdym żądaniu. Worker i Dispatcher utrzymują jedną zainicjalizowaną aplikację między żądaniami.

## Classic

Rapira uruchamia skrypt wejściowy za każdym razem w nowym żądaniu PHP, ponownie wypełnia zmienne superglobalne, wysyła odpowiedź i czyści stan żądania. Trwałe połączenia oraz stan rozszerzeń pozostają w wątku workera. Istniejące aplikacje php-fpm działają bez zmian w kodzie, z PHP osadzonym bezpośrednio w procesie serwera zamiast przez FastCGI. Zobacz [Tryb Classic](/pl/docs/classic).

## Worker

Tryb Worker używa tych samych zmiennych superglobalnych oraz funkcji wyjścia (`echo`, `header()`) co tryb Classic. Skrypt wejściowy inicjalizuje aplikację raz i czeka w pętli. Dla każdego żądania Rapira wypełnia na nowo zmienne superglobalne i wywołuje handler.

Inicjalizacja wykonuje się raz na instancję aplikacji, a nie dla każdego żądania, co zmniejsza opóźnienia żądań. Właściwości statyczne, singletony i stan globalny utrzymują się między żądaniami. Ustaw [`http.pool.max_requests`](/pl/docs/configuration#http-pool), aby poddawać recyklingowi instancje aplikacji i ograniczać wycieki pamięci. Zobacz [Tryb Worker](/pl/docs/worker) i [HTTP](/pl/docs/http).

## Dispatcher

W trybie Dispatcher skrypt wejściowy pobiera każdą jednostkę pracy przez `\Rapira\get_dispatcher()->receive()`. Pule HTTP dostarczają obiekty `Rapira\Http\Exchange` (opakowujące `Rapira\Http\Request` i metody odpowiedzi). Pule gRPC dostarczają obiekty `Rapira\Grpc\UnaryCall` lub `Rapira\Grpc\ServerStreamingCall`.

Rapira nie wypełnia zmiennych superglobalnych w tym trybie. Kod odczytujący zmienne superglobalne wymaga trybu Worker lub adaptera. Wyjście PHP z `echo` trafia do celu logowania `php` na poziomie `info` zamiast do klienta.

Wątek workera w trybie Dispatcher może utrzymywać do 128 współbieżnych jednostek pracy z PHP Fibers przy pobieraniu zadań przez `tryReceive()`. Wywołanie `receive()` blokuje wątek workera podczas oczekiwania. Przy 128 otwartych jednostkach `tryReceive()` zwraca `null`, `receive(0)` rzuca `Rapira\Exception\TimeoutException`, a `receive()` z niezerowym limitem czasu rzuca `\Error`. Zwiększ `http.pool.workers` lub `grpc.pool.workers`, aby dodać równoległe wątki workerów. Zobacz [Tryb Dispatcher](/pl/docs/dispatcher) i [gRPC](/pl/docs/grpc).

## `$_SERVER` przed pierwszym żądaniem {#server-before-the-first-request}

W trybach Worker i Dispatcher skrypt wejściowy uruchamia się przed pierwszym żądaniem. Przy starcie Rapira wypełnia `$_SERVER` tak jak PHP CLI dla `php entrypoint.php`:

| Klucz | Wartość |
| --- | --- |
| Zmienne środowiskowe puli i procesu | Wartości z [`[http.pool.env]`](/pl/docs/configuration#http-pool-env), `[grpc.pool.env]` lub środowiska startowego |
| `PHP_SELF`, `SCRIPT_NAME`, `SCRIPT_FILENAME`, `PATH_TRANSLATED` | Bezwzględna ścieżka skryptu wejściowego |
| `DOCUMENT_ROOT` | Pusty ciąg znaków |
| `REQUEST_TIME`, `REQUEST_TIME_FLOAT` | Czas startu skryptu wejściowego |
| `argv` | Lista zawierająca bezwzględną ścieżkę skryptu wejściowego |
| `argc` | `1` |

`$_SERVER` otrzymuje zmienne środowiskowe, gdy `variables_order` zawiera `S`. `$_ENV` otrzymuje je wyłącznie wtedy, gdy `variables_order` zawiera `E` (produkcyjne `GPCS` pomija `E`). Ścieżka skryptu wejściowego zastępuje dowolną zmienną środowiskową o tej samej nazwie, na przykład `SCRIPT_FILENAME`. `$argv` i `$argc` odpowiadają `$_SERVER`.

W trybie Dispatcher `$_SERVER` zachowuje te wartości startowe do restartu skryptu wejściowego, a dane żądania znajdują się w obiekcie żądania. W trybie Worker Rapira w każdym żądaniu wypełnia `$_SERVER` na nowo wpisami z [`[http.pool.env]`](/pl/docs/configuration#http-pool-env) oraz danymi żądania. Zmienne żądania nadpisują wpisy puli o tej samej nazwie, a `SCRIPT_NAME` zawiera `/<entry-script>`. W trybie Classic `$_SERVER` każdego żądania również zawiera wyłącznie wpisy [`[http.pool.env]`](/pl/docs/configuration#http-pool-env) i żadnych innych zmiennych środowiskowych procesu.

## Odczyt trybu w czasie działania {#reading-the-mode-at-runtime}

`\Rapira\get_mode()` zwraca tryb puli jako przypadek enuma `Rapira\Mode` (`Classic`, `Worker` lub `Dispatcher`). Nie przyjmuje argumentów i nigdy nie rzuca wyjątków. Rapira odczytuje tryb raz przy starcie i ignoruje przeładowania, więc w celu zmiany trybu zrestartuj serwer.

```php
<?php
// entry.php

use Rapira\Mode;

$app = require __DIR__ . '/bootstrap.php';

match (\Rapira\get_mode()) {
    Mode::Classic => $app->handleOnce(),
    Mode::Worker => $app->runWorkerLoop(),
    Mode::Dispatcher => $app->runDispatcherLoop(),
};
```

## Wybór trybu

Klucz `mode` w `[http.pool]` wybiera tryb HTTP (domyślnie `"dispatcher"`). Ustaw go jawnie w `rapira.toml`:

```toml
[http]
listen = "127.0.0.1:8000"

[http.pool]
entrypoint = "public/index.php"
mode = "classic"                      # "classic", "worker" lub "dispatcher". Domyślnie: "dispatcher".
```

```sh
rapira serve rapira.toml
```

Pula HTTP obsługuje wszystkie trzy tryby. Pula gRPC obsługuje wyłącznie `"dispatcher"` i odrzuca inne wartości przy starcie.

W trybach Worker i Dispatcher skrypt wejściowy musi odbierać przychodzące żądania w pętli. Jeśli zwykły skrypt php-fpm zakończy działanie przed przyjęciem żądania, Rapira zliczy nieudany rozruch. Zobacz [Zarządzanie pulą](/pl/docs/process-model#pool-management).

Użyj Classic, gdy stan globalny nie może utrzymywać się między żądaniami. Użyj Worker, gdy aplikacja czyta zmienne superglobalne i czysto resetuje stan żądania (zobacz [Frameworki](/pl/docs/frameworks/)). Jeden tryb dotyczy całej puli. Pule HTTP i gRPC mogą używać różnych trybów w jednym serwerze. Niezgodne trasy HTTP uruchamiaj w osobnej instancji Classic.

> [!TIP]
> Zacznij od trybu Classic podczas migracji z php-fpm. Przełącz się na tryb Worker po potwierdzeniu, że aplikacja resetuje stan żądania między kolejnymi żądaniami.
