// HEAD-UP NAVIGATION (card nav1, Rod 29 Dec 13:30 + 13:55). Everything the driver needs to follow a route without looking at the mini-map:
//  1. a head-up panel at the top centre: big arrow for the NEXT manoeuvre (straight / left / right / U-turn / arrive), the metres to it counting down,
//     the street to turn into, and small under it the distance left to the destination. Hidden when there is no destination.
//  2. a glowing chevron ribbon laid ON THE CARRIAGEWAY along the route for the next ~150 m (ONE draw call, additive-free alpha so it reads on bright
//     asphalt by day and blooms at night, fading out ahead) and a tall light beacon over the destination (ONE draw call).
//  3. optional spoken directions (window.speechSynthesis - the browser's own voices, no file, no outside service), switch VOICE in the MENU, default OFF.
// The route itself comes from map.js (navroute.js: directed shortest path on the drivable graph, re-planned every 0.7 s, so leaving the route re-routes
// inside 2 s). A turn is only ever announced at a real junction where the route leaves the road; between junctions it says STRAIGHT ON with the distance.
// MATERIALS: the ribbon is light painted on worn asphalt (teal #19f0c8 with white chevron cores); the beacon is a column of light (additive).
// LIGHT: both are self-lit (toneMapped off, fog off), brightened by the day cycle's lamp level at night so the bloom picks them up.
// CAMERA: judged from the chase camera 9-12 m behind and 3-4 m up, 40-50 deg fov, on a 844x390 landscape screen.
import * as T from '../vendor/three.module.min.js';
import { st, car } from './car.js';
import { ground } from './world.js';
import { driveY } from './levels.js';
import { mapInfo } from './map.js';
import { along } from './navroute.js';
import { t, getLang, onLang } from './i18n.js';
import { data, commit } from './save.js';
import { state as time } from './daycycle.js';
import { audio } from './audio.js';

export const navState = { on: false, dir: 'none', dist: 0, street: '', remain: 0, kind: '', then: '', off: false, man: null, s: 0, said: '' };
export const navPrefs = { line: true, voice: !!data.voice };
try { const v = localStorage.getItem('manila-arrows'); if (v != null) navPrefs.line = v === '1'; } catch (e) { /* ignore */ }

const SHOW = 130, SAY_FAR = 85, SAY_NOW = 20, LINE_LEN = 150, STEP = 2.5, MAXV = 2 * (Math.ceil(LINE_LEN / STEP) + 2);
let frozenT = null, cur = { nr: null, i: 0 }, lineMesh = null, lineU = null, beacon = null, beaconU = null, el = {}, lastSig = '';
const spoken = new Set(); let arrivedFor = '', destKey = '';

// ------------------------------------------------------------------------------------------------ route progress
function follow(nr) {
  const P = nr.pts; if (cur.nr !== nr) { cur = { nr, i: 0 }; }
  let bi = cur.i, bd = 1e12, bt = 0; const hi = Math.min(P.length - 1, cur.i + 30);
  for (let i = Math.max(0, cur.i - 1); i < hi; i++) {
    const a = P[i], b = P[i + 1], dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy || 1, tt = Math.max(0, Math.min(1, ((st.x - a[0]) * dx + (st.y - a[1]) * dy) / l2)), d = Math.hypot(st.x - a[0] - dx * tt, st.y - a[1] - dy * tt);
    if (d < bd) { bd = d; bi = i; bt = tt; }
  }
  cur.i = bi; return { s: nr.cum[bi] + bt * (nr.cum[bi + 1] - nr.cum[bi]), lat: bd };
}

/** compute navState from the map's route (no DOM): safe to call from check scripts and the robot driver */
export function navTick() {
  const r = mapInfo.route, S = navState;
  if (!r.dest || !r.nr) { S.on = false; S.dir = 'none'; S.man = null; return S; }
  const nr = r.nr, f = follow(nr), remain = Math.max(0, nr.len - f.s), straight = Math.hypot(st.x - r.dest.x, st.y - r.dest.y);
  let man = null; for (const m of nr.man) if (m.s - f.s > -4) { man = m; break; }
  S.on = true; S.kind = r.dest.kind; S.remain = remain; S.s = f.s; S.off = f.lat > 14; S.man = man;
  if (straight < 28 || remain < 20) { S.dir = 'arrive'; S.dist = Math.max(0, Math.min(straight, remain)); S.street = ''; S.then = ''; }
  else if (man && man.s - f.s <= SHOW) { S.dir = man.dir; S.dist = Math.max(0, man.s - f.s); S.street = man.street; S.then = ''; }
  else {
    S.dir = 'straight'; S.dist = man ? man.s - f.s : remain;
    if (man) { const w = man.dir === 'uturn' ? '' : t(man.dir === 'left' ? 'nav_w_left' : 'nav_w_right'); S.then = man.dir === 'uturn' ? t('nav_uturn') : (man.street ? t('nav_then', { dir: w, street: man.street }) : t('nav_then_nost', { dir: w })); S.street = ''; }
    else { S.then = ''; S.street = ''; }
  }
  return S;
}

