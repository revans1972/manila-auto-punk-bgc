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
import * as T from '../vendor/three.module.min.js';
import { GLTFLoader } from '../vendor/jsm/loaders/GLTFLoader.js';
import { SETTINGS } from './settings.js';
import { SIGNS } from '../data/signs.js';
import { onTick } from './daycycle.js';
import { weather } from './weather.js';
import { camera } from './camera.js';
import { mulberry32 } from './geom.js';
import { ground, roadDist } from './world.js';

const KS = SETTINGS.kit, SL = SETTINGS.slice;
const FILES = { awning: 'kit_shop_awning', canopy: 'kit_shop_canopy', balcony: 'kit_upper_balcony', windows: 'kit_upper_windows', roof: 'kit_roof' };
const SOLID = 0, WALL = 1, WALL2 = 2, AWN = 3, WIN = 4, GLASS = 5, SIGN = 6, GLOW = 7;
const kindOf = n => n === 'wall' ? WALL : n === 'wall2' ? WALL2 : n === 'awn_a' ? AWN : n === 'window' ? WIN : n === 'shopglass' ? GLASS : n === 'sign' ? SIGN : n.startsWith('glow_') ? GLOW : SOLID;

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

function preparePiece(gltf) {
  gltf.scene.updateMatrixWorld(true);
  const parts = [];                        // { name, kind, geo }
  gltf.scene.traverse(m => {
    if (!m.isMesh) return;
    const g = m.geometry.clone().applyMatrix4(m.matrixWorld); if (!g.index) { const a = new Uint32Array(g.attributes.position.count).map((_, i) => i); g.setIndex(new T.BufferAttribute(a, 1)); }
    const mat = m.material, name = mat.name;
    parts.push({ name, kind: kindOf(name), geo: g, col: (kindOf(name) === GLOW && mat.emissive.getHex() ? mat.emissive : mat.color).toArray() });
  });
  // window components (each pane lights on its own): per mesh. hi = full detail, mid = without frames, trims, plants
  const accs = { hi: new Acc(), mid: new Acc() }, drops = { hi: KS.hiDrop, mid: [...KS.hiDrop, ...KS.midDrop] };
  const winComps = [];
  for (const p of parts) {
    const pos = p.geo.attributes.position, nor = p.geo.attributes.normal, uv = p.geo.attributes.uv, idx = p.geo.index.array;
    const comp = p.kind === WIN ? components(p.geo) : null, compId = new Map();
    const cid = [];
    for (let i = 0; i < pos.count; i++) { let c = 0; if (comp) { const r = comp.root(i); if (!compId.has(r)) compId.set(r, compId.size); c = compId.get(r); } cid.push(c); }
    for (const tier of ['hi', 'mid']) {
      if (drops[tier].includes(p.name)) continue;
      const acc = accs[tier], base = acc.n;
      for (let i = 0; i < pos.count; i++) acc.vert([pos.getX(i), pos.getY(i), pos.getZ(i)], [nor.getX(i), nor.getY(i), nor.getZ(i)], uv ? [uv.getX(i), uv.getY(i)] : [0, 0], p.kind, p.col, cid[i]);
      for (let i = 0; i < idx.length; i++) acc.idx.push(idx[i] + base);
    }
    if (p.kind === WIN) winComps.push({ geo: p.geo, comp, ids: compId });
  }
  return { parts, hi: accs.hi.done(), mid: accs.mid.done(), winComps };
}

