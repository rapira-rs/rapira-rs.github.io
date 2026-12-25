---
title: "Contributing to the docs"
description: "How to edit and build the Rapira documentation site."
---

The Rapira documentation site uses Hugo and Pagefind to produce static HTML with plain CSS and minimal JavaScript.

## Repository layout

Content files live directly under `content/`:

```text
content/docs/        # Documentation pages
content/blog/        # Blog posts
data/nav.toml        # Sidebar order and English labels
data/home.toml       # Homepage bands and install commands
data/download.toml   # Download page copy and control labels
data/roadmap/        # Milestone metadata and English descriptions
static/blog/         # Blog cover images (OG/RSS) and inline figures
```

## Writing style

Write documentation in ASD-STE100 Simplified Technical English. Use active voice and short sentences. Do not hard-wrap prose inside a paragraph. Separate paragraphs with one blank line. Do not use em-dashes or en-dashes.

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

### Heading markers and badges

Add Goldmark heading attributes to highlight important sections. Use `icon` for a compact condensed marker (`warning`, `package`, `layers`, `stream`, `bolt`, or `download`). Use `badge` for a stamp (`breaking`, `major`, or a custom label):

```markdown
### Breaking changes {#example-breaking icon="warning" badge="breaking"}

### New packing command {#example-major icon="package" badge="major"}

#### Check this setting {icon="warning"}
```

#### Example warning item {icon="warning"}

#### Example major feature {icon="package" badge="major"}

### Code blocks and tabs

Use fenced code blocks with a language tag. Hugo highlights code at build time with Chroma CSS classes so light and dark modes style code automatically:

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

Diagrams are pure HTML and CSS `.figure-study` components styled with site color tokens and zero inline SVG:

{{< build-diagram >}}

### Collapsible FAQ items

Use `<details class="faq-item">` inside `<section class="faq-section">` for optional questions at the end of a section:

<section class="faq-section">
<details class="faq-item">
<summary>Does the site require a JavaScript bundler?</summary>
<div class="faq-answer">

No. Hugo Extended, Pagefind, and Python 3 build the site. Node.js runs only the automated verification tests.

</div>
</details>
</section>

### Tables

Use standard GitHub Flavored Markdown tables:

| Feature | Tool |
| --- | --- |
| Static site generation | Hugo Extended |
| Client-side search | Pagefind Extended |
| Syntax highlighting | Chroma CSS classes |

## Adding a page

1. Create the Markdown file under `content/docs/`.
2. Add the page entry with a plain English `label` to `data/nav.toml`.
3. Link internal pages with clean paths such as `/docs/configuration/`. The build fails on broken internal links.

## Adding a blog post

Create the post as `content/blog/<slug>.md`. Store OpenGraph and RSS cover images in `static/blog/<slug>/`:

```yaml
---
title: "Post title"
date: 2026-01-01
description: "Short summary for the blog list and RSS."
author: Rapira Team
image: /blog/<slug>/preview.jpg
tags: ["rust", "release"]
---
```

## Building locally

Install Hugo Extended (`v0.171.0` or newer), `pagefind_extended`, `lychee`, Python 3, and Node.js:

```bash
python3 scripts/fetch-releases.py
hugo server
hugo --gc --minify --cleanDestinationDir
pagefind_extended --site public
lychee --offline --root-dir "$PWD/public" public
lychee --offline --include-fragments --index-files index.html --root-dir "$PWD/public" public
node --test tests/app.test.mjs tests/site.test.mjs
```