/** the next LINE_LEN metres of the route as map points on the right-hand lane: [[x, y, s]] (s = metres from the route start) */
export function lineAhead(len = LINE_LEN, step = STEP) {
  const r = mapInfo.route, nr = r.nr; if (!nr || !r.dest) return [];
  const s0 = Math.max(0, navState.s + 2), out = [], offs = [];
  const segAt = s => { const c = nr.cum; let i = 1; while (i < c.length - 1 && c[i] < s) i++; return i - 1; };
  for (let s = s0; s <= Math.min(nr.len, s0 + len); s += step) {
    const a = along(nr, s - 1.2), b = along(nr, s + 1.2), p = along(nr, s), dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1, e = nr.edges[Math.min(nr.edges.length - 1, segAt(s))];
    out.push([p[0], p[1], s, dy / l, -dx / l]); offs.push(e ? Math.min(e.off, Math.max(0, e.w / 2 - 1.4)) : 0);
  }
  for (let k = 0; k < out.length; k++) {   // soften the lane change at junctions: average the offset over +-3 samples
    let sum = 0, n = 0; for (let j = Math.max(0, k - 3); j <= Math.min(out.length - 1, k + 3); j++) { sum += offs[j]; n++; }
    const o = sum / n; out[k] = [out[k][0] + out[k][3] * o, out[k][1] + out[k][4] * o, out[k][2]];
  }
  return out;
}

