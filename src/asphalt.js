// Asphalt surface textures made in code (card wet).  Everything tiles and is drawn on a canvas or computed:
//   detail  (3 m tile)  : R fine grain, G paving slabs, B ground grain           (colour; value/2, 128 = neutral)
//   normal  (3 m tile)  : RG grain slope (128 = flat)                           (normal map)
//   patch   (32 m tile) : R patch repairs + cracks (tone), G puddle mask noise, B roughness variation
import * as T from '../vendor/three.module.min.js';
import { SETTINGS } from './settings.js';

export function rngOf(seed) { let s = seed >>> 0; return () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
export function valueNoise(n, size, rnd) { // periodic bilinear value noise on size x size
  const g = new Float32Array(n * n); for (let i = 0; i < g.length; i++) g[i] = rnd();
  const out = new Float32Array(size * size), s = n / size;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const fx = x * s, fy = y * s, ix = Math.floor(fx), iy = Math.floor(fy); let u = fx - ix, v = fy - iy;
    u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v);
    const a = g[(iy % n) * n + ix % n], b = g[(iy % n) * n + (ix + 1) % n], c = g[((iy + 1) % n) * n + ix % n], d = g[((iy + 1) % n) * n + (ix + 1) % n];
    out[y * size + x] = (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
  }
  return out;
}
const tile = (data, S, srgb = false) => {
  const t = new T.DataTexture(data, S, S, T.RGBAFormat); t.wrapS = t.wrapT = T.RepeatWrapping; t.generateMipmaps = true;
  t.minFilter = T.LinearMipmapLinearFilter; t.magFilter = T.LinearFilter; t.anisotropy = 8; t.colorSpace = T.NoColorSpace; t.needsUpdate = true; return t;
};

export function detailTexture() {
  const S = 512, rnd = rngOf(7), d = new Uint8Array(S * S * 4);
  const n1 = valueNoise(128, S, rnd), n2 = valueNoise(32, S, rnd), n3 = valueNoise(64, S, rnd);
  const tone = []; for (let i = 0; i < 16; i++) tone.push(0.93 + rnd() * 0.14);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const o = (y * S + x) * 4, sx = x % 128, sy = y % 128;
    const asph = 1 + (rnd() - 0.5) * 0.26 + (n1[y * S + x] - 0.5) * 0.3 + (n2[y * S + x] - 0.5) * 0.14;
    const grout = (sx < 3 || sy < 3) ? 0.62 : (sx < 5 || sy < 5) ? 0.86 : 1;
    const slab = grout * tone[((y >> 7) << 2) + (x >> 7)] * (1 + (rnd() - 0.5) * 0.06);
    const gr = 1 + (n3[y * S + x] - 0.5) * 0.5 + (rnd() - 0.5) * 0.2;
    d[o] = Math.min(255, asph * 128); d[o + 1] = Math.min(255, slab * 128); d[o + 2] = Math.min(255, gr * 128); d[o + 3] = 255;
  }
  return tile(d, S);
}

export function normalTexture() { // grain: stones in tar. Height = pebbles + fine noise; stored as slope
  const S = 512, rnd = rngOf(23), h = new Float32Array(S * S), d = new Uint8Array(S * S * 4);
  const nA = valueNoise(256, S, rnd), nB = valueNoise(64, S, rnd);
  for (let i = 0; i < h.length; i++) h[i] = nA[i] * 0.6 + nB[i] * 0.25 + rnd() * 0.4;
  for (let i = 0; i < 2600; i++) { // pebbles: small domes
    const cx = (rnd() * S) | 0, cy = (rnd() * S) | 0, r = 2 + rnd() * 3.5, a = 0.5 + rnd() * 0.8;
    for (let y = -5; y <= 5; y++) for (let x = -5; x <= 5; x++) { const q = Math.hypot(x, y); if (q < r) h[(((cy + y + S) % S) * S) + ((cx + x + S) % S)] += a * (1 - q / r); }
  }
  const K = SETTINGS.road.grainSlope * 0.6;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const o = (y * S + x) * 4, xl = h[y * S + (x + S - 1) % S], xr = h[y * S + (x + 1) % S], yu = h[((y + S - 1) % S) * S + x], yd = h[((y + 1) % S) * S + x];
    const gx = Math.max(-1, Math.min(1, (xr - xl) * K)), gy = Math.max(-1, Math.min(1, (yd - yu) * K));
    d[o] = 128 + gx * 127; d[o + 1] = 128 + gy * 127; d[o + 2] = 255; d[o + 3] = 255;
  }
  return tile(d, S);
}

