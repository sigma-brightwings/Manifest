/* crewpod.test.js - the crewed pod (2026-12-12).
 *
 *     node test/crewpod.test.js
 *
 * Astra: "add the ability to have a deluxe drone pod which can take a crew
 * of 2 with to establish a station if the vein is good enough." An outpost
 * used to take two drones on the claim, the Guild's 15,000 cr frame and
 * forty drone-days. The crewed pod is the dear, quick way: one pod carrying
 * its own digger, its frame and two of your crew, put down on RICH ground
 * (grade 0.55 - measured 2026-12-12 over 928 worlds: two in three have some,
 * on a quarter of their ground) and standing in days. Pinned: what it
 * refuses and why, what it leaves on the ground and on the crew list, that
 * the two can be fetched back, that engineers among them can dig without
 * being fetched first, and that a pip can carry one.
 */
'use strict';
global.window = global.window || global;
require('../src/vec3.js'); require('../src/rng.js'); require('../src/kepler.js');
require('../src/economy.js');
var Gen = require('../src/generate.js');
var Galaxy = require('../src/galaxy.js');
require('../src/rings.js');
var Sim = require('../src/sim.js');
var Sv = require('../src/survey.js');
var Cl = require('../src/claims.js');
['crew', 'construction', 'licence', 'journal', 'stations'].forEach(function (m) { try { require('../src/' + m + '.js'); } catch (e) {} });
var Op = require('../src/outposts.js');
var Cw = global.Crew, V = global.V, DAY = 86400;
var pass = 0, fail = 0;
function check(n, c, d) {
  if (c) { pass++; console.log('  ok   ' + n + (d ? '   ' + d : '')); }
  else { fail++; console.log('  FAIL  ' + n + (d ? '   ' + d : '')); }
}
var gal = Galaxy.build('kawartha');
function optsFor(st) { var fac = gal.factionById ? gal.factionById[st.factionId] : null; return fac ? { faction: fac, allFactions: gal.factions } : {}; }
/* A world with both rich ground and poor ground on it. */
var sys = null, world = null, rich = -1, poor = -1;
for (var si = 0; si < gal.stars.length && si < 80 && !world; si++) {
  var sy = Gen.generateSystem(gal.stars[si].seed, optsFor(gal.stars[si]));
  for (var bi = 0; bi < sy.bodies.length && !world; bi++) {
    var b = sy.bodies[bi];
    if (b.kind !== 'planet' && b.kind !== 'moon') continue;
    var m = Sv.groundMap(b, sy);
    if (!m || !m.grade.ores) continue;
    var hi = -1, lo = -1;
    for (var c = 0; c < Sv.NCELL; c += 7) {
      var top = 0; for (var k in m.grade) if (k !== 'hydrogen' && m.grade[k][c] > top) top = m.grade[k][c];
      if (top >= 0.7 && hi < 0) hi = c;
      if (top > 0.12 && top < 0.4 && lo < 0) lo = c;
    }
    if (hi >= 0 && lo >= 0) { sys = sy; world = b; rich = hi; poor = lo; }
  }
}
check('found a world with rich ground and poor ground', !!world, world && world.name);
var t0 = 1000 * DAY, key = 'test:' + world.id;
function game(where, crew) {
  var hs = Sim.bodyState(world, sys, t0), ship;
  if (where === 'landed') {
    ship = Sim.makeShip(V.add(hs.pos, Sim.surfaceOffset(world, { lat: 0.2, lon: 0.4, elevation: 0.004 }, t0).pos), hs.vel);
    Sim.refreshShip(ship);
    ship.landed = true; ship.crashed = false; ship.landedAt = Sim.landSpot(world, sys, t0, ship.pos);
  } else {
    var o = Sim.polarOrbit(world, sys, t0, world.radius * 0.5, 0);
    ship = Sim.makeShip(where === 'far' ? V.add(hs.pos, { x: world.radius * 40, y: 0, z: 0 }) : o.pos, o.vel);
    Sim.refreshShip(ship);
  }
  ship.drones = 0; ship.crewPods = 1; ship.thrusterFuel = 10; ship.credits = 100000;
  ship.crew = crew || [Cw.make('Kes Lund', 'engineer', 3, 'e1'), Cw.make('Bo Quist', 'gunner', 2, 'g1'), Cw.make('Ana Voss', 'pilot', 4, 'p1')];
  var G = { here: { id: 'test' }, sys: sys, t: t0, ship: ship, drones: [], pips: [], outposts: [], extracted: {}, claims: {}, surveys: {} };
  var all = new Uint8Array(Sv.NCELL); for (var c = 0; c < Sv.NCELL; c++) all[c] = 1;
  G.surveys[key] = { key: key, kind: 'world', name: world.name, body: world.id, cov: 1, t: t0, cells: Sv.packCells(all), grade: 1 };
  G.claims[key] = { key: key, until: t0 + 365 * DAY, filed: t0 };
  return G;
}

console.log('--- the bar ---');
check('the bar is the map\'s own RICH', Op.POD_MIN_GRADE === 0.55 && Sv.gradeWord(Op.POD_MIN_GRADE) === 'RICH');
check('it takes two', Op.POD_CREW === 2);

