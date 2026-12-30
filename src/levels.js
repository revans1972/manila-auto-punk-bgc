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

export const LV = { tunnels: [], bridges: [], skipped: [] };
const segDist = (px, py, a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy || 1; let t = ((px - a[0]) * dx + (py - a[1]) * dy) / l2; t = t < 0 ? 0 : t > 1 ? 1 : t; return Math.hypot(px - a[0] - dx * t, py - a[1] - dy * t); };

// ---------- split the level ways out of D.R ----------
(function split() {
  const surface = D.R.filter(r => !WALK.test(r.t) && !r.tn && !r.br && r.p.length >= 2);
  const keep = []; D.RL = [];
  for (const r of D.R) {
    if (r.tn === 'yes' && !WALK.test(r.t) && r.p.length >= 2) {   // road underpass
      let L = 0; const cum = [0]; for (let i = 0; i < r.p.length - 1; i++) { L += Math.hypot(r.p[i + 1][0] - r.p[i][0], r.p[i + 1][1] - r.p[i][1]); cum.push(L); }
      // the depth curve: smoothstep ramp of `ramp` m at each end; the cover (slab) starts where the floor is `cover` m down
      let lo = 0, hi = 1; for (let k = 0; k < 30; k++) { const m = (lo + hi) / 2; (m * m * (3 - 2 * m) * TS.depth < TS.cover) ? lo = m : hi = m; }
      const coverS = hi * TS.ramp;
      LV.tunnels.push({ id: LV.tunnels.length, r, name: r.n || 'underpass', p: r.p, cum, L, coverS, ow: r.ow }); D.RL.push(r); continue;
    }
    if (r.br && WALK.test(r.t) && r.p.length >= 2) {   // footbridge: only one that really crosses a carriageway is raised
      const occ = []; let L = 0, sIn = 1e9, sOut = -1e9;
      for (let i = 0; i < r.p.length - 1; i++) {
        const a = r.p[i], b = r.p[i + 1], l = Math.hypot(b[0] - a[0], b[1] - a[1]);
        for (let u = 0; u < l; u += 0.5) {
          const px = a[0] + (b[0] - a[0]) * u / l, py = a[1] + (b[1] - a[1]) * u / l; let hit = false;
          for (const q of surface) { const hw = CARRIAGE_W(q) / 2 + BS.margin; for (let k = 0; k < q.p.length - 1; k++) if (segDist(px, py, q.p[k], q.p[k + 1]) < hw) { hit = true; break; } if (hit) break; }
          occ.push([L + u, hit]); if (hit) { sIn = Math.min(sIn, L + u); sOut = Math.max(sOut, L + u); }
        }
        L += l;
      }
      if (sOut > sIn && L > 8 && sIn >= 3 && sOut <= L - 3) { LV.bridges.push({ id: LV.bridges.length, r, p: r.p, L, sIn, sOut, occ, name: 'Footbridge ' + (LV.bridges.length + 1) }); D.RL.push(r); continue; }
      LV.skipped.push({ what: 'bridge ' + r.t, at: r.p[0].map(Math.round), L: Math.round(L), why: sOut > sIn ? (L <= 8 ? 'too short' : 'starts or ends inside a carriageway (junction), not a clean crossing') : 'does not cross a carriageway' });
    }
    keep.push(r);
  }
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
/** fills b.s (sample arc length, negative before the way start), b.x/b.y, b.top (deck top y per sample, absolute), b.steps = [{s, top}] */
export function prepareBridge(b) {
  if (b.ready) return b; b.ready = true;
  const E = 22, P = b.p, a0 = P[0], a1 = P[1], z0 = P[P.length - 2], z1 = P[P.length - 1];
  const l0 = Math.hypot(a1[0] - a0[0], a1[1] - a0[1]) || 1, l1 = Math.hypot(z1[0] - z0[0], z1[1] - z0[1]) || 1;
  const poly = [[a0[0] - (a1[0] - a0[0]) / l0 * E, a0[1] - (a1[1] - a0[1]) / l0 * E], ...P, [z1[0] + (z1[0] - z0[0]) / l1 * E, z1[1] + (z1[1] - z0[1]) / l1 * E]];
  const cum = [-E]; for (let i = 0; i < poly.length - 1; i++) cum.push(cum[i] + Math.hypot(poly[i + 1][0] - poly[i][0], poly[i + 1][1] - poly[i][1]));
  const at = s => { let i = 0; while (i < poly.length - 2 && cum[i + 1] < s) i++; const l = cum[i + 1] - cum[i], u = (s - cum[i]) / l; return [poly[i][0] + (poly[i + 1][0] - poly[i][0]) * u, poly[i][1] + (poly[i + 1][1] - poly[i][1]) * u, (poly[i + 1][0] - poly[i][0]) / l, (poly[i + 1][1] - poly[i][1]) / l]; };
  b.at = at; b.s0 = -E; b.s1 = cum[cum.length - 1];
  // flat deck over the whole zone, at the clearance over the highest road surface under it
  const pad = 2.5, sA = Math.max(b.s0, b.sIn - pad), sB = Math.min(b.s1, b.sOut + pad);
  let gmax = -1e9; for (let s = sA; s <= sB; s += 1) { const q = at(s); gmax = Math.max(gmax, gnd(q[0], q[1])); }
  b.top = gmax + BS.clear + BS.thick; b.sA = sA; b.sB = sB;
  // stairs down either side until the tread meets the ground
  const stairs = dir => { const out = []; for (let i = 1; i < 200; i++) { const s = dir < 0 ? sA - i * BS.run : sB + i * BS.run; if (s < b.s0 || s > b.s1) break; const q = at(s), top = b.top - i * BS.rise, g = gnd(q[0], q[1]); if (top <= g + 0.2) { out.push({ s, top: Math.max(top, g + 0.05) }); break; } out.push({ s, top }); } return out; };
  b.stairA = stairs(-1); b.stairB = stairs(1);
  const eA = b.stairA.length ? b.stairA[b.stairA.length - 1].s : sA, eB = b.stairB.length ? b.stairB[b.stairB.length - 1].s : sB;
  b.e0 = eA; b.e1 = eB; b.len = eB - eA;
  // piers: one just outside every stretch of carriageway the deck crosses, and every pierGap m over open ground
  const occ = (s) => { const q = at(s); for (const r of D.R) { if (WALK.test(r.t) || r.p.length < 2) continue; const hw = CARRIAGE_W(r) / 2 + BS.margin; for (let k = 0; k < r.p.length - 1; k++) if (segDist(q[0], q[1], r.p[k], r.p[k + 1]) < hw) return true; } return false; };
  const piers = []; let was = false, run0 = 0;
  for (let s = sA; s <= sB; s += 0.5) { const o = occ(s); if (!was && o) { run0 = s; } if (was && !o) { piers.push(run0 - 0.6, s + 0.4); } was = o; }
  if (was) piers.push(run0 - 0.6);
  const ps = []; for (const s of piers) if (s >= sA && s <= sB) ps.push(s);
  if (!ps.length) ps.push(sA + 0.5, sB - 0.5);
  // plus a mid pier in any free gap wider than pierGap
  ps.sort((u, v) => u - v); const all = [ps[0]]; for (let i = 1; i < ps.length; i++) { const g = ps[i] - all[all.length - 1]; if (g > BS.pierGap * 1.6 && !occ((ps[i] + all[all.length - 1]) / 2)) all.push((ps[i] + all[all.length - 1]) / 2); all.push(ps[i]); }
  b.piers = [...new Set(all.map(v => +v.toFixed(1)))];
  return b;
}
/** deck-top height of footbridge b at arc length s (flat deck, or the stair), or null off it */
export function bridgeTopAt(b, s) {
  if (s >= b.sA && s <= b.sB) return b.top;
  const st = s < b.sA ? b.stairA : b.stairB, base = s < b.sA ? b.sA : b.sB;
  const i = Math.floor(Math.abs(s - base) / BS.run - 1e-6) + 1; if (i < 1 || i > st.length) return null; return st[i - 1].top;
}
