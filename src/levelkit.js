// Shared pieces of the map-level meshes (card bridges2): the merged-geometry buffer, the canvas textures and the materials used by levelmesh.js (underpass,
// passages) and bridgemesh.js (footbridges, skywalks, covered ways). All textures are painted here with a canvas, by seeded random, no files.
//
// WHAT EACH SURFACE IS (the look is judged from a chase camera 4-9 m behind the vehicle, 55-70 deg lens, and from 1.7 m eye height on foot):
//   concrete   = poured-in-place grey concrete, off-form: horizontal timber-board lines every 0.25 m, tie-bolt holes, vertical panel joints, rain streaks running
//                down from every ledge, dark damp patches and green-black mould low down, soot near the road. Matte (rough 0.93). The day tint scales it.
//   deck       = broom-finished walking surface: fine cross grooves, expansion-joint seam at the tile edge, oil and chewing-gum dots. Matte.
//   tile       = glazed ceramic wall tile 20 x 20 cm, cream with a grout grid, a few darker / cracked tiles, grime climbing from the floor. Satin (rough 0.35).
//   steel      = painted steel, teal-green (BGC footbridges) or white-grey, rough 0.55, metal 0.4, handrails worn bright by hands.
//   roof       = corrugated painted steel sheet (blue-green), vertical ribs, rust at the eaves.
//   infill     = vertical steel balusters (alpha-tested, 9 of 16 px = solid when far, open when near).
//   LED        = white LED troughs under the roof / deck / in the tunnel: emissive, off by day, on at night (registerLight).
//   sign       = our own lettering on painted plates (yellow clearance plate, green name plate, red-ring limit plate, green exit plate), lit from within at night.
// LIGHT: the sun and sky of the day cycle (the day tint is registered on every material); under a deck or roof the LED strips and the amber/white glow pools
// on the road carry the night.
import * as T from '../vendor/three.module.min.js';
import { registerTint, registerLight } from './daycycle.js';

