// Quality level: window.__game.quality = high | medium | low.  ?q= pins it; otherwise the first seconds measure fps
// at each level (below SETTINGS.quality.autoFps drops one level).  While it rains a guard drops a level if the
// frame rate stays too low (the planar reflection is the expensive part).
import { SETTINGS } from './settings.js';

const LV = ['high', 'medium', 'low'];
const qs = new URLSearchParams(location.search);
const want = (qs.get('q') || '').toLowerCase();
export const Q = {
  level: LV.includes(want) ? want : 'high',
  pinned: LV.includes(want),
  cfg: null,
  measured: {},          // fps measured at each level during the auto test
  autoDone: false,
  listeners: [],
};
Q.cfg = SETTINGS.quality.levels[Q.level];

export function onQuality(fn) { Q.listeners.push(fn); fn(Q); }
export function setQuality(l) {
  if (!LV.includes(l) || l === Q.level && Q.cfg === SETTINGS.quality.levels[l]) return;
  Q.level = l; Q.cfg = SETTINGS.quality.levels[l];
  for (const fn of Q.listeners) fn(Q);
}

let stageStart = -1, frames = 0, settled = false, guardT = 0, guardN = 0;
/** Call once per frame with the time (ms), the live wetness and the renderer. */
export function qualityTick(now, wet) {
  const S = SETTINGS.quality;
  if (!Q.pinned && !Q.autoDone) {
    if (stageStart < 0) { stageStart = now; frames = 0; settled = false; }
    const el = (now - stageStart) / 1000;
    if (!settled) { if (el >= 0.2) { settled = true; stageStart = now; frames = 0; } return; }
    frames++;
    if (el >= S.autoWindow) {
      const fps = frames / el; Q.measured[Q.level] = Math.round(fps * 10) / 10;
      const i = LV.indexOf(Q.level);
      if (fps < S.autoFps && i < LV.length - 1) { setQuality(LV[i + 1]); stageStart = -1; } else Q.autoDone = true;
    }
    return;
  }
  // rain guard (auto mode only)
  if (!Q.pinned && wet > 0.2 && Q.level !== 'low') {
    guardT += 1; guardN++;
    if (!Q._g) Q._g = now;
    const el = (now - Q._g) / 1000;
    if (el >= 2.5) { const fps = guardN / el; Q._g = 0; guardN = 0; if (fps < S.guardFps) { Q.measured['guard-' + Q.level] = Math.round(fps * 10) / 10; setQuality(LV[LV.indexOf(Q.level) + 1]); } }
  } else { Q._g = 0; guardN = 0; }
}
