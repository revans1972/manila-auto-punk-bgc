// Neon signs (cards photo + m05).  Names live in game/data/signs.js as sponsor-ready slots.
// ONE texture atlas per orientation, merged quads, emissive glow through daycycle, a few flicker.
import * as T from '../vendor/three.module.min.js';
import { SIGNS } from '../data/signs.js';
import { registerLight, onTick } from './daycycle.js';
import { addGlow } from './reflect.js';
import { addAirSign } from './air.js';
import { Bucket } from './geom.js';
import { roadDist, D } from './world.js';
import { markShadows } from './shadows.js';

export const NEON = { cyan: '#3ef0ff', magenta: '#ff33cc', amber: '#ffb02e', green: '#4dff7a' };

const BOARD_NAMES = SIGNS.filter(s => s.kind === 'board').map(s => [s.text, s.color]);
const BLADE_NAMES = SIGNS.filter(s => s.kind === 'blade').map(s => [s.text, s.color]);

const BOARD = { cw: 256, ch: 64, cols: 4, rows: 16 };   // atlas 1024 x 1024
const BLADE = { cw: 64, ch: 256, cols: 16, rows: 4 };    // atlas 1024 x 1024
const SHOT = new URLSearchParams(location.search).get('shot') === 'signs';

function neonRect(g, x, y, w, h, col) {
  g.fillStyle = '#0b0714'; g.fillRect(x, y, w, h);
  g.strokeStyle = col; g.lineWidth = 4; g.shadowColor = col; g.shadowBlur = 10; g.strokeRect(x + 5, y + 5, w - 10, h - 10); g.shadowBlur = 0;
}
function glowText(g, s, cx, cy, size, col, maxW) {
  g.font = `bold ${size}px "Arial Black", Arial, sans-serif`;
  const w = g.measureText(s).width; if (w > maxW) { size = Math.floor(size * maxW / w); g.font = `bold ${size}px "Arial Black", Arial, sans-serif`; }
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.shadowColor = col; g.shadowBlur = 16; g.fillStyle = col; g.fillText(s, cx, cy);
  g.shadowBlur = 0; g.fillStyle = '#ffffff'; g.globalAlpha = 0.9; g.fillText(s, cx, cy); g.globalAlpha = 1;
}

function atlas(kind, list) {
  const c = document.createElement('canvas'); c.width = c.height = 1024; const g = c.getContext('2d');
  g.fillStyle = '#000'; g.fillRect(0, 0, 1024, 1024);
  list.forEach(([text, colName], i) => {
    const col = NEON[colName], x = (i % kind.cols) * kind.cw, y = Math.floor(i / kind.cols) * kind.ch;
    neonRect(g, x, y, kind.cw, kind.ch, col);
    if (kind === BOARD) glowText(g, text, x + kind.cw / 2, y + kind.ch / 2 + 2, 36, col, kind.cw - 24);
    else { const n = text.length, step = Math.min(38, (kind.ch - 24) / n); text.split('').forEach((ch, k) => glowText(g, ch, x + kind.cw / 2, y + 14 + step * (k + 0.5), Math.min(34, step * 0.95), col, kind.cw - 14)); }
  });
  g.fillStyle = 'rgb(74,76,82)'; g.fillRect((kind.cols - 1) * kind.cw + 2, (kind.rows - 1) * kind.ch + 2, kind.cw - 4, kind.ch - 4);   // look2c: the last cell is painted dark steel: body, frame and brackets of every sign sample it
  const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 4; return t;
}

// look2c: by day a neon sign is a dull glass tube, not a lit panel (daytime floor 0.12, was 0.6)
function signMaterial(tex) {
  const m = new T.MeshStandardMaterial({ color: 0xffffff, map: tex, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0, roughness: 0.6, metalness: 0 });
  registerLight(m, 3.2);
  onTick(st => { m.emissiveIntensity = Math.max(st.lights < 0.4 ? 0.12 : 0, m.emissiveIntensity); m.color.copy(st.facadeColor).multiplyScalar(2.0); });
  return m;
}

