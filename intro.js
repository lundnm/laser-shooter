// Laser Shooter launch intro (brief r6.2, AC-19): one continuous first-person
// take, 9.9 s, drawn in light on black for an additive lens. You are the
// pilot; the camera is your eyes from the gantry to the scope (D26).
//
//   0.0 – 2.8 s  BOARDING  Walking the gantry's access arm at night toward the
//                          open hatch of the towering ship; guide lights chase
//                          toward the door, the ground glitters far below.
//                          Through the hatch the cockpit window is already in
//                          view; you step in, the rim slides past the edges.
//   2.8 – 5.2 s  LAUNCH    Same cockpit window. Dash lights wake, the hatch
//                          light seals behind (warm glow at the edges).
//                          Ignition: warm glow and sparks rise at the lower
//                          edge, gentle shake, the gantry and horizon slide
//                          down and away, faint speed streaks.
//   5.2 – 7.6 s  ORBIT     The sky drains to black, stars come out, the ship
//                          pitches over and the Earth's limb rolls into the
//                          window: blue line, green airglow, city lights, an
//                          orbital sunrise. A soft staging jolt.
//   7.6 – 9.9 s  GLASSES   The visor rim glows, a HUD scan line, the app's
//                          Holo-Scope powers on (POWER_AT, drawn by app.js);
//                          the frame and Earth slide out past the edges; the
//                          object (the run's first drone, drawn by app.js)
//                          rises from the horizon and settles near the
//                          crosshair. The ready text fades in. The last frame
//                          is the ready screen.
//
// Everything is a pure function of t (ms), so tests can seek to any moment.
// Drawn in a 1000×1000 virtual square centred on the view; line widths are
// given in CSS px and converted, so line art stays >= 2 px on the glass.
// No shadowBlur, no images: strokes, small gradients and dots, composited
// with 'lighter' (adds like light on glass). No large bright fills.

