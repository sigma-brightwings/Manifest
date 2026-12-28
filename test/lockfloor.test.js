/* lockfloor.test.js - the floor of the lock, between the two sets of doors.
 *
 *     node test/lockfloor.test.js
 *
 * From a playtest picture, 2026-12-28: a ship in a station's lock over a dark
 * floor with great wedges missing, and what lies far below showing through
 * them. Three faults, in the one place:
 *   1. the doorway is cut out of the hull by asking which faces have their
 *      CENTRE in it. A lock's floor is two triangles hundreds of metres long,
 *      so where one's centre was level with the doors, that half of the floor
 *      went with the wall;
 *   2. a heavy bay's stand is to one side of the way through it (Sim.layBy).
 *      The ride knew where from its first second and took her low through the
 *      middle; the drawing stood it in the middle until every berth of the
 *      station had been routed, and she went through the plate;
 *   3. the bay's gallery, boards and lift shafts were hung at the back of its
 *      box, on a wall taken to be there. In most bays that is the way through
 *      to the station, and they stood across it like a guard rail.
 */
'use strict';
['vec3', 'rng', 'slipspace', 'kepler', 'mining', 'economy', 'generate', 'galaxy', 'sim', 'combat', 'hulls']
  .forEach(function (m) { require('../src/' + m + '.js'); });
require('../src/ports.js');
require('../src/render.js');
const R = globalThis.Render, Gen = globalThis.Gen, Sim = globalThis.Sim, V = globalThis.V, Combat = globalThis.Combat;

let pass = 0, fail = 0;
function check(name, ok, detail) {
  if (ok) pass++; else fail++;
  console.log('  ' + (ok ? 'ok  ' : 'FAIL') + ' ' + name + (detail !== undefined ? '   ' + detail : ''));
}

/* ---- 1. NO HALF FLOORS ---------------------------------------------------- */
console.log('--- the floor is all there ---');
/* The art's flat slabs are pairs of triangles with an edge in common, so a
 * triangle drawn without its other half is a hole with a slanted side. Asked
 * of every orbital design, of every level pair big enough to stand on. */
