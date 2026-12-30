// Pedestrians (card t_caeb792c). Real human shapes made with the free MPFB human maker in Blender (tools/people/build_people.py):
// 8 different people, each ONE skinned mesh / one material / one draw call, with walk, idle, wave and sit clips.
//   near copy (~3.4k tris, skinned + animated, at most SETTINGS.people.nearMax within nearRange) / far copy (~0.9k tris, same bones,
//   the near clips are shared: far copies are posed by the SAME AnimationClip objects, updated every farFrame-th frame) / nobody beyond farRange.
// Walkers keep to the pavement of the slice (runs of pavement found from the road list), walk both ways at 1.2-1.5 m/s, wait at the run ends
// (the kerb of a junction), some stand at shop fronts and the bus stop. Nobody walks on the carriageway (no crossings are painted yet).
// A jeepney coming at someone closer than flee.range: they step back from the road and shout; the car cannot hit anyone (soft barrier: it stops).
// Look: skin matte brown, cotton clothes, hair - all in one 512 px swatch+face atlas per person (no mipmaps: flat colours must not bleed).
import * as T from '../vendor/three.module.min.js';
import { GLTFLoader } from '../vendor/jsm/loaders/GLTFLoader.js';
import { D, ground, roadWidth, roadDist, hitsBuilding } from './world.js';
import { surfaceAt } from './ground.js';
import { inSlice } from './streetkit.js';
import { STOPS } from './street-props.js';
import { st, SIZE, softBlockers } from './car.js';
import { camera } from './camera.js';
import { registerTint, onTick } from './daycycle.js';
import { shout } from './audio.js';
import { SETTINGS } from './settings.js';
import { mulberry32 } from './geom.js';
import { weather } from './weather.js';
import { Q } from './quality.js';
import { LV, bridgeTopAt, prepareBridge } from './levels.js';

const S = SETTINGS.people;
const HI = Q.cfg && Q.cfg.tier === 'high', CNT = HI ? Math.round(S.count * 1.75) : S.count, STAND = HI ? Math.round(S.standers * 2) : S.standers;   // look2c: the computer tier has more people (pavements read as busy); phone keeps its count
const WALK = /footway|path|steps|pedestrian|cycleway|service|track|corridor|bridleway/;
const MODELS = [];           // per model: { near: Group, far: Group, clips: {walk, idle, wave, sit}, female }
const FEMALE = [false, true, false, false, true, true, false, false];
export const people = { walkers: [], near: 0, far: 0, shouts: 0, fled: 0, stats: {}, blocked: 0 };

export async function preloadPeople() {
  const loader = new GLTFLoader();
  const load = f => loader.loadAsync('models/people/' + f + '.glb');
  const list = await Promise.all(Array.from({ length: S.models }, async (_, i) => {
    const [n, f] = await Promise.all([load('p' + i), load('p' + i + '-lo')]);
    return { n, f, i };
  }));
  for (const { n, f, i } of list) {
    const near = n.scene, far = f.scene, mats = [];
    let mat = null;
    near.traverse(o => { if (o.isMesh) { mat = o.material; o.userData.noReflect = true; } });
    if (mat.map) { mat.map.generateMipmaps = false; mat.map.minFilter = T.LinearFilter; mat.map.anisotropy = 1; mat.map.needsUpdate = true; }
    mat.roughness = 0.8; mat.metalness = 0; mat.envMapIntensity = 0.35;
    registerTint(mat, 0xffffff);
    far.traverse(o => { if (o.isMesh) { o.material = mat; o.userData.noReflect = true; } });   // same atlas: the far UVs are the near ones
    const clips = {}; for (const c of n.animations) clips[c.name] = c;
    MODELS[i] = { near, far, clips, female: FEMALE[i] };
  }
}

/** clone a loaded skinned scene: new nodes, new skeleton, shared geometry + material */
function cloneSkinned(src) {
  const clone = src.clone(true), a = [], b = [];
  src.traverse(o => { if (o.isSkinnedMesh) a.push(o); }); clone.traverse(o => { if (o.isSkinnedMesh) b.push(o); });
  a.forEach((m, i) => { const bones = m.skeleton.bones.map(bn => clone.getObjectByName(bn.name)); b[i].bind(new T.Skeleton(bones, m.skeleton.boneInverses), m.bindMatrix); });
  return clone;
}

