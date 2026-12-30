// Map (card m09): a big north-up map (button top-right), a round mini-map that turns with the jeepney (bottom centre),
// street names from OSM (road.n), a scale bar, tap-to-set-destination with a glowing route along the road graph.
// Everything is a 2D canvas; the city (parks, buildings, roads) is painted ONCE into a base image and re-used.
import { D, roadWidth } from './world.js';
import { st } from './car.js';
import { keys } from './controls.js';
import { buildRoadGraph } from './roadgraph.js';
import * as NR from './navroute.js';
import { SETTINGS } from './settings.js';
import { raceMap } from './race.js';
import { markers } from './markers.js';
import { tr } from './i18n.js';

const M = SETTINGS.map || { baseScale: 1.5, miniSize: 84, miniScale: 1.0, arriveM: 22 };
const SKIP_WALK = /footway|path|steps|pedestrian|cycleway|corridor|track|bridleway/;
const MINOR_NAME = /^Lane |Driveway|Drop-off|Lobby|Entrance|Minipark/;
const DISTRICT = 'TAGUIG / BGC';
const COL = { bg: '#0b0716', park: '#12462f', parkEdge: '#1f7a4f', bld: '#1d1536', bldEdge: '#2c2150', casing: '#05030c', minor: '#4b3f86', mid: '#7a68d8', major: '#b79bff', walk: '#2a2250', route: '#ff3df2', routeCore: '#ffffff', me: '#00f0ff', dest: '#ffd34d' };

let base = null, B = null, graph = null;
let big = null, mini = null, ov = null, bctx = null, mctx = null, el = {};
const view = { cx: 0, cy: 0, s: 0.55, follow: true };
const route = { dest: null, pts: null, len: 0, last: 0, nr: null, prefer: null };
let open = false, curStreet = '', streetT = 0, frame = 0, dpr = 1, labels = null;

export const mapInfo = { get open() { return open; }, route, view };

// ---------- base image: the whole slice, painted once ----------
function paintBase() {
  let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
  D.R.forEach(r => r.p.forEach(([x, y]) => { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }));
  x0 = Math.floor(x0 - 30); x1 = Math.ceil(x1 + 30); y0 = Math.floor(y0 - 30); y1 = Math.ceil(y1 + 30);
  const S = M.baseScale; B = { x0, x1, y0, y1, S };
  base = document.createElement('canvas'); base.width = Math.ceil((x1 - x0) * S); base.height = Math.ceil((y1 - y0) * S);
  const c = base.getContext('2d'); c.fillStyle = COL.bg; c.fillRect(0, 0, base.width, base.height);
  const P = ([x, y]) => [(x - x0) * S, (y1 - y) * S];
  const poly = (pts) => { pts.forEach((q, i) => { const [a, b] = P(q); i ? c.lineTo(a, b) : c.moveTo(a, b); }); };
  c.lineJoin = 'round'; c.lineCap = 'round';
  (D.P || []).forEach(p => { c.beginPath(); poly(p); c.closePath(); c.fillStyle = COL.park; c.fill(); c.strokeStyle = COL.parkEdge; c.lineWidth = 1.2; c.stroke(); });
  (D.B || []).forEach(b => { c.beginPath(); poly(b.p); c.closePath(); c.fillStyle = COL.bld; c.fill(); c.strokeStyle = COL.bldEdge; c.lineWidth = 0.8; c.stroke(); });
  const rank = r => { const w = safeW(r); return w >= 12 ? 3 : w >= 8 ? 2 : 1; };
  const roads = D.R.filter(r => r.p.length > 1 && !SKIP_WALK.test(r.t)).sort((a, b) => rank(a) - rank(b));
  for (const pass of [0, 1]) for (const r of roads) {
    const k = rank(r), w = Math.max(2.4, safeW(r) * 0.9) * S;
    c.beginPath(); poly(r.p); c.lineWidth = pass ? w : w + 2.4 * S; c.strokeStyle = pass ? (k === 3 ? COL.major : k === 2 ? COL.mid : COL.minor) : COL.casing; c.stroke();
  }
  c.save(); c.setLineDash([5 * S, 4 * S]); c.strokeStyle = '#f2a33a'; c.lineWidth = 2.2 * S; (D.RL || []).filter(r => r.tn === 'yes' && !SKIP_WALK.test(r.t)).forEach(r => { c.beginPath(); poly(r.p); c.stroke(); }); c.restore();   // bridges1: the underpass, dashed amber
  c.strokeStyle = COL.walk; c.lineWidth = 0.9;
  D.R.filter(r => SKIP_WALK.test(r.t) && r.p.length > 1).forEach(r => { c.beginPath(); poly(r.p); c.stroke(); });
}
function safeW(r) { try { return roadWidth(r); } catch (e) { return 8; } }

