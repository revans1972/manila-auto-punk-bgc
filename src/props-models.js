// Street prop models (card m12): smooth, bevelled geometry built in code. Every number comes from SETTINGS.props.
// Each builder returns plain BufferGeometry (position, normal, optional per-vertex colour) ready to be instanced.
import * as T from '../vendor/three.module.min.js';
import { SETTINGS } from './settings.js';
import { mulberry32 } from './geom.js';

const P = SETTINGS.props;

// ---------- helpers ----------
export function paint(g, hex, shade) {                 // give every vertex one colour (optional per-vertex brightness fn)
  const n = g.attributes.position.count, c = new Float32Array(n * 3), col = new T.Color(hex);
  for (let i = 0; i < n; i++) {
    const k = shade ? shade(g.attributes.position.getY(i), i) : 1;
    c[i * 3] = col.r * k; c[i * 3 + 1] = col.g * k; c[i * 3 + 2] = col.b * k;
  }
  g.setAttribute('color', new T.BufferAttribute(c, 3)); return g;
}
export function mergeColoured(parts) {                 // merge keeping vertex colours (+ uv when every part has them)
  const gs = parts.map(g => g.index ? g.toNonIndexed() : g);
  const useUV = gs.every(g => g.attributes.uv);
  let n = 0; for (const g of gs) n += g.attributes.position.count;
  const Pp = new Float32Array(n * 3), N = new Float32Array(n * 3), C = new Float32Array(n * 3), U = useUV ? new Float32Array(n * 2) : null;
  let o = 0;
  for (const g of gs) {
    const p = g.attributes.position, nn = g.attributes.normal, c = g.attributes.color, u = g.attributes.uv;
    for (let i = 0; i < p.count; i++, o++) {
      Pp[o * 3] = p.getX(i); Pp[o * 3 + 1] = p.getY(i); Pp[o * 3 + 2] = p.getZ(i);
      if (nn) { N[o * 3] = nn.getX(i); N[o * 3 + 1] = nn.getY(i); N[o * 3 + 2] = nn.getZ(i); }
      if (c) { C[o * 3] = c.getX(i); C[o * 3 + 1] = c.getY(i); C[o * 3 + 2] = c.getZ(i); } else { C[o * 3] = C[o * 3 + 1] = C[o * 3 + 2] = 1; }
      if (U && u) { U[o * 2] = u.getX(i); U[o * 2 + 1] = u.getY(i); }
    }
  }
  const out = new T.BufferGeometry();
  out.setAttribute('position', new T.BufferAttribute(Pp, 3)); out.setAttribute('normal', new T.BufferAttribute(N, 3)); out.setAttribute('color', new T.BufferAttribute(C, 3));
  if (U) out.setAttribute('uv', new T.BufferAttribute(U, 2));
  return out;
}
function at(g, x, y, z) { g.translate(x, y, z); return g; }
function rrShape(w, h, r) {                            // rounded rectangle, centred
  const s = new T.Shape(), x = -w / 2, y = -h / 2; r = Math.min(r, w / 2 - 1e-3, h / 2 - 1e-3);
  s.moveTo(x + r, y); s.lineTo(x + w - r, y); s.absarc(x + w - r, y + r, r, -Math.PI / 2, 0); s.lineTo(x + w, y + h - r);
  s.absarc(x + w - r, y + h - r, r, 0, Math.PI / 2); s.lineTo(x + r, y + h); s.absarc(x + r, y + h - r, r, Math.PI / 2, Math.PI);
  s.lineTo(x, y + r); s.absarc(x + r, y + r, r, Math.PI, Math.PI * 1.5); return s;
}
export function rbox(w, h, d, bevel = 0.03, round = 0.06) {   // box with rounded corners and bevelled edges, centred on the origin
  const g = new T.ExtrudeGeometry(rrShape(w - bevel * 2, h - bevel * 2, round), { depth: d - bevel * 2, bevelEnabled: true, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 1, curveSegments: 1 });
  g.translate(0, 0, -(d - bevel * 2) / 2); return g;
}
function tube(pts, radii, seg = 8, cap = false) {      // tapered tube along a polyline; radii per point
  const rings = pts.length, pos = [], idx = [], up = new T.Vector3(0, 1, 0);
  for (let i = 0; i < rings; i++) {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(rings - 1, i + 1)];
    const t = new T.Vector3().subVectors(b, a).normalize();
    const ref = Math.abs(t.dot(up)) > 0.95 ? new T.Vector3(1, 0, 0) : up;
    const u = new T.Vector3().crossVectors(ref, t).normalize(), v = new T.Vector3().crossVectors(t, u).normalize();
    for (let k = 0; k < seg; k++) {
      const a2 = k / seg * Math.PI * 2, cx = Math.cos(a2) * radii[i], cy = Math.sin(a2) * radii[i];
      pos.push(pts[i].x + u.x * cx + v.x * cy, pts[i].y + u.y * cx + v.y * cy, pts[i].z + u.z * cx + v.z * cy);
    }
  }
  for (let i = 0; i < rings - 1; i++) for (let k = 0; k < seg; k++) {
    const a = i * seg + k, b = i * seg + (k + 1) % seg, c = a + seg, d = b + seg;
    idx.push(a, c, b, b, c, d);
  }
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals(); return g;
}
function dome(r, sy, wSeg = 10, hSeg = 4, upper = true) {   // hemisphere (open at the flat side), squashed by sy
  const g = new T.SphereGeometry(r, wSeg, hSeg, 0, Math.PI * 2, upper ? 0 : Math.PI / 2, Math.PI / 2); g.scale(1, sy, 1); return g;
}
function cyl(rt, rb, h, seg = 8, y0 = 0, open = true) { const g = new T.CylinderGeometry(rt, rb, h, seg, 1, open); g.translate(0, y0 + h / 2, 0); return g; }

