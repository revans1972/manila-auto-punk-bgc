// Wet-road reflections (card wet).
//   high    : a real planar reflection - the scene is drawn once from a camera mirrored in the road plane, at half
//             resolution, into a render target; the ground shader (ground.js) samples it, blended by the puddle mask.
//   medium/low : cheap fake - vertically stretched, soft copies of lamps, neon signs and tail lights lie on the road.
// Both are driven by weather.wet and Q (quality.js).
import * as T from '../vendor/three.module.min.js';
import { SETTINGS } from './settings.js';
import { Q, onQuality } from './quality.js';
import { ROAD } from './ground.js';
import { ground } from './world.js';

// terrain height as a half-float texture (4 m cells) so streaks follow the hills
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

// ---------- planar reflection ----------
const mirror = { rt: null, cam: new T.PerspectiveCamera(), planeY: 0, on: false };
const clip = [new T.Plane(new T.Vector3(0, 1, 0), 0)];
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
    uniforms: { uCamGround: { value: 0 }, uWet: { value: 0 }, uLights: { value: 0 }, uGain: { value: S.gain }, uTime: { value: 0 }, uBox: { value: new T.Vector4(ROAD.X0, ROAD.Y1, 1 / (ROAD.X1 - ROAD.X0), 1 / (ROAD.Y1 - ROAD.Y0)) },
      tClass: { value: ROAD.classTex }, tHeight: { value: heightTexture() }, tPatch: { value: ROAD.patchTex }, uFade: { value: new T.Vector2(S.fadeFrom, S.maxDist) }, uWidth: { value: S.width } },
    vertexShader: `
      attribute vec4 aPos; attribute vec4 aCol; uniform float uWidth; uniform vec2 uFade; uniform vec4 uBox; uniform float uCamGround; uniform sampler2D tHeight;
      float terrain( vec2 xz ) { return texture2D( tHeight, vec2( ( xz.x - uBox.x ) * uBox.z, ( uBox.y + xz.y ) * uBox.w ) ).r; }
      varying vec2 vUv; varying vec4 vCol; varying vec3 vW; varying float vFade;
      void main() {
        vec3 foot = aPos.xyz; float h = aPos.w;
        vec2 toCam = cameraPosition.xz - foot.xz; float d = length(toCam); vec2 dir = toCam / max(d, 0.001);
        float hc = max(cameraPosition.y - uCamGround, 0.8);
        float len = max(d * h / (h + hc), 1.2);                  // where the source's mirror image lands, toward the viewer
        vec2 side = vec2(-dir.y, dir.x);
        float w = aCol.w * uWidth * mix(0.55, 1.5, uv.y);
        vec2 p = foot.xz + dir * (uv.y * len) + side * (uv.x - 0.5) * w;
        vW = vec3(p.x, terrain(p) + 0.2 + 0.015 * length(p - cameraPosition.xz), p.y); vUv = uv; vCol = aCol;   // follows the terrain, lifted a little with distance
        vFade = 1.0 - smoothstep(uFade.x, uFade.y, d);
        gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0);
      }`,
    fragmentShader: `
      uniform float uWet, uLights, uGain, uTime; uniform vec4 uBox; uniform sampler2D tClass, tPatch;
      varying vec2 vUv; varying vec4 vCol; varying vec3 vW; varying float vFade;
      void main() {
        vec2 ruv = vec2((vW.x - uBox.x) * uBox.z, (uBox.y + vW.z) * uBox.w);   // z = -y north
        float cl = texture2D(tClass, ruv).a * 255.0;
        float road = clamp(1.0 - cl / 60.0, 0.0, 1.0);
        float pud = texture2D(tPatch, vW.xz / 32.0).g;
        float across = abs(vUv.x - 0.5) * 2.0;
        float shape = exp(-across * across * 3.2);
        float along = pow(vUv.y, 1.4) * (1.0 - smoothstep(0.93, 1.0, vUv.y) * 0.6);
        float broken = 0.72 + 0.28 * sin(vW.x * 5.0 + vW.z * 9.0 + pud * 25.0);
        float k = shape * along * broken * road * vFade * uWet * (0.55 + 0.9 * pud) * uGain * uLights;
        gl_FragColor = vec4(vCol.rgb * k, 1.0);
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

function collectHide() {
  hideList = [];
  scene0.traverse(o => { if (o.userData && o.userData.noReflect || o.name === 'pool') hideList.push(o); });
}

/** Run before the main render each frame. uniforms = the mirror uniforms used by the ground shader. */
export function updateReflect(camera, wet, lights, uniforms, time, carY) {
  const planar = Q.cfg.planar && wet > 0.03;
  uniforms.uRefl.value = planar ? 1 : 0;
  if (streakMesh) {
    const show = !Q.cfg.planar && Q.cfg.streaks && wet > 0.03;
    streakMesh.visible = show;
    if (show) { const u = streakMesh.material.uniforms; u.uWet.value = wet; u.uCamGround.value = carY; u.uLights.value = lights; u.uTime.value = time; updateVehicleGlows(lights); }
  }
  if (!planar) return;
  if (!hideList) collectHide();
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
  c.lookAt(tmpT); c.far = camera.far; c.near = camera.near; c.fov = camera.fov; c.aspect = camera.aspect;
  c.updateProjectionMatrix(); c.updateMatrixWorld(); c.matrixWorldInverse.copy(c.matrixWorld).invert();
  const M = uniforms.uReflMat.value;
  M.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
  M.multiply(c.projectionMatrix).multiply(c.matrixWorldInverse);
  uniforms.uPlaneY.value = py; uniforms.tReflect.value = mirror.rt.texture;

  for (const o of hideList) { o.userData._v = o.visible; o.visible = false; }
  clip[0].constant = -(py - 0.03);
  const oldClip = renderer0.clippingPlanes, oldRT = renderer0.getRenderTarget(), oldAuto = renderer0.autoClear;
  renderer0.clippingPlanes = clip;
  renderer0.setRenderTarget(mirror.rt); renderer0.clear();
  renderer0.render(scene0, c);
  renderer0.setRenderTarget(oldRT); renderer0.clippingPlanes = oldClip;
  for (const o of hideList) o.visible = o.userData._v;
}
