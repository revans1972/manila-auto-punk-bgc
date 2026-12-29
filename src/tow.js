// BREAKDOWN + TOW TRUCK (card nav2, Rod 29 Dec 14:05): "at 100 % the vehicle BREAKS DOWN where it is - funny, not a punishment".
//  75 %+ : a repeating 'Get to a garage' warning (toast every few seconds + the banner with the garage and its distance) and the GO TO GARAGE button flashes.
//  100 % : the vehicle stops where it is, black smoke (damage.js), a tyre rolls off, the horn sticks for a second. A big button: 'CALL A TOW TRUCK - <fee + repair> cr'.
//  one tap: our wrecker (towtruck.js) drives up the road, its winch hooks the vehicle, it pulls away, a short fade/time-skip, and the player is at the garage's apron
//  with the vehicle FULLY REPAIRED, facing the street, free to drive out.
//  COST = tow fee + the repair at the workshop's price (workshop.js price()). If the player cannot pay it all, everything they have is taken and the rest is OWED
//  (data.owed, shown in the wallet chip): half of each fare goes to the garage until paid (wallet.js earnFare). The tow is never refused: nobody is stranded.
//  Opening the game with a broken-down vehicle shows the tow button at once (damage is saved).
import * as T from '../vendor/three.module.min.js';
import { st, SIZE } from './car.js';
import { ground } from './world.js';
import { garages, nearestGarage, auto } from './garages.js';
import { planRoute, clearDestination } from './map.js';
import { graphNow } from './traffic.js';
import { workshop, price } from './workshop.js';
import { walker } from './walker.js';
import { setDamage } from './damage.js';
import { credits, spend, notifyWallet } from './wallet.js';
import { data, commit } from './save.js';
import { say, setBanner } from './ui.js';
import { tr } from './i18n.js';
import { SETTINGS } from './settings.js';
import { lanePath, densify } from './lane.js';
import { makeTowTruck, makeCable, makeTyre, TRUCK } from './towtruck.js';
import { stuckHorn } from './audio.js';
import { ridesDbg } from './rides.js';

const TW = SETTINGS.tow;
export const towState = { on: false, phase: 'none', t: 0, calls: 0, paid: 0, owed: 0, quote: null };
let scene = null, truck = null, cable = null, tyre = null, tyreV = null, btn = null, fadeEl = null, path = [], cum = [], pathLen = 0, ts = 0, tv = 0, hook = null, warnT = 0, quoteT = 0, tow0 = null;
const wrap = a => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };

/** what it costs now: tow fee + the repair at the workshop price; what the player pays now and what is owed */
export function quote() {
  const fee = TW.fee, rep = price(Math.max(st.damage, 100)), total = fee + rep, pay = Math.min(credits(), total);
  return { fee, rep, total, pay, owed: total - pay };
}

const CSS = `#towb{position:fixed;left:50%;top:calc(var(--T,8px) + 150px);transform:translateX(-50%);z-index:40;display:none;box-sizing:border-box;width:min(300px,calc(100vw - 150px));padding:9px 10px 8px;border-radius:14px;text-align:center;background:#1d0c02f0;border:3px solid #ff9a2e;color:#fff;font:900 17px/20px sans-serif;letter-spacing:.5px;touch-action:manipulation;user-select:none;-webkit-user-select:none;animation:towp .8s infinite alternate;box-shadow:0 0 18px #ff9a2e88}
#towb small{display:block;margin-top:3px;font:700 11px/13px sans-serif;letter-spacing:0;color:#ffd9a8}#towb b{display:block;font:900 12px/14px sans-serif;color:#ff6b4a;letter-spacing:1px;margin-bottom:2px}
body.land #towb{top:calc(var(--T,8px) + 84px);width:min(300px,calc(100vw - 330px));padding:5px 8px 5px;font-size:14px;line-height:16px}
body.land #towb small{font-size:10px;line-height:12px}
#towb.go{animation:none;border-color:#2fe6ff;box-shadow:0 0 14px #2fe6ff88;pointer-events:none}
@keyframes towp{from{box-shadow:0 0 8px #ff9a2e55}to{box-shadow:0 0 26px #ff9a2ecc}}
#towfade{position:fixed;inset:0;background:#000;opacity:0;pointer-events:none;z-index:91}`;

export function initTow(sc) {
  scene = sc; const d = document, s = d.createElement('style'); s.textContent = CSS; d.head.appendChild(s);
  btn = d.createElement('div'); btn.id = 'towb'; d.body.appendChild(btn);
  let last = 0; btn.addEventListener('pointerdown', ev => { ev.preventDefault(); ev.stopPropagation(); const n = Date.now(); if (n - last < 250) return; last = n; callTow(); });
  fadeEl = d.createElement('div'); fadeEl.id = 'towfade'; d.body.appendChild(fadeEl);
  if (st.damage >= 100 && garages.length) breakdown(false);   // opened with a broken-down vehicle: the tow prompt is there at once
}

