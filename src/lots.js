// Empty blocks (card bs2). The OSM data leaves some blocks with nothing on them, which used to draw as one flat brown slab. They are found from the data
// (cells of 4 m that are enclosed by streets but 8 m clear of every building and every park), cut into rectangles, and each rectangle becomes a real thing,
// chosen by a hash of its place so it is the same every visit:
//   PARK  - grass, two crossing paths, trees (it is added to D.P so ground.js paints grass and street-props.js plants trees)
//   PLAZA - paved square (ground.js paints the pavement texture), a ring of planter trees at the corners
//   SITE  - fenced construction site: blue hoarding, a gate, a site cabin, spoil heaps, stacked pipes, a tower crane on the big ones
// MATERIALS: painted corrugated hoarding (rough 0.6), site cabin white steel, spoil = damp brown earth, crane = yellow-painted lattice steel.
// LIGHT: day = scene sun / hemi through the facade colour; no night lights except the crane's red lamp (blinks with the tower lamps).
import * as T from '../vendor/three.module.min.js';
import { D, roadDist, bboxOf, insidePoly } from './world.js';
import { ground } from './world.js';
import { onTick, registerLight } from './daycycle.js';
import { mergeGeometries, mulberry32 } from './geom.js';

const CELL = 4, MIN_AREA = 1500, MIN_SIDE = 22;
export const lotStats = { found: 0, park: 0, plaza: 0, site: 0, area: 0 };

