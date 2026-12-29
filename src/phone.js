// The in-game phone (card t_8df7af71): a small phone on the left of the screen, under the damage bar, running OUR fictional ride app 'Arangkada!'
// (own name, own teal + orange colours, own round-cornered layout - nothing taken from any real ride app).
//   idle  : 'Looking for riders...'
//   offer : the request card - passenger, pick-up street, drop-off place, distance, fare, 8 s ring, SKIP / ACCEPT
//   nav   : a live GPS, heading-up: the city map turns with the vehicle, the route is a line along the roads, a next-turn arrow with the
//           distance, the street name, the goal (pick-up or drop-off) and the fare. Tap the phone to enlarge / shrink it (CANCEL shows when big).
//   paid  : 'Fare paid' with the credits and the bonus lines
// It sits in the top-left column and never covers the driving controls (check/hud_test.py proves it, including the request card).
import { t, onLang } from './i18n.js';
import { baseImage } from './map.js';
import { st } from './car.js';
import { goalHtml, buyGoal } from './goal.js';
import { onWallet } from './wallet.js';

const d = document;
const CSS = `
#phone{position:fixed;left:var(--L);top:calc(var(--T) + 82px);width:148px;box-sizing:border-box;z-index:11;padding:5px 5px 6px;border-radius:17px;background:linear-gradient(160deg,#2a2d3a,#0c0d14);border:2px solid #5b6178;box-shadow:0 3px 10px #000a,inset 0 0 0 1px #0008;font:700 11px/13px sans-serif;color:#eafffb;touch-action:manipulation;user-select:none;-webkit-user-select:none}
#phone:before{content:"";position:absolute;left:50%;top:3px;width:26px;height:4px;margin-left:-13px;border-radius:2px;background:#07080c}
#phone.big{width:224px}
#phone .scr{margin-top:5px;border-radius:12px;overflow:hidden;background:#0d1b22}
#phone .hd{white-space:nowrap;display:flex;align-items:center;gap:5px;height:20px;padding:0 6px;background:linear-gradient(90deg,#0fb9a0,#13d6b3);color:#04211c;font:900 12px/20px sans-serif}
#phone .hd i{width:13px;height:13px;border-radius:50%;background:#ff8a3d;box-shadow:inset 0 0 0 2px #fff6;position:relative}
#phone .hd i:after{content:"";position:absolute;left:3px;top:3px;width:7px;height:4px;border:2px solid #fff;border-top:0;border-radius:0 0 6px 6px}
#phone .hd em{margin-left:auto;white-space:nowrap;font:800 9px sans-serif;font-style:normal;opacity:.75}
#phone .bd{padding:5px 6px 6px}
#phone .who{display:flex;justify-content:space-between;align-items:baseline;font:900 13px/15px sans-serif;color:#fff}
#phone .who b{font:900 14px sans-serif;color:#ffd34d;margin-left:6px;white-space:nowrap}
#phone .ln{display:flex;align-items:center;gap:5px;margin-top:3px;font:700 11px/13px sans-serif;color:#cdeee8;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#phone .ln u{flex:none;width:8px;height:8px;border-radius:50%;background:#13d6b3;display:inline-block}
#phone .ln.dr u,#phone .ln u.d{border-radius:2px;background:#ff8a3d}
#phone .ln span{overflow:hidden;text-overflow:ellipsis}
#phone .meta{display:flex;justify-content:space-between;align-items:center;margin-top:4px;color:#9fd;font:700 11px sans-serif}
#phone .meta b{font:900 15px sans-serif;color:#ffd34d}
#phone .meta{margin-top:3px}
#phone .tm{height:4px;margin-top:4px;border-radius:2px;background:#ffffff1c;overflow:hidden}
#phone .tm i{display:block;height:100%;width:100%;background:#ff8a3d;transform-origin:0 50%}
#phone .btns{display:flex;gap:5px;margin-top:5px}
#phone .btns b{flex:1;height:44px;box-sizing:border-box;border-radius:10px;text-align:center;font:900 12px/40px sans-serif;letter-spacing:.4px;touch-action:manipulation}
#phone .btns .no{border:2px solid #6f7a8a;background:#ffffff10;color:#cfd8e3;flex:.8}
#phone .btns .ok{border:2px solid #13d6b3;background:#13d6b3;color:#032;}
#phone .idle{padding:7px 4px 8px;text-align:center;color:#9fd;font:700 11px/14px sans-serif}
#phone .idle s{display:inline-block;width:5px;height:5px;margin:0 2px;border-radius:50%;background:#13d6b3;text-decoration:none;animation:phd 1.2s infinite}
#phone .idle s:nth-child(2){animation-delay:.2s}#phone .idle s:nth-child(3){animation-delay:.4s}
@keyframes phd{0%,100%{opacity:.25}50%{opacity:1}}
#phone canvas{display:block;width:100%;border-radius:8px;background:#0b0716}
#phone .navl{display:flex;align-items:center;gap:6px;margin-top:4px}
#phone .navl canvas{width:26px;height:26px;flex:none;background:none}
#phone .navl div{min-width:0;flex:1}
#phone .navl b{display:block;font:900 14px/15px sans-serif;color:#fff}
#phone .navl span{display:block;font:700 10px/12px sans-serif;color:#9fd;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#phone .goal{margin-top:3px;font:800 11px/13px sans-serif;color:#ffcf9f;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#phone .cancel{display:none;margin-top:5px;height:44px;box-sizing:border-box;border-radius:10px;border:2px solid #ff6b6b;color:#ffc9c9;text-align:center;font:900 12px/40px sans-serif;touch-action:manipulation}
#phone.big .cancel{display:block}
#phone .paid{text-align:center;padding:4px 2px 2px}
#phone .paid h4{margin:0;font:900 11px sans-serif;color:#13d6b3;letter-spacing:.5px}
#phone .paid .amt{font:900 24px/28px sans-serif;color:#ffd34d;text-shadow:0 0 10px #ff9a00}
#phone .paid small{display:block;font:700 10px/12px sans-serif;color:#cdeee8}
#phone.pop{animation:phpop .5s}
@keyframes phpop{0%{transform:scale(1.14)}100%{transform:scale(1)}}
#phone.hid{display:none}
@media (max-height:360px){#phone{width:244px}#phone.big{width:244px}#phone .hd{display:none}#phone .scr{margin-top:3px}#phone .nolow{display:none}#phone canvas.gps{display:none}#phone.big canvas.gps{display:block}}
body.port #phone{top:calc(var(--T) + 170px)}
body.swapped.land #phone{left:auto;right:var(--R);top:calc(var(--T) + 134px)}   /* swapped controls: the pad and buttons take the left bottom, so the phone goes under the mini-map */
body.land #phone{width:150px}body.land #phone.big{width:220px}
/* fix2: the ride offer is a stacked card at every size (name x party / fare / pick-up -> drop-off / timer / SKIP + ACCEPT side by side, 44 px high); the old short-screen side-by-side row squeezed the text to nothing behind the buttons */
#phone.offer,body.land #phone.offer,body.swapped.land #phone.offer{width:196px}
@media (max-height:340px){body.swapped.land #phone.offer{right:calc(var(--R) + 112px)}}   /* swapped pad on a short screen: the card steps left of the steering pad instead of sitting on it */
#phone .off .who span{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#phone .off .fare{display:block;margin-top:1px;font:900 15px/17px sans-serif;color:#ffd34d;white-space:nowrap}
#phone .off .ln.route{margin-top:3px;gap:3px;font:700 10px/12px sans-serif}
#phone .off .ln.route span{flex:1 1 0;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#phone .off .ln.route em{flex:none;font-style:normal;color:#ffd34d}
`;
let el, body, hd, ctxG, cvG, cvT, ctxT, big = false, lastHtml = '', view = null, onAccept = () => {}, onSkip = () => {}, onCancel = () => {};
export const phoneState = { kind: 'idle', big: false };

