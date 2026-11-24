/* measure-skymap.js - what a live weather map costs, and whether it says
 * what the porthole's own path says (2026-11-22, the scanner's WEATHER
 * layer).
 *
 *     node tools/measure-skymap.js
 */
global.window = global.window || global;
var path = require('path'), ROOT = path.join(__dirname, '..');
['vec3', 'rng', 'slipspace', 'kepler', 'economy', 'generate', 'rings', 'sim', 'weather', 'gl', 'survey']
  .forEach(function (m) { require(path.join(ROOT, 'src', m + '.js')); });
var W = global.Weather, GL = global.GLWorld, Gen = global.Gen, Sv = global.Survey;
var Galaxy = require(path.join(ROOT, 'src', 'galaxy.js'));
var gal = Galaxy.build('kawartha'), body = null, sys = null;
for (var s = 0; s < 40 && !body; s++) {
  var sy = Gen.generateSystem(gal.stars[s].seed, Galaxy.systemOpts(gal, gal.stars[s]));
  sy.bodies.forEach(function (b) { if (!body && b.type === 'terran' && W.climateOn(b)) { body = b; sys = sy; } });
}
console.log('world ' + body.name + ' (' + body.type + '), cloud ' + body.atmosphere.cloud);
var t = 86400 * 40.3;
var t0 = Date.now(), m1 = Sv.skyNow(body, sys, t), t1 = Date.now();
var m2 = Sv.skyNow(body, sys, t + 600), t2 = Date.now();
var m3 = Sv.skyNow(body, sys, t + 600), t3 = Date.now();
console.log('first map (climate built) ' + (t1 - t0) + ' ms; ten minutes on ' + (t2 - t1) + ' ms; same minute again ' + (t3 - t2) + ' ms');
/* Agreement: the full path at the same places. */
var dirs = Sv.skyDirs(body), k = W.spinAxis(body), sp = GL.spinOf(body, t + 600), seed = W.hashSeed(body.id);
var worst = 0, mean = 0, n = 0, tq = Math.floor((t + 600) / 60) * 60;
sp = GL.spinOf(body, tq);
for (var i = 0; i < dirs.length; i += 97) {
  var ph = sp.phase;
  var nW = (function (v, a) {
    var c = Math.cos(a), si = Math.sin(a), kd = k.x * v.x + k.y * v.y + k.z * v.z;
    return { x: v.x * c + (k.y * v.z - k.z * v.y) * si + k.x * kd * (1 - c),
             y: v.y * c + (k.z * v.x - k.x * v.z) * si + k.y * kd * (1 - c),
             z: v.z * c + (k.x * v.y - k.y * v.x) * si + k.z * kd * (1 - c) };
  })(dirs[i], ph);
  var r = W.sample(nW, sp, seed, body.atmosphere.cloud, W.climateAt(body, sys, nW, tq));
  var d = Math.abs(r.cloud - m2.cloud[i]);
  worst = Math.max(worst, d); mean += d; n++;
}
console.log('against climateAt + sample at ' + n + ' places: mean |d cloud| ' + (mean / n).toFixed(4) + ', worst ' + worst.toFixed(4));
var cov = 0, st = 0;
for (i = 0; i < m2.cloud.length; i++) { cov += m2.cloud[i]; st += m2.storm[i] > 0.3 ? 1 : 0; }
console.log('cover ' + (cov / m2.cloud.length).toFixed(2) + ', storm cells ' + st + ', cyclones ' + m2.cyclones.length);
