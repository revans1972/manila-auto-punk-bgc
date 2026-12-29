// World: ground, parks, roads, pavements, buildings, collision. Data comes from window.BGC (data/*.js).
import * as T from '../vendor/three.module.min.js';
import { setGround } from './levels.js';
import { addBuildings } from './buildings.js';
import { registerTint } from './daycycle.js';
import { buildGround } from './ground.js';
import { addStreetProps } from './street-props.js';
import { SETTINGS } from './settings.js';
import { addInfill } from './infill.js';
import { findLots, buildLotProps } from './lots.js';

const tinted = (mat, c) => { registerTint(mat, c); return mat; }; // colour follows the hour (daycycle.js)
const TG = window.BGC.elev;
export const D = window.BGC.city;

export function ground(x, y) { // x east, y north, metres from centre; bilinear over the grid
  const h = TG.S, N = TG.N; let fi = x / h + (N - 1) / 2, fj = y / h + (N - 1) / 2;
  fi = Math.max(0, Math.min(N - 1.001, fi)); fj = Math.max(0, Math.min(N - 1.001, fj));
  const i = Math.floor(fi), j = Math.floor(fj), u = fi - i, v = fj - j, g = TG.g;
  return (g[j][i] * (1 - u) + g[j][i + 1] * u) * (1 - v) + (g[j + 1][i] * (1 - u) + g[j + 1][i + 1] * u) * v;
}

setGround(ground);   // bridges1: levels.js needs the terrain height

// carriageway width in metres by OSM class. A lane must fit a 2.6 m jeepney with a
// small clearance, so if `lanes` is tagged we grow the width until every lane is at
// least 2.9 m wide.
function baseWidth(r) {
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
// Road width (the one number the surface, kerbs, paint, traffic and props all read). Where two OSM ways of the same street join at a
// plain 2-way node (no side road) and differ by <= 3 m, both take the wider width, so a carriageway never steps sideways in mid-street.
let WH = null;
function harmonise() {
  WH = new Map();
  const road = D.R.filter(r => r.p.length >= 2 && !/footway|path|steps|pedestrian|cycleway|corridor|track/.test(r.t));
  const par = new Map(road.map(r => [r, r])), find = (r) => { while (par.get(r) !== r) { par.set(r, par.get(par.get(r))); r = par.get(r); } return r; };
  const nodes = new Map();
  road.forEach(r => { const last = r.p.length - 1; r.p.forEach((q, i) => { const k = q[0] + ',' + q[1]; let n = nodes.get(k); if (!n) nodes.set(k, n = { ends: [], mid: 0 }); if (i === 0 || i === last) n.ends.push(r); else n.mid++; }); });
  nodes.forEach(n => {
    if (n.mid || n.ends.length !== 2) return; const [a, b] = n.ends; if (a === b) return;
    const wa = baseWidth(a), wb = baseWidth(b); if (wa < 5 || wb < 5 || Math.abs(wa - wb) > 3) return;
    if (a.n && b.n && a.n !== b.n) return;
    par.set(find(a), find(b));
  });
  const best = new Map(); road.forEach(r => { const f = find(r), w = baseWidth(r); if (!(best.get(f) >= w)) best.set(f, w); });
  // dual carriageways: two one-way ways of one street run side by side; their carriageways must not overlap (paint and kerbs of one would sit in the other)
  const cap = new Map();
  const ow = road.filter(r => r.ow === 'yes' || r.ow === '-1'), dirOf = (r, i) => { const a = r.p[i], b = r.p[i + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, k = r.ow === '-1' ? -1 : 1; return [k * (b[0] - a[0]) / L, k * (b[1] - a[1]) / L]; };
  const bb = new Map(ow.map(r => [r, [Math.min(...r.p.map(q => q[0])) - 24, Math.min(...r.p.map(q => q[1])) - 24, Math.max(...r.p.map(q => q[0])) + 24, Math.max(...r.p.map(q => q[1])) + 24]]));
  ow.forEach(a => {
    if (baseWidth(a) < 5) return; const A = bb.get(a);
    for (let i = 0; i < a.p.length - 1; i++) {
      const p0 = a.p[i], p1 = a.p[i + 1], L = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]), da = dirOf(a, i), n = Math.max(1, Math.ceil(L / 5));
      for (let k = 0; k <= n; k++) {
        const x = p0[0] + (p1[0] - p0[0]) * k / n, y = p0[1] + (p1[1] - p0[1]) * k / n;
        for (const b of ow) {
          if (b === a || baseWidth(b) < 5) continue; const B = bb.get(b); if (x < B[0] || x > B[2] || y < B[1] || y > B[3]) continue;
          for (let j = 0; j < b.p.length - 1; j++) {
            const q0 = b.p[j], q1 = b.p[j + 1], dx = q1[0] - q0[0], dy = q1[1] - q0[1], LL = dx * dx + dy * dy || 1, t = Math.max(0, Math.min(1, ((x - q0[0]) * dx + (y - q0[1]) * dy) / LL));
            const d = Math.hypot(x - q0[0] - dx * t, y - q0[1] - dy * t); if (d > 20 || t <= 0 || t >= 1) continue;   // only a true side-by-side neighbour (foot of the perpendicular inside the segment)
            const db = dirOf(b, j); if (da[0] * db[0] + da[1] * db[1] > -0.7) continue;
            cap.set(a, Math.min(cap.get(a) || 99, Math.max(7, d - 0.8)));
          }
        }
      }
    }
  });
  road.forEach(r => { const f = find(r); let w = best.get(f); WH.set(r, w); });
  const gcap = new Map(); road.forEach(r => { if (cap.has(r)) { const f = find(r); gcap.set(f, Math.min(gcap.get(f) || 99, cap.get(r))); } });
  road.forEach(r => { const c = gcap.get(find(r)); if (c !== undefined && c < WH.get(r)) WH.set(r, c); });
}
export function roadWidth(r) {
  if (!WH) harmonise();
  const w = WH.get(r); return w === undefined ? baseWidth(r) : w;
}

