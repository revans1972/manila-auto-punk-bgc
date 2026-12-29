// Directed routing on the DRIVABLE road graph (card nav1, Rod 29 Dec 13:55: "it's telling me to turn left and right into buildings").
// WHY THE OLD ROUTE LIED: map.js routed over an UNDIRECTED copy of the graph (one-way streets ignored), started the line with a straight
// segment from the vehicle to the nearest NODE (often across a building), and the turn arrow was read from the angle of that polyline, so
// the first "turn" was the cut from the car to the node, not a real junction.
// NOW: (1) the vehicle is snapped to the DIRECTED edge it is driving on (heading counts, so a two-way street gives the edge going our way);
// (2) the search runs over directed EDGES (state = the road piece we are on), so one-ways are respected and a U-turn in the middle of a road
// is impossible - turning back is only allowed at a dead end; (3) the polyline starts at the vehicle's projection ON that edge and follows
// node to node, so it never leaves the carriageway; (4) a turn is announced only at a REAL junction (a node with 3+ drivable neighbours)
// where the route leaves the road it was on; bends in between are "straight on".
let G = null, N = null, E = null, outE = null, revOf = null, used = null, hash = null;
const CELL = 40;
const hk = (i, j) => i * 100003 + j;

export function setGraph(g) {
  G = g; N = g.nodes; E = g.edges; outE = N.map(() => []); used = new Set();
  const key = new Map();
  for (const e of E) { outE[e.a].push(e); key.set(e.a + ',' + e.b, e); used.add(e.a); used.add(e.b); }
  revOf = new Map(); for (const e of E) { const r = key.get(e.b + ',' + e.a); if (r) revOf.set(e.id, r.id); }
  hash = new Map();
  for (const e of E) {   // every cell the edge passes through (sampled every 15 m)
    const n = Math.max(1, Math.ceil(e.len / 15)), seen = new Set();
    for (let k = 0; k <= n; k++) { const x = e.x0 + (e.x1 - e.x0) * k / n, y = e.y0 + (e.y1 - e.y0) * k / n, c = hk(Math.floor(x / CELL), Math.floor(y / CELL)); if (!seen.has(c)) { seen.add(c); let a = hash.get(c); if (!a) hash.set(c, a = []); a.push(e); } }
  }
}
export const ready = () => !!G;
export const edgeById = id => E[id];
export const nodeXY = i => N[i];

/** nearest graph node that a vehicle can use */
export function nearestNode(x, y) {
  let best = -1, bd = 1e12; for (const i of used) { const n = N[i], d = (n.x - x) ** 2 + (n.y - y) ** 2; if (d < bd) { bd = d; best = i; } } return best;
}

/** the directed edge a vehicle at (x, y) heading `a` is driving on: { e, t (metres along), x, y (point on the centre line), lat, far } or null.
 *  a = null: no heading known (best edge by distance). prefer = Set of edge ids to stick to. */
export function snap(x, y, a, prefer, radius = 14) {
  const ci = Math.floor(x / CELL), cj = Math.floor(y / CELL), r = Math.ceil(radius / CELL), seen = new Set();
  const cx = a == null ? 0 : Math.cos(a), cy = a == null ? 0 : Math.sin(a);
  let best = null, bs = 1e9;
  const pass = (strict, rad) => {
    for (let i = ci - r; i <= ci + r; i++) for (let j = cj - r; j <= cj + r; j++) {
      const L = hash.get(hk(i, j)); if (!L) continue;
      for (const e of L) {
        if (seen.has(e.id)) continue; seen.add(e.id);
        const px = x - e.x0, py = y - e.y0, t = Math.max(0, Math.min(e.len, px * e.dx + py * e.dy)), qx = e.x0 + e.dx * t, qy = e.y0 + e.dy * t, lat = Math.hypot(x - qx, y - qy);
        if (lat > rad) continue;
        const hd = a == null ? 1 : cx * e.dx + cy * e.dy, pf = prefer && prefer.has(e.id); if (strict && hd < (pf ? -0.2 : 0.25)) continue;   // inside a junction the car may point 60-80 degrees off the road it is on: stay on the planned edges
        const sc = lat + (1 - hd) * 7 + (pf ? -6 : 0); if (sc < bs) { bs = sc; best = { e, t, x: qx, y: qy, lat, far: false }; }
      }
    }
  };
  pass(true, radius);
  if (!best) { seen.clear(); pass(false, radius * 1.5); }
  if (!best) { seen.clear(); const r2 = Math.ceil(80 / CELL); for (let i = ci - r2; i <= ci + r2; i++) for (let j = cj - r2; j <= cj + r2; j++) { const L = hash.get(hk(i, j)); if (!L) continue; for (const e of L) { const px = x - e.x0, py = y - e.y0, t = Math.max(0, Math.min(e.len, px * e.dx + py * e.dy)), qx = e.x0 + e.dx * t, qy = e.y0 + e.dy * t, lat = Math.hypot(x - qx, y - qy); if (lat < bs) { bs = lat; best = { e, t, x: qx, y: qy, lat, far: true }; } } } }
  return best;
}

