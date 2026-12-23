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

/* What the game has said since forget(): say() writes G.message, so the
 * helper keeps every distinct line it sees there. Call seen() after
 * anything that might speak. */
var heard = [], last = null;
function seen() {
  if (G.message && G.message !== last) { last = G.message; heard.push(String(G.message)); }
}
function said(re) { seen(); return heard.some(function (s) { return re.test(s); }); }
function forget() { seen(); heard = []; }

module.exports = { H: H, G: G, person: person, shipOf: shipOf, park: park, totalCargo: totalCargo,
                   fleetTab: fleetTab, said: said, forget: forget, seen: seen };
