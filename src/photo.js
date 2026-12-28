// Photo facades (card photo). Textures live in game/tex/ (made by tools/prep_tex.py from our own GPU stills);
// game/tex/index.js lists them: {name, kind: office|condo|mid|old|shop, wm, hm (metres one tile covers), w, h}.
// One material per texture, shared by every building that uses it: map = daytime photo, emissiveMap = night
// light map (lit windows on the real window panes), emissiveIntensity driven by lightsOn() via registerLight.
import * as T from '../vendor/three.module.min.js';
import { registerLight, onTick } from './daycycle.js';
import { SETTINGS } from './settings.js';
import { weather } from './weather.js';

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
      roughness: 0.85, metalness: 0, vertexColors: true,   // m20: per-building glass tint + reflection patches come from vertex colours (white = unchanged)
    });
    registerLight(m, e.kind === 'shop' ? 2.0 : 1.7);
    addDirt(m, e);
    onTick(st => { m.color.copy(st.facadeColor).multiplyScalar(DAY_GAIN); m.color.r = Math.max(m.color.r, NIGHT_FLOOR[0]); m.color.g = Math.max(m.color.g, NIGHT_FLOOR[1]); m.color.b = Math.max(m.color.b, NIGHT_FLOOR[2]); });
    mats.set(e.name, m);
  }
  return m;
}

// dirt at the base of the shop podium, patchy roughness, a splash line when it rains (card wet)
function addDirt(m, e) {
  const D = SETTINGS.dirt, shop = e.kind === 'shop', wet = { value: 0 };
  onTick(() => { wet.value = weather.wet; });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uWetF = wet; sh.uniforms.uDirt = { value: new T.Vector4(shop ? D.baseHeight : 0, D.strength, e.wm, e.hm) };
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
      uniform float uWetF; uniform vec4 uDirt; float dirtK = 0.0, splash = 0.0;
      float h2( vec2 p ) { p = fract( p * vec2( 123.34, 456.21 ) ); p += dot( p, p + 45.32 ); return fract( p.x * p.y ); }
      float vn( vec2 p ) { vec2 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f ); return mix( mix( h2( i ), h2( i + vec2( 1, 0 ) ), f.x ), mix( h2( i + vec2( 0, 1 ) ), h2( i + vec2( 1 ) ), f.x ), f.y ); }`)
      .replace('#include <map_fragment>', `#include <map_fragment>
        {
          vec2 mp = vMapUv * uDirt.zw;                       // metres across / up the wall
          float n = vn( mp * vec2( 1.3, 2.2 ) ) * 0.6 + vn( mp * vec2( 5.0, 7.0 ) ) * 0.4;
          float hgt = uDirt.x > 0.0 ? max( mp.y, 0.0 ) : 99.0;
          dirtK = ( 1.0 - smoothstep( 0.0, uDirt.x * ( 0.6 + 0.8 * n ), hgt ) ) * uDirt.y * ( uDirt.x > 0.0 ? 1.0 : 0.0 );
          splash = uDirt.x > 0.0 ? ( 1.0 - smoothstep( 0.0, 0.9 + 0.5 * n, hgt ) ) * uWetF : 0.0;
          diffuseColor.rgb *= 1.0 - dirtK * 0.75 - 0.25 * splash - 0.12 * uWetF * ( 1.0 - dirtK );
        }`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = clamp( roughnessFactor + ( vn( vMapUv * uDirt.zw * 0.9 ) - 0.5 ) * 0.3 + dirtK * 0.1 - uWetF * 0.22 + splash * 0.15, 0.1, 1.0 );`);
  };
}

export function photoMaterialCount() { return mats.size; }

// pick a texture entry from a group by a 0..1 roll
export function pick(group, roll) { const g = groupOf[group]; return g.length ? g[Math.floor(roll * g.length) % g.length] : null; }