// ---------- trees ----------
function blob(r, x, y, z, sx, sy, sz, dark, light, seed, detail = 1) {   // smooth leaf mass: normals point away from the centre, underside darker
  const g = new T.IcosahedronGeometry(r, detail).toNonIndexed(), pos = g.attributes.position;
  const nor = new Float32Array(pos.count * 3), col = new Float32Array(pos.count * 3), d = new T.Color(dark), l = new T.Color(light);
  for (let k = 0; k < pos.count; k++) {
    let px = pos.getX(k), py = pos.getY(k), pz = pos.getZ(k);
    const L = Math.hypot(px, py, pz) || 1; nor[k * 3] = px / L; nor[k * 3 + 1] = py / L; nor[k * 3 + 2] = pz / L;
    const wob = 1 + 0.13 * Math.sin(px * 3.1 + pz * 2.3 + seed * 5) + 0.07 * Math.sin(py * 5 + seed);
    px *= wob * sx; pz *= wob * sz; py *= sy;
    pos.setXYZ(k, px + x, py + y, pz + z);
    const f = Math.min(1, Math.max(0, (py / (r * sy) + 1) / 2));                       // 0 underside .. 1 top
    const c = d.clone().lerp(l, Math.pow(f, 0.8) * (0.85 + 0.15 * Math.sin(px * 4 + pz * 4)));
    col[k * 3] = c.r; col[k * 3 + 1] = c.g; col[k * 3 + 2] = c.b;
  }
  g.setAttribute('normal', new T.BufferAttribute(nor, 3)); g.setAttribute('color', new T.BufferAttribute(col, 3)); return g;
}

