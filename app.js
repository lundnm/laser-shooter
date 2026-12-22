// Laser Shooter "Holo-Scope: Strike Runs" for Meta Ray-Ban Display
// (brief r8, "Rock and light": rocks.js draws the rocks, intro.js the stars).
//
// - Launch: a ~10 s first-person intro (intro.js) in one continuous take:
//   boarding, launch, orbit, then "looking through the glasses": the
//   Holo-Scope powers on and the object (the run's first drone) settles near
//   the crosshair. The last intro frame IS the ready screen. A pinch during
//   the intro dissolves (0.3 s) to the scope power-on. Intro-only sound.
// - Ready → pinch starts a 60 s run (no bolt). Drones drift through the fixed
//   crosshair; each pinch fires one red bolt (corners alternate R, L, R) that
//   lands in BOLT_MS; a drone in the hit zone on arrival is destroyed and
//   scores 10 × combo; a miss scores nothing and resets the combo. Firing
//   heats the barrel (the 10-segment ring); at full it vents for 2 s.
// - Results: run score, NEW BEST or how far off, +XP, rank-ups with unlocks
//   (Pilot: Nova impacts, Ace: Gold scope, Legend: Comet bolts).
// - Lifetime total under "laser-shooter:score" (carried over), best under
//   ":best", XP under ":xp". Points bank the moment they land.
// - Battery: requestAnimationFrame only while the intro plays, a run is live
//   or effects are finishing; never while hidden (a hidden run pauses).
//
// mount(root) scopes everything to its root (ids ls-*), so the modular HUD
// can host the shooter later.

import { drawIntro, drawField, objectPose, loadArt, freeArt, prepareIntro, takeStarted, INTRO_MS, POWER_AT, POWER_MS, TEXT_AT, HELD, ART_WAIT_MS } from './intro.js?v=16';
import { createRockField, CHUNK_KINDS } from './rocks.js?v=16';

const APP = 'laser-shooter';
export const COMBO_CAP = 10;
export const RUN_MS = 60000;
const BOLT_MS = 550;              // corner to crosshair (AC-2: ~550 ms)
const IMPACT_MS = 560;            // impact gone within ~600 ms (AC-3)
const RECOIL_MS = 180;            // AC-12: at most 200 ms
const WAVE_MS = 1300;             // big shockwave (NEW BEST, rank-up)
const TICK_MS = 33;               // numeral count-up step
const GAIN_MS = 180;              // numeral glow after a landed hit
const HEAT_SHOT = 0.15;           // D16: each shot adds ~15% heat
const HEAT_COOL = 0.33;           // ... and it cools ~33% per second
const VENT_MS = 2000;             // AC-11: locked for 2 s at full heat
const END_MS = 450;               // drones fade at the end of a run
const RESULTS_LOCK_MS = 1000;     // AC-16d: pinches ignored for 1 s
const RANKUP_MS = 2600;           // AC-18d: rank-up banner ~2–3 s
const SKIP_FADE_MS = 300;         // AC-19: skip dissolve ≤ 0.3 s
const HIT_R = 44 / 600;           // D12: hit radius as a fraction of S
const DEBRIS_MS = 800;
const SPLIT_MS = 120;             // AC-27: puncture + cracks, then the rock splits
const MUZZLE_MS = 110;            // short flash at the corner a bolt leaves from
const RM_FADE_MS = 180;           // prefers-reduced-motion: a hit rock just fades
const FLOAT_MS = 750;
const FIZZLE_MS = 260;
const BURST_CAP = 3;              // AC-21c / D30
const BURST_EVERY = 10;           // a charge at every 10 in a row (D29)
const BURST_MS = 950;             // Burst shockwave gone within ~1 s
const BURST_GUARD_MS = 800;       // AC-22e: re-swipe guard
const BURST_LABEL_MS = 1000;      // "BURST" label after earning a charge
const ARROWS = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);

export const RANKS = [
  { name: 'CADET', xp: 0, unlock: '' },
  { name: 'PILOT', xp: 5000, unlock: 'NOVA IMPACTS' },
  { name: 'ACE', xp: 25000, unlock: 'GOLD SCOPE' },
  { name: 'LEGEND', xp: 100000, unlock: 'COMET BOLTS' },
];
export function rankOf(xp) { let r = 0; for (let i = 0; i < RANKS.length; i++) if (xp >= RANKS[i].xp) r = i; return r; }
export function xpFrac(xp) {
  const r = rankOf(xp);
  if (r >= RANKS.length - 1) return 1;
  return (xp - RANKS[r].xp) / (RANKS[r + 1].xp - RANKS[r].xp);
}

// Colours. Scope: ice-white with a faint cyan tint; bolts: pure red (hue ~358)
// with a near-white core; drones: lime (not red, not ice). Light on black.
const ICE = 'rgb(222,248,255)';
const ICE_GLOW = 'rgba(80,200,255,0.22)';
const GOLD = 'rgb(255,208,120)';
const GOLD_GLOW = 'rgba(255,170,60,0.25)';
const RED = 'rgb(255,38,44)';
const SEG_COL = (i) => (i < 4 ? [110, 225, 255] : i < 7 ? [255, 176, 60] : [255, 72, 40]);

// ------------------------------------------------------------------ helpers
function readNum(key, fallback = 0) {
  try {
    const raw = localStorage.getItem(key);
    if (raw == null || raw === '') return fallback;
    const n = Number(raw);
    return Number.isSafeInteger(n) && n >= 0 ? n : fallback;     // empty or corrupt → fallback
  } catch { return fallback; }
}
function writeNum(key, n) { try { localStorage.setItem(key, String(n)); } catch { /* storage full or off: keep playing */ } }
function readStr(key) { try { return localStorage.getItem(key); } catch { return null; } }
export function readScore(prefix = APP) { return readNum(`${prefix}:score`); }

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

