/* rockoutpost.test.js - an outpost on a belt rock, founded on foot, and the
 * site its drones level beside it (2026-12-13).
 *
 *     node test/rockoutpost.test.js
 *
 * An outpost on a world is one per claim and a belt's claim is the whole
 * belt, so an ordinary record on a rock would raise the bins of, pause and
 * empty every drone in a million kilometres of field. One on a rock is the
 * ROCK's. Pinned: what founding refuses and in what words, what it costs,
 * that two rocks in one belt share nothing, and that it loads.
 */
'use strict';
var path = require('path');
var ROOT = path.resolve(__dirname, '..');
global.window = global;
['vec3', 'rng', 'slipspace', 'kepler', 'economy', 'generate', 'rings', 'rockshelf', 'sim', 'combat', 'survey', 'mining', 'claims', 'crew', 'outside', 'journal', 'outposts'].forEach(function (m) {
  require(path.join(ROOT, 'src', m + '.js'));
});
var Galaxy = require(path.join(ROOT, 'src', 'galaxy.js'));
var V = global.V, Sim = global.Sim, Rings = global.Rings, Mining = global.Mining, Cl = global.Claims, Sv = global.Survey, Op = global.Outposts, Cw = global.Crew, RS = global.RockShelf;
var DAY = 86400, pass = 0, fail = 0;
function ok(n, c, d) {
  if (c) { pass++; console.log('  ok   ' + n + (d !== undefined ? '   ' + d : '')); }
  else { fail++; console.log('  FAIL  ' + n + (d !== undefined ? '   ' + d : '')); }
}
var gal = Galaxy.build('kawartha'), star = gal.stars.filter(function (s) { return s.id === 's353'; })[0];
function freshSys() { return global.Gen.generateSystem(star.seed, Galaxy.systemOpts(gal, star)); }
var sys = freshSys(), belt = null, field = null;
(sys.belts || []).forEach(function (b) { (b.fields || []).forEach(function (f) { if (f.id === 'trojan-b6-f2') { field = f; belt = b; } }); });
var big = [], small = -1;
for (var i = 0; i < field.count; i++) {
  var z = Rings.fieldMember(field, i, sys, 0).size;
  if (z >= 0.15 && z < 0.6) big.push(i); else if (z >= 0.055 && z < 0.095 && small < 0) small = i;
}
var A = field.id + ':' + big[0], B = field.id + ':' + big[1], C = field.id + ':' + big[2], S = field.id + ':' + small;
var KEY = 's353:' + belt.id, t0 = 100 * DAY;
function crew3() { return [Cw.make('Kes Lund', 'engineer', 3, 'e1'), Cw.make('Bo Quist', 'gunner', 2, 'g1'), Cw.make('Ana Voss', 'pilot', 4, 'p1')]; }
function land(G, id, t) {
  var b = Sim.rockBody(G.sys, id), s = G.ship, bs = Rings.rockBasis({ spin: b.rockRef.spin }, t);
  s.pos = V.add(Sim.bodyPosition(b, G.sys, t), V.scale(V.norm(V.add(bs.right, V.scale(bs.up, 0.3))), b.radius + 0.004));
  s.landed = true; s.landedOn = b; s.landedAt = Sim.landSpot(b, G.sys, t, s.pos); s.gravOn = true;
  return b;
}
function game() {
  var G = { here: star, sys: sys, t: t0, surveys: {}, claims: {}, drones: [], outposts: [], extracted: {} };
  var s = G.ship = Sim.makeShip({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 });
  s.fit = { utility0: 'gravdrive' }; Sim.refreshShip(s);
  s.cargo = {}; s.cargoCap = 2000; s.credits = 100000; s.drones = 9; s.crew = crew3();
  var rec = G.surveys[KEY] = { cov: 1 };
  Sv.deposits(belt, null).forEach(function (r) { if (Sv.markRead) Sv.markRead(rec, r.cid); });
  G.claims[KEY] = { key: KEY, star: 's353', body: belt.id, name: belt.name, t: t0, until: t0 + 3650 * DAY };
  return G;
}
/* `m` metres over the ground from the ship, on bearing `w`. */
function away(G, rock, m, w) {
  var at = G.ship.landedAt, cl = Math.cos(at.lat), d = { x: cl * Math.cos(at.lon), y: cl * Math.sin(at.lon), z: Math.sin(at.lat) };
  var ax = V.norm(V.cross(d, { x: Math.sin(w || 0), y: 0.3, z: Math.cos(w || 0) })), r = Sim.rockGroundDir(rock, d.x, d.y, d.z);
  var e = V.rotateAroundAxis(d, ax, m / 1000 / r);
  return { lat: Math.asin(e.z), lon: Math.atan2(e.y, e.x) };
}
function spotOf(rock, at, t) { return Sim.surfaceOffset(rock, { lat: at.lat, lon: at.lon, elevation: 0 }, t).pos; }

