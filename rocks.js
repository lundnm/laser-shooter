// Laser Shooter r8 "Rock and light": the solid, sunlit 3D rocks and chunks.
//
// Small software renderer, no library and no WebGL. Each rock is a displaced
// sphere baked once into an octahedral map (height + normal + albedo). Every
// frame each visible pixel marches a ray to that surface and is shaded by ONE
// fixed sun, so craters roll through the light while the rock tumbles.
// A rock is redrawn only when it has turned by STEP (~0.9 deg, under half a
// pixel), so most frames reuse its last picture; chunks share one small atlas.
//
//   const f = createRockField();
//   f.bake(ms)                         bake more shapes for at most ~ms; true when done
//   f.begin(dpr)
//   const it = f.rock(kind, seed, angle, r)    r = radius in CSS px
//   const it = f.chunk(kind, seed, angle, r, heat)
//   f.commit()                         rasterize + upload
//   f.draw(ctx, it, x, y, alpha)       opaque: shadow is black, i.e. see-through on glass
//
// The light family is lime (hue ~70-85), never red and never ice-white.

export const ROCK_KINDS = 6;           // 0 = the intro's held rock, 1-5 = the run
export const CHUNK_KINDS = 5;
export const SUN = norm3([0.76, -0.54, 0.36]);   // screen space: right, up (y is down), toward the eye

const N = 128;                         // octahedral map size

function norm3(v) { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; }
function hash(a, b = 0) {
  let h = Math.imul(a | 0, 374761393) ^ Math.imul((b | 0) + 77, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
function hash3(x, y, z, s) {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 2147483647) ^ Math.imul(s, 1597334677);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
/** 3D value noise, -1..1. */
function noise(x, y, z, s) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  let u = x - xi, v = y - yi, w = z - zi;
  u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v); w = w * w * (3 - 2 * w);
  const L = (a, b, t) => a + (b - a) * t;
  const z0 = L(L(hash3(xi, yi, zi, s), hash3(xi + 1, yi, zi, s), u), L(hash3(xi, yi + 1, zi, s), hash3(xi + 1, yi + 1, zi, s), u), v);
  const z1 = L(L(hash3(xi, yi, zi + 1, s), hash3(xi + 1, yi, zi + 1, s), u), L(hash3(xi, yi + 1, zi + 1, s), hash3(xi + 1, yi + 1, zi + 1, s), u), v);
  return L(z0, z1, w) * 2 - 1;
}
/** Evenly scattered unit vector i of n, jittered. */
function dirOf(i, n, seed) {
  const z = 1 - (2 * (i + 0.5)) / n, a = i * 2.39996 + hash(seed, i) * 1.1, r = Math.sqrt(1 - z * z);
  return norm3([Math.cos(a) * r + (hash(seed, i + 50) - 0.5) * 0.35, Math.sin(a) * r + (hash(seed, i + 90) - 0.5) * 0.35, z + (hash(seed, i + 130) - 0.5) * 0.35]);
}

