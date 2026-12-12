/* rockdrone.test.js - a mining drone on a belt rock (2026-12-12).
 *
 *     node test/rockdrone.test.js
 *
 * Astra: "make drones work on asteroids as well as planets", "require a
 * claim on the belt". Landed on a rock (sim.js rockBody, the grav-drive),
 * N plants a drone exactly as on a world: it needs the belt's claim and a
 * survey that has read something, digs what the rock's look favours at the
 * BELT's grade and no better, fills the same hopper at the same rate, is
 * emptied and picked up with the same keys, books its tonnes to the belt's
 * ledger, rides its rock for as long as it is left there, and is lost with
 * the rock if the rock is destroyed. A planet drone in the same career is
 * untouched by any of it.
 */
'use strict';
var path = require('path');
var ROOT = path.resolve(__dirname, '..');
global.window = global;
['vec3', 'rng', 'slipspace', 'kepler', 'economy', 'generate', 'rings', 'sim', 'combat', 'survey', 'mining', 'claims'].forEach(function (m) {
  require(path.join(ROOT, 'src', m + '.js'));
});
var Galaxy = require(path.join(ROOT, 'src', 'galaxy.js'));
var V = global.V, Sim = global.Sim, Rings = global.Rings, Mining = global.Mining, Cl = global.Claims, Sv = global.Survey;
var DAY = 86400;
var pass = 0, fail = 0;
function ok(n, c, d) {
  if (c) { pass++; console.log('  ok   ' + n + (d ? '   ' + d : '')); }
  else { fail++; console.log('  FAIL  ' + n + (d ? '   ' + d : '')); }
}
var gal = Galaxy.build('kawartha');
var star = gal.stars.filter(function (s) { return s.id === 's353'; })[0];
var sys = global.Gen.generateSystem(star.seed, Galaxy.systemOpts(gal, star));
var belt = null, field = null;
(sys.belts || []).forEach(function (b) { (b.fields || []).forEach(function (f) { if (f.id === 'trojan-b6-f2') { field = f; belt = b; } }); });
var idx = -1;
for (var i = 0; i < field.count && idx < 0; i++) if (Rings.fieldMember(field, i, sys, 0).size >= 0.15) idx = i;
var RID = field.id + ':' + idx, KEY = 's353:' + belt.id, t0 = 100 * DAY;

function game() {
  var G = { here: star, sys: sys, t: t0, surveys: {}, claims: {}, drones: [], extracted: {} };
  var body = Sim.rockBody(sys, RID), m = Rings.fieldMember(field, idx, sys, t0), bs = Rings.rockBasis(m, t0);
  var s = Sim.makeShip(V.add(m.pos, V.scale(bs.right, body.radius + 0.004)), V.clone(m.vel));
  Sim.refreshShip(s);
  s.cargo = {}; s.cargoCap = 200; s.credits = 20000; s.drones = 2;
  s.landed = true; s.landedOn = body; s.landedAt = Sim.landSpot(body, sys, t0, s.pos);
  G.ship = s;
  return G;
}
function readAll(G) {
  var rec = G.surveys[KEY] = { cov: 1 };
  /* Whatever shape "read" takes for a belt record, make every deposit read. */
  Sv.deposits(belt, null).forEach(function (r) { if (Sv.markRead) Sv.markRead(rec, r.cid); });
  return rec;
}

console.log('--- what it needs ---');
var G = game();
ok('landedWorld is the rock', Cl.landedWorld(G, sys) === G.ship.landedOn && Sim.isRock(Cl.landedWorld(G, sys)));
var r = Cl.act(G, sys, t0);
ok('no claim: refused, naming the belt', !r.ok && r.why === 'no live claim on ' + belt.name + ' - file one at any desk', r.why);
G.claims[KEY] = { key: KEY, body: belt.id, name: belt.name, t: t0, until: t0 + 365 * DAY };
r = Cl.act(G, sys, t0);
ok('a claim but nothing surveyed: refused', !r.ok && r.why === 'nothing your survey has read here that a drone can dig', r.why);
var rec = readAll(G);
var rows = Sv.remaining(G, KEY, Sv.deposits(belt, null)).filter(function (x) { return x.cid !== 'hydrogen' && Sv.readable(rec, x.cid); });
ok('the survey reads something in this belt', rows.length > 0, rows.map(function (x) { return x.cid + ' ' + x.grade.toFixed(2); }).join(', '));
G.ship.drones = 0;
r = Cl.act(G, sys, t0);
ok('no drone aboard: refused', !r.ok && r.why === 'no drones aboard - the desk sells them');
G.ship.drones = 2;

