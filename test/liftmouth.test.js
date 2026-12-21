/* liftmouth.test.js - an inclined lift's bore ends at the wall it comes
 * through, and the floor is whole where the car comes down to it.
 *
 *     node test/liftmouth.test.js
 *
 * Astra, 2026-12-21: "Cylinder stations have weird elevators which are all
 * broken completely, and elevator shafts still protrude past the wall they
 * carry a ship through, and the recessed space for the elevator platform
 * to fit inside of so it is flush with the floor."
 *
 * Measured on cylinder-m before the fix: arms B and C come through the
 * hall's side wall 230 m up and their tubes ran on down through ~340 m of
 * the hall's air to a mouth 60 m over its floor, where a landing on
 * columns stood; the recess refused them, because the hall floor has a
 * 167 x 109 m opening (310 m deep) exactly where each car comes down to it.
 * The spine, cradle and skimmer bores stood 20-85 m proud of their walls.
 *
 *   1. Render boreMouth takes the free-standing part of each bore away -
 *      roof, walls and floor - back to the wall's face. Held here: over
 *      the old free part there is nothing round the car's line inside the
 *      bore's own section and the thickness of its wall; just inside the wall
 *      the bore is still there; the car runs on a track bed from the wall
 *      down to its recess; the foot door hangs at the new mouth.
 *   2. Render floorOpening plates the art's opening where the car comes
 *      down (the cylinders' arms B and C). Held here: every point of the
 *      opening has floor or the pit under it, and the car's deck at its
 *      new foot is flush with the hall floor.
 *   3. Same library, same cut: built twice, it comes out the same.
 */
'use strict';
['vec3', 'rng', 'slipspace', 'kepler', 'mining', 'economy', 'generate', 'galaxy', 'sim', 'combat', 'hulls']
  .forEach(function (m) { require('../src/' + m + '.js'); });
try { require('../src/ports.js'); } catch (e) {}
require('../src/render.js');
const R = globalThis.Render;
const M = 1320;                 // metres per model unit at the nominal 1.32 km port

let pass = 0, fail = 0;
function check(msg, c, extra) {
  if (c) { pass++; console.log('  ok   ' + msg + (extra ? '   ' + extra : '')); }
  else { fail++; console.log('  FAIL ' + msg + (extra ? '   ' + extra : '')); }
}
function rayHit(o, d, a, b, c) {
  const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], e2 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  const p = [d[1] * e2[2] - d[2] * e2[1], d[2] * e2[0] - d[0] * e2[2], d[0] * e2[1] - d[1] * e2[0]];
  const det = e1[0] * p[0] + e1[1] * p[1] + e1[2] * p[2];
  if (Math.abs(det) < 1e-14) return -1;
  const inv = 1 / det, t0 = [o[0] - a[0], o[1] - a[1], o[2] - a[2]];
  const u = (t0[0] * p[0] + t0[1] * p[1] + t0[2] * p[2]) * inv;
  if (u < 0 || u > 1) return -1;
  const q = [t0[1] * e1[2] - t0[2] * e1[1], t0[2] * e1[0] - t0[0] * e1[2], t0[0] * e1[1] - t0[1] * e1[0]];
  const v = (d[0] * q[0] + d[1] * q[1] + d[2] * q[2]) * inv;
  if (v < 0 || u + v > 1) return -1;
  const t = (e2[0] * q[0] + e2[1] * q[1] + e2[2] * q[2]) * inv;
  return t > 1e-7 ? t : -1;
}
/* The faces near a point, once per car: a cast over the whole shell for
 * every sample would be minutes. */
function nearFaces(sh, cx, cy, rad) {
  const out = [];
  for (const f of sh.f) for (let j = 1; j + 1 < f.length; j++) {
    const a = sh.v[f[0]], b = sh.v[f[j]], c = sh.v[f[j + 1]];
    if (!a || !b || !c) continue;
    if (Math.min(a[0], b[0], c[0]) > cx + rad || Math.max(a[0], b[0], c[0]) < cx - rad) continue;
    if (Math.min(a[1], b[1], c[1]) > cy + rad || Math.max(a[1], b[1], c[1]) < cy - rad) continue;
    out.push([a, b, c]);
  }
  return out;
}
function cast(T, o, d) {
  let best = Infinity;
  for (const t of T) { const h = rayHit(o, d, t[0], t[1], t[2]); if (h > 0 && h < best) best = h; }
  return best;
}
function frame(mv) {
  const L = mv.level, ux = L.uphill[0], uy = L.uphill[1];
  return {
    P: function (a, c, z) { return [mv.mid[0] + ux * a - uy * c, mv.mid[1] + uy * a + ux * c, z]; },
    incline: function (a) { return L.floorMid + L.tan * a; }
  };
}