// ---------------------------------------------------------------- the shapes
/** Height + albedo function of a rock kind. */
function rockFn(kind) {
  const s = 11 + kind * 37;
  const stretch = [
    [1.0, 0.86, 0.80], [1.12, 0.80, 0.84], [0.96, 0.92, 0.88], [1.22, 0.76, 0.78], [0.94, 1.02, 0.80], [1.08, 0.94, 0.74],
  ][kind % 6];
  const facets = [];                   // big chipped planes: the angular silhouette
  const nf = 9 + Math.floor(hash(s, 1) * 4);
  for (let i = 0; i < nf; i++) facets.push([...dirOf(i, nf, s), 0.80 + 0.22 * hash(s, 200 + i)]);
  const craters = [];                  // one hero crater, a few middling, some pocks
  const nc = 13;
  for (let i = 0; i < nc; i++) {
    const a = i === 0 ? 0.56 : i < 4 ? 0.30 + 0.12 * hash(s, 300 + i) : 0.12 + 0.10 * hash(s, 300 + i);
    craters.push([...dirOf((i * 5) % nc, nc, s + 5), a, i === 0 ? 0.17 : a * 0.36]);
  }
  return (d, out) => {
    let h = 1 / Math.hypot(d[0] / stretch[0], d[1] / stretch[1], d[2] / stretch[2]);
    h *= 1 + 0.13 * noise(d[0] * 1.5 + 7, d[1] * 1.5, d[2] * 1.5, s) + 0.06 * noise(d[0] * 3.1, d[1] * 3.1 + 5, d[2] * 3.1, s + 1);
    for (const f of facets) {
      const c = f[0] * d[0] + f[1] * d[1] + f[2] * d[2];
      if (c > 0.3) { const p = f[3] / c; if (p < h) h = p * 0.75 + h * 0.25; }
    }
    const n3 = noise(d[0] * 6.5, d[1] * 6.5, d[2] * 6.5 + 3, s + 2), n4 = noise(d[0] * 14, d[1] * 14, d[2] * 14, s + 3);
    h += 0.022 * n3 + 0.010 * n4;
    let alb = 0.86 + 0.16 * noise(d[0] * 2.4, d[1] * 2.4 + 9, d[2] * 2.4, s + 4) + 0.10 * n4;
    for (const c of craters) {
      const cs = c[0] * d[0] + c[1] * d[1] + c[2] * d[2];
      if (cs < 0.55) continue;
      const t = Math.acos(cs > 1 ? 1 : cs) / c[3];
      if (t > 1.7) continue;
      if (t < 1) { const b = 1 - t * t; h -= c[4] * Math.min(1, b * 1.5); alb -= 0.16 * b; }
      const e = (t - 1.03) / 0.17;
      const rim = Math.exp(-e * e);
      h += c[4] * 0.30 * rim; alb += 0.22 * rim;
    }
    out[0] = h; out[1] = alb;
  };
}
/** A fractured chunk: a random convex solid with flat broken faces, kept as
 *  its planes [nx, ny, nz, distance, albedo] and drawn exactly (no march). */
function chunkShape(kind) {
  const s = 900 + kind * 53, n = 8 + (kind % 3), planes = [];
  for (let i = 0; i < n; i++) planes.push([...dirOf(i, n, s), 0.58 + 0.42 * hash(s, 400 + i), 0.82 + 0.3 * hash(s, 500 + i)]);
  let sum = 0, hmax = 0; const M = 400;               // farthest surface point; mean support width
  const pts = [];
  for (let q = 0; q < M; q++) {
    const d = dirOf(q, M, 3); let h = 1.5;
    for (const f of planes) { const c = f[0] * d[0] + f[1] * d[1] + f[2] * d[2]; if (c > 0.05) h = Math.min(h, f[3] / c); }
    pts.push([d[0] * h, d[1] * h, d[2] * h]); hmax = Math.max(hmax, h);
  }
  for (let q = 0; q < 40; q++) { const d = dirOf(q, 40, 5); let m = 0; for (const p of pts) m = Math.max(m, p[0] * d[0] + p[1] * d[1] + p[2] * d[2]); sum += m; }
  const sc = 40 / sum;
  for (const f of planes) f[3] *= sc;
  return { planes, hmax: hmax * sc * 1.04 };
}

