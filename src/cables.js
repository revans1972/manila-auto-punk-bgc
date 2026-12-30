// look2c CABLES BY DISTRICT (Rod 28 Dec 22:10: "BGC is very clean"). One rule, one place:
//   none      BGC          : nothing overhead.
//   few       Makati       : one tidy pair of black cables every second span, a small grey transformer pot on one pole in four.
//   spaghetti old Manila   : 6-9 sagging strands per span, crossarms with insulators, three-pot transformer banks, grey junction boxes and
//                            hanging cable coils on the poles, strands that dip to different depths so they read as a tangle.
// MATERIALS: black polyethylene-sheathed cable (rough 0.9, radius 1.5-2 cm), pot transformers = grey painted steel (rough 0.6, metal 0.5), junction boxes = grey sheet steel,
// crossarm = creosoted timber (dark brown), insulators = off-white porcelain. LIGHT: the same sun / lamp light as every other prop (they are normal lit meshes).
// CAMERA: judged from the chase camera, 4-8 m behind and above a vehicle, lens 60-70 deg, so a strand has to be 3+ px: radius >= 1.8 cm on the near poles.
// The map today is BGC only, so on the live map every district is 'none'; SETTINGS.districts lets later map sections declare rectangles (map metres) with their own style, and
// ?cables=few|spaghetti forces a style everywhere (used by check/look2c_cables.py to take the picture).
import * as T from '../vendor/three.module.min.js';
import { SETTINGS } from './settings.js';

const FORCE = (new URLSearchParams(location.search).get('cables') || '').toLowerCase();
/** cable style at map metres (x east, y north) */
export function cableStyleAt(x, y) {
  if (FORCE === 'none' || FORCE === 'few' || FORCE === 'spaghetti') return FORCE;
  for (const d of (SETTINGS.districts || [])) if (x >= d.x0 && x <= d.x1 && y >= d.y0 && y <= d.y1) return d.cables;
  return SETTINGS.cables || 'none';
}

function strand(a, b, rng, sag, spread, r, seg = 8) {
  const ny = new T.Vector3(a.z - b.z, 0, b.x - a.x).normalize(), pts = [];
  const ox = (rng() - 0.5) * spread, oy = (rng() - 0.5) * spread * 0.8, drop = sag * (0.6 + rng() * 0.9);
  for (let u = 0; u <= seg; u++) {
    const t = u / seg, c = 4 * t * (1 - t), wob = Math.sin(t * 9 + ox * 7) * 0.03 * spread;
    pts.push(new T.Vector3(a.x + (b.x - a.x) * t + ny.x * (ox + wob), a.y + (b.y - a.y) * t - drop * c + oy, a.z + (b.z - a.z) * t + ny.z * (ox + wob)));
  }
  return new T.TubeGeometry(new T.CatmullRomCurve3(pts), seg + 4, r, 4, false);
}

/** geometries for the span a -> b (T.Vector3 pole tops) in the given style; i = pole index (spacing of the 'few' style) */
export function spanGeos(a, b, style, i, rng) {
  const out = [], span = a.distanceTo(b);
  if (style === 'few') { if (i % 2 === 0) for (let k = 0; k < 2; k++) out.push(strand(a, b, rng, 0.5 + span * 0.02, 0.22, 0.03)); }
  else if (style === 'spaghetti') { const n = 6 + (rng() * 4 | 0); for (let k = 0; k < n; k++) out.push(strand(a, b, rng, 0.6 + span * 0.035, 0.55, k < 2 ? 0.04 : 0.028)); }
  return out;
}

const cyl = (r, h, x, y, z, seg = 8) => { const g = new T.CylinderGeometry(r, r * 1.04, h, seg); g.translate(x, y, z); return g; };
const box = (w, h, d, x, y, z, ry = 0) => { const g = new T.BoxGeometry(w, h, d); if (ry) g.rotateY(ry); g.translate(x, y, z); return g; };

/** pole furniture. top = T.Vector3 of the pole top (the cable attachment). Returns { steel: [geos], wood: [geos], white: [geos] } */
export function poleGear(top, style, i, rng) {
  const steel = [], wood = [], white = [];
  if (style === 'none') return { steel, wood, white };
  const ang = rng() * Math.PI;
  if (style === 'few') {
    if (i % 4 === 0) steel.push(cyl(0.2, 0.62, top.x + 0.35, top.y - 0.7, top.z, 10));   // one pot transformer
    return { steel, wood, white };
  }
  // spaghetti: crossarm + 4 insulators, transformer bank of 3 pots on every 3rd pole, junction box + hanging coil on the shaft
  wood.push(box(1.7, 0.1, 0.1, top.x, top.y - 0.15, top.z, ang));
  for (let k = -1.5; k <= 1.5; k += 1) white.push(cyl(0.035, 0.14, top.x + Math.cos(ang) * k * 0.5, top.y - 0.03, top.z - Math.sin(ang) * k * 0.5, 6));
  if (i % 3 === 0) for (let k = -1; k <= 1; k++) steel.push(cyl(0.21, 0.66, top.x + Math.cos(ang + 1.57) * 0.45 + Math.cos(ang) * k * 0.5, top.y - 0.85, top.z - Math.sin(ang + 1.57) * 0.45 - Math.sin(ang) * k * 0.5, 10));
  if (i % 2 === 0) steel.push(box(0.42, 0.62, 0.22, top.x + 0.2, top.y - 3.0, top.z + 0.1, ang));   // junction box
  if (i % 5 === 1) { const g = new T.TorusGeometry(0.28, 0.07, 5, 10); g.rotateX(1.2); g.translate(top.x - 0.25, top.y - 1.6, top.z); steel.push(g); }   // spare cable coil
  return { steel, wood, white };
}