export function rainTreeGeo() {                                // body (trunk + layered crown); leaf cards are separate
  const R = P.rain, parts = [];
  const trunk = tube([new T.Vector3(0, 0, 0), new T.Vector3(0.02, 0.5, 0), new T.Vector3(0.0, 1.6, 0.04), new T.Vector3(-0.05, 2.7, 0.05), new T.Vector3(-0.1, 3.6, 0.05)], [0.34, 0.2, 0.15, 0.12, 0.09], 6);
  parts.push(paint(trunk, R.trunk, y => 0.75 + 0.25 * Math.min(1, y / 3)));
  for (const [dx, dz] of [[0.7, 0.2], [-0.6, -0.4]]) {   // two limbs into the crown
    parts.push(paint(tube([new T.Vector3(-0.05, 2.6, 0.04), new T.Vector3(dx * 1.1, 3.75, dz * 1.1)], [0.1, 0.05], 5), R.trunkLight));
  }
  R.layers.forEach(([y, r, sq], i) => parts.push(blob(1, (i - 1) * 0.12, y, (1 - i) * 0.1, r, r * sq, r * (0.95 - i * 0.05), R.crownDark, R.crownLight, i + 1, i === R.layers.length - 1 ? 0 : 1)));
  return mergeColoured(parts);
}
export function rainCardsGeo() {                               // a few leaf-clump cards poking out of the crown rim
  const R = P.rain, rng = mulberry32(0xA11CE), parts = [];
  for (let i = 0; i < R.cards; i++) {
    const L = R.layers[i % R.layers.length], a = rng() * Math.PI * 2, rad = L[1] * (0.7 + 0.35 * rng());
    const g = new T.PlaneGeometry(R.cardSize[0] * (0.8 + 0.4 * rng()), R.cardSize[1] * (0.8 + 0.4 * rng()));
    g.rotateX(-0.5 - rng() * 0.5); g.rotateY(a + Math.PI / 2 + (rng() - 0.5) * 0.6);
    g.translate(Math.cos(a) * rad, L[0] - 0.1 + (rng() - 0.3) * 0.5, Math.sin(a) * rad);
    parts.push(paint(g, R.cardLight, null));
  }
  return mergeColoured(parts);
}
export function palmGeo() {                                    // curved tapering ringed trunk + crown knob + nuts
  const M = P.palm, parts = [], pts = [], radii = [], n = 6;
  for (let i = 0; i < n; i++) { const t = i / (n - 1); pts.push(new T.Vector3(Math.pow(t, 2) * M.lean, t * M.height, Math.sin(t * 2.2) * 0.12)); radii.push(0.24 - 0.12 * t + (i % 2 ? 0.012 : 0)); }
  parts.push(paint(tube(pts, radii, 6), M.trunk, (y, i) => 0.82 + 0.18 * Math.floor(y * 4 % 2)));   // faint ring bands
  const top = pts[n - 1];
  parts.push(paint(at(dome(0.3, 0.8, 6, 2), top.x, top.y - 0.05, top.z), M.trunkRing));
  for (let i = 0; i < 3; i++) { const a = i * 2.1; parts.push(paint(at(new T.IcosahedronGeometry(0.15, 0), top.x + Math.cos(a) * 0.22, top.y - 0.3, top.z + Math.sin(a) * 0.22), M.nut)); }
  return mergeColoured(parts);
}
export function palmTop() { const M = P.palm; return new T.Vector3(Math.pow(1, 2) * M.lean, M.height, Math.sin(2.2) * 0.12); }
export function frondsGeo() {                                  // drooping frond strips (alpha-tested texture)
  const M = P.palm, top = palmTop(), rng = mulberry32(0xFA17), parts = [], segs = 4;
  for (let i = 0; i < M.fronds; i++) {
    const a = i / M.fronds * Math.PI * 2 + rng() * 0.3, L = M.frondLength * (0.85 + 0.3 * rng()), lift = 0.55 + rng() * 0.5;
    const pos = [], uv = [], idx = [];
    for (let s = 0; s <= segs; s++) {
      const t = s / segs, fwd = L * t, y = lift * Math.sin(t * Math.PI * 0.62) * 1.2 - 1.15 * t * t * 1.2 + 0.0, hw = M.frondWidth * 0.5 * Math.pow(Math.sin(Math.PI * (0.15 + 0.85 * t)), 0.7);
      pos.push(fwd, y, -hw, fwd, y, hw); uv.push(0, t, 1, t);
    }
    for (let s = 0; s < segs; s++) { const k = s * 2; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
    g.rotateY(-a); g.translate(top.x, top.y - 0.05, top.z);
    parts.push(paint(g, M.frondColour, y => 0.75 + 0.35 * Math.min(1, Math.max(0, (y - top.y) / 1.2 + 0.6))));
  }
  return mergeColoured(parts);
}
export function frondTexture() {
  const c = document.createElement('canvas'); c.width = 64; c.height = 256; const x = c.getContext('2d');
  x.lineCap = 'round';
  for (let k = 0; k < 28; k++) {
    const y = 250 - k * 8.5, len = 30 * Math.sin(Math.PI * (0.08 + k / 32)) ** 0.8 + 3;
    for (const sd of [-1, 1]) {
      x.strokeStyle = k % 2 ? '#7fcf50' : '#5ab03a'; x.lineWidth = 6;
      x.beginPath(); x.moveTo(32, y); x.lineTo(32 + sd * len, y - 20 * (len / 32) - 2); x.stroke();
    }
  }
  x.strokeStyle = '#3d7d2a'; x.lineWidth = 4; x.beginPath(); x.moveTo(32, 256); x.lineTo(32, 2); x.stroke();
  const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 4; return t;
}
export function clumpTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d'), rng = mulberry32(77);
  for (let k = 0; k < 46; k++) {
    const px = 14 + rng() * 100, py = 14 + rng() * 100, rr = 8 + rng() * 9, sh = 90 + rng() * 80;
    x.fillStyle = `rgb(${Math.round(sh * 0.45)},${Math.round(sh)},${Math.round(sh * 0.3)})`;
    x.beginPath(); x.ellipse(px, py, rr, rr * 0.62, rng() * 3.14, 0, 6.29); x.fill();
  }
  const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 4; return t;
}

