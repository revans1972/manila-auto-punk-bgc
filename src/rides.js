// Ride requests (card t_8df7af71, career mode): the fictional app 'Pasada Pro' on the in-game phone (phone.js) offers a ride, the player accepts,
// drives to the passenger waiting at the kerb (marker + route on the phone GPS, mini-map and, if ARROWS is on, soft arrows on the road),
// stops next to them, they get in (up to 5 on a tricycle - more than it has seats: that is the joke - top speed falls and the body wobbles),
// the GPS then leads to a NAMED place (data/places.js, real streets from the map data), stop there, the fare is paid with a 'ka-ching'.
// Fare = per head (base + route metres x perMetre) x the vehicle's multiplier (data/vehicles.js, from the seats), up to +35 % for a fast trip,
// less 2 % per point of damage taken on the trip (never below 40 %). All numbers: SETTINGS.rides.
import * as T from '../vendor/three.module.min.js';
import { st, car, vehicleNow } from './car.js';
import { D, ground, roadDist, hitsBuilding, roadWidth } from './world.js';
import { surfaceAt } from './ground.js';
import { planRoute, snapToGraph, setDestination, clearDestination, mapInfo } from './map.js';
import { navState, navPrefs } from './nav.js';
import { earn, earnFare } from './wallet.js';
import { data, commit } from './save.js';
import { markers, addMarker } from './markers.js';
import { SETTINGS } from './settings.js';
import { PLACES, PASSENGERS } from '../data/places.js';
import { fareK } from '../data/vehicles.js';
import { makePassenger, faceYaw } from './people.js';
import { t, tr, onLang } from './i18n.js';
import { streetNear } from './fares.js';
import { showPayout } from './goal.js';
import { initPhone, setPhone, setTimer, drawGps, hidePhone } from './phone.js';
import { kaching, laugh } from './audio.js';
import { say } from './ui.js';
import { walker } from './walker.js';
import { race } from './race.js';
import { workshop } from './workshop.js';

const R = SETTINGS.rides;
const ARROW_KEY = 'manila-arrows';
export const ride = { phase: 'idle', timer: R.firstOffer, offer: null, ans: 0, t0: 0, dmg0: 0, crashes0: 0, lastPts: null, arrows: true, paid: null,
  stats: { offers: 0, accepted: 0, skipped: 0, missed: 0, paid: 0, earned: 0, cancelled: 0 } };
try { ride.arrows = localStorage.getItem(ARROW_KEY) == null ? R.roadArrows : localStorage.getItem(ARROW_KEY) === '1'; } catch (e) { ride.arrows = R.roadArrows; }
export function setArrows(on) { ride.arrows = !!on; navPrefs.line = !!on; try { localStorage.setItem(ARROW_KEY, on ? '1' : '0'); } catch (e) { /* ignore */ } if (arrowMesh) arrowMesh.visible = ride.arrows && arrowN > 0; }

let laughT = 1.5, scene0 = null, crew = [], marks = {}, mapMark = null, arrowMesh = null, arrowN = 0, frame = 0, navT = 0, nav = null, gpsT = 0;

