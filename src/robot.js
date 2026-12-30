// Robot rider hook (?robot=1): lets check/robot_driver.py steer the vehicle and read what happened, without the keyboard.
// The robot's only job is to try to get stuck. Nothing here runs in a normal game (robotMode is false, initRobot is never called).
// Traffic, pedestrians and ride offers are switched off in robot mode (main.js) so a stuck event always means the map, not a person or a car.
// The physics run in this page, many steps per call (no rendering between): the same step() the game uses, dt = 1/30 s.
import { st, car, step, SIZE, resetDrive } from './car.js';
import { keys } from './controls.js';
import { ground, hitsBuilding, hardHit, HARD, D, roadWidth } from './world.js';
import { surfaceAt, ROAD } from './ground.js';
import { levelStats } from './levelmesh.js';
import { driveY, floorY, LV, tunnelAt, tunnelDepth, bridgeTopAt, prepareBridge } from './levels.js';
import { race } from './race.js';
import { SETTINGS } from './settings.js';

export const robotMode = new URLSearchParams(location.search).has('robot');
let DT = 1 / 30;   // drive1: check/drive_feel.py sets it (setDt) to run the same test at 30 and 60 fps
const NONE = { up: false, down: false, left: false, right: false, gas: false, brake: false, boost: false };

export function initRobot(graph) {
  const bodyHits = (x, y, a) => {   // what the footprint at x,y overlaps: 'building', 'prop:<kind>' or null (same probe points as car.js)
    const c = Math.cos(a), s = Math.sin(a), L = SIZE.length / 2 - 0.3, W = SIZE.width / 2 - 0.1;
    for (const [l, w] of [[0, 0], [L, 0], [-L, 0], [L, W], [L, -W], [-L, W], [-L, -W], [0, W], [0, -W]]) if (hitsBuilding(x + c * l - s * w, y + s * l + c * w)) return 'building';
    const was = HARD.solid; HARD.solid = true; const h = hardHit(x, y, a, L, W, null); HARD.solid = was;
    return h ? 'prop:' + h.kind + '#' + h.id : null;
  };
  const slope = (x, y, a) => { const e = 1.5, f = ground(x + Math.cos(a) * e, y + Math.sin(a) * e) - ground(x - Math.cos(a) * e, y - Math.sin(a) * e), g = ground(x - Math.sin(a) * e, y + Math.cos(a) * e) - ground(x + Math.sin(a) * e, y - Math.cos(a) * e); return Math.max(Math.abs(Math.atan(f / (2 * e))), Math.abs(Math.atan(g / (2 * e)))); };
  const wrap = a => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };

  let ev = [], T = 0, seenProp = new Set(), lastEv = {};
  const note = (kind, extra) => {   // one event per kind per ~6 m so a long overlap is one line, not hundreds
    const l = lastEv[kind]; if (l && Math.hypot(l.x - st.x, l.y - st.y) < 6 && T - l.t < 8) return; lastEv[kind] = { x: st.x, y: st.y, t: T };
    ev.push(Object.assign({ kind, t: +T.toFixed(2), x: +st.x.toFixed(1), y: +st.y.toFixed(1), a: +st.a.toFixed(2), v: +st.v.toFixed(1), road: surfaceAt(st.x, st.y) === 2 }, extra || {}));
  };
  const watch = () => {   // per-step checks that are not "stuck"
    const gy = driveY(st.x, st.y, car.position.y);   // bridges1: the level the vehicle is on
    if (!isFinite(st.x) || !isFinite(st.y) || !isFinite(car.position.y) || car.position.y < gy - 0.3) note('below_ground', { y: car.position.y, ground: gy });
    if (st.x < ROAD.X0 || st.x > ROAD.X1 || st.y < ROAD.Y0 || st.y > ROAD.Y1) note('off_map');
    const sl = slope(st.x, st.y, st.a); if (sl > 0.5 || Math.abs(car.rotation.z) > 0.5) note('tipped', { slopeDeg: +(sl * 57.3).toFixed(0), rollDeg: +(car.rotation.z * 57.3).toFixed(0) });
    const b = bodyHits(st.x, st.y, st.a); if (b) { const key = b.startsWith('prop') ? b : 'b' + Math.round(st.x / 6) + ',' + Math.round(st.y / 6); if (b.startsWith('building')) note('through_building'); else if (!seenProp.has(key)) { seenProp.add(key); note('through_prop', { prop: b }); } }
  };
  let tr = [];
  const tick = (k, n = 1) => { for (let i = 0; i < n; i++) { step(DT, k); T += DT; watch(); if (opts.trace && Math.round(T * 30) % 6 === 0) { tr.push([+T.toFixed(1), +st.x.toFixed(1), +st.y.toFixed(1), +st.a.toFixed(2), +st.v.toFixed(1), (k.up ? 'U' : '') + (k.down ? 'D' : '') + (k.left ? 'L' : '') + (k.right ? 'R' : '') + (k.brake ? 'B' : ''), bodyHits(st.x, st.y, st.a) ? 1 : 0]); if (tr.length > 4000) tr.shift(); } } };

  // ---- stuck detector: gas held, less than 2 m from the anchor for 5 s ----
  let anchor = null;
  const stuckCheck = gas => {
    if (!anchor) anchor = { x: st.x, y: st.y, t: T };
    if (Math.hypot(st.x - anchor.x, st.y - anchor.y) >= 2 || !gas) { anchor = { x: st.x, y: st.y, t: T }; return false; }
    return T - anchor.t >= 5;
  };
  const blockerAhead = () => {   // what is holding the vehicle: 'inside:<x>' = the body already overlaps something (it rotated or was pushed in), 'ahead/behind/side:<x>' = a wall within 1.5 m of the nose, tail or flank
    const own = bodyHits(st.x, st.y, st.a); if (own) return 'inside:' + own;
    const c = Math.cos(st.a), s = Math.sin(st.a), L = SIZE.length / 2, W = SIZE.width / 2;
    for (const [nm, l, w] of [['ahead', L + 1.2, 0], ['ahead', L + 1.2, W], ['ahead', L + 1.2, -W], ['behind', -L - 1.2, 0], ['side', 0, W + 1], ['side', 0, -W - 1]]) {
      const x = st.x + c * l - s * w, y = st.y + s * l + c * w; if (hitsBuilding(x, y)) return nm + ':building'; }
    const was = HARD.solid; HARD.solid = true;   // a prop touching the nose, tail or flank (rectangle test, 0.7 m reach)
    try { for (const [nm, dl, dw] of [['ahead', 0.7, 0], ['behind', -0.7, 0], ['side', 0, 0.7], ['side', 0, -0.7]]) { const h = hardHit(st.x + c * dl - s * dw, st.y + s * dl + c * dw, st.a, SIZE.length / 2 - 0.3, SIZE.width / 2 - 0.1, null); if (h) return nm + ':prop:' + h.kind + '#' + h.id; } } finally { HARD.solid = was; }
    return surfaceAt(st.x, st.y) === 0 ? 'off-road drag' : 'none'; };

  let hold = 0; let opts = {}; let path = null, vlim = [], idx = 0, acc = 0, rec = null, stuckHere = [];
  const api = {
    graph: () => ({ nodes: graph.nodes.map(n => [+n.x.toFixed(1), +n.y.toFixed(1)]), edges: graph.edges.map(e => [e.a, e.b, +e.w.toFixed(1), +e.off.toFixed(1), e.n || '', e.tn ? 1 : 0, e.ramp ? 1 : 0]) }),
    hard: () => HARD.list.map(h => [+h.x.toFixed(1), +h.y.toFixed(1), h.r, h.kind]),
    hardSolid: v => { HARD.solid = !!v; return HARD.solid; },
    buildings: () => D.B.map(b => b.p.map(q => [+q[0].toFixed(1), +q[1].toFixed(1)])),
    roads: () => D.R.map(r => ({ t: r.t, p: r.p.map(q => [+q[0].toFixed(1), +q[1].toFixed(1)]) })),
    /** look3: the same roads with their carriageway width (m), name and one-way flag - check/road_ends.py finds the free ends from this */
    roadsW: () => D.R.map(r => ({ t: r.t, n: r.n || '', ow: r.ow || '', tn: r.tn || '', w: +roadWidth(r).toFixed(2), p: r.p.map(q => [+q[0].toFixed(1), +q[1].toFixed(1)]) })),
    /** bridges1: the levels in the loaded area, for the proof scripts */
    levels: () => ({
      tunnels: LV.tunnels.map(t => ({ id: t.id, name: t.name, L: +t.L.toFixed(1), coverS: +t.coverS.toFixed(1), ow: t.ow || '', p: t.p, depth: [...Array(Math.ceil(t.L / 5) + 1).keys()].map(i => +tunnelDepth(t, Math.min(t.L, i * 5)).toFixed(2)) })),
      bridges: LV.bridges.map(b => { prepareBridge(b); const pts = []; for (let s = b.e0; s <= b.e1; s += 1) { const q = b.at(s), top = bridgeTopAt(b, s); if (top !== null) pts.push([+q[0].toFixed(1), +q[1].toFixed(1), +top.toFixed(2), +s.toFixed(1)]); } return { id: b.id, name: b.name, L: +b.L.toFixed(1), sIn: +b.sIn.toFixed(1), sOut: +b.sOut.toFixed(1), top: +b.top.toFixed(2), kind: b.kind, cross: b.cross, endIn: b.endIn, road: b.road || '', clearSign: b.clearSign, fail: b.fail || '', roofed: b.cross || b.L >= SETTINGS.levels.bridge.roofMinLen, piers: b.piers.map(s => { const q = b.at(s); return [+q[0].toFixed(1), +q[1].toFixed(1)]; }), pts, at: b.p[0].map(Math.round) }; }),
      passages: LV.passages.map(p => ({ name: p.name, L: +p.L.toFixed(1), hits: p.hits.map(h => [+h.x.toFixed(1), +h.y.toFixed(1)]), ly: p.ly })), covered: LV.covered.map(c => ({ L: +c.L.toFixed(1), at: c.r.p[0].map(Math.round) })), ways: LV.ways,
      skipped: LV.skipped, stats: levelStats }),
    bounds: () => ({ x0: ROAD.X0, x1: ROAD.X1, y0: ROAD.Y0, y1: ROAD.Y1 }),
    size: () => ({ length: SIZE.length, width: SIZE.width }),
    raceLoop: () => ({ pts: SETTINGS.race.loop, lane: SETTINGS.race.lane, gate: { x: race.gate.x, y: race.gate.y, a: race.gate.a }, len: race.len }),
    solid: (x, y) => hitsBuilding(x, y),
    overlaps: (x, y, a) => bodyHits(x, y, a),
    /** what the player can see: position, speed, heading, on a road, ground height, tilt */
    read: () => ({ x: st.x, y: st.y, a: st.a, v: st.v, onRoad: surfaceAt(st.x, st.y) === 2, surface: surfaceAt(st.x, st.y), ground: ground(st.x, st.y), drive: driveY(st.x, st.y, car.position.y), y3: car.position.y, damage: st.damage, t: T }),
    /** set the steering and gas for the next `n` steps (left/right/up/down/brake...), returns the reading */
    drive: (k, n = 1) => { tick(Object.assign({}, NONE, k), n); return api.read(); },
    setV: v => { st.v = v; return v; },
    setDt: d => { DT = d; return DT; },
    /** drive1: how many of the four wheel points (and nose / tail) are off the road surface (kerb, pavement, dirt) */
    offRoad: () => { const c = Math.cos(st.a), s = Math.sin(st.a), L = SIZE.length / 2, W = SIZE.width / 2; let n = 0; for (const [l, w] of [[L, W], [L, -W], [-L, W], [-L, -W]]) if (surfaceAt(st.x + c * l - s * w, st.y + s * l + c * w) !== 2) n++; return n; },
    place: (x, y, a, floor) => { resetDrive(); st.x = x; st.y = y; st.a = a; st.v = 0; st.damage = 0; car.position.set(x, floor ? floorY(x, y) : ground(x, y), -y); anchor = null; path = null; return api.read(); },
    take: () => { const e = ev; ev = []; return e; },
    /** follow a polyline [[x,y],...] with pure pursuit, gas held. o: { maxT (sim seconds this call), vmax (m/s), end (stop radius), expectStop } */
    start: (p, o = {}) => { path = p; vlim = p.map((q, i) => { if (o.reckless) return 99; if (i + 6 >= p.length) return 99; const h1 = Math.atan2(p[i + 3][1] - q[1], p[i + 3][0] - q[0]), h2 = Math.atan2(p[i + 6][1] - p[i + 3][1], p[i + 6][0] - p[i + 3][0]); const dh = Math.abs(wrap(h2 - h1)); return Math.max(4.5, Math.min(16, Math.sqrt(5 * 12 / Math.max(dh, 1e-3)))); });   // slow for the bends ahead (a rider brakes for corners). drive1: the turn rate now falls with speed, so the speed limit follows the bend's curvature (5 m/s2 across over a 12 m span)
       idx = 0; acc = 0; rec = null; stuckHere = []; opts = o; anchor = null; seenProp = new Set(); lastEv = {}; return p.length; },
    run: (maxT = 30) => {
      if (!path) return { done: true, idx, n: 0 };
      const t0 = T, end = path[path.length - 1], vcap = opts.vmax || 99; let aborted = false;
      while (T - t0 < maxT) {
        if (rec) {   // recovery after a stuck event: reverse out, steering away, then rejoin the path a little further on
          const k = Object.assign({}, NONE, { down: true, left: rec.s > 0, right: rec.s < 0 }); tick(k); if (T - rec.t0 > 1.6) { rec = null; anchor = null; idx = Math.min(path.length - 1, idx + 2); } continue;
        }
        // nearest point on the path ahead of idx
        let best = idx, bd = 1e9; for (let i = Math.max(0, idx - 2); i < Math.min(path.length, idx + 12); i++) { const d = Math.hypot(path[i][0] - st.x, path[i][1] - st.y); if (d < bd) { bd = d; best = i; } }
        idx = Math.max(idx, best);
        const look = Math.max(3.5, Math.min(14, 2.5 + 0.55 * Math.abs(st.v)));
        let j = idx; while (j < path.length - 1 && Math.hypot(path[j][0] - st.x, path[j][1] - st.y) < look) j++;
        const tx = path[j][0], ty = path[j][1], err = wrap(Math.atan2(ty - st.y, tx - st.x) - st.a);
        if (idx >= path.length - 1 && Math.hypot(end[0] - st.x, end[1] - st.y) < (opts.end || 5)) return { done: true, idx, n: path.length, t: T - t0 };
        if (j >= path.length - 1 && Math.hypot(end[0] - st.x, end[1] - st.y) < (opts.end || 5)) return { done: true, idx, n: path.length, t: T - t0 };
        // drive1: the wheel now takes ~0.5 s to travel and a duty-cycle of key taps no longer averages out (the wheel eases back faster than it ramps up), so the robot holds a key like a thumb:
        // steer while the nose is more than 0.05 rad from where it will be pointing (err minus the turn already under way), release inside 0.02
        const ea = err - st.turn * 0.3; let left = false, right = false; if (ea > (hold === 1 ? 0.02 : 0.05)) { left = true; hold = 1; } else if (ea < (hold === -1 ? -0.02 : -0.05)) { right = true; hold = -1; } else hold = 0;
        
        const turnHard = Math.abs(err) > 0.7, gas = !(turnHard && st.v > 6) && st.v < Math.min(vcap, vlim[idx] || 99);
        tick(Object.assign({}, NONE, { up: gas, left, right, brake: turnHard && st.v > 9 }));
        if (stuckCheck(true)) {
          const blocker = blockerAhead(), at = { x: st.x, y: st.y, a: st.a }, esc = opts.expectStop ? null : api.escape();   // after 5 s stuck: can it reverse out by itself (3 s)?
          note('stuck', { blocker, idx, of: path.length, tx: +tx.toFixed(1), ty: +ty.toFixed(1), escape_m: esc && esc.reverse_m });
          if (esc && esc.reverse_m < 2) { lastEv.trapped = null; note('trapped', { blocker, idx, x0: +at.x.toFixed(1), y0: +at.y.toFixed(1) }); }
          stuckHere.push(idx); const same = stuckHere.filter(i => Math.abs(i - idx) < 6).length;
          if (opts.expectStop) return { done: true, idx, n: path.length, stuck: true, t: T - t0 };
          if (same >= 3 || (esc && esc.reverse_m < 2)) { aborted = true; return { done: true, idx, n: path.length, aborted: true, t: T - t0 }; }
          rec = { t0: T, s: err > 0 ? -1 : 1 }; anchor = null;
        }
      }
      return { done: false, idx, n: path.length, t: T - t0 };
    },
    /** after a deliberate bump: can the vehicle drive itself out? reverse 3 s, then forward 2 s; returns metres from where it was stuck */
    escape: () => { const x0 = st.x, y0 = st.y; tick(Object.assign({}, NONE, { down: true }), 90); const d1 = Math.hypot(st.x - x0, st.y - y0); tick(Object.assign({}, NONE, { up: true }), 30); return { reverse_m: +d1.toFixed(1), after_m: +Math.hypot(st.x - x0, st.y - y0).toFixed(1) }; },
    trace: () => { const t = tr; tr = []; return t; },
    elapsed: () => T,
  };
  return api;
}
