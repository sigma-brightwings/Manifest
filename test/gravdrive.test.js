/* gravdrive.test.js - the grav-drive sets a ship down on a rock
 * (2026-12-12, asteroid drones and the grav-drive).
 *
 *     node test/gravdrive.test.js
 *
 * Astra: "Build into the game a grav-drive to make the force of N-bodies
 * directly adjacent to you higher so you can land on them." A rock a few
 * hundred metres across pulls at a millionth of a g; nothing settles on it.
 * The drive pulls her at 2 m/s2 toward the one rock it holds, inside half a
 * kilometre, and brakes her to a settle the landing rule does not charge
 * for. Pinned: it lands her free and hands-off; it will not pull with the
 * gear up, on a boulder, in a ring, or by a world that does not need it,
 * and says which; a rock is solid only while it is held; any thrust lifts
 * her off again; and a rock blown out from under her leaves her adrift
 * with the rock's motion, not a planet's.
 */
'use strict';
var path = require('path');
var ROOT = path.resolve(__dirname, '..');
global.window = global;
['vec3', 'rng', 'slipspace', 'kepler', 'economy', 'generate', 'rings', 'sim', 'combat', 'hulls',
 'construction', 'weather', 'survey', 'gravity', 'start', 'save', 'mining', 'rockshelf'].forEach(function (m) {
  require(path.join(ROOT, 'src', m + '.js'));
});
var Galaxy = require(path.join(ROOT, 'src', 'galaxy.js'));
var V = global.V, Sim = global.Sim, C = global.Combat, Start = global.Start, Rings = global.Rings, Mining = global.Mining;

var pass = 0, fail = 0;
function ok(n, c, d) {
  if (c) { pass++; console.log('  ok   ' + n + (d ? '   ' + d : '')); }
  else { fail++; console.log('  FAIL  ' + n + (d ? '   ' + d : '')); }
}
var gal = Galaxy.build('kawartha');
var star = gal.stars.filter(function (s) { return s.id === 's353'; })[0];
var sys = global.Gen.generateSystem(star.seed, Galaxy.systemOpts(gal, star));
var field = null;
(sys.belts || []).forEach(function (b) { (b.fields || []).forEach(function (f) { if (f.id === 'trojan-b6-f2') field = f; }); });
function member(i, t) { return Rings.fieldMember(field, i, sys, t); }
var big = -1, small = -1;
for (var i = 0; i < field.count; i++) {
  var sz = member(i, 0).size;
  if (big < 0 && sz >= 0.15 && sz <= 0.6) big = i;
  if (small < 0 && sz < 0.04) small = i;
}
ok('a rock to land on and a boulder too small', big >= 0 && small >= 0,
   'rock ' + big + ' ' + (member(big, 0).size * 1000).toFixed(0) + ' m, boulder ' + small + ' ' + (member(small, 0).size * 1000).toFixed(0) + ' m');

function newGame() { return { here: star, t: 0, sys: sys }; }
/* A Sump with the mining start's kit and a grav-drive, `gap` km above rock i's
 * surface along the rock's own "right", matched with it plus `vin` km/s inward. */
function shipAt(i, gap, vin, withDrive) {
  var m = member(i, 0), bs = Rings.rockBasis(m, 0);
  var s = Sim.makeShip(V.add(m.pos, V.scale(bs.right, m.size + gap)), V.add(m.vel, V.scale(bs.right, -(vin || 0))));
  C.initShip(s);
  Start.outfitMining(s, { t: 0 });
  if (withDrive !== false && !Object.keys(s.fit).some(function (k) { return s.fit[k] === 'gravdrive'; })) {
    var r = C.fitItem ? C.fitItem(s, 'gravdrive') : null;
    if (!r || r.ok === false) { var slot = Object.keys(s.fit).filter(function (k) { return s.fit[k] === 'magnetometer'; })[0]; s.fit[slot] = 'gravdrive'; }
  }
  if (withDrive === false) Object.keys(s.fit).forEach(function (k) { if (s.fit[k] === 'gravdrive') s.fit[k] = null; });
  Sim.refreshShip(s);
  s.gear = true; s.thrust = V.zero(); s.throttle = 0;
  return s;
}
/* The game's own order: integrate, then the drive, at 20 Hz. */
function run(s, G, secs, until) {
  var last = null, h = 0.05;
  for (var k = 0; k < secs / h; k++) {
    if (!s.landed && !s.crashed) Sim.advanceShip(s, sys, G.t, h, 50);
    G.t += h;
    last = Sim.stepGravDrive(s, G, sys, G.t, h);
    if (s.landed && s.landedAt) Sim.updateLandedShip(s, sys, G.t);
    if (until && until(s, last)) break;
  }
  return last;
}