// ---- tiny binary heap ----
class Heap {
  constructor() { this.a = []; }
  push(c, id) { const a = this.a; a.push([c, id]); let i = a.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (a[p][0] <= a[i][0]) break; [a[p], a[i]] = [a[i], a[p]]; i = p; } }
  pop() { const a = this.a, top = a[0], last = a.pop(); if (a.length) { a[0] = last; let i = 0; for (;;) { let l = 2 * i + 1, r = l + 1, m = i; if (l < a.length && a[l][0] < a[m][0]) m = l; if (r < a.length && a[r][0] < a[m][0]) m = r; if (m === i) break; [a[m], a[i]] = [a[i], a[m]]; i = m; } } return top; }
  get size() { return this.a.length; }
}

/** shortest directed path from the given start edges (each { e, c: cost to the END of that edge }) to node `dest`: array of edges, or null */
function search(starts, dest) {
  const dist = new Float64Array(E.length).fill(Infinity), prev = new Int32Array(E.length).fill(-1), h = new Heap();
  for (const s of starts) if (s.c < dist[s.e.id]) { dist[s.e.id] = s.c; h.push(s.c, s.e.id); }
  while (h.size) {
    const [c, id] = h.pop(); if (c > dist[id]) continue; const e = E[id];
    if (e.b === dest) { const out = []; for (let k = id; k >= 0; k = prev[k]) out.unshift(E[k]); return out; }
    const outs = outE[e.b], rv = revOf.get(id);
    for (const f of outs) {
      if (f.id === rv && outs.length > 1) continue;   // no U-turn mid-road: turning round is only possible at a dead end
      const nc = c + f.len; if (nc < dist[f.id]) { dist[f.id] = nc; prev[f.id] = id; h.push(nc, f.id); }
    }
  }
  return null;
}

/** package a list of edges (first one partly driven: from point (x, y)) into a route */
function pack(edges, x, y, fromNode) {
  const pts = [[x, y]], cum = [0];
  for (const e of edges) { const q = N[e.b], p = pts[pts.length - 1]; pts.push([q.x, q.y]); cum.push(cum[cum.length - 1] + Math.hypot(q.x - p[0], q.y - p[1])); }
  const r = { edges, pts, cum, len: cum[cum.length - 1], fromNode };
  r.man = maneuvers(r); return r;
}
/** the route from a snapped state to node `dest` */
export function routeFromState(s, dest) {
  const rem = s.e.len - s.t, path = search([{ e: s.e, c: rem }], dest); if (!path) return null;
  return pack(path, s.x, s.y);
}
/** the route from a node (any way out) to node `dest` */
export function routeFromNode(n, dest) {
  if (n === dest) return pack([], N[n].x, N[n].y, true);
  const path = search(outE[n].map(e => ({ e, c: e.len })), dest); if (!path) return null;
  return pack(path, N[n].x, N[n].y, true);
}
/** the route from a map point (heading a, or null = either way) to node `dest` */
export function routeFromPos(x, y, a, dest, prefer) {
  const s = snap(x, y, a, prefer); if (!s) return null;
  if (a != null) return routeFromState(s, dest);
  const starts = [{ e: s.e, c: s.e.len - s.t }], rv = revOf.get(s.e.id); if (rv !== undefined) { const f = E[rv]; starts.push({ e: f, c: f.len - (s.e.len - s.t) }); }
  const path = search(starts, dest); if (!path) return null; return pack(path, s.x, s.y);
}

/** a point `s` metres along a route (clamped) */
export function along(r, s) {
  const c = r.cum; s = Math.max(0, Math.min(r.len, s)); let i = 1; while (i < c.length - 1 && c[i] < s) i++;
  const a = r.pts[i - 1], b = r.pts[i], f = (s - c[i - 1]) / Math.max(0.001, c[i] - c[i - 1]); if (!b) return a; return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
}

/** the manoeuvres of a route: only at REAL junctions (3+ drivable neighbours) where the route leaves the road it was on.
 *  { s: metres from the route start, dir: 'left'|'right'|'uturn', ang: degrees (+ = left), street: the road turned into, from: the road left, node } */
function maneuvers(r) {
  const out = [], P = r.pts;
  for (let i = 1; i < P.length - 1; i++) {
    const ein = r.edges[i - 1], eout = r.edges[i]; if (!ein || !eout) continue;
    const node = ein.b;
    if (revOf.get(ein.id) === eout.id) { out.push({ s: r.cum[i], dir: 'uturn', ang: 180, street: eout.n || '', from: ein.n || '', node, deadEnd: true }); continue; }   // the end of a dead-end road: the only place the route turns round
    if (N[node].nb.size < 3) continue;   // a bend with no side road: just "straight on"
    const here = r.cum[i], a = along(r, here - 12), b = P[i], c = along(r, here + 12);
    const x1 = b[0] - a[0], y1 = b[1] - a[1], x2 = c[0] - b[0], y2 = c[1] - b[1], l1 = Math.hypot(x1, y1), l2 = Math.hypot(x2, y2); if (l1 < 1 || l2 < 1) continue;
    const ang = Math.atan2(x1 * y2 - y1 * x2, x1 * x2 + y1 * y2) * 180 / Math.PI, A = Math.abs(ang);
    if (A < 40) continue;   // gentler than 40 degrees is a bend or a fork the road line follows by itself: no announcement
    out.push({ s: here, dir: A > 150 ? 'uturn' : ang > 0 ? 'left' : 'right', ang, street: eout.n || '', from: ein.n || '', node });
  }
  return out;
}
