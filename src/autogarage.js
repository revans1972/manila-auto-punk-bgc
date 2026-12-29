// GO TO GARAGE (card play1, Rod 29 Dec): the vehicle drives ITSELF to the nearest garage along the road graph.
// Offered from 50 % damage as a button beside the DAMAGE bar (and in the MENU); flashes at 100 %, where it starts BY ITSELF (limping, ~15 km/h)
// and cannot be cancelled until repaired - the player is never stranded. Below 100 %, touching steering / brake / reverse hands control back.
// It feeds a synthetic key set into the same car.js step() the player uses (so speed caps, limp, damage and the camera are all the normal ones).
// Route = map.js planRoute (A* over the traffic road graph) shifted into the right-hand lane, then the garage forecourt and the bay.
// If it jams (stuck 5 s) it reverses out once, and if that fails it fades out and puts the vehicle in the bay (teleport) - never a dead end.
import { st } from './car.js';
import { garages, nearestGarage, auto } from './garages.js';
import { planRoute, setDestination, clearDestination } from './map.js';
import { openWorkshop, workshop } from './workshop.js';
import { walker } from './walker.js';
import { race } from './race.js';
import { rivals } from './traffic.js';
import { setBanner, say } from './ui.js';
import { tr } from './i18n.js';
import { SETTINGS } from './settings.js';

const A = SETTINGS.autoGarage;
let recAt = [0, 0], pts = [], vlim = [], idx = 0, acc = 0, stuckT = 0, anchor = null, rec = 0, recDone = 0, waitT = 0, ignoreT = 0, started = 0, el = null, menuEl = null, fadeEl = null;
const NONE = { up: false, down: false, left: false, right: false, gas: false, brake: false, boost: false };
const wrap = a => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };

function densify(p, step) {
  const out = [p[0]];
  for (let i = 1; i < p.length; i++) { const a = p[i - 1], b = p[i], L = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.ceil(L / step)); for (let k = 1; k <= n; k++) out.push([a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n]); }
  return out;
}
/** shift the polyline `off` m to the right of travel (mitred at the corners, clamped) */
function lane(p, off) {
  return p.map((q, i) => {
    const a = p[Math.max(0, i - 1)], b = p[Math.min(p.length - 1, i + 1)], dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy) || 1;
    return [q[0] + dy / L * off, q[1] - dx / L * off];
  });
}

export function canGo() { return st.damage >= A.from; }

function plan(g) {
  const r = planRoute(st.x, st.y, g.fx, g.fy, 'any');
  let base = [[st.x, st.y]];
  if (r) { const rp = densify(r.pts, 3); base = base.concat(lane(rp, A.laneOff)); }
  const bay = [g.x, g.y], pre = [g.fx - g.vx * 0.5, g.fy - g.vy * 0.5];
  base.push(pre, bay);
  // the first leg (from wherever the player stopped) and the forecourt leg stay straight
  pts = densify(base, 3); idx = 0;
  vlim = pts.map((q, i) => { if (i + 6 >= pts.length) return 99; const h1 = Math.atan2(pts[i + 3][1] - q[1], pts[i + 3][0] - q[0]), h2 = Math.atan2(pts[i + 6][1] - pts[i + 3][1], pts[i + 6][0] - pts[i + 3][0]); return Math.max(A.bendMin, A.speed * 1.5 - 22 * Math.abs(wrap(h2 - h1))); });
}

export function startAuto(forced = false) {
  if (auto.on || workshop.open || workshop.busy || walker.on) return false;
  let n = nearestGarage(); if (!n) return false;
  { let bl = 1e9; for (const g of garages) { const r = planRoute(st.x, st.y, g.fx, g.fy, 'any'); if (r && r.len < bl) { bl = r.len; n = { g, d: 0 }; } } }   // nav1: the garage that is nearest BY ROAD, not as the crow flies
  auto.g = n.g; auto.on = true; st.auto = true; auto.forced = forced; stuckT = 0; anchor = null; rec = 0; recDone = 0; waitT = 0; ignoreT = 0; acc = 0; started = performance.now();
  plan(n.g); setDestination(n.g.fx, n.g.fy, 'garage');
  if (forced) say(tr('auto_limp'), '', true);
  ui(); return true;
}
export function cancelAuto() { if (!auto.on || auto.forced) return; auto.on = false; st.auto = false; setBanner(null); ui(); }

