// Slice street detail (card m12): manhole covers, tactile kerb-ramp slabs and a few market stalls with tarps.
// Everything sits on the pavement or road of the slice only; counts, sizes and colours are SETTINGS.props.
import * as T from '../vendor/three.module.min.js';
import { Q } from './quality.js';
import { D, ground, roadWidth, roadDist, hitsBuilding, addHard } from './world.js';
import { inSlice } from './streetkit.js';
import { registerTint } from './daycycle.js';
import { SETTINGS } from './settings.js';
import { mulberry32 } from './geom.js';
import * as M from './props-models.js';
import { addStreetWear } from './street-wear.js';
import { decalMesh } from './decals.js';

const WALK = /footway|path|steps|pedestrian/;

export function addSliceProps(scene, ctx) {
  const P = SETTINGS.props, rng = mulberry32(0x5A11CE), dummy = new T.Object3D();
  const keep = ctx.lamps.concat(ctx.trees, ctx.bollards, ctx.bins, ctx.stops).map(m => [m.elements[12], -m.elements[14]]);
  const nearKeep = (x, y, r) => { for (const k of keep) if (Math.hypot(k[0] - x, k[1] - y) < r) return true; return false; };

  // junction nodes of the slice: any vertex shared by 3+ road arms
  const arms = new Map();
  for (const r of D.R) {
    if (WALK.test(r.t)) continue;
    r.p.forEach((q, i) => { const key = Math.round(q[0]) + ',' + Math.round(q[1]); const e = arms.get(key) || { x: q[0], y: q[1], n: 0, list: [] }; e.n += (i === 0 || i === r.p.length - 1) ? 1 : 2; e.list.push([r, i]); arms.set(key, e); });
  }
  const junctions = [...arms.values()].filter(e => e.n >= 3);   // look3: every junction of the map (was the slice's)
  const nearJ = (x, y, r) => junctions.some(j => Math.hypot(j.x - x, j.y - y) < r);

  const place = (list, x, y, rotY, sc = 1, lift = 0.05) => { dummy.position.set(x, ground(x, y) + lift, -y); dummy.rotation.set(0, rotY, 0); dummy.scale.set(sc, sc, sc); dummy.updateMatrix(); list.push(dummy.matrix.clone()); };
  const roads = D.R.filter(r => !WALK.test(r.t) && roadWidth(r) >= 5 && !/service/.test(r.t));   // wide1: a service alley widened to 6 m keeps no benches or planters

  // ---- manhole covers: on the carriageway between the wheel tracks, and a few smaller ones on the pavement ----
  const holes = [];
  const MH = P.manholes;
  for (const r of roads) {
    const hw = roadWidth(r) / 2; let acc = rng() * MH.spacing, k = 0;
    for (let i = 0; i < r.p.length - 1; i++) {
      const a = r.p[i], b = r.p[i + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]), ux = (b[0] - a[0]) / L, uy = (b[1] - a[1]) / L;
      for (let d = MH.spacing - acc; d < L; d += MH.spacing, k++) {
        const cx = a[0] + ux * d, cy = a[1] + uy * d;
        if (nearJ(cx, cy, 11) || holes.length >= MH.limit) continue;   // look3: manholes along every street
        const onPave = k % 3 === 2, side = k % 2 ? 1 : -1, off = onPave ? hw + 1.5 : side * hw * 0.5;
        const px = cx - uy * off * (onPave ? side : 1), py = cy + ux * off * (onPave ? side : 1);
        if (onPave && (hitsBuilding(px, py) || roadDist(px, py) < 0.6 || roadDist(px, py) > 2.4 || nearKeep(px, py, 1.2))) continue;
        place(holes, px, py, rng() * 6.28, onPave ? MH.size * 0.75 : MH.size, 0.06);
      }
      acc = (acc + L) % MH.spacing;
    }
  }
  const holeTex = M.manholeTexture();
  const holeMat = new T.MeshStandardMaterial({ map: holeTex, transparent: true, alphaTest: 0.5, roughness: 0.55, metalness: 0.3, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6 });
  registerTint(holeMat, 0xffffff);
  if (holeTex.userData && holeTex.userData.bump) { holeMat.bumpMap = holeTex.userData.bump; holeMat.bumpScale = 3.0; }   // look2c: raised cast frame, cut grooves
  const holeGeo = new T.PlaneGeometry(1, 1); holeGeo.rotateX(-Math.PI / 2);
  const holeMesh = decalMesh(holeGeo, holeMat, holes);   // look3: one tile-culled mesh (decals.js)

  // ---- tactile kerb-ramp slabs: both kerbs of every slice junction arm, just before the crossing ----
  const ramps = [], RP = P.ramps;
  for (const j of junctions) for (const [r, i] of j.list) {
    const hw = roadWidth(r) / 2;
    for (const dir of [1, -1]) {
      const o = r.p[i + dir]; if (!o) continue;
      const L = Math.hypot(o[0] - j.x, o[1] - j.y); if (L < RP.farFromJunction + 2) continue;
      const ux = (o[0] - j.x) / L, uy = (o[1] - j.y) / L;
      for (const side of [-1, 1]) {
        const off = hw + RP.depth / 2 + 0.04, cx = j.x + ux * RP.farFromJunction, cy = j.y + uy * RP.farFromJunction;
        const px = cx - uy * off * side, py = cy + ux * off * side;
        if (ramps.length >= RP.limit || hitsBuilding(px, py) || roadDist(px, py) > 1.4 || nearKeep(px, py, 1.0)) continue;
        place(ramps, px, py, Math.atan2(uy, ux), 1, 0.07);
      }
    }
  }
  const rampMat = new T.MeshStandardMaterial({ map: M.tactileTexture(), roughness: 0.8, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6 });
  registerTint(rampMat, 0xffffff);
  const rampGeo = new T.PlaneGeometry(RP.width, RP.depth); rampGeo.rotateX(-Math.PI / 2);
  const rampMesh = decalMesh(rampGeo, rampMat, ramps);

  // ---- market stalls with tarps along the slice street ----
  const stalls = [], tarps = [], ST = P.stalls, STN = ST.count * (Q.cfg && Q.cfg.tier === 'high' ? 2 : 1), names = SETTINGS.infill.roads;
  for (const r of D.R) {
    if (!names.includes(r.n) || WALK.test(r.t)) continue;
    const hw = roadWidth(r) / 2; let n = 0;
    for (let i = 0; i < r.p.length - 1 && stalls.length < STN; i++) {
      const a = r.p[i], b = r.p[i + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]), ux = (b[0] - a[0]) / L, uy = (b[1] - a[1]) / L;
      for (let d = 10 + rng() * 8; d < L - 6 && stalls.length < STN; d += ST.spacing * (0.8 + 0.4 * rng()), n++) {
        const side = n % 2 ? 1 : -1, cx = a[0] + ux * d, cy = a[1] + uy * d;
        if (!inSlice(cx, cy) || nearJ(cx, cy, 14)) continue;
        const off = hw + 1.0 + ST.depth / 2 + 0.05, px = cx - uy * off * side, py = cy + ux * off * side;
        const corners = [[1, 1], [1, -1], [-1, 1], [-1, -1]].every(([u, v]) => { const qx = px + ux * u * (ST.width / 2 + 0.2) - uy * v * side * (ST.depth / 2 + 0.3), qy = py + uy * u * (ST.width / 2 + 0.2) + ux * v * side * (ST.depth / 2 + 0.3); return !hitsBuilding(qx, qy) && roadDist(qx, qy) > 0.3; });
        if (!corners || nearKeep(px, py, ST.minLampGap + ST.width / 2 - 0.4)) continue;
        place(stalls, px, py, Math.atan2(uy * side, ux * side), 1, 0.04);
      }
    }
  }
  const stallMat = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, metalness: 0.1 }); registerTint(stallMat, 0xffffff);
  const tarpMat = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, side: T.DoubleSide }); registerTint(tarpMat, 0xffffff);
  const stallMesh = new T.InstancedMesh(M.stallGeo(), stallMat, Math.max(1, stalls.length));
  const tarpMesh = new T.InstancedMesh(M.tarpGeo(), tarpMat, Math.max(1, stalls.length));
  const col = new T.Color();
  for (const m of stalls) addHard(m.elements[12], -m.elements[14], 1.1, 'stall');   // market stall: table and tarp posts
  stalls.forEach((m, i) => { stallMesh.setMatrixAt(i, m); tarpMesh.setMatrixAt(i, m); tarpMesh.setColorAt(i, col.set(ST.tarps[i % ST.tarps.length])); });

  if (holes.length) scene.add(holeMesh); if (ramps.length) scene.add(rampMesh);
  for (const [mesh, list] of [[stallMesh, stalls], [tarpMesh, stalls]]) {
    mesh.count = list.length; list.forEach((m, i) => mesh.setMatrixAt(i, m)); mesh.instanceMatrix.needsUpdate = true;
    if (mesh === tarpMesh) { stalls.forEach((m, i) => tarpMesh.setColorAt(i, col.set(ST.tarps[i % ST.tarps.length]))); if (tarpMesh.instanceColor) tarpMesh.instanceColor.needsUpdate = true; }
    mesh.computeBoundingSphere && mesh.computeBoundingSphere();
    if (list.length) scene.add(mesh);
  }
  const p3 = l => l.map(m => [m.elements[12], m.elements[13], m.elements[14]]);
  Object.assign(window.__propsDbg || (window.__propsDbg = {}), { holes: p3(holes), ramps: p3(ramps), stalls: p3(stalls) });
  addStreetWear(scene, { roads, nearKeep, nearJ });
  console.log(`[street] slice detail: manholes ${holes.length}, kerb ramps ${ramps.length}, stalls ${stalls.length}, junctions ${junctions.length}`);
}

