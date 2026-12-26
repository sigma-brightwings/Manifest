/* wing-helpers.js - what the three wing tests share (2026-12-23).
 *
 * Not a test: it has no checks and is in no group. It boots the real game
 * (headless-boot.js) and builds the fleet ships the wing tests fly with,
 * the way a yard would have left them: crewed, fuelled, parked at a port.
 */
'use strict';
var H = require('./headless-boot.js');
var G = H.G;

function person(role, rating) { return global.Crew.make(role + rating, role, rating); }

/* A ship-shaped object, as Combat.initShip leaves one, on a named hull. */
function shipOf(hullId, crew) {
  var C = global.Combat, s = {};
  C.initShip(s);
  s.hullId = hullId || 'talon';
  var hull = C.HULLS[s.hullId];
  s.hullHp = hull.hullMax;
  s.fuel = hull.fuelCap; s.thrusterFuel = hull.thrusterCap;
  s.crew = crew === undefined ? [person('pilot', 3)] : crew;
  s.cargo = {}; s.fit = {};
  return s;
}

/* Parked at `portId` (default: where you are docked), at this star. */
function park(hullId, name, crew, portId) {
  var rec = global.Fleet.park(G, shipOf(hullId, crew), portId || G.ship.docked, name);
  var b = G.sys.byId[rec.port];
  rec.portName = b ? b.name : null;
  return rec;
}

function totalCargo(ship) {
  var n = 0;
  for (var k in (ship.cargo || {})) n += ship.cargo[k];
  return n;
}

/* THE SEAT OF A BIG SHIP (2026-12-25). In a small ship the fleet console
 * is beside the seat and F5's FLEET tab is the fleet desk (fleetdesk.js),
 * with the desk's keys. The tab these tests are about, where you choose a
 * ship and tell her to follow or hold, is what a ship with a fleet room
 * shows from her seat. So you fly one: the same ship in the same berth,
 * on a hull that has the room. */
var smallHull = null;
function bigSeat() {
  if (smallHull === null) smallHull = G.ship.hullId;
  G.ship.hullId = 'longhaul';
  if (global.Screens.fleetAtHand()) throw new Error('wing-helpers: the longhaul has a fleet console at hand; pick a hull with a fleet room');
}
/* And back to the hull you started in, whose console is at hand. */
function smallSeat() { if (smallHull !== null) G.ship.hullId = smallHull; }

/* The F5 SHIP screen, on its FLEET tab, drawn once. F5 toggles, so the
 * panel it opens is learnt the first time and only pressed for after. */
var shipPanel = null;
function fleetTab() {
  G.menu = null; G.title = null; G.market = null; G.analyser = null;
  if (shipPanel === null) { if (G.panel) G.panel = 0; H.key('F5'); shipPanel = G.panel; }
  else if (G.panel !== shipPanel) H.key('F5');
  G.shipTab = 'fleet';
  H.frame(16);
}

/* What the game has said since forget(). Read from the comms log (say()
 * writes every line there), not from G.message, which holds only the last
 * line of a frame that said several. seen() is kept for callers that pump
 * frames; it has nothing to do now. */
function seen() {}
function said(re) {
  var log = (G.msgLog || []).map(function (l) { return String(l.text); });
  if (G.message) log.push(String(G.message));
  return log.some(function (x) { return re.test(x); });
}
function forget() { G.msgLog = []; G.message = null; }

module.exports = { H: H, G: G, person: person, shipOf: shipOf, park: park, totalCargo: totalCargo,
                   fleetTab: fleetTab, bigSeat: bigSeat, smallSeat: smallSeat, said: said, forget: forget, seen: seen };
