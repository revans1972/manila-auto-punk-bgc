// Sound (card m17): everything is synthesised with WebAudio - no files, no downloads. Settings: SETTINGS.audio.
// The AudioContext is created on the first touch / key press (browsers block it before that); if it stays blocked nothing throws.
// Voices: 4 player horns (HORN button / key H, long-press the button to change), engine hum that rises with speed, tyre hiss,
// crash thump, rain noise when wet, distant traffic bed, and traffic vehicles that honk now and then (volume by distance).
import { SETTINGS } from './settings.js';
import { tr } from './i18n.js';
import { st } from './car.js';
import { keys } from './controls.js';
import { weather } from './weather.js';
import { data } from './save.js';
import { rivals } from './traffic.js';
import { coverAt } from './dripreg.js';

const A = SETTINGS.audio;
import { owns, effects } from './wallet.js';
const hornOk = i => i < 2 || owns('horns');   // AIR HORN and ICE-CREAM CART come with the HORN SET (data/shop.js)
const nextHorn = () => { let i = audio.horn; for (let k = 0; k < A.horns.length; k++) { i = (i + 1) % A.horns.length; if (hornOk(i)) return i; } return 0; };
/** master gain = base loudness x shop effects x the MENU sliders MASTER and ENGINE + EFFECTS (nav1; saved in save.js) - the mute button still silences everything */
const level = () => (audio.muted ? 0 : A.volume * effects().volume * data.vol.master * data.vol.fx);
export function applyVolume() { if (master) master.gain.value = level(); }
export const audio = { ctx: null, state: 'none', muted: false, horn: 0, hornDown: false, nodes: 0, honks: 0, trafficHonks: 0, peak: 0, rms: 0 };
let master, analyser, fbuf, noiseW, noiseB, eng, tyre, rain, roadRain, bed, pingT = 0, cover = 0, coverT = 0, lastCrashes = 0, honkTimer = 3, voices = [];
try { const o = JSON.parse(localStorage.getItem(A.storeKey)); if (o) { audio.muted = !!o.muted; audio.horn = Math.max(0, Math.min(A.horns.length - 1, o.horn | 0)); } } catch (e) {}
const save = () => { try { localStorage.setItem(A.storeKey, JSON.stringify({ muted: audio.muted, horn: audio.horn })); } catch (e) {} };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

function node(n) { audio.nodes++; return n; }
function noiseBuf(c, brown) {
  const b = c.createBuffer(1, c.sampleRate * 2, c.sampleRate), d = b.getChannelData(0); let l = 0;
  for (let i = 0; i < d.length; i++) { const w = Math.random() * 2 - 1; if (brown) { l = (l + 0.02 * w) / 1.02; d[i] = l * 3.5; } else d[i] = w; }
  return b;
}
function loopNoise(buf, type, freq, q, gain) {
  const c = audio.ctx, s = node(c.createBufferSource()); s.buffer = buf; s.loop = true;
  const f = node(c.createBiquadFilter()); f.type = type; f.frequency.value = freq; f.Q.value = q;
  const g = node(c.createGain()); g.gain.value = gain; s.connect(f); f.connect(g); g.connect(master); s.start();
  return { s, f, g };
}

function build() {
  const c = audio.ctx;
  master = node(c.createGain()); master.gain.value = level();
  analyser = node(c.createAnalyser()); analyser.fftSize = 1024; fbuf = new Float32Array(analyser.fftSize);
  master.connect(analyser); analyser.connect(c.destination);
  noiseW = noiseBuf(c, false); noiseB = noiseBuf(c, true);
  // engine: sawtooth + half-speed square through a low-pass
  const f = node(c.createBiquadFilter()); f.type = 'lowpass'; f.frequency.value = A.engine.cutoff; f.Q.value = 2;
  const g = node(c.createGain()); g.gain.value = 0; const o1 = node(c.createOscillator()), o2 = node(c.createOscillator());
  o1.type = 'sawtooth'; o2.type = 'square'; o1.frequency.value = o2.frequency.value = A.engine.base;
  const g2 = node(c.createGain()); g2.gain.value = 0.5; o1.connect(f); o2.connect(g2); g2.connect(f); f.connect(g); g.connect(master); o1.start(); o2.start();
  eng = { o1, o2, f, g, hz: A.engine.base };
  tyre = loopNoise(noiseW, 'bandpass', 1800, 0.6, 0);
  rain = loopNoise(noiseW, 'highpass', 2500, 0.5, 0);
  roadRain = loopNoise(noiseB, 'bandpass', 700, 0.5, 0);   // rain2: rain on the road and the pavement: a low patter under the hiss
  bed = loopNoise(noiseB, 'lowpass', 380, 0.4, A.bed.gain);
}

