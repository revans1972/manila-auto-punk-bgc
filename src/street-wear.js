// Street furniture and wear for the slice (card m46). Everything is instanced; counts and sizes live in SETTINGS.wear.
// MATERIALS: benches = cast-concrete end slabs + oiled hardwood slats; planter boxes = painted concrete with dark soil and glossy shrubs;
//   drain grates = cast iron on a concrete frame; patched asphalt = fresher, darker, finer-grained tarmac with a bright cut seam;
//   oily lane centre = engine oil dripped between the wheel tracks (near-black, glossy: it only shows as a sheen when the low sun
//   or a lamp slides across it); kerb chips = broken concrete edges, pale on the fresh break, dark in the notch.
// LIGHT: morning sun (daycycle, low, warm-white) and at night sodium-style street lamps (~2200 K, see SETTINGS.night.lampKelvin).
//   Decals are lit by the scene lights like every other surface (registerTint), they add no light of their own.
// CAMERA: judged from a low free-cam (1.7 m up, 60 deg lens, 15-25 m back) in landscape 844x390, not from the chase cam.
// BGC stays clean and modern: no cables, no rubbish, no clutter beyond the furniture below.
import * as T from '../vendor/three.module.min.js';
import { ground, roadWidth, roadDist, hitsBuilding, addHard } from './world.js';
import { inSlice } from './streetkit.js';
import { decalMesh } from './decals.js';
import { registerTint } from './daycycle.js';
import { SETTINGS } from './settings.js';
import { mulberry32 } from './geom.js';
import { paint, mergeColoured, rbox } from './props-models.js';

const nrm = g => (g.index ? g.toNonIndexed() : g);
const mv = (g, x, y, z) => { g.translate(x, y, z); return g; };

export function benchGeo(W) {
  const parts = [];
  for (const s of [-1, 1]) parts.push(paint(mv(rbox(0.12, 0.42, 0.44, 0.02, 0.03), s * 0.72, 0.21, 0), W.bench.slab, y => 0.85 + 0.3 * y));
  for (let i = 0; i < 4; i++) parts.push(paint(mv(new T.BoxGeometry(1.76, 0.045, 0.085), 0, 0.45, -0.17 + i * 0.115), W.bench.wood, () => 0.9 + 0.2 * ((i * 37) % 5) / 5));
  for (let i = 0; i < 2; i++) parts.push(paint(mv(new T.BoxGeometry(1.76, 0.1, 0.04), 0, 0.72 + i * 0.14, -0.2), W.bench.wood, () => 0.95));
  for (const s of [-1, 1]) parts.push(paint(mv(new T.BoxGeometry(0.06, 0.4, 0.05), s * 0.72, 0.65, -0.2), W.bench.slab));
  return mergeColoured(parts.map(nrm));
}
export function planterGeo(W) {
  const P = W.planter, parts = [];
  parts.push(paint(mv(rbox(1.7, 0.55, 0.62, 0.035, 0.07), 0, 0.275, 0), P.box, y => 0.8 + 0.3 * y));
  parts.push(paint(mv(rbox(1.7, 0.05, 0.66, 0.012, 0.03), 0, 0.575, 0), P.rim));
  parts.push(paint(mv(new T.BoxGeometry(1.5, 0.04, 0.44), 0, 0.56, 0), P.soil));
  const rnd = mulberry32(0x91A7);
  for (let i = 0; i < 6; i++) {
    const s = new T.IcosahedronGeometry(1, 0); const r = 0.2 + rnd() * 0.13;
    s.scale(r, r * (0.8 + rnd() * 0.3), r); s.translate(-0.62 + i * 0.25 + (rnd() - 0.5) * 0.06, 0.74 + rnd() * 0.12, (rnd() - 0.5) * 0.14);
    parts.push(paint(s, i % 3 === 1 ? P.leafLight : P.leaf, y => 0.7 + 0.5 * Math.min(1, Math.max(0, (y - 0.55) / 0.5))));
  }
  return mergeColoured(parts.map(nrm));
}

