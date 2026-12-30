// The two garages (card t_0b025d97): open workshop fronts in the slice, found on free plots beside the street, each with a neon sign from
// data/signs.js (kind 'garage'). MATERIALS: painted block walls (cream plaster over a teal skirt, grimy low down), corrugated zinc roof,
// power-floated concrete floor with oil stains, rubber tyres, painted steel drums. LIGHT: daylight through the open front; at dusk the
// fluorescent tubes and the window panes switch on (day-cycle driven, like the shop signs) and the neon board glows. CAMERA: judged from the
// chase camera 9-12 m back and 3-4 m up, and from the street at 1.7 m. Drive in and stop in the bay to open the workshop screen (workshop.js).
import * as T from '../vendor/three.module.min.js';
import { D, ground, roadWidth, roadWidthOld, roadDist, hitsBuilding, solids, insidePoly, bboxOf } from './world.js';
import { st } from './car.js';
import { SETTINGS } from './settings.js';
import { tr } from './i18n.js';
import { SIGNS } from '../data/signs.js';
import { makeSignBoard, NEON } from './signs.js';
import { paint, mergeColoured, rbox } from './props-models.js';
import { registerTint, registerLight } from './daycycle.js';
import { addAirSign } from './air.js';
import { addGlow } from './reflect.js';
import { addMarker } from './markers.js';
import { addKnockSet } from './knock.js';
import { STOPS } from './street-props.js';
import { setDestination } from './map.js';
import { setBanner } from './ui.js';
import { workshop, openWorkshop, updateWorkshop } from './workshop.js';
import { walker } from './walker.js';

const GS = SETTINGS.garages, GC = GS.colours, W = GS.w, Dp = GS.d, A = GS.apron, H = GS.wallH, WALK = /footway|path|steps|pedestrian/;
export const garages = [];
export const auto = { on: false, forced: false, fade: 0, g: null, tele: 0 };   // owned by autogarage.js (GO TO GARAGE auto-drive); here so this file can leave the banner to it

