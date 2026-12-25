# Rapira Website

This repository contains the English-only [Rapira](https://github.com/rapira-rs/rapira) website at [rapira.rs](https://rapira.rs/). The site uses [Hugo Extended](https://gohugo.io/), [Pagefind](https://pagefind.app/), and [Lychee](https://lychee.cli.rs/) with self-hosted `OpenMono Kinky` and `OpenMono Cond` fonts.

## Structure

```text
hugo.toml                      # Site config, RSS, Chroma, mounts
content/                       # Homepage, docs, blog posts, download, roadmap, sponsor
data/                          # Navigation, homepage copy, download labels, roadmap, team
layouts/                       # Hugo templates, render hooks, and figure-study shortcodes
layouts/partials/figures/      # Homepage figure-study partials (HTML+CSS and halftone canvas)
assets/css/                    # fonts.css and site.css (sepia light + charcoal dark)
assets/js/                     # app.js, download.js, home-sim.js, roadmap-sim.js
static/fonts/                  # Self-hosted OpenMono Kinky and OpenMono Cond WOFF2 files
static/blog/                   # Blog cover images (OG/RSS) and inline figures
static/{ru,es,zh,pl}/          # Static redirects to / for retired locale roots
scripts/fetch-releases.py      # Fetches GitHub releases and star count into data/releases.json
tests/                         # node:test suites for JS behavior and generated public/ output
```

## Local development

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

## Deployment

The `.github/workflows/deploy.yml` workflow builds each push to `main` and deploys `public/` to GitHub Pages.
