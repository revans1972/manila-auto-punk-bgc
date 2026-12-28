// Ground you can read (card `ground`): ONE terrain mesh textured from a 0.5 m raster of the street plan.
//   asphalt (union of every carriageway, filleted junctions) / pavement (3 m around roads + building footprints)
//   / plots (dark earth, grass in parks).  Raised kerb geometry follows the road-union outline.
//   Paint (centre, lane, edge lines, stop lines, zebras) is merged geometry laid from the same road data.
//   The raster is built in code at load: no image files.  surfaceAt(x,y) tells the car what it is on.
import * as T from '../vendor/three.module.min.js';
import { registerTint, registerLight } from './daycycle.js';
import { ground, D, roadWidth, laneCount } from './world.js';

const RES = 0.5, PX = 1 / RES;
const X0 = -400, X1 = 800, Y0 = -1100, Y1 = 200;          // raster window, metres from centre (y north)
const W = Math.round((X1 - X0) * PX), H = Math.round((Y1 - Y0) * PX);
const isWalk = (r) => /footway|path|steps|pedestrian/.test(r.t);
const BLUR_R = 8;                                           // 4 m: fillet radius of junction corners

// sRGB colours (fixed; the day cycle multiplies them by worldShade)
const C_PLOT = [80, 72, 60], C_GRASS = [46, 108, 62], C_PAV = [204, 200, 190], C_ASPH = [44, 46, 52], C_TRACK = 16;

