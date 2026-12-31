// scene1 dress (card t_6d1e450b): everything on the street itself that makes it ONE finished picture. Numbers: scene1.js (S1) + SETTINGS.scene1.
//  PAVEMENT   grey broom-finished concrete slabs (0.6 m joints), 3.6 m wide, raised 0.17 m; kerb face = pale grey granite (brighter than the top), a thin yellow line on the ROAD side only
//  LAMPS      galvanised steel, 9 m pole, swan-neck arm 2.4 m over the lane, LED head (emissive, over the bloom threshold); every 28 m, both sides, none dropped for anything
//  TREES      street trees in square pits (grating): trunk 3.4 m, round canopy to 7.5 m, two greens
//  LIGHT      lamp heads = warm white 4000 K (1.0, 0.86, 0.62); wet-road pools under each lamp; glow registered with reflect.js so the wet road gets a vertical light column per lamp
//  PEOPLE     pedestrians on the pavement, half under umbrellas (dark nylon canopy with a lit rim) - slow walk, a little bob
// CAMERA     the frame is judged from the chase camera 4.3 m behind the vehicle, 2.3 m up, fov 55 (camera.js reads SETTINGS.scene1.cam)
import * as T from '../vendor/three.module.min.js';
import { D, ground, roadWidth, addHard } from './world.js';
import { S1, at, side } from './scene1.js';
import { registerTint, registerLight, onTick } from './daycycle.js';
import { addGlow, addLampHead } from './reflect.js';
import { addAirLamp } from './air.js';
import { SETTINGS } from './settings.js';
import { addFrontage } from './scene1-front.js';

