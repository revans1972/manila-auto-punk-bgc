// Street trees and plants (card m23): FOUR varieties, all instanced, all with leaf-card foliage and soft wind sway.
//   broad   - rain-tree: curved tapering trunk, three limbs, 3 tiers of leaf clumps (each clump = 3 crossed alpha cards)
//   palm    - coconut palm: curved ringed trunk, 13 drooping fronds (alpha leaflet strips), nut cluster
//   slim    - slim ornamental (bottlebrush / fishtail style): thin trunk, narrow column of small clumps
//   planter - flowering shrub (bougainvillea style) in a rounded concrete planter
// MATERIALS: bark = rough wood, light grey-brown noise tinted per vertex; leaves = matte leaf texture (alpha-tested cards),
// planter = painted concrete. LIGHT: sun from the day cycle (cool fill at night via registerTint treeGain, faint emissive so
// they never go black). CAMERA: judged from the spawn street at 2 m height, 50 deg lens, 8-60 m away, and from the drive camera.
// Every number sits in SETTINGS.trees. One material, one texture atlas, one draw call per variety per 100 m cell.
import * as T from '../vendor/three.module.min.js';
import { SETTINGS } from './settings.js';
import { mulberry32 } from './geom.js';
import { registerTint, registerLight, onTick, state as dayState } from './daycycle.js';
import { weather } from './weather.js';
import { addHard } from './world.js';

const TS = SETTINGS.trees, TC = SETTINGS.tiles.treeCell;
const CELL = { leaf: [0, 0], frond: [1, 0], bark: [0, 1], bloom: [1, 1] };   // atlas cells (2 x 2)

// ---------------- texture atlas: leaf clump | palm frond | bark | flowering shrub ----------------
let atlas = null;
export function treeAtlas() {
  if (atlas) return atlas;
  const S = 256, c = document.createElement('canvas'); c.width = c.height = S * 2; const x = c.getContext('2d'), rng = mulberry32(2323);
  const cellClip = (cx, cy) => { x.save(); x.beginPath(); x.rect(cx * S, cy * S, S, S); x.clip(); x.translate(cx * S, cy * S); };
  const leaf = (px, py, len, wid, ang, col) => {   // one pointed leaf with a lighter midrib
    x.save(); x.translate(px, py); x.rotate(ang); x.fillStyle = col; x.beginPath(); x.moveTo(0, 0);
    x.quadraticCurveTo(len * 0.45, -wid, len, 0); x.quadraticCurveTo(len * 0.45, wid, 0, 0); x.fill();
    x.strokeStyle = 'rgba(210,235,150,0.35)'; x.lineWidth = 1; x.beginPath(); x.moveTo(len * 0.05, 0); x.lineTo(len * 0.9, 0); x.stroke(); x.restore();
  };
  const shade = (base, k) => `rgb(${Math.round(base[0] * k)},${Math.round(base[1] * k)},${Math.round(base[2] * k)})`;
  // leaf clump: ~70 leaves in a roundish spray with ragged edge, dark inside, bright at the rim
  cellClip(0, 0);
  for (let k = 0; k < 150; k++) {
    const a = rng() * Math.PI * 2, r = Math.sqrt(rng()) * 100, px = 128 + Math.cos(a) * r * 0.4, py = 128 + Math.sin(a) * r * 0.4;
    const out = r / 100, ang = a + (rng() - 0.5) * 0.9, len = 26 + rng() * 22;
    leaf(px, py, len, 5 + rng() * 4, ang, shade([70 + rng() * 55, 142 - rng() * 28, 48 + rng() * 14], 0.5 + 0.7 * out * (0.7 + 0.5 * rng())));   // look2c: leaf hue varies (yellow-green to blue-green), so a crown is never one plastic green
  }
  x.restore();
  // palm frond: vertical, midrib up the middle, drooping leaflet pairs, shorter towards the tip
  cellClip(1, 0);
  x.lineCap = 'round';
  for (let k = 0; k < 30; k++) {
    const y = 246 - k * 7.8, f = k / 29, len = 62 * Math.sin(Math.PI * (0.1 + 0.85 * (1 - f * 0.75))) ** 0.9 + 6;
    for (const sd of [-1, 1]) {
      x.strokeStyle = shade([86, 168, 54], 0.72 + 0.4 * rng()); x.lineWidth = 5.5 - 2 * f;
      x.beginPath(); x.moveTo(128, y); x.quadraticCurveTo(128 + sd * len * 0.6, y - 8 - 8 * (len / 62), 128 + sd * len, y + 10 * (len / 62) - 12 * f); x.stroke();
    }
  }
  x.strokeStyle = 'rgb(150,170,70)'; x.lineWidth = 4; x.beginPath(); x.moveTo(128, 256); x.lineTo(128, 6); x.stroke();
  x.restore();
  // bark: opaque, light grey with vertical fissures + faint rings (tinted brown by vertex colour)
  cellClip(0, 1); x.fillStyle = 'rgb(205,200,192)'; x.fillRect(0, 0, S, S);
  for (let k = 0; k < 90; k++) { const px = rng() * S, w = 1 + rng() * 3, v = 120 + rng() * 80; x.fillStyle = `rgb(${v},${v - 6},${v - 14})`; x.fillRect(px, 0, w, S); }
  for (let k = 0; k < 14; k++) { x.fillStyle = 'rgba(70,60,50,0.28)'; x.fillRect(0, k * 18 + rng() * 6, S, 3); }
  x.restore();
  // flowering shrub: dense small leaves plus magenta-pink bracts, alpha ragged edge
  cellClip(1, 1);
  for (let k = 0; k < 130; k++) { const a = rng() * 6.28, r = Math.sqrt(rng()) * 100; leaf(128 + Math.cos(a) * r, 128 + Math.sin(a) * r, 22 + rng() * 14, 5 + rng() * 3, a + (rng() - 0.5) * 1.2, shade([62, 128, 52], 0.55 + 0.7 * rng())); }
  for (let k = 0; k < 70; k++) {
    const a = rng() * 6.28, r = Math.sqrt(rng()) * 96, px = 128 + Math.cos(a) * r, py = 128 + Math.sin(a) * r, p = rng();
    x.fillStyle = p < 0.7 ? `rgb(${225 + rng() * 25},${40 + rng() * 40},${130 + rng() * 40})` : `rgb(250,${190 + rng() * 40},${210 + rng() * 30})`;
    x.beginPath(); x.ellipse(px, py, 5 + rng() * 4, 4 + rng() * 3, rng() * 3, 0, 6.29); x.fill();
  }
  x.restore();
  const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 4; t.flipY = false; atlas = t; return t;
}

