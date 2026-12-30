// Quality level: window.__game.quality = high | medium | low.  ?q= pins it; otherwise the first seconds measure fps
// at each level (below SETTINGS.quality.autoFps drops one level).  While it rains a guard drops a level if the
// frame rate stays too low (the planar reflection is the expensive part).
import { SETTINGS } from './settings.js';

const LV = ['ultra', 'high', 'medium', 'low'];   // look1: ultra = the HIGH tier (menu name GRAPHICS: HIGH); high / medium / low = the PHONE tier and its fall-backs
const qs = new URLSearchParams(location.search);
const want = (qs.get('q') || '').toLowerCase();
// look1: the HIGH tier is chosen by itself only on a desktop-class chip with a mouse (never on a phone or a coarse-pointer screen)
function strongDesktop() {
  try {
    if (matchMedia('(pointer: coarse)').matches || Math.min(innerWidth, innerHeight) < 600) return false;
    const gl = document.createElement('canvas').getContext('webgl'), x = gl && gl.getExtension('WEBGL_debug_renderer_info'), r = x ? String(gl.getParameter(x.UNMASKED_RENDERER_WEBGL)) : '';
    return /RTX|GTX 1[0-9]{3}|Radeon (RX|Pro)|Apple M[0-9]|Arc A|Quadro|NVIDIA (GeForce )?(RTX|GTX)/i.test(r);
  } catch (e) { return false; }
}
const saved = (() => { try { return localStorage.getItem('manila-gfx'); } catch (e) { return null; } })();   // menu choice: 'high' (HIGH tier) | 'phone'
export const Q = {
  level: LV.includes(want) ? want : saved === 'phone' ? 'high' : saved === 'high' ? 'ultra' : strongDesktop() ? 'ultra' : 'high',
  pinned: LV.includes(want) || !!saved,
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
  if (Q.hold) { stageStart = -1; Q._g = 0; guardN = 0; return; }   // perf2: the start-up shader warm-up (warmup.js) is slow on purpose; do not read it as a slow phone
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
