// Building faces built by rule (card bs1). Method: a small set of building TYPES (data/building-styles.js), each a rule set;
// every building picks one from footprint, height and its OSM tag with a seed from its id, so it is the same every visit.
// Far = ONE flat face per wall band, textured from a generated atlas (colour atlas + mask atlas, built once on a canvas; no downloads).
// Near (camera under ~110 m) = real depth on top of it: floor ledges, projecting balconies with railings, AC units, canopies, fins.
// All facade parts of every type go into ONE mesh per 128 m map chunk with ONE shared material (one draw call per chunk).
//
// BGC is clean (Rod 28 Dec 22:10): no overhead wires, no tangle, light weathering; walls are well-kept pastel / white / glass.
//
// MATERIALS (what each surface is, and its roughness / metalness; the mask atlas channel G decides, see the shader below):
//   painted render      cement render, sun-faded pastel, faint rain streaks under ledges and sills   rough 0.9  metal 0
//   painted concrete    pale grey, board-marked, light staining                                      rough 0.9  metal 0
//   galvanised tin      corrugated roller shutters and canopies                                      rough 0.5  metal 0.35
//   tinted glass        curtain wall panes mirroring the sky (scene.environment)                     rough 0.16 metal 0
//   anodised aluminium  mullions, louvre frames, window grilles                                      rough 0.5  metal 0.35
// LIGHT: day = the scene sun / hemisphere (warm white from the south-west, blue-grey fill) times the day-cycle facade colour;
//   night = windows lit warm tungsten (1.0, 0.74, 0.42), some cool white, a few TV blue, chosen per window by hash (cell, building seed).
// CAMERA: judged from driver height (about 1.6 m, 58 deg phone lens, 25-120 m away) and 40 m up looking along a street.
import * as T from '../vendor/three.module.min.js';
import { STYLES, pickType } from '../data/building-styles.js';
import { mulberry32 } from './geom.js';
import { onTick, registerLight } from './daycycle.js';
import { camera } from './camera.js';

const TS = 256, COLS = 8, ROWS = 4;          // atlas: 8 x 4 tiles of 256 px
const CHUNK = 128, NEAR_R = 110, NEAR_TRIS = 9000;   // map chunk (m), near-detail radius (m), near triangles allowed per chunk
const TILES = ['plain', 'paint', 'ac', 'tin', 'awning', 'glassRail', 'tank', 'shopShutter', 'shopGlass', 'shopTin', 'shopUpA', 'shopUpB',
  'walkGroundA', 'walkGroundB', 'walkUpA', 'walkUpB', 'walkUpC', 'towerLobbyA', 'towerLobbyB', 'towerPod', 'towerCurtainA', 'towerCurtainB',
  'towerCurtainC', 'towerCrown', 'condoGround', 'condoUpA', 'condoUpB', 'condoUpC', 'parapet', 'alu'];
const TI = {}; TILES.forEach((n, i) => TI[n] = i);

// mask colours: R = paint that takes the building colour, G = gloss (1 glass, 0.5 metal), B = window pane that can light up
const WALL = '#ff0000', GLASS = '#00ff00', PANE = '#00ffff', METAL = '#008000', NONE = '#000000';

// ------------------------------------------------------------------ atlas
function drawAtlas() {
  const W = COLS * TS, H = ROWS * TS, mk = () => { const c = document.createElement('canvas'); c.width = W; c.height = H; return c; };
  const cc = mk(), mc = mk(), g = cc.getContext('2d'), m = mc.getContext('2d');
  m.fillStyle = '#000'; m.fillRect(0, 0, W, H);
  const rnd = mulberry32(0xFAC4DE);
  TILES.forEach((name, i) => {
    const ox = (i % COLS) * TS, oy = Math.floor(i / COLS) * TS;
    const P = {
      rnd,
      R: (x, y, w, h, c, k) => { g.fillStyle = c; g.fillRect(ox + x, oy + y, w, h); m.fillStyle = k || NONE; m.fillRect(ox + x, oy + y, w, h); },
      S: (x, y, w, h, c, a) => { g.globalAlpha = a; g.fillStyle = c; g.fillRect(ox + x, oy + y, w, h); g.globalAlpha = 1; },   // shade only (mask untouched)
      V: (x, y, w, h, c0, c1, k) => { const gr = g.createLinearGradient(0, oy + y, 0, oy + y + h); gr.addColorStop(0, c0); gr.addColorStop(1, c1); g.fillStyle = gr; g.fillRect(ox + x, oy + y, w, h); m.fillStyle = k || NONE; m.fillRect(ox + x, oy + y, w, h); },
      streak: (x, y, w, len, a) => { const gr = g.createLinearGradient(0, oy + y, 0, oy + y + len); gr.addColorStop(0, `rgba(60,56,50,${a})`); gr.addColorStop(1, 'rgba(60,56,50,0)'); g.fillStyle = gr; g.fillRect(ox + x, oy + y, w, len); },
      line: (x0, y0, x1, y1, c, w, k) => { g.strokeStyle = c; g.lineWidth = w; g.beginPath(); g.moveTo(ox + x0, oy + y0); g.lineTo(ox + x1, oy + y1); g.stroke(); m.strokeStyle = k || NONE; m.lineWidth = w; m.beginPath(); m.moveTo(ox + x0, oy + y0); m.lineTo(ox + x1, oy + y1); m.stroke(); },
    };
    (DRAW[name] || DRAW.plain)(P);
  });
  // grain on painted pixels: coarse blotches + fine speckle (render and concrete are never flat)
  const im = g.getImageData(0, 0, W, H), mm = m.getImageData(0, 0, W, H), d = im.data, k = mm.data, r2 = mulberry32(77);
  const blot = new Float32Array(64 * 32); for (let i = 0; i < blot.length; i++) blot[i] = r2() - 0.5;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const p = (y * W + x) * 4; if (k[p] < 128) continue;
    const bx = x / 32, by = y / 32, ix = bx | 0, iy = by | 0, fx = bx - ix, fy = by - iy, at = (a, b) => blot[((b % 32) * 64) + (a % 64)];
    const bl = (at(ix, iy) * (1 - fx) + at(ix + 1, iy) * fx) * (1 - fy) + (at(ix, iy + 1) * (1 - fx) + at(ix + 1, iy + 1) * fx) * fy;
    const n = bl * 22 + (r2() - 0.5) * 14;
    d[p] = Math.max(0, Math.min(255, d[p] + n)); d[p + 1] = Math.max(0, Math.min(255, d[p + 1] + n)); d[p + 2] = Math.max(0, Math.min(255, d[p + 2] + n));
  }
  g.putImageData(im, 0, 0);
  const tex = (c, srgb) => { const t = new T.CanvasTexture(c); t.colorSpace = srgb ? T.SRGBColorSpace : T.NoColorSpace; t.anisotropy = 8; t.generateMipmaps = true; t.minFilter = T.LinearMipmapLinearFilter; t.magFilter = T.LinearFilter; t.wrapS = t.wrapT = T.ClampToEdgeWrapping; return t; };
  return { map: tex(cc, true), mask: tex(mc, false) };
}

