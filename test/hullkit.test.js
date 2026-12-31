/* hullkit.test.js — thrusters and lamps that are ON the hull (2026-12-31).
 *
 *     node test/hullkit.test.js
 *
 * The owner, of the Peregrine: her thrusters should fire from the ship
 * herself, and her hull needs lighting on its surface. Looked at in the
 * game first: the jets were put on the box round the whole model, wings
 * and all, so on any hull that is not a box they fired from open space (a
 * Peregrine's braking jets stood half a wingspan either side of her nose),
 * and away from the star she was black on black with a few lamps that lit
 * nothing.
 *
 * What it holds, for every hull the game has:
 *   - eight thruster ports, each ON the skin (a ray back along its own
 *     normal meets the hull where it stands);
 *   - the jets a push or a turn fires leave from those ports and blow the
 *     right way;
 *   - flood lamps standing a little off the skin, port and starboard alike.
 * What they LOOK like was looked at; a test is blind to that. */
'use strict';
global.window = global;
['vec3', 'rng', 'kepler', 'economy', 'generate', 'sim'].forEach(function (m) { require('../src/' + m + '.js'); });
var Combat = require('../src/combat.js');
require('../src/hulls.js');
require('../src/render.js');
var R = global.Render, V = global.V || global.Vec3;

var pass = 0, fail = 0;
function check(n, c, d) { if (c) pass++; else { fail++; console.log('  FAIL  ' + n + (d !== undefined ? '   ' + d : '')); } }

var ids = Object.keys(Combat.HULLS);
function meshOf(id) { return R.hullPreviewMesh(id, { hullId: id }); }
function ext(m) { var lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; m.v.forEach(function (p) { for (var k = 0; k < 3; k++) { if (p[k] < lo[k]) lo[k] = p[k]; if (p[k] > hi[k]) hi[k] = p[k]; } }); return { lo: lo, hi: hi }; }

console.log('--- eight ports on the skin of every hull ---');
var NAMES = ['foreR', 'foreL', 'foreU', 'foreD', 'aftR', 'aftL', 'aftU', 'aftD'];
var missing = [], offSkin = [], wrongSide = [], wrongEnd = [];
ids.forEach(function (id) {
  var m = meshOf(id), k = m && R.hullKit(m);
  if (!k || !k.ports) { missing.push(id); return; }
  var e = ext(m), zc = (e.lo[2] + e.hi[2]) / 2;
  NAMES.forEach(function (n) {
    var p = k.ports[n];
    if (!p) { missing.push(id + ' ' + n); return; }
    /* On the skin: from a little outside, a ray back in meets her at once. */
    var o = [p.p[0] + p.n[0] * 0.01, p.p[1] + p.n[1] * 0.01, p.p[2] + p.n[2] * 0.01];
    var t = R.hullHit(m, o, [-p.n[0], -p.n[1], -p.n[2]]);
    if (!(t !== null && Math.abs(t - 0.01) < 2e-3)) offSkin.push(id + ' ' + n + ' ' + (t === null ? 'miss' : t.toFixed(4)));
    var want = { R: [1, 0], L: [-1, 0], U: [0, 1], D: [0, -1] }[n.slice(-1)];
    if (p.n[0] * want[0] + p.n[1] * want[1] < 0.99) wrongSide.push(id + ' ' + n);
    if ((n.indexOf('fore') === 0) !== (p.p[2] > zc)) wrongEnd.push(id + ' ' + n);
  });
});
check('every hull has all eight', missing.length === 0, missing.slice(0, 6).join(', '));
check('each one is on her skin', offSkin.length === 0, offSkin.length + ': ' + offSkin.slice(0, 6).join(', '));
check('and faces the way it is named for', wrongSide.length === 0, wrongSide.slice(0, 6).join(', '));
check('fore ones ahead of her middle, aft ones behind', wrongEnd.length === 0, wrongEnd.slice(0, 6).join(', '));