const cv = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
const tex = c => { const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 4; return t; };
function patchTex() {
  const c = cv(128, 96), x = c.getContext('2d'), r = mulberry32(5);
  x.fillStyle = 'rgba(36,37,41,0.82)'; x.beginPath(); x.moveTo(6, 8); x.lineTo(120, 4); x.lineTo(124, 88); x.lineTo(4, 92); x.closePath(); x.fill();
  for (let i = 0; i < 700; i++) { const v = 30 + r() * 40 | 0; x.fillStyle = `rgba(${v},${v},${v + 3},0.5)`; x.fillRect(6 + r() * 114, 8 + r() * 80, 1.6, 1.6); }
  x.strokeStyle = 'rgba(120,121,126,0.75)'; x.lineWidth = 2.2; x.stroke();
  return tex(c);
}
function oilTex() {
  const c = cv(256, 32), x = c.getContext('2d'), r = mulberry32(9);
  for (let i = 0; i < 26; i++) { const cx = 10 + r() * 236, rw = 14 + r() * 40, rh = 3 + r() * 6, cy = 16 + (r() - 0.5) * 7; const g = x.createRadialGradient(cx, cy, 0, cx, cy, rw); g.addColorStop(0, 'rgba(0,0,0,0.85)'); g.addColorStop(1, 'rgba(0,0,0,0)'); x.save(); x.translate(cx, cy); x.scale(1, rh / rw); x.translate(-cx, -cy); x.fillStyle = g; x.beginPath(); x.arc(cx, cy, rw, 0, 6.29); x.fill(); x.restore(); }
  x.globalCompositeOperation = 'destination-in'; const m = x.createLinearGradient(0, 0, 256, 0); m.addColorStop(0, 'rgba(0,0,0,0)'); m.addColorStop(0.12, '#000'); m.addColorStop(0.88, '#000'); m.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = m; x.fillRect(0, 0, 256, 32);
  return tex(c);
}
function drainTex() {
  const c = cv(128, 48), x = c.getContext('2d');
  x.fillStyle = '#7d7b75'; x.fillRect(0, 0, 128, 48); x.fillStyle = '#17181b'; x.fillRect(5, 5, 118, 38);
  x.fillStyle = '#4a4c52'; for (let i = 0; i < 9; i++) x.fillRect(9 + i * 12.5, 6, 5, 36);
  x.fillStyle = '#34363b'; x.fillRect(5, 22, 118, 4);
  return tex(c);
}
function chipTex() {
  const c = cv(64, 48), x = c.getContext('2d');
  x.fillStyle = 'rgba(205,203,194,0.95)'; x.beginPath(); x.moveTo(3, 30); x.lineTo(14, 8); x.lineTo(30, 14); x.lineTo(40, 4); x.lineTo(58, 22); x.lineTo(46, 42); x.lineTo(20, 44); x.closePath(); x.fill();
  x.fillStyle = 'rgba(40,38,36,0.9)'; x.beginPath(); x.moveTo(16, 24); x.lineTo(26, 16); x.lineTo(42, 22); x.lineTo(38, 34); x.lineTo(22, 36); x.closePath(); x.fill();
  return tex(c);
}

