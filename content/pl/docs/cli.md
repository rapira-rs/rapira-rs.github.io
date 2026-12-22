---
title: Wiersz poleceń
description: Polecenia rapira serve, rapira pack i rapira php, --extract-dir, ścieżki względne, sygnały zatrzymania i kody wyjścia.
---

Plik wykonywalny `rapira` udostępnia trzy podpolecenia:

```sh
rapira serve <CONFIG>
rapira pack <APP_DIR> -o <PATH>
rapira php [-c PATH] [-n] [-d KEY[=VAL]] <SCRIPT> [ARGS]...
```

`rapira serve` wczytuje `CONFIG`, przygotowuje wtyczki, uruchamia PHP i obsługuje żądania na pierwszym planie. `CONFIG` to wymagana ścieżka do pliku konfiguracyjnego (działa dowolna nazwa pliku; ta dokumentacja używa `rapira.toml`).

`rapira pack` osadza katalog aplikacji PHP wraz z jego plikiem `rapira.toml` w samodzielnym pliku wykonywalnym. Uruchomienie spakowanego pliku wykonywalnego bez argumentów serwuje jego paczkę z VFS `/app` w pamięci. Przekaż `--extract-dir <DIR>` lub ustaw `RAPIRA_EXTRACT_DIR`, aby rozpakować i serwować paczkę z dysku. Zobacz [Pakowanie aplikacji](/pl/docs/packing).

