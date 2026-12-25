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

  /* Strict canonical palette: monochrome ink + single burnt-copper accent only. */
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
      bgPage: tok('--bg', '#e8e7e3', '#11100e'),
      ink: tok('--ink', '#26251f', '#d4cec4'),
      inkStrong: tok('--ink-strong', '#141311', '#f5f3ef'),
      inkMuted: tok('--ink-muted', '#5c5850', '#989288'),
      outline: tok('--outline', 'rgba(20,19,17,0.16)', 'rgba(245,243,239,0.16)'),
      accent: tok('--accent', '#a8421a', '#e87344'),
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

  /* Grayscale luminance helper for the offscreen halftone source buffer. */
  function gray(l) {
    var v = Math.max(0, Math.min(255, Math.round(l)));
    return 'rgb(' + v + ',' + v + ',' + v + ')';
  }

  function fillGrayRect(g, x, y, w, h, l) {
    g.fillStyle = gray(l);
    g.fillRect(x, y, w, h);
  }

  function fillShadedDisc(g, cx, cy, r, peakX, peakY, hi, lo) {
    if (typeof g.createRadialGradient === 'function' && typeof g.arc === 'function') {
      var grad = g.createRadialGradient(peakX, peakY, r * 0.08, cx, cy, r);
      grad.addColorStop(0, gray(hi));
      grad.addColorStop(0.65, gray(Math.round((hi + lo) * 0.5)));
      grad.addColorStop(1, gray(lo));
      g.fillStyle = grad;
      g.beginPath();
      g.arc(cx, cy, r, 0, Math.PI * 2);
      g.fill();
    } else {
      fillGrayRect(g, cx - r, cy - r, r * 2, r * 2, Math.round((hi + lo) * 0.5));
    }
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

  /* Render an articulated person in strict monochrome with optional copper hard-hat accent. */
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
      var wv = Math.sin(ph * 2.6);
      lean = 0.08 * wv;
      fFoot = [x + (2.6 + wv * 1.4) * scale, footY - 1.2 * scale];
      bFoot = [x - (2.6 - wv * 1.4) * scale, footY - 2.6 * scale];
      fHand = [x + (4.2 + wv * 1.8) * scale, footY - (22.0 + Math.abs(wv) * 1.5) * scale];
      bHand = [x - (4.2 - wv * 1.8) * scale, footY - (21.5 - Math.abs(wv) * 1.0) * scale];
    } else if (pose === 'hammer') {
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

    /* Back limbs (muted ink for clear limb depth) */
    strokeLimb(ctx, shX, shY, bElb.x, bElb.y, bHand[0], bHand[1], 1.6 * scale, palette.inkMuted);
    strokeLimb(ctx, hipX, hipY, bKnee.x, bKnee.y, bFoot[0], bFoot[1], 1.9 * scale, palette.inkMuted);

    /* Torso */
    ctx.strokeStyle = palette.inkStrong;
    ctx.lineWidth = 3.1 * scale;
    ctx.beginPath();
    ctx.moveTo(hipX, hipY);
    ctx.lineTo(shX, shY);
    ctx.stroke();

    /* Front leg & shoe */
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
      ctx.strokeStyle = palette.inkMuted;
      ctx.lineWidth = 1.5 * scale;
      ctx.beginPath();
      ctx.moveTo(shX - 1.6 * dir * scale, shY - 0.4 * scale);
      ctx.lineTo(shX + 1.6 * dir * scale, shY - 0.4 * scale);
      ctx.lineTo(shX - 2.6 * dir * scale, shY + 2.2 * scale);
      ctx.stroke();
    } else if (opts.hat === 'cap') {
      ctx.fillStyle = palette.inkMuted;
      ctx.fillRect(headX - 2.2 * scale, headY - 3.1 * scale, 4.6 * scale, 1.4 * scale);
    }

    /* Front arm */
    strokeLimb(ctx, shX, shY, fElb.x, fElb.y, fHand[0], fHand[1], 1.7 * scale, palette.inkStrong);

    /* Minimal monochrome/accent props & tools */
    if (opts.bag) {
      ctx.fillStyle = opts.accentBag ? palette.accent : palette.inkMuted;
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
      ctx.fillStyle = palette.accent;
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
      ctx.fillStyle = palette.inkStrong;
      ctx.fillRect(tipX - 2.0 * scale, tipY - 1.5 * scale, 4.0 * scale, 3.0 * scale);
    } else if (pose === 'survey' && opts.blueprint) {
      ctx.fillStyle = palette.inkMuted;
      ctx.fillRect(bHand[0] - 2.2 * scale, bHand[1] - 1.2 * scale, 5.2 * scale, 2.6 * scale);
      ctx.fillStyle = palette.accent;
      ctx.fillRect(bHand[0] - 2.2 * scale, bHand[1] - 1.2 * scale, 1.4 * scale, 2.6 * scale);
    } else if (pose === 'cafe') {
      ctx.fillStyle = palette.inkStrong;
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

    /* Subtle stationary sky motes matching blood-lang.org atmosphere. */
    var skyMotes = [];
    for (var mi = 0; mi < 26; mi += 1) {
      var rx = (hash2(mi, 1, 97) * 0.5 + 0.5) * (W - 36) + 18;
      var ry = (hash2(mi, 2, 131) * 0.5 + 0.5) * 108 + 16;
      skyMotes.push({
        x: Math.round(rx),
        y: Math.round(ry),
        size: (mi % 5 === 0) ? 2 : 1,
        phase: (mi * 1.7) % 6.28,
      });
    }

    /* Six architectural lots mapped left-to-right to the milestone rail. */
    var lots = [
      { id: 'v0-10-0', label: 'v0.10.0', status: 'shipped', x: 24, w: 112, h: 100 },
      { id: 'v0-11-0', label: 'v0.11.0', status: 'shipped', x: 164, w: 110, h: 136 },
      { id: 'v0-12-0', label: 'v0.12.0', status: 'shipped', x: 300, w: 118, h: 192 },
      { id: 'v0-13-0', label: 'v0.13.0', status: 'in_progress', x: 486, w: 132, h: 196 },
      { id: 'v0-14-0', label: 'v0.14.0', status: 'planned', x: 674, w: 130, h: 136 },
      { id: 'future', label: 'FUTURE', status: 'future', x: 830, w: 108, h: 190 },
    ];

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

    var civilians = [
      { x: 60, minX: 30, maxX: 112, dir: 1, speed: 15, pose: 'walk', phase: 0.2, bag: true, accentBag: true, hat: 'scarf' },
      { x: 142, minX: 116, maxX: 244, dir: 1, speed: 18, pose: 'dogwalk', phase: 1.4, hat: 'cap' },
      { x: 194, minX: 174, maxX: 230, dir: 1, speed: 13, pose: 'browse', phase: 2.5, pauseTimer: 0, moving: true, hat: 'scarf' },
      { x: 274, minX: 242, maxX: 326, dir: -1, speed: 15, pose: 'walk', phase: 3.3 },
      { x: 342, minX: 342, maxX: 342, dir: 1, speed: 0, pose: 'cafe', phase: 0.8, moving: false },
    ];

    var pitWalker = { x: 374, y: sidewalkY, dir: 1, speed: 22, state: 'walk', vy: 0, wait: 0, phase: 0 };

    var climbers = [
      { path: towerStairs, u: 0.16, dir: 1, speed: 0.14, hardHat: true },
      { path: towerStairs, u: 0.72, dir: -1, speed: 0.12, hardHat: true },
      { path: scaffoldStairs, u: 0.35, dir: 1, speed: 0.17, hardHat: true },
    ];

    var beamTeam = { x: 544, minX: 506, maxX: 598, dir: 1, speed: 17, phase: 0 };
    var dozer = { x: 678, minX: 662, maxX: 724, dir: 1, speed: 17, dirtPush: 0, smokeT: 0 };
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

    /* Paint grayscale directional-lit architecture, then screen onto a 2x staggered halftone plate. */
    function bakeSkylinePlate() {
      var src = makeOffscreen(W, H);
      if (!src || typeof src.getContext !== 'function') return null;
      var s = src.getContext('2d');
      if (!s || typeof s.getImageData !== 'function') return null;

      /* Clear to transparent/black luminance 0 */
      s.clearRect(0, 0, W, H);

      /* --- 1. v0.10.0 European Cottage & Bakery (x=24..136) --- */
      fillGrayRect(s, 28, 188, 104, sidewalkY - 188, 138);
      /* Sunlit left wall highlight / shaded right face */
      fillGrayRect(s, 28, 188, 4, sidewalkY - 188, 226);
      fillGrayRect(s, 118, 188, 14, sidewalkY - 188, 86);
      /* Timber framing beams */
      fillGrayRect(s, 28, 188, 104, 3, 215);
      fillGrayRect(s, 28, 210, 104, 3, 200);
      fillGrayRect(s, 78, 188, 3, 24, 180);
      /* Corner stone quoins */
      for (var qy = 216; qy < sidewalkY; qy += 8) {
        fillGrayRect(s, 28, qy, 6, 4, 212);
        fillGrayRect(s, 126, qy, 6, 4, 118);
      }
      /* Chimney with sunlit left bevel */
      fillGrayRect(s, 104, 146, 16, 28, 110);
      fillGrayRect(s, 104, 146, 5, 28, 198);
      fillGrayRect(s, 102, 144, 20, 3, 232);
      /* Pitched tiled roof with horizontal shingle shading */
      for (var ry = 0; ry < 15; ry += 1) {
        var rx = 20 + ry * 2;
        var rw = 120 - ry * 4;
        var roofL = 112 + (ry / 14) * 116;
        fillGrayRect(s, rx, 186 - ry * 2, rw, 2, ry % 2 === 0 ? roofL : roofL - 28);
        fillGrayRect(s, rx, 186 - ry * 2, 4, 2, 238);
      }
      /* Attic dormer */
      fillGrayRect(s, 66, 166, 24, 16, 148);
      fillGrayRect(s, 64, 164, 28, 3, 232);
      fillGrayRect(s, 72, 170, 12, 10, 224);
      fillGrayRect(s, 77, 170, 2, 10, 52);
      /* Upper shuttered windows + flower boxes */
      var cWins = [40, 88];
      for (var cwi = 0; cwi < cWins.length; cwi += 1) {
        var wx = cWins[cwi];
        fillGrayRect(s, wx - 4, 194, 4, 14, 78);
        fillGrayRect(s, wx + 20, 194, 4, 14, 78);
        fillGrayRect(s, wx, 194, 20, 14, cwi === 0 ? 225 : 34);
        fillGrayRect(s, wx + 9, 194, 2, 14, 192);
        fillGrayRect(s, wx, 200, 20, 2, 192);
        fillGrayRect(s, wx - 2, 208, 24, 3, 212);
      }
      /* Ground-floor Bakery display + loaves + recessed door */
      fillGrayRect(s, 34, 214, 92, sidewalkY - 214, 104);
      fillGrayRect(s, 38, 222, 54, 18, 228);
      fillGrayRect(s, 42, 232, 46, 2, 60);
      fillGrayRect(s, 44, 228, 8, 4, 72);
      fillGrayRect(s, 56, 228, 6, 4, 88);
      fillGrayRect(s, 66, 228, 10, 4, 64);
      fillGrayRect(s, 100, 218, 20, sidewalkY - 218, 46);
      fillGrayRect(s, 104, 220, 12, 6, 218);
      fillGrayRect(s, 104, 230, 12, 14, 88);
      /* Pleated bakery awning */
      for (var ax = 34; ax < 96; ax += 6) {
        fillGrayRect(s, ax, 212, 6, 8, ((ax - 34) / 6) % 2 === 0 ? 232 : 76);
      }

      /* --- 2. v0.11.0 Brick Townhouse & Bookshop (x=164..274) --- */
      fillGrayRect(s, 168, 122, 102, sidewalkY - 122, 126);
      fillGrayRect(s, 168, 122, 5, sidewalkY - 122, 226);
      fillGrayRect(s, 256, 122, 14, sidewalkY - 122, 82);
      /* Brick courses */
      for (var by = 122; by < 212; by += 6) {
        fillGrayRect(s, 172, by, 86, 1, 56);
        var shift = ((by / 6) % 2) * 6;
        for (var bx = 172 + shift; bx < 258; bx += 12) {
          fillGrayRect(s, bx, by + 2, 2, 3, 74);
        }
      }
      /* Stepped Dutch parapet gable + chimneys + skylight */
      fillGrayRect(s, 164, 118, 110, 5, 228);
      fillGrayRect(s, 178, 112, 82, 6, 148);
      fillGrayRect(s, 176, 110, 86, 3, 232);
      fillGrayRect(s, 198, 104, 42, 6, 142);
      fillGrayRect(s, 196, 102, 46, 3, 236);
      fillGrayRect(s, 176, 98, 8, 14, 145);
      fillGrayRect(s, 254, 98, 8, 14, 105);
      fillGrayRect(s, 208, 108, 22, 3, 185);
      /* 3x3 sash windows with lintels and sills */
      for (var fr = 0; fr < 3; fr += 1) {
        var wy = 132 + fr * 26;
        for (var fc = 0; fc < 3; fc += 1) {
          var fx = 178 + fc * 30;
          var lit = (fr + fc) % 3 !== 1;
          fillGrayRect(s, fx - 2, wy - 3, 24, 3, 232);
          fillGrayRect(s, fx, wy, 20, 18, lit ? 228 : 34);
          if (!lit) {
            fillGrayRect(s, fx + 3, wy + 3, 4, 4, 168);
            fillGrayRect(s, fx + 7, wy + 7, 3, 3, 140);
          }
          fillGrayRect(s, fx + 9, wy, 2, 18, 182);
          fillGrayRect(s, fx, wy + 8, 20, 2, 182);
          fillGrayRect(s, fx - 2, wy + 18, 24, 3, 218);
        }
      }
      /* Bookshop glowing window with dark book spine silhouettes */
      fillGrayRect(s, 170, 212, 98, sidewalkY - 212, 74);
      fillGrayRect(s, 176, 218, 56, 22, 232);
      for (var shelf = 0; shelf < 2; shelf += 1) {
        fillGrayRect(s, 178, 226 + shelf * 8, 52, 2, 54);
        for (var sp = 0; sp < 10; sp += 1) {
          fillGrayRect(s, 180 + sp * 5, 220 + shelf * 8, 3, 6, 48 + ((sp * 19 + shelf * 23) % 70));
        }
      }
      fillGrayRect(s, 242, 218, 20, sidewalkY - 218, 52);
      fillGrayRect(s, 246, 222, 12, 10, 212);
      for (var bax = 172; bax < 236; bax += 6) {
        fillGrayRect(s, bax, 208, 6, 8, ((bax - 172) / 6) % 2 === 0 ? 226 : 82);
      }
      fillGrayRect(s, 270, 194, 16, 2, 215);
      fillGrayRect(s, 272, 196, 14, 10, 196);
      fillGrayRect(s, 232, 236, 8, 10, 165);

      /* --- 3. v0.12.0 Art-Deco Mid-Rise Tower (x=300..418) --- */
      fillGrayRect(s, 304, 108, 110, sidewalkY - 108, 112);
      for (var pil = 304; pil <= 406; pil += 26) {
        fillGrayRect(s, pil, 108, 8, sidewalkY - 108, 194 - (pil - 304) * 0.45);
        fillGrayRect(s, pil, 108, 2, sidewalkY - 108, 235);
      }
      /* Stepped setbacks + penthouse + spire */
      fillGrayRect(s, 314, 94, 90, 14, 178);
      fillGrayRect(s, 314, 92, 90, 2, 238);
      fillGrayRect(s, 328, 80, 62, 14, 164);
      fillGrayRect(s, 326, 78, 66, 2, 238);
      fillGrayRect(s, 344, 66, 30, 12, 186);
      fillGrayRect(s, 344, 64, 30, 2, 240);
      fillGrayRect(s, 357, 46, 4, 20, 224);
      /* Recessed tall office windows */
      for (var row = 0; row < 4; row += 1) {
        var ty = 114 + row * 22;
        for (var col = 0; col < 4; col += 1) {
          var tx = 314 + col * 26;
          var tLit = (row * 3 + col) % 3 === 0;
          fillGrayRect(s, tx, ty, 16, 16, tLit ? 228 : 34);
          if (!tLit) {
            fillGrayRect(s, tx + 2, ty + 2, 4, 4, 164);
            fillGrayRect(s, tx + 6, ty + 6, 3, 3, 134);
          }
          fillGrayRect(s, tx, ty + 16, 16, 5, 62);
        }
      }
      /* Cafe arcade base */
      fillGrayRect(s, 306, 208, 106, sidewalkY - 208, 68);
      fillGrayRect(s, 304, 206, 110, 4, 236);
      fillGrayRect(s, 314, 216, 36, 26, 226);
      fillGrayRect(s, 364, 216, 40, 26, 226);
      fillGrayRect(s, 352, 216, 10, 30, 42);

      /* 3D sphere-shaded halftone trees (moon-style radial falloff) */
      fillGrayRect(s, 148, 216, 4, sidewalkY - 216, 128);
      fillShadedDisc(s, 150, 205, 13, 145, 200, 232, 48);
      fillShadedDisc(s, 143, 210, 7, 140, 207, 198, 42);
      fillGrayRect(s, 426, 222, 4, sidewalkY - 222, 128);
      fillShadedDisc(s, 428, 213, 11, 424, 209, 228, 46);

      /* --- 4. v0.13.0 Skyscraper Lower Curtain Wall (x=486..618) --- */
      fillGrayRect(s, 486, 148, 132, sidewalkY - 148, 96);
      fillGrayRect(s, 486, 148, 4, sidewalkY - 148, 226);
      for (var sr = 0; sr < 3; sr += 1) {
        var sy = 152 + sr * 22;
        fillGrayRect(s, 486, sy - 4, 132, 3, 226);
        for (var sc = 0; sc < 4; sc += 1) {
          var sx = 492 + sc * 32;
          var litRoom = (sr + sc) % 2 === 0;
          fillGrayRect(s, sx, sy, 24, 16, litRoom ? 222 : 34);
          if (!litRoom) fillGrayRect(s, sx + 3, sy + 3, 4, 4, 156);
          fillGrayRect(s, sx + 12, sy, 2, 16, 86);
        }
      }
      /* Ribbed plywood site hoarding */
      fillGrayRect(s, 486, 222, 132, sidewalkY - 222, 118);
      fillGrayRect(s, 486, 220, 132, 2, 232);
      for (var hx = 492; hx < 614; hx += 16) {
        fillGrayRect(s, hx, 222, 2, 24, 62);
      }
      /* Shaded tower crane lattice mast */
      fillGrayRect(s, 632, 42, 3, sidewalkY - 42, 236);
      fillGrayRect(s, 642, 42, 3, sidewalkY - 42, 185);
      for (var my = 48; my < sidewalkY; my += 10) {
        fillGrayRect(s, 634, my, 9, 2, 200);
      }

      /* --- 5. v0.14.0 Concrete Core, Rebar & Shaded Dirt Mound (x=674..804) --- */
      fillGrayRect(s, 676, 236, 128, sidewalkY - 236, 118);
      fillGrayRect(s, 676, 234, 128, 3, 224);
      for (var rb = 682; rb <= 714; rb += 8) {
        fillGrayRect(s, rb, 222, 2, 12, 198);
      }
      fillGrayRect(s, 682, 228, 22, 4, 164);
      fillGrayRect(s, 684, 224, 18, 4, 208);

      /* --- 6. future Atmospheric Low-Density Blueprint Twin Spires (x=830..938) --- */
      for (var syf = 94; syf < sidewalkY; syf += 1) {
        var fade1 = 44 + ((sidewalkY - syf) / 152) * 56;
        fillGrayRect(s, 836, syf, 40, 1, fade1);
      }
      for (var syf2 = 60; syf2 < sidewalkY; syf2 += 1) {
        var fade2 = 42 + ((sidewalkY - syf2) / 186) * 58;
        fillGrayRect(s, 888, syf2, 44, 1, fade2);
      }
      fillGrayRect(s, 844, 80, 24, 14, 72);
      fillGrayRect(s, 898, 46, 24, 14, 72);
      fillGrayRect(s, 908, 30, 3, 16, 145);
      /* Bright architectural edge outlines */
      fillGrayRect(s, 835, 94, 2, sidewalkY - 94, 178);
      fillGrayRect(s, 875, 94, 2, sidewalkY - 94, 130);
      fillGrayRect(s, 887, 60, 2, sidewalkY - 60, 178);
      fillGrayRect(s, 931, 60, 2, sidewalkY - 60, 130);
      fillGrayRect(s, 876, 138, 12, 8, 128);
      for (var gl = 72; gl < sidewalkY; gl += 14) {
        if (gl >= 94) fillGrayRect(s, 836, gl, 40, 1, 136);
        fillGrayRect(s, 888, gl, 44, 1, 136);
      }

      /* Screen grayscale luminance buffer onto a 2x supersampled staggered brick halftone plate. */
      var scale = 2;
      var out = makeOffscreen(W * scale, H * scale);
      if (!out || typeof out.getContext !== 'function') return null;
      var g = out.getContext('2d');
      if (!g) return null;
      g.scale(scale, scale);

      var img = s.getImageData(0, 0, W, H).data;
      var pitch = 2.0;
      var rows = Math.ceil(H / pitch);
      var cols = Math.ceil(W / pitch);
      g.fillStyle = palette.inkStrong;

      function sampleL(px, py) {
        var ix = Math.max(0, Math.min(W - 1, Math.round(px)));
        var iy = Math.max(0, Math.min(H - 1, Math.round(py)));
        var off = (iy * W + ix) * 4;
        if (img[off + 3] < 20) return 0;
        return img[off] / 255;
      }

      for (var r = 0; r < rows; r += 1) {
        var py = r * pitch + pitch * 0.5;
        var rowShift = (r % 2 === 1) ? pitch * 0.5 : 0;
        for (var col = 0; col < cols; col += 1) {
          var px = col * pitch + rowShift + pitch * 0.5;
          var lum = sampleL(px, py);
          if (lum <= 0.03) continue;

          var v;
          if (palette.isLight) {
            var edgeDiff = Math.max(
              Math.abs(lum - sampleL(px - 2, py)),
              Math.abs(lum - sampleL(px + 2, py)),
              Math.abs(lum - sampleL(px, py - 2)),
              Math.abs(lum - sampleL(px, py + 2))
            );
            var isEdge = edgeDiff > 0.34;
            v = isEdge ? 0.94 : Math.max(0.08, 0.9 - lum * 0.78);
          } else {
            v = lum;
          }

          var j = 1 + hash2(col, r, 43) * 0.1;
          var vf = Math.max(0, Math.min(1, v * j));
          if (vf < 0.05) continue;
          var side = pitch * Math.min(1.1, Math.sqrt(vf));
          g.globalAlpha = Math.min(1, vf * (palette.isLight ? 1.25 : 1.45));
          g.fillRect(px - side * 0.5, py - side * 0.5, side, side);
        }
      }
      g.globalAlpha = 1;
      return out;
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

      for (var cl = 0; cl < climbers.length; cl += 1) {
        var cm = climbers[cl];
        cm.u += cm.dir * cm.speed * dt;
        if (cm.u >= 1) { cm.u = 1; cm.dir = -1; }
        if (cm.u <= 0) { cm.u = 0; cm.dir = 1; }
      }

      beamTeam.x += beamTeam.dir * beamTeam.speed * dt;
      beamTeam.phase += beamTeam.speed * dt * 0.36;
      if (beamTeam.x >= beamTeam.maxX) { beamTeam.x = beamTeam.maxX; beamTeam.dir = -1; }
      if (beamTeam.x <= beamTeam.minX) { beamTeam.x = beamTeam.minX; beamTeam.dir = 1; }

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
        });
      }
      if (Math.random() < dt * 18) {
        sparks.push({
          x: 581,
          y: 111,
          vx: (Math.random() - 0.7) * 48,
          vy: -14 - Math.random() * 24,
          life: 0.44 + Math.random() * 0.28,
          max: 0.72,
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
      /* Vintage monochrome streetlamp with faint halo */
      ctx.strokeStyle = palette.inkStrong;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(288, sidewalkY);
      ctx.lineTo(288, 200);
      ctx.lineTo(294, 198);
      ctx.stroke();
      ctx.globalAlpha = 0.16 + 0.08 * Math.sin(time * 2.1);
      strokeDisc(ctx, 294, 201, 6, palette.inkStrong);
      ctx.globalAlpha = 1;
      strokeDisc(ctx, 294, 201, 2.0, palette.inkStrong);

      /* Outdoor cafe umbrella table */
      ctx.strokeStyle = palette.inkStrong;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(354, sidewalkY);
      ctx.lineTo(354, 224);
      ctx.moveTo(344, 237);
      ctx.lineTo(364, 237);
      ctx.stroke();
      ctx.fillStyle = palette.inkStrong;
      ctx.fillRect(341, 221, 26, 3.5);

      /* Pulsing copper radio mast beacon */
      ctx.globalAlpha = 0.35 + 0.6 * Math.abs(Math.sin(time * 2.2));
      strokeDisc(ctx, 359, 44, 3.2, palette.accent);
      ctx.globalAlpha = 1;

      /* Site entrance gate frame on v0.13.0 hoarding */
      ctx.fillStyle = palette.bg;
      ctx.fillRect(536, 222, 34, sidewalkY - 222);
      ctx.strokeStyle = palette.inkStrong;
      ctx.lineWidth = 1.3;
      ctx.strokeRect(536, 222, 34, sidewalkY - 222);
    }

    function drawStairway(pts) {
      for (var i = 0; i < pts.length - 1; i += 1) {
        var ax = pts[i][0];
        var ay = pts[i][1];
        var bx = pts[i + 1][0];
        var by = pts[i + 1][1];
        ctx.strokeStyle = palette.inkStrong;
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.moveTo(ax, ay);
        ctx.lineTo(bx, by);
        ctx.stroke();

        ctx.strokeStyle = palette.inkMuted;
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
          ctx.fillRect(ax + (bx - ax) * u - 2.5, ay + (by - ay) * u - 1, 5, 1.4);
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
      ctx.lineWidth = 1.8;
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

      /* Subtle monochrome safety mesh */
      ctx.fillStyle = palette.outline;
      ctx.fillRect(sx + 2, 122, 30, 24);

      /* Exterior vertical ladder */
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

      /* Monochrome workbench & single copper rivet target (581, 86) */
      ctx.fillStyle = palette.inkMuted;
      ctx.fillRect(576, 87, 20, 4);
      ctx.fillRect(578, 91, 3, 5);
      ctx.fillRect(591, 91, 3, 5);
      ctx.fillStyle = palette.accent;
      ctx.fillRect(579, 85, 4, 2.5);

      /* Bolted steel gusset plate on column x=585 */
      ctx.fillStyle = palette.inkMuted;
      ctx.fillRect(580, 107, 6, 9);
      ctx.fillStyle = palette.accent;
      ctx.fillRect(580.5, 110, 2.2, 2.2);

      /* Tower crane jib */
      var mastX = 638;
      var jibY = 42;
      var jibL = 482;
      var jibR = 668;
      ctx.strokeStyle = selected ? palette.accent : palette.inkStrong;
      ctx.lineWidth = 1.9;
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
      ctx.fillStyle = palette.inkStrong;
      ctx.fillRect(trolleyX - 18, beamY, 36, 4);
      ctx.fillStyle = palette.accent;
      ctx.fillRect(trolleyX - 20, beamY - 1, 3.5, 6);
      ctx.fillRect(trolleyX + 16.5, beamY - 1, 3.5, 6);
    }

    function drawScaffoldAndDirtMound(selected) {
      ctx.save();
      ctx.strokeStyle = selected ? palette.accent : palette.inkMuted;
      ctx.lineWidth = 1.1;
      ctx.setLineDash([4, 4]);
      ctx.strokeRect(682, 114, 116, 120);
      ctx.restore();

      ctx.strokeStyle = palette.inkStrong;
      ctx.lineWidth = 1.2;
      ctx.globalAlpha = selected ? 0.9 : 0.58;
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

      /* Stippled monochrome dirt / gravel mound */
      var shift = dozer.dirtPush * 5;
      var peakX = 786 + shift * 0.4;
      var peakY = 224 - dozer.dirtPush * 3;
      ctx.fillStyle = palette.inkMuted;
      ctx.globalAlpha = 0.52;
      ctx.beginPath();
      ctx.moveTo(758 + shift * 0.5, sidewalkY);
      ctx.lineTo(peakX - 10, peakY + 8);
      ctx.lineTo(peakX, peakY);
      ctx.lineTo(806, sidewalkY - 12);
      ctx.lineTo(816, sidewalkY);
      ctx.closePath();
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.fillStyle = palette.inkStrong;
      ctx.fillRect(peakX - 6, peakY + 6, 2.2, 2.2);
      ctx.fillRect(peakX + 4, peakY + 9, 2.2, 2.2);
      ctx.fillRect(peakX - 12, peakY + 13, 2, 2);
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
      ctx.fillStyle = palette.inkMuted;
      for (var cl = cleatPhase; cl < 34; cl += 6) {
        ctx.fillRect(bx + 3 + cl, by - 10, 2.2, 1.5);
        ctx.fillRect(bx + 3 + cl, by - 1, 2.2, 1.5);
      }

      /* Monochrome body + single copper blade edge */
      ctx.fillStyle = palette.inkMuted;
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
      ctx.fillStyle = palette.inkStrong;
      ctx.fillRect(x, bodyY, bodyW, bodyH);

      if (car.kind === 'van') {
        ctx.fillStyle = palette.bg;
        ctx.fillRect(x + bodyW - 10, bodyY + 2, 8, 4.5);
        ctx.fillStyle = palette.accent;
        ctx.fillRect(x + 4, bodyY + 4, 18, 2);
      } else {
        ctx.fillStyle = palette.inkStrong;
        ctx.fillRect(x + 6, bodyY - 5, bodyW - 12, 5);
        ctx.fillStyle = palette.bg;
        ctx.fillRect(x + 8, bodyY - 4, bodyW - 16, 3.2);
      }

      /* Bright headlight + tiny copper taillight */
      ctx.fillStyle = palette.bgPage;
      ctx.fillRect(x + bodyW - 2.2, bodyY + 2, 2.2, 2.2);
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
      ctx.strokeStyle = palette.inkMuted;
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
      ctx.restore();
    }

    function drawDog(ownerX, ownerDir, ownerHandX, ownerHandY, phase) {
      var dx = ownerX + ownerDir * 14;
      var dy = sidewalkY;
      var leg = Math.sin(phase * 2.2) * 2.4;
      ctx.save();
      ctx.strokeStyle = palette.inkMuted;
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
      ctx.fillStyle = palette.bgPage;
      ctx.fillRect(pitLeft, sidewalkY - 1, pitRight - pitLeft, pitBottom - (sidewalkY - 1));
      /* Subtle diagonal engraving hatch inside pit cutaway so both light and dark modes stay crisp */
      ctx.strokeStyle = palette.isLight ? palette.outline : palette.outline;
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (var hx = pitLeft - 24; hx < pitRight + 10; hx += 6) {
        ctx.moveTo(Math.max(pitLeft, hx), sidewalkY);
        ctx.lineTo(Math.min(pitRight, hx + 24), Math.min(pitBottom, sidewalkY + 24));
      }
      ctx.stroke();

      /* Monochrome escape ladder inside left wall */
      ctx.strokeStyle = palette.inkMuted;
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
      /* Monochrome shoring walls */
      ctx.fillStyle = palette.inkMuted;
      ctx.fillRect(pitLeft - 2, sidewalkY - 2, 3, pitBottom - sidewalkY + 2);
      ctx.fillRect(pitRight - 1, sidewalkY - 2, 3, pitBottom - sidewalkY + 2);
      /* Editorial burnt-copper danger rim echoing blood-lang.org failure callout */
      ctx.strokeStyle = palette.accent;
      ctx.lineWidth = 1.2;
      ctx.strokeRect(pitLeft - 2, sidewalkY - 2, pitRight - pitLeft + 4, pitBottom - sidewalkY + 2);

      /* Traffic cones & crisp copper ! sign */
      ctx.fillStyle = palette.accent;
      ctx.fillRect(pitLeft - 6, sidewalkY - 5, 4, 5);
      ctx.fillRect(pitRight + 2, sidewalkY - 5, 4, 5);
      ctx.fillStyle = palette.inkStrong;
      ctx.fillRect(pitLeft - 11, sidewalkY - 16, 1.5, 16);
      ctx.fillStyle = palette.bg;
      ctx.fillRect(pitLeft - 15, sidewalkY - 23, 10, 9);
      ctx.strokeStyle = palette.accent;
      ctx.lineWidth = 1.2;
      ctx.strokeRect(pitLeft - 15, sidewalkY - 23, 10, 9);
      ctx.fillStyle = palette.accent;
      ctx.fillRect(pitLeft - 11, sidewalkY - 21, 2, 3.2);
      ctx.fillRect(pitLeft - 11, sidewalkY - 16.5, 2, 1.4);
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
      ctx.fillStyle = palette.inkStrong;
      ctx.fillRect(tx - 3.5, sidewalkY - 19, 7, 3.5);
      ctx.fillStyle = palette.accent;
      ctx.fillRect(tx + 2, sidewalkY - 18.5, 1.8, 2.5);
    }

    function render() {
      if (!ctx) return;
      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.fillStyle = palette.bg;
      ctx.fillRect(0, 0, W, H);

      /* Subtle horizon dots + quiet sky motes */
      ctx.fillStyle = palette.outline;
      for (var gx = 16; gx < W - 16; gx += 16) {
        ctx.fillRect(gx, 14, 2, 1);
      }
      ctx.fillStyle = palette.inkStrong;
      for (var mi = 0; mi < skyMotes.length; mi += 1) {
        var mt = skyMotes[mi];
        ctx.globalAlpha = 0.14 + 0.18 * Math.abs(Math.sin(time * 0.9 + mt.phase));
        ctx.fillRect(mt.x, mt.y, mt.size, mt.size);
      }
      ctx.globalAlpha = 1;

      /* Subtle gliding sky birds */
      ctx.strokeStyle = palette.inkMuted;
      ctx.lineWidth = 1.0;
      for (var bi = 0; bi < birds.length; bi += 1) {
        var bd = birds[bi];
        var flap = Math.sin(time * 4.2 + bd.phase) * 2.5;
        ctx.beginPath();
        ctx.moveTo(bd.x - 5, bd.y - flap);
        ctx.lineTo(bd.x, bd.y);
        ctx.lineTo(bd.x + 5, bd.y - flap);
        ctx.stroke();
      }

      /* Staggered halftone architecture plate */
      if (plates.skyline) {
        ctx.drawImage(plates.skyline, 0, 0, W, H);
      }

      drawDynamicTownDetails();
      drawSteelFrameAndCrane(activeId === 'v0-13-0');
      drawScaffoldAndDirtMound(activeId === 'v0-14-0');

      if (activeId === 'future') {
        var scanY = sidewalkY - 10 - ((time * 32) % 180);
        ctx.fillStyle = palette.accent;
        ctx.globalAlpha = 0.58;
        ctx.fillRect(832, scanY, 102, 1.5);
        ctx.globalAlpha = 1;
      }

      for (var sm = 0; sm < smoke.length; sm += 1) {
        var pf = smoke[sm];
        ctx.fillStyle = palette.inkMuted;
        ctx.globalAlpha = Math.max(0, pf.life / pf.max) * 0.45;
        var sz = pf.size || 4;
        ctx.fillRect(pf.x, pf.y, sz, sz * 0.75);
      }
      ctx.globalAlpha = 1;

      /* Sidewalk & road cut open at pit hole x=438..476 */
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
          accentBag: cv.accentBag,
          hat: cv.hat,
          scale: 0.94,
        }, palette);
        if (cv.pose === 'dogwalk') {
          drawDog(cv.x, cv.dir, res.handX, res.handY, cv.phase);
        }
      }

      for (var cl = 0; cl < climbers.length; cl += 1) {
        var cm = climbers[cl];
        var pt = samplePolyline(cm.path, cm.u);
        var cDir = (pt.dx * cm.dir) >= 0 ? 1 : -1;
        drawArticulatedPerson(ctx, {
          x: pt.x, y: pt.y, dir: cDir, pose: 'climb', phase: pt.dist * 0.45, hardHat: cm.hardHat, scale: 0.92,
        }, palette);
      }

      drawArticulatedPerson(ctx, {
        x: 568, y: 96, dir: 1, pose: 'hammer', phase: time * 4.8, hardHat: true, scale: 0.94,
      }, palette);
      drawArticulatedPerson(ctx, {
        x: 571, y: 122, dir: 1, pose: 'weld', phase: time * 4.2, targetX: 581, targetY: 111, hardHat: true, scale: 0.94,
      }, palette);
      if (Math.sin(time * 38) > -0.25) {
        strokeDisc(ctx, 581, 111, 2.0, palette.accent);
      }

      var p1 = drawArticulatedPerson(ctx, {
        x: beamTeam.x - 16, y: sidewalkY, dir: beamTeam.dir, pose: 'carryBeam', phase: beamTeam.phase, hardHat: true, scale: 0.94,
      }, palette);
      var p2 = drawArticulatedPerson(ctx, {
        x: beamTeam.x + 16, y: sidewalkY, dir: beamTeam.dir, pose: 'carryBeam', phase: beamTeam.phase + Math.PI * 0.5, hardHat: true, scale: 0.94,
      }, palette);
      ctx.fillStyle = palette.inkStrong;
      ctx.fillRect(beamTeam.x - 24, Math.min(p1.handY, p2.handY) - 2, 48, 3.2);
      ctx.fillStyle = palette.accent;
      ctx.fillRect(beamTeam.x - 24, Math.min(p1.handY, p2.handY) - 2, 48, 1.0);

      drawBulldozer();
      drawArticulatedPerson(ctx, {
        x: 804, y: sidewalkY, dir: -1, pose: 'shovel', phase: time * 3.1, hardHat: true, scale: 0.94,
      }, palette);

      drawTripod(824);
      drawArticulatedPerson(ctx, {
        x: 814, y: sidewalkY, dir: 1, pose: 'survey', moving: false, phase: time * 1.2, hat: 'cap', scale: 0.94,
      }, palette);
      drawArticulatedPerson(ctx, {
        x: architect.x, y: sidewalkY, dir: architect.dir, pose: 'survey', moving: architect.moving, phase: architect.phase, blueprint: true, hardHat: true, scale: 0.94,
      }, palette);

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

      ctx.fillStyle = palette.bg;
      ctx.fillRect(0, pitBottom, W, H - pitBottom);
      drawPitRimAndSign();

      for (var si = 0; si < sparks.length; si += 1) {
        var sp = sparks[si];
        ctx.fillStyle = palette.accent;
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

      /* Editorial reticle corners + active copper underline */
      ctx.font = '500 11px ' + palette.mono;
      for (var li = 0; li < lots.length; li += 1) {
        var lot = lots[li];
        var isSel = lot.id === activeId;
        var center = lot.x + lot.w * 0.5;
        if (isSel) {
          ctx.fillStyle = palette.accent;
          ctx.fillRect(lot.x, sidewalkY - 1, lot.w, 2.4);
          var rx0 = lot.x - 4;
          var ry0 = sidewalkY - lot.h - 6;
          var rx1 = lot.x + lot.w + 4;
          ctx.strokeStyle = palette.accent;
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ctx.moveTo(rx0, ry0 + 8); ctx.lineTo(rx0, ry0); ctx.lineTo(rx0 + 8, ry0);
          ctx.moveTo(rx1 - 8, ry0); ctx.lineTo(rx1, ry0); ctx.lineTo(rx1, ry0 + 8);
          ctx.stroke();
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