export function laneCount(r, w) {
  if (r.ln) return Math.max(1, Math.min(parseInt(r.ln, 10) || 2, Math.floor(w / 2.7)));
  return w >= 11 ? 4 : 2;
}

// ---- collision (2D footprints) ----
export function bboxOf(poly) { return bbox(poly); }
export function insidePoly(x, y, poly) { return inside(x, y, poly); }
function bbox(poly) { let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; poly.forEach(q => { x0 = Math.min(x0, q[0]); y0 = Math.min(y0, q[1]); x1 = Math.max(x1, q[0]); y1 = Math.max(y1, q[1]); }); return [x0, y0, x1, y1]; }
function inside(x, y, poly) { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const xi = poly[i][0], yi = poly[i][1], xj = poly[j][0], yj = poly[j][1]; if (((yi > y) != (yj > y)) && (x < (xj - xi) * (y - yi) / (yj - yi) + xi)) c = !c; } return c; }
D.B.forEach(b => b.bb = bbox(b.p));
/** extra solid footprints that are not buildings (garage walls): { bb, p } polygons, added by garages.js */
export const solids = [];
/** hard street props (lamp posts, tree trunks, shelters, stalls, gate pylons): circles { x, y, r, kind }. Registered by the prop builders; the vehicle body treats them as solid (car.js) when HARD.solid. */
export const HARD = { list: [], solid: true, grid: new Map() };
export function addHard(x, y, r, kind) { const h = { x, y, r, kind, id: HARD.list.length }; HARD.list.push(h); const k = Math.floor(x / 8) * 10007 + Math.floor(y / 8); (HARD.grid.get(k) || HARD.grid.set(k, []).get(k)).push(h); }
/** the hard prop whose circle (grown by `pad` metres) holds x,y, else null */
export function hitsHard(x, y, pad = 0) {
  const cx = Math.floor(x / 8), cy = Math.floor(y / 8);
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) { const l = HARD.grid.get((cx + i) * 10007 + cy + j); if (l) for (const h of l) { const r = h.r + pad; if ((x - h.x) * (x - h.x) + (y - h.y) * (y - h.y) < r * r) return h; } }
  return null;
}
/** the hard prop that overlaps a body at x,y heading a (half length hl, half width hw as a rectangle), else null; `skip` = a prop to ignore (one already overlapped: lets the vehicle drive out) */
export function hardHit(x, y, a, hl, hw, skip) {
  if (!HARD.solid) return null;
  const c = Math.cos(a), s = Math.sin(a), cx = Math.floor(x / 8), cy = Math.floor(y / 8);
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) { const l = HARD.grid.get((cx + i) * 10007 + cy + j); if (!l) continue;
    for (const h of l) { if (h === skip) continue; const dx = h.x - x, dy = h.y - y, fl = dx * c + dy * s, fw = -dx * s + dy * c; if (Math.abs(fl) < hl + h.r && Math.abs(fw) < hw + h.r) return h; } }
  return null;
}
export function hitsBuilding(x, y) {
  for (const b of solids) { const bb = b.bb; if (x < bb[0] || x > bb[2] || y < bb[1] || y > bb[3]) continue; if (inside(x, y, b.p)) return true; }
  for (const b of D.B) { const bb = b.bb; if (x < bb[0] || x > bb[2] || y < bb[1] || y > bb[3]) continue; if (inside(x, y, b.p)) return true; }
  return false;
}

