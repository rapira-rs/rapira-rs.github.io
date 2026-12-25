import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { test } from 'node:test';

const PUBLIC = resolve('public');

function runPython(args) {
  const candidates = [
    ['python3', []],
    ['python', []],
    ['py', ['-3']],
  ];
  let lastErr = null;
  for (const [cmd, prefix] of candidates) {
    try {
      return execFileSync(cmd, [...prefix, ...args], { encoding: 'utf8' });
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr;
}

function normRel(file) {
  return relative(PUBLIC, file).replaceAll(sep, '/');
}

function walkFiles(dir, predicate) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) {
      out.push(...walkFiles(full, predicate));
    } else if (!predicate || predicate(full)) {
      out.push(full);
    }
  }
  return out;
}

function read(rel) {
  return readFileSync(join(PUBLIC, rel), 'utf8');
}

test('required outputs, redirects, fonts, and static contracts exist', () => {
  const required = [
    'index.html',
    '404.html',
    'CNAME',
    'install.ps1',
    'feed.xml',
    'sitemap.xml',
    'docs/index.html',
    'docs/intro/index.html',
    'blog/index.html',
    'download/index.html',
    'roadmap/index.html',
    'sponsor/index.html',
    'ru/index.html',
    'es/index.html',
    'zh/index.html',
    'pl/index.html',
    'pagefind/pagefind.js',
    'fonts/openmono-kinky-400.woff2',
    'fonts/openmono-kinky-400i.woff2',
    'fonts/openmono-500.woff2',
    'fonts/openmono-700.woff2',
    'fonts/openmono-cond-500.woff2',
  ];
  for (const rel of required) {
    assert.ok(existsSync(join(PUBLIC, rel)), `missing ${rel}`);
  }
  assert.equal(read('CNAME').trim(), 'rapira.rs');
  const checkRedirect = `
import json, sys
from html.parser import HTMLParser
from urllib.parse import urlparse

class MetaParser(HTMLParser):
    def __init__(self):
        super().__init__()
        self.refreshes = []
    def handle_starttag(self, tag, attrs):
        if tag != 'meta':
            return
        m = {k.lower(): (v or '') for k, v in attrs}
        if m.get('http-equiv', '').lower() == 'refresh':
            self.refreshes.append(m.get('content', ''))

targets = json.loads(sys.argv[1])
errors = []
for rel, expected in targets.items():
    p = MetaParser()
    with open(rel, 'r', encoding='utf-8') as fh:
        p.feed(fh.read())
    ok = False
    for content in p.refreshes:
        parts = [x.strip() for x in content.split(';', 1)]
        if len(parts) != 2 or parts[0] != '0':
            continue
        if not parts[1].lower().startswith('url='):
            continue
        dest = parts[1][4:].strip().strip('\"').strip("'")
        parsed = urlparse(dest)
        if parsed.scheme in ('', 'https') and parsed.netloc in ('', 'rapira.rs') and parsed.path == expected and not parsed.query:
            ok = True
            break
    if not ok:
        errors.append(f"{rel}: expected meta refresh to {expected}, found {p.refreshes}")
print(json.dumps(errors))
`;
  const redirectTargets = {
    [join(PUBLIC, 'ru/index.html')]: '/',
    [join(PUBLIC, 'es/index.html')]: '/',
    [join(PUBLIC, 'zh/index.html')]: '/',
    [join(PUBLIC, 'pl/index.html')]: '/',
    [join(PUBLIC, 'docs/index.html')]: '/docs/intro/',
  };
  const redirectErrors = JSON.parse(runPython(['-c', checkRedirect, JSON.stringify(redirectTargets)]));
  assert.deepEqual(redirectErrors, [], `redirect meta-refresh mismatches:\n${redirectErrors.join('\n')}`);
});

test('banned remnants (Buhta, GA, legacy themes, IBM Plex Sans, FrankenPHP on home/docs) are absent', () => {
  const htmlFiles = walkFiles(PUBLIC, (f) => f.endsWith('.html'));
  assert.ok(htmlFiles.length >= 40);
  const globalBanned = ['buhta', 'googletagmanager', 'gtag', 'rapira-theme', 'tokyo-night', 'catppuccin', 'ibm-plex-sans'];
  for (const file of htmlFiles) {
    const rel = normRel(file);
    const lower = readFileSync(file, 'utf8').toLowerCase();
    for (const token of globalBanned) {
      assert.ok(!lower.includes(token), `found banned token "${token}" in ${rel}`);
    }
    if (rel === 'index.html' || rel.startsWith('docs/')) {
      assert.ok(!lower.includes('frankenphp'), `found frankenphp in ${rel}`);
    }
    if (rel === 'index.html' || rel.startsWith('blog/')) {
      assert.ok(!lower.includes('blog-cover'), `found blog-cover in ${rel}`);
    }
  }
});