// ------------------------------------------------------------------------------------------------ the 3D line and beacon
function initWorld(scene) {
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.BufferAttribute(new Float32Array(MAXV * 3), 3)); g.setAttribute('aUv', new T.BufferAttribute(new Float32Array(MAXV * 2), 2));
  const idx = []; for (let k = 0; k < MAXV / 2 - 1; k++) { const a = k * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); } g.setIndex(idx); g.setDrawRange(0, 0);
  lineU = { uTime: { value: 0 }, uS0: { value: 0 }, uLen: { value: LINE_LEN }, uNight: { value: 0 }, uA: { value: new T.Color(0x19f0c8) }, uB: { value: new T.Color(0xffffff) } };
  const m = new T.ShaderMaterial({
    uniforms: lineU, transparent: true, depthWrite: false, fog: false, side: T.DoubleSide, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -8, polygonOffsetUnits: -8,
    vertexShader: 'attribute vec2 aUv; varying vec2 vUv; void main(){ vUv = aUv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `varying vec2 vUv; uniform float uTime, uS0, uLen, uNight; uniform vec3 uA, uB;
      void main(){
        float a = abs(vUv.x), ahead = vUv.y - uS0;
        float fade = (1.0 - smoothstep(uLen * 0.45, uLen, ahead)) * smoothstep(0.0, 5.0, ahead);
        float ph = fract((vUv.y + a * 1.6 - uTime * 6.0) / 5.0);
        float chev = smoothstep(0.0, 0.04, ph) * (1.0 - smoothstep(0.46, 0.52, ph));
        float edge = 1.0 - smoothstep(0.84, 1.0, a);
        float rail = smoothstep(0.80, 0.88, a) * (1.0 - smoothstep(0.96, 1.0, a));
        float carpet = 0.34 * (1.0 - smoothstep(0.5, 1.0, a));
        float al = min(1.0, chev * edge * 1.0 + rail * 0.9 + carpet) * fade;
        vec3 col = mix(uA, uB, chev * 0.75) * (1.0 + uNight * 0.9);
        gl_FragColor = vec4(col, al * 0.95);
      }`,
  });
  lineMesh = new T.Mesh(g, m); lineMesh.frustumCulled = false; lineMesh.renderOrder = 6; lineMesh.visible = false; lineMesh.userData.noReflect = true; lineMesh.userData.noShadow = true; scene.add(lineMesh);
  const H = 170, bg = new T.CylinderGeometry(1.6, 2.4, H, 24, 1, true); bg.translate(0, H / 2, 0);
  beaconU = { uTime: { value: 0 }, uCol: { value: new T.Color(0xffd34d) }, uK: { value: 1 }, uNight: { value: 0 } };
  beacon = new T.Mesh(bg, new T.ShaderMaterial({
    uniforms: beaconU, transparent: true, depthWrite: false, fog: false, side: T.DoubleSide, blending: T.AdditiveBlending, toneMapped: false,
    vertexShader: 'varying float vY; void main(){ vY = position.y / 170.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `varying float vY; uniform float uTime, uK, uNight; uniform vec3 uCol;
      void main(){ float h = clamp(vY, 0.0, 1.0); float a = pow(1.0 - h, 1.35) * 0.55 + 0.05 * (1.0 - h); a *= 0.8 + 0.2 * sin(uTime * 3.0 + h * 14.0); gl_FragColor = vec4(uCol * (1.0 + uNight * 0.8), a * uK); }`,
  }));
  beacon.frustumCulled = false; beacon.renderOrder = 7; beacon.visible = false; beacon.userData.noReflect = true; beacon.userData.noShadow = true; scene.add(beacon);
}
const KIND_COL = { pick: 0xffd34d, drop: 0x35ffb0, garage: 0xff9a2e, race: 0x2fe6ff, other: 0xc79bff };
function updateWorld(now) {
  const on = navState.on && mapInfo.route.dest;
  if (!lineMesh) return;
  if (!on) { lineMesh.visible = false; beacon.visible = false; return; }
  const L = navPrefs.line ? lineAhead() : [];
  if (L.length >= 2) {
    const pa = lineMesh.geometry.attributes.position, ua = lineMesh.geometry.attributes.aUv, W = 1.45;
    let n = 0;
    for (let k = 0; k < L.length && n + 2 <= MAXV; k++) {
      const q = L[k], p0 = L[Math.max(0, k - 1)], p1 = L[Math.min(L.length - 1, k + 1)], dx = p1[0] - p0[0], dy = p1[1] - p0[1], l = Math.hypot(dx, dy) || 1, nx = dy / l, ny = -dx / l;
      for (const sd of [-1, 1]) { const x = q[0] + nx * W * sd, y = q[1] + ny * W * sd; pa.setXYZ(n, x, driveY(x, y, car.position.y) + 0.2, -y); ua.setXY(n, sd, q[2]); n++; }
    }
    pa.needsUpdate = true; ua.needsUpdate = true; lineMesh.geometry.setDrawRange(0, (n / 2 - 1) * 6); lineU.uS0.value = navState.s; lineU.uTime.value = frozenT != null ? frozenT : now / 1000; lineU.uNight.value = time.lights; lineMesh.visible = true;
  } else lineMesh.visible = false;
  const d = mapInfo.route.dest, dist = Math.hypot(st.x - d.x, st.y - d.y);
  beacon.position.set(d.x, ground(d.x, d.y) - 0.5, -d.y); beaconU.uCol.value.setHex(KIND_COL[d.kind] || KIND_COL.other); beaconU.uTime.value = now / 1000; beaconU.uNight.value = time.lights;
  const bs = Math.max(1, Math.min(7, dist / 110)); beacon.scale.set(bs, 1 + Math.min(1.2, dist / 700), bs);   // a far beacon is widened so it still shows as a column (and taller) above the buildings
  beaconU.uK.value = Math.max(0.0, Math.min(1, (dist - 12) / 50)); beacon.visible = dist > 14;
}

// ------------------------------------------------------------------------------------------------ the head-up panel
const ARROWS = {
  straight: 'M32 5 L54 30 H38 V59 H26 V30 H10 Z',
  right: 'M12 59 V32 Q12 18 26 18 H40 V6 L61 26 L40 46 V34 H30 Q26 34 26 38 V59 Z',
  left: 'M52 59 V32 Q52 18 38 18 H24 V6 L3 26 L24 46 V34 H34 Q38 34 38 38 V59 Z',
  uturn: 'M46 59 V26 Q46 7 29 7 Q12 7 12 26 V36 H2 L18 56 L34 36 H25 V26 Q25 20 29 20 Q33 20 33 26 V59 Z',
  arrive: 'M32 3 C19 3 10 13 10 25 C10 40 32 61 32 61 C32 61 54 40 54 25 C54 13 45 3 32 3 Z M32 16 A9 9 0 1 0 32.01 16 Z',
};
const CSS = `
#navhud{position:fixed;left:50%;top:calc(var(--T,8px) + 52px);transform:translateX(-50%);z-index:12;display:none;align-items:center;gap:8px;box-sizing:border-box;padding:5px 12px 5px 8px;max-width:calc(var(--vw,100vw) - 20px);min-width:210px;background:#0a0716e6;border:2px solid #19f0c8;border-radius:14px;box-shadow:0 0 14px #19f0c866;color:#fff;font-family:sans-serif;pointer-events:none;user-select:none;-webkit-user-select:none}
#navhud.on{display:flex}
body.land #navhud{top:calc(var(--T,8px) - 2px);min-width:236px;padding:3px 12px 3px 6px}
@media (max-width:760px){body.land #navhud{left:calc(var(--L,8px) + 292px);transform:none;min-width:0;max-width:calc(var(--vw,100vw) - 292px - 170px)}body.land #navarr{width:40px;height:40px}body.land #navd{font-size:22px;line-height:24px}body.land #navs{max-width:150px}}
body.port #navhud{top:calc(var(--T,8px) + 144px)}
#navarr{width:56px;height:56px;flex:none;filter:drop-shadow(0 0 5px #19f0c8)}
body.land #navarr{width:52px;height:52px}
#navarr path{fill:#19f0c8;stroke:#04332b;stroke-width:2;stroke-linejoin:round}
#navhud.near #navarr path{fill:#fff}
#navhud.near #navarr{animation:navp .5s infinite alternate}
@keyframes navp{from{transform:scale(1)}to{transform:scale(1.14)}}
#navtx{min-width:0;flex:1}
#navd{font:900 30px/32px sans-serif;letter-spacing:.5px;text-shadow:0 0 8px #19f0c8aa;white-space:nowrap}
body.land #navd{font-size:28px;line-height:29px}
#navd i{font:900 13px sans-serif;font-style:normal;color:#9ff;margin-left:6px;letter-spacing:.5px}
#navs{font:800 15px/18px sans-serif;color:#ffe9a0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:min(230px,calc(var(--vw,100vw) - 120px))}
#navr{font:700 11px/13px sans-serif;color:#b8f5e8;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
body.navon #gobanner{display:none!important}
`;
const fmt = m => m >= 950 ? (m / 1000).toFixed(1) + ' km' : (m >= 200 ? Math.round(m / 10) * 10 : m >= 40 ? Math.round(m / 5) * 5 : Math.round(m)) + ' ' + t('m');
const KLAB = { pick: 'nav_k_pick', drop: 'nav_k_drop', garage: 'nav_k_garage', race: 'nav_k_race', other: 'nav_k_other' };
function renderHud() {
  const S = navState, rh = document.getElementById('racehud'), on = S.on && !!mapInfo.route.dest && !(rh && rh.style.display === 'block');   // during a race the race HUD has its own arrow
  document.body.classList.toggle('navon', on); el.hud.classList.toggle('on', on); if (!on) { lastSig = ''; return; }
  const big = S.dir === 'arrive' ? t('nav_arrive') : S.dir === 'straight' ? fmt(S.dist) : fmt(S.dist);
  const top = S.dir === 'straight' ? t('nav_straight') : S.dir === 'arrive' ? '' : t(S.dir === 'left' ? 'nav_left' : S.dir === 'right' ? 'nav_right' : 'nav_uturn');
  const line2 = S.dir === 'straight' ? S.then : S.dir === 'arrive' ? '' : (S.street || t('nav_nostreet'));
  const line3 = t(KLAB[S.kind] || 'nav_k_other') + '  -  ' + t('nav_togo', { d: fmt(S.remain) });
  const sig = S.dir + '|' + big + '|' + top + '|' + line2 + '|' + line3 + '|' + (S.dist < 40 ? 1 : 0); if (sig === lastSig) return; lastSig = sig;
  if (el.arrDir !== S.dir) { el.arrDir = S.dir; el.path.setAttribute('d', ARROWS[S.dir] || ARROWS.straight); el.path.setAttribute('fill-rule', 'evenodd'); }
  el.hud.classList.toggle('near', S.dir !== 'straight' && S.dist < 40);
  el.d.innerHTML = (S.dir === 'arrive' ? big : big + '<i>' + top + '</i>'); el.s.textContent = line2; el.s.style.display = line2 ? '' : 'none'; el.r.textContent = line3;
}

// ------------------------------------------------------------------------------------------------ spoken directions
export const voiceAvailable = () => { try { return 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined' && speechSynthesis.getVoices().length > 0; } catch (e) { return false; } };
const voiceSubs = []; export const onVoiceReady = fn => { voiceSubs.push(fn); fn(voiceAvailable()); };
export function setVoice(on) { navPrefs.voice = !!on; data.voice = !!on; commit(); if (!on) { try { speechSynthesis.cancel(); } catch (e) { /* ignore */ } } else say(t('nav_k_other')); }
export function say(text) {
  if (!navPrefs.voice || !voiceAvailable() || audio.muted || document.hidden) return false;
  try {
    const tl = getLang() === 'tl', want = tl ? ['fil', 'tl'] : ['en'], vs = speechSynthesis.getVoices(), v = vs.find(x => want.some(p => x.lang.toLowerCase().startsWith(p)));
    const u = new SpeechSynthesisUtterance(text); u.lang = tl ? 'fil-PH' : 'en-GB'; if (v) u.voice = v; u.rate = 1.02; u.volume = Math.max(0, Math.min(1, data.vol.voice * data.vol.master));
    speechSynthesis.cancel(); speechSynthesis.speak(u); navState.said = text; return true;
  } catch (e) { return false; }
}
function speakTick() {
  const S = navState, r = mapInfo.route; if (!S.on || !r.dest) return;
  const dk = r.dest.node + ':' + r.dest.kind; if (dk !== destKey) { destKey = dk; spoken.clear(); arrivedFor = ''; }
  if (S.dir === 'arrive') { if (arrivedFor !== dk && S.dist < 30) { arrivedFor = dk; say(t('say_arrive')); } return; }
  const m = S.man; if (!m || S.dir === 'straight' && S.dist > SAY_FAR) return;
  const key = m.node + ':' + m.dir, w = m.dir === 'uturn' ? '' : t(m.dir === 'left' ? 'nav_w_left' : 'nav_w_right'), d = m.s - S.s;
  if (d <= SAY_NOW) { if (!spoken.has(key + 'n')) { spoken.add(key + 'n'); spoken.add(key + 'f'); say(m.dir === 'uturn' ? t('say_uturn') : t('say_turn', { dir: w })); } }
  else if (d <= SAY_FAR && !spoken.has(key + 'f')) { spoken.add(key + 'f'); const n = Math.max(10, Math.round(d / 10) * 10); say(m.dir === 'uturn' ? t('say_uturn_in', { n }) : m.street ? t('say_in', { n, dir: w, street: m.street }) : t('say_in_nost', { n, dir: w })); }
}

// ------------------------------------------------------------------------------------------------ frame hooks
export function initNav(scene) {
  const s = document.createElement('style'); s.textContent = CSS; document.head.appendChild(s);
  const h = document.createElement('div'); h.id = 'navhud'; h.innerHTML = '<svg id="navarr" viewBox="0 0 64 64"><path d=""/></svg><div id="navtx"><div id="navd"></div><div id="navs"></div><div id="navr"></div></div>'; document.body.appendChild(h);
  el = { hud: h, path: h.querySelector('path'), d: h.querySelector('#navd'), s: h.querySelector('#navs'), r: h.querySelector('#navr'), arrDir: '' };
  initWorld(scene); onLang(() => { lastSig = ''; });
  try { speechSynthesis.addEventListener('voiceschanged', () => { for (const f of voiceSubs) f(voiceAvailable()); }); } catch (e) { /* no speech */ }
  setTimeout(() => { for (const f of voiceSubs) f(voiceAvailable()); }, 1200);
}
let tickT = 0;
export function updateNav(dt, now) {
  navTick(); renderHud(); updateWorld(now); if (now - tickT > 200) { tickT = now; speakTick(); }
}
export const navDbg = () => lineMesh ? { vis: lineMesh.visible, range: lineMesh.geometry.drawRange.count, p0: Array.from(lineMesh.geometry.attributes.position.array.slice(0, 6)), uv0: Array.from(lineMesh.geometry.attributes.aUv.array.slice(0, 4)), s0: lineU.uS0.value, beacon: beacon.visible, bpos: beacon.position.toArray() } : null;

/** check hooks (nav2 chevron test): the ribbon's vertices + uvs, the fragment shader source, and a frozen clock so two renders differ only by the time given */
navDbg.mesh = () => { const g = lineMesh.geometry, c = g.drawRange.count / 6 * 2 + 2; return { rows: c / 2, pos: Array.from(g.attributes.position.array.slice(0, c * 3)), uv: Array.from(g.attributes.aUv.array.slice(0, c * 2)), s0: lineU.uS0.value, frag: lineMesh.material.fragmentShader, visible: lineMesh.visible }; };
navDbg.freeze = t => { frozenT = t; };
