// Meshes for the map levels (cards bridges1 + bridges2): the Carlos P. Garcia underpass, the building passages / footway underpasses, and (bridgemesh.js) the footbridges.
// UNDERPASS MATERIALS: floor = worn asphalt (dark, rough 0.7) with white edge lines and a dashed lane line; kerbs = pale concrete with a yellow-black painted face;
// lower wall (0-2.3 m) = glazed cream ceramic tile (satin) with grime from the floor; a teal painted band at 2.3-2.55 m; upper wall and ceiling = poured concrete panels
// (levelkit concreteTex) with expansion joints every 12 m and cross beams every 6 m; red fire cabinets and green exit plates in our own lettering; steel safety rail on the
// lip of the open ramps. LIGHT: two continuous white LED coves in the ceiling (always on) and their warm-white pools on the floor; the day tint is turned down on the
// tunnel materials so the inside reads as shaded in daylight. CAMERA: judged from 4.5 m up, 9 m behind the vehicle, 55-70 deg lens.
import * as T from '../vendor/three.module.min.js';
import { registerTint, onTick } from './daycycle.js';
import { camera } from './camera.js';
import { ground, D, roadWidth } from './world.js';
import { SETTINGS } from './settings.js';
import { markShadows } from './shadows.js';
import { LV, pointAt, tunnelDepth, finalizeLevels } from './levels.js';
import { tr } from './i18n.js';
import { Buf, levelMats, signUV, signMaterial, concreteTex, tileTex, glowTexture, bar } from './levelkit.js';
import { buildBridges, bridgeStats } from './bridgemesh.js';

const TS = SETTINGS.levels.tunnel;
const std = (o, tint) => { const m = new T.MeshStandardMaterial(Object.assign({ vertexColors: true, side: T.DoubleSide }, o)); if (tint) registerTint(m, 0xffffff, tint); return m; };
const W = (x, y, h) => [x, h, -y];
export const levelStats = { tris: 0, meshes: 0, tunnel: 0, bridges: 0, passages: 0, covered: 0 };

