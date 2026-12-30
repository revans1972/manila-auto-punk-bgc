// rain2: what rain DOES at ground level. One drawn object (instanced quads), three kinds of particle, all moved by the shader from a time uniform:
//   0 SPRAY   pale mist thrown up and back from the rear wheels of the player's vehicle and of the nearest traffic, more the faster it goes.
//   1 DRIP    drops that fall from awning edges and the edges of footbridge decks / covered ways (positions registered by streetkit.js and bridgemesh.js), then splash.
//   2 SPLASH  small crown rings where rain hits the road and pavement around the camera (road / pavement only: the class texture masks buildings and grass).
// MATERIAL: water, seen as a pale mist (spray), clear thin streaks (drips), bright thin rings and droplets (splashes).
// LIGHT: grey sky light by day; at night the colour of the fog plus a lift from the street lights (uLights). Normal alpha blending, depth-tested, no depth write.
// CAMERA: judged from the chase camera, 4-14 m behind the vehicle, 844x390 and 390x844.
// Phone tier: fewer of each (counts below by quality level). Computer tier: the full counts. No shader of its own beyond this one (compiled in warmup.js with the rain frames).
import * as T from '../vendor/three.module.min.js';
import { Q, onQuality } from './quality.js';
import { weather } from './weather.js';
import { st, car } from './car.js';
import { rivals } from './traffic.js';
import { ground } from './world.js';
import { ROAD } from './ground.js';
import { sharedHeightTexture } from './reflect.js';
import { dripPoints } from './dripreg.js';
import { LOOK_U } from './vehicleshader.js';

const NE = 6, ND = 16;
const COUNTS = { ultra: { e: 6, sp: 20, spl: 260, d: 16 }, high: { e: 4, sp: 14, spl: 150, d: 12 }, medium: { e: 2, sp: 10, spl: 70, d: 8 }, low: { e: 1, sp: 6, spl: 36, d: 4 } };

export const dbg = { noMesh: false, noBeams: false, drips: dripPoints, get uni() { return uni; }, get mesh() { return mesh; }, get beams() { return beams; } };   // check scripts switch parts off one at a time
let mesh = null, uni = null, scene0 = null, curLevel = '';

function geometry(c) {
  const base = new T.PlaneGeometry(1, 1);
  const g = new T.InstancedBufferGeometry(); g.index = base.index; g.setAttribute('position', base.attributes.position); g.setAttribute('uv', base.attributes.uv);
  let s = 4242; const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
  const seed = [], info = [];
  for (let e = 0; e < c.e; e++) for (let k = 0; k < c.sp * 2; k++) { seed.push(rnd(), k % 2 ? 0.75 : 0.25, rnd(), rnd()); info.push(0, e); }
  for (let d = 0; d < c.d; d++) for (let k = 0; k < 4; k++) { seed.push(rnd(), rnd(), rnd(), rnd()); info.push(1, d); }
  for (let k = 0; k < c.spl; k++) { seed.push(rnd(), rnd(), rnd(), rnd()); info.push(2, 0); }
  g.setAttribute('aSeed', new T.InstancedBufferAttribute(new Float32Array(seed), 4));
  g.setAttribute('aInfo', new T.InstancedBufferAttribute(new Float32Array(info), 2));
  g.instanceCount = info.length / 2;
  return g;
}

