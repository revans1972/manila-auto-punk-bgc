// Light in the air (card grade): soft additive cones under street lamps and in front of the player's headlights,
// glow sprites on lamps, signs and the car's lights, plus a haze tint (city glow at night, warm low-sun haze at sunrise/sunset).
// No ray-marching: two instanced meshes (one draw call each) with fade-by-angle shaders. Quality-gated through Q.cfg
// (cones, sprites, headCones). Lamps and signs register themselves while the world is built; the nearest ones to the camera are picked.
import * as T from '../vendor/three.module.min.js';
import { SETTINGS } from './settings.js';
import { Q } from './quality.js';

const A = SETTINGS.air;
const lamps = [];   // [x, y, z]
const signs = [];   // [x, y, z, r, g, b, size]
export function addAirLamp(x, y, z) { lamps.push(x, y, z); }
export function addAirSign(x, y, z, col, size) { signs.push(x, y, z, col[0], col[1], col[2], size); }

export const dbg = { hideSprites: false, hideCones: false, noHead: false, noLampCones: false, get sprites() { return sprites; }, get cones() { return cones; } };
let sprites = null, cones = null, spriteAttr = null, spriteCol = null, coneTint = null, camRef = null, carRef = null;
const SPR_MAX = 260, CONE_MAX = 100, DYN_SPR = 4, DYN_CONE = 2;   // the first slots are the player's headlights + tail lights
let nextPick = 0, pickedSprites = 0, pickedCones = 0;
const uni = { uLights: { value: 0 }, uWet: { value: 0 }, uCone: { value: A.coneOpacity }, uConeWet: { value: A.coneWet } };

