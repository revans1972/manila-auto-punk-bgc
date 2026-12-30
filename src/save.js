// The ONE place that touches localStorage for game progress: a single versioned JSON blob. Later an account can replace
// load()/write() with a server call and nothing else changes. (Interface prefs - control side, mini-map fold, audio mute/horn -
// stay where they are: they are about this phone, not about progress.)
import { SETTINGS } from './settings.js';
import { STRINGS } from '../data/strings.js';   // (not i18n.js: that imports this file)

const KEY = SETTINGS.credits.saveKey, VERSION = 1;
const fresh = () => ({ v: VERSION, owed: 0, credits: SETTINGS.credits.start, owned: {}, damage: 0, best: null, times: [], garage: null, known: [], lang: 'en', vol: { master: 1, fx: 1, voice: 1 }, voice: false, veh: { owned: ['tricycle'], cur: 'tricycle' }, stats: { races: 0, fares: 0, earned: 0, spent: 0, repairs: 0, metres: 0, groupFares: 0, groupEarned: 0, bestGroup: 0 } });
let data = fresh(), timer = 0;
export const saveStatus = { ok: true, note: '', loaded: 'new' };   // ok false = localStorage cannot be written (private mode / full); note = what happened to a save we did not use

// save2 (audit 29 Dec): a save can NEVER be lost by loading it. (1) every field is validated and repaired, never trusted; (2) an unreadable save is copied to KEY.corrupt and a NEWER
// save (made by a later build) to KEY.bak BEFORE anything is written, and an existing backup is never replaced; (3) a malformed save cannot stop the game booting; (4) a failed
// write shows 'Progress is not being saved'; (5) the player can copy the save as text and paste it back.
// MIGRATIONS[n] turns a version n blob into version n+1. To bump VERSION to 2: set VERSION = 2 and add `1: o => { ...change o...; return o; }` - nothing else in this file changes.
const MIGRATIONS = { 0: o => o };   // v0 (very old / no version number) had the same fields as v1
export function migrate(o, to = VERSION) { let v = Number.isFinite(o.v) ? o.v : 0; while (v < to) { const f = MIGRATIONS[v]; if (!f) break; o = f(o) || o; v++; o.v = v; } return o; }

const isObj = x => !!x && typeof x === 'object' && !Array.isArray(x);
const num = (x, def, lo, hi) => { let n = typeof x === 'string' && x.trim() !== '' ? Number(x) : x; if (typeof n !== 'number' || !Number.isFinite(n)) return def; return Math.min(hi == null ? Infinity : hi, Math.max(lo == null ? -Infinity : lo, n)); };
const strs = a => Array.isArray(a) ? [...new Set(a.filter(s => typeof s === 'string' && s && s.length < 40))] : [];
const bestOk = b => isObj(b) && Number.isFinite(b.t) && b.t > 0 ? Object.assign({}, b, { splits: Array.isArray(b.splits) ? b.splits.filter(Number.isFinite) : [] }) : null;
/** a parsed (and migrated) blob -> a complete, valid save; unknown extra keys survive */
export function repair(o) {
  const f = fresh(), d = Object.assign({}, o);
  d.v = VERSION;
  d.credits = Math.round(num(o.credits, f.credits, 0, 1e9)); d.owed = Math.round(num(o.owed, 0, 0, 1e9)); d.damage = num(o.damage, 0, 0, 100);
  d.owned = isObj(o.owned) ? o.owned : {}; d.known = strs(o.known); d.lang = o.lang === 'tl' ? 'tl' : 'en'; d.voice = o.voice === true;
  d.vol = { master: num(o.vol && o.vol.master, 1, 0, 1), fx: num(o.vol && o.vol.fx, 1, 0, 1), voice: num(o.vol && o.vol.voice, 1, 0, 1) };
  d.best = bestOk(o.best); if (o.bestWide !== undefined) d.bestWide = bestOk(o.bestWide);
  d.times = Array.isArray(o.times) ? o.times.filter(t => isObj(t) && Number.isFinite(t.t) && t.t > 0).slice(0, 20) : [];
  d.garage = isObj(o.garage) ? o.garage : null;
  if (isObj(o.raceFull)) d.raceFull = { small: num(o.raceFull.small, 0, 0), wide: num(o.raceFull.wide, 0, 0) }; else d.raceFull = { small: 0, wide: 0 };
  const ov = isObj(o.veh) ? strs(o.veh.owned) : isObj(o.veh) ? [] : ['tricycle', 'jeepney'];   // a save from before career mode keeps what it had: the jeepney
  if (!ov.includes('tricycle')) ov.unshift('tricycle');
  const cur = isObj(o.veh) ? o.veh.cur : (ov.includes('jeepney') ? 'jeepney' : 'tricycle');
  d.veh = Object.assign({}, isObj(o.veh) ? o.veh : {}, { owned: ov, cur: ov.includes(cur) ? cur : ov[0] });
  d.stats = {}; for (const k of Object.keys(f.stats)) d.stats[k] = num(o.stats && o.stats[k], 0, 0, 1e12);
  return d;
}
function keep(suffix, raw, why) {   // copy to KEY+suffix unless something is already kept there
  try { if (localStorage.getItem(KEY + suffix) == null) localStorage.setItem(KEY + suffix, raw); saveStatus.note = why; } catch (e) { saveStatus.note = why + ' (could not keep a copy)'; }
}
function read() {
  let raw = null;
  try { raw = localStorage.getItem(KEY); } catch (e) { return fresh(); }
  try {
    if (raw) {
      let o = null; try { o = JSON.parse(raw); } catch (e) { o = null; }
      if (!isObj(o)) { keep('.corrupt', raw, 'unreadable save kept'); return fresh(); }
      if (Number.isFinite(o.v) && o.v > VERSION) { keep('.bak', raw, 'save from a newer version kept'); return fresh(); }
      saveStatus.loaded = 'save';
      return repair(migrate(o));
    }
    // first run with this build: bring over the older separate keys (race best, garage paint)
    const d = fresh();
    try { const b = JSON.parse(localStorage.getItem(SETTINGS.race.storeKey)); if (b && b.t > 0) { d.best = b; d.times = [{ t: b.t, at: Date.now() }]; } } catch (e) {}
    try { const g = JSON.parse(localStorage.getItem(SETTINGS.garage.storeKey)); if (g) { d.garage = g; d.veh = { owned: ['tricycle', 'jeepney'], cur: 'jeepney' }; } } catch (e) {}
    return d;
  } catch (e) { if (raw) keep('.corrupt', raw, 'unreadable save kept'); return fresh(); }   // whatever went wrong, the game still starts
}
data = read();