function buildTunnel(t, out) {
  const conc = new Buf(), tile = new Buf(), floor = new Buf(), light = new Buf(), sign = new Buf(), pool = new Buf();
  const hw = TS.hw, ss = [];
  for (let s = 0; s < t.L; s += 2) ss.push(s); ss.push(t.L);
  for (const s of [t.coverS, t.L - t.coverS]) { ss.push(s); } ss.sort((a, b) => a - b);
  const S = ss.filter((v, i) => i === 0 || v - ss[i - 1] > 1e-3);
  const rows = S.map(s => {
    const q = pointAt(t, s), d = tunnelDepth(t, s), fl = ground(q[0], q[1]) - d, n = [-q[3], q[2]];
    return { s, x: q[0], y: q[1], tx: q[2], ty: q[3], nx: n[0], ny: n[1], fl, d, cover: s >= t.coverS - 1e-3 && s <= t.L - t.coverS + 1e-3 };
  });
  for (let i = 1; i < rows.length - 1; i++) { const a = rows[i - 1], b = rows[i + 1], dx = b.x - a.x, dy = b.y - a.y, l = Math.hypot(dx, dy) || 1; rows[i].nx = -dy / l; rows[i].ny = dx / l; }   // smooth the normal across polyline bends
  const L = (r, off, h) => W(r.x + r.nx * off, r.y + r.ny * off, h);
  const top = (r, off) => { const cap = r.fl + TS.clear + TS.slab; if (r.cover) return cap; return Math.min(ground(r.x + r.nx * off, r.y + r.ny * off) + 0.08, cap); };
  const ASPH = [0.2, 0.21, 0.235], CON = [0.86, 0.87, 0.88], TILE = [1, 1, 0.98], WHITE = [0.95, 0.95, 0.9], LED = [0.78, 0.75, 0.66], BAND = [0.06, 0.38, 0.4], KERB = [0.62, 0.63, 0.62], YEL = [0.9, 0.7, 0.1], BLK = [0.07, 0.07, 0.07];
  const tileH = 2.3, bandH = 0.26, kerbH = 0.2, kerbW = 0.3, ceilC = [0.7, 0.72, 0.74];
  for (let i = 0; i < rows.length - 1; i++) {
    const a = rows[i], b = rows[i + 1], v0 = a.s * 0.25, v1 = b.s * 0.25;
    floor.quad(L(a, -hw, a.fl), L(b, -hw, b.fl), L(b, hw, b.fl), L(a, hw, a.fl), ASPH);
    // paint: edge lines, dashed lane line (3 m on, 3 m off)
    for (const off of [-hw + 0.75, hw - 0.75]) floor.quad(L(a, off - 0.08, a.fl + 0.025), L(b, off - 0.08, b.fl + 0.025), L(b, off + 0.08, b.fl + 0.025), L(a, off + 0.08, a.fl + 0.025), WHITE);
    if (Math.floor(a.s / 6) % 2 === 0) floor.quad(L(a, -0.08, a.fl + 0.025), L(b, -0.08, b.fl + 0.025), L(b, 0.08, b.fl + 0.025), L(a, 0.08, a.fl + 0.025), WHITE);
    for (const sd of [-1, 1]) {
      const ta = top(a, sd * hw), tb = top(b, sd * hw), kc = (Math.floor(a.s / 2) % 2) ? YEL : BLK;
      // kerb: a raised walkway strip along each wall, painted face (yellow / black every 2 m), top in pale concrete
      floor.quad(L(a, sd * (hw - kerbW), a.fl + kerbH), L(b, sd * (hw - kerbW), b.fl + kerbH), L(b, sd * hw, b.fl + kerbH), L(a, sd * hw, a.fl + kerbH), KERB);
      floor.quad(L(a, sd * (hw - kerbW), a.fl), L(b, sd * (hw - kerbW), b.fl), L(b, sd * (hw - kerbW), b.fl + kerbH), L(a, sd * (hw - kerbW), a.fl + kerbH), kc);
      const th = Math.min(tileH, ta - a.fl), thb = Math.min(tileH, tb - b.fl);   // tile to 2.3 m
      const bh = Math.min(tileH + bandH, ta - a.fl), bhb = Math.min(tileH + bandH, tb - b.fl);
      tile.quad(L(a, sd * hw, a.fl), L(b, sd * hw, b.fl), L(b, sd * hw, b.fl + thb), L(a, sd * hw, a.fl + th), TILE, [a.s / 3.2, 0, b.s / 3.2, th / 3.2]);
      floor.quad(L(a, sd * hw, a.fl + th), L(b, sd * hw, b.fl + thb), L(b, sd * hw, b.fl + bhb), L(a, sd * hw, a.fl + bh), BAND);   // the painted band
      conc.quad(L(a, sd * hw, a.fl + bh), L(b, sd * hw, b.fl + bhb), L(b, sd * hw, tb), L(a, sd * hw, ta), CON, [a.s / 2, bh / 2, b.s / 2, (ta - a.fl) / 2]);   // poured panels above
      if (!a.cover || !b.cover) {   // open ramp: concrete coping band over the lip hides the ragged terrain edge
        const o0 = sd * hw, o1 = sd * (hw + 0.6);
        conc.quad(L(a, o0, ta), L(b, o0, tb), L(b, o1, tb), L(a, o1, ta), [0.66, 0.68, 0.7], [0, 0, 1, 1]);
      }
    }
    if (a.cover && b.cover) {   // ceiling soffit + the two LED coves (5 m lit, 1 m dark = fixtures)
      const ya = a.fl + TS.clear, yb = b.fl + TS.clear;
      conc.quad(L(a, -hw, ya), L(b, -hw, yb), L(b, hw, yb), L(a, hw, ya), ceilC, [0, v0, 1.6, v1]);
      if ((a.s % TS.lightGap) < TS.lightGap - 2)
        for (const off of [-hw + 1.05, hw - 1.05]) light.quad(L(a, off - 0.2, ya - 0.02), L(b, off - 0.2, yb - 0.02), L(b, off + 0.2, yb - 0.02), L(a, off + 0.2, ya - 0.02), LED);
    }
  }
  // furniture along the covered part: cross beams every 6 m, expansion joints every 12 m, fire cabinets and exit plates every 48 m
  const rowAt = s => { let best = rows[0]; for (const r of rows) if (Math.abs(r.s - s) < Math.abs(best.s - s)) best = r; return best; };
  for (let s = Math.ceil(t.coverS / 6) * 6; s < t.L - t.coverS; s += 6) {
    const r = rowAt(s), ya = r.fl + TS.clear;
    conc.box(L(r, 0, ya - 0.13), [0.16 * r.tx, 0, -0.16 * r.ty], [0, 0.13, 0], [-r.ty * (hw - 0.02), 0, -r.tx * (hw - 0.02)], [0.8, 0.82, 0.84], 1);   // beam
    if (Math.round(s / 6) % 2 === 0) for (const sd of [-1, 1]) {   // expansion joint: a dark seam up the wall
      const o = sd * (hw - 0.01);
      floor.quad(W(r.x + r.nx * o, r.y + r.ny * o, r.fl + 0.3), W(r.x + r.nx * o + r.tx * 0.06, r.y + r.ny * o + r.ty * 0.06, r.fl + 0.3), W(r.x + r.nx * o + r.tx * 0.06, r.y + r.ny * o + r.ty * 0.06, ya), W(r.x + r.nx * o, r.y + r.ny * o, ya), [0.1, 0.1, 0.1]);
    }
  }
  for (let s = t.coverS + 24, k = 0; s < t.L - t.coverS - 6; s += 48, k++) {
    const r = rowAt(s), sd = k % 2 ? 1 : -1, o = sd * (hw - 0.04);
    const px = r.x + r.nx * o, py = r.y + r.ny * o, h = r.fl + 0.9;
    floor.box(W(px - r.nx * sd * 0.14, py - r.ny * sd * 0.14, h + 0.45), [0.22 * r.tx, 0, -0.22 * r.ty], [0, 0.45, 0], [-r.ty * 0.14, 0, -r.tx * 0.14], [0.65, 0.08, 0.08]);   // red fire-hose cabinet
    const uv = signUV('exit', tr('sign_exit')), sy = r.fl + 2.9, w = 0.95, qx = r.x + r.nx * (sd * (hw - 0.02)), qy = r.y + r.ny * (sd * (hw - 0.02));
    sign.quad(W(qx - r.tx * w / 2, qy - r.ty * w / 2, sy - 0.24), W(qx + r.tx * w / 2, qy + r.ty * w / 2, sy - 0.24), W(qx + r.tx * w / 2, qy + r.ty * w / 2, sy + 0.24), W(qx - r.tx * w / 2, qy - r.ty * w / 2, sy + 0.24), [1, 1, 1], sd > 0 ? uv : [uv[2], uv[1], uv[0], uv[3]]);
  }
  // light pools on the floor under each lit stretch (always on in here)
  for (let s = t.coverS + 3; s < t.L - t.coverS - 3; s += TS.lightGap) { const r = rowAt(s); for (const off of [-hw + 1.05, hw - 1.05]) { const q = 2.6, c = [[-q, -q], [q, -q], [q, q], [-q, q]].map(([u, v]) => W(r.x + r.nx * (off + v) + r.tx * u * 1.25, r.y + r.ny * (off + v) + r.ty * u * 1.25, r.fl + 0.05)); pool.quad(c[0], c[1], c[2], c[3], [0.8, 0.74, 0.58], [0, 0, 1, 1]); } }
  // safety rail along the lip of the open ramps: steel posts every row, two rails
  const roadGap = (x, y) => { let m = 1e9; for (const r of D.R) { if (/footway|path|steps|pedestrian|cycleway|service|track/.test(r.t) || r.p.length < 2) continue; const hwr = roadWidth(r) / 2; for (let k = 0; k < r.p.length - 1; k++) { const a = r.p[k], b = r.p[k + 1], dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy || 1; let u = ((x - a[0]) * dx + (y - a[1]) * dy) / l2; u = u < 0 ? 0 : u > 1 ? 1 : u; m = Math.min(m, Math.hypot(x - a[0] - dx * u, y - a[1] - dy * u) - hwr); } } return m; };
  const rail = new Buf(), RC = [0.5, 0.54, 0.56];
  for (const sd of [-1, 1]) {
    let prev = null;
    for (const r of rows) {
      if (r.cover || r.d < 1.2) { prev = null; continue; }
      const o = sd * (hw + 0.45); if (roadGap(r.x + r.nx * o, r.y + r.ny * o) < 1.5) { prev = null; continue; }   // no rail across a road that meets the ramp
      const h = ground(r.x + r.nx * o, r.y + r.ny * o), P0 = W(r.x + r.nx * o, r.y + r.ny * o, h + 1.0);
      if (prev) { bar(rail, prev, P0, 0.03, 0.025, RC); bar(rail, [prev[0], prev[1] - 0.45, prev[2]], [P0[0], P0[1] - 0.45, P0[2]], 0.02, 0.02, RC); }
      rail.box(W(r.x + r.nx * o, r.y + r.ny * o, h + 0.5), [0.03, 0, 0], [0, 0.5, 0], [0, 0, 0.03], RC); prev = P0;
    }
  }
  // portals: a concrete frame at each end of the roof; on the lintel face a "headroom" plate and the name plate, lit from within
  for (const [s, outd] of [[t.coverS, -1], [t.L - t.coverS, 1]]) {
    const q = pointAt(t, s), d = tunnelDepth(t, s), gq = ground(q[0], q[1]), fl = gq - d, tx = q[2], ty = q[3], nx = -ty, ny = tx;
    const depthM = 1.3, topY = gq + 0.4, y0 = fl + TS.clear, lh = topY - y0;
    const ax = [tx * depthM / 2, 0, -ty * depthM / 2], nw = [nx, 0, -ny];
    conc.box(W(q[0], q[1], y0 + lh / 2), ax, [0, lh / 2, 0], nw.map(v => v * (hw + 0.1)), [0.78, 0.8, 0.82], 2);
    const bx = q[0] + tx * outd * (depthM / 2 + 0.03), by = q[1] + ty * outd * (depthM / 2 + 0.03), sy0 = y0 + 0.04, sy1 = sy0 + Math.min(0.66, lh - 0.12), P = (o, h) => W(bx + nx * o, by + ny * o, h);
    const u1 = signUV('limit', '5.0 m'), u2 = signUV('name', tr('sign_underpass'), 'C.P. GARCIA AVE');
    // signboard standing on the roof slab over the lintel, facing the approaching traffic: two 2.2 x 1.1 m plates on a dark frame and two posts (readable from the ramp)
    const bw = 2.2, bh = 1.1, by0 = topY + 0.05, off0 = -1.25, off1 = 1.25, FR = [0.12, 0.13, 0.15];
    for (const [c, u] of [[off0, u1], [off1, u2]]) { const f = outd > 0 ? u : [u[2], u[1], u[0], u[3]]; sign.quad(P(c - bw / 2, by0), P(c + bw / 2, by0), P(c + bw / 2, by0 + bh), P(c - bw / 2, by0 + bh), [1, 1, 1], f); floor.quad(P(c - bw / 2 - 0.05, by0 - 0.05), P(c + bw / 2 + 0.05, by0 - 0.05), P(c + bw / 2 + 0.05, by0 + bh + 0.05), P(c - bw / 2 - 0.05, by0 + bh + 0.05), FR); }
    // (the frame sits 3 cm behind the plates)
    for (const sx of [-0.15, 0.15 + 0.0]) { void sx; }
    for (const pxo of [-2.3, 0, 2.3]) floor.box(W(bx + nx * pxo - tx * outd * 0.06, by + ny * pxo - ty * outd * 0.06, topY + bh / 2 + 0.02), [0.04, 0, 0], [0, bh / 2 + 0.05, 0], [0, 0, 0.04], FR);
    light.quad(P(-hw + 0.3, sy1 + 0.02), P(hw - 0.3, sy1 + 0.02), P(hw - 0.3, Math.min(sy1 + 0.1, topY - 0.03)), P(-hw + 0.3, Math.min(sy1 + 0.1, topY - 0.03)), [1, 0.62, 0.15]);   // amber trim line
  }
  const M = t.mats || (t.mats = {
    conc: std({ map: concreteTex(), roughness: 0.92, metalness: 0, emissive: 0x5a626c, emissiveMap: concreteTex(), emissiveIntensity: 0.3 }, 0.55),   // emissive = the glow of the strip lights on the panels
    tile: std({ map: tileTex(), roughness: 0.35, metalness: 0, emissive: 0x6a6a60, emissiveMap: tileTex(), emissiveIntensity: 0.32 }, 0.6),
    floor: std({ roughness: 0.7, metalness: 0, emissive: 0x16161c, emissiveIntensity: 1 }, 0.6),
    light: new T.MeshBasicMaterial({ vertexColors: true, side: T.DoubleSide, toneMapped: false }),
    pool: new T.MeshBasicMaterial({ map: glowTexture(), vertexColors: true, transparent: true, depthWrite: false, blending: T.AdditiveBlending, toneMapped: false, opacity: 0.2, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6 }),
  });
  for (const [b, m, n] of [[conc, M.conc, 'conc'], [tile, M.tile, 'tile'], [floor, M.floor, 'floor'], [light, M.light, 'led'], [pool, M.pool, 'pool'], [sign, null, 'sign'], [rail, levelMats().steel, 'rail']]) {
    const me = b.mesh(m, 'underpass-' + n); if (!me) continue; me.userData.noReflect = true; if (n === 'sign') me.userData.needsSign = true; if (n === 'pool' || n === 'sign' || n === 'led') me.userData.noShadow = true; out.push(me); levelStats.tris += b.tris;
  }
}

