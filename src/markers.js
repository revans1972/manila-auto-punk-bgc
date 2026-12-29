// Places that show on the big map and the mini-map (garages, fare stops). Other modules add rows; map.js draws them.
// row: { x, y, kind: 'garage' | 'stop' | 'fare', label, near (bool, set each frame: the nearest garage), hot (bool: pulse, e.g. the jeepney is wrecked) }
export const markers = [];
export const addMarker = m => { markers.push(m); return m; };