// ------------------------------------------------------------------------------------------------ where
function findSites(spawn) {
  const dbg = window.__propsDbg || {}, avoid = [].concat(dbg.lamps || [], dbg.rain || [], dbg.palm || [], dbg.slim || [], dbg.stalls || []).map(p => [p[0], -p[2]]);
  for (const s of STOPS) avoid.push([s.x, s.y]);
  const parks = D.P.map(p => ({ p, bb: bboxOf(p) }));
  const inPark = (x, y) => parks.some(k => x >= k.bb[0] && x <= k.bb[2] && y >= k.bb[1] && y <= k.bb[3] && insidePoly(x, y, k.p));
  const near = (x, y, r) => avoid.some(a => Math.abs(a[0] - x) < r && Math.abs(a[1] - y) < r && Math.hypot(a[0] - x, a[1] - y) < r);
  const out = [];
  for (const r of D.R) {
    if (WALK.test(r.t)) continue; const hw = roadWidth(r) / 2; if (hw < 3.2) continue;
    for (let i = 0; i < r.p.length - 1; i++) {
      const a = r.p[i], b = r.p[i + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 1) continue; const ux = (b[0] - a[0]) / L, uy = (b[1] - a[1]) / L;
      for (let s = 2; s < L - 2; s += 3) {
        const cx = a[0] + ux * s, cy = a[1] + uy * s, dsp = Math.hypot(cx - spawn.x, cy - spawn.y); if (dsp > 280) continue;
        for (const side of [-1, 1]) {
          const vx = -uy * side, vy = ux * side, lx = -vy, ly = vx, off = hw + 3.2, Fx = cx + vx * off, Fy = cy + vy * off;
          let ok = true;
          // wide1: the garages stay where they stood before the streets were widened (the route planner, the repair stop and the proofs were built round those frontages):
          // a site must also have been a free plot at the OLD kerb (old street width, old half width + 3.2 m), and only then is the frontage moved out to the new kerb
          const offO = roadWidthOld(r) / 2 + 3.2, FxO = cx + vx * offO, FyO = cy + vy * offO;
          for (let zz = -A - 1.2; zz <= Dp + 0.8 && ok; zz += 1.6) for (let xx = -W / 2 - 0.9; xx <= W / 2 + 0.9 && ok; xx += 1.5) {
            const px = FxO + lx * xx + vx * zz, py = FyO + ly * xx + vy * zz;
            if (zz < -A) { if (roadDist(px, py, false, true) > 0.2 && Math.abs(xx) < W / 2) ok = false; continue; }
            if (zz >= 0 && (roadDist(px, py, false, true) < 1.4 || inPark(px, py) || near(px, py, 1.7))) ok = false;
            else if (zz < 0 && roadDist(px, py, false, true) < 0.05) ok = false;
          }
          for (let zz = -A - 1.2; zz <= Dp + 0.8 && ok; zz += 1.6) for (let xx = -W / 2 - 0.9; xx <= W / 2 + 0.9 && ok; xx += 1.5) {
            const px = Fx + lx * xx + vx * zz, py = Fy + ly * xx + vy * zz;
            if (zz < -A) { if (roadDist(px, py) > 0.2 && Math.abs(xx) < W / 2) ok = false; continue; }   // the street must be right in front of the apron
            if (hitsBuilding(px, py)) ok = false;
            else if (zz >= 0 && (roadDist(px, py) < 1.4 || inPark(px, py) || near(px, py, 1.7))) ok = false;
            else if (zz < 0 && roadDist(px, py) < 0.05) ok = false;   // road1: the apron stops at the kerb, it never reaches into the carriageway
          }
          if (ok) out.push({ Fx, Fy, vx, vy, dsp, road: r.n || '' });
        }
      }
    }
  }
  return out;
}
const SKIPG = /footway|path|steps|pedestrian|cycleway|bridleway|corridor|service|track/;   // the road graph skips these (roadgraph.js)
function nodeDist(x, y) { let b = 1e9; for (const r of D.R) { if (SKIPG.test(r.t)) continue; for (const q of r.p) { const d = Math.hypot(q[0] - x, q[1] - y); if (d < b) b = d; } } return b; }
function choose(sites) {
  const picks = [];
  for (let gi = 0; gi < GS.count; gi++) {
    const aim = GS.aim[gi] ?? GS.aim[GS.aim.length - 1]; let best = null, bs = 1e9;
    for (const c of sites) { if (picks.some(p => Math.hypot(p.Fx - c.Fx, p.Fy - c.Fy) < GS.minApart)) continue; const sc = Math.abs(c.dsp - aim) + 3 * Math.max(0, nodeDist(c.Fx, c.Fy) - GS.nodeNear); if (sc < bs) { bs = sc; best = c; } }   // wide1: a frontage far from the nearest road-graph node makes the auto-drive loop round (a U-turn at the node): prefer frontages within nodeNear of one
    if (best) picks.push(best);
  }
  return picks;
}

