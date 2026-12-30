// Ground decals for the WHOLE map (card look3): many flat quads (manhole covers, kerb-ramp slabs, patched asphalt, oil streaks, drain grates, kerb chips) are merged into ONE
// mesh per kind and drawn through tileCull(), so a 24 km street network costs only the tiles in view (the old InstancedMesh drew every instance of the slice, always).
// MATERIALS: cast-iron manhole covers (rough 0.55, metal 0.3), yellow tactile PVC slabs (rough 0.8), cut-and-fill asphalt patches (rough 0.95), diesel / oil film (rough 0.18),
//   cast-iron drain grates, chipped kerb concrete. LIGHT / CAMERA: lit by the scene like the ground under them (registerTint), judged from the driver (1.7 m up) and 40 m up.
import * as T from '../vendor/three.module.min.js';
import { tileCull } from './tilecull.js';

/** merge `matrices` copies of `baseGeo` (a flat quad) into one geometry and tile-cull it; returns the mesh (not yet added to a scene) */
export function decalMesh(baseGeo, material, matrices, tile = 60) {
  const P = baseGeo.attributes.position, U = baseGeo.attributes.uv, nv = P.count, idx = baseGeo.index, ni = idx ? idx.count : nv;
  const n = matrices.length, pos = new Float32Array(n * nv * 3), nor = new Float32Array(n * nv * 3), uv = new Float32Array(n * nv * 2), ind = new Uint32Array(n * ni), v = new T.Vector3();
  for (let k = 0; k < n; k++) {
    const m = matrices[k];
    for (let i = 0; i < nv; i++) { v.fromBufferAttribute(P, i).applyMatrix4(m); const o = (k * nv + i) * 3; pos[o] = v.x; pos[o + 1] = v.y; pos[o + 2] = v.z; nor[o + 1] = 1; uv[(k * nv + i) * 2] = U.getX(i); uv[(k * nv + i) * 2 + 1] = U.getY(i); }
    for (let i = 0; i < ni; i++) ind[k * ni + i] = k * nv + (idx ? idx.getX(i) : i);
  }
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(pos, 3)); g.setAttribute('normal', new T.BufferAttribute(nor, 3)); g.setAttribute('uv', new T.BufferAttribute(uv, 2)); g.setIndex(new T.BufferAttribute(ind, 1));
  const mesh = new T.Mesh(g, material); mesh.userData.noReflect = true; mesh.userData.decal = true; mesh.renderOrder = material.renderOrder || 0;
  return n ? tileCull(mesh, tile) : mesh;
}
