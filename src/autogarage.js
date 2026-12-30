// GO TO GARAGE (cards play1 + nav2, Rod 29 Dec): the vehicle drives ITSELF to the nearest garage by road, like good traffic.
// Rod 29 Dec 14:50: "it got itself into a right pickle, into a crash with somebody, and didn't want to move ... it needs to be on the right side of the road."
// WHAT IT DOES NOW: (1) the route is the directed shortest path on the drivable graph (navroute.js) and the lane line is lane.js: the SAME `off` metres right of the
// centre line that traffic.js drives at (Philippines: keep RIGHT), corners rounded; (2) it looks ahead along its own path (vehicles, people, props, walls) with a 3 m
// buffer at the nose and brakes to stop behind whatever is there; after 4 s it goes round into the next lane ONLY if that lane is clear for 30 m; (3) if it touches anything
// or has not moved 1.5 m in 4 s it stops, reverses 4 m and plans again from there; after 3 failed tries it fades and puts the vehicle at the garage door; (4) it never
// takes damage (car.js impactDmg is 0 while st.auto). A broken-down vehicle (100 %) is NOT driven: it calls a tow truck (tow.js).
// It feeds a synthetic key set into the same car.js step() the player uses (speed caps, camera and effects are the normal ones).
import { st, SIZE, softBlockers } from './car.js';
import { garages, nearestGarage, auto } from './garages.js';
import { planRoute, setDestination, clearDestination } from './map.js';
import { openWorkshop, workshop } from './workshop.js';
import { walker } from './walker.js';
import { race } from './race.js';
import { rivals } from './traffic.js';
import { hardHit, hitsBuilding } from './world.js';
import { surfaceAt } from './ground.js';
import { setBanner, say } from './ui.js';
import { tr } from './i18n.js';
import { SETTINGS } from './settings.js';
import { lanePath, densify } from './lane.js';
import { callTow, towState } from './tow.js';

const A = SETTINGS.autoGarage, STEP = 2.5, BUF = 4;   // BUF: metres kept clear in front of the nose
let planned = true, lastCk = null, pts = [], vlim = [], idx = 0, acc = 0, stuck = null, rec = null, fails = 0, failFrom = null, waitT = 0, detourEnd = -1, el = null, menuEl = null, fadeEl = null, lastTouch = 0, still = 0;
const NONE = { up: false, down: false, left: false, right: false, gas: false, brake: false, boost: false };
const wrap = a => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };
export const autoStats = { collisions: 0, recoveries: 0, detours: 0, teleports: 0, held: 0, log: [] };
const note = (kind, extra) => { if (autoStats.log.length < 40) autoStats.log.push(Object.assign({ kind, x: +st.x.toFixed(1), y: +st.y.toFixed(1), a: +st.a.toFixed(2), v: +st.v.toFixed(1), idx }, extra || {})); };

export function canGo() { return st.damage >= A.from && !st.broken; }

function plan(g) {
  let r = planRoute(st.x, st.y, g.fx, g.fy, st.a);   // facing the way it is going: no U-turn through the middle of the road
  const any = planRoute(st.x, st.y, g.fx, g.fy, 'any');
  if (!r) r = any;   // heading-aware first ALWAYS: turning round in the middle of the road crosses the oncoming lane; a longer legal way round is better
  let base = [[st.x, st.y]];
  if (r) { const lp = lanePath(r.nr, STEP); base = base.concat(lp.map(q => [q[0], q[1]])); }
  const bay = [g.x, g.y], pre = [g.fx - g.vx * 0.5, g.fy - g.vy * 0.5];
  { // wide1: the route ends at the road-graph NODE nearest the garage front, which on a long straight piece can lie 15 m past the door. The lane line is then cut where it passes
    // the door (the nearest point to it), and the vehicle turns in from there, instead of driving on to the node and doubling back along the frontage.
    let k = -1, dk = 1e9; for (let i = 1; i < base.length; i++) { const d = Math.hypot(base[i][0] - pre[0], base[i][1] - pre[1]); if (d < dk) { dk = d; k = i; } }
    const last = base[base.length - 1], dl = Math.hypot(last[0] - pre[0], last[1] - pre[1]);
    if (k > 0 && k < base.length - 1 && dl - dk > 6) base = base.slice(0, k + 1);
  }
  base.push(pre, bay);
  pts = densify(base, STEP); idx = 0; detourEnd = -1; planned = !!r;
  vlim = pts.map((q, i) => { if (i + 8 >= pts.length) return 99; const h1 = Math.atan2(pts[i + 3][1] - q[1], pts[i + 3][0] - q[0]), h2 = Math.atan2(pts[i + 6][1] - pts[i + 3][1], pts[i + 6][0] - pts[i + 3][0]); return Math.max(A.bendMin, A.speed * 1.5 - 22 * Math.abs(wrap(h2 - h1))); });
}