export function initAir(scene, camera, car) {
  camRef = camera; carRef = car;
  // ---- glow sprites: one instanced billboard quad per light ----
  const sg = new T.InstancedBufferGeometry(); const q = new T.PlaneGeometry(1, 1);
  sg.index = q.index; sg.setAttribute('position', q.attributes.position); sg.setAttribute('uv', q.attributes.uv);
  spriteAttr = new T.InstancedBufferAttribute(new Float32Array(SPR_MAX * 4), 4).setUsage(T.DynamicDrawUsage);   // xyz + size
  spriteCol = new T.InstancedBufferAttribute(new Float32Array(SPR_MAX * 4), 4).setUsage(T.DynamicDrawUsage);    // rgb * strength + 1
  sg.setAttribute('aPos', spriteAttr); sg.setAttribute('aCol', spriteCol); sg.instanceCount = 0;
  const sm = new T.ShaderMaterial({
    transparent: true, depthWrite: false, blending: T.AdditiveBlending, fog: false, uniforms: uni,
    vertexShader: `
      attribute vec4 aPos; attribute vec4 aCol; varying vec2 vUv; varying vec4 vCol;
      void main() {
        vec4 mv = viewMatrix * vec4( aPos.xyz, 1.0 );
        float d = -mv.z;
        mv.xy += ( uv - 0.5 ) * 2.0 * aPos.w * ( 1.0 + d * ${A.distGrow.toFixed(4)} );
        mv.z += 0.6;                                  // nudge toward the camera so the lamp head does not cut the glow
        vUv = uv; vCol = aCol; vCol.rgb *= 1.0 - smoothstep( ${A.fadeFrom.toFixed(1)}, ${A.range.toFixed(1)}, d );   // far lights fade out so rows of lamps do not add up to a white wall
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      varying vec2 vUv; varying vec4 vCol;
      void main() {
        float r = length( vUv - 0.5 ) * 2.0;
        float t = max( 0.0, 1.0 - r ), u = max( 0.0, 1.0 - r * 1.8 );
        float g = t * t * ( 0.7 + 0.3 * t ) + 0.55 * u * u * u;   // soft halo with a hot core
        gl_FragColor = vec4( vCol.rgb * g, 1.0 );
      }`,
  });
  sprites = new T.Mesh(sg, sm); sprites.frustumCulled = false; sprites.renderOrder = 9; sprites.userData.noReflect = true; scene.add(sprites);

  // ---- cones: open tapered cylinders, narrow end bright (at the lamp), fading out and toward the silhouette ----
  const geo = new T.CylinderGeometry(0.12, 1, 1, 28, 1, true);   // top (uv.y = 1) at +y is the lamp end; unit height, unit bottom radius
  const cg = new T.InstancedBufferGeometry(); cg.index = geo.index;
  for (const k of ['position', 'normal', 'uv']) cg.setAttribute(k, geo.attributes[k]);
  coneTint = new T.InstancedBufferAttribute(new Float32Array(CONE_MAX * 4), 4).setUsage(T.DynamicDrawUsage);   // rgb + strength
  cg.setAttribute('aTint', coneTint);
  const cm = new T.ShaderMaterial({
    transparent: true, depthWrite: false, blending: T.AdditiveBlending, fog: false, side: T.DoubleSide, uniforms: uni,
    vertexShader: `
      attribute vec4 aTint; uniform float uLights, uWet, uCone, uConeWet; varying float vT; varying float vRim; varying vec4 vTint;
      void main() {
        vec4 wp = modelMatrix * instanceMatrix * vec4( position, 1.0 );
        vec3 n = normalize( mat3( modelMatrix * instanceMatrix ) * normal );
        vec3 v = normalize( cameraPosition - wp.xyz );
        vRim = clamp( abs( dot( n, v ) ), 0.0, 1.0 );        // edge of the cone fades: it reads as a soft volume, not a solid
        vT = uv.y; vTint = aTint;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }`,
    fragmentShader: `
      uniform float uLights, uWet, uCone, uConeWet; varying float vT; varying float vRim; varying vec4 vTint;
      void main() {
        float t = clamp( vT, 0.0, 1.0 );
        float a = t * sqrt( t ) * smoothstep( 0.0, 0.12, 1.0 - t ) * clamp( vRim, 0.0, 1.0 ) * sqrt( clamp( vRim, 0.0, 1.0 ) );     // bright at the lamp, gone before the ground
        float k = uCone * ( 1.0 + uConeWet * uWet ) * vTint.a;
        gl_FragColor = vec4( vTint.rgb * a * k, 1.0 );
      }`,
  });
  cones = new T.InstancedMesh(cg, cm, CONE_MAX); cones.frustumCulled = false; cones.renderOrder = 8; cones.userData.noReflect = true; cones.count = 0;
  cones.instanceMatrix.setUsage(T.DynamicDrawUsage); scene.add(cones);
  // ---- m24 lamp shafts: upright billboards hanging under the lamp head, wide at the ground end, soft at the sides ----
  const qg = new T.PlaneGeometry(1, 1), sh = new T.InstancedBufferGeometry(); sh.index = qg.index;
  sh.setAttribute('position', qg.attributes.position); sh.setAttribute('uv', qg.attributes.uv);
  shaftAttr = new T.InstancedBufferAttribute(new Float32Array(A.shaftMax * 4), 4).setUsage(T.DynamicDrawUsage);   // lamp xyz + strength
  sh.setAttribute('aPos', shaftAttr); sh.instanceCount = 0;
  shaftUni = { uCol: { value: new T.Color() }, uH: { value: A.shaftH }, uW: { value: A.shaftW } };
  shafts = new T.Mesh(sh, new T.ShaderMaterial({
    transparent: true, depthWrite: false, blending: T.AdditiveBlending, fog: false, side: T.DoubleSide, uniforms: shaftUni,
    vertexShader: `
      attribute vec4 aPos; uniform float uH, uW; varying vec2 vUv; varying float vK;
      void main() {
        vec3 toCam = cameraPosition - aPos.xyz; vec3 r = normalize( vec3( toCam.z, 0.0, -toCam.x ) + vec3( 1e-4, 0.0, 0.0 ) );   // horizontal, faces the camera
        float t = 1.0 - uv.y;                                        // 0 at the lamp, 1 at the ground
        float w = uW * ( 0.12 + 0.88 * t );
        vec3 p = aPos.xyz + r * ( uv.x - 0.5 ) * 2.0 * w - vec3( 0.0, t * uH, 0.0 );
        vUv = uv; vK = aPos.w * ( 1.0 - smoothstep( 40.0, 110.0, length( toCam ) ) );
        gl_Position = projectionMatrix * viewMatrix * vec4( p, 1.0 );
      }`,
    fragmentShader: `
      uniform vec3 uCol; varying vec2 vUv; varying float vK;
      void main() {
        float x = abs( vUv.x - 0.5 ) * 2.0, t = 1.0 - vUv.y;
        float side = pow( max( 0.0, 1.0 - x * x ), 1.6 );
        float along = smoothstep( 0.0, 0.08, t ) * pow( max( 0.0, 1.0 - t ), 1.3 );   // bright under the lamp, gone before the ground
        float streak = 0.8 + 0.2 * sin( x * 22.0 + t * 3.0 );                         // faint banding so it reads as light through dust, not a flat triangle
        gl_FragColor = vec4( uCol * side * along * streak * vK, 1.0 );
      }`,
  }));
  shafts.frustumCulled = false; shafts.renderOrder = 8; shafts.userData.noReflect = true; shafts.visible = false; scene.add(shafts);

  // ---- m24 ground mist: open tubes round the camera, thick at the ground, gone by mistH; additive so it lifts the darks with neon colour ----
  mistUni = { uCol: { value: new T.Color() }, uK: { value: 0 }, uH: { value: A.mistH }, uT: { value: 0 } };
  const mat = new T.ShaderMaterial({
    transparent: true, depthWrite: false, blending: T.AdditiveBlending, fog: false, side: T.BackSide, uniforms: mistUni,
    vertexShader: `varying vec3 vP; varying float vY; void main() { vP = position; vY = position.y; gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); }`,
    fragmentShader: `
      uniform vec3 uCol; uniform float uK, uH, uT; varying vec3 vP; varying float vY;
      void main() {
        float h = clamp( vY / uH, 0.0, 1.0 );
        float a = pow( 1.0 - h, 2.2 ) * smoothstep( 0.0, 0.03, vY + 0.4 );
        float ang = atan( vP.z, vP.x );
        float n = 0.78 + 0.22 * sin( ang * 5.0 + uT * 0.07 ) * sin( ang * 11.0 - uT * 0.05 );   // slow patchiness
        gl_FragColor = vec4( uCol * a * n * uK, 1.0 );
      }`,
  });
  mist = new T.Group(); mist.userData.noReflect = true;
  for (const r of A.mistR) { const g = new T.CylinderGeometry(r, r, A.mistH, 40, 1, true); g.translate(0, A.mistH / 2, 0); const m = new T.Mesh(g, mat); m.frustumCulled = false; m.renderOrder = 7; mist.add(m); }
  mist.visible = false; scene.add(mist);
  sprites.visible = cones.visible = false;
}
let shafts = null, shaftAttr = null, shaftUni = null, mist = null, mistUni = null, mistK = 0;
const mistC = new T.Color(), mistA = new T.Color(), mistB = new T.Color();

