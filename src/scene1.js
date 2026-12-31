// scene1 (card t_6d1e450b): ONE showpiece street, finished as a whole. Street = 26th Street, the eastbound and westbound carriageways from x=-49 to x=233 (about 280 m).
// This file is the DATA + frontage part: it defines the street, clears whatever stood beside it (lawn blocks, set-back buildings) and lays continuous tall frontage on both sides.
// Everything else for the street (pavement slab + kerb, lamps, trees, shopfronts, signs, wet-road light columns, pedestrians) lives in scene1-dress.js and uses the numbers exported here.
// MATERIALS: building walls come from the normal facade pipeline (painted concrete / glass curtain / shophouse types); our own pieces are in scene1-dress.js.
// LIGHT: night lamps at 9 m, warm sodium-white; shop interiors lit. CAMERA the street is judged from: chase cam 4.3 m behind a jeepney, 2.3 m up, fov 55, horizon mid-frame.
import { D, roadWidth } from './world.js';
import { SETTINGS } from './settings.js';

export const S1 = {
  on: new URLSearchParams(location.search).get('s1') !== '0',   // ?s1=0 = the game as it was before this card (the look-gate BEFORE pictures)
  spawn: new URLSearchParams(location.search).get('s2') !== '0',   // ?s2=0 = scene1 only (26th Street), the spawn street as it was before m60
  noStreak: new URLSearchParams(location.search).has('s1nostreak'),
  sm: parseFloat(new URLSearchParams(location.search).get('s1sm')) || 0.5, rg: parseFloat(new URLSearchParams(location.search).get('s1rg')) || 0.4,   // wet-road mirror strength multipliers (look tuning)
  // m61 night-wet road (all URL-tunable): nd extra asphalt darkening, pr puddle roughness, st reflection vertical stretch, gg street-glow removal, sl/sn smear threshold + gain at night, fl/sh dim-wall wash in smear / puddle mirror, kn/cp highlight knee + ceiling
  nd: parseFloat(new URLSearchParams(location.search).get('s1nd') ?? '0.85'), pr: parseFloat(new URLSearchParams(location.search).get('s1pr') ?? '0.1'), st: parseFloat(new URLSearchParams(location.search).get('s1st') ?? '2.5'), gg: parseFloat(new URLSearchParams(location.search).get('s1gg') ?? '1'), sl: parseFloat(new URLSearchParams(location.search).get('s1sl') ?? '2'), sn: parseFloat(new URLSearchParams(location.search).get('s1sn') ?? '2.6'), fl: parseFloat(new URLSearchParams(location.search).get('s1fl') ?? '0.02'), sh: parseFloat(new URLSearchParams(location.search).get('s1sh') ?? '0.25'), kn: parseFloat(new URLSearchParams(location.search).get('s1kn') ?? '0.62'), cp: parseFloat(new URLSearchParams(location.search).get('s1cp') ?? '0.86'),
  bs: parseFloat(new URLSearchParams(location.search).get('s1bs') ?? '0.7'), bt: parseFloat(new URLSearchParams(location.search).get('s1bt') ?? '1.0'), ex: parseFloat(new URLSearchParams(location.search).get('s1ex') ?? '0.4'),   // finish: bloom strength cut, bloom threshold lift, exposure cut (night)
  gk: parseFloat(new URLSearchParams(location.search).get('s2gk') ?? '0.4'),   // m60: the wet-road light columns under shop windows / fascias on the (narrow) spawn street are scaled by this - at 1.0 the road and walls blew out to a milky white
  PAV: 3.6,          // pavement width (m), kerb face to building line
  DEPTH: 26,         // frontage block depth (m)
  chains: [],        // [{ name, pts: [[x,y]..] (travel direction), hw, cum, len, front: pts offset on the right side, right: true }]
  roads: new Set(),  // the D.R entries that make up the street (lamps/trees/props of the normal pass skip them)
  removed: 0, added: 0,
};
const E_PTS = [[-23, -322], [55, -347], [121, -368], [131, -371], [233, -405]];
const W_PTS = [[217, -390], [134, -363], [124, -359], [113, -356], [-4, -318], [-49, -304]];

// scene2 (m60): the SPAWN street, 27th Street (a two-way road, 200 m, junction with 9th Avenue at its east end). Two chains over the SAME centre line - one travelling west, one east -
// so each carriageway gets the pavement / lamps / trees / frontage on its own right-hand side (= both sides of the street). Same functions as 26th Street; nothing copied.
const S_PTS = [[156.7, -259.9], [152.7, -258.6], [146.7, -256.5], [59.8, -227.6], [-23.2, -199.3], [-31.7, -196.4], [-33.5, -195.8]];

