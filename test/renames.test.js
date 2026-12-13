/* renames.test.js - the Kestrel became two birds (2026-12-12).
 *
 *     node test/renames.test.js
 *
 * Astra: "change the name of the kestrel to a different bird in the game and
 * the model file." Elite Dangerous added a Kestrel Mk II, so the L hull is now
 * the Peregrine and the radar seeker (whose icon model was con_kestrel) is the
 * Goshawk. Both were saved as the bare id 'kestrel'.
 *
 * What this holds:
 *   - THE NEW NAMES ARE LIVE and the old ids are gone from both tables;
 *   - THE GOSHAWK HAS ITS MODEL under its new name;
 *   - AN OLD SAVE COMES BACK RIGHT: a Kestrel hull returns as a Peregrine,
 *     Kestrel rounds in the racks return as Goshawks, and a save with no
 *     Kestrel in it is not touched at all.
 */
global.window = global.window || global;
require('../src/vec3.js');
require('../src/economy.js');
require('../src/generate.js');
require('../src/sim.js');
require('../src/hulls.js');
var C = require('../src/combat.js');
require('../src/itemmodels.js');
require('../src/save.js');
var S = global.Save;

var pass = 0, fail = 0;
function check(n, c, d) {
  if (c) { pass++; console.log('  ok   ' + n + (d ? '   ' + d : '')); }
  else { fail++; console.log('  FAIL  ' + n + (d ? '   ' + d : '')); }
}

check('the Peregrine is a hull', !!C.HULLS.peregrine && C.HULLS.peregrine.name === 'Peregrine Multirole');
check('the Goshawk is a missile', !!C.MISSILES.goshawk && C.MISSILES.goshawk.name === 'Goshawk radar seeker');
check('no Kestrel left in either table', !C.HULLS.kestrel && !C.MISSILES.kestrel);
check('the Goshawk has its model', !!global.ItemModels.con_goshawk && !global.ItemModels.con_kestrel);

var old = {
  ship: { hullId: 'kestrel', missileId: 'kestrel', racks: { kestrel: { id: 'kestrel', n: 4 }, hawk: { id: 'hawk', n: 2 } } },
  fleet: [{ hullId: 'kestrel', name: 'Grey Kestrel' }],
  seenItems: { kestrel: 1, hawk: 1 },
  meta: { hull: 'kestrel' }
};
S.migrateRenames(old);
check('an old Kestrel hull comes back a Peregrine', old.ship.hullId === 'peregrine' && old.fleet[0].hullId === 'peregrine' && old.meta.hull === 'peregrine');
check('Kestrel rounds come back Goshawks', old.ship.missileId === 'goshawk' && old.ship.racks.goshawk && old.ship.racks.goshawk.id === 'goshawk' && !old.ship.racks.kestrel);
check('other rounds are left alone', old.ship.racks.hawk.id === 'hawk' && old.ship.racks.hawk.n === 2);
check('a ship NAMED Kestrel keeps her name', old.fleet[0].name === 'Grey Kestrel');
check('a seen Kestrel marks both new names', old.seenItems.peregrine === 1 && old.seenItems.goshawk === 1 && !old.seenItems.kestrel);

var clean = { ship: { hullId: 'talon', racks: { hawk: { id: 'hawk', n: 2 } } }, seenItems: { hawk: 1 } };
var before = JSON.stringify(clean);
S.migrateRenames(clean);
check('a save with no Kestrel is not touched', JSON.stringify(clean) === before);

console.log('');
console.log(pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