console.log('--- fitting it ---');
ok('it is in the catalogue, a utility', C.EQUIPMENT.gravdrive && C.EQUIPMENT.gravdrive.slot === 'utility' && C.EQUIPMENT.gravdrive.kind === 'gravdrive');
var probe = shipAt(big, 0.4, 0);
var fs0 = C.fitSummary(probe);
ok('the Sump carries it with the mining kit', fs0.powerUsed <= fs0.powerCap, fs0.powerUsed + ' / ' + fs0.powerCap + ' MW');
var bare = shipAt(big, 0.4, 0, false), Gb = newGame();
var tb = Sim.toggleGravDrive(bare, Gb, sys, 0);
ok('refuses unfitted, in words', tb.ok === false && tb.why === 'no grav-drive fitted' && !bare.gravOn);
var on = Sim.toggleGravDrive(probe, newGame(), sys, 0);
ok('switches on', on.ok && on.on === true && probe.gravOn === true && typeof on.text === 'string');
ok('and off', Sim.toggleGravDrive(probe, newGame(), sys, 0).on === false && probe.gravOn === false);

console.log('--- the settle ---');
var G = newGame(), s = shipAt(big, 0.4, 0), hull0 = s.hullHp;
Sim.toggleGravDrive(s, G, sys, 0);
var first = Sim.stepGravDrive(s, G, sys, 0, 0.05);
ok('it holds the rock below her', first.held && first.held.id === field.id + ':' + big, first.held && first.held.name);
run(s, G, 600, function (x) { return x.landed; });
ok('settles and lands, hands off', s.landed && !s.crashed && s.landedOn && s.landedOn.kind === 'rock', 'in ' + G.t.toFixed(0) + ' s');
ok('in under ten minutes from 400 m', G.t < 600);
ok('the touchdown is free', s.hullHp === hull0);
ok('at the settle speed or under', s.touchdown && s.touchdown.speed <= Sim.GRAV_SETTLE + 1e-6, s.touchdown && (s.touchdown.speed * 1000).toFixed(2) + ' m/s');
ok('she has a spot on it', s.landedAt && s.landedAt.body === field.id + ':' + big);
var gnd0 = Sim.rockGround(s.landedOn, sys, G.t, s.pos), cen0 = V.dist(s.pos, Sim.bodyState(s.landedOn, sys, G.t).pos);
ok('standing on the drawn surface, not the round one', cen0 - gnd0 > 0 && cen0 - gnd0 < 0.012, ((cen0 - gnd0) * 1000).toFixed(1) + ' m above the ground; the round size is ' + ((s.landedOn.radius - gnd0) * 1000).toFixed(0) + ' m off it');
var tOn = G.t;
run(s, G, 30);
var c1 = member(big, G.t);
ok('thirty seconds on she is still on it', s.landed && Math.abs(V.dist(s.pos, c1.pos) - Sim.rockGround(s.landedOn, sys, G.t, s.pos)) < 0.02);
Sim.toggleGravDrive(s, G, sys, G.t);
run(s, G, 30);
ok('switching the drive off does not throw her off', s.landed && !s.gravOn);

console.log('--- lifting ---');
s.throttle = 1;
var lo = Sim.liftOff(s, sys, G.t);
ok('any thrust lifts her off a rock', lo.ok === true && !s.landed && !s.landedOn);
Sim.toggleGravDrive(s, G, sys, G.t);
var p0 = V.dist(s.pos, member(big, G.t).pos);
s.thrust = V.zero(); s.throttle = 0;
run(s, G, 2);
ok('the drive lets her go for a moment after a lift', !s.landed && V.dist(s.pos, member(big, G.t).pos) >= p0 - 1e-4);
run(s, G, 600, function (x) { return x.landed; });
ok('and left on, takes her back down', s.landed === true);

