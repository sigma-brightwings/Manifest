/* measure-wind.js - the wind belts (2026-11-22).
 *
 *     node tools/measure-wind.js
 *
 * 1. The field's means (MEAN4, MEAN2), which the blend keeps.
 * 2. Cloud cover over the sphere through two flow cycles: the blend must
 *    not make it pulse.
 * 3. Which way each latitude's cloud moves over the ground, measured by
 *    following the field: the tropics should go west, the middle latitudes
 *    east.
 */
global.window = global.window || global;
require('../src/vec3.js'); require('../src/rng.js'); require('../src/kepler.js'); require('../src/economy.js');
var Gen = require('../src/generate.js'); var Galaxy = require('../src/galaxy.js'); require('../src/rings.js');
require('../src/sim.js'); var W = require('../src/weather.js'); var GL = require('../src/gl.js');
GL = global.GLWorld || GL;
var K = W.K;

var a4 = 0, a2 = 0, s4 = 0, N = 60000;
for (var i = 0; i < N; i++) {
  var x = Math.random() * 200 - 100, y = Math.random() * 200 - 100, z = Math.random() * 200 - 100;
  var f = W.fbm(x, y, z); a4 += f; s4 += f * f; a2 += W.fbm2(x, y, z);
}
var m4 = a4 / N;
console.log('fbm mean ' + m4.toFixed(4) + ' sd ' + Math.sqrt(s4 / N - m4 * m4).toFixed(4) + '   fbm2 mean ' + (a2 / N).toFixed(4) +
            '   (K: ' + K.MEAN4 + ', ' + K.MEAN2 + ')');

var gal = Galaxy.build('kawartha'), body = null;
for (var s = 0; s < 60 && !body; s++) {
  var sy = Gen.generateSystem(gal.stars[s].seed, Galaxy.systemOpts(gal, gal.stars[s]));
  sy.bodies.forEach(function (b) { if (!body && b.name === 'Mirven III') body = b; });
}
var seed = W.hashSeed(body.id), sp0 = GL.spinOf(body, 0);
var T = K.FLOW_SPAN / Math.abs(sp0.windRate);
console.log('world ' + body.name + ', day ' + (body.rotation.period / 3600).toFixed(1) + ' h, flow cycle ' + (T / 60).toFixed(0) + ' min');
/* Directions spread over the sphere (Fibonacci). */
var dirs = [];
for (var k = 0; k < 4000; k++) {
  var zz = 1 - 2 * (k + 0.5) / 4000, rr = Math.sqrt(1 - zz * zz), ph = k * 2.39996;
  dirs.push({ x: rr * Math.cos(ph), y: rr * Math.sin(ph), z: zz });
}
var covs = [];
for (var step = 0; step <= 16; step++) {
  var t = 1e6 + step * T / 8, sp = GL.spinOf(body, t), c = 0;
  if (process.argv[2] === 'freeze') sp = Object.assign({}, sp, { weather: 0 });
  dirs.forEach(function (d) { c += W.sample(d, sp, seed, body.atmosphere.cloud).cloud; });
  covs.push((100 * c / dirs.length).toFixed(1));
}
console.log('cover % over two cycles, every 1/8: ' + covs.join(' '));

/* Motion: at each latitude, cross-correlate the raw field along a ring at
 * t and t + dt over longitude offsets, in the BODY frame (so 0 = moving
 * with the ground). */
var FREEZE = process.argv[2] === 'freeze';
function ring(lat, t) {
  var sp = GL.spinOf(body, t), out = [], ax = sp.ax;
  if (FREEZE) sp = Object.assign({}, sp, { weather: 0 });
  var r = Math.abs(ax.x) < 0.9 ? { x: 1, y: 0, z: 0 } : { x: 0, y: 1, z: 0 };
  var rd = r.x * ax.x + r.y * ax.y + r.z * ax.z;
  var e1 = { x: r.x - ax.x * rd, y: r.y - ax.y * rd, z: r.z - ax.z * rd }, el = Math.hypot(e1.x, e1.y, e1.z);
  e1 = { x: e1.x / el, y: e1.y / el, z: e1.z / el };
  var e2 = { x: ax.y * e1.z - ax.z * e1.y, y: ax.z * e1.x - ax.x * e1.z, z: ax.x * e1.y - ax.y * e1.x };
  for (var j = 0; j < 720; j++) {
    var lo = j / 720 * 2 * Math.PI, cl = Math.cos(lat);
    var bfx = e1.x * Math.cos(lo) * cl + e2.x * Math.sin(lo) * cl + ax.x * Math.sin(lat);
    var bfy = e1.y * Math.cos(lo) * cl + e2.y * Math.sin(lo) * cl + ax.y * Math.sin(lat);
    var bfz = e1.z * Math.cos(lo) * cl + e2.z * Math.sin(lo) * cl + ax.z * Math.sin(lat);
    /* body-fixed -> world: turn by +phase about the axis */
    var a = sp.phase, c = Math.cos(a), sn = Math.sin(a), kd = ax.x * bfx + ax.y * bfy + ax.z * bfz;
    var wx = bfx * c + (ax.y * bfz - ax.z * bfy) * sn + ax.x * kd * (1 - c);
    var wy = bfy * c + (ax.z * bfx - ax.x * bfz) * sn + ax.y * kd * (1 - c);
    var wz = bfz * c + (ax.x * bfy - ax.y * bfx) * sn + ax.z * kd * (1 - c);
    /* Layer A alone, and its weight: a blend would smear the match. */
    var L = W.flowLayers({ x: wx, y: wy, z: wz }, sp, seed);
    out.push({ v: L.a ? W.fbm(L.a.x, L.a.y, L.a.z) : 0, w: L.wA });
  }
  return out;
}
[-50, -15, 0, 15, 30, 50, 70].forEach(function (latD) {
  var t0 = 1e6 + T * 0.30, dt = T * 0.15;
  var a = ring(latD * Math.PI / 180, t0), b = ring(latD * Math.PI / 180, t0 + dt), best = -1e9, at = 0;
  for (var sh = -40; sh <= 40; sh++) {
    var cc = 0, nn = 0, ma = 0, mb = 0;
    for (var j = 0; j < 720; j++) {
      var q = b[(j + sh + 720) % 720];
      if (a[j].w > 0 && q.w > 0) { cc += a[j].v * q.v; ma += a[j].v; mb += q.v; nn++; }
    }
    if (nn < 60) continue;
    cc = cc / nn - (ma / nn) * (mb / nn);
    if (cc > best) { best = cc; at = sh; }
  }
  var degPerH = at * 0.5 / (dt / 3600);
  console.log('lat ' + latD + ': cloud moves ' + (at === 0 ? 'with the ground' : (at > 0 ? 'east ' : 'west ') + Math.abs(degPerH).toFixed(1) + ' deg/h') +
              '   (windF ' + W.windF(latD * Math.PI / 180).toFixed(2) + ')');
});
