(function () {
  'use strict';

  var THEME_KEY = 'rapira-v2-theme';
  var SFX_KEY = 'rapira-sfx';
  var STEP_INTERVAL_MS = 4500;
  var TICK_COOLDOWN_MS = 45;
  var COPY_RESET_MS = 2000;
  var MASTER_GAIN = 0.45;
  var WASH_DURATION_MS = 600;
  var WASH_EASING = 'cubic-bezier(0.3, 0.5, 0.3, 1)';
  var MAX_RESULTS = 8;

  var doc = document;
  var root = doc.documentElement;
  var metaColorScheme = doc.querySelector('meta[name="color-scheme"]');
  var liveStatus = doc.getElementById('live-status');
  var reducedMotionMql = typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-reduced-motion: reduce)')
    : null;
  var darkOsMql = typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-color-scheme: dark)')
    : null;
  var reducedMotion = Boolean(reducedMotionMql && reducedMotionMql.matches);
  var latestWash = 0;

  function storageGet(key) {
    try {
      return window.localStorage.getItem(key);
    } catch (err) {
      return null;
    }
  }

  function storageSet(key, value) {
    try {
      window.localStorage.setItem(key, value);
    } catch (err) {
      /* Ignore storage failures in restricted contexts. */
    }
  }

  function announce(msg) {
    if (!liveStatus || !msg) return;
    liveStatus.textContent = '';
    liveStatus.textContent = msg;
  }

  /* Theme controller + circular View Transitions wash */
  function readStoredTheme() {
    var val = storageGet(THEME_KEY);
    return val === 'light' || val === 'dark' ? val : null;
  }

  function getOsTheme() {
    return darkOsMql && darkOsMql.matches ? 'dark' : 'light';
  }

  function syncThemeControls(theme) {
    var nextLabel = theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme';
    var btns = doc.querySelectorAll('[data-action="toggle-theme"]');
    for (var i = 0; i < btns.length; i += 1) {
      btns[i].setAttribute('aria-label', nextLabel);
      btns[i].setAttribute('title', nextLabel);
    }
  }

  function applyTheme(theme) {
    root.dataset.theme = theme;
    if (metaColorScheme) {
      metaColorScheme.content = theme;
      metaColorScheme.setAttribute('content', theme);
    }
    syncThemeControls(theme);
    if (typeof window.CustomEvent === 'function' && typeof window.dispatchEvent === 'function') {
      window.dispatchEvent(new window.CustomEvent('rapira:theme-change', { detail: { theme: theme } }));
    } else if (typeof window.dispatchEvent === 'function') {
      window.dispatchEvent({ type: 'rapira:theme-change', detail: { theme: theme } });
    }
  }

  function toggleTheme(event, trigger) {
    var current = root.dataset.theme === 'dark' ? 'dark' : 'light';
    var next = current === 'dark' ? 'light' : 'dark';
    storageSet(THEME_KEY, next);

    if (typeof doc.startViewTransition !== 'function' || reducedMotion) {
      applyTheme(next);
      announce('Switched to ' + next + ' theme.');
      return;
    }

    var vw = window.innerWidth || 1000;
    var vh = window.innerHeight || 800;
    var x = vw / 2;
    var y = vh / 2;
    if (event && event.detail !== 0 && typeof event.clientX === 'number' && typeof event.clientY === 'number') {
      x = event.clientX;
      y = event.clientY;
    } else if (trigger && typeof trigger.getBoundingClientRect === 'function') {
      var rect = trigger.getBoundingClientRect();
      x = rect.left + rect.width / 2;
      y = rect.top + rect.height / 2;
    }
    var radius = Math.hypot(Math.max(x, vw - x), Math.max(y, vh - y));
    var token = ++latestWash;
    root.dataset.themeWash = '';

    var vt = doc.startViewTransition(function () {
      applyTheme(next);
    });
    if (vt && vt.ready && typeof vt.ready.then === 'function') {
      vt.ready.then(function () {
        if (latestWash !== token) return;
        if (typeof root.animate === 'function') {
          root.animate(
            {
              clipPath: [
                'circle(0px at ' + x + 'px ' + y + 'px)',
                'circle(' + radius + 'px at ' + x + 'px ' + y + 'px)',
              ],
            },
            {
              duration: WASH_DURATION_MS,
              easing: WASH_EASING,
              pseudoElement: '::view-transition-new(root)',
              fill: 'forwards',
            }
          );
        }
      }).catch(function () {
        /* Ignore cancelled view transitions. */
      });
    }
    if (vt && vt.finished && typeof vt.finished.finally === 'function') {
      vt.finished.finally(function () {
        if (latestWash === token) {
          delete root.dataset.themeWash;
        }
      });
    }
    announce('Switched to ' + next + ' theme.');
  }

  var initialTheme = readStoredTheme() || (root.dataset.theme === 'dark' ? 'dark' : getOsTheme());
  applyTheme(initialTheme);

  if (darkOsMql && typeof darkOsMql.addEventListener === 'function') {
    darkOsMql.addEventListener('change', function (e) {
      if (!readStoredTheme()) {
        applyTheme(e.matches ? 'dark' : 'light');
      }
    });
  }

  window.addEventListener('storage', function (e) {
    if (e.key === THEME_KEY || e.key === null) {
      applyTheme(readStoredTheme() || getOsTheme());
    }
  });

  /* Procedural Web Audio SFX and CC0 1.0 cash-register foley (Freesound 184438 by CapsLok) */
  var KACHING_URL = '/audio/kaching.mp3';
  var soundEnabled = storageGet(SFX_KEY) === 'on';
  var audioCtx = null;
  var masterGain = null;
  var noiseBuffer = null;
  var kachingBuffer = null;
  var kachingLoading = null;
  var kachingFailed = false;
  var lastTickAt = 0;
  var unlockAttached = false;

  function syncSoundControls() {
    var btns = doc.querySelectorAll('[data-action="toggle-sound"]');
    var label = soundEnabled ? 'Mute sound effects' : 'Enable sound effects';
    for (var i = 0; i < btns.length; i += 1) {
      btns[i].setAttribute('aria-pressed', soundEnabled ? 'true' : 'false');
      btns[i].setAttribute('aria-label', label);
      btns[i].setAttribute('title', label);
    }
  }

  function removeUnlockListeners() {
    if (!unlockAttached) return;
    doc.removeEventListener('pointerdown', onFirstGesture);
    doc.removeEventListener('keydown', onFirstGesture);
    unlockAttached = false;
  }

  function attachUnlockListeners() {
    if (unlockAttached || !soundEnabled || typeof window.AudioContext !== 'function') return;
    doc.addEventListener('pointerdown', onFirstGesture);
    doc.addEventListener('keydown', onFirstGesture);
    unlockAttached = true;
  }

  function ensureAudio() {
    if (!soundEnabled || typeof window.AudioContext !== 'function') return null;
    if (!audioCtx) {
      try {
        audioCtx = new window.AudioContext();
        var comp = audioCtx.createDynamicsCompressor();
        comp.threshold.value = -8;
        comp.knee.value = 6;
        comp.ratio.value = 12;
        comp.attack.value = 0.002;
        comp.release.value = 0.08;
        masterGain = audioCtx.createGain();
        masterGain.gain.value = MASTER_GAIN;
        masterGain.connect(comp);
        comp.connect(audioCtx.destination);
        var len = Math.floor(audioCtx.sampleRate * 0.5);
        noiseBuffer = audioCtx.createBuffer(1, len, audioCtx.sampleRate);
        var data = noiseBuffer.getChannelData(0);
        for (var i = 0; i < len; i += 1) {
          data[i] = Math.random() * 2 - 1;
        }
      } catch (err) {
        return null;
      }
    }
    if (audioCtx.state === 'suspended' && typeof audioCtx.resume === 'function') {
      audioCtx.resume().then(function () {
        if (audioCtx && audioCtx.state === 'running') {
          removeUnlockListeners();
        }
      }).catch(function () {});
    }
    if (audioCtx.state === 'running') {
      removeUnlockListeners();
    }
    return audioCtx;
  }

  function onFirstGesture() {
    ensureAudio();
  }

  function playNoiseBurst(t, freq, q, dur, peak, filterType) {
    var ctx = audioCtx;
    if (!ctx || !noiseBuffer || !masterGain) return;
    var src = ctx.createBufferSource();
    src.buffer = noiseBuffer;
    var filter = ctx.createBiquadFilter();
    filter.type = filterType || 'bandpass';
    filter.frequency.value = freq;
    filter.Q.value = q;
    var gain = ctx.createGain();
    gain.gain.setValueAtTime(peak, t);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(masterGain);
    src.start(t);
    src.stop(t + dur);
  }

  function playSineSweep(t, startFreq, endFreq, dur, peak, waveType) {
    var ctx = audioCtx;
    if (!ctx || !masterGain) return;
    var osc = ctx.createOscillator();
    osc.type = waveType || 'sine';
    osc.frequency.setValueAtTime(startFreq, t);
    osc.frequency.exponentialRampToValueAtTime(endFreq, t + dur);
    var gain = ctx.createGain();
    gain.gain.setValueAtTime(peak, t);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(gain);
    gain.connect(masterGain);
    osc.start(t);
    osc.stop(t + dur);
  }

  function nowMs() {
    return window.performance && typeof window.performance.now === 'function'
      ? window.performance.now()
      : Date.now();
  }

  function playSound(name, fromAuto) {
    if (!soundEnabled) return;
    var ctx = fromAuto ? audioCtx : ensureAudio();
    if (!ctx || ctx.state !== 'running') return;
    var t = ctx.currentTime;
    if (name === 'tick') {
      var ts = nowMs();
      if (ts - lastTickAt < TICK_COOLDOWN_MS) return;
      lastTickAt = ts;
      playNoiseBurst(t, 5400, 3.2, 0.025, 0.08, 'bandpass');
      playSineSweep(t, 2600, 1400, 0.022, 0.04);
    } else if (name === 'toggle') {
      playNoiseBurst(t, 2200, 2.5, 0.032, 0.11, 'bandpass');
      playNoiseBurst(t + 0.028, 3800, 2.8, 0.03, 0.09, 'bandpass');
    } else if (name === 'release') {
      playNoiseBurst(t, 4600, 2.2, 0.045, 0.12, 'bandpass');
      playSineSweep(t, 3200, 2000, 0.05, 0.06);
    } else if (name === 'drop') {
      playSineSweep(t, 250, 135, 0.14, 0.14);
      playNoiseBurst(t, 650, 1.4, 0.08, 0.07, 'lowpass');
    } else if (name === 'rise') {
      playSineSweep(t, 330, 520, 0.14, 0.13);
      playNoiseBurst(t, 5200, 2.0, 0.05, 0.06, 'bandpass');
    } else if (name === 'crack') {
      loadKaching(ctx);
      /* Heavy chassis impact, metal tear, and fracture snap */
      playSineSweep(t, 280, 44, 0.12, 1.3, 'triangle');
      playSineSweep(t, 860, 115, 0.10, 0.9, 'sawtooth');
      playSineSweep(t + 0.012, 1920, 380, 0.06, 0.55, 'square');
      playNoiseBurst(t, 1400, 0.65, 0.09, 1.4, 'lowpass');
      playNoiseBurst(t + 0.005, 3000, 0.95, 0.08, 1.3, 'bandpass');
      playNoiseBurst(t + 0.03, 5000, 1.4, 0.065, 1.1, 'bandpass');
      playNoiseBurst(t + 0.054, 7600, 1.8, 0.05, 0.7, 'bandpass');
    } else if (name === 'boom') {
      loadKaching(ctx);
      /* Low-frequency blast drop, wide explosion noise, and debris bursts */
      playSineSweep(t, 210, 24, 0.44, 1.2, 'triangle');
      playSineSweep(t, 480, 42, 0.26, 0.7, 'sawtooth');
      playNoiseBurst(t, 720, 0.65, 0.46, 1.2, 'lowpass');
      playNoiseBurst(t + 0.01, 2400, 0.95, 0.20, 0.95, 'bandpass');
      playNoiseBurst(t + 0.055, 5200, 1.5, 0.15, 0.6, 'bandpass');
    } else if (name === 'kaching') {
      if (kachingBuffer) {
        playDecodedBuffer(ctx, kachingBuffer, 1.15);
      } else if (canFetchKaching(ctx)) {
        loadKaching(ctx).then(function (buf) {
          if (!soundEnabled || ctx.state !== 'running') return;
          if (buf) playDecodedBuffer(ctx, buf, 1.15);
          else playKachingFallback(ctx.currentTime);
        });
      } else {
        playKachingFallback(t);
      }
    }
  }

  function canFetchKaching(ctx) {
    return !kachingFailed && typeof window.fetch === 'function' && typeof ctx.decodeAudioData === 'function';
  }

  function loadKaching(ctx) {
    if (kachingBuffer) return Promise.resolve(kachingBuffer);
    if (kachingLoading) return kachingLoading;
    if (!canFetchKaching(ctx)) return Promise.resolve(null);
    kachingLoading = window.fetch(KACHING_URL).then(function (res) {
      if (!res || !res.ok) return null;
      return res.arrayBuffer();
    }).then(function (ab) {
      if (!ab) return null;
      return ctx.decodeAudioData(ab);
    }).then(function (decoded) {
      if (decoded) kachingBuffer = decoded;
      else kachingFailed = true;
      kachingLoading = null;
      return kachingBuffer;
    }).catch(function () {
      kachingFailed = true;
      kachingLoading = null;
      return null;
    });
    return kachingLoading;
  }

  function playDecodedBuffer(ctx, buf, peak) {
    if (!masterGain) return;
    var src = ctx.createBufferSource();
    src.buffer = buf;
    var gain = ctx.createGain();
    gain.gain.setValueAtTime(peak, ctx.currentTime);
    src.connect(gain);
    gain.connect(masterGain);
    src.start(ctx.currentTime);
  }

  function playKachingFallback(t) {
    playNoiseBurst(t, 1650, 1.6, 0.022, 0.78, 'bandpass');
    playNoiseBurst(t + 0.004, 4200, 2.2, 0.018, 0.62, 'bandpass');
    playNoiseBurst(t + 0.042, 2600, 1.4, 0.042, 0.72, 'bandpass');
    playNoiseBurst(t + 0.072, 5400, 2.0, 0.052, 0.65, 'highpass');
    playNoiseBurst(t + 0.105, 1900, 1.2, 0.028, 0.85, 'bandpass');
    playSineSweep(t + 0.088, 5420, 5405, 0.14, 0.10);
    playSineSweep(t + 0.088, 9120, 9090, 0.09, 0.055);
    playSineSweep(t + 0.112, 6180, 6160, 0.15, 0.11);
    playSineSweep(t + 0.112, 10240, 10200, 0.09, 0.055);
    playNoiseBurst(t + 0.128, 8600, 2.6, 0.018, 0.52, 'bandpass');
    playSineSweep(t + 0.128, 2637, 2634, 1.22, 0.34);
    playSineSweep(t + 0.128, 2644, 2640, 1.15, 0.19);
    playSineSweep(t + 0.128, 5274, 5266, 0.58, 0.12);
    playSineSweep(t + 0.128, 7280, 7260, 0.28, 0.065);
    playSineSweep(t + 0.128, 7911, 7892, 0.22, 0.045);
    playSineSweep(t + 0.158, 4860, 4848, 0.17, 0.095);
    playSineSweep(t + 0.158, 8320, 8295, 0.10, 0.05);
    playSineSweep(t + 0.205, 6540, 6525, 0.16, 0.085);
    playSineSweep(t + 0.205, 10680, 10640, 0.09, 0.045);
    playSineSweep(t + 0.265, 5690, 5678, 0.15, 0.07);
    playSineSweep(t + 0.33, 6220, 6208, 0.14, 0.05);
  }

  window.rapiraSfx = {
    play: function (name) {
      playSound(name, false);
    },
  };

  syncSoundControls();
  attachUnlockListeners();

  /* Independent per-button copy helper */
  var copyTimers = new WeakMap();

  function markCopied(btn) {
    var copiedLabel = btn.getAttribute('data-copied') || 'Copied';
    var baseLabel = btn.getAttribute('data-label') || btn.textContent || 'Copy';
    btn.setAttribute('data-label', baseLabel);
    btn.textContent = copiedLabel;
    var prev = copyTimers.get(btn);
    if (prev) window.clearTimeout(prev);
    var id = window.setTimeout(function () {
      btn.textContent = baseLabel;
      copyTimers.delete(btn);
    }, COPY_RESET_MS);
    copyTimers.set(btn, id);
    playSound('release', false);
    announce(copiedLabel);
  }

  function copyText(text, btn) {
    if (!navigator.clipboard || typeof navigator.clipboard.writeText !== 'function') {
      announce('Clipboard access is unavailable.');
      return;
    }
    navigator.clipboard.writeText(text).then(function () {
      if (btn) markCopied(btn);
    }).catch(function () {
      announce('Failed to copy text.');
    });
  }

  window.rapiraCopy = copyText;

  /* WAI-ARIA tablist keyboard helper */
  function focusTabAt(tabs, index) {
    var len = tabs.length;
    if (!len) return;
    var target = tabs[(index + len) % len];
    if (typeof target.focus === 'function') target.focus();
    if (typeof target.click === 'function') target.click();
  }

  function handleTablistKeydown(event, selector) {
    var target = event.target instanceof Element ? event.target : null;
    if (!target) return false;
    var tab = target.closest(selector);
    if (!tab) return false;
    var list = tab.closest('[role="tablist"]');
    if (!list) return false;
    var tabs = list.querySelectorAll(selector);
    var idx = -1;
    for (var i = 0; i < tabs.length; i += 1) {
      if (tabs[i] === tab) { idx = i; break; }
    }
    if (idx < 0) return false;
    if (event.key === 'ArrowRight') {
      event.preventDefault();
      focusTabAt(tabs, idx + 1);
      return true;
    }
    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      focusTabAt(tabs, idx - 1);
      return true;
    }
    if (event.key === 'Home') {
      event.preventDefault();
      focusTabAt(tabs, 0);
      return true;
    }
    if (event.key === 'End') {
      event.preventDefault();
      focusTabAt(tabs, tabs.length - 1);
      return true;
    }
    return false;
  }

  /* Figure stepper and mode-tab controller */
  var stepperEntries = [];
  var visibleMap = new WeakMap();
  var intersectionObserver = typeof window.IntersectionObserver === 'function'
    ? new window.IntersectionObserver(function (entries) {
        for (var i = 0; i < entries.length; i += 1) {
          visibleMap.set(entries[i].target, Boolean(entries[i].isIntersecting));
        }
      })
    : null;

  function setStepperStep(entry, step, manual) {
    var total = entry.buttons.length;
    if (!total) return;
    entry.fig.dataset.step = String(step);
    var chosen = null;
    for (var i = 0; i < total; i += 1) {
      var btn = entry.buttons[i];
      var match = Number(btn.getAttribute('data-figure-step')) === step;
      btn.setAttribute('aria-selected', match ? 'true' : 'false');
      if (match) chosen = btn;
    }
    if (manual) {
      entry.fig.dataset.paused = 'true';
      entry.paused = true;
      var label = chosen ? (chosen.getAttribute('data-announce') || chosen.textContent.trim()) : ('Step ' + step);
      announce(label);
    }
    var cue = step === 1 && entry.fig.dataset.figure === 'perf-pipeline'
      ? 'drop'
      : (step === total ? 'rise' : 'tick');
    playSound(cue, !manual);
  }

  var figures = doc.querySelectorAll('[data-figure]');
  for (var fi = 0; fi < figures.length; fi += 1) {
    (function (fig) {
      var stepBtns = fig.querySelectorAll('[data-figure-step]');
      if (!stepBtns.length) return;
      var entry = {
        fig: fig,
        buttons: stepBtns,
        paused: reducedMotion || fig.dataset.paused === 'true',
        hovering: false,
        focused: false,
      };
      if (entry.paused) {
        fig.dataset.paused = 'true';
      }
      if (intersectionObserver) {
        visibleMap.set(fig, false);
        intersectionObserver.observe(fig);
      } else {
        visibleMap.set(fig, true);
      }
      fig.addEventListener('mouseenter', function () { entry.hovering = true; });
      fig.addEventListener('mouseleave', function () { entry.hovering = false; });
      fig.addEventListener('focusin', function () { entry.focused = true; });
      fig.addEventListener('focusout', function (e) {
        if (e.relatedTarget && fig.contains(e.relatedTarget)) return;
        entry.focused = false;
      });
      stepperEntries.push(entry);
    })(figures[fi]);
  }

  if (stepperEntries.length > 0 && typeof window.setInterval === 'function') {
    window.setInterval(function () {
      if (doc.hidden || reducedMotion) return;
      for (var i = 0; i < stepperEntries.length; i += 1) {
        var entry = stepperEntries[i];
        if (entry.paused || entry.hovering || entry.focused) continue;
        if (!visibleMap.get(entry.fig)) continue;
        var cur = Number(entry.fig.dataset.step) || 1;
        var next = cur >= entry.buttons.length ? 1 : cur + 1;
        setStepperStep(entry, next, false);
      }
    }, STEP_INTERVAL_MS);
  }

  if (reducedMotionMql && typeof reducedMotionMql.addEventListener === 'function') {
    reducedMotionMql.addEventListener('change', function (e) {
      reducedMotion = Boolean(e.matches);
      if (reducedMotion) {
        for (var i = 0; i < stepperEntries.length; i += 1) {
          stepperEntries[i].paused = true;
          stepperEntries[i].fig.dataset.paused = 'true';
        }
      }
    });
  }

  /* Code groups & homepage install bar tabs */
  function initTabGroup(group, panelSelector, tabClass) {
    var tablist = group.querySelector('[role="tablist"]');
    var panels = group.querySelectorAll(panelSelector);
    if (!tablist || !panels.length) return;
    if (!tablist.querySelector('[role="tab"]')) {
      for (var i = 0; i < panels.length; i += 1) {
        var btn = doc.createElement('button');
        btn.type = 'button';
        btn.className = tabClass;
        btn.setAttribute('role', 'tab');
        btn.setAttribute('data-tab-index', String(i));
        btn.setAttribute('aria-selected', i === 0 ? 'true' : 'false');
        btn.textContent = panels[i].getAttribute('data-tab-label') || ('Tab ' + (i + 1));
        tablist.appendChild(btn);
      }
    }
    for (var j = 0; j < panels.length; j += 1) {
      if (j === 0) panels[j].removeAttribute('hidden');
      else panels[j].setAttribute('hidden', '');
    }
  }

  var codeGroups = doc.querySelectorAll('[data-code-group]');
  for (var cgi = 0; cgi < codeGroups.length; cgi += 1) {
    initTabGroup(codeGroups[cgi], '.code-group-panel', 'code-group-tab');
  }

  var installBars = doc.querySelectorAll('[data-install-bar]');
  for (var ibi = 0; ibi < installBars.length; ibi += 1) {
    initTabGroup(installBars[ibi], '.install-panel', 'install-tab');
  }

  function activateGroupTab(tab) {
    var group = tab.closest('[data-code-group], [data-install-bar]');
    if (!group) return;
    var tabs = group.querySelectorAll('[role="tab"]');
    var panels = group.querySelectorAll('[role="tabpanel"]');
    var idx = Number(tab.getAttribute('data-tab-index'));
    if (Number.isNaN(idx)) return;
    for (var i = 0; i < tabs.length; i += 1) {
      tabs[i].setAttribute('aria-selected', i === idx ? 'true' : 'false');
    }
    for (var j = 0; j < panels.length; j += 1) {
      if (j === idx) panels[j].removeAttribute('hidden');
      else panels[j].setAttribute('hidden', '');
    }
    playSound('toggle', false);
    announce(tab.textContent.trim());
  }

  /* Native <dialog closedby="any"> Pagefind search modal */
  var searchDialog = doc.getElementById('search-modal');
  var searchForm = searchDialog ? searchDialog.querySelector('.search-form') : null;
  var searchInput = doc.getElementById('search-input');
  var searchStatus = doc.getElementById('search-status');
  var searchResults = doc.getElementById('search-results');
  var pagefind = null;
  var pagefindPromise = null;
  var activeResultIdx = -1;
  var searchSeq = 0;
  var pointerStartedOutside = false;

  function isPointOutsideRect(x, y, rect) {
    return x < rect.left || x > rect.right || y < rect.top || y > rect.bottom;
  }

  if (searchForm) {
    searchForm.addEventListener('submit', function (e) {
      e.preventDefault();
    });
  }

  if (searchDialog) {
    searchDialog.addEventListener('close', function () {
      clearActiveDescendant();
    });
  }

  if (searchDialog && typeof window.HTMLDialogElement === 'function' && !('closedBy' in window.HTMLDialogElement.prototype)) {
    searchDialog.addEventListener('pointerdown', function (e) {
      pointerStartedOutside = isPointOutsideRect(e.clientX, e.clientY, searchDialog.getBoundingClientRect());
    });
    searchDialog.addEventListener('pointerup', function (e) {
      if (pointerStartedOutside && isPointOutsideRect(e.clientX, e.clientY, searchDialog.getBoundingClientRect())) {
        searchDialog.close();
      }
      pointerStartedOutside = false;
    });
  }

  function loadPagefind() {
    if (pagefind) return Promise.resolve(pagefind);
    if (pagefindPromise) return pagefindPromise;
    if (searchStatus) searchStatus.textContent = 'Loading search index...';
    pagefindPromise = import('/pagefind/pagefind.js').then(function (mod) {
      pagefind = mod;
      pagefindPromise = null;
      if (searchStatus && (!searchInput || !searchInput.value.trim())) {
        searchStatus.textContent = '';
      }
      return pagefind;
    }).catch(function () {
      pagefindPromise = null;
      if (searchStatus) searchStatus.textContent = 'Search index is built during production builds.';
      return null;
    });
    return pagefindPromise;
  }

  function clearActiveDescendant() {
    if (searchInput) {
      if (typeof searchInput.removeAttribute === 'function') {
        searchInput.removeAttribute('aria-activedescendant');
      }
      searchInput.setAttribute('aria-expanded', 'false');
    }
  }

  function setActiveResult(idx) {
    if (!searchResults) return;
    var links = searchResults.querySelectorAll('.search-result-link');
    if (!links.length) {
      activeResultIdx = -1;
      clearActiveDescendant();
      return;
    }
    activeResultIdx = (idx + links.length) % links.length;
    for (var i = 0; i < links.length; i += 1) {
      var selected = i === activeResultIdx;
      links[i].setAttribute('aria-selected', selected ? 'true' : 'false');
    }
    var active = links[activeResultIdx];
    if (searchInput && active && active.id) {
      searchInput.setAttribute('aria-activedescendant', active.id);
    }
    if (active && typeof active.scrollIntoView === 'function') {
      active.scrollIntoView({ block: 'nearest' });
    }
  }

  function runSearch(query) {
    if (!searchResults || !searchStatus) return;
    var seq = ++searchSeq;
    var q = query.trim();
    searchResults.replaceChildren();
    activeResultIdx = -1;
    clearActiveDescendant();
    if (!q) {
      searchStatus.textContent = '';
      return;
    }
    loadPagefind().then(function (pf) {
      if (!pf || seq !== searchSeq) return;
      pf.search(q).then(function (res) {
        if (seq !== searchSeq) return;
        var items = (res && res.results ? res.results : []).slice(0, MAX_RESULTS);
        if (!items.length) {
          searchResults.replaceChildren();
          searchStatus.textContent = 'No matching pages.';
          activeResultIdx = -1;
          clearActiveDescendant();
          return;
        }
        return Promise.all(items.map(function (it) { return it.data(); })).then(function (docs) {
          if (seq !== searchSeq) return;
          var frag = doc.createDocumentFragment();
          for (var i = 0; i < docs.length; i += 1) {
            var d = docs[i];
            var li = doc.createElement('li');
            li.className = 'search-result-item';
            var a = doc.createElement('a');
            a.id = 'search-opt-' + i;
            a.className = 'search-result-link';
            a.setAttribute('role', 'option');
            a.setAttribute('aria-selected', i === 0 ? 'true' : 'false');
            a.href = d.url;
            var title = doc.createElement('span');
            title.className = 'search-result-title';
            title.textContent = (d.meta && d.meta.title) || d.url;
            var excerpt = doc.createElement('span');
            excerpt.className = 'search-result-excerpt';
            excerpt.innerHTML = d.excerpt || '';
            a.appendChild(title);
            a.appendChild(excerpt);
            li.appendChild(a);
            frag.appendChild(li);
          }
          searchResults.replaceChildren(frag);
          searchStatus.textContent = docs.length + ' result' + (docs.length === 1 ? '' : 's') + '.';
          activeResultIdx = 0;
          if (searchInput && (!searchDialog || searchDialog.open)) {
            searchInput.setAttribute('aria-expanded', 'true');
            searchInput.setAttribute('aria-activedescendant', 'search-opt-0');
          }
        });
      }).catch(function () {
        if (seq !== searchSeq) return;
        searchResults.replaceChildren();
        activeResultIdx = -1;
        clearActiveDescendant();
        searchStatus.textContent = 'Search failed. Try again.';
      });
    });
  }

  function openSearch() {
    if (!searchDialog || searchDialog.open) return;
    searchDialog.showModal();
    if (!pagefind && searchInput && searchInput.value.trim()) {
      runSearch(searchInput.value);
    } else {
      loadPagefind();
      if (searchInput && searchResults && activeResultIdx >= 0) {
        var existingLinks = searchResults.querySelectorAll('.search-result-link');
        if (existingLinks[activeResultIdx] && existingLinks[activeResultIdx].id) {
          searchInput.setAttribute('aria-expanded', 'true');
          searchInput.setAttribute('aria-activedescendant', existingLinks[activeResultIdx].id);
        }
      }
    }
    if (searchInput && typeof searchInput.focus === 'function') {
      searchInput.focus();
    }
  }

  if (searchInput) {
    searchInput.addEventListener('input', function () {
      runSearch(searchInput.value);
    });
    searchInput.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && searchDialog && searchDialog.open) {
        e.preventDefault();
        searchDialog.close();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveResult(activeResultIdx + 1);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveResult(activeResultIdx - 1);
      } else if (e.key === 'Enter') {
        e.preventDefault();
        if (activeResultIdx >= 0 && searchResults) {
          var links = searchResults.querySelectorAll('.search-result-link');
          if (links[activeResultIdx]) {
            window.location.href = links[activeResultIdx].href;
          }
        }
      }
    });
  }

  function isEditableElement(el) {
    if (!el) return false;
    if (el.isContentEditable) return true;
    var tag = el.tagName ? el.tagName.toUpperCase() : '';
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
  }

  /* Active desktop TOC tracking */
  var tocLinks = doc.querySelectorAll('.docs-toc a[href^="#"]');
  if (tocLinks.length && typeof window.IntersectionObserver === 'function') {
    var tocById = new Map();
    for (var ti = 0; ti < tocLinks.length; ti += 1) {
      var hid = tocLinks[ti].getAttribute('href').slice(1);
      if (hid) tocById.set(hid, tocLinks[ti]);
    }
    var tocObserver = new window.IntersectionObserver(function (entries) {
      for (var i = 0; i < entries.length; i += 1) {
        if (!entries[i].isIntersecting) continue;
        var active = tocById.get(entries[i].target.id);
        if (!active) continue;
        for (var j = 0; j < tocLinks.length; j += 1) {
          tocLinks[j].classList.remove('is-active');
        }
        active.classList.add('is-active');
      }
    }, { rootMargin: '-10% 0px -75% 0px' });
    tocById.forEach(function (_link, id) {
      var heading = doc.getElementById(id);
      if (heading) tocObserver.observe(heading);
    });
  }

  /* Delegated click & keyboard handlers */
  doc.addEventListener('click', function (event) {
    var target = event.target instanceof Element ? event.target : null;
    if (!target) return;

    var actionEl = target.closest('[data-action]');
    if (actionEl) {
      var action = actionEl.getAttribute('data-action');
      if (action === 'toggle-theme') {
        toggleTheme(event, actionEl);
        return;
      }
      if (action === 'toggle-sound') {
        soundEnabled = !soundEnabled;
        storageSet(SFX_KEY, soundEnabled ? 'on' : 'off');
        syncSoundControls();
        if (soundEnabled) {
          ensureAudio();
          playSound('release', false);
          announce('Sound effects enabled.');
        } else {
          removeUnlockListeners();
          announce('Sound effects muted.');
        }
        return;
      }
      if (action === 'open-search') {
        openSearch();
        return;
      }
      if (action === 'close-search') {
        if (searchDialog && searchDialog.open) searchDialog.close();
        return;
      }
      if (action === 'toggle-nav') {
        var nav = doc.getElementById('mobile-nav');
        if (!nav) return;
        var open = nav.hasAttribute('hidden');
        if (open) nav.removeAttribute('hidden');
        else nav.setAttribute('hidden', '');
        actionEl.setAttribute('aria-expanded', open ? 'true' : 'false');
        playSound('toggle', false);
        return;
      }
      if (action === 'toggle-sidebar') {
        var sidebar = doc.getElementById('docs-sidebar');
        if (!sidebar) return;
        var isOpen = sidebar.classList.toggle('is-open');
        actionEl.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
        playSound('toggle', false);
        return;
      }
    }

    var copyTextBtn = target.closest('[data-copy-text]');
    if (copyTextBtn) {
      copyText(copyTextBtn.getAttribute('data-copy-text') || '', copyTextBtn);
      return;
    }

    var copyBtn = target.closest('[data-copy-code]');
    if (copyBtn) {
      var block = copyBtn.closest('.code-block, .install-panel');
      var codeEl = block ? block.querySelector('pre code, code') : null;
      if (codeEl) copyText(codeEl.textContent || '', copyBtn);
      return;
    }

    var stepBtn = target.closest('[data-figure-step]');
    if (stepBtn) {
      var figEl = stepBtn.closest('[data-figure]');
      if (!figEl) return;
      for (var si = 0; si < stepperEntries.length; si += 1) {
        if (stepperEntries[si].fig === figEl) {
          setStepperStep(stepperEntries[si], Number(stepBtn.getAttribute('data-figure-step')) || 1, true);
          return;
        }
      }
      return;
    }

    var modeBtn = target.closest('[data-figure-mode]');
    if (modeBtn) {
      var modeFig = modeBtn.closest('[data-figure]');
      if (!modeFig) return;
      var mode = modeBtn.getAttribute('data-figure-mode') || '';
      modeFig.dataset.mode = mode;
      var modeBtns = modeFig.querySelectorAll('[data-figure-mode]');
      for (var mi = 0; mi < modeBtns.length; mi += 1) {
        modeBtns[mi].setAttribute('aria-selected', modeBtns[mi] === modeBtn ? 'true' : 'false');
      }
      playSound('toggle', false);
      announce(modeBtn.getAttribute('data-announce') || modeBtn.textContent.trim());
      return;
    }

    var tabBtn = target.closest('[data-tab-index]');
    if (tabBtn) {
      activateGroupTab(tabBtn);
      return;
    }

    var interactive = target.closest('a, button');
    if (interactive && interactive.getAttribute('data-sfx') !== 'none' && !interactive.closest('[data-sim-mode], [data-sim-replay]')) {
      playSound('tick', false);
    }
  });

  doc.addEventListener('keydown', function (event) {
    if (handleTablistKeydown(event, '[data-figure-step]')) return;
    if (handleTablistKeydown(event, '[data-figure-mode]')) return;
    if (handleTablistKeydown(event, '[data-sim-mode]')) return;
    if (handleTablistKeydown(event, '[data-tab-index]')) return;
    if (handleTablistKeydown(event, '[data-rm-tab]')) return;

    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      openSearch();
      return;
    }
    if (event.key === '/' && !event.metaKey && !event.ctrlKey && !event.altKey) {
      if (isEditableElement(event.target) || isEditableElement(doc.activeElement)) return;
      event.preventDefault();
      openSearch();
    }
  });
})();
