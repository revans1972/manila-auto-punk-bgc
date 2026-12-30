// Damage you can see (card t_0b025d97).
//  * Player jeepney: every hit pushes the sheet metal in on the side that was struck (vertex push, noisy so it looks crumpled), scuffs the
//    enamel to dark primer there (vertex colour), and adds sparks. By stage: 25 % dents + scuffs, 50 % cracked windscreen + one headlamp
//    out (the beam too), 75 % a bumper hanging off one end + grey smoke from the bonnet, 100 % black smoke, steering pull, limp speed (car.js).
//  * Traffic vehicles you hit: their own dented/darkened copy of the paint (made on first hit, undone when recycled) + flashing hazard lamps.
// All numbers: SETTINGS.damage. The same "wreck" engine works on any model: it keeps the original vertices and recomputes from a hit list.
import * as T from '../vendor/three.module.min.js';
import { st, car, SIZE } from './car.js';
import { VM, trackMat, untrackMat } from './vehicles.js';
import { vehicleLookShader } from './vehicleshader.js';   // look1
import { SETTINGS } from './settings.js';
import { state as day } from './daycycle.js';
import { data, commit } from './save.js';

const DD = SETTINGS.damage, DT = DD.dent;
const hash3 = (x, y, z) => { const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453; return s - Math.floor(s); };
const clamp01 = v => Math.max(0, Math.min(1, v));
const SKIP = new Set(['shadow', 'pool', 'underglow', 'string-lights', 'flags']);
const LIGHTMATS = new Set(Object.values(VM));

// ------------------------------------------------------------------------------------------------ paint shader
// Scuffs and dents are painted per pixel (the jeepney's panels are big and low-poly, vertex colours cannot show a local scuff): each hit is a
// sphere in model space; inside it the enamel darkens to primer with silver scratch lines and rust at the edge, and the surface normal is
// bent into a crumpled bowl, so light runs across the dent. Up to 16 hits per vehicle.
const HITS = 16;
const GLSL_COMMON = `
varying vec3 vLoc; varying vec3 vDX; varying vec3 vDY; varying vec3 vDZ;`;
const GLSL_FRAG = `
uniform vec4 uHitA[${HITS}]; uniform vec4 uHitB[${HITS}]; uniform int uN; uniform float uGrime;
float h3(vec3 p){ return fract(sin(dot(p, vec3(127.1,311.7,74.7))) * 43758.5453); }
float vn(vec3 p){ vec3 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
  return mix(mix(mix(h3(i),h3(i+vec3(1,0,0)),f.x), mix(h3(i+vec3(0,1,0)),h3(i+vec3(1,1,0)),f.x), f.y), mix(mix(h3(i+vec3(0,0,1)),h3(i+vec3(1,0,1)),f.x), mix(h3(i+vec3(0,1,1)),h3(i+vec3(1,1,1)),f.x), f.y), f.z); }`;
