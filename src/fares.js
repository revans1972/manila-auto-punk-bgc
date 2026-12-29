// Passengers (card t_0b025d97): stop at a marked stop (a yellow bay by a shelter, gold beam while a passenger waits), the passenger gets in,
// the map points to another stop, stop there and the fare is paid: base + distance. Each damaging hit with a passenger aboard cuts the fare.
import * as T from '../vendor/three.module.min.js';
import { STOPS } from './street-props.js';
import { st } from './car.js';
import { ground, D, roadDist } from './world.js';
import { markers, addMarker } from './markers.js';
import { setDestination, clearDestination } from './map.js';
import { earn, earnFare } from './wallet.js';
import { data, commit } from './save.js';
import { setFare, say } from './ui.js';
import { SETTINGS } from './settings.js';
import { mulberry32 } from './geom.js';
import { tr } from './i18n.js';

const F = SETTINGS.credits.fare, rng = mulberry32(0xFA2E);
export const fare = { phase: 'idle', from: null, to: null, pay: 0, dwell: 0, hits: 0, stops: [] };

export function streetNear(x, y) {
  let best = 1e9, name = '';
  for (const r of D.R) { if (!r.n) continue; for (let i = 0; i < r.p.length - 1; i++) { const a = r.p[i], b = r.p[i + 1], dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy || 1, t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / l2)), d = Math.hypot(x - a[0] - dx * t, y - a[1] - dy * t); if (d < best) { best = d; name = r.n; } } }
  return name;
}

export function initFares(scene) {
  // the yellow bay: from the shelter, walk towards the road until we are 1.4 m onto the tarmac; lay a 7 x 2.3 m marking along the road
  const bays = [], texC = document.createElement('canvas'); texC.width = 256; texC.height = 96; { const g = texC.getContext('2d'); g.clearRect(0, 0, 256, 96); g.strokeStyle = '#f2c10a'; g.lineWidth = 8; g.strokeRect(6, 6, 244, 84); g.fillStyle = '#f2c10a'; g.font = '900 44px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(tr('sign_stop'), 128, 50); }
  const tex = new T.CanvasTexture(texC); tex.colorSpace = T.SRGBColorSpace; tex.anisotropy = 4;
  STOPS.forEach((s, i) => {
    let best = null;
    for (let k = 0; k < 16; k++) { const a = k / 16 * 6.283, dx = Math.cos(a), dy = Math.sin(a); for (let d = 0.4; d < 9; d += 0.25) { if (roadDist(s.x + dx * d, s.y + dy * d) < -1.4) { if (!best || d < best.d) best = { d, dx, dy }; break; } } }
    if (!best) return;
    const bx = s.x + best.dx * best.d, by = s.y + best.dy * best.d, rot = Math.atan2(-best.dx, best.dy);   // long side across the push direction = along the road
    const e = { i, x: s.x, y: s.y, bx, by, rot, name: streetNear(s.x, s.y), cool: 0, label: '' }; e.label = tr('stop_n', { n: bays.length + 1 });
    e.marker = addMarker({ x: s.x, y: s.y, kind: 'stop', label: e.label }); bays.push(e);
  });
  fare.stops = bays;
  if (bays.length) {
    const g = new T.PlaneGeometry(7, 2.3); g.rotateX(-Math.PI / 2);
    const mat = new T.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -5, opacity: 0.9, toneMapped: false });
    const mesh = new T.InstancedMesh(g, mat, bays.length), m = new T.Matrix4(), q = new T.Quaternion(), UP = new T.Vector3(0, 1, 0);
    bays.forEach((b, i) => { q.setFromAxisAngle(UP, b.rot); m.compose(new T.Vector3(b.bx, ground(b.bx, b.by) + 0.07, -b.by), q, new T.Vector3(1, 1, 1)); mesh.setMatrixAt(i, m); });
    mesh.userData.noReflect = true; mesh.userData.noShadow = true; mesh.renderOrder = 3; scene.add(mesh);
    // beams: tall additive columns over the stops that matter right now
    const cg = new T.CylinderGeometry(0.55, 0.55, 9, 14, 1, true), n = cg.attributes.position.count, col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { const t = (cg.attributes.position.getY(i) + 4.5) / 9; const v = (1 - t) * (1 - t) * 0.8; col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = v; }
    cg.setAttribute('color', new T.BufferAttribute(col, 3)); cg.translate(0, 4.5, 0);
    beams = new T.InstancedMesh(cg, new T.MeshBasicMaterial({ color: 0xffffff, vertexColors: true, transparent: true, blending: T.AdditiveBlending, depthWrite: false, side: T.DoubleSide, toneMapped: false, fog: false }), 6);
    beams.frustumCulled = false; beams.renderOrder = 6; beams.count = 0; beams.userData.noReflect = true; beams.userData.noShadow = true; scene.add(beams);
  }
  console.log(`[fares] ${bays.length} marked stops`);
}
let beams = null;
const M4 = new T.Matrix4(), CL = new T.Color();
function pickDest(from) {
  const c = fare.stops.filter(s => s !== from && Math.hypot(s.x - from.x, s.y - from.y) >= F.minTrip && Math.hypot(s.x - from.x, s.y - from.y) <= F.maxTrip);
  const pool = c.length ? c : fare.stops.filter(s => s !== from).sort((a, b) => Math.hypot(b.x - from.x, b.y - from.y) - Math.hypot(a.x - from.x, a.y - from.y)).slice(0, 2);
  return pool.length ? pool[Math.floor(rng() * pool.length)] : null;
}
const near = (s, r) => Math.hypot(s.bx - st.x, s.by - st.y) <= r || Math.hypot(s.x - st.x, s.y - st.y) <= r;

