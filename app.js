// Laser Shooter for Meta Ray-Ban Display (brief r3: blaster bolts).
//
// - One screen: an 8-bit sniper sight fixed at the display center (the display
//   moves with the head, so looking is aiming) and the lifetime score on top.
// - Select (pinch) on the sight fires one shot: a short red 8-bit bolt flies
//   from a lower corner (alternating R, L, R...) to the crosshair in BOLT_MS;
//   points, the combo step and the impact burst land when it arrives. Any
//   number of bolts can be in flight, one following the other. The sight is a native
//   <button>, so each select is exactly one `click`: no keydown handling, no
//   synthesized clicks, nothing for spatial navigation to do.
// - Every shot scores its combo multiplier. Shots within COMBO_MS of the
//   previous one build xN (capped); a pause of COMBO_MS resets to x1.
// - Lifetime total under "laser-shooter:score"; only grows, no reset.
// - Battery: requestAnimationFrame runs only while a bolt, burst or score
//   tick is animating, and never while the page is hidden (bolts in flight
//   then land at once, so no points are lost).
//
// mount(root) scopes everything to its root (ids ls-*), so the modular HUD
// can host the shooter later.

import { PAL } from './kit/palette.js?v=3';

const APP = 'laser-shooter';
export const COMBO_MS = 1000;     // "pinches within ~1 s build an xN combo"
export const COMBO_CAP = 10;
const BOLT_MS = 550;              // corner to crosshair (AC-2: ~550 ms)
const BOLT_LEN = 0.13;            // bolt length as a fraction of the path (~50 px at 600)
const BURST_MS = 500;
const TICK_MS = 33;               // score digits step at ~30 Hz while counting up
const GAIN_FLASH_MS = 160;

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