// ------------------------------------------------------------------------------------------------ pavement runs
let ROADS = null;
function roadSamples() {
  if (ROADS) return ROADS;
  ROADS = [];
  for (const r of D.R) {
    if (WALK.test(r.t) || roadWidth(r) < 5.5) continue;
    const pts = [];
    for (let i = 0; i < r.p.length - 1; i++) {
      const a = r.p[i], b = r.p[i + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 0.1) continue;
      const ux = (b[0] - a[0]) / L, uy = (b[1] - a[1]) / L;
      for (let d = 0; d < L; d += 1) pts.push({ x: a[0] + ux * d, y: a[1] + uy * d, ux, uy });
    }
    if (pts.some(p => inSlice(p.x, p.y))) ROADS.push({ r, pts, hw: roadWidth(r) / 2 });
  }
  return ROADS;
}
const okPoint = (x, y) => surfaceAt(x, y) === 1 && surfaceAt(x + 0.8, y) !== 2 && surfaceAt(x - 0.8, y) !== 2 && surfaceAt(x, y + 0.8) !== 2 && surfaceAt(x, y - 0.8) !== 2 && roadDist(x, y) > 1.0 && !hitsBuilding(x, y) && !hitsBuilding(x + 0.4, y) && !hitsBuilding(x - 0.4, y) && !hitsBuilding(x, y + 0.4) && !hitsBuilding(x, y - 0.4);

/** pavement run: points (x, y) and away-from-road unit normals along `side` of road R at `edge` metres off the carriageway */
function makeRun(R, i0, side, edge) {
  const at = i => { const p = R.pts[i]; if (!p) return null; const nx = -p.uy * side, ny = p.ux * side, o = R.hw + edge; return { x: p.x + nx * o, y: p.y + ny * o, nx, ny }; };
  const good = i => { const q = at(i); return q && inSlice(q.x, q.y) && okPoint(q.x, q.y) ? q : null; };
  const first = good(i0); if (!first) return null;
  const run = [first];
  for (let i = i0 + 1; ; i++) { const q = good(i); if (!q || Math.hypot(q.x - run[run.length - 1].x, q.y - run[run.length - 1].y) > 2.2) break; run.push(q); }
  for (let i = i0 - 1; ; i--) { const q = good(i); if (!q || Math.hypot(q.x - run[0].x, q.y - run[0].y) > 2.2) break; run.unshift(q); }
  if (run.length < 12) return null;
  let len = 0; run[0].s = 0; for (let k = 1; k < run.length; k++) { len += Math.hypot(run[k].x - run[k - 1].x, run[k].y - run[k - 1].y); run[k].s = len; }
  return { pts: run, len };
}
function sampleRun(run, s) {
  const p = run.pts; let lo = 0, hi = p.length - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (p[m].s <= s) lo = m; else hi = m; }
  const a = p[lo], b = p[hi], t = b.s > a.s ? Math.max(0, Math.min(1, (s - a.s) / (b.s - a.s))) : 0;
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, nx: a.nx + (b.nx - a.nx) * t, ny: a.ny + (b.ny - a.ny) * t, hx: b.x - a.x, hy: b.y - a.y, z: a.z === undefined ? undefined : a.z + (b.z - a.z) * t };
}

// ------------------------------------------------------------------------------------------------ instances
function makeInstance(model, which) {
  const root = new T.Group(); const body = cloneSkinned(MODELS[model][which]); root.add(body);
  const mixer = new T.AnimationMixer(body), acts = {};
  for (const k of Object.keys(MODELS[model].clips)) { const a = mixer.clipAction(MODELS[model].clips[k]); a.enabled = true; acts[k] = a; }
  root.visible = false; root.traverse(o => { o.userData.noReflect = true; if (o.isSkinnedMesh) { o.castShadow = false; o.receiveShadow = true; } });
  return { root, mixer, acts, clip: null, lastDt: 0 };
}
function setClip(inst, name, fade) {
  if (inst.clip === name) return;
  const next = inst.acts[name], prev = inst.clip && inst.acts[inst.clip];
  next.reset(); next.setEffectiveWeight(1); next.play();
  if (prev) { if (fade > 0) prev.crossFadeTo(next, fade, false); else prev.stop(); }
  inst.clip = name;
}

let blobMesh = null, scene0 = null;
const M4 = new T.Matrix4(), Q4 = new T.Quaternion(), V3 = new T.Vector3(), SC = new T.Vector3(), UPY = new T.Vector3(0, 1, 0);

