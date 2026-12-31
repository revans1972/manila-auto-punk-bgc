// Wet-road reflections (card wet).
//   high    : a real planar reflection - the scene is drawn once from a camera mirrored in the road plane, at half
//             resolution, into a render target; the ground shader (ground.js) samples it, blended by the puddle mask.
//   medium/low : cheap fake - vertically stretched, soft copies of lamps, neon signs and tail lights lie on the road.
// Both are driven by weather.wet and Q (quality.js).
import { S1 } from './scene1.js';
import * as T from '../vendor/three.module.min.js';
import { SETTINGS } from './settings.js';
import { Q, onQuality } from './quality.js';
import { ROAD } from './ground.js';
import { ground } from './world.js';

// terrain height as a half-float texture (4 m cells) so streaks follow the hills
let _hTex = null;
export function sharedHeightTexture() { return _hTex || (_hTex = heightTexture()); }   // rain2: the rain particles (rainfx.js) land on the terrain, not a flat plane
function heightTexture() {
  const cell = 4, w = Math.round((ROAD.X1 - ROAD.X0) / cell), h = Math.round((ROAD.Y1 - ROAD.Y0) / cell), d = new Uint16Array(w * h);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) d[j * w + i] = T.DataUtils.toHalfFloat(ground(ROAD.X0 + (i + 0.5) * cell, ROAD.Y1 - (j + 0.5) * cell));
  const t = new T.DataTexture(d, w, h, T.RedFormat, T.HalfFloatType); t.minFilter = t.magFilter = T.LinearFilter; t.wrapS = t.wrapT = T.ClampToEdgeWrapping; t.generateMipmaps = false; t.needsUpdate = true; return t;
}

// ---------- glow registry: every light source that should streak on a wet road ----------
const glows = [];           // static: [x, footY, z, h, w, r, g, b, a]
const dyn = [];             // vehicles: {grp, L, W, head}
export function addGlow(x, footY, z, h, w, col, a = 1) { glows.push([x, footY, z, Math.max(0.3, h), w, col[0], col[1], col[2], a]); }
export function trackVehicle(grp, head = false) { dyn.push({ grp, head }); }
// street-lamp heads, so rain can light up inside each lamp's cone (weather.js picks the nearest few every half second)
export const lampHeads = [];
// the nearest coloured emitters (8) as [x, y(foot), z, h, r, g, b] - the spill code fills it, rain reads it to catch their light (m33)
export const rainEmitters = Array.from({ length: 8 }, () => ({ x: 0, y: -999, z: 0, h: 0, r: 0, g: 0, b: 0 }));
export function addLampHead(x, y, z) { lampHeads.push(x, y, z); }

// ---------- planar reflection ----------
const mirror = { rt: null, cam: new T.PerspectiveCamera(), planeY: 0, on: false };
const clipPl = new T.Plane(), clipV = new T.Vector4(), qV = new T.Vector4(), tmpN = new T.Vector3();
const tmpV = new T.Vector3(), tmpT = new T.Vector3(), tmpL = new T.Vector3(), rot = new T.Matrix4();
let hideList = null, streakMesh = null, renderer0 = null, scene0 = null;

function sizeTarget() {
  const sz = renderer0.getDrawingBufferSize(new T.Vector2()), k = Q.cfg.reflectScale || 0.5;
  const w = Math.max(16, Math.round(sz.x * k)), h = Math.max(16, Math.round(sz.y * k));
  if (!mirror.rt) { mirror.rt = new T.WebGLRenderTarget(w, h, { type: T.HalfFloatType, depthBuffer: true, generateMipmaps: false, minFilter: T.LinearFilter, magFilter: T.LinearFilter }); }
  else if (mirror.rt.width !== w || mirror.rt.height !== h) mirror.rt.setSize(w, h);
}

export function initReflect(scene, renderer) {
  renderer0 = renderer; scene0 = scene;
  onQuality(() => { if (streakMesh) streakMesh.visible = false; });
}

