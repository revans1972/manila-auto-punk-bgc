// Garage (card m16): pick the player jeepney's livery (one of the 24 rows in vehicles.js), body colour, roof sign name, string lights,
// tassels/flags and underglow colour. A GARAGE button (key G) opens a phone-sized panel; every choice applies live and is saved in
// localStorage. All numbers and lists: SETTINGS.garage. Names are invented.
import * as T from '../vendor/three.module.min.js';
import { mergeGeometries } from '../vendor/jsm/utils/BufferGeometryUtils.js';
import { makeJeepney, makeTricycle, JEEPNEYS, TRICYCLES, VM } from './vehicles.js';
import { car, SIZE, refitProxy } from './car.js';
import { current, onVehicle, ownedList, drive } from './career.js';
import { BY_ID } from '../data/vehicles.js';
import { t, tr } from './i18n.js';
import { say } from './ui.js';
import { onTick } from './daycycle.js';
import { audio, previewHorn } from './audio.js';
import { SETTINGS } from './settings.js';
import { data, commit } from './save.js';
import { bindBody } from './damage.js';
import { owns, effects, onEffects } from './wallet.js';

const S = SETTINGS.garage, S0 = SETTINGS;
export const garage = { open: false, trike: 0, livery: 0, colour: 0, roof: 0, lights: false, flags: false, glow: 0, applied: 0 };
const hex = n => '#' + n.toString(16).padStart(6, '0');
const clampI = (v, n) => Math.max(0, Math.min(n - 1, v | 0));

function load() {
  try { const o = data.garage; if (!o) return;
    garage.trike = clampI(o.trike, TRICYCLES.length); garage.livery = clampI(o.livery, JEEPNEYS.length); garage.colour = clampI(o.colour, S.colours.length); garage.roof = clampI(o.roof, S.roofNames.length);
    garage.glow = clampI(o.glow, S.glows.length); garage.lights = !!o.lights; garage.flags = !!o.flags; } catch (e) {}
}
function save() { const { trike, livery, colour, roof, lights, flags, glow } = garage; data.garage = { trike, livery, colour, roof, lights, flags, glow }; commit(); }

// ---- decoration geometry (built once; one mesh each, so +3 draw calls at most) ----
const colGeo = (g, c) => { if (g.attributes.uv) g.deleteAttribute('uv'); const k = new T.Color(c), n = g.attributes.position.count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) { a[i * 3] = k.r; a[i * 3 + 1] = k.g; a[i * 3 + 2] = k.b; } g.setAttribute('color', new T.BufferAttribute(a, 3)); return g; };
const ROOF = { y: 2.02, x: 0.86, z0: -1.18, z1: 2.64 };   // jeepney.glb passenger roof edge (metres, front is -z)

