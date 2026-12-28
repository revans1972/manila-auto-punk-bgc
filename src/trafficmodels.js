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

/** Shadow-caster stand-in for a modelled car (never drawn: shadows.js vehicleProxy only reads its shape). */
export function makeFarCar(L, W, H) {
  const P = { paint: [rbox(W, H * 0.42, L, 0.2, 0, H * 0.4, 0, 0x888888), rbox(W * 0.86, H * 0.4, L * 0.5, 0.15, 0, H * 0.78, L * 0.08, 0x888888)], glass: [], glow: [] };
  return assemble(P, L, W, 'car-far');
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