const UP = [0, 1, 0];
function haloMaterial() {   // radial soft glow, tinted by vertex colour, additive, strength follows the lights (and rain: wet walls throw the glow further)
  const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d'), gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,0.9)'); gr.addColorStop(0.4, 'rgba(255,255,255,0.35)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  const t = new T.CanvasTexture(c), m = new T.MeshBasicMaterial({ map: t, vertexColors: true, transparent: true, blending: T.AdditiveBlending, depthWrite: false, opacity: 0, fog: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  onTick(st => { m.opacity = 0.85 * st.lights; });
  return m;
}
const GLOWCOL = [[0.24, 0.94, 1.0], [1.0, 0.2, 0.8], [1.0, 0.69, 0.18], [0.3, 1.0, 0.48]];
let glowGy = 0, glowN = 0, airN = 0;
// look2c SIGNS WITH DEPTH. A sign is a box with a lit face, a frame and brackets, not a sticker (about 38 triangles):
//   MATERIALS: lit face = the emissive neon atlas cell (plastic / acrylic panel lit from inside); body + frame + brackets = dark painted sheet steel (the black atlas cell: lit by sun and lamps, never self-lit);
//   LIGHT: the face glows by night (emissive, ramps with lightsOn()); a soft additive HALO on the wall behind it is the glow falling on the wall (neon colour, 1.6 x the sign);
//   CAMERA: street level, 6-30 m away, lens 50-70 deg: frame 9 cm proud of the face and 28 cm body depth read as a shadowed edge from the chase camera.
const NAMECOL = { cyan: 0, magenta: 1, amber: 2, green: 3 };
let curHalo = null;
const DARK = (kind) => { const u = cellUV(kind, kind.cols * kind.rows - 1), x = (u[0] + u[2]) / 2, y = (u[1] + u[3]) / 2; return [[x, y], [x, y], [x, y], [x, y]]; };
function face(b, c, n, w, h, r, colName, kind, blade) {
  if (glowGy !== null && (glowN++ >= 0)) addGlow(c[0], glowGy, c[2], c[1] - glowGy, Math.min(w, 4) * 0.45, GLOWCOL[glowN % 4], 0.75); // wet-road streak
  addAirSign(c[0] + n[0] * 0.3, c[1], c[2] + n[2] * 0.3, GLOWCOL[(airN++) % 4], Math.min(w, h, 5)); // glow sprite (air.js)
  const dx = -n[0], dy = -n[1], dz = -n[2];
  const rgt = [dy * UP[2] - dz * UP[1], dz * UP[0] - dx * UP[2], dx * UP[1] - dy * UP[0]];
  const l = Math.hypot(rgt[0], rgt[1], rgt[2]) || 1; rgt[0] /= l; rgt[1] /= l; rgt[2] /= l;
  const hw = w / 2, hh = h / 2, D = blade ? 0.2 : 0.28, FR = 0.09;
  const dark = DARK(kind || BOARD);
  const uvF = [[r[0], r[1]], [r[2], r[1]], [r[2], r[3]], [r[0], r[3]]];
  // axis-aligned-to-the-sign box: centre q, half sizes (a along rgt, bb up, d along n); faces: 'f' front (+n, lit uv), 'k' back (-n, lit uv if blade), 't','u','l','r' sides (dark)
  const BX = (q, a, bb, d, faces, uvFront, uvBack) => {
    const C = (sx, sy, sz) => [q[0] + rgt[0] * a * sx + n[0] * d * sz, q[1] + bb * sy, q[2] + rgt[2] * a * sx + n[2] * d * sz];
    if (faces.includes('f')) b.quad(C(-1, -1, 1), C(1, -1, 1), C(1, 1, 1), C(-1, 1, 1), uvFront || dark, n);
    if (faces.includes('k')) b.quad(C(1, -1, -1), C(-1, -1, -1), C(-1, 1, -1), C(1, 1, -1), uvBack || dark, [-n[0], 0, -n[2]]);
    if (faces.includes('t')) b.quad(C(-1, 1, 1), C(1, 1, 1), C(1, 1, -1), C(-1, 1, -1), dark, [0, 1, 0]);
    if (faces.includes('u')) b.quad(C(-1, -1, -1), C(1, -1, -1), C(1, -1, 1), C(-1, -1, 1), dark, [0, -1, 0]);
    if (faces.includes('l')) b.quad(C(-1, -1, -1), C(-1, -1, 1), C(-1, 1, 1), C(-1, 1, -1), dark, [-rgt[0], 0, -rgt[2]]);
    if (faces.includes('r')) b.quad(C(1, -1, 1), C(1, -1, -1), C(1, 1, -1), C(1, 1, 1), dark, [rgt[0], 0, rgt[2]]);
  };
  const front = [c[0] + n[0] * 0.06, c[1], c[2] + n[2] * 0.06];   // face plane = 6 cm in front of where the old flat quad stood
  if (blade) {
    BX(c, hw, hh, D / 2, 'fktulr', uvF, uvF);   // blade: lit on both faces
  } else {
    BX([front[0] - n[0] * D / 2, c[1], front[2] - n[2] * D / 2], hw, hh, D / 2, 'ftulr', uvF);   // lit face + 4 sides of the body
    // frame: four bars standing FR proud of the face
    const fq = (sx, sy) => [front[0] + rgt[0] * sx + n[0] * FR / 2, c[1] + sy, front[2] + rgt[2] * sx + n[2] * FR / 2];
    const bar = (cx, cy, a, bb, f) => BX(fq(cx, cy), a, bb, FR / 2, f);
    bar(0, hh + FR / 2, hw + FR, FR / 2, 'ft');         // top
    bar(0, -hh - FR / 2, hw + FR, FR / 2, 'fu');        // bottom
    bar(-hw - FR / 2, 0, FR / 2, hh, 'fl'); bar(hw + FR / 2, 0, FR / 2, hh, 'fr');
    // brackets: two rods from the wall to the top edge
    for (const sx of [-0.28, 0.28]) { const bq = [c[0] + rgt[0] * hw * sx * 2 - n[0] * 0.02, c[1] + hh + 0.12, c[2] + rgt[2] * hw * sx * 2 - n[2] * 0.02]; BX(bq, 0.025, 0.07, 0.17, 'tl'); }
  }
  // halo on the wall behind the sign (additive; the glow falling on the wall)
  if (curHalo && !blade && !location.search.includes('nohalo')) {
    const g = GLOWCOL[NAMECOL[colName] ?? 0], wall = [c[0] - n[0] * 0.2, c[1], c[2] - n[2] * 0.2], hx = Math.min(hw * 1.9, hw + 0.7), hy = Math.min(hh * 2.6, hh + 0.9);   // capped: a halo never hangs far past the sign (road_clear measures any geometry over the carriageway)
    const Pw = (sx, sy) => [wall[0] + rgt[0] * hx * sx, wall[1] + hy * sy, wall[2] + rgt[2] * hx * sx];
    curHalo.quad(Pw(-1, -1), Pw(1, -1), Pw(1, 1), Pw(-1, 1), [[0, 0], [1, 0], [1, 1], [0, 1]], n, [g, g, g, g]);
  }
}
function cellUV(kind, i) {
  const col = i % kind.cols, row = Math.floor(i / kind.cols);
  return [col / kind.cols, 1 - (row + 1) / kind.rows, (col + 1) / kind.cols, 1 - row / kind.rows];
}