// ---------- street lamp ----------
export function lampGeo() {
  const h = SETTINGS.street.lampHeight, L = P.lamp, parts = [];
  parts.push(paint(cyl(L.poleBottom * 1.5, L.poleBottom * 1.25, 0.18, 8, 0, false), L.baseRing));   // foot flange
  parts.push(paint(cyl(L.poleBottom * 1.15, L.poleBottom, L.plinth, 8, 0.18), L.baseRing));          // plinth
  parts.push(paint(cyl(L.poleBottom * 1.3, L.poleBottom * 1.3, 0.08, 8, L.plinth + 0.1), L.housing)); // collar ring
  parts.push(paint(cyl(L.poleTop, L.poleBottom, h - L.plinth - 0.1, 8, L.plinth + 0.1), L.metal));   // tapered pole
  parts.push(paint(cyl(0.12, 0.12, 0.4, 6, 1.3), L.housing));                                        // service box (round)
  parts.push(paint(tube([new T.Vector3(0, h - 0.5, 0), new T.Vector3(0, h + 0.1, 0.12), new T.Vector3(0, h + 0.28, 0.55), new T.Vector3(0, h + 0.05, 1.05)], [0.1, 0.08, 0.065, 0.055], 6), L.metal));
  parts.push(paint(at(dome(0.62, 0.5, 10, 2), 0, h - 0.08, 1.05), L.housing));                       // housing cap over the lantern
  parts.push(paint(at(new T.CylinderGeometry(0.62, 0.56, 0.08, 10, 1, true), 0, h - 0.12, 1.05), L.baseRing)); // rim
  return mergeColoured(parts);
}
export function lanternGeo() { const g = new T.SphereGeometry(0.5, 10, 3, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2); g.scale(1, 0.5, 1); return g; }   // glowing bowl under the housing

