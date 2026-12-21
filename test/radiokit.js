/* radiokit.js — the fixture the FTL radio's test files share.
 *
 * Not a test (it has no .test.js name and belongs to no group): a real
 * galaxy, real systems out of the generator, a ship, and the handful of
 * helpers each of radiomail / radiocalls needs, so the three files build
 * their careers the same way and none of them carries a private copy.
 */
'use strict';
var path = require('path');
var SRC = path.join(__dirname, '..', 'src');
global.window = global;
['vec3', 'kepler', 'rng', 'economy'].forEach(function (m) { require(path.join(SRC, m + '.js')); });
var Gen = require(path.join(SRC, 'generate.js'));
var Galaxy = require(path.join(SRC, 'galaxy.js'));
var Sim = require(path.join(SRC, 'sim.js'));
var Combat = require(path.join(SRC, 'combat.js'));
require(path.join(SRC, 'missions.js'));
require(path.join(SRC, 'shiptrade.js'));
var Crew = require(path.join(SRC, 'crew.js'));
var Fleet = require(path.join(SRC, 'fleet.js'));
var Cap = require(path.join(SRC, 'captains.js'));
require(path.join(SRC, 'journal.js'));
var Hunters = require(path.join(SRC, 'hunters.js'));
require(path.join(SRC, 'fixer.js'));
require(path.join(SRC, 'comsats.js'));
var Save = require(path.join(SRC, 'save.js'));
var Radio = require(path.join(SRC, 'radio.js'));

var DAY = 86400;
var galaxies = {}, sysCache = {};
function galaxyFor(seed) { return galaxies[seed] || (galaxies[seed] = Galaxy.build(seed)); }
function systemFor(seed, star) {
  var k = seed + '|' + star.id;
  if (!sysCache[k]) {
    var g = galaxyFor(seed);
    sysCache[k] = Gen.generateSystem(star.seed, Galaxy.systemOpts(g, star));
    sysCache[k].starId = star.id;
  }
  return sysCache[k];
}
/* Claimed stars with traffic, nearest the first one first: a home and its
 * neighbours, found rather than assumed. */
function busyStars(seed, n) {
  var g = galaxyFor(seed), out = [];
  for (var i = 0; i < g.stars.length && out.length < 1; i++) {
    if (g.stars[i].factionId && systemFor(seed, g.stars[i]).traffic.length >= 8) out.push(g.stars[i]);
  }
  var rest = g.stars.filter(function (s) { return s.factionId && s !== out[0]; })
    .sort(function (a, b) { return Galaxy.distance3(a, out[0]) - Galaxy.distance3(b, out[0]); });
  for (var j = 0; j < rest.length && out.length < n; j++) {
    if (systemFor(seed, rest[j]).traffic.length >= 8) out.push(rest[j]);
  }
  return out;
}
function makeG(seed, star) {
  seed = seed || 'kawartha';
  star = star || busyStars(seed, 1)[0];
  var sys = systemFor(seed, star);
  var planet = sys.bodies.filter(function (b) { return b.kind === 'planet'; })[0];
  var ship = Sim.circularOrbit(planet, sys, 0, planet.radius * 0.6, 0.1, 0);
  ship.credits = 20000; ship.cargo = {};
  Combat.initShip(ship);
  Sim.refreshShip(ship);
  ship.shipName = 'Brightwing'; ship.bornId = 'hull-A'; ship.reg = Sim.regCode(seed + '|player');
  var G = { seed: seed, ship: ship, sys: sys, t: 400 * DAY, galaxy: galaxyFor(seed), here: star,
            standing: {}, wanted: {}, missions: [], doneMissions: {}, visited: {}, charted: {},
            fleet: [], captains: {}, hyper: null };
  G.visited[star.id] = true;
  Fleet.systemFor = function (st) { return systemFor(seed, st); };
  return G;
}
function go(G, star) { G.here = star; G.sys = systemFor(G.seed, star); G.visited[star.id] = true; }
/* A timetabled trader at this star, as the scope would hand it over. */
function trader(G, i) {
  var routes = G.sys.traffic.filter(function (r) { return r.kind !== 'fleet'; });
  return Sim.trafficState(routes[i % routes.length], G.sys, G.t);
}
function parkedShip(G, name, portIndex, withPilot) {
  var s = {};
  Combat.initShip(s);
  s.hullId = 'talon'; s.credits = 0; s.cargo = {}; s.fit = {};
  s.crew = withPilot === false ? [] : [Crew.make('Ada Vance', 'pilot', 3)];
  s.shipName = name; s.reg = Sim.regCode(G.seed + '|fleet|' + name);
  var ports = G.sys.ports.filter(function (p) { return !!p.market; });
  var port = ports[(portIndex || 0) % ports.length];
  var rec = Fleet.park(G, s, port.id, name);
  rec.portName = port.name;
  return rec;
}
/* Type a line into whatever has the keyboard, one key at a time. */
function type(G, text) { for (var i = 0; i < text.length; i++) Radio.key(G, text[i]); }
function selectRow(G, tab, test) {
  if (!G.radio) Radio.open(G);
  G.radio.mode = 'list'; G.radio.call = null; G.radio.compose = null; G.radio.letter = null;
  G.radio.tab = tab; G.radio._c = null;
  var rows = Radio.rows(G, tab);
  for (var i = 0; i < rows.length; i++) if (test(rows[i])) { G.radio.sel = i; return rows[i]; }
  return null;
}
var pass = 0, fail = 0;
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  ok   ' + name); }
  else { fail++; console.log('  FAIL ' + name + (detail !== undefined ? '   ' + detail : '')); }
}
function done() { console.log('\n' + pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0); }

module.exports = {
  DAY: DAY, Gen: Gen, Galaxy: Galaxy, Sim: Sim, Combat: Combat, Crew: Crew, Fleet: Fleet, Cap: Cap,
  Hunters: Hunters, Save: Save, Radio: Radio, galaxyFor: galaxyFor, systemFor: systemFor,
  busyStars: busyStars, makeG: makeG, go: go, trader: trader, parkedShip: parkedShip, type: type,
  selectRow: selectRow, check: check, done: done, section: function (n) { console.log('\n' + n); }
};
