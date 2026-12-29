// Things you can knock over (card t_0b025d97): bins, bollards, traffic cones, plant pots and A-frame signs.
// Each one is an instance of a small InstancedMesh (one per 40 m cell, so frustum culling still works). When the jeepney's body touches
// one, it tips over away from the car, slides a little, and lies there. Counts and speeds: SETTINGS.knock.
import * as T from '../vendor/three.module.min.js';
import { st, SIZE } from './car.js';
import { D, ground, roadWidth, roadDist, hitsBuilding } from './world.js';
import { inSlice } from './streetkit.js';
import { registerTint } from './daycycle.js';
import { SETTINGS } from './settings.js';
import { mulberry32 } from './geom.js';
import { paint, mergeColoured } from './props-models.js';

const K = SETTINGS.knock, CELL = SETTINGS.tiles.propCell, WALK = /footway|path|steps|pedestrian/;
const all = [];                 // every knockable: { x, y, r, lift, mesh, i, m (base matrix), p, q, s, t (-1 = standing, else seconds since hit), dx, dy, spin, tall }
const grid = new Map();         // 8 m cells -> list of knockables
const active = [];
const cellKey = (x, y) => Math.floor(x / 8) * 10007 + Math.floor(y / 8);
export const knockInfo = { count: () => all.length, down: () => all.filter(k => k.t >= 0).length, kinds: {} };

const MAT = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.05, side: T.DoubleSide }); registerTint(MAT, 0xffffff);

/** one set of identical props: matrices (world), shared geometry + material. radius = body radius for the touch test, lift = how far the middle sits above the ground when lying */
export function registerKnock(scene, kind, geo, mat, matrices, radius, lift, tall = true) {
  const cells = new Map();
  for (const m of matrices) { const e = m.elements, key = Math.floor(e[12] / CELL) * 10007 + Math.floor(e[14] / CELL); (cells.get(key) || cells.set(key, []).get(key)).push(m); }
  for (const list of cells.values()) {
    const mesh = new T.InstancedMesh(geo, mat, list.length); mesh.name = 'knock-' + kind;
    list.forEach((m, i) => {
      mesh.setMatrixAt(i, m); const p = new T.Vector3(), q = new T.Quaternion(), s = new T.Vector3(); m.decompose(p, q, s);
      const k = { kind, x: p.x, y: -p.z, r: radius * s.x, lift, mesh, i, m: m.clone(), p, q, s, t: -1, dx: 0, dz: 0, spin: 0, tall };
      all.push(k); const key = cellKey(k.x, k.y); (grid.get(key) || grid.set(key, []).get(key)).push(k);
    });
    mesh.instanceMatrix.needsUpdate = true; mesh.computeBoundingSphere(); scene.add(mesh);
  }
  knockInfo.kinds[kind] = (knockInfo.kinds[kind] || 0) + matrices.length;
}