export function startAuto() {
  if (auto.on || workshop.open || workshop.busy || walker.on || st.broken || towState.on) return false;
  let n = nearestGarage(); if (!n) return false;
  { let bl = 1e9; for (const g of garages) { const r = planRoute(st.x, st.y, g.fx, g.fy, st.a) || planRoute(st.x, st.y, g.fx, g.fy, 'any'); if (r && r.len < bl) { bl = r.len; n = { g, d: 0 }; } } }   // nav1: the garage that is nearest BY ROAD
  auto.g = n.g; auto.on = true; st.auto = true; autoStats.noRoute = 0; auto.forced = false; stuck = null; rec = null; fails = 0; failFrom = null; waitT = 0; acc = 0; lastTouch = st.touch | 0; still = 0;
  plan(n.g); setDestination(n.g.fx, n.g.fy, 'garage');
  if (!planned) { autoStats.noRoute++; say(tr('auto_noroad'), '', false); if (autoStats.sync) teleportNow(); else teleport(); }   // a road piece cut off from the rest: no way to drive there, so the fade-and-place takes it to the garage door
  ui(); return true;
}
export function cancelAuto() { if (!auto.on) return; auto.on = false; st.auto = false; setBanner(null); ui(); }

function arrive() {
  const g = auto.g; auto.on = false; st.auto = false; st.v = 0; g.inhibit = true; clearDestination(); setBanner(null);
  openWorkshop(g.name); ui();
}
/** fade to black, drop the vehicle in the bay facing in, fade back, open the repair screen */
function teleport() {
  if (auto.fade) return; const g = auto.g; auto.fade = 1; autoStats.teleports++; fadeEl.style.opacity = '1';
  setTimeout(() => { st.x = g.x; st.y = g.y; st.a = Math.atan2(g.vy, g.vx); st.v = 0; auto.tele++; fadeEl.style.opacity = '0'; setTimeout(() => { auto.fade = 0; arrive(); }, 420); }, 380);
}
/** the soft test hook for the fade (robot: no timers needed) */
export function teleportNow() { const g = auto.g; autoStats.teleports++; st.x = g.x; st.y = g.y; st.a = Math.atan2(g.vy, g.vx); st.v = 0; auto.tele++; arrive(); }

