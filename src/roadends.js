// Road ends (card look3, Rod 29 Dec 21:00: "the things that were in the way at the end of roads"). A road that just stops at a wall, an open plain or the
// edge of the map is dressed BY RULE with a proper end: every free end of every drivable road (an OSM line end that touches no other carriageway) that has no
// carriageway within 20 m straight ahead gets
//   - a closure barrier across the carriageway just past the end of the tarmac: precast concrete footing, two steel posts per 3 m, two red/white boards, amber lamp;
//   - a "no through road" sign (blue plate, white stem, red head bar - a picture, no words, so no language file) on a post at the right-hand kerb, facing the traffic;
//   - where nothing but open ground, a drop or the map edge lies behind it: a 2.6 m site hoarding 5 m further on (galvanised sheet, painted slate blue), so the
//     road ends at a worksite instead of at the sky; where a building stands right behind it the building is the backdrop and no hoarding is added.
// MATERIALS: precast concrete (rough 0.9), steel posts and boards painted + retro-reflective sheeting (rough 0.55, metal 0.2), galvanised corrugated sheet painted
//   slate (rough 0.5, metal 0.35), enamelled aluminium sign plate (rough 0.4, metal 0.3), amber LED lamp (emissive).
// LIGHT: day = the scene sun and sky (warm white from the south-west, blue-grey fill); night = the lamp glows amber (registerLight) and the boards catch the
//   headlamps (standard material, lit by the car lights and the street lamps); nothing here emits white.
// CAMERA: judged from the driver (1.7 m up, 58 degree lens, 14 m back) and from 40 m up looking along the street. check/road_ends.py takes that picture.
// One mesh for the barrier set (1 draw call) and one tiny emissive mesh for the lamps (1 draw call). The barrier circles are HARD props of kind 'roadend'.
import * as T from '../vendor/three.module.min.js';
import { ground, D, roadWidth, hitsBuilding, addHard } from './world.js';
import { registerLight } from './daycycle.js';
import { tileCull } from './tilecull.js';

const SKIP = /footway|path|steps|pedestrian|cycleway|bridleway|corridor|track/;
const TOUCH = 1.5, AHEAD_ROAD = 20, STRAIGHT = 40;
export const roadEndStats = { ends: 0, treated: 0, hoardings: 0, junction: 0, list: [] };

