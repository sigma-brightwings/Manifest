/* wholemesh.test.js - everything drawn is drawn whole (2026-12-24).
 *
 *     node test/wholemesh.test.js
 *
 * Astra, told that some hull panels beside the ramp were not fully drawn:
 * "as for those hull panels, I want you to track down any such bugs."
 *
 * The cause was one line of Render.rampExterior. The well for her ramp is
 * cut through her skin by clipping the plates it crosses, and a clipped
 * plate has four corners or more - but a mesh here is TRIANGLES: gl.js
 * packMeshCorners and render.js paintMesh both read a face's first three
 * corners and no more. So one triangle of each cut plate was drawn and the
 * rest was a hole, on every hull with a ramp, and nothing threw. What this
 * holds, for everything the renderer is handed:
 *   - every face is a triangle, its corners exist and are numbers, and it
 *     has a colour of its own, on every hull at every pose of her ramp, her
 *     legs and her wings, with her rooms seen through her windows, and on
 *     every design of station, doors shut and open, compartment by
 *     compartment;
 *   - her skin is all there round the well: a point of any plate the cut
 *     went through is on a triangle that is drawn, unless it is over the
 *     well and below the deck, where it is meant to be gone;
 *   - a station's compartments add up to its hull: no face is in none.
 */
'use strict';
global.window = global;
require('../src/ports.js');
/* One size of each design, and the liveries whose art is their own: the
 * other liveries share a shell (all 87 were swept by hand when this was
 * written, and were whole). Before the harness: see autodockgate.test.js. */
var DESIGNS = Object.keys(global.PortLib).filter(function (id) { return /-m$/.test(id) && (!/-(navy|syn)-/.test(id) || /^(yard|skimmer)-syn-/.test(id)); });
DESIGNS.forEach(function (id) { global.PortGeo.load(id); });
var H = require('./headless-boot.js');
var W = H.W, G = H.G, R = W.Render, V = W.V, HULLS = W.Combat.HULLS;
var pass = 0, fail = 0;
function check(n, c, d) {
  if (c) { pass++; console.log('  ok   ' + n + (d ? '   ' + d : '')); }
  else { fail++; console.log('  FAIL  ' + n + (d ? '   ' + d : '')); }
}

/* What is wrong with a mesh as gl.js would pack it, in words, or null. */
var COLOUR = /^(!|~[0-9a-f])?#[0-9a-f]{6}$/i;
function flaw(m) {
  var poly = 0, lost = 0, hue = 0;
  for (var i = 0; i < m.f.length; i++) {
    var f = m.f[i];
    if (f.length !== 3) { poly++; continue; }
    for (var k = 0; k < 3; k++) {
      var p = m.v[f[k]];
      if (!p || !isFinite(p[0]) || !isFinite(p[1]) || !isFinite(p[2])) { lost++; break; }
    }
    /* (null is the plain default, which the procedural hall uses.) */
    if (m.c && m.c[i] !== null && !COLOUR.test(m.c[i])) hue++;
  }
  var w = [];
  if (poly) w.push(poly + ' faces that are not triangles');
  if (lost) w.push(lost + ' faces with a corner missing');
  if (hue) w.push(hue + ' faces with no colour');
  if (m.c && m.c.length !== m.f.length) w.push(m.c.length + ' colours for ' + m.f.length + ' faces');
  return w.length ? w.join(', ') : null;
}
check('a four-cornered face is found out', /not triangles/.test(flaw({ v: [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0]], f: [[0, 1, 2, 3]], c: ['#ffffff'] }) || ''));

H.start('kawartha');
var realGL = W.GLWorld, seen = [], stub = {};
for (var gk in (realGL || {})) stub[gk] = realGL[gk];
stub.available = true;
stub.queueMesh = function (cam, fr, mesh) { seen.push(mesh); return true; };
stub.setCutaway = stub.setSurface = stub.putSurface = function () {};
stub.getSurface = function () { return null; };
W.GLWorld = stub;
var SUN = { x: 1, y: 0, z: 0 };
function drawn(fn) { seen = []; fn(); return seen; }

