// Laser Shooter launch intro (brief r9, "The seat"): one continuous
// first-person take, 9.9 s, light on black for an additive lens. You are the
// pilot; the camera is your eyes from the gantry to the scope.
//
//   0.0 - 2.8 s  BOARDING  Along the gantry arm at night: grating, pipes, work
//                          lights, vapour. Through a thick hatch into a tight
//                          cockpit whose instruments wake in a wave (1.8-2.65).
//   2.8 - 5.2 s  LAUNCH    Ignition at IGN: engine light floods up the struts,
//                          needles climb, smoke and sparks stream past, the
//                          tower and then the clouds fall away.
//   5.2 - 7.6 s  ORBIT     The shaking stops. Earth's limb rolls in: clouds,
//                          city lights, thin blue air; its light crosses the
//                          cabin, then the sun comes up.
//   7.6 - 9.9 s  GLASSES   He leans in until the window's ring frames the
//                          Holo-Scope as it powers on (POWER_AT, app.js); the
//                          struts slide out past his eyes; the first asteroid
//                          settles. The last frame is the ready screen.
//
// Everything is a pure function of t (ms), so tests can seek to any moment.
// Drawn in a 1000x1000 virtual square centred on the view.

export const INTRO_MS = 9900;
export const POWER_AT = 8400;     // Holo-Scope power-on (the AC-1 boot) starts here; a skip lands here
export const POWER_MS = 1000;
export const ART_WAIT_MS = 2200;  // the take starts once the pictures are decoded, or this long after launch at the latest
export const OBJECT_AT = 8600;    // the object appears far off ...
export const OBJECT_SETTLE = 9500; // ... and is held near the crosshair from here
export const TEXT_AT = 9350;      // ready text fades in (TEXT_AT .. INTRO_MS, 0.55 s)

const TAU = Math.PI * 2;
const cl = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
const seg = (t, a, b) => cl((t - a) / (b - a));
const ease = (p) => (p < 0.5 ? 4 * p * p * p : 1 - ((-2 * p + 2) ** 3) / 2);
const eOut = (p) => 1 - (1 - p) ** 3;
const eIn = (p) => p * p * p;
function hash(a, b = 0) {
  let h = Math.imul(a | 0, 374761393) ^ Math.imul((b | 0) + 1013, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
const rgba = (c, a) => `rgba(${c[0]},${c[1]},${c[2]},${a < 0 ? 0 : a > 1 ? 1 : a})`;

const ICE = [222, 248, 255];
const CYAN = [110, 215, 255];
const WARM = [255, 228, 186];
const AMBER = [255, 178, 92];
const FIRE = [255, 150, 70];
const LIMB = [130, 205, 255];
const AIRGLOW = [140, 255, 180];

// ------------------------------------------------------------ fixed sets
const STARS = Array.from({ length: 280 }, (_, i) => ({
  x: hash(i, 1) * 1300 - 150,
  y: hash(i, 2) * 1500 - 520,
  b: 0.2 + 0.8 * hash(i, 3) ** 2.4,
  tw: hash(i, 5) * TAU,
  tint: hash(i, 6),
}));
// Ground lights far below the gantry: half on three converging roads.
const GROUND = Array.from({ length: 120 }, (_, i) => {
  const road = i % 2 === 0 ? (i >> 1) % 3 : -1;
  const z = 28 + 300 * hash(i, 21) ** 1.4;
  const x = road >= 0 ? -70 + 70 * road + (hash(i, 22) - 0.5) * 4 : (hash(i, 23) - 0.5) * 320;
  return { x, z, b: 0.35 + 0.65 * hash(i, 24), warm: hash(i, 25) < 0.7 };
});
// --------------------------------------------------------------- helpers
function line(ctx, x0, y0, x1, y1) { ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); }
/** Crisp line over a soft wide glow. w in CSS px; U = virtual units per px. */
function glow(ctx, U, w, col, a, gw = 6) {
  ctx.lineWidth = (w + gw) * U; ctx.strokeStyle = rgba(col, a * 0.18); ctx.stroke();
  ctx.lineWidth = w * U; ctx.strokeStyle = rgba(col, a); ctx.stroke();
}
function dot(ctx, x, y, r, col, a) {
  if (a <= 0.003) return;
  ctx.fillStyle = rgba(col, a);
  ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
}
const BLOOMS = new Map();
/** A soft glow. One small picture per colour, drawn at any size. */
function bloom(ctx, x, y, r, col, a) {
  if (a <= 0.003 || r <= 0 || x + r < -400 || x - r > 1400 || y + r < -400 || y - r > 1400) return;
  const key = col.join();
  let im = BLOOMS.get(key);
  if (!im) {
    im = document.createElement('canvas'); im.width = im.height = 128;
    const c = im.getContext('2d'), g = c.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, rgba(col, 1)); g.addColorStop(0.35, rgba(col, 0.35)); g.addColorStop(1, rgba(col, 0));
    c.fillStyle = g; c.fillRect(0, 0, 128, 128); BLOOMS.set(key, im);
  }
  const ga = ctx.globalAlpha;
  ctx.globalAlpha = ga * Math.min(1, a); ctx.drawImage(im, x - r, y - r, 2 * r, 2 * r); ctx.globalAlpha = ga;
}

// r8 (AC-26): some of the orbit stars never leave. CARRY are the ones in view
// when the intro ends; they fade from the intro's look into three depth layers
// and become the run's starfield. At field time 0 they are exactly where the
// intro left them, so there is no jump into ready or into the run.
const DY_END = -(540 + 24) * 0.55;    // drawOutside's star offset at INTRO_MS
const BOX = 1080;                     // wrap box, virtual units (view = 1000)
const LAYERS = [                      // size px, brightness, drift (virtual px/s)
  { r: 1.5, a: 0.42, v: 14 }, { r: 2.0, a: 0.56, v: 36 }, { r: 2.6, a: 0.64, v: 80 },
];
const CARRY = new Set();
STARS.forEach((s, i) => {
  const y = s.y + DY_END;
  if (hash(i, 9) > 0.72 || s.x < -40 || s.x > 1040 || y < -40 || y > 1040) return;
  const h = hash(i, 8);
  s.layer = h < 0.5 ? 0 : h < 0.82 ? 1 : 2;
  CARRY.add(i);
});
const STAR = [206, 224, 255];
const smooth = (p) => { p = cl(p); return p * p * (3 - 2 * p); };
/** 0 inside the scope, behind the numeral and behind the text columns; 1 in open space. */
function openSky(x, y) {
  const dx = x - 500, dy = y - 500;
  const ring = smooth((Math.hypot(dx, dy) - 285) / 60);
  if (ring <= 0) return 0;
  const side = smooth((Math.abs(dx) - 270) / 60);
  return ring * Math.max(side, smooth((y - 235) / 30) * smooth((775 - y) / 30));
}
function fieldStar(ctx, U, L, x, y, a) {
  const r = L.r * U;
  ctx.fillStyle = rgba(STAR, a);
  if (L.r > 2) { ctx.beginPath(); ctx.arc(x, y, r / 2 + 0.2 * U, 0, TAU); ctx.fill(); } else ctx.fillRect(x - r / 2, y - r / 2, r, r);
}
/** The run's starfield at field time ms (a pure function, so it can hold still
 *  and seek). `fronts` = [x, y, radius, push] in CSS px: passing shockwaves. */
export function drawField(ctx, W, H, S, ms, fronts = []) {
  const k = S / 1000, U = 1 / k;
  ctx.save();
  ctx.translate((W - S) / 2, (H - S) / 2); ctx.scale(k, k);
  ctx.globalCompositeOperation = 'lighter';
  for (const i of CARRY) {
    const s = STARS[i], L = LAYERS[s.layer], d = (L.v * ms) / 1000;
    let x = ((s.x - d + 40) % BOX + BOX) % BOX - 40, y = ((s.y + DY_END + d * 0.24 + 40) % BOX + BOX) % BOX - 40;
    let a = L.a;
    for (const [fx, fy, fr, amp] of fronts) {
      const vx = x * k + (W - S) / 2 - fx, vy = y * k + (H - S) / 2 - fy, dist = Math.hypot(vx, vy) || 1, q = (dist - fr) / 34;
      if (q > -3 && q < 1.5) { const g = Math.exp(-q * q); x += (vx / dist) * amp * g * U; y += (vy / dist) * amp * g * U; }
    }
    a *= openSky(x, y);
    if (a > 0.01) fieldStar(ctx, U, L, x, y, a);
  }
  ctx.restore();
}
/** The same stars during the intro's last beat, settling into the field look. */
function drawCarry(ctx, t, U, dy) {
  const q = smooth(seg(t, 8300, 9500));
  for (const i of CARRY) {
    const s = STARS[i], y = s.y + dy, L = LAYERS[s.layer];
    if (q < 1) drawStar(ctx, s, y, t, U, 1 - q);
    if (q > 0) fieldStar(ctx, U, L, s.x, y, q * L.a * openSky(s.x, y));
  }
}
function drawStar(ctx, s, y, t, U, alpha) {
  const tw = 0.75 + 0.25 * Math.sin(t / 420 + s.tw);
  const a = alpha * s.b * tw;
  const col = s.tint < 0.15 ? [255, 226, 190] : s.tint < 0.35 ? [190, 220, 255] : [235, 246, 255];
  if (s.b > 0.7) {
    dot(ctx, s.x, y, 1.6 * U, col, a);
    dot(ctx, s.x, y, 4.5 * U, col, a * 0.12);
  } else {
    ctx.fillStyle = rgba(col, a);
    ctx.fillRect(s.x - 0.8 * U, y - 0.8 * U, 1.6 * U, 1.6 * U);
  }
}
function drawStars(ctx, t, U, alpha, dy, maxY) {
  if (alpha <= 0) return;
  for (let i = 0; i < STARS.length; i++) {
    const s = STARS[i];
    const y = s.y + dy;
    if (y < -10 || y > maxY || s.x < -10 || s.x > 1010) continue;
    if (t >= CARRY_AT && CARRY.has(i)) continue;     // drawn by drawCarry from here on
    drawStar(ctx, s, y, t, U, alpha);
  }
}
const CARRY_AT = 8000;

