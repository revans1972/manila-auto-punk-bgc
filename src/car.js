// The player vehicle: model, driving physics (step), and the shared state object `st`.
import * as T from '../vendor/three.module.min.js';
import { registerLight } from './daycycle.js';
import { ground, hitsBuilding } from './world.js';
import { surfaceAt } from './ground.js';

// st: x,y metres from centre (y north), a heading radians, v speed m/s
export const st = { x: 0, y: 0, a: 0, v: 0 };

export function jeepney(color, accent) { // original jeepney-style greybox: long open body, roof, bright panels
  const grp = new T.Group();
  const bodyM = new T.MeshLambertMaterial({ color, emissive: color & 0x303030 });
  const accM = new T.MeshLambertMaterial({ color: accent, emissive: accent & 0x202020 });
  const bed = new T.Mesh(new T.BoxGeometry(2.6, 0.9, 5.2), bodyM); bed.position.y = 0.9; grp.add(bed);
  const cab = new T.Mesh(new T.BoxGeometry(2.6, 1.0, 1.8), bodyM); cab.position.set(0, 1.85, -1.6); grp.add(cab);
  const roof = new T.Mesh(new T.BoxGeometry(2.9, 0.15, 5.4), accM); roof.position.y = 2.6; grp.add(roof);
  // night lights: emissive boxes only, no Light objects. Travel direction is local +z (see car rotation in createCar/step).
  const headM = new T.MeshStandardMaterial({ color: 0xfff6dc, emissive: 0xfff1c8, emissiveIntensity: 3 });
  const tailM = new T.MeshStandardMaterial({ color: 0x440000, emissive: 0xff1010, emissiveIntensity: 2.5 });
  registerLight(headM, 3); registerLight(tailM, 2.5); // follow lightsOn()
  for (const x of [-0.85, 0.85]) {
    const h = new T.Mesh(new T.BoxGeometry(0.6, 0.34, 0.1), headM); h.position.set(x, 1.05, 2.63); grp.add(h);
    const t = new T.Mesh(new T.BoxGeometry(0.56, 0.32, 0.1), tailM); t.position.set(x, 1.05, -2.63); grp.add(t);
  }
  for (const x of [-1.25, 1.25]) for (const z of [-2.2, 2.0]) {
    const w = new T.Mesh(new T.CylinderGeometry(0.55, 0.55, 0.4, 12), new T.MeshLambertMaterial({ color: 0x111111 }));
    w.rotation.z = Math.PI / 2; w.position.set(x, 0.5, z); grp.add(w);
  }
  return grp;
}

export const car = new T.Group();

export function createCar(scene, spawn) {
  Object.assign(st, spawn, { v: 0 });
  car.add(jeepney(0x2bd9ff, 0xff2bd6)); scene.add(car);
  car.position.set(st.x, ground(st.x, st.y), -st.y); car.rotation.y = st.a + Math.PI / 2;
}

const SLOW = new URLSearchParams(location.search).has('slow');

export function step(dt, keys) {
  const throttle = keys.up || keys.gas, reverse = keys.down, brake = keys.brake;
  const steer = (keys.left ? 1 : 0) - (keys.right ? 1 : 0);
  st.a += steer * dt * Math.min(1.6, Math.abs(st.v) / 10);
  const accel = SLOW ? 6 : 34, rev = SLOW ? 4 : 14, vmax = SLOW ? 5 : 48, vmin = SLOW ? -2 : -8;
  if (throttle) st.v += accel * dt; else if (reverse) st.v -= rev * dt; else st.v *= 0.995;
  if (brake) st.v *= 0.85;
  st.v = Math.max(vmin, Math.min(vmax, st.v));
  if (surfaceAt(st.x, st.y) === 0) { st.v *= Math.pow(0.3, dt); st.v = Math.max(-5, Math.min(13, st.v)); } // off road and pavement: dirt plot, slow down
  const nx = st.x + Math.cos(st.a) * st.v * dt, ny = st.y + Math.sin(st.a) * st.v * dt;
  if (hitsBuilding(nx, ny)) st.v = 0; else { st.x = nx; st.y = ny; }
  document.getElementById('speed').textContent = Math.round(Math.abs(st.v) * 3.6) + ' km/h';
  car.position.set(st.x, ground(st.x, st.y), -st.y); car.rotation.y = st.a + Math.PI / 2;
}
