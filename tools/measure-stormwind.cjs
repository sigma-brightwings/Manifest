/* measure-stormwind.cjs - how hard a storm should push, measured (doctrine 6).
 *
 *     node tools/measure-stormwind.cjs [seeds=30] [days=30] [stepS=300]
 *
 * 2026-12-21. Astra: a pilot should "brace your ship with higher power to
 * shields, and turn into the wind to minimize course disturbance". Before
 * that, a storm dosed the crew and drained the shield and moved nothing.
 * Stellar.windOn turns a storm's flux into a push, and the one number in it
 * that is not a ratio - WIND_KMS2_PER_P, the acceleration a shielded ship
 * takes beam-on per P of storm - is exactly the sort of constant CLAUDE.md
 * says not to write from a feeling. So this holds a point at the middle of
 * the habitable zone of main-sequence stars across galaxy seeds, as
 * measure-stellar.cjs does, and for every storm that crosses it adds up
 *
 *   peak    the worst of it, P
 *   hours   how long the point was inside it
 *   P.s     the storm integrated over its passage - the thing a push is
 *           proportional to
 *
 * and then says what WIND_KMS2_PER_P makes of that: the speed a ship is
 * left with after one storm (beam-on, shield up, balanced pips - the
 * worst a braced ship does), and what a 400 km parking orbit round an
 * Earth loses off its low point, which is the place a pilot would first
 * notice. A steady push from one side pumps an orbit's eccentricity by
 * 1.5 dv / v, and the low point comes down by that times the radius.
 *
 * Uses Stellar.exposureAt's own `wind` and `storms`, so what is measured
 * is what main.js will apply.
 */
'use strict';
var path = require('path');
global.window = global;
var SRC = path.join(__dirname, '..', 'src');
['vec3', 'rng', 'kepler', 'economy'].forEach(function (m) { require(path.join(SRC, m + '.js')); });
var Gen = require(path.join(SRC, 'generate.js'));
require(path.join(SRC, 'sim.js'));
var Galaxy = require(path.join(SRC, 'galaxy.js'));
require(path.join(SRC, 'rings.js'));
var St = require(path.join(SRC, 'stellar.js'));

var NSEEDS = +(process.argv[2] || 30), DAYS = +(process.argv[3] || 30), STEP = +(process.argv[4] || 300);
var AU = St.AU_KM, DAY = 86400;
var K = St.WIND_KMS2_PER_P;
/* The parking orbit the consequence is quoted for. */
var ORBIT_R = 6371 + 400, ORBIT_V = Math.sqrt(398600 / ORBIT_R);

function starOf(pre) {
  var s = { id: 'b0', kind: 'star', name: pre.name, type: pre.cls, mass: pre.mass,
            radius: pre.radius, temp: pre.temp, luminosity: pre.luminosity, color: pre.color };
  if (pre.exotic) s.exotic = pre.exotic;
  return s;
}

/* Every storm over the window at one point: { peak, s, Ps } each, and the
 * month's push as a vector sum (storms all blow outward, so it is a sum). */
function measure(star, dAU) {
  var sys = { stars: [star], seed: '' };
  var pos = { x: dAU * AU, y: 0, z: 0 };
  var t0 = 200 * DAY, n = Math.round(DAYS * DAY / STEP);
  var by = {}, total = 0, inStorm = 0;
  for (var i = 0; i < n; i++) {
    var ex = St.exposureAt(sys, pos, t0 + (i + 0.5) * STEP);
    var w = ex.wind, P = Math.sqrt(w.x * w.x + w.y * w.y + w.z * w.z);
    total += P * STEP;
    if (P > 0.05) inStorm += STEP;
    for (var j = 0; j < ex.storms.length; j++) {
      var s = ex.storms[j], r = by[s.id] || (by[s.id] = { peak: 0, s: 0, Ps: 0 });
      r.peak = Math.max(r.peak, s.flux); r.s += STEP; r.Ps += s.flux * STEP;
    }
  }
  var list = Object.keys(by).map(function (k) { return by[k]; }).filter(function (r) { return r.peak > 0.05; });
  return { storms: list, total: total, inStorm: inStorm };
}

