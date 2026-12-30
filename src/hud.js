// Phone HUD: layout from the real visible area, one menu, full screen, start overlay, self-tests.
// Driving controls live in the bottom corners only. The swap button is top-left; everything else is behind the one MENU button (top-right):
// MAP / RACE / GARAGE / SOUND / EXIT / FULL SCREEN / quality readout. The round mini-map is a small disc in the top-right corner under MENU
// (never on the road); tap it to fold it to a small chip, tap the chip to bring it back (remembered).
// Self-tests (used by check/check.py): window.__hudOverlaps(), __hudSmall(), __hudCovered().
import { resetSave, data as saveData, commit as saveCommit, exportSave, importSave } from './save.js';
import { setVoice, navPrefs, onVoiceReady } from './nav.js';
import { applyVolume } from './audio.js';
import { free, setFree } from './career.js';
import { setArrows, ride } from './rides.js';
import { t, getLang, setLang, translateDom } from './i18n.js';
import { Q } from './quality.js';   // look1: graphics tier button
const d = document, $ = id => d.getElementById(id);
const FS_MSG = t('fs_msg');

const CSS = `
:root{--u:46px;--gap:8px;--L:max(8px,env(safe-area-inset-left,0px));--R:max(8px,env(safe-area-inset-right,0px));--B:calc(env(safe-area-inset-bottom,0px) + 8px);--T:max(8px,env(safe-area-inset-top,0px));--PB:var(--B)}
body.port{--PB:calc(var(--B) + 8px)}
body #hud{display:none!important}
body .pad{bottom:var(--PB)!important;opacity:.8}
body #dpad{left:var(--L);width:calc(var(--u)*2 + var(--gap));height:var(--u)}
body #dpad div{width:var(--u);height:var(--u);line-height:calc(var(--u) - 4px)}
body #btns{right:var(--R);width:calc(var(--u)*2.35 + var(--gap));height:calc(var(--u)*2.35 + var(--gap))}
body #gasb{right:0;bottom:0;width:calc(var(--u)*1.35);height:calc(var(--u)*1.35);line-height:calc(var(--u)*1.35 - 4px);font-size:calc(var(--u)*.3)}
body #brkb{right:calc(var(--u)*1.35 + var(--gap));bottom:0;width:var(--u);height:var(--u);line-height:calc(var(--u) - 4px);font-size:calc(var(--u)*.215)}
body #boostb{right:calc(var(--u)*.175);bottom:calc(var(--u)*1.35 + var(--gap));width:var(--u);height:var(--u);line-height:calc(var(--u) - 4px);font-size:calc(var(--u)*.2)}
body #hornb{right:calc(var(--R) + var(--u)*1.35 + var(--gap));bottom:calc(var(--PB) + var(--u)*1.35 + var(--gap))!important;width:var(--u);height:var(--u);font:800 calc(var(--u)*.24)/calc(var(--u) - 4px) sans-serif;opacity:.85}
body.swapped #dpad{left:auto;right:var(--R)}
body.swapped #btns{right:auto;left:var(--L)}
body.swapped #gasb{right:auto;left:0}
body.swapped #brkb{right:auto;left:calc(var(--u)*1.35 + var(--gap))}
body.swapped #boostb{right:auto;left:calc(var(--u)*.175)}
body.swapped #hornb{right:auto;left:calc(var(--L) + var(--u)*1.35 + var(--gap))}
body #swapb{top:var(--T);left:var(--L);width:44px;height:44px;line-height:40px;font-size:22px}
body #raceb{top:var(--T);left:calc(var(--L) + 50px);min-width:52px;max-width:56px;padding:0 2px;overflow:hidden;white-space:nowrap;height:44px;line-height:40px;font-size:12px}   /* fix1: RACE one tap, top-left beside swap */
body #wallet{left:calc(var(--L) + 108px);max-width:min(172px,calc(100vw - 290px))}
body.land #racehud{top:var(--T);left:calc(var(--L) + 292px)}
body #dmg{top:calc(var(--T) + 50px);left:var(--L);width:96px}
body #racehud{top:calc(var(--T) + 82px);left:var(--L)}
body #mini{left:auto!important;right:var(--R);bottom:auto!important;top:calc(var(--T) + 50px);margin-left:0!important;transform:none!important;pointer-events:auto!important;touch-action:manipulation;z-index:12}
body.land #mini{width:64px!important;height:64px!important}
body #minilab{left:auto!important;right:var(--R);bottom:auto!important;top:calc(var(--T) + 50px + 66px);margin-left:0!important;width:64px;z-index:12;font-size:8px}
body.port #mini{width:76px!important;height:76px!important}body.port #minilab{top:calc(var(--T) + 50px + 78px);width:76px}
body.minioff #mini,body.minioff #minilab{display:none!important}
#minitog{position:fixed;right:var(--R);top:calc(var(--T) + 50px);width:44px;height:44px;box-sizing:border-box;display:none;background:#0008;border:2px solid #8f6bff;border-radius:50%;color:#e6dcff;text-align:center;font:700 11px/40px sans-serif;user-select:none;-webkit-user-select:none;touch-action:manipulation;z-index:12}body.minioff #minitog{display:block}
body #speed{top:var(--T);right:calc(var(--R) + 100px);font-size:13px}
body #clock{top:calc(var(--T) + 24px);right:calc(var(--R) + 100px);font-size:11px}
body #hornlab{top:var(--T)}
body #menub,body #fsb{position:fixed;top:var(--T);width:44px;height:44px;box-sizing:border-box;background:#0008;border:2px solid #0ff8;border-radius:10px;color:#bff;text-align:center;line-height:40px;font-size:22px;user-select:none;-webkit-user-select:none;touch-action:manipulation;z-index:38}
body #menub{right:var(--R)}body #fsb{right:calc(var(--R) + 50px);font-size:20px}
body #menub.open{background:#0ff4;border-color:#fff}
#hudbd{position:fixed;inset:0;z-index:36;display:none;background:#0006;touch-action:none}
#hudmenu{position:fixed;z-index:40;display:none;top:calc(var(--T) + 50px);right:var(--R);width:min(300px,calc(100vw - 16px));box-sizing:border-box;max-height:calc(var(--vh,100vh) - var(--T) - 58px);overflow-y:auto;-webkit-overflow-scrolling:touch;background:#0b0818f2;border:2px solid #2fe6ff;border-radius:14px;padding:8px;color:#e8f6ff;font:12px/1.3 sans-serif;grid-template-columns:1fr 1fr;gap:8px}
#hudmenu.on,#hudbd.on{display:grid}
body.land #hudmenu{width:min(660px,calc(var(--vw,100vw) - 16px));grid-template-columns:repeat(6,1fr)}body.land #hudstat{grid-column:1/7}body.land #hudmenu .fs2{grid-column:auto}body.land #hudmenu .wide{grid-column:auto}#hudbd.on{display:block}
#hudmenu .mb,#hudmenu #mapbtn,#hudmenu #garb,#hudmenu #sndb,#hudmenu #exitb{position:static!important;display:block;box-sizing:border-box;min-width:0;width:auto!important;height:46px!important;margin:0;padding:0 8px;border-radius:10px;text-align:center;line-height:42px!important;font:800 13px/42px sans-serif!important;user-select:none;-webkit-user-select:none;touch-action:manipulation;opacity:1!important;transform:none!important;bottom:auto!important}
#hudmenu #aboutm{grid-column:1/-1;font-size:9px;line-height:1.25;color:#9aa;padding:2px 6px;white-space:normal}#hudmenu #aboutm a{color:#b8b0d8}#hudmenu .mb{white-space:nowrap;overflow:hidden;background:#7a5cff33;border:2px solid #7a5cff;color:#e6dcff}
#hudmenu .wide{grid-column:1/3}
#hudmenu #againb{background:#ff4d3d33;border-color:#ff4d3d;color:#ffd6d0}
#hudmenu #voiceb{background:#19f0c833;border-color:#19f0c8;color:#d6fff6}
#volp{grid-column:1/-1;display:grid;grid-template-columns:1fr;gap:1px}#volp b{font:800 11px sans-serif;color:#9ff;letter-spacing:1px}#volp label{display:grid;grid-template-columns:104px 1fr 36px;align-items:center;gap:6px;font:700 11px sans-serif;color:#e8f6ff}#volp input{width:100%;height:28px;accent-color:#2fe6ff;margin:0}#volp em{font-style:normal;text-align:right;color:#bff}
body.land #volp{grid-column:1/7;grid-template-columns:repeat(3,1fr);column-gap:10px;row-gap:0}body.land #volp b{grid-column:1/4}body.land #volp label{grid-template-columns:1fr 34px;grid-template-rows:14px 26px}body.land #volp label span{grid-column:1/3}body.land #volp label input{grid-column:1}body.land #hudstat{column-count:2;column-gap:14px;padding:4px 8px}@media (max-height:360px){body.land #hudstat{display:none}}
#hudstat{grid-column:1/3;font:11px/1.45 ui-monospace,Consolas,monospace;color:#bfe;background:#ffffff10;border-radius:8px;padding:6px 8px;white-space:pre-wrap;user-select:text;-webkit-user-select:text}
#startov{position:fixed;inset:0;z-index:100;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;background:radial-gradient(ellipse at 50% 60%,#3a0f55ee,#07040ff2);color:#e8f6ff;font-family:sans-serif;text-align:center;padding:8px;box-sizing:border-box}
#startov h1{margin:0;font:900 clamp(20px,6vh,34px)/1.1 sans-serif;letter-spacing:2px;color:#fff;text-shadow:0 0 14px #ff3df2}
#startov p{margin:0;font:13px sans-serif;color:#bfe}
#startov .row{display:flex;gap:12px;flex-wrap:wrap;justify-content:center}
#startov .sb{min-width:160px;height:56px;box-sizing:border-box;border-radius:14px;font:900 17px/52px sans-serif;letter-spacing:1px;touch-action:manipulation;user-select:none;-webkit-user-select:none}
#startov #sfs{background:#00e5ff33;border:2px solid #00e5ff;color:#fff;box-shadow:0 0 18px #00e5ff77}
#startov #spl{background:#ff3df233;border:2px solid #ff3df2;color:#ffd6fb}
#fsmsg{min-height:16px;font:700 12px sans-serif;color:#ffd34d}
#fstoast{position:fixed;left:50%;top:calc(var(--T) + 54px);transform:translateX(-50%);z-index:50;display:none;background:#000c;border:1px solid #ffd34d;border-radius:12px;padding:6px 12px;font:700 12px sans-serif;color:#ffd34d;max-width:80vw;text-align:center;pointer-events:none}
`;

