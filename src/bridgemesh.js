// Footbridges, skywalks and covered ways (card bridges2). One group of merged meshes per bridge (7 draw calls at most, only for a bridge that is in view).
// MATERIALS: deck slab, fascia beams, piers, stair risers and stringers = poured concrete (formwork, stains, joints: levelkit concreteTex); walking surface and treads =
// broom-finished concrete with a yellow-painted nosing; handrails, posts and roof frame = painted steel (teal / white / blue by bridge); infill = vertical steel balusters;
// roof = corrugated painted sheet; signs = our own lettering on plates. LIGHT: sun and sky by day; at night a white LED trough under the roof ridge (or lamp heads on poles on an
// open deck), LED strips under the fascia over a road, glow pools of warm white light on the road under the deck, and the plates glow from within.
// CAMERA: judged from the chase camera (4-9 m behind the vehicle, 4.5 m up) driving under the deck, and from 1.7 m eye height on the deck.
import * as T from '../vendor/three.module.min.js';
import { tr } from './i18n.js';
import { Buf, levelMats, signUV, bar } from './levelkit.js';
import { ground, D, addHard, roadWidth } from './world.js';
import { SETTINGS } from './settings.js';
import { LV, prepareBridge, bridgeTopAt } from './levels.js';
import { markShadows } from './shadows.js';
import { addDrip } from './dripreg.js';

