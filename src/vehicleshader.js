// look1 VEHICLE SURFACES (shader patch shared by every vehicle material, no extra triangles, no textures to load).
// MATERIAL paint   : clear-coated automotive paint. Orange-peel micro-normal (breaks up the perfect CG mirror, fades with distance so it never shimmers),
//                    road dirt and mud spray that collects LOW on the body (heavier near the sills and wheel arches), fine pale scuffs low down.
// MATERIAL matte   : rubber, cloth, seats: the same low dirt (dust on tyres and lower body), slightly wet-dark in rain.
// MATERIAL metal   : chrome / alloy: faint smudged roughness variation so it is not a perfect mirror.
// LIGHT            : reflections come from the sky-derived environment map (skyenv.js); in rain the paint darkens and gets glossier, the dirt turns to mud.
// CAMERA           : judged from the chase camera 8-14 m behind; the micro detail fades out beyond ~22 m.
// Object-space position (the model is built in metres, y = 0 at the tyres), so the dirt line sits at the same height on every vehicle.
import * as T from '../vendor/three.module.min.js';

export const LOOK_U = { uWet: { value: 0 }, uDropK: { value: 0 } };   // rain2: uDropK = 1 on the computer tier (windscreen drops, vehicles.js glass)   // 0..1 rain, set by vehicles.js each tick

const COMMON = `
varying vec3 lkP; varying vec3 lkNrm; uniform float uWet;
float lkH( vec3 p ) { p = fract( p * 0.3183099 + 0.1 ); p *= 17.0; return fract( p.x * p.y * p.z * ( p.x + p.y + p.z ) ); }
float lkN( vec3 x ) { vec3 i = floor( x ), f = fract( x ); f = f * f * ( 3.0 - 2.0 * f );
  return mix( mix( mix( lkH( i ), lkH( i + vec3( 1, 0, 0 ) ), f.x ), mix( lkH( i + vec3( 0, 1, 0 ) ), lkH( i + vec3( 1, 1, 0 ) ), f.x ), f.y ),
              mix( mix( lkH( i + vec3( 0, 0, 1 ) ), lkH( i + vec3( 1, 0, 1 ) ), f.x ), mix( lkH( i + vec3( 0, 1, 1 ) ), lkH( i + vec3( 1, 1, 1 ) ), f.x ), f.y ), f.z ); }
`;

const KINDS = {
  paint: { dirt: 0.78, dirtTop: 0.62, peel: 0.055, scuff: 1.0, rough: 0.5 },
  paintworn: { dirt: 1.05, dirtTop: 0.8, peel: 0.055, scuff: 1.0, rough: 0.55, wear: true, lowTop: 1.2 },   // look2b: the working jeepneys and tricycles - faded, streaked, rusting low down
  matte: { dirt: 0.55, dirtTop: 0.5, peel: 0.0, scuff: 0.0, rough: 0.25 },
  metal: { dirt: 0.25, dirtTop: 0.3, peel: 0.0, scuff: 0.0, rough: 0.1 },
};

