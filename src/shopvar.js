// m52 shops2: shop-front variants by rule. Every bay of the street kit used to be the same two modules (canvas awning / tin canopy) with a neon board.
// This file decides, from a seeded hash of the bay (so a shop never changes between visits), which of these a bay gets and builds the extra pieces:
//   height      2.8 - 4.2 m: a painted-block fascia from the shop top up to the first floor, with a concrete cornice
//   width       6 / 5 / 4 m: painted-block piers either side of a narrower opening
//   awning      canvas (kit piece), tin canopy (kit piece), corrugated tin lean-to on two poles, or none
//   sign        neon board (kit piece), hand-painted plywood board in OUR fictional names, or a hand-painted vinyl tarpaulin banner
//   shutter     galvanised roll-up shutter half down (rust at the bottom edge, drum box above)
//   lower wall  painted block (the kit's) or glazed tiles (stall riser)
//   pavement    stacked goods: fruit crates, rice sacks, water jugs, tyres, plastic stools, veg baskets
//   hanging     plywood blade board on a bracket at the bay edge
// MATERIALS: painted concrete block (stains + rain streaks come from the kit shader), galvanised steel (corrugated + rust, kit shader kind SHUT), vinyl tarp and plywood (painted
// atlas cells drawn below, kind SOLID with the atlas as albedo: comp <= -100 marks such a vertex, see streetkit.js bake), glazed tile (atlas cell x vertex tint).
// LIGHT: day = the sun on the kit shader; night = tin / tarp / plywood shops get a warm 2700 K bulb (GLOW quads, shop palette 0-2), tiled shops a cool-white fluorescent tube
// (palette 4-5); the painted boards pick up a faint warm wash (per-vertex lit amount in comp). CAMERA: chase cam 5 m behind the player on 27th Street, 844x390.
// DRAW CALLS: none added - every piece is baked into the same per-cell kit mesh. Triangles: hi/mid tiers carry the detail, the far tier only a few quads.
import { SETTINGS } from './settings.js';
import { SIGNS } from '../data/signs.js';

const SV = SETTINGS.kit.shopVar;
export const ATLAS_W = 1024, ATLAS_H = 2976;
const PLY = { x0: 0, y0: 2048, w: 512, h: 72, cols: 2, rows: 8 }, TARP = { x0: 0, y0: 2624, w: 512, h: 120, cols: 2, rows: 2 }, TILE = { x0: 0, y0: 2864, w: 512, h: 104, cols: 2, rows: 1 };
export const N_PLY = PLY.cols * PLY.rows, N_TARP = TARP.cols * TARP.rows, N_TILE = TILE.cols * TILE.rows;
const cellRect = (R, i) => ({ x: R.x0 + (i % R.cols) * R.w, y: R.y0 + Math.floor(i / R.cols) * R.h, w: R.w, h: R.h });
/** [u0, v0(top of the cell), u1, v1(bottom)] inside the sign atlas */
const uvOf = (R, i) => { const c = cellRect(R, i % (R.cols * R.rows)); return [(c.x + 1) / ATLAS_W, (c.y + 1) / ATLAS_H, (c.x + c.w - 1) / ATLAS_W, (c.y + c.h - 1) / ATLAS_H]; };

const NAMES = SIGNS.filter(s => s.kind === 'board').map(s => s.text), TARPS = SIGNS.filter(s => s.kind === 'tarp');
const plyName = i => NAMES[(i * 7 + 3) % NAMES.length];