// ---------- the new prop models (vertex coloured, bevelled: no bare boxes) ----------
function coneGeo() {
  const parts = [];
  parts.push(paint(new T.BoxGeometry(0.42, 0.035, 0.42), 0x24262c).translate(0, 0.018, 0));
  parts.push(paint(new T.CylinderGeometry(0.035, 0.15, 0.62, 8, 1, true), 0xf0621d).translate(0, 0.35, 0));
  parts.push(paint(new T.CylinderGeometry(0.075, 0.11, 0.1, 8, 1, true), 0xf4f1e8).translate(0, 0.39, 0));
  parts.push(paint(new T.CylinderGeometry(0.1, 0.13, 0.08, 8, 1, true), 0xf4f1e8).translate(0, 0.22, 0));
  parts.push(paint(new T.SphereGeometry(0.042, 8, 5), 0xf0621d).translate(0, 0.66, 0));
  return mergeColoured(parts);
}
function potGeo() {
  const parts = [];
  parts.push(paint(new T.CylinderGeometry(0.26, 0.17, 0.42, 8), 0xb4643c, (y) => 0.8 + 0.4 * Math.min(1, y / 0.42)).translate(0, 0.21, 0));
  parts.push(paint(new T.TorusGeometry(0.26, 0.035, 4, 10).rotateX(Math.PI / 2), 0xa4562f).translate(0, 0.42, 0));
  parts.push(paint(new T.CylinderGeometry(0.23, 0.23, 0.02, 8), 0x3a2a1c).translate(0, 0.4, 0));
  const leaf = [0x2f7d3a, 0x3f9a45, 0x276a33];
  for (let i = 0; i < 5; i++) { const a = i / 5 * 6.28, g = new T.SphereGeometry(0.19 + (i % 3) * 0.03, 6, 4); g.scale(1, 1.25, 1); g.translate(Math.cos(a) * 0.13, 0.62 + (i % 3) * 0.1, Math.sin(a) * 0.13); parts.push(paint(g, leaf[i % 3])); }
  parts.push(paint(new T.SphereGeometry(0.24, 7, 5).translate(0, 0.78, 0), 0x3f9a45));
  return mergeColoured(parts);
}
function signGeo() {   // chalk-board A-frame: two legs and a board on each side, hinged at the top
  const parts = [], tilt = 0.2;
  for (const s of [-1, 1]) {
    const board = new T.BoxGeometry(0.62, 0.9, 0.035); board.rotateX(s * tilt); board.translate(0, 0.46, s * 0.17); parts.push(paint(board, 0x23302b));
    const frame = new T.BoxGeometry(0.68, 0.96, 0.025); frame.rotateX(s * tilt); frame.translate(0, 0.46, s * 0.175); parts.push(paint(frame, 0xc88a3a));
    const chalk = new T.BoxGeometry(0.46, 0.06, 0.012); chalk.rotateX(s * tilt); chalk.translate(0, 0.62, s * 0.2 + s * 0.02); parts.push(paint(chalk, 0xf2efe6));
    const chalk2 = new T.BoxGeometry(0.34, 0.04, 0.012); chalk2.rotateX(s * tilt); chalk2.translate(0, 0.48, s * 0.2 + s * 0.018); parts.push(paint(chalk2, 0xf2c64a));
  }
  return mergeColoured(parts);
}
export const KNOCK_GEO = { cone: null, pot: null, sign: null };
const geoOf = kind => KNOCK_GEO[kind] || (KNOCK_GEO[kind] = kind === 'cone' ? coneGeo() : kind === 'pot' ? potGeo() : signGeo());
const R_OF = { cone: [0.2, 0.15], pot: [0.28, 0.24], sign: [0.34, 0.12] };

/** place a set of props at {x, y, rot} spots (map metres) */
export function addKnockSet(scene, kind, spots, scale = 1) {
  const o = new T.Object3D(), list = [];
  for (const s of spots) { o.position.set(s.x, ground(s.x, s.y) + 0.02, -s.y); o.rotation.set(0, s.rot || 0, 0); o.scale.setScalar(scale * (s.s || 1)); o.updateMatrix(); list.push(o.matrix.clone()); }
  if (list.length) registerKnock(scene, kind, geoOf(kind), MAT, list, R_OF[kind][0] * scale, R_OF[kind][1] * scale, kind !== 'sign');
}

/** pots, signs and cones along the pavement edge of the slice street(s) */
export function addKnockProps(scene, ctx) {
  const rng = mulberry32(0xC0DE5), keep = ctx.lamps.concat(ctx.trees, ctx.stops).map(m => [m.elements[12], -m.elements[14]]);
  const near = (x, y, r) => keep.some(k => Math.hypot(k[0] - x, k[1] - y) < r);
  const spots = { cone: [], pot: [], sign: [] }, order = ['pot', 'sign', 'pot', 'cone'];
  let n = 0;
  for (const r of D.R) {
    if (!SETTINGS.infill.roads.includes(r.n) || WALK.test(r.t)) continue;
    const hw = roadWidth(r) / 2;
    for (let i = 0; i < r.p.length - 1; i++) {
      const a = r.p[i], b = r.p[i + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]), ux = (b[0] - a[0]) / L, uy = (b[1] - a[1]) / L;
      for (let d = 5 + rng() * 10; d < L - 5; d += K.spacing * (0.7 + 0.6 * rng()), n++) {
        const side = n % 2 ? 1 : -1, cx = a[0] + ux * d, cy = a[1] + uy * d; if (!inSlice(cx, cy)) continue;
        const kind = order[n % order.length], off = hw + (kind === 'cone' ? 1.05 : 1.25 + rng() * 0.5), px = cx - uy * off * side, py = cy + ux * off * side;
        if (hitsBuilding(px, py) || roadDist(px, py) > 2.6 || roadDist(px, py) < 0.8 || near(px, py, 1.6)) continue;
        if (kind === 'cone') { for (let k = 0; k < 3; k++) { const qx = px + ux * k * 1.8, qy = py + uy * k * 1.8; if (!hitsBuilding(qx, qy) && roadDist(qx, qy) < 2.6 && roadDist(qx, qy) > 0.6) spots.cone.push({ x: qx, y: qy, rot: rng() * 6 }); } }
        else spots[kind].push({ x: px, y: py, rot: Math.atan2(uy, ux) + (kind === 'sign' ? Math.PI / 2 : rng() * 6) });
      }
    }
  }
  for (const k of ['pot', 'sign', 'cone']) addKnockSet(scene, k, spots[k]);
  console.log(`[knock] cones ${spots.cone.length}, pots ${spots.pot.length}, signs ${spots.sign.length}`);
}