// ------------------------------------------------------------------------------------------------ places + pick-up points
let PLACE_LIST = null, PICK_LIST = null;
const SKIP_ROAD = /footway|path|steps|pedestrian|cycleway|corridor|track|bridleway|service/;
const MINOR = /^Lane |Driveway|Drop-off|Lobby|Entrance|Minipark/;
function resolvePlaces() {
  if (PLACE_LIST) return PLACE_LIST; PLACE_LIST = [];
  for (const p of PLACES) {
    let best = null, bl = 0;
    for (const r of D.R) { if (r.n !== p.street || r.p.length < 2) continue; let L = 0; for (let i = 1; i < r.p.length; i++) L += Math.hypot(r.p[i][0] - r.p[i - 1][0], r.p[i][1] - r.p[i - 1][1]); if (L > bl) { bl = L; best = r; } }
    if (!best) continue;
    let want = bl * p.at, x = best.p[0][0], y = best.p[0][1];
    for (let i = 1; i < best.p.length; i++) { const a = best.p[i - 1], b = best.p[i], l = Math.hypot(b[0] - a[0], b[1] - a[1]); if (want <= l || i === best.p.length - 1) { const f = Math.min(1, want / Math.max(l, 0.01)); x = a[0] + (b[0] - a[0]) * f; y = a[1] + (b[1] - a[1]) * f; break; } want -= l; }
    const sn = snapToGraph(x, y); if (!sn || sn.d > 40) continue;
    PLACE_LIST.push({ name: p.name, street: p.street, kind: p.kind, x: sn.x, y: sn.y });
  }
  return PLACE_LIST;
}
function pickPoints() {
  if (PICK_LIST) return PICK_LIST; PICK_LIST = [];
  for (const r of D.R) {
    if (!r.n || MINOR.test(r.n) || SKIP_ROAD.test(r.t)) continue; let w = 8; try { w = roadWidth(r); } catch (e) { /* ignore */ }
    if (w < 6) continue;
    for (const q of r.p) PICK_LIST.push({ x: q[0], y: q[1], street: r.n });
  }
  return PICK_LIST;
}
const wpick = list => { let tot = 0; for (const [, w] of list) tot += w; let r = Math.random() * tot; for (const [v, w] of list) { r -= w; if (r <= 0) return v; } return list[0][0]; };

/** where a person stands beside the road: the nearest pavement spot to the road-centre point (x, y), clear of buildings. Returns { x, y, tx, ty } (tx,ty = unit along the road there) */
function kerbFor(nx, ny) {
  let best = null;
  for (const pass of [1, 0]) {
    for (let k = 0; k < 28; k++) {
      const ang = k / 28 * 6.2832, dx = Math.cos(ang), dy = Math.sin(ang);
      for (let dd = 1; dd < 16; dd += 0.5) {
        const x = nx + dx * dd, y = ny + dy * dd;
        if (roadDist(x, y) > 1.1 && !hitsBuilding(x, y) && !hitsBuilding(x + 0.5, y) && !hitsBuilding(x - 0.5, y) && !hitsBuilding(x, y + 0.5) && !hitsBuilding(x, y - 0.5) && (pass === 0 || surfaceAt(x, y) === 1)) { if (!best || dd < best.d) best = { x, y, d: dd, dx, dy }; break; }
      }
    }
    if (best) break;
  }
  if (!best) best = { x: nx + 3, y: ny, d: 3, dx: 1, dy: 0 };
  return { x: best.x, y: best.y, tx: -best.dy, ty: best.dx };
}

// ------------------------------------------------------------------------------------------------ an offer
function makeOffer(forceKind) {
  const veh = vehicleNow(), places = resolvePlaces(), pts = pickPoints();
  if (!places.length || !pts.length) return null;
  for (let attempt = 0; attempt < 8; attempt++) {
    const cand = pts.filter(p => { const d = Math.hypot(p.x - st.x, p.y - st.y); return d >= R.pickupDist[0] && d <= R.pickupDist[1]; });
    if (!cand.length) { if (attempt > 2) break; continue; }
    const pk = cand[Math.floor(Math.random() * cand.length)], sn = snapToGraph(pk.x, pk.y); if (!sn || sn.d > 12) continue;
    const dr = places.filter(p => { const d = Math.hypot(p.x - sn.x, p.y - sn.y); return d >= R.tripDist[0] && d <= R.tripDist[1] && p.street !== pk.street; });
    if (!dr.length) continue;
    const fresh = dr.filter(p => !data.known.includes(p.name)), pool = fresh.length && Math.random() < 0.65 ? fresh : dr, drop = pool[Math.floor(Math.random() * pool.length)];
    const r1 = planRoute(st.x, st.y, sn.x, sn.y, st.a), r2 = planRoute(sn.x, sn.y, drop.x, drop.y); if (!r1 || !r2) continue;   // nav1: both legs must be drivable on the directed graph (one-ways respected)
    const party = Math.min(veh.party, wpick(R.party[veh.id] || R.party.tricycle));
    const kerb = kerbFor(sn.x, sn.y); if (Math.hypot(kerb.x - sn.x, kerb.y - sn.y) > 8.5) continue;   // nav1: the passenger must stand where a car on the carriageway can stop next to them (<= 12 m with the lane offset)
    const o = { id: ++offerId, name: PASSENGERS[Math.floor(Math.random() * PASSENGERS.length)], party, model: Math.floor(Math.random() * 8),
      pick: { x: sn.x, y: sn.y, kx: kerb.x, ky: kerb.y, tx: kerb.tx, ty: kerb.ty, street: pk.street }, drop: { ...drop }, d1: r1.len, d2: r2.len, new: !data.known.includes(drop.name) };
    o.fare = fareFor(o, veh, 0, 0, 0).pay;   // the advertised fare: no bonus, no damage
    return o;
  }
  return null;
}
let offerId = 0;