/** Create (or resume) the AudioContext. Called from the first user gesture; safe to call again; never throws. */
export function startAudio() {
  try {
    if (!audio.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext; if (!AC) { audio.state = 'unsupported'; return; }
      audio.ctx = new AC(); build();
    }
    if (audio.ctx.state !== 'running') { const p = audio.ctx.resume(); if (p && p.catch) p.catch(() => {}); }
    audio.state = audio.ctx.state;
  } catch (e) { audio.state = 'error: ' + (e && e.message); }
}

// ---- horn voices: each returns { stop(t) } and silences itself after `life` seconds if given ----
function voice(kind, vol, life) {
  const c = audio.ctx, t0 = c.currentTime, out = node(c.createGain()), oscs = [];
  out.gain.setValueAtTime(0.0001, t0); out.gain.exponentialRampToValueAtTime(vol, t0 + 0.025); out.connect(master);
  const lp = node(c.createBiquadFilter()); lp.type = 'lowpass'; lp.connect(out);
  const osc = (type, hz, g = 1, dest = lp) => { const o = node(c.createOscillator()), gg = node(c.createGain()); o.type = type; o.frequency.value = hz; gg.gain.value = g; o.connect(gg); gg.connect(dest); o.start(t0); oscs.push(o); return o; };
  if (kind === 0) { lp.frequency.value = 2200; osc('sawtooth', 420, 0.5); osc('sawtooth', 530, 0.5); osc('square', 211, 0.18); }   // classic car honk: two close notes
  else if (kind === 1) {   // jeepney two-tone: alternating high/low
    lp.frequency.value = 2600; const a = osc('square', 466, 0.4), b = osc('square', 349, 0.4); osc('sawtooth', 233, 0.2);
    for (let k = 0; k < 40; k++) { const t = t0 + k * 0.32; a.frequency.setValueAtTime(k % 2 ? 349 : 466, t); b.frequency.setValueAtTime(k % 2 ? 292 : 349, t); }
  } else if (kind === 2) {   // air horn: stacked saws, big and rough
    lp.frequency.value = 3000; osc('sawtooth', 311, 0.4); osc('sawtooth', 370, 0.35); osc('sawtooth', 466, 0.3); osc('square', 156, 0.3);
    const n = node(c.createBufferSource()); n.buffer = noiseW; n.loop = true; const ng = node(c.createGain()); ng.gain.value = 0.05; n.connect(ng); ng.connect(out); n.start(t0); oscs.push(n);
  } else {   // ice-cream cart: a little tune on a bright triangle + square, repeated while held
    lp.frequency.value = 3400; const o = osc('triangle', A.melody[0] || 392, 0.7), q = osc('square', 392, 0.12), N = A.melody, L = A.noteLen;
    for (let k = 0; k < N.length * 6; k++) { const hz = N[k % N.length], t = t0 + k * L; o.frequency.setValueAtTime(hz || 1, t); q.frequency.setValueAtTime((hz || 1) * 2, t); out.gain.setValueAtTime(hz ? vol : 0.0001, t + 0.004); }
  }
  const v = { kind, t0, stop(fade = 0.07) { const t = c.currentTime; try { out.gain.cancelScheduledValues(t); out.gain.setValueAtTime(Math.max(0.0001, out.gain.value), t); out.gain.exponentialRampToValueAtTime(0.0001, t + fade); oscs.forEach(o => o.stop(t + fade + 0.02)); } catch (e) {} v.dead = true; } };
  if (life) setTimeout(() => v.stop(0.08), life * 1000);
  voices.push(v); if (voices.length > 12) voices = voices.filter(x => !x.dead);
  return v;
}

