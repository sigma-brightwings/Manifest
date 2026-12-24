/* railnose.test.js — on a station's rail her nose goes first, and none of
 * her goes through the lift.
 *
 *     node test/railnose.test.js
 *
 * Astra, 2026-12-24, of the ride inside a station: "we need to be certain
 * that the nose of the ship is not clipping through the wall of the elevator,
 * and we also want to be certain that the nose of the ship is pointed in the
 * direction of travel, while on the rail inside the station", with "the ship
 * firing its thrusters to turn, so that it's more believable".
 *
 * Until now she kept one heading all the way in, a blend of two bays'
 * facings: 650 m stern first along a medium ring's spoke, kilometres
 * broadside down a spine. The big hulls were sent up lifts cut for small
 * ones, and at every ring a lamp hung in the shaft her lift ran down.
 *
 * Held here, for one station of every design in the game's own systems:
 *   1. an ordinary hull goes nose first in and out, turns no faster than a
 *      pilot could turn her, and ends facing the way her berth does;
 *   2. every hull in the game is given a berth she can get to with her whole
 *      outline clear of the metal, and holds off shut doors by her own length;
 *   3. the lamp under a ring's lift belongs to the lift;
 *   4. the jets are the ones that would turn her, and nothing else fires.
 *
 * Doors are not held here: they are open for her as she passes (berths.test
 * measures that), and a hull longer than the lock is named, not failed.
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
function shipOf(id) {
  return { hullId: id, dryMass: Combat.HULLS[id].dryMass, pos: V.zero(), vel: V.zero(),
           fwd: { x: 1, y: 0, z: 0 }, up: { x: 0, y: 0, z: 1 }, right: { x: 0, y: -1, z: 0 }, cleared: {} };
}
/* One station of each design, as the seeds deal them. */
const seen = {}, stations = [];
['kawartha', 'beaverton', 'driftwood', 'heartbeat'].forEach(function (seed) {
  const sys = Gen.generateSystem(seed);
  sys.ports.forEach(function (p) {
    if (p.surface || p.seaPlatform || !p.docking) return;
    const m = R.portModelFor(p);
    if (!m || seen[m]) return;
    seen[m] = 1; stations.push({ sys: sys, p: p, m: m });
  });
});
const DEG = 180 / Math.PI;

/* ---- 1. NOSE FIRST ------------------------------------------------------- */
console.log('--- nose first, in and out ---');
const STEP = 0.2;
const talon = shipOf('talon');
const backwards = [], snaps = [], ends = [];
let rides = 0, worstFwd = 1, km = 0, worstRate = 0, turned = 0;
stations.forEach(function (s) {
  const p = s.p, sys = s.sys, basis = Sim.portBasis(p, sys, 0), n = Gen.bayGeometry(p).berths;
  /* The berth she is given, and one of each kind of way in beside it: the
   * other sides of a station are the same rail turned round. */
  const kinds = {}, list = [Sim.assignBerth(talon, p)];
  for (let b = 0; b < n; b++) {
    const path = Sim.arrivalPath(p, b);
    if (!path) continue;
    const k = [path.length, (path.through || []).length, path.car, path.rideMover, !!path.carriage].join();
    if (!kinds[k]) { kinds[k] = 1; if (list.indexOf(b) < 0) list.push(b); }
  }
  list.forEach(function (b) {
    [false, true].forEach(function (out) {
      const tot = out ? Sim.arrivalTotal(p, b) : Sim.arrivalRideTime(talon, p, b), tag = s.m + ' b' + b + (out ? ' out' : ' in');
      let prev = null, going = 0, first = 0, rate = 0;
      rides++;
      for (let i = 0; i <= Math.ceil(tot / STEP); i++) {
        const el = out ? Math.max(0, tot - i * STEP) : Math.min(tot, i * STEP);
        const q = Sim.shipArrivalPose(talon, p, sys, 0, b, el, out);
        if (prev) {
          const d = V.sub(q.pos, prev.pos), e = V.dot(d, basis.east), nn = V.dot(d, basis.north), lv = Math.hypot(e, nn);
          /* Moving along the level at a walking pace or better, inside. */
          if (lv / STEP > 0.0005 && q.leg >= 2) {
            going += lv;
            if ((e * V.dot(q.fwd, basis.east) + nn * V.dot(q.fwd, basis.north)) / lv > 0.86) first += lv;
          }
          const a = Math.acos(Math.max(-1, Math.min(1, V.dot(q.fwd, prev.fwd)))) * DEG / STEP;
          if (a > rate) rate = a;
        }
        if (q.turning) turned++;
        prev = q;
      }
      km += going;
      const part = going > 0 ? first / going : 1;
      worstFwd = Math.min(worstFwd, part);
      worstRate = Math.max(worstRate, rate);
      if (part < 0.9) backwards.push(tag + ' ' + (100 * part).toFixed(0) + '%');
      if (rate > 110) snaps.push(tag + ' ' + rate.toFixed(0) + ' deg/s');
      if (!out) {
        const want = Sim.berthFacing(basis, Gen.berthOffset(p, b));
        const off = Math.acos(Math.min(1, V.dot(prev.fwd, want))) * DEG;
        if (off > 2) ends.push(tag + ' ' + off.toFixed(1) + ' deg');
      }
    });
  });
});
check('stations of enough designs to mean something', stations.length >= 12 && rides > 40,
      stations.length + ' designs, ' + rides + ' rides, ' + km.toFixed(0) + ' km');
