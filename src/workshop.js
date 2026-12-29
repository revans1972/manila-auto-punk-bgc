// The workshop screen you get when you drive into a garage and stop (card t_0b025d97): REPAIR / UPGRADES / TIMES.
// Repair costs credits (SETTINGS.credits.repairPerPct per 1 %); when you cannot pay there is a slow FREE patch-up to 50 % so you are never stuck.
// Upgrades are rows in data/shop.js. Best times come from save.js. No real money anywhere.
import { st } from './car.js';
import { setDamage } from './damage.js';
import { credits, spend, buy, owns, onWallet } from './wallet.js';
import { data, commit } from './save.js';
import { SHOP } from '../data/shop.js';
import { refreshEffects } from './car.js';
import { say } from './ui.js';
import { applyVolume } from './audio.js';
import { SETTINGS } from './settings.js';
import { goalHtml, buyGoal } from './goal.js';
import { current, owns as ownsVeh, drive, buyVehicle, free } from './career.js';
import { VEHICLES } from '../data/vehicles.js';
import { t, tr, tx } from './i18n.js';
import { drawBadge } from './badge.js';

const C = SETTINGS.credits, d = document;
const RP = () => Math.max(0.05, C.repairPerPct * current().repairK);   // repair price per 1 % follows the vehicle (a tricycle is cheap to mend)
export const workshop = { open: false, busy: false, name: '', tab: 'repair', job: null };
let panel, els = {}, cur = 0;

const CSS = `
#wsp{position:fixed;z-index:44;display:none;box-sizing:border-box;background:#0b0818f2;border:2px solid #ffb02e;border-radius:14px;color:#e8f6ff;font:12px/1.3 sans-serif;padding:8px 10px 10px;overflow-y:auto;-webkit-overflow-scrolling:touch;left:8px;right:8px;bottom:8px;max-height:64vh;user-select:none;-webkit-user-select:none;box-shadow:0 0 30px #ffb02e55}
#wsp.on{display:block}
body.land #wsp{left:max(8px,env(safe-area-inset-left,0px));right:auto;top:6px;bottom:6px;width:min(350px,50vw);max-height:none}
#wsp .wsbadge{width:40px;height:40px;flex:none}
#wsp h3{margin:0 0 3px;font:900 15px sans-serif;letter-spacing:1px;color:#ffb02e;display:flex;justify-content:space-between;align-items:center}
#wsx{width:34px;height:30px;text-align:center;line-height:30px;border-radius:8px;background:#ffffff1c;font-size:16px;color:#fff;touch-action:manipulation}
#wsx.off{opacity:.25}
#wscr{font:800 13px sans-serif;color:#ffe9a8;margin-bottom:5px}
#wstabs{display:flex;gap:5px;margin:4px 0 7px}
#wstabs div{flex:1;text-align:center;padding:8px 2px;border-radius:9px;border:2px solid #ffffff22;background:#ffffff0d;font:800 11px sans-serif;touch-action:manipulation}
#wstabs div.sel{border-color:#ffb02e;background:#ffb02e33;color:#fff}
.wsbtn{display:block;margin:6px 0;padding:11px 8px;border-radius:11px;text-align:center;border:2px solid #ffb02e;background:#ffb02e2a;color:#fff;font:900 14px/16px sans-serif;touch-action:manipulation}
.wsbtn small{display:block;font:600 10px/12px sans-serif;color:#ffe1a8;margin-top:2px}
.wsbtn.big{padding:20px 8px;font:900 18px/22px sans-serif;border-width:3px}.wsbtn.big small{font-size:12px;line-height:14px}
.wsbtn.dim{opacity:.38;border-color:#ffffff44;background:#ffffff0d}
.wsbtn.alt{border-color:#4dff7a;background:#4dff7a22}
.wsbar{height:12px;border-radius:6px;background:#ffffff1c;overflow:hidden;margin:4px 0}
.wsbar i{display:block;height:100%;border-radius:6px;background:#3e8}
.wsrow{display:flex;align-items:center;gap:8px;padding:7px 4px;border-bottom:1px solid #ffffff14}
.wsrow b{display:block;font:800 12px sans-serif;color:#fff}.wsrow span{display:block;font:10px/12px sans-serif;color:#9bb}
.wsrow .wsbuy{margin-left:auto;min-width:74px;text-align:center;padding:8px 6px;border-radius:9px;border:2px solid #ffb02e;background:#ffb02e2a;font:800 12px sans-serif;touch-action:manipulation}
.wsrow .wsbuy.own{border-color:#4dff7a;background:#4dff7a22;color:#bfffd0}.wsrow .wsbuy.dim{opacity:.4}
.wsnote{font:11px/14px sans-serif;color:#9bb;margin:4px 0}
.wsmsg{min-height:14px;font:700 11px sans-serif;color:#ffd34d;margin:3px 0}
`;
const $c = (tag, cls, html, parent, fn) => { const e = d.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; if (parent) parent.appendChild(e); if (fn) { let t = 0; e.addEventListener('pointerdown', ev => { ev.preventDefault(); ev.stopPropagation(); const n = Date.now(); if (n - t < 250) return; t = n; fn(ev); }); } return e; };

