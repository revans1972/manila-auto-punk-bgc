// Weather (card wet): wet 0..1 (window.__game.wet).  ?wet=0..1 pins it; otherwise showers come and go.
// Falling rain is ONE drawn object (instanced-style ribbons) wrapped around the camera, drawn only while wet > 0.
import * as T from '../vendor/three.module.min.js';
import { SETTINGS } from './settings.js';
import { Q, onQuality } from './quality.js';
import { lampHeads, rainEmitters } from './reflect.js';

const qs = new URLSearchParams(location.search);
export const weather = { wet: 0, pinned: false, phase: 'dry', t: 0, next: 60 + Math.random() * 60 };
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
  };
  const mat = new T.ShaderMaterial({
    uniforms: uni, transparent: true, depthWrite: false, fog: false,
    vertexShader: `
      uniform float uTime, uSpeed, uSlant, uLen, uWidth, uAlpha; uniform vec3 uBox; uniform vec2 uView; uniform vec3 uLamp[8]; uniform float uLit; uniform vec4 uEm[8]; uniform vec3 uEmC[8]; uniform float uEmK; varying vec3 vEmC;
      attribute vec2 aCorner; varying float vA; varying float vLit;
      void main() {
        vec3 s = position, c = cameraPosition;
        float spd = uSpeed * (0.7 + 0.6 * fract(s.x * 7.31));   // drops fall at different speeds
        vec3 dir = normalize(vec3(uSlant, -spd, 0.0));
        vec3 q = s * uBox + dir * spd * uTime;
        vec3 wp = c + mod(q - c + 0.5 * uBox, uBox) - 0.5 * uBox;
        float lv = fract(s.z * 9.1); vec3 tail = wp - dir * uLen * (0.45 + 1.5 * lv * lv);   // mostly short drops, a few long ones
        vec4 ch = projectionMatrix * viewMatrix * vec4(wp, 1.0), ct = projectionMatrix * viewMatrix * vec4(tail, 1.0);
        vec4 cp = mix(ch, ct, aCorner.x);
        vec2 sd = (ch.xy / ch.w - ct.xy / ct.w) * uView; float l = length(sd);
        sd = l > 1e-4 ? sd / l : vec2(0.0, 1.0);
        vec2 perp = vec2(-sd.y, sd.x) / uView * uWidth * aCorner.y;
        gl_Position = cp + vec4(perp * cp.w, 0.0, 0.0);
        float edge = length((wp - c) / (0.5 * uBox));
        float lit = 0.0;   // rain inside a street lamp's cone is bright and warm
        for (int i = 0; i < 8; i++) { vec3 d = wp - uLamp[i]; float below = -d.y; if (below > 0.0 && below < 8.5) lit += (1.0 - smoothstep(0.0, 1.0, length(d.xz) / (0.9 + 0.5 * below))) * (1.0 - below / 8.5); }
        vLit = min(lit, 1.0);
        vec3 em = vec3(0.0);   // rain near a neon sign / shop glow picks up its colour
        for (int i = 0; i < 8; i++) { vec3 d = wp - uEm[i].xyz; float up = d.y; if (uEm[i].y > -900.0 && up > -0.5 && up < uEm[i].w + 3.0) em += uEmC[i] * (1.0 - smoothstep(0.0, 1.0, length(d.xz) / (4.0 + 0.7 * max(up, 0.0)))); }
        vEmC = em * uEmK;
        vA = uAlpha * (1.0 - smoothstep(0.55, 1.0, edge)) * (0.35 + 0.65 * fract(s.y * 13.7 + s.x * 3.3)) * (1.0 - 0.5 * aCorner.x) * (1.0 + uLit * vLit) * (1.0 + 0.8 * min(dot(vEmC, vec3(0.33)), 3.0));
      }`,
    fragmentShader: `uniform vec3 uColor; varying float vA; varying float vLit; varying vec3 vEmC; void main() { vec3 c = mix(uColor, vec3(1.0, 0.86, 0.55), vLit * 0.8); c = mix(c, normalize(vEmC + 0.001) * 1.1 + 0.25, clamp(dot(vEmC, vec3(1.0)) * 0.5, 0.0, 0.85)); gl_FragColor = vec4(c, min(vA, 1.0)); }`,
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
export function updateWeather(dt, camera, fogColor, lights) {
  if (!weather.pinned) {
    weather.t += dt;
    if (weather.phase === 'dry' && weather.t > weather.next) { weather.phase = 'up'; weather.t = 0; }
    else if (weather.phase === 'up') { weather.wet = Math.min(1, weather.t / W.rampUp); if (weather.t >= W.rampUp) { weather.phase = 'hold'; weather.t = 0; weather.next = W.holdMin + Math.random() * (W.holdMax - W.holdMin); } }
    else if (weather.phase === 'hold' && weather.t > weather.next) { weather.phase = 'down'; weather.t = 0; }
    else if (weather.phase === 'down') { weather.wet = Math.max(0, 1 - weather.t / W.rampDown); if (weather.t >= W.rampDown) { weather.phase = 'dry'; weather.t = 0; weather.next = W.dryMin + Math.random() * (W.dryMax - W.dryMin); } }
  }
  if (!rain) return;
  rain.visible = weather.wet > 0.01;
  if (!rain.visible) return;
  weather.syncView();
  lampT += dt; if (lampT > 0.5 || lampOnce) { lampT = 0; lampOnce = false; pickLamps(camera); }
  uni.uTime.value += dt; uni.uAlpha.value = W.rainAlpha * Math.min(1, weather.wet * 1.4);
  uni.uColor.value.copy(fogColor).multiplyScalar(1.25).addScalar(0.07 + 0.16 * lights);
}
