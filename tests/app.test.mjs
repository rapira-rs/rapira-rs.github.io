import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';

const HEAD_HTML = readFileSync(new URL('../layouts/partials/head.html', import.meta.url), 'utf8');
const APP_JS = readFileSync(new URL('../assets/js/app.js', import.meta.url), 'utf8');
const DOWNLOAD_JS = readFileSync(new URL('../assets/js/download.js', import.meta.url), 'utf8');
const HOME_SIM_JS = readFileSync(new URL('../assets/js/home-sim.js', import.meta.url), 'utf8');
const ROADMAP_SIM_JS = readFileSync(new URL('../assets/js/roadmap-sim.js', import.meta.url), 'utf8');

function extractInlineThemeScript() {
  const m = HEAD_HTML.match(/<script>([\s\S]*?)<\/script>/);
  assert.ok(m, 'inline theme script must exist in head.html');
  return m[1];
}

function createFakeElement(tag, attrs = {}) {
  const listeners = new Map();
  const children = [];
  const classSet = new Set((attrs.class || '').split(/\s+/).filter(Boolean));
  const dataset = {};
  for (const [k, v] of Object.entries(attrs)) {
    if (k.startsWith('data-')) {
      const camel = k.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
      dataset[camel] = String(v);
    }
  }
  const el = {
    tagName: tag.toUpperCase(),
    attributes: new Map(Object.entries(attrs).map(([k, v]) => [k, String(v)])),
    dataset,
    children,
    parentNode: null,
    hidden: Object.hasOwn(attrs, 'hidden'),
    textContent: attrs.textContent || '',
    innerHTML: '',
    value: attrs.value || '',
    isContentEditable: Boolean(attrs.contentEditable),
    open: false,
    classList: {
      add(...cs) { cs.forEach((c) => classSet.add(c)); },
      remove(...cs) { cs.forEach((c) => classSet.delete(c)); },
      toggle(c, force) {
        if (force === undefined) {
          if (classSet.has(c)) { classSet.delete(c); return false; }
          classSet.add(c); return true;
        }
        if (force) classSet.add(c); else classSet.delete(c);
        return Boolean(force);
      },
      contains(c) { return classSet.has(c); },
    },
    setAttribute(k, v) {
      this.attributes.set(k, String(v));
      if (k === 'hidden') this.hidden = true;
      if (k === 'id') this.id = String(v);
      if (k.startsWith('data-')) {
        const camel = k.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
        dataset[camel] = String(v);
      }
      if (k === 'class') {
        classSet.clear();
        String(v).split(/\s+/).filter(Boolean).forEach((c) => classSet.add(c));
      }
    },
    set className(v) {
      classSet.clear();
      String(v || '').split(/\s+/).filter(Boolean).forEach((c) => classSet.add(c));
    },
    get className() { return Array.from(classSet).join(' '); },
    getAttribute(k) {
      if (this.attributes.has(k)) return this.attributes.get(k);
      if (k === 'href' && this.href !== undefined) return String(this.href);
      return null;
    },
    hasAttribute(k) { return this.attributes.has(k); },
    append(...nodes) {
      for (const n of nodes) {
        if (typeof n === 'string') {
          this.textContent += n;
        } else if (n && n.nodeType === 3) {
          this.textContent += n.textContent;
        } else if (n) {
          this.appendChild(n);
        }
      }
    },
    removeAttribute(k) {
      this.attributes.delete(k);
      if (k === 'hidden') this.hidden = false;
    },
    appendChild(child) {
      if (child.isFragment) {
        for (const c of child.children.slice()) {
          this.appendChild(c);
        }
        return child;
      }
      child.parentNode = this;
      children.push(child);
      return child;
    },
    replaceChildren(...nodes) {
      children.length = 0;
      for (const n of nodes) this.appendChild(n);
    },
    remove() {
      if (!this.parentNode) return;
      const idx = this.parentNode.children.indexOf(this);
      if (idx >= 0) this.parentNode.children.splice(idx, 1);
      this.parentNode = null;
    },
    contains(other) {
      let cur = other;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentNode;
      }
      return false;
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const list = listeners.get(type);
      if (!list) return;
      const idx = list.indexOf(fn);
      if (idx >= 0) list.splice(idx, 1);
    },
    dispatchEvent(event) {
      event.target = event.target || this;
      event.currentTarget = this;
      if (event.defaultPrevented === undefined) event.defaultPrevented = false;
      event.preventDefault = () => { event.defaultPrevented = true; };
      event.stopPropagation = () => { event._stopped = true; };
      let cur = this;
      while (cur) {
        event.currentTarget = cur;
        const list = cur._listeners?.get(event.type) || [];
        for (const fn of list.slice()) {
          fn(event);
        }
        if (event._stopped || event.bubbles === false) break;
        if (!cur.parentNode && cur._doc && cur !== cur._doc) {
          cur = cur._doc;
          continue;
        }
        cur = cur.parentNode;
      }
      return !event.defaultPrevented;
    },
    _listeners: listeners,
    matches(sel) {
      let rest = sel.trim();
      const attrMatch = rest.match(/\[([a-z-]+)(?:="([^"]*)")?\]/i);
      if (attrMatch) {
        if (!this.attributes.has(attrMatch[1])) return false;
        if (attrMatch[2] !== undefined && this.attributes.get(attrMatch[1]) !== attrMatch[2]) return false;
        rest = rest.replace(attrMatch[0], '');
      }
      if (!rest) return true;
      if (rest.startsWith('#')) return this.id === rest.slice(1);
      if (rest.startsWith('.')) return this.classList.contains(rest.slice(1));
      return this.tagName === rest.toUpperCase();
    },
    closest(sel) {
      const parts = sel.split(',').map((s) => s.trim()).filter(Boolean);
      let cur = this;
      while (cur) {
        if (parts.some((p) => cur.matches(p))) return cur;
        cur = cur.parentNode;
      }
      return null;
    },
    querySelectorAll(sel) {
      const parts = sel.split(',').map((s) => s.trim()).filter(Boolean);
      const out = [];
      const walk = (node) => {
        for (const c of node.children) {
          if (parts.some((p) => c.matches(p))) out.push(c);
          walk(c);
        }
      };
      walk(this);
      return out;
    },
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; },
    getBoundingClientRect() {
      return this._rect || { left: 100, top: 100, right: 200, bottom: 200, width: 100, height: 100 };
    },
    focus() { if (this._doc) this._doc.activeElement = this; },
    click() { this.dispatchEvent({ type: 'click', bubbles: true }); },
    animate(keyframes, opts) {
      const anim = { keyframes, opts, cancelled: false, cancel() { this.cancelled = true; } };
      this._animations = this._animations || [];
      this._animations.push(anim);
      return anim;
    },
    showModal() { this.open = true; },
    close() {
      this.open = false;
      this.dispatchEvent({ type: 'close', bubbles: false });
    },
  };
  if (attrs.id) el.id = attrs.id;
  return el;
}

function createHarness({
  stored = {},
  throwingStorage = false,
  darkOS = false,
  reducedMotion = false,
  hasMatchMedia = true,
  hasAudio = true,
  hasViewTransition = true,
  hasClosedBy = true,
  clipboardReject = false,
  userAgent = 'Mozilla/5.0 (X11; Linux x86_64)',
} = {}) {
  const storageMap = new Map(Object.entries(stored));
  const localStorage = {
    getItem(k) {
      if (throwingStorage) throw new Error('blocked');
      return storageMap.has(k) ? storageMap.get(k) : null;
    },
    setItem(k, v) {
      if (throwingStorage) throw new Error('blocked');
      storageMap.set(k, String(v));
    },
    removeItem(k) {
      if (throwingStorage) throw new Error('blocked');
      storageMap.delete(k);
    },
  };

  let now = 1000;
  let timerId = 1;
  const timers = new Map();
  const intervals = new Map();
  const windowListeners = new Map();
  const mediaListeners = new Map();
  const observers = [];
  const audioEvents = [];
  const vtRuns = [];
  const clipboardWrites = [];
  let audioCtxInstance = null;

  const root = createFakeElement('html', { 'data-theme': 'light' });
  const head = createFakeElement('head');
  const body = createFakeElement('body');
  root.appendChild(head);
  root.appendChild(body);
  const metaColorScheme = createFakeElement('meta', { name: 'color-scheme', content: 'light dark' });
  Object.defineProperty(metaColorScheme, 'content', {
    get() { return this.getAttribute('content'); },
    set(v) { this.setAttribute('content', v); },
  });
  head.appendChild(metaColorScheme);

  const liveStatus = createFakeElement('span', { id: 'live-status' });
  const themeBtn = createFakeElement('button', { type: 'button', 'data-action': 'toggle-theme', 'data-sfx': 'none' });
  const soundBtn = createFakeElement('button', { type: 'button', 'data-action': 'toggle-sound', 'aria-pressed': 'false', 'data-sfx': 'none' });
  const openSearchBtn = createFakeElement('button', { type: 'button', 'data-action': 'open-search' });
  const closeSearchBtn = createFakeElement('button', { type: 'button', 'data-action': 'close-search' });
  const searchDialog = createFakeElement('dialog', { id: 'search-modal', closedby: 'any' });
  searchDialog._rect = { left: 200, top: 100, right: 600, bottom: 400, width: 400, height: 300 };
  const searchForm = createFakeElement('form', { class: 'search-form', role: 'search' });
  const searchInput = createFakeElement('input', {
    id: 'search-input', type: 'text', enterkeyhint: 'search',
    role: 'combobox', 'aria-autocomplete': 'list', 'aria-expanded': 'false', 'aria-controls': 'search-results',
  });
  const searchStatus = createFakeElement('p', { id: 'search-status' });
  const searchResults = createFakeElement('ul', { id: 'search-results' });
  searchForm.appendChild(searchInput);
  searchDialog.appendChild(closeSearchBtn);
  searchDialog.appendChild(searchForm);
  searchDialog.appendChild(searchStatus);
  searchDialog.appendChild(searchResults);
  body.appendChild(liveStatus);
  body.appendChild(themeBtn);
  body.appendChild(soundBtn);
  body.appendChild(openSearchBtn);
  body.appendChild(searchDialog);

  const doc = {
    documentElement: root,
    head,
    body,
    hidden: false,
    activeElement: body,
    _listeners: new Map(),
    createElement(tag) {
      const el = createFakeElement(tag);
      el._doc = doc;
      return el;
    },
    createDocumentFragment() {
      return { isFragment: true, children: [], appendChild(c) { this.children.push(c); return c; } };
    },
    createTextNode(text) {
      return { nodeType: 3, textContent: String(text) };
    },
    getElementById(id) { return root.querySelector(`#${id}`); },
    querySelector(sel) { return root.querySelector(sel); },
    querySelectorAll(sel) { return root.querySelectorAll(sel); },
    addEventListener(type, fn) {
      if (!this._listeners.has(type)) this._listeners.set(type, []);
      this._listeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const list = this._listeners.get(type);
      if (!list) return;
      const idx = list.indexOf(fn);
      if (idx >= 0) list.splice(idx, 1);
    },
    dispatchEvent(event) {
      event.target = event.target || doc;
      event.preventDefault = () => { event.defaultPrevented = true; };
      const list = this._listeners.get(event.type) || [];
      for (const fn of list.slice()) fn(event);
    },
  };
  root._doc = doc;
  head._doc = doc;
  body._doc = doc;
  searchInput._doc = doc;

  const makeMql = (query) => {
    const mql = {
      media: query,
      matches: query.includes('dark') ? darkOS : (query.includes('reduced-motion') ? reducedMotion : false),
      addEventListener(type, fn) {
        if (!mediaListeners.has(query)) mediaListeners.set(query, []);
        mediaListeners.get(query).push(fn);
      },
      removeEventListener() {},
    };
    return mql;
  };

  class FakeAudioContext {
    constructor() {
      this.state = 'suspended';
      this.currentTime = 0;
      this.sampleRate = 48000;
      this.destination = {};
      audioCtxInstance = this;
    }
    resume() { this.state = 'running'; return Promise.resolve(); }
    createGain() {
      return {
        gain: { value: 0, setValueAtTime(v) { this.value = v; }, exponentialRampToValueAtTime() {} },
        connect() {},
      };
    }
    createDynamicsCompressor() {
      return {
        threshold: { value: 0 }, knee: { value: 0 }, ratio: { value: 0 },
        attack: { value: 0 }, release: { value: 0 }, connect() {},
      };
    }
    createBuffer(ch, len) {
      return { getChannelData() { return new Float32Array(len); } };
    }
    createBufferSource() {
      return {
        buffer: null, connect() {}, start() { audioEvents.push({ type: 'noise' }); }, stop() {},
      };
    }
    createBiquadFilter() {
      return { type: '', frequency: { value: 0 }, Q: { value: 0 }, connect() {} };
    }
    createOscillator() {
      const ev = { type: 'osc', freqs: [] };
      return {
        type: 'sine',
        frequency: {
          setValueAtTime(v) { ev.freqs.push(v); },
          exponentialRampToValueAtTime(v) { ev.freqs.push(v); },
        },
        connect() {},
        start() { audioEvents.push(ev); },
        stop() {},
      };
    }
  }

  class FakeIntersectionObserver {
    constructor(cb) {
      this.cb = cb;
      this.observed = [];
      observers.push(this);
    }
    observe(el) { this.observed.push(el); }
    disconnect() {}
    trigger(el, isIntersecting) {
      this.cb([{ target: el, isIntersecting }]);
    }
  }

  function FakeHTMLDialogElement() {}
  if (hasClosedBy) FakeHTMLDialogElement.prototype.closedBy = '';

  const win = {
    document: doc,
    localStorage,
    innerWidth: 1000,
    innerHeight: 800,
    navigator: {
      userAgent,
      clipboard: {
        writeText(text) {
          clipboardWrites.push(text);
          return clipboardReject ? Promise.reject(new Error('denied')) : Promise.resolve();
        },
      },
    },
    Element: Object,
    HTMLDialogElement: FakeHTMLDialogElement,
    IntersectionObserver: FakeIntersectionObserver,
    matchMedia: hasMatchMedia ? makeMql : undefined,
    AudioContext: hasAudio ? FakeAudioContext : undefined,
    performance: { now: () => now },
    setTimeout(fn, ms) {
      const id = timerId++;
      timers.set(id, { fn, ms });
      return id;
    },
    clearTimeout(id) { timers.delete(id); },
    setInterval(fn, ms) {
      const id = timerId++;
      intervals.set(id, { fn, ms });
      return id;
    },
    clearInterval(id) { intervals.delete(id); },
    addEventListener(type, fn) {
      if (!windowListeners.has(type)) windowListeners.set(type, []);
      windowListeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const list = windowListeners.get(type);
      if (!list) return;
      const idx = list.indexOf(fn);
      if (idx >= 0) list.splice(idx, 1);
    },
    dispatchEvent(event) {
      const list = windowListeners.get(event.type) || [];
      for (const fn of list.slice()) fn(event);
    },
    startViewTransition: undefined,
  };
  win.window = win;
  win.Element = createFakeElement('div').constructor;
  // Make instanceof Element work for our fake elements
  const FakeElement = function FakeElement() {};
  Object.setPrototypeOf(root, FakeElement.prototype);
  const attachProto = (node) => {
    Object.setPrototypeOf(node, FakeElement.prototype);
    for (const c of node.children || []) attachProto(c);
  };
  attachProto(root);
  win.Element = FakeElement;
  const origCreate = doc.createElement.bind(doc);
  doc.createElement = (tag) => {
    const el = origCreate(tag);
    Object.setPrototypeOf(el, FakeElement.prototype);
    return el;
  };

  if (hasViewTransition) {
    doc.startViewTransition = (cb) => {
      cb();
      let resolveReady;
      let resolveFinished;
      const ready = new Promise((r) => { resolveReady = r; });
      const finished = new Promise((r) => { resolveFinished = r; });
      const run = { ready, finished, resolveReady, resolveFinished };
      vtRuns.push(run);
      return run;
    };
  }

  return {
    win, doc, root, body, metaColorScheme, liveStatus, themeBtn, soundBtn,
    openSearchBtn, closeSearchBtn, searchDialog, searchForm, searchInput, searchStatus, searchResults,
    storageMap, timers, intervals, observers, audioEvents, vtRuns, clipboardWrites,
    windowListeners, mediaListeners,
    advanceTime(ms) { now += ms; },
    flushTimers() {
      for (const [id, t] of Array.from(timers.entries())) {
        timers.delete(id);
        t.fn();
      }
    },
    runIntervals() {
      for (const t of Array.from(intervals.values())) t.fn();
    },
    triggerMedia(query, matches) {
      for (const fn of mediaListeners.get(query) || []) fn({ matches, media: query });
    },
    getAudioCtx() { return audioCtxInstance; },
    attachElementProto(el) { attachProto(el); },
    run(code) { vm.runInNewContext(code, win); },
  };
}

