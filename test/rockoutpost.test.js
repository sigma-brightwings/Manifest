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
ok('it says when it stands, and what to do', lines.filter(function (l) { return /stands/.test(l); }).length === 2 && /stands/.test(lines[0]) && /site/.test(lines[0]), lines[0]);
ok('a drone planted on it now is guarded by it and waits for nothing', (function () {
  G.ship.drones = 3; var n = G.drones.length, q = Cl.act(G, sys, t, away(G, rock, 140, 1)), d = G.drones[n];
  return q.ok && d.baseT === t && Math.abs(d.stripRate - Cl.stripRate(sys) * Op.OUTPOST_STRIP) < 1e-12;
})());

/* Emptying the drone beside you during the five days must not set it digging
 * again, or it never gets the outpost's bins (the branch review). */
(function () {
  var h = game(), b = land(h, A, t0); Cl.act(h, sys, t0, away(h, b, 120, 2)); var d = h.drones[0]; d.stripRate = 1e-9;
  var t1 = t0 + 20 * DAY; land(h, A, t1); var o = Op.foundOnFoot(h, sys, t1, b, away(h, b, 60)).outpost;
  var c = Cl.act(h, sys, t1 + DAY, d.at);
  ok('emptied during the build, it still waits for the outpost', c.taken > 0 && d.baseT === o.doneAt, c.text);
  ok('and then holds what the outpost\'s bins hold', Cl.hopper(h, d, t1 + 400 * DAY).cap === 90);
  /* From the seat, with none on the rock: N plants one rather than say there is none. */
  var h2 = game(), b2 = land(h2, A, t0); Op.foundOnFoot(h2, sys, t0, b2, away(h2, b2, 60));
  var p = Cl.act(h2, sys, t0 + 9 * DAY);
  ok('from the seat, with no drone on the rock, N sets one down', p.ok && h2.drones.length === 1, p.text || p.why);
})();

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

console.log('--- the drone levels the site ---');
/* An outpost on rock A, standing, with drones of the median belt's grade
 * (0.343 t a day over 93 belts) and a claim running `claimDays` from then. */
function levelGame(n, claimDays) {
  var H = game(), b = land(H, A, t0); H.ship.credits = 1e6;
  var q = Op.foundOnFoot(H, sys, t0, b, away(H, b, 60)); H.op = q.outpost; H.rock = b;
  H.claims[KEY].until = t0 + (claimDays || 3650) * DAY;
  for (var k = 0; k < n; k++) { var d = Cl.act(H, sys, t0 + 10, away(H, b, 110 + 25 * k, 2 + k)).drone; d.grade = 0.343 / Cl.DRONE_RATE; d.stripRate = 1e-9; }
  return H;
}
var T5 = t0 + 5 * DAY;
function doneDay(H) { for (var h = 0; h < 24 * 400; h++) { var x = T5 + h * 3600; Op.tick(H, x, {}); if (Op.levelled(H.op, x) >= 1) return h / 24; } return Infinity; }
var H0 = levelGame(0); Op.tick(H0, t0 + 100 * DAY, {});
ok('no drone, no levelling', Op.levelled(H0.op, t0 + 100 * DAY) === 0);
var days = doneDay(levelGame(1)), days2 = doneDay(levelGame(2));
ok('one drone, median belt: about ten days', days > 9 && days < 11, days.toFixed(1));
ok('two drones, half the time', Math.abs(days2 / days - 0.5) < 0.01, days2.toFixed(1));
var H1 = levelGame(1); Op.tick(H1, T5 + 11 * DAY, {});
ok('its ore is in its bin as well', Cl.hopper(H1, H1.drones[0], T5 + 11 * DAY).tonnes > 3, Cl.hopper(H1, H1.drones[0], T5 + 11 * DAY).tonnes.toFixed(2) + ' t');
ok('none of it before the outpost stands', (function () { var h = levelGame(1); Op.tick(h, T5 - DAY, {}); return Op.levelled(h.op, T5 - DAY) === 0; })());
var Hs = levelGame(1), Hj = levelGame(1); for (var dd = 0; dd <= 6 * 24; dd++) Op.tick(Hs, T5 + dd * 3600, {}); Op.tick(Hj, T5 + 6 * DAY, {});
ok('skipping it is the same as living it', Math.abs(Op.levelled(Hs.op, T5 + 6 * DAY) - Op.levelled(Hj.op, T5 + 6 * DAY)) < 1e-9 && Op.levelled(Hj.op, T5 + 6 * DAY) > 0.5);
/* Lapsed three days in, renewed twenty days later. */
var HL = levelGame(1, 8); Op.tick(HL, T5 + DAY, {}); Op.tick(HL, T5 + 10 * DAY, {});
var atLapse = Op.levelled(HL.op, T5 + 3 * DAY), tR = T5 + 23 * DAY; HL.ship.credits = 1e6;
var ren = Cl.fileClaim(HL, sys, belt, tR); Op.tick(HL, tR, {}); var atRenewal = Op.levelled(HL.op, tR);
ok('a lapsed claim stops it; renewing resumes', ren.ok && Math.abs(atLapse - atRenewal) < 1e-9 && atLapse > 0.25 && Op.levelled(HL.op, tR + 2 * DAY) > atRenewal + 0.15, [atLapse, atRenewal, Op.levelled(HL.op, tR + 2 * DAY)].map(function (x) { return x.toFixed(3); }).join(' ') + ' ' + (ren.why || ''));
var HR = levelGame(1), tp = T5 + 4 * DAY; Op.tick(HR, tp, {}); land(HR, A, tp); var before = Op.levelled(HR.op, tp);
ok('picked up off the rock', (function () { var d = HR.drones[0], q = Cl.recover(HR, sys, tp, d.at); Op.tick(HR, tp, {}); return q.ok && HR.drones.length === 0; })());
ok('picking the drone up keeps the work', Math.abs(Op.levelled(HR.op, tp) - before) < 1e-9 && Op.levelled(HR.op, tp + 50 * DAY) === Op.levelled(HR.op, tp) && before > 0.3);