export function initPeople(scene) {
  scene0 = scene;
  const SP = SETTINGS.slice.spawn, rng = mulberry32(0x9E0B1E), roads = roadSamples(), walkers = people.walkers;
  const inSliceRoads = roads.filter(R => R.pts.some(p => inSlice(p.x, p.y)));
  const standSpots = [];
  // ---- walkers ----
  let tries = 0;
  while (walkers.length < CNT && tries++ < 900 && inSliceRoads.length) {
    const R = inSliceRoads[Math.floor(rng() * inSliceRoads.length)];
    const idx = Math.floor(rng() * R.pts.length), p = R.pts[idx]; if (!inSlice(p.x, p.y)) continue;
    if (Math.hypot(p.x - SP.x, p.y - SP.y) > (tries < 500 ? S.focus : 400)) continue;   // most people live near the spawn street first
    const side = rng() < 0.5 ? 1 : -1, edge = S.edge[0] + (S.edge[1] - S.edge[0]) * rng();
    const run = makeRun(R, idx, side, edge); if (!run) continue;
    const standing = walkers.length >= CNT - STAND;
    mkWalker(walkers.length, run, rng, standing);
  }
  // ---- standers at the bus shelter(s) of the slice: next to the stop, facing the road ----
  let k = 0;
  for (const s of STOPS) {
    if (!inSlice(s.x, s.y) || k >= 2) continue;
    const w = walkers.find(q => q.standing && !q.fixed); if (!w) break;
    const g = [roadDist(s.x + 1, s.y) - roadDist(s.x - 1, s.y), roadDist(s.x, s.y + 1) - roadDist(s.x, s.y - 1)], gl = Math.hypot(g[0], g[1]) || 1;
    const nx = g[0] / gl, ny = g[1] / gl, px = -ny, py = nx;    // nx,ny = away from the road
    const x = s.x + px * (0.6 + 0.7 * k) + nx * 0.5, y = s.y + py * (0.6 + 0.7 * k) + ny * 0.5;
    if (!okPoint(x, y)) continue;
    w.fixed = true; w.run = { pts: [{ x, y, nx, ny, s: 0 }, { x: x + px * 0.01, y: y + py * 0.01, nx, ny, s: 0.01 }], len: 0.01 }; w.face = Math.atan2(-ny, -nx); w.kind = 'stop'; k++;
  }
  console.log(`[people] ${walkers.length} pedestrians: ${walkers.filter(w => !w.standing).length} walking, ${walkers.filter(w => w.standing).length} standing`);
  // ---- soft contact shadow: one instanced disc for everyone drawn ----
  const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d'), gr = x.createRadialGradient(32, 32, 2, 32, 32, 31);
  gr.addColorStop(0, 'rgba(0,0,0,1)'); gr.addColorStop(0.55, 'rgba(0,0,0,0.55)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = gr; x.fillRect(0, 0, 64, 64);
  const tex = new T.CanvasTexture(c), geo = new T.PlaneGeometry(1, 1); geo.rotateX(-Math.PI / 2);
  const mat = new T.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, opacity: S.blob.alpha, polygonOffset: true, polygonOffsetFactor: -8, polygonOffsetUnits: -8, fog: false });
  blobMesh = new T.InstancedMesh(geo, mat, CNT + 4); blobMesh.count = 0; blobMesh.frustumCulled = false; blobMesh.renderOrder = 2; blobMesh.userData.noReflect = true; blobMesh.userData.noShadow = true; scene.add(blobMesh);
  softBlockers.push(softWall);
  people.blob = blobMesh;
  addBridgeWalkers(rng);
  makeProps();
}


