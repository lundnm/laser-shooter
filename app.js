// Laser Shooter v5 "Holo-Scope" for Meta Ray-Ban Display (brief r4).
//
// - One screen: a holographic vector sniper scope fixed at the display center
//   (the display moves with the head, so looking is aiming) and the lifetime
//   score on top. The scope powers on in ~1 s at launch.
// - Select (pinch) on the scope fires one shot: a red plasma bolt with a
//   white-hot core and a fading trail flies from a lower corner (alternating
//   R, L, R...) to the crosshair in BOLT_MS, shrinking with distance. Points,
//   the combo step and the impact (flash, shockwave, sparks) land when it
//   arrives. Any number of bolts can be in flight. The scope is a native
//   <button>, so each select is exactly one `click`.
// - Every shot scores its combo multiplier. Shots within COMBO_MS of the
//   previous one build xN (cap x10); a pause of COMBO_MS resets to x1.
//   A 10-segment heat ring shows the streak and drains over the cool-off;
//   x10 is Overdrive (looks only). Each pinch kicks the scope (recoil).
// - Lifetime total under "laser-shooter:score" (same key as v1-v4, so the
//   owner's total carries over); only grows, no reset. Crossing 1K, 10K,
//   100K, 1M... sets off a milestone shockwave.
// - Battery: requestAnimationFrame runs only while something is moving, and
//   never while the page is hidden (bolts in flight then land at once, so no
//   points are lost).
//
// mount(root) scopes everything to its root (ids ls-*), so the modular HUD
// can host the shooter later.

const APP = 'laser-shooter';
export const COMBO_MS = 1000;     // "pinches within ~1 s build an xN combo"
export const COMBO_CAP = 10;
const BOLT_MS = 550;              // corner to crosshair (AC-2: ~550 ms)
const BOOT_MS = 1000;             // power-on (AC-1: 0.6-1.4 s)
const IMPACT_MS = 560;            // impact gone within ~600 ms (AC-3)
const RECOIL_MS = 180;            // AC-12: at most 200 ms
const MILESTONE_MS = 1600;        // AC-13: label ~1-2 s
const WAVE_MS = 1300;             // milestone shockwave
const TICK_MS = 33;               // score count-up step
const GAIN_MS = 180;              // score glow after a landed hit

// Colours. Scope: ice-white with a faint cyan tint; bolts: pure red (hue ~358)
// with a near-white core. Additive display: everything is light on black.
const ICE = 'rgb(222,248,255)';
const ICE_GLOW = 'rgba(80,200,255,0.22)';
const RED = 'rgb(255,38,44)';
const SEG_COL = (i) => (i < 4 ? [110, 225, 255] : i < 7 ? [255, 176, 60] : [255, 48, 44]);

// ------------------------------------------------------------------ helpers
export function readScore(prefix = APP) {
  try {
    const raw = localStorage.getItem(`${prefix}:score`);
    const n = raw == null ? 0 : Number(raw);
    return Number.isSafeInteger(n) && n >= 0 ? n : 0;   // empty or corrupt → 0
  } catch { return 0; }
}

/** "1,240" up to 999,999; then a short form that never overflows: 1.23M, 45.6M, 789M, 1.23B … */
export function formatScore(n) {
  if (n < 1e6) return n.toLocaleString('en-US');
  const units = [[1e15, 'Q'], [1e12, 'T'], [1e9, 'B'], [1e6, 'M']];
  for (const [v, s] of units) {
    if (n >= v) {
      const x = n / v;
      const digits = x >= 100 ? 0 : x >= 10 ? 1 : 2;
      const f = Math.floor(x * 10 ** digits) / 10 ** digits;   // never round up past the real total
      return f.toFixed(digits) + s;
    }
  }
  return String(n);
}

/** The largest milestone (1,000 or a higher power of ten) in (before, after], or 0. */
export function milestoneCrossed(before, after) {
  let hit = 0;
  for (let m = 1000; m <= after && m <= Number.MAX_SAFE_INTEGER; m *= 10) if (before < m) hit = m;
  return hit;
}
/** 1000 → "1K", 10000 → "10K", 1e6 → "1M", 1e9 → "1B" … */
export function milestoneLabel(m) {
  const units = [[1e15, 'Q'], [1e12, 'T'], [1e9, 'B'], [1e6, 'M'], [1e3, 'K']];
  for (const [v, s] of units) if (m >= v) return `${Math.round(m / v)}${s}`;
  return String(m);
}

