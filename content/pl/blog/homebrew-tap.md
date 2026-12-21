---
title: "Zainstaluj Rapirę przez Homebrew"
date: 2026-12-15
description: "Zainstaluj Rapirę z osadzonym ZTS PHP 8.6 lub 8.5 na macOS Apple Silicon oraz Linuksie z oficjalnego tapa Homebrew. Instalacja w Windows przez winget pojawi się wkrótce."
author: Rapira Team
image: /blog/homebrew-tap/preview.jpg
imageDark: /blog/homebrew-tap/preview-dark.jpg
---

Możesz już zainstalować Rapirę na macOS Apple Silicon oraz Linuksie przez Homebrew z [`rapira-rs/homebrew-tap`](https://github.com/rapira-rs/homebrew-tap). Każda formuła zawiera Rapirę oraz osadzone, bezpieczne wątkowo (ZTS) środowisko uruchomieniowe PHP. Tap obsługuje macOS Apple Silicon (macOS 26 lub nowszy) oraz Linuksa (`x86_64` i `arm64`, glibc 2.34 lub nowszy).

## Instalacja

Zainstaluj Rapirę z PHP 8.6 lub PHP 8.5:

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

## Co instaluje tap

- **Osadzony ZTS PHP:** `rapira` instaluje PHP 8.6, a `rapira-php85` instaluje PHP 8.5. Żadna z formuł nie zależy od formuły `php` z Homebrew, która nie zawiera bezpiecznego wątkowo embed SAPI.
- **Buildy dla macOS i Linuksa:** na macOS formuła instaluje dynamiczny pakiet dla Apple Silicon. Na Linuksie instaluje [statyczną binarkę dla Linuksa](/pl/docs/intro/installation/#static-linux), która nie wymaga pasującej wersji OpenSSL na hoście.
- **Odizolowana struktura:** każda formuła instaluje pliki uruchomieniowe w katalogu `libexec` Homebrew i tworzy dowiązanie w `bin` tylko dla `rapira`.
- **PHP 8.4:** tap udostępnia wyłącznie PHP 8.6 i PHP 8.5. Dla PHP 8.4 użyj pakietu `.deb`, pakietu `.rpm`, archiwum lub Dockera.

## Aktualizacja i przełączanie wersji PHP

Zaktualizuj zainstalowaną formułę przez Homebrew:

```bash
brew update
brew upgrade rapira
```

Zastąp `rapira` nazwą `rapira-php85`, jeśli używasz PHP 8.5.

Obie formuły instalują polecenie `rapira` i kolidują ze sobą. Odłącz aktywną formułę przed zainstalowaniem drugiej formuły:

```bash
brew unlink rapira
brew install rapira-rs/tap/rapira-php85
```

Jeśli masz już zainstalowaną formułę `rapira-php85`, uruchom `brew link rapira-php85` zamiast `brew install`.

## Windows i winget

Obsługa instalacji w Windows przez `winget` pojawi się wkrótce. Do tego czasu zainstaluj Rapirę w Windows za pomocą instalatora PowerShell lub archiwum `.zip` ze [strony pobierania](/pl/download/):

```powershell
irm https://rapira.rs/install.ps1 | iex
rapira --version
```

Buildy dla Windows obsługują `x86_64` (Windows 10, Windows 11 i Windows Server) oraz `arm64` (Windows 11).

Pełne informacje znajdziesz w [przewodniku instalacji przez Homebrew](/pl/docs/intro/installation/#homebrew), na [stronie pobierania](/pl/download/) oraz w repozytorium [`rapira-rs/homebrew-tap`](https://github.com/rapira-rs/homebrew-tap).
