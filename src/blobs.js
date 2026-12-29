// m30: soft contact-shadow blobs under street props so nothing floats (lamp feet, bins, bollards, bus shelters, trees / shrubs).
// MATERIAL: paving / asphalt. LIGHT: morning sun from the east and an overcast sky - the dark patch is mostly ambient occlusion, a hair longer to the west.
// CAMERA: free cam 2.2 m high, 20 m away, 60 deg; chase cam. One baked radial gradient per quad, multiply blend (out = dst * (1 - a)), ONE mesh and ONE draw call, no real lights.
import * as T from '../vendor/three.module.min.js';
import { ground } from './world.js';

/** list: [{ x, y (map metres), rx, rz (radius along / across rot), rot (rad), a (0..1 strength) }] */
export function buildBlobs(scene, list) {
  const n = list.length; if (!n) return null;
  const pos = new Float32Array(n * 12), uv = new Float32Array(n * 8), al = new Float32Array(n * 4), idx = new Uint32Array(n * 6);
  list.forEach((b, i) => {
    const gy = ground(b.x, b.y) + 0.07, c = Math.cos(b.rot || 0), s = Math.sin(b.rot || 0);
    [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(([u, v], k) => {
      const lx = u * b.rx * 1.25, lz = v * b.rz * 1.25, o = i * 4 + k;   // quad 25% larger than the radius so the gradient reaches zero inside it
      pos[o * 3] = b.x + c * lx - s * lz; pos[o * 3 + 1] = gy; pos[o * 3 + 2] = -(b.y + s * lx + c * lz);
      uv[o * 2] = u * 1.25; uv[o * 2 + 1] = v * 1.25; al[o] = b.a;
    });
    idx.set([i * 4, i * 4 + 2, i * 4 + 1, i * 4, i * 4 + 3, i * 4 + 2], i * 6);
  });
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(pos, 3)); g.setAttribute('uv', new T.BufferAttribute(uv, 2)); g.setAttribute('aA', new T.BufferAttribute(al, 1)); g.setIndex(new T.BufferAttribute(idx, 1));
  const m = new T.ShaderMaterial({
    transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, blending: T.CustomBlending, blendSrc: T.ZeroFactor, blendDst: T.OneMinusSrcAlphaFactor, blendSrcAlpha: T.ZeroFactor, blendDstAlpha: T.OneMinusSrcAlphaFactor,
    vertexShader: 'attribute float aA; varying vec2 vU; varying float vA; void main() { vU = uv; vA = aA; gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4( position, 1.0 ); }',
    fragmentShader: 'varying vec2 vU; varying float vA; void main() { float r = length( vU ), f = 1.0 - smoothstep( 0.0, 1.0, r ); gl_FragColor = vec4( 0.0, 0.0, 0.0, vA * f * f ); }'
  });
  const mesh = new T.Mesh(g, m); mesh.userData.noShadow = true; mesh.frustumCulled = false; mesh.renderOrder = 2; scene.add(mesh); return mesh;
}