test('inline theme init handles storage, stale key, errors, and matchMedia', () => {
  const script = extractInlineThemeScript();
  const cases = [
    { name: 'unset dark OS', stored: {}, darkOS: true, expected: 'dark' },
    { name: 'unset light OS', stored: {}, darkOS: false, expected: 'light' },
    { name: 'stored light overrides dark OS', stored: { 'rapira-v2-theme': 'light' }, darkOS: true, expected: 'light' },
    { name: 'stored dark overrides light OS', stored: { 'rapira-v2-theme': 'dark' }, darkOS: false, expected: 'dark' },
    { name: 'stale rapira-theme ignored', stored: { 'rapira-theme': 'tokyo-night' }, darkOS: false, expected: 'light' },
    { name: 'throwing storage dark OS', throwingStorage: true, darkOS: true, expected: 'dark' },
    { name: 'throwing storage light OS', throwingStorage: true, darkOS: false, expected: 'light' },
    { name: 'missing matchMedia defaults light', stored: {}, hasMatchMedia: false, expected: 'light' },
  ];
  for (const tc of cases) {
    const h = createHarness(tc);
    h.run(script);
    assert.equal(h.root.dataset.theme, tc.expected, tc.name);
    assert.equal(h.metaColorScheme.getAttribute('content'), tc.expected, tc.name);
  }
});

test('theme toggle is silent, syncs storage/meta/cross-tab, and guards overlapping View Transitions', async () => {
  const h = createHarness({ stored: { 'rapira-sfx': 'on' }, darkOS: false, hasViewTransition: true });
  h.run(extractInlineThemeScript());
  h.run(APP_JS);

  // First click with pointer coords
  h.themeBtn.dispatchEvent({ type: 'click', bubbles: true, detail: 1, clientX: 50, clientY: 60 });
  assert.equal(h.root.dataset.theme, 'dark');
  assert.equal(h.metaColorScheme.getAttribute('content'), 'dark');
  assert.equal(h.storageMap.get('rapira-v2-theme'), 'dark');
  assert.equal(h.audioEvents.length, 0, 'theme toggle must stay silent');
  assert.ok('themeWash' in h.root.dataset);

  // Rapid second click before first transition finishes (keyboard origin)
  h.themeBtn.dispatchEvent({ type: 'click', bubbles: true, detail: 0 });
  assert.equal(h.root.dataset.theme, 'light');
  assert.equal(h.vtRuns.length, 2);

  // Resolving stale first transition must not animate or clear themeWash
  h.vtRuns[0].resolveReady();
  await Promise.resolve();
  assert.equal((h.root._animations || []).length, 0, 'stale vt.ready must not animate');
  h.vtRuns[0].resolveFinished();
  await Promise.resolve();
  await Promise.resolve();
  assert.ok('themeWash' in h.root.dataset, 'stale vt.finished must not clear themeWash');

  // Latest transition animates and cleans up
  h.vtRuns[1].resolveReady();
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(h.root._animations.length, 1);
  assert.match(h.root._animations[0].keyframes.clipPath[0], /circle\(0px at 150px 150px\)/);
  h.vtRuns[1].resolveFinished();
  await Promise.resolve();
  await Promise.resolve();
  assert.ok(!('themeWash' in h.root.dataset), 'latest vt.finished clears themeWash');

  // OS change ignored while stored override exists
  h.triggerMedia('(prefers-color-scheme: dark)', true);
  assert.equal(h.root.dataset.theme, 'light');

  // Cross-tab storage sync updates theme
  h.storageMap.set('rapira-v2-theme', 'dark');
  h.win.dispatchEvent({ type: 'storage', key: 'rapira-v2-theme', newValue: 'dark' });
  assert.equal(h.root.dataset.theme, 'dark');
});

test('SFX defaults to off, honors stored opt-in, and enforces cooldown, opt-out, and unlock cleanup', () => {
  const initCases = [
    { name: 'unset storage with motion enabled', stored: {}, reducedMotion: false, expected: false },
    { name: 'unset storage with reduced motion', stored: {}, reducedMotion: true, expected: false },
    { name: 'stored off', stored: { 'rapira-sfx': 'off' }, reducedMotion: false, expected: false },
    { name: 'invalid stored value', stored: { 'rapira-sfx': 'loud' }, reducedMotion: false, expected: false },
    { name: 'throwing storage', throwingStorage: true, reducedMotion: false, expected: false },
    { name: 'stored on with motion enabled', stored: { 'rapira-sfx': 'on' }, reducedMotion: false, expected: true },
    { name: 'stored on overrides reduced motion', stored: { 'rapira-sfx': 'on' }, reducedMotion: true, expected: true },
  ];
  for (const tc of initCases) {
    const h = createHarness(tc);
    h.run(APP_JS);
    assert.equal(h.soundBtn.getAttribute('aria-pressed'), tc.expected ? 'true' : 'false', tc.name);
    assert.equal(
      h.soundBtn.getAttribute('aria-label'),
      tc.expected ? 'Mute sound effects' : 'Enable sound effects',
      tc.name,
    );
    assert.equal(h.getAudioCtx(), null, `${tc.name}: AudioContext must be lazy`);
    const unlockCount = (h.doc._listeners.get('pointerdown') || []).length;
    assert.equal(unlockCount > 0, tc.expected, `${tc.name}: unlock listener state`);
  }

  // Default off keeps AudioContext uncreated and interactions silent until toggled on
  const hDefault = createHarness({ reducedMotion: false });
  hDefault.run(APP_JS);
  const defaultLink = hDefault.doc.createElement('a');
  hDefault.body.appendChild(defaultLink);
  hDefault.doc.dispatchEvent({ type: 'pointerdown' });
  defaultLink.dispatchEvent({ type: 'click', bubbles: true });
  assert.equal(hDefault.getAudioCtx(), null, 'default off must not create AudioContext');
  assert.equal(hDefault.audioEvents.length, 0, 'default off must not emit audio events');

  // Toggling sound on persists 'on', unlocks AudioContext, and plays release cue
  hDefault.soundBtn.dispatchEvent({ type: 'click', bubbles: true });
  assert.equal(hDefault.soundBtn.getAttribute('aria-pressed'), 'true');
  assert.equal(hDefault.storageMap.get('rapira-sfx'), 'on');
  assert.equal(hDefault.getAudioCtx().state, 'running');
  assert.ok(hDefault.audioEvents.length > 0, 'enabling sound plays confirmation cue');

  // Stored opt-in unlocks on first pointerdown and cleans up unlock listeners
  const h = createHarness({ stored: { 'rapira-sfx': 'on' }, reducedMotion: false });
  h.run(APP_JS);
  const before = (h.doc._listeners.get('pointerdown') || []).length;
  assert.ok(before >= 1);
  h.doc.dispatchEvent({ type: 'pointerdown' });
  assert.equal(h.getAudioCtx().state, 'running');
  assert.equal((h.doc._listeners.get('pointerdown') || []).length, 0, 'unlock listeners removed once running');

  // Tick cooldown (45ms)
  const link = h.doc.createElement('a');
  h.body.appendChild(link);
  link.dispatchEvent({ type: 'click', bubbles: true });
  const count1 = h.audioEvents.length;
  assert.ok(count1 > 0);
  h.advanceTime(40);
  link.dispatchEvent({ type: 'click', bubbles: true });
  assert.equal(h.audioEvents.length, count1, 'cooldown suppresses rapid tick');
  h.advanceTime(10);
  link.dispatchEvent({ type: 'click', bubbles: true });
  assert.ok(h.audioEvents.length > count1);

  // data-sfx="none" opts out
  const silentBtn = h.doc.createElement('button');
  silentBtn.setAttribute('data-sfx', 'none');
  h.body.appendChild(silentBtn);
  const count2 = h.audioEvents.length;
  h.advanceTime(100);
  silentBtn.dispatchEvent({ type: 'click', bubbles: true });
  assert.equal(h.audioEvents.length, count2);

  // Mute persists and silences subsequent clicks
  h.soundBtn.dispatchEvent({ type: 'click', bubbles: true });
  assert.equal(h.soundBtn.getAttribute('aria-pressed'), 'false');
  assert.equal(h.storageMap.get('rapira-sfx'), 'off');
  h.advanceTime(100);
  link.dispatchEvent({ type: 'click', bubbles: true });
  assert.equal(h.audioEvents.length, count2, 'muted sound must not emit audio events');
});

test('figure controller handles visibility, focus containment, reduced motion, and arrow keys', () => {
  const h = createHarness({ reducedMotion: false });
  const fig = h.doc.createElement('figure');
  fig.setAttribute('data-figure', 'home-arch');
  fig.setAttribute('data-step', '1');
  const s1 = h.doc.createElement('button');
  s1.setAttribute('role', 'tab');
  s1.setAttribute('data-figure-step', '1');
  s1.setAttribute('aria-selected', 'true');
  s1.textContent = '1 Ingress';
  const s2 = h.doc.createElement('button');
  s2.setAttribute('role', 'tab');
  s2.setAttribute('data-figure-step', '2');
  s2.setAttribute('aria-selected', 'false');
  s2.textContent = '2 C ABI';
  const tablist = h.doc.createElement('div');
  tablist.setAttribute('role', 'tablist');
  tablist.appendChild(s1);
  tablist.appendChild(s2);
  fig.appendChild(tablist);
  h.body.appendChild(fig);

  const fig2 = h.doc.createElement('figure');
  fig2.setAttribute('data-figure', 'other');
  fig2.setAttribute('data-step', '1');
  const t1 = h.doc.createElement('button');
  t1.setAttribute('role', 'tab');
  t1.setAttribute('data-figure-step', '1');
  t1.setAttribute('aria-selected', 'true');
  const t2 = h.doc.createElement('button');
  t2.setAttribute('role', 'tab');
  t2.setAttribute('data-figure-step', '2');
  t2.setAttribute('aria-selected', 'false');
  const tl2 = h.doc.createElement('div');
  tl2.setAttribute('role', 'tablist');
  tl2.appendChild(t1);
  tl2.appendChild(t2);
  fig2.appendChild(tl2);
  h.body.appendChild(fig2);

  h.run(APP_JS);
  assert.equal(h.observers.length >= 1, true);

  // Off-screen: interval does not advance
  h.runIntervals();
  assert.equal(fig.dataset.step, '1');
  assert.equal(fig2.dataset.step, '1');

  // Become visible: advances to 2
  h.observers[0].trigger(fig, true);
  h.observers[0].trigger(fig2, true);
  h.runIntervals();
  assert.equal(fig.dataset.step, '2');
  assert.equal(fig2.dataset.step, '2');

  // document.hidden pauses advance
  h.doc.hidden = true;
  h.runIntervals();
  assert.equal(fig.dataset.step, '2');
  h.doc.hidden = false;

  // Focus inside pauses, focusout to sibling inside stays paused, focusout outside resumes
  fig.dispatchEvent({ type: 'focusin', bubbles: true });
  h.runIntervals();
  assert.equal(fig.dataset.step, '2');
  fig.dispatchEvent({ type: 'focusout', bubbles: true, relatedTarget: s1 });
  h.runIntervals();
  assert.equal(fig.dataset.step, '2');
  fig.dispatchEvent({ type: 'focusout', bubbles: true, relatedTarget: h.body });
  h.runIntervals();
  assert.equal(fig.dataset.step, '1');

  // ArrowRight keyboard navigation selects step 2 and pauses permanently
  s1.dispatchEvent({ type: 'keydown', key: 'ArrowRight', bubbles: true });
  assert.equal(fig.dataset.step, '2');
  assert.equal(fig.dataset.paused, 'true');
  assert.match(h.liveStatus.textContent, /2 C ABI/);

  // Dynamic reduced-motion change pauses the unpaused registered stepper fig2
  assert.notEqual(fig2.dataset.paused, 'true');
  const stepBeforeReduce = fig2.dataset.step;
  h.triggerMedia('(prefers-reduced-motion: reduce)', true);
  assert.equal(fig2.dataset.paused, 'true');
  h.runIntervals();
  assert.equal(fig2.dataset.step, stepBeforeReduce);
});

test('independent WeakMap copy timers do not collide across buttons', async () => {
  const h = createHarness();
  const b1 = h.doc.createElement('button');
  b1.setAttribute('data-copy-text', 'one');
  b1.setAttribute('data-label', 'Copy');
  b1.setAttribute('data-copied', 'Copied');
  b1.textContent = 'Copy';
  const b2 = h.doc.createElement('button');
  b2.setAttribute('data-copy-text', 'two');
  b2.setAttribute('data-label', 'Copy');
  b2.setAttribute('data-copied', 'Copied');
  b2.textContent = 'Copy';
  h.body.appendChild(b1);
  h.body.appendChild(b2);

  h.run(APP_JS);
  b1.dispatchEvent({ type: 'click', bubbles: true });
  b2.dispatchEvent({ type: 'click', bubbles: true });
  await Promise.resolve();
  await Promise.resolve();
  assert.deepEqual(h.clipboardWrites, ['one', 'two']);
  assert.equal(b1.textContent, 'Copied');
  assert.equal(b2.textContent, 'Copied');
  assert.equal(h.timers.size, 2, 'each button owns an independent timer');
  h.flushTimers();
  assert.equal(b1.textContent, 'Copy');
  assert.equal(b2.textContent, 'Copy');
});

test('search dialog supports /, Cmd+K, input guard, and Safari pointer fallback', () => {
  const h = createHarness({ hasClosedBy: false });
  h.run(APP_JS);

  // Typing / inside an input must not open search
  h.doc.activeElement = h.searchInput;
  h.doc.dispatchEvent({ type: 'keydown', key: '/', target: h.searchInput });
  assert.equal(h.searchDialog.open, false);

  // Typing / on body opens search
  h.doc.activeElement = h.body;
  h.doc.dispatchEvent({ type: 'keydown', key: '/', target: h.body });
  assert.equal(h.searchDialog.open, true);

  // Drag starting inside dialog and releasing outside must NOT close
  h.searchDialog.dispatchEvent({ type: 'pointerdown', clientX: 300, clientY: 200 });
  h.searchDialog.dispatchEvent({ type: 'pointerup', clientX: 50, clientY: 50 });
  assert.equal(h.searchDialog.open, true);

  // Pointerdown and pointerup both outside rect DO close dialog
  h.searchDialog.dispatchEvent({ type: 'pointerdown', clientX: 50, clientY: 50 });
  h.searchDialog.dispatchEvent({ type: 'pointerup', clientX: 50, clientY: 50 });
  assert.equal(h.searchDialog.open, false);

  // Cmd+K opens dialog
  h.doc.dispatchEvent({ type: 'keydown', key: 'k', metaKey: true, target: h.body });
  assert.equal(h.searchDialog.open, true);
});

test('download.js handles empty builds, OS detection, dev note, Windows nightly URL, and SHA-256 copy', async () => {
  // Empty builds fallback
  const hEmpty = createHarness();
  const rootEmpty = hEmpty.doc.createElement('div');
  rootEmpty.id = 'download-builds';
  const dataEmpty = hEmpty.doc.createElement('script');
  dataEmpty.id = 'rapira-releases-data';
  dataEmpty.textContent = JSON.stringify({ builds: [], nightly: [] });
  const labels = hEmpty.doc.createElement('script');
  labels.id = 'rapira-download-labels';
  labels.textContent = JSON.stringify({
    os: 'Operating system', arch: 'Architecture', php: 'PHP version', format: 'Format',
    download: 'Download Rapira', error: 'No release data', releases: 'Open GitHub Releases',
    nightly: 'Nightly', nightlyPage: 'Nightly page', copySha: 'Copy', copied: 'Copied',
  });
  hEmpty.body.appendChild(rootEmpty);
  hEmpty.body.appendChild(dataEmpty);
  hEmpty.body.appendChild(labels);
  hEmpty.run(DOWNLOAD_JS);
  assert.match(rootEmpty.children[0].textContent, /No release data/);

  // Full Windows matrix with nightly + SHA-256 copy + SFX
  const h = createHarness({
    stored: { 'rapira-sfx': 'on' },
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
  });
  const dbRoot = h.doc.createElement('div');
  dbRoot.id = 'download-builds';
  const tpl = h.doc.createElement('template');
  tpl.id = 'tpl-dev-note';
  const tplNote = h.doc.createElement('p');
  tplNote.textContent = 'Dev only';
  tpl.content = { cloneNode: () => tplNote };
  const dataEl = h.doc.createElement('script');
  dataEl.id = 'rapira-releases-data';
  dataEl.textContent = JSON.stringify({
    builds: [
      { version: '0.12.0', os: 'linux', arch: 'x86_64', php: '8.6', format: 'static.tar.gz', name: 'rapira-linux.tar.gz', url: 'https://example.com/linux', size: 1048576, sha256: 'aaa' },
      { version: '0.12.0', os: 'windows', arch: 'x86_64', php: '8.6', format: 'zip', name: 'rapira-win.zip', url: 'https://example.com/win', size: 2097152, sha256: 'deadbeef' },
    ],
    nightly: [
      { version: '0.12.0-nightly.abc', os: 'windows', arch: 'x86_64', php: '8.6', format: 'zip', name: 'rapira-win-nightly.zip', url: 'https://example.com/win-n', size: 2097152, sha256: 'beef' },
    ],
  });
  const lblEl = h.doc.createElement('script');
  lblEl.id = 'rapira-download-labels';
  lblEl.textContent = labels.textContent;
  h.body.appendChild(dbRoot);
  h.body.appendChild(tpl);
  h.body.appendChild(dataEl);
  h.body.appendChild(lblEl);

  const sfxPlayed = [];
  h.run(APP_JS);
  h.doc.dispatchEvent({ type: 'pointerdown' });
  h.win.rapiraSfx = { play(name) { sfxPlayed.push(name); } };
  h.run(DOWNLOAD_JS);

  const nightlyPageLink = dbRoot.querySelector('.db-nightly-page');
  assert.ok(nightlyPageLink);
  assert.match(nightlyPageLink.getAttribute('href'), /rapira-windows\/releases\/tag\/nightly/);

  const shaCopy = dbRoot.querySelector('[data-copy-text]');
  assert.ok(shaCopy, 'SHA-256 copy button must render');
  assert.equal(shaCopy.getAttribute('data-copy-text'), 'deadbeef');
  const beforeCopyAudio = h.audioEvents.length;
  shaCopy.click();
  await Promise.resolve();
  await Promise.resolve();
  assert.deepEqual(h.clipboardWrites, ['deadbeef']);
  assert.ok(h.audioEvents.length > beforeCopyAudio, 'SHA-256 copy triggers release SFX');

  // Clicking Linux radio emits toggle SFX
  const linuxBtn = dbRoot.querySelectorAll('.db-opt').find((b) => b.textContent === 'Linux');
  assert.ok(linuxBtn);
  linuxBtn.dispatchEvent({ type: 'click', bubbles: true });
  assert.ok(sfxPlayed.includes('toggle'), 'radio switch triggers toggle SFX');
});

