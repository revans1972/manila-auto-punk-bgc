// scene1 FRONTAGE (card t_6d1e450b): the ground floor of every frontage block on the showpiece street.
// SURFACE: per 6 m bay, one of four things behind a 3.6 m glass front - a lit shop (shelves, counter, people, warm 2700 K / cool 5000 K / magenta / green interior), a roll-down shutter
//          (ribbed painted steel, one strip light), a dark glass lobby (down-lights, brushed steel frame), or a cafe (round tables, hanging lamps) - each with a dark bulkhead, mullions and a faint glass sheen.
//          Over every bay a fascia sign BOX (0.32 m deep, dark sides, lit face with a fictional name) and a thin lit canopy strip. The whole thing is one mesh and one 1024 x 1024 canvas atlas.
// LIGHT:   the atlas is also the emissive map (interiors glow at night, scaled by lightsOn()); the wet road gets a light column under every fascia and a wider, dimmer one under every shop window.
// CAMERA:  judged from the chase camera (2.35 m up, 4.6 m back); a 3.6 m glass front reads from 40 m at 1080p.
import * as T from '../vendor/three.module.min.js';
import { D, ground } from './world.js';
import { S1 } from './scene1.js';
import { registerTint, registerLight } from './daycycle.js';
import { addGlow } from './reflect.js';
import { addAirSign } from './air.js';

