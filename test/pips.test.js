/* pips.test.js - a drone drop pip on the survey map (2026-12-12).
 *
 *     node test/pips.test.js
 *
 * Astra: "I want a drone deploy on X/Y co-ordinates for the flat map and
 * polar ones for the spherical one as a placeable pip that will release the
 * drone next time the ship orbits just behind it." A pip is a cell of a
 * claimed, surveyed world with a pod promised to it. Each pass, at the
 * moment the ship's ground track stops closing on the pip, the pod goes -
 * if that closest approach is within PIP_CROSS (15 degrees, which a pod can
 * cover) - and the drone comes down ON the pip, by the same deployAt the
 * instant drop uses. Pinned: one release per pip, at closest approach, at
 * any warp; a pass too wide drops nothing and says by how much, once; an
 * orbit that can never reach the pip's latitude is told at placement; a
 * refusal (no reaction mass, a lapsed claim) keeps the pip and says why.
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
var V = global.V, DAY = 86400, DEG = 180 / Math.PI;
var pass = 0, fail = 0;
function check(n, c, d) {
  if (c) { pass++; console.log('  ok   ' + n + (d ? '   ' + d : '')); }
  else { fail++; console.log('  FAIL  ' + n + (d ? '   ' + d : '')); }
}
var gal = Galaxy.build('kawartha');
function optsFor(st) { var fac = gal.factionById ? gal.factionById[st.factionId] : null; return fac ? { faction: fac, allFactions: gal.factions } : {}; }
var sys = null, world = null;
for (var si = 0; si < gal.stars.length && si < 80 && !world; si++) {
  var sy = Gen.generateSystem(gal.stars[si].seed, optsFor(gal.stars[si]));
  for (var bi = 0; bi < sy.bodies.length; bi++) {
    var b = sy.bodies[bi];
    if (b.kind !== 'planet' && b.kind !== 'moon') continue;
    var m = Sv.groundMap(b, sy);
    if (!m || !m.grade.ores) continue;
    var rich = 0;
    for (var i = 0; i < Sv.NCELL; i++) if (m.grade.ores[i] > 0.1) rich++;
    /* Ore over most of it, so a cell under any track is worth a drone. */
    if (rich > Sv.NCELL * 0.6) { sys = sy; world = b; break; }
  }
}
check('found a world with ore nearly everywhere', !!world, world && world.name);
var t0 = 1000 * DAY, key = 'test:' + world.id;
var R = world.radius * 1.5, W = Math.sqrt(world.mu / (R * R * R)), PERIOD = 2 * Math.PI / W;
var pole = Sim.spinPole(world), e1 = V.norm(V.cross(pole, Math.abs(pole.z) < 0.9 ? { x: 0, y: 0, z: 1 } : { x: 1, y: 0, z: 0 })), e2 = V.cross(pole, e1);
/* Where a ship on a circular orbit is: 'polar' goes over both poles, 'equatorial' never leaves the equator. */
function at(kind, t) {
  var a = W * (t - t0), c = Math.cos(a), s = Math.sin(a), hs = Sim.bodyState(world, sys, t);
  var u = kind === 'polar' ? pole : e2;
  var out = V.add(V.scale(e1, c), V.scale(u, s)), tan = V.add(V.scale(e1, -s), V.scale(u, c));
  return { pos: V.add(hs.pos, V.scale(out, R)), vel: V.add(hs.vel, V.scale(tan, W * R)) };
}
function game(kind) {
  var st = at(kind, t0), ship = Sim.makeShip(st.pos, st.vel);
  Sim.refreshShip(ship);
  ship.drones = 1; ship.thrusterFuel = 10;
  var G = { here: { id: 'test' }, sys: sys, t: t0, ship: ship, drones: [], pips: [], extracted: {}, claims: {}, surveys: {} };
  var all = new Uint8Array(Sv.NCELL);
  for (var c = 0; c < Sv.NCELL; c++) all[c] = 1;
  G.surveys[key] = { key: key, kind: 'world', name: world.name, body: world.id, cov: 1, t: t0, cells: Sv.packCells(all), grade: 1 };
  G.claims[key] = { key: key, until: t0 + 365 * DAY, filed: t0 };
  return G;
}
function cellUnder(kind, t) { var sp = Sim.landSpot(world, sys, t, at(kind, t).pos); return Sv.cellOfLatLon(sp.lat, sp.lon); }
function cellAt(latDeg, lonDeg) { return Sv.cellOfLatLon(latDeg / DEG, lonDeg / DEG); }
function arcDeg(a, b) {
  var s = Math.sin(a.lat) * Math.sin(b.lat) + Math.cos(a.lat) * Math.cos(b.lat) * Math.cos(a.lon - b.lon);
  return Math.acos(Math.max(-1, Math.min(1, s))) * DEG;
}
/* Fly `secs` of orbit in steps of `h`, the game's order: move, then the pips. */
function fly(G, kind, secs, h) {
  var msgs = [], relAt = null;
  for (var t = t0 + h; t <= t0 + secs + 1e-6; t += h) {
    var st = at(kind, t);
    G.ship.pos = st.pos; G.ship.vel = st.vel; G.t = t;
    var before = G.drones.length;
    Cl.stepPips(G, sys, t).forEach(function (x) { msgs.push(x); });
    if (G.drones.length > before && relAt === null) relAt = t;
  }
  return { msgs: msgs, relAt: relAt };
}
/* When, in this orbit, the track is truly closest to a pip (1 s resolution). */
function closest(kind, pip, secs) {
  var best = { a: 999, t: 0 };
  for (var t = t0; t <= t0 + secs; t += 1) {
    var a = arcDeg(Sim.landSpot(world, sys, t, at(kind, t).pos), pip);
    if (a < best.a) best = { a: a, t: t };
  }
  return best;
}

