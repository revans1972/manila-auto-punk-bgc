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
import { D, roadDist, ground } from './world.js';
import { Q } from './quality.js';

const TS = 256, COLS = 8, ROWS = 6;          // atlas: 8 x 6 tiles of 256 px
// look2a: the HIGH (computer) tier draws every tile at twice the size (SC = 2: a 4096 x 3072 atlas, photo crops at their own resolution) and adds formwork / stain / tile
// normal + roughness detail in the facade shader (HI). Neither exists in the phone tier: its atlas stays 2048 x 1536 and its shader has none of the extra code.
const HI = Q.cfg.tier === 'high', SC = HI ? 2 : 1;
const CHUNK = 128, NEAR_R = 110, NEAR_TRIS = 9000;   // map chunk (m), near-detail radius (m), near triangles allowed per chunk
const TILES = ['plain', 'paint', 'ac', 'tin', 'awning', 'glassRail', 'tank', 'shopShutter', 'shopGlass', 'shopTin', 'shopUpA', 'shopUpB',
  'walkGroundA', 'walkGroundB', 'walkUpA', 'walkUpB', 'walkUpC', 'towerLobbyA', 'towerLobbyB', 'towerPod', 'towerCurtainA', 'towerCurtainB',
  'towerCurtainC', 'towerCrown', 'condoGround', 'condoUpA', 'condoUpB', 'condoUpC', 'parapet', 'alu',
  'mallFront', 'mallUp', 'hotelGround', 'hotelUp', 'hotelCrown', 'carDeck', 'carLouvre', 'houseWall', 'roofTar', 'roofTin', 'roofTile', 'leaf', 'bark', 'billboard', 'gate', 'condoUpD', 'walkUpD', 'towerCurtainD'];   // bs2: mall, hotel, car park, house + roofs + yard
const TI = {}; TILES.forEach((n, i) => TI[n] = i);

// mask colours: R = paint that takes the building colour, G = gloss (1 glass, 0.5 metal), B = window pane that can light up
const WALL = '#ff0000', GLASS = '#00ff00', PANE = '#00ffff', METAL = '#008000', NONE = '#000000', PAINTMETAL = '#ff8000';   // PAINTMETAL: painted tin (takes the building colour, 0.35 metal)

// ------------------------------------------------------------------ atlas
function drawAtlas() {
  const W = COLS * TS * SC, H = ROWS * TS * SC, mk = () => { const c = document.createElement('canvas'); c.width = W; c.height = H; return c; };
  const cc = mk(), mc = mk(), g = cc.getContext('2d'), m = mc.getContext('2d');
  g.scale(SC, SC); m.scale(SC, SC);   // every tile is still drawn in 256-unit space
  m.fillStyle = '#000'; m.fillRect(0, 0, W / SC, H / SC);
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
    const bx = x / (32 * SC), by = y / (32 * SC), ix = bx | 0, iy = by | 0, fx = bx - ix, fy = by - iy, at = (a, b) => blot[((b % 32) * 64) + (a % 64)];
    const bl = (at(ix, iy) * (1 - fx) + at(ix + 1, iy) * fx) * (1 - fy) + (at(ix, iy + 1) * (1 - fx) + at(ix + 1, iy + 1) * fx) * fy;
    const n = bl * 22 + (r2() - 0.5) * 14;
    d[p] = Math.max(0, Math.min(255, d[p] + n)); d[p + 1] = Math.max(0, Math.min(255, d[p + 1] + n)); d[p + 2] = Math.max(0, Math.min(255, d[p + 2] + n));
  }
  g.putImageData(im, 0, 0);
  const tex = (c, srgb) => { const t = new T.CanvasTexture(c); t.colorSpace = srgb ? T.SRGBColorSpace : T.NoColorSpace; t.anisotropy = 8; t.generateMipmaps = true; t.minFilter = T.LinearMipmapLinearFilter; t.magFilter = T.LinearFilter; t.wrapS = t.wrapT = T.ClampToEdgeWrapping; return t; };
  const out = { map: tex(cc, true), mask: tex(mc, false) };
  photoPass(g, out.map);
  return out;
}