// ---------- road names: one label chain per name ----------
function buildLabels() {
  const by = new Map();
  for (const r of D.R) {
    if (!r.n || MINOR_NAME.test(r.n) || r.p.length < 2) continue;
    let L = 0; const cum = [0]; for (let i = 1; i < r.p.length; i++) { L += Math.hypot(r.p[i][0] - r.p[i - 1][0], r.p[i][1] - r.p[i - 1][1]); cum.push(L); }
    let e = by.get(r.n); if (!e) by.set(r.n, e = { n: r.n, total: 0, ways: [] }); e.total += L; e.ways.push({ r, L, cum });
  }
  labels = [...by.values()].sort((a, b) => b.total - a.total);
  for (const e of labels) {
    e.spots = []; // label anchors, >= 160 m apart along the same name
    for (const w of e.ways.sort((a, b) => b.L - a.L)) {
      if (w.L < 45) continue;
      const n = Math.max(1, Math.floor(w.L / 230));
      for (let k = 0; k < n; k++) {
        const t = w.L * (n === 1 ? 0.5 : (k + 0.5) / n); let i = 1; while (i < w.cum.length - 1 && w.cum[i] < t) i++;
        const a = w.r.p[i - 1], b = w.r.p[i], f = (t - w.cum[i - 1]) / Math.max(0.01, w.cum[i] - w.cum[i - 1]);
        const x = a[0] + (b[0] - a[0]) * f, y = a[1] + (b[1] - a[1]) * f;
        if (e.spots.some(s => Math.hypot(s.x - x, s.y - y) < 160)) continue;
        // a local direction averaged over ~30 m so bends do not tilt the text
        const j0 = Math.max(0, i - 2), j1 = Math.min(w.r.p.length - 1, i + 1), A = w.r.p[j0], Bp = w.r.p[j1];
        e.spots.push({ x, y, ang: Math.atan2(Bp[1] - A[1], Bp[0] - A[0]), room: w.L });
      }
    }
  }
}

// ---------- road graph + route ----------
// The route is a DIRECTED shortest path on the drivable graph (navroute.js): one-ways respected, no U-turn through buildings, the line starts ON the
// carriageway under the vehicle (not straight from the car to the nearest node) and is rebuilt every 0.7 s, so leaving the route re-routes within 2 s.
function ensureGraph() {
  if (graph) return;
  graph = buildRoadGraph(D.R.concat(D.RL || []), roadWidth, { x: st.x, y: st.y }); NR.setGraph(graph);
}
export function setDestination(x, y, kind) {
  ensureGraph(); const n = NR.nearestNode(x, y); if (n < 0) return false;
  route.dest = { x: graph.nodes[n].x, y: graph.nodes[n].y, node: n, kind: kind || 'other', keep: !!kind }; route.last = -9; route.prefer = null; refreshRoute(); return true;
}
/** route over the road graph from a map point to the node nearest (bx, by), without touching the player's own route: { pts: [[x, y]...], len, x, y (the snapped end), nr } or null.
 *  `a` = heading of the vehicle at (ax, ay) (it may not turn round on the spot); omit it for a start at a junction. */
