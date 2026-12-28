// World: ground, parks, roads, pavements, buildings, collision. Data comes from window.BGC (data/*.js).
import * as T from '../vendor/three.module.min.js';
import { facadeMaterial, facadeMaterialCount, variantForBuilding, tileUVs, mulberry32 } from './facades.js';
import { registerTint, registerLight, onTick } from './daycycle.js';
import { buildGround } from './ground.js';
import { litMagenta, litCyan } from './palette/night.js';

const tinted = (mat, c) => { registerTint(mat, c); return mat; }; // colour follows the hour (daycycle.js)
const TG = window.BGC.elev;
export const D = window.BGC.city;

export function ground(x, y) { // x east, y north, metres from centre; bilinear over the grid
  const h = TG.S, N = TG.N; let fi = x / h + (N - 1) / 2, fj = y / h + (N - 1) / 2;
  fi = Math.max(0, Math.min(N - 1.001, fi)); fj = Math.max(0, Math.min(N - 1.001, fj));
  const i = Math.floor(fi), j = Math.floor(fj), u = fi - i, v = fj - j, g = TG.g;
  return (g[j][i] * (1 - u) + g[j][i + 1] * u) * (1 - v) + (g[j + 1][i] * (1 - u) + g[j + 1][i + 1] * u) * v;
}

// carriageway width in metres by OSM class. A lane must fit a 2.6 m jeepney with a
// small clearance, so if `lanes` is tagged we grow the width until every lane is at
// least 2.9 m wide.
export function roadWidth(r) {
  const base = (() => {
    if (r.t.match(/motorway|trunk|primary/)) return 14;
    if (r.t.match(/secondary/)) return 11;
    if (r.t.match(/tertiary/)) return 10;
    if (r.t.match(/service|track|path|footway|pedestrian|steps/)) return 4;
    return 8; // residential, unclassified, living_street
  })();
  if (r.ln) {
    const need = Math.max(1, parseInt(r.ln, 10) || 2) * 2.9;
    return Math.max(base, need);
  }
  return base;
}

export function laneCount(r, w) {
  if (r.ln) return Math.max(1, parseInt(r.ln, 10) || 2);
  return w >= 11 ? 4 : 2;
}

// Merge BufferGeometries that all share the same set of attributes. Handles indexed and non-indexed input.
function mergeGeometries(geos) {
  let vCount = 0, iCount = 0, hasNormal = false, hasUV = false;
  for (const g of geos) {
    const p = g.attributes.position;
    vCount += p.count;
    iCount += g.index ? g.index.count : p.count;
    if (g.attributes.normal) hasNormal = true;
    if (g.attributes.uv) hasUV = true;
  }
  const pos = new Float32Array(vCount * 3);
  const normal = hasNormal ? new Float32Array(vCount * 3) : null;
  const uv = hasUV ? new Float32Array(vCount * 2) : null;
  const index = (vCount > 65535) ? new Uint32Array(iCount) : new Uint16Array(iCount);

  let vOff = 0, iOff = 0;
  for (const g of geos) {
    const p = g.attributes.position;
    const n = g.attributes.normal;
    const u = g.attributes.uv;
    for (let i = 0; i < p.count; i++) {
      const base = (vOff + i) * 3;
      pos[base] = p.getX(i); pos[base + 1] = p.getY(i); pos[base + 2] = p.getZ(i);
      if (normal && n) { normal[base] = n.getX(i); normal[base + 1] = n.getY(i); normal[base + 2] = n.getZ(i); }
      if (uv && u) { const ub = (vOff + i) * 2; uv[ub] = u.getX(i); uv[ub + 1] = u.getY(i); }
    }
    if (g.index) {
      const idx = g.index;
      for (let i = 0; i < idx.count; i++) index[iOff + i] = idx.getX(i) + vOff;
      iOff += idx.count;
    } else {
      for (let i = 0; i < p.count; i++) index[iOff + i] = vOff + i;
      iOff += p.count;
    }
    vOff += p.count;
  }
  const out = new T.BufferGeometry();
  out.setAttribute('position', new T.BufferAttribute(pos, 3));
  if (normal) out.setAttribute('normal', new T.BufferAttribute(normal, 3));
  if (uv) out.setAttribute('uv', new T.BufferAttribute(uv, 2));
  out.setIndex(new T.BufferAttribute(index, 1));
  return out;
}

