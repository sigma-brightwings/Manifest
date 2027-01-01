/* measure-supply.cjs - how a war's supply lines behave (src/supply.js).
 *
 *     node tools/measure-supply.cjs [repo] [seeds]
 *
 * Untouched wars first: how often a line is thin, cut or dry, and how long.
 * Then one pilot's hand on them: what a single cut, a cut of an emptied line
 * and a pilot who cuts all war are worth on the odds (cap 0.12), and how many
 * wars each would turn. */
'use strict';
global.window = global;
var path = require('path'), S = path.resolve(process.argv[2] || path.join(__dirname, '..'), 'src') + '/', N = +process.argv[3] || 10, DAY = 86400;
['vec3', 'rng', 'slipspace', 'kepler', 'mining', 'economy', 'generate'].forEach(function (m) { require(S + m + '.js'); });
var Galaxy = require(S + 'galaxy.js'), W = require(S + 'wars.js'); require(S + 'warfront.js');
var Su = require(S + 'supply.js');
function med(a) { a = a.slice().sort(function (x, y) { return x - y; }); return a.length ? a[a.length >> 1] : 0; }
function pc(a, p) { a = a.slice().sort(function (x, y) { return x - y; }); return a.length ? a[Math.min(a.length - 1, Math.floor(a.length * p))] : 0; }
var wars = 0, dry = { fuel: [], parts: [], motors: [], missiles: [] }, how = {}, came = {}, any = 0, push = {};
function deed(w, side, line, act, v, d) { return { kind: 'line', war: w.id, star: w.star, side: side, line: line, act: act, v: v, t: w.t0 + d * DAY + 60 }; }
for (var i = 0; i < N; i++) {
  var gal = Galaxy.build(['front0', 'kawartha', 'ontario', 'manifest'][i] || 'supply' + i), h = W.history(gal, { warDeeds: [] }, 10 * W.YEAR);
  h.wars.forEach(function (w) {
    wars++;
    var r = Su._replay(gal, w, []), n = r.days.length, was = 0;
    [w.att, w.def].forEach(function (s) {
      Su.LINES.forEach(function (l) {
        var d = r.dry[s][l.id].reduce(function (x, iv) { return x + iv[1] - iv[0]; }, 0);
        dry[l.id].push(d); was += d;
        r.days.forEach(function (x) { var k = x[s][l.id].how; how[k] = (how[k] || 0) + 1; });
      });
    });
    r.moves.forEach(function (m) { came[m.came] = (came[m.came] || 0) + 1; });
    if (was) any++;
    /* the defender's shortest line, by a pilot for the attacker */
    var day = r.days[20] && r.days[20][w.def], low = day && Su.LINES.slice().sort(function (a, b) { return day[a.id].res - day[b.id].res; })[0].id;
    if (!low) return;
    var plays = {
      'one cut': [deed(w, w.def, low, 'cut', 1, 20)],
      'drained 10 days, then cut': [deed(w, w.def, low, 'deny', 10, 20), deed(w, w.def, low, 'cut', 1, 20)],
      'missiles drained 15, motors cut': [deed(w, w.def, 'missiles', 'deny', 15, 20), deed(w, w.def, 'motors', 'deny', 15, 20), deed(w, w.def, 'motors', 'cut', 1, 20)],
      'a cut every 20 days': [20, 40, 60, 80, 100, 120, 140, 160].filter(function (d) { return d < n; }).map(function (d) { return deed(w, w.def, low, 'cut', 1, d); }),
      'their own side: 20 days brought': [deed(w, w.att, low, 'add', 20, 20)]
    };
    for (var k in plays) {
      var x = Math.max(-W.ODDS_CAP, Math.min(W.ODDS_CAP, Su.shift(gal, w, plays[k]))), roll = null;
      (push[k] = push[k] || { s: [], turn: 0 }).s.push(x);
      var G = { warDeeds: plays[k] }, w2 = W.history(gal, G, w.t1 + DAY).wars.filter(function (y) { return y.id === w.id; })[0];
      if (w2 && w2.won !== w.won) push[k].turn++;
    }
  });
}
console.log(wars + ' wars on ' + N + ' seeds, ten years each');
console.log('a line is dry at some time in ' + Math.round(100 * any / wars) + '% of wars nobody touches');
for (var l in dry) console.log('  ' + l + ': dry days a war, median ' + med(dry[l]) + ', p90 ' + pc(dry[l], 0.9) + ', worst ' + Math.max.apply(null, dry[l]));
var tot = 0; for (var q in how) tot += how[q];
console.log('  line-days ' + Object.keys(how).map(function (x) { return x + ' ' + (100 * how[x] / tot).toFixed(1) + '%'; }).join(', ') + '; moves ' + JSON.stringify(came));
for (var p in push) console.log('  ' + p + ': odds ' + med(push[p].s).toFixed(3) + ' median, p10 ' + pc(push[p].s, 0.1).toFixed(3) + ', p90 ' + pc(push[p].s, 0.9).toFixed(3) + ', turns ' + push[p].turn + ' of ' + push[p].s.length);
