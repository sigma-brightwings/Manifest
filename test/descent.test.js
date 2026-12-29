/* descent.test.js - braking a re-entry to a stop over its target (2026-12-29).
 *
 *     node test/descent.test.js
 *
 * On every world with ground in two systems: from orbit, through the planned
 * burn, down the pilot in descent.js, to a stop over the place. */
'use strict';
global.window = global.window || global;
require('../src/vec3.js'); require('../src/rng.js'); require('../src/kepler.js'); require('../src/economy.js');
var Gen = require('../src/generate.js');
require('../src/rings.js');
var Sim = require('../src/sim.js'), Re = require('../src/reentry.js'), D = require('../src/descent.js'), V = global.V;
var pass = 0, fail = 0;
function check(n, c, d) {
  if (c) { pass++; if (!/^ /.test(n)) console.log('  ok   ' + n + (d ? '   ' + d : '')); }
  else { fail++; console.log('  FAIL  ' + n + (d ? '   ' + d : '')); }
}
function ready(b, sys, inc) {
  var s = Sim.circularOrbit(b, sys, 1000, Math.max(b.radius * 0.3, b.atmosphere ? b.atmosphere.top * 1.3 : 0), inc, 0.7);
  s.thrusterFuel = 50; s.maxAccel = 0.0189; s.hullHp = 100;
  return s;
}
console.log('--- every world it can plan a way down to ---');
['b2', 'polar-sweep'].forEach(function (seed) {
  var sys = Gen.generateSystem(seed), n = 0, hot = 0, far = 0, bad = 0;
  sys.bodies.filter(function (b) { return (b.kind === 'planet' || b.kind === 'moon') && Re.hasGround(b); }).forEach(function (b) {
    var s = ready(b, sys, 0.6), tg = { body: b.id, lat: -0.4, lon: 2 }, p = Re.plan(s, sys, 1000, tg);
    if (p.why) return;
    var np = Sim.nodePlan(s, sys, 1000, Sim.makeNode(p.t, p.dv), { maxSteps: 20000 });
    var e = Re.burnt(s, sys, np), r = D.plan(s, sys, e.t, e.pos, e.vel, b, tg);
    n++;
    check(' ' + seed + ' ' + b.name, r.ok, r.why);
    if (!r.ok) { bad++; return; }
    hot = Math.max(hot, r.heat);
    /* The same pilot again, step by step, looking at the ship herself. */
    var g = Sim.makeShip(e.pos, e.vel), st = D.begin(b, tg, r.stop), t = e.t, most = 0;
    g.mass = Sim.shipMass(s); g.dragArea = s.dragArea;
    for (var i = 0; i < 40000 && st.phase !== 'hold'; i++) {
      var a = D.command(st, g, sys, t, s.maxAccel), h = st.phase === 'coast' ? 2 : 0.4;
      most = Math.max(most, a ? V.len(a) : 0);
      g.thrust = a || V.zero(); Sim.stepShip(g, sys, t, h); t += h;
    }
    var spot = Sim.landSpot(b, sys, t, g.pos), off = Re.apart(b, spot, tg), v = V.dist(g.vel, Sim.surfaceVelocity(b, g.pos, sys, t));
    far = Math.max(far, off);
    check(' ' + seed + ' ' + b.name + ' stopped over it', st.phase === 'hold' && off < 0.2 && v < 0.01 &&
          Math.abs(V.dist(g.pos, Sim.bodyPosition(b, sys, t)) - b.radius - D.HOLD) < 0.2, off.toFixed(3) + ' km off, ' + (v * 1000).toFixed(1) + ' m/s');
    check(' ' + seed + ' ' + b.name + ' within her engine', most <= s.maxAccel * 1.000001);
  });
  check(seed + ': ' + n + ' worlds, each stopped over the target', n > 8 && bad === 0, 'worst ' + (far * 1000).toFixed(0) + ' m off, hottest ' + hot.toFixed(0) + '% of the limit');
});

console.log('--- where it cannot, it says why ---');
var sys = Gen.generateSystem('b2'), w = sys.bodies.filter(function (b) { return b.kind === 'planet' && Re.hasGround(b) && b.atmosphere; })[0];
var s = ready(w, sys, 0.6), tg = { lat: 0.2, lon: 1 };
s.maxAccel = w.mu / (w.radius * w.radius);
check('an engine that cannot hold her up', /too weak/.test(D.plan(s, sys, 0, s.pos, s.vel, w, tg).why));
s.maxAccel *= 1.3;
var bp = Sim.bodyState(w, sys, 0), up = V.norm(Sim.surfaceOffset(w, { lat: 0.2, lon: 1.0, elevation: 0 }, 0).pos);
var late = V.add(bp.pos, V.scale(up, w.radius + 40)), r = D.plan(s, sys, 0, late, V.add(bp.vel, V.scale(up, -5)), w, tg);
check('too late to brake', !r.ok && r.why.length > 10, r.why);

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