export const INTRO_MS = 9900;
export const POWER_AT = 8400;     // Holo-Scope power-on (the AC-1 boot) starts here; a skip lands here
export const POWER_MS = 1000;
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
// City lights on the night side of the Earth, in clusters.
const CITY = Array.from({ length: 170 }, (_, i) => {
  const k = Math.floor(hash(i, 31) * 9);
  const ca = -0.2 + 0.4 * hash(k, 32);
  return {
    a: ca + (hash(i, 33) - 0.5) * 0.05,
    d: 10 + 260 * hash(k, 34) ** 1.3 + (hash(i, 35) - 0.5) * 40,
    b: 0.25 + 0.75 * hash(i, 36) ** 2,
  };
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
function bloom(ctx, x, y, r, col, a) {
  if (a <= 0.003 || r <= 0) return;
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, rgba(col, a));
  g.addColorStop(0.35, rgba(col, a * 0.35));
  g.addColorStop(1, rgba(col, 0));
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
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

// ===================================================== the cockpit (B–D)
// The canopy window, as a path, scaled by fs about (500, 520).
function windowPath(ctx, fs, grow = 0) {
  const X = (x) => 500 + (x - 500) * fs, Y = (y) => 520 + (y - 520) * fs;
  const g = grow;
  ctx.beginPath();
  ctx.moveTo(X(80 - g), Y(900 + g));
  ctx.lineTo(X(235 - g), Y(150 - g));
  ctx.quadraticCurveTo(X(500), Y(70 - g * 1.4), X(765 + g), Y(150 - g));
  ctx.lineTo(X(920 + g), Y(900 + g));
  ctx.quadraticCurveTo(X(500), Y(820 + g * 1.2), X(80 - g), Y(900 + g));
  ctx.closePath();
}

const IGN = 3100, LIFT = 3500;

function shakeAt(t) {
  const env = seg(t, IGN, IGN + 400) * (1 - seg(t, 4500, 5400)) + 1.3 * seg(t, 6300, 6360) * (1 - seg(t, 6360, 6800));
  if (env <= 0) return [0, 0];
  const A = 4.2 * env;
  return [A * 0.5 * (Math.sin(t * 0.061) + Math.sin(t * 0.097 + 1.3)), A * 0.5 * (Math.sin(t * 0.073 + 2.1) + Math.sin(t * 0.113))];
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
  drawStars(ctx, t, U, starA, -pitchDy, padA > 0 ? horizonY - 8 : 1100);

  // Speed streaks in the sky as the ship accelerates.
  const sp = seg(t, 3800, 4300) * (1 - seg(t, 5000, 5800));
  if (sp > 0) {
    ctx.lineCap = 'round';
    for (let i = 0; i < 26; i++) {
      const x = 200 + 600 * hash(i, 61), ph = ((t / 600 + hash(i, 62)) % 1);
      const y = 120 + 700 * ph, L = 40 + 80 * hash(i, 63);
      line(ctx, x, y, x, y - L);
      ctx.lineWidth = 2 * U; ctx.strokeStyle = rgba([200, 215, 255], 0.22 * sp * Math.sin(Math.PI * ph)); ctx.stroke();
    }
  }

  if (padA > 0 && horizonY < 1060) {
    // Faint sky glow over the horizon (city haze), drains to black.
    const hg = ctx.createLinearGradient(0, horizonY - 120, 0, horizonY + 4);
    hg.addColorStop(0, 'rgba(120,150,220,0)');
    hg.addColorStop(1, `rgba(150,160,210,${0.13 * skyA})`);
    ctx.fillStyle = hg; ctx.fillRect(0, horizonY - 120, 1000, 124);
    line(ctx, 0, horizonY, 1000, horizonY);
    glow(ctx, U, 1.5, [190, 200, 235], 0.35 * padA, 4);
    for (const g of GROUND) {
      const y = horizonY + (24 * 600) / g.z + lift * 0.55;
      if (y > 1100) continue;
      const x = 500 + (g.x * 600) / g.z * 0.55;
      dot(ctx, x, y, (g.b > 0.8 ? 1.7 : 1.15) * U, g.warm ? AMBER : WARM, g.b * 0.8 * padA);
    }
    // Searchlights up from the pad.
    const sa = 0.07 * padA * (1 - seg(t, LIFT, LIFT + 700));
    if (sa > 0) {
      for (const [x0, ang] of [[170, -1.2 + 0.05 * Math.sin(t / 900)], [860, -1.95 + 0.05 * Math.sin(t / 1100 + 1)]]) {
        const y0 = 1000 + lift;
        const x1 = x0 + Math.cos(ang) * 900, y1 = y0 + Math.sin(ang) * 900;
        const gr = ctx.createLinearGradient(x0, y0, x1, y1);
        gr.addColorStop(0, rgba(WARM, sa)); gr.addColorStop(1, rgba(WARM, 0));
        ctx.strokeStyle = gr; ctx.lineWidth = 26 * U; line(ctx, x0, y0, x1, y1); ctx.stroke();
      }
    }
    // The gantry tower beside the ship, falling away on liftoff.
    const tl = lift * 1.55;
    const tx0 = 770, tx1 = 838, top = 140 + tl, bot = 1000 + tl;
    if (top < 1000) {
      ctx.lineCap = 'butt';
      line(ctx, tx0, top, tx0, bot); glow(ctx, U, 2.5, ICE, 0.6 * padA, 5);
      line(ctx, tx1, top, tx1, bot); glow(ctx, U, 2.5, ICE, 0.6 * padA, 5);
      ctx.beginPath();
      for (let y = top; y < Math.min(bot, 1040); y += 56) {
        ctx.moveTo(tx0, y); ctx.lineTo(tx1, y);
        ctx.moveTo(tx0, y); ctx.lineTo(tx1, y + 56);
        ctx.moveTo(tx1, y); ctx.lineTo(tx0, y + 56);
      }
      ctx.lineWidth = 2 * U; ctx.strokeStyle = rgba(ICE, 0.28 * padA); ctx.stroke();
      // The swing arm you just walked, still reaching toward the ship.
      line(ctx, tx0, top + 380, 640, top + 395); glow(ctx, U, 2, ICE, 0.45 * padA, 4);
      const bp = 0.5 + 0.5 * Math.sin(t / 380);
      bloom(ctx, (tx0 + tx1) / 2, top - 10, 30 * U, AMBER, 0.55 * bp * padA);
      dot(ctx, (tx0 + tx1) / 2, top - 10, 2.6 * U, AMBER, (0.5 + 0.5 * bp) * padA);
    }
  }

  // --- launch fire and sparks rising at the lower edge of the window
  const ign = seg(t, IGN, IGN + 350) * (1 - seg(t, 4800, 5700));
  if (ign > 0) {
    const fl = 0.88 + 0.12 * Math.sin(t * 0.031) * Math.sin(t * 0.017 + 1);
    bloom(ctx, 500, 905, 300, FIRE, 0.38 * ign * fl);
    bloom(ctx, 500, 885, 120, [255, 236, 200], 0.36 * ign * fl);
    for (let i = 0; i < 9; i++) {
      const b = IGN + 50 + i * 120, q = seg(t, b, b + 1500);
      if (q <= 0 || q >= 1) continue;
      const x = 120 + 760 * hash(i, 41) + (hash(i, 42) - 0.5) * 140 * q;
      const y = 880 - 160 * eOut(q) + lift * 0.4;
      bloom(ctx, x, y, (60 + 120 * q), AMBER, 0.12 * (1 - q) * ign);
    }
    ctx.lineCap = 'round';
    for (let i = 0; i < 110; i++) {
      const b = IGN + hash(i, 11) * 1900, life = 600 + 600 * hash(i, 12), dt = t - b;
      if (dt < 0 || dt > life) continue;
      const early = b < LIFT - 50;
      const x = 160 + 680 * hash(i, 13) + (hash(i, 16) - 0.5) * 0.12 * dt;
      const vy0 = -(0.45 + 0.55 * hash(i, 14)) * (early ? 1 : 0.6), gacc = 0.0014;
      const y = 875 + vy0 * dt + 0.5 * gacc * dt * dt;
      const v = vy0 + gacc * dt, q = dt / life;
      const col = q < 0.35 ? [255, 236, 190] : q < 0.7 ? AMBER : FIRE;
      line(ctx, x, y, x, y - v * 22);
      ctx.lineWidth = 2.2 * U; ctx.strokeStyle = rgba(col, 0.85 * (1 - q)); ctx.stroke();
    }
  }

  // --- the Earth's limb rolling into the window (orbit)
  if (limbY < 1100) {
    const R = 2400, cx = 500, cy = limbY + R;
    const oa = seg(t, 5000, 5600);
    for (const c of CITY) {
      const s = Math.sin(c.a), co = Math.cos(c.a);
      const x = cx + (R - c.d) * s, y = cy - (R - c.d) * co;
      if (y > 1010 || y < limbY) continue;
      dot(ctx, x, y, (c.b > 0.8 ? 1.6 : 1.1) * U, WARM, c.b * 0.75 * oa);
    }
    const a0 = -Math.PI / 2 - 0.36, a1 = -Math.PI / 2 + 0.36;
    ctx.beginPath(); ctx.arc(cx, cy, R + 11, a0, a1);
    ctx.lineWidth = 2 * U; ctx.strokeStyle = rgba(AIRGLOW, 0.32 * oa); ctx.stroke();
    ctx.beginPath(); ctx.arc(cx, cy, R + 7, a0, a1);
    ctx.lineWidth = 22 * U; ctx.strokeStyle = rgba(LIMB, 0.05 * oa); ctx.stroke();
    ctx.beginPath(); ctx.arc(cx, cy, R, a0, a1);
    glow(ctx, U, 2.4, LIMB, 0.95 * oa, 9);
    // Orbital sunrise on the right of the limb.
    const sr = seg(t, 6700, 7700);
    if (sr > 0) {
      const sa = -Math.PI / 2 + 0.17;
      const sx = cx + R * Math.cos(sa), sy = cy + R * Math.sin(sa);
      ctx.beginPath(); ctx.arc(cx, cy, R + 1, sa - 0.13, sa + 0.1);
      glow(ctx, U, 3, [255, 214, 150], 0.85 * sr, 8);
      bloom(ctx, sx, sy - 4, 120 * U, [255, 236, 205], 0.42 * sr);
      bloom(ctx, sx, sy - 4, 34 * U, [255, 255, 245], 0.75 * sr);
      const gr = ctx.createLinearGradient(sx - 230, 0, sx + 230, 0);
      gr.addColorStop(0, rgba([255, 220, 170], 0)); gr.addColorStop(0.5, rgba([255, 236, 210], 0.32 * sr)); gr.addColorStop(1, rgba([255, 220, 170], 0));
      ctx.strokeStyle = gr; ctx.lineWidth = 2 * U; line(ctx, sx - 230, sy - 4, sx + 230, sy - 4); ctx.stroke();
    }
  }

  // --- staging: a soft jolt, a brief warm bloom below, the spent stage tumbling away
  if (t > 6300 && t < 7800) {
    const f = seg(t, 6300, 6350) * (1 - seg(t, 6350, 6700));
    bloom(ctx, 500, 1060, 300, AMBER, 0.24 * f);
    const q = seg(t, 6350, 7750);
    if (q > 0 && q < 1) {
      ctx.save();
      ctx.translate(500 + 30 * q, 900 + 260 * eOut(q)); ctx.rotate(0.7 * q);
      ctx.beginPath(); ctx.ellipse(0, 0, 150 * (1 - 0.6 * q), 26 * (1 - 0.6 * q), 0, 0, TAU);
      glow(ctx, U, 2.2, ICE, 0.7 * (1 - q), 4);
      ctx.restore();
      ctx.lineCap = 'round';
      for (let i = 0; i < 30; i++) {
        const an = Math.PI * (0.15 + 0.7 * hash(i, 51)), spd = 0.15 + 0.35 * hash(i, 52), dt = t - 6350, life = 700 + 500 * hash(i, 53);
        if (dt > life) continue;
        const x = 500 + Math.cos(an) * spd * dt, y = 930 + Math.sin(an) * spd * dt;
        line(ctx, x, y, x - Math.cos(an) * 14, y - Math.sin(an) * 14);
        ctx.lineWidth = 2 * U; ctx.strokeStyle = rgba(AMBER, 0.8 * (1 - dt / life)); ctx.stroke();
      }
    }
  }
  ctx.restore();
}

/** The canopy frame and dash (inside the ship). fs scales it out of view. */
function drawFrame(ctx, t, U, fs, a) {
  if (a <= 0) return;
  ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  windowPath(ctx, fs); glow(ctx, U, 3, ICE, 0.75 * a, 7);
  windowPath(ctx, fs, 26); glow(ctx, U, 2, ICE, 0.35 * a, 4);
  const X = (x) => 500 + (x - 500) * fs, Y = (y) => 520 + (y - 520) * fs;
  for (let i = 1; i < 6; i++) {
    const q = i / 6;
    dot(ctx, X(80 + (235 - 80) * q - 13), Y(900 - 750 * q), 1.6 * U, ICE, 0.5 * a);
    dot(ctx, X(920 - (920 - 765) * q + 13), Y(900 - 750 * q), 1.6 * U, ICE, 0.5 * a);
  }
  // Dash: a console line and instruments that wake as you sit down.
  const wake = 0.3 + 0.7 * seg(t, 2700, 3100);
  ctx.beginPath(); ctx.moveTo(X(0), Y(965)); ctx.quadraticCurveTo(X(500), Y(905), X(1000), Y(965));
  glow(ctx, U, 2, ICE, 0.45 * a, 4);
  const rx = X(500), ry = Y(948), rr = 34 * fs;
  ctx.beginPath(); ctx.arc(rx, ry, rr, Math.PI * 1.05, Math.PI * 1.95);
  glow(ctx, U, 2, CYAN, 0.7 * a * wake, 4);
  const sw = Math.PI * (1.05 + 0.9 * ((t / 1400) % 1));
  line(ctx, rx, ry, rx + Math.cos(sw) * rr, ry + Math.sin(sw) * rr);
  ctx.lineWidth = 2 * U; ctx.strokeStyle = rgba(CYAN, 0.6 * a * wake); ctx.stroke();
  for (let i = 0; i < 3; i++) {
    const y = Y(900 + i * 20), x0 = X(250 + i * 8), w = 110 * fs;
    const lvl = 0.3 + 0.6 * (0.5 + 0.5 * Math.sin(t / (500 + i * 170) + i)) * (t > IGN ? 1 : 0.5);
    line(ctx, x0, y, x0 + w * lvl * wake, y);
    ctx.lineWidth = 2.4 * U; ctx.strokeStyle = rgba(i === 2 ? AMBER : CYAN, 0.55 * a); ctx.stroke();
  }
  for (let i = 0; i < 5; i++) {
    const on = seg(t, 2700 + i * 90, 2800 + i * 90);
    dot(ctx, X(640 + i * 34), Y(912 + i * 3), 3 * U, on > 0.5 && i > 2 ? AMBER : CYAN, (0.15 + 0.6 * on) * a);
  }
}

function drawCockpit(ctx, t, U) {
  const [sx, sy] = shakeAt(t);
  ctx.save();
  ctx.translate(sx, sy);
  const dq = seg(t, 8300, 9300);
  const fs = 1 + 1.5 * eIn(dq);
  const fa = 1 - ease(dq);
  ctx.save();
  if (fa > 0) { windowPath(ctx, fs, -2); ctx.clip(); }
  drawOutside(ctx, t, U);
  ctx.restore();
  drawFrame(ctx, t, U, fs, fa);
  // The hatch light sealing behind you: a warm glow at the lower edges.
  const seal = seg(t, 2600, 2800) * (1 - seg(t, 2900, 3500));
  if (seal > 0) { bloom(ctx, -40, 1040, 300, WARM, 0.28 * seal); bloom(ctx, 1040, 1040, 300, WARM, 0.28 * seal); }
  ctx.restore();
}

// ===================================================== boarding walk (A)
const WALK_MS = 2800;
function drawWalk(ctx, t, U, drawInside) {
  const p = seg(t, 0, WALK_MS - 60);
  const d = 10 - 9.42 * p ** 1.55;              // distance to the hatch plane
  const camZ = 10 - d;
  const step = (t / 1000) * TAU * 1.85;
  const bob = 0.03 * Math.sin(step * 2) * (1 - p), sway = 0.025 * Math.sin(step) * (1 - p);
  const F = 600;
  const P = (x, y, z) => { const zz = z - camZ; return [500 + (F * (x - sway)) / zz, 500 + (F * (y - bob)) / zz]; };
  const near = camZ + 0.22;
  const zc = (z) => Math.max(z, near);

  drawStars(ctx, t, U, 0.5, 0, 492);
  const hg = ctx.createLinearGradient(0, 410, 0, 502);
  hg.addColorStop(0, 'rgba(120,150,220,0)'); hg.addColorStop(1, 'rgba(150,160,210,0.13)');
  ctx.fillStyle = hg; ctx.fillRect(0, 410, 1000, 92);
  line(ctx, 0, 500, 1000, 500);
  glow(ctx, U, 1.5, [190, 200, 235], 0.32, 4);
  for (const g of GROUND) {
    const zz = g.z - camZ * 0.3;
    const x = 500 + (F * (g.x - sway)) / zz, y = 500 + (F * 24) / zz;
    if (y > 1010 || x < -5 || x > 1005) continue;
    dot(ctx, x, y, (g.b > 0.8 ? 1.7 : 1.15) * U, g.warm ? AMBER : WARM, g.b * 0.8);
  }

  // The ship: a towering hull with seams, the hatch in its face.
  const HZ = 12.4, HR = 2.4;
  ctx.lineCap = 'butt';
  for (const sxn of [-1, 1]) {
    const a = P(sxn * HR, -40, HZ), b = P(sxn * HR, 40, HZ);
    line(ctx, a[0], a[1], b[0], b[1]); glow(ctx, U, 2.4, ICE, 0.6, 6);
  }
  for (const h of [-5.5, -3.8, -2.4, -1.3, 1.3, 2.4, 3.8]) {
    const a = P(-HR, h, HZ), b = P(HR, h, HZ), m = P(0, h, 10);
    ctx.beginPath(); ctx.moveTo(a[0], a[1]);
    ctx.quadraticCurveTo(2 * m[0] - (a[0] + b[0]) / 2, 2 * m[1] - (a[1] + b[1]) / 2, b[0], b[1]);
    ctx.lineWidth = 2 * U; ctx.strokeStyle = rgba(ICE, 0.3); ctx.stroke();
  }
  {
    const a = P(-0.9, -1.15, 10), b = P(0.9, 1.15, 10);
    ctx.beginPath(); ctx.rect(a[0], a[1], b[0] - a[0], b[1] - a[1]);
    ctx.lineWidth = 2 * U; ctx.strokeStyle = rgba(ICE, 0.35); ctx.stroke();
  }

  // The access arm: floor edges, rails, posts, truss, chasing guide lights.
  const zEnd = 9.96;
  ctx.lineCap = 'round';
  for (const sxn of [-1, 1]) {
    for (const [y, w, a] of [[0.75, 2.4, 0.7], [0.02, 2.2, 0.55]]) {
      const p0 = P(sxn * 0.78, y, zc(0.2)), p1 = P(sxn * 0.78, y, zEnd);
      line(ctx, p0[0], p0[1], p1[0], p1[1]); glow(ctx, U, w, ICE, a, 5);
    }
  }
  ctx.beginPath();
  for (let z = 0.8; z < 9.8; z += 0.8) {
    if (z < near) continue;
    for (const sxn of [-1, 1]) {
      const a = P(sxn * 0.78, 0.75, z), b = P(sxn * 0.78, 0.02, z);
      ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]);
      if (z + 0.8 < 9.8) { const c = P(sxn * 0.78, 1.3, z + 0.8); ctx.moveTo(a[0], a[1]); ctx.lineTo(c[0], c[1]); }
    }
  }
  ctx.lineWidth = 2 * U; ctx.strokeStyle = rgba(ICE, 0.32); ctx.stroke();
  for (let z = 0.4; z < 9.9; z += 0.4) {
    if (z < near + 0.05) continue;
    const chase = 0.5 + 0.5 * Math.cos(z * 1.6 - t / 160);
    for (const sxn of [-1, 1]) {
      const [x, y] = P(sxn * 0.7, 0.74, z);
      const r = Math.min(6, 14 / (z - camZ)) * U;
      dot(ctx, x, y, r * 0.5, AMBER, 0.35 + 0.65 * chase ** 3);
      if (chase > 0.8) dot(ctx, x, y, r * 1.6, AMBER, 0.12 * chase);
    }
  }

  // The open hatch, lit warm, with the cockpit window seen through it.
  const h0 = P(-0.55, -0.75, 10), h1 = P(0.55, 0.75, 10);
  const dw = h1[0] - h0[0], dh = h1[1] - h0[1];
  const rad = Math.min(dw, dh) * 0.16;
  const door = () => { ctx.beginPath(); ctx.roundRect(h0[0], h0[1], dw, dh, rad); };
  ctx.save(); door(); ctx.clip();
  const gsc = Math.min(1, dw / 1180);
  bloom(ctx, (h0[0] + h1[0]) / 2, (h0[1] + h1[1]) / 2, Math.max(dw, dh) * 0.7, WARM, 0.16 * (1 - gsc));
  ctx.globalAlpha *= seg(t, 300, 1200);
  ctx.translate((h0[0] + h1[0]) / 2, (h0[1] + h1[1]) / 2);
  ctx.scale(gsc, gsc);
  ctx.translate(-500, -500);
  drawInside(U / gsc);
  ctx.restore();
  door(); glow(ctx, U, 2.6, WARM, 0.95, 8);
  const ins = Math.min(dw, dh) * 0.07;
  ctx.beginPath(); ctx.roundRect(h0[0] - ins, h0[1] - ins, dw + 2 * ins, dh + 2 * ins, rad * 1.3);
  ctx.lineWidth = 2 * U; ctx.strokeStyle = rgba(ICE, 0.45); ctx.stroke();
  line(ctx, h0[0] + dw * 0.15, h0[1] - ins * 2.2, h1[0] - dw * 0.15, h0[1] - ins * 2.2);
  glow(ctx, U, 2.2, WARM, 0.8, 6);
}