function injectCss() { const s = d.createElement('style'); s.id = 'hudcss'; s.textContent = CSS; d.head.appendChild(s); }

/** size every control from the REAL visible area (visualViewport), never a fixed size */
function fit() {
  const vv = window.visualViewport, w = Math.round(vv ? vv.width : innerWidth), h = Math.round(vv ? vv.height : innerHeight);
  const u = Math.max(46, Math.min(58, Math.round(Math.min(w, h) * 0.125)));
  const st = d.documentElement.style; st.setProperty('--u', u + 'px'); st.setProperty('--vh', h + 'px'); st.setProperty('--vw', w + 'px');
  const land = w > h * 1.1; d.body.classList.toggle('land', land); d.body.classList.toggle('port', !land);
}

const fsEl = () => d.fullscreenElement || d.webkitFullscreenElement || null;
const canFs = () => !!(d.documentElement.requestFullscreen || d.documentElement.webkitRequestFullscreen);
let toastT = 0;
function toast(msg) { const t = $('fstoast'); t.textContent = msg; t.style.display = 'block'; clearTimeout(toastT); toastT = setTimeout(() => { t.style.display = 'none'; }, 4200); }

/** returns a promise resolving true when full screen is on */
async function goFullscreen() {
  const e = d.documentElement; let ok = false;
  try {
    if (e.requestFullscreen) { await e.requestFullscreen({ navigationUI: 'hide' }); ok = true; }
    else if (e.webkitRequestFullscreen) { e.webkitRequestFullscreen(); await new Promise(r => setTimeout(r, 400)); ok = !!fsEl(); }
  } catch (x) { ok = false; }
  if (ok) { try { if (screen.orientation && screen.orientation.lock) await screen.orientation.lock('landscape'); } catch (x) { /* not allowed here: fine */ } }
  return ok && !!fsEl();
}
function leaveFullscreen() { try { (d.exitFullscreen || d.webkitExitFullscreen).call(d); } catch (x) { /* ignore */ } }
async function toggleFullscreen() {
  if (fsEl()) { leaveFullscreen(); return; }
  const ok = await goFullscreen(); if (!ok) toast(FS_MSG);
  return ok;
}
function fsUi() {
  const on = !!fsEl(); const b = $('fsb'); if (b) { b.textContent = on ? '\u2715' : '\u26F6'; b.title = on ? t('fs_leave') : t('fs_enter'); }
  const m = $('fsmenu'); if (m) m.textContent = on ? t('fs_exit_menu') : t('menu_full');
  setTimeout(fit, 100); setTimeout(fit, 400);
}