console.log('--- her, at every pose ---');
function shipOf(id, extra) {
  var f = V.norm({ x: 0.3, y: 0.8, z: 0.52 }), up = V.norm(V.cross(V.cross(f, { x: 0.1, y: 0, z: 1 }), f));
  var s = { hullId: id, pos: { x: 7000, y: -3000, z: 120 }, vel: { x: 0, y: 0, z: 0 }, fwd: f, up: up, right: V.cross(f, up), gear: false, gearTravel: 0, fit: {}, cargo: {} };
  for (var k in (extra || {})) s[k] = extra[k];
  return s;
}
var POSES = [
  ['in flight', { airlock: { ramp: 0 } }, {}],
  ['landed, ramp coming down', { airlock: { ramp: 0.5 }, gear: true, gearTravel: 1 }, {}],
  ['landed, ramp down, her rooms through her windows', { airlock: { ramp: 1 }, gear: true, gearTravel: 1 }, { windows: true }],
  ['wings half folded', { airlock: { ramp: 0 }, wingsFolded: true, wingTravel: 0.5 }, {}],
  ['from her own bridge', { airlock: { ramp: 0 } }, { fromBridge: true }]
];
var ids = Object.keys(HULLS);
POSES.forEach(function (P) {
  var bad = [], n = 0;
  ids.forEach(function (id) {
    drawn(function () { R.drawShipModel(null, G.cam, shipOf(id, P[1]), SUN, null, P[2]); }).forEach(function (m) {
      n++;
      var w = flaw(m);
      if (w) bad.push(id + ': ' + w);
    });
  });
  check(P[0] + ': every mesh of all ' + ids.length + ' hulls is whole', n > ids.length && !bad.length, n + ' meshes' + (bad.length ? '; ' + bad.slice(0, 4).join('; ') : ''));
});

console.log('--- her skin round the well ---');
/* Is `p` on triangle abc, to `e`? */
function onTri(p, a, b, c, e) {
  var u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], w = [c[0] - a[0], c[1] - a[1], c[2] - a[2]], q = [p[0] - a[0], p[1] - a[1], p[2] - a[2]];
  var n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], nn = n[0] * n[0] + n[1] * n[1] + n[2] * n[2];
  if (!(nn > 0)) return false;
  if (Math.abs(q[0] * n[0] + q[1] * n[1] + q[2] * n[2]) / Math.sqrt(nn) > e) return false;
  function cr(x, y) { return ((x[1] * y[2] - x[2] * y[1]) * n[0] + (x[2] * y[0] - x[0] * y[2]) * n[1] + (x[0] * y[1] - x[1] * y[0]) * n[2]) / nn; }
  var s = cr(q, w), t = cr(u, q);
  return s >= -1e-6 && t >= -1e-6 && s + t <= 1 + 1e-6;
}
var asked = 0, holes = [], cutPlates = 0, stayed = [];
ids.forEach(function (id) {
  var s = shipOf(id, { airlock: { ramp: 0 } }), L = R.hullLength(s), skin = R.hullPreviewMesh(id, s), ext = R.rampExterior(s, skin, L);
  if (!ext) return;
  var rp = s._cockpit._deck.plan, at = R.cockpitAt(s) || [0, 0, 0], Lm = L * 1000;
  var fy = rp.decks ? rp.decks.main.floorY : rp.floorY, w = rp.ramp;
  var x0 = (at[0] + Math.min(w.x0, w.x1)) / Lm, x1 = (at[0] + Math.max(w.x0, w.x1)) / Lm;
  var z0 = (at[2] + Math.min(w.foot, w.hinge)) / Lm, z1 = (at[2] + Math.max(w.foot, w.hinge)) / Lm, top = (at[1] + fy) / Lm;
  var kept = {}, edge = 0.01 / Lm;
  ext.hull.f.forEach(function (f) { kept[f.join(',')] = 1; });
  var made = ext.hull.f.filter(function (f) { return f[0] >= skin.v.length; });
  var miss = 0, over = 0;
  skin.f.forEach(function (f) {
    if (kept[f.join(',')]) return;
    cutPlates++;
    var a = skin.v[f[0]], b = skin.v[f[1]], c = skin.v[f[2]], N = 12;
    for (var i = 0; i <= N; i++) for (var j = 0; i + j <= N; j++) {
      var u = (i + 0.31) / (N + 1), v = (j + 0.27) / (N + 1);
      if (u + v >= 1) continue;
      var p = [0, 1, 2].map(function (k) { return a[k] + (b[k] - a[k]) * u + (c[k] - a[k]) * v; });
      var inX = p[0] > x0 - edge && p[0] < x1 + edge, inZ = p[2] > z0 - edge && p[2] < z1 + edge;
      var well = inX && inZ && p[1] < top + edge;
      var deep = p[0] > x0 + edge && p[0] < x1 - edge && p[2] > z0 + edge && p[2] < z1 - edge && p[1] < top - edge;
      if (well && !deep) continue;            // on the cut's own edge
      var there = made.some(function (t) { return onTri(p, ext.hull.v[t[0]], ext.hull.v[t[1]], ext.hull.v[t[2]], 1e-6); });
      asked++;
      if (!deep && !there) miss++;
      if (deep && there) over++;
    }
  });
  if (miss) holes.push(id + ' ' + miss);
  if (over) stayed.push(id + ' ' + over);
});
check('plates are cut on these hulls, and asked about', cutPlates > 100 && asked > 5000, cutPlates + ' plates, ' + asked + ' points');
check('every point of them that is not over the well is still drawn', !holes.length, holes.join(', '));
check('and none that is over it, below her deck, is', !stayed.length, stayed.join(', '));

