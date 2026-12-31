// The 24-hour clock and everything that depends on it (card m02b). The ONE place that knows the hour.
// Other files must not hard-code night: read lightsOn() / state, or register a material with registerLight().
import * as T from '../vendor/three.module.min.js';
import { addSky } from './sky.js';
import { updateSkyEnv } from './skyenv.js';
import * as night from './palette/night.js';
import * as day from './palette/day.js';
import * as sunrise from './palette/sunrise.js';
import * as sunset from './palette/sunset.js';
import * as dusk from './palette/dusk.js';
import { weather } from './weather.js';
import { SETTINGS } from './settings.js';
import { S1 } from './scene1.js';

// keyframes: [hour, palette]. Blended linearly between neighbours (smoothstepped), wraps at 24.
const KEYS = [[0, night], [4.5, night], [6, sunrise], [8, day], [16, day], [18.3, sunset], [19.7, dusk], [21, night], [24, night]];

const q = new URLSearchParams(location.search);
const pinned = q.has('t') && isFinite(parseFloat(q.get('t')));
const dayMinutes = Math.max(0.1, parseFloat(q.get('day')) || 12);
const START_HOUR = 17;

// Live values, refreshed every frame. Read these, never write them.
export const state = {
  hour: pinned ? ((parseFloat(q.get('t')) % 24) + 24) % 24 : START_HOUR,
  lights: 0,                     // = lightsOn()
  sunUp: 0, moonUp: 0,           // 0..1 how high each disc is (0 = below horizon)
  facadeColor: new T.Color(),    // wall tint
  worldShade: new T.Color(),     // multiplier for ground/road/pavement colours
  fogColor: new T.Color(),
  sunDir: new T.Vector3(), moonDir: new T.Vector3(), lightDir: new T.Vector3(0, 1, 0), shadowK: 1, sunLight: null,
};

/** 0..1: how much man-made light is on. 0 at midday, 1 from dusk through the night, fades out after sunrise. */
export function lightsOn() { return state.lights; }

const lightMats = [], tints = [], ticks = [];
/** Ground-type materials (road, pavement, grass, paint): colour = baseColor * worldShade, so they darken at night. baseColor = hex number. */
export function registerTint(mat, baseColor, gain = 1) { const base = new T.Color(baseColor).multiplyScalar(gain); tints.push([mat, base]); mat.color.copy(base).multiply(state.worldShade); }
/** Make `mat.emissiveIntensity` follow lightsOn(): intensity = baseIntensity * lightsOn(). For windows, lamps, signs, head/tail lights. */
export function registerLight(mat, baseIntensity) { lightMats.push([mat, baseIntensity]); mat.emissiveIntensity = baseIntensity * state.lights; }
/** Call fn(state) after every clock update, for custom effects. */
export function onTick(fn) { ticks.push(fn); fn(state); }

const FIELDS_C = ['skyTop', 'skyMid', 'horizonGlow', 'fogColor', 'hemiSky', 'hemiGround', 'lightColor', 'facadeColor', 'discColor', 'worldShade'];
const FIELDS_N = ['fogNear', 'fogFar', 'hemiInt', 'lightInt', 'stars', 'lights'];
const cur = {}; FIELDS_C.forEach(f => cur[f] = new T.Color()); FIELDS_N.forEach(f => cur[f] = 0);
const ca = new T.Color(), cb = new T.Color();
const MOON_TINT = new T.Color(night.discColor);
const smooth = x => x * x * (3 - 2 * x);

function blend(h) {
  let i = 0; while (i < KEYS.length - 2 && h >= KEYS[i + 1][0]) i++;
  const [h0, p0] = KEYS[i], [h1, p1] = KEYS[i + 1], k = smooth(Math.min(1, Math.max(0, (h - h0) / (h1 - h0))));
  for (const f of FIELDS_C) cur[f].set(p0[f]).lerp(cb.set(p1[f]), k);
  for (const f of FIELDS_N) cur[f] = p0[f] + (p1[f] - p0[f]) * k;
}

let sky, fog, hemi, sunLight, camRef, sceneRef;
const tmpDir = new T.Vector3(), tintSun = new T.Color();

export function initDayCycle(scene, camera) {
  camRef = camera; sceneRef = scene;
  sky = addSky(scene);
  fog = scene.fog = new T.Fog(0xffffff, 160, 1000);
  hemi = new T.HemisphereLight(0xffffff, 0x000000, 1); scene.add(hemi);
  sunLight = new T.DirectionalLight(0xffffff, 1); scene.add(sunLight); state.sunLight = sunLight; // shadows: shadows.js (high/medium only)
  updateDayCycle(0);
}

export function setHour(h) { state.hour = ((h % 24) + 24) % 24; updateDayCycle(0); }