export class Buf {
  constructor() { this.p = []; this.c = []; this.u = []; }
  /** a quad a,b,c,d (counter-clockwise seen from the front), colour col, uv rect [u0,v0,u1,v1]: a=(u0,v0) b=(u1,v0) c=(u1,v1) d=(u0,v1) */
  quad(a, b, c, d, col, uv) {
    for (const i of [a, b, c, a, c, d]) this.p.push(i[0], i[1], i[2]);
    for (let i = 0; i < 6; i++) this.c.push(col[0], col[1], col[2]);
    const u = uv || [0, 0, 1, 1];
    this.u.push(u[0], u[1], u[2], u[1], u[2], u[3], u[0], u[1], u[2], u[3], u[0], u[3]);
  }
  tri(a, b, c, col) { for (const i of [a, b, c]) this.p.push(i[0], i[1], i[2]); for (let i = 0; i < 3; i++) this.c.push(col[0], col[1], col[2]); this.u.push(0, 0, 1, 0, 0, 1); }
  /** box from centre c with half-axes ax, ay, az (3-arrays); uvScale: metres per texture repeat (0 = whole texture per face) */
  box(c, ax, ay, az, col, uvScale = 0) {
    const P = (sx, sy, sz) => [c[0] + ax[0] * sx + ay[0] * sy + az[0] * sz, c[1] + ax[1] * sx + ay[1] * sy + az[1] * sz, c[2] + ax[2] * sx + ay[2] * sy + az[2] * sz];
    const v = [P(-1, -1, -1), P(1, -1, -1), P(1, 1, -1), P(-1, 1, -1), P(-1, -1, 1), P(1, -1, 1), P(1, 1, 1), P(-1, 1, 1)];
    const len = a => Math.hypot(a[0], a[1], a[2]) * 2;
    const dims = [[len(ax), len(ay)], [len(ax), len(ay)], [len(az), len(ay)], [len(az), len(ay)], [len(ax), len(az)], [len(ax), len(az)]];
    let k = 0;
    for (const f of [[0, 3, 2, 1], [4, 5, 6, 7], [0, 4, 7, 3], [1, 2, 6, 5], [3, 7, 6, 2], [0, 1, 5, 4]]) { const d = dims[k++]; this.quad(v[f[0]], v[f[1]], v[f[2]], v[f[3]], col, uvScale ? [0, 0, d[0] / uvScale, d[1] / uvScale] : [0, 0, 1, 1]); }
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

const rngOf = seed => { let sd = seed; return () => (sd = (sd * 16807) % 2147483647) / 2147483647; };
const cv = S => { const c = document.createElement('canvas'); c.width = c.height = S; return [c, c.getContext('2d')]; };
const wrapTex = (c, aniso = 4) => { const t = new T.CanvasTexture(c); t.wrapS = t.wrapT = T.RepeatWrapping; t.colorSpace = T.SRGBColorSpace; t.anisotropy = aniso; return t; };

const TEX = {};
/** poured concrete off the form: one repeat = 2 m x 2 m */
export function concreteTex() {
  if (TEX.conc) return TEX.conc;
  const S = 512, [c, x] = cv(S), rnd = rngOf(11);
  x.fillStyle = '#a9a8a2'; x.fillRect(0, 0, S, S);
  for (let i = 0; i < 70; i++) { const px = rnd() * S, py = rnd() * S, r = 30 + rnd() * 90, g = x.createRadialGradient(px, py, 0, px, py, r), d = rnd() < 0.5; g.addColorStop(0, d ? 'rgba(60,58,54,0.10)' : 'rgba(235,232,222,0.09)'); g.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = g; x.fillRect(px - r, py - r, r * 2, r * 2); }   // mottling: damp and dry patches
  for (let i = 0; i < 5200; i++) { const v = 130 + rnd() * 90; x.fillStyle = `rgba(${v},${v},${v - 4},0.28)`; x.fillRect(rnd() * S, rnd() * S, 1 + rnd() * 2.5, 1 + rnd() * 2.5); }
  for (let i = 0; i < 90; i++) { x.fillStyle = 'rgba(30,30,30,0.5)'; x.beginPath(); x.arc(rnd() * S, rnd() * S, 0.8 + rnd() * 1.4, 0, 7); x.fill(); }   // blow-holes
  const boards = 8, bh = S / boards;   // formwork: eight boards over 2 m = 25 cm boards
  for (let b = 0; b < boards; b++) {
    x.fillStyle = `rgba(${rnd() < 0.5 ? '20,20,18' : '255,250,235'},${0.025 + rnd() * 0.05})`; x.fillRect(0, b * bh, S, bh);
    x.fillStyle = 'rgba(35,34,32,0.38)'; x.fillRect(0, b * bh, S, 2); x.fillStyle = 'rgba(240,238,228,0.20)'; x.fillRect(0, b * bh + 2, S, 1);
    for (const tx of [S * 0.25, S * 0.75]) { const ty = b * bh + bh / 2; if (b % 2) continue; x.fillStyle = 'rgba(36,35,33,0.7)'; x.beginPath(); x.arc(tx, ty, 4, 0, 7); x.fill(); x.strokeStyle = 'rgba(235,232,222,0.35)'; x.lineWidth = 1.5; x.beginPath(); x.arc(tx, ty, 6, 0, 7); x.stroke(); }   // tie-bolt holes
    for (let k = 0; k < 2; k++) { const bx = rnd() * S, bw = 40 + rnd() * 120; x.fillStyle = `rgba(30,30,28,${0.03 + rnd() * 0.05})`; x.fillRect(bx, b * bh + 2, bw, bh - 2); }   // board-to-board colour shifts
  }
  x.fillStyle = 'rgba(30,30,28,0.40)'; x.fillRect(0, 0, 2, S); x.fillRect(S / 2 - 1, 0, 2, S);   // panel joints
  for (let i = 0; i < 46; i++) {   // rain streaks run down from ledges: soft at both ends, so the tile repeats without a seam
    const px = rnd() * S, w = 1 + rnd() * 6, a = 0.07 + rnd() * 0.17, y0 = rnd() * S, len = 120 + rnd() * 220, g = x.createLinearGradient(0, y0, 0, y0 + len);
    g.addColorStop(0, 'rgba(40,36,30,0)'); g.addColorStop(0.18, `rgba(46,40,32,${a})`); g.addColorStop(0.8, `rgba(46,42,34,${a * 0.6})`); g.addColorStop(1, 'rgba(46,42,34,0)'); x.fillStyle = g; x.fillRect(px, y0, w, len);
    if (y0 + len > S) { const g2 = x.createLinearGradient(0, y0 - S, 0, y0 - S + len); g2.addColorStop(0, 'rgba(40,36,30,0)'); g2.addColorStop(0.18, `rgba(46,40,32,${a})`); g2.addColorStop(0.8, `rgba(46,42,34,${a * 0.6})`); g2.addColorStop(1, 'rgba(46,42,34,0)'); x.fillStyle = g2; x.fillRect(px, y0 - S, w, len); }
  }
  for (let i = 0; i < 9; i++) { const px = rnd() * S, py = rnd() * S, r = 14 + rnd() * 30, g = x.createRadialGradient(px, py, 0, px, py, r); g.addColorStop(0, 'rgba(46,70,44,0.22)'); g.addColorStop(1, 'rgba(46,70,44,0)'); x.fillStyle = g; x.fillRect(px - r, py - r, r * 2, r * 2); }   // mould
  TEX.conc = wrapTex(c); return TEX.conc;
}
/** the walking surface of a deck: broom-finished concrete, one repeat = 2.7 m wide x 2 m long (u across, v along) */
export function deckTex() {
  if (TEX.deck) return TEX.deck;
  const S = 256, [c, x] = cv(S), rnd = rngOf(23);
  x.fillStyle = '#8f908d'; x.fillRect(0, 0, S, S);
  for (let i = 0; i < 3200; i++) { const v = 110 + rnd() * 80; x.fillStyle = `rgba(${v},${v},${v},0.3)`; x.fillRect(rnd() * S, rnd() * S, 1 + rnd() * 2, 1); }
  for (let y = 0; y < S; y += 3) { x.fillStyle = `rgba(30,30,30,${0.04 + rnd() * 0.06})`; x.fillRect(0, y, S, 1); }   // broom grooves
  for (let i = 0; i < 14; i++) { const px = rnd() * S, py = rnd() * S, r = 6 + rnd() * 16, g = x.createRadialGradient(px, py, 0, px, py, r); g.addColorStop(0, 'rgba(20,20,22,0.22)'); g.addColorStop(1, 'rgba(20,20,22,0)'); x.fillStyle = g; x.fillRect(px - r, py - r, r * 2, r * 2); }   // oil
  for (let i = 0; i < 18; i++) { x.fillStyle = 'rgba(210,205,195,0.55)'; x.beginPath(); x.arc(rnd() * S, rnd() * S, 1.2, 0, 7); x.fill(); }   // gum
  x.fillStyle = 'rgba(25,25,25,0.55)'; x.fillRect(0, 0, S, 3);   // joint at the repeat edge
  x.fillStyle = 'rgba(25,25,25,0.30)'; x.fillRect(0, 0, 3, S); x.fillRect(S - 3, 0, 3, S);
  TEX.deck = wrapTex(c); return TEX.deck;
}
/** glazed wall tile 20 x 20 cm: one repeat = 3.2 m (16 x 16 tiles) */
export function tileTex() {
  if (TEX.tile) return TEX.tile;
  const S = 512, [c, x] = cv(S), rnd = rngOf(31), n = 16, ts = S / n;
  x.fillStyle = '#8c897c'; x.fillRect(0, 0, S, S);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const k = rnd(), v = 214 + (k - 0.5) * 16, dark = rnd() < 0.06;
    x.fillStyle = dark ? `rgb(${v - 40},${v - 38},${v - 48})` : `rgb(${v},${v - 3},${v - 16})`; x.fillRect(i * ts + 1.5, j * ts + 1.5, ts - 3, ts - 3);
    const g = x.createLinearGradient(i * ts, j * ts, i * ts + ts, j * ts + ts); g.addColorStop(0, 'rgba(255,255,255,0.28)'); g.addColorStop(0.5, 'rgba(255,255,255,0)'); g.addColorStop(1, 'rgba(0,0,0,0.12)'); x.fillStyle = g; x.fillRect(i * ts + 1.5, j * ts + 1.5, ts - 3, ts - 3);
    if (rnd() < 0.025) { x.strokeStyle = 'rgba(40,36,30,0.7)'; x.lineWidth = 1; x.beginPath(); x.moveTo(i * ts + rnd() * ts, j * ts + 2); x.lineTo(i * ts + rnd() * ts, j * ts + ts - 2); x.stroke(); }   // cracked tile
  }
  for (let i = 0; i < 40; i++) { const px = rnd() * S, w = 2 + rnd() * 8, y0 = rnd() * S, len = 100 + rnd() * 200, g = x.createLinearGradient(0, y0, 0, y0 + len); g.addColorStop(0, 'rgba(60,50,38,0)'); g.addColorStop(0.2, `rgba(70,58,42,${0.06 + rnd() * 0.1})`); g.addColorStop(1, 'rgba(60,50,38,0)'); x.fillStyle = g; x.fillRect(px, y0, w, len); }
  TEX.tile = wrapTex(c); return TEX.tile;
}
/** corrugated painted sheet: one repeat = 2 m across 12 ribs */
export function roofTex() {
  if (TEX.roof) return TEX.roof;
  const S = 256, [c, x] = cv(S), rnd = rngOf(41), ribs = 12;
  for (let i = 0; i < ribs; i++) { const w = S / ribs, g = x.createLinearGradient(i * w, 0, (i + 1) * w, 0); g.addColorStop(0, '#6f8f90'); g.addColorStop(0.35, '#d7e6e4'); g.addColorStop(0.55, '#8fb0ae'); g.addColorStop(1, '#4b6767'); x.fillStyle = g; x.fillRect(i * w, 0, w + 1, S); }
  for (let i = 0; i < 1500; i++) { const v = 100 + rnd() * 120; x.fillStyle = `rgba(${v},${v},${v},0.12)`; x.fillRect(rnd() * S, rnd() * S, 1, 1 + rnd() * 3); }
  for (let i = 0; i < 26; i++) { const px = rnd() * S, y0 = rnd() * S, len = 40 + rnd() * 120, g = x.createLinearGradient(0, y0, 0, y0 + len); g.addColorStop(0, 'rgba(120,70,30,0)'); g.addColorStop(0.4, `rgba(120,70,30,${0.1 + rnd() * 0.2})`); g.addColorStop(1, 'rgba(120,70,30,0)'); x.fillStyle = g; x.fillRect(px, y0, 1 + rnd() * 4, len); }   // rust runs
  x.fillStyle = 'rgba(30,40,40,0.25)'; x.fillRect(0, 0, S, 2);
  TEX.roof = wrapTex(c); return TEX.roof;
}
/** vertical steel balusters on a clear ground (alpha-tested): one repeat = 16 balusters ( = 1.0 m ) */
export function balusterTex() {
  if (TEX.bal) return TEX.bal;
  const S = 128, [c, x] = cv(S);
  x.clearRect(0, 0, S, S);
  for (let i = 0; i < 16; i++) { const g = x.createLinearGradient(i * 8, 0, i * 8 + 5, 0); g.addColorStop(0, '#7a8a8c'); g.addColorStop(0.5, '#cfdcdc'); g.addColorStop(1, '#58696b'); x.fillStyle = g; x.fillRect(i * 8 + 0.5, 0, 4.6, S); }
  const t = wrapTex(c, 2); TEX.bal = t; return t;
}

// ---------- sign atlas: our own lettering ----------
// Slots are handed out while the meshes are built; the canvas is painted by paintSigns() afterwards (before the first frame).
const SIGN = { cols: 4, rows: 8, w: 256, h: 128, list: [], map: new Map(), tex: null };
/** uv rect [u0, v0, u1, v1] of a sign plate with this style and text (created on first use). styles: clear (yellow plate), name (green plate), limit (red ring), exit (green), warn (hazard chevrons) */
export function signUV(style, text, sub) {
  const key = style + '|' + text + '|' + (sub || ''); let e = SIGN.map.get(key);
  if (!e) { const i = SIGN.list.length; if (i >= SIGN.cols * SIGN.rows) return [0, 0, 0.001, 0.001]; e = { i, style, text, sub, uv: [(i % SIGN.cols) / SIGN.cols + 0.002, 1 - (Math.floor(i / SIGN.cols) + 1) / SIGN.rows + 0.002, (i % SIGN.cols + 1) / SIGN.cols - 0.002, 1 - Math.floor(i / SIGN.cols) / SIGN.rows - 0.002] }; SIGN.list.push(e); SIGN.map.set(key, e); }
  return e.uv;
}
const fitText = (g, s, size, maxW, weight = 'bold') => { g.font = `${weight} ${size}px "Arial Black", Arial, sans-serif`; const w = g.measureText(s).width; if (w > maxW) { size = Math.floor(size * maxW / w); g.font = `${weight} ${size}px "Arial Black", Arial, sans-serif`; } return size; };
export function paintSigns() {
  const W = SIGN.w, H = SIGN.h, [c0] = cv(8); const c = document.createElement('canvas'); c.width = SIGN.cols * W; c.height = SIGN.rows * H; const g = c.getContext('2d');
  g.fillStyle = '#222'; g.fillRect(0, 0, c.width, c.height);
  for (const e of SIGN.list) {
    const ox = (e.i % SIGN.cols) * W, oy = Math.floor(e.i / SIGN.cols) * H; g.save(); g.translate(ox, oy); g.textAlign = 'center'; g.textBaseline = 'middle';
    const rr = (x, y, w, h, r) => { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); };
    if (e.style === 'clear') {   // yellow plate, black border, black lettering: "CLEARANCE" over a big number
      g.fillStyle = '#f2c230'; rr(2, 2, W - 4, H - 4, 10); g.fill(); g.strokeStyle = '#17140c'; g.lineWidth = 5; rr(7, 7, W - 14, H - 14, 7); g.stroke();
      g.fillStyle = '#17140c'; fitText(g, e.sub || '', 22, W - 40); g.fillText(e.sub || '', W / 2, 30); fitText(g, e.text, 62, W - 40); g.fillText(e.text, W / 2, 80);
      g.strokeStyle = '#17140c'; g.lineWidth = 4; g.beginPath(); g.moveTo(26, 108); g.lineTo(W - 26, 108); g.stroke(); for (const sx of [26, W - 26]) { g.beginPath(); g.moveTo(sx - 7, 100); g.lineTo(sx, 108); g.lineTo(sx + 7, 100); g.stroke(); }
    } else if (e.style === 'name') {   // green plate with a white rim: street / structure name
      g.fillStyle = '#0f5a3c'; rr(2, 2, W - 4, H - 4, 8); g.fill(); g.strokeStyle = '#f0f0e6'; g.lineWidth = 4; rr(8, 8, W - 16, H - 16, 5); g.stroke();
      g.fillStyle = '#f0f0e6'; fitText(g, e.text, 44, W - 36); g.fillText(e.text, W / 2, e.sub ? 48 : H / 2); if (e.sub) { fitText(g, e.sub, 26, W - 40, 'normal'); g.fillText(e.sub, W / 2, 92); }
    } else if (e.style === 'limit') {   // white plate, red ring, black number
      g.fillStyle = '#f4f4ee'; rr(2, 2, W - 4, H - 4, 14); g.fill(); g.strokeStyle = '#c6232b'; g.lineWidth = 11; g.beginPath(); g.arc(W / 2, H / 2, H / 2 - 14, 0, 7); g.stroke();
      g.fillStyle = '#111'; fitText(g, e.text, 44, H - 50); g.fillText(e.text, W / 2, H / 2 + 2);
    } else if (e.style === 'exit') {   // green emergency exit plate with a running figure and an arrow
      g.fillStyle = '#0d7a45'; rr(2, 2, W - 4, H - 4, 8); g.fill(); g.strokeStyle = '#eaffee'; g.lineWidth = 3; rr(8, 8, W - 16, H - 16, 5); g.stroke();
      g.fillStyle = '#eaffee'; g.beginPath(); g.arc(62, 38, 8, 0, 7); g.fill(); g.strokeStyle = '#eaffee'; g.lineWidth = 7; g.lineCap = 'round'; g.beginPath(); g.moveTo(62, 50); g.lineTo(52, 78); g.lineTo(34, 92); g.moveTo(58, 56); g.lineTo(78, 64); g.moveTo(52, 78); g.lineTo(66, 98); g.lineTo(62, 112); g.stroke();
      g.fillStyle = '#eaffee'; fitText(g, e.text || '', 38, 100); g.fillText(e.text || '', 170, 50); g.beginPath(); g.moveTo(112, 92); g.lineTo(224, 92); g.lineTo(224, 80); g.lineTo(246, 98); g.lineTo(224, 116); g.lineTo(224, 104); g.lineTo(112, 104); g.closePath(); g.fill();
    } else if (e.style === 'warn') {   // hazard chevrons: black / yellow diagonal bars (pier guards, kerb ends)
      g.fillStyle = '#f2c230'; g.fillRect(0, 0, W, H); g.fillStyle = '#17140c'; for (let k = -H; k < W + H; k += 44) { g.beginPath(); g.moveTo(k, H); g.lineTo(k + 22, H); g.lineTo(k + 22 + H, 0); g.lineTo(k + H, 0); g.closePath(); g.fill(); }
    }
    g.restore();
  }
  if (SIGN.tex) { SIGN.tex.image = c; SIGN.tex.needsUpdate = true; }
  else { SIGN.tex = new T.CanvasTexture(c); SIGN.tex.colorSpace = T.SRGBColorSpace; SIGN.tex.anisotropy = 4; }
  return SIGN.tex;
}

