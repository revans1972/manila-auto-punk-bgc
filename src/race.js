// Timed loop race (card m15): one lap round the slice blocks. A glowing start/finish gate with a sponsor banner, 6 checkpoint rings,
// a 3-2-1-GO countdown, a lap timer with checkpoint splits on the HUD, the best lap kept in localStorage, and a glowing chevron
// trail on the road toward the next checkpoint. Traffic keeps running. All numbers: SETTINGS.race.
import * as T from '../vendor/three.module.min.js';
import { st } from './car.js';
import { ground, addHard, roadHalfAt } from './world.js';
import { walker, doorPos, enterCar } from './walker.js';
import { SETTINGS } from './settings.js';
import { data, commit } from './save.js';
import { earn } from './wallet.js';
import { current } from './career.js';
import { tr } from './i18n.js';
import { SIGNS } from '../data/signs.js';
import { registerTint, registerLight } from './daycycle.js';

const R = SETTINGS.race, CO = R.colours;
// two circuits: the tricycle / small-car class keeps the narrow slice loop; the jeepney and everything bigger races the wide 4-lane streets (R.loopWide)
const LOOPS = { small: R.loop, wide: R.loopWide || R.loop };
let P = R.loop;
const cum = [0];
export let LOOP_LEN = 0;
function measure() { cum.length = 1; for (let i = 1; i < P.length; i++) cum.push(cum[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1])); LOOP_LEN = cum[cum.length - 1]; }
measure();
const mod = s => ((s % LOOP_LEN) + LOOP_LEN) % LOOP_LEN;
const circ = (a, b) => { const d = Math.abs(mod(a) - mod(b)); return Math.min(d, LOOP_LEN - d); };

/** point on the loop centre-line at distance s (wraps): x, y, unit tangent tx, ty, heading a */
export function at(s) {
  s = mod(s); let i = 1; while (i < cum.length - 1 && cum[i] <= s) i++;
  const a = P[i - 1], b = P[i], l = cum[i] - cum[i - 1] || 1, t = (s - cum[i - 1]) / l, tx = (b[0] - a[0]) / l, ty = (b[1] - a[1]) / l;
  return { x: a[0] + (b[0] - a[0]) * t, y: a[1] + (b[1] - a[1]) * t, tx, ty, a: Math.atan2(ty, tx) };
}
// junction corners (turns > ~35 degrees): checkpoints keep clear of them
const gateS = R.gateS, corners = [], cpS = [], cps = [], gate = {};
function layout() {   // (re)compute corners, checkpoints and the gate for the loop in P
  measure(); corners.length = 0;
  for (let i = 1; i < P.length - 1; i++) {
    const a = Math.atan2(P[i][1] - P[i - 1][1], P[i][0] - P[i - 1][0]), b = Math.atan2(P[i + 1][1] - P[i][1], P[i + 1][0] - P[i][0]); let d = Math.abs(a - b); d = Math.min(d, 6.2832 - d);
    if (d > 0.6) corners.push(cum[i]);
  }
  corners.push(0); cpS.length = 0; cps.length = 0;
  for (let k = 1; k <= R.checkpoints; k++) {
    let s = gateS + LOOP_LEN * k / (R.checkpoints + 1);
    for (const c of corners) { const d = mod(s - c + LOOP_LEN / 2) - LOOP_LEN / 2; if (Math.abs(d) < R.junctionClear) s = c + (d >= 0 ? 1 : -1) * R.junctionClear; }
    cpS.push(s);
  }
  cpS.forEach(s => cps.push(at(s))); Object.assign(gate, at(gateS));
}
layout();
export const raceMap = { pts: P, cps, gate, next: 0, on: false };

