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
const CELL = { leaf: [0, 0], frond: [1, 0], bark: [0, 1], bloom: [1, 1], sprig: [0, 2], banana: [1, 2], palmbark: [0, 3] };   // atlas cells (2 x 4)
const NX = 2, NY = 4;

// ---------------- texture atlas: leaf clump | palm frond | bark | flowering shrub ----------------
let atlas = null;
export function treeAtlas() {
  if (atlas) return atlas;
  const S = 256, c = document.createElement('canvas'); c.width = S * NX; c.height = S * NY; const x = c.getContext('2d'), rng = mulberry32(2323);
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
  // m51 palm frond: vertical rachis, long tapered leaflets hanging down and forward from both sides (two greens, dry brown tips on some), real gaps between them
  cellClip(1, 0);
  const lf = (px, py, ang, len, wid, col) => { x.save(); x.translate(px, py); x.rotate(ang); x.fillStyle = col; x.beginPath(); x.moveTo(0, 0); x.quadraticCurveTo(len * 0.5, -wid, len, 0.6); x.quadraticCurveTo(len * 0.5, wid * 0.45, 0, 0); x.fill(); x.restore(); };
  for (let k = 0; k < 38; k++) {
    const f = k / 37, y = 250 - f * 236, len = (70 * Math.sin(Math.PI * (0.08 + 0.8 * (1 - f * 0.7))) ** 0.8 + 8) * (0.9 + 0.2 * rng());
    for (const sd of [-1, 1]) {
      const droop = 0.75 + 0.3 * f + (rng() - 0.5) * 0.25, dry = rng() < 0.22 + 0.3 * f, c1 = rng() < 0.5 ? [64, 138, 44] : [96, 168, 56];
      const a0 = sd > 0 ? -(0.35 + droop * 0.45) : Math.PI + (0.35 + droop * 0.45);   // leaflets sweep out and TOWARD the tip (up the strip); the 3-D fold below makes them hang
      x.save(); x.translate(128, y);
      lf(0, 0, a0 - sd * 0.0, len, 5 + 2.4 * (1 - f), shade(c1, 0.7 + 0.45 * rng()));
      if (dry) { x.translate(Math.cos(a0) * len * 0.62, Math.sin(a0) * len * 0.62); lf(0, 0, a0 + sd * 0.12, len * 0.4, 2.2, 'rgb(' + (128 + rng() * 40 | 0) + ',' + (96 + rng() * 20 | 0) + ',40)'); }
      x.restore();
    }
  }
  x.strokeStyle = 'rgb(168,176,86)'; x.lineWidth = 3.2; x.beginPath(); x.moveTo(128, 256); x.lineTo(128, 6); x.stroke();
  x.restore();
  // m51 bark: opaque, mid grey-brown; long wavy VERTICAL FISSURES (dark, branching, offset per strand) between lighter ridges, plus a faint horizontal ring band (palm trunk reads it)
  cellClip(0, 1); x.fillStyle = 'rgb(150,142,130)'; x.fillRect(0, 0, S, S);
  for (let k = 0; k < 34; k++) { const px = rng() * S, w = 5 + rng() * 11, v = 215 + rng() * 40; x.fillStyle = `rgb(${v},${v - 6},${v - 16})`; x.fillRect(px, 0, w, S); }   // ridges
  x.lineCap = 'round';
  for (let k = 0; k < 46; k++) {   // fissures: a wandering dark line top to bottom, broken into 2-3 segments
    let px = rng() * S, y0 = rng() * S, ph = rng() * 6.28; x.strokeStyle = `rgba(${28 + rng() * 22},${22 + rng() * 14},${16 + rng() * 10},${0.55 + rng() * 0.4})`; x.lineWidth = 2 + rng() * 3.4;
    x.beginPath(); x.moveTo(px, y0);
    for (let yy = y0; yy < y0 + 70 + rng() * 120; yy += 6) { px += Math.sin(yy * 0.07 + ph) * 1.4 + (rng() - 0.5) * 1.2; x.lineTo(((px % S) + S) % S, yy); }
    x.stroke();
  }
  for (let k = 0; k < 7; k++) { x.fillStyle = 'rgba(60,50,40,0.22)'; x.fillRect(0, k * 37 + rng() * 8, S, 4); }
  x.restore();
  // m51 flowering plant: dark small leaves + clusters of three papery bracts (bougainvillea): magenta 60%, orange-gold 25%, pale pink 15%; each bract a heart-ish teardrop with a darker vein
  cellClip(1, 1);
  for (let k = 0; k < 70; k++) { const a = rng() * 6.28, r = Math.sqrt(rng()) * 104; leaf(128 + Math.cos(a) * r, 128 + Math.sin(a) * r, 20 + rng() * 14, 5 + rng() * 3, a + (rng() - 0.5) * 1.2, shade([56, 118, 46], 0.5 + 0.6 * rng())); }
  for (let k = 0; k < 64; k++) {
    const a = rng() * 6.28, r = Math.sqrt(rng()) * 98, cx0 = 128 + Math.cos(a) * r, cy0 = 128 + Math.sin(a) * r, p = rng();
    const col = p < 0.6 ? [226 + rng() * 26, 28 + rng() * 40, 112 + rng() * 40] : p < 0.85 ? [250, 128 + rng() * 40, 24 + rng() * 30] : [250, 196 + rng() * 30, 212 + rng() * 24];
    for (let j = 0; j < 3; j++) {
      const ba = j * 2.09 + rng(), bl = 15 + rng() * 8;
      x.save(); x.translate(cx0, cy0); x.rotate(ba); const kk = 0.82 + 0.25 * rng(), gr = x.createLinearGradient(0, 0, bl, 0); gr.addColorStop(0, `rgb(${col[0] * kk * 0.7 | 0},${col[1] * 0.6 | 0},${col[2] * 0.7 | 0})`); gr.addColorStop(1, `rgb(${Math.min(255, col[0] * kk + 18) | 0},${Math.min(255, col[1] + 50) | 0},${Math.min(255, col[2] + 40) | 0})`); x.fillStyle = gr;
      x.beginPath(); x.moveTo(0, 0); x.bezierCurveTo(bl * 0.2, -bl * 1.0, bl * 1.2, -bl * 0.95, bl, 0); x.bezierCurveTo(bl * 1.2, bl * 0.95, bl * 0.2, bl * 1.0, 0, 0); x.fill();
      x.strokeStyle = 'rgba(120,10,60,0.35)'; x.lineWidth = 0.8; x.beginPath(); x.moveTo(1, 0); x.lineTo(bl * 0.9, 0); x.stroke(); x.restore();
    }
  }
  x.restore();
  // m51 acacia (rain tree) sprig: a fan of bipinnate branchlets, each a thin rachis with paired oval leaflets; two greens, a few dry-brown tips; ragged alpha edge
  cellClip(0, 2);
  for (let k = 0; k < 7; k++) {
    const ang = -Math.PI / 2 + (k - 3) * 0.33, L = 112 + rng() * 40, bx = 128 + (k - 4) * 4, by = 252;
    x.save(); x.translate(bx, by); x.rotate(ang);
    x.strokeStyle = 'rgb(74,92,40)'; x.lineWidth = 1.6; x.beginPath(); x.moveTo(0, 0); x.lineTo(L, 0); x.stroke();
    for (let d = 14; d < L; d += 11) {
      const tip = d > L * 0.82 && rng() < 0.4, g = rng() < 0.5 ? [58, 132, 50] : [92, 166, 58], col = tip ? `rgb(${140 + rng() * 30 | 0},${104 + rng() * 20 | 0},48)` : shade(g, 0.62 + 0.5 * rng()), ll = (13 - 5 * d / L) * (0.9 + 0.2 * rng());
      for (const sd of [-1, 1]) { x.save(); x.translate(d, 0); x.rotate(sd * (1.0 + (rng() - 0.5) * 0.25)); x.fillStyle = col; x.beginPath(); x.ellipse(ll * 0.5, 0, ll * 0.5, 2.7, 0, 0, 6.29); x.fill(); x.restore(); }
    }
    x.restore();
  }
  x.restore();
  // m51 banana leaf: ONE broad blade (not feathery): dark-to-light green gradient, parallel lateral veins slanting up from the midrib, a few narrow wind-tears cut from the edge, frayed brown tip
  cellClip(1, 2);
  for (const sd of [-1, 1]) {
    const W = f => 114 * Math.sin(Math.PI * Math.min(1, 0.04 + 0.94 * f)) ** 0.55 + 4, Y = f => 252 - 238 * f;
    const g = x.createLinearGradient(128, 0, 128 + sd * 118, 0); g.addColorStop(0, 'rgb(52,120,38)'); g.addColorStop(0.55, 'rgb(84,160,50)'); g.addColorStop(1, 'rgb(118,176,60)');
    x.fillStyle = g; x.beginPath(); x.moveTo(128, Y(0));
    for (let k = 0; k <= 24; k++) { const f = k / 24; x.lineTo(128 + sd * W(f), Y(f) - 14 * Math.sin(Math.PI * f) * 0.0 - 10 * f); }
    x.lineTo(128, Y(1)); x.closePath(); x.fill();
    x.strokeStyle = 'rgba(30,86,28,0.30)'; x.lineWidth = 1.1;
    for (let k = 0; k < 40; k++) { const f = k / 40; x.beginPath(); x.moveTo(128, Y(f)); x.lineTo(128 + sd * W(f + 0.05) * 0.98, Y(f + 0.05) - 6); x.stroke(); }
    x.globalCompositeOperation = 'destination-out';   // wind tears: narrow slits from the edge in towards the midrib
    for (let k = 0; k < 5; k++) { const f = 0.15 + k * 0.17 + rng() * 0.05; x.lineWidth = 3 + rng() * 2; x.beginPath(); x.moveTo(128 + sd * W(f + 0.05) * 1.02, Y(f + 0.05) - 6); x.lineTo(128 + sd * W(f) * (0.35 + 0.25 * rng()), Y(f) + 2); x.stroke(); }
    x.globalCompositeOperation = 'source-over';
    x.fillStyle = 'rgb(122,98,46)'; for (let k = 0; k < 6; k++) { const f = 0.88 + rng() * 0.1; x.beginPath(); x.ellipse(128 + sd * W(f) * 0.7, Y(f) - 4, 5 + rng() * 6, 2.4, sd * 0.5, 0, 6.29); x.fill(); }
  }
  x.strokeStyle = 'rgb(188,206,104)'; x.lineWidth = 4.2; x.beginPath(); x.moveTo(128, 256); x.lineTo(128, 6); x.stroke();
  x.restore();
  // m51 palm trunk: pale grey-tan with a leaf-scar RING every ~0.2 m (dark thin scar + light raised band) over fine vertical fibres
  cellClip(0, 3); x.fillStyle = 'rgb(176,166,148)'; x.fillRect(0, 0, S, S);
  for (let k = 0; k < 90; k++) { const px = rng() * S, v = 150 + rng() * 60; x.fillStyle = `rgba(${v},${v - 8},${v - 24},0.55)`; x.fillRect(px, 0, 1 + rng() * 2, S); }
  for (let k = 0; k < 14; k++) { const y0 = k * 18.3; x.fillStyle = 'rgba(52,42,32,0.78)'; x.fillRect(0, y0, S, 3.2); x.fillStyle = 'rgba(210,200,180,0.5)'; x.fillRect(0, y0 + 3.2, S, 4); x.fillStyle = 'rgba(90,76,60,0.25)'; x.fillRect(0, y0 + 12, S, 5); }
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
  tube(pts, radii, col, seg = 7, bendW = 1, rings = 0, cell = CELL.bark) {
    const [cu, cv] = cell, base = this.p.length / 3, up = new T.Vector3(0, 1, 0), V = a => new T.Vector3(a[0], a[1], a[2]);
    let len = 0;
    for (let k = 0; k < pts.length; k++) {
      const a = V(pts[Math.max(0, k - 1)]), b = V(pts[Math.min(pts.length - 1, k + 1)]), t = b.clone().sub(a).normalize();
      if (k) len += V(pts[k]).distanceTo(V(pts[k - 1]));
      const ref = Math.abs(t.dot(up)) > 0.95 ? new T.Vector3(1, 0, 0) : up, u = new T.Vector3().crossVectors(ref, t).normalize(), w = new T.Vector3().crossVectors(t, u).normalize();
      const ring = rings ? (0.66 + 0.34 * (Math.floor(len * rings) % 2)) : 1;
      for (let s = 0; s <= seg; s++) {
        const an = s / seg * Math.PI * 2, cx = Math.cos(an), cy = Math.sin(an), nx = u.x * cx + w.x * cy, ny = u.y * cx + w.y * cy, nz = u.z * cx + w.z * cy, r = radii[k];
        const sh = (0.85 + 0.15 * cy) * ring, y = pts[k][1];
        this.vert(pts[k][0] + nx * r, y + ny * r, pts[k][2] + nz * r, nx, ny, nz, [col[0] * sh, col[1] * sh, col[2] * sh], (cu + 0.02 + 0.96 * s / seg) / NX, (cv + ((len * 0.35) % 1) * 0.96 + 0.02) / NY, bendW, 0);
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
      this.vert(c[0] + r[0] * sx + u[0] * sy, c[1] + r[1] * sx + u[1] * sy, c[2] + r[2] * sx + u[2] * sy, nrm[0], nrm[1], nrm[2], col, (cu + e + (1 - 2 * e) * U) / NX, (cv + e + (1 - 2 * e) * (1 - vv)) / NY, trunkW, flutW);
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

// m51 shared: one arched strip (a palm frond or a banana blade) as a V-folded ribbon: rachis/midrib higher than the edges, so it droops like the real thing.
// o = start point, ang = heading in plan, L length, hw max half width, rise/drop = arch (m), segs rows, fold = how much the edges hang below the midrib.
function strip(b, o, ang, L, hw, rise, drop, segs, cell, col, fl, fold, wExp, tipMin = 0) {
  const base = b.p.length / 3, ca = Math.cos(ang), sa = Math.sin(ang), [cu, cv] = cell;
  for (let s = 0; s <= segs; s++) {
    const t = s / segs, fwd = L * t, y = rise * Math.sin(t * Math.PI * 0.55) * 1.3 - drop * t * t * 1.3;
    const w = Math.max(tipMin, hw * Math.pow(Math.sin(Math.PI * (0.1 + 0.8 * (1 - 0.0) * t + (wExp.shift || 0))), wExp.p)), cx = o[0] + ca * fwd, cz = o[2] + sa * fwd, cy = o[1] + y;
    const k = 0.8 + 0.3 * t, c2 = [col[0] * k, col[1] * k, col[2] * k], nx = 0.3 * ca, nz = 0.3 * sa, v = (cv + 0.99 - t * 0.98) / NY;
    b.vert(cx + sa * w, cy - fold * w, cz - ca * w, nx, 0.9, nz, c2, (cu + 0.02) / NX, v, 1, fl * (0.2 + 0.8 * t));
    b.vert(cx, cy, cz, nx, 0.95, nz, c2, (cu + 0.5) / NX, v, 1, fl * (0.2 + 0.8 * t));
    b.vert(cx - sa * w, cy - fold * w, cz + ca * w, nx, 0.9, nz, c2, (cu + 0.98) / NX, v, 1, fl * (0.2 + 0.8 * t));
  }
  for (let s = 0; s < segs; s++) { const k = base + s * 3; b.i.push(k, k + 1, k + 3, k + 1, k + 4, k + 3, k + 1, k + 2, k + 4, k + 2, k + 5, k + 4); }
}
// m51 shared: a small hanging tube (coconut, banana finger) from p0 to p1
function peg(b, p0, p1, r, col, seg = 5) { b.tube([p0, lerp3(p0, p1, 0.5), p1], [r * 0.7, r, r * 0.55], col, seg, 0.5); }
// m51 shared: a bevel-free box (concrete planter, trellis rail), uv from the bark cell so the vertical fissures read as stains
function box(b, cx, cy, cz, hx, hy, hz, col) {
  const F = [[[1, 0, 0], [0, 1, 0], [0, 0, 1]], [[-1, 0, 0], [0, 0, -1], [0, 1, 0]], [[0, 1, 0], [0, 0, 1], [1, 0, 0]], [[0, -1, 0], [1, 0, 0], [0, 0, 1]], [[0, 0, 1], [1, 0, 0], [0, 1, 0]], [[0, 0, -1], [0, 1, 0], [1, 0, 0]]];
  for (const [n, a, c] of F) {   // face normal n, tangents a and c
    const base = b.p.length / 3, h = [hx, hy, hz], e = (v) => v[0] * h[0] + v[1] * h[1] + v[2] * h[2];
    for (const [sa, sc, uu, vv] of [[-1, -1, 0.3, 0.5], [1, -1, 0.34, 0.5], [1, 1, 0.34, 0.4], [-1, 1, 0.3, 0.4]]) {
      const ax = Math.abs(a[0]) * hx + Math.abs(a[1]) * hy + Math.abs(a[2]) * hz, cc = Math.abs(c[0]) * hx + Math.abs(c[1]) * hy + Math.abs(c[2]) * hz, nn = Math.abs(n[0]) * hx + Math.abs(n[1]) * hy + Math.abs(n[2]) * hz;
      b.vert(cx + n[0] * nn + a[0] * ax * sa + c[0] * cc * sc, cy + n[1] * nn + a[1] * ax * sa + c[1] * cc * sc, cz + n[2] * nn + a[2] * ax * sa + c[2] * cc * sc, n[0], n[1], n[2], col, (CELL.bark[0] + uu) / NX, (CELL.bark[1] + vv) / NY, 0, 0);
    }
    b.i.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
}

// ---------------- 1. m51 acacia / rain tree: forked grey-brown trunk, wide FLAT umbrella crown of layered leaflet-sprig cards ----------------
// Material: bark = canvas texture with vertical fissures; leaves = alpha-cut bipinnate sprig cards (two greens, a few dry-brown tips), lit from above by the sun, glow when backlit.
// Camera: judged from the chase cam (2-3 m up, 50 deg) and the free cam 6 m from the trunk at 844x390. The crown is an umbrella 8-9 m wide on a 4.5 m clear trunk.
function broadGeo() {
  const R = TS.broad, rng = mulberry32(0xB10AD), b = new B(), bark = hexc(R.bark), leaf = hexc(R.leaf);
  b.tube([[0, 0, 0], [0.05, 0.5, 0.03], [0, 1.4, 0.05], [-0.04, 2.5, 0.02]], [0.56, 0.38, 0.31, 0.27], bark, 9, 1);   // buttressed foot, short trunk
  const fork = [-0.04, 2.5, 0.02];
  for (let k = 0; k < 3; k++) {   // three primary limbs, each forking into two twigs under the crown
    const a = 0.4 + k * 2.1 + rng() * 0.3, ca = Math.cos(a), sa = Math.sin(a), end = [ca * 1.5, 4.1 + rng() * 0.4, sa * 1.5];
    b.tube([fork, [ca * 0.6, 3.2, sa * 0.6], end], [0.3, 0.2, 0.12], lerp3(bark, [1, 1, 1], 0.08), 6, 1);
    for (const d of [-0.55, 0.55]) { const a2 = a + d, c2 = Math.cos(a2), s2 = Math.sin(a2); b.tube([end, [end[0] + c2 * 1.2, end[1] + 0.3, end[2] + s2 * 1.2], [c2 * 3.5, 4.75 + rng() * 0.3, s2 * 3.5]], [0.13, 0.08, 0.04], bark, 5, 1); }
  }
  // layered crown: [ring radius, height, cards, card size, droop angle at the rim]; upper layer domed, outer ring sags like a real umbrella crown
  const rings = [[0.4, 5.6, 3, 2.8, 0.03], [1.8, 5.5, 6, 2.9, 0.08], [3.1, 5.35, 9, 3.0, 0.16], [1.2, 4.95, 5, 2.8, 0.04], [2.7, 4.85, 9, 3.0, 0.12], [4.2, 4.6, 12, 3.0, 0.3], [2.0, 4.3, 6, 2.7, 0.1], [3.5, 4.1, 9, 2.7, 0.25], [4.8, 3.85, 10, 2.5, 0.5]];   // three flat tiers (top / middle / low), each domed a little, rims sagging; light shows between tiers
  rings.forEach(([rad, y, n, sz, dr], ri) => {
    for (let k = 0; k < n; k++) {
      const a = k / n * Math.PI * 2 + ri * 0.55 + (rng() - 0.5) * 0.4, rr = rad * (0.9 + 0.2 * rng()), rx = Math.cos(a), rz = Math.sin(a), w = sz * (0.85 + 0.3 * rng()), jig = (rng() - 0.5) * 0.7;
      const dx = Math.cos(a + jig), dz = Math.sin(a + jig), tilt = dr + (rng() - 0.5) * 0.25, cy = y + (rng() - 0.5) * 0.35 - dr * 0.4;
      const dark = 0.55 + 0.5 * Math.min(1, Math.max(0, (cy - 3.9) / 1.5)) + 0.2 * rng();   // low cards sit in the crown's own shade
      const nrm = [rx * 0.4, 0.9, rz * 0.4];
      b.card([rx * rr, cy, rz * rr], [-dz * w / 2, 0, dx * w / 2], [dx * Math.cos(tilt) * w / 2, -Math.sin(tilt) * w / 2, dz * Math.cos(tilt) * w / 2], CELL.sprig, [leaf[0] * dark, leaf[1] * dark, leaf[2] * dark], nrm, 1, 1, rng() < 0.5);
    }
  });
  return b.geo();
}

// ---------------- 2. m51 coconut palm: curved RINGED trunk, 17 arched drooping fronds (V-folded leaflet strips), green nut cluster ----------------
// Material: ringed grey-tan trunk (bark canvas + ring bands), fronds = alpha leaflet strip: two greens, dry-brown tips. Judged from chase cam and free cam 6 m away.
function palmGeo() {
  const M = TS.palm, rng = mulberry32(0xFA1A), b = new B(), bark = hexc(M.bark), frond = hexc(M.frond), n = 12, pts = [], radii = [];
  for (let i = 0; i < n; i++) { const t = i / (n - 1); pts.push([Math.pow(t, 2) * M.lean, t * M.height, Math.sin(t * 2.4) * 0.18]); radii.push(0.2 - 0.075 * t + 0.16 * Math.pow(1 - t, 6)); }   // flared foot, slender neck
  b.tube(pts, radii, bark, 6, 1, 0, CELL.palmbark);
  const top = pts[n - 1];
  b.tube([[top[0], top[1] - 0.5, top[2]], [top[0], top[1] - 0.1, top[2]], [top[0], top[1] + 0.25, top[2]]], [0.15, 0.2, 0.11], [frond[0] * 0.55, frond[1] * 0.6, frond[2] * 0.4], 7, 1);   // crown shaft (green boot)
  for (let i = 0; i < 9; i++) { const a = i * 0.7 + 0.2, r0 = 0.17 + (i % 3) * 0.04; peg(b, [top[0] + Math.cos(a) * 0.12, top[1] - 0.1, top[2] + Math.sin(a) * 0.12], [top[0] + Math.cos(a) * r0 * 2.2, top[1] - 0.6 - (i % 2) * 0.14, top[2] + Math.sin(a) * r0 * 2.2], 0.14, hexc(M.nut), 5); }   // nut cluster
  for (let i = 0; i < M.fronds; i++) {
    const a = i / M.fronds * Math.PI * 2 + rng() * 0.3, L = M.frondLength * (0.8 + 0.4 * rng()), lift = 0.5 + rng() * 0.9, old = i % 3 === 0 ? 1 : 0, dark = 0.8 + 0.25 * rng();
    strip(b, [top[0], top[1] + 0.1, top[2]], a, L, M.frondWidth * (0.42 + 0.1 * rng()), lift, 1.1 + old * 0.9, 5, CELL.frond, [frond[0] * dark, frond[1] * dark, frond[2] * dark], 0.3, 0.35 + 0.15 * rng(), { p: 0.55 });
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

// ---------------- 6. m51 banana plant: pale pseudostem, 9 broad arched leaves with wind-torn edges, a hanging bunch with purple bud ----------------
// Material: leaves = alpha blade card with midrib, parallel veins, TORN strips, frayed brown ends; stem = pale green-brown fissured sheath. Height ~3.6 m, judged chase / free cam 6 m.
function bananaGeo() {
  const R = TS.banana, rng = mulberry32(0xBA9A), b = new B(), leaf = hexc(R.leaf), stem = hexc(R.stem);
  const top = [0.1, 2.55, 0.05];
  b.tube([[0, 0, 0], [0.04, 0.9, 0], [0.1, 1.9, 0.04], top], [0.4, 0.31, 0.23, 0.16], stem, 8, 1);
  for (let i = 0; i < R.leaves; i++) {
    const a = i * 2.4 + rng() * 0.3, young = i === 0, L = R.leafLength * (0.85 + 0.3 * rng()) * (young ? 0.8 : 1), dark = 0.78 + 0.3 * rng();
    strip(b, [top[0], top[1] - (young ? 0 : 0.1) - i * 0.04, top[2]], a, L, R.leafWidth * (young ? 0.45 : 0.8 + 0.2 * rng()), young ? 2.4 : 0.9 + rng() * 0.9, young ? 0.2 : 1.5 + rng() * 1.1, 5, CELL.banana, [leaf[0] * dark, leaf[1] * dark, leaf[2] * dark], 0.5, 0.3, { p: 0.6, shift: 0 });
  }
  // bunch: stalk hanging out and down from the crown, two tiers of fingers, purple bud at the end
  const s0 = [top[0], top[1] - 0.2, top[2]], s1 = [0.65, 1.75, 0.35];
  b.tube([s0, [0.35, 2.3, 0.2], s1], [0.04, 0.045, 0.04], [0.5, 0.55, 0.28], 5, 0.4);
  for (let t = 0; t < 2; t++) for (let k = 0; k < 5; k++) { const a = k / 5 * Math.PI * 2 + t * 0.5, y0 = 1.95 - t * 0.17, r = 0.1 + t * 0.02; peg(b, [0.45 + Math.cos(a) * r, y0, 0.25 + Math.sin(a) * r], [0.5 + Math.cos(a) * r * 1.5, y0 - 0.33, 0.28 + Math.sin(a) * r * 1.5], 0.052, [0.62, 0.74, 0.28], 5); }
  b.tube([s1, [0.68, 1.55, 0.37], [0.68, 1.35, 0.37]], [0.05, 0.1, 0.03], [0.34, 0.1, 0.24], 6, 0.4);
  return b.geo();
}

// ---------------- 7. m51 bougainvillea on a trellis fence behind a painted-concrete planter: magenta / orange / pale papery bracts spill over the top and the planter lip ----------------
// Material: concrete (bark canvas stains) + dark green steel trellis; bracts = alpha cards from the bloom cell (60% magenta, 25% orange-gold, 15% pale). Camera as for the trees.
function bougGeo() {
  const R = TS.boug, rng = mulberry32(0xB06A), b = new B(), con = hexc(R.concrete), steel = hexc(R.steel), leaf = hexc(R.leaf), W = R.halfLength;
  box(b, 0, 0.27, 0, W + 0.08, 0.27, 0.38, con); box(b, 0, 0.56, 0, W + 0.13, 0.035, 0.43, lerp3(con, [1, 1, 1], 0.12));
  for (const sx of [-1, 1]) box(b, sx * (W - 0.05), 1.1, -0.2, 0.04, 1.1, 0.04, steel);
  for (const y of [0.8, 1.3, 1.8, 2.15]) box(b, 0, y, -0.2, W, 0.025, 0.025, steel);
  const nrm = [0, 0.8, 0.6];
  const put = (x, y, z, w, h, tx, ty, tz, tint) => { const k = tint * (0.85 + 0.3 * rng()); b.card([x, y, z], [w / 2, 0, 0], [tx, h / 2 + ty, tz], CELL.bloom, [k * (0.95 + 0.1 * rng()), k * (0.9 + 0.12 * rng()), k * (0.9 + 0.12 * rng())], [nrm[0], nrm[1], nrm[2] * Math.sign(z + 0.001 - 0.0)], 0.3, 1, rng() < 0.5); };
  const nX = Math.round(W * 2.6);
  for (let i = 0; i < nX; i++) {
    const x = -W + 0.25 + i * (2 * W - 0.5) / (nX - 1);
    put(x + (rng() - 0.5) * 0.2, 0.95 + rng() * 0.1, 0.0, 1.1, 1.1, 0, 0, 0.04, 1);   // curtain on the fence, front, two rows of square cards (bracts keep their round shape)
    put(x + (rng() - 0.5) * 0.2, 1.65 + rng() * 0.1, 0.0, 1.1, 1.1, 0, 0, 0.04, 0.98);
    put(x + (rng() - 0.5) * 0.2, 1.2 + rng() * 0.3, -0.4, 1.1, 1.1, 0, 0, -0.04, 0.95);   // curtain, back
    put(x + (rng() - 0.5) * 0.15, 1.95, 0.05, 0.95, 0.9, 0, -0.08, 0.3, 1.05);   // spill over the top, front side (card leans over and hangs)
    put(x + (rng() - 0.5) * 0.15, 1.9, -0.45, 0.95, 0.9, 0, -0.08, -0.3, 1.0);
    put(x + (rng() - 0.5) * 0.3, 0.62, 0.42, 0.8, 0.7, 0, 0, 0.2, 0.9);   // skirt over the planter lip
  }
  for (let k = 0; k < 6; k++) b.clump([(rng() - 0.5) * 2 * W, 1.3, -0.2], 0.9, 1.4, 2, CELL.bloom, [leaf[0] * 1.4, leaf[1] * 1.4, leaf[2] * 1.4], rng, [0, 0.4, -0.2], 0.3, 1, 0.3);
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

export const KINDS = ['broad', 'palm', 'slim', 'planter', 'bush', 'banana', 'boug'];
const BUILD = { broad: broadGeo, palm: palmGeo, slim: slimGeo, planter: planterGeo, bush: bushGeo, banana: bananaGeo, boug: bougGeo };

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
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec4 uSun;\nvarying float vWarm;')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        {
          vec3 Vv = normalize( vViewPosition ), Ls = normalize( ( viewMatrix * vec4( uSun.xyz, 0.0 ) ).xyz );
          float tn = 0.55 + 0.45 * fract( sin( dot( floor( vMapUv * 90.0 ), vec2( 12.9898, 78.233 ) ) ) * 43758.5453 );
          float glow = clamp( dot( normalize( -vViewPosition ), Ls ), 0.0, 1.0 );   // camera looks toward the sun
          totalEmissiveRadiance += diffuseColor.rgb * vec3( 0.62, 0.34, 0.12 ) * vWarm * 0.7;   // m51 lamp-warm light on undersides at night
          totalEmissiveRadiance += diffuseColor.rgb * vec3( 1.6, 1.5, 0.55 ) * uSun.w * pow( glow, 2.2 ) * tn * 1.1;
        }`);
    sh.uniforms.uTime = clock; sh.uniforms.uWind = wind; sh.uniforms.uSun = sunU;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying float vWarm;\nattribute vec2 aSway;\nuniform float uTime;\nuniform float uWind;\nuniform vec4 uSun;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
      {
        // m37: two-tone crowns and trunks. sun side warm and bright, shade side cool and dark; fades out at night (uSun.w = sun strength)
        vec3 wn = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * objectNormal);
        float lit = smoothstep(${TS.twoTone.lo.toFixed(2)}, ${TS.twoTone.hi.toFixed(2)}, dot(wn, uSun.xyz) * 0.5 + 0.5);
        vec3 tone = mix(vec3(${TS.twoTone.shade.join(',')}), vec3(${TS.twoTone.sun.join(',')}), lit);
        vColor.rgb *= mix(vec3(1.0), tone, uSun.w);
        // m51 night: street-lamp warm light reaches the UNDERSIDE of crowns and low plants (sodium-amber, strongest low, none by day)
        vWarm = (1.0 - uSun.w) * clamp(1.0 - position.y / 5.5, 0.0, 1.0) * clamp(0.55 - wn.y * 0.5, 0.0, 1.0);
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
    it.m.decompose(P, Q, Sc); if (it.kind !== 'planter' && it.kind !== 'bush' && it.kind !== 'boug') addHard(P.x, -P.z, it.kind === 'palm' ? 0.3 : 0.4, 'tree');   // trunk is solid, the crown is not
    const h = Math.abs(Math.sin(P.x * 12.9898 + P.z * 78.233) * 43758.5453) % 1, h2 = Math.abs(Math.sin(P.x * 4.1 + P.z * 9.7) * 24634.6345) % 1;
    const sc = TS.scale[it.kind], base = Math.min(1.6, (Sc.x + Sc.z) / 2);
    const s = it.kind === 'planter' || it.kind === 'bush' || it.kind === 'boug' ? sc * (0.9 + 0.3 * h) : sc * base * (0.85 + 0.3 * h), sy = s * (0.88 + 0.28 * h2);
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
