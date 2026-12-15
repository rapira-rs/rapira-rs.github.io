---
title: "Установка Rapira через Homebrew"
date: 2026-12-15
description: "Установите Rapira со встроенным ZTS PHP 8.6 или 8.5 на macOS Apple Silicon и Linux из официального tap-репозитория Homebrew. Установка на Windows через winget появится скоро."
author: Rapira Team
image: /blog/homebrew-tap/preview.jpg
imageDark: /blog/homebrew-tap/preview-dark.jpg
---

Теперь вы можете установить Rapira на macOS Apple Silicon и Linux через Homebrew из [`rapira-rs/homebrew-tap`](https://github.com/rapira-rs/homebrew-tap). Каждая формула объединяет Rapira и встроенный потокобезопасный (ZTS) рантайм PHP. Tap поддерживает macOS Apple Silicon (macOS 26 или новее) и Linux (`x86_64` и `arm64`, glibc 2.34 или новее).

## Установка

Установите Rapira с PHP 8.6 или PHP 8.5:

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

## Что устанавливает tap

- **Встроенный ZTS PHP:** формула `rapira` устанавливает PHP 8.6, а `rapira-php85` устанавливает PHP 8.5. Ни одна из формул не зависит от формулы `php` в Homebrew, в которой отсутствует потокобезопасный embed SAPI.
- **Сборки для macOS и Linux:** на macOS формула устанавливает динамическую сборку для Apple Silicon. На Linux она устанавливает [статический бинарник для Linux](/ru/docs/intro/installation/#static-linux), которому не требуется совпадающая версия OpenSSL в системе.
- **Изолированная структура:** каждая формула устанавливает файлы рантайма в каталог `libexec` Homebrew и создаёт символическую ссылку в `bin` только для `rapira`.
- **PHP 8.4:** tap предоставляет только PHP 8.6 и PHP 8.5. Для PHP 8.4 используйте пакет `.deb`, пакет `.rpm`, архив или Docker.

## Обновление и переключение версий PHP

Обновите установленную формулу через Homebrew:

```bash
brew update
brew upgrade rapira
```

Замените `rapira` на `rapira-php85`, если вы используете PHP 8.5.

Обе формулы устанавливают команду `rapira` и конфликтуют друг с другом. Отключите ссылки активной формулы перед установкой другой формулы:

```bash
brew unlink rapira
brew install rapira-rs/tap/rapira-php85
```

Если `rapira-php85` уже установлена, выполните `brew link rapira-php85` вместо `brew install`.

## Windows и winget

Поддержка установки на Windows через `winget` появится скоро. До тех пор установите Rapira на Windows с помощью установщика PowerShell или архива `.zip` со [страницы загрузки](/ru/download/):

```powershell
irm https://rapira.rs/install.ps1 | iex
rapira --version
```

Сборки для Windows поддерживают `x86_64` (Windows 10, Windows 11 и Windows Server) и `arm64` (Windows 11).

Полные сведения смотрите в [руководстве по установке через Homebrew](/ru/docs/intro/installation/#homebrew), на [странице загрузки](/ru/download/) и в репозитории [`rapira-rs/homebrew-tap`](https://github.com/rapira-rs/homebrew-tap).
