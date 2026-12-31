// Ground you can read (card `ground`): ONE terrain mesh textured from a 0.5 m raster of the street plan.
//   asphalt (union of every carriageway, filleted junctions) / pavement (3 m around roads + building footprints)
//   / plots (dark earth, grass in parks).  Raised kerb geometry follows the road-union outline.
//   Paint (centre, lane, edge lines, stop lines, zebras) is merged geometry laid from the same road data.
//   The raster is built in code at load: no image files.  surfaceAt(x,y) tells the car what it is on.
import * as T from '../vendor/three.module.min.js';
import { registerTint, registerLight, onTick } from './daycycle.js';
import { ground, D, roadWidth, laneCount } from './world.js';
import { detailTexture, normalTexture, patchTexture } from './asphalt.js';
import { Q } from './quality.js';
import { SETTINGS } from './settings.js';
import { tileCull } from './tilecull.js';
import { S1 } from './scene1.js';
import { holePieces, tunnelAt } from './levels.js';
import { buildLevels } from './levelmesh.js';

// Handles other modules need (reflect.js, main.js): raster window, textures, shader uniforms, objects hidden in the mirror pass.
export const ROAD = { X0: -400, X1: 800, Y0: -1100, Y1: 200, classTex: null, patchTex: null, meshes: [],
  u: { uWet: { value: 0 }, uTime: { value: 0 }, tReflect: { value: null }, uReflMat: { value: new T.Matrix4() }, uPlaneY: { value: 0 }, uRefl: { value: 0 }, uNite: { value: 0 }, uSky: { value: new T.Color(0x888888) }, uSpillP: { value: Array.from({ length: 16 }, () => new T.Vector4(0, 0, 1, 0)) }, uSpillC: { value: Array.from({ length: 16 }, () => new T.Vector3()) }, uSpillK: { value: 0 } } };

const RES = 0.5, PX = 1 / RES;
const X0 = -400, X1 = 800, Y0 = -1100, Y1 = 200;          // raster window, metres from centre (y north)
const W = Math.round((X1 - X0) * PX), H = Math.round((Y1 - Y0) * PX);
const isWalk = (r) => /footway|path|steps|pedestrian/.test(r.t);
const BLUR_R = 8;                                           // 4 m: fillet radius of junction corners

// sRGB colours (fixed; the day cycle multiplies them by worldShade)
const C_SOIL = [30, 24, 19], GRASS = SETTINGS.grass;   // m37: dark wet soil band at lawn edges
const C_PLOT = [80, 72, 60], C_GRASS = [46, 108, 62], C_PAV = [204, 200, 190], C_ASPH = [82, 72, 60], C_TRACK = 16;

// m37: value noise (deterministic) for lawn colour and ragged edges
function hh(x, y) { let h = Math.imul(Math.floor(x) ^ 0x9E3779B9, 2654435761) ^ Math.imul(Math.floor(y) + 0x7F4A7C15, 1597334677); h ^= h >>> 15; h = Math.imul(h, 2246822519); h ^= h >>> 13; return (h >>> 0) / 4294967296; }
function vn(x, y) { const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy, sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy); return (hh(ix, iy) * (1 - sx) + hh(ix + 1, iy) * sx) * (1 - sy) + (hh(ix, iy + 1) * (1 - sx) + hh(ix + 1, iy + 1) * sx) * sy; }

const HOLE = { n: 0, v: Array.from({ length: 32 }, () => new T.Vector4()), hw: SETTINGS.levels.tunnel.hw + 0.3 };   // bridges1: the open stretches of the underpass are cut out of the terrain
let CLS = null; // 0 plot, 1 pavement, 2 road (one byte per raster pixel)
export function surfaceAt(x, y) {
  if (!CLS) return 1;
  if (tunnelAt(x, y, SETTINGS.levels.tunnel.hw)) return 2;   // bridges1: the underpass floor is road
  const c = Math.floor((x - X0) * PX), r = Math.floor((Y1 - y) * PX);
  if (c < 0 || r < 0 || c >= W || r >= H) return 0;
  return CLS[r * W + c];
}

// ---------- raster helpers ----------
function mkCtx() {
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const x = c.getContext('2d', { willReadFrequently: true });
  x.fillStyle = '#000'; x.fillRect(0, 0, W, H);
  x.setTransform(PX, 0, 0, -PX, -X0 * PX, Y1 * PX);     // world metres in, pixels out
  x.globalCompositeOperation = 'lighter'; x.lineJoin = 'round'; x.lineCap = 'round';
  return x;
}
function strokeLine(x, pts, w, col, cap) {
  if (pts.length < 2) return;
  x.strokeStyle = col; x.lineWidth = w; x.lineCap = cap || 'round';
  x.beginPath(); pts.forEach((q, i) => i ? x.lineTo(q[0], q[1]) : x.moveTo(q[0], q[1])); x.stroke();
}
function channels(x) {
  const d = x.getImageData(0, 0, W, H).data, n = W * H;
  const a = new Uint8Array(n), b = new Uint8Array(n), c = new Uint8Array(n);
  for (let i = 0, j = 0; i < n; i++, j += 4) { a[i] = d[j]; b[i] = d[j + 1]; c[i] = d[j + 2]; }
  return [a, b, c];
}
function boxBlur(src, r) { // separable box blur, zero outside; returns Uint8 coverage 0..255
  const K = 2 * r + 1, tmp = new Uint8Array(W * H), out = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) {
    const o = y * W; let s = 0;
    for (let x = 0; x <= r && x < W; x++) s += src[o + x];
    for (let x = 0; x < W; x++) {
      tmp[o + x] = (s / K + 0.5) | 0;
      const add = x + r + 1, sub = x - r;
      if (add < W) s += src[o + add];
      if (sub >= 0) s -= src[o + sub];
    }
  }
  const col = new Int32Array(W);
  for (let y = 0; y <= r && y < H; y++) for (let x = 0; x < W; x++) col[x] += tmp[y * W + x];
  for (let y = 0; y < H; y++) {
    const o = y * W;
    for (let x = 0; x < W; x++) out[o + x] = (col[x] / K + 0.5) | 0;
    const add = y + r + 1, sub = y - r;
    if (add < H) for (let x = 0; x < W; x++) col[x] += tmp[add * W + x];
    if (sub >= 0) for (let x = 0; x < W; x++) col[x] -= tmp[sub * W + x];
  }
  return out;
}
// blurred coverage -> anti-aliased 0..1 edge at coverage 0.5 (blur then threshold = filleted union)
const edgeA = (c, K) => { const v = 0.5 + (c - 127.5) * K / 255 * 0.7; return v < 0 ? 0 : v > 1 ? 1 : v; };

// junction nodes (3+ carriageway arms meeting at one OSM point) with a radius covering the mouth
function junctionDiscs() {
  const m = new Map();
  D.R.forEach(r => {
    if (isWalk(r) || r.p.length < 2) return; const w = roadWidth(r), last = r.p.length - 1;
    r.p.forEach((q, i) => { const k = q[0] + ',' + q[1]; let n = m.get(k); if (!n) m.set(k, n = { x: q[0], y: q[1], a: 0, w: 0 }); n.a += (i === 0 || i === last) ? 1 : 2; n.w = Math.max(n.w, w); });
  });
  const out = []; m.forEach(n => { if (n.a >= 3) out.push({ x: n.x, y: n.y, rad: n.w / 2 + 6 }); }); return out;
}

