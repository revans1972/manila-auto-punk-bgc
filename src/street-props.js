// Street life (card m06): instanced street lamps with soft road decals, trees in parks and along
// wide avenues, bus/jeepney stop shelters, bollards, bins, and tangled overhead wires.
// Everything stays on the pavement; nothing blocks the driving line.
import { buildBlobs } from './blobs.js';
import { registerKnock, addKnockProps } from './knock.js';
import * as T from '../vendor/three.module.min.js';
import { ground, D, roadWidth, roadDist, findSpawn, addHard } from './world.js';
import { registerLight, registerTint, onTick } from './daycycle.js';
import { addGlow, addLampHead } from './reflect.js';
import { addAirLamp } from './air.js';
import { isS1Road } from './scene1.js';
import { mulberry32, mergeGeometries, splitInstanced } from './geom.js';
import { SETTINGS } from './settings.js';
import { weather } from './weather.js';
import { kitFrontDist, inSlice } from './streetkit.js';
import * as M from './props-models.js';
import { addSliceProps, sliceTrees, pickKind } from './slice-props.js';
import { plantTrees } from './trees.js';
import { cableStyleAt, spanGeos, poleGear } from './cables.js';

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
/** the bus / jeepney shelters: { x, y, rot } in map metres (filled by addStreetProps) */
export const STOPS = [];
export function addStreetProps(scene) {
  const t0 = performance.now();
  const rng = mulberry32(0x9E3779B1);
  const S = SETTINGS;

  // shared geometries
  const lampGeoBase = M.lampGeo();
  const poolGeoBase = new T.PlaneGeometry(S.street.poolSize, S.street.poolSize);
  poolGeoBase.rotateX(-Math.PI / 2);
  const stopGeoBase = M.shelterGeo();
  const bollGeoBase = M.bollardGeo();
  const binGeoBase = M.binGeo();

  // instanced meshes
  const lampMat = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.4 });
  registerTint(lampMat, 0xffffff);
  const lanternMat = new T.MeshStandardMaterial({ color: 0xfff8d8, emissive: S.colours.lampGlow, emissiveIntensity: 0 });
  registerLight(lanternMat, 3.2);
  const lampMesh = new T.InstancedMesh(lampGeoBase, lampMat, S.limits.lamps);
  const lanternMesh = new T.InstancedMesh(M.lanternGeo(), lanternMat, S.limits.lamps);
  // pool decal
  const poolTex = lightPoolTex();
  const poolMat = new T.MeshBasicMaterial({ map: poolTex, transparent: true, opacity: 0, blending: T.AdditiveBlending, depthWrite: false, color: S.colours.pool, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
  onTick(st => { poolMat.opacity = S.street.poolOpacity * st.lights * (1 - S.street.poolWetCut * weather.wet); });   // wet roads show the lamp as a smear instead
  const poolMesh = new T.InstancedMesh(poolGeoBase, poolMat, S.limits.pools); poolMesh.userData.noReflect = true;


  const stopMat = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.25, side: T.DoubleSide });
  registerTint(stopMat, 0xffffff);
  const stopMesh = new T.InstancedMesh(stopGeoBase, stopMat, S.limits.stops);
  const glassMat = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.08, metalness: 0.1, transparent: true, opacity: S.props.shelter.glassOpacity, side: T.DoubleSide, depthWrite: false });
  registerTint(glassMat, 0xffffff);
  const glassMesh = new T.InstancedMesh(M.shelterGlassGeo(), glassMat, S.limits.stops);
  const posterTex = M.posterTexture();
  const posterMat = new T.MeshStandardMaterial({ map: posterTex, emissive: 0xffffff, emissiveMap: posterTex, roughness: 0.4, side: T.DoubleSide, vertexColors: true });
  registerTint(posterMat, 0xffffff); registerLight(posterMat, S.props.shelter.posterGlow);
  const posterMesh = new T.InstancedMesh(M.posterGeo(), posterMat, S.limits.stops);

  const bollMat = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 });
  registerTint(bollMat, 0xffffff);
  const bollMesh = new T.InstancedMesh(bollGeoBase, bollMat, S.limits.bollards);

  const binMat = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.55 });
  registerTint(binMat, 0xffffff);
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
    if (WALK.test(r.t) || isS1Road(r)) continue;   // scene1: the showpiece street gets its own lamps (scene1-dress.js)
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
    const count = Math.max(park.lot ? 2 : S.street.parkTreeMin, Math.min(S.street.parkTreeMax, Math.round(area / S.street.parkTreeDensity * (park.lot ? 0.16 : 1))));   // empty-block parks (lots.js) get a light planting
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
    if (!WIDE.test(r.t) || r.p.length < 2 || isS1Road(r)) continue;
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
    const off = a.w / 2 + 2.3;   // road1: a shelter is ~1.6 m deep and turned any way, so its centre stands 2.3 m off the kerb line: no corner reaches the carriageway
    const side = rng() < 0.5 ? 1 : -1;
    const px = cx - a.dy * off * side, py = cy + a.dx * off * side;
    if (roadDist(px, py) < 1.8 || roadDist(px, py) > 4) continue;   // road1: nothing of the shelter may reach the carriageway of ANY road (a dual carriageway's other half too)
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
      if (rng() < 0.6 && roadDist(bx, by) > 0.9 && roadDist(bx, by) < 4 && !hitsBuilding(bx, by)) {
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
        const off = w / 2 + 1.05;   // road1: a bollard stands a full 0.5 m clear of the carriageway edge (road_clear.py)
        for (const side of [-1, 1]) {
          const px = cx - seg.uy * off * side, py = cy + seg.ux * off * side;
          if (roadDist(px, py) < 0.9 || roadDist(px, py) > 3.5) continue;
          if (hitsBuilding(px, py)) continue;
          dummy.position.set(px, ground(px, py), -py); dummy.rotation.set(0, rng() * 6.28, 0); dummy.updateMatrix();
          bollards.push(dummy.matrix.clone());
        }
      }
    }
  }

  // ---- overhead cables between nearby lamp poles ----
  const cableGeos = [];
  const CABLES = S.cables || 'none';   // per-district overhead cables (settings.js): 'none' (BGC) | 'few' (Makati) | 'spaghetti' (old Manila)
  const keepCable = k => CABLES === 'spaghetti' || (CABLES === 'few' && (k % 4) === 0);   // (global fall-back; the per-district rule is in cables.js)
  const gear = { steel: [], wood: [], white: [] };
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
    const style = cableStyleAt(a.x, -a.z);   // look2c: BGC none, Makati few, old Manila spaghetti (cables.js)
    if (style !== 'none') for (const g of spanGeos(a, b, style, i, rng)) cableGeos.push(g);
  }

  poleTops.forEach((p, i) => { const st = cableStyleAt(p.x, -p.z); if (st === 'none') return; const g = poleGear(p, st, i, rng); gear.steel.push(...g.steel); gear.wood.push(...g.wood); gear.white.push(...g.white); });
  // card m13: thin catenary bundles across the street between lamp poles (slice only)
  const CB = S.detail.cables;
  if (CB.cross) for (let i = 0; i < poleTops.length; i++) {
    const a = poleTops[i]; if (!inSlice(a.x, -a.z) || cableStyleAt(a.x, -a.z) === 'none') continue;
    let best = null, bd = 1e9;
    for (let j = 0; j < poleTops.length; j++) { if (j === i) continue; const b = poleTops[j], d = Math.hypot(a.x - b.x, a.z - b.z); if (d > CB.crossMin && d < CB.crossMax && d < bd) { bd = d; best = j; } }
    if (best == null || best < i) continue;
    const b = poleTops[best], sag = bd * CB.sag + 0.2, ny = new T.Vector3(a.z - b.z, 0, b.x - a.x).normalize();
    for (let k = 0; k < CB.strands; k++) {
      const pts = [], ox = (k - 1) * 0.1, oy = -(k % 2) * 0.12, drop = rng() * 0.3 + sag;
      for (let u = 0; u <= 8; u++) { const t = u / 8, c = 4 * t * (1 - t); pts.push(new T.Vector3(a.x + (b.x - a.x) * t + ny.x * ox, a.y + (b.y - a.y) * t - drop * c + oy, a.z + (b.z - a.z) * t + ny.z * ox)); }
      cableGeos.push(new T.TubeGeometry(new T.CatmullRomCurve3(pts), 10, CB.radius, 4, false));
    }
  }

  // apply instance matrices
  function fill(mesh, mats, count) {
    mesh.count = Math.min(mats.length, count);
    for (let i = 0; i < mesh.count; i++) mesh.setMatrixAt(i, mats[i]);
    mesh.instanceMatrix.needsUpdate = true;
    scene.add(mesh);
  }
  for (let i = trees.length - 1; i >= 0; i--) { const e = trees[i].elements; if (kitFrontDist(e[12], -e[14]) < SETTINGS.kit.treeClear) trees.splice(i, 1); }   // no tree hides a kit shop front
  for (const m of lamps.slice(0, 2000)) addHard(m.elements[12], -m.elements[14], 0.22, 'lamp');   // lamp post: a thin steel pole
  for (const m of stops.slice(0, 120)) addHard(m.elements[12], -m.elements[14], 0.9, 'stop');     // shelter: roofed bench, about 2 m wide
  fill(lampMesh, lamps, 2000);
  fill(lanternMesh, lamps, 2000);
  fill(poolMesh, pools, 2000);
  { // m30: soft contact shadows under lamps, bins, bollards, shelters and trees / shrubs near the slice (blobs.js: one mesh)
    const sp = SETTINGS.slice.spawn, near = m => Math.hypot(m.elements[12] - sp.x, -m.elements[14] - sp.y) < 450, B = [];
    const put = (m, rx, rz, a, rot) => { if (near(m)) B.push({ x: m.elements[12], y: -m.elements[14], rx, rz, rot: rot || 0, a }); };
    for (const m of lamps.slice(0, 2000)) put(m, 0.5, 0.5, 0.55);
    for (const m of bins.slice(0, 200)) put(m, 0.55, 0.55, 0.6);
    for (const m of bollards.slice(0, 600)) put(m, 0.32, 0.32, 0.5);
    for (const m of stops.slice(0, 120)) put(m, 1.5, 0.9, 0.5, -Math.atan2(m.elements[8], m.elements[0]));
    for (const m of trees.slice(0, 1200)) { const sc = Math.hypot(m.elements[0], m.elements[2]); put(m, 0.6 * sc, 0.6 * sc, 0.8); put(m, 1.9 * sc, 1.4 * sc, 0.4, 0.6); }   // m37: dark root-flare core + wide soft canopy shade, a little long towards the north-west (low southern sun)
    buildBlobs(scene, B);
  }
  // card m23: four plant varieties (trees.js), chosen per position; slice trees already carry their kind
  const items = [], sliceSet = new Set();
  for (const t of sliceTrees(lamps)) { trees.push(t.m); sliceSet.add(t.m); items.push({ m: t.m, kind: t.kind }); }
  for (const m of trees) { if (sliceSet.has(m)) continue; const e = m.elements, h = Math.abs(Math.sin(e[12] * 12.9898 + e[14] * 78.233) * 43758.5453) % 1; items.push({ m, kind: pickKind(SETTINGS.trees.mix.avenue, h) }); }
  { // m37: shrubs / flowering bushes along the inside of lawn edges near the slice
    const G = SETTINGS.grass, sp = SETTINGS.slice.spawn, br = mulberry32(0x6B057);
    for (const park of D.P) {
      const cx = park.reduce((a, p) => a + p[0], 0) / park.length, cy = park.reduce((a, p) => a + p[1], 0) / park.length;
      if (Math.hypot(cx - sp.x, cy - sp.y) > G.bushRadius) continue;
      for (let i = 0; i < park.length; i++) {
        const a = park[i], b = park[(i + 1) % park.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 4) continue;
        const ux = (b[0] - a[0]) / L, uy = (b[1] - a[1]) / L;
        for (let d = 1.5 + br() * G.bushSpacing * 0.6; d < L - 1; d += G.bushSpacing * (0.7 + 0.8 * br())) {
          if (br() < 0.35) continue;
          let px = a[0] + ux * d, py = a[1] + uy * d; const inx = -uy, iny = ux, sgn = pointInPoly(px + inx * 1.2, py + iny * 1.2, park) ? 1 : -1;
          px += inx * sgn * 1.1; py += iny * sgn * 1.1;
          if (!pointInPoly(px, py, park) || roadDist(px, py) < 1.0 || hitsBuilding(px, py)) continue;
          if (trees.some(t => Math.hypot(t.elements[12] - px, -t.elements[14] - py) < 2.2)) continue;
          dummy.position.set(px, ground(px, py), -py); dummy.rotation.set(0, br() * 6.28, 0); dummy.scale.set(1, 1, 1); dummy.updateMatrix();
          items.push({ m: dummy.matrix.clone(), kind: 'bush' });
        }
      }
    }
  }
  plantTrees(scene, items.slice(0, 1600));
  fill(stopMesh, stops, 120); fill(glassMesh, stops, 120); fill(posterMesh, stops, 120);
  registerKnock(scene, 'bollard', bollGeoBase, bollMat, bollards.slice(0, 600), 0.14, 0.1);   // knock.js: they tip over when the jeepney hits them
  registerKnock(scene, 'bin', binGeoBase, binMat, bins.slice(0, 200), 0.26, 0.22);
  STOPS.length = 0; for (const m of stops.slice(0, 120)) STOPS.push({ x: m.elements[12], y: -m.elements[14], rot: Math.atan2(m.elements[8], m.elements[0]) });   // fares.js: marked stops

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
    addGlow(p.x, p.y - (S.street.lampHeight - 0.1), p.z, S.street.lampHeight - 0.1, 1.7, [1.0, 0.62, 0.26], 1.4); // wet-road streak
  }
  lanternMesh.instanceMatrix.needsUpdate = true;
  for (const im of [lampMesh, lanternMesh, poolMesh, stopMesh, glassMesh, posterMesh]) splitInstanced(scene, im, S.tiles.propCell); // frustum culling per cell (settings.tiles.propCell: wider cells = fewer draw calls)

  const pos3 = l => l.map(m => [m.elements[12], m.elements[13], m.elements[14]]);
  window.__propsDbg = { lamps: pos3(lamps), rain: pos3(items.filter(i => i.kind === 'broad').map(i => i.m)), palm: pos3(items.filter(i => i.kind === 'palm').map(i => i.m)), slim: pos3(items.filter(i => i.kind === 'slim').map(i => i.m)), banana: pos3(items.filter(i => i.kind === 'banana').map(i => i.m)), boug: pos3(items.filter(i => i.kind === 'boug').map(i => i.m)), planter: pos3(items.filter(i => i.kind === 'planter').map(i => i.m)), stops: pos3(stops), bollards: pos3(bollards), bins: pos3(bins) };   // check scripts aim cameras with these
  addSliceProps(scene, { lamps, trees, bollards, bins, stops });
  addKnockProps(scene, { lamps, trees, stops });

  for (const [list, col, rough, met] of [[gear.steel, 0x8a8f94, 0.6, 0.5], [gear.wood, 0x3a2a1e, 0.9, 0], [gear.white, 0xe6e2d6, 0.4, 0]]) {   // look2c pole furniture
    if (!list.length) continue; const m = new T.MeshStandardMaterial({ color: col, roughness: rough, metalness: met }); registerTint(m, col); const me = new T.Mesh(mergeGeometries(list), m); me.name = 'pole-gear'; scene.add(me);
  }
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
