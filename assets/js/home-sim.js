(function () {
  'use strict';

  var doc = document;
  var root = doc.documentElement;
  var liveStatus = doc.getElementById('live-status');
  var reducedMql = typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-reduced-motion: reduce)')
    : null;
  var reducedMotion = Boolean(reducedMql && reducedMql.matches);
  var sims = [];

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

  /* Deterministic hash in [-1, 1] for staggered halftone jitter. */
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
      inkStrong: tok('--ink-strong', '#141311', '#f5f3ef'),
      inkMuted: tok('--ink-muted', '#5c5850', '#989288'),
      outline: tok('--outline', 'rgba(20,19,17,0.16)', 'rgba(245,243,239,0.16)'),
      accent: tok('--accent', '#a8421a', '#e87344'),
      bad: tok('--bad', '#b82924', '#f2544b'),
      warn: tok('--warn', '#8c500c', '#e5a349'),
      good: tok('--good', '#1f7339', '#5fd38d'),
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

  var CRACK_PAD = 8;
  var CRACK_CORE_X = 52;
  var CRACK_CORE_Y = 43;
  var CRACK_MAIN_1 = [[64, 0], [58, 14], [66, 28], [50, 44], [55, 56]];
  var CRACK_BRANCH_1 = [[50, 44], [69, 39], [86, 44], [102, 39]];
  var CRACK_MAIN_2 = [[64, 0], [58, 14], [66, 28], [50, 44], [59, 58], [46, 72], [42, 82]];
  var CRACK_BRANCH_R2 = [[50, 44], [74, 36], [96, 42], [114, 37]];
  var CRACK_BRANCH_L2 = [[50, 44], [30, 52], [14, 47], [0, 52]];

  function crackFaultX(y) {
    if (y <= CRACK_MAIN_2[0][1]) return CRACK_MAIN_2[0][0];
    for (var i = 0; i < CRACK_MAIN_2.length - 1; i += 1) {
      if (y <= CRACK_MAIN_2[i + 1][1]) {
        var t = (y - CRACK_MAIN_2[i][1]) / (CRACK_MAIN_2[i + 1][1] - CRACK_MAIN_2[i][1]);
        return CRACK_MAIN_2[i][0] + (CRACK_MAIN_2[i + 1][0] - CRACK_MAIN_2[i][0]) * t;
      }
    }
    return CRACK_MAIN_2[CRACK_MAIN_2.length - 1][0];
  }

  function crackShardShift(stage, cx, cy) {
    var rightSide = cx > crackFaultX(cy);
    if (stage === 1) {
      return (rightSide && cy < 54) ? { dx: 2.0, dy: 1.4 } : { dx: 0, dy: 0 };
    }
    if (rightSide && cy < 39) return { dx: 4.6, dy: -2.0 };
    if (rightSide) return { dx: 3.8, dy: 2.6 };
    if (cy > 48) return { dx: -2.2, dy: 1.4 };
    return { dx: -1.8, dy: -1.0 };
  }

  function distToPolyline(px, py, pts) {
    var best = 1e9;
    for (var i = 0; i < pts.length - 1; i += 1) {
      var d = distToSegment(px, py, pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1]);
      if (d < best) best = d;
    }
    return best;
  }

  function evaluateCrackPixel(stage, cx, cy, col, r, palette) {
    var shift = crackShardShift(stage, cx, cy);
    var dNotch = Math.hypot(cx - 58, cy - 13);
    if (stage === 1) {
      var dM1 = distToPolyline(cx, cy, CRACK_MAIN_1);
      var dB1 = distToPolyline(cx, cy, CRACK_BRANCH_1);
      if (dM1 < 2.5 || dB1 < 1.85 || dNotch < 4.6) {
        return {
          skip: true,
          ember: Math.hypot(cx - 50, cy - 44) < 3.0 ? { color: palette.accent, alpha: 0.92, size: 2.4 } : null,
        };
      }
      var rim1 = dM1 < 4.8 || dB1 < 3.6 || dNotch < 6.8;
      return {
        skip: false,
        dx: shift.dx,
        dy: shift.dy,
        rim: rim1,
        color: rim1 && hash2(col, r, 31) > 0.35 ? palette.accent : palette.inkStrong,
      };
    }

    var dM2 = distToPolyline(cx, cy, CRACK_MAIN_2);
    var dBR = distToPolyline(cx, cy, CRACK_BRANCH_R2);
    var dBL = distToPolyline(cx, cy, CRACK_BRANCH_L2);
    var dCore = Math.hypot(cx - CRACK_CORE_X, cy - CRACK_CORE_Y) + hash2(col, r, 91) * 2.8;
    if (dM2 < 3.4 || dBR < 2.25 || dBL < 2.05 || dCore < 7.6 || dNotch < 6.0) {
      var emberNoise = hash2(col, r, 73);
      var ember = null;
      if (dCore < 5.2 && emberNoise > -0.1) {
        ember = { color: emberNoise > 0.4 ? palette.warn : palette.bad, alpha: 0.92, size: 2.6 };
      } else if (dM2 < 2.0 && cy > 18 && cy < 64 && emberNoise > 0.48) {
        ember = { color: palette.bad, alpha: 0.8, size: 2.2 };
      }
      return { skip: true, ember: ember };
    }
    var rim2 = dM2 < 6.0 || dBR < 4.2 || dBL < 4.0 || dCore < 10.8 || dNotch < 8.4;
    var color2 = palette.inkStrong;
    if (rim2) {
      var scorch = hash2(col, r, 47);
      if (scorch > 0.32) color2 = palette.bad;
      else if (scorch > -0.08) color2 = palette.accent;
    }
    return { skip: false, dx: shift.dx, dy: shift.dy, rim: rim2, color: color2 };
  }

  /* Bake a staggered brick halftone server blade plate (intact or fractured). */
  function bakeServerPlate(w, h, palette, standby, crackStage, flip) {
    var stage = crackStage || 0;
    var pad = stage ? CRACK_PAD : 0;
    var cw = w + pad * 2;
    var ch = h + pad * 2;
    var scale = 2;
    var c = makeOffscreen(cw * scale, ch * scale);
    if (!c || typeof c.getContext !== 'function') return null;
    var g = c.getContext('2d');
    if (!g) return null;
    g.scale(scale, scale);

    var pitch = 2.6;
    var bezel = 6;
    var topH = 14;
    var sideW = 10;
    var bodyX = 2;
    var bodyY = topH;
    var bodyW = w - sideW - 4;
    var bodyH = h - topH - 4;
    var bays = 4;
    var bayGap = 4;
    var bayH = (bodyH - bezel * 2 - bayGap * (bays - 1)) / bays;

    var rows = Math.ceil(ch / pitch);
    var cols = Math.ceil(cw / pitch);

    for (var r = 0; r < rows; r += 1) {
      var py = r * pitch + pitch * 0.5;
      var offset = (r % 2 === 1) ? pitch * 0.5 : 0;
      for (var col = 0; col < cols; col += 1) {
        var px = col * pitch + offset + pitch * 0.5;
        var lx = px - pad;
        var ly = py - pad;
        var sdx = 0;
        var sdy = 0;
        var fractureRim = false;
        var dotColor = palette.inkStrong;

        if (stage > 0) {
          var crack = evaluateCrackPixel(stage, flip ? (w - lx) : lx, ly, col, r, palette);
          if (crack.skip) {
            if (crack.ember) {
              g.fillStyle = crack.ember.color;
              g.globalAlpha = crack.ember.alpha;
              g.fillRect(px - crack.ember.size * 0.5, py - crack.ember.size * 0.5, crack.ember.size, crack.ember.size);
            }
            continue;
          }
          sdx = crack.dx;
          sdy = crack.dy;
          fractureRim = crack.rim;
          dotColor = crack.color;
        }

        var sx = lx - (flip ? -sdx : sdx);
        var sy = ly - sdy;
        var lum = 0;
        var isEdge = false;

        /* Top beveled lid with subtle diagonal sheen */
        if (sy >= 2 && sy < bodyY) {
          var t = (sy - 2) / (bodyY - 2);
          var leftSkew = bodyX + (1 - t) * sideW;
          var rightSkew = bodyX + bodyW + (1 - t) * sideW;
          if (sx >= leftSkew && sx <= rightSkew) {
            isEdge = sx <= leftSkew + 2.5 || sx >= rightSkew - 2.5 || sy <= 4.2;
            lum = 0.72 - 0.18 * ((sx - leftSkew) / bodyW) + (isEdge ? 0.28 : 0);
            /* Top cooling vent slots */
            if (!isEdge && sy > 5.5 && sy < 10.5 && Math.floor((sx - leftSkew) / 6) % 2 === 0 && sx > leftSkew + 10 && sx < rightSkew - 12) {
              lum = 0.12;
            }
          }
        }

        /* Right depth bevel */
        if (sy >= bodyY && sy <= bodyY + bodyH && sx >= bodyX + bodyW && sx <= bodyX + bodyW + sideW) {
          var rt = (sx - (bodyX + bodyW)) / sideW;
          var botSlope = bodyY + bodyH - rt * topH;
          if (sy >= bodyY - rt * (topH - 2) && sy <= botSlope) {
            lum = 0.28 - rt * 0.1;
            if (sx >= bodyX + bodyW + sideW - 2.2) lum = 0.55;
          }
        }

        /* Front chassis & 4 horizontal drive bays */
        if (sx >= bodyX && sx <= bodyX + bodyW && sy >= bodyY && sy <= bodyY + bodyH) {
          var onBorder = sx < bodyX + 2.2 || sx > bodyX + bodyW - 2.2 || sy < bodyY + 2.2 || sy > bodyY + bodyH - 2.2;
          if (onBorder) {
            lum = 0.94;
            isEdge = true;
          } else {
            var inBay = false;
            for (var b = 0; b < bays; b += 1) {
              var by = bodyY + bezel + b * (bayH + bayGap);
              if (sy >= by && sy <= by + bayH && sx >= bodyX + bezel && sx <= bodyX + bodyW - bezel) {
                inBay = true;
                var bx = sx - (bodyX + bezel);
                var bayInnerW = bodyW - bezel * 2;
                var bayLip = sy < by + 1.8 || sy > by + bayH - 1.5;
                if (bayLip) {
                  lum = 0.62;
                } else if (bx > 18 && bx < bayInnerW - 10) {
                  /* Perforated ventilation ribs inside each blade bay */
                  lum = (Math.floor(bx / 4) % 2 === 0) ? 0.34 : 0.08;
                } else {
                  lum = 0.18;
                }
                break;
              }
            }
            if (!inBay) {
              lum = 0.44 - 0.1 * ((sy - bodyY) / bodyH);
            }
          }
        }

        if (lum <= 0.03) continue;
        if (fractureRim) {
          lum = Math.min(1, lum + 0.34);
          isEdge = true;
        }

        /* On light sepia paper, render crisp ink-density engraving instead of dark inversion. */
        var density = lum;
        if (palette.isLight && !isEdge) {
          density = lum * 0.85;
        }
        var jitter = 1 + hash2(col, r, standby ? 7 : 19) * 0.14;
        var v = Math.max(0, Math.min(1, density * jitter));
        if (v < 0.04) continue;
        if (standby) {
          if (!isEdge && (col + r) % 2 !== 0) continue;
          v *= 0.28;
        }
        var side = pitch * Math.min(1.08, Math.sqrt(v));
        g.fillStyle = dotColor;
        g.globalAlpha = Math.min(1, v * (palette.isLight ? 1.5 : 2.2));
        g.fillRect(px - side * 0.5, py - side * 0.5, side, side);
      }
    }
    g.globalAlpha = 1;
    return c;
  }

  /* Bake vertical halftone proxy / load-balancer pillar (congested vs calm pass-through). */
  function bakeProxyWall(w, h, palette, hot) {
    var scale = 2;
    var c = makeOffscreen(w * scale, h * scale);
    if (!c || typeof c.getContext !== 'function') return null;
    var g = c.getContext('2d');
    if (!g) return null;
    g.scale(scale, scale);

    var pitch = 3;
    var rows = Math.ceil(h / pitch);
    var cols = Math.ceil(w / pitch);
    for (var r = 0; r < rows; r += 1) {
      var py = r * pitch + pitch * 0.5;
      var offset = (r % 2 === 1) ? pitch * 0.5 : 0;
      var inCalmGap = !hot && (Math.abs(py - 68) < 22 || Math.abs(py - 176) < 22);
      for (var col = 0; col < cols; col += 1) {
        var px = col * pitch + offset + pitch * 0.5;
        var edge = px < 3 || px > w - 3;
        var lum;
        if (hot) {
          var stripe = ((r + col) % 4) < 2;
          lum = edge ? 0.85 : (stripe ? 0.34 : 0.09);
        } else {
          if (inCalmGap && !edge) {
            lum = 0.08;
          } else {
            lum = edge ? 0.58 : (((r + col) % 3) === 0 ? 0.2 : 0.06);
          }
        }
        var j = 1 + hash2(col, r, hot ? 41 : 67) * 0.14;
        var v = Math.max(0, Math.min(1, lum * j));
        var side = pitch * Math.min(1.05, Math.sqrt(v));
        g.fillStyle = edge ? (hot ? palette.bad : palette.good) : palette.inkStrong;
        g.globalAlpha = edge ? (hot ? 0.9 : 0.72) : v * (hot ? 1.4 : 1.05);
        g.fillRect(px - side * 0.5, py - side * 0.5, side, side);
      }
    }
    g.globalAlpha = 1;
    return c;
  }

  function drawBurstCross(ctx, x, y, r, color, alpha) {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.globalAlpha = alpha;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(x - r, y - r);
    ctx.lineTo(x + r, y + r);
    ctx.moveTo(x + r, y - r);
    ctx.lineTo(x - r, y + r);
    ctx.stroke();
    ctx.restore();
  }

  function drawStarPulse(ctx, x, y, r, color, alpha) {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.globalAlpha = alpha;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(x - r, y);
    ctx.lineTo(x + r, y);
    ctx.moveTo(x, y - r);
    ctx.lineTo(x, y + r);
    ctx.stroke();
    ctx.fillRect(x - 1.5, y - 1.5, 3, 3);
    ctx.restore();
  }

  function rasterizeHalftone(w, h, pitch, palette, seed, sampleFn) {
    var scale = 2;
    var c = makeOffscreen(w * scale, h * scale);
    if (!c || typeof c.getContext !== 'function') return null;
    var g = c.getContext('2d');
    if (!g) return null;
    g.scale(scale, scale);

    var rows = Math.ceil(h / pitch);
    var cols = Math.ceil(w / pitch);
    var alphaBoost = palette.isLight ? 1.5 : 1.85;
    var dots = [];

    for (var r = 0; r < rows; r += 1) {
      var py = r * pitch + pitch * 0.5;
      var offset = (r % 2 === 1) ? pitch * 0.5 : 0;
      for (var col = 0; col < cols; col += 1) {
        var px = col * pitch + offset + pitch * 0.5;
        var hit = sampleFn(px, py);
        if (!hit || hit.lum <= 0.05) continue;
        var v = Math.max(0, Math.min(1, hit.lum * (1 + hash2(col, r, seed) * 0.08)));
        dots.push({
          x: px,
          y: py,
          side: pitch * Math.min(1.08, Math.sqrt(v)),
          color: hit.color,
          alpha: Math.min(1, v * alphaBoost),
        });
      }
    }

    /* Background halo keeps the technician readable when crossing other servers. */
    g.fillStyle = palette.bg;
    g.globalAlpha = 0.92;
    for (var hi = 0; hi < dots.length; hi += 1) {
      g.fillRect(dots[hi].x - 1.8, dots[hi].y - 1.8, 3.6, 3.6);
    }
    for (var di = 0; di < dots.length; di += 1) {
      var dot = dots[di];
      g.fillStyle = dot.color;
      g.globalAlpha = dot.alpha;
      g.fillRect(dot.x - dot.side * 0.5, dot.y - dot.side * 0.5, dot.side, dot.side);
    }
    g.globalAlpha = 1;
    return c;
  }

  /* Bake a front-facing halftone technician bowing toward the viewer. */
  function bakeTechBowPlate(w, h, palette, frameIdx) {
    var footY = 40;
    var cx = w * 0.5;
    var lx = cx - 2.9;
    var rx = cx + 2.9;
    /* Three symmetric frames played as 0 -> 1 -> 2 -> 1 -> 0: upright, half-bow, deep bow */
    var dip = frameIdx === 2 ? 1.0 : (frameIdx === 1 ? 0.52 : 0.0);
    var hipY = footY - 12.8;
    var shY = 15.0 + dip * 5.8;
    var headY = 10.6 + dip * 10.2;
    var handY = hipY + 1.2 + dip * 3.6;
    var vestHalfW = 4.6 + dip * 1.4;
    var armOut = 5.1 + dip * 0.6;
    var handIn = 4.8 - dip * 0.8;
    var domeCy = headY - 1.4 + dip * 0.6;
    var domeRx = 4.7 + dip * 0.5;
    var domeRy = 4.2 - dip * 0.7;
    var brimY = headY - 0.6 + dip * 3.0;
    var brimHalfW = 5.4 + dip * 0.4;

    return rasterizeHalftone(w, h, 1.35, palette, 43 + frameIdx * 7, function (px, py) {
      var lum = 0;
      var color = palette.inkStrong;

      /* Front-facing slate legs and boots */
      if (distToSegment(px, py, lx, hipY, lx, footY) < 2.1 || distToSegment(px, py, rx, hipY, rx, footY) < 2.1) {
        lum = px >= cx ? 0.88 : 0.72;
        color = palette.slate;
      }
      if (Math.abs(py - footY) <= 1.7 && ((px >= lx - 2.2 && px <= lx + 2.2) || (px >= rx - 2.2 && px <= rx + 2.2))) {
        lum = 0.94;
        color = palette.inkStrong;
      }

      /* Front-facing safety vest and waist belt */
      if (px >= cx - vestHalfW && px <= cx + vestHalfW && py >= shY && py <= hipY + 1.2) {
        var belt = py >= hipY - 1.1 && py <= hipY + 0.7;
        var shTop = dip > 0.3 && py < shY + 2.2;
        lum = belt ? 0.88 : (shTop ? 0.96 : (px >= cx ? 0.92 : 0.76));
        color = belt ? palette.inkStrong : palette.warn;
      }

      /* Symmetrical arms held along the sides as hands move down toward the knees */
      if (
        distToSegment(px, py, cx - armOut, shY + 1.5, cx - handIn, handY) < 1.65 ||
        distToSegment(px, py, cx + armOut, shY + 1.5, cx + handIn, handY) < 1.65
      ) {
        lum = Math.max(lum, 0.90);
        color = palette.inkStrong;
      }

      /* Head dips forward and hides under the hard hat on the deep bow */
      if (Math.hypot(px - cx, py - headY) <= 3.6 && dip < 0.85) {
        var isEyes = dip < 0.3 && Math.abs(py - (headY + 0.4)) < 0.9 && (Math.abs(px - (cx - 1.4)) < 0.8 || Math.abs(px - (cx + 1.4)) < 0.8);
        if (!isEyes) {
          lum = px >= cx ? 0.96 : 0.78;
          color = palette.inkStrong;
        }
      }

      /* Copper hard hat tilts forward with a wide top dome and dark rim band */
      var ex = (px - cx) / domeRx;
      var ey = (py - domeCy) / domeRy;
      var inDome = (ex * ex + ey * ey) <= 1.0 && (dip > 0.7 || py <= headY - 0.3);
      var inBrim = px >= cx - brimHalfW && px <= cx + brimHalfW && py >= brimY - 0.8 && py <= brimY + 0.9;
      if (inDome || inBrim) {
        var hatBand = dip > 0.7 && py >= brimY - 1.4 && py < brimY - 0.4;
        lum = hatBand ? 0.65 : (py < domeCy ? 1.0 : 0.86);
        color = hatBand ? palette.inkStrong : palette.accent;
      }
      return lum > 0.05 ? { lum: lum, color: color } : null;
    });
  }

  /* Bake a side-profile halftone technician carrying, installing, or walking away. */
  function bakeTechProfilePlate(w, h, palette, pose, frameIdx, frameCount, dir) {
    var x = 19;
    var footY = 40;
    var ph = frameCount > 0 ? (frameIdx / frameCount) * Math.PI * 2 : 0;
    var sn = Math.sin(ph);
    var cs = Math.cos(ph);
    var bob = 0;
    var lean = 0.12;
    var fFootX = x + 4.5;
    var fFootY = footY;
    var bFootX = x - 4.8;
    var bFootY = footY;

    if (pose === 'carry' || pose === 'walk') {
      bob = -Math.abs(cs) * 1.4;
      lean = pose === 'carry' ? 0.10 : 0.14;
      fFootX = x + sn * 5.8;
      fFootY = footY - Math.max(0, cs) * 2.4;
      bFootX = x - sn * 5.8;
      bFootY = footY - Math.max(0, -cs) * 2.4;
    } else if (pose === 'install') {
      bob = frameIdx % 2 === 1 ? 1.2 : 0;
      lean = frameIdx % 2 === 1 ? 0.28 : 0.18;
    }

    var hipX = x;
    var hipY = footY - 13.5 + bob;
    var shX = hipX + Math.sin(lean) * 10.2;
    var shY = hipY - Math.cos(lean) * 10.2;
    var headX = shX + Math.sin(lean) * 3.8;
    var headY = shY - 5.2;
    var fKneeX = (hipX + fFootX) * 0.5 + 2.2;
    var fKneeY = (hipY + fFootY) * 0.5 - 0.6;
    var bKneeX = (hipX + bFootX) * 0.5 + 1.8;
    var bKneeY = (hipY + bFootY) * 0.5 - 0.6;

    var boxX = shX + 4.2;
    var boxY = shY - 1.5 + bob * 0.5;
    var boxW = 15.5;
    var boxH = 11.5;

    var fHandX = shX - sn * 5.2;
    var fHandY = shY + 9.2 - Math.abs(sn) * 1.0;
    var bHandX = shX + sn * 5.2;
    var bHandY = shY + 9.2 - Math.abs(sn) * 1.0;
    var fElbX = (shX + fHandX) * 0.5 - 0.8;
    var fElbY = (shY + fHandY) * 0.5 + 1.4;
    var bElbX = (shX + bHandX) * 0.5 - 0.8;
    var bElbY = (shY + bHandY) * 0.5 + 1.4;

    if (pose === 'carry') {
      fHandX = boxX + 6.5;
      fHandY = boxY + boxH - 1.2;
      fElbX = shX + 3.2;
      fElbY = shY + 6.2;
      bHandX = boxX + 3.0;
      bHandY = boxY + boxH - 2.0;
      bElbX = shX + 1.8;
      bElbY = shY + 5.2;
    } else if (pose === 'install') {
      var reach = frameIdx % 2 === 1 ? 12.6 : 10.2;
      var lift = frameIdx % 2 === 1 ? 1.4 : -2.6;
      fHandX = shX + reach;
      fHandY = shY + lift;
      fElbX = (shX + fHandX) * 0.5 - 0.5;
      fElbY = (shY + fHandY) * 0.5 + 2.4;
      bHandX = shX + reach - 2.4;
      bHandY = shY + lift + 2.6;
      bElbX = (shX + bHandX) * 0.5 - 0.5;
      bElbY = (shY + bHandY) * 0.5 + 2.6;
    }

    var seed = (pose === 'carry' ? 11 : (pose === 'install' ? 23 : 37)) + frameIdx * 7;
    return rasterizeHalftone(w, h, 1.35, palette, seed, function (px, py) {
      var sx = dir < 0 ? w - px : px;
      var lum = 0;
      var color = palette.inkStrong;

      /* Back leg and boot */
      if (Math.min(distToSegment(sx, py, hipX, hipY, bKneeX, bKneeY), distToSegment(sx, py, bKneeX, bKneeY, bFootX, bFootY)) < 2.0) {
        lum = 0.62;
        color = palette.slate;
      }
      if (Math.abs(py - bFootY) <= 1.7 && sx >= bFootX - 1.4 && sx <= bFootX + 3.8) {
        lum = 0.72;
        color = palette.inkStrong;
      }

      /* Back arm */
      if (Math.min(distToSegment(sx, py, shX, shY + 0.8, bElbX, bElbY), distToSegment(sx, py, bElbX, bElbY, bHandX, bHandY)) < 1.65) {
        lum = Math.max(lum, 0.64);
        color = palette.inkStrong;
      }

      /* Front leg and boot */
      if (Math.min(distToSegment(sx, py, hipX, hipY, fKneeX, fKneeY), distToSegment(sx, py, fKneeX, fKneeY, fFootX, fFootY)) < 2.15) {
        lum = 0.86;
        color = palette.slate;
      }
      if (Math.abs(py - fFootY) <= 1.8 && sx >= fFootX - 1.5 && sx <= fFootX + 4.2) {
        lum = 0.94;
        color = palette.inkStrong;
      }

      /* Torso high-visibility vest and waist belt */
      if (distToSegment(sx, py, hipX, hipY, shX, shY) < 3.4) {
        var onBelt = Math.abs(py - (hipY - 0.6)) < 1.3;
        lum = onBelt ? 0.86 : (sx >= shX ? 0.94 : 0.74);
        color = onBelt ? palette.inkStrong : palette.warn;
      }

      /* Head */
      if (Math.hypot(sx - headX, py - headY) <= 3.6) {
        lum = sx >= headX ? 0.96 : 0.76;
        color = palette.inkStrong;
      }

      /* Copper hard hat dome and front brim */
      if (
        (Math.hypot(sx - headX, py - (headY - 1.4)) <= 4.6 && py <= headY - 0.6) ||
        (sx >= headX - 4.4 && sx <= headX + 6.4 && py >= headY - 1.6 && py <= headY + 0.2)
      ) {
        lum = 0.98;
        color = palette.accent;
      }

      /* Front arm */
      if (Math.min(distToSegment(sx, py, shX, shY + 0.8, fElbX, fElbY), distToSegment(sx, py, fElbX, fElbY, fHandX, fHandY)) < 1.75) {
        lum = 0.92;
        color = palette.inkStrong;
      }

      /* Mini replacement server box when carrying */
      if (pose === 'carry' && sx >= boxX && sx <= boxX + boxW && py >= boxY && py <= boxY + boxH) {
        var onBoxEdge = sx < boxX + 1.7 || sx > boxX + boxW - 1.7 || py < boxY + 1.7 || py > boxY + boxH - 1.7;
        var onLed = sx >= boxX + 2.4 && sx <= boxX + 5.0 && py >= boxY + 2.6 && py <= boxY + 4.8;
        var onBay = Math.abs(py - (boxY + boxH * 0.5)) < 1.0 || Math.abs(py - (boxY + boxH * 0.75)) < 0.9;
        color = onLed ? palette.good : palette.inkStrong;
        lum = onLed ? 1.0 : (onBoxEdge ? 0.96 : (onBay ? 0.48 : 0.18));
      }

      /* Wrench when installing */
      if (pose === 'install') {
        var tipX = fHandX + 5.4;
        var tipY = fHandY - (frameIdx % 2 === 1 ? 1.4 : 4.6);
        if (distToSegment(sx, py, fHandX - 1.0, fHandY + 0.8, tipX, tipY) < 1.2) {
          lum = 0.96;
          color = sx > fHandX + 3.4 ? palette.accent : palette.inkStrong;
        }
      }
      return lum > 0.05 ? { lum: lum, color: color } : null;
    });
  }

  function setModeUi(fig, modeAttr, mode, announcement) {
    fig.dataset.mode = mode;
    var tabs = fig.querySelectorAll('[' + modeAttr + ']');
    for (var i = 0; i < tabs.length; i += 1) {
      tabs[i].setAttribute('aria-selected', tabs[i].getAttribute(modeAttr) === mode ? 'true' : 'false');
    }
    if (announcement) announce(announcement);
  }

  /* Simulation 1: Identical incoming traffic -> 6 overloaded SAPI nodes vs 2 calm Rapira nodes */
  function createServerLoadSim(fig, canvas) {
    var mode = fig.dataset.mode === 'rapira' ? 'rapira' : 'sapi';
    function applyMode(nextMode, manual) {
      var normalized = nextMode === 'rapira' ? 'rapira' : 'sapi';
      if (mode === normalized && manual) return false;
      mode = normalized;
      setModeUi(
        fig,
        'data-sim-mode',
        mode,
        manual ? (mode === 'rapira' ? 'Rapira: calm servers under the same load.' : 'Any other SAPI: overloaded servers.') : ''
      );
      if (manual) {
        playSfx(mode === 'rapira' ? 'rise' : 'drop');
      }
      return true;
    }

    var ctx = typeof canvas.getContext === 'function' ? canvas.getContext('2d') : null;
    if (!ctx) {
      var noop = function () {};
      return {
        fig: fig,
        setVisible: noop,
        isVisible: function () { return false; },
        tick: noop,
        onTheme: noop,
        onResize: noop,
        onMode: applyMode,
        onReplay: noop,
      };
    }

    var W = 960;
    var H = 296;
    var ARRIVAL_RATE = 28;
    var MAX_PARTICLES = 260;
    var INCOMING_VX = 185;
    var CLICKS_TO_BLOW = 3;
    var RAPIRA_TARGET_ACTIVE = 2;
    var RAPIRA_CRACK_HOLD = 1.6;
    var RAPIRA_BLAST_HOLD = 2.6;
    var SHAKE_MAX = 0.24;
    var TECH_W = 48;
    var TECH_H = 44;
    var dpr = 1;
    var palette = readPalette();
    var bladeW = 114;
    var bladeH = 82;
    var plateActive = null;
    var plateStandby = null;
    var crackedPlates = null;
    var wallHot = null;
    var wallCalm = null;
    var techSprites = null;
    var blend = mode === 'rapira' ? 1 : 0;
    var rapiraStress = 0;
    var rapiraOutage = 0;
    var rapiraDispatchCooldown = 0;
    var offlineSeq = 0;
    var time = 0;
    var arrivalAcc = 0;
    var spawnIdx = 0;
    var visible = true;
    var particles = [];
    var sparks = [];
    var drops = [];
    var debris = [];
    var impactRings = [];
    var arcs = [];
    var blastHalves = [];
    var explosions = [];
    var technicians = [];
    var popups = [];
    var errorPopups = [];
    var errorPopupCooldown = 0;
    var failoverPopups = [];
    var shakeTime = 0;
    var replacedCount = 0;
    var lastHudKey = '';
    var hudNodes = fig.querySelector('[data-rapira-nodes]');
    var hudCpu = fig.querySelector('[data-rapira-cpu]');
    var hudQueue = fig.querySelector('[data-rapira-queue]');
    var hudStamp = fig.querySelector('[data-rapira-stamp]');
    var hudCopy = fig.querySelector('[data-rapira-copy]');

    function resetRack(rk, keepRole) {
      rk.state = 'intact';
      rk.stateTimer = 0;
      rk.offlineOrder = 0;
      rk.cracks = 0;
      rk.recoil = 0;
      rk.recoilDir = rk.id % 2 === 0 ? 1 : -1;
      rk.crackAnim = 1;
      rk.flash = 0;
      rk.installFlash = 0;
      rk.failoverFlash = 0;
      rk.arcTimer = 0;
      if (!keepRole) {
        rk.rapiraActive = rk.center;
      }
    }

    /* 3x2 fleet coordinates; col 1 (indices 2 & 3) start active in Rapira mode. */
    var racks = [
      { id: 0, cx: 438, cy: 96, center: false, phase: 0.4 },
      { id: 1, cx: 438, cy: 204, center: false, phase: 1.7 },
      { id: 2, cx: 616, cy: 96, center: true, phase: 2.9 },
      { id: 3, cx: 616, cy: 204, center: true, phase: 4.1 },
      { id: 4, cx: 794, cy: 96, center: false, phase: 5.2 },
      { id: 5, cx: 794, cy: 204, center: false, phase: 0.9 },
    ];
    for (var initRi = 0; initRi < racks.length; initRi += 1) resetRack(racks[initRi], false);

    function getRapiraFleet() {
      var active = [];
      var standby = [];
      for (var i = 0; i < racks.length; i += 1) {
        var rk = racks[i];
        if (rk.state !== 'intact') continue;
        if (rk.rapiraActive) active.push(rk);
        else standby.push(rk);
      }
      return { active: active, standby: standby };
    }

    function applyRapiraHud(nodes, cpu, queue, valClass, stampText, stampClass, copyText) {
      if (hudNodes) hudNodes.textContent = nodes;
      if (hudCpu) {
        hudCpu.textContent = cpu;
        hudCpu.className = valClass;
      }
      if (hudQueue) {
        hudQueue.textContent = queue;
        hudQueue.className = valClass;
      }
      if (hudStamp) {
        hudStamp.textContent = stampText;
        hudStamp.className = stampClass;
      }
      if (hudCopy) hudCopy.textContent = copyText;
    }

    function syncRapiraHud() {
      if (!hudNodes && !hudCpu && !hudQueue && !hudStamp && !hudCopy) return;
      var fleet = getRapiraFleet();
      var ac = fleet.active.length;
      var sc = fleet.standby.length;
      var key = ac + ':' + sc;
      if (key === lastHudKey) return;
      lastHudKey = key;
      if (ac >= RAPIRA_TARGET_ACTIVE) {
        var standbyPhrase = sc === 0
          ? 'with 0 on standby.'
          : (sc === 1 ? 'while 1 stays on standby.' : ('while ' + sc + ' stay on standby.'));
        applyRapiraHud(
          ac + ' nodes',
          '24%',
          'calm',
          'pin-good',
          'CALM',
          'sim-stamp is-good',
          'Traffic flows smoothly through the load balancer across ' + ac + ' quiet nodes ' + standbyPhrase
        );
      } else if (ac === 1) {
        applyRapiraHud(
          '1 node',
          '94%',
          '500 errors',
          'pin-bad',
          'DEGRADED',
          'sim-stamp is-bad',
          'One remaining node takes full load and returns 500 errors until another node recovers.'
        );
      } else {
        applyRapiraHud(
          '0 nodes',
          '0%',
          '500 errors',
          'pin-bad',
          'OUTAGE',
          'sim-stamp is-bad',
          'All nodes are offline. The load balancer returns 500 errors until nodes recover.'
        );
      }
    }

    function reconcileRapiraFleet(preferredCy, isFailover) {
      var activeCount = 0;
      for (var i = 0; i < racks.length; i += 1) {
        if (racks[i].state !== 'intact') {
          racks[i].rapiraActive = false;
        } else if (racks[i].rapiraActive) {
          activeCount += 1;
        }
      }
      while (activeCount < RAPIRA_TARGET_ACTIVE) {
        var best = null;
        var bestScore = -1e9;
        for (var j = 0; j < racks.length; j += 1) {
          var cand = racks[j];
          if (cand.state !== 'intact' || cand.rapiraActive) continue;
          var score = 0;
          if (typeof preferredCy === 'number' && cand.cy === preferredCy) score += 100;
          score -= cand.cracks * 20;
          if (cand.center) score += 10;
          else if (cand.id < 2) score += 5;
          if (score > bestScore) {
            bestScore = score;
            best = cand;
          }
        }
        if (!best) break;
        best.rapiraActive = true;
        activeCount += 1;
        if (isFailover && !reducedMotion) {
          best.failoverFlash = 1.0;
          failoverPopups.push({
            x: best.cx,
            y: best.cy - bladeH * 0.5 - 6,
            age: 0,
            dur: 0.95,
            text: 'FAILOVER',
          });
        }
      }
      syncRapiraHud();
    }

    function bakeCrackedBank() {
      var bank = {};
      var standbys = [false, true];
      for (var si = 0; si < standbys.length; si += 1) {
        var standby = standbys[si];
        var prefix = standby ? 's' : 'a';
        for (var stage = 1; stage <= 2; stage += 1) {
          for (var flip = 0; flip <= 1; flip += 1) {
            bank[prefix + stage + 'f' + flip] = bakeServerPlate(bladeW, bladeH, palette, standby, stage, flip === 1);
          }
        }
      }
      return bank;
    }

    function ensureCrackedPlates() {
      if (!crackedPlates) crackedPlates = bakeCrackedBank();
      return crackedPlates;
    }

    function pickRackPlate(rk, isActive) {
      if (!rk.cracks) return { plate: isActive ? plateActive : plateStandby, pad: 0 };
      var cracked = ensureCrackedPlates()[(isActive ? 'a' : 's') + (rk.cracks >= 2 ? '2' : '1') + 'f' + (rk.id % 2)];
      return cracked ? { plate: cracked, pad: CRACK_PAD } : { plate: isActive ? plateActive : plateStandby, pad: 0 };
    }

    function bakeTechBank() {
      var carry = [];
      var install = [];
      var bow = [];
      var walk = [];
      for (var ci = 0; ci < 4; ci += 1) {
        carry.push(bakeTechProfilePlate(TECH_W, TECH_H, palette, 'carry', ci, 4, -1));
        walk.push(bakeTechProfilePlate(TECH_W, TECH_H, palette, 'walk', ci, 4, 1));
      }
      for (var ii = 0; ii < 2; ii += 1) {
        install.push(bakeTechProfilePlate(TECH_W, TECH_H, palette, 'install', ii, 2, -1));
      }
      for (var bi = 0; bi < 3; bi += 1) {
        bow.push(bakeTechBowPlate(TECH_W, TECH_H, palette, bi));
      }
      return { carry: carry, install: install, bow: bow, walk: walk };
    }

    function ensureTechSprites() {
      if (!techSprites) {
        techSprites = bakeTechBank();
      }
      return techSprites;
    }

    function rebake() {
      palette = readPalette();
      plateActive = bakeServerPlate(bladeW, bladeH, palette, false);
      plateStandby = bakeServerPlate(bladeW, bladeH, palette, true);
      wallHot = bakeProxyWall(18, H - 56, palette, true);
      wallCalm = bakeProxyWall(18, H - 56, palette, false);
      if (crackedPlates) {
        crackedPlates = bakeCrackedBank();
      }
      if (techSprites) {
        techSprites = bakeTechBank();
      }
    }

    function resize() {
      dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = Math.round(W * dpr);
      canvas.height = Math.round(H * dpr);
    }

    function spawnParticle() {
      var idx = spawnIdx++;
      var y = 62 + (((idx * 0.6180339887) % 1) * (H - 124));
      return {
        x: -12,
        y: y,
        baseY: y,
        vx: INCOMING_VX,
        vy: 0,
        target: idx % racks.length,
        hot: (idx % 11) < 4,
        queued: 0,
        passed: false,
        served: false,
        failed: false,
      };
    }

    function pickIntactRack(preferred) {
      if (preferred && preferred.state === 'intact') return preferred;
      for (var i = 0; i < racks.length; i += 1) {
        if (racks[i].state === 'intact') return racks[i];
      }
      return null;
    }

    function spawn500Error(x, y, outageMode) {
      drops.push({ x: x, y: y, life: 0.42, max: 0.42 });
      var minGap = outageMode ? 0.16 : 0.30;
      var maxCount = outageMode ? 8 : 6;
      if (errorPopupCooldown <= 0 && errorPopups.length < maxCount) {
        errorPopupCooldown = minGap;
        errorPopups.push({
          x: Math.max(40, Math.min(W - 44, x + (Math.random() - 0.5) * 18)),
          y: Math.max(42, Math.min(H - 36, y - 6)),
          age: 0,
          dur: 0.85,
          text: '500',
        });
      }
    }

    function pushSmoke(x, y, spreadX, spreadY, minSize, lifeBase) {
      var sz = minSize + Math.floor(Math.random() * 4);
      debris.push({
        x: x + (Math.random() - 0.5) * spreadX,
        y: y + (Math.random() - 0.5) * spreadY,
        vx: (Math.random() - 0.5) * 32,
        vy: -24 - Math.random() * 38,
        g: -15,
        w: sz,
        h: sz,
        life: lifeBase + Math.random() * 0.28,
        max: lifeBase + 0.28,
        tone: 'muted',
        smoke: true,
      });
    }

    function spawnCrackDebris(rk, x, y, stage) {
      var count = stage === 1 ? 12 : 20;
      for (var i = 0; i < count; i += 1) {
        var ang = (i / count) * Math.PI * 2 + (Math.random() - 0.5) * 0.7;
        var spd = (stage === 1 ? 55 : 80) + Math.random() * 145;
        var isDot = i % 2 === 0;
        debris.push({
          x: x + (Math.random() - 0.5) * 20,
          y: y + (Math.random() - 0.5) * 18,
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd - 52,
          g: 390,
          w: isDot ? 2.6 : (3 + Math.floor(Math.random() * 3)),
          h: isDot ? 2.6 : (2.6 + Math.floor(Math.random() * 2.5)),
          life: 0.32 + Math.random() * 0.3,
          max: 0.62,
          tone: i % 4 === 0 ? 'bad' : (i % 4 === 1 ? 'accent' : (i % 4 === 2 ? 'warn' : 'ink')),
        });
      }
      var smokeCount = stage === 1 ? 3 : 7;
      for (var sm = 0; sm < smokeCount; sm += 1) {
        pushSmoke(rk.cx, rk.cy, 28, 16, 4, 0.42);
      }
      impactRings.push({ x: x, y: y, age: 0, dur: stage === 1 ? 0.18 : 0.24, maxR: stage === 1 ? 26 : 42, severe: stage >= 2 });
    }

    function spawnCrackArc(rk) {
      var flip = rk.id % 2 === 1;
      var y = 18 + Math.random() * 44;
      var fx = crackFaultX(y);
      var ax = rk.cx - bladeW * 0.5 + (flip ? (bladeW - fx) : fx);
      var ay = rk.cy - bladeH * 0.5 + y;
      var span = 8 + Math.random() * 6;
      arcs.push({
        x1: ax - span,
        y1: ay + (Math.random() - 0.5) * 5,
        mx: ax + (Math.random() - 0.5) * 5,
        my: ay + (Math.random() - 0.5) * 9,
        x2: ax + span,
        y2: ay + (Math.random() - 0.5) * 5,
        age: 0,
        dur: 0.08 + Math.random() * 0.05,
        hot: Math.random() < 0.55,
      });
    }

    function explodeRack(rk) {
      var wasRapiraActive = rk.rapiraActive;
      var isRapiraStandby = mode === 'rapira' && !wasRapiraActive;
      var isActive = (1 - blend) > 0.35 || wasRapiraActive;
      var splitInfo = pickRackPlate(rk, isActive);
      if (splitInfo.plate) {
        for (var side = -1; side <= 1; side += 2) {
          blastHalves.push({
            plate: splitInfo.plate,
            pad: splitInfo.pad,
            side: side,
            x: rk.cx - bladeW * 0.5 - splitInfo.pad,
            y: rk.cy - bladeH * 0.5 - splitInfo.pad,
            vx: side * (115 + Math.random() * 45),
            vy: (side < 0 ? -75 : -55) - Math.random() * 35,
            age: 0,
            dur: 0.26,
          });
        }
      }

      var prevCy = rk.cy;
      resetRack(rk, true);
      rk.rapiraActive = false;
      rk.state = 'exploding';
      rk.stateTimer = 0.42;
      if (!isRapiraStandby) {
        shakeTime = SHAKE_MAX;
      }
      explosions.push({ x: rk.cx, y: rk.cy, age: 0, dur: 0.42 });

      var tones = ['ink', 'ink', 'accent', 'bad', 'warn'];
      for (var i = 0; i < 32; i += 1) {
        var ang = (i / 32) * Math.PI * 2 + (Math.random() - 0.5) * 0.35;
        var spd = 95 + Math.random() * 205;
        debris.push({
          x: rk.cx + (Math.random() - 0.5) * 36,
          y: rk.cy + (Math.random() - 0.5) * 24,
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd - 70,
          g: 420,
          w: 2.6 + Math.floor(Math.random() * 4),
          h: 2.6 + Math.floor(Math.random() * 3.5),
          life: 0.48 + Math.random() * 0.42,
          max: 0.9,
          tone: tones[i % tones.length],
        });
      }
      for (var sm = 0; sm < 12; sm += 1) {
        pushSmoke(rk.cx, rk.cy, 44, 20, 6, 0.55);
      }
      if (mode === 'rapira') {
        rapiraDispatchCooldown = Math.max(rapiraDispatchCooldown, RAPIRA_BLAST_HOLD);
        reconcileRapiraFleet(prevCy, wasRapiraActive);
      }
    }

    function spawnTechnician(rk) {
      rk.state = 'replacing';
      ensureTechSprites();
      technicians.push({
        rack: rk,
        x: W + 24,
        y: rk.cy + bladeH * 0.5 + 4,
        targetX: Math.min(W - 22, rk.cx + bladeW * 0.5 + 14),
        phase: 'walkIn',
        timer: 0,
        walkPhase: 0,
        installProgress: 0,
      });
    }

    function completeReplacement(rk) {
      var prevCy = rk.cy;
      resetRack(rk, true);
      rk.rapiraActive = false;
      rk.installFlash = reducedMotion ? 0 : 1.0;
      replacedCount += 1;
      reconcileRapiraFleet(prevCy, false);
      var entry = {
        x: rk.cx,
        y: rk.cy - bladeH * 0.5 - 6,
        age: 0,
        dur: 1.45,
        text: '-1k$',
      };
      if (reducedMotion) {
        popups = [entry];
      } else {
        popups.push(entry);
      }
      playSfx('kaching');
      announce('Technician replaced a server. Cost: -1k$.');
    }

    function canvasPoint(e) {
      if (typeof canvas.getBoundingClientRect !== 'function') return null;
      var rect = canvas.getBoundingClientRect();
      if (!rect.width || !rect.height) return null;
      return {
        x: ((e.clientX - rect.left) / rect.width) * W,
        y: ((e.clientY - rect.top) / rect.height) * H,
      };
    }

    function hitIntactRack(px, py) {
      var pad = 4;
      for (var i = 0; i < racks.length; i += 1) {
        var rk = racks[i];
        if (rk.state !== 'intact') continue;
        if (
          px >= rk.cx - bladeW * 0.5 - pad &&
          px <= rk.cx + bladeW * 0.5 + pad &&
          py >= rk.cy - bladeH * 0.5 - pad &&
          py <= rk.cy + bladeH * 0.5 + pad
        ) {
          return rk;
        }
      }
      return null;
    }

    function setHoverClass(active) {
      if (canvas.classList && typeof canvas.classList.toggle === 'function') {
        canvas.classList.toggle('is-rack-hover', Boolean(active));
      }
    }

    function handleRackClick(rk, px, py) {
      var isRapiraStandby = mode === 'rapira' && !rk.rapiraActive;
      rk.cracks += 1;
      if (mode === 'rapira' && !reducedMotion) {
        rapiraDispatchCooldown = Math.max(rapiraDispatchCooldown, RAPIRA_CRACK_HOLD);
      }
      if (rk.cracks < CLICKS_TO_BLOW) {
        ensureCrackedPlates();
        playSfx('crack');
        if (reducedMotion) {
          rk.crackAnim = 1;
          render();
          return;
        }
        rk.recoil = 1.0;
        rk.recoilDir = px >= rk.cx ? -1 : 1;
        rk.crackAnim = 0;
        rk.flash = 1.0;
        rk.arcTimer = 0.08;
        if (!isRapiraStandby) {
          shakeTime = Math.max(shakeTime, rk.cracks === 1 ? 0.09 : 0.14);
        }
        spawnCrackDebris(rk, px, py, rk.cracks);
        spawnCrackArc(rk);
        if (rk.cracks >= 2) spawnCrackArc(rk);
        return;
      }
      playSfx('boom');
      if (reducedMotion) {
        completeReplacement(rk);
        render();
        return;
      }
      explodeRack(rk);
      setHoverClass(false);
    }

    if (typeof canvas.addEventListener === 'function') {
      canvas.addEventListener('pointermove', function (e) {
        var pt = canvasPoint(e);
        setHoverClass(pt ? hitIntactRack(pt.x, pt.y) : false);
      });
      canvas.addEventListener('pointerleave', function () {
        setHoverClass(false);
      });
      canvas.addEventListener('click', function (e) {
        var pt = canvasPoint(e);
        if (!pt) return;
        var rk = hitIntactRack(pt.x, pt.y);
        if (rk) {
          handleRackClick(rk, pt.x, pt.y);
        }
      });
    }

    function clearTransientEffects() {
      debris = [];
      impactRings = [];
      arcs = [];
      blastHalves = [];
      explosions = [];
      technicians = [];
      errorPopups = [];
      failoverPopups = [];
      errorPopupCooldown = 0;
      rapiraDispatchCooldown = 0;
      shakeTime = 0;
    }

    function ageEffects(list, dt) {
      for (var i = list.length - 1; i >= 0; i -= 1) {
        list[i].age += dt;
        if (list[i].age >= list[i].dur) list.splice(i, 1);
      }
    }

    function reset() {
      time = 0;
      arrivalAcc = 0;
      spawnIdx = 0;
      offlineSeq = 0;
      rapiraStress = 0;
      rapiraOutage = 0;
      particles = [];
      sparks = [];
      drops = [];
      clearTransientEffects();
      popups = [];
      replacedCount = 0;
      lastHudKey = '';
      setHoverClass(false);
      for (var ri = 0; ri < racks.length; ri += 1) {
        resetRack(racks[ri], false);
      }
      syncRapiraHud();
      var prevReduced = reducedMotion;
      reducedMotion = false;
      for (var wi = 0; wi < 110; wi += 1) {
        step(0.04);
      }
      reducedMotion = prevReduced;
      if (reducedMotion) {
        blend = mode === 'rapira' ? 1 : 0;
        render();
      }
    }

    function step(dt) {
      time += dt;
      if (shakeTime > 0) {
        shakeTime = Math.max(0, shakeTime - dt);
      }
      if (errorPopupCooldown > 0) {
        errorPopupCooldown = Math.max(0, errorPopupCooldown - dt);
      }
      var targetBlend = mode === 'rapira' ? 1 : 0;
      if (reducedMotion) {
        blend = targetBlend;
      } else {
        blend += (targetBlend - blend) * Math.min(1, dt * 6.5);
      }

      var fleet = getRapiraFleet();
      var activeRacks = fleet.active;
      var activeCount = activeRacks.length;
      var targetStress = mode === 'rapira'
        ? (activeCount >= RAPIRA_TARGET_ACTIVE ? 0 : (activeCount === 1 ? 0.65 : 1.0))
        : 0;
      var targetOutage = (mode === 'rapira' && activeCount === 0) ? 1.0 : 0;
      if (reducedMotion) {
        rapiraStress = targetStress;
        rapiraOutage = targetOutage;
      } else {
        rapiraStress += (targetStress - rapiraStress) * Math.min(1, dt * 8.5);
        rapiraOutage += (targetOutage - rapiraOutage) * Math.min(1, dt * 8.5);
      }

      /* Fixed arrival schedule independent of mode, throughput, or drops. */
      arrivalAcc += dt * ARRIVAL_RATE;
      while (arrivalAcc >= 1) {
        arrivalAcc -= 1;
        if (particles.length < MAX_PARTICLES) {
          particles.push(spawnParticle());
        }
      }

      var wallX = 278;
      var sapiWeight = 1 - blend;
      var topActive = null;
      var botActive = null;
      if (activeCount >= 2) {
        var swap = activeRacks[0].cy > activeRacks[1].cy;
        topActive = swap ? activeRacks[1] : activeRacks[0];
        botActive = swap ? activeRacks[0] : activeRacks[1];
      }

      for (var i = 0; i < particles.length; i += 1) {
        var p = particles[i];
        if (p.x < wallX - 18) {
          /* Identical pre-proxy approach in both modes. */
          p.vx = INCOMING_VX;
          p.vy = 0;
        } else if (sapiWeight > 0.45 && !p.passed) {
          /* SAPI choke wall congestion and timeout drops */
          if (p.x <= wallX + 6) {
            p.queued += dt;
            p.vx = Math.max(18, p.vx * 0.86);
            p.vy += (Math.sin(time * 24 + i * 1.7) * 90) * dt;
            if (p.queued > 0.16 && Math.random() < dt * 2.2) {
              if (p.hot && Math.random() < 0.55) {
                drops.push({ x: wallX - 4, y: p.y, life: 0.42, max: 0.42 });
                particles.splice(i, 1);
                i -= 1;
                continue;
              }
              p.passed = true;
              p.vx = 140 + Math.random() * 90;
            }
          } else {
            p.vx += (175 - p.vx) * Math.min(1, dt * 2.5);
          }
        } else if (mode === 'rapira' && activeCount === 0) {
          /* Outage: all Rapira servers destroyed -> proxy congestion and 500 errors */
          p.failed = true;
          if (!p.passed && p.x <= wallX + 10) {
            p.queued += dt;
            p.vx = Math.max(20, p.vx * 0.85);
            p.vy += (Math.sin(time * 26 + i * 1.7) * 95) * dt;
            if (p.queued > 0.12 && Math.random() < dt * 3.8) {
              if (Math.random() < 0.72) {
                spawn500Error(wallX - 4, p.y, true);
                particles.splice(i, 1);
                i -= 1;
                continue;
              }
              p.passed = true;
              p.vx = 155 + Math.random() * 50;
            }
          } else {
            p.vx += (170 - p.vx) * Math.min(1, dt * 3);
            p.vy += (Math.sin(time * 20 + i) * 45) * dt;
            if (p.x > 420 && (p.x > 604 || Math.random() < dt * 3.5)) {
              spawn500Error(p.x, p.y, true);
              particles.splice(i, 1);
              i -= 1;
              continue;
            }
          }
        } else if (mode === 'rapira' && activeCount === 1) {
          /* Degraded: < 2 Rapira servers -> slight proxy queueing and occasional 500 errors */
          var survivor = activeRacks[0];
          p.failed = false;
          if (!p.passed && p.x <= wallX + 8) {
            p.queued += dt;
            p.vx = Math.max(52, p.vx * 0.91);
            p.vy += (Math.sin(time * 22 + i * 1.7) * 65) * dt;
            if (p.queued > 0.09 && Math.random() < dt * 4.5) {
              if (p.hot && Math.random() < 0.38) {
                spawn500Error(wallX - 4, p.y, false);
                particles.splice(i, 1);
                i -= 1;
                continue;
              }
              p.passed = true;
              p.vx = 165 + Math.random() * 55;
            }
          } else {
            if (!p.served && p.x > survivor.cx - 14 && p.x < survivor.cx + 14 && p.hot && Math.random() < dt * 2.2) {
              spawn500Error(survivor.cx, p.y, false);
              particles.splice(i, 1);
              i -= 1;
              continue;
            }
            var survAimY = p.x < survivor.cx + 12
              ? survivor.cy + ((i % 5) - 2) * 8
              : survivor.cy + ((i % 7) - 3) * 11;
            var survVx = p.x > survivor.cx + 30 ? 235 : 195;
            p.vx += (survVx - p.vx) * Math.min(1, dt * 4);
            p.vy += (survAimY - p.y) * Math.min(1, dt * 7);
            p.vy *= 0.84;
            p.passed = true;
            if (p.x > survivor.cx + 30) p.served = true;
          }
        } else {
          /* Smooth laminar glide into active racks and exit */
          p.failed = false;
          var preferredRack = mode === 'rapira'
            ? (p.baseY < H * 0.5 ? topActive : botActive)
            : racks[p.target];
          var activeRack = mode === 'rapira' ? preferredRack : pickIntactRack(preferredRack);
          if (!activeRack) {
            if (p.x > preferredRack.cx - 12 && p.x < preferredRack.cx + 12) {
              drops.push({ x: preferredRack.cx, y: p.y, life: 0.36, max: 0.36 });
              particles.splice(i, 1);
              i -= 1;
              continue;
            }
            activeRack = preferredRack;
          }
          var aimY = p.x < activeRack.cx + 12
            ? activeRack.cy + ((i % 5) - 2) * 8
            : activeRack.cy + ((i % 7) - 3) * 11;
          var desiredVx = p.x > activeRack.cx + 30 ? 255 : 205;
          p.vx += (desiredVx - p.vx) * Math.min(1, dt * 4);
          p.vy += (aimY - p.y) * Math.min(1, dt * 7);
          p.vy *= 0.84;
          p.passed = true;
          if (p.x > activeRack.cx + 30) p.served = true;
        }

        p.x += p.vx * dt;
        p.y += p.vy * dt;
        if (p.y < 36) { p.y = 36; p.vy = Math.abs(p.vy) * 0.5; }
        if (p.y > H - 36) { p.y = H - 36; p.vy = -Math.abs(p.vy) * 0.5; }

        if (p.x > W + 24) {
          particles.splice(i, 1);
          i -= 1;
        }
      }

      /* Rack damage recoil, crack propagation, short-circuit arcs, and explosion timers */
      for (var rki = 0; rki < racks.length; rki += 1) {
        var rack = racks[rki];
        if (rack.recoil > 0) rack.recoil = Math.max(0, rack.recoil - dt * 5.8);
        if (rack.crackAnim < 1) rack.crackAnim = Math.min(1, rack.crackAnim + dt * 6.5);
        if (rack.flash > 0) rack.flash = Math.max(0, rack.flash - dt * 8.0);
        if (rack.installFlash > 0) rack.installFlash = Math.max(0, rack.installFlash - dt * 2.2);
        if (rack.failoverFlash > 0) rack.failoverFlash = Math.max(0, rack.failoverFlash - dt * 1.8);
        if (rack.state === 'intact' && rack.cracks === 1 && Math.random() < dt * 2.4) {
          sparks.push({
            x: rack.cx + (Math.random() - 0.5) * 18,
            y: rack.cy - 18 + (Math.random() - 0.5) * 14,
            vx: (Math.random() - 0.5) * 36,
            vy: -28 - Math.random() * 34,
            life: 0.24 + Math.random() * 0.2,
            max: 0.44,
            isRed: false,
          });
        } else if (rack.state === 'intact' && rack.cracks >= 2) {
          rack.arcTimer -= dt;
          if (rack.arcTimer <= 0) {
            spawnCrackArc(rack);
            rack.arcTimer = 0.16 + Math.random() * 0.22;
          }
          if (Math.random() < dt * 11) {
            sparks.push({
              x: rack.cx + (Math.random() - 0.5) * 24,
              y: rack.cy + (Math.random() - 0.5) * 22,
              vx: (Math.random() - 0.5) * 58,
              vy: -32 - Math.random() * 52,
              life: 0.32 + Math.random() * 0.26,
              max: 0.58,
              isRed: Math.random() < 0.72,
            });
          }
          if (Math.random() < dt * 4.5) {
            pushSmoke(rack.cx, rack.cy - 6, 18, 14, 4, 0.45);
          }
        } else if (rack.state === 'exploding') {
          rack.stateTimer -= dt;
          if (rack.stateTimer <= 0) {
            if (mode === 'rapira') {
              rack.state = 'offline';
              rack.offlineOrder = ++offlineSeq;
            } else {
              spawnTechnician(rack);
            }
          }
        }
      }

      if (rapiraDispatchCooldown > 0) {
        rapiraDispatchCooldown = Math.max(0, rapiraDispatchCooldown - dt);
      }
      if (mode === 'sapi') {
        for (var oi = 0; oi < racks.length; oi += 1) {
          if (racks[oi].state === 'offline') spawnTechnician(racks[oi]);
        }
      } else if (rapiraDispatchCooldown <= 0 && technicians.length === 0) {
        var nextOffline = null;
        for (var rqi = 0; rqi < racks.length; rqi += 1) {
          var candOff = racks[rqi];
          if (candOff.state !== 'offline') continue;
          if (!nextOffline || candOff.offlineOrder < nextOffline.offlineOrder) {
            nextOffline = candOff;
          }
        }
        if (nextOffline) {
          spawnTechnician(nextOffline);
        }
      }

      /* Overload rising sparks and heat smoke on SAPI racks or degraded Rapira fleet */
      if (sapiWeight > 0.15) {
        var emitCount = Math.random() < sapiWeight * 0.9 ? 2 : 0;
        for (var e = 0; e < emitCount; e += 1) {
          var rk = racks[Math.floor(Math.random() * racks.length)];
          if (rk.state !== 'intact') continue;
          sparks.push({
            x: rk.cx + (Math.random() - 0.5) * (bladeW - 22),
            y: rk.cy - bladeH * 0.44,
            vx: (Math.random() - 0.5) * 32,
            vy: -36 - Math.random() * 52,
            life: 0.55 + Math.random() * 0.45,
            max: 1.0,
            isRed: Math.random() < 0.65,
          });
        }
      } else if (mode === 'rapira' && rapiraStress > 0.2 && Math.random() < rapiraStress * 0.65) {
        if (activeCount === 1) {
          var hotRack = activeRacks[0];
          sparks.push({
            x: hotRack.cx + (Math.random() - 0.5) * (bladeW - 22),
            y: hotRack.cy - bladeH * 0.44,
            vx: (Math.random() - 0.5) * 30,
            vy: -34 - Math.random() * 48,
            life: 0.5 + Math.random() * 0.4,
            max: 0.9,
            isRed: Math.random() < 0.65,
          });
        } else if (activeCount === 0) {
          sparks.push({
            x: 278 + (Math.random() - 0.5) * 16,
            y: 44 + Math.random() * (H - 88),
            vx: (Math.random() - 0.5) * 42,
            vy: -28 - Math.random() * 42,
            life: 0.42 + Math.random() * 0.36,
            max: 0.78,
            isRed: Math.random() < 0.75,
          });
        }
      }

      for (var s = sparks.length - 1; s >= 0; s -= 1) {
        var sp = sparks[s];
        sp.x += sp.vx * dt;
        sp.y += sp.vy * dt;
        sp.life -= dt;
        if (sp.life <= 0) sparks.splice(s, 1);
      }

      for (var d = drops.length - 1; d >= 0; d -= 1) {
        drops[d].life -= dt;
        if (drops[d].life <= 0) drops.splice(d, 1);
      }

      for (var db = debris.length - 1; db >= 0; db -= 1) {
        var ch = debris[db];
        ch.vy += ch.g * dt;
        ch.x += ch.vx * dt;
        ch.y += ch.vy * dt;
        if (!ch.smoke) ch.vx *= 0.985;
        ch.life -= dt;
        if (ch.life <= 0) debris.splice(db, 1);
      }

      ageEffects(explosions, dt);
      ageEffects(impactRings, dt);
      ageEffects(arcs, dt);

      for (var bh = blastHalves.length - 1; bh >= 0; bh -= 1) {
        var half = blastHalves[bh];
        half.vy += 320 * dt;
        half.x += half.vx * dt;
        half.y += half.vy * dt;
        half.age += dt;
        if (half.age >= half.dur) blastHalves.splice(bh, 1);
      }

      for (var ti = technicians.length - 1; ti >= 0; ti -= 1) {
        var tech = technicians[ti];
        if (tech.phase === 'walkIn') {
          tech.x -= 430 * dt;
          tech.walkPhase += dt * 14;
          if (tech.x <= tech.targetX) {
            tech.x = tech.targetX;
            tech.phase = 'install';
            tech.timer = 0;
            tech.installProgress = 0;
          }
        } else if (tech.phase === 'install') {
          tech.timer += dt;
          tech.installProgress = Math.min(1, tech.timer / 0.52);
          if (Math.random() < dt * 16) {
            sparks.push({
              x: tech.rack.cx + bladeW * 0.42 + (Math.random() - 0.5) * 10,
              y: tech.rack.cy + (Math.random() - 0.5) * 26,
              vx: 25 + Math.random() * 45,
              vy: -35 - Math.random() * 40,
              life: 0.22 + Math.random() * 0.14,
              max: 0.36,
              isRed: false,
            });
          }
          if (tech.timer >= 0.52) {
            completeReplacement(tech.rack);
            tech.phase = 'bow';
            tech.timer = 0;
          }
        } else if (tech.phase === 'bow') {
          tech.timer += dt;
          if (tech.timer >= 0.54) {
            tech.phase = 'walkOut';
            tech.timer = 0;
            tech.walkPhase = 0;
          }
        } else if (tech.phase === 'walkOut') {
          tech.x += 400 * dt;
          tech.walkPhase += dt * 13;
          if (tech.x > W + 34) {
            technicians.splice(ti, 1);
          }
        }
      }

      ageEffects(popups, dt);
      ageEffects(errorPopups, dt);
      ageEffects(failoverPopups, dt);
    }

    function drawRackDamageLive(rk, bx, by) {
      var flip = rk.id % 2 === 1;
      var coreX = bx + (flip ? bladeW - CRACK_CORE_X : CRACK_CORE_X);
      var coreY = by + CRACK_CORE_Y;

      /* Spark pulse moving along the fracture line */
      if (rk.crackAnim < 1) {
        var span = rk.crackAnim * 36;
        var alpha = 1 - rk.crackAnim;
        var yTop = Math.max(8, CRACK_CORE_Y - span);
        var yBot = Math.min(rk.cracks >= 2 ? 76 : 56, CRACK_CORE_Y + span);
        var fxTop = crackFaultX(yTop);
        var fxBot = crackFaultX(yBot);
        drawStarPulse(ctx, bx + (flip ? bladeW - fxTop : fxTop), by + yTop, 5.5, palette.warn, alpha);
        drawStarPulse(ctx, bx + (flip ? bladeW - fxBot : fxBot), by + yBot, 5.5, palette.accent, alpha);
      }

      /* Stage 2 hot core dots inside the open fracture gap */
      if (rk.cracks >= 2) {
        var pulse = 0.55 + 0.45 * Math.sin(time * 24 + rk.phase);
        ctx.save();
        ctx.fillStyle = pulse > 0.78 ? palette.warn : palette.bad;
        ctx.globalAlpha = pulse * 0.95;
        ctx.fillRect(coreX - 2.6, coreY - 2.6, 5.2, 5.2);
        ctx.fillStyle = palette.bad;
        ctx.globalAlpha = pulse * 0.72;
        ctx.fillRect(coreX + (flip ? -6 : 4), coreY - 12, 2.6, 2.6);
        ctx.fillRect(coreX + (flip ? 5 : -7), coreY + 10, 2.6, 2.6);
        ctx.restore();
      }

      if (rk.flash > 0) {
        drawStarPulse(ctx, coreX, coreY, 8 + (1 - rk.flash) * 8, palette.warn, rk.flash * 0.95);
      }
    }

    function drawRacks(camX, camY, sapiWeight, rapiraWeight, activeCount) {
      var rapiraOverload = rapiraWeight * rapiraStress;
      for (var ri = 0; ri < racks.length; ri += 1) {
        var rk = racks[ri];
        var isSapiHot = sapiWeight > 0.35;
        var isActive = isSapiHot || rk.rapiraActive;
        var isHot = isSapiHot || (rapiraOverload > 0.35 && rk.rapiraActive);
        var baseBx = rk.cx - bladeW * 0.5 + camX;
        var baseBy = rk.cy - bladeH * 0.5 + camY;

        if (rk.state !== 'intact') {
          var installing = null;
          for (var it = 0; it < technicians.length; it += 1) {
            if (technicians[it].rack === rk && technicians[it].phase === 'install') {
              installing = technicians[it];
              break;
            }
          }
          var bayJitterX = rapiraOutage > 0.1 ? Math.sin(time * 41 + rk.phase * 5) * rapiraWeight * rapiraOutage * 1.1 : 0;
          var bayJitterY = rapiraOutage > 0.1 ? Math.cos(time * 47 + rk.phase * 3) * rapiraWeight * rapiraOutage * 0.7 : 0;
          ctx.save();
          ctx.strokeStyle = installing ? palette.good : palette.bad;
          ctx.globalAlpha = 0.42;
          ctx.lineWidth = 1;
          ctx.setLineDash([4, 4]);
          ctx.strokeRect(baseBx + 3 + bayJitterX, baseBy + 14 + bayJitterY, bladeW - 14, bladeH - 18);
          ctx.setLineDash([]);
          ctx.fillStyle = palette.inkMuted;
          ctx.globalAlpha = 0.58;
          ctx.font = '500 10px ' + palette.mono;
          var bayLabel = (rk.state === 'exploding' || rk.state === 'offline') ? 'OFFLINE' : (installing ? 'INSTALLING' : 'DISPATCHED');
          ctx.fillText(bayLabel, baseBx + 16 + bayJitterX, rk.cy + 8 + camY + bayJitterY);
          ctx.restore();

          var willActivate = isSapiHot || activeCount < RAPIRA_TARGET_ACTIVE;
          var newPlate = willActivate ? plateActive : plateStandby;
          if (installing && newPlate) {
            var ease = 1 - Math.pow(1 - installing.installProgress, 3);
            var slideX = (1 - ease) * 28;
            ctx.save();
            ctx.globalAlpha = Math.max(0, Math.min(1, (willActivate ? 1 : (0.55 + 0.45 * sapiWeight)) * (0.3 + 0.7 * ease)));
            ctx.drawImage(newPlate, baseBx + slideX, baseBy, bladeW, bladeH);
            ctx.restore();
            drawStarPulse(ctx, baseBx + bladeW - 12, rk.cy - 4 + camY, 4.5, palette.good, Math.max(0, Math.min(1, 0.5 + 0.4 * Math.sin(time * 28))));
          }
          continue;
        }

        var stressAmp = rk.cracks >= 2 ? 2.1 : 0;
        var hotAmp = isSapiHot ? sapiWeight * 1.9 : (isHot ? rapiraOverload * 2.1 : 0);
        var shakeAmp = Math.max(hotAmp, stressAmp);
        var recoilPunch = rk.recoil > 0 ? Math.sin(rk.recoil * Math.PI) * 5.2 * rk.recoilDir : 0;
        var recoilBuzz = rk.recoil > 0 ? Math.sin(rk.recoil * 26) * rk.recoil * 2.4 : 0;
        var recoilY = rk.recoil > 0 ? Math.sin(rk.recoil * Math.PI) * 2.6 : 0;
        var sx = (shakeAmp ? Math.sin(time * (rk.cracks >= 2 ? 56 : 38) + rk.phase * 7) * shakeAmp : 0) + recoilPunch + recoilBuzz;
        var sy = (shakeAmp ? Math.cos(time * (rk.cracks >= 2 ? 61 : 43) + rk.phase * 5) * shakeAmp * 0.7 : 0) + recoilY;
        var bx = baseBx + sx;
        var by = baseBy + sy;

        var plateInfo = pickRackPlate(rk, isActive);
        if (plateInfo.plate) {
          ctx.save();
          ctx.globalAlpha = isActive ? 1 : Math.max(0, Math.min(1, 0.55 + 0.45 * sapiWeight));
          ctx.drawImage(
            plateInfo.plate,
            bx - plateInfo.pad,
            by - plateInfo.pad,
            bladeW + plateInfo.pad * 2,
            bladeH + plateInfo.pad * 2
          );
          ctx.restore();
        }

        /* Status LEDs on left column of front panel */
        if (isActive) {
          var isFlipped = rk.id % 2 === 1;
          for (var led = 0; led < 4; led += 1) {
            if (rk.cracks >= 2 && led >= 2 && Math.sin(time * 34 + rk.phase + led * 3) > -0.25) continue;
            var baseLedY = 23 + led * 15;
            var ledShift = rk.cracks > 0
              ? crackShardShift(rk.cracks, isFlipped ? (bladeW - 11) : 11, baseLedY + 1.75)
              : { dx: 0, dy: 0 };
            var lx = bx + 11 + (isFlipped ? -ledShift.dx : ledShift.dx);
            var ly = by + baseLedY + ledShift.dy;
            var damaged = rk.cracks >= 2;
            var blink = Math.sin(time * (isHot || damaged ? 18 : 2.2) + rk.phase + led * 1.4) > (isHot ? -0.2 : 0.1);
            if (isHot || damaged) {
              ctx.fillStyle = led === 0 || blink ? palette.bad : palette.warn;
              ctx.globalAlpha = blink ? 0.95 : 0.45;
            } else {
              ctx.fillStyle = led === 0 ? palette.good : palette.accent;
              ctx.globalAlpha = led === 0 ? (0.7 + 0.3 * Math.sin(time * 2.5 + rk.phase)) : 0.42;
            }
            ctx.fillRect(lx, ly, 6, 3.5);
          }
          ctx.globalAlpha = 1;
        }

        if (rk.cracks > 0) drawRackDamageLive(rk, bx, by);

        var highlightFlash = Math.max(rk.installFlash, rk.failoverFlash);
        if (highlightFlash > 0) {
          ctx.save();
          ctx.strokeStyle = palette.good;
          ctx.globalAlpha = Math.max(0, Math.min(1, highlightFlash * 0.85));
          ctx.lineWidth = 1.5;
          ctx.strokeRect(bx + 1, by + 13, bladeW - 11, bladeH - 16);
          ctx.restore();
          drawStarPulse(ctx, bx + 6, by + 14, 5, palette.good, Math.max(0, Math.min(1, highlightFlash)));
          drawStarPulse(ctx, bx + bladeW - 12, by + 14, 5, palette.warn, Math.max(0, Math.min(1, highlightFlash)));
        }
      }
    }

    function drawTransientEffects(camX, camY) {
      /* Blasted server halves flying apart on detonation */
      for (var bhi = 0; bhi < blastHalves.length; bhi += 1) {
        var bhItem = blastHalves[bhi];
        var bt = Math.min(1, bhItem.age / bhItem.dur);
        var fullW = bladeW + bhItem.pad * 2;
        var fullH = bladeH + bhItem.pad * 2;
        var halfW = fullW * 0.5;
        var srcW = (bhItem.plate.width || fullW * 2) * 0.5;
        var srcX = bhItem.side < 0 ? 0 : srcW;
        var srcH = bhItem.plate.height || fullH * 2;
        ctx.save();
        ctx.globalAlpha = Math.max(0, 1 - bt);
        ctx.drawImage(bhItem.plate, srcX, 0, srcW, srcH, bhItem.x + (bhItem.side < 0 ? 0 : halfW) + camX, bhItem.y + camY, halfW, fullH);
        ctx.restore();
      }

      /* Click crack impact rings */
      for (var iri = 0; iri < impactRings.length; iri += 1) {
        var ring = impactRings[iri];
        var rt = Math.min(1, ring.age / ring.dur);
        var rr = 6 + rt * ring.maxR;
        ctx.save();
        ctx.strokeStyle = ring.severe ? palette.bad : palette.warn;
        ctx.globalAlpha = (1 - rt) * 0.9;
        ctx.lineWidth = ring.severe ? 1.8 : 1.3;
        ctx.strokeRect(ring.x - rr + camX, ring.y - rr * 0.72 + camY, rr * 2, rr * 1.44);
        ctx.restore();
      }

      /* Short-circuit electric arcs across split fissures */
      for (var ari = 0; ari < arcs.length; ari += 1) {
        var arc = arcs[ari];
        ctx.save();
        ctx.strokeStyle = arc.hot ? palette.warn : palette.inkStrong;
        ctx.globalAlpha = Math.max(0, 1 - arc.age / arc.dur) * 0.95;
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(arc.x1 + camX, arc.y1 + camY);
        ctx.lineTo(arc.mx + camX, arc.my + camY);
        ctx.lineTo(arc.x2 + camX, arc.y2 + camY);
        ctx.stroke();
        ctx.fillStyle = palette.warn;
        ctx.fillRect(arc.mx - 1.5 + camX, arc.my - 1.5 + camY, 3, 3);
        ctx.restore();
      }

      /* Explosion shockwaves and bursts */
      for (var exi = 0; exi < explosions.length; exi += 1) {
        var exp = explosions[exi];
        var et = Math.min(1, exp.age / exp.dur);
        var rad = 14 + et * 64;
        var ea = Math.max(0, 1 - et);
        ctx.save();
        ctx.strokeStyle = et < 0.35 ? palette.warn : palette.bad;
        ctx.globalAlpha = ea * 0.92;
        ctx.lineWidth = 2.2 * (1 - et * 0.6);
        ctx.strokeRect(exp.x - rad + camX, exp.y - rad * 0.72 + camY, rad * 2, rad * 1.44);
        ctx.beginPath();
        for (var ray = 0; ray < 8; ray += 1) {
          var ra = (ray / 8) * Math.PI * 2;
          ctx.moveTo(exp.x + Math.cos(ra) * (rad * 0.45) + camX, exp.y + Math.sin(ra) * (rad * 0.38) + camY);
          ctx.lineTo(exp.x + Math.cos(ra) * (rad * 1.12) + camX, exp.y + Math.sin(ra) * (rad * 0.92) + camY);
        }
        ctx.stroke();
        if (et < 0.28) {
          ctx.fillStyle = palette.warn;
          ctx.globalAlpha = (1 - et / 0.28) * 0.85;
          ctx.fillRect(exp.x - 18 + camX, exp.y - 14 + camY, 36, 28);
        }
        ctx.restore();
      }

      /* Flying server debris and smoke squares */
      var toneMap = { accent: palette.accent, bad: palette.bad, warn: palette.warn, muted: palette.inkMuted, ink: palette.inkStrong };
      for (var dbi = 0; dbi < debris.length; dbi += 1) {
        var chunk = debris[dbi];
        var da = Math.max(0, chunk.life / chunk.max);
        ctx.fillStyle = toneMap[chunk.tone] || palette.inkStrong;
        ctx.globalAlpha = chunk.smoke ? da * 0.45 : da * 0.95;
        ctx.fillRect(chunk.x + camX, chunk.y + camY, chunk.w, chunk.h);
      }
      ctx.globalAlpha = 1;

      /* Overload sparks and rising heat smoke */
      for (var si = 0; si < sparks.length; si += 1) {
        var sp = sparks[si];
        var sa = Math.max(0, sp.life / sp.max);
        ctx.fillStyle = sp.isRed ? palette.bad : palette.warn;
        ctx.globalAlpha = sa * 0.9;
        ctx.fillRect(sp.x + camX, sp.y + camY, sp.isRed ? 3 : 2, sp.isRed ? 5 : 2);
      }
      ctx.globalAlpha = 1;

      /* Dropped and timed-out request X markers */
      for (var di = 0; di < drops.length; di += 1) {
        var dr = drops[di];
        drawBurstCross(ctx, dr.x + camX, dr.y + camY, 4.5, palette.bad, Math.max(0, dr.life / dr.max));
      }
    }

    function drawTechnicians(camX, camY) {
      for (var ti = 0; ti < technicians.length; ti += 1) {
        var tech = technicians[ti];
        var drawX = tech.x + camX;
        var drawY = tech.y + camY;
        ctx.fillStyle = palette.outline;
        ctx.globalAlpha = 0.65;
        ctx.fillRect(drawX - 8, drawY - 1, 16, 3);
        ctx.globalAlpha = 1;

        var bank = null;
        var idx = 0;
        if (techSprites) {
          if (tech.phase === 'walkIn') {
            bank = techSprites.carry;
            idx = Math.floor(tech.walkPhase) % bank.length;
          } else if (tech.phase === 'install') {
            bank = techSprites.install;
            idx = Math.floor(tech.timer * 10) % bank.length;
          } else if (tech.phase === 'bow') {
            bank = techSprites.bow;
            idx = tech.timer < 0.09 ? 0
              : (tech.timer < 0.16 ? 1
              : (tech.timer < 0.39 ? 2
              : (tech.timer < 0.46 ? 1 : 0)));
          } else {
            bank = techSprites.walk;
            idx = Math.floor(tech.walkPhase) % bank.length;
          }
        }
        var sprite = bank && bank[idx];
        if (sprite) {
          ctx.drawImage(sprite, drawX - TECH_W * 0.5, drawY - TECH_H + 4, TECH_W, TECH_H);
        } else {
          ctx.fillStyle = palette.inkStrong;
          ctx.fillRect(drawX - 4, drawY - 24, 8, 24);
          ctx.fillStyle = palette.accent;
          ctx.fillRect(drawX - 5, drawY - 27, 10, 4);
        }
      }
    }

    function drawBadge(x, y, bw, bh, color, alpha, lineW, fontPx, text, textDx, textDy) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
      ctx.fillStyle = palette.bg;
      ctx.fillRect(x - bw * 0.5, y - bh * 0.5 - 1, bw, bh);
      ctx.strokeStyle = color;
      ctx.lineWidth = lineW;
      ctx.strokeRect(x - bw * 0.5, y - bh * 0.5 - 1, bw, bh);
      ctx.font = '700 ' + fontPx + 'px ' + palette.mono;
      ctx.fillStyle = color;
      ctx.fillText(text, x + textDx, y + textDy);
      ctx.restore();
    }

    function drawPopups() {
      for (var fi = 0; fi < failoverPopups.length; fi += 1) {
        var fop = failoverPopups[fi];
        var ft = Math.min(1, fop.age / fop.dur);
        var fpy = Math.max(24, fop.y - (1 - Math.pow(1 - ft, 2)) * 16);
        var fa = ft < 0.55 ? 1 : (1 - (ft - 0.55) / 0.45);
        drawBadge(fop.x, fpy, 62, 16, palette.good, fa, 1, 10, fop.text, -24, 2.5);
      }
      for (var ei = 0; ei < errorPopups.length; ei += 1) {
        var ep = errorPopups[ei];
        var et = Math.min(1, ep.age / ep.dur);
        var epy = Math.max(26, ep.y - (1 - Math.pow(1 - et, 2)) * 18);
        var ea = et < 0.5 ? 0.94 : (1 - (et - 0.5) / 0.5) * 0.94;
        drawBadge(ep.x, epy, 28, 14, palette.bad, ea, 1, 10, ep.text, -9, 2.5);
      }
      for (var pi = 0; pi < popups.length; pi += 1) {
        var pop = popups[pi];
        var pt = Math.min(1, pop.age / pop.dur);
        var py = Math.max(26, pop.y - (1 - Math.pow(1 - pt, 2)) * 28);
        var pa = pt < 0.6 ? 1 : (1 - (pt - 0.6) / 0.4);
        drawBadge(pop.x, py, 54, 20, palette.bad, pa, 1.25, 12, pop.text, -14, 3.5);
        if (pt < 0.28) {
          var gl = 1 - pt / 0.28;
          drawStarPulse(ctx, pop.x - 33, py - 3, 4.2, palette.warn, gl);
          drawStarPulse(ctx, pop.x + 33, py - 1, 4.2, palette.accent, gl);
        }
      }
    }

    function render() {
      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.fillStyle = palette.bg;
      ctx.fillRect(0, 0, W, H);

      var camX = shakeTime > 0 ? Math.sin(time * 95) * (shakeTime / SHAKE_MAX) * 2.6 : 0;
      var camY = shakeTime > 0 ? Math.cos(time * 112) * (shakeTime / SHAKE_MAX) * 1.8 : 0;

      var sapiWeight = 1 - blend;
      var rapiraWeight = blend;
      var fleet = getRapiraFleet();
      var activeCount = fleet.active.length;
      var standbyCount = fleet.standby.length;
      var isRapiraDegraded = activeCount < RAPIRA_TARGET_ACTIVE;

      /* Subtle lane baseline dots */
      ctx.fillStyle = palette.outline;
      for (var gx = 16; gx < W - 16; gx += 18) {
        ctx.fillRect(gx, 32, 2, 1);
        ctx.fillRect(gx, H - 32, 2, 1);
      }

      /* Calm laminar guide lines in Rapira mode */
      var guideAlpha = rapiraWeight * (1 - rapiraStress) * 0.28;
      if (guideAlpha > 0.02) {
        ctx.save();
        ctx.strokeStyle = palette.good;
        ctx.globalAlpha = Math.max(0, Math.min(1, guideAlpha));
        ctx.lineWidth = 1;
        ctx.setLineDash([4, 6]);
        ctx.beginPath();
        ctx.moveTo(0, 96);
        ctx.lineTo(W, 96);
        ctx.moveTo(0, 204);
        ctx.lineTo(W, 204);
        ctx.stroke();
        ctx.restore();
      }

      /* Incoming and outgoing request particles */
      for (var i = 0; i < particles.length; i += 1) {
        var p = particles[i];
        var tail = Math.min(26, p.vx * 0.065);
        var col = palette.inkStrong;
        if (sapiWeight > 0.5 && p.hot && p.x > 220) {
          col = palette.bad;
        } else if (rapiraWeight > 0.5 && rapiraStress > 0.35 && (p.failed || (p.hot && p.x > 220))) {
          col = palette.bad;
        } else if (rapiraWeight > 0.5 && p.served) {
          col = p.hot ? palette.good : palette.accent;
        } else if (p.hot) {
          col = palette.accent;
        }
        ctx.strokeStyle = col;
        ctx.fillStyle = col;
        ctx.globalAlpha = p.hot ? 0.88 : 0.52;
        ctx.lineWidth = 1.25;
        ctx.beginPath();
        ctx.moveTo(p.x - tail, p.y - p.vy * 0.025);
        ctx.lineTo(p.x, p.y);
        ctx.stroke();
        ctx.fillRect(p.x - 1.5, p.y - 1.5, 3, 3);
      }
      ctx.globalAlpha = 1;

      /* Proxy / LB pillar: congested in SAPI or degraded Rapira, calm pass-through otherwise */
      var hotWallWeight = Math.max(0, Math.min(1, Math.max(sapiWeight, rapiraWeight * rapiraStress)));
      var calmWallWeight = Math.max(0, Math.min(1, rapiraWeight * (1 - rapiraStress)));
      var wallShakeX = rapiraWeight * rapiraStress > 0.1
        ? Math.sin(time * 44) * rapiraWeight * (0.45 + rapiraOutage * 1.15)
        : 0;
      var wallShakeY = rapiraWeight * rapiraStress > 0.1
        ? Math.cos(time * 49) * rapiraWeight * (0.3 + rapiraOutage * 0.75)
        : 0;
      if (hotWallWeight > 0.03 && wallHot) {
        ctx.save();
        ctx.globalAlpha = hotWallWeight;
        ctx.drawImage(wallHot, 272 + camX + wallShakeX, 28 + camY + wallShakeY, 18, H - 56);
        ctx.fillStyle = palette.bad;
        ctx.globalAlpha = Math.max(0, Math.min(1, hotWallWeight * (0.22 + 0.14 * Math.sin(time * 9))));
        ctx.fillRect(270 + camX + wallShakeX, 32 + camY + wallShakeY, 3, H - 64);
        ctx.restore();
      }
      if (calmWallWeight > 0.03 && wallCalm) {
        ctx.save();
        ctx.globalAlpha = calmWallWeight;
        ctx.drawImage(wallCalm, 272 + camX + wallShakeX, 28 + camY + wallShakeY, 18, H - 56);
        ctx.restore();
      }

      drawRacks(camX, camY, sapiWeight, rapiraWeight, activeCount);
      drawTransientEffects(camX, camY);
      drawTechnicians(camX, camY);
      drawPopups();

      /* Minimal inline canvas captions */
      ctx.font = '500 11px ' + palette.mono;
      ctx.fillStyle = palette.inkMuted;
      ctx.fillText('HTTP TRAFFIC', 18, 22);
      ctx.fillStyle = (sapiWeight >= 0.5 || (rapiraWeight >= 0.5 && isRapiraDegraded)) ? palette.bad : palette.good;
      ctx.fillText('PROXY / LB', 248, 22);
      if (sapiWeight > 0.35) {
        ctx.save();
        ctx.globalAlpha = Math.max(0, Math.min(1, sapiWeight));
        ctx.fillStyle = palette.inkMuted;
        ctx.fillText('6 NODES · SATURATED', 548, 22);
        ctx.restore();
      }
      if (rapiraWeight > 0.35) {
        ctx.save();
        ctx.globalAlpha = Math.max(0, Math.min(1, rapiraWeight));
        ctx.fillStyle = isRapiraDegraded ? palette.bad : palette.inkMuted;
        ctx.fillText(activeCount + ' ACTIVE · ' + standbyCount + ' STANDBY', 546, 22);
        ctx.fillStyle = isRapiraDegraded ? palette.bad : palette.good;
        ctx.fillText(isRapiraDegraded ? '500 ERR' : '200 OK', isRapiraDegraded ? W - 70 : W - 64, 22);
        ctx.restore();
      }
      if (replacedCount > 0) {
        ctx.fillStyle = palette.bad;
        ctx.fillText('COST -' + replacedCount + 'k$', W - 104, H - 10);
      }

      ctx.restore();
    }

    function setMode(nextMode, manual) {
      if (!applyMode(nextMode, manual)) return;
      if (mode === 'rapira') {
        reconcileRapiraFleet(undefined, false);
      } else {
        failoverPopups = [];
        errorPopups = [];
      }
      if (reducedMotion) {
        for (var ri = 0; ri < 30; ri += 1) {
          step(0.04);
        }
        render();
      }
    }

    resize();
    rebake();
    reset();
    render();

    return {
      fig: fig,
      setVisible: function (v) { visible = v; },
      isVisible: function () { return visible; },
      tick: function (dt) {
        if (!visible || reducedMotion) return;
        step(dt);
        render();
      },
      onTheme: function () {
        rebake();
        render();
      },
      onResize: function () {
        resize();
        render();
      },
      onMode: setMode,
      onReplay: function () {
        playSfx('toggle');
        reset();
      },
      onReducedMotion: function () {
        clearTransientEffects();
        rapiraStress = 0;
        rapiraOutage = 0;
        var hadDown = false;
        for (var ri = 0; ri < racks.length; ri += 1) {
          if (racks[ri].state !== 'intact') {
            completeReplacement(racks[ri]);
            hadDown = true;
          } else {
            racks[ri].recoil = 0;
            racks[ri].crackAnim = 1;
            racks[ri].flash = 0;
            racks[ri].installFlash = 0;
            racks[ri].failoverFlash = 0;
          }
        }
        if (!hadDown) reconcileRapiraFleet(undefined, false);
        render();
      },
    };
  }

  /* Distance from point (px, py) to line segment (ax, ay)-(bx, by). */
  function distToSegment(px, py, ax, ay, bx, by) {
    var abx = bx - ax;
    var aby = by - ay;
    var denom = abx * abx + aby * aby;
    var t = denom > 0 ? Math.max(0, Math.min(1, ((px - ax) * abx + (py - ay) * aby) / denom)) : 0;
    return Math.hypot(px - (ax + t * abx), py - (ay + t * aby));
  }

  /* Bake a staggered halftone duelist warrior holding or throwing a rapier. */
  function bakeWarriorPlate(w, h, palette, pose) {
    var scale = 2;
    var c = makeOffscreen(w * scale, h * scale);
    if (!c || typeof c.getContext !== 'function') return null;
    var g = c.getContext('2d');
    if (!g) return null;
    g.scale(scale, scale);

    var pitch = 1.6;
    var rows = Math.ceil(h / pitch);
    var cols = Math.ceil(w / pitch);
    var isThrow = pose === 'throw';

    for (var r = 0; r < rows; r += 1) {
      var py = r * pitch + pitch * 0.5;
      var offset = (r % 2 === 1) ? pitch * 0.5 : 0;
      for (var col = 0; col < cols; col += 1) {
        var px = col * pitch + offset + pitch * 0.5;
        var lum = 0;
        var isAccent = false;

        /* Flowing helmet plume sweeping left */
        var plumeDist = isThrow
          ? distToSegment(px, py, 24, 5, 8, 8)
          : distToSegment(px, py, 21, 5, 11, 9);
        if (plumeDist < 2.2) {
          lum = 0.96;
          isAccent = true;
        }

        /* Helmet dome with dark visor slit */
        var hx = isThrow ? 26 : 23;
        var hy = 9;
        var hDist = Math.hypot(px - hx, py - hy);
        if (hDist <= 4.7) {
          var visor = px >= hx + 1.4 && px <= hx + 4.8 && py >= hy - 0.8 && py <= hy + 1.2;
          if (!visor) {
            lum = Math.max(lum, (px > hx && py < hy) ? 0.98 : 0.72);
          }
        }

        /* Flowing cape behind shoulders */
        var capeD1 = isThrow
          ? distToSegment(px, py, 22, 14, 5, 22)
          : distToSegment(px, py, 20, 14, 8, 24);
        var capeD2 = isThrow
          ? distToSegment(px, py, 22, 17, 7, 26)
          : distToSegment(px, py, 20, 17, 10, 26);
        if (capeD1 < 2.5 || capeD2 < 2.0) {
          lum = Math.max(lum, 0.54);
          if (capeD1 < 1.3 && px < 16) isAccent = true;
        }

        /* Armored breastplate / torso */
        var torsoD = isThrow
          ? distToSegment(px, py, 26, 15, 20, 24)
          : distToSegment(px, py, 23, 14.5, 21, 24.5);
        if (torsoD < 3.5) {
          lum = Math.max(lum, px >= (isThrow ? 25 : 22) ? 0.94 : 0.68);
        }

        /* Fencing stance legs */
        var backLeg = isThrow
          ? distToSegment(px, py, 19, 24, 9, 34)
          : distToSegment(px, py, 19, 24, 14, 34);
        var frontLeg = isThrow
          ? Math.min(distToSegment(px, py, 23, 24, 31, 29), distToSegment(px, py, 31, 29, 34, 34))
          : distToSegment(px, py, 23, 24, 29, 34);
        if (backLeg < 2.0 || frontLeg < 2.1) {
          lum = Math.max(lum, 0.82);
        }

        /* Arms: cocked back preparing vs extended straight right throwing */
        var armMain = isThrow
          ? distToSegment(px, py, 27, 15, 42, 15.5)
          : Math.min(distToSegment(px, py, 21, 15.5, 13, 18), distToSegment(px, py, 13, 18, 16, 13));
        var armOff = isThrow
          ? distToSegment(px, py, 21, 15.5, 12, 12.5)
          : distToSegment(px, py, 25, 16, 33, 17);
        if (armMain < 1.9 || armOff < 1.7) {
          lum = Math.max(lum, 0.92);
        }

        /* Diagonal copper sash belt */
        if (distToSegment(px, py, 18, 22, 26, 23) < 1.3 && torsoD < 3.5) {
          isAccent = true;
          lum = 0.95;
        }

        if (lum <= 0.04) continue;
        var j = 1 + hash2(col, r, isThrow ? 53 : 29) * 0.14;
        var v = Math.max(0, Math.min(1, lum * j));
        var side = pitch * Math.min(1.08, Math.sqrt(v));
        g.fillStyle = isAccent ? palette.accent : palette.inkStrong;
        g.globalAlpha = Math.min(1, v * (palette.isLight ? 1.45 : 1.75));
        g.fillRect(px - side * 0.5, py - side * 0.5, side, side);
      }
    }
    g.globalAlpha = 1;
    return c;
  }

  /* Bake a detailed staggered halftone zombie target facing left (4-frame shamble + recoil hit). */
  function bakeZombiePlate(w, h, palette, pose, frameIdx) {
    var scale = 2;
    var c = makeOffscreen(w * scale, h * scale);
    if (!c || typeof c.getContext !== 'function') return null;
    var g = c.getContext('2d');
    if (!g) return null;
    g.scale(scale, scale);

    var pitch = 1.05;
    var rows = Math.ceil(h / pitch);
    var cols = Math.ceil(w / pitch);
    var isHit = pose === 'hit';
    var idx = frameIdx || 0;
    var ph = isHit ? 0 : (idx / 4) * Math.PI * 2;
    var sn = Math.sin(ph);
    var cs = Math.cos(ph);
    var bob = isHit ? 0 : -Math.abs(cs) * 0.85;
    var ox = isHit ? 2.4 : 0;
    var darkTone = palette.isLight ? palette.inkStrong : palette.inkMuted;
    var lightAccent = palette.isLight ? palette.inkMuted : palette.inkStrong;
    var skinCap = palette.isLight ? 0.92 : 0.90;
    var coatCap = palette.isLight ? 0.90 : 0.88;

    /* Helper: proportional, natural drooping or braced zombie hand continuous from wrist */
    function sampleHand(px, py, wx, wy, mode, isNear) {
      var inWrist = distToSegment(px, py, wx + 0.8, wy, wx - 0.8, wy + 0.1) < (isNear ? 1.0 : 0.92);
      var palmX = wx - 1.2;
      var palmY = wy + (mode === 'brace' ? -0.2 : 0.35);
      var inPalm = Math.hypot((px - palmX) * 0.9, (py - palmY) * 1.15) < (isNear ? 1.2 : 1.1);
      var fTop, fMid, thumb;
      if (mode === 'brace') {
        /* Compact open-palm flinch hand (short curved fingers, no splayed spikes) */
        fTop = distToSegment(px, py, palmX - 0.5, palmY - 0.5, palmX - 2.0, palmY - 1.5) < 0.55;
        fMid = distToSegment(px, py, palmX - 0.7, palmY + 0.3, palmX - 2.3, palmY + 0.2) < 0.55;
        thumb = distToSegment(px, py, palmX + 0.2, palmY - 0.6, palmX + 0.1, palmY - 1.9) < 0.52;
      } else {
        /* Natural shambling zombie hand: knuckles arch gently into two curved drooping fingers + thumb */
        var idx1 = distToSegment(px, py, palmX - 0.5, palmY - 0.25, palmX - 1.8, palmY + 0.25) < 0.54;
        var idx2 = distToSegment(px, py, palmX - 1.8, palmY + 0.25, palmX - 2.4, palmY + 1.35) < 0.50;
        var mid1 = distToSegment(px, py, palmX - 0.3, palmY + 0.65, palmX - 1.4, palmY + 1.55) < 0.54;
        var mid2 = distToSegment(px, py, palmX - 1.4, palmY + 1.55, palmX - 1.6, palmY + 2.45) < 0.48;
        fTop = idx1 || idx2;
        fMid = mid1 || mid2;
        thumb = distToSegment(px, py, palmX + 0.4, palmY + 0.55, palmX + 0.2, palmY + 1.65) < 0.48;
      }
      if (!(inWrist || inPalm || fTop || fMid || thumb)) return null;
      var litTip = fTop || fMid;
      return {
        lum: isNear ? (litTip ? 0.94 : 0.82) : (litTip ? 0.78 : 0.68),
        color: palette.sage,
        cap: skinCap,
      };
    }

    /* Smooth gait joint coordinates across 4 frames (or braced recoil on hit) */
    var hipY = 29.8 + bob;
    var fFootX = isHit ? 16.0 : (21.0 + sn * 4.4);
    var fFootY = isHit ? 40.4 : (40.4 - Math.max(0, cs) * 1.4);
    var bFootX = isHit ? 31.8 : (26.8 - sn * 4.4);
    var bFootY = isHit ? 40.4 : (40.4 - Math.max(0, -cs) * 1.4);
    var fHipX = 21.8;
    var bHipX = 27.2;
    var fKneeX = (fHipX + fFootX) * 0.5 - 1.2;
    var fKneeY = (hipY + fFootY) * 0.5 - 0.4;
    var bKneeX = (bHipX + bFootX) * 0.5 - 0.6;
    var bKneeY = (hipY + bFootY) * 0.5 - 0.4;

    /* Far (background) arm: reaches straight forward higher up; flinches up-left on hit */
    var uShX = 19.6 + ox * 0.45;
    var uShY = 18.4 + bob;
    var uElbX = isHit ? 14.8 : (14.0 + sn * 0.6);
    var uElbY = isHit ? 17.4 : (17.6 + bob - cs * 0.45);
    var uWrX = isHit ? 10.6 : (9.2 + sn * 0.9);
    var uWrY = isHit ? 14.2 : (17.5 + bob - cs * 0.6);

    /* Near (foreground) arm: hangs to natural elbow beside ribs, reaches forward lower; pulls back on hit */
    var nShX = 25.0 + ox * 0.45;
    var nShY = 20.2 + bob;
    var nElbX = isHit ? 22.8 : (20.2 - sn * 0.5);
    var nElbY = isHit ? 25.2 : (24.2 + bob + cs * 0.45);
    var nWrX = isHit ? 14.6 : (13.2 - sn * 0.8);
    var nWrY = isHit ? 23.2 : (22.6 + bob + cs * 0.55);

    /* Curled elephant trunk points: hanging J-curve in shamble, trumpeting C-curve on hit */
    var headL = 17.0 + ox;
    var headR = 31.6 + ox;
    var tb = isHit ? 0 : cs * 0.45;
    var trunkPts = isHit
      ? [
          [headL + 0.5, 10.4 + bob, 1.80],
          [headL - 3.6, 10.0 + bob, 1.50],
          [headL - 6.4, 7.6 + bob, 1.24],
          [headL - 6.0, 5.1 + bob, 1.02],
          [headL - 4.4, 4.7 + bob, 0.90],
        ]
      : [
          [headL + 0.6, 10.4 + bob, 1.82],
          [headL - 2.8, 11.7 + bob + tb * 0.4, 1.54],
          [headL - 5.2, 13.3 + bob + tb, 1.30],
          [headL - 7.8, 12.6 + bob + tb, 1.08],
          [headL - 8.2, 10.9 + bob + tb * 0.8, 0.94],
        ];

    for (var r = 0; r < rows; r += 1) {
      var py = r * pitch + pitch * 0.5;
      var offset = (r % 2 === 1) ? pitch * 0.5 : 0;
      for (var col = 0; col < cols; col += 1) {
        var px = col * pitch + offset + pitch * 0.5;
        var lum = 0;
        var color = palette.inkStrong;
        var alphaCap = 1;

        /* 1. Back leg and heavy platform boot */
        var lBack = Math.min(
          distToSegment(px, py, bHipX, hipY, bKneeX, bKneeY),
          distToSegment(px, py, bKneeX, bKneeY, bFootX, bFootY)
        );
        if (lBack < 2.45 && py >= hipY - 0.8 && py <= bFootY + 0.4) {
          lum = px < bKneeX ? 0.56 : 0.40;
          color = palette.slate;
          alphaCap = palette.isLight ? 0.68 : 0.72;
        }
        if (py >= bFootY - 1.0 && py <= bFootY + 2.8 && px >= bFootX - 5.0 && px <= bFootX + 2.4) {
          var bSole = py >= bFootY + 1.3;
          var bArch = py >= bFootY + 1.8 && px >= bFootX - 1.1 && px <= bFootX + 0.4;
          if (!bArch) {
            lum = bSole ? 0.90 : 0.70;
            color = bSole ? palette.inkStrong : darkTone;
            alphaCap = 0.90;
          }
        }

        /* 2. Far outstretched arm and connected drooping/braced hand (behind torso) */
        var uHand = sampleHand(px, py, uWrX, uWrY, isHit ? 'brace' : 'shamble', false);
        if (uHand) {
          lum = uHand.lum;
          color = uHand.color;
          alphaCap = uHand.cap;
        }
        var uArmD = Math.min(
          distToSegment(px, py, uShX, uShY, uElbX, uElbY),
          distToSegment(px, py, uElbX, uElbY, uWrX + 0.8, uWrY)
        );
        if (uArmD < 1.55 && px >= uWrX + 0.2) {
          var uRim = px <= uWrX + 1.4;
          lum = uRim ? 0.56 : (py < uElbY ? 0.64 : 0.46);
          color = uRim ? darkTone : palette.slate;
          alphaCap = 0.78;
        }

        /* 3. Front bent leg with torn knee patch and platform boot */
        var lFront = Math.min(
          distToSegment(px, py, fHipX, hipY, fKneeX, fKneeY),
          distToSegment(px, py, fKneeX, fKneeY, fFootX, fFootY)
        );
        if (lFront < 2.6 && py >= hipY - 0.8 && py <= fFootY + 0.3) {
          var kneeTear = Math.hypot(px - (fKneeX - 0.8), py - fKneeY) < 1.3;
          if (kneeTear) {
            lum = 0.92;
            color = palette.sage;
            alphaCap = skinCap;
          } else {
            lum = px < fKneeX + 0.6 ? 0.90 : 0.66;
            color = palette.slate;
            alphaCap = coatCap;
          }
        }
        if (py >= fFootY - 1.0 && py <= fFootY + 2.9 && px >= fFootX - 5.4 && px <= fFootX + 2.2) {
          var fSole = py >= fFootY + 1.3;
          var fArch = py >= fFootY + 1.8 && px >= fFootX - 1.4 && px <= fFootX + 0.3;
          var fBuckle = px >= fFootX - 2.5 && px <= fFootX - 0.8 && py >= fFootY - 0.4 && py <= fFootY + 0.7;
          var fToe = px <= fFootX - 3.3 && py >= fFootY && py < fFootY + 1.3;
          if (!fArch) {
            if (fBuckle) {
              lum = 0.98;
              color = palette.warn;
              alphaCap = 0.96;
            } else {
              lum = fSole ? 0.96 : (fToe ? 0.88 : 0.74);
              color = (fSole || fToe) ? palette.inkStrong : darkTone;
              alphaCap = 0.95;
            }
          }
        }

        /* 4. Hunched tattered coat torso */
        var torsoTop = 17.0 + bob;
        var lean = isHit ? (30.0 + bob - py) * 0.14 : (py < 23.0 + bob ? (23.0 + bob - py) * 0.1 : 0);
        var coatL = 17.8 + lean;
        var coatR = 32.6 + (py < 24.0 + bob ? Math.sin((py - torsoTop) * 0.42) * 1.4 : 0) + lean * 0.5;
        var hemCut = 29.2 + bob + ((Math.floor(px * 0.95) % 3 === 0) ? 2.1 : ((Math.floor(px * 0.95) % 3 === 1) ? 0.8 : -0.4));
        if (py >= torsoTop && py <= hemCut && px >= coatL && px <= coatR) {
          var inChestV = py <= torsoTop + 5.6 && px >= coatL + 1.8 && px <= coatL + 5.4 - (py - torsoTop) * 0.48;
          var inLapel = py <= torsoTop + 6.4 && (
            (px >= coatL && px < coatL + 1.9) ||
            (px > coatL + 5.0 - (py - torsoTop) * 0.42 && px <= coatL + 6.8 - (py - torsoTop) * 0.35)
          );
          var onBelt = py >= torsoTop + 9.2 && py <= torsoTop + 10.6;
          var onBuckle = onBelt && px >= coatL + 3.4 && px <= coatL + 5.8;
          var onPatch = px >= coatR - 5.4 && px <= coatR - 1.6 && py >= torsoTop + 4.8 && py <= torsoTop + 8.0;
          var patchEdge = onPatch && (px < coatR - 4.5 || px > coatR - 2.4 || py < torsoTop + 5.6 || py > torsoTop + 7.2);

          if (onBuckle) {
            lum = 0.98;
            color = palette.warn;
            alphaCap = 0.98;
          } else if (onBelt) {
            lum = 0.84;
            color = darkTone;
            alphaCap = 0.94;
          } else if (inChestV) {
            var ribGap = Math.abs(py - (torsoTop + 2.2)) < 0.5 || Math.abs(py - (torsoTop + 4.0)) < 0.5;
            if (ribGap) {
              lum = 0;
            } else {
              lum = 0.88;
              color = lightAccent;
              alphaCap = 0.92;
            }
          } else if (inLapel) {
            lum = 0.82;
            color = darkTone;
            alphaCap = 0.92;
          } else if (patchEdge) {
            lum = 0.78;
            color = darkTone;
            alphaCap = 0.88;
          } else if (onPatch) {
            lum = 0.62;
            color = palette.sage;
            alphaCap = 0.78;
          } else {
            var shade = px < coatL + 7.2 ? 0.90 : (px < coatL + 11.4 ? 0.72 : 0.52);
            lum = py > hemCut - 1.4 ? shade * 0.8 : shade;
            color = palette.slate;
            alphaCap = coatCap;
          }
        }

        /* 5. Thick hunched neck and protruding metallic electrodes/bolts */
        if (py >= 14.4 + bob && py <= 17.6 + bob) {
          var neckX0 = 21.2 + ox;
          var neckX1 = 28.4 + ox;
          if (px >= neckX0 && px <= neckX1) {
            var tendon = Math.abs(px - (24.0 + ox)) < 0.7;
            lum = tendon ? 0.52 : (px < 24.8 + ox ? 0.78 : 0.60);
            color = palette.sage;
            alphaCap = skinCap;
          }
          if (py >= 15.0 + bob && py <= 17.0 + bob) {
            var leftBolt = px >= 15.6 + ox && px < neckX0;
            var rightBolt = px > neckX1 && px <= 34.0 + ox;
            if (leftBolt || rightBolt) {
              var isCap = px <= 17.6 + ox || px >= 31.9 + ox;
              var isFlange = (px >= 17.6 + ox && px <= 18.7 + ox) || (px >= 30.8 + ox && px <= 31.9 + ox);
              if (isCap) {
                lum = 0.98;
                color = (isHit && py < 16.0 + bob) ? palette.warn : palette.accent;
                alphaCap = 0.98;
              } else if (isFlange) {
                lum = 0.96;
                color = palette.inkStrong;
                alphaCap = 0.96;
              } else {
                var thread = Math.floor(px * 1.4) % 2 === 0;
                lum = thread ? 0.88 : 0.58;
                color = lightAccent;
                alphaCap = 0.92;
              }
            }
          }
        }

        /* 6. Sculpted flat-topped head with brow, eye socket, scar stitches & teeth */
        var headTop = 2.6 + bob;
        var headBot = 14.9 + bob;
        var inHeadMain = px >= headL && px <= headR && py >= headTop && py <= headBot;
        var inBrowOverhang = px >= headL - 1.2 && px < headL && py >= 6.4 + bob && py <= 8.4 + bob;
        var inEar = px > headR && px <= headR + 1.8 && py >= 8.6 + bob && py <= 11.8 + bob;
        if (inHeadMain || inBrowOverhang || inEar) {
          var jawTrim = py > 12.6 + bob && px > headR - (py - (12.6 + bob)) * 1.1;
          if (!jawTrim) {
            var hairlineY = 5.4 + bob + ((Math.floor(px * 0.9) % 3 === 0) ? 1.0 : ((Math.floor(px * 0.9) % 3 === 1) ? 0.3 : -0.3));
            var isSideburn = px >= headR - 2.6 && py >= 5.0 + bob && py <= 9.6 + bob;
            var isHair = (py <= hairlineY && !inBrowOverhang && !inEar) || isSideburn;
            var isHairRim = py <= 3.3 + bob && px >= headL + 0.8 && px <= headR - 0.8;
            var inEyeSocket = px >= headL + 0.6 && px <= headL + 5.2 && py >= 8.1 + bob && py <= 10.6 + bob;
            var inPupil = px >= headL + 1.3 && px <= headL + 3.4 && py >= 8.7 + bob && py <= 10.0 + bob;
            var isScarLine = Math.abs(py - (6.8 + bob + (px - (headL + 6.5)) * 0.14)) < 0.55 && px >= headL + 6.0 && px <= headR - 2.6;
            var isStitchTick = py >= 6.0 + bob && py <= 8.3 + bob && (
              Math.abs(px - (headL + 7.4)) < 0.55 ||
              Math.abs(px - (headL + 9.4)) < 0.55 ||
              Math.abs(px - (headL + 11.4)) < 0.55
            );
            var isCheekShadow = px >= headL + 4.4 && px <= headL + 7.4 && py >= 10.6 + bob && py <= 11.9 + bob;
            var mouthTop = (isHit ? 11.9 : 12.4) + bob;
            var mouthBot = (isHit ? 14.3 : 13.7) + bob;
            var inMouth = px >= headL + 0.2 && px <= headL + 6.2 && py >= mouthTop && py <= mouthBot;

            if (isHair) {
              if (palette.isLight) {
                lum = isHairRim ? 0.98 : 0.90;
                color = palette.inkStrong;
                alphaCap = 0.96;
              } else {
                lum = isHairRim ? 0.85 : 0.56;
                color = isHairRim ? palette.inkStrong : palette.inkMuted;
                alphaCap = isHairRim ? 0.88 : 0.78;
              }
            } else if (inPupil) {
              lum = 0.98;
              color = isHit ? palette.bad : palette.warn;
              alphaCap = 0.98;
            } else if (inEyeSocket) {
              if (palette.isLight) {
                lum = 0.92;
                color = palette.inkStrong;
                alphaCap = 0.92;
              } else {
                lum = 0;
              }
            } else if (isStitchTick) {
              lum = 0.92;
              color = palette.inkStrong;
              alphaCap = 0.90;
            } else if (isScarLine) {
              if (palette.isLight) {
                lum = 0.88;
                color = palette.inkStrong;
                alphaCap = 0.92;
              } else {
                lum = 0;
              }
            } else if (inMouth) {
              var isTooth = (py <= mouthTop + 0.85 || (isHit && py >= mouthBot - 0.8)) && (Math.floor(px * 1.15) % 2 === 0);
              if (isTooth) {
                lum = 0.94;
                color = palette.isLight ? palette.inkMuted : palette.inkStrong;
                alphaCap = 0.94;
              } else if (palette.isLight) {
                lum = 0.90;
                color = palette.inkStrong;
                alphaCap = 0.92;
              } else {
                lum = 0;
              }
            } else {
              var faceShade = (inBrowOverhang || px < headL + 4.8) ? 0.96 : (isCheekShadow ? 0.52 : (inEar ? 0.68 : (px < headL + 9.5 ? 0.82 : 0.64)));
              lum = faceShade;
              color = palette.sage;
              alphaCap = skinCap;
            }
          }
        }

        /* 7. Curled elephant trunk extending naturally from face */
        var bestTrunkNd = 99;
        var bestTrunkS = 0;
        var bestTrunkDy = 0;
        for (var ti = 0; ti < trunkPts.length - 1; ti += 1) {
          var ta = trunkPts[ti];
          var tc = trunkPts[ti + 1];
          var tdx = tc[0] - ta[0];
          var tdy = tc[1] - ta[1];
          var tDen = tdx * tdx + tdy * tdy;
          var tu = tDen > 0 ? Math.max(0, Math.min(1, ((px - ta[0]) * tdx + (py - ta[1]) * tdy) / tDen)) : 0;
          var tqx = ta[0] + tu * tdx;
          var tqy = ta[1] + tu * tdy;
          var tRad = ta[2] + (tc[2] - ta[2]) * tu;
          var tNd = Math.hypot(px - tqx, py - tqy) / tRad;
          if (tNd < bestTrunkNd) {
            bestTrunkNd = tNd;
            bestTrunkS = ti + tu;
            bestTrunkDy = (py - tqy) / tRad;
          }
        }
        if (bestTrunkNd <= 1.0) {
          var isWrinkle = bestTrunkDy < 0.25 && (
            Math.abs(bestTrunkS - 0.78) < 0.14 ||
            Math.abs(bestTrunkS - 1.56) < 0.14 ||
            Math.abs(bestTrunkS - 2.34) < 0.14
          );
          var isTipNostril = bestTrunkS > 3.74 && bestTrunkNd < 0.52;
          if (isTipNostril) {
            if (palette.isLight) {
              lum = 0.85;
              color = palette.inkStrong;
              alphaCap = 0.90;
            } else {
              lum = 0;
            }
          } else if (isWrinkle) {
            lum = palette.isLight ? 0.50 : 0.58;
            color = palette.isLight ? palette.inkStrong : palette.sage;
            alphaCap = 0.84;
          } else {
            lum = bestTrunkDy < 0 ? 0.96 : 0.72;
            color = palette.sage;
            alphaCap = skinCap;
          }
        }

        /* 8. Near (foreground) articulated arm with subtle shadow edge over coat and connected hand */
        var nHand = sampleHand(px, py, nWrX, nWrY, isHit ? 'brace' : 'shamble', true);
        if (nHand) {
          lum = nHand.lum;
          color = nHand.color;
          alphaCap = nHand.cap;
        }
        var nArmD = Math.min(
          distToSegment(px, py, nShX, nShY, nElbX, nElbY),
          distToSegment(px, py, nElbX, nElbY, nWrX + 0.9, nWrY)
        );
        if (nArmD >= 1.68 && nArmD < 2.25 && px >= nWrX + 1.0 && px <= nShX + 1.5 && py >= nShY) {
          /* Crisp dark crease separating foreground sleeve from coat body */
          if (palette.isLight) {
            lum = 0.76;
            color = palette.inkStrong;
            alphaCap = 0.75;
          } else {
            lum = 0;
          }
        } else if (nArmD < 1.68 && px >= nWrX + 0.2) {
          var nRim = px <= nWrX + 1.5;
          var elbowCrease = Math.hypot(px - nElbX, py - (nElbY - 0.5)) < 0.75;
          if (nRim) {
            lum = 0.74;
            color = darkTone;
            alphaCap = 0.90;
          } else if (elbowCrease) {
            lum = 0.50;
            color = darkTone;
            alphaCap = 0.84;
          } else {
            lum = py < nElbY ? 0.96 : 0.76;
            color = palette.slate;
            alphaCap = coatCap;
          }
        }

        if (lum <= 0.04) continue;
        var j = 1 + hash2(col, r, isHit ? 89 : (71 + idx * 5)) * 0.10;
        var v = Math.max(0, Math.min(1, lum * j));
        var side = pitch * Math.min(1.06, Math.sqrt(v));
        g.fillStyle = color;
        g.globalAlpha = Math.max(0, Math.min(alphaCap, v * (palette.isLight ? 1.32 : 1.48)));
        g.fillRect(px - side * 0.5, py - side * 0.5, side, side);
      }
    }
    g.globalAlpha = 1;
    return c;
  }

  /* Draw a slender thrown rapier pointing toward (tipX, tipY). */
  function drawRapier(ctx, tipX, tipY, len, angle, bladeColor, guardColor, trailLen, alpha) {
    var dx = Math.cos(angle);
    var dy = Math.sin(angle);
    var nx = -dy;
    var ny = dx;

    var guardX = tipX - dx * len;
    var guardY = tipY - dy * len;
    var pommelX = tipX - dx * (len + 11);
    var pommelY = tipY - dy * (len + 11);
    var tailX = pommelX - dx * trailLen;
    var tailY = pommelY - dy * trailLen;

    ctx.save();
    /* Velocity streak tail behind pommel */
    if (trailLen > 2) {
      ctx.strokeStyle = bladeColor;
      ctx.globalAlpha = alpha * 0.35;
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(tailX, tailY);
      ctx.lineTo(pommelX, pommelY);
      ctx.stroke();
    }

    /* Slender tapered needle blade */
    ctx.strokeStyle = bladeColor;
    ctx.globalAlpha = alpha;
    ctx.lineWidth = 2.0;
    ctx.beginPath();
    ctx.moveTo(guardX, guardY);
    ctx.lineTo(tipX - dx * len * 0.35, tipY - dy * len * 0.35);
    ctx.stroke();

    ctx.lineWidth = 1.05;
    ctx.beginPath();
    ctx.moveTo(tipX - dx * len * 0.38, tipY - dy * len * 0.38);
    ctx.lineTo(tipX, tipY);
    ctx.stroke();

    /* Grip & pommel */
    ctx.strokeStyle = guardColor;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(pommelX, pommelY);
    ctx.lineTo(guardX, guardY);
    ctx.stroke();
    ctx.fillStyle = guardColor;
    ctx.fillRect(pommelX - 1.4, pommelY - 1.4, 2.8, 2.8);

    /* Cupped bell crossguard */
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(guardX + nx * 5.2, guardY + ny * 5.2);
    ctx.lineTo(guardX - nx * 5.2, guardY - ny * 5.2);
    ctx.stroke();
    ctx.fillRect(guardX + dx * 1.4 - 1.8, guardY + dy * 1.4 - 1.8, 3.6, 3.6);

    /* Sharp tip glint */
    ctx.fillStyle = bladeColor;
    ctx.fillRect(tipX - 1, tipY - 1, 2, 2);
    ctx.restore();
  }

  /* Simulation 2: Halftone warriors throwing rapiers down 4 worker lanes */
  function createModeLanesSim(fig, canvas) {
    var ctx = typeof canvas.getContext === 'function' ? canvas.getContext('2d') : null;
    if (!ctx) return null;

    var W = 960;
    var H = 228;
    var ZOMBIE_W = 46;
    var ZOMBIE_H = 44;
    var dpr = 1;
    var palette = readPalette();
    var mode = fig.dataset.mode || 'dispatcher';
    var time = 0;
    var visible = true;
    var wReady = null;
    var wThrow = null;
    var zShamble = [];
    var zHit = null;
    var lastPaletteKey = '';

    function rebake() {
      palette = readPalette();
      var key = [
        palette.isLight ? 'L' : 'D',
        palette.bg,
        palette.inkStrong,
        palette.inkMuted,
        palette.accent,
        palette.bad,
        palette.warn,
        palette.sage,
        palette.slate,
      ].join('|');
      if (key === lastPaletteKey && wReady && zHit) return;
      lastPaletteKey = key;
      wReady = bakeWarriorPlate(48, 38, palette, 'ready');
      wThrow = bakeWarriorPlate(48, 38, palette, 'throw');
      zShamble = [];
      for (var zi = 0; zi < 4; zi += 1) {
        zShamble.push(bakeZombiePlate(ZOMBIE_W, ZOMBIE_H, palette, 'shamble', zi));
      }
      zHit = bakeZombiePlate(ZOMBIE_W, ZOMBIE_H, palette, 'hit', 0);
    }

    function drawLaneZombie(laneIdx, zombieX, cy, isHit) {
      var sprite = isHit
        ? zHit
        : (zShamble.length ? zShamble[Math.floor((((time * 3.4 + laneIdx * 1.7) % (Math.PI * 2)) / (Math.PI * 2)) * zShamble.length) % zShamble.length] : null);
      if (!sprite) return;
      var swayX = isHit ? 3.2 : Math.sin(time * 3.4 + laneIdx * 1.7) * 1.3;
      var swayY = isHit ? 0 : Math.cos(time * 3.4 + laneIdx * 1.7) * 0.6;
      ctx.drawImage(sprite, zombieX + swayX, cy - ZOMBIE_H * 0.5 + swayY, ZOMBIE_W, ZOMBIE_H);
    }

    function resize() {
      dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = Math.round(W * dpr);
      canvas.height = Math.round(H * dpr);
    }

    function render() {
      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.fillStyle = palette.bg;
      ctx.fillRect(0, 0, W, H);

      var railL = 94;
      var railR = W - 22;
      var zombieX = railR - ZOMBIE_W + 2;
      var targetX = zombieX + 12;
      var handX = railL + 48;
      var flightSpan = targetX - handX;
      var laneCount = 4;

      ctx.font = '500 11px ' + palette.mono;
      for (var i = 0; i < laneCount; i += 1) {
        var cy = 34 + i * 50;
        ctx.fillStyle = palette.inkMuted;
        ctx.fillText('WORKER-' + i, 16, cy + 4);

        /* Subtle staggered lane guide dots */
        ctx.fillStyle = palette.outline;
        for (var gx = railL + 50; gx < targetX - 4; gx += 12) {
          ctx.fillRect(gx, cy, 2, 1);
        }

        if (mode === 'classic') {
          var period = 2.6;
          var ph = ((time + i * 0.62) % period) / period;
          var isForging = ph < 0.38;
          drawLaneZombie(i, zombieX, cy, ph >= 0.86);

          /* Queued waiting request pips behind warrior */
          for (var q = 0; q < 3; q += 1) {
            ctx.fillStyle = palette.warn;
            ctx.globalAlpha = 0.42 + 0.25 * Math.sin(time * 5 + q + i);
            ctx.fillRect(railL - 6 - q * 6, cy - 2, 3, 4);
          }
          ctx.globalAlpha = 1;

          var wSprite = isForging ? wReady : wThrow;
          if (wSprite) {
            ctx.drawImage(wSprite, railL + 2, cy - 19, 48, 38);
          }

          if (isForging) {
            var forgeRatio = ph / 0.38;
            /* Thin amber forge progress bar under warrior feet */
            ctx.fillStyle = palette.outline;
            ctx.fillRect(railL + 8, cy + 17, 36, 2.5);
            ctx.fillStyle = palette.warn;
            ctx.fillRect(railL + 8, cy + 17, 36 * forgeRatio, 2.5);

            /* Rising amber forge sparks around cocked hand */
            for (var fs = 0; fs < 3; fs += 1) {
              var spPhase = ((time * 4 + fs * 0.33 + i) % 1);
              ctx.fillStyle = palette.warn;
              ctx.globalAlpha = 1 - spPhase;
              ctx.fillRect(railL + 14 + fs * 4, cy - 6 - spPhase * 12, 2.5, 2.5);
            }
            ctx.globalAlpha = 1;
          } else if (ph < 0.86) {
            var ft = (ph - 0.38) / 0.48;
            var rx = handX + 18 + ft * (flightSpan - 18);
            var ry = cy - 3 - Math.sin(ft * Math.PI) * 5;
            var ang = -Math.cos(ft * Math.PI) * 0.04;
            drawRapier(ctx, rx, ry, 38, ang, palette.inkStrong, palette.warn, 24, 0.96);
          } else {
            var fade = 1 - (ph - 0.86) / 0.14;
            drawRapier(ctx, targetX, cy - 2, 34, 0.03, palette.inkMuted, palette.warn, 0, fade * 0.72);
            drawBurstCross(ctx, targetX, cy - 2, 5.5, palette.warn, fade * 0.9);
          }
        } else if (mode === 'worker') {
          var wPeriod = 1.45;
          var wph = ((time + i * 0.36) % wPeriod) / wPeriod;
          var wt = wph >= 0.16 ? (wph - 0.16) / 0.84 : 0;
          drawLaneZombie(i, zombieX, cy, wph >= 0.16 && wt >= 0.82);

          /* Persistent green armed bar at left of warrior */
          ctx.fillStyle = palette.good;
          ctx.fillRect(railL - 2, cy - 12, 3.5, 24);

          var wPose = wph < 0.16 ? wReady : wThrow;
          if (wPose) {
            ctx.drawImage(wPose, railL + 2, cy - 19, 48, 38);
          }

          if (wph >= 0.16) {
            var wx = handX + 18 + Math.min(1, wt / 0.82) * (flightSpan - 18);
            var wy = cy - 2 - Math.sin(Math.min(1, wt / 0.82) * Math.PI) * 4;
            var wAng = wt < 0.82 ? -Math.cos((wt / 0.82) * Math.PI) * 0.03 : 0.015;
            if (wt < 0.82) {
              drawRapier(ctx, wx, wy, 40, wAng, palette.inkStrong, palette.accent, 34, 0.96);
            } else {
              var imp = 1 - (wt - 0.82) / 0.18;
              drawRapier(ctx, targetX, cy - 2, 36, 0.02, palette.inkStrong, palette.accent, 0, imp * 0.85);
              drawStarPulse(ctx, targetX, cy - 2, 6.5, palette.accent, imp);
            }
          }
        } else {
          /* Dispatcher: persistent armed bar + rapid multi-rapier volleys per lane */
          var dHit = false;
          for (var hSub = -1; hSub <= 1; hSub += 1) {
            var hSpeed = 0.72 + hSub * 0.08;
            for (var hf = 0; hf < 2; hf += 1) {
              var hfp = (time * hSpeed + i * 0.21 + (hSub + 1) * 0.31 + hf * 0.5) % 1;
              if (hfp > 0.84) { dHit = true; break; }
            }
            if (dHit) break;
          }
          drawLaneZombie(i, zombieX, cy, dHit);

          ctx.fillStyle = palette.good;
          ctx.fillRect(railL - 2, cy - 15, 3.5, 30);

          var recoil = Math.sin(time * 16 + i * 1.4) * 1.2;
          if (wThrow) {
            ctx.drawImage(wThrow, railL + 2 + recoil, cy - 19, 48, 38);
          }

          for (var sub = -1; sub <= 1; sub += 1) {
            var sy = cy + sub * 10;
            var fSpeed = 0.72 + sub * 0.08;
            var bColor = sub === 0 ? palette.accent : palette.inkStrong;
            var gColor = sub === 0 ? palette.good : palette.accent;
            for (var f = 0; f < 2; f += 1) {
              var fp = (time * fSpeed + i * 0.21 + (sub + 1) * 0.31 + f * 0.5) % 1;
              var launchX = handX + 48;
              var fx = launchX + fp * (targetX - launchX);
              var fy = sy - Math.sin(fp * Math.PI) * 3.5;
              var fAng = sub * 0.022 - Math.cos(fp * Math.PI) * 0.02;
              var fLen = sub === 0 ? 40 : 35;
              var fTrail = Math.max(0, Math.min(36, fx - fLen - 11 - (handX - 2)));
              drawRapier(ctx, fx, fy, fLen, fAng, bColor, gColor, fTrail, sub === 0 ? 0.98 : 0.82);
              if (fp > 0.91) {
                drawStarPulse(ctx, targetX, sy, 5.5, sub === 0 ? palette.good : palette.accent, 0.95);
              }
            }
          }
        }
      }

      /* Legend row along bottom edge */
      ctx.font = '500 10px ' + palette.mono;
      if (mode === 'classic') {
        ctx.fillStyle = palette.warn;
        ctx.fillRect(railL, H - 15, 10, 6);
        ctx.fillStyle = palette.inkMuted;
        ctx.fillText('FORGE/BOOT EVERY REQUEST · 1 RAPIER IN FLIGHT PER WARRIOR', railL + 16, H - 9);
      } else if (mode === 'worker') {
        ctx.fillStyle = palette.good;
        ctx.fillRect(railL, H - 15, 4, 8);
        ctx.fillStyle = palette.inkMuted;
        ctx.fillText('ARMED ONCE · STEADY SINGLE-RAPIER THROWS PER WORKER', railL + 12, H - 9);
      } else {
        ctx.fillStyle = palette.good;
        ctx.fillRect(railL, H - 15, 4, 8);
        ctx.fillStyle = palette.inkMuted;
        ctx.fillText('ARMED ONCE · OVERLAPPING MULTI-RAPIER VOLLEYS (UP TO 128 FIBERS / WORKER)', railL + 12, H - 9);
      }

      ctx.restore();
    }

    resize();
    rebake();
    if (reducedMotion) time = 1.6;
    render();

    return {
      fig: fig,
      setVisible: function (v) { visible = v; },
      isVisible: function () { return visible; },
      tick: function (dt) {
        if (!visible || reducedMotion) return;
        mode = fig.dataset.mode || 'dispatcher';
        time += dt;
        render();
      },
      onTheme: function () {
        rebake();
        render();
      },
      onResize: function () {
        resize();
        render();
      },
      onMode: function (nextMode) {
        mode = nextMode || 'dispatcher';
        render();
      },
      onReplay: function () {
        playSfx('toggle');
        time = reducedMotion ? 1.6 : 0;
        render();
      },
    };
  }

  /* Verified per-workload GCP benchmark data (run 20261221T202144Z-ci-383f840). */
  var BENCH_DATA = {
    hello: {
      sustainedRate: '200k req/s',
      steps: [['p50', 2.00], ['p90', 2.98], ['p99', 3.82], ['p99.9', 5.69], ['max', 8.88]],
      modes: [
        ['Dispatcher', 469824, '3.82 ms', 'good'],
        ['Worker', 433460, '3.84 ms', 'accent'],
        ['Dispatcher + OTel', 407843, '4.14 ms', 'amber'],
        ['Classic', 84976, '2.91 ms', 'muted'],
      ],
      cpu: 42,
      subCpu: ['LOADER CPU', 43],
    },
    static: {
      sustainedRate: '150k req/s',
      steps: [['p50', 1.26], ['p90', 2.18], ['p99', 3.03], ['p99.9', 5.20], ['max', 7.02]],
      modes: [
        ['Peak capacity', 473185, '95% cpu', 'good'],
        ['Sustained rate', 148219, '3.03 ms', 'accent'],
      ],
      cpu: 45,
      subCpu: ['LOADER PEAK', 93],
    },
    grpc: {
      sustainedRate: '153k req/s',
      steps: [['p50', 3.32], ['p90', 4.77], ['p99', 5.37], ['p99.9', 6.47], ['max', 8.63]],
      modes: [
        ['Dispatcher (h2c)', 164071, '5.37 ms', 'good'],
        ['Dispatcher + OTel', 158911, '5.83 ms', 'accent'],
      ],
      cpu: 48,
      subCpu: ['LOADER CPU', 24],
    },
    web: {
      sustainedRate: '34k req/s',
      steps: [['p50', 0.96], ['p90', 1.57], ['p99', 1.98], ['p99.9', 2.27], ['max', 5.30]],
      modes: [
        ['Dispatcher', 97590, '1.98 ms', 'good'],
        ['Dispatcher + OTel', 94617, '2.01 ms', 'accent'],
        ['Worker', 69540, '1.99 ms', 'muted'],
      ],
      cpu: 28,
      subCpu: ['LOADER CPU', 15],
    },
    db: {
      sustainedRate: '32k req/s',
      steps: [['p50', 1.13], ['p90', 1.93], ['p99', 2.54], ['p99.9', 3.08], ['max', 10.11]],
      modes: [
        ['Dispatcher + Fibers', 51390, '2.54 ms', 'good'],
        ['Dispatcher', 42800, '2.56 ms', 'accent'],
        ['Worker', 41790, '2.57 ms', 'muted'],
      ],
      cpu: 37,
      subCpu: ['POSTGRES CPU', 66],
    },
  };

  function formatInt(n) {
    return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  }

  /* Simulation 3: Per-workload staggered-halftone latency staircase & capacity readout */
  function createBenchTelemetrySim(fig, canvas) {
    var ctx = typeof canvas.getContext === 'function' ? canvas.getContext('2d') : null;
    if (!ctx) return null;

    var W = 960;
    var H = 236;
    var dpr = 1;
    var palette = readPalette();
    var mode = BENCH_DATA[fig.dataset.mode] ? fig.dataset.mode : 'hello';
    var time = 0;
    var visible = true;

    function rebake() {
      palette = readPalette();
    }

    function resize() {
      dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = Math.round(W * dpr);
      canvas.height = Math.round(H * dpr);
    }

    function drawDotMeter(x, y, label, pct, color) {
      ctx.font = '500 10px ' + palette.mono;
      ctx.fillStyle = palette.inkMuted;
      ctx.fillText(label, x, y);
      var pctTxt = pct + '%';
      ctx.fillStyle = color;
      ctx.fillText(pctTxt, x + 132 - pctTxt.length * 6, y);

      var cells = 16;
      var lit = Math.round((pct / 100) * cells);
      for (var c = 0; c < cells; c += 1) {
        var cx = x + c * 8.4;
        if (c < lit) {
          ctx.fillStyle = color;
          ctx.globalAlpha = 0.85;
        } else {
          ctx.fillStyle = palette.outline;
          ctx.globalAlpha = 1;
        }
        ctx.fillRect(cx, y + 6, 5.5, 9);
      }
      ctx.globalAlpha = 1;
    }

    function render() {
      var data = BENCH_DATA[mode] || BENCH_DATA.hello;
      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.fillStyle = palette.bg;
      ctx.fillRect(0, 0, W, H);

      /* Left panel: Stepped halftone latency staircase */
      var chartL = 20;
      var chartR = 500;
      var chartTop = 58;
      var chartBot = 194;
      var chartH = chartBot - chartTop;
      var stepW = (chartR - chartL) / data.steps.length;
      var maxLat = data.steps[data.steps.length - 1][1] * 1.06;

      ctx.font = '500 10px ' + palette.mono;
      ctx.fillStyle = palette.inkMuted;
      ctx.fillText('LATENCY PROFILE · ' + data.sustainedRate.toUpperCase() + ' SUSTAINED', chartL, 22);

      for (var i = 0; i < data.steps.length; i += 1) {
        var lbl = data.steps[i][0];
        var val = data.steps[i][1];
        var isP99 = lbl === 'p99';
        var sx = chartL + i * stepW;
        var sh = Math.max(16, (val / maxLat) * chartH);
        var sy = chartBot - sh;
        var pitch = 3.2;
        var rows = Math.ceil(sh / pitch);
        var cols = Math.floor((stepW - 4) / pitch);
        var baseCol = isP99 ? palette.accent : palette.inkStrong;

        ctx.fillStyle = baseCol;
        for (var r = 0; r < rows; r += 1) {
          var dy = r * pitch;
          var py = sy + dy + pitch * 0.5;
          if (py >= chartBot - 1) continue;
          var fracDown = dy / sh;
          var shift = (r % 2 === 1) ? pitch * 0.5 : 0;
          for (var col = 0; col < cols; col += 1) {
            var px = sx + 2 + col * pitch + shift + pitch * 0.5;
            if (px > sx + stepW - 2) continue;
            var j = 1 + hash2(col + i * 17, r, 107) * 0.16;
            var pulse = reducedMotion ? 1 : (1 + 0.08 * Math.sin(time * 2.2 + col * 0.4 + r * 0.3));
            var v = Math.max(0.16, Math.min(1, (0.92 - fracDown * 0.68) * j * pulse));
            var side = pitch * Math.min(1.0, Math.sqrt(v));
            ctx.globalAlpha = Math.min(1, v * (isP99 ? 0.92 : (palette.isLight ? 0.72 : 0.78)));
            ctx.fillRect(px - side * 0.5, py - side * 0.5, side, side);
          }
        }
        ctx.globalAlpha = 1;

        /* Crisp step top hairline */
        ctx.fillStyle = baseCol;
        ctx.fillRect(sx + 1, sy, stepW - 2, 2.2);

        /* Value label above step & percentile label below baseline */
        var valTxt = val.toFixed(2) + ' ms';
        ctx.font = '500 10px ' + palette.mono;
        ctx.fillStyle = isP99 ? palette.accent : palette.inkStrong;
        ctx.fillText(valTxt, sx + (stepW - valTxt.length * 6) * 0.5, sy - 8);

        ctx.fillStyle = isP99 ? palette.accent : palette.inkMuted;
        ctx.fillText(lbl, sx + (stepW - lbl.length * 6) * 0.5, 212);
      }

      ctx.fillStyle = palette.outline;
      ctx.fillRect(chartL, chartBot, chartR - chartL, 1);

      /* Center divider hairline */
      ctx.fillStyle = palette.outline;
      ctx.fillRect(520, 16, 1, H - 32);

      /* Right panel: Within-workload capacity halftone bars */
      var rightL = 540;
      var rightW = 400;
      ctx.font = '500 10px ' + palette.mono;
      ctx.fillStyle = palette.inkMuted;
      ctx.fillText('MODE CAPACITY (WITHIN WORKLOAD)', rightL, 22);

      var maxCap = data.modes[0][1];
      for (var mi = 0; mi < data.modes.length; mi += 1) {
        var row = data.modes[mi];
        var mName = row[0];
        var mCap = row[1];
        var mLat = row[2];
        var mTone = row[3];
        var ry = 44 + mi * 32;
        var barCol = mTone === 'good'
          ? palette.good
          : (mTone === 'accent' ? palette.accent : (mTone === 'amber' ? palette.warn : palette.inkMuted));

        ctx.font = '500 11px ' + palette.mono;
        ctx.fillStyle = palette.inkStrong;
        ctx.fillText(mName, rightL, ry + 8);
        var statTxt = formatInt(mCap) + ' req/s · ' + mLat;
        ctx.fillStyle = mi === 0 ? palette.inkStrong : palette.inkMuted;
        ctx.fillText(statTxt, rightL + rightW - statTxt.length * 6.4, ry + 8);

        /* Subtle track dots */
        ctx.fillStyle = palette.outline;
        for (var tx = rightL; tx < rightL + rightW; tx += 8) {
          ctx.fillRect(tx, ry + 18, 2, 2);
        }

        /* Halftone bar fill scaled to THIS workload's peak only */
        var fillW = Math.max(12, (mCap / maxCap) * rightW);
        var bp = 2.5;
        var bRows = 4;
        var bCols = Math.ceil(fillW / bp);
        ctx.fillStyle = barCol;
        for (var br = 0; br < bRows; br += 1) {
          var bpy = ry + 13 + br * bp + bp * 0.5;
          var bShift = (br % 2 === 1) ? bp * 0.5 : 0;
          for (var bc = 0; bc < bCols; bc += 1) {
            var bpx = rightL + bc * bp + bShift + bp * 0.5;
            if (bpx > rightL + fillW) continue;
            var bv = 0.85 + hash2(bc, br + mi * 7, 139) * 0.14;
            var bs = bp * Math.min(0.95, Math.sqrt(Math.max(0.2, bv)));
            ctx.globalAlpha = Math.min(0.95, bv * (mTone === 'muted' ? 0.65 : 0.92));
            ctx.fillRect(bpx - bs * 0.5, bpy - bs * 0.5, bs, bs);
          }
        }
        ctx.globalAlpha = 1;
      }

      /* Bottom utilization dot-matrix meters and 0 ERRORS stamp */
      drawDotMeter(rightL, 196, 'SERVER CPU', data.cpu, data.cpu < 60 ? palette.good : palette.accent);
      drawDotMeter(rightL + 154, 196, data.subCpu[0], data.subCpu[1], data.subCpu[1] >= 80 ? palette.warn : palette.inkStrong);

      ctx.strokeStyle = palette.good;
      ctx.lineWidth = 1;
      ctx.strokeRect(850, 192, 90, 22);
      ctx.font = '500 10px ' + palette.mono;
      ctx.fillStyle = palette.good;
      ctx.fillText('0 ERRORS', 870, 206);

      ctx.restore();
    }

    resize();
    rebake();
    render();

    return {
      fig: fig,
      setVisible: function (v) { visible = v; },
      isVisible: function () { return visible; },
      tick: function (dt) {
        if (!visible || reducedMotion) return;
        time += dt;
        render();
      },
      onTheme: function () {
        rebake();
        render();
      },
      onResize: function () {
        resize();
        render();
      },
      onMode: function (nextMode) {
        if (BENCH_DATA[nextMode]) mode = nextMode;
        render();
      },
      onReplay: function () {
        playSfx('toggle');
        time = 0;
        render();
      },
    };
  }

  /* Mount simulations present on page */
  var loadFigures = doc.querySelectorAll('[data-sim="server-load"]');
  for (var li = 0; li < loadFigures.length; li += 1) {
    var lc = loadFigures[li].querySelector('canvas');
    if (lc) {
      var lSim = createServerLoadSim(loadFigures[li], lc);
      if (lSim) sims.push(lSim);
    }
  }

  var modeFigures = doc.querySelectorAll('[data-sim="mode-lanes"]');
  for (var mi = 0; mi < modeFigures.length; mi += 1) {
    var mc = modeFigures[mi].querySelector('canvas');
    if (mc) {
      var mSim = createModeLanesSim(modeFigures[mi], mc);
      if (mSim) sims.push(mSim);
    }
  }

  var benchFigures = doc.querySelectorAll('[data-sim="bench-telemetry"]');
  for (var bi = 0; bi < benchFigures.length; bi += 1) {
    var bc = benchFigures[bi].querySelector('canvas');
    if (bc) {
      var bSim = createBenchTelemetrySim(benchFigures[bi], bc);
      if (bSim) sims.push(bSim);
    }
  }

  if (!sims.length) return;

  /* Pause off-screen simulations via IntersectionObserver */
  if (typeof window.IntersectionObserver === 'function') {
    var io = new window.IntersectionObserver(function (entries) {
      for (var i = 0; i < entries.length; i += 1) {
        for (var j = 0; j < sims.length; j += 1) {
          if (sims[j].fig === entries[i].target) {
            var isVis = Boolean(entries[i].isIntersecting);
            sims[j].setVisible(isVis);
            if (isVis) {
              sims[j].onResize();
              startLoop();
            }
          }
        }
      }
    });
    for (var oi = 0; oi < sims.length; oi += 1) {
      io.observe(sims[oi].fig);
    }
  }

  function hasVisibleSim() {
    for (var i = 0; i < sims.length; i += 1) {
      if (typeof sims[i].isVisible === 'function' && sims[i].isVisible()) return true;
    }
    return false;
  }

  /* Single shared rAF loop (not started under reduced motion or when off screen) */
  var rafId = 0;
  var lastTs = 0;

  function frame(ts) {
    rafId = 0;
    if (doc.hidden || reducedMotion || !hasVisibleSim()) return;
    var dt = lastTs ? Math.min(0.05, Math.max(0.001, (ts - lastTs) / 1000)) : 0.016;
    lastTs = ts;
    for (var i = 0; i < sims.length; i += 1) {
      sims[i].tick(dt);
    }
    if (hasVisibleSim() && typeof window.requestAnimationFrame === 'function') {
      rafId = window.requestAnimationFrame(frame);
    }
  }

  function startLoop() {
    if (reducedMotion || doc.hidden || rafId || !hasVisibleSim() || typeof window.requestAnimationFrame !== 'function') return;
    lastTs = 0;
    rafId = window.requestAnimationFrame(frame);
  }

  startLoop();

  doc.addEventListener('visibilitychange', function () {
    if (doc.hidden) {
      if (rafId && typeof window.cancelAnimationFrame === 'function') {
        window.cancelAnimationFrame(rafId);
      }
      rafId = 0;
    } else {
      for (var i = 0; i < sims.length; i += 1) {
        sims[i].onResize();
      }
      startLoop();
    }
  });

  if (reducedMql && typeof reducedMql.addEventListener === 'function') {
    reducedMql.addEventListener('change', function (e) {
      reducedMotion = Boolean(e.matches);
      if (reducedMotion) {
        if (rafId && typeof window.cancelAnimationFrame === 'function') {
          window.cancelAnimationFrame(rafId);
          rafId = 0;
        }
        for (var i = 0; i < sims.length; i += 1) {
          if (typeof sims[i].onReducedMotion === 'function') sims[i].onReducedMotion();
        }
      } else {
        startLoop();
      }
    });
  }

  window.addEventListener('rapira:theme-change', function () {
    for (var i = 0; i < sims.length; i += 1) {
      sims[i].onTheme();
    }
  });

  window.addEventListener('resize', function () {
    for (var i = 0; i < sims.length; i += 1) {
      sims[i].onResize();
    }
  });

  window.addEventListener('pageshow', function () {
    for (var i = 0; i < sims.length; i += 1) {
      sims[i].onTheme();
      sims[i].onResize();
    }
    startLoop();
  });

  function findSim(fig) {
    if (!fig) return null;
    for (var i = 0; i < sims.length; i += 1) {
      if (sims[i].fig === fig) return sims[i];
    }
    return null;
  }

  /* Delegated clicks for simulation mode tabs and replay buttons */
  doc.addEventListener('click', function (event) {
    var target = event.target instanceof Element ? event.target : null;
    if (!target) return;

    var simModeBtn = target.closest('[data-sim-mode]');
    if (simModeBtn) {
      var sim = findSim(simModeBtn.closest('[data-sim]'));
      if (sim && typeof sim.onMode === 'function') {
        sim.onMode(simModeBtn.getAttribute('data-sim-mode'), true);
      }
      return;
    }

    var figModeBtn = target.closest('[data-figure-mode]');
    if (figModeBtn) {
      var mSim = findSim(figModeBtn.closest('[data-sim]'));
      if (mSim && typeof mSim.onMode === 'function') {
        mSim.onMode(figModeBtn.getAttribute('data-figure-mode'), true);
      }
      return;
    }

    var replayBtn = target.closest('[data-sim-replay]');
    if (replayBtn) {
      var rSim = findSim(replayBtn.closest('[data-sim]'));
      if (rSim && typeof rSim.onReplay === 'function') {
        rSim.onReplay();
      }
    }
  });
})();