// ---------- bus shelter ----------
export function shelterGeo() {
  const S = P.shelter, w = S.w, d = S.d, h = S.h, parts = [], hw = w / 2, hd = d / 2;
  const post = (x, z, hh) => paint(at(new T.CylinderGeometry(0.045, 0.06, hh, 6, 1, true), x, hh / 2, z), S.frame);
  for (const x of [-hw + 0.08, 0, hw - 0.08]) parts.push(post(x, -hd + 0.08, h - 0.1));
  for (const x of [-hw + 0.08, hw - 0.08]) parts.push(post(x, hd - 0.08, h - 0.1));
  // curved roof: arched slab extruded along the shelter, bevelled
  const roof = new T.Shape(); const N = 5, thick = 0.09;
  for (let i = 0; i <= N; i++) { const t = i / N, z = -hd - 0.25 + (d + 0.5) * t, y = h + 0.1 - 0.5 * Math.pow(2 * t - 0.85, 2) * 0.55; i ? roof.lineTo(z, y) : roof.moveTo(z, y); }
  for (let i = N; i >= 0; i--) { const t = i / N, z = -hd - 0.25 + (d + 0.5) * t, y = h + 0.1 - 0.5 * Math.pow(2 * t - 0.85, 2) * 0.55 - thick; roof.lineTo(z, y); }
  const rg = new T.ExtrudeGeometry(roof, { depth: w + 0.3, bevelEnabled: true, bevelSize: 0.03, bevelThickness: 0.04, bevelSegments: 1, curveSegments: 1 });
  rg.translate(0, 0, -(w + 0.3) / 2); rg.rotateY(-Math.PI / 2);            // shape x -> map z, extrude -> map x
  parts.push(paint(rg, S.roof, y => 0.8 + 0.4 * Math.min(1, Math.max(0, (y - (h - 0.5)) / 0.7))));
  parts.push(paint(at(new T.BoxGeometry(w + 0.3, 0.05, 0.05), 0, h - 0.19, hd + 0.18), S.roofEdge));   // front drip edge
  // bench, bevelled, against the rear glass
  parts.push(paint(at(rbox(w - 1.15, 0.07, 0.42, 0.025, 0.04), -0.2, 0.5, -hd + 0.38), S.bench));
  for (const x of [-hw + 0.7, hw - 1.5]) parts.push(paint(at(rbox(0.06, 0.5, 0.36, 0.015, 0.02), x, 0.25, -hd + 0.38), S.frame));
  // bottom rail / kick plate along the glass
  parts.push(paint(at(rbox(w - 0.1, 0.18, 0.05, 0.015, 0.02), 0, 0.13, -hd + 0.05), S.frame));
  // poster light-box at the right end: frame (the lit faces are a separate mesh)
  parts.push(paint(at(rbox(0.16, 1.9, 1.05, 0.03, 0.08), hw + 0.1, 1.15, 0), S.lightbox));
  // route sign: pole + disc at the left end
  parts.push(paint(at(new T.CylinderGeometry(0.03, 0.035, 2.9, 5, 1, true), -hw - 0.35, 1.45, hd - 0.15), S.frame));
  const disc = new T.CylinderGeometry(0.24, 0.24, 0.04, 10); disc.rotateX(Math.PI / 2); parts.push(paint(at(disc, -hw - 0.35, 2.75, hd - 0.12), S.signDisc));
  return mergeColoured(parts);
}
export function shelterGlassGeo() {
  const S = P.shelter, w = S.w, d = S.d, hw = w / 2, hd = d / 2, parts = [];
  const rear = new T.PlaneGeometry(w - 0.18, 1.55); rear.translate(0, 1.0 + 0.0, -hd + 0.06); parts.push(rear);
  for (const sx of [-1, 1]) { const side = new T.PlaneGeometry(d - 0.2, 1.55); side.rotateY(Math.PI / 2); side.translate(sx * (hw - 0.04), 1.0, 0); if (sx > 0) continue; parts.push(side); }   // right side is the light-box
  return mergeColoured(parts.map(g => { g.deleteAttribute('uv'); return paint(g, S.glass); }));
}
export function posterGeo() {                                  // two lit faces of the light-box, uv picks one of the poster cells
  const S = P.shelter, hw = S.w / 2, parts = [];
  for (const sd of [-1, 1]) {
    const g = new T.PlaneGeometry(0.9, 1.7); g.rotateY(sd > 0 ? Math.PI / 2 : -Math.PI / 2);
    g.translate(hw + 0.1 + sd * 0.09, 1.15, 0);
    const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setX(i, (uv.getX(i) + (sd < 0 ? 0 : 1)) / 2);
    parts.push(g);
  }
  return mergeColoured(parts);
}
export function posterTexture() {
  const S = P.shelter, c = document.createElement('canvas'); c.width = 256; c.height = 256; const x = c.getContext('2d');
  [0, 1].forEach(i => {
    const ox = i * 128, a = S.poster[(i * 2) % S.poster.length], b = S.poster[(i * 2 + 1) % S.poster.length];
    const g = x.createLinearGradient(ox, 0, ox + 128, 256); g.addColorStop(0, a); g.addColorStop(1, b);
    x.fillStyle = g; x.fillRect(ox, 0, 128, 256);
    x.fillStyle = 'rgba(255,255,255,0.88)'; x.beginPath(); x.arc(ox + 64, 82, 36, 0, 6.29); x.fill();
    x.fillStyle = 'rgba(0,0,0,0.35)'; x.fillRect(ox + 14, 150, 100, 12); x.fillRect(ox + 14, 172, 70, 9); x.fillRect(ox + 14, 192, 84, 9);
    x.fillStyle = '#fff'; x.fillRect(ox + 14, 224, 100, 5);
  });
  const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 4; return t;
}

