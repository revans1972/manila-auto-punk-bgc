// Street life (card m06): instanced street lamps with soft road decals, trees in parks and along
// wide avenues, bus/jeepney stop shelters, bollards, bins, and tangled overhead wires.
// Everything stays on the pavement; nothing blocks the driving line.
import * as T from '../vendor/three.module.min.js';
import { ground, D, roadWidth, roadDist, findSpawn } from './world.js';
import { registerLight, registerTint, onTick } from './daycycle.js';
import { addGlow, addLampHead } from './reflect.js';
import { addAirLamp } from './air.js';
import { mulberry32, mergeGeometries, splitInstanced } from './geom.js';
import { SETTINGS } from './settings.js';
import { weather } from './weather.js';
import { kitFrontDist } from './streetkit.js';

const WALK = /footway|path|steps|pedestrian/;
const WIDE = /primary|secondary|tertiary/;

// ---------- geometry primitives (merged once, instanced many times) ----------
function cylGeo(rt, rb, h, seg = 6) {
  const g = new T.CylinderGeometry(rt, rb, h, seg, 1, true);
  g.translate(0, h / 2, 0); return g;
}
function boxGeo(w, h, d) {
  const g = new T.BoxGeometry(w, h, d); return g;
}

function streetLightGeo() {
  // round pole + curved arm + large downward glowing lantern; no bare boxes
  const h = SETTINGS.street.lampHeight;
  const pole = cylGeo(0.13, 0.17, h, 10);
  const arm = cylGeo(0.09, 0.1, 1.05, 8); arm.rotateX(Math.PI / 2); arm.translate(0, h, 0.52);
  const shade = new T.ConeGeometry(0.5, 0.3, 12, 1, true);
  shade.rotateX(Math.PI / 2); shade.translate(0, h + 0.12, 1.05);
  return mergeGeometries([pole, arm, shade]);
}

function lanternGeo() { // flattened glowing globe hanging under the shade
  const g = new T.SphereGeometry(0.4, 14, 10); g.scale(1, 0.55, 1); return g;
}
function lightPoolTex() {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const x = c.getContext('2d');
  const g = x.createRadialGradient(32, 32, 2, 32, 32, 30);
  g.addColorStop(0, 'rgba(255,245,210,0.55)');
  g.addColorStop(0.5, 'rgba(255,230,160,0.18)');
  g.addColorStop(1, 'rgba(255,220,120,0)');
  x.fillStyle = g; x.fillRect(0, 0, 64, 64);
  const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; return t;
}

