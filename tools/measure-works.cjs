#!/usr/bin/env node
/* measure-works.cjs - how common the four works are, and whether they pay
 * (2026-12-26).
 *
 *     node tools/measure-works.cjs [galaxies] [stars each] [shares: f,p,a,s]
 *
 * For every claimed star near home: could this system hold a foundry, a
 * powder mill, a parts works, an arsenal; does it; and what each sells its
 * product for against what its feed costs it at its own desk. */
'use strict';
global.window = global;
var path = require('path'), S = path.join(process.env.ROOT_DIR || path.join(__dirname, '..'), 'src') + '/';
['vec3', 'rng', 'slipspace', 'kepler', 'mining'].forEach(function (m) { require(S + m + '.js'); });
var Eco = require(S + 'economy.js'), Gen = require(S + 'generate.js'), Galaxy = require(S + 'galaxy.js');
var nG = +(process.argv[2] || 20), nS = +(process.argv[3] || 12), DAY = 86400;
if (process.argv[4]) { var sh = process.argv[4].split(',').map(Number); Object.keys(Eco.WORKS).forEach(function (r, i) { Eco.TUNE.worksShare[r] = sh[i]; }); }
function q(a, f) { a = a.slice().sort(function (x, y) { return x - y; }); return a.length ? a[Math.floor(f * (a.length - 1))] : NaN; }
var n = 0, has = {}, any = [0, 0, 0, 0, 0], ports0 = 0, ports1 = 0, marg = {}, lose = {}, pace = {}, nearest = {};
Object.keys(Eco.WORKS).forEach(function (r) { has[r] = 0; marg[r] = []; lose[r] = 0; pace[r] = []; nearest[r] = []; });
for (var g = 0; g < nG; g++) {
  var gal = Galaxy.build('works' + g), near = {};
  gal.stars.filter(function (x) { return x.factionId && x.exotic !== 'mag'; })
    .sort(function (a, b) { return Galaxy.distance3(a, gal.home) - Galaxy.distance3(b, gal.home); }).slice(0, nS).forEach(function (st) {
      var sys = Gen.generateSystem(st.seed, Galaxy.systemOpts(gal, st)), k = 0;
      n++;
      Object.keys(Eco.WORKS).forEach(function (r) {
        var p = sys.ports.filter(function (x) { return x.market && x.market.role === r; })[0];
        if (!p) return;
        has[r]++; k++;
        if (near[r] === undefined) near[r] = Galaxy.distance3(st, gal.home);
        var w = Eco.WORKS[r];
        [12, 75, 190].forEach(function (d) {
          var cost = 0;
          for (var f in w.feed) cost += w.feed[f] * Eco.priceAt(p, f, d * DAY).sell;
          var m = Eco.priceAt(p, w.makes, d * DAY).buy - cost;
          marg[r].push(m); if (!(m > 0)) lose[r]++;
          pace[r].push(Eco.outputPace(p, w.makes, d * DAY).pace);
        });
      });
      any[k]++; ports1 += sys.ports.length; ports0 += sys.ports.length - k;
    });
  Object.keys(Eco.WORKS).forEach(function (r) { nearest[r].push(near[r] === undefined ? Infinity : near[r]); });
}
console.log(n + ' systems, ' + (ports0 / n).toFixed(1) + ' ports each without works, ' + (ports1 / n).toFixed(1) + ' with');
Object.keys(Eco.WORKS).forEach(function (r) {
  console.log('  ' + r + ': in ' + (100 * has[r] / n).toFixed(1) + '% of systems; nearest to home ' + q(nearest[r], 0.5).toFixed(1) + ' ly (worst ' + q(nearest[r], 1).toFixed(1) + '); own-desk margin cr/t p10 ' +
    q(marg[r], 0.1).toFixed(0) + ' median ' + q(marg[r], 0.5).toFixed(0) + ' (' + (100 * lose[r] / Math.max(1, marg[r].length)).toFixed(1) + '% lose); pace median ' + q(pace[r], 0.5).toFixed(2) + ' p10 ' + q(pace[r], 0.1).toFixed(2));
});
console.log('  works in a system: ' + any.map(function (x, i) { return i + ': ' + (100 * x / n).toFixed(0) + '%'; }).join('  '));