// ------------------------------------------------------------------------------------------------ atlas cells (hand-painted look, drawn once)
const r01 = seed => { let s = seed >>> 0 || 1; return () => (s = Math.imul(s ^ s >>> 15, 2246822519) + 0x6D2B79F5 >>> 0, (s >>> 8) / 16777216); };
function paintPly(g, c, text, k) {   // plywood board: wood edge, painted face with faded brush strokes, hand-lettered name (each letter its own wobble), screws, rain streaks
  const R = r01(k * 977 + 13), P = SV.plyPaints[k % SV.plyPaints.length];
  g.save(); g.beginPath(); g.rect(c.x, c.y, c.w, c.h); g.clip();
  g.fillStyle = '#b48a55'; g.fillRect(c.x, c.y, c.w, c.h);                              // raw plywood showing at the edge
  const m = 5; g.fillStyle = P[0]; g.fillRect(c.x + m, c.y + m, c.w - 2 * m, c.h - 2 * m);   // painted face
  for (let i = 0; i < 70; i++) { g.fillStyle = `rgba(${R() < 0.5 ? '255,255,255' : '0,0,0'},${(0.02 + R() * 0.05).toFixed(3)})`; g.fillRect(c.x + m, c.y + m + R() * (c.h - 2 * m), c.w - 2 * m, 1 + R() * 3); }   // brush strokes
  g.strokeStyle = P[1]; g.globalAlpha = 0.85; g.lineWidth = 3; g.strokeRect(c.x + m + 5, c.y + m + 5, c.w - 2 * m - 10, c.h - 2 * m - 10); g.globalAlpha = 1;   // painted border
  g.textAlign = 'center'; g.textBaseline = 'middle'; const fs = c.h * 0.5; g.font = `900 ${fs}px "Arial Black", Impact, sans-serif`;
  const full = Math.min(c.w - 56, g.measureText(text).width), sc = full / Math.max(1, g.measureText(text).width); let x = c.x + c.w / 2 - full / 2;
  g.fillStyle = P[1];
  for (const ch of text) { const w = g.measureText(ch).width * sc; g.save(); g.translate(x + w / 2, c.y + c.h / 2 + (R() - 0.5) * 4); g.rotate((R() - 0.5) * 0.07); g.scale(sc, 1); g.fillText(ch, 0, 0); g.restore(); x += w; }
  for (const [sx, sy] of [[c.x + 10, c.y + 10], [c.x + c.w - 10, c.y + 10], [c.x + 10, c.y + c.h - 10], [c.x + c.w - 10, c.y + c.h - 10]]) { g.fillStyle = '#4a4036'; g.beginPath(); g.arc(sx, sy, 2.2, 0, 7); g.fill(); }
  for (let i = 0; i < 5; i++) { const sx = c.x + 20 + R() * (c.w - 40), gr = g.createLinearGradient(0, c.y, 0, c.y + c.h); gr.addColorStop(0, 'rgba(40,30,20,0.28)'); gr.addColorStop(1, 'rgba(40,30,20,0)'); g.fillStyle = gr; g.fillRect(sx, c.y, 2 + R() * 5, c.h * (0.5 + R() * 0.5)); }   // rain streaks
  g.fillStyle = 'rgba(0,0,0,0.12)'; g.fillRect(c.x, c.y + c.h - 8, c.w, 8);
  g.restore();
}
function paintTarp(g, c, t, k) {   // vinyl banner: saturated flat colour, hand-painted lines of text, folds, hem, grommets
  const R = r01(k * 313 + 7);
  g.save(); g.beginPath(); g.rect(c.x, c.y, c.w, c.h); g.clip();
  g.fillStyle = t.bg; g.fillRect(c.x, c.y, c.w, c.h);
  for (let i = 0; i < 7; i++) { const x = c.x + (i + 0.5) / 7 * c.w + (R() - 0.5) * 30, gr = g.createLinearGradient(x - 28, 0, x + 28, 0); gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(0.5, `rgba(${i % 2 ? '255,255,255' : '0,0,0'},0.13)`); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(x - 28, c.y, 56, c.h); }   // folds
  g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(c.x, c.y, c.w, 7); g.fillRect(c.x, c.y + c.h - 7, c.w, 7);   // stitched hems
  g.strokeStyle = 'rgba(255,255,255,0.4)'; g.setLineDash([5, 4]); g.lineWidth = 1; g.beginPath(); g.moveTo(c.x, c.y + 9); g.lineTo(c.x + c.w, c.y + 9); g.moveTo(c.x, c.y + c.h - 9); g.lineTo(c.x + c.w, c.y + c.h - 9); g.stroke(); g.setLineDash([]);
  g.textAlign = 'center'; g.textBaseline = 'middle';
  const line = (text, cy, fs, col) => { g.font = `900 ${fs}px "Arial Black", Impact, sans-serif`; const w0 = g.measureText(text).width, full = Math.min(c.w - 90, w0), sc = full / w0; let x = c.x + c.w / 2 - full / 2; g.fillStyle = col;
    for (const ch of text) { const w = g.measureText(ch).width * sc; g.save(); g.translate(x + w / 2, cy + (R() - 0.5) * 4); g.rotate((R() - 0.5) * 0.06); g.scale(sc, 1); g.lineWidth = 3; g.strokeStyle = 'rgba(0,0,0,0.35)'; g.strokeText(ch, 1.5, 1.5); g.fillText(ch, 0, 0); g.restore(); x += w; } };
  line(t.t1, c.y + c.h * 0.4, c.h * 0.4, t.fg); line(t.t2, c.y + c.h * 0.76, c.h * 0.2, t.fg);
  g.fillStyle = t.fg; for (const sx of [c.x + 38, c.x + c.w - 38]) { g.beginPath(); for (let i = 0; i < 10; i++) { const a = i / 10 * Math.PI * 2 - 1.57, r = i % 2 ? 7 : 16; g.lineTo(sx + Math.cos(a) * r, c.y + c.h * 0.4 + Math.sin(a) * r); } g.closePath(); g.fill(); }   // painted stars
  g.fillStyle = 'rgba(30,30,30,0.9)'; for (let i = 0; i < 9; i++) for (const cy of [c.y + 3.5, c.y + c.h - 3.5]) { g.beginPath(); g.arc(c.x + 16 + i * (c.w - 32) / 8, cy, 2.6, 0, 7); g.fill(); }   // grommets
  g.restore();
}
function paintTile(g, c, k) {   // glazed 0.2 m tiles: pale glaze with tone variation, dark grout, chips, grime climbing from the base
  const R = r01(k * 51 + 3), cols = 24, rows = 5, tw = c.w / cols, th = c.h / rows;
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) { const v = 200 + Math.round((R() - 0.5) * 26); g.fillStyle = `rgb(${v},${v + 3},${v})`; g.fillRect(c.x + i * tw, c.y + j * th, tw, th); if (R() < 0.04) { g.fillStyle = 'rgba(60,50,40,0.45)'; g.fillRect(c.x + i * tw + 2, c.y + j * th + 2, 4, 3); } }
  g.strokeStyle = 'rgba(70,72,68,0.95)'; g.lineWidth = 1.6; g.beginPath(); for (let i = 0; i <= cols; i++) { g.moveTo(c.x + i * tw, c.y); g.lineTo(c.x + i * tw, c.y + c.h); } for (let j = 0; j <= rows; j++) { g.moveTo(c.x, c.y + j * th); g.lineTo(c.x + c.w, c.y + j * th); } g.stroke();
  const gr = g.createLinearGradient(0, c.y, 0, c.y + c.h); gr.addColorStop(0, 'rgba(60,45,30,0)'); gr.addColorStop(1, 'rgba(60,45,30,0.4)'); g.fillStyle = gr; g.fillRect(c.x, c.y, c.w, c.h);
}
/** draws every shop-variant cell into the sign atlas canvas context (below y = 2048, where the neon cells end) */
export function paintShopAtlas(g) {
  g.fillStyle = '#555'; g.fillRect(0, 2048, ATLAS_W, ATLAS_H - 2048);
  for (let i = 0; i < N_PLY; i++) paintPly(g, cellRect(PLY, i), plyName(i), i);
  for (let i = 0; i < N_TARP; i++) paintTarp(g, cellRect(TARP, i), TARPS[i % TARPS.length] || { bg: '#c62828', fg: '#fff59d', t1: 'MURA DITO', t2: 'BUKAS LAGI' }, i);
  for (let i = 0; i < N_TILE; i++) paintTile(g, cellRect(TILE, i), i);
}

