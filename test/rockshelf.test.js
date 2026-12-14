/* rockshelf.test.js - a flat site cut into a rock (2026-12-13, the rock
 * outpost).
 *
 *     node test/rockshelf.test.js
 *
 * A landing pad wants level ground and a belt rock has none. The shelf is
 * a plane laid into the rock's drawn mesh. What has to hold is the lesson
 * the first rock landing taught: the ground a hull stands on and the
 * ground that is drawn are ONE surface - here at every stage of the cut.
 */
'use strict';
var path = require('path');
var ROOT = path.resolve(__dirname, '..');
global.window = global;
function req(m) { return require(path.join(ROOT, 'src', m + '.js')); }
['vec3', 'rng', 'kepler', 'economy', 'generate', 'galaxy', 'sim'].forEach(req);
req('combat');
['rings', 'survey', 'mining', 'rockshelf'].forEach(req);
var V = global.V, Sim = global.Sim, Gen = global.Gen, Galaxy = global.Galaxy, Rings = global.Rings, RS = global.RockShelf;

var pass = 0, fail = 0;
function ok(n, c, d) {
  if (c) { pass++; console.log('  ok   ' + n + (d ? '   ' + d : '')); }
  else { fail++; console.log('  FAIL  ' + n + (d ? '   ' + d : '')); }
}
function hash(a, b, c) {
  var h = (a * 374761393 + b * 668265263 + c * 2147483647 + 1013904223) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177); h = Math.imul(h ^ (h >>> 16), 2246822519);
  return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
}
function dirOf(a, b) {                                      // an even spread over the sphere
  var z = 2 * a - 1, s = Math.sqrt(1 - z * z), p = 2 * Math.PI * b;
  return [s * Math.cos(p), s * Math.sin(p), z];
}
function dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
function unit(a) { var l = Math.hypot(a[0], a[1], a[2]); return [a[0] / l, a[1] / l, a[2] / l]; }
function natural(shape, e) { var s = Rings.rockSurface(shape, e[0], e[1], e[2]); return { r: s.r, n: s.n.slice() }; }
function ground(spec, p, shape, e) { return RS.ground(spec, p, e[0], e[1], e[2], natural(shape, e)); }
/* A direction through the floor, `q` of the way out to the rim along spoke `k`. */
function through(spec, k, q) {
  var s = k * spec.rim.length, i = Math.floor(s) % spec.rim.length, j = (i + 1) % spec.rim.length, f = s - Math.floor(s);
  var mid = [0, 1, 2].map(function (m) { return spec.rim[i][m] * (1 - f) + spec.rim[j][m] * f; });
  var h = dot(mid, spec.n) / dot(spec.c, spec.n);
  return unit([0, 1, 2].map(function (m) { return spec.c[m] * h * (1 - q) + mid[m] * q; }));
}
/* Where a ray from the centre meets a mesh, farthest out. */
function cast(mesh, e) {
  var best = 0;
  for (var i = 0; i < mesh.f.length; i++) {
    var a = mesh.v[mesh.f[i][0]], b = mesh.v[mesh.f[i][1]], c = mesh.v[mesh.f[i][2]];
    var e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], e2 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    var p = [e[1] * e2[2] - e[2] * e2[1], e[2] * e2[0] - e[0] * e2[2], e[0] * e2[1] - e[1] * e2[0]];
    var det = dot(e1, p); if (Math.abs(det) < 1e-16) continue;
    var u = -dot(a, p) / det; if (u < -1e-6 || u > 1 + 1e-6) continue;
    var q = [-(a[1] * e1[2] - a[2] * e1[1]), -(a[2] * e1[0] - a[0] * e1[2]), -(a[0] * e1[1] - a[1] * e1[0])];
    var w = dot(e, q) / det; if (w < -1e-6 || u + w > 1 + 1e-6) continue;
    best = Math.max(best, dot(e2, q) / det);
  }
  return best;
}
/* Every edge of a closed skin is used once each way. Vertices are welded by
 * place first, so this measures the shape and not the index list. */