// fix1: raise the ruled tiles towards the photo street, no new draw calls (same atlas, same one material).
// Once the real photos in game/tex are loaded, a crop of one is laid over each wall / shop / window tile in OVERLAY mode: the drawn colours and the mask
// stay where they are, but the tile gains the photograph's real light and shade, glass reflections, render stains and joints
//   shop tiles: shop1 / shop3 / shop5 (glass shop fronts, roller shutters)   upper tiles: condo2, condo3, old1, mid1 (window bays, balconies, painted render)
// then on top: dirt streaks running down from every ledge and a soft shadow band under the ledge (top of the tile), so floors read as floors.
// Materials: painted render (matte, stained), tinted glass (dark, mirrors the sky), galvanised shutter (grey ribbed tin), anodised aluminium frames.
const PHOTO_FOR = { shop: ['shop1', 'shop3', 'shop5'], up: ['condo2', 'condo3', 'old1', 'mid1'] };
function photoPass(g, tex) {
  const isShop = n => /^(shop|walkGround|condoGround|mallFront|hotelGround)/.test(n) && !/^shopUp/.test(n);
  const isWall = n => /^(shopUp|walkUp|condoUp|mallUp|hotelUp|towerLobby|towerPod|houseWall)/.test(n);
  const want = []; TILES.forEach((n, i) => { if (isShop(n) || isWall(n)) want.push([n, i]); });
  const names = [...PHOTO_FOR.shop, ...PHOTO_FOR.up];
  Promise.all(names.map(n => new Promise(ok => { const im = new Image(); im.onload = () => ok(im); im.onerror = () => ok(null); im.src = `tex/${n}.jpg`; }))).then(ims => {
    const by = {}; names.forEach((n, i) => { by[n] = ims[i]; });
    const r = mulberry32(0xD127);
    want.forEach(([name, i]) => {
      const ox = (i % COLS) * TS, oy = Math.floor(i / COLS) * TS, list = (isShop(name) ? PHOTO_FOR.shop : PHOTO_FOR.up).map(n => by[n]).filter(Boolean);
      if (!list.length) return;
      const im = list[(i * 7 + (r() * 3 | 0)) % list.length], cw = Math.min(im.width, 512), ch = Math.min(im.height, 512), sx = r() * (im.width - cw), sy = r() * (im.height - ch);
      g.save(); g.beginPath(); g.rect(ox, oy, TS, TS); g.clip();
      g.globalCompositeOperation = 'overlay'; g.globalAlpha = 0.6; g.drawImage(im, sx, sy, cw, ch, ox, oy, TS, TS);   // photo light and texture over the drawn colours
      g.globalCompositeOperation = 'multiply'; g.globalAlpha = 0.16; g.drawImage(im, sx, sy, cw, ch, ox, oy, TS, TS);   // a little of its grime
      g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1;
      for (let k = 0; k < 5; k++) { const x = ox + 10 + r() * 230, w = 2 + r() * 6, y0 = oy + 12 + r() * 40, len = 60 + r() * 150; const gr = g.createLinearGradient(0, y0, 0, y0 + len); gr.addColorStop(0, 'rgba(48,44,40,0.22)'); gr.addColorStop(1, 'rgba(48,44,40,0)'); g.fillStyle = gr; g.fillRect(x, y0, w, len); }   // rain / dirt streaks
      const sh = g.createLinearGradient(0, oy, 0, oy + 30); sh.addColorStop(0, 'rgba(0,0,0,0.30)'); sh.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = sh; g.fillRect(ox, oy, TS, 30);   // soft shadow under the ledge above
      g.restore();
    });
    tex.needsUpdate = true;
  });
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
  walkUpD: P => cells(P, (x, y, k, i) => {   // m31: shuttered bay: two wooden / louvre shutters, one half open, deep reveal, a split-AC box under the sill
    wall(P, x, y, 128, 128, '#d6d1c4'); const wx = x + 18, wy = y + 16, ww = 92, wh = 78;
    P.R(wx - 6, wy - 6, ww + 12, wh + 12, '#c7c2b4', WALL); P.R(wx, wy, ww, wh, '#14171a', NONE); P.R(wx + 4, wy + 4, ww / 2 - 4, wh - 8, '#6f8f9e', PANE);
    const sc = ['#4f7a5a', '#8a5a3a', '#3f6f9a', '#a8a090'][(i + (k * 4 | 0)) % 4]; for (let yy = wy + 4; yy < wy + wh - 6; yy += 6) P.R(wx + ww / 2 + 2, yy, ww / 2 - 6, 3.4, sc, PAINTMETAL);
    P.S(wx, wy, ww, 9, '#000', 0.5); P.R(wx - 10, wy + wh + 4, ww + 20, 6, '#ece8dc', WALL); if (i % 2 === 0) { P.R(wx + 56, wy + wh + 14, 36, 16, '#d6d9d7', NONE); P.R(wx + 60, wy + wh + 18, 28, 5, '#8a8e90'); } P.streak(wx + 6, wy + wh + 10, 6, 36, 0.13);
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
  towerCurtainD: P => cells(P, (x, y, k, i) => {   // m31: vertical-strip glazing: narrow glass strips between dark fins, one spandrel band
    P.V(x, y, 128, 128, '#86b4c8', '#35566c', PANE); for (let c = 0; c < 4; c++) { P.R(x + c * 32, y, 9 + (i % 2) * 3, 128, '#26323c', GLASS); P.R(x + c * 32 + 9, y, 2, 128, '#b4bcc0', METAL); }
    P.R(x, y + 104, 128, 24, '#28323a', GLASS); P.R(x, y + 102, 128, 3, '#b4bcc0', METAL); P.S(x, y + 10 + (i * 17) % 40, 128, 14, '#fff', 0.2);
  }),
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
  condoUpD: P => cells(P, (x, y, k, i) => {   // m31: ribbon windows: one long horizontal glazed strip per floor over a solid spandrel, deep slab edge
    wall(P, x, y, 128, 128, '#efe9dc'); P.R(x, y + 14, 128, 62, '#1c2328', PANE); P.V(x + 3, y + 17, 122, 56, '#86aabd', '#3a5c72', PANE); P.R(x + 62, y + 17, 4, 56, '#aeb7bc', METAL); if (i % 2) P.R(x + 20, y + 17, 3, 56, '#aeb7bc', METAL);
    P.S(x, y + 14, 128, 8, '#000', 0.4); P.R(x, y + 76, 128, 14, '#dcd7cb', WALL); P.S(x, y + 90, 128, 12, '#000', 0.28); P.R(x, y + 112, 128, 16, '#e0dbcf', WALL); P.streak(x + 24 + i * 20, y + 90, 6, 30, 0.08);
  }),
  // ---- e. mall / big retail front (14 m x 6.2 m, stretched onto the tile): deep sign band over a glazed front with a door in the middle ----
  mallFront: P => {
    wall(P, 0, 0, 256, 256, '#e4e0d4'); P.V(0, 0, 256, 78, '#2b2f3c', '#1a1c26', NONE);   // sign band, dark enamel
    for (let x = 14, w, i = 0; x < 236; x += w + 14, i++) { w = 40 + P.rnd() * 56; P.R(x, 14, w, 40, ['#e83a6a', '#f2b632', '#38b6e8', '#8a5be8', '#3ad49a'][i % 5], PANE); P.R(x + 6, 22, w - 12, 8, '#fff', PANE); P.R(x + 6, 36, w * 0.6, 7, '#ffe9f0', PANE); }
    P.R(0, 78, 256, 8, '#b4bcc0', METAL); P.S(0, 86, 256, 14, '#000', 0.3);   // aluminium fascia and the shadow under it
    P.V(0, 86, 256, 150, '#9cc0d2', '#445e72', GLASS); for (let x = 0; x <= 256; x += 51) P.R(x - 2, 86, 5, 150, '#aeb7bc', METAL);   // glazed front, 5 bays
    P.R(100, 96, 56, 140, '#1c2229', PANE); P.R(126, 96, 4, 140, '#aeb7bc', METAL); P.R(0, 120, 256, 3, '#aeb7bc', METAL);   // doors and a transom bar
    for (let x = 6; x < 250; x += 17) if (x < 96 || x > 160) P.R(x, 156, 11, 80, ['#e8d9c0', '#2a3a58', '#c43a4a', '#e8e8e4'][(x / 17 | 0) % 4], PANE);   // mannequins and shelves behind the glass
    P.R(0, 236, 256, 20, '#8f9390', WALL); P.S(0, 236, 256, 6, '#000', 0.3);
  },
  mallUp: P => {   // cement-board cladding panels, a thin LED ribbon, a recessed sign panel
    wall(P, 0, 0, 256, 256, '#ebe7dc'); for (let x = 0; x < 256; x += 64) { P.S(x, 0, 3, 256, '#000', 0.22); P.S(x + 3, 0, 2, 256, '#fff', 0.4); }
    P.S(0, 120, 256, 6, '#000', 0.2); P.R(0, 122, 256, 4, '#7fd6ff', PANE); P.R(30, 50, 196, 60, '#2c3140', NONE); P.R(40, 60, 176, 40, '#f4c24a', PANE); P.R(54, 70, 148, 8, '#2a2130'); P.R(70, 84, 116, 7, '#2a2130');
    P.streak(20, 0, 8, 140, 0.1); P.streak(190, 0, 7, 110, 0.08); P.S(0, 226, 256, 30, '#000', 0.12);
  },
  // ---- f. hotel ----
  hotelGround: P => {   // glazed lobby, 4 tall bays, stone plinth and fascia, revolving door in the middle
    wall(P, 0, 0, 256, 256, '#d9ccb2'); P.R(0, 0, 256, 44, '#cbbd9e', WALL); P.S(0, 44, 256, 12, '#000', 0.3);
    P.V(8, 58, 240, 168, '#f3d9a0', '#a77d44', PANE); for (let i = 0; i <= 4; i++) P.R(i * 64 - 3 + (i === 0 ? 4 : i === 4 ? -4 : 0), 56, 6, 172, '#b49a68', METAL);
    P.R(100, 90, 56, 136, '#1d2226', PANE); P.R(126, 90, 4, 136, '#b49a68', METAL); P.R(8, 108, 240, 3, '#b49a68', METAL); P.R(0, 226, 256, 30, '#a49a88', WALL); P.S(0, 226, 256, 6, '#000', 0.3);
  },
  hotelUp: P => cells(P, (x, y, k, i) => {   // regular punched windows, stone spandrel under each, thin sill
    wall(P, x, y, 128, 128, '#ece2cc'); const wx = x + 22, ww = 84, wy = y + 16, wh = 74;
    P.R(wx - 5, wy - 5, ww + 10, wh + 10, '#d8caa8', WALL); P.R(wx, wy, ww, wh, '#2a2a2c', NONE); P.V(wx + 3, wy + 3, ww - 6, wh - 6, '#8da4aa', '#3e5560', PANE); P.R(wx + ww / 2 - 2, wy + 3, 4, wh - 6, '#d8caa8', WALL);
    if (i % 3 === 0) P.R(wx + 6, wy + 6, ww / 2 - 10, wh - 12, '#efe2c4', NONE);   // curtain half drawn
    P.R(wx - 8, wy + wh + 4, ww + 16, 6, '#f6efdc', WALL); P.S(wx - 6, wy + wh + 10, ww + 12, 10, '#000', 0.22); P.streak(wx + 6, wy + wh + 10, 5, 22, 0.08);
  }),
  hotelCrown: P => {   // lit glass crown: warm band between thin stone ribs; lit all night
    P.R(0, 0, 256, 256, '#e8dcc0', WALL); P.V(0, 30, 256, 196, '#c99a58', '#8c5a2a', PANE); for (let x = 0; x <= 256; x += 32) P.R(x - 2, 30, 5, 196, '#d8caa8', WALL);
    P.R(0, 0, 256, 30, '#dccfb0', WALL); P.R(0, 226, 256, 30, '#dccfb0', WALL); P.S(0, 226, 256, 5, '#000', 0.3);
  },
  // ---- g. car park ----
  carDeck: P => {   // one deck (10 m x 3.2 m): slab edge on top, open bay with columns and shadowed cars, solid kerb rail along the bottom
    P.R(0, 0, 256, 256, '#15161a', NONE); P.R(0, 0, 256, 26, '#c9c5b8', WALL); P.S(0, 26, 256, 14, '#000', 0.5);
    for (let x = 6; x < 250; x += 40 + P.rnd() * 20) { const c = ['#2a3446', '#6b2a30', '#cfd2d4', '#2e4a3a', '#1c1c20', '#9a8a4a'][(P.rnd() * 6) | 0]; P.R(x, 134, 34, 36, c, NONE); P.R(x + 4, 124, 26, 14, '#202830', NONE); P.R(x, 168, 34, 8, '#08080a', NONE); }
    for (let x = -4; x < 256; x += 128) { P.R(x, 26, 20, 150, '#d2cec0', WALL); P.S(x + 20, 26, 6, 150, '#000', 0.3); }
    P.R(0, 176, 256, 72, '#cdc9bc', WALL); P.S(0, 176, 256, 8, '#000', 0.35); P.S(0, 226, 256, 22, '#000', 0.1); P.R(0, 248, 256, 8, '#aaa69a', WALL);
    for (let x = 30; x < 256; x += 90) P.R(x, 190, 40, 8, '#e6e0cc', WALL);   // painted bay number
  },
  carLouvre: P => {   // galvanised louvre blades, dark gaps, steel posts
    P.R(0, 0, 256, 256, '#101114', NONE); for (let y = 6; y < 256; y += 20) { P.R(0, y, 256, 13, '#b8bec0', METAL); P.S(0, y + 10, 256, 4, '#000', 0.5); P.S(0, y, 256, 3, '#fff', 0.35); }
    for (let x = -3; x < 256; x += 128) P.R(x, 0, 9, 256, '#8a9298', METAL); P.R(0, 0, 256, 7, '#c9c5b8', WALL); P.R(0, 249, 256, 7, '#b9b5a8', WALL);
  },
  // ---- h. small house (6 m x 3 m): window with bars, door, step ----
  houseWall: P => {
    wall(P, 0, 0, 256, 256, '#efe6d4'); P.S(0, 0, 256, 18, '#000', 0.14); P.S(0, 226, 256, 30, '#000', 0.2);
    P.R(24, 58, 92, 100, '#f6f3ec', WALL); P.R(32, 66, 76, 84, '#1c2024', NONE); P.V(36, 70, 68, 76, '#8fb0b8', '#486a74', PANE); for (let x = 46; x < 108; x += 14) P.R(x, 66, 3, 84, '#222', METAL);
    P.R(24, 158, 92, 8, '#e2dccf', WALL); P.S(24, 166, 92, 10, '#000', 0.25);
    P.R(158, 46, 62, 180, '#f6f3ec', WALL); P.R(164, 54, 50, 172, '#6a4a2e', NONE); P.R(170, 64, 38, 70, '#7a5a3a'); P.R(170, 142, 38, 76, '#7a5a3a'); P.R(204, 140, 5, 8, '#d8c890', METAL); P.R(150, 226, 78, 16, '#c8c2b4', WALL);
    P.streak(30, 170, 7, 46, 0.1); P.streak(190, 18, 6, 26, 0.08);
  },
  // ---- roofs: tar-and-gravel membrane, corrugated tin (painted), clay tile; all tint by the building colour ----
  roofTar: P => { P.R(0, 0, 256, 256, '#b4b4b0', WALL); for (let x = 0; x < 256; x += 64) P.S(x, 0, 3, 256, '#000', 0.25); for (let y = 0; y < 256; y += 128) P.S(0, y, 256, 3, '#000', 0.2); for (let i = 0; i < 18; i++) P.S(P.rnd() * 220, P.rnd() * 220, 14 + P.rnd() * 50, 10 + P.rnd() * 40, '#000', 0.08 + P.rnd() * 0.12); for (let i = 0; i < 6; i++) P.S(P.rnd() * 220, P.rnd() * 220, 30 + P.rnd() * 40, 20 + P.rnd() * 30, '#fff', 0.06); },
  roofTin: P => { P.R(0, 0, 256, 256, '#bdbdb8', PAINTMETAL); for (let x = 0; x < 256; x += 21) { P.S(x, 0, 7, 256, '#fff', 0.35); P.S(x + 13, 0, 8, 256, '#000', 0.3); } P.streak(40, 0, 10, 200, 0.14); P.streak(170, 20, 8, 160, 0.12); for (let i = 0; i < 8; i++) P.S(P.rnd() * 230, P.rnd() * 230, 10 + P.rnd() * 30, 20 + P.rnd() * 40, '#7a4a28', 0.1); },
  roofTile: P => { P.R(0, 0, 256, 256, '#c9a898', WALL); for (let y = 0; y < 256; y += 32) { P.S(0, y + 24, 256, 8, '#000', 0.35); P.S(0, y, 256, 4, '#fff', 0.2); } for (let x = 0; x < 256; x += 32) P.S(x, 0, 3, 256, '#000', 0.22); for (let i = 0; i < 30; i++) P.S(P.rnd() * 224, P.rnd() * 224, 32, 32, P.rnd() < 0.5 ? '#000' : '#fff', 0.06); },
  leaf: P => { P.R(0, 0, 256, 256, '#6aa84a', WALL); for (let i = 0; i < 90; i++) P.S(P.rnd() * 250, P.rnd() * 250, 10 + P.rnd() * 26, 8 + P.rnd() * 18, P.rnd() < 0.5 ? '#0c2a08' : '#d8f090', 0.22); },
  bark: P => { P.R(0, 0, 256, 256, '#5a4636', NONE); for (let x = 0; x < 256; x += 14) P.S(x, 0, 5, 256, '#000', 0.3); },
  billboard: P => {   // sponsor-ready board: fictional bold blocks on a glowing field (lit with the signs at night)
    P.V(0, 0, 256, 256, '#ff4f8b', '#7a2bff', PANE); P.R(0, 0, 256, 10, '#15151a', NONE); P.R(0, 246, 256, 10, '#15151a', NONE); P.R(18, 40, 220, 60, '#fff7e0', PANE); for (let x = 30, w; x < 220; x += w + 8) { w = 14 + P.rnd() * 30; P.R(x, 52, w, 36, '#2a1a4a', NONE); }
    P.R(60, 130, 136, 26, '#ffe14a', PANE); P.R(88, 176, 80, 18, '#fff', PANE);
  },
  gate: P => { P.R(0, 0, 256, 256, '#1c1d20', METAL); for (let x = 8; x < 256; x += 20) P.R(x, 0, 6, 256, '#2e3034', METAL); P.R(0, 20, 256, 8, '#3a3c40', METAL); P.R(0, 200, 256, 8, '#3a3c40', METAL); for (let x = 8; x < 256; x += 20) P.R(x - 2, 0, 10, 12, '#4a4c52', METAL); },
};
function curtain(P, sky, deep, spandrel) {   // glass curtain wall: 2 x 2 cells, each a pane over a dark spandrel band, aluminium mullions, a bright sky reflection band
  cells(P, (x, y, k, i) => {
    P.V(x, y, 128, 90, sky, deep, PANE); P.V(x, y + 90, 128, 38, spandrel, '#0f1820', GLASS);
    P.S(x, y + 10 + (i * 11) % 30, 128, 18, '#fff', 0.22); P.R(x, y, 5, 128, '#b4bcc0', METAL); P.R(x + 61, y, 3, 128, '#9aa3a8', METAL); P.R(x, y + 88, 128, 3, '#b4bcc0', METAL);
  });
}


// look2a HIGH tier only: surface detail made by our own code, in world metres so it is the same size on every wall and never stretches.
//   concrete: formwork panels 2.4 x 1.2 m with a 1 cm groove, tie holes on a 1.2 x 0.6 m grid, cast grain, rain streaks down from every ledge,
//             damp and soot at the foot of the wall; glass and metal (mask G) are left alone.  Fades out beyond ~100 m (a bump you cannot see only shimmers).
const FAC_DETAIL = `
  float fcHash( vec2 p ) { p = fract( p * vec2( 123.34, 456.21 ) ); p += dot( p, p + 45.32 ); return fract( p.x * p.y ); }
  float fcNoise( vec2 p ) { vec2 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f ); return mix( mix( fcHash( i ), fcHash( i + vec2( 1.0, 0.0 ) ), f.x ), mix( fcHash( i + vec2( 0.0, 1.0 ) ), fcHash( i + vec2( 1.0 ) ), f.x ), f.y ); }
  vec2 fcWall( vec3 p, vec3 n ) { return abs( n.x ) > abs( n.z ) ? vec2( p.z, p.y ) : vec2( p.x, p.y ); }
  float fcHeight( vec2 w, float fine ) {
    vec2 f = fract( vec2( w.x / 2.4, w.y / 1.2 ) );
    float groove = 1.0 - smoothstep( 0.0, 0.012, min( min( f.x, 1.0 - f.x ) * 2.4, min( f.y, 1.0 - f.y ) * 1.2 ) );
    vec2 g = ( fract( w / vec2( 1.2, 0.6 ) + 0.5 ) - 0.5 ) * vec2( 1.2, 0.6 );
    float hole = 1.0 - smoothstep( 0.010, 0.020, length( g ) );
    float grain = fcNoise( w * 55.0 ) * 0.5 + fcNoise( w * 13.0 ) * 0.5;
    return - groove * 0.9 - hole * 0.7 + grain * 0.35 * fine;
  }
  float fcWallness( vec3 n, vec4 m ) { return ( 1.0 - smoothstep( 0.35, 0.6, abs( n.y ) ) ) * ( 1.0 - smoothstep( 0.2, 0.45, m.g ) ); }
  vec3 fcStain( vec3 p, vec3 n, vec4 m ) {
    float k = fcWallness( n, m ); vec2 w = fcWall( p, n );
    float streak = smoothstep( 0.55, 0.95, fcNoise( vec2( w.x * 2.7, w.y * 0.12 ) ) ) * ( 0.5 + 0.5 * fcNoise( vec2( w.x * 9.0, w.y * 0.4 ) ) );
    float blot = fcNoise( w * 0.35 ) * 0.5 + fcNoise( w * 1.3 ) * 0.5;
    return vec3( 1.0 ) - k * ( vec3( 0.20, 0.21, 0.23 ) * streak + vec3( 0.12, 0.12, 0.13 ) * ( blot - 0.5 ) ) * 1.0;
  }
  vec3 fcBumpN( vec3 pos, vec3 N, vec2 dH, float fd ) {
    vec3 sx = normalize( dFdx( pos ) ), sy = normalize( dFdy( pos ) ), R1 = cross( sy, N ), R2 = cross( N, sx );
    float det = dot( sx, R1 ) * fd; vec3 gr = sign( det ) * ( dH.x * R1 + dH.y * R2 );
    return normalize( abs( det ) * N - gr );
  }
  vec3 fcBump( vec3 nrm, float fd, vec3 vpos, vec3 p, vec3 n, vec4 m ) {
    float dist = length( vpos ), fade = 1.0 - smoothstep( 25.0, 100.0, dist ), k = fcWallness( n, m ) * fade; if ( k < 0.01 ) return nrm;
    vec2 w = fcWall( p, n ); float fine = 1.0 - smoothstep( 8.0, 30.0, dist ), h = fcHeight( w, fine );
    return normalize( mix( nrm, fcBumpN( -vpos, nrm, vec2( dFdx( h ), dFdy( h ) ) * 0.10, fd ), k ) );
  }
  float fcRough( float r, vec3 p, vec3 n, vec4 m ) {
    float k = fcWallness( n, m ); vec2 w = fcWall( p, n );
    float damp = smoothstep( 0.55, 0.95, fcNoise( vec2( w.x * 2.7, w.y * 0.12 ) ) );
    return clamp( r - k * ( 0.18 * damp ) + k * ( fcNoise( w * 7.0 ) - 0.5 ) * 0.16, 0.05, 1.0 );
  }
`;

// ------------------------------------------------------------------ material (one for the whole city)
let MAT = null, ATL = null;
export function atlasTextures() { return ATL || (ATL = drawAtlas()); }   // colour + mask atlas, drawn once (the street kit's walls use it too)
export const tileOrigin = name => new T.Vector2((TI[name] % COLS) / COLS, (ROWS - 1 - Math.floor(TI[name] / COLS)) / ROWS);
function material() {
  if (MAT) return MAT;
  const { map, mask } = atlasTextures();
  const m = new T.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, metalness: 0, emissive: 0xffffff, emissiveIntensity: 0 });
  m.name = 'facade'; registerLight(m, 1.7);
  const NIGHT_FLOOR = [0.07, 0.065, 0.09], DAY_GAIN = 2.0;
  onTick(st => { m.color.copy(st.facadeColor).multiplyScalar(DAY_GAIN); m.color.r = Math.max(m.color.r, NIGHT_FLOOR[0]); m.color.g = Math.max(m.color.g, NIGHT_FLOOR[1]); m.color.b = Math.max(m.color.b, NIGHT_FLOOR[2]); });
  m.onBeforeCompile = sh => {
    sh.uniforms.facMap = { value: map }; sh.uniforms.facMask = { value: mask };
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 aFac; attribute vec3 aWall; varying vec4 vFac; varying vec3 vWall; varying vec2 vFU; varying vec3 vFW, vFN;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFac = aFac; vWall = aWall; vFU = uv; vFW = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz; vFN = normalize( mat3( modelMatrix ) * normal );');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
      uniform sampler2D facMap, facMask; varying vec4 vFac; varying vec3 vWall; varying vec2 vFU; varying vec3 vFW, vFN;
      ${HI ? FAC_DETAIL : ''}
      float fh( vec2 p ) { p = fract( p * vec2( 123.34, 456.21 ) ); p += dot( p, p + 45.32 ); return fract( p.x * p.y ); }
      vec4 fM = vec4( 0.0 ), fTx = vec4( 1.0 );`)
      .replace('#include <map_fragment>', `{
        vec2 fg = vFU, ff = fract( fg ), ts = vec2( 1.0 / ${COLS}.0, 1.0 / ${ROWS}.0 ), ins = vec2( 1.5 / ${TS}.0 );
        vec2 ua = ( vFac.xy + ins + ff * ( 1.0 - 2.0 * ins ) ) * ts, dx = dFdx( fg ) * ( 1.0 - 2.0 * ins ) * ts, dy = dFdy( fg ) * ( 1.0 - 2.0 * ins ) * ts;
        vec4 fT = textureGrad( facMap, ua, dx, dy ); fTx = fT; fM = textureGrad( facMask, ua, dx, dy );
        vec3 tintC = mix( vec3( 1.0 ), vWall * 1.12, clamp( fM.r + fM.g * 0.6, 0.0, 1.0 ) );
        diffuseColor.rgb *= fT.rgb * tintC;
        ${HI ? 'diffuseColor.rgb *= fcStain( vFW, vFN, fM );' : ''}
      }`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = mix( 0.9, 0.16, smoothstep( 0.6, 0.95, fM.g ) ); roughnessFactor = mix( roughnessFactor, 0.5, smoothstep( 0.2, 0.4, fM.g ) * ( 1.0 - smoothstep( 0.6, 0.8, fM.g ) ) );
        ${HI ? 'roughnessFactor = fcRough( roughnessFactor, vFW, vFN, fM );' : ''}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        ${HI ? 'normal = fcBump( normal, faceDirection, vViewPosition, vFW, vFN, fM );' : ''}`)
      .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
        metalnessFactor = smoothstep( 0.2, 0.4, fM.g ) * ( 1.0 - smoothstep( 0.65, 0.85, fM.g ) ) * 0.35;`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        { vec2 cell = floor( vFU * 2.0 ) + vFac.z * 97.0;
          float lit = step( fh( cell ), vFac.w ) * fM.b;
          vec3 wc = mix( vec3( 1.0, 0.74, 0.42 ), vec3( 0.78, 0.9, 1.0 ), step( 0.78, fh( cell + 7.3 ) ) );
          wc = mix( wc, vec3( 0.5, 0.68, 1.0 ), step( 0.94, fh( cell + 3.1 ) ) );
          totalEmissiveRadiance *= wc * lit * ( 0.25 + dot( fTx.rgb, vec3( 1.1 ) ) );
          totalEmissiveRadiance *= min( 1.0, 1.0 / max( max( totalEmissiveRadiance.r, max( totalEmissiveRadiance.g, totalEmissiveRadiance.b ) ), 1e-3 ) ); }   /* m29: a lit window never exceeds 1.0, so rows of far windows no longer merge into white bloom blobs (bloom starts at 1.3: only real emitters pass it) */`);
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
  // triangle with its own uv (roofs: uv in metres / tile size so the roof material repeats at a real scale)
  triUV(a, b, c, n, tile, wc, ua, ub, uc, lit = 0) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2], base = this.n, ti = TI[tile], tx = ti % COLS, ty = ROWS - 1 - Math.floor(ti / COLS);
    const dot = (uy * vz - uz * vy) * n[0] + (uz * vx - ux * vz) * n[1] + (ux * vy - uy * vx) * n[2];
    [[a, ua], [b, ub], [c, uc]].forEach(([p, t]) => { this.pos.push(p[0], p[1], p[2]); this.nor.push(n[0], n[1], n[2]); this.uv.push(t[0], t[1]); this.fac.push(tx, ty, 0, lit); this.wl.push(wc[0], wc[1], wc[2]); });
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