export function initRainFx(scene) {
  scene0 = scene;
  uni = {
    uTime: { value: 0 }, uWet: { value: 0 }, uLights: { value: 0 }, uColor: { value: new T.Color(0xaabbcc) },
    uEmit: { value: Array.from({ length: NE }, () => new T.Vector4(0, -999, 0, 0)) }, uEmD: { value: Array.from({ length: NE }, () => new T.Vector4(0, 1, 1, 4)) },
    uDrip: { value: Array.from({ length: ND }, () => new T.Vector4(0, 0, 0, -999)) },
    uBox: { value: new T.Vector4(ROAD.X0, ROAD.Y1, 1 / (ROAD.X1 - ROAD.X0), 1 / (ROAD.Y1 - ROAD.Y0)) }, tHeight: { value: null }, tClass: { value: null },
  };
  const mat = new T.ShaderMaterial({
    uniforms: uni, transparent: true, depthWrite: false, fog: false,
    vertexShader: `
      attribute vec4 aSeed; attribute vec2 aInfo;
      uniform float uTime, uWet; uniform vec4 uEmit[${NE}], uEmD[${NE}], uDrip[${ND}], uBox; uniform sampler2D tHeight;
      varying vec2 vUv; varying float vA; varying float vKind; varying vec3 vW;
      float terrain( vec2 xz ) { return texture2D( tHeight, vec2( ( xz.x - uBox.x ) * uBox.z, ( uBox.y + xz.y ) * uBox.w ) ).r; }
      void main() {
        float kind = aInfo.x; int slot = int( aInfo.y );
        vec3 c = vec3( 0.0 ); vec2 sz = vec2( 0.0 ); float a = 0.0, t = uTime, kk = 0.0;
        if ( kind < 0.5 ) {   // ---- spray from the rear wheels
          vec4 E = uEmit[0], D = uEmD[0];
          for ( int i = 0; i < ${NE}; i ++ ) if ( i == slot ) { E = uEmit[i]; D = uEmD[i]; }
          float sp = E.w, k = smoothstep( 2.0, 11.0, sp );
          float age = fract( t * ( 0.8 + 0.5 * aSeed.w ) + aSeed.x ), side = aSeed.y < 0.5 ? -1.0 : 1.0;
          vec2 dir = D.xy, rgt = vec2( -dir.y, dir.x );
          vec2 start = E.xz - dir * D.w * 0.36 + rgt * side * D.z * 0.5;
          float tau = age * 0.9;
          vec2 vel = -dir * sp * ( 0.2 + 0.4 * aSeed.z ) + rgt * side * ( 0.4 + 1.6 * aSeed.w ) * ( 0.5 + k );
          c.xz = start + vel * tau;
          float vy = 0.5 + 1.5 * k * aSeed.z;
          c.y = E.y + 0.06 + max( vy * tau - 4.9 * tau * tau * 0.5, 0.0 );
          sz = vec2( 0.3 + 1.5 * age, 0.14 + 0.55 * age ) * ( 0.7 + 0.6 * aSeed.z );
          a = k * ( 1.0 - age ) * ( 1.0 - age ) * smoothstep( 0.0, 0.06, age ) * 0.8 * smoothstep( 0.12, 0.5, uWet ) * step( -900.0, E.y );
          kk = 0.0;
        } else if ( kind < 1.5 ) {   // ---- drips from awnings / bridge edges
          vec4 P = uDrip[0];
          for ( int i = 0; i < ${ND}; i ++ ) if ( i == slot ) P = uDrip[i];
          if ( P.w > -900.0 ) {
            float per = 0.5 + 0.9 * aSeed.y, tau = fract( t / per + aSeed.x ) * per;
            float h = max( P.y - P.w, 0.2 ), tf = sqrt( 2.0 * h / 9.8 );
            vec2 off = ( aSeed.zw - 0.5 ) * vec2( 1.0, 0.4 );
            c.xz = P.xz + off;
            if ( tau < tf ) { c.y = P.y - 4.9 * tau * tau; float v = 9.8 * tau; sz = vec2( 0.03, 0.07 + v * 0.025 ); a = 1.0 * smoothstep( 0.0, 0.05, tau ); kk = 1.0; }
            else if ( tau < tf + 0.2 ) { float u = ( tau - tf ) / 0.2; c.y = P.w + 0.03; sz = vec2( 0.1 + 0.45 * u, 0.06 + 0.09 * ( 1.0 - u ) ); a = ( 1.0 - u ) * 1.0; kk = 2.0; }
            else a = 0.0;
            a *= smoothstep( 0.1, 0.4, uWet );
          }
        } else {   // ---- splash crowns round the camera
          float B = 24.0; vec2 cam = cameraPosition.xz;
          vec2 hp = aSeed.xy * B * 7.0, p = mod( hp - cam + 0.5 * B, B ) - 0.5 * B + cam;
          float rate = 1.1 + 1.3 * aSeed.z, ph = fract( t * rate + aSeed.w ), u = ph / 0.32;
          float dist = length( p - cam );
          if ( u < 1.0 ) {
            c = vec3( p.x, terrain( p ) + 0.02, p.y );
            float s = 0.8 + 0.6 * fract( aSeed.z * 13.1 );
            sz = vec2( 0.07 + 0.28 * u, 0.05 + 0.2 * sin( 3.14159 * min( u, 1.0 ) ) ) * s;
            a = ( 1.0 - u ) * 0.9 * ( 1.0 - smoothstep( 9.0, 12.0, dist ) ) * smoothstep( 0.4, 3.0, dist ) * smoothstep( 0.1, 0.5, uWet );
          }
          kk = 2.0;
        }
        vKind = kk; vA = a; vUv = uv; vW = c;
        vec4 mv = viewMatrix * vec4( c, 1.0 );
        vec3 right = vec3( viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0] );
        vec3 wp = c + right * position.x * sz.x * 2.0 + vec3( 0.0, 1.0, 0.0 ) * ( position.y + ( kk > 0.5 ? 0.5 : 0.0 ) ) * sz.y * 2.0;
        gl_Position = a > 0.003 ? projectionMatrix * viewMatrix * vec4( wp, 1.0 ) : vec4( 2.0, 2.0, 2.0, 1.0 );
      }`,
    fragmentShader: `
      uniform vec3 uColor; uniform float uLights; uniform vec4 uBox; uniform sampler2D tClass;
      varying vec2 vUv; varying float vA; varying float vKind; varying vec3 vW;
      void main() {
        vec2 p = vUv - 0.5; float a = vA, d = length( p ) * 2.0; vec3 col = uColor;
        if ( vKind < 0.5 ) { a *= smoothstep( 1.0, 0.15, d ); col = col * 0.7 + vec3( 0.12, 0.03, 0.02 ) * uLights; }
        else if ( vKind < 1.5 ) { a *= ( 1.0 - abs( p.x ) * 2.0 ) * ( 1.0 - 0.75 * vUv.y ); col = col * 1.1 + 0.12; }
        else {
          vec4 cls = texture2D( tClass, vec2( ( vW.x - uBox.x ) * uBox.z, ( uBox.y + vW.z ) * uBox.w ) ); float cl = cls.a * 255.0;
          if ( ! ( cl < 65.0 || ( cl > 125.0 && cl < 215.0 ) ) ) discard;
          float ring = smoothstep( 0.5, 0.78, d ) * smoothstep( 1.0, 0.82, d );
          float drops = smoothstep( 0.16, 0.0, abs( fract( p.x * 3.0 + 0.5 ) - 0.5 ) ) * step( 0.0, p.y ) * smoothstep( 0.0, 0.6, vUv.y ) * ( 1.0 - smoothstep( 0.4, 0.9, d ) );
          a *= clamp( ring + drops * 0.9, 0.0, 1.0 ); col = col * 1.25 + 0.2 + 0.25 * uLights;
        }
        if ( a < 0.004 ) discard;
        gl_FragColor = vec4( col, a );
      }`,
  });
  onQuality(() => {
    const lv = Q.level; if (!COUNTS[lv] || lv === curLevel) return; curLevel = lv;
    if (mesh) { mesh.geometry.dispose(); mesh.geometry = geometry(COUNTS[lv]); return; }
    mesh = new T.Mesh(geometry(COUNTS[lv]), mat); mesh.frustumCulled = false; mesh.renderOrder = 19; mesh.visible = false; mesh.userData.noReflect = true; mesh.userData.noShadow = true;
    scene0.add(mesh);
  });
}