function openEdges(mesh) {
  var cells = {}, id = [], n = 0, E = 1e-7;
  mesh.v.forEach(function (p, i) {
    var c = p.map(function (x) { return Math.floor(x / E); }), hit = -1;
    for (var x = -1; x < 2 && hit < 0; x++) for (var y = -1; y < 2 && hit < 0; y++) for (var z = -1; z < 2 && hit < 0; z++) {
      (cells[(c[0] + x) + ',' + (c[1] + y) + ',' + (c[2] + z)] || []).forEach(function (o) {
        if (Math.hypot(o.p[0] - p[0], o.p[1] - p[1], o.p[2] - p[2]) < E) hit = o.id;
      });
    }
    if (hit < 0) { hit = n++; var k = c.join(','); (cells[k] = cells[k] || []).push({ p: p, id: hit }); }
    id[i] = hit;
  });
  var count = {};
  mesh.f.forEach(function (f) {
    for (var k = 0; k < 3; k++) {
      var a = id[f[k]], b = id[f[(k + 1) % 3]];
      if (a === b) continue;
      var key = a < b ? a + '|' + b : b + '|' + a;
      count[key] = (count[key] || 0) + (a < b ? 1 : -1);
    }
  });
  return Object.keys(count).filter(function (k) { return count[k] !== 0; }).length;
}

var misses = 0, maxOffM = 0, raised = 0, changedOutside = 0, changedAtZero = 0, rimKm = Infinity;
var worstM = 0, open = 0, cases = 0, deepest = 0, badFaces = 0, worstAt = '';
[0.10, 0.30].forEach(function (R) {
  for (var shape = 0; shape < 6; shape++) for (var d = 0; d < 12; d++) {
    var from = dirOf((d + 0.5) / 12, hash(shape, d, 3)), spec = RS.site(shape, R, from, []);
    cases++;
    if (!spec) { misses++; continue; }
    deepest = Math.max(deepest, (spec.hi - spec.lo) * R * 1000);
    /* The inscribed circle: the nearest rim EDGE to the middle of the floor. */
    for (var s = 0; s < 24; s++) {
      var a = spec.rim[s], b = spec.rim[(s + 1) % 24];
      var m = [0, 1, 2].map(function (k) { return (a[k] + b[k]) / 2; }), lm = spec.lo / dot(m, spec.n), lc = spec.lo / dot(spec.c, spec.n);
      rimKm = Math.min(rimKm, R * Math.hypot(m[0] * lm - spec.c[0] * lc, m[1] * lm - spec.c[1] * lc, m[2] * lm - spec.c[2] * lc));
    }
    for (var q = 0; q < 200; q++) {
      var e = through(spec, hash(q, d, 1), 0.998 * Math.sqrt(hash(q, d, 2)));
      var g = ground(spec, 1, shape, e);
      maxOffM = Math.max(maxOffM, Math.abs(g.r * dot(e, spec.n) - spec.lo) * R * 1000);
    }
    for (q = 0; q < 120; q++) {
      var any = q < 60 ? dirOf(hash(q, d, 5), hash(q, d, 6)) : through(spec, hash(q, d, 7), hash(q, d, 8) * 1.6);
      var nat = natural(shape, any), inside = q >= 60 && hash(q, d, 8) * 1.6 < 1;
      [0, 0.3, 1].forEach(function (p) {
        var gg = ground(spec, p, shape, any);
        if (gg.r > nat.r + 1e-9) raised++;
        if (p === 0 && Math.abs(gg.r - nat.r) > 1e-9) changedAtZero++;
        if (!inside && q >= 60 && gg.r !== nat.r) changedOutside++;
      });
    }
    [0.5, 1].forEach(function (p) {
      var mesh = RS.mesh(Rings.rockMesh(shape, 'stone', 2), spec, p);
      open += openEdges(mesh);
      if (mesh.c.length !== mesh.f.length) badFaces++;
      mesh.f.forEach(function (f) { if (f[0] === f[1] || f[1] === f[2] || f[2] === f[0]) badFaces++; });
      for (var k = 0; k < 250; k++) {
        var ray = k < 100 ? dirOf(hash(k, d, 9), hash(k, d, 10)) : through(spec, hash(k, d, 11), hash(k, d, 12) * 1.4);
        var off = Math.abs(cast(mesh, ray) - ground(spec, p, shape, ray).r) * R * 1000;
        if (off > worstM) { worstM = off; worstAt = 'shape ' + shape + ' dir ' + d + ' R ' + R + ' p ' + p; }
      }
    });
  }
});
ok('every site is found', misses === 0, cases + ' places, deepest cut ' + deepest.toFixed(2) + ' m');
ok('done, the ground is flat', maxOffM < 0.01, (maxOffM * 1000).toFixed(4) + ' mm off the plane');
ok('nothing is ever raised', raised === 0, raised);
ok('outside is untouched', changedOutside === 0, changedOutside);
ok('p = 0 is the natural rock', changedAtZero === 0, changedAtZero);
ok('the floor takes the longest hull', rimKm >= 0.0199 && rimKm < 0.0215, (rimKm * 1000).toFixed(2) + ' m radius');
ok('drawn is stood on', worstM < 0.05, (worstM * 1000).toFixed(3) + ' mm ' + worstAt);
ok('the mesh is closed', open === 0, open + ' open edges');
ok('no collapsed faces, a colour each', badFaces === 0, badFaces);

