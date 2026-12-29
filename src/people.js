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

const S = SETTINGS.people;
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
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, nx: a.nx + (b.nx - a.nx) * t, ny: a.ny + (b.ny - a.ny) * t, hx: b.x - a.x, hy: b.y - a.y };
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
  while (walkers.length < S.count && tries++ < 900 && inSliceRoads.length) {
    const R = inSliceRoads[Math.floor(rng() * inSliceRoads.length)];
    const idx = Math.floor(rng() * R.pts.length), p = R.pts[idx]; if (!inSlice(p.x, p.y)) continue;
    if (Math.hypot(p.x - SP.x, p.y - SP.y) > (tries < 500 ? S.focus : 400)) continue;   // most people live near the spawn street first
    const side = rng() < 0.5 ? 1 : -1, edge = S.edge[0] + (S.edge[1] - S.edge[0]) * rng();
    const run = makeRun(R, idx, side, edge); if (!run) continue;
    const standing = walkers.length >= S.count - S.standers;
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
  blobMesh = new T.InstancedMesh(geo, mat, S.count + 4); blobMesh.count = 0; blobMesh.frustumCulled = false; blobMesh.renderOrder = 2; blobMesh.userData.noReflect = true; blobMesh.userData.noShadow = true; scene.add(blobMesh);
  softBlockers.push(softWall);
  people.blob = blobMesh;
}

function mkWalker(i, run, rng, standing) {
  const model = i % S.models, near = makeInstance(model, 'near'), far = makeInstance(model, 'far');
  scene0.add(near.root); scene0.add(far.root);
  const dir = rng() < 0.5 ? 1 : -1, speed = S.speed[0] + (S.speed[1] - S.speed[0]) * rng();
  const w = { id: i, model, female: MODELS[model].female, near, far, run, dir, speed: standing ? 0 : speed, s: standing ? run.len * (0.2 + 0.6 * rng()) : run.len * rng(), standing, fixed: false, kind: standing ? 'shop' : 'walk',
    state: standing ? 'idle' : 'walk', wait: standing ? 1e9 : 0, lat: 0, latTarget: 0, face: null, yaw: 0, x: 0, y: 0, d: 999, lod: 'none', anim: 0, cool: 0, offs: rng() * 3, hd: 0 };
  w.nextStop = 4 + rng() * 14;
  if (standing) { const q = sampleRun(run, w.s); w.face = Math.atan2(q.ny, q.nx); w.lat = 0; }   // shop stander: face the buildings (away from the road)
  w.yaw = standing ? w.face : Math.atan2(sampleRun(run, w.s).hy * dir, sampleRun(run, w.s).hx * dir);
  people.walkers.push(w);
  place(w, 0);
}

function place(w, dt) {
  const q = sampleRun(w.run, w.s);
  const lat = w.lat;
  w.x = q.x + q.nx * lat; w.y = q.y + q.ny * lat;
  w.hx = q.hx; w.hy = q.hy;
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
      w.s += w.dir * w.speed * dt;
      if (w.s <= 0 || w.s >= w.run.len) { w.s = Math.max(0, Math.min(w.run.len, w.s)); w.state = 'idle'; w.wait = S.pauseEnd[0] + Math.random() * (S.pauseEnd[1] - S.pauseEnd[0]); w.dir = -w.dir; w.atEnd = true; }   // stops at the kerb, then turns round
      else if (Math.random() < S.pauseMid[0] * dt) { w.state = 'idle'; w.wait = S.pauseMid[1] + Math.random() * (S.pauseMid[2] - S.pauseMid[1]); w.atEnd = false; }
    } else if (w.state === 'idle' && !w.standing) { w.wait -= dt; if (w.wait <= 0) w.state = 'walk'; }
    // a car coming at me: step back from the road, shout once in a while
    const dx = w.x - carx, dy = w.y - cary, dist = Math.hypot(dx, dy), ahead = dx * ca + dy * sa;
    if (dist < S.flee.range && st.v > 2 && ahead > -1) {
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
    if (dist < 14) near2.push([w.x, w.y]);
    // push out of the car body if it is on top of someone (e.g. the car was driven onto the pavement)
    if (dist < 5) { const l = (w.x - carx) * ca + (w.y - cary) * sa, wd = -(w.x - carx) * sa + (w.y - cary) * ca, hl = SIZE.length / 2 + 0.3, hw = SIZE.width / 2 + 0.3;
      if (Math.abs(l) < hl && Math.abs(wd) < hw) { const out = (hw - Math.abs(wd)) < (hl - Math.abs(l)); w.lat = Math.min(w.lat + 0.12, 2.5); w.latTarget = Math.max(w.latTarget, w.lat); void out; } }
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
    inst.root.position.set(w.x, ground(w.x, w.y), -w.y); inst.root.rotation.y = th;
    const clip = w.state === 'walk' ? 'walk' : 'idle';
    if (inst.clip !== clip || w.sync) { setClip(inst, clip, lod === 'near' ? 0.25 : 0); w.sync = false; inst.acts[clip].time = (w.offs * 0.37 % 1) * inst.acts[clip].getClip().duration; }
    const ts = clip === 'walk' ? w.speed * (SETTINGS.people.walkClip) / S.stride : 1;
    inst.acts[clip].setEffectiveTimeScale(ts);
    if (lod === 'near') inst.mixer.update(dt);
    else { inst.lastDt += dt; if ((frame + w.id) % S.farFrame === 0) { inst.mixer.update(inst.lastDt); inst.lastDt = 0; } }
    // contact shadow
    V3.set(w.x, ground(w.x, w.y) + 0.09, -w.y); SC.set(S.blob.r * 2.6, 1, S.blob.r * 2.6); Q4.identity(); M4.compose(V3, Q4, SC); blobMesh.setMatrixAt(nb++, M4);
  }
  blobMesh.count = nb; blobMesh.instanceMatrix.needsUpdate = true;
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