// ---------- materials ----------
const MAT = {};
const std = (o, tint) => { const m = new T.MeshStandardMaterial(Object.assign({ vertexColors: true, side: T.DoubleSide }, o)); if (tint) registerTint(m, 0xffffff, tint); return m; };
export function levelMats() {
  if (MAT.conc) return MAT;
  MAT.conc = std({ map: concreteTex(), roughness: 0.93, metalness: 0 }, 1);
  MAT.deck = std({ map: deckTex(), roughness: 0.88, metalness: 0 }, 1);
  MAT.steel = std({ roughness: 0.5, metalness: 0.45 }, 1);
  MAT.roof = std({ map: roofTex(), roughness: 0.55, metalness: 0.5 }, 1);
  MAT.infill = std({ map: balusterTex(), roughness: 0.5, metalness: 0.5, alphaTest: 0.5 }, 1);
  MAT.led = new T.MeshStandardMaterial({ vertexColors: true, emissive: 0xfff1d0, emissiveIntensity: 0, color: 0x9a9a96, side: T.DoubleSide }); registerLight(MAT.led, 3.4);   // off by day, white-warm LED trough at night
  MAT.glow = new T.MeshBasicMaterial({ map: glowTexture(), vertexColors: true, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6, transparent: true, depthWrite: false, blending: T.AdditiveBlending, toneMapped: false, opacity: 0, side: T.DoubleSide, fog: true }); MAT.glow.userData.lightK = 0.55; registerGlow(MAT.glow);
  return MAT;
}
let signMat = null;
export function signMaterial() {
  if (signMat) return signMat; const t = paintSigns();
  signMat = std({ map: t, emissive: 0xffffff, emissiveMap: t, emissiveIntensity: 0, roughness: 0.45, metalness: 0.1 }, 1); registerLight(signMat, 0.95); return signMat;
}
// glow pools: additive light on the road under a lamp. Their opacity follows lightsOn() (set by the day cycle through registerLight on a stand-in standard material).
import { onTick } from './daycycle.js';
function registerGlow(m) { onTick(st => { m.opacity = m.userData.lightK * Math.min(1, st.lights); m.visible = st.lights > 0.02; }); }
let glowTex = null;
export function glowTexture() {
  if (glowTex) return glowTex; const [c, x] = cv(64), g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.35, 'rgba(255,255,255,0.45)'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(0, 0, 64, 64); glowTex = new T.CanvasTexture(c); return glowTex;
}

const v3 = { sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], len: a => Math.hypot(a[0], a[1], a[2]) };

/** a straight steel bar from world point p0 to p1, cross-section ww x hh (half-sizes), vertex colour col */
export function bar(buf, p0, p1, ww, hh, col) {
  const d = v3.sub(p1, p0), l = v3.len(d) || 1e-3, a = [d[0] / l, d[1] / l, d[2] / l];
  let zx = a[2], zy = 0, zz = -a[0]; const zl = Math.hypot(zx, zz) || 1; zx /= zl; zz /= zl;   // horizontal, perpendicular to the bar
  const yx = zy * a[2] - zz * a[1], yy = zz * a[0] - zx * a[2], yz = zx * a[1] - zy * a[0];   // up-ish
  buf.box([(p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2, (p0[2] + p1[2]) / 2], [d[0] / 2, d[1] / 2, d[2] / 2], [yx * hh, yy * hh, yz * hh], [zx * ww, 0, zz * ww], col);
}

