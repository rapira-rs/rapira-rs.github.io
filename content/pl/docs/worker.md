---
title: Tryb Worker
description: "Pętla workera Rapiry, kontrakt handle_request(), trwały stan i typowe błędy."
---

Tryb Worker utrzymuje zainicjalizowaną aplikację PHP w każdym wątku workera między żądaniami. Skrypt uruchamia aplikację raz i obsługuje żądania w pętli, podczas gdy Rapira ponownie wypełnia zmienne superglobalne. W przeciwieństwie do [trybu Classic](/pl/docs/classic), stan aplikacji pozostaje w pamięci, więc skrypt workera musi resetować stan każdego żądania. Zobacz [Tryby wykonania](/pl/docs/execution-modes) i [Frameworki](/pl/docs/frameworks/).

## Pętla trwała

Zainicjalizuj aplikację, zdefiniuj handler żądania i wywołuj `\Rapira\handle_request()`, dopóki `handle_request()` nie zwróci `false`:

```php
<?php
// worker.php
require __DIR__ . '/vendor/autoload.php';

$app = new App(); // Worker tworzy ten obiekt raz i używa go ponownie.

$handler = static function () use ($app): void {
    header('Content-Type: text/plain');
    http_response_code(200);
    echo $app->handle($_SERVER['REQUEST_URI']);
};

while (\Rapira\handle_request($handler)) {
    gc_collect_cycles();
}
```

Dispatcher jest trybem domyślnym. Wybierz tryb Worker przez `mode = "worker"` w sekcji `[http.pool]` pliku `rapira.toml`:

```toml
[http]
listen = "127.0.0.1:8000"

[http.pool]
entrypoint = "app/worker.php"
mode = "worker"
```

```sh
rapira serve rapira.toml
```

