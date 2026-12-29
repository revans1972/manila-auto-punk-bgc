// Roof animals gag (m40): a cockerel and a pig ride tied to the roof of the player's JEEPNEY while a fare is on board.
// Look (named, per Board rules): pig = pink-beige skin (matte, rough 0.85), darker snout, coarse bristle ears; cockerel = rust-orange body,
// green-black tail sickle, red comb and wattle, yellow beak and legs (all matte; there is no shine on feathers). Both sit on a woven rattan
// crate (warm brown) tied down with a rope band. Lit by the scene's sun (warm at day) and the street lamps (amber at night); no light of their own.
// Camera: the normal chase cam (about 5 m behind, 2.6 m up) and the landscape chase shot; the animals are about 0.45 m (pig) and 0.5 m (cockerel)
// tall, so they are made from smooth ellipsoids with enough width to read at phone size, not boxes.
// Motion: each animal is a little spring that is kicked by bumps (random road roughness that grows with speed), hard braking and crashes,
// plus a lean in corners. A kick above a threshold makes the animal complain (audio.js animalNoise), louder the harder the jolt.
import * as T from '../vendor/three.module.min.js';
import { st, car, vehicleNow } from './car.js';
import { ride } from './rides.js';
import { animalNoise } from './audio.js';

const ROOF_Y = 2.30;   // measured: the jeepney body top is 2.28-2.30 for z -1..1 (front is -z); the rear rack part is higher (2.64)
export const roofAnimals = { force: false, on: false, kicks: 0, noises: 0, last: '' };

const mat = (c, r = 0.85) => new T.MeshStandardMaterial({ color: c, roughness: r, metalness: 0 });
const M = { pig: mat(0xe8a79b), pigDark: mat(0xc4837a), snout: mat(0xd98f86), eye: mat(0x14100e, 0.4), crate: mat(0x9a6a3a, 0.95), rope: mat(0xd8c9a0, 0.9),
  cock: mat(0xc2561f), cockBack: mat(0x7a2a12), tail: mat(0x1d5a3c, 0.5), tail2: mat(0x0f2c3a, 0.5), comb: mat(0xd01a22, 0.6), beak: mat(0xf2b705, 0.6), leg: mat(0xe0a020, 0.7), white: mat(0xf2efe4, 0.5) };
function ell(g, m, sx, sy, sz, x, y, z, parent) { const me = new T.Mesh(g, m); me.scale.set(sx, sy, sz); me.position.set(x, y, z); me.castShadow = false; parent.add(me); return me; }
const SPH = new T.SphereGeometry(1, 14, 10), CYL = new T.CylinderGeometry(1, 1, 1, 10), CONE = new T.ConeGeometry(1, 1, 8), TOR = new T.TorusGeometry(1, 0.18, 6, 14, Math.PI * 1.6);