/** call from material.onBeforeCompile (or after another patch): vehicleLookShader(shader, 'paint' | 'matte' | 'metal') */
export function vehicleLookShader(sh, kind) {
  const K = KINDS[kind]; sh.uniforms.uWet = LOOK_U.uWet;
  sh.vertexShader = sh.vertexShader.replace('void main() {', 'varying vec3 lkP;\nvarying vec3 lkNrm;\nvoid main() {').replace('#include <begin_vertex>', '#include <begin_vertex>\n  lkP = transformed; lkNrm = objectNormal;');
  sh.fragmentShader = sh.fragmentShader.replace('void main() {', COMMON + '\nfloat lkDirt = 0.0, lkBead = 0.0;\nvoid main() {')
    .replace('#include <color_fragment>', `#include <color_fragment>
  {
    float low = 1.0 - smoothstep( 0.04, ${(K.lowTop || 0.78).toFixed(2)}, lkP.y );                                   // spray collects low on the body
    float g = lkN( lkP * 4.0 ) * 0.55 + lkN( lkP * 19.0 ) * 0.3 + lkN( lkP * 61.0 ) * 0.15;
    lkDirt = clamp( low * ( 0.4 + 1.0 * g ) - 0.04, 0.0, 1.0 ) * ${K.dirt.toFixed(2)};
    lkDirt += ( 1.0 - low ) * smoothstep( 0.62, 0.9, lkN( lkP * vec3( 2.0, 1.0, 2.0 ) + 3.0 ) ) * 0.18 * ${K.dirtTop.toFixed(2)};   // dust and rain bloom on the upper panels
    vec3 mud = mix( vec3( 0.30, 0.235, 0.165 ), vec3( 0.10, 0.08, 0.06 ), uWet );               // dry road dust, or wet mud
    diffuseColor.rgb = mix( diffuseColor.rgb * ( 1.0 - 0.24 * uWet ), mud,   // rain2: wet paint is darker (0.12 -> 0.24)
       clamp( lkDirt, 0.0, 0.85 ) * 0.8 );
    ${K.wear ? `// look2b WEAR (paint only): sun-faded upward panels, a little repaint variation from panel to panel, rain streaks running down the sides, rust blooms low down by the arches
    { vec3 wn = normalize( lkNrm ); float up = smoothstep( 0.55, 0.95, wn.y );
      vec3 lum = vec3( dot( diffuseColor.rgb, vec3( 0.3, 0.59, 0.11 ) ) );
      float fade = up * ( 0.35 + 0.65 * lkN( lkP * 3.0 + 9.0 ) );
      diffuseColor.rgb = mix( diffuseColor.rgb, mix( lum, vec3( 0.80, 0.76, 0.70 ), 0.35 ), fade * 0.85 );
      float cell = lkH( floor( lkP * vec3( 1.6, 1.3, 1.6 ) ) + 3.0 );
      diffuseColor.rgb *= 0.66 + 0.46 * cell;
      float stk = lkN( vec3( lkP.x * 26.0, lkP.y * 1.3, lkP.z * 26.0 ) + 5.0 );
      diffuseColor.rgb *= 1.0 - smoothstep( 0.46, 0.68, stk ) * 0.38 * ( 1.0 - up ) * smoothstep( 0.2, 1.4, lkP.y );
      float rust = ( 1.0 - smoothstep( 0.30, 1.30, lkP.y ) ) * smoothstep( 0.44, 0.54, lkN( lkP * 6.0 + 2.0 ) * 0.8 + lkN( lkP * 23.0 ) * 0.2 );
      diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.36, 0.17, 0.07 ), rust * 0.95 );
      // jeep2 CHIPS: paint knocked off to bare galvanised steel with a rust halo, thickest low down and along the lower half of the panel (door knocks, luggage, rails)
      float cn = lkN( lkP * 15.0 + 55.0 ) * 0.75 + lkN( lkP * 41.0 + 7.0 ) * 0.25; float chipZone = 1.0 - smoothstep( 0.9, 1.7, lkP.y );
      float chip = smoothstep( 0.60, 0.66, cn ) * ( 0.25 + 0.75 * chipZone ); float halo = smoothstep( 0.54, 0.60, cn ) * ( 1.0 - chip );
      diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.30, 0.15, 0.07 ), halo * 0.55 * ( 0.4 + chipZone ) );
      diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.50, 0.51, 0.52 ) * ( 0.8 + 0.4 * lkN( lkP * 90.0 ) ), chip * 0.85 ); }` : ''}
    ${kind.startsWith('paint') ? `// rain2 WET PAINT: beads of water on the panels (small domes that catch the sky map) and long runs down the sides; only while it rains
    { float bc = smoothstep( 0.74, 0.80, lkN( lkP * 17.0 ) ) * ( 0.5 + 0.5 * lkN( lkP * 5.0 ) ); float rn = smoothstep( 0.62, 0.8, lkN( vec3( lkP.x * 30.0, lkP.y * 1.8, lkP.z * 30.0 ) + 11.0 ) ) * 0.6;
      lkBead = clamp( bc + rn, 0.0, 1.0 ) * smoothstep( 0.1, 0.5, uWet ); diffuseColor.rgb = mix( diffuseColor.rgb * ( 1.0 - 0.18 * rn * uWet ), diffuseColor.rgb * 0.6 + vec3( 0.18, 0.2, 0.23 ), 0.7 * lkBead ); }` : ''}
    ${K.scuff > 0 ? `float scr = smoothstep( 0.86, 0.93, lkN( lkP * vec3( 38.0, 3.0, 38.0 ) ) ) * smoothstep( 0.0, 0.5, low ) * ( 1.0 - lkDirt );
    diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.62, 0.6, 0.56 ), scr * 0.45 );` : ''}
  }`)
    .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
  roughnessFactor = clamp( mix( roughnessFactor, 0.03, lkBead * 0.8 ) * ( 1.0 - 0.5 * uWet ) + lkDirt * ${K.rough.toFixed(2)} + ( lkN( lkP * 31.0 ) - 0.5 ) * 0.07, 0.04, 1.0 );`)
    .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
  ${K.peel > 0 ? `{ vec3 qb = lkP * 17.0; normal = normalize( normal + ( vec3( lkN( qb + 3.0 ), lkN( qb + 9.0 ), lkN( qb + 15.0 ) ) - 0.5 ) * 0.9 * lkBead ); }
  { float fd = 1.0 - smoothstep( 7.0, 24.0, length( vViewPosition ) );
    vec3 q = lkP * 70.0; normal = normalize( normal + ( vec3( lkN( q ), lkN( q + 7.1 ), lkN( q + 13.7 ) ) - 0.5 ) * ${K.peel.toFixed(3)} * fd ); }
  ${K.wear ? `// jeep2 DENTS: hand-beaten sheet steel - broad low-frequency waves in the normal (a few cm deep) so the sky reflection bends over the panel like worked metal, plus a few sharp creases
  { float fd2 = 1.0 - smoothstep( 12.0, 34.0, length( vViewPosition ) ); vec3 qd = lkP * vec3( 2.3, 2.9, 2.3 );
    normal = normalize( normal + ( vec3( lkN( qd + 21.0 ), lkN( qd + 27.0 ), lkN( qd + 33.0 ) ) - 0.5 ) * 0.26 * fd2 );
    float crease = smoothstep( 0.02, 0.0, abs( lkN( lkP * 5.0 + 41.0 ) - 0.5 ) ); normal = normalize( normal + ( vec3( lkN( qd * 3.0 + 3.0 ), 0.0, lkN( qd * 3.0 + 8.0 ) ) - 0.5 ) * 0.9 * crease * fd2 ); }` : ''}` : ''}`);
  if (kind.startsWith('paint')) sh.fragmentShader = sh.fragmentShader.replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
  #ifdef USE_CLEARCOAT
    material.clearcoat *= 1.0 - clamp( lkDirt * 1.6, 0.0, 1.0 );
  #endif`);
}

/** give a standard / physical material the look; returns it. */
export function vehicleLook(mat, kind) {
  const prev = mat.onBeforeCompile;
  mat.onBeforeCompile = (sh, r) => { if (prev) prev(sh, r); vehicleLookShader(sh, kind); };
  mat.customProgramCacheKey = () => 'vlook-' + kind;
  return mat;
}
