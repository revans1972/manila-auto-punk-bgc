// look1 LIGHT: a sky-derived environment map. Replaces the studio-room map that metal, glass, paint and every building material used to reflect.
// LIGHT: the same three sky colours the dome shows (zenith / mid / horizon), a hot sun disc (HDR, so a sun glint on clear coat reads), a darker street-coloured
//        lower half (so surfaces looking down reflect the road, not more sky). At night: the moon and the violet city glow, nothing else.
// SURFACE: nothing is drawn on screen - this scene is only photographed into the PMREM cube (256 px faces) that three.js filters for rough/smooth reflections.
// CAMERA: n/a. COST: one 6-face render of ~1000 triangles + the PMREM blur, only when the sky has moved (hour step / rain change), never per frame.
// The target and its texture are created ONCE and re-drawn in place, so every material that already points at ENV.tex keeps working.
import * as T from '../vendor/three.module.min.js';

const R = 50;
let rend = null, pm = null, rt = null, scene = null, dome = null, sunM = null, moonM = null, ground = null, col = null, hs = null;
let lastKey = '', lastT = -1e9;
export const skyEnv = { tex: null, updates: 0, ms: 0 };

export function initSkyEnv(renderer, size = 128) {
  rend = renderer; pm = new T.PMREMGenerator(renderer);
  scene = new T.Scene();
  const geo = new T.SphereGeometry(R, 24, 16), pos = geo.attributes.position, n = pos.count;
  hs = new Float32Array(n); col = new Float32Array(n * 3);
  for (let k = 0; k < n; k++) hs[k] = pos.getY(k) / R;    // -1 nadir .. 0 horizon .. 1 zenith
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
