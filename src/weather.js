// Weather (card wet): wet 0..1 (window.__game.wet).  ?wet=0..1 pins it; otherwise showers come and go.
// Falling rain is ONE drawn object (instanced-style ribbons) wrapped around the camera, drawn only while wet > 0.
import * as T from '../vendor/three.module.min.js';
import { SETTINGS } from './settings.js';
import { Q, onQuality } from './quality.js';
import { lampHeads, rainEmitters } from './reflect.js';

const qs = new URLSearchParams(location.search);
export const weather = { wet: 0, gust: 0, pinned: false, phase: 'dry', t: 0, next: 60 + Math.random() * 60 };
if (qs.has('wet') && isFinite(parseFloat(qs.get('wet')))) { weather.wet = Math.max(0, Math.min(1, parseFloat(qs.get('wet')))); weather.pinned = true; }
const W = SETTINGS.weather;
let rain = null, uni = null;

function rainGeometry(n) {
  const pos = new Float32Array(n * 4 * 3), cor = new Float32Array(n * 4 * 2), idx = new Uint32Array(n * 6);
  let s = 99; const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
  for (let i = 0; i < n; i++) {
    const x = rnd(), y = rnd(), z = rnd();
    for (let k = 0; k < 4; k++) { pos.set([x, y, z], (i * 4 + k) * 3); cor.set([k >> 1, (k & 1) ? 1 : -1], (i * 4 + k) * 2); }
    idx.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4 + 1, i * 4 + 3, i * 4 + 2], i * 6);
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.BufferAttribute(pos, 3)); g.setAttribute('aCorner', new T.BufferAttribute(cor, 2)); g.setIndex(new T.BufferAttribute(idx, 1));
  return g;
}

