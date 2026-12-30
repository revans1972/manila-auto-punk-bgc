// Street kit (card t_f6cdfefb): street-level facades built from the Blender kit pieces (game/models/kit_*.glb)
// instead of a map outline pushed up with a photo on it. Only inside the SLICE (settings.slice).
//   await preloadKit();                       once, before buildWorld
//   planKit(id, poly, h)  -> plan | null      per building, called from buildings.js while it walks the footprints
//   buildKit(scene)                           after every building has been planned
// For every footprint edge that faces a street inside the slice: whole 6 m bays along the edge (leftover centred, gaps
// filled with plain wall): shop piece (awning or canopy) + upper pieces (balcony or windows) up to 5 floors + roof piece.
// One wall colour and one awning colour per building (warm Manila palette), shop names on one shared atlas texture.
// Cheap: the slice is cut into cells; every cell is ONE mesh (one material: vertex colours + per-vertex emissive + sign atlas).
// Near the camera a cell gets the full Blender detail (baked on demand), further away a light version made from the same
// pieces' bounding boxes (walls, window panes, shop glass, awning boxes, signs) - a few hundred triangles per bay.
// Windows (about half) and shop glass light up with lightsOn(); signs glow at night. All numbers: settings.js.
import { addDrip } from './dripreg.js';
import * as T from '../vendor/three.module.min.js';
import { GLTFLoader } from '../vendor/jsm/loaders/GLTFLoader.js';
import { SETTINGS } from './settings.js';
import { SIGNS } from '../data/signs.js';
import { onTick } from './daycycle.js';
import { addAirSign } from './air.js';
import { weather } from './weather.js';
import { camera } from './camera.js';
import { mulberry32 } from './geom.js';
import { ground, roadDist } from './world.js';
import { makeShadowProxy } from './shadows.js';
import { plasterTexture, fabricTexture, loadPhotoAtlases } from './surfaces.js';
import { TEX } from './photo.js';
import { PHOTOWIN } from './photowin.js';
import { planVariant, makeShopVar, paintShopAtlas, ATLAS_H } from './shopvar.js';   // m52 shops2

const KS = SETTINGS.kit, SL = SETTINGS.slice, NEO = SETTINGS.neon;
const FILES = { awning: 'kit_shop_awning', canopy: 'kit_shop_canopy', balcony: 'kit_upper_balcony', windows: 'kit_upper_windows', roof: 'kit_roof' };
const SOLID = 0, WALL = 1, WALL2 = 2, AWN = 3, WIN = 4, GLASS = 5, SIGN = 6, GLOW = 7, SHUT = 8, AWN2 = 9, PUP = 10, PSHOP = 11;   // PUP: upper wall = photo facade, PSHOP: shop front = shop photo (card t_0ad6b800)   // SHUT: closed shop shutter (baked from shop glass), AWN2: cloth that keeps its own colour (white stripe)
const kindOf = n => n === 'wall' ? WALL : n === 'wall2' ? WALL2 : n === 'awn_a' ? AWN : n === 'window' ? WIN : n === 'shopglass' ? GLASS : n === 'sign' ? SIGN : n.startsWith('glow_') ? GLOW : n === 'awn_b' ? AWN2 : SOLID;