function tapOn(e, fn) { let last = 0; e.addEventListener('pointerdown', ev => { ev.preventDefault(); ev.stopPropagation(); const n = Date.now(); if (n - last < 250) return; last = n; fn(ev); }); }

export function initPhone(cb) {
  onAccept = cb.accept; onSkip = cb.skip; onCancel = cb.cancel;
  const s = d.createElement('style'); s.textContent = CSS; d.head.appendChild(s);
  el = d.createElement('div'); el.id = 'phone'; el.innerHTML = '<div class="scr"><div class="hd"><i></i><span>' + t('app') + '</span><em id="phst"></em></div><div class="bd" id="phbd"></div></div>';
  d.body.appendChild(el); body = d.getElementById('phbd'); hd = d.getElementById('phst');
  tapOn(el, () => { big = !big; el.classList.toggle('big', big); phoneState.big = big; lastHtml = ''; });
  onLang(() => { lastHtml = ''; });
  onWallet(() => { if (view && (view.kind === 'idle' || view.kind === 'paid')) setPhone(view); });   // the goal bar follows the wallet
  // delegated buttons (the body is re-written when the state changes)
  body.addEventListener('pointerdown', e => {
    const b = e.target.closest('[data-act]'); if (!b) return; e.preventDefault(); e.stopPropagation();
    const a = b.dataset.act; if (a === 'ok') onAccept(); else if (a === 'no') onSkip(); else if (a === 'cancel') onCancel(); else if (a === 'buy') { buyGoal(); lastHtml = ''; if (view) setPhone(view); }
  });
  return el;
}
export const hidePhone = on => { if (el) el.classList.toggle('hid', !!on); };

