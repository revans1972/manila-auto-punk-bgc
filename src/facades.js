// Facade textures and materials for the night towers (card m02).
// Cost is O(variants): one canvas texture and one MeshStandardMaterial per variant, created lazily once and
// shared by every building of that variant. No Math.random: window patterns come from mulberry32 seeded by
// the variant index, so they are byte-identical across reloads and frames.
import * as T from '../vendor/three.module.min.js';
import { litWarmWhite, litCyan, litMagenta } from './palette/night.js';

export const FACADE_VARIANTS = 4;
const TILE_M = 8;            // one texture repeat covers 8 m x 8 m of wall
const TEX_PX = 512;          // canvas size
const COLS = 4, ROWS = 4;    // window cells per tile: 2 m pitch
const CELL = TEX_PX / COLS;
const WIN_W = 56, WIN_H = 76;

// per-variant look: lit density, and which lit colours it mixes (indices into LIT)
const LIT = [litWarmWhite, litCyan, litMagenta];
const VARIANT = [
  { lit: 0.12, mix: [0, 0, 1] },
  { lit: 0.20, mix: [0, 1, 1] },
  { lit: 0.28, mix: [0, 1, 2] },
  { lit: 0.16, mix: [0, 0, 2] },
];

// mulberry32: tiny seeded PRNG, pure function of the seed
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const hex = c => '#' + c.toString(16).padStart(6, '0');

// Deterministic facade variant for a building, from its index only (stable run to run).
export function variantForBuilding(index) {
  return Math.floor(mulberry32(0x51ED00 + index)() * FACADE_VARIANTS);
}

const textures = new Map();   // variant -> CanvasTexture (painted once)
const materials = new Map();  // variant -> MeshStandardMaterial (created once)

function paintVariant(v) {
  const cfg = VARIANT[v];
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = TEX_PX;
  const g = canvas.getContext('2d');
  const rnd = mulberry32(v + 1);            // seed keyed only by variant index
  g.fillStyle = '#0c0a16';                  // dark concrete between windows
  g.fillRect(0, 0, TEX_PX, TEX_PX);
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
    const x = c * CELL + (CELL - WIN_W) / 2, y = r * CELL + (CELL - WIN_H) / 2;
    const roll = rnd(), pick = rnd(), shade = rnd();
    if (roll < cfg.lit) {
      g.fillStyle = hex(LIT[cfg.mix[Math.floor(pick * cfg.mix.length)]]);
    } else {
      const k = 18 + Math.floor(shade * 14);  // dark glass, slight variation
      g.fillStyle = `rgb(${k},${k + 6},${k + 22})`;
    }
    g.fillRect(x, y, WIN_W, WIN_H);
  }
  const tex = new T.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = T.RepeatWrapping;
  tex.colorSpace = T.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

export function facadeTexture(v) {
  let t = textures.get(v);
  if (!t) { t = paintVariant(v); textures.set(v, t); }
  return t;
}

export function facadeMaterial(v) {
  let m = materials.get(v);
  if (!m) {
    const tex = facadeTexture(v);
    m = new T.MeshStandardMaterial({
      color: 0x2a2638,          // dark base
      map: tex,
      emissive: 0xffffff,       // lit windows glow through the emissive map
      emissiveMap: tex,
      emissiveIntensity: 1.6,
      roughness: 0.8,           // matte: facades do not mirror the sky
      metalness: 0,
    });
    materials.set(v, m);
  }
  return m;
}

// Scale ExtrudeGeometry UVs (metres) to texture tiles. Call once per building geometry.
export function tileUVs(geo) {
  const uv = geo.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / TILE_M, uv.getY(i) / TILE_M);
  uv.needsUpdate = true;
  return geo;
}

export function facadeMaterialCount() { return materials.size; }