console.log('--- placing ---');
var G = game('polar'), ahead = cellUnder('polar', t0 + PERIOD * 0.3);
var p = Cl.placePip(G, sys, t0, world, ahead);
check('a pip goes on a read cell of a claimed world', p.ok && G.pips.length === 1 && G.pips[0].cell === ahead && G.pips[0].body === world.id && G.pips[0].key === key, p.text || p.why);
check('it carries its latitude and longitude', typeof G.pips[0].lat === 'number' && typeof G.pips[0].lon === 'number' && Sv.cellOfLatLon(G.pips[0].lat, G.pips[0].lon) === ahead);
check('placing it drops nothing', G.drones.length === 0 && G.ship.drones === 1 && G.ship.thrusterFuel === 10);
check('under an orbit that crosses it there is no warning', !p.warn, p.warn);
var p2 = Cl.placePip(G, sys, t0, world, cellUnder('polar', t0 + PERIOD * 0.4));
check('no more pips than drones aboard', !p2.ok && p2.why === 'no drone aboard to drop there', p2.why);
var pc = Cl.placePip(G, sys, t0, world, ahead);
check('a second click on it clears it', pc.ok && pc.text === 'Pip cleared' && G.pips.length === 0);
var Gn = game('polar'); Gn.surveys[key].cells = Sv.packCells(new Uint8Array(Sv.NCELL));
check('unmapped ground is refused', Cl.placePip(Gn, sys, t0, world, ahead).why === 'that ground is not mapped - fly over it first');
Gn = game('polar'); Gn.claims = {};
var pn = Cl.placePip(Gn, sys, t0, world, ahead);
check('no claim is refused, by name', !pn.ok && /no live claim on /.test(pn.why), pn.why);

console.log('--- the pass ---');
[1, 8, 400].forEach(function (h) {
  var G = game('polar');
  Cl.placePip(G, sys, t0, world, ahead);
  var pip = { lat: G.pips[0].lat, lon: G.pips[0].lon };
  var cl = closest('polar', pip, PERIOD);
  var r = fly(G, 'polar', PERIOD, h);
  check('one orbit in ' + h + ' s steps: released once', G.drones.length === 1 && G.pips.length === 0 && G.ship.drones === 0, r.msgs.join(' / '));
  var d = G.drones[0] || { at: { lat: 9, lon: 9 } };
  check('  the drone is on the pip\'s cell', Sv.cellOfLatLon(d.at.lat, d.at.lon) === ahead);
  check('  one pod of reaction mass', Math.abs((10 - G.ship.thrusterFuel) - Cl.POD_FUEL) < 1e-9);
  /* "Just behind it": at closest approach, give or take the step and two degrees of track. */
  var slack = Math.max(h, 2 / (W * DEG)) + h;
  check('  at closest approach', r.relAt !== null && Math.abs(r.relAt - cl.t) <= slack, 'released ' + (r.relAt - cl.t).toFixed(0) + ' s after it (closest ' + cl.a.toFixed(2) + ' deg)');
  check('  and said so', r.msgs.length === 1 && /^Pip reached - /.test(r.msgs[0]), r.msgs[0]);
});