// m36: awning cloth rebuilt in code (the GLB cloth was a folded-paper look up close). MATERIAL: sun-faded canvas, 10 bands of 0.55 m. LIGHT: warm low morning sun from the east, so the
// folds are baked as soft light/dark across each band (vertex shade, centre lit, ribs dark) on top of the real sag geometry. CAMERA: chase cam, 3-8 m from the awning, 844x390 and 390x844.
// Shape: sloped panel from the wall, rounded corner, then a hanging valance with a smooth scalloped lower edge (one scallop per band, AW.seg segments per band = >= 8 per metre of edge),
// each band sags between its ribs. Front and back faces (the underside is seen from the street). parity 0 = the coloured bands (awn_a), 1 = the plain ones (awn_b).
function awningCloth(parity) {
  const AW = KS.awning, NS = 10, SW = 0.55, X0 = -NS * SW / 2, SEG = AW.seg, A = [3.13, -0.118], F = [2.52, -1.82], R = 7;
  const pos = [], nor = [], uv = [], shade = [], idx = [];
  const rowsAt = (x, k) => {   // [y, z, shade] for each of the R rows at local x, band k
    const u = Math.min(1, Math.max(0, (x - X0 - k * SW) / SW)), s = Math.sin(Math.PI * u), sag = AW.sag * s, lb = (Math.sqrt(s * s + 0.02) - 0.1414) / (Math.sqrt(1.02) - 0.1414), h = AW.hangMin + AW.hangDepth * Math.pow(lb, AW.scallopPow);   // round lobe from a sine, notch softened (no needle point)
    const C = [F[0] - sag, F[1] - 0.02 * s], dx = A[0] - C[0], dz = A[1] - C[1], dl = Math.hypot(dx, dz), P0 = [C[0] + dx / dl * 0.14, C[1] + dz / dl * 0.14];
    const out = [];
    const cl = 0.5 + 0.5 * Math.cos(Math.PI * 2 * u), fold = AW.foldLo + (1 - AW.foldLo) * Math.pow(1 - cl, 0.85);   // 1 mid-band, foldLo at the ribs
    for (const t of [0, 0.5]) { const y = A[0] + (C[0] - A[0]) * t - AW.belly * s * Math.sin(Math.PI * t), z = A[1] + (C[1] - A[1]) * t; out.push([y, z, fold * (0.9 + 0.1 * t)]); }
    out.push([P0[0] - AW.belly * s * 0.3, P0[1], fold]);
    out.push([C[0] * 0.25 + P0[0] * 0.25 + (C[0] - 0.02) * 0.5, C[1] * 0.25 + P0[1] * 0.25 + (C[1] - 0.01) * 0.5, fold * 0.97]);   // rounded corner
    out.push([C[0] - 0.06, C[1] - 0.015, fold * 0.93]);
    for (const f of [0.5, 1]) { const d = 0.06 + (h - 0.06) * f; out.push([C[0] - d, C[1] - 0.015 - 0.12 * d - AW.flare * s * f, fold * (0.93 - 0.14 * f)]); }
    return out;
  };
  for (let k = parity; k < NS; k += 2) {
    const tone = 0.94 + 0.12 * hash01(k * 7 + 3, parity + 1);
    for (const face of [1, -1]) {
      const b0 = pos.length / 3;
      for (let i = 0; i <= SEG; i++) {
        const x = X0 + k * SW + SW * i / SEG, r0 = rowsAt(x - 0.004, k), r1 = rowsAt(x + 0.004, k), r = rowsAt(x, k);
        for (let j = 0; j < R; j++) {
          const jm = Math.max(0, j - 1), jp = Math.min(R - 1, j + 1);
          const ax = 0.008, ay = r1[j][0] - r0[j][0], az = r1[j][1] - r0[j][1], by = r[jp][0] - r[jm][0], bz = r[jp][1] - r[jm][1];   // dP/dx x dP/drow
          const nx = ay * bz - az * by, ny = -ax * bz, nz = ax * by, nl = Math.hypot(nx, ny, nz) || 1;
          pos.push(x, r[j][0], r[j][1]); nor.push(face * nx / nl, face * ny / nl, face * nz / nl); uv.push(i / SEG, j / (R - 1));
          shade.push(face > 0 ? r[j][2] * tone : r[j][2] * tone * AW.back);
        }
      }
      for (let i = 0; i < SEG; i++) for (let j = 0; j < R - 1; j++) {
        const a = b0 + i * R + j, b = b0 + (i + 1) * R + j, c = b + 1, d = a + 1;
        if (face > 0) idx.push(a, b, c, a, c, d); else idx.push(a, c, b, a, d, c);
      }
    }
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new T.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
  g.setAttribute('shade', new T.Float32BufferAttribute(shade, 1)); g.setIndex(idx); g.computeBoundingBox(); return g;
}

const PIECE = {};   // name -> { hi, lo }   arrays: pos nor uv kind col comp idx (typed), n verts, t tris
const stats = { planned: 0, bays: 0, edges: 0, tall: 0, hiChunks: 0, loChunks: 0, hiTris: 0, loTris: 0, bakes: 0 };

// ------------------------------------------------------------------------------------------------ geometry accumulators
class Acc {
  constructor() { this.pos = []; this.nor = []; this.uv = []; this.kind = []; this.col = []; this.comp = []; this.idx = []; this.n = 0; }
  vert(p, n, uv, kind, col, comp) { this.pos.push(p[0], p[1], p[2]); this.nor.push(n[0], n[1], n[2]); this.uv.push(uv[0], uv[1]); this.kind.push(kind); this.col.push(col[0], col[1], col[2]); this.comp.push(comp); return this.n++; }
  quadXY(x0, y0, x1, y1, z, kind, col, comp) {      // faces -z (front), corners seen from the front
    const n = [0, 0, -1], a = this.vert([x0, y0, z], n, [0, 0], kind, col, comp), b = this.vert([x1, y0, z], n, [1, 0], kind, col, comp),
      c = this.vert([x1, y1, z], n, [1, 1], kind, col, comp), d = this.vert([x0, y1, z], n, [0, 1], kind, col, comp);
    this.idx.push(a, c, b, a, d, c);                 // wound so the front (-z) is the visible side
  }
  quadQ(p0, p1, p2, p3, n, kind, col, comp) {        // free quad, counter-clockwise seen from outside
    const a = this.vert(p0, n, [0, 0], kind, col, comp), b = this.vert(p1, n, [1, 0], kind, col, comp), c = this.vert(p2, n, [1, 1], kind, col, comp), d = this.vert(p3, n, [0, 1], kind, col, comp);
    this.idx.push(a, b, c, a, c, d);
  }
  box(b, kind, col) {                                // front, top, left, right faces of a bbox [x0,x1,y0,y1,z0,z1]
    const [x0, x1, y0, y1, z0, z1] = b;
    this.quadXY(x0, y0, x1, y1, z0, kind, col, 0);
    this.quadQ([x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1], [0, 1, 0], kind, col, 0);
    this.quadQ([x1, y0, z0], [x1, y0, z1], [x1, y1, z1], [x1, y1, z0], [1, 0, 0], kind, col, 0);
    this.quadQ([x0, y0, z1], [x0, y0, z0], [x0, y1, z0], [x0, y1, z1], [-1, 0, 0], kind, col, 0);
  }
  done() {
    const n = this.n;
    return { n, t: this.idx.length / 3, pos: Float32Array.from(this.pos), nor: Float32Array.from(this.nor), uv: Float32Array.from(this.uv), kind: Uint8Array.from(this.kind),
      col: Float32Array.from(this.col), comp: Int32Array.from(this.comp), idx: Uint32Array.from(this.idx) };
  }
}
const bboxOf = list => { const b = [1e9, -1e9, 1e9, -1e9, 1e9, -1e9]; for (const g of list) { const p = g.attributes.position; for (let i = 0; i < p.count; i++) { b[0] = Math.min(b[0], p.getX(i)); b[1] = Math.max(b[1], p.getX(i)); b[2] = Math.min(b[2], p.getY(i)); b[3] = Math.max(b[3], p.getY(i)); b[4] = Math.min(b[4], p.getZ(i)); b[5] = Math.max(b[5], p.getZ(i)); } } return b; };

// ------------------------------------------------------------------------------------------------ piece preparation
function components(geo) {          // connected triangle groups -> [{ bbox, tris[] }]
  const idx = geo.index.array, nv = geo.attributes.position.count, par = new Int32Array(nv).map((_, i) => i);
  const find = a => { while (par[a] !== a) { par[a] = par[par[a]]; a = par[a]; } return a; };
  for (let i = 0; i < idx.length; i += 3) { const a = find(idx[i]), b = find(idx[i + 1]), c = find(idx[i + 2]); par[b] = a; par[find(c)] = a; }
  return { root: v => find(v) };
}

/** Vertex clustering: vertices inside the same `cell`-metre box become one (position, normal, uv averaged); collapsed triangles are dropped. */
function simplify(geo, cell) {
  const P = geo.attributes.position, N = geo.attributes.normal, U = geo.attributes.uv, idx = geo.index.array, key = new Map(), map = new Int32Array(P.count);
  const pos = [], nor = [], uv = [], cnt = [];
  for (let i = 0; i < P.count; i++) {
    const k = Math.round(P.getX(i) / cell) + ',' + Math.round(P.getY(i) / cell) + ',' + Math.round(P.getZ(i) / cell);
    let c = key.get(k); if (c === undefined) { c = cnt.length; key.set(k, c); cnt.push(0); pos.push(0, 0, 0); nor.push(0, 0, 0); uv.push(0, 0); }
    map[i] = c; cnt[c]++; pos[c * 3] += P.getX(i); pos[c * 3 + 1] += P.getY(i); pos[c * 3 + 2] += P.getZ(i); nor[c * 3] += N.getX(i); nor[c * 3 + 1] += N.getY(i); nor[c * 3 + 2] += N.getZ(i); if (U) { uv[c * 2] += U.getX(i); uv[c * 2 + 1] += U.getY(i); }
  }
  for (let c = 0; c < cnt.length; c++) { pos[c * 3] /= cnt[c]; pos[c * 3 + 1] /= cnt[c]; pos[c * 3 + 2] /= cnt[c]; const l = Math.hypot(nor[c * 3], nor[c * 3 + 1], nor[c * 3 + 2]) || 1; nor[c * 3] /= l; nor[c * 3 + 1] /= l; nor[c * 3 + 2] /= l; uv[c * 2] /= cnt[c]; uv[c * 2 + 1] /= cnt[c]; }
  const out = [];
  for (let i = 0; i < idx.length; i += 3) { const a = map[idx[i]], b = map[idx[i + 1]], c = map[idx[i + 2]]; if (a !== b && b !== c && a !== c) out.push(a, b, c); }
  return { n: cnt.length, pos, nor, uv, idx: out };
}

function preparePiece(gltf, pname, opt = {}) {
  gltf.scene.updateMatrixWorld(true);
  const parts = [];                        // { name, kind, geo }
  gltf.scene.traverse(m => {
    if (!m.isMesh) return;
    const g = m.geometry.clone().applyMatrix4(m.matrixWorld); if (!g.index) { const a = new Uint32Array(g.attributes.position.count).map((_, i) => i); g.setIndex(new T.BufferAttribute(a, 1)); }
    const mat = m.material, name = mat.name;
    parts.push({ name, kind: kindOf(name), geo: g, col: (kindOf(name) === GLOW && mat.emissive.getHex() ? mat.emissive : mat.color).toArray() });
  });
  if (opt.noAwn) for (let i = parts.length - 1; i >= 0; i--) if (parts[i].name === 'awn_a' || parts[i].name === 'awn_b') parts.splice(i, 1);   // m52: tin lean-to / no awning variants
  if (opt.noSign) for (let i = parts.length - 1; i >= 0; i--) if (parts[i].name === 'sign') parts.splice(i, 1);   // m52: the shop wears a plywood board or a tarpaulin instead
  if (pname === 'awning' && !opt.noAwn) for (const p of parts) if (p.name === 'awn_a' || p.name === 'awn_b') p.geo = awningCloth(p.name === 'awn_a' ? 0 : 1);
  // m30: awnings smaller and higher. MATERIAL: striped canvas on a light frame. CAMERA: free cam 2.2 m high, 20 m away, 60 deg; chase cam. Depth squashed toward the wall to <= awnMaxDepth,
  // whole cloth lifted so its lowest edge is >= awnMinY (clear of heads, and out of the frame's top third at street camera).
  { const cl = pname === 'awning' ? parts.filter(p => p.name === 'awn_a' || p.name === 'awn_b') : [];
    if (cl.length) {
      const b = bboxOf(cl.map(p => p.geo)), wallZ = b[5], depth = wallZ - b[4], k = depth > KS.awnMaxDepth ? KS.awnMaxDepth / depth : 1, lift = Math.max(0, KS.awnMinY - b[2]);
      for (const p of cl) { const P = p.geo.attributes.position; for (let i = 0; i < P.count; i++) P.setXYZ(i, P.getX(i), P.getY(i) + lift, wallZ + (P.getZ(i) - wallZ) * k); p.geo.computeBoundingBox(); }
      if (window.__awnLog) console.log('awn', pname, depth.toFixed(2), k.toFixed(2), lift.toFixed(2));
    }
    if (pname === 'canopy') {   // the tin canopy stands 2.3 m out: squash everything that sticks out past the wall plane (z < -0.1) to the same depth limit; its slab is already above 2.8 m
      const all = parts.map(p => p.geo), b = bboxOf(all), k = Math.min(1, KS.awnMaxDepth / (-0.1 - b[4]));
      for (const g of all) { const P = g.attributes.position; for (let i = 0; i < P.count; i++) if (P.getZ(i) < -0.1) P.setZ(i, -0.1 + (P.getZ(i) + 0.1) * k); }
    } }
  // window components (each pane lights on its own): per mesh. hi = full detail, mid = without frames, trims, plants
  const accs = { hi: new Acc(), mid: new Acc(), ph: new Acc() }, drops = { hi: KS.hiDrop, mid: [...KS.hiDrop, ...KS.midDrop], ph: [...KS.hiDrop, ...KS.midDrop, ...(pname === 'windows' ? ['window', 'trim', 'frame', 'awn_a', 'awn_b'] : pname === 'balcony' ? ['window'] : [])] };   // ph: upper floors over a photo facade: no kit windows (the photo has them), only what sticks out
  const winComps = [];
  for (const p of parts) {
    const pos = p.geo.attributes.position, nor = p.geo.attributes.normal, uv = p.geo.attributes.uv, idx = p.geo.index.array;
    const comp = p.kind === WIN ? components(p.geo) : null, compId = new Map();
    const cid = [];
    for (let i = 0; i < pos.count; i++) { let c = 0; if (comp) { const r = comp.root(i); if (!compId.has(r)) compId.set(r, compId.size); c = compId.get(r); } cid.push(c); }
    for (const tier of ['hi', 'mid', 'ph']) {
      if (drops[tier].includes(p.name)) continue;
      if (tier === 'ph' && p.name === 'wall' && (pname === 'windows' || pname === 'balcony')) {   // m20: the wall slab has window openings cut in; with the panes dropped you saw straight through the building (sky, other blocks). One solid quad carries the photo instead.
        const b = bboxOf([p.geo]), a = accs.ph; a.quadXY(b[0], b[2], b[1], b[3], 0, WALL, [1, 1, 1], 0); continue;
      }
      const acc = accs[tier], base = acc.n;
      if (tier !== 'hi' && KS.midSimplify && !p.geo.attributes.shade && (p.name === 'awn_a' || p.name === 'awn_b')) {   // awning cloth: the scalloped edge is not seen from 15 m, so merge vertices closer than midSimplify metres
        const S = simplify(p.geo, KS.midSimplify), sp = S.pos, sn = S.nor, su = S.uv;
        for (let i = 0; i < S.n; i++) acc.vert([sp[i * 3], sp[i * 3 + 1], sp[i * 3 + 2]], [sn[i * 3], sn[i * 3 + 1], sn[i * 3 + 2]], [su[i * 2], su[i * 2 + 1]], p.kind, p.col, 0);
        for (const j of S.idx) acc.idx.push(j + base);
        continue;
      }
      const shd = p.geo.attributes.shade;   // m36: baked fold shading multiplies the part colour
      for (let i = 0; i < pos.count; i++) acc.vert([pos.getX(i), pos.getY(i), pos.getZ(i)], [nor.getX(i), nor.getY(i), nor.getZ(i)], uv ? [uv.getX(i), uv.getY(i)] : [0, 0], p.kind, shd ? [p.col[0] * shd.getX(i), p.col[1] * shd.getX(i), p.col[2] * shd.getX(i)] : p.col, cid[i]);
      for (let i = 0; i < idx.length; i++) acc.idx.push(idx[i] + base);
    }
    if (p.kind === WIN) winComps.push({ geo: p.geo, comp, ids: compId });
  }
  return { parts, hi: accs.hi.done(), mid: accs.mid.done(), ph: accs.ph.done(), winComps };
}

// light version: wall quad, one quad per window pane, shop glass quad, sign quad, awning box (or balcony slab)
function lightPiece(name, src, noWin) {
  const a = new Acc(), by = k => src.parts.filter(p => p.name === k);
  const W = by('wall')[0]; if (W) { const b = bboxOf([W.geo]); a.quadXY(b[0], b[2], b[1], b[3], 0, WALL, [1, 1, 1], 0); }
  const T1 = by('trim')[0]; if (T1 && name === 'roof') { const b = bboxOf([T1.geo]); a.box([b[0], b[1], b[2], b[3], b[4], 0.1], SOLID, T1.col); }
  for (const w of noWin ? [] : src.winComps) {            // one quad per pane (none over a photo facade)
    const pos = w.geo.attributes.position, idx = w.geo.index.array, boxes = new Map();
    for (let i = 0; i < pos.count; i++) { const id = w.ids.get(w.comp.root(i)); let b = boxes.get(id); if (!b) boxes.set(id, b = [1e9, -1e9, 1e9, -1e9]); b[0] = Math.min(b[0], pos.getX(i)); b[1] = Math.max(b[1], pos.getX(i)); b[2] = Math.min(b[2], pos.getY(i)); b[3] = Math.max(b[3], pos.getY(i)); }
    for (const [id, b] of boxes) a.quadXY(b[0], b[2], b[1], b[3], -0.03, WIN, by('window')[0].col, id);
  }
  const G = by('shopglass')[0]; if (G) { const b = bboxOf([G.geo]); a.quadXY(b[0], b[2], b[1], b[3], -0.03, GLASS, G.col, 0); }
  const S = by('sign')[0]; if (S) {
    const pos = S.geo.attributes.position, uv = S.geo.attributes.uv, nor = S.geo.attributes.normal, base = a.n;
    for (let i = 0; i < pos.count; i++) a.vert([pos.getX(i), pos.getY(i), pos.getZ(i)], [nor.getX(i), nor.getY(i), nor.getZ(i)], [uv.getX(i), uv.getY(i)], SIGN, [1, 1, 1], 0);
    for (const i of S.geo.index.array) a.idx.push(i + base);
  }
  const aw = by('awn_a').concat(by('awn_b')); if (aw.length && name !== 'balcony') { const b = bboxOf(aw.map(p => p.geo)); a.box(b, AWN, [1, 1, 1]); }
  const C = by('concrete')[0]; if (C && name === 'balcony') { const b = bboxOf([C.geo]); a.box(b, SOLID, C.col); }
  return a.done();
}

// projecting blade sign (sticks out at right angles from the wall) and potted plants on the pavement: built here, no Blender piece needed
const BLADE = (() => {
  const a = new Acc(), x = -2.3, y0 = 0, y1 = 0.62, z0 = -1.95, z1 = -0.45, dark = [0.07, 0.07, 0.08];
  a.quadQ([x + 0.05, y0, z1], [x + 0.05, y0, z0], [x + 0.05, y1, z0], [x + 0.05, y1, z1], [1, 0, 0], SIGN, [1, 1, 1], 0);
  a.quadQ([x - 0.05, y0, z0], [x - 0.05, y0, z1], [x - 0.05, y1, z1], [x - 0.05, y1, z0], [-1, 0, 0], SIGN, [1, 1, 1], 0);
  a.box([x - 0.05, x + 0.05, y1 - 0.02, y1 + 0.02, z0, z1], SOLID, dark);   // frame top
  a.box([x - 0.03, x + 0.03, y1 + 0.02, y1 + 0.07, z0 + 0.1, 0], SOLID, dark);   // bracket arm
  const p = a.done(); return { hi: p, mid: p, ph: p, lo: p, lop: p };
})();
const POTS = (() => {
  const a = new Acc(), pot = [0.45, 0.2, 0.12], leaf = [[0.1, 0.32, 0.1], [0.14, 0.4, 0.12]];
  [[-2.15, -0.55, 0.52], [1.9, -0.5, 0.62]].forEach(([cx, cz, h], q) => {
    const S = 8, r0 = 0.2, r1 = 0.27, v0 = a.n;           // pot: tapered 8-sided prism
    for (let i = 0; i < S; i++) { const t = i / S * Math.PI * 2, c = Math.cos(t), s = Math.sin(t); a.vert([cx + c * r0, 0, cz + s * r0], [c, 0.2, s], [0, 0], SOLID, pot, 0); a.vert([cx + c * r1, 0.36, cz + s * r1], [c, 0.2, s], [0, 1], SOLID, pot, 0); }
    for (let i = 0; i < S; i++) { const j = (i + 1) % S, A = v0 + i * 2, B = v0 + j * 2; a.idx.push(A, B, A + 1, B, B + 1, A + 1); }
    const cy = 0.36 + h * 0.45, R = h * 0.5, rows = 4, seg = 8, b0 = a.n;   // foliage: a squashed ball
    for (let r = 0; r <= rows; r++) for (let i = 0; i < seg; i++) { const ph = r / rows * Math.PI, t = i / seg * Math.PI * 2, nx = Math.sin(ph) * Math.cos(t), ny = Math.cos(ph), nz = Math.sin(ph) * Math.sin(t); a.vert([cx + nx * R, cy + ny * R * 0.8, cz + nz * R], [nx, ny, nz], [0, 0], SOLID, leaf[(r + i + q) % 2], 0); }
    for (let r = 0; r < rows; r++) for (let i = 0; i < seg; i++) { const j = (i + 1) % seg, A = b0 + r * seg + i, B = b0 + r * seg + j, C = A + seg, D = B + seg; a.idx.push(A, C, B, B, C, D); }
  });
  const p = a.done(); return { hi: p, mid: p, ph: p, lo: p, lop: p };
})();
const SKIRT = (() => { const a = new Acc(); a.quadXY(-3, -0.95, 3, 0.08, 0, WALL2, [1, 1, 1], 0); const p = a.done(); return { hi: p, mid: p, ph: p, lo: p, lop: p }; })();

// ------------------------------------------------------------------------------------------------ photo-aligned relief
// Balconies, air-cons and window hoods are put where the PHOTO has its windows: PHOTOWIN (game/src/photowin.js, measured from the pictures by check/measure_tex.py)
// gives the window columns (fractions of the tile width) and the window-centre phase inside a floor. The shader maps the wall left to right as seen from the street
// (u = U0 - x for a bay at local x), mirrored every second tile, so the same arithmetic gives the window positions here.
const srgb = c => new T.Color().setRGB(c[0] / 255, c[1] / 255, c[2] / 255, T.SRGBColorSpace).toArray();
function boxD(a, [x0, x1, y0, y1, z0, z1], col) {          // box with an underside, faces -z (front), up, down, left, right
  a.box([x0, x1, y0, y1, z0, z1], SOLID, col);
  a.quadQ([x0, y0, z0], [x0, y0, z1], [x1, y0, z1], [x1, y0, z0], [0, -1, 0], SOLID, col, 0);
}
function decoPiece(it, ph, floor, tint) {
  const wm = ph.wm, hm = ph.hm, tf = Math.floor(floor * 3.2 / hm), odd = (tf & 1) === 1, fb0 = 1 - ph.phase, fb = odd ? 1 - fb0 : fb0;   // window centre, fraction of a floor above its floor line
  const U0 = -it.c * it.x + it.s * it.z + it.uo, yc = fb * KS.floorHeight, hs = hash01(it.seed, 77);
  const full = new Acc(), slabs = new Acc(), conc = tint.map(v => v * 0.82), dark = [0.1, 0.1, 0.11], grey = [0.5, 0.52, 0.53].map((v, i) => v * 0.5 + tint[i] * 0.5), hood = tint.map(v => v * 0.6);
  let any = false;
  const nmin = Math.floor((U0 - 2.5) / wm / 2) - 1, nmax = Math.ceil((U0 + 2.5) / wm / 2) + 1;
  for (const fc of ph.cols) for (let n = nmin; n <= nmax; n++) for (const sg of [1, -1]) {
    const u = (sg * fc + 2 * n) * wm, x = U0 - u; if (Math.abs(x) > 2.45) continue;
    const r = hash01(it.seed + Math.round(x * 10), 91 + floor);
    const SD = SETTINGS.detail;
    if (hash01(it.seed + Math.round(x * 10), 133 + floor) < SD.sill.share) {   // sill under the window + a small lintel, so the window reads as set into the wall
      const sw = SD.sill.width / 2, sy = yc - SD.sill.drop;
      boxD(full, [x - sw, x + sw, sy, sy + SD.sill.thick, -SD.sill.depth, 0], conc); boxD(full, [x - sw + 0.1, x + sw - 0.1, yc + 0.74, yc + 0.8, -0.05, 0], conc); any = true;
    }
    if (r > KS.decoShare) continue; any = true;
    const k = r / KS.decoShare, hw = 0.55;
    if (k < 0.3) {          // balcony: slab, front parapet, top rail on two end posts
      const y0 = yc - 1.05, w = 0.95, d = 0.85;
      boxD(full, [x - w, x + w, y0, y0 + 0.12, -d, 0], conc); boxD(slabs, [x - w, x + w, y0, y0 + 0.12, -d, 0], conc);
      boxD(full, [x - w, x + w, y0 + 0.12, y0 + 0.55, -d, -d + 0.07], conc);
      boxD(full, [x - w, x - w + 0.07, y0 + 0.12, y0 + 1.0, -d, -d + 0.07], dark); boxD(full, [x + w - 0.07, x + w, y0 + 0.12, y0 + 1.0, -d, -d + 0.07], dark); boxD(full, [x - w, x + w, y0 + 0.95, y0 + 1.0, -d, -d + 0.07], dark);
      boxD(full, [x - w, x - w + 0.06, y0 + 0.12, y0 + 0.55, -d, 0], conc); boxD(full, [x + w - 0.06, x + w, y0 + 0.12, y0 + 0.55, -d, 0], conc);
    } else if (k < 0.65 && hash01(it.seed + Math.round(x * 10), 201) < SETTINGS.detail.acVariants.split) {   // big split unit: wide cream box, slatted face, drip pipe down the wall
      const y0 = yc - 0.55, w = 0.62 + hs * 0.2, cream = [0.82, 0.8, 0.74];
      boxD(full, [x - w, x + w, y0, y0 + 0.36, -0.22, 0], cream); for (let sl = 0; sl < 3; sl++) full.quadXY(x - w + 0.05, y0 + 0.07 + sl * 0.09, x + w - 0.05, y0 + 0.11 + sl * 0.09, -0.225, SOLID, dark, 0);
      boxD(full, [x + w - 0.1, x + w - 0.04, y0 - 0.9, y0, -0.05, 0], grey); boxD(slabs, [x - w, x + w, y0, y0 + 0.36, -0.22, 0], cream);
    } else if (k < 0.65) {  // window air-con: box under the sill with a darker grille (two stacked on some windows)
      const y0 = yc - 0.95, w = 0.38 + hs * 0.08, two = hash01(it.seed + Math.round(x * 10), 202) < SETTINGS.detail.acVariants.stacked;
      for (let st = 0; st < (two ? 2 : 1); st++) { const yy = y0 - st * 0.58 - (two ? 0.12 : 0); boxD(full, [x - w, x + w, yy, yy + 0.5, -0.42, 0], st ? tint.map(v => v * 0.9 + 0.1) : grey); full.quadXY(x - w + 0.06, yy + 0.08, x + w - 0.06, yy + 0.42, -0.425, SOLID, dark, 0); }
      boxD(slabs, [x - w, x + w, y0, y0 + 0.5, -0.42, 0], grey);
    } else {                // hood over the window: sloping shade
      const y0 = yc + 0.62, w = 0.75;
      full.quadQ([x - w, y0 + 0.28, 0], [x + w, y0 + 0.28, 0], [x + w, y0, -0.55], [x - w, y0, -0.55], [0, 0.6, -0.8], SOLID, hood, 0);
      full.quadQ([x - w, y0, -0.55], [x + w, y0, -0.55], [x + w, y0 + 0.28, 0], [x - w, y0 + 0.28, 0], [0, -0.6, 0.8], SOLID, hood, 0);
      full.quadQ([x - w, y0, -0.55], [x - w, y0 + 0.28, 0], [x - w, y0, 0], [x - w, y0, 0], [-1, 0, 0], SOLID, hood, 0);
    }
  }
  if (hash01(it.seed, 301) < SETTINGS.detail.pipes.share) { const px = (hash01(it.seed, 302) < 0.5 ? -1 : 1) * 2.88, pr = SETTINGS.detail.pipes.radius; boxD(full, [px - pr, px + pr, 0, KS.floorHeight, -pr * 2, 0], grey); any = true; }
  if (!any) return null;
  const F = full.done(), S = slabs.done(); return { hi: F, mid: F, ph: F, lo: S, lop: S };
}
let decoN = 0;

let preloaded = null, ATLAS = null, shopPiece = null;
// m28: the tall condo photos (condo2/3/8 = 11-13 px per metre at real size) were the blurry far-left wall on the spawn street; every upper photo must hold >= 35 px/m
// (old1-3, mid1/4 = 35-76). The slots keep their positions so the random building -> photo draw (and every other wall) is unchanged; the three condo slots wear sharp tiles.
const UPPER = ['old3', 'mid1', 'mid4', 'old1', 'old2', 'old3', 'mid1', 'mid4'], SHOPS = ['shop1', 'shop3', 'shop5'];   // photo facades used on the slice (game/tex)
export async function preloadKit() {
  if (preloaded) return preloaded;
  const loader = new GLTFLoader();
  ATLAS = loadPhotoAtlases(UPPER, SHOPS);
  preloaded = Promise.all(Object.entries(FILES).map(async ([k, f]) => {
    const g = await loader.loadAsync('models/' + f + '.glb');
    for (const [suf, opt] of k === 'awning' ? [['', {}], ['_n', { noAwn: true }], ['_s', { noSign: true }], ['_n_s', { noAwn: true, noSign: true }]] : k === 'canopy' ? [['', {}], ['_s', { noSign: true }]] : [['', {}]]) {   // m52: the awning piece also comes without cloth and/or without its neon board
      const src = preparePiece(g, k, opt);
      PIECE[k + suf] = { hi: src.hi, mid: src.mid, ph: src.ph, lo: lightPiece(k, src), lop: lightPiece(k, src, true), parts: src.parts.map(p => [p.name, p.geo.index.count / 3]) };
    }
  })).then(async () => { ATLAS = await ATLAS; PIECE.skirt = SKIRT; shopPiece = makeShopVar(Acc, { SOLID, WALL2, SHUT, GLOW }); PIECE.blade = BLADE; PIECE.pots = POTS; });
  return preloaded;
}

// ------------------------------------------------------------------------------------------------ sign atlas
const SIGN_W = 1024, SIGN_H = ATLAS_H, WIDE = { w: 512, h: 64, cols: 2, rows: 24 }, ROOFC = { w: 256, h: 100, cols: 4, rows: 5, y0: 1536 };
const NAMES = SIGNS.filter(s => s.kind === 'board').map(s => s.text);
const mixWhite = (hex, k) => { const n = parseInt(hex.slice(1), 16), c = [n >> 16 & 255, n >> 8 & 255, n & 255].map(v => Math.round(v + (255 - v) * k)); return `rgb(${c})`; };
const wideK = i => i * 5 + Math.floor(i / 7), roofK = i => i * 3 + 1;   // which tube colour a cell of the atlas got
const neonLin = k => new T.Color(NEO.colours[k % NEO.colours.length]).toArray();
function signAtlas() {
  const c = document.createElement('canvas'); c.width = SIGN_W; c.height = SIGN_H; const g = c.getContext('2d');
  g.fillStyle = '#222'; g.fillRect(0, 0, SIGN_W, SIGN_H);
  const cell = (x, y, w, h, text, k) => {   // m21: dark panel, glowing tube border, tube lettering with a white-hot core
    const col = NEO.colours[k % NEO.colours.length], hot = mixWhite(col, NEO.coreMix), bw = Math.max(2, h * NEO.tube * 0.5);
    g.fillStyle = NEO.panel; g.fillRect(x, y, w, h);
    g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip();
    g.lineJoin = 'round'; g.strokeStyle = col; g.lineWidth = bw; g.shadowColor = col; g.shadowBlur = h * NEO.glow * 0.5;
    g.strokeRect(x + h * NEO.border + bw, y + h * NEO.border + bw, w - 2 * (h * NEO.border + bw), h - 2 * (h * NEO.border + bw));
    g.shadowBlur = 0; g.strokeStyle = hot; g.lineWidth = bw * 0.35; g.strokeRect(x + h * NEO.border + bw, y + h * NEO.border + bw, w - 2 * (h * NEO.border + bw), h - 2 * (h * NEO.border + bw));
    g.textAlign = 'center'; g.textBaseline = 'middle'; const fs = Math.round(h * NEO.letter); g.font = `900 ${fs}px "Arial Black", Impact, sans-serif`;
    const tw = Math.min(w - h * 0.5, g.measureText(text).width), tx = x + w / 2, ty = y + h / 2 + h * 0.03;
    g.lineJoin = 'round'; g.strokeStyle = col; g.lineWidth = h * NEO.tube; g.shadowColor = col; g.shadowBlur = h * NEO.glow;   // tube: coloured body with halo
    g.strokeText(text, tx, ty, tw); g.shadowBlur = 0; g.fillStyle = hot; g.fillText(text, tx, ty, tw);   // white-hot core
    g.restore();
  };
  for (let i = 0; i < WIDE.cols * WIDE.rows; i++) cell((i % WIDE.cols) * WIDE.w, Math.floor(i / WIDE.cols) * WIDE.h, WIDE.w, WIDE.h, NAMES[i % NAMES.length], i * 5 + Math.floor(i / 7));
  for (let i = 0; i < ROOFC.cols * ROOFC.rows; i++) cell((i % ROOFC.cols) * ROOFC.w, ROOFC.y0 + Math.floor(i / ROOFC.cols) * ROOFC.h, ROOFC.w, ROOFC.h, NAMES[(i * 3 + 7) % NAMES.length], i * 3 + 1);
  paintShopAtlas(g);   // m52: plywood boards, tarpaulins, glazed tile below the neon cells
  const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 8; t.flipY = false; t.generateMipmaps = true; t.minFilter = T.LinearMipmapLinearFilter; return t;
}
const wideUV = i => { i %= WIDE.cols * WIDE.rows; const x = (i % WIDE.cols) * WIDE.w, y = Math.floor(i / WIDE.cols) * WIDE.h; return [(x + 1) / SIGN_W, (y + 1) / SIGN_H, (x + WIDE.w - 1) / SIGN_W, (y + WIDE.h - 1) / SIGN_H]; };
const roofUV = i => { i %= ROOFC.cols * ROOFC.rows; const x = (i % ROOFC.cols) * ROOFC.w, y = ROOFC.y0 + Math.floor(i / ROOFC.cols) * ROOFC.h; return [(x + 1) / SIGN_W, (y + 1) / SIGN_H, (x + ROOFC.w - 1) / SIGN_W, (y + ROOFC.h - 1) / SIGN_H]; };
const SIGN_UV = [...Array(WIDE.cols * WIDE.rows).keys()].map(wideUV), ROOF_UV = [...Array(ROOFC.cols * ROOFC.rows).keys()].map(roofUV);

// ------------------------------------------------------------------------------------------------ planning
const aoBays = [];                       // contact-shadow strip along every shop bay
const bayPts = [];                       // map position of every planned bay (trees keep clear of shop fronts)
const cells = new Map();                 // chunk key -> { items: [], fills: [], cx, cz, ... }
const sliceC = () => ({ x: SL.spawn.x + Math.cos(SL.spawn.a) * SL.ahead, y: SL.spawn.y + Math.sin(SL.spawn.a) * SL.ahead });
export const inSlice = (x, y) => { const c = sliceC(); return Math.hypot(x - c.x, y - c.y) <= SL.radius; };
/** the street kit (photo walls + modelled shop fronts / balconies) is planned over a wider ring than the slice itself: every road the player can reach in the first minutes (Rod 29 Dec). The light tiers (far cells) keep it cheap. */
export const inKit = (x, y) => { const c = sliceC(); return Math.hypot(x - c.x, y - c.y) <= (SL.kitRadius || SL.radius); };
const lin = hex => new T.Color(hex).toArray();
const hash01 = (a, b) => { let h = Math.imul(a ^ 0x9E3779B9, 2654435761) ^ Math.imul(b + 0x7F4A7C15, 1597334677); h ^= h >>> 15; h = Math.imul(h, 2246822519); h ^= h >>> 13; return (h >>> 0) / 4294967296; };
// m29: lit shop fronts. MATERIAL: glass + painted-metal shop fronts; LIGHT: interior lamps seen through the glass at night. A shop picks one of 8 interior lights
// from a seeded hash of its bay (so it never changes between visits): 0-2 warm tungsten (~2700 K), 3 warm white, 4-5 cooler fluorescent, 6-7 neon accent (magenta / cyan).
// Same colour drives the window emission (shader) and the soft glow on the pavement in front (contact mesh). CAMERA: landscape 844x390 spawn view, 21:30.
const SHOP_PAL = SETTINGS.shopLight.palette, SL_ = SETTINGS.shopLight;
const shopPal = h => h < 0.5 ? Math.floor(h / 0.5 * 3) : h < 0.75 ? 3 : h < 0.9 ? 4 + (h < 0.825 ? 0 : 1) : 6 + (h < 0.95 ? 0 : 1);
const chunkOf = (x, z) => { const k = KS.chunk, i = Math.floor(x / k), j = Math.floor(z / k), key = i * 100003 + j; let c = cells.get(key); if (!c) cells.set(key, c = { key, items: [], fills: [], cx: (i + 0.5) * k, cz: (j + 0.5) * k }); return c; };

const SCEN = {};   // piece name -> { x, y, z, nx, nz, w }: centre, outward normal and width of its sign quad (piece space)
function signCentre(name) {
  if (SCEN[name]) return SCEN[name];
  const P = PIECE[name].hi; let sx = 0, sy = 0, sz = 0, nx = 0, nz = 0, n = 0, x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
  for (let i = 0; i < P.n; i++) if (P.kind[i] === SIGN) { const x = P.pos[i * 3], z = P.pos[i * 3 + 2]; sx += x; sy += P.pos[i * 3 + 1]; sz += z; nx += P.nor[i * 3]; nz += P.nor[i * 3 + 2]; n++; x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
  const l = Math.hypot(nx, nz) || 1;
  return SCEN[name] = n ? { x: sx / n, y: sy / n, z: sz / n, nx: nx / l, nz: nz / l, w: Math.max(x1 - x0, z1 - z0) } : { x: 0, y: 3.2, z: -0.5, nx: 0, nz: -1, w: 4 };
}
/** a sign in the world: where its light is, its colour, how wide it is */
function neonAt(name, it, k) {
  const L = signCentre(name), o = NEO.haloLift, lx = L.x + L.nx * o, lz = L.z + L.nz * o;
  return { col: neonLin(k), x: it.x + it.c * lx + it.s * lz, y: it.y + L.y, z: it.z - it.s * lx + it.c * lz, w: Math.max(1.5, L.w) };
}
const halo = nb => addAirSign(nb.x, nb.y, nb.z, nb.col, nb.w * NEO.haloSize * NEO.haloGain / SETTINGS.air.signSprite);
/** Called once per building. poly: CCW footprint [[x,y]...] (map metres), h: real height. Returns null when no edge gets kit pieces. */
export function planKit(id, poly, h) {
  if (!PIECE.awning) return null;
  const n = poly.length, edges = new Map(); let any = false;
  const floors = h > KS.towerFrom ? KS.maxFloors : Math.max(0, Math.min(KS.maxFloors, Math.round((h - KS.groundHeight) / KS.floorHeight)));
  const tower = h > KS.towerFrom, kitTop = KS.groundHeight + floors * KS.floorHeight;
  const rng = mulberry32(Math.imul(id | 0 || 1, 2246822519) ^ 0xC0FFEE);
  const wallC = lin(KS.walls[Math.floor(rng() * KS.walls.length)]), awnC = lin(KS.awnings[Math.floor(rng() * KS.awnings.length)]);
  const seed = (id | 0) * 31 + 7, upI = Math.floor(rng() * UPPER.length), PW = PHOTOWIN[UPPER[upI]], tint = srgb(PW.avg).map(v => v * KS.trimTint), shI = Math.floor(rng() * SHOPS.length), uOff = rng() * 40;   // which photo this building wears, and where along it the wall starts
  for (let i = 0; i < n; i++) {
    const A = poly[i], B = poly[(i + 1) % n], dx = B[0] - A[0], dy = B[1] - A[1], L = Math.hypot(dx, dy);
    if (L < KS.minEdge) continue;
    const mx = (A[0] + B[0]) / 2, my = (A[1] + B[1]) / 2, nx = dy / L, ny = -dx / L;     // outward normal in map space
    if (!inKit(mx, my)) continue;
    const d0 = roadDist(mx, my, true); if (d0 > KS.roadGap || roadDist(mx + nx * 4, my + ny * 4, true) >= d0) continue;
    const nb = Math.floor(L / KS.bayWidth + 0.02); if (nb < 1) continue;
    const ux = dx / L, uy = dy / L, off0 = (L - nb * KS.bayWidth) / 2, th = Math.atan2(-nx, ny), cs = Math.cos(th), sn = Math.sin(th);
    for (let k = 0; k < nb; k++) {
      const t = off0 + KS.bayWidth * (k + 0.5), px = A[0] + ux * t, py = A[1] + uy * t, gy = ground(px, py) - 0.05, wx = px, wz = -py;
      const ch = chunkOf(wx, wz), bs = seed * 131 + i * 17 + k;
      let bayNeon = null, shopIt = null;   // m21: the shop sign of this bay lights the wall and awning around it
      const add = (piece, y, extra) => { const it = { piece, x: wx, y, z: wz, c: cs, s: sn, gy, tint, up: upI, sh: shI, uo: uOff, wall: wallC, awn: awnC, seed: bs * 13 + Math.round(y * 10), neon: bayNeon, ...extra }; ch.items.push(it); return it; };
      const flick = u => hash01(bs, u) < NEO.flickerShare ? hash01(bs, u + 40) : 0;   // 0 = steady, else a flicker phase
      add('skirt', gy, { floor: -1 });
      { void rng();   // (the old awning / canopy coin: still drawn so every later pick of this building is unchanged)
        const si = Math.floor(rng() * SIGN_UV.length), V = planVariant(bs, hash01), pn = V.piece;
        const it = add(pn, gy, { floor: -1, sign: si, shop: hash01(bs, 1) < KS.litShops, pal: V.pal >= 0 ? V.pal : shopPal(hash01(bs, 22)), flick: flick(9) }); shopIt = it;
        { const L = signCentre(pn), lx = L.nx * 1.15, lz = L.nz * 1.15; if (V.awn === 'canvas' || V.awn === 'canopy') addDrip(it.x + it.c * lx + it.s * lz, gy + KS.awnMinY + 0.1, it.z - it.s * lx + it.c * lz, gy); else if (V.awn === 'tin') addDrip(it.x + it.s * -1.5, gy + 2.7, it.z + it.c * -1.5, gy); }   // rain2: rain drips off the outer edge of the awning / canopy / tin lean-to
        if (V.neon) { bayNeon = neonAt(pn, it, wideK(si)); halo(bayNeon); }
        for (const key of V.items) add(shopPiece(key, PIECE), gy, { floor: -1 }); }   // m52: fascia, piers, lean-to, plywood / tarp sign, shutter, tiles, goods, hanging board
      if (hash01(bs, 5) < KS.bladeShare) { const ri = Math.floor(hash01(bs, 6) * ROOF_UV.length), it = add('blade', gy + KS.bladeHeight, { floor: -1, sign: ri, roofSign: true, flick: flick(10), neon: null }); halo(neonAt('blade', it, roofK(ri))); }
      if (hash01(bs, 7) < KS.potShare) add('pots', gy, { floor: -1 });
      aoBays.push([wx, gy, wz, cs, sn, shopIt.shop ? shopIt.pal : -1]);
      for (let f = 0; f < floors; f++) {
        const yy = gy + KS.groundHeight + f * KS.floorHeight; add('windows', yy, { floor: f });
        const dp = decoPiece({ c: cs, s: sn, x: wx, z: wz, uo: uOff, seed: bs * 13 + Math.round(yy * 10) }, PW, f, tint);
        if (dp) { const key = 'deco' + (decoN++); PIECE[key] = dp; add(key, yy, { floor: f, tint }); }
      }
      if (!tower) { const ri = Math.floor(rng() * ROOF_UV.length), it = add('roof', gy + kitTop, { floor: 99, sign: ri, roofSign: true, flick: flick(11), neon: null }); halo(neonAt('roof', it, roofK(ri))); }
      bayPts.push([px, py]); stats.bays++;
    }
    // plain wall on the leftover at both ends of the edge (and the little gap pieces never leave a hole)
    const fillH = kitTop + (tower ? 0 : 0.9);
    for (const [s0, s1] of [[0, off0], [L - off0, L]]) if (s1 - s0 > 0.05) {
      const ax = A[0] + ux * s0, ay = A[1] + uy * s0, bx = A[0] + ux * s1, by = A[1] + uy * s1, g0 = ground((ax + bx) / 2, (ay + by) / 2) - 0.05;
      chunkOf((ax + bx) / 2, -(ay + by) / 2).fills.push({ ax, ay, bx, by, y0: g0 - 0.95, y1: g0 + fillH, wall: wallC, nx, ny, up: upI, uo: uOff });
    }
    edges.set(i, nb); stats.edges++; any = true;
  }
  if (!any) return null;
  stats.planned++; if (tower) stats.tall++;
  return { edges, kitTop, tower, h: tower ? h : kitTop };
}

// ------------------------------------------------------------------------------------------------ material
const NT_U = { value: 0 };
let MAT = null, UK = { value: new T.Vector2(0, 0.2) }, UTONE = { value: new T.Vector3(1, 1, 1) };
const SURF = SETTINGS.surface, NT = SETTINGS.night;
// Wall surface: plaster tone + stains + rain streaks + dirt at the base, drawn from a small tiling texture sampled by WORLD position
// (so every bay matches its neighbours), corrugated roll-down shutters, woven awning cloth, and a little bump on the plaster.
function kitMaterial(tex) {
  const plaster = plasterTexture(), fabric = fabricTexture();
  const m = new T.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, map: tex, roughness: KS.roughness, metalness: 0, bumpMap: plaster, bumpScale: SURF.bump });
  const wh = n => { const e = TEX.find(t => t.name === n); return e ? new T.Vector2(e.wm, e.hm) : new T.Vector2(12, 9.6); };
  const U = { uNT: NT_U, tUp: { value: ATLAS.upDay }, tUpL: { value: ATLAS.upLight }, tSh: { value: ATLAS.shDay }, tShL: { value: ATLAS.shLight }, uUpWH: { value: [...Array(12).keys()].map(i => wh(UPPER[i % UPPER.length])) }, uShWH: { value: SHOPS.map(wh) }, uPh: { value: new T.Vector4(SURF.photoGain, SURF.photoLight, KS.groundHeight, 3.2 / KS.floorHeight) }, uKit: UK, uTone: UTONE, uNG: { value: new T.Vector4(NT.glowLo, NT.glowHi, NT.glowGain, 0) }, uShopCol: { value: SHOP_PAL.map(c => new T.Vector3(...c)) }, uShopK: { value: new T.Vector4(SL_.gain, SL_.maskLo, SL_.maskHi, SL_.flickerDip) }, uShopTop: { value: new T.Vector2(...SL_.topFade) }, uShopCap: { value: SL_.cap }, tPlaster: { value: plaster }, tFabric: { value: fabric }, uSurf: { value: new T.Vector4(SURF.plasterScale, SURF.stain, SURF.streak, SURF.baseDirt) }, uSurf2: { value: new T.Vector4(SURF.baseHeight, SURF.weaveScale, SURF.shutterPitch, SURF.grain) } };
  const bump = T.ShaderChunk.bumpmap_pars_fragment.replaceAll('vBumpMapUv', 'kitUV()').replaceAll('texture2D( bumpMap, ', 'kitBump( ').replace('vec2 dHdxy_fwd()', 'vec4 kitBump( vec2 p ) { return vec4( texture2D( bumpMap, p ).a * kitMask() ); } vec2 dHdxy_fwd()');
  m.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 aEmit; attribute vec2 aG; attribute vec3 aP; varying vec4 vEmit; varying vec3 vKW, vKN, vKP; varying vec2 vKG;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvEmit = aEmit; vKG = aG; vKP = aP; vKW = ( modelMatrix * vec4( position, 1.0 ) ).xyz; vKN = normalize( mat3( modelMatrix ) * normal );');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
      varying vec4 vEmit; varying vec3 vKW, vKN, vKP; varying vec2 vKG; uniform vec2 uKit;
      #define SHOPFL ${SL_.flickerShare.toFixed(2)}
      uniform float uNT; float neonW( float w ) { if ( w < 1.5 ) return w; float ph = w - 2.0, ft = floor( uNT * ${NEO.flickerRate.toFixed(1)} + ph * 7.0 ), h = fract( sin( ft * 12.9898 + ph * 78.233 ) * 43758.5453 ); return h > 0.7 ? ${NEO.flickerDip.toFixed(2)} : 1.0; } uniform vec3 uTone; uniform sampler2D tUp, tUpL, tSh, tShL; uniform vec2 uUpWH[12], uShWH[3]; uniform vec4 uPh; vec3 phE = vec3( 0.0 ); uniform vec3 uShopCol[8]; uniform vec4 uShopK; uniform vec2 uShopTop; uniform float uShopCap; vec3 shG = vec3( 0.0 );
      uniform vec4 uNG; vec3 phGlow( vec3 e ) { float l = dot( e, vec3( 0.299, 0.587, 0.114 ) ); return e * smoothstep( uNG.x, uNG.y, l ) * uNG.z; }   // light map as a soft mask: only the bright window patches glow
      uniform sampler2D tPlaster, tFabric; uniform vec4 uSurf, uSurf2;
      // photo facade: wall coordinates in metres -> one cell of the atlas, mirrored so there are no seams; the light atlas lights the real windows at night
      vec3 photoAlbedo( float kk ) {
        vec3 n = normalize( vKN ); bool shop = kk > 10.5; int ci = int( shop ? vKP.y + 0.5 : vKP.x + 0.5 );
        vec2 wh = shop ? uShWH[ci] : uUpWH[ci];
        vec2 tg = normalize( vec2( n.z, -n.x ) + 1e-5 );   // along the wall, left to right as seen from the street: the picture is never mirrored
        vec2 uvw = vec2( dot( vKW.xz, tg ) + vKP.z, shop ? vKG.y : ( vKG.y - uPh.z ) * uPh.w ) / wh;
        vec2 m = clamp( abs( mod( uvw + 1.0, 2.0 ) - 1.0 ), 0.004, 0.996 );
        vec4 rc = shop ? vec4( 0.0, ( 2.0 - float( ci ) ) * 0.33333, 1.0, 0.33333 ) : vec4( mod( float( ci ), 4.0 ) * 0.25, ( 2.0 - floor( float( ci ) / 4.0 ) ) * 0.33333, 0.25, 0.33333 );   // textures are flipY: canvas row 0 is the TOP third of v
        vec2 uv = rc.xy + m * rc.zw, dx = dFdx( uvw ) * rc.zw, dy = dFdy( uvw ) * rc.zw; vec3 c;
        if ( shop ) { c = textureGrad( tSh, uv, dx, dy ).rgb; phE = textureGrad( tShL, uv, dx, dy ).rgb; } else { c = textureGrad( tUp, uv, dx, dy ).rgb; phE = textureGrad( tUpL, uv, dx, dy ).rgb; }
        // m29: shop interior light: only where the light map has window glass (R of the lamp colour x interior brightness from the day photo), shop colour from the seeded palette index carried in the kind value
        if ( shop && uKit.x > 0.01 ) {
          float pi = floor( ( kk - 11.0 ) * 10.0 + 0.5 );
          if ( pi < 7.5 ) {
            // fix2: the light atlas is posterised (3 levels), so it is read at full resolution AND through a 3-texel mip (linear filtering), mixed, then run through a smooth step:
            // a soft gradient that is strongest at the glazing. The warm interior colour is modulated by the DAY PHOTO itself (shelves, counters, people stay visible) and the
            // result is rolled off exponentially to uShopCap (< 1 = under the bloom threshold), so no shop area is ever flat yellow or white.
            vec3 phB = textureGrad( tShL, uv, dx * 3.0, dy * 3.0 ).rgb;
            float lm = mix( dot( phB, vec3( 0.299, 0.587, 0.114 ) ), dot( phE, vec3( 0.299, 0.587, 0.114 ) ), 0.35 ), band = ( 1.0 - smoothstep( uShopTop.x, uShopTop.y, vKG.y ) ) * smoothstep( 0.05, 0.3, vKG.y ), win = max( smoothstep( uShopK.y, uShopK.z, lm ), 0.16 ) * band;   // 0.16: the rest of the shop front (frames, doors, dark panes) still catches a faint warm wash, so no black holes
            vec2 bc = floor( vKW.xz / 6.0 ); float bh = fract( sin( dot( bc, vec2( 12.9898, 78.233 ) ) ) * 43758.5453 );
            float fl = ( pi > 3.5 && bh < SHOPFL ) ? ( fract( sin( floor( uNT * 9.0 + bh * 40.0 ) * 12.9898 + bh * 78.233 ) * 43758.5453 ) > 0.72 ? uShopK.w : 1.0 ) : 1.0;   // a few fluorescent / neon shops stutter slightly
            float dl = dot( c, vec3( 0.299, 0.587, 0.114 ) );
            vec3 hue = mix( vec3( 1.0 ), clamp( c / ( dl + 0.04 ), 0.4, 1.8 ), 0.3 );   // a little of the photo's own colours (wood, red menus, green plants) in the lamp light
            vec3 raw = uShopCol[int( pi )] * hue * win * ( 0.28 + 1.25 * pow( clamp( dl * 1.5, 0.0, 1.0 ), 0.8 ) ) * uShopK.x * fl;
            float rm = max( raw.r, max( raw.g, raw.b ) );
            shG = rm > 1e-4 ? raw * ( uShopCap * ( 1.0 - exp( -rm / uShopCap ) ) / rm ) : raw;
          }
        }
        // fix1: a photo is never shown bigger than its real size in metres (the uvw above is metres / photo metres, mirrored when the wall is longer);
        // close up (under ~12 m) the photo runs out of pixels, so fine render grain from the plaster texture (painted render) is mixed in to keep it crisp at 2 m
        float dN = length( cameraPosition - vKW ), dMix = smoothstep( 12.0, 2.0, dN );
        vec2 gp = vKW.xz * 1.7 + vKW.y * 2.3; float g1 = texture2D( tPlaster, gp * 0.9 ).g, g2 = texture2D( tPlaster, gp * 3.1 + 0.4 ).r;
        c *= 1.0 + dMix * ( ( g1 - 0.5 ) * 0.42 + ( g2 - 0.5 ) * 0.34 );
        return c;
      }
      vec2 kitUV() { vec3 n = normalize( vKN ); return abs( n.y ) > 0.7 ? vKW.xz * uSurf.x : ( abs( n.x ) > abs( n.z ) ? vKW.zy : vKW.xy ) * uSurf.x; }
      float kitMask() { float k = vKG.x; return step( 0.5, k ) * step( k, 2.5 ); }`)
      .replace('#include <bumpmap_pars_fragment>', bump)
      .replace('#include <map_fragment>', `vec4 kitTex = texture2D( map, vMapUv );
        diffuseColor.rgb *= mix( vec3( 1.0 ), kitTex.rgb, vEmit.w < -0.5 ? 1.0 : min( vEmit.w, 1.0 ) );   // m52: w < -0.5 = painted atlas cell (plywood, tarp, tile): full albedo, no sign glow
        float kK = vKG.x, kH = vKG.y;
        float kWall = step( 0.5, kK ) * step( kK, 2.5 ), kAwn = step( 2.5, kK ) * step( kK, 3.5 ) + step( 8.5, kK ) * step( kK, 9.5 ), kPh = step( 9.5, kK ), kShut = step( 7.5, kK ) * step( kK, 8.5 ), kSolid = 1.0 - step( 0.5, kK );
        diffuseColor.rgb = mix( diffuseColor.rgb, uTone, step( 9.5, kK ) );   // photo walls keep the photo's own brightness; only a light time-of-day tint (the paint palette would darken them to a third)
        vec2 pu = kitUV(); vec4 pl = texture2D( tPlaster, pu ), pl2 = texture2D( tPlaster, pu * 3.7 + 0.31 );
        float dirt = ( 1.0 - smoothstep( 0.0, uSurf2.x, kH ) ) * ( 0.55 + 0.9 * pl2.g ) * uSurf.w;   // damp and splash at the foot of every wall
        float stain = pl.g * uSurf.y, streak = pl.b * smoothstep( 1.2, 3.5, kH ) * uSurf.z;
        vec3 mulW = vec3( 0.4 + pl.r * 1.2 ) * mix( vec3( 1.0 ), vec3( 0.66, 0.6, 0.54 ), clamp( stain, 0.0, 1.0 ) ) * mix( vec3( 1.0 ), vec3( 0.7, 0.7, 0.72 ), clamp( streak, 0.0, 1.0 ) );
        vec3 dirtC = mix( vec3( 1.0 ), vec3( 0.42, 0.38, 0.34 ), clamp( dirt, 0.0, 0.85 ) );
        vec3 mulA = vec3( 0.7 + 0.6 * texture2D( tFabric, pu * uSurf2.y ).r );
        float cr = 0.5 + 0.5 * sin( kH * uSurf2.z ), rustK = clamp( pl.g * 1.4 + pl2.g * 0.6, 0.0, 1.0 );
        vec3 mulS = vec3( 0.55 + 0.7 * cr ) * mix( vec3( 1.0 ), vec3( 0.9, 0.62, 0.45 ), clamp( rustK * 0.5 + ( 1.0 - smoothstep( 0.0, 0.22, vMapUv.y ) ) * ( 0.45 + 0.4 * pl2.g ), 0.0, 0.95 ) );   // m52: rust gathers at the bottom edge of every shutter
        vec3 mulO = vec3( 1.0 - uSurf2.w + pl2.a * uSurf2.w * 2.0 ) * mix( vec3( 1.0 ), vec3( 0.75 ), pl.g * 0.5 );
        vec3 phC = kPh > 0.5 ? photoAlbedo( kK ) * uPh.x : vec3( 1.0 );
        vec3 mulP = phC * mix( vec3( 1.0 ), vec3( 0.9, 0.88, 0.86 ), clamp( stain * 0.25, 0.0, 1.0 ) ) * mix( vec3( 1.0 ), vec3( 0.9 ), streak * 0.4 );
        diffuseColor.rgb *= ( kPh * mulP + kWall * mulW + kAwn * mulA + kShut * mulS + kSolid * mulO + ( 1.0 - kWall - kAwn - kShut - kSolid - kPh ) ) * mix( vec3( 1.0 ), dirtC, 1.0 - step( 3.5, kK ) * step( kK, 7.5 ) );`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        float kWin = step( 3.5, kK ) * step( kK, 5.5 );
        roughnessFactor = clamp( roughnessFactor + kWall * ( pl2.a - 0.5 ) * 0.25 - kShut * 0.3 + kAwn * 0.1 - kWin * 0.6, 0.12, 1.0 );`)
      .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
        metalnessFactor = mix( metalnessFactor, 0.5, kWin );   // window glass picks up sky / room reflections from the environment map`)
      .replace('#include <emissivemap_fragment>', 'vec3 emK = vEmit.rgb * uKit.x + kitTex.rgb * ( vEmit.w < -0.5 ? max( -vEmit.w - 1.0, 0.0 ) * uKit.x : neonW( vEmit.w ) * uKit.y ) + phGlow( phE ) * uKit.x * uKit.x * uPh.y * ( kK > 10.5 ? 0.0 : 1.0 ); float emM = max( emK.r, max( emK.g, emK.b ) ); emK *= min( 1.0, 1.15 / ( 0.35 + emM ) ) * mix( vec3( 1.0 ), vec3( 1.0, 0.9, 0.76 ), smoothstep( 0.7, 1.6, emM ) ); totalEmissiveRadiance += emK + shG * uKit.x;   /* m29: shop interior light added after the roll-off, so it keeps its colour. m24: lit shop glass rolls off at about 1.15 and warms toward amber, so the interior photo still reads instead of a flat white panel */');
  };
  onTick(st => {
    const lum = st.facadeColor.r * 0.3 + st.facadeColor.g * 0.5 + st.facadeColor.b * 0.2;
    m.color.setRGB(lum, lum, lum).lerp(st.facadeColor, KS.tintShare).multiplyScalar(KS.dayGain);   // palette tint, but the wall colours stay warm
    { const c = m.color, mean = (c.r + c.g + c.b) / 3 || 1e-3, k = Math.min(KS.photoDay, mean / KS.photoRef * KS.photoDay); UTONE.value.set(1 + (c.r / mean - 1) * KS.photoTint, 1 + (c.g / mean - 1) * KS.photoTint, 1 + (c.b / mean - 1) * KS.photoTint).multiplyScalar(Math.max(k, NT.photoFloor * st.lights)); const nb = st.lights; UTONE.value.x *= 1 + (NT.photoTint[0] - 1) * nb; UTONE.value.y *= 1 + (NT.photoTint[1] - 1) * nb; UTONE.value.z *= 1 + (NT.photoTint[2] - 1) * nb; }   // photo walls: brightness follows the time of day (same curve the paint palette used), colour only lightly tinted
    NT_U.value = performance.now() / 1000; UK.value.set(st.lights, KS.signDay + (KS.signNight - KS.signDay) * st.lights);
    m.roughness = KS.roughness - 0.3 * weather.wet;
  });
  return m;
}