// ============================================================ the baked art
// Shaded metal, the hull, the gantry frames and the Earth are pictures, baked
// once with real lighting (tools/, never deployed) and shipped as WebP. The
// cockpit is split by light source, so the app can mix engine glow, Earthlight
// and sunrise over the same metal live with plain drawImage calls: no WebGL,
// no shaders, nothing to compile on the glasses.
const ART_V = '16';
// In the order the take needs them. A group is asked for when the one before
// has settled (or is slow), so on a weak connection the gantry comes first and
// the Earth is still on its way during the launch.
const GROUPS = [['vapour', 'bay', 'hull', 'hatch'], ['cab-base', 'cab-lit', 'tower', 'cab-fire'], ['earth', 'earth-cloud', 'cab-earthl', 'cab-earthr', 'earth-dawn', 'cab-sun']];
const GROUP_WAIT_MS = 1200;
const NAMES = GROUPS.flat();
let art = {};
let artJob = null, freed = false, live = false;
const born = {};                      // when each picture arrived
/** Any picture may be missing or late. One that arrives during the take fades in. */
function fadeOf(name) {
  if (!art[name]) return 0;
  return live && born[name] > live ? cl((performance.now() - born[name]) / 350) : 1;
}
/** The app calls this as the take starts: from here on, arrivals fade in. */
export function takeStarted() { live = performance.now(); }
async function loadOne(name) {
  const url = new URL(`./art/${name}.webp?v=${ART_V}`, import.meta.url).href;
  try {
    const r = await fetch(url);
    if (!r.ok) throw new Error('http');
    return await createImageBitmap(await r.blob());
  } catch {
    const im = new Image();
    im.src = url;
    await im.decode();
    return im;
  }
}
/** A warm copy of the vapour, for smoke lit by the engines. */
function tinted(src, css) {
  const c = document.createElement('canvas'); c.width = src.width; c.height = src.height;
  const x = c.getContext('2d');
  x.drawImage(src, 0, 0); x.globalCompositeOperation = 'source-in'; x.fillStyle = css; x.fillRect(0, 0, c.width, c.height);
  x.globalCompositeOperation = 'multiply'; x.drawImage(src, 0, 0);
  x.globalCompositeOperation = 'destination-in'; x.drawImage(src, 0, 0);
  return c;
}
/** Resolves when every picture is decoded or has failed (true = all there). */
export function loadArt() {
  if (!artJob) {
    const got = (n) => loadOne(n).then((im) => {
      if (freed) { if (im.close) im.close(); return; }
      if (n === 'vapour') { try { art.smoke = tinted(im, 'rgb(255,150,70)'); born.smoke = performance.now(); } catch { /* plain vapour instead */ } }
      art[n] = im; born[n] = performance.now();
    }).catch(() => {});
    artJob = (async () => {
      const jobs = [];
      for (const g of GROUPS) {
        const job = Promise.all(g.map(got)); jobs.push(job);
        await Promise.race([job, new Promise((ok) => setTimeout(ok, GROUP_WAIT_MS))]);
      }
      await Promise.all(jobs);
      return NAMES.every((n) => art[n]);
    })();
  }
  return artJob;
}
/** The intro plays once per launch: give the memory back (about 45 MB decoded). */
export function freeArt() {
  const old = art; art = {}; freed = true;
  artJob = Promise.resolve(false);
  for (const k in kept) { if (kept[k].c) kept[k].c.width = 0; delete kept[k]; }
  for (const k in old) { try { if (old[k].close) old[k].close(); else { old[k].width = 0; } } catch { /* ignore */ } }
}
function pic(ctx, name, x, y, w, h, a = 1, op = 'source-over') {
  const im = art[name];
  a *= fadeOf(name);
  if (!im || a <= 0.004) return;
  const ga = ctx.globalAlpha, go = ctx.globalCompositeOperation;
  ctx.globalAlpha = ga * (a > 1 ? 1 : a); ctx.globalCompositeOperation = op;
  ctx.drawImage(im, x, y, w, h);
  ctx.globalAlpha = ga; ctx.globalCompositeOperation = go;
}

// ===================================================== the cockpit (B–D)
// Our own ship: a wide, flattened, uneven window; seven struts run to a ring
// that sits exactly where the Holo-Scope will be. The ring's inner radius is
// 106 units; the scope's outer ring is 205.
const IGN = 3100, LIFT = 3500;
const RING = 106;

function shakeAt(t) {
  const env = seg(t, IGN, IGN + 400) * (1 - seg(t, 4500, 5400)) + 1.3 * seg(t, 6300, 6360) * (1 - seg(t, 6360, 6800));
  if (env <= 0) return [0, 0];
  const A = 5.0 * env;
  return [A * 0.5 * (Math.sin(t * 0.061) + Math.sin(t * 0.097 + 1.3)), A * 0.5 * (Math.sin(t * 0.073 + 2.1) + Math.sin(t * 0.113))];
}
/** How big the cockpit is drawn. From 7.45 s he leans in until the ring frames
 *  the scope at power-on; then the whole frame slides out past his eyes. */
function cabScale(t) {
  return Math.exp(0.72 * ease(seg(t, 7450, 8420)) + 0.16 * seg(t, 8300, 8900) + 1.75 * eIn(seg(t, 8500, 9560)));
}
const cabFade = (t) => 1 - seg(t, 9120, 9500);
/** Engine power as the instruments see it: idle, climb at ignition, settle in orbit. */
function power(t) {
  const up = eOut(seg(t, IGN - 60, 4500)), down = ease(seg(t, 5000, 6200));
  return 0.12 + 0.80 * up - 0.50 * down;
}

// Mixing five full-frame layers every frame is the expensive part, so the mix
// is kept: `cab` is the cabin composited at the size it is shown (then blitted
// 1:1, no resampling), `leaned` the same at full art size for the move into the
// ring, `globe` the Earth with its clouds. Each is redrawn only when a light
// has changed by a visible step.
const CAB_K = 1.02;                   // drawn 2% large, so shaking never shows an edge
const kept = {};
function keep(name, w, h, key, paint) {
  let e = kept[name];
  if (!e || e.c.width !== w || e.c.height !== h) {
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    e = kept[name] = { c, x: c.getContext('2d'), key: null };
  }
  if (e.key !== key) {
    e.key = null;                      // stays null if painting throws
    e.x.setTransform(1, 0, 0, 1, 0, 0); e.x.globalAlpha = 1; e.x.globalCompositeOperation = 'source-over'; e.x.clearRect(0, 0, w, h);
    paint(e.x);
    e.key = key;
  }
  return e.c;
}
/** One cabin layer, resampled once to `n` device pixels across. */
function layerAt(name, n) {
  const im = art[name];
  return n === im.width ? im : keep(`at-${name}`, n, n, 1, (x) => { x.imageSmoothingQuality = 'high'; x.drawImage(im, 0, 0, n, n); });
}
const step20 = (v) => Math.round(v * 20) / 20, step = (v) => Math.round(v * 12) / 12;
/** The cabin with the lights in `mix`. A missing light layer is simply dark;
 *  only cab-base (the metal itself) is needed. */
function cabinAt(name, n, mix) {
  const w = mix.map(([layer, v], i) => { const f = i ? fadeOf(layer) : 1; return f === 1 ? v : step(v * f); });
  return keep(name, n, n, w.join(), (x) => {
    mix.forEach(([layer], i) => { if (w[i] > 0) { x.globalAlpha = Math.min(1, w[i]); x.drawImage(layerAt(layer, n), 0, 0); } x.globalCompositeOperation = 'lighter'; });
    // The light layers are opaque pictures: cut the glass out again.
    x.globalAlpha = 1; x.globalCompositeOperation = 'destination-in'; x.drawImage(layerAt('cab-base', n), 0, 0);
  });
}
const BAKED = ['cab-base', 'cab-lit', 'cab-fire', 'cab-earthl', 'cab-earthr', 'cab-sun'];
const LEAN_MIX = [['cab-base', 1], ['cab-lit', 1], ['cab-fire', 0], ['cab-earthl', step(0.2)], ['cab-earthr', step(0.55)], ['cab-sun', 1]];
/** Resample and compose everything the take needs before it starts, not in the
 *  middle of it. `scale` = device pixels per virtual unit. */
