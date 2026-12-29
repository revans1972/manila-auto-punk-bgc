// The ONE place that touches localStorage for game progress: a single versioned JSON blob. Later an account can replace
// load()/write() with a server call and nothing else changes. (Interface prefs - control side, mini-map fold, audio mute/horn -
// stay where they are: they are about this phone, not about progress.)
import { SETTINGS } from './settings.js';

const KEY = SETTINGS.credits.saveKey, VERSION = 1;
const fresh = () => ({ v: VERSION, owed: 0, credits: SETTINGS.credits.start, owned: {}, damage: 0, best: null, times: [], garage: null, known: [], lang: 'en', vol: { master: 1, fx: 1, voice: 1 }, voice: false, veh: { owned: ['tricycle'], cur: 'tricycle' }, stats: { races: 0, fares: 0, earned: 0, spent: 0, repairs: 0, metres: 0, groupFares: 0, groupEarned: 0, bestGroup: 0 } });
let data = fresh(), timer = 0;

function read() {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) { const o = JSON.parse(raw); if (o && o.v === VERSION) { const d = Object.assign(fresh(), o, { stats: Object.assign(fresh().stats, o.stats || {}), vol: Object.assign(fresh().vol, o.vol || {}) }); if (!o.veh) d.veh = { owned: ['tricycle', 'jeepney'], cur: 'jeepney' }; return d; } }   // a save from before career mode keeps what it had: the jeepney
    // first run with this build: bring over the older separate keys (race best, garage paint)
    const d = fresh();
    try { const b = JSON.parse(localStorage.getItem(SETTINGS.race.storeKey)); if (b && b.t > 0) { d.best = b; d.times = [{ t: b.t, at: Date.now() }]; } } catch (e) {}
    try { const g = JSON.parse(localStorage.getItem(SETTINGS.garage.storeKey)); if (g) { d.garage = g; d.veh = { owned: ['tricycle', 'jeepney'], cur: 'jeepney' }; } } catch (e) {}
    return d;
  } catch (e) { return fresh(); }
}
data = read();

function write() { timer = 0; try { localStorage.setItem(KEY, JSON.stringify(data)); } catch (e) { /* private mode: play on without saving */ } }
/** call after changing anything in `data`; writes soon (and at once when the page is hidden) */
export function commit() { if (!timer) timer = setTimeout(write, 400); }
export function flush() { clearTimeout(timer); write(); }
export function resetSave() { data = Object.assign(data, fresh()); flush(); }
addEventListener('pagehide', flush); document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); });
export { data };