console.log('--- the Peregrine, which is where it was seen ---');
(function () {
  var m = meshOf('peregrine'), k = R.hullKit(m), e = ext(m), half = (e.hi[0] - e.lo[0]) / 2;
  var out = ['foreR', 'foreL', 'aftR', 'aftL'].map(function (n) { return Math.abs(k.ports[n].p[0]) / half; });
  check('her side thrusters are on her body, not out at her wingtips', out.every(function (f) { return f < 0.6; }), out.map(function (f) { return f.toFixed(2); }).join(' '));
  check('port and starboard alike', Math.abs(k.ports.foreR.p[0] + k.ports.foreL.p[0]) < 0.03 && Math.abs(k.ports.aftR.p[0] + k.ports.aftL.p[0]) < 0.03,
        k.ports.foreR.p[0].toFixed(3) + ' ' + k.ports.foreL.p[0].toFixed(3));
})();

console.log('--- what fires, and from where ---');
(function () {
  var m = meshOf('peregrine'), k = R.hullKit(m), L = 0.05;
  var frame = { pos: { x: 3, y: -2, z: 7 }, right: { x: 1, y: 0, z: 0 }, up: { x: 0, y: 1, z: 0 }, fwd: { x: 0, y: 0, z: 1 } };
  function world(p) { return { x: frame.pos.x + p[0] * L, y: frame.pos.y + p[1] * L, z: frame.pos.z + p[2] * L }; }
  function at(j, name) { var w = world(k.ports[name].p); return Math.abs(j.o.x - w.x) + Math.abs(j.o.y - w.y) + Math.abs(j.o.z - w.z) < 1e-9; }
  function from(js, name) { return js.filter(function (j) { return at(j, name); }); }
  var none = R.rcsJets(frame, L, m, {});
  check('nothing asked, nothing fires', none.length === 0, none.length);
  /* Pushed to starboard: the port-side pair blows to port. */
  var js = R.rcsJets(frame, L, m, { x: 1 });
  check('a push to starboard is the two port-side ports', js.length === 2 && from(js, 'foreL').length === 1 && from(js, 'aftL').length === 1, js.length);
  check('blowing to port', js.every(function (j) { return j.dir.x < -0.99; }));
  js = R.rcsJets(frame, L, m, { y: -1 });
  check('a push down is the two on her back, blowing up', js.length === 2 && from(js, 'foreU').length === 1 && from(js, 'aftU').length === 1 && js.every(function (j) { return j.dir.y > 0.99; }));
  js = R.rcsJets(frame, L, m, { x: 0.7, y: 0.7 });
  check('a push between two axes fires both pairs', js.length === 4);
  /* Braking: out of the bow quads, ahead. */
  js = R.rcsJets(frame, L, m, { z: -1 });
  check('braking is the bow pair blowing ahead', js.length === 2 && from(js, 'foreR').length === 1 && from(js, 'foreL').length === 1 && js.every(function (j) { return j.dir.z > 0.8; }));
  js = R.rcsJets(frame, L, m, { z: 1 });
  check('and a push ahead is the stern pair blowing astern', js.length === 2 && from(js, 'aftR').length === 1 && from(js, 'aftL').length === 1 && js.every(function (j) { return j.dir.z < -0.8; }));
  /* Nose to port (yaw > 0, as Sim.planHeading's jet): bow blows to
   * starboard, stern to port. */
  js = R.rcsJets(frame, L, m, { yaw: 1 });
  check('nose to port: bow to starboard, stern to port', js.length === 2 && from(js, 'foreR').length === 1 && from(js, 'aftL').length === 1 &&
        from(js, 'foreR')[0].dir.x > 0.99 && from(js, 'aftL')[0].dir.x < -0.99);
  js = R.rcsJets(frame, L, m, { pitch: 1 });
  check('nose up: bow blows down, stern blows up', js.length === 2 && from(js, 'foreD').length === 1 && from(js, 'aftU').length === 1);
  js = R.rcsJets(frame, L, m, { roll: 1 });
  check('a roll is her two side ports blowing opposite ways, up and down', js.length === 2 && js[0].dir.y * js[1].dir.y < -0.9 && Math.abs(js[0].dir.x) < 0.01);
  js = R.rcsJets(frame, L, m, { x: 0.02, yaw: 0.03 });
  check('a whisper fires nothing', js.length === 0, js.length);
  check('how hard is carried, and never over 1', R.rcsJets(frame, L, m, { x: 5 }).every(function (j) { return j.amt === 1; }) && R.rcsJets(frame, L, m, { x: 0.5 })[0].amt === 0.5);
})();