function bulbGeo() {
  const B = S.bulbs, list = []; let k = 0;
  const bulb = (x, y, z) => { const g = new T.SphereGeometry(B.size, 6, 4).translate(x, y, z); list.push(colGeo(g.toNonIndexed(), B.colours[k++ % B.colours.length])); };
  for (const sx of [-1, 1]) for (let i = 0; i < B.n; i++) { const t = i / (B.n - 1), sag = Math.sin(t * Math.PI) * -0.07; bulb(sx * (ROOF.x - B.inset + 0.04), ROOF.y - B.y + sag, ROOF.z0 + 0.1 + (ROOF.z1 - ROOF.z0 - 0.2) * t); }
  for (let i = 0; i < 5; i++) { const t = (i + 0.5) / 5; bulb(-ROOF.x + 2 * ROOF.x * t, ROOF.y - B.y - Math.sin(t * Math.PI) * 0.12, ROOF.z1 - 0.04); }   // rear swag
  return mergeGeometries(list, false);
}
function flagGeo() {
  const F = S.flags, list = []; let k = 0;
  const flag = (x, y, z, ry) => { const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute([-F.w / 2, 0, 0, F.w / 2, 0, 0, 0, -F.h, 0], 3)); g.setAttribute('normal', new T.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1], 3)); g.rotateY(ry).translate(x, y, z); list.push(colGeo(g, F.colours[k++ % F.colours.length])); };
  for (let i = 0; i < F.n; i++) { const x = -ROOF.x + 2 * ROOF.x * (i + 0.5) / F.n; flag(x, ROOF.y + 0.26 - Math.sin((i + 0.5) / F.n * Math.PI) * 0.1, ROOF.z0 - 0.02, 0); flag(x, ROOF.y + 0.28 - Math.sin((i + 0.5) / F.n * Math.PI) * 0.1, ROOF.z1 + 0.02, Math.PI); }
  // tassels: a thin hanging tuft at each roof corner and two on each side
  const tassel = (x, z) => { const g = new T.CylinderGeometry(0.012, 0.045, F.tassel, 5, 1).translate(x, ROOF.y - 0.05 - F.tassel / 2, z).toNonIndexed(); list.push(colGeo(g, F.colours[k++ % F.colours.length])); const b = new T.SphereGeometry(0.06, 6, 4).translate(x, ROOF.y - 0.05, z).toNonIndexed(); list.push(colGeo(b, 0xffd60a)); };
  for (const sx of [-1, 1]) for (const z of [ROOF.z0, ROOF.z0 + (ROOF.z1 - ROOF.z0) / 3, ROOF.z0 + 2 * (ROOF.z1 - ROOF.z0) / 3, ROOF.z1]) tassel(sx * (ROOF.x + 0.01), z);
  return mergeGeometries(list.map(g => g.index ? g.toNonIndexed() : g), false);
}
const glowTex = (() => { const c = document.createElement('canvas'); c.width = 64; c.height = 128; const g = c.getContext('2d'), d = g.createImageData(64, 128);
  for (let y = 0; y < 128; y++) for (let x = 0; x < 64; x++) { const u = (x + 0.5) / 32 - 1, v = (y + 0.5) / 64 - 1, e = Math.pow(Math.abs(u), 3.2) + Math.pow(Math.abs(v), 3.2), a = Math.max(0, 1 - Math.pow(e, 0.5)), i = (y * 64 + x) * 4; d.data[i] = d.data[i + 1] = d.data[i + 2] = 255; d.data[i + 3] = Math.round(255 * a * a); }
  g.putImageData(d, 0, 0); const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; return t; })();

let body = null, bulbs, flags, glowM, glowMat;
const MAT_FLAG = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, side: T.DoubleSide });

function liveryRow() {
  const row = JEEPNEYS[garage.livery], col = S.colours[garage.colour], nm = S.roofNames[garage.roof];
  if (col == null && nm == null) return row;
  return { ...row, base: col ?? row.base, name: nm ?? row.name, key: `g:${garage.livery}:${col ?? ''}:${nm ?? ''}` };
}

/** Rebuild the jeepney body from the current choices (shared materials are cached per combination) and refresh the decorations. */
export function applyGarage() {
  const veh = current(), row = liveryRow(), nb = veh.id === 'jeepney' ? makeJeepney(row) : makeTricycle(TRICYCLES[garage.trike % TRICYCLES.length]);
  nb.userData.noCast = true; nb.traverse(o => { if (o.isMesh) { o.castShadow = false; o.receiveShadow = o.name !== 'shadow' && o.name !== 'glow'; } });
  if (body) { car.remove(body); }
  car.add(nb); body = nb; bindBody(nb); SIZE.length = nb.userData.length * S0.vehicleScale; SIZE.width = nb.userData.width * S0.vehicleScale; refitProxy(nb, veh.id === 'jeepney' ? row : TRICYCLES[garage.trike % TRICYCLES.length]);
  bulbs.visible = garage.lights && veh.id === 'jeepney'; flags.visible = garage.flags && veh.id === 'jeepney';
  const gc = effects().glow ? S.glows[garage.glow] : null; glowM.visible = gc != null; if (gc != null) glowMat.color.setHex(gc);
  garage.applied++; save(); refresh();
}