console.log('--- planting ---');
r = Cl.act(G, sys, t0);
var d = G.drones[0];
ok('N plants one', r.ok && G.drones.length === 1 && G.ship.drones === 1, r.text || r.why);
ok('it knows its rock and its belt', d && d.body === RID && d.key === KEY && d.rock && d.rock.fieldId === field.id && d.rock.i === idx && d.rock.beltId === belt.id);
ok('it stands where she stands', Math.abs(d.at.lat - G.ship.landedAt.lat) < 1e-12 && Math.abs(d.at.lon - G.ship.landedAt.lon) < 1e-12);
var row = rows.filter(function (x) { return x.cid === d.cid; })[0];
ok('it digs something the survey read', !!row, d.cid);
ok('at the belt\'s grade, never better', row && d.grade > 0 && d.grade <= row.grade + 1e-12, d.grade.toFixed(3) + ' of ' + (row && row.grade.toFixed(3)));
var lean = Mining.LEAN[G.ship.landedOn.rockRef.kind] || Mining.LEAN.stone, Eco = global.Economy;
var bestV = -1, bestC = null;
rows.forEach(function (x) { var v = x.grade * (lean[x.cid] || 0.2) * (Eco.BY_ID[x.cid] ? Eco.BY_ID[x.cid].base : 1); if (v > bestV) { bestV = v; bestC = x.cid; } });
ok('and what a ' + G.ship.landedOn.rockRef.kind + ' rock favours', d.cid === bestC, d.cid + ' / ' + bestC);
ok('the line names the field', /rock/i.test(r.text) && r.text.indexOf((Sv.NAMES[d.cid] || d.cid).toLowerCase()) >= 0, r.text);

console.log('--- digging ---');
var t20 = t0 + 20 * DAY, h = Cl.hopper(G, d, t20), want = Math.min(Cl.HOPPER, Cl.DRONE_RATE * d.grade * 20);
ok('twenty days fill the hopper at the planet drone\'s rate', h.stripped ? h.tonnes <= want + 1e-6 : Math.abs(h.tonnes - want) < 1e-6,
   h.tonnes.toFixed(2) + ' t' + (h.stripped ? ' (thieves had been)' : ''));
var p30 = Cl.groundPos(sys, d, t0 + 30 * DAY), c30 = Rings.fieldMember(field, idx, sys, t0 + 30 * DAY);
var g30 = Sim.rockGround(G.ship.landedOn, sys, t0 + 30 * DAY, p30);
ok('a month on it is still on its rock', Math.abs(V.dist(p30, c30.pos) - g30) < 0.01, ((V.dist(p30, c30.pos) - g30) * 1000).toFixed(1) + ' m');
/* A fresh system has no stand-in cached: the drone must still be found. */
var sys2 = global.Gen.generateSystem(star.seed, Galaxy.systemOpts(gal, star));
var p2 = Cl.groundPos(sys2, d, t20);
ok('found in a freshly generated system too', !!p2 && V.dist(p2, Cl.groundPos(sys, d, t20)) < 1e-6);

console.log('--- emptying and picking up ---');
G.t = t20; Sim.updateLandedShip(G.ship, sys, t20);
ok('she is beside it', Cl.dronesNear(G, sys, t20).length === 1);
r = Cl.act(G, sys, t20);
var took = G.ship.cargo[d.cid] || 0;
ok('N beside it empties the hopper into the hold', r.ok && took === Math.floor(h.tonnes) && took > 0, r.text);
ok('booked to the belt\'s ledger', G.extracted[KEY] && G.extracted[KEY][d.cid] === took);
r = Cl.recover(G, sys, t20);
ok('Shift+N takes it back aboard', r.ok && G.drones.length === 0 && G.ship.drones === 2, r.text || r.why);

console.log('--- a lapsed claim, a lost rock, a planet drone ---');
G = game(); G.claims[KEY] = { key: KEY, body: belt.id, name: belt.name, t: t0, until: t0 + 10 * DAY }; readAll(G);
Cl.act(G, sys, t0); d = G.drones[0];
var hl = Cl.hopper(G, d, t0 + 50 * DAY);
ok('a lapsed belt claim stops the digging', hl.tonnes <= Cl.DRONE_RATE * d.grade * 10 + 1e-6, hl.tonnes.toFixed(2) + ' t');
var world = sys.bodies.filter(function (b) { return b.kind === 'planet'; })[0];
var pd = { id: 'drone-p', key: 's353:' + world.id, star: 's353', body: world.id, name: world.name, at: { lat: 0.1, lon: 0.2, elevation: 0 },
           cid: 'ores', grade: 0.3, t0: t0, baseT: t0, base: 0, stripRate: 0.005 };