// ---- tile drawings. Cells are 128 px; the 2 x 2 "macro tile" has 4 different cells so a wall never repeats bay by bay.
const wall = (P, x, y, w, h, c = '#ece8e0') => P.R(x, y, w, h, c, WALL);
const cells = (P, fn) => { for (let cy = 0; cy < 2; cy++) for (let cx = 0; cx < 2; cx++) fn(cx * 128, cy * 128, (cx + cy * 2) / 4 + P.rnd() * 0.2, cx + cy * 2); };
const pa = (P, x, y, w, h) => { for (let yy = y; yy < y + h - 1; yy += 7) P.R(x, yy, w, 5, '#8fb0b8', PANE); };

const DRAW = {
  plain: P => { wall(P, 0, 0, 256, 256); },
  paint: P => { wall(P, 0, 0, 256, 256, '#f2eee6'); },
  alu: P => { P.R(0, 0, 256, 256, '#9aa3a8', METAL); },
  ac: P => {   // split air-con outdoor unit: off-white casing, fan grille, vents
    P.R(0, 0, 256, 256, '#d9dcd8', NONE); P.R(0, 0, 256, 20, '#bfc3c0'); P.R(40, 40, 176, 176, '#aeb2b0');
    for (let r = 60; r < 200; r += 18) P.R(50, r, 156, 6, '#6e7274'); P.S(0, 220, 256, 36, '#000', 0.2);
  },
  tin: P => {   // galvanised corrugated tin
    P.R(0, 0, 256, 256, '#a9afb2', METAL); for (let x = 0; x < 256; x += 16) { P.S(x, 0, 6, 256, '#fff', 0.25); P.S(x + 10, 0, 6, 256, '#000', 0.22); }
    P.S(0, 0, 256, 256, '#7a5a40', 0.05);
  },
  awning: P => { for (let i = 0; i < 4; i++) { P.R(i * 64, 0, 32, 256, '#ffffff', WALL); P.R(i * 64 + 32, 0, 32, 256, '#f5f3ee', NONE); } },
  glassRail: P => { P.R(0, 0, 256, 256, '#7fa0ad', GLASS); P.V(0, 0, 256, 256, 'rgba(255,255,255,0.35)', 'rgba(20,40,60,0.2)', GLASS); P.R(0, 0, 256, 14, '#6b7478', METAL); },
  tank: P => { P.R(0, 0, 256, 256, '#3d6fb0', NONE); for (let y = 30; y < 256; y += 70) P.S(0, y, 256, 8, '#000', 0.25); P.S(0, 0, 70, 256, '#fff', 0.15); },
  parapet: P => { wall(P, 0, 0, 256, 256, '#f0ece4'); P.S(0, 0, 256, 20, '#fff', 0.5); P.S(0, 200, 256, 56, '#000', 0.12); P.streak(20, 0, 8, 160, 0.1); P.streak(150, 0, 6, 120, 0.08); },

  // ---- a. shop row: ground floor (4.2 m x 2 bays) ----
  shopShutter: P => {   // roller shutter pulled down, sign band above, pilasters either side
    wall(P, 0, 0, 256, 256); P.R(12, 66, 232, 176, '#a2a9ac', METAL);
    for (let y = 70; y < 240; y += 8) { P.S(12, y, 232, 2.5, '#000', 0.3); P.S(12, y + 3, 232, 2, '#fff', 0.2); }
    P.R(12, 52, 232, 14, '#7b8083', METAL); P.S(0, 60, 256, 12, '#000', 0.25);
    P.R(20, 8, 216, 38, '#e8e0d0', WALL); for (let x = 30, w; x < 210; x += w + 10) { w = 14 + P.rnd() * 36; P.R(x, 18, w, 18, '#2a2a30'); }
    P.S(0, 238, 256, 18, '#000', 0.3);
  },
  shopGlass: P => {   // open glass shop front: shelves of goods behind, door in the middle
    wall(P, 0, 0, 256, 256); P.R(20, 8, 216, 38, '#e8e0d0', WALL); for (let x = 30, w; x < 210; x += w + 10) { w = 14 + P.rnd() * 36; P.R(x, 18, w, 18, '#1d3a6a'); }
    P.R(10, 58, 236, 188, '#2a2e34', PANE); P.R(14, 62, 104, 180, '#6b8aa0', PANE); P.R(138, 62, 104, 180, '#6b8aa0', PANE);
    for (let s = 0; s < 4; s++) { const y = 90 + s * 40; P.R(18, y, 96, 3, '#4a4036'); for (let x = 20; x < 108; x += 12) P.R(x, y - 14 - P.rnd() * 6, 9, 14 + P.rnd() * 4, ['#d94a3a', '#e8b83a', '#3aa6c8', '#f0f0e8'][(x / 12 | 0) % 4]); }
    P.R(124, 62, 10, 184, '#8a949c', METAL); P.R(8, 58, 4, 188, '#8a949c', METAL); P.R(244, 58, 4, 188, '#8a949c', METAL); P.V(14, 62, 104, 80, 'rgba(255,255,255,0.3)', 'rgba(255,255,255,0)', PANE);
    P.S(0, 240, 256, 16, '#000', 0.3);
  },
  shopTin: P => {   // open-air sari-sari store: tin band above, dark interior with shelves
    wall(P, 0, 0, 256, 256); P.R(0, 0, 256, 40, '#aeb4b6', METAL); for (let x = 0; x < 256; x += 12) P.S(x, 0, 5, 40, '#000', 0.25);
    P.R(20, 46, 216, 34, '#f2e6c8', WALL); for (let x = 30, w; x < 210; x += w + 8) { w = 12 + P.rnd() * 30; P.R(x, 54, w, 16, '#b3122a'); }
    P.R(14, 90, 228, 150, '#20201e', PANE); for (let s = 0; s < 3; s++) { const y = 125 + s * 38; P.R(20, y, 216, 3, '#6a5a44'); for (let x = 24; x < 228; x += 11) P.R(x, y - 16 - P.rnd() * 6, 8, 16 + P.rnd() * 6, ['#e03b3b', '#f0c030', '#38a0d0', '#7acb4a', '#f4f4f0'][(x / 11 | 0) % 5]); }
    P.R(14, 228, 228, 14, '#c4b8a0', WALL); P.S(0, 244, 256, 12, '#000', 0.3);
  },
  // ---- a. shop row: upper floors, louvre (jalousie) windows; AC units are real boxes near, a flat shape far ----
  shopUpA: P => cells(P, (x, y, k) => {
    wall(P, x, y, 128, 128); const wx = x + 22 + (k * 8 | 0), ww = 84 - (k * 10 | 0), wy = y + 24, wh = 74;
    P.R(wx - 4, wy - 4, ww + 8, wh + 8, '#f6f3ec', WALL); P.R(wx, wy, ww, wh, '#1c2024', NONE);
    for (let yy = wy + 3; yy < wy + wh - 4; yy += 7) P.R(wx + 3, yy, ww - 6, 4.6, '#8fb0b8', PANE);
    P.S(wx, wy, ww, 6, '#000', 0.5); P.S(wx, wy, 5, wh, '#000', 0.3);
    P.R(wx - 8, wy + wh + 3, ww + 16, 6, '#e4e0d6', WALL); P.S(wx - 6, wy + wh + 9, ww + 12, 12, '#000', 0.2); P.streak(wx + 4, wy + wh + 9, 5, 36, 0.1);
  }),
  shopUpB: P => cells(P, (x, y, k, i) => {
    wall(P, x, y, 128, 128, '#f1ede2'); const wx = x + 16, ww = 96, wy = y + 28, wh = 66;
    P.R(wx - 3, wy - 3, ww + 6, wh + 6, '#cfd3d4', METAL); P.R(wx, wy, ww / 2 - 1, wh, '#6f93a2', PANE); P.R(wx + ww / 2 + 1, wy, ww / 2 - 1, wh, '#6f93a2', PANE);
    if (i % 2) P.R(wx + 4, wy + 4, ww / 2 - 9, 26, '#e8e0cc', NONE);   // blind half drawn
    P.V(wx, wy, ww, wh, 'rgba(255,255,255,0.28)', 'rgba(255,255,255,0)', PANE); P.S(wx, wy, ww, 5, '#000', 0.4); P.R(wx - 6, wy + wh + 3, ww + 12, 5, '#fff', WALL); P.streak(wx + ww - 20, wy + wh + 8, 6, 30, 0.08);
  }),
  // ---- b. concrete walk-up (kept light in BGC) ----
  walkGroundA: P => { wall(P, 0, 0, 256, 256, '#dcd8cc'); P.R(14, 14, 100, 60, '#e8e4d8', WALL); P.R(124, 30, 120, 190, '#5a5e60', METAL);
    for (let y = 36; y < 216; y += 14) P.R(128, y, 112, 4, '#222'); P.R(24, 90, 84, 118, '#2a3036', PANE); P.R(30, 96, 72, 106, '#7a98a8', PANE); for (let x = 36; x < 100; x += 12) P.R(x, 96, 3, 106, '#222', METAL); P.S(0, 226, 256, 30, '#000', 0.25); },
  walkGroundB: P => { wall(P, 0, 0, 256, 256, '#d6d2c6'); P.R(10, 40, 156, 190, '#2a2e32', PANE); P.R(14, 44, 148, 182, '#7894a6', PANE); P.R(86, 44, 6, 182, '#8a949c', METAL); P.R(180, 60, 56, 170, '#4a5256', METAL); P.R(190, 84, 36, 86, '#b8c0c2', PANE); P.R(14, 8, 150, 26, '#e8e4d8', WALL); P.S(0, 232, 256, 24, '#000', 0.25); },
  walkUpA: P => cells(P, (x, y, k) => {
    wall(P, x, y, 128, 128, '#e0dcd0'); const wx = x + 20, wy = y + 22, ww = 88, wh = 74;
    P.R(wx - 8, wy - 8, ww + 16, wh + 16, '#d2cec2', WALL); P.R(wx, wy, ww, wh, '#16191c', NONE); P.R(wx + 8, wy + 8, ww - 16, wh - 16, '#6f8f9e', PANE);   // deep reveal
    for (let gx = wx + 8; gx < wx + ww - 8; gx += 11) P.R(gx, wy + 8, 2.5, wh - 16, '#1a1a1c', METAL); P.R(wx + 8, wy + wh / 2, ww - 16, 2.5, '#1a1a1c', METAL);   // window grille
    P.S(wx, wy, ww, 12, '#000', 0.5); P.S(wx, wy, 10, wh, '#000', 0.35); P.R(wx - 8, wy + wh + 8, ww + 16, 6, '#f2efe6', WALL); P.streak(wx + 2, wy + wh + 14, 7, 44, 0.12); P.streak(wx + ww - 12, wy + wh + 14, 5, 30, 0.08);
  }),
  walkUpB: P => cells(P, (x, y, k, i) => {   // balcony bay: slab + rail + a bit of washing
    wall(P, x, y, 128, 128, '#dcd8cc'); const wx = x + 24, wy = y + 14, ww = 80, wh = 66;
    P.R(wx, wy, ww, wh, '#16191c', NONE); P.R(wx + 6, wy + 6, ww - 12, wh - 12, '#6a8a98', PANE); P.S(wx, wy, ww, 10, '#000', 0.5);
    P.R(x + 6, y + 88, 116, 8, '#c9c5b8', WALL); for (let bx = x + 10; bx < x + 120; bx += 8) P.R(bx, y + 70, 2.5, 18, '#2a2a2c', METAL); P.R(x + 6, y + 68, 116, 3, '#2a2a2c', METAL);
    if (i % 2 === 0) for (let c = 0; c < 4; c++) P.R(x + 16 + c * 22, y + 58, 14, 22 + (c % 2) * 5, ['#e8e0d0', '#d94a6a', '#3a8cc8', '#f0c040'][c], NONE);
    P.S(x + 6, y + 96, 116, 14, '#000', 0.22); P.streak(x + 14, y + 98, 6, 28, 0.1);
  }),
  walkUpC: P => cells(P, (x, y, k) => {   // slide window pair with sun hood
    wall(P, x, y, 128, 128, '#cfcbbf'); const wx = x + 14, ww = 100, wy = y + 30, wh = 56;
    P.R(wx, wy - 12, ww, 8, '#bdb9ac', WALL); P.S(wx, wy - 4, ww, 10, '#000', 0.3); P.R(wx, wy, ww, wh, '#8d9ba2', METAL); P.R(wx + 4, wy + 4, ww / 2 - 6, wh - 8, '#6f8f9e', PANE); P.R(wx + ww / 2 + 2, wy + 4, ww / 2 - 6, wh - 8, '#6f8f9e', PANE);
    P.R(wx - 4, wy + wh, ww + 8, 6, '#e4e0d6', WALL); P.streak(wx, wy + wh + 6, 8, 40, 0.1);
  }),
  // ---- c. glass tower ----
  towerLobbyA: P => {   // double-height glazed lobby: 4 bays, transom, stone plinth
    P.V(0, 0, 256, 256, '#8fb0c4', '#4a6a80', PANE); for (let i = 0; i <= 4; i++) P.R(i * 64 - 3, 0, 6, 256, '#aeb7bc', METAL);
    P.R(0, 70, 256, 6, '#aeb7bc', METAL); P.R(0, 214, 256, 42, '#9a9a96', WALL); P.S(0, 70, 256, 26, '#000', 0.18); P.R(96, 100, 64, 114, '#1d2428', PANE); P.R(125, 100, 6, 114, '#aeb7bc', METAL); P.V(0, 0, 256, 100, 'rgba(255,255,255,0.35)', 'rgba(255,255,255,0)', PANE);
  },
  towerLobbyB: P => {   // stone-clad base with tall glazing slots
    P.R(0, 0, 256, 256, '#cdc6ba', WALL); for (let i = 0; i < 4; i++) { const x = i * 64 + 14; P.R(x, 20, 36, 200, '#18232c', PANE); P.V(x + 3, 23, 30, 194, '#7fa6bd', '#3c5a70', PANE); P.R(x + 16, 23, 3, 194, '#aeb7bc', METAL); }
    P.S(0, 0, 256, 14, '#000', 0.2); P.S(0, 226, 256, 30, '#000', 0.2);
  },
  towerPod: P => {   // podium: dark glass bands between stone fins
    P.V(0, 0, 256, 256, '#6e8a9c', '#2f4658', PANE); for (let i = 0; i <= 4; i++) P.R(i * 64 - 5, 0, 10, 256, '#d2cdc4', WALL); for (let y = 0; y < 256; y += 128) { P.R(0, y + 100, 256, 28, '#b8b4aa', WALL); P.S(0, y + 126, 256, 8, '#000', 0.3); }
  },
  towerCurtainA: P => curtain(P, '#7fb0cf', '#2f5a7a', '#25384a'),
  towerCurtainB: P => curtain(P, '#8cc2b4', '#2f6a5a', '#223f3a'),
  towerCurtainC: P => curtain(P, '#c8b49a', '#6f5a48', '#3a3028'),
  towerCrown: P => {   // plant-room louvre screen
    P.R(0, 0, 256, 256, '#cfd3d4', METAL); for (let x = 6; x < 256; x += 14) { P.R(x, 14, 8, 228, '#6c747a', METAL); P.S(x + 8, 14, 3, 228, '#000', 0.4); } P.R(0, 0, 256, 14, '#e8e8e4', WALL); P.R(0, 242, 256, 14, '#e8e8e4', WALL);
  },
  // ---- d. condo block ----
  condoGround: P => {   // podium car park: slatted screen, slab edges, shadowed deck behind; the lower half is the entrance lobby glass on a few tiles
    P.R(0, 0, 256, 256, '#1c1d1f', NONE); for (let f = 0; f < 2; f++) { const y = f * 128; wall(P, 0, y, 256, 16, '#e6e2d8'); for (let yy = y + 20; yy < y + 112; yy += 9) P.R(0, yy, 256, 5.5, '#c8c4ba', METAL); wall(P, 0, y + 112, 256, 16, '#dedad0'); P.R(40 + f * 70, y + 40, 60, 28, '#32373c'); for (let c = 0; c < 4; c++) P.R(c * 64 - 4, y + 16, 12, 96, '#d8d4c8', WALL); }
    P.S(0, 0, 256, 256, '#000', 0.05); P.S(0, 112, 256, 14, '#000', 0.25);
  },
  condoUpA: P => cells(P, (x, y, k, i) => {   // balcony bay, glass railing
    wall(P, x, y, 128, 128, '#f0ece2'); P.R(x + 14, y + 8, 100, 80, '#1c2328', PANE); P.V(x + 17, y + 11, 94, 74, '#86aabd', '#3d5f74', PANE); P.R(x + 62, y + 11, 4, 74, '#aeb7bc', METAL);
    P.R(x, y + 92, 128, 12, '#d9d5cb', WALL); P.S(x, y + 104, 128, 10, '#000', 0.3); P.R(x + 10, y + 66, 108, 26, '#8fb2c2', GLASS); P.R(x + 10, y + 64, 108, 3, '#6b7478', METAL);
    P.R(x, y, 8, 128, '#e4e0d6', WALL); P.S(x + 8, y, 6, 128, '#000', 0.14); P.streak(x + 30, y + 104, 6, 22, 0.07);
  }),
  condoUpB: P => cells(P, (x, y, k, i) => {   // balcony bay, steel bar railing, AC ledge on alternate
    wall(P, x, y, 128, 128, '#e6e1d3'); P.R(x + 12, y + 8, 104, 80, '#1c2328', PANE); P.V(x + 15, y + 11, 98, 74, '#7ca0b4', '#38586c', PANE);
    P.R(x, y + 92, 128, 12, '#cfcbbf', WALL); P.S(x, y + 104, 128, 10, '#000', 0.3); for (let bx = x + 8; bx < x + 122; bx += 7) P.R(bx, y + 68, 2.4, 24, '#2c3034', METAL); P.R(x + 6, y + 66, 116, 3, '#2c3034', METAL);
    if (i % 2) { P.R(x + 78, y + 108, 40, 18, '#b9bdbc', METAL); for (let l = 0; l < 4; l++) P.R(x + 80, y + 110 + l * 4, 36, 2, '#6a6e70'); }
    P.R(x + 120, y, 8, 128, '#d9d5c9', WALL);
  }),
  condoUpC: P => cells(P, (x, y, k, i) => {   // window bay with deep vertical fins
    wall(P, x, y, 128, 128, '#ebe6d9'); P.R(x + 24, y + 12, 80, 86, '#1c2328', PANE); P.V(x + 27, y + 15, 74, 80, '#88aec0', '#3f6176', PANE); P.R(x + 62, y + 15, 4, 80, '#aeb7bc', METAL);
    P.R(x, y, 18, 128, '#f4f1e8', WALL); P.S(x + 18, y, 8, 128, '#000', 0.3); P.R(x + 110, y, 18, 128, '#f4f1e8', WALL); P.S(x + 104, y, 6, 128, '#000', 0.2);
    P.R(x + 14, y + 100, 100, 7, '#d7d3c8', WALL); P.S(x + 14, y + 107, 100, 10, '#000', 0.22); P.streak(x + 30, y + 110, 6, 16, 0.06);
  }),
};
function curtain(P, sky, deep, spandrel) {   // glass curtain wall: 2 x 2 cells, each a pane over a dark spandrel band, aluminium mullions, a bright sky reflection band
  cells(P, (x, y, k, i) => {
    P.V(x, y, 128, 90, sky, deep, PANE); P.V(x, y + 90, 128, 38, spandrel, '#0f1820', GLASS);
    P.S(x, y + 10 + (i * 11) % 30, 128, 18, '#fff', 0.22); P.R(x, y, 5, 128, '#b4bcc0', METAL); P.R(x + 61, y, 3, 128, '#9aa3a8', METAL); P.R(x, y + 88, 128, 3, '#b4bcc0', METAL);
  });
}

