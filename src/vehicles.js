// Jeepneys and tricycles for the Manila game: Blender models (game/models/*.glb) loaded once, cloned and painted per livery.
//   await preloadVehicles();  makeJeepney(JEEPNEYS[i], lo?)  makeTricycle(TRICYCLES[i], lo?)  -> THREE.Group
// Front of every vehicle is -z, ground is y = 0, units are metres. lo = true uses the light model (traffic).
// Per vehicle: meshes with the same material are merged (<= 9 draw calls + contact shadow); geometry is shared by every clone,
// materials are shared by every vehicle of the same livery. Lamps follow the day cycle (daycycle.js).
import { Q } from './quality.js';
import * as T from '../vendor/three.module.min.js';
import { GLTFLoader } from '../vendor/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from '../vendor/jsm/utils/BufferGeometryUtils.js';
import { initSkyEnv } from './skyenv.js';
import { onTick } from './daycycle.js';
import { weather } from './weather.js';
import { vehicleLook, LOOK_U } from './vehicleshader.js';
import { seatedMesh, haveSeated, SEATED, BODY_SEATS } from './seated.js';   // look2b: real seated people (driver, rider, ambient passengers)   // look1: clear coat, dirt line, micro normal

// ---------------------------------------------------------------- livery painting helpers (canvas pictures)
function rng(seed) { let s = seed * 9301 + 49297; return () => (s = (s * 16807) % 2147483647) / 2147483647; }
const hex = (n) => '#' + n.toString(16).padStart(6, '0');

function fancy(g, text, x, y, size, fill, edge, maxW, italic = true) {
  // look2b: sign-painter lettering - a stepped drop shadow (the extruded look), a dark outline, a light edge line and a top-lit gradient fill
  g.font = `${italic ? 'italic ' : ''}900 ${size}px Impact, "Arial Black", Arial`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
  g.fillStyle = '#101014'; g.strokeStyle = '#101014'; g.lineWidth = size * 0.2;
  for (let k = 7; k >= 1; k--) { g.globalAlpha = 0.9 - k * 0.05; g.strokeText(text, x + size * 0.012 * k, y + size * 0.016 * k, maxW); g.fillText(text, x + size * 0.012 * k, y + size * 0.016 * k, maxW); }
  g.globalAlpha = 1; g.lineWidth = size * 0.26; g.strokeStyle = '#101014'; g.strokeText(text, x, y, maxW);
  g.lineWidth = size * 0.15; g.strokeStyle = edge; g.strokeText(text, x, y, maxW);
  const gr = g.createLinearGradient(0, y - size * 0.5, 0, y + size * 0.5); gr.addColorStop(0, '#ffffff'); gr.addColorStop(0.18, fill); gr.addColorStop(1, fill);
  g.fillStyle = fill.length === 7 && fill !== '#ffffff' ? gr : fill; g.fillText(text, x, y, maxW);
  g.globalAlpha = 0.35; g.lineWidth = Math.max(1, size * 0.02); g.strokeStyle = '#ffffff'; g.strokeText(text, x - size * 0.01, y - size * 0.012, maxW); g.globalAlpha = 1; }
/** look2b: airbrushed shading, pinstripes and curly flourishes over a painted panel (hand-painted jeepney look); R = seeded random */
function paintFinish(g, x, y, w, h, o, R) {
  g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip();
  const sh = g.createLinearGradient(0, y, 0, y + h); sh.addColorStop(0, 'rgba(255,255,255,0.22)'); sh.addColorStop(0.35, 'rgba(255,255,255,0)'); sh.addColorStop(1, 'rgba(0,0,0,0.30)'); g.fillStyle = sh; g.fillRect(x, y, w, h);   // airbrush: bright upper edge, shaded belly
  g.strokeStyle = hex(o.b); g.lineWidth = Math.max(1.5, h * 0.012); g.beginPath(); g.moveTo(x, y + h * 0.1); g.lineTo(x + w, y + h * 0.1); g.moveTo(x, y + h * 0.9); g.lineTo(x + w, y + h * 0.9); g.stroke();   // pinstripes
  g.strokeStyle = '#ffffff'; g.lineWidth = Math.max(1, h * 0.006); g.beginPath(); g.moveTo(x, y + h * 0.13); g.lineTo(x + w, y + h * 0.13); g.moveTo(x, y + h * 0.87); g.lineTo(x + w, y + h * 0.87); g.stroke();
  g.strokeStyle = hex(o.a); g.lineWidth = Math.max(2, h * 0.02); g.lineCap = 'round';
  for (const sx of [x + w * 0.04, x + w * 0.96]) for (const sy of [1, -1]) { g.beginPath(); const cx = sx, cy = sy > 0 ? y + h * 0.3 : y + h * 0.7; g.moveTo(cx, cy); g.bezierCurveTo(cx + sy * h * 0.2, cy - sy * h * 0.1, cx + h * 0.22, cy + sy * h * 0.2, cx + h * 0.05, cy + sy * h * 0.12); g.stroke(); }   // flourishes
  const gm = g.createLinearGradient(0, y + h * 0.5, 0, y + h); gm.addColorStop(0, 'rgba(70,52,34,0)'); gm.addColorStop(1, 'rgba(70,52,34,0.55)'); g.fillStyle = gm; g.fillRect(x, y, w, h);   // road grime climbs the panel from the sill
  for (let i = 0; i < w / 38; i++) { const sx = x + R() * w, y0 = y + h * (0.05 + R() * 0.3), len = h * (0.25 + R() * 0.55), sg = g.createLinearGradient(0, y0, 0, y0 + len); sg.addColorStop(0, 'rgba(40,30,20,0)'); sg.addColorStop(1, 'rgba(40,30,20,0.30)'); g.fillStyle = sg; g.fillRect(sx, y0, 1.5 + R() * 3.5, len); }   // rain streaks
  for (let i = 0; i < w / 55; i++) { g.fillStyle = `rgba(120,58,24,${0.3 + R() * 0.35})`; g.beginPath(); g.ellipse(x + R() * w, y + h * (0.9 + R() * 0.12), 4 + R() * 16, 2 + R() * 6, 0, 0, 7); g.fill(); }   // rust blooms along the bottom edge
  g.globalAlpha = 0.06; g.fillStyle = '#000'; for (let i = 0; i < w * h / 700; i++) g.fillRect(x + R() * w, y + R() * h, 1 + R() * 2, 1 + R() * 14);   // brush strokes
  g.globalAlpha = 0.12; g.fillStyle = '#e8e4dc'; for (let i = 0; i < w / 14; i++) g.fillRect(x + R() * w, y + h * (0.86 + R() * 0.14), 1 + R() * 3, 1 + R() * 3);   // chipped paint low down
  g.restore(); }