/** Build the fake-streak object from everything registered (call after the world is built). */
export function buildStreaks(scene) {
  const N = Math.min(SETTINGS.streaks.limit, glows.length + dyn.length * 4 + 4), S = SETTINGS.streaks;
  const base = new T.PlaneGeometry(1, 1, 1, 3);
  const g = new T.InstancedBufferGeometry(); g.index = base.index; g.setAttribute('position', base.attributes.position); g.setAttribute('uv', base.attributes.uv);
  const aPos = new Float32Array(N * 4), aCol = new Float32Array(N * 4);
  const nStatic = Math.min(glows.length, N - dyn.length * 4);
  const off = dyn.length * 4;
  for (let i = 0; i < nStatic; i++) { const q = glows[i], o = (off + i) * 4; aPos.set([q[0], q[1], q[2], q[3]], o); aCol.set([q[5] * q[8], q[6] * q[8], q[7] * q[8], q[4]], o); }
  g.setAttribute('aPos', new T.InstancedBufferAttribute(aPos, 4).setUsage(T.DynamicDrawUsage)); g.setAttribute('aCol', new T.InstancedBufferAttribute(aCol, 4).setUsage(T.DynamicDrawUsage));
  g.instanceCount = off + nStatic;
  const mat = new T.ShaderMaterial({
    transparent: true, depthWrite: false, blending: T.AdditiveBlending, fog: false, side: T.DoubleSide,
    polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
    uniforms: { uCamGround: { value: 0 }, uWet: { value: 0 }, uLights: { value: 0 }, uGain: { value: S.gain * (S1.on && Q.cfg.planar ? (S.s1Gain || 0.4) : 1) }, uTime: { value: 0 }, uBox: { value: new T.Vector4(ROAD.X0, ROAD.Y1, 1 / (ROAD.X1 - ROAD.X0), 1 / (ROAD.Y1 - ROAD.Y0)) },
      tClass: { value: ROAD.classTex }, tHeight: { value: heightTexture() }, tPatch: { value: ROAD.patchTex }, uFade: { value: new T.Vector2(S.fadeFrom, S.maxDist) }, uWidth: { value: S.width }, uSm: { value: new T.Vector2(S.smear, S.ripple) } },
    vertexShader: `
      attribute vec4 aPos; attribute vec4 aCol; uniform float uWidth; uniform vec2 uFade; uniform vec4 uBox; uniform float uCamGround; uniform vec2 uSm; uniform sampler2D tHeight;
      float terrain( vec2 xz ) { return texture2D( tHeight, vec2( ( xz.x - uBox.x ) * uBox.z, ( uBox.y + xz.y ) * uBox.w ) ).r; }
      varying vec2 vUv; varying vec4 vCol; varying vec3 vW; varying float vFade;
      void main() {
        vec3 foot = aPos.xyz; float h = aPos.w;
        vec2 toCam = cameraPosition.xz - foot.xz; float d = length(toCam); vec2 dir = toCam / max(d, 0.001);
        float hc = max(cameraPosition.y - uCamGround, 0.8);
        float len = max(d * h / (h + hc), 1.2) * uSm.x;                  // where the source's mirror image lands, toward the viewer
        vec2 side = vec2(-dir.y, dir.x);
        float w = aCol.w * uWidth * mix(0.7, 1.0, sin(uv.y * 3.14159)) * min(1.0 + max(d - len * 0.8, 0.0) / 40.0, 2.2);   // far smears are widened so they still read on a small screen
        vec2 p = foot.xz + dir * (len * (0.5 + 0.62 * uv.y) ) + side * (uv.x - 0.5) * w;   // a column centred where the lamp / sign image lands, not a fan from its foot
        vW = vec3(p.x, terrain(p) + 0.2 + 0.015 * length(p - cameraPosition.xz), p.y); vUv = uv; vCol = aCol;   // follows the terrain, lifted a little with distance
        vFade = smoothstep(7.0, 26.0, d - len * 0.8) * (1.0 - smoothstep(uFade.x, uFade.y, d)) * mix(0.55, 1.6, smoothstep(0.0, 1.0, 1.0 - hc / sqrt(d * d + hc * hc)));   // fresnel: stronger at a grazing angle
        gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0);
      }`,
    fragmentShader: `
      uniform float uWet, uLights, uGain, uTime; uniform vec2 uSm; uniform vec4 uBox; uniform sampler2D tClass, tPatch;
      varying vec2 vUv; varying vec4 vCol; varying vec3 vW; varying float vFade;
      void main() {
        vec2 ruv = vec2((vW.x - uBox.x) * uBox.z, (uBox.y + vW.z) * uBox.w);   // z = -y north
        vec4 cls = texture2D(tClass, ruv); float cl = cls.a * 255.0;
        float road = clamp(1.0 - cl / 60.0, 0.0, 1.0);
        float pud = texture2D(tPatch, vW.xz / 32.0).g;
        float trk = clamp((cls.b * 255.0 - 52.0) / 16.0, 0.0, 1.0);
        float dip = pud * 0.62 + trk * 0.5 + 0.06 * sin(vW.x * 0.7 + vW.z * 0.5);   // same dips as the ground's puddle mask: wheel tracks and low patches
        float wetm = mix(0.3, 1.0, smoothstep(0.35, 0.8, dip));
        float across = abs(vUv.x - 0.5) * 2.0;
        float shape = exp(-across * across * 3.2);
        float along = smoothstep(0.0, 0.5, vUv.y) * (1.0 - smoothstep(0.62, 1.0, vUv.y)) * 1.6;
        float rip = sin(vW.x * 3.1 + vW.z * 2.3 + uTime * 1.3 + pud * 12.0) * sin(vW.z * 7.0 - vW.x * 4.0 - uTime * 1.9);   // soft ripples
        float broken = 0.8 + 0.2 * rip;
        float wob = 1.0 + 0.22 * rip * uSm.y * (1.0 - vUv.y);
        float shape2 = exp(-pow(across * wob, 2.0) * 3.4) * (1.0 - smoothstep(0.35, 0.95, across));   // gaussian that reaches zero before the quad edge (no hard borders)
        float k = shape2 * along * broken * road * vFade * uWet * wetm * uGain * uLights;
        vec3 hot = vCol.rgb + vec3(0.35) * (1.0 - across) * (1.0 - vUv.y);   // pale core, coloured edge
        gl_FragColor = vec4(hot * (1.0 - exp(-k)) * 0.9, 1.0);   // soft knee: overlapping smears never burn to white
      }`,
  });
  streakMesh = new T.Mesh(g, mat); streakMesh.frustumCulled = false; streakMesh.renderOrder = 8; streakMesh.userData.noReflect = true; streakMesh.visible = false;
  streakMesh.userData.off = off; streakMesh.userData.aPos = g.attributes.aPos; streakMesh.userData.aCol = g.attributes.aCol;
  scene.add(streakMesh);
  console.log(`[reflect] fake streaks: ${nStatic} static + ${off} vehicle slots`);
}

