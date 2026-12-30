// look1 VEHICLE SURFACES (shader patch shared by every vehicle material, no extra triangles, no textures to load).
// MATERIAL paint   : clear-coated automotive paint. Orange-peel micro-normal (breaks up the perfect CG mirror, fades with distance so it never shimmers),
//                    road dirt and mud spray that collects LOW on the body (heavier near the sills and wheel arches), fine pale scuffs low down.
// MATERIAL matte   : rubber, cloth, seats: the same low dirt (dust on tyres and lower body), slightly wet-dark in rain.
// MATERIAL metal   : chrome / alloy: faint smudged roughness variation so it is not a perfect mirror.
// LIGHT            : reflections come from the sky-derived environment map (skyenv.js); in rain the paint darkens and gets glossier, the dirt turns to mud.
// CAMERA           : judged from the chase camera 8-14 m behind; the micro detail fades out beyond ~22 m.
// Object-space position (the model is built in metres, y = 0 at the tyres), so the dirt line sits at the same height on every vehicle.
import * as T from '../vendor/three.module.min.js';

export const LOOK_U = { uWet: { value: 0 } };   // 0..1 rain, set by vehicles.js each tick

const COMMON = `
varying vec3 lkP; uniform float uWet;
float lkH( vec3 p ) { p = fract( p * 0.3183099 + 0.1 ); p *= 17.0; return fract( p.x * p.y * p.z * ( p.x + p.y + p.z ) ); }
float lkN( vec3 x ) { vec3 i = floor( x ), f = fract( x ); f = f * f * ( 3.0 - 2.0 * f );
  return mix( mix( mix( lkH( i ), lkH( i + vec3( 1, 0, 0 ) ), f.x ), mix( lkH( i + vec3( 0, 1, 0 ) ), lkH( i + vec3( 1, 1, 0 ) ), f.x ), f.y ),
              mix( mix( lkH( i + vec3( 0, 0, 1 ) ), lkH( i + vec3( 1, 0, 1 ) ), f.x ), mix( lkH( i + vec3( 0, 1, 1 ) ), lkH( i + vec3( 1, 1, 1 ) ), f.x ), f.y ), f.z ); }
`;

const KINDS = {
  paint: { dirt: 0.78, dirtTop: 0.62, peel: 0.055, scuff: 1.0, rough: 0.5 },
  matte: { dirt: 0.55, dirtTop: 0.5, peel: 0.0, scuff: 0.0, rough: 0.25 },
  metal: { dirt: 0.25, dirtTop: 0.3, peel: 0.0, scuff: 0.0, rough: 0.1 },
};

/** call from material.onBeforeCompile (or after another patch): vehicleLookShader(shader, 'paint' | 'matte' | 'metal') */
export function vehicleLookShader(sh, kind) {
  const K = KINDS[kind]; sh.uniforms.uWet = LOOK_U.uWet;
  sh.vertexShader = sh.vertexShader.replace('void main() {', 'varying vec3 lkP;\nvoid main() {').replace('#include <begin_vertex>', '#include <begin_vertex>\n  lkP = transformed;');
  sh.fragmentShader = sh.fragmentShader.replace('void main() {', COMMON + '\nfloat lkDirt = 0.0;\nvoid main() {')
    .replace('#include <color_fragment>', `#include <color_fragment>
  {
    float low = 1.0 - smoothstep( 0.04, 0.78, lkP.y );                                   // spray collects low on the body
    float g = lkN( lkP * 4.0 ) * 0.55 + lkN( lkP * 19.0 ) * 0.3 + lkN( lkP * 61.0 ) * 0.15;
    lkDirt = clamp( low * ( 0.4 + 1.0 * g ) - 0.04, 0.0, 1.0 ) * ${K.dirt.toFixed(2)};
    lkDirt += ( 1.0 - low ) * smoothstep( 0.62, 0.9, lkN( lkP * vec3( 2.0, 1.0, 2.0 ) + 3.0 ) ) * 0.18 * ${K.dirtTop.toFixed(2)};   // dust and rain bloom on the upper panels
    vec3 mud = mix( vec3( 0.30, 0.235, 0.165 ), vec3( 0.10, 0.08, 0.06 ), uWet );               // dry road dust, or wet mud
    diffuseColor.rgb = mix( diffuseColor.rgb * ( 1.0 - 0.12 * uWet ), mud, clamp( lkDirt, 0.0, 0.85 ) * 0.8 );
    ${K.scuff > 0 ? `float scr = smoothstep( 0.86, 0.93, lkN( lkP * vec3( 38.0, 3.0, 38.0 ) ) ) * smoothstep( 0.0, 0.5, low ) * ( 1.0 - lkDirt );
    diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.62, 0.6, 0.56 ), scr * 0.45 );` : ''}
  }`)
    .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
  roughnessFactor = clamp( roughnessFactor * ( 1.0 - 0.28 * uWet ) + lkDirt * ${K.rough.toFixed(2)} + ( lkN( lkP * 31.0 ) - 0.5 ) * 0.07, 0.04, 1.0 );`)
    .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
  ${K.peel > 0 ? `{ float fd = 1.0 - smoothstep( 7.0, 24.0, length( vViewPosition ) );
    vec3 q = lkP * 70.0; normal = normalize( normal + ( vec3( lkN( q ), lkN( q + 7.1 ), lkN( q + 13.7 ) ) - 0.5 ) * ${K.peel.toFixed(3)} * fd ); }` : ''}`);
  if (kind === 'paint') sh.fragmentShader = sh.fragmentShader.replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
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
