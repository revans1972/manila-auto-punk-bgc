// Buildings (cards bs1, bs2): every building is described once here (footprint, height, street kit, sign sites); its faces are then built by rule from
// eight Manila types (facades.js) a tile at a time as the camera comes near (tiles.js); far away the tall ones are one merged skyline mesh (skyline.js).
// Heights, setbacks and roof features come from the m03 data (D.B[i].h). Signs: signs.js.
import * as T from '../vendor/three.module.min.js';
import { ground, D } from './world.js';
import { addFacade, facadeStats, facadeType, wallSites } from './facades.js';
import { registerTiles, loadAround, initTileStreaming, tiles, loadedTileKeys, onTileChange, tileDebug, loadAllTiles, tileMeshes } from './tiles.js';
import { registerLight, onTick } from './daycycle.js';
import { Bucket, mergeGeometries, mulberry32 } from './geom.js';
import { addSigns } from './signs.js';
import { planKit, buildKit, inSlice } from './streetkit.js';
import { addRoofDetail, flushRoofDetail } from './detail.js';
import { addFarSkyline } from './skyline.js';




export function addBuildings(scene, spawn) {
  const darkFeatureGeos = [];
  const glowGeos = [[], [], []];   // roof-edge glow lines: cyan, magenta, amber
  const lightPos = [];
  const signSites = [], descs = [];
  const darkMat = new T.MeshStandardMaterial({ color: 0x2a2a30, roughness: 0.9, metalness: 0 });
  const GLOW = [0x3ef0ff, 0xff33cc, 0xffb02e].map(c => { const m = new T.MeshStandardMaterial({ color: 0x000000, emissive: c, emissiveIntensity: 0 }); registerLight(m, 2.4); return m; });

  // ---- 1. describe every building once (cheap): footprint, height, street kit, sign sites. Nothing is built yet. ----
  D.B.forEach((b, i) => {
    let poly = b.p.map(q => [q[0], q[1]]);
    // CCW so the outward normal formula holds
    let area = 0; for (let k = 0; k < poly.length; k++) { const p = poly[k], q = poly[(k + 1) % poly.length]; area += p[0] * q[1] - q[0] * p[1]; }
    if (area < 0) poly.reverse();
    if (poly.length > 1 && poly[0][0] === poly[poly.length - 1][0] && poly[0][1] === poly[poly.length - 1][1]) poly.pop();
    const cx = poly.reduce((a, q) => a + q[0], 0) / poly.length, cy = poly.reduce((a, q) => a + q[1], 0) / poly.length;
    const gy = ground(cx, cy) - 0.4;                 // sink the base a little: slopes never show a gap
    const id = b.id || i + 1, rng = mulberry32(Math.imul(id, 2654435761));
    const kit = planKit(id, poly, b.h);   // street-level kit facades inside the slice (streetkit.js)
    const h = kit ? kit.h : b.h, slice = inSlice(cx, cy);
    const d = { id, poly, cx, cy, gy, h, kit, tag: b.t, slice, sites: wallSites(poly, kit), type: facadeType(id, poly, h, b.t) };
    descs.push(d);
    signSites.push({ id: b.id || i, h, gy, sites: d.sites, rng: mulberry32((b.id || i + 7) ^ 0x51A9), poly, tile: null, d });

    if (h >= 60) {
      // roof feature: mast + red light / plant room / glowing crown; plus glow lines on about a third of towers
      const topPoly = d.type === 'tower' ? poly.map(q => [cx + (q[0] - cx) * 0.7, cy + (q[1] - cy) * 0.7]) : poly;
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

  // ---- 2. the city in square packs: a tile builds its buildings into one vertex buffer (faces by rule from eight types: facades.js, data/building-styles.js) ----
  registerTiles(scene, descs, (d, sink) => {
    const F = addFacade({ id: d.id, poly: d.poly, gy: d.gy, h: d.h, kit: d.kit, tag: d.tag, cx: d.cx, cy: d.cy, sink, slice: d.slice });
    if (d.slice) addRoofDetail(F.setback ? F.setback.topPoly : d.poly, d.gy + F.topY + (d.kit && !d.kit.tower ? 0.4 : 0), d.id);   // cornice, parapet, rooftop clutter (detail.js)
  });
  loadAround(spawn.x, -spawn.y);   // everything near the spawn is there before the first frame; the rest streams in (tiles.js)
  flushRoofDetail(scene);
  initTileStreaming();
  window.__loadAllTiles = loadAllTiles; window.__tileMeshes = tileMeshes; window.__tiles = tileDebug; window.__btypes = () => descs.map(d => ({ id: d.id, type: d.type, x: d.cx, y: d.cy, h: d.h, gy: d.gy, slice: d.slice }));   // check scripts

  buildKit(scene);
  for (const ss of signSites) ss.tile = ss.d.tile;
  const signs = addSigns(scene, signSites);
  addFarSkyline(scene, descs, spawn, d => d.type);   // one merged mesh of the tall buildings: the city never ends in empty sky (skyline.js)
  signs.attach(loadedTileKeys); onTileChange(() => signs.refresh());
  console.log(`[buildings] ${D.B.length} buildings in ${tiles.size} tiles, ${loadedTileKeys().size} loaded at start, types ${JSON.stringify(facadeStats.types)} m31 ${JSON.stringify(facadeStats.m31)}`);
}
