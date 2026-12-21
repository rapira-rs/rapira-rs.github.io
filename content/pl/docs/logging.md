---
title: Logi
description: Poziomy logowania Rapiry, nadpisania celów, diagnostyka PHP, wpisy aplikacji, formaty i RUST_LOG.
---

Rapira zapisuje wszystkie rekordy logu na stderr: zdarzenia serwera, stan pul, zdarzenia HTTP i gRPC, diagnostykę PHP oraz komunikaty aplikacji. PHP kieruje swoją diagnostykę do tego logu, gdy `error_log` w `php.ini` jest puste (wartość domyślna).

Domyślny poziom to `error`. Zmień `[log]` w `rapira.toml` lub ustaw `RUST_LOG`, aby dostosować szczegółowość.

## Poziomy i format

Skonfiguruj logowanie na stderr w sekcji `[log]` pliku `rapira.toml`:

```toml
[log]
level = "error"   # error, warn, info, debug lub trace. Domyślnie: error.
format = "plain"  # plain lub json. Domyślnie: plain.
```

`level` ustawia minimalną szczegółowość dla wszystkich celów (`error` jest najcichszy; `trace` loguje wszystko). `format` wybiera czytelne linie terminala albo jeden obiekt JSON na wiersz. Zobacz [Konfiguracja](/pl/docs/configuration).

## Nadpisania dla poszczególnych celów {#per-target-overrides}

`[log.targets]` nadpisuje `level` dla konkretnych celów:

```toml
[log]
level = "error"

[log.targets]
php = "debug"
http = "warn"
```

Klucze dopasowują się **po prefiksie**, więc `h2` pasuje też do `h2::codec` i `h2::proto`.