const WALK = /footway|path|steps|pedestrian/;
function rng32(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

// ---- a tiny geometry accumulator with vertex colours (three's merge helper here has no colours) ----
class Acc {
  constructor() { this.p = []; this.n = []; this.c = []; }
  tri(a, b, c, col, nrm) {
    let n = nrm; if (!n) { const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2]; n = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx]; const l = Math.hypot(...n) || 1; n = [n[0] / l, n[1] / l, n[2] / l]; }
    if (nrm) { const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2]; if ((uy * vz - uz * vy) * n[0] + (uz * vx - ux * vz) * n[1] + (ux * vy - uy * vx) * n[2] < 0) { const t = b; b = c; c = t; } }   // winding follows the given normal
    for (const q of [a, b, c]) { this.p.push(q[0], q[1], q[2]); this.n.push(n[0], n[1], n[2]); this.c.push(col[0], col[1], col[2]); }
  }
  quad(a, b, c, d, col, nrm) { this.tri(a, b, c, col, nrm); this.tri(a, c, d, col, nrm); }
  box(cx, cy, cz, sx, sy, sz, col, ry = 0) {   // axis box, rotated about y
    const co = Math.cos(ry), si = Math.sin(ry), V = (x, y, z) => [cx + x * co + z * si, cy + y, cz - x * si + z * co], hx = sx / 2, hy = sy / 2, hz = sz / 2;
    const f = [[-hx, -hy, -hz], [hx, -hy, -hz], [hx, hy, -hz], [-hx, hy, -hz], [-hx, -hy, hz], [hx, -hy, hz], [hx, hy, hz], [-hx, hy, hz]].map(q => V(...q));
    const sh = [1, 1, 1];
    this.quad(f[0], f[1], f[2], f[3], col.map(v => v * 0.85)); this.quad(f[5], f[4], f[7], f[6], col.map(v => v * 0.85));
    this.quad(f[4], f[0], f[3], f[7], col.map(v => v * 0.8)); this.quad(f[1], f[5], f[6], f[2], col.map(v => v * 0.8));
    this.quad(f[3], f[2], f[6], f[7], col.map((v, i) => v * sh[i])); this.quad(f[4], f[5], f[1], f[0], col.map(v => v * 0.6));
  }
  tube(a, b, r0, r1, seg, col, cap = false) {   // cone frustum from a to b (smooth normals)
    const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], L = Math.hypot(dx, dy, dz) || 1, ux = dx / L, uy = dy / L, uz = dz / L;
    let px, py, pz; if (Math.abs(uy) < 0.9) { px = -uz; py = 0; pz = ux; } else { px = 0; py = uz; pz = -uy; } const pl = Math.hypot(px, py, pz) || 1; px /= pl; py /= pl; pz /= pl;
    const qx = uy * pz - uz * py, qy = uz * px - ux * pz, qz = ux * py - uy * px;
    const ring = (c, r, k) => { const ca = Math.cos(k / seg * 6.2832), sa = Math.sin(k / seg * 6.2832); const nx = px * ca + qx * sa, ny = py * ca + qy * sa, nz = pz * ca + qz * sa; return { p: [c[0] + nx * r, c[1] + ny * r, c[2] + nz * r], n: [nx, ny, nz] }; };
    for (let k = 0; k < seg; k++) {
      const a0 = ring(a, r0, k), a1 = ring(a, r0, k + 1), b0 = ring(b, r1, k), b1 = ring(b, r1, k + 1);
      this.tri(a0.p, a1.p, b1.p, col, a0.n); this.tri(a0.p, b1.p, b0.p, col, a0.n);
      if (cap) this.tri(b0.p, b1.p, [b[0], b[1], b[2]], col, [ux, uy, uz]);
    }
  }
  blob(cx, cy, cz, rx, ry, rz, col, detail, noise, rnd) {   // lumpy ellipsoid for a canopy: icosahedron, vertices pushed by noise, colour by height
    const g = new T.IcosahedronGeometry(1, detail).toNonIndexed(), pos = g.attributes.position, v = [];
    const key = (x, y, z) => Math.round(x * 50) + ',' + Math.round(y * 50) + ',' + Math.round(z * 50), off = new Map();
    for (let i = 0; i < pos.count; i++) { const k = key(pos.getX(i), pos.getY(i), pos.getZ(i)); if (!off.has(k)) off.set(k, 1 + (rnd() - 0.5) * noise); const o = off.get(k); v.push([cx + pos.getX(i) * rx * o, cy + pos.getY(i) * ry * o, cz + pos.getZ(i) * rz * o, pos.getY(i)]); }
    for (let i = 0; i < v.length; i += 3) { const hh = (v[i][3] + v[i + 1][3] + v[i + 2][3]) / 3, k = 0.55 + 0.55 * (hh * 0.5 + 0.5), cc = col.map((q, j) => q * k * (j === 1 ? 1.08 : 1)); this.tri(v[i], v[i + 1], v[i + 2], cc); }
  }
  mesh(mat) { const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(this.p, 3)); g.setAttribute('normal', new T.Float32BufferAttribute(this.n, 3)); g.setAttribute('color', new T.Float32BufferAttribute(this.c, 3)); return new T.Mesh(g, mat); }
}

function slabTexture() {   // broom-finished concrete slabs, 0.6 m joints, tonal variation per slab (greyscale; the vertex colour tints it)
  const S = 256, c = document.createElement('canvas'); c.width = c.height = S; const g = c.getContext('2d'), r = rng32(91);
  for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) { const t = 0.84 + r() * 0.2; g.fillStyle = `rgb(${255 * t | 0},${255 * t | 0},${255 * t * 0.99 | 0})`; g.fillRect(i * 64, j * 64, 64, 64); }
  for (let k = 0; k < 900; k++) { const x = r() * S, y = r() * S, a = r() * 0.1; g.fillStyle = `rgba(${r() < 0.5 ? '0,0,0' : '255,255,255'},${a})`; g.fillRect(x, y, 1 + r() * 3, 1); }   // broom grain
  g.fillStyle = 'rgba(40,40,44,0.75)'; for (let k = 0; k < 4; k++) { g.fillRect(k * 64, 0, 2, S); g.fillRect(0, k * 64, S, 2); }
  const t = new T.CanvasTexture(c); t.wrapS = t.wrapT = T.RepeatWrapping; t.colorSpace = T.SRGBColorSpace; t.anisotropy = 8; return t;
}
function poolTexture() { const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d'), gr = g.createRadialGradient(64, 64, 0, 64, 64, 64); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.35, 'rgba(255,255,255,0.45)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, 128, 128); const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; return t; }