const sgn = (x) => (x < 0 ? -1 : 1);
function octDir(u, v) {                // u,v in -1..1
  const z = 1 - Math.abs(u) - Math.abs(v);
  if (z < 0) { const u0 = u; u = (1 - Math.abs(v)) * sgn(u0); v = (1 - Math.abs(u0)) * sgn(v); }
  return norm3([u, v, z]);
}
/** Bakes row by row, so a slow device can spread it over many frames. */
function* bakeShape(fn, n, detail) {
  const H = new Float32Array(n * n), P = new Float32Array(n * n * 3), S = new Float32Array(n * n * 4);
  const out = [0, 0];
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const d = octDir(((i + 0.5) / n) * 2 - 1, ((j + 0.5) / n) * 2 - 1), k = j * n + i;
      fn(d, out);
      H[k] = out[0]; S[k * 4 + 3] = out[1];
      P[k * 3] = d[0]; P[k * 3 + 1] = d[1]; P[k * 3 + 2] = d[2];
    }
    if ((j & 7) === 7) yield;
  }
  // Normalise so the mean silhouette width over all views is 2 (radius 1).
  let sum = 0; const M = 60;
  for (let q = 0; q < M; q++) {
    const d = dirOf(q, M, 3); let mx = 0;
    for (let k = 0; k < n * n; k += 3) { const e = H[k] * (P[k * 3] * d[0] + P[k * 3 + 1] * d[1] + P[k * 3 + 2] * d[2]); if (e > mx) mx = e; }
    sum += mx;
  }
  yield;
  const sc = M / sum; let hmax = 0;
  for (let k = 0; k < n * n; k++) { H[k] *= sc; if (H[k] > hmax) hmax = H[k]; }
  // Normals from neighbouring surface points, with octahedral wrap-around.
  const at = (i, j) => {
    if (i < 0) { i = -1 - i; j = n - 1 - j; } else if (i >= n) { i = 2 * n - 1 - i; j = n - 1 - j; }
    if (j < 0) { j = -1 - j; i = n - 1 - i; } else if (j >= n) { j = 2 * n - 1 - j; i = n - 1 - i; }
    return j * n + i;
  };
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const a = at(i + 1, j), b = at(i - 1, j), c = at(i, j + 1), e = at(i, j - 1), k = j * n + i;
      const x1 = P[a * 3] * H[a] - P[b * 3] * H[b], y1 = P[a * 3 + 1] * H[a] - P[b * 3 + 1] * H[b], z1 = P[a * 3 + 2] * H[a] - P[b * 3 + 2] * H[b];
      const x2 = P[c * 3] * H[c] - P[e * 3] * H[e], y2 = P[c * 3 + 1] * H[c] - P[e * 3 + 1] * H[e], z2 = P[c * 3 + 2] * H[c] - P[e * 3 + 2] * H[e];
      let v = norm3([y1 * z2 - z1 * y2, z1 * x2 - x1 * z2, x1 * y2 - y1 * x2]);
      const dx = P[k * 3], dy = P[k * 3 + 1], dz = P[k * 3 + 2];
      if (v[0] * dx + v[1] * dy + v[2] * dz < 0) v = [-v[0], -v[1], -v[2]];
      // Exaggerate relief: the rock is only ~48 px across.
      v = norm3([v[0] * detail - dx * (detail - 1), v[1] * detail - dy * (detail - 1), v[2] * detail - dz * (detail - 1)]);
      S[k * 4] = v[0]; S[k * 4 + 1] = v[1]; S[k * 4 + 2] = v[2];
    }
    if ((j & 15) === 15) yield;
  }
  return { n, H, S, hmax };
}

// -------------------------------------------------------------- the light ramp
const RAMP = (() => {
  const stops = [[0, 0, 0, 0], [0.10, 20, 25, 5], [0.26, 98, 116, 30], [0.46, 184, 212, 82], [0.70, 228, 250, 134], [1, 252, 255, 214]];
  const o = new Uint8Array(256 * 3);
  for (let i = 0; i < 256; i++) {
    const v = i / 255; let k = 1; while (k < stops.length - 1 && stops[k][0] < v) k++;
    const a = stops[k - 1], b = stops[k], t = (v - a[0]) / (b[0] - a[0]);
    for (let c = 0; c < 3; c++) o[i * 3 + c] = a[c + 1] + (b[c + 1] - a[c + 1]) * t;
  }
  return o;
})();
const RIM = [212, 255, 118];