export function patchTexture() { // repair patches, cracks (canvas), puddle-mask noise, roughness variation
  const S = 512, c = document.createElement('canvas'); c.width = c.height = S; const x = c.getContext('2d', { willReadFrequently: true }), rnd = rngOf(11);
  x.fillStyle = 'rgb(128,128,128)'; x.fillRect(0, 0, S, S);
  for (let i = 0; i < 9; i++) { // patch repairs: a slightly different tone with a darker seam
    const w = 24 + rnd() * 90, h = 16 + rnd() * 50, px = rnd() * (S - w), py = rnd() * (S - h);
    x.fillStyle = rnd() < 0.5 ? 'rgb(112,112,112)' : 'rgb(146,146,146)'; x.fillRect(px, py, w, h);
    x.strokeStyle = 'rgb(118,118,118)'; x.lineWidth = 1.2; x.strokeRect(px, py, w, h);
  }
  x.lineCap = 'round';
  for (let i = 0; i < 9; i++) { // cracks: a few short random walks (hairlines, not a web: Rod read the old ones as strange lines on the road)
    let px = rnd() * S, py = rnd() * S, a = rnd() * 6.28; x.strokeStyle = `rgb(${104 + (rnd() * 8 | 0)},104,104)`; x.lineWidth = 0.8 + rnd() * 0.5; x.beginPath(); x.moveTo(px, py);
    const n = 6 + (rnd() * 10 | 0); for (let k = 0; k < n; k++) { a += (rnd() - 0.5) * 1.2; px = Math.max(1, Math.min(S - 2, px + Math.cos(a) * (6 + rnd() * 12))); py = Math.max(1, Math.min(S - 2, py + Math.sin(a) * (6 + rnd() * 12))); x.lineTo(px, py); }
    x.stroke();
  }
  // look2c: asphalt that is lived in. tar-sealed crack lines (dark, wider, a bright rim of fresh bitumen is NOT drawn: it stays matt), long cracks along the lane, small alligator-crack clusters,
  // pothole-edge patches with a crisp saw-cut seam. Tone values are the same 0..255 scale (128 = clean asphalt); the normal slope of this map is also read as a bump in ground.js.
  const walk = (px, py, a0, n, step, jit, lw, tone) => { x.strokeStyle = `rgb(${tone},${tone},${tone})`; x.lineWidth = lw; x.beginPath(); x.moveTo(px, py); let a = a0;
    for (let k = 0; k < n; k++) { a += (rnd() - 0.5) * jit; px += Math.cos(a) * step * (0.6 + rnd() * 0.8); py += Math.sin(a) * step * (0.6 + rnd() * 0.8); px = (px + S) % S; py = (py + S) % S; x.lineTo(px, py); } x.stroke(); };
  for (let i = 0; i < 7; i++) walk(rnd() * S, rnd() * S, (rnd() < 0.5 ? 0 : Math.PI / 2) + (rnd() - 0.5) * 0.5, 30 + (rnd() * 25 | 0), 9, 0.5, 2.2 + rnd() * 1.4, 84 + (rnd() * 12 | 0));   // long sealed cracks, mostly along / across the lanes
  for (let i = 0; i < 6; i++) { const cx = rnd() * S, cy = rnd() * S;   // alligator clusters: a small web of short cracks
    for (let k = 0; k < 14; k++) walk(cx + (rnd() - 0.5) * 34, cy + (rnd() - 0.5) * 34, rnd() * 6.28, 3, 5, 1.6, 0.9, 96 + (rnd() * 10 | 0)); }
  for (let i = 0; i < 5; i++) { const w = 18 + rnd() * 40, h = 10 + rnd() * 26, px = rnd() * (S - w), py = rnd() * (S - h);   // saw-cut patches: a darker, smoother fill with a sharp seam
    x.fillStyle = 'rgb(104,104,106)'; x.fillRect(px, py, w, h); x.strokeStyle = 'rgb(70,70,72)'; x.lineWidth = 1.8; x.strokeRect(px, py, w, h); }
  const src = x.getImageData(0, 0, S, S).data, d = new Uint8Array(S * S * 4);
  const p1 = valueNoise(6, S, rnd), p2 = valueNoise(14, S, rnd), p3 = valueNoise(40, S, rnd);
  for (let i = 0; i < S * S; i++) {
    const o = i * 4, tone = src[o];
    const pud = Math.max(0, Math.min(1, (p1[i] * 0.55 + p2[i] * 0.3 + p3[i] * 0.15 - 0.5) * 1.6 + 0.5));
    d[o] = tone; d[o + 1] = pud * 255; d[o + 2] = Math.max(0, Math.min(255, 128 + (tone - 128) * 1.6 + (p3[i] - 0.5) * 60)); d[o + 3] = 255;
  }
  return tile(d, S);
}
