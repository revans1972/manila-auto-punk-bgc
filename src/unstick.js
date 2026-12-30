// UNSTICK (card save2, audit 29 Dec 4): a FREE way out of any trap - wedged in a corner, on a kerb, against a wall the physics cannot peel off.
// MENU item, always available, no cost: the screen fades, the vehicle is put on the nearest road centre line facing ALONG the road (the way it already pointed
// as far as possible), stopped; 10 s cool-down (settings.js unstick.cooldown). Also an automatic OFFER: gas held and the vehicle has moved less than 2 m in 8 s
// -> a small 'STUCK? TAP' button appears (never acts by itself - a driver waiting in a queue must not be teleported).
import { st } from './car.js';
import { snapRoad } from './map.js';
import { SETTINGS } from './settings.js';
import { tr } from './i18n.js';
import { say } from './ui.js';
import { walker } from './walker.js';
import { race } from './race.js';
import { workshop } from './workshop.js';
import { auto } from './garages.js';

const U = SETTINGS.unstick;
export const unstick = { cool: 0, offer: false, count: 0, still: 0 };
let fadeEl = null, btn = null, ref = null, busy = false;

/** do it now (no fade) - returns true when the vehicle was moved */
export function unstickNow() {
  const r = snapRoad(st.x, st.y, null); if (!r) return false;
  const along = Math.cos(st.a) * r.dx + Math.sin(st.a) * r.dy, s = along >= 0 ? 1 : -1;
  st.x = r.x; st.y = r.y; st.a = Math.atan2(r.dy * s, r.dx * s); st.v = 0; st.touch = 0;
  unstick.cool = U.cooldown; unstick.offer = false; unstick.still = 0; ref = null; unstick.count++; showBtn(false); return true;
}
/** the MENU / button entry: fade, move, fade back; says how long to wait when it is cooling down */
export function doUnstick() {
  if (busy) return false;
  if (unstick.cool > 0) { say(tr('unstick_wait', { n: Math.ceil(unstick.cool) }), '', false); return false; }
  const f = fadeEl || (fadeEl = document.getElementById('gofade'));
  if (!f) return unstickNow();
  busy = true; f.style.opacity = '1';
  setTimeout(() => { unstickNow(); f.style.opacity = '0'; busy = false; say(tr('unstick_done'), '', false); }, 380);
  return true;
}
function showBtn(on) { if (btn) btn.style.display = on ? 'block' : 'none'; }
export function initUnstick() {
  const d = document, s = d.createElement('style');
  s.textContent = '#unstickb{position:fixed;display:none;top:calc(var(--T,8px) + 88px);left:calc(var(--L,8px) + 110px);height:34px;padding:0 10px;border-radius:9px;background:#ffb02e33;border:2px solid #ffb02e;color:#fff;font:900 11px/30px sans-serif;letter-spacing:.5px;z-index:13;touch-action:manipulation;user-select:none;-webkit-user-select:none;animation:gogf .6s infinite alternate}';
  d.head.appendChild(s);
  btn = d.createElement('div'); btn.id = 'unstickb'; btn.textContent = tr('unstick_offer'); d.body.appendChild(btn);
  btn.addEventListener('pointerdown', e => { e.preventDefault(); e.stopPropagation(); doUnstick(); });
}
/** every frame (sim time): cool-down, and the 'gas held but not moving' watch */
export function updateUnstick(dt, keys) {
  if (unstick.cool > 0) unstick.cool = Math.max(0, unstick.cool - dt);
  const gas = !!(keys && (keys.up || keys.gas)), ok = gas && !walker.on && !race.frozen && !workshop.open && !workshop.busy && !auto.on && !st.broken && !busy;
  if (!ok) { ref = null; unstick.still = 0; if (unstick.offer) { unstick.offer = false; showBtn(false); } return; }
  if (!ref) ref = { x: st.x, y: st.y };
  if (Math.hypot(st.x - ref.x, st.y - ref.y) > U.moveM) { ref = { x: st.x, y: st.y }; unstick.still = 0; if (unstick.offer) { unstick.offer = false; showBtn(false); } return; }
  unstick.still += dt;
  if (unstick.still >= U.offerAfter && !unstick.offer) { unstick.offer = true; showBtn(true); }
}
export const unstickDbg = { now: unstickNow, run: doUnstick, state: unstick };
