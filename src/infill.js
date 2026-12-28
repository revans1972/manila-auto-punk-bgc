// Infill (card t_2c5b4ea3): where the real footprints leave a gap beside a slice street, kit-sized infill buildings
// (2-5 floors) are added with their street face on a line `gap` metres behind the kerb, on BOTH sides. The real
// footprints stay: an infill building is only placed where nothing real stands in its way. Numbers: SETTINGS.infill.
import { D, roadWidth, footprintClearance, bboxOf, insidePoly } from './world.js';
import { inSlice } from './streetkit.js';
import { SETTINGS } from './settings.js';

const IF = SETTINGS.infill, KS = SETTINGS.kit;
export const infillStats = { added: 0, skipped: 0 };

function rng32(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

function free(poly) {   // nothing real stands inside the rectangle, and it clears every street
  if (footprintClearance(poly) < 0) return false;
  const bb = bboxOf(poly);
  for (const b of D.B) {
    const o = b.bb; if (bb[0] > o[2] || bb[2] < o[0] || bb[1] > o[3] || bb[3] < o[1]) continue;
    for (const q of b.p) if (insidePoly(q[0], q[1], poly)) return false;
    for (let i = 0; i < 6; i++) for (let j = 0; j < 6; j++) {
      const x = bb[0] + (bb[2] - bb[0]) * (i + 0.5) / 6, y = bb[1] + (bb[3] - bb[1]) * (j + 0.5) / 6;
      if (insidePoly(x, y, poly) && insidePoly(x, y, b.p)) return false;
    }
    // edge crossings (a thin real building across the rectangle)
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i], c = poly[(i + 1) % poly.length], L = Math.hypot(c[0] - a[0], c[1] - a[1]), k = Math.ceil(L / 1.5);
      for (let j = 0; j <= k; j++) if (insidePoly(a[0] + (c[0] - a[0]) * j / k, a[1] + (c[1] - a[1]) * j / k, b.p)) return false;
    }
  }
  return true;
}

export function addInfill() {
  let id = 9000001; const rng = rng32(0x1F11), out = [];
  for (const r of D.R) {
    if (!IF.roads.includes(r.n)) continue;
    const hw = roadWidth(r) / 2;
    for (let s = 0; s < r.p.length - 1; s++) {
      const A = r.p[s], B = r.p[s + 1], len = Math.hypot(B[0] - A[0], B[1] - A[1]); if (len < 12) continue;
      const ux = (B[0] - A[0]) / len, uy = (B[1] - A[1]) / len;
      for (const side of [1, -1]) {
        const nx = -uy * side, ny = ux * side;        // normal pointing to this side
        let t = 0;
        while (t < len - 6) {
          const wd = Math.min(IF.widths[Math.floor(rng() * IF.widths.length)], Math.floor((len - t) / KS.bayWidth) * KS.bayWidth);
          if (wd < KS.bayWidth * 2) break;
          const mx = A[0] + ux * (t + wd / 2) + nx * (hw + IF.gap), my = A[1] + uy * (t + wd / 2) + ny * (hw + IF.gap);
          let placed = false;
          if (inSlice(mx, my)) for (const dep of IF.depths) {
            const f0 = hw + IF.gap, f1 = f0 + dep;
            const P = (tt, off) => [A[0] + ux * tt + nx * off, A[1] + uy * tt + ny * off];
            const poly = side > 0 ? [P(t, f0), P(t + wd, f0), P(t + wd, f1), P(t, f1)] : [P(t + wd, f0), P(t, f0), P(t, f1), P(t + wd, f1)];
            if (!free(poly)) continue;
            const floors = IF.floorsMin + Math.floor(rng() * (IF.floorsMax - IF.floorsMin + 1));
            out.push({ id: id++, p: poly, h: KS.groundHeight + floors * KS.floorHeight, est: false, t: 'commercial', l: floors, bb: bboxOf(poly), infill: true });
            placed = true; break;
          }
          placed ? infillStats.added++ : infillStats.skipped++;
          t += wd;
        }
      }
    }
  }
  for (const b of out) D.B.push(b);
  console.log(`[infill] ${infillStats.added} infill buildings added, ${infillStats.skipped} gaps left (real footprint or street in the way)`);
}
