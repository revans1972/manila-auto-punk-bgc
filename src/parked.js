// Parked tricycles at the kerb of the slice street (card t_0ad6b800): the modelled Blender tricycle, standing still.
import * as T from '../vendor/three.module.min.js';
import { makeTricycle, TRICYCLES } from './vehicles.js';
import { makeFarTricycle } from './trafficmodels.js';
import { vehicleProxy } from './shadows.js';
import { ground } from './world.js';
import { SETTINGS } from './settings.js';

export function addParked(scene) {
  const S = SETTINGS.slice.spawn, P = SETTINGS.parked, ca = Math.cos(S.a), sa = Math.sin(S.a);
  P.list.forEach(([ahead, side, livery, turn]) => {
    const x = S.x + ca * ahead + sa * side, y = S.y + sa * ahead - ca * side;   // side: metres to the right of the road centre
    const o = TRICYCLES[livery % TRICYCLES.length], v = makeTricycle(o, true), u = v.userData, w = new T.Group();
    w.add(v); vehicleProxy(w, v, makeFarTricycle(o, u.length, u.width, u.height));
    w.position.set(x, ground(x, y), -y); w.rotation.y = S.a - Math.PI / 2 + (turn || 0); w.userData.parked = true; w.scale.setScalar(SETTINGS.vehicleScale); scene.add(w);
  });
}
