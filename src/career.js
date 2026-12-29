// Career state: which vehicles you own, which one you drive, free-drive mode. Saved through save.js (data.veh); credits go through wallet.js.
// FREE DRIVE (?free=1 or the menu switch, remembered): the old everything-unlocked mode for testing - every vehicle that has a model is owned,
// nothing is saved about vehicles, and you start in the jeepney.
import { data, commit, resetSave } from './save.js';
import { spend, credits } from './wallet.js';
import { VEHICLES, BY_ID } from '../data/vehicles.js';

const FREE_KEY = 'manila-free';
const qs = new URLSearchParams(location.search);
// ?newgame=1 starts a fresh career once per browser tab (wipes the save on this phone: credits, vehicles, repairs)
try { const ng = qs.get('newgame'); if (ng && sessionStorage.getItem('manila-ng') !== ng) { sessionStorage.setItem('manila-ng', ng); resetSave(); } } catch (e) { /* ignore */ }
export let free = false;
try { if (qs.has('free')) localStorage.setItem(FREE_KEY, qs.get('free') === '0' ? '0' : '1'); free = localStorage.getItem(FREE_KEY) === '1'; } catch (e) { free = qs.get('free') === '1'; }
export function setFree(on) { try { localStorage.setItem(FREE_KEY, on ? '1' : '0'); } catch (e) { /* ignore */ } location.search = on ? '?free=1' : '?free=0'; }

let freeCur = 'jeepney';
const subs = [];
export const onVehicle = fn => { subs.push(fn); };
const tell = () => { for (const f of subs) f(current()); };
export const ownedList = () => free ? VEHICLES.filter(v => !v.soon).map(v => v.id) : data.veh.owned;
export const owns = id => ownedList().includes(id);
export function current() { const id = free ? freeCur : data.veh.cur; return BY_ID[id] && !BY_ID[id].soon ? BY_ID[id] : BY_ID.tricycle; }
export function drive(id) {
  const v = BY_ID[id]; if (!v || v.soon || !owns(id)) return false;
  if (free) freeCur = id; else { data.veh.cur = id; commit(); }
  tell(); return true;
}
/** returns { ok, msgKey, vars } */
export function buyVehicle(id) {
  const v = BY_ID[id]; if (!v) return { ok: false, msgKey: 'not_enough' };
  if (v.soon) return { ok: false, msgKey: 'soon' };
  if (owns(id)) return { ok: false, msgKey: 'owned' };
  if (!spend(v.price, v.name)) return { ok: false, msgKey: 'not_enough' };
  data.veh.owned.push(id); commit(); return { ok: true, msgKey: 'bought', vars: { name: v.name } };
}
export const canAfford = id => credits() >= BY_ID[id].price;