// Night facades: every building takes one of FACADE_VARIANTS shared materials. Geometry is merged per variant
// so the draw-call budget stays low even with 400+ buildings. Tall towers get a setback top and a roof feature.
function addBuildings(scene) {
  const edgeMat = new T.LineBasicMaterial({ color: litMagenta });
  const roofMat = new T.MeshStandardMaterial({ color: 0x2a2a30, roughness: 0.9, metalness: 0 });
  const glowMat = new T.MeshStandardMaterial({ color: 0x000000, emissive: litCyan, emissiveIntensity: 0 });
  registerLight(glowMat, 2.2);
  const used = new Set();

  const geos = [[], [], [], []];      // main tower per variant
  const roofGeos = [[], [], [], []];  // setback top per variant
  const edgeGeos = [];                // all outlines, one draw call
  const darkFeatureGeos = [];         // plant rooms
  const glowFeatureGeos = [];         // glowing crowns
  const lightPos = [];                // red blinking lights

  D.B.forEach((b, i) => {
    const shape = new T.Shape();
    b.p.forEach((q, i) => i ? shape.lineTo(q[0], q[1]) : shape.moveTo(q[0], q[1]));
    const cx = b.p.reduce((a, q) => a + q[0], 0) / b.p.length;
    const cy = b.p.reduce((a, q) => a + q[1], 0) / b.p.length;
    const gy = ground(cx, cy);
    const v = variantForBuilding(i); used.add(v);

    const main = tileUVs(new T.ExtrudeGeometry(shape, { depth: b.h, bevelEnabled: false }));
    main.rotateX(-Math.PI / 2);
    main.translate(0, gy, 0);
    geos[v].push(main);
    edgeGeos.push(new T.EdgesGeometry(main, 30));

    if (b.h >= 60) {
      // Setback top: a smaller extrusion from 75 % to 100 % height.
      const setShape = new T.Shape();
      const sc = 0.7;
      b.p.forEach((q, i) => {
        const sx = cx + (q[0] - cx) * sc;
        const sy = cy + (q[1] - cy) * sc;
        i ? setShape.lineTo(sx, sy) : setShape.moveTo(sx, sy);
      });
      const setGeo = tileUVs(new T.ExtrudeGeometry(setShape, { depth: b.h * 0.25, bevelEnabled: false }));
      setGeo.rotateX(-Math.PI / 2);
      setGeo.translate(0, gy + b.h * 0.75, 0);
      roofGeos[v].push(setGeo);

      // Roof feature, deterministic from OSM id so it is stable every load.
      const rng = mulberry32(b.id || i + 1);
      rng(); // warm-up
      const choice = Math.floor(rng() * 3);
      if (choice === 0) {
        // Mast with red blinking light.
        const mh = 5 + rng() * 10;
        const mw = 0.5;
        const mast = new T.BoxGeometry(mw, mh, mw);
        mast.translate(cx, gy + b.h + mh / 2, -cy);
        darkFeatureGeos.push(mast);
        lightPos.push(cx, gy + b.h + mh, -cy);
      } else if (choice === 1) {
        // Plant room box.
        const pw = 3 + rng() * 4, ph = 1.5 + rng() * 2, pd = 2 + rng() * 3;
        const plant = new T.BoxGeometry(pw, ph, pd);
        plant.translate(cx, gy + b.h + ph / 2, -cy);
        darkFeatureGeos.push(plant);
      } else {
        // Glowing crown line around the setback perimeter.
        const crownH = 0.5;
        const ringPts = b.p.map(q => [q[0], q[1]]);
        for (let k = 0; k < ringPts.length; k++) {
          const q0 = ringPts[k], q1 = ringPts[(k + 1) % ringPts.length];
          const dx = q1[0] - q0[0], dy = q1[1] - q0[1], L = Math.hypot(dx, dy) || 1;
          const ux = dx / L, uy = dy / L;
          const px = -uy, py = ux;
          const thick = 0.35;
          const seg = new T.BoxGeometry(L + thick * 2, crownH, thick * 2);
          seg.translate((q0[0] + q1[0]) / 2, gy + b.h + crownH / 2, -(q0[1] + q1[1]) / 2);
          seg.rotateY(Math.atan2(px, ux));
          glowFeatureGeos.push(seg);
        }
      }
    }
  });

  geos.forEach((list, v) => {
    if (!list.length) return;
    scene.add(new T.Mesh(mergeGeometries(list), facadeMaterial(v)));
  });
  roofGeos.forEach((list, v) => {
    if (!list.length) return;
    scene.add(new T.Mesh(mergeGeometries(list), facadeMaterial(v)));
  });
  if (edgeGeos.length) scene.add(new T.LineSegments(mergeGeometries(edgeGeos), edgeMat));
  if (darkFeatureGeos.length) scene.add(new T.Mesh(mergeGeometries(darkFeatureGeos), roofMat));
  if (glowFeatureGeos.length) scene.add(new T.Mesh(mergeGeometries(glowFeatureGeos), glowMat));

  if (lightPos.length) {
    const lg = new T.BufferGeometry();
    lg.setAttribute('position', new T.Float32BufferAttribute(lightPos, 3));
    const lm = new T.PointsMaterial({ color: 0xff0022, size: 2.5, sizeAttenuation: true });
    const lights = new T.Points(lg, lm);
    scene.add(lights);
    let t = 0;
    onTick(() => { t++; lm.size = (t % 30 < 15) ? 2.5 : 0.6; });
    registerLight(lm, 1.5);
  }

  console.log(`[facades] building facade materials: ${facadeMaterialCount()} (variants used: ${used.size}, buildings: ${D.B.length}, limit 4)`);
}