let mine = null, btn = null, lit = false, pressT = 0, longTimer = 0, longDone = false;
function hornOn() {
  startAudio(); if (!audio.ctx || audio.hornDown) return;
  audio.hornDown = true; st.honkAt = performance.now(); audio.honks++; longDone = false;
  if (audio.ctx.state === 'running') mine = voice(audio.horn, 1);
  setLit(true);
  clearTimeout(longTimer); longTimer = setTimeout(() => { if (!audio.hornDown) return; longDone = true; if (mine) mine.stop(0.03); setHorn(nextHorn()); if (audio.ctx.state === 'running') mine = voice(audio.horn, 1); }, A.longPressMs);
}
export function stuckHorn(sec = 1) { hornOn(); setTimeout(hornOff, sec * 1000); }   // nav2: a broken-down vehicle's horn sticks for a second
function hornOff() { if (!audio.hornDown) return; audio.hornDown = false; clearTimeout(longTimer); if (mine) { mine.stop(); mine = null; } setLit(false); }
function setLit(b) { lit = b; if (btn) { btn.classList.toggle('on', b); } }
export function setHorn(i) {
  audio.horn = clamp(i | 0, 0, A.horns.length - 1); save();
  if (btn) btn.dataset.horn = A.horns[audio.horn]; const lab = document.getElementById('hornlab'); if (lab) { lab.textContent = A.horns[audio.horn]; lab.classList.add('on'); clearTimeout(lab._t); lab._t = setTimeout(() => lab.classList.remove('on'), 1600); }
  document.querySelectorAll('.ghorn').forEach((e, k) => e.classList.toggle('sel', k === audio.horn));
}
/** garage panel: choose a horn and let the player hear it */
export function previewHorn(i) { if (!hornOk(i)) return false; setHorn(i); startAudio(); if (audio.ctx && audio.ctx.state === 'running') voice(audio.horn, 1, 0.9); }
export function setMuted(m) {
  audio.muted = !!m; save(); if (master) master.gain.setTargetAtTime(level(), audio.ctx.currentTime, 0.03);
  const b = document.getElementById('sndb'); if (b) { b.textContent = audio.muted ? tr('snd_muted') : tr('snd'); b.classList.toggle('off', audio.muted); }
}

/** a traffic vehicle honks; volume falls with distance from the player */
function trafficHonk(c) {
  const d = Math.hypot(c.x - st.x, c.y - st.y); if (d > A.honk.range || voices.filter(v => !v.dead && v !== mine).length >= A.honk.maxAtOnce) return;
  const vol = A.honk.gain / (1 + Math.pow(d / A.honk.ref, 1.6));
  const kind = c.kind === 'jeepney' ? 1 : c.kind === 'bus' ? 2 : c.kind === 'tricycle' ? (Math.random() < 0.5 ? 3 : 0) : 0;
  voice(kind, vol, kind === 3 ? 1.4 : 0.22 + Math.random() * 0.35); audio.trafficHonks++;
}

const css = `
#hornlab{position:fixed;left:50%;top:24%;transform:translateX(-50%);font:800 13px sans-serif;color:#ffe9b8;background:#000b;border:1px solid #ffb020;border-radius:12px;padding:4px 12px;opacity:0;pointer-events:none;transition:opacity .25s;z-index:14}#hornlab.on{opacity:1}
#sndb{position:fixed;top:148px;right:max(8px,env(safe-area-inset-right,0px));min-width:46px;height:28px;padding:0 8px;box-sizing:border-box;border-radius:8px;background:#7affc833;border:2px solid #7affc8;color:#d8ffee;text-align:center;line-height:24px;font-weight:bold;font-size:11px;user-select:none;-webkit-user-select:none;touch-action:manipulation;z-index:20}#sndb.off{background:#ff555533;border-color:#ff5555;color:#ffd0d0}`;

