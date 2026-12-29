// Credits chip, "Go to the garage" banner and earn / spend pop-ups (card t_0b025d97). Sits in the top-left, clear of the driving controls.
import { onWallet } from './wallet.js';
import { tr } from './i18n.js';

const d = document;
const CSS = `
#wallet{position:fixed;top:var(--T,8px);left:calc(var(--L,8px) + 50px);max-width:min(172px,calc(100vw - 238px));box-sizing:border-box;min-height:28px;padding:3px 9px 3px 7px;background:#0009;border:1.5px solid #ffd34daa;border-radius:9px;color:#ffe9a8;font:800 13px/16px sans-serif;z-index:12;pointer-events:none;font-variant-numeric:tabular-nums;white-space:nowrap}
#wallet i{display:inline-block;width:11px;height:11px;border-radius:50%;background:radial-gradient(circle at 35% 30%,#fff3b0,#e8a317 70%);box-shadow:0 0 6px #ffb02e;margin-right:5px;vertical-align:-1px}
#wallet small{display:block;font:700 10px/12px sans-serif;color:#9ff;overflow:hidden;text-overflow:ellipsis}
#wallet.flash{animation:wflash .7s}
@keyframes wflash{0%{transform:scale(1.18);background:#4a3a00}100%{transform:scale(1)}}
#gobanner{position:fixed;left:50%;top:calc(var(--T,8px) + 56px);transform:translateX(-50%);width:clamp(118px,calc(100vw - 236px),170px);box-sizing:border-box;display:none;text-align:center;padding:4px 4px 5px;background:#2a0505dd;border:2px solid #ff4d3d;border-radius:11px;color:#fff;font:900 12px/14px sans-serif;letter-spacing:.6px;z-index:13;pointer-events:none;animation:gob 1s ease-in-out infinite alternate}
#gobanner small{display:block;font:700 10px/12px sans-serif;color:#ffd0c8;letter-spacing:0}
body.land #gobanner{top:auto;bottom:calc(var(--B,8px) + 16px);width:250px;font-size:14px;line-height:16px}
@keyframes gob{from{box-shadow:0 0 6px #ff3d3d66}to{box-shadow:0 0 20px #ff3d3dcc}}
#earn{position:fixed;left:50%;top:calc(var(--T,8px) + 130px);transform:translateX(-50%);display:none;z-index:14;pointer-events:none;font:900 20px/22px sans-serif;color:#ffe36a;text-shadow:0 0 10px #ff9a00,0 0 3px #000;white-space:nowrap}
#earn.neg{color:#ff9a8f;text-shadow:0 0 10px #ff3d3d,0 0 3px #000}
#earn.on{display:block;animation:earnup 1.6s ease-out forwards}
#earn small{font:700 11px sans-serif;margin-left:6px;color:#fff}
@keyframes earnup{0%{opacity:0;transform:translate(-50%,10px)}12%{opacity:1;transform:translate(-50%,0)}80%{opacity:1}100%{opacity:0;transform:translate(-50%,-14px)}}
`;
let elW, elCr, elFare, elBan, elEarn, flashT = 0, earnT = 0, queue = [];

export function initEconomyUi() {
  const s = d.createElement('style'); s.textContent = CSS; d.head.appendChild(s);
  elW = d.createElement('div'); elW.id = 'wallet'; elW.innerHTML = '<i></i><b id="wcr">0</b> cr<small id="wowed" style="display:none;color:#ffb27a"></small><small id="wfare"></small>'; d.body.appendChild(elW);
  elBan = d.createElement('div'); elBan.id = 'gobanner'; d.body.appendChild(elBan);
  elEarn = d.createElement('div'); elEarn.id = 'earn'; d.body.appendChild(elEarn);
  elCr = d.getElementById('wcr'); elFare = d.getElementById('wfare'); elFare.style.display = 'none';
  onWallet(e => {
    elCr.textContent = e.credits; const ow = d.getElementById('wowed'); if (ow) { ow.style.display = e.owed > 0 ? 'block' : 'none'; ow.textContent = e.owed > 0 ? tr('tow_owed', { n: e.owed }) : ''; }
    if (e.cut) pop('-' + e.cut + ' cr', tr('tow_cut'), true);
    if (e.delta) { elW.classList.remove('flash'); void elW.offsetWidth; elW.classList.add('flash'); pop((e.delta > 0 ? '+' : '') + e.delta + ' cr', e.why, e.delta < 0); }
  });
}
function pop(txt, why, neg) {
  queue.push([txt, why, neg]); if (queue.length > 3) queue.shift(); if (!earnT) next();
}
function next() {
  const q = queue.shift(); if (!q) { earnT = 0; return; }
  elEarn.className = ''; void elEarn.offsetWidth; elEarn.innerHTML = q[0] + (q[1] ? '<small>' + q[1] + '</small>' : ''); elEarn.className = 'on' + (q[2] ? ' neg' : '');
  earnT = setTimeout(() => { earnT = 0; elEarn.className = ''; next(); }, 1500);
}
export function setFare(text) { if (!elFare) return; elFare.style.display = text ? 'block' : 'none'; if (text && elFare.textContent !== text) elFare.textContent = text; }
/** two-line banner (html), or null to hide */
export function setBanner(html) { if (!elBan) return; if (!html) { elBan.style.display = 'none'; return; } elBan.style.display = 'block'; if (elBan.innerHTML !== html) elBan.innerHTML = html; }
export function say(txt, why, neg) { pop(txt, why, neg); }