/** veh2 WEAR that reads at 900x350: one door / quarter panel was replaced in a slightly different paint (visible seam, hue and brightness off), a dent shadow, and a few of our own stickers
 *  (a round badge, a star, a small slogan strip). Hand-painted jeepneys are never one even colour. x, y, w, h = the side panel; R = seeded random. */
function shade(n, f) { const r = (n >> 16) & 255, gg = (n >> 8) & 255, b = n & 255, m = (v) => Math.max(0, Math.min(255, Math.round(f > 0 ? v + (255 - v) * f : v * (1 + f)))); return `rgb(${m(r)},${m(gg)},${m(b)})`; }
function wearPanel(g, x, y, w, h, o, R) {
  g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip();
  const px = x + w * (R() < 0.5 ? 0.04 + R() * 0.08 : 0.80 - R() * 0.08), pw = w * (0.10 + R() * 0.05), f = R() < 0.5 ? 0.2 : -0.22;
  g.fillStyle = shade(o.base, f); g.fillRect(px, y + h * 0.07, pw, h * 0.86);                                            // the replacement panel: another batch of paint
  g.strokeStyle = 'rgba(20,16,12,0.55)'; g.lineWidth = Math.max(2, h * 0.014); g.strokeRect(px, y + h * 0.07, pw, h * 0.86);   // its seam
  const dg = g.createRadialGradient(px + pw * 0.5, y + h * 0.62, 2, px + pw * 0.5, y + h * 0.62, pw * 0.5); dg.addColorStop(0, 'rgba(0,0,0,0.34)'); dg.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = dg; g.fillRect(px, y, pw, h);   // a dent
  const sx = x + w * (0.10 + R() * 0.7);   // stickers
  g.fillStyle = '#f4f1e6'; g.beginPath(); g.arc(sx, y + h * 0.80, h * 0.085, 0, 7); g.fill(); g.strokeStyle = '#d61f26'; g.lineWidth = 3; g.stroke(); star(g, sx, y + h * 0.80, h * 0.055, '#1746c9');
  g.fillStyle = '#ffd60a'; g.fillRect(sx + h * 0.15, y + h * 0.74, h * 0.34, h * 0.12); g.fillStyle = '#101014'; g.font = `900 ${Math.round(h * 0.08)}px Arial Black, Arial`; g.textAlign = 'left'; g.textBaseline = 'middle'; g.fillText(o.slogan ? o.slogan.split(' ').slice(0, 2).join(' ') : o.toda, sx + h * 0.17, y + h * 0.80, h * 0.30);
  g.restore(); }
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
export function drawJeepneyLivery(o) {
  const R = rng(o.seed || 1), W = 1024, H = 512, c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d');
  g.fillStyle = hex(o.base); g.fillRect(0, 0, W, H);
  // side panel 1024x160
  pattern(g, 0, 0, 1024, 160, o, R); paintFinish(g, 0, 0, 1024, 160, o, R); wearPanel(g, 0, 0, 1024, 160, o, R); fancy(g, o.name, 512, 78, 96, '#ffffff', hex(o.b), 560); fancy(g, o.route, 150, 132, 22, '#ffd60a', '#101014', 260, false); fancy(g, 'No. ' + (100 + Math.floor(R() * 899)), 905, 132, 26, '#ffffff', '#101014', 150, false);
  // rear panels left / right 180x200
  [[0, o.a], [190, o.b]].forEach(([x, col], i) => { g.fillStyle = hex(col); g.fillRect(x, 170, 180, 200); g.fillStyle = hex(o.base); g.fillRect(x + 10, 180, 160, 180); sun(g, x + 90, 250, 26, '#ffd60a'); fancy(g, i ? 'PO' : 'INGAT', x + 90, 325, 44, '#ffffff', hex(col), 150); });
  // rear header slogan 640x90, visor 640x88, roof sign 640x137
  board(g, 380, 170, 640, 90, '#101014', hex(o.a)); fancy(g, o.slogan, 700, 217, 50, '#ffd60a', hex(o.b), 600);
  board(g, 380, 270, 640, 88, hex(o.b), '#ffffff'); fancy(g, o.route, 700, 315, 44, '#ffffff', '#101014', 600, false);
  board(g, 380, 368, 640, 137, '#101014', hex(o.a)); fancy(g, o.name, 700, 438, 92, hex(o.a), '#ffffff', 590);
  // bonnet top 126x136
  g.fillStyle = hex(o.base); g.fillRect(0, 376, 126, 136); g.fillStyle = hex(o.a); g.beginPath(); g.moveTo(0, 376); g.lineTo(63, 500); g.lineTo(126, 376); g.fill(); g.fillStyle = hex(o.b); g.beginPath(); g.moveTo(30, 376); g.lineTo(63, 450); g.lineTo(96, 376); g.fill(); star(g, 63, 400, 14, '#ffffff');

  return c;
}

/** look2b: hand-painted flank of the sidecar cab (atlas 1024x512: the flank is the top-left 512x220): the livery pattern, the driver's name in our own lettering, the TODA name, a number plate strip */
export function drawTricycleLivery(o) {
  const R = rng((o.seed || 1) * 7 + 3), c = document.createElement('canvas'); c.width = 1024; c.height = 512; const g = c.getContext('2d');
  g.fillStyle = hex(o.base); g.fillRect(0, 0, 1024, 512);
  pattern(g, 0, 0, 512, 220, { ...o, base: o.base }, R); paintFinish(g, 0, 0, 512, 220, o, R); wearPanel(g, 0, 0, 512, 220, o, R);
  g.fillStyle = 'rgba(0,0,0,0.28)'; g.fillRect(0, 150, 512, 70);   // painted shadow band under the lettering
  fancy(g, o.name, 256, 82, 74, '#ffffff', hex(o.a), 440); fancy(g, o.toda, 256, 186, 34, '#ffd60a', '#101014', 300, false);
  fancy(g, 'No. ' + (100 + Math.floor(R() * 899)), 450, 30, 22, '#ffffff', '#101014', 100, false);
  return c;
}
function drawTricycleSign(o) {
  const c = document.createElement('canvas'); c.width = 512; c.height = 96; const x = c.getContext('2d');
  x.fillStyle = '#101018'; x.fillRect(0, 0, 512, 96); x.strokeStyle = hex(o.a); x.lineWidth = 8; x.strokeRect(4, 4, 504, 88);
  x.font = 'italic 900 62px Impact, Arial Black, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.lineJoin = 'round';
  x.lineWidth = 7; x.strokeStyle = '#111'; x.strokeText(o.name, 256, 52, 470); x.fillStyle = hex(o.a); x.fillText(o.name, 256, 52, 470); return c;
}

