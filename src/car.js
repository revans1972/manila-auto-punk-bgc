// The player vehicle: model, driving physics (step), and the shared state object `st`.
import { vehicleProxy } from './shadows.js';
import { makeFarJeepney } from './trafficmodels.js';
import * as T from '../vendor/three.module.min.js';
import { makeJeepney, JEEPNEYS, addHeadlightPool } from './vehicles.js';
import { ground, hitsBuilding } from './world.js';
import { surfaceAt } from './ground.js';
import { trackVehicle } from './reflect.js';
import { SETTINGS } from './settings.js';
import { playerHit, dmgInfo } from './damage.js';
import { effects } from './wallet.js';

// st: x,y metres from centre (y north), a heading radians, v speed m/s
export const st = { x: 0, y: 0, a: 0, v: 0, damage: 0, boostT: 0, boostCd: 0, shake: 0, turn: 0, hitCd: 0, crashes: 0, fx: 0 };
const D = SETTINGS.drive, DM = SETTINGS.damage;
let FX = effects(); export const refreshEffects = () => { FX = effects(); };

export const car = new T.Group();
/** soft barriers (people.js): fn(x, y, heading) -> true when the car body at x,y would overlap someone; the car stops, nothing is damaged */
export const softBlockers = [];
export const SIZE = { length: 6.6, width: 2.2 }; // from the model's userData (set in createCar)
// model front is -z; heading a (game x/y, y north) -> rotation.y = a - PI/2
const yaw = () => st.a - Math.PI / 2;
// footprint test: nose, tail and four side points at the model's real length/width
function blocked(x, y) {
  const c = Math.cos(st.a), s = Math.sin(st.a), L = SIZE.length / 2 - 0.3, W = SIZE.width / 2 - 0.1;
  for (const [l, w] of [[L, 0], [-L, 0], [L, W], [L, -W], [-L, W], [-L, -W], [0, W], [0, -W]]) if (hitsBuilding(x + c * l - s * w, y + s * l + c * w)) return true;
  return false;
}

/** where the body is blocked: mean of the blocked probe points as a unit (l forward, w left) direction, or null */
function blockSpot(x, y) {
  const c = Math.cos(st.a), s = Math.sin(st.a), L = SIZE.length / 2 - 0.3, W = SIZE.width / 2 - 0.1; let l = 0, w = 0, n = 0;
  for (const [pl, pw] of [[L, 0], [-L, 0], [L, W], [L, -W], [-L, W], [-L, -W], [0, W], [0, -W]]) if (hitsBuilding(x + c * pl - s * pw, y + s * pl + c * pw)) { l += pl; w += pw; n++; }
  if (!n) return null; const m = Math.hypot(l / n, w / n) || 1; return [l / n / m, w / n / m];
}

export function createCar(scene, spawn) {
  Object.assign(st, spawn, { v: 0, damage: st.damage || 0, boostT: 0, boostCd: 0, shake: 0, turn: 0, hitCd: 0, crashes: 0, fx: 0 });
  const body = makeJeepney(JEEPNEYS[0]); car.add(body); { const u = body.userData; vehicleProxy(car, body, makeFarJeepney(JEEPNEYS[0], u.length, u.width, u.height)); } car.userData.length = body.userData.length; car.userData.width = body.userData.width; addHeadlightPool(car); SIZE.length = body.userData.length; SIZE.width = body.userData.width; makeStreaks(car, body.userData.length); scene.add(car); car.userData.length = body.userData.length; car.userData.width = body.userData.width; trackVehicle(car, true);
  car.position.set(st.x, ground(st.x, st.y), -st.y); car.rotation.y = yaw();
}

