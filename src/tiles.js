// The city in square packs (card bs2). Every building belongs to one square tile (SETTINGS.tiles.size, 128 m). Only tiles near the camera
// exist: a tile within loadR is built (over several frames, a few buildings at a time, so nothing hitches), shown, and left alone while it stays
// inside dropR; beyond dropR its meshes are thrown away. Slice tiles (the street kit stands on them) are pinned and never dropped.
// Far away the tall buildings live on in the one merged skyline mesh (skyline.js).
import * as T from '../vendor/three.module.min.js';
import { SETTINGS } from './settings.js';
import { newSink, sinkMeshes, sinkTris } from './facades.js';
import { markShadows } from './shadows.js';
import { onTick } from './daycycle.js';
import { camera } from './camera.js';

const TS = SETTINGS.tiles;
export const tiles = new Map();
export const tileStats = { size: TS.size, loadR: TS.loadR, dropR: TS.dropR, buildings: 0, built: 0, dropped: 0, rebuilt: 0, maxFrameMs: 0, framesBuilding: 0, startupMs: 0, startupTiles: 0, tileMsMax: 0, tileMsAvg: 0, tileMsSum: 0 };   // m32: load times (start-up block, per streamed tile)
const listeners = [];
let scene = null, buildFn = null, queue = [];

/** descs: [{ id, cx, cy (map metres), slice, ... }] one per building. buildFn(desc, sink) fills the sink. */
export function registerTiles(sc, descs, build) {
  scene = sc; buildFn = build; tileStats.buildings = descs.length;
  for (const d of descs) {
    const i = Math.floor(d.cx / TS.size), j = Math.floor(-d.cy / TS.size), key = i + ',' + j;
    let t = tiles.get(key);
    if (!t) tiles.set(key, t = { key, x0: i * TS.size, x1: (i + 1) * TS.size, z0: j * TS.size, z1: (j + 1) * TS.size, items: [], pinned: false, state: 'idle', sink: null, at: 0, meshes: null, builds: 0, tris: 0 });
    t.items.push(d); if (d.slice) t.pinned = true; d.tile = key;
  }
}
export const onTileChange = fn => listeners.push(fn);
export const loadedTileKeys = () => { const s = new Set(); for (const t of tiles.values()) if (t.state === 'ready') s.add(t.key); return s; };
const dist = (t, x, z) => Math.hypot(Math.max(t.x0 - x, 0, x - t.x1), Math.max(t.z0 - z, 0, z - t.z1));

function finish(t) {
  const m = sinkMeshes(t.sink); t.tris = sinkTris(t.sink); t.sink = null;
  for (const k of ['far', 'near']) if (m[k]) { m[k].frustumCulled = true; m[k].userData.tileLod = k; if (k === 'near') m[k].visible = false; scene.add(m[k]); markShadows(m[k]); }
  t.meshes = m; t.state = 'ready'; t.builds++; tileStats.built++; if (t.builds > 1) tileStats.rebuilt++;
  for (const f of listeners) f();
}
function drop(t) {
  for (const k of ['far', 'near']) if (t.meshes && t.meshes[k]) { scene.remove(t.meshes[k]); t.meshes[k].geometry.dispose(); }
  t.meshes = null; t.state = 'idle'; t.at = 0; t.tris = 0; tileStats.dropped++;
  for (const f of listeners) f();
}
/** build tile t completely, right now (start-up) */
function buildNow(t) { const t0 = performance.now(); t.sink = newSink(); for (const d of t.items) buildFn(d, t.sink); finish(t); tileStats.startupMs += performance.now() - t0; tileStats.startupTiles++; }

/** Start-up: everything within loadR of (x, z) world metres is built before the first frame. */
export function loadAround(x, z) { for (const t of tiles.values()) if (t.state === 'idle' && dist(t, x, z) < TS.loadR) buildNow(t); }

/** check scripts only (road_clear.py): build every tile now, so the whole city is in the scene */
export function loadAllTiles() { for (const t of tiles.values()) if (t.state === 'idle') buildNow(t); }

export const tileMeshes = () => { const r = []; for (const t of tiles.values()) if (t.meshes) for (const k of ['far', 'near']) if (t.meshes[k]) r.push(t.meshes[k]); return r; };

let cur = null;
export function updateTiles(x, z) {
  // choose what to do: drop far tiles, queue near ones
  for (const t of tiles.values()) {
    const d = dist(t, x, z);
    if (t.state === 'ready') {
      if (!t.pinned && d > TS.dropR) drop(t);
      else if (t.meshes.near) t.meshes.near.visible = d < TS.nearR;
    } else if (t.state === 'idle' && d < TS.loadR) { t.state = 'queued'; t.at = 0; queue.push(t); }
    else if (t.state === 'queued' && d > TS.dropR) { t.state = 'idle'; queue = queue.filter(q => q !== t); if (cur === t) { cur = null; } }
  }
  if (!cur && queue.length) { queue.sort((a, b) => dist(a, x, z) - dist(b, x, z)); cur = queue.shift(); cur.state = 'building'; cur.at = 0; cur.ms = 0; cur.sink = newSink(); }
  if (!cur) return;
  const t0 = performance.now(); let n = 0;
  while (cur.at < cur.items.length && n < TS.perFrame && (n === 0 || performance.now() - t0 < TS.budgetMs)) { buildFn(cur.items[cur.at++], cur.sink); n++; }
  const ms = performance.now() - t0; cur.ms += ms;
  if (cur.at >= cur.items.length) { const tm = cur.ms + (performance.now() - t0 - ms); tileStats.tileMsSum += tm; tileStats.tileMsMax = Math.max(tileStats.tileMsMax, tm); tileStats.tileMsAvg = tileStats.tileMsSum / Math.max(1, tileStats.built - tileStats.startupTiles + 1); finish(cur); cur = null; } tileStats.framesBuilding++; if (ms > tileStats.maxFrameMs) tileStats.maxFrameMs = ms;
}
export function initTileStreaming() { onTick(() => { if (camera.position.lengthSq() > 1) updateTiles(camera.position.x, camera.position.z); }); }   // (the camera sits at the origin until the first camera update)
export const tileDebug = () => ({ stats: tileStats, ready: [...tiles.values()].filter(t => t.state === 'ready').map(t => t.key), queued: queue.length + (cur ? 1 : 0), total: tiles.size });
