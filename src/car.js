// The player vehicle: model, driving physics (step), and the shared state object `st`.
import * as T from '../vendor/three.module.min.js';
import { makeJeepney, JEEPNEYS, addHeadlightPool } from './vehicles.js';
import { ground, hitsBuilding } from './world.js';
import { surfaceAt } from './ground.js';
import { trackVehicle } from './reflect.js';

// st: x,y metres from centre (y north), a heading radians, v speed m/s
export const st = { x: 0, y: 0, a: 0, v: 0 };

export const car = new T.Group();
export const SIZE = { length: 6.6, width: 2.2 }; // from the model's userData (set in createCar)
// model front is -z; heading a (game x/y, y north) -> rotation.y = a - PI/2
const yaw = () => st.a - Math.PI / 2;
// footprint test: nose, tail and four side points at the model's real length/width
function blocked(x, y) {
  const c = Math.cos(st.a), s = Math.sin(st.a), L = SIZE.length / 2 - 0.3, W = SIZE.width / 2 - 0.1;
  for (const [l, w] of [[L, 0], [-L, 0], [L, W], [L, -W], [-L, W], [-L, -W], [0, W], [0, -W]]) if (hitsBuilding(x + c * l - s * w, y + s * l + c * w)) return true;
  return false;
}

export function createCar(scene, spawn) {
  Object.assign(st, spawn, { v: 0 });
  const body = makeJeepney(JEEPNEYS[0]); car.add(body); addHeadlightPool(car); SIZE.length = body.userData.length; SIZE.width = body.userData.width; scene.add(car); car.userData.length = body.userData.length; car.userData.width = body.userData.width; trackVehicle(car, true);
  car.position.set(st.x, ground(st.x, st.y), -st.y); car.rotation.y = yaw();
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
  if (blocked(nx, ny)) st.v = 0; else { st.x = nx; st.y = ny; }
  document.getElementById('speed').textContent = Math.round(Math.abs(st.v) * 3.6) + ' km/h';
  car.position.set(st.x, ground(st.x, st.y), -st.y); car.rotation.y = yaw();
}
