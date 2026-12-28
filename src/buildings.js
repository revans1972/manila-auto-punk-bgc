// Buildings (card photo): shop-row podium (5.5 m) + photo facade above, UVs in real metres, one merged mesh per
// photo material. Heights, setbacks and roof features come from the m03 data (D.B[i].h). Roofs are plain.
// Tall = office/condo photos, middle = mid, low = old (chosen by height + seeded id). Signs: signs.js.
import * as T from '../vendor/three.module.min.js';
import { ground, D } from './world.js';
import { photoMaterial, photoMaterialCount, pick } from './photo.js';
import { registerLight, onTick } from './daycycle.js';
import { Bucket, mergeGeometries, mulberry32 } from './geom.js';
import { addSigns } from './signs.js';
import { planKit, buildKit, inSlice } from './streetkit.js';
import { addRoofDetail, flushRoofDetail } from './detail.js';

const PODIUM = 5.5;           // ground floor, metres
const TALL_H = 40, MID_H = 14; // height bands -> photo group

export function addBuildings(scene) {
  const buckets = new Map();     // texture name -> Bucket
  const bucketOf = e => { let b = buckets.get(e.name); if (!b) { b = new Bucket(); b.entry = e; buckets.set(e.name, b); } return b; };
  const roofGeos = [];
  const darkFeatureGeos = [];
  const glowGeos = [[], [], []];   // roof-edge glow lines: cyan, magenta, amber
  const lightPos = [];
  const signSites = [];

  const roofMat = new T.MeshStandardMaterial({ color: 0x808088, roughness: 0.95, metalness: 0 });
  onTick(st => roofMat.color.copy(st.facadeColor).multiplyScalar(1.6));
  const darkMat = new T.MeshStandardMaterial({ color: 0x2a2a30, roughness: 0.9, metalness: 0 });
  const GLOW = [0x3ef0ff, 0xff33cc, 0xffb02e].map(c => { const m = new T.MeshStandardMaterial({ color: 0x000000, emissive: c, emissiveIntensity: 0 }); registerLight(m, 2.4); return m; });

  // Glass towers (card m20): every tower gets its own tint (teal, steel, bronze, green, smoke, champagne), its own floor scale and
  // offset, and in the slice a grid of sky-reflection patches (smooth blotches + one bright band) in vertex colours, so no two
  // towers repeat the same window grid.  Colour fades in over the first 14 m so it meets the kit floors below without a seam.
  const TINTS = [[0.62, 1.0, 1.1], [0.7, 0.85, 1.25], [1.25, 0.98, 0.62], [0.68, 1.12, 0.78], [0.8, 0.82, 0.92], [1.18, 1.05, 0.82], [0.55, 0.95, 1.0], [1.05, 0.72, 1.05]];
  const hash2 = (a, b, c) => { let h = Math.imul(a ^ 0x9E3779B9, 2654435761) ^ Math.imul(b + 0x7F4A7C15, 1597334677) ^ Math.imul(c + 0x1234567, 2246822519); h ^= h >>> 15; h = Math.imul(h, 2246822519); h ^= h >>> 13; return (h >>> 0) / 4294967296; };
  function makeLook(id, rng, patches) {
    const r = mulberry32((id | 0) ^ 0x6C455);
    return { id: id | 0, tint: TINTS[Math.floor(r() * TINTS.length)], sv: 0.8 + r() * 0.55, vo: r() * 6, uo: r() * 20, amp: 0.45 + r() * 0.35, band: 6 + r() * 30, bandW: 3 + r() * 5, sky: 0.15 + r() * 0.3, patches };
  }
  function glassWall(b, A, B, gy, ya, y1, u0, u1, vBase, e, nx, nz, look, edge) {
    const L = Math.hypot(B[0] - A[0], B[1] - A[1]), H = y1 - ya, nu = look.patches ? Math.max(1, Math.round(L / 6)) : 1, nv = look.patches ? Math.max(1, Math.round(H / 8)) : 1;
    const colAt = (iu, iv) => {
      const y = ya + H * iv / nv;
      let k = look.patches ? 1 + (hash2(look.id, edge * 31 + iu, iv) - 0.5) * 2 * look.amp : 1;
      k += look.sky * Math.min(1, y / 70) + Math.max(0, 1 - Math.abs(y - look.band) / look.bandW) * 0.35;
      const t = Math.min(1, Math.max(0, (y - ya) / 14)), c = look.tint;
      return [1 + (c[0] * k - 1) * t, 1 + (c[1] * k - 1) * t, 1 + (c[2] * k - 1) * t];
    };
    const du = u1 - u0, P = f => [A[0] + (B[0] - A[0]) * f, A[1] + (B[1] - A[1]) * f];
    for (let iu = 0; iu < nu; iu++) for (let iv = 0; iv < nv; iv++) {
      const fa = iu / nu, fb = (iu + 1) / nu, ya0 = ya + H * iv / nv, ya1 = ya + H * (iv + 1) / nv;
      const pa = P(fa), pb = P(fb), va0 = (ya0 - vBase) / (e.hm * look.sv) + look.vo / e.hm, va1 = (ya1 - vBase) / (e.hm * look.sv) + look.vo / e.hm;
      const ua = u0 + look.uo / e.wm + du * fa, ub = u0 + look.uo / e.wm + du * fb;
      b.quad([pa[0], gy + ya0, -pa[1]], [pb[0], gy + ya0, -pb[1]], [pb[0], gy + ya1, -pb[1]], [pa[0], gy + ya1, -pa[1]],
        [[ua, va0], [ub, va0], [ub, va1], [ua, va1]], [nx, 0, nz], [colAt(iu, iv), colAt(iu + 1, iv), colAt(iu + 1, iv + 1), colAt(iu, iv + 1)]);
    }
  }

  // one wall ring: footprint poly (CCW), from y0 to y1 (relative to gy), texture entry e; v origin at vBase
  function walls(poly, gy, y0, y1, e, vBase, rng, edgesOut, kit, look) {   // kit: { edges: Map, tower, kitTop } -> those edges are built by streetkit.js
    const b = bucketOf(e);
    let cum = rng() * e.wm;
    const n = poly.length;
    for (let i = 0; i < n; i++) {
      const A = poly[i], B = poly[(i + 1) % n];
      const dx = B[0] - A[0], dy = B[1] - A[1], L = Math.hypot(dx, dy);
      if (L < 0.2) continue;
      const nx = dy / L, nz = dx / L;                    // outward normal in world xz (x east, z = -y)
      const u0 = cum / e.wm, u1 = (cum + L) / e.wm; cum += L;
      let ya = y0;
      if (kit && kit.edges.has(i)) { if (!kit.tower) continue; ya = Math.max(y0, kit.kitTop); if (ya >= y1) continue; }   // kit floors stand here: stop the photo below them
      if (look) glassWall(b, A, B, gy, ya, y1, u0, u1, vBase, e, nx, nz, look, i);
      else {
        const v0 = (ya - vBase) / e.hm, v1 = (y1 - vBase) / e.hm;
        b.quad([A[0], gy + ya, -A[1]], [B[0], gy + ya, -B[1]], [B[0], gy + y1, -B[1]], [A[0], gy + y1, -A[1]],
          [[u0, v0], [u1, v0], [u1, v1], [u0, v1]], [nx, 0, nz]);
      }
      if (edgesOut) edgesOut.push({ ax: A[0], ay: A[1], bx: B[0], by: B[1], L, nx, nz });
    }
  }

  function roofCap(poly, y) {
    const sh = new T.Shape();
    poly.forEach((q, i) => i ? sh.lineTo(q[0], q[1]) : sh.moveTo(q[0], q[1]));
    const g = new T.ShapeGeometry(sh); g.rotateX(-Math.PI / 2); g.translate(0, y, 0);
    roofGeos.push(g);
  }

  D.B.forEach((b, i) => {
    let poly = b.p.map(q => [q[0], q[1]]);
    // CCW so the outward normal formula holds
    let area = 0; for (let k = 0; k < poly.length; k++) { const p = poly[k], q = poly[(k + 1) % poly.length]; area += p[0] * q[1] - q[0] * p[1]; }
    if (area < 0) poly.reverse();
    if (poly.length > 1 && poly[0][0] === poly[poly.length - 1][0] && poly[0][1] === poly[poly.length - 1][1]) poly.pop();
    const cx = poly.reduce((a, q) => a + q[0], 0) / poly.length, cy = poly.reduce((a, q) => a + q[1], 0) / poly.length;
    const gy = ground(cx, cy) - 0.4;                 // sink the base a little: slopes never show a gap
    const rng = mulberry32(Math.imul(b.id || i + 1, 2654435761));
    const kit = planKit(b.id || i + 1, poly, b.h);   // street-level kit facades inside the slice (streetkit.js)
    const h = kit ? kit.h : b.h;
    const group = h >= TALL_H ? 'tall' : h >= MID_H ? 'mid' : 'low';
    const upper = pick(group, rng()), shop = pick('shop', rng());
    if (!upper || !shop) return;
    const pod = h >= PODIUM + 2 ? PODIUM : h;
    const look = group === 'tall' ? makeLook(b.id || i + 1, rng, inSlice(cx, cy)) : null;
    const sites = [];
    walls(poly, gy, -0.4, pod, shop, 0, rng, sites, kit);
    let topPoly = poly, topY = pod;
    if (h > pod) {
      const setback = h >= 60;
      const y1 = setback ? h * 0.75 : h;
      walls(poly, gy, pod, y1, upper, pod, rng, null, kit, look);
      topY = y1;
      if (setback) {
        roofCap(poly, gy + y1);                        // ledge the setback stands on
        const sc = 0.7;
        topPoly = poly.map(q => [cx + (q[0] - cx) * sc, cy + (q[1] - cy) * sc]);
        walls(topPoly, gy, y1, h, upper, pod, rng, null, null, look);
        topY = h;
      }
    }
    roofCap(topPoly, gy + topY);
    if (inSlice(cx, cy)) addRoofDetail(topPoly, gy + topY + (kit && !kit.tower ? 0.4 : 0), b.id || i + 1);   // cornice, parapet, rooftop clutter (detail.js)
    signSites.push({ id: b.id || i, h, gy, sites, pod, rng: mulberry32((b.id || i + 7) ^ 0x51A9), poly });

    if (h >= 60) {
      // roof feature: mast + red light / plant room / glowing crown; plus glow lines on about a third of towers
      const r2 = mulberry32(b.id || i + 1); r2();
      const choice = Math.floor(r2() * 3);
      const roofY = gy + h;
      if (choice === 0) {
        const mh = 5 + r2() * 10, mast = new T.BoxGeometry(0.5, mh, 0.5);
        mast.translate(cx, roofY + mh / 2, -cy); darkFeatureGeos.push(mast); lightPos.push(cx, roofY + mh, -cy);
      } else if (choice === 1) {
        const pw = 3 + r2() * 4, ph = 1.5 + r2() * 2, pd = 2 + r2() * 3, plant = new T.BoxGeometry(pw, ph, pd);
        plant.translate(cx, roofY + ph / 2, -cy); darkFeatureGeos.push(plant);
      }
      if (choice === 2 || rng() < 0.3) {
        const col = Math.floor(rng() * 3);
        for (let k = 0; k < topPoly.length; k++) {
          const q0 = topPoly[k], q1 = topPoly[(k + 1) % topPoly.length];
          const dx = q1[0] - q0[0], dy = q1[1] - q0[1], L = Math.hypot(dx, dy) || 1;
          const seg = new T.BoxGeometry(L + 0.7, 0.6, 0.7);
          seg.rotateY(Math.atan2(dy, dx));
          seg.translate((q0[0] + q1[0]) / 2, roofY + 0.3, -(q0[1] + q1[1]) / 2);
          glowGeos[col].push(seg);
        }
      }
    }
  });

  for (const b of buckets.values()) scene.add(new T.Mesh(b.geometry(), photoMaterial(b.entry)));
  if (roofGeos.length) {   // roofs: no shadows; one mesh per 160 m cell so the camera only draws the roofs around it (they were one city-wide mesh, 27k triangles every frame)
    const cellsR = new Map();
    for (const g of roofGeos) { g.computeBoundingBox(); const c = g.boundingBox.getCenter(new T.Vector3()), k = Math.floor(c.x / 160) + ',' + Math.floor(c.z / 160); (cellsR.get(k) || cellsR.set(k, []).get(k)).push(g); }
    for (const list of cellsR.values()) { const rm = new T.Mesh(mergeGeometries(list), roofMat); rm.userData.noShadow = true; scene.add(rm); }
  }
  if (darkFeatureGeos.length) scene.add(new T.Mesh(mergeGeometries(darkFeatureGeos), darkMat));
  glowGeos.forEach((list, k) => { if (list.length) scene.add(new T.Mesh(mergeGeometries(list), GLOW[k])); });

  if (lightPos.length) {
    const lg = new T.BufferGeometry();
    lg.setAttribute('position', new T.Float32BufferAttribute(lightPos, 3));
    const lm = new T.PointsMaterial({ color: 0xff0022, size: 2.5, sizeAttenuation: true });
    scene.add(new T.Points(lg, lm));
    let t = 0;
    onTick(() => { t++; lm.size = (t % 30 < 15) ? 2.5 : 0.6; });
    registerLight(lm, 1.5);
  }

  buildKit(scene); flushRoofDetail(scene);
  addSigns(scene, signSites);
  console.log(`[buildings] ${D.B.length} buildings, photo materials: ${photoMaterialCount()}, meshes merged per texture`);
}
