// Buildings (card photo): shop-row podium (5.5 m) + photo facade above, UVs in real metres, one merged mesh per
// photo material. Heights, setbacks and roof features come from the m03 data (D.B[i].h). Roofs are plain.
// Tall = office/condo photos, middle = mid, low = old (chosen by height + seeded id). Signs: signs.js.
import * as T from '../vendor/three.module.min.js';
import { ground, D } from './world.js';
import { addFacade, flushFacades, facadeStats } from './facades.js';
import { registerLight, onTick } from './daycycle.js';
import { Bucket, mergeGeometries, mulberry32 } from './geom.js';
import { addSigns } from './signs.js';
import { planKit, buildKit, inSlice } from './streetkit.js';
import { addRoofDetail, flushRoofDetail } from './detail.js';




export function addBuildings(scene) {
  const roofGeos = [];
  const darkFeatureGeos = [];
  const glowGeos = [[], [], []];   // roof-edge glow lines: cyan, magenta, amber
  const lightPos = [];
  const signSites = [];

  const roofMat = new T.MeshStandardMaterial({ color: 0x808088, roughness: 0.95, metalness: 0 });
  onTick(st => roofMat.color.copy(st.facadeColor).multiplyScalar(1.6));
  const darkMat = new T.MeshStandardMaterial({ color: 0x2a2a30, roughness: 0.9, metalness: 0 });
  const GLOW = [0x3ef0ff, 0xff33cc, 0xffb02e].map(c => { const m = new T.MeshStandardMaterial({ color: 0x000000, emissive: c, emissiveIntensity: 0 }); registerLight(m, 2.4); return m; });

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
    // faces are built by rule from four building types (facades.js, data/building-styles.js): shop row, concrete walk-up, glass tower, condo block
    const F = addFacade({ id: b.id || i + 1, poly, gy, h, kit, tag: b.t, cx, cy });
    const sites = F.sites, pod = F.pod;
    let topPoly = F.setback ? F.setback.topPoly : poly, topY = F.topY;
    if (F.setback) roofCap(poly, gy + F.setback.y1);   // ledge the setback stands on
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

  flushFacades(scene);   // one mesh per map chunk, one shared material (far face) + a near-detail mesh switched on within ~110 m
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
  console.log(`[buildings] ${D.B.length} buildings, facade types ${JSON.stringify(facadeStats.types)}`);
}