// ---- collision (2D footprints) ----
function bbox(poly) { let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; poly.forEach(q => { x0 = Math.min(x0, q[0]); y0 = Math.min(y0, q[1]); x1 = Math.max(x1, q[0]); y1 = Math.max(y1, q[1]); }); return [x0, y0, x1, y1]; }
function inside(x, y, poly) { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const xi = poly[i][0], yi = poly[i][1], xj = poly[j][0], yj = poly[j][1]; if (((yi > y) != (yj > y)) && (x < (xj - xi) * (y - yi) / (yj - yi) + xi)) c = !c; } return c; }
D.B.forEach(b => b.bb = bbox(b.p));
export function hitsBuilding(x, y) {
  for (const b of D.B) { const bb = b.bb; if (x < bb[0] || x > bb[2] || y < bb[1] || y > bb[3]) continue; if (inside(x, y, b.p)) return true; }
  return false;
}

// Spawn on a clear stretch of road, preferring points surrounded by buildings so the skyline is visible.
export function findSpawn() {
  const candidates = [];
  for (const r of D.R) {
    if (r.t.match(/footway|path|steps|pedestrian/)) continue;
    for (let i = 0; i < r.p.length - 1; i++) {
      const a = r.p[i], b = r.p[i + 1]; const ang = Math.atan2(b[1] - a[1], b[0] - a[0]);
      let clear = true;
      for (let d = 0; d <= 60; d += 4) if (hitsBuilding(a[0] + Math.cos(ang) * d, a[1] + Math.sin(ang) * d)) { clear = false; break; }
      if (!clear) continue;
      let score = 0;
      for (const bb of D.B) {
        const cx = bb.p.reduce((s, q) => s + q[0], 0) / bb.p.length;
        const cy = bb.p.reduce((s, q) => s + q[1], 0) / bb.p.length;
        const d = Math.hypot(cx - a[0], cy - a[1]);
        if (d < 80) score += 1;
      }
      candidates.push({ score, x: a[0], y: a[1], a: ang });
    }
  }
  if (candidates.length) {
    candidates.sort((a, b) => b.score - a.score);
    return { x: candidates[0].x, y: candidates[0].y, a: candidates[0].a };
  }
  return { x: D.R[0].p[0][0], y: D.R[0].p[0][1], a: 0 };
}

// add every world feature here (one add... function per feature, called from buildWorld)
export function buildWorld(scene) {
  buildGround(scene); addBuildings(scene); // ground.js: terrain, road surface, pavements, kerbs, paint
}
