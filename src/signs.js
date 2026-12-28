// Neon signs (card photo). Horizontal boards on the podium and vertical blade signs on the lower floors.
// ONE simple data list below: add a name = add a line. Text is drawn on canvas atlases (no fonts to load, no real
// brands: every name is fictional). Boards/blades glow through emissiveMap, driven by lightsOn(); a few flicker.
// The next card (Neon signs) extends SIGN_NAMES and adds sponsor slots here.
import * as T from '../vendor/three.module.min.js';
import { registerLight, onTick } from './daycycle.js';
import { Bucket } from './geom.js';
import { roadDist } from './world.js';

export const NEON = { cyan: '#3ef0ff', magenta: '#ff33cc', amber: '#ffb02e', green: '#4dff7a' };

// horizontal boards: [text, colour]
export const BOARD_NAMES = [
  ['MANGO MOON', 'amber'], ['KAPE 24', 'cyan'], ['TINDAHAN', 'green'], ['NEON NOODLE', 'magenta'],
  ['LUCKY HALO', 'amber'], ['BAYANI BAR', 'magenta'], ['PIXEL POP', 'cyan'], ['HALO HALO', 'magenta'],
  ['ORIENT CLUB', 'cyan'], ['JEEP & GO', 'green'], ['AMIHAN SPA', 'green'], ['KANTO GRILL', 'amber'],
  ['PULSE ARCADE', 'cyan'], ['SKYLINE TEA', 'magenta'], ['TAHO HOUSE', 'amber'], ['BLUE LAGOON', 'cyan'],
  ['MABUHAY MART', 'green'], ['STAR PAWN', 'amber'], ['DRAGON BUN', 'magenta'], ['SOLAR WASH', 'cyan'],
];
// vertical blades: short words, read top to bottom
export const BLADE_NAMES = [
  ['BAR', 'magenta'], ['HOTEL', 'cyan'], ['KARAOKE', 'amber'], ['SPA', 'green'], ['RAMEN', 'amber'], ['24H', 'cyan'],
  ['ARCADE', 'magenta'], ['PUB', 'green'], ['CAFE', 'amber'], ['TEA', 'cyan'], ['DISCO', 'magenta'], ['BAKERY', 'green'],
];

const BOARD = { cw: 256, ch: 64, cols: 4, rows: 16 };   // atlas 1024 x 1024
const BLADE = { cw: 64, ch: 256, cols: 16, rows: 4 };    // atlas 1024 x 1024

function neonRect(g, x, y, w, h, col) {
  g.fillStyle = '#0b0714'; g.fillRect(x, y, w, h);
  g.strokeStyle = col; g.lineWidth = 3; g.shadowColor = col; g.shadowBlur = 8; g.strokeRect(x + 5, y + 5, w - 10, h - 10); g.shadowBlur = 0;
}
function glowText(g, s, cx, cy, size, col, maxW) {
  g.font = `bold ${size}px "Arial Black", Arial, sans-serif`;
  const w = g.measureText(s).width; if (w > maxW) { size = Math.floor(size * maxW / w); g.font = `bold ${size}px "Arial Black", Arial, sans-serif`; }
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.shadowColor = col; g.shadowBlur = 10; g.fillStyle = col; g.fillText(s, cx, cy);
  g.shadowBlur = 0; g.fillStyle = '#ffffff'; g.globalAlpha = 0.75; g.fillText(s, cx, cy); g.globalAlpha = 1;
}

function atlas(kind, list) {
  const c = document.createElement('canvas'); c.width = c.height = 1024; const g = c.getContext('2d');
  g.fillStyle = '#000'; g.fillRect(0, 0, 1024, 1024);
  list.forEach(([text, colName], i) => {
    const col = NEON[colName], x = (i % kind.cols) * kind.cw, y = Math.floor(i / kind.cols) * kind.ch;
    neonRect(g, x, y, kind.cw, kind.ch, col);
    if (kind === BOARD) glowText(g, text, x + kind.cw / 2, y + kind.ch / 2 + 2, 34, col, kind.cw - 26);
    else { const n = text.length, step = Math.min(34, (kind.ch - 24) / n); text.split('').forEach((ch, k) => glowText(g, ch, x + kind.cw / 2, y + 14 + step * (k + 0.5), Math.min(30, step * 0.95), col, kind.cw - 16)); }
  });
  const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 4; return t;
}

function signMaterial(tex) {
  const m = new T.MeshStandardMaterial({ color: 0xffffff, map: tex, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0, roughness: 0.6, metalness: 0 });
  registerLight(m, 1.9);
  onTick(st => m.color.copy(st.facadeColor).multiplyScalar(2.0));   // painted board by day, glowing at night
  return m;
}

