// Timed loop race (card m15): one lap round the slice blocks. A glowing start/finish gate with a sponsor banner, 6 checkpoint rings,
// a 3-2-1-GO countdown, a lap timer with checkpoint splits on the HUD, the best lap kept in localStorage, and a glowing chevron
// trail on the road toward the next checkpoint. Traffic keeps running. All numbers: SETTINGS.race.
import * as T from '../vendor/three.module.min.js';
import { st } from './car.js';
import { ground, addHard } from './world.js';
import { walker, doorPos, enterCar } from './walker.js';
import { SETTINGS } from './settings.js';
import { data, commit } from './save.js';
import { earn } from './wallet.js';
import { current } from './career.js';
import { tr } from './i18n.js';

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
  const g = grp.userData.gate; if (g) place(g, gate); rings.forEach(m => place(m, cps[m.userData.k], R.ringRadius + 0.15));
  if (elBest) showBest();
}
race.best = loadBest();

const fmt = ms => { ms = Math.max(0, Math.round(ms)); const m = Math.floor(ms / 60000), s = Math.floor(ms / 1000) % 60, c = Math.floor((ms % 1000) / 10); return m + ':' + String(s).padStart(2, '0') + '.' + String(c).padStart(2, '0'); };
const sgn = ms => (ms >= 0 ? '+' : '-') + (Math.abs(ms) / 1000).toFixed(2);

// ---------- geometry ----------
const grp = new T.Group();
let elNav, elArrow, elDist, gateMats = [], rings = [], chev = null, elHud, elTime, elBest, elSplit, elCd, elBtn, splitLog = [], cdHideAt = 0, sPrev = 0;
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
function bannerTexture() {
  const c = document.createElement('canvas'); c.width = 1024; c.height = 192; const x = c.getContext('2d');
  const g = x.createLinearGradient(0, 0, 1024, 0); g.addColorStop(0, '#1a0638'); g.addColorStop(0.5, '#3a0a5c'); g.addColorStop(1, '#0b2a5e'); x.fillStyle = g; x.fillRect(0, 0, 1024, 192);
  for (let i = 0; i < 64; i++) for (let j = 0; j < 2; j++) { x.fillStyle = (i + j) % 2 ? '#fff' : '#101018'; x.fillRect(i * 16, j * 14, 16, 14); x.fillRect(i * 16, 192 - 28 + j * 14, 16, 14); }
  x.textAlign = 'center'; x.textBaseline = 'middle'; x.lineJoin = 'round';
  x.font = '800 92px sans-serif'; x.shadowColor = '#ff3df2'; x.shadowBlur = 30; x.fillStyle = '#ffffff'; x.fillText(R.sponsor, 512, 78); x.shadowBlur = 12; x.strokeStyle = '#ff3df2'; x.lineWidth = 4; x.strokeText(R.sponsor, 512, 78);
  x.font = '700 40px sans-serif'; x.shadowColor = '#00f0ff'; x.shadowBlur = 18; x.fillStyle = '#9ffcff'; x.fillText(tr('race_startfinish') + '   -   ' + R.sub, 512, 142);
  const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 4; return t;
}
function buildGate() {
  const H = R.gateHalf, h = R.gateHeight, g = new T.Group();
  const metal = [], trim = [];
  for (const sx of [-1, 1]) {
    metal.push({ geo: new T.CylinderGeometry(0.3, 0.36, h, 14), pos: [sx * H, h / 2, 0] }, { geo: new T.CylinderGeometry(0.62, 0.7, 0.4, 18), pos: [sx * H, 0.2, 0] }, { geo: new T.SphereGeometry(0.46, 14, 10), pos: [sx * H, h, 0] });
    for (const z of [-0.33, 0.33]) trim.push({ geo: new T.CylinderGeometry(0.07, 0.07, h - 0.7, 8), pos: [sx * H, h / 2 + 0.2, z], col: sx > 0 ? CO.trim : CO.trimB });
  }
  metal.push({ geo: new T.CapsuleGeometry(0.34, 2 * H, 6, 14), pos: [0, h, 0], rot: [0, 0, Math.PI / 2] });
  for (const z of [-0.4, 0.4]) trim.push({ geo: new T.CylinderGeometry(0.08, 0.08, 2 * H, 8), pos: [0, h - 0.52, z], rot: [0, 0, Math.PI / 2], col: CO.trimB }, { geo: new T.CylinderGeometry(0.08, 0.08, 2 * H, 8), pos: [0, h + 0.4, z * 0.7], rot: [0, 0, Math.PI / 2], col: CO.trim });
  const bw = 2 * H - 0.5, bh = 1.7, by = h - 0.65 - bh / 2 - 0.2;
  const m1 = new T.Mesh(bake(metal), new T.MeshStandardMaterial({ color: 0x2c2f3c, roughness: 0.4, metalness: 0.5 }));
  const m2 = new T.Mesh(bake(trim, true), new T.MeshBasicMaterial({ vertexColors: true, toneMapped: false, fog: false }));
  const pf = new T.PlaneGeometry(bw, bh), pb = new T.PlaneGeometry(bw, bh);
  const m3 = new T.Mesh(bake([{ geo: pf, pos: [0, by, 0.05] }, { geo: pb, pos: [0, by, -0.05], rot: [0, Math.PI, 0] }]), new T.MeshBasicMaterial({ map: bannerTexture(), color: new T.Color(1.5, 1.5, 1.5), toneMapped: false }));
  for (const m of [m1, m2, m3]) { m.frustumCulled = false; g.add(m); } gateMats = [m3.material];
  g.userData.noShadow = true; return g;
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
  for (const nm of ['wide', 'small']) { setLoop(nm); for (const sx of [-1, 1]) addHard(gate.x + sx * R.gateHalf * Math.sin(gate.a), gate.y - sx * R.gateHalf * Math.cos(gate.a), 0.7, 'gate'); }   // the two steel pylons of each circuit's gate stand beside the road
  const g = buildGate(); place(g, gate); grp.add(g); grp.userData.gate = g;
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
  raceMap.on = true; raceMap.next = 0; elBtn.textContent = tr('ui_restart'); elSplit.innerHTML = ''; elTime.textContent = '0:00.00'; elTime.className = ''; showBest(); elHud.style.display = 'block'; chev.visible = true;
}

