// Credits: the only place the number of credits changes (earn / spend / buy). Saved through save.js.
import { data, commit } from './save.js';
import { SHOP } from '../data/shop.js';
import { tr } from './i18n.js';
import { SETTINGS } from './settings.js';

const subs = [];
export const onWallet = fn => { subs.push(fn); fn({ credits: data.credits, delta: 0, why: '' }); };
const tell = (delta, why, cut = 0) => { for (const f of subs) f({ credits: data.credits, delta, why, owed: data.owed || 0, cut }); };
export const notifyWallet = () => tell(0, '');

export const credits = () => data.credits;
export function earn(n, why = '') { n = Math.round(n); if (n <= 0) return 0; data.credits += n; data.stats.earned += n; commit(); tell(n, why); return n; }
/** a fare: while the garage is owed (a tow + repair the player could not pay in full, tow.js) HALF of every fare goes to the garage until it is paid */
export function earnFare(n, why = '') {
  n = Math.round(n); const owed = data.owed || 0, cut = owed > 0 ? Math.min(owed, Math.ceil(n * SETTINGS.tow.owedShare)) : 0;
  if (cut > 0) { data.owed = owed - cut; commit(); }
  const got = earn(n - cut, why); fareCut = cut; if (cut > 0) tell(0, '', cut); return got;
}
export let fareCut = 0;
/** returns true and takes the credits, or false (nothing changes) */
export function spend(n, why = '') { n = Math.round(n); if (n < 0 || data.credits < n) return false; data.credits -= n; data.stats.spent += n; commit(); tell(-n, why); return true; }
export const owns = id => !!data.owned[id];
export function buy(id) {
  const it = SHOP.find(s => s.id === id); if (!it) return { ok: false, msg: tr('no_item') };
  if (owns(id)) return { ok: false, msg: tr('already_fitted') };
  if (!spend(it.price, it.name)) return { ok: false, msg: tr('not_enough') };
  data.owned[id] = 1; commit(); for (const f of fxSubs) f(effects()); return { ok: true, msg: tr('fitted', { name: it.name }) };
}
const fxSubs = []; export const onEffects = fn => { fxSubs.push(fn); fn(effects()); };
/** every fitted upgrade folded into one object of multipliers / flags (1 = no change) */
export function effects() {
  const e = { accel: 1, vmax: 1, brake: 1, turn: 1, grip: 1, volume: 1, horns: false, glow: false };
  for (const it of SHOP) if (owns(it.id)) for (const k in it.effect) { if (typeof it.effect[k] === 'boolean') e[k] = e[k] || it.effect[k]; else e[k] *= it.effect[k]; }
  return e;
}