// ---------- the surface raster ----------
function buildRaster() {
  const t0 = performance.now();
  const roads = D.R.filter(r => r.p.length >= 2);
  // pass A: R = carriageways w>=7, G = service lanes, B = wheel tracks
  let x = mkCtx();
  roads.forEach(r => {
    if (isWalk(r)) return;
    const w = roadWidth(r);
    strokeLine(x, r.p, w, w >= 7 ? '#f00' : '#0f0');
  });
  let [rdMain, rdServ] = channels(x);
  // pass A2: wheel tracks only, cleared inside junction mouths so no ghost lines cross a junction
  x = mkCtx();
  roads.forEach(r => {
    const w = roadWidth(r); if (isWalk(r) || w < 5 || /service/.test(r.t)) return;   // wide1: a service alley widened to 6 m stays an alley (no wheel tracks, no junction mouth)
    const lanes = laneCount(r, w), lw = w / lanes, pts = resample(r.p);
    for (let k = 0; k < lanes; k++) {
      const c = (k + 0.5) * lw - w / 2;
      strokeLine(x, offsetLine(pts, c - 0.85), 0.7, '#00f', 'butt');
      strokeLine(x, offsetLine(pts, c + 0.85), 0.7, '#00f', 'butt');
    }
  });
  x.globalCompositeOperation = 'source-over'; x.fillStyle = '#000';
  junctionDiscs().forEach(j => { x.beginPath(); x.arc(j.x, j.y, j.rad, 0, 6.2832); x.fill(); });
  const trk = channels(x)[2];
  // pass B: R = pavement under roads, G = footways + building aprons, B = parks
  x = mkCtx();
  roads.forEach(r => {
    if (isWalk(r)) strokeLine(x, r.p, r.t.match(/pedestrian/) ? 6 : 2.6, '#0f0');
    else strokeLine(x, r.p, roadWidth(r) + (roadWidth(r) >= 7 ? 6 : 3), '#f00');
  });
  x.fillStyle = '#0f0'; x.strokeStyle = '#0f0'; x.lineWidth = 6;
  D.B.forEach(b => { x.beginPath(); b.p.forEach((q, i) => i ? x.lineTo(q[0], q[1]) : x.moveTo(q[0], q[1])); x.closePath(); x.stroke(); x.fill(); });
  x.fillStyle = '#0f0'; (D.L || []).forEach(l => { if (l.kind === 'plaza') x.fillRect(l.x0, l.y0, l.x1 - l.x0, l.y1 - l.y0); });   // paved plazas (lots.js)
  x.fillStyle = '#00f';
  D.P.forEach(p => { x.beginPath(); p.forEach((q, i) => i ? x.lineTo(q[0], q[1]) : x.moveTo(q[0], q[1])); x.closePath(); x.fill(); });
  (D.paths || []).forEach(p => strokeLine(x, p, 2.8, '#0f0'));   // park paths (lots.js), over the grass
  let [pavRoad, pavExtra, park] = channels(x);
  x = null;

  const K = 2 * BLUR_R + 1;
  const parkB = boxBlur(park, GRASS.softR);
  const mainB = boxBlur(rdMain, BLUR_R), servB = boxBlur(rdServ, 2), pavB = boxBlur(pavRoad, BLUR_R);
  rdMain = rdServ = pavRoad = null;

  const N = W * H, rgba = new Uint8Array(N * 4); CLS = new Uint8Array(N);
  for (let i = 0; i < N; i++) {
    let r = C_PLOT[0], g = C_PLOT[1], b = C_PLOT[2], code = 85;
    const gp = parkB[i];
    if (gp) {   // m37: lawn = clipped tropical grass with colour noise, ragged edge, dark wet soil band between grass and plot
      const px = i % W, py = (i / W) | 0, x = X0 + px / PX, y = Y1 - py / PX, GR = GRASS;
      const n1 = vn(x * 0.11, y * 0.11), n2 = vn(x * 0.7, y * 0.7), n3 = vn(x * 3.1, y * 3.1), rag = (vn(x * 1.1, y * 1.1) - 0.5) * GR.rag + (n3 - 0.5) * GR.rag * 0.5;
      const cov = gp / 255 + rag, f = Math.min(1, Math.max(0, (cov - GR.edge) / GR.blend)), band = Math.max(0, 1 - Math.abs(cov - GR.edge + 0.04) / GR.band);
      const k = 1 + GR.noise * ((n1 - 0.5) * 1.6 + (n2 - 0.5) * 0.7 + (n3 - 0.5) * 0.4), yel = (n1 - 0.45) * GR.hue;   // large patches go yellow-green or blue-green
      const gr = C_GRASS[0] * k * (1 + yel), gg = C_GRASS[1] * k * (1 + yel * 0.35), gb = C_GRASS[2] * k * (1 - yel * 0.5);
      r += (gr - r) * f; g += (gg - g) * f; b += (gb - b) * f;
      if (band > 0) { const bs = band * GR.soil * (0.7 + 0.5 * n2) * (1 - f * 0.35); r += (C_SOIL[0] - r) * bs; g += (C_SOIL[1] - g) * bs; b += (C_SOIL[2] - b) * bs; }
      code += (255 - code) * f;
    }
    const pa = edgeA(pavB[i], K), pe = pavExtra[i] / 255, p = pa > pe ? pa : pe;
    if (p > 0) { r += (C_PAV[0] - r) * p; g += (C_PAV[1] - g) * p; b += (C_PAV[2] - b) * p; code += (170 - code) * p; }
    const ma = edgeA(mainB[i], K), sa = edgeA(servB[i], 5), a = ma > sa ? ma : sa;
    if (a > 0) {
      const tk = C_TRACK * trk[i] / 255;
      r += (C_ASPH[0] + tk - r) * a; g += (C_ASPH[1] + tk - g) * a; b += (C_ASPH[2] + tk - b) * a; code -= code * a;
    }
    const o = i * 4; rgba[o] = r; rgba[o + 1] = g; rgba[o + 2] = b; rgba[o + 3] = code;
    CLS[i] = a > 0.5 ? 2 : p > 0.5 ? 1 : 0;
  }
  // bs2: fenced construction sites (lots.js) are worked earth, not a flat colour: damp dark mud, pale crushed-stone patches, two haul-road tracks
  for (const l of (D.L || [])) {
    if (l.kind !== 'site') continue;
    const hh = (x, y) => { let h = Math.imul(Math.floor(x) ^ 0x9E3779B9, 2654435761) ^ Math.imul(Math.floor(y) + 0x7F4A7C15, 1597334677); h ^= h >>> 15; h = Math.imul(h, 2246822519); h ^= h >>> 13; return (h >>> 0) / 4294967296; };
    const vn = (x, y) => { const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy, sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy); return (hh(ix, iy) * (1 - sx) + hh(ix + 1, iy) * sx) * (1 - sy) + (hh(ix, iy + 1) * (1 - sx) + hh(ix + 1, iy + 1) * sx) * sy; };
    const i0 = Math.max(0, Math.floor((l.x0 - X0) * PX)), i1 = Math.min(W - 1, Math.ceil((l.x1 - X0) * PX)), j0 = Math.max(0, Math.floor((Y1 - l.y1) * PX)), j1 = Math.min(H - 1, Math.ceil((Y1 - l.y0) * PX));
    const trk = (l.y0 + l.y1) / 2;
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const o = (j * W + i) * 4; if (rgba[o + 3] !== 85) continue;   // plot only: never over pavement, grass or asphalt
      const x = X0 + i / PX, y = Y1 - j / PX, n1 = vn(x * 0.09, y * 0.09), n2 = vn(x * 0.5, y * 0.5), n3 = vn(x * 2.2, y * 2.2);
      let k = 0.72 + 0.7 * n1 + 0.22 * (n2 - 0.5) + 0.16 * (n3 - 0.5);   // overall earth tone
      const stone = n1 > 0.62 ? (n1 - 0.62) * 3.2 : 0;                  // pale crushed stone where the large noise peaks
      const track = Math.max(0, 1 - Math.abs(Math.abs(y - trk) - 3.2) / 0.9) * 0.55 * (0.7 + 0.5 * n2);   // two tyre tracks along the lot
      rgba[o] = Math.min(255, rgba[o] * k + 70 * stone - 30 * track); rgba[o + 1] = Math.min(255, rgba[o + 1] * k + 66 * stone - 28 * track); rgba[o + 2] = Math.min(255, rgba[o + 2] * k + 58 * stone - 24 * track);
    }
  }
  // bs2: paved plazas (lots.js) are laid in 4 m paver panels in two tones with a darker border strip and wear patches, not one flat colour
  for (const l of (D.L || [])) {
    if (l.kind !== 'plaza') continue;
    const i0 = Math.max(0, Math.floor((l.x0 - X0) * PX)), i1 = Math.min(W - 1, Math.ceil((l.x1 - X0) * PX)), j0 = Math.max(0, Math.floor((Y1 - l.y1) * PX)), j1 = Math.min(H - 1, Math.ceil((Y1 - l.y0) * PX));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const o = (j * W + i) * 4; if (rgba[o + 3] < 120 || rgba[o + 3] > 200) continue;   // pavement class only
      const x = X0 + i / PX, y = Y1 - j / PX, cx = Math.floor((x - l.x0) / 4), cy = Math.floor((y - l.y0) / 4), fx = (x - l.x0) % 4, fy = (y - l.y0) % 4;
      const edge = Math.min(x - l.x0, l.x1 - x, y - l.y0, l.y1 - y);
      let k = ((cx + cy) & 1 ? 1.07 : 0.93) * (0.97 + 0.06 * (((cx * 73856093) ^ (cy * 19349663)) >>> 0) / 4294967296);
      if (fx < 0.18 || fy < 0.18) k *= 0.86;            // joints between panels
      if (edge > 2.4 && edge < 3.4) k *= 0.8;           // darker border strip
      rgba[o] = Math.min(255, rgba[o] * k); rgba[o + 1] = Math.min(255, rgba[o + 1] * k); rgba[o + 2] = Math.min(255, rgba[o + 2] * k * 0.98);
    }
  }
  const tex = new T.DataTexture(rgba, W, H, T.RGBAFormat);
  tex.colorSpace = T.SRGBColorSpace; tex.generateMipmaps = true; tex.minFilter = T.LinearMipmapLinearFilter; tex.magFilter = T.LinearFilter;
  tex.wrapS = tex.wrapT = T.ClampToEdgeWrapping; tex.anisotropy = 8; tex.needsUpdate = true;
  console.log(`[ground] raster ${W}x${H} built in ${Math.round(performance.now() - t0)} ms`);
  return { tex, field: { main: mainB, serv: servB } };
}