// ------------------------------------------------------------------ roofs, yards and rooftop clutter (bs2)
const GREY = [0.5, 0.52, 0.55], DARKG = [0.26, 0.28, 0.31], ROOFCOL = [[0.26, 0.26, 0.28], [0.34, 0.26, 0.22], [0.22, 0.29, 0.27], [0.3, 0.3, 0.34], [0.28, 0.25, 0.2], [0.36, 0.36, 0.35]];   // dark roofing membrane / tar and gravel, a little red, green and blue-grey
const TINCOL = [[0.62, 0.3, 0.24], [0.28, 0.5, 0.36], [0.3, 0.42, 0.62], [0.55, 0.55, 0.52], [0.7, 0.55, 0.28]];
const TILECOL = [[0.72, 0.38, 0.26], [0.66, 0.34, 0.24], [0.78, 0.46, 0.32]];
const LEAFCOL = [[0.4, 0.62, 0.3], [0.32, 0.55, 0.28], [0.46, 0.66, 0.34]];
const CARCOL = [[0.12, 0.14, 0.2], [0.55, 0.12, 0.14], [0.8, 0.82, 0.84], [0.14, 0.3, 0.2], [0.08, 0.08, 0.1], [0.6, 0.5, 0.2]];
const inPoly = (x, y, poly) => { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const a = poly[i], b = poly[j]; if ((a[1] > y) !== (b[1] > y) && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]) c = !c; } return c; };
const edgeDist = (x, y, poly) => { let d = 1e9; for (let i = 0; i < poly.length; i++) { const a = poly[i], b = poly[(i + 1) % poly.length], dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy || 1, t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / l2)); d = Math.min(d, Math.hypot(x - a[0] - dx * t, y - a[1] - dy * t)); } return d; };
// a box centred at (x, y = bottom, z) turned by ry (world), flat colour wc from the 'plain' tile
const abox = (B, x, y, z, w, h, d, ry, wc, tile = 'plain') => { const ux = Math.cos(ry), uz = Math.sin(ry), nx = -uz, nz = ux; obox(B, x - nx * d / 2, y, z - nz * d / 2, ux, uz, nx, nz, w, h, d, tile, wc); };
const cyl8 = (B, x, y, z, r, h, wc, tile = 'plain') => { const N = 8, p = i => [x + Math.cos(i / N * 6.2832) * r, z + Math.sin(i / N * 6.2832) * r]; for (let i = 0; i < N; i++) { const a = p(i), b = p(i + 1), mx = (a[0] + b[0]) / 2 - x, mz = (a[1] + b[1]) / 2 - z, l = Math.hypot(mx, mz) || 1; B.quad([a[0], y, a[1]], [b[0], y, b[1]], [b[0], y + h, b[1]], [a[0], y + h, a[1]], [[0.5, 0.5], [0.5, 0.5], [0.5, 0.5], [0.5, 0.5]], [mx / l, 0, mz / l], tile, 0, 0, wc); B.tri([x, y + h, z], [a[0], y + h, a[1]], [b[0], y + h, b[1]], [0, 1, 0], tile, wc); } };
// world frame of polygon edge e: unit along-wall (ux,uz), outward normal (nx,nz), mid point (mx,mz), length
const eframe = (poly, e) => { const A = poly[e], B = poly[(e + 1) % poly.length], dx = B[0] - A[0], dy = B[1] - A[1], L = Math.hypot(dx, dy) || 1; return { L, ux: dx / L, uz: -dy / L, nx: dy / L, nz: dx / L, mx: (A[0] + B[0]) / 2, mz: -(A[1] + B[1]) / 2 }; };
const longestEdge = poly => { let be = 0, bl = 0; for (let e = 0; e < poly.length; e++) { const f = eframe(poly, e); if (f.L > bl) { bl = f.L; be = e; } } return be; };