function arrive() {
  const g = auto.g; auto.on = false; st.auto = false; auto.forced = false; st.v = 0; g.inhibit = true; clearDestination(); setBanner(null);
  openWorkshop(g.name); ui();
}
/** fade to black, drop the vehicle in the bay facing in, fade back, open the repair screen */
function teleport() {
  if (auto.fade) return; const g = auto.g; auto.fade = 1; fadeEl.style.opacity = '1';
  setTimeout(() => { st.x = g.x; st.y = g.y; st.a = Math.atan2(g.vy, g.vx); st.v = 0; auto.tele++; fadeEl.style.opacity = '0'; setTimeout(() => { auto.fade = 0; arrive(); }, 420); }, 380);
}

/** returns the key set to drive with this frame, or null = use the player's own keys */
export function autoKeys(dt, real) {
  if (!auto.on && st.damage >= 100 && !workshop.open && !workshop.busy && !walker.on && !race.frozen && garages.length) startAuto(true);
  if (!auto.on) return null;
  if (auto.fade) return NONE;
  if (workshop.open || walker.on) { auto.on = false; st.auto = false; auto.forced = false; ui(); return null; }
  if (!auto.forced && (real.left || real.right || real.brake || real.down)) { cancelAuto(); return null; }
  if (auto.forced && st.damage < 100) auto.forced = false;   // repaired elsewhere (patch-up): back to normal, it carries on to the garage unless cancelled
  const g = auto.g, end = pts[pts.length - 1], dEnd = Math.hypot(end[0] - st.x, end[1] - st.y);
  // in the bay: the repair screen
  const du = st.x - g.fx, dv = st.y - g.fy, u = du * g.ux + dv * g.uy, v = du * g.vx + dv * g.vy, S = SETTINGS.garages.stop;
  if ((Math.abs(u) < S.halfU && v > S.v0 && v < S.v1 && Math.abs(st.v) < 5) || dEnd < 1.6) { arrive(); return NONE; }
  // recovery: reverse out of a jam, steering away
  if (rec > 0) { rec -= dt; return Object.assign({}, NONE, { down: true, left: rec % 1 > 0.5, right: rec % 1 <= 0.5 }); }
  // follow the line
  let best = idx, bd = 1e9; for (let i = Math.max(0, idx - 2); i < Math.min(pts.length, idx + 14); i++) { const d = Math.hypot(pts[i][0] - st.x, pts[i][1] - st.y); if (d < bd) { bd = d; best = i; } }
  idx = Math.max(idx, best);
  const look = Math.max(3.5, Math.min(13, 2.5 + 0.55 * Math.abs(st.v)));
  let j = idx; while (j < pts.length - 1 && Math.hypot(pts[j][0] - st.x, pts[j][1] - st.y) < look) j++;
  const err = wrap(Math.atan2(pts[j][1] - st.y, pts[j][0] - st.x) - st.a);
  acc += Math.max(-1, Math.min(1, err / 0.25)); let left = false, right = false; if (acc > 0.5) { left = true; acc -= 1; } else if (acc < -0.5) { right = true; acc += 1; }
  const turnHard = Math.abs(err) > 0.7, cap = Math.min(A.speed, vlim[idx] || 99, dEnd < 14 ? 2.5 + dEnd * 0.4 : 99);
  // a vehicle or person in the way: ease off and stop short (after 4 s of waiting it eases past)
  let hold = false; ignoreT = Math.max(0, ignoreT - dt);
  if (ignoreT <= 0) {
    const c = Math.cos(st.a), s = Math.sin(st.a), reach = A.gap + Math.max(0, st.v) * 0.9;
    for (const r of rivals) { if (!r.e) continue; const dx = r.x - st.x, dy = r.y - st.y, f = dx * c + dy * s, lat = Math.abs(-dx * s + dy * c); if (f > 0 && f < reach && lat < 2.4) { hold = true; break; } }
  }
  waitT = hold ? waitT + dt : Math.max(0, waitT - dt * 2); if (waitT > A.patience) { ignoreT = 3; waitT = 0; hold = false; }
  const gas = !hold && !(turnHard && st.v > 6) && st.v < cap;
  // stuck: gas wanted, but it hardly moves
  if (!anchor) anchor = { x: st.x, y: st.y, t: 0 };
  anchor.t += dt; if (Math.hypot(st.x - anchor.x, st.y - anchor.y) > 2 || hold) { anchor = { x: st.x, y: st.y, t: 0 }; }
  else if (anchor.t > A.stuckSecs - 2.5 && !recDone) { rec = 1.4; recDone = 1; recAt = [st.x, st.y]; anchor = null; idx = Math.min(pts.length - 1, idx + 2); }
  else if (anchor.t > A.stuckSecs) { teleport(); return NONE; }
  if (recDone && Math.hypot(st.x - recAt[0], st.y - recAt[1]) > 8) recDone = 0;   // it got going again: a later jam may reverse once more
  return Object.assign({}, NONE, { up: gas, left, right, brake: (turnHard && st.v > 9) || (hold && st.v > 2) });
}