export function initWorkshop() {
  const s = d.createElement('style'); s.textContent = CSS; d.head.appendChild(s);
  panel = $c('div'); panel.id = 'wsp'; d.body.appendChild(panel);
  const h = $c('h3', null, '<span id="wstitle">' + tr('garage_title') + '</span>', panel); els.x = $c('div', null, '\u2715', h, () => { if (!workshop.busy) closeWorkshop(); }); els.x.id = 'wsx';
  els.cr = $c('div', null, '', panel); els.cr.id = 'wscr';
  els.tabs = $c('div', null, '', panel); els.tabs.id = 'wstabs';
  els.tab = {}; for (const [k, n] of [['repair', tr('ws_repair')], ['veh', tr('vehicles')], ['shop', tr('ws_upgrades')], ['times', tr('ws_times')]]) els.tab[k] = $c('div', null, n, els.tabs, () => { workshop.tab = k; render(); });
  els.body = $c('div', null, '', panel);
  onWallet(() => { if (workshop.open) render(); });
  addEventListener('keydown', e => { if (e.key === 'Escape' && workshop.open && !workshop.busy) closeWorkshop(); });
}
export const price = pct => Math.ceil(pct * RP());

export function openWorkshop(name) {
  workshop.open = true; workshop.name = name; workshop.tab = 'repair'; panel.classList.add('on'); d.getElementById('wstitle').textContent = name; render();
}
export function closeWorkshop() { workshop.open = false; panel.classList.remove('on'); }

function startJob(type) {
  if (workshop.busy || st.damage <= 0.5) return;
  const from = st.damage;
  if (type === 'full') { const p = price(from); if (!spend(p, tr('ws_repair'))) { msg(tr('ws_broke')); return; } workshop.job = { type, from, to: 0, T: C.repairTime, t: 0, last: 0 }; }
  else if (type === 'part') { const cr = credits(), pct = Math.min(from, cr / RP()); if (pct < 1 || !spend(Math.min(cr, Math.ceil(pct * RP())), tr('ws_repair'))) return; workshop.job = { type: 'full', from, to: from - pct, T: C.repairTime * pct / Math.max(from, 1) + 0.8, t: 0, last: 0 }; }
  else { if (from <= C.patchTo + 0.5) return; workshop.job = { type, from, to: C.patchTo, T: C.patchTime, t: 0, last: 0 }; }
  workshop.busy = true; render();
}
let msgT = 0; function msg(t) { if (els.msg) { els.msg.textContent = t; clearTimeout(msgT); msgT = setTimeout(() => { if (els.msg) els.msg.textContent = ''; }, 2500); } }

export function updateWorkshop(dt) {
  const j = workshop.job; if (!j) return;
  j.t += dt; const u = Math.min(1, j.t / j.T);
  if (j.t - j.last > 0.25 || u >= 1) { j.last = j.t; setDamage(j.from + (j.to - j.from) * u); }
  if (els.fill) { els.fill.style.width = (u * 100).toFixed(0) + '%'; els.jobtxt.textContent = (j.type === 'full' ? tr('ws_mechanic') : tr('ws_patching')) + '  ' + Math.ceil(j.T - j.t) + ' s'; }
  if (u >= 1) { workshop.job = null; workshop.busy = false; data.stats.repairs++; commit(); say(j.type === 'full' ? tr('ws_repaired') : tr('ws_patched', { n: C.patchTo }), '', false); render(); }
}