console.log('--- buying one ---');
(function () {
  var G = game('orbit'); G.ship.crewPods = 0;
  var cr = G.ship.credits, r = Cl.buyCrewPod(G);
  check('the desk sells it', r.ok && G.ship.crewPods === 1 && G.ship.credits === cr - Cl.CREW_POD_PRICE);
  check('it is the dear way: more than two drones and the frame', Cl.CREW_POD_PRICE > 2 * Cl.DRONE_PRICE + Op.OUTPOST_FEE, Cl.CREW_POD_PRICE + ' cr');
  var r2 = Cl.buyCrewPod(G);
  check('one at a time, and it says so', !r2.ok && /one crewed pod/.test(r2.why), r2.why);
  G.ship.crewPods = 0; G.ship.credits = 10;
  check('not on ten credits', !Cl.buyCrewPod(G).ok && /cr/.test(Cl.buyCrewPod(G).why));
})();

console.log('--- what it refuses ---');
(function () {
  var G = game('orbit'); G.ship.crewPods = 0;
  check('no pod aboard', Op.foundRefusal(G, sys, t0, world, rich) === 'no crewed pod aboard - the Guild desk sells them');
  G = game('orbit');
  var w = Op.foundRefusal(G, sys, t0, world, poor);
  check('poor ground, named for what it is', /only (poor|fair) .* - the Guild will not found a station on less than rich ground/.test(w || ''), w);
  check('and nothing was spent', !Op.found(G, sys, t0, world, poor).ok && G.ship.crewPods === 1 && G.outposts.length === 0 && G.ship.thrusterFuel === 10);
  G = game('orbit', [Cw.make('Kes Lund', 'engineer', 3, 'e1')]);
  w = Op.foundRefusal(G, sys, t0, world, rich);
  check('one crew is not two', /takes two of your crew - there is 1 aboard/.test(w || ''), w);
  G = game('orbit'); G.ship.crew[1].out = 'ashore';
  G.ship.crew[2].out = 'ashore';
  check('crew who are off the ship do not count', /there is 1 aboard/.test(Op.foundRefusal(G, sys, t0, world, rich) || ''));
  G = game('orbit'); G.claims = {};
  check('no claim', /no live claim on /.test(Op.foundRefusal(G, sys, t0, world, rich) || ''));
  G = game('orbit'); G.surveys[key].cells = Sv.packCells(new Uint8Array(Sv.NCELL));
  check('unmapped ground', /not mapped/.test(Op.foundRefusal(G, sys, t0, world, rich) || ''));
  G = game('orbit'); G.outposts.push({ id: 'x', key: key, doneAt: t0 - 1, star: 'test', body: world.id, name: world.name, at: { lat: 0, lon: 0 } });
  check('an outpost already on the claim', /already an outpost on /.test(Op.foundRefusal(G, sys, t0, world, rich) || ''));
  G = game('far');
  check('too far', /too far from /.test(Op.foundRefusal(G, sys, t0, world, rich) || ''));
  G = game('orbit'); G.ship.thrusterFuel = 0.5;
  w = Op.foundRefusal(G, sys, t0, world, rich);
  check('not enough reaction mass for a heavier pod', /reaction mass/.test(w || '') && Op.POD_CREW_FUEL > Cl.POD_FUEL, w);
  check('a belt rock is refused', /found it on foot/.test(Op.foundRefusal(game('orbit'), sys, t0, { id: 'f:1', kind: 'rock', name: 'a rock', rockRef: {} }, 0) || ''));
})();