// ---- panel ----
const css = `
#garb{position:fixed;top:116px;right:max(8px,env(safe-area-inset-right,0px));min-width:46px;height:28px;padding:0 8px;box-sizing:border-box;border-radius:8px;background:#2fe6ff33;border:2px solid #2fe6ff;color:#d4fbff;text-align:center;line-height:24px;font-weight:bold;font-size:11px;user-select:none;-webkit-user-select:none;touch-action:manipulation;z-index:20}
#garp{position:fixed;z-index:30;display:none;box-sizing:border-box;background:#0b0818ee;border:2px solid #2fe6ff;border-radius:14px;color:#e8f6ff;font:12px/1.25 sans-serif;padding:8px 10px 10px;overflow-y:auto;-webkit-overflow-scrolling:touch;
 left:8px;right:8px;bottom:8px;max-height:56vh;user-select:none;-webkit-user-select:none}
#garp.on{display:block}
body.land #garp{left:max(8px,env(safe-area-inset-left,0px));right:auto;top:6px;bottom:6px;width:min(330px,46vw);max-height:none}
#garp h3{margin:0 0 4px;font:900 15px sans-serif;letter-spacing:1px;color:#2fe6ff;display:flex;justify-content:space-between;align-items:center}
#garx{width:32px;height:28px;text-align:center;line-height:28px;border-radius:8px;background:#ffffff1c;font-size:16px;color:#fff;touch-action:manipulation}
#garp h4{margin:7px 0 3px;font:700 10px sans-serif;letter-spacing:1.2px;color:#ff8fe9;text-transform:uppercase}
.garg{display:flex;flex-wrap:wrap;gap:4px}
.gl{width:calc(25% - 3px);box-sizing:border-box;border:2px solid #ffffff22;border-radius:7px;background:#ffffff0d;padding:2px;text-align:center;font:700 8px/10px sans-serif;color:#cde;touch-action:manipulation;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
body.land .gl{width:calc(33.3% - 3px)}
.gl i{display:block;height:11px;border-radius:4px;margin-bottom:2px}
.gl.sel,.gs.sel,.gn.sel,.gt.sel{border-color:#2fe6ff;background:#2fe6ff33;color:#fff}
.gs{width:26px;height:26px;border-radius:50%;border:3px solid #ffffff33;box-sizing:border-box;touch-action:manipulation;font:700 9px/20px sans-serif;text-align:center;color:#fff}
.gn{padding:5px 7px;border-radius:7px;border:2px solid #ffffff22;background:#ffffff0d;font:700 10px sans-serif;touch-action:manipulation}
.gt{padding:7px 10px;border-radius:9px;border:2px solid #ffffff22;background:#ffffff0d;font:700 11px sans-serif;touch-action:manipulation}
`;
const $c = (tag, cls, txt, parent, fn) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; if (parent) parent.appendChild(e); if (fn) { let t = 0; const go = ev => { ev.preventDefault(); ev.stopPropagation(); const n = Date.now(); if (n - t < 250) return; t = n; fn(ev); }; e.addEventListener('pointerdown', go); } return e; };
let panel, els = {};
function section(title) { $c('h4', null, title, panel); return $c('div', 'garg', null, panel); }
function build() {
  const st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);
  els.btn = $c('div', null, tr('garage_title'), null, () => toggle()); els.btn.id = 'garb'; document.body.appendChild(els.btn);
  panel = $c('div'); panel.id = 'garp'; document.body.appendChild(panel);
  const h = $c('h3', null, tr('garage_title'), panel); const x = $c('div', null, '\u2715', h, () => toggle(false)); x.id = 'garx';
  const gv = section(t('vehicles')); els.veh = []; els.vehBox = gv;
  const gt = section(tr('g_trike')); els.trk = TRICYCLES.map((r, i) => { const e = $c('div', 'gl', null, gt, () => { garage.trike = i; applyGarage(); }); const sw = $c('i', null, null, e); sw.style.background = `linear-gradient(90deg,${hex(r.base)} 0 40%,${hex(r.a)} 40% 70%,${hex(r.b)} 70%)`; e.appendChild(document.createTextNode(r.name)); return e; }); els.trkSec = [gt.previousSibling, gt];
  const g1 = section(tr('g_livery')); els.jeep = [g1.previousSibling, g1]; els.liv = JEEPNEYS.map((r, i) => { const e = $c('div', 'gl', null, g1, () => { garage.livery = i; applyGarage(); }); const sw = $c('i', null, null, e); sw.style.background = `linear-gradient(90deg,${hex(r.base)} 0 40%,${hex(r.a)} 40% 70%,${hex(r.b)} 70%)`; e.appendChild(document.createTextNode(r.name)); return e; });
  const g2 = section(tr('g_body')); els.jeep.push(g2.previousSibling, g2); els.col = S.colours.map((c, i) => { const e = $c('div', 'gs', c == null ? '\u2022' : '', g2, () => { garage.colour = i; applyGarage(); }); e.style.background = c == null ? '#ffffff22' : hex(c); return e; });
  const g3 = section(tr('g_roof')); els.jeep.push(g3.previousSibling, g3); els.roof = S.roofNames.map((n, i) => $c('div', 'gn', n ?? tr('g_original'), g3, () => { garage.roof = i; applyGarage(); }));
  const g4 = section(tr('g_deco')); els.jeep.push(g4.previousSibling, g4); els.lights = $c('div', 'gt', tr('g_lights'), g4, () => { garage.lights = !garage.lights; applyGarage(); }); els.flags = $c('div', 'gt', tr('g_flags'), g4, () => { garage.flags = !garage.flags; applyGarage(); });
  const g6 = section(tr('g_horn')); els.horn = SETTINGS.audio.horns.map((n, i) => { const e = $c('div', 'gt ghorn', n, g6, () => previewHorn(i)); if (i === audio.horn) e.classList.add('sel'); return e; });
  const g5 = section(tr('g_glow')); els.glow = S.glows.map((c, i) => { const e = $c('div', 'gs', c == null ? tr('off').toLowerCase() : '', g5, () => { if (i && !owns('underglow')) { e.textContent = tr('buy').toLowerCase(); setTimeout(() => { e.textContent = ''; }, 900); return; } garage.glow = i; applyGarage(); }); e.style.background = c == null ? '#ffffff22' : hex(c); return e; });
}
function refresh() {
  if (!panel) return; const set = (list, i) => list.forEach((e, k) => e.classList.toggle('sel', k === i));
  const jp = current().id === 'jeepney'; for (const e of els.jeep) e.style.display = jp ? '' : 'none'; for (const e of els.trkSec) e.style.display = jp ? 'none' : '';
  set(els.trk, garage.trike); els.vehBox.innerHTML = ''; for (const id of ownedList()) { const v = BY_ID[id]; const e = $c('div', 'gt' + (current().id === id ? ' sel' : ''), v.name, els.vehBox, () => { if (drive(id)) say(t('switched', { name: v.name }), '', false); }); void e; }
  set(els.liv, garage.livery); set(els.col, garage.colour); set(els.roof, garage.roof); set(els.glow, garage.glow);
  els.lights.classList.toggle('sel', garage.lights); els.flags.classList.toggle('sel', garage.flags);
}
export function toggle(on = !garage.open) { garage.open = on; panel.classList.toggle('on', on); if (on) { refresh();   // m49: re-list the owned vehicles each time the panel opens (a jeepney bought a minute ago must show)
     const s = els.liv[garage.livery]; if (s && s.scrollIntoView) s.scrollIntoView({ block: 'nearest' }); } }

