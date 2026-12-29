// The tow truck (card nav2, Rod 29 Dec 14:05): our own simple wrecker, made-up company "HATAK EXPRESS" ("hatak" = to tow, Tagalog).
// MATERIALS: orange enamel paint over sheet steel (cab + bed), dark galvanised chassis and boom, black rubber tyres on steel hubs, tinted glass,
// hazard-banded rear bumper. LIGHT: scene lights + the day cycle's tint (registerTint); the roof light bar is self-lit amber and flashes.
// CAMERA: judged from the chase camera 9-12 m back, 3-4 m up, 844x390 landscape. Front = -z, ground y = 0, built at world scale (about 6.7 x 2.3 x 2.9 m).
// Draw calls: the body (merged, vertex colours), the light bar, the two name boards (one material), the cable (one thin cylinder, shared by tow.js).
import * as T from '../vendor/three.module.min.js';
import { paint, mergeColoured, rbox } from './props-models.js';
import { registerTint } from './daycycle.js';

export const TRUCK = { length: 6.7, width: 2.3, height: 2.9, boomTip: new T.Vector3(0, 3.0, 2.2) };

export function makeTowTruck() {
  const P = [], add = (g, hex, shade) => { P.push(paint(g, hex, shade)); };
  const box = (w, h, d, x, y, z, hex, bv = 0.05, shade) => add(rbox(w, h, d, Math.min(bv, w / 2.4, h / 2.4, d / 2.4), Math.min(0.12, bv * 2)).translate(x, y, z), hex, shade);
  const ORANGE = 0xf0841a, WHITE = 0xf4efe6, DARK = 0x2b2f36, STEEL = 0x6b7480, GLASS = 0x1c2a36, HAZ = 0xf2c10a, BLACK = 0x121214;
  const grime = y => 0.72 + 0.28 * Math.min(1, Math.max(0, (y - 0.3) / 1.4));
  // chassis, fuel tank, bed
  box(1.9, 0.32, 6.0, 0, 0.78, 0.1, DARK);
  box(0.55, 0.4, 1.3, 0.95, 0.55, 0.8, STEEL);
  box(2.3, 0.22, 3.7, 0, 1.12, 1.35, STEEL);
  for (const s of [-1, 1]) { box(0.1, 0.22, 3.7, s * 1.12, 1.3, 1.35, ORANGE, 0.03, grime); box(0.12, 0.08, 3.7, s * 1.14, 1.44, 1.35, WHITE, 0.03); }   // low flatbed rails: the bed is open, the boom stands up out of it
  box(2.3, 0.5, 0.1, 0, 1.45, -0.5, ORANGE, 0.03, grime);            // headboard behind the cab
  // cab: cab-over, rounded, glass all round
  box(2.25, 1.55, 2.1, 0, 1.75, -2.1, ORANGE, 0.1, grime);
  box(2.0, 0.7, 0.06, 0, 2.2, -3.17, GLASS, 0.02);                    // windscreen
  for (const s of [-1, 1]) box(0.06, 0.62, 1.4, s * 1.13, 2.22, -2.0, GLASS, 0.02);   // door glass
  box(2.3, 0.18, 2.2, 0, 2.58, -2.1, WHITE, 0.07);                    // roof cap
  box(1.9, 0.4, 0.08, 0, 1.2, -3.16, DARK, 0.03);                     // grille
  for (const s of [-1, 1]) { box(0.3, 0.18, 0.08, s * 0.8, 1.55, -3.17, 0xfff1cf, 0.03); box(0.22, 0.12, 0.08, s * 1.0, 1.0, -3.17, HAZ, 0.03); }   // headlamps, indicators
  box(2.2, 0.3, 0.3, 0, 0.62, -3.3, DARK, 0.06);                      // front bumper
  box(2.3, 0.3, 0.3, 0, 0.62, 3.35, HAZ, 0.06);                       // rear bumper, hazard yellow ...
  for (let i = 0; i < 6; i++) box(0.22, 0.31, 0.31, -0.95 + i * 0.38, 0.62, 3.36, BLACK, 0.02);   // ... with black bands
  for (const s of [-1, 1]) box(0.14, 0.14, 0.1, s * 0.9, 0.95, 3.4, 0xff3a2a, 0.02);   // tail lamps
  // boom: an A-frame mast on the bed with a winch and a hook block (the cable is a separate mesh)
  for (const s of [-1, 1]) {   // two yellow-and-black banded boom arms leaning back over the tail
    for (let k = 0; k < 6; k++) { const g = rbox(0.2, 0.2, 0.46, 0.03, 0.05); g.rotateX(-0.62); g.translate(s * 0.55, 1.35 + k * 0.28 * 0.81 + 0.1, 0.4 + k * 0.28 * 0.59 * 1.0 + 0.3); add(g, k % 2 ? BLACK : HAZ); }
  }
  box(0.12, 1.0, 0.12, -0.55, 1.75, -0.2, STEEL, 0.03); box(0.12, 1.0, 0.12, 0.55, 1.75, -0.2, STEEL, 0.03);   // the mast's front legs
  box(1.3, 0.2, 0.2, 0, 3.0, 2.2, HAZ, 0.04);                          // cross-head carrying the sheave
  add(new T.CylinderGeometry(0.22, 0.22, 0.9, 12).rotateZ(Math.PI / 2).translate(0, 1.6, 0.5), HAZ);   // winch drum
  box(0.9, 0.34, 0.3, 0, 1.45, 0.3, DARK, 0.05);                      // winch drum housing
  box(0.34, 0.22, 0.22, 0, 1.1, 3.55, DARK, 0.04); box(0.12, 0.3, 0.12, 0, 0.9, 3.58, STEEL, 0.03);   // hook block and hook
  // wheels: three axles, black rubber over steel hubs
  const wheel = (x, z) => {
    const r = 0.46, w = 0.32;
    add(new T.CylinderGeometry(r, r, w, 14).rotateZ(Math.PI / 2).translate(x, r, z), BLACK);
    add(new T.CylinderGeometry(r * 0.55, r * 0.55, w + 0.04, 10).rotateZ(Math.PI / 2).translate(x + Math.sign(x) * 0.02, r, z), STEEL);
  };
  for (const s of [-1, 1]) { wheel(s * 1.0, -2.2); wheel(s * 1.0, 0.9); wheel(s * 1.0, 2.1); }
  const body = new T.Mesh(mergeColoured(P), new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.25, side: T.DoubleSide }));
  registerTint(body.material, 0xffffff); body.name = 'tow-body';
  // light bar: flashing amber, self-lit
  const barG = []; for (const x of [-0.7, -0.23, 0.23, 0.7]) barG.push(paint(new T.BoxGeometry(0.4, 0.2, 0.26).translate(x, 2.82, -2.1), 0xffffff));
  const barMat = new T.MeshBasicMaterial({ vertexColors: true, color: 0xffaa22, toneMapped: false, fog: false }), bar = new T.Mesh(mergeColoured(barG), barMat); bar.name = 'tow-bar';
  // name board on both flanks of the bed
  const c = document.createElement('canvas'); c.width = 512; c.height = 128; const g = c.getContext('2d');
  const NAME = 'HATAK EXPRESS', TAG = 'TOWING 24 HRS';   // a company name painted on the truck (a brand, like the garage signs), not interface text
  g.fillStyle = '#f4efe6'; g.fillRect(0, 0, 512, 128); g.fillStyle = '#1b1c20'; g.font = '900 64px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(NAME, 256, 52);
  g.fillStyle = '#e8590c'; g.font = '800 30px sans-serif'; g.fillText(TAG, 256, 102);
  const tx = new T.CanvasTexture(c); tx.colorSpace = T.SRGBColorSpace; tx.anisotropy = 4;
  const sm = new T.MeshStandardMaterial({ map: tx, roughness: 0.6, metalness: 0.1 }); registerTint(sm, 0xffffff);
  const sg = new T.PlaneGeometry(3.3, 0.5); const names = new T.Group();
  for (const s of [-1, 1]) { const m = new T.Mesh(sg, sm); m.position.set(s * 1.165, 1.45, 1.35); m.rotation.y = s * Math.PI / 2; names.add(m); }
  const grp = new T.Group(); grp.add(body, bar, names); grp.userData = { bar, barMat, length: TRUCK.length, width: TRUCK.width, name: 'HATAK EXPRESS' };
  grp.traverse(o => { o.userData.noReflect = true; });
  return grp;
}

/** the winch cable: a unit cylinder along +y, scaled and aimed between two world points by userData.aim(p, q) */
export function makeCable() {
  const g = new T.CylinderGeometry(0.03, 0.03, 1, 5); g.translate(0, 0.5, 0);
  const m = new T.Mesh(g, new T.MeshBasicMaterial({ color: 0x15161a })); m.visible = false; m.frustumCulled = false; m.userData.noShadow = true; m.userData.noReflect = true;
  const a = new T.Vector3(), b = new T.Vector3(), up = new T.Vector3(0, 1, 0);
  m.userData.aim = (p, q) => { a.copy(p); b.copy(q).sub(a); const L = b.length() || 0.01; m.position.copy(a); m.quaternion.setFromUnitVectors(up, b.divideScalar(L)); m.scale.set(1, L, 1); m.visible = true; };
  return m;
}

/** a loose tyre that rolled off (the breakdown gag) */
export function makeTyre() {
  const m = new T.Mesh(new T.TorusGeometry(0.34, 0.14, 6, 14), new T.MeshStandardMaterial({ color: 0x121214, roughness: 0.9 })); m.userData.noReflect = true; return m;
}
