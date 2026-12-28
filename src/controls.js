// Input: on-screen d-pad / GAS / BRAKE / BOOST buttons and keyboard arrows + space. Fills the shared `keys` object.
import { toggleWalk } from './walker.js';
export const keys = { up: false, down: false, left: false, right: false, gas: false, brake: false, boost: false };

function bindHold(el, name) {
  const on = e => { e.preventDefault(); keys[name] = true; };
  const off = e => { e.preventDefault(); keys[name] = false; };
  el.addEventListener('touchstart', on, { passive: false }); el.addEventListener('touchend', off); el.addEventListener('touchcancel', off);
  el.addEventListener('mousedown', on); el.addEventListener('mouseup', off); el.addEventListener('mouseleave', off);
}

export function initControls() {
  ['left', 'right'].forEach(n => bindHold(document.getElementById(n), n));
  bindHold(document.getElementById('gasb'), 'gas'); bindHold(document.getElementById('brkb'), 'brake'); bindHold(document.getElementById('boostb'), 'boost');
  const eb = document.getElementById('exitb'); const go = e => { e.preventDefault(); toggleWalk(); };
  eb.addEventListener('touchstart', go, { passive: false }); eb.addEventListener('mousedown', go);
  addEventListener('keydown', e => { if (e.key === 'e' || e.key === 'E') toggleWalk(); });
  const map = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down', ' ': 'brake', b: 'boost', B: 'boost', Shift: 'boost' };
  addEventListener('keydown', e => { if (map[e.key]) keys[map[e.key]] = true; });
  addEventListener('keyup', e => { if (map[e.key]) keys[map[e.key]] = false; });
}
