// Career step 2 (m39): the fare PAYOUT toast and the BUY-A-JEEPNEY goal bar.
// Look: a flat app-card, no 3D. Surface: dark glass (#0d1b22 at 92%) with a 2px teal rim, the same colours as the Pasada Pro phone; the filled bar is
// warm amber (#ffb02e -> #ffd34d) like the credit coin; it goes teal (#13d6b3) when you can afford the vehicle. Judged on a 844x390 landscape phone screen.
// The price comes from data/vehicles.js, the credits from wallet.js, the garage from career.js (owned list, saved through save.js).
import { t, onLang } from './i18n.js';
import { VEHICLES } from '../data/vehicles.js';
import { owns, buyVehicle, free } from './career.js';
import { credits, onWallet } from './wallet.js';
import { say } from './ui.js';

const d = document;
const CSS = `
.goalw{margin-top:5px;padding:3px 0 0}
.goalw .gwt{display:flex;justify-content:space-between;align-items:baseline;gap:3px;font:800 9px/12px sans-serif;color:#9fd;white-space:nowrap}
.goalw .gwt span{min-width:0;overflow:hidden;text-overflow:ellipsis}.goalw .gwt b{flex:none;font:900 11px sans-serif;color:#ffd34d}
.goalw .gwb{position:relative;height:9px;margin-top:2px;border-radius:5px;background:#ffffff1c;box-shadow:inset 0 0 0 1px #0007;overflow:hidden}
.goalw .gwb i{display:block;height:100%;border-radius:5px;background:linear-gradient(90deg,#ff9a00,#ffd34d);box-shadow:0 0 6px #ffb02e99}
.goalw.can .gwb i{background:linear-gradient(90deg,#0fb9a0,#13d6b3);box-shadow:0 0 8px #13d6b3aa}
.goalw .gwbuy{display:none;margin-top:4px;height:34px;box-sizing:border-box;border-radius:9px;border:2px solid #13d6b3;background:#13d6b3;color:#032;text-align:center;font:900 12px/30px sans-serif;letter-spacing:.4px;touch-action:manipulation}
.goalw.can .gwbuy{display:block}
@media (max-height:360px){#phone .idle{padding:1px 4px;font:700 10px/12px sans-serif}#phone .idle br,#phone .idle s{display:none!important}#phone .bd{padding:3px 6px 4px}.goalw{margin-top:1px;padding:0}.goalw .gwt{font:800 9px/11px sans-serif}.goalw .gwt b{font:900 10px sans-serif}.goalw .gwb{height:6px;margin-top:1px}.goalw .gwbuy{height:20px;line-height:16px;margin-top:2px;font-size:11px}}
#payout{position:fixed;left:50%;top:calc(var(--T,8px) + 44px);transform:translateX(-50%);z-index:15;display:none;pointer-events:none;min-width:150px;max-width:min(300px,calc(100vw - 260px));box-sizing:border-box;padding:6px 14px 7px;text-align:center;border-radius:14px;background:#0d1b22ee;border:2px solid #13d6b3;box-shadow:0 4px 16px #000a,0 0 18px #13d6b366}
#payout h4{margin:0;font:900 11px/13px sans-serif;color:#13d6b3;letter-spacing:.6px}
#payout .amt{font:900 26px/30px sans-serif;color:#ffd34d;text-shadow:0 0 10px #ff9a00}
#payout small{display:block;font:700 11px/13px sans-serif;color:#cdeee8;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#payout.on{display:block;animation:payup 3.2s ease-out forwards}
@keyframes payup{0%{opacity:0;transform:translate(-50%,-14px) scale(.9)}8%{opacity:1;transform:translate(-50%,0) scale(1.06)}14%{transform:translate(-50%,0) scale(1)}85%{opacity:1}100%{opacity:0;transform:translate(-50%,-8px)}}
`;
let el, timer = 0;

/** the next vehicle you are saving for: the first rung of the ladder you do not own that has a model (none in free drive) */
export const nextGoal = () => free ? null : VEHICLES.find(v => !v.soon && !owns(v.id)) || null;

/** html of the goal bar (or '' when everything is owned). data-act="buy" is handled by whoever hosts it (phone.js, workshop.js) */
export function goalHtml() {
  const g = nextGoal(); if (!g) return '';
  const have = credits(), f = Math.max(0, Math.min(1, have / g.price)), can = have >= g.price;
  return '<div class="goalw' + (can ? ' can' : '') + '"><div class="gwt"><span>' + t('goal_for', { name: g.name }) + '</span><b>' + have + '/' + g.price + '</b></div>'
    + '<div class="gwb"><i style="width:' + (f * 100).toFixed(1) + '%"></i></div>'
    + '<div class="gwbuy" data-act="buy">' + t('buy') + ' ' + g.name + '</div></div>';
}
/** buy the goal vehicle: it goes into the garage (career.js -> save.js). It is not switched to - you may be mid-ride; the garage DRIVE button does that. */
export function buyGoal() {
  const g = nextGoal(); if (!g) return { ok: false };
  const r = buyVehicle(g.id);
  if (r.ok) say(t('bought', { name: g.name }), t('in_garage'), false); else say(t(r.msgKey), '', true);
  return r;
}
/** the payout card shown at drop-off: what the fare was, where, the bonus lines and the new wallet total */
export function showPayout(pay, place, lines) {
  if (!el) return;
  el.innerHTML = '<h4>' + t('fare_paid') + '</h4><div class="amt">+' + pay + ' ' + t('credits') + '</div>' + (place ? '<small>' + place.replace(/[&<>]/g, '') + '</small>' : '')
    + (lines || []).map(l => '<small>' + l.replace(/[&<>]/g, '') + '</small>').join('') + '<small>' + t('wallet_now', { n: credits() }) + '</small>';
  el.classList.remove('on'); void el.offsetWidth; el.classList.add('on');
  clearTimeout(timer); timer = setTimeout(() => el.classList.remove('on'), 3300);
}
export function initGoal() {
  const s = d.createElement('style'); s.textContent = CSS; d.head.appendChild(s);
  el = d.createElement('div'); el.id = 'payout'; d.body.appendChild(el);
}
export const GOAL_CSS_READY = true;
void onWallet; void onLang;
