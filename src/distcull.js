// perf2: distance culling of instanced props. Trees, bollards, bins, planters, lamp posts and the like are instanced per 100 m cell; three.js only drops a cell
// when it is outside the view cone, so a cell 600 m down the street cost one draw call and its full triangles for a crown a few pixels wide.
// Every frame (cheap: a few hundred spheres) a cell whose nearest point is farther than the distance for its kind is hidden. Trees go at SETTINGS.cull.trees metres,
// everything else instanced at SETTINGS.cull.props. Meshes that opt out (userData.noCull) or are not frustum-culled (effects that follow the camera) are left alone.
import * as T from '../vendor/three.module.min.js';
import { SETTINGS } from './settings.js';

let list = [], sig = '';
const c = new T.Vector3();

function rescan(scene) {
  list = [];
  scene.traverse(o => {
    if (!o.isInstancedMesh || o.userData.noCull || o.frustumCulled === false || o.userData.shadowProxy) return;
    if (!o.boundingSphere) o.computeBoundingSphere();
    list.push(o);
  });
}

/** Call once a frame, before the render passes. cam = the main camera. */
export function distanceCull(scene, cam) {
  const key = scene.children.length + ':' + (list.length ? 1 : 0);
  if (key !== sig) { sig = key; rescan(scene); }
  const K = SETTINGS.cull, cx = cam.position.x, cy = cam.position.y, cz = cam.position.z;
  for (const o of list) {
    const bs = o.boundingSphere; c.copy(bs.center).applyMatrix4(o.matrixWorld);
    const d = Math.hypot(c.x - cx, c.y - cy, c.z - cz) - bs.radius * (o.matrixWorld.elements[0] || 1);
    const lim = /^tree-/.test(o.name) ? K.trees : K.props;
    if (d > lim) { if (o.visible) { o.visible = false; o.userData._dc = true; } }
    else if (o.userData._dc) { o.visible = true; o.userData._dc = false; }
  }
}