function detectLots(old) {   // wide1: old = measure the blocks against the OLD (pre-widening) street widths, so each block keeps the kind (park / plaza / site) it had
  let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
  for (const b of D.B) for (const q of b.p) { x0 = Math.min(x0, q[0]); x1 = Math.max(x1, q[0]); y0 = Math.min(y0, q[1]); y1 = Math.max(y1, q[1]); }
  x0 = Math.floor((x0 - 60) / CELL) * CELL; y0 = Math.floor((y0 - 60) / CELL) * CELL;
  const W = Math.ceil((x1 + 60 - x0) / CELL), H = Math.ceil((y1 + 60 - y0) / CELL), N = W * H, cx = i => x0 + (i % W + 0.5) * CELL, cy = i => y0 + (Math.floor(i / W) + 0.5) * CELL;
  const blocked = new Uint8Array(N), near = new Int16Array(N).fill(-1);   // near: BFS distance (cells) to the nearest street
  const fillPoly = (poly, v) => { const bb = bboxOf(poly); for (let j = Math.max(0, Math.floor((bb[1] - y0) / CELL)); j <= Math.min(H - 1, Math.floor((bb[3] - y0) / CELL)); j++) for (let i = Math.max(0, Math.floor((bb[0] - x0) / CELL)); i <= Math.min(W - 1, Math.floor((bb[2] - x0) / CELL)); i++) if (insidePoly(x0 + (i + 0.5) * CELL, y0 + (j + 0.5) * CELL, poly)) blocked[j * W + i] = v; };
  for (const b of D.B) fillPoly(b.p, 1);
  for (const p of D.P) fillPoly(p, 1);
  // dilate buildings and parks by 2 cells (8 m)
  const dil = new Uint8Array(blocked); for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) if (blocked[j * W + i]) for (let dj = -2; dj <= 2; dj++) for (let di = -2; di <= 2; di++) { const a = i + di, b = j + dj; if (a >= 0 && b >= 0 && a < W && b < H) dil[b * W + a] = 1; }
  // streets: carriageway + pavement + 4 m
  const q = []; for (let i = 0; i < N; i++) if (roadDist(cx(i), cy(i), false, old) < 7) { dil[i] = 1; near[i] = 0; q.push(i); }
  for (let h = 0; h < q.length; h++) { const i = q[h], d = near[i]; if (d >= 16) continue; for (const k of [i - 1, i + 1, i - W, i + W]) if (k >= 0 && k < N && near[k] < 0 && Math.abs((k % W) - (i % W)) <= 1) { near[k] = d + 1; q.push(k); } }
  const free = new Uint8Array(N); for (let i = 0; i < N; i++) free[i] = !dil[i] && near[i] >= 0 ? 1 : 0;   // enclosed by streets (within 64 m of one), clear of buildings and parks
  // components -> rectangles (largest empty rectangle by histogram, up to 3 per component)
  const seen = new Uint8Array(N), lots = [];
  for (let s = 0; s < N; s++) {
    if (!free[s] || seen[s]) continue;
    const comp = [s]; seen[s] = 1; for (let h = 0; h < comp.length; h++) { const i = comp[h]; for (const k of [i - 1, i + 1, i - W, i + W]) if (k >= 0 && k < N && free[k] && !seen[k] && Math.abs((k % W) - (i % W)) <= 1) { seen[k] = 1; comp.push(k); } }
    if (comp.length * CELL * CELL < MIN_AREA) continue;
    const mask = new Set(comp);
    for (let rep = 0; rep < 3; rep++) {
      let best = null; const hs = new Int32Array(W);
      let jMin = 1e9, jMax = -1; for (const i of mask) { const j = Math.floor(i / W); if (j < jMin) jMin = j; if (j > jMax) jMax = j; }
      for (let j = jMin; j <= jMax; j++) {
        for (let i = 0; i < W; i++) hs[i] = mask.has(j * W + i) ? hs[i] + 1 : 0;
        const st = []; for (let i = 0; i <= W; i++) { const h = i < W ? hs[i] : 0; let start = i; while (st.length && st[st.length - 1][1] >= h) { const [si, sh] = st.pop(); const area = sh * (i - si); if (area > (best ? best.area : 0)) best = { area, i0: si, i1: i - 1, j0: j - sh + 1, j1: j }; start = si; } st.push([start, h]); }
      }
      if (!best || best.area * CELL * CELL < MIN_AREA || Math.min(best.i1 - best.i0 + 1, best.j1 - best.j0 + 1) * CELL < MIN_SIDE) break;
      for (let j = best.j0; j <= best.j1; j++) for (let i = best.i0; i <= best.i1; i++) mask.delete(j * W + i);
      // grow by 3 m each way so the lot meets the pavement edge
      const g = 3, X0 = x0 + best.i0 * CELL - g, X1 = x0 + (best.i1 + 1) * CELL + g, Y0 = y0 + best.j0 * CELL - g, Y1 = y0 + (best.j1 + 1) * CELL + g;
      lots.push({ x0: X0, x1: X1, y0: Y0, y1: Y1, poly: [[X0, Y0], [X1, Y0], [X1, Y1], [X0, Y1]], area: (X1 - X0) * (Y1 - Y0) });
    }
  }
  return lots;
}
export function findLots() {
  const lots = detectLots(false), was = detectLots(true);   // wide1: widening the streets moved every block edge by a few metres and the place-hash flipped park / plaza / site at random; a block now takes the hash of the block it grew from
  for (const l of lots) { let best = null, bd = 1e9; const cx = (l.x0 + l.x1) / 2, cy = (l.y0 + l.y1) / 2; for (const o of was) { const d = Math.hypot((o.x0 + o.x1) / 2 - cx, (o.y0 + o.y1) / 2 - cy); if (d < bd) { bd = d; best = o; } } l.src = best && bd < 30 ? best : l; }
  D.L = []; D.paths = [];
  for (const l of lots) {
    const h = l.src, roll = mulberry32(Math.imul(Math.floor(h.x0 * 7 + h.y0 * 13) | 0, 2654435761) ^ 0x10751)(), small = h.area < 2600;
    l.kind = roll < 0.4 ? 'park' : roll < (small ? 1.01 : 0.66) ? 'plaza' : 'site';
    D.L.push(l); lotStats[l.kind]++; lotStats.area += l.area;
    if (l.kind === 'park') {
      l.poly.lot = true; D.P.push(l.poly);
      const m = 3; D.paths.push([[l.x0 + m, l.y0 + m], [l.x1 - m, l.y1 - m]], [[l.x0 + m, l.y1 - m], [l.x1 - m, l.y0 + m]]);   // two crossing paths
    }
  }
  lotStats.found = lots.length;
  console.log(`[lots] ${lots.length} empty blocks found: ${lotStats.park} parks, ${lotStats.plaza} plazas, ${lotStats.site} fenced sites (${Math.round(lotStats.area)} m2)`);
}

