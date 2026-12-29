/* reentry.test.js - aiming a re-entry at a place on the ground (2026-12-29).
 *
 *     node test/reentry.test.js
 *
 * The plan is checked by flying it, on a flight of this file's own: coast to
 * the light-up, hold the one direction at full thrust, then nothing, and see
 * where she meets the ground. */
'use strict';
global.window = global.window || global;
require('../src/vec3.js'); require('../src/rng.js'); require('../src/kepler.js'); require('../src/economy.js');
var Gen = require('../src/generate.js');
require('../src/rings.js');
var Sim = require('../src/sim.js'), Sv = require('../src/survey.js') || global.Survey, Re = require('../src/reentry.js');
var V = global.V; Sv = global.Survey || Sv;
var pass = 0, fail = 0;
function check(n, c, d) {
  if (c) { pass++; console.log('  ok   ' + n + (d ? '   ' + d : '')); }
  else { fail++; console.log('  FAIL  ' + n + (d ? '   ' + d : '')); }
}
function flown(ship, sys, t, p, body) {
  var g = Sim.makeShip(ship.pos, ship.vel), basis = Sim.nodePlan(ship, sys, t, Sim.makeNode(p.t, p.dv), { maxSteps: 20000 });
  g.mass = Sim.shipMass(ship); g.dragArea = ship.dragArea;
  var on = p.t - p.burn.duration / 2, off = on + p.burn.duration, tt = t;
  for (var n = 0; n < 60000; n++) {
    var h = Math.min(1.5, Sim.suggestedStep(g, sys, tt)), edge = tt < on ? on : tt < off ? off : Infinity;
    if (edge - tt > 1e-7) h = Math.min(h, edge - tt);
    g.thrust = tt >= on - 1e-7 && tt < off - 1e-7 ? V.scale(basis.dvVec, 1 / p.burn.duration) : V.zero();
    Sim.stepShip(g, sys, tt, h); tt += h;
    if (V.dist(g.pos, Sim.bodyPosition(body, sys, tt)) <= body.radius) {
      var s = Sim.landSpot(body, sys, tt, g.pos);
      return { lat: s.lat, lon: s.lon, t: tt };
    }
  }
  return null;
}

console.log('--- flown, it comes down on the target ---');
['polar-sweep', 'b2'].forEach(function (seed) {
  var sys = Gen.generateSystem(seed), worlds = sys.bodies.filter(function (b) { return b.kind === 'planet' && Re.hasGround(b); });
  [worlds.filter(function (b) { return b.atmosphere; })[0], worlds.filter(function (b) { return !b.atmosphere; })[0]].forEach(function (b) {
    if (!b) return;
    [[0.2, 0.1, 0.1, 1], [0.5, 1.2, -0.9, -2.6], [0.3, 0.6, 1.56, 0]].forEach(function (c) {
      var ship = Sim.circularOrbit(b, sys, 1000, Math.max(b.radius * c[0], b.atmosphere ? b.atmosphere.top * 1.3 : 0), c[1], 0.7);
      ship.thrusterFuel = 50;
      var tg = { body: b.id, lat: c[2], lon: c[3] }, p = Re.plan(ship, sys, 1000, tg);
      var f = p && !p.why ? flown(ship, sys, 1000, p, b) : null, off = f ? Re.apart(b, f, tg) : Infinity;
      check(b.name + (b.atmosphere ? ', through air' : ', no air') + ', ' + Re.label(b, c[2], c[3]), off < b.radius * 0.005,
            f ? off.toFixed(1) + ' km off on a radius of ' + b.radius.toFixed(0) + ', a ' + p.burn.duration.toFixed(0) + ' s burn' : p && p.why);
      if (p && !p.why) check('  with room to start the burn', p.t - p.burn.lead > 1020);
    });
  });
});

console.log('--- where there is no plan, it says why ---');
var sys = Gen.generateSystem('polar-sweep'), w = sys.bodies.filter(function (b) { return b.kind === 'planet' && Re.hasGround(b); })[0];
var giant = sys.bodies.filter(function (b) { return b.type === 'gasGiant' || b.type === 'iceGiant'; })[0];
var s0 = Sim.circularOrbit(w, sys, 0, w.radius * 0.4, 0.2, 0);
check('no such world', /not in this system/.test(Re.plan(s0, sys, 0, { body: 'nowhere', lat: 0, lon: 0 }).why));
if (giant) check('a giant has no ground', /no ground/.test(Re.plan(s0, sys, 0, { body: giant.id, lat: 0, lon: 0 }).why));
var fast = Sim.circularOrbit(w, sys, 0, w.radius * 0.4, 0.2, 0);
fast.vel = V.add(Sim.bodyVelocity(w, sys, 0), V.scale(V.sub(fast.vel, Sim.bodyVelocity(w, sys, 0)), 2));
check('not in orbit', /not in orbit/.test(Re.plan(fast, sys, 0, { body: w.id, lat: 0, lon: 0 }).why));
check('a path that goes round does not come down', Re.outlook(s0, sys, 0, w, null) === null);

console.log('--- X and Y are the survey map\'s ---');
[w, Object.assign({}, w, { rotation: { period: -80000, tilt: 0, phase: 0 } })].forEach(function (b, k) {
  var bad = 0;
  for (var cell = 0; cell < Sv.NCELL; cell += 1013) {
    var la = Math.floor(cell / Sv.LON_BINS), lo = cell % Sv.LON_BINS, X = k ? lo : Sv.LON_BINS - 1 - lo;
    var got = Re.parse('X ' + X + ' Y ' + (la - 89.5).toFixed(1), b);
    if (!got.ok || Sv.cellOfLatLon(got.lat, got.lon) !== cell) bad++;
    else if (Re.label(b, got.lat, got.lon).indexOf('X ' + X + ' ') !== 0) bad++;
  }
  check(k ? 'a world that turns backwards' : 'a world that turns the usual way', bad === 0, bad + ' wrong');
});

console.log('--- typed text is two numbers or nothing ---');
['120 -12.5', '120,-12.5', 'x120 y-12.5', ' X 120   Y \u221212.5\u00b0 ', '120; -12.5'].forEach(function (t) {
  var r = Re.parse(t, w); check(JSON.stringify(t), r.ok && Math.abs(r.lat * 180 / Math.PI + 12.5) < 1e-9);
});
['', '120', '361 0', '10 91', '10 -91', '-5 10', '1e2 5', 'NaN 3', '12 13 14', '<b>1</b> 2', '0x10 5', 'Infinity 0', null, {}, '1'.repeat(500)].forEach(function (t) {
  var r = Re.parse(t, w); check('refused, with why: ' + String(JSON.stringify(t)).slice(0, 24), !r.ok && r.why.length > 5);
});

console.log('--- a target read from a save ---');
check('a good one is kept', JSON.stringify(Re.clean({ star: 'a', body: 'b', lat: 0.5, lon: -1, name: 'P' })) === '{"star":"a","body":"b","lat":0.5,"lon":-1,"name":"P"}');
[null, 5, 'x', [], {}, { body: 'b', lat: 'a', lon: 0 }, { body: 'b', lat: NaN, lon: 0 }, { body: 'b', lat: 2, lon: 0 }, { body: 3, lat: 0, lon: 0 }, { body: 'b', lat: 0, lon: 1e9 }].forEach(function (o, i) {
  check('a bad one is dropped (' + i + ')', Re.clean(o) === null);
});
var long = Re.clean({ body: 'b', lat: 0, lon: 0, name: 'n'.repeat(5000), junk: 1 });
check('and only what it needs is kept', long.name.length === 60 && !('junk' in long));

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
