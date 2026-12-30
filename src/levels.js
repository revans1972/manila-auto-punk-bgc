// Map levels (card bridges1): data + maths only, no meshes (the meshes are in levelmesh.js).
// What the OSM pull has in the loaded area (counts in data/level-counts.json): ONE road underpass (tunnel=yes layer -1, Carlos P. Garcia Avenue),
// footbridges (bridge=yes on footway/pedestrian ways) and no road flyover. A road in a tunnel or a footbridge that crosses a carriageway is taken
// OUT of D.R (so ground paint, kerbs, props, signs and walkers never treat it as a ground road) and kept in D.RL; the road graph (traffic, nav, map)
// adds the tunnel back with D.RL.
//
// Vehicle height: driveY(x, y, hint) is the surface a vehicle on level `hint` stands on (tunnel floor or ground). A vehicle in an open ramp or on the
// floor is the tunnel's; above the covered part (26th Street crosses over it) it keeps the level it came with. Nobody changes level except by the ramp.
import { SETTINGS } from './settings.js';

const D = window.BGC.city;
const LS = SETTINGS.levels, TS = LS.tunnel, BS = LS.bridge;
const WALK = /footway|path|steps|pedestrian|cycleway/;
let WIDTH = null; export function setWidth(f) { WIDTH = f; }   // wide1: world.js hands over roadWidth, so the underpass and footbridge piers follow the widened carriageways
const CARRIAGE_W = r => WIDTH ? WIDTH(r) : /motorway|trunk|primary/.test(r.t) ? 14 : /secondary/.test(r.t) ? 11 : /tertiary/.test(r.t) ? 10 : /service|track/.test(r.t) ? 4 : 8;

let gnd = (x, y) => 0;
export const setGround = fn => { gnd = fn; };

const segDist = (px, py, a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy || 1; let t = ((px - a[0]) * dx + (py - a[1]) * dy) / l2; t = t < 0 ? 0 : t > 1 ? 1 : t; return Math.hypot(px - a[0] - dx * t, py - a[1] - dy * t); };