function hash(a, b = 0) {
  let h = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
const easeOut = (p) => 1 - (1 - p) ** 3;
const rgba = (c, a) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;

/** The real viewport, with fallbacks (calculator v5 BUG-1: the glasses'
 *  WebView may report a tiny or late height). The display is square, so a
 *  collapsed or unknown height falls back to the width. */
export function measureViewport(doc = document) {
  const w0 = doc.defaultView, de = doc.documentElement, vv = w0.visualViewport;
  let w = Math.max(w0.innerWidth || 0, de.clientWidth || 0, (vv && vv.width) || 0);
  let h = Math.max(w0.innerHeight || 0, de.clientHeight || 0, (vv && vv.height) || 0);
  if (!w) w = 600;
  if (h < w * 0.6) h = w;
  return { w: Math.round(w), h: Math.round(h) };
}

// ------------------------------------------------------------ scope drawing
// All in CSS px around (c, c), with S = the short side of the view.
// Glow is drawn as a wide faint stroke under a crisp one (no per-frame
// shadowBlur), composited with 'lighter' so it adds like light on glass.
function glowStroke(ctx, w, col = ICE, glow = ICE_GLOW, gw = 7) {
  ctx.lineWidth = w + gw; ctx.strokeStyle = glow; ctx.stroke();
  ctx.lineWidth = w; ctx.strokeStyle = col; ctx.stroke();
}

/** The fixed part of the scope: ring, ring ticks, crosshair posts and wires,
 *  range ticks. `k` drives the power-on (all 1 = fully drawn). */
function drawScopeBody(ctx, c, S, k = { ring: 1, cross: 1, ticks: 1 }) {
  const r0 = 0.205 * S;
  ctx.lineCap = 'butt';
  // Outer ring, sweeping clockwise from the top during power-on.
  if (k.ring > 0) {
    ctx.beginPath();
    ctx.arc(c, c, r0, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * k.ring);
    glowStroke(ctx, 3);
  }
  // Ring ticks: every 10°, longer every 30°, skipping the posts.
  if (k.ticks > 0) {
    ctx.globalAlpha = k.ticks;
    for (let d = 0; d < 360; d += 10) {
      if (d % 90 === 0) continue;
      const a = (d * Math.PI) / 180, long = d % 30 === 0;
      const r1 = r0 - (long ? 0.03 : 0.016) * S;
      ctx.beginPath();
      ctx.moveTo(c + Math.cos(a) * (r0 - 1), c + Math.sin(a) * (r0 - 1));
      ctx.lineTo(c + Math.cos(a) * r1, c + Math.sin(a) * r1);
      glowStroke(ctx, long ? 3 : 2, ICE, ICE_GLOW, 4);
    }
    ctx.globalAlpha = 1;
  }
  // Crosshair: heavy outer posts, thin inner wires, a gap at the center.
  if (k.cross > 0) {
    const post = 0.105 * S, gap = 0.032 * S;
    const reach = r0 - (r0 - gap) * easeOut(k.cross);   // wires snap in from the ring
    for (let q = 0; q < 4; q++) {
      const dx = [1, 0, -1, 0][q], dy = [0, 1, 0, -1][q];
      ctx.beginPath();
      ctx.moveTo(c + dx * r0, c + dy * r0);
      ctx.lineTo(c + dx * Math.max(post, reach), c + dy * Math.max(post, reach));
      glowStroke(ctx, 7);
      if (reach < post) {
        ctx.beginPath();
        ctx.moveTo(c + dx * post, c + dy * post);
        ctx.lineTo(c + dx * reach, c + dy * reach);
        glowStroke(ctx, 3);
      }
    }
  }
  // Range ticks on the wires (mil marks), flickering on during power-on.
  if (k.ticks > 0 && k.cross >= 1) {
    ctx.globalAlpha = k.ticks;
    const marks = [0.05, 0.065, 0.08, 0.095];
    for (let q = 0; q < 4; q++) {
      const dx = [1, 0, -1, 0][q], dy = [0, 1, 0, -1][q];
      marks.forEach((m, i) => {
        const half = (i === 1 ? 0.02 : 0.012) * S, x = c + dx * m * S, y = c + dy * m * S;
        ctx.beginPath();
        ctx.moveTo(x - dy * half, y - dx * half);
        ctx.lineTo(x + dy * half, y + dx * half);
        glowStroke(ctx, 2, ICE, ICE_GLOW, 4);
      });
    }
    ctx.globalAlpha = 1;
  }
}

// --------------------------------------------------------------------- mount
export function mount(root, { storagePrefix = APP } = {}) {
  const doc = root.ownerDocument;
  const fx = root.querySelector('#ls-fx');
  const fire = root.querySelector('#ls-fire');
  const sight = root.querySelector('#ls-sight');
  const scoreEl = root.querySelector('#ls-score');
  const comboEl = root.querySelector('#ls-combo');
  const comboN = root.querySelector('#ls-combo-n');
  const mileEl = root.querySelector('#ls-milestone');
  const fctx = fx.getContext('2d');
  const sctx = sight.getContext('2d');
  const now = () => performance.now();

  let W = 600, H = 600, S = 600, cx = 300, cy = 300, D = 336, dpr = 1;
  let body = null;                                   // prerendered scope body (offscreen canvas)
  let total = readScore(storagePrefix);              // lifetime total (truth)
  let shown = total;                                 // digits on screen (count up to total)
  let combo = 0;                                     // streak by pinches (drives the heat ring)
  let shownCombo = 0;                                // combo as landed (what "xN" shows)
  let lastShot = -Infinity;
  let comboTimer = 0;
  let shots = 0;                                     // shots fired since mount (for tests)
  let gainUntil = 0, lastTick = 0;
  let bootT0 = now(), booting = true;
  let recoilT0 = -Infinity;
  let wave = null;                                   // milestone shockwave { t0 }
  let mileUntil = 0, mileCount = 0;
  const bolts = [];                                  // in flight: { id, t0, side, combo }
  const impacts = [];                                // landed: { id, t0, combo }
  let raf = 0;
  let frames = 0;

  // ---------------------------------------------------------------- layout
  function layout() {
    const vp = measureViewport(doc);
    W = root.clientWidth || vp.w; H = root.clientHeight || vp.h;
    if (H < W * 0.6) H = vp.h;                       // root collapsed: trust the measured view
    S = Math.min(W, H); cx = W / 2; cy = H / 2;
    dpr = Math.min(2, Math.max(1, window.devicePixelRatio || 1));
    fx.width = Math.round(W * dpr); fx.height = Math.round(H * dpr);
    fx.style.inlineSize = `${W}px`; fx.style.blockSize = `${H}px`;
    D = Math.round(0.56 * S);
    sight.width = sight.height = Math.round(D * dpr);
    fire.style.inlineSize = fire.style.blockSize = `${D}px`;
    fire.style.left = `${cx - D / 2}px`;
    fire.style.top = `${cy - D / 2}px`;
    // Prerender the fixed scope body once per size (with a soft real blur).
    body = doc.createElement('canvas');
    body.width = body.height = sight.width;
    const b = body.getContext('2d');
    b.setTransform(dpr, 0, 0, dpr, 0, 0);
    b.globalCompositeOperation = 'lighter';
    b.shadowColor = 'rgba(90,205,255,0.55)'; b.shadowBlur = 6 * dpr;
    drawScopeBody(b, D / 2, S);
    drawAll(now());
  }

  // ------------------------------------------------------------- the scope
  function heatFrac(t) { return combo >= 2 ? clamp01(1 - (t - lastShot) / COMBO_MS) : 0; }
  function overdrive() { return combo >= COMBO_CAP; }

  function drawScope(t) {
    const ctx = sctx, c = D / 2;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, sight.width, sight.height);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.globalCompositeOperation = 'lighter';
    const bt = booting ? clamp01((t - bootT0) / BOOT_MS) : 1;
    const od = overdrive();
    const pulse = od ? 0.5 + 0.5 * Math.sin(t / 70) : 0;
    const rp = clamp01((t - recoilT0) / RECOIL_MS);
    const kick = rp < 1 ? (rp < 0.18 ? rp / 0.18 : (1 - (rp - 0.18) / 0.82) ** 2) : 0;

    // Body: power-on sequence, then the prerendered layer.
    if (bt < 1) {
      drawScopeBody(ctx, c, S, {
        ring: easeOut(clamp01(bt / 0.45)),
        cross: clamp01((bt - 0.3) / 0.35),
        ticks: bt < 0.5 ? 0 : (hash(Math.floor(t / 45), 7) > 0.35 || bt > 0.8 ? clamp01((bt - 0.5) / 0.3) : 0.15),
      });
    } else {
      ctx.globalAlpha = 1 - 0.15 * kick;
      ctx.drawImage(body, 0, 0, D, D);
      ctx.globalAlpha = 1;
      if (kick > 0) {                                 // recoil: the ring flares
        ctx.beginPath(); ctx.arc(c, c, 0.205 * S, 0, Math.PI * 2);
        glowStroke(ctx, 2, `rgba(255,255,255,${0.6 * kick})`, `rgba(120,220,255,${0.35 * kick})`, 10);
      }
    }

    // Heat ring: 10 segments; unlit ones are faint outlines (they flick on
    // during power-on), lit ones fill and drain over the cool-off.
    const rh = 0.24 * S, seg = (Math.PI * 2) / 10, gapA = 0.09;
    const lit = combo >= 2 ? combo : 0, frac = heatFrac(t);
    for (let i = 0; i < 10; i++) {
      const a0 = -Math.PI / 2 + i * seg + gapA / 2, a1 = a0 + seg - gapA;
      const on = bt >= 1 || hash(i, 3) < clamp01((bt - 0.15) / 0.45);
      if (!on) continue;
      const col = od ? [255, 48, 44] : SEG_COL(i);
      ctx.beginPath(); ctx.arc(c, c, rh, a0, a1);
      glowStroke(ctx, 2, rgba(col, i < lit ? 0.75 : 0.32), rgba(col, 0.08), 4);
      if (i < lit && frac > 0) {
        ctx.beginPath(); ctx.arc(c, c, rh, a0, a0 + (a1 - a0) * frac);
        const w = od ? 7 + 3 * pulse : 7;
        glowStroke(ctx, w, rgba(od ? [255, 120 + 100 * pulse, 110 + 100 * pulse] : col, 1), rgba(col, od ? 0.3 + 0.25 * pulse : 0.25), 9);
      }
    }
    if (od && frac > 0) {                            // Overdrive halo
      ctx.beginPath(); ctx.arc(c, c, rh + 0.022 * S, 0, Math.PI * 2);
      ctx.lineWidth = 2; ctx.strokeStyle = `rgba(255,50,40,${(0.35 + 0.45 * pulse) * frac})`; ctx.stroke();
    }

    // Corner brackets: grow out during power-on, jump inward on recoil.
    const bb = clamp01((bt - 0.65) / 0.25);
    if (bb > 0) {
      const settle = bt < 1 ? 1 + 0.12 * Math.sin(bb * Math.PI) - 0.25 * (1 - bb) : 1;
      const h = (0.262 * S - 0.04 * S * kick) * settle, arm = 0.06 * S;
      const col = od ? `rgb(255,${90 + 80 * pulse},${80 + 60 * pulse})` : ICE;
      const glow = od ? 'rgba(255,40,40,0.35)' : ICE_GLOW;
      ctx.lineCap = 'square';
      for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        ctx.beginPath();
        ctx.moveTo(c + sx * (h - arm), c + sy * h);
        ctx.lineTo(c + sx * h, c + sy * h);
        ctx.lineTo(c + sx * h, c + sy * (h - arm));
        ctx.globalAlpha = bb;
        glowStroke(ctx, 4, col, glow, 7);
        ctx.globalAlpha = 1;
      }
      ctx.lineCap = 'butt';
    }

    // Center dot: ignites last (a flash that settles), pulses in Overdrive.
    const dp = clamp01((bt - 0.8) / 0.2);
    if (dp > 0) {
      const ign = bt < 1 ? 1 + 1.6 * (1 - dp) : 1;
      const rd = 0.011 * S * ign * (1 + 0.35 * pulse);
      const g = ctx.createRadialGradient(c, c, 0, c, c, rd * 3.2);
      g.addColorStop(0, 'rgba(255,60,60,0.55)'); g.addColorStop(1, 'rgba(255,30,30,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(c, c, rd * 3.2, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = RED; ctx.beginPath(); ctx.arc(c, c, rd, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(c, c, Math.max(1.6, rd * 0.4), 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalCompositeOperation = 'source-over';
  }

  // ------------------------------------------------------------ the effects
  function boltGeom(side) {
    const x0 = side > 0 ? W : 0, y0 = H;
    const dx = cx - x0, dy = cy - y0, len = Math.hypot(dx, dy);
    return { x0, y0, ux: dx / len, uy: dy / len, len };
  }
  function drawBolt(ctx, bolt, t) {
    const s = clamp01((t - bolt.t0) / BOLT_MS);
    const f = 1 - (1 - s) ** 1.2;                    // slight slow-down into the distance
    const g = boltGeom(bolt.side);
    const od = bolt.combo >= COMBO_CAP;
    const scale = 1 - 0.56 * f;                      // at the crosshair: 44% of its start size
    const d = f * g.len;                             // head distance along the path
    const L = Math.min(d, 0.125 * g.len * (od ? 1.3 : 1) * scale);
    const w = 0.019 * S * (od ? 1.2 : 1) * scale;
    const hx = g.x0 + g.ux * d, hy = g.y0 + g.uy * d;
    const tx = hx - g.ux * L, ty = hy - g.uy * L;
    const tr = Math.min(d - L, L * 1.4);             // fading light trail behind the bolt
    ctx.lineCap = 'round';
    if (tr > 1) {
      const ex = tx - g.ux * tr, ey = ty - g.uy * tr;
      const grad = ctx.createLinearGradient(tx, ty, ex, ey);
      grad.addColorStop(0, 'rgba(255,40,44,0.55)'); grad.addColorStop(1, 'rgba(255,40,44,0)');
      ctx.strokeStyle = grad; ctx.lineWidth = w * 0.7;
      ctx.beginPath(); ctx.moveTo(tx, ty); ctx.lineTo(ex, ey); ctx.stroke();
    }
    ctx.beginPath(); ctx.moveTo(tx, ty); ctx.lineTo(hx, hy);
    ctx.strokeStyle = `rgba(255,24,32,${od ? 0.32 : 0.22})`; ctx.lineWidth = w * 2.6; ctx.stroke();
    ctx.strokeStyle = 'rgba(255,36,40,0.95)'; ctx.lineWidth = w * 1.2; ctx.stroke();
    const cxs = tx + (hx - tx) * 0.3, cys = ty + (hy - ty) * 0.3;
    ctx.beginPath(); ctx.moveTo(cxs, cys); ctx.lineTo(hx, hy);
    ctx.strokeStyle = od ? 'rgb(255,250,250)' : 'rgb(255,236,236)'; ctx.lineWidth = Math.max(1.5, w * 0.42); ctx.stroke();
  }
  function drawImpact(ctx, imp, t) {
    const a = t - imp.t0;
    if (a < 0 || a >= IMPACT_MS) return;
    const p = a / IMPACT_MS, k = Math.min(imp.combo, COMBO_CAP), sc = 1 + 0.09 * (k - 1);
    const od = k >= COMBO_CAP;
    // White-hot flash.
    if (a < 150) {
      const q = a / 150, R = 0.06 * S * sc * (0.6 + 0.6 * q);
      const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, R);
      g.addColorStop(0, `rgba(255,255,255,${1 - q})`);
      g.addColorStop(0.35, `rgba(255,120,90,${0.7 * (1 - q)})`);
      g.addColorStop(1, 'rgba(255,30,30,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.fill();
    }
    // Shockwave ring.
    const e = easeOut(p);
    ctx.beginPath(); ctx.arc(cx, cy, 0.02 * S + 0.11 * S * sc * e, 0, Math.PI * 2);
    ctx.lineWidth = Math.max(1.5, 6 * (1 - p)); ctx.strokeStyle = `rgba(255,${Math.round(80 + 120 * (1 - p))},60,${(1 - p) ** 1.2})`; ctx.stroke();
    // x3+: a second, wider white-hot ring.
    if (k >= 3) {
      const p2 = clamp01((a - 60) / (IMPACT_MS - 60));
      if (p2 > 0 && p2 < 1) {
        ctx.beginPath(); ctx.arc(cx, cy, 0.03 * S + 0.17 * S * sc * easeOut(p2), 0, Math.PI * 2);
        ctx.lineWidth = Math.max(1, 3 * (1 - p2)); ctx.strokeStyle = `rgba(255,220,210,${0.8 * (1 - p2)})`; ctx.stroke();
      }
    }
    // x6+: light rays.
    if (k >= 6 && p < 0.7) {
      const n = od ? 12 : 8, q = p / 0.7, r1 = 0.03 * S + 0.24 * S * sc * easeOut(q), r0 = r1 * 0.35;
      ctx.lineWidth = od ? 3 : 2.5; ctx.lineCap = 'round';
      for (let i = 0; i < n; i++) {
        const an = (i / n) * Math.PI * 2 + Math.PI / n + imp.id * 0.37;
        const x0 = cx + Math.cos(an) * r0, y0 = cy + Math.sin(an) * r0, x1 = cx + Math.cos(an) * r1, y1 = cy + Math.sin(an) * r1;
        const g = ctx.createLinearGradient(x0, y0, x1, y1);
        g.addColorStop(0, `rgba(255,255,255,${(1 - q) ** 1.5})`); g.addColorStop(1, 'rgba(255,40,40,0)');
        ctx.strokeStyle = g; ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
      }
    }
    // Sparks: short streaks thrown outward, white → orange → red.
    const n = 8 + 2 * k;
    ctx.lineCap = 'round'; ctx.lineWidth = 2.5;
    const col = p < 0.3 ? [255, 240, 200] : p < 0.6 ? [255, 150, 60] : [255, 50, 40];
    ctx.strokeStyle = rgba(col, (1 - p) ** 0.8);
    ctx.beginPath();
    for (let i = 0; i < n; i++) {
      const an = hash(imp.id, i) * Math.PI * 2, sp = 0.5 + hash(imp.id, i + 99) * 0.8;
      const dd = 0.025 * S + 0.2 * S * sc * sp * e, sl = 0.03 * S * (1 - p) + 2;
      const drop = 0.03 * S * p * p;                 // a little gravity
      ctx.moveTo(cx + Math.cos(an) * dd, cy + Math.sin(an) * dd + drop);
      ctx.lineTo(cx + Math.cos(an) * (dd + sl), cy + Math.sin(an) * (dd + sl) + drop);
    }
    ctx.stroke();
  }
  function drawWave(ctx, t) {
    const p = clamp01((t - wave.t0) / WAVE_MS);
    if (p >= 1) return;
    const e = easeOut(p);
    for (const [lag, col, w] of [[0, [255, 255, 255], 10], [0.08, [255, 44, 40], 7], [0.16, [120, 220, 255], 4]]) {
      const q = clamp01((p - lag) / (1 - lag));
      if (q <= 0) continue;
      ctx.beginPath(); ctx.arc(cx, cy, 0.08 * S + 0.72 * S * easeOut(q), 0, Math.PI * 2);
      ctx.lineWidth = Math.max(1, w * (1 - q)); ctx.strokeStyle = rgba(col, (1 - q) ** 1.3); ctx.stroke();
    }
    if (p < 0.25) {                                  // a soft bloom at the start
      const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, 0.3 * S * e + 1);
      g.addColorStop(0, `rgba(255,255,255,${0.5 * (1 - p / 0.25)})`); g.addColorStop(1, 'rgba(255,40,40,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(cx, cy, 0.3 * S * e + 1, 0, Math.PI * 2); ctx.fill();
    }
  }
  function drawFx(t) {
    const ctx = fctx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, fx.width, fx.height);
    if (!bolts.length && !impacts.length && !wave) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.globalCompositeOperation = 'lighter';
    if (wave) drawWave(ctx, t);
    for (const im of impacts) drawImpact(ctx, im, t);
    for (const b of bolts) drawBolt(ctx, b, t);
    ctx.globalCompositeOperation = 'source-over';
  }
  function drawAll(t) { drawScope(t); drawFx(t); }

  // -------------------------------------------------------------- readouts
  function renderScore(t) {
    const text = formatScore(shown);
    if (scoreEl.textContent !== text) scoreEl.textContent = text;
    scoreEl.classList.toggle('is-gain', t < gainUntil);
    root.dataset.score = String(total);
    root.dataset.shown = String(shown);
  }
  function renderCombo() {
    const text = shownCombo >= 2 ? `x${shownCombo}` : '';
    if (comboN.textContent !== text) comboN.textContent = text;
    comboEl.classList.toggle('is-hot', shownCombo >= 5);
    comboEl.classList.toggle('is-max', shownCombo >= COMBO_CAP);
    root.dataset.combo = String(Math.max(1, shownCombo));
  }
  function renderState(t) {
    const od = overdrive() && heatFrac(t) > 0;
    root.classList.toggle('is-overdrive', od);
    root.classList.toggle('is-booting', booting);
    root.dataset.heat = String(combo >= 2 && heatFrac(t) > 0 ? combo : 0);
    root.dataset.drain = heatFrac(t).toFixed(2);
    root.dataset.overdrive = String(od);
    root.dataset.booting = String(booting);
    root.dataset.recoil = String(t - recoilT0 < RECOIL_MS);
    root.dataset.bolts = String(bolts.length);
  }
  function showMilestone(m, t) {
    mileCount++;
    mileEl.textContent = milestoneLabel(m);
    mileEl.classList.remove('is-on');
    void mileEl.offsetWidth;                         // restart the CSS animation
    mileEl.classList.add('is-on');
    mileUntil = t + MILESTONE_MS;
    wave = { t0: t };
    root.dataset.milestone = mileEl.textContent;
    root.dataset.milestones = String(mileCount);
  }
  function clearMilestone() {
    mileEl.classList.remove('is-on');
    mileEl.textContent = '';
    mileUntil = 0; wave = null;
    root.dataset.milestone = '';
  }

  // ------------------------------------------------------------- the loop
  // Runs only while something is moving; stops itself when all is still.
  function land(bolt, t, celebrate = true) {         // AC-3: points, combo step and impact on arrival
    const before = total;
    total = Math.min(Number.MAX_SAFE_INTEGER, total + bolt.combo);
    try { localStorage.setItem(`${storagePrefix}:score`, String(total)); } catch { /* storage full or off: keep playing */ }
    shownCombo = bolt.combo;
    gainUntil = t + GAIN_MS;
    renderCombo();
    const m = milestoneCrossed(before, total);
    if (m && celebrate) showMilestone(m, t);
  }
  function frame() {
    raf = 0;
    if (doc.hidden) return;
    const t = now();
    if (booting && t - bootT0 >= BOOT_MS) booting = false;
    while (bolts.length && t - bolts[0].t0 >= BOLT_MS) {
      const b = bolts.shift();
      land(b, t);
      impacts.push({ id: b.id, t0: t, combo: b.combo });
    }
    while (impacts.length && t - impacts[0].t0 >= IMPACT_MS) impacts.shift();
    if (wave && t - wave.t0 >= WAVE_MS) wave = null;
    if (mileUntil && t >= mileUntil) clearMilestone();
    if (shown < total && t - lastTick >= TICK_MS) {
      shown = Math.min(total, shown + Math.max(1, Math.ceil((total - shown) / 3)));
      lastTick = t;
    }
    drawAll(t);
    renderScore(t);
    renderState(t);
    frames++;
    root.dataset.frames = String(frames);
    const busy = booting || bolts.length > 0 || impacts.length > 0 || wave || mileUntil > 0
      || shown < total || t < gainUntil || t - recoilT0 < RECOIL_MS || heatFrac(t) > 0;
    root.dataset.animating = String(!!busy);
    if (busy) raf = requestAnimationFrame(frame);
  }
  function wake() {
    if (!raf && !doc.hidden) raf = requestAnimationFrame(frame);
    root.dataset.animating = 'true';
  }

  // ------------------------------------------------------------ firing
  function shoot() {
    const t = now();
    combo = t - lastShot <= COMBO_MS ? Math.min(COMBO_CAP, combo + 1) : 1;   // combo counts pinches
    lastShot = t;
    recoilT0 = t;
    shots++;
    root.dataset.shots = String(shots);
    bolts.push({ id: shots, t0: t, side: shots % 2 === 1 ? 1 : -1, combo });  // R, L, R, ...
    clearTimeout(comboTimer);
    comboTimer = setTimeout(() => {
      combo = 0; shownCombo = 0; renderCombo();
      const tt = now(); drawScope(tt); renderState(tt);
    }, COMBO_MS + 20);
    drawAll(t);                                      // the bolt and the kick appear on this very task
    renderState(t);
    wake();
  }

  // One select = one native click on the scope button.
  fire.addEventListener('click', shoot);

  // If focus is ever lost (nothing focused: keys land on <body>), the first
  // select must still fire instead of being swallowed. Only when NOTHING is
  // focused, so a host page's own controls are never touched. Arrows, Back
  // and the menu are left alone.
  doc.addEventListener('keydown', (e) => {
    const a = doc.activeElement;
    if (e.key !== 'Enter' || e.defaultPrevented || (a && a !== doc.body && a !== doc.documentElement)) return;
    e.preventDefault();
    fire.focus({ preventScroll: true });
    shoot();
  });

  // AC-8: on hide, stop drawing and credit + save every bolt still in
  // flight right away (no milestone show for those), drop every effect, and
  // finish the boot, so nothing stale appears on return.
  function flush() {
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
    const t = now();
    while (bolts.length) land(bolts.shift(), t, false);
    impacts.length = 0;
    clearMilestone();
    booting = false;
    gainUntil = 0;
    recoilT0 = -Infinity;
    shown = total;
    renderScore(t);
    renderState(t);
    root.dataset.animating = 'false';
  }
  function onVisibility() {
    if (doc.hidden) { flush(); return; }
    if (!root.contains(doc.activeElement)) fire.focus({ preventScroll: true });
    const t = now();
    drawAll(t);
    renderScore(t);
    renderState(t);
    if (heatFrac(t) > 0) wake();
  }
  doc.addEventListener('visibilitychange', onVisibility);
  window.addEventListener('pageshow', onVisibility);
  try { new ResizeObserver(() => layout()).observe(root); } catch { window.addEventListener('resize', layout); }

  layout();
  renderScore(0);
  renderCombo();
  root.dataset.shots = '0';
  root.dataset.frames = '0';
  root.dataset.milestone = '';
  root.dataset.milestones = '0';
  renderState(now());
  fire.focus({ preventScroll: true });
  // Pinches during boot still fire. Redraw once the bundled font is in, in
  // case it arrived after the first paint.
  try { doc.fonts && doc.fonts.ready.then(() => renderScore(now())); } catch { /* optional */ }
  wake();                                            // the power-on

  return { root, shoot, get total() { return total; } };
}

// ------------------------------------------------------------------ standalone
function fitViewport(doc = document) {
  const { w, h } = measureViewport(doc);
  const de = doc.documentElement;
  de.style.setProperty('--ls-h', `${h}px`);
  de.style.setProperty('--ls-u', `${(Math.min(w, h) / 100).toFixed(2)}px`);
}

const appRoot = document.querySelector(`[data-app="${APP}"]`);
if (appRoot && !appRoot.dataset.mounted) {
  appRoot.dataset.mounted = 'true';
  fitViewport();
  const refit = () => fitViewport();
  addEventListener('resize', refit);
  addEventListener('load', refit);
  try { visualViewport.addEventListener('resize', refit); } catch { /* not available */ }
  mount(appRoot);
  try {
    if ('serviceWorker' in navigator && window.isSecureContext) navigator.serviceWorker.register('./sw.js').catch(() => {});
  } catch { /* unavailable */ }
}
