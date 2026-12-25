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
    'v0-10-0': 'peaceful town · cottage bakery & strolling locals',
    'v0-11-0': 'shipped district · brick bookshop & street traffic',
    'v0-12-0': 'shipped avenue · art-deco tower, cafe & pit ahead',
    'v0-13-0': 'active skyscraper · stairs, rivets, welder & crane',
    'v0-14-0': 'earthworks & scaffold · bulldozer grading next site',
    future: 'horizon skyline · blueprint spires & architects',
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
      /* Palette shades for authentic pixel-art architecture */
      wallLight: isLight ? '#c8c3b8' : '#4a4640',
      wallMid: isLight ? '#b0aa9e' : '#35322e',
      wallDark: isLight ? '#8a8377' : '#262420',
      brickA: isLight ? '#9b593c' : '#6c4230',
      brickB: isLight ? '#874a31' : '#573425',
      mortar: isLight ? '#c8c1b3' : '#2a2622',
      glassDark: isLight ? '#4f5d66' : '#1b2429',
      glassHi: isLight ? '#7a8a94' : '#31414a',
      glassWarm: isLight ? '#c98838' : '#d89b49',
      glassGlow: isLight ? '#e8b663' : '#f2cf7e',
      leafDark: isLight ? '#18592c' : '#2c7548',
      leafMid: isLight ? '#1f7339' : '#43a066',
      leafLight: isLight ? '#388e50' : '#6be097',
      wood: isLight ? '#6b472b' : '#785236',
      pitBg: isLight ? '#2a2620' : '#0b0a08',
    };
  }

  function makeOffscreen(w, h) {
    if (typeof doc.createElement !== 'function') return null;
    var c = doc.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
  }

  /* Integer 2px pixel-art rectangle helper. */
  function pxRect(g, x, y, w, h, color, alpha) {
    if (alpha !== undefined) g.globalAlpha = alpha;
    g.fillStyle = color;
    var ix = Math.round(x / 2) * 2;
    var iy = Math.round(y / 2) * 2;
    var iw = Math.max(2, Math.round(w / 2) * 2);
    var ih = Math.max(2, Math.round(h / 2) * 2);
    g.fillRect(ix, iy, iw, ih);
    if (alpha !== undefined) g.globalAlpha = 1;
  }

  /* Two-bone inverse kinematics for realistic knees and elbows. */
  function solveIK(ax, ay, bx, by, l1, l2, bendSign) {
    var dx = bx - ax;
    var dy = by - ay;
    var d = Math.hypot(dx, dy);
    var maxD = Math.max(0.001, l1 + l2 - 0.05);
    if (d > maxD) d = maxD;
    var minD = Math.abs(l1 - l2) + 0.05;
    if (d < minD) d = minD;
    var base = Math.atan2(dy, dx);
    var cosA = (l1 * l1 + d * d - l2 * l2) / (2 * l1 * d);
    cosA = Math.max(-1, Math.min(1, cosA));
    var ang = base + bendSign * Math.acos(cosA);
    return { x: ax + Math.cos(ang) * l1, y: ay + Math.sin(ang) * l1 };
  }

  function strokeLimb(ctx, x0, y0, x1, y1, x2, y2, width, color) {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  }

  function strokeDisc(ctx, x, y, r, color) {
    if (typeof ctx.arc === 'function' && typeof ctx.fill === 'function') {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.fillStyle = color;
      ctx.fillRect(x - r, y - r, r * 2, r * 2);
    }
  }

  function samplePolyline(pts, u) {
    var total = 0;
    var segs = [];
    for (var i = 0; i < pts.length - 1; i += 1) {
      var len = Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]);
      segs.push(len);
      total += len;
    }
    var target = Math.max(0, Math.min(1, u)) * total;
    var acc = 0;
    for (var j = 0; j < segs.length; j += 1) {
      if (target <= acc + segs[j] || j === segs.length - 1) {
        var t = segs[j] > 0 ? (target - acc) / segs[j] : 0;
        var p0 = pts[j];
        var p1 = pts[j + 1];
        return {
          x: p0[0] + (p1[0] - p0[0]) * t,
          y: p0[1] + (p1[1] - p0[1]) * t,
          dx: p1[0] - p0[0],
          dy: p1[1] - p0[1],
          dist: target,
        };
      }
      acc += segs[j];
    }
    return { x: pts[0][0], y: pts[0][1], dx: 1, dy: 0, dist: 0 };
  }

  /* Render an articulated person with natural upright proportions and smooth IK joints. */
  function drawArticulatedPerson(ctx, opts, palette) {
    var x = opts.x;
    var footY = opts.y;
    var dir = opts.dir >= 0 ? 1 : -1;
    var scale = opts.scale || 1;
    var pose = opts.pose || 'walk';
    var ph = opts.phase || 0;
    var isMoving = opts.moving !== false;

    var thigh = 5.3 * scale;
    var shin = 5.3 * scale;
    var uArm = 4.2 * scale;
    var fArm = 4.0 * scale;
    var torsoLen = 7.4 * scale;
    var hipOffY = 10.1 * scale;

    var bob = 0;
    var lean = 0.04 * dir;
    var fFoot = [x + 1.1 * dir * scale, footY];
    var bFoot = [x - 1.1 * dir * scale, footY];
    var fHand = [x + 1.8 * dir * scale, footY - 10.6 * scale];
    var bHand = [x - 1.6 * dir * scale, footY - 10.6 * scale];
    var hammerTip = null;

    if (pose === 'walk' || pose === 'carryLow' || pose === 'dogwalk' || pose === 'browse') {
      if (isMoving) {
        var s = Math.sin(ph);
        var c = Math.cos(ph);
        var amp = 4.0 * scale;
        bob = -Math.abs(c) * 0.9 * scale;
        lean = 0.11 * dir;
        fFoot = [x + s * amp * dir, footY - Math.max(0, c) * 1.9 * scale];
        bFoot = [x - s * amp * dir, footY - Math.max(0, -c) * 1.9 * scale];
        if (pose === 'dogwalk') {
          fHand = [x + 3.4 * dir * scale, footY - 11.4 * scale];
          bHand = [x - s * 3.0 * dir * scale, footY - 11.0 * scale];
        } else if (pose === 'carryLow') {
          fHand = [x + 2.4 * dir * scale, footY - 10.4 * scale];
          bHand = [x - s * 2.8 * dir * scale, footY - 10.8 * scale];
        } else {
          fHand = [x - s * 3.6 * dir * scale, footY - 10.9 * scale + Math.abs(s) * 0.7 * scale];
          bHand = [x + s * 3.6 * dir * scale, footY - 10.9 * scale + Math.abs(s) * 0.7 * scale];
        }
      } else if (pose === 'browse') {
        fHand = [x + 4.4 * dir * scale, footY - 14.2 * scale];
        bHand = [x - 1.2 * dir * scale, footY - 11.2 * scale];
      }
    } else if (pose === 'climb') {
      var cs = Math.sin(ph);
      var cc = Math.cos(ph);
      bob = -Math.abs(cs) * 0.7 * scale;
      lean = 0.24 * dir;
      fFoot = [x + (cs * 2.8 + 0.8) * dir * scale, footY - Math.max(0, cc) * 3.2 * scale];
      bFoot = [x + (-cs * 2.8 - 0.8) * dir * scale, footY - Math.max(0, -cc) * 3.2 * scale];
      fHand = [x + 4.1 * dir * scale, footY - (16.6 + cs * 2.8) * scale];
      bHand = [x + 3.4 * dir * scale, footY - (16.6 - cs * 2.8) * scale];
    } else if (pose === 'flail') {
      /* Comical waving arms while falling into the road pit. */
      var wv = Math.sin(ph * 2.6);
      lean = 0.08 * wv;
      fFoot = [x + (2.6 + wv * 1.4) * scale, footY - 1.2 * scale];
      bFoot = [x - (2.6 - wv * 1.4) * scale, footY - 2.6 * scale];
      fHand = [x + (4.2 + wv * 1.8) * scale, footY - (22.0 + Math.abs(wv) * 1.5) * scale];
      bHand = [x - (4.2 - wv * 1.8) * scale, footY - (21.5 - Math.abs(wv) * 1.0) * scale];
    } else if (pose === 'hammer') {
      /* Smooth circular shoulder arc hitting the copper rivet on top of the workbench. */
      var cyc = (((ph % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)) / (Math.PI * 2);
      var ang;
      if (cyc < 0.62) {
        ang = 0.34 - (cyc / 0.62) * 2.38;
      } else if (cyc < 0.78) {
        var dt = (cyc - 0.62) / 0.16;
        ang = -2.04 + dt * dt * 2.38;
      } else {
        ang = 0.34 - Math.sin(((cyc - 0.78) / 0.22) * Math.PI) * 0.22;
      }
      var shEstX = x + 1.1 * dir * scale;
      var shEstY = footY - 17.0 * scale;
      bob = (cyc >= 0.72 && cyc <= 0.84) ? 0.9 * scale : 0;
      lean = (cyc >= 0.72 && cyc <= 0.84 ? 0.24 : 0.12) * dir;
      fFoot = [x + 3.2 * dir * scale, footY];
      bFoot = [x - 3.2 * dir * scale, footY];
      fHand = [
        shEstX + Math.cos(ang) * 7.6 * dir * scale,
        shEstY + Math.sin(ang) * 7.6 * scale,
      ];
      bHand = [x + 2.8 * dir * scale, footY - 12.2 * scale];
      hammerTip = [
        fHand[0] + Math.cos(ang + 0.15) * 5.2 * dir * scale,
        fHand[1] + Math.sin(ang + 0.15) * 5.2 * scale,
      ];
    } else if (pose === 'weld') {
      bob = 1.0 * scale;
      lean = 0.22 * dir;
      fFoot = [x + 3.2 * dir * scale, footY];
      bFoot = [x - 3.2 * dir * scale, footY];
      /* Aim directly at the bolted gusset plate on column x=585 (target passed via opts). */
      var tx = opts.targetX !== undefined ? opts.targetX : x + 9 * dir * scale;
      var ty = opts.targetY !== undefined ? opts.targetY : footY - 11 * scale;
      fHand = [tx - 1.2 * dir + Math.sin(ph) * 0.6, ty + Math.cos(ph * 1.3) * 0.7];
      bHand = [x + 3.8 * dir * scale, footY - 11.6 * scale];
    } else if (pose === 'carryBeam') {
      var bs = Math.sin(ph);
      var bc = Math.cos(ph);
      bob = -Math.abs(bc) * 0.8 * scale;
      lean = 0.08 * dir;
      fFoot = [x + bs * 3.6 * dir * scale, footY - Math.max(0, bc) * 1.6 * scale];
      bFoot = [x - bs * 3.6 * dir * scale, footY - Math.max(0, -bc) * 1.6 * scale];
      fHand = [x + 1.4 * dir * scale, footY - 20.6 * scale];
      bHand = [x - 1.2 * dir * scale, footY - 20.6 * scale];
    } else if (pose === 'shovel') {
      var shv = Math.sin(ph);
      var scoop = Math.max(0, -shv);
      bob = scoop * 1.4 * scale;
      lean = (0.2 + scoop * 0.2) * dir;
      fFoot = [x + 3.2 * dir * scale, footY];
      bFoot = [x - 3.0 * dir * scale, footY];
      fHand = [x + (5.2 - shv * 1.6) * dir * scale, footY - (9.8 + shv * 2.2) * scale];
      bHand = [x + (1.6 - shv * 1.2) * dir * scale, footY - (12.0 + shv * 1.5) * scale];
    } else if (pose === 'survey') {
      var pt = Math.sin(ph) * 0.5 + 0.5;
      lean = 0.04 * dir;
      if (isMoving) {
        var ws = Math.sin(ph);
        var wc = Math.cos(ph);
        bob = -Math.abs(wc) * 0.8 * scale;
        lean = 0.1 * dir;
        fFoot = [x + ws * 3.8 * dir * scale, footY - Math.max(0, wc) * 1.8 * scale];
        bFoot = [x - ws * 3.8 * dir * scale, footY - Math.max(0, -wc) * 1.8 * scale];
        fHand = [x + 3.2 * dir * scale, footY - 12.6 * scale];
        bHand = [x + 1.8 * dir * scale, footY - 12.2 * scale];
      } else {
        fFoot = [x + 1.8 * dir * scale, footY];
        bFoot = [x - 1.8 * dir * scale, footY];
        fHand = [x + (4.6 + pt * 1.4) * dir * scale, footY - (14.8 + pt * 3.2) * scale];
        bHand = [x + 3.0 * dir * scale, footY - 12.6 * scale];
      }
    } else if (pose === 'cafe') {
      var sip = Math.max(0, Math.sin(ph));
      fFoot = [x + 2.6 * dir * scale, footY];
      bFoot = [x + 1.0 * dir * scale, footY];
      fHand = [x + (3.0 - sip * 1.2) * dir * scale, footY - (13.4 + sip * 3.6) * scale];
      bHand = [x + 3.2 * dir * scale, footY - 11.8 * scale];
    }

    var hipX = x;
    var hipY = footY - hipOffY + bob;
    var shX = hipX + Math.sin(lean) * torsoLen;
    var shY = hipY - Math.cos(lean) * torsoLen;
    var headX = shX + Math.sin(lean) * 3.2 * scale;
    var headY = shY - 3.6 * scale;

    var kneeSign = -dir;
    var elbowSign = dir;
    var bKnee = solveIK(hipX, hipY, bFoot[0], bFoot[1], thigh, shin, kneeSign);
    var fKnee = solveIK(hipX, hipY, fFoot[0], fFoot[1], thigh, shin, kneeSign);
    var bElb = solveIK(shX, shY, bHand[0], bHand[1], uArm, fArm, elbowSign);
    var fElb = solveIK(shX, shY, fHand[0], fHand[1], uArm, fArm, elbowSign);

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    /* Back limbs (muted ink for clear limb separation) */
    strokeLimb(ctx, shX, shY, bElb.x, bElb.y, bHand[0], bHand[1], 1.6 * scale, palette.inkMuted);
    strokeLimb(ctx, hipX, hipY, bKnee.x, bKnee.y, bFoot[0], bFoot[1], 1.9 * scale, palette.inkMuted);

    /* Torso jacket / vest */
    ctx.strokeStyle = opts.vest ? palette.accent : palette.inkStrong;
    ctx.lineWidth = 3.1 * scale;
    ctx.beginPath();
    ctx.moveTo(hipX, hipY);
    ctx.lineTo(shX, shY);
    ctx.stroke();

    /* Front leg & flat shoe */
    strokeLimb(ctx, hipX, hipY, fKnee.x, fKnee.y, fFoot[0], fFoot[1], 2.0 * scale, palette.inkStrong);
    ctx.fillStyle = palette.inkStrong;
    ctx.fillRect(fFoot[0] - 0.8 * scale + dir * 0.5 * scale, fFoot[1] - 1.2 * scale, 2.7 * scale, 1.3 * scale);

    /* Head */
    strokeDisc(ctx, headX, headY, 2.3 * scale, palette.inkStrong);

    if (opts.hardHat) {
      ctx.fillStyle = palette.accent;
      ctx.fillRect(headX - 2.8 * scale, headY - 2.9 * scale, 5.6 * scale, 1.7 * scale);
      ctx.fillRect(headX - 2.0 * scale, headY - 3.9 * scale, 4.0 * scale, 1.3 * scale);
    } else if (opts.hat === 'scarf') {
      ctx.strokeStyle = palette.accent;
      ctx.lineWidth = 1.5 * scale;
      ctx.beginPath();
      ctx.moveTo(shX - 1.6 * dir * scale, shY - 0.4 * scale);
      ctx.lineTo(shX + 1.6 * dir * scale, shY - 0.4 * scale);
      ctx.lineTo(shX - 2.6 * dir * scale, shY + 2.2 * scale);
      ctx.stroke();
    } else if (opts.hat === 'cap') {
      ctx.fillStyle = palette.accent;
      ctx.fillRect(headX - 2.2 * scale, headY - 3.1 * scale, 4.6 * scale, 1.4 * scale);
    }

    /* Front arm */
    strokeLimb(ctx, shX, shY, fElb.x, fElb.y, fHand[0], fHand[1], 1.7 * scale, palette.inkStrong);

    /* Props & hand tools */
    if (opts.bag) {
      ctx.fillStyle = palette.accent;
      ctx.fillRect(fHand[0] - 1.9 * scale, fHand[1], 3.8 * scale, 4.2 * scale);
    } else if (pose === 'hammer' && hammerTip) {
      ctx.strokeStyle = palette.inkStrong;
      ctx.lineWidth = 1.3 * scale;
      ctx.beginPath();
      ctx.moveTo(fHand[0], fHand[1]);
      ctx.lineTo(hammerTip[0], hammerTip[1]);
      ctx.stroke();
      ctx.fillStyle = palette.accent;
      ctx.fillRect(hammerTip[0] - 2.1 * scale, hammerTip[1] - 1.4 * scale, 4.2 * scale, 2.6 * scale);
    } else if (pose === 'weld') {
      ctx.fillStyle = palette.warn;
      ctx.fillRect(fHand[0] + 0.4 * dir * scale, fHand[1] - 1.0 * scale, 2.4 * scale, 1.8 * scale);
    } else if (pose === 'shovel') {
      var tipX = fHand[0] + 5.6 * dir * scale;
      var tipY = Math.min(footY, fHand[1] + 5.2 * scale);
      ctx.strokeStyle = palette.inkMuted;
      ctx.lineWidth = 1.3 * scale;
      ctx.beginPath();
      ctx.moveTo(bHand[0], bHand[1]);
      ctx.lineTo(tipX, tipY);
      ctx.stroke();
      ctx.fillStyle = palette.accent;
      ctx.fillRect(tipX - 2.0 * scale, tipY - 1.5 * scale, 4.0 * scale, 3.0 * scale);
    } else if (pose === 'survey' && opts.blueprint) {
      ctx.fillStyle = palette.accent;
      ctx.fillRect(bHand[0] - 2.2 * scale, bHand[1] - 1.2 * scale, 5.2 * scale, 2.6 * scale);
    } else if (pose === 'cafe') {
      ctx.fillStyle = palette.accent;
      ctx.fillRect(fHand[0] - 1.2 * scale, fHand[1] - 1.8 * scale, 2.4 * scale, 2.6 * scale);
    }

    ctx.restore();
    return { handX: fHand[0], handY: fHand[1], shY: shY, footY: footY };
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
    var H = 300;
    var sidewalkY = 246;
    var roadY = 271;
    var pitLeft = 438;
    var pitRight = 476;
    var pitBottom = 278;
    var dpr = 1;
    var palette = readPalette();
    var activeId = (fig && fig.dataset.milestone) || 'v0-13-0';
    var time = 0;
    var visible = true;
    var rafId = 0;
    var lastTs = 0;
    var sparks = [];
    var smoke = [];
    var dust = [];
    var plates = {};

    /* Six architectural lots mapped left-to-right to the milestone rail. */
    var lots = [
      { id: 'v0-10-0', label: 'v0.10.0', status: 'shipped', x: 24, w: 112, h: 100 },
      { id: 'v0-11-0', label: 'v0.11.0', status: 'shipped', x: 164, w: 110, h: 136 },
      { id: 'v0-12-0', label: 'v0.12.0', status: 'shipped', x: 300, w: 118, h: 192 },
      { id: 'v0-13-0', label: 'v0.13.0', status: 'in_progress', x: 486, w: 132, h: 196 },
      { id: 'v0-14-0', label: 'v0.14.0', status: 'planned', x: 674, w: 130, h: 136 },
      { id: 'future', label: 'FUTURE', status: 'future', x: 830, w: 108, h: 190 },
    ];

    /* Zig-zag steel stairs on v0.13.0 and scaffold stairs on v0.14.0. */
    var towerStairs = [
      [496, 148],
      [546, 122],
      [496, 96],
      [546, 70],
    ];
    var scaffoldStairs = [
      [724, 240],
      [764, 196],
      [724, 152],
    ];

    /* All cars drive cleanly left-to-right into the open road pit hole, then re-enter from off-screen left. */
    var cars = [
      { x: 48, startX: -48, speed: 38, kind: 'coupe', state: 'drive', vy: 0, angle: 0, yOff: 0, wait: 0, wheelPh: 0 },
      { x: 204, startX: -54, speed: 33, kind: 'sedan', state: 'drive', vy: 0, angle: 0, yOff: 0, wait: 0, wheelPh: 1.4 },
      { x: 342, startX: -62, speed: 29, kind: 'van', state: 'drive', vy: 0, angle: 0, yOff: 0, wait: 0, wheelPh: 2.8 },
    ];

    var cyclist = { x: 128, startX: -28, speed: 46, state: 'ride', vy: 0, angle: 0, yOff: 0, wait: 0, phase: 0 };

    var birds = [
      { x: 82, y: 50, speed: 12, phase: 0.3 },
      { x: 210, y: 36, speed: 9.5, phase: 1.9 },
      { x: 356, y: 58, speed: 14, phase: 4.1 },
    ];

    /* Peaceful townspeople; zero disappearing or sliding. */
    var civilians = [
      { x: 60, minX: 30, maxX: 112, dir: 1, speed: 15, pose: 'walk', phase: 0.2, bag: true, hat: 'scarf' },
      { x: 142, minX: 116, maxX: 244, dir: 1, speed: 18, pose: 'dogwalk', phase: 1.4, hat: 'cap' },
      { x: 194, minX: 174, maxX: 230, dir: 1, speed: 13, pose: 'browse', phase: 2.5, pauseTimer: 0, moving: true, hat: 'scarf' },
      { x: 274, minX: 242, maxX: 326, dir: -1, speed: 15, pose: 'walk', phase: 3.3 },
      { x: 342, minX: 342, maxX: 342, dir: 1, speed: 0, pose: 'cafe', phase: 0.8, moving: false },
    ];

    /* Funny commuter who walks into the pit, drops down, then climbs back up the escape ladder. */
    var pitWalker = { x: 374, y: sidewalkY, dir: 1, speed: 22, state: 'walk', vy: 0, wait: 0, phase: 0 };

    var climbers = [
      { path: towerStairs, u: 0.16, dir: 1, speed: 0.14, hardHat: true, vest: true },
      { path: towerStairs, u: 0.72, dir: -1, speed: 0.12, hardHat: true, vest: false },
      { path: scaffoldStairs, u: 0.35, dir: 1, speed: 0.17, hardHat: true, vest: true },
    ];

    var beamTeam = { x: 544, minX: 506, maxX: 598, dir: 1, speed: 17, phase: 0 };
    var dozer = { x: 678, minX: 662, maxX: 724, dir: 1, speed: 17, dirtPush: 0, smokeT: 0 };

    /* Second future architect alternates smoothly between walking and pausing to inspect his blueprint. */
    var architect = { x: 874, minX: 852, maxX: 918, dir: 1, speed: 14, pauseTimer: 1.4, moving: false, phase: 0 };

    function rebake() {
      palette = readPalette();
      plates.skyline = bakeSkylinePlate();
    }

    function emitPitDust(cx) {
      for (var i = 0; i < 8; i += 1) {
        dust.push({
          x: cx + (Math.random() - 0.5) * 20,
          y: sidewalkY - 1,
          vx: (Math.random() - 0.5) * 32,
          vy: -24 - Math.random() * 28,
          life: 0.55 + Math.random() * 0.25,
          max: 0.8,
        });
      }
    }

    /* Bake authentic pixel-art architecture on an integer 2px pixel grid. */
    function bakeSkylinePlate() {
      var c = makeOffscreen(W, H);
      if (!c || typeof c.getContext !== 'function') return null;
      var g = c.getContext('2d');
      if (!g) return null;
      if ('imageSmoothingEnabled' in g) g.imageSmoothingEnabled = false;

      var P = palette;

      /* --- 1. v0.10.0 European Cottage & Corner Bakery (x=24..136) --- */
      /* Stone/plaster wall base */
      pxRect(g, 28, 188, 104, sidewalkY - 188, P.wallLight);
      /* Horizontal timber beams */
      pxRect(g, 28, 188, 104, 4, P.wood);
      pxRect(g, 28, 210, 104, 4, P.wood);
      pxRect(g, 28, 188, 4, 26, P.wood);
      pxRect(g, 78, 188, 4, 26, P.wood);
      pxRect(g, 128, 188, 4, 26, P.wood);
      /* Corner stone quoins */
      for (var qy = 216; qy < sidewalkY; qy += 8) {
        pxRect(g, 28, qy, 6, 4, P.wallDark);
        pxRect(g, 126, qy, 6, 4, P.wallDark);
      }
      /* Brick chimney with cap */
      pxRect(g, 104, 146, 16, 28, P.brickA);
      pxRect(g, 102, 144, 20, 4, P.wallDark);
      for (var cy = 150; cy < 172; cy += 6) {
        pxRect(g, 104, cy, 16, 2, P.brickB);
      }
      /* Stepped copper-tiled gable roof */
      for (var ry = 0; ry < 15; ry += 1) {
        var rx = 20 + ry * 2;
        var rw = 120 - ry * 4;
        pxRect(g, rx, 186 - ry * 2, rw, 2, ry % 3 === 0 ? P.brickA : P.accent);
        pxRect(g, rx, 186 - ry * 2, 4, 2, P.wallDark);
        pxRect(g, rx + rw - 4, 186 - ry * 2, 4, 2, P.wallDark);
      }
      /* Attic dormer window */
      pxRect(g, 66, 166, 24, 16, P.wallLight);
      pxRect(g, 64, 164, 28, 4, P.wood);
      pxRect(g, 72, 170, 12, 10, P.glassWarm);
      pxRect(g, 77, 170, 2, 10, P.wood);
      /* Upper shuttered windows + flower boxes */
      var cWins = [40, 88];
      for (var cwi = 0; cwi < cWins.length; cwi += 1) {
        var wx = cWins[cwi];
        pxRect(g, wx - 4, 194, 4, 14, P.leafDark);
        pxRect(g, wx + 20, 194, 4, 14, P.leafDark);
        pxRect(g, wx, 194, 20, 14, cwi === 0 ? P.glassGlow : P.glassDark);
        pxRect(g, wx + 9, 194, 2, 14, P.wallDark);
        pxRect(g, wx, 200, 20, 2, P.wallDark);
        pxRect(g, wx - 2, 208, 24, 4, P.wood);
        pxRect(g, wx, 206, 6, 2, P.leafLight);
        pxRect(g, wx + 10, 206, 8, 2, P.leafMid);
        pxRect(g, wx + 4, 206, 2, 2, P.accent);
      }
      /* Ground-floor Bakery storefront */
      pxRect(g, 34, 214, 92, sidewalkY - 214, P.wallMid);
      pxRect(g, 38, 222, 54, 18, P.glassWarm);
      pxRect(g, 42, 232, 46, 2, P.wood);
      /* Tiny pixel pastry loaves */
      pxRect(g, 44, 228, 8, 4, P.brickA);
      pxRect(g, 56, 228, 6, 4, P.glassGlow);
      pxRect(g, 66, 228, 10, 4, P.brickA);
      /* Recessed bakery door with transom */
      pxRect(g, 100, 218, 20, sidewalkY - 218, P.wood);
      pxRect(g, 104, 220, 12, 6, P.glassGlow);
      pxRect(g, 104, 230, 12, 14, P.wallDark);
      pxRect(g, 114, 236, 2, 2, P.accent);
      /* Scalloped striped bakery awning */
      for (var ax = 34; ax < 96; ax += 6) {
        var isA = ((ax - 34) / 6) % 2 === 0;
        pxRect(g, ax, 212, 6, 8, isA ? P.accent : P.inkStrong);
        pxRect(g, ax, 220, 4, 2, isA ? P.accent : P.inkStrong);
      }

      /* --- 2. v0.11.0 Brick Townhouse & Corner Bookshop (x=164..274) --- */
      /* Masonry brick wall courses */
      pxRect(g, 168, 122, 102, sidewalkY - 122, P.brickA);
      for (var by = 122; by < 214; by += 6) {
        pxRect(g, 168, by, 102, 2, P.mortar, 0.45);
        var shift = ((by / 6) % 2) * 6;
        for (var bx = 168 + shift; bx < 268; bx += 12) {
          pxRect(g, bx, by + 2, 2, 4, P.brickB);
        }
      }
      /* Stepped Dutch/brick parapet gable */
      pxRect(g, 164, 118, 110, 6, P.wallDark);
      pxRect(g, 178, 112, 82, 6, P.brickA);
      pxRect(g, 176, 110, 86, 4, P.wallLight);
      pxRect(g, 198, 104, 42, 6, P.brickA);
      pxRect(g, 196, 102, 46, 4, P.wallLight);
      /* Twin chimney pots + skylight */
      pxRect(g, 176, 98, 8, 14, P.wallDark);
      pxRect(g, 254, 98, 8, 14, P.wallDark);
      pxRect(g, 208, 108, 22, 4, P.glassHi);
      /* Side vertical rain drainpipe */
      pxRect(g, 266, 124, 4, sidewalkY - 124, P.wallDark);
      /* 3 floors x 3 sash windows with stone lintels & sills */
      for (var fr = 0; fr < 3; fr += 1) {
        var wy = 132 + fr * 26;
        for (var fc = 0; fc < 3; fc += 1) {
          var fx = 178 + fc * 30;
          var lit = (fr + fc) % 3 !== 1;
          pxRect(g, fx - 2, wy - 4, 24, 4, P.wallLight);
          pxRect(g, fx, wy, 20, 18, lit ? P.glassWarm : P.glassDark);
          if (!lit) pxRect(g, fx + 2, wy + 2, 6, 4, P.glassHi);
          pxRect(g, fx + 9, wy, 2, 18, P.wallLight);
          pxRect(g, fx, wy + 8, 20, 2, P.wallLight);
          pxRect(g, fx - 2, wy + 18, 24, 4, P.wallLight);
        }
      }
      /* Ground-floor Corner Bookshop */
      pxRect(g, 170, 212, 98, sidewalkY - 212, P.wallDark);
      pxRect(g, 176, 218, 56, 22, P.glassGlow);
      /* Pixel bookshelf rows inside glowing window */
      var spineColors = [P.accent, P.wood, P.leafDark, P.glassDark, P.brickB];
      for (var shelf = 0; shelf < 2; shelf += 1) {
        pxRect(g, 178, 226 + shelf * 8, 52, 2, P.wood);
        for (var sp = 0; sp < 10; sp += 1) {
          pxRect(g, 180 + sp * 5, 220 + shelf * 8, 4, 6, spineColors[(sp + shelf * 2) % spineColors.length]);
        }
      }
      /* Bookshop door */
      pxRect(g, 242, 218, 20, sidewalkY - 218, P.wood);
      pxRect(g, 246, 222, 12, 10, P.glassWarm);
      /* Striped awning & hanging iron signboard */
      for (var bax = 172; bax < 236; bax += 6) {
        pxRect(g, bax, 208, 6, 8, ((bax - 172) / 6) % 2 === 0 ? P.accent : P.wallLight);
      }
      pxRect(g, 270, 194, 16, 2, P.inkStrong);
      pxRect(g, 272, 196, 14, 10, P.accent);
      pxRect(g, 275, 199, 8, 4, P.wallLight);
      /* Sidewalk A-frame chalkboard */
      pxRect(g, 232, 236, 8, 10, P.wood);
      pxRect(g, 234, 238, 4, 6, P.inkStrong);

      /* --- 3. v0.12.0 Art-Deco Mixed-Use Tower (x=300..418) --- */
      /* Main body + vertical stone pilasters */
      pxRect(g, 304, 108, 110, sidewalkY - 108, P.wallMid);
      for (var pil = 304; pil <= 406; pil += 26) {
        pxRect(g, pil, 108, 8, sidewalkY - 108, P.wallLight);
      }
      /* Art-Deco stepped crown & mechanical penthouse */
      pxRect(g, 314, 94, 90, 14, P.wallLight);
      pxRect(g, 314, 98, 90, 4, P.wallDark);
      pxRect(g, 328, 80, 62, 14, P.wallMid);
      pxRect(g, 326, 78, 66, 4, P.wallLight);
      pxRect(g, 344, 66, 30, 12, P.wallLight);
      /* Copper radio mast */
      pxRect(g, 357, 46, 4, 20, P.accent);
      /* Tall recessed window bays with diagonal glass highlights */
      for (var row = 0; row < 4; row += 1) {
        var ty = 114 + row * 22;
        for (var col = 0; col < 4; col += 1) {
          var tx = 314 + col * 26;
          var tLit = (row * 3 + col) % 3 === 0;
          pxRect(g, tx, ty, 16, 16, tLit ? P.glassWarm : P.glassDark);
          if (!tLit) {
            pxRect(g, tx + 2, ty + 2, 4, 4, P.glassHi);
            pxRect(g, tx + 6, ty + 6, 4, 4, P.glassHi);
          }
          pxRect(g, tx, ty + 16, 16, 6, P.wallDark);
        }
      }
      /* Ground-floor modern cafe & shop arcade */
      pxRect(g, 306, 208, 106, sidewalkY - 208, P.wallDark);
      pxRect(g, 304, 206, 110, 6, P.accent);
      pxRect(g, 314, 216, 36, 26, P.glassWarm);
      pxRect(g, 364, 216, 40, 26, P.glassGlow);
      pxRect(g, 352, 216, 10, 30, P.glassDark);

      /* Layered pixel-art trees (natural clusters, branching trunks) */
      var trees = [{ x: 150, y: 206, r: 1 }, { x: 428, y: 214, r: 0.85 }];
      for (var ti = 0; ti < trees.length; ti += 1) {
        var tr = trees[ti];
        pxRect(g, tr.x - 2, tr.y + 8, 4, sidewalkY - (tr.y + 8), P.wood);
        pxRect(g, tr.x - 4, tr.y + 6, 4, 4, P.wood);
        var s = Math.round(12 * tr.r);
        pxRect(g, tr.x - s, tr.y - 2, s * 2, 12, P.leafDark);
        pxRect(g, tr.x - s + 2, tr.y - 10, s * 2 - 4, 14, P.leafMid);
        pxRect(g, tr.x - s + 6, tr.y - 14, s * 2 - 12, 8, P.leafLight);
        pxRect(g, tr.x - s + 4, tr.y - 4, 6, 4, P.leafLight);
        pxRect(g, tr.x + 2, tr.y + 2, 6, 4, P.leafDark);
      }

      /* --- 4. v0.13.0 Skyscraper Lower Clad Curtain Wall (x=486..618) --- */
      pxRect(g, 486, 148, 132, sidewalkY - 148, P.wallDark);
      for (var sr = 0; sr < 3; sr += 1) {
        var sy = 152 + sr * 22;
        pxRect(g, 486, sy - 4, 132, 4, P.wallLight);
        for (var sc = 0; sc < 4; sc += 1) {
          var sx = 492 + sc * 32;
          var litRoom = (sr + sc) % 2 === 0;
          pxRect(g, sx, sy, 24, 16, litRoom ? P.glassWarm : P.glassDark);
          if (!litRoom) {
            pxRect(g, sx + 2, sy + 2, 4, 4, P.glassHi);
            pxRect(g, sx + 6, sy + 6, 4, 4, P.glassHi);
          }
          pxRect(g, sx + 12, sy, 2, 16, P.wallDark);
        }
      }
      /* Ground-floor plywood site hoarding */
      pxRect(g, 486, 222, 132, sidewalkY - 222, P.wallMid);
      pxRect(g, 486, 220, 132, 2, P.accent);
      for (var hx = 492; hx < 614; hx += 16) {
        pxRect(g, hx, 222, 2, 24, P.wallDark);
      }
      /* Tower crane pixel lattice mast (x=632..644) */
      pxRect(g, 632, 42, 2, sidewalkY - 42, P.inkStrong);
      pxRect(g, 642, 42, 2, sidewalkY - 42, P.inkStrong);
      for (var my = 48; my < sidewalkY; my += 10) {
        pxRect(g, 634, my, 8, 2, P.inkStrong);
        pxRect(g, 634, my + 2, 2, 2, P.inkMuted);
        pxRect(g, 638, my + 6, 2, 2, P.inkMuted);
      }

      /* --- 5. v0.14.0 Concrete Core, Rebar & Timber Stack (x=674..804) --- */
      pxRect(g, 676, 236, 128, sidewalkY - 236, P.wallMid);
      pxRect(g, 676, 234, 128, 4, P.wallLight);
      /* Vertical steel rebar rods */
      for (var rb = 682; rb <= 714; rb += 8) {
        pxRect(g, rb, 222, 2, 12, P.accent);
      }
      /* Stacked timber lumber beside pad */
      pxRect(g, 682, 228, 22, 4, P.wood);
      pxRect(g, 684, 224, 18, 4, P.accent);

      /* --- 6. future Blueprint Twin Futuristic Spires (x=830..938) --- */
      pxRect(g, 836, 94, 40, sidewalkY - 94, P.wallDark, 0.35);
      pxRect(g, 888, 60, 44, sidewalkY - 60, P.wallDark, 0.35);
      /* Tapered crowns */
      pxRect(g, 844, 80, 24, 14, P.wallDark, 0.35);
      pxRect(g, 898, 46, 24, 14, P.wallDark, 0.35);
      pxRect(g, 908, 30, 4, 16, P.inkMuted, 0.55);
      /* Pixel blueprint grid lines */
      for (var fy = 70; fy < sidewalkY; fy += 12) {
        if (fy >= 94) pxRect(g, 836, fy, 40, 2, P.inkMuted, 0.35);
        pxRect(g, 888, fy, 44, 2, P.inkMuted, 0.35);
      }
      /* Skybridge truss */
      pxRect(g, 876, 138, 12, 10, P.inkMuted, 0.45);
      /* Blueprint outlines */
      pxRect(g, 834, 94, 2, sidewalkY - 94, P.inkMuted, 0.65);
      pxRect(g, 876, 94, 2, sidewalkY - 94, P.inkMuted, 0.65);
      pxRect(g, 886, 60, 2, sidewalkY - 60, P.inkMuted, 0.65);
      pxRect(g, 932, 60, 2, sidewalkY - 60, P.inkMuted, 0.65);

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
        tabs[ti].setAttribute('aria-selected', tabs[ti] === matchedTab ? 'true' : 'false');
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

      for (var bi = 0; bi < birds.length; bi += 1) {
        var bd = birds[bi];
        bd.x += bd.speed * dt;
        if (bd.x > 460) bd.x = 12;
      }

      /* Cars drive toward the pit hole, tip nose-first in, then re-enter smoothly from off-screen left. */
      for (var ci = 0; ci < cars.length; ci += 1) {
        var car = cars[ci];
        var bodyW = car.kind === 'van' ? 40 : (car.kind === 'sedan' ? 34 : 28);
        if (car.state === 'drive') {
          car.x += car.speed * dt;
          car.wheelPh += car.speed * dt * 0.28;
          if (car.x + bodyW * 0.62 > pitLeft + 4) {
            car.state = 'falling';
            car.vy = 22;
            emitPitDust(pitLeft + 18);
          }
        } else if (car.state === 'falling') {
          car.x += 12 * dt;
          car.vy += 280 * dt;
          car.yOff += car.vy * dt;
          car.angle = Math.min(1.18, car.angle + dt * 3.4);
          car.wheelPh += dt * 14;
          if (car.yOff > 56) {
            car.state = 'wait';
            car.wait = 0.65;
          }
        } else {
          car.wait -= dt;
          if (car.wait <= 0) {
            car.x = car.startX;
            car.yOff = 0;
            car.vy = 0;
            car.angle = 0;
            car.state = 'drive';
          }
        }
      }

      /* Cyclist rides into the pit hole and later re-enters smoothly from off-screen left. */
      if (cyclist.state === 'ride') {
        cyclist.x += cyclist.speed * dt;
        cyclist.phase += cyclist.speed * dt * 0.24;
        if (cyclist.x > pitLeft + 4) {
          cyclist.state = 'falling';
          cyclist.vy = 28;
          emitPitDust(pitLeft + 16);
        }
      } else if (cyclist.state === 'falling') {
        cyclist.x += 16 * dt;
        cyclist.vy += 260 * dt;
        cyclist.yOff += cyclist.vy * dt;
        cyclist.angle = Math.min(1.1, cyclist.angle + dt * 3.8);
        if (cyclist.yOff > 60) {
          cyclist.state = 'wait';
          cyclist.wait = 1.6;
        }
      } else {
        cyclist.wait -= dt;
        if (cyclist.wait <= 0) {
          cyclist.x = cyclist.startX;
          cyclist.yOff = 0;
          cyclist.vy = 0;
          cyclist.angle = 0;
          cyclist.state = 'ride';
        }
      }

      /* Peaceful townspeople walking and pausing at the bookshop */
      for (var wi = 0; wi < civilians.length; wi += 1) {
        var cv = civilians[wi];
        if (cv.speed <= 0) {
          cv.phase += dt * 1.4;
          continue;
        }
        if (cv.pose === 'browse' && cv.pauseTimer > 0) {
          cv.pauseTimer -= dt;
          cv.moving = false;
          cv.phase += dt * 1.5;
          continue;
        }
        cv.moving = true;
        cv.x += cv.dir * cv.speed * dt;
        cv.phase += cv.speed * dt * 0.36;
        if (cv.pose === 'browse' && Math.abs(cv.x - 204) < 1.0 && Math.random() < dt * 2.2) {
          cv.pauseTimer = 1.8;
        }
        if (cv.x >= cv.maxX) { cv.x = cv.maxX; cv.dir = -1; }
        if (cv.x <= cv.minX) { cv.x = cv.minX; cv.dir = 1; }
      }

      /* Funny distracted commuter: falls into pit hole, climbs back up the escape ladder. */
      if (pitWalker.state === 'walk') {
        pitWalker.x += pitWalker.dir * pitWalker.speed * dt;
        pitWalker.phase += pitWalker.speed * dt * 0.38;
        if (pitWalker.dir > 0 && pitWalker.x >= pitLeft + 10) {
          pitWalker.state = 'pitFall';
          pitWalker.vy = 20;
          emitPitDust(pitLeft + 18);
        } else if (pitWalker.dir < 0 && pitWalker.x <= 324) {
          pitWalker.dir = 1;
        }
      } else if (pitWalker.state === 'pitFall') {
        pitWalker.vy += 240 * dt;
        pitWalker.y += pitWalker.vy * dt;
        pitWalker.phase += dt * 6;
        if (pitWalker.y >= pitBottom + 24) {
          pitWalker.state = 'pitWait';
          pitWalker.wait = 0.65;
        }
      } else if (pitWalker.state === 'pitWait') {
        pitWalker.wait -= dt;
        if (pitWalker.wait <= 0) {
          pitWalker.state = 'pitClimb';
          pitWalker.x = pitLeft + 8;
          pitWalker.y = pitBottom + 2;
        }
      } else if (pitWalker.state === 'pitClimb') {
        pitWalker.y -= 26 * dt;
        pitWalker.phase += dt * 8;
        if (pitWalker.y <= sidewalkY) {
          pitWalker.y = sidewalkY;
          pitWalker.x = pitLeft - 4;
          pitWalker.dir = -1;
          pitWalker.state = 'walk';
        }
      }

      /* Stair climbers on skyscraper & scaffold stairs */
      for (var cl = 0; cl < climbers.length; cl += 1) {
        var cm = climbers[cl];
        cm.u += cm.dir * cm.speed * dt;
        if (cm.u >= 1) { cm.u = 1; cm.dir = -1; }
        if (cm.u <= 0) { cm.u = 0; cm.dir = 1; }
      }

      /* Steel beam carriers on v0.13.0 sidewalk */
      beamTeam.x += beamTeam.dir * beamTeam.speed * dt;
      beamTeam.phase += beamTeam.speed * dt * 0.36;
      if (beamTeam.x >= beamTeam.maxX) { beamTeam.x = beamTeam.maxX; beamTeam.dir = -1; }
      if (beamTeam.x <= beamTeam.minX) { beamTeam.x = beamTeam.minX; beamTeam.dir = 1; }

      /* Bulldozer grading dirt mound */
      dozer.x += dozer.dir * dozer.speed * dt;
      if (dozer.x >= dozer.maxX) { dozer.x = dozer.maxX; dozer.dir = -1; }
      else if (dozer.x <= dozer.minX) { dozer.x = dozer.minX; dozer.dir = 1; }
      var pushing = dozer.dir > 0 && dozer.x > 702;
      dozer.dirtPush += ((pushing ? 1 : 0) - dozer.dirtPush) * Math.min(1, dt * 4);
      if (pushing && Math.random() < dt * 14) {
        dust.push({
          x: dozer.x + 51,
          y: sidewalkY - 3 - Math.random() * 4,
          vx: 10 + Math.random() * 18,
          vy: -16 - Math.random() * 18,
          life: 0.45 + Math.random() * 0.25,
          max: 0.7,
        });
      }
      dozer.smokeT += dt;
      if (dozer.smokeT > (dozer.dir > 0 ? 0.3 : 0.65)) {
        dozer.smokeT = 0;
        smoke.push({
          x: dozer.x + 31,
          y: sidewalkY - 29,
          vx: -6 - Math.random() * 6,
          vy: -14 - Math.random() * 8,
          life: 1.0,
          max: 1.0,
          size: 3.5,
        });
      }

      /* Future architect: walk smoothly with coupled stride, pause naturally to inspect blueprint */
      if (architect.pauseTimer > 0) {
        architect.pauseTimer -= dt;
        architect.moving = false;
        architect.phase += dt * 1.4;
      } else {
        architect.moving = true;
        architect.x += architect.dir * architect.speed * dt;
        architect.phase += architect.speed * dt * 0.42;
        if (architect.x >= architect.maxX) {
          architect.x = architect.maxX;
          architect.dir = -1;
          architect.pauseTimer = 2.0;
        } else if (architect.x <= architect.minX) {
          architect.x = architect.minX;
          architect.dir = 1;
          architect.pauseTimer = 2.0;
        }
      }

      /* Hammer strike sparks on copper rivet (581, 86) right at strike frame */
      var hPh = time * 4.8;
      var hCyc = (((hPh % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)) / (Math.PI * 2);
      if (hCyc >= 0.75 && hCyc <= 0.84 && Math.random() < dt * 36) {
        sparks.push({
          x: 581,
          y: 86,
          vx: (Math.random() - 0.5) * 46,
          vy: -18 - Math.random() * 24,
          life: 0.34,
          max: 0.34,
          hot: true,
        });
      }
      /* Welder sparks at bolted steel column gusset (581, 111) */
      if (Math.random() < dt * 18) {
        sparks.push({
          x: 581,
          y: 111,
          vx: (Math.random() - 0.7) * 48,
          vy: -14 - Math.random() * 24,
          life: 0.44 + Math.random() * 0.28,
          max: 0.72,
          hot: Math.random() < 0.7,
        });
      }
      for (var si = sparks.length - 1; si >= 0; si -= 1) {
        var sp = sparks[si];
        sp.x += sp.vx * dt;
        sp.y += sp.vy * dt;
        sp.vy += 125 * dt;
        sp.life -= dt;
        if (sp.life <= 0) sparks.splice(si, 1);
      }

      /* Shoveler gravel toss out of dirt mound */
      if (Math.sin(time * 3.1) > 0.72 && Math.random() < dt * 10) {
        dust.push({
          x: 786,
          y: sidewalkY - 9,
          vx: -18 - Math.random() * 14,
          vy: -24 - Math.random() * 12,
          life: 0.46,
          max: 0.46,
        });
      }
      for (var di = dust.length - 1; di >= 0; di -= 1) {
        var p = dust[di];
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.vy += 90 * dt;
        p.life -= dt;
        if (p.life <= 0) dust.splice(di, 1);
      }

      /* Cottage chimney smoke puffs */
      if (Math.random() < dt * 3.0) {
        smoke.push({
          x: 112 + (Math.random() - 0.5) * 4,
          y: 142,
          vx: 8 + Math.random() * 6,
          vy: -12 - Math.random() * 6,
          life: 1.6,
          max: 1.6,
          size: 4,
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

    function drawDynamicTownDetails() {
      /* Vintage streetlamp at x=288 with soft warm glow */
      ctx.strokeStyle = palette.inkStrong;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(288, sidewalkY);
      ctx.lineTo(288, 200);
      ctx.lineTo(294, 198);
      ctx.stroke();
      ctx.fillStyle = palette.warn;
      ctx.globalAlpha = 0.24 + 0.1 * Math.sin(time * 2.1);
      strokeDisc(ctx, 294, 201, 6, palette.warn);
      ctx.globalAlpha = 1;
      strokeDisc(ctx, 294, 201, 2.2, palette.accent);

      /* Outdoor cafe umbrella table at v0.12.0 */
      ctx.strokeStyle = palette.inkStrong;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(354, sidewalkY);
      ctx.lineTo(354, 224);
      ctx.moveTo(344, 237);
      ctx.lineTo(364, 237);
      ctx.stroke();
      ctx.fillStyle = palette.accent;
      ctx.fillRect(341, 221, 26, 4);

      /* Blinking aviation beacon on Art-Deco tower mast */
      ctx.fillStyle = palette.accent;
      ctx.globalAlpha = 0.4 + 0.55 * Math.abs(Math.sin(time * 2.2));
      strokeDisc(ctx, 359, 44, 3.2, palette.accent);
      ctx.globalAlpha = 1;

      /* Site entrance gate frame on v0.13.0 ground hoarding */
      ctx.fillStyle = palette.bg;
      ctx.fillRect(536, 222, 34, sidewalkY - 222);
      ctx.strokeStyle = palette.accent;
      ctx.lineWidth = 1.4;
      ctx.strokeRect(536, 222, 34, sidewalkY - 222);
    }

    function drawStairway(pts) {
      for (var i = 0; i < pts.length - 1; i += 1) {
        var ax = pts[i][0];
        var ay = pts[i][1];
        var bx = pts[i + 1][0];
        var by = pts[i + 1][1];
        ctx.strokeStyle = palette.inkStrong;
        ctx.lineWidth = 2.0;
        ctx.beginPath();
        ctx.moveTo(ax, ay);
        ctx.lineTo(bx, by);
        ctx.stroke();

        ctx.strokeStyle = palette.accent;
        ctx.lineWidth = 1.0;
        ctx.beginPath();
        ctx.moveTo(ax, ay - 9);
        ctx.lineTo(bx, by - 9);
        ctx.moveTo(ax, ay);
        ctx.lineTo(ax, ay - 9);
        ctx.moveTo(bx, by);
        ctx.lineTo(bx, by - 9);
        ctx.stroke();

        ctx.fillStyle = palette.inkStrong;
        for (var t = 1; t < 6; t += 1) {
          var u = t / 6;
          ctx.fillRect(ax + (bx - ax) * u - 2.5, ay + (by - ay) * u - 1, 5, 1.5);
        }
      }
    }

    function drawSteelFrameAndCrane(selected) {
      var sx = 486;
      var sw = 132;
      var bot = 148;
      var top = 70;
      var fh = (bot - top) / 3;

      ctx.strokeStyle = palette.inkStrong;
      ctx.lineWidth = 2.0;
      for (var c = 0; c <= 4; c += 1) {
        var cx = sx + (sw * c) / 4;
        ctx.beginPath();
        ctx.moveTo(cx, bot);
        ctx.lineTo(cx, top);
        ctx.stroke();
      }
      for (var f = 0; f <= 3; f += 1) {
        var fy = bot - f * fh;
        ctx.beginPath();
        ctx.moveTo(sx, fy);
        ctx.lineTo(sx + sw, fy);
        ctx.stroke();
      }

      /* Safety mesh on left upper bay */
      ctx.fillStyle = palette.accent;
      ctx.globalAlpha = 0.14;
      ctx.fillRect(sx + 2, 122, 30, 24);
      ctx.globalAlpha = 1;

      /* Exterior vertical ladder on right column */
      ctx.strokeStyle = palette.inkMuted;
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(611, 148);
      ctx.lineTo(611, sidewalkY);
      ctx.moveTo(617, 148);
      ctx.lineTo(617, sidewalkY);
      for (var ry = 156; ry < sidewalkY; ry += 8) {
        ctx.moveTo(611, ry);
        ctx.lineTo(617, ry);
      }
      ctx.stroke();

      drawStairway(towerStairs);

      /* Physical workbench & copper rivet on deck y=96 for the hammering builder */
      ctx.fillStyle = palette.wood;
      ctx.fillRect(576, 87, 20, 4);
      ctx.fillRect(578, 91, 3, 5);
      ctx.fillRect(591, 91, 3, 5);
      ctx.fillStyle = palette.accent;
      ctx.fillRect(579, 85, 4, 2.5);

      /* Bolted steel gusset plate on column x=585 for the welder */
      ctx.fillStyle = palette.wallLight;
      ctx.fillRect(580, 107, 6, 9);
      ctx.fillStyle = palette.accent;
      ctx.fillRect(580.5, 110, 2.2, 2.2);

      /* Tower crane jib (apex y=22, clear headroom) */
      var mastX = 638;
      var jibY = 42;
      var jibL = 482;
      var jibR = 668;
      ctx.strokeStyle = selected ? palette.accent : palette.inkStrong;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(jibL, jibY);
      ctx.lineTo(jibR, jibY);
      ctx.moveTo(jibL + 24, jibY - 10);
      ctx.lineTo(mastX, jibY - 20);
      ctx.lineTo(jibR - 8, jibY - 10);
      ctx.moveTo(jibL + 24, jibY - 10);
      ctx.lineTo(jibL, jibY);
      ctx.moveTo(jibR - 8, jibY - 10);
      ctx.lineTo(jibR, jibY);
      ctx.stroke();

      /* Crane operator cab & seated operator */
      ctx.fillStyle = palette.bg;
      ctx.fillRect(622, 46, 18, 12);
      ctx.strokeStyle = palette.inkStrong;
      ctx.lineWidth = 1.2;
      ctx.strokeRect(622, 46, 18, 12);
      strokeDisc(ctx, 630, 51, 2.1, palette.inkStrong);
      ctx.fillStyle = palette.accent;
      ctx.fillRect(627, 48, 6, 1.8);

      ctx.fillStyle = palette.inkStrong;
      ctx.fillRect(jibR - 18, jibY + 1, 16, 10);

      /* Sliding trolley & hoisted steel I-beam */
      var trolleyX = 556 + Math.sin(time * 0.62) * 34;
      var beamY = jibY + 14 + Math.sin(time * 0.9) * 5;
      ctx.fillStyle = palette.accent;
      ctx.fillRect(trolleyX - 5, jibY - 2, 10, 6);
      ctx.strokeStyle = palette.inkStrong;
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(trolleyX, jibY + 4);
      ctx.lineTo(trolleyX, beamY);
      ctx.stroke();
      ctx.fillStyle = palette.accent;
      ctx.fillRect(trolleyX - 18, beamY, 36, 4);
      ctx.fillRect(trolleyX - 20, beamY - 1, 3.5, 6);
      ctx.fillRect(trolleyX + 16.5, beamY - 1, 3.5, 6);
    }

    function drawScaffoldAndDirtMound(selected) {
      ctx.save();
      ctx.strokeStyle = selected ? palette.accent : palette.inkMuted;
      ctx.lineWidth = 1.2;
      ctx.setLineDash([4, 4]);
      ctx.strokeRect(682, 114, 116, 120);
      ctx.restore();

      ctx.strokeStyle = palette.inkStrong;
      ctx.lineWidth = 1.2;
      ctx.globalAlpha = selected ? 0.92 : 0.6;
      for (var c = 0; c <= 3; c += 1) {
        var cx = 718 + c * 26;
        ctx.beginPath();
        ctx.moveTo(cx, 236);
        ctx.lineTo(cx, 152);
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.moveTo(718, 196);
      ctx.lineTo(796, 196);
      ctx.moveTo(718, 152);
      ctx.lineTo(796, 152);
      ctx.stroke();
      ctx.globalAlpha = 1;

      drawStairway(scaffoldStairs);

      /* Layered pixel dirt / gravel mound */
      var shift = dozer.dirtPush * 5;
      var peakX = 786 + shift * 0.4;
      var peakY = 224 - dozer.dirtPush * 3;
      ctx.fillStyle = palette.wallDark;
      ctx.beginPath();
      ctx.moveTo(758 + shift * 0.5, sidewalkY);
      ctx.lineTo(peakX - 10, peakY + 8);
      ctx.lineTo(peakX, peakY);
      ctx.lineTo(806, sidewalkY - 12);
      ctx.lineTo(816, sidewalkY);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = palette.inkMuted;
      ctx.fillRect(peakX - 8, peakY + 4, 12, 4);
      ctx.fillStyle = palette.accent;
      ctx.fillRect(peakX - 4, peakY + 7, 3, 2);
      ctx.fillRect(peakX + 6, peakY + 10, 2.5, 2.5);
    }

    function drawBulldozer() {
      var bx = dozer.x;
      var by = sidewalkY;
      var pushing = dozer.dir > 0 && bx > 702;
      var bladeDrop = pushing ? 2 : (dozer.dir < 0 ? -3 : 0);

      ctx.save();
      ctx.fillStyle = palette.inkStrong;
      ctx.fillRect(bx + 2, by - 9, 36, 9);
      ctx.fillStyle = palette.bg;
      ctx.fillRect(bx + 5, by - 7, 30, 5);
      for (var w = 0; w < 4; w += 1) {
        strokeDisc(ctx, bx + 8 + w * 8, by - 4.5, 2.2, palette.inkMuted);
      }
      var cleatPhase = ((bx * 0.7) % 6 + 6) % 6;
      ctx.fillStyle = palette.accent;
      for (var cl = cleatPhase; cl < 34; cl += 6) {
        ctx.fillRect(bx + 3 + cl, by - 10, 2.2, 1.5);
        ctx.fillRect(bx + 3 + cl, by - 1, 2.2, 1.5);
      }

      ctx.fillStyle = palette.accent;
      ctx.fillRect(bx + 18, by - 20, 20, 11);
      ctx.fillStyle = palette.inkStrong;
      ctx.fillRect(bx + 22, by - 18, 12, 3);
      ctx.fillRect(bx + 22, by - 14, 12, 1.5);
      ctx.fillRect(bx + 30, by - 27, 2.5, 7);

      ctx.strokeStyle = palette.inkStrong;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(bx + 5, by - 9);
      ctx.lineTo(bx + 5, by - 27);
      ctx.lineTo(bx + 19, by - 27);
      ctx.lineTo(bx + 19, by - 20);
      ctx.stroke();

      strokeDisc(ctx, bx + 11.5, by - 21.5, 2.1, palette.inkStrong);
      ctx.fillStyle = palette.accent;
      ctx.fillRect(bx + 9, by - 24.5, 5.2, 1.8);
      ctx.strokeStyle = palette.inkStrong;
      ctx.lineWidth = 2.0;
      ctx.beginPath();
      ctx.moveTo(bx + 11.5, by - 19);
      ctx.lineTo(bx + 11.5, by - 12);
      ctx.stroke();
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.moveTo(bx + 11.5, by - 17);
      ctx.lineTo(bx + 17, by - 15 + Math.sin(time * 5) * 1.6);
      ctx.stroke();

      ctx.strokeStyle = palette.inkStrong;
      ctx.lineWidth = 2.0;
      ctx.beginPath();
      ctx.moveTo(bx + 34, by - 7);
      ctx.lineTo(bx + 46, by - 6 + bladeDrop);
      ctx.stroke();
      ctx.fillStyle = palette.inkStrong;
      ctx.fillRect(bx + 46, by - 17 + bladeDrop, 4, 15);
      ctx.fillStyle = palette.accent;
      ctx.fillRect(bx + 50, by - 16 + bladeDrop, 2.2, 14);
      ctx.restore();
    }

    function drawCar(car) {
      if (car.state === 'wait') return;
      var bodyW = car.kind === 'van' ? 40 : (car.kind === 'sedan' ? 34 : 28);
      var bodyH = car.kind === 'van' ? 11 : 7;
      var bounce = car.state === 'drive' ? Math.sin(car.wheelPh * 2) * 0.4 : 0;
      var cx = car.x + bodyW * 0.5;
      var cy = roadY - 3 - bodyH * 0.5 + car.yOff + bounce;

      ctx.save();
      if (typeof ctx.translate === 'function') {
        ctx.translate(cx, cy);
        if (car.angle && typeof ctx.rotate === 'function') ctx.rotate(car.angle);
        ctx.translate(-cx, -cy);
      }

      var x = car.x;
      var bodyY = cy - bodyH * 0.5;
      ctx.fillStyle = car.kind === 'van' ? palette.accent : palette.inkStrong;
      ctx.fillRect(x, bodyY, bodyW, bodyH);

      if (car.kind === 'van') {
        ctx.fillStyle = palette.bg;
        ctx.fillRect(x + bodyW - 10, bodyY + 2, 8, 4.5);
        ctx.fillStyle = palette.inkStrong;
        ctx.fillRect(x + 4, bodyY + 3, 18, 2);
      } else {
        ctx.fillStyle = palette.inkStrong;
        ctx.fillRect(x + 6, bodyY - 5, bodyW - 12, 5);
        ctx.fillStyle = palette.bg;
        ctx.fillRect(x + 8, bodyY - 4, bodyW - 16, 3.2);
      }

      ctx.fillStyle = palette.warn;
      ctx.fillRect(x + bodyW - 2, bodyY + 2, 2.2, 2.2);
      ctx.fillStyle = palette.accent;
      ctx.fillRect(x, bodyY + 2, 2.2, 2.2);

      var wheels = [x + 7, x + bodyW - 7];
      for (var i = 0; i < wheels.length; i += 1) {
        strokeDisc(ctx, wheels[i], bodyY + bodyH + 0.4, 3.0, palette.inkStrong);
        strokeDisc(ctx, wheels[i], bodyY + bodyH + 0.4, 1.3, palette.bg);
        var sx = Math.cos(car.wheelPh) * 2.1;
        var sy = Math.sin(car.wheelPh) * 2.1;
        ctx.strokeStyle = palette.inkStrong;
        ctx.lineWidth = 0.8;
        ctx.beginPath();
        ctx.moveTo(wheels[i] - sx, bodyY + bodyH + 0.4 - sy);
        ctx.lineTo(wheels[i] + sx, bodyY + bodyH + 0.4 + sy);
        ctx.stroke();
      }
      ctx.restore();
    }

    function drawCyclist() {
      if (cyclist.state === 'wait') return;
      var x = cyclist.x;
      var by = 257 + cyclist.yOff;
      ctx.save();
      if (cyclist.angle && typeof ctx.translate === 'function' && typeof ctx.rotate === 'function') {
        ctx.translate(x, by - 10);
        ctx.rotate(cyclist.angle);
        ctx.translate(-x, -(by - 10));
      }

      var w1 = x - 8;
      var w2 = x + 8;
      ctx.strokeStyle = palette.inkStrong;
      ctx.lineWidth = 1.2;
      for (var i = 0; i < 2; i += 1) {
        var wx = i === 0 ? w1 : w2;
        ctx.beginPath();
        if (typeof ctx.arc === 'function') ctx.arc(wx, by - 4, 4.2, 0, Math.PI * 2);
        else ctx.strokeRect(wx - 4, by - 8, 8, 8);
        ctx.stroke();
      }
      ctx.strokeStyle = palette.accent;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(w1, by - 4);
      ctx.lineTo(x - 1, by - 4);
      ctx.lineTo(x + 4, by - 10);
      ctx.lineTo(w2, by - 4);
      ctx.moveTo(x - 1, by - 4);
      ctx.lineTo(x - 3, by - 11);
      ctx.lineTo(x + 4, by - 10);
      ctx.stroke();

      var pedX = x - 1 + Math.cos(cyclist.phase) * 2.8;
      var pedY = by - 4 + Math.sin(cyclist.phase) * 2.8;
      var pedX2 = x - 1 - Math.cos(cyclist.phase) * 2.8;
      var pedY2 = by - 4 - Math.sin(cyclist.phase) * 2.8;
      var hipX = x - 2.5;
      var hipY = by - 12.5;
      var shX = x + 2.2;
      var shY = by - 17.5;
      var knee1 = solveIK(hipX, hipY, pedX, pedY, 4.8, 4.8, -1);
      var knee2 = solveIK(hipX, hipY, pedX2, pedY2, 4.8, 4.8, -1);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      strokeLimb(ctx, hipX, hipY, knee2.x, knee2.y, pedX2, pedY2, 1.6, palette.inkMuted);
      strokeLimb(ctx, hipX, hipY, knee1.x, knee1.y, pedX, pedY, 1.7, palette.inkStrong);
      ctx.strokeStyle = palette.inkStrong;
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(hipX, hipY);
      ctx.lineTo(shX, shY);
      ctx.stroke();
      ctx.strokeStyle = palette.inkStrong;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(shX, shY);
      ctx.lineTo(x + 5.5, by - 12.5);
      ctx.stroke();
      strokeDisc(ctx, shX + 1, shY - 3, 2.1, palette.inkStrong);
      ctx.fillStyle = palette.accent;
      ctx.fillRect(shX - 1.2, shY - 5.5, 4.6, 1.5);
      ctx.restore();
    }

    function drawDog(ownerX, ownerDir, ownerHandX, ownerHandY, phase) {
      var dx = ownerX + ownerDir * 14;
      var dy = sidewalkY;
      var leg = Math.sin(phase * 2.2) * 2.4;
      ctx.save();
      ctx.strokeStyle = palette.accent;
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      ctx.moveTo(ownerHandX, ownerHandY);
      ctx.lineTo(dx + ownerDir * 2.5, dy - 6.2);
      ctx.stroke();
      ctx.fillStyle = palette.inkStrong;
      ctx.fillRect(dx - 4.2, dy - 6.4, 8.4, 3.2);
      ctx.fillRect(ownerDir > 0 ? dx + 2.5 : dx - 5.5, dy - 8.4, 3.2, 2.8);
      ctx.strokeStyle = palette.inkStrong;
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(dx - 3, dy - 3.5);
      ctx.lineTo(dx - 3 + leg, dy);
      ctx.moveTo(dx + 3, dy - 3.5);
      ctx.lineTo(dx + 3 - leg, dy);
      ctx.moveTo(dx - ownerDir * 4.2, dy - 6.2);
      ctx.lineTo(dx - ownerDir * 6.5, dy - 8.4 + Math.sin(time * 12) * 1.4);
      ctx.stroke();
      ctx.restore();
    }

    function drawPitBack() {
      /* Open dark shaft between v0.12.0 and v0.13.0 */
      ctx.fillStyle = palette.pitBg;
      ctx.fillRect(pitLeft, sidewalkY - 1, pitRight - pitLeft, pitBottom - (sidewalkY - 1));
      /* Wooden escape ladder against left wall inside pit */
      ctx.strokeStyle = palette.wood;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(pitLeft + 5, sidewalkY - 2);
      ctx.lineTo(pitLeft + 5, pitBottom - 1);
      ctx.moveTo(pitLeft + 11, sidewalkY - 2);
      ctx.lineTo(pitLeft + 11, pitBottom - 1);
      for (var ly = sidewalkY + 4; ly < pitBottom - 2; ly += 6) {
        ctx.moveTo(pitLeft + 5, ly);
        ctx.lineTo(pitLeft + 11, ly);
      }
      ctx.stroke();
    }

    function drawPitRimAndSign() {
      /* Timber shoring planks lining both shaft walls */
      ctx.fillStyle = palette.wood;
      ctx.fillRect(pitLeft - 2, sidewalkY - 2, 4, pitBottom - sidewalkY + 2);
      ctx.fillRect(pitRight - 2, sidewalkY - 2, 4, pitBottom - sidewalkY + 2);
      /* Striped caution curb rim on left/right edges */
      for (var c = 0; c < 3; c += 1) {
        ctx.fillStyle = c % 2 === 0 ? palette.accent : palette.inkStrong;
        ctx.fillRect(pitLeft - 12 + c * 4, sidewalkY - 3, 4, 3);
        ctx.fillRect(pitRight + c * 4, sidewalkY - 3, 4, 3);
      }
      /* Warning sign & cones beside pit */
      ctx.fillStyle = palette.accent;
      ctx.fillRect(pitLeft - 6, sidewalkY - 6, 4, 6);
      ctx.fillRect(pitRight + 2, sidewalkY - 6, 4, 6);
      ctx.fillStyle = palette.inkStrong;
      ctx.fillRect(pitLeft - 11, sidewalkY - 16, 2, 16);
      ctx.fillStyle = palette.warn;
      ctx.fillRect(pitLeft - 15, sidewalkY - 22, 10, 8);
      ctx.fillStyle = palette.pitBg;
      ctx.fillRect(pitLeft - 11, sidewalkY - 20, 2, 3);
      ctx.fillRect(pitLeft - 11, sidewalkY - 16, 2, 1);
    }

    function drawTripod(tx) {
      ctx.strokeStyle = palette.inkMuted;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(tx, sidewalkY - 16);
      ctx.lineTo(tx - 6, sidewalkY);
      ctx.moveTo(tx, sidewalkY - 16);
      ctx.lineTo(tx + 6, sidewalkY);
      ctx.moveTo(tx, sidewalkY - 16);
      ctx.lineTo(tx, sidewalkY);
      ctx.stroke();
      ctx.fillStyle = palette.accent;
      ctx.fillRect(tx - 3.5, sidewalkY - 19, 7, 3.5);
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
        ctx.fillRect(gx, 14, 2, 1);
      }

      /* Tiny gliding sky birds */
      ctx.strokeStyle = palette.inkMuted;
      ctx.lineWidth = 1.1;
      for (var bi = 0; bi < birds.length; bi += 1) {
        var bd = birds[bi];
        var flap = Math.sin(time * 4.2 + bd.phase) * 2.5;
        ctx.beginPath();
        ctx.moveTo(bd.x - 5, bd.y - flap);
        ctx.lineTo(bd.x, bd.y);
        ctx.lineTo(bd.x + 5, bd.y - flap);
        ctx.stroke();
      }

      /* Crisp pixel-art skyline plate */
      if (plates.skyline) {
        if ('imageSmoothingEnabled' in ctx) ctx.imageSmoothingEnabled = false;
        ctx.drawImage(plates.skyline, 0, 0, W, H);
      }

      drawDynamicTownDetails();
      drawSteelFrameAndCrane(activeId === 'v0-13-0');
      drawScaffoldAndDirtMound(activeId === 'v0-14-0');

      /* Subtle blueprint scanline on future megastructure */
      if (activeId === 'future') {
        var scanY = sidewalkY - 10 - ((time * 32) % 180);
        ctx.fillStyle = palette.accent;
        ctx.globalAlpha = 0.58;
        ctx.fillRect(832, scanY, 102, 1.5);
        ctx.globalAlpha = 1;
      }

      /* Chimney and bulldozer smoke puffs */
      for (var sm = 0; sm < smoke.length; sm += 1) {
        var pf = smoke[sm];
        ctx.fillStyle = palette.inkMuted;
        ctx.globalAlpha = Math.max(0, pf.life / pf.max) * 0.48;
        var sz = pf.size || 4;
        ctx.fillRect(pf.x, pf.y, sz, sz * 0.75);
      }
      ctx.globalAlpha = 1;

      /* Sidewalk & peaceful road (cut open across pit hole x=438..476) */
      ctx.fillStyle = palette.outline;
      ctx.fillRect(16, sidewalkY, pitLeft - 16, 1.5);
      ctx.fillRect(pitRight, sidewalkY, W - 16 - pitRight, 1.5);
      ctx.fillRect(16, roadY + 1, pitLeft - 16, 1.2);
      ctx.fillStyle = palette.inkMuted;
      ctx.globalAlpha = 0.28;
      for (var rx = 24; rx < pitLeft - 8; rx += 18) {
        ctx.fillRect(rx, roadY - 7, 9, 1);
      }
      ctx.globalAlpha = 1;

      drawPitBack();

      /* Peaceful townspeople on sidewalk */
      for (var ci = 0; ci < civilians.length; ci += 1) {
        var cv = civilians[ci];
        var res = drawArticulatedPerson(ctx, {
          x: cv.x,
          y: sidewalkY,
          dir: cv.dir,
          pose: cv.pose,
          phase: cv.phase,
          moving: cv.moving !== false,
          bag: cv.bag,
          hat: cv.hat,
          scale: 0.94,
        }, palette);
        if (cv.pose === 'dogwalk') {
          drawDog(cv.x, cv.dir, res.handX, res.handY, cv.phase);
        }
      }

      /* Stair climbers on skyscraper & scaffold stairs */
      for (var cl = 0; cl < climbers.length; cl += 1) {
        var cm = climbers[cl];
        var pt = samplePolyline(cm.path, cm.u);
        var cDir = (pt.dx * cm.dir) >= 0 ? 1 : -1;
        drawArticulatedPerson(ctx, {
          x: pt.x, y: pt.y, dir: cDir, pose: 'climb', phase: pt.dist * 0.45, hardHat: cm.hardHat, vest: cm.vest, scale: 0.92,
        }, palette);
      }

      /* Hammering builder hitting copper rivet (581, 86) & welder touching gusset (581, 111) */
      drawArticulatedPerson(ctx, {
        x: 568, y: 96, dir: 1, pose: 'hammer', phase: time * 4.8, hardHat: true, vest: true, scale: 0.94,
      }, palette);
      drawArticulatedPerson(ctx, {
        x: 571, y: 122, dir: 1, pose: 'weld', phase: time * 4.2, targetX: 581, targetY: 111, hardHat: true, scale: 0.94,
      }, palette);
      /* Flickering weld arc dot right on gusset */
      if (Math.sin(time * 38) > -0.25) {
        strokeDisc(ctx, 581, 111, 1.8, palette.warn);
      }

      /* Two builders carrying a shared copper steel beam along v0.13.0 ground */
      var p1 = drawArticulatedPerson(ctx, {
        x: beamTeam.x - 16, y: sidewalkY, dir: beamTeam.dir, pose: 'carryBeam', phase: beamTeam.phase, hardHat: true, vest: true, scale: 0.94,
      }, palette);
      var p2 = drawArticulatedPerson(ctx, {
        x: beamTeam.x + 16, y: sidewalkY, dir: beamTeam.dir, pose: 'carryBeam', phase: beamTeam.phase + Math.PI * 0.5, hardHat: true, scale: 0.94,
      }, palette);
      ctx.fillStyle = palette.accent;
      ctx.fillRect(beamTeam.x - 24, Math.min(p1.handY, p2.handY) - 2, 48, 3.2);

      /* Bulldozer and shoveler at v0.14.0 earthworks */
      drawBulldozer();
      drawArticulatedPerson(ctx, {
        x: 804, y: sidewalkY, dir: -1, pose: 'shovel', phase: time * 3.1, hardHat: true, vest: true, scale: 0.94,
      }, palette);

      /* Stationary surveyor behind tripod + naturally walking/pausing architect at Future lot */
      drawTripod(824);
      drawArticulatedPerson(ctx, {
        x: 814, y: sidewalkY, dir: 1, pose: 'survey', moving: false, phase: time * 1.2, hat: 'cap', scale: 0.94,
      }, palette);
      drawArticulatedPerson(ctx, {
        x: architect.x, y: sidewalkY, dir: architect.dir, pose: 'survey', moving: architect.moving, phase: architect.phase, blueprint: true, hardHat: true, scale: 0.94,
      }, palette);

      /* Clip falling entities strictly above pitBottom so nothing pokes below the hole floor */
      ctx.save();
      if (typeof ctx.rect === 'function' && typeof ctx.clip === 'function') {
        ctx.beginPath();
        ctx.rect(0, 0, W, pitBottom);
        ctx.clip();
      }
      if (pitWalker.state !== 'pitWait') {
        var pwPose = pitWalker.state === 'pitFall' ? 'flail' : (pitWalker.state === 'pitClimb' ? 'climb' : 'walk');
        drawArticulatedPerson(ctx, {
          x: pitWalker.x,
          y: pitWalker.y,
          dir: pitWalker.state === 'pitClimb' ? -1 : pitWalker.dir,
          pose: pwPose,
          phase: pitWalker.phase,
          moving: true,
          hat: 'cap',
          scale: 0.94,
        }, palette);
      }
      drawCyclist();
      for (var ca = 0; ca < cars.length; ca += 1) {
        drawCar(cars[ca]);
      }
      ctx.restore();

      /* Solid ground earth mask below pit floor */
      ctx.fillStyle = palette.bg;
      ctx.fillRect(0, pitBottom, W, H - pitBottom);
      drawPitRimAndSign();

      /* Hammer/welding sparks & dust puffs */
      for (var si = 0; si < sparks.length; si += 1) {
        var sp = sparks[si];
        ctx.fillStyle = sp.hot ? palette.accent : palette.warn;
        ctx.globalAlpha = Math.max(0, sp.life / sp.max);
        ctx.fillRect(sp.x, sp.y, 2.4, 2.4);
      }
      for (var di = 0; di < dust.length; di += 1) {
        var dp = dust[di];
        ctx.fillStyle = palette.inkMuted;
        ctx.globalAlpha = Math.max(0, dp.life / dp.max) * 0.85;
        ctx.fillRect(dp.x, dp.y, 2.4, 2.4);
      }
      ctx.globalAlpha = 1;

      /* Active milestone bracket & lot labels */
      ctx.font = '500 11px ' + palette.mono;
      for (var li = 0; li < lots.length; li += 1) {
        var lot = lots[li];
        var isSel = lot.id === activeId;
        var center = lot.x + lot.w * 0.5;
        if (isSel) {
          ctx.fillStyle = palette.accent;
          ctx.fillRect(lot.x, sidewalkY - 1, lot.w, 2.6);
          ctx.globalAlpha = 0.2;
          ctx.strokeStyle = palette.accent;
          ctx.lineWidth = 1;
          ctx.strokeRect(lot.x - 4, sidewalkY - lot.h - 6, lot.w + 8, lot.h + 5);
          ctx.globalAlpha = 1;
        }
        ctx.fillStyle = isSel ? palette.accent : palette.inkMuted;
        var txtW = lot.label.length * 6.5;
        ctx.fillText(lot.label, center - txtW * 0.5, 292);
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
        time = reducedMotion ? 2.4 : 0;
        sparks = [];
        smoke = [];
        dust = [];
        playSfx('toggle');
        render();
      }
    });

    resize();
    rebake();
    var rawHash = window.location && window.location.hash ? window.location.hash.slice(1) : '';
    if (rawHash) {
      selectMilestone(rawHash, false, false);
    }
    if (reducedMotion) {
      time = 2.4;
      step(0.4);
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