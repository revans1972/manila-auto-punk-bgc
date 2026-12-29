// Far skyline (card bs2). ONE merged low-detail mesh of every tall building: flat walls with a baked window texture, a dark spandrel row per floor,
// lit windows at night, a glowing crown, the foot of each tower hazed into the fog colour. It stands inset 0.9 m inside the real (tile) building,
// so while a tile is loaded the real building hides it; when the tile is dropped the skyline shows. Four backdrop towers beyond the map edge (from
// SETTINGS.detail.skyline) are part of the same mesh so the city never ends in empty sky.
//
// MATERIAL: tinted curtain glass, rough 0.5 metal 0.1, flat shaded. LIGHT: scene sun colour (facadeColor); windows lit tungsten (1,0.78,0.48) or cool white at night.
// CAMERA: 400 m - 1 km away at street height, or from 60 m up looking across the roofs.
import * as T from '../vendor/three.module.min.js';
import { SETTINGS } from './settings.js';
import { mulberry32 } from './geom.js';
import { onTick, registerLight } from './daycycle.js';
import { ground, footprintClearance } from './world.js';
import { planShape } from './facades.js';

const SK = SETTINGS.farSkyline, DS = SETTINGS.detail.skyline;

// baked window texture: 8 columns x 64 rows of windows on 128 x 1024 px; day = glass + dark spandrel, lit = emissive copy (about half the windows on)
function windowTextures() {
  const W = 128, H = 1024, mk = () => { const c = document.createElement('canvas'); c.width = W; c.height = H; return c; }, d = mk(), l = mk(), g = d.getContext('2d'), e = l.getContext('2d'), r = mulberry32(4242);
  g.fillStyle = '#6f879e'; g.fillRect(0, 0, W, H); e.fillStyle = '#000'; e.fillRect(0, 0, W, H);
  for (let j = 0; j < 64; j++) for (let i = 0; i < 8; i++) {
    const x = i * 16, y = j * 16, tone = r();
    g.fillStyle = tone < 0.25 ? '#a9c6dc' : tone < 0.7 ? '#86a6c0' : '#5d7d98'; g.fillRect(x + 1, y + 2, 14, 9);        // pane (sky glint, plain, dark)
    g.fillStyle = '#34465a'; g.fillRect(x, y + 11, 16, 5); g.fillStyle = '#c4ced6'; g.fillRect(x, y, 1, 16);            // spandrel + mullion
    if (r() < 0.5) { const w = r(); e.fillStyle = w < 0.72 ? '#ffd08a' : w < 0.92 ? '#d6ecff' : '#9fc0ff'; e.fillRect(x + 2, y + 3, 12, 7); }
  }
  const tex = c => { const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.wrapS = t.wrapT = T.RepeatWrapping; t.anisotropy = 4; t.generateMipmaps = true; t.minFilter = T.LinearMipmapLinearFilter; return t; };
  return { day: tex(d), lit: tex(l) };
}

const lin = hex => { const c = new T.Color(hex); return [c.r, c.g, c.b]; };