var body = HR.rock, c = HR.op.site.c, nat = (body.shelf = null, Sim.rockGroundDir(body, c[0], c[1], c[2]));
Op.refreshShelves(HR, sys, tp);
ok('the rock shows it', body.shelf && body.shelf.p === Op.levelled(HR.op, tp) && Sim.rockGroundDir(body, c[0], c[1], c[2]) <= nat && Sim.rockGroundDir(body, c[0], c[1], c[2]) < nat + 1e-12);
var other = Sim.rockBody(sys, B); other.shelf = { spec: HR.op.site, p: 1 }; HR.sys = sys; Op.refreshShelves(HR, sys, tp);
var Hn = game(); Op.refreshShelves(Hn, sys, tp);
ok('and is whole again in a career that never dug there', !body.shelf);
var siteAt = { lat: Math.asin(c[2]), lon: Math.atan2(c[1], c[0]) };
land(HR, A, tp); HR.ship.drones = 2;
ok('a drone is not planted on it', Cl.act(HR, sys, tp, siteAt).why === 'that ground is kept for the pad - plant it clear of the site', Cl.act(HR, sys, tp, siteAt).why);
var says = []; Op.tick(H1, T5 + 11 * DAY, { say: function (l) { says.push(l); } });
var H3 = levelGame(1); H3.op.announced = true; says = [];
for (dd = 0; dd < 20; dd++) Op.tick(H3, T5 + dd * DAY, { say: function (l) { says.push(l); } });
ok('it says once when it is level', says.length === 1 && says[0] === 'The site on ' + H3.rock.name + ' is level  -  a pad can go down there', says.join(' | '));
var H4 = JSON.parse(JSON.stringify({ drones: HL.drones, outposts: HL.outposts, claims: HL.claims }));
H4.here = star; H4.ship = { crew: [] }; var s4 = freshSys(); Op.refreshShelves(H4, s4, tR + DAY);
ok('loaded mid-dig, the same shelf', s4.byId[A] && s4.byId[A].shelf.p === Op.levelled(HL.op, tR + DAY) && s4.byId[A].shelf.p > 0 && s4.byId[A].shelf.p < 1);

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