const M = new T.Matrix4(), Pq = new T.Quaternion(), Ps = new T.Vector3(), Pp = new T.Vector3(), up = new T.Vector3(0, 1, 0), tmp = new T.Vector3(), local = new T.Matrix4(), qa = new T.Quaternion();
const rot90 = new T.Quaternion().setFromAxisAngle(new T.Vector3(1, 0, 0), Math.PI / 2);   // cone +y axis -> +z (model front is -z, so the beam points to -z)

function setSprite(i, x, y, z, size, r, g, b) { const a = spriteAttr.array, c = spriteCol.array, o = i * 4; a[o] = x; a[o + 1] = y; a[o + 2] = z; a[o + 3] = size; c[o] = r; c[o + 1] = g; c[o + 2] = b; c[o + 3] = 1; }

/** Every frame: after updateDayCycle. lights = lightsOn(), wet 0..1. */
export function updateAir(dt, now, lights, wet, fogColor, groundY) {
  const cfg = Q.cfg, nSpr = cfg.sprites || 0, nCone = cfg.cones || 0;
  const on = lights > 0.02;
  uni.uLights.value = lights; uni.uWet.value = wet;
  // m24 mist: follows the camera on the ground; colour and strength from the hour table (tickHaze)
  mist.visible = mistK > 0.01; if (mist.visible) { mist.position.set(camRef.position.x, (groundY ?? 0) - 0.4, camRef.position.z); mistUni.uK.value = mistK * (1 + 0.5 * wet); mistUni.uCol.value.copy(mistC); mistUni.uT.value = now * 0.001; }
  shafts.visible = false;
  sprites.visible = on && nSpr > 0; cones.visible = on && (nCone > 0 || cfg.headCones);
  if (!on) return;
  const cam = camRef.position;

  // dynamic: the player's headlights (two beams, two glows) and tail lights
  const body = carRef; let nS = 0, nC = 0;
  const L = body.userData.length || 6.6, W = (body.userData.width || 2.2), H = A.head;
  body.updateMatrixWorld();
  if (cfg.headCones && !dbg.noHead) {
    for (const s of [-1, 1]) {
      const lx = s * W * H.spread, ly = H.height, lz = -L / 2;
      tmp.set(lx, ly, lz).applyMatrix4(body.matrixWorld);
      setSprite(nS++, tmp.x, tmp.y, tmp.z, A.headSprite, 1.0 * lights, 0.92 * lights, 0.75 * lights);
      // beam: apex at the lamp, widening forward and dropping slightly toward the road
      Pq.setFromAxisAngle(new T.Vector3(1, 0, 0), Math.PI / 2 - H.drop);
      Ps.set(H.radius, H.length, H.radius);
      Pp.set(lx, ly - Math.sin(H.drop) * H.length * 0.5, lz - Math.cos(H.drop) * H.length * 0.5);
      local.compose(Pp, Pq, Ps); M.multiplyMatrices(body.matrixWorld, local);
      cones.setMatrixAt(nC, M); coneTint.setXYZW(nC, H.colour[0], H.colour[1], H.colour[2], (H.opacity / A.coneOpacity) * lights); nC++;
    }
  } else nS += 0;
  for (const s of [-1, 1]) {
    tmp.set(s * W * 0.38, 0.95, L / 2).applyMatrix4(body.matrixWorld);
    setSprite(nS++, tmp.x, tmp.y, tmp.z, A.tailSprite, A.tailColour[0] * lights, A.tailColour[1] * lights, A.tailColour[2] * lights);
  }

  // periodic re-pick of the nearest lamps / signs
  if (now >= nextPick) {
    nextPick = now + A.refresh * 1000;
    const R2 = A.range * A.range, cx = cam.x, cz = cam.z;
    const near = [];
    for (let i = 0; i < lamps.length; i += 3) { const dx = lamps[i] - cx, dz = lamps[i + 2] - cz, d = dx * dx + dz * dz; if (d < R2) near.push([d, i]); }
    near.sort((a, b) => a[0] - b[0]);
    pickedCones = Math.min(nCone, near.length); pickedSprites = 0;
    picked.lamps = near.slice(0, Math.max(pickedCones, Math.min(near.length, nSpr)));
    const ns = [];
    for (let i = 0; i < signs.length; i += 7) { const dx = signs[i] - cx, dz = signs[i + 2] - cz, d = dx * dx + dz * dz; if (d < R2) ns.push([d, i]); }
    ns.sort((a, b) => a[0] - b[0]); picked.signs = ns;
  }
  const lg = A.lampGain * lights * (1 + 0.4 * wet), sg = A.signGain * lights * (1 + 0.4 * wet);
  // cones under the nearest lamps
  const nl = picked.lamps || [];
  const H0 = A.coneHeight, R0 = A.coneRadius * (1 + 0.15 * wet), col = A.coneColour;
  for (let j = 0; j < (dbg.noLampCones ? 0 : Math.min(nCone, nl.length)) && nC < CONE_MAX; j++) {
    const i = nl[j][1]; const x = lamps[i], y = lamps[i + 1], z = lamps[i + 2];
    Pp.set(x, y - H0 / 2, z); Ps.set(R0, H0, R0); Pq.identity(); local.compose(Pp, Pq, Ps);
    cones.setMatrixAt(nC, local); coneTint.setXYZW(nC, col[0], col[1], col[2], lights); nC++;
  }
  // m24 shafts under the nearest lamps
  { let ns = 0; const a = shaftAttr.array, gk = A.shaftGain * lights * (1 + 0.5 * wet);
    for (let j = 0; j < nl.length && ns < A.shaftMax; j++, ns++) { const i = nl[j][1], o = ns * 4; a[o] = lamps[i]; a[o + 1] = lamps[i + 1]; a[o + 2] = lamps[i + 2]; a[o + 3] = gk; }
    shaftAttr.needsUpdate = true; shafts.geometry.instanceCount = (nCone > 0 && !dbg.hideCones) ? ns : 0; shafts.visible = ns > 0 && nCone > 0;
    shaftUni.uCol.value.setRGB(...A.shaftColour); }
  // glow sprites: lamps first, then signs, until the quality budget is used
  for (let j = 0; j < nl.length && nS < DYN_SPR + nSpr && nS < SPR_MAX; j++) {
    const i = nl[j][1]; setSprite(nS++, lamps[i], lamps[i + 1], lamps[i + 2], A.lampSprite, 1.0 * lg, 0.78 * lg, 0.42 * lg);
  }
  const sl = picked.signs || [];
  for (let j = 0; j < sl.length && nS < DYN_SPR + nSpr && nS < SPR_MAX; j++) {
    const i = sl[j][1]; setSprite(nS++, signs[i], signs[i + 1], signs[i + 2], signs[i + 6] * A.signSprite * 0.5, signs[i + 3] * sg, signs[i + 4] * sg, signs[i + 5] * sg);
  }
  if (dbg.hideSprites) nS = 0; if (dbg.hideCones) nC = 0;
  sprites.geometry.instanceCount = nS; spriteAttr.needsUpdate = spriteCol.needsUpdate = true;
  cones.count = nC; cones.instanceMatrix.needsUpdate = true; coneTint.needsUpdate = true;
}
const picked = { lamps: null, signs: null };

