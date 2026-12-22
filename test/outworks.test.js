/* The outbuildings round a dock are tied to it (render.js stationOutworks).
 *
 * Astra, 2026-11-03, a tank farm hanging off a spine station on two trusses
 * that ended in empty space: "what is this floating in space unconnected
 * to anything?" Both its stand-off and its truss were measured from the
 * radius of the model's furthest vertex, which for a long station is most
 * of the station away from the flank the outwork stands off. These checks
 * hold the fix: every outwork's truss ends inside the hull along its own
 * direction, for every orbital model in the library, over a spread of
 * seeds - and the layout is still a pure function of the port.
 *
 * AND NOT THROUGH A DOOR (2026-12-20). Astra, on the rail into Anchor Yard
 * (a skimmer at Mirven VI): "there's a cargo thing sticking out of the
 * doors into a station". A container stack stood 913 m from berth 0's
 * portal and 57 degrees off its axis, which the keep-out allowed - and its
 * truss, which runs for the hub and not along the door's axis, landed on
 * the portal's leaf and went 115 m in through the doorway. The keep-out
 * only ever asked where the OUTWORK stood. Measured here independently of
 * the rule that places them: no truss crosses a doorway, and none comes
 * within the lane of a berth's rail.
 */
'use strict';
['vec3', 'rng', 'slipspace', 'kepler', 'mining', 'economy', 'generate', 'galaxy', 'sim', 'combat', 'hulls']
  .forEach(function (m) { require('../src/' + m + '.js'); });
try { require('../src/ports.js'); } catch (e) {}
require('../src/render.js');
const R = globalThis.Render, Gen = globalThis.Gen, Sim = globalThis.Sim;

/* Closest approach of two segments (Ericson), in whatever units they are in. */
function segSeg(p1, q1, p2, q2) {
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cl = x => Math.min(1, Math.max(0, x));
  const d1 = sub(q1, p1), d2 = sub(q2, p2), r = sub(p1, p2), a = dot(d1, d1), e = dot(d2, d2), f = dot(d2, r);
  let s = 0, t = 0;
  if (a > 1e-12 && e > 1e-12) {
    const c = dot(d1, r), b = dot(d1, d2), den = a * e - b * b;
    s = den > 1e-12 ? cl((b * f - c * e) / den) : 0; t = (b * s + f) / e;
    if (t < 0) { t = 0; s = cl(-c / a); } else if (t > 1) { t = 1; s = cl((b - c) / a); }
  } else if (a > 1e-12) s = cl(-dot(d1, r) / a);
  else if (e > 1e-12) t = cl(f / e);
  const dd = sub([p1[0] + d1[0] * s, p1[1] + d1[1] * s, p1[2] + d1[2] * s], [p2[0] + d2[0] * t, p2[1] + d2[1] * t, p2[2] + d2[2] * t]);
  return Math.sqrt(dot(dd, dd));
}
/* Does the segment a..c pass through the doorway: the aperture's own
 * rectangle, from as far behind its plane as the vestibule runs to just
 * outside its gate. A slab clip on the three axes of the door's frame. */
function throughDoor(a, c, ap) {
  const axes = [[ap.normal, -(ap.along + 0.05), ap.along + 0.02], [ap.basis[0], -ap.hb[0], ap.hb[0]], [ap.basis[1], -ap.hb[1], ap.hb[1]]];
  let t0 = 0, t1 = 1;
  for (const [ax, lo, hi] of axes) {
    const pa = (a[0] - ap.mid[0]) * ax[0] + (a[1] - ap.mid[1]) * ax[1] + (a[2] - ap.mid[2]) * ax[2];
    const pc = (c[0] - ap.mid[0]) * ax[0] + (c[1] - ap.mid[1]) * ax[1] + (c[2] - ap.mid[2]) * ax[2];
    const d = pc - pa;
    if (Math.abs(d) < 1e-12) { if (pa < lo || pa > hi) return false; continue; }
    const u0 = (lo - pa) / d, u1 = (hi - pa) / d;
    t0 = Math.max(t0, Math.min(u0, u1)); t1 = Math.min(t1, Math.max(u0, u1));
    if (t0 > t1) return false;
  }
  return true;
}

let pass = 0, fail = 0;
function check(c, msg, extra) {
  if (c) { pass++; console.log('  ok   ' + msg + (extra ? '   ' + extra : '')); }
  else { fail++; console.log('  FAIL ' + msg + (extra ? '   ' + extra : '')); }
}

