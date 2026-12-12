/* rockbody.test.js - a belt rock answers as a body when something stands
 * on it (2026-12-12, asteroid drones and the grav-drive).
 *
 *     node test/rockbody.test.js
 *
 * Rocks are hashed members of a field, on a closed-form rail, and are not
 * bodies: nothing could land on one or leave a drone there. Sim.rockBody
 * makes a stand-in that sys.byId resolves and sys.bodies never lists, so
 * the landing code that already exists runs on a rock. Pinned here: the
 * stand-in is the rail, a spot on it turns with the spin the renderer
 * draws, and a ship left standing on it for a month is still on it.
 */
'use strict';
var path = require('path');
var ROOT = path.resolve(__dirname, '..');
global.window = global;
function req(m) { return require(path.join(ROOT, 'src', m + '.js')); }
['vec3', 'rng', 'kepler', 'economy', 'generate', 'galaxy', 'sim'].forEach(req);
req('combat');
['rings', 'survey', 'mining'].forEach(req);
var V = global.V, Sim = global.Sim, Gen = global.Gen, Galaxy = global.Galaxy, Rings = global.Rings;

var pass = 0, fail = 0;
function ok(n, c, d) {
  if (c) { pass++; console.log('  ok   ' + n + (d ? '   ' + d : '')); }
  else { fail++; console.log('  FAIL  ' + n + (d ? '   ' + d : '')); }
}
var gal = Galaxy.build('kawartha');
var st = gal.stars.filter(function (s) { return s.id === 's353'; })[0];
var sys = Gen.generateSystem(st.seed, Galaxy.systemOpts(gal, st)); sys.starId = st.id;
var field = null;
(sys.belts || []).forEach(function (b) { (b.fields || []).forEach(function (f) { if (f.id === 'trojan-b6-f2') field = f; }); });
var ID = 'trojan-b6-f2:42';
var nBodies = sys.bodies.length;

var b = Sim.rockBody(sys, ID);
ok('a rock body comes back', !!b && b.kind === 'rock' && b.id === ID);
ok('resolves through byId', sys.byId[ID] === b);
ok('not in sys.bodies', sys.bodies.indexOf(b) < 0 && sys.bodies.length === nBodies);
ok('same object twice', Sim.rockBody(sys, ID) === b);
ok('unknown index is null', Sim.rockBody(sys, 'trojan-b6-f2:99999') === null);
ok('unknown field is null', Sim.rockBody(sys, 'nope:1') === null);
ok('a planet id is not a rock', Sim.rockBody(sys, sys.bodies[1].id) === null);
ok('isRock', Sim.isRock(b) && !Sim.isRock(sys.bodies[1]) && !Sim.isRock(null));
var m = Rings.fieldMember(field, 42, sys, 1000);
ok('radius is the rock size', b.radius === m.size, b.radius.toFixed(3) + ' km');
ok('has a mass, and a negligible pull', b.mass > 0 && Sim.surfaceG(b) < 1e-6, (Sim.surfaceG(b) * 1e6).toFixed(4) + ' mm/s2');
var bs = Sim.bodyState(b, sys, 1000);
ok('bodyState is the rail', V.dist(bs.pos, m.pos) < 1e-6 && V.dist(bs.vel, m.vel) < 1e-9);

/* A spot on it rides the drawn spin. */
var m0 = Rings.fieldMember(field, 42, sys, 0), basis0 = Rings.rockBasis(m0, 0);
var at = Sim.landSpot(b, sys, 0, V.add(m0.pos, V.scale(basis0.right, b.radius)));
ok('landSpot names the body', at.body === ID);
[0, 600, 86400 * 30].forEach(function (t) {
  var mt = Rings.fieldMember(field, 42, sys, t), bt = Rings.rockBasis(mt, t);
  var want = V.add(mt.pos, V.scale(bt.right, b.radius + at.elevation));
  var got = V.add(Sim.bodyState(b, sys, t).pos, Sim.surfaceOffset(b, at, t).pos);
  ok('spot follows the basis at t=' + t, V.dist(got, want) < 1e-5, (V.dist(got, want) * 1e6).toFixed(2) + ' mm');
});
/* A spot off the axes too, so latitude is exercised. */
var dir = V.norm(V.add(V.add(basis0.right, V.scale(basis0.up, 0.7)), V.scale(basis0.fwd, -0.4)));
var at2 = Sim.landSpot(b, sys, 0, V.add(m0.pos, V.scale(dir, b.radius)));
(function () {
  var t = 5000, mt = Rings.fieldMember(field, 42, sys, t), bt = Rings.rockBasis(mt, t);
  var d0 = { x: V.dot(dir, basis0.right), y: V.dot(dir, basis0.up), z: V.dot(dir, basis0.fwd) };
  var wantDir = V.add(V.add(V.scale(bt.right, d0.x), V.scale(bt.up, d0.y)), V.scale(bt.fwd, d0.z));
  var off = Sim.surfaceOffset(b, at2, t).pos;
  ok('an oblique spot turns with the rock', V.dist(V.norm(off), wantDir) < 1e-6);
  var h = 0.5;
  var p1 = Sim.surfaceOffset(b, at2, t - h).pos, p2 = Sim.surfaceOffset(b, at2, t + h).pos;
  var fd = V.scale(V.sub(p2, p1), 1 / (2 * h)), ov = Sim.surfaceOffset(b, at2, t).vel;
  ok('offset velocity is its derivative', V.dist(fd, ov) <= 1e-3 * Math.max(V.len(ov), 1e-12),
     (V.len(ov) * 1e6).toFixed(3) + ' mm/s');
  var cp = V.add(Sim.bodyState(b, sys, t).pos, off);
  ok('surfaceVelocity agrees with it', V.dist(Sim.surfaceVelocity(b, cp, sys, t), V.add(Sim.bodyState(b, sys, t).vel, ov)) < 1e-9);
  var v = V.norm({ x: 0.3, y: -0.8, z: 0.5 });
  ok('bodyFixedDir round trip', V.dist(Sim.bodyFixedDir(b, 500, Sim.bodyFixedDir(b, 500, v, true), false), v) < 1e-9);
  ok('bodyFixedDir is the basis', V.dist(Sim.bodyFixedDir(b, t, { x: 1, y: 0, z: 0 }, false), bt.right) < 1e-9);
})();

/* A month standing on it. */
var ship = { pos: V.zero(), vel: V.zero(), fwd: basis0.up, up: basis0.right, landed: true, landedOn: b, landedAt: at };
[0, 86400 * 30].forEach(function (t) {
  ok('updateLandedShip answers at t=' + t, Sim.updateLandedShip(ship, sys, t) === true);
  var c = Rings.fieldMember(field, 42, sys, t);
  var alt = V.dist(ship.pos, c.pos) - b.radius;
  ok('she is on the rock at t=' + t, Math.abs(alt) < 0.01, (alt * 1000).toFixed(1) + ' m');
  var p = ship.pos, h = 0.5;
  Sim.updateLandedShip(ship, sys, t - h); var a = ship.pos;
  Sim.updateLandedShip(ship, sys, t + h); var z = ship.pos;
  Sim.updateLandedShip(ship, sys, t);
  var fd = V.scale(V.sub(z, a), 1 / (2 * h));
  ok('and moving as she moves at t=' + t, V.dist(fd, ship.vel) < 1e-3 * V.len(ship.vel), V.len(ship.vel).toFixed(2) + ' km/s');
  ok('standing up from the surface at t=' + t, V.dot(ship.up, V.norm(V.sub(p, c.pos))) > 0.999);
});

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