const near = (a, b, t = 0.8) => Math.hypot(a[0] - b[0], a[1] - b[1]) < t;
function rng32(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

function chainOf(name, pts, rn = '26th Street', o = {}) {
  const roads = D.R.filter(r => r.n === rn && r.p.some(q => pts.some(p => near(q, p, 0.8))) && r.p.every(q => segDist(q, pts) < 3));
  roads.forEach(r => S1.roads.add(r));
  const hw = roads.length ? Math.max(...roads.map(r => roadWidth(r))) / 2 : 5;
  const cum = [0]; for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  return { name, pts, hw, cum, len: cum[cum.length - 1], s0: 0, lowAt: 'end', ...o };
}
function segDist(q, pts) { let m = 1e9; for (let i = 0; i < pts.length - 1; i++) { const a = pts[i], b = pts[i + 1], dx = b[0] - a[0], dy = b[1] - a[1]; let t = ((q[0] - a[0]) * dx + (q[1] - a[1]) * dy) / (dx * dx + dy * dy); t = Math.max(0, Math.min(1, t)); m = Math.min(m, Math.hypot(q[0] - a[0] - dx * t, q[1] - a[1] - dy * t)); } return m; }

/** point at arclength s along the chain, travel direction (ux,uy), right normal (rx,ry) */
export function at(c, s) {
  s = Math.max(0, Math.min(c.len, s)); let i = 1; while (i < c.cum.length - 1 && c.cum[i] < s) i++;
  const a = c.pts[i - 1], b = c.pts[i], L = c.cum[i] - c.cum[i - 1], t = (s - c.cum[i - 1]) / L, ux = (b[0] - a[0]) / L, uy = (b[1] - a[1]) / L;
  return { x: a[0] + (b[0] - a[0]) * t, y: a[1] + (b[1] - a[1]) * t, ux, uy, rx: uy, ry: -ux };
}
/** point at arclength s, `off` metres to the right of the centre line */
export const side = (c, s, off) => { const p = at(c, s); return [p.x + p.rx * off, p.y + p.ry * off, p]; };

/** signed position of a map point relative to a chain: { along, lat } (lat > 0 = right of travel), or null when outside the chain's span (+ margin) */
export function locate(c, x, y, margin = 6) {
  let best = null;
  for (let i = 0; i < c.pts.length - 1; i++) {
    const a = c.pts[i], b = c.pts[i + 1], L = c.cum[i + 1] - c.cum[i], ux = (b[0] - a[0]) / L, uy = (b[1] - a[1]) / L, along = (x - a[0]) * ux + (y - a[1]) * uy;
    if (along < -margin || along > L + margin) continue;
    const lat = (x - a[0]) * uy + (y - a[1]) * -ux, d = Math.abs(lat);
    if (!best || d < best.d) best = { along: c.cum[i] + along, lat, d };
  }
  return best;
}

export function applyScene1() {
  if (!S1.on) return;
  const QS = new URLSearchParams(location.search); S1.noBld = QS.has('s1nobld'); S1.noDress = QS.has('s1nodress');
  const E = chainOf('E', E_PTS), W = chainOf('W', W_PTS); S1.chains = [E, W];
  W.s0 = 4; W.lowAt = 'start';
  if (S1.spawn) {   // scene2: the spawn street (?s2=0 leaves it as it was after scene1)
    const SW = chainOf('SW', S_PTS, '27th Street', { s0: 14, lowAt: 'end', strict: true }), SE = chainOf('SE', S_PTS.slice().reverse(), '27th Street', { s0: 0, lowAt: 'start', strict: true });
    S1.chains.push(SW, SE); S1.spawnChains = [SW, SE];
  }
  const rng = rng32(0x5CE1E1);
  if (S1.noBld) { S1.chains.forEach(c => c); return; }
  // 1) clear everything standing within the frontage band on the right of each carriageway (the outer side of the dual carriageway)
  const keep = [];
  for (const b of D.B) {
    let drop = false;
    for (const c of S1.chains) {
      const pts = b.p.concat([[b.p.reduce((a, q) => a + q[0], 0) / b.p.length, b.p.reduce((a, q) => a + q[1], 0) / b.p.length]]);
      for (const q of pts) { const l = locate(c, q[0], q[1], 14); if (l && l.lat > c.hw - 1 && l.lat < c.hw + S1.PAV + S1.DEPTH + 18) { drop = true; break; } }
      if (drop) break;
    }
    if (drop) S1.removed++; else keep.push(b);
  }
  D.B.length = 0; keep.forEach(b => D.B.push(b));
  if (D.P) { const kp = D.P.filter(poly => !poly.some(q => S1.chains.some(c => { const l = locate(c, q[0], q[1], 14); return l && l.lat > c.hw - 1 && l.lat < c.hw + S1.PAV + S1.DEPTH + 18; }))); D.P.length = 0; kp.forEach(p => D.P.push(p)); }
  // 2) continuous frontage: blocks 16-34 m wide, 28-120 m tall, touching, on the right of each carriageway
  const HS = [30, 42, 56, 74, 96, 118];
  let id = 9100001;
  for (const c of S1.chains) {
    const f0 = c.hw + S1.PAV; let s = c.s0, prevH = 0;
    while (s < c.len - 14) {
      const w = Math.min(16 + rng() * 18, c.len - s); if (w < 12) break;
      const p0 = at(c, s), a = side(c, s, f0), b = side(c, s + w, f0), a2 = side(c, s, f0 + S1.DEPTH), b2 = side(c, s + w, f0 + S1.DEPTH);
      let h = HS[Math.floor(rng() * HS.length)]; if (Math.abs(h - prevH) < 1) h = HS[(HS.indexOf(h) + 2) % HS.length]; prevH = h; if (c.lowAt === 'start' ? s < 110 : s > c.len - 110) h = Math.min(h, 42);   // the far end of the street stays low so the sky (moon, distant towers) opens above it
      const p = [[a[0], a[1]], [b[0], b[1]], [b2[0], b2[1]], [a2[0], a2[1]]];
      const bb = [Math.min(...p.map(q => q[0])), Math.min(...p.map(q => q[1])), Math.max(...p.map(q => q[0])), Math.max(...p.map(q => q[1]))];
      D.B.push({ id: id++, p, h, est: false, t: rng() < 0.5 ? 'retail' : 'commercial', l: Math.round(h / 3.3), bb, scene1: true, gk: c.strict ? S1.gk : 1, ly: 1, s1n: [p0.rx, p0.ry] }); S1.added++;
      s += w;
    }
  }
  console.log(`[scene1] E hw ${E.hw.toFixed(1)} W hw ${W.hw.toFixed(1)}: ${S1.removed} footprints cleared, ${S1.added} frontage blocks laid`);
}

export const isS1Road = r => S1.roads.has(r);