const IDS = ['cylinder-m', 'cylinder-s', 'spine-m', 'cradle-m', 'skimmer-navy-m'].filter(function (id) {
  return R.portIds().indexOf(id) >= 0;
});

/* ---- 1. THE BORE STOPS AT ITS WALL ------------------------------------- */
console.log('--- the bore stops at the wall it comes through ---');
let mouthed = 0, standing = [], noBore = [], noBed = [], doorOff = [];
const fams = {};
IDS.forEach(function (id) {
  const lib = R.libPort(id);
  (lib.movers || []).forEach(function (mv) {
    if (typeof mv.mouthA !== 'number') return;
    const rep = (lib.recesses || []).filter(function (r) { return r.node === mv.node; })[0];
    if (!rep || !rep.built || !rep.mouth) return;
    mouthed++;
    fams[id.replace(/-(navy|syn)?-?[sml]$/, '').replace(/-$/, '') + ' ' + mv.node] = 1;
    const F = frame(mv), L = mv.level, tag = id + ' ' + mv.node, free = rep.mouth.free;
    const mid = F.P(mv.mouthA - free / 2, 0, 0);
    const T = nearFaces(lib.shell, mid[0], mid[1], free + 0.15);
    /* The bore just inside its wall: its roof over the incline. */
    const aIn = mv.mouthA + 0.012, roofIn = cast(T, F.P(aIn, 0, F.incline(aIn) + 0.004), [0, 0, 1]) + 0.004;
    const ux = L.uphill[0], uy = L.uphill[1], px = -uy, py = ux;
    const zIn = F.incline(aIn) + roofIn / 2;
    const wallIn = Math.max(cast(T, F.P(aIn, 0, zIn), [-px, -py, 0]), cast(T, F.P(aIn, 0, zIn), [px, py, 0]));
    if (!(roofIn < 0.3) || !(wallIn < L.hw * 3)) noBore.push(tag + ' roof ' + (roofIn * M).toFixed(0) + ' m, wall ' + (wallIn * M).toFixed(0) + ' m');
    /* Over the old free part: nothing round the line inside the bore's
     * own section and its wall's thickness (0.008, boreMouth's MOUTH_WALL).
     * Further out is the room's: the spine's down hoist and the Navy
     * skimmer's come out into vestibules only 104-108 m across. */
    for (let q = 1; q <= 5; q++) {
      const a = mv.mouthA - free * q / 6, z = F.incline(a);
      const up = cast(T, F.P(a, 0, z + 0.004), [0, 0, 1]);
      const lt = cast(T, F.P(a, 0, z + roofIn / 2), [-px, -py, 0]), rt = cast(T, F.P(a, 0, z + roofIn / 2), [px, py, 0]);
      if (up < roofIn + 0.008 || lt < wallIn + 0.008 || rt < wallIn + 0.008) {
        standing.push(tag + ' ' + ((mv.mouthA - a) * M).toFixed(0) + ' m out: roof ' + (up * M).toFixed(0) +
                      ', walls ' + (lt * M).toFixed(0) + '/' + (rt * M).toFixed(0) + ' m');
        break;
      }
      /* And the car rides a bed there, not the air. */
      const dn = cast(T, F.P(a, 0, z + 0.002), [0, 0, -1]);
      if (!(dn < 0.004)) { noBed.push(tag + ' ' + ((mv.mouthA - a) * M).toFixed(0) + ' m out'); break; }
    }
    const g = (mv.gates || []).filter(function (x) { return x.end === 'foot'; })[0];
    if (g && !(g.a >= mv.mouthA - 1e-9 && g.a <= mv.mouthA + 0.08)) doorOff.push(tag + ' ' + ((g.a - mv.mouthA) * M).toFixed(0) + ' m');
  });
});
check('there are bores cut back to their wall', mouthed > 0, mouthed + '');
check('the cylinders\' arms B and C, the spine and the cradle are among them',
      ['cylinder armBoreBCar', 'cylinder armBoreCCar', 'spine spineHoistDCar', 'cradle hoistCar'].every(function (k) { return fams[k]; }),
      Object.keys(fams).join(', '));