/** the fare: per head (base + route metres) x multiplier, +speed bonus, -damage. Returns { pay, base, bonus, cut } */
function fareFor(o, veh, secs, dmg, crashes) {
  const P = R.pay, base = o.party * (P.base + o.d2 * P.perMetre) * fareK(veh);
  const par = o.d2 / P.parSpeed, bonusK = secs > 0 ? Math.max(0, Math.min(1, (par - secs) / par)) * P.speedBonus : 0;
  const cutK = Math.max(P.minK, 1 - dmg * P.dmgCut - crashes * 0.02);
  const pay = Math.round(base * (1 + bonusK) * cutK);
  return { pay, base: Math.round(base), bonus: Math.round(base * bonusK), cut: Math.round(base * (1 + bonusK)) - pay };
}

// ------------------------------------------------------------------------------------------------ passengers (crew)
const SEATS = {   // look2b: body-local hip points on the modelled seats (tools/vehicles scripts: tricycle sidecar bench top 0.99, saddle 0.90; jeepney benches 1.08, front seat 1.12)
  tricycle: [
    { p: [0.15, 0.99, 0.48], ry: Math.PI, pose: 'sit' }, { p: [0.47, 0.99, 0.48], ry: Math.PI, pose: 'sit' }, { p: [-0.62, 0.92, 0.56], ry: Math.PI, pose: 'sit' },
    { p: [0.15, 0.42, 1.12], ry: 0, pose: 'idle' }, { p: [1.02, 0.4, 0.35], ry: Math.PI / 2, pose: 'idle' },
    { p: [0.31, 1.20, 0.34], ry: Math.PI, pose: 'sit', k: 0.72 }],   // m48: the sixth (a kid) sits ON the laps of the sidecar pair (stacked), small so the head stays under the roof
  jeepney: [
    { p: [0.46, 1.12, -0.40], ry: Math.PI, pose: 'sit' },   // the front seat beside the driver
    { p: [-0.62, 1.08, 0.40], ry: Math.PI / 2, pose: 'sit' }, { p: [0.62, 1.08, 0.40], ry: -Math.PI / 2, pose: 'sit' },
    { p: [-0.62, 1.08, 1.30], ry: Math.PI / 2, pose: 'sit' }, { p: [0.62, 1.08, 1.30], ry: -Math.PI / 2, pose: 'sit' },
    { p: [-0.62, 1.08, 2.20], ry: Math.PI / 2, pose: 'sit' }, { p: [0.62, 1.08, 2.20], ry: -Math.PI / 2, pose: 'sit' },   // rows down the benches
    { p: [-0.5, 0.60, 3.30], ry: 0, pose: 'idle' }, { p: [0.5, 0.60, 3.30], ry: 0, pose: 'idle' }],   // riders 8-9 stand on the rear step, hanging on (the classic jeepney sabit), where the player can see them
};
const V3 = new T.Vector3();
function spawnCrew(o) {
  clearCrew();
  for (let i = 0; i < o.party; i++) {
    const api = makePassenger((o.model + i * 3) % 8, 'wave', i < 2 ? 'near' : 'far'); scene0.add(api.root);
    const off = (i - (o.party - 1) / 2) * 0.8;
    const m = { api, i, x: o.pick.kx + o.pick.tx * off, y: o.pick.ky + o.pick.ty * off, state: 'wave', f: 0, from: null, to: null };
    api.root.position.set(m.x, ground(m.x, m.y), -m.y); faceYaw(api.root, Math.atan2(o.pick.y - m.y, o.pick.x - m.x)); crew.push(m);
  }
}
function clearCrew() { for (const m of crew) { if (m.api.root.parent) m.api.root.parent.remove(m.api.root); } crew = []; }
const seatsFor = veh => SEATS[veh.id] || SEATS.tricycle;
/** start walking to / from the vehicle: dir 'in' (kerb -> seat) or 'out' (seat -> kerb of the drop-off) */
function startMove(dir) {
  const seats = seatsFor(vehicleNow());
  crew.forEach((m, i) => {
    const s = seats[i % seats.length];
    if (dir === 'in') { car.updateMatrixWorld(); V3.set(...s.p); car.localToWorld(V3); m.from = new T.Vector3(m.api.root.position.x, m.api.root.position.y, m.api.root.position.z); m.to = V3.clone(); }
    else {
      const o = ride.offer, off = (i - (crew.length - 1) / 2) * 0.8, kx = o.drop.kx + o.drop.tx * off, ky = o.drop.ky + o.drop.ty * off;
      const wp = new T.Vector3(); m.api.root.getWorldPosition(wp); scene0.add(m.api.root); m.api.root.rotation.set(0, 0, 0); m.api.root.scale.set(1, 1, 1); m.api.root.position.copy(wp);
      m.from = wp; m.to = new T.Vector3(kx, ground(kx, ky), -ky);
    }
    m.state = dir; m.f = 0; m.api.setPose('walk');
    const dx = m.to.x - m.from.x, dz = m.to.z - m.from.z; m.api.root.rotation.y = Math.atan2(dx, dz);
  });
}
/** look2b: the people already sitting in the modelled jeepney (vehicles.js 'crew_ambient') make room while a fare is aboard */
const ambientCrew = (on) => { const g = car.getObjectByName('crew_ambient'); if (g) g.visible = on; };
/** attach everybody to the vehicle body on their seat */
function seatCrew() {
  ambientCrew(false);
  const seats = seatsFor(vehicleNow());
  crew.forEach((m, i) => { const s = seats[i % seats.length], r = m.api.root; car.add(r); r.position.set(...s.p); r.rotation.set(0, s.ry, 0); r.scale.setScalar((vehicleNow().id === 'tricycle' ? 0.9 : 1) * (s.k || 1) * 0.93 / SETTINGS.vehicleScale); m.api.setPose(s.pose); m.state = 'seated'; });
}
function updateCrew(dt) {
  for (const m of crew) {
    m.api.update(dt);
    if (m.state === 'in' || m.state === 'out') {
      m.f = Math.min(1, m.f + dt / R.board);
      if (m.state === 'in') { car.updateMatrixWorld(); const s = seatsFor(vehicleNow())[m.i % seatsFor(vehicleNow()).length]; V3.set(...s.p); car.localToWorld(V3); m.to.copy(V3); }
      m.api.root.position.lerpVectors(m.from, m.to, m.f); const dx = m.to.x - m.from.x, dz = m.to.z - m.from.z; if (Math.hypot(dx, dz) > 0.05) m.api.root.rotation.y = Math.atan2(dx, dz);
    }
  }
}