// light version: wall quad, one quad per window pane, shop glass quad, sign quad, awning box (or balcony slab)
function lightPiece(name, src) {
  const a = new Acc(), by = k => src.parts.filter(p => p.name === k);
  const W = by('wall')[0]; if (W) { const b = bboxOf([W.geo]); a.quadXY(b[0], b[2], b[1], b[3], 0, WALL, [1, 1, 1], 0); }
  const T1 = by('trim')[0]; if (T1 && name === 'roof') { const b = bboxOf([T1.geo]); a.box([b[0], b[1], b[2], b[3], b[4], 0.1], SOLID, T1.col); }
  for (const w of src.winComps) {            // one quad per pane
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

const SKIRT = (() => { const a = new Acc(); a.quadXY(-3, -0.95, 3, 0.08, 0, WALL2, [1, 1, 1], 0); const p = a.done(); return { hi: p, mid: p, lo: p }; })();

let preloaded = null;
export async function preloadKit() {
  if (preloaded) return preloaded;
  const loader = new GLTFLoader();
  preloaded = Promise.all(Object.entries(FILES).map(async ([k, f]) => {
    const g = await loader.loadAsync('models/' + f + '.glb'), src = preparePiece(g);
    PIECE[k] = { hi: src.hi, mid: src.mid, lo: lightPiece(k, src) };
  })).then(() => { PIECE.skirt = SKIRT; });
  return preloaded;
}

// ------------------------------------------------------------------------------------------------ sign atlas
const SIGN_W = 1024, SIGN_H = 2048, WIDE = { w: 512, h: 64, cols: 2, rows: 24 }, ROOFC = { w: 256, h: 100, cols: 4, rows: 5, y0: 1536 };
const NAMES = SIGNS.filter(s => s.kind === 'board').map(s => s.text);
function signAtlas() {
  const c = document.createElement('canvas'); c.width = SIGN_W; c.height = SIGN_H; const g = c.getContext('2d');
  g.fillStyle = '#222'; g.fillRect(0, 0, SIGN_W, SIGN_H);
  const cell = (x, y, w, h, text, k) => {
    const [bg, fg] = KS.signColours[k % KS.signColours.length];
    g.fillStyle = bg; g.fillRect(x, y, w, h); g.strokeStyle = fg; g.lineWidth = Math.max(2, h * 0.06); g.strokeRect(x + g.lineWidth, y + g.lineWidth, w - 2 * g.lineWidth, h - 2 * g.lineWidth);
    g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = `900 ${Math.round(h * 0.62)}px Impact, "Arial Black", sans-serif`;
    g.fillText(text, x + w / 2, y + h / 2 + h * 0.04, w - 24);
  };
  for (let i = 0; i < WIDE.cols * WIDE.rows; i++) cell((i % WIDE.cols) * WIDE.w, Math.floor(i / WIDE.cols) * WIDE.h, WIDE.w, WIDE.h, NAMES[i % NAMES.length], i * 5 + Math.floor(i / 7));
  for (let i = 0; i < ROOFC.cols * ROOFC.rows; i++) cell((i % ROOFC.cols) * ROOFC.w, ROOFC.y0 + Math.floor(i / ROOFC.cols) * ROOFC.h, ROOFC.w, ROOFC.h, NAMES[(i * 3 + 7) % NAMES.length], i * 3 + 1);
  const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 8; t.flipY = false; t.generateMipmaps = true; t.minFilter = T.LinearMipmapLinearFilter; return t;
}
const wideUV = i => { i %= WIDE.cols * WIDE.rows; const x = (i % WIDE.cols) * WIDE.w, y = Math.floor(i / WIDE.cols) * WIDE.h; return [(x + 1) / SIGN_W, (y + 1) / SIGN_H, (x + WIDE.w - 1) / SIGN_W, (y + WIDE.h - 1) / SIGN_H]; };
const roofUV = i => { i %= ROOFC.cols * ROOFC.rows; const x = (i % ROOFC.cols) * ROOFC.w, y = ROOFC.y0 + Math.floor(i / ROOFC.cols) * ROOFC.h; return [(x + 1) / SIGN_W, (y + 1) / SIGN_H, (x + ROOFC.w - 1) / SIGN_W, (y + ROOFC.h - 1) / SIGN_H]; };
const SIGN_UV = [...Array(WIDE.cols * WIDE.rows).keys()].map(wideUV), ROOF_UV = [...Array(ROOFC.cols * ROOFC.rows).keys()].map(roofUV);

// ------------------------------------------------------------------------------------------------ planning
const bayPts = [];                       // map position of every planned bay (trees keep clear of shop fronts)
const cells = new Map();                 // chunk key -> { items: [], fills: [], cx, cz, ... }
const sliceC = () => ({ x: SL.spawn.x + Math.cos(SL.spawn.a) * SL.ahead, y: SL.spawn.y + Math.sin(SL.spawn.a) * SL.ahead });
export const inSlice = (x, y) => { const c = sliceC(); return Math.hypot(x - c.x, y - c.y) <= SL.radius; };
const lin = hex => new T.Color(hex).toArray();
const hash01 = (a, b) => { let h = Math.imul(a ^ 0x9E3779B9, 2654435761) ^ Math.imul(b + 0x7F4A7C15, 1597334677); h ^= h >>> 15; h = Math.imul(h, 2246822519); h ^= h >>> 13; return (h >>> 0) / 4294967296; };
const chunkOf = (x, z) => { const k = KS.chunk, i = Math.floor(x / k), j = Math.floor(z / k), key = i * 100003 + j; let c = cells.get(key); if (!c) cells.set(key, c = { key, items: [], fills: [], cx: (i + 0.5) * k, cz: (j + 0.5) * k }); return c; };

/** Called once per building. poly: CCW footprint [[x,y]...] (map metres), h: real height. Returns null when no edge gets kit pieces. */
export function planKit(id, poly, h) {
  if (!PIECE.awning) return null;
  const n = poly.length, edges = new Map(); let any = false;
  const floors = h > KS.towerFrom ? KS.maxFloors : Math.max(0, Math.min(KS.maxFloors, Math.round((h - KS.groundHeight) / KS.floorHeight)));
  const tower = h > KS.towerFrom, kitTop = KS.groundHeight + floors * KS.floorHeight;
  const rng = mulberry32(Math.imul(id | 0 || 1, 2246822519) ^ 0xC0FFEE);
  const wallC = lin(KS.walls[Math.floor(rng() * KS.walls.length)]), awnC = lin(KS.awnings[Math.floor(rng() * KS.awnings.length)]);
  const seed = (id | 0) * 31 + 7;
  for (let i = 0; i < n; i++) {
    const A = poly[i], B = poly[(i + 1) % n], dx = B[0] - A[0], dy = B[1] - A[1], L = Math.hypot(dx, dy);
    if (L < KS.minEdge) continue;
    const mx = (A[0] + B[0]) / 2, my = (A[1] + B[1]) / 2, nx = dy / L, ny = -dx / L;     // outward normal in map space
    if (!inSlice(mx, my)) continue;
    const d0 = roadDist(mx, my, true); if (d0 > KS.roadGap || roadDist(mx + nx * 4, my + ny * 4, true) >= d0) continue;
    const nb = Math.floor(L / KS.bayWidth + 0.02); if (nb < 1) continue;
    const ux = dx / L, uy = dy / L, off0 = (L - nb * KS.bayWidth) / 2, th = Math.atan2(-nx, ny), cs = Math.cos(th), sn = Math.sin(th);
    for (let k = 0; k < nb; k++) {
      const t = off0 + KS.bayWidth * (k + 0.5), px = A[0] + ux * t, py = A[1] + uy * t, gy = ground(px, py) - 0.05, wx = px, wz = -py;
      const ch = chunkOf(wx, wz), colBalc = rng() < KS.balconyShare, bs = seed * 131 + i * 17 + k;
      const add = (piece, y, extra) => ch.items.push({ piece, x: wx, y, z: wz, c: cs, s: sn, wall: wallC, awn: awnC, seed: bs * 13 + Math.round(y * 10), ...extra });
      add('skirt', gy, { floor: -1 });
      add(rng() < KS.canopyShare ? 'canopy' : 'awning', gy, { floor: -1, sign: Math.floor(rng() * SIGN_UV.length), shop: hash01(bs, 1) < KS.litShops });
      for (let f = 0; f < floors; f++) add(colBalc ? 'balcony' : 'windows', gy + KS.groundHeight + f * KS.floorHeight, { floor: f });
      if (!tower) add('roof', gy + kitTop, { floor: 99, sign: Math.floor(rng() * ROOF_UV.length), roofSign: true });
      bayPts.push([px, py]); stats.bays++;
    }
    // plain wall on the leftover at both ends of the edge (and the little gap pieces never leave a hole)
    const fillH = kitTop + (tower ? 0 : 0.9);
    for (const [s0, s1] of [[0, off0], [L - off0, L]]) if (s1 - s0 > 0.05) {
      const ax = A[0] + ux * s0, ay = A[1] + uy * s0, bx = A[0] + ux * s1, by = A[1] + uy * s1, g0 = ground((ax + bx) / 2, (ay + by) / 2) - 0.05;
      chunkOf((ax + bx) / 2, -(ay + by) / 2).fills.push({ ax, ay, bx, by, y0: g0 - 0.95, y1: g0 + fillH, wall: wallC, nx, ny });
    }
    edges.set(i, nb); stats.edges++; any = true;
  }
  if (!any) return null;
  stats.planned++; if (tower) stats.tall++;
  return { edges, kitTop, tower, h: tower ? h : kitTop };
}

// ------------------------------------------------------------------------------------------------ material
let MAT = null, UK = { value: new T.Vector2(0, 0.2) };
function kitMaterial(tex) {
  const m = new T.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, map: tex, roughness: KS.roughness, metalness: 0 });
  m.onBeforeCompile = sh => {
    sh.uniforms.uKit = UK;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 aEmit; varying vec4 vEmit;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvEmit = aEmit;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec4 vEmit; uniform vec2 uKit;')
      .replace('#include <map_fragment>', 'vec4 kitTex = texture2D( map, vMapUv );\n diffuseColor.rgb *= mix( vec3( 1.0 ), kitTex.rgb, vEmit.w );')
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += vEmit.rgb * uKit.x + kitTex.rgb * vEmit.w * uKit.y;');
  };
  onTick(st => {
    const lum = st.facadeColor.r * 0.3 + st.facadeColor.g * 0.5 + st.facadeColor.b * 0.2;
    m.color.setRGB(lum, lum, lum).lerp(st.facadeColor, KS.tintShare).multiplyScalar(KS.dayGain);   // palette tint, but the wall colours stay warm const f = KS.nightFloor; m.color.r = Math.max(m.color.r, f[0]); m.color.g = Math.max(m.color.g, f[1]); m.color.b = Math.max(m.color.b, f[2]);
    UK.value.set(st.lights, KS.signDay + (KS.signNight - KS.signDay) * st.lights);
    m.roughness = KS.roughness - 0.3 * weather.wet;
  });
  return m;
}