// ------------------------------------------------------------------------------------------------ what
function buildGarage(name, signCol) {
  const P = [], add = (g, hex, shade) => { P.push(paint(g, hex, shade)); };
  const box = (w, h, d, x, y, z, hex, shade, bv = 0.03) => {
    if (Math.min(w, h, d) < 0.45 && w * h * d < 2) { add(new T.BoxGeometry(w, h, d).translate(x, y, z), hex, shade); return; }   // small fittings: plain 12-triangle boxes (triangle budget)
    const b = Math.min(bv, w / 2.4, h / 2.4, d / 2.4); add(rbox(w, h, d, b, Math.min(0.06, b * 2)).translate(x, y, z), hex, shade);
  };
  const cyl = (rt, rb, h, x, y, z, hex, seg = 9, shade) => add(new T.CylinderGeometry(rt, rb, h, seg).translate(x, y, z), hex, shade);
  const grime = h0 => y => 0.62 + 0.38 * Math.min(1, (y - h0) / 2.4);
  const hw = W / 2;
  // slab, foundation skirt and the apron that runs out over the pavement to the road
  box(W + 0.5, 0.7, Dp + 0.3, 0, -0.25, Dp / 2, 0x6c6e72);
  box(W - 0.1, 0.16, Dp - 0.1, 0, 0.0, Dp / 2, GC.floor, y => 0.9 + 0.1 * Math.min(1, (y + 1) * 1.4));
  box(W + 0.2, 0.14, A + 0.3, 0, -0.05, -A / 2, 0x80838a);
  // oil stains and the lift marking (thin, just proud of the floor)
  for (const [x, z, w, d] of [[-1.4, 4.2, 1.7, 1.1], [2.3, 5.8, 1.2, 1.5], [-3.1, 7.4, 1.3, 0.9], [0.4, 2.2, 2.1, 0.8]]) add(new T.CylinderGeometry(0.5, 0.5, 0.012, 14).scale(w, 1, d).translate(x, 0.092, z), 0x1b1c20);
  for (const [w, d, x, z] of [[4.2, 0.1, 0, 3.0], [4.2, 0.1, 0, 7.0], [0.1, 4.0, -2.1, 5.0], [0.1, 4.0, 2.1, 5.0]]) add(new T.BoxGeometry(w, 0.014, d).translate(x, 0.095, z), GC.hazard);
  for (let i = 0; i < 12; i++) add(new T.BoxGeometry(0.5, 0.015, 0.34).translate(-hw + 0.5 + i * (W - 1) / 11, 0.1, 0.2), i % 2 ? 0x15151a : GC.hazard);   // hazard strip across the entrance
  // walls: block + plaster over a teal painted skirt; the back wall carries the shelving, windows and pegboard
  const wall = (w, h, d, x, z) => { box(w, h, d, x, h / 2, z, GC.wall, grime(0.2)); };
  wall(W, H, 0.35, 0, Dp - 0.18); wall(0.35, H, Dp, -hw + 0.18, Dp / 2); wall(0.35, H, Dp, hw - 0.18, Dp / 2);
  box(W + 0.04, 1.05, 0.4, 0, 0.55, Dp - 0.18, GC.trim); for (const s of [-1, 1]) box(0.4, 1.05, Dp + 0.04, s * (hw - 0.18), 0.55, Dp / 2, GC.trim);
  for (const s of [-1, 1]) box(0.5, H + 0.2, 0.5, s * (hw - 0.06), (H + 0.2) / 2, Dp - 0.1, GC.trim);   // corner piers
  // roof: corrugated zinc sheet, tilted to shed water to the front, on a fascia and header beam
  const roof = new T.PlaneGeometry(W + 1.8, Dp + 2.1, 56, 1); roof.rotateX(-Math.PI / 2);
  { const pa = roof.attributes.position; for (let i = 0; i < pa.count; i++) pa.setY(i, 0.05 * Math.sin(pa.getX(i) * 9.4)); roof.rotateX(-0.07); roof.translate(0, H + 0.45, Dp / 2 - 0.4); roof.computeVertexNormals(); }
  add(roof, GC.roof, y => 0.78 + 0.45 * Math.min(1, Math.max(0, (y - H) * 1.2)));
  box(W + 1.9, 0.5, 0.22, 0, H + 0.2, -0.72, GC.trim); box(W + 0.4, 0.95, 0.5, 0, H - 0.5, -0.05, GC.trim);   // fascia, header beam
  box(W + 0.2, 0.4, 0.5, 0, H - 1.2, -0.05, 0x3c3f46);                                                       // the rolled-up shutter drum
  for (const s of [-1, 1]) { cyl(0.17, 0.2, H, s * (hw - 0.1), H / 2, -0.78, 0x56626e); cyl(0.22, 0.22, 0.85, s * (hw - 0.1), 0.43, -0.78, GC.hazard); cyl(0.225, 0.225, 0.1, s * (hw - 0.1), 0.5, -0.78, 0x15151a); }
  // sign frame on the roof edge (the neon board itself is a separate lit mesh)
  box(8.7, 2.1, 0.22, 0, H + 1.55, -0.72, 0x15151a); for (const s of [-1, 1]) box(0.14, 0.9, 0.14, s * 3.8, H + 0.62, -0.72, 0x3c3f46);
  // inside: tyre stacks, drums, workbench with a red toolbox, shelving with crates, pegboard
  const tyre = (x, z, n) => { for (let k = 0; k < n; k++) add(new T.TorusGeometry(0.33, 0.13, 6, 12).rotateX(Math.PI / 2).translate(x, 0.2 + k * 0.26, z), GC.rubber); };
  tyre(-hw + 0.9, 3.0, 4); tyre(-hw + 0.9, 4.1, 3); tyre(hw + 1.2, -1.2, 3);
  GC.drum.forEach((c, k) => { const x = -hw + 0.8 + k * 0.7, z = 6.4 + (k % 2) * 0.5; cyl(0.3, 0.3, 0.9, x, 0.55, z, c, 9, y => 0.8 + 0.3 * Math.min(1, y)); add(new T.TorusGeometry(0.3, 0.025, 4, 12).rotateX(Math.PI / 2).translate(x, 0.82, z), 0x2a2d33); add(new T.TorusGeometry(0.3, 0.025, 4, 12).rotateX(Math.PI / 2).translate(x, 0.3, z), 0x2a2d33); });
  cyl(0.3, 0.3, 0.9, hw + 1.9, 0.5, -1.0, GC.drum[0]); cyl(0.3, 0.3, 0.9, hw + 1.7, 0.5, -0.2, GC.drum[1]);
  box(2.2, 0.08, 0.8, hw - 1.4, 0.92, 2.5, 0x8a6a45); for (const s of [-1, 1]) for (const z of [2.2, 2.8]) box(0.08, 0.9, 0.08, hw - 1.4 + s * 1.0, 0.45, z, 0x3c3f46);
  box(0.75, 1.15, 0.55, hw - 0.6, 0.6, 3.7, 0xc4302b); box(0.8, 0.06, 0.6, hw - 0.6, 1.19, 3.7, 0x9a2420);
  box(0.9, 1.2, 0.5, hw - 1.6, 0.6, 6.5, 0x4a4f58);
  for (let s = 0; s < 3; s++) box(2.9, 0.06, 0.5, -1.5, 0.5 + s * 0.8, Dp - 0.55, 0x56626e);   // shelving
  for (const s of [-1.5 - 1.38, -1.5 + 1.38]) box(0.07, 2.2, 0.5, s, 1.1, Dp - 0.55, 0x56626e);
  [[-2.4, 0.65], [-1.7, 0.65], [-0.9, 0.65], [-2.2, 1.45], [-1.2, 1.45], [-1.6, 2.2]].forEach(([x, y], k) => box(0.55, 0.34, 0.42, x, y - 0.1 + (y > 2 ? -0.1 : 0.0) + 0.2, Dp - 0.55, [0xb98b55, 0xa9794a, 0xcaa46a][k % 3]));
  box(2.6, 1.3, 0.05, 2.7, 2.0, Dp - 0.38, 0x3a3f4a);   // pegboard
  [[2.0, 2.3, 0xf2b705], [2.5, 2.2, 0xd05a34], [3.0, 2.35, 0x2a5fb5], [3.4, 2.1, 0xf2b705], [2.3, 1.7, 0x2a5fb5], [3.1, 1.75, 0xd05a34]].forEach(([x, y, c]) => box(0.28, 0.07, 0.04, x, y, Dp - 0.4, c));
  const body = new T.Mesh(mergeColoured(P), new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0.08, side: T.DoubleSide })); registerTint(body.material, 0xffffff); body.name = 'garage-body';
  // lights: fluorescent tubes (white) and window panes (warm at night)
  const tubes = [], panes = [];
  for (const z of [2.0, 4.6, 7.2]) tubes.push(new T.BoxGeometry(2.4, 0.07, 0.14).translate(0, H - 0.2, z));
  tubes.push(new T.BoxGeometry(W - 1.6, 0.06, 0.1).translate(0, H - 0.98, -0.35));
  for (const x of [-3.6, -0.2, 3.2]) panes.push(new T.BoxGeometry(1.7, 0.9, 0.05).translate(x, 3.3, Dp - 0.38));
  const mTube = new T.MeshStandardMaterial({ color: 0xcdd5da, emissive: 0xfff1cf, emissiveIntensity: 0, roughness: 0.4 }), mPane = new T.MeshStandardMaterial({ color: 0x1b2733, emissive: 0xffc977, emissiveIntensity: 0, roughness: 0.2, metalness: 0.4 });
  registerLight(mTube, 3.0); registerLight(mPane, 1.6);
  const mkTube = new T.Mesh(mergeColoured(tubes.map(g => paint(g, 0xffffff))), mTube), mkPane = new T.Mesh(mergeColoured(panes.map(g => paint(g, 0xffffff))), mPane);
  const sign = makeSignBoard(name, signCol, 8.3, 1.85); sign.position.set(0, H + 1.55, -0.85); sign.rotation.y = Math.PI;
  // painted floor lettering for the bay
  const c = document.createElement('canvas'); c.width = 512; c.height = 128; const g = c.getContext('2d'); g.fillStyle = '#f2c10a'; g.font = '900 78px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(tr('sign_repair_bay'), 256, 70);
  const tx = new T.CanvasTexture(c); tx.colorSpace = T.SRGBColorSpace; tx.anisotropy = 4;
  const text = new T.Mesh(new T.PlaneGeometry(4.2, 1.05).rotateX(-Math.PI / 2), new T.MeshBasicMaterial({ map: tx, transparent: true, opacity: 0.85, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }));
  text.rotation.y = Math.PI; text.position.set(0, 0.106, 1.5); text.renderOrder = 3; text.userData.noShadow = true;
  const grp = new T.Group(); grp.add(body, mkTube, mkPane, sign, text); grp.name = 'garage-' + name; for (const m of [mkTube, mkPane, sign, text]) { m.castShadow = false; }
  return grp;
}