const BIG = 0.002;               // of a radius squared: half of a floor about 160 m across at 2.5 km
const PIT = 0.01;                // a pit is cut a little wider than its car
const halves = [];
let pairs = 0, designs = 0;
Object.keys(globalThis.PortLib).forEach(function (m) {
  if (/-site-|^carrier/.test(m)) return;            // a ground port's bays are pits, with no floor along the way in
  const lib = R.libPort(m), s = lib && lib.shell, d = R.portDoors(m);
  if (!s || !d || !d.apertures.length) return;
  designs++;
  const at = function (v) { return v.map(function (q) { return Math.round(q * 1e5); }).join(); };
  const name = function (ms, f) { return f.map(function (i) { return at(ms.v[i]); }).sort().join('|'); };
  const drawn = {};
  [d.hull].concat(d.leaves.map(function (l) { return l.mesh; })).forEach(function (ms) {
    ms.f.forEach(function (f) { drawn[name(ms, f)] = 1; });
  });
  /* Plating in a lift car's run is cut on purpose, and the pit has a floor of
   * its own (carShafts): what has its middle in a car's footprint is not asked. */
  const cars = d.leaves.filter(function (l) { return l.car; }).map(function (l) {
    const b = [Infinity, -Infinity, Infinity, -Infinity];
    l.mesh.f.forEach(function (f) { f.forEach(function (i) {
      const q = l.mesh.v[i];
      b[0] = Math.min(b[0], q[0]); b[1] = Math.max(b[1], q[0]); b[2] = Math.min(b[2], q[1]); b[3] = Math.max(b[3], q[1]);
    }); });
    return b;
  });
  /* A plate round a doorway in the floor may be cut round it: what is asked of
   * a missing half is whether anywhere on it, clear of such a doorway, is bare. */
  const flat = [];
  d.hull.f.forEach(function (f) {
    const P = f.map(function (i) { return d.hull.v[i]; });
    if (Math.abs(P[0][2] - P[1][2]) < 1e-5 && Math.abs(P[0][2] - P[2][2]) < 1e-5) flat.push(P);
  });
  const inside = function (P, x, y) {
    const s1 = (P[1][0] - P[0][0]) * (y - P[0][1]) - (P[1][1] - P[0][1]) * (x - P[0][0]);
    const s2 = (P[2][0] - P[1][0]) * (y - P[1][1]) - (P[2][1] - P[1][1]) * (x - P[1][0]);
    const s3 = (P[0][0] - P[2][0]) * (y - P[2][1]) - (P[0][1] - P[2][1]) * (x - P[2][0]);
    return (s1 >= -1e-9 && s2 >= -1e-9 && s3 >= -1e-9) || (s1 <= 1e-9 && s2 <= 1e-9 && s3 <= 1e-9);
  };
  const holed = function (f) {
    const T = f.map(function (i) { return s.v[i]; }), z = T[0][2];
    const near = flat.filter(function (P) { return Math.abs(P[0][2] - z) < 1e-5; });
    for (let i = 1; i < 10; i++) for (let j = 1; i + j < 10; j++) {
      const u = i / 10, w = j / 10;
      const x = T[0][0] + u * (T[1][0] - T[0][0]) + w * (T[2][0] - T[0][0]), y = T[0][1] + u * (T[1][1] - T[0][1]) + w * (T[2][1] - T[0][1]);
      if (d.apertures.some(function (ap) {
        const q = [x - ap.mid[0], y - ap.mid[1], z - ap.mid[2]];
        const on = function (B) { return q[0] * B[0] + q[1] * B[1] + q[2] * B[2]; };
        /* The doorway itself is open: 0.88 of it to either side, up and
         * down, 0.08 of a radius either way of the doors (0.1 with a point's
         * own width), and all of one that opens up or down. */
        if (Math.abs(ap.normal[2]) > 0.9) return Math.abs(on(ap.basis[0])) < ap.hb[0] && Math.abs(on(ap.basis[1])) < ap.hb[1];
        return Math.abs(on(ap.normal) - ap.along) < 0.1 && [0, 1].every(function (k) {
          return Math.abs(on(ap.basis[k])) < ap.hb[k] * 0.88;
        });
      })) continue;
      if (!near.some(function (P) { return inside(P, x, y); })) return true;
    }
    return false;
  };
  const edges = {};
  s.f.forEach(function (f) {
    const a = s.v[f[0]], b = s.v[f[1]], c = s.v[f[2]];
    if (Math.abs(a[2] - b[2]) > 1e-6 || Math.abs(a[2] - c[2]) > 1e-6) return;
    const area = Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])) / 2;
    if (area < BIG) return;
    const mx = (a[0] + b[0] + c[0]) / 3, my = (a[1] + b[1] + c[1]) / 3;
    if (cars.some(function (b) { return mx > b[0] - PIT && mx < b[1] + PIT && my > b[2] - PIT && my < b[3] + PIT; })) return;
    const key = f.map(function (i, k) { return [at(s.v[i]), at(s.v[f[(k + 1) % 3]])].sort().join('|'); });
    key.forEach(function (e) {
      const o = edges[e];
      if (o && Math.abs(o.area - area) < area * 0.01) {
        pairs++;
if (!drawn[name(s, f)] !== !drawn[o.name] && holed(drawn[name(s, f)] ? o.f : f)) halves.push(m + ' ' + (area * 2).toFixed(3) + ' at z ' + a[2].toFixed(3));
      }
      edges[e] = { area: area, name: name(s, f), f: f };
    });
  });
});
check('there are floors to ask about', designs >= 40 && pairs > 400, designs + ' designs, ' + pairs + ' slabs');
check('none is drawn as half of itself', !halves.length, halves.length + (halves.length ? ': ' + halves.slice(0, 6).join('; ') : ''));

/* ---- 2. NOTHING IN HER WAY ON THE FLOOR ----------------------------------- */
console.log('--- the stand is out of the way through ---');
/* As the game has it: the berths are still being worked out, a slice a frame,
 * when she sets off for one of them. Every stand the station would draw is
 * asked, all the way in, whether her underside is in its plate. */
