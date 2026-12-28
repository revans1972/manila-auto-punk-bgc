// Simple original low-poly vehicles for traffic: taxi, van, bus, plus distant stand-ins for jeepney and tricycle.
// Every box is rounded (bevelled with smooth normals). One vehicle = <= 3 meshes (paint+wheels vertex-coloured, glass, lamps) + shadow.
// Front is -z, ground y = 0, metres. Lamps use the shared VM.glow material, so they follow the day cycle.
import * as T from '../vendor/three.module.min.js';
import { mergeGeometries } from '../vendor/jsm/utils/BufferGeometryUtils.js';
import { VM, SHADOW } from './vehicles.js';

const col = (hex) => new T.Color(hex);
function paint(g, hex) { const c = col(hex), n = g.attributes.position.count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; } g.setAttribute('color', new T.BufferAttribute(a, 3)); return g; }

/** Rounded box: a 2-segment box whose vertices are pushed onto a sphere-capped inner box, so edges and corners are bevelled and smooth. */
export function rbox(w, h, d, r, x, y, z, hex) {
  r = Math.min(r, Math.min(w, h, d) / 2 - 0.002);
  const g = new T.BoxGeometry(w, h, d, 2, 2, 2), p = g.attributes.position, n = g.attributes.normal, hx = w / 2 - r, hy = h / 2 - r, hz = d / 2 - r;
  const cl = (v, m) => Math.max(-m, Math.min(m, v));
  for (let i = 0; i < p.count; i++) {
    const ix = cl(p.getX(i), hx), iy = cl(p.getY(i), hy), iz = cl(p.getZ(i), hz), dx = p.getX(i) - ix, dy = p.getY(i) - iy, dz = p.getZ(i) - iz, l = Math.hypot(dx, dy, dz) || 1;
    n.setXYZ(i, dx / l, dy / l, dz / l); p.setXYZ(i, ix + dx / l * r + x, iy + dy / l * r + y, iz + dz / l * r + z);
  }
  return paint(g, hex);
}
function wheel(r, wd, x, y, z) { const g = new T.CylinderGeometry(r, r, wd, 10).rotateZ(Math.PI / 2).translate(x, y, z); return paint(g, 0x16161a); }

// parts: { paint: [], glass: [], glow: [] } -> Group of three meshes + shadow
function assemble(parts, L, W, kind) {
  const grp = new T.Group();
  const add = (list, mat, name, order = 0) => { if (!list.length) return; const m = new T.Mesh(mergeGeometries(list.map(g => { const q = g.index ? g.toNonIndexed() : g; return q; }), false), mat); m.name = name; m.renderOrder = order; grp.add(m); };
  add(parts.paint, VM.matte, 'matte'); add(parts.glass, VM.glass, 'glass', 2); add(parts.glow, VM.glow, 'glow');
  const sh = new T.Mesh(new T.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), SHADOW); sh.scale.set(W * 1.35, 1, L * 1.3); sh.position.y = 0.04; sh.renderOrder = 1; sh.name = 'shadow'; grp.add(sh);
  grp.userData = { kind, length: L, width: W };
  return grp;
}
const lamps = (W, L, y, zf, zr) => [
  rbox(0.38, 0.16, 0.1, 0.05, -W * 0.33, y, -L / 2 + zf, 0xfff0c8), rbox(0.38, 0.16, 0.1, 0.05, W * 0.33, y, -L / 2 + zf, 0xfff0c8),
  rbox(0.34, 0.14, 0.1, 0.05, -W * 0.34, y, L / 2 - zr, 0xff2a22), rbox(0.34, 0.14, 0.1, 0.05, W * 0.34, y, L / 2 - zr, 0xff2a22)];