export function initGarage() {
  load();
  const bm = new T.Mesh(bulbGeo(), VM.glow), fm = new T.Mesh(flagGeo(), MAT_FLAG);
  bm.name = 'string-lights'; fm.name = 'flags';
  glowMat = new T.MeshBasicMaterial({ map: glowTex, color: 0x00e5ff, transparent: true, opacity: 0.5, depthWrite: false, blending: T.AdditiveBlending, fog: true, polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -5 });
  glowM = new T.Mesh(new T.PlaneGeometry(S.glowSize[0], S.glowSize[1]).rotateX(-Math.PI / 2), glowMat); glowM.position.set(0, S.glowY, 0.0); glowM.renderOrder = 4; glowM.frustumCulled = false; glowM.name = 'underglow';
  for (const m of [bm, fm]) { m.userData.noShadow = true; m.castShadow = false; }
  bulbs = bm; flags = fm; car.add(bm, fm, glowM);
  onEffects(e => { const gc = e.glow ? S.glows[garage.glow] : null; glowM.visible = gc != null; if (gc != null) glowMat.color.setHex(gc); });
  onTick(d => { glowMat.opacity = S.glowStrength * (0.55 + 0.45 * Math.min(1, d.lights * 1.5)); });
  body = car.children.find(c => c.userData && (c.userData.kind === 'jeepney' || c.userData.kind === 'tricycle')) || null;
  build(); applyGarage(); onVehicle(() => applyGarage());
  addEventListener('keydown', e => { if (e.key === 'g' || e.key === 'G') toggle(); if (e.key === 'Escape' && garage.open) toggle(false); });
}