/** Another vehicle touched the player. (nx,ny) = unit vector from that vehicle to the player, closing = closing speed (m/s), pen = overlap (m). */
export function hitByVehicle(nx, ny, closing, pen) {
  const x2 = st.x + nx * pen * 0.6, y2 = st.y + ny * pen * 0.6; if (!blocked(x2, y2)) { st.x = x2; st.y = y2; }
  if (closing < 0.5) return;
  const dl = -(nx * Math.cos(st.a) + ny * Math.sin(st.a)), dw = -(-nx * Math.sin(st.a) + ny * Math.cos(st.a));
  if (closing > D.hitMin && st.hitCd <= 0) { const d0 = st.damage; st.damage = Math.min(100, st.damage + closing * D.damagePerMs); playerHit(dl, dw, st.damage - d0, closing); st.crashes++; st.hitCd = D.hitCooldown; st.shake = Math.min(D.shakeMax, 0.25 + closing / 30); if (st.boostT > 0) { st.boostT = 0; st.boostCd = D.boostRecharge; } }
  else if (closing > 1.5 && st.hitCd <= 0) playerHit(dl, dw, 0, closing);   // a scrape: sparks only
  const along = Math.cos(st.a) * nx + Math.sin(st.a) * ny;       // + = pushed the way I face
  st.v = st.v * 0.4 + along * Math.max(D.bounceMin, closing * D.bounce);
}

const SLOW = new URLSearchParams(location.search).has('slow');

// ---- boost tail streaks: additive light ribbons behind the tail lights, long and bright while boosting ----
let streaks = [];
function makeStreaks(grp, length) {
  const geo = new T.PlaneGeometry(1, 1); geo.rotateX(-Math.PI / 2); geo.translate(0, 0, 0.5); // runs from z=0 (tail) to z=1 (behind)
  geo.setAttribute('color', new T.Float32BufferAttribute([1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0], 3)); // bright at the lamp, black (invisible, additive) at the far end
  for (const [x, w, y, r, g, b] of [[-0.8, 0.28, 1.05, 3, 0.35, 0.5], [0.8, 0.28, 1.05, 3, 0.35, 0.5], [0, 0.5, 0.9, 1.4, 0.9, 3]]) {
    const m = new T.Mesh(geo, new T.MeshBasicMaterial({ color: new T.Color(r, g, b), vertexColors: true, transparent: true, opacity: 0, blending: T.AdditiveBlending, depthWrite: false, side: T.DoubleSide, fog: false }));
    m.position.set(x, y, length / 2 + 0.1); m.scale.set(w, 1, 0.1); m.renderOrder = 6; m.frustumCulled = false; m.visible = false; m.userData.w = w; grp.add(m); streaks.push(m);
  }
}

const $ = id => document.getElementById(id);
let elSpeed, elBoost, elDmg, elDmgN;

