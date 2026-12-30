// Moving traffic: 18 vehicles drive the OSM road graph on the right-hand side, slow for the vehicle ahead (and the player),
// take random turns at junctions, and are recycled out of sight. Bumping one bounces both and raises the player's damage.
import { vehicleProxy } from './shadows.js';
import { Q } from './quality.js';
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
    near.scale.setScalar(VS); far.scale.setScalar(VS); w.add(near, far); vehicleProxy(w, near, far).scale.setScalar(VS);
    // look2b: on the computer tier the nearest few traffic vehicles swap the light model for the medium one (15k triangles + seated people); updateTraffic picks them
    let med = null, isNear = true, isMed = false;
    if (Q.cfg.fullCars) { med = (kind === 'jeepney' ? makeJeepney : makeTricycle)(o, false, 'med', true); med.scale.setScalar(VS); med.visible = false; w.add(med); }
    const apply = () => { near.visible = isNear && !isMed; far.visible = !isNear; if (med) med.visible = isNear && isMed; };
    w.userData = { kind, length: u.length * VS, width: u.width * VS, name: u.name, setNear: (b) => { isNear = b; apply(); }, setMed: med ? (b) => { isMed = b; apply(); } : null };
  } else {
    const m = makeCar(CARS[(liveryIndex * 4) % CARS.length], !Q.cfg.fullCars), u = m.userData;   // the modelled saloon / SUV / sports car (light copy); one model at every distance
    m.scale.setScalar(VS); w.add(m); vehicleProxy(w, m, makeFarCar(u.length, u.width, u.height)).scale.setScalar(VS);
    w.userData = { kind, length: u.length * VS, width: u.width * VS, name: u.name, setNear: (b) => { const mm = m.getObjectByName('metal'); if (mm) mm.visible = b; }, setBrake: u.setBrake };   // far: drop the chrome / wheel mesh (one draw call fewer)
  }
  addHeadlightPool(w); w.userData.liveryIndex = liveryIndex; live++; return w;
}

function seeded(n) { let s = n; return () => (s = (s * 16807) % 2147483647) / 2147483647; }
const R = seeded(4242), rnd = (a, b) => a + (b - a) * R();

// ---------------------------------------------------------------- one vehicle's driving state
function choose(c, e) {   // the piece to take after piece e (random, favouring straight on)
  const outs = G.nodes[e.b].out; if (!outs.length) return null;
  let cand = outs.filter(o => o.b !== e.a); if (!cand.length) cand = outs;                // U-turn only at a dead end
  const pd = Math.hypot(e.x1 - st.x, e.y1 - st.y);
  const w = cand.map(o => {
    const dot = Math.max(-1, Math.min(1, o.dx * e.dx + o.dy * e.dy)), ang = Math.acos(dot);
    let k = ang < 0.4 ? 3 : ang < 1.3 ? 1.2 : ang < 2.4 ? 0.3 : 0.05;
    if (pd > TS.despawn * 0.75) k *= Math.hypot(o.x1 - st.x, o.y1 - st.y) < pd ? 3 : 0.3;  // drift back towards the player when far out
    return k;
  });
  let t = R() * w.reduce((a, b) => a + b, 0), i = 0; while (i < w.length - 1 && (t -= w[i]) > 0) i++;
  return cand[i];
}
function setNext(c, n) { c.next = n; c.cornerAng = n ? Math.acos(Math.max(-1, Math.min(1, n.dx * c.e.dx + n.dy * c.e.dy))) : 0; }
function pickNext(c) { setNext(c, choose(c, c.e)); c.next2 = c.next ? choose(c, c.next) : null; }   // traffic1: two pieces planned ahead, so the path sweep can see through a junction
/** traffic1: a deadlock (e.g. four vehicles at a junction, each waiting for the next) is broken by taking the stuck one off the road - out of the camera's
 *  view after 9 s, in view after 16 s - never by driving it through anything. A vehicle held by the player is not touched (the player can move). */