const esc = s => String(s).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
const dist = m => m >= 950 ? (m / 1000).toFixed(1) + ' ' + t('km') : Math.max(0, Math.round(m / 10) * 10) + ' ' + t('m');
export const fmtDist = dist;

/** v = { kind: 'idle'|'offer'|'nav'|'paid', ... } - re-written only when the html changes; the GPS canvas is drawn by drawGps() every few frames */
export function setPhone(v) {
  if (!el) return; view = v; phoneState.kind = v.kind; let h = '';
  hd.textContent = v.kind === 'offer' ? dist(v.offer.d1 + v.offer.d2) : v.kind === 'nav' ? (v.phase === 'trip' ? t('on_board') : t('pickup')) + '  ' + v.fare + ' ' + t('credits') : '';
  if (v.kind === 'idle') h = '<div class="idle">' + t('looking') + '<br><s></s><s></s><s></s></div>' + goalHtml();
  else if (v.kind === 'offer') {
    const o = v.offer;
    h = '<div class="txt"><div class="who"><span>' + esc(o.name) + (o.party > 1 ? ' ×' + o.party : '') + '</span></div>'
      + '<b class="fare">' + o.fare + ' ' + t('credits') + '</b>'
      + '<div class="ln route"><u></u><span>' + esc(o.pick.street) + '</span><em>→</em><u class="d"></u><span>' + esc(o.drop.name) + '</span></div>'
      + '<div class="tm"><i id="phtm"></i></div></div>'
      + '<div class="btns"><b class="no" data-act="no">' + t('skip') + '</b><b class="ok" data-act="ok">' + t('accept') + '</b></div>';
  } else if (v.kind === 'nav') {
    h = '<canvas class="gps" id="phgps" width="' + (big ? 210 : 138) + '" height="' + (big ? 140 : 72) + '"></canvas>'
      + '<div class="navl"><canvas id="phturn" width="52" height="52"></canvas><div><b id="phdist">--</b><span id="phst2">&nbsp;</span></div></div>'
      + '<div class="goal">' + esc(v.goal) + '</div>'
      + '<div class="cancel" data-act="cancel">' + t('cancel') + '</div>';
  } else if (v.kind === 'paid') {
    h = '<div class="paid"><h4>' + t('fare_paid') + '</h4><div class="amt">+' + v.pay + ' ' + t('credits') + '</div>' + (v.lines || []).map(l => '<small>' + esc(l) + '</small>').join('') + '<small>' + t('thanks') + '</small></div>' + goalHtml();
  }
  if (h !== lastHtml) {
    lastHtml = h; body.innerHTML = h; body.className = 'bd' + (v.kind === 'offer' ? ' off' : ''); el.classList.toggle('offer', v.kind === 'offer'); cvG = d.getElementById('phgps'); cvT = d.getElementById('phturn'); ctxG = cvG ? cvG.getContext('2d') : null; ctxT = cvT ? cvT.getContext('2d') : null;
    if (v.kind === 'paid') { el.classList.remove('pop'); void el.offsetWidth; el.classList.add('pop'); }
  }
}
/** request card countdown ring: 0..1 left */
export function setTimer(f) { const e = d.getElementById('phtm'); if (e) e.style.transform = 'scaleX(' + Math.max(0, Math.min(1, f)).toFixed(3) + ')'; }

// ---------------------------------------------------------------- the GPS
/**
 * nav = { pts: [[x,y]...] route polyline (may start behind us), me: {x, y, a}, goal: [x, y], turn: -1 left | 0 straight | 1 right, turnDist, remain, street, now }
 * Heading-up: the base map image is drawn with a rotation so the way we face is up the screen.
 */
