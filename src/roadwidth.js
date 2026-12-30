// wide1 (Rod 29 Dec 22:12: "the road is still quite narrow ... the roads in Makati are definitely a bit wider"): road widths BY RULE.
// Pure functions, no three.js, so check/road_widths.js can run the very same code in node on game/data/city.js.
// The map stays at true metres; vehicles, people and buildings keep their size. Only the carriageway grows, and everything that reads
// roadWidth() (paint, kerbs, pavement, traffic lanes, graph offsets, route ribbon, props, people, garages, mini-map) follows.
//
// Rule, per street (a "group" = ways of one street joined at plain 2-way nodes, so a carriageway never steps sideways):
//   lanes     = OSM `lanes` (else class default: primary 4, service 1, the rest 2)
//   need      = lanes x laneW (3.6 m; a real lane is 3.0-3.5 m and a chase camera + thumb steering needs more)
//   target    = need + breath (2 m = 1 m of room each side, so two vehicles side by side never touch a kerb) on named through streets
//   width     = max(old width, min(target, room))     never narrower than before
//   room      = what the buildings allow: 2 x (distance from the centre line to the nearest footprint, with that footprint SHAVED to
//               shaveMin of its size, minus the pavement kept, 2.5 m)  - the order of taking room is: surplus pavement down to 2.5 m,
//               then the footprints are shaved (world.js trimBuildings, same rule) - never a building across the road.
//   lanes cut = if the room cannot hold lanes x 3.4 m the LANE COUNT drops first (never a lane under 3.4 m).
// Service roads: 4 -> 6 m where the room allows, never under 5 m (else flagged `notForTraffic`).
export const WIDE = {
  laneW: 3.6, laneMin: 3.4, breath: 2.0, pave: 2.5, paveService: 0.3, shaveMin: 0.6,
  serviceTarget: 6.0, serviceMin: 5.0, roomPct: 0.0,   // roomPct: 0 = the tightest building rules (every building is kept); 0.1 = ignore the tightest 10 % (they are shaved or dropped)
  laneDefault: { primary: 4, trunk: 4, motorway: 4, secondary: 2, tertiary: 2, residential: 2, unclassified: 2, service: 1 },
  through: /primary|secondary|tertiary|unclassified|residential|trunk/,
};

const NOT_ROAD = /footway|path|steps|pedestrian|cycleway|corridor|track/;
export function oldBase(r) {   // the pre-wide1 rule, kept so the table can show before/after
  const base = (() => {
    if (/motorway|trunk|primary/.test(r.t)) return 14;
    if (/secondary/.test(r.t)) return 11;
    if (/tertiary/.test(r.t)) return 10;
    if (/service|track|path|footway|pedestrian|steps/.test(r.t)) return 4;
    return 8;
  })();
  if (r.ln) return Math.max(base, Math.max(1, parseInt(r.ln, 10) || 2) * 2.9);
  return base;
}
export function lanesOf(r, S = WIDE) {
  if (r.ln) return Math.max(1, parseInt(r.ln, 10) || 2);
  const k = Object.keys(S.laneDefault).find(c => r.t.indexOf(c) === 0 || r.t.indexOf(c) > -1);
  return k ? S.laneDefault[k] : 2;
}
const isService = r => /service/.test(r.t);
const isThrough = (r, L, S) => !!r.n && S.through.test(r.t) && !/link/.test(r.t) && L >= 2;
/** the width this street WANTS, before the buildings are asked */
export function wanted(r, S = WIDE) {
  const L = lanesOf(r, S);
  if (isService(r)) return Math.max(oldBase(r), S.serviceTarget);
  return Math.max(oldBase(r), L * S.laneW + (isThrough(r, L, S) ? S.breath : 0));
}

function segDist(x, y, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy || 1; let t = ((x - a[0]) * dx + (y - a[1]) * dy) / L2;
  const end = t <= 0 || t >= 1; t = t < 0 ? 0 : t > 1 ? 1 : t; return { d: Math.hypot(x - a[0] - dx * t, y - a[1] - dy * t), end };
}

/**
 * computeWidths(roads, buildings, S) -> { width: Map(road -> metres), info: Map(road -> {lanes, old, want, room, w, group, why}) }
 * roads = D.R, buildings = D.B (footprints p). Does not touch the data.
 */
