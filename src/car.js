// The player vehicle: model, driving physics (step), and the shared state object `st`.
import { vehicleProxy } from './shadows.js';
import { makeFarJeepney, makeFarTricycle } from './trafficmodels.js';
import { current as currentVehicle, onVehicle } from './career.js';
import * as T from '../vendor/three.module.min.js';
import { makeJeepney, makeTricycle, JEEPNEYS, TRICYCLES, addHeadlightPool } from './vehicles.js';
import { ground, hitsBuilding, hardHit } from './world.js';
import { driveY, levelBlocked } from './levels.js';
import { surfaceAt } from './ground.js';
import { trackVehicle } from './reflect.js';
import { SETTINGS } from './settings.js';
import { tr } from './i18n.js';
import { playerHit, dmgInfo } from './damage.js';
import { effects } from './wallet.js';

// st: x,y metres from centre (y north), a heading radians, v speed m/s
export const st = { x: 0, y: 0, a: 0, v: 0, damage: 0, boostT: 0, boostCd: 0, shake: 0, turn: 0, hitCd: 0, crashes: 0, fx: 0, load: 0, crowd: 0, roll: 0, squash: 0, touch: 0, broken: false };   // touch = count of contacts with a wall / prop / vehicle (the auto-drive reads it); broken = broken down at 100 % damage (tow.js)
const D = SETTINGS.drive, VS = SETTINGS.vehicleScale, DM = SETTINGS.damage;
/** what the player drives now (data/vehicles.js): drive multipliers + the crowd on board (rides.js sets st.load = extra heads over the seats, st.crowd = people aboard) */
let VEH = currentVehicle(); onVehicle(v => { VEH = v; });
export const vehicleNow = () => VEH;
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
  for (const [l, w] of [[L, 0], [-L, 0], [L, W], [L, -W], [-L, W], [-L, -W], [0, W], [0, -W]]) if (hitsBuilding(x + c * l - s * w, y + s * l + c * w) || levelBlocked(x + c * l - s * w, y + s * l + c * w, car.position.y)) return true;   // bridges1: tunnel walls / open cut
  const h = hardHit(x, y, st.a, L, W, null); if (h && h !== hardHit(st.x, st.y, st.a, L, W, null)) return true;   // lamp posts, trunks, shelters, stalls, gate pylons are solid (a prop already overlapped does not trap you)
  return false;
}

/** does the body at x,y heading a overlap a building or a hard prop (no exemptions)? used to stop a turn swinging the body into something */
function overlaps(x, y, a) {
  const c = Math.cos(a), s = Math.sin(a), L = SIZE.length / 2 - 0.3, W = SIZE.width / 2 - 0.1;
  for (const [l, w] of [[L, 0], [-L, 0], [L, W], [L, -W], [-L, W], [-L, -W], [0, W], [0, -W]]) if (hitsBuilding(x + c * l - s * w, y + s * l + c * w)) return true;
  return !!hardHit(x, y, a, L, W, null);
}

/** where the body is blocked: mean of the blocked probe points as a unit (l forward, w left) direction, or null */
function blockSpot(x, y) {
  const c = Math.cos(st.a), s = Math.sin(st.a), L = SIZE.length / 2 - 0.3, W = SIZE.width / 2 - 0.1; let l = 0, w = 0, n = 0;
  for (const [pl, pw] of [[L, 0], [-L, 0], [L, W], [L, -W], [-L, W], [-L, -W], [0, W], [0, -W]]) if (hitsBuilding(x + c * pl - s * pw, y + s * pl + c * pw)) { l += pl; w += pw; n++; }
  const hp = hardHit(x, y, st.a, SIZE.length / 2 - 0.3, SIZE.width / 2 - 0.1, null); if (hp) { const dx = hp.x - x, dy = hp.y - y; l += dx * c + dy * s; w += -dx * s + dy * c; n++; }
  if (!n) return null; const m = Math.hypot(l / n, w / n) || 1; return [l / n / m, w / n / m];
}

