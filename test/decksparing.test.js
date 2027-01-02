/* decksparing.test.js - three things from one evening's playtest
 * (Astra, 2027-01-01, two pictures and two sentences):
 *
 *     node test/decksparing.test.js
 *
 *   - the cutaway takes the walls between the eye and her, never the deck
 *     she stands on ("there's also a hole in the deck at spine stations");
 *   - a world's halo takes its depth along the pixel's own ray, so it cannot
 *     come out in front of the cockpit when the world's centre is behind the
 *     eye ("black thing is planet");
 *   - the cylinder station is handed to nobody, and taking it away changes
 *     no other station in any seed.
 */
global.window = global.window || global;
var fs = require('fs'), path = require('path');
require('../src/vec3.js');
require('../src/rng.js');
require('../src/ports.js');
require('../src/render.js');
require('../src/gl.js');
var R = global.Render, GL = global.GLWorld, RNG = global.RNG;

var pass = 0, fail = 0;
function check(n, c, d) {
  if (c) { pass++; console.log('  ok   ' + n); } else { fail++; console.log('  FAIL ' + n + (d ? '   ' + d : '')); }
}

console.log('--- the cut leaves the deck ---');
/* Her deck 6 m under her, the eye 200 m off at 35 degrees. */
var up = { x: 0, y: 0, z: 1 }, ship = { x: 0, y: 0, z: 0 };
var eye = { x: -0.164, y: 0, z: 0.115 };
var cut = { pos: ship, rShip: 0.025, rEye: 0.098, rim: 0.06, up: up, floor: 0.006 };
var bare = Object.assign({}, cut, { floor: 0 });
var deckPt = { x: -0.045, y: 0.01, z: -0.006 }, under = { x: -0.09, y: 0, z: -0.03 }, wall = { x: -0.08, y: 0.01, z: 0.05 };
check('the same patch of deck was being cut', GL.meshBand(bare, eye, deckPt) === 'cut');
check('the deck on the eye\'s side is whole', GL.meshBand(cut, eye, deckPt) === null);
check('and so is what is under it', GL.meshBand(cut, eye, under) === null);
check('a wall in the way still opens', GL.meshBand(cut, eye, wall) === 'cut');
var gl = fs.readFileSync(path.join(__dirname, '..', 'src', 'gl.js'), 'utf8');
check('the shader has the same rule', /uCutFloor > 0\.0 && dot\(q, uCutUp\) < .*CUT_FLOOR_OVER/.test(gl) &&
      /uniform1f\(meshUni\.uCutFloor, m\.cut\.floor\)/.test(gl));

console.log('--- a halo stays behind the cockpit ---');
/* The arithmetic of the line in FRAG_BODY, at the height in the picture:
 * 1,965 km over Mirven II, nose 5 degrees over the horizontal. */
var Rkm = 5045, D = 7010, th = 95 * Math.PI / 180;
var oc = [0, -Math.sin(th) * D, Math.cos(th) * D];           // +z is the nose
var least = Infinity, old = oc[2], n = 0;
for (var a = -70; a <= 70; a += 0.5) for (var b = -70; b <= 70; b += 2) {
  var v = [Math.tan(b * Math.PI / 180), Math.tan(a * Math.PI / 180), 1], l = Math.hypot(v[0], v[1], v[2]);
  var bq = (v[0] * oc[0] + v[1] * oc[1] + v[2] * oc[2]) / l;
  var rr = Math.sqrt(Math.max(0, D * D - bq * bq)) / Rkm;
  if (bq <= 0 || rr <= 1 || rr > 1.3) continue;
  n++; least = Math.min(least, bq / l);
}
check('the centre really is behind the eye there', old < 0, old);
check('every halo pixel is far outside the ship', n > 50 && least > 100, n + ' px, least ' + least + ' km');
var all = gl + fs.readFileSync(path.join(__dirname, '..', 'src', 'starsurface.js'), 'utf8');
check('no world or star writes the depth of its centre',
      !/encodeDepth\(dot\((oc|uRelKm), uFwd\)/.test(all));

console.log('--- no cylinders, and nothing else moved ---');
var was = ['cylinder', 'spine', 'ring', 'cradle'], cyl = 0, moved = [], left = [], seen = {};
['civ', 'navy', 'syn'].forEach(function (livery) {
  for (var i = 0; i < 400; i++) {
    var st = { id: 'b' + i, name: 'Dock ' + i, livery: livery, docking: true, market: { pop: 1e6 } };
    var id = R.portModelFor(st), stem = was[RNG.hashString('portmodel|' + st.id) % 4];
    seen[id.replace(/-[sml]$/, '')] = 1;
    if (/^cylinder/.test(id)) left.push(st.id);
    if (stem === 'cylinder') cyl++;
    else if (id.indexOf(stem) !== 0) moved.push(st.id + ' ' + stem + ' -> ' + id);
  }
});
check('some of them did draw one', cyl > 100, cyl);
check('nobody is given one now', left.length === 0, left.join(' '));
check('every other station is the one it was', moved.length === 0, moved.slice(0, 5).join(', '));
check('in all three liveries, all three that are left', Object.keys(seen).length === 9, Object.keys(seen).join(' '));

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
