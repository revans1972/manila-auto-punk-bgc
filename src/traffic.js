// Moving traffic: 18 vehicles drive the OSM road graph on the right-hand side, slow for the vehicle ahead (and the player),
// take random turns at junctions, and are recycled out of sight. Bumping one bounces both and raises the player's damage.
import { vehicleProxy } from './shadows.js';
import * as T from '../vendor/three.module.min.js';
import { makeJeepney, makeTricycle, makeCar, CARS, JEEPNEYS, TRICYCLES, addHeadlightPool } from './vehicles.js';
import { makeFarCar, makeFarJeepney, makeFarTricycle } from './trafficmodels.js';
import { ground, D, roadWidth } from './world.js';
import { trackVehicle } from './reflect.js';
import { st, hitByVehicle, SIZE } from './car.js';
import { camera } from './camera.js';
import { SETTINGS } from './settings.js';
import { buildRoadGraph } from './roadgraph.js';
import { floorY } from './levels.js';
import { trafficHit, trafficReset } from './damage.js';

export const rivals = [];                       // every traffic vehicle (kept name: other files import it)
const VS = SETTINGS.vehicleScale, TS = SETTINGS.traffic, MAX_VEHICLES = 20; // draw budget: <= 6 calls each; never more than this alive at once
let live = 0, G = null;


/** spawnVehicle('jeepney' | 'tricycle' | 'car', liveryIndex) -> THREE.Group (front = -z, ground y = 0), or null over the cap.
 *  userData: kind, length, width, setNear(bool) (full Blender model close up, simple model far away). Caller positions and adds it. */
export function spawnVehicle(kind, liveryIndex = 0) {
  if (live >= MAX_VEHICLES - 1) return null; // -1: the player
  const pick = (a) => a[((liveryIndex % a.length) + a.length) % a.length];
  const w = new T.Group();
  if (kind === 'jeepney' || kind === 'tricycle') {
    const o = pick(kind === 'jeepney' ? JEEPNEYS : TRICYCLES), near = (kind === 'jeepney' ? makeJeepney : makeTricycle)(o, true), u = near.userData;
    const far = (kind === 'jeepney' ? makeFarJeepney : makeFarTricycle)(o, u.length, u.width, u.height);
    near.scale.setScalar(VS); far.scale.setScalar(VS); w.add(near, far); vehicleProxy(w, near, far).scale.setScalar(VS); w.userData = { kind, length: u.length * VS, width: u.width * VS, name: u.name, setNear: (b) => { near.visible = b; far.visible = !b; } };
  } else {
    const m = makeCar(CARS[(liveryIndex * 4) % CARS.length], true), u = m.userData;   // the modelled saloon / SUV / sports car (light copy); one model at every distance
    m.scale.setScalar(VS); w.add(m); vehicleProxy(w, m, makeFarCar(u.length, u.width, u.height)).scale.setScalar(VS);
    w.userData = { kind, length: u.length * VS, width: u.width * VS, name: u.name, setNear: (b) => { const mm = m.getObjectByName('metal'); if (mm) mm.visible = b; }, setBrake: u.setBrake };   // far: drop the chrome / wheel mesh (one draw call fewer)
  }
  addHeadlightPool(w); w.userData.liveryIndex = liveryIndex; live++; return w;
}

function seeded(n) { let s = n; return () => (s = (s * 16807) % 2147483647) / 2147483647; }
const R = seeded(4242), rnd = (a, b) => a + (b - a) * R();