export const race = { phase: 'idle', frozen: false, next: 0, splits: [], best: null, t: 0, cd0: 0, t0: 0, cps, gate, len: LOOP_LEN, cpS, gateS, loop: 'small' };
function loadBest() { const b = race.loop === 'wide' ? data.bestWide : data.best; return b && b.t > 0 ? b : null; }
function saveBest(b) { if (race.loop === 'wide') data.bestWide = b; else data.best = b; commit(); }
/** switch circuit (name 'small' | 'wide'): loop, checkpoints, gate, rings, best time. Not while a race is running. */
export function setLoop(name) {
  if (!LOOPS[name] || race.loop === name) return;
  P = LOOPS[name]; race.loop = name; layout(); raceMap.pts = P; race.len = LOOP_LEN; race.best = loadBest();
  for (const k in gates) gates[k].visible = k === name; const g = gates[name]; if (g) { place(g, gate); grp.userData.gate = g; } rings.forEach(m => place(m, cps[m.userData.k], R.ringRadius + 0.15));
  if (elBest) showBest();
}
race.best = loadBest();

const fmt = ms => { ms = Math.max(0, Math.round(ms)); const m = Math.floor(ms / 60000), s = Math.floor(ms / 1000) % 60, c = Math.floor((ms % 1000) / 10); return m + ':' + String(s).padStart(2, '0') + '.' + String(c).padStart(2, '0'); };
const sgn = ms => (ms >= 0 ? '+' : '-') + (Math.abs(ms) / 1000).toFixed(2);

// ---------- geometry ----------
const grp = new T.Group();
let elNav, elArrow, elDist, rings = [], chev = null, elHud, elTime, elBest, elSplit, elCd, elBtn, splitLog = [], cdHideAt = 0, sPrev = 0, lampOffAt = 0;
const M4 = new T.Matrix4(), Q4 = new T.Quaternion(), E4 = new T.Euler(), V3 = new T.Vector3(), S3 = new T.Vector3(), CL = new T.Color(), UP = new T.Vector3(0, 1, 0);