let CLS = null; // 0 plot, 1 pavement, 2 road (one byte per raster pixel)
export function surfaceAt(x, y) {
  if (!CLS) return 1;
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
    const w = roadWidth(r); if (isWalk(r) || w < 5) return;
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
  x.fillStyle = '#00f';
  D.P.forEach(p => { x.beginPath(); p.forEach((q, i) => i ? x.lineTo(q[0], q[1]) : x.moveTo(q[0], q[1])); x.closePath(); x.fill(); });
  let [pavRoad, pavExtra, park] = channels(x);
  x = null;

  const K = 2 * BLUR_R + 1;
  const mainB = boxBlur(rdMain, BLUR_R), servB = boxBlur(rdServ, 2), pavB = boxBlur(pavRoad, BLUR_R);
  rdMain = rdServ = pavRoad = null;

  const N = W * H, rgba = new Uint8Array(N * 4); CLS = new Uint8Array(N);
  for (let i = 0; i < N; i++) {
    let r = C_PLOT[0], g = C_PLOT[1], b = C_PLOT[2], code = 85;
    const gp = park[i];
    if (gp) { const f = gp / 255; r += (C_GRASS[0] - r) * f; g += (C_GRASS[1] - g) * f; b += (C_GRASS[2] - b) * f; code += (255 - code) * f; }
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

// ---------- detail textures (tiled, made in code; stored as value/2 so 128 = neutral x1.0) ----------
function rngOf(seed) { let s = seed >>> 0; return () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function valueNoise(n, size, rnd) { // periodic bilinear value noise on size x size
  const g = new Float32Array(n * n); for (let i = 0; i < g.length; i++) g[i] = rnd();
  const out = new Float32Array(size * size), s = n / size;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const fx = x * s, fy = y * s, ix = Math.floor(fx), iy = Math.floor(fy), u = fx - ix, v = fy - iy;
    const a = g[(iy % n) * n + ix % n], b = g[(iy % n) * n + (ix + 1) % n], c = g[((iy + 1) % n) * n + ix % n], d = g[((iy + 1) % n) * n + (ix + 1) % n];
    out[y * size + x] = (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
  }
  return out;
}
function detailTexture() { // 512 px = 3 m: R fine asphalt grain, G paving slabs (4x4 of 0.75 m), B ground grain
  const S = 512, rnd = rngOf(7), d = new Uint8Array(S * S * 4);
  const n1 = valueNoise(128, S, rnd), n2 = valueNoise(32, S, rnd), n3 = valueNoise(64, S, rnd);
  const tone = []; for (let i = 0; i < 16; i++) tone.push(0.93 + rnd() * 0.14);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const o = (y * S + x) * 4, sx = x % 128, sy = y % 128;
    const asph = 1 + (rnd() - 0.5) * 0.26 + (n1[y * S + x] - 0.5) * 0.3 + (n2[y * S + x] - 0.5) * 0.14;
    const grout = (sx < 3 || sy < 3) ? 0.62 : (sx < 5 || sy < 5) ? 0.86 : 1;
    const slab = grout * tone[((y >> 7) << 2) + (x >> 7)] * (1 + (rnd() - 0.5) * 0.06);
    const gr = 1 + (n3[y * S + x] - 0.5) * 0.5 + (rnd() - 0.5) * 0.2;
    d[o] = Math.min(255, asph * 128); d[o + 1] = Math.min(255, slab * 128); d[o + 2] = Math.min(255, gr * 128); d[o + 3] = 255;
  }
  const t = new T.DataTexture(d, S, S, T.RGBAFormat); t.wrapS = t.wrapT = T.RepeatWrapping; t.generateMipmaps = true;
  t.minFilter = T.LinearMipmapLinearFilter; t.magFilter = T.LinearFilter; t.anisotropy = 8; t.needsUpdate = true; return t;
}
function patchTexture() { // 512 px = 32 m: repaired patches and cracks, grey value 128 = neutral
  const S = 512, c = document.createElement('canvas'); c.width = c.height = S; const x = c.getContext('2d'), rnd = rngOf(11);
  x.fillStyle = 'rgb(128,128,128)'; x.fillRect(0, 0, S, S);
  for (let i = 0; i < 9; i++) { // patch repairs: a slightly different tone with a darker seam
    const w = 24 + rnd() * 90, h = 16 + rnd() * 50, px = rnd() * (S - w), py = rnd() * (S - h);
    x.fillStyle = rnd() < 0.5 ? 'rgb(112,112,112)' : 'rgb(146,146,146)'; x.fillRect(px, py, w, h);
    x.strokeStyle = 'rgb(106,106,106)'; x.lineWidth = 1.2; x.strokeRect(px, py, w, h);
  }
  x.lineCap = 'round';
  for (let i = 0; i < 22; i++) { // cracks: short random walks
    let px = rnd() * S, py = rnd() * S, a = rnd() * 6.28; x.strokeStyle = `rgb(${70 + (rnd() * 25 | 0)},70,70)`; x.lineWidth = 1 + rnd(); x.beginPath(); x.moveTo(px, py);
    const n = 6 + (rnd() * 10 | 0); for (let k = 0; k < n; k++) { a += (rnd() - 0.5) * 1.2; px = Math.max(1, Math.min(S - 2, px + Math.cos(a) * (6 + rnd() * 12))); py = Math.max(1, Math.min(S - 2, py + Math.sin(a) * (6 + rnd() * 12))); x.lineTo(px, py); }
    x.stroke();
  }
  const t = new T.CanvasTexture(c); t.wrapS = t.wrapT = T.RepeatWrapping; t.colorSpace = T.NoColorSpace; t.anisotropy = 4; return t;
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

function groundMaterial(tex) {
  const mat = new T.MeshStandardMaterial({ map: tex, color: 0xffffff, roughness: 0.85, metalness: 0 });
  registerTint(mat, 0xffffff);
  mat.emissive.set(0xffffff); mat.emissiveMap = tex; registerLight(mat, 0.42); // street glow: the ground stays readable after dark
  const det = detailTexture(), patch = patchTexture();
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.tDetail = { value: det }; sh.uniforms.tPatch = { value: patch };
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vWP;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWP = (modelMatrix * vec4(position, 1.0)).xz;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vWP; uniform sampler2D tDetail; uniform sampler2D tPatch;')
      .replace('#include <map_fragment>', `
        vec4 gs = texture2D( map, vMapUv );
        float cl = gs.a * 255.0;
        float wA = clamp( 1.0 - abs( cl ) / 85.0, 0.0, 1.0 );
        float wV = clamp( 1.0 - abs( cl - 170.0 ) / 85.0, 0.0, 1.0 );
        float wG = clamp( 1.0 - abs( cl - 85.0 ) / 85.0, 0.0, 1.0 ) + clamp( 1.0 - abs( cl - 255.0 ) / 85.0, 0.0, 1.0 );
        vec3 dt = texture2D( tDetail, vWP / 3.0 ).rgb * 2.0;
        float pt = texture2D( tPatch, vWP / 32.0 ).r * 2.0;
        float m = wA * dt.r * pt + wV * dt.g + wG * dt.b;
        diffuseColor.rgb *= gs.rgb * m;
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
  const t0 = performance.now(), loops = contours(field), pos = [], nor = []; 
  const HK = 0.15, KW = 0.4;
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
        segs++;
      }
    }
  });
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new T.Float32BufferAttribute(nor, 3));
  const mat = new T.MeshStandardMaterial({ color: 0xffffff, roughness: 0.75, metalness: 0, side: T.DoubleSide }); registerTint(mat, 0xe4e0d6); mat.emissive.set(0xbbbbaa); registerLight(mat, 0.55);
  scene.add(new T.Mesh(g, mat));
  console.log(`[ground] kerbs: ${loops.length} loops, ${segs} pieces, ${pos.length / 9} tris, ${Math.round(performance.now() - t0)} ms`);
}

// ---------- road paint ----------
const WHITE = new T.Color(0xffffff), YELLOW = new T.Color(0xffcc00);
function addPaint(scene) {
  const t0 = performance.now(), pos = [], col = [];
  const quad = (cx, cy, ux, uy, len, wid, h, c) => { // centred quad: length along (ux,uy), width across, height h above ground
    const vx = -uy, vy = ux, hl = len / 2, hw = wid / 2;
    const P = [[cx - ux * hl - vx * hw, cy - uy * hl - vy * hw], [cx + ux * hl - vx * hw, cy + uy * hl - vy * hw], [cx + ux * hl + vx * hw, cy + uy * hl + vy * hw], [cx - ux * hl + vx * hw, cy - uy * hl + vy * hw]];
    // quads are horizontal; material is DoubleSide so winding does not matter
    for (const k of [0, 3, 2, 0, 2, 1]) { pos.push(P[k][0], ground(P[k][0], P[k][1]) + h, -P[k][1]); col.push(c.r, c.g, c.b); }
  };
  // junction nodes: every point where 3+ carriageway arms meet
  const nodes = new Map(), key = (q) => q[0] + ',' + q[1];
  const road = D.R.filter(r => !isWalk(r) && r.p.length >= 2).map(r => ({ r, w: roadWidth(r), p: r.p }));
  road.forEach(o => {
    let s = 0; o.cum = [0]; for (let i = 1; i < o.p.length; i++) { s += Math.hypot(o.p[i][0] - o.p[i - 1][0], o.p[i][1] - o.p[i - 1][1]); o.cum.push(s); }
    o.len = s;
    o.p.forEach((q, i) => {
      const k = key(q); let n = nodes.get(k); if (!n) nodes.set(k, n = { arms: [], x: q[0], y: q[1] });
      const last = o.p.length - 1;
      if (i > 0) n.arms.push({ o, i, dir: -1 });       // arm going back along the road
      if (i < last) n.arms.push({ o, i, dir: 1 });     // arm going forward
    });
  });
  const at = (o, s) => { // point and unit direction (increasing s) at arc length s
    s = Math.max(0, Math.min(o.len, s)); let i = 1; while (i < o.cum.length - 1 && o.cum[i] < s) i++;
    const a = o.p[i - 1], b = o.p[i], L = o.cum[i] - o.cum[i - 1] || 1, t = (s - o.cum[i - 1]) / L, dx = (b[0] - a[0]) / L, dy = (b[1] - a[1]) / L;
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, dx, dy];
  };
  const cut = new Map(); // road -> list of [s0,s1] with no paint (junction mouths)
  const J = [];
  nodes.forEach(n => {
    if (n.arms.length < 3) return;
    const half = Math.max(...n.arms.map(a => a.o.w)) / 2, Rj = half + 2.5;
    J.push({ n, Rj });
    n.arms.forEach(a => { const s = a.o.cum[a.i]; if (!cut.has(a.o)) cut.set(a.o, []); cut.get(a.o).push([s - Rj - 1.5, s + Rj + 1.5]); });
  });
  // strip paint along a road in the open intervals only
  const runs = (o) => {
    const c = (cut.get(o) || []).slice().sort((a, b) => a[0] - b[0]); let out = [], s = 0;
    for (const [a, b] of c) { if (a > s) out.push([s, a]); s = Math.max(s, b); }
    if (s < o.len) out.push([s, o.len]); return out.filter(r => r[1] - r[0] > 1.5);
  };
  const stripe = (o, s0, s1, off, wid, h, c, dash, gap) => {
    const emit = (a, b) => { const piece = 6, n = Math.max(1, Math.ceil((b - a) / piece)); for (let k = 0; k < n; k++) {
      const m = a + (b - a) * (k + 0.5) / n, [x, y, dx, dy] = at(o, m); quad(x - dy * off, y + dx * off, dx, dy, (b - a) / n + 0.02, wid, h, c); } };
    if (!dash) { emit(s0, s1); return; }
    for (let s = s0; s < s1; s += dash + gap) emit(s, Math.min(s1, s + dash));
  };
  road.forEach(o => {
    const lanes = o.w < 5 ? 1 : laneCount(o.r, o.w);
    const lw = o.w / lanes, oneway = o.r.ow === 'yes';
    runs(o).forEach(([s0, s1]) => {
      const EDGE_W = 0.30, LANE_W = 0.35, CENTRE_W = 0.35, EDGE_IN = 0.12, PAINT_H = 0.08;
      // solid white edge lines
      stripe(o, s0, s1, o.w / 2 - EDGE_IN, EDGE_W, PAINT_H, WHITE);
      stripe(o, s0, s1, -o.w / 2 + EDGE_IN, EDGE_W, PAINT_H, WHITE);
      if (o.w < 5) {
        // narrow service/link roads: centre line only if two-way
        if (!oneway) stripe(o, s0, s1, 0, CENTRE_W, PAINT_H, YELLOW);
        return;
      }
      // yellow centre line for two-way traffic
      if (!oneway) {
        if (lanes >= 4) {
          stripe(o, s0, s1, 0.18, CENTRE_W, PAINT_H, YELLOW);
          stripe(o, s0, s1, -0.18, CENTRE_W, PAINT_H, YELLOW);
        } else {
          stripe(o, s0, s1, 0, CENTRE_W, PAINT_H, YELLOW);
        }
      }
      // dashed white lane dividers (skip the centre line on two-way roads)
      for (let k = 1; k < lanes; k++) {
        const off = k * lw - o.w / 2;
        if (!oneway && Math.abs(off) < 0.01) continue;
        stripe(o, s0, s1, off, LANE_W, PAINT_H, WHITE, 3, 6);
      }
    });
  });
  // stop lines + zebra crossings on the arms of each junction
  J.forEach(({ n, Rj }) => {
    const big = n.arms.filter(a => a.o.w >= 7); if (big.length < 3) return;
    const minw = Math.min(...big.map(a => a.o.w));
    big.forEach(a => {
      const o = a.o, s = o.cum[a.i], sg = a.dir;
      if ((sg > 0 ? o.len - s : s) < Rj + 10) return; // short link roads: no crossing, no stop line
      const arm = (d) => { const [x, y, dx, dy] = at(o, s + sg * d); return [x, y, dx * sg, dy * sg]; };   // direction pointing away from the junction
      // zebra: stripes along the road direction, 3 m long, across the full carriageway
      const zc = arm(Rj + 2.4);
      for (let l = -o.w / 2 + 0.9; l <= o.w / 2 - 0.8; l += 1.0) quad(zc[0] - zc[3] * l, zc[1] + zc[2] * l, zc[2], zc[3], 3, 0.55, 0.08, WHITE);
      // stop line across the full carriageway just before the crossing
      const sc = arm(Rj + 4.3), ax = sc[2], ay = sc[3];
      quad(sc[0], sc[1], -ay, ax, o.w - 0.6, 0.55, 0.08, WHITE);
    });
  });
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new T.Float32BufferAttribute(col, 3));
  const nrm = new Float32Array(pos.length); for (let i = 1; i < nrm.length; i += 3) nrm[i] = 1; g.setAttribute('normal', new T.BufferAttribute(nrm, 3));
  const mat = new T.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.45, metalness: 0, side: T.DoubleSide });
  mat.emissive.set(0xffffff); registerLight(mat, 0.60);
  scene.add(new T.Mesh(g, mat));
  console.log(`[ground] paint: ${J.length} junctions, ${pos.length / 9} tris, ${Math.round(performance.now() - t0)} ms`);
}

export function buildGround(scene) {
  const { tex, field } = buildRaster();
  const mat = groundMaterial(tex);
  scene.add(gridMesh(X0, X1, Y0, Y1, 10, mat, 0));
  scene.add(gridMesh(-1200, 1200, -1200, 1200, 30, mat, 0.5)); // far ground, same material, tucked under
  addKerbs(scene, field);
  addPaint(scene);
}