// ---------------------------------------------------------------- looking ahead
const circlesOf = (x, y, hx, hy, L, W) => { const r = W * 0.48, n = Math.max(1, Math.round(L / W * 0.7)), out = []; for (let i = 0; i < n; i++) { const t = n === 1 ? 0 : (i / (n - 1) - 0.5) * (L - 2 * r); out.push([x + hx * t, y + hy * t, r]); } return out; };
/** what would a body at (x, y) heading h touch? 'prop' | 'person' | 'vehicle' | null (the body's nose is BUF m longer than the real one) */
function touchAt(x, y, h, tau, buf = BUF) {
  const c = Math.cos(h), s = Math.sin(h), hl = SIZE.length / 2 + buf / 2, hw = SIZE.width / 2 + 0.05, cx = x + c * buf / 2, cy = y + s * buf / 2;   // (the lane keeps the body off the walls; props use the real body's width + 5 cm)
  if (hardHit(cx, cy, h, hl - 0.3, hw - 0.1, null)) return 'prop';
  for (const f of softBlockers) if (f(cx, cy, h)) return 'person';
  const A1 = circlesOf(cx, cy, c, s, hl * 2, SIZE.width + 0.1);
  for (const r of rivals) {
    if (!r.e) continue; const rl = Math.hypot(r.hx, r.hy) || 1, rx = r.hx / rl, ry = r.hy / rl;
    const dx0 = r.x - cx, dy0 = r.y - cy, reach = hl + r.L / 2 + 2 + (tau != null ? Math.max(0, r.v) * (tau + 0.6) : 0); if (dx0 * dx0 + dy0 * dy0 > reach * reach) continue;
    if (rx * c + ry * s < -0.6 && Math.abs(-dx0 * s + dy0 * c) > 1.25 + SIZE.width * 0.35 && tau == null) continue;   // oncoming in its own lane (same rule as traffic.js)
    // where will it be when we get there? (it keeps its speed and heading; a vehicle behind us going our way is not a threat to the road ahead)
    const behind = (dx0 * c + dy0 * s) < 0 && rx * c + ry * s > 0.94 && Math.abs(-dx0 * s + dy0 * c) < 1.6;   // directly behind in OUR lane, going our way: its job to stop (anything coming in from the side is predicted)
    const times = tau == null || behind || r.v < 0.5 ? [0] : [Math.max(0, tau - 0.6), tau, tau + 0.6];
    for (const tt of times) {
      const px = r.x + rx * r.v * tt, py = r.y + ry * r.v * tt;
      if (rx * c + ry * s < -0.6 && Math.abs(-(px - cx) * s + (py - cy) * c) > 1.25 + SIZE.width * 0.35) continue;   // oncoming in its own lane
      for (const a of A1) for (const b of circlesOf(px, py, rx, ry, r.L, r.W)) if (Math.hypot(a[0] - b[0], a[1] - b[1]) < a[2] + b[2] + (tt > 0 ? 0.5 : 0.15)) return 'vehicle';
    }
  }
  return null;
}
/** distance the vehicle can still travel along `path` (from index i0) before something is within BUF of its nose; reach = how far to look. { free, why }.
 *  Moving traffic is looked at where it WILL BE when we arrive (our speed at least 3 m/s): a vehicle crossing the junction is an obstacle before it is in the way. */
function clearAhead(path, i0, reach, buf = BUF) {
  let d = 0; const vref = Math.max(3, Math.min(A.speed, Math.abs(st.v) + 1));
  for (let i = i0; i < path.length - 1 && d < reach; i++) {
    const a = path[i], b = path[i + 1], seg = Math.hypot(b[0] - a[0], b[1] - a[1]); if (seg < 0.01) continue;
    const h = Math.atan2(b[1] - a[1], b[0] - a[0]), w = touchAt(a[0], a[1], h, d < 30 ? Math.min(4.5, d / vref) : null, buf);
    if (w) return { free: Math.max(0, d - seg), why: w, at: i };
    d += seg;
  }
  return { free: reach + 1, why: null, at: -1 };
}

/** go round: shift the next ~30 m of the path into the NEXT lane (left of travel) if that stretch is clear of everything and all on the carriageway.
 *  The swing out takes 6 m, so the caller backs off 3 m first to have the run-up. */