// ---- texture atlas: 384 x 256, six 128 x 128 cells (3 across): [0] barrier stripes, [1] hazard stripes, [2] sign, [3] hoarding sheet, [4] precast concrete ----
function atlas() {
  const c = document.createElement('canvas'); c.width = 384; c.height = 256; const g = c.getContext('2d');
  const cell = (i, fn) => { g.save(); g.translate((i % 3) * 128, Math.floor(i / 3) * 128); g.beginPath(); g.rect(0, 0, 128, 128); g.clip(); fn(); g.restore(); };
  cell(0, () => {   // red / white diagonal sheeting on a 1.5 m x 0.28 m board (aspect 5.4: the cell is squashed in v, so the stripes lean at 45 degrees on the board)
    g.fillStyle = '#f2f0ea'; g.fillRect(0, 0, 128, 128); g.fillStyle = '#c8201c'; for (let k = -4; k < 12; k++) { g.beginPath(); g.moveTo(k * 24, 128); g.lineTo(k * 24 + 12, 128); g.lineTo(k * 24 + 12 + 128 * 0.19, 0); g.lineTo(k * 24 + 128 * 0.19, 0); g.fill(); }
    g.fillStyle = 'rgba(40,30,20,0.10)'; for (let i = 0; i < 90; i++) g.fillRect(Math.random() * 128, Math.random() * 128, 1 + Math.random() * 3, 1);   // dust
  });
  cell(1, () => {   // yellow / black hazard band on the concrete footing
    g.fillStyle = '#e9b81a'; g.fillRect(0, 0, 128, 128); g.fillStyle = '#1b1b1d'; for (let k = -4; k < 12; k++) { g.beginPath(); g.moveTo(k * 24, 128); g.lineTo(k * 24 + 12, 128); g.lineTo(k * 24 + 12 + 128 * 0.5, 0); g.lineTo(k * 24 + 128 * 0.5, 0); g.fill(); }
  });
  cell(2, () => {   // "no through road": blue plate, white border, white stem, red head bar (UK-style picture, no words)
    g.fillStyle = '#1456a8'; g.fillRect(0, 0, 128, 128); g.strokeStyle = '#f4f4f4'; g.lineWidth = 5; g.strokeRect(5, 5, 118, 118);
    g.fillStyle = '#f4f4f4'; g.fillRect(56, 34, 16, 70); g.fillStyle = '#d42a22'; g.fillRect(30, 28, 68, 14);
  });
  cell(3, () => {   // galvanised sheet painted slate: vertical ribs, a lighter weathered band along the bottom, a few rust streaks
    g.fillStyle = '#51606f'; g.fillRect(0, 0, 128, 128); for (let x = 0; x < 128; x += 8) { g.fillStyle = 'rgba(255,255,255,0.10)'; g.fillRect(x, 0, 2, 128); g.fillStyle = 'rgba(0,0,0,0.18)'; g.fillRect(x + 4, 0, 2, 128); }
    const gr = g.createLinearGradient(0, 100, 0, 128); gr.addColorStop(0, 'rgba(120,100,70,0)'); gr.addColorStop(1, 'rgba(120,100,70,0.35)'); g.fillStyle = gr; g.fillRect(0, 100, 128, 28);
    g.fillStyle = 'rgba(120,70,30,0.22)'; for (let i = 0; i < 7; i++) g.fillRect(Math.random() * 124, 0, 2, 20 + Math.random() * 70);
  });
  cell(4, () => {   // precast concrete: pale grey, board marks, pores, a little rain staining
    g.fillStyle = '#9a9a94'; g.fillRect(0, 0, 128, 128); for (let y = 0; y < 128; y += 32) { g.fillStyle = 'rgba(0,0,0,0.10)'; g.fillRect(0, y, 128, 1); }
    for (let i = 0; i < 260; i++) { g.fillStyle = 'rgba(' + (Math.random() < 0.5 ? '60,60,55' : '190,190,182') + ',0.22)'; g.fillRect(Math.random() * 128, Math.random() * 128, 1 + Math.random() * 2, 1 + Math.random() * 2); }
    const gr = g.createLinearGradient(0, 0, 0, 128); gr.addColorStop(0, 'rgba(60,55,45,0.0)'); gr.addColorStop(1, 'rgba(60,55,45,0.28)'); g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  });
  const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 4; t.flipY = true; return t;
}
const UV = i => { const u0 = (i % 3) / 3, v0 = 1 - (Math.floor(i / 3) + 1) / 2; return [u0 + 0.004, v0 + 0.004, u0 + 1 / 3 - 0.004, v0 + 0.5 - 0.004]; };   // [u0, v0, u1, v1] of atlas cell i (inset against bleeding)

class Buf {
  constructor() { this.p = []; this.n = []; this.u = []; this.i = []; }
  quad(a, b, c, d, n, uv, rep = [1, 1]) {   // corners a (bottom-left) b (bottom-right) c (top-right) d (top-left), seen from the front; n = outward normal.
    // rep[0] = how many times the cell repeats along a->b: an atlas cannot wrap, so the quad is cut into that many pieces, each carrying the whole cell
    const cnt = Math.max(1, Math.round(rep[0])), [u0, v0, u1, v1] = uv, lerp = (p, q, t) => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, p[2] + (q[2] - p[2]) * t];
    for (let m = 0; m < cnt; m++) {
      const t0 = m / cnt, t1 = (m + 1) / cnt, k = this.p.length / 3;
      [lerp(a, b, t0), lerp(a, b, t1), lerp(d, c, t1), lerp(d, c, t0)].forEach(q => { this.p.push(q[0], q[1], q[2]); this.n.push(n[0], n[1], n[2]); });
      this.u.push(u0, v0, u1, v0, u1, v1, u0, v1); this.i.push(k, k + 1, k + 2, k, k + 2, k + 3);
    }
  }
  geometry() { const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(this.p, 3)); g.setAttribute('normal', new T.Float32BufferAttribute(this.n, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(this.u, 2)); g.setIndex(this.i); g.computeBoundingSphere(); g.computeBoundingBox(); return g; }
}