function say(txt, cls) { elCd.textContent = txt; elCd.className = 'on ' + (cls || ''); elCd.style.animation = 'none'; void elCd.offsetWidth; elCd.style.animation = ''; }

function finish(now) {
  race.phase = 'done'; raceMap.on = false; race.t = now - race.t0;
  const nb = !race.best || race.t < race.best.t; if (nb) { race.best = { t: race.t, splits: race.splits.slice() }; saveBest(race.best); }
  data.times.push({ t: race.t, at: Date.now() }); data.times.sort((a, b) => a.t - b.t); data.times.length = Math.min(data.times.length, 20); data.stats.races++; commit();
  const CR = SETTINGS.credits.race, par = LOOP_LEN / CR.parSpeed, pay = Math.round(Math.min(CR.max, CR.base + CR.perSecUnderPar * Math.max(0, par - race.t / 1000)) + (nb ? CR.newBest : 0)); race.lastPay = earn(pay, nb ? tr('race_newbest_lap') : tr('race_finished'));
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
  gateMats[0].color.setScalar(1.35 + 0.2 * Math.sin(now * 0.004));
  if (race.phase === 'idle') return;
  if (race.phase === 'done') { elNav.classList.remove('on'); if (cdHideAt && now > cdHideAt) { elCd.className = ''; cdHideAt = 0; } return; }
  if (race.phase === 'cd') {
    st.v = 0; const e = (now - race.cd0) / 1000, k = Math.floor(e / R.countStep);
    if (k < 3) { const n = String(3 - k); if (elCd.textContent !== n || !elCd.className) say(n, 'c'); }
    else { race.phase = 'run'; race.frozen = false; race.t0 = now; say(tr('ui_go'), 'go'); cdHideAt = now + 900; }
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