// ------------------------------------------------------------------------------------------------ umbrellas and bags (m38)
// Nylon umbrella: a 10-rib dome (dark navy / black / red / teal / yellow nylon, satin) on a steel shaft, held up over the head only while it is wet.
// Cotton tote / shoulder bag: a rounded box on the hip. One InstancedMesh each, so the whole crowd costs 2 draw calls. Light: scene lights + the day-cycle tint.
// Camera: judged from the chase cam (4 m behind the tricycle) and from 3 m on the pavement.
const UMB_COL = [0x1b2540, 0x15151a, 0xb3202e, 0x16807a, 0xe0b52a, 0x5b3b8c], BAG_COL = [0x8a5a3a, 0x2c3e55, 0xc9b27a, 0x6b2a3a, 0x3a3a3a];
let umbMesh = null, bagMesh = null;
const UP = { y: 1.45, fwd: 0.1, side: 0.22, r: 0.52, tilt: 0.12 };   // handle height above the feet, offset to the carrying hand, canopy radius, lean
function makeProps() {
  const col = (g, hex) => { const c = new T.Color(hex), n = g.attributes.position.count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; } g.setAttribute('color', new T.BufferAttribute(a, 3)); return g.index ? g.toNonIndexed() : g; };
  const dome = new T.SphereGeometry(UP.r, 14, 6, 0, Math.PI * 2, 0, Math.PI * 0.36); dome.scale(1, 0.62, 1); dome.translate(0, 0.62, 0);   // shallow dome: radius .52 m, 0.2 m rise
  const shaft = new T.CylinderGeometry(0.012, 0.012, 0.95, 6); shaft.translate(0, 0.17, 0);
  const tip = new T.ConeGeometry(0.02, 0.08, 6); tip.translate(0, 0.84, 0);
  const grip = new T.TorusGeometry(0.05, 0.012, 5, 8, Math.PI); grip.rotateZ(Math.PI); grip.translate(0.05, -0.31, 0);
  const ug = mergeG([col(dome, 0xffffff), col(shaft, 0x555a60), col(tip, 0x555a60), col(grip, 0x2a2a2a)]);
  const um = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.0, side: T.DoubleSide, envMapIntensity: 0.4 });   // satin nylon
  umbMesh = new T.InstancedMesh(ug, um, CNT + 4); umbMesh.count = 0; umbMesh.frustumCulled = false; umbMesh.userData.noReflect = true; umbMesh.userData.noShadow = true; registerTint(um, 0xffffff); scene0.add(umbMesh);
  const bag = new T.BoxGeometry(0.3, 0.26, 0.11, 2, 2, 1); for (const a of ['position']) { const P = bag.attributes.position; for (let i = 0; i < P.count; i++) { const x = P.getX(i), y = P.getY(i), z = P.getZ(i), k = 1 - 0.08 * (Math.abs(x) / 0.15) * (Math.abs(y) / 0.13); P.setXYZ(i, x * k, y * k, z); } }
  const strap = new T.BoxGeometry(0.025, 0.5, 0.02); strap.translate(0.1, 0.3, 0);
  const bg = mergeG([col(bag.toNonIndexed(), 0xffffff), col(strap.toNonIndexed(), 0x2a2420)]);
  const bm = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0, envMapIntensity: 0.3 });   // cotton canvas
  bagMesh = new T.InstancedMesh(bg, bm, CNT + 4); bagMesh.count = 0; bagMesh.frustumCulled = false; bagMesh.userData.noReflect = true; bagMesh.userData.noShadow = true; registerTint(bm, 0xffffff); scene0.add(bagMesh);
  people.umbrellas = umbMesh; people.bags = bagMesh;
}
function mergeG(list) { // plain concatenation of non-indexed geometries with position / normal / uv / color
  const n = list.reduce((a, g) => a + g.attributes.position.count, 0), out = {};
  for (const k of ['position', 'normal', 'color']) { const arr = new Float32Array(n * 3); let o = 0; for (const g of list) { arr.set(g.attributes[k].array, o); o += g.attributes[k].array.length; } out[k] = arr; }
  const g = new T.BufferGeometry(); for (const k in out) g.setAttribute(k, new T.BufferAttribute(out[k], 3)); return g;
}
const _c = new T.Color(), _q = new T.Quaternion(), _e = new T.Euler(), _p = new T.Vector3(), _s = new T.Vector3();