/** bake (geometry, position, euler) parts into ONE geometry; colour optional per part */
function bake(parts, withColour) {
  const pos = [], nor = [], uv = [], col = [];
  for (const p of parts) {
    let g = p.geo.index ? p.geo.toNonIndexed() : p.geo.clone();
    M4.compose(V3.set(...(p.pos || [0, 0, 0])), Q4.setFromEuler(E4.set(...(p.rot || [0, 0, 0]))), S3.set(1, 1, 1)); g.applyMatrix4(M4);
    const n = g.attributes.position.count; pos.push(...g.attributes.position.array); nor.push(...g.attributes.normal.array);
    uv.push(...(g.attributes.uv ? g.attributes.uv.array : new Float32Array(n * 2)));
    if (withColour) for (let i = 0; i < n; i++) col.push(...(p.col || [1, 1, 1]));
  }
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new T.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
  if (withColour) g.setAttribute('color', new T.Float32BufferAttribute(col, 3));
  return g;
}
// MATERIALS: pylons + truss = hot-dip galvanised steel (light grey-blue, rough 0.5, metal 0.4) with yellow/black hazard bands at the
// foot; banner = printed vinyl in a thin aluminium frame (lit by sun/sky by day, backlit LED at night); strip = white + black road paint,
// scuffed; start lights = black powder-coated housing with HDR red/green domes. LIGHT: sun/sky by day, lamp posts (~2200K) at night,
// banner and lamps glow by themselves. CAMERA: chase view ~3 m up, 14 m behind the gate (the grid slot), 60 deg lens.
const sponsorEntry = SIGNS.find(s => s.kind === 'race') || { text: 'SPONSOR', sponsor: null };
const sponsorName = () => (sponsorEntry.sponsor && sponsorEntry.sponsor.name) || sponsorEntry.text;
function bannerTexture() {
  const c = document.createElement('canvas'); c.width = 1024; c.height = 192; const x = c.getContext('2d');
  const g = x.createLinearGradient(0, 0, 1024, 0); g.addColorStop(0, '#1a0638'); g.addColorStop(0.5, '#3a0a5c'); g.addColorStop(1, '#0b2a5e'); x.fillStyle = g; x.fillRect(0, 0, 1024, 192);
  for (let i = 0; i < 64; i++) for (let j = 0; j < 2; j++) { x.fillStyle = (i + j) % 2 ? '#fff' : '#101018'; x.fillRect(i * 16, j * 9, 16, 9); x.fillRect(i * 16, 192 - 18 + j * 9, 16, 9); }
  x.textAlign = 'center'; x.textBaseline = 'middle'; x.lineJoin = 'round';
  const fit = (txt, px, w) => { let f = px; do { x.font = '800 ' + f + 'px sans-serif'; f -= 2; } while (x.measureText(txt).width > w && f > 12); };
  fit(tr('race_sponsor_line'), 34, 960); x.shadowColor = '#00f0ff'; x.shadowBlur = 14; x.fillStyle = '#b8fcff'; x.fillText(tr('race_sponsor_line'), 512, 44);
  const nm = sponsorName(); fit(nm, 96, 940); x.shadowColor = '#ff3df2'; x.shadowBlur = 30; x.fillStyle = '#ffffff'; x.fillText(nm, 512, 104); x.shadowBlur = 12; x.strokeStyle = '#ff3df2'; x.lineWidth = 4; x.strokeText(nm, 512, 104);
  fit(tr('race_startfinish'), 30, 600); x.shadowColor = '#00f0ff'; x.shadowBlur = 10; x.fillStyle = '#9ffcff'; x.fillText(tr('race_startfinish'), 512, 160);
  const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 4; return t;
}
function stripTexture() {   // white/black road paint, two rows, worn
  const c = document.createElement('canvas'); c.width = 512; c.height = 128; const x = c.getContext('2d'), n = 16;
  for (let i = 0; i < n; i++) for (let j = 0; j < 2; j++) { x.fillStyle = (i + j) % 2 ? '#e9e6dc' : '#1b1b20'; x.fillRect(i * 32, j * 64, 32, 64); }
  for (let k = 0; k < 900; k++) { x.fillStyle = 'rgba(' + (k % 3 ? '60,58,54' : '200,196,186') + ',' + (0.05 + 0.1 * ((k * 7) % 10) / 10) + ')'; x.fillRect((k * 97) % 512, (k * 53) % 128, 2 + k % 5, 1 + k % 3); }
  const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 4; t.wrapS = t.wrapT = T.ClampToEdgeWrapping; return t;
}
const gates = {}, gateHalf = {};
let lamps = [];   // [{ mat, i }] the three start-light domes, left to right
/** start lights: mode 'off' | 'red' (n lamps lit red: 3, 2, 1) | 'go' (all green) */
export function setLamps(mode, n) {
  const L = R.lamp; lamps.forEach((l, j) => {
    const i = j % 3, on = mode === 'go' || (mode === 'red' && i < n), c = mode === 'go' ? L.green : on ? L.red : L.off; l.color.setRGB(c[0], c[1], c[2]);
  });
}
function buildGate(H) {   // wide1: H = half the span between the pylons: 6.9 m, or the road's half width + 1.1 m on a widened street
  const h = R.gateHeight, g = new T.Group(), L = R.lamp;
  const steel = [], hazard = [], trim = [];
  for (const sx of [-1, 1]) {
    steel.push({ geo: new T.CylinderGeometry(0.28, 0.34, h, 10), pos: [sx * H, h / 2, 0] }, { geo: new T.CylinderGeometry(0.58, 0.66, 0.16, 12), pos: [sx * H, 0.08, 0] }, { geo: new T.SphereGeometry(0.4, 10, 7), pos: [sx * H, h, 0] });
    for (let k = 0; k < 4; k++) hazard.push({ geo: new T.CylinderGeometry(0.352, 0.352, 0.2, 10), pos: [sx * H, 0.3 + k * 0.4, 0], col: k % 2 ? [0.05, 0.05, 0.06] : [0.9, 0.68, 0.05] });
    for (const z of [-0.33, 0.33]) trim.push({ geo: new T.CylinderGeometry(0.06, 0.06, h - 0.9, 6), pos: [sx * H, h / 2 + 0.2, z], col: sx > 0 ? CO.trim : CO.trimB });
  }
  // lattice truss beam: two chords + zig-zag diagonals + end gusset blocks
  for (const dz of [-0.28, 0.28]) { steel.push({ geo: new T.CylinderGeometry(0.1, 0.1, 2 * H, 7), pos: [0, h + 0.3, dz], rot: [0, 0, Math.PI / 2] }, { geo: new T.CylinderGeometry(0.1, 0.1, 2 * H, 7), pos: [0, h - 0.3, dz], rot: [0, 0, Math.PI / 2] }); }
  const nd = 16, sp = 2 * H / nd, dl = Math.hypot(sp, 0.6);
  for (let k = 0; k < nd; k++) for (const dz of [-0.28, 0.28]) steel.push({ geo: new T.CylinderGeometry(0.045, 0.045, dl, 4), pos: [-H + sp * (k + 0.5), h, dz], rot: [0, 0, (k % 2 ? 1 : -1) * Math.atan2(sp, 0.6)] });
  steel.push({ geo: new T.BoxGeometry(0.7, 1.0, 0.9), pos: [-H, h, 0] }, { geo: new T.BoxGeometry(0.7, 1.0, 0.9), pos: [H, h, 0] });
  for (const z of [-0.3, 0.3]) trim.push({ geo: new T.CylinderGeometry(0.05, 0.05, 2 * H, 6), pos: [0, h + 0.62, z], rot: [0, 0, Math.PI / 2], col: CO.trim }, { geo: new T.CylinderGeometry(0.05, 0.05, 2 * H, 6), pos: [0, h - 0.62, z], rot: [0, 0, Math.PI / 2], col: CO.trimB });
  // banner hangs under the beam on six hangers, thin aluminium frame
  const bw = 2 * H - 1.0, bh = 1.6, by = h - 0.62 - 0.35 - bh / 2;
  for (const sx of [-0.5, -0.3, -0.1, 0.1, 0.3, 0.5]) steel.push({ geo: new T.CylinderGeometry(0.03, 0.03, 0.5, 5), pos: [sx * bw, h - 0.62 - 0.1, 0] });
  for (const [w, hh, px, py] of [[bw + 0.16, 0.08, 0, by + bh / 2 + 0.04], [bw + 0.16, 0.08, 0, by - bh / 2 - 0.04], [0.08, bh, -bw / 2 - 0.04, by], [0.08, bh, bw / 2 + 0.04, by]]) steel.push({ geo: new T.BoxGeometry(w, hh, 0.14), pos: [px, py, 0] });
  // start-light head on two posts above the beam: matt black housing, three visored lamps facing the approach (+z)
  const hy = h + 1.55, hw = 2 * L.gap + 1.3;
  for (const sx of [-1, 1]) steel.push({ geo: new T.CylinderGeometry(0.07, 0.07, 0.9, 6), pos: [sx * (hw / 2 - 0.2), h + 0.7, 0] });
  const body = [{ geo: new T.BoxGeometry(hw, 1.0, 0.4), pos: [0, hy, 0] }];
  for (let i = 0; i < 3; i++) body.push({ geo: new T.CylinderGeometry(L.r + 0.07, L.r + 0.07, 0.34, 14, 1, true), pos: [(i - 1) * L.gap, hy, 0.3], rot: [Math.PI / 2, 0, 0] });
  const mSteel = new T.Mesh(bake(steel), new T.MeshStandardMaterial({ color: 0xaab3bd, roughness: 0.5, metalness: 0.4 }));
  const mHaz = new T.Mesh(bake(hazard, true), new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.1 }));
  const mBody = new T.Mesh(bake(body), new T.MeshStandardMaterial({ color: 0x15161b, roughness: 0.55, metalness: 0.3, side: T.DoubleSide }));
  const mTrim = new T.Mesh(bake(trim, true), new T.MeshBasicMaterial({ vertexColors: true, toneMapped: false, fog: false }));
  const bmat = new T.MeshStandardMaterial({ map: bannerTexture(), roughness: 0.8, metalness: 0, emissive: 0xffffff, side: T.FrontSide }); bmat.emissiveMap = bmat.map; registerLight(bmat, 1.15);
  const mBan = new T.Mesh(bake([{ geo: new T.PlaneGeometry(bw, bh), pos: [0, by, 0.05] }, { geo: new T.PlaneGeometry(bw, bh), pos: [0, by, -0.05], rot: [0, Math.PI, 0] }]), bmat);
  g.userData.banner = mBan;
  for (let i = 0; i < 3; i++) {
    const mat = new T.MeshBasicMaterial({ color: new T.Color(...L.off), toneMapped: false, fog: false }), geo = new T.SphereGeometry(L.r, 12, 8); geo.scale(1, 1, 0.45);
    const m = new T.Mesh(geo, mat); m.position.set((i - 1) * L.gap, hy, 0.24); m.frustumCulled = false; g.add(m); lamps.push(mat);
  }
  for (const m of [mSteel, mHaz, mBody, mTrim, mBan]) { m.frustumCulled = false; g.add(m); }
  // chequered strip across the carriageway, laid on the asphalt (not part of the arch, so it keeps flat on the road)
  const sw = Math.max(R.stripW, 2 * (H - 1.1)), sd = R.stripD, sm = new T.MeshStandardMaterial({ map: stripTexture(), roughness: 0.85, metalness: 0, polygonOffset: true, polygonOffsetFactor: -10, polygonOffsetUnits: -10 });
  registerTint(sm, 0xffffff);
  const sg = new T.PlaneGeometry(sw, sd); sg.rotateX(-Math.PI / 2); const strip = new T.Mesh(sg, sm); strip.position.set(0, 0.07, 0); strip.userData.noReflect = true; strip.frustumCulled = false; strip.receiveShadow = true; g.add(strip);
  g.userData.noShadow = true; setLamps('off'); return g;
}
function place(o, p, lift) { const y = ground(p.x, p.y) + (lift || 0); o.position.set(p.x, y, -p.y); o.rotation.y = p.a - Math.PI / 2; }

