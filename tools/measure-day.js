/* measure-day.js - the day (2026-11-22).
 *
 *     node tools/measure-day.js
 *
 * Fixed places on one terran world - wet land, and open sea - followed
 * through one of its days in Weather.climateAt, binned by their local
 * hour: how much stormier the land is than its own climate, and how
 * foggy the sea. The afternoon should storm and the dawn should fog;
 * noon and midnight should be calm.
 */
global.window = global.window || global;
require('../src/vec3.js'); require('../src/rng.js'); require('../src/kepler.js'); require('../src/economy.js');
var Gen = require('../src/generate.js'); var Galaxy = require('../src/galaxy.js'); require('../src/rings.js');
var Sim = require('../src/sim.js'); var W = require('../src/weather.js'); require('../src/gl.js');
var gal = Galaxy.build('kawartha'), body = null, sys = null;
for (var s = 0; s < 60 && !body; s++) {
  var sy = Gen.generateSystem(gal.stars[s].seed, Galaxy.systemOpts(gal, gal.stars[s]));
  sy.bodies.forEach(function (b) { if (!body && b.type === 'terran' && W.climateOn(b)) { body = b; sys = sy; } });
}
var day = Math.abs(body.rotation.period);
console.log(body.name + ' (' + body.type + '), day ' + (day / 3600).toFixed(1) + ' h');
/* Body-fixed places, classed once. */
var land = [], sea = [];
for (var k = 0; k < 2000 && (land.length < 40 || sea.length < 40); k++) {
  var z = 1 - 2 * (k + 0.5) / 2000, r = Math.sqrt(1 - z * z), ph = k * 2.39996;
  var p = { x: r * Math.cos(ph), y: r * Math.sin(ph), z: z };
  var c = W.climateAtFixed(body, p, 0);
  if ((c.sea || 0) < 0.1 && c.wet > 1.05 && land.length < 40) land.push({ p: p, c: c });
  if ((c.sea || 0) > 0.9 && sea.length < 40) sea.push({ p: p, c: c });
}
console.log(land.length + ' wet land places, ' + sea.length + ' sea places');
/* body-fixed -> world at t: the inverse of bodyFixed. */
function world(p, t) {
  var k2 = W.spinAxis(body), a = global.GLWorld.spinOf(body, t).phase;
  var cA = Math.cos(a), sA = Math.sin(a), kd = k2.x * p.x + k2.y * p.y + k2.z * p.z;
  return { x: p.x * cA + (k2.y * p.z - k2.z * p.y) * sA + k2.x * kd * (1 - cA),
           y: p.y * cA + (k2.z * p.x - k2.x * p.z) * sA + k2.y * kd * (1 - cA),
           z: p.z * cA + (k2.x * p.y - k2.y * p.x) * sA + k2.z * kd * (1 - cA) };
}
var bins = {};
for (var i = 0; i < 48; i++) {
  var t = 3e6 + i * day / 48;
  land.forEach(function (L) {
    var c = W.climateAt(body, sys, world(L.p, t), t);
    var hb = Math.floor(((c.hour / Math.PI * 12 + 12) % 24 + 24) % 24 / 3) * 3;
    var b = bins[hb] = bins[hb] || { nl: 0, st: 0, ns: 0, fog: 0 };
    b.nl++; b.st += c.stormy - L.c.stormy;
  });
  sea.forEach(function (S) {
    var c = W.climateAt(body, sys, world(S.p, t), t);
    var hb = Math.floor(((c.hour / Math.PI * 12 + 12) % 24 + 24) % 24 / 3) * 3;
    var b = bins[hb] = bins[hb] || { nl: 0, st: 0, ns: 0, fog: 0 };
    b.ns++; b.fog += c.fog;
  });
}
Object.keys(bins).map(Number).sort(function (a, b) { return a - b; }).forEach(function (h) {
  var b = bins[h];
  console.log(('0' + h).slice(-2) + ':00-' + ('0' + (h + 3)).slice(-2) + ':00   land stormier by ' +
              (b.nl ? (b.st / b.nl).toFixed(2) : '  - ') + '   sea fog ' + (b.ns ? (b.fog / b.ns).toFixed(2) : '  - '));
});