function render() {
  if (!workshop.open) return;
  els.cr.textContent = tr('cr_short') + '  ' + credits() + '   |   ' + tr('ui_damage') + ' ' + Math.round(st.damage) + '%';
  for (const k in els.tab) els.tab[k].classList.toggle('sel', k === workshop.tab);
  els.x.classList.toggle('off', workshop.busy);
  const b = els.body; b.innerHTML = ''; els.fill = els.jobtxt = els.msg = null;
  if (workshop.tab === 'repair') {
    const dmg = st.damage, p = price(dmg), can = credits() >= p;
    $c('div', 'wsnote', dmg > 0.5 ? tr('ws_price', { n: +RP().toFixed(1) }) : tr('ws_nothing'), b);
    const bar = $c('div', 'wsbar', '<i style="width:' + dmg.toFixed(0) + '%;background:' + (dmg > 66 ? '#f33' : dmg > 33 ? '#fa0' : '#3e8') + '"></i>', b); void bar;
    if (workshop.busy) {
      const j = workshop.job; const bb = $c('div', 'wsbar', '<i style="width:0%;background:#ffb02e"></i>', b); els.fill = bb.firstChild; els.jobtxt = $c('div', 'wsnote', '', b); void j;
    } else if (dmg > 0.5) {
      // ONE big REPAIR button (Rod 29 Dec 13:45): full repair for the fee shown; short of credits it becomes 'REPAIR WHAT I CAN AFFORD' (all credits buy the same share of the damage);
      // only with too few credits to buy even 1 % does the free patch-up (to a drivable level) appear - nobody is ever stuck.
      const afford = Math.min(dmg, credits() / RP());
      if (can) $c('div', 'wsbtn big', tr('ws_repair') + '  -  ' + p + ' ' + tr('credits') + '<small>' + tr('ws_full_sub', { n: C.repairTime }) + '</small>', b, () => startJob('full'));
      else if (afford >= 1) $c('div', 'wsbtn big', tr('ws_afford_btn') + '  -  ' + credits() + ' ' + tr('credits') + '<small>' + tr('ws_afford_sub', { n: Math.floor(afford) }) + '</small>', b, () => startJob('part'));
      if (!can && afford < 1 && dmg > C.patchTo + 0.5) $c('div', 'wsbtn big alt', tr('ws_patch', { n: C.patchTo }) + '<small>' + tr('ws_patch_sub', { s: C.patchTime }) + '</small>', b, () => startJob('patch'));
      if (!can && afford < 1) $c('div', 'wsnote', tr('ws_short', { n: p - credits() }), b);
    }
    els.msg = $c('div', 'wsmsg', '', b);
    $c('div', 'wsnote', tr('ws_drive_out'), b);
  } else if (workshop.tab === 'veh') {
    $c('div', 'wsnote', t('cr_short') + ' ' + credits() + (free ? '  |  ' + t('free_on') : ''), b);
    for (const v of VEHICLES) {
      const own = ownsVeh(v.id), now = current().id === v.id, can = credits() >= v.price;
      const note = tx('veh_' + v.id + '_n', v.note), sub = v.soon ? note : note + ' ' + t('seats', { n: v.seats });
      const row = $c('div', 'wsrow', '<canvas width="40" height="40" class="wsbadge"></canvas><div><b>' + v.name + '</b><span>' + sub + (v.joke ? ' (' + tx('veh_' + v.id + '_j', v.joke) + ')' : '') + '</span></div>', b);
      if (v.badge) drawBadge(row.querySelector('canvas'), v.badge); else row.querySelector('canvas').remove();
      const lab = v.soon ? t('soon') : now ? t('driving') : own ? t('drive') : t('buy') + ' ' + v.price;
      $c('div', 'wsbuy' + (now || own ? ' own' : v.soon || !can ? ' dim' : ''), lab, row, () => {
        if (v.soon || now) return;
        if (own) { if (drive(v.id)) { say(t('switched', { name: v.name }), '', false); } render(); return; }
        const r = buyVehicle(v.id); if (r.ok) { say(t('bought', { name: v.name }), '', false); drive(v.id); } else msg(t(r.msgKey)); render();
      });
    }
    els.msg = $c('div', 'wsmsg', '', b);
  } else if (workshop.tab === 'shop') {
    for (const it of SHOP) {
      const own = owns(it.id), can = credits() >= it.price, row = $c('div', 'wsrow', '<div><b>' + tx('shop_' + it.id, it.name) + '</b><span>' + tx('shop_' + it.id + '_b', it.blurb) + '</span></div>', b);
      $c('div', 'wsbuy' + (own ? ' own' : can ? '' : ' dim'), own ? tr('ws_fitted') : it.price + ' ' + tr('credits'), row, () => { if (own) return; const r = buy(it.id); if (r.ok) { refreshEffects(); applyVolume(); say(r.msg, '', false); } else msg(r.msg); render(); });
    }
    els.msg = $c('div', 'wsmsg', '', b);
    $c('div', 'wsnote', tr('ws_paint_note'), b);
  } else {
    const t = data.times.slice().sort((a, b2) => a.t - b2.t).slice(0, 5), f = ms => { const m = Math.floor(ms / 60000), s = Math.floor(ms / 1000) % 60, c = Math.floor((ms % 1000) / 10); return m + ':' + String(s).padStart(2, '0') + '.' + String(c).padStart(2, '0'); };
    $c('div', 'wsnote', tr('ws_circuit'), b);
    if (!t.length) $c('div', 'wsnote', tr('ws_nolaps'), b);
    t.forEach((r, i) => $c('div', 'wsrow', '<div><b>' + (i + 1) + '.  ' + f(r.t) + '</b></div>', b));
  }
}
void cur;