const BS = SETTINGS.levels.bridge;
const W = (x, y, h) => [x, h, -y];
export const bridgeStats = { tris: 0, meshes: 0, roofs: 0 };
const PAINTS = [   // steel paint, roof tint, concrete tint
  { steel: [0.14, 0.34, 0.33], roof: [1, 1, 1], conc: [1, 1, 1], name: 'teal green' },
  { steel: [0.80, 0.82, 0.82], roof: [0.92, 0.95, 1.0], conc: [1.04, 1.03, 1.0], name: 'white grey' },
  { steel: [0.14, 0.24, 0.43], roof: [0.85, 0.95, 1.1], conc: [0.97, 0.98, 1.0], name: 'blue' },
];
const KERB = 0.15, NOSE = [0.82, 0.66, 0.12];
function buildBridge(b, out, signs) {
  prepareBridge(b);
  const P = PAINTS[b.id % PAINTS.length], hw = BS.hw, th = BS.thick;
  const conc = new Buf(), deck = new Buf(), steel = new Buf(), roof = new Buf(), infill = new Buf(), led = new Buf(), sign = new Buf(), glow = new Buf();
  const CON = P.conc.map(v => v * 0.9), CONd = P.conc.map(v => v * 0.62), DECK = [0.9, 0.9, 0.9], STEEL = P.steel, RAIL = P.steel.map(v => Math.min(1, v * 1.5 + 0.1)), LED = [1, 0.95, 0.82];
  const S = s => { const q = b.at(s); return { s, x: q[0], y: q[1], tx: q[2], ty: q[3], nx: -q[3], ny: q[2] }; };
  const wp = (m, off, h) => W(m.x + m.nx * off, m.y + m.ny * off, h);
  const gAt = (m, off) => ground(m.x + m.nx * off, m.y + m.ny * off);
  const roofed = b.cross || b.L >= BS.roofMinLen;
  // ------------- the spine: ordered samples from the foot of stair A over the deck to the foot of stair B -------------
  const spine = [];   // { m (sample), h (walking-line height), st (on stairs) }
  const nA = b.stairA.length, nB = b.stairB.length;
  for (let k = nA; k >= 1; k--) { const st = b.stairA[k - 1]; spine.push({ m: S(st.s), h: st.top, st: true, k }); }
  const n = Math.max(1, Math.ceil(b.sB - b.sA)); for (let i = 0; i <= n; i++) { const s = b.sA + (b.sB - b.sA) * i / n; spine.push({ m: S(s), h: b.topAt(s), st: false }); }
  for (let k = 1; k <= nB; k++) { const st = b.stairB[k - 1]; spine.push({ m: S(st.s), h: st.top, st: true, k }); }
  // the stair "pitch" points: nosing line from the deck edge down to the foot (stair tread k spans s_{k-1}..s_k at height top_k)
  const stairSides = [[b.stairA, b.sA, -1], [b.stairB, b.sB, 1]];
  // ------------- deck -------------
  for (let i = 0; i < n; i++) {
    const s0 = b.sA + (b.sB - b.sA) * i / n, s1 = b.sA + (b.sB - b.sA) * (i + 1) / n, a = S(s0), c = S(s1), h0 = b.topAt(s0), h1 = b.topAt(s1);
    const w = hw - 0.14, vv = [s0 * 0.5, s1 * 0.5];
    deck.quad(wp(a, -w, h0), wp(c, -w, h1), wp(c, w, h1), wp(a, w, h0), DECK, [0, vv[0], 1, vv[1]]);                       // walking surface
    for (const sd of [-1, 1]) {
      deck.quad(wp(a, sd * w, h0 + KERB), wp(c, sd * w, h1 + KERB), wp(c, sd * hw, h1 + KERB), wp(a, sd * hw, h0 + KERB), [0.75, 0.75, 0.74], [0, 0, 1, 1]);   // kerb top
      conc.quad(wp(a, sd * w, h0), wp(c, sd * w, h1), wp(c, sd * w, h1 + KERB), wp(a, sd * w, h0 + KERB), CON, [s0 * 0.5, 0, s1 * 0.5, 0.08]);              // kerb inner face
      conc.quad(wp(a, sd * hw, h0 - th), wp(c, sd * hw, h1 - th), wp(c, sd * hw, h1 + KERB), wp(a, sd * hw, h0 + KERB), CON, [s0 * 0.5, 0, s1 * 0.5, (th + KERB) * 0.5]);   // fascia (the long beam you see from the road)
    }
    conc.quad(wp(a, hw, h0 - th), wp(c, hw, h1 - th), wp(c, -hw, h1 - th), wp(a, -hw, h0 - th), CONd, [0, vv[0], 1, vv[1]]);   // soffit
  }
  // expansion joints every 12 m (dark seams across the deck), drain spouts every 8 m under the fascia
  for (let s = b.sA + 6; s < b.sB - 3; s += 12) { const a = S(s), c = S(s + 0.05), h = b.topAt(s) + 0.005; deck.quad(wp(a, -hw + 0.14, h), wp(c, -hw + 0.14, h), wp(c, hw - 0.14, h), wp(a, hw - 0.14, h), [0.12, 0.12, 0.12]); }
  for (let s = b.sA + 4; s < b.sB - 2; s += 8) { const a = S(s); for (const sd of [-1, 1]) { const l = [a.x + a.nx * (hw + 0.02 * sd) * 1, 0]; steel.box(wp(a, sd * (hw - 0.02), b.topAt(s) - th - 0.08), [0.04 * a.tx, 0, -0.04 * a.ty], [0, 0.1, 0], [sd * -a.ty * 0.05, 0, -sd * a.tx * 0.05], [0.1, 0.1, 0.1]); } }
  // cross beams under the deck every 4 m (only the road deck: they show from the carriageway)
  if (b.cross) for (let s = b.sA + 2; s < b.sB - 1; s += 4) { const a = S(s), h = b.topAt(s) - th; conc.box(wp(a, 0, h - 0.12), [0.14 * a.tx, 0, -0.14 * a.ty], [0, 0.12, 0], [-a.ty * (hw - 0.05), 0, -a.tx * (hw - 0.05)], CONd, 1); }
  // ------------- stairs -------------
  const g0m = m => ground(m.x, m.y);
  for (const [list, base, dir] of stairSides) {
    let prevTop = b.topAt(base);
    list.forEach((st, i) => {
      const s0 = base + dir * i * BS.run, s1 = base + dir * (i + 1) * BS.run, a = S(s0), c = S(s1), y = st.top, w = hw - 0.0;
      deck.quad(wp(a, -w, y), wp(c, -w, y), wp(c, w, y), wp(a, w, y), DECK, [0, i * 0.15, 1, i * 0.15 + 0.15]);                  // tread
      const nose = Math.min(0.1, BS.run * 0.3); const n1 = S(s0 + dir * -nose * 0); deck.quad(wp(a, -w, y + 0.004), wp(S(s0 + dir * nose), -w, y + 0.004), wp(S(s0 + dir * nose), w, y + 0.004), wp(a, w, y + 0.004), NOSE);   // painted yellow nosing
      conc.quad(wp(a, -w, y), wp(a, w, y), wp(a, w, prevTop), wp(a, -w, prevTop), CON, [0, 0, 1, 0.1]);                              // riser
      for (const sd of [-1, 1]) {   // stringer wall: from the ground up to the tread, stepped
        const g0 = gAt(a, sd * w), g1 = gAt(c, sd * w), low = Math.min(g0, g1) - 0.12;
        conc.quad(wp(a, sd * w, Math.min(low, prevTop - th - 0.3)), wp(c, sd * w, Math.min(low, y - th - 0.3)), wp(c, sd * w, y), wp(a, sd * w, prevTop), CON, [s0 * 0.5, 0, s1 * 0.5, 1.2]);
      }
      if (i % 3 === 1 && y - Math.min(g0m(a), g0m(c)) < 2.2) for (const o of [-0.85, 0, 0.85]) addHard(a.x + a.nx * o + a.tx * dir * 0.3, a.y + a.ny * o + a.ty * dir * 0.3, 0.8, 'stairs');   // the low part of a flight is solid for the vehicle
      prevTop = y;
    });
  }
  // under-stair soffit: sloped plate from the deck edge to the foot, so the volume under the flight reads solid (no see-through to the sky)
  for (const [list, base, dir] of stairSides) { if (!list.length) continue; const a = S(base), z = S(list[list.length - 1].s), ha = b.topAt(base) - th, hz = list[list.length - 1].top - th; conc.quad(wp(a, -hw, ha), wp(z, -hw, hz), wp(z, hw, hz), wp(a, hw, ha), CONd, [0, 0, 1, 3]); }
  // ------------- handrails, posts, baluster infill -------------
  let acc = 0, prev = null; const posts = [];
  spine.forEach((e, i) => { if (prev) acc += Math.hypot(e.m.x - prev.m.x, e.m.y - prev.m.y); if (i === 0 || i === spine.length - 1 || acc >= 1.5 && !(e.st && e.k % 2)) { posts.push(e); acc = 0; } prev = e; });
  const rail = BS.rail, baseH = e => e.h + (e.st ? 0 : KERB);
  for (const sd of [-1, 1]) {
    const off = sd * (hw - 0.04);
    for (let i = 0; i < spine.length - 1; i++) {
      const a = spine[i], c = spine[i + 1], ba = baseH(a), bc = baseH(c);
      infill.quad(wp(a.m, off, ba + 0.06), wp(c.m, off, bc + 0.06), wp(c.m, off, bc + rail - 0.1), wp(a.m, off, ba + rail - 0.1), [0.8, 0.85, 0.85], [a.m.s * 1, 0, c.m.s * 1, 1]);   // baluster panel (one repeat = 1 m)
      bar(steel, wp(a.m, off, ba + rail), wp(c.m, off, bc + rail), 0.04, 0.025, RAIL);                    // handrail (top, worn bright)
      bar(steel, wp(a.m, off, ba + rail * 0.5), wp(c.m, off, bc + rail * 0.5), 0.02, 0.015, STEEL);         // mid rail
      bar(steel, wp(a.m, off, ba + 0.07), wp(c.m, off, bc + 0.07), 0.025, 0.03, STEEL);                     // bottom rail
    }
    for (const e of posts) steel.box(wp(e.m, off, baseH(e) + rail / 2), [0.025, 0, 0], [0, rail / 2, 0], [0, 0, 0.025], STEEL);
  }
  // ------------- roof canopy: a low gable of corrugated sheet on steel portal frames every 3 m -------------
  let roofSpine = null;
  if (roofed) {
    bridgeStats.roofs++;
    roofSpine = spine.filter((e, i) => i % (e.st ? 3 : 1) === 0 || i === spine.length - 1);
    const rh = BS.roofH, ew = hw + 0.4, rise = 0.45, RT = P.roof, GUT = [0.6, 0.62, 0.62];
    for (let i = 0; i < roofSpine.length - 1; i++) {
      const a = roofSpine[i], c = roofSpine[i + 1], ha = baseH(a) + rh + 0.0, hc = baseH(c) + rh, len = Math.hypot(c.m.x - a.m.x, c.m.y - a.m.y);
      for (const sd of [-1, 1]) {
        roof.quad(wp(a.m, sd * ew, ha), wp(c.m, sd * ew, hc), wp(c.m, 0, hc + rise), wp(a.m, 0, ha + rise), RT, [0, a.m.s * 0.5, 1, c.m.s * 0.5]);   // sheet slope
        steel.quad(wp(a.m, sd * ew, ha - 0.1), wp(c.m, sd * ew, hc - 0.1), wp(c.m, sd * ew, hc + 0.02), wp(a.m, sd * ew, ha + 0.02), GUT, [0, 0, 1, 1]);   // gutter fascia
      }
      led.quad(wp(a.m, -0.14, ha + rise - 0.1), wp(c.m, -0.14, hc + rise - 0.1), wp(c.m, 0.14, hc + rise - 0.1), wp(a.m, 0.14, ha + rise - 0.1), LED);   // the LED trough under the ridge
    }
    const frame = roofSpine.filter((e, i) => i % (e.st ? 2 : 3) === 0 || i === roofSpine.length - 1);
    for (const e of frame) {
      const h0 = baseH(e);
      for (const sd of [-1, 1]) {
        steel.box(wp(e.m, sd * (hw - 0.04), h0 + rh / 2 + 0.5), [0.04, 0, 0], [0, rh / 2, 0], [0, 0, 0.04], STEEL);            // column
        bar(steel, wp(e.m, sd * (hw - 0.04), h0 + rh - 0.05), wp(e.m, 0, h0 + rh + rise - 0.03), 0.03, 0.04, STEEL);        // rafter
        bar(steel, wp(e.m, sd * ew, h0 + rh), wp(e.m, sd * (hw - 0.04), h0 + rh - 0.05), 0.03, 0.04, STEEL);
      }
      bar(steel, wp(e.m, -(hw - 0.04), h0 + rh - 0.28), wp(e.m, hw - 0.04, h0 + rh - 0.28), 0.02, 0.02, STEEL);   // tie rod
    }
  } else {
    // open deck: lamp posts alternating sides every lampGap, a lit head on a short arm
    for (let s = b.sA + 3, k = 0; s < b.sB - 1.5; s += BS.lampGap, k++) {
      const m = S(s), sd = k % 2 ? 1 : -1, h = b.topAt(s) + KERB, o = sd * (hw - 0.04);
      steel.box(wp(m, o, h + 1.8), [0.04, 0, 0], [0, 1.8, 0], [0, 0, 0.04], STEEL);
      bar(steel, wp(m, o, h + 3.55), wp(m, o - sd * 0.9, h + 3.55), 0.03, 0.03, STEEL);
      led.box(wp(m, o - sd * 0.9, h + 3.5), [0.28 * m.tx, 0, -0.28 * m.ty], [0, 0.04, 0], [-m.ty * 0.1, 0, -m.tx * 0.1], LED);
    }
  }
  // ------------- piers: twin columns over a road (with hazard guards at the road edge), one central column under a walkway -------------
  for (const s of b.piers) {
    const m = S(s), gy = b.topAt(Math.max(b.sA, Math.min(b.sB, s))) - th, lat = [-m.ty, 0, -m.tx], al = [m.tx, 0, -m.ty], twin = b.cross;
    const cols = twin ? [-hw + 0.45, hw - 0.45] : [0];
    for (const o of cols) {
      const g = gAt(m, o), w = twin ? 0.3 : 0.4, d = twin ? 0.36 : 0.32, top = gy - 0.5;
      addHard(m.x + m.nx * o, m.y + m.ny * o, 0.5, 'pier');   // a pier is solid for the vehicle
      conc.box(W(m.x + m.nx * o, m.y + m.ny * o, (g - 0.3 + top) / 2), al.map(v => v * d), [0, (top - g + 0.3) / 2, 0], lat.map(v => v * w), CON, 2);   // shaft
      conc.box(W(m.x + m.nx * o, m.y + m.ny * o, g + 0.2), al.map(v => v * (d + 0.1)), [0, 0.2, 0], lat.map(v => v * (w + 0.1)), CONd, 2);               // plinth
      if (twin) for (const sd of [-1, 1]) {   // black-and-yellow guard bands on the faces that face the carriageway (the faces along the road = the lateral faces)
        const f = [m.x + m.nx * (o + sd * (w + 0.01)), m.y + m.ny * (o + sd * (w + 0.01))], uv = signUV('warn', '');
        const a1 = [f[0] - m.tx * d, f[1] - m.ty * d], a2 = [f[0] + m.tx * d, f[1] + m.ty * d]; sign.quad(W(a1[0], a1[1], g + 0.5), W(a2[0], a2[1], g + 0.5), W(a2[0], a2[1], g + 1.7), W(a1[0], a1[1], g + 1.7), [1, 1, 1], uv);
      }
    }
    const capW = hw + 0.3, capH = 0.5;   // cap beam (hammerhead) across the deck width, under the soffit
    conc.box(wp(m, 0, gy - capH / 2), al.map(v => v * (twin ? 0.42 : 0.5)), [0, capH / 2, 0], lat.map(v => v * capW), CON, 2);
  }
  // ------------- signs: clearance plates over a road, name plates at the stair heads -------------
  const plate = (m, sd, h, w, uv, lift = 0) => { const o = sd * (hw + 0.03); sign.quad(wp(S(m.s - w / 2), o, h - w / 4 + lift), wp(S(m.s + w / 2), o, h - w / 4 + lift), wp(S(m.s + w / 2), o, h + w / 4 + lift), wp(S(m.s - w / 2), o, h + w / 4 + lift), [1, 1, 1], sd > 0 ? uv : [uv[2], uv[1], uv[0], uv[3]]); };
  if (b.cross) {
    const mid = (b.sIn + b.sOut) / 2, m = S(mid); let gm = -1e9; for (let s = b.sIn; s <= b.sOut; s += 1) { const q = S(s); gm = Math.max(gm, gAt(q, 0)); }
    const clear = Math.floor((b.topAt(mid) - th - gm) * 10) / 10, hh = b.topAt(mid) - th - 0.62;
    for (const sd of [-1, 1]) { plate(m, sd, hh, 2.6, signUV('clear', clear.toFixed(1) + ' m', tr('sign_clearance'))); }
    b.clearSign = clear;
  }
  const nm = b.road || 'FOOTBRIDGE';
  for (const [s, dirv] of [[b.sA + 3, 1], [b.sB - 3, -1]]) { const m = S(s), h = b.topAt(s); if (b.sB - b.sA > 12) for (const sd of [-1, 1]) { const o = sd * (hw + 0.03); const hh = h - th / 2 - 0.05; sign.quad(wp(S(s - 0.8), o, hh - 0.2), wp(S(s + 0.8), o, hh - 0.2), wp(S(s + 0.8), o, hh + 0.2), wp(S(s - 0.8), o, hh + 0.2), [1, 1, 1], sd > 0 ? signUV('name', tr('sign_footbridge'), nm.toUpperCase().slice(0, 22)) : (u => [u[2], u[1], u[0], u[3]])(signUV('name', tr('sign_footbridge'), nm.toUpperCase().slice(0, 22)))); } }
  // ------------- LED under the fascia of a road deck, and the glow on the road below -------------
  if (b.cross) {
    for (const sd of [-1, 1]) for (let i = 0; i < n; i++) { const s0 = b.sA + (b.sB - b.sA) * i / n, s1 = b.sA + (b.sB - b.sA) * (i + 1) / n, a = S(s0), c = S(s1), h0 = b.topAt(s0) - th - 0.02, h1 = b.topAt(s1) - th - 0.02; led.quad(wp(a, sd * (hw - 0.62), h0), wp(c, sd * (hw - 0.62), h1), wp(c, sd * (hw - 0.2), h1), wp(a, sd * (hw - 0.2), h0), LED); }
    for (let s = b.sIn - 1; s <= b.sOut + 1; s += 6) {
      const m = S(s), r = 4.8, ps = [[-r, -r], [r, -r], [r, r], [-r, r]].map(([u, v]) => { const x = m.x + m.tx * u + m.nx * v, y = m.y + m.ty * u + m.ny * v; return W(x, y, ground(x, y) + 0.07); });
      glow.quad(ps[0], ps[1], ps[2], ps[3], [0.95, 0.85, 0.6], [0, 0, 1, 1]);
    }
  } else if (roofed) {
    for (let s = b.sA + 3; s < b.sB - 2; s += 7) { const m = S(s), h = b.topAt(s) + 0.06, r = 3.2; const ps = [[-r, -r], [r, -r], [r, r], [-r, r]].map(([u, v]) => { const x = m.x + m.tx * u + m.nx * v, y = m.y + m.ty * u + m.ny * v; return W(x, y, ground(x, y) + 0.07); }); glow.quad(ps[0], ps[1], ps[2], ps[3], [0.7, 0.62, 0.45], [0, 0, 1, 1]); }
  }
  // light spill from the roof LED trough onto the deck: a soft warm pool every 5 m (additive, night only)
  if (roofed) for (let s = b.sA + 2.5; s < b.sB - 1.5; s += 5) { const m = S(s), h = b.topAt(s) + 0.045, rx = 3.0, ry = hw + 0.2; const P = [[-rx, -ry], [rx, -ry], [rx, ry], [-rx, ry]].map(([u, v]) => W(m.x + m.tx * u + m.nx * v, m.y + m.ty * u + m.ny * v, b.topAt(Math.max(b.sA, Math.min(b.sB, s + u))) + 0.045)); glow.quad(P[0], P[1], P[2], P[3], [0.9, 0.82, 0.6], [0, 0, 1, 1]); }
  // ------------- a skywalk that runs into a tower: a door frame with a lit opening at the deck end -------------
  for (const [i, s] of [[0, b.sA], [1, b.sB]]) if (b.endIn[i]) {
    const m = S(s), h = b.topAt(s), d = i ? 0.0 : 0.0;
    conc.box(wp(m, 0, h + 1.25), [0.2 * m.tx, 0, -0.2 * m.ty], [0, 1.25, 0], [-m.ty * (hw + 0.05), 0, -m.tx * (hw + 0.05)], CONd, 2);
    led.quad(wp(S(s + (i ? -0.22 : 0.22)), -hw + 0.3, h + 0.05), wp(S(s + (i ? -0.22 : 0.22)), hw - 0.3, h + 0.05), wp(S(s + (i ? -0.22 : 0.22)), hw - 0.3, h + 2.1), wp(S(s + (i ? -0.22 : 0.22)), -hw + 0.3, h + 2.1), [1, 0.82, 0.55]);
  }
  for (let s = b.sA + 2; s < b.sB - 1; s += 4.5) for (const sd of [-1, 1]) { const m = S(s), q = wp(m, sd * hw, b.topAt(s) - th); addDrip(q[0], q[1], q[2], ground(m.x, m.y)); }   // rain2: drips off both deck edges
  levelStatsAdd(out, [[conc, 'conc'], [deck, 'deck'], [steel, 'steel'], [roof, 'roof'], [infill, 'infill'], [led, 'led'], [glow, 'glow'], [sign, 'sign']], b);
}
let MATS = null;
function levelStatsAdd(out, list, b) {
  MATS = MATS || levelMats();
  const grp = new T.Group(); grp.name = 'footbridge-' + b.id; grp.userData.bridge = true; grp.userData.noReflect = true;
  for (const [buf, n] of list) {
    const m = buf.mesh(n === 'sign' ? null : MATS[n], 'footbridge-' + b.id + '-' + n); if (!m) continue;
    m.userData.noReflect = true; m.userData.bridge = true; m.frustumCulled = true;
    if (n === 'glow') { m.userData.noShadow = true; m.renderOrder = 3; }
    if (n === 'sign') { m.userData.needsSign = true; m.userData.noShadow = true; }
    if (n === 'led' || n === 'infill' || n === 'roof') m.userData.noShadow = true;
    grp.add(m); bridgeStats.tris += buf.tris; bridgeStats.meshes++;
  }
  out.push(grp);
}