function paintBtn() {
  if (!btn) return;
  const on = st.broken && (towState.phase === 'wait' || towState.phase === 'come' || towState.phase === 'hook');
  btn.style.display = on ? 'block' : 'none'; if (!on) return;
  const q = quote(); towState.quote = q;
  if (towState.phase !== 'wait') { btn.className = 'go'; btn.innerHTML = '<b>' + tr('tow_coming') + '</b>' + tr('tow_name'); return; }
  btn.className = '';
  btn.innerHTML = '<b>' + tr('tow_broke') + '</b>' + tr('tow_call', { n: q.total }) + '<small>' + (q.owed > 0 ? tr('tow_sub_owed', { pay: q.pay, owed: q.owed }) : tr('tow_sub_ok', { fee: q.fee, rep: q.rep })) + '</small>';
}

function breakdown(live) {
  st.broken = true; towState.phase = 'wait'; towState.t = 0; st.boostT = 0; if (auto.on) { auto.on = false; st.auto = false; }
  if (live) {
    say(tr('tow_broke'), '', true); st.shake = Math.max(st.shake, 0.6);
    try { stuckHorn(1.0); } catch (e) { /* no audio yet */ }
    if (scene) {   // a tyre rolls off the rear-left of the vehicle
      tyre = new T.Group(); const t0 = makeTyre(); tyre.add(t0); tyre.userData.t = t0; scene.add(tyre);
      const c = Math.cos(st.a), s = Math.sin(st.a), px = st.x + c * SIZE.length * 0.3 - s * (SIZE.width / 2), py = st.y + s * SIZE.length * 0.3 + c * (SIZE.width / 2), ang = st.a + 0.55, sp = 6 + Math.abs(st.v) * 0.5;   // the front-left wheel leaves, rolling ahead and to the left
      tyreV = { x: px, y: py, vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp, spin: 0, up: 0 };
      tyre.position.set(px, ground(px, py) + 0.34, -py); tyre.rotation.y = Math.atan2(tyreV.vy, tyreV.vx);
    }
  }
  paintBtn();
}

export function callTow() {
  if (!st.broken || towState.phase !== 'wait') return false;
  towState.phase = 'come'; towState.t = 0; towState.calls++; tv = 0; ts = 0; tow0 = quote(); paintBtn();
  if (!truck) { truck = makeTowTruck(); cable = makeCable(); scene.add(truck, cable); }
  const c = Math.cos(st.a), s = Math.sin(st.a), gap = SIZE.length / 2 + 2.8 + TRUCK.length / 2;
  hook = { x: st.x + c * gap, y: st.y + s * gap, a: st.a };
  buildPath(); truck.visible = true; poseTruck(0);
  return true;
}

/** a road route that ends heading the same way the vehicle faces, 70-170 m long if the graph allows */
function buildPath() {
  const G = graphNow(); let best = null, bs = 1e9;
  if (G) for (let k = 0; k < 60; k++) {
    const e = G.edges[Math.floor(Math.random() * G.edges.length)], mx = (e.x0 + e.x1) / 2, my = (e.y0 + e.y1) / 2, d = Math.hypot(mx - st.x, my - st.y);
    if (d < 55 || d > 150) continue;
    const r = planRoute(mx, my, st.x, st.y, null); if (!r || r.len > 260 || r.len < 50 || r.nr.edges.length < 2) continue;
    const le = r.nr.edges[r.nr.edges.length - 1], align = le.dx * Math.cos(st.a) + le.dy * Math.sin(st.a), sc = (1 - align) * 80 + Math.abs(r.len - 120);
    if (sc < bs) { bs = sc; best = r; }
  }
  let base = [];
  if (best) { const lp = lanePath(best.nr, 3); base = lp.map(q => [q[0], q[1]]); }
  else { const c = Math.cos(st.a), s = Math.sin(st.a); base = [[st.x - c * 40, st.y - s * 40]]; }
  base.push([hook.x - Math.cos(st.a) * 6, hook.y - Math.sin(st.a) * 6], [hook.x, hook.y]);
  path = densify(base, 2); cum = [0]; for (let i = 1; i < path.length; i++) cum.push(cum[i - 1] + Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1])); pathLen = cum[cum.length - 1];
}
function at(s) {
  s = Math.max(0, Math.min(pathLen, s)); let i = 1; while (i < cum.length - 1 && cum[i] < s) i++;
  const a = path[i - 1], b = path[i], f = (s - cum[i - 1]) / Math.max(0.001, cum[i] - cum[i - 1]), h = Math.atan2(b[1] - a[1], b[0] - a[0]);
  return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, h];
}
function poseTruck(s) {
  const p = at(s), rem = pathLen - s, k = Math.max(0, Math.min(1, (14 - rem) / 14)), h = p[2] + wrap(hook.a - p[2]) * k;   // the last 14 m swing the truck round to face the way the vehicle faces
  truck.position.set(p[0], ground(p[0], p[1]), -p[1]); truck.rotation.y = h - Math.PI / 2; truck.userData.h = h;
}
function aimCable() {
  const tip = TRUCK.boomTip.clone(); truck.updateMatrixWorld(true); truck.localToWorld(tip.set(0, 0.95, 3.6));
  const nx = st.x + Math.cos(st.a) * SIZE.length / 2, ny = st.y + Math.sin(st.a) * SIZE.length / 2;
  cable.userData.aim(tip, new T.Vector3(nx, ground(nx, ny) + 0.7, -ny));
}