function buildChevrons() {
  const s = new T.Shape(), k = R.chevronSize; s.moveTo(0, 1.1 * k); s.lineTo(1.5 * k, -0.2 * k); s.lineTo(1.5 * k, -0.9 * k); s.lineTo(0, 0.3 * k); s.lineTo(-1.5 * k, -0.9 * k); s.lineTo(-1.5 * k, -0.2 * k); s.closePath();
  const geo = new T.ShapeGeometry(s); geo.rotateX(-Math.PI / 2);
  const mat = new T.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, blending: T.AdditiveBlending, depthWrite: false, toneMapped: false, fog: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
  chev = new T.InstancedMesh(geo, mat, R.chevrons); chev.frustumCulled = false; chev.renderOrder = 5; chev.visible = false;
  for (let i = 0; i < R.chevrons; i++) { chev.setMatrixAt(i, M4.makeScale(0, 0, 0)); chev.setColorAt(i, CL.setRGB(...CO.chevron)); }
  grp.add(chev);
}

export function initRace(scene) {
  for (const nm of ['wide', 'small']) {   // the two steel pylons of each circuit's gate stand beside the road (wide1: beside the WIDENED road)
    setLoop(nm); const H = Math.min(Math.max(R.gateHalf, roadHalfAt(gate.x, gate.y) + 1.1), (SETTINGS.wide.gateMax || 9) + 1.1); gateHalf[nm] = H;
    for (const sx of [-1, 1]) addHard(gate.x + sx * H * Math.sin(gate.a), gate.y - sx * H * Math.cos(gate.a), 0.7, 'gate');
    const gg = buildGate(H); place(gg, gate); gg.visible = nm === 'small'; grp.add(gg); gates[nm] = gg;
  }
  grp.userData.gate = gates[race.loop];
  const rg = new T.TorusGeometry(R.ringRadius, R.ringTube, 10, 44);
  for (let k = 0; k < cps.length; k++) {
    const m = new T.Mesh(rg, new T.MeshBasicMaterial({ color: new T.Color(...CO.next), toneMapped: false, fog: false })); m.frustumCulled = false; m.visible = false;
    place(m, cps[k], R.ringRadius + 0.15); m.userData.k = k; grp.add(m); rings.push(m);
  }
  buildChevrons(); scene.add(grp);
  const $ = id => document.getElementById(id);
  elHud = $('racehud'); elTime = $('rtime'); elBest = $('rbest'); elSplit = $('rsplit'); elCd = $('racecd'); elBtn = $('raceb'); elNav = $('rnav'); elArrow = $('rarrow'); elDist = $('rdist');
  let last = 0; const go = e => { e.preventDefault(); const n = performance.now(); if (n - last < 350) return; last = n; startRace(); };
  elBtn.addEventListener('touchstart', go, { passive: false }); elBtn.addEventListener('mousedown', go);
  addEventListener('keydown', e => { if (e.key === 'r' || e.key === 'R') startRace(); });
  showBest(); race.start = startRace;
}

