/* measure-fabs.cjs - where the microchip fabs are and what their trade is
 * worth (2026-12-25; the numbers behind generate.js attachFab, economy.js TUNE.fabShare).
 *
 *     node tools/measure-fabs.cjs 40        forty galaxies, home and its eight nearest claimed stars
 *     node tools/measure-fabs.cjs 40 0.6    the same with another share of the systems that could have one
 *
 * Prints how many systems have one, how far the nearest is from home,
 * whether the fabs near a home can feed the factories near it, what a fab
 * clears on its feed, and what a 64 t hold makes carrying chips. */
'use strict';
global.window = global;
var path = require('path');
var S = path.join(__dirname, '..', 'src') + '/';
['vec3', 'rng', 'slipspace', 'kepler', 'mining'].forEach(function (m) { require(S + m + '.js'); });
var Eco = require(S + 'economy.js'), Gen = require(S + 'generate.js'), Galaxy = require(S + 'galaxy.js');
var N = +process.argv[2] || 40, HOLD = 64, T = 10 * 86400;
if (process.argv[3] !== undefined) Eco.TUNE.fabShare = +process.argv[3];

function med(a, f) { a = a.slice().sort(function (x, y) { return x - y; }); return a.length ? a[Math.floor((f === undefined ? 0.5 : f) * (a.length - 1))] : NaN; }
function run(A, B) {
  var sa = Eco.stock(A, 'chips', T), sb = Eco.stock(B, 'chips', T), cap = B.market.rows.chips.cap, got = 0, paid = 0, n = 0;
  for (; n < Math.min(HOLD, Math.floor(sa)); n++) {
    var a = Eco.quoteStock(A, 'chips', Math.max(0, sa - n - 0.5)).buy, b = Eco.quoteStock(B, 'chips', Math.min(cap, sb + n + 0.5)).sell;
    if (!(b > a)) break;
    paid += a; got += b;
  }
  return { n: n, profit: got - paid, paid: paid };
}
var systems = 0, withFab = 0, homes = 0, near = [], made = 0, used = 0, margin = [], ask = [], bidHere = [], bidAway = [], inSys = [], away = [], buyers = 0, ports = 0;
for (var s = 0; s < N; s++) {
  var g = Galaxy.build('seed' + s), home = g.home;
  var stars = g.stars.filter(function (x) { return x.factionId; }).sort(function (a, b) { return Galaxy.distance3(a, home) - Galaxy.distance3(b, home); });
  var set = stars.slice(0, 9).map(function (st) { return { st: st, sys: Gen.generateSystem(st.seed, Galaxy.systemOpts(g, st)) }; });
  var fabs = [], eats = [];
  set.forEach(function (o) {
    systems++;
    var f = null;
    o.sys.ports.forEach(function (p) {
      var r = p.market && p.market.rows.chips;
      if (!p.market) return;
      ports++;
      if (!r) return;
      made += r.prod; used += r.cons;
      if (p.market.role === 'fab') { f = p; fabs.push({ p: p, st: o.st }); } else { eats.push({ p: p, st: o.st, hasFab: null }); buyers++; }
    });
    eats.forEach(function (e) { if (e.st === o.st) e.hasFab = !!f; });
    if (f) { withFab++; if (o.st === home) homes++; }
  });
  var d = fabs.map(function (f) { return Galaxy.distance3(f.st, home); });
  near.push(d.length ? Math.min.apply(null, d) : Infinity);
  fabs.forEach(function (f) {
    var q = function (c, side) { return Eco.priceAt(f.p, c, T)[side]; };
    var feed = 0;
    for (var c in Eco.FAB_FEED) feed += Eco.FAB_FEED[c] * q(c, 'sell');   // what it pays you
    margin.push(q('chips', 'buy') / feed);
    if (process.env.FAB_DEBUG && !(margin[margin.length - 1] > 1.5)) console.log('  thin: ' + f.st.id + ' ' + f.p.name + ' ' + q('chips', 'buy') + ' on ' + feed);
    ask.push(q('chips', 'buy'));
    var bi = null, bo = null;
    eats.forEach(function (e) {
      if (e.p.dark || e.p.fleet) return;
      var r = run(f.p, e.p);
      if (e.st === f.st) { if (!bi || r.profit > bi.profit) bi = r; } else if (!bo || r.profit > bo.profit) bo = r;
    });
    if (bi) inSys.push(bi.profit);
    if (bo) away.push(bo.profit);
  });
  eats.forEach(function (e) { (e.hasFab ? bidHere : bidAway).push(Eco.priceAt(e.p, 'chips', T).sell); });
}
var k = function (x) { return Math.round(x).toLocaleString('en-US'); };
console.log('systems ' + systems + ', with a fab ' + withFab + ' (' + Math.round(withFab / systems * 100) + '%), home systems with one ' + homes + '/' + N);
console.log('nearest fab to home, ly: med ' + med(near).toFixed(1) + '  p90 ' + med(near, 0.9).toFixed(1) + '  none within the nine: ' + near.filter(function (x) { return x === Infinity; }).length);
console.log('ports that buy chips: ' + buyers + ' of ' + ports + '.  made ' + k(made) + ' t/day, used ' + k(used) + ' t/day (' + (made / used).toFixed(2) + ')');
console.log('a fab sells chips at ' + k(med(ask)) + ' cr/t, ' + med(margin).toFixed(1) + ' times what its feed costs it (worst ' + med(margin, 0).toFixed(1) + ')');
console.log('chips bid, med: ' + k(med(bidHere)) + ' where the system has a fab, ' + k(med(bidAway)) + ' where it has none');
console.log('a 64 t hold of chips clears: in the same system med ' + k(med(inSys)) + ' p90 ' + k(med(inSys, 0.9)) + ' cr;  to another star med ' + k(med(away)) + ' p90 ' + k(med(away, 0.9)) + ' max ' + k(med(away, 1)) + ' cr (before fuel)');
