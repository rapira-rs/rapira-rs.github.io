(function () {
  'use strict';

  var doc = document;
  var root = doc.documentElement;
  var liveStatus = doc.getElementById('live-status');
  var reducedMql = typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-reduced-motion: reduce)')
    : null;
  var reducedMotion = Boolean(reducedMql && reducedMql.matches);

  var LOT_GEOMETRY = [
    { x: 22, w: 112, h: 102, phase: 'peaceful town · cottage bakery & strolling locals' },
    { x: 162, w: 110, h: 138, phase: 'shipped district · brick bookshop & street traffic' },
    { x: 298, w: 116, h: 196, phase: 'shipped avenue · art-deco tower, cafe & pit ahead' },
    { x: 492, w: 132, h: 204, phase: 'active skyscraper · stairs, welders & tower crane' },
    { x: 676, w: 130, h: 134, phase: 'earthworks & scaffold · bulldozer grading next site' },
    { x: 830, w: 108, h: 192, phase: 'horizon skyline · blueprint spires & architects' },
  ];

  var DEFAULT_LOT_IDS = [
    { id: 'v0-10-0', label: 'v0.10.0', status: 'shipped' },
    { id: 'v0-11-0', label: 'v0.11.0', status: 'shipped' },
    { id: 'v0-12-0', label: 'v0.12.0', status: 'shipped' },
    { id: 'v0-13-0', label: 'v0.13.0', status: 'in_progress' },
    { id: 'v0-14-0', label: 'v0.14.0', status: 'planned' },
    { id: 'future', label: 'FUTURE', status: 'future' },
  ];

  var STATUS_PHASE = {
    shipped: 'shipped district · peaceful town & street traffic',
    in_progress: 'active skyscraper · stairs, welders & tower crane',
    planned: 'earthworks & scaffold · bulldozer grading next site',
    future: 'horizon skyline · blueprint spires & architects',
  };

  function paletteKey(p) {
    return [p.isLight ? 'L' : 'D', p.bg, p.bgPage, p.ink, p.inkStrong, p.inkMuted, p.outline, p.accent, p.amber, p.ochre, p.sage, p.slate].join('|');
  }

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

  /* Canonical theme palette: monochrome ink plus muted archival CSS tokens only. */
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
      amber: tok('--warn', '#8c500c', '#e5a349'),
      ochre: tok('--flame-1', '#d4b886', '#6b5230'),
      sage: tok('--tag-release-fg', '#455c1c', '#a5cc66'),
      slate: tok('--tag-grpc-fg', '#0d5c75', '#66c9e8'),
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

  /* Orthogonal RGB marker colors for offscreen halftone source buffers only. */
  function gray(l) {
    var v = Math.max(0, Math.min(255, Math.round(l)));
    return 'rgb(' + v + ',' + v + ',' + v + ')';
  }

  function copperMark(l) {
    var v = Math.max(60, Math.min(255, Math.round(l)));
    return 'rgb(' + v + ',' + Math.round(v * 0.28) + ',' + Math.round(v * 0.14) + ')';
  }

  function amberMark(l) {
    var v = Math.max(60, Math.min(255, Math.round(l)));
    return 'rgb(' + v + ',' + Math.round(v * 0.82) + ',' + Math.round(v * 0.12) + ')';
  }

  function sageMark(l) {
    var v = Math.max(60, Math.min(255, Math.round(l)));
    return 'rgb(' + Math.round(v * 0.24) + ',' + v + ',' + Math.round(v * 0.24) + ')';
  }

  function slateMark(l) {
    var v = Math.max(60, Math.min(255, Math.round(l)));
    return 'rgb(' + Math.round(v * 0.18) + ',' + Math.round(v * 0.44) + ',' + v + ')';
  }

  function coatColor(name, lum) {
    if (name === 'sage') return sageMark(lum);
    if (name === 'slate') return slateMark(lum);
    if (name === 'amber') return amberMark(lum);
    if (name === 'copper') return copperMark(lum);
    return gray(lum);
  }

  function fillGrayRect(g, x, y, w, h, l) {
    g.fillStyle = gray(l);
    g.fillRect(x, y, w, h);
  }

  function fillColorRect(g, x, y, w, h, color) {
    g.fillStyle = color;
    g.fillRect(x, y, w, h);
  }

  function fillShadedDiscColors(g, cx, cy, r, peakX, peakY, hiColor, midColor, loColor) {
    if (typeof g.createRadialGradient === 'function' && typeof g.arc === 'function') {
      var grad = g.createRadialGradient(peakX, peakY, r * 0.08, cx, cy, r);
      grad.addColorStop(0, hiColor);
      grad.addColorStop(0.62, midColor);
      grad.addColorStop(1, loColor);
      g.fillStyle = grad;
      g.beginPath();
      g.arc(cx, cy, r, 0, Math.PI * 2);
      g.fill();
    } else {
      fillColorRect(g, cx - r, cy - r, r * 2, r * 2, midColor);
    }
  }

  function fillShadedDisc(g, cx, cy, r, peakX, peakY, hi, lo) {
    fillShadedDiscColors(g, cx, cy, r, peakX, peakY, gray(hi), gray(Math.round((hi + lo) * 0.5)), gray(lo));
  }

  /* Volumetric rounded limb capsule with directional sunlit rim highlight. */
  function drawColorCapsule(g, x0, y0, x1, y1, radius, baseColor, rimColor) {
    g.lineCap = 'round';
    g.lineJoin = 'round';
    g.strokeStyle = baseColor;
    g.lineWidth = radius * 2;
    g.beginPath();
    g.moveTo(x0, y0);
    g.lineTo(x1, y1);
    g.stroke();
    if (rimColor !== undefined) {
      var dx = x1 - x0;
      var dy = y1 - y0;
      var len = Math.hypot(dx, dy) || 1;
      var nx = -dy / len;
      var ny = dx / len;
      var sx = (ny < 0 || (Math.abs(ny) < 0.2 && nx < 0)) ? 1 : -1;
      g.strokeStyle = rimColor;
      g.lineWidth = Math.max(1.0, radius * 0.85);
      g.beginPath();
      g.moveTo(x0 + nx * sx * radius * 0.34, y0 + ny * sx * radius * 0.34);
      g.lineTo(x1 + nx * sx * radius * 0.34, y1 + ny * sx * radius * 0.34);
      g.stroke();
    }
  }

  function drawVolCapsule(g, x0, y0, x1, y1, radius, baseL, rimL) {
    drawColorCapsule(g, x0, y0, x1, y1, radius, gray(baseL), rimL !== undefined ? gray(rimL) : undefined);
  }

  /* Screen any multi-ink RGBA source buffer onto a 2x staggered brick halftone plate. */
  function screenBufferToHalftone(src, w, h, pitch, palette, seed, opts) {
    if (!src || typeof src.getContext !== 'function') return null;
    var s = src.getContext('2d');
    if (!s || typeof s.getImageData !== 'function') return null;
    var img = s.getImageData(0, 0, w, h).data;
    var scale = (opts && opts.scale) || 2;
    var out = makeOffscreen(w * scale, h * scale);
    if (!out || typeof out.getContext !== 'function') return null;
    var g = out.getContext('2d');
    if (!g) return null;
    g.scale(scale, scale);

    var edgeThreshold = (opts && opts.edgeThreshold) || 0.32;
    var jitterAmt = (opts && opts.jitter !== undefined) ? opts.jitter : 0.08;
    var rows = Math.ceil(h / pitch);
    var cols = Math.ceil(w / pitch);

    function sample(px, py) {
      var ix = Math.max(0, Math.min(w - 1, Math.round(px)));
      var iy = Math.max(0, Math.min(h - 1, Math.round(py)));
      var off = (iy * w + ix) * 4;
      if (img[off + 3] < 24) return { l: 0, kind: 'mono' };
      var r = img[off];
      var gr = img[off + 1];
      var b = img[off + 2];
      var kind = 'mono';
      if ((r - gr) > 30 && (r - b) > 40 && gr <= r * 0.55) kind = 'copper';
      else if ((r - b) > 40 && (gr - b) > 30 && gr > r * 0.55) kind = 'amber';
      else if ((gr - r) > 30 && (gr - b) > 30) kind = 'sage';
      else if ((b - r) > 35) kind = 'slate';
      var lum = kind === 'mono'
        ? (0.299 * r + 0.587 * gr + 0.114 * b) / 255
        : Math.max(r, gr, b) / 255;
      return { l: lum, kind: kind };
    }

    if (opts && opts.halo) {
      var hSide = pitch * 1.65;
      g.fillStyle = palette.bg;
      g.globalAlpha = palette.isLight ? 0.62 : 0.78;
      for (var hr = 0; hr < rows; hr += 1) {
        var hpy = hr * pitch + pitch * 0.5;
        var hShift = (hr % 2 === 1) ? pitch * 0.5 : 0;
        for (var hcol = 0; hcol < cols; hcol += 1) {
          var hpx = hcol * pitch + hShift + pitch * 0.5;
          if (sample(hpx, hpy).l > 0.04) {
            g.fillRect(hpx - hSide * 0.5, hpy - hSide * 0.5, hSide, hSide);
          }
        }
      }
      g.globalAlpha = 1;
    }

    for (var r = 0; r < rows; r += 1) {
      var py = r * pitch + pitch * 0.5;
      var rowShift = (r % 2 === 1) ? pitch * 0.5 : 0;
      for (var col = 0; col < cols; col += 1) {
        var px = col * pitch + rowShift + pitch * 0.5;
        var cur = sample(px, py);
        if (cur.l <= 0.03) continue;

        var v;
        var fill = palette.inkStrong;
        var alphaCap = 1;
        var alphaMul = palette.isLight ? 1.25 : 1.45;

        if (cur.kind === 'copper') {
          fill = palette.accent;
          v = Math.max(0.32, cur.l * 0.92);
          alphaCap = 0.92;
          alphaMul = palette.isLight ? 0.95 : 0.88;
        } else if (cur.kind === 'amber') {
          fill = palette.amber;
          v = palette.isLight ? Math.max(0.28, cur.l * 0.82) : cur.l * 0.82;
          alphaCap = palette.isLight ? 0.76 : 0.70;
          alphaMul = palette.isLight ? 0.80 : 0.76;
        } else if (cur.kind === 'sage') {
          fill = palette.sage;
          v = palette.isLight ? Math.max(0.30, cur.l * 0.84) : cur.l * 0.84;
          alphaCap = palette.isLight ? 0.78 : 0.60;
          alphaMul = palette.isLight ? 0.84 : 0.66;
        } else if (cur.kind === 'slate') {
          fill = palette.slate;
          v = palette.isLight ? Math.max(0.30, cur.l * 0.84) : cur.l * 0.84;
          alphaCap = palette.isLight ? 0.72 : 0.52;
          alphaMul = palette.isLight ? 0.78 : 0.58;
        } else if (palette.isLight) {
          var sL = sample(px - pitch, py).l;
          var sR = sample(px + pitch, py).l;
          var sU = sample(px, py - pitch).l;
          var sD = sample(px, py + pitch).l;
          var edgeDiff = Math.max(
            Math.abs(cur.l - sL),
            Math.abs(cur.l - sR),
            Math.abs(cur.l - sU),
            Math.abs(cur.l - sD)
          );
          var isOuter = (sL < 0.04 || sR < 0.04 || sU < 0.04 || sD < 0.04);
          v = (isOuter || edgeDiff > edgeThreshold) ? 0.94 : Math.max(0.10, 0.88 - cur.l * 0.72);
        } else {
          v = cur.l;
        }

        var j = 1 + hash2(col, r, seed) * jitterAmt;
        var vf = Math.max(0, Math.min(1, v * j));
        if (vf < 0.05) continue;
        var side = pitch * Math.min(1.12, Math.sqrt(vf));
        g.fillStyle = fill;
        g.globalAlpha = Math.min(alphaCap, vf * alphaMul);
        g.fillRect(px - side * 0.5, py - side * 0.5, side, side);
      }
    }
    g.globalAlpha = 1;
    return out;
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

  /* Bake a higher-detail anatomical halftone person frame (48x48, feet at y=43). */
  function bakePersonFrame(opts, palette, seed) {
    var w = 48;
    var h = 48;
    var src = makeOffscreen(w, h);
    if (!src || typeof src.getContext !== 'function') return null;
    var s = src.getContext('2d');
    if (!s || typeof s.getImageData !== 'function') return null;
    s.clearRect(0, 0, w, h);

    var x = 24;
    var footY = 43;
    var pose = opts.pose || 'walk';
    var ph = opts.phase || 0;
    var coat = opts.coat || 'mono';
    var pants = opts.pants || 'mono';
    var thigh = 7.8;
    var shin = 7.8;
    var uArm = 6.2;
    var fArm = 5.6;
    var torsoLen = 10.6;
    var hipOffY = 14.4;

    var bob = 0;
    var lean = 0.05;
    var fFoot = [x + 1.8, footY];
    var bFoot = [x - 1.8, footY];
    var fHand = [x + 3.0, footY - 15.2];
    var bHand = [x - 2.5, footY - 15.2];
    var hammerTip = null;
    var hammerAng = 0;

    if (pose === 'walk' || pose === 'bag' || pose === 'dogwalk') {
      var sn = Math.sin(ph);
      var cs = Math.cos(ph);
      bob = -Math.abs(cs) * 1.4;
      lean = 0.12;
      fFoot = [x + sn * 6.2, footY - Math.max(0, cs) * 2.8];
      bFoot = [x - sn * 6.2, footY - Math.max(0, -cs) * 2.8];
      if (pose === 'dogwalk') {
        fHand = [x + 6.0, footY - 16.4];
        bHand = [x - sn * 4.8, footY - 15.6];
      } else if (pose === 'bag') {
        fHand = [x + 4.5, footY - 15.2];
        bHand = [x - sn * 4.5, footY - 15.6];
      } else {
        fHand = [x - sn * 5.6, footY - 15.6 + Math.abs(sn) * 1.0];
        bHand = [x + sn * 5.6, footY - 15.6 + Math.abs(sn) * 1.0];
      }
    } else if (pose === 'browse') {
      lean = 0.04;
      fHand = [x + 7.0, footY - 20.8];
      bHand = [x - 2.3, footY - 16.0];
    } else if (pose === 'climb') {
      var clS = Math.sin(ph);
      var clC = Math.cos(ph);
      bob = -Math.abs(clS) * 1.1;
      lean = 0.17;
      fFoot = [x + clS * 5.0, footY - 2.2 - clC * 2.2];
      bFoot = [x - clS * 5.0, footY - 2.2 + clC * 2.2];
      fHand = [x + 5.8 + clS * 2.0, footY - 19.6 - clS * 1.4];
      bHand = [x - clS * 4.0, footY - 15.8];
    } else if (pose === 'flail') {
      var wv = Math.sin(ph);
      lean = 0.1 * wv;
      fFoot = [x + 4.8 + wv * 2.0, footY - 1.5];
      bFoot = [x - 4.8 + wv * 2.0, footY - 3.8];
      fHand = [x + 8.0 + wv * 2.5, footY - 32.0 - Math.abs(wv) * 2.0];
      bHand = [x - 8.0 + wv * 2.5, footY - 30.8 + Math.abs(wv) * 1.5];
    } else if (pose === 'hammer') {
      var cyc = ph / (Math.PI * 2);
      var t;
      if (cyc < 0.55) t = 0.5 - 0.5 * Math.cos((cyc / 0.55) * Math.PI);
      else if (cyc < 0.72) {
        var u = (cyc - 0.55) / 0.17;
        t = 1 - u * u;
      } else if (cyc < 0.86) {
        t = Math.sin(((cyc - 0.72) / 0.14) * Math.PI) * 0.16;
      } else {
        t = 0.02;
      }
      lean = 0.22 - t * 0.14;
      bob = (1 - t) * 1.0;
      fFoot = [x + 4.8, footY];
      bFoot = [x - 4.8, footY];
      fHand = [34.4 - t * 1.0, 23.0 - t * 7.4];
      bHand = [34.2, 29.4];
      hammerAng = -0.10 - t * 1.15;
      hammerTip = [fHand[0] + Math.cos(hammerAng) * 8.6, fHand[1] + Math.sin(hammerAng) * 8.6];
    } else if (pose === 'weld') {
      bob = 1.5;
      lean = 0.26;
      fFoot = [x + 5.0, footY];
      bFoot = [x - 5.0, footY];
      fHand = [x + 11.6 + Math.sin(ph) * 1.1, footY - 16.0 + Math.cos(ph) * 1.0];
      bHand = [x + 6.4, footY - 16.6];
    } else if (pose === 'carryBeam') {
      var bs = Math.sin(ph);
      var bc = Math.cos(ph);
      bob = -Math.abs(bc) * 1.0;
      lean = 0.08;
      fFoot = [x + bs * 5.5, footY - Math.max(0, bc) * 2.2];
      bFoot = [x - bs * 5.5, footY - Math.max(0, -bc) * 2.2];
      fHand = [x + 2.5, footY - 29.8];
      bHand = [x - 2.0, footY - 29.8];
    } else if (pose === 'shovel') {
      var shv = Math.sin(ph);
      var sc = Math.max(0, -shv);
      bob = sc * 1.8;
      lean = 0.22 + sc * 0.22;
      fFoot = [x + 5.2, footY];
      bFoot = [x - 5.0, footY];
      fHand = [x + 8.0 - shv * 2.2, footY - (14.2 + shv * 3.2)];
      bHand = [x + 2.5 - shv * 1.5, footY - (18.0 + shv * 2.2)];
    } else if (pose === 'survey' || pose === 'surveyBp') {
      var pt = Math.sin(ph) * 0.5 + 0.5;
      lean = 0.04;
      fFoot = [x + 3.0, footY];
      bFoot = [x - 3.0, footY];
      fHand = [x + 7.2 + pt * 2.2, footY - (21.6 + pt * 4.8)];
      bHand = [x + 4.2, footY - 18.2];
    } else if (pose === 'cafe') {
      var sip = Math.max(0, Math.sin(ph));
      fFoot = [x + 3.8, footY];
      bFoot = [x + 1.2, footY];
      fHand = [x + 5.2 - sip * 1.8, footY - (19.4 + sip * 5.2)];
      bHand = [x + 5.0, footY - 17.2];
    }

    var hipX = x;
    var hipY = footY - hipOffY + bob;
    var shX = hipX + Math.sin(lean) * torsoLen;
    var shY = hipY - Math.cos(lean) * torsoLen;
    var headX = shX + Math.sin(lean) * 4.6;
    var headY = shY - 6.0;

    var bKnee = solveIK(hipX, hipY, bFoot[0], bFoot[1], thigh, shin, -1);
    var fKnee = solveIK(hipX, hipY, fFoot[0], fFoot[1], thigh, shin, -1);
    var bElb = solveIK(shX, shY, bHand[0], bHand[1], uArm, fArm, 1);
    var fElb = solveIK(shX, shY, fHand[0], fHand[1], uArm, fArm, 1);

    var backPants = pants === 'slate' ? slateMark(102) : gray(102);
    var frontPants = pants === 'slate' ? slateMark(155) : gray(165);
    var frontPantsRim = pants === 'slate' ? slateMark(200) : gray(218);

    /* Back arm & leg for depth separation */
    drawColorCapsule(s, shX, shY, bElb.x, bElb.y, 2.25, coatColor(coat, 122));
    drawColorCapsule(s, bElb.x, bElb.y, bHand[0], bHand[1], 1.95, coatColor(coat, 112));
    drawColorCapsule(s, hipX, hipY, bKnee.x, bKnee.y, 2.75, backPants);
    drawColorCapsule(s, bKnee.x, bKnee.y, bFoot[0], bFoot[1], 2.45, backPants);
    fillGrayRect(s, bFoot[0] - 1.8, bFoot[1] - 2.6, 5.8, 2.8, 86);

    /* Volumetric torso coat or vest */
    s.fillStyle = coatColor(coat, 178);
    s.beginPath();
    s.moveTo(shX - 4.4, shY - 1.2);
    s.lineTo(shX + 4.8, shY - 0.8);
    s.lineTo(hipX + 5.0, hipY + 2.2);
    s.lineTo(hipX - 5.6, hipY + 2.8);
    s.closePath();
    s.fill();
    /* Sunlit chest & shoulder rim */
    s.fillStyle = coatColor(coat, 212);
    s.beginPath();
    s.moveTo(shX + 0.8, shY - 1.0);
    s.lineTo(shX + 4.8, shY - 0.6);
    s.lineTo(hipX + 4.6, hipY + 1.8);
    s.lineTo(hipX + 1.0, hipY + 1.8);
    s.closePath();
    s.fill();
    drawVolCapsule(s, shX - 2.0, shY - 0.8, shX + 3.8, shY - 0.5, 0.9, 230);

    /* Waist belt & optional builder toolbelt pack */
    fillGrayRect(s, hipX - 5.2, hipY - 1.0, 10.2, 2.4, 64);
    if (opts.hardHat) {
      fillGrayRect(s, hipX - 6.4, hipY - 1.8, 3.6, 4.2, 148);
    }

    /* Front leg & chunky boot */
    drawColorCapsule(s, hipX, hipY, fKnee.x, fKnee.y, 2.85, frontPants, frontPantsRim);
    drawColorCapsule(s, fKnee.x, fKnee.y, fFoot[0], fFoot[1], 2.5, frontPants, frontPantsRim);
    fillGrayRect(s, fFoot[0] - 1.8, fFoot[1] - 2.8, 6.2, 3.0, 196);

    /* Neck gap + volumetric sculpted head */
    drawVolCapsule(s, shX, shY - 0.5, headX, headY + 2.5, 1.4, 165);
    fillShadedDisc(s, headX, headY, 4.4, headX + 1.6, headY - 1.6, 238, 145);

    if (opts.hardHat) {
      fillGrayRect(s, headX - 4.4, headY - 1.5, 8.8, 1.6, 52);
      s.fillStyle = copperMark(234);
      s.beginPath();
      s.arc(headX, headY - 1.6, 4.7, Math.PI, 0, false);
      s.fill();
      s.fillRect(headX - 5.9, headY - 2.8, 12.0, 2.2);
      if (pose === 'weld') {
        fillGrayRect(s, headX + 1.4, headY - 1.6, 3.8, 4.0, 42);
      }
    } else if (opts.hat === 'cap') {
      fillGrayRect(s, headX - 4.4, headY - 4.8, 9.2, 2.4, 132);
      fillGrayRect(s, headX + 0.8, headY - 3.2, 5.4, 1.6, 185);
    } else if (opts.hat === 'beanie') {
      fillColorRect(s, headX - 4.5, headY - 5.0, 9.0, 3.0, copperMark(205));
    } else if (opts.hat === 'scarf') {
      fillColorRect(s, shX - 3.2, shY - 1.2, 7.6, 2.4, copperMark(218));
      fillColorRect(s, shX - 5.2, shY + 0.8, 2.6, 4.6, copperMark(192));
    }

    /* Front arm, hammer shaft inside grip, and hand */
    drawColorCapsule(s, shX, shY, fElb.x, fElb.y, 2.35, coatColor(coat, 192), gray(230));
    drawColorCapsule(s, fElb.x, fElb.y, fHand[0], fHand[1], 2.1, coatColor(coat, 182), gray(224));
    if (pose === 'hammer' && hammerTip) {
      drawVolCapsule(
        s,
        fHand[0] - Math.cos(hammerAng) * 2.0,
        fHand[1] - Math.sin(hammerAng) * 2.0,
        hammerTip[0],
        hammerTip[1],
        0.9,
        208
      );
    }
    fillShadedDisc(s, fHand[0], fHand[1], 1.8, fHand[0] + 0.6, fHand[1] - 0.6, 238, 152);

    /* Volumetric props & tools */
    if (pose === 'bag') {
      fillColorRect(s, fHand[0] - 3.2, fHand[1] + 0.8, 6.4, 7.2, copperMark(225));
    } else if (pose === 'hammer' && hammerTip) {
      s.save();
      s.translate(hammerTip[0], hammerTip[1]);
      s.rotate(hammerAng);
      fillGrayRect(s, -1.5, -2.2, 3.0, 2.5, 192);
      fillGrayRect(s, -1.7, -0.3, 3.4, 2.5, 236);
      fillColorRect(s, -1.7, 2.2, 3.4, 1.5, copperMark(238));
      s.restore();
    } else if (pose === 'weld') {
      fillColorRect(s, fHand[0] + 0.4, fHand[1] - 1.8, 4.0, 3.2, copperMark(242));
    } else if (pose === 'shovel') {
      var sx = fHand[0] + 8.0;
      var sy = Math.min(footY, fHand[1] + 7.8);
      drawVolCapsule(s, bHand[0], bHand[1], sx, sy, 1.1, 158);
      fillGrayRect(s, sx - 3.2, sy - 2.4, 6.4, 4.6, 218);
    } else if (pose === 'surveyBp') {
      fillColorRect(s, bHand[0] - 3.4, bHand[1] - 1.8, 7.8, 3.8, slateMark(225));
      fillColorRect(s, bHand[0] - 3.4, bHand[1] - 1.8, 2.2, 3.8, copperMark(232));
    } else if (pose === 'cafe') {
      fillColorRect(s, fHand[0] - 2.0, fHand[1] - 2.6, 4.0, 4.2, copperMark(220));
    }

    return screenBufferToHalftone(src, w, h, 1.25, palette, seed, { edgeThreshold: 0.28, jitter: 0.05, halo: true });
  }

  /* Bake volumetric halftone vehicle plates (wheels spun live on top). */
  function bakeVehiclePlate(kind, palette, seed) {
    var w = kind === 'van' ? 50 : (kind === 'sedan' ? 44 : 38);
    var h = kind === 'van' ? 23 : 20;
    var src = makeOffscreen(w, h);
    if (!src || typeof src.getContext !== 'function') return null;
    var s = src.getContext('2d');
    if (!s || typeof s.getImageData !== 'function') return null;
    s.clearRect(0, 0, w, h);

    if (kind === 'van') {
      /* Warm stone cargo body + burnt-copper delivery stripe */
      fillGrayRect(s, 3, 4, 34, 13, 186);
      fillGrayRect(s, 3, 4, 34, 3, 212);
      fillGrayRect(s, 3, 14, 34, 3, 152);
      fillGrayRect(s, 36, 7, 10, 10, 194);
      fillGrayRect(s, 36, 7, 10, 2, 224);
      fillColorRect(s, 38, 8, 6, 5, slateMark(115));
      fillColorRect(s, 6, 10, 24, 2.8, copperMark(232));
      fillColorRect(s, 2, 10, 2.4, 2.8, copperMark(242));
      fillColorRect(s, 45, 11, 2.5, 2.5, amberMark(236));
    } else {
      var roofL = kind === 'sedan' ? 18 : 14;
      var bodyTop = kind === 'sedan' ? slateMark(192) : sageMark(192);
      var bodyBot = kind === 'sedan' ? slateMark(122) : sageMark(125);
      var cabinCol = kind === 'sedan' ? slateMark(182) : sageMark(184);
      fillColorRect(s, 3, 10, w - 6, 7, bodyTop);
      fillGrayRect(s, 3, 10, w - 6, 2, 236);
      fillColorRect(s, 3, 15, w - 6, 2, bodyBot);
      fillColorRect(s, 9, 4, roofL, 7, cabinCol);
      fillGrayRect(s, 9, 4, roofL, 2, 236);
      fillColorRect(s, 11, 6, roofL - 4, 4, slateMark(115));
      fillColorRect(s, 2, 11, 2.4, 2.4, copperMark(242));
      fillColorRect(s, w - 5, 11, 2.4, 2.4, amberMark(236));
    }
    return screenBufferToHalftone(src, w, h, 1.25, palette, seed, { edgeThreshold: 0.28, jitter: 0.05, halo: true });
  }

  /* Bake volumetric halftone bulldozer plate (68x36) in muted industrial ochre. */
  function bakeBulldozerPlate(palette) {
    var w = 68;
    var h = 36;
    var src = makeOffscreen(w, h);
    if (!src || typeof src.getContext !== 'function') return null;
    var s = src.getContext('2d');
    if (!s || typeof s.getImageData !== 'function') return null;
    s.clearRect(0, 0, w, h);

    /* Heavy beveled charcoal caterpillar track housing */
    fillGrayRect(s, 3, 24, 39, 10, 116);
    fillGrayRect(s, 3, 24, 39, 2, 214);
    fillGrayRect(s, 6, 26, 33, 6, 48);

    /* Louvered muted ochre engine hood */
    fillColorRect(s, 20, 13, 22, 11, amberMark(210));
    fillColorRect(s, 20, 21, 22, 3, amberMark(138));
    fillGrayRect(s, 20, 13, 22, 2, 236);
    for (var ly = 16; ly <= 20; ly += 2.2) {
      fillGrayRect(s, 24, ly, 13, 1.2, 52);
    }
    /* Exhaust stack */
    fillGrayRect(s, 34, 5, 3, 8, 178);
    /* Roll-cage cab frame */
    fillColorRect(s, 6, 6, 15, 2, amberMark(210));
    fillColorRect(s, 6, 6, 2, 18, amberMark(182));
    fillColorRect(s, 19, 6, 2, 10, amberMark(152));

    /* Volumetric seated operator in slate shirt + copper hard-hat */
    drawColorCapsule(s, 12.5, 14.5, 12.5, 22, 2.9, slateMark(178), gray(218));
    fillShadedDisc(s, 12.5, 11.5, 2.9, 13.5, 10.5, 236, 138);
    s.fillStyle = copperMark(238);
    s.beginPath();
    s.arc(12.5, 10.4, 3.2, Math.PI, 0, false);
    s.fill();
    s.fillRect(9.0, 9.6, 7.2, 1.5);

    /* Steel hydraulic push arms */
    drawVolCapsule(s, 36, 26, 52, 25, 2.0, 175, 224);
    /* Curved steel moldboard blade + burnt-copper cutting edge */
    s.fillStyle = gray(214);
    s.beginPath();
    s.moveTo(51, 15);
    s.lineTo(57, 15);
    s.lineTo(60, 32);
    s.lineTo(53, 32);
    s.closePath();
    s.fill();
    fillColorRect(s, 58, 17, 2.8, 15, copperMark(242));

    return screenBufferToHalftone(src, w, h, 1.3, palette, 81, { edgeThreshold: 0.28, jitter: 0.05, halo: true });
  }

  /* Bake volumetric halftone trotting dog (20x13) in warm muted amber-tan. */
  function bakeDogPlate(palette, frameIdx) {
    var w = 20;
    var h = 13;
    var src = makeOffscreen(w, h);
    if (!src || typeof src.getContext !== 'function') return null;
    var s = src.getContext('2d');
    if (!s || typeof s.getImageData !== 'function') return null;
    s.clearRect(0, 0, w, h);

    var leg = Math.sin((frameIdx / 4) * Math.PI * 2) * 2.6;
    drawColorCapsule(s, 5.5, 6.5, 13, 6.5, 2.1, amberMark(192), gray(232));
    fillShadedDiscColors(s, 14.8, 4.4, 2.2, 15.6, 3.8, gray(232), amberMark(192), amberMark(122));
    drawColorCapsule(s, 6.0, 7.6, 6.0 + leg, 11.8, 1.0, amberMark(165));
    drawColorCapsule(s, 12.5, 7.6, 12.5 - leg, 11.8, 1.0, amberMark(192));
    drawColorCapsule(s, 3.8, 6.0, 1.8, 3.2 + (frameIdx % 2), 0.8, amberMark(192));
    return screenBufferToHalftone(src, w, h, 1.2, palette, 55 + frameIdx, { jitter: 0.04, halo: true });
  }

  /* Bake volumetric halftone cyclist (32x32) in muted ochre jacket and slate pants. */
  function bakeCyclistPlate(palette, frameIdx) {
    var w = 32;
    var h = 32;
    var src = makeOffscreen(w, h);
    if (!src || typeof src.getContext !== 'function') return null;
    var s = src.getContext('2d');
    if (!s || typeof s.getImageData !== 'function') return null;
    s.clearRect(0, 0, w, h);

    var ph = (frameIdx / 4) * Math.PI * 2;
    var pedX = 15 + Math.cos(ph) * 3.1;
    var pedY = 26 + Math.sin(ph) * 3.1;
    var pedX2 = 15 - Math.cos(ph) * 3.1;
    var pedY2 = 26 - Math.sin(ph) * 3.1;
    var knee2 = solveIK(12.5, 16, pedX2, pedY2, 5.8, 5.8, -1);
    var knee1 = solveIK(12.5, 16, pedX, pedY, 5.8, 5.8, -1);

    /* Monochrome bicycle frame */
    drawVolCapsule(s, 7, 26, 15, 26, 1.0, 170);
    drawVolCapsule(s, 15, 26, 20.5, 18, 1.0, 188);
    drawVolCapsule(s, 20.5, 18, 25, 26, 1.0, 188);
    drawVolCapsule(s, 15, 26, 11.5, 17, 1.0, 176);
    drawVolCapsule(s, 11.5, 17, 20.5, 18, 1.0, 198);

    /* Rider: slate pants, ochre jacket, copper cap */
    drawColorCapsule(s, 12.5, 16, knee2.x, knee2.y, 2.0, slateMark(105));
    drawColorCapsule(s, knee2.x, knee2.y, pedX2, pedY2, 1.7, slateMark(102));
    drawColorCapsule(s, 12.5, 16, 19, 10.2, 3.0, amberMark(202), gray(230));
    drawColorCapsule(s, 12.5, 16, knee1.x, knee1.y, 2.1, slateMark(152), slateMark(195));
    drawColorCapsule(s, knee1.x, knee1.y, pedX, pedY, 1.8, slateMark(148), slateMark(190));
    drawColorCapsule(s, 19, 10.2, 22.2, 16.8, 1.8, amberMark(202), gray(230));
    fillShadedDisc(s, 20.2, 6.2, 3.0, 21.2, 5.2, 238, 142);
    fillColorRect(s, 17.6, 3.0, 5.8, 2.0, copperMark(222));
    fillColorRect(s, 21.4, 4.4, 3.2, 1.2, copperMark(222));
    return screenBufferToHalftone(src, w, h, 1.2, palette, 91 + frameIdx, { jitter: 0.04, halo: true });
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
    var H = 320;
    var sidewalkY = 242;
    var roadY = 266;
    var pitLeft = 428;
    var pitRight = 484;
    var pitBottom = 294;
    var pitStairs = [[478, 304], [430, 242]];
    var pitStairLen = Math.hypot(430 - 478, 242 - 304);
    var MIN_ROAD_GAP = 42;
    var MIN_SPAWN_GAP = 56;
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
    var drips = [];
    var plates = {};

    /* Subtle stationary sky motes matching editorial halftone atmosphere. */
    var skyMotes = [];
    for (var mi = 0; mi < 28; mi += 1) {
      var rx = (hash2(mi, 1, 97) * 0.5 + 0.5) * (W - 36) + 18;
      var ry = (hash2(mi, 2, 131) * 0.5 + 0.5) * 110 + 14;
      skyMotes.push({ x: Math.round(rx), y: Math.round(ry), size: (mi % 5 === 0) ? 2 : 1, phase: (mi * 1.7) % 6.28 });
    }

    var lots = [];
    var legacyHash = {};
    var phaseById = {};
    var shippedSlot = 0;
    var count = tabs.length ? Math.min(tabs.length, LOT_GEOMETRY.length) : LOT_GEOMETRY.length;
    for (var li = 0; li < count; li += 1) {
      var geo = LOT_GEOMETRY[li];
      var tabEl = tabs.length ? tabs[li] : null;
      var def = DEFAULT_LOT_IDS[li];
      var lotId = tabEl ? (tabEl.getAttribute('data-rm-tab') || def.id) : def.id;
      var lotLabel = tabEl ? (tabEl.getAttribute('data-rm-label') || lotId) : def.label;
      var lotStatus = tabEl ? (tabEl.getAttribute('data-rm-status') || def.status) : def.status;
      lots.push({ id: lotId, label: lotLabel, x: geo.x, w: geo.w, h: geo.h });
      if (lotStatus === 'in_progress') {
        legacyHash.active = lotId;
        phaseById[lotId] = STATUS_PHASE.in_progress;
      } else if (lotStatus === 'planned') {
        legacyHash.planned = lotId;
        phaseById[lotId] = STATUS_PHASE.planned;
      } else if (lotStatus === 'shipped') {
        legacyHash.shipped = lotId;
        phaseById[lotId] = shippedSlot < 3 ? LOT_GEOMETRY[shippedSlot].phase : STATUS_PHASE.shipped;
        shippedSlot += 1;
      } else {
        legacyHash.future = lotId;
        phaseById[lotId] = STATUS_PHASE.future;
      }
    }

    var towerStairs = [
      [502, 156],
      [552, 126],
      [502, 96],
      [552, 66],
    ];
    var scaffoldStairs = [
      [724, 234],
      [764, 193],
      [724, 152],
    ];

    var cars = [];
    var cyclist = null;
    var birds = [];
    var civilians = [];
    var pitWalkers = [];
    var climbers = [];
    var beamTeam = null;
    var dozer = null;
    var architect = null;
    var bakedKey = '';
    var hasBaked = false;

    function resetScene() {
      time = reducedMotion ? 2.4 : 0;
      sparks = [];
      smoke = [];
      dust = [];
      drips = [];
      cars = [
        { x: 18, startX: -52, speed: 34, kind: 'coupe', state: 'drive', vy: 0, angle: 0, yOff: 0, wait: 0, wheelPh: 0 },
        { x: 222, startX: -56, speed: 34, kind: 'sedan', state: 'drive', vy: 0, angle: 0, yOff: 0, wait: 0, wheelPh: 1.4 },
        { x: 342, startX: -64, speed: 34, kind: 'van', state: 'drive', vy: 0, angle: 0, yOff: 0, wait: 0, wheelPh: 2.8 },
      ];
      cyclist = { x: 152, startX: -30, speed: 34, state: 'ride', vy: 0, angle: 0, yOff: 0, wait: 0, phase: 0 };
      birds = [
        { x: 82, y: 48, speed: 12, phase: 0.3 },
        { x: 210, y: 34, speed: 9.5, phase: 1.9 },
        { x: 356, y: 56, speed: 14, phase: 4.1 },
      ];
      civilians = [
        { x: 60, minX: 28, maxX: 112, dir: 1, speed: 15, bank: 'walkBag', phase: 0.2 },
        { x: 140, minX: 116, maxX: 242, dir: 1, speed: 18, bank: 'dogWalk', phase: 1.4 },
        { x: 192, minX: 174, maxX: 228, dir: 1, speed: 13, bank: 'walkCiv', pauseTimer: 0, moving: true, phase: 2.5 },
        { x: 274, minX: 242, maxX: 322, dir: -1, speed: 15, bank: 'walkCopper', phase: 3.3 },
        { x: 342, minX: 342, maxX: 342, dir: 1, speed: 0, bank: 'cafe', phase: 0.8 },
      ];
      var pitInit1 = samplePolyline(pitStairs, 0.35);
      pitWalkers = [
        { x: 347, y: sidewalkY, dir: 1, speed: 22, state: 'walk', vy: 0, wait: 0, u: 0, phase: 0, walkBank: 'walkPit', climbBank: 'climbPit', flailBank: 'flail' },
        { x: pitInit1.x, y: pitInit1.y, dir: -1, speed: 22, state: 'pitClimb', vy: 0, wait: 0, u: 0.35, phase: pitInit1.dist * 0.42, walkBank: 'walkPit2', climbBank: 'climbPit2', flailBank: 'flail2' },
      ];
      climbers = [
        { path: towerStairs, u: 0.16, dir: 1, speed: 0.14 },
        { path: towerStairs, u: 0.72, dir: -1, speed: 0.12 },
        { path: scaffoldStairs, u: 0.35, dir: 1, speed: 0.17 },
      ];
      beamTeam = { x: 548, minX: 512, maxX: 602, dir: 1, speed: 17, phase: 0 };
      dozer = { x: 678, minX: 662, maxX: 716, dir: 1, speed: 17, dirtPush: 0, smokeT: 0 };
      architect = { x: 874, minX: 852, maxX: 918, dir: 1, speed: 14, pauseTimer: 1.4, moving: false, phase: 0 };
    }

    resetScene();

    function bakeBank(count, optsFn, seedBase) {
      var arr = [];
      for (var i = 0; i < count; i += 1) {
        arr.push(bakePersonFrame(optsFn(i), palette, seedBase + i * 7));
      }
      return arr;
    }

    /* Bake beveled subterranean pit cutaway with diagonal steel stairs and continuous walls. */
    function bakePitPlate() {
      var w = 98;
      var h = 76;
      var offX = pitLeft - 21;
      var offY = sidewalkY - 12;
      var src = makeOffscreen(w, h);
      if (!src || typeof src.getContext !== 'function') return null;
      var s = src.getContext('2d');
      if (!s || typeof s.getImageData !== 'function') return null;
      s.clearRect(0, 0, w, h);

      var lx = pitLeft - offX;
      var rx = pitRight - offX;
      var ty = sidewalkY - offY;
      var by = pitBottom - offY;

      /* Jagged overhanging asphalt/concrete rim lips + rubble chunks */
      fillGrayRect(s, lx - 14, ty - 2, 16, 4, 218);
      fillGrayRect(s, lx - 10, ty + 2, 10, 2, 118);
      fillGrayRect(s, rx - 2, ty - 2, 16, 4, 218);
      fillGrayRect(s, rx, ty + 2, 10, 2, 118);
      fillGrayRect(s, lx - 16, ty - 4, 3, 2, 185);
      fillGrayRect(s, lx - 8, ty - 4, 4, 2, 232);
      fillGrayRect(s, rx + 6, ty - 4, 3, 2, 200);
      fillGrayRect(s, rx + 12, ty - 3, 3, 1.5, 160);

      /* Angled airlock-style beveled shoring cheek plates */
      s.fillStyle = gray(212);
      s.beginPath();
      s.moveTo(lx - 10, ty);
      s.lineTo(lx + 5, ty);
      s.lineTo(lx + 5, ty + 14);
      s.lineTo(lx - 4, ty + 6);
      s.closePath();
      s.fill();
      s.fillStyle = gray(142);
      s.beginPath();
      s.moveTo(rx + 10, ty);
      s.lineTo(rx - 5, ty);
      s.lineTo(rx - 5, ty + 14);
      s.lineTo(rx + 4, ty + 6);
      s.closePath();
      s.fill();

      /* Continuous corrugated steel sheet-piling walls */
      for (var y = ty + 2; y < by - 2; y += 1) {
        var fade = Math.max(0.32, 1 - (y - ty) / (by - ty + 16));
        fillGrayRect(s, lx - 4, y, 7, 1, (y % 4 < 2 ? 204 : 136) * fade);
        fillGrayRect(s, rx - 3, y, 7, 1, (y % 4 < 2 ? 168 : 112) * fade);
      }
      /* Burnt-copper rivet bolts along shoring walls */
      for (var ry = ty + 10; ry < by - 6; ry += 10) {
        fillColorRect(s, lx - 2, ry, 2.2, 2.2, copperMark(225));
        fillColorRect(s, rx, ry, 2.2, 2.2, copperMark(225));
      }

      /* Two recessed horizontal H-beam trench braces (slate web + mono flange) */
      var braces = [ty + 18, ty + 34];
      for (var bi = 0; bi < braces.length; bi += 1) {
        var bry = braces[bi];
        var bf = bi === 0 ? 1 : 0.72;
        fillColorRect(s, lx + 3, bry, rx - lx - 6, 4, slateMark(Math.round(125 * bf)));
        fillGrayRect(s, lx + 3, bry, rx - lx - 6, 1.2, bi === 0 ? 195 : 145);
      }

      /* Oxidized copper broken utility pipe tucked beneath stairs on left shoring wall */
      fillColorRect(s, lx + 2, ty + 40, 12, 5, copperMark(195));
      fillGrayRect(s, lx + 2, ty + 40, 12, 1.4, 225);
      fillGrayRect(s, lx + 14, ty + 39, 2, 7, 232);

      /* Halftone warning sawhorse barricade with copper/ivory stripes */
      fillGrayRect(s, lx - 19, ty - 11, 13, 3.2, 232);
      fillColorRect(s, lx - 17, ty - 11, 3, 3.2, copperMark(235));
      fillColorRect(s, lx - 11, ty - 11, 3, 3.2, copperMark(235));
      fillGrayRect(s, lx - 17, ty - 8, 2, 8, 165);
      fillGrayRect(s, lx - 10, ty - 8, 2, 8, 165);

      var out = screenBufferToHalftone(src, w, h, 1.45, palette, 201, { jitter: 0.05 });
      if (out && typeof out.getContext === 'function') {
        var g = out.getContext('2d');
        if (g) {
          /* Staggered horizontal earth/masonry strata drawn directly so light & dark modes stay crisp. */
          g.fillStyle = palette.inkMuted;
          for (var sy = ty + 8; sy < by - 4; sy += 4) {
            var depthFrac = Math.max(0, 1 - (sy - (ty + 8)) / (by - ty - 12));
            g.globalAlpha = 0.22 * depthFrac;
            var sShift = ((sy - ty) / 4) % 2 === 0 ? 0 : 4;
            for (var sx = lx + 15 + sShift; sx < rx - 6; sx += 9) {
              var sw = Math.min(5, rx - 5 - sx);
              if (sw > 1) g.fillRect(sx, sy, sw, 1.5);
            }
          }
          g.globalAlpha = 1;
        }
      }
      return { plate: out, offX: offX, offY: offY, w: w, h: h };
    }

    function bakeSkylinePlate() {
      var src = makeOffscreen(W, H);
      if (!src || typeof src.getContext !== 'function') return null;
      var s = src.getContext('2d');
      if (!s || typeof s.getImageData !== 'function') return null;
      s.clearRect(0, 0, W, H);

      /* 1. v0.10.0 Cottage & Bakery (x=22..134) */
      fillGrayRect(s, 26, 184, 104, sidewalkY - 184, 136);
      fillGrayRect(s, 26, 184, 4, sidewalkY - 184, 224);
      fillGrayRect(s, 116, 184, 14, sidewalkY - 184, 82);
      fillGrayRect(s, 26, 184, 104, 3, 218);
      fillGrayRect(s, 26, 206, 104, 3, 198);
      fillGrayRect(s, 76, 184, 3, 24, 178);
      for (var qy = 212; qy < sidewalkY; qy += 8) {
        fillGrayRect(s, 26, qy, 6, 4, 212);
        fillGrayRect(s, 124, qy, 6, 4, 114);
      }
      fillGrayRect(s, 102, 142, 16, 28, 108);
      fillGrayRect(s, 102, 142, 5, 28, 200);
      fillGrayRect(s, 100, 140, 20, 3, 234);
      /* Terracotta-copper roof courses with sunlit ridge */
      for (var ry = 0; ry < 15; ry += 1) {
        var rx = 18 + ry * 2;
        var rw = 120 - ry * 4;
        var roofL = 142 + (ry / 14) * 30;
        fillColorRect(s, rx, 182 - ry * 2, rw, 2, ry % 2 === 0 ? copperMark(roofL) : gray(Math.round(roofL - 22)));
        fillGrayRect(s, rx, 182 - ry * 2, 4, 2, 225);
      }
      fillGrayRect(s, 26, 184, 104, 4, 62);
      fillGrayRect(s, 64, 162, 24, 16, 148);
      fillGrayRect(s, 62, 160, 28, 3, 230);
      fillColorRect(s, 70, 166, 12, 10, amberMark(195));
      fillGrayRect(s, 75, 166, 2, 10, 52);
      var cWins = [38, 86];
      for (var cwi = 0; cwi < cWins.length; cwi += 1) {
        var wx = cWins[cwi];
        fillColorRect(s, wx - 4, 190, 4, 14, sageMark(155));
        fillColorRect(s, wx + 20, 190, 4, 14, sageMark(155));
        fillColorRect(s, wx, 190, 20, 14, cwi === 0 ? amberMark(204) : gray(32));
        if (cwi !== 0) {
          fillColorRect(s, wx + 3, 193, 4, 4, slateMark(150));
        }
        fillGrayRect(s, wx + 9, 190, 2, 14, 192);
        fillGrayRect(s, wx, 196, 20, 2, 192);
        fillGrayRect(s, wx - 2, 204, 24, 3, 212);
      }
      fillGrayRect(s, 32, 210, 92, sidewalkY - 210, 98);
      fillColorRect(s, 36, 218, 54, 18, amberMark(162));
      fillGrayRect(s, 40, 228, 46, 2, 58);
      fillGrayRect(s, 42, 224, 8, 4, 68);
      fillGrayRect(s, 54, 224, 6, 4, 80);
      fillGrayRect(s, 64, 224, 10, 4, 60);
      fillGrayRect(s, 98, 214, 20, sidewalkY - 214, 44);
      fillColorRect(s, 102, 216, 12, 6, amberMark(185));
      fillGrayRect(s, 102, 226, 12, 14, 88);
      for (var ax = 32; ax < 94; ax += 6) {
        fillColorRect(s, ax, 208, 6, 8, ((ax - 32) / 6) % 2 === 0 ? gray(225) : copperMark(205));
      }
      fillGrayRect(s, 32, 216, 62, 2, 42);

      /* 2. v0.11.0 Brick Townhouse & Bookshop (x=162..272) */
      fillGrayRect(s, 166, 118, 102, sidewalkY - 118, 126);
      fillGrayRect(s, 166, 118, 5, sidewalkY - 118, 224);
      fillGrayRect(s, 254, 118, 14, sidewalkY - 118, 78);
      for (var by = 118; by < 208; by += 6) {
        var courseCol = ((by / 6) % 3 === 0) ? copperMark(132 + ((by * 5) % 17)) : gray(56);
        fillColorRect(s, 170, by, 86, 1.5, courseCol);
        var shift = ((by / 6) % 2) * 6;
        for (var bx = 170 + shift; bx < 256; bx += 12) {
          fillColorRect(s, bx, by + 2, 2, 3, (bx % 24 === 2) ? copperMark(144) : gray(72));
        }
      }
      fillGrayRect(s, 162, 114, 110, 5, 224);
      fillGrayRect(s, 166, 119, 102, 3, 58);
      fillGrayRect(s, 176, 108, 82, 6, 148);
      fillGrayRect(s, 174, 106, 86, 3, 230);
      fillGrayRect(s, 196, 100, 42, 6, 142);
      fillGrayRect(s, 194, 98, 46, 3, 234);
      fillGrayRect(s, 174, 94, 8, 14, 145);
      fillGrayRect(s, 252, 94, 8, 14, 105);
      fillGrayRect(s, 206, 104, 22, 3, 185);
      for (var fr = 0; fr < 3; fr += 1) {
        var wy = 128 + fr * 26;
        for (var fc = 0; fc < 3; fc += 1) {
          var fx = 176 + fc * 30;
          var lit = (fr + fc) % 3 !== 1;
          fillGrayRect(s, fx - 2, wy - 3, 24, 3, 230);
          fillColorRect(s, fx, wy, 20, 18, lit ? amberMark(185 + ((fr + fc) % 3) * 12) : gray(32));
          if (!lit) {
            fillColorRect(s, fx + 3, wy + 3, 4, 4, slateMark(155));
            fillColorRect(s, fx + 7, wy + 7, 3, 3, slateMark(125));
          }
          fillGrayRect(s, fx + 9, wy, 2, 18, 182);
          fillGrayRect(s, fx, wy + 8, 20, 2, 182);
          fillGrayRect(s, fx - 2, wy + 18, 24, 3, 218);
        }
      }
      fillGrayRect(s, 168, 208, 98, sidewalkY - 208, 74);
      fillColorRect(s, 174, 214, 56, 22, amberMark(162));
      var spineColors = [copperMark(172), sageMark(162), slateMark(162), amberMark(148)];
      for (var shelf = 0; shelf < 2; shelf += 1) {
        fillGrayRect(s, 176, 222 + shelf * 8, 52, 2, 54);
        for (var sp = 0; sp < 10; sp += 1) {
          fillColorRect(s, 178 + sp * 5, 216 + shelf * 8, 3, 6, spineColors[(sp + shelf) % spineColors.length]);
        }
      }
      fillGrayRect(s, 240, 214, 20, sidewalkY - 214, 52);
      fillColorRect(s, 244, 218, 12, 10, amberMark(176));
      for (var bax = 170; bax < 234; bax += 6) {
        fillColorRect(s, bax, 204, 6, 8, ((bax - 170) / 6) % 2 === 0 ? gray(222) : sageMark(185));
      }
      fillGrayRect(s, 170, 212, 64, 2, 42);
      fillGrayRect(s, 268, 190, 16, 2, 215);
      fillGrayRect(s, 270, 192, 14, 10, 196);
      fillGrayRect(s, 230, 232, 8, 10, 165);

      /* Sidewalk sage planter shrub below bookshop sign, clear of streetlamp */
      fillGrayRect(s, 273, 236, 10, sidewalkY - 236, 138);
      fillGrayRect(s, 272, 235, 12, 2, 206);
      fillShadedDiscColors(s, 278, 231, 5.5, 276, 228, gray(208), sageMark(195), sageMark(102));

      /* 3. v0.12.0 Art-Deco Mid-Rise Tower (x=298..414) */
      fillGrayRect(s, 302, 104, 110, sidewalkY - 104, 112);
      for (var pil = 302; pil <= 404; pil += 26) {
        fillGrayRect(s, pil, 104, 8, sidewalkY - 104, 194 - (pil - 302) * 0.45);
        fillGrayRect(s, pil, 104, 2, sidewalkY - 104, 232);
      }
      fillGrayRect(s, 312, 90, 90, 14, 178);
      fillColorRect(s, 312, 88, 90, 2.5, copperMark(190));
      fillGrayRect(s, 326, 76, 62, 14, 164);
      fillGrayRect(s, 324, 74, 66, 2, 232);
      fillGrayRect(s, 342, 62, 30, 12, 186);
      fillColorRect(s, 342, 60, 30, 2.5, copperMark(190));
      fillGrayRect(s, 355, 42, 4, 20, 224);
      /* Rooftop water tank with copper hoops */
      fillGrayRect(s, 386, 74, 10, 10, 152);
      fillColorRect(s, 386, 77, 10, 1.5, copperMark(188));
      fillColorRect(s, 386, 81, 10, 1.5, copperMark(188));
      fillGrayRect(s, 385, 72, 12, 2, 212);
      fillGrayRect(s, 387, 84, 2, 6, 98);
      fillGrayRect(s, 393, 84, 2, 6, 98);
      for (var row = 0; row < 4; row += 1) {
        var ty = 110 + row * 22;
        for (var col = 0; col < 4; col += 1) {
          var tx = 312 + col * 26;
          var tLit = (row * 3 + col) % 3 === 0;
          fillColorRect(s, tx, ty, 16, 16, tLit ? amberMark(196) : gray(32));
          if (!tLit) {
            fillColorRect(s, tx + 2, ty + 2, 4, 4, slateMark(155));
            fillColorRect(s, tx + 6, ty + 6, 3, 3, slateMark(125));
          }
          fillGrayRect(s, tx, ty + 16, 16, 5, 62);
        }
      }
      fillGrayRect(s, 304, 204, 106, sidewalkY - 204, 66);
      fillGrayRect(s, 302, 202, 110, 4, 232);
      fillGrayRect(s, 304, 206, 106, 3, 40);
      fillColorRect(s, 312, 212, 36, 26, amberMark(162));
      fillColorRect(s, 362, 212, 40, 26, amberMark(162));
      fillGrayRect(s, 350, 212, 10, 30, 42);

      /* 3D sphere-shaded sage street tree */
      fillGrayRect(s, 147, 212, 4, sidewalkY - 212, 128);
      fillShadedDiscColors(s, 149, 201, 13, 144, 196, gray(215), sageMark(205), sageMark(105));
      fillShadedDiscColors(s, 142, 206, 7, 139, 203, gray(202), sageMark(188), sageMark(96));

      /* 4. v0.13.0 Active Skyscraper Lower Curtain Wall (x=492..624) */
      fillGrayRect(s, 492, 156, 132, sidewalkY - 156, 94);
      fillGrayRect(s, 492, 156, 4, sidewalkY - 156, 224);
      for (var sr = 0; sr < 3; sr += 1) {
        var sy = 160 + sr * 20;
        fillGrayRect(s, 492, sy - 4, 132, 3, 224);
        for (var sc = 0; sc < 4; sc += 1) {
          var sx = 498 + sc * 32;
          var litRoom = (sr + sc) % 2 === 0;
          fillColorRect(s, sx, sy, 24, 14, litRoom ? amberMark(188) : slateMark(152));
          if (!litRoom) fillGrayRect(s, sx + 3, sy + 2, 4, 4, 34);
          fillGrayRect(s, sx + 12, sy, 2, 14, 86);
        }
      }
      fillGrayRect(s, 492, 220, 132, sidewalkY - 220, 118);
      fillGrayRect(s, 492, 218, 132, 2, 230);
      for (var hx = 498; hx < 620; hx += 16) fillGrayRect(s, hx, 220, 2, 22, 62);
      fillGrayRect(s, 634, 38, 3, sidewalkY - 38, 234);
      fillGrayRect(s, 644, 38, 3, sidewalkY - 38, 185);
      for (var my = 44; my < sidewalkY; my += 10) fillGrayRect(s, 636, my, 9, 2, 200);

      /* 5. v0.14.0 Concrete Core, Rebar & Shaded Timber/Pipes (x=676..804) */
      fillGrayRect(s, 676, 232, 128, sidewalkY - 232, 118);
      fillGrayRect(s, 676, 230, 128, 3, 226);
      for (var rb = 682; rb <= 714; rb += 8) fillGrayRect(s, rb, 218, 2, 12, 198);
      fillGrayRect(s, 682, 224, 22, 4, 164);
      fillGrayRect(s, 684, 220, 18, 4, 208);

      /* 6. future Low-Density Atmospheric Twin Spires with blueprint slate edges (x=830..938) */
      for (var syf = 92; syf < sidewalkY; syf += 1) {
        fillGrayRect(s, 836, syf, 40, 1, 44 + ((sidewalkY - syf) / 150) * 58);
      }
      for (var syf2 = 58; syf2 < sidewalkY; syf2 += 1) {
        fillGrayRect(s, 888, syf2, 44, 1, 42 + ((sidewalkY - syf2) / 184) * 60);
      }
      fillGrayRect(s, 844, 78, 24, 14, 74);
      fillGrayRect(s, 898, 44, 24, 14, 74);
      fillGrayRect(s, 908, 28, 3, 16, 150);
      fillColorRect(s, 835, 92, 2.2, sidewalkY - 92, slateMark(152));
      fillColorRect(s, 875, 92, 2, sidewalkY - 92, slateMark(132));
      fillColorRect(s, 887, 58, 2.2, sidewalkY - 58, slateMark(152));
      fillColorRect(s, 931, 58, 2, sidewalkY - 58, slateMark(132));
      fillColorRect(s, 876, 136, 12, 8, slateMark(152));
      for (var gl = 70; gl < sidewalkY; gl += 14) {
        if (gl >= 92) fillGrayRect(s, 836, gl, 40, 1, 138);
        fillGrayRect(s, 888, gl, 44, 1, 138);
      }

      return screenBufferToHalftone(src, W, H, 1.75, palette, 43, { edgeThreshold: 0.34, jitter: 0.08 });
    }

    function rebake() {
      var nextPalette = readPalette();
      var nextKey = paletteKey(nextPalette);
      if (hasBaked && nextKey === bakedKey) return;
      palette = nextPalette;
      bakedKey = nextKey;
      hasBaked = true;
      plates.skyline = bakeSkylinePlate();
      plates.pit = bakePitPlate();
      plates.coupe = bakeVehiclePlate('coupe', palette, 301);
      plates.sedan = bakeVehiclePlate('sedan', palette, 311);
      plates.van = bakeVehiclePlate('van', palette, 321);
      plates.dozer = bakeBulldozerPlate(palette);
      plates.dog = [0, 1, 2, 3].map(function (i) { return bakeDogPlate(palette, i); });
      plates.cycle = [0, 1, 2, 3].map(function (i) { return bakeCyclistPlate(palette, i); });

      plates.walkCiv = bakeBank(8, function (i) { return { pose: 'walk', phase: (i / 8) * Math.PI * 2, coat: 'amber', pants: 'slate', hat: 'scarf' }; }, 400);
      plates.walkCopper = bakeBank(8, function (i) { return { pose: 'walk', phase: (i / 8) * Math.PI * 2, coat: 'copper', pants: 'slate', hat: 'scarf' }; }, 410);
      plates.walkBag = bakeBank(8, function (i) { return { pose: 'bag', phase: (i / 8) * Math.PI * 2, coat: 'sage', pants: 'mono', hat: 'scarf' }; }, 420);
      plates.dogWalk = bakeBank(8, function (i) { return { pose: 'dogwalk', phase: (i / 8) * Math.PI * 2, coat: 'slate', pants: 'mono', hat: 'cap' }; }, 440);
      plates.browse = bakeBank(2, function () { return { pose: 'browse', coat: 'amber', pants: 'slate', hat: 'scarf' }; }, 460);
      plates.walkPit = bakeBank(8, function (i) { return { pose: 'walk', phase: (i / 8) * Math.PI * 2, coat: 'slate', pants: 'mono', hat: 'beanie' }; }, 470);
      plates.climbPit = bakeBank(6, function (i) { return { pose: 'climb', phase: (i / 6) * Math.PI * 2, coat: 'slate', pants: 'mono', hat: 'beanie' }; }, 476);
      plates.flail = bakeBank(4, function (i) { return { pose: 'flail', phase: (i / 4) * Math.PI * 2, coat: 'slate', pants: 'mono', hat: 'beanie' }; }, 580);
      plates.walkPit2 = bakeBank(8, function (i) { return { pose: 'walk', phase: (i / 8) * Math.PI * 2, coat: 'sage', pants: 'slate', hat: 'cap' }; }, 490);
      plates.climbPit2 = bakeBank(6, function (i) { return { pose: 'climb', phase: (i / 6) * Math.PI * 2, coat: 'sage', pants: 'slate', hat: 'cap' }; }, 496);
      plates.flail2 = bakeBank(4, function (i) { return { pose: 'flail', phase: (i / 4) * Math.PI * 2, coat: 'sage', pants: 'slate', hat: 'cap' }; }, 590);
      plates.climb = bakeBank(6, function (i) { return { pose: 'climb', phase: (i / 6) * Math.PI * 2, coat: 'amber', pants: 'slate', hardHat: true }; }, 480);
      plates.hammer = bakeBank(8, function (i) { return { pose: 'hammer', phase: (i / 8) * Math.PI * 2, coat: 'amber', pants: 'slate', hardHat: true }; }, 500);
      plates.weld = bakeBank(4, function (i) { return { pose: 'weld', phase: (i / 4) * Math.PI * 2, coat: 'amber', pants: 'slate', hardHat: true }; }, 520);
      plates.carryBeam = bakeBank(6, function (i) { return { pose: 'carryBeam', phase: (i / 6) * Math.PI * 2, coat: 'amber', pants: 'slate', hardHat: true }; }, 540);
      plates.shovel = bakeBank(6, function (i) { return { pose: 'shovel', phase: (i / 6) * Math.PI * 2, coat: 'amber', pants: 'slate', hardHat: true }; }, 560);
      plates.survey = bakeBank(4, function (i) { return { pose: 'survey', phase: (i / 4) * Math.PI * 2, coat: 'slate', pants: 'mono', hat: 'cap' }; }, 600);
      plates.surveyBp = bakeBank(4, function (i) { return { pose: 'surveyBp', phase: (i / 4) * Math.PI * 2, coat: 'slate', pants: 'mono', hardHat: true }; }, 620);
      plates.cafe = bakeBank(4, function (i) { return { pose: 'cafe', phase: (i / 4) * Math.PI * 2, coat: 'slate', pants: 'mono' }; }, 640);
      plates.walkArch = bakeBank(8, function (i) { return { pose: 'walk', phase: (i / 8) * Math.PI * 2, coat: 'slate', pants: 'mono', hardHat: true }; }, 660);
    }

    function drawSprite(bank, frameIdx, x, footY, dir, drawH) {
      var h = drawH || 33;
      var w = h;
      var sprite = bank && bank[frameIdx % bank.length];
      ctx.save();
      ctx.translate(x, footY);
      if (dir < 0) ctx.scale(-1, 1);
      if (sprite) {
        var footPad = (5 / 48) * h;
        ctx.drawImage(sprite, -w * 0.5, -h + footPad, w, h);
      } else {
        /* Fallback silhouette for stubbed test contexts without getImageData */
        ctx.fillStyle = palette.inkStrong;
        ctx.fillRect(-3, -20, 6, 20);
        ctx.fillStyle = palette.accent;
        ctx.fillRect(-4, -22, 8, 2);
      }
      ctx.restore();
    }

    function emitPitDust(cx) {
      for (var i = 0; i < 10; i += 1) {
        dust.push({
          x: cx + (Math.random() - 0.5) * 26,
          y: sidewalkY - 1,
          vx: (Math.random() - 0.5) * 34,
          vy: -26 - Math.random() * 28,
          life: 0.55 + Math.random() * 0.25,
          max: 0.8,
        });
      }
    }

    function resize() {
      if (!canvas) return;
      dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = Math.round(W * dpr);
      canvas.height = Math.round(H * dpr);
    }

    function selectMilestone(rawId, manual, syncHash) {
      var id = legacyHash[rawId] || rawId;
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
      if (hudPhase) hudPhase.textContent = phaseById[id] || STATUS_PHASE[status] || 'construction site active';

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
        birds[bi].x += birds[bi].speed * dt;
        if (birds[bi].x > 460) birds[bi].x = 12;
      }

      /* Dripping water dot from broken pipe under stairs on left shoring wall */
      if (Math.random() < dt * 1.4) {
        drips.push({ x: pitLeft + 15, y: sidewalkY + 45, vy: 28, life: 0.7 });
      }
      for (var dr = drips.length - 1; dr >= 0; dr -= 1) {
        drips[dr].y += drips[dr].vy * dt;
        drips[dr].vy += 120 * dt;
        drips[dr].life -= dt;
        if (drips[dr].y >= pitBottom - 2 || drips[dr].life <= 0) drips.splice(dr, 1);
      }

      /* Unified car-following and spawn-clearance update across cars and cyclist */
      var roadEntries = [
        { item: cars[0], isCar: true },
        { item: cars[1], isCar: true },
        { item: cars[2], isCar: true },
        { item: cyclist, isCar: false },
      ];
      function roadEntityBounds(entry) {
        var it = entry.item;
        if (entry.isCar) {
          var bw = it.kind === 'van' ? 50 : (it.kind === 'sedan' ? 44 : 38);
          return { left: it.x, right: it.x + bw, width: bw, active: it.state === 'drive' };
        }
        return { left: it.x - 12, right: it.x + 12, width: 24, active: it.state === 'ride' };
      }

      var activeRoad = [];
      for (var re = 0; re < roadEntries.length; re += 1) {
        var rb = roadEntityBounds(roadEntries[re]);
        if (rb.active) activeRoad.push({ entry: roadEntries[re], left: rb.left, right: rb.right, width: rb.width });
      }
      activeRoad.sort(function (a, b) { return b.left - a.left; });

      var aheadLeft = Infinity;
      for (var ai = 0; ai < activeRoad.length; ai += 1) {
        var ar = activeRoad[ai];
        var item = ar.entry.item;
        var dx = item.speed * dt;
        if (aheadLeft < Infinity) {
          dx = Math.max(0, Math.min(dx, aheadLeft - MIN_ROAD_GAP - ar.right));
        }
        item.x += dx;
        if (ar.entry.isCar) {
          item.wheelPh += dx * 0.28;
          if (item.x + ar.width * 0.6 > pitLeft + 6) {
            item.state = 'falling';
            item.vy = 24;
            emitPitDust(pitLeft + 24);
          } else {
            aheadLeft = item.x;
          }
        } else {
          item.phase += dx * 0.24;
          if (item.x > pitLeft + 6) {
            item.state = 'falling';
            item.vy = 28;
            emitPitDust(pitLeft + 22);
          } else {
            aheadLeft = item.x - 12;
          }
        }
      }

      for (var re2 = 0; re2 < roadEntries.length; re2 += 1) {
        var ent = roadEntries[re2];
        var obj = ent.item;
        if (obj.state === 'falling') {
          obj.x += (ent.isCar ? 12 : 16) * dt;
          obj.vy += (ent.isCar ? 280 : 260) * dt;
          obj.yOff += obj.vy * dt;
          obj.angle = Math.min(ent.isCar ? 1.18 : 1.1, obj.angle + dt * (ent.isCar ? 3.4 : 3.8));
          if (ent.isCar) obj.wheelPh += dt * 14;
          if (obj.yOff > (ent.isCar ? 74 : 76)) {
            obj.state = 'wait';
            obj.wait = ent.isCar ? 0.65 : 1.6;
          }
        } else if (obj.state === 'wait') {
          obj.wait -= dt;
          if (obj.wait <= 0) {
            var entBounds = roadEntityBounds(ent);
            var spawnRight = obj.startX + entBounds.width * (ent.isCar ? 1 : 0.5);
            var clear = true;
            for (var ck = 0; ck < roadEntries.length; ck += 1) {
              if (roadEntries[ck] === ent) continue;
              var ob = roadEntityBounds(roadEntries[ck]);
              if (ob.active && ob.left < spawnRight + MIN_SPAWN_GAP) { clear = false; break; }
            }
            if (clear) {
              obj.x = obj.startX;
              obj.yOff = 0;
              obj.vy = 0;
              obj.angle = 0;
              obj.state = ent.isCar ? 'drive' : 'ride';
            }
          }
        }
      }

      for (var wi = 0; wi < civilians.length; wi += 1) {
        var cv = civilians[wi];
        if (cv.speed <= 0) { cv.phase += dt * 1.4; continue; }
        if (cv.bank === 'walkCiv' && cv.pauseTimer !== undefined && cv.pauseTimer > 0) {
          cv.pauseTimer -= dt;
          cv.moving = false;
          cv.phase += dt * 1.5;
          continue;
        }
        cv.moving = true;
        cv.x += cv.dir * cv.speed * dt;
        cv.phase += cv.speed * dt * 0.34;
        if (cv.pauseTimer !== undefined && Math.abs(cv.x - 202) < 1.0 && Math.random() < dt * 2.2) {
          cv.pauseTimer = 1.8;
        }
        if (cv.x >= cv.maxX) { cv.x = cv.maxX; cv.dir = -1; }
        if (cv.x <= cv.minX) { cv.x = cv.minX; cv.dir = 1; }
      }

      for (var pwi = 0; pwi < pitWalkers.length; pwi += 1) {
        var pw = pitWalkers[pwi];
        if (pw.state === 'walk') {
          pw.x += pw.dir * pw.speed * dt;
          pw.phase += pw.speed * dt * 0.36;
          if (pw.dir > 0 && pw.x >= pitLeft + 8) {
            pw.state = 'pitFall';
            pw.vy = 18;
            emitPitDust(pitLeft + 24);
          } else if (pw.dir < 0 && pw.x <= 324) {
            pw.x = 324;
            pw.dir = 1;
          }
        } else if (pw.state === 'pitFall') {
          pw.x = Math.min(pitRight - 14, pw.x + 18 * dt);
          pw.vy += 240 * dt;
          pw.y += pw.vy * dt;
          pw.phase += dt * 6;
          if (pw.y >= pitBottom + 32) {
            pw.state = 'pitWait';
            pw.wait = 0.55;
          }
        } else if (pw.state === 'pitWait') {
          pw.wait -= dt;
          if (pw.wait <= 0) {
            var stairBusy = false;
            for (var oj = 0; oj < pitWalkers.length; oj += 1) {
              if (oj !== pwi && pitWalkers[oj].state === 'pitClimb' && pitWalkers[oj].u < 0.35) {
                stairBusy = true;
                break;
              }
            }
            if (!stairBusy) {
              pw.state = 'pitClimb';
              pw.u = 0;
              pw.dir = -1;
              pw.x = pitStairs[0][0];
              pw.y = pitStairs[0][1];
            }
          }
        } else if (pw.state === 'pitClimb') {
          pw.u += (22 / pitStairLen) * dt;
          if (pw.u >= 1) {
            pw.u = 1;
            pw.x = pitStairs[1][0];
            pw.y = sidewalkY;
            pw.dir = -1;
            pw.state = 'walk';
          } else {
            var sPt = samplePolyline(pitStairs, pw.u);
            pw.x = sPt.x;
            pw.y = sPt.y;
            pw.phase = sPt.dist * 0.42;
          }
        }
      }

      for (var cl = 0; cl < climbers.length; cl += 1) {
        var cm = climbers[cl];
        cm.u += cm.dir * cm.speed * dt;
        if (cm.u >= 1) { cm.u = 1; cm.dir = -1; }
        if (cm.u <= 0) { cm.u = 0; cm.dir = 1; }
      }

      beamTeam.x += beamTeam.dir * beamTeam.speed * dt;
      beamTeam.phase += beamTeam.speed * dt * 0.34;
      if (beamTeam.x >= beamTeam.maxX) { beamTeam.x = beamTeam.maxX; beamTeam.dir = -1; }
      if (beamTeam.x <= beamTeam.minX) { beamTeam.x = beamTeam.minX; beamTeam.dir = 1; }

      dozer.x += dozer.dir * dozer.speed * dt;
      if (dozer.x >= dozer.maxX) { dozer.x = dozer.maxX; dozer.dir = -1; }
      else if (dozer.x <= dozer.minX) { dozer.x = dozer.minX; dozer.dir = 1; }
      var pushing = dozer.dir > 0 && dozer.x > 694;
      dozer.dirtPush += ((pushing ? 1 : 0) - dozer.dirtPush) * Math.min(1, dt * 4);
      if (pushing && Math.random() < dt * 14) {
        dust.push({ x: dozer.x + 61, y: sidewalkY - 3 - Math.random() * 4, vx: 10 + Math.random() * 18, vy: -16 - Math.random() * 18, life: 0.45 + Math.random() * 0.25, max: 0.7 });
      }
      dozer.smokeT += dt;
      if (dozer.smokeT > (dozer.dir > 0 ? 0.3 : 0.65)) {
        dozer.smokeT = 0;
        smoke.push({ x: dozer.x + 35, y: sidewalkY - 32, vx: -6 - Math.random() * 6, vy: -14 - Math.random() * 8, life: 1.0, max: 1.0, size: 3.5 });
      }

      if (architect.pauseTimer > 0) {
        architect.pauseTimer -= dt;
        architect.moving = false;
        architect.phase += dt * 1.4;
      } else {
        architect.moving = true;
        architect.x += architect.dir * architect.speed * dt;
        architect.phase += architect.speed * dt * 0.38;
        if (architect.x >= architect.maxX) { architect.x = architect.maxX; architect.dir = -1; architect.pauseTimer = 2.0; }
        else if (architect.x <= architect.minX) { architect.x = architect.minX; architect.dir = 1; architect.pauseTimer = 2.0; }
      }

      var hCyc = ((time * 0.9) % 1 + 1) % 1;
      if (hCyc >= 0.72 && hCyc <= 0.84 && Math.random() < dt * 34) {
        sparks.push({ x: 582.5, y: 85.5, vx: (Math.random() - 0.5) * 46, vy: -18 - Math.random() * 24, life: 0.34, max: 0.34, hot: Math.random() < 0.55 });
      }
      if (Math.random() < dt * 18) {
        sparks.push({ x: 585, y: 116, vx: (Math.random() - 0.7) * 48, vy: -14 - Math.random() * 24, life: 0.44 + Math.random() * 0.28, max: 0.72, hot: Math.random() < 0.55 });
      }
      for (var si = sparks.length - 1; si >= 0; si -= 1) {
        sparks[si].x += sparks[si].vx * dt;
        sparks[si].y += sparks[si].vy * dt;
        sparks[si].vy += 125 * dt;
        sparks[si].life -= dt;
        if (sparks[si].life <= 0) sparks.splice(si, 1);
      }

      if (Math.sin(time * 3.1) > 0.72 && Math.random() < dt * 10) {
        dust.push({ x: 774, y: sidewalkY - 9, vx: -18 - Math.random() * 14, vy: -24 - Math.random() * 12, life: 0.46, max: 0.46 });
      }
      for (var di = dust.length - 1; di >= 0; di -= 1) {
        dust[di].x += dust[di].vx * dt;
        dust[di].y += dust[di].vy * dt;
        dust[di].vy += 90 * dt;
        dust[di].life -= dt;
        if (dust[di].life <= 0) dust.splice(di, 1);
      }

      if (Math.random() < dt * 3.0) {
        smoke.push({ x: 110 + (Math.random() - 0.5) * 4, y: 138, vx: 8 + Math.random() * 6, vy: -12 - Math.random() * 6, life: 1.6, max: 1.6, size: 4 });
      }
      for (var sm = smoke.length - 1; sm >= 0; sm -= 1) {
        smoke[sm].x += smoke[sm].vx * dt;
        smoke[sm].y += smoke[sm].vy * dt;
        smoke[sm].life -= dt;
        if (smoke[sm].life <= 0) smoke.splice(sm, 1);
      }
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
      var sx = 492;
      var sw = 132;
      var bot = 156;
      var top = 66;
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
      /* Crisp diagonal steel X-bracing in lower-left bay */
      ctx.strokeStyle = palette.inkMuted;
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      ctx.moveTo(sx + 2, 126);
      ctx.lineTo(sx + 32, 155);
      ctx.moveTo(sx + 32, 126);
      ctx.lineTo(sx + 2, 155);
      ctx.stroke();

      /* Exterior ladder */
      ctx.strokeStyle = palette.inkMuted;
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(617, 156);
      ctx.lineTo(617, sidewalkY);
      ctx.moveTo(623, 156);
      ctx.lineTo(623, sidewalkY);
      for (var ry = 164; ry < sidewalkY; ry += 8) {
        ctx.moveTo(617, ry);
        ctx.lineTo(623, ry);
      }
      ctx.stroke();

      drawStairway(towerStairs);

      /* Workbench with muted ochre worktop, dark legs, and riveted copper block */
      ctx.fillStyle = palette.inkMuted;
      ctx.fillRect(579, 91.5, 3, 4.5);
      ctx.fillRect(594, 91.5, 3, 4.5);
      ctx.fillStyle = palette.ochre;
      ctx.fillRect(577, 88, 22, 3.5);
      ctx.strokeStyle = palette.inkStrong;
      ctx.lineWidth = 0.7;
      ctx.strokeRect(577, 88, 22, 3.5);
      ctx.fillStyle = palette.accent;
      ctx.fillRect(580, 85.5, 5, 2.6);

      /* Bolted steel gusset plate with crisp border and copper weld point */
      ctx.fillStyle = palette.inkMuted;
      ctx.fillRect(584, 111, 6.5, 10);
      ctx.strokeStyle = palette.inkStrong;
      ctx.lineWidth = 0.8;
      ctx.strokeRect(584, 111, 6.5, 10);
      ctx.fillStyle = palette.accent;
      ctx.fillRect(584.5, 115, 2.4, 2.4);

      /* Tower crane jib */
      var mastX = 640;
      var jibY = 38;
      var jibL = 486;
      var jibR = 670;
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
      ctx.fillRect(624, 42, 18, 12);
      ctx.strokeStyle = palette.inkStrong;
      ctx.lineWidth = 1.2;
      ctx.strokeRect(624, 42, 18, 12);
      strokeDisc(ctx, 632, 47, 2.2, palette.inkStrong);
      ctx.fillStyle = palette.accent;
      ctx.fillRect(629, 44, 6, 1.8);
      ctx.fillStyle = palette.inkMuted;
      ctx.fillRect(jibR - 18, jibY + 1, 16, 10);
      ctx.strokeStyle = palette.inkStrong;
      ctx.lineWidth = 1.0;
      ctx.strokeRect(jibR - 18, jibY + 1, 16, 10);

      var trolleyX = 562 + Math.sin(time * 0.62) * 34;
      var beamY = jibY + 13 + Math.sin(time * 0.9) * 4;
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
      ctx.strokeRect(682, 110, 116, 120);
      ctx.restore();

      ctx.strokeStyle = palette.inkStrong;
      ctx.lineWidth = 1.2;
      ctx.globalAlpha = selected ? 0.9 : 0.58;
      for (var c = 0; c <= 3; c += 1) {
        var cx = 718 + c * 26;
        ctx.beginPath();
        ctx.moveTo(cx, 232);
        ctx.lineTo(cx, 152);
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.moveTo(718, 193);
      ctx.lineTo(796, 193);
      ctx.moveTo(718, 152);
      ctx.lineTo(796, 152);
      ctx.stroke();
      ctx.globalAlpha = 1;

      drawStairway(scaffoldStairs);

      /* Staggered halftone dirt mound centered at x=774 (748..798) */
      var shift = dozer.dirtPush * 3.5;
      var leftX = 748 + shift * 0.4;
      var rightX = 798;
      var peakX = 774 + shift * 0.25;
      var peakH = 19 + dozer.dirtPush * 3;
      var pitch = 2.0;
      for (var row = 0; row * pitch < peakH; row += 1) {
        var dy = row * pitch;
        var y = sidewalkY - dy - 1.5;
        var frac = dy / peakH;
        var spanL = leftX + (peakX - leftX) * frac;
        var spanR = rightX - (rightX - peakX) * frac;
        var rowShift = (row % 2 === 1) ? pitch * 0.5 : 0;
        for (var x = spanL + rowShift; x <= spanR; x += pitch) {
          var n = hash2(Math.round(x), row, 73);
          var isPebble = n > 0.45;
          if (isPebble) {
            ctx.fillStyle = n > 0.72 ? palette.amber : palette.ochre;
            ctx.globalAlpha = palette.isLight ? 0.62 : 0.52;
          } else {
            ctx.fillStyle = palette.inkMuted;
            ctx.globalAlpha = Math.max(0.28, 0.72 - frac * 0.28);
          }
          var sz = isPebble ? 1.8 : 1.45;
          ctx.fillRect(x - sz * 0.5, y - sz * 0.5, sz, sz);
        }
      }
      ctx.globalAlpha = 1;
    }

    function drawBulldozerLive() {
      var bx = dozer.x;
      var by = sidewalkY;
      if (plates.dozer) {
        ctx.drawImage(plates.dozer, bx, by - 36, 68, 36);
      } else {
        ctx.fillStyle = palette.inkStrong;
        ctx.fillRect(bx + 4, by - 22, 48, 22);
      }
      /* Live animated caterpillar track cleats */
      var cleatPhase = ((bx * 0.7) % 6 + 6) % 6;
      ctx.fillStyle = palette.accent;
      for (var cl = cleatPhase; cl < 35; cl += 6) {
        ctx.fillRect(bx + 4 + cl, by - 11, 2.2, 1.5);
        ctx.fillRect(bx + 4 + cl, by - 2, 2.2, 1.5);
      }
    }

    function drawCarLive(car) {
      if (car.state === 'wait') return;
      var plate = plates[car.kind];
      var w = car.kind === 'van' ? 50 : (car.kind === 'sedan' ? 44 : 38);
      var h = car.kind === 'van' ? 23 : 20;
      var bounce = car.state === 'drive' ? Math.sin(car.wheelPh * 2) * 0.4 : 0;
      var cx = car.x + w * 0.5;
      var cy = roadY - h * 0.5 - 2 + car.yOff + bounce;

      ctx.save();
      if (typeof ctx.translate === 'function') {
        ctx.translate(cx, cy);
        if (car.angle && typeof ctx.rotate === 'function') ctx.rotate(car.angle);
        ctx.translate(-cx, -cy);
      }
      if (plate) {
        ctx.drawImage(plate, car.x, cy - h * 0.5, w, h);
      } else {
        ctx.fillStyle = palette.inkStrong;
        ctx.fillRect(car.x, cy - 5, w, 10);
      }
      var wheels = [car.x + 10, car.x + w - 10];
      for (var i = 0; i < wheels.length; i += 1) {
        strokeDisc(ctx, wheels[i], cy + h * 0.5 - 3, 3.2, palette.inkStrong);
        strokeDisc(ctx, wheels[i], cy + h * 0.5 - 3, 1.4, palette.bg);
        var sx = Math.cos(car.wheelPh) * 2.2;
        var sy = Math.sin(car.wheelPh) * 2.2;
        ctx.strokeStyle = palette.inkStrong;
        ctx.lineWidth = 0.8;
        ctx.beginPath();
        ctx.moveTo(wheels[i] - sx, cy + h * 0.5 - 3 - sy);
        ctx.lineTo(wheels[i] + sx, cy + h * 0.5 - 3 + sy);
        ctx.stroke();
      }
      ctx.restore();
    }

    function drawCyclistLive() {
      if (cyclist.state === 'wait') return;
      var x = cyclist.x;
      var by = 257 + cyclist.yOff;
      ctx.save();
      if (cyclist.angle && typeof ctx.translate === 'function' && typeof ctx.rotate === 'function') {
        ctx.translate(x, by - 12);
        ctx.rotate(cyclist.angle);
        ctx.translate(-x, -(by - 12));
      }
      var fIdx = Math.floor((cyclist.phase / (Math.PI * 2)) * 4 + 40) % 4;
      if (plates.cycle && plates.cycle[fIdx]) {
        ctx.drawImage(plates.cycle[fIdx], x - 16, by - 32, 32, 32);
      } else {
        ctx.fillStyle = palette.inkStrong;
        ctx.fillRect(x - 6, by - 16, 12, 16);
      }
      ctx.strokeStyle = palette.inkStrong;
      ctx.lineWidth = 1.2;
      for (var i = 0; i < 2; i += 1) {
        var wx = i === 0 ? x - 9 : x + 9;
        ctx.beginPath();
        if (typeof ctx.arc === 'function') ctx.arc(wx, by - 4.5, 4.5, 0, Math.PI * 2);
        else ctx.strokeRect(wx - 4, by - 8, 8, 8);
        ctx.stroke();
      }
      ctx.restore();
    }

    function drawDogLive(ownerX, ownerDir, phase) {
      var dx = ownerX + ownerDir * 19;
      var dy = sidewalkY;
      ctx.save();
      ctx.strokeStyle = palette.inkMuted;
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      ctx.moveTo(ownerX + ownerDir * 4.5, dy - 13);
      ctx.lineTo(dx + ownerDir * 4.5, dy - 7.5);
      ctx.stroke();
      ctx.translate(dx, dy);
      if (ownerDir < 0) ctx.scale(-1, 1);
      var fIdx = Math.floor((phase / (Math.PI * 2)) * 4 + 40) % 4;
      if (plates.dog && plates.dog[fIdx]) {
        ctx.drawImage(plates.dog[fIdx], -10, -13, 20, 13);
      } else {
        ctx.fillStyle = palette.inkStrong;
        ctx.fillRect(-5, -6, 10, 6);
      }
      ctx.restore();
    }

    function drawDynamicTownDetails() {
      ctx.strokeStyle = palette.inkStrong;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(286, sidewalkY);
      ctx.lineTo(286, 196);
      ctx.lineTo(292, 194);
      ctx.stroke();
      /* Warm muted amber streetlamp halo */
      ctx.globalAlpha = 0.22 + 0.06 * Math.sin(time * 2.1);
      strokeDisc(ctx, 292, 197, 7, palette.amber);
      ctx.globalAlpha = 1;
      strokeDisc(ctx, 292, 197, 2.0, palette.inkStrong);

      ctx.strokeStyle = palette.inkStrong;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(354, sidewalkY);
      ctx.lineTo(354, 220);
      ctx.moveTo(344, 233);
      ctx.lineTo(364, 233);
      ctx.stroke();
      ctx.fillStyle = palette.inkStrong;
      ctx.fillRect(341, 217, 26, 3.5);

      ctx.globalAlpha = 0.35 + 0.6 * Math.abs(Math.sin(time * 2.2));
      strokeDisc(ctx, 357, 40, 3.2, palette.accent);
      ctx.globalAlpha = 1;

      ctx.fillStyle = palette.bg;
      ctx.fillRect(540, 218, 34, sidewalkY - 218);
      ctx.strokeStyle = palette.inkStrong;
      ctx.lineWidth = 1.3;
      ctx.strokeRect(540, 218, 34, sidewalkY - 218);
    }

    function drawTripod(tx) {
      ctx.strokeStyle = palette.inkMuted;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(tx, sidewalkY - 17);
      ctx.lineTo(tx - 6, sidewalkY);
      ctx.moveTo(tx, sidewalkY - 17);
      ctx.lineTo(tx + 6, sidewalkY);
      ctx.moveTo(tx, sidewalkY - 17);
      ctx.lineTo(tx, sidewalkY);
      ctx.stroke();
      ctx.fillStyle = palette.inkStrong;
      ctx.fillRect(tx - 3.5, sidewalkY - 20, 7, 3.5);
      ctx.fillStyle = palette.accent;
      ctx.fillRect(tx + 2, sidewalkY - 19.5, 1.8, 2.5);
    }

    function render() {
      if (!ctx) return;
      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.fillStyle = palette.bg;
      ctx.fillRect(0, 0, W, H);

      ctx.fillStyle = palette.outline;
      for (var gx = 16; gx < W - 16; gx += 16) ctx.fillRect(gx, 14, 2, 1);

      ctx.fillStyle = palette.inkStrong;
      for (var mi = 0; mi < skyMotes.length; mi += 1) {
        var mt = skyMotes[mi];
        ctx.globalAlpha = 0.14 + 0.18 * Math.abs(Math.sin(time * 0.9 + mt.phase));
        ctx.fillRect(mt.x, mt.y, mt.size, mt.size);
      }
      ctx.globalAlpha = 1;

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

      if (plates.skyline) ctx.drawImage(plates.skyline, 0, 0, W, H);

      drawDynamicTownDetails();
      drawSteelFrameAndCrane(activeId === legacyHash.active);
      drawScaffoldAndDirtMound(activeId === legacyHash.planned);

      if (activeId === legacyHash.future) {
        var scanY = sidewalkY - 10 - ((time * 32) % 180);
        ctx.fillStyle = palette.accent;
        ctx.globalAlpha = 0.58;
        ctx.fillRect(832, scanY, 102, 1.5);
        ctx.globalAlpha = 1;
      }

      for (var sm = 0; sm < smoke.length; sm += 1) {
        ctx.fillStyle = palette.inkMuted;
        ctx.globalAlpha = Math.max(0, smoke[sm].life / smoke[sm].max) * 0.45;
        var sz = smoke[sm].size || 4;
        ctx.fillRect(smoke[sm].x, smoke[sm].y, sz, sz * 0.75);
      }
      ctx.globalAlpha = 1;

      /* Sidewalk & road cut open at beveled pit (x=428..482) */
      ctx.fillStyle = palette.outline;
      ctx.fillRect(16, sidewalkY, pitLeft - 16, 1.5);
      ctx.fillRect(pitRight, sidewalkY, W - 16 - pitRight, 1.5);
      ctx.fillRect(16, roadY + 1, pitLeft - 16, 1.2);
      ctx.fillStyle = palette.inkMuted;
      ctx.globalAlpha = 0.28;
      for (var rx = 24; rx < pitLeft - 14; rx += 18) ctx.fillRect(rx, roadY - 7, 9, 1);
      ctx.globalAlpha = 1;

      /* Recessed subterranean pit chasm backdrop (dark abyss or stepped parchment shadow) */
      if (palette.isLight) {
        ctx.fillStyle = palette.bg;
        ctx.fillRect(pitLeft, sidewalkY, pitRight - pitLeft, pitBottom - sidewalkY);
        ctx.fillStyle = palette.inkStrong;
        ctx.globalAlpha = 0.09;
        ctx.fillRect(pitLeft, sidewalkY, pitRight - pitLeft, 17);
        ctx.globalAlpha = 0.15;
        ctx.fillRect(pitLeft, sidewalkY + 17, pitRight - pitLeft, 17);
        ctx.globalAlpha = 0.22;
        ctx.fillRect(pitLeft, sidewalkY + 34, pitRight - pitLeft, pitBottom - sidewalkY - 34);
        ctx.globalAlpha = 1;
      } else {
        ctx.fillStyle = palette.bgPage;
        ctx.fillRect(pitLeft, sidewalkY, pitRight - pitLeft, pitBottom - sidewalkY);
      }
      if (plates.pit && plates.pit.plate) {
        ctx.drawImage(plates.pit.plate, plates.pit.offX, plates.pit.offY, plates.pit.w, plates.pit.h);
      }

      /* Crisp architectural steel pit stairs matching v0.13.0/v0.14.0 stairways */
      ctx.strokeStyle = palette.inkStrong;
      ctx.lineWidth = 2.0;
      ctx.beginPath();
      ctx.moveTo(470, 294);
      ctx.lineTo(430, 242);
      ctx.stroke();

      ctx.strokeStyle = palette.inkMuted;
      ctx.lineWidth = 1.0;
      ctx.beginPath();
      ctx.moveTo(472.2, 295.2);
      ctx.lineTo(432.2, 243.2);
      ctx.stroke();

      for (var ptIdx = 0; ptIdx < 9; ptIdx += 1) {
        var ptFrac = ptIdx / 8;
        var trX = 430 + (468 - 430) * ptFrac;
        var trY = 244 + (292 - 244) * ptFrac;
        ctx.fillStyle = palette.inkStrong;
        ctx.fillRect(trX, trY, 7, 1.6);
        ctx.fillStyle = palette.inkMuted;
        ctx.fillRect(trX, trY + 1.6, 1.0, 3.0);
      }

      ctx.strokeStyle = palette.inkMuted;
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(430, 232);
      ctx.lineTo(470, 284);
      ctx.stroke();

      ctx.lineWidth = 1.0;
      ctx.beginPath();
      for (var stIdx = 0; stIdx < 4; stIdx += 1) {
        var stFrac = stIdx / 3;
        var spX = 430 + (470 - 430) * stFrac;
        var spTopY = 232 + (284 - 232) * stFrac;
        ctx.moveTo(spX, spTopY);
        ctx.lineTo(spX, spTopY + 10);
      }
      ctx.stroke();
      ctx.fillStyle = palette.accent;
      ctx.fillRect(428.8, 231, 2.5, 2.0);

      /* Blinking amber/copper beacon on sawhorse beside pit */
      if (Math.sin(time * 6) > 0) {
        strokeDisc(ctx, pitLeft - 13, sidewalkY - 12, 2.2, Math.sin(time * 3) > 0 ? palette.amber : palette.accent);
      }

      /* Peaceful townspeople (anatomical muted-color halftone sprites) */
      for (var ci = 0; ci < civilians.length; ci += 1) {
        var cv = civilians[ci];
        var bank = plates[cv.bank];
        var fIdx = cv.moving === false && cv.bank === 'walkCiv'
          ? 0
          : Math.floor((cv.phase / (Math.PI * 2)) * (bank ? bank.length : 1) + 40) % (bank ? bank.length : 1);
        drawSprite(cv.moving === false && cv.bank === 'walkCiv' ? plates.browse : bank, fIdx, cv.x, sidewalkY, cv.dir, 33);
        if (cv.bank === 'dogWalk') drawDogLive(cv.x, cv.dir, cv.phase);
      }

      /* Stair climbers scaled to fit 30px steel floor height */
      for (var cl = 0; cl < climbers.length; cl += 1) {
        var cm = climbers[cl];
        var pt = samplePolyline(cm.path, cm.u);
        var cDir = (pt.dx * cm.dir) >= 0 ? 1 : -1;
        var cf = Math.floor(pt.dist * 0.14) % 6;
        drawSprite(plates.climb, cf, pt.x, pt.y, cDir, 29);
      }

      /* Hammerer & welder hitting real physical targets on v0.13.0 steel decks */
      var hf = Math.floor(((time * 0.9) % 1) * 8) % 8;
      var wf = Math.floor(((time * 1.4) % 1) * 4) % 4;
      drawSprite(plates.hammer, hf, 571, 96, 1, 29);
      drawSprite(plates.weld, wf, 575, 126, 1, 29);
      if (Math.sin(time * 38) > -0.25) {
        ctx.globalAlpha = 0.55;
        strokeDisc(ctx, 585, 116, 3.2, palette.amber);
        ctx.globalAlpha = 1;
        strokeDisc(ctx, 585, 116, 1.3, palette.inkStrong);
      }

      /* Two volumetric builders carrying a shaded steel girder */
      var bf = Math.floor((beamTeam.phase / (Math.PI * 2)) * 6 + 40) % 6;
      drawSprite(plates.carryBeam, bf, beamTeam.x - 16, sidewalkY, beamTeam.dir, 33);
      drawSprite(plates.carryBeam, (bf + 3) % 6, beamTeam.x + 16, sidewalkY, beamTeam.dir, 33);
      ctx.fillStyle = palette.inkStrong;
      ctx.fillRect(beamTeam.x - 24, sidewalkY - 22, 48, 3.2);
      ctx.fillStyle = palette.accent;
      ctx.fillRect(beamTeam.x - 24, sidewalkY - 22, 48, 1.0);

      /* Volumetric bulldozer and shoveler clear of surveyor */
      drawBulldozerLive();
      var sf = Math.floor(((time * 0.65) % 1) * 6) % 6;
      drawSprite(plates.shovel, sf, 796, sidewalkY, -1, 32);

      /* Stationary surveyor + tripod + walking/pausing architect at Future */
      drawTripod(827);
      var svf = Math.floor(((time * 0.5) % 1) * 4) % 4;
      drawSprite(plates.survey, svf, 815, sidewalkY, 1, 33);
      if (architect.moving) {
        var af = Math.floor((architect.phase / (Math.PI * 2)) * 8 + 40) % 8;
        drawSprite(plates.walkArch, af, architect.x, sidewalkY, architect.dir, 33);
      } else {
        drawSprite(plates.surveyBp, svf, architect.x, sidewalkY, architect.dir, 33);
      }

      /* Clip falling entities cleanly above pitBottom */
      ctx.save();
      if (typeof ctx.rect === 'function' && typeof ctx.clip === 'function') {
        ctx.beginPath();
        ctx.rect(0, 0, W, pitBottom);
        ctx.clip();
      }
      for (var pwr = 0; pwr < pitWalkers.length; pwr += 1) {
        var pItem = pitWalkers[pwr];
        if (pItem.state === 'pitWait') continue;
        var pBank = pItem.state === 'pitFall'
          ? plates[pItem.flailBank]
          : (pItem.state === 'pitClimb' ? plates[pItem.climbBank] : plates[pItem.walkBank]);
        var pf = Math.floor((pItem.phase / (Math.PI * 2)) * (pBank ? pBank.length : 1) + 40) % (pBank ? pBank.length : 1);
        drawSprite(pBank, pf, pItem.x, pItem.y, pItem.state === 'pitClimb' ? -1 : pItem.dir, 33);
      }
      drawCyclistLive();
      for (var ca = 0; ca < cars.length; ca += 1) drawCarLive(cars[ca]);
      for (var di2 = 0; di2 < drips.length; di2 += 1) {
        ctx.fillStyle = palette.slate;
        ctx.globalAlpha = 0.72;
        ctx.fillRect(drips[di2].x, drips[di2].y, 1.5, 3);
      }
      ctx.globalAlpha = 1;
      ctx.restore();

      /* Solid ground earth mask below pitBottom */
      ctx.fillStyle = palette.bg;
      ctx.fillRect(0, pitBottom, W, H - pitBottom);

      for (var si = 0; si < sparks.length; si += 1) {
        ctx.fillStyle = sparks[si].hot ? palette.amber : palette.accent;
        ctx.globalAlpha = Math.max(0, sparks[si].life / sparks[si].max);
        ctx.fillRect(sparks[si].x, sparks[si].y, 2.4, 2.4);
      }
      for (var di = 0; di < dust.length; di += 1) {
        ctx.fillStyle = palette.inkMuted;
        ctx.globalAlpha = Math.max(0, dust[di].life / dust[di].max) * 0.85;
        ctx.fillRect(dust[di].x, dust[di].y, 2.4, 2.4);
      }
      ctx.globalAlpha = 1;

      /* Editorial corner reticle ticks + copper active underline */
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
        ctx.fillText(lot.label, center - txtW * 0.5, 310);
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
        resetScene();
        if (reducedMotion) step(0.4);
        playSfx('toggle');
        render();
      }
    });

    resize();
    rebake();
    var rawHash = window.location && window.location.hash ? window.location.hash.slice(1) : '';
    if (rawHash) selectMilestone(rawHash, false, false);
    if (reducedMotion) { time = 2.4; step(0.4); }
    render();
    startLoop();

    if (typeof window.IntersectionObserver === 'function' && fig) {
      var io = new window.IntersectionObserver(function (entries) {
        for (var i = 0; i < entries.length; i += 1) {
          if (entries[i].target === fig) {
            visible = Boolean(entries[i].isIntersecting);
            if (visible) { render(); startLoop(); }
          }
        }
      });
      io.observe(fig);
    }

    doc.addEventListener('visibilitychange', function () {
      if (doc.hidden) {
        if (rafId && typeof window.cancelAnimationFrame === 'function') window.cancelAnimationFrame(rafId);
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

    window.addEventListener('rapira:theme-change', function () { rebake(); render(); });
    window.addEventListener('resize', function () { resize(); render(); });
    window.addEventListener('pageshow', function () { rebake(); resize(); render(); startLoop(); });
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
