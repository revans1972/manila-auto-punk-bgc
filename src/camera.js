// Chase camera: smooth follow, leans into turns, widens the field of view with speed, shakes on a crash,
// and never sits inside a building (it slides in towards the car until the spot is clear).
import * as T from '../vendor/three.module.min.js';
import { st, car } from './car.js';
import { ground, hitsBuilding } from './world.js';
import { camCap } from './levels.js';
import { walker } from './walker.js';
import { SETTINGS } from './settings.js';

const C0 = SETTINGS.drive.cam, CL = { ...C0, ...SETTINGS.drive.camLand };
let C = C0;
export const camera = new T.PerspectiveCamera(C.fovBase, innerWidth / innerHeight, 0.5, 3000);
const pos = new T.Vector3(), tgt = new T.Vector3(), left = new T.Vector3(), look = new T.Vector3();
let started = false, roll = 0, last = performance.now();

export function initCamera() {
  pos.set(st.x - C.dist * Math.cos(st.a), ground(st.x, st.y) + C.high, -st.y + C.dist * Math.sin(st.a));
  camera.position.copy(pos); started = true;
}

// game coords: x east, y north; three.js z = -y
const solid = v => hitsBuilding(v.x, -v.z);

export function updateCamera() {
  C = innerWidth > innerHeight * 1.1 ? CL : C0; // sideways: wide-view settings, switches live on rotation
  const g = window.__game;
  const now = performance.now(), dt = Math.min(0.05, (now - last) / 1000); last = now;
  if (g && g.freeCam) return; // check scripts park the camera themselves
  if (g && g.signShot) {
    camera.position.lerp(g.signPos, 1);
    camera.lookAt(g.signTarget);
    camera.fov = 72; camera.updateProjectionMatrix();
    return;
  }
  if (!started) initCamera();
  const WK = walker.on, WC = innerWidth > innerHeight * 1.1 ? { ...SETTINGS.walk.cam, ...SETTINGS.walk.camLand } : SETTINGS.walk.cam;
  const ang = WK ? walker.a : st.a, dist = WK ? WC.dist : C.dist + Math.abs(st.v) * C.pullBack + (st.boostT > 0 ? 1.2 : 0);
  const cx = WK ? walker.group.position.x : car.position.x, cz = WK ? walker.group.position.z : car.position.z, cy = WK ? walker.group.position.y : car.position.y;
  const high = WK ? WC.high : C.high, lookH = WK ? WC.look : C.look;
  tgt.set(cx - Math.cos(ang) * dist, cy + high, cz + Math.sin(ang) * dist);
  // never inside a building: shorten the arm (car -> wanted spot) until the spot and the middle of the arm are clear
  for (let t = 1; t > 0.2; t -= 0.1) {
    const px = cx + (tgt.x - cx) * t, pz = cz + (tgt.z - cz) * t;
    if (!hitsBuilding(px, -pz) && !hitsBuilding(cx + (px - cx) * 0.5, -(cz + (pz - cz) * 0.5))) { tgt.x = px; tgt.z = pz; break; }
    if (t <= 0.3) { tgt.x = cx + (tgt.x - cx) * 0.2; tgt.z = cz + (tgt.z - cz) * 0.2; }
  }
  pos.lerp(tgt, 1 - Math.exp(-dt * (WK ? WC.follow : C.follow)));
  if (solid(pos)) pos.copy(tgt); // a corner swept the smoothed position into a wall: snap out
  { const cap = camCap(pos.x, -pos.z); if (cap < pos.y) pos.y = Math.max(cap, cy + 1.2); }   // bridges1: under the underpass ceiling
  camera.position.copy(pos);
  if (st.shake > 0.001) { const s = st.shake * st.shake * SETTINGS.drive.shakeMetres; camera.position.x += (Math.random() - 0.5) * 2 * s; camera.position.y += (Math.random() - 0.5) * 2 * s; camera.position.z += (Math.random() - 0.5) * 2 * s; }
  // lean into the turn: tilt the horizon towards the inside of the bend
  roll += (WK ? 0 : st.turn * C.lean * Math.min(1, Math.abs(st.v) / 15) - roll) * (1 - Math.exp(-dt * 5));
  left.set(-Math.sin(ang), 0, -Math.cos(ang));
  camera.up.set(0, 1, 0).addScaledVector(left, roll).normalize();
  camera.lookAt(look.set(cx, cy + lookH, cz));
  const fovT = WK ? WC.fov : C.fovBase + Math.min(C.fovMax, Math.abs(st.v) * C.fovPerMs) + st.fx * C.fovBoost;
  camera.fov += (fovT - camera.fov) * (1 - Math.exp(-dt * 6)); camera.updateProjectionMatrix();
}
