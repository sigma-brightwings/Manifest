/* stationlift.test.js — the station lifts, the bay doors and the tank farms
 * Astra saw in one screenshot at Threshold Dock (2026-12-12).
 *
 *     node test/stationlift.test.js
 *
 * Claude outputs/station-lift-rotated.png, a Tallyman in Mirven:
 *   1. "the elevator pads are rotated ninety degrees from where they should
 *      be": on the lift up out of the hangar the ship went through the
 *      shaft wall. Her heading over the transfer was a blend of two bays'
 *      facings and ignored the shaft (Sim.rideAlong), and the level pad was
 *      the tilted car's foreshortened footprint, shorter along the shaft
 *      than across it (Render levelPad, THE PAD IS AS LONG AS THE HOLE).
 *      Held here: on every model with a ridden lift, for a small, a medium
 *      and a large hull, the hull's footprint stays between the shaft's side
 *      walls for the whole time she is on the car, and the pad is at least
 *      as long along the shaft as the car itself.
 *   2. The bay doors left open slots at their edges. Held here: with every
 *      leaf shut, a cast along the berth's normal through any point of any
 *      opening meets a leaf or the frame (Render sealLeaves).
 *   3. The tank farm's cylinders were bare tubes. Held here: they carry
 *      more geometry than a bare tube, the same for the same seed, and the
 *      outwork stream they are drawn from is left exactly where it was, so
 *      no station's layout moves.
 *
 * The lift sweep reads the rails without the transfer router (Render.
 * clearRoute is set aside while it runs): the ride itself is never routed
 * (Sim.transferJob keeps a ride a ride), and the router's grid searches are
 * minutes across the library for corners this test does not look at.
 */
'use strict';
['vec3', 'rng', 'slipspace', 'kepler', 'mining', 'economy', 'generate', 'galaxy', 'sim', 'combat', 'hulls']
  .forEach(function (m) { require('../src/' + m + '.js'); });
try { require('../src/ports.js'); } catch (e) {}
require('../src/render.js');
const R = globalThis.Render, Gen = globalThis.Gen, Sim = globalThis.Sim, RNG = globalThis.RNG;

let pass = 0, fail = 0;
function check(c, msg, extra) {
  if (c) { pass++; console.log('  ok   ' + msg + (extra ? '   ' + extra : '')); }
  else { fail++; console.log('  FAIL ' + msg + (extra ? '   ' + extra : '')); }
}
function dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }

const HELD = R.PORT_HELD_BACK || {};
const ORBITAL = Object.keys(globalThis.PortLib || {}).filter(function (id) {
  const e = globalThis.PortLib[id];
  return e && e.kind === 'orbital' && e.anchors && e.anchors.berths && e.anchors.berths.length &&
         !HELD[id] && !e.entrances && !/-site-[sml]$/.test(id);
});
/* One per family, as interiors.test sweeps: the liveries share the plain
 * shell, except the Syndicate skimmer, whose hoist is its own. */
const PLAIN = ORBITAL.filter(function (id) { return !/-(navy|syn)-/.test(id) || /^skimmer-syn-/.test(id); });

/* ---- 1. ON THE CAR, INSIDE THE SHAFT ------------------------------------ */
console.log('--- on the lift, between the shaft walls ---');
const sys = Gen.generateSystem('cut-sweep');
const st = sys.ports.filter(function (p) { return !p.surface && p.docking; })[0];
const role = R.portRole(st);
/* A small hull, the Tallyman she was flying, and a large one. */
const HULLS = [['S', 'talon'], ['M', 'trader'], ['L', 'longhaul']];
const dims = {};
HULLS.forEach(function (h) {
  const Lkm = R.hullLength(h[1]), sp = R.hullSpan(h[1]);
  dims[h[1]] = { L: Lkm, W: sp.w / sp.l * Lkm };
});
/* Two station sizes: Threshold Dock's own (1.32 km), and a small station's
 * (0.75 km), where a shaft is narrowest in metres. */