// ---------- tap helper: one tap = one action, even with both touch and mouse events ----------
function tap(el, fn) { let t = 0; el.addEventListener('pointerdown', e => { e.preventDefault(); e.stopPropagation(); const n = Date.now(); if (n - t < 250) return; t = n; fn(e); }); }

// ---------- menu ----------
let menuOpen = false;
function setMenu(on) {
  menuOpen = on; $('hudmenu').classList.toggle('on', on); $('hudbd').classList.toggle('on', on); $('menub').classList.toggle('open', on); if (on) fitMenu();
  if (on) { const k = window.__game && window.__game.keys; if (k) for (const n in k) k[n] = false; refreshStats(true); }
}
const stats = { fps: 0, frames: 0, t0: performance.now(), text: '' };
function fpsLoop(now) { stats.frames++; const el = now - stats.t0; if (el >= 3000) { stats.fps = stats.frames * 1000 / el; stats.frames = 0; stats.t0 = now; if (menuOpen) refreshStats(); } requestAnimationFrame(fpsLoop); }
function statText() {
  const g = window.__game || {}, r = g.renderer && g.renderer.info ? g.renderer.info.render : null, vv = window.visualViewport;
  const f = n => n == null ? '?' : n >= 1000 ? (n / 1000).toFixed(0) + 'k' : String(n);
  return [`FPS ${stats.fps ? stats.fps.toFixed(1) : '...'} (3 s avg)   quality ${g.quality || '?'}`, `draw calls ${r ? r.calls : '?'}   triangles ${r ? f(r.triangles) : '?'}`,
    `pixel ratio ${(devicePixelRatio || 1).toFixed(2)}   screen ${screen.width}x${screen.height}`, `visible ${Math.round(vv ? vv.width : innerWidth)}x${Math.round(vv ? vv.height : innerHeight)} css px`,
    `build ${g.build || '?'}${fsEl() ? '   fullscreen' : ''}`].join('\n');
}
function refreshStats() { stats.text = statText(); const s = $('hudstat'); if (s) s.textContent = stats.text; }
async function copyStats() {
  refreshStats(); const txt = 'Manila ' + stats.text.replace(/\n/g, ' | ');
  let ok = false; try { await navigator.clipboard.writeText(txt); ok = true; } catch (x) { /* fall back */ }
  if (!ok) { try { const ta = d.createElement('textarea'); ta.value = txt; ta.style.cssText = 'position:fixed;left:-999px;top:0'; d.body.appendChild(ta); ta.select(); ok = d.execCommand('copy'); ta.remove(); } catch (x) { ok = false; } }
  const b = $('statcopy'); b.textContent = ok ? t('copied') : t('copy_failed'); setTimeout(() => { b.textContent = t('menu_copy'); }, 1500);
}

