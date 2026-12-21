---
title: Instalacja
description: Instalacja Rapiry na Linuksie, macOS, Windowsie i w Dockerze. Weryfikacja sum kontrolnych i konfiguracja php.ini.
---

Każdy pakiet lub archiwum Rapiry zawiera plik wykonywalny `rapira` oraz osadzone środowisko uruchomieniowe PHP bezpieczne wątkowo (ZTS). Obsługa HTTP i gRPC nie wymaga osobnego pliku binarnego `php` na hoście. Pakiety, archiwa oraz obrazy Distroless nie zawierają `php-fpm`, a skrypty PHP uruchamia się przez `rapira php` w wersji Rapira v0.12.0 i nowszych. Zobacz [Uruchamianie poleceń PHP CLI](/pl/docs/cli/#php-cli).

<section class="faq-section">
<details class="faq-item">
<summary>Czym jest <code>libphp</code> i dlaczego Rapira dołącza PHP?</summary>
<div class="faq-answer">

PHP buduje kilka interfejsów Server Application Programming Interface (SAPI). `cli` tworzy `php`, `fpm` tworzy `php-fpm`, a `embed` tworzy bibliotekę współdzieloną (`libphp.so`, `libphp.dylib` lub `php8ts.dll`). Rapira używa SAPI `embed`, aby serwer sterował cyklem życia żądań bezpośrednio, bez FastCGI i gniazd.

Większość systemów operacyjnych nie dostarcza kompilacji PHP `embed` bezpiecznej wątkowo (ZTS). PHP z Homebrew pomija SAPI `embed`, a pakiety dystrybucyjne takie jak `libphpX.Y-embed`, `php-embedded` i `php-embed` są zwykle niewspółbieżne wątkowo (NTS). Każde wydanie Rapiry buduje PHP ZTS z oficjalnego archiwum źródeł PHP i dołącza je do pliku binarnego.

</div>
</details>
</section>

## Wybór wersji PHP {#choosing-a-php-version}

Nazwa każdego pliku wydania zawiera `php8.4`, `php8.5` lub `php8.6`. Wybierz `php8.6`, chyba że Twoja aplikacja wymaga PHP 8.4 lub PHP 8.5 (na przykład dla `igbinary`).

Uruchamianie wielu workerów z włączonym OPcache wymaga [poprawki blokowania wątków w PHP](https://github.com/php/php-src/commit/36c6d1f500f7ec477f6eae0b0f5c46b041d82347) z PHP 8.4.29, 8.5.14 lub 8.6.1 i nowszych. W starszych wydaniach poprawkowych (takich jak PHP 8.6.0) kompilacje dla Linuksa i macOS kończą się kodem `1`, gdy OPcache działa z więcej niż jednym workerem. Ponieważ PHP 8.5 i PHP 8.6 włączają OPcache domyślnie, zastosuj jedną z poniższych opcji w starszych wydaniach:

- Zaktualizuj do PHP 8.4.29, 8.5.14, 8.6.1 lub nowszego.
- Ustaw łączną liczbę workerów we wszystkich pulach na `1`.
- Ustaw `opcache.enable = 0` w `php.ini`.

Rapira nie używa ani nie modyfikuje zainstalowanego systemowego PHP, `php-fpm` ani PHP z Homebrew. Uruchamiaj `bin/console` i `artisan` za pomocą `rapira php`, a dla Composera użyj pliku binarnego `php` na hoście lub standardowego obrazu Docker. Zobacz [Uruchamianie poleceń PHP CLI](/pl/docs/cli/#php-cli).

<section class="faq-section">
<details class="faq-item">
<summary>Dlaczego każda wersja pomocnicza PHP ma własną kompilację Rapiry?</summary>
<div class="faq-answer">

Interfejs binarny PHP (ABI) zmienia się między wersjami pomocniczymi. Każdy plik binarny `rapira` linkuje się z jedną wersją pomocniczą PHP i nie może podmieniać środowiska uruchomieniowego między wersjami.

</div>
</details>
<details class="faq-item">
<summary>Jak przełączyć wersję pomocniczą PHP?</summary>
<div class="faq-answer">

W przypadku pakietów `.deb` lub `.rpm` zainstaluj pakiet dla docelowej wersji PHP. Menedżer pakietów automatycznie zastąpi poprzedni pakiet Rapiry. Wszystkie wersje współdzielą te same ścieżki i deklarują `provides`, `conflicts` oraz `replaces` (lub `obsoletes` w RPM). W Homebrew formuły `rapira` i `rapira-php85` kolidują w pliku binarnym `rapira`. Odłącz aktywną formułę przed zainstalowaniem lub podłączeniem drugiej formuły. Instalacje z archiwów znajdują się w osobnych katalogach i mogą współistnieć na jednym hoście.

</div>
</details>
</section>

## Artefakty wydań

Użyj [strony pobierania](/pl/download/), aby wybrać system operacyjny, architekturę, wersję PHP i format pakietu oraz skopiować sumę kontrolną SHA-256.

- **Linux:** `.deb`, `.rpm`, [Homebrew](#homebrew) (`x86_64` i `arm64`, PHP 8.5 i PHP 8.6), dynamiczne `.tar.gz` oraz [statyczne binarki dla Linuksa](#static-linux) (`-static.tar.gz`, tylko dla PHP 8.5 i PHP 8.6).
- **macOS:** [Homebrew](#homebrew) (PHP 8.5 i PHP 8.6) oraz archiwa `.tar.gz` dla Apple Silicon (`aarch64`) i macOS 26 lub nowszego.
- **Windows:** instalator PowerShell oraz archiwa `.zip` dla `x86_64` (Windows 10, Windows 11, Windows Server) i `arm64` (Windows 11).

Pakiety, archiwa, statyczne binarki oraz obrazy Docker glibc (`trixie` i `distroless`) dla Linuksa `x86_64` i `arm64` używają optymalizacji sterowanej profilem (PGO) w wersji Rapira v0.12.0 i nowszych. CI zbiera każdy natywny profil na rzeczywistych obciążeniach HTTP, gRPC i bazodanowych. Kompilacje dla Alpine (`musl`), macOS i Windowsa nie używają PGO.

Przed instalacją zweryfikuj każdy pobrany plik względem jego pliku `SHA256SUMS.txt`. Zobacz [Weryfikacja sum kontrolnych](#verifying-checksums).

## Debian i Ubuntu

Pobierz pakiet `.deb` i zainstaluj go poleceniem `apt`:

```bash
curl -LO https://github.com/rapira-rs/rapira/releases/download/v0.12.0/rapira-php8.6_0.12.0-1_amd64.deb
sudo apt install ./rapira-php8.6_0.12.0-1_amd64.deb
rapira --version
```

Pakiet instaluje `/usr/bin/rapira`, `/usr/lib/rapira/libphp.so` (oraz wymagane biblioteki i `opcache.so` dla PHP 8.4), a także dokumentację w `/usr/share/doc/rapira/`. Nie instaluje jednostki systemd, `rapira.toml` ani `php.ini`. Konfigurację systemd opisuje strona [Wdrożenie produkcyjne](/pl/docs/deployment).

Pakiety PHP 8.4 i PHP 8.5 wymagają glibc 2.34 oraz OpenSSL 3.0 lub nowszego (Debian 12, Ubuntu 22.04, Ubuntu 24.04). Pakiety PHP 8.6 wymagają glibc 2.34 oraz OpenSSL 3.3 lub nowszego (Debian 13, Ubuntu 26.04). Na Debianie 12 lub Ubuntu 24.04 zainstaluj pakiety PHP 8.4 lub PHP 8.5 albo użyj [statycznej binarki dla Linuksa](#static-linux).

## RHEL, Rocky i Fedora

Pobierz pakiet `.rpm` i zainstaluj go poleceniem `dnf`:

```bash
curl -LO https://github.com/rapira-rs/rapira/releases/download/v0.12.0/rapira-php8.6-0.12.0-1.x86_64.rpm
sudo dnf install ./rapira-php8.6-0.12.0-1.x86_64.rpm
rapira --version
```

Pakiety RPM dla PHP 8.4 i PHP 8.5 wymagają glibc 2.34 oraz OpenSSL 3.0 lub nowszego (RHEL 9, Rocky 9, AlmaLinux 9, Fedora). Pakiety RPM dla PHP 8.6 wymagają OpenSSL 3.3 oraz RHEL 9.7 lub nowszego.

## Homebrew {#homebrew}

Zainstaluj Rapirę z [rapira-rs/homebrew-tap](https://github.com/rapira-rs/homebrew-tap) na macOS Apple Silicon (macOS 26 lub nowszym) oraz Linuksie (`x86_64` i `arm64`):

{{< code-group >}}
{{< code-tab label="PHP 8.6" >}}
```bash
brew install rapira-rs/tap/rapira
rapira --version
```
{{< /code-tab >}}
{{< code-tab label="PHP 8.5" >}}
```bash
brew install rapira-rs/tap/rapira-php85
rapira --version
```
{{< /code-tab >}}
{{< /code-group >}}

Formuła `rapira` instaluje osadzony ZTS PHP 8.6, a `rapira-php85` instaluje osadzony ZTS PHP 8.5. Obie formuły korzystają z oficjalnych archiwów wydań: pakietów dynamicznych na macOS oraz [statycznych binarek dla Linuksa](#static-linux) na Linuksie. Żadna z formuł nie zależy od formuły `php` z Homebrew. Dla PHP 8.4 użyj pakietu `.deb`, pakietu `.rpm` lub archiwum.

Każda formuła instaluje swoje pliki w katalogu `libexec` Homebrew i tworzy dowiązanie w `bin` tylko dla `rapira`. Odłącz aktywną formułę przed zainstalowaniem lub podłączeniem drugiej wersji PHP:

```bash
brew unlink rapira
brew install rapira-rs/tap/rapira-php85
# Lub podłącz ją, jeśli rapira-php85 jest już zainstalowana:
brew link rapira-php85
```

## Archiwa dla Linuksa, macOS i Windowsa

Każde archiwum rozpakowuje się do samowystarczalnego katalogu:

- **Linux i macOS (`.tar.gz`):** `bin/rapira`, `lib/rapira/` (`libphp.so` lub `libphp.dylib`, biblioteki uruchomieniowe oraz `opcache.so` dla PHP 8.4), `share/php/PHP_VERSION.txt`, `share/rapira/pgo.json` (w archiwach dla Linuksa zoptymalizowanych przy użyciu PGO), `README.md` i `LICENSE`.
- **Windows (`.zip`):** `rapira.exe`, `php8ts.dll`, biblioteki DLL środowiska uruchomieniowego, `ext\`, `php.ini`, `PHP_VERSION.txt`, `README.md` i `LICENSE`.

Zainstaluj Rapirę dla swojej platformy:

{{< code-group >}}
{{< code-tab label="Linux" >}}
```bash
curl -LO https://github.com/rapira-rs/rapira/releases/download/v0.12.0/rapira-v0.12.0-php8.6-linux-x86_64.tar.gz
tar xzf rapira-v0.12.0-php8.6-linux-x86_64.tar.gz
sudo mv rapira-v0.12.0-php8.6-linux-x86_64 /opt/rapira
sudo ln -s /opt/rapira/bin/rapira /usr/local/bin/rapira
rapira --version
```
{{< /code-tab >}}
{{< code-tab label="macOS" >}}
```bash
curl -LO https://github.com/rapira-rs/rapira/releases/download/v0.12.0/rapira-v0.12.0-php8.6-macos-aarch64.tar.gz
tar xzf rapira-v0.12.0-php8.6-macos-aarch64.tar.gz
sudo mv rapira-v0.12.0-php8.6-macos-aarch64 /opt/rapira
sudo ln -s /opt/rapira/bin/rapira /usr/local/bin/rapira
rapira --version
```
{{< /code-tab >}}
{{< code-tab label="Windows" >}}
```powershell
irm https://rapira.rs/install.ps1 | iex
rapira --version
```
{{< /code-tab >}}
{{< /code-group >}}

### Statyczne binarki dla Linuksa {#static-linux}

Otagowane wydania zawierają statyczne archiwa dla Linuksa z PHP 8.5 i PHP 8.6 dla architektur `x86_64` i `aarch64` (`-static.tar.gz`). Każde archiwum linkuje `libphp.a` oraz biblioteki jej rozszerzeń w jeden plik wykonywalny `rapira` bez katalogu `lib/rapira/`. Statyczne archiwa w wersji Rapira v0.12.0 i nowszych używają natywnych profili PGO dla Linuksa oraz zapisują informacje o pochodzeniu w pliku `share/rapira/pgo.json`. Buildy nocne nie zawierają archiwów statycznych.

Zainstaluj statyczną binarkę w `PATH`:

```bash
curl -LO https://github.com/rapira-rs/rapira/releases/download/v0.12.0/rapira-v0.12.0-php8.6-linux-x86_64-static.tar.gz
tar xzf rapira-v0.12.0-php8.6-linux-x86_64-static.tar.gz
sudo install -m 0755 rapira-v0.12.0-php8.6-linux-x86_64-static/bin/rapira /usr/local/bin/rapira
rapira --version
```

Statyczna binarka wymaga glibc 2.34 lub nowszego i nie wymaga dopasowania wersji OpenSSL na hoście. Eksportuje symbole PHP, dzięki czemu zewnętrzne rozszerzenia ładowane przez `dlopen()` nadal działają. Zobacz [Samodzielne binarki statyczne i dynamiczne](/pl/docs/php-extensions/#standalone). Jeśli nie ustawisz `SSL_CERT_FILE` ani `SSL_CERT_DIR`, Rapira przy starcie sprawdza standardowe systemowe ścieżki pakietu CA. Połącz statyczną binarkę z [`rapira pack`](/pl/docs/packing), aby zbudować jeden samowystarczalny plik wykonywalny dla swojej aplikacji PHP.

### Instalacja bez uprawnień roota lub administratora

Zachowaj cały rozpakowany katalog w profilu użytkownika i dodaj plik binarny do ścieżki `PATH` użytkownika:

{{< code-group >}}
{{< code-tab label="Linux" >}}
```bash
mkdir -p "$HOME/.local/opt" "$HOME/.local/bin"
mv rapira-v0.12.0-php8.6-linux-x86_64 "$HOME/.local/opt/rapira"
ln -s "$HOME/.local/opt/rapira/bin/rapira" "$HOME/.local/bin/rapira"
"$HOME/.local/bin/rapira" --version
```
{{< /code-tab >}}
{{< code-tab label="macOS" >}}
```bash
mkdir -p "$HOME/.local/opt" "$HOME/.local/bin"
mv rapira-v0.12.0-php8.6-macos-aarch64 "$HOME/.local/opt/rapira"
ln -s "$HOME/.local/opt/rapira/bin/rapira" "$HOME/.local/bin/rapira"
"$HOME/.local/bin/rapira" --version
```
{{< /code-tab >}}
{{< code-tab label="Windows" >}}
```powershell
# Instaluje w %LOCALAPPDATA%\Programs\Rapira i aktualizuje zmienną PATH użytkownika bez uprawnień administratora.
irm https://rapira.rs/install.ps1 | iex
rapira --version
```
{{< /code-tab >}}
{{< /code-group >}}

Dodaj `$HOME/.local/bin` do `PATH` na Linuksie lub macOS, jeśli Twoja powłoka go nie zawiera.

> [!WARNING]
> Dynamiczne kompilacje odnajdują dołączone biblioteki PHP względem pliku wykonywalnego. Zachowaj rozpakowany katalog w całości. Na Linuksie i macOS utwórz dowiązanie symboliczne do `bin/rapira` zamiast kopiować `bin/rapira` do `/usr/local/bin/`.

<section class="faq-section">
<details class="faq-item">
<summary>Dlaczego dowiązanie symboliczne działa, gdy kopiowanie <code>bin/rapira</code> zawodzi?</summary>
<div class="faq-answer">

Dynamiczne pliki binarne zawierają wbudowany względny rpath (`$ORIGIN/../lib/rapira` na Linuksie, `@loader_path/../lib/rapira` na macOS). Loader rozwiązuje dowiązanie symboliczne przed rozwiązaniem rpath, więc plik binarny odnajduje sąsiedni katalog `lib/rapira`. Skopiowany plik binarny w `/usr/local/bin` nie ma obok siebie katalogu `lib/rapira` i nie ładuje `libphp`.

</div>
</details>
<details class="faq-item">
<summary>Jakich bibliotek hosta wymagają dynamiczne archiwa?</summary>
<div class="faq-answer">

- **Linux:** `lib/rapira/` zawiera `libphp.so`, ICU, libxml2, SQLite i libpq. Host musi dostarczać OpenSSL 3.0 (OpenSSL 3.3+ dla PHP 8.6), libcurl, zlib i libstdc++. Pakiety `.deb` i `.rpm` deklarują te zależności automatycznie.
- **macOS:** `lib/rapira/` zawiera `libphp.dylib` i wszystkie biblioteki niesystemowe.
- **Windows:** zainstaluj [Microsoft Visual C++ Redistributable](https://learn.microsoft.com/en-us/cpp/windows/latest-supported-vc-redist) pasujący do Twojej architektury (`x64` lub `ARM64`).

</div>
</details>
</section>

## Szczegóły dla systemu Windows {#windows}

Instalator PowerShell działa w Windows PowerShell 5.1 oraz PowerShell 7:

```powershell
irm https://rapira.rs/install.ps1 | iex
```

Instalator wykrywa architekturę (`x86_64` lub `arm64`), pobiera najnowsze stabilne wydanie i weryfikuje sumę kontrolną SHA-256. Rozpakowuje pakiet do `%LOCALAPPDATA%\Programs\Rapira`, konfiguruje `extension_dir` w `php.ini` i dodaje ten folder do `PATH` użytkownika. Instalator przerywa działanie, jeśli katalog docelowy już istnieje.

Po instalacji uruchamiaj Rapirę z dowolnego katalogu:

```powershell
rapira serve C:\app\rapira.toml
```

Aby wybrać konkretną wersję PHP (`8.4`, `8.5` lub `8.6`) albo inny katalog instalacji, pobierz `install.ps1` i przekaż `-PhpVersion` lub `-InstallDirectory`. Jeśli rozpakowujesz archiwum `.zip` dla Windowsa ręcznie ze [strony pobierania](/pl/download/), trzymaj `rapira.exe`, `php8ts.dll`, biblioteki DLL środowiska uruchomieniowego, `ext\` oraz `php.ini` w jednym folderze. Uruchom `.\rapira.exe` z tego folderu albo ustaw `extension_dir` w `php.ini` na bezwzględną ścieżkę do `ext`.

## Weryfikacja sum kontrolnych {#verifying-checksums}

Przed instalacją zweryfikuj pobrany plik względem pliku sum kontrolnych wydania:

{{< code-group >}}
{{< code-tab label="Linux" >}}
```bash
curl -LO https://github.com/rapira-rs/rapira/releases/download/v0.12.0/rapira-v0.12.0-SHA256SUMS.txt
sha256sum -c --ignore-missing rapira-v0.12.0-SHA256SUMS.txt
```
{{< /code-tab >}}
{{< code-tab label="macOS" >}}
```bash
curl -LO https://github.com/rapira-rs/rapira/releases/download/v0.12.0/rapira-v0.12.0-SHA256SUMS.txt
grep rapira-v0.12.0-php8.6-macos-aarch64.tar.gz rapira-v0.12.0-SHA256SUMS.txt | shasum -a 256 -c
```
{{< /code-tab >}}
{{< code-tab label="Windows" >}}
```powershell
$file = "rapira-v0.12.0-php8.6-windows-x86_64.zip"
$expected = "<sha256-from-download-page>"
if ((Get-FileHash $file -Algorithm SHA256).Hash -ne $expected) { throw "Checksum mismatch" }
```
{{< /code-tab >}}
{{< /code-group >}}

## Docker {#docker}

Repozytorium `ghcr.io/rapira-rs/rapira` publikuje wieloarchitekturowe obrazy (`linux/amd64` i `linux/arm64`) dla PHP 8.4, 8.5 i 8.6. Dostępne warianty to Debian Trixie (`trixie`, domyślny), Alpine (`alpine`, `musl`) oraz Distroless Debian 13 (`distroless`, `nonroot`). Standardowe obrazy `trixie` i `alpine` bazują na [oficjalnych obrazach PHP](https://hub.docker.com/_/php): `php:8.4-zts-trixie`, `php:8.5-zts-trixie` i `php:8.6-cli-trixie` dla Debiana oraz `php:8.4-zts-alpine`, `php:8.5-zts-alpine` i `php:8.6-cli-alpine` dla Alpine. Oficjalne obrazy PHP 8.6 CLI zawierają ZTS oraz bibliotekę embed. Dodaj swoją aplikację bezpośrednio do obrazu:

> [!NOTE]
> **Aktualizujesz z v0.9?** Obraz jest teraz kompletnym obrazem Debiana Trixie z ZTS PHP zamiast warstwy `scratch` dla `COPY --from`. Zobacz [Zmiany niezgodne wstecz i aktualizacja](/pl/docs/releases/#v0-10-0-breaking-changes).

```dockerfile
FROM ghcr.io/rapira-rs/rapira:php8.6
COPY . /app
```

Kontener uruchamia `rapira serve /app/rapira.toml`. Uruchamiaj kontenery z `docker run --init`, aby proces init zbierał zakończone procesy potomne. Umieść `rapira.toml` w `/app`:

```toml
[http]
listen = ":8000"

[http.pool]
entrypoint = "/app/public/index.php"
mode = "classic"
```

Każdy obraz zawiera `/usr/local/bin/rapira`, `/usr/local/lib/libphp.so`, dołączone rozszerzenia oraz `/usr/local/etc/php/conf.d`. Stała `PHP_VERSION` przechowuje dokładną wersję poprawkową PHP, a standardowe obrazy `trixie` i `alpine` ustawiają także zmienną środowiskową `PHP_VERSION`. W PHP 8.4 OPcache jest dostarczany jako `opcache.so` z włączającym plikiem INI. PHP 8.5 i 8.6 wbudowują OPcache w `libphp.so`.

Wszystkie obrazy (`trixie`, `alpine` i Distroless) obsługują `rapira php` dla skryptów, `bin/console` i `artisan`. Standardowe obrazy `trixie` i `alpine` zachowują `/usr/local/bin/php` dla Composera, ale nie zawierają samego Composera. Zobacz [Uruchamianie poleceń PHP CLI](/pl/docs/cli/#php-cli).

Wszystkie obrazy zawierają `bcmath`, `intl`, `mbstring`, `pdo_pgsql`, `pgsql` i `sodium`. Obrazy PHP 8.6 budują `mbstring` z `--disable-mbregex` (bez Onigurumy). Obrazy PHP 8.4 i PHP 8.5 zawierają również `igbinary`. Rapira nie dołącza rozszerzenia `redis`.

Standardowe obrazy `trixie` i `alpine` zachowują oficjalne skrypty pomocnicze PHP: `docker-php-ext-install`, `docker-php-ext-enable`, `docker-php-ext-configure`, `docker-php-source` i `docker-php-entrypoint`. Instaluj wyłącznie rozszerzenia zgodne z ZTS:

```dockerfile
FROM ghcr.io/rapira-rs/rapira:php8.6
RUN docker-php-ext-install pdo_mysql
COPY . /app
```

Obrazy PHP 8.6 nie zawierają `pecl` ani `pear`, zgodnie z oficjalnymi obrazami PHP 8.6. Użyj [PIE](https://github.com/php/pie) w PHP 8.6 albo `pecl` w PHP 8.4 i 8.5 dla zewnętrznych rozszerzeń (na przykład `mongodb` i `amqp`). Zobacz [Standardowy obraz Docker](/pl/docs/php-extensions/#standard-docker).

Obrazy Docker glibc dla `amd64` i `arm64` (`trixie` i `distroless`) używają natywnych profili PGO dla Linuksa w wersji Rapira v0.12.0 i nowszych oraz w buildach nocnych. Obrazy Alpine (`musl`) nie używają PGO. Nocne obrazy glibc wracają do kompilacji bez PGO, jeśli nowy zestaw narzędzi Rusta zostanie wydany, zanim powstanie pasujący profil. Docker montuje profil wyłącznie podczas kompilacji, więc pliki profilu nie trafiają do warstw obrazu.

Wszystkie opublikowane tagi są wieloarchitekturowymi indeksami obrazów OCI (`linux/amd64` i `linux/arm64`). Domyślnym wariantem jest `trixie`, a domyślną wersją PHP dla tagów skrótowych jest `8.6`:

| Tag | Cel |
| --- | --- |
| `X.Y.Z-php<minor>-trixie`, `X.Y.Z-php<minor>-alpine`, `X.Y.Z-php<minor>-distroless` | Jedno wydanie dla konkretnej wersji pomocniczej PHP (`8.4`, `8.5`, `8.6`) i wariantu. Dla najnowszego wydania aktualizacja obrazu bazowego z upstreamu przenosi te tagi na przebudowany obraz. |
| `X.Y-php<minor>-trixie`, `X.Y-php<minor>-alpine`, `X.Y-php<minor>-distroless` | Najnowsze stabilne wydanie dla tej wersji `X.Y`, wersji pomocniczej PHP i wariantu. |
| `php<minor>-trixie`, `php<minor>-alpine`, `php<minor>-distroless` | Najnowsze stabilne wydanie dla tej wersji pomocniczej PHP i wariantu. |
| `X.Y.Z-php<minor>`, `X.Y-php<minor>`, `php<minor>` | Aliasy domyślnego wariantu (`trixie`) dla każdej wersji pomocniczej PHP. |
| `X.Y.Z`, `X.Y`, `latest` | Tagi skrótowe dla domyślnej wersji PHP (`8.6`) i domyślnego wariantu (`trixie`) w wersji v0.12.0 i nowszych. |
| `X.Y.Z-trixie`, `X.Y.Z-alpine`, `X.Y.Z-distroless`, `X.Y-trixie`, `X.Y-alpine`, `X.Y-distroless`, `trixie`, `alpine`, `distroless` | Tagi skrótowe wariantów dla domyślnej wersji PHP (`8.6`) w wersji v0.12.0 i nowszych. |
| `nightly-php<minor>-trixie`, `nightly-php<minor>-alpine`, `nightly-php<minor>-distroless`, `nightly-php<minor>` | Najnowszy build nocny dla każdej wersji pomocniczej PHP i wariantu (`nightly-php<minor>` jest aliasem dla `trixie`). |
| `nightly`, `nightly-trixie`, `nightly-alpine`, `nightly-distroless` | Najnowszy build nocny dla domyślnej wersji pomocniczej PHP (`8.6`); `nightly` jest aliasem dla `trixie`. |

W wersji Rapira v0.12.0 i nowszych CI wysyła obrazy dla poszczególnych architektur według skrótu (digest) i nie publikuje tagów `-amd64` ani `-arm64`. Na produkcji przypinaj jawny tag z wersją pomocniczą PHP (na przykład `0.12-php8.6-alpine` lub `php8.6-distroless`). Zapobiega to zmianie Twojego ABI PHP przy przyszłej aktualizacji domyślnej wersji PHP.

### Obrazy bazowe i automatyczne aktualizacje {#base-images}

Obrazy Debiana Trixie używają [oficjalnych obrazów PHP](https://hub.docker.com/_/php) (`php:8.4-zts-trixie`, `php:8.5-zts-trixie` i `php:8.6-cli-trixie`). Obrazy Alpine używają `php:8.4-zts-alpine`, `php:8.5-zts-alpine` i `php:8.6-cli-alpine`. Obrazy Distroless używają `gcr.io/distroless/cc-debian13:nonroot`. Workflow GitHub Actions monitoruje skróty tych obrazów upstream. Gdy obraz bazowy zostanie zaktualizowany, CI przebudowuje najnowsze wydanie Rapiry na tym skrócie i przenosi jego tagi. Obrazy otrzymują poprawki PHP i poprawki bazowego systemu operacyjnego bez nowego wydania Rapiry.

### Obrazy Alpine {#alpine}

Tagi `-alpine` używają systemu Alpine Linux (`musl`) wraz z oficjalnymi obrazami PHP Alpine. Każdy obraz zawiera `/usr/local/bin/rapira`, `/usr/local/bin/php`, te same dołączone rozszerzenia PHP, skrypty pomocnicze `docker-php-ext-*` oraz `apk` zamiast `apt-get`. Obrazy Alpine są mniejsze od obrazów Debiana Trixie i nie używają PGO.

```dockerfile
FROM ghcr.io/rapira-rs/rapira:php8.6-alpine
COPY . /app
```

### Obrazy Distroless {#distroless}

Tagi `-distroless` używają `gcr.io/distroless/cc-debian13:nonroot` jako etapu końcowego. Każdy obraz zawiera `/usr/local/bin/rapira`, `/usr/local/lib/libphp.so`, te same dołączone rozszerzenia PHP co obraz standardowy, `/usr/local/etc/php/conf.d`, certyfikaty CA (`/etc/ssl/certs/ca-certificates.crt`) oraz dane stref czasowych. Kontener działa jako UID `65532` (`nonroot`) z `WORKDIR /app` i uruchamia `rapira serve /app/rapira.toml`.

Obrazy Distroless nie zawierają `/bin/sh`, `apt`, `php` CLI ani `docker-php-ext-install`. Zbuduj zależności, pakiety Composera i pamięć podręczną frameworka w etapie budującym opartym na Debianie `trixie` (na przykład `php8.6` lub `php8.6-trixie`, nie `-alpine`). Następnie skopiuj aplikację do obrazu Distroless:

```dockerfile
FROM ghcr.io/rapira-rs/rapira:php8.6 AS builder
WORKDIR /app
COPY . /app
# Uruchom tutaj Composera i rozgrzewanie pamięci podręcznej frameworka.

FROM ghcr.io/rapira-rs/rapira:php8.6-distroless
COPY --from=builder /app /app
```

Aby dodać rozszerzenia PHP (na przykład `mongodb` lub `amqp`) do kontenera Distroless, skompiluj je w etapie budującym opartym na Debianie `trixie`. Skopiuj pliki `.so`, `.ini` oraz wszystkie dodatkowe biblioteki współdzielone czasu wykonania do obrazu Distroless. Zobacz [Obraz Docker Distroless](/pl/docs/php-extensions/#distroless-docker) i [Uruchamianie poleceń PHP CLI](/pl/docs/cli/#php-cli).

Uruchom kontener z głównym systemem plików tylko do odczytu i zapisywalnym punktem montowania `/tmp`:

```bash
docker run --init --read-only --tmpfs /tmp:rw,mode=1777 -p 8000:8000 my-app
```

Zamontuj zapisywalne ścieżki dla plików tworzonych w czasie działania, takich jak logi, sesje czy pamięć podręczna, albo kieruj je na `stderr` i do zewnętrznego magazynu. Jeśli uruchamiasz bez `--read-only`, nadaj UID `65532` własność zapisywalnych katalogów przez `COPY --from=builder --chown=65532:65532`.

Tryb Dispatcher domyślnie zapisuje tymczasowo przesyłane pliki multipart w `/tmp`, więc `/tmp` musi pozostać zapisywalny, chyba że `http.uploads.dir` wskazuje inną lokalizację. Ponieważ Distroless nie ma `/bin/sh`, funkcje PHP `exec()`, `shell_exec()`, `system()`, `passthru()`, `popen()` oraz tekstowa postać `proc_open()` kończą się błędem `ENOENT`. Użyj tablicowej postaci `proc_open()`, aby uruchomić plik wykonywalny bezpośrednio.

W PHP 8.5 i PHP 8.6 możesz uruchomić `rapira pack` w etapie budującym. Następnie skopiuj tylko spakowany plik binarny do obrazu Distroless bez katalogu `/app`. Zobacz [Pakowanie aplikacji](/pl/docs/packing).

### Weryfikacja pochodzenia obrazu {#verify-image-provenance}

W wersji Rapira v0.12.0 i nowszych CI dołącza podpisane poświadczenie pochodzenia kompilacji SLSA v1.0 do każdego indeksu OCI w GHCR. Buildy nocne również zawierają to poświadczenie. Zweryfikuj obraz przed wdrożeniem za pomocą [GitHub CLI](https://cli.github.com/):

```bash
gh attestation verify oci://ghcr.io/rapira-rs/rapira:latest -R rapira-rs/rapira
```

Zastąp `latest` tagiem wydania Rapiry v0.12.0 lub nowszego (na przykład `0.12.0`, `php8.6-distroless` lub `php8.6-alpine`) albo tagiem `nightly` (`nightly-alpine`).

<section class="faq-section">
<details class="faq-item">
<summary>Na co wskazuje tag nocny?</summary>
<div class="faq-answer">

Każdy udany przebieg CI na `main` publikuje niezmienne tagi `X.Y.Z-nightly.<short-sha>-php<minor>-trixie`, `X.Y.Z-nightly.<short-sha>-php<minor>-alpine`, `X.Y.Z-nightly.<short-sha>-php<minor>-distroless` oraz `X.Y.Z-nightly.<short-sha>-php<minor>`, gdzie `<short-sha>` to siedmioznakowy SHA commita. Ruchome aliasy (na przykład `nightly`, `nightly-alpine`, `nightly-distroless` i `nightly-php8.6`) wskazują na ten build. Rejestr przechowuje dziesięć najnowszych buildów nocnych.

</div>
</details>
</section>

## Dołączone środowisko uruchomieniowe PHP {#the-bundled-php-runtime}

Pakiety i archiwa wydań budują PHP z `--disable-all` i następującym zestawem rozszerzeń:

- **Podstawa środowiska uruchomieniowego:** `session`, `filter`, `mbstring` (bez `mbregex` na Linuksie i macOS), `iconv`, `ctype`, `tokenizer`, `fileinfo`, `phar` oraz `posix` (Linux i macOS).
- **OPcache i PCRE:** JIT włączony na Linuksie i macOS. W PHP 8.4 OPcache jest dostarczany jako osobny plik `opcache.so` (lub `php_opcache.dll` na Windowsie). Zobacz [php.ini](#php-ini).
- **Sieć i kompresja:** `openssl`, `curl`, `zlib`, `sockets`, `ftp`.
- **XML:** `libxml`, `dom`, `xml`, `simplexml`, `xmlreader`, `xmlwriter`.
- **Bazy danych:** `PDO`, `pdo_sqlite`, `pdo_pgsql`, `sqlite3`, `pgsql`.
- **Matematyka i internacjonalizacja:** `bcmath`, `intl`.
- **Serializacja:** `igbinary` w PHP 8.4 i PHP 8.5. Rapira nie dołącza `redis`.
- **Kryptografia:** `sodium`.
- **Pamięć współdzielona i IPC (Linux i macOS):** `shmop`, `sysvmsg`, `sysvsem`, `sysvshm`.
- **Daty, metadane i tłumaczenia:** `calendar`, `exif`, `gettext`.
- **Interfejs funkcji zewnętrznych:** `ffi`.
- **Podstawowe komponenty PHP:** `Core`, `standard`, `SPL`, `date`, `json`, `hash`, `random`, `Reflection`.

Wydania dla Linuksa i macOS oraz obrazy Docker dla PHP 8.6 budują `mbstring` z opcją `--disable-mbregex`. Nie zawierają one Onigurumy ani funkcji `mb_ereg*()` i `mb_split()`. Zamiast tego używaj funkcji PCRE z modyfikatorem `/u`; modyfikator `/u` wymaga prawidłowego UTF-8, więc najpierw przekonwertuj ciągi w innych kodowaniach na UTF-8.

Aby dodać rozszerzenia spoza tego zestawu, takie jak `pdo_mysql`, `mongodb` lub `amqp`, zainstaluj lub załaduj rozszerzenia ZTS bez ponownego budowania Rapiry. Zobacz [Rozszerzenia PHP](/pl/docs/php-extensions/). Kompiluj ze źródeł tylko wtedy, gdy chcesz mieć dodatkowe rozszerzenia statycznie wlinkowane w `libphp`. Zobacz [Budowanie ze źródeł](/pl/docs/intro/build-from-source).

Dokładną wersję poprawkową PHP sprawdzisz w `PHP_VERSION.txt`, przez `PHP_VERSION` lub `phpinfo()`, albo przez etykietę `php_version` metryki `rapira_build_info`, gdy włączysz `[observability.metrics]`. Polecenie `rapira --version` wypisuje tylko wersję Rapiry.

<section class="faq-section">
<details class="faq-item">
<summary>Dlaczego <code>PHP_SAPI</code> zwraca <code>fastcgi</code> w PHP 8.4?</summary>
<div class="faq-answer">

PHP 8.4 ogranicza start OPcache do stałej listy nazw SAPI, więc Rapira rejestruje się w PHP 8.4 jako `fastcgi`. PHP 8.5 i PHP 8.6 usunęły to ograniczenie, dlatego `PHP_SAPI` i `php_sapi_name()` zwracają `rapira`. `phpinfo()` raportuje *Server API* jako `Rapira` we wszystkich wersjach. Akceptuj obie wartości, jeśli Twój kod sprawdza `PHP_SAPI`.

</div>
</details>
</section>

## php.ini {#php-ini}

Pakiety i archiwa dla Linuksa i macOS nie zawierają `php.ini`; PHP używa wbudowanych wartości domyślnych z wyjątkiem `display_errors=0` i `log_errors=1` (zobacz [Logi](/pl/docs/logging)). Archiwa dla Windowsa zawierają `php.ini` włączający dołączone rozszerzenia DLL. Ustawienie w `php.ini` nadpisuje wartości domyślne Rapiry. Wskaż plik lub katalog zmienną `PHPRC`:

{{< code-group >}}
{{< code-tab label="Linux / macOS" >}}
```bash
PHPRC=/etc/rapira/php.ini rapira serve /etc/rapira/rapira.toml
```
{{< /code-tab >}}
{{< code-tab label="Windows" >}}
```powershell
$env:PHPRC = "C:\app\php.ini"
rapira serve C:\app\rapira.toml
```
{{< /code-tab >}}
{{< /code-group >}}

Ustaw `PHP_INI_SCAN_DIR`, aby wczytywać dodatkowe pliki `.ini` z katalogu. Zobacz [Samodzielne binarki statyczne i dynamiczne](/pl/docs/php-extensions/#standalone), aby ładować zewnętrzne rozszerzenia ZTS `.so` przez `php.ini`.

Na Linuksie i macOS z PHP 8.4 OPcache jest osobnym plikiem `opcache.so`, którego PHP nie ładuje automatycznie. Dodaj jego ścieżkę bezwzględną do `php.ini`:

```ini
; pakiet deb lub RPM
zend_extension=/usr/lib/rapira/opcache.so
; archiwum w /opt/rapira
;zend_extension=/opt/rapira/lib/rapira/opcache.so
```

PHP 8.5 i PHP 8.6 zawierają OPcache w `libphp`, więc pomiń ten wiersz.

Spakowany plik wykonywalny ignoruje pliki `php.ini` hosta i `PHP_INI_SCAN_DIR`, chyba że ustawisz niepustą wartość `PHPRC`. Przekaż `--php-ini` do `rapira pack`, aby osadzić `php.ini` aplikacji. Zobacz [Pakowanie aplikacji](/pl/docs/packing#php-ini-opcache).

<section class="faq-section">
<details class="faq-item">
<summary>Gdzie PHP domyślnie szuka <code>php.ini</code>?</summary>
<div class="faq-answer">

PHP sprawdza najpierw `PHPRC`, a następnie wkompilowaną ścieżkę domyślną. W [statycznych binarkach dla Linuksa](#static-linux) tą domyślną ścieżką jest `/etc/rapira/php` oraz `/etc/rapira/php/conf.d`. Na Windowsie PHP sprawdza katalog zawierający `rapira.exe`. W dynamicznych kompilacjach dla Linuksa i macOS ścieżka z czasu budowania zwykle nie istnieje na hoście docelowym. Rapira nie wczytuje `php.ini` z bieżącego katalogu roboczego.

</div>
</details>
<details class="faq-item">
<summary>Dlaczego nazywać plik <code>php.ini</code> zamiast <code>php-rapira.ini</code>?</summary>
<div class="faq-answer">

PHP sprawdza `php-<sapi-name>.ini`, a następnie `php.ini`. Ponieważ nazwa SAPI to `fastcgi` w PHP 8.4 oraz `rapira` w PHP 8.5 i PHP 8.6, zwykły `php.ini` działa we wszystkich wersjach PHP.

</div>
</details>
</section>

## Obsługa platform i aktualizacje

Do wdrożeń produkcyjnych używaj Linuksa. Kompilacji dla macOS i Windowsa używaj do lokalnego developmentu.

- **Pakiety dla Linuksa:** nie istnieje jeszcze repozytorium `apt` ani `yum`. Pobierz i zainstaluj nowy plik `.deb` lub `.rpm`, aby zaktualizować w miejscu.
- **Homebrew:** aktualizuj w miejscu poleceniami `brew update` oraz `brew upgrade rapira` (lub `rapira-php85`).
- **Archiwa:** rozpakuj nową wersję obok starego katalogu i przełącz dowiązanie symboliczne. Zachowaj poprzedni katalog do wycofania zmian.
- **Buildy nocne:** udane przebiegi CI na `main` wysyłają zoptymalizowane przy użyciu PGO archiwa dla Linuksa i sumy kontrolne do wydania wstępnego `nightly` (bez `.deb`, `.rpm` ani statycznych archiwów dla Linuksa). Buildy nocne wracają do kompilacji bez PGO, jeśli nowy zestaw narzędzi Rusta zostanie wydany, zanim CI opublikuje pasujący profil. Użyj [strony pobierania](/pl/download/) dla linków do archiwów nocnych oraz sekcji [Docker](#docker) dla tagów nocnych kontenerów.
- **macOS:** obsługuje **Apple Silicon** (`aarch64`) w systemie **macOS 26 lub nowszym**. Brak kompilacji dla Intela. Plik binarny używa podpisu ad hoc bez notaryzacji, więc macOS może poprosić o potwierdzenie przy pierwszym uruchomieniu.
- **Windows:** obsługuje `x86_64` w Windows 10, Windows 11 i Windows Server oraz `arm64` w Windows 11. Wymaga [Microsoft Visual C++ Redistributable](https://learn.microsoft.com/en-us/cpp/windows/latest-supported-vc-redist).