// ---------------------------------------------------------------- the button + banner
function menuTap() { if (auto.on) cancelAuto(); else if (!startAuto(false)) say(tr('auto_none'), '', false); }   // MENU: GO TO GARAGE at ANY damage level (Rod 29 Dec)
function ui() {
  if (!el) return;
  menuEl = menuEl || document.getElementById('gogarb');
  const show = canGo() || auto.on;
  el.style.display = show ? 'block' : 'none';
  el.classList.toggle('flash', st.damage >= 100 && !auto.on); el.classList.toggle('busy', auto.on);
  const label = auto.on ? tr('auto_cancel') : tr('auto_go'); if (el.textContent !== label) el.textContent = label;
  el.style.visibility = auto.forced ? 'hidden' : 'visible';
  if (menuEl) { const m = auto.on ? tr('auto_cancel') : tr('auto_go'); if (menuEl.textContent !== m) menuEl.textContent = m; }
  if (auto.on) setBanner(tr(auto.forced ? 'auto_limp' : 'auto_driving') + '<small>' + (auto.forced ? auto.g.name : tr('auto_tap')) + '</small>');
}
let lastUi = 0;
export function updateAutoUi(now) { if (now - lastUi > 250) { lastUi = now; ui(); } }

function toggle() { if (auto.on) cancelAuto(); else startAuto(false); }
export function initAutoGarage() {
  const d = document, tap = (e, fn) => { let t = 0; e.addEventListener('pointerdown', ev => { ev.preventDefault(); ev.stopPropagation(); const n = Date.now(); if (n - t < 250) return; t = n; fn(ev); }); };
  const s = d.createElement('style');
  s.textContent = `#gogar{position:fixed;display:none;top:calc(var(--T,8px) + 46px);left:calc(var(--L,8px) + 102px);height:36px;min-width:84px;max-width:120px;box-sizing:border-box;padding:0 8px;border-radius:9px;background:#ff4d3d33;border:2px solid #ff4d3d;color:#fff;font:900 11px/32px sans-serif;letter-spacing:.5px;text-align:center;white-space:nowrap;z-index:13;touch-action:manipulation;user-select:none;-webkit-user-select:none}
#gogar.busy{background:#2fe6ff33;border-color:#2fe6ff}#gogar.flash{animation:gogf .6s infinite alternate}
@keyframes gogf{from{background:#ff4d3d33;box-shadow:0 0 4px #ff4d3d}to{background:#ff4d3dcc;box-shadow:0 0 16px #ff4d3d}}
#gofade{position:fixed;inset:0;background:#000;opacity:0;pointer-events:none;z-index:90;transition:opacity .35s}`;
  d.head.appendChild(s);
  el = d.createElement('div'); el.id = 'gogar'; d.body.appendChild(el); tap(el, toggle);
  fadeEl = d.createElement('div'); fadeEl.id = 'gofade'; d.body.appendChild(fadeEl);
  ui();
  // opened with a wrecked vehicle: start AT the nearest garage with the workshop screen open (Rod 29 Dec: he could not find the garage)
  if (st.damage >= 100 && garages.length) { const g = nearestGarage().g; st.x = g.x; st.y = g.y; st.a = Math.atan2(g.vy, g.vx); st.v = 0; g.inhibit = true; openWorkshop(g.name); }
}
export const autoDbg = { teleport, menu: menuTap, auto, start: startAuto, cancel: cancelAuto, path: () => pts.map(p => [+p[0].toFixed(1), +p[1].toFixed(1)]), idx: () => idx };