function jamBreak(c) {
  if (c.blockedByPlayer || c.wait < 9) return false;
  const [fx, fy] = camFwd(), px = c.x - st.x, py = c.y - st.y, d = Math.hypot(px, py) || 1, seen = d < 70 && (px * fx + py * fy) / d > 0.2;
  if (seen && c.wait < 16) return false;
  c.wait = 0; if (!respawn(c, false)) respawn(c, true, false); return true;
}
function place(c, e, s, v) {
  if (c.wreck) trafficReset(c);   // a recycled vehicle comes back undamaged
  c.e = e; c.s = s; c.v = v; c.hx = e.dx; c.hy = e.dy; c.ox = e.dy * e.off; c.oy = -e.dx * e.off;
  c.bx = c.by = c.bvx = c.bvy = 0; c.wob = c.hop = 0; c.wait = c.ghost = c.stall = c.hitCd = c.stuck = 0; pickNext(c);
}
/** traffic1: a spawn point is free when no other vehicle is within 8 m of this one's box (bumper to bumper) and the player is 15 m away */
const spawnFree = (c, x, y) => !rivals.some(o => o !== c && o.e && Math.hypot(o.x - x, o.y - y) < 8 + (c.L + o.L) / 2) && Math.hypot(st.x - x, st.y - y) > 15;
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
    const lx = x + e.dy * e.off, ly = y - e.dx * e.off; if (!spawnFree(c, lx, ly)) continue;
    place(c, e, s, c.cruise * (first ? 0.8 : 0.6)); c.x = lx; c.y = ly; return true;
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
    const lx = x + e.dy * e.off, ly = y - e.dx * e.off; if (!spawnFree(c, lx, ly)) continue;
    place(c, e, s, c.cruise * 0.7); c.x = lx; c.y = ly; c.cool = 6; return true;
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
    scene.add(v); c.rank = rivals.length; rivals.push(c); trackVehicle(v, true);
    if (!respawn(c, true, i < 11)) respawn(c, true, false);
    syncModel(c, 0);
  });
  keepTricycles(0, true); for (const c of rivals) if (c.e) syncModel(c, 0);
}

// ---- traffic1: is anything inside the strip of road vehicle k is about to drive over? Returns the free distance from its nose, or null.
const _box = { x: 0, y: 0, c: 1, s: 0, hl: 1, hw: 1 };
function satHit(a, b) {
  for (const ax of [[a.c, a.s], [-a.s, a.c], [b.c, b.s], [-b.s, b.c]]) {
    const pr = (o) => Math.abs(ax[0] * o.c + ax[1] * o.s) * o.hl + Math.abs(-ax[0] * o.s + ax[1] * o.c) * o.hw;
    if (Math.abs((b.x - a.x) * ax[0] + (b.y - a.y) * ax[1]) >= pr(a) + pr(b)) return false;
  }
  return true;
}
function satDepth(a, b) {   // how deep two boxes are in each other (0 = apart)
  let pen = 1e9;
  for (const ax of [[a.c, a.s], [-a.s, a.c], [b.c, b.s], [-b.s, b.c]]) {
    const pr = (o) => Math.abs(ax[0] * o.c + ax[1] * o.s) * o.hl + Math.abs(-ax[0] * o.s + ax[1] * o.c) * o.hw;
    const o = pr(a) + pr(b) - Math.abs((b.x - a.x) * ax[0] + (b.y - a.y) * ax[1]); if (o <= 0) return 0; if (o < pen) pen = o;
  }
  return pen;
}
function pathGap(k, ox, oy, ohx, ohy, oL, oW, reach) {
  const hl = Math.hypot(k.hx, k.hy) || 1, hx = k.hx / hl, hy = k.hy / hl, ol = Math.hypot(ohx, ohy) || 1;
  const ob = { x: ox, y: oy, c: ohx / ol, s: ohy / ol, hl: oL / 2, hw: oW / 2 }, nose = k.L / 2, STEP = 1.5, hw = k.W / 2 + TS.sideMargin;
  const pcs = [k.e, k.next, k.next2];
  for (let d = nose; d <= nose + reach + STEP; d += STEP) {
    let s = k.s + d, px, py, dx, dy, i = 0;   // distance along the planned pieces (k.s is the centre)
    while (i < 2 && pcs[i + 1] && s > pcs[i].len) { s -= pcs[i].len; i++; }
    const q = pcs[i]; dx = q.dx; dy = q.dy; px = q.x0 + dx * s + q.dy * q.off; py = q.y0 + dy * s - q.dx * q.off;   // past the last planned piece: straight on
    const w = Math.max(0, 1 - (d - nose) / 6);   // near the nose: follow where the vehicle really is / points (it is still turning into the lane)
    const bx = k.x + hx * d, by = k.y + hy * d; px = px + (bx - px) * w; py = py + (by - py) * w; const mx = dx + (hx - dx) * w, my = dy + (hy - dy) * w, ml = Math.hypot(mx, my) || 1;
    _box.x = px; _box.y = py; _box.c = mx / ml; _box.s = my / ml; _box.hl = STEP / 2 + 0.1; _box.hw = hw;
    if (satHit(_box, ob)) return Math.max(0, d - STEP / 2 - nose);
  }
  return null;
}