test('figure-study blocks contain zero inline SVG and zero inline style attributes', () => {
  const py = `
import json, os, sys
from html.parser import HTMLParser

root = sys.argv[1]
figure_count = 0
errors = []

class FigureParser(HTMLParser):
    def __init__(self, rel):
        super().__init__()
        self.rel = rel
        self.stack = []
    def handle_starttag(self, tag, attrs):
        global figure_count
        m = {k.lower(): (v or '') for k, v in attrs}
        classes = set(m.get('class', '').split())
        in_study = any(self.stack)
        if tag == 'figure':
            is_study = 'figure-study' in classes or in_study
            self.stack.append(is_study)
            if 'figure-study' in classes:
                figure_count += 1
            in_study = is_study
        if in_study:
            if tag == 'svg':
                errors.append(f"{self.rel}: inline <svg> inside figure-study")
            if 'style' in m:
                errors.append(f"{self.rel}: inline style= on <{tag}> inside figure-study")
    def handle_endtag(self, tag):
        if tag == 'figure' and self.stack:
            self.stack.pop()

for dirpath, _, filenames in os.walk(root):
    for name in sorted(filenames):
        if not name.endswith('.html'):
            continue
        full = os.path.join(dirpath, name)
        rel = os.path.relpath(full, root).replace(os.sep, '/')
        with open(full, 'r', encoding='utf-8') as fh:
            FigureParser(rel).feed(fh.read())

print(json.dumps({'count': figure_count, 'errors': errors}))
`;
  const result = JSON.parse(runPython(['-c', py, PUBLIC]));
  assert.deepEqual(result.errors, [], `figure-study violations:\n${result.errors.join('\n')}`);
  assert.ok(result.count >= 8, `expected at least 8 figure-study blocks, found ${result.count}`);
});

test('docs Edit on GitHub links point to content/docs/ (never content/en/)', () => {
  const docFiles = walkFiles(join(PUBLIC, 'docs'), (f) => f.endsWith('.html'));
  let editLinks = 0;
  for (const file of docFiles) {
    const html = readFileSync(file, 'utf8');
    assert.ok(!html.includes('/edit/main/content/en/'), `stale content/en/ edit link in ${file}`);
    if (html.includes('/edit/main/content/docs/')) editLinks += 1;
  }
  assert.ok(editLinks >= 25, `expected at least 25 Edit on GitHub links, found ${editLinks}`);
});