// ---------- building passages and footway underpasses: an entrance portal on the facade (the building behind it is solid) ----------
let hallTex = null;
function hallTexture() {   // the corridor beyond the opening, painted in perspective: lit tile walls, dark floor, a bright far end with a person's silhouette
  if (hallTex) return hallTex; const S = 256, c = document.createElement('canvas'); c.width = c.height = S; const x = c.getContext('2d');
  x.fillStyle = '#17181a'; x.fillRect(0, 0, S, S); const vx = S / 2, vy = S * 0.46, fw = 38, fh = 40;   // vanishing rectangle
  const quad = (pts, col) => { x.fillStyle = col; x.beginPath(); x.moveTo(pts[0][0], pts[0][1]); for (const p of pts.slice(1)) x.lineTo(p[0], p[1]); x.closePath(); x.fill(); };
  quad([[0, 0], [S, 0], [vx + fw, vy - fh], [vx - fw, vy - fh]], '#8f8f86'); quad([[0, S], [S, S], [vx + fw, vy + fh], [vx - fw, vy + fh]], '#4a4640');
  quad([[0, 0], [vx - fw, vy - fh], [vx - fw, vy + fh], [0, S]], '#bdb8a2'); quad([[S, 0], [vx + fw, vy - fh], [vx + fw, vy + fh], [S, S]], '#bdb8a2');
  x.strokeStyle = 'rgba(70,66,56,0.5)'; x.lineWidth = 1;   // tile joints running to the vanishing rectangle
  for (let k = 1; k < 8; k++) { const t = k / 8; for (const [ax, ay, bx, by] of [[0, 0, vx - fw, vy - fh], [0, S, vx - fw, vy + fh], [S, 0, vx + fw, vy - fh], [S, S, vx + fw, vy + fh]]) { x.beginPath(); x.moveTo(ax + (bx - ax) * t, ay + (by - ay) * t); x.lineTo(ax + (bx - ax) * t * 0.999, ay + (by - ay) * t * 0.999 + 0.1); x.stroke(); } }
  for (let k = 0; k < 5; k++) { const t = 1 - (k + 0.5) / 5.4, w = 12 + 30 * t, y = vy - fh - (vy - fh) * t * 0.98; x.fillStyle = 'rgba(255,248,225,0.95)'; x.fillRect(vx - w, y, 2 * w, 4 + 6 * t); }   // ceiling lights, nearer = bigger
  const fg = x.createRadialGradient(vx, vy, 2, vx, vy, fw * 1.4); fg.addColorStop(0, 'rgba(255,250,230,1)'); fg.addColorStop(1, 'rgba(255,250,230,0.2)'); x.fillStyle = fg; x.fillRect(vx - fw, vy - fh, fw * 2, fh * 2);
  x.fillStyle = '#2b2a28'; x.beginPath(); x.arc(vx + 4, vy - 8, 3.4, 0, 7); x.fill(); x.fillRect(vx + 1, vy - 5, 6, 14);   // a figure walking away
  hallTex = new T.CanvasTexture(c); hallTex.colorSpace = T.SRGBColorSpace; hallTex.anisotropy = 4; return hallTex;
}
function buildPassages(out) {
  const M = levelMats(); const hallM = new T.MeshBasicMaterial({ map: hallTexture(), vertexColors: true, side: T.DoubleSide, toneMapped: false }), revealM = std({ roughness: 0.85 }, 1); let n = 0;
  for (const ps of LV.passages) {   // one group per passage: it is culled when it is out of view
    const frame = new Buf(), hall = new Buf(), led = new Buf(), sign = new Buf(), floor = new Buf(), under = ps.r.tn === 'yes';
    for (const hit of ps.hits) {
      const g = ground(hit.x, hit.y), nx = hit.nx, ny = hit.ny, tx = hit.tx, ty = hit.ty, hw = 1.5, h = 3.4, dp = 0.55;   // opening 3.0 x 3.4 m, frame stands 0.55 m proud of the facade
      const Q = (t, y, off) => W(hit.x + tx * t + nx * off, hit.y + ty * t + ny * off, g + y);
      hall.quad(Q(-hw, 0, 0.05), Q(hw, 0, 0.05), Q(hw, h, 0.05), Q(-hw, h, 0.05), [1, 1, 1], [0, 0, 1, 1]);                 // the lit corridor, painted in perspective
      const CONC = [0.74, 0.75, 0.76];
      for (const sd of [-1, 1]) frame.box(Q(sd * (hw + 0.2), (h + 0.55) / 2, dp / 2), [tx * 0.2, 0, -ty * 0.2], [0, (h + 0.55) / 2, 0], [nx * dp / 2, 0, -ny * dp / 2], CONC, 2);   // jambs
      frame.box(Q(0, h + 0.28, dp / 2), [tx * (hw + 0.4), 0, -ty * (hw + 0.4)], [0, 0.28, 0], [nx * dp / 2, 0, -ny * dp / 2], CONC, 2);   // lintel beam
      for (const sd of [-1, 1]) floor.quad(Q(sd * hw, 0, 0.05), Q(sd * hw, 0, dp), Q(sd * hw, h, dp), Q(sd * hw, h, 0.05), [0.72, 0.7, 0.62]);   // reveals
      floor.quad(Q(-hw, h, 0.05), Q(hw, h, 0.05), Q(hw, h, dp), Q(-hw, h, dp), [0.5, 0.5, 0.48]);
      floor.quad(Q(-hw, 0.02, 0.05), Q(hw, 0.02, 0.05), Q(hw, 0.02, dp + 1.4), Q(-hw, 0.02, dp + 1.4), under ? [0.38, 0.38, 0.36] : [0.5, 0.48, 0.44]);   // threshold paving
      led.quad(Q(-hw + 0.1, h - 0.05, dp + 0.01), Q(hw - 0.1, h - 0.05, dp + 0.01), Q(hw - 0.1, h + 0.0, dp + 0.01), Q(-hw + 0.1, h + 0.0, dp + 0.01), [1, 0.95, 0.8]);       // LED line under the lintel
      const u = under ? signUV('name', tr('sign_underpass'), tr('sign_pedestrian')) : signUV('name', tr('sign_passage'), tr('sign_walkway'));
      sign.quad(Q(-0.9, h + 0.06, dp + 0.02), Q(0.9, h + 0.06, dp + 0.02), Q(0.9, h + 0.5, dp + 0.02), Q(-0.9, h + 0.5, dp + 0.02), [1, 1, 1], u);
      n++;
    }
    const grp = new T.Group(); grp.name = 'passage-' + ps.id; grp.userData.bridge = true;
    for (const [b, m, nme] of [[hall, hallM, 'hall'], [frame, M.conc, 'frame'], [floor, revealM, 'reveal'], [led, M.led, 'led'], [sign, null, 'sign']]) {
      const me = b.mesh(m, 'passage-' + ps.id + '-' + nme); if (!me) continue; me.userData.noReflect = true; me.userData.noRoadClear = true; me.userData.noShadow = true; if (nme === 'sign') me.userData.needsSign = true; grp.add(me); levelStats.tris += b.tris;
    }
    out.push(grp);
  }
  levelStats.passages = n;
}

