# Rapira documentation

Rapira is an MIT-licensed PHP application server written in Rust, and this repository contains its multilingual Hugo documentation site.

## Content structure

Content files live under `content/` with one directory per locale: `en`, `ru`, `es`, `zh`, and `pl`. English is served at the root URL `/`. Other locales are served under `/ru/`, `/es/`, `/zh/`, and `/pl/`.

```text
hugo.toml                 # Site configuration, languages, RSS, Chroma, mounts
content/en/_index.md      # Home page metadata
content/en/download.md    # Download page metadata
content/en/sponsor.md     # Sponsor page prose
content/en/docs/intro/    # Documentation entry section (/docs/intro/)
content/en/docs/          # Documentation pages
content/en/blog/          # Blog index and posts
data/nav.toml             # Shared sidebar order for all locales
data/home/<lang>.toml     # Localized home page sections
data/download/<lang>.toml # Localized download page labels and text
data/team.toml            # Maintainer cards for the sponsor page
i18n/<lang>.toml          # Translated UI and sidebar labels
layouts/                  # Hugo templates, Markdown render hooks, shortcodes
assets/css/               # fonts.css, themes.css (10 themes), main.css
assets/js/                # theme.js, app.js, download.js
static/blog/              # Blog images (mounted as Hugo assets for thumbnails)
static/fonts/             # Self-hosted IBM Plex Sans and OpenMono fonts
scripts/fetch-releases.py # Fetches GitHub releases and star count into data/releases.json
```

English is canonical. Apply each content change to English and all four translations. A correction that changes only translation quality does not require an English change. Translations must keep the complete technical meaning of the English source. Do not translate identifiers, package names, CLI flags, configuration keys, or functional code. You may translate explanatory comments and user-facing text in examples.

When you add a documentation page:

1. Create it under `content/en/docs/` and in each locale directory (`ru`, `es`, `zh`, `pl`).
2. Add it to `data/nav.toml` and add its sidebar label to each `i18n/<lang>.toml` file.
3. Use clean internal links such as `/docs/page/`. Do not add `.html`.

The documentation entry URL is `/docs/intro/`. `/docs/` redirects to `/docs/intro/`.

## Commits

Follow [Conventional Commits 1.0.0](https://www.conventionalcommits.org/en/v1.0.0/) for commit messages. Use `<type>[optional scope]: <description>` for the first line.

## GitHub

Prefer the GitHub CLI (`gh`) for GitHub operations when it is available. This preference does not authorize writes. Keep GitHub operations read-only unless the user explicitly permits a write.

## Writing rule

English content must follow ASD-STE100 Simplified Technical English. Use active voice. Use literal language. Use one term for each meaning.

Limit descriptive sentences to 25 words. Limit procedural sentences to 20 words. Put one instruction in each procedural sentence. Use no more than six sentences in each paragraph.

Do not hard-wrap prose inside a paragraph. Use a blank line to separate paragraphs.

Write documentation and blog articles as if the feature is already released, unless asked otherwise. Do not add conditional release text, tracking issue links, or notes that older versions lack a feature. When version availability matters, state the minimum version directly, for example `available in Rapira v0.11.0 and later`.

## Page tools

Use YAML frontmatter to configure pages:

- `title` and `description` set metadata and the page `<h1>`.
- `heading` overrides the visible `<h1>` on blog posts when it differs from `title`.
- Blog posts use `date`, `author`, `image`, and optional `imageDark`.

Pages support standard GitHub Flavored Markdown and these features:

- Use GitHub alert blockquotes (`> [!TIP]`, `> [!NOTE]`, `> [!WARNING]`, `> [!CAUTION]`) for callouts. Start with a bold first line for a titled callout.
- Use `{{< code-group >}}` and `{{< code-tab label="..." >}}` for tabbed command alternatives.
- Use inline SVG shortcodes (`process-diagram`, `build-diagram`) styled with theme CSS variables for diagrams.
- Use `<details class="faq-item">` inside `<section class="faq-section">` for collapsible FAQ items at the end of a section.
- Use GFM syntax for tables.

`content/en/docs/contributing.md` and its translations contain rendered examples. Update those pages when you change an authoring feature.

## Themes

The site ships 10 CSS-variable themes in `assets/css/themes.css` (`rapira-light`, `rapira-dark`, `tokyo-night`, `catppuccin-mocha`, `catppuccin-latte`, `gruvbox`, `nord`, `kanagawa`, `rose-pine`, `flexoki-light`). Every theme defines UI colors, callouts, and Chroma syntax highlighting tokens (`--syn-*`). `html[data-scheme]` tracks `light` or `dark` polarity for cover images and color-scheme controls. Verify CSS changes across light and dark themes.

## Adding a blog post

Create the English post as `content/en/blog/<slug>.md`. Create the same post in each locale directory.

Use this frontmatter:

```yaml
---
title: "Post title"
date: 2026-01-01
description: "Short description for the blog list and RSS."
author: Author Name
image: /blog/<slug>/preview.jpg
---
```

`title`, `date`, and `description` are required. `author` defaults to `Rapira Team`. `image` and `imageDark` are optional.

Store images in `static/blog/<slug>/`. Reference them as `/blog/<slug>/<file>`. Hugo mounts `static/blog` as an asset directory and generates blog list thumbnails automatically during the build.

## Development and validation

Install Hugo Extended (`v0.171.0` or newer), `pagefind_extended`, and `lychee`.

```bash
python3 scripts/fetch-releases.py            # Fetch GitHub release data into data/releases.json.
hugo server                                  # Start the development server.
hugo --gc --minify                           # Build the static site into public/ and validate internal links.
pagefind_extended --site public              # Generate multilingual search indexes in public/pagefind/.
lychee --offline --root-dir "$PWD/public" public  # Verify all generated links and anchors.
```

Set `GITHUB_TOKEN` if anonymous GitHub API requests reach the rate limit when running `scripts/fetch-releases.py`.