export function prepareIntro(scale) {
  const n = Math.round(1040 * CAB_K * scale);
  if (kept.n === n || !BAKED.every((k) => art[k])) return;
  kept.n = n;
  for (const k of BAKED) layerAt(k, n);
  cabinAt('cab', n, BAKED.map((k) => [k, 1]));          // touch every layer once, then leave the idle mix
  cabinAt('cab', n, BAKED.map((k, i) => [k, i < 2 ? 1 : 0]));
  cabinAt('leaned', art['cab-base'].width, LEAN_MIX);
  for (const w of [260, 520, 1040]) cabinAt(`far${w}`, w, walkMix(0.22));
}
const walkMix = (lit) => [['cab-base', 1], ['cab-lit', lit]];

/** Drifting vapour: `n` sprites, each a slow pure function of t. */
function vapour(ctx, name, x, y, w, h, a, flip = false) {
  const im = art[name] || art.vapour;
  a *= fadeOf('vapour');
  if (!im || a <= 0.004) return;
  const ga = ctx.globalAlpha;
  ctx.globalAlpha = ga * a;
  if (flip) { ctx.save(); ctx.translate(x + w / 2, 0); ctx.scale(-1, 1); ctx.drawImage(im, -w / 2, y, w, h); ctx.restore(); } else ctx.drawImage(im, x, y, w, h);
  ctx.globalAlpha = ga;
}

/** Everything outside the canopy. */
function drawOutside(ctx, t, U) {
  const lift = t < LIFT ? 0 : 0.00106 * (t - LIFT) ** 2;
  const limbY = 1180 - 540 * ease(seg(t, 5000, 6600)) - 24 * seg(t, 6600, 9900);
  const pitchDy = (1180 - limbY) * 0.55;
  const roll = -0.085 * Math.sin(Math.PI * seg(t, 4800, 7600));
  const worldA = 1 - seg(t, 8700, 9600);
  if (t >= CARRY_AT) drawCarry(ctx, t, U, -pitchDy);
  if (worldA <= 0) return;

  ctx.save();
  ctx.globalAlpha *= worldA;
  ctx.translate(500, 600); ctx.rotate(roll); ctx.translate(-500, -600);

  // --- pad at night (until it falls away)
  const horizonY = 610 + lift * 0.45;
  const padA = 1 - seg(t, 4400, 5200);
  const skyA = 1 - seg(t, 4500, 5800);
  const starA = 0.42 + 0.58 * seg(t, 4500, 6000);
  if (U <= 7) drawStars(ctx, t, U, starA, -pitchDy, padA > 0 ? horizonY - 8 : 1100);

  // Speed streaks in the sky as the ship accelerates.
  const sp = seg(t, 3800, 4300) * (1 - seg(t, 5000, 5800));
  if (sp > 0) {
    ctx.lineCap = 'round';
    for (let i = 0; i < 34; i++) {
      const x = 60 + 880 * hash(i, 61), ph = ((t / (420 + 260 * hash(i, 64)) + hash(i, 62)) % 1);
      const y = 120 + 760 * ph, L = 50 + 120 * hash(i, 63);
      line(ctx, x, y, x + (x - 500) * 0.03, y - L);
      ctx.lineWidth = (1.5 + hash(i, 65)) * U; ctx.strokeStyle = rgba([200, 215, 255], 0.3 * sp * Math.sin(Math.PI * ph)); ctx.stroke();
    }
  }

  const tiny = U > 7;                            // through the hatch from far away: just the glow and the shapes
  if (padA > 0 && horizonY < 1060) {
    // Haze over the horizon, then the country beyond the pad.
    // From ignition it also settles over the ground, so it never ends in a ruled edge above the smoke.
    const tail = 4 + 86 * seg(t, IGN, IGN + 450), hh = 150 + tail, hg = ctx.createLinearGradient(0, horizonY - 150, 0, horizonY + tail);
    hg.addColorStop(0, 'rgba(120,150,220,0)');
    hg.addColorStop(150 / hh, `rgba(150,165,215,${0.20 * skyA})`);
    hg.addColorStop(1, `rgba(150,165,215,${tail > 5 ? 0 : 0.20 * skyA})`);
    ctx.fillStyle = hg; ctx.fillRect(-60, horizonY - 150, 1120, hh);
    vapour(ctx, 'vapour', -80 + t * 0.006, horizonY - 92, 760, 110, 0.16 * skyA); vapour(ctx, 'vapour', 420 - t * 0.004, horizonY - 74, 700, 92, 0.13 * skyA, true);
    line(ctx, -60, horizonY, 1060, horizonY);
    glow(ctx, U, 1.5, [190, 200, 235], 0.35 * padA * (1 - seg(t, IGN, IGN + 600)), 4);
    if (!tiny) for (const g of GROUND) {
      const y = horizonY + (24 * 600) / g.z + lift * 0.55;
      if (y > 1100) continue;
      const x = 500 + (g.x * 600) / g.z * 0.55;
      dot(ctx, x, y, (g.b > 0.8 ? 1.7 : 1.15) * U, g.warm ? AMBER : WARM, g.b * 0.8 * padA);
    }
    if (!tiny) drawTanks(ctx, U, horizonY, lift, padA);
    // Searchlights up from the pad.
    const sa = tiny ? 0 : 0.09 * padA * (1 - seg(t, LIFT, LIFT + 700));
    if (sa > 0) {
      for (const [x0, ang] of [[170, -1.2 + 0.05 * Math.sin(t / 900)], [900, -1.95 + 0.05 * Math.sin(t / 1100 + 1)]]) {
        const y0 = 900 + lift, co = Math.cos(ang), si = Math.sin(ang);
        const gr = ctx.createLinearGradient(x0, y0, x0 + co * 900, y0 + si * 900);
        gr.addColorStop(0, rgba(WARM, sa)); gr.addColorStop(1, rgba(WARM, 0));
        ctx.fillStyle = gr; ctx.beginPath(); ctx.moveTo(x0 - 4, y0); ctx.lineTo(x0 + 4, y0);
        ctx.lineTo(x0 + co * 900 - si * 60, y0 + si * 900 + co * 60); ctx.lineTo(x0 + co * 900 + si * 60, y0 + si * 900 - co * 60); ctx.closePath(); ctx.fill();
      }
    }
    // The launch tower beside the ship, falling away on liftoff.
    const top = 150 + lift * 1.55;
    if (top < 1000) {
      pic(ctx, 'tower', 700, top, 170, 1150, 0.95 * padA);
      ctx.globalCompositeOperation = 'lighter';
      const bp = 0.5 + 0.5 * Math.sin(t / 380);
      bloom(ctx, 785, top + 14, 34 * U, AMBER, 0.6 * bp * padA);
      if (!tiny) for (let i = 0; i < 8; i++) for (const x of [725, 851]) bloom(ctx, x, top + 38 + i * 148, 15 * U, WARM, 0.4 * padA);
      // The access arm swinging clear.
      const sw = ease(seg(t, 2900, 3700)), ax = 712 - 92 * (1 - sw), ay = top + 330;
      if (ax < 704) { line(ctx, 712, ay, ax, ay + 8); glow(ctx, U, 3, ICE, 0.5 * padA, 4); line(ctx, 712, ay + 22, ax, ay + 24); glow(ctx, U, 2, ICE, 0.35 * padA, 3); }
    }
  }
  ctx.globalCompositeOperation = 'lighter';

  // --- launch: fire below, lit smoke boiling up, sparks past the panes
  const ign = seg(t, IGN, IGN + 350) * (1 - seg(t, 4800, 5700));
  if (ign > 0) {
    const fl = 0.88 + 0.12 * Math.sin(t * 0.031) * Math.sin(t * 0.017 + 1);
    bloom(ctx, 500, 880, 380, FIRE, 0.8 * ign * fl);
    bloom(ctx, 500, 860, 190, [255, 226, 180], 0.75 * ign * fl);
    for (let i = 0; i < 10; i++) {
      const b = IGN - 40 + i * 132, q = seg(t, b, b + 1250);
      if (q <= 0 || q >= 1) continue;
      const side = i % 2 ? 1 : -1, w = 260 + 460 * eOut(q), x = 500 + side * (60 + 330 * eOut(q) * (0.5 + hash(i, 41))), y = 880 - (190 + 150 * hash(i, 43)) * eOut(q) + lift * 0.35;
      vapour(ctx, 'smoke', x - w / 2, y - w * 0.3, w, w * 0.6, 0.95 * Math.sin(Math.PI * Math.min(1, q * 1.15)) * ign, i % 3 === 0);
    }
    ctx.lineCap = 'round';
    for (let i = 0; i < 130; i++) {
      const b = IGN + hash(i, 11) * 1900, life = 500 + 600 * hash(i, 12), dt = t - b;
      if (dt < 0 || dt > life) continue;
      const early = b < LIFT - 50;
      const x = 120 + 760 * hash(i, 13) + (hash(i, 16) - 0.5) * 0.14 * dt;
      const vy0 = -(0.55 + 0.75 * hash(i, 14)) * (early ? 1 : 0.6), gacc = 0.0015;
      const y = 840 + vy0 * dt + 0.5 * gacc * dt * dt;
      const v = vy0 + gacc * dt, q = dt / life;
      const col = q < 0.35 ? [255, 236, 190] : q < 0.7 ? AMBER : FIRE;
      line(ctx, x, y, x, y - v * 24);
      ctx.lineWidth = (1.4 + hash(i, 17)) * U; ctx.strokeStyle = rgba(col, 0.9 * (1 - q)); ctx.stroke();
    }
  }
  // --- through the cloud deck: banks rush down past the glass
  if (t > 3950 && t < 5500) {
    for (let i = 0; i < 8; i++) {
      const b = 3950 + i * 145, q = seg(t, b, b + 620);
      if (q <= 0 || q >= 1) continue;
      const w = 500 + 900 * q, x = 500 + (hash(i, 46) - 0.5) * 900 * (0.6 + q), y = -160 + 1250 * q ** 1.4;
      vapour(ctx, 'vapour', x - w / 2, y - w * 0.22, w, w * 0.44, 0.5 * Math.sin(Math.PI * q), i % 2 === 0);
    }
  }

  // --- the Earth's limb rolling into the window (orbit)
  if (limbY < 1100) {
    const R = 2400, cx = 500, cy = limbY + R, oa = seg(t, 5000, 5600);
    const sr = seg(t, 6700, 7700), turn = (t - 5000) * 5.5e-6;
    if (art.earth) {
      // The globe is kept as one picture; its clouds drift ahead of the ground.
      const g = keep('globe', 1500, 480, `${Math.floor(t / 160)},${step20(sr)},${step(fadeOf('earth-cloud'))},${step(fadeOf('earth-dawn'))}`, (x) => {
        x.drawImage(art.earth, 0, 0);
        x.save(); x.translate(750, 46 + R); x.rotate(-turn * 0.7); x.translate(-750, -46 - R); pic(x, 'earth-cloud', 0, 0, 1500, 480); x.restore();
        if (sr > 0) pic(x, 'earth-dawn', 0, 0, 1500, 480, sr, 'lighter');
      });
      ctx.save(); ctx.translate(cx, cy); ctx.rotate(-turn); ctx.translate(-cx, -cy);
      ctx.globalAlpha *= oa * fadeOf('earth'); ctx.globalCompositeOperation = 'source-over'; ctx.drawImage(g, cx - 750, limbY - 46, 1500, 480); ctx.restore();
    }
    const a0 = -Math.PI / 2 - 0.36, a1 = -Math.PI / 2 + 0.36;
    for (const [dr, w, col, a] of [[17, 2, AIRGLOW, 0.22], [10, 20, LIMB, 0.07], [0, 2, [190, 228, 255], 0.8]]) {
      ctx.beginPath(); ctx.arc(cx, cy, R + dr, a0, a1); ctx.lineWidth = w * U; ctx.strokeStyle = rgba(col, a * oa); ctx.stroke();
    }
    // Orbital sunrise on the right of the limb.
    if (sr > 0) {
      const sa = -Math.PI / 2 + 0.17, sx = cx + R * Math.cos(sa), sy = cy + R * Math.sin(sa);
      ctx.beginPath(); ctx.arc(cx, cy, R + 1, sa - 0.16, sa + 0.1);
      glow(ctx, U, 2.4, [255, 224, 170], 0.7 * sr, 6);
      bloom(ctx, sx, sy - 4, 130 * U, [255, 226, 185], 0.5 * sr);
      bloom(ctx, sx, sy - 4, 36 * U, [255, 255, 245], 0.95 * sr);
      const gr = ctx.createLinearGradient(sx - 260, 0, sx + 260, 0);
      gr.addColorStop(0, rgba([255, 220, 170], 0)); gr.addColorStop(0.5, rgba([255, 240, 215], 0.45 * sr)); gr.addColorStop(1, rgba([255, 220, 170], 0));
      ctx.strokeStyle = gr; ctx.lineWidth = 2 * U; line(ctx, sx - 260, sy - 4, sx + 260, sy - 4); ctx.stroke();
    }
  }

  // --- staging: a soft jolt, a brief warm bloom below, the spent stage tumbling away
  if (t > 6300 && t < 7800) {
    const f = seg(t, 6300, 6350) * (1 - seg(t, 6350, 6700));
    bloom(ctx, 500, 960, 300, AMBER, 0.34 * f);
    ctx.lineCap = 'round';
    for (let i = 0; i < 40; i++) {
      const an = Math.PI * (0.05 + 0.9 * hash(i, 51)) + Math.PI, spd = 0.12 + 0.3 * hash(i, 52), dt = t - 6330, life = 600 + 500 * hash(i, 53);
      if (dt < 0 || dt > life) continue;
      const x = 500 + Math.cos(an) * spd * dt * 1.4, y = 850 + Math.sin(an) * spd * dt * 0.6;
      line(ctx, x, y, x - Math.cos(an) * 9, y - Math.sin(an) * 5);
      ctx.lineWidth = 1.6 * U; ctx.strokeStyle = rgba(ICE, 0.6 * (1 - dt / life)); ctx.stroke();
    }
  }
  ctx.restore();
}
/** Fuel spheres and light masts on the far side of the pad. */
function drawTanks(ctx, U, hy, lift, a) {
  const y0 = hy + 46 + lift * 0.62;
  if (y0 > 1050) return;
  for (const [x, r] of [[232, 34], [306, 25], [364, 19]]) {
    const g = ctx.createRadialGradient(x - r * 0.35, y0 - r * 0.45, 0, x, y0, r);
    g.addColorStop(0, rgba([225, 235, 255], 0.55 * a)); g.addColorStop(0.5, rgba([110, 125, 160], 0.35 * a)); g.addColorStop(1, rgba([30, 40, 60], 0.3 * a));
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = `rgba(0,0,0,${a})`; ctx.beginPath(); ctx.arc(x, y0, r, 0, TAU); ctx.fill();
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y0, r, 0, TAU); ctx.fill();
    ctx.globalCompositeOperation = 'lighter';
    ctx.beginPath(); ctx.ellipse(x, y0, r, r * 0.16, 0, 0, Math.PI); ctx.lineWidth = 1.5 * U; ctx.strokeStyle = rgba(ICE, 0.35 * a); ctx.stroke();
    line(ctx, x - r * 0.6, y0 + r * 0.8, x - r * 0.6, y0 + r * 1.5); ctx.stroke(); line(ctx, x + r * 0.6, y0 + r * 0.8, x + r * 0.6, y0 + r * 1.5); ctx.stroke();
    bloom(ctx, x, y0 - r - 4, 8 * U, AMBER, 0.7 * a);
  }
  for (const x of [148, 430, 575, 905]) {
    line(ctx, x, y0 + 40, x, y0 - 92); ctx.lineWidth = 1.5 * U; ctx.strokeStyle = rgba(ICE, 0.35 * a); ctx.stroke();
    bloom(ctx, x, y0 - 95, 20 * U, WARM, 0.6 * a); dot(ctx, x - 3, y0 - 95, 1.6 * U, WARM, a); dot(ctx, x + 3, y0 - 95, 1.6 * U, WARM, a);
  }
}