// contact shadow + (m29) light spill: one mesh, one draw call, the same quad per shop bay. Shadow = dark strip at the wall foot (as before); at night a lit shop also throws a
// soft warm glow on the pavement in front of it (fake: no real lights). Premultiplied blend: out = glow + dst * (1 - shadow), so one pass does both.
// MATERIAL: pavement / asphalt. LIGHT: the shop's own interior colour (SHOP_PAL), strongest at the glass, fading over spillDepth metres and out at the bay ends.
function buildContact(scene) {
  if (!aoBays.length) return;
  const n = aoBays.length, N2 = n * 2, pos = new Float32Array(N2 * 4 * 3), att = new Float32Array(N2 * 4 * 4), idx = new Uint32Array(N2 * 6), W = SURF.contactWidth, D = SL_.spillDepth, DA = KS.awnMaxDepth + 0.5;
  aoBays.forEach(([x, gy, z, c, s, pal], b) => {
    for (let k = 0; k < 2; k++) {   // k 0 = wall-foot strip + night glow, k 1 = m30: soft shadow of the awning on the pavement (baked gradient decal, multiply: no real light)
      const bb = b * 2 + k, DD = k ? DA : D, pts = [[-3, 0], [3, 0], [3, -DD], [-3, -DD]];   // local x, local z (front = -z)
      pts.forEach(([lx, lz], i) => { const v = bb * 4 + i; pos[v * 3] = x + c * lx + s * lz; pos[v * 3 + 1] = gy + 0.1 + k * 0.01; pos[v * 3 + 2] = z - s * lx + c * lz; att[v * 4] = lx / 3; att[v * 4 + 1] = -lz; att[v * 4 + 2] = k ? -1 : pal; att[v * 4 + 3] = k; });
      idx.set([bb * 4, bb * 4 + 2, bb * 4 + 1, bb * 4, bb * 4 + 3, bb * 4 + 2], bb * 6);
    }
  });
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(pos, 3)); g.setAttribute('aS', new T.BufferAttribute(att, 4)); g.setIndex(new T.BufferAttribute(idx, 1));
  const mat = new T.ShaderMaterial({
    transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -5, blending: T.CustomBlending, blendSrc: T.OneFactor, blendDst: T.OneMinusSrcAlphaFactor, blendSrcAlpha: T.OneFactor, blendDstAlpha: T.OneMinusSrcAlphaFactor,
    uniforms: { uLit: UK, uCol: { value: SHOP_PAL.map(c => new T.Vector3(...c)) }, uPar: { value: new T.Vector4(W, SURF.contactAlpha, SL_.spillGain, D) }, uFade: { value: new T.Vector2(SL_.spillFadeFrom, SL_.spillFadeTo) } },
    vertexShader: 'attribute vec4 aS; varying vec4 vS; varying vec3 vW; void main() { vS = aS; vec4 w = modelMatrix * vec4( position, 1.0 ); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: `uniform vec2 uLit, uFade; uniform vec3 uCol[8]; uniform vec4 uPar; varying vec4 vS; varying vec3 vW;
      void main() {
        float d = vS.y, shadow = uPar.y * clamp( 1.0 - d / uPar.x, 0.0, 1.0 );
        if ( vS.w > 0.5 ) shadow = 0.34 * ( 1.0 - smoothstep( 0.62, 1.0, abs( vS.x ) ) ) * smoothstep( 0.0, 0.35, d ) * ( 1.0 - smoothstep( 0.6, 1.9, d ) );   // m30 awning shadow: soft all round, darkest just out from the wall
        vec3 glow = vec3( 0.0 );
        if ( vS.z > -0.5 && uLit.x > 0.01 ) {
          float fall = 1.0 - smoothstep( 0.0, uPar.w, d ), side = 1.0 - smoothstep( 0.35, 1.0, abs( vS.x ) );
          float far = 1.0 - smoothstep( uFade.x, uFade.y, distance( vW, cameraPosition ) );
          glow = uCol[int( vS.z + 0.5 )] * fall * fall * side * far * uPar.z * uLit.x;
        }
        gl_FragColor = vec4( glow, shadow );
      }`
  });
  const mesh = new T.Mesh(g, mat); mesh.userData.noShadow = true; mesh.frustumCulled = false; mesh.renderOrder = 2; scene.add(mesh);
}

// ------------------------------------------------------------------------------------------------ baking one chunk
const LIT_W = lin(KS.litWindowColour), LIT_S = lin(KS.litShopColour);
const tierOf = (mode, it) => it.floor >= 0 && it.floor < 99 ? (mode === 'far' ? 'lop' : 'ph') : mode === 'far' ? 'lo' : mode === 'mid' ? 'mid' : (it.floor < KS.hiFloors ? 'hi' : 'mid');   // near: full detail on the lowest floors only
function bake(ch, mode) {
  let nv = 0, nt = 0;
  for (const it of ch.items) { const p = PIECE[it.piece][tierOf(mode, it)]; nv += p.n; nt += p.t; }
  nv += ch.fills.length * 4; nt += ch.fills.length * 2;
  const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), uv = new Float32Array(nv * 2), col = new Float32Array(nv * 3), em = new Float32Array(nv * 4), gk = new Float32Array(nv * 2), ap = new Float32Array(nv * 3), idx = new Uint32Array(nt * 3);
  let v = 0, ti = 0;
  for (const it of ch.items) {
    const P = PIECE[it.piece][tierOf(mode, it)], c = it.c, s = it.s, sg = it.sign !== undefined ? (it.roofSign ? ROOF_UV[it.sign] : SIGN_UV[it.sign]) : null;
    for (let i = 0; i < P.n; i++, v++) {
      const x = P.pos[i * 3], y = P.pos[i * 3 + 1], z = P.pos[i * 3 + 2];
      pos[v * 3] = it.x + c * x + s * z; pos[v * 3 + 1] = it.y + y; pos[v * 3 + 2] = it.z - s * x + c * z;
      const nx = P.nor[i * 3], ny = P.nor[i * 3 + 1], nz = P.nor[i * 3 + 2]; nor[v * 3] = c * nx + s * nz; nor[v * 3 + 1] = ny; nor[v * 3 + 2] = -s * nx + c * nz;
      let u0 = P.uv[i * 2], u1 = P.uv[i * 2 + 1]; const k = P.kind[i], sc = P.col.subarray(i * 3, i * 3 + 3);
      let r = sc[0], g = sc[1], b = sc[2], er = 0, eg = 0, eb = 0, ew = 0, kc = k;
      if (k === SOLID && it.tint && it.piece.charCodeAt(0) !== 100) { const lm = r * 0.3 + g * 0.5 + b * 0.2; if (lm > 0.12) { const tl = it.tint[0] * 0.3 + it.tint[1] * 0.5 + it.tint[2] * 0.2 || 1, q = lm / tl * 0.6; r = r * 0.4 + it.tint[0] * q; g = g * 0.4 + it.tint[1] * q; b = b * 0.4 + it.tint[2] * q; } }   // trim takes the photo's colour
      if (k === WALL) { r = g = b = 1; kc = it.floor === -1 ? PSHOP + (it.shop ? it.pal : 9) / 10 : PUP; }   // m29: PSHOP + palette/10 (9 = unlit)   // photo facade: the picture carries the colour
      else if (k === WALL2) { r = it.wall[0] * 0.6; g = it.wall[1] * 0.6; b = it.wall[2] * 0.6; }
      else if (k === AWN) { const sh = sc[0], fl = it.awn[0] * 0.3 + it.awn[1] * 0.5 + it.awn[2] * 0.2, fd = KS.awning.fade; r = (it.awn[0] + (fl - it.awn[0]) * fd) * sh; g = (it.awn[1] + (fl - it.awn[1]) * fd) * sh; b = (it.awn[2] + (fl - it.awn[2]) * fd) * sh; }   // m36: sun-faded canvas, fold shade in sc
      else if (k === WIN) {
        if (hash01(it.seed, P.comp[i] + 11) < KS.litWindows) { r = LIT_W[0] * 0.4; g = LIT_W[1] * 0.4; b = LIT_W[2] * 0.4; er = LIT_W[0] * KS.windowNight; eg = LIT_W[1] * KS.windowNight; eb = LIT_W[2] * KS.windowNight; }
        else { r *= KS.darkWindow; g *= KS.darkWindow; b *= KS.darkWindow; }
      } else if (k === GLASS) {
        if (it.shop) { r = g = b = 1; kc = PSHOP + it.pal / 10; }   // shop photo (its own lit windows at night)
        else { kc = SHUT; const q = 0.55 + hash01(it.seed, 3) * 0.5; r = 0.16 * q; g = 0.2 * q; b = 0.19 * q; }   // closed shop: roll-down shutter
      } else if (k === SOLID && P.comp[i] <= -100) { ew = -1 - (-P.comp[i] - 100) / 100;   // m52: atlas-painted boards / tarps / tiles: albedo from the atlas, faint lamp wash (lit share in comp)
      } else if (k === GLOW) { er = r * KS.glowNight; eg = g * KS.glowNight; eb = b * KS.glowNight; }
      else if (k === SIGN) { r = g = b = 1; ew = it.flick ? 2 + it.flick : 1; if (sg) { u0 = sg[0] + u0 * (sg[2] - sg[0]); u1 = sg[1] + u1 * (sg[3] - sg[1]); } }
      if (it.neon && k !== SIGN) {   // m21: coloured light from the sign falls on the wall, awning and glass near it
        const wx = pos[v * 3] - it.neon.x, wy = pos[v * 3 + 1] - it.neon.y, wz = pos[v * 3 + 2] - it.neon.z, f = 1 - Math.hypot(wx, wy, wz) / NEO.spillRadius;
        if (f > 0) { const q = f * f * NEO.spillGain; er += it.neon.col[0] * q; eg += it.neon.col[1] * q; eb += it.neon.col[2] * q; }
      }
      gk[v * 2] = kc; gk[v * 2 + 1] = it.y - it.gy + P.pos[i * 3 + 1]; ap[v * 3] = it.up; ap[v * 3 + 1] = it.sh; ap[v * 3 + 2] = it.uo; uv[v * 2] = u0; uv[v * 2 + 1] = u1; col[v * 3] = r; col[v * 3 + 1] = g; col[v * 3 + 2] = b; em[v * 4] = er; em[v * 4 + 1] = eg; em[v * 4 + 2] = eb; em[v * 4 + 3] = ew;
    }
    const base = v - P.n; for (let i = 0; i < P.idx.length; i++) idx[ti * 3 + i] = P.idx[i] + base; ti += P.t;
  }
  for (const f of ch.fills) {                     // plain wall on the leftover
    const base = v, n = [f.nx, 0, -f.ny];
    for (const [x, y, z, uu, vv] of [[f.ax, f.y0, -f.ay, 0, 0], [f.bx, f.y0, -f.by, 1, 0], [f.bx, f.y1, -f.by, 1, 1], [f.ax, f.y1, -f.ay, 0, 1]]) {
      pos[v * 3] = x; pos[v * 3 + 1] = y; pos[v * 3 + 2] = z; nor[v * 3] = n[0]; nor[v * 3 + 1] = 0; nor[v * 3 + 2] = n[2];
      gk[v * 2] = PUP; ap[v * 3] = f.up; ap[v * 3 + 2] = f.uo; gk[v * 2 + 1] = y - (f.y0 + 0.95); uv[v * 2] = uu; uv[v * 2 + 1] = vv; col[v * 3] = 1; col[v * 3 + 1] = 1; col[v * 3 + 2] = 1; v++;
    }
    // winding: counter-clockwise seen from outside; (B-A) x up = (-ez, 0, ex) is the quad's front
    const ex = f.bx - f.ax, ez = -(f.by - f.ay);
    const nxq = -ez * 1, nzq = ex * 1;                                  // (ex,0,ez) x (0,1,0) = (-ez, 0, ex)
    if (nxq * n[0] + nzq * n[2] >= 0) { idx.set([base, base + 1, base + 2, base, base + 2, base + 3], ti * 3); } else { idx.set([base, base + 2, base + 1, base, base + 3, base + 2], ti * 3); }
    ti += 2;
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.BufferAttribute(pos, 3)); g.setAttribute('normal', new T.BufferAttribute(nor, 3)); g.setAttribute('uv', new T.BufferAttribute(uv, 2));
  g.setAttribute('color', new T.BufferAttribute(col, 3)); g.setAttribute('aEmit', new T.BufferAttribute(em, 4)); g.setAttribute('aG', new T.BufferAttribute(gk, 2)); g.setAttribute('aP', new T.BufferAttribute(ap, 3)); g.setIndex(new T.BufferAttribute(idx, 1));
  g.computeBoundingSphere(); stats.bakes++;
  return g;
}

// ------------------------------------------------------------------------------------------------ scene
const chunks = [];
export function buildKit(scene) {
  if (!cells.size) return;
  MAT = kitMaterial(signAtlas()); buildContact(scene);
  for (const ch of cells.values()) {
    ch.geo = { far: bake(ch, 'far') }; ch.mode = 'far';
    ch.mesh = new T.Mesh(ch.geo.far, MAT); ch.mesh.name = 'kit'; ch.mesh.userData.kit = true; scene.add(ch.mesh);
    ch.proxy = makeShadowProxy(ch.geo.far); scene.add(ch.proxy);   // sun shadows: the light version of the cell
    stats.loTris += ch.geo.far.index.count / 3; chunks.push(ch);
  }
  let frame = 0;
  onTick(() => {
    if ((frame++ & 1) !== 0) return;
    const cam = camera.position, land = innerWidth > innerHeight * 1.1, rs = land ? KS.landScale : 1, rh = land ? KS.landHiScale : 1; let baked = 0; const tri = { near: 0, mid: 0, far: 0 }, num = { near: 0, mid: 0, far: 0 };
    for (const ch of chunks) {
      const bs = ch.geo.far.boundingSphere, d = Math.hypot(cam.x - bs.center.x, cam.z - bs.center.z) - bs.radius, m = ch.mode, h = 5;   // h: hysteresis, metres
      let want = d < KS.hiRadius * rh + (m === 'near' ? h : 0) ? 'near' : d < KS.midRadius * rs + (m !== 'far' ? h : 0) ? 'mid' : 'far';
      if (want === 'near' && Math.hypot(cam.x - bs.center.x, cam.z - bs.center.z) > (land ? KS.landNearR : KS.nearR)) want = 'mid';   // sideways view: the full-detail tier would blow the triangle budget
      if (want !== m && (want === 'far' || baked < KS.bakesPerTick)) {
        if (want !== 'far') { ch.geo[want] = ch.geo[want] || (baked++, bake(ch, want)); }
        ch.mesh.geometry = ch.geo[want];
        for (const k of ['near', 'mid']) if (k !== want && ch.geo[k]) { ch.geo[k].dispose(); ch.geo[k] = null; }
        ch.mode = want;
      }
      ch.mesh.visible = !(land && ch.mode === 'far' && d > KS.farCutLand);   // sideways: the wide view sees far more cells, so the light version stops at farCutLand
      const g = ch.mesh.geometry; tri[ch.mode] += g.index.count / 3; num[ch.mode]++;
    }
    stats.cells = num; stats.tris = tri;
  });
  window.__kit = { stats, chunks, cells, KS, mat: MAT, PIECE, UPPER, SHOPS, TEX };
  console.log(`[streetkit] ${stats.planned} buildings (${stats.tall} towers), ${stats.edges} edges, ${stats.bays} bays in ${chunks.length} cells, light version ${stats.loTris} tris`);
}

/** Distance in metres from a map point to the nearest kit shop bay (99 when none is near). */
export function kitFrontDist(x, y) { let d = 99; for (const q of bayPts) { const e = Math.hypot(q[0] - x, q[1] - y); if (e < d) d = e; } return d; }