export function initGarages(scene, spawn) {
  const sites = findSites(spawn), picks = choose(sites);
  console.log(`[garages] ${sites.length} free plots, ${picks.length} garages placed`);
  const names = SIGNS.filter(s => s.kind === 'garage');
  picks.forEach((p, i) => {
    const nm = names[i % names.length] || { text: GS.names[i], color: 'amber' }, g = buildGarage(nm.text, nm.color);
    const th = Math.atan2(p.vx, -p.vy), gy = ground(p.Fx + p.vx * Dp / 2, p.Fy + p.vy * Dp / 2);
    g.position.set(p.Fx, gy, -p.Fy); g.rotation.y = th; scene.add(g); g.updateMatrixWorld(true);
    const ux = -p.vy, uy = p.vx, P = (lx, lz) => [p.Fx + ux * lx + p.vx * lz, p.Fy + uy * lx + p.vy * lz];
    // solid walls: back + two sides (thin polygons for hitsBuilding)
    const rect = (x0, x1, z0, z1) => { const q = [P(x0, z0), P(x1, z0), P(x1, z1), P(x0, z1)]; solids.push({ p: q, bb: bboxOf(q) }); };
    rect(-W / 2 - 0.1, W / 2 + 0.1, Dp - 0.38, Dp + 0.1); rect(-W / 2 - 0.1, -W / 2 + 0.36, 0, Dp); rect(W / 2 - 0.36, W / 2 + 0.1, 0, Dp);
    const gc = P(0, (GS.stop.v0 + GS.stop.v1) / 2), e = { name: nm.text, x: gc[0], y: gc[1], fx: p.Fx, fy: p.Fy, ux, uy, vx: p.vx, vy: p.vy, road: p.road, dwell: 0, inhibit: false };
    e.marker = addMarker({ x: gc[0], y: gc[1], kind: 'garage', label: nm.text, near: false, hot: false }); garages.push(e);
    // glow on the air and the wet road in front of the sign and the open bay
    const sp = new T.Vector3(0, H + 1.55, -1.2).applyMatrix4(g.matrixWorld), col = NEON[nm.color] ? [[0.24, 0.94, 1], [1, 0.2, 0.8], [1, 0.69, 0.18], [0.3, 1, 0.48]][['cyan', 'magenta', 'amber', 'green'].indexOf(nm.color)] : [1, 0.7, 0.2];
    addAirSign(sp.x, sp.y, sp.z, col, 4.2); addGlow(sp.x, gy, sp.z, sp.y - gy, 2.6, col, 0.9);
    const bp = new T.Vector3(0, H - 0.3, 4.6).applyMatrix4(g.matrixWorld); addAirSign(bp.x, bp.y, bp.z, [1, 0.9, 0.7], 3.0);
    // knock-over dressing on the forecourt: cones, an A-frame sign, plant pots
    const at = (lx, lz, extra = {}) => { const q = P(lx, lz); return Object.assign({ x: q[0], y: q[1], rot: i * 1.7 + lx }, extra); };
    addKnockSet(scene, 'cone', [at(-4.4, -2.0), at(-4.9, -3.0), at(4.5, -2.4), at(5.2, -1.5), at(-1.8, -2.9)]);
    addKnockSet(scene, 'sign', [at(-W / 2 - 1.6, -1.2, { rot: Math.atan2(p.vx, -p.vy) })]); addKnockSet(scene, 'pot', [at(-W / 2 + 0.5, -1.4), at(W / 2 - 0.5, -1.45), at(W / 2 + 1.5, -0.2)]);
  });
  return garages;
}