// ------------------------------------------------------------------ material (one for the whole city)
let MAT = null;
function material() {
  if (MAT) return MAT;
  const { map, mask } = drawAtlas();
  const m = new T.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, metalness: 0, emissive: 0xffffff, emissiveIntensity: 0 });
  registerLight(m, 1.7);
  const NIGHT_FLOOR = [0.07, 0.065, 0.09], DAY_GAIN = 2.0;
  onTick(st => { m.color.copy(st.facadeColor).multiplyScalar(DAY_GAIN); m.color.r = Math.max(m.color.r, NIGHT_FLOOR[0]); m.color.g = Math.max(m.color.g, NIGHT_FLOOR[1]); m.color.b = Math.max(m.color.b, NIGHT_FLOOR[2]); });
  m.onBeforeCompile = sh => {
    sh.uniforms.facMap = { value: map }; sh.uniforms.facMask = { value: mask };
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 aFac; attribute vec3 aWall; varying vec4 vFac; varying vec3 vWall; varying vec2 vFU;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFac = aFac; vWall = aWall; vFU = uv;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
      uniform sampler2D facMap, facMask; varying vec4 vFac; varying vec3 vWall; varying vec2 vFU;
      float fh( vec2 p ) { p = fract( p * vec2( 123.34, 456.21 ) ); p += dot( p, p + 45.32 ); return fract( p.x * p.y ); }
      vec4 fM = vec4( 0.0 ), fTx = vec4( 1.0 );`)
      .replace('#include <map_fragment>', `{
        vec2 fg = vFU, ff = fract( fg ), ts = vec2( 1.0 / ${COLS}.0, 1.0 / ${ROWS}.0 ), ins = vec2( 1.5 / ${TS}.0 );
        vec2 ua = ( vFac.xy + ins + ff * ( 1.0 - 2.0 * ins ) ) * ts, dx = dFdx( fg ) * ( 1.0 - 2.0 * ins ) * ts, dy = dFdy( fg ) * ( 1.0 - 2.0 * ins ) * ts;
        vec4 fT = textureGrad( facMap, ua, dx, dy ); fTx = fT; fM = textureGrad( facMask, ua, dx, dy );
        vec3 tintC = mix( vec3( 1.0 ), vWall * 1.12, clamp( fM.r + fM.g * 0.6, 0.0, 1.0 ) );
        diffuseColor.rgb *= fT.rgb * tintC;
      }`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = mix( 0.9, 0.16, smoothstep( 0.6, 0.95, fM.g ) ); roughnessFactor = mix( roughnessFactor, 0.5, smoothstep( 0.2, 0.4, fM.g ) * ( 1.0 - smoothstep( 0.6, 0.8, fM.g ) ) );`)
      .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
        metalnessFactor = smoothstep( 0.2, 0.4, fM.g ) * ( 1.0 - smoothstep( 0.65, 0.85, fM.g ) ) * 0.35;`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        { vec2 cell = floor( vFU * 2.0 ) + vFac.z * 97.0;
          float lit = step( fh( cell ), vFac.w ) * fM.b;
          vec3 wc = mix( vec3( 1.0, 0.74, 0.42 ), vec3( 0.78, 0.9, 1.0 ), step( 0.78, fh( cell + 7.3 ) ) );
          wc = mix( wc, vec3( 0.5, 0.68, 1.0 ), step( 0.94, fh( cell + 3.1 ) ) );
          totalEmissiveRadiance *= wc * lit * ( 0.25 + dot( fTx.rgb, vec3( 1.1 ) ) ); }`);
  };
  MAT = m; return m;
}