const UP = [0, 1, 0];
// a face of size w x h centred at c, front toward unit normal n (horizontal), uv rect [u0,v0,u1,v1]
function face(b, c, n, w, h, r) {
  const dx = -n[0], dy = -n[1], dz = -n[2];
  const rgt = [dy * UP[2] - dz * UP[1], dz * UP[0] - dx * UP[2], dx * UP[1] - dy * UP[0]];
  const l = Math.hypot(rgt[0], rgt[1], rgt[2]) || 1; rgt[0] /= l; rgt[1] /= l; rgt[2] /= l;
  const hw = w / 2, hh = h / 2;
  const P = (sx, sy) => [c[0] + rgt[0] * hw * sx, c[1] + hh * sy, c[2] + rgt[2] * hw * sx];
  b.quad(P(-1, -1), P(1, -1), P(1, 1), P(-1, 1), [[r[0], r[1]], [r[2], r[1]], [r[2], r[3]], [r[0], r[3]]], n);
}
function cellUV(kind, i) {
  const col = i % kind.cols, row = Math.floor(i / kind.cols);
  return [col / kind.cols, 1 - (row + 1) / kind.rows, (col + 1) / kind.cols, 1 - row / kind.rows];
}

export function addSigns(scene, sites) {
  const texB = atlas(BOARD, BOARD_NAMES), texV = atlas(BLADE, BLADE_NAMES);
  const mats = { b: signMaterial(texB), bf: signMaterial(texB), v: signMaterial(texV), vf: signMaterial(texV) };
  const bk = { b: new Bucket(), bf: new Bucket(), v: new Bucket(), vf: new Bucket() };
  let nBoards = 0, nBlades = 0;

  for (const s of sites) {
    const rng = s.rng;
    // edges that face a road (outward probe within 14 m of a carriageway), longest first
    const cand = s.sites.filter(e => e.L >= 5 && roadDist((e.ax + e.bx) / 2 + e.nx * 7, (e.ay + e.by) / 2 - e.nz * 7) < 14).sort((a, b) => b.L - a.L);
    if (!cand.length) continue;
    const e = cand[0];
    const mx = (e.ax + e.bx) / 2, my = (e.ay + e.by) / 2;
    const n = [e.nx, 0, e.nz];                       // outward normal in world space
    const tx = (e.bx - e.ax) / e.L, ty = (e.by - e.ay) / e.L;   // edge direction in xy
    if (rng() < 0.85) {                               // horizontal board above the shopfront
      const i = Math.floor(rng() * BOARD_NAMES.length), w = Math.min(e.L - 1, 6), h = w / 4;
      const k = rng() < 0.2 ? 'bf' : 'b';
      const off = (rng() - 0.5) * Math.max(0, e.L - w - 1);
      face(bk[k], [mx + tx * off + n[0] * 0.15, s.gy + s.pod - 0.5 - h / 2, -(my + ty * off) + n[2] * 0.15], n, w, h, cellUV(BOARD, i));
      nBoards++;
    }
    if (s.h >= 9 && rng() < 0.7) {                  // vertical blade near one end of the wall
      const i = Math.floor(rng() * BLADE_NAMES.length), h = 4.4, w = h / 4;
      const k = rng() < 0.2 ? 'vf' : 'v';
      const end = rng() < 0.5 ? 0.12 : 0.88;
      const px = e.ax + (e.bx - e.ax) * end, py = e.ay + (e.by - e.ay) * end;
      const c = [px + n[0] * 0.9, s.gy + 3.1 + h / 2 + rng() * 1.2, -py + n[2] * 0.9];
      const t = [tx, 0, -ty];                        // edge direction in world xz
      face(bk[k], c, t, w * 1.0, h, cellUV(BLADE, i));
      face(bk[k], c, [-t[0], 0, -t[2]], w * 1.0, h, cellUV(BLADE, i));
      nBlades++;
    }
  }
  for (const k of Object.keys(bk)) if (bk[k].n) { const m = new T.Mesh(bk[k].geometry(), mats[k]); m.name = 'signs-' + k; scene.add(m); }

  // flicker: 'bf' / 'vf' materials drop out now and then (frame hash, deterministic)
  let f = 0;
  onTick(() => {
    f++;
    const a = ((f >> 2) * 2654435761 >>> 0) % 11 === 0 ? 0.1 : 1;
    const b = ((f >> 3) * 40503 >>> 0) % 13 < 2 ? 0.25 : 1;
    mats.bf.emissiveIntensity *= a; mats.vf.emissiveIntensity *= b;
  });
  console.log(`[signs] boards ${nBoards}, blades ${nBlades}`);
}