export function initAudio() {
  const stl = document.createElement('style'); stl.textContent = css; document.head.appendChild(stl);
  btn = document.createElement('div'); btn.id = 'hornb'; btn.textContent = tr('ui_horn'); document.body.appendChild(btn);
  const lab = document.createElement('div'); lab.id = 'hornlab'; document.body.appendChild(lab);
  const sb = document.createElement('div'); sb.id = 'sndb'; document.body.appendChild(sb);
  const down = e => { e.preventDefault(); e.stopPropagation(); try { btn.setPointerCapture && e.pointerId != null && btn.setPointerCapture(e.pointerId); } catch (x) {} hornOn(); };
  const up = e => { e.preventDefault(); hornOff(); };
  btn.addEventListener('pointerdown', down); btn.addEventListener('pointerup', up); btn.addEventListener('pointercancel', up); btn.addEventListener('lostpointercapture', up);
  btn.addEventListener('contextmenu', e => e.preventDefault());
  let t = 0; sb.addEventListener('pointerdown', e => { e.preventDefault(); e.stopPropagation(); const n = Date.now(); if (n - t < 250) return; t = n; startAudio(); setMuted(!audio.muted); });
  addEventListener('keydown', e => { if ((e.key === 'h' || e.key === 'H') && !e.repeat) hornOn(); if ((e.key === 'm' || e.key === 'M') && !e.repeat) { startAudio(); setMuted(!audio.muted); } });
  addEventListener('keyup', e => { if (e.key === 'h' || e.key === 'H') hornOff(); });
  for (const ev of ['pointerdown', 'touchstart', 'keydown', 'mousedown']) addEventListener(ev, () => { if (!audio.ctx || audio.ctx.state !== 'running') startAudio(); }, { capture: true, passive: true });
  setHorn(audio.horn); setMuted(audio.muted);
}