// ---------- the knocking ----------
const M4 = new T.Matrix4(), Q = new T.Quaternion(), QT = new T.Quaternion(), AX = new T.Vector3(), P3 = new T.Vector3(), UP = new T.Vector3(0, 1, 0), QS = new T.Quaternion();
function hit(k, fx, fy, speed) {
  k.t = 0; const l = Math.hypot(k.x - fx, k.y - fy) || 1; let dx = (k.x - fx) / l, dy = (k.y - fy) / l;
  const sp = Math.max(1.5, Math.abs(speed)); dx = dx * 0.6 + Math.cos(st.a) * Math.sign(speed || 1) * 0.4; dy = dy * 0.6 + Math.sin(st.a) * Math.sign(speed || 1) * 0.4;
  const m = Math.hypot(dx, dy) || 1; k.dx = dx / m; k.dz = -dy / m;      // three.js axes: z = -y
  k.slide = K.slide * Math.min(4, sp) * (k.tall ? 1 : 0.6); k.spin = (Math.random() - 0.5) * 2.4; active.push(k);
  if (st.shake < 0.12) st.shake = 0.12;
}
function pose(k) {
  const u = Math.min(1, k.t / K.time), e = 1 - Math.pow(1 - u, 3), ang = (k.tall ? 1.46 : 1.5) * (1 - Math.pow(1 - Math.min(1, u * 1.15), 2)) + 0.07 * Math.sin(u * 9) * (1 - u);
  AX.set(k.dz, 0, -k.dx).normalize();    // horizontal axis at right angles to the push: the prop tips the way it is pushed
  Q.setFromAxisAngle(AX, k.tall ? ang : ang); QS.setFromAxisAngle(UP, k.spin * e);
  QT.copy(QS).multiply(Q).multiply(k.q);
  P3.set(k.p.x + k.dx * k.slide * e, k.p.y + k.lift * Math.sin(Math.min(1.5, ang)), k.p.z + k.dz * k.slide * e);
  M4.compose(P3, QT, k.s); k.mesh.setMatrixAt(k.i, M4); k.mesh.instanceMatrix.needsUpdate = true;
}
/** per frame: touch test against the body (three circles along the car) + animate the ones that are going over */
export function updateKnock(dt) {
  if (all.length) {
    const c = Math.cos(st.a), s = Math.sin(st.a), r = SIZE.width * 0.5, n = 3, L = SIZE.length - 2 * r;
    for (let i = 0; i < n; i++) {
      const t = (i / (n - 1) - 0.5) * L, cx = st.x + c * t, cy = st.y + s * t, key = cellKey(cx, cy);
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
        const list = grid.get(key + a * 10007 + b); if (!list) continue;
        for (const k of list) if (k.t < 0 && Math.hypot(k.x - cx, k.y - cy) < r + k.r) hit(k, st.x, st.y, st.v);
      }
    }
  }
  for (let i = active.length - 1; i >= 0; i--) { const k = active[i]; k.t += dt; pose(k); if (k.t >= K.time + 0.1) { k.t = K.time + 0.1; active.splice(i, 1); } }
}