console.log('--- a pass too wide ---');
(function () {
  /* On the equator, a quarter of the way round from where a polar orbit crosses it. */
  var G = game('polar'), sp0 = Sim.landSpot(world, sys, t0, at('polar', t0).pos);
  /* Pick the equatorial cell farthest from this orbit's track over one pass. */
  var bestC = -1, bestA = -1;
  for (var lon = 0; lon < 360; lon += 10) {
    var c = cellAt(0.5, lon), la = Math.floor(c / Sv.LON_BINS), lo = c % Sv.LON_BINS;
    var pip = { lat: -Math.PI / 2 + (la + 0.5) * Math.PI / Sv.LAT_BINS, lon: (lo + 0.5) * 2 * Math.PI / Sv.LON_BINS };
    var a = closest('polar', pip, PERIOD).a;
    if (a > bestA) { bestA = a; bestC = c; }
  }
  check('there is ground this pass misses widely', bestA > 30, bestA.toFixed(1) + ' deg at best');
  var pl = Cl.placePip(G, sys, t0, world, bestC);
  check('a pip there is accepted (the world turns under a polar orbit)', pl.ok && !pl.warn, pl.warn);
  var r = fly(G, 'polar', PERIOD, 4);
  check('nothing dropped, pip kept', G.drones.length === 0 && G.pips.length === 1 && G.ship.thrusterFuel === 10);
  var miss = r.msgs.filter(function (x) { return /^Pip missed: /.test(x); });
  check('and said once, with how far and which way', miss.length === 1 && /passed \d+ degrees (north|south|east|west) of it/.test(miss[0]), r.msgs.join(' / '));
  var r2 = fly(G, 'polar', PERIOD, 4);
  check('a second wide pass does not say it again', r2.msgs.filter(function (x) { return /^Pip missed/.test(x); }).length === 0, r2.msgs.join(' / '));
})();

console.log('--- an orbit that can never reach it ---');
(function () {
  var G = game('equatorial'), polar = cellAt(80, 40);
  var pl = Cl.placePip(G, sys, t0, world, polar);
  check('placed, with a warning that names the miss', pl.ok && pl.warn && /your orbit passes \d+ degrees south of the pip/.test(pl.warn), pl.warn);
  var r = fly(G, 'equatorial', PERIOD * 2, 4);
  check('two orbits: never released', G.drones.length === 0 && G.pips.length === 1);
  check('one line in all', r.msgs.length <= 1, r.msgs.join(' / '));
  var G2 = game('equatorial');
  check('a pip on the equator under it has no warning', !Cl.placePip(G2, sys, t0, world, cellUnder('equatorial', t0 + PERIOD * 0.3)).warn);
})();

console.log('--- refusals at the moment of release ---');
(function () {
  var G = game('polar'); Cl.placePip(G, sys, t0, world, ahead); G.ship.thrusterFuel = 0.1;
  var r = fly(G, 'polar', PERIOD, 4);
  check('no reaction mass: pip kept, nothing dropped', G.pips.length === 1 && G.drones.length === 0);
  var said = r.msgs.filter(function (x) { return /^Pip not dropped: /.test(x); });
  check('and the reason said once for the pass', said.length === 1 && /reaction mass/.test(said[0]), r.msgs.join(' / '));
  G = game('polar'); Cl.placePip(G, sys, t0, world, ahead); G.claims[key].until = t0 + 10;
  r = fly(G, 'polar', PERIOD, 4);
  check('a claim lapsed before the pass: kept, and said', G.pips.length === 1 && G.drones.length === 0 && r.msgs.some(function (x) { return /^Pip not dropped: no live claim/.test(x); }), r.msgs.join(' / '));
  G = game('polar'); Cl.placePip(G, sys, t0, world, ahead); G.ship.drones = 0;
  r = fly(G, 'polar', PERIOD, 4);
  check('the drone sold before the pass: kept, and said', G.pips.length === 1 && r.msgs.some(function (x) { return /^Pip not dropped: no drones aboard/.test(x); }), r.msgs.join(' / '));
})();