// ---------------------------------------------------------------- model loading
const MODELS = {};          // 'jeepney' | 'jeepney-lo' | ... -> { parts: {category: BufferGeometry}, size: {length,width,height} }
// look2b: every vehicle comes in three detail levels from ONE Blender script (tools/vehicles): -lo = traffic far (the old light model), -med = ~15k triangles (the player on a phone, the nearest traffic on a computer),
// -full = 60-120k triangles with interior (the player's own vehicle on the computer tier, loaded on demand by loadFullVehicles()).
const FILES = ['jeepney-med', 'jeepney-lo', 'tricycle-med', 'tricycle-lo', 'car_saloon-lo', 'car_suv-lo', 'car_sports-lo'];   // the full-detail cars (car_*.glb) load on demand: loadFullCars()
const MATTE = new Set(['dark', 'tyre', 'skin', 'cloth', 'denim', 'seat']);   // merged, colour baked into vertices
const catOf = (n) => n.startsWith('glow_') ? 'glow' : n === 'steel' ? 'metal' : MATTE.has(n) ? 'matte' : n;      // paint_a/b/c, roof, livery, sign, chrome, glass keep their own mesh

function vertexColour(geo, hexColour) { const c = new T.Color(hexColour), n = geo.attributes.position.count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; } geo.setAttribute('color', new T.BufferAttribute(a, 3)); }

// cars: paint_a = body colour (shared metallic paints), chrome+alloy+lens share one vertex-coloured metal mesh, tyre/trimdark/number plate one matte mesh,
// head + amber lamps one glow mesh, tail lamps their own (so brake lights can brighten one car)
const CAR_CAT = { paint_a: 'paint_a', glass: 'glass', chrome: 'metal', alloy: 'metal', lens: 'metal', tyre: 'matte', trimdark: 'matte', roof: 'matte', glow_white: 'glow', glow_amber: 'glow', glow_red: 'tail' };

// ---- m38: the baked tricycle people (skin / cloth / denim) are cut into connected pieces and handed out to rider and passenger by where they sit ----

const CREW_LAYOUT = { riderPivot: new T.Vector3(-0.62, 0.85, 0.1), passPivot: new T.Vector3(0.47, 0.95, 0.3), passYaw: -0.4 };
/** passenger torso + sleeves + hands: teal cotton blouse over the baked jeans and head (m38) */
function crewTorso() {
  const out = [], teal = 0x1fa39a, skin = 0xc68a5e;
  const part = (geo, hex, m) => { geo.applyMatrix4(m); geo.deleteAttribute('uv'); geo.setAttribute('uv', new T.BufferAttribute(new Float32Array(geo.attributes.position.count * 2), 2)); vertexColour(geo, hex); out.push(geo.index ? geo.toNonIndexed() : geo); };
  const M = (x, y, z, rx, ry, rz, sx = 1, sy = 1, sz = 1) => new T.Matrix4().compose(new T.Vector3(x, y, z), new T.Quaternion().setFromEuler(new T.Euler(rx, ry, rz)), new T.Vector3(sx, sy, sz));
  part(new T.CapsuleGeometry(0.15, 0.26, 3, 10), teal, M(0.47, 1.27, 0.42, -0.22, 0, 0, 1.15, 1, 0.8));            // chest and belly leaning on the backrest
  for (const sx of [-1, 1]) {
    part(new T.CapsuleGeometry(0.05, 0.22, 3, 8), teal, M(0.47 + sx * 0.2, 1.22, 0.3, -1.1, 0, sx * 0.12));         // upper arm to the lap
    part(new T.SphereGeometry(0.045, 8, 6), skin, M(0.47 + sx * 0.17, 1.08, 0.1, 0, 0, 0));                         // hands on the knees
  }
  return out;
}