const RADII = [1.32, 0.75];
const savedRoute = R.clearRoute;
R.clearRoute = null;
let rides = 0, samples = 0, models = {};
const bad = [], shortPads = [];
try {
  PLAIN.forEach(function (id) {
    R.assignPort(role, id);
    const lp = R.libPort(id);
    if (!lp || !lp.movers) return;
    (lp.movers || []).forEach(function (mv) {
      if (!mv.level) return;
      /* The pad along the shaft reaches downhill past the car's own
       * foreshortened footprint, toward the bore's roof (levelPad, THE PAD
       * IS AS LONG AS THE HOLE): the plank no longer lies crosswise. */
      if (!(mv.level.hlDn > mv.level.hl * 1.05)) shortPads.push(id + ' ' + mv.node);
    });
    RADII.forEach(function (rad) {
      st.radius = rad;
      const nb = Math.max(1, Gen.bayGeometry(st).berths);
      for (let b = 0; b < nb; b++) {
        if (!Gen.berthRoute(st, b)) continue;
        const path = Sim.arrivalPath(st, b);
        if (!path || !path.rideMover) continue;
        const mv = lp.movers.filter(function (m) { return m.node === path.rideMover; })[0];
        if (!mv) continue;
        const ph = Sim.routePhases(path, rad);
        if (!ph) continue;
        rides++;
        models[id] = 1;
        const ax = mv.axis, hl = Math.hypot(ax[0], ax[1]);
        /* The shaft's walls either side of the car's line: the car's own
         * half-width across its run (the level pad's, which is the car's
         * footprint), or for a plumb car the half of its box it is narrowest. */
        const run = hl > 1e-6 ? [ax[0] / hl, ax[1] / hl, 0] : null;
        const across = run ? [-run[1], run[0], 0] : null;
        const half = mv.level ? mv.level.hw : Math.min(mv.max[0] - mv.min[0], mv.max[1] - mv.min[1]) / 2;
        const basis = Sim.portBasis(st, sys, 0);
        /* The whole time on the car, at a fine step. */
        const onCar = [];
        let t0 = -1;
        for (let el = 0; el < 2000; el += 0.25) {
          const p = Sim.arrivalPose(st, sys, 0, b, el);
          if (!p) break;
          const on = p.ride === 'board' || p.ride === 'ride' || p.ride === 'alight';
          if (on) { if (t0 < 0) t0 = el; onCar.push(p); }
          else if (t0 >= 0) break;
        }
        HULLS.forEach(function (h) {
          const D = dims[h[1]];
          let worst = 0;
          onCar.forEach(function (p) {
            samples++;
            const d = { x: p.pos.x - basis.entrance.pos.x, y: p.pos.y - basis.entrance.pos.y, z: p.pos.z - basis.entrance.pos.z };
            const c = [(d.x * basis.east.x + d.y * basis.east.y + d.z * basis.east.z) / rad,
                       (d.x * basis.north.x + d.y * basis.north.y + d.z * basis.north.z) / rad];
            const f = [p.fwd.x * basis.east.x + p.fwd.y * basis.east.y + p.fwd.z * basis.east.z,
                       p.fwd.x * basis.north.x + p.fwd.y * basis.north.y + p.fwd.z * basis.north.z];
            const fl = Math.hypot(f[0], f[1]) || 1;
            const fw = [f[0] / fl, f[1] / fl], rt = [fw[1], -fw[0]];
            let ext, off;
            if (across) {
              /* Her centre off the car's line, plus her footprint's reach across it. */
              off = Math.abs((c[0] - mv.mid[0]) * across[0] + (c[1] - mv.mid[1]) * across[1]);
              ext = (D.L / 2 * Math.abs(fw[0] * across[0] + fw[1] * across[1]) +
                     D.W / 2 * Math.abs(rt[0] * across[0] + rt[1] * across[1])) / rad;
            } else {
              off = 0;
              ext = Math.max(D.L / 2 * Math.abs(fw[0]) + D.W / 2 * Math.abs(rt[0]),
                             D.L / 2 * Math.abs(fw[1]) + D.W / 2 * Math.abs(rt[1])) / rad;
            }
            const over = off + ext - half;
            if (over > worst) worst = over;
          });
          if (worst > 1e-9) bad.push(id + '@' + rad + 'km b' + b + ' ' + h[0] + ' ' + h[1] + ' ' + (worst * rad * 1000).toFixed(1) + ' m through');
        });
      }
    });
  });
} finally {
  R.clearRoute = savedRoute;
}
check(rides > 0, 'there are ridden lifts to sweep', rides + ' rides on ' + Object.keys(models).join(', '));
check(!bad.length, 'S, M and L hulls stay between the shaft walls the whole time on the car',
      samples + ' samples' + (bad.length ? ': ' + bad.length + ' through, e.g. ' + bad.slice(0, 6).join('; ') : ''));