// Street trees for the slice street itself (the avenue rule only plants beside roads >= 11 m wide). Slim palms mostly,
// a rain tree now and then, on the lamp line, never beside a lamp, a junction or a kit shop door.
export function sliceTrees(lamps) {
  const P = SETTINGS.props.sliceTrees, rng = mulberry32(0x7EE5), dummy = new T.Object3D(), out = [];
  const lp = lamps.map(m => [m.elements[12], -m.elements[14]]);
  const J = [];
  for (const r of D.R) { if (WALK.test(r.t)) continue; for (const i of [0, r.p.length - 1]) if (inSlice(r.p[i][0], r.p[i][1])) J.push(r.p[i]); }
  for (const r of D.R) {
    if (!SETTINGS.infill.roads.includes(r.n) || WALK.test(r.t)) continue;
    const hw = roadWidth(r) / 2; let n = 0;
    for (let i = 0; i < r.p.length - 1; i++) {
      const a = r.p[i], b = r.p[i + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]), ux = (b[0] - a[0]) / L, uy = (b[1] - a[1]) / L;
      for (let d = 6 + rng() * 6; d < L - 6; d += P.spacing * (0.8 + 0.4 * rng()), n++) {
        const side = n % 2 ? 1 : -1, cx = a[0] + ux * d, cy = a[1] + uy * d;
        if (!inSlice(cx, cy) || J.some(q => Math.hypot(q[0] - cx, q[1] - cy) < P.junctionClear)) continue;
        const off = hw + P.offset, px = cx - uy * off * side, py = cy + ux * off * side;
        if (hitsBuilding(px, py) || roadDist(px, py) < 0.3 || roadDist(px, py) > 2.2 || lp.some(q => Math.hypot(q[0] - px, q[1] - py) < P.lampClear)) continue;
        const kind = pickKind(SETTINGS.trees.mix.slice, rng());
        dummy.position.set(px, ground(px, py), -py); dummy.rotation.set(0, rng() * 6.28, 0);
        const sc = P.scale * (0.9 + rng() * 0.25); dummy.scale.set(sc, sc * (0.95 + rng() * 0.15), sc); dummy.updateMatrix();
        out.push({ m: dummy.matrix.clone(), kind });
      }
    }
  }
  return out;
}

export function pickKind(mix, u) { let a = 0; for (const k of Object.keys(mix)) { a += mix[k]; if (u < a) return k; } return 'broad'; }