function tryDetour() {
  const N = 12, cand = pts.map(q => q.slice()), dsh = 2.7;
  for (let k = 0; k <= N + 8 && idx + k < pts.length - 1; k++) {
    const i = idx + k, a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = -(b[1] - a[1]) / l, ny = (b[0] - a[0]) / l;
    const w = Math.min(1, (k + 0.5) / 2.5) * Math.min(1, (N + 8 - k) / 3); cand[i][0] += nx * dsh * w; cand[i][1] += ny * dsh * w;
    if (w > 0.5 && (surfaceAt(cand[i][0], cand[i][1]) !== 2 || hitsBuilding(cand[i][0], cand[i][1]))) return false;
  }
  const ck = clearAhead(cand, idx, 34, 0.8); if (ck.why) return false;
  pts = cand; detourEnd = idx + N + 8; autoStats.detours++; return true;
}
/** is there something right behind the vehicle (reversing would hit it)? */
function wallBehind(back) { const c = Math.cos(st.a), s = Math.sin(st.a), L = SIZE.length / 2 + back, W = SIZE.width / 2; for (const w of [0, W, -W]) if (hitsBuilding(st.x - c * L - s * w, st.y - s * L + c * w)) return true; return false; }
function somethingBehind() {
  const c = Math.cos(st.a), s = Math.sin(st.a), fast = Math.max(0, -st.v) * 0.9;
  return wallBehind(0.6 + fast) || wallBehind(2.4 + fast) || [1.6, 3.5, 3 + fast].some(b => !!touchAt(st.x - c * (SIZE.length / 2 + b), st.y - s * (SIZE.length / 2 + b), st.a, null, 0.3));
}

function startRecovery(g, why) {
  fails++; autoStats.recoveries++; note('recover', { why });
  if (fails > 3) { fails = 0; if (autoStats.sync) teleportNow(); else teleport(); return false; }
  rec = { x: st.x, y: st.y, t: 0, why, need: 4 }; stuck = null; waitT = 0;
  return true;
}
/** back off 3 m (run-up for swinging round whatever is in the way); not a failure */
function startRunup() { rec = { x: st.x, y: st.y, t: 0, why: 'runup', need: 3, detour: true }; stuck = null; }