// ------------------------------------------------------------------ geometry buffers
class FBuf {
  constructor() { this.pos = []; this.nor = []; this.uv = []; this.fac = []; this.wl = []; this.idx = []; this.n = 0; this.tris = 0; }
  // quad a0,b0,b1,a1 (world [x,y,z]); winding fixed so it faces along normal n
  quad(a0, b0, b1, a1, uv, n, tile, seed, lit, wc) {
    const ux = b0[0] - a0[0], uy = b0[1] - a0[1], uz = b0[2] - a0[2], vx = b1[0] - a0[0], vy = b1[1] - a0[1], vz = b1[2] - a0[2];
    const dot = (uy * vz - uz * vy) * n[0] + (uz * vx - ux * vz) * n[1] + (ux * vy - uy * vx) * n[2], base = this.n, ti = TI[tile], tx = ti % COLS, ty = ROWS - 1 - Math.floor(ti / COLS);
    [[a0, uv[0]], [b0, uv[1]], [b1, uv[2]], [a1, uv[3]]].forEach(([p, t]) => { this.pos.push(p[0], p[1], p[2]); this.nor.push(n[0], n[1], n[2]); this.uv.push(t[0], t[1]); this.fac.push(tx, ty, seed, lit); this.wl.push(wc[0], wc[1], wc[2]); });
    this.n += 4; this.tris += 2;
    if (dot >= 0) this.idx.push(base, base + 1, base + 2, base, base + 2, base + 3); else this.idx.push(base, base + 2, base + 1, base, base + 3, base + 2);
  }
  tri(a, b, c, n, tile, wc) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2], base = this.n, ti = TI[tile], tx = ti % COLS, ty = ROWS - 1 - Math.floor(ti / COLS);
    const dot = (uy * vz - uz * vy) * n[0] + (uz * vx - ux * vz) * n[1] + (ux * vy - uy * vx) * n[2];
    [a, b, c].forEach(p => { this.pos.push(p[0], p[1], p[2]); this.nor.push(n[0], n[1], n[2]); this.uv.push(0.5, 0.5); this.fac.push(tx, ty, 0, 0); this.wl.push(wc[0], wc[1], wc[2]); });
    this.n += 3; this.tris++; if (dot >= 0) this.idx.push(base, base + 1, base + 2); else this.idx.push(base, base + 2, base + 1);
  }
  geometry() {
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(this.pos, 3)); g.setAttribute('normal', new T.Float32BufferAttribute(this.nor, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('aFac', new T.Float32BufferAttribute(this.fac, 4)); g.setAttribute('aWall', new T.Float32BufferAttribute(this.wl, 3));
    g.setIndex(this.n > 65535 ? new T.Uint32BufferAttribute(this.idx, 1) : new T.Uint16BufferAttribute(this.idx, 1)); g.computeBoundingBox(); g.computeBoundingSphere(); return g;
  }
}
const lin = hex => { const c = new T.Color(hex); return [c.r, c.g, c.b]; };
const WHITE = [1, 1, 1];
const chunks = new Map();
function chunkAt(x, z) {
  const i = Math.floor(x / CHUNK), j = Math.floor(z / CHUNK), k = i * 100003 + j; let c = chunks.get(k);
  if (!c) chunks.set(k, c = { far: new FBuf(), near: new FBuf() }); return c;
}