// ---- the live instruments, drawn over the baked panels
const G_DIAL = /*DIALS*/[[404, 934, 31, 0], [596, 934, 31, 0], [334, 954, 24, 1], [666, 954, 24, 1], [500, 84, 25, 0], [140, 790, 19, 0], [866, 780, 18, 0], [130, 168, 20, 0], [906, 176, 27, 0]];
const G_BARS = /*BARS*/[[243.0, 903.0, 42, 74, 4, 1, 0], [717.0, 903.0, 42, 74, 4, 1, 1], [-1.0, 333.0, 14, 118, 1, 1, 0], [0.0, 504.0, 16, 84, 1, 1, 1], [989.0, 323.0, 14, 110, 1, 1, 1], [982.0, 494.0, 16, 84, 1, 1, 0], [952.0, 235.0, 48, 22, 2, 0, 0]];
const G_SCREEN = /*SCREENS*/[[0, 500, 946, 50, 0], [3, 7.0, 683.0, 74, 66], [4, 919.0, 678.0, 74, 68], [1, 72, 824, 42, 0], [2, 930, 822, 42, 0], [4, 10.0, 228.0, 56, 40]];
const WAKE_FROM = 2.3;                // the wave starts at the lower left and runs clockwise round the cabin
function wakeOf(x, y) { return ((Math.atan2(y - 500, x - 500) - WAKE_FROM + 2 * TAU) % TAU) / TAU; }
const wakeAt = (t, x, y) => { const q = 1800 + 850 * wakeOf(x, y), k = seg(t, q, q + 120); return k <= 0 || k >= 1 ? k : (Math.floor(t / 35) % 2 ? k : k * 0.4); };

