/* meshcull.test.js — a mesh wholly off the screen is not drawn (2026-12-22).
 *
 *     node test/meshcull.test.js
 *
 * Astra, on the Crawler's RX 540: "anything that will speed up the game".
 * gl.js drawMeshes now skips a mesh whose bounding sphere is entirely past
 * one edge of the view (A MESH WHOLLY OFF THE SCREEN IS NOT DRAWN). The
 * promise is that nothing on the screen changes, so the test is the
 * promise: thousands of random meshes, frames and cameras, and for every
 * one that is skipped, no point of it may project onto the screen in
 * front of the eye.
 */
global.window = global;
var GL = require('../src/gl.js');
var RNG = require('../src/rng.js');

var pass = 0, fail = 0;
function check(n, c, d) {
  if (c) { pass++; console.log('  ok   ' + n + (d ? '   ' + d : '')); }
  else { fail++; console.log('  FAIL  ' + n + (d ? '   ' + d : '')); }
}
var off = GL._meshOffscreen, sphere = GL._meshSphere;
check('the cull test is reachable', typeof off === 'function' && typeof sphere === 'function');

var W = 800, H = 600;
function camera(f, u, flen, cx, cy) {
  var r = { x: f.y * u.z - f.z * u.y, y: f.z * u.x - f.x * u.z, z: f.x * u.y - f.y * u.x };
  return { r: r, u: u, f: f, flen: flen, cx: cx, cy: cy };
}
var cam = camera({ x: 0, y: 0, z: 1 }, { x: 0, y: 1, z: 0 }, 600, 400, 300);
var cube = { v: [[-1, -1, -1], [1, -1, -1], [1, 1, -1], [-1, 1, -1], [-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]],
             f: [[0, 1, 2], [0, 2, 3], [4, 5, 6], [4, 6, 7], [0, 1, 5], [0, 5, 4], [2, 3, 7], [2, 7, 6]] };
var I = { r: { x: 1, y: 0, z: 0 }, u: { x: 0, y: 1, z: 0 }, f: { x: 0, y: 0, z: 1 } };
function entry(rel, scale, frame) {
  frame = frame || I;
  return { mesh: cube, rel: rel, scale: scale, r: frame.r, u: frame.u, f: frame.f };
}

console.log('--- the plain cases ---');
var s = sphere(cube);
check('the cube\'s sphere is centred, radius sqrt 3', Math.abs(s.r - Math.sqrt(3)) < 1e-12 && s.c.join() === '0,0,0');
check('straight ahead: drawn', !off(entry({ x: 0, y: 0, z: 50 }, 1), cam, W, H));
check('far off to the left: skipped', off(entry({ x: -500, y: 0, z: 50 }, 1), cam, W, H));
check('far off to the right: skipped', off(entry({ x: 500, y: 0, z: 50 }, 1), cam, W, H));
check('far above: skipped', off(entry({ x: 0, y: 500, z: 50 }, 1), cam, W, H));
check('far below: skipped', off(entry({ x: 0, y: -500, z: 50 }, 1), cam, W, H));
check('behind the eye: skipped', off(entry({ x: 0, y: 0, z: -50 }, 1), cam, W, H));
check('round the eye (you are inside it): drawn', !off(entry({ x: 0, y: 0, z: -0.5 }, 1), cam, W, H));
check('behind but big enough to reach in front: drawn', !off(entry({ x: 0, y: 0, z: -5 }, 4), cam, W, H));
check('straddling the left edge: drawn', !off(entry({ x: -33.4, y: 0, z: 50 }, 1), cam, W, H));
check('a mesh with no faces is left to the old path', !off({ mesh: { v: [], f: [] }, rel: { x: -1e6, y: 0, z: 1 }, scale: 1, r: I.r, u: I.u, f: I.f }, cam, W, H));