function createCanvasStub(record) {
  const noop = () => {};
  const ctx = {
    fillStyle: '', strokeStyle: '', lineWidth: 1, globalAlpha: 1, font: '',
    save: noop, restore: noop, scale: noop, translate: noop, beginPath: noop, moveTo: noop,
    lineTo: noop, stroke: noop, strokeRect: noop, fillRect: noop, drawImage: noop, setLineDash: noop,
    fillText(t) { record.texts.push(t); },
  };
  return ctx;
}

test('home-sim.js toggles sapi/rapira, handles replay, respects reduced motion, reacts to theme change, and degrades without canvas 2d', () => {
  const record = { texts: [], rafCalls: 0, sfx: [], csReads: 0 };
  const h = createHarness({ reducedMotion: true });
  h.win.requestAnimationFrame = () => { record.rafCalls += 1; return 1; };
  h.win.getComputedStyle = () => {
    record.csReads += 1;
    return { getPropertyValue: () => '' };
  };
  h.win.rapiraSfx = { play(name) { record.sfx.push(name); } };

  const fig = h.doc.createElement('figure');
  fig.setAttribute('data-figure', 'server-load');
  fig.setAttribute('data-sim', 'server-load');
  fig.setAttribute('data-mode', 'sapi');
  const tabs = h.doc.createElement('div');
  tabs.setAttribute('role', 'tablist');
  const sapiBtn = h.doc.createElement('button');
  sapiBtn.setAttribute('data-sim-mode', 'sapi');
  sapiBtn.setAttribute('aria-selected', 'true');
  const rapiraBtn = h.doc.createElement('button');
  rapiraBtn.setAttribute('data-sim-mode', 'rapira');
  rapiraBtn.setAttribute('aria-selected', 'false');
  const replayBtn = h.doc.createElement('button');
  replayBtn.setAttribute('data-sim-replay', '');
  const canvas = h.doc.createElement('canvas');
  canvas.getContext = () => createCanvasStub(record);
  tabs.appendChild(sapiBtn);
  tabs.appendChild(rapiraBtn);
  fig.appendChild(tabs);
  fig.appendChild(replayBtn);
  fig.appendChild(canvas);
  h.body.appendChild(fig);

  h.run(HOME_SIM_JS);
  assert.equal(record.rafCalls, 0, 'reduced motion must not start requestAnimationFrame loop');
  assert.ok(record.texts.includes('PROXY / LB'), 'sapi mode shows PROXY / LB');
  assert.ok(!record.texts.includes('PROXY / IPC'), 'sapi mode omits PROXY / IPC');
  assert.ok(!record.texts.includes('DIRECT C ABI'), 'sapi mode omits DIRECT C ABI');

  // Toggle to rapira
  record.texts.length = 0;
  rapiraBtn.click();
  assert.equal(fig.dataset.mode, 'rapira');
  assert.equal(rapiraBtn.getAttribute('aria-selected'), 'true');
  assert.equal(sapiBtn.getAttribute('aria-selected'), 'false');
  assert.match(h.liveStatus.textContent, /Rapira/);
  assert.equal(record.sfx.at(-1), 'rise');
  assert.ok(record.texts.includes('PROXY / LB'), 'rapira mode shows PROXY / LB');
  assert.ok(!record.texts.includes('PROXY / IPC'), 'rapira mode omits PROXY / IPC');
  assert.ok(!record.texts.includes('DIRECT C ABI'), 'rapira mode omits DIRECT C ABI');

  // Toggle back to sapi
  sapiBtn.click();
  assert.equal(fig.dataset.mode, 'sapi');
  assert.equal(record.sfx.at(-1), 'drop');

  // Replay triggers toggle SFX
  replayBtn.click();
  assert.equal(record.sfx.at(-1), 'toggle');

  // Theme change re-reads computed tokens and redraws
  const beforeCs = record.csReads;
  h.win.dispatchEvent({ type: 'rapira:theme-change', detail: { theme: 'dark' } });
  assert.ok(record.csReads > beforeCs);

  // Missing 2D context degrades cleanly without throwing
  const hNoCtx = createHarness();
  const fig2 = hNoCtx.doc.createElement('figure');
  fig2.setAttribute('data-sim', 'server-load');
  const c2 = hNoCtx.doc.createElement('canvas');
  c2.getContext = () => null;
  fig2.appendChild(c2);
  hNoCtx.body.appendChild(fig2);
  assert.doesNotThrow(() => hNoCtx.run(HOME_SIM_JS));
});

test('home-sim.js resolves light-dark() tokens before assigning Canvas 2D colors', () => {
  const assignedColors = [];
  const noop = () => {};
  const ctx = {
    _fill: '', _stroke: '', lineWidth: 1, globalAlpha: 1, font: '',
    set fillStyle(v) { this._fill = v; assignedColors.push(String(v)); },
    get fillStyle() { return this._fill; },
    set strokeStyle(v) { this._stroke = v; assignedColors.push(String(v)); },
    get strokeStyle() { return this._stroke; },
    save: noop, restore: noop, scale: noop, beginPath: noop, moveTo: noop,
    lineTo: noop, stroke: noop, fillRect: noop, drawImage: noop, setLineDash: noop, fillText: noop,
  };
  const h = createHarness({ reducedMotion: true });
  h.root.dataset.theme = 'light';
  h.win.getComputedStyle = () => ({
    getPropertyValue(name) {
      if (name === '--bg-subtle') return 'light-dark(#dedcd6, #181714)';
      if (name === '--outline') return 'light-dark(rgba(20, 19, 17, 0.16), rgba(245, 243, 239, 0.16))';
      if (name === '--ink-strong') return 'light-dark(#141311, #f5f3ef)';
      if (name === '--bad') return 'light-dark(#b82924, #f2544b)';
      if (name === '--good') return 'light-dark(#1f7339, #5fd38d)';
      return '';
    },
  });
  const fig = h.doc.createElement('figure');
  fig.setAttribute('data-sim', 'server-load');
  fig.setAttribute('data-mode', 'sapi');
  const canvas = h.doc.createElement('canvas');
  canvas.getContext = () => ctx;
  fig.appendChild(canvas);
  h.body.appendChild(fig);

  h.run(HOME_SIM_JS);
  assert.ok(assignedColors.length > 0);
  assert.ok(assignedColors.every((c) => !c.includes('light-dark(')), 'Canvas 2D must never receive light-dark() strings');
  assert.ok(assignedColors.includes('#dedcd6'), 'light mode background resolves to sepia #dedcd6');
  assert.ok(assignedColors.includes('rgba(20, 19, 17, 0.16)'), 'light mode nested rgba() resolves cleanly');

  assignedColors.length = 0;
  h.root.dataset.theme = 'dark';
  h.win.dispatchEvent({ type: 'rapira:theme-change', detail: { theme: 'dark' } });
  assert.ok(assignedColors.every((c) => !c.includes('light-dark(')));
  assert.ok(assignedColors.includes('#181714'), 'dark mode background resolves to charcoal #181714');
});

test('home-sim.js mode-lanes renders warrior trajectories, switches modes, redraws on pageshow, and resolves light-dark()', () => {
  const assignedColors = [];
  const texts = [];
  const noop = () => {};
  const ctx = {
    _fill: '', _stroke: '', lineWidth: 1, globalAlpha: 1, font: '', lineCap: '', lineJoin: '',
    set fillStyle(v) { this._fill = v; assignedColors.push(String(v)); },
    get fillStyle() { return this._fill; },
    set strokeStyle(v) { this._stroke = v; assignedColors.push(String(v)); },
    get strokeStyle() { return this._stroke; },
    save: noop, restore: noop, scale: noop, translate: noop, beginPath: noop, closePath: noop,
    moveTo: noop, lineTo: noop, arc: noop, fill: noop, stroke: noop, strokeRect: noop,
    fillRect: noop, drawImage: noop, setLineDash: noop,
    fillText(t) { texts.push(t); },
  };
  const h = createHarness({ reducedMotion: true });
  let csReads = 0;
  h.win.getComputedStyle = () => {
    csReads += 1;
    return {
      getPropertyValue(name) {
        if (name === '--bg-subtle') return 'light-dark(#dedcd6, #181714)';
        if (name === '--accent') return 'light-dark(#a8421a, #e87344)';
        if (name === '--ink-strong') return 'light-dark(#141311, #f5f3ef)';
        if (name === '--tag-release-fg') return 'light-dark(#455c1c, #a5cc66)';
        if (name === '--tag-grpc-fg') return 'light-dark(#0d5c75, #66c9e8)';
        return '';
      },
    };
  };

  const fig = h.doc.createElement('figure');
  fig.setAttribute('data-figure', 'home-modes');
  fig.setAttribute('data-sim', 'mode-lanes');
  fig.setAttribute('data-mode', 'dispatcher');
  const tabs = h.doc.createElement('div');
  tabs.setAttribute('role', 'tablist');
  const classicBtn = h.doc.createElement('button');
  classicBtn.setAttribute('data-figure-mode', 'classic');
  const workerBtn = h.doc.createElement('button');
  workerBtn.setAttribute('data-figure-mode', 'worker');
  const dispBtn = h.doc.createElement('button');
  dispBtn.setAttribute('data-figure-mode', 'dispatcher');
  const canvas = h.doc.createElement('canvas');
  canvas.getContext = () => ctx;
  tabs.appendChild(classicBtn);
  tabs.appendChild(workerBtn);
  tabs.appendChild(dispBtn);
  fig.appendChild(tabs);
  fig.appendChild(canvas);
  h.body.appendChild(fig);

  h.run(APP_JS);
  h.run(HOME_SIM_JS);
  assert.ok(assignedColors.every((c) => !c.includes('light-dark(')));
  assert.ok(texts.some((t) => t.includes('MULTI-RAPIER')));
  assert.ok(texts.every((t) => !t.toLowerCase().includes('frankenphp')));

  classicBtn.click();
  assert.equal(fig.dataset.mode, 'classic');
  assert.ok(texts.some((t) => t.includes('FORGE/BOOT EVERY REQUEST')));

  workerBtn.click();
  assert.equal(fig.dataset.mode, 'worker');
  assert.ok(texts.some((t) => t.includes('SINGLE-RAPIER')));

  const beforePageshow = csReads;
  h.win.dispatchEvent({ type: 'pageshow' });
  assert.ok(csReads > beforePageshow, 'pageshow redraws mode-lanes canvas');
});

test('home-sim.js bench-telemetry renders per-workload GCP statistics without cross-protocol comparison', () => {
  const assignedColors = [];
  let texts = [];
  let csReads = 0;
  const noop = () => {};
  const ctx = {
    _fill: '', _stroke: '', lineWidth: 1, globalAlpha: 1, font: '',
    set fillStyle(v) { this._fill = v; assignedColors.push(String(v)); },
    get fillStyle() { return this._fill; },
    set strokeStyle(v) { this._stroke = v; assignedColors.push(String(v)); },
    get strokeStyle() { return this._stroke; },
    save: noop, restore: noop, scale: noop, beginPath: noop, moveTo: noop, lineTo: noop,
    stroke: noop, strokeRect: noop, fillRect: noop, drawImage: noop, setLineDash: noop,
    fillText(t) { texts.push(String(t)); },
  };
  const h = createHarness({ reducedMotion: true });
  h.win.getComputedStyle = () => {
    csReads += 1;
    return {
      getPropertyValue(name) {
        if (name === '--bg-subtle') return 'light-dark(#dedcd6, #181714)';
        if (name === '--accent') return 'light-dark(#a8421a, #e87344)';
        if (name === '--ink-strong') return 'light-dark(#141311, #f5f3ef)';
        if (name === '--good') return 'light-dark(#1f7339, #5fd38d)';
        if (name === '--warn') return 'light-dark(#8c500c, #e5a349)';
        return '';
      },
    };
  };

  const fig = h.doc.createElement('figure');
  fig.setAttribute('data-figure', 'home-telemetry');
  fig.setAttribute('data-sim', 'bench-telemetry');
  fig.setAttribute('data-mode', 'hello');
  const tabs = h.doc.createElement('div');
  tabs.setAttribute('role', 'tablist');
  const buttons = {};
  for (const mode of ['hello', 'static', 'grpc', 'web', 'db']) {
    const btn = h.doc.createElement('button');
    btn.setAttribute('data-figure-mode', mode);
    btn.setAttribute('aria-selected', mode === 'hello' ? 'true' : 'false');
    tabs.appendChild(btn);
    buttons[mode] = btn;
  }
  const canvas = h.doc.createElement('canvas');
  canvas.getContext = () => ctx;
  fig.appendChild(tabs);
  fig.appendChild(canvas);
  h.body.appendChild(fig);

  h.run(APP_JS);
  h.run(HOME_SIM_JS);

  assert.ok(assignedColors.every((c) => !c.includes('light-dark(')), 'bench-telemetry resolves light-dark() tokens');
  assert.ok(texts.some((t) => t.includes('469,824')), 'hello tab shows its own peak throughput');
  assert.ok(texts.every((t) => !/grpc|postgresql/i.test(t)), 'hello tab omits cross-protocol labels');

  const expected = [
    ['static', '473,185'],
    ['grpc', '164,071'],
    ['web', '97,590'],
    ['db', '51,390'],
  ];
  for (const [mode, peak] of expected) {
    texts = [];
    buttons[mode].click();
    assert.equal(fig.dataset.mode, mode);
    assert.ok(texts.some((t) => t.includes(peak)), `${mode} tab shows peak ${peak}`);
  }

  const beforeTheme = csReads;
  h.win.dispatchEvent({ type: 'rapira:theme-change' });
  assert.ok(csReads > beforeTheme, 'theme change redraws bench-telemetry');

  const beforePageshow = csReads;
  h.win.dispatchEvent({ type: 'pageshow' });
  assert.ok(csReads > beforePageshow, 'pageshow redraws bench-telemetry');
});

