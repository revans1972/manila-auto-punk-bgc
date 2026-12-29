// Earning by driving well: credits for clean distance (no damaging hit since the last payment). Race and fare income live in race.js / fares.js.
import { st } from './car.js';
import { earn } from './wallet.js';
import { data, commit } from './save.js';
import { SETTINGS } from './settings.js';
import { tr } from './i18n.js';

const C = SETTINGS.credits.clean;
let acc = 0, lastCrashes = 0, started = false;
export const clean = { get metres() { return acc; } };
export function updateEconomy(dt) {
  if (!started) { started = true; lastCrashes = st.crashes; }
  if (st.crashes !== lastCrashes) { lastCrashes = st.crashes; acc = 0; return; }          // a hit wipes the streak
  if (st.damage >= 100) return;                                                              // a wreck earns nothing
  const m = Math.abs(st.v) * dt; acc += m; data.stats.metres += m;
  if (acc >= C.metres) { acc -= C.metres; earn(C.pay, tr('why_clean')); }
}