// ---------- bollard and bin ----------
export function bollardGeo() {
  const B = P.bollard, parts = [];
  parts.push(paint(cyl(0.115, 0.125, 0.07, 8), B.cap));
  parts.push(paint(cyl(0.085, 0.1, 0.62, 8, 0.07), B.body));
  parts.push(paint(cyl(0.09, 0.09, 0.07, 8, 0.5), B.band));
  parts.push(paint(at(dome(0.085, 0.9, 8, 2), 0, 0.69, 0), B.body));
  return mergeColoured(parts);
}
export function binGeo() {
  const B = P.bin, parts = [];
  parts.push(paint(cyl(0.22, 0.17, 0.52, 10, 0.04), B.body, y => 0.8 + 0.3 * Math.min(1, y / 0.6)));
  parts.push(paint(cyl(0.225, 0.222, 0.05, 10, 0.34), B.band));
  parts.push(paint(cyl(0.245, 0.23, 0.05, 10, 0.56), B.lid));
  parts.push(paint(at(dome(0.235, 0.55, 10, 2), 0, 0.61, 0), B.lid));
  return mergeColoured(parts);
}

// ---------- market stall ----------
export function stallGeo() {                                   // frame, table, crates and goods (the tarp is a separate coloured mesh)
  const S = P.stalls, w = S.width, d = S.depth, parts = [], hw = w / 2, hd = d / 2;
  const post = (x, z, hh) => paint(at(new T.CylinderGeometry(0.03, 0.035, hh, 6), x, hh / 2, z), S.frame);
  for (const sx of [-1, 1]) { parts.push(post(sx * (hw - 0.05), hd - 0.05, 2.1)); parts.push(post(sx * (hw - 0.05), -hd + 0.05, 1.75)); }
  parts.push(paint(at(rbox(w - 0.1, 0.06, d - 0.5, 0.02, 0.04), 0, 0.85, 0.22), S.table));
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) parts.push(paint(at(new T.CylinderGeometry(0.03, 0.03, 0.85, 5), sx * (hw - 0.2), 0.42, 0.22 + sz * (d / 2 - 0.35)), S.frame));
  const rng = mulberry32(0x57A1);
  for (let i = 0; i < 9; i++) {                                // piles of goods: squashed spheres in a few colours
    const g = new T.SphereGeometry(0.17 + rng() * 0.06, 6, 3); g.scale(1, 0.7, 1);
    parts.push(paint(at(g, -hw + 0.3 + (i % 5) * ((w - 0.6) / 4), 0.97 + (i > 4 ? 0.1 : 0), 0.1 + (i > 4 ? 0.18 : -0.1)), S.goods[Math.floor(rng() * S.goods.length)]));
  }
  parts.push(paint(at(rbox(0.5, 0.3, 0.4, 0.02, 0.03), -hw + 0.4, 0.15, -hd + 0.4), S.table));   // crate on the ground
  parts.push(paint(at(rbox(0.4, 0.22, 0.36, 0.02, 0.03), hw - 0.45, 0.11, -hd + 0.4), S.table));
  return mergeColoured(parts);
}
export function tarpGeo() {                                    // sagging sloped canvas with a scalloped front valance
  const S = P.stalls, w = S.width + 0.5, d = S.depth + 0.6, g = new T.PlaneGeometry(w, d, 8, 4);
  g.rotateX(-Math.PI / 2); const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i), t = (z + d / 2) / d, u = x / (w / 2);   // t: 0 at the back .. 1 at the front
    p.setY(i, 1.74 + 0.42 * t - 0.11 * (1 - u * u) * Math.sin(Math.PI * t));
  }
  g.computeVertexNormals();
  const flap = new T.PlaneGeometry(w, 0.3, 12, 1); const fp = flap.attributes.position;
  for (let i = 0; i < fp.count; i++) { const x = fp.getX(i), y = fp.getY(i); fp.setY(i, y < 0 ? y - 0.07 * Math.abs(Math.sin(x * 4.2)) : y); }
  flap.computeVertexNormals(); flap.translate(0, 2.16 - 0.15, d / 2 + 0.005);
  return mergeColoured([g, flap].map(q => paint(q, 0xffffff)));
}