function q(v, f) { var s = v.slice().sort(function (a, b) { return a - b; }); return s.length ? s[Math.min(s.length - 1, Math.floor(f * s.length))] : 0; }
function line(label, v, fmt) {
  return '  ' + label + '  p10 ' + fmt(q(v, 0.1)) + '  median ' + fmt(q(v, 0.5)) + '  p90 ' + fmt(q(v, 0.9)) + '  max ' + fmt(q(v, 1));
}
function f1(x) { return x.toFixed(1); }
function f2(x) { return x.toFixed(2); }
function f0(x) { return x.toFixed(0); }
function mps(Ps) { return K * Ps * 1000; }                       // m/s, beam-on, balanced, shield up
function dropKm(Ps) { return 1.5 * K * Ps / ORBIT_V * ORBIT_R; } // off the low point of the parking orbit

var byCls = {}, all = [], months = [];
for (var si = 0; si < NSEEDS; si++) {
  var g = Galaxy.build('measure' + si);
  var ord = g.stars.filter(function (s) { return !s.exotic; });
  for (var j = 0; j < 8; j++) {
    var st = ord[Math.floor((j + 0.5) * ord.length / 8)];
    var pre = Gen.starPreview(st.seed);
    var m = measure(starOf(pre), Math.sqrt(pre.luminosity));
    (byCls[pre.cls] = byCls[pre.cls] || []).push(m);
    months.push(m);
    m.storms.forEach(function (s) { all.push(s); });
  }
}

console.log('measure-stormwind: ' + NSEEDS + ' seeds, 8 stars each, ' + DAYS + ' days at the habitable zone, ' + STEP + ' s steps');
console.log('WIND_KMS2_PER_P = ' + K + ' km/s^2 per P (' + (K * 1e6).toFixed(2) + ' mm/s^2), parking orbit ' +
            (ORBIT_R - 6371) + ' km at ' + ORBIT_V.toFixed(2) + ' km/s');

console.log('\n--- every storm over 0.05 P, all classes (' + all.length + ' storms on ' + months.length + ' stars) ---');
console.log(line('peak P            ', all.map(function (s) { return s.peak; }), f2));
console.log(line('hours inside      ', all.map(function (s) { return s.s / 3600; }), f1));
console.log(line('P.s               ', all.map(function (s) { return s.Ps; }), f0));
var PS = all.map(function (s) { return s.Ps; });
console.log('  the top of it, m/s left with:  p95 ' + f1(mps(q(PS, 0.95))) + '  p99 ' + f1(mps(q(PS, 0.99))) + '  max ' + f1(mps(q(PS, 1))));
console.log(line('left with, m/s    ', all.map(function (s) { return mps(s.Ps); }), f2));
console.log(line('  nose to it, m/s ', all.map(function (s) { return mps(s.Ps) * St.SAIL_NOSE; }), f2));
console.log(line('orbit low point km', all.map(function (s) { return dropKm(s.Ps); }), f1));

console.log('\n--- a month at one star ---');
console.log(line('storms            ', months.map(function (m) { return m.storms.length; }), f0));
console.log(line('hours in a storm  ', months.map(function (m) { return m.inStorm / 3600; }), f1));
console.log(line('month total, m/s  ', months.map(function (m) { return mps(m.total); }), f2));
var worst = months.map(function (m) { return m.storms.reduce(function (a, s) { return Math.max(a, s.Ps); }, 0); });
console.log(line('worst storm, m/s  ', worst.map(mps), f2));
console.log(line('worst, low pt km  ', worst.map(dropKm), f1));
var none = months.filter(function (m) { return !m.storms.length; }).length;
console.log('  stars with no storm at all in the window: ' + none + ' of ' + months.length);
var deorbit = all.filter(function (s) { return dropKm(s.Ps) > 300; }).length;
console.log('  storms that take more than 300 km off the low point (beam-on, balanced): ' + deorbit + ' of ' + all.length +
              ';  nose to it: ' + all.filter(function (s) { return dropKm(s.Ps) * St.SAIL_NOSE > 300; }).length);

console.log('\n--- by class: the worst storm of the month, m/s left with ---');
Object.keys(byCls).sort().forEach(function (c) {
  var L = byCls[c];
  var w = L.map(function (m) { return mps(m.storms.reduce(function (a, s) { return Math.max(a, s.Ps); }, 0)); });
  var h = [];
  L.forEach(function (m) { m.storms.forEach(function (s) { h.push(s.s / 3600); }); });
  console.log((c + '   ').slice(0, 3) + ' (' + L.length + ' stars)  median ' + f2(q(w, 0.5)) + '  p90 ' + f2(q(w, 0.9)) + '  max ' + f2(q(w, 1)) +
              '   storm hours median ' + f1(q(h, 0.5)) + ' p90 ' + f1(q(h, 0.9)));
});