const CULL = [];   // { grp, c: [x, y, z], r } : a group is drawn only while the camera is within `SETTINGS.levels.bridge.drawRange` m of it (the far ones were costing ~35 calls everywhere)
export function buildLevels(scene) {
  finalizeLevels();
  const out = [];
  for (const t of LV.tunnels) { const mine = []; buildTunnel(t, mine); const g = new T.Group(); g.name = 'underpass-grp-' + t.id; g.userData.level = true; for (const m of mine) g.add(m); out.push(g); levelStats.tunnel++; }
  buildBridges(out); buildPassages(out);
  levelStats.tris += bridgeStats.tris; levelStats.bridges = LV.bridges.length; levelStats.covered = LV.covered.length;
  const SM = signMaterial();
  for (const o of out) {
    const bb = new T.Box3();
    o.traverse(m => { if (m.isMesh) { if (m.userData.needsSign) m.material = SM; m.frustumCulled = true; levelStats.meshes++; m.geometry.computeBoundingBox(); bb.union(m.geometry.boundingBox); } });
    const c = bb.getCenter(new T.Vector3()), r = bb.getSize(new T.Vector3()).length() / 2; CULL.push({ grp: o, c, r });
    scene.add(o);
    if (o.userData.bridge && !/^passage-/.test(o.name)) { markShadows(o); o.traverse(m => { if (m.isMesh && /-(conc|steel|deck)$/.test(m.name)) { m.castShadow = true; m.receiveShadow = true; } }); }
  }
  const R = SETTINGS.levels.bridge.drawRange;
  onTick(() => { const p = camera.position; for (const e of CULL) { const d = Math.hypot(p.x - e.c.x, p.z - e.c.z) - e.r; const v = d < R; if (e.grp.visible !== v) e.grp.visible = v; } });
  levelStats.groups = out.length;
  return out;
}
