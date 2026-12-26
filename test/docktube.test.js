/* docktube.test.js - an L berth has no air in it, and is crossed by a tube.
 *
 *     node test/docktube.test.js
 *
 * Astra's design, 2026-12-25: L and XL ships dock by flying straight into the
 * L berth, which is open to space, and their crews cross to the station by the
 * tube that joins two ships for boarding. In the whole game, headless:
 *   - which berths have no air: the L berths that open on to space, and no
 *     other, and a small ship's berth is walked into as it always was;
 *   - a big ship docks and the station's tube runs out to her hatch, seals and
 *     fills by itself, along a line from its door up into her belly;
 *   - her hatch stays shut on it until then, and says why;
 *   - out of the airlock you are inside the station, at the berth's shut door,
 *     and its hatch brings you back to your own airlock;
 *   - nobody is put in the berth: not you, not a hand, not by the lift, and its
 *     door opens for nobody;
 *   - a game loaded with her docked has it out already, and leaving lets go.
 */
'use strict';
var H = require('./headless-boot.js');
var G = H.G, V = global.V, Sim = global.Sim, Gen = global.Gen, BT = global.BoardTube, R = global.Render, Walk = global.Walk, Combat = global.Combat;
var pass = 0, fail = 0;
function check(n, c, d) {
  if (c) { pass++; console.log('  ok   ' + n + (d !== undefined ? '   ' + d : '')); }
  else { fail++; console.log('  FAIL  ' + n + (d !== undefined ? '   ' + d : '')); }
}
function frames(secs) { for (var i = 0; i < Math.round(secs / 0.05); i++) H.frame(50); }
function until(fn, secs) { for (var i = 0; i < secs / 0.05; i++) { if (fn()) return true; H.frame(50); } return !!fn(); }
function said(re) { return re.test(String(G.message || '')); }

H.start('kawartha'); G.tutorial = null;
var ports = G.sys.ports.filter(function (p) { return p.docking && !p.surface && !p.seaPlatform && global.PortLib[R.portModelFor(p)]; });

console.log('--- which berths have no air ---');
var none = 0, air = 0, wrong = [];
ports.forEach(function (p) {
  for (var i = 0; i < Gen.bayGeometry(p).berths; i++) {
    var o = Gen.berthOffset(p, i), open = Sim.airlessBerth(p, i);
    if (open) none++; else air++;
    if (open && (Gen.berthRoute(p, i) || (o.cls ? o.cls !== 'L' : !o.large))) wrong.push(p.name + ' ' + i);
  }
});
check('the L berths that open on to space, and only those', none >= ports.length && air > none && !wrong.length, none + ' of ' + (none + air) + ' at ' + ports.length + ' stations');
check('no ground port has one', G.sys.ports.filter(function (p) { return p.surface; }).every(function (p) { return !Sim.airlessBerth(p, 0); }));

/* Set down at a berth, as if flown in this minute (`fresh`) or as a save has it. */
function dock(id, port, fresh) {
  var s = G.ship;
  G.walk = null; G.talk = null; G.aboard = null; G.message = ''; G.panel = 0;
  s.docked = null; s.dockOffset = null; s.landed = false; s.landedOn = null; s.arrival = null; s.tether = null;
  s.hullId = id; s.dryMass = Combat.HULLS[id].dryMass; s._deck = null; s._cockpit = null; s.airlock = null; s.lentBay = null;
  if (fresh) { s.pos = V.add(Sim.bodyPosition(port, G.sys, G.t), { x: 900, y: 0, z: 0 }); H.frame(50); }
  Sim.dockShip(s, port, G.sys, G.t);
  H.frame(50);
}
var port = ports[0], big = 'crawler';
function mainDeck() { var d = R.shipInterior(G.ship); return d.plan.decks ? d.plan.decks.main : d.plan; }
function use(kind) {
  var it = G.walk.plan.items.filter(function (q) { return q.kind === kind; })[0];
  if (!it) throw new Error('no ' + kind);
  G.walk.near = it; G.useNear(false);
  return it;
}

console.log('--- she docks, and the tube comes out to her ---');
dock(big, port, true);
var b = G.ship.dockOffset.berth, rig = G.dockTube();
check('a Crawler is in an L berth, and has a tube coming', Sim.airlessBerth(port, b) && rig && rig.run < 0.1, 'berth ' + (b + 1) + ' of ' + port.name);
frames(2);
var part = rig.run;
/* On your feet early, at the airlock's controls. */
G.startShipWalk('seat'); H.frame(50);
G.walk.plan = mainDeck(); G.walk.dy = 0;
use('hatch');
check('the airlock will not cycle out on to it yet, and says why', !(G.ship.airlock.cycle) && said(/tube is still running out/), G.message);
check('her ramp stays up: there is no air to lower it into', !G.ship.airlock.berth && G.ship.airlock.ramp === 0);
check('it is open in the time a boarding tube takes', until(function () { return BT.open(rig); }, 12) && part > 0.2 && part < 0.6);