export function planRoute(ax, ay, bx, by, a) {
  ensureGraph(); const b = NR.nearestNode(bx, by); if (b < 0) return null;
  const r = a === 'any' ? NR.routeFromPos(ax, ay, null, b) : a == null ? NR.routeFromNode(NR.nearestNode(ax, ay), b) : NR.routeFromPos(ax, ay, a, b);
  if (!r) return null;   // (a === 'any': either way along the road under the vehicle - the GO TO GARAGE autopilot may turn round)
  return { pts: r.pts, len: r.len, x: graph.nodes[b].x, y: graph.nodes[b].y, nr: r };
}
/** save2 UNSTICK: the nearest drivable road piece to (x, y) heading a (null = any): { x, y (point on its centre line), dx, dy (unit direction), lat } or null */
export function snapRoad(x, y, a) { ensureGraph(); const r = NR.snap(x, y, a, null, 40); return r ? { x: r.x, y: r.y, dx: r.e.dx, dy: r.e.dy, lat: r.lat } : null; }
/** nearest road-graph point to (x, y): { x, y, d } or null */
export function snapToGraph(x, y) { ensureGraph(); const n = NR.nearestNode(x, y); return n < 0 ? null : { x: graph.nodes[n].x, y: graph.nodes[n].y, d: Math.hypot(graph.nodes[n].x - x, graph.nodes[n].y - y), node: n }; }
/** the painted city (one canvas) and its frame, for the phone GPS: { img, x0, y1, S } */
export function baseImage() { return base ? { img: base, x0: B.x0, y1: B.y1, S: B.S } : null; }
export function clearDestination() { route.dest = null; route.pts = null; route.len = 0; route.nr = null; updateInfo(); }
export function refreshRoute() {
  if (!route.dest) return; ensureGraph();
  const r = NR.routeFromPos(st.x, st.y, st.a, route.dest.node, route.prefer);
  if (!r) { route.pts = null; route.len = 0; route.nr = null; updateInfo('no road route'); return; }
  route.nr = r; route.pts = r.pts; route.len = r.len; route.prefer = new Set(r.edges.slice(0, 3).map(e => e.id)); updateInfo();
}
function updateInfo(msg) {
  if (!el.info) return;
  el.info.textContent = msg || (route.dest ? tr('map_dest', { d: route.len >= 1000 ? (route.len / 1000).toFixed(1) + ' ' + tr('km') : Math.round(route.len) + ' ' + tr('m') }) : tr('map_tap'));
  el.clear.style.display = route.dest ? '' : 'none';
}

