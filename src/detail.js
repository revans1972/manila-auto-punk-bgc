// Building detail (card m13): cornice + parapet at the roof edge, rooftop clutter (water tanks, antennas, dishes, plant boxes,
// stair heads) on the slice buildings, and a distant skyline of glass towers with fog falloff and lit crowns.
// Every count / size / colour is in settings.js (SETTINGS.detail). One vertex-coloured mesh for all roof pieces, one for the skyline.
import { tileCull } from './tilecull.js';
import * as T from '../vendor/three.module.min.js';
import { SETTINGS } from './settings.js';
import { mergeGeometries, mulberry32 } from './geom.js';
import { onTick, registerLight } from './daycycle.js';
import { ground } from './world.js';

const DS = SETTINGS.detail;
const roofParts = [];                                   // BufferGeometry with a colour attribute each

function part(geo, col, mat4) {
  let g = geo.index ? geo.toNonIndexed() : geo;
  if (mat4) g.applyMatrix4(mat4);
  const n = g.attributes.position.count, c = new Float32Array(n * 3), k = new T.Color(col);
  for (let i = 0; i < n; i++) { c[i * 3] = k.r; c[i * 3 + 1] = k.g; c[i * 3 + 2] = k.b; }
  g.setAttribute('color', new T.BufferAttribute(c, 3));
  return g;
}
const M4 = new T.Matrix4(), Q = new T.Quaternion(), E = new T.Euler(), V = new T.Vector3(), S1 = new T.Vector3(1, 1, 1);
const place = (x, y, z, ry = 0, rx = 0, rz = 0) => M4.compose(V.set(x, y, z), Q.setFromEuler(E.set(rx, ry, rz)), S1).clone();
const box = (w, h, d, col, x, y, z, ry = 0) => roofParts.push(part(new T.BoxGeometry(w, h, d), col, place(x, y + h / 2, z, ry)));
const cyl = (rt, rb, h, seg, col, x, y, z) => roofParts.push(part(new T.CylinderGeometry(rt, rb, h, seg, 1), col, place(x, y + h / 2, z)));

function inPoly(x, y, poly) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a[1] > y) !== (b[1] > y) && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]) c = !c;
  }
  return c;
}
function edgeDist(x, y, poly) {
  let d = 1e9;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length], dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / l2));
    d = Math.min(d, Math.hypot(x - a[0] - dx * t, y - a[1] - dy * t));
  }
  return d;
}