// ---------------------------------------------------------------- one vehicle's driving state
function pickNext(c) {
  const e = c.e, outs = G.nodes[e.b].out; c.next = null; if (!outs.length) return;
  let cand = outs.filter(o => o.b !== e.a); if (!cand.length) cand = outs;                // U-turn only at a dead end
  const pd = Math.hypot(e.x1 - st.x, e.y1 - st.y);
  const w = cand.map(o => {
    const dot = Math.max(-1, Math.min(1, o.dx * e.dx + o.dy * e.dy)), ang = Math.acos(dot);
    let k = ang < 0.4 ? 3 : ang < 1.3 ? 1.2 : ang < 2.4 ? 0.3 : 0.05;
    if (pd > TS.despawn * 0.75) k *= Math.hypot(o.x1 - st.x, o.y1 - st.y) < pd ? 3 : 0.3;  // drift back towards the player when far out
    return k;
  });
  let t = R() * w.reduce((a, b) => a + b, 0), i = 0; while (i < w.length - 1 && (t -= w[i]) > 0) i++;
  c.next = cand[i]; c.cornerAng = Math.acos(Math.max(-1, Math.min(1, c.next.dx * e.dx + c.next.dy * e.dy)));
}
function place(c, e, s, v) {
  if (c.wreck) trafficReset(c);   // a recycled vehicle comes back undamaged
  c.e = e; c.s = s; c.v = v; c.hx = e.dx; c.hy = e.dy; c.ox = e.dy * e.off; c.oy = -e.dx * e.off;
  c.bx = c.by = c.bvx = c.bvy = 0; c.wob = c.hop = 0; c.wait = c.ghost = c.stall = c.hitCd = c.stuck = 0; pickNext(c);
}
const ptOf = (e, s) => [e.x0 + e.dx * s, e.y0 + e.dy * s];
function camFwd() { const d = new T.Vector3(); camera.getWorldDirection(d); return [d.x / (Math.hypot(d.x, d.z) || 1), -d.z / (Math.hypot(d.x, d.z) || 1)]; } // game x,y

/** put vehicle c on a random road piece. First time: anywhere within sight so the street is alive at once; later: out of the camera's view. */
function respawn(c, first, ahead) {
  const [fx, fy] = camFwd(), ca = Math.cos(st.a), sa = Math.sin(st.a);
  for (let tries = 0; tries < 120; tries++) {
    const e = G.edges[Math.floor(R() * G.edges.length)]; if (e.len < TS.minEdge) continue;
    const s = rnd(2, e.len - 2), [x, y] = ptOf(e, s), px = x - st.x, py = y - st.y, d = Math.hypot(px, py);
    if (first) {
      if (ahead) { const f = px * ca + py * sa, l = -px * sa + py * ca; if (f < 16 || f > 150 || Math.abs(l) > 12) continue; }
      else if (d < 18 || d > 170) continue;
    } else {
      if (d < TS.spawnMin || d > TS.spawnMax) continue;
      if ((px * fx + py * fy) / d > 0.45 && d < 170) continue;           // inside the camera's view cone: skip
    }
    if (rivals.some(o => o !== c && o.e && Math.hypot(o.x - x, o.y - y) < 9)) continue;
    place(c, e, s, c.cruise * (first ? 0.8 : 0.6)); c.x = x; c.y = y; return true;
  }
  return false;
}

/** put tricycle c on a road piece 24-56 m from the player: at the start in front of the bonnet, later out of the camera's view if it can be */
function respawnNear(c, front) {
  const [fx, fy] = camFwd(), ca = Math.cos(st.a), sa = Math.sin(st.a);
  for (let tries = 0; tries < 260; tries++) {
    const e = G.edges[Math.floor(R() * G.edges.length)]; if (e.len < TS.minEdge) continue;
    const s = rnd(2, e.len - 2), [x, y] = ptOf(e, s), px = x - st.x, py = y - st.y, d = Math.hypot(px, py);
    if (d < 24 || d > 56) continue;
    if (front) { const f = px * ca + py * sa; if (f < 8 || Math.abs(-px * sa + py * ca) > 30) continue; }
    else if (tries < 180 && (px * fx + py * fy) / d > 0.35) continue;      // first choice: not in the view cone (no pop-in)
    if (rivals.some(o => o !== c && o.e && Math.hypot(o.x - x, o.y - y) < 9)) continue;
    place(c, e, s, c.cruise * 0.7); c.x = x; c.y = y; c.cool = 6; return true;
  }
  return false;
}
/** Rod 28 Dec: tricycles are the street's small traffic - keep at least TS.nearTrikes within TS.nearTrikeDist of the player, always */
let keepT = 0;
function keepTricycles(dt, first) {
  if (hold.noNear) return;   // check hook: no new tricycles popping in near the player
  keepT -= dt; if (!first && keepT > 0) return; keepT = 0.7;
  const trikes = rivals.filter(c => c.kind === 'tricycle' && c.e); if (!trikes.length) return;
  let near = trikes.filter(c => Math.hypot(c.x - st.x, c.y - st.y) < TS.nearTrikeDist).length;
  if (near >= TS.nearTrikes) return;
  const far = trikes.filter(c => Math.hypot(c.x - st.x, c.y - st.y) >= TS.nearTrikeDist && !(c.cool > 0)).sort((a, b) => Math.hypot(b.x - st.x, b.y - st.y) - Math.hypot(a.x - st.x, a.y - st.y));
  for (const c of far) { if (near >= TS.nearTrikes) break; if (respawnNear(c, first)) near++; }
}

