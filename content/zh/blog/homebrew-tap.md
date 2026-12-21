---
title: "使用 Homebrew 安装 Rapira"
date: 2026-12-15
description: "通过官方 Homebrew tap 在 Apple Silicon macOS 和 Linux 上安装内置 ZTS PHP 8.6 或 8.5 的 Rapira。Windows 的 winget 安装支持即将推出。"
author: Rapira Team
image: /blog/homebrew-tap/preview.jpg
imageDark: /blog/homebrew-tap/preview-dark.jpg
---

你现在可以通过 Homebrew 从 [`rapira-rs/homebrew-tap`](https://github.com/rapira-rs/homebrew-tap) 在 Apple Silicon macOS 和 Linux 上安装 Rapira。每个 formula 都打包了 Rapira 和内置线程安全（ZTS）PHP 运行时。该 tap 支持 Apple Silicon macOS（macOS 26 或更高版本）以及 Linux（`x86_64` 与 `arm64`，glibc 2.34 或更高版本）。

## 安装

安装 PHP 8.6 或 PHP 8.5 版本的 Rapira：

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

## tap 安装的内容

- **内置 ZTS PHP：**`rapira` 安装 PHP 8.6，`rapira-php85` 安装 PHP 8.5。两个 formula 均不依赖 Homebrew 的 `php` formula，因为后者不包含线程安全的 embed SAPI。
- **macOS 与 Linux 构建：**在 macOS 上，formula 安装动态打包的 Apple Silicon 归档。在 Linux 上，它安装[静态 Linux 二进制文件](/zh/docs/intro/installation/#static-linux)，不要求宿主机的 OpenSSL 版本匹配。
- **隔离布局：**每个 formula 都将其运行时文件安装在 Homebrew 的 `libexec` 目录下，并仅将 `rapira` 链接到 `bin`。
- **PHP 8.4：**该 tap 仅提供 PHP 8.6 和 PHP 8.5。如需 PHP 8.4，请使用 `.deb` 软件包、`.rpm` 软件包、归档文件或 Docker。

## 升级和切换 PHP 版本

使用 Homebrew 升级已安装的 formula：

```bash
brew update
brew upgrade rapira
```

如果你使用 PHP 8.5，请将 `rapira` 替换为 `rapira-php85`。

两个 formula 都会安装 `rapira` 命令，因此彼此冲突。安装另一个 formula 之前，请先取消链接当前活跃的 formula：

```bash
brew unlink rapira
brew install rapira-rs/tap/rapira-php85
```

如果你已经安装了 `rapira-php85`，请运行 `brew link rapira-php85` 代替 `brew install`。

## Windows 与 winget

通过 `winget` 在 Windows 上安装的支持即将推出。在此之前，请使用 PowerShell 安装程序或从[下载页](/zh/download/)获取 `.zip` 压缩包来安装 Rapira：

```powershell
irm https://rapira.rs/install.ps1 | iex
rapira --version
```

Windows 构建支持 `x86_64`（Windows 10、Windows 11 和 Windows Server）以及 `arm64`（Windows 11）。

完整详情请参阅 [Homebrew 安装指南](/zh/docs/intro/installation/#homebrew)、[下载页](/zh/download/)和 [`rapira-rs/homebrew-tap`](https://github.com/rapira-rs/homebrew-tap) 仓库。
