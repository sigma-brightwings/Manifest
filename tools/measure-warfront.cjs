#!/usr/bin/env node
/* measure-warfront.cjs - what a war does to prices (2026-12-26).
 *
 *     node tools/measure-warfront.cjs [galaxies] [first galaxy]
 *
 * For the first war near home in each galaxy: every port over the contested
 * star, and over home's dozen nearest stars of an empire that is fighting,
 * priced two months in with the war and without it. */
'use strict';
global.window = global;
var path = require('path'), S = path.join(__dirname, '..', 'src') + '/';
['vec3', 'rng', 'slipspace', 'kepler', 'mining', 'economy', 'generate'].forEach(function (m) { require(S + m + '.js'); });
var Eco = global.Economy, Gen = global.Gen, Galaxy = require(S + 'galaxy.js'), Wars = require(S + 'wars.js'), F = require(S + 'warfront.js');
var n = +(process.argv[2] || 3), at = +(process.argv[3] || 0), DAY = 86400;
var res = { front: {}, home: {} }, pace = { front: [], home: [] };
function q(a, f) { a.sort(function (x, y) { return x - y; }); return a.length ? a[Math.floor(f * (a.length - 1))] : NaN; }
for (var g = at; g < at + n; g++) {
  var gal = Galaxy.build('front' + g), G = { t: 0 };
  var w = Wars.history(gal, G, 3 * Wars.YEAR).wars[0];
  if (!w) continue;
  var t = Math.min(w.t1 - DAY, w.t0 + 60 * DAY), near = gal.stars.filter(function (s) {
    var o = Wars.ownerAt(gal, G, s.id, w.t0); return s.factionId && (o === w.att || o === w.def); })
    .sort(function (a, b) { return Galaxy.distance3(a, gal.home) - Galaxy.distance3(b, gal.home); }).slice(0, 12);
  var front = gal.stars.filter(function (s) { return s.id === w.star; })[0];
  [['front', [front]], ['home', near]].forEach(function (set) {
    set[1].forEach(function (st) {
      var sys = Gen.generateSystem(st.seed, Galaxy.systemOpts(gal, st)), before = [];
      function read(out) {
        sys.ports.forEach(function (p, i) {
          if (!p.market) return;
          for (var cid in Eco.WAR_EATS) {
            var r = Eco.priceAt(p, cid, t);
            if (r) out.push({ k: i + cid, cid: cid, sell: r.sell, buy: r.buy, stock: r.stock, made: p.market.rows[cid].prod > 0 ? Eco.outputPace(p, cid, t).pace : null });
          }
        });
        return out;
      }
      read(before);
      F.apply(gal, G, sys, st, t, true);
      var now = {}; read([]).forEach(function (x) { now[x.k] = x; });
      before.forEach(function (b) {
        var a = now[b.k], R = res[set[0]][b.cid] = res[set[0]][b.cid] || { ask: [], pay: [], left: [] };
        R.pay.push(a.sell / b.sell);
        if (b.buy) R.ask.push(a.buy / b.buy);
        if (b.stock > 1) R.left.push(a.stock / b.stock);
        if (a.made !== null && b.made < 1.01 && (b.cid === 'munitions' || b.cid === 'shipparts')) pace[set[0]].push([b.made, a.made]);
      });
    });
  });
}
['front', 'home'].forEach(function (k) {
  console.log(k === 'front' ? 'OVER THE CONTESTED STAR' : 'TWELVE NEAREST HOME, of the empires fighting');
  Object.keys(Eco.WAR_EATS).forEach(function (cid) {
    var R = res[k][cid]; if (!R) return;
    console.log('  ' + Eco.BY_ID[cid].name.padEnd(20) + ' paid to you x' + q(R.pay, 0.5).toFixed(2) + '   asked of you ' + (R.ask.length ? 'x' + q(R.ask, 0.5).toFixed(2) : '   -') +
      '   on the shelf ' + Math.round(100 * q(R.left, 0.5)) + '%   (' + R.pay.length + ' ports)');
  });
  var P = pace[k];
  if (P.length) console.log('  parts works and arsenals run at ' + (100 * q(P.map(function (x) { return x[0]; }), 0.5)).toFixed(0) + '% -> ' + (100 * q(P.map(function (x) { return x[1]; }), 0.5)).toFixed(0) + '% (' + P.length + ')');
});