test('roadmap-sim.js switches milestone panels, handles hashes, resolves light-dark(), respects reduced motion, and degrades without canvas 2d', () => {
  const assignedColors = [];
  const texts = [];
  const sfx = [];
  let rafCalls = 0;
  let csReads = 0;
  const noop = () => {};
  const ctx = {
    _fill: '', _stroke: '', lineWidth: 1, globalAlpha: 1, font: '', lineCap: '', lineJoin: '',
    set fillStyle(v) { this._fill = v; assignedColors.push(String(v)); },
    get fillStyle() { return this._fill; },
    set strokeStyle(v) { this._stroke = v; assignedColors.push(String(v)); },
    get strokeStyle() { return this._stroke; },
    save: noop, restore: noop, scale: noop, translate: noop, beginPath: noop, closePath: noop,
    moveTo: noop, lineTo: noop, arc: noop, fill: noop, stroke: noop, strokeRect: noop,
    fillRect: noop, drawImage: noop, setLineDash: noop,
    fillText(t) { texts.push(t); },
  };

  function buildRoadmapHarness(hash, hasCtx = true) {
    const h = createHarness({ reducedMotion: true });
    h.win.location = { hash };
    h.win.requestAnimationFrame = () => { rafCalls += 1; return 1; };
    h.win.rapiraSfx = { play(name) { sfx.push(name); } };
    h.win.getComputedStyle = () => {
      csReads += 1;
      return {
        getPropertyValue(name) {
          if (name === '--bg-subtle') return 'light-dark(#dedcd6, #181714)';
          if (name === '--accent') return 'light-dark(#a8421a, #e87344)';
          if (name === '--ink-strong') return 'light-dark(#141311, #f5f3ef)';
          return '';
        },
      };
    };
    const ws = h.doc.createElement('section');
    ws.setAttribute('data-roadmap', '');
    const rail = h.doc.createElement('div');
    rail.setAttribute('role', 'tablist');
    const items = [
      { id: 'v0-12-0', label: 'v0.12.0', status: 'shipped' },
      { id: 'v0-13-0', label: 'v0.13.0', status: 'in_progress' },
      { id: 'v0-14-0', label: 'v0.14.0', status: 'planned' },
      { id: 'future', label: 'Future', status: 'future' },
    ];
    const tabMap = {};
    const panelMap = {};
    for (const it of items) {
      const btn = h.doc.createElement('button');
      btn.setAttribute('role', 'tab');
      btn.setAttribute('data-rm-tab', it.id);
      btn.setAttribute('data-rm-status', it.status);
      btn.setAttribute('data-rm-label', it.label);
      btn.setAttribute('aria-selected', it.id === 'v0-13-0' ? 'true' : 'false');
      rail.appendChild(btn);
      tabMap[it.id] = btn;
      const p = h.doc.createElement('section');
      p.setAttribute('role', 'tabpanel');
      p.setAttribute('data-rm-panel', it.id);
      if (it.id !== 'v0-13-0') p.setAttribute('hidden', '');
      panelMap[it.id] = p;
    }
    const fig = h.doc.createElement('figure');
    fig.setAttribute('data-sim', 'roadmap-builders');
    fig.setAttribute('data-milestone', 'v0-13-0');
    fig.setAttribute('data-status', 'in_progress');
    const hudV = h.doc.createElement('strong');
    hudV.setAttribute('data-rm-hud-version', '');
    const hudP = h.doc.createElement('span');
    hudP.setAttribute('data-rm-hud-phase', '');
    const canvas = h.doc.createElement('canvas');
    canvas.getContext = () => (hasCtx ? ctx : null);
    fig.appendChild(hudV);
    fig.appendChild(hudP);
    fig.appendChild(canvas);
    ws.appendChild(rail);
    ws.appendChild(fig);
    for (const p of Object.values(panelMap)) ws.appendChild(p);
    h.body.appendChild(ws);
    return { h, ws, fig, hudV, hudP, tabMap, panelMap };
  }

  const r1 = buildRoadmapHarness('#v0-12-0', true);
  r1.h.run(ROADMAP_SIM_JS);
  assert.equal(rafCalls, 0, 'reduced motion must not start rAF loop');
  assert.equal(r1.fig.dataset.milestone, 'v0-12-0', 'initial hash selects v0-12-0');
  assert.equal(r1.panelMap['v0-12-0'].hidden, false);
  assert.equal(r1.panelMap['v0-13-0'].hidden, true);
  assert.equal(r1.hudV.textContent, 'v0.12.0');
  assert.ok(assignedColors.every((c) => !c.includes('light-dark(')));

  r1.tabMap['v0-14-0'].click();
  assert.equal(r1.fig.dataset.milestone, 'v0-14-0');
  assert.equal(r1.panelMap['v0-14-0'].hidden, false);
  assert.equal(r1.panelMap['v0-12-0'].hidden, true);
  assert.equal(r1.tabMap['v0-14-0'].getAttribute('aria-selected'), 'true');
  assert.match(r1.hudP.textContent, /bulldozer/);
  assert.equal(sfx.at(-1), 'toggle');

  r1.tabMap['v0-13-0'].click();
  assert.equal(sfx.at(-1), 'rise');

  const beforePs = csReads;
  r1.h.win.dispatchEvent({ type: 'pageshow' });
  assert.ok(csReads > beforePs, 'pageshow redraws roadmap canvas');

  const rLegacy = buildRoadmapHarness('#planned', true);
  rLegacy.h.run(ROADMAP_SIM_JS);
  assert.equal(rLegacy.fig.dataset.milestone, 'v0-14-0', 'legacy #planned hash maps to v0-14-0');

  const rShipped = buildRoadmapHarness('#shipped', true);
  rShipped.h.run(ROADMAP_SIM_JS);
  assert.equal(rShipped.fig.dataset.milestone, 'v0-12-0', 'legacy #shipped hash maps to v0-12-0');

  const rNoCtx = buildRoadmapHarness('', false);
  assert.doesNotThrow(() => rNoCtx.h.run(ROADMAP_SIM_JS));

  // Verify live animation loop advances articulated walkers, climbers, cars, bulldozer, and crane cleanly
  let rafCb = null;
  const hAnim = createHarness({ reducedMotion: false });
  hAnim.doc.documentElement.dataset.theme = 'dark';
  hAnim.win.location = { hash: '' };
  hAnim.win.requestAnimationFrame = (cb) => { rafCb = cb; return 1; };
  hAnim.win.cancelAnimationFrame = () => { rafCb = null; };
  const animColors = [];
  const txSamples = [];
  let curTx = 0;
  let curTy = 0;
  const tStack = [];
  const animCtx = {
    _fill: '', _stroke: '', lineWidth: 1, globalAlpha: 1, font: '', lineCap: '', lineJoin: '', imageSmoothingEnabled: true,
    set fillStyle(v) { this._fill = v; animColors.push(String(v)); },
    get fillStyle() { return this._fill; },
    set strokeStyle(v) { this._stroke = v; animColors.push(String(v)); },
    get strokeStyle() { return this._stroke; },
    save() { tStack.push([curTx, curTy]); },
    restore() { const p = tStack.pop(); if (p) { curTx = p[0]; curTy = p[1]; } },
    scale: noop,
    translate(x, y) { curTx += x; curTy += y; txSamples.push(`${Math.round(curTx)}:${Math.round(curTy)}`); },
    rotate: noop, beginPath: noop, closePath: noop,
    rect: noop, clip: noop, moveTo: noop, lineTo: noop, arc: noop, fill: noop, stroke: noop,
    strokeRect: noop, fillRect: noop, drawImage: noop, setLineDash: noop, fillText: noop,
  };
  hAnim.win.getComputedStyle = () => ({
    getPropertyValue(name) {
      if (name === '--bg-subtle') return 'light-dark(#dedcd6, #181714)';
      if (name === '--bg') return 'light-dark(#e8e7e3, #11100e)';
      if (name === '--accent') return 'light-dark(#a8421a, #e87344)';
      if (name === '--ink-strong') return 'light-dark(#141311, #f5f3ef)';
      if (name === '--warn') return 'light-dark(#8c500c, #e5a349)';
      if (name === '--flame-1') return 'light-dark(#d4b886, #6b5230)';
      if (name === '--tag-release-fg') return 'light-dark(#455c1c, #a5cc66)';
      if (name === '--tag-grpc-fg') return 'light-dark(#0d5c75, #66c9e8)';
      return '';
    },
  });
  const wsA = hAnim.doc.createElement('section');
  wsA.setAttribute('data-roadmap', '');
  const figA = hAnim.doc.createElement('figure');
  figA.setAttribute('data-sim', 'roadmap-builders');
  figA.setAttribute('data-milestone', 'v0-13-0');
  const cA = hAnim.doc.createElement('canvas');
  cA.getContext = () => animCtx;
  figA.appendChild(cA);
  wsA.appendChild(figA);
  hAnim.body.appendChild(wsA);
  assert.doesNotThrow(() => hAnim.run(ROADMAP_SIM_JS));
  assert.equal(typeof rafCb, 'function', 'active motion registers requestAnimationFrame');
  let frame1Coords = null;
  let frame60Coords = null;
  for (let i = 1; i <= 120; i += 1) {
    txSamples.length = 0;
    const next = rafCb;
    rafCb = null;
    assert.ok(next, 'frame loop keeps scheduling');
    next(i * 40);
    if (i === 1) frame1Coords = txSamples.join(',');
    if (i === 60) frame60Coords = txSamples.join(',');
  }
  assert.ok(frame1Coords && frame60Coords && frame1Coords !== frame60Coords, 'moving roadmap entities advance positions between frame 1 and frame 60');
  assert.ok(animColors.every((c) => !c.includes('light-dark(')), 'animation never assigns raw light-dark() strings');
  const darkPalette = new Set([
    '#181714', '#11100e', '#d4cec4', '#f5f3ef', '#989288', '#e87344',
    '#e5a349', '#6b5230', '#a5cc66', '#66c9e8', 'rgba(245,243,239,0.16)',
  ]);
  const lightPalette = new Set([
    '#dedcd6', '#e8e7e3', '#26251f', '#141311', '#5c5850', '#a8421a',
    '#8c500c', '#d4b886', '#455c1c', '#0d5c75', 'rgba(20,19,17,0.16)',
  ]);
  assert.ok(animColors.includes('#181714'), 'dark phase uses dark background token');
  assert.ok(animColors.includes('#e87344'), 'dark phase uses dark copper accent token');
  const offDarkPalette = animColors.filter((c) => !darkPalette.has(c));
  assert.deepEqual(offDarkPalette, [], `roadmap-sim dark mode must stay within dark tokens, found: ${offDarkPalette.join(', ')}`);

  // Switch to light mode and verify separate light-only token set
  const beforeLightIdx = animColors.length;
  hAnim.doc.documentElement.dataset.theme = 'light';
  hAnim.win.dispatchEvent({ type: 'rapira:theme-change' });
  for (let i = 121; i <= 130; i += 1) {
    const next = rafCb;
    rafCb = null;
    assert.ok(next, 'frame loop keeps scheduling after theme change');
    next(i * 40);
  }
  const lightColors = animColors.slice(beforeLightIdx);
  assert.ok(lightColors.length > 0, 'light mode renders colors');
  assert.ok(lightColors.includes('#dedcd6'), 'light phase uses light background token');
  assert.ok(lightColors.includes('#a8421a'), 'light phase uses light copper accent token');
  assert.ok(lightColors.every((c) => !c.includes('light-dark(')), 'light mode never assigns raw light-dark() strings');
  const offLightPalette = lightColors.filter((c) => !lightPalette.has(c));
  assert.deepEqual(offLightPalette, [], `roadmap-sim light mode must stay within light tokens, found: ${offLightPalette.join(', ')}`);
});

test('roadmap-sim keeps road traffic non-overlapping and climbs pit stairs smoothly without teleporting', () => {
  const noop = () => {};
  let rafCb = null;
  const h = createHarness({ reducedMotion: false });
  h.win.location = { hash: '' };
  h.win.requestAnimationFrame = (cb) => { rafCb = cb; return 1; };
  h.win.cancelAnimationFrame = () => { rafCb = null; };
  h.win.getComputedStyle = () => ({ getPropertyValue: () => '' });

  const stack = [];
  let state = { tx: 0, ty: 0, rotated: false };
  let roadIntervals = [];
  let pitPositions = [];

  const ctx = {
    _fill: '', _stroke: '', lineWidth: 1, globalAlpha: 1, font: '', lineCap: '', lineJoin: '', imageSmoothingEnabled: true,
    set fillStyle(v) { this._fill = v; },
    get fillStyle() { return this._fill; },
    set strokeStyle(v) { this._stroke = v; },
    get strokeStyle() { return this._stroke; },
    save() { stack.push({ tx: state.tx, ty: state.ty, rotated: state.rotated }); },
    restore() { if (stack.length > 0) state = stack.pop(); },
    scale: noop,
    translate(dx, dy) { state.tx += dx; state.ty += dy; },
    rotate(a) { if (Math.abs(a) > 1e-4) state.rotated = true; },
    beginPath: noop, closePath: noop, rect: noop, clip: noop, moveTo: noop, lineTo: noop, arc: noop,
    fill: noop, stroke: noop, strokeRect: noop, drawImage: noop, setLineDash: noop, fillText: noop,
    fillRect(x, y, w, ht) {
      if (!state.rotated && ht === 10 && (w === 38 || w === 44 || w === 50)) {
        roadIntervals.push({ left: state.tx + x, right: state.tx + x + w });
      } else if (!state.rotated && w === 12 && ht === 16) {
        roadIntervals.push({ left: state.tx + x, right: state.tx + x + 12 });
      } else if (x === -3 && y === -20 && w === 6 && ht === 20) {
        if (state.tx >= 420 && state.tx <= 486 && state.ty >= 242 && state.ty <= 306) {
          pitPositions.push({ tx: state.tx, ty: state.ty });
        }
      }
    },
  };

  const ws = h.doc.createElement('section');
  ws.setAttribute('data-roadmap', '');
  const fig = h.doc.createElement('figure');
  fig.setAttribute('data-sim', 'roadmap-builders');
  fig.setAttribute('data-milestone', 'v0-13-0');
  const canvas = h.doc.createElement('canvas');
  canvas.getContext = () => ctx;
  fig.appendChild(canvas);
  ws.appendChild(fig);
  h.body.appendChild(ws);
  h.run(ROADMAP_SIM_JS);

  let multiVehicleFrames = 0;
  let prevPit = [];
  const risingXs = [];
  let risingFrames = 0;
  let exitCount = 0;

  for (let i = 1; i <= 800; i += 1) {
    stack.length = 0;
    state = { tx: 0, ty: 0, rotated: false };
    roadIntervals = [];
    pitPositions = [];
    const next = rafCb;
    rafCb = null;
    assert.ok(next, `frame ${i} keeps scheduling`);
    next(i * 40);

    if (roadIntervals.length >= 2) multiVehicleFrames += 1;
    roadIntervals.sort((a, b) => a.left - b.left);
    for (let k = 0; k < roadIntervals.length - 1; k += 1) {
      assert.ok(
        roadIntervals[k].right + 12 <= roadIntervals[k + 1].left,
        `frame ${i}: road vehicles overlapped or lacked clearance (${roadIntervals[k].left.toFixed(1)}..${roadIntervals[k].right.toFixed(1)} vs ${roadIntervals[k + 1].left.toFixed(1)}..${roadIntervals[k + 1].right.toFixed(1)})`,
      );
    }

    const usedPrev = new Set();
    for (const cur of pitPositions) {
      let bestIdx = -1;
      let bestDist = Infinity;
      for (let p = 0; p < prevPit.length; p += 1) {
        if (usedPrev.has(p)) continue;
        const dx = Math.abs(cur.tx - prevPit[p].tx);
        const dy = Math.abs(cur.ty - prevPit[p].ty);
        if (dx < 25 && dy < 25) {
          const d = Math.hypot(dx, dy);
          if (d < bestDist) {
            bestDist = d;
            bestIdx = p;
          }
        }
      }
      if (bestIdx >= 0) {
        usedPrev.add(bestIdx);
        const prev = prevPit[bestIdx];
        if (cur.ty < prev.ty && cur.ty > 242) {
          risingFrames += 1;
          risingXs.push(cur.tx);
          assert.ok(
            cur.tx < prev.tx,
            `frame ${i}: pit climber must ascend diagonally left (prev x=${prev.tx.toFixed(2)}, cur x=${cur.tx.toFixed(2)})`,
          );
        } else if (prev.ty > 242 && cur.ty === 242) {
          exitCount += 1;
          assert.ok(
            Math.abs(cur.tx - prev.tx) <= 4.5,
            `frame ${i}: pit climber teleported at exit (prev x=${prev.tx.toFixed(2)}, cur x=${cur.tx.toFixed(2)})`,
          );
        }
      }
    }
    prevPit = pitPositions.slice();
  }

  assert.ok(multiVehicleFrames > 500, `expected >500 frames with >=2 road vehicles, got ${multiVehicleFrames}`);
  assert.ok(risingFrames > 40, `expected >40 rising pit climber frames, got ${risingFrames}`);
  const xSpan = Math.max(...risingXs) - Math.min(...risingXs);
  assert.ok(xSpan >= 25, `expected diagonal pit stair climb x-span >= 25px, got ${xSpan.toFixed(2)}px`);
  assert.ok(exitCount >= 1, `expected at least 1 smooth pit stair exit, got ${exitCount}`);
});

