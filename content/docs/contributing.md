---
title: "Contributing to the docs"
description: "How to edit, translate, and build the Rapira documentation site."
---

The Rapira documentation site uses Hugo and Pagefind to produce static HTML with plain CSS and minimal JavaScript.

## Repository layout

Content files live under `content/` with one directory per locale (`en`, `ru`, `es`, `zh`, and `pl`):

```text
content/en/docs/     # English documentation (canonical)
content/en/blog/     # English blog posts
content/ru/          # Russian translation
content/es/          # Spanish translation
content/zh/          # Chinese translation
content/pl/          # Polish translation
data/nav.toml        # Shared sidebar order for all locales
i18n/                # Translated navigation and UI labels
static/blog/         # Blog cover images and figures
```

English is the canonical source. Apply content updates to English and all four translations. Keep identifiers, CLI flags, configuration keys, and functional code untranslated.

## Writing style

Write English documentation in ASD-STE100 Simplified Technical English. Use active voice and short sentences. Do not hard-wrap prose inside a paragraph. Separate paragraphs with one blank line.

## Markdown features

### Callouts

Use GitHub alert syntax (`[!TIP]`, `[!NOTE]`, `[!WARNING]`, or `[!CAUTION]`). Add a bold first line when a callout needs a title:

> [!TIP]
> **Specific title**
>
> Put practical advice inside a tip block.

> [!NOTE]
> Use a note block for background context.

> [!WARNING]
> Warn the reader about breaking behavior or operational risks.

> [!CAUTION]
> Use a caution block for destructive actions or security risks.

### Heading icons and badges

Add Goldmark heading attributes to highlight important sections. Use `icon` for an inline SVG icon (`warning`, `package`, `layers`, `stream`, `bolt`, or `download`). Use `badge` for a section banner and pill (`breaking`, `major`, or a custom label):

```markdown
### Breaking changes {#example-breaking icon="warning" badge="breaking"}

### New packing command {#example-major icon="package" badge="major"}

#### Check this setting {icon="warning"}
```

#### Example warning item {icon="warning"}

#### Example major feature {icon="package" badge="major"}

### Code blocks and tabs

Use fenced code blocks with a language tag. Hugo highlights code at build time with Chroma CSS classes so every theme styles code automatically:

```rust
fn main() {
    println!("Hello from Rapira");
}
```

Use `code-group` and `code-tab` shortcodes for platform-specific or alternative commands:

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

### Diagrams

Use inline SVG shortcodes with theme CSS variables. Diagrams adapt to all site themes without client-side rendering libraries:

{{< build-diagram >}}

### Collapsible FAQ items

Use `<details class="faq-item">` inside `<section class="faq-section">` for optional questions at the end of a section:

<section class="faq-section">
<details class="faq-item">
<summary>Does the site require Node.js to build?</summary>
<div class="faq-answer">

No. Hugo Extended, Pagefind, and Python 3 build the site.

</div>
</details>
</section>

### Tables

Use standard GitHub Flavored Markdown tables:

| Feature | Tool |
| --- | --- |
| Static site generation | Hugo Extended |
| Multilingual search | Pagefind Extended |
| Syntax highlighting | Chroma CSS classes |

## Adding a page

1. Create the Markdown file under `content/en/docs/` and each translation directory.
2. Add the page entry to `data/nav.toml`. Add its translated sidebar label to each `i18n/<lang>.toml` file.
3. Link internal pages with clean paths such as `/docs/configuration/`. The build fails on broken internal links.

## Adding a blog post

Create the English post as `content/en/blog/<slug>.md`. Add matching translations under `content/ru/blog/`, `content/es/blog/`, `content/zh/blog/`, and `content/pl/blog/`. Store images in `static/blog/<slug>/`; Hugo resizes blog list thumbnails automatically during the build:

```yaml
---
title: "Post title"
date: 2026-01-01
description: "Short summary for the blog list and RSS."
author: Rapira Team
image: /blog/<slug>/preview.jpg
---
```

Set `imageDark` when a cover image has a separate dark-theme variant.

## Building locally

Install Hugo Extended (`v0.171.0` or newer), `pagefind_extended`, and `lychee`:

```bash
python3 scripts/fetch-releases.py                   # Fetch GitHub releases and star count into data/releases.json.
hugo server                                         # Start the local development server with live reload.
hugo --gc --minify                                  # Build the static site into public/.
pagefind_extended --site public                     # Build multilingual search indexes in public/pagefind/.
lychee --offline --include-fragments --index-files index.html --root-dir "$PWD/public" public  # Verify local links and anchors offline.
```