/** One slice building: poly = roof outline (CCW, map metres), roofY = world height of the roof, seed = stable per building. */
export function addRoofDetail(poly, roofY, seed) {
  const rng = mulberry32(Math.imul(seed | 0 || 1, 0x9E3779B1) ^ 0xD37A11);
  const concrete = DS.concrete[Math.floor(rng() * DS.concrete.length)];
  const R = DS.roof;
  // cornice (projecting lip) + parapet with a coping slab on every edge
  for (let i = 0; i < poly.length; i++) {
    const A = poly[i], B = poly[(i + 1) % poly.length], dx = B[0] - A[0], dy = B[1] - A[1], L = Math.hypot(dx, dy);
    if (L < 1.5) continue;
    const mx = (A[0] + B[0]) / 2, mz = -(A[1] + B[1]) / 2, ry = Math.atan2(dy, dx);     // world rotation about y for an edge running map (dx,dy)
    const nx = dy / L, nz = dx / L;                                                        // outward normal in world xz (as buildings.js)
    box(L + 0.3, R.corniceH, R.corniceOut, concrete, mx + nx * R.corniceOut * 0.35, roofY - R.corniceH, mz + nz * R.corniceOut * 0.35, ry);
    box(L, R.parapetH, 0.22, concrete, mx - nx * 0.08, roofY, mz - nz * 0.08, ry);
    box(L + 0.1, 0.08, 0.36, DS.coping, mx - nx * 0.05, roofY + R.parapetH, mz - nz * 0.05, ry);
  }
  // clutter at random spots on the roof, kept clear of the edge
  let minx = 1e9, maxx = -1e9, miny = 1e9, maxy = -1e9;
  for (const q of poly) { minx = Math.min(minx, q[0]); maxx = Math.max(maxx, q[0]); miny = Math.min(miny, q[1]); maxy = Math.max(maxy, q[1]); }
  // m35: every roof is furnished. Item count scales with the roof area; the first items are fixed kinds (tank, stair head, AC row)
  // so no roof is a bare slab from a high camera. Materials: painted concrete (warm grey, rain streaks), galvanised steel (cool light grey).
  let area = 0; for (let i = 0; i < poly.length; i++) { const A = poly[i], B = poly[(i + 1) % poly.length]; area += A[0] * B[1] - B[0] * A[1]; } area = Math.abs(area) / 2;
  const n = Math.max(R.itemsMin, Math.min(R.itemsMax, Math.round(area / R.areaPerItem)));
  const base = roofY + 0.05;
  const spot = (clear) => { for (let t = 0; t < 16; t++) { const x = minx + rng() * (maxx - minx), y = miny + rng() * (maxy - miny); if (inPoly(x, y, poly) && edgeDist(x, y, poly) > clear) return [x, -y]; } return null; };
  const streaks = (wx, wz, w, d, h, ry) => {   // rain streaks: thin dark strips down the faces of a concrete block
    const c = Math.cos(ry), s = Math.sin(ry);
    for (let k = 0; k < 3; k++) {
      const u = (rng() - 0.5) * w * 0.8, sh = h * (0.4 + rng() * 0.5), face = rng() < 0.5 ? 1 : -1;
      box(0.07 + rng() * 0.08, sh, 0.03, DS.streak, wx + u * c + face * (d / 2 + 0.01) * s, base + h - sh, wz - u * s + face * (d / 2 + 0.01) * c, ry);
    }
  };
  // galvanised tin sheet patches laid on the roof membrane (corrugation = thin ribs), plus paler repair patches
  const tins = R.tinMin + Math.floor(rng() * (R.tinMax - R.tinMin + 1)) + Math.min(6, Math.floor(area / 400));
  for (let k = 0; k < tins; k++) {
    const p = spot(1.2); if (!p) continue; const w = 2.2 + rng() * 2.4, d = 1.4 + rng() * 1.6, ry = rng() * 3.1, c = Math.cos(ry), s = Math.sin(ry);
    box(w, 0.04, d, DS.tin, p[0], base, p[1], ry);
    for (let r = 0; r < 6; r++) { const u = (r - 2.5) * (w / 6); box(w / 14, 0.035, d, DS.tinRib, p[0] + u * c, base + 0.04, p[1] - u * s, ry); }
  }
  for (let k = 0, np = Math.max(R.patches, Math.min(24, Math.round(area / R.patchPerArea))); k < np; k++) {   // m45: tar repair patches scale with the roof area
     const p = spot(1.0); if (p) box(1.5 + rng() * 3, 0.02, 1.2 + rng() * 2.5, DS.patch[Math.floor(rng() * DS.patch.length)], p[0], base, p[1], rng() * 3.1); }
  for (let k = 0; k < n; k++) {
    const p = spot(1.8); if (!p) continue;
    const wx = p[0], wz = p[1], r = k === 0 ? 0 : k === 1 ? R.plant - 0.01 : k === 2 ? 0.99 : rng();
    if (r < R.tank) {                          // water tank on a steel stand (galvanised ring bands, domed lid, ladder)
      const rad = 0.8 + rng() * 0.5, h = 1.4 + rng() * 0.7, col = DS.tanks[Math.floor(rng() * DS.tanks.length)];
      for (const [lx, lz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) box(0.1, 1.0, 0.1, DS.steel, wx + lx * rad * 0.62, base, wz + lz * rad * 0.62);
      box(rad * 1.9, 0.1, rad * 1.9, DS.steel, wx, base + 0.95, wz);
      for (const [lx, lz] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) box(Math.abs(lz) ? 0.05 : 0.04, 0.05, Math.abs(lz) ? 0.04 : 0.05, DS.steel, wx + lx * rad * 0.6, base + 0.5, wz + lz * rad * 0.6);
      cyl(rad, rad, h, 14, col, wx, base + 1.05, wz); cyl(rad * 0.85, rad, 0.18, 14, col, wx, base + 1.05 + h, wz);
      for (const f of [0.3, 0.7]) cyl(rad * 1.02, rad * 1.02, 0.07, 14, DS.tinRib, wx, base + 1.05 + h * f, wz);
      box(0.08, 0.5, 0.08, DS.steel, wx + rad * 0.5, base + 1.05 + h + 0.18, wz);
      box(0.06, h + 1.0, 0.04, DS.steel, wx + rad + 0.04, base, wz);   // ladder rail
    } else if (r < R.antenna) {                // mast with cross arms and guy-less tip
      const h = 4 + rng() * 6;
      cyl(0.04, 0.05, h, 5, DS.steel, wx, base, wz);
      for (let a = 0; a < 3; a++) box(0.9 - a * 0.2, 0.04, 0.04, DS.steel, wx, base + h * (0.55 + a * 0.15), wz, rng() * 3);
      box(0.3, 0.3, 0.3, DS.steel, wx, base, wz);
    } else if (r < R.dish) {                   // satellite dish tilted towards the sky, on a short arm
      const rad = 0.35 + rng() * 0.3, yaw = rng() * 6.28;
      cyl(0.04, 0.04, 0.9, 5, DS.steel, wx, base, wz);
      roofParts.push(part(new T.SphereGeometry(rad, 10, 4, 0, 6.2832, 0, 0.9), DS.dish[Math.floor(rng() * DS.dish.length)], place(wx, base + 0.95, wz, yaw, 0.8)));
    } else if (r < R.plant) {                  // roof condenser units in a row, fan grille on top, pipe run along the back
      const m = 2 + Math.floor(rng() * 3), ry = rng() * 3.1, c = Math.cos(ry), s = Math.sin(ry);
      box(m * 1.5 + 0.2, 0.06, 0.12, DS.steel, wx - 0.3 * s, base + 0.08, wz - 0.3 * c, ry);
      for (let a = 0; a < m; a++) {
        const w = 0.8 + rng() * 0.5, ox = (a - (m - 1) / 2) * 1.5, hh = 0.7 + rng() * 0.4;
        box(w, hh, 0.8, DS.ac[Math.floor(rng() * DS.ac.length)], wx + ox * c, base, wz - ox * s, ry);
        cyl(0.28, 0.28, 0.05, 10, DS.acFan, wx + ox * c, base + hh + 0.01, wz - ox * s);
      }
    } else {                                   // stair head: concrete box with door, lip (cornice) and rain streaks
      const w = 2.2 + rng() * 1.8, d = 1.8 + rng() * 1.2, h = 2.3 + rng() * 0.6, ry = rng() * 3.1, c = Math.cos(ry), s = Math.sin(ry);
      box(w, h, d, concrete, wx, base, wz, ry); box(w + 0.4, 0.14, d + 0.4, DS.coping, wx, base + h, wz, ry);
      box(0.9, 1.9, 0.06, DS.door, wx + (d / 2 + 0.02) * s, base, wz + (d / 2 + 0.02) * c, ry);
      box(w + 0.5, 0.06, d + 0.5, DS.coping, wx, base + h + 0.14, wz, ry);
      streaks(wx, wz, w, d, h, ry);
    }
  }
}

/** Merge everything collected into one mesh. Call once after all slice buildings are done. */
export function flushRoofDetail(scene) {
  if (!roofParts.length) return;
  const g = mergeGeometries(roofParts);
  const col = new Float32Array(g.attributes.position.count * 3); let o = 0;
  for (const p of roofParts) { col.set(p.attributes.color.array, o); o += p.attributes.color.array.length; }
  g.setAttribute('color', new T.BufferAttribute(col, 3));
  const mat = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0.05 });
  onTick(st => mat.color.copy(st.facadeColor).multiplyScalar(1.5).addScalar(0.18));
  const mesh = new T.Mesh(g, mat); mesh.userData.noShadow = true;   // perf2: roof clutter (34k triangles) cast nothing worth a second pass; and only the part in view is drawn (tileCull)
  tileCull(mesh, 40); scene.add(mesh);
  console.log(`[detail] roof pieces ${roofParts.length}, ${g.attributes.position.count / 3 | 0} triangles`);
  roofParts.length = 0;
}

