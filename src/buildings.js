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
    const gyC = ground(cx, cy) - 0.4;                 // sink the base a little: slopes never show a gap (the slice's street-kit fronts follow the ground bay by bay)
    const id = b.id || i + 1, rng = mulberry32(Math.imul(id, 2654435761));
    const kit = b.scene1 ? null : planKit(id, poly, b.h);   // scene1: the showpiece street's frontage is laid by scene1-dress.js (own glass, shutters, fascias)   // street-level kit facades inside the slice (streetkit.js)
    // look3 (walls.py: 'floating' 128 faces up to 5.5 m, 'sunk' 345 up to 6.4 m - a slit of sky under a tower on a hill, a buried shop front): the base is the HIGHEST ground under the footprint, so the
    // ground floor is never buried, and facades.js drops a painted-concrete plinth down to the lowest ground under each wall (same rule for every building, no street kit).
    let gMax = gyC + 0.4; for (let k = 0; k < poly.length; k++) { const q = poly[k], r = poly[(k + 1) % poly.length], m = Math.max(1, Math.ceil(Math.hypot(r[0] - q[0], r[1] - q[1]) / 3)); for (let i = 0; i < m; i++) gMax = Math.max(gMax, ground(q[0] + (r[0] - q[0]) * i / m, q[1] + (r[1] - q[1]) * i / m)); }   // every 3 m along every wall
    const gy = kit ? gyC : gMax - 0.4;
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
  // look3 (walls.py 'zfight'): two buildings whose walls lie in the same plane and overlap (a duplicate or touching footprint) draw the same depth - the wall flickers. The later building's
  // footprint is grown 20 cm (at the far wall) about its centre, so its face stands proud of the other and always wins the depth test (the street, ground and roof lines do not move visibly).
  { const planes = new Map(), PK = (nx, ny, c) => Math.round(nx * 50) + ',' + Math.round(ny * 50) + ',' + Math.round(c * 12);   // same normal (0.02), same offset (8 cm)
    let grown = 0;
    for (const d of descs) { const n = d.poly.length; let hit = false;
      for (let e = 0; e < n && !hit; e++) { const A = d.poly[e], B = d.poly[(e + 1) % n], L = Math.hypot(B[0] - A[0], B[1] - A[1]); if (L < 2) continue; const nx = (B[1] - A[1]) / L, ny = -(B[0] - A[0]) / L, c = nx * A[0] + ny * A[1], k = PK(nx, ny, c);
        const lst = planes.get(k); if (lst) { const t0 = (A[0] * -ny + A[1] * nx), t1 = (B[0] * -ny + B[1] * nx); for (const o of lst) { if (o.d === d) continue; const ov = Math.min(Math.max(t0, t1), Math.max(o.t0, o.t1)) - Math.max(Math.min(t0, t1), Math.min(o.t0, o.t1)); if (ov > 1) { hit = true; break; } } } }
      if (hit) { const r = Math.sqrt(Math.max(4, d.poly.reduce((m, q) => Math.max(m, (q[0] - d.cx) ** 2 + (q[1] - d.cy) ** 2), 0))), f = 1 + 0.2 / r; for (const q of d.poly) { q[0] = d.cx + (q[0] - d.cx) * f; q[1] = d.cy + (q[1] - d.cy) * f; } grown++; }
      for (let e = 0; e < n; e++) { const A = d.poly[e], B = d.poly[(e + 1) % n], L = Math.hypot(B[0] - A[0], B[1] - A[1]); if (L < 2) continue; const nx = (B[1] - A[1]) / L, ny = -(B[0] - A[0]) / L, k = PK(nx, ny, nx * A[0] + ny * A[1]); (planes.get(k) || planes.set(k, []).get(k)).push({ d, t0: A[0] * -ny + A[1] * nx, t1: B[0] * -ny + B[1] * nx }); } }
    if (grown) console.log('[buildings] ' + grown + ' coplanar duplicate footprint(s) grown'); }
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
  window.__loadAllTiles = loadAllTiles; window.__tileMeshes = tileMeshes; window.__tiles = tileDebug; window.__wallDesc = () => descs.map(d => ({ id: d.id, poly: d.poly, gy: d.gy, h: d.h, type: d.type, slice: d.slice, kit: !!d.kit }));   // look3: check/walls.py
  window.__btypes = () => descs.map(d => ({ id: d.id, type: d.type, x: d.cx, y: d.cy, h: d.h, gy: d.gy, slice: d.slice }));   // check scripts

  buildKit(scene);
  for (const ss of signSites) ss.tile = ss.d.tile;
  const signs = addSigns(scene, signSites);
  addFarSkyline(scene, descs, spawn, d => d.type);   // one merged mesh of the tall buildings: the city never ends in empty sky (skyline.js)
  signs.attach(loadedTileKeys); onTileChange(() => signs.refresh());
  console.log(`[buildings] ${D.B.length} buildings in ${tiles.size} tiles, ${loadedTileKeys().size} loaded at start, types ${JSON.stringify(facadeStats.types)} m31 ${JSON.stringify(facadeStats.m31)}`);
}
