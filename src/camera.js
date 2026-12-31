// Chase camera: smooth follow, leans into turns, widens the field of view with speed, shakes on a crash,
// and never sits inside a building (it slides in towards the car until the spot is clear).
import * as T from '../vendor/three.module.min.js';
import { st, car } from './car.js';
import { ground, hitsBuilding } from './world.js';
import { camCap } from './levels.js';
import { walker } from './walker.js';
import { SETTINGS } from './settings.js';
import { S1 } from './scene1.js';

const C0 = SETTINGS.drive.cam, CL = { ...C0, ...SETTINGS.drive.camLand };
// scene1 CAMERA (computer / wide window): 4.6 m behind, 2.35 m up, look point at camera height so the horizon sits near mid-frame, fov 50 (80 deg across): a 2 m wide vehicle fills about 27 % of the width.
const CS1 = { ...CL, dist: 4.6, high: 2.35, look: 2.3, fovBase: 56, pullBack: 0.1, fovMax: 12, follow: 9 };
let C = C0;
export const camera = new T.PerspectiveCamera(C.fovBase, innerWidth / innerHeight, 0.5, 3000);
const pos = new T.Vector3(), tgt = new T.Vector3(), left = new T.Vector3(), look = new T.Vector3();
let started = false, roll = 0, last = performance.now(), camAng = 0, side = 0;   // drive1: camAng = the heading the camera sits behind (it trails the vehicle's heading); side = the sideways look-ahead into the turn (m)
const wrapA = a => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };

export function initCamera() {
  pos.set(st.x - C.dist * Math.cos(st.a), ground(st.x, st.y) + C.high, -st.y + C.dist * Math.sin(st.a));
  camera.position.copy(pos); started = true; camAng = st.a; side = 0;
}

// game coords: x east, y north; three.js z = -y
const solid = v => hitsBuilding(v.x, -v.z);

export function updateCamera() {
  C = S1.on && innerWidth >= 1100 ? CS1 : innerWidth > innerHeight * 1.1 ? CL : C0; // sideways: wide-view settings, switches live on rotation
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
  // drive1: the arm does not swing rigidly with the vehicle: it trails the heading (turnFollow 1/s), so a correction turns the vehicle in the view first and the view follows a moment later;
  // the look point slides sideways into the turn (lookAhead m per rad/s of yaw, smoothed) so you see where you are going. Both are exp-smoothed with the frame dt: same result at any fps.
  if (WK) { camAng = walker.a; side = 0; } else { camAng += wrapA(st.a - camAng) * (1 - Math.exp(-dt * C.turnFollow)); side += (Math.max(-C.lookMax, Math.min(C.lookMax, st.turn * C.lookAhead)) * Math.min(1, Math.abs(st.v) / 6) - side) * (1 - Math.exp(-dt * C.lookFollow)); }
  const ang = camAng, dist = WK ? WC.dist : C.dist + Math.abs(st.v) * C.pullBack + (st.boostT > 0 ? 1.2 : 0);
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
  camera.lookAt(look.set(cx + left.x * side, cy + lookH, cz + left.z * side));
  const fovT = WK ? WC.fov : C.fovBase + Math.min(C.fovMax, Math.abs(st.v) * C.fovPerMs) + st.fx * C.fovBoost;
  camera.fov += (fovT - camera.fov) * (1 - Math.exp(-dt * 6)); camera.updateProjectionMatrix();
}