// ------------------------------------------------------------------------------------------------ the rules
const HEIGHTS = SV.heights, WIDTHS = SV.widths;
/** what a bay gets: pure function of its seed hash (never changes between visits). hash: (bs, k) -> 0..1 */
export function planVariant(bs, hash) {
  const q = k => hash(bs, 500 + k);
  const hi = Math.floor(q(1) * HEIGHTS.length), h = HEIGHTS[hi], wi = q(2) < SV.widthShare[0] ? 0 : q(2) < SV.widthShare[1] ? 1 : 2, W = WIDTHS[wi], narrow = W < 6, fascia = h < 4.19;
  let awn = q(3) < SV.awnShare[0] ? 'canvas' : q(3) < SV.awnShare[1] ? 'canopy' : q(3) < SV.awnShare[2] ? 'tin' : 'none';
  if (awn === 'canvas' && (h < 3.45 || narrow)) awn = q(4) < 0.6 ? 'tin' : 'none';
  if (awn === 'canopy' && (h < 3.85 || narrow)) awn = q(4) < 0.6 ? 'tin' : 'none';
  const sr = q(5), sign = fascia ? (sr < 0.55 ? 'ply' : 'tarp') : (sr < SV.signShare[0] ? 'neon' : sr < SV.signShare[1] ? 'ply' : 'tarp');
  const shutter = q(6) < SV.shutterShare && h > 3.05, tiled = q(7) < SV.tileShare, goods = q(10) < SV.goodsShare, hang = q(12) < SV.hangShare;
  const items = [];
  if (fascia) items.push(`svf${hi}`);
  if (narrow) items.push(`svn${wi}`);
  if (awn === 'tin') items.push(`sva${hi}_${wi}`);
  if (sign === 'ply') items.push(`svp${Math.floor(q(13) * N_PLY)}_${wi}`);
  if (sign === 'tarp') items.push(`svt${Math.floor(q(14) * N_TARP)}_${wi}`);
  if (shutter) items.push(`svs${Math.floor(q(15) * SV.shutterLow.length)}_${wi}`);
  if (tiled) items.push(`svw${Math.floor(q(8) * N_TILE)}_${Math.floor(q(9) * SV.tileTints.length)}_${wi}`);
  if (goods) items.push(`svg${Math.floor(q(11) * 6)}_${Math.floor(q(16) * 5)}`);
  if (hang) items.push(`svb${Math.floor(q(17) * N_PLY)}_${q(18) < 0.5 ? 0 : 1}`);
  // palette: tiled shops are cool fluorescent (4-5), tin / tarp / plywood shops warm tungsten (0-2); others keep the kit's seeded pick (-1)
  const pal = tiled ? 4 + (q(19) < 0.5 ? 0 : 1) : (awn === 'tin' || sign !== 'neon') && q(19) < 0.8 ? Math.floor(q(20) * 3) : -1;
  const kitBase = awn === 'canopy' ? 'canopy' : awn === 'canvas' ? 'awning' : 'awning_n';   // tin / none: the kit's canvas cloth is left off
  return { piece: kitBase + (sign === 'neon' ? '' : '_s'), noSign: sign !== 'neon', neon: sign === 'neon', items, pal, h, W, awn, sign, tiled, shutter, goods, hang };
}

