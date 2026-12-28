// Sky (cards m02 + m02b): gradient dome, stars, sun and moon discs. All in one group that follows the camera.
// No shader. daycycle.js calls update() every frame; nothing here knows the hour.
import * as T from '../vendor/three.module.min.js';

const R = 1400; // inside the camera far plane (3000)

function glowTexture() { // soft disc: solid core, fading halo
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d'), grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grd.addColorStop(0, '#fff'); grd.addColorStop(0.3, '#fff'); grd.addColorStop(0.36, 'rgba(255,255,255,0.35)'); grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd; g.fillRect(0, 0, 128, 128);
  const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; return t;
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
      starMat.opacity = starOpacity; starPts.visible = starOpacity > 0.01;
      sunDisc.position.copy(sunDir).multiplyScalar(R * 0.93); sunDisc.material.color.copy(sunTint); sunDisc.visible = sunDir.y > -0.12;
      moonDisc.position.copy(moonDir).multiplyScalar(R * 0.93); moonDisc.material.color.copy(moonTint); moonDisc.visible = moonDir.y > -0.12;
    },
  };
}