function drawLive(ctx, t, U, a) {
  const pw = power(t), rough = seg(t, IGN, IGN + 300) * (1 - seg(t, 4700, 5500));
  ctx.lineCap = 'round';
  G_DIAL.forEach(([x, y, r, amb], i) => {
    const w = wakeAt(t, x, y) * a;
    if (w <= 0) return;
    // Needles swing full scale as they wake, then follow the engines with their own lag.
    const st = t - (1800 + 850 * wakeOf(x, y)), test = Math.sin(Math.PI * cl(st / 520)) * 0.75;
    const v = cl(power(t - 40 * (i % 5)) * (0.75 + 0.35 * hash(i, 71)) + test + rough * 0.05 * Math.sin(t * (0.05 + 0.013 * i) + i) + 0.012 * Math.sin(t / 300 + i));
    const an = 2.443 + 4.538 * v, co = Math.cos(an), si = Math.sin(an), col = amb ? AMBER : ICE;
    ctx.beginPath(); ctx.arc(x, y, r * 0.58, 2.443, an); ctx.lineWidth = r * 0.10; ctx.strokeStyle = rgba(amb || v > 0.8 ? AMBER : CYAN, 0.55 * w); ctx.stroke();
    line(ctx, x - co * r * 0.16, y - si * r * 0.16, x + co * r * 0.78, y + si * r * 0.78);
    ctx.lineWidth = 3.4 * U; ctx.strokeStyle = rgba(col, 0.2 * w); ctx.stroke();
    ctx.lineWidth = 1.5 * U; ctx.strokeStyle = rgba(col, w); ctx.stroke();
    dot(ctx, x, y, r * 0.1, col, w);
  });
  G_BARS.forEach(([x, y, w0, h, n, vert, amb], i) => {
    const w = wakeAt(t, x + w0 / 2, y + h / 2) * a;
    if (w <= 0) return;
    const len = vert ? h : w0, wide = (vert ? w0 : h) / n, segs = Math.max(8, Math.round(len / 7)), col = amb ? AMBER : CYAN;
    for (let k = 0; k < n; k++) {
      const v = cl(pw * (0.62 + 0.55 * hash(i * 9 + k, 73)) + (0.05 + 0.10 * rough) * Math.sin(t / (90 + 40 * hash(i, k)) + k * 2.1 + i));
      const on = Math.max(1, Math.round(v * segs));
      for (const [lo, hi, c, al] of [[0, Math.min(on, Math.ceil(segs * 0.75)), col, 0.85], [Math.ceil(segs * 0.75), on, AMBER, 1], [on, segs, col, 0.13]]) {
        if (hi <= lo) continue;
        ctx.fillStyle = rgba(c, al * w);
        ctx.beginPath();
        for (let q = lo; q < hi; q++) {
          const s0 = (q * len) / segs, sl = (len / segs) * 0.62;
          if (vert) ctx.rect(x + k * wide + wide * 0.14, y + h - s0 - sl, wide * 0.72, sl); else ctx.rect(x + s0, y + k * wide + wide * 0.14, sl, wide * 0.72);
        }
        ctx.fill();
      }
    }
  });
  G_SCREEN.forEach(([kind, x, y, p, q], i) => {
    const round = kind < 3, w = wakeAt(t, round ? x : x + p / 2, round ? y : y + q / 2) * a;
    if (w <= 0) return;
    if (kind === 0) {                                  // tracking screen: a sweep and its echoes
      const an = t / 520;
      for (let k = 0; k < 9; k++) { ctx.fillStyle = rgba(CYAN, 0.055 * w); ctx.beginPath(); ctx.moveTo(x, y); ctx.arc(x, y, p * 0.92, an - 0.12 * (k + 1), an); ctx.closePath(); ctx.fill(); }
      line(ctx, x, y, x + Math.cos(an) * p * 0.92, y + Math.sin(an) * p * 0.92); ctx.lineWidth = 1.8 * U; ctx.strokeStyle = rgba(ICE, 0.9 * w); ctx.stroke();
      for (let k = 0; k < 6; k++) {
        const ea = hash(k, 81) * TAU, er = p * (0.25 + 0.6 * hash(k, 82)), age = (((an - ea) % TAU) + TAU) % TAU;
        dot(ctx, x + Math.cos(ea) * er, y + Math.sin(ea) * er, 1.7 * U, k === 2 ? AMBER : ICE, w * Math.exp(-age * 0.7));
      }
    } else if (kind === 1) {                           // attitude: the horizon tips with the ship
      const tilt = 0.6 * Math.sin(Math.PI * seg(t, 4800, 7600)) + 0.03 * Math.sin(t / 400), off = p * (0.35 - 0.7 * seg(t, LIFT, 5200) + 0.45 * ease(seg(t, 5200, 6800)));
      ctx.save(); ctx.beginPath(); ctx.arc(x, y, p * 0.9, 0, TAU); ctx.clip();
      ctx.translate(x, y); ctx.rotate(-tilt);
      const g = ctx.createLinearGradient(0, off, 0, off + p); g.addColorStop(0, rgba(AMBER, 0.42 * w)); g.addColorStop(1, rgba(AMBER, 0.05 * w));
      ctx.fillStyle = g; ctx.fillRect(-p * 1.2, off, p * 2.4, p * 2);
      line(ctx, -p, off, p, off); ctx.lineWidth = 1.8 * U; ctx.strokeStyle = rgba(ICE, 0.95 * w); ctx.stroke();
      ctx.beginPath(); for (let k = 1; k < 4; k++) for (const s of [-1, 1]) { const l = p * (k % 2 ? 0.18 : 0.32); ctx.moveTo(-l, off + s * k * p * 0.22); ctx.lineTo(l, off + s * k * p * 0.22); }
      ctx.lineWidth = 1.2 * U; ctx.strokeStyle = rgba(CYAN, 0.7 * w); ctx.stroke();
      ctx.restore();
      ctx.beginPath(); ctx.moveTo(x - p * 0.5, y); ctx.lineTo(x - p * 0.18, y); ctx.lineTo(x, y + p * 0.12); ctx.lineTo(x + p * 0.18, y); ctx.lineTo(x + p * 0.5, y);
      ctx.lineWidth = 2 * U; ctx.strokeStyle = rgba(AMBER, w); ctx.stroke();
    } else if (kind === 2) {                           // orbit plot: the climb draws itself
      const q2 = seg(t, LIFT, 7200);
      ctx.beginPath(); ctx.arc(x, y + p * 0.55, p * 0.5, Math.PI * 1.08, Math.PI * 1.92); ctx.lineWidth = 2 * U; ctx.strokeStyle = rgba(LIMB, 0.9 * w); ctx.stroke();
      ctx.beginPath(); for (let k = 0; k <= 24 * q2; k++) { const f = k / 24, X = x - p * 0.38 + p * 1.0 * f, Y = y + p * 0.18 - p * 0.75 * Math.sin(f * 1.75); k ? ctx.lineTo(X, Y) : ctx.moveTo(X, Y); }
      ctx.lineWidth = 1.7 * U; ctx.strokeStyle = rgba(AMBER, 0.95 * w); ctx.stroke();
      const X = x - p * 0.38 + p * q2, Y = y + p * 0.18 - p * 0.75 * Math.sin(q2 * 1.75);
      dot(ctx, X, Y, 2 * U, ICE, w); dot(ctx, X, Y, 5 * U, ICE, 0.25 * w * (0.5 + 0.5 * Math.sin(t / 160)));
    } else if (kind === 3) {                           // vibration trace
      ctx.beginPath();
      for (let k = 0; k <= 30; k++) {
        const f = k / 30, amp = q * (0.05 + 0.32 * rough + 0.04 * hash(k, 3)), X = x + 4 + (p - 8) * f, Y = y + q / 2 + amp * Math.sin(f * 21 + t / 60) * Math.sin(f * 7 - t / 210 + 1);
        k ? ctx.lineTo(X, Y) : ctx.moveTo(X, Y);
      }
      ctx.lineWidth = 1.6 * U; ctx.strokeStyle = rgba(CYAN, 0.95 * w); ctx.stroke();
      ctx.beginPath(); for (let k = 1; k < 4; k++) { ctx.moveTo(x + 3, y + (q * k) / 4); ctx.lineTo(x + p - 3, y + (q * k) / 4); } ctx.lineWidth = 1 * U; ctx.strokeStyle = rgba(CYAN, 0.2 * w); ctx.stroke();
    } else {                                           // a checklist scrolling by (marks, not words)
      const rowH = 8.5, sc = t / (rough > 0.2 ? 60 : 130), first = Math.floor(sc);
      ctx.save(); ctx.beginPath(); ctx.rect(x, y, p, q); ctx.clip();
      for (let k = 0; k <= q / rowH + 1; k++) {
        const id = first + k, Y = y + (k - (sc - first)) * rowH + 4;
        let X = x + 5;
        for (let c = 0; c < 4 && X < x + p - 8; c++) { const L = 5 + 13 * hash(id, c + 90); ctx.fillStyle = rgba(hash(id, 97) < 0.18 ? AMBER : CYAN, (c === 0 ? 0.95 : 0.55) * w); ctx.fillRect(X, Y, Math.min(L, x + p - 5 - X), 2.6); X += L + 4; }
      }
      ctx.restore();
    }
  });
}