export function step(dt, keys) {
  const throttle = keys.up || keys.gas, reverse = keys.down || (keys.brake && st.v < 0.5), brake = keys.brake;
  const steer = (keys.left ? 1 : 0) - (keys.right ? 1 : 0);
  // boost: fires on press when charged, runs boostTime, then recharges for boostRecharge
  const limp = st.damage >= 100, dloss = limp ? 0 : Math.max(0, Math.min(1, (st.damage - 50) / 50)) * DM.topSpeedLoss;
  if (keys.boost && st.boostT <= 0 && st.boostCd <= 0 && !limp) { st.boostT = D.boostTime; }
  const boosting = st.boostT > 0;
  if (boosting) { st.boostT -= dt; if (st.boostT <= 0) { st.boostT = 0; st.boostCd = D.boostRecharge; } } else if (st.boostCd > 0) st.boostCd = Math.max(0, st.boostCd - dt);
  st.hitCd = Math.max(0, st.hitCd - dt); st.shake = Math.max(0, st.shake - D.shakeDecay * dt);
  st.turn = steer * Math.min(1.6, Math.abs(st.v) / 10) * FX.turn * (st.v < -0.5 ? -1 : 1);
  st.a += st.turn * dt * (1 - 0.3 * Math.min(1, Math.abs(st.v) / D.boostVmax));
  if (st.damage >= 75) st.a -= dmgInfo.side * DM.pull * (limp ? 1 : 0.35) * Math.min(1, Math.abs(st.v) / 3) * dt * (st.v < 0 ? -1 : 1);   // bent steering: drifts to the damaged side
  const accel = SLOW ? 6 : (D.accel * FX.accel + (boosting ? D.boostAccel : 0)) * (limp ? DM.limpAccel / D.accel : 1), rev = SLOW ? 4 : D.reverseAccel;
  const vmax = SLOW ? 5 : limp ? DM.limpSpeed : (boosting ? D.boostVmax : D.vmax * FX.vmax) * (1 - dloss), vmin = SLOW ? -2 : D.vmin;
  if (throttle || boosting) st.v += accel * dt; else if (reverse) st.v -= rev * dt; else st.v *= Math.pow(0.74, dt);
  if (brake && st.v > 0.5) st.v *= Math.pow(0.85, dt * 60 * FX.brake);
  if (st.v > vmax) st.v = boosting || throttle && st.v - 20 * dt < vmax ? vmax : Math.max(vmax, st.v - 20 * dt); // hard cap while boosting, otherwise ease down from boost speed
  st.v = Math.max(vmin, st.v);
  if (surfaceAt(st.x, st.y) === 0) { st.v *= Math.pow(0.3, dt / FX.grip); st.v = Math.max(-5, Math.min(13, st.v)); } // off road and pavement: dirt plot, slow down
  const nx = st.x + Math.cos(st.a) * st.v * dt, ny = st.y + Math.sin(st.a) * st.v * dt;
  let soft = false; for (const f of softBlockers) if (f(nx, ny, st.a)) soft = true;
  if (soft) { st.v *= Math.pow(0.0005, dt); if (Math.abs(st.v) < 0.25) st.v = 0; }   // people: a soft wall, the jeepney just stops
  else if (blocked(nx, ny)) {
    const hit = Math.abs(st.v), sp = blockSpot(nx, ny) || [Math.sign(st.v) || 1, 0];
    if (hit > D.hitMin && st.hitCd <= 0) { // a real crash: lose speed, bounce back, shake, take damage
      const d0 = st.damage; st.damage = Math.min(100, st.damage + hit * D.damagePerMs); playerHit(sp[0], sp[1], st.damage - d0, hit); st.crashes++; st.hitCd = D.hitCooldown;
      st.shake = Math.min(D.shakeMax, 0.25 + hit / 30); st.v = -Math.sign(st.v) * Math.max(D.bounceMin, hit * D.bounce);
      if (st.boostT > 0) { st.boostT = 0; st.boostCd = D.boostRecharge; } // a crash kills the boost
    } else { if (hit > 1.2 && st.hitCd <= 0) playerHit(sp[0], sp[1], 0, hit); st.v = 0; }
  } else { st.x = nx; st.y = ny; }
  hud(boosting);
  car.position.set(st.x, ground(st.x, st.y), -st.y); car.rotation.y = yaw();
  // streaks follow the boost level smoothly
  st.fx += ((boosting ? 1 : 0) - st.fx) * Math.min(1, dt * (boosting ? 8 : 4));
  for (const m of streaks) { m.visible = st.fx > 0.02; m.material.opacity = Math.min(1, st.fx * 1.1); m.scale.z = 0.3 + st.fx * (m.userData.w > 0.4 ? 10 : 7) * (0.85 + 0.15 * Math.sin(performance.now() * 0.05 + m.position.x * 7)); }
}

function hud(boosting) {
  if (!elSpeed) { elSpeed = $('speed'); elBoost = $('boostb'); elDmg = $('dmgfill'); elDmgN = $('dmgn'); }
  elSpeed.textContent = Math.round(Math.abs(st.v) * 3.6) + ' km/h';
  if (elDmg) { elDmg.style.width = st.damage.toFixed(0) + '%'; elDmgN.textContent = Math.round(st.damage); elDmg.style.background = st.damage > 66 ? '#f33' : st.damage > 33 ? '#fa0' : '#3e8'; }
  if (elBoost) {
    const f = boosting ? st.boostT / D.boostTime : st.boostCd > 0 ? 1 - st.boostCd / D.boostRecharge : 1; // fill: drains while boosting, refills while recharging
    elBoost.style.setProperty('--f', (f * 100).toFixed(0) + '%');
    elBoost.classList.toggle('on', boosting); elBoost.classList.toggle('ready', !boosting && st.boostCd <= 0);
    const txt = boosting ? 'GO!' : st.boostCd > 0 ? Math.ceil(st.boostCd) + 's' : 'BOOST';
    if (elBoost.textContent !== txt) elBoost.textContent = txt;
  }
}