export function makeTaxi(o) {
  const L = 4.4, W = 1.8, P = { paint: [], glass: [], glow: lamps(W, L, 0.62, 0.02, 0.02) };
  P.paint.push(rbox(W, 0.62, L, 0.2, 0, 0.5, 0, o.base), rbox(W + 0.02, 0.12, L * 0.98, 0.05, 0, 0.42, 0, o.a), rbox(1.5, 0.09, 2.0, 0.05, 0, 1.38, 0.3, o.base));
  P.glass.push(rbox(1.56, 0.55, 2.3, 0.18, 0, 1.06, 0.3, 0x1c2a36));
  P.glow.push(rbox(0.55, 0.17, 0.26, 0.05, 0, 1.52, 0.3, 0xffd23a));                 // roof sign
  for (const [x, z] of [[-0.86, -1.4], [0.86, -1.4], [-0.86, 1.4], [0.86, 1.4]]) P.paint.push(wheel(0.34, 0.24, x, 0.34, z));
  return assemble(P, L, W, 'taxi');
}
export function makeVan(o) {
  const L = 5.0, W = 1.95, P = { paint: [], glass: [], glow: lamps(W, L, 0.8, 0.02, 0.02) };
  P.paint.push(rbox(W, 1.5, L, 0.25, 0, 0.98, 0, o.base), rbox(W + 0.02, 0.2, L + 0.02, 0.05, 0, 0.82, 0, o.a), rbox(W * 0.94, 0.1, L * 0.96, 0.05, 0, 1.76, 0.1, o.base));
  P.glass.push(rbox(1.72, 0.56, 0.3, 0.1, 0, 1.38, -L / 2 + 0.02, 0x1c2a36), rbox(W + 0.02, 0.46, 1.9, 0.1, 0, 1.4, -0.85, 0x1c2a36));
  for (const [x, z] of [[-0.9, -1.6], [0.9, -1.6], [-0.9, 1.6], [0.9, 1.6]]) P.paint.push(wheel(0.37, 0.26, x, 0.37, z));
  return assemble(P, L, W, 'van');
}
export function makeBus(o) {
  const L = 10.5, W = 2.55, P = { paint: [], glass: [], glow: lamps(W, L, 0.95, 0.02, 0.02) };
  P.paint.push(rbox(W, 2.7, L, 0.3, 0, 1.7, 0, o.base), rbox(W + 0.02, 0.4, L + 0.02, 0.05, 0, 1.0, 0, o.a), rbox(W * 0.92, 0.12, L * 0.92, 0.05, 0, 3.1, 0, 0xe8ecef));
  P.glass.push(rbox(W + 0.03, 0.95, 9.0, 0.15, 0, 2.2, 0.35, 0x1c2a36), rbox(2.3, 1.15, 0.3, 0.12, 0, 2.2, -L / 2 + 0.02, 0x1c2a36));
  P.glow.push(rbox(1.2, 0.3, 0.1, 0.05, 0, 2.95, -L / 2 + 0.02, 0xffd23a));           // destination board
  for (const [x, z] of [[-1.15, -3.6], [1.15, -3.6], [-1.15, 2.9], [1.15, 2.9], [-1.15, 4.1], [1.15, 4.1]]) P.paint.push(wheel(0.5, 0.3, x, 0.5, z));
  return assemble(P, L, W, 'bus');
}
/** Distant stand-ins (same footprint as the Blender models, a few hundred triangles). */
export function makeFarJeepney(o, L, W, H) {
  const P = { paint: [], glass: [], glow: lamps(W, L, 0.8, 0.02, 0.02) };
  P.paint.push(rbox(W, 1.1, L, 0.22, 0, 0.9, 0, o.base), rbox(W + 0.02, 0.22, L + 0.02, 0.05, 0, 0.75, 0, o.a), rbox(W * 0.98, 0.12, L * 0.62, 0.05, 0, H - 0.08, L * 0.17, o.roof ?? 0xf0f0ea));
  P.glass.push(rbox(W + 0.02, 0.62, L * 0.6, 0.12, 0, 1.75, L * 0.17, 0x1c2a36));
  for (const [x, z] of [[-W * 0.42, -L * 0.3], [W * 0.42, -L * 0.3], [-W * 0.42, L * 0.3], [W * 0.42, L * 0.3]]) P.paint.push(wheel(0.4, 0.26, x, 0.4, z));
  return assemble(P, L, W, 'jeepney-far');
}
export function makeFarTricycle(o, L, W, H) {
  const P = { paint: [], glass: [], glow: lamps(W * 0.5, L, 0.7, 0.02, 0.02) };
  P.paint.push(rbox(W * 0.5, 0.8, L * 0.9, 0.2, -W * 0.18, 0.7, 0, o.base), rbox(W * 0.5, 0.7, L * 0.5, 0.2, W * 0.22, 0.6, L * 0.12, o.a), rbox(W * 0.95, 0.07, L * 0.5, 0.03, 0, H - 0.05, L * 0.1, o.base));
  for (const [x, z] of [[-W * 0.18, -L * 0.35], [-W * 0.18, L * 0.3], [W * 0.3, L * 0.25]]) P.paint.push(wheel(0.28, 0.16, x, 0.28, z));
  return assemble(P, L, W, 'tricycle-far');
}