function fade(o) { if (fadeEl) fadeEl.style.opacity = String(Math.max(0, Math.min(1, o))); }

function swap() {
  const q = tow0 || quote(), pay = Math.min(credits(), q.total);
  if (pay > 0) spend(pay, tr('tow_why'));
  data.owed = (data.owed || 0) + (q.total - pay); towState.paid = pay; towState.owed = q.total - pay; commit(); notifyWallet();
  setDamage(0); st.broken = false; st.auto = false; st.v = 0; st.boostT = 0;
  const g = nearestGarage().g, z = -1.5, ux = g.fx + g.vx * z, uy = g.fy + g.vy * z;
  st.x = ux; st.y = uy; st.a = Math.atan2(-g.vy, -g.vx); g.inhibit = true;
  clearDestination(); setBanner(null);
  if (ridesDbg.ride.phase === 'pickup' || ridesDbg.ride.phase === 'trip') ridesDbg.cancel();   // a fare on board gets out and finds another ride
  if (truck) { truck.visible = false; cable.visible = false; } if (tyre) { scene.remove(tyre); tyre = null; tyreV = null; }
}

export function updateTow(dt, now) {
  if (!scene) return;
  if (!st.broken && !towState.on && st.damage >= 100 && !walker.on && !workshop.open && !workshop.busy && garages.length) breakdown(true);
  if (st.broken && towState.phase === 'wait' && st.damage < 100) { st.broken = false; towState.phase = 'none'; paintBtn(); }
  // 75 %+: a repeating warning
  if (st.damage >= 75 && !st.broken && !auto.on && !workshop.open) { warnT -= dt; if (warnT <= 0) { warnT = TW.warnEvery; say(tr('tow_warn'), '', true); } } else warnT = Math.min(warnT, 2);
  // the loose tyre rolls to a stop and falls over
  if (tyre && tyreV) {
    const V = tyreV, sp = Math.hypot(V.vx, V.vy);
    if (sp > 0.15) { V.x += V.vx * dt; V.y += V.vy * dt; const k = Math.exp(-1.3 * dt); V.vx *= k; V.vy *= k; V.spin += sp * dt / 0.34; tyre.userData.t.rotation.z = -V.spin; tyre.position.set(V.x, ground(V.x, V.y) + 0.34, -V.y); }
    else if (V.up < 1) { V.up = Math.min(1, V.up + dt * 3); tyre.userData.t.rotation.x = V.up * Math.PI / 2; tyre.position.y = ground(V.x, V.y) + 0.34 - 0.2 * V.up; }
  }
  const ph = towState.phase; towState.on = ph !== 'none' && ph !== 'wait';
  if (ph === 'wait') { quoteT -= dt; if (quoteT <= 0) { quoteT = 0.5; paintBtn(); } }
  if (truck && truck.visible) { const on = Math.floor(now / 140) % 2; truck.userData.barMat.color.setHex(on ? 0xffb02e : 0x2a1600); }
  if (ph === 'come') {
    const rem = pathLen - ts, vt = Math.min(TW.speed, Math.sqrt(2 * 4.5 * Math.max(0, rem)) + 1.8);
    tv += Math.max(-9 * dt, Math.min(4.5 * dt, vt - tv)); ts += tv * dt; poseTruck(ts); towState.t += dt;
    if (rem < 0.25 || towState.t > 60) { ts = pathLen; poseTruck(ts); towState.phase = 'hook'; towState.t = 0; paintBtn(); }
  } else if (ph === 'hook') {
    towState.t += dt; truck.updateMatrixWorld(true); aimCable();
    if (towState.t >= TW.hookT) { towState.phase = 'pull'; towState.t = 0; tv = 0; }
  } else if (ph === 'pull') {
    towState.t += dt; tv = Math.min(6, tv + 5 * dt); const c = Math.cos(hook.a), s = Math.sin(hook.a), dx = c * tv * dt, dy = s * tv * dt;
    hook.x += dx; hook.y += dy; st.x += dx; st.y += dy; st.v = 0; truck.position.set(hook.x, ground(hook.x, hook.y), -hook.y); truck.updateMatrixWorld(true); aimCable();
    fade((towState.t - 0.5) / TW.fadeT);
    if (towState.t >= 0.5 + TW.fadeT) { swap(); towState.phase = 'in'; towState.t = 0; fade(1); }
  } else if (ph === 'in') {
    towState.t += dt; st.v = 0; fade(1 - towState.t / TW.fadeT);
    if (towState.t >= TW.fadeT + 0.2) { towState.phase = 'none'; towState.on = false; fade(0); paintBtn(); say(tr('tow_done'), '', false); }
  }
}

export const towDbg = { truck: () => truck, state: towState, call: callTow, quote, break: () => breakdown(true) };
