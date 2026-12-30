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
/** veh2: a tyre sticking out of the body with a lighter hub disc on its outer face - this is what makes a far vehicle read as a vehicle, not a box. side = +1 right / -1 left */
function wheelHub(r, wd, x, y, z, side) { return [paint(new T.CylinderGeometry(r, r, wd, 12).rotateZ(Math.PI / 2).translate(x, y, z), 0x141416), paint(new T.CylinderGeometry(r * 0.56, r * 0.56, wd + 0.02, 8).rotateZ(Math.PI / 2).translate(x + side * 0.005, y, z), 0xa9afb5)]; }
const plain = (w, h, d, x, y, z, hex) => paint(new T.BoxGeometry(w, h, d).translate(x, y, z), hex);

// parts: { paint: [], glass: [], glow: [] } -> Group of three meshes + shadow
function assemble(parts, L, W, kind) {
  const grp = new T.Group();
  const add = (list, mat, name, order = 0) => { if (!list.length) return; const m = new T.Mesh(mergeGeometries(list.map(g => { const q = g.index ? g.toNonIndexed() : g; return q; }), false), mat); m.name = name; m.renderOrder = order; grp.add(m); };
  add(parts.paint, VM.matte, 'matte'); add(parts.glass, VM.glass, 'glass', 2); add(parts.glow, VM.glow, 'glow');
  const sh = new T.Mesh(new T.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), SHADOW); sh.scale.set(W * 1.35, 1, L * 1.3); sh.position.y = 0.04; sh.renderOrder = 1; sh.name = 'shadow'; grp.add(sh);
  grp.userData = { kind, length: L, width: W, proxy: parts.proxy ? mergeGeometries(parts.proxy.map(g => g.index ? g.toNonIndexed() : g), false) : null };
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
/** Distant stand-ins (veh2). A SHAPED SHELL with four visible wheels, dark glass and small lamp lenses at every distance - never a box.
 *  Dimensions are the Blender model's own (tools/vehicles/jeepney2.py; real-world numbers in docs/VEH2-DIMENSIONS.md): bonnet 1.26 x 0.62 x 1.5, scuttle, slab body 1.9 x 0.86 x 4.0,
 *  thin roof, wheels R 0.43 (front axle z -2.05, rear z +1.60 with twins), swage line, open side band of dark glass, roof board, spare wheel. About 1,750 triangles (counted).
 *  userData.proxy = the big shell boxes only: the shadow caster (shadows.js vehicleProxy) uses it so the sun-shadow pass does not pay for wheels and posts. */
