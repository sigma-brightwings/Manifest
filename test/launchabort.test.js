/* launchabort.test.js — leaving a ground port: U asks for launch, and the
 * gear aborts it (2026-12-21).
 *
 *     node test/launchabort.test.js
 *
 * Astra, 2026-12-20: "requesting to be taken to the launch bay also grants
 * launch clearance, and allows for using the landing gear to abort the
 * launch". Boots the real main.js (headless-boot.js) and puts the player in
 * a berth at Harrow Hold, kawartha's first ground port with a car, with no
 * launch clearance held:
 *   - U starts the exit-pad transfer, asking for launch on the way;
 *   - Shift+G on the car turns the ride round where she is (no jump in the
 *     port's frame), and she is docked back in with no citation;
 *   - U again; stood on the launch pad, Shift+G brings her back down;
 *   - in flight away from any port, Shift+G is still the gear;
 *   - a wanted pilot's U is refused with the port's reason, still docked.
 * Fails without the change: the first U stopped at "The doors are shut".
 */
var H = require('./headless-boot.js');
var V = require('../src/vec3.js');
var pass = 0, fail = 0;
function check(n, c, d) {
  if (c) { pass++; console.log('  ok   ' + n + (d ? '   ' + d : '')); }
  else { fail++; console.log('  FAIL  ' + n + (d ? '   ' + d : '')); }
}
function run(cond, n) { for (var i = 0; i < n && !cond(); i++) H.frame(50); return cond(); }

H.start('kawartha');
var G = H.G, Sim = H.W.Sim, Combat = H.W.Combat;
var port = G.sys.ports.filter(function (p) {
  return p.surface && p.docking && !p.seaPlatform && Sim.arrivalPath(p, 0);
})[0];
check('the start system has a ground port with a car', !!port, port && port.name);
if (!port) { console.log('\n' + pass + ' passed, ' + fail + ' failed'); process.exit(1); }

function berthHere() {
  if (G.ship.docked) Sim.undockShip(G.ship, G.sys, G.t, 0.003);
  G.ship.arrival = null; G.ship.padHold = null; G.ship.landed = false; G.ship.landedAt = null;
  Sim.dockShip(G.ship, port, G.sys, G.t);
  G.ship.launchOk = null;
  G.wasDocked = true;
  H.frame(16);
}
function rel() { return V.sub(G.ship.pos, Sim.bodyState(port, G.sys, G.t).pos); }
var citedBefore = JSON.stringify(G.wanted || {});

console.log('--- U asks for launch ---');
berthHere();
check('docked at ' + port.name + ' with no launch clearance', G.ship.docked === port.id && !Combat.launchCleared(G, port));
H.key('u');
check('U starts the car out (the transfer, run backwards)', !!(G.ship.arrival && G.ship.arrival.reverse),
      JSON.stringify(G.message || ''));
check('and the launch was granted on the way', Combat.launchCleared(G, port));

console.log('--- Shift+G on the car ---');
run(function () { return G.t - G.ship.arrival.at > 4; }, 400);
var a = rel();
H.key('G', true);
var b = rel();
check('the ride turns round', !!(G.ship.arrival && !G.ship.arrival.reverse));
check('where she is: nothing jumps', V.dist(a, b) * 1000 < 0.01, (V.dist(a, b) * 1000).toFixed(4) + ' m');
H.frame(16);
check('and the next frame moves her by a frame\'s worth', V.dist(b, rel()) * 1000 < 5,
      (V.dist(b, rel()) * 1000).toFixed(3) + ' m');
check('launch handed back, cleared back in', !Combat.launchCleared(G, port) && Combat.isCleared(G, port));
run(function () { return !!G.ship.docked; }, 2000);
check('docked back at ' + port.name, G.ship.docked === port.id);
check('with no citation for it', JSON.stringify(G.wanted || {}) === citedBefore && !G.fugitive);
check('and the clearance spent on arrival', !Combat.isCleared(G, port));

console.log('--- Shift+G on the pad ---');
H.key('u');
check('U again starts the car', !!(G.ship.arrival && G.ship.arrival.reverse));
run(function () { return !G.ship.arrival && !G.ship.padHold; }, 4000);
check('set down on the launch pad', G.ship.landed && G.ship.landedAt && G.ship.landedAt.pad === port.id);
H.key('G', true);
check('Shift+G on the pad starts the ride back down', !!(G.ship.arrival && !G.ship.arrival.reverse) && !G.ship.landed);
run(function () { return !!G.ship.docked; }, 2000);
check('docked back at ' + port.name + ', whole', G.ship.docked === port.id && !G.ship.crashed && G.ship.hullHp > 0);

console.log('--- elsewhere the gear is the gear ---');
Sim.undockShip(G.ship, G.sys, G.t, 0.003);
G.ship.arrival = null; G.ship.padHold = null; G.ship.landed = false; G.ship.landedAt = null;
G.ship.departed = null;
G.ship.pos = V.add(G.ship.pos, { x: 5000, y: 0, z: 0 });
var gear0 = !!G.ship.gear;
H.key('G', true);
check('free flight: Shift+G toggles the gear, no ride', !!G.ship.gear !== gear0 && !G.ship.arrival);

console.log('--- refused ---');
berthHere();
G.wanted = G.wanted || {};
G.wanted[port.faction || 'civil'] = 1e9;
H.key('u');
check('a wanted pilot stays docked', G.ship.docked === port.id && !G.ship.arrival);
check('and is told why', /DENIED/.test(JSON.stringify(G.message || '')), JSON.stringify(G.message || ''));

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
