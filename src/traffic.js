// Other vehicles: parked rival jeepneys and tricycles, each a different livery (seeded). The 'traffic' card will drive them.
import { makeJeepney, makeTricycle, JEEPNEYS, TRICYCLES, addHeadlightPool } from './vehicles.js';
import { ground } from './world.js';
import { trackVehicle } from './reflect.js';

export const rivals = [];
const MAX_VEHICLES = 14; // draw budget: 5 calls each (+1 light pool); never more than this alive at once
let live = 0;

/** spawnVehicle('jeepney' | 'tricycle', liveryIndex) -> THREE.Group (front = -z, ground y = 0), or null over the cap. Caller positions and adds it. */
export function spawnVehicle(kind, liveryIndex = 0) {
  if (live >= MAX_VEHICLES - 1) return null; // -1: the player
  const rows = kind === 'tricycle' ? TRICYCLES : JEEPNEYS;
  const v = (kind === 'tricycle' ? makeTricycle : makeJeepney)(rows[((liveryIndex % rows.length) + rows.length) % rows.length], true); // traffic uses the -lo models
  addHeadlightPool(v); v.userData.liveryIndex = liveryIndex; live++; return v;
}

// small seeded generator so the same liveries stand in the same places every load
function seeded(n) { let s = n; return () => (s = (s * 16807) % 2147483647) / 2147483647; }

export function createTraffic(scene, spawn) {
  const R = seeded(4242), COUNT = 9, jOrder = [...Array(JEEPNEYS.length).keys()].slice(1), tOrder = [...Array(TRICYCLES.length).keys()];
  const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(R() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  shuffle(jOrder); shuffle(tOrder);
  const fx = Math.cos(spawn.a), fy = Math.sin(spawn.a), lx = -fy, ly = fx; // forward and left on the ground plane
  for (let i = 0; i < COUNT; i++) {
    const kind = i % 3 === 1 ? 'tricycle' : 'jeepney';
    const v = spawnVehicle(kind, kind === 'tricycle' ? tOrder.pop() : jOrder.pop()); if (!v) break;
    const d = 22 + i * 13 + R() * 4, side = i % 2 ? 3.4 : -3.4 - R();      // alternate kerbs, parked along the road
    const x = spawn.x + fx * d + lx * side, y = spawn.y + fy * d + ly * side;
    v.position.set(x, ground(x, y), -y); v.rotation.y = spawn.a - Math.PI / 2 + (side > 0 ? 0 : Math.PI * (R() < 0.3 ? 1 : 0));
    scene.add(v); rivals.push(v); trackVehicle(v, false);
  }
}

export function updateTraffic(dt) { /* nothing moves yet */ }