// merge keeping a per-vertex colour (geom.js mergeGeometries drops it); every part is made non-indexed
function mergeColoured(parts) {
  const gs = parts.map(g => g.index ? g.toNonIndexed() : g);
  let n = 0; for (const g of gs) n += g.attributes.position.count;
  const P = new Float32Array(n * 3), N = new Float32Array(n * 3), C = new Float32Array(n * 3);
  let o = 0;
  for (const g of gs) {
    const p = g.attributes.position, nn = g.attributes.normal, c = g.attributes.color;
    for (let i = 0; i < p.count; i++, o++) {
      P.set([p.getX(i), p.getY(i), p.getZ(i)], o * 3); N.set([nn.getX(i), nn.getY(i), nn.getZ(i)], o * 3);
      C.set(c ? [c.getX(i), c.getY(i), c.getZ(i)] : [1, 1, 1], o * 3);
    }
  }
  const out = new T.BufferGeometry();
  out.setAttribute('position', new T.BufferAttribute(P, 3)); out.setAttribute('normal', new T.BufferAttribute(N, 3)); out.setAttribute('color', new T.BufferAttribute(C, 3));
  return out;
}
function treeGeo() {
  // trunk + 4 overlapping rounded crown blobs, smooth-shaded, lit underside via vertex colour
  const trunk = new T.CylinderGeometry(0.11, 0.2, 3.0, 7, 1, true); trunk.translate(0, 1.5, 0);
  const tc = new Float32Array(trunk.attributes.position.count * 3);
  for (let k = 0; k < tc.length; k += 3) { tc[k] = 0.3; tc[k + 1] = 0.21; tc[k + 2] = 0.15; }
  trunk.setAttribute('color', new T.BufferAttribute(tc, 3));
  const dark = new T.Color(SETTINGS.colours.treeDark), light = new T.Color(SETTINGS.colours.treeLight);
  const blobs = [[0, 4.3, 0, 1.7], [0.95, 3.7, 0.3, 1.2], [-0.8, 3.9, -0.4, 1.2]];
  const parts = [trunk];
  for (const [x, y, z, r] of blobs) {
    const g = new T.IcosahedronGeometry(r, 1).toNonIndexed();
    const pos = g.attributes.position, nor = new Float32Array(pos.count * 3), col = new Float32Array(pos.count * 3);
    for (let k = 0; k < pos.count; k++) {
      let px = pos.getX(k), py = pos.getY(k), pz = pos.getZ(k);
      const l = Math.hypot(px, py, pz) || 1;
      nor[k * 3] = px / l; nor[k * 3 + 1] = py / l; nor[k * 3 + 2] = pz / l;   // smooth: normal = direction from centre
      const wob = 1 + 0.12 * Math.sin(px * 3.1 + pz * 2.3 + y * 5);
      px *= wob; pz *= wob; py *= 0.82 * (1 + 0.06 * Math.sin(px * 4 + pz * 3));
      pos.setXYZ(k, px + x, py + y, pz + z);
      const f = (py / (r * 0.82) + 1) / 2;                                       // 0 underside .. 1 top
      const c = light.clone().lerp(dark, Math.min(1, f * 1.25));
      col[k * 3] = c.r; col[k * 3 + 1] = c.g; col[k * 3 + 2] = c.b;
    }
    g.setAttribute('normal', new T.BufferAttribute(nor, 3)); g.setAttribute('color', new T.BufferAttribute(col, 3));
    parts.push(g);
  }
  return mergeColoured(parts);
}

function busStopGeo() {
  // open-fronted shelter: curved canopy (half barrel), rear glass panel, two round posts, curved bench
  const h = 2.6, w = 2.9, d = 1.3;
  const post = (x, z) => { const g = cylGeo(0.055, 0.065, h, 8); g.translate(x, 0, z); return g; };
  const canopy = new T.CylinderGeometry(d * 0.75, d * 0.75, w + 0.3, 14, 1, false, 0, Math.PI);
  canopy.rotateZ(Math.PI / 2); canopy.rotateX(Math.PI / 2); canopy.scale(1, 1, 0.55); canopy.translate(0, h + 0.02, 0);
  const rear = new T.PlaneGeometry(w - 0.1, 1.5); rear.translate(0, 1.55, -d / 2 + 0.05);
  const benchSeat = new T.CylinderGeometry(0.2, 0.2, w - 0.4, 10, 1, false, 0, Math.PI); benchSeat.rotateZ(Math.PI / 2); benchSeat.rotateY(Math.PI); benchSeat.scale(1, 0.35, 1); benchSeat.translate(0, 0.5, -d / 2 + 0.35);
  const leg = x => { const g = cylGeo(0.03, 0.03, 0.5, 5); g.translate(x, 0, -d / 2 + 0.35); return g; };
  return mergeGeometries([post(-w / 2 + 0.1, -d / 2 + 0.1), post(w / 2 - 0.1, -d / 2 + 0.1), post(-w / 2 + 0.1, d / 2 - 0.1), post(w / 2 - 0.1, d / 2 - 0.1), canopy, rear, benchSeat, leg(-w / 2 + 0.4), leg(w / 2 - 0.4)]);
}

function bollardGeo() {
  const g = new T.CylinderGeometry(0.09, 0.10, 0.78, 8);
  g.translate(0, 0.39, 0); return g;
}

function binGeo() {
  // round bin, slightly tapered
  const g = new T.CylinderGeometry(0.22, 0.18, 0.7, 8);
  g.translate(0, 0.35, 0); return g;
}