// oriented box on a wall: centre of its back face bottom at (px,py,pz); u = along the wall, n = outward; w along, h up, d out
function obox(B, px, py, pz, ux, uz, nx, nz, w, h, d, tile, wc, uvs = 1) {
  const hw = w / 2, c = (a, b, e) => [px + ux * hw * a + nx * d * b, py + h * e, pz + uz * hw * a + nz * d * b], uv = [[0.5, 0.5], [0.5 + uvs * w * 0.02, 0.5], [0.5 + uvs * w * 0.02, 0.5], [0.5, 0.5]];
  const q = (a, b, cc, e, n) => B.quad(a, b, cc, e, tile === 'awning' ? [[0.1, 0.5], [0.1 + w / 2.0, 0.5], [0.1 + w / 2.0, 0.5], [0.1, 0.5]] : uv, n, tile, 0, 0, wc);
  q(c(-1, 1, 0), c(1, 1, 0), c(1, 1, 1), c(-1, 1, 1), [nx, 0, nz]);
  q(c(-1, 0, 1), c(1, 0, 1), c(1, 1, 1), c(-1, 1, 1), [0, 1, 0]);
  q(c(-1, 0, 0), c(1, 0, 0), c(1, 1, 0), c(-1, 1, 0), [0, -1, 0]);
  q(c(-1, 0, 0), c(-1, 1, 0), c(-1, 1, 1), c(-1, 0, 1), [-ux, 0, -uz]);
  q(c(1, 0, 0), c(1, 1, 0), c(1, 1, 1), c(1, 0, 1), [ux, 0, uz]);
}
// octagonal prism (round water tank)
function tank(B, x, y, z, r, h, wc) {
  const N = 8, p = i => [x + Math.cos(i / N * 6.2832) * r, z + Math.sin(i / N * 6.2832) * r];
  for (let i = 0; i < N; i++) {
    const a = p(i), b = p(i + 1), mx = (a[0] + b[0]) / 2 - x, mz = (a[1] + b[1]) / 2 - z, l = Math.hypot(mx, mz) || 1;
    B.quad([a[0], y, a[1]], [b[0], y, b[1]], [b[0], y + h, b[1]], [a[0], y + h, a[1]], [[0.5, 0.2], [0.5, 0.2], [0.5, 0.8], [0.5, 0.8]], [mx / l, 0, mz / l], 'tank', 0, 0, wc);
    B.tri([x, y + h, z], [a[0], y + h, a[1]], [b[0], y + h, b[1]], [0, 1, 0], 'tank', wc);
  }
}