function mkWalker(i, run, rng, standing) {
  const model = i % S.models, near = makeInstance(model, 'near'), far = makeInstance(model, 'far');
  scene0.add(near.root); scene0.add(far.root);
  const dir = rng() < 0.5 ? 1 : -1, speed = S.speed[0] + (S.speed[1] - S.speed[0]) * rng();
  const w = { id: i, model, female: MODELS[model].female, near, far, run, dir, speed: standing ? 0 : speed, s: standing ? run.len * (0.2 + 0.6 * rng()) : run.len * rng(), standing, fixed: false, kind: standing ? 'shop' : 'walk',
    state: standing ? 'idle' : 'walk', wait: standing ? 1e9 : 0, lat: 0, latTarget: 0, face: null, yaw: 0, x: 0, y: 0, d: 999, lod: 'none', anim: 0, cool: 0, offs: rng() * 3, hd: 0 };
  w.nextStop = 4 + rng() * 14;
  w.umb = rng() < 0.55 ? 1 + Math.floor(rng() * UMB_COL.length) : 0; w.bag = rng() < 0.4 ? 1 + Math.floor(rng() * BAG_COL.length) : 0; w.bagSide = rng() < 0.5 ? -1 : 1; w.strideK = 0.88 + rng() * 0.26; w.umbOpen = 0; w.hurry = 0.85 + rng() * 0.45;   // m38: who carries what, own stride length, own hurry in the rain
  if (standing) { const q = sampleRun(run, w.s); w.face = Math.atan2(q.ny, q.nx); w.lat = 0; }   // shop stander: face the buildings (away from the road)
  w.yaw = standing ? w.face : Math.atan2(sampleRun(run, w.s).hy * dir, sampleRun(run, w.s).hx * dir);
  people.walkers.push(w);
  place(w, 0); return w;
}

function place(w, dt) {
  const q = sampleRun(w.run, w.s);
  const lat = w.lat;
  w.x = q.x + q.nx * lat; w.y = q.y + q.ny * lat;
  w.hx = q.hx; w.hy = q.hy; w.z = q.z;   // bridges2: z is the deck / stair height for a walker on a footbridge (undefined = the ground)
}

// ------------------------------------------------------------------------------------------------ the car cannot hit anyone
const near2 = [];   // people within a few metres of the car this frame: [x, y]
function softWall(nx, ny, a) {
  const c = Math.cos(a), s = Math.sin(a), hl = SIZE.length / 2 + S.carMargin, hw = SIZE.width / 2 + S.carMargin;
  for (const p of near2) {
    const dx = p[0] - nx, dy = p[1] - ny, l = dx * c + dy * s, w = -dx * s + dy * c;
    if (Math.abs(l) < hl + S.body && Math.abs(w) < hw + S.body) { people.blocked++; return true; }
  }
  return false;
}