/** the model for a vehicle row (jeepney livery 0 / tricycle 0 here; garage.js repaints it) */
export function bodyFor(veh, jeepRow = JEEPNEYS[0], trikeRow = TRICYCLES[0]) { return veh.id === 'jeepney' ? makeJeepney(jeepRow) : makeTricycle(trikeRow); }
let proxyMesh = null, proxyRow = null;
/** the shadow-casting stand-in follows the body that is on the car now (kind + paint) */
export function refitProxy(body, row) {
  const u = body.userData; if (row) proxyRow = row; const r = proxyRow || (u.kind === 'jeepney' ? JEEPNEYS[0] : TRICYCLES[0]);
  if (proxyMesh) { car.remove(proxyMesh); proxyMesh.geometry && proxyMesh.geometry.dispose(); proxyMesh = null; }
  const far = u.kind === 'jeepney' ? makeFarJeepney(r, u.length, u.width, u.height) : makeFarTricycle(r, u.length, u.width, u.height);
  proxyMesh = vehicleProxy(car, body, far);
  for (const m of streaks) m.position.z = u.length / 2 + 0.1;
}
export function createCar(scene, spawn) {
  Object.assign(st, spawn, { v: 0, damage: st.damage || 0, boostT: 0, boostCd: 0, shake: 0, turn: 0, hitCd: 0, crashes: 0, fx: 0 });
  const body = bodyFor(VEH); car.add(body); refitProxy(body); car.userData.length = body.userData.length; car.userData.width = body.userData.width; addHeadlightPool(car); SIZE.length = body.userData.length * VS; SIZE.width = body.userData.width * VS; car.scale.setScalar(VS); makeStreaks(car, body.userData.length); scene.add(car); car.userData.length = body.userData.length; car.userData.width = body.userData.width; trackVehicle(car, true);
  car.position.set(st.x, driveY(st.x, st.y, car.position.y), -st.y); car.rotation.y = yaw();
}

/** Another vehicle touched the player. (nx,ny) = unit vector from that vehicle to the player, closing = closing speed (m/s), pen = overlap (m). */
/** damage for one knock at `v` m/s: nothing under hitMin, then a gentle line; jeepney tougher than the tricycle */
export function impactDmg(v) { if (st.auto) return 0;   // the auto-drive to the garage never makes it worse
  const A = D.armor, k = (VEH && A[VEH.cls]) || A.default; return Math.max(0, (v - D.dmgFree) * D.dmgSlope * k); }
export function hitByVehicle(nx, ny, closing, pen) {
  st.touch++;
  if (st.hitCd > 0 && st.hitCd < 0.3) st.hitCd = 0.3;   // still touching: the same contact never counts twice
  const x2 = st.x + nx * pen * 0.6, y2 = st.y + ny * pen * 0.6; if (!blocked(x2, y2)) { st.x = x2; st.y = y2; }
  if (closing < 0.5) return;
  const dl = -(nx * Math.cos(st.a) + ny * Math.sin(st.a)), dw = -(-nx * Math.sin(st.a) + ny * Math.cos(st.a));
  if (closing > D.hitMin && st.hitCd <= 0) { const d0 = st.damage; st.damage = Math.min(100, st.damage + impactDmg(closing)); playerHit(dl, dw, st.damage - d0, closing); st.crashes++; st.hitCd = D.hitCooldown; st.shake = Math.min(D.shakeMax, 0.25 + closing / 30); if (st.boostT > 0) { st.boostT = 0; st.boostCd = D.boostRecharge; } }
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
let elSpeed, elBoost, elDmg, elDmgN, elSpN, elGas, lastKmh = -1;

const NOKEYS = { up: false, down: false, left: false, right: false, gas: false, brake: false, boost: false };

// ---- drive1 (Rod 29 Dec: 'touchy, clunky, needs to be 10 times better'). What the numbers said (docs/DRIVE.md):
// the wheel was a switch (full lock the instant a button went down), the turn rate GREW with speed (1.6 rad/s = 92 deg/s at 90 km/h), the brake
// was a 0.85^(60 dt) decay (a stop in 0.3 s, 50-100 m/s2) and the physics ran at whatever the frame time was. Now:
//  * a fixed 1/60 s physics step with the picture interpolated between steps (same result at 30, 60 or 120 fps);
//  * the wheel (steerPos) ramps to full over ~0.45 s, eases back to centre when the thumb lifts and swings across faster when you reverse it;
//  * the turn rate has a ceiling that FALLS with speed: min(v / minRadius, latAccel / v), so a tap at 40 km/h is a 2-3 degree nudge and a junction at 15 km/h is a tight turn;
//  * the yaw rate itself is smoothed (about 0.1 s) so the body never snaps to a new turn rate;
//  * throttle and brake ramp in over ~0.2 s; brake is a constant deceleration (not a decay); gas tapers off into the top speed instead of hitting a wall;
//  * hold BRAKE at a standstill for 0.4 s to reverse (it used to throw you backwards the instant the speed fell under 1.8 km/h);
//  * a glancing scrape along a wall costs a little speed and straightens the nose along the wall instead of stopping dead.
const H = D.step, S = D.steer;
let acc = 0, prevX = NaN, prevY = 0, prevA = 0, steerPos = 0, thrLvl = 0, brkLvl = 0, revHold = 0;
const approach = (x, t, d) => x < t ? Math.min(t, x + d) : Math.max(t, x - d);
const wrapA = a => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };
/** forget the driving state (a teleport: race restart, tow, robot place) */
export function resetDrive() { acc = 0; prevX = NaN; steerPos = 0; thrLvl = 0; brkLvl = 0; revHold = 0; st.turn = 0; }
export const driveDbg = () => ({ steerPos, thrLvl, brkLvl, acc });
/** one frame: runs the fixed physics steps that fit in `dt`, then places the picture between the last two steps */
export function step(dt, keys) {
  acc = Math.min(acc + Math.max(0, dt), H * 6);
  while (acc >= H - 1e-9) { prevX = st.x; prevY = st.y; prevA = st.a; physics(H, keys); acc -= H; }
  present(dt);
}