console.log('--- nothing skipped could have been seen ---');
(function () {
  var rng = new RNG('meshcull');
  var skipped = 0, seenWhenSkipped = 0, trials = 4000;
  function unit() { var t = rng.angle(), z = rng.range(-1, 1), q = Math.sqrt(1 - z * z); return { x: q * Math.cos(t), y: q * Math.sin(t), z: z }; }
  function cross(a, b) { return { x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x }; }
  function norm(a) { var l = Math.sqrt(a.x * a.x + a.y * a.y + a.z * a.z); return { x: a.x / l, y: a.y / l, z: a.z / l }; }
  for (var t = 0; t < trials; t++) {
    var f = unit(), up0 = unit(), u = norm(cross(cross(f, up0), f));
    var c = camera(f, u, rng.range(200, 1500), rng.range(0, W), rng.range(0, H));
    var ff = unit(), fu = norm(cross(cross(ff, unit()), ff)), fr = cross(fu, ff);
    var fr2 = { r: fr, u: fu, f: ff };
    /* A random lump of points, as a mesh. */
    var pts = [], fc = [];
    for (var k = 0; k < 9; k++) pts.push([rng.range(-3, 3), rng.range(-1, 2), rng.range(-2, 0.5)]);
    for (k = 0; k < 7; k++) fc.push([k, k + 1, k + 2]);
    var mesh = { v: pts, f: fc };
    var dist = rng.range(0, 60), dir = unit(), sc = rng.range(0.2, 6);
    var e = { mesh: mesh, rel: { x: dir.x * dist, y: dir.y * dist, z: dir.z * dist }, scale: sc, r: fr2.r, u: fr2.u, f: fr2.f };
    if (!off(e, c, W, H)) continue;
    skipped++;
    /* Every point on every face, sampled, must miss the screen. */
    for (var fi = 0; fi < fc.length; fi++) {
      for (var sN = 0; sN < 40; sN++) {
        var a = rng.next(), b = rng.next(); if (a + b > 1) { a = 1 - a; b = 1 - b; }
        var A = pts[fc[fi][0]], B = pts[fc[fi][1]], C = pts[fc[fi][2]], L = [0, 0, 0];
        for (var j = 0; j < 3; j++) L[j] = (A[j] + a * (B[j] - A[j]) + b * (C[j] - A[j])) * sc;
        var px = e.rel.x + fr2.r.x * L[0] + fr2.u.x * L[1] + fr2.f.x * L[2];
        var py = e.rel.y + fr2.r.y * L[0] + fr2.u.y * L[1] + fr2.f.y * L[2];
        var pz = e.rel.z + fr2.r.z * L[0] + fr2.u.z * L[1] + fr2.f.z * L[2];
        var Z = px * c.f.x + py * c.f.y + pz * c.f.z;
        if (Z <= 1e-4) continue;
        var X = px * c.r.x + py * c.r.y + pz * c.r.z, Y = px * c.u.x + py * c.u.y + pz * c.u.z;
        var sx = c.cx + c.flen * X / Z, sy = c.cy - c.flen * Y / Z;
        if (sx >= 0 && sx <= W && sy >= 0 && sy <= H) seenWhenSkipped++;
      }
    }
  }
  check('a fair share of random meshes are skipped', skipped > trials * 0.2, skipped + ' of ' + trials);
  check('and not one point of a skipped mesh lands on the screen', seenWhenSkipped === 0, seenWhenSkipped + ' points');
})();

console.log('--- where it is wired ---');
(function () {
  var fs = require('fs'), path = require('path');
  var src = fs.readFileSync(path.join(__dirname, '../src/gl.js'), 'utf8');
  var dm = src.slice(src.indexOf('  function drawMeshes() {'), src.indexOf('  GL.queueWindows = function'));
  check('drawMeshes skips with the test, never while a tear lenses the view',
        /if \(!tearN && meshOffscreen\(mq, mq\.cam, vw, vh\)\)/.test(dm));
  check('depth-only panes are drawn before the test is asked',
        dm.indexOf('if (mq.depthOnly)') < dm.indexOf('meshOffscreen(mq'));
  check('releasing a mesh forgets its sphere', /mesh\._gl = null;\s*mesh\._bs = null;/.test(src));
})();

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