// ------------------------------------------------------------------------------------------------ per frame
let frame = 0, shoutCool = 0;
const order = [];
export function updatePeople(dt) {
  if (!people.walkers.length) return;
  frame++; shoutCool -= dt;
  const cx = camera.position.x, cy = -camera.position.z, carx = st.x, cary = st.y, ca = Math.cos(st.a), sa = Math.sin(st.a);
  near2.length = 0;
  for (const w of people.walkers) {
    // ---- logic (all walkers, cheap) ----
    w.cool -= dt;
    if (w.state === 'walk' && !w.fixed) {
      // traffic1: never walk into the player's vehicle - wait at its side until it moves (a parked car on the pavement is an obstacle, not a doorway)
      if (!w.bridge) { const q = sampleRun(w.run, Math.max(0, Math.min(w.run.len, w.s + w.dir * 0.8))), px = q.x + q.nx * w.lat - carx, py = q.y + q.ny * w.lat - cary;
        if (Math.abs(px * ca + py * sa) < SIZE.length / 2 + 0.5 && Math.abs(-px * sa + py * ca) < SIZE.width / 2 + 0.5) { place(w, dt); w.d = Math.hypot(w.x - cx, w.y - cy); if (w.d < 14) near2.push([w.x, w.y]); w.cool -= 0; continue; } }
      w.s += w.dir * w.speed * (1 + (w.hurry - 1) * Math.min(1, weather.wet * 2)) * dt;   // m38: in the rain some hurry, some dawdle
      if (w.s <= 0 || w.s >= w.run.len) { w.s = Math.max(0, Math.min(w.run.len, w.s)); w.state = 'idle'; w.wait = S.pauseEnd[0] + Math.random() * (S.pauseEnd[1] - S.pauseEnd[0]); w.dir = -w.dir; w.atEnd = true; }   // stops at the kerb, then turns round
      else if (Math.random() < S.pauseMid[0] * dt) { w.state = 'idle'; w.wait = S.pauseMid[1] + Math.random() * (S.pauseMid[2] - S.pauseMid[1]); w.atEnd = false; }
    } else if (w.state === 'idle' && !w.standing) { w.wait -= dt; if (w.wait <= 0) w.state = 'walk'; }
    // a car coming at me: step back from the road, shout once in a while
    const dx = w.x - carx, dy = w.y - cary, dist = Math.hypot(dx, dy), ahead = dx * ca + dy * sa;
    if (w.bridge) { w.lat = -0.42 * w.dir; w.latTarget = w.lat; }   // bridges2: on a footbridge nobody steps back from a car (it is 6 m below); keep to one side, the side changes with the walking direction
    else if (dist < S.flee.range && st.v > 2 && ahead > -1) {
      const aim = Math.abs(-dx * sa + dy * ca);   // sideways distance to the car's line
      if (aim < SIZE.width / 2 + 3.5) {
        w.latTarget = S.flee.stepBack;
        if (w.cool <= 0 && shoutCool <= 0 && dist < S.flee.range * 0.8) { w.cool = S.flee.cool; shoutCool = 1.3; people.shouts++; shout(dist, w.female, w.id); people.lastShout = { id: w.id, d: dist, t: performance.now() }; if (w.state === 'idle' || !w.fled) { people.fled++; w.fled = true; } }
      }
    } else if (dist > S.flee.range * 1.3 || st.v < 1) w.latTarget = 0;
    if (w.lat !== w.latTarget) {
      const step = S.flee.speed * dt, want = w.latTarget, nl = w.lat + Math.max(-step, Math.min(step, want - w.lat));
      const q = sampleRun(w.run, w.s), tx = q.x + q.nx * nl, ty = q.y + q.ny * nl;
      if (nl < w.lat || (!hitsBuilding(tx, ty) && surfaceAt(tx, ty) !== 2)) w.lat = nl; else w.latTarget = w.lat;
    }
    place(w, dt);
    // shop standers shuffle to face the street sometimes - no: keep facing the shop
    if (dist < 14 && !w.bridge) near2.push([w.x, w.y]);
    // push out of the car body if it is on top of someone (e.g. the car was driven onto the pavement)
    if (dist < 5 && !w.bridge) { const l = (w.x - carx) * ca + (w.y - cary) * sa, wd = -(w.x - carx) * sa + (w.y - cary) * ca, hl = SIZE.length / 2 + 0.3, hw = SIZE.width / 2 + 0.3;
      if (Math.abs(l) < hl && Math.abs(wd) < hw) {   // traffic1: step out of the body - away from the road if that spot is free (not a wall, not the carriageway), else towards the kerb, else along the pavement
        const q = sampleRun(w.run, w.s), free = (nl) => { const tx = q.x + q.nx * nl, ty = q.y + q.ny * nl; return !hitsBuilding(tx, ty) && surfaceAt(tx, ty) !== 2; };
        if (w.lat < 2.5 && free(w.lat + 0.12)) { w.lat += 0.12; w.latTarget = Math.max(w.latTarget, w.lat); }
        else if (w.lat > -1.5 && free(w.lat - 0.12)) { w.lat -= 0.12; w.latTarget = Math.min(w.latTarget, w.lat); }
        else if (w.lat > -3) { w.lat -= 0.12; w.latTarget = Math.min(w.latTarget, w.lat); }   // boxed in (wall behind, kerb ahead): onto the road edge rather than inside the car
        else { const sg = ((w.x - carx) * q.hx + (w.y - cary) * q.hy) >= 0 ? 1 : -1; w.s = Math.max(0, Math.min(w.run.len, w.s + sg * 0.2)); }
        place(w, dt); } }
    // traffic1: nobody stands inside a building footprint (a wall that grew, a wide-road shave, a push): come back to the pavement line, else slide along the run to the nearest free spot
    if ((frame + w.id) % 10 === 0 && w.kind !== 'shop' && !w.bridge && hitsBuilding(w.x, w.y)) {
      w.lat = 0; w.latTarget = 0; place(w, dt); const s0 = w.s;
      for (let k = 1; hitsBuilding(w.x, w.y) && k <= w.run.len; k++) for (const sg of [1, -1]) { w.s = Math.max(0, Math.min(w.run.len, s0 + sg * k)); place(w, dt); if (!hitsBuilding(w.x, w.y)) break; }
    }
    w.d = Math.hypot(w.x - cx, w.y - cy);
  }
  // ---- LOD: nearest few get the skinned copy, the rest within farRange the light copy ----
  order.length = 0; for (const w of people.walkers) order.push(w); order.sort((a, b) => a.d - b.d);
  let nNear = 0, nFar = 0, nb = 0;
  for (const w of order) {
    let lod = 'none';
    if (w.d < S.nearRange && nNear < S.nearMax) { lod = 'near'; nNear++; } else if (w.d < S.farRange) { lod = 'far'; nFar++; }
    if (lod !== w.lod) { w.near.root.visible = lod === 'near'; w.far.root.visible = lod === 'far'; w.lod = lod; if (lod !== 'none') w.sync = true; }
    if (lod === 'near') { const cast = w.d < S.shadowRange; if (cast !== w.cast) { w.cast = cast; w.near.root.traverse(o => { if (o.isMesh) o.castShadow = cast; }); } } else if (w.cast) { w.cast = false; w.near.root.traverse(o => { if (o.isMesh) o.castShadow = false; }); }
    if (lod === 'none') continue;
    const inst = lod === 'near' ? w.near : w.far;
    // facing: along the motion (smoothed) / stander: its fixed facing
    let want = w.face !== null && (w.standing || w.fixed) ? w.face : Math.atan2(w.hy * w.dir, w.hx * w.dir);
    if (w.state === 'idle' && !w.standing && !w.fixed && w.atEnd) want = w.yaw;   // while waiting at a kerb: stay as turned
    let dy_ = want - w.yaw; dy_ = Math.atan2(Math.sin(dy_), Math.cos(dy_)); w.yaw += dy_ * Math.min(1, dt * 7);
    const th = Math.atan2(Math.cos(w.yaw), -Math.sin(w.yaw));   // model faces +z; world forward (cos a, 0, -sin a)
    const gy0 = w.z !== undefined ? w.z : ground(w.x, w.y); inst.root.position.set(w.x, gy0, -w.y); inst.root.rotation.y = th;
    const clip = w.state === 'walk' ? 'walk' : 'idle';
    if (inst.clip !== clip || w.sync) { setClip(inst, clip, lod === 'near' ? 0.25 : 0); w.sync = false; inst.acts[clip].time = (w.offs * 0.37 % 1) * inst.acts[clip].getClip().duration; }
    const ts = clip === 'walk' ? w.speed * (1 + (w.hurry - 1) * Math.min(1, weather.wet * 2)) * (SETTINGS.people.walkClip) / (S.stride * w.strideK) : 0.85 + 0.3 * ((w.offs * 7) % 1);
    inst.acts[clip].setEffectiveTimeScale(ts);
    if (lod === 'near') inst.mixer.update(dt);
    else { inst.lastDt += dt; if ((frame + w.id) % S.farFrame === 0) { inst.mixer.update(inst.lastDt); inst.lastDt = 0; } }
    // contact shadow
    V3.set(w.x, (w.z !== undefined ? w.z : ground(w.x, w.y)) + 0.09, -w.y); SC.set(S.blob.r * 2.6, 1, S.blob.r * 2.6); Q4.identity(); M4.compose(V3, Q4, SC); blobMesh.setMatrixAt(nb++, M4);
  }
  blobMesh.count = nb; blobMesh.instanceMatrix.needsUpdate = true;
  // m38: umbrellas up while it rains, bags on the hip
  let nu = 0, nbag = 0; const wetK = Math.max(0, Math.min(1, (weather.wet - 0.2) / 0.3));
  for (const w of order) {
    if (w.lod === 'none') continue;
    const inst = w.lod === 'near' ? w.near : w.far, th = inst.root.rotation.y, ct = Math.cos(th), sn = Math.sin(th), y0 = inst.root.position.y;
    const to = (lx, ly, lz) => _p.set(w.x + lx * ct + lz * sn, y0 + ly, -w.y - lx * sn + lz * ct);
    if (w.umb) {
      w.umbOpen += ((wetK > 0 ? 1 : 0) - w.umbOpen) * Math.min(1, dt * 4);
      if (w.umbOpen > 0.03) { const sc = Math.max(0.02, w.umbOpen) ; const bob = w.state === 'walk' ? Math.sin(performance.now() * 0.006 * w.speed + w.offs) * 0.012 : 0;
        to(UP.side, UP.y + bob, UP.fwd); _e.set(UP.tilt * 0.6, 0, -UP.tilt); _q.setFromEuler(_e); _e.set(0, th, 0); _q.premultiply(Q4.setFromEuler(_e)); _s.set(sc, sc * (0.4 + 0.6 * w.umbOpen), sc); M4.compose(_p, _q, _s); umbMesh.setMatrixAt(nu, M4); _c.setHex(UMB_COL[w.umb - 1]); umbMesh.setColorAt(nu++, _c); }
    }
    if (w.bag) { const sw = w.state === 'walk' ? Math.sin(performance.now() * 0.005 * w.speed + w.offs * 2) * 0.12 : 0; to(w.bagSide * 0.26, 0.82, -0.02); _e.set(sw, 0, 0.05 * w.bagSide); _q.setFromEuler(_e); _e.set(0, th, 0); _s.set(1, 1, 1); const q2 = new T.Quaternion().setFromEuler(_e).multiply(_q); M4.compose(_p, q2, _s); bagMesh.setMatrixAt(nbag, M4); _c.setHex(BAG_COL[w.bag - 1]); bagMesh.setColorAt(nbag++, _c); }
  }
  umbMesh.count = nu; bagMesh.count = nbag; umbMesh.instanceMatrix.needsUpdate = true; bagMesh.instanceMatrix.needsUpdate = true; if (umbMesh.instanceColor) umbMesh.instanceColor.needsUpdate = true; if (bagMesh.instanceColor) bagMesh.instanceColor.needsUpdate = true;
  people.near = nNear; people.far = nFar;
}