/** returns the key set to drive with this frame, or null = use the player's own keys */
export function autoKeys(dt, real) {
  if (!auto.on) return null;
  if (auto.fade) return NONE;
  if (workshop.open || walker.on || st.broken) { auto.on = false; st.auto = false; ui(); return null; }
  if (real.left || real.right || real.brake || real.down) { cancelAuto(); return null; }
  const g = auto.g, end = pts[pts.length - 1], dEnd = Math.hypot(end[0] - st.x, end[1] - st.y);
  // in the bay: the repair screen
  const du = st.x - g.fx, dv = st.y - g.fy, u = du * g.ux + dv * g.uy, v = du * g.vx + dv * g.vy, S = SETTINGS.garages.stop;
  if ((Math.abs(u) < S.halfU && v > S.v0 && v < S.v1 && Math.abs(st.v) < 5) || dEnd < 1.6) { arrive(); return NONE; }
  // touched something: stop and back out (st.touch counts every contact with a wall, a prop or another vehicle)
  const ck0 = lastCk; const tch = st.touch | 0; if (tch !== lastTouch) { lastTouch = tch; if (!rec) { autoStats.collisions++; note('touch', { near: rivals.filter(r => r.e && Math.hypot(r.x - st.x, r.y - st.y) < 9).map(r => ({ k: r.kind, d: +Math.hypot(r.x - st.x, r.y - st.y).toFixed(1), v: +r.v.toFixed(1), rel: +wrap(Math.atan2(r.hy, r.hx) - st.a).toFixed(2), b: +wrap(Math.atan2(r.y - st.y, r.x - st.x) - st.a).toFixed(2) })).sort((p, q) => p.d - q.d), why: ck0 }); if (!startRecovery(g, 'touch')) return NONE; } }
  // recovery: reverse 4 m straight back, then plan again from there
  if (rec) {
    rec.t += dt; const back = Math.hypot(st.x - rec.x, st.y - rec.y), nb = somethingBehind();
    if (back >= rec.need || rec.t > 3.2 || (nb && rec.t > 0.4 && back > 0.5) || (nb && rec.t > 1.5)) {   // done, or it cannot go back any further (something is right behind it)
      const det = rec.detour; rec = null; stuck = null;
      if (det) { let j = idx; idx = Math.max(0, Math.min(pts.length - 2, j)); if (!tryDetour()) waitT = A.patience - 1; return NONE; }
      plan(g); setDestination(g.fx, g.fy, 'garage'); failFrom = [st.x, st.y]; return NONE;
    }
    if (nb) return Object.assign({}, NONE, { brake: true, up: false, down: st.v < -0.3 ? false : false });
    return Object.assign({}, NONE, { down: st.v > -2.2 });   // gently: a reversing speed of more than 2 m/s cannot stop in time for what is behind
  }
  if (failFrom && Math.hypot(st.x - failFrom[0], st.y - failFrom[1]) > 40) { fails = 0; failFrom = null; }   // it got going again: the failed-tries count starts over
  // follow the line
  let best = idx, bd = 1e9; for (let i = Math.max(0, idx - 2); i < Math.min(pts.length, idx + 14); i++) { const d = Math.hypot(pts[i][0] - st.x, pts[i][1] - st.y); if (d < bd) { bd = d; best = i; } }
  idx = Math.max(idx, best);
  if (bd > 14 && !rec) { plan(g); }   // blown far off the line (a bounce, a shove): plan again
  const look = Math.max(3.5, Math.min(13, 2.5 + 0.55 * Math.abs(st.v)));
  let j = idx; while (j < pts.length - 1 && Math.hypot(pts[j][0] - st.x, pts[j][1] - st.y) < look) j++;
  const err = wrap(Math.atan2(pts[j][1] - st.y, pts[j][0] - st.x) - st.a);
  // drive1: the wheel now ramps (car.js), so the auto-drive hands it a proportional steer (-1..1, the analogue input car.js accepts) instead of a duty-cycle of key taps, and steers by where the nose WILL point (err minus the turn already under way)
  const steerA = Math.max(-1, Math.min(1, (err - st.turn * 0.25) / 0.25)), left = steerA > 0.15, right = steerA < -0.15;
  const turnHard = Math.abs(err) > 0.7;
  // what is in the way: stop BUF m behind it (braking at ~3.5 m/s2); a person, a vehicle, a prop
  const reach = Math.min(36, 6 + Math.max(0, st.v) * 1.2 + st.v * st.v / 7), ck = dEnd < 9 ? { free: 99, why: null } : clearAhead(pts, idx, reach, idx <= detourEnd ? 0.8 : BUF);   // (while swinging round something the 4 m nose buffer is not applied)
  lastCk = ck.why ? ck.why + '@' + ck.free.toFixed(1) : null; let capObs = 99, hold = false;
  if (ck.why) { capObs = Math.sqrt(2 * 3 * Math.max(0, ck.free - 0.4)); hold = ck.free < 1; autoStats.held += hold ? dt : 0; }
  waitT = hold ? waitT + dt : Math.max(0, waitT - dt * 2);
  if (waitT > A.patience && idx > detourEnd) { if (!somethingBehind() && Math.abs(st.v) < 0.6) { startRunup(); waitT = 0; return NONE; } else waitT = A.patience - 1; }   // 4 s of waiting: back off for a run-up, then go round if the next lane is clear (checked when the run-up is done)
  const cap = Math.min(idx <= detourEnd + 3 ? 5.5 : A.speed, vlim[idx] || 99, dEnd < 14 ? 2.5 + dEnd * 0.4 : 99, capObs);
  const gas = !hold && !(turnHard && st.v > 6) && st.v < cap;
  // not moving: 1.5 m in 4 s (9 s when it is waiting behind something)
  if (!stuck) stuck = { x: st.x, y: st.y, t: 0 };
  stuck.t += dt; if (Math.hypot(st.x - stuck.x, st.y - stuck.y) > 1.5) stuck = { x: st.x, y: st.y, t: 0 };
  else if (stuck.t > (ck.why ? 9 : 4)) { if (!startRecovery(g, ck.why ? 'blocked' : 'stuck')) return NONE; }
  return Object.assign({}, NONE, { up: gas, left, right, steer: steerA, brake: (turnHard && st.v > 9) || (st.v > cap + (capObs < 99 ? 0.4 : 1.5)) || (hold && st.v > 0.5), down: hold && st.v > 0.12 && st.v <= 0.5 && !somethingBehind() });   // (holding: brake, then a touch of reverse so it does not creep into whatever it waits for)
}

