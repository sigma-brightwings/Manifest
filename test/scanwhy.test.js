/* scanwhy.test.js - an empty survey map says why (2026-12-27).
 *
 *     node test/scanwhy.test.js
 *
 * On the Crawler the survey was switched on, in orbit, and the map stayed
 * empty with nothing said. The recording was sound; the page was not. Held
 * here: Survey.idleWhy has a reason for every case in which the step maps
 * nothing and none when it maps, and the two never disagree.
 */
'use strict';
global.window = global.window || global;
var path = require('path'), ROOT = path.join(__dirname, '..');
['vec3', 'rng', 'slipspace', 'kepler', 'economy', 'generate', 'rings', 'sim', 'combat', 'hulls',
 'construction', 'weather', 'survey'].forEach(function (m) { require(path.join(ROOT, 'src', m + '.js')); });
var V = global.V, Sim = global.Sim, C = global.Combat, Sv = global.Survey, Gen = global.Gen;
var pass = 0, fail = 0;
function check(n, c, d) { if (c) { pass++; console.log('  ok   ' + n); } else { fail++; console.log('  FAIL ' + n + (d !== undefined ? '   ' + d : '')); } }

var sys = Gen.generateSystem('kawartha'), t = 5000;
var world = sys.bodies.filter(function (b) { return b.kind === 'planet'; })[1];
function shipOf() {
  var s = { hullId: 'heavytug', cargo: {}, credits: 5000, fittings: [] };
  C.initShip(s); Sim.refreshShip(s);
  s.fit[C.canFit(s, 'deepsurvey').key] = 'deepsurvey';
  return s;
}
function game(radii, o) {
  var s = shipOf(), at = Sim.bodyState(world, sys, t), r = world.radius * radii;
  s.pos = V.add(at.pos, { x: 0, y: 0, z: r });
  s.vel = V.add(at.vel, { x: Math.sqrt(world.mu / r), y: 0, z: 0 });
  s.docked = null; s.landed = null; s.silent = false; s.surveyOn = true; s.surveySpin = 1;
  Object.assign(s, o || {});
  return { ship: s, sys: sys, t: t, here: { id: 's0' } };
}
function maps(G) {
  Sv.step(G, sys, t, 1);
  return Object.keys(G.surveys || {}).some(function (k) { return G.surveys[k].cov > 0; });
}
var probe = game(1.5);
check('the test ship has a survey array', Sv.level(probe.ship) === 3, Sv.level(probe.ship));
[['in a low orbit', 1.5, {}, null],
 ['switched off', 1.5, { surveyOn: false }, /Shift\+M/],
 ['spinning up', 1.5, { surveySpin: 0.4 }, /spinning up/],
 ['docked', 1.5, { docked: { id: 'x' } }, /undock/],
 ['on the ground', 1.0, { landed: { id: 'x' } }, /from orbit/],
 ['too high', 3.4, {}, /too high over .* 3\.4 radii.* 3$/],
 ['far from anything', 4000, {}, /no world in reach/],
 ['running dark', 1.5, { silent: true }, /dark/]
].forEach(function (c) {
  var G = game(c[1], c[2]), did = maps(G), why = Sv.idleWhy(G, sys, t);
  if (c[3]) check(c[0] + ': maps nothing, and says why', !did && c[3].test(why), did + ' "' + why + '"');
  else check(c[0] + ': it maps, and gives no excuse', did && why === '', did + ' "' + why + '"');
});
console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