// ------------------------------------------------------------------------------------------------ markers (cone + ring + beam)
function makeMarker(hex) {
  const g = new T.Group(), mat = new T.MeshBasicMaterial({ color: hex, transparent: true, opacity: 0.9, depthWrite: false, blending: T.AdditiveBlending, toneMapped: false, fog: false });
  const cone = new T.Mesh(new T.ConeGeometry(0.42, 0.8, 14).rotateX(Math.PI), mat); cone.name = 'cone'; g.add(cone);
  const ring = new T.Mesh(new T.RingGeometry(1.4, 1.75, 36).rotateX(-Math.PI / 2), mat); ring.position.y = 0.12; ring.name = 'ring'; g.add(ring);
  const cg = new T.CylinderGeometry(0.5, 0.5, 8, 12, 1, true), n = cg.attributes.position.count, col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { const k = (cg.attributes.position.getY(i) + 4) / 8, v = (1 - k) * (1 - k) * 0.7; col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = v; }
  cg.setAttribute('color', new T.BufferAttribute(col, 3)); cg.translate(0, 4, 0);
  const beam = new T.Mesh(cg, new T.MeshBasicMaterial({ color: hex, vertexColors: true, transparent: true, blending: T.AdditiveBlending, depthWrite: false, side: T.DoubleSide, toneMapped: false, fog: false })); beam.name = 'beam'; g.add(beam);
  for (const m of g.children) { m.userData.noReflect = true; m.userData.noShadow = true; m.frustumCulled = false; m.renderOrder = 6; }
  g.visible = false; return g;
}
function placeMarker(g, x, y, head, now) { g.visible = true; const gy = ground(x, y); g.position.set(x, gy, -y); g.getObjectByName('cone').position.y = head + Math.sin(now * 0.005) * 0.18; const s = 1 + 0.06 * Math.sin(now * 0.006); g.getObjectByName('ring').scale.set(s, 1, s); }

