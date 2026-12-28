// World: ground, parks, roads, pavements, buildings, collision. Data comes from window.BGC (data/*.js).
import * as T from '../vendor/three.module.min.js';
import { facadeMaterial, facadeMaterialCount, variantForBuilding, tileUVs } from './facades.js';
import { registerTint } from './daycycle.js';
import { litMagenta } from './palette/night.js';

const tinted = (mat, c) => { registerTint(mat, c); return mat; }; // colour follows the hour (daycycle.js)
const TG = window.BGC.elev;
export const D = window.BGC.city;

export function ground(x, y) { // x east, y north, metres from centre; bilinear over the grid
  const h = TG.S, N = TG.N; let fi = x / h + (N - 1) / 2, fj = y / h + (N - 1) / 2;
  fi = Math.max(0, Math.min(N - 1.001, fi)); fj = Math.max(0, Math.min(N - 1.001, fj));
  const i = Math.floor(fi), j = Math.floor(fj), u = fi - i, v = fj - j, g = TG.g;
  return (g[j][i] * (1 - u) + g[j][i + 1] * u) * (1 - v) + (g[j + 1][i] * (1 - u) + g[j + 1][i + 1] * u) * v;
}

export function roadWidth(r) { return r.t.match(/primary|trunk/) ? 10 : (r.t.match(/secondary|tertiary/) ? 7 : 4); }

// flat list of triangle positions -> one mesh with up-pointing normals
function flatMesh(pos, color, material) {
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  const n = new Float32Array(pos.length); for (let i = 0; i < n.length; i += 3) n[i + 1] = 1;
  g.setAttribute('normal', new T.Float32BufferAttribute(n, 3));
  return new T.Mesh(g, material || new T.MeshLambertMaterial({ color, side: T.DoubleSide }));
}

function addGround(scene) {
  const gp = new T.PlaneGeometry(2400, 2400, 80, 80); gp.rotateX(-Math.PI / 2);
  for (let k = 0; k < gp.attributes.position.count; k++) gp.attributes.position.setY(k, ground(gp.attributes.position.getX(k), -gp.attributes.position.getZ(k)) - 0.2);
  gp.computeVertexNormals();
  scene.add(new T.Mesh(gp, tinted(new T.MeshLambertMaterial({ color: 0xb9b0a0 }), 0xb9b0a0)));
}

function addParks(scene) {
  const parkMat = tinted(new T.MeshLambertMaterial({ color: 0x123d2c, side: T.DoubleSide }), 0x123d2c); // one shared material
  D.P.forEach(p => {
    const s = new T.Shape(); p.forEach((q, i) => i ? s.lineTo(q[0], q[1]) : s.moveTo(q[0], q[1]));
    const m = new T.Mesh(new T.ShapeGeometry(s), parkMat);
    m.rotation.x = -Math.PI / 2; m.position.y = 0.05; scene.add(m);
  });
}

function addRoads(scene) { // one merged mesh of quads
  const pos = [];
  D.R.forEach(r => {
    const w = roadWidth(r);
    for (let i = 0; i < r.p.length - 1; i++) {
      const a = r.p[i], b = r.p[i + 1]; const dx = b[0] - a[0], dy = b[1] - a[1]; const L = Math.hypot(dx, dy) || 1;
      const nx = -dy / L * w / 2, ny = dx / L * w / 2;
      const q = [[a[0] + nx, a[1] + ny], [b[0] + nx, b[1] + ny], [b[0] - nx, b[1] - ny], [a[0] - nx, a[1] - ny]];
      [0, 1, 2, 0, 2, 3].forEach(k => pos.push(q[k][0], ground(q[k][0], q[k][1]) + 0.08, -q[k][1]));
    }
  });
  // wet night asphalt: near-black, low roughness so the sun/sky light gives a sheen (no env map: cheap, no reflection pass)
  scene.add(flatMesh(pos, 0x17171c, tinted(new T.MeshStandardMaterial({ color: 0x17171c, roughness: 0.25, metalness: 0, side: T.DoubleSide }), 0x17171c)));
}

