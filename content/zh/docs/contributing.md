---
title: "参与文档贡献"
description: "如何编辑、翻译和构建 Rapira 文档站点。"
---

Rapira 文档站点使用 Hugo 和 Pagefind 生成静态 HTML，配合纯 CSS 和极少量 JavaScript。

## 仓库结构

内容文件放在 `content/` 目录下，每种语言对应一个目录（`en`、`ru`、`es`、`zh` 和 `pl`）：

```text
content/en/docs/     # 英文文档（基准版本）
content/en/blog/     # 英文博客文章
content/ru/          # 俄语翻译
content/es/          # 西班牙语翻译
content/zh/          # 中文翻译
content/pl/          # 波兰语翻译
data/nav.toml        # 所有语言共享的侧边栏顺序
i18n/                # 翻译后的导航和界面标签
static/blog/         # 博客封面图与配图
```

英文是基准版本。将内容更新应用到英文和全部四种翻译。标识符、CLI 标志、配置键和可执行代码保持不翻译。

## 写作规范

使用 ASD-STE100 Simplified Technical English 编写英文文档。使用主动语态和短句。不要在段落内部手动换行。段落之间用空行分隔。

## Markdown 功能

### 提示框

使用 GitHub 告警语法（`[!TIP]`、`[!NOTE]`、`[!WARNING]` 或 `[!CAUTION]`）。当提示框需要标题时，添加加粗的第一行：

> [!TIP]
> **具体标题**
>
> 将实用建议放入 tip 块中。

> [!NOTE]
> 使用 note 块补充背景说明。

> [!WARNING]
> 提示读者注意破坏性行为或运维风险。

> [!CAUTION]
> 使用 caution 块提示破坏性操作或安全风险。

### 标题图标与徽章

添加 Goldmark 标题属性以突出重要章节。使用 `icon` 添加行内 SVG 图标（`warning`、`package`、`layers`、`stream`、`bolt` 或 `download`）。使用 `badge` 添加章节横幅和徽章（`breaking`、`major` 或自定义标签）：

```markdown
### 破坏性变更 {#example-breaking icon="warning" badge="breaking"}

### 新增打包命令 {#example-major icon="package" badge="major"}

#### 检查此设置 {icon="warning"}
```

#### 警告项示例 {icon="warning"}

#### 重要特性示例 {icon="package" badge="major"}

### 代码块与标签页

使用带语言标签的围栏代码块。Hugo 在构建时使用 Chroma CSS 类完成代码高亮，因此每个主题都会自动设置代码样式：

```rust
fn main() {
    println!("Hello from Rapira");
}
```

使用 `code-group` 和 `code-tab` 短代码展示特定平台或替代命令：

{{< code-group >}}
{{< code-tab label="Linux" >}}
```bash
curl -LO https://github.com/rapira-rs/rapira/releases/download/v0.12.0/rapira-v0.12.0-php8.6-linux-x86_64.tar.gz
```
{{< /code-tab >}}
{{< code-tab label="macOS" >}}
```bash
curl -LO https://github.com/rapira-rs/rapira/releases/download/v0.12.0/rapira-v0.12.0-php8.6-macos-aarch64.tar.gz
```
{{< /code-tab >}}
{{< code-tab label="Windows" >}}
```powershell
irm https://rapira.rs/install.ps1 | iex
```
{{< /code-tab >}}
{{< /code-group >}}

### 图表

使用带主题 CSS 变量的内联 SVG 短代码。图表无需客户端渲染库即可适配所有站点主题：

{{< build-diagram write="编写 Markdown" build="Hugo + Pagefind" site="静态站点" rss="RSS 订阅" >}}

### 折叠问答项

在章节末尾的 `<section class="faq-section">` 内使用 `<details class="faq-item">` 放置可选问题：

<section class="faq-section">
<details class="faq-item">
<summary>构建站点需要 Node.js 吗？</summary>
<div class="faq-answer">

不需要。Hugo Extended、Pagefind 和 Python 3 即可构建站点。

</div>
</details>
</section>

### 表格

使用标准 GitHub Flavored Markdown 表格：

| 功能 | 工具 |
| --- | --- |
| 静态站点生成 | Hugo Extended |
| 多语言搜索 | Pagefind Extended |
| 语法高亮 | Chroma CSS 类 |

## 添加页面

1. 在 `content/en/docs/` 和每个翻译目录下创建 Markdown 文件。
2. 将页面条目添加到 `data/nav.toml`。将翻译后的侧边栏标签添加到每个 `i18n/<lang>.toml` 文件。
3. 使用简洁路径链接站内页面，例如 `/zh/docs/configuration/`。构建在遇到失效的站内链接时会失败。

## 添加博客文章

在 `content/en/blog/<slug>.md` 创建英文文章。在 `content/ru/blog/`、`content/es/blog/`、`content/zh/blog/` 和 `content/pl/blog/` 下添加匹配的翻译。将图片存放在 `static/blog/<slug>/`；Hugo 会在构建时自动缩放博客列表缩略图：

```yaml
---
title: "Post title"
date: 2026-01-01
description: "Short summary for the blog list and RSS."
author: Rapira Team
image: /blog/<slug>/preview.jpg
---
```

当封面图有单独的深色主题变体时，设置 `imageDark`。

## 本地构建

安装 Hugo Extended（`v0.171.0` 或更高版本）、`pagefind_extended` 和 `lychee`：

```bash
python3 scripts/fetch-releases.py                   # 获取 GitHub 发布版本与 Star 数并写入 data/releases.json。
hugo server                                         # 启动带实时重载的本地开发服务器。
hugo --gc --minify                                  # 将静态站点构建到 public/。
pagefind_extended --site public                     # 在 public/pagefind/ 中构建多语言搜索索引。
lychee --offline --include-fragments --index-files index.html --root-dir "$PWD/public" public  # 离线校验本地链接和锚点。
```