function physics(dt, keys) {
  if (st.broken) { keys = NOKEYS; st.v *= Math.pow(0.03, dt); if (Math.abs(st.v) < 0.05) st.v = 0; }   // broken down (100 % damage): it just stops, the tow truck is the way out
  const steer = (keys.left ? 1 : 0) - (keys.right ? 1 : 0);
  const pedalGas = keys.up || keys.gas, pedalBrake = keys.brake || (keys.down && st.v > 0.5);
  // boost: fires on press when charged, runs boostTime, then recharges for boostRecharge
  const limp = st.damage >= 100, dloss = limp ? 0 : Math.max(0, Math.min(1, (st.damage - 50) / 50)) * DM.topSpeedLoss;
  if (keys.boost && st.boostT <= 0 && st.boostCd <= 0 && !limp) { st.boostT = D.boostTime; }
  const boosting = st.boostT > 0;
  if (boosting) { st.boostT -= dt; if (st.boostT <= 0) { st.boostT = 0; st.boostCd = D.boostRecharge; } } else if (st.boostCd > 0) st.boostCd = Math.max(0, st.boostCd - dt);
  st.hitCd = Math.max(0, st.hitCd - dt); st.shake = Math.max(0, st.shake - D.shakeDecay * dt);
  // the wheel: ramps toward the thumb (or toward keys.steer, -1..1, if a touch pad ever supplies one), eases back to centre, swings across fast
  const want = typeof keys.steer === 'number' ? Math.max(-1, Math.min(1, keys.steer)) : steer;
  steerPos = approach(steerPos, want, (want === 0 ? S.back : steerPos * want < 0 ? S.cross : S.up) * dt);
  // the turn-rate ceiling falls with speed: tight at a crawl (v / radius), then a lateral-acceleration limit (latAccel / v); the tricycle has the smaller radius
  const av = Math.abs(st.v), radius = D.minRadius / VEH.drive.turn, latAcc = D.latAccel * Math.sqrt(VEH.drive.turn);
  const yawMax = Math.min(av / radius, latAcc / Math.max(av, 1)) * FX.turn;
  const yawWant = steerPos * yawMax * (st.v < -0.5 ? -1 : 1);
  st.turn += (yawWant - st.turn) * (1 - Math.exp(-S.filter * dt));
  const a0 = st.a;
  st.a += st.turn * dt;
  if (st.damage >= 75) st.a -= dmgInfo.side * DM.pull * (st.auto ? 0 : 1) * Math.min(1, Math.abs(st.v) / 3) * dt * (st.v < 0 ? -1 : 1);   // bent steering: drifts to the damaged side
  if (st.a !== a0 && overlaps(st.x, st.y, st.a) && !overlaps(st.x, st.y, a0)) st.a = a0;   // robot1: turning must not swing the body into a wall (it used to, and then nothing could move it); if it was already inside, let it turn
  const accel = SLOW ? 6 : (D.accel * FX.accel * VEH.drive.accel + (boosting ? D.boostAccel * VEH.drive.accel : 0)) * (limp ? DM.limpAccel / D.accel : 1), rev = SLOW ? 4 : D.reverseAccel;
  const vmax = SLOW ? 5 : limp ? DM.limpSpeed : (boosting ? D.boostVmax * (0.6 + 0.4 * VEH.drive.vmax) : D.vmax * FX.vmax * VEH.drive.vmax) * (1 - dloss) * (1 - Math.min(0.4, st.load * SETTINGS.rides.cram.slowPerHead)), vmin = SLOW ? -2 : D.vmin;
  // reverse: the DOWN key, or BRAKE held at a standstill for revDelay s
  if (keys.brake && av < 0.3 && !pedalGas) revHold += dt; else if (!keys.brake) revHold = 0;
  const reverse = (keys.down && st.v <= 0.5) || (keys.brake && revHold >= D.revDelay && st.v < 0.5);
  const gas = (pedalGas || boosting) && !pedalBrake;
  thrLvl = approach(thrLvl, gas || reverse ? 1 : 0, (gas || reverse ? D.thrUp : D.thrDown) * dt);
  brkLvl = approach(brkLvl, pedalBrake && st.v > 0.05 ? 1 : 0, (pedalBrake ? D.brakeUp : D.brakeDown) * dt);
  if (gas) st.v += accel * thrLvl * (st.v > 0 ? Math.max(0, Math.min(1, (1 - st.v / vmax) / D.taper)) : 1) * dt;   // full push until the last 25 % of the top speed, then it eases in
  else if (reverse) st.v -= rev * thrLvl * dt;
  else st.v *= Math.pow(0.74, dt);                                    // coasting: engine drag
  if (brkLvl > 0 && st.v > 0) st.v = Math.max(0, st.v - D.brakeDecel * FX.brake * brkLvl * dt);   // brake: a constant deceleration, ramped in (not a decay)
  if (st.v > vmax) st.v = boosting || gas && st.v - 20 * dt < vmax ? vmax : Math.max(vmax, st.v - 20 * dt); // hard cap while boosting, otherwise ease down from boost speed
  st.v = Math.max(vmin, st.v);
  if (surfaceAt(st.x, st.y) === 0) { st.v *= Math.pow(0.3, dt / FX.grip); st.v = Math.max(-5, Math.min(13, st.v)); } // off road and pavement: dirt plot, slow down
  const nx = st.x + Math.cos(st.a) * st.v * dt, ny = st.y + Math.sin(st.a) * st.v * dt;
  let soft = false; for (const f of softBlockers) if (f(nx, ny, st.a)) soft = true;
  if (soft) { st.v *= Math.pow(0.0005, dt); if (Math.abs(st.v) < 0.25) st.v = 0; }   // people: a soft wall, the jeepney just stops
  else if (blocked(nx, ny)) {
    st.touch++;
    if (st.hitCd > 0 && st.hitCd < 0.3) st.hitCd = 0.3;   // still pressed on the wall: one contact, one hit
    const sp = blockSpot(nx, ny) || [Math.sign(st.v) || 1, 0], hit = Math.abs(st.v) * Math.min(1, Math.abs(sp[0]) * 1.2);   // robot1: the crash is the speed INTO the wall; a glancing scrape along it is not a crash
    if (hit > D.hitMin && st.hitCd <= 0) { // a real crash: lose speed, bounce back, shake, take damage
      const d0 = st.damage; st.damage = Math.min(100, st.damage + impactDmg(hit)); playerHit(sp[0], sp[1], st.damage - d0, hit); st.crashes++; st.hitCd = D.hitCooldown;
      st.shake = Math.min(D.shakeMax, 0.25 + hit / 30); st.v = -Math.sign(st.v) * Math.max(D.bounceMin, hit * D.bounce);
      if (steer) { const a1 = st.a; st.a += steer * 0.3; if (overlaps(st.x, st.y, st.a)) st.a = a1; }   // robot1: the nose kicks round to the side the rider steers, so gas + steer against a wall peels off it instead of bouncing in place forever
      if (st.boostT > 0) { st.boostT = 0; st.boostCd = D.boostRecharge; } // a crash kills the boost
    } else {
      if (hit > 1.2 && st.hitCd <= 0) playerHit(sp[0], sp[1], 0, hit);
      // robot1: slide along the wall instead of stopping dead (a nose pressed into a corner could not turn away: the stuck spots the robot rider found)
      const c = Math.cos(st.a), s = Math.sin(st.a), nxw = c * sp[0] - s * sp[1], nyw = s * sp[0] + c * sp[1], dx = nx - st.x, dy = ny - st.y, dn = dx * nxw + dy * nyw;
      let moved = false;
      if (dn > 0) {
        const sx = dx - dn * nxw, sy = dy - dn * nyw;
        if (Math.hypot(sx, sy) > 1e-4 && !blocked(st.x + sx, st.y + sy)) {
          st.x += sx; st.y += sy; moved = true; st.v *= Math.pow(D.scrapeDrag, dt);
          // drive1: a shallow scrape turns the nose along the wall (like a hand on the wheel) instead of grinding with the nose in it
          const sg = Math.sign(c * -nyw + s * nxw) || 1, tw = Math.atan2(nxw * sg, -nyw * sg), da = wrapA(tw - st.a);
          if (Math.abs(da) < 1.0) { const a1 = st.a; st.a += Math.sign(da) * Math.min(Math.abs(da), D.scrapeAlign * dt); if (overlaps(st.x, st.y, st.a)) st.a = a1; }
        }
      }
      if (!moved) {
        st.v = 0;
        if (steer) { const a1 = st.a; st.a += steer * 0.9 * dt; if (overlaps(st.x, st.y, st.a)) st.a = a1; }   // pinned head-on: the bars still turn on the spot, so it can swing clear
      }
    }
  } else { st.x = nx; st.y = ny; }
}

