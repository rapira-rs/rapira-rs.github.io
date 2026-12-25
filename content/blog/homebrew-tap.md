---
title: "Install Rapira with Homebrew"
date: 2026-12-15
description: "Install Rapira with embedded ZTS PHP 8.6 or 8.5 on Apple Silicon macOS and Linux from our official Homebrew tap. Windows installation with winget is coming soon."
author: Rapira Team
image: /blog/homebrew-tap/preview.jpg
imageDark: /blog/homebrew-tap/preview-dark.jpg
tags: ["tools", "release"]
---

You can now install Rapira on Apple Silicon macOS and Linux with Homebrew from [`rapira-rs/homebrew-tap`](https://github.com/rapira-rs/homebrew-tap). Each formula bundles Rapira and an embedded thread-safe (ZTS) PHP runtime. The tap supports Apple Silicon macOS (macOS 26 or newer) and Linux (`x86_64` and `arm64`, glibc 2.34 or newer).

## Install

Install Rapira with PHP 8.6 or PHP 8.5:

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

## What the tap installs

- **Embedded ZTS PHP:** `rapira` installs PHP 8.6, and `rapira-php85` installs PHP 8.5. Neither formula depends on the Homebrew `php` formula, which omits the thread-safe embed SAPI.
- **macOS and Linux builds:** On macOS, the formula installs the dynamic Apple Silicon bundle. On Linux, it installs the [static Linux binary](/docs/intro/installation/#static-linux), which does not require a matching host OpenSSL version.
- **Isolated layout:** Each formula installs its runtime files under Homebrew's `libexec` directory and links only `rapira` into `bin`.
- **PHP 8.4:** The tap provides PHP 8.6 and PHP 8.5 only. For PHP 8.4, use a `.deb` package, an `.rpm` package, an archive, or Docker.

## Upgrade and switch PHP versions

Upgrade an installed formula with Homebrew:

```bash
brew update
brew upgrade rapira
```

Replace `rapira` with `rapira-php85` if you use PHP 8.5.

Both formulas install the `rapira` command and conflict with each other. Unlink the active formula before you install the other formula:

```bash
brew unlink rapira
brew install rapira-rs/tap/rapira-php85
```

If you already installed `rapira-php85`, run `brew link rapira-php85` instead of `brew install`.

## Windows and winget

Support for Windows installation with `winget` is coming soon. Until then, install Rapira on Windows with the PowerShell installer or a `.zip` archive from the [Download page](/download/):

```powershell
irm https://rapira.rs/install.ps1 | iex
rapira --version
```

Windows builds support `x86_64` (Windows 10, Windows 11, and Windows Server) and `arm64` (Windows 11).

See the [Homebrew installation guide](/docs/intro/installation/#homebrew), the [Download page](/download/), and the [`rapira-rs/homebrew-tap`](https://github.com/rapira-rs/homebrew-tap) repository for complete details.