// ---------- split the level ways out of D.R ----------
export const LV = { tunnels: [], bridges: [], skipped: [], passages: [], ways: [], covered: [] };
const inPoly = (x, y, P) => { let c = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) if ((P[i][1] > y) !== (P[j][1] > y) && x < (P[j][0] - P[i][0]) * (y - P[i][1]) / (P[j][1] - P[i][1]) + P[i][0]) c = !c; return c; };
/** is the map point (x, y) inside a building footprint, or within `tol` m of one? (skywalks run into towers) */
function nearBuilding(x, y, tol) { for (const bl of D.B) { const P = bl.p; let mnx = 1e9, mxx = -1e9, mny = 1e9, mxy = -1e9; for (const q of P) { mnx = Math.min(mnx, q[0]); mxx = Math.max(mxx, q[0]); mny = Math.min(mny, q[1]); mxy = Math.max(mxy, q[1]); } if (x < mnx - tol || x > mxx + tol || y < mny - tol || y > mxy + tol) continue; if (inPoly(x, y, P)) return bl; for (let k = 0; k < P.length; k++) if (segDist(x, y, P[k], P[(k + 1) % P.length]) < tol) return bl; } return null; }
(function split() {
  const surface = D.R.filter(r => !WALK.test(r.t) && !r.tn && !r.br && r.p.length >= 2);
  const keep = []; D.RL = [];
  D.R.forEach((r, idx) => {
    const wlen = () => { let L = 0; for (let i = 0; i < r.p.length - 1; i++) L += Math.hypot(r.p[i + 1][0] - r.p[i][0], r.p[i + 1][1] - r.p[i][1]); return L; };
    const way = (kind, status, reason) => LV.ways.push({ i: idx, t: r.t, name: r.n || '', br: r.br || '', tn: r.tn || '', ly: r.ly || 0, L: Math.round(wlen()), at: r.p[0].map(Math.round), kind, status, reason });
    if (r.tn === 'yes' && !WALK.test(r.t) && r.p.length >= 2) {   // road underpass
      let L = 0; const cum = [0]; for (let i = 0; i < r.p.length - 1; i++) { L += Math.hypot(r.p[i + 1][0] - r.p[i][0], r.p[i + 1][1] - r.p[i][1]); cum.push(L); }
      // the depth curve: smoothstep ramp of `ramp` m at each end; the cover (slab) starts where the floor is `cover` m down
      let lo = 0, hi = 1; for (let k = 0; k < 30; k++) { const m = (lo + hi) / 2; (m * m * (3 - 2 * m) * TS.depth < TS.cover) ? lo = m : hi = m; }
      const coverS = hi * TS.ramp;
      LV.tunnels.push({ id: LV.tunnels.length, r, name: r.n || 'underpass', p: r.p, cum, L, coverS, ow: r.ow }); D.RL.push(r); way('road underpass', 'built', 'cut-and-cover, ramps both ends, traffic uses it'); return;
    }
    if ((r.tn === 'building_passage' || r.tn === 'yes') && WALK.test(r.t) && r.p.length >= 2) {   // bridges2: footway through / under a building: the facade portals are built (levelmesh.js); the way itself stays a ground footway
      const hits = []; let nb = 0;
      for (let i = 0; i < r.p.length - 1; i++) for (const [A, B] of [[r.p[i], r.p[i + 1]], [r.p[i + 1], r.p[i]]]) {   // from outside A to inside B
        for (const bl of D.B) {
          const P = bl.p; let hit = null;
          for (let k = 0; k < P.length && !hit; k++) { const c = P[k], d = P[(k + 1) % P.length], ex = d[0] - c[0], ey = d[1] - c[1], rx = B[0] - A[0], ry = B[1] - A[1], den = rx * ey - ry * ex; if (Math.abs(den) < 1e-6) continue; const u = ((c[0] - A[0]) * ey - (c[1] - A[1]) * ex) / den, v = ((c[0] - A[0]) * ry - (c[1] - A[1]) * rx) / den; if (u > -0.001 && u < 0.5 && v > -0.001 && v < 1.001) { const l = Math.hypot(ex, ey); hit = { x: A[0] + rx * u, y: A[1] + ry * u, tx: ex / l, ty: ey / l, bl }; } }
          if (!hit) continue;
          let nx = -hit.ty, ny = hit.tx; if (nx * (A[0] - B[0]) + ny * (A[1] - B[1]) < 0) { nx = -nx; ny = -ny; }   // outward normal: against the way in
          hit.nx = nx; hit.ny = ny; hits.push(hit); nb++;
        }
      }
      if (!hits.length) {   // both ends of the way lie inside (or on) a footprint: put an entrance on the nearest facade edge to each end
        for (const e of [r.p[0], r.p[r.p.length - 1]]) {
          let best = null;
          for (const bl of D.B) { const P = bl.p; for (let k = 0; k < P.length; k++) { const c = P[k], d = P[(k + 1) % P.length], ex = d[0] - c[0], ey = d[1] - c[1], l2 = ex * ex + ey * ey || 1; let t = ((e[0] - c[0]) * ex + (e[1] - c[1]) * ey) / l2; t = Math.max(0.05, Math.min(0.95, t)); const px = c[0] + ex * t, py = c[1] + ey * t, dd = Math.hypot(e[0] - px, e[1] - py); if (dd < 14 && (!best || dd < best.dd)) { const l = Math.sqrt(l2); let nx = -ey / l, ny = ex / l; if (inPoly(px + nx * 0.6, py + ny * 0.6, P)) { nx = -nx; ny = -ny; } best = { dd, x: px, y: py, tx: ex / l, ty: ey / l, nx, ny, bl }; } } }
          if (best) { hits.push(best); nb++; }
        }
      }
      LV.passages.push({ id: LV.passages.length, r, idx, name: r.tn === 'yes' ? 'footway underpass' : 'building passage', L: wlen(), hits, ly: r.ly || 0 });
      way(r.tn === 'yes' ? 'footway underpass (under a building)' : 'building passage', hits.length ? 'built' : 'not built', hits.length ? hits.length + ' facade portal(s) with entrance hall; the hall is drawn on the facade, the building itself is solid (not walkable)' : 'no facade crossing found in the data');
      keep.push(r); return;
    }
    if (r.br && WALK.test(r.t) && r.p.length >= 2) {   // footbridge / skywalk
      const occ = []; let L = wlen(), l0 = 0, sIn = 1e9, sOut = -1e9;
      for (let i = 0; i < r.p.length - 1; i++) {
        const a = r.p[i], b = r.p[i + 1], l = Math.hypot(b[0] - a[0], b[1] - a[1]);
        for (let u = 0; u < l; u += 0.5) {
          const px = a[0] + (b[0] - a[0]) * u / l, py = a[1] + (b[1] - a[1]) * u / l; let hit = false;
          for (const q of surface) { const hw = CARRIAGE_W(q) / 2 + BS.margin; for (let k = 0; k < q.p.length - 1; k++) if (segDist(px, py, q.p[k], q.p[k + 1]) < hw) { hit = true; break; } if (hit) break; }
          occ.push([l0 + u, hit]); if (hit) { sIn = Math.min(sIn, l0 + u); sOut = Math.max(sOut, l0 + u); }
        }
        l0 += l;
      }
      if (L < 3) { way('footbridge stub', 'not built', 'only ' + L.toFixed(1) + ' m long: a stub of steps at the joint where neighbouring ways meet; too short for a deck. The neighbouring bridge already spans that spot'); keep.push(r); return; }
      const cross = sOut > sIn;
      const bld = [nearBuilding(r.p[0][0], r.p[0][1], 1.8), nearBuilding(r.p[r.p.length - 1][0], r.p[r.p.length - 1][1], 1.8)];
      LV.bridges.push({ id: LV.bridges.length, r, idx, p: r.p, L, sIn: cross ? sIn : 0, sOut: cross ? sOut : L, cross, kind: cross ? 'road' : 'walk', occ, endIn: [!!bld[0], !!bld[1]], endBld: bld, name: 'Footbridge ' + (LV.bridges.length + 1) }); D.RL.push(r);
      way(cross ? 'footbridge over a carriageway' : 'elevated walkway', 'built', cross ? 'deck ' + BS.clear + ' m over the road, stairs both ends' : 'deck ' + BS.walkClear + ' m over the ground, stairs at the free ends');
      return;
    }
    if (r.cv && WALK.test(r.t) || r.cv && r.t === 'service') { LV.covered.push({ r, idx, L: wlen() }); way('covered way', 'built', 'roofed arcade drawn over the way'); keep.push(r); return; }
    keep.push(r);
  });
  D.R = keep;
})();