/** an oriented box on the ground: centre (cx,cy) in map metres, f = unit forward (dx,dy), l along f, w across, from base y0 up by h. `front` = uv rect for the face toward -f (towards the traffic), `rest` for the others */
function box(B, cx, cy, f, l, w, y0, h, front, rest, rep = [1, 1], backRep = [1, 1]) {
  const sx = -f[1], sy = f[0];   // left of forward
  const P = (a, b, y) => [cx + f[0] * a + sx * b, y, -(cy + f[1] * a + sy * b)];   // a along f, b to the left
  const hl = l / 2, hw = w / 2, y1 = y0 + h;
  const n = (a, b) => [f[0] * a + sx * b, 0, -(f[1] * a + sy * b)];
  B.quad(P(-hl, hw, y0), P(-hl, -hw, y0), P(-hl, -hw, y1), P(-hl, hw, y1), n(-1, 0), front, rep);   // facing the traffic
  B.quad(P(hl, -hw, y0), P(hl, hw, y0), P(hl, hw, y1), P(hl, -hw, y1), n(1, 0), rest, backRep);
  B.quad(P(-hl, -hw, y0), P(hl, -hw, y0), P(hl, -hw, y1), P(-hl, -hw, y1), n(0, -1), rest);
  B.quad(P(hl, hw, y0), P(-hl, hw, y0), P(-hl, hw, y1), P(hl, hw, y1), n(0, 1), rest);
  B.quad(P(-hl, hw, y1), P(-hl, -hw, y1), P(hl, -hw, y1), P(hl, hw, y1), [0, 1, 0], rest);
}

/** the free ends: OSM line ends of drivable carriageways that touch no other carriageway (within its half width + 1.5 m) */
export function findRoadEnds() {
  const roads = D.R.filter(r => !SKIP.test(r.t) && !r.tn && r.p.length >= 2);
  const segs = []; roads.forEach((r, i) => { const hw = roadWidth(r) / 2; for (let k = 0; k < r.p.length - 1; k++) segs.push({ i, k, A: r.p[k], B: r.p[k + 1], hw }); });
  const dist = (q, A, B) => { const dx = B[0] - A[0], dy = B[1] - A[1], L = dx * dx + dy * dy || 1; let t = ((q[0] - A[0]) * dx + (q[1] - A[1]) * dy) / L; t = t < 0 ? 0 : t > 1 ? 1 : t; return Math.hypot(q[0] - A[0] - dx * t, q[1] - A[1] - dy * t); };
  const out = [];
  roads.forEach((r, i) => {
    const P = r.p, n = P.length;
    for (const end of [0, -1]) {
      const q = end === 0 ? P[0] : P[n - 1]; let touch = false;
      for (const s of segs) { if (s.i === i && ((end === 0 && s.k === 0) || (end === -1 && s.k === n - 2))) continue; if (s.i === i && n < 4 && Math.abs(s.k - (end === 0 ? 0 : n - 2)) < 2) continue; if (dist(q, s.A, s.B) < s.hw + TOUCH) { touch = true; break; } }
      if (touch) continue;
      let j = 1; const at = m => end === 0 ? P[m] : P[n - 1 - m];
      while (j < n - 1 && Math.hypot(q[0] - at(j)[0], q[1] - at(j)[1]) < 6) j++;
      const R = at(j), dx = q[0] - R[0], dy = q[1] - R[1], L = Math.hypot(dx, dy) || 1;
      out.push({ x: q[0], y: q[1], dx: dx / L, dy: dy / L, hw: roadWidth(r) / 2, ri: i, name: r.n || '', t: r.t });
    }
  });
  return { ends: out, segs };
}