const CREW = new Set(['denim', 'cloth', 'skin']);
function splitCrew(list) {
  const out = [];
  for (const [mat, g0] of list) {
    const g = g0.index ? g0.toNonIndexed() : g0, P = g.attributes.position, N = g.attributes.normal, nt = P.count / 3, par = new Map();
    const key = (i) => Math.round(P.getX(i) * 1000) + ',' + Math.round(P.getY(i) * 1000) + ',' + Math.round(P.getZ(i) * 1000);
    const find = (k) => { let r = k; while (par.get(r) !== r) r = par.get(r); while (par.get(k) !== r) { const n = par.get(k); par.set(k, r); k = n; } return r; };
    const keys = []; for (let i = 0; i < P.count; i++) { const k = key(i); keys.push(k); if (!par.has(k)) par.set(k, k); }
    for (let t = 0; t < nt; t++) { const a = find(keys[t * 3]), b = find(keys[t * 3 + 1]), c = find(keys[t * 3 + 2]); par.set(b, a); par.set(find(c), a); }
    const groups = new Map(); for (let t = 0; t < nt; t++) { const r = find(keys[t * 3]); (groups.get(r) || groups.set(r, []).get(r)).push(t); }
    for (const tris of groups.values()) {
      const pos = new Float32Array(tris.length * 9), nor = new Float32Array(tris.length * 9), col = new Float32Array(tris.length * 9), C = g.attributes.color; const bb = new T.Box3();
      tris.forEach((t, j) => { for (let v = 0; v < 3; v++) { const i = t * 3 + v; pos[j * 9 + v * 3] = P.getX(i); pos[j * 9 + v * 3 + 1] = P.getY(i); pos[j * 9 + v * 3 + 2] = P.getZ(i); nor[j * 9 + v * 3] = N.getX(i); nor[j * 9 + v * 3 + 1] = N.getY(i); nor[j * 9 + v * 3 + 2] = N.getZ(i); col[j * 9 + v * 3] = C.getX(i); col[j * 9 + v * 3 + 1] = C.getY(i); col[j * 9 + v * 3 + 2] = C.getZ(i); bb.expandByPoint(new T.Vector3(P.getX(i), P.getY(i), P.getZ(i))); } });
      const geo = new T.BufferGeometry(); geo.setAttribute('position', new T.BufferAttribute(pos, 3)); geo.setAttribute('normal', new T.BufferAttribute(nor, 3)); geo.setAttribute('uv', new T.BufferAttribute(new Float32Array(tris.length * 6), 2)); geo.setAttribute('color', new T.BufferAttribute(col, 3));
      out.push({ mat, geo, box: bb, c: bb.getCenter(new T.Vector3()).toArray().map(x => +x.toFixed(2)), s: bb.getSize(new T.Vector3()).toArray().map(x => +x.toFixed(2)) });
    }
  }
  return out;
}
window.__crewDbg = () => Object.entries(MODELS).map(([k, m]) => [k, m.size, m.crew && m.crew.map(p => [p.mat, p.c, p.s])]);
function prepare(gltf, isCar, fname = '') {
  let crewGeos = null;
  gltf.scene.updateMatrixWorld(true);
  const lists = {};
  gltf.scene.traverse(m => {
    if (!m.isMesh) return;
    const g = m.geometry.clone().applyMatrix4(m.matrixWorld), src = m.material, cat = isCar ? (CAR_CAT[src.name] || 'matte') : catOf(src.name);
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
    if (!g.attributes.uv) g.setAttribute('uv', new T.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    if (cat === 'glow' || cat === 'tail') vertexColour(g, src.emissive.getHex() ? src.emissive : src.color); else if (cat === 'matte' || cat === 'metal') vertexColour(g, src.color);
    if (!isCar && CREW.has(src.name)) { vertexColour(g, src.name === 'skin' ? 0x8f5f3e : src.name === 'cloth' ? 0x39506b : src.color); (crewGeos ||= []).push([src.name, g]); return; }   // m38: people are split off the body so they can lean and bob on their own
    (lists[cat] ||= []).push(g);
  });
  const parts = {};
  for (const k in lists) parts[k] = mergeGeometries(lists[k], false);
  let crew = null;
  if (crewGeos) {
    // m38: rider (left of the bike axis, x < 0) and passenger (x > 0) become two separate rigid meshes, each pivoting at its own hips.
    // The baked passenger had legs and a head but NO body between them (the 'merges into the rider' look): a torso with sleeves is added in a
    // contrasting teal cotton blouse, and the whole passenger is turned about 30 degrees outboard (side-saddle: knees to the kerb side).
    if (fname.startsWith('jeepney')) {   // veh2: the traffic jeepney's baked people stay exactly where they sit (no tricycle pivots, no extra torso)
      crew = { merged: mergeGeometries([parts.matte.index ? parts.matte.toNonIndexed() : parts.matte, ...crewGeos.map(([, g]) => g.index ? g.toNonIndexed() : g)], false) };
    } else {
    const pieces = splitCrew(crewGeos), R = CREW_LAYOUT;
    const riderG = [], passG = [];
    for (const q of pieces) (q.c[0] < 0 ? riderG : passG).push(q.geo);
    for (const g of crewTorso()) passG.push(g);
    const mk = (list, pv, yaw) => { const g = mergeGeometries(list, false); if (yaw) { g.translate(-pv.x, -pv.y, -pv.z); g.rotateY(yaw); g.translate(pv.x, pv.y, pv.z); } g.translate(-pv.x, -pv.y, -pv.z); return g; };
    crew = { rider: mk(riderG, R.riderPivot, 0), pass: mk(passG, R.passPivot, R.passYaw) };
    // lo (traffic) copy: the merged crew sits in the matte mesh at the SAME pose as the animated one at rest
    const sitG = passG.map(g => g.clone().translate(-R.passPivot.x, -R.passPivot.y, -R.passPivot.z).rotateY(R.passYaw).translate(R.passPivot.x, R.passPivot.y, R.passPivot.z));
    crew.merged = mergeGeometries([parts.matte.index ? parts.matte.toNonIndexed() : parts.matte, ...riderG, ...sitG], false);
    }
  }
  const box = new T.Box3(); for (const k in parts) { parts[k].computeBoundingBox(); box.union(parts[k].boundingBox); }
  const s = box.getSize(new T.Vector3());
  return { parts, size: { length: s.z, width: s.x, height: s.y }, box, crew };
}

/** Load all four models once. await this before the first makeJeepney / makeTricycle call. */
export async function preloadVehicles() {
  const loader = new GLTFLoader();
  await Promise.all(FILES.map(f => loader.loadAsync('models/' + f + '.glb').then(g => { MODELS[f] = prepare(g, f.startsWith('car_'), f); })));
}
/** look2b HIGH tier: the 60-120k-triangle player vehicles (about 3 MB each), fetched only when the computer tier is on. */
export async function loadFullVehicles() {
  const loader = new GLTFLoader();
  await Promise.all(['jeepney-full', 'tricycle-full'].filter(f => !MODELS[f]).map(f => loader.loadAsync('models/' + f + '.glb').then(g => { MODELS[f] = prepare(g, false); }, () => { /* missing file: the medium model is used */ })));
}
/** Optional: load the 17k-triangle car models (for the garage / player vehicle). makeCar(o, false) uses them once loaded. */
export async function loadFullCars() {
  const loader = new GLTFLoader();
  await Promise.all(['car_saloon', 'car_suv', 'car_sports'].filter(f => !MODELS[f]).map(f => loader.loadAsync('models/' + f + '.glb').then(g => { MODELS[f] = prepare(g, true); })));
}

// ---------------------------------------------------------------- shared materials and the day cycle
const std = (o) => new T.MeshStandardMaterial(o);
function glassMat() {   // veh2 GLASS: a laminated pane you can see through (opacity 0.34 - the seated people and the benches show through it) that turns into a mirror of the sky and street band at grazing angles:
  // the patch below raises the alpha with a fresnel term, so a window seen edge-on is nearly opaque and bright (it carries the sky map), seen face-on it is clear and dark.
  // It is ONE program shared by every vehicle's glass; warmup.js draws one of each vehicle before the loading cover lifts, so nothing compiles while driving (perf2).
  const m = new T.MeshStandardMaterial({ color: 0x0f1a20, roughness: 0.03, metalness: 0.1, transparent: true, opacity: 0.34, depthWrite: false });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uWet = LOOK_U.uWet; sh.uniforms.uDropK = LOOK_U.uDropK;
    sh.vertexShader = sh.vertexShader.replace('void main() {', 'varying vec3 vGP;\nvoid main() {').replace('#include <begin_vertex>', '#include <begin_vertex>\n  vGP = position;');
    // rain2 WINDSCREEN DROPS (computer tier, uDropK): beads of water stuck on the pane (a hash of 3-D cells of the glass in model space: bright rim, lens-dark centre, more opaque) and a few long
    // runs where a bead has slid down. Only while it rains (uWet). Same program for every vehicle's glass; with uDropK = 0 the branch costs nothing.
    sh.fragmentShader = sh.fragmentShader.replace('void main() {', `varying vec3 vGP; uniform float uWet, uDropK;
      float gH( vec3 p ) { p = fract( p * 0.3183099 + 0.1 ); p *= 17.0; return fract( p.x * p.y * p.z * ( p.x + p.y + p.z ) ); }
      void main() {`).replace('#include <opaque_fragment>', `float gF = pow( 1.0 - clamp( abs( dot( normalize( vNormal ), normalize( vViewPosition ) ) ), 0.0, 1.0 ), 2.6 );
  diffuseColor.a = mix( diffuseColor.a, 0.97, gF );
  outgoingLight += gF * 0.25 * vec3( 0.55, 0.65, 0.8 ) * 0.3;
  if ( uDropK > 0.5 && uWet > 0.1 ) {
    vec3 gc = vGP * vec3( 3.2, 3.2, 3.2 ), gi = floor( gc ), gf = fract( gc ) - 0.5;
    vec3 ctr = ( vec3( gH( gi + 1.7 ), gH( gi + 5.3 ), gH( gi + 9.1 ) ) - 0.5 ) * 0.5; float rad = 0.16 + 0.22 * gH( gi + 2.2 );
    float bead = step( 0.3, gH( gi + 0.3 ) ) * smoothstep( rad, rad * 0.55, length( gf - ctr ) );
    vec3 sc = vGP * vec3( 9.0, 1.4, 9.0 ), si = floor( sc ), sf = fract( sc ) - 0.5;
    float run = step( 0.82, gH( si + 4.1 ) ) * smoothstep( 0.16, 0.03, abs( sf.x + sf.z - ( gH( si + 8.8 ) - 0.5 ) * 0.5 ) );
    float dr = clamp( bead + 0.6 * run, 0.0, 1.0 ) * smoothstep( 0.1, 0.5, uWet );
    diffuseColor.a = mix( diffuseColor.a, 0.9, dr );
    outgoingLight = mix( outgoingLight, outgoingLight * 0.5 + vec3( 0.5, 0.56, 0.64 ) * ( 0.35 + 0.65 * smoothstep( 0.4, 1.0, bead ) ), dr * 0.9 );
  }
#include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => 'veh2glass'; return m;
}
export const VM = {   // look1: matte / metal / chrome carry the shared dirt and smudge patch (vehicleshader.js) after this object
  matte: std({ vertexColors: true, roughness: 0.7, metalness: 0.05 }),
  chrome: std({ color: 0xdde3e8, roughness: 0.09, metalness: 1.0 }),   // veh2: tighter highlight so the street band shows as bands
  glass: glassMat(),   // look1: tinted automotive glass, mirror-like at grazing angles (fresnel), reflects the sky map
  glow: new T.MeshBasicMaterial({ vertexColors: true, toneMapped: false }),               // lamps: dull by day, bright at night
  metal: std({ vertexColors: true, roughness: 0.12, metalness: 0.9 }),                      // car chrome + alloy wheels + lens
  tail: new T.MeshBasicMaterial({ vertexColors: true, toneMapped: false }),               // car tail lamps (night glow)
  tailBrake: new T.MeshBasicMaterial({ vertexColors: true, toneMapped: false }),          // car tail lamps while braking
};
/** damage.js clones paint materials per damaged vehicle; this keeps the clones in the day-cycle lists (env strength, lit boards) */
export function trackMat(m, livery) { (livery ? LIVERY : PAINTED).push(m); m.envMap = ENV.tex; m.envMapIntensity = envK; return m; }
export function untrackMat(m) { for (const l of [PAINTED, LIVERY]) { const i = l.indexOf(m); if (i >= 0) l.splice(i, 1); } m.dispose(); }
const PAINTED = [];   // every per-livery paint material (for the environment strength)
const LIVERY = [];    // every livery / sign material (lit boards at night)
export const ENV = { tex: null };

/** Call once with the renderer: builds the reflection environment used by vehicle materials, and hooks the day cycle. */
export function initVehicleLook(renderer) {
  ENV.tex = initSkyEnv(renderer, Q.cfg.envSize || 128);   // look1: the reflection map is the real sky (skyenv.js), redrawn as the day moves; the old studio-room map is gone
  for (const m of [VM.matte, VM.chrome, VM.glass, VM.metal]) m.envMap = ENV.tex;
  setEnv(0.8); onTick(tickVehicles);
}
function setEnv(k) { for (const m of [VM.matte, VM.chrome, VM.glass, VM.metal, ...PAINTED, ...LIVERY]) { m.envMap = ENV.tex; m.envMapIntensity = k * (m === VM.chrome ? 1.5 : m === VM.glass ? 2.2 : m === VM.metal ? 1.25 : 1); } }   // veh2: chrome and glass show more of the street band

vehicleLook(VM.matte, 'matte'); vehicleLook(VM.metal, 'metal'); vehicleLook(VM.chrome, 'metal');
// ---- headlight light pool (m43). LIGHT: two halogen/LED lamps, warm white ~3200 K = rgb(255,214,160), additive on the asphalt so it adds light
// instead of laying a grey decal. SURFACE: worn asphalt (dry = soft diffuse patch) / rain film (wet = a long stretched streak of reflection).
// CAMERA it is judged from: chase cam ~5 m behind, fov 60. One atlas texture (128x256): lower half = elliptical gaussian-like falloff pool
// (no straight edge anywhere: alpha reaches 0 well inside the quad), upper half = the narrow wet-road reflection streak.
// Vertex colour r=0.99 marks the streak quads; their alpha is scaled by uWet (fed from weather.wet each frame). Same mesh + material as before => no extra draw call.
const poolTex = (() => {
  const c = document.createElement('canvas'); c.width = 128; c.height = 256; const g = c.getContext('2d'), img = g.createImageData(128, 256);
  for (let y = 0; y < 256; y++) for (let x = 0; x < 128; x++) {
    let a, u = (x - 63.5) / 64;
    if (y >= 128) { const v = (y - 191.5) / 64, r2 = u * u + v * v; a = Math.exp(-r2 * 4.2) * Math.max(0, 1 - r2) * 0.9; }          // pool: bright core, long soft tail, 0 at the rim
    else { const v = (y - 63.5) / 64; a = Math.exp(-u * u * 9) * Math.pow(Math.max(0, 1 - Math.abs(v)), 1.6) * (v < 0 ? 1 : 0.55 + 0.45 * (1 - v)) * Math.max(0, 1 - u * u * 1.2) * 0.8; }   // streak: thin across, long along
    const i = (y * 128 + x) * 4; img.data[i] = 255; img.data[i + 1] = 214; img.data[i + 2] = 160; img.data[i + 3] = Math.round(Math.max(0, Math.min(1, a)) * 255);
  }
  g.putImageData(img, 0, 0); const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; return t;
})();
const POOL_WET = { value: 0 };
const POOL = new T.MeshBasicMaterial({ map: poolTex, vertexColors: true, transparent: true, opacity: 0, depthWrite: false, side: T.DoubleSide, blending: T.AdditiveBlending, fog: true, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
POOL.onBeforeCompile = (sh) => { sh.uniforms.uWet = POOL_WET; sh.fragmentShader = 'uniform float uWet;\n' + sh.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\n diffuseColor.a *= mix(1.0, uWet, step(vColor.r, 0.995));'); };
POOL.onBeforeRender = () => { POOL_WET.value = weather.wet; };
const PG = new Map();   // (length,width) -> merged pool geometry: per lamp one dry ellipse + one wet streak
function poolGeo(length = 6.6, width = 2.2) {
  const key = length.toFixed(1) + 'x' + width.toFixed(1); let g = PG.get(key); if (g) return g;
  const parts = [], z0 = -length / 2;
  for (const sx of [-1, 1]) for (const wetQ of [0, 1]) {
    const w = wetQ ? 1.5 : 6.4, l = wetQ ? 26 : 13, zc = z0 - (wetQ ? 3 + l / 2 : 0.6 + l / 2), q = new T.PlaneGeometry(w, l).rotateX(-Math.PI / 2).translate(sx * width * 0.3, wetQ ? 0.075 : 0.07, zc);
    const uv = q.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setY(i, wetQ ? 0.5 + uv.getY(i) * 0.5 : uv.getY(i) * 0.5);
    const n = q.attributes.position.count; q.setAttribute('color', new T.BufferAttribute(new Float32Array(n * 3).fill(1).map((v, i) => (i % 3 === 0 && wetQ ? 0.99 : 1) * (wetQ ? 1 : 0.9)), 3));
    q.setAttribute('side', new T.BufferAttribute(new Float32Array(n).fill(sx), 1)); parts.push(q);
  }
  g = mergeGeometries(parts, false); PG.set(key, g); return g;
}
const shadowTex = (() => { const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d'), gr = g.createRadialGradient(64, 64, 6, 64, 64, 62); gr.addColorStop(0, 'rgba(0,0,0,0.75)'); gr.addColorStop(0.55, 'rgba(0,0,0,0.42)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(0, 0, 128, 128); return new T.CanvasTexture(c); })();
export const SHADOW = new T.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });

// ---- contact shadow (m25): ONE merged mesh per model = the broad soft under-body blob + a tight dark patch under every tyre.
// Tyre patches come from the model itself: the lowest vertices of the matte (rubber) part, clustered on a 0.6 m grid, so
// every vehicle (jeepney, tricycle, 3 cars) gets patches exactly where rubber meets asphalt. Same SHADOW material, so no extra draw call.
const SHADOW_GEO = new Map();
function shadowGeo(M, key) {
  let g = SHADOW_GEO.get(key); if (g) return g;
  const { size, box } = M, quads = [], q = (cx, cz, w, l) => quads.push(new T.PlaneGeometry(w, l).rotateX(-Math.PI / 2).translate(cx, 0.04, cz));
  q((box.min.x + box.max.x) / 2, (box.min.z + box.max.z) / 2, size.width * 1.3, size.length * 1.25);
  const m = M.parts.matte; if (m) {
    const a = m.attributes.position, y0 = box.min.y + 0.07, cell = new Map();
    for (let i = 0; i < a.count; i++) if (a.getY(i) < y0) { const k = Math.round(a.getX(i) / 0.6) + ',' + Math.round(a.getZ(i) / 0.6); const c = cell.get(k) || { x: 0, z: 0, n: 0, x0: 1e9, x1: -1e9, z0: 1e9, z1: -1e9 }; c.x += a.getX(i); c.z += a.getZ(i); c.n++; c.x0 = Math.min(c.x0, a.getX(i)); c.x1 = Math.max(c.x1, a.getX(i)); c.z0 = Math.min(c.z0, a.getZ(i)); c.z1 = Math.max(c.z1, a.getZ(i)); cell.set(k, c); }
    for (const c of cell.values()) if (c.n >= 3) q(c.x / c.n, c.z / c.n, Math.max(0.5, c.x1 - c.x0 + 0.35), Math.max(1.0, c.z1 - c.z0 + 0.9));
  }
  g = mergeGeometries(quads, false); SHADOW_GEO.set(key, g); return g;
}
let envK = 0.8;
function tickVehicles(d) {
  const L = d.lights; LOOK_U.uWet.value = weather.wet;
  VM.glow.color.setScalar(0.3 + 0.7 * L);
  VM.tail.color.setScalar(0.28 + 0.8 * L); VM.tailBrake.color.setScalar(1.7 + 0.8 * L);   // tail lamps: dim by day, glowing at night; brake lamps always bright                         // lamps: dull by day, full at night
  for (const m of LIVERY) m.emissiveIntensity = 0.12 + 0.55 * L;  // painted boards: faintly lit by day, glowing at night
  POOL.opacity = 0.7 * Math.min(1, Math.max(0, L - 0.08) * 1.5); POOL.visible = POOL.opacity > 0.01;   // perf2: invisible by day, so do not spend a draw call on each vehicle's pool                     // headlight pool on the road
  SHADOW.opacity = (1 - 0.35 * L) * (Q.cfg.shadowMap ? 0.3 : 1);   // real sun shadows on: the soft blob under the car is only a hint of contact
  const k = 0.85 - 0.5 * L; if (Math.abs(k - envK) > 0.02) { envK = k; setEnv(k); }   // reflections fade as the city darkens
}
// (m25 cone beams removed in m43: their silhouette edges read as a hard grey wedge.)
const POOLS = [], poolFrustum = new T.Frustum(), poolMat4 = new T.Matrix4(), poolSph = new T.Sphere(), poolPos = new T.Vector3();
export function addHeadlightPool(grp) { const u = grp.userData || {}, m = new T.Mesh(poolGeo(u.length || 6.6, u.width || 2.2), POOL); m.name = 'pool'; m.renderOrder = 5; m.frustumCulled = false; grp.add(m); POOLS.push(m); return m; }
/** perf2: once per frame - a vehicle's headlight pool is only drawn while it is on screen and inside poolFar metres (was: every vehicle, always, one draw call each). */
export function updatePools(camera, poolFar = 70) {
  if (!POOL.visible) return;   // day: material hidden, nothing to do
  camera.updateMatrixWorld(); poolMat4.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); poolFrustum.setFromProjectionMatrix(poolMat4);
  for (let i = POOLS.length - 1; i >= 0; i--) {
    const m = POOLS[i]; if (!m.parent) { POOLS.splice(i, 1); continue; }
    m.getWorldPosition(poolPos); poolSph.center.copy(poolPos); poolSph.radius = 6;
    m.visible = poolPos.distanceToSquared(camera.position) < poolFar * poolFar && poolFrustum.intersectsSphere(poolSph);
  }
}

// ---------------------------------------------------------------- building one vehicle
const CACHE = new Map();   // per livery: shared paint materials
const paintMat = (color, rough = 0.32, metal = 0.25) => { const m = vehicleLook(new T.MeshPhysicalMaterial({ color, roughness: rough + 0.04, metalness: metal, clearcoat: 0.85, clearcoatRoughness: 0.07, envMap: ENV.tex, envMapIntensity: envK }), 'paintworn'); PAINTED.push(m); return m; };   // look1: painted metal under a clear coat
function texFrom(canvas, flip) { const t = new T.CanvasTexture(canvas); t.flipY = flip; t.colorSpace = T.SRGBColorSpace; t.anisotropy = 8; return t; }
function boardMat(canvas) { const t = texFrom(canvas, false); const m = std({ map: t, emissiveMap: t, emissive: 0xffffff, emissiveIntensity: 0.12, roughness: 0.45, metalness: 0.1, envMap: ENV.tex, envMapIntensity: envK }); LIVERY.push(m); return m; }

function build(kind, o, lo, detail, ambient) {
  // look2b: lo = traffic far (old light model); detail 'med' | 'full' forces a level; otherwise the player's vehicle is full on the computer tier and medium on a phone
  const lvl = detail || (lo ? 'lo' : (Q.cfg.fullCars && MODELS[kind + '-full'] ? 'full' : 'med'));
  const M = MODELS[kind + '-' + lvl] || MODELS[kind + '-med']; if (!M) throw new Error('vehicles: call await preloadVehicles() first');
  lo = lvl === 'lo';
  const key = kind + '-' + lvl + ':' + (o.key || o.name + o.seed);
  let mats = CACHE.get(key);
  if (!mats) {
    mats = { paint_a: paintMat(o.base), paint_b: paintMat(o.a), paint_c: paintMat(o.b), roof: paintMat(kind === 'jeepney' ? (o.roof ?? 0xf2f2ee) : (o.roof ?? 0xf0f0ea), 0.4, 0.1) };
    if (kind === 'jeepney') mats.livery = boardMat(drawJeepneyLivery(o)); else { mats.sign = boardMat(drawTricycleSign(o)); mats.livery = boardMat(drawTricycleLivery(o)); }
    CACHE.set(key, mats);
  }
  const grp = new T.Group();
  for (const k in M.parts) {
    const m = new T.Mesh(k === 'matte' && M.crew && lo ? M.crew.merged : M.parts[k], mats[k] || VM[k] || VM.matte); m.name = k; if (k === 'glass') m.renderOrder = 2; grp.add(m);
  }
  if (M.crew && !lo) grp.userData.crewUpdate = addCrew(grp, M.crew);   // m38: rider and passenger as their own meshes (the old baked tricycle people; the look2b models have none)
  if (!lo && !M.crew) grp.userData.crewUpdate = addSeated(grp, kind, o, lvl, ambient);   // look2b: MPFB people on the seats
  const crewUpdate = grp.userData.crewUpdate;
  // soft contact shadow: a dark blob decal under the vehicle
  const { size, box } = M, sh = new T.Mesh(shadowGeo(M, M), SHADOW);
  sh.renderOrder = 1; sh.name = 'shadow'; grp.add(sh);
  grp.userData = { kind, length: size.length, width: size.width, height: size.height, name: o.name, crewUpdate };
  return grp;
}

/** m38: the rider (hands on the bars, hips on the saddle) and the side-saddle passenger move on their own: a small lean into the bend, a bob over bumps.
 *  Cotton clothes, matte vertex-coloured, lit like the rest of the body. Returns update(dt, v, turn): v = m/s, turn = yaw rate (rad/s, + = left). */
function addCrew(grp, C) {
  const R = CREW_LAYOUT, mk = (geo, pv, name) => { const m = new T.Mesh(geo, VM.matte); m.name = name; m.position.copy(pv); m.userData.noWreck = true; grp.add(m); return m; };
  const rider = mk(C.rider, R.riderPivot, 'crew_rider'), pass = mk(C.pass, R.passPivot, 'crew_pass');
  let t = Math.random() * 20, lr = 0, lp = 0, kr = 0, kp = 0, vr = 0, vp = 0, v0 = 0;
  return (dt, v, turn) => {
    t += dt; const sp = Math.min(1, Math.abs(v) / 9), acc = (v - v0) / Math.max(dt, 1e-3); v0 = v;
    const want = Math.max(-1, Math.min(1, turn * Math.abs(v) / 14)) * 0.14;                   // lean angle (rad): about v * yaw rate / g, capped near 8 degrees
    lr += (want - lr) * Math.min(1, dt * 6); lp += (want * 0.7 - lp) * Math.min(1, dt * 3.2);  // the passenger lags behind the rider and leans less
    // bumps: random kicks (more at speed), each rings out as a damped spring
    if (Math.random() < dt * (0.5 + 4 * sp)) vr += (Math.random() - 0.3) * 0.5 * sp;
    if (Math.random() < dt * (0.5 + 4 * sp)) vp += (Math.random() - 0.3) * 0.4 * sp;
    vr += (-kr * 170 - vr * 9) * dt; kr += vr * dt; vp += (-kp * 110 - vp * 7) * dt; kp += vp * dt;
    const idle = 0.004 * Math.sin(t * 5.1), idleP = 0.004 * Math.sin(t * 4.3 + 1.3);              // breathing / engine shiver
    rider.position.y = R.riderPivot.y + kr * 0.05 + idle; pass.position.y = R.passPivot.y + kp * 0.05 + idleP;
    const pitch = Math.max(-0.06, Math.min(0.06, -acc * 0.006));                                   // thrown back when it pulls away, forward when it brakes
    rider.rotation.z = lr + Math.sin(t * 1.7) * 0.01 * sp; rider.rotation.x = pitch + kr * 0.15;
    pass.rotation.z = lp + Math.sin(t * 1.3 + 2) * 0.012 * sp; pass.rotation.x = pitch * 1.3 + kp * 0.2;
  };
}
// ---------------------------------------------------------------- cars (saloon / SUV / sports): shared metallic paints, one merged mesh per material
export const CAR_PAINTS = [   // deep red, black, pearl white, navy, gold, silver, dark green
  { name: 'deep red', color: 0x7d0b1d }, { name: 'black', color: 0x0a0a0d }, { name: 'pearl white', color: 0xeeeae0 }, { name: 'navy', color: 0x0d1c4d },
  { name: "gold", color: 0x9c7f45 }, { name: 'silver', color: 0xaab0b6 }, { name: 'dark green', color: 0x0c3a25 }];
export const CAR_KINDS = ['saloon', 'suv', 'sports'];
export const CARS = Array.from({ length: 21 }, (_, k) => ({ kind: CAR_KINDS[k % 3], paint: k % 7 }));   // 21 distinct kind + paint pairs
const CAR_PAINT_MATS = [];
const carPaint = (i) => CAR_PAINT_MATS[i] ||= (() => { const P = CAR_PAINTS[i], m = new T.MeshPhysicalMaterial({ color: P.color, roughness: 0.3, metalness: 0.55, clearcoat: 1, clearcoatRoughness: 0.06, envMap: ENV.tex, envMapIntensity: envK }); vehicleLook(m, 'paint'); PAINTED.push(m); return m; })();
/** makeCar({ kind: 'saloon' | 'suv' | 'sports', paint: 0..6 (CAR_PAINTS) }, lo = true) -> THREE.Group. lo = the light model (traffic). userData.setBrake(bool) lights the brake lamps. */
export function makeCar(o, lo = true) {
  const name = 'car_' + o.kind, M = (!lo && MODELS[name]) || MODELS[name + '-lo']; if (!M) throw new Error('vehicles: call await preloadVehicles() first');
  const grp = new T.Group(); let tail = null;
  for (const k in M.parts) {
    const m = new T.Mesh(M.parts[k], k === 'paint_a' ? carPaint(((o.paint || 0) % CAR_PAINTS.length + CAR_PAINTS.length) % CAR_PAINTS.length) : VM[k] || VM.matte); m.name = k; if (k === 'glass') m.renderOrder = 2; if (k === 'tail') tail = m; grp.add(m);
  }
  const { size, box } = M, sh = new T.Mesh(shadowGeo(M, M), SHADOW);
  sh.renderOrder = 1; sh.name = 'shadow'; grp.add(sh);
  let braking = false;
  grp.userData = { kind: 'car', model: o.kind, length: size.length, width: size.width, height: size.height, name: o.name || o.kind, setBrake: (b) => { if (b !== braking && tail) { braking = b; tail.material = b ? VM.tailBrake : VM.tail; } } };
  return grp;
}
export const makeJeepney = (o, lo = false, detail, ambient = false) => build('jeepney', o, lo, detail, ambient);
export const makeTricycle = (o, lo = false, detail, ambient = false) => build('tricycle', o, lo, detail, ambient);

/** look2b: the driver (jeepney) or rider (tricycle) in a seated pose on the model's own seat, and - for traffic (ambient) - passengers on the benches.
 *  Level: full model -> near people (3.4k), medium model -> mid people (1.5k), ambient (traffic) -> light people (0.8k). Returns update(dt, v, turn) for the tricycle rider's lean and bob. */
function addSeated(grp, kind, o, lvl, ambient) {
  if (!haveSeated()) return null;
  const sfx = ambient ? '-lo' : lvl === 'full' ? '' : '-mid', seed = o.seed || 0, S = BODY_SEATS[kind];
  const put = (mesh, s) => { const g = new T.Group(); g.position.set(...s.p); mesh.rotation.y = s.ry; g.add(mesh); grp.add(g); return g; };
  if (kind === 'tricycle') {
    const m = seatedMesh(SEATED.ride[seed % 2], 'ride', sfx); if (!m) return null;
    const g = put(m, S.rider); g.name = 'crew_rider';
    const amb = new T.Group(); amb.name = 'crew_ambient';   // a passenger on the sidecar bench (hidden while a fare rides, rides.js); traffic: every other trike
    if (!ambient || seed % 2 === 0) { const m2 = seatedMesh(SEATED.sit[seed % 2 ? 0 : 2], 'sit', sfx); if (m2) { const g2 = new T.Group(); g2.position.set(0.31, 0.99, 0.48); m2.rotation.y = Math.PI; g2.add(m2); amb.add(g2); } }
    grp.add(amb);
    let t = Math.random() * 20, lr = 0, kr = 0, vr = 0, v0 = 0; const y0 = g.position.y;
    return (dt, v, turn) => {   // the rider leans into the bend and bobs over bumps (as the old baked rider did)
      t += dt; const sp = Math.min(1, Math.abs(v) / 9), acc = (v - v0) / Math.max(dt, 1e-3); v0 = v;
      const want = Math.max(-1, Math.min(1, turn * Math.abs(v) / 14)) * 0.14; lr += (want - lr) * Math.min(1, dt * 6);
      if (Math.random() < dt * (0.5 + 4 * sp)) vr += (Math.random() - 0.3) * 0.5 * sp; vr += (-kr * 170 - vr * 9) * dt; kr += vr * dt;
      g.position.y = y0 + kr * 0.05 + 0.004 * Math.sin(t * 5.1); g.rotation.z = lr + Math.sin(t * 1.7) * 0.01 * sp; g.rotation.x = Math.max(-0.06, Math.min(0.06, -acc * 0.006)) + kr * 0.15;
    };
  }
  const d = seatedMesh(SEATED.drive[seed % 2], 'drive', sfx); if (d) put(d, S.driver);
  // passengers: traffic carries about 60 % of the seats; the player's own jeepney 3 (front seat + one on each bench) until a fare boards (rides.js hides 'crew_ambient' then)
  const amb = new T.Group(); amb.name = 'crew_ambient'; const keep = ambient ? null : [0, 1, 4];
  S.ambient.forEach((s, i) => {
    if (keep ? !keep.includes(i) : ((seed * 7 + i * 5) % 10) >= 6) return;
    const m = seatedMesh(SEATED.sit[(seed + i * 3) % SEATED.sit.length], 'sit', sfx); if (!m) return;
    const g = new T.Group(); g.position.set(...s.p); m.rotation.y = s.ry; g.add(m); amb.add(g);
  });
  grp.add(amb);
  return null;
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
  { base: 0x0f8a4b, a: 0xffd60a, b: 0xffffff, style: 'wave', name: 'DAGITAB', toda: 'GUADALUPE TODA', seed: 13 },
  { base: 0xd61f26, a: 0xffffff, b: 0x101014, style: 'sunburst', name: 'BUNSO', toda: 'PATEROS TODA', seed: 14 },
  { base: 0xff4fd8, a: 0x2fb7ff, b: 0x6a1fb5, style: 'stripes', name: 'ALAB', toda: 'UPTOWN TODA', seed: 15 },
  { base: 0xdfe5ea, a: 0x1746c9, b: 0xff7a1a, style: 'panels', name: 'MANG DOMENG', toda: 'MARKET TODA', seed: 16 },
  { base: 0x6a1fb5, a: 0xffd60a, b: 0x2fb7ff, style: 'flames', name: 'DIWATA', toda: 'FORT TODA', seed: 17 },
  { base: 0xff7a1a, a: 0x1746c9, b: 0xffffff, style: 'checker', name: 'TISOY', toda: 'KALAYAAN TODA', seed: 18 },
  { base: 0x19c2d8, a: 0xff4fd8, b: 0xffd60a, style: 'wave', name: 'ANGEL', toda: 'TAGUIG TODA', seed: 19 },
  { base: 0x101014, a: 0xffd60a, b: 0xd61f26, style: 'chevron', name: 'BATANG BGC', toda: 'BGC TODA', seed: 20 },
  { base: 0x7fd62a, a: 0xd61f26, b: 0xffffff, style: 'sunburst', name: 'INDAY', toda: 'MARKET TODA', seed: 21 },
  { base: 0xd61f26, a: 0xffd60a, b: 0x0f8a4b, style: 'stripes', name: 'KABAYAN', toda: 'UPTOWN TODA', seed: 22 },
];