/** The cabin: baked metal, each light source as its own layer, then the live instruments. */
function drawCabin(ctx, t, U, fs, a) {
  if (a <= 0) return;
  const shown = fadeOf('cab-base');
  if (shown < 1) drawPlainFrame(ctx, t, U, fs, a * (1 - shown));
  a *= shown;
  if (a <= 0) return;
  ctx.save();
  ctx.translate(500, 500); ctx.scale(fs, fs); ctx.translate(-500, -500);
  if (t < WALK_MS) {                            // from the gantry he sees past the panels: floor and roof
    ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha *= a;
    for (const [y0, y1] of [[1014, 1700], [-14, -700]]) {
      const g = ctx.createLinearGradient(0, y0, 0, y1); g.addColorStop(0, 'rgb(22,28,36)'); g.addColorStop(0.35, 'rgb(9,11,15)'); g.addColorStop(1, 'rgb(3,4,6)');
      ctx.fillStyle = g; ctx.fillRect(-300, Math.min(y0, y1), 1600, Math.abs(y1 - y0));
    }
    ctx.globalAlpha /= a;
  }
  const wave = seg(t, 1800, 2650);
  const ign = seg(t, IGN, IGN + 350) * (1 - seg(t, 4800, 5700));
  const fire = Math.min(1, ign * (0.86 + 0.14 * Math.sin(t * 0.029) * Math.sin(t * 0.0137 + 1)));
  // Earthlight crosses the metal from left to right, then the sun takes over.
  const oa = seg(t, 5100, 6100), mv = ease(seg(t, 5700, 7300)), sr = seg(t, 6700, 7440);
  const mix = [['cab-base', 1], ['cab-lit', wave >= 1 ? 1 : 0.22], ['cab-fire', step20(fire)], ['cab-earthl', step(oa * (1 - 0.8 * mv))], ['cab-earthr', step(oa * mv * (1 - 0.45 * sr))], ['cab-sun', step(sr)]];
  const m = ctx.getTransform(), native = art['cab-base'].width, n = Math.round(native * m.a), seated = t >= WALK_MS && Math.abs(fs - CAB_K) < 1e-6;
  ctx.globalAlpha *= a;
  if (seated) {
    // Same size every frame: a straight copy on whole pixels.
    const c = cabinAt('cab', n, mix);
    ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalCompositeOperation = 'source-over';
    ctx.drawImage(c, Math.round(m.e - 20 * m.a), Math.round(m.f - 20 * m.d)); ctx.restore();
  } else {
    // Seen through the hatch it is small: compose it small too.
    const w = n < 200 ? 260 : n < 400 ? 520 : native;
    const c = t < WALK_MS ? cabinAt(`far${w}`, w, walkMix(wave >= 1 ? 1 : 0.22)) : cabinAt('leaned', native, mix);
    ctx.globalCompositeOperation = 'source-over'; ctx.drawImage(c, -20, -20, 1040, 1040);
  }
  // Instruments wake in a wave: the lit layer is uncovered round the cabin.
  ctx.globalCompositeOperation = 'lighter';
  if (wave > 0 && wave < 1) {
    ctx.save(); ctx.beginPath(); ctx.moveTo(500, 500); ctx.arc(500, 500, 1100, WAKE_FROM, WAKE_FROM + TAU * wave); ctx.closePath(); ctx.clip();
    pic(ctx, 'cab-lit', -20, -20, 1040, 1040, 0.78, 'lighter');
    ctx.restore();
  }
  ctx.globalAlpha /= a;
  if (fs < 1.9 && m.a > 0.12) drawLive(ctx, t, U / fs, a);
  ctx.restore();
}
/** If the pictures can't load: the same window, struts and ring as plain lines. */
function drawPlainFrame(ctx, t, U, fs, a) {
  const Q = ([x, y]) => [500 + (x - 500) * fs, 500 + (y - 500) * fs];
  ctx.lineJoin = 'round';
  ctx.beginPath(); WINDOW.forEach((p, i) => { const [x, y] = Q(p); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }); ctx.closePath(); glow(ctx, U, 4, ICE, 0.6 * a, 8);
  ctx.beginPath(); ctx.arc(500, 500, 122 * fs, 0, TAU); glow(ctx, U, 4, ICE, 0.6 * a, 8);
  for (const [d, r] of STRUTS) { const c = Math.cos(d), s = Math.sin(d); line(ctx, 500 + c * 138 * fs, 500 + s * 138 * fs, 500 + c * r * fs, 500 + s * r * fs); glow(ctx, U, 4, ICE, 0.45 * a, 6); }
}
const WINDOW = /*WINDOW*/[[192, 214], [430, 190], [812, 200], [936, 312], [950, 472], [888, 654], [672, 802], [326, 812], [130, 694], [50, 520], [68, 332]];
const STRUTS = /*STRUTS*/[[-2.531, 400], [-1.71, 400], [-0.716, 400], [-0.122, 400], [0.646, 400], [2.042, 400], [2.688, 400]];

for (const st of STRUTS) {              // plain version: each strut stops at the window's edge
  const c = Math.cos(st[0]), q = Math.sin(st[0]);
  WINDOW.forEach(([ax, ay], i) => {
    const [bx, by] = WINDOW[(i + 1) % WINDOW.length], ex = bx - ax, ey = by - ay, det = ex * q - ey * c;
    const r = (ex * (ay - 500) - ey * (ax - 500)) / det, u = (c * (ay - 500) - q * (ax - 500)) / det;
    if (r > 0 && u >= 0 && u <= 1) st[1] = r;
  });
}

function drawCockpit(ctx, t, U) {
  const [sx, sy] = shakeAt(t);
  // A slow float of the head, gone before the ring has to meet the scope.
  const fl = seg(t, 2800, 3300) * (1 - seg(t, 7300, 8200)), fx = 5 * fl * Math.sin(t / 900), fy = 4 * fl * Math.sin(t / 1250 + 1);
  const press = 7 * seg(t, LIFT, LIFT + 500) * (1 - ease(seg(t, 4700, 5600)));     // pushed down into the seat
  ctx.save();
  ctx.translate(sx * 0.35 - fx * 1.6, sy * 0.35 - fy * 1.6);
  if (t >= WALK_MS && t < 7450 && fadeOf('cab-base') === 1) { ctx.beginPath(); ctx.rect(20, 165, 960, 675); ctx.clip(); }
  drawOutside(ctx, t, U);
  ctx.restore();
  ctx.save();
  ctx.translate(sx + fx, sy + fy - press);
  // The canvas edge must never show past the cabin while it shakes.
  drawCabin(ctx, t, U, cabScale(t) * CAB_K, cabFade(t));
  ctx.restore();
}