Wszystkie klucze puli opisuje [Konfiguracja](/pl/docs/configuration#http-pool).

## Kontrakt `handle_request()`

`\Rapira\handle_request(callable $handler): bool` działa następująco:

- **Czeka bez zużycia CPU:** blokuje wątek workera do czasu nadejścia żądania.
- **Ponownie wypełnia zmienne superglobalne:** wypełnia `$_GET`, `$_POST`, `$_SERVER`, `$_COOKIE`, `$_FILES` i `$_REQUEST` przed uruchomieniem handlera.
- **Wywołuje `$handler` bez argumentów:** użyj `function (): void` i przechwytuj zależności przez `use`. Rapira ignoruje każdą zwracaną wartość.
- **Wysyła wyjście handlera:** `echo`, `print`, `header()`, `http_response_code()` oraz `setcookie()` budują odpowiedź. Zobacz [HTTP](/pl/docs/http).
- **Sygnalizuje zamknięcie:** zwraca `true` po każdym żądaniu i `false`, gdy worker zatrzymuje się lub restartuje aplikację. Wyjdź z pętli i skryptu po otrzymaniu `false`.
- **Wyłącznie pętla najwyższego poziomu:** wywołanie `handle_request()` wewnątrz handlera, funkcji shutdown lub destruktora rzuca `\Error`.

Po każdym powrocie z handlera Rapira uruchamia funkcje shutdown żądania, opróżnia bufory wyjścia, zamyka sesję, wysyła odpowiedź i przywraca zmiany INI z czasu działania.

Przed pierwszym wywołaniem `handle_request()` tablica `$_SERVER` zawiera środowisko startowe i środowisko puli oraz ścieżkę skryptu wejściowego, jak w PHP CLI. Zobacz [`$_SERVER` przed pierwszym żądaniem](/pl/docs/execution-modes#server-before-the-first-request).

## Jedna pętla na worker

Uruchamiaj jedną pętlę `handle_request()` z jednym handlerem routera na skrypt workera. W poniższym przykładzie druga pętla startuje dopiero wtedy, gdy pierwsza pętla `handle_request()` zwróci `false` podczas zamykania lub restartu aplikacji:

```php
while (\Rapira\handle_request($api)) {
}

// Kod dociera tutaj tylko podczas zamykania.
while (\Rapira\handle_request($web)) {
}
```

## Stan utrzymujący się między żądaniami

Obiekty utworzone poza handlerem utrzymują się do zakończenia cyklu aplikacji, w tym autoloader, kontener, konfiguracja, trasy, połączenia i pamięci podręczne. Wartości utworzone wewnątrz handlera należą do jednego żądania i zwalniają się po zniknięciu ostatnich referencji.

Każda instancja aplikacji startuje w rozwiązanym katalogu skryptu wejściowego, a `chdir()` utrzymuje się w kolejnych żądaniach tej instancji aplikacji. Wywołanie `proc_open()` bez `$cwd` uruchamia proces potomny w katalogu startowym serwera. Przekaż `getcwd()` jako `$cwd`, aby użyć katalogu aplikacji.

Otwieraj `php://input` wewnątrz handlera dla każdego żądania. Ponowne użycie uchwytu z wcześniejszego żądania lub startu może odczytać niewłaściwą treść lub zawieść.

Rapira przywraca zmiany INI z czasu działania wprowadzone podczas żądania po zakończeniu odpowiedzi. Obejmuje to wywołania `ini_set()`, `error_reporting()`, `set_time_limit()`, `set_include_path()` oraz `session_set_save_handler()` wewnątrz handlera. Ustawienia INI i wywołania `session_set_save_handler()` wykonane przed pętlą pozostają aktywne jako linia bazowa cyklu. Po zakończeniu cyklu PHP przywraca te ustawienia do wartości startowych z `php.ini`. Jeśli żądanie zwiększy `memory_limit` i utrzyma żywą pamięć powyżej linii bazowej, worker czysto się zrestartuje po wysłaniu odpowiedzi.

> [!WARNING]
> Właściwości statyczne, singletony i rejestry utrzymują się między żądaniami. Używaj [trybu Classic](/pl/docs/classic), dopóki aplikacja nie resetuje czysto stanu globalnego.

## Funkcje shutdown {#shutdown-functions}

Cykl workera trwa od uruchomienia skryptu wejściowego do jego zakończenia. PHP uruchamia funkcje shutdown zarejestrowane przed pętlą raz na końcu cyklu. PHP uruchamia funkcje shutdown zarejestrowane wewnątrz handlera na końcu tego żądania w bieżącym katalogu aplikacji.

Na końcu cyklu PHP przywraca katalog zapisany przed uruchomieniem skryptu wejściowego (zwykle katalog startowy serwera). Następnie PHP wykonuje callbacki shutdown z inicjalizacji i końcowe destruktory w kolejności rejestracji, a po nich callbacki zarejestrowane po pętli. W kodzie shutdown cyklu używaj ścieżek bezwzględnych, takich jak `__DIR__ . '/var/last.log'`.

```php
register_shutdown_function(static function (): void {
    // Uruchamia się raz po zakończeniu cyklu workera.
});

$handler = static function (): void {
    register_shutdown_function(static function (): void {
        // Uruchamia się na końcu tego żądania.
    });
};

while (\Rapira\handle_request($handler)) {
}
```

PHP niszczy obiekt dopiero wtedy, gdy nie pozostają do niego żadne referencje, a nie automatycznie na końcu żądania. Obiekty trzymane poza handlerem uruchamiają `__destruct()` raz po zakończeniu cyklu workera.

Nieprzechwycony wyjątek w funkcji shutdown żądania wywołuje callback z `set_exception_handler()`. Bez niego Rapira loguje błąd i zwraca `500`, albo ucina odpowiedź, jeśli wysyłanie już się rozpoczęło. Pętla workera działa dalej, ale PHP pomija pozostałe funkcje shutdown tego żądania.

<section class="faq-section">
<details class="faq-item">
<summary>Dlaczego funkcja shutdown z inicjalizacji nie uruchamia się po pierwszym żądaniu?</summary>
<div class="faq-answer">

PHP przechowuje funkcje shutdown w stanie żądania i czyści je podczas zamykania żądania. Przy pierwszym wywołaniu `handle_request()` Rapira zapisuje i usuwa callbacki inicjalizacji, dzięki czemu każde żądanie uruchamia tylko własne callbacki. Na końcu cyklu Rapira przywraca zapisane callbacki oraz wszystkie callbacki zarejestrowane po pętli.

</div>
</details>
</section>

## Strumieniowanie i duże odpowiedzi {#large-responses}

Tryb Worker buforuje odpowiedź bez `flush()` w pamięci do powrotu handlera lub wywołania `rapira_finish_request()`, aż do limitu 1 GiB. Wywołaj `flush()`, aby natychmiast wysłać nagłówki i strumieniować fragmenty bez ograniczenia 1 GiB. Włączenie `ob_implicit_flush(true)` opróżnia wyjście po każdym zapisie.

```php
<?php
// stream-worker.php
$handler = static function (): void {
    header('Content-Type: text/event-stream');
    header('Cache-Control: no-cache');

    for ($i = 1; $i <= 3; $i++) {
        echo "data: event {$i}\n\n";
        flush();
        sleep(1);
    }
};

while (\Rapira\handle_request($handler)) {
}
```

Gdy buforowanie wyjścia PHP jest aktywne (`ob_start()`), wywołaj `ob_flush()` przed `flush()`. Jeśli klient rozłączy się podczas strumieniowania, Rapira kończy tylko bieżące żądanie i utrzymuje działanie pętli workera, chyba że ustawiono `ignore_user_abort(true)`. Do strumieniowania plików bez kopiowania (`Exchange::sendFile()`) użyj [trybu Dispatcher](/pl/docs/dispatcher#send-a-file) lub nagłówka reverse proxy, takiego jak `X-Accel-Redirect`. Zobacz [Przesyłanie odpowiedzi](/pl/docs/http#response-transmission).

## Wyłącznie tryb Worker

`\Rapira\handle_request()` rzuca `Rapira\Exception\NotInWorkerModeError` w trybach Classic i Dispatcher. Wszystkie klasy wyjątków Rapiry implementują `Rapira\Exception\RapiraThrowable`. Błędy użycia, takie jak zagnieżdżone wywołania `handle_request()`, rzucają zwykłe `\Error` lub `\ValueError`, których `catch (RapiraThrowable)` nie przechwytuje.

Użyj `\Rapira\get_mode()` w skryptach obsługujących wiele trybów. Zobacz [Odczyt trybu w czasie działania](/pl/docs/execution-modes#reading-the-mode-at-runtime).

## Typowe problemy

- **Wyciekający stan żądania:** resetuj rosnące tablice statyczne, obiekty żądania przechowywane w singletonach oraz kontekst loggera przypisany do użytkownika wewnątrz handlera. Ustaw `http.pool.max_requests`, aby poddawać każdą instancję aplikacji recyklingowi po `max_requests` do `1.5 × max_requests` żądań i ograniczać wycieki pamięci.
- **Niezebrane cykle referencji:** zliczanie referencji zwalnia acykliczne obiekty natychmiast, podczas gdy grafy cykliczne czekają na kolektor cykli. Wywołanie `gc_collect_cycles()` między żądaniami utrzymuje przewidywalny czas zbierania.
- **Zablokowane żądania:** ustaw `http.pool.request_terminate_timeout_secs`, aby przerwać PHP i wybudzić zablokowane zapisy odpowiedzi po przekroczeniu limitu. Okres dodatkowy watchdoga i kod wyjścia `124` opisuje [Zarządzanie pulą](/pl/docs/process-model#pool-management).
- **Nieudane rozruchy:** jeśli skrypt zakończy działanie przed wywołaniem `handle_request()`, Rapira ponawia próbę z opóźnieniem (backoff). Po `http.pool.max_boot_failures` (domyślnie `5`) przed obsłużeniem jakiegokolwiek żądania Rapira kończy działanie z kodem `70`. Zobacz [Zarządzanie pulą](/pl/docs/process-model#pool-management).
- **Nieprzechwycone wyjątki a błędy krytyczne:** nieprzechwycony wyjątek w handlerze wywołuje `set_exception_handler()` albo zwraca `500` (lub ucina już rozpoczętą odpowiedź) bez przerywania pętli. `exit()` i `die()` kończą tylko bieżące żądanie i wysyłają bieżące wyjście. Błąd krytyczny kończy skrypt i uruchamia go od nowa w czystym stanie.
- **Praca po odpowiedzi:** wywołaj [`rapira_finish_request()`](/pl/docs/http#finishing-the-response-early), aby wysłać odpowiedź przed wykonaniem zadań po odpowiedzi.

## Inspekcja żywych obiektów {#object-inspection}

Użyj dwóch funkcji czasu uruchomienia do inspekcji zachowanych obiektów w trybach Worker i Dispatcher:

- `\Rapira\count_objects(): array` zwraca `array<class-string, int<1, max>>` żywych obiektów w procesie według klasy bez dodawania silnych referencji.
- `\Rapira\get_objects(array $classes = []): \WeakMap` zwraca `\WeakMap<object, null>` żywych obiektów, opcjonalnie filtrowanych po nazwach klas lub interfejsów przez `instanceof` bez wywoływania autoloadingu.

```php
$counts = \Rapira\count_objects();
\Rapira\log('live objects', \Rapira\LogLevel::Debug, [
    'orders' => $counts[App\Order::class] ?? 0,
]);

$leaked = \Rapira\get_objects([App\Order::class]);
foreach ($leaked as $order => $_) {
    // Sprawdzaj zachowane instancje przez słabe referencje, nie blokując odśmiecania.
}
```

Obie funkcje uwzględniają obiekty w niezebranych cyklach referencji, dopóki PHP ich nie zbierze. Przekazanie elementu niebędącego ciągiem znaków w `$classes` rzuca `\TypeError`.

## Stuby dla IDE

Dodaj [`rapira.stub.php`](https://github.com/rapira-rs/rapira/blob/main/crates/sapi/rapira.stub.php) oraz [`rapira_exception.stub.php`](https://github.com/rapira-rs/rapira/blob/main/crates/sapi/rapira_exception.stub.php) do swojego projektu, aby uzyskać podpowiadanie typów w IDE.
