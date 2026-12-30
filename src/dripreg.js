// rain2: where rain drips from (awning edges, footbridge deck edges, covered-way eaves). x, y of the edge, z, ground y. Registered while the world is built; rainfx.js draws the drops, audio.js reads the cover.
export const dripPoints = [];
export function addDrip(x, y, z, gy) { dripPoints.push(x, y, z, gy); }

/** how much of the sky the listener is under (0 open street .. 1 beneath an awning edge / deck / eave, within 5 m): audio.js reads it */
export function coverAt(x, z) {
  let best = 0;
  for (let i = 0; i < dripPoints.length; i += 4) { const dx = dripPoints[i] - x, dz = dripPoints[i + 2] - z; if (dx > 5 || dx < -5 || dz > 5 || dz < -5) continue; best = Math.max(best, 1 - Math.hypot(dx, dz) / 5); }
  return best;
}
