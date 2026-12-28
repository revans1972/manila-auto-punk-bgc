// Night sky dome (card m02): a big sphere around the city with per-vertex colours running from
// skyTop at the zenith down to horizonGlow at the horizon. No shader, no per-frame work.
import * as T from '../vendor/three.module.min.js';
import { skyTop, skyMid, horizonGlow } from './palette/night.js';

const RADIUS = 1400; // inside the camera far plane (3000)

export function addSky(scene) {
  const geo = new T.SphereGeometry(RADIUS, 32, 16);
  const pos = geo.attributes.position;
  const col = new Float32Array(pos.count * 3);
  const cHorizon = new T.Color(horizonGlow), cMid = new T.Color(skyMid), cTop = new T.Color(skyTop);
  const tmp = new T.Color();
  for (let k = 0; k < pos.count; k++) {
    const h = Math.max(0, Math.min(1, pos.getY(k) / RADIUS)); // 0 at horizon, 1 at zenith
    if (h < 0.35) tmp.copy(cHorizon).lerp(cMid, h / 0.35);   // amber glow rising into violet
    else tmp.copy(cMid).lerp(cTop, (h - 0.35) / 0.65);        // violet up to deep blue-violet
    col[k * 3] = tmp.r; col[k * 3 + 1] = tmp.g; col[k * 3 + 2] = tmp.b;
  }
  geo.setAttribute('color', new T.BufferAttribute(col, 3));
  const mat = new T.MeshBasicMaterial({ vertexColors: true, side: T.BackSide, fog: false, depthWrite: false });
  const dome = new T.Mesh(geo, mat);
  dome.renderOrder = -1;
  scene.add(dome);
  return dome;
}