function rng32(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const TW = 256, TH = 160, SW = 256, SH = 64, COLS = 4;   // interior tile / sign tile size (px) in the atlas; 4 columns
const NAMES = ["KUYA MEL'S SILOG", 'LUMI PHARMACY', 'ATE BABY SARI-SARI', 'TINAPA EXPRESS', 'HALO-HALO HUB', 'NEON NOODLE BAR', 'BGC TECH REPAIR', 'DALISAY BAKERY', 'UBE KITCHEN', 'MABUHAY LAUNDRY', 'LAKBAY TRAVEL', 'BITUIN KARAOKE', 'PARES OVERLOAD', 'MANG BEN HARDWARE', 'SAMPAGUITA FLOWERS', 'TROPA BARBER'];
const SIGNC = [['#c1121f', '#fff1c1'], ['#0d3b8c', '#ffffff'], ['#101018', '#3ef0ff'], ['#101018', '#ff4fd8'], ['#0c7a4a', '#fff4c2'], ['#f2b705', '#2a1200'], ['#6a1fc2', '#ffe6fb'], ['#d9541a', '#ffffff']];
const KIND_SHOP = 0, KIND_SHUT = 1, KIND_LOBBY = 2, KIND_CAFE = 3;
const INT = [['#ffe0a8', '#ff9a45'], ['#e6f8ff', '#79c4ff'], ['#ff9be6', '#7a2cff'], ['#b8ffd0', '#18a35a'], ['#fff0c8', '#ffb347'], ['#ffd2a0', '#ff7a30']];

function atlas() {
  const W = 1024, H = 1024, c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d'), r = rng32(0xA71A5);
  g.fillStyle = '#08080c'; g.fillRect(0, 0, W, H);
  const tiles = [];   // [kind, tint index]
  const kinds = [0, 0, 0, 0, 0, 0, 1, 1, 1, 2, 2, 2, 3, 3, 3, 3];
  for (let i = 0; i < 16; i++) {
    const kind = kinds[i], ox = (i % COLS) * TW, oy = Math.floor(i / COLS) * TH; g.save(); g.beginPath(); g.rect(ox, oy, TW, TH); g.clip(); g.translate(ox, oy);
    const bulk = TH * 0.16;
    if (kind === KIND_SHOP || kind === KIND_CAFE) {
      const col = INT[kind === KIND_CAFE ? 4 + (i % 2) : i % 6], gr = g.createLinearGradient(0, 0, 0, TH); gr.addColorStop(0, col[0]); gr.addColorStop(1, col[1]); g.fillStyle = gr; g.fillRect(0, 0, TW, TH);
      g.fillStyle = 'rgba(255,255,255,0.9)'; for (let k = 0; k < 3; k++) g.fillRect(14 + k * 80, 6, 60, 5);   // ceiling light strips
      if (kind === KIND_SHOP) {
        for (let row = 0; row < 3; row++) { const y = 34 + row * 32; g.fillStyle = 'rgba(40,24,20,0.55)'; g.fillRect(8, y + 22, TW - 16, 5); for (let k = 0; k < 11; k++) { g.fillStyle = `hsl(${(r() * 360) | 0},70%,${45 + r() * 25}%)`; g.fillRect(10 + k * 22 + r() * 4, y + 4 + r() * 6, 14 + r() * 6, 18 - r() * 4); } }   // shelves with goods
        g.fillStyle = 'rgba(30,20,20,0.6)'; g.fillRect(120, 104, 120, 22);   // counter
      } else {
        for (let k = 0; k < 4; k++) { const x = 34 + k * 62 + r() * 8; g.fillStyle = 'rgba(70,40,20,0.7)'; g.beginPath(); g.ellipse(x, 112, 20, 7, 0, 0, 6.28); g.fill(); g.fillRect(x - 2, 112, 4, 24); g.fillStyle = '#fff6cf'; g.beginPath(); g.arc(x, 40 + r() * 14, 6, 0, 6.28); g.fill(); g.fillRect(x - 1, 8, 2, 30); }   // round tables, hanging lamps
      }
      const np = 1 + (r() * 3 | 0); for (let k = 0; k < np; k++) { const x = 30 + r() * 190; g.fillStyle = 'rgba(25,20,28,0.85)'; g.beginPath(); g.ellipse(x, 100, 9, 22, 0, 0, 6.28); g.fill(); g.beginPath(); g.arc(x, 72, 7, 0, 6.28); g.fill(); }   // people, seen as dark figures through the glass
    } else if (kind === KIND_SHUT) {
      g.fillStyle = '#2b3036'; g.fillRect(0, 0, TW, TH); for (let y = 0; y < TH; y += 7) { g.fillStyle = y % 14 ? 'rgba(130,140,150,0.22)' : 'rgba(0,0,0,0.3)'; g.fillRect(0, y, TW, 2); }
      g.fillStyle = `hsla(${(r() * 360) | 0},80%,55%,0.35)`; g.beginPath(); g.ellipse(60 + r() * 140, 60 + r() * 40, 30 + r() * 30, 14 + r() * 12, r(), 0, 6.28); g.fill();   // faded paint / graffiti
      g.fillStyle = '#ffe9b0'; g.fillRect(0, 0, TW, 3); g.fillStyle = 'rgba(255,233,176,0.3)'; g.fillRect(0, 3, TW, 10);   // strip light spilling over the top
    } else {
      const gr = g.createLinearGradient(0, 0, 0, TH); gr.addColorStop(0, '#142a44'); gr.addColorStop(1, '#070d18'); g.fillStyle = gr; g.fillRect(0, 0, TW, TH);
      for (let k = 0; k < 9; k++) { g.fillStyle = 'rgba(255,230,170,0.95)'; g.beginPath(); g.arc(20 + k * 28, 10, 3.5, 0, 6.28); g.fill(); g.fillStyle = 'rgba(255,230,170,0.12)'; g.beginPath(); g.moveTo(20 + k * 28 - 4, 10); g.lineTo(20 + k * 28 + 4, 10); g.lineTo(20 + k * 28 + 26, 140); g.lineTo(20 + k * 28 - 26, 140); g.fill(); }   // down-lights and their cones
      g.fillStyle = 'rgba(90,200,255,0.5)'; g.fillRect(40, 96, 176, 5); g.fillStyle = 'rgba(30,60,90,0.9)'; g.fillRect(40, 101, 176, 26);   // reception desk with a lit edge
    }
    // glass front: sheen, mullions, bulkhead
    const sh = g.createLinearGradient(0, 0, TW, TH); sh.addColorStop(0, 'rgba(255,255,255,0.0)'); sh.addColorStop(0.45, 'rgba(255,255,255,0.13)'); sh.addColorStop(0.55, 'rgba(255,255,255,0.0)'); g.fillStyle = sh; g.fillRect(0, 0, TW, TH);
    g.fillStyle = '#0c0d11'; g.fillRect(0, TH - bulk, TW, bulk); for (const x of [0, TW / 2 - 3, TW - 5]) g.fillRect(x, 0, 5, TH); g.fillRect(0, 0, TW, 4);
    g.restore(); tiles.push(kind);
  }
  // fascia signs: rows 4..: 16 faces 256x64 (4 columns x 4 rows) from y = 640
  for (let i = 0; i < 16; i++) {
    const ox = (i % COLS) * SW, oy = 640 + Math.floor(i / COLS) * SH, p = SIGNC[i % SIGNC.length]; g.save(); g.beginPath(); g.rect(ox, oy, SW, SH); g.clip(); g.translate(ox, oy);
    g.fillStyle = p[0]; g.fillRect(0, 0, SW, SH); g.strokeStyle = p[1]; g.lineWidth = 3; g.strokeRect(5, 5, SW - 10, SH - 10);
    g.fillStyle = p[1]; g.font = 'bold 26px Arial Narrow, Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; let txt = NAMES[i], fs = 26; while (g.measureText(txt).width > SW - 26 && fs > 12) { fs -= 2; g.font = `bold ${fs}px Arial Narrow, Arial, sans-serif`; } g.fillText(txt, SW / 2, SH / 2 + 2);
    g.restore();
  }
  const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 8; t.generateMipmaps = true; t.minFilter = T.LinearMipmapLinearFilter; return { tex: t, kinds };
}

export function addFrontage(scene) {
  const t0 = performance.now(), rnd = rng32(0xFA55AD), { tex, kinds } = atlas();
  const pos = [], uv = [], nrm = [];
  const quad = (a, b, c, d, u0, v0, u1, v1, n) => {   // a,b,c,d counter-clockwise seen from the front (n); u0..v1 = atlas rect (v from the top of the canvas)
    const uvq = [[u0, 1 - v1], [u1, 1 - v1], [u1, 1 - v0], [u0, 1 - v0]];
    for (const k of [0, 1, 2, 0, 2, 3]) { const P = [a, b, c, d][k]; pos.push(P[0], P[1], P[2]); uv.push(uvq[k][0], uvq[k][1]); nrm.push(n[0], n[1], n[2]); }
  };
  const DARK = [1010 / 1024, 1020 / 1024];   // a dark texel at the bottom right of the atlas, for the box sides
  let bays = 0;
  for (const b of D.B) {
    if (!b.scene1 || !b.s1n) continue;
    const A = b.p[0], B = b.p[1], len = Math.hypot(B[0] - A[0], B[1] - A[1]); if (len < 8) continue;
    const ux = (B[0] - A[0]) / len, uy = (B[1] - A[1]) / len, rx = b.s1n[0], ry = b.s1n[1];   // rx,ry: points away from the road (the building's outward face normal on the road side is -r)
    const n = Math.max(1, Math.round(len / 6)), bw = len / n, off = 0.1;   // bay width ~6 m; sits 0.1 m proud of the wall, toward the road
    for (let k = 0; k < n; k++) {
      const s0 = k * bw + 0.1, s1 = (k + 1) * bw - 0.1, cx0 = A[0] + ux * s0 - rx * off, cy0 = A[1] + uy * s0 - ry * off, cx1 = A[0] + ux * s1 - rx * off, cy1 = A[1] + uy * s1 - ry * off;
      const gy = Math.max(ground(cx0, cy0), ground(cx1, cy1)) + 0.17, ti = (rnd() * 16) | 0, kind = kinds[ti];
      // direction the face looks: toward the road = -r in map coordinates -> world (x, z) = (-rx, +ry)
      const nw = [-rx, 0, ry], H1 = 3.6;
      // interior / shutter / lobby / cafe face: from the left (looking from the road, left = start) to the right
      const L = [cx0, gy, -cy0], R = [cx1, gy, -cy1], LT = [cx0, gy + H1, -cy0], RT = [cx1, gy + H1, -cy1];
      // winding: seen from the road side the bay runs right -> left of travel; choose the order so the normal points to the road
      const cross = (R[0] - L[0]) * nw[2] - (R[2] - L[2]) * nw[0];   // y-component of (R-L) x nw ... sign tells whether (L,R,RT) faces nw
      const u0 = (ti % COLS) * TW / 1024, v0 = Math.floor(ti / COLS) * TH / 1024, u1 = u0 + TW / 1024, v1 = v0 + TH / 1024;
      if (cross > 0) quad(L, R, RT, LT, u0, v0, u1, v1, nw); else quad(R, L, LT, RT, u0, v0, u1, v1, nw);
      // fascia box above the bay (depth 0.32): front face with the sign tile, dark top / sides
      const si = (rnd() * 16) | 0, su0 = (si % COLS) * SW / 1024, sv0 = (640 + Math.floor(si / COLS) * SH) / 1024, su1 = su0 + SW / 1024, sv1 = sv0 + SH / 1024, y0 = gy + H1 + 0.08, y1 = y0 + 0.78, dpt = 0.32;
      const fx = (cx0 + cx1) / 2, fy = (cy0 + cy1) / 2, mx = (cx1 - cx0) / 2 * 0.96, my = (cy1 - cy0) / 2 * 0.96, ox = -rx * dpt, oy = -ry * dpt;
      const f0 = [fx - mx + ox, y0, -(fy - my + oy)], f1 = [fx + mx + ox, y0, -(fy + my + oy)], f2 = [fx + mx + ox, y1, -(fy + my + oy)], f3 = [fx - mx + ox, y1, -(fy - my + oy)];
      const g0 = [fx - mx, y0, -(fy - my)], g1 = [fx + mx, y0, -(fy + my)], g2 = [fx + mx, y1, -(fy + my)], g3 = [fx - mx, y1, -(fy - my)];
      const c2 = (f1[0] - f0[0]) * nw[2] - (f1[2] - f0[2]) * nw[0];
      if (c2 > 0) quad(f0, f1, f2, f3, su0, sv0, su1, sv1, nw); else quad(f1, f0, f3, f2, su0, sv0, su1, sv1, nw);
      const dk = [DARK[0], DARK[1], DARK[0], DARK[1]];   // sides: top, bottom, left, right (flat dark)
      const side4 = (p, q, p2, q2, nn) => quad(p, q, q2, p2, dk[0], dk[1], dk[0] + 0.001, dk[1] + 0.001, nn);
      side4(f3, f2, g3, g2, [0, 1, 0]); side4(g0, g1, f0, f1, [0, -1, 0]); side4(g0, f0, g3, f3, [-(f0[2] - g0[2]) * 0 - ux, 0, uy * 0 + uy]); side4(f1, g1, f2, g2, [ux, 0, -uy]);
      // lit canopy strip under the fascia (a thin emissive bar the colour of the interior)
      bays++;
      const wx = fx + -rx * 0.2, wy = fy + -ry * 0.2, cw = (kind === KIND_SHUT ? 0.25 : 0.7) * (SIGNC[si % SIGNC.length][1] === '#ffffff' ? 0.8 : 1);
      const NOFG = b.gk !== undefined && b.gk < 1 && new URLSearchParams(location.search).has('s2nofg');
      if (NOFG) { bays++; continue; }
      if (kind !== KIND_SHUT) addGlow(wx, gy, -wy, 1.8, bw * 0.55, kind === KIND_LOBBY ? [0.3, 0.7, 1.0] : INT_RGB[ti % 6], cw * 0.55 * (b.gk ?? 1));   // shop window: a wide dim column under it
      const sc = SIGNC[si % SIGNC.length][1], rgb = sc === '#3ef0ff' ? [0.25, 0.9, 1] : sc === '#ff4fd8' ? [1, 0.3, 0.85] : [1, 0.75, 0.4];
      if (rnd() < 0.7) { addGlow(wx, gy, -wy, 4.4, bw * 0.45, rgb, 0.9 * (b.gk ?? 1)); if (rnd() < 0.35) addAirSign(wx - rx * 0.3, gy + 4.1, -wy + 0, rgb, 3.2); }   // fascia: a tall column under the sign, a halo on some
    }
  }
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2)); g.setAttribute('normal', new T.Float32BufferAttribute(nrm, 3));
  const mat = new T.MeshStandardMaterial({ map: tex, emissiveMap: tex, emissive: 0xffffff, roughness: 0.28, metalness: 0.15, side: T.DoubleSide }); registerTint(mat, 0xffffff, 1.5); registerLight(mat, parseFloat(new URLSearchParams(location.search).get('s1fe') ?? '0.6'));
  mat.polygonOffset = true; mat.polygonOffsetFactor = -2; mat.polygonOffsetUnits = -2;
  const m = new T.Mesh(g, mat); m.frustumCulled = false; scene.add(m);
  console.log(`[scene1] frontage: ${bays} bays, ${pos.length / 9} tris in ${Math.round(performance.now() - t0)} ms`);
  return m;
}
const INT_RGB = [[1, 0.75, 0.4], [0.6, 0.85, 1], [1, 0.45, 0.9], [0.5, 1, 0.65], [1, 0.8, 0.5], [1, 0.6, 0.3]];