const through = [], seen = {};
let rides = 0, early = 0, back = 0, late = 0;
['kawartha', 'beaverton', 'driftwood', 'heartbeat'].forEach(function (seed) {
  const sys = Gen.generateSystem(seed), mine = [];
  sys.ports.forEach(function (p) {
    if (p.surface || p.seaPlatform || !p.docking) return;
    const m = R.portModelFor(p);
    if (!m || m === 'carrier' || seen[m]) return;
    seen[m] = 1; R.portDoors(m); mine.push(p);
  });
  Sim.warmTransfers(sys, 0.001, null);                // the queue is made, and hardly begun
  mine.forEach(function (p) {
    const m = R.portModelFor(p), r = p.radius || 1, n = Gen.bayGeometry(p).berths;
    const ship = { hullId: 'talon', dryMass: Combat.HULLS.talon.dryMass, pos: V.zero(), vel: V.zero(), cleared: {},
                   fwd: { x: 1, y: 0, z: 0 }, up: { x: 0, y: 0, z: 1 }, right: { x: 0, y: -1, z: 0 } };
    const b = Sim.assignBerth(ship, p), rt = Gen.berthRoute(p, b);
    if (!rt) return;
    if (Sim.warmingTransfers(p)) early++;
    R.standsOf(p);                                    // drawn once before she asks: nothing is known yet
    ship.cleared[p.id] = true;
    const basis = Sim.portBasis(p, sys, 0);
    ship.pos = V.add(basis.entrance.pos, V.scale(basis.east, r * 4));
    if (!Sim.beginArrival(ship, p, sys, 0)) return;
    R.standsOf(p);                                    // and the next frame, with her on her way
    rides++;
    const h = Sim.railHull(ship, p), feet = h.h / 2 - Math.min(0, h.rise || 0), tot = Sim.arrivalRideTime(ship, p, b);
    let worst = 0, where = '';
    for (let t = 0; t < tot; t += 0.5) {
      const q = Sim.shipArrivalPose(ship, p, sys, 0, b, t), pose = Sim.arrivalPose(p, sys, 0, b, t, false), e = V.sub(q.pos, basis.entrance.pos);
      const at = [V.dot(e, basis.east) / r, V.dot(e, basis.north) / r, V.dot(e, basis.up) / r];
      for (let k = 0; k < n; k++) {
        if (k === b) continue;                        // her own is where she is going
        const D = R.berthDressing(m, k, r), S = D && D.stand;
        if (!S || R.standAway(D, pose) || D.rides) continue;
        const c = at.map(function (x, i) { return x - S.o[i]; });
        if (Math.abs(c[0] * S.f[0] + c[1] * S.f[1]) > S.a || Math.abs(c[0] * S.r[0] + c[1] * S.r[1]) > S.b) continue;
        const gap = c[2] * r + h.h / 2, sunk = feet - c[2] * r;
        if (gap > 0 && sunk > worst) { worst = sunk; where = m + ' stand ' + k + ', ' + (sunk * 1000).toFixed(1) + ' m at ' + t + ' s'; }
      }
    }
    if (worst > 0.001) through.push(where);
    /* It is not gone for good: known, it is drawn, and drawn aside. */
    const D = R.berthDressing(m, rt.entry, r);
    if (D && D.stand && !R.standAway(D, null)) back++; else late++;
  });
});
check('ships set off while the berths are being worked out', rides >= 14 && early >= 14, rides + ' rides, ' + early + ' early');
check('and none goes through a stand', !through.length, through.length + (through.length ? ': ' + through.slice(0, 5).join('; ') : ''));
check('the stand itself is still in its bay', back === rides, back + ' of ' + rides);

/* ---- 3. NOTHING HUNG ACROSS A DOORWAY -------------------------------------- */
console.log('--- what is on the walls is on a wall ---');
/* Behind each board and each end of the gallery, with the doors open, there
 * is wall within a few metres. */
const LIT = '!#9fd8ff', adrift = [];
let hung = 0, bays = 0;
Object.keys(seen).forEach(function (m) {
  const n = globalThis.PortLib[m].anchors.berths.length;
  for (let k = 0; k < n; k++) {
    const D = R.berthDressing(m, k, 2.5);
    if (!D) continue;
    bays++;
    const lit = D.c.some(function (c) { return c === LIT; });
    if (!D.adFrame) { if (lit) adrift.push(m + ' ' + k + ' (windows and no wall)'); continue; }
    hung++;
    const F = D.adFrame;
    D.adBoards.forEach(function (bd) {
      [-1, 1].forEach(function (sx) {
        const p = [0, 1, 2].map(function (i) { return F.o[i] + F.f[i] * F.L * 0.5 + F.r[i] * (bd.b + sx * bd.hw) + F.u[i] * bd.c; });
        const q = [0, 1, 2].map(function (i) { return p[i] - F.f[i] * F.L; });
        if (!R.portSegmentHit(m, p, q, { open: 1, inner: 1 })) adrift.push(m + ' ' + k);
      });
    });
  }
});
check('some bays have a wall to hang them on', hung >= 20, hung + ' of ' + bays);
check('and nothing hangs in an opening', !adrift.length, adrift.length + (adrift.length ? ': ' + adrift.slice(0, 6).join('; ') : ''));

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