check('just inside the wall the bore is still there', noBore.length === 0, noBore.join(', '));
check('past the wall nothing of it stands round the car\'s line', standing.length === 0, standing.join('; '));
check('and the car rides a track bed there', noBed.length === 0, noBed.join(', '));
check('the foot door hangs at the new mouth', doorOff.length === 0, doorOff.join(', '));

/* ---- 2. THE FLOOR IS WHOLE WHERE THE CAR COMES DOWN --------------------- */
console.log('--- the floor is whole where the car comes down, and its foot is flush ---');
let plated = 0, holes = [], notFlush = [], cyl = {};
IDS.forEach(function (id) {
  const lib = R.libPort(id);
  (lib.recesses || []).forEach(function (rep) {
    if (/^cylinder/.test(id) && /armBore[BC]/.test(rep.node)) cyl[id + ' ' + rep.node] = rep.built;
    const mv = (lib.movers || []).filter(function (m) { return m.node === rep.node; })[0];
    if (rep.built && mv && mv.foot) {
      const deck = mv.level.top + mv.axis[2] * mv.foot.s;
      if (Math.abs(deck - mv.foot.floor) > 0.0003) notFlush.push(id + ' ' + rep.node + ' ' + ((deck - mv.foot.floor) * M).toFixed(2) + ' m');
    }
    const op = rep.opening;
    if (!rep.built || !op || !op.closed) return;
    plated++;
    const b = op.box, fz = op.floor;
    const T = nearFaces(lib.shell, (b[0] + b[2]) / 2, (b[1] + b[3]) / 2, Math.max(b[2] - b[0], b[3] - b[1]));
    let flush = 0, n = 0;
    for (let i = 0; i <= 8; i++) for (let j = 0; j <= 8; j++) {
      const x = b[0] + (b[2] - b[0]) * (0.03 + 0.94 * i / 8), y = b[1] + (b[3] - b[1]) * (0.03 + 0.94 * j / 8);
      const dn = cast(T, [x, y, fz + 0.002], [0, 0, -1]);
      n++;
      if (Math.abs(dn - 0.002) < 0.0015) flush++;
      /* Not floor: the pit (its bed, a car's depth down) - never the
       * 300 m drop the opening was. */
      else if (!(dn < 0.06)) { holes.push(id + ' ' + rep.node + ' at (' + x.toFixed(3) + ', ' + y.toFixed(3) + '): ' + (dn * M).toFixed(0) + ' m down'); i = 9; break; }
    }
    if (flush < n * 0.5) holes.push(id + ' ' + rep.node + ': only ' + flush + ' of ' + n + ' points are floor');
  });
});
check('the cylinders\' arms B and C are sunk into the hall floor', Object.keys(cyl).length > 0 && Object.keys(cyl).every(function (k) { return cyl[k]; }),
      JSON.stringify(cyl));
check('the openings they come down over are plated', plated > 0, plated + '');
check('every point of an opening has the floor or the pit under it', holes.length === 0, holes.join('; '));
check('at its foot every sunk car\'s deck is flush with the floor', notFlush.length === 0, notFlush.join(', '));

/* ---- 3. THE SAME LIBRARY, THE SAME CUT ---------------------------------- */
console.log('--- the same model is cut the same way ---');
const snap = function () {
  const lib = R.libPort('cylinder-m');
  return JSON.stringify({ rec: lib.recesses, mv: lib.movers.map(function (m) { return [m.node, m.mouthA, m.range, m.foot]; }),
                          v: lib.shell.v.length, f: lib.shell.f.length, z: lib.shell.v.slice(-50) });
};
const s1 = snap();
R.reloadPorts();
check('built again from the same library, the cut comes out the same', s1 === snap(), 'cylinder-m');

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