function makeCrate(w, l) {
  const g = new T.Group(); const h = 0.22;
  const box = new T.Mesh(new T.BoxGeometry(w, h, l, 1, 1, 1), M.crate); box.position.y = h / 2; g.add(box);
  for (const y of [0.07, 0.15]) { const b = new T.Mesh(new T.BoxGeometry(w + 0.015, 0.025, l + 0.015), M.rope); b.position.y = y; g.add(b); }   // woven bands
  return g;
}
function makePig() {
  const root = new T.Group(), body = new T.Group(); root.add(body);
  ell(SPH, M.pig, 0.27, 0.23, 0.42, 0, 0.36, 0, body);                       // barrel
  ell(SPH, M.pig, 0.2, 0.19, 0.2, 0, 0.4, -0.38, body);                      // head (front is -z)
  ell(CYL, M.snout, 0.09, 0.05, 0.09, 0, 0.37, -0.57, body).rotation.x = Math.PI / 2;   // snout disc
  for (const s of [-1, 1]) {
    const ear = ell(CONE, M.pigDark, 0.07, 0.15, 0.04, s * 0.13, 0.57, -0.36, body); ear.rotation.z = -s * 0.5; ear.rotation.x = -0.4;
    ell(SPH, M.eye, 0.025, 0.025, 0.025, s * 0.11, 0.46, -0.52, body);
    for (const z of [-0.22, 0.24]) ell(CYL, M.pigDark, 0.05, 0.14, 0.05, s * 0.15, 0.13, z, body);   // trotters
  }
  const tail = new T.Mesh(TOR, M.pigDark); tail.scale.set(0.06, 0.06, 0.06); tail.position.set(0, 0.46, 0.42); body.add(tail);   // curly tail
  return { root, body };
}
function makeCockerel() {
  const root = new T.Group(), body = new T.Group(); root.add(body);
  ell(SPH, M.cock, 0.15, 0.17, 0.24, 0, 0.3, 0.02, body);                    // body
  ell(SPH, M.cockBack, 0.13, 0.1, 0.2, 0, 0.4, 0.06, body);                  // darker saddle
  ell(CYL, M.cock, 0.05, 0.14, 0.05, 0, 0.5, -0.17, body).rotation.x = 0.35; // neck
  ell(SPH, M.white, 0.075, 0.075, 0.085, 0, 0.6, -0.22, body);               // head
  ell(SPH, M.comb, 0.025, 0.07, 0.085, 0, 0.69, -0.22, body);                // comb
  ell(SPH, M.comb, 0.03, 0.05, 0.03, 0, 0.55, -0.29, body);                  // wattle
  ell(CONE, M.beak, 0.03, 0.07, 0.03, 0, 0.6, -0.31, body).rotation.x = -Math.PI / 2;   // beak
  for (const s of [-1, 1]) { ell(SPH, M.eye, 0.014, 0.014, 0.014, s * 0.06, 0.62, -0.25, body); ell(CYL, M.leg, 0.014, 0.12, 0.014, s * 0.06, 0.1, 0.02, body); ell(SPH, M.leg, 0.04, 0.012, 0.06, s * 0.06, 0.03, -0.01, body); }
  [[0.2, M.tail, 0.0], [0.17, M.tail2, 0.12], [0.17, M.tail2, -0.12]].forEach(([len, m, rz]) => { const f = ell(CONE, m, 0.05, len * 2.2, 0.018, rz * 0.5, 0.52, 0.3, body); f.rotation.x = -0.9 - Math.abs(rz); f.rotation.z = rz; f.position.z += len * 0.35; });   // tail sickle
  return { root, body };
}

// ------------------------------------------------------------------------------------------------ rig
const grp = new T.Group(); grp.name = 'roofAnimals'; grp.visible = false;
const A = [];   // { kind, root, body, y, vy, tilt, vt, phase, voiceT, seed }
let built = false, prevV = 0, prevCrashes = 0, bumpT = 1.5, prevTurn = 0, sndCool = 0;
function build() {
  if (built) return; built = true;
  const cr1 = makeCrate(0.62, 0.9), cr2 = makeCrate(0.5, 0.6);
  const pig = makePig(), ck = makeCockerel();
  cr1.position.set(0.42, ROOF_Y, 0.2); pig.root.position.set(0.42, ROOF_Y + 0.22, 0.2); pig.root.rotation.y = 0.15; pig.root.scale.setScalar(1.35);
  cr2.position.set(-0.42, ROOF_Y, -0.05); ck.root.position.set(-0.42, ROOF_Y + 0.22, -0.05); ck.root.rotation.y = -0.25; ck.root.scale.setScalar(1.4);
  grp.add(cr1, cr2, pig.root, ck.root);
  A.push({ kind: 'pig', ...pig, y: 0, vy: 0, tilt: 0, vt: 0, roll: 0, vr: 0, phase: 0, voiceT: 4 + Math.random() * 4, bump: 1 }, { kind: 'cockerel', ...ck, y: 0, vy: 0, tilt: 0, vt: 0, roll: 0, vr: 0, phase: 2, voiceT: 6 + Math.random() * 6, bump: 1.3 });
  car.add(grp);
}
const jeepney = () => vehicleNow().id === 'jeepney';
const aboard = () => ride.phase === 'board' || ride.phase === 'trip' || ride.phase === 'alight' || ride.phase === 'paid';