/** descs: every building {id, poly, gy, h, tag, cx, cy, kit}. The tall ones (and four backdrop towers) become one mesh. */
export function addFarSkyline(scene, descs, spawn, typeOf) {
  const pos = [], nor = [], uv = [], col = [], glow = [], idx = []; let n = 0, count = 0;
  const quad = (a, b, c, d, uvs, nrm, tint, gl) => {
    for (const [p, t] of [[a, uvs[0]], [b, uvs[1]], [c, uvs[2]], [d, uvs[3]]]) { pos.push(p[0], p[1], p[2]); nor.push(nrm[0], nrm[1], nrm[2]); uv.push(t[0], t[1]); col.push(tint[0], tint[1], tint[2]); glow.push(gl); }
    idx.push(n, n + 1, n + 2, n, n + 2, n + 3); n += 4;
  };
  // m45: roof dressing for the far/low-rise roofs, seen from a high free cam. Materials: painted concrete parapet lip (warm grey), tar patches (matt near-black),
  // galvanised AC condensers (cool grey), steel antenna, white/blue plastic water tanks, concrete stair bulkheads. Light: the scene sun via facadeColor, noon warm white.
  // Camera it is judged from: 40 m up, fov 60, looking down at roofs 30-150 m away. Everything is flat-coloured boxes in the same single mesh (no extra draw call).
  const rbox = (x, y, z, w, h, d, ry, c) => {
    const co = Math.cos(ry), si = Math.sin(ry), hw = w / 2, hd = d / 2, P = (u, v, yy) => [x + u * co - v * si, yy, z + u * si + v * co], U = [[0.5, 0.5], [0.5, 0.5], [0.5, 0.5], [0.5, 0.5]];
    const c4 = [P(-hw, -hd, y), P(hw, -hd, y), P(hw, hd, y), P(-hw, hd, y)], t4 = c4.map(q => [q[0], y + h, q[2]]);
    quad(t4[0], t4[3], t4[2], t4[1], U, [0, 1, 0], c, 0);
    for (let i = 0; i < 4; i++) { const j = (i + 1) % 4, ex = c4[j][0] - c4[i][0], ez = c4[j][2] - c4[i][2], L = Math.hypot(ex, ez) || 1, sh = [c[0] * (0.78 + 0.22 * Math.abs(ez / L)), c[1] * (0.78 + 0.22 * Math.abs(ez / L)), c[2] * (0.78 + 0.22 * Math.abs(ez / L))]; quad(c4[i], c4[j], t4[j], t4[i], U, [ez / L, 0, -ex / L], sh, 0); }
  };
  const CON = [0.78, 0.75, 0.7], TAR = [0.07, 0.07, 0.08], ACG = [0.7, 0.73, 0.76], TANKS = [[0.9, 0.9, 0.88], [0.25, 0.4, 0.7], [0.3, 0.55, 0.4]];
  const roofDress = (poly, y1, seed) => {
    let ar = 0, x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; for (let i = 0; i < poly.length; i++) { const A = poly[i], B = poly[(i + 1) % poly.length]; ar += A[0] * B[1] - B[0] * A[1]; x0 = Math.min(x0, A[0]); x1 = Math.max(x1, A[0]); z0 = Math.min(z0, A[1]); z1 = Math.max(z1, A[1]); }
    ar = Math.abs(ar) / 2; if (ar < 40 || poly.length > 8) return;
    const r = mulberry32(Math.imul(seed | 0 || 5, 0x9E3779B1) ^ 0x4F5), inside = (x, y) => { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const A = poly[i], B = poly[j]; if ((A[1] > y) !== (B[1] > y) && x < (B[0] - A[0]) * (y - A[1]) / (B[1] - A[1]) + A[0]) c = !c; } return c; };
    for (let i = 0; i < poly.length; i++) {   // parapet lip along every edge
      const A = poly[i], B = poly[(i + 1) % poly.length], L = Math.hypot(B[0] - A[0], B[1] - A[1]); if (L < 2) continue;
      rbox((A[0] + B[0]) / 2, y1, -(A[1] + B[1]) / 2, L, 0.7, 0.3, Math.atan2(B[1] - A[1], B[0] - A[0]), CON);
    }
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, spot = () => { for (let t = 0; t < 10; t++) { const x = x0 + r() * (x1 - x0), y = z0 + r() * (z1 - z0); if (inside(x, y) && inside(x + 2, y) && inside(x - 2, y) && inside(x, y + 2) && inside(x, y - 2)) return [x, y]; } return null; };
    const nIt = Math.min(2, 1 + Math.floor(ar / 200));
    for (let k = 0; k < nIt; k++) {
      const p = spot(); if (!p) continue; const q = r(), ry = r() * 3.1;
      if (q < 0.28) rbox(p[0], y1 + 0.02, -p[1], 2 + r() * 3.2, 0.04, 1.6 + r() * 2.4, ry, TAR);                       // tar patch
      else if (q < 0.55) { const m = 2 + Math.floor(r() * 3); for (let a = 0; a < m; a++) { const o = (a - (m - 1) / 2) * 1.2; rbox(p[0] + o * Math.cos(ry), y1, -(p[1] + o * Math.sin(ry)), 0.95, 0.85, 0.8, -ry, ACG); } }   // AC condenser row
      else if (q < 0.72) { rbox(p[0], y1, -p[1], 0.08, 5 + r() * 4, 0.08, 0, [0.3, 0.32, 0.35]); rbox(p[0], y1 + 4, -p[1], 1.1, 0.05, 0.05, ry, [0.3, 0.32, 0.35]); }   // antenna mast + cross arm
      else if (q < 0.88) { const tc = TANKS[Math.floor(r() * 3)]; rbox(p[0], y1 + 0.8, -p[1], 1.8, 1.7, 1.8, ry, tc); rbox(p[0], y1, -p[1], 1.5, 0.8, 1.5, ry, [0.35, 0.37, 0.4]); }   // tank on a stand
      else { rbox(p[0], y1, -p[1], 2.6, 2.4, 2.2, ry, CON); rbox(p[0], y1 + 2.4, -p[1], 2.9, 0.12, 2.5, ry, [0.9, 0.88, 0.84]); }   // stair bulkhead
    }
  };
  // a prism: footprint poly (CCW, map metres), from y0 to y1 (world); u offset gives each tower its own window pattern
  const prism = (poly, y0, y1, tint, uo, cap, crownH, capCol) => {
    const m = poly.length, kU = 1 / (SK.winW * 8), kV = 1 / (SK.winH * 64);
    for (let e = 0; e < m; e++) {
      const A = poly[e], B = poly[(e + 1) % m], L = Math.hypot(B[0] - A[0], B[1] - A[1]); if (L < 0.5) continue;
      const nx = (B[1] - A[1]) / L, nz = (B[0] - A[0]) / L, u0 = uo + e * 0.31, u1 = u0 + L * kU, ye = y1 - crownH;
      const sh = 0.9 + 0.1 * Math.abs(nx);   // a touch of per-wall shade so the faces read as faces from far away
      const t2 = [tint[0] * sh, tint[1] * sh, tint[2] * sh];
      quad([A[0], y0, -A[1]], [B[0], y0, -B[1]], [B[0], ye, -B[1]], [A[0], ye, -A[1]], [[u0, y0 * kV], [u1, y0 * kV], [u1, ye * kV], [u0, ye * kV]], [nx, 0, nz], t2, 0);
      if (crownH > 0) quad([A[0], ye, -A[1]], [B[0], ye, -B[1]], [B[0], y1, -B[1]], [A[0], y1, -A[1]], [[u0, 0.5], [u1, 0.5], [u1, 0.5], [u0, 0.5]], [nx, 0, nz], [0.8, 0.8, 0.82], 1);   // glowing crown band
    }
    if (cap && !crownH) roofDress(poly, y1, Math.round(poly[0][0] * 7 + poly[0][1] * 13));
    if (cap) {   // flat top
      const tri = T.ShapeUtils.triangulateShape(poly.map(q => new T.Vector2(q[0], q[1])), []);
      for (const [i, j, k] of tri) { for (const q of [poly[i], poly[j], poly[k]]) { pos.push(q[0], y1, -q[1]); nor.push(0, 1, 0); uv.push(0.5, 0.5); const cc = capCol || [0.45, 0.46, 0.5]; col.push(cc[0], cc[1], cc[2]); glow.push(0); } idx.push(n, n + 1, n + 2); n += 3; }
    }
  };
  const shrink = (poly, cx, cy, k) => poly.map(q => [cx + (q[0] - cx) * k, cy + (q[1] - cy) * k]);
  // m32: low-rise infill. Every ordinary building outside the street kit joins the same mesh as a plain box (warm wall tints, rust / concrete / green roofs),
  // so past the loaded tiles the ground is a layered city of roofs, not empty. Its tiles hide it (it stands 0.9 m inside the real wall).
  const bbox = poly => { let a = 1e9, b = 1e9, c = -1e9, e = -1e9; for (const q of poly) { a = Math.min(a, q[0]); b = Math.min(b, q[1]); c = Math.max(c, q[0]); e = Math.max(e, q[1]); } return [[a, b], [c, b], [c, e], [a, e]]; };
  let low = 0;
  for (const d of descs) {
    if (d.h >= SK.minH || d.slice || d.kit || d.h < 4) continue;
    const rng = mulberry32(Math.imul(d.id | 0 || 7, 2654435761) ^ 0x77), tint = lin(SK.lowTints[Math.floor(rng() * SK.lowTints.length)]), roof = lin(SK.roofs[Math.floor(rng() * SK.roofs.length)]);
    let poly = d.poly, r = 0;
    if (poly.length > 6) { const bb = bbox(poly); if (footprintClearance(bb) >= 0) poly = bb; }   // road1: the cheap bounding box only where it stays clear of every road (an L-shaped footprint's box used to stand across the street: Rod's wall on McKinley Parkway) for (const q of poly) r += Math.hypot(q[0] - d.cx, q[1] - d.cy); r /= poly.length;
    const k = Math.max(0.5, 1 - SK.inset / Math.max(r, 2)), P = shrink(poly, d.cx, d.cy, k);
    prism(P, d.gy - 1, d.gy + d.h - 0.5, tint, rng(), true, 0, roof); low++;
  }
  for (const d of descs) {
    if (d.h < SK.minH) continue;
    const poly = d.poly, rng = mulberry32(Math.imul(d.id | 0 || 1, 2246822519) ^ 0x51), tint = lin(SK.tints[Math.floor(rng() * SK.tints.length)]), uo = rng();
    let r = 0; for (const q of poly) r += Math.hypot(q[0] - d.cx, q[1] - d.cy); r /= poly.length;
    const k = Math.max(0.5, 1 - SK.inset / Math.max(r, 2)), P = shrink(poly, d.cx, d.cy, k), y0 = d.gy - 2, top = d.gy + d.h - 0.8, tower = typeOf(d) === 'tower' && d.h >= 60;
    const sh = planShape({ id: d.id, poly, h: d.h, kit: d.kit, type: typeOf(d), slice: d.slice });   // m31: same silhouette as the real building (set-back, crown tier)
    let up = P, topY = top;
    if (sh.setback) { const y1 = d.gy + sh.setback.y1 - 0.3; prism(P, y0, y1, tint, uo, true, 0); up = shrink(P, d.cx, d.cy, sh.setback.k); prism(up, y1 - 0.3, top, tint, uo + 0.4, true, tower ? 3.2 : d.h > 70 ? 2.6 : 0); }
    else prism(P, y0, top, tint, uo, true, d.h > 70 ? 2.6 : 0);
    if (sh.tier) prism(shrink(up, d.cx, d.cy, sh.tier.k), topY - 0.3, topY + sh.tier.hh, tint, uo + 0.7, true, 0);
    count++;
  }
  // backdrop towers (beyond the map edge, ahead of the spawn): same mesh, same texture
  const br = mulberry32(DS.seed);
  for (let i = 0; i < DS.count; i++) {
    const ang = spawn.a + (i - (DS.count - 1) / 2) * DS.spread + (br() - 0.5) * 0.12, dist = DS.distMin + br() * (DS.distMax - DS.distMin);
    const x = spawn.x + Math.cos(ang) * dist, y = spawn.y + Math.sin(ang) * dist, h = DS.hMin + br() * (DS.hMax - DS.hMin), w = DS.wMin + br() * (DS.wMax - DS.wMin), rot = br() * 0.5, c = Math.cos(rot), s = Math.sin(rot), hw = w / 2, hd = w * (0.4 + br() * 0.15);
    const poly = [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]].map(([a, b]) => [x + a * c - b * s, y + a * s + b * c]), gy = ground(x, y) - 2, tint = lin(SK.tints[i % SK.tints.length]);
    prism(poly, gy, gy + h, tint, br(), true, 3.4); count++;
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new T.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new T.Float32BufferAttribute(col, 3)); g.setAttribute('aGlow', new T.Float32BufferAttribute(glow, 1));
  g.setIndex(n > 65535 ? new T.Uint32BufferAttribute(idx, 1) : new T.Uint16BufferAttribute(idx, 1)); g.computeBoundingSphere(); g.computeBoundingBox();
  const { day, lit } = windowTextures();
  const mat = new T.MeshStandardMaterial({ map: day, emissiveMap: lit, emissive: 0xffffff, emissiveIntensity: 0, vertexColors: true, roughness: 0.5, metalness: 0.1, envMapIntensity: 0.5 });
  mat.name = 'skyline'; registerLight(mat, SK.glow * 1.4);
  onTick(st => { mat.color.copy(st.facadeColor).multiplyScalar(1.5); mat.color.r = Math.max(mat.color.r, 0.06); mat.color.g = Math.max(mat.color.g, 0.06); mat.color.b = Math.max(mat.color.b, 0.09); });
  mat.onBeforeCompile = sh => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float aGlow; varying float vGlow; varying float vWY;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGlow = aGlow; vWY = ( modelMatrix * vec4( position, 1.0 ) ).y;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vGlow; varying float vWY;')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n totalEmissiveRadiance += vGlow * vec3( 1.0, 0.8, 0.5 ) * emissive.r * 0.7;`)
      .replace('#include <fog_fragment>', `#ifdef USE_FOG\n gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, ( 1.0 - smoothstep( 0.0, ${SK.hazeFoot.toFixed(1)}, vWY ) ) * ${SK.hazeAmount.toFixed(2)} );\n#endif\n#include <fog_fragment>`);
  };
  const mesh = new T.Mesh(g, mat); mesh.userData.noShadow = true; mesh.userData.noReflect = true; mesh.name = 'far-skyline'; mesh.frustumCulled = false; scene.add(mesh);
  console.log(`[skyline] far skyline: ${count} towers + ${low} low-rise, ${idx.length / 3} triangles, 1 draw call`);
  return { towers: count, low, tris: idx.length / 3 };
}