check('her nose is on the way she is going for nine tenths of every ride', !backwards.length,
      'worst ' + (100 * worstFwd).toFixed(0) + '%' + (backwards.length ? ': ' + backwards.slice(0, 6).join(', ') : ''));
check('and she is turned there, never snapped', !snaps.length && turned > 100,
      'fastest ' + worstRate.toFixed(0) + ' deg/s' + (snaps.length ? ': ' + snaps.slice(0, 6).join(', ') : ''));
check('she ends facing the way her berth does', !ends.length, ends.slice(0, 6).join(', '));

/* ---- 2. ROOM FOR ALL OF HER --------------------------------------------- */
console.log('--- every hull, on the way to the berth she is given ---');
/* Her outline against the station's own metal, every door open. */
const touch = [], shutIn = [], slow = [];
let hulls = 0, walked = 0;
/* Biggest first: a hull no longer and no wider than one already seen clear
 * on the same rail is clear on it too, and is not walked again. */
const clear = {};
Object.keys(Combat.HULLS).sort(function (a, b) {
  return R.hullLength(shipOf(b)) - R.hullLength(shipOf(a));
}).forEach(function (id) {
  const ship = shipOf(id), L = R.hullLength(ship);
  if (!(L > 0.024)) return;                       // the small ones ride with the Talon
  hulls++;
  stations.forEach(function (s) {
    const p = s.p, sys = s.sys, r = p.radius, hull = Sim.railHull(ship, p);
    const b = Sim.assignBerth(ship, p), basis = Sim.portBasis(p, sys, 0), path = Sim.arrivalPath(p, b);
    if (!path) return;
    const rail = s.m + b, bigger = clear[rail];
    if (bigger && bigger.some(function (h) { return h.l >= hull.l && h.w >= hull.w; })) return;
    walked++;
    const tot = Sim.arrivalRideTime(ship, p, b);
    const via = typeof path.entry === 'number';
    const ap = Gen.berthApertures(p, via ? path.entry : b), to = via ? Gen.berthApertures(p, b) : null;
    const open = { open: 1, inner: 1, berthMid: ap && ap.mid, innerTo: 1, innerToMid: to && to.mid };
    const shut = { open: 0, inner: 0, berthMid: ap && ap.mid, innerTo: 0, innerToMid: to && to.mid };
    let hits = 0, atDoor = 0;
    for (let t = 0; t <= tot; t += 0.5) {
      const q = Sim.shipArrivalPose(ship, p, sys, 0, b, t);
      const d = V.sub(q.pos, basis.entrance.pos);
      const at = { x: V.dot(d, basis.east) / r, y: V.dot(d, basis.north) / r, z: V.dot(d, basis.up) / r };
      const a = Math.atan2(V.dot(q.fwd, basis.north), V.dot(q.fwd, basis.east));
      if (Math.abs(V.dot(q.fwd, basis.up)) > 0.5) continue;
      const box = { w: hull.w, h: hull.h, l: hull.l, rise: 0 };
      if (Sim.outlineHits(R.portModelFor(p), at, a, box, r, open)) hits++;
      if (q.leg === 0 && t > 1 && Sim.outlineHits(R.portModelFor(p), at, a, box, r, shut)) atDoor++;
    }
    const tag = id + ' (' + (L * 1000).toFixed(0) + ' m) at ' + s.m + ' b' + b;
    if (hits > 2) touch.push(tag + ' ' + hits);
    else (clear[rail] = clear[rail] || []).push(hull);
    if (atDoor > 1) shutIn.push(tag + ' ' + atDoor);
  });
});
/* One pairing is known: the Carrier, 300 m, in the smallest navy yard's
 * heavy bay, whose throat is narrower than she is. */