var A = [0.3, -0.5, 0.81];
ok('same answer twice', JSON.stringify(RS.site(2, 0.2, unit(A), [])) === JSON.stringify(RS.site(2, 0.2, unit(A), [])));
var s0 = RS.site(2, 0.2, unit(A), []);
ok('plain numbers, so it saves', JSON.stringify(JSON.parse(JSON.stringify(s0))) === JSON.stringify(s0));
var s1 = RS.site(2, 0.2, unit(A), [s0.c]);
var gapKm = Math.acos(Math.min(1, dot(s0.c, s1.c))) * natural(2, s0.c).r * 0.2;
ok('keeps off what it is told to avoid', gapKm > 0.036, (gapKm * 1000).toFixed(1) + ' m');
ok('progress goes in twentieths, rounded down', RS.quant(0.349) === 0.3 && RS.quant(0.35) === 0.35 && RS.quant(1) === 1 && RS.quant(-1) === 0 && RS.quant(7) === 1);

/* Through Sim: a stand-in that carries a shelf, and a thing stood on it. */
var gal = Galaxy.build('kawartha'), st = gal.stars.filter(function (s) { return s.id === 's353'; })[0];
var sys = Gen.generateSystem(st.seed, Galaxy.systemOpts(gal, st));
var rock = Sim.rockBody(sys, 'trojan-b6-f2:42'), shp = rock.rockRef.shape;
var spec = RS.site(shp, rock.radius, unit([0.4, 0.2, 0.9]), []);
var off = through(spec, 0.2, 0.7), at = { lat: Math.asin(off[2]), lon: Math.atan2(off[1], off[0]), elevation: 0.002 };
var t = 4321, before = Sim.surfaceOffset(rock, at, t), g0 = Sim.rockGroundDir(rock, off[0], off[1], off[2]);
rock.shelf = { spec: spec, p: 1 };
var on = Sim.surfaceOffset(rock, at, t), bs = Rings.rockBasis({ spin: rock.rockRef.spin }, t);
var nW = V.add(V.add(V.scale(bs.right, spec.n[0]), V.scale(bs.up, spec.n[1])), V.scale(bs.fwd, spec.n[2]));
ok('a ship stands level on it', V.dot(on.up, nW) > 0.99999);
ok('at the floor\'s own height', Math.abs(V.dot(on.pos, nW) - spec.lo * rock.radius - 0.002) < 1e-9);
ok('the ground query agrees', Math.abs(Sim.rockGroundDir(rock, off[0], off[1], off[2]) * dot(off, spec.n) - spec.lo * rock.radius) < 1e-9 && g0 >= spec.lo * rock.radius / dot(off, spec.n) - 1e-12);
var base = Rings.rockMesh(shp, 'stone', 2), m1 = RS.meshFor(rock, base);
ok('drawn mesh kept until it changes', RS.meshFor(rock, base) === m1);
rock.shelf.p = 0.97;
ok('and cut afresh when it does', RS.meshFor(rock, base) !== m1);
rock.shelf = null;
ok('no shelf, the rock\'s own mesh', RS.meshFor(rock, base) === base);
var after = Sim.surfaceOffset(rock, at, t);
ok('and off it as before', V.dist(after.pos, before.pos) === 0 && V.dist(after.up, before.up) === 0);

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
