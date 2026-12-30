// look2b: seated people for the player's vehicles. Real proportioned MPFB people (tools/people + tools/vehicles/seated_people.py): dressed, hair, painted faces,
// baked into a seated pose (sit / drive / ride) as STATIC meshes: models/people/seat-<id>-<pose>[-mid|-lo].glb. One mesh and one material per person.
//   LOD: '' = near (~3.4k triangles, computer tier player), '-mid' (~1.5k, phone player), '-lo' (~0.8k, the nearest traffic on a computer).
// MATERIAL: cotton and skin painted in one 512 px atlas, matte (roughness 0.8). LIGHT: the game's sun and sky like every other body. CAMERA: chase cam 6-14 m and the close driver's-eye view.
import * as T from '../vendor/three.module.min.js';
import { GLTFLoader } from '../vendor/jsm/loaders/GLTFLoader.js';

export const SEATED = { drive: ['p2', 'p3'], ride: ['p0', 'p2'], sit: ['p1', 'p3', 'p4', 'p5', 'p6', 'p7'] };
const JOBS = Object.entries(SEATED).flatMap(([pose, ids]) => ids.map(id => [id, pose]));
const CACHE = new Map();   // 'p2-drive-mid' -> { geo, mat }

/** load the seated people of the given level suffixes: loadSeated(['-mid']) on a phone, loadSeated(['', '-lo']) on the computer tier */
export async function loadSeated(suffixes) {
  const loader = new GLTFLoader();
  await Promise.all(JOBS.flatMap(([id, pose]) => suffixes.map(sfx => {
    const key = `${id}-${pose}${sfx}`; if (CACHE.has(key)) return null;
    return loader.loadAsync(`models/people/seat-${key}.glb`).then(g => {
      let m = null; g.scene.traverse(o => { if (o.isMesh) m = o; }); if (!m) return;
      const mat = m.material;
      if (mat.map) { mat.map.generateMipmaps = true; mat.map.anisotropy = 4; mat.map.needsUpdate = true; }
      mat.roughness = 0.8; mat.metalness = 0; mat.envMapIntensity = 0.35;
      m.updateMatrixWorld(true); const geo = m.geometry.clone().applyMatrix4(m.matrixWorld);
      CACHE.set(key, { geo, mat });
    }, () => { /* file missing: that person is left out */ });
  }).filter(Boolean)));
}

/** one seated person (shared geometry + material) or null. lvl: '' | '-mid' | '-lo'; falls back to a lighter level that is loaded */
export function seatedMesh(id, pose, lvl) {
  const c = CACHE.get(`${id}-${pose}${lvl}`) || CACHE.get(`${id}-${pose}-mid`) || CACHE.get(`${id}-${pose}-lo`) || CACHE.get(`${id}-${pose}`);
  if (!c) return null;
  const m = new T.Mesh(c.geo, c.mat); m.name = 'seated_' + id; m.userData.noWreck = true; return m;
}
export const haveSeated = () => CACHE.size > 0;

/** the seats of each vehicle, body-local metres (front = -z): hip point on the cushion top, ry = turn about up (PI = facing the front) */
export const BODY_SEATS = {
  tricycle: { rider: { p: [-0.62, 0.90, -0.02], ry: Math.PI } },
  jeepney: { driver: { p: [-0.46, 1.12, -0.40], ry: Math.PI },
    ambient: [{ p: [0.46, 1.12, -0.40], ry: Math.PI }, { p: [-0.62, 1.08, 0.40], ry: Math.PI / 2 }, { p: [0.62, 1.08, 0.40], ry: -Math.PI / 2 }, { p: [-0.62, 1.08, 1.30], ry: Math.PI / 2 },
      { p: [0.62, 1.08, 1.30], ry: -Math.PI / 2 }, { p: [-0.62, 1.08, 2.20], ry: Math.PI / 2 }, { p: [0.62, 1.08, 2.20], ry: -Math.PI / 2 }] },
};