// ------------------------------------------------------------------------------------------------ passengers (career card): a person at the kerb who waves, or sits
/** Make one person for the passenger card. pose: 'wave' | 'idle' | 'sit' | 'walk'. Returns { root, setPose, update(dt), model }. Origin = feet (sit: the seat plane). */
export function makePassenger(model = 0, pose = 'wave', lod = 'near') {
  const inst = makeInstance(model % S.models, lod); inst.root.visible = true;
  const api = { root: inst.root, model, inst, setPose(p) { setClip(inst, p, 0.2); inst.acts[p].timeScale = 1; }, update(dt) { inst.mixer.update(dt); } };
  api.setPose(pose); return api;
}
/** turn a root so the person faces world heading `yaw` (game angle: x east, y north) */
export const faceYaw = (root, yaw) => { root.rotation.y = Math.atan2(Math.cos(yaw), -Math.sin(yaw)); };
export const peopleDbg = { people, makePassenger, update: updatePeople, models: MODELS };

// ------------------------------------------------------------------------------------------------ people on the footbridges (card bridges2)
// The slice walkers keep to pavement runs near the spawn, so nobody would ever use a bridge. Each bridge gets its own walkers on a run that follows the deck and the stairs
// at their real height (z), one per 25 m of bridge (1..6). They walk end to end, wait at the stair feet like the others, keep to one side, and never react to a car (it is below them).
function bridgeRun(b) {
  prepareBridge(b); const pts = []; let len = 0;
  for (let s = b.e0; s <= b.e1 + 1e-6; s += 1) {
    const q = b.at(s), top = bridgeTopAt(b, s); if (top === null) continue;
    const p = { x: q[0], y: q[1], nx: -q[3], ny: q[2], z: top, s: 0 }; if (pts.length) { len += Math.hypot(p.x - pts[pts.length - 1].x, p.y - pts[pts.length - 1].y); } p.s = len; pts.push(p);
  }
  // nobody walks into a tower: keep the longest stretch of the deck whose points are clear of every building footprint (a skywalk runs into the wall at its ends)
  const ok = pts.map(p => !(hitsBuilding(p.x, p.y) || hitsBuilding(p.x + 0.6, p.y) || hitsBuilding(p.x - 0.6, p.y) || hitsBuilding(p.x, p.y + 0.6) || hitsBuilding(p.x, p.y - 0.6)));
  let best = [0, 0], i = 0; while (i < pts.length) { if (!ok[i]) { i++; continue; } let j = i; while (j < pts.length && ok[j]) j++; if (j - i > best[1] - best[0]) best = [i, j]; i = j; }
  const cut = pts.slice(best[0], best[1]); if (cut.length < 4) return null;
  const base = cut[0].s; for (const p of cut) p.s -= base; return { pts: cut, len: cut[cut.length - 1].s };
}
function addBridgeWalkers(rng) {
  let n = 0;
  for (const b of LV.bridges) {
    const run = bridgeRun(b); if (!run) continue;
    const k = Math.max(1, Math.min(6, Math.round(run.len / 25)));
    for (let i = 0; i < k; i++) { const w = mkWalker(people.walkers.length, run, rng, false); w.bridge = true; w.s = run.len * (i + rng() * 0.8) / k; place(w, 0); n++; }
  }
  people.onBridges = n;
}
