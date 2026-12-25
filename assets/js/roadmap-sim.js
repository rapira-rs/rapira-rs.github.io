(function () {
  'use strict';

  var doc = document;
  var root = doc.documentElement;
  var liveStatus = doc.getElementById('live-status');
  var reducedMql = typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-reduced-motion: reduce)')
    : null;
  var reducedMotion = Boolean(reducedMql && reducedMql.matches);

  var LEGACY_HASH = {
    active: 'v0-13-0',
    planned: 'v0-14-0',
    shipped: 'v0-12-0',
  };

  var PHASE_TEXT = {
    'v0-10-0': 'shipped cottage & workshop · earlier releases below',
    'v0-11-0': 'shipped mid-rise block · fiber concurrency live',
    'v0-12-0': 'shipped tower & beacon · kv, cli & pgo live',
    'v0-13-0': 'tower crane active · steel & welding',
    'v0-14-0': 'blueprint scaffolding · foundation crew ready',
    future: 'horizon skyline · megastructure blueprints',
  };

  function announce(msg) {
    if (!liveStatus || !msg) return;
    liveStatus.textContent = '';
    liveStatus.textContent = msg;
  }

  function playSfx(name) {
    if (window.rapiraSfx && typeof window.rapiraSfx.play === 'function') {
      window.rapiraSfx.play(name);
    }
  }

  function hash2(ix, iy, seed) {
    var h = Math.imul(ix, 374761393) ^ Math.imul(iy, 668265263) ^ Math.imul(seed || 1, 1442695041);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    h = h ^ (h >>> 16);
    return ((h >>> 0) / 2147483647.5) - 1;
  }

  function resolveLightDark(val, isLight) {
    if (!val || val.indexOf('light-dark(') !== 0) return val;
    var inner = val.slice(11, -1);
    var depth = 0;
    for (var i = 0; i < inner.length; i += 1) {
      var ch = inner.charAt(i);
      if (ch === '(') depth += 1;
      else if (ch === ')') depth -= 1;
      else if (ch === ',' && depth === 0) {
        return (isLight ? inner.slice(0, i) : inner.slice(i + 1)).trim();
      }
    }
    return val;
  }

  function readPalette() {
    var cs = typeof window.getComputedStyle === 'function'
      ? window.getComputedStyle(root)
      : null;
    var isLight = root.dataset.theme === 'light';
    function tok(name, lightFallback, darkFallback) {
      var raw = cs && typeof cs.getPropertyValue === 'function' ? cs.getPropertyValue(name).trim() : '';
      var val = resolveLightDark(raw, isLight);
      return val && val.indexOf('light-dark(') < 0 ? val : (isLight ? lightFallback : darkFallback);
    }
    return {
      isLight: isLight,
      bg: tok('--bg-subtle', '#dedcd6', '#181714'),
      ink: tok('--ink', '#26251f', '#d4cec4'),
      inkStrong: tok('--ink-strong', '#141311', '#f5f3ef'),
      inkMuted: tok('--ink-muted', '#5c5850', '#989288'),
      outline: tok('--outline', 'rgba(20,19,17,0.16)', 'rgba(245,243,239,0.16)'),
      accent: tok('--accent', '#a8421a', '#e87344'),
      warn: tok('--warn', '#8c500c', '#e5a349'),
      good: tok('--good', '#1f7339', '#5fd38d'),
      mono: tok('--font-cond', 'ui-monospace, monospace', 'ui-monospace, monospace'),
    };
  }

  function makeOffscreen(w, h) {
    if (typeof doc.createElement !== 'function') return null;
    var c = doc.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
  }

  /* Staggered brick halftone rectangle fill on an offscreen plate. */
  function fillHalftoneRect(g, x, y, w, h, pitch, seed, densityFn) {
    var rStart = Math.floor(y / pitch);
    var rEnd = Math.ceil((y + h) / pitch);
    var cStart = Math.floor(x / pitch);
    var cEnd = Math.ceil((x + w) / pitch);
    for (var r = rStart; r <= rEnd; r += 1) {
      var py = r * pitch + pitch * 0.5;
      if (py < y || py > y + h) continue;
      var offset = (r % 2 === 1) ? pitch * 0.5 : 0;
      for (var col = cStart; col <= cEnd; col += 1) {
        var px = col * pitch + offset + pitch * 0.5;
        if (px < x || px > x + w) continue;
        var lum = densityFn(px, py, col, r);
        if (lum <= 0.03) continue;
        var j = 1 + hash2(col, r, seed) * 0.14;
        var v = Math.max(0, Math.min(1, lum * j));
        if (v < 0.05) continue;
        var side = pitch * Math.min(1.08, Math.sqrt(v));
        g.globalAlpha = Math.min(1, v * 1.65);
        g.fillRect(px - side * 0.5, py - side * 0.5, side, side);
      }
    }
    g.globalAlpha = 1;
  }

  /* Bake a tiny halftone construction worker with hard hat. */
  function bakeBuilderPlate(palette, pose) {
    var w = 16;
    var h = 22;
    var scale = 2;
    var c = makeOffscreen(w * scale, h * scale);
    if (!c || typeof c.getContext !== 'function') return null;
    var g = c.getContext('2d');
    if (!g) return null;
    g.scale(scale, scale);

    var pitch = 1.5;
    for (var r = 0; r < Math.ceil(h / pitch); r += 1) {
      var py = r * pitch + pitch * 0.5;
      var off = (r % 2 === 1) ? pitch * 0.5 : 0;
      for (var col = 0; col < Math.ceil(w / pitch); col += 1) {
        var px = col * pitch + off + pitch * 0.5;
        var dx = px - 8;
        var isHat = (dyRange(py, 2.2, 5.2) && Math.abs(dx) < 3.4) || (dyRange(py, 4.8, 6.1) && Math.abs(dx) < 4.7);
        var isHead = Math.hypot(dx, py - 7.4) < 2.2;
        var isTorso = dyRange(py, 9.5, 15.2) && Math.abs(dx) < 3.0;
        var isLegs = false;
        var isArms = false;
        if (pose === 'walkA') {
          isLegs = dyRange(py, 15.0, 21.0) && (Math.abs(px - (6.4 - (py - 15) * 0.25)) < 1.35 || Math.abs(px - (9.6 + (py - 15) * 0.25)) < 1.35);
          isArms = dyRange(py, 10.2, 13.8) && Math.abs(dx) > 2.2 && Math.abs(dx) < 4.8;
        } else if (pose === 'carry') {
          isLegs = dyRange(py, 15.0, 21.0) && (Math.abs(px - 6.6) < 1.35 || Math.abs(px - 9.4) < 1.35);
          isArms = dyRange(py, 8.2, 12.2) && Math.abs(dx) > 2.0 && Math.abs(dx) < 5.0;
        } else {
          isLegs = dyRange(py, 15.0, 21.0) && (Math.abs(px - 6.4) < 1.35 || Math.abs(px - 9.7) < 1.35);
          isArms = (py >= 10.2 && py <= 12.6 && px >= 8.2 && px <= 14.2) || (py >= 10.5 && py <= 14.0 && px >= 3.8 && px <= 6.2);
        }
        if (!isHat && !isHead && !isTorso && !isLegs && !isArms) continue;
        g.fillStyle = isHat ? palette.accent : palette.inkStrong;
        g.globalAlpha = isHat ? 0.96 : 0.88;
        var side = isHat ? 1.45 : 1.3;
        g.fillRect(px - side * 0.5, py - side * 0.5, side, side);
      }
    }
    g.globalAlpha = 1;
    return c;
  }

  function dyRange(y, lo, hi) {
    return y >= lo && y <= hi;
  }

  function createRoadmapController(workspace) {
    var fig = workspace.querySelector('[data-sim="roadmap-builders"]');
    var canvas = fig ? fig.querySelector('canvas') : null;
    var hudVersion = workspace.querySelector('[data-rm-hud-version]');
    var hudPhase = workspace.querySelector('[data-rm-hud-phase]');
    var tabs = workspace.querySelectorAll('[data-rm-tab]');
    var panels = workspace.querySelectorAll('[data-rm-panel]');

    var ctx = canvas && typeof canvas.getContext === 'function' ? canvas.getContext('2d') : null;
    var W = 960;
    var H = 236;
    var groundY = 200;
    var dpr = 1;
    var palette = readPalette();
    var activeId = (fig && fig.dataset.milestone) || 'v0-13-0';
    var time = 0;
    var visible = true;
    var rafId = 0;
    var lastTs = 0;
    var sparks = [];
    var smoke = [];
    var plates = {};

    /* Six architectural lots mapped left-to-right to the milestone rail. */
    var lots = [
      { id: 'v0-10-0', label: 'v0.10.0', status: 'shipped', x: 52, w: 98, h: 66 },
      { id: 'v0-11-0', label: 'v0.11.0', status: 'shipped', x: 184, w: 102, h: 106 },
      { id: 'v0-12-0', label: 'v0.12.0', status: 'shipped', x: 320, w: 112, h: 142 },
      { id: 'v0-13-0', label: 'v0.13.0', status: 'in_progress', x: 472, w: 124, h: 150 },
      { id: 'v0-14-0', label: 'v0.14.0', status: 'planned', x: 696, w: 98, h: 102 },
      { id: 'future', label: 'FUTURE', status: 'future', x: 826, w: 100, h: 166 },
    ];

    var workers = [
      { x: 126, y: groundY - 21, minX: 52, maxX: 170, speed: 14, dir: 1, pose: 'walkA', phase: 0.4, lot: 'v0-10-0' },
      { x: 256, y: groundY - 21, minX: 186, maxX: 300, speed: 16, dir: -1, pose: 'walkA', phase: 1.8, lot: 'v0-11-0' },
      { x: 410, y: groundY - 21, minX: 322, maxX: 460, speed: 18, dir: 1, pose: 'carry', phase: 2.3, lot: 'v0-12-0' },
      { x: 504, y: groundY - 114, minX: 478, maxX: 540, speed: 0, dir: 1, pose: 'weld', phase: 0.9, lot: 'v0-13-0' },
      { x: 562, y: groundY - 132, minX: 520, maxX: 580, speed: 11, dir: -1, pose: 'weld', phase: 3.1, lot: 'v0-13-0' },
      { x: 540, y: groundY - 21, minX: 468, maxX: 626, speed: 22, dir: 1, pose: 'carry', phase: 4.5, lot: 'v0-13-0' },
      { x: 726, y: groundY - 21, minX: 696, maxX: 782, speed: 15, dir: 1, pose: 'walkA', phase: 5.0, lot: 'v0-14-0' },
      { x: 866, y: groundY - 21, minX: 826, maxX: 916, speed: 12, dir: -1, pose: 'carry', phase: 1.1, lot: 'future' },
    ];

    function rebake() {
      palette = readPalette();
      plates.walkA = bakeBuilderPlate(palette, 'walkA');
      plates.carry = bakeBuilderPlate(palette, 'carry');
      plates.weld = bakeBuilderPlate(palette, 'weld');
      plates.skyline = bakeSkylinePlate();
    }

    function bakeSkylinePlate() {
      var scale = 2;
      var c = makeOffscreen(W * scale, H * scale);
      if (!c || typeof c.getContext !== 'function') return null;
      var g = c.getContext('2d');
      if (!g) return null;
      g.scale(scale, scale);

      var pitch = 2.6;
      var ink = palette.inkStrong;
      var muted = palette.inkMuted;

      /* Lot 0 (v0.10.0): Completed cottage & workshop home */
      g.fillStyle = ink;
      fillHalftoneRect(g, 58, groundY - 46, 86, 46, pitch, 10, function (px, py) {
        var edge = px < 61 || px > 141 || py < groundY - 43;
        return edge ? 0.9 : 0.42 - 0.14 * ((groundY - py) / 46);
      });
      /* Gable pitched roof */
      fillHalftoneRect(g, 48, groundY - 72, 106, 26, pitch, 11, function (px, py) {
        var t = (py - (groundY - 72)) / 26;
        var half = 18 + t * 35;
        if (Math.abs(px - 101) > half) return 0;
        var ridge = py < groundY - 68 || Math.abs(Math.abs(px - 101) - half) < 3.5;
        return ridge ? 0.92 : 0.62 - 0.18 * t;
      });
      /* Chimney */
      fillHalftoneRect(g, 118, groundY - 82, 12, 20, pitch, 12, function () { return 0.72; });

      /* Lot 1 (v0.11.0): Completed 4-story mid-rise block */
      fillHalftoneRect(g, 188, groundY - 100, 94, 100, pitch, 20, function (px, py) {
        var edge = px < 191 || px > 279 || py < groundY - 97;
        var band = Math.floor((groundY - py) / 22) % 2 === 0;
        if (edge) return 0.92;
        return band ? 0.48 : 0.34;
      });
      fillHalftoneRect(g, 184, groundY - 106, 102, 7, pitch, 21, function () { return 0.85; });

      /* Lot 2 (v0.12.0): Completed 6-story tower with copper spire */
      fillHalftoneRect(g, 326, groundY - 134, 100, 134, pitch, 30, function (px, py) {
        var edge = px < 329 || px > 423 || py < groundY - 131;
        var grad = 0.52 - 0.18 * ((px - 326) / 100);
        return edge ? 0.95 : grad;
      });
      fillHalftoneRect(g, 344, groundY - 150, 64, 16, pitch, 31, function (px, py) {
        return (py < groundY - 147 || px < 347 || px > 405) ? 0.9 : 0.58;
      });
      g.fillStyle = palette.accent;
      fillHalftoneRect(g, 374, groundY - 174, 4, 24, 2.0, 32, function () { return 0.95; });

      /* Lot 3 (v0.13.0): Active skyscraper - clad lower floors + open steel upper frame */
      g.fillStyle = ink;
      fillHalftoneRect(g, 476, groundY - 92, 114, 92, pitch, 40, function (px, py) {
        var edge = px < 479 || px > 587 || py < groundY - 89;
        return edge ? 0.92 : 0.46 - 0.12 * ((groundY - py) / 92);
      });
      /* Tower crane mast standing right of skyscraper */
      fillHalftoneRect(g, 628, groundY - 166, 12, 166, 2.4, 41, function (px, py, col, r) {
        var edge = px < 630.5 || px > 637.5;
        var cross = ((r + col) % 3) === 0;
        return edge ? 0.95 : (cross ? 0.65 : 0.08);
      });

      /* Lot 4 (v0.14.0): Concrete foundation pad */
      g.fillStyle = muted;
      fillHalftoneRect(g, 696, groundY - 12, 98, 12, pitch, 50, function (px, py) {
        return py < groundY - 9 ? 0.88 : 0.45;
      });

      /* Lot 5 (future): Tall dotted megastructure blueprint horizon */
      fillHalftoneRect(g, 830, groundY - 132, 42, 132, 3.6, 60, function (px, py) {
        var edge = px < 833 || px > 869 || py < groundY - 129;
        return edge ? 0.56 : 0.2;
      });
      fillHalftoneRect(g, 882, groundY - 166, 40, 166, 3.6, 61, function (px, py) {
        var edge = px < 885 || px > 919 || py < groundY - 163;
        return edge ? 0.56 : 0.18;
      });
      /* Skybridge outline */
      fillHalftoneRect(g, 870, groundY - 92, 14, 10, 3.2, 62, function () { return 0.4; });

      return c;
    }

    function resize() {
      if (!canvas) return;
      dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = Math.round(W * dpr);
      canvas.height = Math.round(H * dpr);
    }

    function selectMilestone(rawId, manual, syncHash) {
      var id = LEGACY_HASH[rawId] || rawId;
      var matchedTab = null;
      for (var i = 0; i < tabs.length; i += 1) {
        if (tabs[i].getAttribute('data-rm-tab') === id) {
          matchedTab = tabs[i];
          break;
        }
      }
      if (!matchedTab) return;

      activeId = id;
      var status = matchedTab.getAttribute('data-rm-status') || 'future';
      var label = matchedTab.getAttribute('data-rm-label') || id;

      for (var ti = 0; ti < tabs.length; ti += 1) {
        var sel = tabs[ti] === matchedTab;
        tabs[ti].setAttribute('aria-selected', sel ? 'true' : 'false');
      }
      for (var pi = 0; pi < panels.length; pi += 1) {
        if (panels[pi].getAttribute('data-rm-panel') === id) {
          panels[pi].removeAttribute('hidden');
        } else {
          panels[pi].setAttribute('hidden', '');
        }
      }

      if (fig) {
        fig.dataset.milestone = id;
        fig.dataset.status = status;
      }
      if (hudVersion) hudVersion.textContent = label;
      if (hudPhase) hudPhase.textContent = PHASE_TEXT[id] || 'construction site active';

      if (syncHash && window.history && typeof window.history.replaceState === 'function') {
        try {
          window.history.replaceState(null, '', '#' + id);
        } catch (err) {
          /* Ignore restricted history environments. */
        }
      }

      if (manual) {
        announce('Showing milestone ' + label);
        playSfx(status === 'in_progress' ? 'rise' : 'toggle');
      }
      render();
    }

    function step(dt) {
      time += dt;

      for (var i = 0; i < workers.length; i += 1) {
        var wk = workers[i];
        if (wk.speed <= 0) continue;
        wk.x += wk.dir * wk.speed * dt;
        if (wk.x >= wk.maxX) { wk.x = wk.maxX; wk.dir = -1; }
        if (wk.x <= wk.minX) { wk.x = wk.minX; wk.dir = 1; }
      }

      /* Welding sparks on the active skyscraper steel frame */
      if (Math.random() < dt * 16) {
        var welder = Math.random() < 0.55 ? workers[3] : workers[4];
        sparks.push({
          x: welder.x + 13,
          y: welder.y + 10,
          vx: (Math.random() - 0.35) * 48,
          vy: -14 - Math.random() * 28,
          life: 0.42 + Math.random() * 0.32,
          max: 0.74,
          hot: Math.random() < 0.65,
        });
      }
      for (var si = sparks.length - 1; si >= 0; si -= 1) {
        var sp = sparks[si];
        sp.x += sp.vx * dt;
        sp.y += sp.vy * dt;
        sp.vy += 120 * dt;
        sp.life -= dt;
        if (sp.life <= 0) sparks.splice(si, 1);
      }

      /* Gentle chimney smoke puffs on the shipped v0.10.0 cottage */
      if (Math.random() < dt * 3.5) {
        smoke.push({
          x: 124 + (Math.random() - 0.5) * 3,
          y: groundY - 84,
          vx: 8 + Math.random() * 6,
          vy: -14 - Math.random() * 6,
          life: 1.6,
          max: 1.6,
        });
      }
      for (var sm = smoke.length - 1; sm >= 0; sm -= 1) {
        var pf = smoke[sm];
        pf.x += pf.vx * dt;
        pf.y += pf.vy * dt;
        pf.life -= dt;
        if (pf.life <= 0) smoke.splice(sm, 1);
      }
    }

    function drawWindows(x, y, cols, rows, gapX, gapY, w, h, selected) {
      for (var r = 0; r < rows; r += 1) {
        for (var c = 0; c < cols; c += 1) {
          var wx = x + c * gapX;
          var wy = y + r * gapY;
          var lit = selected || ((r * 5 + c * 3) % 4 !== 0);
          ctx.fillStyle = selected ? palette.accent : (lit ? palette.warn : palette.bg);
          ctx.globalAlpha = selected ? (0.72 + 0.18 * Math.sin(time * 2.4 + c + r)) : (lit ? 0.52 : 0.7);
          ctx.fillRect(wx, wy, w, h);
        }
      }
      ctx.globalAlpha = 1;
    }

    function drawSteelFrame() {
      var sx = 476;
      var sw = 114;
      var bot = groundY - 92;
      var top = groundY - 144;
      var floors = 3;
      var fh = (bot - top) / floors;

      ctx.strokeStyle = palette.inkStrong;
      ctx.lineWidth = 1.6;
      for (var c = 0; c <= 4; c += 1) {
        var cx = sx + (sw * c) / 4;
        ctx.beginPath();
        ctx.moveTo(cx, bot);
        ctx.lineTo(cx, top);
        ctx.stroke();
      }
      for (var f = 0; f <= floors; f += 1) {
        var fy = bot - f * fh;
        ctx.beginPath();
        ctx.moveTo(sx, fy);
        ctx.lineTo(sx + sw, fy);
        ctx.stroke();
      }
      /* Cross bracing */
      ctx.strokeStyle = palette.inkMuted;
      ctx.lineWidth = 0.9;
      ctx.globalAlpha = 0.65;
      for (var fl = 0; fl < floors; fl += 1) {
        var y0 = bot - fl * fh;
        var y1 = y0 - fh;
        ctx.beginPath();
        ctx.moveTo(sx, y0);
        ctx.lineTo(sx + sw / 4, y1);
        ctx.moveTo(sx + sw * 0.75, y0);
        ctx.lineTo(sx + sw, y1);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }

    function drawTowerCrane(selected) {
      var mastX = 634;
      var jibY = groundY - 166;
      var jibL = 472;
      var jibR = 668;
      ctx.strokeStyle = selected ? palette.accent : palette.inkStrong;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(jibL, jibY);
      ctx.lineTo(jibR, jibY);
      ctx.moveTo(jibL + 22, jibY - 8);
      ctx.lineTo(mastX, jibY - 16);
      ctx.lineTo(jibR - 8, jibY - 8);
      ctx.moveTo(jibL + 22, jibY - 8);
      ctx.lineTo(jibL, jibY);
      ctx.moveTo(jibR - 8, jibY - 8);
      ctx.lineTo(jibR, jibY);
      ctx.stroke();

      /* Counterweight */
      ctx.fillStyle = palette.inkStrong;
      ctx.fillRect(jibR - 18, jibY + 1, 16, 10);

      /* Moving trolley & hoisted steel I-beam */
      var trolleyX = 540 + Math.sin(time * 0.65) * 44;
      var cableLen = 14 + Math.sin(time * 0.9) * 5;
      var beamY = jibY + cableLen;

      ctx.fillStyle = palette.accent;
      ctx.fillRect(trolleyX - 5, jibY - 2, 10, 6);
      ctx.strokeStyle = palette.inkStrong;
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(trolleyX, jibY + 4);
      ctx.lineTo(trolleyX, beamY);
      ctx.stroke();

      /* Hoisted steel girder */
      ctx.fillStyle = palette.accent;
      ctx.fillRect(trolleyX - 19, beamY, 38, 4.5);
      ctx.fillRect(trolleyX - 21, beamY - 1, 4, 6.5);
      ctx.fillRect(trolleyX + 17, beamY - 1, 4, 6.5);
    }

    function drawScaffoldingAndBlueprint(selected) {
      var x = 698;
      var w = 94;
      ctx.save();
      ctx.strokeStyle = selected ? palette.accent : palette.inkMuted;
      ctx.lineWidth = 1.2;
      ctx.setLineDash([4, 4]);
      ctx.strokeRect(x, groundY - 96, w, 84);
      ctx.restore();

      /* Rising scaffold grid */
      ctx.strokeStyle = palette.inkStrong;
      ctx.lineWidth = 1;
      ctx.globalAlpha = selected ? 0.9 : 0.55;
      for (var c = 0; c <= 3; c += 1) {
        var cx = x + 6 + c * 27;
        ctx.beginPath();
        ctx.moveTo(cx, groundY - 12);
        ctx.lineTo(cx, groundY - 56);
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.moveTo(x + 6, groundY - 34);
      ctx.lineTo(x + 87, groundY - 34);
      ctx.moveTo(x + 6, groundY - 56);
      ctx.lineTo(x + 87, groundY - 56);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }

    function render() {
      if (!ctx) return;
      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.fillStyle = palette.bg;
      ctx.fillRect(0, 0, W, H);

      /* Subtle horizon blueprint ruler dots */
      ctx.fillStyle = palette.outline;
      for (var gx = 16; gx < W - 16; gx += 16) {
        ctx.fillRect(gx, 26, 2, 1);
      }

      /* Pre-baked halftone skyline plates */
      if (plates.skyline) {
        ctx.drawImage(plates.skyline, 0, 0, W, H);
      }

      /* Architectural lot accents, windows, steel frames, and cranes */
      drawWindows(68, groundY - 36, 3, 2, 24, 16, 10, 9, activeId === 'v0-10-0');
      drawWindows(200, groundY - 88, 4, 4, 20, 20, 9, 11, activeId === 'v0-11-0');
      drawWindows(340, groundY - 122, 4, 5, 21, 21, 10, 11, activeId === 'v0-12-0');
      drawWindows(490, groundY - 80, 4, 3, 24, 24, 11, 12, activeId === 'v0-13-0');

      drawSteelFrame();
      drawTowerCrane(activeId === 'v0-13-0');
      drawScaffoldingAndBlueprint(activeId === 'v0-14-0');

      /* Subtle blueprint scanline on future megastructure */
      if (activeId === 'future') {
        var scanY = groundY - 10 - ((time * 28) % 156);
        ctx.fillStyle = palette.accent;
        ctx.globalAlpha = 0.55;
        ctx.fillRect(828, scanY, 96, 1.5);
        ctx.globalAlpha = 1;
      }

      /* Cottage chimney smoke puffs */
      for (var sm = 0; sm < smoke.length; sm += 1) {
        var pf = smoke[sm];
        var sa = Math.max(0, pf.life / pf.max);
        ctx.fillStyle = palette.inkMuted;
        ctx.globalAlpha = sa * 0.45;
        ctx.fillRect(pf.x, pf.y, 4, 3);
      }
      ctx.globalAlpha = 1;

      /* Tiny animated halftone builders */
      for (var wi = 0; wi < workers.length; wi += 1) {
        var wk = workers[wi];
        var plate = plates[wk.pose] || plates.walkA;
        if (!plate) continue;
        var bob = wk.speed > 0 ? Math.abs(Math.sin(time * 7 + wk.phase)) * 1.4 : 0;
        ctx.save();
        ctx.translate(wk.x + 8, wk.y - bob);
        if (wk.dir < 0) ctx.scale(-1, 1);
        ctx.drawImage(plate, -8, 0, 16, 22);
        if (wk.pose === 'carry') {
          ctx.fillStyle = palette.accent;
          ctx.fillRect(-10, 6, 20, 2.5);
        }
        ctx.restore();
      }

      /* Welding sparks */
      for (var si = 0; si < sparks.length; si += 1) {
        var sp = sparks[si];
        var spa = Math.max(0, sp.life / sp.max);
        ctx.fillStyle = sp.hot ? palette.accent : palette.warn;
        ctx.globalAlpha = spa;
        ctx.fillRect(sp.x, sp.y, 2.4, 2.4);
      }
      ctx.globalAlpha = 1;

      /* Ground baseline */
      ctx.fillStyle = palette.outline;
      ctx.fillRect(20, groundY, W - 40, 1.5);

      /* Active milestone bracket & lot labels below ground line */
      ctx.font = '500 11px ' + palette.mono;
      for (var li = 0; li < lots.length; li += 1) {
        var lot = lots[li];
        var isSel = lot.id === activeId;
        var center = lot.x + lot.w * 0.5;
        if (isSel) {
          ctx.fillStyle = palette.accent;
          ctx.fillRect(lot.x, groundY - 1, lot.w, 3);
          ctx.globalAlpha = 0.22;
          ctx.strokeStyle = palette.accent;
          ctx.lineWidth = 1;
          ctx.strokeRect(lot.x - 4, groundY - lot.h - 8, lot.w + 8, lot.h + 7);
          ctx.globalAlpha = 1;
        }
        ctx.fillStyle = isSel ? palette.accent : palette.inkMuted;
        var txtW = lot.label.length * 6.5;
        ctx.fillText(lot.label, center - txtW * 0.5, groundY + 20);
      }

      ctx.restore();
    }

    function frame(ts) {
      rafId = 0;
      if (doc.hidden || reducedMotion || !visible) return;
      var dt = lastTs ? Math.min(0.05, Math.max(0.001, (ts - lastTs) / 1000)) : 0.016;
      lastTs = ts;
      step(dt);
      render();
      if (typeof window.requestAnimationFrame === 'function') {
        rafId = window.requestAnimationFrame(frame);
      }
    }

    function startLoop() {
      if (reducedMotion || doc.hidden || !visible || rafId || typeof window.requestAnimationFrame !== 'function') return;
      lastTs = 0;
      rafId = window.requestAnimationFrame(frame);
    }

    /* Click directly on any halftone building lot to switch its milestone panel. */
    if (canvas) {
      canvas.addEventListener('click', function (e) {
        if (typeof canvas.getBoundingClientRect !== 'function') return;
        var rect = canvas.getBoundingClientRect();
        if (!rect.width) return;
        var cx = ((e.clientX - rect.left) / rect.width) * W;
        for (var i = 0; i < lots.length; i += 1) {
          if (cx >= lots[i].x - 10 && cx <= lots[i].x + lots[i].w + 10) {
            selectMilestone(lots[i].id, true, true);
            return;
          }
        }
      });
    }

    workspace.addEventListener('click', function (e) {
      var target = e.target instanceof Element ? e.target : null;
      if (!target) return;
      var tab = target.closest('[data-rm-tab]');
      if (tab) {
        selectMilestone(tab.getAttribute('data-rm-tab') || '', true, true);
        return;
      }
      var replay = target.closest('[data-sim-replay]');
      if (replay) {
        time = reducedMotion ? 1.4 : 0;
        sparks = [];
        smoke = [];
        playSfx('toggle');
        render();
      }
    });

    resize();
    rebake();
    /* Initial hash deep-link handling */
    var rawHash = window.location && window.location.hash ? window.location.hash.slice(1) : '';
    if (rawHash) {
      selectMilestone(rawHash, false, false);
    }
    if (reducedMotion) {
      time = 1.4;
      step(0.1);
    }
    render();
    startLoop();

    if (typeof window.IntersectionObserver === 'function' && fig) {
      var io = new window.IntersectionObserver(function (entries) {
        for (var i = 0; i < entries.length; i += 1) {
          if (entries[i].target === fig) {
            visible = Boolean(entries[i].isIntersecting);
            if (visible) {
              render();
              startLoop();
            }
          }
        }
      });
      io.observe(fig);
    }

    doc.addEventListener('visibilitychange', function () {
      if (doc.hidden) {
        if (rafId && typeof window.cancelAnimationFrame === 'function') {
          window.cancelAnimationFrame(rafId);
        }
        rafId = 0;
      } else {
        render();
        startLoop();
      }
    });

    if (reducedMql && typeof reducedMql.addEventListener === 'function') {
      reducedMql.addEventListener('change', function (e) {
        reducedMotion = Boolean(e.matches);
        if (reducedMotion && rafId && typeof window.cancelAnimationFrame === 'function') {
          window.cancelAnimationFrame(rafId);
          rafId = 0;
        } else {
          startLoop();
        }
      });
    }

    window.addEventListener('rapira:theme-change', function () {
      rebake();
      render();
    });

    window.addEventListener('resize', function () {
      resize();
      render();
    });

    window.addEventListener('pageshow', function () {
      rebake();
      resize();
      render();
      startLoop();
    });

    window.addEventListener('hashchange', function () {
      var h = window.location && window.location.hash ? window.location.hash.slice(1) : '';
      if (h) selectMilestone(h, false, false);
    });
  }

  var workspaces = doc.querySelectorAll('[data-roadmap]');
  for (var i = 0; i < workspaces.length; i += 1) {
    createRoadmapController(workspaces[i]);
  }
})();