function fitMenu() { for (const e of d.querySelectorAll('#hudmenu .mb,#hudmenu #mapbtn,#hudmenu #garb,#hudmenu #sndb,#hudmenu #exitb')) { e.style.removeProperty('font-size'); let f = 13; while (f > 8 && e.scrollWidth > e.clientWidth + 1) { f -= 1; e.style.setProperty('font-size', f + 'px', 'important'); } } }   // Tagalog words are longer: shrink a label until it fits its button
function build() {
  translateDom();   // the static words in index.html (EXIT, RACE, GAS, BRAKE, BOOST, DAMAGE...) come from data/strings.js
  const mk = (tag, id, txt, parent, cls) => { const e = d.createElement(tag); if (id) e.id = id; if (txt != null) e.textContent = txt; if (cls) e.className = cls; (parent || d.body).appendChild(e); return e; };
  mk('div', 'fstoast');
  mk('div', 'fsb', '\u26F6'); mk('div', 'menub', '\u2630');
  const bd = mk('div', 'hudbd'), menu = mk('div', 'hudmenu');
  for (const id of ['mapbtn', 'garb', 'sndb', 'exitb']) { const e = $(id); if (e) menu.appendChild(e); }   // fix1: RACE stays outside the menu, top-left beside the swap button (one tap)
  // mini-map fold: tap the disc -> chip; tap the chip -> disc
  const tg = mk('div', 'minitog', t('menu_map')); let off = false; try { off = localStorage.getItem('minioff') === '1'; } catch (x) { /* ignore */ }
  const setMini = v => { d.body.classList.toggle('minioff', v); try { localStorage.setItem('minioff', v ? '1' : '0'); } catch (x) { /* ignore */ } }; setMini(off);
  tap(tg, () => setMini(false)); const mn = $('mini'); if (mn) tap(mn, () => setMini(true));
  const fr = mk('div', 'freeb', free ? t('menu_career') : t('menu_free'), menu, 'mb'), ar = mk('div', 'arrowb', t('menu_arrows') + (ride.arrows ? ' ' + t('on') : ' ' + t('off')), menu, 'mb'), lg = mk('div', 'langb', t('menu_wika'), menu, 'mb');
  tap(fr, () => setFree(!free)); tap(ar, () => { setArrows(!ride.arrows); ar.textContent = t('menu_arrows') + (ride.arrows ? ' ' + t('on') : ' ' + t('off')); }); tap(lg, () => { setLang(getLang() === 'en' ? 'tl' : 'en'); location.reload(); });
  const gg = mk('div', 'gogarb', t('auto_go'), menu, 'mb'); tap(gg, () => { window.__game.auto.menu(); setMenu(false); });
  const us = mk('div', 'unstickm', t('unstick'), menu, 'mb'); tap(us, () => { window.__game.unstick.run(); setMenu(false); });   // save2: free UNSTICK, always there
  const sc = mk('div', 'savecopy', t('save_copy'), menu, 'mb'), sp = mk('div', 'savepaste', t('save_paste'), menu, 'mb');   // save2: the save as a line of text, out and back in
  tap(sc, async () => { const txt = exportSave(); let ok = false; try { await navigator.clipboard.writeText(txt); ok = true; } catch (x) { /* fall back */ } if (!ok) { try { const ta = d.createElement('textarea'); ta.value = txt; ta.style.cssText = 'position:fixed;left:-999px;top:0'; d.body.appendChild(ta); ta.select(); ok = d.execCommand('copy'); ta.remove(); } catch (x) { /* ignore */ } } if (!ok) { window.prompt(t('save_copy_failed'), txt); ok = true; } sc.textContent = t('save_copied'); setTimeout(() => { sc.textContent = t('save_copy'); }, 1500); });
  tap(sp, () => { const txt = window.prompt(t('save_prompt'), ''); if (txt == null || !txt.trim()) return; if (importSave(txt)) { sp.textContent = t('save_loaded'); setTimeout(() => location.reload(), 600); } else { sp.textContent = t('save_bad'); setTimeout(() => { sp.textContent = t('save_paste'); }, 2000); } });
  // VOICE (spoken directions, default OFF; hidden when the browser has no speech voices) + VOLUME sliders (MASTER, ENGINE + EFFECTS, VOICE), all saved in save.js
  const vb = mk('div', 'voiceb', '', menu, 'mb'); const vlab = () => { vb.textContent = t('menu_voice') + ' ' + (navPrefs.voice ? t('on') : t('off')); }; vlab(); tap(vb, () => { setVoice(!navPrefs.voice); vlab(); });
  const vp = mk('div', 'volp', '', menu); vp.innerHTML = '<b>' + t('menu_vol') + '</b>';
  const row = (k, lab) => { const r = d.createElement('label'); r.innerHTML = '<span>' + lab + '</span><input type="range" min="0" max="100" step="5"><em></em>'; const inp = r.querySelector('input'), em = r.querySelector('em'); inp.value = Math.round(saveData.vol[k] * 100); em.textContent = inp.value + '%';
    inp.addEventListener('input', () => { saveData.vol[k] = inp.value / 100; em.textContent = inp.value + '%'; saveCommit(); applyVolume(); }); for (const ev of ['pointerdown', 'touchstart', 'mousedown']) inp.addEventListener(ev, e => e.stopPropagation()); vp.appendChild(r); return r; };
  row('master', t('vol_master')); row('fx', t('vol_fx')); vp.voiceRow = row('voice', t('vol_voice'));
  onVoiceReady(ok => { vb.style.display = ok ? '' : 'none'; vp.voiceRow.style.display = ok ? '' : 'none'; });
  const rr = mk('div', 'racerb', t('menu_race_route'), menu, 'mb'); tap(rr, () => { window.__game.map.setDestination(window.__game.race.gate.x, window.__game.race.gate.y, 'race'); setMenu(false); });
  const sa = mk('div', 'againb', t('menu_again'), menu, 'mb'); let saT = 0; tap(sa, () => { if (!saT) { sa.textContent = t('menu_again_sure'); saT = setTimeout(() => { saT = 0; sa.textContent = t('menu_again'); }, 3500); } else { clearTimeout(saT); try { sessionStorage.removeItem('manila-ng'); } catch (x) { /* ignore */ } resetSave(); location.reload(); } });
  const gq = mk('div', 'gfxb', t(Q.level === 'ultra' ? 'menu_gfx_high' : 'menu_gfx_phone'), menu, 'mb');   // look1: two graphics tiers; the choice is kept on the phone and the page reloads to rebuild the heavy parts
  tap(gq, () => { try { localStorage.setItem('manila-gfx', Q.level === 'ultra' ? 'phone' : 'high'); } catch (x) { /* ignore */ } gq.textContent = t('menu_gfx_wait'); setTimeout(() => location.reload(), 120); });
  const fm = mk('div', 'fsmenu', t('menu_full'), menu, 'mb fs2'); const cp = mk('div', 'statcopy', t('menu_copy'), menu, 'mb');
  const ab = mk('div', 'aboutm', '', menu); ab.innerHTML = '<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">' + t('menu_about_osm') + '</a><br>' + t('menu_about_more');   // perf2: credits in the menu (ODbL link, terrain, three.js)
  mk('div', 'hudstat', '', menu); // readout after its copy button
  cp.classList.add('wide');
  tap($('menub'), () => setMenu(!menuOpen)); tap(bd, () => setMenu(false)); tap($('fsb'), () => toggleFullscreen()); tap(fm, async () => { const ok = await toggleFullscreen(); if (ok) setMenu(false); }); tap(cp, copyStats);
  // choosing GARAGE / EXIT closes the menu (capture phase: those buttons stop propagation themselves)
  for (const id of ['mapbtn', 'garb', 'exitb']) { const e = $(id); if (e) e.addEventListener('pointerdown', () => setTimeout(() => setMenu(false), 0), true); }
  addEventListener('keydown', e => { if (e.key === 'Escape' && menuOpen) setMenu(false); });
  // robot2: the RACE button says RESTART / KARERA during and after a race: shrink the type until it fits its 56 px, so it never runs into the wallet beside it
  const rb = $('raceb'); if (rb) { const fitRace = () => { rb.style.removeProperty('font-size'); let f = 12; while (f > 8 && rb.scrollWidth > rb.clientWidth + 1) { f -= 1; rb.style.setProperty('font-size', f + 'px', 'important'); } }; new MutationObserver(fitRace).observe(rb, { childList: true, characterData: true, subtree: true }); fitRace(); }
}