console.log('--- out of range, and elsewhere ---');
(function () {
  var G = game('polar'); Cl.placePip(G, sys, t0, world, ahead);
  var hs = Sim.bodyState(world, sys, t0);
  G.ship.pos = V.add(hs.pos, { x: world.radius * 40, y: 0, z: 0 });
  var threw = null, out = [];
  try { for (var k = 0; k < 50; k++) out = out.concat(Cl.stepPips(G, sys, t0 + k * 10)); } catch (e) { threw = e; }
  check('forty radii out: nothing happens', !threw && out.length === 0 && G.pips.length === 1);
  G.here = { id: 'elsewhere' };
  check('in another system: nothing happens', Cl.stepPips(G, sys, t0 + 600).length === 0 && G.pips.length === 1);
  var G0 = game('polar'); delete G0.pips;
  check('a career with no pips at all is fine', Cl.stepPips(G0, sys, t0).length === 0);
})();

/* THE TRACK IS NOT REMEMBERED ACROSS A GAP (2026-12-12, the branch review).
 * main.js only steps the pips while there are any, so where she was "last
 * frame" froze at the last release; the next pip set was judged along a
 * leap from there to here as if she had flown it. And a save loaded in the
 * same sitting kept the pass in hand for a pip of the same id. */
console.log('--- a pip set after the list was empty ---');
(function () {
  var G = game('polar');
  Cl.placePip(G, sys, t0, world, ahead);
  /* The game's own gate (main.js): the pips are only stepped while there are any. */
  var msgs = [];
  for (var tt = t0 + 8; tt <= t0 + PERIOD * 0.35 && G.pips.length; tt += 8) {
    var sf = at('polar', tt); G.ship.pos = sf.pos; G.ship.vel = sf.vel; G.t = tt;
    Cl.stepPips(G, sys, tt).forEach(function (x) { msgs.push(x); });
  }
  check('the first pip went', G.drones.length === 1 && G.pips.length === 0, msgs.join(' / '));
  /* 0.4 of an orbit with no pips: main.js does not call stepPips at all. */
  var tNow = t0 + PERIOD * 0.75, st = at('polar', tNow);
  G.ship.pos = st.pos; G.ship.vel = st.vel; G.t = tNow; G.ship.drones = 1;
  var p2 = Cl.placePip(G, sys, tNow, world, cellUnder('polar', tNow - PERIOD * 0.2));
  check('a second pip is set, a fifth of an orbit behind her', p2.ok && G.pips.length === 1, p2.why);
  st = at('polar', tNow + 1); G.ship.pos = st.pos; G.ship.vel = st.vel; G.t = tNow + 1;
  var said = Cl.stepPips(G, sys, tNow + 1);
  check('the next frame neither drops it nor calls it missed', G.pips.length === 1 && G.drones.length === 1 && !said.length, said.join(' / '));
})();
console.log('--- a save loaded mid-pass ---');
(function () {
  var G = game('polar');
  Cl.placePip(G, sys, t0, world, ahead);
  var pip = JSON.parse(JSON.stringify(G.pips[0])), cl = closest('polar', pip, PERIOD);
  fly(G, 'polar', cl.t - t0 - 60, 8);
  check('she is closing on it and it has not gone', G.pips.length === 1 && G.drones.length === 0);
  /* The load: the same pip, the ship a quarter of an orbit back. */
  check('Claims.resetPips exists for the loader', typeof Cl.resetPips === 'function');
  if (Cl.resetPips) Cl.resetPips();
  var G2 = game('polar'); G2.pips = [pip];
  var tl = cl.t - PERIOD * 0.25 + PERIOD, stl = at('polar', tl);
  G2.ship.pos = stl.pos; G2.ship.vel = stl.vel; G2.t = tl;
  var said = Cl.stepPips(G2, sys, tl);
  check('the first frame after the load drops nothing', G2.pips.length === 1 && G2.drones.length === 0 && !said.length, said.join(' / '));
  var src = require('fs').readFileSync(require('path').join(__dirname, '..', 'src', 'save.js'), 'utf8');
  check('save.js resets the pass on a load and on a new career', src.split('resetPips').length >= 3);
})();

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