// ===================================================== boarding walk (A)
const WALK_MS = 2800;
// The gantry is the heaviest beat. If frames come slowly while it fades in,
// the rest of the walk drops its finest details (thin pipes, far cable curves,
// ground mist) and keeps the movement smooth.
let lite = false, paceT = -1, paceAt = 0, paceSum = 0, paceN = 0;
function pace(t) {
  if (t < 60) { lite = false; paceSum = paceN = 0; }
  const now = performance.now(), dt = t - paceT;
  if (t < 420 && dt > 0 && dt < 250 && paceT >= 0) { paceSum += now - paceAt; if (++paceN >= 4) lite = paceSum / paceN > 24; }
  paceT = t; paceAt = now;
}
const BAY = 1.2;                      // gantry frames, metres apart
/** A square-section beam or pipe along the arm, lit in pools by the frame lamps. */
function runAlong(ctx, P, x, y, r, z0, z1, cam, tone, warm) {
  const slim = r < 0.08 && !(r === 0.045);      // thin members: a body and one highlight
  const far = z0 - cam > (lite ? 1.6 : 2.8), dz = far ? BAY : 0.4;
  for (let z = far ? z0 : Math.floor(z0 / 0.4) * 0.4; z < z1; z += dz) {
    const a = Math.max(z, z0), b = Math.min(z + dz, z1);
    if (b <= a) continue;
    const lit = (z) => 0.30 + 0.70 * Math.max(0, Math.cos(((z - 0.6) / BAY) * TAU)) ** 1.5;
    const close = a - cam < 2.2, pa = lit(a), pb = lit(b), pool = (pa + pb) / 2;
    const [ax, ay] = P(x, y, a), [bx, by] = P(x, y, b), ra = (600 * r) / (a - cam), rb = (600 * r) / (b - cam);
    const quad = (o, w, col, al, col2) => {                  // a strip across the member: o = offset, w = half width (of r)
      ctx.beginPath(); ctx.moveTo(ax, ay + ra * (o - w)); ctx.lineTo(bx, by + rb * (o - w)); ctx.lineTo(bx, by + rb * (o + w)); ctx.lineTo(ax, ay + ra * (o + w)); ctx.closePath();
      if (close) { const g = ctx.createLinearGradient(ax, ay, bx, by); g.addColorStop(0, col2 ? rgba(col(pa), 1) : rgba(col, al * pa)); g.addColorStop(1, col2 ? rgba(col(pb), 1) : rgba(col, al * pb)); ctx.fillStyle = g; } else ctx.fillStyle = col2 ? rgba(col(pool), 1) : rgba(col, al * pool);
      ctx.fill();
    };
    if (far) { ctx.globalCompositeOperation = 'source-over'; quad(0, 0.9, [92, 88, 84], tone); continue; }
    ctx.globalCompositeOperation = 'source-over';
    quad(0, 1, (q) => [Math.round(20 + 24 * q * tone), Math.round(22 + 22 * q * tone), Math.round(28 + 18 * q * tone)], 1, true);
    ctx.globalCompositeOperation = 'lighter';
    if (slim) { quad(-0.35, 0.3, WARM, 0.5 * tone); continue; }
    quad(-0.22, 0.55, warm ? [255, 190, 110] : [215, 215, 225], 0.26 * tone); quad(-0.42, 0.16, WARM, 0.62 * tone);
    quad(0.8, 0.14, [90, 130, 200], 0.30 * tone);
  }
}
/** A gantry frame is mostly a hole: draw only its four sides (they overlap a little, so no seam shows). */
function drawBay(ctx, x, y, m, a, lap) {
  const im = art.bay;
  a *= fadeOf('bay');
  if (!im || a <= 0.004) return;
  const q = im.width / 300, o = lap / m, ga = ctx.globalAlpha;
  ctx.globalAlpha = ga * a; ctx.globalCompositeOperation = 'source-over';
  for (const [x0, y0, x1, y1] of [[-120, -135, 120, -66], [-150, -66 - o, -78, 56 + o], [78, -66 - o, 150, 56 + o], [-120, 56, 120, 115]]) {
    if (x + x1 * m < 0 || x + x0 * m > 1000 || y + y1 * m < 0 || y + y0 * m > 1000) continue;
    ctx.drawImage(im, (x0 + 150) * q, (y0 + 150) * q, (x1 - x0) * q, (y1 - y0) * q, x + x0 * m, y + y0 * m, (x1 - x0) * m, (y1 - y0) * m);
  }
  ctx.globalAlpha = ga;
}
function drawWalk(ctx, t, U, drawInside) {
  const p = seg(t, 0, WALK_MS);
  const d = 10 - 9.88 * p ** 1.55;              // distance to the hatch plane
  const camZ = 10 - d;
  const step = (t / 1000) * TAU * 1.85;
  const bob = 0.03 * Math.sin(step * 2) * (1 - p), sway = 0.025 * Math.sin(step) * (1 - p);
  const F = 600;
  const P = (x, y, z) => { const zz = z - camZ; return [500 + (F * (x - sway)) / zz, 500 + (F * (y - bob)) / zz]; };
  const near = camZ + 0.24;

  drawStars(ctx, t, U, 0.5, 0, 492);
  const hg = ctx.createLinearGradient(0, 390, 0, 502);
  hg.addColorStop(0, 'rgba(120,150,220,0)'); hg.addColorStop(1, 'rgba(150,165,215,0.2)');
  ctx.fillStyle = hg; ctx.fillRect(0, 390, 1000, 112);
  vapour(ctx, 'vapour', -160 + t * 0.012, 420, 620, 100, 0.16); vapour(ctx, 'vapour', 620 - t * 0.01, 408, 620, 110, 0.16, true);
  line(ctx, 0, 500, 1000, 500);
  glow(ctx, U, 1.5, [190, 200, 235], 0.32, 4);
  for (const g of GROUND) {
    const zz = g.z - camZ * 0.3;
    const x = 500 + (F * (g.x - sway)) / zz, y = 500 + (F * 24) / zz;
    if (y > 1010 || x < -5 || x > 1005) continue;
    dot(ctx, x, y, (g.b > 0.8 ? 1.7 : 1.15) * U, g.warm ? AMBER : WARM, g.b * 0.8);
  }

  // The cockpit, seen through the open hatch.
  const o = P(0, 0, 10), s = F / d / 100;       // hatch plane: virtual units per centimetre
  const h0 = P(-0.55, -0.75, 10), h1 = P(0.55, 0.75, 10), dw = h1[0] - h0[0], dh = h1[1] - h0[1];
  const i0 = P(-0.53, -0.73, 10.4), i1 = P(0.53, 0.73, 10.4);
  ctx.globalCompositeOperation = 'source-over';
  ctx.fillStyle = `rgba(0,0,0,${seg(t, 0, 300)})`; ctx.fillRect(h0[0], h0[1], dw, dh);
  ctx.globalCompositeOperation = 'lighter';
  const gsc = Math.min(1, dw / 1137);
  ctx.save();
  ctx.beginPath(); ctx.roundRect(i0[0], i0[1], i1[0] - i0[0], i1[1] - i0[1], (i1[0] - i0[0]) * 0.16); ctx.clip();
  ctx.save();
  ctx.globalAlpha *= seg(t, 100, 700);
  ctx.translate(o[0], o[1]); ctx.scale(gsc, gsc); ctx.translate(-500, -500);
  drawInside(U / gsc);
  ctx.restore();
  bloom(ctx, o[0], o[1] + dh * 0.1, Math.max(dw, dh) * 0.7, WARM, 0.75 * (1 - gsc) ** 4);
  ctx.restore();
  ctx.globalCompositeOperation = 'lighter';

  // The hatch is thick: its lit tunnel slides past as he ducks through.
  const ring = (q0, q1) => {
    const w = q1[0] - q0[0], h = q1[1] - q0[1], r = Math.min(w, h) * 0.16, out = [];
    for (const [cx, cy, a] of [[q1[0] - r, q0[1] + r, -Math.PI / 2], [q1[0] - r, q1[1] - r, 0], [q0[0] + r, q1[1] - r, Math.PI / 2], [q0[0] + r, q0[1] + r, Math.PI]]) for (let k = 0; k <= 4; k++) out.push([cx + Math.cos(a + (k * Math.PI) / 8) * r, cy + Math.sin(a + (k * Math.PI) / 8) * r]);
    return out;
  };
  const near0 = [Math.max(-900, h0[0]), Math.max(-1200, h0[1])], near1 = [Math.min(1900, h1[0]), Math.min(2200, h1[1])];
  // Ribbed like the inside of an airlock: raised frames, recessed liners, bolts, one lit seal.
  const DEPTH = d < 4.5 ? [0, 0.05, 0.065, 0.13, 0.145, 0.19, 0.205, 0.27, 0.285, 0.34, 0.4] : [0, 0.19, 0.4];
  const rings = DEPTH.map((dz, i) => {
    if (i === 0) return ring(near0, near1);
    const g = (i % 4 === 2 || i % 4 === 3 ? 0.012 : 0) + 0.02 * (dz / 0.4);
    return ring(P(-0.55 + g, -0.75 + g, 10 + dz), P(0.55 - g, 0.75 - g, 10 + dz));
  });
  const mx = (near0[0] + near1[0]) / 2, my = (near0[1] + near1[1]) / 2;
  for (let r = rings.length - 2; r >= 0; r--) {
    const q = rings[r], w = rings[r + 1], face = r % 2 === 1, deep = 1 - 0.55 * (r / (rings.length - 1));
    // Lamplight from the gantry falls on the sill and the lower sides; the head
    // stays dark. Facets with the same light share one path.
    const tones = new Map(), tone = (v) => `rgb(${Math.round(168 * v)},${Math.round(156 * v)},${Math.round(140 * v)})`, base = deep * (face ? 0.72 : 0.44);
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = tone(base * 0.6); ctx.beginPath();
    for (const g of [q, w]) { g.forEach((v, i) => (i ? ctx.lineTo(...v) : ctx.moveTo(...v))); ctx.closePath(); }
    ctx.fill('evenodd');
    for (let i = 0; i < q.length; i++) {
      const j = (i + 1) % q.length, nx = (q[i][0] + q[j][0]) / 2 - mx, ny = (q[i][1] + q[j][1]) / 2 - my, l = Math.hypot(nx / 0.73, ny) || 1;
      const lit = Math.round(12 * (0.42 + 0.62 * Math.max(0, ny / l) + 0.20 * Math.abs(nx / l))) / 12;
      if (!tones.has(lit)) tones.set(lit, []);
      tones.get(lit).push([q[i], q[j], w[j], w[i]]);
    }
    for (const [lit, quads] of tones) {
      ctx.fillStyle = tone(base * lit); ctx.beginPath();
      for (const [a, b, c, e] of quads) { ctx.moveTo(...a); ctx.lineTo(...b); ctx.lineTo(...c); ctx.lineTo(...e); ctx.closePath(); }
      ctx.fill();
    }
  }
  if (d < 4) {                                  // bolts down each liner, close up only
    for (const zz of [0.095, 0.235]) {
      const m = (F / (d + zz)) / 100;
      for (const sx of [-1, 1]) for (let k = -5; k <= 5; k++) for (const [X, Y] of [[sx * 0.535, k * 0.115], [k * 0.078, sx * 0.735]]) {
        const [x, y] = P(X, Y, 10 + zz);
        if (x < -20 || x > 1020 || y < -20 || y > 1020) continue;
        ctx.globalCompositeOperation = 'source-over';
        ctx.fillStyle = 'rgb(16,15,16)'; ctx.beginPath(); ctx.arc(x, y, 1.5 * m, 0, TAU); ctx.fill();
        ctx.fillStyle = 'rgb(112,102,88)'; ctx.beginPath(); ctx.arc(x, y - 0.2 * m, 1.05 * m, 0, TAU); ctx.fill();
      }
    }
  }
  ctx.globalCompositeOperation = 'lighter';
  const M = rings[rings.length >> 1], B = rings[rings.length - 1];
  ctx.beginPath(); M.forEach((q, i) => (i ? ctx.lineTo(...q) : ctx.moveTo(...q))); ctx.closePath(); glow(ctx, U, 2, CYAN, 0.75, 7);
  ctx.beginPath(); B.forEach((q, i) => (i ? ctx.lineTo(...q) : ctx.moveTo(...q))); ctx.closePath(); glow(ctx, U, 1.5, WARM, 0.4, 5);

  // The ship's side: plating, rivets, work lights. Near the end only the collar is close enough to see.
  const hullIn = fadeOf('hull');
  if (d >= 0.5 && hullIn > 0) {
    if (s < 3.7) pic(ctx, 'hull', o[0] - 245 * s, o[1] - 430 * s, 490 * s, 860 * s);
    if (s > 0.9) pic(ctx, 'hatch', o[0] - 140 * s, o[1] - 140 * s, 280 * s, 280 * s, seg(s, 0.9, 1.3));
    ctx.globalCompositeOperation = 'lighter';
    for (const sx of [-1, 1]) bloom(ctx, o[0] + sx * 128 * s, o[1] - 126 * s, 46 * s, WARM, 0.5);
  }
  if (d >= 0.5 && hullIn < 1) { ctx.globalCompositeOperation = 'lighter'; ctx.beginPath(); ctx.roundRect(h0[0], h0[1], dw, dh, dw * 0.16); glow(ctx, U, 2.6, WARM, 0.95 * (1 - hullIn), 8); }
  // Vapour venting off the hull.
  for (let i = lite ? 3 : 0; i < 5; i++) {
    const q = (t / 1500 + i / 5) % 1, sd = i % 2 ? 1 : -1, w = (70 + 170 * q) * s;
    vapour(ctx, 'vapour', o[0] + sd * (95 + 90 * q) * s - w / 2, o[1] + (120 - 210 * q) * s - w * 0.25, w, w * 0.5, 0.38 * Math.sin(Math.PI * q), i > 2);
  }

  // The gantry arm, far to near: deck grating, kick plates, rails, pipes, cables, frames.
  const zEnd = 9.94;
  for (let k = 8; k >= -1; k--) {
    const z0 = Math.max(near, 0.6 + k * BAY), z1 = Math.min(zEnd, 0.6 + (k + 1) * BAY);
    if (z1 > z0) {
      for (const sx of [-1, 1]) {
        if (!lite) { runAlong(ctx, P, sx * 1.36, 0.13, 0.05, z0, z1, camZ, 0.8); runAlong(ctx, P, sx * 1.23, 0.11, 0.07, z0, z1, camZ, 0.8, sx > 0); }
        runAlong(ctx, P, sx * 1.10, 0.09, 0.09, z0, z1, camZ, 0.85);
      }
      // deck: bearing bars first, then the cross bars, brighter under each lamp
      const col = [205, 205, 215];
      ctx.beginPath();
      for (let x = -0.78; x <= 0.79; x += 0.13) { const a = P(x - 0.006, 0.75, z0), b = P(x + 0.006, 0.75, z0), c = P(x + 0.006, 0.75, z1), e = P(x - 0.006, 0.75, z1); ctx.moveTo(...a); ctx.lineTo(...b); ctx.lineTo(...c); ctx.lineTo(...e); }
      ctx.fillStyle = rgba(col, 0.30); ctx.fill();
      const dz = z0 - camZ > (lite ? 2 : 4) ? 0.3 : z0 - camZ > (lite ? 0.5 : 2) ? 0.2 : 0.1;       // finer than a pixel further out
      for (let z = Math.ceil(z0 / dz - 1e-6) * dz; z < z1; z += dz) {
        const ph = ((z - 0.6) / BAY) % 1, pool = 0.22 + 0.78 * Math.max(0, Math.cos(ph * TAU)) ** 1.4, a = P(-0.78, 0.75, z), b = P(0.78, 0.75, z + 0.016), far = 1 - 0.45 * cl((z - camZ) / 9);
        ctx.fillStyle = rgba(WARM, 0.42 * pool * far); ctx.fillRect(a[0], b[1], b[0] - a[0], Math.max(0.7 * U, a[1] - b[1]));
      }
      for (const sx of [-1, 1]) {
        runAlong(ctx, P, sx * 0.80, 0.705, 0.045, z0, z1, camZ, 0.8, true);
        runAlong(ctx, P, sx * 0.82, 0.36, 0.018, z0, z1, camZ, 0.9); runAlong(ctx, P, sx * 0.82, 0.02, 0.026, z0, z1, camZ, 1.1);
        // cables sagging from frame to frame
        ctx.lineCap = 'round'; ctx.globalCompositeOperation = 'source-over';
        for (let c = 0; c < (z0 - camZ > 4 ? 0 : 3); c++) {
          const N = z0 - camZ > (lite ? 1 : 3) ? 3 : 10;
          for (let q = 0; q < N; q++) {
            const za = 0.6 + k * BAY + (q * BAY) / N, zb = za + BAY / N; if (za < near) continue; if (zb > zEnd) break;
            const sg = (f) => -0.92 + c * 0.05 + (0.10 + 0.05 * c) * Math.sin(Math.PI * f), a = P(sx * (0.98 + c * 0.05), sg(q / N), za), b = P(sx * (0.98 + c * 0.05), sg((q + 1) / N), zb);
            line(ctx, a[0], a[1], b[0], b[1]); ctx.lineWidth = Math.min(16, 11 / (za - camZ)); ctx.strokeStyle = rgba(c === 1 ? [96, 68, 36] : [54, 60, 74], 1); ctx.stroke();
          }
        }
        ctx.globalCompositeOperation = 'lighter';
      }
    }
    const zf = 0.6 + k * BAY, dz = zf - camZ;
    if (k >= 0 && dz > 0.3 && zf < zEnd) {
      const m = (F / dz) / 100, c = P(0, 0, zf);
      drawBay(ctx, c[0], c[1], m, seg(dz, 0.3, 0.55), 2 * U);
      ctx.globalCompositeOperation = 'lighter';
      for (const sx of [-1, 1]) bloom(ctx, c[0] + sx * 74 * m, c[1] - 81 * m, 34 * m, WARM, 0.5 * seg(dz, 0.3, 0.7));
    }
    // mist crossing the walkway
    if (!lite && k >= 0 && k % 2 === 0 && dz > 0.5) {
      const m = (F / dz) / 100, c = P(0, 0.62, zf), w = 260 * m;
      vapour(ctx, 'vapour', c[0] - w / 2 + Math.sin(t / 900 + k * 2) * 60 * m, c[1] - w * 0.16, w, w * 0.34, 0.30 * seg(dz, 0.5, 1.2), k % 4 === 0);
    }
  }
  for (let z = 0.4; z < 9.9; z += 0.4) {         // guide lights chase toward the door
    if (z < near + 0.05) continue;
    const chase = 0.5 + 0.5 * Math.cos(z * 1.6 - t / 160);
    for (const sxn of [-1, 1]) {
      const [x, y] = P(sxn * 0.72, 0.735, z);
      const r = Math.min(6, 14 / (z - camZ)) * U;
      dot(ctx, x, y, r * 0.5, AMBER, 0.35 + 0.65 * chase ** 3);
      if (chase > 0.6) bloom(ctx, x, y, r * 3, AMBER, 0.4 * chase);
    }
  }
}

