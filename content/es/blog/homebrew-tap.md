---
title: "Instala Rapira con Homebrew"
date: 2026-12-15
description: "Instala Rapira con PHP 8.6 o 8.5 ZTS integrado en macOS con Apple Silicon y Linux desde nuestro tap oficial de Homebrew. La instalación en Windows con winget llegará pronto."
author: Rapira Team
image: /blog/homebrew-tap/preview.jpg
imageDark: /blog/homebrew-tap/preview-dark.jpg
---

Ahora puedes instalar Rapira en macOS con Apple Silicon y Linux con Homebrew desde [`rapira-rs/homebrew-tap`](https://github.com/rapira-rs/homebrew-tap). Cada fórmula incluye Rapira y un runtime de PHP seguro para hilos (ZTS) integrado. El tap es compatible con macOS con Apple Silicon (macOS 26 o posterior) y Linux (`x86_64` y `arm64`, glibc 2.34 o posterior).

## Instalación

Instala Rapira con PHP 8.6 o PHP 8.5:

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

## Qué instala el tap

- **PHP ZTS integrado:** `rapira` instala PHP 8.6, y `rapira-php85` instala PHP 8.5. Ninguna fórmula depende de la fórmula `php` de Homebrew, que omite el SAPI embed seguro para hilos.
- **Compilaciones para macOS y Linux:** En macOS, la fórmula instala el paquete dinámico para Apple Silicon. En Linux, instala el [binario estático para Linux](/es/docs/intro/installation/#static-linux), que no requiere una versión coincidente de OpenSSL en el host.
- **Estructura aislada:** Cada fórmula instala sus archivos de runtime en el directorio `libexec` de Homebrew y enlaza solo `rapira` en `bin`.
- **PHP 8.4:** El tap ofrece solo PHP 8.6 y PHP 8.5. Para PHP 8.4, usa un paquete `.deb`, un paquete `.rpm`, un archivo comprimido o Docker.

## Actualización y cambio de versiones de PHP

Actualiza una fórmula instalada con Homebrew:

```bash
brew update
brew upgrade rapira
```

Sustituye `rapira` por `rapira-php85` si usas PHP 8.5.

Ambas fórmulas instalan el comando `rapira` y entran en conflicto entre sí. Desvincula la fórmula activa antes de instalar la otra fórmula:

```bash
brew unlink rapira
brew install rapira-rs/tap/rapira-php85
```

Si ya instalaste `rapira-php85`, ejecuta `brew link rapira-php85` en lugar de `brew install`.

## Windows y winget

La compatibilidad para instalar en Windows con `winget` llegará pronto. Hasta entonces, instala Rapira en Windows con el instalador de PowerShell o con un archivo `.zip` desde la [página de descargas](/es/download/):

```powershell
irm https://rapira.rs/install.ps1 | iex
rapira --version
```

Las compilaciones para Windows admiten `x86_64` (Windows 10, Windows 11 y Windows Server) y `arm64` (Windows 11).

Consulta la [guía de instalación con Homebrew](/es/docs/intro/installation/#homebrew), la [página de descargas](/es/download/) y el repositorio [`rapira-rs/homebrew-tap`](https://github.com/rapira-rs/homebrew-tap) para ver todos los detalles.