// ---------- drawing helpers ----------
function strokeRoute(c, toS, glowW, t) {
  if (!route.pts || route.pts.length < 2) return;
  c.save(); c.lineJoin = 'round'; c.lineCap = 'round'; c.beginPath(); route.pts.forEach((q, i) => { const [x, y] = toS(q); i ? c.lineTo(x, y) : c.moveTo(x, y); });
  c.strokeStyle = COL.route; c.shadowColor = COL.route; c.shadowBlur = glowW * 1.8; c.globalAlpha = 0.45; c.lineWidth = glowW * 1.7; c.stroke();
  c.globalAlpha = 1; c.shadowBlur = glowW; c.lineWidth = glowW * 0.8; c.stroke();
  c.shadowBlur = 0; c.strokeStyle = COL.routeCore; c.lineWidth = Math.max(1.2, glowW * 0.32); c.setLineDash([glowW * 1.4, glowW * 1.1]); c.lineDashOffset = -t * glowW * 3; c.stroke(); c.restore();
}
// race (m15): the lap loop, checkpoint dots (next one gold) and the start/finish flag
function drawRaceMap(c, toS, r, now) {
  const g = raceMap.gate, [gx, gy] = toS([g.x, g.y]);
  c.save();
  if (raceMap.on) {
    c.lineJoin = 'round'; c.beginPath(); raceMap.pts.forEach((q, i) => { const [x, y] = toS(q); i ? c.lineTo(x, y) : c.moveTo(x, y); });
    c.strokeStyle = '#00f0ff'; c.globalAlpha = 0.5; c.lineWidth = r * 0.9; c.setLineDash([r * 1.6, r * 1.2]); c.lineDashOffset = -now * 0.01; c.stroke(); c.setLineDash([]); c.globalAlpha = 1;
    raceMap.cps.forEach((p, k) => {
      if (k < raceMap.next) return; const [x, y] = toS([p.x, p.y]), hot = k === raceMap.next;
      c.shadowColor = hot ? '#ffd34d' : '#00f0ff'; c.shadowBlur = r * 1.4; c.fillStyle = hot ? '#ffd34d' : '#19b6c9'; c.beginPath(); c.arc(x, y, r * (hot ? 1.1 : 0.75), 0, 7); c.fill();
    });
  }
  c.shadowColor = '#ff3df2'; c.shadowBlur = r * 1.5; c.fillStyle = '#fff'; c.fillRect(gx - r * 1.1, gy - r * 0.7, r * 2.2, r * 1.4); c.fillStyle = '#111'; c.fillRect(gx - r * 1.1, gy - r * 0.7, r * 1.1, r * 0.7); c.fillRect(gx, gy, r * 1.1, r * 0.7);
  c.restore();
}
// garages (amber badge with G; the nearest one is bigger and named; pulses red when the jeepney is wrecked) and fare stops (blue dot; gold $ = a passenger waits / is on board)
function drawMarkers(c, toS, r, now, clampR) {
  c.save(); c.textAlign = 'center'; c.textBaseline = 'middle';
  for (const m of markers) {
    if (m.kind === 'stop' && clampR) continue;   // plain stops show on the big map only
    let [x, y] = toS([m.x, m.y]);
    if (clampR) { const d = Math.hypot(x, y); if (d > clampR) { x *= clampR / d; y *= clampR / d; } }
    if (m.kind === 'garage') {
      const pulse = m.hot ? 0.5 + 0.5 * Math.sin(now * 0.008) : 0, rr = r * (m.near ? 1.35 : 1) * (1 + 0.18 * pulse);
      c.shadowColor = m.hot ? '#ff3d3d' : '#ffb02e'; c.shadowBlur = rr * (m.near ? 2.2 : 1.2); c.fillStyle = m.hot ? '#ff4d3d' : '#ffb02e';
      c.beginPath(); c.arc(x, y, rr, 0, 7); c.fill(); c.shadowBlur = 0; c.lineWidth = Math.max(1.2, rr * 0.22); c.strokeStyle = '#1b0f05'; c.stroke();
      c.font = '800 ' + Math.round(rr * 1.25) + 'px sans-serif'; c.fillStyle = '#1b0f05'; c.fillText('G', x, y + rr * 0.06);
      if (!clampR && m.near) { c.font = '700 ' + Math.round(r * 1.5) + 'px sans-serif'; c.lineWidth = 3; c.strokeStyle = 'rgba(8,4,20,0.95)'; c.strokeText(m.label, x, y - rr - 7); c.fillStyle = '#ffd98a'; c.fillText(m.label, x, y - rr - 7); }
    } else {
      const gold = m.kind === 'fare'; c.shadowColor = gold ? '#ffd34d' : '#3ef0ff'; c.shadowBlur = r * 1.2; c.fillStyle = gold ? '#ffd34d' : '#2aa9c9';
      c.beginPath(); c.arc(x, y, r * (gold ? 0.95 : 0.6), 0, 7); c.fill(); c.shadowBlur = 0; if (gold) { c.fillStyle = '#2a1a00'; c.font = '800 ' + Math.round(r * 1.2) + 'px sans-serif'; c.fillText('$', x, y + 0.5); }
    }
  }
  c.restore();
}
function drawPin(c, x, y, r) {
  c.save(); c.shadowColor = COL.dest; c.shadowBlur = r * 1.5; c.fillStyle = COL.dest; c.beginPath(); c.arc(x, y, r, 0, 7); c.fill();
  c.shadowBlur = 0; c.fillStyle = '#1a0f33'; c.beginPath(); c.arc(x, y, r * 0.45, 0, 7); c.fill(); c.restore();
}
/** the jeepney arrow, pointing along `ang` (canvas radians), size r px */
function drawArrow(c, x, y, ang, r) {
  c.save(); c.translate(x, y); c.rotate(ang); c.shadowColor = COL.me; c.shadowBlur = r * 1.2;
  c.beginPath(); c.moveTo(r * 1.25, 0); c.lineTo(-r * 0.85, r * 0.8); c.lineTo(-r * 0.4, 0); c.lineTo(-r * 0.85, -r * 0.8); c.closePath();
  c.fillStyle = COL.me; c.fill(); c.shadowBlur = 0; c.lineWidth = Math.max(1, r * 0.18); c.strokeStyle = '#04252b'; c.stroke(); c.restore();
}