// ---- distance to the nearest drivable road edge (grid of segments, 40 m cells) ----
const isWalk = r => /footway|path|steps|pedestrian/.test(r.t);
let RG = null; const CELL = 40;
function roadGrid() {
  RG = new Map();
  for (const r of D.R) {
    if (isWalk(r)) continue;
    const hw = roadWidth(r) / 2;
    for (let i = 0; i < r.p.length - 1; i++) {
      const a = r.p[i], b = r.p[i + 1], seg = [a[0], a[1], b[0], b[1], hw, hw >= 3.5 ? 1 : 0];
      const c0 = Math.floor(Math.min(a[0], b[0]) / CELL), c1 = Math.floor(Math.max(a[0], b[0]) / CELL);
      const d0 = Math.floor(Math.min(a[1], b[1]) / CELL), d1 = Math.floor(Math.max(a[1], b[1]) / CELL);
      for (let cx = c0; cx <= c1; cx++) for (let cy = d0; cy <= d1; cy++) { const k = cx * 100003 + cy; (RG.get(k) || RG.set(k, []).get(k)).push(seg); }
    }
  }
}
// metres from (x,y) to the nearest carriageway edge (negative = on the road); only roads within ~40 m are seen.
// minHalf: ignore narrow lanes (service alleys) when 1.
export function roadDist(x, y, skipNarrow = false) {
  if (!RG) roadGrid();
  const cx = Math.floor(x / CELL), cy = Math.floor(y / CELL); let best = 99;
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
    const l = RG.get((cx + i) * 100003 + cy + j); if (!l) continue;
    for (const s of l) {
      if (skipNarrow && !s[5]) continue;
      const dx = s[2] - s[0], dy = s[3] - s[1], L2 = dx * dx + dy * dy || 1;
      let t = ((x - s[0]) * dx + (y - s[1]) * dy) / L2; t = t < 0 ? 0 : t > 1 ? 1 : t;
      const d = Math.hypot(x - (s[0] + dx * t), y - (s[1] + dy * t)) - s[4];
      if (d < best) best = d;
    }
  }
  return best;
}

// No footprint may sit closer than the pavement edge (3 m) to a street (service alleys: just off the tarmac).
// Offending footprints are shrunk toward their centre (down to 50 %), or dropped if they still do not clear.
const PAVE = 3;
export function footprintClearance(p) {
  let m = 99; const n = p.length;
  for (let i = 0; i < n; i++) {
    const a = p[i], b = p[(i + 1) % n], L = Math.hypot(b[0] - a[0], b[1] - a[1]), k = Math.max(1, Math.ceil(L / 2.5));
    for (let j = 0; j < k; j++) {
      const x = a[0] + (b[0] - a[0]) * j / k, y = a[1] + (b[1] - a[1]) * j / k;
      const d = Math.min(roadDist(x, y, true) - PAVE, roadDist(x, y, false));
      if (d < m) m = d;
    }
  }
  return m;
}
export const trimStats = { shrunk: 0, dropped: 0 };
function trimBuildings() {
  const keep = [];
  for (const b of D.B) {
    if (footprintClearance(b.p) >= 0) { keep.push(b); continue; }
    const cx = b.p.reduce((a, q) => a + q[0], 0) / b.p.length, cy = b.p.reduce((a, q) => a + q[1], 0) / b.p.length;
    let ok = null;
    for (const s of [0.9, 0.8, 0.7, 0.6, 0.5]) {
      const p = b.p.map(q => [cx + (q[0] - cx) * s, cy + (q[1] - cy) * s]);
      if (footprintClearance(p) >= 0) { ok = p; break; }
    }
    if (ok) { b.p = ok; keep.push(b); trimStats.shrunk++; } else trimStats.dropped++;
  }
  D.B.length = 0; keep.forEach(b => { b.bb = bbox(b.p); D.B.push(b); });
  console.log(`[world] footprints clear of roads: ${D.B.length} kept, ${trimStats.shrunk} shrunk, ${trimStats.dropped} dropped`);
}

