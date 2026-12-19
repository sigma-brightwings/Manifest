/* measure-stellar.cjs - what the stars do to a ship, measured (doctrine 6).
 *
 *     node tools/measure-stellar.cjs [seeds=30] [days=30]
 *
 * PLAN.md's radiation section says ordinary play should never notice, and
 * CLAUDE.md says a threshold is chosen from a distribution, not a feeling.
 * So: for main-sequence stars sampled across galaxy seeds, and for every
 * frontier exotic in a few, a point held at the habitable zone's middle
 * (sqrt(L) AU; for a magnetar, the inner edge of the remnant belt its
 * system actually generates) and at the arrival radius main.js uses, for
 * `days` of game time:
 *
 *   activity     the 0-1 dynamo number
 *   uv, hard     Sv/day from the light, before any filter
 *   storm        Sv/day from particle storms, bare hull and shield up
 *   hits         storms over 0.05 P in the window
 *   eq           the dose a pilot would settle at living there - the rate
 *                times the half-life over ln 2 - unfiltered with a shield,
 *                and with every filter. Lethal is 8 Sv; first warning 0.25.
 *
 * Stars are built from Gen.starPreview with the fields the real star body
 * carries, so Stellar's tag - and every storm - is the game's own.
 * Samples every 20 minutes, jittered (flares are shorter than that, and a
 * fixed grid would land on them or miss them as a block).
 */
'use strict';
var path = require('path');
global.window = global;
var SRC = path.join(__dirname, '..', 'src');
['vec3', 'rng', 'kepler', 'economy'].forEach(function (m) { require(path.join(SRC, m + '.js')); });
var Gen = require(path.join(SRC, 'generate.js'));
require(path.join(SRC, 'sim.js'));
var Galaxy = require(path.join(SRC, 'galaxy.js'));
require(path.join(SRC, 'rings.js'));        // the magnetar's remnant belt
var St = require(path.join(SRC, 'stellar.js'));

var NSEEDS = +(process.argv[2] || 30), DAYS = +(process.argv[3] || 30);
var AU = St.AU_KM, DAY = 86400, STEP = 1200;
var EQ = St.DOSE_HALF_LIFE / Math.LN2 / 3600;          // hours: rate (Sv/h) -> equilibrium Sv

function starOf(pre) {
  var s = { id: 'b0', kind: 'star', name: pre.name, type: pre.cls, mass: pre.mass,
            radius: pre.radius, temp: pre.temp, luminosity: pre.luminosity, color: pre.color };
  if (pre.exotic) s.exotic = pre.exotic;
  return s;
}

function measure(star, dAU) {
  var sys = { stars: [star], seed: '' };
  var pos = { x: dAU * AU, y: 0, z: 0 };
  var t0 = 200 * DAY, n = Math.round(DAYS * DAY / STEP);
  var uv = 0, hard = 0, storm = 0, peak = 0, hits = {}, glare = 0;
  var x = 12345;
  for (var i = 0; i < n; i++) {
    x = (x * 1103515245 + 12345) & 0x7fffffff;
    var t = t0 + (i + x / 0x7fffffff) * STEP;
    var ex = St.exposureAt(sys, pos, t);
    uv += ex.uv; hard += ex.hard; storm += ex.storm * St.P_SV_H; glare += ex.glare;
    peak = Math.max(peak, ex.storm);
    ex.storms.forEach(function (s) { if (s.flux > 0.05) hits[s.id] = 1; });
  }
  uv /= n; hard /= n; storm /= n; glare /= n;
  var pilotShield = uv + hard + storm * St.SHIELD_LEAK;
  var filt = St.FILTER_CUT;
  var pilotFilt = uv * (1 - filt.uvbc) + hard * (1 - filt.hard) + storm * St.SHIELD_LEAK * 0.7;
  return { uv: uv * 24, hard: hard * 24, storm: storm * 24, peak: peak, hits: Object.keys(hits).length,
           glare: glare, eqShield: pilotShield * EQ, eqFilt: pilotFilt * EQ, activity: St.profile(star).activity };
}

function arrivalAU(pre) {
  var L = pre.layoutL || pre.luminosity;
  var R = Math.max(2.7 * Math.sqrt(L), 1.77 * Math.sqrt(L) * 1.6);
  /* main.js enterSystem holds a magnetar's arrivals further out still. */
  if (pre.exotic === 'mag') R = Math.max(R, St.MAG_ARRIVE_REL * Math.sqrt(pre.luminosity));
  return R;
}
/* A magnetar's remnant belt, where it is in its own system (rings.js
 * debris): the place anyone would actually go. */
function magBeltAU(gal, st) {
  var sys = Gen.generateSystem(st.seed, Galaxy.systemOpts(gal, st));
  var b = (sys.belts || []).filter(function (x) { return x.id === 'belt-exotic'; })[0];
  return b ? b.inner / AU : 6 * Math.sqrt(Gen.starPreview(st.seed).luminosity);
}