// ------------------------------------------------------------------ one building
const hashI = (a, b) => { let h = Math.imul(a ^ 0x9E3779B9, 2654435761) ^ Math.imul(b + 0x7F4A7C15, 1597334677); h ^= h >>> 15; h = Math.imul(h, 2246822519); h ^= h >>> 13; return (h >>> 0) / 4294967296; };
export const facadeStats = { types: { shop: 0, walkup: 0, tower: 0, condo: 0 } };
export function polyArea(poly) { let a = 0; for (let k = 0; k < poly.length; k++) { const p = poly[k], q = poly[(k + 1) % poly.length]; a += p[0] * q[1] - q[0] * p[1]; } return Math.abs(a) / 2; }

/** Build every wall of one building. poly: CCW map-metre footprint; h: total height; kit: streetkit plan (edges the kit builds are skipped).
 *  Returns { sites (sign sites on the ground band), pod (ground band height), type, setback: {y1, topPoly} | null, topY } */
export function addFacade({ id, poly, gy, h, kit, tag, cx, cy }) {
  const rng = mulberry32(Math.imul(id | 0 || 1, 2654435761) ^ 0xB5C1);
  const type = pickType(tag, h, polyArea(poly), rng()), S = STYLES[type]; facadeStats.types[type]++;
  const chunk = chunkAt(cx, -cy), F = chunk.far, NB = chunk.near, seed = rng(), wallC = lin(S.walls[Math.floor(rng() * S.walls.length)]);
  const gTile = S.ground[Math.floor(rng() * S.ground.length)], uTile = S.upper[Math.floor(rng() * S.upper.length)];
  const awnC = lin([0xc0122a, 0x0d5f8c, 0x0c7a4a, 0xd9541a, 0x6a1fc2, 0xe8a317, 0xb0306e][Math.floor(rng() * 7)]);
  const tower = type === 'tower', condo = type === 'condo';
  const gH = Math.min(S.groundH, h), pod = h >= gH + 2 ? gH : h;
  const kitTop = kit ? kit.kitTop : 0;
  const sites = [], litGround = S.litGround || 0.7, litUp = S.litUpper;
  const setback = tower && h >= 60 ? { y1: h * 0.75 } : null;
  const yWallTop = setback ? setback.y1 : h;
  const n = poly.length;

  const edgeBand = (A, B, ya, yb, tile, bayW, tileBays, floorH, tileFloors, lit, e) => {
    const L = Math.hypot(B[0] - A[0], B[1] - A[1]); if (L < 0.2 || yb - ya < 0.1) return;
    const dx = B[0] - A[0], dy = B[1] - A[1], nx = dy / L, nz = dx / L, nb = Math.max(1, Math.round(L / bayW)), fl = floorH ? Math.max(1, Math.round((yb - ya) / floorH)) : 1;
    const u1 = nb / tileBays - 1e-4, v1 = floorH ? fl / tileFloors - 1e-4 : 0.9999;
    const t = L < 1.5 ? 'plain' : tile, uu = L < 1.5 ? [0.5, 0.5, 0.5, 0.5] : [0, u1, u1, 0], vv = L < 1.5 ? [0.5, 0.5, 0.5, 0.5] : [0, 0, v1, v1];
    F.quad([A[0], gy + ya, -A[1]], [B[0], gy + ya, -B[1]], [B[0], gy + yb, -B[1]], [A[0], gy + yb, -A[1]], [[uu[0], vv[0]], [uu[1], vv[1]], [uu[2], vv[2]], [uu[3], vv[3]]], [nx, 0, nz], t, (seed + e * 0.137) % 1, lit, wallC);
  };
  // ---- the walls: ground band, (podium), upper floors, crown / parapet ----
  const upperFrom = Math.max(pod, tower ? 0 : 0);
  for (let e = 0; e < n; e++) {
    const A = poly[e], B = poly[(e + 1) % n], L = Math.hypot(B[0] - A[0], B[1] - A[1]); if (L < 0.2) continue;
    let y0 = -0.4, kitEdge = false;
    if (kit && kit.edges.has(e)) { if (!kit.tower) continue; kitEdge = true; y0 = Math.max(y0, kit.kitTop); }
    const dx = B[0] - A[0], dy = B[1] - A[1], nx = dy / L, nz = dx / L;
    if (!kitEdge) {
      sites.push({ ax: A[0], ay: A[1], bx: B[0], by: B[1], L, nx, nz });
      edgeBand(A, B, y0, pod, gTile, S.bay * S.groundBays, S.groundBays, 0, 1, litGround, e);
    }
    if (h > pod) {
      let ya = Math.max(pod, y0);
      if (tower && !kitEdge && h > pod + S.podiumH + 6) { edgeBand(A, B, ya, ya + S.podiumH, S.podium, S.bay * S.tileBays, S.tileBays, S.podiumH, 1, litUp * 0.8, e); ya += S.podiumH; }
      if (condo && !kitEdge && h > pod + S.podiumFloors * S.floorH + 8) { edgeBand(A, B, ya, ya + S.podiumFloors * S.floorH, S.podium, S.bay * S.tileBays, S.tileBays, S.floorH, 2, 0.15, e); ya += S.podiumFloors * S.floorH; }
      const topBand = tower ? Math.min(S.crownH, (yWallTop - ya) * 0.5) : S.parapet;
      const yu = yWallTop - topBand;
      if (yu > ya + 0.5) edgeBand(A, B, ya, yu, uTile, S.bay * S.tileBays, S.tileBays, S.floorH, S.tileFloors, litUp, e);
      if (yWallTop > Math.max(ya, yu)) edgeBand(A, B, Math.max(ya, yu), yWallTop, tower ? S.crown : 'parapet', S.bay * 4, 4, 0, 1, 0, e);
    }
  }
  let topPoly = poly, topY = pod;
  if (h > pod) topY = yWallTop;
  if (setback) {   // upper tower steps in: full curtain + crown on a smaller footprint
    topPoly = poly.map(q => [cx + (q[0] - cx) * 0.7, cy + (q[1] - cy) * 0.7]); topY = h;
    for (let e = 0; e < n; e++) {
      const A = topPoly[e], B = topPoly[(e + 1) % n], yu = h - S.crownH;
      edgeBand(A, B, setback.y1, yu, uTile, S.bay * S.tileBays, S.tileBays, S.floorH, S.tileFloors, litUp, e + 50); edgeBand(A, B, yu, h, S.crown, S.bay * 4, 4, 0, 1, 0, e + 50);
    }
  }
  // ---- roof clutter, always on (seen from above): water tanks, stair head; BGC roofs are tidy so few and small ----
  if (!tower && h > 2.5) {
    const rr = mulberry32(Math.imul(id | 0 || 1, 0x9E3779B1) ^ 0x7A11C), roofY = gy + h;
    if (rr() < (S.tank || 0.5) * 0.7) tank(F, cx + (rr() - 0.5) * 3, roofY + 0.6, -cy + (rr() - 0.5) * 3, 0.9 + rr() * 0.4, 1.7, WHITE);
    if (rr() < 0.5) obox(F, cx + (rr() - 0.5) * 4, roofY, -cy + (rr() - 0.5) * 4, 1, 0, 0, 1, 2.2, 2.4, 2.2, 'parapet', wallC);
  }
  // ---- near detail: real depth ----
  nearDetail(NB, poly, gy, pod, yWallTop, S, type, kit, rng, wallC, awnC, gTile, h);
  return { sites, pod, type, setback: setback ? { y1: setback.y1, topPoly } : null, topY, kitTop };
}

