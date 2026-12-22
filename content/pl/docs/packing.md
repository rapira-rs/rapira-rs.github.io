---
title: Pakowanie aplikacji
description: Spakuj aplikację PHP do samodzielnego pliku wykonywalnego Rapiry i uruchamiaj ją z VFS /app w pamięci lub z katalogu rozpakowania.
---

`rapira pack` osadza katalog aplikacji PHP oraz jego `rapira.toml` w kopii pliku wykonywalnego `rapira`. Uruchom spakowany plik wykonywalny bez argumentów, aby serwować aplikację z wirtualnego systemu plików (VFS) `/app` w pamięci bez rozpakowywania plików na dysk.

Przekaż `--extract-dir` lub ustaw `RAPIRA_EXTRACT_DIR`, gdy środowisko działa na PHP 8.4 albo wymaga plików na dysku. Rapira wtedy rozpakowuje paczkę raz i uruchamia z dysku.

## Tworzenie spakowanego pliku wykonywalnego

Spakuj katalog aplikacji zawierający `rapira.toml` oraz pliki PHP:

```bash
rapira pack . -o dist/my-app
```

Uruchom spakowany plik wykonywalny bez argumentów:

```bash
./dist/my-app
```

| Opcja | Domyślnie | Znaczenie |
| --- | --- | --- |
| `APP_DIR` | wymagane | Katalog zawierający aplikację PHP i `rapira.toml`. |
| `-o, --output <PATH>` | wymagane | Ścieżka wyjściowego pliku wykonywalnego. Rapira zapisuje plik binarny atomowo (z uprawnieniami `0755` na Linuksie i macOS). |
| `--base <BINARY>` | uruchomiona `rapira` | Czysty plik wykonywalny `rapira` do osadzenia paczki. |
| `--config <REL>` | `rapira.toml` | Ścieżka do `rapira.toml` względem `APP_DIR`. |
| `--php-ini <REL>` | nieustawione | Opcjonalna ścieżka do `php.ini` względem `APP_DIR`. |
| `--level <1..=22>` | `3` | Poziom kompresji Zstd dla osadzonego ładunku. |

Rapira waliduje `rapira.toml` przed zapisem i wymaga `[http]` lub `[grpc]`. Zarówno `--config`, jak i `--php-ini` odrzucają początkowe i końcowe ukośniki, ukośniki odwrotne, `//` oraz segmenty `.` i `..` (przekaż `rapira.toml`, a nie `./rapira.toml`). Jeśli przekażesz `--php-ini`, plik musi istnieć jako zwykły plik wewnątrz `APP_DIR`.

Jeśli `--output` leży wewnątrz `APP_DIR`, Rapira pomija go automatycznie, aby nie spakował samego siebie. Uruchomienie `./my-app serve /path/to/rapira.toml` ignoruje osadzoną paczkę i obsługuje ten zewnętrzny plik. Rapira odmawia ponownego pakowania już spakowanego pliku wykonywalnego. Przekaż `--base` z czystym plikiem binarnym `rapira`, gdy uruchamiasz `pack` ze spakowanego pliku binarnego.