// side roads cut the pavement: is (x,y) inside another street's carriageway (plus a margin)?
function onSideRoad(x, y, pad) {
  for (const r of D.R) {
    if (WALK.test(r.t) || S1.roads.has(r) || /service/.test(r.t)) continue; const hw = roadWidth(r) / 2 + pad;
    for (let i = 0; i < r.p.length - 1; i++) { const a = r.p[i], b = r.p[i + 1], dx = b[0] - a[0], dy = b[1] - a[1]; let t = ((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy); t = Math.max(0, Math.min(1, t)); if (Math.hypot(x - a[0] - dx * t, y - a[1] - dy * t) < hw) return true; }
  }
  return false;
}

const QS = new URLSearchParams(location.search), TUNE = { head: parseFloat(QS.get('s1head')) || 2.4, pool: QS.has('s1pool') ? parseFloat(QS.get('s1pool')) : 0.16, glow: parseFloat(QS.get('s1glow')) || 1.4 };   // dev tuning from the URL; defaults are the shipped values
export const dress = { lamps: [], trees: [], pavementTris: 0, walkers: [] };

export function addScene1(scene) {
  if (!S1.on || !S1.chains.length || S1.noDress) return;
  const t0 = performance.now(), K = SETTINGS.scene1 || {}, rnd = rng32(0xD2E55);
  const KH = 0.17;   // kerb height (m)
  // ---------- pavement slabs + kerb ----------
  const top = new Acc(), kerb = new Acc(), yel = new Acc();
  const CT = [0.74, 0.74, 0.76], CF = [0.93, 0.93, 0.92], CL = [0.88, 0.88, 0.87], Y = [0.95, 0.72, 0.1];
  const gaps = [];   // arclength ranges where a side street cuts the pavement (per chain)
  for (const c of S1.chains) {
    const step = 1.5, g = [];
    for (let s = 0; s < c.len; s += step) {
      const m = side(c, s + step / 2, c.hw + S1.PAV / 2), cut = onSideRoad(m[0], m[1], 0.6) || onSideRoad(...side(c, s + step / 2, c.hw + 0.3).slice(0, 2), 0.6); g.push(cut);
      if (cut) continue;
      const A = side(c, s, 0), B = side(c, s + step, 0), pa = (o) => { const q = side(c, s, o), gy = ground(q[0], q[1]); return [q[0], gy, -q[1]]; }, pb = (o) => { const q = side(c, s + step, o), gy = ground(q[0], q[1]); return [q[0], gy, -q[1]]; };
      const lift = (p, h) => [p[0], p[1] + h, p[2]];
      const k0 = c.hw - 0.02, k1 = c.hw + 0.16, o1 = c.hw + S1.PAV;
      // top slab (between kerb lip and building line), kerb lip, kerb face
      top.quad(lift(pa(k1), KH), lift(pb(k1), KH), lift(pb(o1), KH), lift(pa(o1), KH), CT, [0, 1, 0]);
      kerb.quad(lift(pa(k0), KH), lift(pb(k0), KH), lift(pb(k1), KH), lift(pa(k1), KH), CL, [0, 1, 0]);
      kerb.quad(lift(pa(k0), -0.03), lift(pb(k0), -0.03), lift(pb(k0), KH), lift(pa(k0), KH), CF, [-A[2].rx, 0, A[2].ry]);   // the face looks toward the road: map right (rx, ry) is world (rx, -ry), so toward the road is (-rx, +ry)
      // thin yellow line on the road side only (0.12 m wide, 0.25 m off the kerb)
      yel.quad(lift(pa(c.hw - 0.37), 0.045), lift(pb(c.hw - 0.37), 0.045), lift(pb(c.hw - 0.25), 0.045), lift(pa(c.hw - 0.25), 0.045), Y, [0, 1, 0]);
    }
    gaps.push(g); c.gapArr = g; c.gapStep = step;   // m60: walkers stop at these cuts (they used to walk across a side road at a junction)
  }
  const mkMat = (map, rough, emis) => { const m = new T.MeshStandardMaterial({ vertexColors: true, map, roughness: rough, metalness: 0 }); registerTint(m, 0xffffff); m.polygonOffset = true; m.polygonOffsetFactor = -3; m.polygonOffsetUnits = -3; if (emis) { m.emissive.set(emis); registerLight(m, 0.5); } return m; };
  const slabs = slabTexture();
  const PE = parseFloat(QS.get('s1pe') ?? '0.2'), topM = mkMat(slabs, 0.55, 0x6a6a72), kerbM = mkMat(null, 0.5, 0x8a8a90), yelM = mkMat(null, 0.7, 0xf2b81a);
  // slab uv from world position (xz / 2.4 m per 4 slabs of 0.6): rebuild uv attribute
  topM.emissive.multiplyScalar(PE); kerbM.emissive.multiplyScalar(PE);
  const topMesh = top.mesh(topM); { const p = topMesh.geometry.attributes.position, uv = new Float32Array(p.count * 2); for (let i = 0; i < p.count; i++) { uv[i * 2] = p.getX(i) / 2.4; uv[i * 2 + 1] = p.getZ(i) / 2.4; } topMesh.geometry.setAttribute('uv', new T.BufferAttribute(uv, 2)); }
  topMesh.userData.groundLike = true; topMesh.receiveShadow = true;
  const kerbMesh = kerb.mesh(kerbM), yelMesh = yel.mesh(yelM); kerbMesh.userData.groundLike = true; yelMesh.userData.groundLike = true; yelMesh.userData.noReflect = true;
  [topMesh, kerbMesh, yelMesh].forEach(m => { m.frustumCulled = false; scene.add(m); });
  dress.pavementTris = (top.p.length + kerb.p.length + yel.p.length) / 9;

  // ---------- lamps + pools ----------
  const lampA = new Acc(), headA = new Acc(), steel = [0.55, 0.57, 0.6], dark = [0.2, 0.21, 0.23];
  const SP = K.lampSpacing || 28, LH = 9.0, ARM = 2.5;
  const placeBlocked = (c, s, off) => { const q = side(c, s, off); return onSideRoad(q[0], q[1], 1.4); };
  for (const c of S1.chains) {
    for (let s = 12; s < c.len - 6; s += SP) {
      const o = c.hw + 0.75; if (placeBlocked(c, s, o)) continue;
      const q = side(c, s, o), p = q[2], gy = ground(q[0], q[1]) + KH, X = q[0], Z = -q[1];
      const dx = -p.rx, dz = p.ry;
      lampA.tube([X, gy, Z], [X, gy + 0.5, Z], 0.2, 0.15, 8, steel); lampA.tube([X, gy + 0.5, Z], [X, gy + LH - 0.6, Z], 0.11, 0.075, 8, steel);
      const arm = [[0, LH - 0.6], [0.05, LH + 0.2], [0.5, LH + 0.65], [1.3, LH + 0.78], [ARM, LH + 0.62]];
      for (let i = 0; i < arm.length - 1; i++) lampA.tube([X + dx * arm[i][0], gy + arm[i][1], Z + dz * arm[i][0]], [X + dx * arm[i + 1][0], gy + arm[i + 1][1], Z + dz * arm[i + 1][0]], i === 0 ? 0.075 : 0.055, 0.05, 6, steel);
      const hx = X + dx * (ARM + 0.15), hy = gy + LH + 0.5, hz = Z + dz * (ARM + 0.15), ang = Math.atan2(dx, dz);
      lampA.box(hx, hy + 0.12, hz, 0.5, 0.14, 1.1, dark, ang); headA.box(hx, hy, hz, 0.42, 0.07, 0.95, [1, 1, 1], ang);
      dress.lamps.push({ x: q[0], y: q[1], hx, hy, hz });
      addAirLamp(hx, hy, hz); addLampHead(hx, hy, hz);
      if (!(c.strict && QS.has('s2nolg'))) addGlow(hx, gy, hz, hy - gy, 1.9, [1.0, 0.7, 0.34], TUNE.glow);   // the vertical light column on a wet road (reflect.js)
      addHard(q[0], q[1], 0.25, 'lamp');
    }
  }
  const lampM = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.7 }); registerTint(lampM, 0xffffff);
  const headM = new T.MeshStandardMaterial({ color: 0xfff0d0, emissive: 0xffd9a0, emissiveIntensity: 0 }); registerLight(headM, TUNE.head);
  const poolM = new T.MeshBasicMaterial({ map: poolTexture(), color: 0xffffff, transparent: true, opacity: 0, depthWrite: false, blending: T.AdditiveBlending, fog: false, vertexColors: true });
  const pools = new T.BufferGeometry(), pp = [], pu = [], pc = [];
  for (const l of dress.lamps) { const R = 7.2, y = ground(l.x, l.y) + 0.14; const q = [[-R, -R, 0, 0], [R, -R, 1, 0], [R, R, 1, 1], [-R, R, 0, 1]]; for (const k of [0, 1, 2, 0, 2, 3]) { pp.push(l.hx + q[k][0], y, l.hz + q[k][1]); pu.push(q[k][2], q[k][3]); pc.push(1, 0.74, 0.4); } }
  pools.setAttribute('position', new T.Float32BufferAttribute(pp, 3)); pools.setAttribute('uv', new T.Float32BufferAttribute(pu, 2)); pools.setAttribute('color', new T.Float32BufferAttribute(pc, 3));
  const poolMesh = new T.Mesh(pools, poolM); poolMesh.renderOrder = 3; poolMesh.frustumCulled = false; poolMesh.userData.noReflect = true; scene.add(poolMesh);
  dress.poolK = TUNE.pool; window.__s1dress = dress; onTick(st => { poolM.opacity = dress.poolK * st.lights; });
  const lampMesh = lampA.mesh(lampM), headMesh = headA.mesh(headM); headMesh.material.vertexColors = false;
  headMesh.userData.noShadow = true; [lampMesh, headMesh].forEach(m => { m.frustumCulled = false; scene.add(m); });

  // ---------- street trees in pits ----------
  const treeA = new Acc(), pitA = new Acc(), bark = [0.26, 0.19, 0.13], leaf = [0.12, 0.34, 0.1], TS = K.treeSpacing || 14;
  for (const c of S1.chains) {
    for (let s = 12 + SP / 2; s < c.len - 4; s += TS) {
      const o = c.hw + 2.7; if (placeBlocked(c, s, o + 1.2)) continue;
      if (c.strict && [-2.4, 2.4].some(d => placeBlocked(c, s + d, o + 1.2))) continue;   // m60: spawn street - the canopy (2 m) must not reach a side road either
      const q = side(c, s, o), gy = ground(q[0], q[1]) + KH, X = q[0], Z = -q[1];
      if (dress.lamps.some(l => Math.hypot(l.x - q[0], l.y - q[1]) < 4.5)) continue;
      const hgt = 6.4 + rnd() * 1.4, r1 = 1.55 + rnd() * 0.4, lean = 0, ax = q[2].ux, az = -q[2].uy, lx = q[2].rx, lz = -q[2].ry;   // along / lateral (away from the road) in world x,z; the canopy stays out of the carriageway corridor
      pitA.box(X, gy + 0.005, Z, 1.25, 0.02, 1.25, [0.08, 0.08, 0.09]); pitA.box(X, gy + 0.012, Z, 0.95, 0.02, 0.95, [0.28, 0.3, 0.3]);
      treeA.tube([X, gy, Z], [X + lean, gy + 3.5, Z], 0.2, 0.13, 7, bark);
      treeA.tube([X, gy + 3.2, Z], [X - ax * 0.8 + lx * 0.3, gy + hgt - 2.3, Z - az * 0.8 + lz * 0.3], 0.09, 0.05, 5, bark); treeA.tube([X, gy + 3.4, Z], [X + ax * 0.7 + lx * 0.3, gy + hgt - 2.1, Z + az * 0.7 + lz * 0.3], 0.09, 0.05, 5, bark);
      treeA.blob(X + lean, gy + hgt - 2.0, Z, r1, r1 * 0.78, r1, leaf, 1, 0.38, rnd);
      treeA.blob(X - ax * 1.1 + lx * 0.4, gy + hgt - 2.7, Z - az * 1.1 + lz * 0.4, r1 * 0.6, r1 * 0.5, r1 * 0.6, leaf.map(v => v * 0.85), 1, 0.4, rnd); treeA.blob(X + ax * 1.0 + lx * 0.4, gy + hgt - 2.5, Z + az * 1.0 + lz * 0.4, r1 * 0.6, r1 * 0.5, r1 * 0.6, leaf.map(v => v * 1.1), 1, 0.4, rnd);
      dress.trees.push({ x: q[0], y: q[1] }); addHard(q[0], q[1], 0.3, 'tree');
    }
  }
  const treeM = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0 }); registerTint(treeM, 0xffffff, 1.4);
  const pitM = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.3 }); registerTint(pitM, 0xffffff);
  const treeMesh = treeA.mesh(treeM), pitMesh = pitA.mesh(pitM); treeMesh.frustumCulled = pitMesh.frustumCulled = false; scene.add(treeMesh, pitMesh);

  // ---------- pedestrians (own light figures; half under umbrellas) ----------
  const body = new Acc(), umb = new Acc();   // static template pieces are rebuilt per figure each frame? no: one small mesh per walker, positioned by the group
  const COL = [[0.75, 0.15, 0.12], [0.1, 0.35, 0.65], [0.85, 0.7, 0.15], [0.18, 0.18, 0.2], [0.9, 0.9, 0.88], [0.15, 0.5, 0.35], [0.7, 0.25, 0.55]];
  const figGeo = (rain, tone, ucol) => { const a = new Acc(), skin = [0.72, 0.5, 0.36];
    a.tube([0, 0.0, 0], [0, 0.85, 0], 0.15, 0.17, 8, [0.12, 0.13, 0.18]);                      // legs / lower
    a.tube([0, 0.85, 0], [0, 1.45, 0], 0.2, 0.17, 8, tone);                                    // torso (jacket)
    a.blob(0, 1.62, 0, 0.12, 0.14, 0.12, skin.map(v => v * 1.4), 0, 0, rnd);                    // head
    if (rain) { a.tube([0.18, 1.3, 0], [0.25, 1.95, 0], 0.012, 0.012, 4, [0.15, 0.15, 0.15]);    // umbrella shaft
      const R = 0.58; for (let k = 0; k < 10; k++) { const a0 = k / 10 * 6.2832, a1 = (k + 1) / 10 * 6.2832; a.tri([0.25, 2.12, 0], [0.25 + Math.cos(a0) * R, 1.93, Math.sin(a0) * R], [0.25 + Math.cos(a1) * R, 1.93, Math.sin(a1) * R], ucol, [0, 1, 0]); a.tri([0.25, 2.1, 0], [0.25 + Math.cos(a1) * R, 1.91, Math.sin(a1) * R], [0.25 + Math.cos(a0) * R, 1.91, Math.sin(a0) * R], ucol.map(v => v * 0.6 + 0.12), [0, -1, 0]); } }
    return a; };
  const figM = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, metalness: 0, side: T.DoubleSide, emissive: 0x302820, emissiveIntensity: 0 }); registerTint(figM, 0xffffff, 1.6); registerLight(figM, 0.35);
  const N0 = K.walkers || 34, N = N0 + (S1.spawnChains ? 22 : 0);   // m60: 22 more on the spawn street
  for (let i = 0; i < N; i++) {
    const c = i < N0 ? S1.chains[i % 2] : S1.spawnChains[i % 2], umbrella = rnd() < 0.55, dir = rnd() < 0.5 ? 1 : -1, off = c.hw + 1.5 + rnd() * (S1.PAV - 2.3), s0 = rnd() * c.len;
    const ucol = [[0.12, 0.12, 0.18], [0.6, 0.1, 0.2], [0.1, 0.35, 0.5], [0.85, 0.75, 0.2], [0.1, 0.1, 0.1], [0.9, 0.35, 0.1]][Math.floor(rnd() * 6)];
    const m = figGeo(umbrella, COL[Math.floor(rnd() * COL.length)], ucol).mesh(figM); m.frustumCulled = false; m.scale.setScalar(0.92 + rnd() * 0.18); scene.add(m);
    { const blk = ss => { const i = Math.floor(ss / c.gapStep), g = c.gapArr; return !!(g[i] || g[i - 1] || g[i + 1]); }; let tries = 0, s1 = s0; while (blk(s1) && tries++ < 400) s1 = (s1 + c.gapStep) % c.len; dress.walkers.push({ m, c, s: s1, dir, off, v: 0.9 + rnd() * 0.6, ph: rnd() * 6.28 }); }
  }
  let last = performance.now(); const cam = () => window.__game && window.__game.camera;
  onTick(() => {
    const now = performance.now(), dt = Math.min(0.1, (now - last) / 1000); last = now;
    const cp = cam() ? cam().position : null;
    for (const w of dress.walkers) {
      { const g = w.c.gapArr, ns = w.s + w.dir * w.v * dt, i = Math.floor((ns + w.dir * 1.2) / w.c.gapStep); if (g[i] || g[i - 1] || g[i + 1]) { w.dir = -w.dir; } }   // a side road ahead: turn round at the kerb
      w.s += w.dir * w.v * dt; if (w.s < 4) { w.s = 4; w.dir = 1; } if (w.s > w.c.len - 4) { w.s = w.c.len - 4; w.dir = -1; }
      const q = side(w.c, w.s, w.off), gy = ground(q[0], q[1]) + KH; w.m.position.set(q[0], gy + Math.abs(Math.sin(now * 0.006 * w.v + w.ph)) * 0.035, -q[1]);
      w.m.rotation.y = Math.atan2(q[2].ux * w.dir, q[2].uy * w.dir) * 1 + 0;   // face the walking direction (world: x = map x, z = -map y)
      w.m.rotation.y = Math.atan2(q[2].ux * w.dir, -q[2].uy * w.dir);
      w.m.visible = !cp || Math.hypot(cp.x - q[0], cp.z + q[1]) < 150;
    }
  });
  dress.front = addFrontage(scene);
  dress.meshes = { top: topMesh, kerb: kerbMesh, yel: yelMesh, lamp: lampMesh, head: headMesh, pool: poolMesh, tree: treeMesh, pit: pitMesh, figs: dress.walkers.map(w => w.m) };
  console.log(`[scene1] pavement ${Math.round(dress.pavementTris)} tris, ${dress.lamps.length} lamps, ${dress.trees.length} trees, ${dress.walkers.length} walkers in ${Math.round(performance.now() - t0)} ms`);
}
