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
    if (SKIP.test(r.t)) continue;
    const w = roadWidthSafe(widthOf, r), ow = r.ow === 'yes' ? 1 : r.ow === '-1' ? -1 : 0, off = ow && w < T.oneWayLaneFrom ? 0 : Math.min(w * T.laneFrac, T.laneMax);   // play1: a one-way street of 2+ lanes keeps its traffic in the right-hand lane, so the other lane is free to overtake in
    for (let i = 0; i < r.p.length - 1; i++) {
      const a = node(r.p[i][0], r.p[i][1]), b = node(r.p[i + 1][0], r.p[i + 1][1]); if (a === b) continue;
      nodes[a].nb.add(b); nodes[b].nb.add(a);
      if (ow >= 0) add(a, b, w, off, r.n); if (ow <= 0) add(b, a, w, off, r.n);
    }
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
