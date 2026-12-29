// The driving lane along a route (card nav2, Rod 29 Dec 14:50: "it needs to be on the right side of the road").
// Philippine traffic keeps RIGHT. roadgraph.js gives every directed edge `off` = metres to the RIGHT of the centre line (right of travel = (dy, -dx));
// traffic.js drives at exactly that offset, so the auto-drive, the tow truck and the route ribbon use the SAME number (this file is the one place).
// Corners are rounded with a quadratic curve through the two lane lines' meeting point, so the vehicle takes a real turn at a junction instead of cutting across it.
export const laneOff = e => e.off;

const dens = (p, step) => {
  const out = [p[0]];
  for (let i = 1; i < p.length; i++) { const a = p[i - 1], b = p[i], L = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.ceil(L / step)); for (let k = 1; k <= n; k++) out.push([a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n]); }
  return out;
};

/** the lane centre line of a route (navroute.js `pack` result): [[x, y, edgeId, s?]] from the route start (its first point is the vehicle's projection on the first road piece), spaced `step` m.
 *  Each entry carries the edge it lies on as p[2] (for the lane-offset log). */
export function lanePath(nr, step = 2.5) {
  const E = nr.edges; if (!E.length) return [[nr.pts[0][0], nr.pts[0][1], -1]];
  const segs = [];   // per edge: lane start and end (shifted right by off)
  for (let i = 0; i < E.length; i++) {
    const e = E[i], o = laneOff(e), rx = e.dy * o, ry = -e.dx * o;
    const sx = i === 0 ? nr.pts[0][0] : e.x0, sy = i === 0 ? nr.pts[0][1] : e.y0;
    segs.push({ e, x0: sx + rx, y0: sy + ry, x1: e.x1 + rx, y1: e.y1 + ry });
  }
  const out = []; let Rp = 0;
  const push = (x, y, e) => out.push([x, y, e.id]);
  for (let i = 0; i < segs.length; i++) {
    const s = segs[i], L = Math.hypot(s.x1 - s.x0, s.y1 - s.y0), nx = segs[i + 1];
    const R = nx ? Math.min(9, L * 0.45, nx.e.len * 0.45) : 0, ex = s.e.dx, ey = s.e.dy;
    const ax = s.x1 - ex * R, ay = s.y1 - ey * R, qx = s.x0 + ex * Rp, qy = s.y0 + ey * Rp;   // where the straight part starts and ends
    const n = Math.max(1, Math.ceil((L - R - Rp) / step));
    for (let k = i === 0 ? 0 : 1; k <= n; k++) push(qx + (ax - qx) * k / n, qy + (ay - qy) * k / n, s.e);
    Rp = R > 0.5 ? R : 0;
    if (nx && R > 0.5) {
      const bx = nx.x0 + nx.e.dx * R, by = nx.y0 + nx.e.dy * R;   // where the next straight part starts
      // control point: where the two lane lines meet (fall back to the junction corner when nearly parallel)
      const den = ex * nx.e.dy - ey * nx.e.dx; let cx, cy;
      if (Math.abs(den) > 0.12) { const t = ((nx.x0 - ax) * nx.e.dy - (nx.y0 - ay) * nx.e.dx) / den; const tt = Math.max(-R * 3, Math.min(R * 3, t)); cx = ax + ex * tt; cy = ay + ey * tt; } else { cx = (ax + bx) / 2; cy = (ay + by) / 2; }
      const m = Math.max(3, Math.ceil((Math.hypot(cx - ax, cy - ay) + Math.hypot(bx - cx, by - cy)) / step));
      for (let k = 1; k <= m; k++) { const u = k / m, w = 1 - u; push(w * w * ax + 2 * w * u * cx + u * u * bx, w * w * ay + 2 * w * u * cy + u * u * by, k * 2 < m ? s.e : nx.e); }
    }
  }
  return out;
}

/** a path of [x, y] points `step` m apart through the given points */
export const densify = dens;

/** signed distance of (x, y) to the RIGHT of the centre line of edge e (+ = right of travel) */
export const rightOf = (e, x, y) => (x - e.x0) * e.dy - (y - e.y0) * e.dx;