function paintShader(shader, U) {
  shader.uniforms.uHitA = U.A; shader.uniforms.uHitB = U.B; shader.uniforms.uN = U.N; shader.uniforms.uGrime = U.G;
  shader.vertexShader = shader.vertexShader.replace('void main() {', GLSL_COMMON + `
void main() {`)
    .replace('#include <begin_vertex>', `#include <begin_vertex>
  vLoc = transformed; vDX = normalMatrix * vec3(1.0,0.0,0.0); vDY = normalMatrix * vec3(0.0,1.0,0.0); vDZ = normalMatrix * vec3(0.0,0.0,1.0);`);
  shader.fragmentShader = shader.fragmentShader.replace('void main() {', GLSL_COMMON + GLSL_FRAG + `
void main() {`)
    .replace('#include <color_fragment>', `#include <color_fragment>
  float wMask = 0.0; vec3 wBump = vec3(0.0);
  for (int i = 0; i < ${HITS}; i++) { if (i >= uN) break;
    vec3 dd = vLoc - uHitA[i].xyz; float q = length(dd) / (uHitA[i].w * 1.3);
    if (q < 1.0) { float f = smoothstep(0.0, 0.7, 1.0 - q); float n = vn(vLoc * 7.0 + float(i) * 3.1);
      wMask = max(wMask, f * uHitB[i].x * (0.55 + 0.7 * n));
      wBump += normalize(dd + vec3(0.0001)) * (2.0 * (1.0 - q)) * (0.4 + n) * uHitB[i].y * f * 7.0; } }
  wMask = clamp(wMask, 0.0, 1.0);
  float wScr = smoothstep(0.88, 0.93, fract(dot(vLoc, vec3(3.1, 8.7, 13.3)) + vn(vLoc * 3.0) * 2.0));
  float wRust = smoothstep(0.25, 0.7, vn(vLoc * 11.0));
  diffuseColor.rgb *= uGrime;
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.07, 0.065, 0.065), wMask * 0.9);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.34, 0.17, 0.09), wMask * wRust * (1.0 - wMask) * 1.6);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.62, 0.6, 0.58), wScr * smoothstep(0.3, 0.8, wMask) * 0.55);`)
    .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
  roughnessFactor = mix(roughnessFactor, 0.95, wMask);`)
    .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
  metalnessFactor *= (1.0 - wMask);`)
    .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
  normal = normalize(normal - (vDX * wBump.x + vDY * wBump.y + vDZ * wBump.z));`);
}

// ------------------------------------------------------------------------------------------------ the wreck engine
/** A set of meshes whose geometry can be dented and darkened from a hit list. hit: { x, y, z (model space), nx, nz (outward, unit), dp (damage points), R, depth, dark } */
class Wreck {
  constructor(root, opts = {}) {
    this.root = root; this.opts = opts; this.recs = []; this.hits = []; this.state = { grime: 0, bumper: 0, bumperSide: 1, lampOut: false, lampSide: 1 };
    this.U = { A: { value: new Float32Array(HITS * 4) }, B: { value: new Float32Array(HITS * 4) }, N: { value: 0 }, G: { value: 1 } };
    root.traverse(m => {
      if (!m.isMesh || SKIP.has(m.name) || m.userData.noWreck) return;
      const g0 = m.geometry, mat0 = m.material, paint = !LIGHTMATS.has(mat0) && mat0.isMeshStandardMaterial && !mat0.transparent;
      const geo = g0.clone(), n = geo.attributes.position.count; let col = geo.attributes.color || null, col0 = null;
      let mat = mat0;
      if (paint) { mat = mat0.clone(); trackMat(mat, !!mat0.emissiveMap); mat.onBeforeCompile = sh => { paintShader(sh, this.U); vehicleLookShader(sh, 'paint'); }; mat.customProgramCacheKey = () => 'wreckpaint-look1'; }
      if (col) col0 = col.array.slice();
      m.geometry = geo; m.material = mat;
      this.recs.push({ mesh: m, g0, mat0, mat: paint ? mat : null, pos0: geo.attributes.position.array.slice(), col0, hasCol: !!col && !paint, paint, name: m.name });
    });
  }
  total() { let s = 0; for (const h of this.hits) s += h.dp; return s; }
  addHit(px, py, pz, nx, nz, dp) {
    const m = clamp01(dp / 25), R = DT.radius + DT.radiusGrow * 0.35 * m;
    // a new hit close to an old one deepens it instead of adding another crater
    for (const h of this.hits) if (Math.hypot(h.x - px, h.z - pz) < 0.45) { h.dp += dp; h.depth = Math.min(DT.max, h.depth + DT.depth * (0.3 + 0.7 * m)); h.dark = Math.min(1, h.dark + 0.4 * m); h.R = Math.max(h.R, R); return; }
    this.hits.push({ x: px, y: py, z: pz, nx, nz, dp, R, depth: DT.depth * (0.3 + 0.7 * m), dark: 0.35 + 0.65 * m });
    if (this.hits.length > DT.maxHits) { let k = 0; for (let i = 1; i < this.hits.length; i++) if (this.hits[i].dp < this.hits[k].dp) k = i; const lost = this.hits.splice(k, 1)[0]; this.hits[0].dp += lost.dp; }
  }
  /** rewrite every vertex from the originals + hit list + flags */
  rebuild() {
    const S = this.state, grime = 1 - Math.min(0.5, DT.grime * this.total() * 1.0), U = this.U;
    this.hits.slice(0, HITS).forEach((h, i) => { U.A.value.set([h.x, h.y, h.z, h.R], i * 4); U.B.value.set([h.dark * DT.dark, h.depth, 0, 0], i * 4); });
    U.N.value = Math.min(HITS, this.hits.length); U.G.value = grime;
    for (const r of this.recs) {
      const pa = r.mesh.geometry.attributes.position, p = pa.array, p0 = r.pos0, ca = r.hasCol ? r.mesh.geometry.attributes.color : null, c = ca ? ca.array : null, c0 = r.col0;
      const droops = this.opts.bumper && S.bumper > 0 && (r.name === 'chrome' || r.name === 'glow');
      const lampOut = this.opts.bumper && S.lampOut && r.name === 'glow';
      for (let i = 0, n = pa.count; i < n; i++) {
        const o = i * 3; let x = p0[o], y = p0[o + 1], z = p0[o + 2], dx = 0, dy = 0, dz = 0, dark = 0, scuff = 0;
        for (let k = 0; k < this.hits.length; k++) {
          const h = this.hits[k], ax = x - h.x, ay = y - h.y, az = z - h.z, d2 = ax * ax + ay * ay + az * az;
          if (d2 < h.R * h.R) {
            const f = 1 - Math.sqrt(d2) / h.R, w = f * f * (0.62 + 0.76 * hash3(x, y, z)) * h.depth;
            dx -= h.nx * w; dz -= h.nz * w; dy -= 0.22 * w; dark += h.dark * f * f;
          }
        }
        if (dx || dy || dz) { const l = Math.hypot(dx, dy, dz); if (l > DT.max) { const k = DT.max / l; dx *= k; dy *= k; dz *= k; } x += dx; y += dy; z += dz; }
        if (droops && z0low(r.name, p0[o + 1], p0[o + 2])) {   // the front bumper bar: one end sags and swings out
          const t = clamp01((p0[o] * S.bumperSide + 0.2) / 1.3), s = t * t * (3 - 2 * t);
          y -= S.bumper * s; z -= S.bumper * 0.3 * s; x += S.bumperSide * S.bumper * 0.12 * s;
        }
        p[o] = x; p[o + 1] = y; p[o + 2] = z;
        if (c) {
          let r0 = c0[o], g0 = c0[o + 1], b0 = c0[o + 2];
          if (lampOut && p0[o + 2] < -3.0 && p0[o + 1] > 0.85 && p0[o + 1] < 1.25 && p0[o] * S.lampSide > 0.55) { r0 *= 0.07; g0 *= 0.07; b0 *= 0.07; }
          c[o] = r0; c[o + 1] = g0; c[o + 2] = b0;
        }
      }
      pa.needsUpdate = true; if (ca) ca.needsUpdate = true;
      r.mesh.geometry.computeBoundingSphere();
    }
  }
  /** put the original geometry and materials back and free the copies */
  restore() {
    for (const r of this.recs) { r.mesh.geometry.dispose(); r.mesh.geometry = r.g0; r.mesh.material = r.mat0; if (r.mat) untrackMat(r.mat); }
    this.recs.length = 0; this.hits.length = 0;
  }
}
const z0low = (name, y, z) => z < -3.0 && (name === 'chrome' ? y < 0.75 : y < 0.75);   // bumper bar (and its small lamps) only

// ------------------------------------------------------------------------------------------------ particles (smoke and sparks)
const PT_VS = `attribute float aSize; attribute float aAlpha; attribute vec3 aCol; uniform float uScale; varying float vA; varying vec3 vC;
void main(){ vec4 mv = modelViewMatrix * vec4(position,1.0); gl_Position = projectionMatrix * mv; gl_PointSize = max(1.0, aSize * uScale / max(0.1, -mv.z)); vA = aAlpha; vC = aCol; }`;
const PT_FS = `varying float vA; varying vec3 vC; void main(){ float d = length(gl_PointCoord - 0.5) * 2.0; float a = smoothstep(0.0, 0.75, 1.0 - d); if (a * vA < 0.003) discard; gl_FragColor = vec4(vC, vA * a); }`;
class Particles {
  constructor(max, additive, order) {
    this.max = max; this.p = []; const g = new T.BufferGeometry();
    this.pos = new Float32Array(max * 3); this.size = new Float32Array(max); this.alpha = new Float32Array(max); this.col = new Float32Array(max * 3);
    g.setAttribute('position', new T.BufferAttribute(this.pos, 3)); g.setAttribute('aSize', new T.BufferAttribute(this.size, 1)); g.setAttribute('aAlpha', new T.BufferAttribute(this.alpha, 1)); g.setAttribute('aCol', new T.BufferAttribute(this.col, 3));
    this.u = { uScale: { value: 600 } };
    const m = new T.ShaderMaterial({ uniforms: this.u, vertexShader: PT_VS, fragmentShader: PT_FS, transparent: true, depthWrite: false, blending: additive ? T.AdditiveBlending : T.NormalBlending, toneMapped: false, fog: false });
    this.pts = new T.Points(g, m); this.pts.frustumCulled = false; this.pts.renderOrder = order; this.pts.userData.noShadow = true; this.pts.userData.noReflect = true;
    const v = new T.Vector2(); this.pts.onBeforeRender = (r, s, cam) => { const t = r.getRenderTarget(); const h = t ? t.height : r.getDrawingBufferSize(v).y; this.u.uScale.value = h / (2 * Math.tan(cam.fov * Math.PI / 360)); };
    g.setDrawRange(0, 0);
  }
  add(o) { if (this.p.length >= this.max) this.p.shift(); this.p.push(o); }
  /** step(o, dt) -> false to kill; fills x,y,z,size,a,r,g,b */
  update(dt, step) {
    const L = this.p; for (let i = L.length - 1; i >= 0; i--) { L[i].age += dt; if (L[i].age >= L[i].life) L.splice(i, 1); }
    for (let i = 0; i < L.length; i++) {
      const o = L[i]; step(o, dt); const k = i * 3;
      this.pos[k] = o.x; this.pos[k + 1] = o.y; this.pos[k + 2] = o.z; this.size[i] = o.size; this.alpha[i] = o.a; this.col[k] = o.r; this.col[k + 1] = o.g; this.col[k + 2] = o.b;
    }
    const g = this.pts.geometry; g.setDrawRange(0, L.length);
    for (const a of ['position', 'aSize', 'aAlpha', 'aCol']) g.attributes[a].needsUpdate = true;
  }
}
let smoke = null, sparks = null, smokeAcc = 0;

// ------------------------------------------------------------------------------------------------ the player's jeepney
let pw = null, crack = null, crackMats = null, pool = null, poolGeo0 = null, poolGeoOut = null, lastStage = -1, lastSig = '';
const stageOf = d => DD.stages.filter(s => d >= s - 1e-6).length;

function crackTex(level) {
  const c = document.createElement('canvas'); c.width = 512; c.height = 170; const g = c.getContext('2d'); g.clearRect(0, 0, 512, 170);
  g.lineCap = 'round'; g.strokeStyle = 'rgba(235,245,255,0.85)'; g.shadowColor = 'rgba(180,220,255,0.9)'; g.shadowBlur = 3;
  let s = 1234 + level * 99; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const ox = level === 1 ? 330 : 200, oy = level === 1 ? 60 : 85, spokes = level === 1 ? 7 : 14, rings = level === 1 ? 2 : 4;
  for (let i = 0; i < spokes; i++) {   // spokes from the impact point with a kink or two, then a few connecting rings
    const a = (i / spokes) * 6.283 + rnd() * 0.4, len = (level === 1 ? 70 : 150) * (0.5 + rnd() * 0.8); let x = ox, y = oy; g.lineWidth = 1.6 + rnd() * 1.2; g.beginPath(); g.moveTo(x, y);
    for (let k = 1; k <= 4; k++) { const aa = a + (rnd() - 0.5) * 0.35; x += Math.cos(aa) * len / 4; y += Math.sin(aa) * len / 4 * 0.75; g.lineTo(x, y); } g.stroke();
  }
  g.lineWidth = 1;
  for (let r = 1; r <= rings; r++) { g.beginPath(); for (let i = 0; i <= 12; i++) { const a = i / 12 * 6.283, rr = r * (level === 1 ? 28 : 34) * (0.8 + rnd() * 0.4); const x = ox + Math.cos(a) * rr, y = oy + Math.sin(a) * rr * 0.7; i ? g.lineTo(x, y) : g.moveTo(x, y); } g.stroke(); }
  g.fillStyle = 'rgba(255,255,255,0.9)'; g.beginPath(); g.arc(ox, oy, 4, 0, 7); g.fill();
  const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 4; return t;
}

export function initDamage(scene) {
  smoke = new Particles(DD.smoke.max, false, 7); sparks = new Particles(DD.sparks.max, true, 8); scene.add(smoke.pts, sparks.pts);
  crackMats = [1, 2].map(l => new T.MeshBasicMaterial({ map: crackTex(l), transparent: true, depthWrite: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }));
  crack = new T.Mesh(new T.PlaneGeometry(1.64, 0.55), crackMats[0]); crack.position.set(0, 1.768, -1.312); crack.rotation.set(0.295, Math.PI, 0); crack.renderOrder = 3; crack.visible = false; crack.userData.noShadow = true; crack.name = 'windscreen-crack';
  st.damage = clamp01(data.damage / 100) * 100;
}

/** garage.js calls this each time it builds a fresh jeepney body: the dents are re-made on the new body */
export function bindBody(body) {
  const had = pw ? pw.hits.slice() : null, state = pw ? { ...pw.state } : null;
  if (pw) pw.restore();
  pw = new Wreck(body, { bumper: true }); if (had) { pw.hits = had; Object.assign(pw.state, state); }
  body.add(crack); pool = car.getObjectByName('pool'); if (pool && !poolGeo0) poolGeo0 = pool.geometry;
  lastSig = ''; if (!pw.hits.length && st.damage > 0.5) synth(st.damage); refresh(true);
}

/** make hits so the body shows `pct` damage (used when a saved game loads, and by repairs that lower the level) */
function synth(pct) {
  let have = pw.total(); let seed = 77 + Math.round(pct);
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const SPOTS = [[-3.3, 0], [-3.3, 0.7], [-3.3, -0.7], [-1.2, 1.15], [0.8, -1.15], [-2.0, 1.1], [1.8, 1.1], [3.3, 0.2]];   // [z, x] on the body
  let guard = 0;
  while (have < pct - 0.5 && guard++ < 40) {
    const [z, x] = SPOTS[Math.floor(rnd() * SPOTS.length)], dp = Math.min(pct - have, 8 + rnd() * 14), end = Math.abs(z) > 2.5;
    pw.addHit(x + (rnd() - 0.5) * 0.3, 0.95 + rnd() * 0.3, z + (rnd() - 0.5) * 0.4, end ? 0 : Math.sign(x), end ? Math.sign(z) : 0, dp); have += dp;
  }
}

/** a hit on the player: (l, w) = unit direction from the body centre to the thing that was hit (l forward, w left, in the car's frame); dp = damage points just added */
export function playerHit(l, w, dp, speed) {
  if (!pw) return;
  const K = SETTINGS.vehicleScale, Lh = SIZE.length / K / 2 - 0.15, Wh = SIZE.width / K / 2 - 0.05, s = 1 / Math.max(Math.abs(l) / Lh, Math.abs(w) / Wh, 1e-6);
  const px = -w * s, pz = -l * s, ln = Math.hypot(px / Wh, pz / Lh) || 1;
  const front = Math.abs(l * Lh) > Math.abs(w * Wh) ? 1 : 0;
  const nx = front ? 0 : Math.sign(px) , nz = front ? Math.sign(pz) : 0;
  void ln;
  if (dp > 0.2) { pw.addHit(px, 0.85 + 0.2 * (1 - front), pz, nx, nz, dp); if (Math.abs(px) > 0.2) { dmgInfo.side = Math.sign(px); if (front) { pw.state.lampSide = Math.sign(px); pw.state.bumperSide = Math.sign(px); } } }
  sparkBurst(px, 0.8, pz, nx, nz, Math.min(1.4, 0.45 + speed / 12));
  if (dp > 0.2) refresh(true);
}

/** the level changed outside a hit (repair, patch-up, loaded save): rescale the dents to match */
export function setDamage(pct) {
  st.damage = Math.max(0, Math.min(100, pct)); data.damage = st.damage; commit();
  if (pw) {
    const tot = pw.total();
    if (st.damage <= 0.01) { pw.hits.length = 0; } else if (tot > st.damage + 0.5) { const k = st.damage / tot; for (const h of pw.hits) { h.dp *= k; h.depth *= k; h.dark *= k; } pw.hits = pw.hits.filter(h => h.depth > 0.012); } else if (tot < st.damage - 0.5) synth(st.damage);
    refresh(true);
  }
}
const sigOf = () => [st.damage >= DD.cracked ? (st.damage >= DD.bumper ? 2 : 1) : 0, st.damage >= DD.lampOut ? 1 : 0, st.damage >= DD.bumper ? (st.damage >= 100 ? 2 : 1) : 0, pw ? pw.hits.length + ':' + Math.round(pw.total()) : 0].join('|');
function refresh(force) {
  if (!pw) return; const sig = sigOf(); if (!force && sig === lastSig) return; lastSig = sig;
  const S = pw.state, lvl = st.damage >= DD.cracked ? (st.damage >= DD.bumper ? 2 : 1) : 0;
  S.bumper = st.damage >= DD.bumper ? DD.bumperDrop[st.damage >= 100 ? 1 : 0] : 0; S.lampOut = st.damage >= DD.lampOut;
  crack.visible = lvl > 0; if (lvl > 0) crack.material = crackMats[lvl - 1];
  pw.rebuild();
  if (pool && poolGeo0) {   // the beam of the dead lamp goes out too
    if (S.lampOut) { if (!poolGeoOut) { poolGeoOut = poolGeo0.clone(); } const pa = poolGeoOut.attributes.position, ca = poolGeoOut.attributes.color; for (let i = 0; i < pa.count; i++) { const sd = poolGeoOut.attributes.side, o = (sd ? sd.getX(i) * S.lampSide > 0 : pa.getY(i) > 0.1 && pa.getX(i) * S.lampSide > 0.2) ? 0 : 1; ca.setXYZ(i, poolGeo0.attributes.color.getX(i) * o, poolGeo0.attributes.color.getY(i) * o, poolGeo0.attributes.color.getZ(i) * o); } ca.needsUpdate = true; pool.geometry = poolGeoOut; }
    else pool.geometry = poolGeo0;
  }
}

const V = new T.Vector3();
function sparkBurst(lx, ly, lz, nx, nz, k) {
  if (!sparks) return; const SP = DD.sparks, n = Math.round(SP.perHit * k); car.updateMatrixWorld(); V.set(lx, ly, lz); car.localToWorld(V);
  const out = new T.Vector3(nx, 0, nz).transformDirection(car.matrixWorld);
  for (let i = 0; i < n; i++) {
    const sp = SP.speed[0] + Math.random() * (SP.speed[1] - SP.speed[0]);
    sparks.add({ x: V.x, y: V.y, z: V.z, vx: out.x * sp * 0.6 + (Math.random() - 0.5) * sp, vy: Math.random() * sp * 0.7 + 1, vz: out.z * sp * 0.6 + (Math.random() - 0.5) * sp, age: 0, life: SP.life * (0.5 + Math.random() * 0.7), size: SP.size * (0.6 + Math.random() * 0.8), a: 1, r: SP.colour[0], g: SP.colour[1] * (0.7 + Math.random() * 0.5), b: SP.colour[2] });
  }
}
const sparkStep = (o, dt) => { o.vy -= 9 * dt; o.x += o.vx * dt; o.y += o.vy * dt; o.z += o.vz * dt; if (o.y < 0.02 && o.vy < 0) { o.vy *= -0.3; o.vx *= 0.6; o.vz *= 0.6; } const f = 1 - o.age / o.life; o.a = f; };
const smokeStep = (o, dt) => { o.x += o.vx * dt; o.y += o.vy * dt; o.z += o.vz * dt; const t = o.age / o.life; o.size = o.s0 + (o.s1 - o.s0) * Math.sqrt(t); o.a = Math.min(0.95, DD.smoke.alpha * Math.min(1, t * 5) * (1 - t * 0.85) * o.k); o.vx *= 1 - 0.8 * dt; o.vz *= 1 - 0.8 * dt; };

// ------------------------------------------------------------------------------------------------ traffic vehicles you hit
const wrecked = [];   // traffic entries (c) with a dented copy
const HAZ = new T.MeshBasicMaterial({ color: new T.Color(DD.hazard.colour), toneMapped: false, fog: false });
let hazGeo = null;
function hazardMesh(L, W) {
  const sz = DD.hazard.size, parts = [];
  for (const sx of [-1, 1]) for (const sz2 of [-1, 1]) parts.push(new T.SphereGeometry(sz, 8, 6).translate(sx * (W / 2 - 0.12), 0.78, sz2 * (L / 2 - 0.1)));
  const g = parts.length ? mergeSimple(parts) : null; const m = new T.Mesh(g, HAZ); m.name = 'hazard'; m.userData.noShadow = true; m.frustumCulled = false; return m;
}
function mergeSimple(list) {
  let n = 0; for (const g of list) n += g.attributes.position.count; const pos = new Float32Array(n * 3), idx = []; let o = 0;
  for (const g of list) { pos.set(g.attributes.position.array, o * 3); const gi = g.index.array; for (let i = 0; i < gi.length; i++) idx.push(gi[i] + o); o += g.attributes.position.count; }
  const m = new T.BufferGeometry(); m.setAttribute('position', new T.BufferAttribute(pos, 3)); m.setIndex(idx); return m;
}
/** traffic.js: the player touched vehicle c; (nx, ny) = world unit vector from c towards the player, closing = closing speed m/s */
export function trafficHit(c, nx, ny, closing) {
  const g = c.v3, near = g.children[0]; if (!near) return;
  if (!c.wreck) {
    if (wrecked.length >= DD.wreckMax) trafficReset(wrecked[0]);
    c.wreck = new Wreck(near); c.wreckRoot = near; wrecked.push(c);
    c.hazMesh = hazardMesh(c.L, c.W); g.add(c.hazMesh);
  }
  const hl = Math.hypot(c.hx, c.hy) || 1, fx = c.hx / hl, fy = c.hy / hl, l = nx * fx + ny * fy, w = nx * -fy + ny * fx;
  const Lh = c.L / 2 - 0.1, Wh = c.W / 2 - 0.05, s = 1 / Math.max(Math.abs(l) / Lh, Math.abs(w) / Wh, 1e-6), front = Math.abs(l * Lh) > Math.abs(w * Wh);
  const px = -w * s, pz = -l * s;
  const K = SETTINGS.vehicleScale; c.wreck.addHit(px / K, 0.8 / K, pz / K, front ? 0 : Math.sign(px), front ? Math.sign(pz) : 0, Math.min(40, closing * 2.2));
  c.wreck.rebuild();
  const wp = new T.Vector3(px, 0.8, pz); g.updateMatrixWorld(); g.localToWorld(wp);
  const out = new T.Vector3(nx, 0, -ny); // world direction from c to the player, in three.js axes
  for (let i = 0; i < Math.round(DD.sparks.perHit * 0.7); i++) { const sp = DD.sparks.speed[0] + Math.random() * 4; sparks.add({ x: wp.x, y: wp.y, z: wp.z, vx: out.x * sp * 0.5 + (Math.random() - 0.5) * sp, vy: Math.random() * sp * 0.6 + 1, vz: out.z * sp * 0.5 + (Math.random() - 0.5) * sp, age: 0, life: DD.sparks.life * (0.5 + Math.random() * 0.6), size: DD.sparks.size, a: 1, r: DD.sparks.colour[0], g: DD.sparks.colour[1], b: DD.sparks.colour[2] }); }
}
export function trafficReset(c) {
  if (!c || !c.wreck) return; c.wreck.restore(); c.wreck = null; if (c.hazMesh) { c.hazMesh.parent && c.hazMesh.parent.remove(c.hazMesh); c.hazMesh.geometry.dispose(); c.hazMesh = null; }
  const i = wrecked.indexOf(c); if (i >= 0) wrecked.splice(i, 1);
}

// ------------------------------------------------------------------------------------------------ per frame
export const dmgInfo = { U: () => pw && pw.U, mats: () => pw && pw.recs.map(r => [r.name, r.paint, r.mesh.material.customProgramCacheKey && r.mesh.material.customProgramCacheKey(), r.mesh.material === r.mat0]), uni: () => pw && [pw.U.N.value, Array.from(pw.U.A.value.slice(0, 8)), Array.from(pw.U.B.value.slice(0, 8)), pw.U.G.value], side: 1, stage: 0, smoke: () => smoke ? smoke.p.length : -1, sparks: () => sparks ? sparks.p.length : -1, dbg: () => smoke && smoke.p.slice(0, 3).map(o => [o.x, o.y, o.z, o.size, o.a, o.age].map(v => +v.toFixed(2))), wrecked: () => wrecked.length, hits: () => pw ? pw.hits.length : 0 };
export function updateDamage(dt, now) {
  if (!pw) return;
  const stg = stageOf(st.damage); if (stg !== lastStage) { lastStage = stg; dmgInfo.stage = stg; refresh(false); }
  if (Math.abs(st.damage - data.damage) > 0.4) { data.damage = st.damage; commit(); }
  const SM = DD.smoke;
  if (st.damage >= DD.greySmoke) {   // smoke from the bonnet vent: grey at 75 %, thick black at 100 %
    const black = st.damage >= DD.blackSmoke, rate = SM.rate[black ? 1 : 0] * (0.7 + 0.5 * Math.min(1, Math.abs(st.v) / 8));
    smokeAcc += rate * dt; car.updateMatrixWorld(); const lit = 1 - 0.7 * day.lights;   // smoke is lit by the sky: darker at night
    while (smokeAcc >= 1) {
      smokeAcc -= 1; V.set(SM.vent[0] + (Math.random() - 0.5) * 0.7, SIZE.length > 5.2 ? SM.vent[1] : SM.vent[1] - 0.4, -(SIZE.length / SETTINGS.vehicleScale / 2) * 0.62 + (Math.random() - 0.5) * 0.5); car.localToWorld(V);   // nav2: the vent sits on THIS vehicle's bonnet (it was fixed at the jeepney's, so a tricycle smoked in mid-air)
      const c = black ? SM.black : SM.grey, vx = Math.cos(st.a) * st.v * 0.35, vz = -Math.sin(st.a) * st.v * 0.35;
      smoke.add({ x: V.x, y: V.y, z: V.z, vx: vx + (Math.random() - 0.5) * 0.5, vy: SM.rise * (0.7 + Math.random() * 0.6), vz: vz + (Math.random() - 0.5) * 0.5, age: 0, life: SM.life * (0.7 + Math.random() * 0.6), s0: SM.size[0] * 0.5, s1: SM.size[1] * (black ? 1.25 : 1) * (0.8 + Math.random() * 0.4), size: SM.size[0], a: 0, k: black ? 1.25 : 0.9, r: c[0] * lit, g: c[1] * lit, b: c[2] * lit });
    }
  }
  smoke.update(dt, smokeStep);
  sparks.update(dt, sparkStep);
  if (wrecked.length) { const on = Math.sin(now * 0.001 * Math.PI * 2 * DD.hazard.blink) > 0; HAZ.color.setRGB(on ? 3.0 : 0.25, on ? 1.5 : 0.1, on ? 0.2 : 0.02); }
}