export function addRoadEnds(scene) {
  const { ends, segs } = findRoadEnds();
  const onRoad = (x, y, ri) => { for (const s of segs) { if (s.i === ri) continue; const dx = s.B[0] - s.A[0], dy = s.B[1] - s.A[1], L = dx * dx + dy * dy || 1; let t = ((x - s.A[0]) * dx + (y - s.A[1]) * dy) / L; t = t < 0 ? 0 : t > 1 ? 1 : t; if (Math.hypot(x - s.A[0] - dx * t, y - s.A[1] - dy * t) < s.hw + 0.2) return true; } return false; };
  const B = new Buf(), LAMP = new Buf(), tex = atlas();
  const stripes = UV(0), hazard = UV(1), plate = UV(2), sheet = UV(3);
  const conc = UV(4);
  for (const e of ends) {
    roadEndStats.ends++;
    const f = [e.dx, e.dy], sx = -e.dy, sy = e.dx;
    // what is straight ahead: a carriageway within 20 m before any building = a junction / turning, no treatment
    let roadAt = null, wallAt = null;
    for (let d = 0.5; d <= STRAIGHT; d += 0.5) for (const lat of [-0.6 * e.hw, 0, 0.6 * e.hw]) { const x = e.x + e.dx * d + sx * lat, y = e.y + e.dy * d + sy * lat; if (roadAt === null && d > 0.5 && onRoad(x, y, e.ri)) roadAt = d; if (wallAt === null && hitsBuilding(x, y)) wallAt = d; }
    if (roadAt !== null && roadAt <= AHEAD_ROAD && (wallAt === null || roadAt < wallAt)) { roadEndStats.junction++; continue; }
    // the barrier stands just past the end of the tarmac (the road ends in a round cap of radius hw): d = hw + 0.5, or flush in front of a wall that is closer than that
    let d = e.hw + 0.5; if (wallAt !== null) d = Math.max(e.hw + 0.06, Math.min(d, wallAt - 0.3));
    // a neighbouring carriageway that runs past this end (two roads ending side by side): the barrier stops short of it, left and right separately
    const reach = e.hw + 0.9; let hl = reach, hr = reach, bx = e.x + e.dx * d, by = e.y + e.dy * d;
    for (let b = 0.5; b <= reach; b += 0.5) { if (hl === reach && onRoad(bx + sx * b, by + sy * b, e.ri)) hl = Math.max(0, b - 0.9); if (hr === reach && onRoad(bx - sx * b, by - sy * b, e.ri)) hr = Math.max(0, b - 0.9); }
    if (hl + hr < 2.5) { roadEndStats.junction++; continue; }   // no room for a barrier that stays off every other carriageway: leave it (the other road is the continuation)
    const mid = (hl - hr) / 2, cx = bx + sx * mid, cy = by + sy * mid, half = (hl + hr) / 2, W = half * 2, gy = Math.min(ground(cx, cy), ground(cx + sx * half, cy + sy * half), ground(cx - sx * half, cy - sy * half)) - 0.05;
    // footing: a low precast beam across the whole width, hazard band on the face toward the traffic
    box(B, cx, cy, f, 0.35, W, gy, 0.3, hazard, conc, [Math.max(1, W / 1.4), 1]);
    // posts every <= 3 m and two boards per span
    const spans = Math.max(1, Math.ceil(W / 3)), span = W / spans;
    for (let s = 0; s <= spans; s++) { const b = -half + s * span; box(B, cx + sx * b, cy + sy * b, f, 0.12, 0.12, gy + 0.3, 1.0, conc, conc); }
    for (let s = 0; s < spans; s++) { const b = -half + (s + 0.5) * span; for (const h of [0.62, 1.0]) box(B, cx - e.dx * 0.07 + sx * b, cy - e.dy * 0.07 + sy * b, f, 0.04, span - 0.1, gy + h, 0.28, stripes, stripes, [Math.max(1, (span - 0.1) / 1.5), 1]); }
    // amber lamps on the two end posts (emissive, own mesh)
    for (const side of [-1, 1]) { const b = side * half; box(LAMP, cx + sx * b, cy + sy * b, f, 0.16, 0.16, gy + 1.3, 0.16, conc, conc); }
    // sign: blue plate on a post at the right-hand kerb (right of the direction of travel INTO the end = right of -f = left of f), 0.8 m square, 1.9 m up
    { const b = half - 0.5, px = cx - e.dx * 0.5 + sx * b, py = cy - e.dy * 0.5 + sy * b; box(B, px, py, f, 0.08, 0.08, gy, 1.9, sheet, sheet); box(B, px - e.dx * 0.07, py - e.dy * 0.07, f, 0.03, 0.8, gy + 1.9, 0.8, plate, sheet); }
    // hoarding behind, where only open ground / a drop / the edge of the map lies behind the barrier
    let open = wallAt === null || wallAt > 14;
    if (open) { const hd0 = d + 5, wid = half + 2; for (let b = -wid; b <= wid && open; b += 1) if (onRoad(e.x + e.dx * hd0 + sx * b, e.y + e.dy * hd0 + sy * b, e.ri) || onRoad(e.x + e.dx * (hd0 - 0.6) + sx * b, e.y + e.dy * (hd0 - 0.6) + sy * b, e.ri)) open = false; }   // no hoarding across another carriageway
    if (open) { roadEndStats.hoardings++; const hd = d + 5, hx = e.x + e.dx * hd, hy = e.y + e.dy * hd, hwid = (half + 2) * 2; box(B, hx, hy, f, 0.1, hwid, Math.min(ground(hx, hy), ground(hx + sx * half, hy + sy * half), ground(hx - sx * half, hy - sy * half)) - 0.1, 2.9, sheet, sheet, [hwid / 1.6, 1], [hwid / 1.6, 1]);
    }
    // hard circles across the carriageway at the barrier line: the vehicle stops at it
    const nC = Math.ceil(W / 1.5); for (let s = 0; s < nC; s++) { const b = -half + (s + 0.5) * W / nC; addHard(cx + sx * b, cy + sy * b, 0.95, 'roadend'); }
    roadEndStats.treated++; roadEndStats.list.push({ x: +e.x.toFixed(1), y: +e.y.toFixed(1), road: e.name || '(' + e.t + ')', d: +d.toFixed(1), hoarding: open, wallAt });
  }
  if (!B.p.length) return;
  const mat = new T.MeshStandardMaterial({ map: tex, roughness: 0.6, metalness: 0.2, side: T.DoubleSide });
  const mesh = new T.Mesh(B.geometry(), mat); mesh.name = 'roadends'; mesh.userData.roadEnd = true; mesh.userData.noRoadClear = false; mesh.userData.noReflect = true; tileCull(mesh, 60); scene.add(mesh);   // tile-culled: only the ends in view are drawn
  const lm = new T.MeshStandardMaterial({ color: 0x3a2a08, emissive: 0xffa21a, emissiveIntensity: 0 }); registerLight(lm, 3.0);
  const lamps = new T.Mesh(LAMP.geometry(), lm); lamps.name = 'roadends-lamps'; lamps.userData.roadEnd = true; lamps.userData.noReflect = true; tileCull(lamps, 60); scene.add(lamps);
  window.__roadEnds = () => roadEndStats;
}