// Spawn: middle of the widest long straight primary/secondary road, facing along it, with >= 150 m clear ahead.
export function findSpawn() {
  const S = SETTINGS.slice && SETTINGS.slice.spawn;            // the slice is the stretch of street with the most shop fronts (settings.js)
  if (S) { const sp = { x: S.x + Math.sin(S.a) * S.lane, y: S.y - Math.cos(S.a) * S.lane, a: S.a }; console.log(`[world] spawn in the slice at ${Math.round(sp.x)},${Math.round(sp.y)}`); return sp; }
  let best = null;
  for (const r of D.R) {
    if (!/primary|secondary|trunk|tertiary/.test(r.t) || /link/.test(r.t)) continue;
    const w = roadWidth(r), p = r.p;
    let i = 0;
    while (i < p.length - 1) {                       // straight run: consecutive segments within 10 degrees
      let j = i + 1, len = Math.hypot(p[j][0] - p[i][0], p[j][1] - p[i][1]); const a0 = Math.atan2(p[j][1] - p[i][1], p[j][0] - p[i][0]);
      while (j < p.length - 1) {
        const a = Math.atan2(p[j + 1][1] - p[j][1], p[j + 1][0] - p[j][0]); let d = Math.abs(a - a0); d = Math.min(d, 6.2832 - d);
        if (d > 0.17) break; len += Math.hypot(p[j + 1][0] - p[j][0], p[j + 1][1] - p[j][1]); j++;
      }
      if (len >= 160) {
        const mx = (p[i][0] + p[j][0]) / 2, my = (p[i][1] + p[j][1]) / 2, ang = Math.atan2(p[j][1] - p[i][1], p[j][0] - p[i][0]);
        const score = w * 1000 + Math.min(len, 600);
        if (!best || score > best.score) best = { score, x: mx, y: my, a: ang, w, ow: r.ow === 'yes', len };
      }
      i = j;
    }
  }
  if (!best) return { x: D.R[0].p[0][0], y: D.R[0].p[0][1], a: 0 };
  const clearAhead = a => { for (let d = 4; d <= 150; d += 4) if (hitsBuilding(best.x + Math.cos(a) * d, best.y + Math.sin(a) * d)) return d; return 150; };
  if (clearAhead(best.a + Math.PI) > clearAhead(best.a)) best.a += Math.PI;
  const off = best.ow ? 0 : best.w / 4;               // drive on the right-hand lane
  const sp = { x: best.x + Math.sin(best.a) * off, y: best.y - Math.cos(best.a) * off, a: best.a };
  console.log(`[world] spawn on ${best.w} m road, straight run ${Math.round(best.len)} m, clear ahead ${clearAhead(best.a)} m`);
  return sp;
}

// add every world feature here (one add... function per feature, called from buildWorld)
export function buildWorld(scene) {
  trimBuildings();                        // footprints first: ground raster and collision use the trimmed list
  addInfill();                            // infill shop buildings 3 m behind the kerb where the slice street has gaps (infill.js)
  findLots();                             // empty blocks become parks, plazas or fenced sites (lots.js); before the ground raster
  buildGround(scene); addBuildings(scene, SETTINGS.slice.spawn); buildLotProps(scene); // ground.js: terrain, road surface, pavements, kerbs, paint; buildings.js: tiles + far skyline
  addStreetProps(scene);                  // lamps, trees, stops, bollards, bins, cables
}