// ---- headlight beams in the rain: two soft additive cones from the player's lamps (the rain streaks inside them are also lit by weather.js). Only at night and only while it rains. ----
let beams = null, beamU = null;
function makeBeams() {
  const geo = new T.CylinderGeometry(0.1, 1, 1, 24, 1, true);   // top (uv.y = 1) is the lamp end; unit height, unit bottom radius
  geo.translate(0, -0.5, 0); geo.rotateX(-Math.PI / 2);          // now the lamp is at the origin and the beam points down -z... (turned to the heading in updateBeams)
  beamU = { uK: { value: 0 } };
  const m = new T.ShaderMaterial({
    uniforms: beamU, transparent: true, depthWrite: false, blending: T.AdditiveBlending, fog: false, side: T.DoubleSide,
    vertexShader: `varying float vT; varying float vRim; varying float vD; void main() { vec4 wp = modelMatrix * vec4( position, 1.0 ); vec3 n = normalize( mat3( modelMatrix ) * normal ); vec3 v = normalize( cameraPosition - wp.xyz ); vRim = abs( dot( n, v ) ); vT = uv.y; vD = length( cameraPosition - wp.xyz ); gl_Position = projectionMatrix * viewMatrix * wp; }`,
    fragmentShader: `uniform float uK; varying float vT; varying float vRim; varying float vD; void main() { float t = clamp( vT, 0.0, 1.0 ); float a = t * t * smoothstep( 0.0, 0.1, 1.0 - t ) * pow( vRim, 2.0 ) * smoothstep( 4.0, 16.0, vD ); gl_FragColor = vec4( vec3( 1.0, 0.86, 0.62 ) * a * uK, 1.0 ); }`,
  });
  beams = new T.Group(); beams.visible = false;
  for (const s of [-1, 1]) { const b = new T.Mesh(geo, m); b.userData.side = s; b.frustumCulled = false; b.renderOrder = 9; b.userData.noReflect = true; b.userData.noShadow = true; beams.add(b); }
  beams.userData.noReflect = true; scene0.add(beams);
}
const BEAM_LEN = 24;
/** the beam record weather.js lights its rain with (null by day / in the dry) and the cone mesh itself */
export function updateBeams(lights) {
  const wet = weather.wet; if (!beams) { if (!scene0) return null; makeBeams(); }
  const k = lights > 0.25 && wet > 0.1 ? Math.min(1, lights) * Math.min(1, wet * 1.5) : 0;
  beams.visible = k > 0 && !!(Q.cfg.headCones) && !dbg.noBeams; if (k <= 0) return null;
  const a = st.a, fx = Math.cos(a), fz = -Math.sin(a), L = (car.userData && car.userData.length) || 6.6, Wd = (car.userData && car.userData.width) || 2.2, y = car.position.y + 0.85;
  beamU.uK.value = 0.2 * k;
  for (const b of beams.children) { const s = b.userData.side; b.position.set(car.position.x + fx * L * 0.5 - fz * s * Wd * 0.34, y, car.position.z + fz * L * 0.5 + fx * s * Wd * 0.34); b.rotation.set(0, Math.atan2(fx, fz), 0); b.scale.set(1.5, 1.5, BEAM_LEN); }
  return { x: car.position.x + fx * 3, y, z: car.position.z + fz * 3, dx: fx, dz: fz, k };
}

