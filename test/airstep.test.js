/* airstep.test.js - a fall through air comes down in the same place whatever
 * steps it is flown in (2026-12-29).
 *
 *     node test/airstep.test.js
 *
 * Sim.stepShip held the air where the world was when the step began, while
 * the ship went on a whole step beside a planet doing tens of km/s. The
 * longer the step, the further out her height, and a prediction flies steps
 * of seconds: where it said she would come down moved by hundreds of
 * kilometres with the step it was flown in. */
'use strict';
global.window = global.window || global;
require('../src/vec3.js'); require('../src/rng.js'); require('../src/kepler.js'); require('../src/economy.js');
var Gen = require('../src/generate.js');
require('../src/rings.js');
var Sim = require('../src/sim.js'), Re = require('../src/reentry.js'), V = global.V;
var pass = 0, fail = 0;
function check(n, c, d) {
  if (c) { pass++; console.log('  ok   ' + n + (d ? '   ' + d : '')); }
  else { fail++; console.log('  FAIL  ' + n + (d ? '   ' + d : '')); }
}
var n = 0;
['polar-sweep', 'b2', 'c3', 'kawartha'].forEach(function (seed) {
  var sys = Gen.generateSystem(seed);
  sys.bodies.filter(function (b) { return b.kind === 'planet' && b.atmosphere && Re.hasGround(b); }).slice(0, 2).forEach(function (b) {
    n++;
    /* Just above the air, going round and a little down. */
    var start = Sim.circularOrbit(b, sys, 0, b.atmosphere.top * 1.05, 0.3, 0.4), bs = Sim.bodyState(b, sys, 0);
    var up = V.norm(V.sub(start.pos, bs.pos)), v0 = V.len(V.sub(start.vel, bs.vel));
    start.vel = V.addScaled(start.vel, up, -v0 * 0.09);
    var ends = [4, 1, 0.2].map(function (step) {
      var g = Sim.makeShip(start.pos, start.vel);
      for (var t = 0; t < 20000;) {
        var p0 = V.sub(g.pos, Sim.bodyPosition(b, sys, t)), h0 = V.len(p0) - b.radius;
        Sim.stepShip(g, sys, t, step); t += step;
        var p1 = V.sub(g.pos, Sim.bodyPosition(b, sys, t)), h1 = V.len(p1) - b.radius;
        /* Where she crossed the ground, not where the step left her. */
        if (h1 <= 0) return Sim.landSpot(b, sys, t, V.add(Sim.bodyPosition(b, sys, t), V.addScaled(p0, V.sub(p1, p0), h0 / (h0 - h1))));
      }
      return null;
    });
    var far = ends[0] && ends[1] && ends[2] ? Math.max(Re.apart(b, ends[0], ends[2]), Re.apart(b, ends[1], ends[2])) : Infinity;
    check(b.name + ', in steps of 4 s, 1 s and 0.2 s', far < 15, far.toFixed(1) + ' km apart');
  });
});
check('there were worlds with air to fall through', n >= 4, n + '');
console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