// ---------- tunnels ----------
const depthAt = (t, s) => { const m = Math.min(s, t.L - s), u = Math.max(0, Math.min(1, m / TS.ramp)); return TS.depth * u * u * (3 - 2 * u); };
export const tunnelDepth = depthAt;
/** nearest tunnel centre line within maxLat of (x, y): { t, s, lat (abs), cx, cy (centre-line point), tx, ty (unit tangent), d (depth m), open } or null */
export function tunnelAt(x, y, maxLat = TS.hw + 0.5) {
  let best = null;
  for (const t of LV.tunnels) {
    const P = t.p;
    for (let i = 0; i < P.length - 1; i++) {
      const a = P[i], b = P[i + 1], dx = b[0] - a[0], dy = b[1] - a[1], l = t.cum[i + 1] - t.cum[i], u = ((x - a[0]) * dx + (y - a[1]) * dy) / (l * l);
      if ((i === 0 && u < 0) || (i === P.length - 2 && u > 1)) continue;
      const uc = u < 0 ? 0 : u > 1 ? 1 : u, cx = a[0] + dx * uc, cy = a[1] + dy * uc, lat = Math.hypot(x - cx, y - cy);
      if (lat < maxLat && (!best || lat < best.lat)) best = { t, s: t.cum[i] + uc * l, lat, cx, cy, tx: dx / l, ty: dy / l };
    }
  }
  if (best) { best.d = depthAt(best.t, best.s); best.open = best.s < best.t.coverS || best.s > best.t.L - best.t.coverS; }
  return best;
}
export const tunnelFloor = q => gnd(q.cx, q.cy) - q.d;
/** the surface a vehicle at (x, y) stands on, given the height it had a moment ago */
export function driveY(x, y, hint) {
  const g = gnd(x, y);
  if (!LV.tunnels.length) return g;
  const q = tunnelAt(x, y, TS.hw + 0.05); if (!q || q.d < 0.04) return g;
  const fl = tunnelFloor(q);
  if (q.open) return fl;   // open ramp: only the floor exists here
  if (hint === undefined) return g;
  return Math.abs(hint - fl) < Math.abs(hint - g) ? fl : g;
}
/** force the tunnel floor (traffic on a tunnel edge) */
export function floorY(x, y) { const q = tunnelAt(x, y, TS.hw + 2); return q ? tunnelFloor(q) : gnd(x, y); }
/** is a body point at (x, y) held back by the tunnel? floor level: the walls; ground level: the open cut (nobody drives off a lip into it) */
export function levelBlocked(x, y, hint) {
  if (!LV.tunnels.length) return false;
  const q = tunnelAt(x, y, TS.hw + TS.wall + 0.3); if (!q || q.d < 0.3) return false;
  const g = gnd(x, y), fl = tunnelFloor(q), onFloor = Math.abs(hint - fl) < Math.abs(hint - g);
  if (onFloor) return q.lat > TS.hw - 0.12;
  return q.open && q.d > 0.6 && q.lat < TS.hw + TS.wall;
}
/** the camera must stay under the tunnel ceiling: highest y it may sit at (Infinity outside) */
export function camCap(x, y, y0) {
  const q = tunnelAt(x, y, TS.hw + 1.5); if (!q || q.open || q.d < TS.clear) return Infinity;
  return tunnelFloor(q) + TS.clear - 0.45;
}
export const inTunnel = (x, y) => { const q = tunnelAt(x, y, TS.hw); return q && q.d > 0.5 ? q : null; };
/** the open (no roof) stretches as straight pieces for the terrain cut: [ax, ay, bx, by, first, last] in map metres */
export function holePieces() {
  const out = [];
  for (const t of LV.tunnels) for (const [s0, s1] of [[1.2, t.coverS], [t.L - t.coverS, t.L - 1.2]]) {
    const n = Math.max(1, Math.ceil((s1 - s0) / 5)); let prev = null;
    for (let k = 0; k <= n; k++) { const s = s0 + (s1 - s0) * k / n, q = pointAt(t, s); if (prev) out.push([prev[0], prev[1], q[0], q[1]]); prev = q; }
  }
  return out;
}
export function pointAt(t, s) {
  s = Math.max(0, Math.min(t.L, s)); let i = 0; while (i < t.cum.length - 2 && t.cum[i + 1] < s) i++;
  const a = t.p[i], b = t.p[i + 1], l = t.cum[i + 1] - t.cum[i], u = (s - t.cum[i]) / l;
  return [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, (b[0] - a[0]) / l, (b[1] - a[1]) / l];
}

