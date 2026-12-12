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
  /* The drawn surface along +right, and stood off it along that face's own normal. */
  var sf = Rings.rockSurface(b.rockRef.shape, Math.cos(at.lat) * Math.cos(at.lon), Math.cos(at.lat) * Math.sin(at.lon), Math.sin(at.lat));   // the spot's own direction: +right is a mesh vertex, where 'the' face turns on the last bit
  var nW = V.add(V.add(V.scale(bt.right, sf.n[0]), V.scale(bt.up, sf.n[1])), V.scale(bt.fwd, sf.n[2]));
  var want = V.add(V.add(mt.pos, V.scale(bt.right, b.radius * sf.r)), V.scale(nW, at.elevation));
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
  ok('an oblique spot turns with the rock', V.dist(V.norm(Sim.surfaceOffset(b, { lat: at2.lat, lon: at2.lon, elevation: 0 }, t).pos), wantDir) < 1e-6);   // its foot: the stand-off leans along the face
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
  var alt = V.dist(ship.pos, c.pos) - Sim.rockGround(b, sys, t, ship.pos) - 0.004;   // near enough: the ground along her own line, less her stand
  ok('she is on the rock at t=' + t, Math.abs(alt) < 0.01, (alt * 1000).toFixed(1) + ' m');
  var p = ship.pos, h = 0.5;
  Sim.updateLandedShip(ship, sys, t - h); var a = ship.pos;
  Sim.updateLandedShip(ship, sys, t + h); var z = ship.pos;
  Sim.updateLandedShip(ship, sys, t);
  var fd = V.scale(V.sub(z, a), 1 / (2 * h));
  ok('and moving as she moves at t=' + t, V.dist(fd, ship.vel) < 1e-3 * V.len(ship.vel), V.len(ship.vel).toFixed(2) + ' km/s');
  ok('standing up from the surface at t=' + t, V.dot(ship.up, V.norm(V.sub(p, c.pos))) > 0.5);   // outward, and square to her face - which is not the line to the centre (below)
});

/* THE GROUND IS WHERE THE ROCK IS DRAWN (2026-12-12). Seen in the browser:
 * a Sump "landed" on rock 42 hanging in space beside it. A rock's size is
 * the radius its mesh is scaled by, and the mesh is a lumpy potato whose
 * surface runs from about half that to a little over it (rings.js
 * rockMesh), so a ship set down at 'size' from the centre floated tens to
 * hundreds of metres clear on a low face and would have been inside a high
 * one. The landing spot is on the surface the close-up mesh draws. */