// ------------------------------------------------------------------------------------------------ route arrows on the road
function initArrows(scene) {
  const A = R.arrows, s = A.size, sh = new T.Shape();
  sh.moveTo(0, -s * 0.55); sh.lineTo(s * 0.55, s * 0.25); sh.lineTo(s * 0.22, s * 0.25); sh.lineTo(0, -s * 0.12); sh.lineTo(-s * 0.22, s * 0.25); sh.lineTo(-s * 0.55, s * 0.25); sh.closePath();
  const g = new T.ShapeGeometry(sh); g.rotateX(-Math.PI / 2);   // lies flat, points to -z (the model front)
  arrowMesh = new T.InstancedMesh(g, new T.MeshBasicMaterial({ color: 0x19f0c8, transparent: true, opacity: 0.75, depthWrite: false, blending: T.AdditiveBlending, toneMapped: false, fog: false, side: T.DoubleSide, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6 }), A.n);
  arrowMesh.frustumCulled = false; arrowMesh.count = 0; arrowMesh.renderOrder = 5; arrowMesh.userData.noReflect = true; arrowMesh.userData.noShadow = true; arrowMesh.visible = false; scene.add(arrowMesh);
}
const M4 = new T.Matrix4(), Q4 = new T.Quaternion(), UP = new T.Vector3(0, 1, 0), SC = new T.Vector3(1, 1, 1), PS = new T.Vector3();
function updateArrows(now, ahead) {
  if (!arrowMesh) return; const A = R.arrows;
  if (!ride.arrows || !ahead || ahead.pts.length < 2 || (ride.phase !== 'pickup' && ride.phase !== 'trip')) { arrowMesh.visible = false; arrowN = 0; return; }
  const flow = (now * 0.0045) % 1; let n = 0, segI = 0, segStart = 0; const pts = ahead.pts;
  for (let k = 0; k < A.n; k++) {
    const dist = A.ahead + (k + 1 - flow) * A.spacing - A.spacing * 0.5;
    while (segI < pts.length - 2 && segStart + ahead.len[segI] < dist) { segStart += ahead.len[segI]; segI++; }
    if (segStart + ahead.len[segI] < dist - 0.01) break;
    const a = pts[segI], b = pts[segI + 1], l = ahead.len[segI] || 1, f = (dist - segStart) / l, x = a[0] + (b[0] - a[0]) * f, y = a[1] + (b[1] - a[1]) * f, ang = Math.atan2(b[1] - a[1], b[0] - a[0]);
    Q4.setFromAxisAngle(UP, ang - Math.PI / 2); PS.set(x, ground(x, y) + 0.16, -y); SC.setScalar(0.8 + 0.2 * Math.sin(k * 0.9 - now * 0.004)); M4.compose(PS, Q4, SC); arrowMesh.setMatrixAt(n++, M4);
  }
  arrowMesh.count = n; arrowN = n; arrowMesh.instanceMatrix.needsUpdate = true; arrowMesh.visible = n > 0;
}