// ------------------------------------------------------------------------------------------------ baking one chunk
const LIT_W = lin(KS.litWindowColour), LIT_S = lin(KS.litShopColour);
const tierOf = (mode, it) => mode === 'far' ? 'lo' : mode === 'mid' ? 'mid' : (it.floor < KS.hiFloors ? 'hi' : 'mid');   // near: full detail on the lowest floors only
function bake(ch, mode) {
  let nv = 0, nt = 0;
  for (const it of ch.items) { const p = PIECE[it.piece][tierOf(mode, it)]; nv += p.n; nt += p.t; }
  nv += ch.fills.length * 4; nt += ch.fills.length * 2;
  const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), uv = new Float32Array(nv * 2), col = new Float32Array(nv * 3), em = new Float32Array(nv * 4), idx = new Uint32Array(nt * 3);
  let v = 0, ti = 0;
  for (const it of ch.items) {
    const P = PIECE[it.piece][tierOf(mode, it)], c = it.c, s = it.s, sg = it.sign !== undefined ? (it.roofSign ? ROOF_UV[it.sign] : SIGN_UV[it.sign]) : null;
    for (let i = 0; i < P.n; i++, v++) {
      const x = P.pos[i * 3], y = P.pos[i * 3 + 1], z = P.pos[i * 3 + 2];
      pos[v * 3] = it.x + c * x + s * z; pos[v * 3 + 1] = it.y + y; pos[v * 3 + 2] = it.z - s * x + c * z;
      const nx = P.nor[i * 3], ny = P.nor[i * 3 + 1], nz = P.nor[i * 3 + 2]; nor[v * 3] = c * nx + s * nz; nor[v * 3 + 1] = ny; nor[v * 3 + 2] = -s * nx + c * nz;
      let u0 = P.uv[i * 2], u1 = P.uv[i * 2 + 1]; const k = P.kind[i], sc = P.col.subarray(i * 3, i * 3 + 3);
      let r = sc[0], g = sc[1], b = sc[2], er = 0, eg = 0, eb = 0, ew = 0;
      if (k === WALL) { r = it.wall[0]; g = it.wall[1]; b = it.wall[2]; }
      else if (k === WALL2) { r = it.wall[0] * 0.6; g = it.wall[1] * 0.6; b = it.wall[2] * 0.6; }
      else if (k === AWN) { r = it.awn[0]; g = it.awn[1]; b = it.awn[2]; }
      else if (k === WIN) {
        if (hash01(it.seed, P.comp[i] + 11) < KS.litWindows) { r = LIT_W[0] * 0.4; g = LIT_W[1] * 0.4; b = LIT_W[2] * 0.4; er = LIT_W[0] * KS.windowNight; eg = LIT_W[1] * KS.windowNight; eb = LIT_W[2] * KS.windowNight; }
        else { r *= KS.darkWindow; g *= KS.darkWindow; b *= KS.darkWindow; }
      } else if (k === GLASS) {
        if (it.shop) { r = LIT_S[0] * 0.4; g = LIT_S[1] * 0.4; b = LIT_S[2] * 0.4; er = LIT_S[0] * KS.shopNight; eg = LIT_S[1] * KS.shopNight; eb = LIT_S[2] * KS.shopNight; }
        else { r *= 0.7; g *= 0.7; b *= 0.7; }
      } else if (k === GLOW) { er = r * KS.glowNight; eg = g * KS.glowNight; eb = b * KS.glowNight; }
      else if (k === SIGN) { r = g = b = 1; ew = 1; if (sg) { u0 = sg[0] + u0 * (sg[2] - sg[0]); u1 = sg[1] + u1 * (sg[3] - sg[1]); } }
      uv[v * 2] = u0; uv[v * 2 + 1] = u1; col[v * 3] = r; col[v * 3 + 1] = g; col[v * 3 + 2] = b; em[v * 4] = er; em[v * 4 + 1] = eg; em[v * 4 + 2] = eb; em[v * 4 + 3] = ew;
    }
    const base = v - P.n; for (let i = 0; i < P.idx.length; i++) idx[ti * 3 + i] = P.idx[i] + base; ti += P.t;
  }
  for (const f of ch.fills) {                     // plain wall on the leftover
    const base = v, n = [f.nx, 0, -f.ny];
    for (const [x, y, z, uu, vv] of [[f.ax, f.y0, -f.ay, 0, 0], [f.bx, f.y0, -f.by, 1, 0], [f.bx, f.y1, -f.by, 1, 1], [f.ax, f.y1, -f.ay, 0, 1]]) {
      pos[v * 3] = x; pos[v * 3 + 1] = y; pos[v * 3 + 2] = z; nor[v * 3] = n[0]; nor[v * 3 + 1] = 0; nor[v * 3 + 2] = n[2];
      uv[v * 2] = uu; uv[v * 2 + 1] = vv; col[v * 3] = f.wall[0]; col[v * 3 + 1] = f.wall[1]; col[v * 3 + 2] = f.wall[2]; v++;
    }
    // winding: counter-clockwise seen from outside; (B-A) x up = (-ez, 0, ex) is the quad's front
    const ex = f.bx - f.ax, ez = -(f.by - f.ay);
    const nxq = -ez * 1, nzq = ex * 1;                                  // (ex,0,ez) x (0,1,0) = (-ez, 0, ex)
    if (nxq * n[0] + nzq * n[2] >= 0) { idx.set([base, base + 1, base + 2, base, base + 2, base + 3], ti * 3); } else { idx.set([base, base + 2, base + 1, base, base + 3, base + 2], ti * 3); }
    ti += 2;
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.BufferAttribute(pos, 3)); g.setAttribute('normal', new T.BufferAttribute(nor, 3)); g.setAttribute('uv', new T.BufferAttribute(uv, 2));
  g.setAttribute('color', new T.BufferAttribute(col, 3)); g.setAttribute('aEmit', new T.BufferAttribute(em, 4)); g.setIndex(new T.BufferAttribute(idx, 1));
  g.computeBoundingSphere(); stats.bakes++;
  return g;
}

