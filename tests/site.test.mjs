import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { test } from 'node:test';

const PUBLIC = resolve('public');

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
  for (const loc of ['ru', 'es', 'zh', 'pl']) {
    assert.match(read(`${loc}/index.html`), /url=\//i);
  }
  assert.match(read('docs/index.html'), /\/docs\/intro\//i);
});

test('banned remnants (Buhta, GA, legacy themes, IBM Plex Sans, FrankenPHP on home/docs) are absent', () => {
  const htmlFiles = walkFiles(PUBLIC, (f) => f.endsWith('.html'));
  assert.ok(htmlFiles.length >= 40);
  const globalBanned = ['buhta', 'googletagmanager', 'gtag', 'rapira-theme', 'tokyo-night', 'catppuccin', 'ibm-plex-sans'];
  for (const file of htmlFiles) {
    const lower = readFileSync(file, 'utf8').toLowerCase();
    for (const token of globalBanned) {
      assert.ok(!lower.includes(token), `found banned token "${token}" in ${file}`);
    }
    if (file === join(PUBLIC, 'index.html') || file.startsWith(join(PUBLIC, 'docs') + '/')) {
      assert.ok(!lower.includes('frankenphp'), `found frankenphp in ${file}`);
    }
    if (file === join(PUBLIC, 'index.html') || file.startsWith(join(PUBLIC, 'blog') + '/')) {
      assert.ok(!lower.includes('blog-cover'), `found blog-cover in ${file}`);
    }
  }
});

test('figure-study blocks contain zero inline SVG and zero inline style attributes', () => {
  const htmlFiles = walkFiles(PUBLIC, (f) => f.endsWith('.html'));
  let figureCount = 0;
  for (const file of htmlFiles) {
    const html = readFileSync(file, 'utf8');
    let idx = 0;
    while ((idx = html.indexOf('<figure ', idx)) >= 0) {
      const end = html.indexOf('</figure>', idx);
      assert.ok(end > idx, `unclosed <figure> in ${file}`);
      const block = html.slice(idx, end + 9);
      if (block.includes('figure-study')) {
        figureCount += 1;
        assert.ok(!block.toLowerCase().includes('<svg'), `inline <svg> found in figure-study in ${file}`);
        assert.ok(!/\sstyle\s*=/i.test(block), `inline style= found in figure-study in ${file}`);
      }
      idx = end + 9;
    }
  }
  assert.ok(figureCount >= 8, `expected at least 8 figure-study blocks, found ${figureCount}`);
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
    execFileSync('python3', ['-c', 'import sys, xml.etree.ElementTree as ET; ET.parse(sys.argv[1])', full]);
  }
  assert.ok(read('feed.xml').includes('<category>'), 'feed.xml must include <category> tags');
});

test('homepage embeds server-load, mode-lanes, bench-telemetry, GCP workloads, and synchronous home-sim script', () => {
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
  assert.match(home, /<script src="?\/js\/home-sim\.min\.[a-f0-9]+\.js"?[^>]*><\/script>/);
  assert.ok(!/<script src="?\/js\/home-sim\.min\.[a-f0-9]+\.js"?[^>]*\bdefer\b/.test(home), 'home-sim must execute without defer');
});

test('roadmap embeds compact builder canvas switcher and synchronous roadmap-sim script', () => {
  const roadmap = read('roadmap/index.html');
  assert.ok(roadmap.includes('data-sim="roadmap-builders"') || roadmap.includes('data-sim=roadmap-builders'));
  assert.ok(roadmap.includes('data-rm-tab='));
  assert.match(roadmap, /<script src="?\/js\/roadmap-sim\.min\.[a-f0-9]+\.js"?[^>]*><\/script>/);
  assert.ok(!/<script src="?\/js\/roadmap-sim\.min\.[a-f0-9]+\.js"?[^>]*\bdefer\b/.test(roadmap), 'roadmap-sim must execute without defer');
});

test('compiled CSS omits cross-document view transitions and active font-weight shifts', () => {
  const cssFiles = walkFiles(join(PUBLIC, 'css'), (f) => f.endsWith('.css'));
  const css = readFileSync(cssFiles[0], 'utf8');
  assert.ok(!css.includes('@view-transition'), 'cross-document @view-transition must be removed');
  for (const sel of [
    '.nav-link[aria-current=page]',
    '.nav-link[aria-current="page"]',
    '.sidebar-link[aria-current=page]',
    '.sidebar-link[aria-current="page"]',
    '.db-opt.is-active',
  ]) {
    const idx = css.indexOf(sel);
    if (idx < 0) continue;
    const end = css.indexOf('}', idx);
    const block = css.slice(idx, end);
    assert.ok(!block.includes('font-weight'), `active selector ${sel} must not change font-weight: ${block}`);
  }
});
