// Glow + colour grading (card grade). One quality-gated post chain:
//   high/medium : scene -> HDR target (MSAA on high) -> UnrealBloom (half / quarter res, only things brighter than the threshold) -> grade pass
//                 (filmic tone map, per-hour split toning, vignette, dither, sRGB) -> screen.
//   low         : the same HDR target + grade pass, no bloom (so stepping down never recompiles the materials for another colour space).
// The look per hour comes from SETTINGS.grade, blended with the same key hours as daycycle.js.
import { S1 } from './scene1.js';
import * as T from '../vendor/three.module.min.js';
import { EffectComposer } from '../vendor/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from '../vendor/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from '../vendor/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from '../vendor/jsm/postprocessing/ShaderPass.js';
import { SETTINGS } from './settings.js';
import { Q, onQuality } from './quality.js';
import { inTunnel } from './levels.js';
import { st } from './car.js';

const G = SETTINGS.grade, B = SETTINGS.bloom;
const GRADE = {
  uniforms: {
    tDiffuse: { value: null }, uExposure: { value: 1 }, uSat: { value: 1 }, uContrast: { value: 1 }, uVig: { value: 0.3 }, uAspect: { value: 1 },
    uKnee: { value: 0.9 }, uCap: { value: 0.975 }, uShadow: { value: new T.Vector3() }, uCool: { value: new T.Vector3() }, uWarm: { value: new T.Vector3() }, uSeed: { value: 0 },
  },
  vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); }',
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform float uExposure, uSat, uContrast, uVig, uAspect, uSeed; uniform vec3 uShadow, uCool, uWarm; uniform float uKnee, uCap; varying vec2 vUv;
    vec3 aces( vec3 x ) { return clamp( ( x * ( 2.51 * x + 0.03 ) ) / ( x * ( 2.43 * x + 0.59 ) + 0.14 ), 0.0, 1.0 ); }
    vec3 toSRGB( vec3 c ) { return mix( c * 12.92, 1.055 * pow( c, vec3( 1.0 / 2.4 ) ) - 0.055, step( 0.0031308, c ) ); }
    void main() {
      vec3 c = texture2D( tDiffuse, vUv ).rgb * uExposure;
      if ( c.r != c.r || c.g != c.g || c.b != c.b ) c = vec3( 0.0 );
      c = toSRGB( aces( max( c, 0.0 ) ) );                                   // filmic tone map, then display encoding
      float l = dot( c, vec3( 0.299, 0.587, 0.114 ) );
      c = mix( vec3( l ), c, uSat );                                         // saturation
      float sh = 1.0 - smoothstep( 0.0, 0.45, l ), hi = smoothstep( 0.3, 0.95, l );
      float warm = clamp( ( c.r - c.b ) * 2.0, -1.0, 1.0 ) * 0.5 + 0.5;     // orange-ish brights vs blue-ish brights
      c += uShadow * sh + mix( uCool, uWarm, warm ) * hi;                    // split toning: tinted shadows, tinted highlights
      c = ( c - 0.5 ) * uContrast + 0.5;                                     // contrast about mid grey
      vec2 q = ( vUv - 0.5 ) * vec2( 1.0, 1.15 );
      c *= 1.0 - uVig * smoothstep( 0.28, 0.82, length( q ) );               // vignette
      float n = fract( sin( dot( gl_FragCoord.xy + uSeed, vec2( 12.9898, 78.233 ) ) ) * 43758.5453 );
      c += ( n - 0.5 ) / 255.0;                                              // dither against banding in the dark blues
      // traffic1: highlight shoulder. Anything that would clip to flat 255 (low sun in rain haze, a lit neon face at full emissive) rolls off towards 97.5 % keeping its hue,
      // so a big bright area still shows its gradient instead of a dead flat white / hot-pink slab.
      float mx = max( c.r, max( c.g, c.b ) ); if ( mx > uKnee ) c *= ( uKnee + ( uCap - uKnee ) * ( 1.0 - exp( -( mx - uKnee ) / ( ( uCap - uKnee ) ) ) ) ) / mx;   // m61: at night wet the cap drops (knee 0.9 -> uKnee, ceiling 0.975 -> uCap): no flare or wall wash reaches flat white
      gl_FragColor = vec4( clamp( c, 0.0, 1.0 ), 1.0 );
    }`,
};


// look2a HIGH tier: ambient occlusion from the depth buffer (our own pass: 14 taps around each pixel, normal-oriented, so corners, kerb feet, wall bases, under awnings and
// under vehicles darken where light cannot reach). Applied in HDR before the bloom, never on the sky. Needs a depth texture on the scene target (HIGH tier only).
const AO = {
  uniforms: { tDiffuse: { value: null }, tDepth: { value: null }, uProjInv: { value: new T.Matrix4() }, uProj: { value: new T.Matrix4() }, uRes: { value: new T.Vector2(1, 1) }, uRadius: { value: 1.2 }, uStrength: { value: 0.9 } },
  vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); }',
  fragmentShader: `
    uniform sampler2D tDiffuse, tDepth; uniform mat4 uProjInv, uProj; uniform vec2 uRes; uniform float uRadius, uStrength; varying vec2 vUv;
    vec3 vp( vec2 uv, float d ) { vec4 p = uProjInv * vec4( uv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0 ); return p.xyz / p.w; }
    void main() {
      vec4 c = texture2D( tDiffuse, vUv ); float d = texture2D( tDepth, vUv ).x;
      if ( d >= 0.99999 ) { gl_FragColor = c; return; }
      vec3 P = vp( vUv, d ), N = normalize( cross( dFdx( P ), dFdy( P ) ) );
      float rpx = uRadius / max( -P.z, 0.5 ) * uProj[1][1] * 0.5 * uRes.y; rpx = clamp( rpx, 3.0, 90.0 );
      float rot = fract( sin( dot( gl_FragCoord.xy, vec2( 12.9898, 78.233 ) ) ) * 43758.5453 ) * 6.2832, occ = 0.0;
      for ( int i = 0; i < 14; i++ ) {
        float a = rot + float( i ) * 2.39996, r = sqrt( ( float( i ) + 0.5 ) / 14.0 ) * rpx;
        vec2 uv = vUv + vec2( cos( a ), sin( a ) ) * r / uRes; float sd = texture2D( tDepth, uv ).x; if ( sd >= 0.99999 ) continue;
        vec3 v = vp( uv, sd ) - P; float dd = dot( v, v ), nd = dot( N, v );
        occ += max( 0.0, nd - 0.04 * length( P ) * 0.02 - 0.03 ) / ( dd + 0.08 ) * smoothstep( uRadius * 2.5, uRadius * 0.5, sqrt( dd ) );
      }
      float ao = 1.0 - clamp( occ / 14.0 * uStrength * 1.6, 0.0, 0.75 );
      gl_FragColor = vec4( c.rgb * ao, c.a );
    }`,
};
class AOPass extends ShaderPass {
  render(renderer, writeBuffer, readBuffer, dt, mask) {
    const u = this.uniforms; u.tDepth.value = readBuffer.depthTexture; u.uProjInv.value.copy(camera.projectionMatrixInverse); u.uProj.value.copy(camera.projectionMatrix);
    super.render(renderer, writeBuffer, readBuffer, dt, mask);
  }
}

const OFF = new URLSearchParams(location.search).get('post') === '0';   // ?post=0: plain render (before/after comparisons)
export const tweak = { exp: 1 };
const L = {};   // the live blended look
const cur = { exposure: 1, sat: 1, contrast: 1, split: 1, vig: 0.3, shadow: [0, 0, 0], cool: [0, 0, 0], warm: [0, 0, 0] };
let adapt = 1, adaptT = performance.now();
const smooth = x => x * x * (3 - 2 * x);
function look(hour, wet) {
  const K = G.keys; let i = 0; while (i < K.length - 2 && hour >= K[i + 1][0]) i++;
  const [h0, n0] = K[i], [h1, n1] = K[i + 1], k = smooth(Math.min(1, Math.max(0, (hour - h0) / (h1 - h0)))), a = G.looks[n0], b = G.looks[n1];
  const m = (x, y) => x + (y - x) * k, v = (x, y) => x.map((u, j) => m(u, y[j]));
  cur.exposure = m(a.exposure, b.exposure); cur.sat = m(a.sat, b.sat) * (1 - G.wetSat * wet); cur.contrast = m(a.contrast, b.contrast);
  cur.split = m(a.split, b.split); cur.vig = m(a.vig, b.vig);
  cur.shadow = v(a.shadow, b.shadow); cur.cool = v(a.cool, b.cool); cur.warm = v(a.warm, b.warm);
  cur.shadow[2] += G.wetCool * wet; cur.cool[2] += G.wetCool * wet;
  return cur;
}

let renderer, scene, camera, composer, bloom, aoPass, gradePass, built = null, sceneRef;

function build() {
  const size = renderer.getDrawingBufferSize(new T.Vector2());
  const rt = new T.WebGLRenderTarget(size.x, size.y, { type: T.HalfFloatType, samples: Q.cfg.msaa || 0, depthBuffer: true });
  if (Q.cfg.ao) { rt.depthTexture = new T.DepthTexture(size.x, size.y); rt.depthTexture.type = T.UnsignedIntType; }
  composer = new EffectComposer(renderer, rt);
  composer.setPixelRatio(1); composer.setSize(size.x, size.y);
  composer.addPass(new RenderPass(sceneRef, camera));
  aoPass = null;
  if (Q.cfg.ao) { aoPass = new AOPass(AO); aoPass.uniforms.uRes.value.set(size.x, size.y); composer.addPass(aoPass); }
  bloom = null;
  if (Q.cfg.bloom) {
    const k = Q.cfg.bloomScale || 0.5;
    bloom = new UnrealBloomPass(new T.Vector2(Math.round(size.x * k * 2), Math.round(size.y * k * 2)), B.nightStrength, B.radius, B.nightThreshold);
    composer.addPass(bloom);
  }
  gradePass = new ShaderPass(GRADE); gradePass.renderToScreen = true;
  composer.addPass(gradePass);
  built = Q.level;
}

function applySize() {
  if (!composer) return;
  const sz = renderer.getDrawingBufferSize(new T.Vector2());
  composer.setPixelRatio(1); composer.setSize(sz.x, sz.y);
  if (bloom) { const k = Q.cfg.bloomScale || 0.5; bloom.setSize(Math.round(sz.x * k * 2), Math.round(sz.y * k * 2)); }   // the pass starts its blur chain at half of what it is given
  gradePass.uniforms.uAspect.value = sz.x / sz.y;
  if (aoPass) aoPass.uniforms.uRes.value.set(sz.x, sz.y);
}

export const dbg = { get tweak() { return tweak; },  get composer() { return composer; }, get bloom() { return bloom; }, get grade() { return gradePass; } };
export function initPost(rend, scn, cam) {
  renderer = rend; renderer.info.autoReset = false; sceneRef = scn; scene = scn; camera = cam;
  onQuality(() => {
    if (Q.cfg.post && !OFF) {
      renderer.toneMapping = T.NoToneMapping;
      if (composer && built !== Q.level) { composer.dispose?.(); composer = null; }
      if (!composer) build();
      applySize();
    } else {
      if (composer) { composer.dispose?.(); composer = null; built = null; }
    }
    renderer.toneMapping = T.NoToneMapping;
  });
  addEventListener('resize', () => applySize());
}

/** Draw the frame. hour 0-24, wet 0..1, lights = lightsOn(). */
let frameOpen = false;
/** perf2: the loop calls this first thing in a frame, so renderer.info covers the reflection pass, the shadow pass and the post chain together */
export function beginFrame() { if (renderer) { renderer.info.reset(); frameOpen = true; } }
export function renderFrame(hour, wet, lights) {
  const c = look(hour, wet);
  if (S1.on) { c.contrast *= 1 + 0.14 * lights; c.exposure *= 1 - S1.ex * lights; c.sat *= 1 + 0.1 * lights; c.cool = c.cool.map(v => v * (1 + 0.5 * lights)); c.warm = c.warm.map(v => v * (1 + 0.4 * lights)); }   // scene1 finish: more contrast, teal shadows / pink highlights at night
  if (!frameOpen) renderer.info.reset(); frameOpen = false;   // autoReset is off (the chain makes several render calls): count the whole frame. perf2: when the loop called beginFrame() the count started before the wet-road reflection pass, so that pass is in the total too
  if (!composer) {   // ?post=0: plain render
    if (OFF) { renderer.render(scene, camera); return; }
    renderer.render(scene, camera);
    return;
  }
  // look1 CAMERA: eye / sensor adaptation. Entering a tunnel the picture brightens over ~1.5 s (the lit tunnel is dimmer than the street), leaving it comes back in ~0.5 s.
  const now = performance.now(), dtA = Math.min(0.1, (now - adaptT) / 1000); adaptT = now;
  const tgt = inTunnel(st.x, st.y) ? 1.0 + 0.32 * (1 - lights * 0.5) : 1.0; adapt += (tgt - adapt) * (1 - Math.exp(-dtA / (tgt > adapt ? 1.5 : 0.5)));
  const u = gradePass.uniforms;
  u.uExposure.value = c.exposure * tweak.exp * adapt; u.uSat.value = c.sat; u.uContrast.value = c.contrast; u.uVig.value = c.vig;
  u.uShadow.value.set(...c.shadow).multiplyScalar(c.split); u.uCool.value.set(...c.cool).multiplyScalar(c.split); u.uWarm.value.set(...c.warm).multiplyScalar(c.split);
  u.uSeed.value = (u.uSeed.value + 1.7) % 97;
  { const k = S1.on ? lights * Math.min(1, wet * 2) : 0; u.uKnee.value = 0.9 + (S1.kn - 0.9) * k; u.uCap.value = 0.975 + (S1.cp - 0.975) * k; }
  if (bloom) {
    bloom.strength = (B.dayStrength + (B.nightStrength - B.dayStrength) * lights) * (1 + B.wetBoost * wet) * (S1.on ? 1 - S1.bs * lights : 1);
    bloom.threshold = B.dayThreshold + (B.nightThreshold - B.dayThreshold) * lights + (S1.on ? S1.bt * lights : 0);   // scene1: glow only from real light sources (heads, signs, tail lights), not every pale surface
    bloom.radius = B.radius; bloom.highPassUniforms.smoothWidth.value = B.smooth;
  }
  composer.render();
}