function hash(a, b = 0) {
  let h = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

// Bresenham points from (x0,y0) to (x1,y1).
function linePoints(x0, y0, x1, y1) {
  const pts = [];
  const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
  let err = dx + dy, x = x0, y = y0;
  for (;;) {
    pts.push(x, y);
    if (x === x1 && y === y1) break;
    const e2 = 2 * err;
    if (e2 >= dy) { err += dy; x += sx; }
    if (e2 <= dx) { err += dx; y += sy; }
  }
  return pts;
}

// --------------------------------------------------------------------- sight
// Sniper reticle on its own small pixel canvas (drawn once per size).
// R art pixels square, R odd so there is a true center pixel.
function drawSight(ctx, R) {
  const c = (R - 1) / 2;
  ctx.clearRect(0, 0, R, R);          // transparent: beams and burst show through the sight
  const px = (x, y, col) => { ctx.fillStyle = col; ctx.fillRect(x, y, 1, 1); };
  const ring = c - 1;
  // Outer ring (midpoint circle), thin and bright.
  let x = ring, y = 0, d = 1 - ring;
  while (x >= y) {
    for (const [a, b] of [[x, y], [y, x], [-y, x], [-x, y], [-x, -y], [-y, -x], [y, -x], [x, -y]]) px(c + a, c + b, PAL.glass);
    y++;
    if (d < 0) d += 2 * y + 1; else { x--; d += 2 * (y - x) + 1; }
  }
  // Crosshair: thick posts from the ring inward, thin wires near the center,
  // with a gap around the center so the target stays visible.
  const gap = Math.max(2, Math.round(R * 0.06));
  const post = Math.round(ring * 0.62);
  for (let i = gap + 1; i <= ring; i++) {
    const col = PAL.white;
    for (const [dx, dy] of [[i, 0], [-i, 0], [0, i], [0, -i]]) px(c + dx, c + dy, col);
    if (i > post) {            // thick outer posts (classic duplex reticle)
      for (const [dx, dy] of [[i, -1], [i, 1], [-i, -1], [-i, 1], [-1, i], [1, i], [-1, -i], [1, -i]]) px(c + dx, c + dy, col);
    }
  }
  // Range ticks (mil dots) on the thin wires: short bars across the line.
  const step = Math.max(3, Math.round((post - gap) / 4));
  for (let i = gap + step; i < post; i += step) {
    for (const s of [1, -1]) {
      px(c + i * s, c - 1, PAL.glass); px(c + i * s, c + 1, PAL.glass);
      px(c - 1, c + i * s, PAL.glass); px(c + 1, c + i * s, PAL.glass);
    }
  }
  // Ring ticks at the diagonals.
  const dg = Math.round(ring * 0.7071);
  for (const [a, b] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) { px(c + a * (dg - 1), c + b * (dg - 1), PAL.glass); px(c + a * (dg - 2), c + b * (dg - 2), PAL.glass); }
  // Center: a red aiming dot with a white core pixel.
  const L = PAL['laser-red'];
  px(c - 1, c, L); px(c + 1, c, L); px(c, c - 1, L); px(c, c + 1, L);
  px(c, c, PAL.white);
}

// --------------------------------------------------------------------- mount
export function mount(root, { storagePrefix = APP } = {}) {
  const fx = root.querySelector('#ls-fx');
  const fire = root.querySelector('#ls-fire');
  const sight = root.querySelector('#ls-sight');
  const scoreEl = root.querySelector('#ls-score');
  const comboEl = root.querySelector('#ls-combo');
  const fctx = fx.getContext('2d');
  const sctx = sight.getContext('2d');

  let u = 5, AW = 120, AH = 120, cx = 60, cy = 60;   // art pixel size and art grid
  let total = readScore(storagePrefix);              // lifetime total (truth)
  let shown = total;                                 // digits on screen (count up to total)
  let combo = 0;
  let lastShot = -Infinity;
  let comboTimer = 0;
  let shots = 0;                                     // shots fired since mount (for tests)
  let gainUntil = 0, lastTick = 0;
  const bolts = [];                                  // in flight: { id, t0, side, combo }
  const bursts = [];                                 // landed: { id, t0, combo }
  let shownCombo = 0;                                // the combo as landed (what "xN" shows)
  let raf = 0;
  let frames = 0;                                    // frames drawn since mount (for tests)

  const now = () => performance.now();

  function layout() {
    const vw = root.clientWidth || window.innerWidth, vh = root.clientHeight || window.innerHeight;
    u = Math.max(3, Math.floor(Math.min(vw, vh) / 120));
    AW = Math.ceil(vw / u); AH = Math.ceil(vh / u);
    cx = Math.floor((vw / 2) / u); cy = Math.floor((vh / 2) / u);
    fx.width = AW; fx.height = AH;
    fx.style.inlineSize = `${AW * u}px`; fx.style.blockSize = `${AH * u}px`;
    // Sight: about 56% of the short side, odd size, centered on (cx, cy).
    let R = Math.floor((Math.min(vw, vh) * 0.56) / u); if (R % 2 === 0) R--;
    const half = (R - 1) / 2;
    sight.width = R; sight.height = R;
    fire.style.inlineSize = fire.style.blockSize = `${R * u}px`;
    fire.style.left = `${(cx - half) * u}px`;
    fire.style.top = `${(cy - half) * u}px`;
    sctx.imageSmoothingEnabled = false;
    drawSight(sctx, R);
    fctx.imageSmoothingEnabled = false;
    drawFx(now());
  }

  // ---------------------------------------------------------------- drawing
  // A bolt: a short streak along the corner→center path. Red glow, near-white
  // core on the front two-thirds, stepping in whole art pixels. It tapers a
  // little as it nears the center (farther away). Never a connected beam.
  let pathCache = null;
  function path(side) {
    if (!pathCache || pathCache.key !== `${AW}x${AH}`) pathCache = { key: `${AW}x${AH}`, R: linePoints(AW - 1, AH - 1, cx, cy), L: linePoints(0, AH - 1, cx, cy) };
    return side > 0 ? pathCache.R : pathCache.L;
  }
  function drawBolt(bolt, t) {
    const s = Math.min(1, (t - bolt.t0) / BOLT_MS);
    const pts = path(bolt.side), n = pts.length / 2;
    const len = BOLT_LEN * (1 - 0.35 * s);
    const head = Math.min(n - 1, Math.round(s * (n - 1)));
    const tail = Math.max(0, Math.round((s - len) * (n - 1)));
    const coreFrom = tail + Math.round((head - tail) / 3);
    fctx.fillStyle = PAL['laser-red'];
    for (let i = tail; i <= head; i++) { const x = pts[2 * i], y = pts[2 * i + 1]; fctx.fillRect(x - 1, y, 3, 1); fctx.fillRect(x, y - 1, 1, 3); }
    fctx.fillStyle = PAL['laser-core'];
    for (let i = coreFrom; i <= head; i++) fctx.fillRect(pts[2 * i], pts[2 * i + 1], 1, 1);
  }
  function drawBurst(id, t0, k, t) {
    const age = t - t0;                              // t0 = the moment the bolt landed
    if (age < 0 || age >= BURST_MS) return;
    const p = age / BURST_MS;
    const big = Math.min(k, COMBO_CAP);
    const R0 = 2 + big * 0.9;                        // bigger with the combo
    const r = Math.round(R0 * (0.45 + 0.9 * p));
    const step = p < 0.22 ? 0 : p < 0.5 ? 1 : p < 0.78 ? 2 : 3;   // stepped colors
    const ringCol = [PAL.yellow, PAL['laser-orange'], PAL['laser-red'], PAL['laser-dim']][step];
    const px = (x, y, col) => { fctx.fillStyle = col; fctx.fillRect(x, y, 1, 1); };
    // Flash core.
    if (step === 0) { fctx.fillStyle = PAL.white; fctx.fillRect(cx - 1, cy - 1, 3, 3); px(cx - 2, cy, PAL.white); px(cx + 2, cy, PAL.white); px(cx, cy - 2, PAL.white); px(cx, cy + 2, PAL.white); }
    else if (step === 1) { fctx.fillStyle = PAL.yellow; fctx.fillRect(cx - 1, cy - 1, 3, 3); }
    // Ring (dotted 8-bit circle).
    const dots = 8 + big * 2;
    for (let i = 0; i < dots; i++) {
      const a = (i / dots) * Math.PI * 2;
      px(Math.round(cx + Math.cos(a) * r), Math.round(cy + Math.sin(a) * r), ringCol);
    }
    // Sparks flying out.
    const sparks = 6 + big * 2;
    for (let i = 0; i < sparks; i++) {
      const a = hash(id, i) * Math.PI * 2;
      const sp = 0.6 + hash(id, i + 99);
      const d = Math.round((R0 + 2) * sp * (0.3 + 1.2 * p));
      const col = step < 2 ? (i % 3 === 0 ? PAL.white : PAL.yellow) : step === 2 ? PAL['laser-orange'] : PAL['laser-red'];
      px(Math.round(cx + Math.cos(a) * d), Math.round(cy + Math.sin(a) * d), col);
    }
    // x3 and up: a second, wider shockwave ring.
    if (big >= 3 && step < 3) {
      const r2 = Math.round(r * 1.7 + 1), n2 = 14 + big * 2;
      for (let i = 0; i < n2; i += 2) {
        const a = (i / n2) * Math.PI * 2;
        px(Math.round(cx + Math.cos(a) * r2), Math.round(cy + Math.sin(a) * r2), step === 0 ? PAL.white : PAL['laser-red']);
      }
    }
    // x6 and up: eight long star rays.
    if (big >= 6 && step < 2) {
      const len = Math.round(R0 * 1.6 + big);
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
        for (let s = Math.round(r * 0.6); s < len; s += 2) px(Math.round(cx + Math.cos(a) * s), Math.round(cy + Math.sin(a) * s), s < len * 0.6 ? PAL.white : PAL.yellow);
      }
    }
  }
  function drawFx(t) {
    fctx.clearRect(0, 0, AW, AH);
    for (const b of bursts) drawBurst(b.id, b.t0, b.combo, t);
    for (const b of bolts) drawBolt(b, t);
  }

  function renderScore(t) {
    const text = formatScore(shown);
    if (scoreEl.textContent !== text) scoreEl.textContent = text;
    scoreEl.classList.toggle('is-gain', t < gainUntil);
    root.dataset.score = String(total);
    root.dataset.shown = String(shown);
  }
  function renderCombo() {
    const text = shownCombo >= 2 ? `x${shownCombo}` : '';
    if (comboEl.textContent !== text) comboEl.textContent = text;
    comboEl.classList.toggle('is-hot', shownCombo >= 5);
    root.dataset.combo = String(Math.max(1, shownCombo));
  }

  // ------------------------------------------------------------ the loop
  // Runs only while something is moving; stops itself when all is still.
  function land(bolt, t) {                          // AC-3: points, combo step and burst on arrival
    total = Math.min(Number.MAX_SAFE_INTEGER, total + bolt.combo);
    try { localStorage.setItem(`${storagePrefix}:score`, String(total)); } catch { /* storage full or off: keep playing */ }
    shownCombo = bolt.combo;
    gainUntil = t + GAIN_FLASH_MS;
    renderCombo();
  }
  function frame() {
    raf = 0;
    if (document.hidden) return;
    const t = now();
    while (bolts.length && t - bolts[0].t0 >= BOLT_MS) { const b = bolts.shift(); land(b, t); bursts.push({ id: b.id, t0: t, combo: b.combo }); }
    while (bursts.length && t - bursts[0].t0 >= BURST_MS) bursts.shift();
    if (shown < total && t - lastTick >= TICK_MS) {
      shown = Math.min(total, shown + Math.max(1, Math.ceil((total - shown) / 3)));
      lastTick = t;
    }
    drawFx(t);
    renderScore(t);
    frames++;
    root.dataset.frames = String(frames);
    root.dataset.bolts = String(bolts.length);
    const busy = bolts.length > 0 || bursts.length > 0 || shown < total || t < gainUntil;
    root.dataset.animating = String(busy);
    if (busy) raf = requestAnimationFrame(frame);
  }
  function wake() { if (!raf && !document.hidden) raf = requestAnimationFrame(frame); root.dataset.animating = 'true'; }

  // ------------------------------------------------------------ firing
  function shoot() {
    const t = now();
    combo = t - lastShot <= COMBO_MS ? Math.min(COMBO_CAP, combo + 1) : 1;   // combo counts pinches
    lastShot = t;
    shots++;
    root.dataset.shots = String(shots);
    bolts.push({ id: shots, t0: t, side: shots % 2 === 1 ? 1 : -1, combo });  // R, L, R, ...
    root.dataset.bolts = String(bolts.length);
    clearTimeout(comboTimer);
    comboTimer = setTimeout(() => { combo = 0; shownCombo = 0; renderCombo(); }, COMBO_MS + 20);
    drawFx(t);                                      // the bolt appears on this very task
    wake();
  }

  // One select = one native click on the sight button. Rapid selects are
  // separate clicks; nothing else listens, so nothing doubles.
  fire.addEventListener('click', shoot);

  // If focus is ever lost (nothing focused: keys land on <body>), the first
  // select must still fire instead of being swallowed. Only when NOTHING is
  // focused, so a host page's own controls are never touched. This handles
  // Enter itself (body has no activation of its own, so nothing doubles) and
  // puts focus back on the sight. Arrows, Back and the menu are left alone.
  root.ownerDocument.addEventListener('keydown', (e) => {
    const a = document.activeElement;
    if (e.key !== 'Enter' || e.defaultPrevented || (a && a !== document.body && a !== document.documentElement)) return;
    e.preventDefault();
    fire.focus({ preventScroll: true });
    shoot();
  });

  // AC-8 (BUG-1): on hide, stop drawing and credit + save every
  // bolt still in flight right away, and publish the new total at once, so a
  // shot is never lost even if the app is killed while hidden. (Not on
  // pagehide: a reload must not write an old total over cleared storage.)
  function flush() {
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
    const t = now();
    while (bolts.length) land(bolts.shift(), t);
    bursts.length = 0;
    gainUntil = 0;
    shown = total;
    renderScore(t);                                 // land() already saved each credited shot; never rewrite otherwise
    root.dataset.bolts = '0';
    root.dataset.animating = 'false';
  }
  function onVisibility() {
    if (document.hidden) { flush(); return; }
    if (!root.contains(document.activeElement)) fire.focus({ preventScroll: true });
    drawFx(now());
    renderScore(0);
  }
  document.addEventListener('visibilitychange', onVisibility);
  window.addEventListener('pageshow', onVisibility);
  try { new ResizeObserver(() => layout()).observe(root); } catch { window.addEventListener('resize', layout); }

  layout();
  renderScore(0);
  renderCombo();
  root.dataset.shots = '0';
  root.dataset.bolts = '0';
  root.dataset.frames = '0';
  root.dataset.animating = 'false';
  fire.focus({ preventScroll: true });

  return { root, shoot, get total() { return total; } };
}

// ------------------------------------------------------------------ standalone
const appRoot = document.querySelector(`[data-app="${APP}"]`);
if (appRoot && !appRoot.dataset.mounted) {
  appRoot.dataset.mounted = 'true';
  mount(appRoot);
  try {
    if ('serviceWorker' in navigator && window.isSecureContext) navigator.serviceWorker.register('./sw.js').catch(() => {});
  } catch { /* unavailable */ }
}