test('download.js detects Darwin as macos and sorts PHP 8.10 above 8.6', () => {
  const h = createHarness({ userAgent: 'Mozilla/5.0 (Darwin; arm64) AppleWebKit/605.1.15' });
  const dbRoot = h.doc.createElement('div');
  dbRoot.id = 'download-builds';
  const tpl = h.doc.createElement('template');
  tpl.id = 'tpl-dev-note';
  const labels = h.doc.createElement('script');
  labels.id = 'rapira-download-labels';
  labels.textContent = JSON.stringify({
    os: 'Operating system', arch: 'Architecture', php: 'PHP version', format: 'Format',
    download: 'Download Rapira', error: 'No release data', releases: 'Open GitHub Releases',
    nightly: 'Nightly', nightlyPage: 'Nightly page', copySha: 'Copy', copied: 'Copied',
  });
  const dataEl = h.doc.createElement('script');
  dataEl.id = 'rapira-releases-data';
  dataEl.textContent = JSON.stringify({
    builds: [
      { version: '0.12.0', os: 'windows', arch: 'x86_64', php: '8.6', format: 'zip', name: 'w.zip', url: 'https://example.com/w', size: 1, sha256: 'a' },
      { version: '0.12.0', os: 'macos', arch: 'arm64', php: '8.4', format: 'tar.gz', name: 'm84.tar.gz', url: 'https://example.com/m84', size: 1, sha256: 'b' },
      { version: '0.12.0', os: 'macos', arch: 'arm64', php: '8.6', format: 'tar.gz', name: 'm86.tar.gz', url: 'https://example.com/m86', size: 1, sha256: 'c' },
      { version: '0.12.0', os: 'macos', arch: 'arm64', php: '8.10', format: 'tar.gz', name: 'm810.tar.gz', url: 'https://example.com/m810', size: 1, sha256: 'd' },
    ],
  });
  h.body.appendChild(dbRoot);
  h.body.appendChild(tpl);
  h.body.appendChild(labels);
  h.body.appendChild(dataEl);
  h.run(DOWNLOAD_JS);
  const activeBtns = dbRoot.querySelectorAll('.db-opt').filter((b) => b.getAttribute('aria-checked') === 'true').map((b) => b.textContent);
  assert.equal(activeBtns[0], 'macOS', 'Darwin UA selects macOS instead of Windows');
  assert.equal(activeBtns[2], '8.10', 'PHP 8.10 sorts above 8.6 and 8.4');
});

test('search handles loading races, retries, stale clearing, form submit, and scrollIntoView', async () => {
  const h = createHarness();
  let importCalls = 0;
  let resolveImport = null;
  let pendingFail = true;
  const searchResolvers = {};
  const fakeModule = {
    search(q) {
      return new Promise((resolve) => {
        searchResolvers[q] = resolve;
      });
    },
  };
  const makeModule = () => {
    importCalls += 1;
    if (pendingFail) {
      pendingFail = false;
      return Promise.reject(new Error('network error'));
    }
    return new Promise((resolve) => {
      resolveImport = () => resolve(fakeModule);
    });
  };
  const importExpr = "import('/pagefind/pagefind.js')";
  assert.ok(APP_JS.includes(importExpr), 'expected Pagefind dynamic import expression in app.js');
  h.win.__importPagefind = makeModule;
  h.run(APP_JS.replace(importExpr, 'window.__importPagefind()'));

  const submitEv = { type: 'submit', defaultPrevented: false, preventDefault() { this.defaultPrevented = true; } };
  h.searchForm.dispatchEvent(submitEv);
  assert.equal(submitEv.defaultPrevented, true, 'form submit calls preventDefault');

  const enterEv = { type: 'keydown', key: 'Enter', defaultPrevented: false, preventDefault() { this.defaultPrevented = true; } };
  h.searchInput.dispatchEvent(enterEv);
  assert.equal(enterEv.defaultPrevented, true, 'Enter prevents default with no selection');

  h.openSearchBtn.dispatchEvent({ type: 'click', bubbles: true });
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(importCalls, 1);

  h.searchInput.value = 'first';
  h.searchInput.dispatchEvent({ type: 'input' });
  h.searchInput.value = 'second';
  h.searchInput.dispatchEvent({ type: 'input' });
  assert.equal(importCalls, 2, 'concurrent input shares one retry import promise');
  resolveImport();
  for (let i = 0; i < 6; i += 1) await Promise.resolve();
  assert.equal(searchResolvers.first, undefined, 'superseded query skipped');
  assert.equal(typeof searchResolvers.second, 'function', 'latest query ran after load');

  h.searchInput.value = '';
  h.searchInput.dispatchEvent({ type: 'input' });
  searchResolvers.second({ results: [{ async data() { return { url: '/stale/', meta: { title: 'Stale' }, excerpt: 'old' }; } }] });
  for (let i = 0; i < 6; i += 1) await Promise.resolve();
  assert.equal(h.searchResults.querySelectorAll('.search-result-link').length, 0, 'cleared query ignores stale response');

  h.searchInput.value = 'ok';
  h.searchInput.dispatchEvent({ type: 'input' });
  for (let i = 0; i < 4; i += 1) await Promise.resolve();
  searchResolvers.ok({
    results: [
      { async data() { return { url: '/a/', meta: { title: 'A' }, excerpt: 'ea' }; } },
      { async data() { return { url: '/b/', meta: { title: 'B' }, excerpt: 'eb' }; } },
    ],
  });
  for (let i = 0; i < 6; i += 1) await Promise.resolve();
  const links = h.searchResults.querySelectorAll('.search-result-link');
  assert.equal(links.length, 2);
  let scrolled = null;
  links[1].scrollIntoView = (opts) => { scrolled = opts; };
  assert.equal(h.searchInput.getAttribute('aria-expanded'), 'true');
  assert.equal(h.searchInput.getAttribute('aria-activedescendant'), 'search-opt-0');
  h.searchInput.dispatchEvent({ type: 'keydown', key: 'ArrowDown' });
  assert.equal(h.searchInput.getAttribute('aria-activedescendant'), 'search-opt-1');
  assert.deepEqual(scrolled && scrolled.block, 'nearest');

  // Closing dialog collapses combobox state; reopening restores active option
  h.searchDialog.close();
  h.searchDialog.dispatchEvent({ type: 'close' });
  assert.equal(h.searchInput.getAttribute('aria-expanded'), 'false');
  assert.equal(h.searchInput.getAttribute('aria-activedescendant'), null);
  h.openSearchBtn.dispatchEvent({ type: 'click', bubbles: true });
  assert.equal(h.searchInput.getAttribute('aria-expanded'), 'true');
  assert.equal(h.searchInput.getAttribute('aria-activedescendant'), 'search-opt-1');

  // Async search resolving after dialog close keeps combobox collapsed
  h.searchInput.value = 'late';
  h.searchInput.dispatchEvent({ type: 'input' });
  for (let i = 0; i < 4; i += 1) await Promise.resolve();
  h.searchDialog.close();
  h.searchDialog.dispatchEvent({ type: 'close' });
  searchResolvers.late({ results: [{ async data() { return { url: '/late/', meta: { title: 'Late' }, excerpt: 'l' }; } }] });
  for (let i = 0; i < 6; i += 1) await Promise.resolve();
  assert.equal(h.searchInput.getAttribute('aria-expanded'), 'false');
  assert.equal(h.searchInput.getAttribute('aria-activedescendant'), null);

  // Reopening search with pre-filled input runs the query instead of sticking on loading
  const hPrefill = createHarness();
  let prefillSearched = '';
  hPrefill.win.__importPagefind = () => Promise.resolve({
    search(q) {
      prefillSearched = q;
      return Promise.resolve({ results: [] });
    },
  });
  hPrefill.searchInput.value = 'worker';
  hPrefill.run(APP_JS.replace(importExpr, 'window.__importPagefind()'));
  hPrefill.openSearchBtn.dispatchEvent({ type: 'click', bubbles: true });
  for (let i = 0; i < 6; i += 1) await Promise.resolve();
  assert.equal(prefillSearched, 'worker', 'openSearch runs query when input already has text');
  assert.equal(hPrefill.searchStatus.textContent, 'No matching pages.');
  assert.equal(hPrefill.searchInput.getAttribute('aria-expanded'), 'false');
});

test('home-sim uses identical pre-proxy arrivals, pauses offscreen loop, and keeps tabs working without canvas 2d', () => {
  const noop = () => {};
  function collectPreProxy(mode) {
    let rafCb = null;
    const rects = [];
    const ctx = {
      _fill: '', lineWidth: 1, globalAlpha: 1, font: '',
      set fillStyle(v) { this._fill = v; }, get fillStyle() { return this._fill; },
      save: noop, restore: noop, scale: noop, beginPath: noop, moveTo: noop, lineTo: noop, stroke: noop,
      fillRect(x, y, w, ht) { if (x < 258 && y >= 55 && y <= 245 && w === 3 && ht === 3) rects.push(`${x.toFixed(1)}:${y.toFixed(1)}`); },
      drawImage: noop, setLineDash: noop, fillText: noop,
    };
    const h = createHarness({ reducedMotion: false });
    h.win.requestAnimationFrame = (cb) => { rafCb = cb; return 1; };
    h.win.cancelAnimationFrame = () => { rafCb = null; };
    h.win.getComputedStyle = () => ({ getPropertyValue: () => '' });
    const fig = h.doc.createElement('figure');
    fig.setAttribute('data-sim', 'server-load');
    fig.setAttribute('data-mode', mode);
    const canvas = h.doc.createElement('canvas');
    canvas.getContext = () => ctx;
    fig.appendChild(canvas);
    h.body.appendChild(fig);
    h.run(HOME_SIM_JS);
    for (let i = 1; i <= 40; i += 1) {
      rects.length = 0;
      const next = rafCb;
      rafCb = null;
      next(i * 40);
    }
    return rects.slice();
  }
  const sapiPre = collectPreProxy('sapi');
  const rapiraPre = collectPreProxy('rapira');
  assert.ok(sapiPre.length >= 10, 'expected pre-proxy arrivals');
  assert.deepEqual(sapiPre, rapiraPre, 'pre-proxy arrival positions match identically across modes');

  let rafCb = null;
  const hVis = createHarness({ reducedMotion: false });
  hVis.win.requestAnimationFrame = (cb) => { rafCb = cb; return 1; };
  hVis.win.cancelAnimationFrame = () => { rafCb = null; };
  hVis.win.getComputedStyle = () => ({ getPropertyValue: () => '' });
  const ctxMin = {
    _fill: '', lineWidth: 1, globalAlpha: 1, font: '',
    set fillStyle(v) { this._fill = v; }, get fillStyle() { return this._fill; },
    save: noop, restore: noop, scale: noop, beginPath: noop, moveTo: noop, lineTo: noop, stroke: noop,
    fillRect: noop, drawImage: noop, setLineDash: noop, fillText: noop,
  };
  const vFig = hVis.doc.createElement('figure');
  vFig.setAttribute('data-sim', 'server-load');
  vFig.setAttribute('data-mode', 'sapi');
  const vCanvas = hVis.doc.createElement('canvas');
  vCanvas.getContext = () => ctxMin;
  vFig.appendChild(vCanvas);
  hVis.body.appendChild(vFig);
  hVis.run(HOME_SIM_JS);
  assert.equal(typeof rafCb, 'function');
  for (const obs of hVis.observers) obs.trigger(vFig, false);
  const drain = rafCb;
  rafCb = null;
  if (drain) drain(40);
  assert.equal(rafCb, null, 'rAF loop stops when all sims are off screen');
  for (const obs of hVis.observers) obs.trigger(vFig, true);
  assert.equal(typeof rafCb, 'function', 'rAF loop restarts when figure becomes visible');

  const hNo = createHarness({ reducedMotion: true });
  hNo.win.getComputedStyle = () => ({ getPropertyValue: () => '' });
  const nFig = hNo.doc.createElement('figure');
  nFig.setAttribute('data-sim', 'server-load');
  nFig.setAttribute('data-mode', 'sapi');
  const bSapi = hNo.doc.createElement('button');
  bSapi.setAttribute('data-sim-mode', 'sapi');
  bSapi.setAttribute('aria-selected', 'true');
  const bRap = hNo.doc.createElement('button');
  bRap.setAttribute('data-sim-mode', 'rapira');
  bRap.setAttribute('aria-selected', 'false');
  const nCanvas = hNo.doc.createElement('canvas');
  nCanvas.getContext = () => null;
  nFig.appendChild(bSapi);
  nFig.appendChild(bRap);
  nFig.appendChild(nCanvas);
  hNo.body.appendChild(nFig);
  hNo.run(HOME_SIM_JS);
  bRap.dispatchEvent({ type: 'click', bubbles: true });
  assert.equal(nFig.dataset.mode, 'rapira');
  assert.equal(bRap.getAttribute('aria-selected'), 'true');
  assert.equal(bSapi.getAttribute('aria-selected'), 'false');

  // Reduced-motion mode switch advances in small sub-steps (no single-column stacking)
  const hRed = createHarness({ reducedMotion: true });
  hRed.win.getComputedStyle = () => ({ getPropertyValue: () => '' });
  const redXs = [];
  const redCtx = {
    _fill: '', lineWidth: 1, globalAlpha: 1, font: '',
    set fillStyle(v) { this._fill = v; }, get fillStyle() { return this._fill; },
    save: noop, restore: noop, scale: noop, beginPath: noop, moveTo: noop, lineTo: noop, stroke: noop,
    fillRect(x, y, w, ht) { if (x < 258 && y >= 55 && y <= 245 && w === 3 && ht === 3) redXs.push(Math.round(x)); },
    drawImage: noop, setLineDash: noop, fillText: noop,
  };
  const rFig = hRed.doc.createElement('figure');
  rFig.setAttribute('data-sim', 'server-load');
  rFig.setAttribute('data-mode', 'sapi');
  const rBtn = hRed.doc.createElement('button');
  rBtn.setAttribute('data-sim-mode', 'rapira');
  const rCanvas = hRed.doc.createElement('canvas');
  rCanvas.getContext = () => redCtx;
  rFig.appendChild(rBtn);
  rFig.appendChild(rCanvas);
  hRed.body.appendChild(rFig);
  hRed.run(HOME_SIM_JS);
  redXs.length = 0;
  rBtn.dispatchEvent({ type: 'click', bubbles: true });
  assert.ok(new Set(redXs).size >= 8, `reduced-motion mode switch must distribute requests horizontally, got distinct x=${new Set(redXs).size}`);
});