check(!shortPads.length, 'every level pad runs along its shaft further than the tilted car\'s footprint', shortPads.join(', '));

/* The hull lies along the run on the car, not merely inside it: her nose
 * within a few degrees of the shaft's level line (either end). */
(function () {
  R.clearRoute = null;
  let worstDeg = 0, n = 0;
  try {
    ['spine-m', 'skimmer-m', 'cylinder-m', 'cradle-m'].forEach(function (id) {
      if (!globalThis.PortLib[id]) return;
      R.assignPort(role, id);
      st.radius = 1.32;
      const lp = R.libPort(id), basis = Sim.portBasis(st, sys, 0);
      const nb = Math.max(1, Gen.bayGeometry(st).berths);
      for (let b = 0; b < nb; b++) {
        if (!Gen.berthRoute(st, b)) continue;
        const path = Sim.arrivalPath(st, b);
        if (!path || !path.rideMover) continue;
        const mv = lp.movers.filter(function (m) { return m.node === path.rideMover; })[0];
        const hl = Math.hypot(mv.axis[0], mv.axis[1]);
        if (!(hl > 1e-6)) continue;
        for (let el = 0; el < 2000; el += 0.5) {
          const p = Sim.arrivalPose(st, sys, 0, b, el);
          if (!p) break;
          if (p.ride !== 'ride') continue;
          const f = [p.fwd.x * basis.east.x + p.fwd.y * basis.east.y + p.fwd.z * basis.east.z,
                     p.fwd.x * basis.north.x + p.fwd.y * basis.north.y + p.fwd.z * basis.north.z];
          const c = Math.abs(f[0] * mv.axis[0] + f[1] * mv.axis[1]) / (Math.hypot(f[0], f[1]) * hl);
          worstDeg = Math.max(worstDeg, Math.acos(Math.min(1, c)) * 180 / Math.PI);
          n++;
        }
      }
    });
  } finally { R.clearRoute = savedRoute; }
  check(n > 0 && worstDeg < 3, 'riding, her nose lies along the shaft', n + ' samples, worst ' + worstDeg.toFixed(1) + ' deg off');
})();