const VEH = [
  [-0.85, 0.85, 1, [1.0, 0.1, 0.06], 0.55],  // tail lights (back = +z)
  [0.85, 0.85, 1, [1.0, 0.1, 0.06], 0.55],
  [-0.8, 0.8, -1, [1.0, 0.85, 0.55], 1.0],   // head lights (front = -z)
  [0.8, 0.8, -1, [1.0, 0.85, 0.55], 1.0],
];
function updateVehicleGlows(lights) {
  if (!streakMesh) return;
  const aPos = streakMesh.userData.aPos, aCol = streakMesh.userData.aCol;
  dyn.forEach((v, i) => {
    v.grp.updateMatrixWorld(true);
    const L = (v.grp.userData.length || 6.6) / 2;
    VEH.forEach((s, k) => {
      const o = (i * 4 + k) * 4;
      tmpV.set(s[0], s[1], s[2] * L).applyMatrix4(v.grp.matrixWorld);
      const on = k < 2 ? 1 : (v.head ? 1 : 0);
      aPos.array[o] = tmpV.x; aPos.array[o + 1] = v.grp.position.y; aPos.array[o + 2] = tmpV.z; aPos.array[o + 3] = s[1];
      aCol.array[o] = s[3][0] * s[4] * on; aCol.array[o + 1] = s[3][1] * s[4] * on; aCol.array[o + 2] = s[3][2] * s[4] * on; aCol.array[o + 3] = 1.1;
    });
  });
  aPos.needsUpdate = true; aCol.needsUpdate = true;
}