// ---------------- geometry builder (positions, normals, colour, uv, sway weights) ----------------
class B {
  constructor() { this.p = []; this.n = []; this.c = []; this.uv = []; this.s = []; this.i = []; }
  vert(x, y, z, nx, ny, nz, col, u, v, trunkW, flutW) { this.p.push(x, y, z); this.n.push(nx, ny, nz); this.c.push(col[0], col[1], col[2]); this.uv.push(u, v); this.s.push(trunkW, flutW); return this.p.length / 3 - 1; }
  geo() {
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(this.p, 3)); g.setAttribute('normal', new T.Float32BufferAttribute(this.n, 3));
    g.setAttribute('color', new T.Float32BufferAttribute(this.c, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('aSway', new T.Float32BufferAttribute(this.s, 2)); g.setIndex(this.i); return g;
  }
  // tapered curved tube; pts = [[x,y,z]...], radii per point; bark atlas cell; shade(i) brightness; rings = ring-band darkening
  tube(pts, radii, col, seg = 7, bendW = 1, rings = 0) {
    const [cu, cv] = CELL.bark, base = this.p.length / 3, up = new T.Vector3(0, 1, 0), V = a => new T.Vector3(a[0], a[1], a[2]);
    let len = 0;
    for (let k = 0; k < pts.length; k++) {
      const a = V(pts[Math.max(0, k - 1)]), b = V(pts[Math.min(pts.length - 1, k + 1)]), t = b.clone().sub(a).normalize();
      if (k) len += V(pts[k]).distanceTo(V(pts[k - 1]));
      const ref = Math.abs(t.dot(up)) > 0.95 ? new T.Vector3(1, 0, 0) : up, u = new T.Vector3().crossVectors(ref, t).normalize(), w = new T.Vector3().crossVectors(t, u).normalize();
      const ring = rings ? (0.82 + 0.18 * (Math.floor(len * rings) % 2)) : 1;
      for (let s = 0; s <= seg; s++) {
        const an = s / seg * Math.PI * 2, cx = Math.cos(an), cy = Math.sin(an), nx = u.x * cx + w.x * cy, ny = u.y * cx + w.y * cy, nz = u.z * cx + w.z * cy, r = radii[k];
        const sh = (0.85 + 0.15 * cy) * ring, y = pts[k][1];
        this.vert(pts[k][0] + nx * r, y + ny * r, pts[k][2] + nz * r, nx, ny, nz, [col[0] * sh, col[1] * sh, col[2] * sh], (cu + 0.02 + 0.96 * s / seg / 2 * 2 * 0.5) / 2, (cv + (len * 0.3 % 1) * 0.9 + 0.02) / 2, bendW, 0);
      }
    }
    for (let k = 0; k < pts.length - 1; k++) for (let s = 0; s < seg; s++) { const a = base + k * (seg + 1) + s, b = a + seg + 1; this.i.push(a, b, a + 1, a + 1, b, b + 1); }
  }
  // one alpha card: centre, 'right' and 'up' half-vectors (world-local), atlas cell, colour, normal (soft, away from crown), sway weights
  card(c, r, u, cell, col, nrm, trunkW, flutW, flipU = false) {
    const base = this.p.length / 3, [cu, cv] = cell, e = 0.012;
    const q = [[-1, -1, 0, 0], [1, -1, 1, 0], [1, 1, 1, 1], [-1, 1, 0, 1]];
    for (const [sx, sy, uu, vv] of q) {
      const U = flipU ? 1 - uu : uu;
      this.vert(c[0] + r[0] * sx + u[0] * sy, c[1] + r[1] * sx + u[1] * sy, c[2] + r[2] * sx + u[2] * sy, nrm[0], nrm[1], nrm[2], col, (cu + e + (1 - 2 * e) * U) / 2, (cv + e + (1 - 2 * e) * (1 - vv)) / 2, trunkW, flutW);
    }
    this.i.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  // a clump of `n` crossed cards around centre `c`, size w x h, spread outwards from `from` for soft normals
  clump(c, w, h, n, cell, col, rng, from, trunkW, flutW, tilt = 0.35) {
    const dir = new T.Vector3(c[0] - from[0], c[1] - from[1], c[2] - from[2]).normalize();
    const nrm = [dir.x * 0.8, dir.y * 0.8 + 0.5, dir.z * 0.8];
    const a0 = rng() * Math.PI;
    for (let k = 0; k < n; k++) {
      const a = a0 + k * Math.PI / n, ca = Math.cos(a), sa = Math.sin(a), tl = (rng() - 0.5) * tilt, ww = w * (0.85 + 0.3 * rng()), hh = h * (0.85 + 0.3 * rng());
      const sh = 0.8 + 0.3 * rng(), cc = [col[0] * sh, col[1] * sh, col[2] * sh];
      this.card(c, [ca * ww / 2, 0, sa * ww / 2], [-sa * Math.sin(tl) * hh / 2, Math.cos(tl) * hh / 2, ca * Math.sin(tl) * hh / 2], cell, cc, nrm, trunkW, flutW, rng() < 0.5);
    }
  }
}
const lerp3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const hexc = h => { const c = new T.Color(h); return [c.r, c.g, c.b]; };

// ---------------- 1. broad-leaf rain tree ----------------
function broadGeo() {
  const R = TS.broad, rng = mulberry32(0xB10AD), b = new B(), bark = hexc(R.bark), leaf = hexc(R.leaf);
  // trunk: gentle S-curve, flared foot, tapering
  const trunk = [[0, 0, 0], [0.05, 0.45, 0.02], [0.02, 1.3, 0.07], [-0.08, 2.2, 0.06], [-0.1, 2.9, 0.02]];
  b.tube(trunk, [0.42, 0.27, 0.2, 0.15, 0.12], bark, 8, 1);
  const tops = [];
  const limbs = [[1.4, 3.9, 0.5], [-1.2, 4.0, -0.7], [0.2, 4.2, -1.3], [-0.3, 4.3, 1.3]];
  for (const l of limbs) { b.tube([[-0.1, 2.7, 0.02], [l[0] * 0.45, 3.2 + (l[1] - 3.2) * 0.4, l[2] * 0.45], l], [0.11, 0.075, 0.04], lerp3(bark, [1, 1, 1], 0.12), 5, 1); tops.push(l); }
  const from = [0, 3.4, 0];
  const tiers = R.tiers;   // [y, radius, count, size]
  tiers.forEach(([y, rad, n, sz], ti) => {
    for (let k = 0; k < n; k++) {
      const a = k / n * Math.PI * 2 + ti * 0.7 + rng() * 0.5, rr = rad * (0.55 + 0.5 * rng());
      const c = [Math.cos(a) * rr - 0.1, y + (rng() - 0.5) * 0.5 - (rr / rad) * 0.25 * (ti ? 0.5 : 1), Math.sin(a) * rr];
      const dark = 0.62 + 0.14 * ti + 0.2 * rng();   // lower tiers darker (shaded underside)
      b.clump(c, sz * (0.9 + 0.3 * rng()), sz * 0.8, 3, CELL.leaf, [leaf[0] * dark, leaf[1] * dark, leaf[2] * dark], rng, from, 1, 1);
    }
  });
  return b.geo();
}

// ---------------- 2. coconut palm ----------------
function palmGeo() {
  const M = TS.palm, rng = mulberry32(0xFA1A), b = new B(), bark = hexc(M.bark), frond = hexc(M.frond);
  const pts = [], radii = [], n = 8;
  for (let i = 0; i < n; i++) { const t = i / (n - 1); pts.push([Math.pow(t, 2) * M.lean, t * M.height, Math.sin(t * 2.4) * 0.15]); radii.push(0.26 - 0.13 * t + (i === 0 ? 0.06 : 0)); }
  b.tube(pts, radii, bark, 7, 1, 2.2);   // ring bands every ~0.45 m
  const top = pts[n - 1];
  for (let i = 0; i < 4; i++) { const a = i * 1.7 + 0.3; b.clump([top[0] + Math.cos(a) * 0.25, top[1] - 0.3, top[2] + Math.sin(a) * 0.25], 0.2, 0.2, 1, CELL.bark, hexc(M.nut), rng, [top[0], top[1] - 1, top[2]], 1, 0); }   // nut cluster (small cards)
  for (let i = 0; i < M.fronds; i++) {   // each frond: a strip bent along an arc, drooping at the tip (4 segments)
    const a = i / M.fronds * Math.PI * 2 + rng() * 0.3, L = M.frondLength * (0.8 + 0.4 * rng()), lift = 0.4 + rng() * 0.9, hw = M.frondWidth * (0.45 + 0.1 * rng());
    const old = i % 3 === 0 ? 1 : 0;   // every third frond hangs lower (older)
    const segs = 5, base = b.p.length / 3, ca = Math.cos(a), sa = Math.sin(a), dark = 0.8 + 0.25 * rng();
    for (let s = 0; s <= segs; s++) {
      const t = s / segs, fwd = L * t, y = lift * Math.sin(t * Math.PI * 0.55) * 1.3 - (1.1 + old * 0.9) * t * t * 1.3, w = hw * Math.pow(Math.sin(Math.PI * (0.12 + 0.88 * t)), 0.55);
      const cx = top[0] + ca * fwd, cz = top[2] + sa * fwd, cy = top[1] - 0.05 + y, sx = -sa * w, sz = ca * w, col = [frond[0] * dark * (0.8 + 0.3 * t), frond[1] * dark * (0.8 + 0.3 * t), frond[2] * dark * (0.8 + 0.3 * t)];
      const nx = 0.3 * ca, ny = 0.9, nz = 0.3 * sa, fl = 0.2 + 0.8 * t;
      b.vert(cx - sx, cy, cz - sz, nx, ny, nz, col, (CELL.frond[0] + 0.02 + 0.96 * 0) / 2, (CELL.frond[1] + 0.99 - t * 0.98) / 2, 1, fl);
      b.vert(cx + sx, cy, cz + sz, nx, ny, nz, col, (CELL.frond[0] + 0.98) / 2, (CELL.frond[1] + 0.99 - t * 0.98) / 2, 1, fl);
    }
    for (let s = 0; s < segs; s++) { const k = base + s * 2; b.i.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
  }
  return b.geo();
}

// ---------------- 3. slim ornamental (narrow columnar tree) ----------------
function slimGeo() {
  const R = TS.slim, rng = mulberry32(0x511A), b = new B(), bark = hexc(R.bark), leaf = hexc(R.leaf);
  b.tube([[0, 0, 0], [0.04, 1.2, 0.03], [-0.03, 2.8, 0.0], [0.02, 4.5, -0.04], [0, R.height, 0]], [0.17, 0.12, 0.09, 0.06, 0.025], bark, 6, 1);
  const n = R.clumps;
  for (let k = 0; k < n; k++) {
    const t = k / (n - 1), y = 1.7 + t * (R.height - 2.0), prof = Math.sin(Math.PI * (0.18 + 0.82 * Math.pow(t, 0.8))) ** 0.8, rad = R.radius * prof;   // narrow spindle, widest low-mid
    for (let j = 0; j < 2; j++) {
      const a = rng() * Math.PI * 2, rr = rad * (0.3 + 0.7 * rng()), dark = 0.62 + 0.4 * t * (0.7 + 0.5 * rng());
      b.clump([Math.cos(a) * rr, y + (rng() - 0.5) * 0.3, Math.sin(a) * rr], R.size * (1.1 - 0.35 * t), R.size * 1.05, 3, CELL.leaf, [leaf[0] * dark, leaf[1] * dark, leaf[2] * dark], rng, [0, y - 0.5, 0], 1, 1);
    }
  }
  return b.geo();
}

// ---------------- 4. planter shrub ----------------
function planterGeo() {
  const R = TS.planter, rng = mulberry32(0x9A17), b = new B(), con = hexc(R.concrete), leaf = hexc(R.leaf);
  // painted-concrete bowl: tapered 8-sided tube, lip ring, dark soil disc
  b.tube([[0, 0.0, 0], [0, 0.05, 0], [0, 0.5, 0], [0, 0.56, 0], [0, 0.62, 0]], [0.34, 0.4, 0.5, 0.55, 0.5], con, 10, 0.05);
  const base = b.p.length / 3, soil = hexc(R.soil);
  b.vert(0, 0.56, 0, 0, 1, 0, soil, 0.25, 0.75, 0, 0);
  for (let s = 0; s <= 10; s++) { const a = s / 10 * Math.PI * 2; b.vert(Math.cos(a) * 0.5, 0.56, Math.sin(a) * 0.5, 0, 1, 0, soil, 0.25, 0.75, 0, 0); }
  for (let s = 0; s < 10; s++) b.i.push(base, base + 1 + s + 1, base + 1 + s);
  for (let k = 0; k < R.clumps; k++) {   // fountain of crossed bloom cards, higher towards the middle
    const a = rng() * Math.PI * 2, rr = Math.sqrt(rng()) * R.spread, h = R.height * (1 - 0.55 * rr / R.spread) * (0.75 + 0.35 * rng());
    b.clump([Math.cos(a) * rr, 0.6 + h * 0.5, Math.sin(a) * rr], R.size, h, 2, CELL.bloom, [leaf[0] * (0.8 + 0.3 * rng()), leaf[1] * (0.8 + 0.3 * rng()), leaf[2] * (0.8 + 0.3 * rng())], rng, [0, 0.2, 0], 0.5, 1, 0.5);
  }
  return b.geo();
}

// ---------------- 5. lawn-edge bush (m37): low mound of leaf cards with flowering clumps; no bowl, sits straight in the grass ----------------
function bushGeo() {
  const R = TS.bush, rng = mulberry32(0xB05B), b = new B(), leaf = hexc(R.leaf);
  for (let k = 0; k < R.clumps; k++) {
    const a = rng() * Math.PI * 2, rr = Math.sqrt(rng()) * R.spread, h = R.height * (1 - 0.6 * rr / R.spread) * (0.75 + 0.35 * rng()), flower = rng() < R.flowerShare;
    const dk = 0.7 + 0.5 * rng(), c = flower ? [1, 0.95, 0.95] : [leaf[0] * dk, leaf[1] * dk, leaf[2] * dk];
    b.clump([Math.cos(a) * rr, 0.05 + h * 0.5, Math.sin(a) * rr], R.size, h, 2, flower ? CELL.bloom : CELL.leaf, c, rng, [0, -0.2, 0], 0.4, 1, 0.5);
  }
  return b.geo();
}

export const KINDS = ['broad', 'palm', 'slim', 'planter', 'bush'];
const BUILD = { broad: broadGeo, palm: palmGeo, slim: slimGeo, planter: planterGeo, bush: bushGeo };

// ---------------- material: one for all four, wind in the vertex shader ----------------
let material = null;
const wind = { value: 0 }, clock = { value: 0 }, sunU = { value: new T.Vector4(0, 1, 0, 0) };
function treeMaterial() {
  if (material) return material;
  const m = new T.MeshStandardMaterial({ map: treeAtlas(), vertexColors: true, alphaTest: 0.5, side: T.DoubleSide, roughness: 0.88, metalness: 0 });
  registerTint(m, 0xffffff, SETTINGS.night.treeGain); m.emissive.set(SETTINGS.colours.treeDark); registerLight(m, 0.18);
  m.onBeforeCompile = sh => {
    // look2c LIGHT THROUGH LEAVES: a leaf has thin tissue, so when the sun is BEHIND it (camera looks toward the sun) it glows yellow-green; sun side face-on stays as lit.
    // Strength follows the sun height (uSun.w), is broken up by a per-leaf noise so it is not a smooth sheet, and is added as emission (no extra light, no extra pass).
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec4 uSun;')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        {
          vec3 Vv = normalize( vViewPosition ), Ls = normalize( ( viewMatrix * vec4( uSun.xyz, 0.0 ) ).xyz );
          float tn = 0.55 + 0.45 * fract( sin( dot( floor( vMapUv * 90.0 ), vec2( 12.9898, 78.233 ) ) ) * 43758.5453 );
          float glow = clamp( dot( normalize( -vViewPosition ), Ls ), 0.0, 1.0 );   // camera looks toward the sun
          totalEmissiveRadiance += diffuseColor.rgb * vec3( 1.6, 1.5, 0.55 ) * uSun.w * pow( glow, 2.2 ) * tn * 1.1;
        }`);
    sh.uniforms.uTime = clock; sh.uniforms.uWind = wind; sh.uniforms.uSun = sunU;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 aSway;\nuniform float uTime;\nuniform float uWind;\nuniform vec4 uSun;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
      {
        // m37: two-tone crowns and trunks. sun side warm and bright, shade side cool and dark; fades out at night (uSun.w = sun strength)
        vec3 wn = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * objectNormal);
        float lit = smoothstep(${TS.twoTone.lo.toFixed(2)}, ${TS.twoTone.hi.toFixed(2)}, dot(wn, uSun.xyz) * 0.5 + 0.5);
        vec3 tone = mix(vec3(${TS.twoTone.shade.join(',')}), vec3(${TS.twoTone.sun.join(',')}), lit);
        vColor.rgb *= mix(vec3(1.0), tone, uSun.w);
        vec3 ip = vec3(instanceMatrix[3][0], 0.0, instanceMatrix[3][2]);
        float ph = ip.x * 0.23 + ip.z * 0.31;
        float gust = 0.55 + 0.45 * sin(uTime * 0.37 + ph * 0.5);                       // slow gusts, different per tree
        float h = max(position.y, 0.0);
        float sw = sin(uTime * 1.25 + ph) + 0.45 * sin(uTime * 2.3 + ph * 1.9);
        float amp = (${TS.sway.bend.toFixed(4)} + ${TS.sway.windGain.toFixed(3)} * uWind) * gust;
        transformed.x += sw * amp * h * h * aSway.x * 0.35;                             // whole-tree bend, more at the top
        transformed.z += cos(uTime * 1.05 + ph * 1.3) * amp * h * h * aSway.x * 0.2;
        float fl = (${TS.sway.flutter.toFixed(4)} + ${TS.sway.windGain.toFixed(3)} * 0.5 * uWind) * aSway.y;
        transformed.x += sin(uTime * 3.1 + position.y * 2.7 + position.z * 3.3 + ph) * fl;   // leaf flutter
        transformed.y += sin(uTime * 2.7 + position.x * 3.1 + ph * 2.0) * fl * 0.6;
        transformed.z += cos(uTime * 2.9 + position.x * 2.3 + position.y * 2.1 + ph) * fl;
      }`);
  };
  onTick(() => { clock.value = performance.now() / 1000; sunU.value.set(dayState.sunDir.x, dayState.sunDir.y, dayState.sunDir.z, Math.min(1, Math.max(0, dayState.sunDir.y * 3))); wind.value = Math.min(1.5, (weather.wet || 0) * 1.2); });
  material = m; return m;
}

// ---------------- planting: matrices + kind -> per-kind, per-100 m cell InstancedMesh with per-instance tint ----------------
// items: [{ m: Matrix4, kind }]. Scale/rotation come from the matrix; here every instance also gets a random tint and,
// for planters, a normalised scale (a planter must not grow to avenue-tree size).
export function plantTrees(scene, items) {
  const mat = treeMaterial(), geos = {}, cells = new Map(), P = new T.Vector3(), Q = new T.Quaternion(), Sc = new T.Vector3(), M4 = new T.Matrix4(), col = new T.Color();
  for (const it of items) {
    it.m.decompose(P, Q, Sc); if (it.kind !== 'planter' && it.kind !== 'bush') addHard(P.x, -P.z, it.kind === 'palm' ? 0.3 : 0.4, 'tree');   // trunk is solid, the crown is not
    const h = Math.abs(Math.sin(P.x * 12.9898 + P.z * 78.233) * 43758.5453) % 1, h2 = Math.abs(Math.sin(P.x * 4.1 + P.z * 9.7) * 24634.6345) % 1;
    const sc = TS.scale[it.kind], base = Math.min(1.6, (Sc.x + Sc.z) / 2);
    const s = it.kind === 'planter' || it.kind === 'bush' ? sc * (0.9 + 0.3 * h) : sc * base * (0.85 + 0.3 * h), sy = s * (0.88 + 0.28 * h2);
    Q.setFromAxisAngle(new T.Vector3(0, 1, 0), h * 6.283 + h2);
    if (TS.lean[it.kind]) { const la = TS.lean[it.kind] * (0.3 + 0.7 * h2), ph = h * 12.57; Q.multiply(new T.Quaternion().setFromAxisAngle(new T.Vector3(Math.cos(ph), 0, Math.sin(ph)), la)); }   // m37: trunks lean a few degrees, each its own way
    M4.compose(P, Q, Sc.set(s, sy, s));
    const T0 = TS.tint[it.kind], jit = TS.tintJitter;   // tint: base multiplier + random lightness/hue shift per instance
    col.setRGB(T0[0] * (1 + (h - 0.5) * jit * 1.4 + (h2 - 0.5) * jit * 0.6), T0[1] * (1 + (h2 - 0.5) * jit * 1.2), T0[2] * (1 + (h - 0.5) * -jit * 1.6));
    const key = it.kind + '|' + Math.floor(P.x / TC) + '|' + Math.floor(P.z / TC);
    let l = cells.get(key); if (!l) cells.set(key, l = []); l.push([M4.clone(), col.clone()]);
  }
  let meshes = 0;
  for (const [key, list] of cells) {
    const kind = key.split('|')[0], geo = geos[kind] || (geos[kind] = BUILD[kind]());
    const im = new T.InstancedMesh(geo, mat, list.length); im.name = 'tree-' + kind;
    list.forEach(([mx, c], i) => { im.setMatrixAt(i, mx); im.setColorAt(i, c); });
    im.instanceMatrix.needsUpdate = true; im.instanceColor.needsUpdate = true; im.computeBoundingSphere();
    im.boundingSphere.radius += 3;   // sway + crown reach
    scene.add(im); meshes++;
  }
  const tris = Object.fromEntries(Object.entries(geos).map(([k, g]) => [k, g.index.count / 3]));
  console.log(`[trees] ${items.length} plants in ${meshes} meshes; triangles per plant`, JSON.stringify(tris));
  return { meshes, tris };
}