// ---------- pavement decals ----------
export function manholeTexture() {
  const M = P.manholes, c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d'), col = h => '#' + new T.Color(h).getHexString();
  x.fillStyle = col(M.rim); x.beginPath(); x.arc(64, 64, 62, 0, 6.29); x.fill();
  x.fillStyle = col(M.colour); x.beginPath(); x.arc(64, 64, 54, 0, 6.29); x.fill();
  x.strokeStyle = 'rgba(160,160,165,0.55)'; x.lineWidth = 3;
  for (let i = -3; i <= 3; i++) { x.beginPath(); x.moveTo(64 + i * 14, 14); x.lineTo(64 + i * 14, 114); x.stroke(); x.beginPath(); x.moveTo(14, 64 + i * 14); x.lineTo(114, 64 + i * 14); x.stroke(); }
  x.strokeStyle = 'rgba(8,8,10,0.9)'; x.lineWidth = 3.5; x.beginPath(); x.arc(64, 64, 55.5, 0, 6.29); x.stroke();   // look2c: dark gap between the lid and its cast frame
  x.strokeStyle = 'rgba(200,200,205,0.5)'; x.lineWidth = 2; x.beginPath(); x.arc(64, 64, 59.5, 2.4, 4.5); x.stroke();   // worn bright edge on the lit side of the frame
  x.globalCompositeOperation = 'destination-in'; x.beginPath(); x.arc(64, 64, 62, 0, 6.29); x.fill();
  const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 4;
  // look2c bump: frame ring stands 1.5 cm proud, the lid sits low, the grid grooves are cut in (our own code, no file)
  const hb = document.createElement('canvas'); hb.width = hb.height = 128; const y = hb.getContext('2d');
  y.fillStyle = '#000'; y.fillRect(0, 0, 128, 128); y.fillStyle = '#d0d0d0'; y.beginPath(); y.arc(64, 64, 62, 0, 6.29); y.fill();
  y.fillStyle = '#707070'; y.beginPath(); y.arc(64, 64, 55, 0, 6.29); y.fill(); y.strokeStyle = '#202020'; y.lineWidth = 3;
  for (let i = -3; i <= 3; i++) { y.beginPath(); y.moveTo(64 + i * 14, 14); y.lineTo(64 + i * 14, 114); y.stroke(); y.beginPath(); y.moveTo(14, 64 + i * 14); y.lineTo(114, 64 + i * 14); y.stroke(); }
  const bt = new T.CanvasTexture(hb); bt.anisotropy = 4; t.userData = { bump: bt }; return t;
}
export function tactileTexture() {                             // yellow slab with the blister (dome) pattern
  const R = P.ramps, c = document.createElement('canvas'); c.width = 128; c.height = 96; const x = c.getContext('2d'), col = '#' + new T.Color(R.colour).getHexString();
  x.fillStyle = col; x.fillRect(0, 0, 128, 96);
  for (let i = 0; i < 12; i++) for (let j = 0; j < 9; j++) { x.fillStyle = 'rgba(70,50,0,0.35)'; x.beginPath(); x.arc(6 + i * 10.4 + 1.2, 6 + j * 10.4 + 1.2, 3, 0, 6.29); x.fill(); x.fillStyle = 'rgba(255,240,150,0.75)'; x.beginPath(); x.arc(6 + i * 10.4, 6 + j * 10.4, 3, 0, 6.29); x.fill(); }
  x.strokeStyle = 'rgba(60,40,0,0.5)'; x.lineWidth = 3; x.strokeRect(1, 1, 126, 94);
  const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 8; return t;
}