test('roadmap-sim derives milestones from tabs, caches unchanged rebakes, and resets entities on replay', () => {
  const noop = () => {};
  let rafCb = null;
  let canvasCreated = 0;
  let curTx = 0;
  let curTy = 0;
  const tStack = [];
  const txSamples = [];
  const ctx = {
    _fill: '', _stroke: '', lineWidth: 1, globalAlpha: 1, font: '', lineCap: '', lineJoin: '', imageSmoothingEnabled: true,
    set fillStyle(v) { this._fill = v; }, get fillStyle() { return this._fill; },
    set strokeStyle(v) { this._stroke = v; }, get strokeStyle() { return this._stroke; },
    save() { tStack.push([curTx, curTy]); },
    restore() { const p = tStack.pop(); if (p) { curTx = p[0]; curTy = p[1]; } },
    scale: noop,
    translate(x, y) { curTx += x; curTy += y; txSamples.push(`${Math.round(curTx)}:${Math.round(curTy)}`); },
    rotate: noop, beginPath: noop, closePath: noop,
    rect: noop, clip: noop, moveTo: noop, lineTo: noop, arc: noop, fill: noop, stroke: noop,
    strokeRect: noop, fillRect: noop, drawImage: noop, setLineDash: noop, fillText: noop,
    clearRect: noop, getImageData: () => ({ data: new Uint8ClampedArray(4) }),
  };
  const h = createHarness({ reducedMotion: false });
  h.win.location = { hash: '#active' };
  h.win.requestAnimationFrame = (cb) => { rafCb = cb; return 1; };
  h.win.cancelAnimationFrame = () => { rafCb = null; };
  const origStrokeRect = ctx.strokeRect;
  const origStroke = ctx.stroke;
  const origFillRect = ctx.fillRect;
  let sawJibMove = false;
  let jibStroke = '';
  let scaffoldStroke = '';
  let futureScan = false;
  ctx.beginPath = () => { sawJibMove = false; };
  ctx.moveTo = (x, y) => { if (x === 486 && y === 38) sawJibMove = true; };
  ctx.stroke = () => {
    if (sawJibMove) { jibStroke = ctx._stroke; sawJibMove = false; }
    origStroke();
  };
  ctx.strokeRect = (x, y, w, ht) => {
    if (x === 682 && y === 110 && w === 116 && ht === 120) scaffoldStroke = ctx._stroke;
    origStrokeRect(x, y, w, ht);
  };
  ctx.fillRect = (x, y, w, ht) => {
    if (ctx._fill === '#e87344' && x === 832 && w === 102 && ht === 1.5) futureScan = true;
    origFillRect(x, y, w, ht);
  };
  h.win.getComputedStyle = () => ({
    getPropertyValue(name) {
      if (name === '--accent') return '#e87344';
      return '';
    },
  });
  const origCreate = h.doc.createElement.bind(h.doc);
  h.doc.createElement = (tag) => {
    const el = origCreate(tag);
    if (tag === 'canvas') {
      canvasCreated += 1;
      el.getContext = () => ctx;
    }
    return el;
  };
  const ws = h.doc.createElement('section');
  ws.setAttribute('data-roadmap', '');
  const specs = [
    ['v0-11-0', 'v0.11.0', 'shipped'],
    ['v0-12-0', 'v0.12.0', 'shipped'],
    ['v0-13-0', 'v0.13.0', 'shipped'],
    ['v0-14-0', 'v0.14.0', 'in_progress'],
    ['v0-15-0', 'v0.15.0', 'planned'],
    ['horizon', 'FUTURE', 'future'],
  ];
  for (const [id, lbl, st] of specs) {
    const b = h.doc.createElement('button');
    b.setAttribute('data-rm-tab', id);
    b.setAttribute('data-rm-label', lbl);
    b.setAttribute('data-rm-status', st);
    ws.appendChild(b);
    const p = h.doc.createElement('section');
    p.setAttribute('data-rm-panel', id);
    ws.appendChild(p);
  }
  const hudVer = h.doc.createElement('span');
  hudVer.setAttribute('data-rm-hud-version', '');
  const hudPhase = h.doc.createElement('span');
  hudPhase.setAttribute('data-rm-hud-phase', '');
  const replayBtn = h.doc.createElement('button');
  replayBtn.setAttribute('data-sim-replay', '');
  const fig = h.doc.createElement('figure');
  fig.setAttribute('data-sim', 'roadmap-builders');
  fig.setAttribute('data-milestone', 'v0-14-0');
  const canvas = h.doc.createElement('canvas');
  canvas.getContext = () => ctx;
  fig.appendChild(hudVer);
  fig.appendChild(hudPhase);
  fig.appendChild(replayBtn);
  fig.appendChild(canvas);
  ws.appendChild(fig);
  h.body.appendChild(ws);
  canvasCreated = 0;

  h.run(ROADMAP_SIM_JS);
  assert.equal(fig.dataset.milestone, 'v0-14-0', 'dynamic #active resolves to v0-14-0 tab');
  assert.equal(hudVer.textContent, 'v0.14.0');
  assert.equal(jibStroke, '#e87344', 'dynamic active v0-14-0 highlights tower crane jib');
  assert.notEqual(scaffoldStroke, '#e87344', 'planned scaffold stays unaccented when active is selected');
  assert.equal(futureScan, false, 'future scan line stays hidden when active is selected');
  jibStroke = '';
  scaffoldStroke = '';
  futureScan = false;
  ws.querySelectorAll('[data-rm-tab]').find((b) => b.getAttribute('data-rm-tab') === 'v0-15-0').dispatchEvent({ type: 'click', bubbles: true });
  assert.equal(scaffoldStroke, '#e87344', 'dynamic planned v0-15-0 highlights scaffold');
  assert.notEqual(jibStroke, '#e87344', 'tower crane jib stays unaccented when planned is selected');
  assert.equal(futureScan, false, 'future scan line stays hidden when planned is selected');
  jibStroke = '';
  scaffoldStroke = '';
  futureScan = false;
  ws.querySelectorAll('[data-rm-tab]').find((b) => b.getAttribute('data-rm-tab') === 'horizon').dispatchEvent({ type: 'click', bubbles: true });
  assert.equal(futureScan, true, 'renamed future tab draws scan line');
  assert.notEqual(jibStroke, '#e87344', 'tower crane jib stays unaccented when future is selected');
  assert.notEqual(scaffoldStroke, '#e87344', 'planned scaffold stays unaccented when future is selected');
  ws.querySelectorAll('[data-rm-tab]').find((b) => b.getAttribute('data-rm-tab') === 'v0-14-0').dispatchEvent({ type: 'click', bubbles: true });
  const afterInit = canvasCreated;
  assert.ok(afterInit > 0, 'initial rebake creates offscreen canvases');

  h.win.dispatchEvent({ type: 'rapira:theme-change' });
  h.win.dispatchEvent({ type: 'pageshow' });
  assert.equal(canvasCreated, afterInit, 'unchanged theme and initial pageshow reuse cached sprites');

  h.doc.documentElement.dataset.theme = 'dark';
  h.win.dispatchEvent({ type: 'rapira:theme-change' });
  assert.ok(canvasCreated > afterInit, 'theme change rebuilds offscreen sprites');

  txSamples.length = 0;
  h.win.dispatchEvent({ type: 'resize' });
  const initCoords = txSamples.join(',');
  for (let i = 1; i <= 60; i += 1) {
    txSamples.length = 0;
    const next = rafCb;
    rafCb = null;
    next(i * 40);
  }
  assert.notEqual(txSamples.join(','), initCoords, 'scene moved after 60 frames');
  txSamples.length = 0;
  replayBtn.dispatchEvent({ type: 'click', bubbles: true });
  assert.equal(txSamples.join(','), initCoords, 'replay resets moving entities to initial coordinates');
});

test('SFX synthesizes crack, boom, and kaching cues when enabled and stays silent when off', () => {
  const cases = [
    {
      cue: 'crack',
      minNoise: 4,
      minOsc: 2,
      check(events) {
        const oscs = events.filter((e) => e.type === 'osc');
        assert.ok(oscs.some((e) => e.freqs[0] > e.freqs[1] && e.freqs[1] <= 80), 'crack includes low-frequency impact drop');
      },
    },
    {
      cue: 'boom',
      minNoise: 3,
      minOsc: 2,
      check(events) {
        const oscs = events.filter((e) => e.type === 'osc');
        assert.ok(oscs.some((e) => e.freqs[1] < 40), 'boom includes deep sub-bass drop');
      },
    },
    {
      cue: 'kaching',
      minNoise: 5,
      minOsc: 10,
      check(events) {
        const oscs = events.filter((e) => e.type === 'osc');
        assert.ok(oscs.some((e) => e.freqs[0] >= 2500 && e.freqs[0] <= 2800), 'kaching rings bright brass register bell fundamental');
        assert.ok(oscs.some((e) => e.freqs[0] >= 5000 && e.freqs[0] <= 5500), 'kaching includes bright bell shimmer overtone');
        assert.ok(oscs.some((e) => e.freqs[0] >= 7000 && e.freqs[0] <= 7600), 'kaching includes inharmonic brass partial');
        assert.ok(oscs.filter((e) => e.freqs[0] >= 4800).length >= 8, 'kaching includes cascading silver coin clinks');
      },
    },
  ];

  for (const tc of cases) {
    const hOn = createHarness({ stored: { 'rapira-sfx': 'on' } });
    hOn.run(APP_JS);
    hOn.win.rapiraSfx.play(tc.cue);
    const noises = hOn.audioEvents.filter((e) => e.type === 'noise').length;
    const oscs = hOn.audioEvents.filter((e) => e.type === 'osc').length;
    assert.ok(noises >= tc.minNoise, `${tc.cue}: expected >=${tc.minNoise} noise bursts, got ${noises}`);
    assert.ok(oscs >= tc.minOsc, `${tc.cue}: expected >=${tc.minOsc} oscillators, got ${oscs}`);
    tc.check(hOn.audioEvents);

    const hOff = createHarness({ stored: {} });
    hOff.run(APP_JS);
    hOff.win.rapiraSfx.play(tc.cue);
    assert.equal(hOff.audioEvents.length, 0, `${tc.cue}: must stay silent when sound is off`);
    assert.equal(hOff.getAudioCtx(), null, `${tc.cue}: must not create AudioContext when sound is off`);
  }
});

test('kaching preloads /audio/kaching.mp3 lazily when enabled, caches buffer, skips when muted, and handles async error and mute paths', async () => {
  const fakeDecoded = { isKachingSample: true };

  function attachDecodedAudio(h, onPlay) {
    const BaseAC = h.win.AudioContext;
    h.win.AudioContext = class extends BaseAC {
      decodeAudioData() { return Promise.resolve(fakeDecoded); }
      createBufferSource() {
        const src = super.createBufferSource();
        const origStart = src.start.bind(src);
        src.start = () => {
          if (src.buffer === fakeDecoded && onPlay) onPlay(src.buffer);
          origStart();
        };
        return src;
      }
    };
  }

  // Muted default must not fetch audio asset even when decodeAudioData exists
  const mutedFetches = [];
  const hMuted = createHarness({ stored: {} });
  attachDecodedAudio(hMuted);
  hMuted.win.fetch = (url) => { mutedFetches.push(url); return Promise.resolve({ ok: true, arrayBuffer: () => Promise.resolve(new ArrayBuffer(8)) }); };
  hMuted.run(APP_JS);
  hMuted.win.rapiraSfx.play('crack');
  hMuted.win.rapiraSfx.play('kaching');
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(mutedFetches, [], 'muted sound must never fetch /audio/kaching.mp3');

  // Enabled sound preloads once on crack and plays cached decoded buffer on kaching
  const fetches = [];
  const playedBuffers = [];
  const h = createHarness({ stored: { 'rapira-sfx': 'on' } });
  attachDecodedAudio(h, (buf) => playedBuffers.push(buf));
  h.win.fetch = (url) => {
    fetches.push(url);
    return Promise.resolve({ ok: true, arrayBuffer: () => Promise.resolve(new ArrayBuffer(16)) });
  };
  h.run(APP_JS);
  h.win.rapiraSfx.play('crack');
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(fetches, ['/audio/kaching.mp3'], 'crack preloads /audio/kaching.mp3 once');

  h.win.rapiraSfx.play('kaching');
  h.win.rapiraSfx.play('kaching');
  assert.deepEqual(fetches, ['/audio/kaching.mp3'], 'cached kaching sample does not refetch');
  assert.equal(playedBuffers.length, 2, 'cached kaching sample plays on each kaching cue');

  // Concurrent kaching calls while fetch is pending share one request and play decoded buffer once resolved
  let concFetches = 0;
  let resolveConcFetch = null;
  const concPlayed = [];
  const hConc = createHarness({ stored: { 'rapira-sfx': 'on' } });
  attachDecodedAudio(hConc, (buf) => concPlayed.push(buf));
  hConc.win.fetch = () => {
    concFetches += 1;
    return new Promise((r) => { resolveConcFetch = () => r({ ok: true, arrayBuffer: () => Promise.resolve(new ArrayBuffer(16)) }); });
  };
  hConc.run(APP_JS);
  hConc.win.rapiraSfx.play('kaching');
  hConc.win.rapiraSfx.play('kaching');
  assert.equal(concFetches, 1, 'concurrent kaching loads share one in-flight fetch');
  resolveConcFetch();
  await new Promise((r) => setImmediate(r));
  assert.equal(concPlayed.length, 2, 'pending kaching calls play decoded buffer after load resolves');

  // Muting before pending fetch resolves suppresses deferred playback
  let resolveMuteFetch = null;
  const mutePlayed = [];
  const hMidMute = createHarness({ stored: { 'rapira-sfx': 'on' } });
  attachDecodedAudio(hMidMute, (buf) => mutePlayed.push(buf));
  hMidMute.win.fetch = () => new Promise((r) => {
    resolveMuteFetch = () => r({ ok: true, arrayBuffer: () => Promise.resolve(new ArrayBuffer(16)) });
  });
  hMidMute.run(APP_JS);
  hMidMute.win.rapiraSfx.play('kaching');
  hMidMute.soundBtn.dispatchEvent({ type: 'click', bubbles: true });
  resolveMuteFetch();
  await new Promise((r) => setImmediate(r));
  assert.equal(mutePlayed.length, 0, 'muting while fetch is pending blocks deferred kaching playback');

  // HTTP 404 falls back to procedural Web Audio synthesis without refetching on later hits
  let failFetches = 0;
  let failArrayBuffers = 0;
  const failPlayed = [];
  const hFail = createHarness({ stored: { 'rapira-sfx': 'on' } });
  attachDecodedAudio(hFail, (buf) => failPlayed.push(buf));
  hFail.win.fetch = () => {
    failFetches += 1;
    return Promise.resolve({
      ok: false,
      status: 404,
      arrayBuffer: () => { failArrayBuffers += 1; return Promise.resolve(new ArrayBuffer(16)); },
    });
  };
  hFail.run(APP_JS);
  hFail.win.rapiraSfx.play('kaching');
  await new Promise((r) => setImmediate(r));
  assert.equal(failArrayBuffers, 0, 'HTTP 404 response stops at !res.ok before calling arrayBuffer()');
  assert.equal(failPlayed.length, 0, 'HTTP 404 response never plays decoded buffer');
  assert.ok(hFail.audioEvents.some((e) => e.type === 'osc'), 'HTTP 404 sample fetch falls back to procedural kaching synthesis');
  hFail.win.rapiraSfx.play('crack');
  hFail.win.rapiraSfx.play('kaching');
  await new Promise((r) => setImmediate(r));
  assert.equal(failFetches, 1, 'failed /audio/kaching.mp3 fetch does not retry on later clicks');
  assert.equal(failPlayed.length, 0, 'later kaching clicks after HTTP 404 never play decoded buffer');

  // decodeAudioData rejection enters catch, falls back cleanly, and does not retry
  let decFetches = 0;
  const hDecFail = createHarness({ stored: { 'rapira-sfx': 'on' } });
  const DecAC = hDecFail.win.AudioContext;
  hDecFail.win.AudioContext = class extends DecAC {
    decodeAudioData() { return Promise.reject(new Error('corrupt audio')); }
  };
  hDecFail.win.fetch = () => {
    decFetches += 1;
    return Promise.resolve({ ok: true, arrayBuffer: () => Promise.resolve(new ArrayBuffer(16)) });
  };
  hDecFail.run(APP_JS);
  hDecFail.win.rapiraSfx.play('kaching');
  await new Promise((r) => setImmediate(r));
  assert.ok(hDecFail.audioEvents.some((e) => e.type === 'osc'), 'decodeAudioData rejection falls back to procedural synthesis');
  hDecFail.win.rapiraSfx.play('boom');
  hDecFail.win.rapiraSfx.play('kaching');
  await new Promise((r) => setImmediate(r));
  assert.equal(decFetches, 1, 'decodeAudioData rejection marks kaching sample failed without retrying');
});