console.log('--- what it refuses ---');
G = newGame(); s = shipAt(big, 0.4, 0); s.gear = false; Sim.toggleGravDrive(s, G, sys, 0);
var st0 = V.dist(s.pos, member(big, 0).pos);
var res = run(s, G, 20);
ok('gear up: held, not pulled, and told', res.held && res.why === 'gear down first' && Math.abs(V.dist(s.pos, member(big, G.t).pos) - st0) < 0.002 && !s.landed);
G = newGame(); s = shipAt(big, 0.6, 0); Sim.toggleGravDrive(s, G, sys, 0);
res = run(s, G, 5);
ok('600 m out: nothing close enough to hold', res.held === null && res.why === 'nothing close enough to hold');
G = newGame(); s = shipAt(small, 0.1, 0); Sim.toggleGravDrive(s, G, sys, 0);
res = run(s, G, 5);
ok('a boulder is not held', res.held === null && !s.landed, res.why);
G = newGame(); s = shipAt(big, 0.2, 0.01); /* drive off, drifting in at 10 m/s */
run(s, G, 60);
ok('drive off: a rock is not solid', !s.landed && !s.crashed);
G = newGame(); s = shipAt(big, 0.4, 0.05); hull0 = s.hullHp; Sim.toggleGravDrive(s, G, sys, 0);
run(s, G, 400, function (x) { return x.landed; });   // the ground can be well inside the round size
ok('a 50 m/s arrival is braked or charged, never free above 20 m/s',
   s.landed && (s.hullHp < hull0 || s.touchdown.speed <= 0.02), s.touchdown && (s.touchdown.speed * 1000).toFixed(1) + ' m/s, hull ' + s.hullHp + '/' + hull0);

/* By a world that needs no help. */
var world = sys.bodies.filter(function (b) { return b.kind === 'planet' && !b.atmosphere && Sim.surfaceG(b) >= Sim.GRAV_PULL; })[0] ||
            sys.bodies.filter(function (b) { return b.kind === 'planet' && Sim.surfaceG(b) >= Sim.GRAV_PULL; })[0];
G = newGame(); s = shipAt(big, 0.4, 0);
var ws = Sim.bodyState(world, sys, 0);
s.pos = V.add(ws.pos, { x: world.radius + 0.3, y: 0, z: 0 }); s.vel = V.clone(ws.vel);
Sim.toggleGravDrive(s, G, sys, 0);
var v0 = V.clone(s.vel);
res = Sim.stepGravDrive(s, G, sys, 0, 0.05);
ok('by a real world: too heavy to need it, and nothing changed', res.held === null && res.why === 'too heavy to need it' && V.dist(s.vel, v0) === 0, world.name);
/* In a ring. */
var ringed = sys.bodies.filter(function (b) { return b.ring; })[0];
if (ringed) {
  var rs = Sim.bodyState(ringed, sys, 0), rr = (ringed.ring.inner + ringed.ring.outer) / 2;
  G = newGame(); s = shipAt(big, 0.4, 0);
  var found = null;
  for (var a = 0; a < 720 && !found; a++) {
    var p = V.add(rs.pos, { x: rr * Math.cos(a / 114.6), y: rr * Math.sin(a / 114.6), z: 0 });
    var near = Mining.rocksNear(G, sys, p, 0, 0.4);
    if (near.length) found = near[0];
  }
  if (found) {
    s.pos = V.add(found.pos, { x: 0, y: 0, z: found.size + 0.1 }); s.vel = V.clone(found.vel);
    Sim.toggleGravDrive(s, G, sys, 0); v0 = V.clone(s.vel);
    res = Sim.stepGravDrive(s, G, sys, 0, 0.05);
    ok('in a ring: ring ice will not hold a ship', res.held === null && res.why === 'ring ice will not hold a ship' && V.dist(s.vel, v0) === 0);
  } else ok('in a ring: (no chunk big enough found in this ring to try)', true);
} else ok('in a ring: (no ringed world in this system)', true);
/* Beside a station. */
var stn = sys.bodies.filter(function (b) { return b.kind === 'station'; })[0];
if (stn) {
  var ss = Sim.bodyState(stn, sys, 0);
  G = newGame(); s = shipAt(big, 0.4, 0); s.pos = V.add(ss.pos, { x: stn.radius + 0.2, y: 0, z: 0 }); s.vel = V.clone(ss.vel);
  Sim.toggleGravDrive(s, G, sys, 0);
  res = Sim.stepGravDrive(s, G, sys, 0, 0.05);
  ok('beside a station: nothing to hold', res.held === null && res.why === 'nothing close enough to hold');
}