const isConvex = poly => { let sg = 0; const n = poly.length; for (let i = 0; i < n; i++) { const a = poly[i], b = poly[(i + 1) % n], c = poly[(i + 2) % n], z = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]); if (Math.abs(z) < 1e-6) continue; if (sg && (z > 0) !== (sg > 0)) return false; sg = z; } return n >= 3 && n <= 10; };
const shrink = (poly, cx, cy, k) => poly.map(q => [cx + (q[0] - cx) * k, cy + (q[1] - cy) * k]);
// m31: projecting cornice: top face, fascia and soffit, 6 triangles per edge (one far mesh, no extra draw call)
function cornice(F, poly, y, wc, out = 0.32) {
  const flat = [[0.5, 0.5], [0.5, 0.5], [0.5, 0.5], [0.5, 0.5]];
  for (let e = 0; e < poly.length; e++) {
    const A = poly[e], B = poly[(e + 1) % poly.length], f = eframe(poly, e); if (f.L < 1.2) continue;
    const a2 = [A[0] + f.nx * out, -A[1] + f.nz * out], b2 = [B[0] + f.nx * out, -B[1] + f.nz * out];
    F.quad([A[0], y, -A[1]], [B[0], y, -B[1]], [b2[0], y - 0.05, b2[1]], [a2[0], y - 0.05, a2[1]], flat, [0, 1, 0], 'paint', 0, 0, [1.04, 1.04, 1.04]);
    F.quad([a2[0], y - 0.05, a2[1]], [b2[0], y - 0.05, b2[1]], [b2[0], y - 0.3, b2[1]], [a2[0], y - 0.3, a2[1]], flat, [f.nx, 0, f.nz], 'paint', 0, 0, wc);
    F.quad([a2[0], y - 0.3, a2[1]], [b2[0], y - 0.3, b2[1]], [B[0], y - 0.3, -B[1]], [A[0], y - 0.3, -A[1]], flat, [0, -1, 0], 'plain', 0, 0, [0.5, 0.5, 0.5]);
  }
}