test('home-sim server click cracks, explodes, dispatches technician replacement with bow, -1k$, rapira drops, and replay reset', () => {
  const noop = () => {};
  let rafCb = null;
  const sfx = [];
  const texts = [];
  const assignedColors = [];
  const invalidAlphas = [];
  const drawCalls = [];
  const crossXs = [];
  let offscreenCount = 0;

  function makeRecordingCtx(isMain, textSink) {
    let curMoveX = null;
    let curMoveY = null;
    return {
      _fill: '', _stroke: '', _alpha: 1, lineWidth: 1, font: '',
      set globalAlpha(v) {
        this._alpha = v;
        if (typeof v !== 'number' || Number.isNaN(v) || v < 0 || v > 1) invalidAlphas.push(v);
      },
      get globalAlpha() { return this._alpha; },
      set fillStyle(v) { this._fill = v; assignedColors.push(String(v)); },
      get fillStyle() { return this._fill; },
      set strokeStyle(v) { this._stroke = v; assignedColors.push(String(v)); },
      get strokeStyle() { return this._stroke; },
      save: noop, restore: noop, scale: noop, beginPath: noop,
      moveTo(x, y) { curMoveX = x; curMoveY = y; },
      lineTo(x, y) {
        if (isMain && curMoveX !== null && Math.abs((x - curMoveX) - 9) < 0.2 && Math.abs((y - curMoveY) - 9) < 0.2) {
          crossXs.push((curMoveX + x) * 0.5);
        }
      },
      stroke: noop, strokeRect: noop, fillRect: noop, setLineDash: noop,
      drawImage(...args) {
        if (!isMain) return;
        const img = args[0];
        const dx = args.length >= 9 ? args[5] : args[1];
        drawCalls.push({ img, dx, argCount: args.length, w: img && img.width, h: img && img.height });
      },
      fillText(t) { if (textSink) textSink.push(String(t)); },
    };
  }

  const ctx = makeRecordingCtx(true, texts);
  const h = createHarness({ reducedMotion: false });
  h.win.requestAnimationFrame = (cb) => { rafCb = cb; return 1; };
  h.win.cancelAnimationFrame = () => { rafCb = null; };
  h.win.rapiraSfx = { play(name) { sfx.push(name); } };
  h.win.getComputedStyle = () => ({
    getPropertyValue(name) {
      if (name === '--bg-subtle') return 'light-dark(#dedcd6, #181714)';
      if (name === '--ink-strong') return 'light-dark(#141311, #f5f3ef)';
      if (name === '--ink-muted') return 'light-dark(#5c5850, #989288)';
      if (name === '--accent') return 'light-dark(#a8421a, #e87344)';
      if (name === '--bad') return 'light-dark(#b82924, #f2544b)';
      if (name === '--warn') return 'light-dark(#8c500c, #e5a349)';
      if (name === '--good') return 'light-dark(#1f7339, #5fd38d)';
      if (name === '--tag-grpc-fg') return 'light-dark(#0d5c75, #66c9e8)';
      return '';
    },
  });

  // Attach recording 2D contexts to all offscreen canvases so plate and technician baking execute
  const origCreate = h.doc.createElement.bind(h.doc);
  h.doc.createElement = (tag) => {
    const el = origCreate(tag);
    if (tag === 'canvas') {
      offscreenCount += 1;
      el._offId = offscreenCount;
      el.getContext = () => makeRecordingCtx(false);
    }
    return el;
  };

  const fig = h.doc.createElement('figure');
  fig.setAttribute('data-figure', 'server-load');
  fig.setAttribute('data-sim', 'server-load');
  fig.setAttribute('data-mode', 'sapi');
  const sapiBtn = h.doc.createElement('button');
  sapiBtn.setAttribute('data-sim-mode', 'sapi');
  const rapiraBtn = h.doc.createElement('button');
  rapiraBtn.setAttribute('data-sim-mode', 'rapira');
  const replayBtn = h.doc.createElement('button');
  replayBtn.setAttribute('data-sim-replay', '');
  const canvas = h.doc.createElement('canvas');
  canvas._rect = { left: 0, top: 0, right: 960, bottom: 296, width: 960, height: 296 };
  canvas.getContext = () => ctx;
  fig.appendChild(sapiBtn);
  fig.appendChild(rapiraBtn);
  fig.appendChild(replayBtn);
  fig.appendChild(canvas);
  h.body.appendChild(fig);

  h.run(HOME_SIM_JS);
  const offAfterInit = offscreenCount;

  // Hover toggles cursor class only over an intact server rack
  canvas.dispatchEvent({ type: 'pointermove', clientX: 80, clientY: 140, bubbles: false });
  assert.equal(canvas.classList.contains('is-rack-hover'), false, 'empty canvas space has no rack hover class');
  canvas.dispatchEvent({ type: 'pointermove', clientX: 794, clientY: 96, bubbles: false });
  assert.equal(canvas.classList.contains('is-rack-hover'), true, 'hovering over a server rack adds hover class');
  canvas.dispatchEvent({ type: 'pointerleave', bubbles: false });
  assert.equal(canvas.classList.contains('is-rack-hover'), false, 'pointerleave clears hover class');

  // Clicks 1 and 2 crack the server and bake cracked plates lazily
  canvas.dispatchEvent({ type: 'click', clientX: 794, clientY: 96, bubbles: true });
  canvas.dispatchEvent({ type: 'click', clientX: 798, clientY: 92, bubbles: true });
  assert.deepEqual(sfx, ['crack', 'crack'], 'first two clicks crack the server');
  assert.ok(offscreenCount > offAfterInit, 'cracking lazily bakes cracked offscreen plates');
  assert.ok(!texts.includes('-1k$'), 'cracked server does not trigger -1k$ yet');

  // Theme switch while cracked rebakes cracked plates with resolved tokens
  const offBeforeCrackTheme = offscreenCount;
  h.root.dataset.theme = 'dark';
  h.win.dispatchEvent({ type: 'rapira:theme-change', detail: { theme: 'dark' } });
  assert.ok(offscreenCount >= offBeforeCrackTheme + 8, 'theme change rebakes cracked plate bank');

  // Click 3 blows the server up; extra click on empty bay is ignored
  canvas.dispatchEvent({ type: 'click', clientX: 794, clientY: 96, bubbles: true });
  assert.deepEqual(sfx, ['crack', 'crack', 'boom'], 'third click explodes the server');
  canvas.dispatchEvent({ type: 'click', clientX: 794, clientY: 96, bubbles: true });
  assert.deepEqual(sfx, ['crack', 'crack', 'boom'], 'clicking an empty bay while replacing is ignored');

  // Step frames to verify blast halves, theme rebake with active technician, stationary bow sprites, and rightward exit
  texts.length = 0;
  let sawPopup = false;
  let sawCost = false;
  let sawBlastHalfDraw = false;
  let kachingFrame = -1;
  let themeSwitchedWithTech = false;
  let offBeforeTechTheme = 0;
  const bowSpriteIds = new Set();
  const bowXs = [];
  const walkOutXs = [];
  let finalTechDraws = -1;
  let simMs = 0;

  for (let i = 1; i <= 110; i += 1) {
    drawCalls.length = 0;
    simMs += 40;
    const next = rafCb;
    rafCb = null;
    assert.ok(next, `frame ${i} keeps scheduling`);
    next(simMs);
    if (drawCalls.some((c) => c.argCount === 9)) sawBlastHalfDraw = true;
    const techCalls = drawCalls.filter((c) => c.w === 96 && c.h === 88);
    if (!themeSwitchedWithTech && techCalls.length > 0) {
      offBeforeTechTheme = offscreenCount;
      h.root.dataset.theme = 'light';
      h.win.dispatchEvent({ type: 'rapira:theme-change', detail: { theme: 'light' } });
      assert.ok(offscreenCount >= offBeforeTechTheme + 13, 'theme change rebakes active technician sprites');
      themeSwitchedWithTech = true;
    }
    if (kachingFrame < 0 && sfx.includes('kaching')) kachingFrame = i;
    if (kachingFrame > 0 && i > kachingFrame && i <= kachingFrame + 11 && techCalls.length > 0) {
      bowSpriteIds.add(techCalls[0].img._offId);
      bowXs.push(techCalls[0].dx);
    } else if (kachingFrame > 0 && i > kachingFrame + 14 && techCalls.length > 0) {
      walkOutXs.push(techCalls[0].dx);
    }
    if (i === 110) finalTechDraws = techCalls.length;
    if (texts.includes('-1k$')) sawPopup = true;
    if (texts.some((t) => /COST\s+-1k\$/i.test(t))) sawCost = true;
  }

  assert.equal(sawBlastHalfDraw, true, 'explosion renders flying blast halves via 9-arg drawImage');
  assert.equal(sfx.filter((x) => x === 'kaching').length, 1, 'server installation plays kaching once');
  assert.ok(bowSpriteIds.size >= 2, `bow phase cycles distinct baked bow sprites, got ${bowSpriteIds.size}`);
  assert.ok(bowXs.length >= 6 && Math.max(...bowXs) - Math.min(...bowXs) < 2, 'technician stays stationary beside rack while bowing');
  assert.ok(walkOutXs.length >= 2 && walkOutXs.at(-1) > walkOutXs[0] + 15, 'technician walks right offscreen after bowing');
  assert.equal(finalTechDraws, 0, 'technician exits canvas and is removed after walkOut');
  assert.equal(sawPopup, true, 'server installation displays -1k$ popup');
  assert.equal(sawCost, true, 'running cost counter displays COST -1k$');
  assert.match(h.liveStatus.textContent, /-1k\$/, 'screen reader status announces -1k$ replacement');

  // Newly installed server can be clicked and cracked again
  const beforeReclick = sfx.length;
  canvas.dispatchEvent({ type: 'click', clientX: 794, clientY: 96, bubbles: true });
  assert.equal(sfx[beforeReclick], 'crack', 'newly installed server is clickable again');

  // Dynamic prefers-reduced-motion switch mid-explosion completes active rack instead of stranding it
  canvas.dispatchEvent({ type: 'click', clientX: 794, clientY: 96, bubbles: true });
  canvas.dispatchEvent({ type: 'click', clientX: 794, clientY: 96, bubbles: true });
  canvas.dispatchEvent({ type: 'click', clientX: 794, clientY: 96, bubbles: true });
  h.triggerMedia('(prefers-reduced-motion: reduce)', true);
  const afterReduceSfx = sfx.length;
  canvas.dispatchEvent({ type: 'click', clientX: 794, clientY: 96, bubbles: true });
  assert.equal(sfx[afterReduceSfx], 'crack', 'rack remains clickable after enabling reduced motion mid-replacement');
  h.triggerMedia('(prefers-reduced-motion: reduce)', false);

  // Replay resets cost counter and popups on rendered frame
  texts.length = 0;
  replayBtn.dispatchEvent({ type: 'click', bubbles: true });
  simMs += 40;
  const replayNext = rafCb;
  rafCb = null;
  assert.ok(replayNext, 'replay leaves rAF loop active');
  replayNext(simMs);
  assert.ok(texts.length > 0, 'replay frame rendered canvas captions');
  assert.ok(texts.every((t) => t !== '-1k$' && !/COST\s+-/i.test(t)), 'replay clears -1k$ popup and running COST readout');

  // Rapira mode: blowing both center racks activates standby servers without drops, and preserves replacements across mode switches
  rapiraBtn.dispatchEvent({ type: 'click', bubbles: true });
  crossXs.length = 0;
  for (const ry of [96, 204]) {
    for (let k = 0; k < 3; k += 1) {
      canvas.dispatchEvent({ type: 'click', clientX: 616, clientY: ry, bubbles: true });
    }
  }
  const kachingBeforeRapira = sfx.filter((x) => x === 'kaching').length;
  texts.length = 0;
  let sawCenterDrops = false;
  for (let i = 1; i <= 220; i += 1) {
    simMs += 40;
    const next = rafCb;
    rafCb = null;
    assert.ok(next, `rapira frame ${i} keeps scheduling`);
    next(simMs);
    if (crossXs.some((x) => Math.abs(x - 616) < 8)) sawCenterDrops = true;
    if (i === 18) sapiBtn.dispatchEvent({ type: 'click', bubbles: true });
    if (i === 28) rapiraBtn.dispatchEvent({ type: 'click', bubbles: true });
  }
  assert.equal(sawCenterDrops, false, 'blowing both center racks in rapira mode fails over to standby without dropping traffic');
  assert.equal(sfx.filter((x) => x === 'kaching').length, kachingBeforeRapira + 2, 'both center replacements complete across mode switches');
  assert.ok(texts.some((t) => t === 'COST -2k$'), 'running cost updates to COST -2k$ after both center replacements');

  // Reduced motion handles repeated replacement cycles without accumulating popups or starting rAF
  const redSfx = [];
  const redTexts = [];
  let redRafs = 0;
  const hRed = createHarness({ reducedMotion: true });
  hRed.win.requestAnimationFrame = () => { redRafs += 1; return 1; };
  hRed.win.rapiraSfx = { play(name) { redSfx.push(name); } };
  hRed.win.getComputedStyle = () => ({ getPropertyValue: () => '' });
  const origRedCreate = hRed.doc.createElement.bind(hRed.doc);
  hRed.doc.createElement = (tag) => {
    const el = origRedCreate(tag);
    if (tag === 'canvas') el.getContext = () => makeRecordingCtx(false);
    return el;
  };
  const redCtx = makeRecordingCtx(false, redTexts);
  const rFig = hRed.doc.createElement('figure');
  rFig.setAttribute('data-sim', 'server-load');
  rFig.setAttribute('data-mode', 'sapi');
  const rCanvas = hRed.doc.createElement('canvas');
  rCanvas._rect = { left: 0, top: 0, right: 960, bottom: 296, width: 960, height: 296 };
  rCanvas.getContext = () => redCtx;
  rFig.appendChild(rCanvas);
  hRed.body.appendChild(rFig);
  hRed.run(HOME_SIM_JS);
  for (let cycle = 0; cycle < 2; cycle += 1) {
    rCanvas.dispatchEvent({ type: 'click', clientX: 616, clientY: 96, bubbles: true });
    rCanvas.dispatchEvent({ type: 'click', clientX: 616, clientY: 96, bubbles: true });
    redTexts.length = 0;
    rCanvas.dispatchEvent({ type: 'click', clientX: 616, clientY: 96, bubbles: true });
  }
  assert.deepEqual(redSfx, ['crack', 'crack', 'boom', 'kaching', 'crack', 'crack', 'boom', 'kaching']);
  assert.equal(redTexts.filter((t) => t === '-1k$').length, 1, 'reduced motion keeps one active -1k$ popup');
  assert.ok(redTexts.includes('COST -2k$'), 'reduced motion updates total cost');
  assert.equal(redRafs, 0, 'reduced motion never starts requestAnimationFrame');
  assert.ok(assignedColors.every((c) => !c.includes('light-dark(')), 'never assigns raw light-dark() strings across main or offscreen canvases');
  assert.deepEqual(invalidAlphas, [], 'every globalAlpha assignment stays within [0, 1]');
});