console.log('--- the ground is the drawn surface ---');
(function () {
  var mesh = Rings.rockMesh(b.rockRef.shape, 'stone', 2);
  var lo = Infinity, hi = 0;
  mesh.v.forEach(function (p) { var l = Math.hypot(p[0], p[1], p[2]); lo = Math.min(lo, l); hi = Math.max(hi, l); });
  ok('the drawn rock is far from round', hi - lo > 0.15, 'surface from ' + lo.toFixed(2) + ' to ' + hi.toFixed(2) + ' of its size');
  var worst = 0;
  for (var i = 0; i < mesh.v.length; i += 37) {
    var p = mesh.v[i], l = Math.hypot(p[0], p[1], p[2]);
    worst = Math.max(worst, Math.abs(Rings.rockSurfaceR(b.rockRef.shape, p[0] / l, p[1] / l, p[2] / l) - l));
  }
  ok('rockSurfaceR finds the mesh\'s own surface along a vertex', worst < 1e-6, 'worst ' + worst.toExponential(1));
  var seen = [], offs = [];
  for (var k = 0; k < 40; k++) {
    var la = Math.asin(-0.95 + 1.9 * ((k * 0.618) % 1)), lon = k * 2.399;
    var R1 = Rings.rockSurfaceR(b.rockRef.shape, Math.cos(la) * Math.cos(lon), Math.cos(la) * Math.sin(lon), Math.sin(la));
    seen.push(R1);
    var o = Sim.surfaceOffset(b, { lat: la, lon: lon, elevation: 0 }, 500);
    offs.push(Math.abs(V.len(o.pos) - b.radius * R1));
  }
  ok('every direction has ground, inside the mesh\'s range', seen.every(function (x) { return x >= lo - 1e-9 && x <= hi + 1e-9; }), Math.min.apply(null, seen).toFixed(2) + ' to ' + Math.max.apply(null, seen).toFixed(2));
  ok('a spot on the rock is on that ground', Math.max.apply(null, offs) < 1e-9);
  /* Along +right the mesh point is right * R: the basis the renderer draws in. */
  var m5 = Rings.fieldMember(field, 42, sys, 500), b5 = Rings.rockBasis(m5, 500);
  var o5 = Sim.surfaceOffset(b, { lat: 0, lon: 0, elevation: 0 }, 500);
  ok('in the basis the rock is drawn in', V.dist(o5.pos, V.scale(b5.right, b.radius * Rings.rockSurfaceR(b.rockRef.shape, 1, 0, 0))) < 1e-9);
  /* SQUARE TO THE FACE, NOT TO THE CENTRE. The second look in the browser:
   * at the right height and buried to the engines, because on a rock this
   * lumpy the face under her can slope forty degrees off the line to the
   * centre, and 'up' was that line. */
  var steep = 0, tilted = null;
  for (var q = 0; q < 60; q++) {
    var la2 = Math.asin(-0.9 + 1.8 * ((q * 0.618) % 1)), lo2 = q * 2.399;
    var d2 = [Math.cos(la2) * Math.cos(lo2), Math.cos(la2) * Math.sin(lo2), Math.sin(la2)];
    var s2 = Rings.rockSurface(b.rockRef.shape, d2[0], d2[1], d2[2]);
    var cosS = s2.n[0] * d2[0] + s2.n[1] * d2[1] + s2.n[2] * d2[2];
    if (Math.abs(Math.hypot(s2.n[0], s2.n[1], s2.n[2]) - 1) > 1e-9 || !(cosS > 0)) { ok('a face normal is a unit vector pointing out', false, JSON.stringify(s2.n)); }
    if (Math.acos(Math.min(1, cosS)) > steep) { steep = Math.acos(Math.min(1, cosS)); tilted = { lat: la2, lon: lo2, elevation: 0.004 }; }
  }
  ok('this rock has faces that slope hard off the line to its centre', steep > 0.3, (steep * 180 / Math.PI).toFixed(0) + ' degrees at the steepest sampled');
  var sh2 = { pos: V.zero(), vel: V.zero(), fwd: basis0.up, up: basis0.right, landed: true, landedOn: b, landedAt: { body: ID, lat: tilted.lat, lon: tilted.lon, elevation: 0.004 } };
  Sim.updateLandedShip(sh2, sys, 500);
  var c5 = Rings.fieldMember(field, 42, sys, 500), bb = Rings.rockBasis(c5, 500);
  var dl = [Math.cos(tilted.lat) * Math.cos(tilted.lon), Math.cos(tilted.lat) * Math.sin(tilted.lon), Math.sin(tilted.lat)];
  var sfc = Rings.rockSurface(b.rockRef.shape, dl[0], dl[1], dl[2]);
  function toW(a) { return V.add(V.add(V.scale(bb.right, a[0]), V.scale(bb.up, a[1])), V.scale(bb.fwd, a[2])); }
  var foot = V.add(c5.pos, V.scale(toW(dl), b.radius * sfc.r)), nrmW = toW(sfc.n);
  ok('on that face she stands square to it', V.dist(sh2.up, nrmW) < 1e-9, 'her up is ' + (Math.acos(Math.min(1, V.dot(sh2.up, toW(dl)))) * 180 / Math.PI).toFixed(0) + ' degrees off the line to the centre');
  ok('four metres off the face, measured along it', Math.abs(V.dot(V.sub(sh2.pos, foot), nrmW) - 0.004) < 1e-6 && V.dist(sh2.pos, V.add(foot, V.scale(nrmW, 0.004))) < 1e-6);   // a millimetre: these are positions a billion km from the star
  ok('nose level with the face', Math.abs(V.dot(sh2.fwd, sh2.up)) < 1e-9 && Math.abs(V.len(sh2.fwd) - 1) < 1e-9);
  ok('Sim.rockGround gives that height for a point in space', Math.abs(Sim.rockGround(b, sys, 500, V.add(m5.pos, V.scale(b5.right, 9))) - b.radius * Rings.rockSurfaceR(b.rockRef.shape, 1, 0, 0)) < 1e-9);
})();

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