console.log('--- the draw calls use them ---');
(function () {
  var m = meshOf('peregrine'), k = R.hullKit(m), L = 0.05, seen = [];
  var ctx = new Proxy({}, { get: function (o, key) { return key in o ? o[key] : function () { return { addColorStop: function () {} }; }; }, set: function (o, key, v) { o[key] = v; return true; } });
  var cam = { project: function (w) { seen.push(w); return { x: w.x * 1e5, y: w.y * 1e5, scale: 1e4, depth: 1 }; } };
  var frame = { pos: { x: 0, y: 0, z: 0 }, right: { x: 1, y: 0, z: 0 }, up: { x: 0, y: 1, z: 0 }, fwd: { x: 0, y: 0, z: 1 }, hullId: 'peregrine' };
  R.drawShipExhaust(ctx, cam, frame, L, 1, 'courier', { x: 1, y: 0, z: 0 }, 0, m);
  var e = ext(m), wing = Math.max(Math.abs(e.lo[0]), Math.abs(e.hi[0])) * L, body = Math.abs(k.ports.foreL.p[0]) * L;
  var far = seen.filter(function (w) { return Math.abs(w.x) > body + 0.35 * (wing - body) && Math.abs(w.z) < 0.4 * L; });
  check('a sideways push draws something', seen.length > 0, seen.length);
  check('and none of it starts out at her wingtips', seen.length > 0 && Math.min.apply(null, seen.map(function (w) { return Math.abs(w.x); })) < body + 0.02 * L,
        'nearest ' + (seen.length ? (Math.min.apply(null, seen.map(function (w) { return Math.abs(w.x); })) / L).toFixed(3) : '-') + ' body ' + (body / L).toFixed(3) + ' wing ' + (wing / L).toFixed(3));
  seen.length = 0;
  var n = R.drawManeuverJets(ctx, cam, frame, L, m, { yaw: 1 }, 0);
  check('a turn by hand draws its two jets', n === 2 && seen.length > 0, n);
  check('and none, none', R.drawManeuverJets(ctx, cam, frame, L, m, { yaw: 0, pitch: 0, roll: 0 }, 0) === 0);
})();

console.log('--- flood lamps ---');
var noLamps = [], badStand = [], lopsided = [], counts = {};
ids.forEach(function (id) {
  var m = meshOf(id), k = m && R.hullKit(m);
  if (!k || !k.lamps || k.lamps.length < 3 || k.lamps.length > 6) { noLamps.push(id + ' ' + (k && k.lamps ? k.lamps.length : 'none')); return; }
  counts[k.lamps.length] = (counts[k.lamps.length] || 0) + 1;
  k.lamps.forEach(function (l, i) {
    var t = R.hullHit(m, l.p, [-l.n[0], -l.n[1], -l.n[2]]);
    if (!(t !== null && t > 0.015 && t < 0.12)) badStand.push(id + ' #' + i + ' ' + (t === null ? 'miss' : t.toFixed(3)));
  });
  var sx = 0; k.lamps.forEach(function (l) { sx += l.p[0]; });
  if (Math.abs(sx) > 0.05) lopsided.push(id + ' ' + sx.toFixed(3));
});
check('every hull has three to six', noLamps.length === 0, noLamps.slice(0, 6).join(', '));
check('each stands a little off her skin, looking at it', badStand.length === 0, badStand.length + ': ' + badStand.slice(0, 6).join(', '));
check('port and starboard alike', lopsided.length === 0, lopsided.slice(0, 6).join(', '));
check('the lamps as the card takes them: xyz and reach, six slots', (function () {
  var u = R.hullLampUniform(meshOf('peregrine'));
  return u && u.length === 24 && u[3] > 0.1 && u[3] < 0.6;
})());

console.log('--- her fixtures: a block at each port, a head at each lamp ---');
(function () {
  var m = meshOf('peregrine'), k = R.hullKit(m);
  check('a small mesh of them', k.mesh && k.mesh.f.length >= (8 + k.lamps.length) * 8 && k.mesh.f.length < 400, k.mesh && k.mesh.f.length);
  check('the lamp heads are lit', k.mesh.c.filter(function (c) { return c.charAt(0) === '!'; }).length >= k.lamps.length);
  check('asked twice, the same kit (built once a model)', R.hullKit(m) === k);
})();

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