// ---------------------------------------------------------------- the button + banner
function menuTap() { if (auto.on) cancelAuto(); else if (st.broken) callTow(); else if (!startAuto()) say(tr('auto_none'), '', false); }   // MENU: GO TO GARAGE at ANY damage level (Rod 29 Dec)
function ui() {
  if (!el) return;
  menuEl = menuEl || document.getElementById('gogarb');
  const show = canGo() || auto.on;
  el.style.display = show ? 'block' : 'none';
  el.classList.toggle('flash', st.damage >= 75 && !auto.on); el.classList.toggle('busy', auto.on);
  const label = auto.on ? tr('auto_cancel') : tr('auto_go'); if (el.textContent !== label) el.textContent = label;
  el.style.visibility = 'visible';
  if (menuEl) { const m = auto.on ? tr('auto_cancel') : tr('auto_go'); if (menuEl.textContent !== m) menuEl.textContent = m; }
  if (auto.on) setBanner(tr('auto_driving') + '<small>' + tr('auto_tap') + '</small>');
}
let lastUi = 0;
export function updateAutoUi(now) { if (now - lastUi > 250) { lastUi = now; ui(); } }

function toggle() { if (auto.on) cancelAuto(); else startAuto(); }
export function initAutoGarage() {
  const d = document, tap = (e, fn) => { let t = 0; e.addEventListener('pointerdown', ev => { ev.preventDefault(); ev.stopPropagation(); const n = Date.now(); if (n - t < 250) return; t = n; fn(ev); }); };
  const s = d.createElement('style');
  s.textContent = `#gogar{position:fixed;display:none;top:calc(var(--T,8px) + 46px);left:calc(var(--L,8px) + 110px);height:36px;min-width:84px;max-width:120px;box-sizing:border-box;padding:0 8px;border-radius:9px;background:#ff4d3d33;border:2px solid #ff4d3d;color:#fff;font:900 11px/32px sans-serif;letter-spacing:.5px;text-align:center;white-space:nowrap;z-index:13;touch-action:manipulation;user-select:none;-webkit-user-select:none}
#gogar.busy{background:#2fe6ff33;border-color:#2fe6ff}#gogar.flash{animation:gogf .6s infinite alternate}
@keyframes gogf{from{background:#ff4d3d33;box-shadow:0 0 4px #ff4d3d}to{background:#ff4d3dcc;box-shadow:0 0 16px #ff4d3d}}
#gofade{position:fixed;inset:0;background:#000;opacity:0;pointer-events:none;z-index:90;transition:opacity .35s}`;
  d.head.appendChild(s);
  el = d.createElement('div'); el.id = 'gogar'; d.body.appendChild(el); tap(el, toggle);
  fadeEl = d.createElement('div'); fadeEl.id = 'gofade'; d.body.appendChild(fadeEl);
  ui();
}
export const autoDbg = { teleport, teleportNow, stats: autoStats, menu: menuTap, auto, start: startAuto, cancel: cancelAuto, path: () => pts.map(p => [+p[0].toFixed(1), +p[1].toFixed(1)]), idx: () => idx, state: () => ({ rec: rec ? rec.why : null, detourEnd, idx, waitT: +waitT.toFixed(1), fails, lastCk }) };