// ------------------------------------------------------------------------------------------------ geometry
export function makeShopVar(Acc, K) {
  const cache = new Map();
  const finish = (hi, lo) => { const H = hi.done(), L = (lo || hi).done(); return { hi: H, mid: H, ph: L, lo: L, lop: L }; };
  const lit = (l) => -100 - Math.round(l * 100);
  // textured quad, corners given bottom-left, bottom-right, top-right, top-left AS SEEN BY THE VIEWER; uv = atlas cell
  const tq = (a, p0, p1, p2, p3, n, uvc, col, l) => { const [u0, v0, u1, v1] = uvc, c = lit(l); const i0 = a.vert(p0, n, [u0, v1], K.SOLID, col, c), i1 = a.vert(p1, n, [u1, v1], K.SOLID, col, c), i2 = a.vert(p2, n, [u1, v0], K.SOLID, col, c), i3 = a.vert(p3, n, [u0, v0], K.SOLID, col, c); a.idx.push(i0, i1, i2, i0, i2, i3); };
  // front-facing (-z) textured panel between x0 < x1 (viewer's right = -x), y0..y1 at depth z
  const front = (a, x0, x1, y0, y1, z, uvc, col, l) => tq(a, [x1, y0, z], [x0, y0, z], [x0, y1, z], [x1, y1, z], [0, 0, -1], uvc, col, l);
  const prism = (a, cx, cz, r, y0, y1, col, sides = 8) => { const b = a.n; for (let i = 0; i < sides; i++) { const t0 = i / sides * Math.PI * 2, t1 = (i + 1) / sides * Math.PI * 2, c0 = Math.cos(t0), s0 = Math.sin(t0), c1 = Math.cos(t1), s1 = Math.sin(t1), nn = [Math.cos((t0 + t1) / 2), 0, Math.sin((t0 + t1) / 2)];
    a.quadQ([cx + c0 * r, y0, cz + s0 * r], [cx + c1 * r, y0, cz + s1 * r], [cx + c1 * r, y1, cz + s1 * r], [cx + c0 * r, y1, cz + s0 * r], nn, K.SOLID, col, 0); }
    for (let i = 1; i < sides - 1; i++) { const t = k => k / sides * Math.PI * 2, p = k => [cx + Math.cos(t(k)) * r, y1, cz + Math.sin(t(k)) * r]; a.quadQ(p(0), p(i + 1), p(i + 1), p(i), [0, 1, 0], K.SOLID, col, 0); } void b; };
  const dark = [0.07, 0.07, 0.08], conc = [0.5, 0.5, 0.48];
  const build = {
    // f: fascia of painted block from the shop top h to the first floor (4.2 m), concrete cornice under it
    f(hi_) { const h = HEIGHTS[hi_], a = new Acc(), l = new Acc();
      for (const t of [a, l]) { t.quadXY(-3, h, 3, 4.2, -0.17, K.WALL2, [1, 1, 1], 0); t.quadQ([-3, 4.2, -0.17], [3, 4.2, -0.17], [3, 4.2, 0], [-3, 4.2, 0], [0, 1, 0], K.WALL2, [1, 1, 1], 0); }
      a.box([-3, 3, h - 0.12, h, -0.4, -0.17], K.SOLID, conc); return finish(a, l); },
    // n: piers either side of a narrower opening (W = 5 or 4 m), full shop height
    n(wi) { const W = WIDTHS[wi], a = new Acc(), x = W / 2;
      for (const [x0, x1] of [[-3, -x], [x, 3]]) { a.quadXY(x0, 0, x1, 4.2, -0.24, K.WALL2, [1, 1, 1], 0); }
      a.quadQ([-x, 0, -0.24], [-x, 0, 0], [-x, 4.2, 0], [-x, 4.2, -0.24], [1, 0, 0], K.WALL2, [1, 1, 1], 0); a.quadQ([x, 0, 0], [x, 0, -0.24], [x, 4.2, -0.24], [x, 4.2, 0], [-1, 0, 0], K.WALL2, [1, 1, 1], 0);
      return finish(a, a); },
    // a: corrugated tin lean-to, two poles, two bare 2700 K bulbs under the sheet
    a(hi_, wi) { const h = HEIGHTS[hi_], W = WIDTHS[wi] - 0.2, x = W / 2, yT = Math.min(3.15, h - 0.12), yF = yT - 0.45, zF = -1.5, tin = [0.62, 0.64, 0.66], a = new Acc(), l = new Acc();
      for (const t of [a, l]) { t.quadQ([-x, yT, -0.18], [x, yT, -0.18], [x, yF, zF], [-x, yF, zF], [0, 0.95, -0.3], K.SHUT, tin, 0); t.quadQ([-x, yF, zF], [x, yF, zF], [x, yT, -0.18], [-x, yT, -0.18], [0, -0.95, 0.3], K.SOLID, [0.16, 0.16, 0.17], 0); }
      a.quadQ([-x, yF - 0.09, zF - 0.01], [x, yF - 0.09, zF - 0.01], [x, yF, zF - 0.01], [-x, yF, zF - 0.01], [0, 0, -1], K.SHUT, [0.5, 0.42, 0.36], 0);   // rusty edge strip
      for (const sx of [-1, 1]) a.box([sx * (x - 0.06) - 0.035, sx * (x - 0.06) + 0.035, 0, yF, zF + 0.05, zF + 0.12], K.SOLID, dark);
      for (const sx of [-0.45, 0.45]) a.quadXY(sx * W * 0.5 - 0.07, yF - 0.42, sx * W * 0.5 + 0.07, yF - 0.28, -1.3, K.GLOW, [1.0, 0.72, 0.38], 0);
      return finish(a, l); },
    // p: plywood sign board, painted in our fictional names, 0.75 m tall at 3.3 m
    p(i, wi) { const W = WIDTHS[wi] - 0.35, x = W / 2, a = new Acc(), l = new Acc(), uv = uvOf(PLY, i);
      for (const t of [a, l]) { front(t, -x, x, 3.3, 4.05, -0.22, uv, [1, 1, 1], 0.3); }
      a.box([-x - 0.03, x + 0.03, 3.28, 3.3, -0.28, -0.21], K.SOLID, [0.4, 0.3, 0.2]); a.box([-x - 0.03, x + 0.03, 4.05, 4.08, -0.28, -0.21], K.SOLID, [0.4, 0.3, 0.2]);   // board thickness (lower and upper edge)
      return finish(a, l); },
    // t: hand-painted vinyl tarpaulin banner, tied at the corners, billowing at the bottom
    t(i, wi) { const W = WIDTHS[wi] - 0.5, x = W / 2, a = new Acc(), l = new Acc(), uv = uvOf(TARP, i), y0 = 3.25, y1 = 4.1, NX = 4;
      front(l, -x, x, y0, y1, -0.24, uv, [1, 1, 1], 0.12);
      const c = lit(0.12), base = a.n;
      for (let j = 0; j <= NX; j++) { const s = j / NX, X = x - s * W, bulge = Math.sin(Math.PI * s); for (const [y, t, z] of [[y0, 1, -0.22 - 0.07 * bulge], [y1, 0, -0.22 - 0.02 * bulge]]) a.vert([X, y, z], [bulge * (s - 0.5) * 0.8, 0, -1], [uv[0] + (uv[2] - uv[0]) * s, t ? uv[3] : uv[1]], K.SOLID, [1, 1, 1], c); }
      for (let j = 0; j < NX; j++) { const b0 = base + j * 2, b1 = b0 + 2; a.idx.push(b0, b1, b1 + 1, b0, b1 + 1, b0 + 1); }
      for (const sx of [-x, x]) for (const y of [y0, y1]) a.box([sx - 0.025, sx + 0.025, y - 0.03, y + 0.03, -0.3, -0.2], K.SOLID, [0.82, 0.76, 0.6]);   // rope ties
      return finish(a, l); },
    // s: roll-up shutter half down: galvanised ribbed steel (kind SHUT), rust at the bottom bar, drum box above
    s(li, wi) { const W = WIDTHS[wi] - 0.3, x = W / 2, yb = SV.shutterLow[li], a = new Acc(), l = new Acc();
      for (const t of [a, l]) { const b = t.n; t.quadQ([x, yb, -0.19], [-x, yb, -0.19], [-x, 2.6, -0.19], [x, 2.6, -0.19], [0, 0, -1], K.SHUT, [1, 1, 1], 0); void b; }
      a.box([-x - 0.04, x + 0.04, yb - 0.07, yb, -0.24, -0.17], K.SHUT, [0.42, 0.3, 0.24]); a.box([-x - 0.08, x + 0.08, 2.6, 2.86, -0.34, -0.15], K.SOLID, [0.3, 0.31, 0.32]);
      a.box([-x - 0.08, -x - 0.02, yb, 2.6, -0.22, -0.15], K.SOLID, dark); a.box([x + 0.02, x + 0.08, yb, 2.6, -0.22, -0.15], K.SOLID, dark);   // guide rails
      return finish(a, l); },
    // w: glazed-tile stall riser 0.9 m with a cap, cool-white fluorescent tube above the window
    w(i, ti, wi) { const W = WIDTHS[wi] - 0.1, x = W / 2, tint = SV.tileTints[ti], a = new Acc(), l = new Acc(), uv = uvOf(TILE, i);
      for (const t of [a, l]) front(t, -x, x, 0, 0.9, -0.17, uv, tint, 0.18);
      a.box([-x, x, 0.9, 0.95, -0.22, -0.16], K.SOLID, [0.75, 0.75, 0.72]);
      a.quadXY(-x * 0.75, 2.5, x * 0.75, 2.56, -0.2, K.GLOW, [0.78, 0.95, 1.0], 0);   // fluorescent tube
      return finish(a, l); },
    // g: goods stacked on the pavement
    g(gi, pos) { const ox = SV.goodsX[pos], a = new Acc(), l = new Acc(), z = -0.5;
      const bx = (x0, w, y0, hh, d, col, top) => { a.box([ox + x0, ox + x0 + w, y0, y0 + hh, z - d, z], K.SOLID, col); if (top) a.quadQ([ox + x0 + 0.03, y0 + hh + 0.004, z - d + 0.03], [ox + x0 + w - 0.03, y0 + hh + 0.004, z - d + 0.03], [ox + x0 + w - 0.03, y0 + hh + 0.004, z - 0.03], [ox + x0 + 0.03, y0 + hh + 0.004, z - 0.03], [0, 1, 0], K.SOLID, top, 0); };
      let top = 0.5, w = 0.6, hh = 0.5;
      if (gi === 0) { const wood = [0.55, 0.38, 0.2], fr = [[0.9, 0.45, 0.08], [0.25, 0.6, 0.15], [0.75, 0.12, 0.1]]; bx(0, 0.5, 0, 0.3, 0.36, wood, fr[0]); bx(0.54, 0.5, 0, 0.3, 0.36, wood, fr[1]); bx(0.2, 0.5, 0.3, 0.3, 0.36, wood, fr[2]); top = 0.6; w = 1.04; }
      else if (gi === 1) { const sk = [0.82, 0.78, 0.65]; bx(0, 0.62, 0, 0.22, 0.42, sk, [0.78, 0.74, 0.6]); bx(0.66, 0.62, 0, 0.22, 0.42, sk, [0.78, 0.74, 0.6]); bx(0.3, 0.62, 0.22, 0.22, 0.42, [0.75, 0.7, 0.58], [0.74, 0.7, 0.56]); top = 0.44; w = 1.28; }
      else if (gi === 2) { const bl = [0.1, 0.35, 0.72]; bx(0, 0.42, 0, 0.55, 0.42, bl, [0.8, 0.9, 1.0]); bx(0.46, 0.42, 0, 0.55, 0.42, bl, [0.8, 0.9, 1.0]); bx(0.12, 0.42, 0.55, 0.55, 0.42, [0.08, 0.3, 0.62], [0.8, 0.9, 1.0]); top = 1.1; w = 0.88; }
      else if (gi === 3) { for (let k = 0; k < 3; k++) prism(a, ox + 0.3, z - 0.3, 0.3, k * 0.2, k * 0.2 + 0.18, [0.05, 0.05, 0.06], 8); prism(a, ox + 0.95, z - 0.3, 0.3, 0, 0.18, [0.05, 0.05, 0.06], 8); top = 0.6; w = 1.3; }
      else if (gi === 4) { for (let k = 0; k < 3; k++) bx(0.05, 0.4, k * 0.12, 0.12, 0.4, [0.78, 0.1, 0.14]); prism(a, ox + 0.85, z - 0.25, 0.28, 0, 0.18, [0.12, 0.35, 0.75], 8); prism(a, ox + 0.85, z - 0.25, 0.24, 0.18, 0.34, [0.15, 0.4, 0.8], 8); top = 0.36; w = 1.1; }
      else { for (let k = 0; k < 3; k++) { prism(a, ox + 0.3 + k * 0.5, z - 0.3, 0.26, 0, 0.3, [0.7, 0.55, 0.3], 8); prism(a, ox + 0.3 + k * 0.5, z - 0.3, 0.22, 0.3, 0.31, [[0.15, 0.55, 0.15], [0.8, 0.2, 0.1], [0.85, 0.65, 0.1]][k], 8); } top = 0.31; w = 1.3; }
      l.box([ox, ox + w, 0, top, z - 0.4, z], K.SOLID, [0.5, 0.42, 0.3]);
      return finish(a, l); },
    // b: plywood blade board hanging from a bracket at the bay edge (both faces painted)
    b(i, side) { const sx = side ? 2.9 : -2.9, a = new Acc(), l = new Acc(), uv = uvOf(PLY, i), y0 = 2.72, y1 = 3.27, za = -0.28, zb = -1.08;
      a.box([sx - 0.025, sx + 0.025, 3.3, 3.34, zb - 0.03, -0.18], K.SOLID, dark); a.box([sx - 0.012, sx + 0.012, y1, 3.3, za - 0.02, za], K.SOLID, dark); a.box([sx - 0.012, sx + 0.012, y1, 3.3, zb, zb + 0.02], K.SOLID, dark);
      tq(a, [sx + 0.03, y0, za], [sx + 0.03, y0, zb], [sx + 0.03, y1, zb], [sx + 0.03, y1, za], [1, 0, 0], uv, [1, 1, 1], 0.3);
      tq(a, [sx - 0.03, y0, zb], [sx - 0.03, y0, za], [sx - 0.03, y1, za], [sx - 0.03, y1, zb], [-1, 0, 0], uv, [1, 1, 1], 0.3);
      l.box([sx - 0.03, sx + 0.03, y0, y1, zb, za], K.SOLID, [0.6, 0.5, 0.35]); return finish(a, l); },
  };
  /** piece key -> PIECE entry (built once, cached) */
  return function pieceFor(key, PIECE) {
    if (PIECE[key]) return key;
    const m = /^sv([a-z])(\d+)(?:_(\d+))?(?:_(\d+))?/.exec(key); if (!m) throw new Error('shopvar: bad key ' + key);
    const f = build[m[1]], n = [m[2], m[3], m[4]].filter(v => v !== undefined).map(Number);
    PIECE[key] = f(...n); return key; void cache;
  };
}
