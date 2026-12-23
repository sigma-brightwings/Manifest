/* wing.test.js - the rules of a fleet ship flying with you (2026-12-23).
 *
 * Astra: "they should fly beside you, and either above, behind or
 * alongside, flying in formation that the ship attempts to keep,
 * regardless of pilot maneuvering", and "Under the "Fleet" tab, there
 * should be a frame called "Formations" - there are a few to choose from
 * but basically you can tell it how far off the ship to maintain distance
 * so we don't have any kersploded ships because of a slipspace aperture
 * opening amidships."
 *
 * wing.js holds the rules, a ship at a time; this pins them with no frame
 * run. wingplay.test.js flies them in the whole game.
 *   1. the five formations, their slots, and the least safe distance.
 *
 *     node test/wing.test.js
 */
'use strict';
var T = require('./wing-helpers.js');
var H = T.H, G = T.G, Wing = global.Wing, Combat = global.Combat, Save = global.Save;
var pass = 0, fail = 0;
function check(n, c, d) {
  if (c) { pass++; console.log('  ok   ' + n + (d !== undefined ? '   ' + d : '')); }
  else { fail++; console.log('  FAIL  ' + n + (d !== undefined ? '   ' + d : '')); }
}
H.start();

console.log('\n1. formations, slots and the least safe distance');
check('wing.js is loaded', !!Wing);
if (!Wing) { console.log('\n' + pass + ' passed, ' + (fail) + ' failed'); process.exit(1); }
check('five formations, in the order the frame lists them',
      Wing.FORMATIONS.map(function (f) { return f.id; }).join() === 'astern,abeam-s,abeam-p,above,echelon');
check('each has a name a pilot would use',
      Wing.FORMATIONS.map(function (f) { return f.name; }).join('|') ===
      'Astern|Abeam, starboard|Abeam, port|Above|Echelon');
check('each direction is a unit vector', Wing.FORMATIONS.every(function (f) {
  return Math.abs(Math.hypot(f.dir[0], f.dir[1], f.dir[2]) - 1) < 1e-9;
}));
check('at most three on your wing', Wing.MAX === 3);
check('a Talon behind a Talon: 0.2 km', Wing.leastKm('talon', 'talon') === 0.2, Wing.leastKm('talon', 'talon'));
check('a Capital with a Carrier in the formation: 1.4 km', Wing.leastKm('capital', 'carrier') === 1.4,
      Wing.leastKm('capital', 'carrier'));
var ids = Object.keys(Combat.HULLS), bad = [];
ids.forEach(function (a) { ids.forEach(function (b) {
  var L = Wing.leastKm(a, b), need = 3.8 * Wing.hullLenKm(a) + 0.5 * Wing.hullLenKm(b);
  if (!(L >= need && L >= 0.2 && Math.abs(L * 10 - Math.round(L * 10)) < 1e-9)) bad.push(a + '/' + b + '=' + L);
}); });
check('every hull pair (' + ids.length * ids.length + '): the least clears her rift and the biggest hull, in tenths',
      !bad.length, bad.slice(0, 4).join(' '));
check('a hull the table does not know is a 25 m hull', Wing.hullLenKm('nosuch') === 0.025);
check('second ship astern at 2 km sits 4 km back', Wing.slotOff('astern', 1, 2).join() === '0,0,-4',
      Wing.slotOff('astern', 1, 2).join());
var ech = Wing.slotOff('echelon', 0, 1);
check('echelon is astern and to starboard', ech[0] > 0 && ech[2] < 0 && ech[1] === 0, ech.join());
check('above is up', Wing.slotOff('above', 0, 3).join() === '0,3,0');
check('port is the other side from starboard',
      Wing.slotOff('abeam-p', 0, 2)[0] === -2 && Wing.slotOff('abeam-s', 0, 2)[0] === 2);
check('an unknown formation has no slot', Wing.slotOff('vee', 0, 2) === null);

var g = { ship: { hullId: 'talon' }, fleet: [] };
check('a career with no setting flies astern at 2 km',
      Wing.formation(g).id === 'astern' && Wing.formation(g).keepKm === 2);
check('reading the setting writes nothing', g.formation === undefined);
check('with nobody following, the least is the floor', Wing.leastFor(g) === 0.2);
var set = Wing.setFormation(g, 'above', 0.01);
check('keep-off cannot go under the least', set.ok && set.formation.keepKm === Wing.leastFor(g), set.formation && set.formation.keepKm);
check('the choice is on the career', g.formation.id === 'above' && g.formation.keepKm === 0.2);
check('nor over 20 km', Wing.setFormation(g, 'above', 99).formation.keepKm === 20);
check('it moves in tenths', Wing.setFormation(g, 'above', 2.34).formation.keepKm === 2.3);
var no = Wing.setFormation(g, 'vee', 2);
check('an unknown formation is refused with a reason', !no.ok && no.why === 'no such formation', no.why);
check('and the refused one changes nothing', g.formation.id === 'above' && g.formation.keepKm === 2.3);
/* Followers raise the least: a Capital on the wing of a Talon. */
g.fleet = [{ id: 'a', hullId: 'capital', follow: { t0: 5 } }, { id: 'b', hullId: 'talon', follow: { t0: 2 } },
           { id: 'c', hullId: 'mule' }];
check('followers are the ships told to follow, oldest order first',
      Wing.followers(g).map(function (r) { return r.id; }).join() === 'b,a');
check('the least is the worst of them against the biggest hull in the formation',
      Wing.leastFor(g) === Wing.leastKm('capital', 'capital'), Wing.leastFor(g));

console.log('\n   the setting is saved');
G.formation = null;
Wing.setFormation(G, 'echelon', 3.5);
var wire = JSON.parse(JSON.stringify(Save.snapshot(G)));
check('the save carries it', wire.formation && wire.formation.id === 'echelon' && wire.formation.keepKm === 3.5);
G.formation = null;
Save.restore(G, wire, { enterSystem: G.enterSystem });
check('the setting survives a save and a load', G.formation && G.formation.id === 'echelon' && G.formation.keepKm === 3.5);
var old = JSON.parse(JSON.stringify(wire)); delete old.formation;
var threw = null;
try { Save.restore(G, old, { enterSystem: G.enterSystem }); } catch (e) { threw = e; }
check('an older save loads with none, and flies the default', !threw && G.formation === null &&
      Wing.formation(G).id === 'astern', threw && threw.message);
/* CLAUDE.md doctrine 4: additive fields, never a new save version. 6 is
 * what master writes (save.js VERSION); a build that bumps it locks every
 * existing career out. */
check('the save version is still 6', wire.v === 6, wire.v);

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