function nearestRoadDir(x, y) {
  let best = 99, dir = [0, 0, 1];
  for (const r of D.R) {
    if (/footway|path|steps|pedestrian/.test(r.t)) continue;
    for (let i = 0; i < r.p.length - 1; i++) {
      const a = r.p[i], b = r.p[i + 1];
      const dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy || 1;
      let t = ((x - a[0]) * dx + (y - a[1]) * dy) / L2; t = t < 0 ? 0 : t > 1 ? 1 : t;
      const d = Math.hypot(x - (a[0] + dx * t), y - (a[1] + dy * t));
      if (d < best) { best = d; const L = Math.sqrt(L2); dir = [dx / L, 0, -dy / L]; }
    }
  }
  return dir;
}

export function addSigns(scene, sites) {
  const texB = atlas(BOARD, BOARD_NAMES), texV = atlas(BLADE, BLADE_NAMES);
  const mats = { b: signMaterial(texB), bf: signMaterial(texB), v: signMaterial(texV), vf: signMaterial(texV), h: haloMaterial() };
  const KINDS = ['b', 'bf', 'v', 'vf', 'h'], tileBk = new Map(), bkFor = key => { let t = tileBk.get(key); if (!t) { t = {}; for (const k of KINDS) t[k] = new Bucket(); tileBk.set(key, t); } return t; };
  let bk = null;   // the buckets of the building being planned (its tile's)
  let nBoards = 0, nBlades = 0;
  const placedSites = []; // for screenshot camera selection
  let heroEdge = null; // edge that got the 3-board hero row

  for (const s of sites) {
    const rng = s.rng; glowGy = s.gy; bk = bkFor(s.tile); curHalo = bk.h;
    let cand = s.sites.filter(e => e.L >= 5 && roadDist((e.ax + e.bx) / 2 + e.nx * 7, (e.ay + e.by) / 2 - e.nz * 7) < 14);
    if (!cand.length) continue;
    cand = cand.map(e => {
      const mx = (e.ax + e.bx) / 2, my = (e.ay + e.by) / 2;
      const rd = nearestRoadDir(mx, my);
      const faceOn = Math.abs(e.nx * rd[0] + e.nz * rd[2]);
      return { e, score: faceOn * 2 + e.L / 30 };
    }).sort((a, b) => b.score - a.score).map(o => o.e);

    let siteCount = 0;
    // lit facades smear down the wet road too: one broad, dim streak per road-facing wall
    for (let k = 0; k < Math.min(2, cand.length); k++) {
      const e = cand[k], c = GLOWCOL[Math.floor(rng() * 4)], warm = rng() < 0.55 ? [1.0, 0.72, 0.4] : c;
      addGlow((e.ax + e.bx) / 2 + e.nx * 0.3, s.gy, -(e.ay + e.by) / 2 + e.nz * 0.3, Math.min(s.h * 0.65, 22), Math.min(e.L, 14) * 0.3, warm, 0.4);
    }
    const placedEdges = [];
    for (let idx = 0; idx < Math.min(3, cand.length); idx++) {
      const e = cand[idx];
      const mx = (e.ax + e.bx) / 2, my = (e.ay + e.by) / 2;
      const n = [e.nx, 0, e.nz];
      const tx = (e.bx - e.ax) / e.L, ty = (e.by - e.ay) / e.L;
      let edgeUsed = false;
      if (rng() < 0.85 - idx * 0.18) {
        if (SHOT && idx === 0) {
          // screenshot hero row: 3 horizontal boards side by side, all readable
          const slots = 3;
          const w = Math.min((e.L - 2) / slots, 7.2);
          const h = Math.min(w / 2.0, 2.6);
          const y = Math.min(s.gy + 5.2 + h / 2, s.gy + Math.min(s.h, 13) - h / 2 - 0.3);
          for (let slot = 0; slot < slots; slot++) {
            const i = Math.floor(rng() * BOARD_NAMES.length);
            const off = (slot - (slots - 1) / 2) * (w + 0.5);
            face(bk['b'], [mx + tx * off + n[0] * 0.24, y, -(my + ty * off) + n[2] * 0.24], n, w, h, cellUV(BOARD, i), BOARD_NAMES[i][1], BOARD);
            nBoards++; siteCount++; edgeUsed = true;
          }
          if (SHOT && !heroEdge) heroEdge = { s, e };
        } else {
          const i = Math.floor(rng() * BOARD_NAMES.length);
          const shape = rng() < 0.35 ? 'wide' : 'standard';
          const w = Math.min(e.L - 1, shape === 'wide' ? 10.5 : 8.2);
          const h = shape === 'wide' ? w / 2.8 : w / 2.2;
          const k = rng() < 0.18 ? 'bf' : 'b';
          const off = (rng() - 0.5) * Math.max(0, e.L - w - 1);
          const y = Math.min(s.gy + 4.2 + h / 2 + rng() * 3.0, s.gy + Math.min(s.h, 14) - h / 2 - 0.3);
          face(bk[k], [mx + tx * off + n[0] * 0.24, y, -(my + ty * off) + n[2] * 0.24], n, w, h, cellUV(BOARD, i), BOARD_NAMES[i][1], BOARD);
          nBoards++; siteCount++; edgeUsed = true;
        }
      }
      if (s.h >= 7 && rng() < 0.7 - idx * 0.15) {
        const i = Math.floor(rng() * BLADE_NAMES.length);
        const shape = rng() < 0.3 ? 'slim' : 'standard';
        const h = shape === 'slim' ? (SHOT ? 11.0 : 7.5) : (SHOT ? 9.0 : 6.0), w = shape === 'slim' ? h / 3.5 : h / 2.6;
        const k = SHOT ? 'v' : (rng() < 0.18 ? 'vf' : 'v');
        const end = (SHOT && idx === 0) ? 0.5 : (rng() < 0.5 ? 0.12 : 0.88);
        const px = e.ax + (e.bx - e.ax) * end, py = e.ay + (e.by - e.ay) * end;
        const y = Math.min(s.gy + 4.2 + h / 2 + rng() * 3.0, s.gy + Math.min(s.h, 14) - h / 2 - 0.3);
        const c = [px + n[0] * 0.95, y, -py + n[2] * 0.95];
        const t = [tx, 0, -ty];
        face(bk[k], c, t, w * 1.0, h, cellUV(BLADE, i), BLADE_NAMES[i][1], BLADE, true);
        nBlades++; siteCount++; edgeUsed = true;
      }
      if (edgeUsed) placedEdges.push(e);
    }
    if (siteCount) placedSites.push({ s, cand: placedEdges });
  }
  // one mesh per sign kind, rebuilt from the tiles that are loaded: signs of a tile appear and go with it (a handful of quads, concatenated)
  const meshes = {}; let shown = null;
  function refresh() {
    const keys = shown ? shown() : new Set(tileBk.keys());
    for (const k of KINDS) {
      const m = new Bucket();
      for (const [key, t] of tileBk) if (keys.has(key)) { const b = t[k], o = m.n; for (const v of b.pos) m.pos.push(v); for (const v of b.nor) m.nor.push(v); for (const v of b.uv) m.uv.push(v); for (const v of b.col) m.col.push(v); for (const v of b.idx) m.idx.push(v + o); m.n += b.n; }
      if (!m.n) { if (meshes[k]) meshes[k].visible = false; continue; }
      const g = m.geometry();
      if (!meshes[k]) { meshes[k] = new T.Mesh(g, mats[k]); meshes[k].name = 'signs-' + k; meshes[k].frustumCulled = false; scene.add(meshes[k]); if (k !== 'h') markShadows(meshes[k]); else meshes[k].userData.noReflect = true; }
      else { meshes[k].geometry.dispose(); meshes[k].geometry = g; meshes[k].visible = true; }
    }
  }
  const api = { refresh, attach: fn => { shown = fn; refresh(); } };
  refresh();

  // optional screenshot camera: frame the hero wall straight-on so several signs read at once
  if (SHOT && placedSites.length) {
    // prefer the edge that received the 3-board hero row; fall back to longest road-facing edge
    let pick = heroEdge;
    if (!pick) {
      let best = null;
      for (const { s, cand } of placedSites) {
        for (const e of cand) {
          const mx = (e.ax + e.bx) / 2, my = (e.ay + e.by) / 2;
          const rd = nearestRoadDir(mx, my);
          const faceOn = Math.abs(e.nx * rd[0] + e.nz * rd[2]);
          const score = e.L * faceOn;
          if (!best || score > best.score) best = { s, e, score };
        }
      }
      pick = best;
    }
    const { s, e } = pick;
    const mx = (e.ax + e.bx) / 2, my = (e.ay + e.by) / 2;
    const y = Math.min(s.gy + 6, s.gy + s.h - 1);
    const target = new T.Vector3(mx, y, -my);
    const dist = Math.max(18, e.L * 1.2);
    const pos = target.clone().add(new T.Vector3(e.nx * dist, 2.8, e.nz * dist));
    window.__signCam = { pos, target };
  }

  let f = 0;
  onTick(() => {
    f++;
    const a = ((f >> 2) * 2654435761 >>> 0) % 11 === 0 ? 0.1 : 1;
    const b = ((f >> 3) * 40503 >>> 0) % 13 < 2 ? 0.25 : 1;
    mats.bf.emissiveIntensity *= a; mats.vf.emissiveIntensity *= b;
  });
  console.log(`[signs] boards ${nBoards}, blades ${nBlades}`);
  return api;
}

/** one neon board mesh for a named sign from data/signs.js (garage fronts): returns a THREE.Mesh, w x h metres, facing +z */
export function makeSignBoard(text, colName, w, h) {
  const c = document.createElement('canvas'); c.width = 1024; c.height = Math.round(1024 * h / w); const g = c.getContext('2d'), col = NEON[colName] || NEON.cyan;
  g.scale(4, 4 * (c.height / 1024) / (h / w)); // draw in a 256 x (256*h/w) design space
  const dw = 256, dh = 256 * h / w; neonRect(g, 0, 0, dw, dh, col); glowText(g, text, dw / 2, dh / 2 + 2, Math.min(40, dh * 0.5), col, dw - 28);
  const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 4;
  const m = new T.Mesh(new T.PlaneGeometry(w, h), signMaterial(t)); m.name = 'garage-sign'; m.userData.noShadow = true; return m;
}