// ---------------------------------------------------------------- per frame
const circles = (x, y, hx, hy, L, W) => { const r = W * 0.48, n = Math.max(1, Math.round(L / W * 0.7)), out = []; for (let i = 0; i < n; i++) { const t = n === 1 ? 0 : (i / (n - 1) - 0.5) * (L - 2 * r); out.push([x + hx * t, y + hy * t, r]); } return out; };

function update(c, dt, t) {
  const e0 = c.e, snap = { e: c.e, s: c.s, ox: c.ox, oy: c.oy, hx: c.hx, hy: c.hy, next: c.next, next2: c.next2, wait: c.wait, cornerAng: c.cornerAng, x: c.x, y: c.y, bx: c.bx, by: c.by };
  // --- what limits my speed
  let vt = c.cruise;
  const toEnd = e0.len - c.s;
  if (c.next) { const cs = c.cornerAng < 0.35 ? c.cruise : c.cornerAng < 1.2 ? 6.5 : 3.6; vt = Math.min(vt, cs + Math.max(0, toEnd - 2) * 0.6); }
  const hl = Math.hypot(c.hx, c.hy) || 1, hx = c.hx / hl, hy = c.hy / hl;
  let blocked = false;
  // traffic1: swept-path rule. The strip of road I am about to drive over (my width, along my lane, round the corner into the next piece)
  // up to the distance I need to stop must not touch another vehicle or the player. Whoever sits in my strip and does not have me in its own
  // strip is ahead of me: I wait. Two that have each other in the strip (crossing, merging, head-on): the lower rank goes, the other waits.
  // So nothing drives into anything, and a junction queues instead of interlocking. Respawns need a free spot (spawnFree).
  const reach = (k) => Math.min(TS.look + 8, TS.gap + 2 + k.v * 0.4 + k.v * k.v / (2 * TS.comfort));
  const ahead = (ox, oy, ohx, ohy, oL, oW, ov, who) => {
    const dx = ox - c.x, dy = oy - c.y, R0 = TS.look + c.L / 2 + oL / 2; if (dx * dx + dy * dy > R0 * R0) return;
    const gap = pathGap(c, ox, oy, ohx, ohy, oL, oW, reach(c)); if (gap === null) return;
    if (who && pathGap(who, c.x, c.y, c.hx, c.hy, c.L, c.W, reach(who)) !== null && c.rank < who.rank) return;   // it has me in its path too and I outrank it: it waits, I go
    const ol = Math.hypot(ohx, ohy) || 1;
    blocked = true; if (!who) c.blockedByPlayer = true; const along = Math.max(0, ov * (ohx * hx + ohy * hy) / ol);
    const keep = who ? TS.gap : TS.gapPlayer;   // behind the player a wider gap: he may reverse out of a jam, and nobody should be touched by it
    vt = Math.min(vt, along + Math.sqrt(2 * TS.comfort * Math.max(0, gap - keep))); if (gap < keep) vt = Math.min(vt, gap < 0.4 ? 0 : along * 0.5);
  };
  c.blockedByPlayer = false;
  for (const o of rivals) if (o !== c && o.e) ahead(o.x, o.y, o.hx, o.hy, o.L, o.W, o.v, o);
  ahead(st.x, st.y, Math.cos(st.a), Math.sin(st.a), SIZE.length, SIZE.width, st.v, null);
  if (c.yld > 0.15) vt = Math.min(vt, c.cruise * TS.yieldSlow);   // easing off while it pulls over
  if (c.stall > 0) { c.stall -= dt; vt = 0; }
  if (c.v3.userData.setBrake) c.v3.userData.setBrake(c.v > 0.5 && vt < c.v - 0.25 || c.v < 1 && blocked);   // brake lamps
  c.v += Math.max(-TS.brake * dt, Math.min(TS.accel * dt, vt - c.v)); if (c.v < 0) c.v = 0;
  c.wait = c.v < 0.4 && blocked ? c.wait + dt : 0;
  if (jamBreak(c)) return;   // a deadlock (rare, e.g. a ring of vehicles at a junction each waiting for the next): the stuck one is recycled, never driven through
  c.stuck = c.v < 0.3 ? c.stuck + dt : 0;
  // --- advance along the road piece; at its end take the next one
  c.s += c.v * dt;
  while (c.s >= c.e.len) {
    if (!c.next) { respawn(c, false) || respawn(c, true, false); return; }
    c.s -= c.e.len; c.e = c.next; setNext(c, c.next2); c.next2 = c.next ? choose(c, c.next) : null;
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
  // traffic1 last resort: a step that would put this vehicle's body into another vehicle or the player (where it was clear before) is not taken.
  // This also catches a lateral slide into the next lane at a turn, which the straight-ahead planning above cannot see.
  { const bodyAt = (x, y, hx_, hy_, L, W, pad) => { const l = Math.hypot(hx_, hy_) || 1; return { x, y, c: hx_ / l, s: hy_ / l, hl: L / 2 + pad, hw: W / 2 + pad }; };
    const nb = bodyAt(c.x, c.y, c.hx, c.hy, c.L, c.W, 0), ob0 = bodyAt(snap.x, snap.y, snap.hx, snap.hy, c.L, c.W, 0), pad = 0.1;
    const bad = (ox, oy, ohx, ohy, oL, oW) => { if ((ox - c.x) * (ox - c.x) + (oy - c.y) * (oy - c.y) > 100) return false; const q = bodyAt(ox, oy, ohx, ohy, oL, oW, pad); const dn = satDepth(nb, q); return dn > 0 && dn > satDepth(ob0, q) + 0.0002; };
    let stop = bad(st.x, st.y, Math.cos(st.a), Math.sin(st.a), SIZE.length, SIZE.width);
    if (!stop) for (const o of rivals) if (o !== c && o.e && bad(o.x, o.y, o.hx, o.hy, o.L, o.W)) { stop = true; break; }
    if (stop) { Object.assign(c, snap); c.v = 0; c.wait = snap.wait + dt; jamBreak(c); return; }
  }
  // --- far from the player, or stuck out of sight: recycle
  const d = Math.hypot(c.x - st.x, c.y - st.y);
  if (d > TS.despawn || (c.stuck > 25 && d > 70)) { if (!respawn(c, false)) c.stuck = 0; }
}

function collide(c) {
  if ((c.x - st.x) * (c.x - st.x) + (c.y - st.y) * (c.y - st.y) > 144) return;
  const hx = c.hx, hy = c.hy, hl = Math.hypot(hx, hy) || 1, A = circles(c.x, c.y, hx / hl, hy / hl, c.L, c.W), pa = Math.cos(st.a), pb = Math.sin(st.a), B = circles(st.x, st.y, pa, pb, SIZE.length, SIZE.width);
  let best = null;
  for (const a of A) for (const b of B) { const dx = b[0] - a[0], dy = b[1] - a[1], d = Math.hypot(dx, dy) || 0.001, pen = a[2] + b[2] - d; if (pen > 0 && (!best || pen > best.pen)) best = { pen, nx: dx / d, ny: dy / d }; }
  { // traffic1: the circles leave the box corners out; the true boxes decide too (deepest way out of the other box becomes the push direction)
    const a = { x: c.x, y: c.y, c: hx / hl, s: hy / hl, hl: c.L / 2, hw: c.W / 2 }, b = { x: st.x, y: st.y, c: pa, s: pb, hl: SIZE.length / 2, hw: SIZE.width / 2 };
    let pen = 1e9, ax0 = null;
    for (const ax of [[a.c, a.s], [-a.s, a.c], [b.c, b.s], [-b.s, b.c]]) {
      const pr = (o) => Math.abs(ax[0] * o.c + ax[1] * o.s) * o.hl + Math.abs(-ax[0] * o.s + ax[1] * o.c) * o.hw, dd = (b.x - a.x) * ax[0] + (b.y - a.y) * ax[1], o = pr(a) + pr(b) - Math.abs(dd);
      if (o <= 0) { pen = 0; break; } if (o < pen) { pen = o; ax0 = dd < 0 ? [-ax[0], -ax[1]] : ax; }
    }
    if (pen > 0.3 && (!best || pen > best.pen)) best = { pen, nx: ax0[0], ny: ax0[1] };
  }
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
  pickMedium();
}
/** look2b: the MED_COUNT nearest jeepneys / tricycles to the camera (within MED_RANGE) use the medium model (computer tier only; setMed exists only there) */
const MED_COUNT = 3, MED_RANGE = 45;
function pickMedium() {
  if (!Q.cfg.fullCars) return;
  const list = [];
  for (const c of rivals) { const u = c.v3 && c.v3.userData; if (!c.e || !u || !u.setMed) continue; list.push([Math.hypot(c.v3.position.x - camera.position.x, c.v3.position.z - camera.position.z), c]); }
  list.sort((a, b) => a[0] - b[0]);
  list.forEach(([d, c], i) => { const m = i < MED_COUNT && d < MED_RANGE; if (m !== c.med) { c.med = m; c.v3.userData.setMed(m); } });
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