// ---------- polyline helpers ----------
const STEP = 4;
function resample(p) {
  const out = [];
  for (let i = 0; i < p.length - 1; i++) {
    const a = p[i], b = p[i + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.ceil(L / STEP));
    for (let k = 0; k < n; k++) out.push([a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n]);
  }
  out.push(p[p.length - 1]); return out;
}
function offsetLine(pts, off) {
  const n = pts.length, res = [];
  for (let i = 0; i < n; i++) {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)];
    const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy) || 1;
    res.push([pts[i][0] - dy / L * off, pts[i][1] + dx / L * off]);
  }
  return res;
}

// ---------- terrain mesh ----------
function gridMesh(x0, x1, y0, y1, step, mat, drop) {
  const nx = Math.round((x1 - x0) / step), ny = Math.round((y1 - y0) / step);
  const pos = new Float32Array((nx + 1) * (ny + 1) * 3), uv = new Float32Array((nx + 1) * (ny + 1) * 2);
  for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) {
    const wx = x0 + i * step, wy = y0 + j * step, k = j * (nx + 1) + i;
    pos[k * 3] = wx; pos[k * 3 + 1] = ground(wx, wy) - drop; pos[k * 3 + 2] = -wy;
    uv[k * 2] = (wx - X0) / (X1 - X0); uv[k * 2 + 1] = (Y1 - wy) / (Y1 - Y0);
  }
  const idx = new Uint32Array(nx * ny * 6); let q = 0;
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const a = j * (nx + 1) + i, b = a + 1, c = a + nx + 1, d = c + 1;
    idx[q++] = a; idx[q++] = b; idx[q++] = c; idx[q++] = b; idx[q++] = d; idx[q++] = c;
  }
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(pos, 3)); g.setAttribute('uv', new T.BufferAttribute(uv, 2));
  g.setIndex(new T.BufferAttribute(idx, 1)); g.computeVertexNormals();
  const m = new T.Mesh(g, mat); return m;
}