// perf2: the mirror pass is a CHEAP version of the world. What it must show on a wet road: the lit building fronts, the signs, the sky glow, the player's own vehicle.
// What it leaves out (it is a half-resolution, blurred, puddle-masked picture, so nobody can tell): people, traffic vehicles, every instanced prop (trees, bollards, bins,
// planters, lamps' bases) and everything farther than SETTINGS.reflect.far metres. Lamp heads, neon and tail lights come back as the fake smears (reflect.js streaks) and
// the spill light on the ground (updateSpill), so the road still reads as wet glass at a glance.
const farTiles = [];
let hideSig = '', hideAt = 0, tileList = [];
function collectHide() {
  hideList = []; tileList = []; const R = SETTINGS.reflect;
  const inVehicle = o => { for (let p = o.parent; p; p = p.parent) if (p.userData && p.userData.liveryIndex !== undefined) return true; return false; };   // traffic only: the player's vehicle stays in the picture
  scene0.traverse(o => {
    if (o.userData && o.userData.noReflect || o.name === 'pool') { hideList.push(o); return; }
    if (!o.isMesh) return;
    if (R.noGround && (o.userData.groundLike || o.userData.tileCull)) { hideList.push(o); return; }   // kerbs, pavements, terrain tiles: level with the road, nothing worth mirroring
    if (o.userData.tileLod || o.userData.kit) tileList.push(o);
    if (R.hideNear && o.userData.tileLod === 'near' || R.hideKit && o.userData.kit) { hideList.push(o); return; }
    if (o.isSkinnedMesh || (R.noInstanced && o.isInstancedMesh && !(o.material && o.material.isMeshBasicMaterial)) || inVehicle(o)) hideList.push(o);
  });
}

// nearest coloured light sources spill light on the wet ground (8 slots in the ground shader)
let spillT = 0; const spillTmp = [];
function updateSpill(camera, wet, lights, uniforms) {
  const S = SETTINGS.spill; uniforms.uSpillK.value = lights > 0.03 ? S.gain * lights : 0;   // look2c: neon and lamp light lands on the ground when it is dry too (wet makes it stronger in the shader)
  if (uniforms.uSpillK.value <= 0) return;
  const now = performance.now(); if (now - spillT < 250) return; spillT = now;
  const cx = camera.position.x, cz = camera.position.z; spillTmp.length = 0;
  for (const q of glows) { if (q[8] < 0.3) continue; const dx = q[0] - cx, dz = q[2] - cz, d2 = dx * dx + dz * dz; if (d2 < S.maxDist * S.maxDist) spillTmp.push([d2 - 40 * (q[5] + q[6] + q[7]) * q[8], q]); }
  spillTmp.sort((a, b) => a[0] - b[0]);
  for (let i = 0; i < 16; i++) {   // look2c: 16 slots (was 8); only the first 8 feed the rain-in-the-light code
    const q = spillTmp[i] && spillTmp[i][1], P = uniforms.uSpillP.value[i], C = uniforms.uSpillC.value[i];
    const E = i < 8 ? rainEmitters[i] : null; if (!q) { C.set(0, 0, 0); if (E) E.y = -999; continue; }
    if (E) { E.x = q[0]; E.y = q[1]; E.z = q[2]; E.h = q[3]; E.r = q[5] * q[8]; E.g = q[6] * q[8]; E.b = q[7] * q[8]; }
    P.set(q[0], -q[2], S.radius * (0.7 + 0.1 * Math.min(q[4], 6)), 0); C.set(q[5] * q[8], q[6] * q[8], q[7] * q[8]).multiplyScalar(S.colourGain);
  }
}