// ---- props: plaza planters, site hoarding / cabin / spoil / crane (one vertex-coloured mesh) ----
const parts = [];
const col = (g, c) => { const k = new T.Color(c), n = g.attributes.position.count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) { a[i * 3] = k.r; a[i * 3 + 1] = k.g; a[i * 3 + 2] = k.b; } g.setAttribute('color', new T.BufferAttribute(a, 3)); return g; };
const put = (g, c, x, y, z, ry = 0) => { g = g.index ? g.toNonIndexed() : g; g.rotateY(ry); g.translate(x, y, z); parts.push(col(g, c)); };
const box = (w, h, d, c, x, y, z, ry = 0) => put(new T.BoxGeometry(w, h, d), c, x, y + h / 2, z, ry);

export function buildLotProps(scene) {
  let sites = 0, planters = 0;
  for (const l of D.L) {
    const rng = mulberry32(Math.imul(Math.floor(l.x0 * 11 + l.y1 * 5) | 0, 2246822519) ^ 0x51), mx = (l.x0 + l.x1) / 2, my = (l.y0 + l.y1) / 2;
    if (l.kind === 'plaza') {
      for (const [px, py] of [[l.x0 + 4, l.y0 + 4], [l.x1 - 4, l.y0 + 4], [l.x1 - 4, l.y1 - 4], [l.x0 + 4, l.y1 - 4], [mx, my]]) {   // raised planter, low shrub, a lamp-height pole
        const gy = ground(px, py); put(new T.CylinderGeometry(1.5, 1.6, 0.5, 8), 0xb9b4a6, px, gy + 0.25, -py); put(new T.SphereGeometry(1.15, 6, 4), 0x3f7a3c, px, gy + 0.85, -py); planters++;
      }
      for (let k = 0; k < 4; k++) { const px = mx + (rng() - 0.5) * (l.x1 - l.x0) * 0.5, py = my + (rng() - 0.5) * (l.y1 - l.y0) * 0.5, gy = ground(px, py); box(2.2, 0.5, 0.6, 0x7d6a56, px, gy, -py, rng() * 3); }   // benches
    } else if (l.kind === 'site') {
      sites++;
      const cols = [0x2f5f9e, 0xe9e6dc], gate = 0;
      const run = (xa, ya, xb, yb) => {   // one blue hoarding board and a white top rail along a straight run (a few tris, not a box per panel)
        const L = Math.hypot(xb - xa, yb - ya); if (L < 1) return; const ang = Math.atan2(yb - ya, xb - xa), px = (xa + xb) / 2, py = (ya + yb) / 2, gy = Math.max(ground(xa, ya), ground(xb, yb), ground(px, py));
        box(L, 2.4, 0.12, cols[0], px, gy - 0.5, -py, -ang); box(L + 0.05, 0.14, 0.2, cols[1], px, gy + 1.9, -py, -ang);
      };
      const wall = (xa, ya, xb, yb, gap) => { if (!gap) return run(xa, ya, xb, yb); const t0 = 0.43, t1 = 0.57, ax = xa + (xb - xa) * t0, ay = ya + (yb - ya) * t0, bx = xa + (xb - xa) * t1, by = ya + (yb - ya) * t1; run(xa, ya, ax, ay); run(bx, by, xb, yb); box(0.4, 2.8, 0.4, cols[1], ax, ground(ax, ay) - 0.3, -ay); box(0.4, 2.8, 0.4, cols[1], bx, ground(bx, by) - 0.3, -by); };
      const g = 2;   // pull the fence in from the lot edge so it stands on the plot, not the pavement
      wall(l.x0 + g, l.y0 + g, l.x1 - g, l.y0 + g, false); wall(l.x1 - g, l.y0 + g, l.x1 - g, l.y1 - g, false); wall(l.x1 - g, l.y1 - g, l.x0 + g, l.y1 - g, true); wall(l.x0 + g, l.y1 - g, l.x0 + g, l.y0 + g, false);
      const cx0 = l.x0 + 8 + rng() * 6, cy0 = l.y0 + 8 + rng() * 6, gyc = ground(cx0, cy0);
      box(6, 2.5, 2.5, 0xeeece4, cx0, gyc, -cy0); box(6.1, 0.4, 2.6, 0x2f5f9e, cx0, gyc + 1.1, -cy0); box(6.2, 0.15, 2.7, 0x9a9a98, cx0, gyc + 2.5, -cy0);   // cabin
      box(2.4, 2.3, 2.3, 0xeeece4, cx0 + 7, gyc, -cy0 - 0.5);
      for (let k = 0; k < 3; k++) { const px = mx + (rng() - 0.3) * (l.x1 - l.x0) * 0.4, py = my + (rng() - 0.5) * (l.y1 - l.y0) * 0.5, gy = ground(px, py); put(new T.ConeGeometry(3 + rng() * 2.5, 2 + rng() * 1.6, 9), 0x6d5640, px, gy + 1.1, -py); }   // spoil heaps
      for (let k = 0; k < 6; k++) { const px = l.x1 - 10 - (k % 3) * 1.1, py = l.y0 + 9 + (k / 3 | 0) * 1.0, gy = ground(px, py); put(new T.CylinderGeometry(0.45, 0.45, 6, 6).rotateZ(1.5708), 0x8a8e90, px, gy + 0.5 + (k / 3 | 0) * 0.75, -py, 0.2); }   // stacked pipes
      if (l.area > 5000) {   // tower crane: lattice mast, slewing jib with counterweight, hook line, red lamp
        const px = mx + (l.x1 - l.x0) * 0.2, py = my, gy = ground(px, py), H = 46;
        for (const [a, b] of [[-0.7, -0.7], [0.7, -0.7], [0.7, 0.7], [-0.7, 0.7]]) box(0.22, H, 0.22, 0xe8b820, px + a, gy, -py + b);
        for (let y = 2; y < H; y += 3) { box(1.7, 0.1, 0.1, 0xe8b820, px, gy + y, -py - 0.7); box(1.7, 0.1, 0.1, 0xe8b820, px, gy + y, -py + 0.7); }
        box(34, 0.9, 0.9, 0xe8b820, px + 8, gy + H + 1, -py); box(2.6, 2.2, 2.4, 0x5a5e62, px - 7, gy + H - 0.2, -py); box(3, 3, 3, 0xd8d4c8, px - 12, gy + H + 0.5, -py); box(0.06, 14, 0.06, 0x303030, px + 18, gy + H - 13, -py);
      }
    }
  }
  if (!parts.length) return;
  const g = mergeGeometries(parts), colors = new Float32Array(g.attributes.position.count * 3); let o = 0;
  for (const p of parts) { colors.set(p.attributes.color.array, o); o += p.attributes.color.array.length; }
  g.setAttribute('color', new T.BufferAttribute(colors, 3));
  const mat = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, metalness: 0.05 });
  onTick(st => mat.color.copy(st.facadeColor).multiplyScalar(1.5).addScalar(0.18));
  const m = new T.Mesh(g, mat); m.name = 'lot-props'; m.userData.noShadow = true; scene.add(m);   // no shadow caster: a fence casting onto its own lot is not worth the second pass
  console.log(`[lots] props: ${sites} sites, ${planters} planters, ${g.attributes.position.count / 3 | 0} triangles`);
}
