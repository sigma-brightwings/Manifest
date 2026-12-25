/* berthrefusal.test.js — a port that says yes has a bay that takes her.
 *
 *     node test/berthrefusal.test.js
 *
 * Two places used to decide whether a hull goes in a station's bay, and they
 * asked different things. Sim.berthFitsHull (what Combat.dockRefusal turns a
 * ship away on) asked only whether a bay's box is big enough. Sim.assignBerth
 * (which bay she is put in) also asked whether the bay can be flown to and
 * whether there is room round her where she parks. At a Syndicate large yard
 * between 1.2600 and 1.2628 km the big bays pass the first and miss the
 * second by centimetres, so the port said yes to a 300 m Carrier and then
 * parked her in a bay 111 m long.
 *
 * At 275 m (2026-12-24, the one-lift Carrier) she fits the big bays' room
 * there: her own gap, where the box passes and the room does not, is lower,
 * at 1.10 to 1.1575 km, so that is where her refusal is asked.
 *
 * So this asks both, of the big hulls, at a run of sizes through the gap and
 * well below it, where the gap is widest, rather than at the few sizes the
 * generator happened to roll. The Syndicate's yards are where it opened; a
 * civil yard, a ring and a cradle stand beside them. berths.test.js puts the
 * same question to every hull at every station. */
global.window = global.window || global;
require('../src/vec3.js');
require('../src/economy.js');
require('../src/generate.js');
var Sim = require('../src/sim.js');
require('../src/hulls.js');
require('../src/ports.js');
var Render = require('../src/render.js');
var Combat = require('../src/combat.js');

var pass = 0, fail = 0;
function check(n, c, d) { if (c) { pass++; console.log('  ok    ' + n); } else { fail++; console.log('  FAIL  ' + n + (d ? '   ' + d : '')); } }

function yard(radius) {
  return { id: 'refusal', name: 'Refusal Yard', kind: 'station', type: 'station', surface: false,
           radius: radius, docking: true, market: { role: 'shipyard' } };
}
function hull(id) { return { hullId: id, dryMass: Combat.HULLS[id].mass || 80 }; }

var MODELS = ['yard-syn-l', 'yard-syn-m', 'yard-l', 'ring-l', 'cradle-navy-l'].filter(function (m) { return global.PortLib[m]; });
var HULLS = ['talon', 'tanker', 'leviathan', 'capital', 'crawler', 'carrier'].filter(function (h) { return Combat.HULLS[h]; });
check('the stations and hulls this is about are in the libraries', MODELS.length === 5 && HULLS.length === 6,
      MODELS.join() + ' / ' + HULLS.join());

var SIZES = [];
for (var r = 0.75; r < 1.5; r *= 1.01) SIZES.push(r);
SIZES.push(1.1560, 1.1574, 1.2601, 1.2626, 3, 6.7);

var wrong = [], asked = 0, turned = 0, none = [];
MODELS.forEach(function (model) {
  Render.assignPort('shipyard', model);
  HULLS.forEach(function (h) {
    var ship = hull(h), need = Sim.hullBox(ship);
    SIZES.forEach(function (R) {
      var port = yard(R), boxes = Sim.berthBoxes(port);
      if (Render.portModelFor(port) !== model) { none.push(model); return; }
      asked++;
      if (!Sim.berthFitsHull(ship, port)) { turned++; return; }
      var i = Sim.assignBerth(ship, port);
      if (!Sim.boxFits(need, boxes[i])) wrong.push(h + ' let in at ' + model + ' ' + R.toFixed(4) + ' km and given berth ' + i);
    });
  });
  if (model === 'yard-syn-l') {
    /* What the pilot is told, by the same door every refusal goes through. */
    var G = { ship: hull('carrier'), standing: {}, wanted: {} };
    /* Her gap at 275 m: the big bays' box takes her at 1.156 km, and
     * their room does not. */
    var gapBox = Sim.berthBoxes(yard(1.156)).some(function (b) { return Sim.boxFits(Sim.hullBox(G.ship), b); });
    check('at 1.156 km a large bay\'s box would take the Carrier', gapBox);
    var no = Combat.dockRefusal(G, yard(1.156)), yes = Combat.dockRefusal(G, yard(1.16));
    check('a Carrier is turned away as too big where the large bays have no room round her',
          !!no && no.why === 'toobig', JSON.stringify(no));
    check('and taken a few metres of station later, in a large bay', !yes &&
          Sim.boxFits(Sim.hullBox(G.ship), Sim.berthBoxes(yard(1.16))[Sim.assignBerth(G.ship, yard(1.16))]), JSON.stringify(yes));
    G.ship = hull('capital');
    check('a Capital still docks at the smallest one there is', !Combat.dockRefusal(G, yard(1.2601)),
          JSON.stringify(Combat.dockRefusal(G, yard(1.2601))));
  }
  if (Render.evictPortModelsExcept) Render.evictPortModelsExcept([]);
});
Render.assignPort('shipyard', null);

check('every size was measured on the station it names', none.length === 0, none.length + ' were not');
check('a port that takes a hull has a bay that takes her', wrong.length === 0,
      wrong.length + ' of ' + asked + ': ' + wrong.slice(0, 3).join('; '));
check('and only some were turned away', turned > 0 && turned < asked / 3, turned + ' of ' + asked);

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
