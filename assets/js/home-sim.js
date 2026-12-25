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

  /* Bake a staggered brick halftone server blade plate onto an offscreen canvas. */
  function bakeServerPlate(w, h, palette, standby) {
    var scale = 2;
    var c = makeOffscreen(w * scale, h * scale);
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

    g.fillStyle = palette.inkStrong;
    var rows = Math.ceil(h / pitch);
    var cols = Math.ceil(w / pitch);

    for (var r = 0; r < rows; r += 1) {
      var py = r * pitch + pitch * 0.5;
      var offset = (r % 2 === 1) ? pitch * 0.5 : 0;
      for (var col = 0; col < cols; col += 1) {
        var px = col * pitch + offset + pitch * 0.5;
        var lum = 0;
        var isEdge = false;

        /* Top beveled lid with subtle diagonal sheen */
        if (py >= 2 && py < bodyY) {
          var t = (py - 2) / (bodyY - 2);
          var leftSkew = bodyX + (1 - t) * sideW;
          var rightSkew = bodyX + bodyW + (1 - t) * sideW;
          if (px >= leftSkew && px <= rightSkew) {
            isEdge = px <= leftSkew + 2.5 || px >= rightSkew - 2.5 || py <= 4.2;
            lum = 0.72 - 0.18 * ((px - leftSkew) / bodyW) + (isEdge ? 0.28 : 0);
            /* Top cooling vent slots */
            if (!isEdge && py > 5.5 && py < 10.5 && Math.floor((px - leftSkew) / 6) % 2 === 0 && px > leftSkew + 10 && px < rightSkew - 12) {
              lum = 0.12;
            }
          }
        }

        /* Right depth bevel */
        if (py >= bodyY && py <= bodyY + bodyH && px >= bodyX + bodyW && px <= bodyX + bodyW + sideW) {
          var rt = (px - (bodyX + bodyW)) / sideW;
          var botSlope = bodyY + bodyH - rt * topH;
          if (py >= bodyY - rt * (topH - 2) && py <= botSlope) {
            lum = 0.28 - rt * 0.1;
            if (px >= bodyX + bodyW + sideW - 2.2) lum = 0.55;
          }
        }

        /* Front chassis & 4 horizontal drive bays */
        if (px >= bodyX && px <= bodyX + bodyW && py >= bodyY && py <= bodyY + bodyH) {
          var onBorder = px < bodyX + 2.2 || px > bodyX + bodyW - 2.2 || py < bodyY + 2.2 || py > bodyY + bodyH - 2.2;
          if (onBorder) {
            lum = 0.94;
            isEdge = true;
          } else {
            var inBay = false;
            for (var b = 0; b < bays; b += 1) {
              var by = bodyY + bezel + b * (bayH + bayGap);
              if (py >= by && py <= by + bayH && px >= bodyX + bezel && px <= bodyX + bodyW - bezel) {
                inBay = true;
                var bx = px - (bodyX + bezel);
                var bayInnerW = bodyW - bezel * 2;
                var bayLip = py < by + 1.8 || py > by + bayH - 1.5;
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
              lum = 0.44 - 0.1 * ((py - bodyY) / bodyH);
            }
          }
        }

        if (lum <= 0.03) continue;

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
    var dpr = 1;
    var palette = readPalette();
    var bladeW = 114;
    var bladeH = 82;
    var plateActive = null;
    var plateStandby = null;
    var wallHot = null;
    var wallCalm = null;
    var blend = mode === 'rapira' ? 1 : 0;
    var time = 0;
    var arrivalAcc = 0;
    var spawnIdx = 0;
    var visible = true;
    var particles = [];
    var sparks = [];
    var drops = [];

    /* 3x2 fleet coordinates; col 1 (indices 2 & 3) stay active in Rapira mode. */
    var racks = [
      { cx: 438, cy: 96, center: false, phase: 0.4 },
      { cx: 438, cy: 204, center: false, phase: 1.7 },
      { cx: 616, cy: 96, center: true, phase: 2.9 },
      { cx: 616, cy: 204, center: true, phase: 4.1 },
      { cx: 794, cy: 96, center: false, phase: 5.2 },
      { cx: 794, cy: 204, center: false, phase: 0.9 },
    ];

    function rebake() {
      palette = readPalette();
      plateActive = bakeServerPlate(bladeW, bladeH, palette, false);
      plateStandby = bakeServerPlate(bladeW, bladeH, palette, true);
      wallHot = bakeProxyWall(18, H - 56, palette, true);
      wallCalm = bakeProxyWall(18, H - 56, palette, false);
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
      };
    }

    function reset() {
      time = 0;
      arrivalAcc = 0;
      spawnIdx = 0;
      particles = [];
      sparks = [];
      drops = [];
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
      var targetBlend = mode === 'rapira' ? 1 : 0;
      if (reducedMotion) {
        blend = targetBlend;
      } else {
        blend += (targetBlend - blend) * Math.min(1, dt * 6.5);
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
        } else {
          /* Smooth laminar glide into active racks and exit */
          var activeRack = mode === 'rapira'
            ? (p.baseY < H * 0.5 ? racks[2] : racks[3])
            : racks[p.target];
          var aimY = p.x < activeRack.cx + 12
            ? activeRack.cy + ((i % 5) - 2) * 8
            : (p.baseY < H * 0.5 ? 92 : 204) + ((i % 7) - 3) * 11;
          var desiredVx = p.x > activeRack.cx + 30 ? 255 : 205;
          p.vx += (desiredVx - p.vx) * Math.min(1, dt * 4);
          p.vy += (aimY - p.y) * Math.min(1, dt * 7);
          p.vy *= 0.84;
          p.passed = true;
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

      /* Overload rising sparks and heat smoke on all 6 SAPI racks */
      if (sapiWeight > 0.15) {
        var emitCount = Math.random() < sapiWeight * 0.9 ? 2 : 0;
        for (var e = 0; e < emitCount; e += 1) {
          var rk = racks[Math.floor(Math.random() * racks.length)];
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
    }

    function render() {
      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.fillStyle = palette.bg;
      ctx.fillRect(0, 0, W, H);

      var sapiWeight = 1 - blend;
      var rapiraWeight = blend;

      /* Subtle lane baseline dots */
      ctx.fillStyle = palette.outline;
      for (var gx = 16; gx < W - 16; gx += 18) {
        ctx.fillRect(gx, 32, 2, 1);
        ctx.fillRect(gx, H - 32, 2, 1);
      }

      /* Calm laminar guide lines in Rapira mode */
      if (rapiraWeight > 0.05) {
        ctx.save();
        ctx.strokeStyle = palette.good;
        ctx.globalAlpha = rapiraWeight * 0.28;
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

      /* Incoming & outgoing request particles */
      for (var i = 0; i < particles.length; i += 1) {
        var p = particles[i];
        var tail = Math.min(26, p.vx * 0.065);
        var isRight = p.x > 665;
        var col = palette.inkStrong;
        if (sapiWeight > 0.5 && p.hot && p.x > 220) {
          col = palette.bad;
        } else if (rapiraWeight > 0.5 && isRight) {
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

      /* Proxy / LB pillar: congested in SAPI mode, calm pass-through in Rapira mode */
      if (sapiWeight > 0.03 && wallHot) {
        ctx.save();
        ctx.globalAlpha = sapiWeight;
        ctx.drawImage(wallHot, 272, 28, 18, H - 56);
        ctx.fillStyle = palette.bad;
        ctx.globalAlpha = sapiWeight * (0.22 + 0.14 * Math.sin(time * 9));
        ctx.fillRect(270, 32, 3, H - 64);
        ctx.restore();
      }
      if (rapiraWeight > 0.03 && wallCalm) {
        ctx.save();
        ctx.globalAlpha = rapiraWeight;
        ctx.drawImage(wallCalm, 272, 28, 18, H - 56);
        ctx.restore();
      }

      /* 6 halftone server blades */
      for (var ri = 0; ri < racks.length; ri += 1) {
        var rk = racks[ri];
        var isHot = sapiWeight > 0.35;
        var isActive = isHot || rk.center;
        var shakeAmp = isHot ? sapiWeight * 1.9 : 0;
        var sx = shakeAmp ? Math.sin(time * 38 + rk.phase * 7) * shakeAmp : 0;
        var sy = shakeAmp ? Math.cos(time * 43 + rk.phase * 5) * shakeAmp * 0.65 : 0;
        var bx = rk.cx - bladeW * 0.5 + sx;
        var by = rk.cy - bladeH * 0.5 + sy;

        var plate = isActive ? plateActive : plateStandby;
        if (plate) {
          ctx.save();
          ctx.globalAlpha = isActive ? 1 : (0.55 + 0.45 * sapiWeight);
          ctx.drawImage(plate, bx, by, bladeW, bladeH);
          ctx.restore();
        }

        /* Status LEDs on left column of front panel */
        if (isActive) {
          for (var led = 0; led < 4; led += 1) {
            var ly = by + 23 + led * 15;
            var lx = bx + 11;
            var blink = Math.sin(time * (isHot ? 18 : 2.2) + rk.phase + led * 1.4) > (isHot ? -0.2 : 0.1);
            if (isHot) {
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
      }

      /* Overload sparks & rising heat smoke */
      for (var si = 0; si < sparks.length; si += 1) {
        var sp = sparks[si];
        var sa = Math.max(0, sp.life / sp.max);
        ctx.fillStyle = sp.isRed ? palette.bad : palette.warn;
        ctx.globalAlpha = sa * 0.9;
        ctx.fillRect(sp.x, sp.y, sp.isRed ? 3 : 2, sp.isRed ? 5 : 2);
      }
      ctx.globalAlpha = 1;

      /* Dropped and timed-out request X markers at proxy load-balancer wall */
      for (var di = 0; di < drops.length; di += 1) {
        var dr = drops[di];
        drawBurstCross(ctx, dr.x, dr.y, 4.5, palette.bad, Math.max(0, dr.life / dr.max));
      }

      /* Minimal inline canvas captions */
      ctx.font = '500 11px ' + palette.mono;
      ctx.fillStyle = palette.inkMuted;
      ctx.fillText('HTTP TRAFFIC', 18, 22);
      ctx.fillStyle = sapiWeight >= 0.5 ? palette.bad : palette.good;
      ctx.fillText('PROXY / LB', 248, 22);
      if (sapiWeight > 0.35) {
        ctx.save();
        ctx.globalAlpha = sapiWeight;
        ctx.fillStyle = palette.inkMuted;
        ctx.fillText('6 NODES · SATURATED', 548, 22);
        ctx.restore();
      }
      if (rapiraWeight > 0.35) {
        ctx.save();
        ctx.globalAlpha = rapiraWeight;
        ctx.fillStyle = palette.inkMuted;
        ctx.fillText('2 ACTIVE · 4 STANDBY', 546, 22);
        ctx.fillStyle = palette.good;
        ctx.fillText('200 OK', W - 64, 22);
        ctx.restore();
      }

      ctx.restore();
    }

    function setMode(nextMode, manual) {
      if (!applyMode(nextMode, manual)) return;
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

  /* Bake a staggered halftone Frankenstein-style zombie target facing left. */
  function bakeZombiePlate(w, h, palette, pose) {
    var scale = 2;
    var c = makeOffscreen(w * scale, h * scale);
    if (!c || typeof c.getContext !== 'function') return null;
    var g = c.getContext('2d');
    if (!g) return null;
    g.scale(scale, scale);

    var pitch = 1.55;
    var rows = Math.ceil(h / pitch);
    var cols = Math.ceil(w / pitch);
    var isHit = pose === 'hit';
    var ox = isHit ? 2.5 : 0;

    for (var r = 0; r < rows; r += 1) {
      var py = r * pitch + pitch * 0.5;
      var offset = (r % 2 === 1) ? pitch * 0.5 : 0;
      for (var col = 0; col < cols; col += 1) {
        var px = col * pitch + offset + pitch * 0.5;
        var lum = 0;
        var color = palette.inkStrong;
        var alphaCap = 1;

        /* Flat-topped rectangular zombie head */
        if (px >= 12 + ox && px <= 25 + ox && py >= 4 && py <= 13) {
          var isHair = py <= (col % 2 === 0 ? 5.6 : 6.4);
          var isBrow = py > 6.2 && py <= 7.4 && px <= 20 + ox;
          var isEye = px >= 13.5 + ox && px <= 16.4 + ox && py >= 7.6 && py <= 9.6;
          var isScar = px >= 19.2 + ox && px <= 22.8 + ox && py >= 8.0 && py <= 9.5;
          var isMouth = px >= 12.6 + ox && px <= 17.5 + ox && py >= 11.2 && py <= 12.2;
          if (isHair || isBrow || isScar || isMouth) {
            lum = 0.94;
            color = palette.inkStrong;
          } else if (isEye) {
            if (isHit) {
              lum = 0.95;
              color = palette.inkStrong;
            } else {
              lum = 0.95;
              color = palette.warn;
              alphaCap = 0.92;
            }
          } else {
            lum = px < 19 + ox ? 0.9 : 0.62;
            color = palette.sage;
            alphaCap = palette.isLight ? 0.86 : 0.78;
          }
        }

        /* Signature metallic neck bolts */
        if (py >= 12.8 && py <= 15.2) {
          var inNeck = px >= 15 + ox && px <= 22 + ox;
          var inLeftBolt = px >= 9.5 + ox && px < 15 + ox;
          var inRightBolt = px > 22 + ox && px <= 27.5 + ox;
          if (inNeck) {
            lum = Math.max(lum, 0.7);
            color = palette.sage;
            alphaCap = palette.isLight ? 0.86 : 0.78;
          } else if (inLeftBolt || inRightBolt) {
            var isTip = px <= 11.0 + ox || px >= 26.0 + ox;
            lum = 0.96;
            color = isTip ? palette.accent : palette.inkStrong;
            alphaCap = 0.95;
          }
        }

        /* Hunched tattered coat torso */
        var leanShift = isHit ? (27 - py) * 0.14 : 0;
        if (py >= 15 && py <= 27 && px >= 12.5 + leanShift && px <= 25.5 + leanShift) {
          var isLapel = px >= 13 + leanShift && px <= 16.5 + leanShift && py <= 21;
          var isHem = py > 24 && col % 2 === 0;
          var isShirt = px >= 14 + leanShift && px <= 16 + leanShift && py >= 16 && py <= 20;
          if (isShirt) {
            lum = 0.78;
            color = palette.inkStrong;
            alphaCap = 0.9;
          } else if (isLapel || isHem) {
            lum = 0.9;
            color = palette.inkStrong;
            alphaCap = 0.95;
          } else {
            lum = px < 19 + leanShift ? 0.82 : 0.56;
            color = palette.slate;
            alphaCap = palette.isLight ? 0.86 : 0.78;
          }
        }

        /* Outstretched arms reaching left (parallel shamble vs startled recoil) */
        var a1 = isHit
          ? distToSegment(px, py, 14 + ox * 0.6, 16.8, 5, 11.5)
          : distToSegment(px, py, 14, 17.2, 3, 16.6);
        var a2 = isHit
          ? distToSegment(px, py, 15 + ox * 0.6, 19.6, 6.5, 15.6)
          : distToSegment(px, py, 15, 20.6, 4.5, 20.6);
        if (a1 < 1.85 || a2 < 1.7) {
          var isHand = isHit ? px < 8.5 : px <= 6.8;
          lum = Math.max(lum, isHand ? 0.92 : 0.8);
          color = isHand ? palette.sage : palette.slate;
          alphaCap = palette.isLight ? 0.86 : 0.78;
        }

        /* Lumbering bent legs & heavy platform boots */
        var lFront = Math.min(
          distToSegment(px, py, 16, 26.5, 14, 32),
          distToSegment(px, py, 14, 32, 13, 37.5)
        );
        var lBack = Math.min(
          distToSegment(px, py, 21, 26.5, 24, 32),
          distToSegment(px, py, 24, 32, 25, 37.5)
        );
        if (lFront < 2.2) {
          lum = Math.max(lum, 0.8);
          color = py >= 35.5 ? palette.inkStrong : palette.slate;
          alphaCap = py >= 35.5 ? 0.95 : (palette.isLight ? 0.86 : 0.78);
        } else if (lBack < 2.2) {
          lum = Math.max(lum, 0.72);
          color = palette.inkStrong;
          alphaCap = 0.92;
        }
        if (py >= 35.5 && py <= 38.2 && ((px >= 9.5 && px <= 15) || (px >= 22 && px <= 27.5))) {
          lum = 0.96;
          color = palette.inkStrong;
          alphaCap = 0.96;
        }

        if (lum <= 0.04) continue;
        var j = 1 + hash2(col, r, isHit ? 89 : 71) * 0.12;
        var v = Math.max(0, Math.min(1, lum * j));
        var side = pitch * Math.min(1.06, Math.sqrt(v));
        g.fillStyle = color;
        g.globalAlpha = Math.min(alphaCap, v * (palette.isLight ? 1.35 : 1.5));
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
    var dpr = 1;
    var palette = readPalette();
    var mode = fig.dataset.mode || 'dispatcher';
    var time = 0;
    var visible = true;
    var wReady = null;
    var wThrow = null;
    var zShamble = null;
    var zHit = null;

    function rebake() {
      palette = readPalette();
      wReady = bakeWarriorPlate(48, 38, palette, 'ready');
      wThrow = bakeWarriorPlate(48, 38, palette, 'throw');
      zShamble = bakeZombiePlate(34, 40, palette, 'shamble');
      zHit = bakeZombiePlate(34, 40, palette, 'hit');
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
      var zombieX = railR - 32;
      var targetX = zombieX + 6;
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
          var cHit = ph >= 0.86;
          var zSpriteC = cHit ? zHit : zShamble;
          if (zSpriteC) {
            var cSwayX = cHit ? 3.2 : Math.sin(time * 3.4 + i * 1.7) * 1.3;
            var cSwayY = cHit ? 0 : Math.cos(time * 3.4 + i * 1.7) * 0.6;
            ctx.drawImage(zSpriteC, zombieX + cSwayX, cy - 20 + cSwayY, 34, 40);
          }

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
          var wHit = wph >= 0.16 && wt >= 0.82;
          var zSpriteW = wHit ? zHit : zShamble;
          if (zSpriteW) {
            var wSwayX = wHit ? 3.2 : Math.sin(time * 3.4 + i * 1.7) * 1.3;
            var wSwayY = wHit ? 0 : Math.cos(time * 3.4 + i * 1.7) * 0.6;
            ctx.drawImage(zSpriteW, zombieX + wSwayX, cy - 20 + wSwayY, 34, 40);
          }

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
          var zSpriteD = dHit ? zHit : zShamble;
          if (zSpriteD) {
            var dSwayX = dHit ? 3.2 : Math.sin(time * 3.4 + i * 1.7) * 1.3;
            var dSwayY = dHit ? 0 : Math.cos(time * 3.4 + i * 1.7) * 0.6;
            ctx.drawImage(zSpriteD, zombieX + dSwayX, cy - 20 + dSwayY, 34, 40);
          }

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
      if (reducedMotion && rafId && typeof window.cancelAnimationFrame === 'function') {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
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
