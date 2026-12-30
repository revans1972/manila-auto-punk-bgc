// Sun shadows (card t_0ad6b800): ONE directional shadow map that follows the car.
//   initShadows(renderer, sunLight)   once; level changes (high/medium/low) come from quality.js
//   markShadows(scene)                after anything is added: sets castShadow / receiveShadow on the solid meshes
//   updateShadows(x, y, z, lightDir, strength)  every frame: moves the box with the car (snapped to texels, no shimmer)
// All numbers: SETTINGS.shadows.
import * as T from '../vendor/three.module.min.js';
import { SETTINGS } from './settings.js';
import { Q, onQuality } from './quality.js';

const S = SETTINGS.shadows;   // S.smallProp (settings.js): instanced props with a bounding radius under this (m) cast no shadow
let sun = null, rend = null, suppress = false;
const boxM = () => Q.cfg.shadowBox || S.box;   // look2a: the HIGH tier lights a wider box (the whole visible street), the phone keeps the 70 m one
const target = new T.Object3D(), tmp = new T.Vector3(), right = new T.Vector3(), up = new T.Vector3(), fwd = new T.Vector3();

export function initShadows(renderer, sunLight, scene) {
  sun = sunLight; rend = renderer; scene.add(target); sun.target = target;
  rend.shadowMap.type = T.PCFSoftShadowMap;
  const c = sun.shadow.camera; c.left = -S.box / 2; c.right = S.box / 2; c.top = S.box / 2; c.bottom = -S.box / 2; c.near = 1; c.far = S.far;
  sun.shadow.bias = S.bias; sun.shadow.normalBias = S.normalBias; sun.shadow.radius = S.radius;
  // shadow proxies: low-detail copies (layer 1) that exist only while the shadow map is drawn, so the casters cost far fewer triangles
  const orig = rend.shadowMap.render.bind(rend.shadowMap);
  rend.shadowMap.render = (lights, scn, cam) => {
    if (suppress) { const m = cam.layers.mask; cam.layers.mask = 0; orig(lights, scn, cam); cam.layers.mask = m; return; }   // perf2: heavy rain = overcast sky, no sun shadows: the map is cleared and nothing is drawn into it
    cam.layers.enable(1); orig(lights, scn, cam); cam.layers.disable(1);
  };
  onQuality(() => {
    const size = Q.cfg.shadowMap || 0, on = size > 0, bx = boxM(), cm = sun.shadow.camera; cm.left = -bx / 2; cm.right = bx / 2; cm.top = bx / 2; cm.bottom = -bx / 2; cm.updateProjectionMatrix();
    if (rend.shadowMap.enabled !== on) { rend.shadowMap.enabled = on; rend.shadowMap.needsUpdate = true; }
    if (on && sun.shadow.mapSize.x !== size) { sun.shadow.mapSize.set(size, size); if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; } }
    sun.castShadow = on;
    S.live = on;
  });
}

const SKIP = ['noShadow'];
/** Flag every solid mesh. Sky, decals, glass, sprites, additive lights and the ground itself are left out. */
export function markShadows(root) {
  let n = 0;
  const visit = o => {
    if (o.userData.noCast) return;   // the detailed vehicle models: their light proxy casts instead (vehicleProxy)
    for (const ch of o.children) visit(ch);
    if (!o.isMesh) return;
    const m = o.material; if (!m || Array.isArray(m) && !m.length) return;
    const mats = Array.isArray(m) ? m : [m];
    const solid = mats.every(x => (x.isMeshStandardMaterial || x.isMeshBasicMaterial && !x.transparent && x.side !== T.BackSide) && !x.transparent && x.blending !== T.AdditiveBlending || x.alphaTest > 0);
    if (!solid || o.userData.noShadow || o.layers.mask === 2) return;
    if (o.userData.kit) { o.castShadow = false; o.receiveShadow = true; for (const x of mats) x.shadowSide = T.DoubleSide; return; }   // kit cells cast through their light proxy (streetkit.js)
    o.castShadow = !(o.userData.noReflect || o.userData.groundLike); o.receiveShadow = true;
    // perf2: small things (bollards, bins, planters, bushes, sign plates) do not cast: a 40 cm bollard's shadow is a few pixels but its draw call is a whole call in the shadow pass
    if (o.castShadow && (o.isInstancedMesh || /^signs-/.test(o.name))) { const g = o.geometry; if (!g.boundingSphere) g.computeBoundingSphere(); if (/^signs-/.test(o.name) || g.boundingSphere.radius < S.smallProp) o.castShadow = false; }   // ground, road paint: receive only
    for (const x of mats) { x.shadowSide = T.DoubleSide; }
    n++;
  };
  visit(root);
  return n;
}
/** Ground, road and pavement: receive only (they cast onto themselves and cause acne). */
export function receiveOnly(mesh) { mesh.castShadow = false; mesh.receiveShadow = true; }

const snap = (v, step) => Math.round(v / step) * step;
/** Put the shadow box around (x,y,z) (world metres), light coming from direction `dir` (unit, pointing at the sun). */
export function updateShadows(x, y, z, dir, intensity, wet = 0) {
  if (!sun) return;
  const k = Math.min(1, Math.max(0, (wet - S.rainFrom) / (S.rainTo - S.rainFrom))); intensity = (intensity === undefined ? 1 : intensity) * (1 - k * k * (3 - 2 * k)); suppress = k >= 1;   // perf2: shadows fade out as the rain thickens (rainFrom..rainTo) and the pass is skipped at the end
  // snap the box centre to shadow texels along the light's own axes so the edges do not crawl while driving
  const size = sun.shadow.mapSize.x || 1024, texel = boxM() / size;
  fwd.copy(dir).normalize(); right.set(0, 1, 0).cross(fwd).normalize(); up.copy(fwd).cross(right).normalize();
  tmp.set(x, y, z);
  const a = snap(tmp.dot(right), texel), b = snap(tmp.dot(up), texel), c = tmp.dot(fwd);
  tmp.copy(right).multiplyScalar(a).addScaledVector(up, b).addScaledVector(fwd, c);
  target.position.copy(tmp); target.updateMatrixWorld();
  sun.position.copy(tmp).addScaledVector(fwd, S.far * 0.5);
  sun.shadow.intensity = intensity === undefined ? 1 : intensity;
}

/** A shadow-only copy of `geometry` (never drawn in the colour pass). */
export function makeShadowProxy(geometry) {
  const p = new T.Mesh(geometry, PROXY_MAT); p.layers.set(1); p.castShadow = true; p.receiveShadow = false; p.userData.shadowProxy = true; return p;
}
const PROXY_MAT = new T.MeshBasicMaterial({ side: T.DoubleSide });

/** Vehicle shadows: the detailed model (near) stops casting; a merged copy of the simple stand-in (far) casts instead. */
export function vehicleProxy(group, near, far) {
  near.userData.noCast = true; near.traverse(o => { if (o.isMesh) o.castShadow = false; });
  const pos = [];
  if (far.userData.proxy) { const a = far.userData.proxy.attributes.position; for (let i = 0; i < a.count; i++) pos.push(a.getX(i), a.getY(i), a.getZ(i)); } else   // veh2: the far model names its big shell boxes (wheels, posts and lamps do not cast)
  far.traverse(o => { if (!o.isMesh || o.name === 'shadow' || o.name === 'pool') return; const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry, a = g.attributes.position; for (let i = 0; i < a.count; i++) pos.push(a.getX(i), a.getY(i), a.getZ(i)); });
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.computeBoundingSphere();
  const p = makeShadowProxy(g); group.add(p); return p;
}
