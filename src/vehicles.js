// Jeepneys and tricycles for the Manila game - original low-poly designs, built in code (no downloaded models).
// Each vehicle is merged into 5 meshes (paint, chrome, glow, glass, livery) so 12+ of them stay cheap.
// Front of every vehicle is -z, ground is y = 0, units are metres.
//   makeJeepney(JEEPNEYS[i])  makeTricycle(TRICYCLES[i])  -> THREE.Group
// The livery (stripes, names, slogans, route boards) is drawn on a canvas per vehicle. All names are invented.
import * as T from '../vendor/three.module.min.js';
import { onTick, state as DAY } from './daycycle.js';

// ---------------------------------------------------------------- part builder
class Parts {
  constructor() { this.b = { paint: [], chrome: [], glow: [], glass: [], livery: [] }; }
  add(bucket, geo, x, y, z, color = 0xffffff, rot = [0, 0, 0], rect = null) {
    const g = geo.index ? geo.toNonIndexed() : geo;
    g.applyMatrix4(new T.Matrix4().compose(new T.Vector3(x, y, z), new T.Quaternion().setFromEuler(new T.Euler(rot[0], rot[1], rot[2])), new T.Vector3(1, 1, 1)));
    const n = g.attributes.position.count, c = new T.Color(color), col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b; }
    g.setAttribute('color', new T.BufferAttribute(col, 3));
    if (rect) { const uv = g.attributes.uv; for (let i = 0; i < n; i++) uv.setXY(i, rect[0] + uv.getX(i) * (rect[2] - rect[0]), rect[1] + uv.getY(i) * (rect[3] - rect[1])); }
    this.b[bucket].push(g); return this;
  }
  box(bucket, w, h, d, x, y, z, color, rot) { return this.add(bucket, new T.BoxGeometry(w, h, d), x, y, z, color, rot); }
  cyl(bucket, r, len, axis, x, y, z, color, seg = 14, r2 = r) { const rot = axis === 'x' ? [0, 0, Math.PI / 2] : axis === 'z' ? [Math.PI / 2, 0, 0] : [0, 0, 0]; return this.add(bucket, new T.CylinderGeometry(r2, r, len, seg), x, y, z, color, rot); }
  panel(w, h, x, y, z, rot, rect) { return this.add('livery', new T.PlaneGeometry(w, h), x, y, z, 0xffffff, rot, rect); }
  build(mats) { const grp = new T.Group();
    for (const k in this.b) { const L = this.b[k]; if (!L.length) continue; let n = 0; L.forEach(g => n += g.attributes.position.count);
      const P = new Float32Array(n * 3), N = new Float32Array(n * 3), C = new Float32Array(n * 3), U = new Float32Array(n * 2); let o = 0;
      L.forEach(g => { P.set(g.attributes.position.array, o * 3); N.set(g.attributes.normal.array, o * 3); C.set(g.attributes.color.array, o * 3); U.set(g.attributes.uv.array, o * 2); o += g.attributes.position.count; g.dispose(); });
      const geo = new T.BufferGeometry(); geo.setAttribute('position', new T.BufferAttribute(P, 3)); geo.setAttribute('normal', new T.BufferAttribute(N, 3)); geo.setAttribute('color', new T.BufferAttribute(C, 3)); geo.setAttribute('uv', new T.BufferAttribute(U, 2));
      const m = new T.Mesh(geo, mats[k]); m.name = k; grp.add(m); }
    return grp; }
}
// shared materials (one set for every vehicle; livery material is per vehicle because the picture differs)
export const VM = {
  paint: new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.15 }),
  chrome: new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.28, metalness: 0.55 }),   // needs scene.environment to shine
  glow: new T.MeshBasicMaterial({ vertexColors: true, toneMapped: false }),                      // lamps: the game can dim this by day
  glass: new T.MeshStandardMaterial({ color: 0x1c2a36, roughness: 0.08, metalness: 0.6, transparent: true, opacity: 0.72 }),
};
// ---------------------------------------------------------------- day cycle: lamps, sign boards, chrome environment, headlight pools
export const ENV = { tex: null, k: 1, set: {} };
function grad(stops, w = 16, h = 256) { const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'), gr = g.createLinearGradient(0, 0, 0, h); stops.forEach(([p, col]) => gr.addColorStop(p, col)); g.fillStyle = gr; g.fillRect(0, 0, w, h); const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.mapping = T.EquirectangularReflectionMapping; return t; }
const SKIES = { day: [[0, '#6aa2e0'], [0.48, '#f4f6f8'], [0.52, '#8c8a84'], [1, '#55534e']], dusk: [[0, '#4a4a8a'], [0.48, '#f0a070'], [0.52, '#48403c'], [1, '#2a2628']], night: [[0, '#20264a'], [0.5, '#4a3a66'], [0.52, '#181820'], [1, '#0c0c10']] };
/** Call once with the renderer: builds three tiny gradient environments (day/dusk/night) used only by vehicle materials. */
export function initVehicleLook(renderer) {
  const pm = new T.PMREMGenerator(renderer);
  for (const k in SKIES) { const t = grad(SKIES[k]); ENV.set[k] = pm.fromEquirectangular(t).texture; t.dispose(); }
  pm.dispose(); ENV.tex = ENV.set.day; applyEnv(1);
  onTick(tickVehicles);
}
function applyEnv(k) { for (const m of [VM.paint, VM.chrome, VM.glass, ...LIVERY]) { m.envMap = ENV.tex; m.envMapIntensity = k; } ENV.k = k; }
const poolTex = (() => { const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d'), gr = g.createRadialGradient(64, 64, 4, 64, 64, 62); gr.addColorStop(0, 'rgba(255,240,200,0.9)'); gr.addColorStop(0.5, 'rgba(255,225,160,0.35)'); gr.addColorStop(1, 'rgba(255,220,150,0)'); g.fillStyle = gr; g.fillRect(0, 0, 128, 128); return new T.CanvasTexture(c); })();
const POOL = new T.MeshBasicMaterial({ map: poolTex, transparent: true, opacity: 0, depthWrite: false, blending: T.AdditiveBlending, fog: true, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
const POOL_GEO = new T.PlaneGeometry(6, 11).rotateX(-Math.PI / 2).translate(0, 0.07, -8.5);
function tickVehicles(d) {
  const L = d.lights, dusk = Math.min(1, Math.max(0, (L - 0.2) / 0.5));
  VM.glow.color.setScalar(0.35 + 0.65 * L);                     // lamps: dim by day, full at night
  for (const m of LIVERY) m.emissiveIntensity = 0.22 + 0.58 * L; // painted boards: 0.22 by day, 0.8 at night
  POOL.opacity = 0.75 * Math.min(1, L * 1.6);                   // soft light pool on the road, no real lights
  if (ENV.set.day) { const e = L < 0.3 ? ENV.set.day : (L < 0.75 ? ENV.set.dusk : ENV.set.night); const k = L < 0.3 ? 1 : (L < 0.75 ? 0.8 : 0.5); if (e !== ENV.tex || k !== ENV.k) { ENV.tex = e; applyEnv(k); } }
}
export function addHeadlightPool(grp) { const m = new T.Mesh(POOL_GEO, POOL); m.name = 'pool'; m.renderOrder = 5; m.frustumCulled = false; grp.add(m); return m; }

const TYRE = 0x121316, DARK = 0x1b1512, STEEL = 0xdfe5ea, WARM = 0xfff1c4, RED = 0xff2a22, AMBER = 0xffa51e;
const LAMPS = [0xff3b30, 0xffd60a, 0x34e06b, 0x2fb7ff, 0xff4fd8, 0xffffff];
const hex = (n) => '#' + n.toString(16).padStart(6, '0');
const rect = (W, H) => (x, y, w, h) => [x / W, 1 - (y + h) / H, (x + w) / W, 1 - y / H];

// ---------------------------------------------------------------- livery painting helpers
function rng(seed) { let s = seed * 9301 + 49297; return () => (s = (s * 16807) % 2147483647) / 2147483647; }
function fancy(g, text, x, y, size, fill, edge, maxW, italic = true) {
  g.font = `${italic ? 'italic ' : ''}900 ${size}px Impact, "Arial Black", Arial`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
  g.lineWidth = size * 0.26; g.strokeStyle = '#101014'; g.strokeText(text, x + size * 0.05, y + size * 0.06, maxW);
  g.lineWidth = size * 0.16; g.strokeStyle = edge; g.strokeText(text, x, y, maxW); g.fillStyle = fill; g.fillText(text, x, y, maxW); }
function star(g, x, y, r, col) { g.fillStyle = col; g.beginPath(); for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, q = i % 2 ? r * 0.45 : r; g.lineTo(x + Math.cos(a) * q, y + Math.sin(a) * q); } g.closePath(); g.fill(); }
function sun(g, x, y, r, col) { g.fillStyle = col; g.strokeStyle = col; g.lineWidth = r * 0.16; for (let i = 0; i < 16; i++) { const a = i * Math.PI / 8; g.beginPath(); g.moveTo(x + Math.cos(a) * r * 1.2, y + Math.sin(a) * r * 1.2); g.lineTo(x + Math.cos(a) * r * 1.9, y + Math.sin(a) * r * 1.9); g.stroke(); } g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); }
function pattern(g, x, y, w, h, o, R) { const [A, B, C] = [hex(o.base), hex(o.a), hex(o.b)];
  g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip(); g.fillStyle = A; g.fillRect(x, y, w, h);
  if (o.style === 'stripes') { [[B, 0.16], [C, 0.30], ['#ffffff', 0.38], [B, 0.72], [C, 0.80]].forEach(([c, p]) => { g.fillStyle = c; g.beginPath(); const sx = x + w * p; g.moveTo(sx, y + h); g.lineTo(sx + h * 0.9, y); g.lineTo(sx + h * 0.9 + w * 0.055, y); g.lineTo(sx + w * 0.055, y + h); g.fill(); }); }
  else if (o.style === 'chevron') { for (let i = -1; i < 14; i++) { g.fillStyle = i % 2 ? B : C; const sx = x + i * w / 12; g.beginPath(); g.moveTo(sx, y); g.lineTo(sx + h * 0.5, y + h / 2); g.lineTo(sx, y + h); g.lineTo(sx + w / 28, y + h); g.lineTo(sx + h * 0.5 + w / 28, y + h / 2); g.lineTo(sx + w / 28, y); g.fill(); } }
  else if (o.style === 'sunburst') { for (let i = 0; i < 26; i++) { g.fillStyle = i % 2 ? B : C; const a0 = -1.2 + i * 0.095, a1 = a0 + 0.05; g.beginPath(); g.moveTo(x - w * 0.02, y + h / 2); g.lineTo(x + Math.cos(a0) * w * 1.2, y + h / 2 + Math.sin(a0) * w * 1.2); g.lineTo(x + Math.cos(a1) * w * 1.2, y + h / 2 + Math.sin(a1) * w * 1.2); g.fill(); } sun(g, x + h * 0.55, y + h / 2, h * 0.2, '#ffd60a'); }
  else if (o.style === 'wave') { [[B, 0.30, 0.22], [C, 0.55, 0.16], ['#ffffff', 0.74, 0.05]].forEach(([c, p, t], k) => { g.fillStyle = c; g.beginPath(); for (let i = 0; i <= 60; i++) g.lineTo(x + w * i / 60, y + h * p + Math.sin(i * 0.42 + k) * h * 0.13); for (let i = 60; i >= 0; i--) g.lineTo(x + w * i / 60, y + h * (p + t) + Math.sin(i * 0.42 + k) * h * 0.13); g.fill(); }); }
  else if (o.style === 'flames') { g.fillStyle = B; g.fillRect(x, y + h * 0.55, w, h * 0.45); [[C, 0.0], [B, 0.12]].forEach(([c, d]) => { g.fillStyle = c; for (let i = 0; i < 9; i++) { const sx = x + w * (i / 9) + w * 0.01, bw = w / 9; g.beginPath(); g.moveTo(sx - 4, y + h); g.lineTo(sx - 4, y + h * (0.62 + d)); g.quadraticCurveTo(sx + bw * 0.25, y + h * (0.58 + d), sx + bw * 0.55, y + h * (0.22 + d + (i % 3) * 0.08)); g.quadraticCurveTo(sx + bw * 0.62, y + h * (0.5 + d), sx + bw, y + h * (0.6 + d)); g.lineTo(sx + bw, y + h); g.fill(); } }); g.fillStyle = '#ffffff'; g.fillRect(x, y + h * 0.9, w, h * 0.04); }
  else if (o.style === 'checker') { const n = 8, s = h / n; for (let r = 0; r < n; r++) for (let i = 0; i < w / s + 1; i++) { if ((r + i) % 2) continue; g.fillStyle = r < 2 || r >= n - 2 ? '#ffffff' : (r % 4 < 2 ? B : C); if (r >= 2 && r < n - 2 && (i % 6 === 0)) g.fillStyle = '#101014'; g.fillRect(x + i * s, y + r * s, s, s); } g.fillStyle = A; g.fillRect(x, y + h * 0.42, w, h * 0.16); }
  else { /* panels */ for (let i = 0; i < 8; i++) { g.fillStyle = [B, C, A, '#ffffff'][i % 4]; g.fillRect(x + i * w / 8, y, w / 8 - w * 0.008, h); } g.fillStyle = A; g.fillRect(x, y + h * 0.3, w, h * 0.4); }
  for (let i = 0; i < 7; i++) star(g, x + w * (0.05 + R() * 0.9), y + h * (R() < 0.5 ? 0.13 : 0.87), h * 0.055, R() < 0.5 ? '#ffffff' : '#ffd60a');
  g.fillStyle = '#d9dee4'; g.fillRect(x, y, w, h * 0.035); g.fillRect(x, y + h * 0.965, w, h * 0.035); g.restore(); }
function board(g, x, y, w, h, bg, edge) { g.fillStyle = bg; g.fillRect(x, y, w, h); g.strokeStyle = edge; g.lineWidth = Math.max(3, h * 0.07); g.strokeRect(x + g.lineWidth / 2, y + g.lineWidth / 2, w - g.lineWidth, h - g.lineWidth); }
// painted panels glow a little so names and slogans stay readable in shade; the game can raise emissiveIntensity at night (lit sign boards)
const LIVERY = []; // every livery material: the day cycle raises emissiveIntensity at night (lit sign boards)
function liveryMat(c) { const t = tex(c); const m = new T.MeshStandardMaterial({ map: t, emissiveMap: t, emissive: 0xffffff, emissiveIntensity: 0.22, roughness: 0.45, metalness: 0.1 }); m.envMap = ENV.tex; m.envMapIntensity = ENV.k; LIVERY.push(m); return m; }
function tex(c) { const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 8; return t; }

// ---------------------------------------------------------------- JEEPNEY
// o = { base, a, b, roof, style, name, slogan, route, seed }
export function makeJeepney(o) {
  const R = rng(o.seed || 1), W = 1024, H = 512, c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d'), rc = rect(W, H);
  g.fillStyle = hex(o.base); g.fillRect(0, 0, W, H);
  // side panel 1024x160
  pattern(g, 0, 0, 1024, 160, o, R); fancy(g, o.name, 512, 78, 96, '#ffffff', hex(o.b), 560); fancy(g, o.route, 150, 132, 22, '#ffd60a', '#101014', 260, false); fancy(g, 'No. ' + (100 + Math.floor(R() * 899)), 905, 132, 26, '#ffffff', '#101014', 150, false);
  // rear panels left / right 180x200
  [[0, o.a], [190, o.b]].forEach(([x, col], i) => { g.fillStyle = hex(col); g.fillRect(x, 170, 180, 200); g.fillStyle = hex(o.base); g.fillRect(x + 10, 180, 160, 180); sun(g, x + 90, 250, 26, '#ffd60a'); fancy(g, i ? 'PO' : 'INGAT', x + 90, 325, 44, '#ffffff', hex(col), 150); });
  // rear header slogan 640x90, visor 640x88, roof sign 640x137
  board(g, 380, 170, 640, 90, '#101014', hex(o.a)); fancy(g, o.slogan, 700, 217, 50, '#ffd60a', hex(o.b), 600);
  board(g, 380, 270, 640, 88, hex(o.b), '#ffffff'); fancy(g, o.route, 700, 315, 44, '#ffffff', '#101014', 600, false);
  board(g, 380, 368, 640, 137, '#101014', hex(o.a)); fancy(g, o.name, 700, 438, 92, hex(o.a), '#ffffff', 590);
  // bonnet top 126x136
  g.fillStyle = hex(o.base); g.fillRect(0, 376, 126, 136); g.fillStyle = hex(o.a); g.beginPath(); g.moveTo(0, 376); g.lineTo(63, 500); g.lineTo(126, 376); g.fill(); g.fillStyle = hex(o.b); g.beginPath(); g.moveTo(30, 376); g.lineTo(63, 450); g.lineTo(96, 376); g.fill(); star(g, 63, 400, 14, '#ffffff');

  const p = new Parts(), B = o.base, A = o.a, C2 = o.b, RF = o.roof ?? 0xf2f2ee, q = Math.PI / 2;
  // chassis + wheels (dual at the back)
  p.box('paint', 1.7, 0.26, 6.0, 0, 0.55, 0.15, DARK);
  [[-2.05, [0.93]], [1.6, [0.86, 1.08]]].forEach(([z, xs]) => [-1, 1].forEach(s => xs.forEach(x => { p.cyl('paint', 0.43, 0.24, 'x', s * x, 0.43, z, TYRE, 18); p.cyl('chrome', 0.21, 0.26, 'x', s * x, 0.43, z, STEEL, 10); })));
  // bonnet, grille, fenders, bumper
  p.box('paint', 1.22, 0.52, 1.36, 0, 1.15, -2.32, B); p.panel(1.18, 1.3, 0, 1.415, -2.32, [-q, 0, 0], rc(0, 376, 126, 136));
  p.box('chrome', 1.26, 0.64, 0.08, 0, 1.1, -3.02, STEEL); for (let i = 0; i < 7; i++) p.box('paint', 0.075, 0.5, 0.03, -0.42 + i * 0.14, 1.1, -3.065, DARK);
  p.box('chrome', 1.3, 0.05, 0.1, 0, 1.44, -3.02, STEEL);
  [-1, 1].forEach(s => { p.box('paint', 0.44, 0.3, 1.3, s * 0.84, 0.98, -2.22, A); p.box('paint', 0.44, 0.34, 0.1, s * 0.84, 0.82, -2.84, A);
    p.cyl('chrome', 0.18, 0.1, 'z', s * 0.84, 1.0, -2.9, STEEL, 16); p.cyl('glow', 0.145, 0.04, 'z', s * 0.84, 1.0, -2.955, WARM, 16);
    p.cyl('glow', 0.07, 0.04, 'z', s * 0.5, 0.74, -3.07, AMBER, 10); p.box('glow', 0.12, 0.07, 0.16, s * 0.84, 1.165, -2.6, AMBER);
    p.cyl('chrome', 0.012, 1.25, 'y', s * 1.0, 1.72, -2.82, STEEL, 5); p.box('paint', 0.02, 0.15, 0.26, s * 1.0, 2.26, -2.68, s > 0 ? C2 : A); // whip aerial + pennant
    p.cyl('chrome', 0.015, 0.5, 'x', s * 1.2, 1.62, -1.72, STEEL, 5); p.box('chrome', 0.05, 0.2, 0.14, s * 1.43, 1.66, -1.72, STEEL); p.box('chrome', 0.05, 0.14, 0.1, s * 1.3, 1.86, -1.72, STEEL); });
  p.box('chrome', 2.16, 0.2, 0.16, 0, 0.62, -3.14, STEEL); [-1, 1].forEach(s => { p.box('paint', 0.34, 0.21, 0.17, s * 0.92, 0.62, -3.14, C2); p.cyl('glow', 0.06, 0.04, 'z', s * 0.25, 0.62, -3.23, 0xffd60a, 10); });
  // bonnet ornaments: three little horses and two trumpet horns
  [-0.34, 0, 0.34].forEach(x => { p.box('chrome', 0.07, 0.1, 0.26, x, 1.56, -2.72, STEEL); p.box('chrome', 0.06, 0.16, 0.07, x, 1.67, -2.84, STEEL, [0.5, 0, 0]); p.box('chrome', 0.05, 0.06, 0.13, x, 1.75, -2.91, STEEL); [-0.09, 0.09].forEach(z => p.box('chrome', 0.03, 0.12, 0.03, x, 1.46, -2.72 + z, STEEL)); });
  [-0.2, 0.2].forEach(x => p.cyl('chrome', 0.02, 0.55, 'z', x, 1.5, -2.1, STEEL, 10, 0.075));
  // cab: cowl, windscreen (two panes), visor with the route board, roof sign with the name
  p.box('paint', 1.96, 0.55, 0.5, 0, 1.25, -1.42, B); p.box('paint', 1.96, 0.9, 0.07, 0, 1.92, -1.62, RF, [0.12, 0, 0]);
  [-1, 1].forEach(s => p.box('glass', 0.86, 0.68, 0.03, s * 0.47, 1.93, -1.67, 0xffffff, [0.12, 0, 0]));
  p.box('paint', 2.1, 0.07, 0.55, 0, 2.4, -1.88, A, [0.16, 0, 0]); p.panel(1.95, 0.26, 0, 2.28, -2.17, [0, Math.PI, 0], rc(380, 270, 640, 88)); p.box('paint', 2.0, 0.3, 0.05, 0, 2.28, -2.14, DARK);
  p.box('paint', 1.46, 0.34, 0.08, 0, 2.66, -1.5, DARK); p.panel(1.4, 0.3, 0, 2.66, -1.545, [0, Math.PI, 0], rc(380, 368, 640, 137));
  for (let i = 0; i < 7; i++) p.cyl('glow', 0.05, 0.05, 'z', -0.78 + i * 0.26, 2.47, -2.16, LAMPS[i % 5], 8);
  // roof with a chrome luggage rack, a spare tyre and a box on it
  p.box('paint', 2.1, 0.1, 5.0, 0, 2.4, 0.78, RF); p.box('paint', 2.14, 0.1, 5.04, 0, 2.33, 0.78, A);
  [-1, 1].forEach(s => { p.box('chrome', 0.04, 0.04, 4.0, s * 0.92, 2.62, 1.0, STEEL); for (let i = 0; i < 6; i++) p.box('chrome', 0.03, 0.18, 0.03, s * 0.92, 2.53, -1.0 + i * 0.8, STEEL); });
  [-1.0, 3.0].forEach(z => p.box('chrome', 1.84, 0.04, 0.04, 0, 2.62, z, STEEL)); p.cyl('paint', 0.4, 0.22, 'y', 0.25, 2.58, 0.2, TYRE, 16); p.box('paint', 0.7, 0.3, 0.9, -0.35, 2.62, 1.9, 0x8a5a2a);
  // passenger body: painted lower panel, open window band with pillars, dark inside, chrome step rail
  p.box('paint', 2.0, 0.76, 4.62, 0, 1.1, 0.9, B); p.box('paint', 1.86, 0.74, 4.5, 0, 1.86, 0.9, DARK);
  [-1, 1].forEach(s => { p.panel(4.6, 0.72, s * 1.006, 1.1, 0.9, [0, s * q, 0], rc(0, 0, 1024, 160)); p.box('chrome', 0.1, 0.06, 4.62, s * 1.04, 0.7, 0.9, STEEL); p.box('chrome', 0.05, 0.05, 4.62, s * 1.01, 1.49, 0.9, STEEL);
    for (let i = 0; i < 6; i++) p.box('paint', 0.07, 0.82, 0.09, s * 0.97, 1.9, -1.36 + i * 0.9, RF); p.box('paint', 0.06, 0.14, 4.62, s * 0.98, 2.24, 0.9, A);
    for (let i = 0; i < 13; i++) p.box('glow', 0.05, 0.06, 0.09, s * 1.07, 2.34, -1.5 + i * 0.39, LAMPS[i % 5]);
    for (let i = 0; i < 12; i++) p.add('paint', new T.ConeGeometry(0.09, 0.16, 3), s * 1.06, 2.2, -1.3 + i * 0.4, [A, C2, 0xffffff, 0xffd60a][i % 4], [Math.PI, 0, 0]); }); // pennant garland
  p.cyl('paint', 0.4, 0.22, 'x', -1.12, 1.12, -1.05, TYRE, 16); p.cyl('chrome', 0.19, 0.24, 'x', -1.13, 1.12, -1.05, STEEL, 10); // spare on the driver's side
  // rear: two painted panels either side of the open doorway, slogan board above, step, bumper, lamps, mud flaps
  [-1, 1].forEach((s, i) => { p.box('paint', 0.66, 0.76, 0.06, s * 0.67, 1.1, 3.2, B); p.panel(0.65, 0.72, s * 0.67, 1.1, 3.236, [0, 0, 0], i ? rc(190, 170, 180, 200) : rc(0, 170, 180, 200));
    p.box('paint', 0.1, 0.82, 0.1, s * 0.95, 1.9, 3.2, RF); p.box('chrome', 0.04, 0.9, 0.04, s * 0.36, 1.85, 3.24, STEEL);
    p.box('glow', 0.16, 0.2, 0.04, s * 0.84, 0.62, 3.3, RED); p.box('glow', 0.12, 0.12, 0.04, s * 0.62, 0.62, 3.3, AMBER); p.box('chrome', 0.6, 0.16, 0.12, s * 0.72, 0.62, 3.24, STEEL);
    p.box('paint', 0.5, 0.36, 0.02, s * 0.96, 0.3, 2.2, DARK); p.box('glow', 0.3, 0.05, 0.03, s * 0.96, 0.2, 2.215, RED); });
  p.box('paint', 2.04, 0.3, 0.06, 0, 2.2, 3.22, DARK); p.panel(2.0, 0.28, 0, 2.2, 3.255, [0, 0, 0], rc(380, 170, 640, 90)); p.box('chrome', 0.78, 0.05, 0.36, 0, 0.5, 3.4, STEEL);
  for (let i = 0; i < 7; i++) p.cyl('glow', 0.045, 0.05, 'z', -0.78 + i * 0.26, 2.4, 3.26, LAMPS[(i + 2) % 5], 8);
  const grp = p.build({ ...VM, livery: liveryMat(c) });
  grp.userData = { kind: 'jeepney', length: 6.6, width: 2.2, height: 2.85, name: o.name }; return grp;
}

// ---------------------------------------------------------------- TRICYCLE (motorbike + roofed sidecar on its right)
// o = { base, a, b, style, name, toda, seed }
export function makeTricycle(o) {
  const R = rng(o.seed || 1), W = 512, H = 512, c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d'), rc = rect(W, H), q = Math.PI / 2;
  pattern(g, 0, 0, 512, 210, o, R); fancy(g, o.name, 256, 100, 78, '#ffffff', hex(o.b), 440); fancy(g, o.toda, 256, 176, 26, '#ffd60a', '#101014', 400, false);
  g.fillStyle = hex(o.a); g.fillRect(0, 220, 300, 174); g.fillStyle = hex(o.base); g.fillRect(10, 230, 280, 154); sun(g, 60, 280, 20, '#ffd60a'); fancy(g, String(100 + Math.floor(R() * 899)), 190, 285, 76, '#ffffff', hex(o.b), 190); fancy(g, o.toda, 150, 355, 24, '#ffd60a', '#101014', 260, false);
  board(g, 0, 400, 512, 100, '#101014', hex(o.a)); fancy(g, o.name, 256, 452, 62, hex(o.a), '#ffffff', 470);
  const p = new Parts(), B = o.base, A = o.a, C2 = o.b, bx = -0.62, sx = 0.42;
  // motorbike
  [-0.8, 0.72].forEach(z => { p.cyl('paint', 0.3, 0.1, 'x', bx, 0.3, z, TYRE, 16); p.cyl('chrome', 0.12, 0.12, 'x', bx, 0.3, z, STEEL, 8); });
  p.box('paint', 0.1, 0.1, 1.3, bx, 0.52, 0, DARK); p.box('paint', 0.26, 0.3, 0.38, bx, 0.48, 0.02, 0x3a3d42); p.box('paint', 0.27, 0.22, 0.52, bx, 0.88, -0.16, A); p.box('paint', 0.26, 0.1, 0.66, bx, 0.86, 0.48, DARK);
  p.cyl('chrome', 0.03, 0.95, 'y', bx, 0.72, -0.66, STEEL, 6); p.cyl('chrome', 0.02, 0.62, 'x', bx, 1.16, -0.56, STEEL, 6); p.cyl('glow', 0.09, 0.06, 'z', bx, 1.02, -0.74, WARM, 12); p.box('paint', 0.14, 0.05, 0.5, bx, 0.63, -0.8, A);
  p.cyl('chrome', 0.035, 0.7, 'z', bx + 0.14, 0.36, 0.55, STEEL, 8); p.box('glow', 0.12, 0.07, 0.03, bx, 0.78, 0.83, RED);
  // rider
  p.box('paint', 0.34, 0.5, 0.24, bx, 1.2, 0.2, 0x2a6fb0); p.add('paint', new T.SphereGeometry(0.15, 10, 8), bx, 1.6, 0.16, 0x23262c); p.box('paint', 0.1, 0.1, 0.5, bx - 0.2, 1.22, -0.15, 0x2a6fb0, [0.5, 0, 0]); p.box('paint', 0.1, 0.1, 0.5, bx + 0.2, 1.22, -0.15, 0x2a6fb0, [0.5, 0, 0]);
  // sidecar body, nose, dark inside, wheel, floor
  p.box('paint', 1.02, 0.72, 1.7, sx, 0.72, 0.1, B); p.box('paint', 1.02, 0.56, 0.5, sx, 0.64, -0.98, B, [-0.28, 0, 0]); p.box('paint', 0.9, 0.62, 1.5, sx, 1.32, 0.12, DARK);
  p.cyl('paint', 0.3, 0.12, 'x', sx + 0.56, 0.3, 0.25, TYRE, 16); p.cyl('chrome', 0.12, 0.14, 'x', sx + 0.57, 0.3, 0.25, STEEL, 8); p.box('paint', 0.16, 0.06, 0.7, sx + 0.56, 0.64, 0.25, A);
  p.panel(1.7, 0.7, sx + 0.516, 0.72, 0.1, [0, q, 0], rc(0, 0, 512, 210)); p.panel(0.95, 0.52, sx, 0.66, -1.245, [-0.28, Math.PI, 0], rc(0, 220, 300, 174));
  p.box('chrome', 1.1, 0.07, 0.07, sx, 0.4, -1.26, STEEL); [-1, 1].forEach(s => p.cyl('glow', 0.06, 0.04, 'z', sx + s * 0.36, 0.98, -1.18, s > 0 ? AMBER : WARM, 10));
  p.box('paint', 1.02, 0.5, 0.05, sx, 0.84, 0.96, A); p.box('glow', 0.14, 0.09, 0.03, sx + 0.36, 0.72, 0.99, RED); p.box('glow', 0.14, 0.09, 0.03, sx - 0.36, 0.72, 0.99, AMBER);
  // roof over bike and sidecar, posts, front sign, lamps, fringe
  p.box('paint', 2.0, 0.07, 2.4, -0.08, 1.8, 0.0, C2); p.box('paint', 2.04, 0.1, 2.44, -0.08, 1.74, 0.0, A);
  [[sx - 0.47, -0.72], [sx + 0.47, -0.72], [sx - 0.47, 0.92], [sx + 0.47, 0.92], [bx - 0.3, 0.9], [bx - 0.3, -0.5]].forEach(([x, z]) => p.cyl('chrome', 0.018, 1.02, 'y', x, 1.26, z, STEEL, 5));
  p.box('glass', 0.9, 0.5, 0.02, sx, 1.42, -0.74, 0xffffff); p.box('paint', 1.24, 0.27, 0.05, sx - 0.1, 1.96, -1.1, DARK); p.panel(1.2, 0.235, sx - 0.1, 1.96, -1.13, [0, Math.PI, 0], rc(0, 400, 512, 100));
  for (let i = 0; i < 8; i++) p.cyl('glow', 0.04, 0.05, 'z', -0.95 + i * 0.25, 1.74, -1.23, LAMPS[i % 5], 8);
  for (let i = 0; i < 9; i++) p.add('paint', new T.ConeGeometry(0.07, 0.13, 3), 0.95, 1.65, -1.0 + i * 0.25, [A, C2, 0xffffff, 0xffd60a][i % 4], [Math.PI, 0, 0]);
  const grp = p.build({ ...VM, livery: liveryMat(c) });
  grp.userData = { kind: 'tricycle', length: 2.6, width: 2.1, height: 2.1, name: o.name }; return grp;
}

// ---------------------------------------------------------------- liveries (all names invented; add as many rows as you like)
export const JEEPNEYS = [
  { base: 0xd61f26, a: 0xffd60a, b: 0x1746c9, roof: 0xf4f4f0, style: 'stripes', name: 'JHUN-JHUN', slogan: 'GOD BLESS OUR TRIP', route: 'AYALA  -  GUADALUPE  -  BGC', seed: 1 },
  { base: 0x1746c9, a: 0xff4fd8, b: 0x34e06b, roof: 0xf4f4f0, style: 'sunburst', name: 'MARIA LUISA', slogan: 'KATAS NG SIPAG', route: 'MARKET  -  GATE 3  -  HIGH STREET', seed: 2 },
  { base: 0xdfe5ea, a: 0xd61f26, b: 0x1746c9, roof: 0xdfe5ea, style: 'chevron', name: 'HARI NG KALSADA', slogan: 'INGAT PALAGI', route: 'KALAYAAN  -  BUENDIA', seed: 3 },
  { base: 0x0f8a4b, a: 0xffd60a, b: 0xd61f26, roof: 0xffd60a, style: 'wave', name: 'TATAY ERNING', slogan: 'SALAMAT PO', route: 'C5  -  McKINLEY  -  BGC', seed: 4 },
  { base: 0x6a1fb5, a: 0x2fb7ff, b: 0xff4fd8, roof: 0x1a1a22, style: 'stripes', name: 'NEON PRINCESA', slogan: 'BASTA DRIVER SWEET LOVER', route: '5TH AVE  -  32ND ST  -  UPTOWN', seed: 5 },
  { base: 0xff7a1a, a: 0x101014, b: 0xffffff, roof: 0x101014, style: 'panels', name: '3 SISTERS', slogan: 'PAMILYA MUNA', route: 'GUADALUPE  -  PATEROS', seed: 6 },
  { base: 0x101014, a: 0xffd60a, b: 0xd61f26, roof: 0xffd60a, style: 'sunburst', name: 'DON PEPE', slogan: 'WALANG ATRASAN', route: 'AYALA  -  FORT  -  MARKET', seed: 7 },
  { base: 0x19c2d8, a: 0xffffff, b: 0xff4fd8, roof: 0xffffff, style: 'wave', name: 'LITTLE ANGEL', slogan: 'GABAY NG LANGIT', route: 'TAGUIG  -  BGC LOOP', seed: 8 },
  { base: 0xf2b705, a: 0xd61f26, b: 0x0f8a4b, roof: 0xf4f4f0, style: 'flames', name: 'KUYA BOKS', slogan: 'SAKAY NA PO', route: 'PASIG  -  SHAW  -  BGC', seed: 9 },
  { base: 0x1b3a8a, a: 0xffd60a, b: 0xffffff, roof: 0xf4f4f0, style: 'checker', name: 'RACING LOLA', slogan: 'MABILIS PERO LIGTAS', route: 'C5  -  ORTIGAS  -  TAGUIG', seed: 10 },
  { base: 0xe6358a, a: 0xffffff, b: 0x6a1fb5, roof: 0xffffff, style: 'wave', name: 'BEBANG', slogan: 'LOVE ON WHEELS', route: 'MAKATI  -  GATE 4  -  BGC', seed: 17 },
  { base: 0x0c6b6b, a: 0xffd60a, b: 0xff7a1a, roof: 0xf4f4f0, style: 'stripes', name: 'ALING DESANG', slogan: 'BIYAYA NG DIYOS', route: 'MARKET  -  KALAYAAN', seed: 18 },
  { base: 0xb3121b, a: 0xffffff, b: 0x101014, roof: 0x101014, style: 'checker', name: 'TOTO EXPRESS', slogan: 'DI AKO SUSUKO', route: 'PATEROS  -  TAGUIG', seed: 19 },
  { base: 0x2a2f8f, a: 0xff7a1a, b: 0x34e06b, roof: 0xdfe5ea, style: 'chevron', name: 'MAHAL KITA', slogan: 'PAG-IBIG SA DAAN', route: 'UPTOWN  -  FORT  -  5TH AVE', seed: 20 },
  { base: 0xffd60a, a: 0x101014, b: 0xd61f26, roof: 0x101014, style: 'flames', name: 'TIGER LILLY', slogan: 'WALANG TAKOT', route: 'AYALA  -  BUENDIA  -  MARKET', seed: 21 },
  { base: 0x7fd62a, a: 0x1746c9, b: 0xffffff, roof: 0xf4f4f0, style: 'sunburst', name: 'MANG ROLDAN', slogan: 'SIPAG AT TIYAGA', route: 'GATE 3  -  HIGH STREET', seed: 22 },
  { base: 0x8a1f6b, a: 0xffd60a, b: 0x2fb7ff, roof: 0xffd60a, style: 'panels', name: 'SANTA BERNA', slogan: 'PATNUBAY NG BIYAHERO', route: 'GUADALUPE  -  BGC LOOP', seed: 23 },
  { base: 0xdfe5ea, a: 0x0f8a4b, b: 0xffd60a, roof: 0xdfe5ea, style: 'wave', name: 'JUN-JUN JR', slogan: 'ANAK NG KALSADA', route: 'TAGUIG  -  MCKINLEY', seed: 24 },
  { base: 0xff5a36, a: 0xffffff, b: 0x1746c9, roof: 0xf4f4f0, style: 'stripes', name: 'ATE CHONA', slogan: 'KAPIT LANG PO', route: 'SHAW  -  EDSA  -  BGC', seed: 25 },
  { base: 0x101014, a: 0xff4fd8, b: 0x2fb7ff, roof: 0x101014, style: 'checker', name: 'MIDNIGHT MARIA', slogan: 'GABI NG PAG-ASA', route: 'FORT  -  UPTOWN  -  AYALA', seed: 26 },
  { base: 0x19a35a, a: 0xff2a22, b: 0xffd60a, roof: 0xf4f4f0, style: 'flames', name: 'KAPITAN BING', slogan: 'GOD IS GOOD', route: 'C5  -  KALAYAAN  -  BGC', seed: 27 },
  { base: 0x5a2fb5, a: 0xffffff, b: 0xffd60a, roof: 0xffffff, style: 'chevron', name: 'LOLO ISKO', slogan: 'MAHABA ANG BUHAY', route: 'MARKET  -  PEMBO', seed: 28 },
  { base: 0xe8e0c8, a: 0xd61f26, b: 0x0f8a4b, roof: 0xe8e0c8, style: 'panels', name: 'PERLA NG SILANGAN', slogan: 'SALAMAT SA LAHAT', route: 'AYALA  -  GUADALUPE', seed: 29 },
  { base: 0x1ea0e6, a: 0xffd60a, b: 0xff4fd8, roof: 0xf4f4f0, style: 'sunburst', name: 'BAYANI BOY', slogan: 'TULOY ANG BIYAHE', route: 'TAGUIG  -  BGC  -  FORT', seed: 30 },
];
export const TRICYCLES = [
  { base: 0xffd60a, a: 0xd61f26, b: 0x1746c9, style: 'stripes', name: 'BOYET', toda: 'BGC TODA', seed: 11 },
  { base: 0x1746c9, a: 0xffffff, b: 0xd61f26, style: 'chevron', name: 'ATE NENA', toda: 'FORT TODA', seed: 12 },
  { base: 0x0f8a4b, a: 0xffd60a, b: 0xffffff, style: 'wave', name: 'KIDLAT', toda: 'GUADALUPE TODA', seed: 13 },
  { base: 0xd61f26, a: 0xffffff, b: 0x101014, style: 'sunburst', name: 'BUNSO', toda: 'PATEROS TODA', seed: 14 },
  { base: 0xff4fd8, a: 0x2fb7ff, b: 0x6a1fb5, style: 'stripes', name: 'TALA', toda: 'UPTOWN TODA', seed: 15 },
  { base: 0xdfe5ea, a: 0x1746c9, b: 0xff7a1a, style: 'panels', name: 'MANG DOMENG', toda: 'MARKET TODA', seed: 16 },
  { base: 0x6a1fb5, a: 0xffd60a, b: 0x2fb7ff, style: 'flames', name: 'DIWATA', toda: 'FORT TODA', seed: 17 },
  { base: 0xff7a1a, a: 0x1746c9, b: 0xffffff, style: 'checker', name: 'TISOY', toda: 'KALAYAAN TODA', seed: 18 },
  { base: 0x19c2d8, a: 0xff4fd8, b: 0xffd60a, style: 'wave', name: 'ANGEL', toda: 'TAGUIG TODA', seed: 19 },
  { base: 0x101014, a: 0xffd60a, b: 0xd61f26, style: 'chevron', name: 'BATANG BGC', toda: 'BGC TODA', seed: 20 },
  { base: 0x7fd62a, a: 0xd61f26, b: 0xffffff, style: 'sunburst', name: 'INDAY', toda: 'MARKET TODA', seed: 21 },
  { base: 0xd61f26, a: 0xffd60a, b: 0x0f8a4b, style: 'stripes', name: 'KABAYAN', toda: 'UPTOWN TODA', seed: 22 },
];