/** Your helmet visor / glasses rim at the corners. In the last beat it
 *  glows cyan as the HUD comes alive, a scan line sweeps, then it fades. */
function drawVisor(ctx, t, U) {
  const live = seg(t, 7700, 8300) * (1 - seg(t, 8800, 9600));
  const a = (0.24 + 0.5 * live) * (1 - seg(t, 9000, 9700));
  if (a <= 0) return;
  const col = [Math.round(222 - 110 * live), Math.round(248 - 30 * live), 255];
  ctx.beginPath(); ctx.ellipse(500, 505, 655, 610, 0, 0, TAU);
  glow(ctx, U, 2.2, col, a, 8);
  ctx.beginPath(); ctx.ellipse(500, 505, 600, 560, 0, Math.PI * 1.12, Math.PI * 1.3);
  ctx.lineWidth = 2 * U; ctx.strokeStyle = rgba(ICE, 0.2 * (1 - seg(t, 9000, 9700))); ctx.stroke();
  const sq = seg(t, 7850, 8400);
  if (sq > 0 && sq < 1) {
    const y = 60 + 880 * eOut(sq);
    const gr = ctx.createLinearGradient(80, 0, 920, 0);
    gr.addColorStop(0, rgba(CYAN, 0)); gr.addColorStop(0.5, rgba(CYAN, 0.5 * (1 - sq))); gr.addColorStop(1, rgba(CYAN, 0));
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
  ctx.globalAlpha = seg(t, 0, 450) * alpha;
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