G.drones.push(pd);
ok('nothing is swept while the rock stands', Cl.sweepRocks(G, sys, t0 + DAY).length === 0 && G.drones.length === 2);
G.shattered = {}; G.shattered[Mining.rockKey(G, { id: RID })] = t0 + DAY;
var msgs = Cl.sweepRocks(G, sys, t0 + 2 * DAY);
ok('the rock destroyed: its drone is lost, and said', msgs.length === 1 && /Drone lost with its rock/.test(msgs[0]) && msgs[0].indexOf(field.name) >= 0, msgs[0]);
ok('the planet drone is untouched', G.drones.length === 1 && G.drones[0] === pd);
ok('and is not swept twice', Cl.sweepRocks(G, sys, t0 + 3 * DAY).length === 0);

/* A DRONE ON ANOTHER ROCK IS NOT BESIDE YOU (2026-12-12, the branch review).
 * NEAR_KM is 40 km, which on a world is "beside you" and in a field is a
 * third of the field: N on a second rock emptied the first rock's drone
 * from 13 km off instead of planting, and Shift+N fetched it across space. */
console.log('--- a second rock, inside 40 km of the first ---');
(function () {
  var G = game(); readAll(G); Cl.fileClaim(G, sys, belt, t0);
  var r1 = Cl.act(G, sys, t0);
  var home = Rings.fieldMember(field, idx, sys, t0), j = -1, far = 0;
  for (var i = 0; i < field.count && j < 0; i++) {
    if (i === idx) continue;
    var mi = Rings.fieldMember(field, i, sys, t0);
    if (mi.size >= 0.15 && V.dist(mi.pos, home.pos) < Cl.NEAR_KM) { j = i; far = V.dist(mi.pos, home.pos); }
  }
  ok('there is a second landable rock inside 40 km', r1.ok && j >= 0, far.toFixed(1) + ' km off');
  if (j < 0) return;
  var b2 = Sim.rockBody(sys, field.id + ':' + j), m2 = Rings.fieldMember(field, j, sys, t0), bs2 = Rings.rockBasis(m2, t0);
  var s = G.ship;
  s.pos = V.add(m2.pos, V.scale(bs2.right, b2.radius + 0.004)); s.vel = V.clone(m2.vel);
  s.landedOn = b2; s.landedAt = Sim.landSpot(b2, sys, t0, s.pos); Sim.updateLandedShip(s, sys, t0);
  ok('the first rock\'s drone is not beside her', Cl.dronesNear(G, sys, t0).length === 0);
  var r2 = Cl.act(G, sys, t0);
  ok('N plants the second drone here', r2.ok && G.drones.length === 2 && G.drones[1].body === b2.id && s.drones === 0, r2.text || r2.why);
  var r3 = Cl.recover(G, sys, t0);
  ok('Shift+N takes back this rock\'s drone, not the other', r3.ok && G.drones.length === 1 && G.drones[0].body === RID, r3.text || r3.why);
})();

/* THE DESK AND A BELT (the same review): a belt is no nav lock, so it could
 * never be renewed, and a swept belt lost the one row to any world mapped
 * as well. Belts get rows of their own - one to file, one to renew. */
console.log('--- what the desk offers for belts ---');
(function () {
  var G = game();
  ok('nothing swept, nothing offered', Cl.beltOffers && !Cl.beltOffers(G, sys, t0).file && !Cl.beltOffers(G, sys, t0).renew);
  if (!Cl.beltOffers) return;
  readAll(G);
  var world = sys.bodies.filter(function (b) { return b.kind === 'planet'; })[0];
  G.surveys['s353:' + world.id] = { cov: 1 };
  var o = Cl.beltOffers(G, sys, t0);
  ok('a swept belt is offered beside a world mapped as well', o.file === belt && !o.renew);
  Cl.fileClaim(G, sys, belt, t0);
  o = Cl.beltOffers(G, sys, t0 + 300 * DAY);
  ok('held, it is offered for renewal and not to file', o.renew === belt && o.file !== belt);
  var until = G.claims[KEY].until, got = Cl.fileClaim(G, sys, o.renew, t0 + 300 * DAY);
  ok('and renewing adds its year', got.ok && G.claims[KEY].until > until);
})();

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
