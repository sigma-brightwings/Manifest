/* navyyard.test.js - the Carrier goes through a navy yard's doorway clear of it.
 *
 *     node test/navyyard.test.js
 *
 * Astra's decision, 2026-12-25: make the smallest navy yard big enough that
 * the Carrier does not touch its doorway. A yard's radius is drawn from 1.26
 * km up and its heavy door is cut to scale, and below about 1.6 km she was in
 * the metal for up to 8 s of the way in.
 *
 *   1. no navy yard in 90 systems is under Gen.NAVY_YARD_MIN, one at least is
 *      there because of it, and nothing else about any port moved;
 *   2. at that size and up, each of the three yards takes the Carrier, the
 *      Crawler and the Capital in and out clear of it, 2 m to spare all round;
 *   3. what is drawn from the size follows it: berths, doors, the outline, and
 *      a Carrier docked there in an older save.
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
const MIN = Gen.NAVY_YARD_MIN;

console.log('--- the yards the seeds deal ---');
let yards = 0, atMin = 0, ports = 0;
const under = [], capture = [], others = [];
for (let k = 0; k < 90; k++) {
  Gen.generateSystem('navy' + k).ports.forEach(function (p) {
    if (p.surface || p.seaPlatform) return;
    ports++;
    if (/^yard-navy/.test(R.portModelFor(p) || '')) {
      yards++;
      if (p.radius < MIN) under.push(p.name + ' ' + p.radius.toFixed(2));
      if (p.radius === MIN) atMin++;
      if (!(p.dockCaptureRadius >= p.radius * 4 - 1e-9)) capture.push(p.name);
    } else if (p.radius === MIN) others.push(p.name);
  });
}
check('no navy yard is under ' + MIN + ' km', yards >= 8 && !under.length, yards + ' yards of ' + ports + ' stations' + (under.length ? ': ' + under.join(', ') : ''));
check('some are that size because of it', atMin >= 1, atMin + ' of them');
check('they hear a ship from as far as a station that size does', !capture.length, capture.join(', '));
check('and no other station was touched', !others.length, others.join(', '));

console.log('--- in and out of the smallest ---');
const sys = Gen.generateSystem('kawartha');
const base = sys.ports.filter(function (p) { return !p.surface && !p.seaPlatform && p.docking && !/carrier|crawler|milfuel/.test(R.portRole(p)); })[0];
const touch = [], turned = [], deep = [], doors = [], marks = [], docked = [];
let rides = 0;
['yard-navy-s', 'yard-navy-m', 'yard-navy-l'].forEach(function (model) {
  R.assignPort(R.portRole(base), model);
  [MIN, MIN + 0.25, 2.4, 3.2].forEach(function (r) {
    const p = Object.assign({}, base, { radius: r, id: model + r, dockCaptureRadius: r * 4 }), basis = Sim.portBasis(p, sys, 0);
    ['carrier', 'crawler', 'capital'].forEach(function (id) {
      const ship = shipOf(id), tag = id + ' at ' + model + ' ' + r.toFixed(2);
      if (!Sim.berthFitsHull(ship, p)) { turned.push(tag); return; }
      const b = Sim.assignBerth(ship, p), h = Sim.railHull(ship, p), wide = { w: h.w + 0.004, h: h.h, l: h.l + 0.004, rise: 0 };
      if (Gen.berthRoute(p, b)) deep.push(tag);
      const ap = Gen.berthApertures(p, b), open = { open: 1, inner: 1, berthMid: ap && ap.mid };
      if (!ap || !ap.mid) doors.push(tag);
      [false, true].forEach(function (out) {
        const tot = out ? Sim.arrivalTotal(p, b) : Sim.arrivalRideTime(ship, p, b);
        let hits = 0;
        rides++;
        for (let t = 0; t <= tot; t += 0.25) {
          const q = Sim.shipArrivalPose(ship, p, sys, 0, b, t, out, true);
          if (Math.abs(V.dot(q.fwd, basis.up)) > 0.5) continue;
          const d = V.sub(q.pos, basis.entrance.pos);
          if (Sim.outlineHits(model, { x: V.dot(d, basis.east) / r, y: V.dot(d, basis.north) / r, z: V.dot(d, basis.up) / r },
                              Math.atan2(V.dot(q.fwd, basis.north), V.dot(q.fwd, basis.east)), wide, r, open)) hits++;
        }
        if (hits) touch.push(tag + (out ? ' out ' : ' in ') + (hits / 4) + ' s');
      });
      if (r !== MIN || id !== 'carrier') return;
      /* 3. The outline she is given, and a save that has her docked there. */
      ship.cleared[p.id] = 1;
      const m = Sim.landingMark(ship, p);
      if (!m || m.at !== b) marks.push(tag);
      sys.byId[p.id] = p;
      const was = shipOf(id);
      Sim.dockShip(was, p, sys, 1000, b);
      Sim.stepShip(was, sys, 1000, 0);
      const at = Sim.berthState(p, sys, 1000, b);
      if (V.dist(was.pos, V.addScaled(at.pos, at.basis.up, h.rise)) > 0.001) docked.push(tag);
    });
  });
});
check('the yards take all three hulls', !turned.length && rides === 72, rides + ' rides' + (turned.length ? ', refused ' + turned.join(', ') : ''));
check('in the L berth', !deep.length, deep.join(', '));
check('and none of them comes within 2 m of the doorway or the walls', !touch.length, touch.slice(0, 8).join(', '));
check('with a doorway of its own to open', !doors.length, doors.join(', '));
check('an outline at it to land on', !marks.length, marks.join(', '));
check('and the clamps hold her on her stand there', !docked.length, docked.join(', '));

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
