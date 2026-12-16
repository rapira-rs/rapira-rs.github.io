---
title: Wiersz poleceń
description: Polecenia rapira serve i rapira pack, --extract-dir, ścieżki względne, sygnały zatrzymania i kody wyjścia.
---

Plik wykonywalny `rapira` udostępnia dwa podpolecenia:

```sh
rapira serve <CONFIG>
rapira pack <APP_DIR> -o <PATH>
```

`rapira serve` wczytuje `CONFIG`, przygotowuje wtyczki, uruchamia PHP i obsługuje żądania na pierwszym planie. `CONFIG` to wymagana ścieżka do pliku konfiguracyjnego (działa dowolna nazwa pliku; ta dokumentacja używa `rapira.toml`).

`rapira pack` osadza katalog aplikacji PHP wraz z jego plikiem `rapira.toml` w samodzielnym pliku wykonywalnym. Uruchomienie spakowanego pliku wykonywalnego bez argumentów serwuje jego paczkę z VFS `/app` w pamięci. Przekaż `--extract-dir <DIR>` lub ustaw `RAPIRA_EXTRACT_DIR`, aby rozpakować i serwować paczkę z dysku. Zobacz [Pakowanie aplikacji](/pl/docs/packing).

Uruchom niespakowany plik binarny `rapira` bez argumentów, aby wypisać pomoc użycia. Uruchom `rapira serve --help` lub `rapira pack --help`, aby uzyskać pomoc podpolecenia, oraz `rapira --version`, aby wyświetlić zainstalowaną wersję.

`rapira serve` nie przyjmuje flag konfiguracyjnych; ustawiaj tryby, liczbę workerów i adresy nasłuchu w `rapira.toml`. `RUST_LOG` i `NO_COLOR` nadpisują logowanie na stderr, `PHPRC` i `PHP_INI_SCAN_DIR` kontrolują wyszukiwanie `php.ini`, a zmienne `OTEL_*` konfigurują [OpenTelemetry](/pl/docs/opentelemetry/#configuration). Zobacz [Konfiguracja](/pl/docs/configuration).

## Uruchamianie poleceń PHP CLI {#php-cli}

Obsługa HTTP i gRPC za pomocą Rapiry nie wymaga pliku binarnego `php` na hoście. Rapira osadza `libphp` w statycznych binarkach lub dołącza ją w pakietach, archiwach i obrazach Docker.

Obecnie `rapira` udostępnia wyłącznie `rapira serve` i `rapira pack`. Nie ma jeszcze podpolecenia do uruchamiania PHP CLI ([rapira#374](https://github.com/rapira-rs/rapira/issues/374)). Pakiety (`.deb`, `.rpm`), archiwa (`.tar.gz`, `.zip`), statyczne binarki dla Linuksa oraz obrazy Docker `-distroless` nie zawierają pliku binarnego `php` CLI.

Uruchamiaj `bin/console` Symfony, `artisan` Laravela, Composera, migracje lub pojedyncze skrypty PHP na jeden z poniższych sposobów:

- **Standardowe obrazy Docker:** obrazy `ghcr.io/rapira-rs/rapira` (`trixie` i `alpine`) zawierają `/usr/local/bin/php` z tą samą wersją PHP i dołączonymi rozszerzeniami, ale nie zawierają Composera. W razie potrzeby skopiuj Composera do obrazu (`COPY --from=composer:2 /usr/bin/composer /usr/local/bin/composer`). We wdrożeniach Distroless uruchamiaj polecenia budowania (`composer install`, `cache:warmup`, `config:cache`) w etapie budującym opartym na Debianie `trixie`. Zadania czasu działania (na przykład migracje) uruchamiaj w standardowym kontenerze `trixie` lub `alpine` zbudowanym z tymi samymi rozszerzeniami i plikami aplikacji.
- **PHP CLI na hoście:** zainstaluj osobny plik binarny `php` CLI na maszynie hosta. Rapira nie odczytuje instalacji `php` na hoście ani z nią nie koliduje.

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
| `0` | Czyste zatrzymanie. `--help`, `--version` oraz niespakowany `rapira` bez argumentów również kończą się kodem `0`. |
| `1` | Błąd uruchomienia lub działania wypisany na stderr. Przykłady: nieprawidłowa konfiguracja, nieczytelny plik, błąd bindowania, błąd konfiguracji PHP lub `SIGRTMAX`, awaria nasłuchu, nieprawidłowy `--extract-dir` albo VFS w PHP 8.4 bez `--extract-dir`. |
| `2` | Nieprawidłowe argumenty wiersza poleceń, na przykład nieznana opcja lub brakujący `CONFIG`. |
| `70` | Rezydentny worker osiągnął `max_boot_failures`, zanim jego pula obsłużyła jednostkę pracy. |
| `101` | Wątek workera PHP wywołał panikę. |
| `124` | Każdy worker w jednej puli pozostał zablokowany po 5-sekundowym okresie dodatkowym watchdoga po upływie `request_terminate_timeout_secs`. |
| `130` | Drugi sygnał `SIGTERM` lub `SIGINT` (albo `Ctrl-C` / `Ctrl-Break` na Windowsie) nadszedł podczas zatrzymywania i wymusił wyjście. |
