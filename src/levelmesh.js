// Meshes for the map levels (card bridges1): the Carlos P. Garcia underpass (cut-and-cover: floor, walls, ceiling, portals, lights) and the footbridges
// (deck, stairs, railings, piers, lamps). Everything is merged per material: the whole file is ~12 draw calls.
// Materials: precast concrete panels with rain streaks (cool grey, rough 0.9), dark green-grey wall tile band, worn asphalt with white lane paint,
// painted steel (teal-grey, rough 0.55, metal 0.4), amber backlit sign panel, white LED strips (emissive, always on). Light inside the tunnel is the
// strips only: the day-cycle tint is turned down to 0.5 on the tunnel materials so the inside reads as shaded in daylight.
import * as T from '../vendor/three.module.min.js';
import { registerTint, registerLight } from './daycycle.js';
import { ground, D } from './world.js';
import { SETTINGS } from './settings.js';
import { markShadows } from './shadows.js';
import { LV, pointAt, tunnelDepth, prepareBridge, bridgeTopAt } from './levels.js';

const TS = SETTINGS.levels.tunnel, BS = SETTINGS.levels.bridge;

class Buf {
  constructor() { this.p = []; this.c = []; this.u = []; }
  /** a quad a,b,c,d (counter-clockwise seen from the front), colour col, uv from (u0,v0) with per-metre scale */
  quad(a, b, c, d, col, uv) {
    for (const i of [a, b, c, a, c, d]) this.p.push(i[0], i[1], i[2]);
    for (let i = 0; i < 6; i++) this.c.push(col[0], col[1], col[2]);
    const u = uv || [0, 0, 1, 1];
    this.u.push(u[0], u[1], u[2], u[1], u[2], u[3], u[0], u[1], u[2], u[3], u[0], u[3]);
  }
  /** axis-free box from centre c with half-axes ax, ay, az (arrays of 3) */
  box(c, ax, ay, az, col) {
    const P = (sx, sy, sz) => [c[0] + ax[0] * sx + ay[0] * sy + az[0] * sz, c[1] + ax[1] * sx + ay[1] * sy + az[1] * sz, c[2] + ax[2] * sx + ay[2] * sy + az[2] * sz];
    const v = [P(-1, -1, -1), P(1, -1, -1), P(1, 1, -1), P(-1, 1, -1), P(-1, -1, 1), P(1, -1, 1), P(1, 1, 1), P(-1, 1, 1)];
    for (const f of [[0, 3, 2, 1], [4, 5, 6, 7], [0, 4, 7, 3], [1, 2, 6, 5], [3, 7, 6, 2], [0, 1, 5, 4]]) this.quad(v[f[0]], v[f[1]], v[f[2]], v[f[3]], col, [0, 0, 1, 1]);
  }
  mesh(mat, name) {
    if (!this.p.length) return null;
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(this.p, 3)); g.setAttribute('color', new T.Float32BufferAttribute(this.c, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(this.u, 2));
    g.computeVertexNormals(); g.computeBoundingSphere();
    const m = new T.Mesh(g, mat); m.name = name; m.userData.level = true; return m;
  }
  get tris() { return this.p.length / 9; }
}

