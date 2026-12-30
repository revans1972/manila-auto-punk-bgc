// Sky (cards m02 + m02b): gradient dome, stars, sun and moon discs. All in one group that follows the camera.
// No shader. daycycle.js calls update() every frame; nothing here knows the hour.
import * as T from '../vendor/three.module.min.js';
import { valueNoise, rngOf } from './asphalt.js';

const R = 1400; // inside the camera far plane (3000)

function glowTexture() { // soft disc: solid core, fading halo
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d'), grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grd.addColorStop(0, '#fff'); grd.addColorStop(0.3, '#fff'); grd.addColorStop(0.36, 'rgba(255,255,255,0.35)'); grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd; g.fillRect(0, 0, 128, 128);
  const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; return t;
}

// look1 SKY: a cloud deck (one extra draw call). SURFACE: fair-weather cumulus - flat dark-ish bases, bright tops, ragged edges - made from 4 octaves of tiling
// value noise into an alpha map (no download). LIGHT: sunlit white by day, pink-orange at dusk (the sun tint), grey-blue and faint at night, grey and thick in rain.
function cloudTexture() {
  const W = 512, Hh = 128, rnd = rngOf(77), o = [valueNoise(4, W, rnd), valueNoise(8, W, rnd), valueNoise(20, W, rnd), valueNoise(48, W, rnd)];
  const d = new Uint8Array(W * Hh * 4);
  for (let y = 0; y < Hh; y++) for (let x = 0; x < W; x++) {
    const i = (y % W) * W + x;   // valueNoise is square (size x size): sample rows of it
    const f = o[0][i] * 0.5 + o[1][i] * 0.28 + o[2][i] * 0.14 + o[3][i] * 0.08;
    const a = Math.min(1, Math.max(0, (f - 0.5) / 0.2)), top = Math.min(1, Math.max(0, (f - 0.58) / 0.25)), q = (y * W + x) * 4;
    const sh = 0.72 + 0.28 * top;   // thin edges and bases are greyer, thick tops are bright
    d[q] = d[q + 1] = d[q + 2] = Math.round(255 * sh); d[q + 3] = Math.round(255 * a * (1 - Math.pow(1 - y / Hh, 3) * 0.0));
  }
  const t = new T.DataTexture(d, W, Hh, T.RGBAFormat); t.wrapS = T.RepeatWrapping; t.colorSpace = T.SRGBColorSpace; t.minFilter = T.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true; return t;
}

export function addSky(scene) {
  const group = new T.Group(); scene.add(group);
  const geo = new T.SphereGeometry(R, 32, 16);
  const pos = geo.attributes.position, n = pos.count;
  const hs = new Float32Array(n), col = new Float32Array(n * 3);
  for (let k = 0; k < n; k++) hs[k] = Math.max(0, Math.min(1, pos.getY(k) / R)); // 0 horizon .. 1 zenith
  geo.setAttribute('color', new T.BufferAttribute(col, 3));
  const dome = new T.Mesh(geo, new T.MeshBasicMaterial({ vertexColors: true, side: T.BackSide, fog: false, depthWrite: false }));
  dome.renderOrder = -2; group.add(dome);

  const cloudTex = cloudTexture();
  const cloudGeo = new T.SphereGeometry(R * 0.985, 40, 10, 0, Math.PI * 2, 0, Math.PI * 0.5);
  const cloudMat = new T.MeshBasicMaterial({ map: cloudTex, transparent: true, side: T.BackSide, fog: false, depthWrite: false, opacity: 0.9 });
  const clouds = new T.Mesh(cloudGeo, cloudMat); clouds.renderOrder = -1.5; group.add(clouds);
  const cCol = new T.Color();
  // ~240 fixed stars on the upper sky (seeded, same every load)
  let s = 12345; const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
  const sp = new Float32Array(240 * 3);
  for (let i = 0; i < 240; i++) {
    const az = rnd() * Math.PI * 2, el = 0.12 + rnd() * 1.4, r = R * 0.97;
    sp[i * 3] = Math.cos(el) * Math.cos(az) * r; sp[i * 3 + 1] = Math.sin(el) * r; sp[i * 3 + 2] = Math.cos(el) * Math.sin(az) * r;
  }
  const sg = new T.BufferGeometry(); sg.setAttribute('position', new T.BufferAttribute(sp, 3));
  const starMat = new T.PointsMaterial({ color: 0xffffff, size: 3.5, sizeAttenuation: false, transparent: true, opacity: 0, fog: false, depthWrite: false });
  const starPts = new T.Points(sg, starMat); starPts.renderOrder = -1; group.add(starPts);

  const tex = glowTexture();
  const mk = (scale) => { const sp = new T.Sprite(new T.SpriteMaterial({ map: tex, fog: false, depthWrite: false, transparent: true })); sp.scale.set(scale, scale, 1); sp.renderOrder = -1; group.add(sp); return sp; };
  const sunDisc = mk(300), moonDisc = mk(190);
  const cTop = new T.Color(), cMid = new T.Color(), cHor = new T.Color(), tmp = new T.Color();

  return {
    group,
    // top/mid/horizon: T.Color; sunDir/moonDir: unit T.Vector3 (y up); starOpacity 0..1; sunTint/moonTint: T.Color
    update(camera, top, mid, hor, sunDir, moonDir, starOpacity, sunTint, moonTint) {
      group.position.copy(camera.position);
      for (let k = 0; k < n; k++) {
        const h = hs[k];
        if (h < 0.2) tmp.copy(hor).lerp(mid, h / 0.2); else tmp.copy(mid).lerp(top, (h - 0.2) / 0.8);
        col[k * 3] = tmp.r; col[k * 3 + 1] = tmp.g; col[k * 3 + 2] = tmp.b;
      }
      geo.attributes.color.needsUpdate = true;
      // clouds: lit by the sun colour, dimmed with the sky, drifting slowly
      const lum = hor.r * 0.3 + hor.g * 0.5 + hor.b * 0.2, day = Math.min(1, lum * 2.2);
      cCol.copy(mid).lerp(sunTint, 0.55).lerp(tmp.setRGB(1, 1, 1), 0.35 * day); const gl = cCol.r * 0.3 + cCol.g * 0.5 + cCol.b * 0.2;
      cloudMat.color.copy(cCol).multiplyScalar(Math.min(1.5, 0.35 + 1.6 * lum) / Math.max(gl, 0.05) * Math.max(gl, 0.35));
      cloudMat.opacity = (0.15 + 0.8 * day) * (1 - starOpacity * 0.7); clouds.visible = cloudMat.opacity > 0.02; cloudTex.offset.x = (performance.now() * 1.2e-6) % 1;
      starMat.opacity = starOpacity; starPts.visible = starOpacity > 0.01;
      sunDisc.position.copy(sunDir).multiplyScalar(R * 0.93); sunDisc.material.color.copy(sunTint); sunDisc.visible = sunDir.y > -0.12;
      moonDisc.position.copy(moonDir).multiplyScalar(R * 0.93); moonDisc.material.color.copy(moonTint); moonDisc.visible = moonDir.y > -0.12;
    },
  };
}