export function initWeather(scene, renderer) {
  uni = {
    uTime: { value: 0 }, uAlpha: { value: 0 }, uColor: { value: new T.Color(0xaabbcc) }, uView: { value: new T.Vector2(1, 1) },
    uLamp: { value: Array.from({ length: 8 }, () => new T.Vector3(0, -999, 0)) }, uLit: { value: W.lampRain }, uEm: { value: Array.from({ length: 8 }, () => new T.Vector4(0, -999, 0, 0)) }, uEmC: { value: Array.from({ length: 8 }, () => new T.Vector3()) }, uEmK: { value: W.emitterRain }, uBox: { value: new T.Vector3(...W.rainBox) }, uSpeed: { value: W.rainSpeed }, uSlant: { value: W.rainSlant }, uLen: { value: W.rainLength }, uWidth: { value: W.rainWidth },
    uWindV: { value: new T.Vector2() }, uWindO: { value: new T.Vector2() }, uBeamP: { value: new T.Vector4(0, -999, 0, 0) }, uBeamD: { value: new T.Vector3(0, 0, -1) },
  };
  const mat = new T.ShaderMaterial({
    uniforms: uni, transparent: true, depthWrite: false, fog: false,
    vertexShader: `
      uniform float uTime, uSpeed, uSlant, uLen, uWidth, uAlpha; uniform vec3 uBox; uniform vec2 uWindV, uWindO; uniform vec4 uBeamP; uniform vec3 uBeamD; uniform vec2 uView; uniform vec3 uLamp[8]; uniform float uLit; uniform vec4 uEm[8]; uniform vec3 uEmC[8]; uniform float uEmK; varying vec3 vEmC;
      attribute vec2 aCorner; varying float vA; varying float vLit; varying float vC;
      void main() {
        vec3 s = position, c = cameraPosition;
        // rain2: three depths of rain in one object. NEAR drops (22 %): fast, long, wide and bright, streaking past the lens. FAR drops (40 %): fine, slow, short, dim; they follow gusts more.
        // Gusts (uWindV, integrated into uWindO so the drops never jump) lean every drop the same way, far ones more, and the lean changes the streak angle.
        float lay = fract(s.y * 5.37 + s.x * 2.11), near = step(0.82, lay), far = 1.0 - step(0.4, lay);
        float spd = uSpeed * (0.8 + 0.4 * fract(s.x * 7.31)) * mix(mix(1.0, 0.72, far), 1.38, near);
        float lean = mix(mix(1.0, 1.35, far), 0.8, near);
        vec2 wv = (vec2(uSlant, 0.0) + uWindV) * lean;
        vec3 dir = normalize(vec3(wv.x, -spd, wv.y));
        vec3 q = s * uBox + vec3(uWindO.x * lean, -spd * uTime, uWindO.y * lean) + vec3(uSlant * uTime * lean, 0.0, 0.0);
        vec3 wp = c + mod(q - c + 0.5 * uBox, uBox) - 0.5 * uBox;
        float lv = fract(s.z * 9.1); vec3 tail = wp - dir * uLen * mix(mix(1.0, 0.55, far), 2.5, near) * (0.45 + 1.5 * lv * lv);   // near: long streaks; far: short
        float dd = length(wp - c), dK = smoothstep(2.0, 38.0, dd);   // rain2 (outside judge: every streak the same width at every depth): thickness and brightness fall with distance, near drops are fat and soft
        float wMul = mix(mix(1.0, 0.6, far), 1.4, near) * mix(2.4, 0.5, dK);
        vec4 ch = projectionMatrix * viewMatrix * vec4(wp, 1.0), ct = projectionMatrix * viewMatrix * vec4(tail, 1.0);
        vec4 cp = mix(ch, ct, aCorner.x);
        vec2 sd = (ch.xy / ch.w - ct.xy / ct.w) * uView; float l = length(sd);
        sd = l > 1e-4 ? sd / l : vec2(0.0, 1.0);
        vec2 perp = vec2(-sd.y, sd.x) / uView * uWidth * wMul * aCorner.y;
        gl_Position = cp + vec4(perp * cp.w, 0.0, 0.0); vC = aCorner.y;
        float edge = length((wp - c) / (0.5 * uBox));
        float lit = 0.0;   // rain inside a street lamp's cone is bright and warm
        for (int i = 0; i < 8; i++) { vec3 d = wp - uLamp[i]; float below = -d.y; if (below > 0.0 && below < 8.5) lit += (1.0 - smoothstep(0.0, 1.0, length(d.xz) / (0.9 + 0.5 * below))) * (1.0 - below / 8.5); }
        { vec3 d = wp - uBeamP.xyz; float al = dot(d, uBeamD); if (uBeamP.w > 0.0 && al > 1.0 && al < 26.0) { float pr = length(d - uBeamD * al); lit += uBeamP.w * (1.0 - smoothstep(0.0, 0.35 + 0.16 * al, pr)) * (1.0 - al / 26.0) * 1.4; } }   // rain in the player's headlight beam
        vLit = min(lit, 1.0);
        vec3 em = vec3(0.0);   // rain near a neon sign / shop glow picks up its colour
        for (int i = 0; i < 8; i++) { vec3 d = wp - uEm[i].xyz; float up = d.y; if (uEm[i].y > -900.0 && up > -0.5 && up < uEm[i].w + 3.0) em += uEmC[i] * (1.0 - smoothstep(0.0, 1.0, length(d.xz) / (4.0 + 0.7 * max(up, 0.0)))); }
        vEmC = em * uEmK;
        vA = uAlpha * (1.0 - smoothstep(0.55, 1.0, edge)) * (0.2 + 0.8 * fract(s.y * 13.7 + s.x * 3.3)) * mix(mix(1.0, 0.4, far), 1.05, near) * (1.0 - 0.5 * aCorner.x) * mix(1.2, 0.55, dK) * (1.0 + uLit * vLit) * (1.0 + 0.8 * min(dot(vEmC, vec3(0.33)), 3.0));
      }`,
    fragmentShader: `uniform vec3 uColor; varying float vA; varying float vLit; varying vec3 vEmC; varying float vC; void main() { vec3 c = mix(uColor, vec3(1.0, 0.86, 0.55), vLit * 0.8); c = mix(c, normalize(vEmC + 0.001) * 1.1 + 0.25, clamp(dot(vEmC, vec3(1.0)) * 0.5, 0.0, 0.85)); gl_FragColor = vec4(c, min(vA, 1.0) * (1.0 - 0.75 * vC * vC)); }`,
  });
  let cur = -1;
  onQuality(() => {
    const n = Q.cfg.rain; if (n === cur) return; cur = n;
    if (rain) { rain.geometry.dispose(); rain.geometry = rainGeometry(n); return; }
    rain = new T.Mesh(rainGeometry(n), mat); rain.frustumCulled = false; rain.renderOrder = 20; rain.visible = false; rain.userData.noReflect = true;
    scene.add(rain);
  });
  const sz = new T.Vector2();
  weather.syncView = () => { renderer.getDrawingBufferSize(sz); uni.uView.value.copy(sz); };
}