test('home-sim Rapira failover turns on standby on live destroy, ignores standby destroy, and triggers 500 errors and shaking when < 2 or 0 remain', () => {
  const noop = () => {};
  let rafCb = null;
  let simMs = 0;
  const sfx = [];
  const texts = [];
  const invalidAlphas = [];
  const assignedColors = [];
  const dropCrosses = [];
  const rackDraws = [];
  const wallDraws = [];

  function makeCtx(isMain) {
    let curMoveX = null;
    let curMoveY = null;
    return {
      _fill: '', _stroke: '', _alpha: 1, lineWidth: 1, font: '',
      set globalAlpha(v) {
        this._alpha = v;
        if (typeof v !== 'number' || Number.isNaN(v) || v < 0 || v > 1) invalidAlphas.push(v);
      },
      get globalAlpha() { return this._alpha; },
      set fillStyle(v) { this._fill = v; assignedColors.push(String(v)); },
      get fillStyle() { return this._fill; },
      set strokeStyle(v) { this._stroke = v; assignedColors.push(String(v)); },
      get strokeStyle() { return this._stroke; },
      save: noop, restore: noop, scale: noop, beginPath: noop,
      moveTo(x, y) { curMoveX = x; curMoveY = y; },
      lineTo(x, y) {
        if (isMain && curMoveX !== null && Math.abs((x - curMoveX) - 9) < 0.2 && Math.abs((y - curMoveY) - 9) < 0.2) {
          dropCrosses.push({ x: (curMoveX + x) * 0.5, y: (curMoveY + y) * 0.5 });
        }
      },
      stroke: noop, strokeRect: noop, fillRect: noop, setLineDash: noop,
      drawImage(...args) {
        if (!isMain) return;
        const img = args[0];
        if (args.length === 5) {
          const [, dx, dy, dw, dh] = args;
          if (dw === 114 && dh === 82) {
            rackDraws.push({ id: img && img._offId, dx, dy, alpha: this._alpha });
          } else if (dw === 18 && dh === 240) {
            wallDraws.push({ id: img && img._offId, dx, dy, alpha: this._alpha });
          }
        }
      },
      fillText(t) { if (isMain) texts.push(String(t)); },
    };
  }

  let offId = 0;
  let rngState = 1337;
  const seededRandom = () => {
    rngState = (Math.imul(rngState, 1664525) + 1013904223) >>> 0;
    return rngState / 4294967296;
  };
  const h = createHarness({ reducedMotion: false });
  h.win.Math = Object.assign(Object.create(Math), { random: seededRandom });
  h.win.requestAnimationFrame = (cb) => { rafCb = cb; return 1; };
  h.win.cancelAnimationFrame = () => { rafCb = null; };
  h.win.rapiraSfx = { play(name) { sfx.push(name); } };
  h.win.getComputedStyle = () => ({
    getPropertyValue(name) {
      if (name === '--bg-subtle') return 'light-dark(#dedcd6, #181714)';
      if (name === '--ink-strong') return 'light-dark(#141311, #f5f3ef)';
      if (name === '--ink-muted') return 'light-dark(#5c5850, #989288)';
      if (name === '--accent') return 'light-dark(#a8421a, #e87344)';
      if (name === '--bad') return 'light-dark(#b82924, #f2544b)';
      if (name === '--warn') return 'light-dark(#8c500c, #e5a349)';
      if (name === '--good') return 'light-dark(#1f7339, #5fd38d)';
      if (name === '--tag-grpc-fg') return 'light-dark(#0d5c75, #66c9e8)';
      return '';
    },
  });
  const origCreate = h.doc.createElement.bind(h.doc);
  h.doc.createElement = (tag) => {
    const el = origCreate(tag);
    if (tag === 'canvas') {
      offId += 1;
      el._offId = offId;
      el.getContext = () => makeCtx(false);
    }
    return el;
  };

  const fig = h.doc.createElement('figure');
  fig.setAttribute('data-figure', 'server-load');
  fig.setAttribute('data-sim', 'server-load');
  fig.setAttribute('data-mode', 'rapira');
  const hudNodes = h.doc.createElement('span');
  hudNodes.setAttribute('data-rapira-nodes', '');
  hudNodes.textContent = '2 nodes';
  const hudCpu = h.doc.createElement('strong');
  hudCpu.setAttribute('data-rapira-cpu', '');
  hudCpu.className = 'pin-good';
  hudCpu.textContent = '24%';
  const hudQueue = h.doc.createElement('strong');
  hudQueue.setAttribute('data-rapira-queue', '');
  hudQueue.className = 'pin-good';
  hudQueue.textContent = 'calm';
  const stamp = h.doc.createElement('span');
  stamp.setAttribute('data-rapira-stamp', '');
  stamp.className = 'sim-stamp is-good';
  stamp.textContent = 'CALM';
  const copy = h.doc.createElement('span');
  copy.setAttribute('data-rapira-copy', '');
  const replayBtn = h.doc.createElement('button');
  replayBtn.setAttribute('data-sim-replay', '');
  const canvas = h.doc.createElement('canvas');
  canvas._rect = { left: 0, top: 0, right: 960, bottom: 296, width: 960, height: 296 };
  canvas.getContext = () => makeCtx(true);
  fig.appendChild(hudNodes);
  fig.appendChild(hudCpu);
  fig.appendChild(hudQueue);
  fig.appendChild(stamp);
  fig.appendChild(copy);
  fig.appendChild(replayBtn);
  fig.appendChild(canvas);
  h.body.appendChild(fig);

  h.run(HOME_SIM_JS);

  function stepFrames(n) {
    for (let i = 0; i < n; i += 1) {
      texts.length = 0;
      rackDraws.length = 0;
      wallDraws.length = 0;
      simMs += 40;
      const next = rafCb;
      rafCb = null;
      assert.ok(next, 'rAF loop keeps running');
      next(simMs);
    }
  }

  function destroyAt(x, y) {
    for (let k = 0; k < 3; k += 1) {
      canvas.dispatchEvent({ type: 'click', clientX: x, clientY: y, bubbles: true });
    }
  }

  // Record active plate id (alpha === 1) vs standby plate id (alpha < 1) at initial calm state
  stepFrames(1);
  const activePlateId = rackDraws.find((d) => Math.abs(d.dx - (616 - 57)) < 2).id;
  const standbyPlateId = rackDraws.find((d) => Math.abs(d.dx - (438 - 57)) < 2).id;
  assert.notEqual(activePlateId, standbyPlateId, 'active and standby use distinct plates');
  assert.ok(texts.includes('2 ACTIVE · 4 STANDBY'));
  assert.ok(texts.includes('200 OK'));

  // 1) Destroying a standby server (col 0 top: 438, 96) does NOT affect traffic, active servers, or shaking
  dropCrosses.length = 0;
  destroyAt(438, 96);
  const centerXsDuringStandbyBlast = new Set();
  for (let i = 0; i < 20; i += 1) {
    stepFrames(1);
    const activeDraws = rackDraws.filter((d) => d.id === activePlateId);
    assert.equal(activeDraws.length, 2, 'exactly 2 original live servers stay active during standby destroy');
    const cTop = activeDraws.find((d) => Math.abs(d.dx - (616 - 57)) < 5 && Math.abs(d.dy - (96 - 41)) < 5);
    assert.ok(cTop, 'original center top server stays live');
    centerXsDuringStandbyBlast.add(cTop.dx.toFixed(2));
    assert.ok(texts.includes('2 ACTIVE · 3 STANDBY'), 'readout updates to 2 ACTIVE · 3 STANDBY');
    assert.ok(texts.includes('200 OK'), 'status remains 200 OK on standby destroy');
    assert.ok(!texts.includes('500 ERR') && !texts.includes('500'), 'standby destroy emits no 500 errors');
    assert.ok(!texts.includes('FAILOVER'), 'standby destroy does not trigger FAILOVER popup');
  }
  assert.equal(dropCrosses.length, 0, 'standby destroy drops zero requests');
  assert.equal(centerXsDuringStandbyBlast.size, 1, 'live servers do not shake when a standby server is destroyed');
  assert.equal(hudNodes.textContent, '2 nodes');
  assert.equal(hudQueue.textContent, 'calm');
  assert.equal(stamp.textContent, 'CALM');

  // 2) Destroying a live server (col 1 top: 616, 96) immediately turns on a standby server
  replayBtn.click();
  dropCrosses.length = 0;
  destroyAt(616, 96);
  let sawFailoverPopup = false;
  for (let i = 0; i < 5; i += 1) {
    stepFrames(1);
    if (texts.includes('FAILOVER')) sawFailoverPopup = true;
  }
  const activeAfterFailover = rackDraws.filter((d) => d.id === activePlateId);
  assert.equal(activeAfterFailover.length, 2, 'a standby server immediately turns on to keep 2 active servers');
  assert.ok(
    activeAfterFailover.some((d) => Math.abs(d.dx - (438 - 57)) < 4 || Math.abs(d.dx - (794 - 57)) < 4),
    'outer standby slot is now rendered with the active server plate',
  );
  assert.equal(sawFailoverPopup, true, 'live destroy displays FAILOVER popup on activated standby');
  assert.ok(texts.includes('2 ACTIVE · 3 STANDBY'), 'live destroy failover shows 2 ACTIVE · 3 STANDBY');
  assert.ok(texts.includes('200 OK'), 'live destroy failover maintains 200 OK');
  assert.ok(!texts.includes('500 ERR') && !texts.includes('500'), 'live destroy failover emits no 500 errors');
  assert.equal(dropCrosses.length, 0, 'live destroy failover drops zero requests');
  assert.equal(stamp.textContent, 'CALM');

  // Destroying all 4 standby racks keeps 2 active racks healthy with 0-standby copy
  replayBtn.click();
  for (const [sx, sy] of [[438, 96], [438, 204], [794, 96], [794, 204]]) destroyAt(sx, sy);
  stepFrames(3);
  assert.ok(texts.includes('2 ACTIVE · 0 STANDBY'), '4 destroyed standby racks show 2 ACTIVE · 0 STANDBY');
  assert.ok(texts.includes('200 OK'), '2 active racks with 0 standby still return 200 OK');
  assert.match(copy.textContent, /with 0 on standby\./, '0-standby HUD uses clean wording');

  // 3) Destroying 5 servers (leaving < 2, i.e., 1 intact) causes sustained shaking and 500 errors after blast shake decays
  replayBtn.click();
  const targets5 = [
    [438, 96], [438, 204], [616, 96], [616, 204], [794, 96],
  ];
  for (const [tx, ty] of targets5) destroyAt(tx, ty);
  stepFrames(8);
  dropCrosses.length = 0;

  let saw500TextOneLeft = false;
  let saw500ErrHeaderOneLeft = false;
  let sawOneActiveReadout = false;
  const survivorPositions = new Set();
  for (let i = 0; i < 40; i += 1) {
    stepFrames(1);
    if (texts.includes('500')) saw500TextOneLeft = true;
    if (texts.includes('500 ERR')) saw500ErrHeaderOneLeft = true;
    if (texts.includes('1 ACTIVE · 0 STANDBY')) sawOneActiveReadout = true;
    const survivor = rackDraws.find((d) => d.id === activePlateId);
    if (survivor) survivorPositions.add(`${survivor.dx.toFixed(2)}:${survivor.dy.toFixed(2)}`);
  }
  assert.equal(sawOneActiveReadout, true, 'leaving 1 server displays 1 ACTIVE · 0 STANDBY');
  assert.equal(saw500ErrHeaderOneLeft, true, 'leaving < 2 servers switches status to 500 ERR');
  assert.equal(saw500TextOneLeft, true, 'leaving < 2 servers emits floating 500 error markers');
  assert.ok(dropCrosses.length > 0, 'leaving < 2 servers drops failing requests');
  assert.ok(survivorPositions.size >= 5, `surviving single server must shake after blast decays, got ${survivorPositions.size} positions`);
  assert.equal(hudNodes.textContent, '1 node');
  assert.equal(hudQueue.textContent, '500 errors');
  assert.equal(stamp.textContent, 'DEGRADED');

  // 4) Destroying all 6 servers from a clean reset triggers fresh outage 500 errors and sustained proxy shaking
  replayBtn.click();
  for (const [tx, ty] of [...targets5, [794, 204]]) destroyAt(tx, ty);
  stepFrames(8);
  dropCrosses.length = 0;

  let sawZeroActive = false;
  let saw500AllDown = false;
  const wallPositions = new Set();
  for (let i = 0; i < 36; i += 1) {
    stepFrames(1);
    if (texts.includes('0 ACTIVE · 0 STANDBY')) sawZeroActive = true;
    if (texts.includes('500')) saw500AllDown = true;
    for (const wd of wallDraws) wallPositions.add(`${wd.dx.toFixed(2)}:${wd.dy.toFixed(2)}`);
  }
  assert.equal(sawZeroActive, true, 'all servers destroyed displays 0 ACTIVE · 0 STANDBY');
  assert.equal(saw500AllDown, true, 'all servers destroyed emits fresh 500 errors');
  assert.ok(dropCrosses.length > 0, 'all servers destroyed drops requests');
  assert.ok(wallPositions.size >= 4, `all servers destroyed shakes proxy after blast decays, got ${wallPositions.size} positions`);
  assert.equal(hudNodes.textContent, '0 nodes');
  assert.equal(stamp.textContent, 'OUTAGE');

  // Stepping forward lets technician restore >= 2 nodes and recover to 200 OK / CALM
  let recovered = false;
  for (let i = 0; i < 250; i += 1) {
    stepFrames(1);
    if (texts.includes('200 OK') && stamp.textContent === 'CALM') {
      recovered = true;
      break;
    }
  }
  assert.equal(recovered, true, 'fleet recovers to 200 OK and CALM once 2 nodes return');

  // 5) Dynamic prefers-reduced-motion during Rapira outage recovers immediately to 200 OK and CALM
  replayBtn.click();
  for (const [tx, ty] of [...targets5, [794, 204]]) destroyAt(tx, ty);
  stepFrames(12);
  assert.equal(stamp.textContent, 'OUTAGE');
  texts.length = 0;
  h.triggerMedia('(prefers-reduced-motion: reduce)', true);
  assert.ok(texts.includes('200 OK'), 'reduced-motion recovery in Rapira restores 200 OK');
  assert.ok(!texts.includes('500') && !texts.includes('FAILOVER'), 'reduced-motion recovery clears 500 and FAILOVER popups');
  assert.equal(stamp.textContent, 'CALM', 'reduced-motion recovery restores CALM stamp');
  assert.equal(hudNodes.textContent, '2 nodes', 'reduced-motion recovery restores 2 active nodes in HUD');
  h.triggerMedia('(prefers-reduced-motion: reduce)', false);

  assert.ok(assignedColors.every((c) => !c.includes('light-dark(')), 'no unresolved light-dark() tokens');
  assert.deepEqual(invalidAlphas, [], 'all globalAlpha values stay in [0, 1]');
});

test('home-sim mode-lanes bakes distinct zombie poses, cycles shamble and hit frames, and caches rebakes by palette', () => {
  const noop = () => {};
  for (const theme of ['dark', 'light']) {
    const offscreens = [];
    const invalidAlphas = [];
    const assignedColors = [];
    const mainDraws = [];
    let rafCb = null;
    const h = createHarness({ reducedMotion: false });
    h.root.dataset.theme = theme;
    h.win.requestAnimationFrame = (cb) => { rafCb = cb; return 1; };
    h.win.cancelAnimationFrame = () => { rafCb = null; };
    h.win.getComputedStyle = () => ({
      getPropertyValue(name) {
        if (name === '--bg-subtle') return 'light-dark(#dedcd6, #181714)';
        if (name === '--ink-strong') return 'light-dark(#141311, #f5f3ef)';
        if (name === '--ink-muted') return 'light-dark(#5c5850, #989288)';
        if (name === '--accent') return 'light-dark(#a8421a, #e87344)';
        if (name === '--bad') return 'light-dark(#b82924, #f2544b)';
        if (name === '--warn') return 'light-dark(#8c500c, #e5a349)';
        if (name === '--good') return 'light-dark(#1f7339, #5fd38d)';
        if (name === '--tag-release-fg') return 'light-dark(#455c1c, #a5cc66)';
        if (name === '--tag-grpc-fg') return 'light-dark(#0d5c75, #66c9e8)';
        return '';
      },
    });
    const origCreate = h.doc.createElement.bind(h.doc);
    h.doc.createElement = (tag) => {
      const el = origCreate(tag);
      if (tag === 'canvas') {
        const rec = { el, dots: 0, colors: new Set(), trunkDots: 0, coords: [] };
        offscreens.push(rec);
        el.getContext = () => ({
          _fill: '', _stroke: '', _alpha: 1, lineWidth: 1, font: '',
          set globalAlpha(v) {
            this._alpha = v;
            if (typeof v !== 'number' || Number.isNaN(v) || v < 0 || v > 1) invalidAlphas.push(v);
          },
          get globalAlpha() { return this._alpha; },
          set fillStyle(v) { this._fill = v; assignedColors.push(String(v)); },
          get fillStyle() { return this._fill; },
          set strokeStyle(v) { this._stroke = v; assignedColors.push(String(v)); },
          get strokeStyle() { return this._stroke; },
          save: noop, restore: noop, scale: noop, beginPath: noop, moveTo: noop, lineTo: noop,
          stroke: noop, strokeRect: noop, drawImage: noop, setLineDash: noop, fillText: noop,
          fillRect(x, y) {
            rec.dots += 1;
            rec.colors.add(this._fill);
            rec.coords.push(`${x.toFixed(1)},${y.toFixed(1)},${this._fill}`);
            if (x >= 6 && x <= 17 && y >= 4 && y <= 15.5) rec.trunkDots += 1;
          },
        });
      }
      return el;
    };

    const fig = h.doc.createElement('figure');
    fig.setAttribute('data-figure', 'home-modes');
    fig.setAttribute('data-sim', 'mode-lanes');
    fig.setAttribute('data-mode', 'classic');
    const canvas = h.doc.createElement('canvas');
    canvas.getContext = () => ({
      _fill: '', _stroke: '', _alpha: 1, lineWidth: 1, font: '',
      set globalAlpha(v) {
        this._alpha = v;
        if (typeof v !== 'number' || Number.isNaN(v) || v < 0 || v > 1) invalidAlphas.push(v);
      },
      get globalAlpha() { return this._alpha; },
      set fillStyle(v) { this._fill = v; assignedColors.push(String(v)); },
      get fillStyle() { return this._fill; },
      set strokeStyle(v) { this._stroke = v; assignedColors.push(String(v)); },
      get strokeStyle() { return this._stroke; },
      save: noop, restore: noop, scale: noop, beginPath: noop, moveTo: noop, lineTo: noop,
      stroke: noop, strokeRect: noop, fillRect: noop, setLineDash: noop, fillText: noop,
      drawImage(img) { mainDraws.push(img); },
    });
    fig.appendChild(canvas);
    h.body.appendChild(fig);

    h.run(HOME_SIM_JS);

    const zombieCanvases = offscreens.filter((o) => o.el !== canvas && o.el.width >= 88 && o.el.height >= 84 && o.el.width <= 120 && o.el.height <= 120);
    assert.equal(zombieCanvases.length, 5, `${theme}: expected 5 zombie sprites (4 shamble + 1 hit), found ${zombieCanvases.length}`);
    const fingerprints = new Set();
    for (const zc of zombieCanvases) {
      assert.ok(zc.dots >= 400, `${theme}: expected detailed halftone zombie with >=400 dots, got ${zc.dots}`);
      assert.ok(zc.colors.size >= 4, `${theme}: expected zombie sprite to use >=4 distinct palette colors, got ${zc.colors.size}`);
      assert.ok(zc.trunkDots >= 18, `${theme}: expected zombie trunk dots in front of face (>=18), got ${zc.trunkDots}`);
      fingerprints.add(zc.coords.join(';'));
    }
    assert.equal(fingerprints.size, 5, `${theme}: all 4 shamble frames and hit frame must render distinct pixel poses`);

    // Step animation frames to verify all 4 shamble sprites and the hit sprite are drawn
    const drawnZombies = new Set();
    const zombieSet = new Set(zombieCanvases.map((z) => z.el));
    let simMs = 0;
    for (let f = 1; f <= 80; f += 1) {
      mainDraws.length = 0;
      simMs += 40;
      const next = rafCb;
      rafCb = null;
      assert.ok(next, `${theme}: mode-lanes rAF keeps scheduling`);
      next(simMs);
      for (const img of mainDraws) {
        if (zombieSet.has(img)) drawnZombies.add(img);
      }
    }
    assert.equal(drawnZombies.size, 5, `${theme}: live loop must draw all 4 shamble frames and the hit sprite`);

    // Unchanged theme on pageshow and theme-change reuses cached sprites; theme flip rebakes
    const offBeforeUnchanged = offscreens.length;
    h.win.dispatchEvent({ type: 'pageshow' });
    h.win.dispatchEvent({ type: 'rapira:theme-change' });
    assert.equal(offscreens.length, offBeforeUnchanged, `${theme}: unchanged palette reuses cached sprites`);

    h.root.dataset.theme = theme === 'dark' ? 'light' : 'dark';
    h.win.dispatchEvent({ type: 'rapira:theme-change' });
    assert.equal(offscreens.length, offBeforeUnchanged + 7, `${theme}: theme switch rebakes 2 warriors + 5 zombies`);

    assert.ok(assignedColors.every((c) => !c.includes('light-dark(')), `${theme}: no raw light-dark() strings`);
    assert.deepEqual(invalidAlphas, [], `${theme}: all globalAlpha assignments stay in [0, 1]`);
  }
});