/** The glasses' HUD coming alive in the last beat: a rim glow and a scan line. */
function drawVisor(ctx, t, U) {
  const live = seg(t, 7700, 8300) * (1 - seg(t, 8800, 9600));
  if (live > 0) {
    ctx.beginPath(); ctx.ellipse(500, 505, 655, 610, 0, 0, TAU);
    glow(ctx, U, 2.2, CYAN, 0.6 * live, 8);
  }
  const sq = seg(t, 7850, 8400);
  if (sq > 0 && sq < 1) {
    const y = 60 + 880 * eOut(sq);
    const gr = ctx.createLinearGradient(80, 0, 920, 0);
    gr.addColorStop(0, rgba(CYAN, 0)); gr.addColorStop(0.5, rgba(CYAN, 0.6 * (1 - sq))); gr.addColorStop(1, rgba(CYAN, 0));
    ctx.strokeStyle = gr; ctx.lineWidth = 2 * U; line(ctx, 80, y, 920, y); ctx.stroke();
  }
}

/** Draw the intro at time t (ms). ctx is in CSS px (DPR already applied);
 *  the view is W×H with short side S. `alpha` dims the whole frame (used
 *  for the skip dissolve). */
export function drawIntro(ctx, t, W, H, S, alpha = 1) {
  const k = S / 1000, U = 1 / k;
  ctx.save();
  ctx.translate((W - S) / 2, (H - S) / 2);
  ctx.scale(k, k);
  ctx.globalCompositeOperation = 'lighter';
  if (t < 60) prepareIntro(ctx.getTransform().a);
  ctx.globalAlpha = seg(t, 0, 450) * alpha;
  if (t < WALK_MS + 100) pace(t);
  if (t < WALK_MS) drawWalk(ctx, t, U, (u) => drawCockpit(ctx, t, u));
  else drawCockpit(ctx, t, U);
  drawVisor(ctx, t, U);
  ctx.restore();
}

/** The object (the run's first drone) during the intro: rises from the
 *  horizon on the left and settles at the held point. Offsets are in units
 *  of the short side S, relative to the display centre. */
export const HELD = { x: -0.31, y: -0.115 };
export function objectPose(t) {
  if (t < OBJECT_AT) return null;
  const q = ease(seg(t, OBJECT_AT, OBJECT_SETTLE));
  return {
    x: -0.4 + (HELD.x + 0.4) * q,
    y: 0.12 + (HELD.y - 0.12) * q,
    scale: 0.35 + 0.65 * q,
    alpha: seg(t, OBJECT_AT, OBJECT_AT + 300),
    settled: t >= OBJECT_SETTLE,
  };
}