let concTex = null;
function concreteTexture() {
  if (concTex) return concTex;
  const S = 256, c = document.createElement('canvas'); c.width = c.height = S; const x = c.getContext('2d');
  x.fillStyle = '#b9bcc0'; x.fillRect(0, 0, S, S);
  let sd = 7; const rnd = () => (sd = (sd * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 2600; i++) { const v = 150 + rnd() * 70; x.fillStyle = `rgba(${v},${v + 2},${v + 5},0.35)`; x.fillRect(rnd() * S, rnd() * S, 1 + rnd() * 3, 1 + rnd() * 3); }
  for (let i = 0; i < 38; i++) { const px = rnd() * S, w = 1 + rnd() * 5, a = 0.05 + rnd() * 0.14, g = x.createLinearGradient(0, 0, 0, S); g.addColorStop(0, `rgba(40,45,50,${a})`); g.addColorStop(1, 'rgba(40,45,50,0)'); x.fillStyle = g; x.fillRect(px, rnd() * 60, w, 90 + rnd() * 160); }   // rain streaks running down
  x.fillStyle = 'rgba(40,42,46,0.55)'; x.fillRect(0, 0, S, 2); x.fillRect(0, 0, 2, S); x.fillRect(S / 2 - 1, 0, 2, S);            // panel joints
  concTex = new T.CanvasTexture(c); concTex.wrapS = concTex.wrapT = T.RepeatWrapping; concTex.colorSpace = T.SRGBColorSpace; concTex.anisotropy = 4;
  return concTex;
}
const stdMat = (o, tint) => { const m = new T.MeshStandardMaterial(Object.assign({ vertexColors: true, side: T.DoubleSide }, o)); if (tint) registerTint(m, 0xffffff, tint); return m; };

const W = (x, y, h) => [x, h, -y];
export const levelStats = { tris: 0, meshes: 0, tunnel: 0, bridges: 0, passages: 0 };

function buildTunnel(t, out) {
  const conc = new Buf(), floor = new Buf(), light = new Buf();   // tile band goes into conc (dark vertex colour), the amber sign into light: fewer draw calls
  const hw = TS.hw, ss = [];
  for (let s = 0; s < t.L; s += 2) ss.push(s); ss.push(t.L);
  for (const s of [t.coverS, t.L - t.coverS]) { ss.push(s); } ss.sort((a, b) => a - b);
  const S = ss.filter((v, i) => i === 0 || v - ss[i - 1] > 1e-3);
  const rows = S.map(s => {
    const q = pointAt(t, s), d = tunnelDepth(t, s), fl = ground(q[0], q[1]) - d, n = [-q[3], q[2]];
    return { s, x: q[0], y: q[1], tx: q[2], ty: q[3], nx: n[0], ny: n[1], fl, d, cover: s >= t.coverS - 1e-3 && s <= t.L - t.coverS + 1e-3 };
  });
  // smooth the tangent across polyline bends so the strips join
  for (let i = 1; i < rows.length - 1; i++) { const a = rows[i - 1], b = rows[i + 1], dx = b.x - a.x, dy = b.y - a.y, l = Math.hypot(dx, dy) || 1; rows[i].nx = -dy / l; rows[i].ny = dx / l; }
  const L = (r, off, h) => W(r.x + r.nx * off, r.y + r.ny * off, h);
  const top = (r, off) => { const cap = r.fl + TS.clear + TS.slab; if (r.cover) return cap; return Math.min(ground(r.x + r.nx * off, r.y + r.ny * off) + 0.08, cap); };
  const ASPH = [0.2, 0.21, 0.235], CON = [0.78, 0.8, 0.82], TILE = [0.28, 0.36, 0.36], WHITE = [0.95, 0.95, 0.9], LED = [1, 0.97, 0.88], AMB = [1, 0.62, 0.15];
  const lowH = 1.3;
  for (let i = 0; i < rows.length - 1; i++) {
    const a = rows[i], b = rows[i + 1], v0 = a.s * 0.25, v1 = b.s * 0.25;
    floor.quad(L(a, -hw, a.fl), L(b, -hw, b.fl), L(b, hw, b.fl), L(a, hw, a.fl), ASPH, [0, v0, 1, v1]);
    // paint: edge lines, dashed lane line (3 m on, 3 m off)
    for (const off of [-hw + 0.45, hw - 0.45]) floor.quad(L(a, off - 0.08, a.fl + 0.025), L(b, off - 0.08, b.fl + 0.025), L(b, off + 0.08, b.fl + 0.025), L(a, off + 0.08, a.fl + 0.025), WHITE);
    if (Math.floor(a.s / 6) % 2 === 0) floor.quad(L(a, -0.08, a.fl + 0.025), L(b, -0.08, b.fl + 0.025), L(b, 0.08, b.fl + 0.025), L(a, 0.08, a.fl + 0.025), WHITE);
    for (const sd of [-1, 1]) {   // walls: dark tile band to 1.3 m, concrete above
      const ta = top(a, sd * hw), tb = top(b, sd * hw), ha = Math.min(lowH, ta - a.fl), hb = Math.min(lowH, tb - b.fl);
      const f = sd > 0 ? [0, 1, 2, 3] : [1, 0, 3, 2];
      const A0 = L(a, sd * hw, a.fl), B0 = L(b, sd * hw, b.fl), A1 = L(a, sd * hw, a.fl + ha), B1 = L(b, sd * hw, b.fl + hb), A2 = L(a, sd * hw, ta), B2 = L(b, sd * hw, tb);
      const q = [A0, B0, B1, A1]; conc.quad(q[f[0]], q[f[1]], q[f[2]], q[f[3]], TILE, [v0, 0, v1, 0.5]);
      const r2 = [A1, B1, B2, A2]; conc.quad(r2[f[0]], r2[f[1]], r2[f[2]], r2[f[3]], CON, [v0, 0, v1, (ta - a.fl) * 0.25]);
      if (!a.cover || !b.cover) {   // open ramp: concrete coping band over the lip hides the ragged terrain edge
        const o0 = sd * hw, o1 = sd * (hw + 0.6), ya = ta + 0.0, yb = tb + 0.0;
        conc.quad(L(a, o0, ya), L(b, o0, yb), L(b, o1, yb), L(a, o1, ya), [0.6, 0.62, 0.64], [0, 0, 1, 1]);
        conc.quad(L(a, o0, ya), L(a, o0, ya - 0.0), L(b, o0, yb - 0.0), L(b, o0, yb), CON);
      }
    }
    if (a.cover && b.cover) {   // ceiling soffit + the two LED coves (5 m lit, 1 m dark = fixtures)
      const ya = a.fl + TS.clear, yb = b.fl + TS.clear;
      conc.quad(L(a, -hw, ya), L(b, -hw, yb), L(b, hw, yb), L(a, hw, ya), [0.62, 0.64, 0.66], [0, v0, 1, v1]);
      if ((a.s % TS.lightGap) < TS.lightGap - 2)
        for (const off of [-hw + 1.05, hw - 1.05]) light.quad(L(a, off - 0.2, ya - 0.02), L(b, off - 0.2, yb - 0.02), L(b, off + 0.2, yb - 0.02), L(a, off + 0.2, ya - 0.02), LED);
    }
  }
  // portals: a concrete frame (two piers + lintel) at each end of the roof, a backlit amber sign band on the lintel face that looks out at the approach
  for (const [s, out] of [[t.coverS, -1], [t.L - t.coverS, 1]]) {
    const q = pointAt(t, s), d = tunnelDepth(t, s), gq = ground(q[0], q[1]), fl = gq - d, tx = q[2], ty = q[3], nx = -ty, ny = tx;
    const depthM = 1.3, topY = gq + 0.4, y0 = fl + TS.clear, lh = topY - y0;   // lintel stops 0.4 m above the terrain: it never stands in the next carriageway
    const ax = [tx * depthM / 2, 0, -ty * depthM / 2], nw = [nx, 0, -ny];   // along the tunnel / left of travel, in world axes (x, up, z = -y)
    conc.box(W(q[0], q[1], y0 + lh / 2), ax, [0, lh / 2, 0], nw.map(v => v * (hw + 0.1)), [0.7, 0.72, 0.74]);
    const bx = q[0] + tx * out * (depthM / 2 + 0.03), by = q[1] + ty * out * (depthM / 2 + 0.03), sy0 = y0 + 0.12, sy1 = sy0 + 0.55, wl = hw - 0.4;
    const P = (o, h) => W(bx + nx * o, by + ny * o, h);
    light.quad(P(-wl, sy0), P(wl, sy0), P(wl, sy1), P(-wl, sy1), AMB);
  }
  const mats = t.mats || (t.mats = {
    conc: stdMat({ map: concreteTexture(), roughness: 0.92, metalness: 0, emissive: 0x6a7480, emissiveMap: concreteTexture(), emissiveIntensity: 0.55 }, 0.55),   // emissive = the glow of the strip lights on the panels (there are no real lights inside)
    floor: stdMat({ roughness: 0.7, metalness: 0, emissive: 0x30303a, emissiveIntensity: 1 }, 0.6),
    light: new T.MeshBasicMaterial({ vertexColors: true, side: T.DoubleSide, toneMapped: false }),   // LED strips (white) and the portal sign band (amber): always lit
  });
  for (const [b, m, n] of [[conc, mats.conc, 'conc'], [floor, mats.floor, 'floor'], [light, mats.light, 'led']]) {
    const me = b.mesh(m, 'underpass-' + n); if (!me) continue; me.userData.noReflect = true; out.push(me); levelStats.tris += b.tris;
  }
}

function buildBridges(out) {
  const steel = new Buf(), conc = new Buf(), head = new Buf(); const deck = steel, lamp = steel;   // one painted-steel mesh: deck, stairs, rails, lamp posts
  const STEEL = [0.2, 0.34, 0.38], DECK = [0.34, 0.36, 0.38], CON = [0.74, 0.75, 0.76], HEAD = [1, 0.9, 0.7];
  for (const b of LV.bridges) {
    prepareBridge(b);
    const hw = BS.hw, th = BS.thick, P = s => b.at(s);
    const lat = (s, off) => { const q = P(s); return [q[0] - q[3] * off, q[1] + q[2] * off]; };   // left of travel is (-ty, tx)
    const wp = (s, off, h) => { const l = lat(s, off); return W(l[0], l[1], h); };
    // profile: list of {s, top} at the tread boundaries: flat deck, then stairs both sides
    const quadSide = (s0, s1, h0, h1, off, col, hOff) => wp(s0, off, h0); // (unused)
    // deck (flat)
    for (let s = b.sA; s < b.sB - 1e-6; s += 1) {
      const s1 = Math.min(b.sB, s + 1), y = b.top;
      deck.quad(wp(s, -hw, y), wp(s1, -hw, y), wp(s1, hw, y), wp(s, hw, y), DECK, [0, s * 0.5, 1, s1 * 0.5]);
      steel.quad(wp(s, hw, y - th), wp(s1, hw, y - th), wp(s1, -hw, y - th), wp(s, -hw, y - th), STEEL);
      for (const sd of [-1, 1]) { const f = sd > 0 ? [1, 0] : [0, 1]; steel.quad(wp(f[0] ? s1 : s, sd * hw, y - th), wp(f[0] ? s : s1, sd * hw, y - th), wp(f[0] ? s : s1, sd * hw, y), wp(f[0] ? s1 : s, sd * hw, y), STEEL); }
    }
    // stairs: tread + riser per step, solid side skirts down to the ground
    const stair = (list, base, dir) => {
      let prevS = base, prevTop = b.top;
      list.forEach((st, i) => {
        const s0 = base + dir * i * BS.run, s1 = base + dir * (i + 1) * BS.run, y = st.top;
        deck.quad(wp(s0, -hw, y), wp(s1, -hw, y), wp(s1, hw, y), wp(s0, hw, y), DECK, [0, 0, 1, 1]);
        steel.quad(wp(s0, -hw, y), wp(s0, hw, y), wp(s0, hw, prevTop), wp(s0, -hw, prevTop), STEEL);   // riser
        for (const sd of [-1, 1]) {
          const g0 = ground(lat(s0, sd * hw)[0], lat(s0, sd * hw)[1]), g1 = ground(lat(s1, sd * hw)[0], lat(s1, sd * hw)[1]);
          const lo0 = Math.max(Math.min(g0, g1) - 0.15, prevTop - th - 1.2), lo1 = Math.max(Math.min(g0, g1) - 0.15, y - th - 1.2);
          steel.quad(wp(s0, sd * hw, lo0), wp(s1, sd * hw, lo1), wp(s1, sd * hw, y), wp(s0, sd * hw, prevTop), STEEL);
        }
        prevTop = y;
      });
    };
    stair(b.stairA, b.sA, -1); stair(b.stairB, b.sB, 1);
    // railings: 1.05 m painted-steel panel with a top rail, both sides, along the flat and the stair rakes
    const railPts = []; // [s, top]
    b.stairA.slice().reverse().forEach((st, i, a) => railPts.push([b.sA - (a.length - i) * BS.run, st.top]));
    railPts.push([b.sA, b.top], [b.sB, b.top]); b.stairB.forEach((st, i) => railPts.push([b.sB + (i + 1) * BS.run, st.top]));
    for (let i = 0; i < railPts.length - 1; i++) {
      const [sa, ya] = railPts[i], [sb, yb] = railPts[i + 1];
      for (const sd of [-1, 1]) {
        const o = sd * (hw - 0.05);
        steel.quad(wp(sa, o, ya), wp(sb, o, yb), wp(sb, o, yb + BS.rail), wp(sa, o, ya + BS.rail), [0.14, 0.24, 0.27]);
        steel.quad(wp(sa, o, ya + BS.rail - 0.0), wp(sb, o, yb + BS.rail), wp(sb, o + sd * 0.12, yb + BS.rail), wp(sa, o + sd * 0.12, ya + BS.rail), [0.55, 0.6, 0.62]);
      }
    }
    // piers: a concrete column + cross-head under the deck at every pier position
    for (const s of b.piers) {
      const q = P(s), g = ground(q[0], q[1]), yb = b.top - th, ax = [q[2] * 0.4, 0, -q[3] * 0.4], az = [-q[3] * 1.0, 0, -q[2] * 1.0];   // world: (x, y up, z=-y)
      const nxw = [-q[3], 0, -q[2]];   // left-of-travel in world axes
      conc.box(W(q[0], q[1], (g - 0.4 + yb - 0.35) / 2), [q[2] * 0.4, 0, -q[3] * 0.4], [0, (yb - 0.35 - g + 0.4) / 2, 0], [nxw[0] * 0.4, 0, nxw[2] * 0.4], CON);
      conc.box(W(q[0], q[1], yb - 0.175), [q[2] * 0.55, 0, -q[3] * 0.55], [0, 0.175, 0], [nxw[0] * (hw + 0.35), 0, nxw[2] * (hw + 0.35)], CON);
    }
    // lamps: post on the rail line every lampGap, head over the deck (lit at night)
    for (let s = b.sA + 3; s < b.sB - 1.5; s += BS.lampGap) {
      const sd = (Math.floor(s / BS.lampGap) % 2) ? 1 : -1, l = lat(s, sd * (hw - 0.05)), q = P(s), nxw = [-q[3], 0, -q[2]];
      lamp.box(W(l[0], l[1], b.top + 1.5), [0.05, 0, 0], [0, 1.5, 0], [0, 0, 0.05], [0.18, 0.2, 0.22]);
      const hx = l[0] - sd * (-q[3]) * 0.0, hl = lat(s, sd * (hw - 0.6));
      lamp.box(W((l[0] + hl[0]) / 2, (l[1] + hl[1]) / 2, b.top + 3.05), [nxw[0] * 0.3, 0, nxw[2] * 0.3], [0, 0.04, 0], [q[2] * 0.05, 0, -q[3] * 0.05], [0.18, 0.2, 0.22]);
      head.box(W(hl[0], hl[1], b.top + 2.98), [q[2] * 0.3, 0, -q[3] * 0.3], [0, 0.04, 0], [nxw[0] * 0.12, 0, nxw[2] * 0.12], HEAD);
    }
    levelStats.bridges++;
  }
  const mSteel = stdMat({ roughness: 0.55, metalness: 0.4 }, 1), mDeck = stdMat({ roughness: 0.8, metalness: 0.05 }, 1), mConc = stdMat({ map: concreteTexture(), roughness: 0.92 }, 1), mLamp = stdMat({ roughness: 0.5, metalness: 0.5 }, 1);
  const mHead = new T.MeshStandardMaterial({ vertexColors: true, emissive: 0xffe2b0, emissiveIntensity: 0, color: 0x222222, side: T.DoubleSide }); registerLight(mHead, 3.2);
  for (const [b, m, n] of [[steel, mSteel, 'steel'], [conc, mConc, 'piers'], [head, mHead, 'lamp-heads']]) { const me = b.mesh(m, 'footbridge-' + n); if (!me) continue; me.userData.noReflect = true; me.userData.bridge = true; out.push(me); levelStats.tris += b.tris; }
}

// A building passage (OSM tunnel=building_passage, a footway through a building): a dark 3 x 3.4 m opening with a lit lintel and jambs on the facade where the way enters.
function buildPassages(out) {
  const light = new Buf(), conc = new Buf(); let n = 0;
  for (const r of D.R) {
    if (r.tn !== 'building_passage') continue;
    for (let i = 0; i < r.p.length - 1; i++) for (const [A, B] of [[r.p[i], r.p[i + 1]], [r.p[i + 1], r.p[i]]]) {   // from outside A to inside B
      for (const bl of D.B) {
        const P = bl.p; let hit = null;
        for (let k = 0; k < P.length && !hit; k++) { const c = P[k], d = P[(k + 1) % P.length], ex = d[0] - c[0], ey = d[1] - c[1], rx = B[0] - A[0], ry = B[1] - A[1], den = rx * ey - ry * ex; if (Math.abs(den) < 1e-6) continue; const u = ((c[0] - A[0]) * ey - (c[1] - A[1]) * ex) / den, v = ((c[0] - A[0]) * ry - (c[1] - A[1]) * rx) / den; if (u > -0.001 && u < 0.5 && v > -0.001 && v < 1.001) { const l = Math.hypot(ex, ey); hit = { x: A[0] + rx * u, y: A[1] + ry * u, tx: ex / l, ty: ey / l }; } }
        if (!hit) continue;
        let nx = -hit.ty, ny = hit.tx; if (nx * (A[0] - B[0]) + ny * (A[1] - B[1]) < 0) { nx = -nx; ny = -ny; }   // outward normal: against the way in
        const g = ground(hit.x, hit.y), o = 0.06, hw = 1.5, h = 3.4, Q = (t, y, off) => W(hit.x + hit.tx * t + nx * off, hit.y + hit.ty * t + ny * off, g + y);
        light.quad(Q(-hw, 0, o), Q(hw, 0, o), Q(hw, h, o), Q(-hw, h, o), [0.02, 0.02, 0.03]);                 // the dark opening
        light.quad(Q(-hw - 0.15, h, o + 0.02), Q(hw + 0.15, h, o + 0.02), Q(hw + 0.15, h + 0.3, o + 0.02), Q(-hw - 0.15, h + 0.3, o + 0.02), [1, 0.78, 0.4]);   // lit lintel
        for (const sd of [-1, 1]) conc.quad(Q(sd * hw, 0, o + 0.02), Q(sd * (hw + 0.15), 0, o + 0.02), Q(sd * (hw + 0.15), h + 0.3, o + 0.02), Q(sd * hw, h + 0.3, o + 0.02), [0.55, 0.57, 0.6]);
        n++;
      }
    }
  }
  if (n) { const m1 = light.mesh(new T.MeshBasicMaterial({ vertexColors: true, side: T.DoubleSide, toneMapped: false }), 'passage-lit'), m2 = conc.mesh(stdMat({ roughness: 0.9 }, 1), 'passage-frame'); for (const m of [m1, m2]) if (m) { m.userData.noReflect = true; m.userData.noRoadClear = true; out.push(m); levelStats.tris += (m === m1 ? light : conc).tris; } }
  levelStats.passages = n;
}

export function buildLevels(scene) {
  const out = [];
  for (const t of LV.tunnels) { buildTunnel(t, out); levelStats.tunnel++; }
  buildBridges(out); buildPassages(out);
  for (const m of out) { m.frustumCulled = !!m.userData.bridge; scene.add(m); levelStats.meshes++; if (m.userData.bridge) markShadows(m); }
  return out;
}