Polecenie `rapira php`, dostępne w wersji Rapira v0.12.0 i nowszych, uruchamia skrypt PHP w trybie CLI (`PHP_SAPI === "cli"`). Zobacz [Uruchamianie poleceń PHP CLI](/pl/docs/cli/#php-cli).

Uruchom niespakowany plik binarny `rapira` bez argumentów, aby wypisać pomoc użycia. Uruchom `rapira serve --help`, `rapira pack --help` lub `rapira php --help`, aby uzyskać pomoc podpolecenia. Uruchom `rapira --version`, aby wyświetlić zainstalowaną wersję.

`rapira serve` nie przyjmuje flag konfiguracyjnych; ustawiaj tryby, liczbę workerów i adresy nasłuchu w `rapira.toml`. `RUST_LOG` i `NO_COLOR` nadpisują logowanie na stderr, `PHPRC` i `PHP_INI_SCAN_DIR` kontrolują wyszukiwanie `php.ini`, a zmienne `OTEL_*` konfigurują [OpenTelemetry](/pl/docs/opentelemetry/#configuration). Zobacz [Konfiguracja](/pl/docs/configuration).

## Uruchamianie poleceń PHP CLI {#php-cli}

Obsługa HTTP i gRPC za pomocą Rapiry nie wymaga pliku binarnego `php` na hoście. Rapira osadza `libphp` w statycznych binarkach lub dołącza ją w pakietach, archiwach i obrazach Docker.

Dostępne w wersji Rapira v0.12.0 i nowszych polecenie `rapira php` uruchamia `bin/console` Symfony, `artisan` Laravela oraz skrypty PHP bezpośrednio przez `libphp`. Ustawia `PHP_SAPI` na `"cli"`, przekazuje `$argv` i `$argc`, zachowuje katalog roboczy bez zmian oraz pomija wiersze shebang `#!`. Domyślnie ustawia `max_execution_time=0` i `opcache.enable_cli=1` oraz zapisuje błędy i niebuforowane wyjście na `stderr` i `stdout`.

Przekazuj opcje `-c`, `-n` oraz `-d` przed `<SCRIPT>`. Argumenty po `<SCRIPT>` trafiają bez zmian do PHP w `$argv`.

```sh
rapira php bin/console cache:warmup
rapira php artisan migrate --force
rapira php -n -d memory_limit=512M script.php --flag
```

Polecenie `rapira php` obsługuje następujące opcje:

- `-c <PATH>`: Ścieżka do pliku lub katalogu `php.ini`.
- `-n`: Ignoruj pliki `php.ini` i dodatkowe katalogi skanowania `.ini`.
- `-d <KEY[=VAL]>`: Ustaw dyrektywę INI (`key=val` lub `key` dla `1`).

Polecenie `rapira php` uruchamia wyłącznie klasyczne skrypty PHP i nie rejestruje klas wtyczek serwerowych, takich jak `Rapira\Http\*` i `Rapira\Grpc\*`. Klasy wtyczek serwerowych istnieją tylko w `rapira serve`. Logowanie na stderr przyjmuje domyślnie poziom `warn` i respektuje `RUST_LOG`. Uruchomienia CLI wyłączają śledzenie OpenTelemetry, więc Rapira ignoruje zmienne `OTEL_*` hosta, a `\Rapira\OpenTelemetry\export_span()` nic nie robi. Po uruchomieniu skryptu wysłanie `SIGINT`, `SIGTERM`, `SIGQUIT` lub `SIGHUP` na Linuksie i macOS natychmiast kończy `rapira php` z kodem wyjścia `128 + numer sygnału`. Na Windowsie naciśnięcie `Ctrl-C` lub `Ctrl-Break` natychmiast zatrzymuje `rapira php` z kodem wyjścia `130`.

Narzędzia uruchamiające osobny plik binarny `php` z `PATH`, takie jak Composer, używają `/usr/local/bin/php` w standardowych obrazach Docker lub pliku binarnego `php` na hoście. Standardowy obraz nie zawiera Composera, narzędzia `unzip` ani rozszerzenia PHP `zip`. Zainstaluj `unzip`, gdy dodajesz `COPY --from=composer:2 /usr/bin/composer /usr/local/bin/composer`, ponieważ klasa PHP `ZipArchive` (rozszerzenie `zip`) nie zachowuje dowiązań symbolicznych ani uprawnień wykonywania. W kompilacjach Distroless uruchamiaj Composera w etapie budującym. Migracje i zadania konsolowe uruchamiaj przez `rapira php` w obrazie uruchomieniowym.

Obrazy `trixie` i `alpine` zawierają `/usr/local/bin/php` z tą samą wersją PHP i dołączonymi rozszerzeniami. We wdrożeniach Distroless uruchamiaj polecenia budowania (`composer install`, `cache:warmup`, `config:cache`) w etapie budującym Debian `trixie`.

## Ścieżki względne

Ścieżki względne w `rapira.toml` używają katalogu pliku konfiguracyjnego jako podstawy, a nie bieżącego katalogu roboczego. Pełną listę kluczy zawiera sekcja [Ścieżki względne](/pl/docs/configuration#relative-paths).

## Przykład

Ten plik `rapira.toml` obsługuje HTTP w trybie Dispatcher (domyślnym):

```toml
[http]
listen = "127.0.0.1:8000"

[http.pool]
entrypoint = "app/dispatcher.php"
```

Ustaw `mode = "worker"` lub `mode = "classic"` w `[http.pool]`, aby wybrać inny tryb. Zobacz [Tryby wykonania](/pl/docs/execution-modes).

Uruchom serwer:

```sh
rapira serve rapira.toml
```

Wyślij żądanie:

{{< code-group >}}
{{< code-tab label="Linux / macOS" >}}
```bash
curl http://127.0.0.1:8000/
```
{{< /code-tab >}}
{{< code-tab label="Windows" >}}
```powershell
curl.exe http://127.0.0.1:8000/
```
{{< /code-tab >}}
{{< /code-group >}}

Skrypty wejściowe dla trybów Classic i Worker znajdziesz w [Szybkim starcie](/pl/docs/intro/quickstart), a skrypty Dispatcher na stronie [Tryb Dispatcher](/pl/docs/dispatcher) (lub w pliku `dispatcher-sync.php` w [`examples/`](https://github.com/rapira-rs/rapira/tree/main/examples)).

## Zatrzymywanie serwera

Na Linuksie i macOS pierwszy sygnał `SIGTERM`, `SIGINT` lub `SIGQUIT` rozpoczyna kontrolowane zatrzymanie. Na Windowsie to samo zatrzymanie uruchamiają `Ctrl-C` i `Ctrl-Break`. Rapira zamyka nasłuchy, wygasza otwarte połączenia i zamyka PHP w czasie `[server].stop_timeout_secs`.

Drugi sygnał `SIGTERM` lub `SIGINT` (albo drugie `Ctrl-C` / `Ctrl-Break` na Windowsie) podczas wygaszania wymusza natychmiastowe wyjście z kodem `130`. Zobacz [Sygnały](/pl/docs/process-model#signals).

## Kody wyjścia {#exit-codes}

| Kod | Znaczenie |
| --- | --- |
| `0` | Czyste zatrzymanie lub zakończenie skryptu `rapira php` kodem `0`. `--help`, `--version` oraz niespakowany `rapira` bez argumentów również kończą się kodem `0`. |
| `1` | Błąd uruchomienia lub działania wypisany na stderr. Przykłady: nieczytelny `rapira.toml` lub skrypt PHP, nieprawidłowa konfiguracja, błąd bindowania, błąd konfiguracji PHP lub `SIGRTMAX`, awaria nasłuchu, nieprawidłowy `--extract-dir` albo VFS w PHP 8.4 bez `--extract-dir`. |
| `2` | Nieprawidłowe argumenty wiersza poleceń, na przykład nieznana opcja albo brakujący `CONFIG` lub `SCRIPT`. |
| `70` | Rezydentny worker osiągnął `max_boot_failures`, zanim jego pula obsłużyła jednostkę pracy. |
| `101` | Wątek workera PHP wywołał panikę. |
| `124` | Każdy worker w jednej puli pozostał zablokowany po 5-sekundowym okresie dodatkowym watchdoga po upływie `request_terminate_timeout_secs`. |
| `130` | Drugi sygnał `SIGTERM` lub `SIGINT` (albo `Ctrl-C` / `Ctrl-Break` na Windowsie) wymusił zakończenie podczas zatrzymywania albo `Ctrl-C` / `Ctrl-Break` zatrzymał `rapira php` na Windowsie. |
| `255` | W `rapira php`: nieprzechwycony wyjątek PHP, błąd krytyczny, błąd składni lub przerwany zapis do zamkniętego potoku wyjściowego. |

Polecenie `rapira php` zwraca młodszy bajt statusu wyjścia PHP (od `0` do `255`). Na Linuksie i macOS sygnały `SIGINT`, `SIGTERM`, `SIGQUIT` i `SIGHUP` kończą wykonanie z kodem `128 + numer sygnału`. Na Windowsie `Ctrl-C` i `Ctrl-Break` kończą wykonanie z kodem `130`.