let dripT = 0, dripOnce = true;
const tmpE = [];
/** Per frame, after updateWeather. fogColor: the sky/fog colour; lights 0..1 (night). */
export function updateRainFx(dt, camera, fogColor, lights) {
  LOOK_U.uDropK.value = Q.level === 'ultra' ? 1 : 0;   // windscreen drops (vehicles.js glass): computer tier only
  if (!mesh) return;
  const wet = weather.wet; mesh.visible = wet > 0.08 && !dbg.noMesh; if (!mesh.visible) return;
  if (!uni.tHeight.value) { uni.tHeight.value = sharedHeightTexture(); uni.tClass.value = ROAD.classTex; }
  const c = COUNTS[curLevel] || COUNTS.high;
  uni.uTime.value += dt; uni.uWet.value = wet; uni.uLights.value = lights;
  uni.uColor.value.copy(fogColor).multiplyScalar(1.15).addScalar(0.1 + 0.2 * lights);
  // spray emitters: the player's vehicle first, then the nearest moving traffic (map y is north, world z = -y)
  const E = uni.uEmit.value, Dd = uni.uEmD.value; let n = 0;
  { const a = st.a, L = (car.userData && car.userData.length) || 6.6, Wd = (car.userData && car.userData.width) || 2.2;
    E[n].set(st.x, ground(st.x, st.y), -st.y, Math.abs(st.v)); Dd[n].set(Math.cos(a), -Math.sin(a), Wd * 0.5, L); n++; }
  tmpE.length = 0; const cx = camera.position.x, cz = camera.position.z;
  for (const r of rivals) { if (!r.e || r.v < 2.5) continue; const dx = r.x - cx, dz = -r.y - cz, d2 = dx * dx + dz * dz; if (d2 < 2000) tmpE.push([d2, r]); }
  tmpE.sort((p, q) => p[0] - q[0]);
  for (let i = 0; i < tmpE.length && n < c.e; i++) { const r = tmpE[i][1]; E[n].set(r.x, ground(r.x, r.y), -r.y, r.v); Dd[n].set(r.hx, -r.hy, 0.9, 5.5); n++; }
  for (; n < NE; n++) E[n].set(0, -999, 0, 0);
  // drip points: the nearest registered awning / bridge edges, re-picked twice a second
  dripT += dt;
  if (dripT > 0.5 || dripOnce) {
    dripT = 0; dripOnce = false; const best = [], D = uni.uDrip.value;
    for (let i = 0; i < dripPoints.length; i += 4) { const dx = dripPoints[i] - cx, dz = dripPoints[i + 2] - cz, d2 = dx * dx + dz * dz; if (d2 < 1600) best.push([d2, i]); }
    best.sort((p, q) => p[0] - q[0]);
    for (let k = 0; k < ND; k++) { const b = best[k]; if (b && k < c.d) D[k].set(dripPoints[b[1]], dripPoints[b[1] + 1], dripPoints[b[1] + 2], dripPoints[b[1] + 3]); else D[k].set(0, 0, 0, -999); }
  }
}