console.log('--- what it refuses, and in what words ---');
var G = game(), rock = land(G, A, t0), at = away(G, rock, 60);
G.claims = {};
ok('no claim', Op.footRefusal(G, sys, t0, rock, at) === 'no live claim on ' + belt.name + ' - file one at any desk', Op.footRefusal(G, sys, t0, rock, at));
G = game(); rock = land(G, S, t0);
ok('too small a rock', Op.footRefusal(G, sys, t0, rock, away(G, rock, 50)) === rock.name + ' is too small to dig into - it wants 100 m of rock all round', rock.radius.toFixed(3) + ' km');
G = game(); rock = land(G, A, t0); at = away(G, rock, 60);
G.ship.crew.length = 1;
ok('one of crew', Op.footRefusal(G, sys, t0, rock, at) === 'a frame takes two of your crew - there is 1 aboard', Op.footRefusal(G, sys, t0, rock, at));
G.ship.crew = [];
ok('none', Op.footRefusal(G, sys, t0, rock, at) === 'a frame takes two of your crew - there are 0 aboard');
G.ship.crew = crew3(); G.ship.credits = 14999;
ok('not the money', Op.footRefusal(G, sys, t0, rock, at) === 'the frame is 15,000 cr');
G.ship.credits = 100000;
ok('too near the ship', Op.footRefusal(G, sys, t0, rock, away(G, rock, 25)) === 'too close to the ship - walk 30 m clear of her');
var realSite = RS.site; RS.site = function () { return null; };
ok('no ground that will level', Op.footRefusal(G, sys, t0, rock, at) === 'no ground here will level for a pad'); RS.site = realSite;
ok('a pod will not do it', /^found it on foot - land there, step off and press F$/.test(Op.foundRefusal(G, sys, t0, rock, 0)), Op.foundRefusal(G, sys, t0, rock, 0));
Cl.act(G, sys, t0, away(G, rock, 100, 2));
ok('nor drones on their own', G.drones.length === 1 && Op.refusal(G, sys, t0, G.drones[0].id) === 'found it on foot - land there, step off and press F', Op.refusal(G, sys, t0, G.drones[0].id));

console.log('--- founding one ---');
G = game(); rock = land(G, A, t0); at = away(G, rock, 60); G.drones = [];
var t = t0, c0 = null;
Cl.act(G, sys, t, away(G, rock, 120, 2)); Cl.act(G, sys, t, away(G, rock, 150, 4));
var rb = land(G, B, t); Cl.act(G, sys, t, away(G, rb, 120, 2));
var rc = land(G, C, t); Cl.act(G, sys, t, away(G, rc, 120, 2));
var A1 = G.drones[0], A2 = G.drones[1], B1 = G.drones[2], C1 = G.drones[3];
ok('four drones on three rocks', G.drones.length === 4 && A1.body === A && A2.body === A && B1.body === B && C1.body === C);
t = t0 + 20 * DAY; land(G, A, t); c0 = JSON.stringify(C1);
var hopA = Cl.hopper(G, A1, t).tonnes, cr0 = G.ship.credits;
var r = Op.foundOnFoot(G, sys, t, rock, at), opA = r.outpost;
ok('founded where you stand', r.ok && V.dist(spotOf(rock, opA.at, t), spotOf(rock, at, t)) * 1000 < 1 && opA.rock.i === big[0] && opA.rock.beltId === belt.id, r.text || r.why);
ok('it costs the frame and two crew', cr0 - G.ship.credits === 15000 && Cw.present(G.ship).length === 1 && opA.founders[0].id === 'c|e1');
ok('stands in five days', Op.standing(opA, t + 5 * DAY) && !Op.standing(opA, t + 4.9 * DAY));
ok('with a site picked beside it', opA.site && opA.site.rim.length === 24);
ok('the ship\'s feet are not on it', !RS.within(opA.site, Math.cos(G.ship.landedAt.lat) * Math.cos(G.ship.landedAt.lon), Math.cos(G.ship.landedAt.lat) * Math.sin(G.ship.landedAt.lon), Math.sin(G.ship.landedAt.lat)));
ok('nor are the drones', G.drones.slice(0, 2).every(function (d) { return !RS.within(opA.site, Math.cos(d.at.lat) * Math.cos(d.at.lon), Math.cos(d.at.lat) * Math.sin(d.at.lon), Math.sin(d.at.lat)); }));
ok('its drones wait for it, keeping what they hold', A1.baseT === opA.doneAt && A2.baseT === opA.doneAt && Math.abs(A1.base - hopA) < 1e-9 && hopA > 1);
ok('only its own drones wait', JSON.stringify(C1) === c0 && B1.baseT < t);
ok('they are at it', global.Outside.statusOf(G, G.ship.crew[0]) === 'at the outpost on ' + rock.name, global.Outside.statusOf(G, G.ship.crew[0]));
ok('a second one on the same rock', Op.footRefusal(G, sys, t, rock, away(G, rock, 60, 3)) === 'your people are already on this rock');