// ------------------------------------------------------------------------------------------------ skyline
function glassTex(lit) {
  const c = document.createElement('canvas'); c.width = 64; c.height = 256; const x = c.getContext('2d');
  x.fillStyle = lit ? '#000' : '#9fb4c8'; x.fillRect(0, 0, 64, 256);
  const r = mulberry32(lit ? 5 : 9);
  for (let j = 0; j < 64; j++) for (let i = 0; i < 8; i++) {
    if (lit) { if (r() < 0.55) { x.fillStyle = r() < 0.7 ? '#ffd890' : '#bfe6ff'; x.fillRect(i * 8 + 1, j * 4 + 1, 6, 2); } }
    else { x.fillStyle = r() < 0.5 ? '#6f8aa6' : '#4d6580'; x.fillRect(i * 8 + 1, j * 4 + 1, 6, 2); }
  }
  const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.wrapS = t.wrapT = T.RepeatWrapping; t.anisotropy = 4; return t;
}

/** Glass towers on the horizon, ahead of the spawn. They sit inside the fog range so haze eats them, crowns glow at dusk/night. */
export function addSkyline(scene, spawn) {
  const K = DS.skyline, towers = [], rng = mulberry32(K.seed);
  for (let i = 0; i < K.count; i++) {
    const ang = spawn.a + (i - (K.count - 1) / 2) * K.spread + (rng() - 0.5) * 0.12, dist = K.distMin + rng() * (K.distMax - K.distMin);
    const x = spawn.x + Math.cos(ang) * dist, y = spawn.y + Math.sin(ang) * dist;
    towers.push({ x, y, h: K.hMin + rng() * (K.hMax - K.hMin), w: K.wMin + rng() * (K.wMax - K.wMin), shape: i % 3 });
  }
  const walls = [], crowns = [], reds = [];
  for (const t of towers) {
    const gy = ground(t.x, t.y) - 2, z = -t.y, hw = t.w / 2;
    const rot = rng() * 0.5;
    const body = t.shape === 1 ? new T.CylinderGeometry(hw, hw * 1.08, t.h, 14, 1) : new T.BoxGeometry(t.w, t.h, t.w * (0.8 + rng() * 0.3));
    const uvScale = (t.shape === 1 ? 2 : 1) * (t.w / 28);
    const uv = body.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * uvScale * 2, uv.getY(i) * t.h / 64);
    body.applyMatrix4(place(t.x, gy + t.h / 2, z, rot)); walls.push(body);
    let top = gy + t.h;
    if (t.shape === 2) { const g2 = new T.BoxGeometry(t.w * 0.6, t.h * 0.12, t.w * 0.6); uv_(g2); g2.applyMatrix4(place(t.x, top + t.h * 0.06, z, rot)); walls.push(g2); top += t.h * 0.12; }
    const crown = new T.BoxGeometry(t.w * 0.92, 1.6, t.w * 0.92); crown.applyMatrix4(place(t.x, top - 0.7, z, rot)); crowns.push(crown);
    const spire = new T.CylinderGeometry(0.4, 0.7, t.h * 0.1, 5); spire.applyMatrix4(place(t.x, top + t.h * 0.05, z)); walls.push(spire);
    reds.push(t.x, top + t.h * 0.1 + 1, z);
  }
  function uv_(g) { const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 1.2, uv.getY(i) * 2); }
  const day = glassTex(false), lit = glassTex(true);
  const mat = new T.MeshStandardMaterial({ map: day, emissiveMap: lit, emissive: 0xffffff, color: 0xffffff, roughness: 0.25, metalness: 0.5, envMapIntensity: 0.6 });
  registerLight(mat, 0.9);
  onTick(st => { mat.color.copy(st.facadeColor).multiplyScalar(0.8); mat.color.r += 0.03; mat.color.g += 0.1; mat.color.b += 0.2; });
  const m = new T.Mesh(mergeGeometries(walls), mat); m.userData.noShadow = true; m.frustumCulled = false; scene.add(m);
  const cm = new T.MeshStandardMaterial({ color: 0x1a1a22, emissive: 0xfff0cc, emissiveIntensity: 0 }); registerLight(cm, 2.6);
  const c = new T.Mesh(mergeGeometries(crowns), cm); c.userData.noShadow = true; scene.add(c);
  const lg = new T.BufferGeometry(); lg.setAttribute('position', new T.Float32BufferAttribute(reds, 3));
  const lm = new T.PointsMaterial({ color: 0xff2030, size: 6, sizeAttenuation: true, transparent: true, opacity: 0.9 });
  scene.add(new T.Points(lg, lm)); let tk = 0; onTick(() => { tk++; lm.size = (tk % 40 < 20) ? 6 : 1.5; });
  console.log(`[detail] skyline towers ${towers.length}`);
}
