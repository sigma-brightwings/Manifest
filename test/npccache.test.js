/* npccache.test.js — the people met are not all kept forever (2026-12-22).
 *
 *     node test/npccache.test.js
 *
 * Astra, of the Crawler: "anything that will speed up the game ... is
 * something we want to do." Every body npcmodel.js builds carries its own
 * 512 x 512 skin, and every one ever built was kept for the session. Now
 * the cache holds the most recent NPC_KEEP and lets the oldest go; a body
 * asked for again is built again, the same. This holds the cache to its
 * size and the rebuilt body to the original.
 */
global.window = global.window || global;
['vec3', 'rng'].forEach(function (m) { require('../src/' + m + '.js'); });
var NM = require('../src/npcmodel.js');

var pass = 0, fail = 0;
function check(n, c, d) {
  if (c) { pass++; console.log('  ok   ' + n + (d ? '   ' + d : '')); }
  else { fail++; console.log('  FAIL  ' + n + (d ? '   ' + d : '')); }
}
var KEEP = NM.NPC_KEEP;
check('the cache has a size and says how full it is', KEEP > 16 && typeof NM.cached === 'function');

function same(a, b) {
  if (!a || !b || a.tris !== b.tris || a.pos.length !== b.pos.length) return false;
  for (var i = 0; i < a.pos.length; i++) if (a.pos[i] !== b.pos[i]) return false;
  for (i = 0; i < a.uv.length; i++) if (a.uv[i] !== b.uv[i]) return false;
  return JSON.stringify(a.look) === JSON.stringify(b.look) && a.height === b.height;
}

var first = NM.build('pilot', 'Ada Okafor', 'civ');
var held = first;                       // a person on a deck holds their body
check('a body builds', !!first && first.tris > 0);
check('asked for again at once, it is the same object', NM.build('pilot', 'Ada Okafor', 'civ') === first);

for (var i = 0; i < KEEP + 20; i++) NM.build('engineer', 'Crew ' + i, 'civ');
check('after ' + (KEEP + 21) + ' people the cache holds ' + KEEP, NM.cached() === KEEP, NM.cached() + ' held');
var again = NM.build('pilot', 'Ada Okafor', 'civ');
check('the first one was let go: asked for again, it is built again', again !== first);
check('and built the same: geometry, skin layout, look and height', same(again, first));
check('the person still holding the old body still has it, whole', held === first && held.tris === first.tris);

/* Recency, not age: a body asked for keeps its place. */
var keepMe = NM.build('engineer', 'Crew ' + (KEEP + 19), 'civ');
for (i = 0; i < KEEP - 1; i++) NM.build('medic', 'Ward ' + i, 'civ');
check('a body asked for recently survives a full cache turning over',
      NM.build('engineer', 'Crew ' + (KEEP + 19), 'civ') === keepMe);

/* people.js keeps the same rule; its bodies need the rig data, so only the
 * limit itself is held here (people.test.js covers what it builds). */
var People = require('../src/people.js');
check('people.js has the same kind of limit', People.PEOPLE_KEEP > 16 && typeof People.cached === 'function');

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