const SEEDS = ['kawartha', 'beaverton', 'driftwood', 'ironwake', 'halden', 'mirven', 'oruun', 'ashford'];
let ports = 0, ties = 0, floating = 0, wouldHaveFloated = 0, models = {};
let doorways = 0, inLane = 0, nearest = Infinity;
const worst = [], doorAt = [], laneAt = [];
SEEDS.forEach(function (seed) {
  for (let i = 0; i < 6; i++) {
    const sys = Gen.generateSystem(seed + '|' + i);
    (sys.ports || []).forEach(function (p) {
      if (p.surface || p.underground || p.seaPlatform) return;
      const model = R.portModelFor ? R.portModelFor(p) : null;
      if (!model) return;
      const mesh = R.stationOutworks(p, model);
      if (!mesh) return;
      ports++;
      models[model] = (models[model] || 0) + 1;
      /* The doors and the rails, off the model and the sim, not off the
       * keep-out the placement builds for itself. */
      const pd = R.portDoors(model), aps = (pd && pd.apertures) || [], rails = [];
      (Gen.modelledBerths(p) || []).forEach(function (_, b) {
        let path = null;
        try { path = Sim.arrivalPath(p, b); } catch (e) {}
        if (!path) return;
        const pts = [];
        for (let k = 0; k < path.length; k++) {
          if (k === 9 && path.through) path.through.forEach(function (v) { pts.push([v.x, v.y, v.z]); });
          if (path[k]) pts.push([path[k].x, path[k].y, path[k].z]);
        }
        rails.push(pts);
      });
      (p._outworks.ties || []).forEach(function (t) {
        ties++;
        const a = t.dir.map(function (x) { return x * t.inner; }), c = t.dir.map(function (x) { return x * t.dist; });
        if (aps.some(function (ap) { return throughDoor(a, c, ap); })) { doorways++; doorAt.push(model + ' ' + p.name); }
        let near = Infinity;
        rails.forEach(function (pts) { for (let k = 0; k + 1 < pts.length; k++) near = Math.min(near, segSeg(a, c, pts[k], pts[k + 1])); });
        nearest = Math.min(nearest, near);
        if (near < R.OUTWORK_LANE) { inLane++; laneAt.push(model + ' ' + p.name + ' ' + Math.round(near * p.radius * 1000) + ' m'); }
        /* The truss's inner end has to be at or inside the hull's own
         * reach in that direction - within a centimetre of model slack. */
        if (t.inner > t.reach + 1e-6) { floating++; worst.push(model + ' ' + p.name); }
        /* What the old measure would have done: truss to 0.92 R, with
         * the hull only `reach` away this way. */
        if (t.R * 0.92 - 0.04 > t.reach * 1.02) wouldHaveFloated++;
      });
    });
  }
});
check(ports > 40, 'outworks built for a spread of orbital ports', ports + ' ports, ' + Object.keys(models).length + ' models');
check(ties > ports, 'and they carry tethers', ties + ' tethers');
check(floating === 0, 'every tether ends inside the hull along its own direction', floating + ' floating' + (worst.length ? ' e.g. ' + worst.slice(0, 3).join(', ') : ''));
check(doorways === 0, 'no tether runs in through a berth\'s doorway', doorways + ' through a door' + (doorAt.length ? ' e.g. ' + doorAt.slice(0, 3).join(', ') : ''));
check(R.OUTWORK_LANE >= 0.03, 'the lane a tether keeps off a rail is wider than a bay', R.OUTWORK_LANE + ' radii');
check(inLane === 0, 'and none crosses the lane of a berth\'s rail', inLane + ' in a lane' + (laneAt.length ? ' e.g. ' + laneAt.slice(0, 3).join(', ') : '') + '; nearest ' + nearest.toFixed(3) + ' radii');
console.log('  (the old furthest-vertex measure would have left ' + wouldHaveFloated + ' of ' + ties + ' short of the hull)');

/* Same port, same outworks: built twice from scratch, byte for byte. */
{
  const sys = Gen.generateSystem('kawartha|0');
  const p = (sys.ports || []).filter(function (q) { return !q.surface && !q.underground && !q.seaPlatform && R.portModelFor(q); })[0];
  const model = R.portModelFor(p);
  const a = JSON.stringify(R.stationOutworks(p, model));
  p._outworks = null;
  const b = JSON.stringify(R.stationOutworks(p, model));
  check(a === b, 'the outworks are a pure function of the port', p.name + ' (' + model + ')');
}

/* hullReach on a unit cube: straight out through a face is 1. */
{
  const cube = { v: [[-1,-1,-1],[1,-1,-1],[1,1,-1],[-1,1,-1],[-1,-1,1],[1,-1,1],[1,1,1],[-1,1,1]],
                 f: [[0,1,2],[0,2,3],[4,6,5],[4,7,6],[0,4,5],[0,5,1],[2,6,7],[2,7,3],[1,5,6],[1,6,2],[0,3,7],[0,7,4]] };
  check(Math.abs(R.hullReach(cube, [1, 0, 0]) - 1) < 1e-9, 'hullReach: a cube face is 1 away');
  const d = Math.SQRT1_2;
  check(Math.abs(R.hullReach(cube, [d, d, 0]) - Math.SQRT2) < 1e-9, 'hullReach: its edge is root 2 away');
}

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