// ------------------------------------------------------------------------------------------------ route as seen from the vehicle
/** the route from the vehicle onwards: { pts (first = nearest point on the route), len[], remain, turn, turnDist } */
function routeAhead() {
  const raw = mapInfo.route.pts || ride.lastPts; if (!raw || raw.length < 2) return null;
  let bi = 0, bt = 0, bd = 1e12;
  for (let i = 0; i < raw.length - 1; i++) { const a = raw[i], b = raw[i + 1], dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy || 1, tt = Math.max(0, Math.min(1, ((st.x - a[0]) * dx + (st.y - a[1]) * dy) / l2)), d = Math.hypot(st.x - a[0] - dx * tt, st.y - a[1] - dy * tt); if (d < bd) { bd = d; bi = i; bt = tt; } }
  const a = raw[bi], b = raw[bi + 1], pts = [[a[0] + (b[0] - a[0]) * bt, a[1] + (b[1] - a[1]) * bt]]; for (let i = bi + 1; i < raw.length; i++) pts.push(raw[i]);
  const len = []; let remain = 0; for (let i = 0; i < pts.length - 1; i++) { const l = Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]); len.push(l); remain += l; }
  const turn = navState.dir === 'left' ? -1 : navState.dir === 'right' ? 1 : 0, turnDist = navState.on && turn ? navState.dist : remain;   // nav1: the turn comes from real junctions on the road graph (nav.js), not from the angle of the polyline
  return { pts, len, remain, turn, turnDist, off: bd };
}

// ------------------------------------------------------------------------------------------------ the state machine
function showOffer(o) { ride.offer = o; ride.phase = 'offer'; ride.ans = R.answer; ride.stats.offers++; setPhone({ kind: 'offer', offer: o }); }
function goIdle(gap) { ride.phase = 'idle'; ride.offer = null; ride.timer = gap ?? (R.gap[0] + Math.random() * (R.gap[1] - R.gap[0])); setPhone({ kind: 'idle' }); }
export function accept() {
  if (ride.phase !== 'offer') return false; const o = ride.offer; ride.stats.accepted++; ride.phase = 'pickup';
  spawnCrew(o); setDestination(o.pick.x, o.pick.y, 'pick'); ride.lastPts = null; marks.pick.visible = true;
  mapMark = addMarker({ x: o.pick.kx, y: o.pick.ky, kind: 'fare', label: o.name }); startNav(); return true;
}
export function skip() { if (ride.phase !== 'offer') return false; ride.stats.skipped++; goIdle(); return true; }
export function cancel() {
  if (ride.phase !== 'pickup' && ride.phase !== 'trip') return false; ride.stats.cancelled++; say(t('cancelled'), '', true);
  if (ride.phase === 'trip') { for (const m of crew) { m.api.root.visible = false; } }
  endRide(); goIdle(10); return true;
}
function endRide() { clearCrew(); ambientCrew(true); st.load = 0; st.crowd = 0; clearDestination(); ride.lastPts = null; for (const k in marks) marks[k].visible = false; dropMarkerMap(); nav = null; if (arrowMesh) { arrowMesh.visible = false; arrowN = 0; } }
function dropMarkerMap() { if (mapMark) { const i = markers.indexOf(mapMark); if (i >= 0) markers.splice(i, 1); mapMark = null; } }
function startNav() { navT = 0; }

let dwell = 0;
const stopped = () => Math.abs(st.v) <= R.stopSpeed;

function pay() {
  const o = ride.offer, veh = vehicleNow(), secs = (performance.now() - ride.t0) / 1000, dmg = Math.max(0, st.damage - ride.dmg0), cr = st.crashes - ride.crashes0;
  const f = fareFor(o, veh, secs, dmg, cr), lines = [];
  const grp = o.party >= 3 && veh.id === 'jeepney';   // m49 career step 3: a jeepney group fare (3-8 riders), counted in the save
  if (grp) { lines.unshift(t('group_fare', { n: o.party })); const S = data.stats; S.groupFares = (S.groupFares || 0) + 1; S.groupEarned = (S.groupEarned || 0) + f.pay; S.bestGroup = Math.max(S.bestGroup || 0, f.pay); }
  if (f.bonus > 0) lines.push(t('tip_fast') + ' +' + f.bonus); if (f.cut > 0) lines.push(t('tip_bumps') + ' -' + f.cut);
  earnFare(f.pay, tr('why_fare')); data.stats.fares++; ride.stats.paid++; ride.stats.earned += f.pay; if (!data.known.includes(o.drop.name)) data.known.push(o.drop.name); commit();
  kaching(); ride.paid = { pay: f.pay, bonus: f.bonus, cut: f.cut, at: performance.now() }; setPhone({ kind: 'paid', pay: f.pay, lines }); showPayout(f.pay, o.drop.name, lines);
  clearDestination();   // robot2: the ARRIVE banner (DROP-OFF - 9 m to go) used to stay under the fare-paid popup for another 1.5 s; the ride is paid, so the route and its banner go now
}