/** Run before the main render each frame. uniforms = the mirror uniforms used by the ground shader. */
export function updateReflect(camera, wet, lights, uniforms, time, carY) {
  const planar = Q.cfg.planar && wet > 0.03;
  uniforms.uRefl.value = planar ? 1 : 0;
  updateSpill(camera, wet, lights, uniforms);
  if (streakMesh) {
    const show = ((!Q.cfg.planar && Q.cfg.streaks) || (S1.on && !S1.noStreak)) && wet > 0.03;   // scene1: the light columns also draw over the planar mirror
    streakMesh.visible = show;
    if (show) { const u = streakMesh.material.uniforms; u.uWet.value = wet; u.uCamGround.value = carY; u.uLights.value = lights; u.uTime.value = time; updateVehicleGlows(lights); }
  }
  if (!planar) return;
  { const sig = scene0.children.length + ':' + Q.level + ':' + !!SETTINGS.reflect.hideNear + !!SETTINGS.reflect.hideKit + !!SETTINGS.reflect.noGround, now = performance.now(); if (!hideList || sig !== hideSig && now - hideAt > 1500) { hideSig = sig; hideAt = now; collectHide(); } }   // streaming tiles add scene children: look again (at most every 1.5 s)
  sizeTarget();
  mirror.planeY += (carY - mirror.planeY) * 0.2; if (!mirror.on) { mirror.planeY = carY; mirror.on = true; }
  const py = mirror.planeY, c = mirror.cam;
  // virtual camera (same maths as three's Reflector, plane = horizontal at py)
  camera.updateMatrixWorld();
  const cp = tmpV.setFromMatrixPosition(camera.matrixWorld);
  if (cp.y <= py + 0.05) return;
  const cpy = cp.y; c.position.set(cp.x, 2 * py - cpy, cp.z);
  rot.extractRotation(camera.matrixWorld);
  tmpL.set(0, 0, -1).applyMatrix4(rot).add(cp);
  tmpT.set(tmpL.x, 2 * py - tmpL.y, tmpL.z);
  c.up.set(0, 1, 0).applyMatrix4(rot); c.up.y = -c.up.y;
  c.lookAt(tmpT); c.far = Math.min(camera.far, SETTINGS.reflect.far); c.near = camera.near; c.fov = camera.fov; c.aspect = camera.aspect;
  c.updateProjectionMatrix(); c.updateMatrixWorld(); c.matrixWorldInverse.copy(c.matrixWorld).invert();
  const M = uniforms.uReflMat.value;
  M.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
  M.multiply(c.projectionMatrix).multiply(c.matrixWorldInverse);
  uniforms.uPlaneY.value = py; uniforms.tReflect.value = mirror.rt.texture;

  for (const o of tileList) {   // perf2: a tile (128 m of buildings) farther than tileFar from the camera is left out of the mirror: its walls are a few pixels in a half-resolution picture
    const g = o.geometry; if (!g.boundingBox) g.computeBoundingBox();
    if (g.boundingBox.distanceToPoint(cp) > (o.userData.kit ? SETTINGS.reflect.kitFar : SETTINGS.reflect.tileFar)) { o.userData._v = o.visible; o.visible = false; farTiles.push(o); }
  }
  for (const o of hideList) { o.userData._v = o.visible; o.visible = false; }
  // perf2: the road plane cuts the mirror picture with an OBLIQUE near plane in the projection matrix (Lengyel; the same as three's Reflector) instead of a renderer clipping plane:
  // a clipping plane gives every material a second shader program (about 40 extra compiles, the 7 s warm-up) and costs a plane test per fragment; this costs nothing and
  // every material uses the same program in the mirror pass as in the main pass. (uReflMat above was built from the plain projection, so the lookup is unchanged.)
  clipPl.set(tmpN.set(0, 1, 0), -(py - 0.03)).applyMatrix4(c.matrixWorldInverse); clipV.set(clipPl.normal.x, clipPl.normal.y, clipPl.normal.z, clipPl.constant);
  { const e = c.projectionMatrix.elements; qV.set((Math.sign(clipV.x) + e[8]) / e[0], (Math.sign(clipV.y) + e[9]) / e[5], -1, (1 + e[10]) / e[14]);
    clipV.multiplyScalar(2 / clipV.dot(qV)); e[2] = clipV.x; e[6] = clipV.y; e[10] = clipV.z + 1; e[14] = clipV.w; }
  const oldRT = renderer0.getRenderTarget(), oldAuto = renderer0.autoClear;
  renderer0.setRenderTarget(mirror.rt); renderer0.clear();
  renderer0.render(scene0, c);
  renderer0.setRenderTarget(oldRT);
  for (const o of hideList) o.visible = o.userData._v;
  for (const o of farTiles) o.visible = o.userData._v; farTiles.length = 0;
}
