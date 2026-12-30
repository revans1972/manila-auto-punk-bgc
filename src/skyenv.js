// look1 LIGHT: a sky-derived environment map. Replaces the studio-room map that metal, glass, paint and every building material used to reflect.
// LIGHT: the same three sky colours the dome shows (zenith / mid / horizon), a hot sun disc (HDR, so a sun glint on clear coat reads), a darker street-coloured
//        lower half (so surfaces looking down reflect the road, not more sky). At night: the moon and the violet city glow, nothing else.
// SURFACE: nothing is drawn on screen - this scene is only photographed into the PMREM cube (256 px faces) that three.js filters for rough/smooth reflections.
// CAMERA: n/a. COST: one 6-face render of ~1000 triangles + the PMREM blur, only when the sky has moved (hour step / rain change), never per frame.
// The target and its texture are created ONCE and re-drawn in place, so every material that already points at ENV.tex keeps working.
import * as T from '../vendor/three.module.min.js';

const R = 50;
// veh2 STREET BAND: the lower part of the map is no longer a plain gradient: around the horizon it holds a blurred city (blocks of dark and sunlit facades of different heights,
// lit windows and neon at night) and below it the street with lane paint and lamp pools, so chrome bumpers, horns, mirrors and glass show light and dark bands that
// belong to a street. Same 6-face cube, same cost (a few thousand vertices recoloured when the sky moves); no new shader, no per-frame work.
const hash = (a, b = 0) => { let x = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return x - Math.floor(x); };
let rend = null, pm = null, rt = null, scene = null, dome = null, sunM = null, moonM = null, ground = null, col = null, hs = null, azs = null;
let lastKey = '', lastT = -1e9;
export const skyEnv = { tex: null, updates: 0, ms: 0 };

export function initSkyEnv(renderer, size = 128) {
  rend = renderer; pm = new T.PMREMGenerator(renderer);
  scene = new T.Scene();
  const geo = new T.SphereGeometry(R, 96, 32), pos = geo.attributes.position, n = pos.count;
  hs = new Float32Array(n); azs = new Float32Array(n); col = new Float32Array(n * 3);
  for (let k = 0; k < n; k++) { hs[k] = pos.getY(k) / R; azs[k] = Math.atan2(pos.getZ(k), pos.getX(k)); }    // -1 nadir .. 0 horizon .. 1 zenith
  geo.setAttribute('color', new T.BufferAttribute(col, 3));
  dome = new T.Mesh(geo, new T.MeshBasicMaterial({ vertexColors: true, side: T.BackSide, fog: false, toneMapped: false })); scene.add(dome);
  const disc = (r) => new T.Mesh(new T.SphereGeometry(r, 12, 8), new T.MeshBasicMaterial({ color: 0xffffff, fog: false, toneMapped: false }));
  sunM = disc(R * 0.075); moonM = disc(R * 0.06); scene.add(sunM, moonM);
  ground = new T.Color();
  // build the (empty) target once through the public path, then keep re-drawing it
  pm._setSize(size);
  rt = pm._allocateTargets();
  rt.depthBuffer = true;
  skyEnv.tex = rt.texture;
  return skyEnv.tex;
}