export function updateRides(dt, now) {
  if (!scene0) return; frame++;
  const racing = race.phase === 'cd' || race.phase === 'run'; hidePhone(racing);
  const busy = walker.on || workshop.open || workshop.busy || racing;
  // idle: wait, then offer
  if (ride.phase === 'idle') { if (!busy) ride.timer -= dt; if (ride.timer <= 0) { const o = makeOffer(); if (o) showOffer(o); else ride.timer = 3; } }
  else if (ride.phase === 'offer') { ride.ans -= dt; setTimer(ride.ans / R.answer); if (ride.ans <= 0) { ride.stats.missed++; say(t('missed'), '', true); goIdle(); } }
  else if (ride.phase === 'pickup') {
    const o = ride.offer; placeMarker(marks.pick, o.pick.kx, o.pick.ky, 3.1, now);
    const d = Math.hypot(st.x - o.pick.kx, st.y - o.pick.ky);
    if (d <= R.arrive && stopped()) { dwell += dt; if (dwell >= R.dwell) { dwell = 0; ride.phase = 'board'; ride.bt = R.board; marks.pick.visible = false; startMove('in'); } } else dwell = 0;
  } else if (ride.phase === 'board') {
    ride.bt -= dt; if (ride.bt <= 0) {
      const o = ride.offer, veh = vehicleNow(); seatCrew(); laughT = 0.8; st.crowd = o.party; st.load = Math.max(0, o.party - veh.seats); if (st.load > 0) say(t('overload'), '', false);
      ride.phase = 'trip'; ride.t0 = performance.now(); ride.dmg0 = st.damage; ride.crashes0 = st.crashes; ride.lastPts = null;
      dropMarkerMap(); mapMark = addMarker({ x: o.drop.x, y: o.drop.y, kind: 'fare', label: o.drop.name }); setDestination(o.drop.x, o.drop.y, 'drop'); marks.drop.visible = true;
    }
  } else if (ride.phase === 'trip') {
    if (st.load > 0) { laughT -= dt; if (laughT <= 0) { laugh(Math.min(1, st.load / 3)); const L = R.cram.laughEvery; laughT = L[0] + Math.random() * (L[1] - L[0]); } }   // m48: the crammed crew laughs / clucks now and then (mute button respected inside laugh())
    const o = ride.offer; placeMarker(marks.drop, o.drop.x, o.drop.y, 3.4, now);
    const d = Math.hypot(st.x - o.drop.x, st.y - o.drop.y);
    if (d <= R.arrive && stopped()) { dwell += dt; if (dwell >= R.dwell) { dwell = 0; o.drop.kx = undefined; const k = kerbFor(o.drop.x, o.drop.y); Object.assign(o.drop, { kx: k.x, ky: k.y, tx: k.tx, ty: k.ty }); ride.phase = 'alight'; ride.bt = R.board; marks.drop.visible = false; startMove('out'); st.load = 0; st.crowd = 0; pay(); } } else dwell = 0;
  } else if (ride.phase === 'alight') {
    ride.bt -= dt; if (ride.bt <= 0) { for (const m of crew) { m.api.setPose('wave'); m.state = 'wave'; } ride.phase = 'paid'; ride.bt = 3.2; clearDestination(); dropMarkerMap(); nav = null; }
  } else if (ride.phase === 'paid') {
    ride.bt -= dt; if (ride.bt <= 0) { clearCrew(); goIdle(); }
  }
  updateCrew(dt);
  // the phone GPS (a few times a second) + arrows
  if (ride.phase === 'pickup' || ride.phase === 'trip') {
    if (mapInfo.route.pts) ride.lastPts = mapInfo.route.pts.map(p => p);
    const o = ride.offer, ah = routeAhead(); gpsT -= dt;
    const goalTxt = ride.phase === 'pickup' ? t('go_pickup', { name: o.name }) + ' - ' + o.pick.street : t('go_dropoff', { place: o.drop.name }), fare = o.fare;
    if (frame % 20 === 1 || (nav && nav.goal !== goalTxt)) { nav = { goal: goalTxt }; setPhone({ kind: 'nav', phase: ride.phase, goal: goalTxt, fare }); }
    updateArrows(now, ah);
    if (ah && frame % 3 === 0) {
      if (frame % 24 === 0 || !ride.street) ride.street = streetNear(st.x, st.y);
      drawGps({ pts: ah.pts, me: st, goal: ride.phase === 'pickup' ? [o.pick.kx, o.pick.ky] : [o.drop.x, o.drop.y], dropoff: ride.phase === 'trip', turn: ah.turn, turnDist: ah.turnDist, remain: ah.remain, street: ride.street || '', now });
    }
  } else updateArrows(now, null);
}