| Cel | Zakres |
| --- | --- |
| `rapira` | Uruchamianie serwera, stan puli `SIGUSR1`, cykl życia workerów, limity czasu watchdoga, błędy operacji `Future` bez `await()`, zamykanie |
| `http` | Nasłuchy HTTP, przetwarzanie nagłówków, pliki statyczne, zamykanie |
| `grpc` | Nasłuchy gRPC, błędy transportu, zamykanie |
| `net` | Pętle akceptowania nasłuchów i błędy akceptowania (`EMFILE` i `ENFILE` na poziomie `error`, raz na 5 sekund przy utrzymującym się błędzie; inne przejściowe błędy na poziomie `warn`) |
| `observability` | [Nasłuch metryk i sond](/pl/docs/observability): nasłuch, wygaszanie, awarie |
| `otel` | [OpenTelemetry](/pl/docs/opentelemetry/#monitoring): ostrzeżenia o nieprawidłowych identyfikatorach spanów PHP i ostrzeżenia opróżniania bufora przy zamykaniu |
| `kv` | [Magazyn klucz-wartość](/pl/docs/kv/#logging-and-shutdown): uruchamianie magazynów, ostrzeżenia odświeżania Sentinel oraz ostrzeżenia przy zamykaniu |
| `php` | Wyjście i diagnostyka z PHP |
| `app` | Wpisy aplikacji zapisane przez `\Rapira\log()` |

Rapira nie zapisuje logów dostępu per żądanie. Zależności emitują rekordy logu pod ścieżkami swoich modułów Rusta i obowiązują te same reguły prefiksów.

## Diagnostyka PHP

Rapira mapuje diagnostykę PHP na cel `php`:

| Diagnostyka | Poziom |
| --- | --- |
| Błędy krytyczne: `E_ERROR`, `E_PARSE`, `E_CORE_ERROR`, `E_COMPILE_ERROR`, `E_USER_ERROR`, `E_RECOVERABLE_ERROR` | `error` |
| Ostrzeżenia: `E_WARNING`, `E_CORE_WARNING`, `E_COMPILE_WARNING`, `E_USER_WARNING` | `warn` |
| Powiadomienia: `E_NOTICE`, `E_USER_NOTICE` | `info` |
| Wycofania: `E_DEPRECATED`, `E_USER_DEPRECATED` | `debug` |

Wycofania używają `debug`, aby komunikaty wycofania z bibliotek vendor nie zasłaniały ostrzeżeń i błędów.

Gdy [`error_reporting`](https://www.php.net/manual/en/function.error-reporting.php) maskuje diagnostykę, Rapira obniża jej poziom do `trace`:

```php
<?php
error_reporting(E_ALL & ~E_DEPRECATED & ~E_USER_DEPRECATED);
```

Ustaw `level = "trace"`, aby rejestrować zamaskowaną diagnostykę. Jeśli PHP nie zaloguje diagnostyki, tryb Worker loguje ostatnią z nich po rozruchu, po każdym żądaniu i przy wyjściu. Tryb Dispatcher sprawdza ją tylko przy wyjściu skryptu wejściowego, a tryb Classic nie loguje zamaskowanej diagnostyki.

Błędy krytyczne zachowują poziom `error` nawet przy `error_reporting(0)`. `E_CORE_ERROR` i `E_CORE_WARNING` ignorują maski skryptu, ponieważ PHP zgłasza je przed uruchomieniem skryptów.

> [!NOTE]
> Rapira domyślnie ustawia `display_errors = 0` i `log_errors = 1`, aby PHP wysyłało diagnostykę do logu zamiast do odpowiedzi HTTP. Ustawienie w `php.ini` nadpisuje oba ustawienia domyślne.

Wyjście PHP poza odpowiedzią HTTP (takie jak `echo` podczas rozruchu w trybie Worker lub dowolne `echo` w [trybie Dispatcher](/pl/docs/dispatcher)) trafia do celu `php` na poziomie `info`. Ustaw `php = "info"` pod `[log.targets]`, aby je wyświetlić.

## Logowanie z aplikacji

`\Rapira\log()` zapisuje w celu `app` we wszystkich trybach wykonania z komunikatem, opcjonalnym `\Rapira\LogLevel` (domyślnie `Info`) oraz opcjonalną tablicą kontekstu:

```php
<?php

\Rapira\log('order placed');
\Rapira\log('payment declined', \Rapira\LogLevel::Warning);
\Rapira\log('cache miss', \Rapira\LogLevel::Debug, ['key' => 'user:42', 'ttl' => 300]);
```

| Przypadek `LogLevel` | Poziom wpisu |
| --- | --- |
| `Error` | `error` |
| `Warning` | `warn` |
| `Info` | `info` |
| `Debug` | `debug` |
| `Trace` | `trace` |

Ponieważ domyślny poziom to `error`, ustaw `app = "info"` pod `[log.targets]`, aby rejestrować wywołania `Info`.

Rapira koduje tablicę kontekstu jako tekst JSON w polu `context`. W wyjściu logu JSON `fields.context` jest ciągiem znaków JSON, więc w razie potrzeby sparsuj go w kolektorze logów:

```php
<?php

\Rapira\log('checkout failed', \Rapira\LogLevel::Error, [
    'order' => 41,
    'totals' => ['net' => 1250, 'tax' => 250],
]);
```

Ponieważ `json_encode()` zamienia `Throwable` na `{}`, Rapira automatycznie rozwija wartości `Throwable` najwyższego poziomu. Rozwinięte obiekty zawierają klasę, komunikat, kod, plik, wiersz oraz maksymalnie cztery wyjątki `previous` bez śladu stosu. Zagnieżdżone wartości `Throwable` nadal kodują się jako `{}`:

```php
<?php

try {
    $gateway->charge($order);
} catch (\Throwable $e) {
    \Rapira\log('charge failed', \Rapira\LogLevel::Error, ['exception' => $e]);
}
```

`\Rapira\log()` nigdy nie rzuca wyjątków. Jeśli `jsonSerialize()` rzuci wyjątek dla wartości, Rapira wpisuje `null` dla tego klucza i zachowuje resztę.

## Formaty

Przekieruj stderr do pliku lub pozwól menedżerowi usług go zbierać. Zobacz [Wdrożenie produkcyjne](/pl/docs/deployment).

**`plain`** wypisuje czytelne linie ze znacznikiem czasu, poziomem, celem i komunikatem:

```text
2026-07-30T09:12:34.567890Z ERROR php: …
```

Kolory pojawiają się wyłącznie wtedy, gdy stderr jest terminalem. Ustaw [`NO_COLOR`](https://no-color.org/) na dowolną niepustą wartość, aby wyłączyć kolory.

**`json`** wypisuje jeden niepokolorowany obiekt JSON na wiersz ze znacznikiem czasu `timestamp` w RFC 3339 UTC w mikrosekundach, `level`, `target` i `fields`:

```text
{"timestamp":…,"level":"ERROR","fields":{"message":…},"target":…}
```

Rapira ekranuje znaki nowej linii w komunikatach (takich jak ślady stosu PHP), dzięki czemu każdy wpis pozostaje w jednym wierszu.

## `RUST_LOG`

Ustaw `RUST_LOG`, aby nadpisać filtr logowania bez edytowania `rapira.toml`:

{{< code-group >}}
{{< code-tab label="Linux / macOS" >}}
```bash
RUST_LOG=info rapira serve rapira.toml
RUST_LOG=error,rapira=debug,php=info rapira serve rapira.toml
RUST_LOG=warn,rapira=trace,http=debug rapira serve rapira.toml
```
{{< /code-tab >}}
{{< code-tab label="Windows" >}}
```powershell
$env:RUST_LOG = "info"
rapira serve rapira.toml

$env:RUST_LOG = "error,rapira=debug,php=info"
rapira serve rapira.toml

Remove-Item Env:RUST_LOG
```
{{< /code-tab >}}
{{< /code-group >}}

Cele pominięte w `RUST_LOG` nic nie emitują. Na przykład `RUST_LOG=php=info` ukrywa błędy `rapira` i `http`; dodaj goły poziom awaryjny, taki jak `error,php=info`, aby zachować pozostałe cele.

> [!WARNING]
> Niepusta zmienna `RUST_LOG` całkowicie **zastępuje** zarówno `level`, jak i `[log.targets]` (bez zmiany `format`). Usuń zmienną `RUST_LOG` lub ustaw ją na pustą, aby przywrócić filtry z `rapira.toml`.

<section class="faq-section">
<details class="faq-item">
<summary>Jak Rapira serializuje duże konteksty logów lub ciągi spoza UTF-8?</summary>
<div class="faq-answer">

Rapira normalizuje prywatną kopię tablicy kontekstu bez modyfikowania danych wywołującego, a następnie koduje ją z flagą `JSON_PARTIAL_OUTPUT_ON_ERROR`. Zasoby, nieprawidłowe ciągi UTF-8, `NAN`, `INF`, `-INF`, czyste enumy, cykle oraz nadmiernie zagnieżdżone wartości stają się `null`. Inne klucze pozostają nienaruszone. Rapira nie przycina tablic ani ciągów znaków, więc loguj identyfikatory zamiast dużych obiektów.

</div>
</details>
</section>