// ---------- placement helpers ----------
function pointInPoly(x, y, poly) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i][0], yi = poly[i][1], xj = poly[j][0], yj = poly[j][1];
    if (((yi > y) !== (yj > y)) && (x < (xj - xi) * (y - yi) / (yj - yi) + xi)) c = !c;
  }
  return c;
}
function hitsBuilding(x, y) {
  for (const b of D.B) {
    const bb = b.bb;
    if (x < bb[0] || x > bb[2] || y < bb[1] || y > bb[3]) continue;
    if (pointInPoly(x, y, b.p)) return true;
  }
  return false;
}
function sampleRoadSeg(a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy);
  return { L, dx, dy, ux: dx / L || 0, uy: dy / L || 0, nx: dy / L || 0, ny: -dx / L || 0 };
}
export function addStreetProps(scene) {
  const t0 = performance.now();
  const rng = mulberry32(0x9E3779B1);
  const S = SETTINGS;

  // shared geometries
  const lampGeoBase = streetLightGeo();
  const poolGeoBase = new T.PlaneGeometry(S.street.poolSize, S.street.poolSize);
  poolGeoBase.rotateX(-Math.PI / 2);
  const treeGeoBase = treeGeo();
  const stopGeoBase = busStopGeo();
  const bollGeoBase = bollardGeo();
  const binGeoBase = binGeo();

  // instanced meshes
  const lampMat = new T.MeshStandardMaterial({ color: S.colours.lampMetal, roughness: 0.6, metalness: 0.5 });
  registerTint(lampMat, S.colours.lampMetal);
  const lanternMat = new T.MeshStandardMaterial({ color: 0xfff8d8, emissive: S.colours.lampGlow, emissiveIntensity: 0 });
  registerLight(lanternMat, 3.2);
  const lampMesh = new T.InstancedMesh(lampGeoBase, lampMat, S.limits.lamps);
  const lanternMesh = new T.InstancedMesh(new T.SphereGeometry(0.42, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), lanternMat, S.limits.lamps);
  // pool decal
  const poolTex = lightPoolTex();
  const poolMat = new T.MeshBasicMaterial({ map: poolTex, transparent: true, opacity: 0, blending: T.AdditiveBlending, depthWrite: false, color: S.colours.pool, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
  onTick(st => { poolMat.opacity = S.street.poolOpacity * st.lights * (1 - S.street.poolWetCut * weather.wet); });   // wet roads show the lamp as a smear instead
  const poolMesh = new T.InstancedMesh(poolGeoBase, poolMat, S.limits.pools); poolMesh.userData.noReflect = true;

  const treeMat = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0 });
  registerTint(treeMat, 0xffffff);
  treeMat.emissive.set(S.colours.treeDark); registerLight(treeMat, 0.18);
  const treeMesh = new T.InstancedMesh(treeGeoBase, treeMat, S.limits.trees);

  const stopMat = new T.MeshStandardMaterial({ color: S.colours.busStop, roughness: 0.5, metalness: 0.2, side: T.DoubleSide });
  registerTint(stopMat, S.colours.busStop);
  const stopMesh = new T.InstancedMesh(stopGeoBase, stopMat, S.limits.stops);

  const bollMat = new T.MeshStandardMaterial({ color: S.colours.bollard, roughness: 0.7 });
  registerTint(bollMat, S.colours.bollard);
  const bollMesh = new T.InstancedMesh(bollGeoBase, bollMat, S.limits.bollards);

  const binMat = new T.MeshStandardMaterial({ color: S.colours.bin, roughness: 0.6 });
  registerTint(binMat, S.colours.bin);
  const binMesh = new T.InstancedMesh(binGeoBase, binMat, S.limits.bins);

  const dummy = new T.Object3D();
  const lamps = [], pools = [], trees = [], stops = [], bollards = [], bins = [];

  // ---- street lamps along roads every ~35 m ----
  const JUNCTION_CLEAR = 8; // skip within 8 m of nodes
  // grid of road nodes for fast junction proximity tests
  const NJ = new Map();
  for (const r of D.R) {
    if (WALK.test(r.t)) continue;
    for (const q of r.p) {
      const kx = Math.floor(q[0] / 30), ky = Math.floor(q[1] / 30);
      const key = kx + ',' + ky;
      if (!NJ.has(key)) NJ.set(key, []);
      NJ.get(key).push(q);
    }
  }
  function nearJunctionFast(x, y) {
    const kx = Math.floor(x / 30), ky = Math.floor(y / 30);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      const list = NJ.get((kx + i) + ',' + (ky + j)); if (!list) continue;
      for (const q of list) if (Math.hypot(q[0] - x, q[1] - y) < JUNCTION_CLEAR) return true;
    }
    return false;
  }

  for (const r of D.R) {
    if (WALK.test(r.t)) continue;
    const w = roadWidth(r), hw = w / 2, off = hw + S.street.lampOffset;
    const step = S.street.lampSpacing;
    // resample centre line to roughly step intervals
    const pts = [];
    let acc = 0, last = r.p[0]; pts.push([last[0], last[1], 0]);
    for (let i = 1; i < r.p.length; i++) {
      const a = r.p[i - 1], b = r.p[i];
      const seg = sampleRoadSeg(a, b);
      let s = 0;
      while (s + step < seg.L + acc) {
        const need = step - acc;
        const q = [a[0] + seg.ux * (s + need), a[1] + seg.uy * (s + need)];
        pts.push([q[0], q[1], Math.atan2(seg.uy, seg.ux)]);
        s += step; acc = 0;
      }
      acc = seg.L + acc - Math.floor((seg.L + acc) / step) * step;
    }
    for (let i = 1; i < pts.length; i++) {
      const [cx, cy, a] = pts[i];
      if (nearJunctionFast(cx, cy)) continue;
      const dx = Math.cos(a), dy = Math.sin(a);
      // side alternates per road
      const s = (i % 2 === 0) ? 1 : -1;
      const px = cx - dy * off * s, py = cy + dx * off * s;
      // keep on pavement
      const rd = roadDist(px, py);
      if (rd < 0.2 || rd > 3.5) continue;
      if (hitsBuilding(px, py)) continue;
      const gz = ground(px, py);
      dummy.position.set(px, gz, -py);
      // lamp arm points toward road centre
      dummy.rotation.set(0, Math.atan2(s * Math.sin(a), -s * Math.cos(a)), 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      lamps.push(dummy.matrix.clone());
      // pool under lamp, in road centre
      const pcx = cx - dy * off * s * 0.35, pcy = cy + dx * off * s * 0.35; // pool leans toward the lamp side
      dummy.position.set(pcx, ground(pcx, pcy) + 0.12, -pcy);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      pools.push(dummy.matrix.clone());
    }
  }

  // ---- trees in parks ----
  for (const park of D.P) {
    let xs = park.map(p => p[0]), ys = park.map(p => p[1]);
    let x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    const area = Math.abs(park.reduce((a, p, i) => {
      const q = park[(i + 1) % park.length];
      return a + p[0] * q[1] - q[0] * p[1];
    }, 0)) / 2;
    const count = Math.max(S.street.parkTreeMin, Math.min(S.street.parkTreeMax, Math.round(area / S.street.parkTreeDensity)));
    let placed = 0, tries = 0;
    while (placed < count && tries < count * 40) {
      tries++;
      const x = x0 + rng() * (x1 - x0), y = y0 + rng() * (y1 - y0);
      if (!pointInPoly(x, y, park)) continue;
      if (roadDist(x, y) < 0.4) continue;
      if (hitsBuilding(x, y)) continue;
      // min spacing
      let ok = true;
      for (const t of trees) {
        const tx = t.elements[12], ty = -t.elements[14];
        if (Math.hypot(tx - x, ty - y) < 4.5) { ok = false; break; }
      }
      if (!ok) continue;
      dummy.position.set(x, ground(x, y), -y);
      dummy.rotation.set(0, rng() * 6.28, 0);
      const sc = 0.85 + rng() * 0.45;
      dummy.scale.set(sc, sc * (0.85 + rng() * 0.3), sc);
      dummy.updateMatrix();
      trees.push(dummy.matrix.clone());
      placed++;
    }
  }

  // ---- trees along wide streets ----
  for (const r of D.R) {
    if (!WIDE.test(r.t) || r.p.length < 2) continue;
    const w = roadWidth(r);
    if (w < 11) continue;
    const step = S.street.treeSpacing;
    for (let i = 0; i < r.p.length - 1; i++) {
      const a = r.p[i], b = r.p[i + 1], seg = sampleRoadSeg(a, b);
      const n = Math.max(1, Math.round(seg.L / step));
      for (let k = 0; k < n; k++) {
        const t = (k + 0.5) / n;
        const cx = a[0] + seg.dx * t, cy = a[1] + seg.dy * t;
        if (nearJunctionFast(cx, cy)) continue;
        const off = w / 2 + 1.2;
        for (const side of [-1, 1]) {
          const px = cx - seg.uy * off * side, py = cy + seg.ux * off * side;
          if (roadDist(px, py) < 0.3 || roadDist(px, py) > 4) continue;
          if (hitsBuilding(px, py)) continue;
          dummy.position.set(px, ground(px, py), -py);
          dummy.rotation.set(0, rng() * 6.28, 0);
          const sc = 0.9 + rng() * 0.6;
          dummy.scale.set(sc, sc * (0.85 + rng() * 0.25), sc);
          dummy.updateMatrix();
          trees.push(dummy.matrix.clone());
        }
      }
    }
  }

  // ---- bus/jeepney stops near junctions on wide roads ----
  const junctions = [];
  const arms = new Map(); // node key -> list of road arms
  for (const r of D.R) {
    if (WALK.test(r.t)) continue;
    const w = roadWidth(r);
    for (let i = 0; i < r.p.length; i++) {
      const q = r.p[i], key = Math.round(q[0]) + ',' + Math.round(q[1]);
      const dir = i < r.p.length - 1 ? sampleRoadSeg(q, r.p[i + 1]) : (i > 0 ? sampleRoadSeg(r.p[i - 1], q) : null);
      if (!dir) continue;
      if (!arms.has(key)) arms.set(key, []);
      arms.get(key).push({ x: q[0], y: q[1], dx: dir.ux, dy: dir.uy, w, t: r.t });
    }
  }
  arms.forEach((list, key) => { if (list.length >= 3) junctions.push(list); });
  const usedJunction = new Set();
  for (const list of junctions) {
    // pick one wide arm for a stop
    const wide = list.filter(a => WIDE.test(a.t) && a.w >= 9);
    if (!wide.length) continue;
    const a = wide[Math.floor(rng() * wide.length)];
    const cx = a.x + a.dx * S.street.stopDistance, cy = a.y + a.dy * S.street.stopDistance;
    if (usedJunction.has(jkey(cx, cy))) continue;
    const off = a.w / 2 + 1.1;
    const side = rng() < 0.5 ? 1 : -1;
    const px = cx - a.dy * off * side, py = cy + a.dx * off * side;
    if (roadDist(px, py) < 0.2 || roadDist(px, py) > 4) continue;
    if (hitsBuilding(px, py)) continue;
    usedJunction.add(jkey(cx, cy));
    dummy.position.set(px, ground(px, py), -py);
    // shelter faces the road
    dummy.rotation.set(0, Math.atan2(a.dy, a.dx) + (side > 0 ? 0 : Math.PI), 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    stops.push(dummy.matrix.clone());
    // bins + bollards near the stop
    if (rng() < 0.7) {
      const bx = px + a.dx * 1.4, by = py + a.dy * 1.4;
      dummy.position.set(bx, ground(bx, by), -by); dummy.rotation.set(0, rng() * 6.28, 0); dummy.scale.set(1, 1, 1); dummy.updateMatrix();
      bins.push(dummy.matrix.clone());
    }
    for (let j = -1; j <= 2; j++) {
      const bx = cx - a.dy * (off + 0.5) + a.dx * j * S.street.bollardSpacing;
      const by = cy + a.dx * (off + 0.5) + a.dy * j * S.street.bollardSpacing;
      if (rng() < 0.6 && roadDist(bx, by) > 0.2 && roadDist(bx, by) < 4 && !hitsBuilding(bx, by)) {
        dummy.position.set(bx, ground(bx, by), -by); dummy.rotation.set(0, rng() * 6.28, 0); dummy.updateMatrix();
        bollards.push(dummy.matrix.clone());
      }
    }
  }

  // ---- more bollards at wide road corners ----
  for (const r of D.R) {
    if (!WIDE.test(r.t) || r.p.length < 2) continue;
    const w = roadWidth(r);
    for (let i = 0; i < r.p.length - 1; i++) {
      const a = r.p[i], b = r.p[i + 1], seg = sampleRoadSeg(a, b);
      if (i === 0 || i === r.p.length - 2) {
        const t = i === 0 ? 0.15 : 0.85;
        const cx = a[0] + seg.dx * t * seg.L, cy = a[1] + seg.dy * t * seg.L;
        const off = w / 2 + 0.5;
        for (const side of [-1, 1]) {
          const px = cx - seg.uy * off * side, py = cy + seg.ux * off * side;
          if (roadDist(px, py) < 0.2 || roadDist(px, py) > 3.5) continue;
          if (hitsBuilding(px, py)) continue;
          dummy.position.set(px, ground(px, py), -py); dummy.rotation.set(0, rng() * 6.28, 0); dummy.updateMatrix();
          bollards.push(dummy.matrix.clone());
        }
      }
    }
  }

  // ---- overhead cables between nearby lamp poles ----
  const cableGeos = [];
  const poleTops = lamps.map(m => {
    const p = new T.Vector3();
    p.setFromMatrixPosition(m);
    p.y += S.street.lampHeight - 0.1; // near lantern
    return p;
  });
  // spatial grid
  const grid = new Map();
  poleTops.forEach((p, i) => {
    const k = Math.floor(p.x / 45) + ',' + Math.floor(p.z / 45);
    if (!grid.has(k)) grid.set(k, []);
    grid.get(k).push(i);
  });
  const linked = new Set();
  for (let i = 0; i < poleTops.length; i++) {
    const a = poleTops[i];
    const kx = Math.floor(a.x / 45), kz = Math.floor(a.z / 45);
    let best = null, bd = 99;
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
      const list = grid.get((kx + dx) + ',' + (kz + dz)); if (!list) continue;
      for (const j of list) {
        if (j <= i) continue;
        const d = a.distanceTo(poleTops[j]);
        if (d < bd && d > S.street.cableMin && d < S.street.cableMax) { bd = d; best = j; }
      }
    }
    if (best == null) continue;
    const pair = i + '-' + best;
    if (linked.has(pair)) continue;
    linked.add(pair);
    const b = poleTops[best];
    const mid = new T.Vector3().addVectors(a, b).multiplyScalar(0.5);
    mid.y -= 0.5 + rng() * 1.2; // sag
    // add a little randomness for "tangle"
    const c1 = new T.Vector3().lerpVectors(a, b, 0.25); c1.y -= 0.3 + rng() * 0.6; c1.x += (rng() - 0.5) * 1.5; c1.z += (rng() - 0.5) * 1.5;
    const c2 = new T.Vector3().lerpVectors(a, b, 0.75); c2.y -= 0.3 + rng() * 0.6; c2.x += (rng() - 0.5) * 1.5; c2.z += (rng() - 0.5) * 1.5;
    const curve = new T.CatmullRomCurve3([a, c1, mid, c2, b]);
    const tube = new T.TubeGeometry(curve, 6, 0.04, 4, false);
    cableGeos.push(tube);
  }

  // apply instance matrices
  function fill(mesh, mats, count) {
    mesh.count = Math.min(mats.length, count);
    for (let i = 0; i < mesh.count; i++) mesh.setMatrixAt(i, mats[i]);
    mesh.instanceMatrix.needsUpdate = true;
    scene.add(mesh);
  }
  for (let i = trees.length - 1; i >= 0; i--) { const e = trees[i].elements; if (kitFrontDist(e[12], -e[14]) < SETTINGS.kit.treeClear) trees.splice(i, 1); }   // no tree hides a kit shop front
  fill(lampMesh, lamps, 2000);
  fill(lanternMesh, lamps, 2000);
  fill(poolMesh, pools, 2000);
  fill(treeMesh, trees, 1200);
  fill(stopMesh, stops, 120);
  fill(bollMesh, bollards, 600);
  fill(binMesh, bins, 200);

  // adjust lantern matrices: translate to lantern position (arm end)
  for (let i = 0; i < lanternMesh.count; i++) {
    const m = lamps[i].clone();
    const p = new T.Vector3(), q = new T.Quaternion(), s = new T.Vector3();
    m.decompose(p, q, s);
    p.y += S.street.lampHeight - 0.1;
    const fwd = new T.Vector3(0, 0, 1).applyQuaternion(q);
    p.add(fwd.multiplyScalar(1.05));
    m.compose(p, q, s);
    lanternMesh.setMatrixAt(i, m);
    addAirLamp(p.x, p.y, p.z); // glow sprite + light cone (air.js)
    addLampHead(p.x, p.y, p.z);
    addGlow(p.x, p.y - (S.street.lampHeight - 0.1), p.z, S.street.lampHeight - 0.1, 1.7, [1.0, 0.78, 0.4], 1.4); // wet-road streak
  }
  lanternMesh.instanceMatrix.needsUpdate = true;
  for (const im of [lampMesh, lanternMesh, poolMesh, treeMesh, stopMesh, bollMesh, binMesh]) splitInstanced(scene, im, 100); // frustum culling per 100 m cell

  if (cableGeos.length) {
    const cabMat = new T.MeshStandardMaterial({ color: S.colours.cable, roughness: 0.9 });
    registerTint(cabMat, S.colours.cable);
    scene.add(new T.Mesh(mergeGeometries(cableGeos), cabMat));
  }

  // framed slice shot for the card screenshot - from the right edge, showing lamp + trees
  if (new URLSearchParams(location.search).get('shot') === 'street') {
    const sp = findSpawn();
    const c = Math.cos(sp.a), s = Math.sin(sp.a);
    const fx = c, fy = s;                    // game forward on the spawn road
    let best = null, bd = 1e9;               // the lamp nearest to a point 28 m ahead of the spawn
    for (const m of lamps) { const lx = m.elements[12], ly = -m.elements[14], d = Math.hypot(lx - (sp.x + fx * 28), ly - (sp.y + fy * 28)); if (d < bd) { bd = d; best = [lx, ly]; } }
    const [lx, ly] = best;
    let ix = sp.x - lx, iy = sp.y - ly; const il = Math.hypot(ix, iy) || 1; ix /= il; iy /= il; // lamp -> road centre
    const cgx = lx - fx * 11 + ix * 3.2, cgy = ly - fy * 11 + iy * 3.2;
    const tgx = lx + fx * 30 + ix * 2, tgy = ly + fy * 30 + iy * 2;
    const camPos = new T.Vector3(cgx, ground(cgx, cgy) + 2.0, -cgy);
    const camTarget = new T.Vector3(tgx, ground(tgx, tgy) + 4.2, -tgy);
    window.__streetCam = { pos: camPos, target: camTarget };
  }

  console.log(`[street] lamps ${lamps.length}, pools ${pools.length}, trees ${trees.length}, stops ${stops.length}, bollards ${bollards.length}, bins ${bins.length}, cables ${cableGeos.length} in ${Math.round(performance.now() - t0)} ms`);
}

function jkey(x, y) { return Math.round(x) + ',' + Math.round(y); }