// --------------------------------------------------------------- orientation
/** Rotation by `ang` about the unit axis (row-major 3x3). */
function rot([x, y, z], ang) {
  const c = Math.cos(ang), s = Math.sin(ang), t = 1 - c;
  return [t * x * x + c, t * x * y - s * z, t * x * z + s * y, t * x * y + s * z, t * y * y + c, t * y * z - s * x, t * x * z - s * y, t * y * z + s * x, t * z * z + c];
}
function mul(a, b) {
  const o = new Array(9);
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) o[r * 3 + c] = a[r * 3] * b[c] + a[r * 3 + 1] * b[3 + c] + a[r * 3 + 2] * b[6 + c];
  return o;
}
/** Tumble: a fixed start pose per seed, then a turn about an axis lying mostly
 *  in the view plane, so features cross the face instead of a flat spin. */
function tumble(seed, ang) {
  const q = hash(seed, 1) * Math.PI * 2, az = (hash(seed, 2) - 0.5) * 0.7, k = Math.sqrt(1 - az * az);
  const pose = rot(dirOf(Math.floor(hash(seed, 3) * 40), 40, seed), hash(seed, 4) * Math.PI * 2);
  return mul(rot([Math.cos(q) * k, Math.sin(q) * k, az], ang), pose);
}