let carCool = 0;
/** per frame: engine, tyres, rain, traffic bed, crash thump, traffic honks, analyser reading */
export function updateAudio(dt) {
  const c = audio.ctx; if (!c) return; audio.state = c.state; if (c.state !== 'running') return;
  const t = c.currentTime, v = Math.abs(st.v), E = A.engine, thr = keys.up || keys.gas || st.boostT > 0 ? 1 : 0;
  const gear = Math.min(4, Math.floor(v / E.gearEvery)), hz = E.base + gear * E.gearStep + (v - gear * E.gearEvery) * E.perMs * 0.6 + thr * 7;
  eng.hz += (hz - eng.hz) * Math.min(1, dt * 9);
  eng.o1.frequency.setTargetAtTime(eng.hz, t, 0.05); eng.o2.frequency.setTargetAtTime(eng.hz * 0.5, t, 0.05);
  eng.f.frequency.setTargetAtTime(E.cutoff + v * E.cutoffPerMs + thr * 120, t, 0.08);
  eng.g.gain.setTargetAtTime(E.idle + (E.drive - E.idle) * Math.min(1, v / 12) * 0.6 + thr * (E.drive - E.idle) * 0.5, t, 0.08);
  const sp = Math.min(1, v / A.tyre.maxMs), slip = Math.min(1, Math.abs(st.turn) * v / 14);
  tyre.g.gain.setTargetAtTime(A.tyre.gain * (sp * sp * 0.8 + slip * 0.5), t, 0.1); tyre.f.frequency.setTargetAtTime(1200 + v * 70, t, 0.1);
  // rain2: rain on the open street = hiss (high noise) + patter on the road; under an awning, a deck or an eave the hiss is shut out and the roof drums instead (tin pings).
  // Gusts push the whole thing up a little. All of it goes through master, so the menu sliders (MASTER, EFFECTS) apply.
  if ((coverT -= dt) <= 0) { coverT = 0.25; cover = coverAt(st.x, -st.y); }
  const wsq = weather.wet * weather.wet, gust = 1 + 0.35 * (weather.gust || 0);
  rain.g.gain.setTargetAtTime(A.rain.gain * wsq * gust * (1 - 0.55 * cover), t, 0.4);
  roadRain.g.gain.setTargetAtTime(A.rain.gain * 0.9 * wsq * (0.6 + Math.min(1, v / 14) * 0.7) * (1 - 0.3 * cover), t, 0.4);
  if (weather.wet > 0.12 && (pingT -= dt) <= 0) {
    pingT = 1 / ((9 + 36 * cover) * (0.4 + weather.wet) * (0.8 + 0.4 * Math.random()));
    const g = node(c.createGain()), f = node(c.createBiquadFilter()), s = node(c.createBufferSource());
    s.buffer = noiseW; f.type = 'bandpass'; f.frequency.value = 900 + Math.random() * 3200; f.Q.value = 7;
    const vol = A.rain.gain * 0.45 * wsq * (0.18 + 1.5 * cover) * (0.5 + Math.random());
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0008, t + 0.05 + 0.06 * Math.random());
    s.connect(f); f.connect(g); g.connect(master); s.start(t, Math.random() * 1.8, 0.14);
  }
  let near = 0; for (const r of rivals) if (r.e && Math.hypot(r.x - st.x, r.y - st.y) < A.bed.near) near++;
  bed.g.gain.setTargetAtTime(A.bed.gain + near * A.bed.perCar, t, 0.5);
  if (st.crashes !== lastCrashes) { if (st.crashes > lastCrashes) thump(); lastCrashes = st.crashes; }
  honkTimer -= dt;
  if (honkTimer <= 0) { honkTimer = A.honk.minGap + Math.random() * (A.honk.maxGap - A.honk.minGap); const live = rivals.filter(r => r.e && Math.hypot(r.x - st.x, r.y - st.y) < A.honk.range); if (live.length) trafficHonk(live[Math.floor(Math.random() * live.length)]); }
  if ((carCool -= dt) <= 0) { carCool = 0.1; analyser.getFloatTimeDomainData(fbuf); let pk = 0, s = 0; for (const x of fbuf) { const a = Math.abs(x); if (a > pk) pk = a; s += x * x; } audio.peak = Math.max(pk, audio.peak * 0.9); audio.rms = Math.sqrt(s / fbuf.length); audio.max = Math.max(audio.max || 0, pk); }
}

function thump() {
  const c = audio.ctx, t = c.currentTime, o = node(c.createOscillator()), g = node(c.createGain());
  o.type = 'sine'; o.frequency.setValueAtTime(130, t); o.frequency.exponentialRampToValueAtTime(34, t + 0.35);
  g.gain.setValueAtTime(A.crash.gain, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.5); o.connect(g); g.connect(master); o.start(t); o.stop(t + 0.55);
  const n = node(c.createBufferSource()); n.buffer = noiseW; const f = node(c.createBiquadFilter()); f.type = 'lowpass'; f.frequency.setValueAtTime(1600, t); f.frequency.exponentialRampToValueAtTime(120, t + 0.3);
  const ng = node(c.createGain()); ng.gain.setValueAtTime(A.crash.gain * 0.7, t); ng.gain.exponentialRampToValueAtTime(0.001, t + 0.35); n.connect(f); f.connect(ng); ng.connect(master); n.start(t); n.stop(t + 0.4);
}
/** A pedestrian's short shout ("hoy!"): sawtooth voice through two vowel filters, pitch falls; louder when closer. Does nothing until audio is unlocked. */
export function shout(dist, female, seed) {
  const c = audio.ctx; if (!c || c.state !== 'running' || !master || audio.muted) return;
  const vol = Math.max(0, 1 - dist / 32) * SETTINGS.people.shoutGain; if (vol < 0.02) return;
  const t = c.currentTime, f0 = (female ? 300 : 150) * (0.92 + (seed % 7) * 0.025), o = node(c.createOscillator()), g = node(c.createGain());
  o.type = 'sawtooth'; o.frequency.setValueAtTime(f0 * 1.25, t); o.frequency.exponentialRampToValueAtTime(f0 * 0.8, t + 0.34);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.04); g.gain.exponentialRampToValueAtTime(0.001, t + 0.36);
  for (const [fq, q, k] of [[560, 5, 1], [1050, 7, 0.55]]) { const f = node(c.createBiquadFilter()); f.type = 'bandpass'; f.frequency.value = fq; f.Q.value = q; const kg = node(c.createGain()); kg.gain.value = k; o.connect(f); f.connect(kg); kg.connect(g); }
  g.connect(master); o.start(t); o.stop(t + 0.4);
}