export function updateFares(dt, now) {
  if (!fare.stops.length) return;
  const slow = Math.abs(st.v) <= F.stopSpeed;
  for (const s of fare.stops) s.cool = Math.max(0, s.cool - dt);
  if (fare.phase === 'idle') {
    let hit = null; for (const s of fare.stops) if (!s.cool && near(s, F.stopRadius)) hit = s;
    if (hit && slow) { fare.dwell += dt; if (fare.dwell >= F.dwell) { const to = pickDest(hit); fare.dwell = 0; if (to) { fare.phase = 'carry'; fare.from = hit; fare.to = to; fare.hits = st.crashes; const dist = Math.hypot(to.x - hit.x, to.y - hit.y) * 1.25; fare.pay = Math.round(F.base + dist * F.perMetre); hit.cool = F.cooldown; setDestination(to.x, to.y); say(tr('passenger_aboard'), tr('to_place', { place: to.name || to.label })); } } } else fare.dwell = 0;
  } else {
    const hurt = st.crashes - fare.hits; const pay = Math.max(Math.round(fare.pay * 0.4), Math.round(fare.pay * Math.pow(0.88, hurt)));
    if (near(fare.to, F.stopRadius) && slow) { fare.dwell += dt; if (fare.dwell >= F.dwell) { earnFare(pay, tr('why_fare')); data.stats.fares++; commit(); fare.to.cool = F.cooldown; fare.phase = 'idle'; fare.dwell = 0; clearDestination(); fare.to = null; } } else fare.dwell = 0;
    if (fare.phase === 'carry') { const d = Math.round(Math.hypot(fare.to.x - st.x, fare.to.y - st.y)); setFare(tr('fare') + ' ' + pay + ' ' + tr('credits') + ' > ' + (fare.to.name || fare.to.label) + ' ' + d + ' ' + tr('m')); }
  }
  if (fare.phase === 'idle') setFare(null);
  // markers + beams
  let nb = 0;
  const waiting = fare.phase === 'carry' ? [] : fare.stops.filter(s => !s.cool).map(s => [s, Math.hypot(s.x - st.x, s.y - st.y)]).filter(a => a[1] < 260).sort((a, b) => a[1] - b[1]).slice(0, 5).map(a => a[0]);   // the five nearest stops with a passenger waiting
  for (const s of fare.stops) {
    const target = fare.phase === 'carry' ? s === fare.to : waiting.includes(s);
    s.marker.kind = target ? 'fare' : 'stop';
    if (target && beams && nb < 6) { const k = fare.phase === 'carry' ? 1 : 0, w = 0.75 + 0.25 * Math.sin(now * 0.004 + s.i); M4.makeScale(w, 1, w).setPosition(s.bx, ground(s.bx, s.by), -s.by); beams.setMatrixAt(nb, M4); beams.setColorAt(nb, k ? CL.setRGB(0.5, 2.6, 0.9) : CL.setRGB(3.2, 2.2, 0.35)); nb++; }
  }
  if (beams) { beams.count = nb; beams.instanceMatrix.needsUpdate = true; if (beams.instanceColor) beams.instanceColor.needsUpdate = true; }
}