export function createTraffic(scene, spawn) {
  G = buildRoadGraph(D.R.concat(D.RL || []), roadWidth, spawn);
  console.log(`[traffic] road graph: ${G.stats.nodes} nodes, ${G.stats.edges} drivable pieces (${G.stats.junctions} junctions)`);
  const order = []; for (const k in TS.mix) for (let i = 0; i < TS.mix[k]; i++) order.push(k);
  for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(R() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
  const used = {};
  order.forEach((kind, i) => {
    const n = used[kind] = (used[kind] || 0) + 1;
    const v = spawnVehicle(kind, kind === 'jeepney' ? n * 2 + 1 : kind === 'tricycle' ? n * 3 : n); if (!v) return;
    const sp = TS.speed[kind], c = { v3: v, kind, L: v.userData.length, W: v.userData.width, cruise: rnd(sp[0], sp[1]), x: 0, y: 0, damage: 0, e: null };
    v.userData.car = c; c.near = true;
    scene.add(v); rivals.push(c); trackVehicle(v, true);
    if (!respawn(c, true, i < 11)) respawn(c, true, false);
    syncModel(c, 0);
  });
  keepTricycles(0, true); for (const c of rivals) if (c.e) syncModel(c, 0);
}

// ---------------------------------------------------------------- per frame
const circles = (x, y, hx, hy, L, W) => { const r = W * 0.48, n = Math.max(1, Math.round(L / W * 0.7)), out = []; for (let i = 0; i < n; i++) { const t = n === 1 ? 0 : (i / (n - 1) - 0.5) * (L - 2 * r); out.push([x + hx * t, y + hy * t, r]); } return out; };

function update(c, dt, t) {
  const e0 = c.e;
  // --- what limits my speed
  let vt = c.cruise;
  const toEnd = e0.len - c.s;
  if (c.next) { const cs = c.cornerAng < 0.35 ? c.cruise : c.cornerAng < 1.2 ? 6.5 : 3.6; vt = Math.min(vt, cs + Math.max(0, toEnd - 2) * 0.6); }
  const hl = Math.hypot(c.hx, c.hy) || 1, hx = c.hx / hl, hy = c.hy / hl;
  let blocked = false;
  const look = (ox, oy, ohx, ohy, ov, oL, oW) => {
    const dx = ox - c.x, dy = oy - c.y, f = dx * hx + dy * hy, l = -dx * hy + dy * hx, win = (c.W + oW) * 0.5 + 0.1;
    if (f <= 0 || f > TS.look + (c.L + oL) / 2 || Math.abs(l) > win) return;
    if (ohx * hx + ohy * hy < -0.6 && Math.abs(l) > 1) return;                       // oncoming in the other lane
    const gap = f - (c.L + oL) / 2; blocked = true; vt = Math.min(vt, Math.max(0, ov) + (gap - TS.gap) * 0.9); if (gap < TS.gap) vt = Math.min(vt, 0);
  };
  if (c.ghost > 0) c.ghost -= dt; else {
    for (const o of rivals) if (o !== c) look(o.x, o.y, o.hx, o.hy, o.v, o.L, o.W);
    look(st.x, st.y, Math.cos(st.a), Math.sin(st.a), st.v, SIZE.length, SIZE.width);
  }
  if (c.yld > 0.15) vt = Math.min(vt, c.cruise * TS.yieldSlow);   // easing off while it pulls over
  if (c.yld > 0.15) vt = Math.min(vt, c.cruise * TS.yieldSlow);   // easing off while it pulls over
  if (c.stall > 0) { c.stall -= dt; vt = 0; }
  if (c.v3.userData.setBrake) c.v3.userData.setBrake(c.v > 0.5 && vt < c.v - 0.25 || c.v < 1 && blocked);   // brake lamps
  c.v += Math.max(-TS.brake * dt, Math.min(TS.accel * dt, vt - c.v)); if (c.v < 0) c.v = 0;
  c.wait = c.v < 0.4 && blocked ? c.wait + dt : 0; if (c.wait > TS.waitGhost) { c.ghost = 3; c.wait = 0; }
  c.stuck = c.v < 0.3 ? c.stuck + dt : 0;
  // --- advance along the road piece; at its end take the next one
  c.s += c.v * dt;
  while (c.s >= c.e.len) {
    if (!c.next) { respawn(c, false) || respawn(c, true, false); return; }
    c.s -= c.e.len; c.e = c.next; pickNext(c);
  }
  const e = c.e, k = 1 - Math.exp(-5 * dt), kh = 1 - Math.exp(-7 * dt);
  // play1: pull over for the player - close behind, faster, or beeping: slide towards the kerb (as far as the lane has room) so there is a gap to pass in
  { const bx = st.x - c.x, by = st.y - c.y, f = bx * hx + by * hy, l = Math.abs(-bx * hy + by * hx), honk = performance.now() - (st.honkAt || -1e9) < 1800;
    const want = f < -2 && f > -(honk ? 28 : TS.yieldBehind) && l < 3.2 && (st.v > c.v + 0.8 || honk) ? 1 : 0, room = Math.max(0, Math.min(TS.yieldMax, e.w / 2 - e.off - c.W / 2 - 0.35));
    c.yld = (c.yld || 0) + (want * room - (c.yld || 0)) * (1 - Math.exp(-2.2 * dt)); }
  c.ox += (e.dy * (e.off + c.yld) - c.ox) * k; c.oy += (-e.dx * (e.off + c.yld) - c.oy) * k;           // keep right: slide into this piece's lane
  c.hx += (e.dx - c.hx) * kh; c.hy += (e.dy - c.hy) * kh; if (Math.hypot(c.hx, c.hy) < 0.35) { c.hx = e.dx; c.hy = e.dy; }
  // --- bump knock-back (decays, springs back to the lane)
  c.bx += c.bvx * dt; c.by += c.bvy * dt; const dk = Math.exp(-3.5 * dt); c.bvx *= dk; c.bvy *= dk; const sk = Math.exp(-1.2 * dt); c.bx *= sk; c.by *= sk;
  c.hitCd = Math.max(0, c.hitCd - dt); c.wob *= Math.exp(-3 * dt); c.hop *= Math.exp(-3.5 * dt);
  c.x = e.x0 + e.dx * c.s + c.ox + c.bx; c.y = e.y0 + e.dy * c.s + c.oy + c.by;
  // --- far from the player, or stuck out of sight: recycle
  const d = Math.hypot(c.x - st.x, c.y - st.y);
  if (d > TS.despawn || (c.stuck > 25 && d > 70)) { if (!respawn(c, false)) c.stuck = 0; }
}

function collide(c) {
  const hx = c.hx, hy = c.hy, hl = Math.hypot(hx, hy) || 1, A = circles(c.x, c.y, hx / hl, hy / hl, c.L, c.W), pa = Math.cos(st.a), pb = Math.sin(st.a), B = circles(st.x, st.y, pa, pb, SIZE.length, SIZE.width);
  let best = null;
  for (const a of A) for (const b of B) { const dx = b[0] - a[0], dy = b[1] - a[1], d = Math.hypot(dx, dy) || 0.001, pen = a[2] + b[2] - d; if (pen > 0 && (!best || pen > best.pen)) best = { pen, nx: dx / d, ny: dy / d }; }
  if (!best) return;
  const ov = c.v, vox = c.hx / hl * ov, voy = c.hy / hl * ov, closing = (vox - st.v * pa) * best.nx + (voy - st.v * pb) * best.ny;
  hitByVehicle(best.nx, best.ny, closing, best.pen);
  c.bx -= best.nx * best.pen * 0.4; c.by -= best.ny * best.pen * 0.4;
  if (c.hitCd <= 0 && closing > 0.5) {
    const kick = 1 + Math.max(0, closing) * TS.bump;
    c.bvx = -best.nx * kick; c.bvy = -best.ny * kick; c.v *= 0.2; c.stall = 0.9; c.hitCd = TS.hitCool; c.damage += closing * 2.2;
    c.wob = (R() < 0.5 ? -1 : 1) * Math.min(0.35, 0.05 + closing * 0.02); c.hop = Math.min(0.5, 0.1 + closing * 0.03);
    if (closing > 1.2) trafficHit(c, best.nx, best.ny, closing);   // dent + darkening + hazard lamps (damage.js)
  }
}

function syncModel(c, t) {
  const v = c.v3, hl = Math.hypot(c.hx, c.hy) || 1;
  v.position.set(c.x, (c.e && c.e.tn ? floorY(c.x, c.y) : ground(c.x, c.y)) + c.hop * Math.abs(Math.sin(t * 16)), -c.y);
  v.rotation.y = Math.atan2(c.hy / hl, c.hx / hl) - Math.PI / 2 + c.wob * Math.sin(t * 14);
  const dc = Math.hypot(v.position.x - camera.position.x, v.position.z - camera.position.z), near = dc < TS.nearDist;
  if (near !== c.near) { c.near = near; v.userData.setNear(near); }
}

let clock = 0, idle = 0, started = false;
export function updateTraffic(dt) {
  if (!G) return;
  if (!started) { idle += dt; if (Math.abs(st.v) > 1 || idle > 40) started = true; else { for (const c of rivals) if (c.e) syncModel(c, 0); return; } } // the street is already full when the player pulls away
  clock += dt; keepTricycles(dt, false);
  for (const c of rivals) { if (!c.e) continue; if (c.cool > 0) c.cool -= dt; update(c, dt, clock); collide(c); syncModel(c, clock); }
}

/** debug / check hook: how many traffic vehicles are inside the camera view right now (and in front of the near plane) */
export function visibleTraffic() {
  const f = new T.Frustum(), m = new T.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); f.setFromProjectionMatrix(m);
  const s = new T.Sphere(), out = [];
  for (const c of rivals) { s.center.copy(c.v3.position); s.center.y += 1; s.radius = c.L / 2; if (f.intersectsSphere(s)) out.push({ kind: c.kind, d: Math.round(c.v3.position.distanceTo(camera.position)), v: +c.v.toFixed(1) }); }
  return out;
}
export const graphNow = () => G;
/** check hook: put a traffic vehicle of `kind` on the road piece nearest (x, y) driving at `speed` m/s (cruise), the rest of the traffic sent 300 m+ away */
function putRival(kind, x, y, speed) {
  const c = rivals.find(o => o.kind === kind && o.e); if (!c) return null; let best = null, bd = 1e9;
  for (const e of G.edges) { const dx = x - e.x0, dy = y - e.y0, t = Math.max(0, Math.min(e.len, dx * e.dx + dy * e.dy)), d = Math.hypot(dx - e.dx * t, dy - e.dy * t); if (d < bd) { bd = d; best = [e, t]; } }
  for (const o of rivals) if (o !== c && o.e) { let fe = null, fd = 0; for (const e of G.edges) { const d = Math.hypot(e.x0 - x, e.y0 - y); if (d > fd && d > 300 && Math.random() < 0.02) { fd = d; fe = e; } } if (fe) { place(o, fe, fe.len / 2, o.cruise); o.x = fe.x0 + fe.dx * fe.len / 2; o.y = fe.y0 + fe.dy * fe.len / 2; } }   // the rest of the traffic goes well away from the test
  place(c, best[0], best[1], speed); c.cruise = speed; c.x = best[0].x0 + best[0].dx * best[1] + c.ox; c.y = best[0].y0 + best[0].dy * best[1] + c.oy; c.ghost = 0; return { x: c.x, y: c.y, h: Math.atan2(c.hy, c.hx), w: c.W, off: best[0].off, road: best[0].w };
}
/** check hook: put every traffic vehicle on a random road piece 18-170 m from the player (as at the start), so a test drive meets real traffic at once */
function scatter() { for (const c of rivals) if (c.e) respawn(c, true, false); for (const c of rivals) if (c.e) syncModel(c, 0); }
const hold = { noNear: false };
export const trafficDbg = { hold, scatter, edges: () => G.edges.map(e => [e.id, +e.x0.toFixed(1), +e.y0.toFixed(1), +e.dx.toFixed(4), +e.dy.toFixed(4), +e.len.toFixed(1), +e.off.toFixed(2), +e.w.toFixed(1)]), putRival, rivals, visibleTraffic, graph: () => G && G.stats };