export function computeWidths(roads, buildings, S = WIDE, oldOnly = false) {
  const width = new Map(), info = new Map();
  const road = roads.filter(r => r.p.length >= 2 && !NOT_ROAD.test(r.t));
  const par = new Map(road.map(r => [r, r])), find = (r) => { while (par.get(r) !== r) { par.set(r, par.get(par.get(r))); r = par.get(r); } return r; };
  const nodes = new Map();
  road.forEach(r => { const last = r.p.length - 1; r.p.forEach((q, i) => { const k = q[0] + ',' + q[1]; let n = nodes.get(k); if (!n) nodes.set(k, n = { ends: [], mid: 0 }); if (i === 0 || i === last) n.ends.push(r); else n.mid++; }); });
  const want = oldOnly ? oldBase : (r => wanted(r, S));
  nodes.forEach(n => {
    if (n.mid || n.ends.length !== 2) return; const [a, b] = n.ends; if (a === b) return;
    const wa = oldBase(a), wb = oldBase(b); if (wa < 5 || wb < 5 || Math.abs(wa - wb) > 3) return;   // grouping stays on the OLD widths: the same streets as before
    if (a.n && b.n && a.n !== b.n) return;
    par.set(find(a), find(b));
  });
  const best = new Map(); road.forEach(r => { const f = find(r), w = want(r); if (!(best.get(f) >= w)) best.set(f, w); });
  const oldBest = new Map(); road.forEach(r => { const f = find(r), w = oldBase(r); if (!(oldBest.get(f) >= w)) oldBest.set(f, w); });
  // dual carriageways: two one-way ways of one street run side by side; their carriageways must not overlap
  const cap = new Map();
  const ow = road.filter(r => r.ow === 'yes' || r.ow === '-1'), dirOf = (r, i) => { const a = r.p[i], b = r.p[i + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, k = r.ow === '-1' ? -1 : 1; return [k * (b[0] - a[0]) / L, k * (b[1] - a[1]) / L]; };
  const bb = new Map(ow.map(r => [r, [Math.min(...r.p.map(q => q[0])) - 24, Math.min(...r.p.map(q => q[1])) - 24, Math.max(...r.p.map(q => q[0])) + 24, Math.max(...r.p.map(q => q[1])) + 24]]));
  ow.forEach(a => {
    if (oldBase(a) < 5) return; const A = bb.get(a);
    for (let i = 0; i < a.p.length - 1; i++) {
      const p0 = a.p[i], p1 = a.p[i + 1], L = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]), da = dirOf(a, i), n = Math.max(1, Math.ceil(L / 5));
      for (let k = 0; k <= n; k++) {
        const x = p0[0] + (p1[0] - p0[0]) * k / n, y = p0[1] + (p1[1] - p0[1]) * k / n;
        for (const b of ow) {
          if (b === a || oldBase(b) < 5) continue; const B = bb.get(b); if (x < B[0] || x > B[2] || y < B[1] || y > B[3]) continue;
          for (let j = 0; j < b.p.length - 1; j++) {
            const q0 = b.p[j], q1 = b.p[j + 1], dx = q1[0] - q0[0], dy = q1[1] - q0[1], LL = dx * dx + dy * dy || 1, t = Math.max(0, Math.min(1, ((x - q0[0]) * dx + (y - q0[1]) * dy) / LL));
            const d = Math.hypot(x - q0[0] - dx * t, y - q0[1] - dy * t); if (d > 20 || t <= 0 || t >= 1) continue;
            const db = dirOf(b, j); if (da[0] * db[0] + da[1] * db[1] > -0.7) continue;
            cap.set(a, Math.min(cap.get(a) || 99, Math.max(7, d - 0.8)));
          }
        }
      }
    }
  });
  const gcap = new Map(); road.forEach(r => { if (cap.has(r)) { const f = find(r); gcap.set(f, Math.min(gcap.get(f) || 99, cap.get(r))); } });

  // ---- room: what the buildings allow, per group ----
  const room = new Map();   // group -> sorted list of per-building allowances (one per building and group)
  if (!oldOnly) {
    const CELL = 40, grid = new Map(), key = (i, j) => i * 100003 + j;
    road.forEach(r => { const f = find(r), last = r.p.length - 1;
      for (let i = 0; i < last; i++) { const a = r.p[i], b = r.p[i + 1], s = { a, b, f, e0: i === 0, e1: i === last - 1 };
        for (let cx = Math.floor((Math.min(a[0], b[0]) - 3) / CELL); cx <= Math.floor((Math.max(a[0], b[0]) + 3) / CELL); cx++) for (let cy = Math.floor((Math.min(a[1], b[1]) - 3) / CELL); cy <= Math.floor((Math.max(a[1], b[1]) + 3) / CELL); cy++) { const k = key(cx, cy); (grid.get(k) || grid.set(k, []).get(k)).push(s); } } });
    for (const bld of buildings) {
      const p = bld.p, n = p.length, cx = p.reduce((s, q) => s + q[0], 0) / n, cy = p.reduce((s, q) => s + q[1], 0) / n, k = S.shaveMin, mine = new Map();
      for (let i = 0; i < n; i++) {
        const a = p[i], b = p[(i + 1) % n], L = Math.hypot(b[0] - a[0], b[1] - a[1]), m = Math.max(1, Math.ceil(L / 2.5));
        for (let j = 0; j < m; j++) {
          const x = cx + (a[0] + (b[0] - a[0]) * j / m - cx) * k, y = cy + (a[1] + (b[1] - a[1]) * j / m - cy) * k;   // the footprint shaved to shaveMin
          const l = grid.get(key(Math.floor(x / CELL), Math.floor(y / CELL))); if (!l) continue;
          const seen = new Map();
          for (const s of l) { const { d, end } = segDist(x, y, s.a, s.b); if (end && (s.e0 || s.e1)) { /* the street's own end: a dead end, not a gap */ const t = (x - s.a[0]) * (s.b[0] - s.a[0]) + (y - s.a[1]) * (s.b[1] - s.a[1]); const L2 = (s.b[0] - s.a[0]) ** 2 + (s.b[1] - s.a[1]) ** 2 || 1; if ((s.e0 && t <= 0) || (s.e1 && t >= L2)) continue; }
            if (d < 30 && !(seen.get(s.f) && seen.get(s.f).d <= d)) seen.set(s.f, { d, svc: s.svc }); }
          seen.forEach((o, f) => { const v = 2 * (o.d - (o.svc ? S.paveService : S.pave)); if (v < oldBest.get(f) - 0.01) return;   /* this footprint already crowds the street at its OLD width: it is shaved or dropped today, so it does not set the limit */ if (!(mine.get(f) <= v)) mine.set(f, v); });
        }
      }
      mine.forEach((v, f) => { (room.get(f) || room.set(f, []).get(f)).push(v); });
    }
    room.forEach(l => l.sort((p, q) => p - q));
  }
  const roomOf = f => { const l = room.get(f); if (!l || !l.length) return 99; return l[Math.min(l.length - 1, Math.floor(l.length * S.roomPct))]; };

  road.forEach(r => {
    const f = find(r), old0 = oldBest.get(f), oldW = old0;
    let w = best.get(f), why = '';
    const rm = oldOnly ? 99 : roomOf(f), L0 = lanesOf(r, S), svc = isService(r);
    if (!oldOnly) {
      if (svc) { const lim = Math.max(oldW, Math.min(w, rm)); w = lim >= S.serviceTarget ? S.serviceTarget : lim >= S.serviceMin ? lim : oldW; why = w >= S.serviceTarget ? '' : w >= S.serviceMin ? 'room ' + rm.toFixed(1) : 'room ' + rm.toFixed(1) + ' (stays ' + oldW + ')'; }
      else if (rm < w) { w = Math.max(oldW, rm); why = 'buildings: room ' + rm.toFixed(1); }
    }
    const gc = gcap.get(f), oldFinal = gc !== undefined && gc < oldW ? gc : oldW; if (gc !== undefined && gc < w) { w = gc; why = (why ? why + '; ' : '') + 'dual carriageway gap ' + gc.toFixed(1); }
    // lanes: never narrower than laneMin; the count drops before a lane is squeezed
    let L = svc ? 1 : Math.min(L0, Math.max(1, Math.floor(w / S.laneMin)));
    width.set(r, w); info.set(r, { lanes: L, lanesTag: L0, old: oldW, oldW: oldFinal, want: best.get(f), room: rm, w, group: f, why });
  });
  return { width, info };
}