const PAVE_NIGHT = { value: 1 };
function groundMaterial(tex) {
  onTick(st => { PAVE_NIGHT.value = 1 + (SETTINGS.night.paveDim - 1) * st.lights; });
  const mat = new T.MeshStandardMaterial({ map: tex, color: 0xffffff, roughness: 0.85, metalness: 0 });
  registerTint(mat, 0xffffff);
  mat.emissive.set(0xffffff); mat.emissiveMap = tex; registerLight(mat, SETTINGS.night.groundGlow); // street glow: the ground stays readable after dark
  const det = detailTexture(), patch = patchTexture(), nrm = normalTexture(), R = SETTINGS.road;
  ROAD.patchTex = patch; ROAD.classTex = tex;
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, ROAD.u, { uHole: { value: HOLE.v }, uHoleN: { value: HOLE.n }, uHoleHW: { value: HOLE.hw }, tDetail: { value: det }, tPatch: { value: patch }, tNorm: { value: nrm },
      uRoad: { value: new T.Vector4(R.dryRough, R.trackRough, R.wetRough, R.puddleRough) },
      uDark: { value: new T.Vector4(R.wetDark, R.puddleDark, R.puddleThresholdDry, R.puddleThresholdWet) },
      uGlossK: { value: new T.Vector4(R.reflectGain * (S1.on ? S1.rg : 1), R.reflectFilm, R.grainSlope, R.pavementWetDark) },
      uSmear: { value: new T.Vector3(R.smearLo, R.smearHi, R.smearGain * (S1.on ? S1.sm : 1)) },
      uPave: { value: new T.Vector4(SETTINGS.props.pavement.tile, SETTINGS.props.pavement.joint, SETTINGS.props.pavement.jointDark, SETTINGS.props.pavement.tileVar) }, uPaveFade: { value: SETTINGS.props.pavement.fadeAt }, uPaveNight: PAVE_NIGHT,
      uSurf: { value: new T.Vector4(SETTINGS.road.toneVar, SETTINGS.road.tyreDark, SETTINGS.road.oil, SETTINGS.road.patchGain) }, uSurf2: { value: new T.Vector4(SETTINGS.road.pavGrime, SETTINGS.road.pavStain, SETTINGS.road.seam, SETTINGS.road.asphLift) } });
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vW; varying vec2 vWP;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvW = (modelMatrix * vec4(position, 1.0)).xyz; vWP = vW.xz;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 vW; varying vec2 vWP;
      uniform vec4 uHole[32]; uniform float uHoleN, uHoleHW;
      uniform sampler2D tDetail, tPatch, tNorm, tReflect;
      uniform vec3 uSmear; uniform float uNite, uWet, uTime, uPlaneY, uRefl, uSpillK; uniform vec4 uSpillP[16]; uniform vec3 uSpillC[16]; uniform mat4 uReflMat; uniform vec3 uSky; uniform vec4 uRoad, uDark, uGlossK, uPave; uniform float uPaveFade, uPaveNight; uniform vec4 uSurf, uSurf2;
      float hash21( vec2 p ) { p = fract( p * vec2( 123.34, 456.21 ) ); p += dot( p, p + 45.32 ); return fract( p.x * p.y ); }
      float vn( vec2 p ) { vec2 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f ); return mix( mix( hash21( i ), hash21( i + vec2( 1.0, 0.0 ) ), f.x ), mix( hash21( i + vec2( 0.0, 1.0 ) ), hash21( i + vec2( 1.0 ) ), f.x ), f.y ); }
      float wA, wV, wG, track, puddle, oilG, gut; vec2 gutT, rplB; float rplHi;`)
      .replace('#include <map_fragment>', `
        for ( int hi = 0; hi < 32; hi ++ ) { if ( float( hi ) >= uHoleN ) break; vec2 ha = uHole[hi].xy, hb = uHole[hi].zw - ha; float ht = dot( vWP - ha, hb ) / dot( hb, hb ); if ( ht > -0.02 && ht < 1.02 && length( vWP - ha - hb * ht ) < uHoleHW ) discard; }
        vec4 gs = texture2D( map, vMapUv );
        float cl = gs.a * 255.0;
        wA = clamp( 1.0 - abs( cl ) / 85.0, 0.0, 1.0 );
        wV = clamp( 1.0 - abs( cl - 170.0 ) / 85.0, 0.0, 1.0 );
        wG = clamp( 1.0 - abs( cl - 85.0 ) / 85.0, 0.0, 1.0 ) + clamp( 1.0 - abs( cl - 255.0 ) / 85.0, 0.0, 1.0 );
        vec3 dt = texture2D( tDetail, vWP / 3.0 ).rgb * 2.0;
        vec4 pt4 = texture2D( tPatch, vWP / 32.0 );
        float pt = max( 0.45, mix( 1.0, pt4.r * 2.0, uSurf.w ) );
        track = wA > 0.6 ? clamp( ( gs.b * 255.0 - 52.0 ) / 16.0, 0.0, 1.0 ) : 0.0;
        float thr = mix( uDark.z, uDark.w, uWet );
        // standing water collects in the wheel-track dips (long strips along the lane), not in round blotches
        // rain2: water runs along the kerb: the strip where the asphalt meets the pavement is a gutter that holds a thin stream (class value 25..135 = the kerb band)
        gut = smoothstep( 25.0, 60.0, cl ) * ( 1.0 - smoothstep( 95.0, 135.0, cl ) ) * clamp( uWet * 1.5 - 0.1, 0.0, 1.0 ); gutT = vec2( 1.0, 0.0 );
        if ( gut > 0.02 ) { float gx = texture2D( map, vMapUv + vec2( 0.0008, 0.0 ) ).a - texture2D( map, vMapUv - vec2( 0.0008, 0.0 ) ).a, gz = texture2D( map, vMapUv + vec2( 0.0, 0.0008 ) ).a - texture2D( map, vMapUv - vec2( 0.0, 0.0008 ) ).a; gutT = normalize( vec2( -gz, gx ) + 1e-5 ); }
        float dip = pt4.g * 0.62 + track * 0.5 * ( 0.6 + 0.8 * pt4.b ) + 0.06 * sin( vWP.x * 0.7 + vWP.y * 0.5 ) + gut * 0.75;
        ${S1.on ? 'dip += ( vn( vWP * 1.9 ) - 0.5 ) * 0.34 + ( vn( vWP * 7.3 + 5.0 ) - 0.5 ) * 0.16;   // scene1: puddle edges break up (fractal noise on the water depth), not a smooth blob' : ''}
        puddle = smoothstep( thr, thr + 0.2, dip ) * wA * uWet;
        float pav = wV * ( 0.86 + 0.14 * dt.g ) * ( 0.88 + 0.12 * smoothstep( 0.3, 0.7, pt4.g ) );
        {   // paving slabs: dark joints between tiles + a slight tone change per slab; fades out where slabs are only a few pixels
          vec2 sp = vWP / uPave.x, sc = floor( sp ), sf = abs( fract( sp ) - 0.5 ) * uPave.x;
          float fw = max( fwidth( vWP.x ), fwidth( vWP.y ) );
          float ln = 1.0 - smoothstep( uPave.y * 0.5, uPave.y * 0.5 + fw, min( sf.x, sf.y ) );
          float fadeK = 1.0 - smoothstep( uPaveFade * 0.5, uPaveFade, fw / uPave.x * 3.0 );
          float tone = 1.0 + ( hash21( sc ) - 0.5 ) * 2.0 * uPave.w * fadeK;
          pav *= tone * ( 1.0 - uPave.z * ln * fadeK * step( 0.5, wV ) );
          float gum = step( 0.88, hash21( floor( sp * 2.0 ) + 7.0 ) ) * smoothstep( 0.4, 0.05, length( fract( sp * 2.0 ) - 0.5 ) );   // dark stains and chewing-gum blots on the slabs
          pav *= 1.0 - 0.3 * gum * fadeK * step( 0.5, wV );
        }
        pav *= uPaveNight;   // pavement slabs go dark grey at night (the lamp pools lift them again)
        oilG = 0.0;
        if ( wA > 0.3 ) {   // asphalt life: broad tone drift, rubbered wheel lanes, oil drips, sealed seams
          float big = vn( vWP / 9.0 ) * 0.55 + vn( vWP / 2.3 ) * 0.3 + vn( vWP / 0.55 ) * 0.15;
          pt *= 1.0 + ( big - 0.5 ) * 2.0 * uSurf.x;
          pt *= 1.0 - uSurf.y * track * ( 0.55 + 0.45 * vn( vWP / 1.3 ) );
          vec2 oc = vWP / 4.5, ocell = floor( oc ), ofr = fract( oc );
          float oh = hash21( ocell + 3.0 );
          vec2 octr = vec2( 0.25 + 0.5 * hash21( ocell + 11.0 ), 0.25 + 0.5 * hash21( ocell + 17.0 ) );
          float orad = 0.07 + 0.1 * hash21( ocell + 23.0 );
          float od = length( ( ofr - octr ) * vec2( 1.0, 1.0 + 0.8 * oh ) );
          oilG = step( 0.42 - 0.3 * track, oh ) * smoothstep( orad * ( 0.8 + 0.5 * vn( vWP * 7.0 ) ), orad * 0.2, od );
          pt *= 1.0 - uSurf.z * oilG;
          vec2 sm = vWP / vec2( 7.3, 11.1 ) + 0.5 * vec2( vn( vWP / 3.0 ), vn( vWP / 4.0 ) );
          float sl = 1.0 - smoothstep( 0.002, 0.006 + 1.5 * max( fwidth( sm.x ), fwidth( sm.y ) ), min( 0.5 - abs( fract( sm.x ) - 0.5 ), 0.5 - abs( fract( sm.y ) - 0.5 ) ) );
          pt *= 1.0 - uSurf2.z * sl * step( 0.45, hash21( floor( sm ) + 5.0 ) );
        }
        {   // pavement grime: damp streaks and soot blots on the slabs
          float st = vn( vWP * vec2( 0.9, 0.35 ) + 3.0 ) * 0.6 + vn( vWP * 3.7 ) * 0.4;
          pav *= 1.0 - uSurf2.y * smoothstep( 0.45, 0.8, st ) * step( 0.5, wV );
          pav *= 1.0 - uSurf2.x * 0.5 * ( 1.0 - vn( vWP / 2.4 ) ) * step( 0.5, wV );
        }
        float m = wA * dt.r * pt * uSurf2.w + pav + wG * dt.b;
        diffuseColor.rgb *= gs.rgb * m;
        diffuseColor.rgb *= 1.0 - uDark.x * uWet * wA - ( uDark.y - uDark.x ) * puddle - uGlossK.w * uWet * wV;
        ${S1.on ? `// m61 night wet: the asphalt is near-black (albedo about 0.05, bitumen with the grit wetted dark); only the lamps, signs and headlights are bright on it
        diffuseColor.rgb *= 1.0 - ${S1.nd.toFixed(3)} * uNite * uWet * wA;` : ''}
      `)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        float rDry = mix( uRoad.x, uRoad.y, track ) + ( pt4.b - 0.5 ) * 0.2 - 0.4 * oilG;
        float rAsph = mix( rDry, mix( uRoad.z, uRoad.w, puddle / max( wA * uWet, 0.001 ) ) + ( pt4.b - 0.5 ) * 0.1 * ( 1.0 - puddle ), uWet );
        float rPave = mix( 0.88 - ( dt.g - 1.0 ) * 0.5, 0.72, uWet * 0.8 );
        ${S1.on ? `// m61: low-frequency puddle mask (patches 5-15 m wide): inside, the wet asphalt is a near-mirror (roughness ${S1.pr}); outside it keeps a satin film
        { float lfm = smoothstep( 0.38, 0.62, vn( vWP / 6.0 ) * 0.6 + vn( vWP / 15.0 + 9.0 ) * 0.4 ); rAsph = mix( rAsph, mix( 0.34, ${S1.pr.toFixed(3)}, lfm ), uNite * uWet ); }` : ''}
        roughnessFactor = clamp( wA * rAsph + wV * rPave + wG * 0.95, 0.02, 1.0 );
      `)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        {
          vec2 gn = texture2D( tNorm, vWP / 3.0 ).xy * 2.0 - 1.0;
          vec2 gn2 = texture2D( tNorm, vWP / 0.9 + 0.37 ).xy * 2.0 - 1.0;
          float flatK = 1.0 - 0.9 * ( puddle / max( wA * uWet, 0.001 ) );
          vec2 bump = ( gn + gn2 * 0.6 ) * wA * flatK * uGlossK.z;
          {   // look2c: cracks, sealed seams and patch edges are cut into the surface: the slope of the patch map (32 m tile, 512 px) is a second bump layer, strongest on dry asphalt
            vec2 pe = vec2( 1.0 / 512.0, 0.0 ), pu = vWP / 32.0;
            float px1 = texture2D( tPatch, pu + pe.xy ).r - texture2D( tPatch, pu - pe.xy ).r, py1 = texture2D( tPatch, pu + pe.yx ).r - texture2D( tPatch, pu - pe.yx ).r;
            bump += vec2( px1, py1 ) * 5.0 * wA * flatK;
          }
          // rain2: rain rings. Three sizes of ring (big slow, medium, fine quick), each cell fires at its own rate and phase, only some cells are active; standing water takes them at full
          // strength, damp asphalt only small faint ones. Each ring is a normal wobble (breaks up the mirror) plus a thin bright rim (rplHi: it catches the sky and the neon spill).
          rplB = vec2( 0.0 ); rplHi = 0.0;
          float wetRoad = wA * uWet, pmR = puddle / max( wetRoad, 0.001 ), fwv = length( fwidth( vWP ) ) + 1e-4;
          float rainOn = smoothstep( 0.12, 0.45, uWet ), amtR = ( puddle + 0.3 * wetRoad * ( 1.0 - pmR ) ) * rainOn;
          if ( amtR > 0.01 ) for ( int L = 0; L < 3; L ++ ) {
            float sc = L == 0 ? 1.7 : ( L == 1 ? 3.3 : 6.1 );
            float seeIt = smoothstep( 3.0, 9.0, ( 1.0 / sc ) / fwv );   // a cell only a few pixels wide would shimmer: fade the layer out
            if ( seeIt < 0.01 ) continue;
            vec2 rc = vWP * sc + float( L ) * 17.3, cell = floor( rc ), fr = fract( rc ) - 0.5;
            float hh = hash21( cell + float( L ) * 3.1 ), rate = ( L == 0 ? 0.55 : ( L == 1 ? 0.85 : 1.25 ) ) * ( 0.7 + 0.6 * hash21( cell + 2.7 ) );
            float tt = fract( uTime * rate + hh ), act = step( 0.3 + 0.1 * float( L ), hash21( cell + 31.0 ) );
            vec2 ctr = ( vec2( hash21( cell + 7.1 ), hash21( cell + 13.7 ) ) - 0.5 ) * 0.5;
            vec2 dd = fr - ctr; float dl = length( dd ), rr = tt * ( 0.5 - 0.08 * float( L ) );
            float ring = sin( ( dl - rr ) * 50.0 ) * smoothstep( 0.1, 0.0, abs( dl - rr ) ) * ( 1.0 - tt );
            float rim = smoothstep( 0.035, 0.0, abs( dl - rr ) ) * ( 1.0 - tt ) * ( 1.0 - tt );
            float k = act * seeIt * amtR;
            rplB += dd / max( dl, 0.001 ) * ring * ${S1.on ? '0.11' : '0.2'} * k;
            rplHi += rim * k * ( L == 0 ? 0.8 : 1.0 ) * ${S1.on ? '0.5' : '1.0'};
          }
          bump += rplB;
          if ( gut > 0.02 ) {   // the kerb stream: ripples running along the flow direction
            float fl = vn( vec2( dot( vWP, gutT ) * 2.2 - uTime * 1.6, dot( vWP, vec2( -gutT.y, gutT.x ) ) * 9.0 ) );
            bump += gutT * ( fl - 0.5 ) * 0.28 * gut;
            rplHi += smoothstep( 0.62, 0.9, fl ) * gut * 0.8;
          }
          normal = normalize( normal + ( viewMatrix * vec4( bump.x, 0.0, bump.y, 0.0 ) ).xyz );
        }
      `)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        ${S1.on ? `totalEmissiveRadiance *= 1.0 - ${S1.gg.toFixed(3)} * uNite * uWet * wA;   // m61: the night street-glow that lifted the whole carriageway to grey is taken off the wet asphalt (the lamps, signs and headlights still light it)` : ''}
        {
          vec3 Vw = normalize( cameraPosition - vW );
          float ndv = clamp( Vw.y, 0.0, 1.0 );
          float fres = mix( 0.42, 1.0, pow( 1.0 - ndv, 2.5 ) );
          float pm = puddle / max( wA * uWet, 0.001 );
          float amt = uWet * ( wA * mix( uGlossK.y, 1.0, pm ) * ( 1.0 - 0.35 * track * ( 1.0 - pm ) ) + wV * 0.4 );
          if ( uRefl > 0.5 ) {
            vec4 rp = uReflMat * vec4( vW.x, uPlaneY, vW.z, 1.0 );
            vec2 ruv = rp.xy / rp.w;
            vec2 wob = texture2D( tNorm, vWP / 3.0 ).xy * 2.0 - 1.0;
            ruv += wob * 0.006 * ( 1.0 - pm ) * wA + rplB * 0.02;
            // road1: the mirror image is read as LIGHTS ONLY. Walls and sky (dim, flat) are cut away by a luminance threshold, so only lamps, lit windows, neon and tail lights are left;
            // each is then pulled into a long soft vertical smear (9 taps, bell weights) with a little sideways softening. No hard-edged block of facade reaches the road.
            float blur = mix( 0.022, 0.004, pm ) * ( 1.0 + ${S1.on ? S1.st.toFixed(2) : '0.0'} * uNite );
            float jit = hash21( gl_FragCoord.xy ) - 0.5;   // per-pixel jitter: the smear is a soft gradient, never stacked copies
            vec3 rc3 = vec3( 0.0 ); float wsum = 0.0;
            for ( int i = -5; i <= 9; i++ ) {
              float f = float( i ) + jit, wt = exp( - f * f * ( f > 0.0 ? 0.035 : 0.14 ) );   // long tail one way (toward the camera), short the other
              for ( int j = -1; j <= 1; j++ ) {
                vec3 c = texture2D( tReflect, ruv + vec2( float( j ) * 0.004 * ( 0.3 + 4.0 * ( 1.0 - pm ) ) * ( 1.0 - ${S1.on ? '0.75' : '0.0'} * uNite ), f * blur ) ).rgb;
                float lum = dot( c, vec3( 0.299, 0.587, 0.114 ) );
                rc3 += c * max( smoothstep( uSmear.x * mix( 1.0, ${S1.on ? S1.sl.toFixed(2) : '1.0'}, uNite ), uSmear.y * mix( 1.0, ${S1.on ? S1.sl.toFixed(2) : '1.0'}, uNite ), lum ), mix( 0.35, ${S1.on ? S1.fl.toFixed(3) : '0.35'}, uNite ) * smoothstep( 0.03, 0.4, lum ) ) * wt * ( j == 0 ? 0.5 : 0.25 ); wsum += wt;
              }
            }
            rc3 = rc3 / wsum * uSmear.z * mix( 1.0, ${S1.on ? S1.sn.toFixed(2) : '1.0'}, uNite );
            // rain2: standing water is a mirror: a sharp (ripple-broken) image of signs, lit windows and the player's vehicle on top of the soft smear. Damp asphalt keeps only the smear.
            vec3 sharpC = texture2D( tReflect, ruv + rplB * 0.012 ).rgb; float sLum = dot( sharpC, vec3( 0.299, 0.587, 0.114 ) );
            sharpC = ( vec3( 1.0 ) - exp( - sharpC * 5.0 ) ) * 1.1;   // the mirror holds dim linear light (lit windows 0.05-0.3): lift it into view, soft knee so lamps do not burn
            rc3 += sharpC * pm * pm * mix( 0.9, ${S1.on ? S1.sh.toFixed(3) : '0.9'}, uNite );   // m61 night: dim lit walls no longer wash the water pale; only real lights hold in it
            totalEmissiveRadiance += rc3 * amt * fres * uGlossK.x;
          } else {
            float graze = pow( 1.0 - ndv, 2.2 );
            vec3 skyM = uSky * ( 0.55 + 0.45 * smoothstep( 0.2, 0.8, pt4.r ) );   // not a flat wash: the sky tone varies with the patchwork
            totalEmissiveRadiance += skyM * amt * ( 0.03 + 0.97 * graze ) * 0.55;
          }
          // coloured neon / lamp light spilled onto the wet ground (nearest 8 sources, set from reflect.js)
          vec3 sp3 = vec3( 0.0 );
          for ( int i = 0; i < 16; i++ ) { vec2 dv = vWP - uSpillP[i].xy; float k = exp( - dot( dv, dv ) / ( uSpillP[i].z * uSpillP[i].z ) ); sp3 += uSpillC[i] * k; }
          float rip2 = 0.85 + 0.15 * sin( vWP.x * 2.3 + vWP.y * 1.7 + uTime * 1.6 + pt4.g * 9.0 );
          totalEmissiveRadiance += rplHi * ( uSky * 0.55 + sp3 * uSpillK * 1.2 + 0.035 ) * ( 0.4 + 0.6 * fres ) * ( 1.0 + 0.8 * pm );
          totalEmissiveRadiance += sp3 * rip2 * uSpillK * ( 0.35 + 0.65 * uWet ) * ( wA * mix( 0.45, 1.0, pm ) + wV * 0.5 ) * ( 0.5 + 0.5 * fres );
        }
      `);
  };
  return mat;
}

// ---------- kerbs from the road-union outline (marching squares on the same coverage field) ----------
function contours(field) {
  const NX = Math.floor(W / 2) - 1, NY = Math.floor(H / 2) - 1;
  const val = (i, j) => { const c = 2 * i, r = H - 1 - 2 * j, k = r * W + c; const m = field.main[k], s = field.serv[k]; return (m > s ? m : s) / 255; };
  const px = (i, j) => X0 + (2 * i + 0.5) * RES, py = (i, j) => Y1 - (H - 1 - 2 * j + 0.5) * RES;
  const pts = new Map(), nxt = new Map();
  const edge = (kind, i, j, i2, j2, f0, f1) => {
    const id = (j * NX + i) * 2 + kind; if (!pts.has(id)) { const t = (0.5 - f0) / (f1 - f0); pts.set(id, [px(i, j) + (px(i2, j2) - px(i, j)) * t, py(i, j) + (py(i2, j2) - py(i, j)) * t]); } return id;
  };
  for (let j = 0; j < NY; j++) {
    let fa, fb = val(0, j), fc, fd = val(0, j + 1);
    for (let i = 0; i < NX; i++) {
      fa = fb; fc = fd; fb = val(i + 1, j); fd = val(i + 1, j + 1);
      const cs = (fa > 0.5 ? 1 : 0) | (fb > 0.5 ? 2 : 0) | (fc > 0.5 ? 4 : 0) | (fd > 0.5 ? 8 : 0);
      // cs bit order here: a=bl(i,j), b=br(i+1,j), c=bl of next row... map to: a(i,j) b(i+1,j) c(i,j+1) d(i+1,j+1)
      if (cs === 0 || cs === 15) continue;
      const B = () => edge(0, i, j, i + 1, j, fa, fb), T_ = () => edge(0, i, j + 1, i + 1, j + 1, fc, fd);
      const L = () => edge(1, i, j, i, j + 1, fa, fc), R = () => edge(1, i + 1, j, i + 1, j + 1, fb, fd);
      const seg = (s, e) => nxt.set(s(), e());
      // corners: a=bl b=br c=tl d=tr (inside = road, on the left of travel)
      switch (cs) {
        case 1: seg(B, L); break;        // a
        case 2: seg(R, B); break;        // b
        case 3: seg(R, L); break;        // a b
        case 4: seg(L, T_); break;       // c (tl)
        case 5: seg(B, T_); break;       // a c (left column)
        case 6: seg(R, B); seg(L, T_); break; // b c (ambiguous: separate)
        case 7: seg(R, T_); break;       // a b c
        case 8: seg(T_, R); break;       // d (tr)
        case 9: seg(B, L); seg(T_, R); break; // a d (ambiguous)
        case 10: seg(T_, B); break;      // b d (right column)
        case 11: seg(T_, L); break;      // a b d
        case 12: seg(L, R); break;       // c d (top row)
        case 13: seg(B, R); break;       // a c d
        case 14: seg(L, B); break;       // b c d
      }
    }
  }
  const seen = new Set(), loops = [];
  for (const s of nxt.keys()) {
    if (seen.has(s)) continue;
    const loop = []; let e = s;
    while (e !== undefined && !seen.has(e)) { seen.add(e); loop.push(pts.get(e)); e = nxt.get(e); }
    if (e === s) loop.push(loop[0]);
    if (loop.length > 3) loops.push(loop);
  }
  return loops;
}
function simplify(p, tol) { // Douglas-Peucker, iterative
  const keep = new Uint8Array(p.length); keep[0] = keep[p.length - 1] = 1; const st = [[0, p.length - 1]];
  while (st.length) {
    const [a, b] = st.pop(); let md = 0, mi = -1; const ax = p[a][0], ay = p[a][1], dx = p[b][0] - ax, dy = p[b][1] - ay, L = Math.hypot(dx, dy) || 1e-9;
    for (let i = a + 1; i < b; i++) { const d = Math.abs((p[i][0] - ax) * dy - (p[i][1] - ay) * dx) / L; if (d > md) { md = d; mi = i; } }
    if (md > tol && mi > 0) { keep[mi] = 1; st.push([a, mi], [mi, b]); }
  }
  return p.filter((_, i) => keep[i]);
}
function addKerbs(scene, field) {
  const t0 = performance.now(), loops = contours(field), pos = [], nor = [], kc = [];
  ROAD.kerbLoops = loops;   // diagnostics: check/roads_plot.py draws these
  const HK = 0.15, KW = 0.4, KF = SETTINGS.road.kerbFace, KL = SETTINGS.road.kerbLip, KO = 1.0;
  const V = (x, y, h) => pos.push(x, h, -y);
  let segs = 0;
  loops.forEach(lp => {
    const mid = lp.length >> 1, p = simplify(lp.slice(0, mid + 1), 0.12).concat(simplify(lp.slice(mid), 0.12).slice(1)); // closed loop: simplify two halves
    for (let i = 0; i < p.length - 1; i++) {
      const ax = p[i][0], ay = p[i][1], bx = p[i + 1][0], by = p[i + 1][1], L = Math.hypot(bx - ax, by - ay);
      if (L < 0.05) continue;
      const dx = (bx - ax) / L, dy = (by - ay) / L, nx = dy, ny = -dx;          // n = right of travel = away from the road
      const n = Math.max(1, Math.ceil(L / 10));
      for (let k = 0; k < n; k++) {
        const x1 = ax + dx * L * k / n, y1 = ay + dy * L * k / n, x2 = ax + dx * L * (k + 1) / n, y2 = ay + dy * L * (k + 1) / n;
        const g1 = ground(x1, y1), g2 = ground(x2, y2);
        // wall facing the road (left): (Bb, Ab, Dt) (Bb, Dt, Ct) with A=p B=q (bottom) D=p C=q (top)
        V(x2, y2, g2 - 0.06); V(x1, y1, g1 - 0.06); V(x1, y1, g1 + HK);
        V(x2, y2, g2 - 0.06); V(x1, y1, g1 + HK); V(x2, y2, g2 + HK);
        for (let t = 0; t < 6; t++) nor.push(-nx, 0, ny);
        // top ribbon: (A, C, B) (A, D, C)
        V(x1, y1, g1 + HK); V(x2 + nx * KW, y2 + ny * KW, g2 + HK); V(x2, y2, g2 + HK);
        V(x1, y1, g1 + HK); V(x1 + nx * KW, y1 + ny * KW, g1 + HK); V(x2 + nx * KW, y2 + ny * KW, g2 + HK);
        for (let t = 0; t < 6; t++) nor.push(0, 1, 0);
        for (const v of [KF, KF, KF, KF, KF, KF, KL, KO, KL, KL, KO, KO]) kc.push(v, v, v);   // wall face dim, outer top plain, road-side lip bright
        segs++;
      }
    }
  });
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new T.Float32BufferAttribute(nor, 3)); g.setAttribute('color', new T.Float32BufferAttribute(kc, 3));
  const mat = new T.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.75, metalness: 0, side: T.DoubleSide }); registerTint(mat, 0xe4e0d6); mat.emissive.set(0xbbbbaa); registerLight(mat, SETTINGS.night.kerbGlow);
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uWetK = ROAD.u.uWet; sh.uniforms.uKd = { value: SETTINGS.dirt.kerbStrength };
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vKW;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvKW = (modelMatrix * vec4(position, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 vKW; uniform float uWetK, uKd;
      float kh( vec2 p ) { p = fract( p * vec2( 123.34, 456.21 ) ); p += dot( p, p + 45.32 ); return fract( p.x * p.y ); }
      float kn( vec2 p ) { vec2 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f ); return mix( mix( kh( i ), kh( i + vec2( 1, 0 ) ), f.x ), mix( kh( i + vec2( 0, 1 ) ), kh( i + vec2( 1 ) ), f.x ), f.y ); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        float kd = kn( vKW.xz * 0.7 ) * 0.6 + kn( vKW.xz * 3.1 ) * 0.4;
        diffuseColor.rgb *= 1.0 - uKd * ( 0.4 + kd ) - 0.18 * uWetK;`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = clamp( roughnessFactor + ( kd - 0.5 ) * 0.35 - 0.25 * uWetK, 0.1, 1.0 );`);
  };
  { const pm = new T.Mesh(g, mat); pm.userData.groundLike = true; tileCull(pm, 30); scene.add(pm); }   // pavements + kerbs: receive shadows, never cast
  console.log(`[ground] kerbs: ${loops.length} loops, ${segs} pieces, ${pos.length / 9} tris, ${Math.round(performance.now() - t0)} ms`);
}

// ---------- road paint ----------
const WHITE = new T.Color(0xffffff), YELLOW = new T.Color(0xffcc00);
function addPaint(scene) {
  const t0 = performance.now(), pos = [], col = [];
  // ---- road paint, rules (one place; every road class goes through it) ----
  //  width < 6      : no paint (alleys, service lanes)
  //  6 .. 8  2-way  : dashed white centre line only
  //  8 .. 11 2-way  : solid yellow centre line + white edge lines
  //  >= 11   2-way  : double yellow centre + dashed white lane lines + edge lines
  //  one-way >= 8   : edge lines + dashed white lane lines, never a yellow centre
  //  junction (3+ roads of width >= 5 meeting): nothing inside the box; each arm of a 3+ big-road junction gets a zebra
  //  (square to the road, 1 m clear of the box) and, on the approaching side only, a stop line 0.75 m before the zebra.
  //  Lines are continuous ribbons along the road centre line (mitred at bends, tangent shared across a 2-way OSM join).
  const junc = new Map(), key = (q) => q[0] + ',' + q[1];
  const road = D.R.filter(r => !isWalk(r) && r.p.length >= 2).map(r => ({ r, w: roadWidth(r), p: r.p }));
  road.forEach(o => {
    let s = 0; o.cum = [0]; for (let i = 1; i < o.p.length; i++) { s += Math.hypot(o.p[i][0] - o.p[i - 1][0], o.p[i][1] - o.p[i - 1][1]); o.cum.push(s); }
    o.len = s; o.ow = o.r.ow === 'yes' ? 1 : o.r.ow === '-1' ? -1 : 0;
    const last = o.p.length - 1;
    o.p.forEach((q, i) => {
      const k = key(q); let n = junc.get(k); if (!n) junc.set(k, n = { arms: [], x: q[0], y: q[1] });
      if (i > 0) n.arms.push({ o, i, sg: -1 });       // arm going back along the road
      if (i < last) n.arms.push({ o, i, sg: 1 });     // arm going forward
    });
  });
  const unit = (x, y) => { const L = Math.hypot(x, y) || 1; return [x / L, y / L]; };
  // vertex tangents (mitre), shared across a plain 2-arm OSM join
  road.forEach(o => {
    const n = o.p.length; o.tan = []; o.dir = [];
    for (let i = 0; i < n - 1; i++) o.dir.push(unit(o.p[i + 1][0] - o.p[i][0], o.p[i + 1][1] - o.p[i][1]));
    for (let i = 0; i < n; i++) o.tan.push(i === 0 ? o.dir[0] : i === n - 1 ? o.dir[n - 2] : unit(o.dir[i - 1][0] + o.dir[i][0], o.dir[i - 1][1] + o.dir[i][1]));
  });
  const outward = (a) => a.o.dir[a.sg > 0 ? a.i : a.i - 1].map(v => v * a.sg);   // unit vector pointing away from the node along an arm
  junc.forEach(n => {
    if (n.arms.length !== 2 || n.arms[0].o === n.arms[1].o) return;
    n.arms.forEach((a, k) => {
      const b = n.arms[1 - k]; if (a.o.w < 5 || b.o.w < 5 || /service/.test(a.o.r.t) || /service/.test(b.o.r.t)) return;
      const ua = outward(a), ub = outward(b), t = unit(ub[0] - ua[0], ub[1] - ua[1]), isEnd = a.i === a.o.p.length - 1;
      a.o.tan[a.i] = isEnd ? t : [-t[0], -t[1]];
    });
  });
  road.forEach(o => { o.nl = o.tan.map(t => [-t[1], t[0]]); o.mi = o.tan.map((t, i) => { const d = o.dir[Math.min(i, o.dir.length - 1)], c = o.nl[i][0] * -d[1] + o.nl[i][1] * d[0]; return 1 / Math.max(0.55, c); }); });
  const seg = (o, s) => { s = Math.max(0, Math.min(o.len, s)); let i = 1; while (i < o.cum.length - 1 && o.cum[i] < s) i++; const L = o.cum[i] - o.cum[i - 1] || 1; return [i - 1, (s - o.cum[i - 1]) / L]; };
  const offPt = (o, s, off) => { const [i, t] = seg(o, s), a = o.p[i], b = o.p[i + 1];
    const ax = a[0] + o.nl[i][0] * off * o.mi[i], ay = a[1] + o.nl[i][1] * off * o.mi[i], bx = b[0] + o.nl[i + 1][0] * off * o.mi[i + 1], by = b[1] + o.nl[i + 1][1] * off * o.mi[i + 1];
    return [ax + (bx - ax) * t, ay + (by - ay) * t]; };
  const tanAt = (o, s) => { const [i, t] = seg(o, s); return unit(o.tan[i][0] * (1 - t) + o.tan[i + 1][0] * t, o.tan[i][1] * (1 - t) + o.tan[i + 1][1] * t); };
  let cur = WHITE, kind = 'line';
  const tri = (P) => { for (const k of [0, 3, 2, 0, 2, 1]) { pos.push(P[k][0], ground(P[k][0], P[k][1]) + 0.08, -P[k][1]); col.push(cur.r, cur.g, cur.b); } (ROAD.paintQ || (ROAD.paintQ = [])).push([P, cur === YELLOW ? 1 : 0, kind]); };
  // a ribbon between lateral offsets offA..offB (left of travel is +) over arc length s0..s1
  const ribbon = (o, s0, s1, offA, offB, c) => {
    cur = c; const br = [s0]; for (let i = 1; i < o.cum.length - 1; i++) if (o.cum[i] > s0 + 0.01 && o.cum[i] < s1 - 0.01) br.push(o.cum[i]); br.push(s1);
    const pts = []; for (let k = 0; k < br.length - 1; k++) { const n = Math.max(1, Math.ceil((br[k + 1] - br[k]) / 4)); for (let j = 0; j < n; j++) pts.push(br[k] + (br[k + 1] - br[k]) * j / n); } pts.push(s1);
    for (let k = 0; k < pts.length - 1; k++) { const a0 = offPt(o, pts[k], offA), b0 = offPt(o, pts[k], offB), a1 = offPt(o, pts[k + 1], offA), b1 = offPt(o, pts[k + 1], offB); tri([a0, a1, b1, b0]); }
  };
  const line = (o, s0, s1, off, wid, c, dash, gap) => {
    if (!dash) { ribbon(o, s0, s1, off - wid / 2, off + wid / 2, c); return; }
    for (let s = s0; s < s1 - 0.4; s += dash + gap) ribbon(o, s, Math.min(s1, s + dash), off - wid / 2, off + wid / 2, c);
  };
  // junction records: which arms are cut back and how far, which get a crossing
  const cut = new Map(), J = [], X = [];   // J: junction boxes, X: crossings to draw
  junc.forEach(n => {
    const main = n.arms.filter(a => a.o.w >= 5 && !/service/.test(a.o.r.t)); if (main.length < 3) return;
    const Rj = Math.max(...main.map(a => a.o.w)) / 2 + 2.5; J.push({ n, Rj });
    const big = main.filter(a => a.o.w >= 7), outs = big.map(outward);
    main.forEach(a => {
      const o = a.o, s = o.cum[a.i], armLen = a.sg > 0 ? o.len - s : s; let d = Rj + 1.2;
      const bi = big.indexOf(a);
      if (bi >= 0 && big.length >= 3 && armLen >= Rj + 12 && !outs.some((u, k) => k !== bi && u[0] * outs[bi][0] + u[1] * outs[bi][1] > 0.7)) { d = Rj + 5.5; X.push({ a, s, Rj }); }
      if (!cut.has(o)) cut.set(o, []); cut.get(o).push(a.sg > 0 ? [s - 0.01, s + d] : [s - d, s + 0.01]);
    });
  });
  const runs = (o) => {   // paint intervals along a road that are outside every junction box / crossing zone
    const c = (cut.get(o) || []).slice().sort((a, b) => a[0] - b[0]); let out = [], s = 0;
    for (const [a, b] of c) { if (a > s) out.push([s, a]); s = Math.max(s, b); }
    if (s < o.len) out.push([s, o.len]); return out.filter(r => r[1] - r[0] > 1.2);
  };
  // scene1: real marking widths (0.12-0.15 m, was 0.30-0.35 = about twice real) and a 3 m dash with a 4.5 m gap (was 6 m)
  const S1P = S1.on, EDGE_W = S1P ? 0.14 : 0.30, LANE_W = S1P ? 0.13 : 0.35, CENTRE_W = S1P ? 0.14 : 0.35, EDGE_IN = S1P ? 0.25 : 0.2, DASH_GAP = S1P ? 4.5 : 6;
  road.forEach(o => {
    const w = o.w; if (w < 6 || /service/.test(o.r.t)) return;   // wide1: a service alley widened to 6 m still gets no paint
    const lanes = laneCount(o.r, w), lw = w / lanes;
    runs(o).forEach(([s0, s1]) => {
      if (w >= 8) { line(o, s0, s1, w / 2 - EDGE_IN, EDGE_W, WHITE); line(o, s0, s1, -w / 2 + EDGE_IN, EDGE_W, WHITE); }
      if (!o.ow) {
        if (w < 8) line(o, s0, s1, 0, CENTRE_W, WHITE, 3, DASH_GAP);
        else if (lanes >= 4) { line(o, s0, s1, 0.2, CENTRE_W, YELLOW); line(o, s0, s1, -0.2, CENTRE_W, YELLOW); }
        else line(o, s0, s1, 0, CENTRE_W, YELLOW);
      }
      if (w >= 8) for (let k = 1; k < lanes; k++) { const off = k * lw - w / 2; if (!o.ow && Math.abs(off) < 0.01) continue; line(o, s0, s1, off, LANE_W, WHITE, 3, DASH_GAP); }
    });
  });
  // zebra + stop line on each crossing arm
  X.forEach(({ a, s, Rj }) => {
    const o = a.o, sg = a.sg, zs = s + sg * (Rj + 2.5), [cx, cy] = offPt(o, zs, 0), t = tanAt(o, zs), ax = t[0] * sg, ay = t[1] * sg;   // (ax,ay): away from the junction
    cur = WHITE; kind = 'zebra'; ROAD.zebras || (ROAD.zebras = []); ROAD.zebras.push([cx, cy, ax, ay, o.w]);
    for (let l = -o.w / 2 + 0.9; l <= o.w / 2 - 0.8; l += 1.0) {   // bars run along the road, 3 m long, 0.5 m wide, spaced 1 m across
      const px = cx - ay * l, py = cy + ax * l, hl = 1.5, hw = 0.25;
      tri([[px - ax * hl + ay * hw, py - ay * hl - ax * hw], [px + ax * hl + ay * hw, py + ay * hl - ax * hw], [px + ax * hl - ay * hw, py + ay * hl + ax * hw], [px - ax * hl - ay * hw, py - ay * hl + ax * hw]]);
    }
    kind = 'stop';
    const approach = o.ow === 0 || (o.ow === 1 ? sg < 0 : sg > 0); if (!approach) return;
    const ss = s + sg * (Rj + 5.0), [sx, sy] = offPt(o, ss, 0), st = tanAt(o, ss), bx = st[0] * sg, by = st[1] * sg, rx = -by, ry = bx;   // r: right of a vehicle driving toward the junction
    const len = o.ow ? o.w - 0.6 : o.w / 2 - 0.4, mid = o.ow ? 0 : o.w / 4;
    const qx = sx + rx * mid, qy = sy + ry * mid, hl = len / 2, hw = 0.25;
    tri([[qx - rx * hl - bx * hw, qy - ry * hl - by * hw], [qx + rx * hl - bx * hw, qy + ry * hl - by * hw], [qx + rx * hl + bx * hw, qy + ry * hl + by * hw], [qx - rx * hl + bx * hw, qy - ry * hl + by * hw]]);
  });
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new T.Float32BufferAttribute(col, 3));
  const nrm = new Float32Array(pos.length); for (let i = 1; i < nrm.length; i += 3) nrm[i] = 1; g.setAttribute('normal', new T.BufferAttribute(nrm, 3));
  const mat = new T.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.45, metalness: 0, side: T.DoubleSide });
  // m44: MATERIAL thermoplastic road paint (matt, worn). It is NOT a light: it only returns lamp light. At night it gets a faint sodium-warm (~2200 K) lift so stripes read
  // under the lamps, kept far under the bloom threshold (1.3) - the old white 0.60 emissive plus lamp pools blew the zebra into a white-green bloom patch.
  mat.emissive.set(0xffffff); registerLight(mat, SETTINGS.road.paintNight);   // road1: the night lift is the PAINT'S OWN colour (white stays white, yellow stays yellow); the old fixed sodium-orange emissive turned worn dashes brown
  mat.onBeforeCompile = (sh) => {   // worn paint: chipped, scuffed and dirty, by world position (paint quads are already in world space)
    sh.uniforms.uWear = { value: (Q.cfg.tier === 'high' ? new T.Vector2(SETTINGS.road.paintWear * 1.45, SETTINGS.road.paintScuff * 1.5) : new T.Vector2(SETTINGS.road.paintWear, SETTINGS.road.paintScuff)) };
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vPW;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvPW = ( modelMatrix * vec4( position, 1.0 ) ).xz;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
      varying vec2 vPW; uniform vec2 uWear; float wearK;
      float ph( vec2 p ) { p = fract( p * vec2( 123.34, 456.21 ) ); p += dot( p, p + 45.32 ); return fract( p.x * p.y ); }
      float pn( vec2 p ) { vec2 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f ); return mix( mix( ph( i ), ph( i + vec2( 1, 0 ) ), f.x ), mix( ph( i + vec2( 0, 1 ) ), ph( i + vec2( 1 ) ), f.x ), f.y ); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        {
          float w = pn( vPW * 1.3 ) * 0.45 + pn( vPW * 5.0 ) * 0.3 + pn( vPW * 19.0 ) * 0.25;
          float chip = smoothstep( 0.42, 0.56, w ) * 0.8 + 0.2 * step( 0.86, pn( vPW * 41.0 ) );
          float scuff = pn( vPW * vec2( 2.0, 9.0 ) );
          wearK = clamp( 1.0 - uWear.x * chip - uWear.y * ( 1.0 - scuff ) * 0.6, 0.38, 1.0 );   // road1: worn paint stays pale (was 0.18: dark chips read as brown)
          diffuseColor.rgb *= wearK;
        }`)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n        totalEmissiveRadiance = totalEmissiveRadiance * diffuseColor.rgb;');
  };
  const paint = new T.Mesh(g, mat); paint.userData.noReflect = true; tileCull(paint, 30); ROAD.meshes.push(paint); scene.add(paint);
  console.log(`[ground] paint: ${J.length} junctions, ${pos.length / 9} tris, ${Math.round(performance.now() - t0)} ms`);
}

