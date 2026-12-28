// Photo facades (card photo). Textures live in game/tex/ (made by tools/prep_tex.py from our own GPU stills);
// game/tex/index.js lists them: {name, kind: office|condo|mid|old|shop, wm, hm (metres one tile covers), w, h}.
// One material per texture, shared by every building that uses it: map = daytime photo, emissiveMap = night
// light map (lit windows on the real window panes), emissiveIntensity driven by lightsOn() via registerLight.
import * as T from '../vendor/three.module.min.js';
import { registerLight, onTick } from './daycycle.js';

const loader = new T.TextureLoader();
const mats = new Map();
export const TEX = (window.BGC && window.BGC.tex) || [];
const byKind = {};
TEX.forEach(e => (byKind[e.kind] = byKind[e.kind] || []).push(e));

export const groupOf = {
  tall: [...(byKind.office || []), ...(byKind.condo || [])],
  mid: byKind.mid || [],
  low: byKind.old || [],
  shop: byKind.shop || [],
};

function load(url, srgb = true) {
  const t = loader.load(url);
  t.wrapS = t.wrapT = T.MirroredRepeatWrapping;   // mirrored repeat hides the seams
  t.colorSpace = srgb ? T.SRGBColorSpace : T.NoColorSpace;
  t.anisotropy = 4;
  return t;
}

const NIGHT_FLOOR = [0.06, 0.055, 0.08];  // street glow: photos stay faintly readable after dark
const DAY_GAIN = 2.2;   // palette facadeColor is a grey tint (0x6a6878 at noon); photos need it near white

export function photoMaterial(e) {
  let m = mats.get(e.name);
  if (!m) {
    m = new T.MeshStandardMaterial({
      color: 0xffffff, map: load(`tex/${e.name}.jpg`),
      emissive: 0xffffff, emissiveMap: load(`tex/${e.name}_light.jpg`), emissiveIntensity: 0,
      roughness: 0.85, metalness: 0,
    });
    registerLight(m, e.kind === 'shop' ? 2.0 : 1.7);
    onTick(st => { m.color.copy(st.facadeColor).multiplyScalar(DAY_GAIN); m.color.r = Math.max(m.color.r, NIGHT_FLOOR[0]); m.color.g = Math.max(m.color.g, NIGHT_FLOOR[1]); m.color.b = Math.max(m.color.b, NIGHT_FLOOR[2]); });
    mats.set(e.name, m);
  }
  return m;
}

export function photoMaterialCount() { return mats.size; }

// pick a texture entry from a group by a 0..1 roll
export function pick(group, roll) { const g = groupOf[group]; return g.length ? g[Math.floor(roll * g.length) % g.length] : null; }