export function makeFarJeepney(o, L, W, H) {
  const P = { paint: [], glass: [], glow: [], proxy: [] }, base = o.base, trim = o.a, roof = o.roof ?? 0xf0f0ea, add = (g, proxy) => { P.paint.push(g); if (proxy) P.proxy.push(g); };
  add(rbox(1.26, 0.62, 1.5, 0.075, 0, 1.16, -2.28, base), true);                    // flat-topped bonnet
  add(rbox(1.22, 0.62, 0.10, 0.03, 0, 1.12, -3.03, 0xc9ced3));                     // chrome grille shell
  add(plain(0.92, 0.40, 0.02, 0, 1.12, -3.09, 0x1c1c20));                            // grille slats read as dark
  add(rbox(2.0, 0.13, 0.18, 0.05, 0, 0.60, -3.33, 0xd5dade));                       // big chrome bumper (left end bent: it is dented)
  for (const s of [-1, 1]) {
    add(rbox(0.46, 0.07, 1.15, 0.03, s * 0.88, 0.93, -2.05, trim));                  // front wing tops (arch gap 0.07 over the tyre)
    add(rbox(0.46, 0.48, 0.30, 0.05, s * 0.88, 0.79, -2.80, trim));                  // wing nose
    add(rbox(0.50, 0.07, 1.0, 0.03, s * 0.98, 0.93, 1.60, trim));                    // rear arch lip
    add(rbox(0.30, 0.04, 2.4, 0.015, s * 0.98, 0.70, -0.05, trim));                  // running board
  }
  add(rbox(1.9, 0.74, 0.62, 0.06, 0, 1.10, -1.30, base), true);                     // scuttle under the upright split screen
  add(rbox(1.9, 0.86, 4.0, 0.03, 0, 1.09, 0.95, base), true);                       // slab body side
  add(rbox(1.94, 0.10, 3.96, 0.02, 0, 0.82, 0.95, trim));                            // painted swage band
  add(rbox(2.0, 0.12, 4.62, 0.045, 0, 2.11, 0.73, roof), true);                      // thin roof skin
  add(rbox(1.62, 0.28, 0.06, 0.02, 0, 2.30, -1.50, 0x101014));                       // route board on the visor
  add(plain(0.5, 0.06, 0.5, 0, 2.20, 1.9, 0x303034));                                 // spare tyre / load on the rack
  for (let i = 0; i < 5; i++) for (const s of [-1, 1]) add(plain(0.07, 0.62, 0.08, s * 0.96, 1.77, -1.05 + i * 1.0, trim));   // window posts (open sides)
  P.glass.push(rbox(1.84, 0.58, 4.0, 0.03, 0, 1.77, 0.95, 0x141a1f), rbox(1.66, 0.50, 0.04, 0.02, 0, 1.78, -1.26, 0x18242b), rbox(0.60, 1.18, 0.05, 0.02, 0, 1.42, 2.97, 0x0e1216));   // ... and the open rear doorway between the two painted rear panels   // dark cabin through the open sides, windscreen
  for (const s of [-1, 1]) {
    P.paint.push(...wheelHub(0.43, 0.26, s * 0.90, 0.43, -2.05, s), ...wheelHub(0.43, 0.24, s * 1.06, 0.43, 1.60, s), wheel(0.43, 0.22, s * 0.84, 0.43, 1.60));
    P.glow.push(rbox(0.20, 0.16, 0.07, 0.04, s * 0.88, 1.04, -3.00, 0xfff2cf), rbox(0.15, 0.12, 0.06, 0.03, s * 0.86, 0.90, 2.99, 0xff2a22), rbox(0.08, 0.07, 0.05, 0.02, s * 0.86, 1.02, 2.99, 0xffa51f));
  }
  return assemble(P, L, W, 'jeepney-far');
}
/** veh2: motorcycle line + welded steel sidecar cab + one rider, three wheels, glass, lamps. About 1,000 triangles. Numbers from tools/vehicles/tricycle2.py (bike line x -0.62, sidecar x -0.20..0.82, wheelbase 1.44, cab 1.02 x 1.86 x 1.8). */
export function makeFarTricycle(o, L, W, H) {
  const P = { paint: [], glass: [], glow: [], proxy: [] }, add = (g, proxy) => { P.paint.push(g); if (proxy) P.proxy.push(g); };
  const BX = -0.62, CX = 0.31;
  add(rbox(1.02, 0.42, 1.86, 0.045, CX, 0.41, 0.05, o.a), true);                  // floor tub
  add(rbox(1.02, 0.56, 0.42, 0.06, CX, 0.82, -0.77, o.a));                          // front cowl
  add(rbox(1.0, 0.80, 1.20, 0.05, CX, 1.40, 0.28, o.base), true);                   // cab body
  add(rbox(1.85, 0.12, 1.80, 0.05, -0.06, 1.85, 0.04, o.roof ?? o.base), true);       // ONE thin roof over cab and rider
  add(rbox(0.30, 0.28, 0.9, 0.1, BX, 0.84, -0.25, o.base), true);                   // tank and frame
  add(rbox(0.26, 0.10, 0.5, 0.04, BX, 0.74, 0.30, 0x1a1a1e));                       // saddle
  add(rbox(0.12, 0.62, 0.12, 0.04, BX, 0.62, -0.95, 0xb8bec4));                     // fork
  add(plain(0.66, 0.04, 0.04, BX, 1.06, -0.85, 0x202024));                           // handlebar
  add(rbox(0.30, 0.46, 0.28, 0.1, BX, 1.12, 0.0, 0x39506b));                         // rider's body
  add(rbox(0.17, 0.17, 0.17, 0.07, BX, 1.45, 0.0, 0x8f5f3e));                        // rider's head
  add(plain(0.04, 0.30, 0.04, BX - 0.30, 1.52, 0.0, 0x202024)); add(plain(0.04, 0.30, 0.04, BX - 0.30, 1.52, -0.7, 0x202024));
  add(plain(0.9, 0.04, 0.08, BX - 0.30, 1.67, -0.35, 0x202024));
  P.glass.push(rbox(1.04, 0.34, 0.92, 0.03, CX, 1.36, 0.38, 0x141a1f), rbox(0.94, 0.62, 0.04, 0.02, CX, 1.45, -0.80, 0x18242b));   // side windows (sliding), windscreen
  P.paint.push(...wheelHub(0.30, 0.10, BX, 0.30, -1.02, 1), ...wheelHub(0.30, 0.12, BX, 0.30, 0.42, 1), ...wheelHub(0.30, 0.115, 0.81, 0.30, 0.18, 1), wheel(0.30, 0.10, BX - 0.01, 0.30, -1.02));
  P.glow.push(rbox(0.13, 0.13, 0.07, 0.04, BX, 0.98, -1.12, 0xfff2cf), rbox(0.14, 0.12, 0.06, 0.04, CX - 0.30, 0.90, -0.95, 0xfff2cf), rbox(0.14, 0.12, 0.06, 0.04, CX + 0.30, 0.90, -0.95, 0xfff2cf),
    rbox(0.12, 0.10, 0.05, 0.03, CX - 0.36, 0.74, 0.99, 0xff2a22), rbox(0.12, 0.10, 0.05, 0.03, CX + 0.36, 0.74, 0.99, 0xff2a22));
  return assemble(P, L, W, 'tricycle-far');
}