function addPavements(scene) { // 2.5 m strips either side of each road, 15 cm kerb height
  const pos = [];
  D.R.forEach(r => {
    const w = roadWidth(r);
    for (let i = 0; i < r.p.length - 1; i++) {
      const a = r.p[i], b = r.p[i + 1]; const dx = b[0] - a[0], dy = b[1] - a[1]; const L = Math.hypot(dx, dy) || 1;
      const ux = -dy / L, uy = dx / L; const inner = w / 2, outer = w / 2 + 2.5;
      [1, -1].forEach(s => {
        const q = [[a[0] + ux * s * inner, a[1] + uy * s * inner], [b[0] + ux * s * inner, b[1] + uy * s * inner],
                   [b[0] + ux * s * outer, b[1] + uy * s * outer], [a[0] + ux * s * outer, a[1] + uy * s * outer]];
        [0, 1, 2, 0, 2, 3].forEach(k => pos.push(q[k][0], ground(q[k][0], q[k][1]) + 0.15, -q[k][1]));
      });
    }
  });
  scene.add(flatMesh(pos, 0xc9c4b8, tinted(new T.MeshLambertMaterial({ color: 0xc9c4b8, side: T.DoubleSide }), 0xc9c4b8)));
}

// Night facades: every building takes one of FACADE_VARIANTS shared materials (lit-window textures, cached per variant).
function addBuildings(scene) { // extruded footprints, one shared facade material per variant
  const edgeMat = new T.LineBasicMaterial({ color: litMagenta }); // one shared edge material
  const used = new Set();
  D.B.forEach((b, i) => {
    const s = new T.Shape(); b.p.forEach((q, i) => i ? s.lineTo(q[0], q[1]) : s.moveTo(q[0], q[1]));
    const geo = tileUVs(new T.ExtrudeGeometry(s, { depth: b.h, bevelEnabled: false })); geo.rotateX(-Math.PI / 2);
    const cx = b.p.reduce((a, q) => a + q[0], 0) / b.p.length, cy = b.p.reduce((a, q) => a + q[1], 0) / b.p.length, gy = ground(cx, cy);
    const v = variantForBuilding(i); used.add(v);
    const m = new T.Mesh(geo, facadeMaterial(v)); m.position.y = gy; scene.add(m);
    const edges = new T.LineSegments(new T.EdgesGeometry(geo, 30), edgeMat); edges.position.y = gy; scene.add(edges);
  });
  console.log(`[facades] building facade materials: ${facadeMaterialCount()} (variants used: ${used.size}, buildings: ${D.B.length}, limit 4)`);
}

// ---- collision (2D footprints) ----
function bbox(poly) { let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; poly.forEach(q => { x0 = Math.min(x0, q[0]); y0 = Math.min(y0, q[1]); x1 = Math.max(x1, q[0]); y1 = Math.max(y1, q[1]); }); return [x0, y0, x1, y1]; }
function inside(x, y, poly) { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const xi = poly[i][0], yi = poly[i][1], xj = poly[j][0], yj = poly[j][1]; if (((yi > y) != (yj > y)) && (x < (xj - xi) * (y - yi) / (yj - yi) + xi)) c = !c; } return c; }
D.B.forEach(b => b.bb = bbox(b.p));
export function hitsBuilding(x, y) {
  for (const b of D.B) { const bb = b.bb; if (x < bb[0] || x > bb[2] || y < bb[1] || y > bb[3]) continue; if (inside(x, y, b.p)) return true; }
  return false;
}

// first road point whose next 60 m ahead is free of buildings; returns {x,y,a}
export function findSpawn() {
  for (const r of D.R) for (let i = 0; i < r.p.length - 1; i++) {
    const a = r.p[i], b = r.p[i + 1]; const ang = Math.atan2(b[1] - a[1], b[0] - a[0]);
    let clear = true; for (let d = 0; d <= 60; d += 4) if (hitsBuilding(a[0] + Math.cos(ang) * d, a[1] + Math.sin(ang) * d)) { clear = false; break; }
    if (clear) return { x: a[0], y: a[1], a: ang };
  }
  return { x: D.R[0].p[0][0], y: D.R[0].p[0][1], a: 0 };
}

// add every world feature here (one add... function per feature, called from buildWorld)
export function buildWorld(scene) {
  addGround(scene); addParks(scene); addRoads(scene); addPavements(scene); addBuildings(scene);
}