console.log('--- founding one, from orbit ---');
(function () {
  var G = game('orbit'), said = [];
  var r = Op.found(G, sys, t0, world, rich);
  check('it goes', r.ok, r.text || r.why);
  var op = G.outposts[0] || {};
  check('an outpost is ordered on the cell', G.outposts.length === 1 && op.key === key && op.body === world.id && Sv.cellOfLatLon(op.at.lat, op.at.lon) === rich && op.founded === 'pod');
  check('it stands in days, not weeks', op.doneAt === t0 + Op.POD_BUILD_DAYS * DAY && Op.POD_BUILD_DAYS < Op.OUTPOST_WORK / Op.OUTPOST_MIN_DRONES, Op.POD_BUILD_DAYS + ' days');
  check('the pod is spent, the frame cost nothing more, the burn was paid', G.ship.crewPods === 0 && G.ship.credits === 100000 && Math.abs(10 - G.ship.thrusterFuel - Op.POD_CREW_FUEL) < 1e-9);
  check('its own digger is on the cell, and it took none of your drones', G.drones.length === 1 && G.drones[0].key === key && Sv.cellOfLatLon(G.drones[0].at.lat, G.drones[0].at.lon) === rich && G.ship.drones === 0);
  check('which starts digging when the outpost stands', G.drones[0].baseT === op.doneAt);
  var down = G.ship.crew.filter(function (p) { return p.out === 'outpost' && p.outpost === op.id; });
  check('two of the crew went down with it', down.length === 2 && Cw.present(G.ship).length === 1 && op.founders.length === 2);
  check('the engineer first', down.some(function (p) { return p.role === 'engineer'; }), down.map(function (p) { return p.name + ' (' + p.role + ')'; }).join(', '));
  check('and it says who, where and when', /Kes Lund/.test(r.text) && r.text.indexOf(world.name) >= 0 && /stands in \d+ days/.test(r.text), r.text);
  check('not standing yet', !Op.standing(op, t0 + DAY));
  Op.tick(G, t0 + (Op.POD_BUILD_DAYS + 0.1) * DAY, { say: function (x) { said.push(x); } });
  check('then it stands, and says so', Op.standing(op, t0 + (Op.POD_BUILD_DAYS + 0.1) * DAY) && said.length === 1, said[0]);
  check('a second pod on the same claim is refused', (G.ship.crewPods = 1) && /building one on |already an outpost on /.test(Op.foundRefusal(G, sys, t0 + 6 * DAY, world, rich) || ''));

  /* Fetching them back: land there. */
  var t1 = t0 + 10 * DAY, hs = Sim.bodyState(world, sys, t1);
  G.ship.pos = V.add(hs.pos, Sim.surfaceOffset(world, { lat: op.at.lat, lon: op.at.lon, elevation: 0.004 }, t1).pos);
  G.ship.landed = true; G.ship.crashed = false; G.ship.landedAt = Sim.landSpot(world, sys, t1, G.ship.pos); G.t = t1;
  check('landed at it, the outpost is the one beside her', Op.near(G, sys, t1) === op);
  var got = Op.collectAll(G, sys, t1, op);
  check('and its bins have the digger\'s ore in them', got.ok && got.taken > 0, got.text || got.why);
  var why = Op.postRefusal(G, sys, t1);
  check('the engineer who founded it can be set to dig without coming back aboard', why === null || /licence/.test(why), why);
  var back = Op.recallTeam(G, sys, t1);
  check('the two can be fetched back aboard', back.ok && Cw.present(G.ship).length === 3 && !G.ship.crew.some(function (p) { return p.out; }), back.text || back.why);
})();

console.log('--- landed on the claim: no burn ---');
(function () {
  var G = game('landed');
  var r = Op.found(G, sys, t0, world, rich);
  check('it goes down the ramp', r.ok && G.ship.thrusterFuel === 10 && G.outposts.length === 1, r.text || r.why);
})();

console.log('--- a pip can carry it ---');
(function () {
  var G = game('orbit');
  var W = Math.sqrt(world.mu / Math.pow(world.radius * 1.5, 3));
  var bad = Cl.placePip(G, sys, t0, world, poor, { crewed: true });
  check('a crewed pip on poor ground is refused when it is set, not an orbit later', !bad.ok && /less than rich ground/.test(bad.why), bad.why);
  var p = Cl.placePip(G, sys, t0, world, rich, { crewed: true });
  check('on rich ground it is set, and marked crewed', p.ok && G.pips.length === 1 && G.pips[0].crewed === true && G.outposts.length === 0, p.text || p.why);
  check('it needs no drone aboard', G.ship.drones === 0);
  var p2 = Cl.placePip(G, sys, t0, world, rich + 7, { crewed: true });
  check('one pod, one crewed pip', !p2.ok && /no crewed pod aboard to send there/.test(p2.why), p2.why);
  /* Fly her straight over it: put her above the pip, then past it. */
  var msgs = [];
  for (var k = -40; k <= 40; k++) {
    var t = t0 + 600 + k * 4, hs = Sim.bodyState(world, sys, t);
    var over = Sim.surfaceOffset(world, { lat: G.pips.length ? G.pips[0].lat + k * 0.01 : 0.5 + k * 0.01, lon: p.pip.lon, elevation: 0 }, t).pos;
    G.ship.pos = V.add(hs.pos, V.scale(V.norm(over), world.radius * 1.5)); G.t = t;
    Cl.stepPips(G, sys, t).forEach(function (x) { msgs.push(x); });
  }
  check('on the pass over it the pod goes and the outpost is ordered', G.pips.length === 0 && G.outposts.length === 1 && G.ship.crewPods === 0, msgs.join(' / '));
  check('and it said so', msgs.length === 1 && /^Pip reached - /.test(msgs[0]) && /crewed pod/i.test(msgs[0]), msgs[0]);
  var G2 = game('orbit');
  Cl.placePip(G2, sys, t0, world, rich, { crewed: true });
  check('a drone pip and a crewed pip are counted apart', (G2.ship.drones = 1) && Cl.placePip(G2, sys, t0, world, rich + 7).ok && G2.pips.length === 2 && !G2.pips[1].crewed);
})();

/* SHIFT+N FROM ORBIT (2026-12-31). */
(function () {
  var G = game('orbit'), r = Cl.orbitDrop(G, sys, t0, true);
  check('Shift+N in orbit founds an outpost on rich ground', r.ok && G.outposts.length === 1 && G.ship.crewPods === 0, r.ok ? r.text : r.why);
  G = game('orbit'); G.ship.crewPods = 0;
  check('and with no pod aboard says where one is sold', /desk sells/.test(Cl.orbitDrop(G, sys, t0, true).why));
})();

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