// the roof surface: triangulated footprint at height y (world), uv in metres (one tile = 4 m)
function roofSurface(F, poly, y, wc, tile) {
  const tri = T.ShapeUtils.triangulateShape(poly.map(q => new T.Vector2(q[0], q[1])), []), k = 0.25;
  for (const [i, j, l] of tri) { const a = poly[i], b = poly[j], c = poly[l]; F.triUV([a[0], y, -a[1]], [b[0], y, -b[1]], [c[0], y, -c[1]], [0, 1, 0], tile, wc, [a[0] * k, a[1] * k], [b[0] * k, b[1] * k], [c[0] * k, c[1] * k]); }
}
// inner face of the parapet (roof level up to the coping) and the coping slab on top; roofY < topY
function parapetIn(F, poly, roofY, topY, wc) {
  const d = 0.24;
  for (let e = 0; e < poly.length; e++) {
    const A = poly[e], B = poly[(e + 1) % poly.length], f = eframe(poly, e); if (f.L < 0.4) continue;
    const a2 = [A[0] - f.nx * d, -A[1] - f.nz * d], b2 = [B[0] - f.nx * d, -B[1] - f.nz * d], flat = [[0.5, 0.5], [0.5, 0.5], [0.5, 0.5], [0.5, 0.5]];
    F.quad([a2[0], roofY, a2[1]], [b2[0], roofY, b2[1]], [b2[0], topY, b2[1]], [a2[0], topY, a2[1]], flat, [-f.nx, 0, -f.nz], 'parapet', 0, 0, wc);   // inner face (shaded)
    F.quad([A[0], topY, -A[1]], [B[0], topY, -B[1]], [b2[0], topY, b2[1]], [a2[0], topY, a2[1]], flat, [0, 1, 0], 'paint', 0, 0, [1.05, 1.05, 1.05]);   // coping
  }
}
// hip roof for a house: eaves a little proud of the walls, ridge point above the centre
function hipRoof(F, poly, cx, cy, yEave, rise, tile, wc) {
  let r = 0; for (const q of poly) r += Math.hypot(q[0] - cx, q[1] - cy); r /= poly.length;
  const k = 1 + 0.55 / Math.max(r, 1.5), P = poly.map(q => [cx + (q[0] - cx) * k, cy + (q[1] - cy) * k]), ap = [cx, yEave + rise, -cy], u = 0.25;
  for (let e = 0; e < P.length; e++) {
    const A = P[e], B = P[(e + 1) % P.length], a = [A[0], yEave, -A[1]], b = [B[0], yEave, -B[1]], L = Math.hypot(B[0] - A[0], B[1] - A[1]), sl = Math.hypot(Math.hypot(ap[0] - (a[0] + b[0]) / 2, ap[2] - (a[2] + b[2]) / 2), rise);
    let nx = (b[1] - a[1]) * (ap[2] - a[2]) - (b[2] - a[2]) * (ap[1] - a[1]), ny = (b[2] - a[2]) * (ap[0] - a[0]) - (b[0] - a[0]) * (ap[2] - a[2]), nz = (b[0] - a[0]) * (ap[1] - a[1]) - (b[1] - a[1]) * (ap[0] - a[0]); const nl = Math.hypot(nx, ny, nz) || 1; nx /= nl; ny /= nl; nz /= nl;
    if (ny < 0) { nx = -nx; ny = -ny; nz = -nz; }
    F.triUV(a, b, ap, [nx, ny, nz], tile, wc, [0, 0], [L * u, 0], [L * u / 2, sl * u]);
    F.quad([a[0], yEave - 0.3, a[2]], [b[0], yEave - 0.3, b[2]], [b[0], yEave, b[2]], [a[0], yEave, a[2]], [[0.5, 0.5], [0.5, 0.5], [0.5, 0.5], [0.5, 0.5]], [0, 0, 0].map((_, i) => [(B[1] - A[1]) / (L || 1), 0, (B[0] - A[0]) / (L || 1)][i]), 'plain', 0, 0, wc);   // fascia board
  }
}
// low-poly rounded crown (mango): three rings, 8 sides
function blob(F, x, y, z, r, wc) {
  const N = 8, ring = [[0.55, 0], [1.0, 0.5], [0.7, 0.95]], pt = (i, k) => [x + Math.cos(i / N * 6.2832) * r * ring[k][0], y + r * ring[k][1], z + Math.sin(i / N * 6.2832) * r * ring[k][0]], uv = [[0.5, 0.5], [0.5, 0.5], [0.5, 0.5], [0.5, 0.5]];
  for (let i = 0; i < N; i++) {
    for (let k = 0; k < 2; k++) { const a = pt(i, k), b = pt(i + 1, k), c = pt(i + 1, k + 1), d = pt(i, k + 1), mx = (a[0] + b[0] + c[0] + d[0]) / 4 - x, mz = (a[2] + b[2] + c[2] + d[2]) / 4 - z, l = Math.hypot(mx, mz) || 1; F.quad(a, b, c, d, uv, [mx / l * 0.8, 0.45, mz / l * 0.8], 'leaf', 0, 0, wc); }
    F.tri([x, y + r * 1.02, z], pt(i, 2), pt(i + 1, 2), [0, 1, 0], 'leaf', wc);
  }
}
// billboard on a steel frame facing outward from edge frame f (base at world y)
function billboard(F, f, y, w, h, legH, inset) {
  const cx = f.mx - f.nx * inset, cz = f.mz - f.nz * inset, hw = w / 2;
  for (const s of [-0.38, 0.38]) abox(F, cx + f.ux * w * s, y, cz + f.uz * w * s, 0.22, legH, 0.22, Math.atan2(f.uz, f.ux), DARKG);
  abox(F, cx, y + legH * 0.55, cz, w * 0.9, 0.16, 0.16, Math.atan2(f.uz, f.ux), DARKG);
  for (const sd of [1, -1]) {
    const o = 0.12 * sd, P = (sx, sy) => [cx + f.ux * hw * sx + f.nx * o, y + legH + h * sy, cz + f.uz * hw * sx + f.nz * o];
    F.quad(P(-1, 0), P(1, 0), P(1, 1), P(-1, 1), sd > 0 ? [[0, 0], [1, 0], [1, 1], [0, 1]] : [[1, 0], [0, 0], [0, 1], [1, 1]], [f.nx * sd, 0, f.nz * sd], 'billboard', 0.31, 0.9, [1, 1, 1]);
  }
  abox(F, cx, y + legH + h - 0.1, cz, w + 0.3, 0.2, 0.3, Math.atan2(f.uz, f.ux), DARKG); abox(F, cx, y + legH - 0.1, cz, w + 0.3, 0.2, 0.3, Math.atan2(f.uz, f.ux), DARKG);
}
// is (x,y) inside some OTHER building (map metres)? used so a yard wall does not run through a neighbour
function blocked(x, y, id) {
  for (const b of D.B) { if (b.id === id) continue; const bb = b.bb; if (bb && (x < bb[0] || x > bb[2] || y < bb[1] || y > bb[3])) continue; if (inPoly(x, y, b.p)) return true; }
  return false;
}
// small house: low compound wall round the plot with a steel gate, mango tree in a yard corner (far mesh; a few tris each)
function yard(F, poly, cx, cy, gy, id, S, rr, wallC) {
  let r = 0; for (const q of poly) r += Math.hypot(q[0] - cx, q[1] - cy); r /= poly.length;
  const k = 1 + 1.7 / Math.max(r, 2), P = poly.map(q => [cx + (q[0] - cx) * k, cy + (q[1] - cy) * k]);
  for (let i = 0; i < P.length; i++) { const a = P[i], b = P[(i + 1) % P.length]; for (const t of [0, 0.5]) if (blocked(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, id)) return; }
  const H = S.wall, flat = [[0.5, 0.5], [0.5, 0.5], [0.5, 0.5], [0.5, 0.5]], lite = wallC.map(v => Math.min(1, v * 0.95 + 0.04));
  let gate = -1, gl = 0;
  for (let e = 0; e < P.length; e++) { const f = eframe(P, e); if (f.L > gl) { gl = f.L; gate = e; } }
  for (let e = 0; e < P.length; e++) {
    const A = P[e], B = P[(e + 1) % P.length], f = eframe(P, e); if (f.L < 0.5) continue;
    F.quad([A[0], gy - 0.2, -A[1]], [B[0], gy - 0.2, -B[1]], [B[0], gy + H, -B[1]], [A[0], gy + H, -A[1]], [[0, 0], [f.L / 5, 0], [f.L / 5, 0.9], [0, 0.9]], [f.nx, 0, f.nz], 'paint', 0, 0, lite);
    F.quad([A[0], gy + H, -A[1]], [B[0], gy + H, -B[1]], [B[0] - f.nx * 0.25, gy + H, -B[1] - f.nz * 0.25], [A[0] - f.nx * 0.25, gy + H, -A[1] - f.nz * 0.25], flat, [0, 1, 0], 'paint', 0, 0, [1, 1, 1]);
    if (e === gate && f.L > 3.4) {   // steel gate with two piers
      const gw = 2.6, c = [f.mx + f.nx * 0.08, f.mz + f.nz * 0.08], ga = [c[0] - f.ux * gw / 2, c[1] - f.uz * gw / 2], gb = [c[0] + f.ux * gw / 2, c[1] + f.uz * gw / 2];
      F.quad([ga[0], gy, ga[1]], [gb[0], gy, gb[1]], [gb[0], gy + H + 0.25, gb[1]], [ga[0], gy + H + 0.25, ga[1]], [[0, 0], [1, 0], [1, 1], [0, 1]], [f.nx, 0, f.nz], 'gate', 0, 0, [1, 1, 1]);
      for (const sg of [-1, 1]) abox(F, c[0] + f.ux * (gw / 2 + 0.2) * sg, gy, c[1] + f.uz * (gw / 2 + 0.2) * sg, 0.42, H + 0.5, 0.42, Math.atan2(f.uz, f.ux), lite, 'paint');
    }
  }
  if (rr() < S.tree) {   // mango tree: trunk + dark rounded crown, in the yard corner nearest a random vertex
    const v = Math.floor(rr() * poly.length), tx = poly[v][0] + (P[v][0] - poly[v][0]) * 0.88, ty = poly[v][1] + (P[v][1] - poly[v][1]) * 0.88;
    if (!blocked(tx, ty, id) && inPoly(tx, ty, P)) { const hh = 2.0 + rr() * 1.0, rad = 1.0 + rr() * 0.6; cyl8(F, tx, gy, -ty, 0.2, hh, [1, 1, 1], 'bark'); blob(F, tx, gy + hh - 0.4, -ty, rad, LEAFCOL[Math.floor(rr() * LEAFCOL.length)]); }
  }
}
// rooftop clutter by type (far mesh): tanks, plant boxes, stair heads, dishes, parked cars, billboard frames. Heights/sizes are tidy: BGC roofs are kept clean.
function roofClutter(F, type, S, poly, cx, cy, roofY, rr, wallC, h, avoid) {
  const spot = (m = 1.9) => { for (let t = 0; t < 12; t++) { let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9; for (const q of poly) { x0 = Math.min(x0, q[0]); x1 = Math.max(x1, q[0]); y0 = Math.min(y0, q[1]); y1 = Math.max(y1, q[1]); } const x = x0 + rr() * (x1 - x0), y = y0 + rr() * (y1 - y0); if (inPoly(x, y, poly) && edgeDist(x, y, poly) > m && !(avoid && inPoly(x, y, avoid))) return [x, -y]; } return null; };
  const tank_ = () => { const p = spot(2.2); if (p) tank(F, p[0], roofY + 0.6, p[1], 0.9 + rr() * 0.4, 1.7, WHITE); };
  const stair = () => { const p = spot(2.6); if (p) abox(F, p[0], roofY, p[1], 2.4, 2.5, 2.2, rr() * 3, wallC, 'parapet'); };
  const plant = (n, big) => { for (let i = 0; i < n; i++) { const p = spot(2.4); if (!p) continue; const w = (big ? 3.4 : 1.8) + rr() * 1.2, d = big ? 1.8 : 1.2, ry = rr() * 3.1; abox(F, p[0], roofY, p[1], w, 1.3 + rr() * 0.8, d, ry, GREY); abox(F, p[0], roofY + 1.5, p[1], w * 0.7, 0.12, d * 0.8, ry, DARKG); } };
  const dish = () => { const p = spot(2.0); if (p) { abox(F, p[0], roofY, p[1], 0.1, 0.9, 0.1, 0, GREY); cyl8(F, p[0], roofY + 0.9, p[1], 0.5 + rr() * 0.3, 0.12, [0.88, 0.9, 0.9]); } };
  const be = longestEdge(poly), fr = eframe(poly, be);
  const legTank = () => { const p = spot(2.4); if (!p) return; const r = 0.9 + rr() * 0.35; for (const [dx, dz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) abox(F, p[0] + dx * r * 0.7, roofY, p[1] + dz * r * 0.7, 0.12, 1.2, 0.12, 0, DARKG); tank(F, p[0], roofY + 1.2, p[1], r, 1.5, WHITE); };   // m31: tank on a steel stand
  const shed = () => { const p = spot(2.6); if (p) { const ry = rr() * 3.1; abox(F, p[0], roofY, p[1], 3.2 + rr() * 1.4, 2.3, 2.6, ry, wallC, 'parapet'); abox(F, p[0], roofY + 2.3, p[1], 3.9, 0.14, 3.3, ry, TINCOL[Math.floor(rr() * TINCOL.length)], 'roofTin'); } };   // stair head / laundry shed with a tin lid
  if (type === 'shop') { if (rr() < S.tank) tank_(); if (rr() < 0.5) stair(); }
  else if (type === 'walkup') { if (rr() < S.tank) (rr() < 0.5 ? legTank : tank_)(); if (rr() < 0.35) tank_(); if (rr() < 0.6) (rr() < 0.5 ? shed : stair)(); if (rr() < 0.4) dish(); }
  else if (type === 'condo') { if (rr() < 0.6) legTank(); plant(1 + (rr() < 0.5 ? 1 : 0)); stair(); if (rr() < 0.4) dish(); }
  else if (type === 'tower') { plant(2, true); stair(); if (rr() < 0.4) abox(F, cx, roofY, -cy, 0.3, 4 + rr() * 6, 0.3, 0, DARKG); }
  else if (type === 'mall') { plant(2 + Math.floor(rr() * 3), true); if (rr() < S.billboard && fr.L > 12) billboard(F, fr, roofY, Math.min(fr.L * 0.5, 12), 4.2, 2.2, 1.6); stair(); if (rr() < 0.5) dish(); }
  else if (type === 'hotel') { plant(2, false); stair(); if (rr() < S.sign && fr.L > 8) billboard(F, fr, roofY, Math.min(fr.L * 0.55, 11), 2.6, 0.9, 1.4); }
  else if (type === 'carpark') {
    for (let i = 0; i < 3 + Math.floor(rr() * 4); i++) { const p = spot(2.6); if (!p) continue; const ry = Math.floor(rr() * 2) * 1.5708 + (rr() - 0.5) * 0.1, c = CARCOL[Math.floor(rr() * CARCOL.length)]; abox(F, p[0], roofY, p[1], 1.8, 0.75, 4.2, ry, c); abox(F, p[0], roofY + 0.75, p[1], 1.6, 0.6, 2.2, ry, [c[0] * 0.5, c[1] * 0.5, c[2] * 0.6]); }
    for (let i = 0; i < 3; i++) { const p = spot(1.8); if (p) abox(F, p[0], roofY, p[1], 0.12, 4.2, 0.12, 0, DARKG); }
    stair(); if (rr() < S.billboard && fr.L > 10) billboard(F, fr, roofY, Math.min(fr.L * 0.45, 9), 3.6, 2.0, 1.4);
  }
  else if (type === 'house') { if (rr() < 0.3) dish(); }
  // m45: roof dressing scaled to roof area so big roofs are never blank from a 40 m camera. Materials: tar-and-gravel membrane (dark),
  // tar repair patches (near black, matt), galvanised AC condensers (cool grey, dark fan grille), steel antenna masts, painted concrete
  // stair/plant boxes with rain-streak strips. Sun is warm white at noon (3 kWh-ish key light from above), so tops read light, patches dark.
  if (type !== 'house' && type !== 'carpark') {
    const ar = polyArea(poly), extra = Math.min(M45.max, Math.floor(ar / M45.perItem));
    for (let k = 0; k < extra; k++) {
      const r = rr(), p = spot(1.6); if (!p) continue;
      if (r < 0.34) {                      // tar patch
        abox(F, p[0], roofY + 0.02, p[1], 1.6 + rr() * 3.2, 0.03, 1.2 + rr() * 2.6, rr() * 3.1, M45.tar);
      } else if (r < 0.62) {               // AC condenser row: 2-4 units, fan grille on top
        const m = 2 + Math.floor(rr() * 3), ry = rr() * 3.1, c = Math.cos(ry), sn = Math.sin(ry);
        for (let a = 0; a < m; a++) { const o = (a - (m - 1) / 2) * 1.3, hh = 0.75 + rr() * 0.35; abox(F, p[0] + o * c, roofY, p[1] + o * sn, 0.95, hh, 0.8, ry, M45.ac); abox(F, p[0] + o * c, roofY + hh, p[1] + o * sn, 0.6, 0.05, 0.5, ry, DARKG); }
      } else if (r < 0.78) {               // antenna mast
        abox(F, p[0], roofY, p[1], 0.07, 4 + rr() * 5, 0.07, 0, DARKG); abox(F, p[0], roofY + 3 + rr() * 2, p[1], 1.0, 0.04, 0.04, rr() * 3, DARKG);
      } else if (r < 0.9) { tank_(); }
      else {                               // stair/plant bulkhead with a rain-streak strip
        const w = 2.2 + rr() * 1.4, d = 1.8 + rr(), h = 2.3 + rr() * 0.4, ry = rr() * 3.1;
        abox(F, p[0], roofY, p[1], w, h, d, ry, wallC, 'parapet'); abox(F, p[0], roofY + h, p[1], w + 0.3, 0.12, d + 0.3, ry, GREY);
      }
    }
  }
}
const M45 = { max: 1, perItem: 160, tar: [0.1, 0.1, 0.11], ac: [0.62, 0.65, 0.68] };

// ------------------------------------------------------------------ one building
const hashI = (a, b) => { let h = Math.imul(a ^ 0x9E3779B9, 2654435761) ^ Math.imul(b + 0x7F4A7C15, 1597334677); h ^= h >>> 15; h = Math.imul(h, 2246822519); h ^= h >>> 13; return (h >>> 0) / 4294967296; };
export const facadeStats = { m31: { setback: 0, hip: 0, tier: 0, kit: 0, slice: 0, built: 0 }, types: { shop: 0, walkup: 0, tower: 0, condo: 0, mall: 0, hotel: 0, carpark: 0, house: 0 } };
/** m31: seeded silhouette of a building: set-back (upper block steps in on a ledge) and a roof tier (crown / penthouse / shed). Same answer for the tile mesh and the far skyline. */
export function planShape({ id, poly, h, kit, type, slice }) {
  const R = mulberry32(Math.imul(id | 0 || 1, 0x27D4EB2F) ^ 0x5AE1), r = R(), r2 = R(), r3 = R(), q1 = R(), S = STYLES[type] || STYLES.shop, convex = isConvex(poly);
  let setback = null, tier = null;
  if (type === 'tower' && h >= 60) setback = { y1: h * 0.75, k: 0.7 };
  else if (!kit && convex && type !== 'house') {
    if (type === 'tower' && h >= 40 && r < 0.55) setback = { y1: h * 0.7, k: 0.78 };
    else if (type === 'condo' && h >= 20 && r < 0.68) setback = { y1: h * (0.6 + r2 * 0.18), k: 0.72 + r2 * 0.14 };
    else if (type === 'hotel' && h >= 20 && r < 0.7) setback = { y1: h * 0.7, k: 0.76 };
    else if (type === 'walkup' && h >= 12 && r < 0.5) setback = { y1: h - S.floorH * (r2 < 0.4 ? 2 : 1), k: 0.7 + r2 * 0.14 };
  }
  if (!slice && !kit && convex) {
    const kTop = setback ? setback.k : 1;
    if (polyArea(poly) * kTop * kTop > 90) tier = type === 'tower' ? (r3 < 0.65 ? { k: 0.55, hh: 4 + q1 * 6, tile: S.crown, lit: 0 } : null) : type === 'condo' ? (r3 < 0.7 ? { k: 0.5 + q1 * 0.25, hh: 3 + q1 * 3, tile: 'parapet', lit: 0 } : null) : type === 'hotel' ? (r3 < 0.35 ? { k: 0.6, hh: 3.4, tile: S.crown, lit: 0.9 } : null) : type === 'walkup' ? (r3 < 0.45 ? { k: 0.6, hh: 2.6, tile: 'tin', lit: 0 } : null) : null;
  }
  return { setback, tier };
}
export function polyArea(poly) { let a = 0; for (let k = 0; k < poly.length; k++) { const p = poly[k], q = poly[(k + 1) % poly.length]; a += p[0] * q[1] - q[0] * p[1]; } return Math.abs(a) / 2; }
const typeRng = id => mulberry32(Math.imul(id | 0 || 1, 2654435761) ^ 0xB5C1);
/** Which of the eight types a building gets (same answer every time: seeded by its id). */
export function facadeType(id, poly, h, tag) { return pickType(tag, h, polyArea(poly), typeRng(id)()); }
/** Sign sites of a building: every wall the street kit does not build (map metres) - the same walls addFacade gives a ground band. */
export function wallSites(poly, kit) {
  const out = [], n = poly.length;
  for (let e = 0; e < n; e++) { const A = poly[e], B = poly[(e + 1) % n], L = Math.hypot(B[0] - A[0], B[1] - A[1]); if (L < 0.2 || (kit && kit.edges.has(e))) continue; out.push({ ax: A[0], ay: A[1], bx: B[0], by: B[1], L, nx: (B[1] - A[1]) / L, nz: (B[0] - A[0]) / L }); }
  return out;
}
/** A pair of empty vertex buffers: one tile of the city fills one of these, then sinkMeshes() turns it into meshes. */
export function newSink() { return { far: new FBuf(), near: new FBuf() }; }
/** far = every wall + roof + clutter; near = ledges, balconies, canopies (only shown within ~110 m). Returns {far, near} Mesh (either may be null). */
export function sinkMeshes(sink) {
  const mat = material(), out = { far: null, near: null };
  if (sink.far.n) out.far = new T.Mesh(sink.far.geometry(), mat);
  if (sink.near.n) { out.near = new T.Mesh(sink.near.geometry(), mat); out.near.userData.noShadow = true; }
  return out;
}
export const sinkTris = sink => sink.far.tris + sink.near.tris;

/** Build every wall + the roof of one building into `sink`. poly: CCW map-metre footprint; h: total height; kit: streetkit plan (edges the kit builds are skipped);
 *  slice: inside the street-kit slice (keeps the old flat roof level, its roof clutter comes from detail.js).
 *  Returns { sites (sign sites on the ground band), pod (ground band height), type, setback: {y1, topPoly} | null, topY, roofY (world) } */
const PLINTH = [0.30, 0.30, 0.28];   // look3: weathered grey board-marked concrete (linear colour), the retaining plinth under a building on a hill - not the pastel of the wall above
const WALL_LOG = new URLSearchParams(location.search).has('walls') ? (window.__facadeLog = []) : null;   // look3: off in the normal game
export function addFacade({ id, poly, gy, h, kit, tag, cx, cy, sink, slice }) {
  const rng = typeRng(id);
  const type = pickType(tag, h, polyArea(poly), rng()), S = STYLES[type]; facadeStats.types[type]++;
  const F = sink.far, NB = sink.near, seed = rng(), wallC = lin(S.walls[Math.floor(rng() * S.walls.length)]);
  const gTile = S.ground[Math.floor(rng() * S.ground.length)], uTile = S.upper[Math.floor(rng() * S.upper.length)];
  const awnC = lin([0xc0122a, 0x0d5f8c, 0x0c7a4a, 0xd9541a, 0x6a1fc2, 0xe8a317, 0xb0306e][Math.floor(rng() * 7)]);
  const tower = type === 'tower', hotel = type === 'hotel', crowned = tower || hotel, house = type === 'house', carpark = type === 'carpark';
  const gH = Math.min(S.groundH, h), pod = h >= gH + 2 ? gH : h;
  const kitTop = kit ? kit.kitTop : 0;
  const sites = [], litGround = S.litGround || 0.7, litUp = S.litUpper;
  const n = poly.length;
  // m31: outside the slice every building gets seeded silhouette and variation (R2): set-backs, crown tiers, hip roofs, cornices, accent colours, bay width, window pattern per wall
  const fancy = true, roofX = !slice, R2 = mulberry32(Math.imul(id | 0 || 1, 0x85EBCA6B) ^ 0x51F7), convex = fancy && isConvex(poly);
  const jit = fancy ? 0.86 + R2() * 0.34 : 1, accC = lin(S.walls[Math.floor(R2() * S.walls.length)]), accMode = fancy && !tower && !carpark && !house && R2() < 0.5 ? (R2() < 0.55 ? 1 : 2) : 0;
  const shape = planShape({ id, poly, h, kit, type, slice }), setback = shape.setback;   // m31: the same plan drives the far skyline proxy (skyline.js), so a tower does not change shape when its tile streams in
  const yWallTop = setback ? setback.y1 : h;
  { const M = facadeStats.m31; M.built++; if (setback) M.setback++; if (kit) M.kit++; if (slice) M.slice++; }

  const edgeBand = (A, B, ya, yb, tile, bayW, tileBays, floorH, tileFloors, lit, e, wc = wallC) => {
    const L = Math.hypot(B[0] - A[0], B[1] - A[1]); if (L < 0.2 || yb - ya < 0.1) return;
    const dx = B[0] - A[0], dy = B[1] - A[1], nx = dy / L, nz = dx / L; let fl = floorH ? Math.max(1, Math.round((yb - ya) / floorH)) : 1;
    let nb = Math.max(1, Math.round(L / bayW));
    // look3 (walls.py 'squeezed_window'): a wall under 0.6 of a bay used to squeeze one whole bay into it (windows half width). Now an upper floor of such a wall under 6 m is blank painted render
    // (a narrow end wall is exactly that in real life) and a shop front is cropped at the wall edge at its true scale instead of being squashed.
    if (L >= 1.5 && L < 0.6 * bayW) { if (floorH && L < 6) tile = 'paint'; else nb = L / bayW; }   // under 6 m: a blank narrow end wall; wider: the tile is cropped at its true scale
    if (floorH && yb - ya < 0.7 * floorH) fl = (yb - ya) / floorH;   // a band thinner than a floor (a mall's 2.5 m top strip) is cropped at the true floor scale, not squashed to one whole floor
    if (WALL_LOG) WALL_LOG.push({ id, e, A, B, L, ya, yb, tile, bayW, tileBays, floorH, tileFloors, nb, fl, lit, gy });   // look3: ?walls=1 - check/walls.py reads every band (stretch, density, ground-floor tile)
    const u1 = nb / tileBays - 1e-4, v1 = floorH ? fl / tileFloors - 1e-4 : 0.9999;
    const t = L < 1.5 ? 'plain' : tile, uu = L < 1.5 ? [0.5, 0.5, 0.5, 0.5] : [0, u1, u1, 0], vv = L < 1.5 ? [0.5, 0.5, 0.5, 0.5] : [0, 0, v1, v1];
    F.quad([A[0], gy + ya, -A[1]], [B[0], gy + ya, -B[1]], [B[0], gy + yb, -B[1]], [A[0], gy + yb, -A[1]], [[uu[0], vv[0]], [uu[1], vv[1]], [uu[2], vv[2]], [uu[3], vv[3]]], [nx, 0, nz], t, (seed + e * 0.137) % 1, lit, wc);
  };
  // ---- the walls: ground band, (podium), upper floors, crown / parapet ----
  for (let e = 0; e < n; e++) {
    const A = poly[e], B = poly[(e + 1) % n], L = Math.hypot(B[0] - A[0], B[1] - A[1]); if (L < 0.2) continue;
    let y0 = -0.4, kitEdge = false;
    if (kit && kit.edges.has(e)) { if (!kit.tower) continue; kitEdge = true; y0 = Math.max(y0, kit.kitTop); }
    const dx = B[0] - A[0], dy = B[1] - A[1], nx = dy / L, nz = dx / L;
    if (!kitEdge) {
      sites.push({ ax: A[0], ay: A[1], bx: B[0], by: B[1], L, nx, nz });
      if (!kit) { let lo = 0; const k = Math.max(2, Math.ceil(L / 2)); for (let i = 0; i <= k; i++) lo = Math.min(lo, ground(A[0] + (B[0] - A[0]) * i / k, A[1] + (B[1] - A[1]) * i / k) - gy);
        if (lo < y0 - 0.12) edgeBand(A, B, Math.max(lo - 0.3, y0 - 9), y0 + 0.02, 'paint', 6.6, 2, 3.0, 2, 0, e + 120, PLINTH); }   // look3: painted-concrete plinth down to the lowest ground under this wall (no slit of sky under a building on a hill)
      edgeBand(A, B, y0, pod, gTile, S.bay * S.groundBays, S.groundBays, 0, 1, litGround, e);
    }
    if (h > pod) {
      let ya = Math.max(pod, y0);
      if (tower && !kitEdge && h > pod + S.podiumH + 6) { edgeBand(A, B, ya, ya + S.podiumH, S.podium, S.bay * S.tileBays, S.tileBays, S.podiumH, 1, litUp * 0.8, e); ya += S.podiumH; }
      if (type === 'condo' && !kitEdge && h > pod + S.podiumFloors * S.floorH + 8) { edgeBand(A, B, ya, ya + S.podiumFloors * S.floorH, S.podium, S.bay * S.tileBays, S.tileBays, S.floorH, 2, 0.15, e); ya += S.podiumFloors * S.floorH; }
      const topBand = crowned ? Math.min(S.crownH, (yWallTop - ya) * 0.5) : S.parapet;
      const yu = yWallTop - topBand;
      const upTile = carpark && e % 2 === 0 ? S.louvre : (fancy && S.upper.length > 1 && hashI(id, e) < 0.3 ? S.upper[Math.floor(hashI(e, id) * S.upper.length)] : uTile);   // car park: every other wall is a louvre screen; elsewhere some walls use a second window pattern
      const bw = S.bay * S.tileBays * jit;
      if (yu > ya + 0.5) {
        if (accMode === 1 && yu - ya > 3.2 * S.floorH) { const yc = yu - 2 * S.floorH; edgeBand(A, B, ya, yc, upTile, bw, S.tileBays, S.floorH, S.tileFloors, litUp, e); edgeBand(A, B, yc, yu, upTile, bw, S.tileBays, S.floorH, S.tileFloors, litUp, e, accC); }   // top two floors in a second paint colour
        else edgeBand(A, B, ya, yu, upTile, bw, S.tileBays, S.floorH, S.tileFloors, litUp, e, accMode === 2 && e % 2 === 1 ? accC : wallC);   // two-tone: alternate walls in the second colour
      }
      if (yWallTop > Math.max(ya, yu)) edgeBand(A, B, Math.max(ya, yu), yWallTop, crowned ? S.crown : 'parapet', S.bay * 4, 4, 0, 1, hotel ? S.litCrown : 0, e);
    }
  }
  let topPoly = poly, topY = h > pod ? yWallTop : pod;
  if (setback) {   // upper tower steps in: full curtain + crown on a smaller footprint
    topPoly = shrink(poly, cx, cy, setback.k); topY = h;
    const deckY = gy + setback.y1 - 0.5; roofSurface(F, poly, deckY, ROOFCOL[Math.floor(R2() * ROOFCOL.length)], 'roofTar'); parapetIn(F, poly, deckY, gy + setback.y1 - 0.02, wallC);   // m31: the ledge the upper block stands on (it was open)
    for (let e = 0; e < n; e++) {
      const A = topPoly[e], B = topPoly[(e + 1) % n], yu = h - (crowned ? S.crownH : S.parapet);
      edgeBand(A, B, setback.y1, yu, uTile, S.bay * S.tileBays * jit, S.tileBays, S.floorH, S.tileFloors, litUp, e + 50, accMode === 1 ? accC : wallC); edgeBand(A, B, yu, h, crowned ? S.crown : 'parapet', S.bay * 4, 4, 0, 1, 0, e + 50);
    }
  }
  // ---- roof: dark surface set below the parapet, inner parapet face + coping, clutter by type (slice buildings keep the old flat level; detail.js dresses them) ----
  const rr = mulberry32(Math.imul(id | 0 || 1, 0x9E3779B1) ^ 0x7A11C), roofBase = gy + topY;
  let roofY = roofBase;
  if (house) {
    const rt = S.roofs[Math.floor(rr() * S.roofs.length)], col = rt === 'roofTin' ? TINCOL[Math.floor(rr() * TINCOL.length)] : TILECOL[Math.floor(rr() * TILECOL.length)];
    hipRoof(F, poly, cx, cy, roofBase, S.rise + rr() * 0.6, rt, col);
    if (!slice && h > 2.5) yard(F, poly, cx, cy, gy, id, S, rr, wallC);
  } else if (roofX && !kit && convex && !setback && h <= 20 && n <= 8 && ((type === 'shop' && R2() < 0.55) || (type === 'walkup' && R2() < 0.3))) {
    facadeStats.m31.hip++; hipRoof(F, poly, cx, cy, roofBase, 1.1 + R2() * 1.1, 'roofTin', TINCOL[Math.floor(R2() * TINCOL.length)]);   // m31: painted corrugated tin hip roof, sari-sari / old walk-up silhouette
    cornice(F, poly, roofBase - 0.02, wallC, 0.12);
  } else if (h > pod || h > 2.5) {
    const raise = crowned ? 0.7 : Math.max(0.6, (S.parapet || 1) * 0.75), lower = !slice && topY - raise > pod;
    const tin = (type === 'shop' || type === 'walkup') && rr() < 0.22;
    const rc = tin ? TINCOL[Math.floor(rr() * TINCOL.length)] : ROOFCOL[Math.floor(rr() * ROOFCOL.length)];
    if (lower) { roofY = roofBase - raise; roofSurface(F, topPoly, roofY, rc, tin ? 'roofTin' : 'roofTar'); parapetIn(F, topPoly, roofY, roofBase - 0.02, wallC); }
    else roofSurface(F, topPoly, roofY, rc, tin ? 'roofTin' : 'roofTar');
    if (slice) { if (!tower && h > 2.5) { if (rr() < (S.tank || 0.5) * 0.7) tank(F, cx + (rr() - 0.5) * 3, roofY + 0.6, -cy + (rr() - 0.5) * 3, 0.9 + rr() * 0.4, 1.7, WHITE); if (rr() < 0.5) obox(F, cx + (rr() - 0.5) * 4, roofY, -cy + (rr() - 0.5) * 4, 1, 0, 0, 1, 2.2, 2.4, 2.2, 'parapet', wallC); } }
    else {
      let avoid = null;
      if (shape.tier) {   // m31: crown tier / penthouse on the roof: a smaller block, its own roof, set apart from the clutter
        const tier = shape.tier;
        if (tier) {
          facadeStats.m31.tier++;
          const tier_ = tier, tp = shrink(topPoly, cx, cy, tier_.k); avoid = shrink(topPoly, cx, cy, Math.min(0.95, tier.k + 0.18));
          for (let e = 0; e < tp.length; e++) edgeBand(tp[e], tp[(e + 1) % tp.length], roofY - gy, roofY - gy + tier.hh, tier.tile, S.bay * 3, 3, 0, 1, tier.lit, e + 80);
          roofSurface(F, tp, roofY + tier.hh, ROOFCOL[Math.floor(R2() * ROOFCOL.length)], 'roofTar'); cornice(F, tp, roofY + tier.hh, wallC, 0.18);
          if (tower && R2() < 0.5) { const m = 3 + R2() * 5; abox(F, cx, roofY + tier.hh, -cy, 0.28, m, 0.28, 0, DARKG); }
        }
      }
      roofClutter(F, type, S, topPoly, cx, cy, roofY, rr, wallC, h, avoid);
      if (!crowned && !tower) cornice(F, topPoly, roofBase - 0.02, wallC);   // m31: projecting cornice under the parapet
    }
  }
  // ---- near detail: real depth ----
  let front = -1, fd = 1e9;   // the wall that looks onto the nearest street: canopies, porte-cochere and ramps go there
  if (type === 'mall' || type === 'hotel' || type === 'carpark') for (let e = 0; e < n; e++) { const f = eframe(poly, e); if (f.L < 6) continue; const d = roadDist(poly[e][0] + (poly[(e + 1) % n][0] - poly[e][0]) / 2 + f.nx * 8, poly[e][1] + (poly[(e + 1) % n][1] - poly[e][1]) / 2 - f.nz * 8) - f.L * 0.02; if (d < fd) { fd = d; front = e; } }
  nearDetail(NB, poly, gy, pod, yWallTop, S, type, kit, rng, wallC, awnC, gTile, h, front);
  return { sites, pod, type, setback: setback ? { y1: setback.y1, topPoly } : null, topY, kitTop, roofY };
}

function nearDetail(NB, poly, gy, pod, yTop, S, type, kit, rng, wallC, awnC, gTile, h, front) {
  const n = poly.length, ALU = [0.55, 0.58, 0.6], DARK = [0.4, 0.4, 0.42];
  if (type === 'house') return;   // the yard and roof are in the far mesh
  for (let e = 0; e < n; e++) {
    if (NB.tris > NEAR_TRIS) return;
    const A = poly[e], B = poly[(e + 1) % n], dx = B[0] - A[0], dy = B[1] - A[1], L = Math.hypot(dx, dy); if (L < 3.5) continue;
    const kitEdge = kit && kit.edges.has(e); if (kitEdge && !kit.tower) continue;
    const ux = dx / L, uz = -dy / L, nx = dy / L, nz = dx / L, at = t => [A[0] + dx * t / L, -(A[1] + dy * t / L)];   // point at t metres along the edge (world x, z)
    const y0 = kitEdge ? kit.kitTop : pod, floors = Math.max(0, Math.round((yTop - y0) / S.floorH)), fh = floors ? (yTop - y0 - (S.parapet || 0)) / Math.max(1, floors - (S.parapet ? 0 : 0)) : S.floorH;
    const mid = at(L / 2);
    // road1: a canopy that would reach within 0.6 m of any carriageway is left off (road_clear.py: nothing of a building may stand in the road + 0.5 m)
    const roomFor = (t, w, d) => { for (const k of [-1, 0, 1]) { const q = at(Math.max(0, Math.min(L, t + k * w / 2))); if (roadDist(q[0] + nx * d, -(q[1] + nz * d)) < 0.6) return false; } return true; };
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
      if (!kitEdge) for (let f = 1; f < floors; f++) slab(pod + f * fh - 0.1, 0.14, 0.16, 'paint', wallC);   // m31: string courses between the shop floors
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
    } else if (type === 'mall') {
      if (!kitEdge && e === front && roomFor(L / 2, Math.min(L - 2, 11), 4.2)) {   // entrance canopy: aluminium slab on two slim columns, over the middle of the glazed front; a ledge under the sign band
        const w = Math.min(L - 2, 11), p = at(L / 2), cy0 = 4.7;
        obox(NB, p[0], gy + cy0, p[1], ux, uz, nx, nz, w, 0.34, 4.2, 'alu', ALU);
        for (const sg of [-1, 1]) { const q = at(L / 2 + sg * (w / 2 - 0.5)); obox(NB, q[0] + nx * 3.7, gy + 0, q[1] + nz * 3.7, ux, uz, nx, nz, 0.3, cy0, 0.3, 'alu', ALU); }
        slab(pod - 0.05, 0.35, 0.3, 'paint', wallC);
        for (let t = 0.8; t < L - 0.5; t += 7) { const q = at(t); obox(NB, q[0], gy + 0.15, q[1], ux, uz, nx, nz, 0.25, pod - 0.2, 0.2, 'alu', ALU); }   // mullion fins on the glazing
      }
      for (let f = 1; f < floors; f++) slab(y0 + f * fh - 0.1, 0.2, 0.22, 'paint', wallC);
    } else if (type === 'hotel') {
      for (let f = 0; f <= floors; f++) slab(y0 + f * fh - 0.08, 0.14, 0.14, 'paint', wallC);   // floor ledges on the regular grid
      if (!kitEdge && e === front && roomFor(L / 2, Math.min(L - 1.5, 9), 6.5)) {   // porte-cochere: deep canopy on four slim columns, lit underside
        const w = Math.min(L - 1.5, 9), p = at(L / 2), cy0 = 4.4, d = 6.5;
        obox(NB, p[0], gy + cy0, p[1], ux, uz, nx, nz, w, 0.45, d, 'alu', [0.7, 0.66, 0.58]);
        for (const sg of [-1, 1]) for (const dd of [d - 0.4, 2.4]) { const q = at(L / 2 + sg * (w / 2 - 0.35)); obox(NB, q[0] + nx * dd, gy, q[1] + nz * dd, ux, uz, nx, nz, 0.32, cy0, 0.32, 'alu', [0.8, 0.76, 0.66]); }
      }
      for (let t = 1; t < L - 0.5; t += S.bay * S.tileBays) { const p = at(t); obox(NB, p[0], gy + y0, p[1], ux, uz, nx, nz, 0.16, Math.min(yTop - y0, 36), 0.16, 'paint', wallC); }
    } else if (type === 'carpark') {
      if (e === front && !kitEdge && floors > 0) {   // ramp: an inclined slab with a solid kerb, climbing the face from the ground deck to the top
        const t0 = 0.8, t1 = Math.min(L - 0.8, 12), rise = Math.min(yTop - y0 - 1.5, fh * floors * 0.7), a = at(t0), b = at(t1), P = (q, y, o) => [q[0] + nx * o, gy + y, q[1] + nz * o];
        NB.quad(P(a, y0 + 0.2, 0.35), P(b, y0 + 0.2 + rise, 0.35), P(b, y0 + 1.35 + rise, 0.35), P(a, y0 + 1.35, 0.35), [[0.5, 0.5], [0.5, 0.5], [0.5, 0.5], [0.5, 0.5]], [nx, 0, nz], 'paint', 0, 0, wallC);
        NB.quad(P(a, y0 + 1.35, 0.35), P(b, y0 + 1.35 + rise, 0.35), P(b, y0 + 1.35 + rise, 0.0), P(a, y0 + 1.35, 0.0), [[0.5, 0.5], [0.5, 0.5], [0.5, 0.5], [0.5, 0.5]], [0, 1, 0], 'paint', 0, 0, wallC);
      }
      for (let f = 0; f <= floors; f++) slab(y0 + f * fh - 0.05, 0.14, 0.2, 'paint', wallC);
    } else if (type === 'tower') {
      const up = Math.min(yTop, 60);
      for (let t = 0.5; t < L - 0.3; t += S.bay * S.tileBays / 2) { const p = at(t); obox(NB, p[0], gy + y0, p[1], ux, uz, nx, nz, 0.2, up - y0, 0.22, 'alu', ALU); }   // mullion fins, full height
      for (let f = 0; f < floors && y0 + f * fh < 36; f++) slab(y0 + f * fh + fh * 0.7, 0.1, 0.4, 'alu', ALU);   // spandrel bands
      if (!kitEdge && e % 2 === 0 && roomFor(L / 2, Math.min(L - 1, 9), 3.0)) { const p = at(L / 2); obox(NB, p[0], gy + 4.6, p[1], ux, uz, nx, nz, Math.min(L - 1, 9), 0.28, 3.0, 'paint', [0.75, 0.75, 0.78]); }   // lobby canopy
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

export const NEAR_RADIUS = NEAR_R;   // the near-detail mesh of a tile is shown only while the camera is this close (m)