function showBest() {
  elBest.textContent = race.best ? tr('best_time', { t: fmt(race.best.t) }) : tr('best_time', { t: '--:--.--' });
  elHud.style.display = race.phase === 'idle' && !race.best ? 'none' : 'block';
}

export function startRace() {
  setLoop(current().cls === 'tricycle' ? 'small' : 'wide');
  if (walker.on) { const d = doorPos(); walker.x = d.x; walker.y = d.y; enterCar(); }
  const sg = gateS - R.gridBack, p = at(sg);
  st.x = p.x + p.ty * R.lane; st.y = p.y - p.tx * R.lane; st.a = p.a; st.v = 0; st.boostT = 0; st.turn = 0;
  race.phase = 'cd'; race.frozen = true; race.next = 0; race.splits = []; splitLog = []; race.cd0 = performance.now(); race.t = 0; sPrev = sg;
  raceMap.on = true; raceMap.next = 0; elBtn.textContent = tr('ui_restart'); elSplit.innerHTML = ''; elTime.textContent = '0:00.00'; elTime.className = ''; showBest(); elHud.style.display = 'block'; chev.visible = true; setLamps('off');
}

function say(txt, cls) { elCd.textContent = txt; elCd.className = 'on ' + (cls || ''); elCd.style.animation = 'none'; void elCd.offsetWidth; elCd.style.animation = ''; }