export function drawGps(nav) {
  if (!ctxG || !cvG) return;
  const c = ctxG, W = cvG.width, H = cvG.height, k = big ? 1.7 : 1.15, cx = W / 2, cy = H * 0.74, a = nav.me.a;
  const fx = Math.cos(a), fy = Math.sin(a), rx = Math.sin(a), ry = -Math.cos(a), mx = nav.me.x, my = nav.me.y;
  const sc = (x, y) => [cx + k * ((x - mx) * rx + (y - my) * ry), cy - k * ((x - mx) * fx + (y - my) * fy)];
  c.setTransform(1, 0, 0, 1, 0, 0); c.fillStyle = '#0b0716'; c.fillRect(0, 0, W, H);
  const B = baseImage();
  if (B) {
    const S = B.S, e = cx + k * (rx * (B.x0 - mx) + ry * (B.y1 - my)), f = cy - k * (fx * (B.x0 - mx) + fy * (B.y1 - my));
    c.setTransform(k * rx / S, -k * fx / S, -k * ry / S, k * fy / S, e, f); c.imageSmoothingEnabled = true; c.drawImage(B.img, 0, 0); c.setTransform(1, 0, 0, 1, 0, 0);
  }
  // route: soft glow + bright core + moving dashes
  if (nav.pts && nav.pts.length > 1) {
    c.lineJoin = 'round'; c.lineCap = 'round'; c.beginPath(); nav.pts.forEach((q, i) => { const [x, y] = sc(q[0], q[1]); i ? c.lineTo(x, y) : c.moveTo(x, y); });
    c.strokeStyle = '#13d6b3'; c.globalAlpha = 0.35; c.lineWidth = big ? 9 : 7; c.stroke(); c.globalAlpha = 1; c.lineWidth = big ? 4 : 3; c.stroke();
    c.strokeStyle = '#fff'; c.lineWidth = 1.2; c.setLineDash([4, 6]); c.lineDashOffset = -(nav.now * 0.02) % 10; c.stroke(); c.setLineDash([]);
  }
  // goal pin
  if (nav.goal) {
    let [gx, gy] = sc(nav.goal[0], nav.goal[1]); const edge = 9; gx = Math.max(edge, Math.min(W - edge, gx)); gy = Math.max(edge, Math.min(H - edge, gy));
    c.fillStyle = nav.dropoff ? '#ff8a3d' : '#ffd34d'; c.strokeStyle = '#000'; c.lineWidth = 1.5; c.beginPath(); c.arc(gx, gy, 5.5, 0, 6.283); c.fill(); c.stroke();
    c.fillStyle = '#000'; c.beginPath(); c.arc(gx, gy, 1.8, 0, 6.283); c.fill();
  }
  // me: a cyan arrow, always pointing up
  c.save(); c.translate(cx, cy); c.fillStyle = '#00f0ff'; c.strokeStyle = '#012'; c.lineWidth = 1.5; c.beginPath(); c.moveTo(0, -8); c.lineTo(6, 6); c.lineTo(0, 3); c.lineTo(-6, 6); c.closePath(); c.fill(); c.stroke(); c.restore();
  // next-turn arrow
  if (ctxT) {
    const g = ctxT, w = 52; g.clearRect(0, 0, w, w); g.save(); g.translate(w / 2, w / 2); g.strokeStyle = '#13d6b3'; g.fillStyle = '#13d6b3'; g.lineWidth = 6; g.lineCap = 'round'; g.lineJoin = 'round';
    const tn = nav.turn; g.beginPath();
    if (tn === 0) { g.moveTo(0, 18); g.lineTo(0, -8); g.stroke(); g.beginPath(); g.moveTo(-11, -6); g.lineTo(0, -19); g.lineTo(11, -6); g.closePath(); g.fill(); }
    else { const s = tn; g.moveTo(-s * 6, 18); g.lineTo(-s * 6, -2); g.quadraticCurveTo(-s * 6, -9, s * 2, -9); g.lineTo(s * 8, -9); g.stroke(); g.beginPath(); g.moveTo(s * 7, -20); g.lineTo(s * 19, -9); g.lineTo(s * 7, 2); g.closePath(); g.fill(); }
    g.restore();
  }
  const dd = d.getElementById('phdist'), ss = d.getElementById('phst2');
  if (dd) { const txt = nav.turn === 0 && nav.turnDist > 400 ? dist(nav.remain) : dist(nav.turnDist) + ' ' + (nav.turn < 0 ? t('turn_left') : nav.turn > 0 ? t('turn_right') : ''); if (dd.textContent !== txt) dd.textContent = txt; }
  if (ss && ss.textContent !== nav.street) ss.textContent = nav.street || '\u00a0';
}
