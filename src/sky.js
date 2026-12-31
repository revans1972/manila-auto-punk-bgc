// Sky (cards m02 + m02b): gradient dome, stars, sun and moon discs. All in one group that follows the camera.
// No shader. daycycle.js calls update() every frame; nothing here knows the hour.
import * as T from '../vendor/three.module.min.js';
import { valueNoise, rngOf } from './asphalt.js';
import { S1 } from './scene1.js';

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

// scene1 SKY: (1) a moon disc with halo and faint maria, parked above the showpiece street; (2) three layers of distant towers (silhouettes, lit windows, a few neon bars)
// printed on open cylinders that follow the camera. SURFACE: unlit canvas textures. LIGHT: self-lit windows warm 2700 K / cool 6500 K / magenta; far layer hazed toward the horizon glow,
// near layer darkest. CAMERA: they sit 0-18 degrees above the horizon, so with the horizon mid-frame they fill the strip above the street canopy.
function moonTexture() {
  const S = 256, c = document.createElement('canvas'); c.width = c.height = S; const g = c.getContext('2d'), r = rngOf(5);
  const h = g.createRadialGradient(128, 128, 0, 128, 128, 128); h.addColorStop(0, 'rgba(200,195,255,0.30)'); h.addColorStop(0.3, 'rgba(170,150,255,0.14)'); h.addColorStop(0.62, 'rgba(140,100,220,0.05)'); h.addColorStop(1, 'rgba(120,80,200,0)');
  g.fillStyle = h; g.fillRect(0, 0, S, S);
  g.save(); g.beginPath(); g.arc(128, 128, 38, 0, 6.2832); g.clip();
  const d = g.createRadialGradient(112, 112, 4, 128, 128, 40); d.addColorStop(0, '#e4e6f6'); d.addColorStop(1, '#a9aed0'); g.fillStyle = d; g.fillRect(80, 80, 96, 96);
  g.fillStyle = 'rgba(120,125,160,0.28)'; for (let i = 0; i < 9; i++) { g.beginPath(); g.arc(100 + r() * 56, 100 + r() * 56, 3 + r() * 9, 0, 6.2832); g.fill(); }
  g.restore(); const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; return t;
}
function towerLayer(seed, base, win, density, maxH) {
  const W = 2048, H = 512, c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d'), r = rngOf(seed);
  let x = 0; const WINC = ['#ffd9a0', '#ffe9c8', '#9fe8ff', '#ff9ad8', '#fff3d6'];
  while (x < W) {
    const w = 18 + r() * 54, hgt = (0.2 + r() * r() * 0.8) * maxH + 30, top = H - hgt, gap = r() < 0.25 ? 4 + r() * 14 : 0;
    const grd = g.createLinearGradient(0, top, 0, H); grd.addColorStop(0, base[0]); grd.addColorStop(1, base[1]); g.fillStyle = grd; g.fillRect(x, top, w, hgt);
    if (r() < 0.4) { const w2 = w * (0.4 + r() * 0.3), h2 = 12 + r() * 40; g.fillRect(x + (w - w2) / 2, top - h2, w2, h2); if (r() < 0.5) g.fillRect(x + w / 2 - 1, top - h2 - 26, 2, 26); }   // stepped crown / mast
    const wx = 4 + (r() * 3 | 0), wy = 7; for (let yy = top + 6; yy < H - 6; yy += wy) for (let xx = x + 3; xx < x + w - 4; xx += wx) if (r() < density) { g.fillStyle = WINC[(r() * WINC.length) | 0]; g.globalAlpha = win * (0.5 + 0.5 * r()); g.fillRect(xx, yy, 2, 3); g.globalAlpha = 1; }
    if (r() < 0.16) { g.fillStyle = ['#3ef0ff', '#ff33cc', '#ffb02e'][(r() * 3) | 0]; g.globalAlpha = 0.9 * win; g.fillRect(x + 2, top + 12 + r() * (hgt * 0.5), w - 4, 3); g.globalAlpha = 1; }   // neon bar
    x += w + gap;
  }
  const t = new T.CanvasTexture(c); t.wrapS = T.RepeatWrapping; t.repeat.set(2, 1); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 4; return t;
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
  let s1Moon = null, s1Layers = []; const s1Tmp = new T.Vector3(), S1AZ = [-0.9487, -0.3162];
  if (S1.on) {
    s1Moon = new T.Sprite(new T.SpriteMaterial({ map: moonTexture(), fog: false, depthWrite: false, transparent: true })); s1Moon.scale.set(300, 300, 1); s1Moon.material.color.setRGB(0.5, 0.52, 0.62);   // dim enough to stay under the bloom threshold: a disc, not a lamp
    s1Moon.renderOrder = -1; group.add(s1Moon);
    { const el = parseFloat(new URLSearchParams(location.search).get('s1me') ?? '6') * Math.PI / 180, az = Math.atan2(-0.3162, -0.9487); s1Moon.position.set(Math.cos(el) * Math.cos(az), Math.sin(el), Math.cos(el) * Math.sin(az)); }
    s1Moon.position.normalize().multiplyScalar(R * 0.93);   // above the showpiece street (it runs east-south-east)
    const specs = [[1330, 31, ['#5b2f66', '#7a3a7c'], 0.5, 0.10, 330, 0.9], [1290, 77, ['#2a1648', '#4a2460'], 0.8, 0.16, 260, 0.95], [1250, 123, ['#0f0a20', '#22123c'], 1.0, 0.24, 180, 1.0]];
    specs.forEach(([rad, seed, base, win, dens, mh, op], i) => {
      const m = new T.Mesh(new T.CylinderGeometry(rad, rad, 500, 64, 1, true), new T.MeshBasicMaterial({ map: towerLayer(seed, base, win, dens, mh), transparent: true, side: T.BackSide, fog: false, depthWrite: false, opacity: op }));
      m.position.y = 190; m.renderOrder = -1.9 + i * 0.1; group.add(m); s1Layers.push(m);
    });
  }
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
      if (s1Moon) {   // m61: the moon rides in the top part of the view along the street axis (elevation follows the camera pitch + lens), so no tower row can hide it from the spawn chase cameras
        const cd = camera.getWorldDirection(s1Tmp), pitch = Math.asin(cd.y), half = camera.fov * Math.PI / 360, meOv = new URLSearchParams(location.search).get('s1me');
        const el = meOv !== null ? parseFloat(meOv) * Math.PI / 180 : Math.max(4.5 * Math.PI / 180, pitch + 0.85 * half);
        s1Moon.position.set(Math.cos(el) * S1AZ[0], Math.sin(el), Math.cos(el) * S1AZ[1]).multiplyScalar(R * 0.93);
      }
      if (s1Moon) { const n = Math.min(1, starOpacity); s1Moon.visible = n > 0.02; s1Moon.material.opacity = n; s1Layers.forEach((m, i) => { m.visible = n > 0.02; m.material.opacity = n * (i === 0 ? 0.85 : 1); }); moonDisc.visible = false; }
      sunDisc.position.copy(sunDir).multiplyScalar(R * 0.93); sunDisc.material.color.copy(sunTint); sunDisc.visible = sunDir.y > -0.12;
      moonDisc.position.copy(moonDir).multiplyScalar(R * 0.93); moonDisc.material.color.copy(moonTint); moonDisc.visible = moonDir.y > -0.12;
    },
  };
}
