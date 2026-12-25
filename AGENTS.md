# Rapira documentation

Rapira is an MIT-licensed PHP application server written in Rust, and this repository contains its English-only Hugo website.

## Content structure

```text
hugo.toml                      # Site configuration, RSS, Chroma, mounts
content/_index.md              # Home page entry
content/download.md            # Download page metadata
content/roadmap.md             # Roadmap page metadata
content/sponsor.md             # Sponsor page prose
content/docs/                  # Documentation pages (/docs/ redirects to /docs/intro/)
content/blog/                  # Blog index and posts
data/nav.toml                  # Sidebar order and plain English labels
data/home.toml                 # Homepage band copy and install commands
data/download.toml             # Download page copy and control labels
data/roadmap/meta.toml         # Shared roadmap milestone metadata
data/roadmap/en.toml           # English roadmap titles and descriptions
data/team.toml                 # Maintainer cards for /sponsor/
layouts/                       # Hugo templates, render hooks, and shortcodes
layouts/partials/figures/      # Homepage figure-study partials (HTML+CSS and halftone canvas)
assets/css/                    # fonts.css, site.css (sepia light + charcoal dark)
assets/js/                     # app.js, download.js, home-sim.js, roadmap-sim.js
static/fonts/                  # Self-hosted OpenMono Kinky and OpenMono Cond WOFF2 files
static/blog/                   # Blog cover images (OG/RSS) and inline figures
static/{ru,es,zh,pl}/          # Static redirects to / for retired locale roots
scripts/fetch-releases.py      # Fetches GitHub releases and star count into data/releases.json
tests/                         # node:test suites for JS behavior and generated public/ output
```

Use clean internal links such as `/docs/page/`. Do not add `.html`.

When you add a documentation page:

1. Create it under `content/docs/`.
2. Add it with a plain English `label` in `data/nav.toml`.

## Commits

Follow [Conventional Commits 1.0.0](https://www.conventionalcommits.org/en/v1.0.0/) for commit messages. Use `<type>[optional scope]: <description>` for the first line.

## GitHub

Prefer the GitHub CLI (`gh`) for GitHub operations when it is available. Keep GitHub operations read-only unless the user explicitly permits a write.

## Writing rule

English content must follow ASD-STE100 Simplified Technical English. Use active voice. Use literal language. Use one term for each meaning.

Limit descriptive sentences to 25 words. Limit procedural sentences to 20 words. Put one instruction in each procedural sentence. Use no more than six sentences in each paragraph.

Do not hard-wrap prose inside a paragraph. Use a blank line to separate paragraphs. Do not use em-dashes or en-dashes.

Write documentation and blog articles as if the feature is already released, unless asked otherwise. When version availability matters, state the minimum version directly, for example `available in Rapira v0.11.0 and later`.

## Visual system and diagrams

The site uses one canonical theme pair: warm archival paper (`#e8e7e3`) and warm charcoal ink (`#11100e`). It uses burnt copper accents (`#a8421a` light, `#e87344` dark), sharp `0px` corners, and `1px` hairlines. Typography uses self-hosted `OpenMono Kinky` and `OpenMono Cond`.

Keep static and documentation diagrams as pure semantic HTML+CSS `.figure-study` components with zero inline `<svg>` and zero inline `style=""` attributes. Interactive homepage and roadmap halftone canvas animations live in `home-sim.js` and `roadmap-sim.js`. Available shortcodes are `code-group`, `code-tab`, `process-diagram`, `build-diagram`, `static-regression-chart`, `flamegraph-diagram`, and `bench-rig-diagram`.

Do not include Google Analytics, third-party tracking scripts, or removed corporate sponsor logos. Do not mention competing projects such as FrankenPHP in docs or homepage copy.

## Development and validation

Install Hugo Extended (`v0.171.0` or newer), `pagefind_extended`, `lychee`, Python 3, and Node.js.

```bash
python3 scripts/fetch-releases.py
hugo server
hugo --gc --minify --cleanDestinationDir
pagefind_extended --site public
lychee --offline --root-dir "$PWD/public" public
lychee --offline --include-fragments --index-files index.html --root-dir "$PWD/public" public
node --test tests/app.test.mjs tests/site.test.mjs
```

Set `GITHUB_TOKEN` if anonymous GitHub API requests reach the rate limit when running `scripts/fetch-releases.py`.