race.dbgFinish = now => finish(now);   // check/audit1_saves.py finishes laps without driving them
function finish(now) {
  race.phase = 'done'; raceMap.on = false; race.t = now - race.t0;
  const nb = !race.best || race.t < race.best.t; if (nb) { race.best = { t: race.t, splits: race.splits.slice() }; saveBest(race.best); }
  data.times.push({ t: race.t, at: Date.now() }); data.times.sort((a, b) => a.t - b.t); data.times.length = Math.min(data.times.length, 20); data.stats.races++; commit();
  const CR = SETTINGS.credits.race, par = LOOP_LEN / CR.parSpeed, rf = data.raceFull || (data.raceFull = { small: 0, wide: 0 }), nowMs = Date.now(), full = nb || nowMs - (rf[race.loop] || 0) >= CR.fullEverySec * 1000 || nowMs < (rf[race.loop] || 0);   // save2: full pay only for a new personal best or once per 10 min
  const pay = full ? Math.round(Math.min(CR.max, CR.base + CR.perSecUnderPar * Math.max(0, par - race.t / 1000)) + (nb ? CR.newBest : 0)) : CR.repeatPay; if (full) { rf[race.loop] = nowMs; commit(); } race.lastPay = earn(pay, nb ? tr('race_newbest_lap') : tr('race_finished'));
  elTime.textContent = fmt(race.t); elTime.className = 'fin'; showBest(); elBtn.textContent = tr('ui_race');
  say((nb ? tr('race_new_best', { t: fmt(race.t) }) : tr('race_finish', { t: fmt(race.t) })) + '  +' + pay + ' ' + tr('credits'), nb ? 'best' : 'fin'); cdHideAt = now + 4200; race.lastNewBest = nb;
  for (const m of rings) m.visible = false; chev.visible = false;
}

