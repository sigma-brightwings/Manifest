/* rocklanded.test.js - the whole game, with the ship standing on a rock
 * (2026-12-12, asteroid drones and the grav-drive).
 *
 *     node test/rocklanded.test.js
 *
 * A rock that something stands on answers as a body (rockbody.test.js), so
 * ship.landedOn can now be a thing with no air, no surface map, no ports
 * and no ground to walk on. Every reader of landedOn was written for a
 * world. Pinned here, in the real main.js booted headless: two seconds of
 * frames standing on a rock raise nothing, she is still on it, the
 * scanner and the status page can be opened, and stepping off the ramp is
 * refused in words rather than putting a pilot on ground that is not there.
 */
'use strict';
var H = require('./headless-boot.js');
var G = H.G, V = global.V, Sim = global.Sim, Rings = global.Rings;
var pass = 0, fail = 0;
function check(n, c, d) {
  if (c) { pass++; console.log('  ok   ' + n + (d ? '   ' + d : '')); }
  else { fail++; console.log('  FAIL  ' + n + (d ? '   ' + d : '')); }
}
H.start(); G.tutorial = null;
for (var i = 0; i < 5; i++) H.frame(16);

/* The first rock in this system big enough to stand on. */
var field = null, idx = -1;
(G.sys.belts || []).forEach(function (b) {
  (b.fields || []).forEach(function (f) {
    if (field) return;
    for (var k = 0; k < f.count; k++) if (Rings.fieldMember(f, k, G.sys, G.t).size >= 0.1) { field = f; idx = k; return; }
  });
});
check('the starting system has a rock to stand on', !!field, field ? field.id + ':' + idx : 'none');
var body = Sim.rockBody(G.sys, field.id + ':' + idx);
var m = Rings.fieldMember(field, idx, G.sys, G.t), bs = Rings.rockBasis(m, G.t);
var s = G.ship;
s.docked = null; s.dockedAt = null; s.tether = null;
s.pos = V.add(m.pos, V.scale(bs.right, body.radius + 0.004)); s.vel = V.clone(m.vel);
s.landed = true; s.crashed = false; s.landedOn = body; s.landedAt = Sim.landSpot(body, G.sys, G.t, s.pos);
s.throttle = 0; s.thrust = false; G.aboard = null; G.walk = null; G.viewMode = 'cockpit';

var threw = null;
try { for (var f = 0; f < 120; f++) H.frame(16); } catch (e) { threw = e; }
check('two seconds standing on a rock raise nothing', !threw, threw ? String(threw.stack || threw).slice(0, 300) : '');
check('she is still landed on it', s.landed === true && s.landedOn === body && !s.crashed);
var c = Rings.fieldMember(field, idx, G.sys, G.t);
check('and within a few metres of its surface', Math.abs(V.dist(s.pos, c.pos) - body.radius) < 0.03,
      ((V.dist(s.pos, c.pos) - body.radius) * 1000).toFixed(1) + ' m');
check('moving with the rock', V.dist(s.vel, c.vel) < 0.01);

threw = null;
try {
  ['F2', 'F3', 'F4', 'F5', 'F6', 'F1'].forEach(function (k) { H.key(k); for (var q = 0; q < 10; q++) H.frame(16); });
  H.key('F3', true); for (var q2 = 0; q2 < 10; q2++) H.frame(16);
  G.panel = 0; H.frame(16);
} catch (e2) { threw = e2; }
check('every page opens while standing on a rock', !threw, threw ? String(threw.stack || threw).slice(0, 300) : '');

check('main.js says whether there is ground to walk on', typeof G.noGroundHere === 'function');
var why = G.noGroundHere(s);
/* 2026-12-13: a rock is walked now, while the drive holds you to it (rockstep.test.js). */
check('with nothing to hold you to the rock, stepping off is refused in words', typeof why === 'string' && /nothing would hold you/i.test(why), why);
var planet = G.sys.bodies.filter(function (b) { return b.kind === 'planet'; })[0];
check('a world is still ground', G.noGroundHere({ landed: true, landedOn: planet }) === null);
check('so is no landing at all', G.noGroundHere({ landed: false, landedOn: null }) === null);

threw = null;
try { s.throttle = 1; s.thrust = true; H.key('r'); for (var g = 0; g < 60; g++) H.frame(16); } catch (e3) { threw = e3; }
check('starting the drive on a rock raises nothing', !threw, threw ? String(threw.stack || threw).slice(0, 300) : '');

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