test('compiled CSS preserves OpenMono, light-dark, code font inheritance, print, forced-colors, and reduced-motion', () => {
  const cssFiles = walkFiles(join(PUBLIC, 'css'), (f) => f.endsWith('.css'));
  assert.equal(cssFiles.length, 1, 'expected one fingerprinted CSS bundle');
  const css = readFileSync(cssFiles[0], 'utf8');
  assert.ok(css.includes('OpenMono Kinky'));
  assert.ok(css.includes('OpenMono Cond'));
  assert.ok(css.includes('light-dark('));
  assert.match(css, /\.code-block code[^{]*\{[^}]*font-family:\s*inherit/);
  assert.ok(css.includes('@media print'));
  assert.ok(css.includes('forced-colors:active') || css.includes('forced-colors: active'));
  assert.ok(css.includes('prefers-reduced-motion:reduce') || css.includes('prefers-reduced-motion: reduce'));
});

test('feed.xml and sitemap.xml are valid XML and feed includes category tags', () => {
  for (const rel of ['feed.xml', 'sitemap.xml']) {
    const full = join(PUBLIC, rel);
    runPython(['-c', 'import sys, xml.etree.ElementTree as ET; ET.parse(sys.argv[1])', full]);
  }
  assert.ok(read('feed.xml').includes('<category>'), 'feed.xml must include <category> tags');
});

test('homepage embeds server-load, mode-lanes, bench-telemetry, GCP workloads, accessible tables, and valid Dispatcher/Docker copy', () => {
  const home = read('index.html');
  assert.ok(home.includes('data-sim="server-load"') || home.includes('data-sim=server-load'));
  assert.ok(home.includes('data-sim="mode-lanes"') || home.includes('data-sim=mode-lanes'));
  assert.ok(home.includes('data-sim="bench-telemetry"') || home.includes('data-sim=bench-telemetry'));
  assert.ok(home.includes('Any other SAPI'));
  assert.ok(home.includes('c3d-highcpu-16'));
  assert.ok(!home.includes('CALM · C ABI'));
  assert.ok(!home.toLowerCase().includes('ipc queue'));
  assert.ok(!home.toLowerCase().includes('frankenphp'));
  assert.ok(!home.includes('#355 regression'));
  assert.ok(home.includes('writeHead') && home.includes('writeBody') && home.includes('ClosedException'));
  assert.ok(!home.includes('-&gt;respond(') && !home.includes('->respond('));
  assert.ok(home.includes('-v "$PWD:/app"') || home.includes('-v \\"$PWD:/app\\"') || home.includes('/app'));
  for (const val of ['2.00 ms', '2.98 ms', '5.69 ms', '8.88 ms', '433,460 req/s', '84,976 req/s', '148,219 req/s', '158,911 req/s', '69,540 req/s', '41,790 req/s']) {
    assert.ok(home.includes(val), `missing accessible benchmark metric "${val}" in index.html`);
  }
  const pyScript = `
import json, os, sys
from html.parser import HTMLParser
path, prefix, pub = sys.argv[1], sys.argv[2], sys.argv[3]
hits = []
class P(HTMLParser):
    def handle_starttag(self, tag, attrs):
        if tag != 'script': return
        m = {k.lower(): v for k, v in attrs}
        src = m.get('src') or ''
        if src.startswith(prefix):
            hits.append(m)
with open(path, 'r', encoding='utf-8') as fh:
    P().feed(fh.read())
print(json.dumps(hits))
`;
  const scripts = JSON.parse(runPython(['-c', pyScript, join(PUBLIC, 'index.html'), '/js/home-sim.min.', PUBLIC]));
  assert.equal(scripts.length, 1, 'expected one home-sim script tag');
  assert.ok(!Object.hasOwn(scripts[0], 'defer'), 'home-sim must execute without defer');
  assert.ok(!Object.hasOwn(scripts[0], 'async'), 'home-sim must execute without async');
  assert.notEqual(scripts[0].type, 'module', 'home-sim must execute synchronously (not module)');
  assert.ok(existsSync(join(PUBLIC, scripts[0].src.replace(/^\//, ''))), `missing ${scripts[0].src}`);
});

test('roadmap embeds compact builder canvas switcher, ARIA wiring, and synchronous roadmap-sim script', () => {
  const py = `
import json, os, sys
from html.parser import HTMLParser

path, pub = sys.argv[1], sys.argv[2]
tabs, panels, scripts = [], [], []
has_hud_ver = has_hud_phase = has_canvas = False

class P(HTMLParser):
    def handle_starttag(self, tag, attrs):
        global has_hud_ver, has_hud_phase, has_canvas
        m = {k.lower(): v for k, v in attrs}
        if 'data-rm-tab' in m:
            tabs.append(m)
        if 'data-rm-panel' in m:
            panels.append(m)
        if 'data-rm-hud-version' in m:
            has_hud_ver = True
        if 'data-rm-hud-phase' in m:
            has_hud_phase = True
        if tag == 'canvas':
            has_canvas = True
        if tag == 'script' and (m.get('src') or '').startswith('/js/roadmap-sim.min.'):
            scripts.append(m)

with open(path, 'r', encoding='utf-8') as fh:
    P().feed(fh.read())

print(json.dumps({
    'tabs': tabs, 'panels': panels, 'scripts': scripts,
    'hasHudVer': has_hud_ver, 'hasHudPhase': has_hud_phase, 'hasCanvas': has_canvas,
}))
`;
  const r = JSON.parse(runPython(['-c', py, join(PUBLIC, 'roadmap/index.html'), PUBLIC]));
  assert.ok(r.tabs.length >= 4, 'expected roadmap tabs');
  assert.equal(r.tabs.length, r.panels.length, 'each roadmap tab matches one panel');
  const selectedTabs = r.tabs.filter((t) => t['aria-selected'] === 'true');
  assert.equal(selectedTabs.length, 1, 'exactly one roadmap tab is selected by default');
  const panelById = new Map(r.panels.map((p) => [p['data-rm-panel'], p]));
  for (const t of r.tabs) {
    const id = t['data-rm-tab'];
    const p = panelById.get(id);
    assert.ok(p, `missing panel for tab ${id}`);
    assert.equal(t['aria-controls'], p.id, `aria-controls mismatch for ${id}`);
    assert.equal(p['aria-labelledby'], t.id, `aria-labelledby mismatch for ${id}`);
    const isHidden = Object.hasOwn(p, 'hidden');
    assert.equal(isHidden, t['aria-selected'] !== 'true', `hidden state mismatch for panel ${id}`);
  }
  assert.ok(r.hasHudVer && r.hasHudPhase && r.hasCanvas, 'roadmap HUD and canvas must exist');
  assert.equal(r.scripts.length, 1, 'expected one roadmap-sim script tag');
  assert.ok(!Object.hasOwn(r.scripts[0], 'defer'), 'roadmap-sim must execute without defer');
  assert.ok(!Object.hasOwn(r.scripts[0], 'async'), 'roadmap-sim must execute without async');
  assert.notEqual(r.scripts[0].type, 'module', 'roadmap-sim must execute synchronously (not module)');
  assert.ok(existsSync(join(PUBLIC, r.scripts[0].src.replace(/^\//, ''))), `missing ${r.scripts[0].src}`);
});

test('compiled CSS omits cross-document view transitions and active font-weight shifts', () => {
  const cssFiles = walkFiles(join(PUBLIC, 'css'), (f) => f.endsWith('.css'));
  const css = readFileSync(cssFiles[0], 'utf8');
  assert.ok(!css.includes('@view-transition'), 'cross-document @view-transition must be removed');
  const groups = [
    ['.nav-link[aria-current=page]', '.nav-link[aria-current="page"]'],
    ['.sidebar-link[aria-current=page]', '.sidebar-link[aria-current="page"]'],
    ['.db-opt.is-active'],
    ['.install-tab[aria-selected=true]', '.install-tab[aria-selected="true"]'],
    ['.code-group-tab[aria-selected=true]', '.code-group-tab[aria-selected="true"]'],
    ['.pin-tab[aria-selected=true]', '.pin-tab[aria-selected="true"]'],
    ['.rm-step[aria-selected=true]', '.rm-step[aria-selected="true"]'],
  ];
  for (const variants of groups) {
    let matches = 0;
    for (const sel of variants) {
      let from = 0;
      let idx;
      while ((idx = css.indexOf(sel, from)) >= 0) {
        matches += 1;
        const openBrace = css.indexOf('{', idx);
        const end = css.indexOf('}', openBrace);
        assert.ok(openBrace > idx && end > openBrace, `unclosed rule for ${sel}`);
        const block = css.slice(openBrace, end);
        assert.ok(!block.includes('font-weight'), `active selector ${sel} must not change font-weight: ${block}`);
        from = end + 1;
      }
    }
    assert.ok(matches >= 1, `expected at least 1 rule matching ${variants.join(' or ')}`);
  }
});

test('header, mobile nav, and footer use fixed shell-wide width and preload condensed font', () => {
  const py = `
import json, os, sys
from html.parser import HTMLParser

root = sys.argv[1]
headers = 0
footers = 0
errors = []
preloads = set()

class ChromeParser(HTMLParser):
    def __init__(self, rel):
        super().__init__()
        self.rel = rel
    def handle_starttag(self, tag, attrs):
        global headers, footers
        attr_map = dict(attrs)
        classes = set((attr_map.get('class') or '').split())
        if tag == 'header' and 'site-header' in classes:
            headers += 1
        if tag == 'footer' and 'site-footer' in classes:
            footers += 1
        for target in ('header-inner', 'mobile-nav-inner', 'footer-inner'):
            if target in classes:
                if 'shell-wide' not in classes or 'shell-docs' in classes or 'shell-narrow' in classes:
                    errors.append(f"{self.rel}: .{target} has invalid classes {sorted(classes)}")
        if self.rel == 'index.html' and tag == 'link' and attr_map.get('rel') == 'preload' and attr_map.get('as') == 'font':
            href = attr_map.get('href')
            if href:
                preloads.add(href)

for dirpath, _, filenames in os.walk(root):
    for name in sorted(filenames):
        if not name.endswith('.html'):
            continue
        full = os.path.join(dirpath, name)
        rel = os.path.relpath(full, root).replace(os.sep, '/')
        with open(full, 'r', encoding='utf-8') as fh:
            ChromeParser(rel).feed(fh.read())

print(json.dumps({'headers': headers, 'footers': footers, 'errors': errors, 'preloads': sorted(preloads)}))
`;
  const raw = runPython(['-c', py, PUBLIC]);
  const result = JSON.parse(raw);
  assert.ok(result.headers >= 40, `expected at least 40 site-header elements, found ${result.headers}`);
  assert.ok(result.footers >= 40, `expected at least 40 site-footer elements, found ${result.footers}`);
  assert.deepEqual(result.errors, [], `shell width mismatches:\n${result.errors.join('\n')}`);
  assert.ok(result.preloads.includes('/fonts/openmono-kinky-400.woff2'), 'missing openmono-kinky-400 preload');
  assert.ok(result.preloads.includes('/fonts/openmono-cond-500.woff2'), 'missing openmono-cond-500 preload');
});