console.log('--- across it, both ways ---');
G.walk.plan = mainDeck();
use('hatch');
check('the airlock cycles, and its hatch opens on to the tube', until(function () { return G.ship.airlock.hatch === 1; }, 30) && said(/station's tube/), G.message);
G.walk.plan = mainDeck();
use('ramp');
var plan = G.walk.plan, br = plan.bays && plan.bays[b], here = Walk.roomAt(plan, G.walk.x, G.walk.z);
check('down it, you are inside the station and not in the berth', !G.walk.ship && here && here.id === 'spine', here && here.id);
check('at that berth\'s door', br && Math.hypot(G.walk.x - br.door.at, G.walk.z - (br.door.z0 + br.door.z1) / 2) < 2.5);
frames(3);
check('which stays shut with you standing at it', br.door.shut && br.door.open === 0);
var it = br.hatchItem;
G.walk.yaw += Math.PI; frames(0.2);               // you step out with the door behind you
check('and her hatch is there to press', it.kind === 'mine' && !it.silent && /Boarding tube/.test(it.label) && G.walk.near === it, it.label);
G.useNear(false); H.frame(50);
check('back through it you are in your own airlock', G.walk && G.walk.ship && G.ship.airlock.side === 'out' && Walk.roomAt(G.walk.plan, G.walk.x, G.walk.z).kind === 'airlock');

console.log('--- where it runs ---');
G.startWalk(); H.frame(50);
plan = G.walk.plan; br = plan.bays[b];
var ln = G.dockTubeLine(br).map(function (p) { return p.map(function (q) { return q * 1000; }); }), end = ln[ln.length - 1];
check('from the lock\'s door', Math.abs(ln[0][0] - br.door.at) < 0.01 && Math.abs(ln[0][2] - (br.door.z0 + br.door.z1) / 2) < 0.01);
var q = Walk.hangarToShip(br.park, end[0], end[2]), L = R.hullLength(G.ship) * 1000, hm = R.hatchModel(G.ship);
check('along the deck and up to her hatch', ln.length === 4 && Math.abs(q.x - hm.hatch[0] * L) < 0.01 && Math.abs(q.z - hm.hatch[2] * L) < 0.01 && end[1] > ln[0][1] && end[1] < 80,
      'hatch ' + end[1].toFixed(1) + ' m over the deck, ' + Math.hypot(end[0] - ln[0][0], end[2] - ln[0][2]).toFixed(0) + ' m out');
var F = G.bayFrame(plan, b), up = V.sub(G.ship.pos, F.pos);
var at = V.add(G.ship.pos, V.add(V.add(V.scale(G.ship.right, hm.hatch[0] * L / 1000), V.scale(G.ship.up, hm.hatch[1] * L / 1000)), V.scale(G.ship.fwd, hm.hatch[2] * L / 1000)));
var drawn = V.add(F.pos, V.add(V.add(V.scale(F.right, end[0] * R.M), V.scale(F.up, end[1] * R.M)), V.scale(F.fwd, end[2] * R.M)));
check('which is where her hatch is drawn', V.dist(at, drawn) < 0.0015, (V.dist(at, drawn) * 1000).toFixed(2) + ' m apart');

console.log('--- nobody is put in there ---');
var lift = br.liftItem, arr = lift.arrive;
check('the lift lets you out on this side of the door', Walk.roomAt(plan, lift.x, lift.z).id === 'spine' && Walk.roomAt(plan, arr.x, arr.z).id === 'spine');
check('an empty L berth is sealed, and says so', plan.bays.every(function (r) { return !r.bay.airless || r.occ || (r.hatchItem.kind === 'airless' && /no air/.test(r.hatchItem.label)); }));
var scene = global.Npc.stationScene(plan, port, G.sys, { t: G.t, seed: 'kawartha', signed: [], offer: [] });
var inVac = scene.people.filter(function (p) { var r = p.post && Walk.roomAt(plan, p.post.x, p.post.z); return r && r.bay && r.bay.airless; });
check('nor does the port stand a hand in one', !inVac.length, inVac.map(function (p) { return p.role; }).join());

console.log('--- loaded, left, and a small ship ---');
dock(big, port, false);
G.ship = Object.assign({}, G.ship); G.ship.id = 'another'; H.frame(50);     // a save makes a ship of its own
check('a game loaded with her docked has it out already', BT.open(G.dockTube()));
Sim.undockShip(G.ship, G.sys, G.t, 0.003); H.frame(50);
check('leaving, there is none', G.dockTube() === null);
var small = null;
ports.some(function (p) { dock('talon', p, true); if (!Sim.airlessBerth(p, G.ship.dockOffset.berth)) small = p; return !!small; });
check('a small ship is in a berth with air in it, and no tube', !!small && G.dockTube() === null, small && small.name);
check('and her ramp comes down in it as before', until(function () { return G.ship.airlock && G.ship.airlock.berth && G.ship.airlock.ramp >= 1; }, 20));

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