function nearDetail(NB, poly, gy, pod, yTop, S, type, kit, rng, wallC, awnC, gTile, h) {
  const n = poly.length, ALU = [0.55, 0.58, 0.6], DARK = [0.4, 0.4, 0.42];
  for (let e = 0; e < n; e++) {
    if (NB.tris > NEAR_TRIS) return;
    const A = poly[e], B = poly[(e + 1) % n], dx = B[0] - A[0], dy = B[1] - A[1], L = Math.hypot(dx, dy); if (L < 3.5) continue;
    const kitEdge = kit && kit.edges.has(e); if (kitEdge && !kit.tower) continue;
    const ux = dx / L, uz = -dy / L, nx = dy / L, nz = dx / L, at = t => [A[0] + dx * t / L, -(A[1] + dy * t / L)];   // point at t metres along the edge (world x, z)
    const y0 = kitEdge ? kit.kitTop : pod, floors = Math.max(0, Math.round((yTop - y0) / S.floorH)), fh = floors ? (yTop - y0 - (S.parapet || 0)) / Math.max(1, floors - (S.parapet ? 0 : 0)) : S.floorH;
    const mid = at(L / 2);
    const slab = (y, d, th, tile, c) => obox(NB, mid[0], gy + y, mid[1], ux, uz, nx, nz, L, th, d, tile, c);
    const ac = (t, y) => { const p = at(t); obox(NB, p[0], gy + y, p[1], ux, uz, nx, nz, 0.78, 0.52, 0.4, 'ac', WHITE); };
    if (type === 'shop') {
      if (!kitEdge && rng() < S.canopy) {   // canopy over the shop front: striped awning cloth or galvanised tin, sloping down and out
        const tin = gTile === 'shopTin', y1 = 3.0, y2 = 2.5, d = 1.2, a = at(0.4), b = at(L - 0.4), tile = tin ? 'tin' : 'awning', c = tin ? WHITE : awnC;
        const P = (p, y, o) => [p[0] + nx * o, gy + y, p[1] + nz * o];
        NB.quad(P(a, y1, 0), P(b, y1, 0), P(b, y2, d), P(a, y2, d), [[0.1, 0.5], [0.1 + L / 2, 0.5], [0.1 + L / 2, 0.5], [0.1, 0.5]], [nx * 0.45, 0.89, nz * 0.45], tile, 0, 0, c);
        NB.quad(P(a, y2, d), P(b, y2, d), P(b, y2 - 0.22, d), P(a, y2 - 0.22, d), [[0.1, 0.5], [0.1 + L / 2, 0.5], [0.1 + L / 2, 0.5], [0.1, 0.5]], [nx, 0, nz], tile, 0, 0, c);
      }
      if (floors > 0 && !kitEdge) slab(pod - 0.05, 0.3, 0.2, 'paint', wallC);
      for (let f = 0; f < floors; f++) for (let k = 0, m = Math.round(S.acPerFloor * L / 7); k < m; k++) ac(1 + rng() * (L - 2), pod + f * fh + 0.8);
    } else if (type === 'walkup') {
      for (let f = 0; f <= floors; f++) slab(y0 + f * fh - 0.1, 0.16, 0.18, 'paint', wallC);
      for (let f = 0; f < floors; f++) {
        for (let k = 0, m = Math.round(S.acPerFloor * L / 7); k < m; k++) ac(1 + rng() * (L - 2), y0 + f * fh + 0.7);
        if (rng() < S.balcony * L / 6) {   // small balcony with a railing and washing on the line
          const t = 1.2 + rng() * (L - 3.4), p = at(t + 1.1), by = y0 + f * fh;
          obox(NB, p[0], gy + by, p[1], ux, uz, nx, nz, 2.2, 0.14, 1.0, 'paint', wallC);
          obox(NB, p[0] + nx * 1.0, gy + by + 0.14, p[1] + nz * 1.0, ux, uz, nx, nz, 2.2, 0.95, 0.04, 'glassRail', ALU);
          if (rng() < S.washing) for (let c = 0; c < 3; c++) { const q = at(t + 0.3 + c * 0.7); obox(NB, q[0] + nx * 0.5, gy + by + 1.2 + (c % 2) * 0.1, q[1] + nz * 0.5, ux, uz, nx, nz, 0.45, 0.75, 0.02, 'awning', lin([0xe8e0d0, 0xd94a6a, 0x3a8cc8, 0xf0c040, 0x7acb4a][Math.floor(rng() * 5)])); }
        }
      }
    } else if (type === 'tower') {
      const up = Math.min(yTop, 60);
      for (let t = 0.5; t < L - 0.3; t += S.bay * S.tileBays / 2) { const p = at(t); obox(NB, p[0], gy + y0, p[1], ux, uz, nx, nz, 0.2, up - y0, 0.22, 'alu', ALU); }   // mullion fins, full height
      for (let f = 0; f < floors && y0 + f * fh < 36; f++) slab(y0 + f * fh + fh * 0.7, 0.1, 0.4, 'alu', ALU);   // spandrel bands
      if (!kitEdge && e % 2 === 0) { const p = at(L / 2); obox(NB, p[0], gy + 4.6, p[1], ux, uz, nx, nz, Math.min(L - 1, 9), 0.28, 3.0, 'paint', [0.75, 0.75, 0.78]); }   // lobby canopy
    } else {   // condo: balcony bays, fins, AC ledges
      const bw = S.bay * 1.5, nb = Math.max(1, Math.floor(L / bw));
      for (let t = 0; t <= nb; t++) { const p = at(Math.min(L - 0.1, 0.1 + t * L / nb)); obox(NB, p[0], gy + y0, p[1], ux, uz, nx, nz, 0.28, Math.min(yTop - y0, 70), 0.4, 'paint', wallC); }   // vertical fins
      for (let f = 0; f < floors && y0 + f * fh < 42; f++) for (let b = 0; b < nb; b++) {
        if (((f + b) & 1) && rng() > S.balcony) continue;
        const p = at((b + 0.5) * L / nb), by = y0 + f * fh;
        obox(NB, p[0], gy + by, p[1], ux, uz, nx, nz, bw * 0.78, 0.16, 1.5, 'paint', wallC);
        obox(NB, p[0] + nx * 1.5, gy + by + 0.16, p[1] + nz * 1.5, ux, uz, nx, nz, bw * 0.78, 1.0, 0.04, (b + f) % 3 ? 'glassRail' : 'alu', ALU);
        if (rng() < S.ac) ac((b + 0.5) * L / nb + bw * 0.25, by + 0.3);
      }
    }
  }
}

// ------------------------------------------------------------------ meshes
const nearMeshes = [];
export function flushFacades(scene) {
  const mat = material(); let farTris = 0, nearTris = 0, far = 0, near = 0;
  for (const c of chunks.values()) {
    if (c.far.n) { const m = new T.Mesh(c.far.geometry(), mat); scene.add(m); farTris += c.far.tris; far++; }
    if (c.near.n) { const g = c.near.geometry(), m = new T.Mesh(g, mat); m.userData.noShadow = true; m.visible = false; scene.add(m); nearMeshes.push(m); nearTris += c.near.tris; near++; }
  }
  chunks.clear();
  const bb = new T.Box3(), v = new T.Vector3();
  onTick(() => {   // near detail only for chunks within NEAR_R of the camera
    for (const m of nearMeshes) { bb.copy(m.geometry.boundingBox); m.visible = bb.distanceToPoint(camera.position) < NEAR_R; }
  });
  console.log(`[facades] far chunks ${far} (${farTris} tris), near chunks ${near} (${nearTris} tris), types ${JSON.stringify(facadeStats.types)}`);
}