/** 'ka-ching': two bright bell notes and a tick, for a fare paid (rides.js). Does nothing until audio is unlocked; obeys the mute button. */
export function kaching() {
  audio.kaching = (audio.kaching || 0) + 1;   // counted even when the browser has not unlocked audio (check scripts)
  const c = audio.ctx; if (!c || c.state !== 'running' || !master || audio.muted) return;
  const t = c.currentTime;
  [[1318.5, 0, 0.5], [1760, 0.09, 0.9]].forEach(([f, d, len]) => {
    for (const [mul, k] of [[1, 0.22], [2.76, 0.07]]) { const o = node(c.createOscillator()), g = node(c.createGain()); o.type = 'sine'; o.frequency.value = f * mul; g.gain.setValueAtTime(0.0001, t + d); g.gain.exponentialRampToValueAtTime(k, t + d + 0.012); g.gain.exponentialRampToValueAtTime(0.0008, t + d + len); o.connect(g); g.connect(master); o.start(t + d); o.stop(t + d + len + 0.05); }
  });
  const n = node(c.createBufferSource()); n.buffer = noiseW; const f = node(c.createBiquadFilter()); f.type = 'highpass'; f.frequency.value = 5000; const ng = node(c.createGain()); ng.gain.setValueAtTime(0.16, t); ng.gain.exponentialRampToValueAtTime(0.001, t + 0.06); n.connect(f); f.connect(ng); ng.connect(master); n.start(t); n.stop(t + 0.08);
}
/** m48: a crammed tricycle laughs: 4-5 short "ha"s that fall in pitch (sawtooth through two vowel formants, like animalNoise), or a hen's cluck from the sack on the back rack.
 *  loudness 0..1. Counted in audio.laughs even before audio unlocks (check scripts); obeys the mute button. */
export function laugh(loudness = 0.5) {
  audio.laughs = (audio.laughs || 0) + 1;
  const c = audio.ctx; if (!c || c.state !== 'running' || !master || audio.muted) return;
  if (Math.random() < 0.3) { animalNoise('hen', 0.25 + 0.3 * loudness); return; }
  const t = c.currentTime, vol = 0.035 + 0.09 * Math.max(0, Math.min(1, loudness)), n = 4 + Math.floor(Math.random() * 2), f0 = 230 + Math.random() * 120;
  for (let i = 0; i < n; i++) {
    const o = node(c.createOscillator()), g = node(c.createGain()), t0 = t + i * 0.13, hz = f0 * (1 - i * 0.07);
    o.type = 'sawtooth'; o.frequency.setValueAtTime(hz * 1.15, t0); o.frequency.exponentialRampToValueAtTime(hz, t0 + 0.09);
    g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(vol * (1 - i * 0.12), t0 + 0.02); g.gain.exponentialRampToValueAtTime(0.0005, t0 + 0.1);
    for (const [fq, q, k] of [[800, 4, 1], [1250, 6, 0.6]]) { const f = node(c.createBiquadFilter()); f.type = 'bandpass'; f.frequency.value = fq; f.Q.value = q; const kg = node(c.createGain()); kg.gain.value = k; o.connect(f); f.connect(kg); kg.connect(g); }
    g.connect(master); o.start(t0); o.stop(t0 + 0.12);
  }
}
export const audioDbg = { audio, thump: () => { startAudio(); if (audio.ctx) thump(); }, trafficHonk: () => { const r = rivals.find(x => x.e); if (r) trafficHonk(r); }, level: () => ({ peak: audio.peak, rms: audio.rms, max: audio.max || 0 }), hornOn, hornOff, setHorn, setMuted, startAudio };

