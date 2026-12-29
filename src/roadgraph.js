// Road graph from the OSM road list (window.BGC.city.R). Nodes = shared OSM points; every DIRECTED edge is one road piece a vehicle can drive.
// Two-way roads give an edge each way, one-way roads (ow:'yes' / '-1') one. Vehicles keep right: each edge carries `off`, the lane offset to the right of the centre line.
import { SETTINGS } from './settings.js';
const SKIP = /footway|path|steps|pedestrian|cycleway|bridleway|corridor|service|track/;

export function buildRoadGraph(roads, widthOf, anchor) {
  const T = SETTINGS.traffic, nodes = [], key = new Map(), edges = [];
  const node = (x, y) => { const k = Math.round(x * 2) + ',' + Math.round(y * 2); let i = key.get(k); if (i === undefined) { i = nodes.length; key.set(k, i); nodes.push({ x, y, out: [], nb: new Set() }); } return i; };
  const add = (a, b, w, off, nm) => {
    const A = nodes[a], B = nodes[b], len = Math.hypot(B.x - A.x, B.y - A.y);
    const e = { id: edges.length, a, b, x0: A.x, y0: A.y, x1: B.x, y1: B.y, len, dx: (B.x - A.x) / len, dy: (B.y - A.y) / len, w, off, n: nm || '' }; edges.push(e); A.out.push(e); return e;
  };
  for (const r of roads) {
    if (SKIP.test(r.t) || r.tn) continue;
    const w = roadWidthSafe(widthOf, r), ow = r.ow === 'yes' ? 1 : r.ow === '-1' ? -1 : 0, off = ow && w < T.oneWayLaneFrom ? 0 : Math.min(w * T.laneFrac, T.laneMax);   // play1: a one-way street of 2+ lanes keeps its traffic in the right-hand lane, so the other lane is free to overtake in
    for (let i = 0; i < r.p.length - 1; i++) {
      const a = node(r.p[i][0], r.p[i][1]), b = node(r.p[i + 1][0], r.p[i + 1][1]); if (a === b) continue;
      nodes[a].nb.add(b); nodes[b].nb.add(a);
      if (ow >= 0) add(a, b, w, off, r.n); if (ow <= 0) add(b, a, w, off, r.n);
    }
  }
  // bridges1: an underpass joins the graph at its two ends only (the ramp): a short link from the nearest surface node into the first tunnel node, and out of the last
  // one. Tunnel edges carry tn = 1 (vehicles on them stand on the tunnel floor); the links carry ramp = 1. No other edge reaches the tunnel, so no route can change level elsewhere.
  for (const r of roads) {
    if (!r.tn || SKIP.test(r.t) || r.tn !== 'yes') continue;
    const w = roadWidthSafe(widthOf, r) * 0.6, ow = r.ow === 'yes' ? 1 : r.ow === '-1' ? -1 : 0, off = ow ? 0 : Math.min(w * T.laneFrac, T.laneMax), nS = nodes.length;
    const near = (px, py) => { let bi = -1, bd = 24; for (let i = 0; i < nS; i++) { const d = Math.hypot(nodes[i].x - px, nodes[i].y - py); if (d < bd) { bd = d; bi = i; } } return bi; };
    const first = r.p[0], last = r.p[r.p.length - 1], tn = [];
    const n0 = near(first[0], first[1]), n1 = near(last[0], last[1]);
    const ids = r.p.map(q => node(q[0], q[1]));
    for (let i = 0; i < ids.length - 1; i++) { const a = ids[i], b = ids[i + 1]; if (a === b) continue; nodes[a].nb.add(b); nodes[b].nb.add(a); if (ow >= 0) tn.push(add(a, b, w, off, r.n)); if (ow <= 0) tn.push(add(b, a, w, off, r.n)); }
    tn.forEach(e => { e.tn = 1; });
    const link = (a, b) => { if (a < 0 || a === b) return; nodes[a].nb.add(b); nodes[b].nb.add(a); const e = add(a, b, w, off, r.n); e.ramp = 1; e.tn = 1; };
    if (n0 >= 0) { if (ow >= 0) link(n0, ids[0]); else link(ids[0], n0); }
    if (n1 >= 0) { if (ow >= 0) link(ids[ids.length - 1], n1); else link(n1, ids[ids.length - 1]); }
  }
  // keep only the connected piece that holds the anchor (the spawn street): vehicles never sit on an island
  let start = 0, bd = 1e9; nodes.forEach((n, i) => { const d = Math.hypot(n.x - anchor.x, n.y - anchor.y); if (d < bd) { bd = d; start = i; } });
  const seen = new Set([start]), q = [start];
  while (q.length) { const i = q.pop(); for (const j of nodes[i].nb) if (!seen.has(j)) { seen.add(j); q.push(j); } }
  const keep = edges.filter(e => seen.has(e.a) && e.len >= 0.5);
  keep.forEach((e, i) => e.id = i);
  const nOut = nodes.reduce((s, n) => s + (seen.has(nodes.indexOf(n)) ? 1 : 0), 0);
  const junctions = nodes.filter((n, i) => seen.has(i) && n.nb.size >= 3).length;
  return { nodes, edges: keep, stats: { nodes: nOut, edges: keep.length, junctions, ofTotal: edges.length } };
}
function roadWidthSafe(f, r) { try { return f(r); } catch (e) { return 8; } }