// ------------------------------------------------------------------ the field
export function createRockField(doc = document) {
  const shapes = { rock: [], chunk: Array.from({ length: CHUNK_KINDS }, (_, i) => chunkShape(i)) };
  const queue = [];
  for (let i = 0; i < ROCK_KINDS; i++) queue.push(['rock', i, bakeShape(rockFn(i), N, 1.35)]);
  function stepBake(job) {
    const r = job[2].next();
    if (r.done) { shapes[job[0]][job[1]] = r.value; queue.splice(queue.indexOf(job), 1); }
  }
  function bake(ms = 3) {
    const t0 = performance.now(); let steps = 0;
    // The step cap keeps this finite under a frozen test clock.
    while (queue.length && steps++ < 40 && performance.now() - t0 < ms) stepBake(queue[0]);
    return !queue.length;
  }
  function shape(type, kind) {         // needed right now: finish that one
    while (!shapes[type][kind]) stepBake(queue.find((q) => q[0] === type && q[1] === kind));
    return shapes[type][kind];
  }

  const A = 512, STEP = 0.015;         // chunk atlas side, px; rock redraw step, rad
  const canvas = (w) => {
    const cv = doc.createElement('canvas'); cv.width = cv.height = w;
    const cx = cv.getContext('2d', { willReadFrequently: true }), img = cx.createImageData(w, w);
    return { cv, cx, img, px: img.data, A: w };
  };
  let atlas = null;
  let items = [], sx = 0, sy = 0, rowH = 0, scale = 1.5, q = 1, tick = 0;
  const slots = [];                    // one cached picture per rock in view
  let ema = 0, lastMs = 0, commits = 0;

  function begin(dpr) {
    items = []; sx = sy = rowH = 0; tick++;
    scale = Math.max(dpr, Math.min(2, dpr * 1.6)) * q;     // supersampled at 1x for clean edges
  }
  function rock(kind, seed, ang, r) {
    const sh = shape('rock', kind), k = r * scale, w = Math.ceil(k * sh.hmax * 2) + 4, qa = Math.round(ang / STEP);
    const key = `${kind}/${seed}/${qa}/${k.toFixed(2)}`;
    let it = slots.find((s) => s.key === key) || slots.find((s) => s.seed === seed && s.tick !== tick) || slots.find((s) => s.tick < tick - 1);
    if (!it) { it = { rock: true }; slots.push(it); }
    it.tick = tick;
    if (it.key === key) return it;
    if (!it.page || it.page.A < w) it.page = canvas(Math.max(w, 96));
    Object.assign(it, { key, seed, sh, m: tumble(seed, qa * STEP), k, w, x: 0, y: 0, heat: 0, scale });
    items.push(it);
    return it;
  }
  function chunk(kind, seed, ang, r, heat) {
    const sh = shape('chunk', kind), k = r * scale, w = Math.ceil(k * sh.hmax * 2) + 4;
    if (!atlas) atlas = canvas(A);
    if (sx + w > A) { sx = 0; sy += rowH; rowH = 0; }
    if (w > A || sy + w > A) return null;                  // atlas full: never with the 3-rock cap
    const it = { page: atlas, sh, m: tumble(seed, ang), k, w, x: sx, y: sy, heat, rock: false, scale };
    sx += w + 2; if (w + 2 > rowH) rowH = w + 2;
    items.push(it);
    return it;
  }
  const GRIT = Float32Array.from({ length: 256 }, (_, i) => hash(i, 321));
  /** A convex chunk: per pixel, the nearest front plane; one colour per face. */
  function rasterChunk(it) {
    const { sh, m, k, w, heat } = it, { px, A } = it.page, c = w / 2, inv = 1 / k, F = [], B = [];
    for (const [ox, oy, oz, d, alb] of sh.planes) {
      const nx = m[0] * ox + m[1] * oy + m[2] * oz, ny = m[3] * ox + m[4] * oy + m[5] * oz, nz = m[6] * ox + m[7] * oy + m[8] * oz;
      if (Math.abs(nz) < 1e-3) continue;
      if (nz < 0) { B.push(-nx / nz, -ny / nz, d / nz); continue; }
      const ndl = nx * SUN[0] + ny * SUN[1] + nz * SUN[2];
      let v = ndl > 0 ? Math.pow(ndl, 0.72) * alb * 1.25 + 0.06 : 0.12; if (v > 1) v = 1;
      const c3 = ((v * 255) | 0) * 3, e = heat * (1.25 - 0.5 * v) * alb;
      F.push(-nx / nz, -ny / nz, d / nz, RAMP[c3] + 255 * e, RAMP[c3 + 1] + 214 * e * (0.55 + 0.45 * heat), RAMP[c3 + 2] + 130 * e * heat);
    }
    const nf = F.length, nb = B.length;
    for (let j = 0; j < w; j++) {
      let o = ((it.y + j) * A + it.x) * 4;
      const y = (j + 0.5 - c) * inv;
      for (let i = 0; i < w; i++, o += 4) {
        const x = (i + 0.5 - c) * inv;
        let z = 9, z2 = 9, f = 0, zb = -9;
        for (let q = 0; q < nf; q += 6) { const t = F[q] * x + F[q + 1] * y + F[q + 2]; if (t < z) { z2 = z; z = t; f = q; } else if (t < z2) z2 = t; }
        for (let q = 0; q < nb; q += 3) { const t = B[q] * x + B[q + 1] * y + B[q + 2]; if (t > zb) zb = t; }
        if (z <= zb) continue;                             // the band was cleared to transparent
        const g = 0.70 + 0.24 * GRIT[((i >> 1) * 7 + (j >> 1) * 31) & 255] + 0.30 * GRIT[(i * 13 + j * 57) & 255], lip = z2 - z < 0.09 ? 26 : 0;   // grit; bright broken edges
        px[o] = F[f + 3] * g + lip; px[o + 1] = F[f + 4] * g + lip; px[o + 2] = F[f + 5] * g + lip * 0.5; px[o + 3] = 255;
      }
    }
    edge(it);
  }
  let prevZ = new Float32Array(0);
  function raster(it) {
    const { sh, m, k, w } = it, { px, A } = it.page, { n, H, S, hmax } = sh, hn = n / 2;
    const [m0, m1, m2, m3, m4, m5, m6, m7, m8] = m;
    const c = w / 2, inv = 1 / k, hm2 = hmax * hmax, L = SUN;
    // Sun and view in object space (so stored normals need no rotation).
    const lx = m0 * L[0] + m3 * L[1] + m6 * L[2], ly = m1 * L[0] + m4 * L[1] + m7 * L[2], lz = m2 * L[0] + m5 * L[1] + m8 * L[2];
    const shadows = q === 1;
    const look = (x, y, z) => {
      const s = 1 / (Math.abs(x) + Math.abs(y) + Math.abs(z));
      let u = x * s, v = y * s;
      if (z < 0) { const u0 = u; u = (1 - (v < 0 ? -v : v)) * (u0 < 0 ? -1 : 1); v = (1 - (u0 < 0 ? -u0 : u0)) * (v < 0 ? -1 : 1); }
      let i = ((u + 1) * hn) | 0, j = ((v + 1) * hn) | 0;
      if (i >= n) i = n - 1; if (j >= n) j = n - 1;
      return j * n + i;
    };
    if (prevZ.length < w) prevZ = new Float32Array(w + 32);
    prevZ.fill(9);                                         // start each ray just above the row before's surface
    for (let j = 0; j < w; j++) {
      let o = ((it.y + j) * A + it.x) * 4;
      const y = (j + 0.5 - c) * inv;
      for (let i = 0; i < w; i++, o += 4) {
        const x = (i + 0.5 - c) * inv, r2 = x * x + y * y;
        if (r2 > hm2) { px[o] = px[o + 1] = px[o + 2] = px[o + 3] = 0; continue; }
        const ax = m0 * x + m3 * y, ay = m1 * x + m4 * y, az = m2 * x + m5 * y;
        let z = Math.min(Math.sqrt(hm2 - r2), prevZ[i] + 0.16), hit = -1, gap = 9;
        // Newton steps along the ray (exact for a sphere, so 2-4 are enough);
        // a step that lands too deep is halved back.
        let up = z, tooDeep = 0;
        for (let s = 0; s < 20; s++) {
          const X = ax + m6 * z, Y = ay + m7 * z, Z = az + m8 * z;
          const e = look(X, Y, Z), d = Math.sqrt(r2 + z * z), g = d - H[e];
          if (g < 0.016) {
            if (g < -0.045 && tooDeep < 3) { tooDeep++; z = (z + up) / 2; continue; }
            hit = e; break;
          }
          if (g < gap) gap = g;
          up = z;
          const st = (g * 0.92 * d) / (z > 0.42 ? z : 0.42);
          z -= st > 0.3 ? 0.3 : st + 0.004;
          if (z < -0.5) break;
        }
        if (hit < 0) {
          prevZ[i] = 9;                                    // just off the edge: anti-aliased rim
          const a = 1 - gap * k;
          if (a > 0) { px[o] = RIM[0]; px[o + 1] = RIM[1]; px[o + 2] = RIM[2]; px[o + 3] = a * 150; } else px[o] = px[o + 1] = px[o + 2] = px[o + 3] = 0;
          continue;
        }
        prevZ[i] = z;
        const h4 = hit * 4;
        let ndl = S[h4] * lx + S[h4 + 1] * ly + S[h4 + 2] * lz;
        if (ndl > 0 && shadows) {                          // crater walls throw real shadows
          const X = ax + m6 * z, Y = ay + m7 * z, Z = az + m8 * z;
          for (let s = 0.10; s < 0.5; s *= 1.9) {
            const a = X + lx * s, b = Y + ly * s, d = Z + lz * s;
            const over = H[look(a, b, d)] - Math.sqrt(a * a + b * b + d * d);
            if (over > 0.012) { ndl *= over > 0.05 ? 0.12 : 1 - (over - 0.012) * 23; break; }
          }
        }
        let v = ndl > 0 ? Math.pow(ndl, 0.72) * S[h4 + 3] * 1.3 : 0;
        // Rim light around the whole silhouette, strongest toward the sun.
        const dd = Math.sqrt(r2 + z * z), f = 1 - z / dd;
        let rim = f > 0.45 ? (f - 0.45) / 0.55 : 0;
        if (rim > 1) rim = 1;
        const side = dd > 0 ? (x * L[0] + y * L[1]) / dd : 0;
        rim = rim * rim * (0.62 + 0.38 * side);
        if (v > 1) v = 1;
        const c3 = ((v * 255) | 0) * 3;
        let R = RAMP[c3] + RIM[0] * rim, G = RAMP[c3 + 1] + RIM[1] * rim, B = RAMP[c3 + 2] + RIM[2] * rim;
        px[o] = R; px[o + 1] = G; px[o + 2] = B; px[o + 3] = 255;
      }
    }
    edge(it);
  }
  /** Occlusion rim: light the last ~1.5 CSS px of the true silhouette, which
   *  fresnel alone misses where the outline is a crater lip or a flat cut. */
  function edge(it) {
    const { x: x0, y: y0, w, k } = it, { px, A } = it.page, d = Math.max(1, Math.round((it.rock ? 1.7 : 1) * it.scale)), c = w / 2;
    for (let j = d; j < w - d; j++) {
      for (let i = d; i < w - d; i++) {
        const o = ((y0 + j) * A + x0 + i) * 4;
        if (px[o + 3] !== 255) continue;
        let e = 0;
        if (px[o + 3 - d * 4] < 200) e++; if (px[o + 3 + d * 4] < 200) e++;
        if (px[o + 3 - d * A * 4] < 200) e++; if (px[o + 3 + d * A * 4] < 200) e++;
        if (!e) continue;
        const X = (i + 0.5 - c) / k, Y = (j + 0.5 - c) / k, side = (X * SUN[0] + Y * SUN[1]) / (Math.hypot(X, Y) || 1);
        const a = (e > 1 ? 1 : 0.8) * (0.66 + 0.34 * side) * (it.rock ? 1 : 0.45);
        px[o] += (RIM[0] + 20 - px[o]) * a; px[o + 1] += (255 - px[o + 1]) * a; px[o + 2] += (RIM[2] + 20 - px[o + 2]) * a;
      }
    }
  }
  function commit() {
    if (!items.length) return;
    const t0 = performance.now();
    if (sx || sy) atlas.px.fill(0, 0, A * Math.min(A, sy + rowH) * 4);
    for (const it of items) {
      if (it.rock) raster(it); else rasterChunk(it);
      if (it.rock) { it.page.cx.clearRect(0, 0, it.page.A, it.page.A); it.page.cx.putImageData(it.page.img, 0, 0, 0, 0, it.w, it.w); }
    }
    if (sx || sy) atlas.cx.putImageData(atlas.img, 0, 0, 0, 0, A, Math.min(A, sy + rowH));
    lastMs = performance.now() - t0;
    ema += (lastMs - ema) * 0.1;
    // Slow device: drop shadows and supersampling, never frames.
    if (q === 1 && ++commits > 60 && ema > 5) { q = 0.66; ema = 0; }
  }
  /** Draws opaque (its black shadow side hides the stars behind it). */
  function draw(ctx, it, x, y, a = 1, grow = 1) {
    if (!it || a <= 0) return;
    const s = (it.w / it.scale) * grow, op = ctx.globalCompositeOperation, ga = ctx.globalAlpha;
    ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = ga * a;
    ctx.drawImage(it.page.cv, it.x, it.y, it.w, it.w, x - s / 2, y - s / 2, s, s);
    ctx.globalAlpha = ga; ctx.globalCompositeOperation = op;
  }
  /** Is the CSS-px offset (dx, dy) from the item's centre on the rock? */
  function covers(it, dx, dy) {
    const i = Math.round(it.w / 2 + dx * it.scale), j = Math.round(it.w / 2 + dy * it.scale);
    return i >= 0 && j >= 0 && i < it.w && j < it.w && it.page.px[((it.y + j) * it.page.A + it.x + i) * 4 + 3] > 200;
  }
  return { bake, begin, rock, chunk, commit, draw, covers, info: () => ({ quality: q, lastMs: +lastMs.toFixed(2), avgMs: +ema.toFixed(2), baked: !queue.length }) };
}