let lampT = 0, lampOnce = true;
function pickLamps(camera) {   // nearest 8 lamp heads to the camera, twice a second
  const c = camera.position, best = [];
  for (let i = 0; i < lampHeads.length; i += 3) { const dx = lampHeads[i] - c.x, dz = lampHeads[i + 2] - c.z, d = dx * dx + dz * dz; if (d < 2500) best.push([d, i]); }
  best.sort((a, b) => a[0] - b[0]);
  for (let k = 0; k < 8; k++) { const E = rainEmitters[k]; uni.uEm.value[k].set(E.x, E.y, E.z, E.h); uni.uEmC.value[k].set(E.r, E.g, E.b); }
  const U = uni.uLamp.value;
  for (let k = 0; k < 8; k++) { if (best[k]) U[k].set(lampHeads[best[k][1]], lampHeads[best[k][1] + 1], lampHeads[best[k][1] + 2]); else U[k].set(0, -999, 0); }
}
// rain2 gusts: a slow wind (two sine waves with unrelated periods, so it never repeats visibly) plus short sharp gusts; weather.gust 0..1 is read by the sound
const wind = { x: 0, z: 0, t: Math.random() * 100 };
export function updateWeather(dt, camera, fogColor, lights, beam) {
  if (!weather.pinned) {
    weather.t += dt;
    if (weather.phase === 'dry' && weather.t > weather.next) { weather.phase = 'up'; weather.t = 0; }
    else if (weather.phase === 'up') { weather.wet = Math.min(1, weather.t / W.rampUp); if (weather.t >= W.rampUp) { weather.phase = 'hold'; weather.t = 0; weather.next = W.holdMin + Math.random() * (W.holdMax - W.holdMin); } }
    else if (weather.phase === 'hold' && weather.t > weather.next) { weather.phase = 'down'; weather.t = 0; }
    else if (weather.phase === 'down') { weather.wet = Math.max(0, 1 - weather.t / W.rampDown); if (weather.t >= W.rampDown) { weather.phase = 'dry'; weather.t = 0; weather.next = W.dryMin + Math.random() * (W.dryMax - W.dryMin); } }
  }
  if (!rain) return;
  rain.visible = weather.wet > 0.01;
  if (!rain.visible) { weather.gust = 0; return; }
  weather.syncView();
  lampT += dt; if (lampT > 0.5 || lampOnce) { lampT = 0; lampOnce = false; pickLamps(camera); }
  wind.t += dt; const wt = wind.t, g1 = Math.sin(wt * 0.21) * 0.6 + Math.sin(wt * 0.57 + 1.3) * 0.4, g2 = Math.max(0, Math.sin(wt * 0.13 + 2.0) * Math.sin(wt * 0.31)) ** 2;
  weather.gust = Math.min(1, Math.abs(g1) * 0.5 + g2 * 1.4);
  const wvx = (g1 * 2.4 + g2 * 5.5) * weather.wet, wvz = (Math.sin(wt * 0.17 + 0.7) * 1.2 + g2 * 2.0) * weather.wet;
  uni.uWindV.value.set(wvx, wvz); uni.uWindO.value.x += wvx * dt; uni.uWindO.value.y += wvz * dt;
  if (beam && beam.k > 0) { uni.uBeamP.value.set(beam.x, beam.y, beam.z, beam.k); uni.uBeamD.value.set(beam.dx, 0, beam.dz); } else uni.uBeamP.value.w = 0;
  uni.uTime.value += dt; uni.uAlpha.value = W.rainAlpha * Math.min(1, weather.wet * 1.4);
  uni.uColor.value.copy(fogColor).multiplyScalar(1.25).addScalar(0.07 + 0.16 * lights);
}