/** Animal noises made in code (m40; used by roofanimals.js and the market loads): 'cockerel' crow (four rising/falling notes), 'hen' cluck, 'grunt' (low pig oink),
 *  'squeal' (pig squeal, higher and longer). loudness 0..1 = how hard the jolt was. Counted in audio.animals even before audio unlocks (check scripts); obeys the mute button. */
export function animalNoise(kind, loudness = 0.3) {
  audio.animals = (audio.animals || 0) + 1; audio.animalLast = kind;
  const c = audio.ctx; if (!c || c.state !== 'running' || !master || audio.muted) return;
  const t = c.currentTime, vol = 0.05 + 0.2 * Math.max(0, Math.min(1, loudness));
  // one voice: sawtooth through two formant filters, pitch path [[time, hz], ...], gain bump over [t0, t1]
  const voice = (t0, dur, path, g0, formants, vib = 0) => {
    const o = node(c.createOscillator()), g = node(c.createGain()); o.type = 'sawtooth';
    o.frequency.setValueAtTime(path[0][1], t + t0); for (const [d, hz] of path.slice(1)) o.frequency.exponentialRampToValueAtTime(hz, t + t0 + d);
    if (vib) { const l = node(c.createOscillator()), lg = node(c.createGain()); l.frequency.value = vib; lg.gain.value = path[0][1] * 0.06; l.connect(lg); lg.connect(o.frequency); l.start(t + t0); l.stop(t + t0 + dur + 0.05); }
    g.gain.setValueAtTime(0.0001, t + t0); g.gain.exponentialRampToValueAtTime(g0, t + t0 + 0.03); g.gain.setValueAtTime(g0, t + t0 + dur * 0.7); g.gain.exponentialRampToValueAtTime(0.0005, t + t0 + dur);
    for (const [fq, q, k] of formants) { const f = node(c.createBiquadFilter()); f.type = 'bandpass'; f.frequency.value = fq; f.Q.value = q; const kg = node(c.createGain()); kg.gain.value = k; o.connect(f); f.connect(kg); kg.connect(g); }
    g.connect(master); o.start(t + t0); o.stop(t + t0 + dur + 0.05);
  };
  if (kind === 'cockerel') {   // cock-a-doodle-DOO: rise, drop, rise, long falling note
    const F = [[1300, 6, 1], [2600, 8, 0.5]];
    voice(0, 0.2, [[0, 620], [0.2, 880]], vol, F); voice(0.22, 0.14, [[0, 900], [0.14, 700]], vol * 0.9, F); voice(0.38, 0.18, [[0, 760], [0.18, 1050]], vol, F); voice(0.58, 0.7, [[0, 1100], [0.08, 1180], [0.7, 640]], vol * 1.1, F, 9);
  } else if (kind === 'hen') { for (let i = 0; i < 3; i++) voice(i * 0.1, 0.07, [[0, 700 + i * 60], [0.07, 520]], vol * 0.7, [[1500, 6, 1]]); }
  else if (kind === 'grunt') { voice(0, 0.22, [[0, 150], [0.22, 95]], vol * 1.1, [[420, 4, 1], [900, 5, 0.4]], 28); voice(0.26, 0.2, [[0, 140], [0.2, 90]], vol, [[420, 4, 1], [900, 5, 0.4]], 28); }
  else if (kind === 'squeal') { voice(0, 0.75, [[0, 650], [0.2, 1500], [0.45, 1100], [0.75, 780]], vol * 0.9, [[1700, 5, 1], [3000, 6, 0.5]], 14); voice(0.05, 0.6, [[0, 330], [0.6, 400]], vol * 0.4, [[800, 4, 1]], 20); }
}