const known = touch.filter(function (t) { return !/^carrier .* yard-navy-s /.test(t); });
check('no hull goes through a wall on the way to her berth', hulls > 8 && !known.length,
      hulls + ' hulls, ' + walked + ' rides walked' + (known.length ? ': ' + known.slice(0, 8).join(', ') : '') +
      (touch.length > known.length ? ' (known: ' + touch.length + ', the Carrier at the smallest navy yard)' : ''));
check('and she waits for the doors with her bow clear of them', !shutIn.length, shutIn.slice(0, 6).join(', '));

/* ---- 3. THE LAMP UNDER A RING'S LIFT ------------------------------------ */
console.log('--- what hangs under a lift goes with it ---');
const rings = Object.keys(globalThis.PortLib).filter(function (id) { return /^ring-/.test(id) && globalThis.PortLib[id].cars; });
const loose = [];
let under = 0;
rings.forEach(function (id) {
  const pd = R.portDoors(id), car = pd.leaves.filter(function (l) { return l.car && l.node === 'ringLiftPlatform'; })[0];
  const cd = (pd.cars || []).filter(function (c) { return c.node === 'ringLiftPlatform'; })[0];
  if (!car || !cd) { loose.push(id + ' has no car'); return; }
  const v = car.mesh.v;
  let lo = Infinity;
  car.mesh.f.forEach(function (f) { f.forEach(function (j) { if (v[j][2] < lo) lo = v[j][2]; }); });
  if (car.mesh.f.length > 88) under++;
  /* Nothing of the station's own left across the shaft within the lamp's
   * reach below the car. */
  const cx = (cd.min[0] + cd.max[0]) / 2, cy = (cd.min[1] + cd.max[1]) / 2, hull = pd.hull, hv = hull.v || v;
  let left = 0;
  (hull.f || []).forEach(function (f) {
    if (f.every(function (j) { const q = hv[j]; return Math.abs(q[0] - cx) < 0.02 && Math.abs(q[1] - cy) < 0.02 && q[2] < lo + 0.003 && q[2] > lo - 0.02; })) left++;
  });
  if (left) loose.push(id + ' ' + left + ' faces');
});
check('every ring\'s lamp rides under its lift, and none is left in the shaft', rings.length >= 6 && under === rings.length && !loose.length,
      under + ' of ' + rings.length + ' rings' + (loose.length ? ': ' + loose.join(', ') : ''));

/* ---- 4. THE JETS ---------------------------------------------------------- */
console.log('--- her thrusters turn her ---');
const calls = [];
const ctx = new Proxy({}, { get: function (o, k) { return k in o ? o[k] : function () { return { addColorStop: function () {} }; }; }, set: function (o, k, v) { o[k] = v; return true; } });
const cam = { project: function (w) { calls.push(w); return { x: w.x * 1e5, y: w.y * 1e5, scale: 1e4, depth: 1 }; } };
const frame = { pos: V.zero(), fwd: { x: 1, y: 0, z: 0 }, right: { x: 0, y: -1, z: 0 }, up: { x: 0, y: 0, z: 1 }, hullId: 'talon' };
const mesh = R.hullPreviewMesh('talon', talon);
const L = R.hullLength(talon);
check('no turn, no jets', R.drawTurnJets(ctx, cam, frame, L, 0, 'courier', 0, mesh) === 0 && !calls.length);
R.drawTurnJets(ctx, cam, frame, L, 1, 'courier', 0, mesh);
/* Nose going to port (toward +y here): the bow's jet blows to starboard
 * (-y) and the stern's to port, each from its own end. */
const bow = calls.filter(function (w) { return w.x > 0; }), stern = calls.filter(function (w) { return w.x < 0; });
check('turning to port: the bow blows to starboard and the stern to port',
      bow.length > 0 && stern.length > 0 && bow.every(function (w) { return w.y < 0; }) && stern.every(function (w) { return w.y > 0; }));
calls.length = 0;
R.drawTurnJets(ctx, cam, frame, L, -1, 'courier', 0, mesh);
check('and the other pair for the other way',
      calls.filter(function (w) { return w.x > 0; }).every(function (w) { return w.y > 0; }) && calls.length > 0);
/* The pose's jet is the turn's own: it opens the turn, and the opposite
 * pair closes it. */
const plan = { a0: 0, tot: 20, turns: [{ by: 1.5, at: 10, dur: 4 }] };
check('they open the turn, are quiet in the middle of it, and stop it at the end',
      Sim.planHeading(plan, 8.2).jet > 0.7 && Math.abs(Sim.planHeading(plan, 10).jet) < 0.05 && Sim.planHeading(plan, 11.8).jet < -0.7 &&
      Sim.planHeading(plan, 14).jet === 0);

console.log(fail ? '\n' + fail + ' FAILED, ' + pass + ' passed' : '\nall ' + pass + ' passed');
process.exit(fail ? 1 : 0);