> [!NOTE]
> `rapira pack` osadza Twoją aplikację w bazowym pliku binarnym i nie dołącza bibliotek współdzielonych. Przekaż [statyczną binarkę wydania dla Linuksa](/pl/docs/intro/installation/#static-linux) do `--base`, aby uzyskać jeden samowystarczalny plik z osadzonym PHP. Jeśli bazowy plik binarny linkuje się dynamicznie z `libphp.so`, utrzymuj pasującą `libphp.so` na hoście. Możesz też uruchamiać go w obrazie `ghcr.io/rapira-rs/rapira` z tą samą wersją pomocniczą PHP i biblioteką C.
>
> Na Windowsie trzymaj `php8ts.dll` i jej biblioteki DLL czasu wykonania obok spakowanego pliku wykonywalnego lub w `PATH`. Trzymaj `ext\` obok spakowanego pliku wykonywalnego. W przeciwnym razie ustaw bezwzględną ścieżkę `extension_dir` w pliku `php.ini`, który osadza `--php-ini` lub wskazuje `PHPRC`. PHP nie szuka rozszerzeń w `PATH`. Zainstaluj pasujący pakiet [Microsoft Visual C++ Redistributable](https://learn.microsoft.com/en-us/cpp/windows/latest-supported-vc-redist) na hoście docelowym.

## Obsługiwane cele i limity paczki

`rapira pack` obsługuje **64-bitowe pliki wykonywalne ELF** (Linux), **64-bitowe pliki wykonywalne Mach-O little-endian** (macOS) oraz **64-bitowe pliki PE (`PE64`)** (Windows x64 i ARM64).

Na macOS Rapira umieszcza paczkę wewnątrz `__LINKEDIT` przed `LC_CODE_SIGNATURE` i zapisuje podpis ad-hoc SHA-256, aby plik binarny uruchamiał się bez dodatkowego kroku podpisywania. Utrzymuje `LC_SYMTAB` wyrównany z granicą podpisu, więc `codesign --force` zachowuje paczkę.

Na Windowsie Rapira dopisuje paczkę jako nakładkę `PE64` na końcu pliku i przed osadzeniem usuwa istniejącą tabelę podpisu Authenticode. Spakowany plik wykonywalny można podpisać za pomocą Authenticode po spakowaniu, ponieważ Rapira szuka nakładki przed `IMAGE_DIRECTORY_ENTRY_SECURITY`.

Limity i sprawdzenia paczki:

- **Maksymalny rozmiar manifestu:** 64 MiB.
- **Maksymalny rozmiar nieskompresowanego ładunku:** 1 GiB.
- **Integralność:** podczas dekodowania Rapira weryfikuje nieskompresowaną długość i skrót SHA-256.
- **Ścieżki i metadane:** wszystkie ścieżki plików i cele dowiązań symbolicznych muszą być prawidłowym UTF-8. Rapira zachowuje czasy modyfikacji i bity uprawnień (`0777`).
- **Dowiązania symboliczne:** Rapira obsługuje względne dowiązania symboliczne pozostające wewnątrz `APP_DIR` (maksymalna głębokość 40). Bezwzględne dowiązania oraz dowiązania uciekające poza `APP_DIR` kończą się błędem podczas `pack` i dekodowania.
- **Pliki specjalne:** Rapira odrzuca FIFO, gniazda i węzły urządzeń.

## VFS `/app` w pamięci {#vfs}

Uruchomienie spakowanego pliku wykonywalnego bez `--extract-dir` i `RAPIRA_EXTRACT_DIR` montuje paczkę w pamięci pod `/app` i wczytuje `/app/<config>`. Zarówno `/app/...`, jak i `file:///app/...` rozwiązują się wewnątrz VFS.

> [!NOTE]
> VFS w pamięci wymaga **PHP 8.5 lub nowszego**. W PHP 8.4 uruchomienie spakowanego pliku wykonywalnego bez `--extract-dir` ani `RAPIRA_EXTRACT_DIR` kończy się kodem `1`.

Ścieżki spoza `/app` i schematy inne niż `file` (`php://`, `phar://`, `http://`) przechodzą do PHP i systemu plików hosta bez zmian.

### System plików tylko do odczytu

VFS `/app` jest ściśle tylko do odczytu. `stat` usuwa bity zapisu (`mode & 0555`), a `is_writable()`, `is_writeable()` i `SplFileInfo::isWritable()` zwracają `false` wewnątrz `/app`.

Te operacje kończą się błędem `EROFS` (`Read-only file system`), gdy dotyczą `/app`:

- Otwieranie plików w trybach zapisu (`w`, `a`, `x`, `c`, `+`) lub wywołanie `file_put_contents()`.
- `unlink()`, `mkdir()`, `rmdir()` i `rename()` ze źródłem lub celem wewnątrz `/app`.
- `touch()`, `chmod()`, `chown()`, `lchown()`, `chgrp()` i `lchgrp()`.
- `symlink()` ze ścieżką dowiązania wewnątrz `/app` (dowiązania symboliczne na hoście wskazujące `/app/...` działają).
- `link()` z celem lub dowiązaniem wewnątrz `/app`.

Zapisuj pliki czasu działania, takie jak logi, sesje, pamięci podręczne i przesyłane pliki, do zapisywalnego katalogu hosta (`/tmp`) lub zewnętrznego magazynu.

### Katalog roboczy, `include_path` i `open_basedir`

Każdy worker startuje w katalogu VFS swojego skryptu wejściowego `/app`. `getcwd()` zwraca wirtualną ścieżkę `/app`, a `chdir()` swobodnie przełącza między `/app` i katalogami hosta.

Ścieżki względne w `include`, `require`, `include_once`, `require_once` i `fopen()` z `use_include_path` rozwiązują się względem katalogu roboczego VFS bez wycieku `.` do katalogu roboczego hosta. Jawne ścieżki hosta w `include_path` nadal rozwiązują się na hoście.

`open_basedir` w PHP stosuje się do otwierania plików VFS, `stat`, `copy()`, `linkinfo()`, odczytów katalogów, `glob()`, `glob://`, `GlobIterator`, `realpath()`, `readlink()`, `chdir()`, `SplFileInfo` i `SplFileObject`.

Ustaw `$useIncludePath` na `true`, aby przeszukać `include_path` za pomocą `SplFileObject` lub `SplFileInfo::openFile()`. PHP pomija to wyszukiwanie dla ścieżek bezwzględnych i ścieżek zaczynających się od `./` lub `../`. `getPathname()` zachowuje podaną nazwę.

Jeśli podana ścieżka wskazuje katalog, PHP zgłasza wyjątek `LogicException` przed wyszukiwaniem. Jeśli PHP znajduje katalog dopiero podczas przeszukiwania `include_path`, może go otworzyć w trybie odczytu. Wtedy `fread()` zwraca `false` i zgłasza błąd odczytu katalogu.

### Obsługiwane API PHP i procesy potomne

Hooki VFS obejmują zwykłe strumienie plikowe (`fopen`, `file_get_contents`, `parse_ini_file`, `fseek`, `feof`, współdzielony `flock` z `LOCK_SH`/`LOCK_UN`), funkcje `stat`, `copy`, `linkinfo`, `realpath`, `readlink`, `SplFileInfo` i `SplFileObject`. Iteracja katalogów obejmuje `opendir`, `scandir`, `DirectoryIterator`, `FilesystemIterator` i `RecursiveDirectoryIterator`. Dopasowywanie wzorców obsługuje `glob()`, `glob://` i `GlobIterator` (`GLOB_MARK`, `GLOB_NOSORT`, `GLOB_NOCHECK`, `GLOB_NOESCAPE`, `GLOB_BRACE`, `GLOB_ONLYDIR`). Wyłączna blokada `flock(..., LOCK_EX)` kończy się błędem `EROFS`.

Z flagą `GLOB_BRACE` funkcja `glob()` przetwarza warianty w podanej kolejności i zachowuje powtarzające się wyniki. Domyślnie sortuje wyniki każdego wariantu osobno. `GLOB_NOCHECK` zachowuje każdy wzorzec bez dopasowań na jego pierwotnej pozycji. Następnie PHP stosuje `open_basedir` i `GLOB_ONLYDIR` do wszystkich wyników, w tym do tych wzorców.

VFS `/app` istnieje wyłącznie wewnątrz Rapiry i PHP. Procesy podrzędne uruchomione przez `proc_open()`, `exec()` lub rozszerzenia natywne widzą wyłącznie system plików hosta i dziedziczą katalog roboczy procesu hosta.

## Konfiguracja, pliki statyczne i `sendFile()`

Ścieżki względne w osadzonym `rapira.toml` rozwiązują się względem katalogu `/app/<config>`. Te klucze czytają bezpośrednio z `/app`:

- `http.pool.entrypoint` i `grpc.pool.entrypoint`
- `http.static.root`
- `http.sendfile.root`
- `grpc.descriptor_set` (ścieżki plikowe)
- `grpc.auth.tokens_file`

Te klucze zawsze używają zapisywalnych ścieżek hosta:

- `http.uploads.dir` (domyślnie katalog tymczasowy hosta)
- `server.pidfile`
- gniazda nasłuchu `unix:` w `[http]`, `[grpc]` i `[observability]`

Gdy `http.static.root` wskazuje katalog pod `/app`, [middleware plików statycznych](/pl/docs/static-files) serwuje niezmienne bajty VFS bezpośrednio z pamięci. Unika wywołań systemowych dysku i omija limity dyskowej pamięci podręcznej plików (1 sekunda TTL, 256 KiB na plik, 16 MiB łącznie).

W trybie Dispatcher [`Exchange::sendFile()`](/pl/docs/dispatcher#send-a-file) rozwiązuje katalogi główne `/app` oraz ścieżki względne względem katalogu roboczego VFS i strumieniuje bajty z pamięci. Katalogi główne VFS i hosta pozostają odizolowane: katalogi główne `/app` odrzucają ścieżki hosta, a katalogi główne hosta odrzucają ścieżki `/app`.

## `php.ini` i OPcache {#php-ini-opcache}

Gdy `PHPRC` jest nieustawiona lub pusta, spakowany plik wykonywalny ignoruje pliki `php.ini` hosta i `PHP_INI_SCAN_DIR`:

- Z `--php-ini <REL>` Rapira wczytuje ten osadzony plik (bezpośrednio z pamięci w trybie VFS lub z dysku w trybie `--extract-dir`).
- Bez `--php-ini` PHP używa wbudowanych ustawień domyślnych oraz `display_errors=0` i `log_errors=1` Rapiry.

Gdy ustawisz niepustą zmienną `PHPRC`, `PHPRC` i `PHP_INI_SCAN_DIR` z hosta nadpisują osadzony `php.ini`.

W trybie VFS Rapira konfiguruje OPcache automatycznie przed inicjalizacją:

- Ustawia `opcache.validate_timestamps = 0`, `opcache.validate_permission = 0`, `opcache.file_update_protection = 0` i `opcache.revalidate_path = 1`.
- Instaluje wszystkie hooki VFS przed uruchomieniem `opcache.preload`, dzięki czemu skrypty preload wewnątrz `/app` działają.
- Miesza skrót SHA-256 manifestu z `zend_system_id`, dzięki czemu wpisy `opcache.file_cache` nigdy nie kolidują między wersjami paczek.

> [!NOTE]
> Wieloworkerowy OPcache wymaga PHP 8.4.29, 8.5.14, 8.6.1 lub nowszego (PHP 8.5 i PHP 8.6 włączają OPcache domyślnie). Starsze wydania poprawkowe (takie jak PHP 8.6.0) kończą się błędem przy starcie, chyba że łączna liczba workerów wynosi `1` lub ustawisz `opcache.enable = 0` przez `--php-ini` albo `PHPRC`.

Ponieważ VFS `/app` jest niezmienny, przeładowanie (`SIGUSR2` lub `SIGHUP`) resetuje OPcache i poddaje aplikacje recyklingowi z użyciem tej samej paczki. Podmień i zrestartuj plik wykonywalny, aby wdrożyć nowy kod.

## Rozpakowanie na dysk przez `--extract-dir` {#extract-dir}

Przekaż `--extract-dir <DIR>` lub ustaw `RAPIRA_EXTRACT_DIR`, aby uruchamiać z dysku zamiast z VFS:

```bash
./my-app --extract-dir /var/cache/my-app
```

```bash
RAPIRA_EXTRACT_DIR=/var/cache/my-app ./my-app
```

`--extract-dir` nadpisuje `RAPIRA_EXTRACT_DIR`, a Rapira ignoruje pusty `RAPIRA_EXTRACT_DIR`.

Rapira rozpakowuje atomowo do `<DIR>/<first-16-hex-of-manifest-sha256>/`. Ponownie używa tego katalogu, jeśli plik konfiguracyjny paczki (`rapira.toml` lub ścieżka `--config`) już w nim jest. Nowe wersje paczki rozpakowują się do nowego katalogu ze skrótem.

`--extract-dir` działa w PHP 8.4, PHP 8.5 i PHP 8.6 oraz dotyczy wyłącznie uruchamiania spakowanego pliku wykonywalnego bez podpolecenia. Przekazanie `--extract-dir` przed `serve`, `pack` lub `php` albo dla niespakowanego pliku binarnego kończy się kodem `1`. W `rapira php` opcja `--extract-dir` po `php` nie jest opcją Rapiry; Rapira traktuje ją jako `<SCRIPT>` lub argument skryptu.

## Uruchamianie spakowanego pliku binarnego w kontenerze

Spakuj aplikację w etapie budującym. Następnie skopiuj tylko spakowany plik binarny do [obrazu Distroless](/pl/docs/intro/installation#distroless) bez katalogu `/app`:

```dockerfile
FROM ghcr.io/rapira-rs/rapira:php8.6 AS builder
WORKDIR /src
COPY . /src
# Zainstaluj tutaj zależności Composera i rozgrzej pamięci podręczne frameworka.
RUN rapira pack /src -o /usr/local/bin/my-app

FROM ghcr.io/rapira-rs/rapira:php8.6-distroless
COPY --from=builder /usr/local/bin/my-app /usr/local/bin/my-app
ENTRYPOINT ["/usr/local/bin/my-app"]
CMD []
```

Uruchom kontener z `--init`, głównym systemem plików tylko do odczytu i zapisywalnym punktem montowania `/tmp`:

```bash
docker run --init --read-only --tmpfs /tmp:rw,mode=1777 -p 8000:8000 my-app
```

W przypadku [Laravela](/pl/docs/frameworks/laravel) i [Symfony](/pl/docs/frameworks/symfony) rozgrzej pamięci podręczne konfiguracji, tras i szablonów przed `rapira pack`. Wysyłaj logi na `stderr` oraz umieszczaj pamięci podręczne czasu działania, sesje i kolejki w `/tmp` lub zewnętrznych magazynach.