let noteEl = null;
function showNotice(on) {
  try {
    if (!on) { if (noteEl) noteEl.style.display = 'none'; return; }
    if (!document.body) return;
    if (!noteEl) { noteEl = document.createElement('div'); noteEl.id = 'savewarn'; const L = STRINGS[data.lang] || STRINGS.en, w = L.save_warn; noteEl.textContent = w && !/^TODO-JEN/.test(w) ? w : STRINGS.en.save_warn; noteEl.style.cssText = 'position:fixed;left:50%;bottom:calc(env(safe-area-inset-bottom,0px) + 4px);transform:translateX(-50%);z-index:95;background:#7a1010e6;color:#fff;font:700 11px/1.2 sans-serif;padding:4px 10px;border-radius:8px;pointer-events:none;white-space:nowrap'; document.body.appendChild(noteEl); }
    noteEl.style.display = 'block';
  } catch (e) { /* ignore */ }
}
function write() { timer = 0; try { localStorage.setItem(KEY, JSON.stringify(data)); if (!saveStatus.ok) { saveStatus.ok = true; showNotice(false); } } catch (e) { saveStatus.ok = false; showNotice(true); } }
if (saveStatus.loaded === 'new' && (() => { try { localStorage.setItem(KEY + '.probe', '1'); localStorage.removeItem(KEY + '.probe'); return false; } catch (e) { return true; } })()) { saveStatus.ok = false; addEventListener('DOMContentLoaded', () => showNotice(true)); setTimeout(() => showNotice(true), 1500); }
/** call after changing anything in `data`; writes soon (and at once when the page is hidden) */
export function commit() { if (!timer) timer = setTimeout(write, 400); }
export function flush() { clearTimeout(timer); write(); }
export function resetSave() { data = Object.assign(data, fresh()); flush(); }
/** the whole save as one line of text (MENU: Copy my save) */
export function exportSave() { flush(); try { return 'MANILA-SAVE:' + btoa(unescape(encodeURIComponent(JSON.stringify(data)))); } catch (e) { return ''; } }
/** MENU: Paste a save. Accepts the text from exportSave (or the raw JSON). Returns true when the game now uses it; the old save is kept as KEY.bak first. */
export function importSave(text) {
  try {
    let t = String(text || '').trim(); if (t.startsWith('MANILA-SAVE:')) t = decodeURIComponent(escape(atob(t.slice(12).trim())));
    const o = JSON.parse(t); if (!isObj(o) || (Number.isFinite(o.v) && o.v > VERSION)) return false;
    const d = repair(migrate(o)); try { const cur = localStorage.getItem(KEY); if (cur) localStorage.setItem(KEY + '.bak', cur); } catch (e) { /* ignore */ }
    for (const k of Object.keys(data)) delete data[k]; Object.assign(data, d); flush(); return saveStatus.ok;
  } catch (e) { return false; }
}
addEventListener('pagehide', flush); document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); });
export { data };
