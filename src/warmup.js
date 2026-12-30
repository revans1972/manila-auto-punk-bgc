// perf2: compile every shader program behind the loading screen, so nothing compiles (a 50-350 ms freeze) while driving.
// Measured on 30 Dec 2026: a 60-s drive compiled 1-4 new programs mid-drive (a traffic jeepney / car / tricycle model coming into view for the first time,
// the rain + wet-road mirror pass, the night headlight pools), each one a hitch of 50-400 ms; a 10-minute drive saw 31 at once.
//   1. one of every traffic vehicle kind (near + far model, light + medium), two people, kept hidden in the scene for good (a program is freed when its last
//      material goes, so they must stay alive);
//   2. renderer.compileAsync(scene, camera): the browser compiles them in parallel, the page does not freeze;
//   3. four short frames in the real loop under night+rain, day+rain, night dry, day dry (the rain drops, the wet-road mirror pass with its clipping plane,
//      the pools, the streaks and the shadow variants each draw once), then the clock and the weather go back to what they were.
// The loading cover (#loading, no text: it is a spinner) hides all of that and the quality auto-test waits (Q.hold) so a slow compile is not read as a slow phone.
import * as T from '../vendor/three.module.min.js';
import { Q } from './quality.js';
import { dbg as postDbg } from './post.js';
import { weather } from './weather.js';
import { setHour, state as dayState } from './daycycle.js';
import { makeJeepney, makeTricycle, makeCar, JEEPNEYS, TRICYCLES, CARS } from './vehicles.js';
import { makeFarCar, makeFarJeepney, makeFarTricycle } from './trafficmodels.js';
import { makePassenger } from './people.js';
import { SETTINGS } from './settings.js';

const frames = n => new Promise(res => { const f = () => (--n <= 0 ? res() : requestAnimationFrame(f)); requestAnimationFrame(f); });
export const warm = { done: false, ms: 0, compileMs: 0, programs: 0, held: [] };

function makeWarmGroup() {
  const g = new T.Group(); g.name = 'warm-models'; g.position.set(0, -300, 0);   // far under the map: drawn once for the compile, never seen
  const add = o => { if (o) { g.add(o); warm.held.push(o); } };
  try {
    const VS = SETTINGS.vehicleScale || 1;
    for (const k of [0, 1, 2]) { const o = JEEPNEYS[k % JEEPNEYS.length], n = makeJeepney(o, true), u = n.userData; add(n); add(makeFarJeepney(o, u.length, u.width, u.height)); }
    for (const k of [0, 1]) { const o = TRICYCLES[k % TRICYCLES.length], n = makeTricycle(o, true), u = n.userData; add(n); add(makeFarTricycle(o, u.length, u.width, u.height)); }
    for (let k = 0; k < 3; k++) { const m = makeCar(CARS[k], !Q.cfg.fullCars), u = m.userData; add(m); add(makeFarCar(u.length, u.width, u.height)); }
    if (Q.cfg.fullCars) { add(makeJeepney(JEEPNEYS[0], false, 'med', true)); add(makeTricycle(TRICYCLES[0], false, 'med', true)); }
    for (const [m, lod] of [[0, 'near'], [1, 'far']]) { const p = makePassenger(m, 'wave', lod); add(p.root); }
  } catch (e) { console.warn('[warmup] model set incomplete:', e && e.message); }
  return g;
}

export async function warmUp(renderer, scene, camera) {
  const t0 = performance.now(), cover = document.getElementById('loading');
  if (new URLSearchParams(location.search).has('nowarm')) { if (cover) cover.remove(); warm.done = true; return warm; }
  Q.hold = true;
  const group = makeWarmGroup(); scene.add(group);
  group.traverse(o => { o.frustumCulled = false; o.visible = true; });
  // a program is keyed by the colour space of the target it draws into: the game draws into the composer's half-float target (linear), so compile with THAT target set (null = the canvas, sRGB: useless programs)
  let pend = null; const rt0 = renderer.getRenderTarget(), cmp = postDbg.composer;
  try { if (cmp && cmp.readBuffer) renderer.setRenderTarget(cmp.readBuffer); pend = renderer.compileAsync(scene, camera); } catch (e) { console.warn('[warmup] compile:', e && e.message); } finally { renderer.setRenderTarget(rt0); }
  try { await pend; } catch (e) { console.warn('[warmup] compileAsync:', e && e.message); }
  warm.compileMs = Math.round(performance.now() - t0);
  const h0 = dayState.hour, w0 = weather.wet, p0 = weather.pinned;
  weather.pinned = true;
  for (const [h, w] of [[23, 1], [12, 1], [23, 0], [12, 0]]) { setHour(h); weather.wet = w; await frames(3); }
  setHour(h0); weather.wet = w0; weather.pinned = p0;
  group.traverse(o => { o.visible = false; });   // stay in the scene (keeps the programs alive) but never drawn again
  group.visible = false;
  warm.programs = renderer.info.programs ? renderer.info.programs.length : 0; warm.ms = Math.round(performance.now() - t0); warm.done = true; Q.hold = false;
  if (cover) { cover.style.opacity = '0'; setTimeout(() => cover.remove(), 400); }
  console.log(`[warmup] ${warm.programs} programs ready in ${warm.ms} ms`);
  return warm;
}