console.log('--- the rock goes ---');
G = newGame(); s = shipAt(big, 0.1, 0); Sim.toggleGravDrive(s, G, sys, 0);
run(s, G, 600, function (x) { return x.landed; });
G.shattered = {}; G.shattered[Mining.rockKey(G, { id: field.id + ':' + big })] = G.t;
res = Sim.stepGravDrive(s, G, sys, G.t, 0.05);
var rail = member(big, G.t);
ok('a rock blown from under her leaves her adrift', !s.landed && !s.landedOn && !s.landedAt && !s.crashed && res.lost === true);
ok('with the rock\'s own motion', V.dist(s.vel, rail.vel) < 0.02, (V.dist(s.vel, rail.vel) * 1000).toFixed(2) + ' m/s off the rail');
res = run(s, G, 5);
ok('and the drive will not hold what is not there', res.held === null);

console.log('--- from as high as it reaches ---');
(function () {
  var g3 = newGame(), q = shipAt(big, 0.49, 0); q.gravOn = true;
  var most = 0, top = V.dist(q.pos, member(big, 0).pos) - Sim.rockGround(Sim.rockBody(sys, field.id + ':' + big), sys, 0, q.pos);
  run(q, g3, 600, function (x) { most = Math.max(most, V.dist(x.vel, Sim.surfaceVelocity(Sim.rockBody(sys, field.id + ':' + big), x.pos, sys, g3.t))); return x.landed; });
  ok('down in under a minute and a half', q.landed && g3.t < 90, g3.t.toFixed(0) + ' s from ' + (top * 1000).toFixed(0) + ' m, at most ' + (most * 1000).toFixed(1) + ' m/s');
  ok('and still arriving at the settling pace', q.touchdown.speed < 0.0045 && q.hullHp === q.hullMax, (q.touchdown.speed * 1000).toFixed(2) + ' m/s');
})();

console.log('--- ground a drone is levelling ---');
(function () {
  var RS = global.RockShelf, b = Sim.rockBody(sys, field.id + ':' + big), spec = RS.site(b.rockRef.shape, b.radius, [0.5, 0.6, 0.62], []);
  function above(gapKm) {
    var q = shipAt(big, 0.3, 0), bs = Rings.rockBasis({ spin: b.rockRef.spin }, 0), c = spec.c;
    var d = V.add(V.add(V.scale(bs.right, c[0]), V.scale(bs.up, c[1])), V.scale(bs.fwd, c[2]));
    q.pos = V.addScaled(Sim.bodyPosition(b, sys, 0), d, Sim.rockGroundDir(b, c[0], c[1], c[2]) + gapKm);
    q.vel = Sim.surfaceVelocity(b, q.pos, sys, 0); q.gravOn = true;
    return q;
  }
  b.shelf = { spec: spec, p: 0.4 };
  var g2 = newGame(), q = above(0.2), r = run(q, g2, 240);
  var alt = V.dist(q.pos, Sim.bodyPosition(b, sys, g2.t)) - Sim.rockGround(b, sys, g2.t, q.pos);
  ok('no landing on it while it digs', !q.landed && /levelling that ground/.test(r.why || ''), r.why);
  ok('she is held sixty metres up', Math.abs(alt - 0.06) < 0.008, (alt * 1000).toFixed(1) + ' m');
  q = above(0.01); g2 = newGame(); run(q, g2, 60);
  alt = V.dist(q.pos, Sim.bodyPosition(b, sys, g2.t)) - Sim.rockGround(b, sys, g2.t, q.pos);
  ok('and put back up there from below', !q.landed && alt > 0.05, (alt * 1000).toFixed(1) + ' m');
  b.shelf.p = 1; g2 = newGame(); q = above(0.2); run(q, g2, 240, function (x) { return x.landed; }); run(q, g2, 1);
  var bs2 = Rings.rockBasis({ spin: b.rockRef.spin }, g2.t), n = spec.n, nW = V.add(V.add(V.scale(bs2.right, n[0]), V.scale(bs2.up, n[1])), V.scale(bs2.fwd, n[2]));
  ok('level: she sets down flat on it', q.landed && !q.crashed && V.dot(q.up, nW) > 0.99999 && RS.within(spec, Math.cos(q.landedAt.lat) * Math.cos(q.landedAt.lon), Math.cos(q.landedAt.lat) * Math.sin(q.landedAt.lon), Math.sin(q.landedAt.lat)));
  b.shelf = null;
})();

console.log('--- docked, it does nothing ---');
G = newGame(); s = shipAt(big, 0.3, 0); Sim.toggleGravDrive(s, G, sys, 0); s.docked = 'pad';
v0 = V.clone(s.vel);
res = Sim.stepGravDrive(s, G, sys, 0, 0.05);
ok('a docked ship is left alone', res.held === null && V.dist(s.vel, v0) === 0);

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
