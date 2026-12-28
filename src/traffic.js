// Other vehicles. For now two parked rival jeepneys near the start; card 'traffic' will make them move.
import { jeepney } from './car.js';

export const rivals = [];

export function createTraffic(scene, spawn) {
  [[0, 0, 0xffb000], [6, 6, 0x7dff3a]].forEach(([dx, dz, c]) => {
    const r = jeepney(c, 0xffffff); r.position.set(spawn.x + 12 + dx, 0, -spawn.y + dz); scene.add(r); rivals.push(r);
  });
}

export function updateTraffic(dt) { /* nothing moves yet */ }
