// Tile culling for big single-mesh layers (terrain, kerbs, road paint) - m27, Rod 29 Dec: triangles 378k of 400k.
// A big mesh is frustum-culled as one piece, so every triangle of the whole map was drawn. This sorts the triangles into
// square tiles (world metres) once, then per frame writes the index list of only the tiles that touch the camera's view
// (or lie within `near` metres of it, for the mirror/reflection pass) and shortens the draw range. Same single draw call,
// same pixels (lossless: only tiles wholly outside the view are dropped), a fraction of the triangles.
import * as T from '../vendor/three.module.min.js';
import { camera as MAIN } from './camera.js';

const frustum = new T.Frustum(), pv = new T.Matrix4(), box = new T.Box3(), cp = new T.Vector3();

export function tileCull(mesh, tile = 60, near = 35) {
  const g = mesh.geometry, pos = g.attributes.position;
  let src = g.index ? g.index.array : null;
  const nTri = src ? src.length / 3 : pos.count / 3;
  const tileOf = new Int32Array(nTri), cell = new Map(), tiles = [];
  const ax = pos.array;
  for (let t = 0; t < nTri; t++) {
    const i0 = src ? src[t * 3] : t * 3, i1 = src ? src[t * 3 + 1] : t * 3 + 1, i2 = src ? src[t * 3 + 2] : t * 3 + 2;
    const cx = (ax[i0 * 3] + ax[i1 * 3] + ax[i2 * 3]) / 3, cz = (ax[i0 * 3 + 2] + ax[i1 * 3 + 2] + ax[i2 * 3 + 2]) / 3;
    const key = Math.floor(cx / tile) * 100003 + Math.floor(cz / tile);
    let id = cell.get(key); if (id === undefined) { id = tiles.length; cell.set(key, id); tiles.push({ n: 0, box: new T.Box3() }); }
    tileOf[t] = id; tiles[id].n++;
    for (const i of [i0, i1, i2]) tiles[id].box.expandByPoint(cp.set(ax[i * 3], ax[i * 3 + 1], ax[i * 3 + 2]));
  }
  let o = 0; for (const tl of tiles) { tl.start = o; o += tl.n * 3; tl.fill = tl.start; }
  const sorted = new Uint32Array(nTri * 3);
  for (let t = 0; t < nTri; t++) {
    const tl = tiles[tileOf[t]];
    for (let k = 0; k < 3; k++) sorted[tl.fill++] = src ? src[t * 3 + k] : t * 3 + k;
  }
  const live = new Uint32Array(sorted.length); live.set(sorted);
  const ia = new T.BufferAttribute(live, 1); ia.setUsage(T.DynamicDrawUsage); g.setIndex(ia);
  g.computeBoundingSphere(); g.boundingSphere.radius += 1; mesh.frustumCulled = false;   // tiles do the culling now
  let sig = '', total = nTri; const last = new T.Matrix4();
  mesh.onBeforeRender = (r, sc, cam) => {
    if (cam !== MAIN) return;
    pv.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    if (pv.equals(last) && sig) return; last.copy(pv);
    frustum.setFromProjectionMatrix(pv); cam.getWorldPosition(cp);
    let s = '', n = 0;
    for (const tl of tiles) {
      const b = tl.box; tl.vis = frustum.intersectsBox(b) || b.distanceToPoint(cp) < near; s += tl.vis ? '1' : '0';
    }
    if (s === sig) return; sig = s;
    for (const tl of tiles) if (tl.vis) { live.set(sorted.subarray(tl.start, tl.start + tl.n * 3), n); n += tl.n * 3; }
    ia.needsUpdate = true; g.setDrawRange(0, n);
    mesh.userData.tcShown = n / 3;
  };
  mesh.userData.tileCull = { tiles: tiles.length, total }; mesh.userData.tcReset = () => { sig = ''; };
  mesh.userData.tcAll = () => { live.set(sorted); ia.needsUpdate = true; g.setDrawRange(0, sorted.length); };   // for check/tc_equiv.py
  return mesh;
}