const tmp = new T.Color(), t2 = new T.Color();
/** veh2: paint the street band into tmp for vertex k (tmp already holds the plain sky / ground colour). */
function street(k, h, lights, wet, fog, hor) {
  const az = azs[k], blk = Math.floor((az + 3.2) / 0.16), r1 = hash(blk), r2 = hash(blk, 7), r3 = hash(blk, 13);   // 0.16 rad (about 9 degrees) wide blocks
  const bh = 0.05 + 0.34 * r1 * r1 + (r3 > 0.8 ? 0.15 : 0);                       // facade height as a fraction of the horizon-to-zenith sweep; some gaps show the sky
  if (h >= 0) {
    if (h > bh || r2 < 0.12) return;                                              // above the roof line (or a gap between buildings): the sky stays
    const lit = 0.18 + 0.95 * r2, win = hash(Math.floor(az * 70), Math.floor(h * 90));
    t2.copy(fog).multiplyScalar(0.55 * lit * (1 - lights * 0.8)); t2.r *= 1.05; t2.b *= 0.92;       // facade: dark in shade, bright in sun, never as bright as the sky
    if (lights > 0.05) {                                                           // night: lit windows, and a neon sign band on some blocks
      if (win > 0.8) t2.r += 1.1 * lights * (0.4 + r3), t2.g += 0.75 * lights * (0.4 + r3), t2.b += (r3 > 0.5 ? 0.3 : 0.8) * lights * 0.6;
      if (r3 > 0.78 && h > 0.04 && h < 0.10) { const m = Math.floor(r3 * 50) % 3; t2.setRGB(m === 0 ? 2.4 : 0.3, m === 1 ? 2.0 : 0.5, m === 2 ? 2.6 : 1.4).multiplyScalar(lights); }
    } else if (win > 0.9) t2.multiplyScalar(1.5);
    tmp.lerp(t2, Math.min(1, (bh - h) * 40 + 0.0 + 0.6));                           // soft top edge so it reads as a blurred skyline
  } else {
    const d = -h;                                                                  // street: lane paint dashes and, at night, lamp pools reflected in the wet
    const lane = hash(Math.floor((az + 3.2) / 0.5), 3) > 0.6 ? 1 : 0;
    if (lane && d < 0.16 && d > 0.02) tmp.multiplyScalar(1.0 + 1.4 * (1 - lights * 0.4));
    if (lights > 0.05 && hash(Math.floor((az + 3.2) / 0.42), 5) > 0.55 && d < 0.2 && d > 0.015) { t2.setRGB(2.2, 1.55, 0.85).multiplyScalar(lights * (0.5 + wet * 0.8) * Math.max(0, 1 - d * 6)); tmp.add(t2); }
    if (d < 0.5) tmp.lerp(fog, 0.0); }
}
/** top / mid / hor: T.Color (linear) = the dome colours; sunDir/moonDir unit vectors; sunTint T.Color; fog T.Color; lights 0..1; wet 0..1. Throttled: redraws only when something visible changed. */
export function updateSkyEnv(top, mid, hor, sunDir, moonDir, sunTint, fog, lights, wet, force = false) {
  if (!rt) return; const renderer = rend;
  const now = performance.now();
  const key = [top.r, top.g, top.b, hor.r, hor.g, hor.b, sunDir.x, sunDir.y, sunDir.z, wet, lights].map(v => Math.round(v * 40)).join(',');
  if (!force && (key === lastKey || now - lastT < 2500)) return;
  lastKey = key; lastT = now;
  const t0 = performance.now();
  for (let k = 0; k < hs.length; k++) {
    const h = hs[k];
    if (h >= 0) { if (h < 0.2) tmp.copy(hor).lerp(mid, h / 0.2); else tmp.copy(mid).lerp(top, (h - 0.2) / 0.8); }
    else {   // below the horizon: the street, dark and a little warm, lit by whatever the sky is doing
      ground.copy(fog).multiplyScalar(0.28 + 0.1 * (1 - lights)); ground.r *= 1.06; ground.b *= 0.94;
      tmp.copy(hor).lerp(ground, Math.min(1, -h * 6));
    }
    if (h > -0.5 && h < 0.5) street(k, h, lights, wet, fog, hor);
    col[k * 3] = tmp.r; col[k * 3 + 1] = tmp.g; col[k * 3 + 2] = tmp.b;
  }
  dome.geometry.attributes.color.needsUpdate = true;
  const sunUp = sunDir.y > -0.05 ? 1 : 0, moonUp = moonDir.y > -0.05 ? 1 : 0;
  sunM.visible = !!sunUp; sunM.position.copy(sunDir).multiplyScalar(R * 0.9);
  sunM.material.color.copy(sunTint).multiplyScalar(14 * (1 - 0.8 * wet));   // HDR: a real sun is thousands of times brighter than the sky, this is enough for a visible glint
  moonM.visible = !!moonUp && sunDir.y < 0.05; moonM.position.copy(moonDir).multiplyScalar(R * 0.9);
  moonM.material.color.setRGB(0.5, 0.58, 0.8).multiplyScalar(1.2);
  const prev = renderer.getRenderTarget(), xr = renderer.xr.enabled; renderer.xr.enabled = false;
  pm._sceneToCubeUV(scene, 0.1, 100, rt); pm._applyPMREM(rt); pm._cleanup(rt);
  renderer.xr.enabled = xr; renderer.setRenderTarget(prev);
  skyEnv.updates++; skyEnv.ms = performance.now() - t0;
}
