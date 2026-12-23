/* meshpack.test.js — ship and station meshes packed for the card (2026-12-22).
 *
 *     node test/meshpack.test.js
 *
 * Astra, 2026-12-22, of the Crawler's RX 540: "anything that will speed up
 * the game ... is something we want to do. Especially if it barely changes
 * the look". uploadMesh used to send 44 bytes a corner; the normal, colour,
 * opacity and glow now go in one 12-byte record beside the float position
 * (gl.js PACKED, NOT ELEVEN FLOATS A CORNER). Node has no WebGL, so this
 * reads the record back the way the card does and holds it to the floats
 * the old upload sent.
 */
global.window = global;
var GL = require('../src/gl.js');

var pass = 0, fail = 0;
function check(n, c, d) {
  if (c) { pass++; console.log('  ok   ' + n + (d ? '   ' + d : '')); }
  else { fail++; console.log('  FAIL  ' + n + (d ? '   ' + d : '')); }
}

var pack = GL._packMeshCorners, B = GL._CORNER_BYTES;
check('the packer is reachable', typeof pack === 'function' && B === 12);

/* What the card reads out of a record: INT_2_10_10_10_REV normalised (a
 * signed 10-bit field over 511, floored at -1) and UNSIGNED_BYTE normalised
 * (over 255). */
function s10(v) { v &= 0x3ff; if (v & 0x200) v -= 0x400; return Math.max(-1, v / 511); }
function read(rec, corner) {
  var w = new Uint32Array(rec)[corner * B / 4], b = new Uint8Array(rec);
  var o = corner * B;
  return { n: [s10(w), s10(w >>> 10), s10(w >>> 20)], w2: w >>> 30,
           c: [b[o + 4] / 255, b[o + 5] / 255, b[o + 6] / 255],
           alpha: b[o + 7] / 255, emis: b[o + 8] / 255 };
}

/* A small mesh with every kind of face: plain, glowing, glass at every
 * opacity step, a fallback colour, a slanted face, per-corner normals and
 * per-corner colours. */
var v = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [0, 0, 1], [0.3, -0.7, 0.2], [-0.4, 0.1, 0.9]];
var mesh = { v: v, f: [], c: [] };
var faces = [[0, 1, 2], [0, 2, 3], [0, 3, 1], [1, 4, 5], [2, 5, 4]];
var cols = ['#ffffff', '!#ff8000', '#123456', 'rgb(1,2,3)', '#000000'];
faces.forEach(function (f, i) { mesh.f.push(f); mesh.c.push(cols[i]); });
for (var h = 0; h <= 15; h++) { mesh.f.push([1, 4, 5]); mesh.c.push('~' + h.toString(16) + '#80c0ff'); }

/* The old upload's numbers, worked out the old way. */
function hex(c) { var n = parseInt(c.slice(1), 16); return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]; }
function faceNormal(f) {
  var a = v[f[0]], b = v[f[1]], c = v[f[2]];
  var ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], wx = c[0] - a[0], wy = c[1] - a[1], wz = c[2] - a[2];
  var nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx, l = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
  return [nx / l, ny / l, nz / l];
}
function old(i) {
  var raw = mesh.c[i], lit = raw.charAt(0) === '!', glass = raw.charAt(0) === '~', fa = 1;
  if (glass) { fa = parseInt(raw.charAt(1), 16) / 15; raw = raw.slice(2); } else if (lit) raw = raw.slice(1);
  var col = /^#[0-9a-f]{6}$/i.test(raw) ? hex(raw) : [0.6, 0.65, 0.72];
  return { n: faceNormal(mesh.f[i]), c: col, alpha: fa, emis: lit ? 1 : 0 };
}

var got = pack(mesh), worstN = 0, worstC = 0, colExact = true, alphaExact = true, emisExact = true, posExact = true;
for (var i = 0; i < mesh.f.length; i++) {
  var want = old(i);
  for (var k = 0; k < 3; k++) {
    var r = read(got.rec, i * 3 + k);
    for (var j = 0; j < 3; j++) {
      worstN = Math.max(worstN, Math.abs(r.n[j] - want.n[j]));
      worstC = Math.max(worstC, Math.abs(r.c[j] - want.c[j]));
      if (/^#/.test(mesh.c[i].replace(/^[!~][0-9a-f]?/, '').replace(/^!/, '')) && Math.abs(r.c[j] - want.c[j]) > 1e-9) colExact = false;
      if (got.pos[(i * 3 + k) * 3 + j] !== Math.fround(v[mesh.f[i][k]][j])) posExact = false;
    }
    if (Math.abs(r.alpha - want.alpha) > 1e-9) alphaExact = false;
    if (r.emis !== want.emis) emisExact = false;
    if (r.w2 !== 0) emisExact = false;
  }
}
console.log('--- read back as the card reads it ---');
check('a record is 12 bytes a corner', got.rec.byteLength === mesh.f.length * 3 * 12);
check('positions are the floats they always were', posExact);
check('normals within a 10-bit step (1/511) of the float they were', worstN <= 1 / 511 + 1e-12, worstN.toExponential(2));
check('#rrggbb colours are exactly what they were', colExact);
check('the fallback colour within a byte step', worstC <= 0.5 / 255 + 1e-12, worstC.toExponential(2));
check('glass opacity h/15 is exact at every h', alphaExact);
check('glow is exactly 0 or 1, and the 2-bit field stays empty', emisExact);

console.log('--- per-corner normals and colours ---');
var smooth = { v: v.slice(0, 3), f: [[0, 1, 2]], c: ['#808080'],
               vn: [[0.6, 0.8, 0], [0, 0.6, -0.8], [-1, 0, 0]],
               vcol: [[0.1, 0.5, 0.9], [0.333, 0.667, 1], [0, 0, 0]] };
var sp = pack(smooth), okN = true, okC = true;
for (var k2 = 0; k2 < 3; k2++) {
  var r2 = read(sp.rec, k2);
  for (var j2 = 0; j2 < 3; j2++) {
    if (Math.abs(r2.n[j2] - smooth.vn[k2][j2]) > 1 / 511) okN = false;
    if (Math.abs(r2.c[j2] - smooth.vcol[k2][j2]) > 0.5 / 255 + 1e-12) okC = false;
  }
}
check('a corner\'s own normal (vn) is the one packed', okN);
check('a corner\'s own colour (vcol) is packed within a byte step', okC);

console.log('--- what it saves ---');
var oldBytes = 44, newBytes = 12 + 12;
check('24 bytes a corner instead of 44: 45% less on the card', newBytes / oldBytes < 0.56,
      Math.round((1 - newBytes / oldBytes) * 100) + '% less');

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