// ------------- covered ways: a roofed arcade over a ground footway (OSM covered=yes) -------------
const roadGapB = (x, y) => { let m = 1e9; for (const r of D.R) { if (/footway|path|steps|pedestrian|cycleway|service|track/.test(r.t) || r.p.length < 2) continue; const hwr = roadWidth(r) / 2; for (let k = 0; k < r.p.length - 1; k++) { const a = r.p[k], b = r.p[k + 1], dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy || 1; let u = ((x - a[0]) * dx + (y - a[1]) * dy) / l2; u = u < 0 ? 0 : u > 1 ? 1 : u; m = Math.min(m, Math.hypot(x - a[0] - dx * u, y - a[1] - dy * u) - hwr); } } return m; };
function buildCovered(c, out) {
  const r = c.r, conc = new Buf(), steel = new Buf(), roof = new Buf(), led = new Buf(); const P = PAINTS[(c.idx + 1) % PAINTS.length];
  const pts = []; let L = 0;
  for (let i = 0; i < r.p.length - 1; i++) { const a = r.p[i], b = r.p[i + 1], l = Math.hypot(b[0] - a[0], b[1] - a[1]); for (let u = 0; u < l; u += 1.5) pts.push({ x: a[0] + (b[0] - a[0]) * u / l, y: a[1] + (b[1] - a[1]) * u / l, tx: (b[0] - a[0]) / l, ty: (b[1] - a[1]) / l, s: L + u }); L += l; }
  const z = r.p[r.p.length - 1], lt = pts[pts.length - 1]; if (lt) pts.push({ x: z[0], y: z[1], tx: lt.tx, ty: lt.ty, s: L });
  const hw = 1.5, H = 3.0, rise = 0.4;
  const m = (q, off, dh) => W(q.x - q.ty * off, q.y + q.tx * off, ground(q.x - q.ty * off, q.y + q.tx * off) + dh);
  const mc = (q, off, dh, g) => W(q.x - q.ty * off, q.y + q.tx * off, g + dh);
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1], ga = ground(a.x, a.y), gb = ground(b.x, b.y);
    if (Math.min(roadGapB(a.x, a.y), roadGapB(b.x, b.y), roadGapB(a.x - a.ty * hw, a.y + a.tx * hw), roadGapB(a.x + a.ty * hw, a.y - a.tx * hw)) < 1.2) continue;   // the arcade is not roofed where it crosses a carriageway
    for (const sd of [-1, 1]) roof.quad(mc(a, sd * (hw + 0.3), H, ga), mc(b, sd * (hw + 0.3), H, gb), mc(b, 0, H + rise, gb), mc(a, 0, H + rise, ga), P.roof, [0, a.s * 0.5, 1, b.s * 0.5]);
    led.quad(mc(a, -0.15, H + rise - 0.1, ga), mc(b, -0.15, H + rise - 0.1, gb), mc(b, 0.15, H + rise - 0.1, gb), mc(a, 0.15, H + rise - 0.1, ga), [1, 0.95, 0.82]);
    if (i % 3 === 0) for (const sd of [-1, 1]) { steel.box(mc(a, sd * hw, H / 2, ga), [0.05, 0, 0], [0, H / 2, 0], [0, 0, 0.05], P.steel); bar(steel, mc(a, sd * hw, H - 0.05, ga), mc(a, 0, H + rise - 0.03, ga), 0.03, 0.04, P.steel); }
  }
  for (let i = 0; i < pts.length; i += 3) { const q = pts[i]; for (const sd of [-1, 1]) { const o = sd * (hw + 0.3), x = q.x - q.ty * o, y = q.y + q.tx * o, g = ground(x, y); addDrip(x, g + H, -y, g); } }   // rain2: drips off the eaves of the arcade
  const MATS2 = levelMats(), grp = new T.Group(); grp.name = 'covered-' + c.idx; grp.userData.bridge = true;
  for (const [buf, n] of [[steel, 'steel'], [roof, 'roof'], [led, 'led']]) { const me = buf.mesh(MATS2[n], 'covered-' + c.idx + '-' + n); if (!me) continue; me.userData.noReflect = true; me.userData.bridge = true; me.userData.noShadow = true; me.frustumCulled = true; grp.add(me); bridgeStats.tris += buf.tris; bridgeStats.meshes++; }
  out.push(grp);
}

export function buildBridges(out) {
  // name each bridge after the nearest named road under or beside it
  for (const b of LV.bridges) { if (b.road) continue; let best = null, bd = 1e9; const mid = b.p[Math.floor(b.p.length / 2)]; for (const r of D.R) { if (!r.n || /footway|path|steps/.test(r.t)) continue; for (let k = 0; k < r.p.length - 1; k++) { const a = r.p[k], c = r.p[k + 1], dx = c[0] - a[0], dy = c[1] - a[1], l2 = dx * dx + dy * dy || 1; let t = ((mid[0] - a[0]) * dx + (mid[1] - a[1]) * dy) / l2; t = Math.max(0, Math.min(1, t)); const d = Math.hypot(mid[0] - a[0] - dx * t, mid[1] - a[1] - dy * t); if (d < bd) { bd = d; best = r.n; } } } b.road = best && bd < 40 ? best : null; }
  for (const b of LV.bridges) buildBridge(b, out);
  for (const c of LV.covered) buildCovered(c, out);
}