G.ship.crew = G.ship.crew.concat([Cw.make('Ida Roe', 'gunner', 1, 'g2'), Cw.make('Tam Orr', 'gunner', 1, 'g3')]);
rb = land(G, B, t); r = Op.foundOnFoot(G, sys, t, rb, away(G, rb, 60)); var opB = r.outpost;
ok('two outposts in one belt', !!opB && Op.onRock(G, A) === opA && Op.onRock(G, B) === opB && Op.onRock(G, C) === null, r.why);
ok('a belt\'s claim has no outpost of its own', Op.onClaim(G, KEY) === null);
G.drones.forEach(function (d) { d.stripRate = 1e-9; });          // no thieves in this one
t += 400 * DAY;
ok('bins are the rock\'s own', Op.capFor(G, A1) === 90 && Op.capFor(G, C1) === 30 && Cl.hopper(G, A1, t).tonnes > 30 && Cl.hopper(G, C1, t).tonnes <= 30);
function tonnes(d) { return Cl.hopper(G, d, t).tonnes; }
var b0 = tonnes(B1), c0t = tonnes(C1);
land(G, A, t); G.eva = { on: { body: A } };
ok('the walker counts as there', Op.near(G, sys, t) === opA);
G.eva = null;
ok('and the ship, landed on it', Op.near(G, sys, t) === opA);
var col = Op.collectAll(G, sys, t, opA);
ok('collecting empties only this rock', col.taken > 30 && tonnes(A1) < 1 && tonnes(A2) < 1 && tonnes(B1) === b0 && tonnes(C1) === c0t, col.text);
land(G, C, t);
ok('on a rock with none, none is near', Op.near(G, sys, t) === null);
G.ship.landed = false; G.ship.landedAt = null;
ok('nor in flight beside it', Op.near(G, sys, t) === null);
land(G, A, t); G.outposts.forEach(function (o) { o.announced = false; });
var lines = []; Op.tick(G, t, { say: function (l) { lines.push(l); } });
ok('it says when it stands, and what to do', lines.length === 2 && /stands/.test(lines[0]) && /site/.test(lines[0]), lines[0]);
ok('a drone planted on it now is guarded by it and waits for nothing', (function () {
  G.ship.drones = 3; var n = G.drones.length, q = Cl.act(G, sys, t, away(G, rock, 140, 1)), d = G.drones[n];
  return q.ok && d.baseT === t && Math.abs(d.stripRate - Cl.stripRate(sys) * Op.OUTPOST_STRIP) < 1e-12;
})());

console.log('--- a world\'s outpost, in the same save ---');
var world = sys.bodies.filter(function (b) { return b.kind === 'planet' && b.radius > 500; })[0], wk = 's353:' + world.id;
function worldRun(H) {
  H.claims[wk] = { key: wk, star: 's353', body: world.id, name: world.name, t: t0, until: t0 + 3650 * DAY };
  [1, 2].forEach(function (n) { H.drones.push({ id: 'w' + n, key: wk, star: 's353', body: world.id, name: world.name, at: { lat: 0.1 * n, lon: 0.2, elevation: 0 }, cid: 'ores', grade: 0.5, t0: t0, baseT: t0, base: 0, stripRate: 0.001 }); });
  H.ship.credits = 50000;
  var q = Op.order(H, sys, t0 + DAY, 'w1');
  return JSON.stringify([q.outpost, Op.onClaim(H, wk) === q.outpost, H.drones.filter(function (d) { return d.key === wk; }).map(function (d) { return [d, Op.capFor(H, d), Cl.hopper(H, d, t0 + 90 * DAY)]; }), H.ship.credits]);
}
ok('is what it would be alone', worldRun(G) === worldRun(game()));

console.log('--- saved, and loaded somewhere that has never seen the rock ---');
var opLand = land(G, A, t), G2 = JSON.parse(JSON.stringify({ surveys: G.surveys, claims: G.claims, drones: G.drones, outposts: G.outposts }));
G.rockWear = {}; var wk2 = Mining.rockKey(G, { id: A });
G2.rockWear = {}; G2.rockWear[wk2] = { m: Mining.rockMass0({ size: Rings.fieldMember(field, big[0], sys, 0).size, kind: opLand.rockRef.kind }) * 0.5, c: [], v: 1 };
var sys2 = freshSys(); G2.sys = sys2; G2.here = star; G2.t = t;
G2.ship = { landed: true, landedAt: JSON.parse(JSON.stringify(G.ship.landedAt)), pos: V.clone(G.ship.pos), crew: [] };
var op2 = G2.outposts[0], had = !!sys2.byId[A], bod = Op.bodyOf(G2, sys2, op2);
ok('the rock is found again', !had && bod && bod.id === A && Op.near(G2, sys2, t) === op2);
ok('at the size that is left of it', Math.abs(bod.radius - Rings.fieldMember(field, big[0], sys, 0).size * Math.cbrt(0.5)) < 1e-9, bod.radius.toFixed(4) + ' km');
Op.bodyOf(G2, sys2, op2);
ok('and asking twice does not shrink it twice', Math.abs(bod.radius - Rings.fieldMember(field, big[0], sys, 0).size * Math.cbrt(0.5)) < 1e-9);

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