// ---------- footbridges: sampled path, deck height profile, stairs ----------
/** fills b.at(s) (path with a straight extension of E m past both ends, s negative before the way start), b.sA/b.sB (deck start/end), b.topAt(s) (deck top y),
 *  b.stairA / b.stairB = [{s, top}] treads running away from the deck, b.piers = [s], b.e0/e1 (foot of the stairs), b.fail (why no landing was possible) */
export function prepareBridge(b) {
  if (b.ready) return b; b.ready = true;
  const E = 40, P = b.p, a0 = P[0], a1 = P[1], z0 = P[P.length - 2], z1 = P[P.length - 1];
  const l0 = Math.hypot(a1[0] - a0[0], a1[1] - a0[1]) || 1, l1 = Math.hypot(z1[0] - z0[0], z1[1] - z0[1]) || 1;
  const poly = [[a0[0] - (a1[0] - a0[0]) / l0 * E, a0[1] - (a1[1] - a0[1]) / l0 * E], ...P, [z1[0] + (z1[0] - z0[0]) / l1 * E, z1[1] + (z1[1] - z0[1]) / l1 * E]];
  const cum = [-E]; for (let i = 0; i < poly.length - 1; i++) cum.push(cum[i] + Math.hypot(poly[i + 1][0] - poly[i][0], poly[i + 1][1] - poly[i][1]));
  const at = s => { let i = 0; while (i < poly.length - 2 && cum[i + 1] < s) i++; const l = cum[i + 1] - cum[i] || 1, u = (s - cum[i]) / l; return [poly[i][0] + (poly[i + 1][0] - poly[i][0]) * u, poly[i][1] + (poly[i + 1][1] - poly[i][1]) * u, (poly[i + 1][0] - poly[i][0]) / l, (poly[i + 1][1] - poly[i][1]) / l]; };
  b.at = at; b.s0 = -E; b.s1 = cum[cum.length - 1];
  const hw = BS.hw;
  // is the deck footprint at s over a carriageway (with margin)?
  const occAt = (s, extra = 0) => { const q = at(s); for (const r of D.R) { if (WALK.test(r.t) || r.p.length < 2) continue; const hwr = CARRIAGE_W(r) / 2 + BS.margin + extra; for (let k = 0; k < r.p.length - 1; k++) if (segDist(q[0], q[1], r.p[k], r.p[k + 1]) < hwr) return true; } return false; };
  const gAt = s => { const q = at(s); return Math.max(gnd(q[0], q[1]), gnd(q[0] - q[3] * hw, q[1] + q[2] * hw), gnd(q[0] + q[3] * hw, q[1] - q[2] * hw)); };
  const pad = 2.5; let sA, sB;
  if (b.cross) { sA = Math.max(b.s0, b.sIn - pad); sB = Math.min(b.s1, b.sOut + pad); } else { sA = 0; sB = b.L; }
  // deck height profile
  const buildProfile = () => {
    const n = Math.max(1, Math.ceil(sB - sA)), step = (sB - sA) / n, hs = [];
    if (b.cross) { let gmax = -1e9; for (let s = sA; s <= sB + 1e-6; s += 1) gmax = Math.max(gmax, gAt(s)); b.top = gmax + BS.clear + BS.thick; for (let i = 0; i <= n; i++) hs.push(b.top); }
    else {
      const g = []; for (let i = 0; i <= n; i++) g.push(gAt(sA + i * step));
      for (let i = 0; i <= n; i++) { let m = -1e9; for (let k = Math.max(0, i - 4); k <= Math.min(n, i + 4); k++) m = Math.max(m, g[k]); hs.push(m + BS.walkClear + BS.thick); }
      const lim = 0.07 * step; for (let i = 1; i <= n; i++) hs[i] = Math.max(hs[i], hs[i - 1] - lim); for (let i = n - 1; i >= 0; i--) hs[i] = Math.max(hs[i], hs[i + 1] - lim);
      b.top = Math.max(...hs);
    }
    b.sA = sA; b.sB = sB; b.prof = { n, step, hs };
    b.topAt = s => { const u = Math.max(0, Math.min(n, (s - sA) / step)), i = Math.min(n - 1, Math.floor(u)), f = u - i; return n < 1 ? hs[0] : hs[i] + (hs[i + 1] - hs[i]) * f; };
  };
  // stairs down either side until the tread meets the ground; the landing must not stand in a carriageway
  const stairs = (dir, s0) => { const out = []; const hTop = b.topAt(dir < 0 ? sA : sB); for (let i = 1; i < 400; i++) { const s = s0 + dir * i * BS.run; if (s < b.s0 || s > b.s1) return null; const q = at(s), top = hTop - i * BS.rise, g = gnd(q[0], q[1]); if (top <= g + 0.2) { out.push({ s, top: Math.max(top, g + 0.05) }); break; } out.push({ s, top }); } return out; };
  const occLat = (s, off, extra) => { const q = at(s), x = q[0] - q[3] * off, y = q[1] + q[2] * off; for (const r of D.R) { if (WALK.test(r.t) || r.p.length < 2) continue; const hwr = CARRIAGE_W(r) / 2 + BS.margin + extra; for (let k = 0; k < r.p.length - 1; k++) if (segDist(x, y, r.p[k], r.p[k + 1]) < hwr) return true; } return false; };
  const stairClear = (list) => !list.some(st => [-hw, 0, hw].some(o => occLat(st.s, o, 0.3)));   // the whole tread width, not only its centre line
  buildProfile();
  b.stairA = []; b.stairB = []; b.fail = '';
  for (const side of [-1, 1]) {
    const endIn = b.endIn[side < 0 ? 0 : 1], key = side < 0 ? 'stairA' : 'stairB';
    if (endIn) continue;   // a skywalk that runs into a tower: the deck ends at the wall, no stairs
    let list = null, tries = 0;
    for (;;) {
      if (side < 0 ? sA <= b.s0 + 1 : sB >= b.s1 - 1) { b.fail = 'no clear ground for stairs within ' + E + ' m of the way end'; break; }
      list = stairs(side, side < 0 ? sA : sB);
      if (list && (!b.cross || stairClear(list))) break;
      if (!b.cross) { b.fail = 'stairs would run off the data'; break; }
      if (side < 0) sA -= 1; else sB += 1; if (++tries > 60) { b.fail = 'stairs land in a carriageway'; break; }
      buildProfile();
    }
    b[key] = list || [];
  }
  b.sA = sA; b.sB = sB;
  const eA = b.stairA.length ? b.stairA[b.stairA.length - 1].s : sA, eB = b.stairB.length ? b.stairB[b.stairB.length - 1].s : sB;
  b.e0 = eA; b.e1 = eB; b.len = eB - eA;
  // piers: crossing deck: one just outside every stretch of carriageway the deck crosses; walkway: every pierGap m. Plus a mid pier in any free gap wider than pierGap
  const occ = s => occAt(s);
  let all = [];
  if (b.cross) {
    const piers = []; let was = false, run0 = 0;
    for (let s = sA; s <= sB; s += 0.5) { const o = occ(s); if (!was && o) run0 = s; if (was && !o) piers.push(run0 - 0.6, s + 0.4); was = o; }
    if (was) piers.push(run0 - 0.6);
    const ps = []; for (const s of piers) if (s >= sA && s <= sB) ps.push(s);
    if (!ps.length) ps.push(sA + 0.5, sB - 0.5);
    ps.sort((u, v) => u - v); all = [ps[0]]; for (let i = 1; i < ps.length; i++) { const g = ps[i] - all[all.length - 1]; if (g > BS.pierGap * 1.6 && !occ((ps[i] + all[all.length - 1]) / 2)) all.push((ps[i] + all[all.length - 1]) / 2); all.push(ps[i]); }
  } else {
    const n = Math.max(1, Math.round((sB - sA) / BS.pierGap)); for (let i = 0; i <= n; i++) all.push(sA + (sB - sA) * i / n);
    if (b.endIn[0]) all.shift(); if (b.endIn[1]) all.pop();
  }
  if (b.cross) {   // twin columns (+-0.9 m off the deck axis): slide each pier along the deck until both columns stand >= 1.6 m clear of every carriageway edge (an oblique road would otherwise clip a column)
    const gapCol = (s, o) => { const q = at(s), x = q[0] - q[3] * o, y = q[1] + q[2] * o; let m = 1e9; for (const r of D.R) { if (WALK.test(r.t) || r.p.length < 2) continue; const hwr = CARRIAGE_W(r) / 2; for (let k = 0; k < r.p.length - 1; k++) m = Math.min(m, segDist(x, y, r.p[k], r.p[k + 1]) - hwr); } return m; };
    all = all.map(s0 => { for (let d = 0; d <= 10; d += 0.4) for (const sg of d ? [1, -1] : [1]) { const s2 = s0 + sg * d; if (s2 < sA + 0.2 || s2 > sB - 0.2) continue; if (Math.min(gapCol(s2, -0.9), gapCol(s2, 0.9), gapCol(s2, 0)) >= 1.6) return s2; } return s0; });
  }
  b.piers = [...new Set(all.map(v => +v.toFixed(1)))];
  return b;
}
/** deck-top height of footbridge b at arc length s (the deck, or the stair), or null off it */
export function bridgeTopAt(b, s) {
  if (s >= b.sA && s <= b.sB) return b.topAt(s);
  const st = s < b.sA ? b.stairA : b.stairB, base = s < b.sA ? b.sA : b.sB;
  const i = Math.floor(Math.abs(s - base) / BS.run - 1e-6) + 1; if (i < 1 || i > st.length) return null; return st[i - 1].top;
}
/** every bridge prepared; ways table filled in with the final status (called once the ground exists) */
export function finalizeLevels() {
  for (const b of LV.bridges) { prepareBridge(b); const w = LV.ways.find(x => x.i === b.idx); if (w) { w.stairsFail = b.fail; w.deck = +b.top.toFixed(2); w.piers = b.piers.length; if (b.fail) { w.status = 'built, stairs not clear'; w.reason += '; ' + b.fail; } } }
  return LV;
}
