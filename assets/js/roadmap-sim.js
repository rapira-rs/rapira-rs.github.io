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
    'v0-10-0': 'peaceful town · cottage, bakery & strolling locals',
    'v0-11-0': 'shipped district · bookshop, streetlamps & traffic',
    'v0-12-0': 'shipped avenue · cafe arcade, tower & commuters',
    'v0-13-0': 'active skyscraper · stairs, welders & tower crane',
    'v0-14-0': 'earthworks & scaffold · bulldozer grading next site',
    future: 'horizon skyline · architects & megastructure blueprints',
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

  /* Staggered halftone circle fill for street trees and canopies. */
  function fillHalftoneDisc(g, cx, cy, rad, pitch, seed, color) {
    g.fillStyle = color;
    var x0 = cx - rad;
    var y0 = cy - rad;
    fillHalftoneRect(g, x0, y0, rad * 2, rad * 2, pitch, seed, function (px, py) {
      var d = Math.hypot(px - cx, py - cy);
      if (d > rad) return 0;
      var shade = 0.72 - 0.34 * ((px - cx) / rad) - 0.16 * ((py - cy) / rad);
      if (d > rad - 2.2) return 0.85;
      return Math.max(0.18, shade);
    });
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

  /* Sample position and slope along a multi-segment stair path. */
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

  /* Render a 2-segment articulated person with IK knees, elbows, and tools. */
  function drawArticulatedPerson(ctx, opts, palette) {
    var x = opts.x;
    var footY = opts.y;
    var dir = opts.dir >= 0 ? 1 : -1;
    var scale = opts.scale || 1;
    var pose = opts.pose || 'walk';
    var ph = opts.phase || 0;

    var thigh = 5.4 * scale;
    var shin = 5.4 * scale;
    var uArm = 4.3 * scale;
    var fArm = 4.1 * scale;
    var torsoLen = 7.4 * scale;
    var hipOffY = 9.7 * scale;

    var bob = 0;
    var lean = 0.08 * dir;
    var fFoot = [x + 1.2 * dir * scale, footY];
    var bFoot = [x - 1.2 * dir * scale, footY];
    var fHand = null;
    var bHand = null;

    if (pose === 'walk' || pose === 'carryLow' || pose === 'dogwalk' || pose === 'browse') {
      var amp = opts.moving === false ? 0 : 4.2 * scale;
      var s = Math.sin(ph);
      var c = Math.cos(ph);
      bob = amp > 0 ? -Math.abs(c) * 1.15 * scale : 0;
      lean = (amp > 0 ? 0.14 : 0.04) * dir;
      fFoot = [x + s * amp * dir, footY - Math.max(0, c) * 2.2 * scale * (amp > 0 ? 1 : 0)];
      bFoot = [x - s * amp * dir, footY - Math.max(0, -c) * 2.2 * scale * (amp > 0 ? 1 : 0)];
      if (pose === 'browse' && opts.moving === false) {
        fHand = [x + 4.8 * dir * scale, footY - 14.2 * scale];
        bHand = [x - 1.4 * dir * scale, footY - 11.4 * scale];
      } else if (pose === 'dogwalk') {
        fHand = [x + 3.6 * dir * scale, footY - 11.6 * scale];
        bHand = [x - s * 3.4 * dir * scale, footY - 11.4 * scale];
      } else if (pose === 'carryLow') {
        fHand = [x + 2.5 * dir * scale, footY - 10.6 * scale];
        bHand = [x - s * 3.2 * dir * scale, footY - 11.2 * scale];
      } else {
        fHand = [x - s * 4.0 * dir * scale, footY - 11.0 * scale + Math.abs(s) * 0.8 * scale];
        bHand = [x + s * 4.0 * dir * scale, footY - 11.0 * scale + Math.abs(s) * 0.8 * scale];
      }
    } else if (pose === 'climb') {
      var cs = Math.sin(ph);
      var cc = Math.cos(ph);
      var liftA = Math.max(0, cc) * 3.4 * scale;
      var liftB = Math.max(0, -cc) * 3.4 * scale;
      bob = -Math.abs(cs) * 0.9 * scale;
      lean = 0.28 * dir;
      fFoot = [x + (cs * 3.0 + 1.0) * dir * scale, footY - liftA];
      bFoot = [x + (-cs * 3.0 - 1.0) * dir * scale, footY - liftB];
      fHand = [x + 4.4 * dir * scale, footY - (16.5 + cs * 3.0) * scale];
      bHand = [x + 3.6 * dir * scale, footY - (16.5 - cs * 3.0) * scale];
    } else if (pose === 'hammer') {
      var swing = Math.sin(ph);
      var strike = Math.max(0, swing);
      bob = strike * 1.4 * scale;
      lean = (0.14 + strike * 0.24) * dir;
      fFoot = [x + 3.4 * dir * scale, footY];
      bFoot = [x - 3.6 * dir * scale, footY];
      fHand = [
        x + (swing < 0 ? 1.2 : 5.8) * dir * scale,
        footY - (swing < 0 ? 22.8 : 11.8 + (1 - strike) * 7) * scale,
      ];
      bHand = [x + 3.8 * dir * scale, footY - 12.6 * scale];
    } else if (pose === 'weld') {
      bob = 1.4 * scale;
      lean = 0.34 * dir;
      fFoot = [x + 3.6 * dir * scale, footY];
      bFoot = [x - 3.4 * dir * scale, footY];
      fHand = [x + (6.4 + Math.sin(ph) * 1.4) * dir * scale, footY - (12.0 + Math.cos(ph * 1.3) * 0.9) * scale];
      bHand = [x + 3.8 * dir * scale, footY - 11.4 * scale];
    } else if (pose === 'carryBeam') {
      var bs = Math.sin(ph);
      var bc = Math.cos(ph);
      bob = -Math.abs(bc) * 1.0 * scale;
      lean = 0.09 * dir;
      fFoot = [x + bs * 3.8 * dir * scale, footY - Math.max(0, bc) * 1.8 * scale];
      bFoot = [x - bs * 3.8 * dir * scale, footY - Math.max(0, -bc) * 1.8 * scale];
      fHand = [x + 1.4 * dir * scale, footY - 20.5 * scale];
      bHand = [x - 1.2 * dir * scale, footY - 20.5 * scale];
    } else if (pose === 'shovel') {
      var shv = Math.sin(ph);
      var scoop = Math.max(0, -shv);
      bob = scoop * 1.8 * scale;
      lean = (0.24 + scoop * 0.22) * dir;
      fFoot = [x + 3.4 * dir * scale, footY];
      bFoot = [x - 3.2 * dir * scale, footY];
      fHand = [x + (5.2 - shv * 1.8) * dir * scale, footY - (10.5 + shv * 2.2) * scale];
      bHand = [x + (1.6 - shv * 1.4) * dir * scale, footY - (12.2 + shv * 1.6) * scale];
    } else if (pose === 'survey') {
      var point = Math.sin(ph) * 0.5 + 0.5;
      lean = 0.08 * dir;
      fFoot = [x + 2.2 * dir * scale, footY];
      bFoot = [x - 2.0 * dir * scale, footY];
      fHand = [x + (5.0 + point * 1.8) * dir * scale, footY - (15.0 + point * 4.5) * scale];
      bHand = [x + 3.0 * dir * scale, footY - 12.8 * scale];
    } else if (pose === 'cafe') {
      var sip = Math.max(0, Math.sin(ph));
      lean = 0.05 * dir;
      fFoot = [x + 3.2 * dir * scale, footY];
      bFoot = [x + 1.8 * dir * scale, footY];
      fHand = [x + (3.2 - sip * 1.4) * dir * scale, footY - (13.2 + sip * 3.8) * scale];
      bHand = [x + 3.4 * dir * scale, footY - 11.8 * scale];
    }

    var hipX = x;
    var hipY = footY - hipOffY + bob;
    var shX = hipX + Math.sin(lean) * torsoLen;
    var shY = hipY - Math.cos(lean) * torsoLen;
    var headX = shX + Math.sin(lean) * 3.4 * scale;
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

    /* Back limbs (muted ink for depth readability) */
    strokeLimb(ctx, shX, shY, bElb.x, bElb.y, bHand[0], bHand[1], 1.7 * scale, palette.inkMuted);
    strokeLimb(ctx, hipX, hipY, bKnee.x, bKnee.y, bFoot[0], bFoot[1], 2.0 * scale, palette.inkMuted);

    /* Torso jacket / vest */
    ctx.strokeStyle = opts.vest ? palette.accent : palette.inkStrong;
    ctx.lineWidth = 3.2 * scale;
    ctx.beginPath();
    ctx.moveTo(hipX, hipY);
    ctx.lineTo(shX, shY);
    ctx.stroke();

    /* Front leg & shoe */
    strokeLimb(ctx, hipX, hipY, fKnee.x, fKnee.y, fFoot[0], fFoot[1], 2.1 * scale, palette.inkStrong);
    ctx.fillStyle = palette.inkStrong;
    ctx.fillRect(fFoot[0] - 0.8 * scale + dir * 0.6 * scale, fFoot[1] - 1.2 * scale, 2.8 * scale, 1.4 * scale);

    /* Head */
    strokeDisc(ctx, headX, headY, 2.4 * scale, palette.inkStrong);

    /* Hat / hard-hat / scarf */
    if (opts.hardHat) {
      ctx.fillStyle = palette.accent;
      ctx.fillRect(headX - 2.9 * scale, headY - 3.0 * scale, 5.8 * scale, 1.8 * scale);
      ctx.fillRect(headX - 2.1 * scale, headY - 4.0 * scale, 4.2 * scale, 1.4 * scale);
    } else if (opts.hat === 'scarf') {
      ctx.strokeStyle = palette.accent;
      ctx.lineWidth = 1.6 * scale;
      ctx.beginPath();
      ctx.moveTo(shX - 1.8 * dir * scale, shY - 0.4 * scale);
      ctx.lineTo(shX + 1.8 * dir * scale, shY - 0.4 * scale);
      ctx.lineTo(shX - 2.8 * dir * scale, shY + 2.4 * scale);
      ctx.stroke();
    } else if (opts.hat === 'cap') {
      ctx.fillStyle = palette.accent;
      ctx.fillRect(headX - 2.2 * scale, headY - 3.2 * scale, 4.8 * scale, 1.5 * scale);
    }

    /* Front arm */
    strokeLimb(ctx, shX, shY, fElb.x, fElb.y, fHand[0], fHand[1], 1.8 * scale, palette.inkStrong);

    /* Props and hand tools */
    if (opts.bag) {
      ctx.fillStyle = palette.accent;
      ctx.fillRect(fHand[0] - 2.0 * scale, fHand[1], 4.0 * scale, 4.4 * scale);
    } else if (pose === 'hammer') {
      var hx = fHand[0] + (Math.sin(ph) < 0 ? -1.4 : 3.2) * dir * scale;
      var hy = fHand[1] + (Math.sin(ph) < 0 ? -3.0 : 2.6) * scale;
      ctx.strokeStyle = palette.inkStrong;
      ctx.lineWidth = 1.3 * scale;
      ctx.beginPath();
      ctx.moveTo(fHand[0], fHand[1]);
      ctx.lineTo(hx, hy);
      ctx.stroke();
      ctx.fillStyle = palette.accent;
      ctx.fillRect(hx - 2.0 * scale, hy - 1.3 * scale, 4.0 * scale, 2.6 * scale);
    } else if (pose === 'weld') {
      ctx.fillStyle = palette.warn;
      ctx.fillRect(fHand[0] + 0.5 * dir * scale, fHand[1] - 1.0 * scale, 2.4 * scale, 2.0 * scale);
    } else if (pose === 'shovel') {
      var tipX = fHand[0] + 5.8 * dir * scale;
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
      ctx.fillRect(bHand[0] - 2.5 * scale, bHand[1] - 1.2 * scale, 5.4 * scale, 2.6 * scale);
    } else if (pose === 'cafe') {
      ctx.fillStyle = palette.accent;
      ctx.fillRect(fHand[0] - 1.2 * scale, fHand[1] - 1.8 * scale, 2.4 * scale, 2.8 * scale);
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
      { id: 'v0-10-0', label: 'v0.10.0', status: 'shipped', x: 32, w: 112, h: 98 },
      { id: 'v0-11-0', label: 'v0.11.0', status: 'shipped', x: 172, w: 112, h: 132 },
      { id: 'v0-12-0', label: 'v0.12.0', status: 'shipped', x: 310, w: 124, h: 188 },
      { id: 'v0-13-0', label: 'v0.13.0', status: 'in_progress', x: 472, w: 142, h: 196 },
      { id: 'v0-14-0', label: 'v0.14.0', status: 'planned', x: 676, w: 128, h: 134 },
      { id: 'future', label: 'FUTURE', status: 'future', x: 830, w: 104, h: 190 },
    ];

    /* Explicit zig-zag diagonal steel stairs on v0.13.0 and scaffold stairs on v0.14.0. */
    var towerStairs = [
      [486, 148],
      [538, 122],
      [486, 96],
      [538, 70],
    ];
    var scaffoldStairs = [
      [724, 240],
      [764, 196],
      [724, 152],
    ];

    /* Peaceful town vehicles cruising between left edge and barrier. */
    var cars = [
      { x: 64, dir: 1, speed: 34, kind: 'coupe', phase: 0 },
      { x: 256, dir: -1, speed: 29, kind: 'sedan', phase: 1.2 },
      { x: 360, dir: 1, speed: 22, kind: 'van', phase: 2.4 },
    ];

    var birds = [
      { x: 90, y: 54, speed: 12, phase: 0.3 },
      { x: 210, y: 38, speed: 9.5, phase: 1.9 },
      { x: 342, y: 62, speed: 14, phase: 4.1 },
    ];

    /* Articulated civilians and builders across both districts. */
    var civilians = [
      { x: 68, minX: 36, maxX: 118, dir: 1, speed: 16, pose: 'walk', phase: 0.2, bag: true, hat: 'scarf' },
      { x: 148, minX: 124, maxX: 250, dir: 1, speed: 19, pose: 'dogwalk', phase: 1.4, hat: 'cap' },
      { x: 204, minX: 184, maxX: 236, dir: 1, speed: 13, pose: 'browse', phase: 2.5, pause: 0, pauseTimer: 0, hat: 'scarf' },
      { x: 274, minX: 244, maxX: 332, dir: -1, speed: 15, pose: 'walk', phase: 3.3 },
      { x: 342, minX: 342, maxX: 342, dir: 1, speed: 0, pose: 'cafe', phase: 0.8 },
      { x: 396, minX: 360, maxX: 438, dir: -1, speed: 18, pose: 'carryLow', phase: 4.6, bag: true },
    ];

    var cyclist = { x: 188, dir: 1, speed: 46, phase: 0 };

    var climbers = [
      { path: towerStairs, u: 0.14, dir: 1, speed: 0.14, hardHat: true, vest: true },
      { path: towerStairs, u: 0.72, dir: -1, speed: 0.12, hardHat: true, vest: false },
      { path: scaffoldStairs, u: 0.35, dir: 1, speed: 0.17, hardHat: true, vest: true },
    ];

    var beamTeam = { x: 522, minX: 484, maxX: 590, dir: 1, speed: 18, phase: 0 };

    var dozer = { x: 678, minX: 662, maxX: 726, dir: 1, speed: 17, dirtPush: 0, smokeT: 0 };

    function rebake() {
      palette = readPalette();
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

      /* v0.10.0 cottage with chimney and bakery shopfront base */
      g.fillStyle = ink;
      fillHalftoneRect(g, 38, 190, 100, sidewalkY - 190, pitch, 10, function (px, py) {
        var edge = px < 41 || px > 135 || py < 193;
        return edge ? 0.9 : 0.4 - 0.12 * ((sidewalkY - py) / 56);
      });
      fillHalftoneRect(g, 28, 160, 120, 30, pitch, 11, function (px, py) {
        var t = (py - 160) / 30;
        var half = 20 + t * 40;
        if (Math.abs(px - 88) > half) return 0;
        var ridge = py < 164 || Math.abs(Math.abs(px - 88) - half) < 3.5;
        return ridge ? 0.92 : 0.62 - 0.18 * t;
      });
      fillHalftoneRect(g, 114, 148, 12, 22, pitch, 12, function () { return 0.72; });

      /* v0.11.0 4-story townhouse block with cornice */
      fillHalftoneRect(g, 178, 122, 100, sidewalkY - 122, pitch, 20, function (px, py) {
        var edge = px < 181 || px > 275 || py < 125;
        var band = Math.floor((sidewalkY - py) / 24) % 2 === 0;
        return edge ? 0.92 : (band ? 0.46 : 0.32);
      });
      fillHalftoneRect(g, 173, 115, 110, 7, pitch, 21, function () { return 0.88; });

      /* v0.12.0 6-story finished tower with copper spire */
      fillHalftoneRect(g, 316, 104, 112, sidewalkY - 104, pitch, 30, function (px) {
        var edge = px < 319 || px > 425;
        return edge ? 0.94 : 0.5 - 0.18 * ((px - 316) / 112);
      });
      fillHalftoneRect(g, 338, 86, 68, 18, pitch, 31, function (px, py) {
        return (py < 89 || px < 341 || px > 403) ? 0.9 : 0.58;
      });
      g.fillStyle = palette.accent;
      fillHalftoneRect(g, 370, 58, 4, 28, 2.0, 32, function () { return 0.95; });

      /* Peaceful street trees */
      fillHalftoneDisc(g, 158, 206, 13, 2.4, 33, palette.good);
      fillHalftoneDisc(g, 443, 212, 10, 2.4, 34, palette.good);

      /* v0.13.0 active skyscraper lower clad floors */
      g.fillStyle = ink;
      fillHalftoneRect(g, 476, 148, 132, sidewalkY - 148, pitch, 40, function (px, py) {
        var edge = px < 479 || px > 605 || py < 151;
        return edge ? 0.92 : 0.46 - 0.12 * ((sidewalkY - py) / 98);
      });
      /* Tower crane lattice mast (jib at y=42, apex y=22) */
      fillHalftoneRect(g, 632, 42, 12, sidewalkY - 42, 2.4, 41, function (px, py, col, r) {
        var edge = px < 634.5 || px > 641.5;
        var cross = ((r + col) % 3) === 0;
        return edge ? 0.95 : (cross ? 0.65 : 0.08);
      });

      /* v0.14.0 concrete foundation pad */
      g.fillStyle = muted;
      fillHalftoneRect(g, 678, 238, 124, sidewalkY - 238, pitch, 50, function (px, py) {
        return py < 241 ? 0.88 : 0.45;
      });

      /* future twin dotted megastructure blueprint horizon */
      fillHalftoneRect(g, 834, 92, 42, sidewalkY - 92, 3.6, 60, function (px, py) {
        var edge = px < 837 || px > 873 || py < 95;
        return edge ? 0.56 : 0.2;
      });
      fillHalftoneRect(g, 888, 60, 42, sidewalkY - 60, 3.6, 61, function (px, py) {
        var edge = px < 891 || px > 927 || py < 63;
        return edge ? 0.56 : 0.18;
      });
      fillHalftoneRect(g, 876, 140, 12, 11, 3.2, 62, function () { return 0.42; });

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

      /* Peaceful birds */
      for (var bi = 0; bi < birds.length; bi += 1) {
        var bd = birds[bi];
        bd.x += bd.speed * dt;
        if (bd.x > 460) bd.x = 12;
      }

      /* Peaceful cars cruising in front of shipped milestones */
      for (var ci = 0; ci < cars.length; ci += 1) {
        var car = cars[ci];
        car.x += car.dir * car.speed * dt;
        car.phase += car.speed * dt * 0.25;
        if (car.dir > 0 && car.x > 442) car.x = -36;
        if (car.dir < 0 && car.x < -36) car.x = 442;
      }

      /* Cyclist on avenue */
      cyclist.x += cyclist.dir * cyclist.speed * dt;
      cyclist.phase += cyclist.speed * dt * 0.24;
      if (cyclist.x > 444) cyclist.x = -20;

      /* Civilians walking, browsing bookshop window, walking dog */
      for (var wi = 0; wi < civilians.length; wi += 1) {
        var cv = civilians[wi];
        if (cv.speed <= 0) {
          cv.phase += dt * 1.4;
          continue;
        }
        if (cv.pose === 'browse' && cv.pauseTimer > 0) {
          cv.pauseTimer -= dt;
          cv.moving = false;
          cv.phase += dt * 2;
          continue;
        }
        cv.moving = true;
        cv.x += cv.dir * cv.speed * dt;
        cv.phase += cv.speed * dt * 0.36;
        if (cv.pose === 'browse' && Math.abs(cv.x - 210) < 1.2 && Math.random() < dt * 2.5) {
          cv.pauseTimer = 1.6;
        }
        if (cv.x >= cv.maxX) { cv.x = cv.maxX; cv.dir = -1; }
        if (cv.x <= cv.minX) { cv.x = cv.minX; cv.dir = 1; }
      }

      /* Stair climbers on skyscraper & scaffold stairs */
      for (var cl = 0; cl < climbers.length; cl += 1) {
        var cm = climbers[cl];
        cm.u += cm.dir * cm.speed * dt;
        if (cm.u >= 1) { cm.u = 1; cm.dir = -1; }
        if (cm.u <= 0) { cm.u = 0; cm.dir = 1; }
      }

      /* Two builders carrying a shared steel beam */
      beamTeam.x += beamTeam.dir * beamTeam.speed * dt;
      beamTeam.phase += beamTeam.speed * dt * 0.38;
      if (beamTeam.x >= beamTeam.maxX) { beamTeam.x = beamTeam.maxX; beamTeam.dir = -1; }
      if (beamTeam.x <= beamTeam.minX) { beamTeam.x = beamTeam.minX; beamTeam.dir = 1; }

      /* Bulldozer grading v0.14.0 dirt mound */
      dozer.x += dozer.dir * dozer.speed * dt;
      if (dozer.x >= dozer.maxX) {
        dozer.x = dozer.maxX;
        dozer.dir = -1;
      } else if (dozer.x <= dozer.minX) {
        dozer.x = dozer.minX;
        dozer.dir = 1;
      }
      var pushing = dozer.dir > 0 && dozer.x > 704;
      dozer.dirtPush += ((pushing ? 1 : 0) - dozer.dirtPush) * Math.min(1, dt * 4);
      if (pushing && Math.random() < dt * 16) {
        dust.push({
          x: dozer.x + 51,
          y: sidewalkY - 3 - Math.random() * 5,
          vx: 10 + Math.random() * 18,
          vy: -16 - Math.random() * 20,
          life: 0.45 + Math.random() * 0.25,
          max: 0.7,
        });
      }
      dozer.smokeT += dt;
      if (dozer.smokeT > (dozer.dir > 0 ? 0.28 : 0.65)) {
        dozer.smokeT = 0;
        smoke.push({
          x: dozer.x + 31,
          y: sidewalkY - 29,
          vx: -6 - Math.random() * 6,
          vy: -15 - Math.random() * 8,
          life: 1.0,
          max: 1.0,
          size: 3.5,
        });
      }

      /* Hammer strike & welding sparks on v0.13.0 steel frame */
      var hSin = Math.sin(time * 5.2);
      if (hSin > 0.92 && Math.random() < dt * 24) {
        sparks.push({
          x: 579,
          y: 94,
          vx: (Math.random() - 0.5) * 44,
          vy: -18 - Math.random() * 22,
          life: 0.34,
          max: 0.34,
          hot: true,
        });
      }
      if (Math.random() < dt * 18) {
        sparks.push({
          x: 569 + Math.sin(time * 3) * 1.5,
          y: 112,
          vx: (Math.random() - 0.2) * 52,
          vy: -14 - Math.random() * 26,
          life: 0.45 + Math.random() * 0.3,
          max: 0.75,
          hot: Math.random() < 0.68,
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

      /* Shoveler gravel toss next to v0.14.0 dirt mound */
      if (Math.sin(time * 3.1) > 0.7 && Math.random() < dt * 10) {
        dust.push({
          x: 786,
          y: sidewalkY - 9,
          vx: -18 - Math.random() * 14,
          vy: -24 - Math.random() * 12,
          life: 0.48,
          max: 0.48,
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
      if (Math.random() < dt * 3.2) {
        smoke.push({
          x: 120 + (Math.random() - 0.5) * 3,
          y: 146,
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

    function drawAwning(x, y, w, h, stripes) {
      var sw = w / stripes;
      for (var i = 0; i < stripes; i += 1) {
        ctx.fillStyle = (i % 2 === 0) ? palette.accent : palette.inkStrong;
        ctx.globalAlpha = 0.88;
        ctx.fillRect(x + i * sw, y, sw + 0.3, h);
      }
      ctx.globalAlpha = 1;
    }

    function drawWindows(x, y, cols, rows, gapX, gapY, w, h, selected) {
      for (var r = 0; r < rows; r += 1) {
        for (var c = 0; c < cols; c += 1) {
          var lit = selected || ((r * 5 + c * 3) % 4 !== 0);
          ctx.fillStyle = selected ? palette.accent : (lit ? palette.warn : palette.bg);
          ctx.globalAlpha = selected ? (0.72 + 0.16 * Math.sin(time * 2.4 + c + r)) : (lit ? 0.52 : 0.72);
          ctx.fillRect(x + c * gapX, y + r * gapY, w, h);
        }
      }
      ctx.globalAlpha = 1;
    }

    function drawTownDetails() {
      /* Upper residential windows */
      drawWindows(48, 196, 3, 1, 28, 16, 12, 9, activeId === 'v0-10-0');
      drawWindows(190, 134, 4, 3, 21, 22, 10, 12, activeId === 'v0-11-0');
      drawWindows(330, 114, 4, 4, 22, 22, 10, 12, activeId === 'v0-12-0');
      drawWindows(490, 158, 4, 2, 27, 24, 12, 12, activeId === 'v0-13-0');

      /* Tree trunks */
      ctx.fillStyle = palette.inkStrong;
      ctx.fillRect(156, 216, 4, sidewalkY - 216);
      ctx.fillRect(442, 220, 3, sidewalkY - 220);

      /* v0.10.0 Bakery shopfront */
      ctx.fillStyle = palette.warn;
      ctx.globalAlpha = 0.45;
      ctx.fillRect(46, 222, 52, 20);
      ctx.globalAlpha = 1;
      ctx.fillStyle = palette.inkStrong;
      ctx.fillRect(52, 236, 40, 2);
      ctx.fillRect(108, 222, 18, 24);
      ctx.fillStyle = palette.accent;
      ctx.fillRect(111, 233, 2.5, 2.5);
      drawAwning(42, 214, 62, 8, 8);

      /* v0.11.0 Corner bookstore & hanging sign */
      ctx.fillStyle = palette.warn;
      ctx.globalAlpha = 0.48;
      ctx.fillRect(186, 218, 52, 22);
      ctx.globalAlpha = 1;
      ctx.fillStyle = palette.inkStrong;
      ctx.fillRect(190, 226, 44, 1.5);
      ctx.fillRect(190, 234, 44, 1.5);
      ctx.fillRect(246, 218, 20, 28);
      drawAwning(182, 210, 62, 8, 8);
      ctx.fillStyle = palette.accent;
      ctx.fillRect(278, 196, 13, 9);
      ctx.strokeStyle = palette.inkStrong;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(278, 196);
      ctx.lineTo(291, 196);
      ctx.stroke();

      /* Vintage streetlamp with warm glow */
      ctx.strokeStyle = palette.inkStrong;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(298, sidewalkY);
      ctx.lineTo(298, 202);
      ctx.lineTo(304, 199);
      ctx.stroke();
      ctx.fillStyle = palette.warn;
      ctx.globalAlpha = 0.25 + 0.1 * Math.sin(time * 2.1);
      strokeDisc(ctx, 304, 202, 6, palette.warn);
      ctx.globalAlpha = 1;
      strokeDisc(ctx, 304, 202, 2.2, palette.accent);

      /* v0.12.0 Shop arcade & outdoor cafe umbrella table */
      ctx.fillStyle = palette.warn;
      ctx.globalAlpha = 0.35;
      ctx.fillRect(326, 218, 38, 26);
      ctx.fillRect(374, 218, 42, 26);
      ctx.globalAlpha = 1;
      drawAwning(322, 209, 98, 8, 10);
      /* Pulsing copper beacon on tower spire */
      ctx.fillStyle = palette.accent;
      ctx.globalAlpha = 0.45 + 0.5 * Math.abs(Math.sin(time * 2.2));
      strokeDisc(ctx, 372, 56, 3.2, palette.accent);
      ctx.globalAlpha = 1;
      /* Outdoor cafe umbrella table */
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

      /* Site entrance arch on v0.13.0 ground floor */
      ctx.fillStyle = palette.bg;
      ctx.fillRect(526, 218, 36, sidewalkY - 218);
      ctx.strokeStyle = palette.accent;
      ctx.lineWidth = 1.5;
      ctx.strokeRect(526, 218, 36, sidewalkY - 218);

      /* Striped construction barrier separating peaceful avenue from active site */
      for (var s = 0; s < 4; s += 1) {
        ctx.fillStyle = s % 2 === 0 ? palette.accent : palette.inkStrong;
        ctx.fillRect(450 + s * 4, sidewalkY - 11, 4, 5);
      }
      ctx.fillStyle = palette.inkMuted;
      ctx.fillRect(452, sidewalkY - 6, 2, 6);
      ctx.fillRect(462, sidewalkY - 6, 2, 6);
      /* Traffic cone */
      ctx.fillStyle = palette.accent;
      ctx.fillRect(446, sidewalkY - 5, 4, 5);
      ctx.fillRect(466, sidewalkY - 5, 4, 5);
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

        /* Handrail with vertical stanchion posts */
        ctx.strokeStyle = palette.accent;
        ctx.lineWidth = 1.0;
        ctx.beginPath();
        ctx.moveTo(ax, ay);
        ctx.lineTo(ax, ay - 9);
        ctx.lineTo(bx, by - 9);
        ctx.lineTo(bx, by);
        ctx.stroke();

        /* Stair tread ticks */
        var steps = 6;
        ctx.fillStyle = palette.inkStrong;
        for (var t = 1; t < steps; t += 1) {
          var u = t / steps;
          var tx = ax + (bx - ax) * u;
          var ty = ay + (by - ay) * u;
          ctx.fillRect(tx - 2.5, ty - 1, 5, 1.5);
        }
      }
    }

    function drawSteelFrameAndCrane(selected) {
      var sx = 476;
      var sw = 132;
      var bot = 148;
      var top = 70;
      var floors = 3;
      var fh = (bot - top) / floors;

      ctx.strokeStyle = palette.inkStrong;
      ctx.lineWidth = 1.8;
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

      /* Exterior vertical ladder on right column */
      ctx.strokeStyle = palette.inkMuted;
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(601, 148);
      ctx.lineTo(601, sidewalkY);
      ctx.moveTo(607, 148);
      ctx.lineTo(607, sidewalkY);
      for (var ry = 156; ry < sidewalkY; ry += 8) {
        ctx.moveTo(601, ry);
        ctx.lineTo(607, ry);
      }
      ctx.stroke();

      /* Diagonal steel staircase connecting floors 4 -> 5 -> 6 -> roof */
      drawStairway(towerStairs);

      /* Tower crane jib (apex y=22, clear headroom) */
      var mastX = 638;
      var jibY = 42;
      var jibL = 476;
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

      /* Crane operator cab & tiny seated operator */
      ctx.fillStyle = palette.bg;
      ctx.fillRect(622, 46, 18, 12);
      ctx.strokeStyle = palette.inkStrong;
      ctx.lineWidth = 1.2;
      ctx.strokeRect(622, 46, 18, 12);
      strokeDisc(ctx, 630, 51, 2.1, palette.inkStrong);
      ctx.fillStyle = palette.accent;
      ctx.fillRect(627, 48, 6, 1.8);

      /* Counterweight */
      ctx.fillStyle = palette.inkStrong;
      ctx.fillRect(jibR - 18, jibY + 1, 16, 10);

      /* Moving trolley & hoisted steel I-beam */
      var trolleyX = 556 + Math.sin(time * 0.62) * 34;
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

      ctx.fillStyle = palette.accent;
      ctx.fillRect(trolleyX - 18, beamY, 36, 4);
      ctx.fillRect(trolleyX - 20, beamY - 1, 3.5, 6);
      ctx.fillRect(trolleyX + 16.5, beamY - 1, 3.5, 6);
    }

    function drawScaffoldAndDirtMound(selected) {
      /* Blueprint outline above v0.14.0 slab */
      ctx.save();
      ctx.strokeStyle = selected ? palette.accent : palette.inkMuted;
      ctx.lineWidth = 1.2;
      ctx.setLineDash([4, 4]);
      ctx.strokeRect(682, 114, 116, 124);
      ctx.restore();

      /* Rising steel scaffold grid */
      ctx.strokeStyle = palette.inkStrong;
      ctx.lineWidth = 1.2;
      ctx.globalAlpha = selected ? 0.92 : 0.6;
      for (var c = 0; c <= 3; c += 1) {
        var cx = 718 + c * 26;
        ctx.beginPath();
        ctx.moveTo(cx, 240);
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

      /* Dirt / gravel mound that compresses slightly as bulldozer pushes */
      var moundShift = dozer.dirtPush * 5;
      var peakX = 786 + moundShift * 0.4;
      var peakY = 225 - dozer.dirtPush * 3;
      ctx.fillStyle = palette.inkMuted;
      ctx.globalAlpha = 0.72;
      ctx.beginPath();
      ctx.moveTo(758 + moundShift * 0.5, sidewalkY);
      ctx.lineTo(peakX - 10, peakY + 8);
      ctx.lineTo(peakX, peakY);
      ctx.lineTo(806, sidewalkY - 12);
      ctx.lineTo(816, sidewalkY);
      ctx.closePath();
      ctx.fill();
      ctx.globalAlpha = 1;
      /* Stippled gravel accent flecks */
      ctx.fillStyle = palette.accent;
      ctx.fillRect(peakX - 6, peakY + 6, 2.5, 2.5);
      ctx.fillRect(peakX + 5, peakY + 9, 2.5, 2.5);
      ctx.fillRect(peakX - 12, peakY + 14, 2, 2);
    }

    function drawBulldozer() {
      var bx = dozer.x;
      var by = sidewalkY;
      var pushing = dozer.dir > 0 && bx > 704;
      var bladeDrop = pushing ? 2 : (dozer.dir < 0 ? -3 : 0);

      ctx.save();
      /* Caterpillar crawler track with animated rotating rollers/cleats */
      ctx.fillStyle = palette.inkStrong;
      ctx.fillRect(bx + 2, by - 9, 36, 9);
      ctx.fillStyle = palette.bg;
      ctx.fillRect(bx + 5, by - 7, 30, 5);
      for (var w = 0; w < 4; w += 1) {
        var wx = bx + 8 + w * 8;
        strokeDisc(ctx, wx, by - 4.5, 2.2, palette.inkMuted);
      }
      var cleatPhase = ((bx * 0.7) % 6 + 6) % 6;
      ctx.fillStyle = palette.accent;
      for (var cl = cleatPhase; cl < 34; cl += 6) {
        ctx.fillRect(bx + 3 + cl, by - 10, 2.2, 1.5);
        ctx.fillRect(bx + 3 + cl, by - 1, 2.2, 1.5);
      }

      /* Armored chassis & engine hood */
      ctx.fillStyle = palette.accent;
      ctx.fillRect(bx + 18, by - 20, 20, 11);
      ctx.fillStyle = palette.inkStrong;
      ctx.fillRect(bx + 22, by - 18, 12, 3);
      ctx.fillRect(bx + 22, by - 14, 12, 1.5);

      /* Exhaust stack */
      ctx.fillStyle = palette.inkStrong;
      ctx.fillRect(bx + 30, by - 27, 2.5, 7);

      /* Open roll-cage cab + seated operator */
      ctx.strokeStyle = palette.inkStrong;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(bx + 5, by - 9);
      ctx.lineTo(bx + 5, by - 27);
      ctx.lineTo(bx + 19, by - 27);
      ctx.lineTo(bx + 19, by - 20);
      ctx.stroke();

      /* Operator body, lever arm, hard hat */
      strokeDisc(ctx, bx + 11.5, by - 21.5, 2.1, palette.inkStrong);
      ctx.fillStyle = palette.accent;
      ctx.fillRect(bx + 9, by - 24.5, 5.2, 1.8);
      ctx.strokeStyle = palette.inkStrong;
      ctx.lineWidth = 2.0;
      ctx.beginPath();
      ctx.moveTo(bx + 11.5, by - 19);
      ctx.lineTo(bx + 11.5, by - 12);
      ctx.stroke();
      var lever = Math.sin(time * 5) * 1.6;
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.moveTo(bx + 11.5, by - 17);
      ctx.lineTo(bx + 17, by - 15 + lever);
      ctx.stroke();

      /* Push arm & curved steel front blade */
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
      var x = car.x;
      var baseY = roadY;
      var bodyW = car.kind === 'van' ? 40 : (car.kind === 'sedan' ? 34 : 28);
      var bodyH = car.kind === 'van' ? 11 : 7;
      var bounce = Math.sin(car.phase * 2) * 0.4;
      var bodyY = baseY - 3 - bodyH + bounce;

      ctx.save();
      ctx.fillStyle = car.kind === 'van' ? palette.accent : palette.inkStrong;
      ctx.fillRect(x, bodyY, bodyW, bodyH);

      /* Roof & cabin windows */
      if (car.kind === 'van') {
        ctx.fillStyle = palette.bg;
        ctx.fillRect(car.dir > 0 ? x + bodyW - 10 : x + 2, bodyY + 2, 8, 4.5);
        ctx.fillStyle = palette.inkStrong;
        ctx.fillRect(car.dir > 0 ? x + 4 : x + 16, bodyY + 3, 18, 2);
      } else {
        var roofX = x + 6;
        var roofW = bodyW - 12;
        ctx.fillStyle = palette.inkStrong;
        ctx.fillRect(roofX, bodyY - 5, roofW, 5);
        ctx.fillStyle = palette.bg;
        ctx.fillRect(roofX + 2, bodyY - 4, roofW - 4, 3.2);
      }

      /* Headlight and taillight */
      ctx.fillStyle = palette.warn;
      ctx.fillRect(car.dir > 0 ? x + bodyW - 2 : x, bodyY + 2, 2.2, 2.2);
      ctx.fillStyle = palette.accent;
      ctx.fillRect(car.dir > 0 ? x : x + bodyW - 2, bodyY + 2, 2.2, 2.2);

      /* Spinning wheels */
      var w1 = x + 7;
      var w2 = x + bodyW - 7;
      var wheels = [w1, w2];
      for (var i = 0; i < wheels.length; i += 1) {
        strokeDisc(ctx, wheels[i], baseY - 2.6, 3.0, palette.inkStrong);
        strokeDisc(ctx, wheels[i], baseY - 2.6, 1.3, palette.bg);
        var sx = Math.cos(car.phase * car.dir) * 2.1;
        var sy = Math.sin(car.phase * car.dir) * 2.1;
        ctx.strokeStyle = palette.inkStrong;
        ctx.lineWidth = 0.8;
        ctx.beginPath();
        ctx.moveTo(wheels[i] - sx, baseY - 2.6 - sy);
        ctx.lineTo(wheels[i] + sx, baseY - 2.6 + sy);
        ctx.stroke();
      }
      ctx.restore();
    }

    function drawCyclist() {
      var x = cyclist.x;
      var by = 257;
      var w1 = x - 8;
      var w2 = x + 8;

      ctx.save();
      /* Wheels */
      ctx.strokeStyle = palette.inkStrong;
      ctx.lineWidth = 1.2;
      for (var i = 0; i < 2; i += 1) {
        var wx = i === 0 ? w1 : w2;
        ctx.beginPath();
        if (typeof ctx.arc === 'function') {
          ctx.arc(wx, by - 4, 4.2, 0, Math.PI * 2);
        } else {
          ctx.strokeRect(wx - 4, by - 8, 8, 8);
        }
        ctx.stroke();
      }
      /* Frame */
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

      /* Articulated rider pedaling with IK knees */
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
      /* Leash */
      ctx.strokeStyle = palette.accent;
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      ctx.moveTo(ownerHandX, ownerHandY);
      ctx.lineTo(dx + ownerDir * 2.5, dy - 6.2);
      ctx.stroke();
      /* Body, head, tail */
      ctx.fillStyle = palette.inkStrong;
      ctx.fillRect(dx - 4.2, dy - 6.4, 8.4, 3.2);
      ctx.fillRect(ownerDir > 0 ? dx + 2.5 : dx - 5.5, dy - 8.4, 3.2, 2.8);
      /* Animated legs */
      ctx.strokeStyle = palette.inkStrong;
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(dx - 3, dy - 3.5);
      ctx.lineTo(dx - 3 + leg, dy);
      ctx.moveTo(dx + 3, dy - 3.5);
      ctx.lineTo(dx + 3 - leg, dy);
      /* Wagging tail */
      ctx.moveTo(dx - ownerDir * 4.2, dy - 6.2);
      ctx.lineTo(dx - ownerDir * 6.5, dy - 8.4 + Math.sin(time * 12) * 1.4);
      ctx.stroke();
      ctx.restore();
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

      /* Tiny gliding sky birds over the peaceful district */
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

      /* Pre-baked halftone skyline plates */
      if (plates.skyline) {
        ctx.drawImage(plates.skyline, 0, 0, W, H);
      }

      /* Shops, awnings, trees, lamps, site arch, and barrier */
      drawTownDetails();
      drawSteelFrameAndCrane(activeId === 'v0-13-0');
      drawScaffoldAndDirtMound(activeId === 'v0-14-0');

      /* Subtle blueprint scanline on future megastructure */
      if (activeId === 'future') {
        var scanY = sidewalkY - 10 - ((time * 32) % 180);
        ctx.fillStyle = palette.accent;
        ctx.globalAlpha = 0.58;
        ctx.fillRect(832, scanY, 98, 1.5);
        ctx.globalAlpha = 1;
      }

      /* Chimney and bulldozer exhaust smoke puffs */
      for (var sm = 0; sm < smoke.length; sm += 1) {
        var pf = smoke[sm];
        ctx.fillStyle = palette.inkMuted;
        ctx.globalAlpha = Math.max(0, pf.life / pf.max) * 0.48;
        var sz = pf.size || 4;
        ctx.fillRect(pf.x, pf.y, sz, sz * 0.75);
      }
      ctx.globalAlpha = 1;

      /* Sidewalk baseline + peaceful foreground road strip */
      ctx.fillStyle = palette.outline;
      ctx.fillRect(16, sidewalkY, W - 32, 1.5);
      ctx.fillRect(16, roadY + 1, 434, 1.2);
      ctx.fillStyle = palette.inkMuted;
      ctx.globalAlpha = 0.28;
      for (var rx = 24; rx < 444; rx += 18) {
        ctx.fillRect(rx, roadY - 7, 9, 1);
      }
      ctx.globalAlpha = 1;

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

      /* Stair climbers on v0.13.0 tower & v0.14.0 scaffold stairs */
      for (var cl = 0; cl < climbers.length; cl += 1) {
        var cm = climbers[cl];
        var pt = samplePolyline(cm.path, cm.u);
        var cDir = (pt.dx * cm.dir) >= 0 ? 1 : -1;
        drawArticulatedPerson(ctx, {
          x: pt.x,
          y: pt.y,
          dir: cDir,
          pose: 'climb',
          phase: pt.dist * 0.45,
          hardHat: cm.hardHat,
          vest: cm.vest,
          scale: 0.92,
        }, palette);
      }

      /* Steelworkers hammering and welding on upper decks */
      drawArticulatedPerson(ctx, {
        x: 572, y: 96, dir: 1, pose: 'hammer', phase: time * 5.2, hardHat: true, vest: true, scale: 0.94,
      }, palette);
      drawArticulatedPerson(ctx, {
        x: 562, y: 122, dir: 1, pose: 'weld', phase: time * 4.4, hardHat: true, scale: 0.94,
      }, palette);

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
        x: 794, y: sidewalkY, dir: -1, pose: 'shovel', phase: time * 3.1, hardHat: true, vest: true, scale: 0.94,
      }, palette);

      /* Architects and surveying tripod at Future lot */
      drawTripod(824);
      drawArticulatedPerson(ctx, {
        x: 814, y: sidewalkY, dir: 1, pose: 'survey', phase: time * 1.4, hat: 'cap', scale: 0.94,
      }, palette);
      drawArticulatedPerson(ctx, {
        x: 874 + Math.sin(time * 0.6) * 20,
        y: sidewalkY,
        dir: Math.cos(time * 0.6) >= 0 ? 1 : -1,
        pose: 'survey',
        phase: time * 1.8,
        blueprint: true,
        hardHat: true,
        scale: 0.94,
      }, palette);

      /* Cyclist & peaceful cars in foreground lane */
      drawCyclist();
      for (var ca = 0; ca < cars.length; ca += 1) {
        drawCar(cars[ca]);
      }

      /* Hammer/welding sparks & bulldozer gravel dust */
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
          ctx.globalAlpha = 0.22;
          ctx.strokeStyle = palette.accent;
          ctx.lineWidth = 1;
          ctx.strokeRect(lot.x - 4, sidewalkY - lot.h - 6, lot.w + 8, lot.h + 5);
          ctx.globalAlpha = 1;
        }
        ctx.fillStyle = isSel ? palette.accent : palette.inkMuted;
        var txtW = lot.label.length * 6.5;
        ctx.fillText(lot.label, center - txtW * 0.5, 290);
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

    /* Click directly on any building lot to switch its milestone panel. */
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