/** everything that is drawn or shown: runs once per frame with the frame's own dt; the vehicle is placed between the last two physics steps */
function present(dt) {
  const boosting = st.boostT > 0;
  hud(boosting);
  let x = st.x, y = st.y, a = st.a;
  if (isFinite(prevX) && Math.hypot(st.x - prevX, st.y - prevY) < 3) { const al = Math.min(1, acc / H); x = prevX + (st.x - prevX) * al; y = prevY + (st.y - prevY) * al; a = prevA + wrapA(st.a - prevA) * al; }
  car.position.set(x, driveY(x, y, car.position.y), -y); car.rotation.y = a - Math.PI / 2;
  for (const c of car.children) if (c.userData.crewUpdate) c.userData.crewUpdate(dt, st.v, st.turn);   // m38: rider + passenger lean and bob
  // m48: the springs give: an overloaded tricycle's BODY sits lower (squash) and bobs; the people ride on the car group, so they are not squashed
  const bd = car.children.find(c => c.userData && c.userData.kind === 'tricycle');
  if (bd) { const L = Math.min(st.load, 3), CR = SETTINGS.rides.cram, mv = Math.min(1, Math.abs(st.v) / 6), bob = Math.sin(performance.now() * 0.011) * CR.squashBounce * L * mv + Math.min(0.02, st.shake * 0.02);
    st.squash += ((L * CR.squash) - st.squash) * Math.min(1, dt * 5); bd.scale.y = 1 - st.squash + bob; bd.scale.x = bd.scale.z = 1 + st.squash * 0.5; }
  car.rotation.z = st.load > 0 ? Math.sin(performance.now() * 0.0042) * SETTINGS.rides.cram.wobble * Math.min(st.load, 3) * Math.min(1, Math.abs(st.v) / 6) : 0;   // overloaded: the body rolls a little
  // streaks follow the boost level smoothly
  st.fx += ((boosting ? 1 : 0) - st.fx) * Math.min(1, dt * (boosting ? 8 : 4));
  for (const m of streaks) { m.visible = st.fx > 0.02; m.material.opacity = Math.min(1, st.fx * 1.1); m.scale.z = 0.3 + st.fx * (m.userData.w > 0.4 ? 10 : 7) * (0.85 + 0.15 * Math.sin(performance.now() * 0.05 + m.position.x * 7)); }
}