function q(list, f) { var s = list.slice().sort(function (a, b) { return a - b; }); return s[Math.min(s.length - 1, Math.floor(f * s.length))]; }
function row(label, list, key, fmt) {
  var v = list.map(function (r) { return r[key]; });
  return label + '  p10 ' + fmt(q(v, 0.1)) + '  median ' + fmt(q(v, 0.5)) + '  p90 ' + fmt(q(v, 0.9)) + '  max ' + fmt(q(v, 1));
}
function f3(x) { return x < 0.001 && x > 0 ? x.toExponential(1) : x.toFixed(3); }

var byCls = {}, exo = {};
var seeds = [];
for (var si = 0; si < NSEEDS; si++) seeds.push('measure' + si);
seeds.forEach(function (seed, k) {
  var g = Galaxy.build(seed);
  /* Eight ordinary stars a seed, spread through the list. */
  var ord = g.stars.filter(function (s) { return !s.exotic; });
  for (var j = 0; j < 8; j++) {
    var st = ord[Math.floor((j + 0.5) * ord.length / 8)];
    var pre = Gen.starPreview(st.seed);
    var star = starOf(pre);
    var hz = Math.sqrt(pre.luminosity);
    var m = measure(star, hz);
    (byCls[pre.cls] = byCls[pre.cls] || []).push(m);
  }
  /* Every exotic, in the first three seeds. */
  if (k < 3) g.stars.filter(function (s) { return s.exotic; }).forEach(function (st) {
    var pre = Gen.starPreview(st.seed);
    var star = starOf(pre);
    var dIn = pre.exotic === 'mag' ? magBeltAU(g, st) : Math.sqrt(pre.luminosity);
    var a = measure(star, dIn), b = measure(star, arrivalAU(pre));
    (exo[pre.exotic] = exo[pre.exotic] || []).push({ at: a, arr: b, dIn: dIn, dArr: arrivalAU(pre) });
  });
});

console.log('measure-stellar: ' + NSEEDS + ' seeds, ' + DAYS + ' days a star, sampled every ' + STEP / 60 + ' min');
console.log('\n--- main sequence, at the middle of the habitable zone ---');
Object.keys(byCls).sort().forEach(function (c) {
  var L = byCls[c];
  console.log('\n' + c + ' (' + L.length + ' stars)');
  console.log('  ' + row('activity         ', L, 'activity', f3));
  console.log('  ' + row('uv Sv/day        ', L, 'uv', f3));
  console.log('  ' + row('storm Sv/day bare', L, 'storm', f3));
  console.log('  ' + row('storm peak P     ', L, 'peak', f3));
  console.log('  ' + row('hits > 0.05 P    ', L, 'hits', function (x) { return String(x); }));
  console.log('  ' + row('eq Sv, shield    ', L, 'eqShield', f3));
  console.log('  ' + row('eq Sv, filtered  ', L, 'eqFilt', f3));
  var warned = L.filter(function (r) { return r.eqShield >= 0.25; }).length;
  var lethal = L.filter(function (r) { return r.eqShield >= St.PILOT_LETHAL_SV; }).length;
  console.log('  living there unfiltered with a shield: ' + warned + ' of ' + L.length + ' would reach the first warning, ' +
              lethal + ' a lethal dose');
});
console.log('\n--- the frontier exotics ---');
Object.keys(exo).forEach(function (k) {
  var L = exo[k];
  var A = L.map(function (r) { return r.at; }), B = L.map(function (r) { return r.arr; });
  console.log('\n' + k + ' (' + L.length + '), inner point ' + f3(q(L.map(function (r) { return r.dIn; }), 0.5)) +
              ' AU, arrival ' + f3(q(L.map(function (r) { return r.dArr; }), 0.5)) + ' AU (medians)');
  console.log('  inner    ' + row('uv Sv/day  ', A, 'uv', f3));
  console.log('  inner    ' + row('hard Sv/day', A, 'hard', f3));
  console.log('  inner    ' + row('storm bare ', A, 'storm', f3));
  console.log('  inner    ' + row('peak P     ', A, 'peak', f3));
  console.log('  inner    ' + row('hits       ', A, 'hits', function (x) { return String(x); }));
  console.log('  inner    ' + row('eq shield  ', A, 'eqShield', f3));
  console.log('  inner    ' + row('eq filtered', A, 'eqFilt', f3));
  console.log('  inner    ' + row('glare      ', A, 'glare', f3));
  console.log('  arrival  ' + row('eq shield  ', B, 'eqShield', f3));
  console.log('  arrival  ' + row('eq filtered', B, 'eqFilt', f3));
});