export function buildGround(scene) {
  holePieces().slice(0, 32).forEach((p, i) => { HOLE.v[i].set(p[0], -p[1], p[2], -p[3]); HOLE.n = i + 1; });   // map (x, y north) -> world (x, z = -y)
  const { tex, field } = buildRaster();
  const mat = groundMaterial(tex);
  for (const [m, ts] of [[gridMesh(X0, X1, Y0, Y1, 10, mat, 0), 60], [gridMesh(-1200, 1200, -1200, 1200, 30, mat, 0.5), 200]]) { m.userData.noReflect = true; m.userData.noRoadClear = true; tileCull(m, ts); scene.add(m); } // terrain + far ground (tucked under)
  // look3: the far ground used to stop at +-1200 m - a road end near the south edge showed the sky dome below the horizon through the haze. An outer ring of flat, clamped terrain
  // (+-4800 m, 600 m cells, one mesh = one draw call) carries it on; vertices inside +-1200 are tucked 40 m under the real far ground, the ones on the seam sit 0.5 m under it.
  { const ring = gridMesh(-4800, 4800, -4800, 4800, 600, mat, 0.5), P = ring.geometry.attributes.position; for (let k = 0; k < P.count; k++) { const x = P.getX(k), y = -P.getZ(k); if (Math.abs(x) < 1199 && Math.abs(y) < 1199) P.setY(k, P.getY(k) - 40); } P.needsUpdate = true; ring.geometry.computeVertexNormals(); ring.name = 'ground-ring'; ring.userData.noReflect = true; ring.userData.noRoadClear = true; ring.userData.groundLike = true; scene.add(ring); }
  addKerbs(scene, field);
  addPaint(scene);
  buildLevels(scene);
}