let lastMin = -1, firstEnv = true;
export function updateDayCycle(dt) {
  if (!pinned) state.hour = (state.hour + dt * 24 / (dayMinutes * 60)) % 24;
  const h = state.hour;
  blend(h);
  // sun rises east (+x) at 06:00, peaks at noon, sets west at 18:00; moon is exactly opposite
  const a = h <= 12 ? (h - 6) / 12 * Math.PI : Math.PI / 2 + (h - 12) / SETTINGS.sun.setLen * Math.PI / 2;   // look2c: afternoon arc is longer (sets ~18:50) so dusk has a low warm sun, long shadows
  state.sunDir.set(Math.cos(a), Math.sin(a) * SETTINGS.sun.lift, SETTINGS.sun.south * (0.3 + 0.7 * Math.max(0, Math.sin(a)))).normalize();  // December sun stands to the south: shadows fall across the street
  state.moonDir.set(-Math.cos(a), -Math.sin(a) * SETTINGS.sun.lift, -SETTINGS.sun.south * (0.3 + 0.7 * Math.max(0, Math.sin(a)))).normalize();
  state.sunUp = Math.max(0, state.sunDir.y); state.moonUp = Math.max(0, state.moonDir.y);
  state.lights = cur.lights;
  state.facadeColor.copy(cur.facadeColor); state.worldShade.copy(cur.worldShade); state.fogColor.copy(cur.fogColor);

  // rain: duller light, shorter view, greyer haze (card wet)
  const wt = weather.wet, WS = SETTINGS.weather;
  if (wt > 0) {
    const lum = cur.fogColor.r * 0.3 + cur.fogColor.g * 0.5 + cur.fogColor.b * 0.2;
    cur.fogColor.lerp(cb.setRGB(lum, lum * 1.03, lum * 1.08), WS.greyFog * wt);
    cur.fogNear *= 1 - WS.fogCut * wt; cur.fogFar *= 1 - WS.fogCut * wt; cur.lightInt *= 1 - WS.lightCut * wt;
    for (const f of ['skyTop', 'skyMid', 'horizonGlow']) { const c = cur[f], l = c.r * 0.3 + c.g * 0.5 + c.b * 0.2; c.lerp(cb.setRGB(l * 0.9, l * 0.95, l * 1.02), 0.7 * wt); }
    state.fogColor.copy(cur.fogColor);
  }
  if (S1.on) {   // scene1 night sky: indigo zenith, violet mid, hot magenta-pink horizon glow (no beige/grey wash, also in rain); the haze takes the same mauve so the far city fades into it
    const n = Math.min(1, cur.stars) * 0.92;
    if (n > 0.01) { cur.skyTop.lerp(cb.set(0x14103c), n); cur.skyMid.lerp(cb.set(0x4c2272), n); cur.horizonGlow.lerp(cb.set(0xb8407c), n); cur.fogColor.lerp(cb.set(0x4a2860), n * 0.9); state.fogColor.copy(cur.fogColor); }
  }
  fog.color.copy(cur.fogColor); fog.near = cur.fogNear; fog.far = cur.fogFar;
  // sun + sky: by day the directional sun does the work and the sky fill is lower, so shadows have contrast; the environment map adds soft bounce on EVERY kit material
  const LT = SETTINGS.light, dayW = smooth(Math.min(1, Math.max(0, (state.sunDir.y + 0.02) / 0.2))), lowSun = smooth(Math.min(1, Math.max(0, (state.sunDir.y + 0.1) / 0.5))), hs = 1 - (1 - LT.hemiDay) * lowSun;   // the sky fill drops as soon as the sun clears the horizon, so golden-hour shadows are deep
  hemi.color.copy(cur.hemiSky); hemi.groundColor.copy(cur.hemiGround); hemi.intensity = cur.hemiInt * hs;
  cur.lightInt *= 1 + (LT.sunDay - 1) * dayW;
  if (sceneRef.environment) sceneRef.environmentIntensity = (LT.envNight + (LT.envDay - LT.envNight) * dayW) * (1 - 0.35 * wt);
  // directional light: blend its direction from moon to sun as the sun climbs past the horizon; never below 0.2 up
  const w = smooth(Math.min(1, Math.max(0, (state.sunDir.y + 0.15) / 0.3)));
  tmpDir.copy(state.moonDir).lerp(state.sunDir, w).normalize(); tmpDir.y = Math.max(0.13, tmpDir.y);
  state.lightDir.copy(tmpDir); state.shadowK = w + (1 - w) * SETTINGS.shadows.nightShadow;
  sunLight.position.copy(tmpDir).multiplyScalar(400);
  sunLight.color.copy(cur.lightColor); sunLight.intensity = cur.lightInt;

  tintSun.copy(cur.discColor);
  sky.update(camRef, cur.skyTop, cur.skyMid, cur.horizonGlow, state.sunDir, state.moonDir, cur.stars, tintSun, MOON_TINT);

  updateSkyEnv(cur.skyTop, cur.skyMid, cur.horizonGlow, state.sunDir, state.moonDir, tintSun, cur.fogColor, state.lights, wt, firstEnv); firstEnv = false;   // look1: sky-derived reflection map
  for (const [m, base] of tints) m.color.copy(base).multiply(state.worldShade);
  for (const [m, base] of lightMats) m.emissiveIntensity = base * state.lights;
  for (const fn of ticks) fn(state);

  const min = Math.floor(h * 60);
  if (min !== lastMin) {
    lastMin = min;
    const el = document.getElementById('clock');
    if (el) el.textContent = String(Math.floor(min / 60)).padStart(2, '0') + ':' + String(min % 60).padStart(2, '0');
  }
}