const ALL = () => true;   // look3: wear decals are laid along every street of the map (benches and planters stay on the slice street: modelled meshes, budget)
export function addStreetWear(scene, ctx) {
  const W = SETTINGS.wear, rng = mulberry32(0xB3A6C1), dummy = new T.Object3D();
  const { roads, nearKeep, nearJ } = ctx;
  const mk = () => [];
  const L = { bench: mk(), planter: mk(), patch: mk(), oil: mk(), drain: mk(), chip: mk() };
  const taken = [];   // furniture already placed here, so two never share a spot
  const free = (x, y, r) => !nearKeep(x, y, r) && !taken.some(q => Math.hypot(q[0] - x, q[1] - y) < r);
  const put = (list, x, y, rotY, sx, sz, lift) => { dummy.position.set(x, ground(x, y) + lift, -y); dummy.rotation.set(0, rotY, 0); dummy.scale.set(sx, 1, sz); dummy.updateMatrix(); list.push(dummy.matrix.clone()); };
  const surf = (list, x, y, ux, uy, w, d, lift) => put(list, x, y, Math.atan2(uy, ux), w, d, lift);   // plane long side along x -> road direction

  const seg = (r, f) => {   // walk a road in slice; f(cx, cy, ux, uy, hw, k)
    const hw = roadWidth(r) / 2; let k = 0;
    for (let i = 0; i < r.p.length - 1; i++) {
      const a = r.p[i], b = r.p[i + 1], len = Math.hypot(b[0] - a[0], b[1] - a[1]); if (len < 1) continue; const ux = (b[0] - a[0]) / len, uy = (b[1] - a[1]) / len;
      f.step = f.step || 1;
      for (let d = 2; d < len - 2; d += f.step * (0.75 + 0.5 * rng()) * (f.where ? 3 : 1), k++) {   /* look3: decals every 3rd as dense outside the slice street (triangle budget) */ const cx = a[0] + ux * d, cy = a[1] + uy * d; if ((f.where || inSlice)(cx, cy)) f(cx, cy, ux, uy, hw, k); }
    }
  };
  const sidePt = (cx, cy, ux, uy, off, side) => [cx - uy * off * side, cy + ux * off * side];

  for (const r of roads) {
    const hw = roadWidth(r) / 2, two = hw >= 3.4;
    // ---- benches + planter boxes on the pavement (facing the road) ----
    const fur = (kind, step, list, w, depth, gap, hardR) => {
      const f = (cx, cy, ux, uy, hw2, k) => {
        if (list.length >= W[kind].limit || nearJ(cx, cy, 13)) return;
        const side = rng() < 0.5 ? 1 : -1, off = hw2 + 0.5 + W[kind].inset + depth / 2;
        const [px, py] = sidePt(cx, cy, ux, uy, off, side), [qx, qy] = sidePt(cx, cy, ux, uy, off + depth / 2 + 0.7, side);
        const rd = roadDist(px, py); if (rd < W[kind].inset + 0.2 || rd > W[kind].inset + 1.4 || hitsBuilding(px, py) || hitsBuilding(qx, qy) || !free(px, py, gap)) return;
        const tx = side * uy, ty = -side * ux;   // unit vector toward the road
        put(list, px, py, Math.atan2(tx, -ty), 1, 1, 0.04); taken.push([px, py]); addHard(px, py, hardR, kind);
      };
      f.step = step; seg(r, f);
    };
    fur('bench', W.bench.spacing, L.bench, 1.8, 0.5, 5, 0.75);
    fur('planter', W.planter.spacing, L.planter, 1.7, 0.62, 4, 0.85);

    // ---- drains: cast-iron grates in the gutter beside the kerb ----
    const fd = (cx, cy, ux, uy, hw2) => {
      if (L.drain.length >= W.drain.limit || nearJ(cx, cy, 12)) return;
      const side = rng() < 0.5 ? 1 : -1, [px, py] = sidePt(cx, cy, ux, uy, hw2 - 0.34, side);
      if (roadDist(px, py) > 0.5 || taken.some(q => Math.hypot(q[0] - px, q[1] - py) < 6)) return;
      surf(L.drain, px, py, ux, uy, W.drain.w, W.drain.d, 0.065); taken.push([px, py]);
    };
    fd.step = W.drain.spacing; fd.where = ALL; seg(r, fd);

    // ---- kerb chips along the kerb top ----
    const fc = (cx, cy, ux, uy, hw2) => {
      if (L.chip.length >= W.chip.limit || nearJ(cx, cy, 9)) return;
      const side = rng() < 0.5 ? 1 : -1, [px, py] = sidePt(cx, cy, ux, uy, hw2 + W.chip.offset, side);
      if (roadDist(px, py) > 1.0 || hitsBuilding(px, py)) return;
      const s = 0.7 + rng() * 0.8; put(L.chip, px, py, rng() * 6.28, W.chip.size * s, W.chip.size * s * 0.75, W.chip.lift);
    };
    fc.step = W.chip.spacing; fc.where = ALL; seg(r, fc);

    // ---- patched asphalt: cut-and-fill repairs, mostly in the wheel tracks ----
    const fp = (cx, cy, ux, uy, hw2) => {
      if (L.patch.length >= W.patch.limit || nearJ(cx, cy, 10)) return;
      const side = rng() < 0.5 ? 1 : -1, lane = two ? hw2 * (0.28 + 0.12 * rng()) : (rng() - 0.5) * hw2 * 0.6, [px, py] = sidePt(cx, cy, ux, uy, lane, side);
      const w = W.patch.w[0] + rng() * (W.patch.w[1] - W.patch.w[0]), d = W.patch.d[0] + rng() * (W.patch.d[1] - W.patch.d[0]);
      surf(L.patch, px, py, ux, uy, w, d, 0.058);
    };
    fp.step = W.patch.spacing; fp.where = ALL; seg(r, fp);

    // ---- oily lane centre: broken streaks between the wheel tracks of each lane ----
    const fo = (cx, cy, ux, uy, hw2) => {
      if (L.oil.length >= W.oil.limit || nearJ(cx, cy, 8) || rng() < 0.28) return;
      const laneC = two ? [hw2 * 0.5, -hw2 * 0.5] : [0];
      for (const off of laneC) { const [px, py] = sidePt(cx, cy, ux, uy, off + (rng() - 0.5) * 0.18, 1); surf(L.oil, px, py, ux, uy, W.oil.len * (0.7 + rng() * 0.6), W.oil.width * (0.8 + rng() * 0.5), 0.062); }
    };
    fo.step = W.oil.spacing; fo.where = ALL; seg(r, fo);
  }

  const decal = (list, map, extra, order) => {
    const m = new T.MeshStandardMaterial(Object.assign({ map, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -6 - order, polygonOffsetUnits: -6 - order }, extra));
    registerTint(m, extra.color || 0xffffff);
    const g = new T.PlaneGeometry(1, 1); g.rotateX(-Math.PI / 2); const mesh = decalMesh(g, m, list); if (list.length) scene.add(mesh); return mesh;   // look3: one tile-culled mesh per kind, every street
  };
  const finish = (mesh, list) => { mesh.count = list.length; list.forEach((m, i) => mesh.setMatrixAt(i, m)); mesh.instanceMatrix.needsUpdate = true; mesh.userData.noReflect = true; mesh.frustumCulled = false; if (list.length) scene.add(mesh); return mesh; };
  const solid = (list, geo) => {
    const m = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.65, metalness: 0.05 }); registerTint(m, 0xffffff);
    const mesh = new T.InstancedMesh(geo, m, Math.max(1, list.length)); finish(mesh, list); mesh.frustumCulled = true; mesh.computeBoundingSphere && mesh.computeBoundingSphere(); mesh.frustumCulled = false; return mesh;
  };
  // plane long side is local X: deck the size into the matrix scale (put() passes w,d as sx,sz)
  decal(L.patch, patchTex(), { roughness: 0.95, metalness: 0 }, 0);
  decal(L.oil, oilTex(), { color: 0x0a0b10, roughness: 0.18, metalness: 0.0 }, 1);
  decal(L.drain, drainTex(), { roughness: 0.5, metalness: 0.5 }, 2);
  decal(L.chip, chipTex(), { roughness: 0.9, metalness: 0 }, 3);
  solid(L.bench, benchGeo(W)); solid(L.planter, planterGeo(W));
  console.log(`[street] wear: benches ${L.bench.length}, planters ${L.planter.length}, drains ${L.drain.length}, kerb chips ${L.chip.length}, patches ${L.patch.length}, oil streaks ${L.oil.length}`);
  Object.assign(window.__propsDbg || (window.__propsDbg = {}), { wear: Object.fromEntries(Object.entries(L).map(([k, l]) => [k, l.map(m => [m.elements[12], m.elements[13], m.elements[14]])])) });
}