// ---------- start overlay ----------
function startOverlay() {
  const q = new URLSearchParams(location.search), standalone = matchMedia('(display-mode: fullscreen)').matches || matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  if (q.get('start') !== '1' && (navigator.webdriver || standalone || q.get('start') === '0')) return;
  const o = d.createElement('div'); o.id = 'startov';
  o.innerHTML = '<h1>MANILA AUTO PUNK</h1><p>' + t('start_sub') + '</p><div class="row"><div class="sb" id="sfs">' + t('menu_full') + '</div><div class="sb" id="spl">' + t('start_play') + '</div></div><div id="fsmsg"></div>';
  d.body.appendChild(o);
  const close = () => { o.remove(); };
  tap($('spl'), close);
  tap($('sfs'), async () => {
    const ok = await goFullscreen();
    if (ok) { close(); return; }
    $('fsmsg').textContent = FS_MSG; setTimeout(close, 4000);
  });
  if (!canFs()) $('fsmsg').textContent = FS_MSG;
}

// ---------- self-tests ----------
const GROUPS = ['navhud', 'phone', 'gogar', 'swapb', 'raceb', 'dmg', 'racehud', 'speed', 'clock', 'menub', 'fsb', 'minitog', 'minilab', 'left', 'right', 'gasb', 'brkb', 'boostb', 'hornb', 'mini', 'credit', 'hornlab', 'turnhint', 'wallet', 'gobanner'];
const CONTROLS = ['swapb', 'raceb', 'minitog', 'menub', 'fsb', 'left', 'right', 'gasb', 'brkb', 'boostb', 'hornb'];
const MENU_ITEMS = ['mapbtn', 'garb', 'gogarb', 'sndb', 'exitb', 'freeb', 'arrowb', 'langb', 'againb', 'racerb', 'voiceb', 'volp', 'fsmenu', 'statcopy', 'hudstat'];
function visibleRect(id) {
  const e = $(id); if (!e) return null; const cs = getComputedStyle(e);
  if (cs.display === 'none' || cs.visibility === 'hidden' || +cs.opacity < 0.05) return null;
  const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 ? r : null;
}
/** overlapping pairs among everything visible (menu open: only the menu items and the menu button) */
window.__hudOverlaps = function () {
  const ids = (menuOpen ? ['menub', 'fsb'].concat(MENU_ITEMS) : GROUPS), rs = [];
  for (const id of ids) { const r = visibleRect(id); if (r) rs.push([id, r]); }
  const out = [];
  for (let i = 0; i < rs.length; i++) for (let j = i + 1; j < rs.length; j++) {
    const a = rs[i][1], b = rs[j][1], w = Math.min(a.right, b.right) - Math.max(a.left, b.left), h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
    if (w > 1 && h > 1) out.push([rs[i][0], rs[j][0]]);
  }
  const W = innerWidth, H = innerHeight;
  for (const [id, r] of rs) if (r.left < -1 || r.top < -1 || r.right > W + 1 || r.bottom > H + 1) out.push(['offscreen', id]);
  return out;
};
/** touch controls smaller than 44 css px */
window.__hudSmall = function () {
  const out = []; for (const id of (menuOpen ? ['menub', 'fsb', 'mapbtn', 'garb', 'sndb', 'exitb', 'freeb', 'arrowb', 'langb', 'againb', 'voiceb', 'volp', 'fsmenu', 'statcopy'] : CONTROLS)) { const r = visibleRect(id); if (r && Math.min(r.width, r.height) < 43.5) out.push([id, Math.round(r.width), Math.round(r.height)]); }
  return out;
};
/** controls whose centre is covered by something else (a thumb would hit the wrong thing) */
window.__hudCovered = function () {
  const out = []; for (const id of (menuOpen ? ['menub', 'mapbtn', 'garb', 'sndb', 'exitb', 'freeb', 'arrowb', 'langb', 'againb', 'voiceb', 'volp', 'fsmenu', 'statcopy'] : CONTROLS)) { const r = visibleRect(id), e = $(id); if (!r) continue;
    const t = d.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); if (!t || !(t === e || e.contains(t))) out.push([id, t ? (t.id || t.tagName) : null]); }
  return out;
};
window.__hudMenu = setMenu;

injectCss(); build(); fit(); fsUi();
addEventListener('resize', fit); addEventListener('orientationchange', () => { setTimeout(fit, 150); setTimeout(fit, 500); });
if (window.visualViewport) visualViewport.addEventListener('resize', fit);
d.addEventListener('fullscreenchange', fsUi); d.addEventListener('webkitfullscreenchange', fsUi);
requestAnimationFrame(fpsLoop); startOverlay();