/** per frame (main.js, after updateRides): show on a jeepney money round, wobble, make the noises */
export function updateRoofAnimals(dt, now) {
  const want = jeepney() && (roofAnimals.force || aboard()); if (want) build();
  if (grp.visible !== want) grp.visible = want; roofAnimals.on = want; if (!want) { prevV = st.v; prevCrashes = st.crashes; return; }
  const dv = dt > 0 ? (st.v - prevV) / dt : 0; prevV = st.v;
  const speed = Math.abs(st.v), t = now / 1000;
  let kick = 0;
  if (st.crashes !== prevCrashes) { if (st.crashes > prevCrashes) kick = 1.6; prevCrashes = st.crashes; }
  if (dv < -7 && speed > 2) kick = Math.max(kick, Math.min(1.2, -dv / 14));            // hard braking throws them forward
  bumpT -= dt * (0.4 + speed / 6);
  if (bumpT <= 0) { bumpT = 1 + Math.random() * 2.2; if (speed > 3) kick = Math.max(kick, Math.min(0.9, 0.25 + speed / 30 + Math.random() * 0.3)); }   // potholes and manhole covers
  if (roofAnimals.forceKick) { kick = roofAnimals.forceKick; roofAnimals.forceKick = 0; }
  const lean = -st.turn * Math.min(1, speed / 10) * 0.28, pitch = Math.max(-0.3, Math.min(0.3, -dv * 0.012));   // corners tilt them outward, accel/brake pitch them
  sndCool -= dt;
  for (const a of A) {
    if (kick) { a.vy += kick * 2.2 * a.bump; a.vt += (Math.random() - 0.5) * kick * 3 * a.bump; a.vr += (Math.random() - 0.5) * kick * 3 * a.bump; roofAnimals.kicks++; }
    a.vy += (-60 * a.y - 7 * a.vy) * dt; a.y += a.vy * dt; if (a.y < 0) { a.y = 0; if (a.vy < 0) a.vy = 0; }       // vertical hop (they land on the crate)
    a.vt += (-45 * a.tilt - 5 * a.vt) * dt; a.tilt += a.vt * dt;
    a.vr += (-45 * a.roll - 5 * a.vr) * dt; a.roll += a.vr * dt;
    const sway = Math.sin(t * 1.7 + a.phase) * 0.03 * (0.4 + Math.min(1, speed / 8));                       // gentle drive sway
    a.body.position.y = a.y * 0.12; a.body.rotation.x = a.tilt * 0.35 + pitch + sway; a.body.rotation.z = a.roll * 0.35 + lean + sway * 0.7;
    a.voiceT -= dt;
    const loud = Math.min(1, kick / 1.3);
    if (kick > 0.7 && sndCool <= 0 && Math.random() < 0.8) { sndCool = 2.5; roofAnimals.noises++; roofAnimals.last = a.kind + ':' + loud.toFixed(2); animalNoise(a.kind === 'pig' ? 'squeal' : 'cockerel', 0.45 + loud * 0.55); a.voiceT = 5 + Math.random() * 7; }
    else if (a.voiceT <= 0) { a.voiceT = a.kind === 'pig' ? 6 + Math.random() * 9 : 10 + Math.random() * 14; roofAnimals.noises++; roofAnimals.last = a.kind + ':idle'; animalNoise(a.kind === 'pig' ? 'grunt' : 'cockerel', 0.3); }
  }
}
export const roofDbg = { roofAnimals, grp, A };
