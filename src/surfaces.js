// Surface textures drawn in code (card t_0ad6b800): small, tiling canvases. No pictures, no downloads.
//   plasterTexture()  RGBA: R = plaster tone (about 0.5 = 1.0 after x2), G = stains / damp, B = rain streaks, A = fine grain (also the bump height)
//   fabricTexture()   awning cloth weave
// Both tile in both directions (noise wraps), so they can be sampled with world coordinates.
import * as T from '../vendor/three.module.min.js';
import { mulberry32 } from './geom.js';

function wrapNoise(w, h, cell, rng) {         // value noise that wraps at the edges
  const gw = Math.ceil(w / cell), gh = Math.ceil(h / cell), g = new Float32Array(gw * gh).map(() => rng());
  const sm = t => t * t * (3 - 2 * t);
  return (x, y) => {
    const fx = x / cell, fy = y / cell, ix = Math.floor(fx), iy = Math.floor(fy), tx = sm(fx - ix), ty = sm(fy - iy);
    const a = g[(iy % gh) * gw + (ix % gw)], b = g[(iy % gh) * gw + ((ix + 1) % gw)], c = g[(((iy + 1) % gh)) * gw + (ix % gw)], d = g[((iy + 1) % gh) * gw + ((ix + 1) % gw)];
    return (a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + d * tx) * ty;
  };
}
function finish(c, srgb) { const t = new T.CanvasTexture(c); t.wrapS = t.wrapT = T.RepeatWrapping; t.anisotropy = 8; t.generateMipmaps = true; t.minFilter = T.LinearMipmapLinearFilter; if (srgb) t.colorSpace = T.SRGBColorSpace; return t; }

let plaster = null;
export function plasterTexture() {
  if (plaster) return plaster;
  const N = 256, rng = mulberry32(0x9A57E4), d = new Uint8Array(N * N * 4);   // raw data (a canvas would premultiply the alpha channel and spoil the other three)
  const n1 = wrapNoise(N, N, 64, rng), n2 = wrapNoise(N, N, 24, rng), n3 = wrapNoise(N, N, 8, rng), n4 = wrapNoise(N, N, 3, rng), st1 = wrapNoise(N, N, 48, rng), st2 = wrapNoise(N, N, 16, rng);
  // rain streaks: vertical runs, each with its own length / strength, wrapped
  const streak = new Float32Array(N * N);
  for (let k = 0; k < 110; k++) {
    const x = Math.floor(rng() * N), y0 = Math.floor(rng() * N), len = 30 + Math.floor(rng() * 140), a = 0.4 + rng() * 0.6, w = rng() < 0.3 ? 2 : 1;
    for (let j = 0; j < len; j++) for (let i = 0; i < w; i++) { const yy = (y0 + j) % N, xx = (x + i) % N, f = Math.pow(1 - j / len, 0.6); streak[yy * N + xx] = Math.max(streak[yy * N + xx], a * f); }
  }
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = (y * N + x) * 4, base = 0.5 + (n1(x, y) - 0.5) * 0.36 + (n2(x, y) - 0.5) * 0.26 + (n3(x, y) - 0.5) * 0.14;
    const stain = Math.max(0, st1(x, y) * 0.7 + st2(x, y) * 0.4 - 0.5) * 2.6, grain = n4(x, y) * 0.6 + n3(x, y) * 0.4 + (rng() - 0.5) * 0.35;
    d[i] = Math.max(0, Math.min(255, base * 255)); d[i + 1] = Math.min(255, stain * 255); d[i + 2] = Math.min(255, streak[y * N + x] * 255); d[i + 3] = Math.max(0, Math.min(255, grain * 255));
  }
  plaster = new T.DataTexture(d, N, N, T.RGBAFormat); plaster.wrapS = plaster.wrapT = T.RepeatWrapping; plaster.magFilter = T.LinearFilter; plaster.minFilter = T.LinearMipmapLinearFilter; plaster.generateMipmaps = true; plaster.anisotropy = 8; plaster.needsUpdate = true; return plaster;
}

let fabric = null;
export function fabricTexture() {
  if (fabric) return fabric;
  const N = 128, c = document.createElement('canvas'); c.width = c.height = N; const g = c.getContext('2d'), rng = mulberry32(0xFAB12C);
  // m30: smooth canvas, no checker. Fine vertical warp ribs (8 px period, soft sine) + a faint weft ripple + gentle slub noise; mean 0.5 so the cloth keeps its own colour. Mipmapped (finish()).
  const im = g.createImageData(N, N), sl = wrapNoise(N, N, 16, rng);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const v = 128 + 12 * Math.sin(x * Math.PI / 4) + 5 * Math.sin(y * Math.PI / 4 + 1) + (sl(x, y) - 0.5) * 18, i = (y * N + x) * 4; im.data[i] = im.data[i + 1] = im.data[i + 2] = v; im.data[i + 3] = 255; }
  g.putImageData(im, 0, 0);
  fabric = finish(c, false); return fabric;
}

/** Photo atlases for the street kit (card t_0ad6b800 step 2): the facade photos in game/tex, packed so one kit material can show them all.
 *  upper: 6 photos, 3 x 2 cells of 512 px. shop: 3 photos, 3 rows of 1024 x 341. Each has a day atlas and a night light atlas. */
export async function loadPhotoAtlases(upper, shop) {
  const img = url => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error('texture ' + url)); i.src = url; });
  const build = async (names, suffix, cols, rows, cw, ch) => {
    const c = document.createElement('canvas'); c.width = cols * cw; c.height = rows * ch; const g = c.getContext('2d'); g.fillStyle = '#000'; g.fillRect(0, 0, c.width, c.height);
    const ims = await Promise.all(names.map(n => img(`tex/${n}${suffix}.jpg`)));
    ims.forEach((im, i) => g.drawImage(im, (i % cols) * cw, Math.floor(i / cols) * ch, cw, ch));
    const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 8; t.generateMipmaps = true; t.minFilter = T.LinearMipmapLinearFilter; t.flipY = true; return t;
  };
  const [ud, ul, sd, sl] = await Promise.all([build(upper, '', 4, 3, 512, 512), build(upper, '_light', 4, 3, 512, 512), build(shop, '', 1, 3, 1024, 341), build(shop, '_light', 1, 3, 1024, 341)]);
  return { upDay: ud, upLight: ul, shDay: sd, shLight: sl };
}
