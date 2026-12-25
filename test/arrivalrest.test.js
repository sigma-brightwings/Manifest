/* arrivalrest.test.js - the deck is handed over on the rail, not after it
 * (2026-12-22).
 *
 *     node test/arrivalrest.test.js
 *
 * Astra: "the exterior of the ship in berth lands and a concourse just
 * appears around it". The rail draws her in through the station MODEL's
 * bay, and the walking deck's hangar used to replace it in the one frame
 * dockShip ran. main.js restingArrivalPort now hands the view over while
 * she is still on the rail: once she is at rest where she will be docked,
 * with the outer doors shut behind her. That is only the same room if two
 * things hold, and this pins both, at every berth of every orbital model:
 *
 *   1. dockShip parks her exactly where the rail ends (the deck is drawn
 *      in her frame - main.js hangarFrame - so a park point a metre off the
 *      rail's end would move the room under her the moment she docks);
 *   2. on a straight berth she is at that end pose, with the outer doors
 *      sealed, for the whole of the last leg, so the hand-over has a
 *      window to happen in before the rail ends.
 *
 * A berth reached through a heavy bay rides on to the end of its transfer
 * and is only checked for (1): it hands over where it always did.
 * Whether it LOOKS seamless is a playtest; this proves it can be. */
var pass = 0, fail = 0;
function check(n, c, d) { if (c) pass++; else { fail++; console.log('  FAIL  ' + n + (d ? '   ' + d : '')); } }

global.window = global;
var V = require('../src/vec3.js');
require('../src/rng.js');
require('../src/kepler.js');
require('../src/economy.js');
var Gen = require('../src/generate.js');
var Sim = require('../src/sim.js');
require('../src/hulls.js');
require('../src/ports.js');
var Render = require('../src/render.js');

var HELD = Render.PORT_HELD_BACK || {};
var MODELS = Object.keys(global.PortLib || {}).filter(function (id) {
  var e = global.PortLib[id];
  return e && e.kind === 'orbital' && e.anchors && e.anchors.berths &&
         e.anchors.berths.length && !HELD[id] && !e.entrances && !/-site-[sml]$/.test(id);
});

console.log('--- where the rail ends is where she is docked ---');
(function () {
  var sys = Gen.generateSystem('arrival-sweep');
  var station = (sys.ports || []).filter(function (p) { return !p.surface && !p.seaPlatform; })[0];
  check('there is a station to fly into', !!station);
  if (!station) return;
  var n = 0, worstPark = 0, worstTurn = 0, straight = 0, restBad = 0, sealBad = 0;
  MODELS.forEach(function (m) {
    Render.assignPort('orbital', m);
    var nb = (Gen.modelledBerths(station) || []).length;
    for (var i = 0; i < nb; i++) {
      var total = Sim.arrivalTotal(station, i);
      var ship = { cls: 'courier', dryMass: 80, pos: V.zero(), vel: V.zero(),
                   fwd: { x: 1, y: 0, z: 0 }, up: { x: 0, y: 1, z: 0 }, right: { x: 0, y: 0, z: 1 } };
      /* She may still be coming round on the stand when the rail stops
       * (2026-12-24, Sim.railPlan): the ride ends when that has. */
      var end = Sim.shipArrivalPose(ship, station, sys, 0, i, Sim.arrivalRideTime(ship, station, i));
      if (!end) continue;
      n++;
      ship.pos = V.clone(end.pos); ship.fwd = end.fwd; ship.up = end.up; ship.right = end.right;
      Sim.dockShip(ship, station, sys, 0, i);
      worstPark = Math.max(worstPark, V.dist(ship.pos, end.pos) * 1000);
      worstTurn = Math.max(worstTurn, Math.acos(Math.max(-1, Math.min(1, V.dot(ship.fwd, end.fwd)))) * 180 / Math.PI);
      if (Gen.berthRoute && Gen.berthRoute(station, i)) continue;
      /* The last leg, sampled: at rest on the end pose, doors sealed. */
      straight++;
      var legs = Sim.legsFor ? Sim.legsFor(station, i) : null;
      var last = legs && legs.length ? legs[legs.length - 1].dur : 2;
      for (var k = 0; k <= 8; k++) {
        var el = total - last + last * k / 8 * 0.999;
        var q = Sim.shipArrivalPose(ship, station, sys, 0, i, el);
        if (!q) { restBad++; continue; }
        if (V.dist(q.pos, end.pos) * 1000 > 0.05) restBad++;
        if (!(q.gates && q.gates.apron >= 0.999)) sealBad++;
      }
    }
  });
  console.log('  ' + n + ' berths; worst park ' + worstPark.toFixed(3) + ' m, ' + worstTurn.toFixed(2) +
              ' deg off the rail; ' + straight + ' straight');
  check('berths were measured', n > 100, n);
  check('dockShip parks her within 5 cm of the rail\'s end', worstPark <= 0.05, worstPark.toFixed(3) + ' m');
  check('and facing the way the rail left her', worstTurn < 0.5, worstTurn.toFixed(2) + ' deg');
  check('straight berths were measured', straight > 0, straight);
  check('on a straight berth she is at rest through the last leg', restBad === 0, restBad + ' samples off');
  check('with the outer doors sealed behind her', sealBad === 0, sealBad + ' samples open');
})();

console.log('\n' + pass + ' ok, ' + fail + ' FAIL');
if (fail) process.exit(1);