// ------------------------------------------------------------------------------------------------ per frame
let was100 = false;
export function nearestGarage() { let best = null, bd = 1e9; for (const g of garages) { const d = Math.hypot(g.x - st.x, g.y - st.y); if (d < bd) { bd = d; best = g; } } return best ? { g: best, d: bd } : null; }
export function updateGarages(dt, now) {
  updateWorkshop(dt);
  if (!garages.length) return;
  const n = nearestGarage(), wrecked = st.damage >= 100, hurt = st.damage >= 75;   // nav2: from 75 % the banner says where the nearest garage is; at 100 % the vehicle is broken down and tow.js owns the screen
  for (const g of garages) { g.marker.near = g === n.g; g.marker.hot = hurt && g === n.g; }
  if (auto.on || st.broken) { /* autogarage.js / tow.js own the banner */ } else if (hurt && !workshop.open) setBanner('GET TO A GARAGE<small>' + n.g.name + '  -  ' + Math.round(n.d) + ' m</small>'); else setBanner(null);
  if (wrecked && !was100) { setDestination(n.g.x, n.g.y, 'garage'); }   // the map route points the way the moment the jeepney gives up
  was100 = wrecked;
  if (workshop.open || workshop.busy) { st.v *= Math.pow(0.002, dt); return; }
  for (const g of garages) {
    const dx = st.x - g.fx, dy = st.y - g.fy, u = dx * g.ux + dy * g.uy, v = dx * g.vx + dy * g.vy, S = GS.stop;
    const inside = Math.abs(u) < S.halfU && v > S.v0 && v < S.v1;
    if (!inside) { g.dwell = 0; if (g.inhibit && (Math.abs(u) > S.halfU + 3 || v < S.v0 - 3.5 || v > S.v1 + 3)) g.inhibit = false; continue; }
    if (g.inhibit || walker.on) continue;
    if (Math.abs(st.v) < S.speed) { g.dwell += dt; if (g.dwell >= S.dwell) { g.dwell = 0; g.inhibit = true; st.v = 0; openWorkshop(g.name); } } else g.dwell = 0;
  }
}
/** the workshop's ✕: stay put until the jeepney leaves the bay (so it does not reopen at once) */
export function garagesInfo() { return garages.map(g => ({ name: g.name, x: +g.x.toFixed(1), y: +g.y.toFixed(1), fx: +g.fx.toFixed(1), fy: +g.fy.toFixed(1), vx: g.vx, vy: g.vy, road: g.road })); }