const warmC = new T.Color(), nightC = new T.Color(), tintC = new T.Color(), HT = A.hazeTable;
/** Haze: fog colour follows the sky horizon, pulled toward the hour's neon-ish tint; plus the (smaller) warm low-sun haze and night city glow. Sets the mist colour/strength. Call right after updateDayCycle. */
export function tickHaze(fog, time, wet) {
  const h = time.hour; let i = 0; while (i < HT.length - 2 && h >= HT[i + 1][0]) i++;
  const a = HT[i], b = HT[i + 1], k = Math.min(1, Math.max(0, (h - a[0]) / (b[0] - a[0]))), s = k * k * (3 - 2 * k), L = (x, y) => x + (y - x) * s;
  const low = Math.max(0, 1 - Math.abs(time.sunDir.y) / 0.42);          // 1 with the sun on the horizon, 0 high or well below
  warmC.setRGB(...A.hazeWarm).multiplyScalar(A.hazeWarmK * low * (1 - 0.5 * wet) * (time.sunDir.y > -0.1 ? 1 : 0.5));
  nightC.setRGB(...A.hazeNight).multiplyScalar(time.lights * (1 + A.hazeWet * 10 * wet));
  tintC.set(a[1]).lerp(mistB.set(b[1]), s);
  fog.color.lerp(tintC, L(a[2], b[2]) * (1 - 0.6 * wet)).add(warmC).add(nightC);
  fog.near *= L(a[3], b[3]) * (1 - (1 - A.fogNightNear) * time.lights); fog.far *= L(a[4], b[4]);
  mistC.set(a[5]).lerp(mistB.set(b[5]), s); mistK = L(a[6], b[6]) * 0.9;
}