// ---------- big map ----------
function fit(c, w, h) { c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, w, h); }
function drawBig(now) {
  if (view.follow) { view.cx = st.x; view.cy = st.y; }
  const w = innerWidth, h = innerHeight, c = bctx, { s } = view;
  if (big.width !== Math.round(w * dpr) || big.height !== Math.round(h * dpr)) { big.width = Math.round(w * dpr); big.height = Math.round(h * dpr); big.style.width = w + 'px'; big.style.height = h + 'px'; }
  fit(c, w, h); c.fillStyle = COL.bg; c.fillRect(0, 0, w, h);
  const X = x => w / 2 + (x - view.cx) * s, Y = y => h / 2 - (y - view.cy) * s;
  c.imageSmoothingEnabled = true; c.imageSmoothingQuality = 'high';
  c.drawImage(base, X(B.x0), Y(B.y1), (B.x1 - B.x0) * s, (B.y1 - B.y0) * s);
  const toS = q => [X(q[0]), Y(q[1])];
  strokeRoute(c, toS, Math.max(5, 7 * Math.min(1.4, s / 0.6)), now / 1000);
  drawRaceMap(c, toS, 7, now); drawMarkers(c, toS, 8, now, 0);
  if (route.dest) drawPin(c, X(route.dest.x), Y(route.dest.y), 9);
  drawNames(c, w, h, X, Y);
  drawArrow(c, X(st.x), Y(st.y), -st.a, 12);
  drawScale(c, w, h);
}
function drawNames(c, w, h, X, Y) {
  const s = view.s, px = Math.max(10, Math.min(15, 9 + s * 5)), boxes = []; c.font = `600 ${px}px sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.lineJoin = 'round';
  for (const e of labels) {
    const tw = c.measureText(e.n).width;
    if (e.total * s < tw * 0.9) continue;
    for (const sp of e.spots) {
      const x = X(sp.x), y = Y(sp.y); if (x < -80 || y < -20 || x > w + 80 || y > h + 20) continue;
      if (sp.room * s < tw * 0.75) continue;
      let ang = -sp.ang; if (ang > Math.PI / 2) ang -= Math.PI; if (ang < -Math.PI / 2) ang += Math.PI;
      const bw = Math.abs(Math.cos(ang)) * tw + Math.abs(Math.sin(ang)) * px + 8, bh = Math.abs(Math.sin(ang)) * tw + Math.abs(Math.cos(ang)) * px + 4;
      if (boxes.some(b => Math.abs(b[0] - x) < (b[2] + bw) / 2 && Math.abs(b[1] - y) < (b[3] + bh) / 2)) continue;
      boxes.push([x, y, bw, bh]);
      c.save(); c.translate(x, y); c.rotate(ang); c.strokeStyle = 'rgba(8,4,20,0.92)'; c.lineWidth = 4; c.strokeText(e.n, 0, 0); c.fillStyle = '#f4efff'; c.fillText(e.n, 0, 0); c.restore();
    }
  }
}
function drawScale(c, w, h) {
  const s = view.s; let m = [10, 20, 50, 100, 200, 500].find(v => v * s >= 54) || 500; const len = m * s, x = 16, y = h - 52 - (parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--sab')) || 0);
  c.save(); c.strokeStyle = '#fff'; c.lineWidth = 3; c.shadowColor = '#000'; c.shadowBlur = 4; c.beginPath(); c.moveTo(x, y - 6); c.lineTo(x, y); c.lineTo(x + len, y); c.lineTo(x + len, y - 6); c.stroke();
  c.shadowBlur = 0; c.fillStyle = '#fff'; c.font = '600 12px sans-serif'; c.textAlign = 'left'; c.textBaseline = 'bottom'; c.fillText(m + ' ' + tr('m'), x + 2, y - 8);
  c.font = '10px sans-serif'; c.fillStyle = '#b8b0d8'; c.fillText('Map data (c) OpenStreetMap contributors, ODbL - openstreetmap.org/copyright', x, y + 18); c.restore();
}

// ---------- mini-map ----------
function drawMini(now) {
  const S = M.miniSize, c = mctx, s = M.miniScale; c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, S, S);
  c.save(); c.beginPath(); c.arc(S / 2, S / 2, S / 2 - 2, 0, 7); c.clip(); c.fillStyle = COL.bg; c.fillRect(0, 0, S, S);
  c.translate(S / 2, S / 2 + S * 0.12); c.rotate(st.a - Math.PI / 2); // heading up; the jeepney sits a little below the middle so more road shows ahead
  c.imageSmoothingEnabled = true; c.drawImage(base, (B.x0 - st.x) * s, -(B.y1 - st.y) * s, (B.x1 - B.x0) * s, (B.y1 - B.y0) * s);
  strokeRoute(c, q => [(q[0] - st.x) * s, -(q[1] - st.y) * s], 4, now / 1000);
  drawRaceMap(c, q => [(q[0] - st.x) * s, -(q[1] - st.y) * s], 3, now); drawMarkers(c, q => [(q[0] - st.x) * s, -(q[1] - st.y) * s], 4.6, now, S / 2 - 12);
  if (route.dest) drawPin(c, (route.dest.x - st.x) * s, -(route.dest.y - st.y) * s, 4.5);
  c.restore();
  drawArrow(c, S / 2, S / 2 + S * 0.12, -Math.PI / 2, 7);
  // north marker on the rim: it swings round as the jeepney turns
  const ang = -(st.a - Math.PI / 2) - Math.PI / 2, R = S / 2 - 9, nx = S / 2 + Math.cos(ang) * R, ny = S / 2 + Math.sin(ang) * R;
  c.fillStyle = '#ff3d6e'; c.beginPath(); c.arc(nx, ny, 7, 0, 7); c.fill(); c.fillStyle = '#fff'; c.font = '700 10px sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('N', nx, ny + 0.5);
  c.beginPath(); c.arc(S / 2, S / 2, S / 2 - 1.5, 0, 7); c.lineWidth = 2.5; c.strokeStyle = '#8f6bff'; c.stroke();
}
function nearestStreetName() {
  let best = '', bd = 45 * 45;
  for (const r of D.R) {
    if (!r.n || SKIP_WALK.test(r.t)) continue;
    for (let i = 1; i < r.p.length; i++) {
      const a = r.p[i - 1], b = r.p[i], dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy || 1, t = Math.max(0, Math.min(1, ((st.x - a[0]) * dx + (st.y - a[1]) * dy) / l2));
      const d = (a[0] + dx * t - st.x) ** 2 + (a[1] + dy * t - st.y) ** 2; if (d < bd) { bd = d; best = r.n; }
    }
  }
  return best;
}

// ---------- DOM + input ----------
function css() {
  const s = document.createElement('style'); s.textContent = `
#mapbtn{position:fixed;top:70px;right:8px;width:60px;height:48px;box-sizing:border-box;background:#0008;border:2px solid #8f6bff;border-radius:10px;color:#e6dcff;font:700 14px sans-serif;text-align:center;line-height:44px;user-select:none;-webkit-user-select:none;touch-action:manipulation;z-index:20}
#mapbtn:active{background:#8f6bff55}
#mini{position:fixed;left:50%;bottom:6px;margin-left:-${M.miniSize / 2}px;width:${M.miniSize}px;height:${M.miniSize}px;pointer-events:none;filter:drop-shadow(0 0 6px #8f6bffaa)}
#minilab{position:fixed;left:50%;margin-left:-${M.miniSize / 2 - 8}px;bottom:${M.miniSize - 42}px;width:54px;box-sizing:border-box;text-align:center;overflow:hidden;font:600 8.5px/10px sans-serif;color:#efe9ff;background:#000b;border:1px solid #8f6bff88;border-radius:7px;padding:1px 3px;pointer-events:none;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical}
#mapov{position:fixed;inset:0;z-index:60;background:#0b0716;display:none;touch-action:none;color:#fff;font-family:sans-serif}
#mapov canvas{position:absolute;left:0;top:0;touch-action:none}
#maptop{position:absolute;left:0;right:0;top:0;padding:calc(env(safe-area-inset-top,0px) + 8px) 10px 8px;display:flex;align-items:center;gap:10px;background:linear-gradient(#0b0716f0,#0b071600);pointer-events:none}
#maptitle{font:800 17px sans-serif;letter-spacing:1px;color:#e6dcff;text-shadow:0 0 8px #8f6bff}
#mapsub{font:11px sans-serif;color:#b8b0d8}
#northa{width:44px;height:52px;flex:none}
#mapclose{margin-left:auto;pointer-events:auto;width:64px;height:48px;box-sizing:border-box;background:#2a0f3ccc;border:2px solid #ff3df2;border-radius:10px;color:#fff;font:700 14px sans-serif;text-align:center;line-height:44px;user-select:none;touch-action:manipulation}
#mapbot{position:absolute;right:10px;bottom:calc(env(safe-area-inset-bottom,0px) + 26px);display:flex;flex-direction:column;gap:8px;align-items:flex-end}
#mapbot div{pointer-events:auto;min-width:56px;height:48px;box-sizing:border-box;padding:0 10px;background:#0b0716dd;border:2px solid #8f6bff;border-radius:10px;font:700 15px sans-serif;text-align:center;line-height:44px;color:#e6dcff;user-select:none;touch-action:manipulation}
#mapinfo{position:absolute;left:12px;right:90px;bottom:calc(env(safe-area-inset-bottom,0px) + 104px);font:700 14px sans-serif;color:#ffe9a0;text-shadow:0 0 6px #000,0 0 3px #000;pointer-events:none}`;
  document.head.appendChild(s);
}
function build() {
  css();
  el.btn = Object.assign(document.createElement('div'), { id: 'mapbtn', textContent: tr('menu_map') });
  mini = document.createElement('canvas'); mini.id = 'mini'; el.lab = Object.assign(document.createElement('div'), { id: 'minilab', textContent: 'BGC' });
  ov = document.createElement('div'); ov.id = 'mapov';
  big = document.createElement('canvas'); ov.appendChild(big);
  ov.insertAdjacentHTML('beforeend', `<div id="maptop"><svg id="northa" viewBox="0 0 44 52"><path d="M22 4 L36 40 L22 32 L8 40 Z" fill="#ff3d6e" stroke="#fff" stroke-width="2" stroke-linejoin="round"/><text x="22" y="51" text-anchor="middle" font-size="12" font-weight="800" fill="#fff" font-family="sans-serif">N</text></svg><div><div id="maptitle">${DISTRICT}</div><div id="mapsub">Fort Bonifacio, Taguig - north is up</div></div><div id="mapclose">CLOSE</div></div><div id="mapinfo"></div><div id="mapbot"><div id="mapclr">CLEAR</div><div id="mapme">CENTRE</div><div id="mapzi">+</div><div id="mapzo">&minus;</div></div>`);
  document.body.insertBefore(mini, document.getElementById('dpad')); document.body.insertBefore(el.lab, document.getElementById('dpad')); document.body.append(el.btn, ov);
  el.info = ov.querySelector('#mapinfo'); el.clear = ov.querySelector('#mapclr');
  mctx = mini.getContext('2d'); bctx = big.getContext('2d');
  dpr = Math.min(devicePixelRatio || 1, 2); mini.width = mini.height = Math.round(M.miniSize * dpr);
  mini.style.width = mini.style.height = M.miniSize + 'px';
  const tap = (node, fn) => { node.addEventListener('click', e => { e.preventDefault(); fn(); }); };
  tap(el.btn, () => openMap()); tap(ov.querySelector('#mapclose'), closeMap); tap(el.clear, clearDestination);
  tap(ov.querySelector('#mapme'), () => { view.follow = true; });
  tap(ov.querySelector('#mapzi'), () => zoom(1.5)); tap(ov.querySelector('#mapzo'), () => zoom(1 / 1.5));
  addEventListener('keydown', e => { if (e.key === 'm' || e.key === 'M') open ? closeMap() : openMap(); if (e.key === 'Escape') closeMap(); });
  // drag to pan, pinch / wheel to zoom, a short tap sets the destination
  const ptr = new Map(); let moved = 0, pinch0 = 0, s0 = 0;
  big.addEventListener('pointerdown', e => { big.setPointerCapture(e.pointerId); ptr.set(e.pointerId, [e.clientX, e.clientY]); moved = 0; if (ptr.size === 2) { const [a, b] = [...ptr.values()]; pinch0 = Math.hypot(a[0] - b[0], a[1] - b[1]); s0 = view.s; } });
  big.addEventListener('pointermove', e => {
    const p = ptr.get(e.pointerId); if (!p) return;
    if (ptr.size === 1 && (Math.abs(e.clientX - p[0]) + Math.abs(e.clientY - p[1]) > 0)) { if (moved > 8) view.follow = false; view.cx -= (e.clientX - p[0]) / view.s; view.cy += (e.clientY - p[1]) / view.s; moved += Math.abs(e.clientX - p[0]) + Math.abs(e.clientY - p[1]); }
    ptr.set(e.pointerId, [e.clientX, e.clientY]);
    if (ptr.size === 2) { const [a, b] = [...ptr.values()]; moved += 99; setScale(s0 * Math.hypot(a[0] - b[0], a[1] - b[1]) / Math.max(10, pinch0)); }
  });
  const up = e => { const had = ptr.has(e.pointerId); ptr.delete(e.pointerId); if (had && e.type === 'pointerup' && moved < 12 && ptr.size === 0) { const [wx, wy] = toWorld(e.clientX, e.clientY); setDestination(wx, wy); } };
  big.addEventListener('pointerup', up); big.addEventListener('pointercancel', up);
  big.addEventListener('wheel', e => { e.preventDefault(); zoom(e.deltaY < 0 ? 1.2 : 1 / 1.2); }, { passive: false });
}
const toWorld = (px, py) => [view.cx + (px - innerWidth / 2) / view.s, view.cy - (py - innerHeight / 2) / view.s];
function setScale(v) { view.s = Math.max(0.22, Math.min(2.4, v)); }
function zoom(f) { setScale(view.s * f); }

export function openMap() {
  if (open) return; open = true; Object.keys(keys).forEach(k => keys[k] = false);
  view.follow = true; ov.style.display = 'block'; updateInfo(); refreshRoute();
}
export function closeMap() { if (!open) return; open = false; ov.style.display = 'none'; }

export function initMap() {
  paintBase(); buildLabels(); build(); view.cx = st.x; view.cy = st.y; view.s = 0.62;
  const q = new URLSearchParams(location.search);
  if (q.has('mapzoom')) view.s = +q.get('mapzoom') || view.s;
  if (q.has('dest')) { const [x, y] = q.get('dest').split(',').map(Number); setDestination(x, y); }
  if (q.has('map')) openMap();
}

export function updateMap(now) {
  if (!mini) return; frame++;
  if (route.dest) {
    if (Math.hypot(st.x - route.dest.x, st.y - route.dest.y) < M.arriveM && !route.dest.keep) clearDestination();
    else if (now - route.last > 700) { route.last = now; refreshRoute(); }
  }
  if (now - streetT > 600) { streetT = now; curStreet = nearestStreetName(); el.lab.textContent = curStreet ? curStreet : 'BGC'; }
  if (open) drawBig(now); else if (frame % 2 === 0) drawMini(now);
}
