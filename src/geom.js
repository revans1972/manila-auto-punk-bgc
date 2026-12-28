// Small geometry helpers shared by the building / sign code.
import * as T from '../vendor/three.module.min.js';

// mulberry32: tiny seeded PRNG, pure function of the seed (no Math.random anywhere in the city)
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Merge BufferGeometries that share attributes. Handles indexed and non-indexed input.
export function mergeGeometries(geos) {
  let vCount = 0, iCount = 0, hasNormal = false, hasUV = false;
  for (const g of geos) {
    const p = g.attributes.position;
    vCount += p.count;
    iCount += g.index ? g.index.count : p.count;
    if (g.attributes.normal) hasNormal = true;
    if (g.attributes.uv) hasUV = true;
  }
  const pos = new Float32Array(vCount * 3);
  const normal = hasNormal ? new Float32Array(vCount * 3) : null;
  const uv = hasUV ? new Float32Array(vCount * 2) : null;
  const index = (vCount > 65535) ? new Uint32Array(iCount) : new Uint16Array(iCount);
  let vOff = 0, iOff = 0;
  for (const g of geos) {
    const p = g.attributes.position, n = g.attributes.normal, u = g.attributes.uv;
    for (let i = 0; i < p.count; i++) {
      const base = (vOff + i) * 3;
      pos[base] = p.getX(i); pos[base + 1] = p.getY(i); pos[base + 2] = p.getZ(i);
      if (normal && n) { normal[base] = n.getX(i); normal[base + 1] = n.getY(i); normal[base + 2] = n.getZ(i); }
      if (uv && u) { const ub = (vOff + i) * 2; uv[ub] = u.getX(i); uv[ub + 1] = u.getY(i); }
    }
    if (g.index) { const idx = g.index; for (let i = 0; i < idx.count; i++) index[iOff + i] = idx.getX(i) + vOff; iOff += idx.count; }
    else { for (let i = 0; i < p.count; i++) index[iOff + i] = vOff + i; iOff += p.count; }
    vOff += p.count;
  }
  const out = new T.BufferGeometry();
  out.setAttribute('position', new T.BufferAttribute(pos, 3));
  if (normal) out.setAttribute('normal', new T.BufferAttribute(normal, 3));
  if (uv) out.setAttribute('uv', new T.BufferAttribute(uv, 2));
  out.setIndex(new T.BufferAttribute(index, 1));
  return out;
}

// A growing bucket of raw triangles (position, normal, uv) -> one BufferGeometry.
export class Bucket {
  constructor() { this.pos = []; this.nor = []; this.uv = []; this.col = []; this.idx = []; this.n = 0; }
  // quad A0,B0,B1,A1 (each [x,y,z]) with per-corner uv; winding fixed so the front faces along normal n
  // col: optional [c0,c1,c2,c3] rgb per corner (vertex colours, default white) - glass towers use it for tint + reflection patches (card m20)
  quad(a0, b0, b1, a1, uv, n, col) {
    const ux = b0[0] - a0[0], uy = b0[1] - a0[1], uz = b0[2] - a0[2];
    const vx = b1[0] - a0[0], vy = b1[1] - a0[1], vz = b1[2] - a0[2];
    const dot = (uy * vz - uz * vy) * n[0] + (uz * vx - ux * vz) * n[1] + (ux * vy - uy * vx) * n[2];
    const base = this.n;
    let k = 0;
    for (const [p, t] of [[a0, uv[0]], [b0, uv[1]], [b1, uv[2]], [a1, uv[3]]]) {
      this.pos.push(p[0], p[1], p[2]); this.nor.push(n[0], n[1], n[2]); this.uv.push(t[0], t[1]);
      const c = col ? col[k++] : null; if (c) this.col.push(c[0], c[1], c[2]); else this.col.push(1, 1, 1);
    }
    this.n += 4;
    if (dot >= 0) this.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    else this.idx.push(base, base + 2, base + 1, base, base + 3, base + 2);
  }
  geometry() {
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new T.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('uv', new T.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new T.Float32BufferAttribute(this.col, 3));
    g.setIndex(this.n > 65535 ? new T.Uint32BufferAttribute(this.idx, 1) : new T.Uint16BufferAttribute(this.idx, 1));
    return g;
  }
}

// Cut one big InstancedMesh into one per map cell (same geometry + material, same look) so the renderer's frustum culling
// can skip the cells that are out of view. Without it every instance of a mesh counts in every frame.
export function splitInstanced(scene, mesh, cell) {
  const m = new T.Matrix4(), groups = new Map();
  for (let i = 0; i < mesh.count; i++) {
    mesh.getMatrixAt(i, m);
    const key = Math.floor(m.elements[12] / cell) * 100003 + Math.floor(m.elements[14] / cell);
    let l = groups.get(key); if (!l) groups.set(key, l = []); l.push(i);
  }
  scene.remove(mesh);
  for (const ids of groups.values()) {
    const sub = new T.InstancedMesh(mesh.geometry, mesh.material, ids.length);
    ids.forEach((src, k) => { mesh.getMatrixAt(src, m); sub.setMatrixAt(k, m); });
    sub.instanceMatrix.needsUpdate = true; sub.userData = mesh.userData; sub.renderOrder = mesh.renderOrder; sub.name = mesh.name;
    if (sub.computeBoundingSphere) sub.computeBoundingSphere();
    scene.add(sub);
  }
}