function trail(now) {
  // car position along the loop (searched near the last position so the other side of a block never grabs it)
  let bd = 1e9, bs = sPrev;
  for (let i = 1; i < P.length; i++) {
    const ax = P[i - 1][0], ay = P[i - 1][1], dx = P[i][0] - ax, dy = P[i][1] - ay, l2 = dx * dx + dy * dy || 1, t = Math.max(0, Math.min(1, ((st.x - ax) * dx + (st.y - ay) * dy) / l2));
    const s = cum[i - 1] + t * Math.sqrt(l2), d = Math.hypot(ax + dx * t - st.x, ay + dy * t - st.y);
    if (circ(s, sPrev) < 45 && d < bd) { bd = d; bs = s; }
  }
  sPrev = bs;
  const tgt = race.next < cps.length ? cpS[race.next] : gateS, ahead = mod(tgt - bs), n = R.chevrons;
  for (let i = 0; i < n; i++) {
    const d = 3.5 + i * R.chevronGap;
    if (d > ahead - 1.5) { chev.setMatrixAt(i, M4.makeScale(0, 0, 0)); continue; }
    const p = at(bs + d), x = p.x + p.ty * R.lane, y = p.y - p.tx * R.lane;
    const w = 0.55 + 0.45 * Math.sin(now * 0.008 - i * 0.9);   // brightness runs forward along the trail
    M4.compose(V3.set(x, ground(x, y) + 0.1, -y), Q4.setFromAxisAngle(UP, p.a - Math.PI / 2), S3.set(1, 1, 1)); chev.setMatrixAt(i, M4);
    chev.setColorAt(i, CL.setRGB(CO.chevron[0] * w, CO.chevron[1] * w, CO.chevron[2] * w));
  }
  chev.instanceMatrix.needsUpdate = true; if (chev.instanceColor) chev.instanceColor.needsUpdate = true;
}

export function updateRace(dt, now) {
  if (!grp.children.length) return;
  if (lampOffAt && now > lampOffAt) { setLamps('off'); lampOffAt = 0; }
  if (race.phase === 'idle') return;
  if (race.phase === 'done') { elNav.classList.remove('on'); if (cdHideAt && now > cdHideAt) { elCd.className = ''; cdHideAt = 0; } return; }
  if (race.phase === 'cd') {
    st.v = 0; const e = (now - race.cd0) / 1000, k = Math.floor(e / R.countStep);
    if (k < 3) { const n = String(3 - k); if (elCd.textContent !== n || !elCd.className) say(n, 'c'); setLamps('red', 3 - k); }
    else { race.phase = 'run'; race.frozen = false; race.t0 = now; say(tr('ui_go'), 'go'); setLamps('go'); cdHideAt = now + 900; lampOffAt = now + 1600; }
  }
  if (race.phase === 'run') {
    race.t = now - race.t0; elTime.textContent = fmt(race.t);
    if (cdHideAt && now > cdHideAt) { elCd.className = ''; cdHideAt = 0; }
    if (race.next < cps.length) {
      const c = cps[race.next];
      if (Math.hypot(st.x - c.x, st.y - c.y) <= R.hitRadius) {
        const k = race.next, t = race.t, b = race.best && race.best.splits[k]; race.splits.push(t); race.next++; raceMap.next = race.next;
        const dl = b != null ? t - b : null; splitLog.push(`<b>${k + 1}/${cps.length}</b> ${fmt(t)}` + (dl != null ? ` <i class="${dl <= 0 ? 'up' : 'dn'}">${sgn(dl)}</i>` : ''));
        elSplit.innerHTML = splitLog.slice(-3).join('<br>');
      }
    } else if (Math.hypot(st.x - gate.x, st.y - gate.y) <= R.gateRadius) finish(now);
  }
  if (race.phase === 'cd' || race.phase === 'run') {
    const pulse = 1 + 0.06 * Math.sin(now * 0.008);
    for (const m of rings) {
      const k = m.userData.k, nx = race.next; m.visible = k === nx || k === nx + 1;
      if (!m.visible) continue; const hot = k === nx; m.material.color.setRGB(...(hot ? CO.next : CO.after)); m.scale.setScalar(hot ? pulse : 0.9);
    }
    trail(now);
    const tg = race.next < cps.length ? cps[race.next] : gate, dx = tg.x - st.x, dy = tg.y - st.y, rel = Math.atan2(dy, dx) - st.a;
    elNav.classList.add('on'); elArrow.style.transform = `rotate(${(-rel * 180 / Math.PI).toFixed(0)}deg)`; elDist.textContent = Math.round(Math.hypot(dx, dy)) + ' ' + tr('m') + (race.next < cps.length ? '' : ' ' + tr('race_finish_word'));
  } else if (elNav) elNav.classList.remove('on');
}
