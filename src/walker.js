// On-foot play (m14): EXIT the jeepney, walk with the d-pad, ENTER again when within 3 m of the rear door.
// A rounded low-poly person built from capsules and spheres (head, torso, two arms, two legs that swing).
import * as T from '../vendor/three.module.min.js';
import { st, car, SIZE } from './car.js';
import { ground, hitsBuilding } from './world.js';
import { SETTINGS } from './settings.js';
import { tr } from './i18n.js';

const W = SETTINGS.walk;
export const walker = { on: false, x: 0, y: 0, a: 0, phase: 0, moving: 0, group: new T.Group() };
let legL, legR, armL, armR, bodyG, elBtn, elGas, elBrk, elBoost, lastToggle = 0;

function mat(c, r = 0.7) { return new T.MeshStandardMaterial({ color: c, roughness: r, metalness: 0 }); }
function limb(parent, x, y, len, rad, m, foot) { // pivot at the top so rotation.x swings it from the hip / shoulder
  const piv = new T.Group(); piv.position.set(x, y, 0);
  const g = new T.Mesh(new T.CapsuleGeometry(rad, len - rad * 2, 4, 8), m); g.position.y = -len / 2; piv.add(g);
  if (foot) { const f = new T.Mesh(new T.CapsuleGeometry(rad * 1.05, 0.16, 4, 8), foot); f.rotation.x = Math.PI / 2; f.position.set(0, -len + rad * 0.5, -0.08); piv.add(f); }
  parent.add(piv); return piv;
}
export function buildWalker(scene) {
  const g = walker.group, skin = mat(0xc89070, 0.8), shirt = mat(0xff4fa8, 0.6), pants = mat(0x2a3050, 0.8), shoe = mat(0xf2f2f2, 0.5), hair = mat(0x15101a, 0.9);
  bodyG = new T.Group(); g.add(bodyG);
  const torso = new T.Mesh(new T.CapsuleGeometry(0.21, 0.36, 4, 10), shirt); torso.position.y = 1.1; torso.scale.set(1.15, 1, 0.8); bodyG.add(torso);
  const head = new T.Mesh(new T.SphereGeometry(0.15, 14, 10), skin); head.position.y = 1.64; bodyG.add(head);
  const cap = new T.Mesh(new T.SphereGeometry(0.158, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.55), hair); cap.position.y = 1.655; cap.rotation.x = -0.25; bodyG.add(cap);
  legL = limb(bodyG, -0.1, 0.84, 0.84, 0.085, pants, shoe); legR = limb(bodyG, 0.1, 0.84, 0.84, 0.085, pants, shoe);
  armL = limb(bodyG, -0.29, 1.4, 0.62, 0.062, shirt); armR = limb(bodyG, 0.29, 1.4, 0.62, 0.062, shirt);
  g.visible = false; g.traverse(o => { o.frustumCulled = false; }); scene.add(g);
}

// footprint of the jeepney, in its own frame (l along the heading, w sideways)
function inCar(x, y, pad) {
  const c = Math.cos(st.a), s = Math.sin(st.a), dx = x - st.x, dy = y - st.y, l = dx * c + dy * s, w = -dx * s + dy * c;
  return Math.abs(l) < SIZE.length / 2 + pad && Math.abs(w) < SIZE.width / 2 + pad;
}
function free(x, y) {
  const r = W.radius;
  if (hitsBuilding(x, y) || hitsBuilding(x + r, y) || hitsBuilding(x - r, y) || hitsBuilding(x, y + r) || hitsBuilding(x, y - r)) return false;
  return !inCar(x, y, r);
}
export const doorPos = () => ({ x: st.x - Math.cos(st.a) * SIZE.length / 2, y: st.y - Math.sin(st.a) * SIZE.length / 2 }); // rear door, middle of the tail
export const doorDist = () => { const d = doorPos(); return Math.hypot(walker.x - d.x, walker.y - d.y); };

function showGroup() { walker.group.position.set(walker.x, ground(walker.x, walker.y), -walker.y); walker.group.rotation.y = walker.a - Math.PI / 2; }

export function exitCar() {
  if (walker.on) return;
  st.v = 0; st.boostT = 0; // the jeepney stops
  const c = Math.cos(st.a), s = Math.sin(st.a), L = SIZE.length / 2 + W.exitGap, side = SIZE.width / 2 + W.exitSide;
  // steps out of the back door, to the kerb side (left of the heading, +w)
  walker.x = st.x - c * L - s * side * 0.0 + (-s) * side; walker.y = st.y - s * L + c * side;
  if (!free(walker.x, walker.y)) { walker.x = st.x - c * L + s * side; walker.y = st.y - s * L - c * side; } // other side if a wall is there
  walker.a = st.a; walker.phase = 0; walker.on = true; walker.group.visible = true; showGroup(); ui();
}
export function enterCar() {
  if (!walker.on || doorDist() > W.enterRange) return;
  walker.on = false; walker.group.visible = false; ui();
}
export function toggleWalk() { const n = performance.now(); if (n - lastToggle < 300) return; lastToggle = n; walker.on ? enterCar() : exitCar(); }

function ui() {
  const $ = id => document.getElementById(id);
  elBtn = elBtn || $('exitb'); elGas = elGas || $('gasb'); elBrk = elBrk || $('brkb'); elBoost = elBoost || $('boostb');
  document.body.classList.toggle('walking', walker.on);
  if (walker.on) { elGas.textContent = tr('ui_walk'); elBrk.textContent = tr('ui_back'); elBoost.style.display = 'none'; elBtn.textContent = tr('ui_enter'); }
  else { elGas.textContent = tr('ui_gas'); elBrk.textContent = tr('ui_brake'); elBoost.style.display = ''; elBtn.textContent = tr('ui_exit'); elBtn.style.display = ''; }
}

export function updateWalker(dt, keys) {
  if (!walker.on) return;
  const turn = (keys.left ? 1 : 0) - (keys.right ? 1 : 0), fwd = (keys.up || keys.gas ? 1 : 0) - (keys.down || keys.brake ? 1 : 0);
  walker.a += turn * W.turnRate * dt;
  const sp = fwd * (fwd > 0 ? W.speed : W.backSpeed) * dt, dx = Math.cos(walker.a) * sp, dy = Math.sin(walker.a) * sp;
  let moved = 0;
  if (fwd) {
    if (free(walker.x + dx, walker.y + dy)) { walker.x += dx; walker.y += dy; moved = 1; }
    else if (free(walker.x + dx, walker.y)) { walker.x += dx; moved = 0.6; }
    else if (free(walker.x, walker.y + dy)) { walker.y += dy; moved = 0.6; }
  }
  walker.moving += (moved * Math.sign(fwd || 1) - walker.moving) * Math.min(1, dt * 10);
  walker.phase += Math.abs(sp) / W.stride * Math.PI * 2 * (moved ? 1 : 0);
  const sw = Math.sin(walker.phase) * 0.7 * Math.min(1, Math.abs(walker.moving));
  legL.rotation.x = sw; legR.rotation.x = -sw; armL.rotation.x = -sw * 0.8; armR.rotation.x = sw * 0.8;
  bodyG.position.y = Math.abs(Math.cos(walker.phase)) * 0.025 * Math.abs(walker.moving);
  showGroup();
  const near = doorDist() <= W.enterRange; // ENTER only shows by the door
  if (!elBtn) ui(); elBtn.style.display = near ? '' : 'none';
}