function hud(boosting) {
  if (!elSpeed) { elSpeed = $('speed'); elBoost = $('boostb'); elDmg = $('dmgfill'); elDmgN = $('dmgn'); }
  const kmh = Math.round(Math.abs(st.v) * 3.6); if (!elSpN) { elSpN = $('spdn'); elGas = $('gasb'); }   // hud2: speed is a clean number inside a thin arc; GAS glows with speed
  if (elSpN) { if (kmh !== lastKmh) { lastKmh = kmh; elSpN.textContent = kmh; elSpeed.style.setProperty('--a', Math.min(1, kmh / 90).toFixed(3)); if (elGas) elGas.style.setProperty('--sp', Math.min(1, kmh / 80).toFixed(2)); } } else elSpeed.textContent = kmh + ' ' + tr('kmh');
  if (elDmg) { elDmg.style.width = st.damage.toFixed(0) + '%'; elDmgN.textContent = Math.round(st.damage); elDmg.dataset.lvl = st.damage > 66 ? '2' : st.damage > 33 ? '1' : '0'; }   // hud2: amber then red come from hud.css
  if (elBoost) {
    const f = boosting ? st.boostT / D.boostTime : st.boostCd > 0 ? 1 - st.boostCd / D.boostRecharge : 1; // fill: drains while boosting, refills while recharging
    elBoost.style.setProperty('--f', (f * 100).toFixed(0) + '%');
    elBoost.classList.toggle('on', boosting); elBoost.classList.toggle('ready', !boosting && st.boostCd <= 0);
    const txt = boosting ? tr('ui_go') : st.boostCd > 0 ? Math.ceil(st.boostCd) + 's' : tr('ui_boost');
    if (elBoost.textContent !== txt) elBoost.textContent = txt;
  }
}