console.log('--- the stations ---');
var FR = { pos: { x: 0, y: 0, z: 0 }, right: { x: 1, y: 0, z: 0 }, up: { x: 0, y: 1, z: 0 }, fwd: { x: 0, y: 0, z: 1 } };
var badS = [], nS = 0, loose = [], known = 0;
DESIGNS.forEach(function (id) {
  /* H.start put away the models its own system does not wear; what is
   * asked for here is put back by hand, there being no page to fetch it. */
  var doc = global.document; global.document = undefined;
  try { delete global.document; } catch (e) {}
  global.PortGeo.load(id);
  var lib = R.libPort(id);
  global.document = doc;
  if (!lib) return;
  known++;
  var S = R.portSections(id), d = R.portDoors(id), all = new Set();
  function take(fn) { drawn(fn).forEach(function (m) { all.add(m); }); }
  take(function () { R.drawStationModel(null, G.cam, FR, 1, SUN, id, null, null, null); });
  (S ? S.sections : []).forEach(function (sec, b) {
    take(function () { R.drawStationModel(null, G.cam, FR, 1, SUN, id, null, { open: 1, inner: 1, berth: b, berthMid: sec.mid, innerTo: 1, innerToMid: sec.mid }, b); });
  });
  take(function () { R.drawStationInterior(null, G.cam, FR, 1, SUN, id, null); R.drawPortPart(null, G.cam, FR, 1, SUN, id, 'spin', null); });
  all.forEach(function (m) { nS++; var w = flaw(m); if (w) badS.push(id + ': ' + w); });
  if (S && d) {
    var sum = S.structure.hull.f.length;
    S.sections.forEach(function (x) { sum += x.hull.f.length; });
    if (sum !== d.hull.f.length) loose.push(id + ' ' + sum + ' of ' + d.hull.f.length);
  }
});
check('the designs are here to look at', known === DESIGNS.length && known > 12, known + ' of ' + DESIGNS.length);
check('every mesh of every station design is whole', nS > known && !badS.length, nS + ' meshes' + (badS.length ? '; ' + badS.slice(0, 4).join('; ') : ''));
check('a station\'s compartments add up to its hull', !loose.length, loose.join(', '));

W.GLWorld = realGL;
console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