// ------------------------------------------------------------------------------------------------ init + test hooks
export function initRides(scene) {
  scene0 = scene; marks.pick = makeMarker(0xffd34d); marks.drop = makeMarker(0x35ffb0); scene.add(marks.pick, marks.drop); 
  // the older stop-to-stop fares (fares.js) are replaced by ride requests: their map stops go; the painted yellow bays stay as street decoration
  for (let i = markers.length - 1; i >= 0; i--) if (markers[i].kind === 'stop' || markers[i].kind === 'fare') markers.splice(i, 1);
  initPhone({ accept, skip, cancel }); setPhone({ kind: 'idle' }); onLang(() => { if (ride.phase === 'offer') setPhone({ kind: 'offer', offer: ride.offer }); });
  addEventListener('keydown', e => { if (e.key === 'Enter') accept(); });
}
/** for check scripts: make an offer now (instead of waiting) */
function forceOffer() { if (ride.phase === 'offer') return ride.offer; if (ride.phase !== 'idle') return null; const o = makeOffer(); if (o) showOffer(o); return o; }
/** balance estimate: sample many offers for the vehicle, mean fare and the minutes to afford the jeepney from the start credits */
function estimate(n = 200, vehId = 'tricycle') {
  const veh = { tricycle: { id: 'tricycle', seats: 3, party: 6 }, jeepney: { id: 'jeepney', seats: 16, party: 4 } }[vehId];
  const saved = vehicleNow; void saved; let fares = 0, secs = 0, got = 0, parties = 0, dsum = 0;
  for (let i = 0; i < n; i++) {
    const places = resolvePlaces(), pts = pickPoints(); if (!places.length) break;
    const cand = pts.filter(p => Math.hypot(p.x - st.x, p.y - st.y) < R.pickupDist[1] && Math.hypot(p.x - st.x, p.y - st.y) > R.pickupDist[0]); if (!cand.length) break;
    const pk = cand[Math.floor(Math.random() * cand.length)], sn = snapToGraph(pk.x, pk.y), dr = places.filter(p => { const d = Math.hypot(p.x - sn.x, p.y - sn.y); return d >= R.tripDist[0] && d <= R.tripDist[1] && p.street !== pk.street; }); if (!dr.length) continue;
    const drop = dr[Math.floor(Math.random() * dr.length)], r1 = planRoute(st.x, st.y, sn.x, sn.y), r2 = planRoute(sn.x, sn.y, drop.x, drop.y); if (!r1 || !r2) continue;
    const party = Math.min(veh.party, wpick(R.party[veh.id])), o = { party, d2: r2.len };
    // a good driver: average speed R.speedAvg on the trip
    const tripSecs = r2.len / R.speedAvg; fares += fareFor(o, veh, tripSecs, 0, 0).pay; secs += (r1.len + r2.len) / R.speedAvg + R.overhead + (R.gap[0] + R.gap[1]) / 2 + 3; parties += party; got++; dsum += r1.len + r2.len;
  }
  const mean = fares / Math.max(1, got), per = secs / Math.max(1, got), price = 1800, start = SETTINGS.credits.start;
  return { samples: got, meanFare: +mean.toFixed(1), meanSecsPerRide: +per.toFixed(1), meanParty: +(parties / Math.max(1, got)).toFixed(2), meanMetres: Math.round(dsum / Math.max(1, got)), ridesToJeepney: Math.ceil((price - start) / mean), minutesToJeepney: +(Math.ceil((price - start) / mean) * per / 60).toFixed(1) };
}
export const ridesDbg = { ride, forceOffer, accept, skip, cancel, estimate, places: resolvePlaces, kerbFor, offerNow: makeOffer, fareFor };