// ------------------------------------------------------------------------------------------------ scene
const chunks = [];
export function buildKit(scene) {
  if (!cells.size) return;
  MAT = kitMaterial(signAtlas());
  for (const ch of cells.values()) {
    ch.geo = { far: bake(ch, 'far') }; ch.mode = 'far';
    ch.mesh = new T.Mesh(ch.geo.far, MAT); ch.mesh.name = 'kit'; ch.mesh.userData.kit = true; scene.add(ch.mesh);
    stats.loTris += ch.geo.far.index.count / 3; chunks.push(ch);
  }
  let frame = 0;
  onTick(() => {
    if ((frame++ & 1) !== 0) return;
    const cam = camera.position, land = innerWidth > innerHeight * 1.1, rs = land ? KS.landScale : 1, rh = land ? KS.landHiScale : 1; let baked = 0; const tri = { near: 0, mid: 0, far: 0 }, num = { near: 0, mid: 0, far: 0 };
    for (const ch of chunks) {
      const bs = ch.geo.far.boundingSphere, d = Math.hypot(cam.x - bs.center.x, cam.z - bs.center.z) - bs.radius, m = ch.mode, h = 5;   // h: hysteresis, metres
      let want = d < KS.hiRadius * rh + (m === 'near' ? h : 0) ? 'near' : d < KS.midRadius * rs + (m !== 'far' ? h : 0) ? 'mid' : 'far';
      if (land && want === 'near' && Math.hypot(cam.x - bs.center.x, cam.z - bs.center.z) > KS.landNearR) want = 'mid';   // sideways view: the full-detail tier would blow the triangle budget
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
  window.__kit = { stats, chunks, cells, KS, mat: MAT };
  console.log(`[streetkit] ${stats.planned} buildings (${stats.tall} towers), ${stats.edges} edges, ${stats.bays} bays in ${chunks.length} cells, light version ${stats.loTris} tris`);
}

/** Distance in metres from a map point to the nearest kit shop bay (99 when none is near). */
export function kitFrontDist(x, y) { let d = 99; for (const q of bayPts) { const e = Math.hypot(q[0] - x, q[1] - y); if (e < d) d = e; } return d; }