function hash(a, b = 0) {
  let h = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
const lerp = (a, b, p) => a + (b - a) * p;
const easeOut = (p) => 1 - (1 - p) ** 3;
const rgba = (c, a) => `rgba(${c[0]},${c[1]},${c[2]},${a < 0 ? 0 : a > 1 ? 1 : a})`;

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
function glowStroke(ctx, w, col = ICE, glow = ICE_GLOW, gw = 7) {
  ctx.lineWidth = w + gw; ctx.strokeStyle = glow; ctx.stroke();
  ctx.lineWidth = w; ctx.strokeStyle = col; ctx.stroke();
}

/** The fixed part of the scope: ring, ring ticks, crosshair posts and wires,
 *  range ticks. `k` drives the power-on (all 1 = fully drawn). `gold` is the
 *  Ace unlock (outer ring in gold; the crosshair stays as is). */
function drawScopeBody(ctx, c, S, k = { ring: 1, cross: 1, ticks: 1 }, gold = false) {
  const r0 = 0.205 * S;
  ctx.lineCap = 'butt';
  if (k.ring > 0) {
    ctx.beginPath();
    ctx.arc(c, c, r0, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * k.ring);
    glowStroke(ctx, 3, gold ? GOLD : ICE, gold ? GOLD_GLOW : ICE_GLOW);
  }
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
  if (k.cross > 0) {
    const post = 0.105 * S, gap = 0.032 * S;
    const reach = r0 - (r0 - gap) * easeOut(k.cross);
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

/** Target asteroids (r8, AC-25): solid lit rocks, drawn by rocks.js, in the
 *  lime family (hue ~70-85). ROCK colours the dust. The drawn size is still
 *  r7.3's: `rockRadius` gives the mean half-width that shape's old outline
 *  had (hull perimeter / pi / 2, plus its stroke), so size and feel match. */
const ROCK = [222, 246, 134];
const RADII = new Map();
function rockRadius(shape, r) {
  let k = RADII.get(shape);
  if (k == null) {
    const n = 7 + Math.floor(hash(shape, 101) * 6), pts = [];
    for (let i = 0; i < n; i++) {
      const an = (i / n) * Math.PI * 2 + (hash(shape, 200 + i) - 0.5) * (Math.PI / n) * 0.9, q = 0.6 + 0.4 * hash(shape, 300 + i) ** 0.8;
      pts.push([Math.cos(an) * q, Math.sin(an) * q]);
    }
    let sum = 0;                                     // mean support width of the outline
    for (let a = 0; a < 90; a++) {
      const c = Math.cos((a * Math.PI) / 45), s = Math.sin((a * Math.PI) / 45);
      sum += Math.max(...pts.map(([x, y]) => x * c + y * s));
    }
    k = (sum / 90) * (0.95 + 0.17 * hash(shape, 103));
    if (RADII.size > 200) RADII.clear();
    RADII.set(shape, k);
  }
  return r * k + 1.4;
}

// --------------------------------------------------------------------- mount
export function mount(root, { storagePrefix = APP, launchedAt = performance.now() } = {}) {
  const doc = root.ownerDocument;
  const $ = (s) => root.querySelector(s);
  const fx = $('#ls-fx'), fire = $('#ls-fire'), sight = $('#ls-sight');
  const scoreEl = $('#ls-score'), comboEl = $('#ls-combo'), comboN = $('#ls-combo-n');
  const rankName = $('#ls-rank-name'), xpFill = $('#ls-xp-fill');
  const line1 = $('#ls-line1'), line2 = $('#ls-line2'), line3 = $('#ls-line3');
  const pips = [...root.querySelectorAll('.ls-pip')];
  const fctx = fx.getContext('2d'), sctx = sight.getContext('2d');
  // The app clock. lsTest.freeze()/step()/unfreeze() can hold and seek it, so
  // every moving thing (rocks, stars, hits) can be captured repeatably (AC-28g).
  let frozen = null, clockOff = 0;
  const now = () => (frozen != null ? frozen : performance.now() - clockOff);
  const reduced = (() => { try { return window.matchMedia('(prefers-reduced-motion: reduce)'); } catch { return { matches: false }; } })();
  const field = createRockField(doc);
  const K = (k) => `${storagePrefix}:${k}`;

  let W = 600, H = 600, S = 600, cx = 300, cy = 300, D = 336, dpr = 1;
  let body = null;

  // Persistent numbers.
  let total = readNum(K('score'));
  let xp = readNum(K('xp'));
  let best = readStr(K('best')) == null ? null : readNum(K('best'), null);
  let lookRank = rankOf(xp);                         // unlock visuals in force

  // Test switches (only act when present; see BUILD_NOTES "Test hooks").
  const testIntro = readStr(K('test-intro'));
  let seedOverride = readStr(K('test-seed')) != null ? readNum(K('test-seed')) : null;

  // State.
  let state = 'intro';
  let waiting = false, introBroken = false, introT0 = now(), introHold = null, skipFade = null, textShown = false;
  let audio = null;
  let heldObject = null;                             // the intro's object, held on ready
  let runScore = 0, shown = total, gainUntil = 0, lastTick = 0;
  let combo = 0;
  let streak = 0, charges = 0, bursts = 0, burstGuardUntil = 0, chargeT0 = -Infinity;
  let heat = 0, heatT = 0, ventT0 = null, ventFlashT0 = -Infinity;
  let runAcc = 0, resumeAt = 0;
  let rng = mulberry32(1), autoSpawn = true, nextSpawn = 0, droneId = 0;
  let xpAtStart = xp;
  let endT0 = 0, resultsT0 = -Infinity, rankUpUntil = 0, results = null;
  let resultsTimers = [];
  let recoilT0 = -Infinity, clickT0 = -Infinity;
  let shots = 0, runShots = 0, hits = 0, misses = 0, overheats = 0;
  const drones = [], bolts = [], impacts = [], debris = [], fizzles = [], floats = [], waves = [], blasts = [];
  let raf = 0, frames = 0, starBase = 0, lastFrame = 0, gapMax = 0, gapSum = 0, gapN = 0;

  // ---------------------------------------------------------------- layout
  function buildBody() {
    body = doc.createElement('canvas');
    body.width = body.height = sight.width;
    const b = body.getContext('2d');
    b.setTransform(dpr, 0, 0, dpr, 0, 0);
    b.globalCompositeOperation = 'lighter';
    b.shadowColor = 'rgba(90,205,255,0.55)';               // crosshair glow stays ice at every rank
    b.shadowBlur = 6 * dpr;
    drawScopeBody(b, D / 2, S, undefined, lookRank >= 2);
  }
  function layout() {
    const vp = measureViewport(doc);
    W = root.clientWidth || vp.w; H = root.clientHeight || vp.h;
    if (H < W * 0.6) H = vp.h;
    S = Math.min(W, H); cx = W / 2; cy = H / 2;
    dpr = Math.min(2, Math.max(1, window.devicePixelRatio || 1));
    fx.width = Math.round(W * dpr); fx.height = Math.round(H * dpr);
    fx.style.inlineSize = `${W}px`; fx.style.blockSize = `${H}px`;
    D = Math.round(0.56 * S);
    sight.width = sight.height = Math.round(D * dpr);
    fire.style.inlineSize = fire.style.blockSize = `${D}px`;
    fire.style.left = `${cx - D / 2}px`;
    fire.style.top = `${cy - D / 2}px`;
    buildBody();
    drawAll(now());
  }

  // ------------------------------------------------------------- clocks
  const introTime = (t) => (introHold != null ? introHold : t - introT0);
  const runNow = (t) => (state === 'run' ? runAcc + (t - resumeAt) : runAcc);
  function bootProgress(t) {
    if (state !== 'intro') return 1;
    return clamp01((introTime(t) - POWER_AT) / POWER_MS);
  }
  const inRun = () => state === 'run' || state === 'paused' || state === 'ending';

  // ------------------------------------------------------------- heat
  function venting(rt) { return ventT0 != null && rt < ventT0 + VENT_MS; }
  function heatAt(rt) {
    if (ventT0 != null) return rt < ventT0 + VENT_MS ? clamp01(1 - (rt - ventT0) / VENT_MS) : 0;
    return Math.max(0, heat - (HEAT_COOL * (rt - heatT)) / 1000);
  }

  // ------------------------------------------------------------- drones
  // Positions are in units of S, relative to the display centre.
  function speedAt(rt) { return 1.4 / lerp(4000, 1800, clamp01(rt / RUN_MS)); }   // S per ms
  // AC-15(d) r7.3 / D46: asteroids spawned 40.0–53.0 s cross at 85% speed,
  // set at spawn and held; full ramp again from 53.0 s.
  const SLOW_FROM = 40000, SLOW_TO = 53000, SLOW_K = 0.85;
  const spawnSpeed = (rt) => speedAt(rt) * (rt >= SLOW_FROM && rt < SLOW_TO ? SLOW_K : 1);
  // AC-24 / D42: a warning arrow shows WARN_MS before the asteroid's outline
  // first enters the view. Each auto-spawned asteroid gets an off-screen
  // pre-roll (straight-line, along its heading) so its entry lands exactly
  // WARN_MS after spawn; spawn gaps, count and the cap are unchanged.
  const WARN_MS = 800, WARN_OUT_MS = 120;
  let arrows = [], arrowLog = [];
  function maxOn(rt) { const p = rt / RUN_MS; return p < 0.15 ? 1 : p < 0.45 ? 2 : 3; }
  function gapAt(rt) { return lerp(1800, 700, clamp01(rt / RUN_MS)); }
  function makeDrone(rt, o = {}) {
    let ax, ay, dx, dy, L, curve = 0, dur;
    if (o.from) {                                    // the held object: start where it is, through the centre
      const dist = Math.hypot(o.from.x, o.from.y);
      dx = -o.from.x / dist; dy = -o.from.y / dist;
      ax = o.from.x; ay = o.from.y; L = dist + 0.7;
      dur = L / speedAt(rt);
    } else {
      const ang = o.angle != null ? (o.angle * Math.PI) / 180 : rng() * Math.PI * 2;
      dx = Math.cos(ang); dy = Math.sin(ang);
      const off = o.angle != null ? 0 : (rng() - 0.5) * 0.7 * HIT_R;
      curve = o.angle != null ? 0 : (rng() < 0.5 ? 0 : (rng() - 0.5) * 0.16);
      ax = -dx * 0.7 - dy * off; ay = -dy * 0.7 + dx * off; L = 1.4;
      dur = o.crossMs != null ? o.crossMs : L / spawnSpeed(rt);
    }
    const t0 = o.centerIn != null ? rt + o.centerIn - dur / 2 : rt;
    const id = ++droneId;
    if (!o.from) planArrow({ id, t0, dur, ax, ay, dx, dy, L, curve, pre: 0 }, rt, o.centerIn == null);
    // Tumble 10–40°/s (visual only). The held object keeps shape 0 so the
    // first run's first asteroid is the same rock the intro showed.
    return { id, t0: t0 + (o.from ? 0 : pendingPre), dur, ax, ay, dx, dy, L, curve, spin: 0, spinDir: rng() < 0.5 ? -1 : 1, spinRate: (10 + 30 * rng()) * Math.PI / 180 / 1000, shape: o.from ? 0 : 1 + Math.floor(rng() * 1e6), kind: o.from ? 0 : 1 + (id % 5) };
  }
  let pendingPre = 0;
  /** Outline of a drone inside the view at path fraction u (S units). */
  function inView(d, u) {
    const p = dronePos(d, d.t0 + u * d.dur), r = 0.04;
    return Math.abs(p.x) - r < W / 2 / S && Math.abs(p.y) - r < H / 2 / S;
  }
  /** Find the entry point, set the pre-roll (auto spawns) and queue the arrow. */
  function planArrow(d, rt, auto) {
    pendingPre = 0;
    // Auto spawns may pre-roll backwards (u < 0), so search from far outside;
    // test spawns start where they are.
    let lo = auto ? -2 : 0, hi = 0.5;
    if (inView(d, lo)) return;                       // already visible: no arrow
    if (!inView(d, hi)) return;
    for (let i = 0; i < 18; i++) { const m = (lo + hi) / 2; if (inView(d, m)) hi = m; else lo = m; }
    const eOff = hi * d.dur;                         // ms from path start to entry
    if (auto) pendingPre = WARN_MS - eOff;           // entry exactly WARN_MS after spawn (eOff may be < 0)
    const enter = d.t0 + pendingPre + eOff;
    const show = Math.max(rt, enter - WARN_MS);
    if (enter - show < 150) return;                  // too late to warn usefully (test spawns only)
    const p0 = dronePos(d, d.t0 + hi * d.dur), p1 = dronePos(d, d.t0 + (hi + 0.01) * d.dur);
    const ang = Math.atan2(p1.y - p0.y, p1.x - p0.x);
    const pos = arrowSpot(p0.x * S, p0.y * S, ang);
    const a = { id: d.id, show, enter, x: Math.round(pos.x), y: Math.round(pos.y), angle: Math.round(ang * 180 / Math.PI) };
    arrows.push(a);
    arrowLog.push({ ...a, show: Math.round(show), enter: Math.round(enter) });
    if (arrowLog.length > 200) arrowLog.shift();
  }
  /** Clamp an entry point (px from centre) to the edge inset; slide off the HUD. */
  function arrowSpot(ex, ey, ang) {
    const m = 20, hx = W / 2 - m, hy = H / 2 - m;
    // Push the point out to the inset box edge it is nearest to.
    let x = Math.max(-hx, Math.min(hx, ex)), y = Math.max(-hy, Math.min(hy, ey));
    const onX = Math.abs(ex) / hx >= Math.abs(ey) / hy;
    if (onX) x = Math.sign(ex || 1) * hx; else y = Math.sign(ey || 1) * hy;
    const avoid = [];
    const rootR = root.getBoundingClientRect();
    for (const el of [scoreEl, doc.getElementById('status-line'), doc.getElementById('ls-pips')]) {
      if (!el) continue;
      let r = el.getBoundingClientRect();
      if (!r.width || !r.height) continue;
      // Full-width text blocks (numeral, status line): use the text's own box.
      if (el !== doc.getElementById('ls-pips')) {
        try { const rg = doc.createRange(); rg.selectNodeContents(el); const tr = rg.getBoundingClientRect(); if (tr.width) r = tr; } catch { /* keep block */ }
      }
      avoid.push({ l: r.left - rootR.left - W / 2 - 16, r: r.right - rootR.left - W / 2 + 16, t: r.top - rootR.top - H / 2 - 16, b: r.bottom - rootR.top - H / 2 + 16 });
    }
    const hit = (px, py) => avoid.some((z) => px > z.l && px < z.r && py > z.t && py < z.b);
    if (!hit(x, y)) return { x, y };
    for (let k = 1; k < 40; k++) {
      for (const sgn of [1, -1]) {
        const nx = onX ? x : Math.max(-hx, Math.min(hx, x + sgn * k * 8));
        const ny = onX ? Math.max(-hy, Math.min(hy, y + sgn * k * 8)) : y;
        if (!hit(nx, ny)) return { x: nx, y: ny };
      }
    }
    return { x, y };
  }
  function dronePos(d, rt) {
    const u = (rt - d.t0) / d.dur, s = d.L * u, c = u < 0 ? 0 : d.curve * Math.sin(Math.PI * 2 * u);
    return { x: d.ax + d.dx * s - d.dy * c, y: d.ay + d.dy * s + d.dx * c, u };
  }
  function stepRun(rt) {
    if (ventT0 != null && rt >= ventT0 + VENT_MS) { ventT0 = null; heat = 0; heatT = rt; }
    for (let i = drones.length - 1; i >= 0; i--) if (dronePos(drones[i], rt).u >= 1) drones.splice(i, 1);
    if (arrows.length) arrows = arrows.filter((a) => rt < a.enter + WARN_OUT_MS);
    if (autoSpawn && rt >= nextSpawn && drones.length < maxOn(rt)) {
      drones.push(makeDrone(rt));
      nextSpawn = rt + gapAt(rt);
    }
  }

  // ------------------------------------------------------------- scope
  function drawScope(t) {
    const ctx = sctx, c = D / 2;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, sight.width, sight.height);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.globalCompositeOperation = 'lighter';
    const bt = bootProgress(t);
    const od = inRun() && combo >= COMBO_CAP;
    const pulse = od ? 0.5 + 0.5 * Math.sin(t / 70) : 0;
    const rp = clamp01((t - recoilT0) / RECOIL_MS);
    const kick = rp < 1 ? (rp < 0.18 ? rp / 0.18 : (1 - (rp - 0.18) / 0.82) ** 2) : 0;
    const gold = lookRank >= 2;
    const rt = runNow(t);

    if (bt <= 0) { ctx.globalCompositeOperation = 'source-over'; return; }
    if (bt < 1) {
      drawScopeBody(ctx, c, S, {
        ring: easeOut(clamp01(bt / 0.45)),
        cross: clamp01((bt - 0.3) / 0.35),
        ticks: bt < 0.5 ? 0 : (hash(Math.floor(t / 45), 7) > 0.35 || bt > 0.8 ? clamp01((bt - 0.5) / 0.3) : 0.15),
      }, gold);
    } else {
      ctx.globalAlpha = 1 - 0.15 * kick;
      ctx.drawImage(body, 0, 0, D, D);
      ctx.globalAlpha = 1;
      if (kick > 0) {
        ctx.beginPath(); ctx.arc(c, c, 0.205 * S, 0, Math.PI * 2);
        glowStroke(ctx, 2, `rgba(255,255,255,${0.6 * kick})`, `rgba(120,220,255,${0.35 * kick})`, 10);
      }
    }

    // Heat ring: 10 segments, lit = barrel heat; top 3 are the redline.
    const rh = 0.24 * S, seg = (Math.PI * 2) / 10, gapA = 0.09;
    const hv = inRun() ? heatAt(rt) : 0, lit = hv * 10;
    const vent = inRun() && venting(rt);
    const vflash = vent ? 0.55 + 0.45 * Math.cos(((t - ventFlashT0) / 1000) * Math.PI * 2 * 2.5) : 0;  // 2.5 Hz, soft
    for (let i = 0; i < 10; i++) {
      const a0 = -Math.PI / 2 + i * seg + gapA / 2, a1 = a0 + seg - gapA;
      const on = bt >= 1 || hash(i, 3) < clamp01((bt - 0.15) / 0.45);
      if (!on) continue;
      const col = vent ? [255, 72, 40] : od ? [255, 48, 44] : SEG_COL(i);
      ctx.beginPath(); ctx.arc(c, c, rh, a0, a1);
      glowStroke(ctx, 2, rgba(col, 0.32), rgba(col, 0.08), 4);
      const f = clamp01(lit - i);
      if (f > 0) {
        ctx.beginPath(); ctx.arc(c, c, rh, a0, a0 + (a1 - a0) * f);
        const w = od ? 7 + 3 * pulse : 7;
        const alpha = vent ? 0.45 + 0.55 * vflash : 1;
        glowStroke(ctx, w, rgba(od && !vent ? [255, 120 + 100 * pulse, 110 + 100 * pulse] : col, alpha), rgba(col, 0.25 * alpha), 9);
      }
    }
    if (od) {                                        // Overdrive halo
      ctx.beginPath(); ctx.arc(c, c, rh + 0.014 * S, 0, Math.PI * 2);
      ctx.lineWidth = 2; ctx.strokeStyle = `rgba(255,50,40,${0.35 + 0.45 * pulse})`; ctx.stroke();
    }

    // Timer ring: one thin continuous arc, draining anticlockwise from the top.
    if (inRun()) {
      const rem = clamp01(1 - rt / RUN_MS);
      const last = RUN_MS - rt <= 10000;
      const pa = last && state === 'run' ? 0.55 + 0.45 * (0.5 + 0.5 * Math.cos((rt / 1000) * Math.PI * 2)) : 0.8;
      const rr = 0.264 * S;
      ctx.beginPath(); ctx.arc(c, c, rr, 0, Math.PI * 2);
      ctx.lineWidth = 2; ctx.strokeStyle = 'rgba(180,235,255,0.14)'; ctx.stroke();
      if (rem > 0) {
        ctx.beginPath(); ctx.arc(c, c, rr, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * rem);
        glowStroke(ctx, last ? 3 : 2.5, `rgba(190,240,255,${pa})`, `rgba(110,215,255,${0.22 * pa})`, 6);
      }
    }

    // Corner brackets (gold from Ace), jump inward on recoil.
    const bb = clamp01((bt - 0.65) / 0.25);
    if (bb > 0) {
      const settle = bt < 1 ? 1 + 0.12 * Math.sin(bb * Math.PI) - 0.25 * (1 - bb) : 1;
      const h = (0.262 * S - 0.04 * S * kick) * settle, arm = 0.06 * S;
      const col = od ? `rgb(255,${90 + 80 * pulse},${80 + 60 * pulse})` : gold ? GOLD : ICE;
      const glow = od ? 'rgba(255,40,40,0.35)' : gold ? GOLD_GLOW : ICE_GLOW;
      ctx.lineCap = 'square';
      ctx.globalAlpha = bb;
      for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        ctx.beginPath();
        ctx.moveTo(c + sx * (h - arm), c + sy * h);
        ctx.lineTo(c + sx * h, c + sy * h);
        ctx.lineTo(c + sx * h, c + sy * (h - arm));
        glowStroke(ctx, 4, col, glow, 7);
      }
      // Rank chevrons (Ace: 2, Legend: 3) inside the lower brackets.
      if (gold) {
        const n = lookRank >= 3 ? 3 : 2, w = 0.02 * S;
        ctx.lineCap = 'round'; ctx.lineJoin = 'round';
        for (const sx of [-1, 1]) {
          const x = c + sx * 0.212 * S;
          for (let i = 0; i < n; i++) {
            const y = c + 0.232 * S - i * 0.017 * S;
            ctx.beginPath(); ctx.moveTo(x - w, y + w * 0.55); ctx.lineTo(x, y - w * 0.15); ctx.lineTo(x + w, y + w * 0.55);
            glowStroke(ctx, 2.5, GOLD, GOLD_GLOW, 5);
          }
        }
      }
      ctx.globalAlpha = 1;
      ctx.lineCap = 'butt';
    }

    // Centre dot: ignites last; a dull flicker when a pinch is locked out.
    const dp = clamp01((bt - 0.8) / 0.2);
    if (dp > 0) {
      const ign = bt < 1 ? 1 + 1.6 * (1 - dp) : 1;
      const click = t - clickT0 < 160 ? 0.35 : 1;
      const rd = 0.011 * S * ign * (1 + 0.35 * pulse);
      ctx.globalAlpha = click;
      const g = ctx.createRadialGradient(c, c, 0, c, c, rd * 3.2);
      g.addColorStop(0, 'rgba(255,60,60,0.55)'); g.addColorStop(1, 'rgba(255,30,30,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(c, c, rd * 3.2, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = RED; ctx.beginPath(); ctx.arc(c, c, rd, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(c, c, Math.max(1.6, rd * 0.4), 0, Math.PI * 2); ctx.fill();
      ctx.globalAlpha = 1;
    }
    ctx.globalCompositeOperation = 'source-over';
  }

  // ------------------------------------------------------------ the effects
  function boltGeom(side) {
    const x0 = side > 0 ? W : 0, y0 = H;
    const dx = cx - x0, dy = cy - y0, len = Math.hypot(dx, dy);
    return { x0, y0, ux: dx / len, uy: dy / len, len };
  }
  /** A filled streak from (x0,y0) of width w0 to a round nose at (x1,y1) of width w1. */
  function taper(ctx, x0, y0, x1, y1, w0, w1) {
    const an = Math.atan2(y1 - y0, x1 - x0), nx = -Math.sin(an), ny = Math.cos(an);
    ctx.beginPath();
    ctx.moveTo(x0 + (nx * w0) / 2, y0 + (ny * w0) / 2);
    ctx.lineTo(x0 - (nx * w0) / 2, y0 - (ny * w0) / 2);
    ctx.arc(x1, y1, w1 / 2, an - Math.PI / 2, an + Math.PI / 2);
    ctx.closePath(); ctx.fill();
  }
  function drawBolt(ctx, bolt, t) {
    const s = clamp01((t - bolt.t0) / BOLT_MS);
    const f = 1 - (1 - s) ** 1.2;
    const g = boltGeom(bolt.side);
    const od = bolt.od, comet = bolt.comet;
    const scale = 1 - 0.56 * f;
    const d = f * g.len;
    const L = Math.min(d, 0.125 * g.len * (od ? 1.3 : 1) * (comet ? 1.6 : 1) * scale);
    const w = 0.019 * S * (od ? 1.2 : 1) * scale;
    const hx = g.x0 + g.ux * d, hy = g.y0 + g.uy * d;
    const tx = hx - g.ux * L, ty = hy - g.uy * L;
    const tr = Math.min(d - L, L * 1.4);
    ctx.lineCap = 'round';
    // Muzzle flash: a short burst of light at the corner this bolt left from.
    const mz = (t - bolt.t0) / MUZZLE_MS;
    if (mz < 1 && !reduced.matches) {
      const R = (0.055 + 0.05 * mz) * S * (od ? 1.2 : 1), k = (1 - mz) ** 1.5;
      const gr = ctx.createRadialGradient(g.x0, g.y0, 0, g.x0, g.y0, R);
      gr.addColorStop(0, `rgba(255,244,240,${k})`); gr.addColorStop(0.3, `rgba(255,70,64,${0.75 * k})`); gr.addColorStop(1, 'rgba(255,24,32,0)');
      ctx.fillStyle = gr; ctx.beginPath(); ctx.arc(g.x0, g.y0, R, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = `rgba(255,90,80,${0.8 * k})`;
      for (const off of [-0.42, 0.42, -0.8, 0.8]) {
        const co = Math.cos(off), si = Math.sin(off), ux = g.ux * co - g.uy * si, uy = g.ux * si + g.uy * co;
        taper(ctx, g.x0 + ux * R * (off * off < 0.3 ? 1.5 : 1.05), g.y0 + uy * R * (off * off < 0.3 ? 1.5 : 1.05), g.x0, g.y0, 0, w * 0.55);
      }
    }
    // Tapering trail: full at the bolt, gone at its tail. Always shorter than
    // the way flown, so bolts stay separate (never a beam).
    if (tr > 1) {
      const ex = tx - g.ux * tr, ey = ty - g.uy * tr;
      const grad = ctx.createLinearGradient(hx, hy, ex, ey);
      grad.addColorStop(0, 'rgba(255,40,44,0.75)'); grad.addColorStop(0.45, 'rgba(255,34,40,0.4)'); grad.addColorStop(1, 'rgba(255,34,40,0)');
      ctx.fillStyle = grad;
      taper(ctx, ex, ey, hx, hy, 0, w * 1.15);
    }
    if (comet && d > L) {                            // Legend: ember trail (red, hue ~5°)
      for (let i = 0; i < 9; i++) {
        const back = L + (d - L) * hash(bolt.id, i) * 0.6;
        const jx = (hash(bolt.id, i + 40) - 0.5) * w * 2.2, jy = (hash(bolt.id, i + 80) - 0.5) * w * 2.2;
        const flick = 0.5 + 0.5 * Math.sin(t / 40 + i);
        ctx.fillStyle = `rgba(255,${50 + 20 * flick},40,${0.7 * (1 - back / d) + 0.15})`;
        ctx.beginPath(); ctx.arc(hx - g.ux * back + jx, hy - g.uy * back + jy, Math.max(1.3, w * 0.28), 0, Math.PI * 2); ctx.fill();
      }
    }
    ctx.beginPath(); ctx.moveTo(tx, ty); ctx.lineTo(hx, hy);
    ctx.strokeStyle = `rgba(255,24,32,${od ? 0.3 : 0.2})`; ctx.lineWidth = w * 2.7; ctx.stroke();
    ctx.fillStyle = 'rgba(255,30,36,0.98)';
    taper(ctx, tx, ty, hx, hy, w * 0.5, w * 1.3);
    // Dense near-white core, swelling to the nose.
    const cxs = tx + (hx - tx) * 0.12, cys = ty + (hy - ty) * 0.12;
    ctx.fillStyle = od ? 'rgb(255,252,252)' : 'rgb(255,240,240)';
    taper(ctx, cxs, cys, hx, hy, Math.max(0.6, w * 0.12), Math.max(2, w * 0.68));
  }
  function drawImpact(ctx, imp, t) {               // Burst impacts land on each target
    drawImpactAt(ctx, imp, t, imp.x != null ? imp.x : cx, imp.y != null ? imp.y : cy);
  }
  function drawImpactAt(ctx, imp, t, cx, cy) {
    const a0 = t - imp.t0, a = a0 - SPLIT_MS - (imp.dl || 0);
    const span = IMPACT_MS - SPLIT_MS + 60, life = imp.nova ? span + 80 : span;
    const k = Math.min(imp.combo, COMBO_CAP), sc = (1 + 0.09 * (k - 1)) * (imp.small ? 0.7 : 1);
    const od = k >= COMBO_CAP;
    if (a0 < 0 || a >= life) return;
    if (reduced.matches) {                           // no blast: one soft glow that fades with the rock
      const q = 1 - a0 / RM_FADE_MS;
      if (q > 0) { ctx.globalAlpha = q; ctx.drawImage(puff.hot, cx - 0.06 * S, cy - 0.06 * S, 0.12 * S, 0.12 * S); ctx.globalAlpha = 1; }
      return;
    }
    const pu = a0 - (imp.dl || 0);
    if (pu >= 0 && pu < SPLIT_MS + 40) {             // 1. the white-hot puncture where the bolt goes in
      const q = clamp01(pu / (SPLIT_MS + 40)), k1 = 1 - q * q, R = 0.026 * S * (imp.small ? 0.75 : 1) * (1.25 - 0.35 * q);
      const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, R);
      g.addColorStop(0, `rgba(255,255,255,${k1})`); g.addColorStop(0.35, `rgba(255,236,190,${0.85 * k1})`); g.addColorStop(1, 'rgba(255,90,50,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.fill();
      if (!imp.small) {                              // spatter thrown back along the bolt's way in
        ctx.lineCap = 'round'; ctx.lineWidth = 2; ctx.strokeStyle = `rgba(255,232,190,${k1})`;
        ctx.beginPath();
        for (let i = 0; i < 7; i++) {
          const an = Math.PI / 2 - (imp.side || 0) * 0.78 + (hash(imp.id, i + 500) - 0.5) * 1.7, d0 = (0.018 + 0.075 * hash(imp.id, i + 520)) * S * easeOut(q) + 3;
          ctx.moveTo(cx + Math.cos(an) * d0, cy + Math.sin(an) * d0); ctx.lineTo(cx + Math.cos(an) * (d0 + 7 * (1 - q)), cy + Math.sin(an) * (d0 + 7 * (1 - q)));
        }
        ctx.stroke();
      }
    }
    if (a < 0) return;
    const p = clamp01(a / span);
    if (a < 130) {                                   // 2. the rock lets go
      const q = a / 130, R = 0.075 * S * sc * (0.6 + 0.6 * q);
      const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, R);
      g.addColorStop(0, `rgba(255,255,250,${(1 - q) ** 1.2})`);
      g.addColorStop(0.3, `rgba(255,214,140,${0.75 * (1 - q)})`);
      g.addColorStop(0.65, `rgba(255,96,60,${0.35 * (1 - q)})`);
      g.addColorStop(1, 'rgba(255,30,30,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.fill();
    }
    const e = easeOut(p);
    if (p < 1) {
      const Rw = 0.02 * S + 0.13 * S * sc * e;      // the shockwave: a soft pressure shell with a hard front
      const shell = ctx.createRadialGradient(cx, cy, Rw * 0.62, cx, cy, Rw);
      shell.addColorStop(0, 'rgba(255,120,70,0)'); shell.addColorStop(1, `rgba(255,150,90,${0.3 * (1 - p) ** 1.6})`);
      ctx.fillStyle = shell; ctx.beginPath(); ctx.arc(cx, cy, Rw, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(cx, cy, Rw, 0, Math.PI * 2);
      ctx.lineWidth = Math.max(1.5, 6 * (1 - p)); ctx.strokeStyle = `rgba(255,${Math.round(80 + 120 * (1 - p))},60,${(1 - p) ** 1.2})`; ctx.stroke();
    }
    if (k >= 3) {
      const p2 = clamp01((a - 50) / (span - 50));
      if (p2 > 0 && p2 < 1) {
        ctx.beginPath(); ctx.arc(cx, cy, 0.03 * S + 0.17 * S * sc * easeOut(p2), 0, Math.PI * 2);
        ctx.lineWidth = Math.max(1, 3 * (1 - p2)); ctx.strokeStyle = `rgba(255,220,210,${0.8 * (1 - p2)})`; ctx.stroke();
      }
    }
    if (imp.nova) {                                  // Pilot unlock: a second, wide cyan-white shockwave + a cyan spark crown
      const p3 = clamp01((a - 40) / (life - 40));
      if (p3 > 0 && p3 < 1) {
        const R = 0.06 * S + 0.3 * S * sc * easeOut(p3), fa = (1 - p3) ** 0.8;
        ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2);
        ctx.lineWidth = 14 * (1 - p3) + 4; ctx.strokeStyle = `rgba(110,215,255,${0.22 * fa})`; ctx.stroke();
        ctx.lineWidth = Math.max(2.5, 6 * (1 - p3)); ctx.strokeStyle = `rgba(200,245,255,${0.95 * fa})`; ctx.stroke();
        ctx.lineCap = 'round'; ctx.lineWidth = 3; ctx.strokeStyle = `rgba(190,240,255,${0.9 * fa})`;
        ctx.beginPath();
        for (let i = 0; i < 16; i++) {
          const an = (i / 16) * Math.PI * 2 + imp.id * 0.5 + hash(imp.id, i + 300) * 0.25;
          const r0 = R * 0.9, r1 = R * 0.9 + 0.045 * S * (1 - p3) + 3;
          ctx.moveTo(cx + Math.cos(an) * r0, cy + Math.sin(an) * r0);
          ctx.lineTo(cx + Math.cos(an) * r1, cy + Math.sin(an) * r1);
        }
        ctx.stroke();
      }
    }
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
    if (p < 1) {
      const n = Math.round((8 + 2 * k) * (imp.nova ? 2 : 1)), reach = imp.nova ? 1.6 : 1;
      ctx.lineCap = 'round'; ctx.lineWidth = 2.5;
      const col = p < 0.3 ? [255, 240, 200] : p < 0.6 ? [255, 150, 60] : [255, 50, 40];
      ctx.strokeStyle = rgba(col, (1 - p) ** 0.8);
      ctx.beginPath();
      for (let i = 0; i < n; i++) {
        const an = hash(imp.id, i) * Math.PI * 2, sp = 0.5 + hash(imp.id, i + 99) * 0.8;
        const dd = 0.025 * S + 0.2 * S * sc * sp * e * reach, sl = 0.03 * S * (1 - p) + 2;
        const drop = 0.03 * S * p * p;
        ctx.moveTo(cx + Math.cos(an) * dd, cy + Math.sin(an) * dd + drop);
        ctx.lineTo(cx + Math.cos(an) * (dd + sl), cy + Math.sin(an) * (dd + sl) + drop);
      }
      ctx.stroke();
    }
  }
  // Soft round puffs, pre-rendered once.
  const puff = {};
  for (const [name, c0, c1] of [['hot', [255, 224, 150], [255, 130, 50]], ['dust', [214, 222, 120], [150, 110, 40]]]) {
    const cv = doc.createElement('canvas'); cv.width = cv.height = 64;
    const c = cv.getContext('2d'), g = c.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, rgba(c0, 0.8)); g.addColorStop(0.4, rgba(c1, 0.32)); g.addColorStop(1, rgba(c1, 0));
    c.fillStyle = g; c.fillRect(0, 0, 64, 64);
    puff[name] = cv;
  }
  // AC-27: cracks race across the rock, then it splits into lit chunks.
  // All of it is a pure function of the hit and the time since it.
  const chunkCount = (db) => 5 + Math.floor(hash(db.id, 1) * 3);
  const hitAge = (db, t) => Math.max(0, t - db.t0 - db.dl);
  /** Where the broken rock's centre is `a` ms after the hit: it keeps some of its momentum. */
  function hitCentre(db, a) {
    const s = 0.35 * Math.min(a, SPLIT_MS), m = a > SPLIT_MS ? 90 * (1 - Math.exp(-(a - SPLIT_MS) / 300)) : 0;
    return [db.x + db.vx * (s + m), db.y + db.vy * (s + m)];
  }
  function queueDebris(db, t) {                     // hand the visible solids to the renderer
    const a = hitAge(db, t);
    db.rock = null; db.parts = null;
    if (reduced.matches || a < SPLIT_MS) {
      if (reduced.matches && a >= RM_FADE_MS) return;
      const spin = db.ang + db.spin * Math.min(a, SPLIT_MS) * 0.35;
      db.rock = field.rock(db.kind, db.seed, spin, db.r);
      return;
    }
    const b = a - SPLIT_MS, p = clamp01(b / (DEBRIS_MS - SPLIT_MS - db.dl));
    if (p >= 1) return;
    const n = chunkCount(db);
    db.parts = [];
    for (let i = 0; i < n; i++) {
      const sz = (i === 0 ? 0.66 : i < 3 ? 0.5 : 0.36) * (0.9 + 0.25 * hash(db.id, i + 37));
      const vz = (hash(db.id, i + 47) - 0.35) * 0.7;               // some come at you, some go away
      const sp = db.ang + (hash(db.id, i + 27) - 0.5) * 2 + (hash(db.id, i + 57) < 0.5 ? -1 : 1) * (2.5 + 5 * hash(db.id, i + 67)) * (b / 500);
      const r = db.r * sz * (1 + vz * easeOut(p));
      const it = field.chunk((i + db.id) % CHUNK_KINDS, db.id * 31 + i, sp, r, 0.95 * clamp01(1 - b / 240));
      const an = (i / n) * Math.PI * 2 + hash(db.id, i + 7) * 0.9;
      const go = db.r * (0.42 + (i === 0 ? 1.2 : 2.1 + 2.6 * hash(db.id, i + 17)) * easeOut(p));
      db.parts.push({ it, dx: Math.cos(an) * go, dy: Math.sin(an) * go, r });
    }
  }
  /** Jagged cracks from the puncture out to the silhouette, with branches. */
  function drawCracks(ctx, db, x, y, a) {
    const g = clamp01((a - 8) / (SPLIT_MS - 24));
    if (g <= 0) return;
    const step = db.r * 0.2, paths = [];
    const walk = (px, py, an, len, seed) => {
      const pts = [[px, py]];
      for (let i = 0; i < len; i++) {
        an += (hash(seed, i) - 0.5) * 1.15;
        px += Math.cos(an) * step; py += Math.sin(an) * step;
        if (!field.covers(db.rock, px, py)) break;
        pts.push([px, py]);
        if (len > 4 && i > 0 && hash(seed, i + 20) < 0.42) walk(px, py, an + (hash(seed, i + 30) < 0.5 ? -0.9 : 0.9), 3, seed * 7 + i);
      }
      if (pts.length > 1) paths.push(pts);
    };
    const rays = 6;
    for (let i = 0; i < rays; i++) walk(db.px, db.py, (i / rays) * Math.PI * 2 + hash(db.id, i + 610) * 0.8, Math.ceil(g * 11), db.id * 17 + i + 1);
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    const trace = () => { ctx.beginPath(); for (const pts of paths) pts.forEach(([u, v], i) => (i ? ctx.lineTo(x + u, y + v) : ctx.moveTo(x + u, y + v))); };
    // First cut the rock dark beside each crack, so the light reads on the sunlit face too.
    ctx.globalCompositeOperation = 'source-over';
    trace(); ctx.lineWidth = 4.6; ctx.strokeStyle = 'rgba(30,14,0,0.8)'; ctx.stroke();
    ctx.lineWidth = 3.2; ctx.strokeStyle = 'rgba(255,150,50,0.9)'; ctx.stroke();
    ctx.lineWidth = 1.7; ctx.strokeStyle = '#fff'; ctx.stroke();
    ctx.globalCompositeOperation = 'lighter';
  }
  function drawDebris(ctx, db, t) {
    const a = hitAge(db, t), [x, y] = hitCentre(db, a);
    if (reduced.matches) { field.draw(ctx, db.rock, x, y, 1 - a / RM_FADE_MS); return; }
    if (a < SPLIT_MS) {
      field.draw(ctx, db.rock, x, y, 1);
      if (db.rock) drawCracks(ctx, db, x, y, a);
      return;
    }
    if (!db.parts) return;
    const b = a - SPLIT_MS, p = clamp01(b / (DEBRIS_MS - SPLIT_MS - db.dl));
    drawDust(ctx, db, x, y, b, p);
    // A rolling dust cloud, lit hot from inside, gone in ~0.4 s.
    const cl = b / 420;
    if (cl < 1) {
      const k = (1 - cl) ** 1.5, ga = ctx.globalAlpha;
      for (let i = 0; i < 6; i++) {
        const an = (i / 6) * Math.PI * 2 + hash(db.id, i + 440), go = db.r * (0.35 + (1.1 + hash(db.id, i + 450)) * easeOut(cl)), R = db.r * (0.7 + 0.5 * hash(db.id, i + 460)) * (0.7 + 0.9 * easeOut(cl));
        ctx.globalAlpha = 0.62 * k;
        ctx.drawImage(cl < 0.3 ? puff.hot : puff.dust, x + Math.cos(an) * go - R, y + Math.sin(an) * go - R, R * 2, R * 2);
      }
      ctx.globalAlpha = ga;
    }
    // Hot grit streaming off the back of each chunk.
    const hot = clamp01(1 - b / 320);
    if (hot > 0) {
      for (const c of db.parts) {
        const g = ctx.createLinearGradient(x + c.dx, y + c.dy, x + c.dx * 0.25, y + c.dy * 0.25);
        g.addColorStop(0, `rgba(255,214,130,${0.6 * hot})`); g.addColorStop(0.5, `rgba(255,130,50,${0.22 * hot})`); g.addColorStop(1, 'rgba(255,90,40,0)');
        ctx.fillStyle = g; taper(ctx, x + c.dx * 0.25, y + c.dy * 0.25, x + c.dx, y + c.dy, 0, c.r * 1.3);
      }
    }
    // Solid while they fly out, then gone quickly: nothing stays covered.
    const al = p < 0.42 ? 1 : (1 - (p - 0.42) / 0.58) ** 1.4;
    for (let i = db.parts.length - 1; i >= 0; i--) { const c = db.parts[i]; field.draw(ctx, c.it, x + c.dx, y + c.dy, al); }
  }
  /** Dust hangs where the rock was until the shock front reaches it, then is shoved out in a shell. */
  function drawDust(ctx, db, x, y, b, p) {
    const n = db.small ? 26 : 56, reach = 0.15 * S;
    ctx.fillStyle = rgba(ROCK, 0.85 * (1 - p) ** 1.3);
    for (let i = 0; i < n; i++) {
      const an = hash(db.id, i + 200) * Math.PI * 2, d0 = db.r * (0.3 + 1.5 * hash(db.id, i + 260));
      const tf = 440 * (1 - Math.cbrt(1 - Math.min(0.9, d0 / reach)));          // when the front gets here
      const push = b > tf ? (0.055 + 0.075 * hash(db.id, i + 320)) * S * (1 - Math.exp(-(b - tf) / 170)) : 0;
      const d = d0 + push, sz = 1.4 + 1.5 * hash(db.id, i + 380), co = Math.cos(an), si = Math.sin(an);
      const tail = push ? 9 * Math.exp(-(b - tf) / 110) : 0;                    // stretched while it is moving fast
      if (tail > 1.5) { ctx.save(); ctx.translate(x + co * d, y + si * d); ctx.rotate(an); ctx.fillRect(-tail, -sz / 2, tail + sz, sz); ctx.restore(); }
      else ctx.fillRect(x + co * d - sz / 2, y + si * d - sz / 2, sz, sz);
    }
  }
  function drawFizzle(ctx, fz, t) {
    const p = clamp01((t - fz.t0) / FIZZLE_MS);
    if (p >= 1) return;
    ctx.beginPath(); ctx.arc(cx, cy, 0.012 * S + 0.03 * S * easeOut(p), 0, Math.PI * 2);
    ctx.lineWidth = 2; ctx.strokeStyle = `rgba(255,70,60,${0.4 * (1 - p)})`; ctx.stroke();
  }
  function drawFloat(ctx, fl, t) {
    const p = clamp01((t - fl.t0) / FLOAT_MS);
    if (p >= 1) return;
    const size = Math.max(24, Math.round(0.05 * S));
    ctx.font = `700 ${size}px 'LS Holo', ui-monospace, monospace`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const y = (fl.y != null ? fl.y - 0.04 * S : cy - 0.085 * S) - 0.07 * S * easeOut(p);
    const x = fl.x != null ? fl.x : cx + 0.12 * S;
    const a = p < 0.7 ? 1 : 1 - (p - 0.7) / 0.3;
    ctx.fillStyle = `rgba(255,190,90,${0.35 * a})`;
    ctx.fillText(fl.text, x, y + 1);
    ctx.fillStyle = `rgba(255,236,200,${a})`;
    ctx.fillText(fl.text, x, y);
  }
  function drawWave(ctx, wv, t) {
    const p = clamp01((t - wv.t0) / WAVE_MS);
    if (p >= 1) return;
    const e = easeOut(p);
    const tint = wv.gold ? [255, 200, 110] : [255, 44, 40];
    for (const [lag, col, w] of [[0, [255, 255, 255], 8], [0.08, tint, 6], [0.16, [120, 220, 255], 4]]) {
      const q = clamp01((p - lag) / (1 - lag));
      if (q <= 0) continue;
      ctx.beginPath(); ctx.arc(cx, cy, 0.08 * S + 0.72 * S * easeOut(q), 0, Math.PI * 2);
      ctx.lineWidth = Math.max(1, w * (1 - q)); ctx.strokeStyle = rgba(col, (1 - q) ** 1.3); ctx.stroke();
    }
    if (p < 0.25) {
      const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, 0.3 * S * e + 1);
      g.addColorStop(0, `rgba(255,255,255,${0.4 * (1 - p / 0.25)})`); g.addColorStop(1, 'rgba(255,40,40,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(cx, cy, 0.3 * S * e + 1, 0, Math.PI * 2); ctx.fill();
    }
  }
  /** AC-22: the Burst's red-white shockwave from the crosshair, out past the edges. */
  function drawBlast(ctx, bl, t) {
    if (reduced.matches) {                           // no shockwave: one still glow at the crosshair that fades out
      const q = 1 - (t - bl.t0) / RM_FADE_MS, R = 0.16 * S;
      if (q <= 0) return;
      const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, R);
      g.addColorStop(0, `rgba(255,255,255,${0.7 * q})`); g.addColorStop(0.4, `rgba(255,70,60,${0.4 * q})`); g.addColorStop(1, 'rgba(255,30,30,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.fill();
      return;
    }
    const p = clamp01((t - bl.t0) / BURST_MS);
    if (p >= 1) return;
    const Rmax = Math.hypot(W, H) * 0.62;
    {                                                // the pressure shell behind the front: a soft band, not a fill
      const R = 0.04 * S + Rmax * easeOut(p), g = ctx.createRadialGradient(cx, cy, R * 0.74, cx, cy, R);
      g.addColorStop(0, 'rgba(255,60,50,0)'); g.addColorStop(1, `rgba(255,96,80,${0.2 * (1 - p) ** 1.6})`);
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.fill();
    }
    for (const [lag, col, w] of [[0, [255, 250, 245], 9], [0.07, [255, 50, 44], 14], [0.16, [255, 120, 100], 5], [0.26, [255, 40, 40], 3]]) {
      const q = clamp01((p - lag) / (1 - lag));
      if (q <= 0 || q >= 1) continue;
      ctx.beginPath(); ctx.arc(cx, cy, 0.04 * S + Rmax * easeOut(q), 0, Math.PI * 2);
      if (lag === 0.07) {                            // the red front: hard outer edge, fire trailing inward
        const R = 0.04 * S + Rmax * easeOut(q), th = Math.min(R * 0.4, (0.045 + 0.045 * easeOut(q)) * S), g = ctx.createRadialGradient(cx, cy, R - th, cx, cy, R + 3);
        const k = (1 - q) ** 1.1;
        g.addColorStop(0, 'rgba(255,30,30,0)'); g.addColorStop(0.6, `rgba(255,36,34,${0.22 * k})`); g.addColorStop(0.88, `rgba(255,60,50,${0.75 * k})`); g.addColorStop(0.96, `rgba(255,190,170,${k})`); g.addColorStop(1, 'rgba(255,80,70,0)');
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(cx, cy, R + 3, 0, Math.PI * 2); ctx.arc(cx, cy, Math.max(0, R - th), 0, Math.PI * 2, true); ctx.fill();
        continue;
      }
      ctx.lineWidth = w * 2.2 * (1 - q) + 5; ctx.strokeStyle = rgba(col, 0.2 * (1 - q)); ctx.stroke();
      ctx.lineWidth = w * 0.7 * (1 - q) + 1.5; ctx.strokeStyle = rgba(col, (1 - q) ** 1.2); ctx.stroke();
    }
    if (p < 0.22) {                                  // one soft bloom at the centre (the only flash)
      const e = easeOut(p / 0.22), R = 0.06 * S + 0.22 * S * e;
      const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, R);
      g.addColorStop(0, `rgba(255,255,255,${0.75 * (1 - p / 0.22)})`); g.addColorStop(0.4, `rgba(255,70,60,${0.4 * (1 - p / 0.22)})`); g.addColorStop(1, 'rgba(255,30,30,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.fill();
    }
    if (p < 0.6) {                                   // radial streaks racing out with the front
      const q = p / 0.6, r1 = 0.08 * S + Rmax * easeOut(q), r0 = r1 * 0.72;
      ctx.lineCap = 'round'; ctx.lineWidth = 3;
      for (let i = 0; i < 18; i++) {
        const an = (i / 18) * Math.PI * 2 + bl.id * 0.31;
        ctx.strokeStyle = `rgba(255,${i % 2 ? 230 : 80},${i % 2 ? 220 : 70},${0.8 * (1 - q)})`;
        ctx.beginPath(); ctx.moveTo(cx + Math.cos(an) * r0, cy + Math.sin(an) * r0); ctx.lineTo(cx + Math.cos(an) * r1, cy + Math.sin(an) * r1); ctx.stroke();
      }
    }
  }
  /** Collect every solid in view, rasterize them together, remember where they go. */
  let solids = [];
  const kindsSeen = new Set();
  function queueSolids(t) {
    const r = 0.04 * S, put = (kind, shape, ang, x, y, a, scale = 1) => {
      kindsSeen.add(kind);
      solids.push({ it: field.rock(kind, shape, ang, rockRadius(shape, r) * scale), x, y, a });
    };
    solids = [];
    field.begin(dpr);
    if (state === 'intro') {
      const pose = objectPose(introTime(t));
      if (pose) {
        const q = pose.settled ? 1 : (pose.scale - 0.35) / 0.65;
        put(0, 0, (1 - q) * 1.4, cx + pose.x * S, cy + pose.y * S, pose.alpha, pose.scale);   // tumbles in, rests
      }
    } else if (heldObject && state === 'ready') {
      put(0, 0, 0, cx + heldObject.x * S, cy + heldObject.y * S, 1);   // still: no idle animation
    } else if (inRun()) {
      const rt = runNow(t), fade = state === 'ending' ? 1 - clamp01((t - endT0) / END_MS) : 1;
      for (const d of drones) {
        const p = dronePos(d, rt), x = cx + p.x * S, y = cy + p.y * S;
        if (x < -40 || y < -40 || x > W + 40 || y > H + 40) continue;
        put(d.kind, d.shape, droneAngle(d, rt), x, y, fade);
      }
    }
    for (const db of debris) queueDebris(db, t);
    field.commit();
  }
  const droneAngle = (d, rt) => d.spin + d.spinDir * (rt - d.t0) * d.spinRate;
  function drawDrones(ctx) { for (const s of solids) field.draw(ctx, s.it, s.x, s.y, s.a); }
  /** AC-26: the starfield clock runs only with the run (still on ready, paused, results). */
  function starTime(t) {
    if (reduced.matches || !inRun()) return starBase;
    const rt = runNow(t), out = state === 'ending' ? clamp01((t - endT0) / END_MS) : 0;
    return starBase + rt - 600 * (1 - Math.exp(-rt / 600)) + END_MS * (out - (out * out) / 2);   // eases in and out
  }
  function drawStars(ctx, t) {
    const fronts = [];                               // shock fronts nudge the stars they pass
    if (!reduced.matches) {
      for (const bl of blasts) { const p = clamp01((t - bl.t0) / BURST_MS); fronts.push([cx, cy, 0.04 * S + Math.hypot(W, H) * 0.62 * easeOut(p), 26 * (1 - p)]); }
      for (const im of impacts) { const a = t - im.t0 - SPLIT_MS - (im.dl || 0); if (a > 0 && !im.small) { const p = clamp01(a / 500); fronts.push([im.x, im.y, 0.02 * S + 0.13 * S * easeOut(p), 9 * (1 - p)]); } }
    }
    drawField(ctx, W, H, S, starTime(t), fronts);
  }
  // AC-24: small hollow red chevron at the entry edge, pointing along the path.
  const ARROW_PTS = [[11, 0], [-3, -10], [-9, -10], [3, 0], [-9, 10], [-3, 10]];   // ~20 px long
  function drawArrows(ctx, t) {
    if (!arrows.length || !(state === 'run' || state === 'paused')) return;
    const rt = runNow(t);
    for (const a of arrows) {
      if (rt < a.show || rt >= a.enter + WARN_OUT_MS) continue;
      const out = rt > a.enter ? 1 - (rt - a.enter) / WARN_OUT_MS : 1;
      const pulse = 0.8 + 0.2 * Math.cos(((rt - a.show) / 400) * Math.PI * 2);   // gentle, 2.5 Hz max 2 pulses
      const inA = clamp01((rt - a.show) / 120);
      const al = out * inA * pulse;
      const ang = (a.angle * Math.PI) / 180, co = Math.cos(ang), si = Math.sin(ang);
      const X = cx + a.x, Y = cy + a.y;
      ctx.beginPath();
      ARROW_PTS.forEach(([px, py], i) => { const qx = X + px * co - py * si, qy = Y + px * si + py * co; i ? ctx.lineTo(qx, qy) : ctx.moveTo(qx, qy); });
      ctx.closePath();
      ctx.lineJoin = 'round';
      ctx.strokeStyle = `rgba(255,50,40,${0.35 * al})`; ctx.lineWidth = 5; ctx.stroke();
      ctx.strokeStyle = `rgba(255,95,80,${al})`; ctx.lineWidth = 2.2; ctx.stroke();
    }
  }
  /** Whatever goes wrong while drawing the intro, he gets the ready screen: the
   *  picture is dropped and the next frame ends the intro. */
  function breakIntro(e) {
    introBroken = true;
    root.dataset.introError = String((e && e.message) || e);
    fx.width = fx.width;                             // clears it and any half-finished clip or transform
    fctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    wake();
  }
  function drawFx(t) {
    const ctx = fctx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, fx.width, fx.height);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (state === 'intro') {
      const it = introTime(t);
      if (!introBroken) {
        try {
          if (skipFade) {
            const q = clamp01((t - skipFade.t0) / SKIP_FADE_MS);
            if (q < 1) drawIntro(ctx, skipFade.from, W, H, S, 1 - q);
            drawIntro(ctx, it, W, H, S, q);
          } else {
            drawIntro(ctx, it, W, H, S, 1);
          }
        } catch (e) { breakIntro(e); }
      }
    }
    ctx.globalCompositeOperation = 'lighter';
    queueSolids(t);
    if (state !== 'intro') drawStars(ctx, t);
    // Hits first, live rocks and arrows over them: an explosion never hides a target.
    for (const wv of waves) drawWave(ctx, wv, t);
    for (const bl of blasts) drawBlast(ctx, bl, t);
    for (const db of debris) drawDebris(ctx, db, t);
    for (const im of impacts) drawImpact(ctx, im, t);
    drawDrones(ctx);
    drawArrows(ctx, t);
    for (const fz of fizzles) drawFizzle(ctx, fz, t);
    for (const b of bolts) drawBolt(ctx, b, t);
    for (const fl of floats) drawFloat(ctx, fl, t);
    ctx.globalCompositeOperation = 'source-over';
  }
  function drawAll(t) { drawScope(t); drawFx(t); }

  // -------------------------------------------------------------- readouts
  const setText = (el, s) => { if (el.textContent !== s) el.textContent = s; };
  function rankLine() {
    const r = rankOf(xp);
    return r >= RANKS.length - 1 ? `${RANKS[r].name} · MAX` : RANKS[r].name;
  }
  function setBar(frac, animate) {
    xpFill.style.transition = animate ? 'inline-size 1200ms cubic-bezier(.2,.8,.2,1)' : 'none';
    xpFill.style.inlineSize = `${(clamp01(frac) * 100).toFixed(1)}%`;
  }
  /** Text of the current state (called on transitions, and per frame in a run). */
  function renderText(t) {
    root.dataset.state = state;
    if (state === 'intro' || state === 'ready') {
      setText(rankName, rankLine());
      setText(line1, best != null ? `BEST ${formatScore(best)}` : '');
      setText(line2, best != null || total > 0 ? (results ? 'PINCH TO PLAY AGAIN' : 'PINCH TO START') : 'PINCH TO START');
      setText(line3, '');
    } else if (state === 'run' || state === 'ending') {
      const rt = runNow(t);
      const left = Math.ceil((RUN_MS - rt) / 1000);
      setText(line1, state === 'run' && left <= 10 && left > 0 ? String(left) : '');
      setText(line2, state === 'run' && venting(rt) ? 'VENT' : '');
      setText(line3, state === 'run' && t - chargeT0 < BURST_LABEL_MS ? 'BURST' : '');
    } else if (state === 'paused') {
      setText(line1, '');
      setText(line2, 'PAUSED · PINCH TO RESUME');
      setText(line3, '');
    } else if (state === 'results' && results) {
      const banner = t < rankUpUntil;
      setText(rankName, banner ? `RANK UP · ${RANKS[results.rankNow].name}` : `${rankLine()}  +${formatScore(results.gain)} XP`);
      setText(line1, results.newBest ? 'NEW BEST' : `BEST ${formatScore(results.best)} · ${formatScore(results.best - results.score)} TO GO`);
      setText(line2, `TOTAL ${formatScore(total)}`);
      setText(line3, banner ? RANKS[results.rankNow].unlock : t - resultsT0 >= RESULTS_LOCK_MS ? 'PINCH TO PLAY AGAIN' : '');
    }
    root.classList.toggle('is-run', inRun());
    root.classList.toggle('is-results', state === 'results');
    root.classList.toggle('is-new-best', state === 'results' && !!results && results.newBest);
    root.classList.toggle('is-rankup', state === 'results' && t < rankUpUntil);
    root.classList.toggle('is-vent', state === 'run' && venting(runNow(t)));
    root.classList.toggle('is-last10', state === 'run' && RUN_MS - runNow(t) <= 10000);
    root.classList.toggle('is-charge-new', state === 'run' && t - chargeT0 < BURST_LABEL_MS);
    renderPips(t);
  }
  function renderPips(t) {
    const fresh = t - chargeT0 < BURST_LABEL_MS;
    pips.forEach((el, i) => {
      el.classList.toggle('is-on', inRun() && i < charges);
      el.classList.toggle('is-new', inRun() && fresh && i === charges - 1);
    });
  }
  function renderScore(t) {
    const text = formatScore(shown);
    setText(scoreEl, text);
    scoreEl.classList.toggle('is-gain', t < gainUntil);
    scoreEl.setAttribute('aria-label', inRun() || state === 'results' ? 'Run score' : 'Total score');
  }
  function renderCombo() {
    const c = inRun() ? combo : 0;
    setText(comboN, c >= 2 ? `x${c}` : '');
    comboEl.classList.toggle('is-hot', c >= 5);
    comboEl.classList.toggle('is-max', c >= COMBO_CAP);
  }
  function renderState(t) {
    const rt = runNow(t);
    const hv = inRun() ? heatAt(rt) : 0;
    const ds = root.dataset;
    ds.state = state;
    ds.score = String(total);
    ds.shown = String(shown);
    ds.runScore = String(runScore);
    ds.runMs = String(Math.round(rt));
    ds.combo = String(Math.max(1, inRun() ? combo : 1));
    ds.heat = String(Math.floor(hv * 10 + 1e-6));
    ds.heatLevel = hv.toFixed(2);
    ds.venting = String(inRun() && venting(rt));
    ds.overdrive = String(inRun() && combo >= COMBO_CAP);
    ds.drones = String(state === 'ready' && heldObject ? 1 : inRun() ? drones.length : 0);
    ds.bolts = String(bolts.length);
    ds.shots = String(shots);
    ds.hits = String(hits);
    ds.misses = String(misses);
    ds.overheats = String(overheats);
    ds.streak = String(streak);
    ds.charges = String(charges);
    ds.bursts = String(bursts);
    ds.xp = String(xp);
    ds.rank = RANKS[rankOf(xp)].name;
    ds.look = RANKS[lookRank].name;
    ds.best = best == null ? '' : String(best);
    ds.introMs = state === 'intro' ? String(Math.round(introTime(t))) : '';
    ds.booting = String(bootProgress(t) < 1);
    ds.recoil = String(t - recoilT0 < RECOIL_MS);
    root.classList.toggle('is-look-ace', lookRank === 2);
    root.classList.toggle('is-look-legend', lookRank >= 3);
  }

  // ------------------------------------------------------------- the loop
  function bankPoints(pts) {
    runScore += pts;
    total = Math.min(Number.MAX_SAFE_INTEGER, total + pts);
    xp = Math.min(Number.MAX_SAFE_INTEGER, xp + pts);
    writeNum(K('score'), total);
    writeNum(K('xp'), xp);
  }
  /** Start the AC-27 break-up of rock `d` as it is at run time rt. Looks only. */
  function shatter(d, rt, t, { id, dl = 0, small = false, aim, impact }) {
    const p = dronePos(d, rt), q = dronePos(d, rt + 10), r = rockRadius(d.shape, 0.04 * S);
    // The puncture: the point of the rock nearest where the hit came from.
    let px = (aim[0] - p.x) * S, py = (aim[1] - p.y) * S;
    const l = Math.hypot(px, py), m = 0.55 * r;
    if (l > m) { px *= m / l; py *= m / l; }
    const x = cx + p.x * S, y = cy + p.y * S;
    debris.push({ id, t0: t, dl, small, x, y, vx: ((q.x - p.x) * S) / 10, vy: ((q.y - p.y) * S) / 10, kind: d.kind, seed: d.shape, ang: droneAngle(d, rt), spin: d.spinDir * d.spinRate, r, px, py });
    impacts.push({ ...impact, t0: t, dl, x: x + px, y: y + py });
  }
  /** AC-15b: on arrival, the drone nearest the crosshair within the hit
   *  radius is destroyed. evalRt: run time at which to judge positions. */
  function resolveBolt(b, t, evalRt, show = true) {
    let hit = null, bestD = HIT_R;
    for (const d of drones) {
      const p = dronePos(d, evalRt);
      if (p.u < 0 || p.u > 1) continue;
      const dist = Math.hypot(p.x, p.y);
      if (dist <= bestD) { bestD = dist; hit = { d, p }; }
    }
    if (hit) {
      drones.splice(drones.indexOf(hit.d), 1);
      combo = Math.min(COMBO_CAP, combo + 1);
      streak++;
      if (streak % BURST_EVERY === 0 && charges < BURST_CAP) { charges++; chargeT0 = t; }   // AC-21b
      const pts = 10 * combo;
      bankPoints(pts);
      hits++;
      root.dataset.last = 'hit';
      if (show) {
        shatter(hit.d, evalRt, t, { id: b.id, aim: [0, 0], impact: { id: b.id, combo, nova: lookRank >= 1, side: b.side } });
        floats.push({ t0: t, text: `+${pts}` });
        gainUntil = t + GAIN_MS;
        playSfx('hit');
      }
    } else if (b.robbed) {                            // AC-22b: the Burst took its target: fizzle, not a miss
      root.dataset.last = 'robbed';
      if (show) fizzles.push({ t0: t });
    } else {
      combo = 0; streak = 0;
      misses++;
      root.dataset.last = 'miss';
      if (show) fizzles.push({ t0: t });
    }
    renderCombo();
  }
  function frame() {
    raf = 0;
    if (doc.hidden) return;
    const t = now();
    if (state === 'intro' && introBroken) finishIntro(t);
    if (state === 'intro' && introHold == null) {
      const it = introTime(t);
      if (it >= INTRO_FADE_AT && audio && !introFade) fadeIntro(Math.max(2000, INTRO_MS - it));
      if (it >= TEXT_AT && !textShown) revealText();
      if (it >= INTRO_MS) finishIntro(t);
    }
    if (skipFade && t - skipFade.t0 >= SKIP_FADE_MS) skipFade = null;
    if (state === 'run') {
      const rt = runNow(t);
      if (rt >= RUN_MS) beginEnd(t); else stepRun(rt);
    }
    while (bolts.length && t - bolts[0].t0 >= BOLT_MS) {
      const b = bolts.shift();
      if (inRun()) resolveBolt(b, t, runNow(t));
    }
    if (state === 'ending' && !bolts.length && t - endT0 >= END_MS) showResults(t);
    prune(t);
    const target = inRun() || state === 'results' ? runScore : total;
    if (shown !== target && t - lastTick >= TICK_MS) {
      shown = shown > target ? target : Math.min(target, shown + Math.max(1, Math.ceil((target - shown) / 3)));
      lastTick = t;
    }
    drawAll(t);
    renderScore(t);
    renderCombo();
    if (inRun()) renderText(t);
    renderState(t);
    const baked = field.bake(3);                      // a few ms per frame during the intro, then never again
    const real = performance.now();
    if (state === 'run' && lastFrame) { const g = real - lastFrame; gapMax = Math.max(gapMax, g); gapSum += g; gapN++; }
    lastFrame = real;
    frames++;
    root.dataset.frames = String(frames);
    const busy = (state === 'intro' && introHold == null) || state === 'run' || state === 'ending' || !!skipFade
      || bolts.length > 0 || impacts.length > 0 || debris.length > 0 || fizzles.length > 0 || floats.length > 0 || waves.length > 0 || blasts.length > 0
      || shown !== target || t < gainUntil || t - recoilT0 < RECOIL_MS || t - clickT0 < 160 || (!baked && introHold == null);
    root.dataset.animating = String(!!busy);
    if (busy && frozen == null) raf = requestAnimationFrame(frame);
  }
  function prune(t) {
    const drop = (arr, ms) => { for (let i = arr.length - 1; i >= 0; i--) if (t - arr[i].t0 >= ms) arr.splice(i, 1); };
    drop(impacts, IMPACT_MS + 220); drop(debris, DEBRIS_MS); drop(fizzles, FIZZLE_MS); drop(floats, FLOAT_MS); drop(waves, WAVE_MS); drop(blasts, BURST_MS);
  }
  function wake() {
    if (frozen != null) return;
    if (!raf && !doc.hidden) { lastFrame = 0; }
    if (!raf && !doc.hidden) raf = requestAnimationFrame(frame);
    root.dataset.animating = 'true';
  }
  function redraw() { const t = now(); drawAll(t); renderScore(t); renderCombo(); renderText(t); renderState(t); }

  // ------------------------------------------------------------- intro
  // AC-20 (r7.2): the intro cue. Played by an <audio> element (starts at
  // once, same autoplay rules as before). When Web Audio is running it is
  // routed through a GainNode at the start (the cue is near-silent there), so
  // the fade is a sample-accurate equal-power curve; otherwise the element's
  // volume follows the same curve every 20 ms. It is never paused while its
  // gain is above silence: pause() only after the curve has reached 0. The
  // file itself also ends in a long natural tail to silence (14 s).
  const INTRO_FADE_AT = INTRO_MS - 2300;             // full intro: 2.3 s fade, silent as the ready text lands
  const INTRO_SKIP_FADE_MS = 1200;                   // skip: 1.2 s
  const INTRO_VOL = 0.85;
  const fadeCurve = (p) => Math.cos(clamp01(p) * Math.PI / 2) ** 1.5;   // smooth, no steps, ends at 0
  let introGainNode = null, introFade = null, introFadeTimer = 0, introIv = 0;
  /** Fetch the cue while the pictures load, so it starts with the take. */
  let cue = null;
  function loadCue() {
    const a = new Audio();
    a.preload = 'auto';
    a.src = 'intro.ogg?v=11';
    return a;
  }
  function startAudio() {
    root.dataset.audio = 'off';
    if (testIntro != null) return;                   // tests: silent, deterministic
    try {
      const a = cue || loadCue();
      cue = null;
      a.volume = INTRO_VOL;
      a.addEventListener('error', () => { root.dataset.audio = 'error'; });
      a.addEventListener('ended', () => { if (audio === a) { audio = null; root.dataset.audio = 'ended'; } });
      audio = a;
      root.dataset.audio = 'starting';
      const p = a.play();
      const onPlaying = () => {
        if (audio !== a) return;
        root.dataset.audio = 'playing';
        // Route through Web Audio only if it is already running and we are
        // still in the cue's near-silent opening (no audible switch).
        try {
          if (sfx.ctx && sfx.ctx.state === 'running' && a.currentTime < 0.35 && !introFade) {
            const src = sfx.ctx.createMediaElementSource(a);
            introGainNode = sfx.ctx.createGain();
            introGainNode.gain.value = INTRO_VOL;
            a.volume = 1;
            src.connect(introGainNode).connect(sfx.ctx.destination);
            root.dataset.audioMode = 'webaudio';
          } else root.dataset.audioMode = 'element';
        } catch { root.dataset.audioMode = 'element'; }
      };
      if (p && typeof p.then === 'function') p.then(onPlaying, () => { root.dataset.audio = 'blocked'; });
      else onPlaying();
    } catch { root.dataset.audio = 'off'; }
  }
  /** Fade the intro cue to silence over `ms` on the equal-power curve, then pause it. */
  function fadeIntro(ms) {
    const a = audio;
    if (!a || introFade) return;
    introFade = { t0: now(), ms };
    root.dataset.audio = 'fading';
    if (a.paused) { stopIntroNow(); return; }
    if (introGainNode) {
      try {
        const g = introGainNode.gain, ct = sfx.ctx.currentTime, n = 64, curve = new Float32Array(n);
        const from = g.value;
        for (let i = 0; i < n; i++) curve[i] = from * fadeCurve(i / (n - 1));
        g.cancelScheduledValues(ct);
        g.setValueCurveAtTime(curve, ct, ms / 1000);
      } catch { introGainNode = null; }
    }
    if (!introGainNode) {
      const v0 = a.volume;
      introIv = setInterval(() => {
        const q = (now() - introFade.t0) / ms;
        try { a.volume = Math.max(0, v0 * fadeCurve(q)); } catch { /* ignore */ }
        if (q >= 1) { clearInterval(introIv); introIv = 0; }
      }, 20);
    }
    introFadeTimer = setTimeout(() => stopIntroNow(), ms + 120);   // gain is 0 by now
  }
  /** Stop the cue at once: only after the fade has reached 0, or when the app is leaving (hide, Back) or a test seeks. */
  function stopIntroNow() {
    clearTimeout(introFadeTimer); clearInterval(introIv); introIv = 0;
    const a = audio;
    audio = null;
    if (a) { try { a.pause(); } catch { /* ignore */ } }
    root.dataset.audio = a ? 'ended' : root.dataset.audio;
  }
  function introGainNow() {
    if (introGainNode) return +introGainNode.gain.value.toFixed(4);
    if (audio) return +audio.volume.toFixed(4);
    return 0;
  }

  // AC-23 (r7.2): gameplay sound. Web Audio, buffers fetched from the bundle
  // and decoded at load; a 4-voice cap (oldest fades out over ~20 ms, never a
  // click); the same sound re-triggered within 40 ms is skipped; a limiter on
  // the bus so the sum never clips; levels ~7–11 dB under the intro's peak.
  // Only in a run. Blocked or failed audio = silence, nothing waits on it.
  const sfx = (() => {
    const o = { ctx: null, bus: null, buf: {}, voices: [], last: {}, log: [] };
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return o;
      o.ctx = new AC({ latencyHint: 'interactive' });
      const lim = o.ctx.createDynamicsCompressor();
      lim.threshold.value = -6; lim.knee.value = 0; lim.ratio.value = 20; lim.attack.value = 0.002; lim.release.value = 0.12;
      o.bus = o.ctx.createGain();
      o.bus.connect(lim).connect(o.ctx.destination);
      for (const name of ['laser', 'hit', 'burst']) {
        fetch(`sfx-${name}.ogg?v=11`)
          .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error('http'))))
          .then((ab) => o.ctx.decodeAudioData(ab))
          .then((b) => { o.buf[name] = b; }, () => { /* silent fallback */ });
      }
    } catch { o.ctx = null; }
    return o;
  })();
  const SFX_GAIN = { laser: 0.3, hit: 0.38, burst: 0.38 };
  function unlockAudio() {
    if (sfx.ctx && sfx.ctx.state === 'suspended') { try { sfx.ctx.resume().catch(() => {}); } catch { /* ignore */ } }
  }
  function playSfx(name, pan = 0) {
    const t = now();
    const entry = { name, t: Math.round(t), played: false, voices: 0 };
    sfx.log.push(entry);
    if (sfx.log.length > 200) sfx.log.shift();
    if (state !== 'run') { entry.reason = 'not-run'; return; }
    const ctx = sfx.ctx, b = sfx.buf[name];
    if (!ctx || !b) { entry.reason = ctx ? 'not-loaded' : 'no-audio'; return; }
    if (ctx.state !== 'running') { unlockAudio(); entry.reason = 'suspended'; return; }
    if (t - (sfx.last[name] || -1e9) < 40) { entry.reason = 'retrigger'; return; }
    sfx.last[name] = t;
    try {
      const ct = ctx.currentTime;
      sfx.voices = sfx.voices.filter((v) => !v.done);
      while (sfx.voices.length >= 4) {               // voice cap: fade the oldest out, no click
        const v = sfx.voices.shift();
        try { v.g.gain.cancelScheduledValues(ct); v.g.gain.setTargetAtTime(0, ct, 0.012); v.src.stop(ct + 0.08); } catch { /* ignore */ }
        v.done = true;
      }
      const src = ctx.createBufferSource(); src.buffer = b;
      const g = ctx.createGain(); g.gain.value = SFX_GAIN[name] || 0.3;
      let node = src.connect(g);
      if (pan && ctx.createStereoPanner) { const p = ctx.createStereoPanner(); p.pan.value = pan; node = node.connect(p); }
      node.connect(sfx.bus);
      const v = { src, g, done: false, name };
      src.onended = () => { v.done = true; };
      src.start();
      sfx.voices.push(v);
      entry.played = true;
      entry.voices = sfx.voices.length;
    } catch { entry.reason = 'error'; }
  }
  /** AC-23(g): fade everything in flight out within ~0.3 s. */
  function stopSfx(sec = 0.25) {
    if (!sfx.ctx) return;
    const ct = sfx.ctx.currentTime;
    for (const v of sfx.voices) {
      if (v.done) continue;
      try { v.g.gain.cancelScheduledValues(ct); v.g.gain.setTargetAtTime(0, ct, sec / 4); v.src.stop(ct + sec); } catch { /* ignore */ }
      v.done = true;
    }
    sfx.voices = [];
  }
  function revealText() {
    textShown = true;
    root.classList.remove('is-intro');
    renderText(now());
  }
  function finishIntro(t) {
    state = 'ready';
    waiting = false; freeArt();
    introHold = null; skipFade = null;
    heldObject = { x: HELD.x, y: HELD.y };
    if (!textShown) revealText();
    if (audio && !introFade) fadeIntro(INTRO_SKIP_FADE_MS);   // normally already fading since INTRO_FADE_AT
    renderText(t);
  }
  function skipIntro(t) {
    if (state !== 'intro') return;
    const it = introTime(t);
    if (it >= POWER_AT) return;                      // already at the power-on
    waiting = false;
    skipFade = { from: it, t0: t };
    introHold = null;
    introT0 = t - POWER_AT;
    fadeIntro(INTRO_SKIP_FADE_MS);
    unlockAudio();                                   // the pinch is a gesture
    wake();
  }

  // ------------------------------------------------------------- runs
  function startRun(t) {
    clearResultsTimers();
    state = 'run';
    results = null;
    runScore = 0; shown = 0; combo = 0;
    streak = 0; charges = 0; chargeT0 = -Infinity; burstGuardUntil = 0;
    heat = 0; heatT = 0; ventT0 = null;
    runAcc = 0; resumeAt = t;
    runShots = 0;
    drones.length = 0; waves.length = 0; arrows = [];
    rng = mulberry32(seedOverride != null ? seedOverride : (Math.random() * 4294967296) >>> 0);
    xpAtStart = xp;
    if (heldObject) {                                // AC-19e: the object is the first drone
      drones.push(makeDrone(0, { from: heldObject })); arrows = [];
      heldObject = null;
      nextSpawn = 0;
    } else {
      nextSpawn = 200;
    }
    renderText(t); renderCombo();
    wake();
  }
  /** AC-22: a swipe in a run spends one charge and destroys every target on screen. */
  function burst(t) {
    if (state !== 'run' || charges < 1 || t < burstGuardUntil) return false;
    const rt = runNow(t), hx = W / 2 / S, hy = H / 2 / S;
    const targets = [];
    for (const d of drones) {
      const p = dronePos(d, rt);
      if (p.u >= 0 && p.u <= 1 && Math.abs(p.x) <= hx && Math.abs(p.y) <= hy) targets.push({ d, p });
    }
    if (!targets.length) return false;                // AC-22d: keep the charge
    charges--; bursts++;
    burstGuardUntil = t + BURST_GUARD_MS;
    const pts = 10 * Math.max(1, combo);              // D33: as a hit at the current combo; combo/streak unchanged
    for (const { d, p } of targets) {
      drones.splice(drones.indexOf(d), 1);
      bankPoints(pts);
      const x = cx + p.x * S, y = cy + p.y * S;
      // The one shockwave takes them all; farther rocks let go a few frames later.
      const dl = reduced.matches ? 0 : Math.min(60, (90 * Math.hypot(p.x, p.y)) / 0.6);
      shatter(d, rt, t, { id: d.id + 500, dl, small: true, aim: [0, 0], impact: { id: 1000 + bursts * 7 + d.id, combo: Math.max(1, combo), small: true } });
      floats.push({ t0: t, text: `+${pts}`, x, y });
    }
    for (const b of bolts) b.robbed = true;          // AC-22b
    blasts.push({ t0: t, id: bursts });
    playSfx('burst');                                 // D39: one big boom, not one per rock
    gainUntil = t + GAIN_MS;
    root.dataset.last = 'burst';
    drawAll(t); renderState(t);
    wake();
    return true;
  }
  function shoot(t) {
    const rt = runNow(t);
    if (venting(rt)) { clickT0 = t; wake(); return; }       // locked: no bolt, a dull click
    heat = heatAt(rt) + HEAT_SHOT; heatT = rt;
    if (heat >= 1) {                                 // overheat: vent for 2 s, combo resets
      heat = 1; ventT0 = rt; ventFlashT0 = t; combo = 0; streak = 0; overheats++;
      renderCombo();
    }
    shots++; runShots++;
    bolts.push({ id: shots, t0: t, side: runShots % 2 === 1 ? 1 : -1, od: combo >= COMBO_CAP, comet: lookRank >= 3 });
    playSfx('laser', runShots % 2 === 1 ? 0.3 : -0.3);
    recoilT0 = t;
    drawAll(t); renderState(t);
    wake();
  }
  function beginEnd(t) {
    stopSfx(0.25);
    runAcc = RUN_MS;
    state = 'ending';
    endT0 = t;
    renderText(t);
  }
  function clearResultsTimers() { resultsTimers.forEach(clearTimeout); resultsTimers = []; }
  function showResults(t) {
    if (!reduced.matches) starBase = starTime(t);    // hold the stars exactly where they are
    state = 'results';
    resultsT0 = t;
    const first = best == null;
    const newBest = first || runScore > best;
    if (newBest) { best = runScore; writeNum(K('best'), best); }
    const rankBefore = rankOf(xpAtStart), rankNow = rankOf(xp);
    results = { score: runScore, newBest, best, gain: xp - xpAtStart, rankBefore, rankNow };
    drones.length = 0; arrows = [];
    charges = 0; streak = 0;                         // AC-21d: unused charges are lost at the end
    shown = runScore;                                // AC-4 r6.3: the run score is the results headline
    gainUntil = t + 600;
    if (newBest) waves.push({ t0: t, gold: false });
    if (rankNow > rankBefore) {
      lookRank = rankNow; buildBody();
      rankUpUntil = t + RANKUP_MS;
      waves.push({ t0: t + (newBest ? 350 : 0), gold: true });
      setBar(0, false);
    } else {
      rankUpUntil = 0;
      setBar(xpFrac(xpAtStart), false);
    }
    void xpFill.offsetWidth;                         // start the fill from the old value
    setBar(xpFrac(xp), true);
    renderText(t); renderCombo();
    resultsTimers.push(setTimeout(() => { if (state === 'results') redraw(); }, RESULTS_LOCK_MS + 10));
    if (rankUpUntil) resultsTimers.push(setTimeout(() => { if (state === 'results') redraw(); }, RANKUP_MS + 10));
    wake();
  }
  function pauseRun(t) {
    stopSfx(0.05);
    runAcc = runNow(t);
    state = 'paused';
    // AC-16f: bolts in flight resolve now by the hit rule, judged where the
    // drones would be when each bolt arrives. No stale effects on return.
    while (bolts.length) {
      const b = bolts.shift();
      resolveBolt(b, t, runAcc + Math.max(0, BOLT_MS - (t - b.t0)), false);
    }
  }
  function resume(t) {
    state = 'run';
    resumeAt = t;
    renderText(t);
    wake();
  }

  // ------------------------------------------------------------ input
  function onPinch() {
    const t = now();
    unlockAudio();                                   // AC-23(h): a pinch unlocks Web Audio if needed
    if (state === 'intro') skipIntro(t);
    else if (state === 'ready') startRun(t);
    else if (state === 'run') shoot(t);
    else if (state === 'paused') resume(t);
    else if (state === 'results' && t - resultsT0 >= RESULTS_LOCK_MS) startRun(t);
  }
  fire.addEventListener('click', onPinch);
  // If focus is ever lost (nothing focused: keys land on <body>), the first
  // select must still count. Only when NOTHING is focused; arrows, Back and
  // the menu are left alone.
  doc.addEventListener('keydown', (e) => {
    const a = doc.activeElement;
    if (e.key !== 'Enter' || e.defaultPrevented || (a && a !== doc.body && a !== doc.documentElement)) return;
    e.preventDefault();
    fire.focus({ preventScroll: true });
    onPinch();
  });

  // AC-7 / AC-22 (r7): a swipe arrives as an arrow keydown (Meta docs:
  // ArrowUp/Down/Left/Right). Only during an active run are the four arrows
  // consumed (no focus move, no scroll); in every other state they are left
  // to the system. Back/Escape/history are never touched.
  doc.addEventListener('keydown', (e) => {
    if (!ARROWS.has(e.key) || state !== 'run') return;
    e.preventDefault();
    if (e.repeat) return;
    burst(now());
  });

  // AC-8 / AC-16f / AC-19: hidden → no frames; a run pauses; the intro stops
  // (and on return goes straight to ready); effects are dropped.
  function flush() {
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
    const t = now();
    if (state === 'intro') { stopIntroNow(); finishIntro(t); }
    stopSfx(0.05);
    if (state === 'run') pauseRun(t);
    if (state === 'ending') {
      while (bolts.length) resolveBolt(bolts.shift(), t, RUN_MS, false);
      showResults(t);
    }
    if (state === 'results') { clearResultsTimers(); rankUpUntil = 0; resultsT0 = -Infinity; setBar(xpFrac(xp), false); }
    bolts.length = 0;
    impacts.length = 0; debris.length = 0; fizzles.length = 0; floats.length = 0; waves.length = 0; blasts.length = 0;
    chargeT0 = -Infinity; burstGuardUntil = 0;
    skipFade = null;
    gainUntil = 0; recoilT0 = -Infinity; clickT0 = -Infinity;
    shown = inRun() || state === 'results' ? runScore : total;
    renderScore(t); renderText(t); renderState(t);
    root.dataset.animating = 'false';
  }
  function onVisibility() {
    if (doc.hidden) { flush(); return; }
    if (!root.contains(doc.activeElement)) fire.focus({ preventScroll: true });
    redraw();
    wake();
  }
  doc.addEventListener('visibilitychange', onVisibility);
  window.addEventListener('pageshow', onVisibility);
  try { new ResizeObserver(() => layout()).observe(root); } catch { window.addEventListener('resize', layout); }

  // ------------------------------------------------------------ start
  root.classList.add('is-intro');
  setBar(xpFrac(xp), false);
  layout();
  if (testIntro === 'off') {
    introHold = null; finishIntro(now());
  } else if (testIntro === 'skip') {
    introT0 = now() - POWER_AT;
  } else if (testIntro != null && testIntro !== '' && Number.isFinite(Number(testIntro))) {
    introHold = Math.max(0, Math.min(INTRO_MS, Number(testIntro)));
    if (introHold >= TEXT_AT) revealText();
  } else {
    // Start the take (and its sound, together) once the pictures are decoded,
    // or after ART_WAIT_MS at the latest. A pinch meanwhile skips as always.
    waiting = true; introHold = 0;
    try { cue = loadCue(); } catch { /* startAudio tries again */ }
    const go = () => {
      if (!waiting || state !== 'intro') return;
      waiting = false;
      try { prepareIntro((S * dpr) / 1000); } catch (e) { breakIntro(e); }
      takeStarted();
      introHold = null; introT0 = now();
      startAudio(); wake();
    };
    // The limit counts from launch, not from when this code arrived.
    loadArt().then(go); setTimeout(go, Math.max(100, ART_WAIT_MS - (performance.now() - launchedAt)));
  }
  if (state === 'intro') loadArt().then(() => { if (state === 'intro' && introHold != null) redraw(); });
  renderScore(0); renderCombo(); renderText(now());
  root.dataset.shots = '0';
  root.dataset.frames = '0';
  renderState(now());
  fire.focus({ preventScroll: true });
  try { doc.fonts && doc.fonts.ready.then(() => redraw()); } catch { /* optional */ }
  wake();

  // ------------------------------------------------------------ test hooks
  // Inert unless called (AC-9). freeze / step / unfreeze: AC-28(g). See BUILD_NOTES "Test hooks".
  const api = {
    state() {
      const t = now(), rt = runNow(t);
      return {
        state, introMs: state === 'intro' ? Math.round(introTime(t)) : null, runMs: Math.round(rt),
        runScore, total, xp, best, rank: RANKS[rankOf(xp)].name, look: RANKS[lookRank].name,
        combo, streak, charges, bursts, heat: +(inRun() ? heatAt(rt) : 0).toFixed(3), venting: inRun() && venting(rt),
        shots, hits, misses, overheats, bolts: bolts.length, hitRadiusPx: HIT_R * S,
        held: heldObject ? { x: heldObject.x * S, y: heldObject.y * S } : null,
        drones: drones.map((d) => { const p = dronePos(d, rt); return { id: d.id, x: +(p.x * S).toFixed(1), y: +(p.y * S).toFixed(1), u: +p.u.toFixed(3), dist: +(Math.hypot(p.x, p.y) * S).toFixed(1) }; }),
        audio: root.dataset.audio, audioMode: root.dataset.audioMode || 'none', introGain: introGainNow(),
      };
    },
    /** AC-28(g): hold the app clock (rocks, stars, hits, bolts all stop where they are). */
    freeze() { if (frozen == null) { frozen = performance.now() - clockOff; if (raf) cancelAnimationFrame(raf); raf = 0; } redraw(); return Math.round(frozen); },
    /** Advance the held clock by ms in 1/60 s frames, exactly repeatable. */
    step(ms = 1000 / 60) {
      if (frozen == null) api.freeze();
      const n = Math.max(1, Math.round((ms * 60) / 1000)), dt = ms / n;
      for (let i = 0; i < n; i++) { frozen += dt; frame(); }
      redraw();
      return api.state();
    },
    /** Let the clock run on from where it was held, without a jump. */
    unfreeze() { if (frozen == null) return false; clockOff = performance.now() - frozen; frozen = null; wake(); return true; },
    /** What the r8 renderer is doing: rock kinds seen, raster cost (ms), run frame gaps (ms). */
    look() {
      return { kinds: [...kindsSeen].sort(), ...field.info(), reduced: reduced.matches, starMs: Math.round(starTime(now())), frameMs: gapN ? +(gapSum / gapN).toFixed(2) : null, frameMaxMs: +gapMax.toFixed(1), frames: gapN,
        rocks: solids.map((s) => ({ x: +s.x.toFixed(1), y: +s.y.toFixed(1), alpha: s.a })), breaking: debris.length };
    },
    clearLook() { kindsSeen.clear(); gapMax = gapSum = gapN = 0; return true; },
    seed(n) { seedOverride = n >>> 0; rng = mulberry32(seedOverride); return seedOverride; },
    autoSpawn(on) { autoSpawn = !!on; return autoSpawn; },
    /** Spawn a drone on a straight line through the centre: `angle` (deg,
     *  direction of travel; 0 = moving right), reaching the centre in
     *  `centerIn` ms (default 1000), crossing in `crossMs` (default: the
     *  ramp's speed now). Returns its id. Run only. */
    spawnDrone({ angle = 0, centerIn = 1000, crossMs } = {}) {
      if (!inRun()) return null;
      const d = makeDrone(runNow(now()), { angle, centerIn, crossMs });
      drones.push(d); wake(); return d.id;
    },
    /** AC-23(j): the sound trigger log [{name, t, played, voices, reason}] and AC-20 intro gain. */
    sound() { return { ctx: sfx.ctx ? sfx.ctx.state : 'none', loaded: Object.keys(sfx.buf), introGain: introGainNow(), introMode: root.dataset.audioMode || 'none', introFading: !!introFade, log: sfx.log.slice() }; },
    /** AC-24(e): the arrow log [{id, show, enter, x, y, angle}] (run ms; x/y px from centre) and live arrows. */
    arrows() { return { log: arrowLog.slice(), live: arrows.map((a) => ({ id: a.id })) }; },
    clearArrowLog() { arrowLog.length = 0; return true; },
    /** AC-15(d): crossing speed factor for a spawn at run time rt. */
    speedFactor(rt) { return spawnSpeed(rt) / speedAt(rt); },
    clearSoundLog() { sfx.log.length = 0; return true; },
    /** Set the Burst charges (0–3) for the current run. */
    setCharges(n) { if (!inRun()) return null; charges = Math.max(0, Math.min(BURST_CAP, n | 0)); redraw(); return charges; },
    /** Same as a swipe: fire a Burst if allowed. Returns true if it fired. */
    burst() { return burst(now()); },
    clearDrones() { drones.length = 0; arrows = []; heldObject = null; redraw(); },
    /** Fast-forward the run clock (drones, timer, heat and vent move with it). */
    ffwd(ms) { if (!inRun()) return null; runAcc += ms; if (state === 'run') { /* resumeAt unchanged */ } wake(); return Math.round(runNow(now())); },
    endRun() { if (state !== 'run') return null; runAcc += RUN_MS; wake(); return true; },
    setXP(n) { xp = Math.max(0, n | 0); writeNum(K('xp'), xp); lookRank = rankOf(xp); buildBody(); setBar(xpFrac(xp), false); redraw(); return xp; },
    setBest(n) { best = n == null ? null : Math.max(0, n | 0); try { if (best == null) localStorage.removeItem(K('best')); else writeNum(K('best'), best); } catch { /* ignore */ } redraw(); return best; },
    setScore(n) { total = Math.max(0, n | 0); shown = inRun() ? runScore : total; writeNum(K('score'), total); redraw(); return total; },
    /** Resolves true when the intro's pictures are decoded. */
    introArt() { return loadArt(); },
    /** Freeze the intro at `ms` (for stills). */
    seekIntro(ms) { if (state !== 'intro') return null; waiting = false; stopIntroNow(); introHold = Math.max(0, Math.min(INTRO_MS - 1, ms)); skipFade = null; if (introHold >= TEXT_AT) revealText(); redraw(); return introHold; },
    /** Resume playing from the held time. */
    playIntro() { if (state !== 'intro' || introHold == null) return null; introT0 = now() - introHold; introHold = null; wake(); return true; },
    skipIntro() { skipIntro(now()); return state; },
  };
  return { root, api, get total() { return total; } };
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
  const game = mount(appRoot, { launchedAt: 0 });
  window.lsTest = game.api;
  try {
    // Saving for offline downloads everything again: wait until the opening's
    // pictures are in, so it never competes with them.
    if ('serviceWorker' in navigator && window.isSecureContext) {
      const save = () => navigator.serviceWorker.register('./sw.js').catch(() => {});
      Promise.race([game.api.introArt(), new Promise((ok) => setTimeout(ok, 15000))]).then(save, save);
    }
  } catch { /* unavailable */ }
}