/* ---- 2. SHUT DOORS SEAL -------------------------------------------------- */
console.log('--- the bay doors, shut, leave no gap ---');
function rayTri(o, d, a, b, c) {
  const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], e2 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  const p = [d[1] * e2[2] - d[2] * e2[1], d[2] * e2[0] - d[0] * e2[2], d[0] * e2[1] - d[1] * e2[0]];
  const det = dot(e1, p);
  if (Math.abs(det) < 1e-14) return -1;
  const inv = 1 / det, s = [o[0] - a[0], o[1] - a[1], o[2] - a[2]];
  const u = dot(s, p) * inv;
  if (u < 0 || u > 1) return -1;
  const q = [s[1] * e1[2] - s[2] * e1[1], s[2] * e1[0] - s[0] * e1[2], s[0] * e1[1] - s[1] * e1[0]];
  const v = dot(d, q) * inv;
  if (v < 0 || u + v > 1) return -1;
  return dot(e2, q) * inv;
}
(function () {
  let openings = 0, rays = 0;
  const leaky = [], elsewhere = [];
  PLAIN.forEach(function (id) {
    const d = R.portDoors(id);
    if (!d || !d.apertures) return;
    d.apertures.forEach(function (ap, ai) {
      /* An opening whose own leaves hang somewhere else (refinery-s's hold
       * gate, half a radius along the wall from the berth it is given to)
       * has no door in it to seal; it is listed, not judged. */
      const own = d.leaves.filter(function (l) {
        if (l.car || l.field || l.inner || !l.berthMid) return false;
        if (l.berthMid[0] !== ap.mid[0] || l.berthMid[1] !== ap.mid[1] || l.berthMid[2] !== ap.mid[2]) return false;
        let sx = 0, sy = 0, k = 0;
        l.mesh.f.forEach(function (fc) { fc.forEach(function (q) { const v = l.mesh.v[q], dd = [v[0] - ap.mid[0], v[1] - ap.mid[1], v[2] - ap.mid[2]]; sx += dot(dd, ap.basis[0]); sy += dot(dd, ap.basis[1]); k++; }); });
        return k && Math.abs(sx / k) <= ap.hb[0] * 1.2 && Math.abs(sy / k) <= ap.hb[1] * 1.2;
      });
      if (!own.length) { elsewhere.push(id + ' #' + ai); return; }
      openings++;
      const n = ap.normal, reach = Math.max(ap.hb[0], ap.hb[1]) * 1.6 + 0.6;
      /* Leaves shut (the art's pose) and the frame, near this opening. */
      const tris = [];
      function take(m) {
        m.f.forEach(function (fc) {
          for (let j = 1; j + 1 < fc.length; j++) {
            const a = m.v[fc[0]], b = m.v[fc[j]], c = m.v[fc[j + 1]];
            const cx = (a[0] + b[0] + c[0]) / 3 - ap.mid[0], cy = (a[1] + b[1] + c[1]) / 3 - ap.mid[1], cz = (a[2] + b[2] + c[2]) / 3 - ap.mid[2];
            if (Math.abs(cx) > reach || Math.abs(cy) > reach || Math.abs(cz) > reach) continue;
            tris.push(a, b, c);
          }
        });
      }
      take(d.hull);
      d.leaves.forEach(function (l) { if (!l.car && !l.field) take(l.mesh); });
      const N = 15;
      let gaps = 0;
      for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
        const u = -0.98 + 1.96 * i / (N - 1), v = -0.98 + 1.96 * j / (N - 1);
        const o = [0, 1, 2].map(function (k) {
          return ap.mid[k] + n[k] * (ap.along - 0.01) + ap.basis[0][k] * u * ap.hb[0] + ap.basis[1][k] * v * ap.hb[1];
        });
        rays++;
        let hit = false;
        for (let q = 0; q < tris.length && !hit; q += 3) {
          const t = rayTri(o, n, tris[q], tris[q + 1], tris[q + 2]);
          if (t > 0 && t < 0.5) hit = true;
        }
        if (!hit) gaps++;
      }
      if (gaps) leaky.push(id + ' #' + ai + ' ' + gaps + '/' + (N * N));
    });
  });
  check(openings > 0, 'there are bay doors to close', openings + ' openings');
  check(!leaky.length, 'shut, the leaves and the frame cover every opening edge to edge',
        rays + ' casts' + (leaky.length ? ': open to space at ' + leaky.join(', ') : '') +
        (elsewhere.length ? '   (doors not in their opening, not judged: ' + elsewhere.join(', ') + ')' : ''));
})();

/* ---- 3. THE TANKS ARE PLATE -------------------------------------------- */
console.log('--- the tank farm\'s cylinders are dressed ---');
(function () {
  let dressed = 0, same = 0, streamKept = 0;
  const SEEDS = ['kawartha', 'mirven', 'halden', 'oruun', 'ashford', 'driftwood'];
  SEEDS.forEach(function (seed) {
    const a = new RNG('outworks|' + seed), b = new RNG('outworks|' + seed), shadow = new RNG('outworks|' + seed);
    const m1 = R.outworkPart('tanks', a), m2 = R.outworkPart('tanks', b);
    /* What the old tank farm drew from the stream, in order: the count,
     * then one colour toss per tank. Nothing more may be drawn. */
    const nT = 3 + shadow.int(0, 2);
    for (let i = 0; i < nT; i++) shadow.chance(0.3);
    const bare = nT * 40 + 12 + 2 * 12;              // tubes, truss, two lamps at most
    if (m1.f.length > bare * 2) dressed++;
    if (JSON.stringify(m1) === JSON.stringify(m2)) same++;
    if (a.range(0, 1) === shadow.range(0, 1)) streamKept++;
  });
  check(dressed === SEEDS.length, 'each tank farm carries well over a bare tube\'s geometry', dressed + '/' + SEEDS.length);
  check(same === SEEDS.length, 'the same seed dresses its tanks the same way', same + '/' + SEEDS.length);
  check(streamKept === SEEDS.length, 'the outwork stream is drawn exactly as before, so no layout moves', streamKept + '/' + SEEDS.length);
})();

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
