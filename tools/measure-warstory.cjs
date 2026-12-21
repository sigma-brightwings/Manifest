/* measure-warstory.cjs - the numbers wars with faces stands on (doctrine 6; 2026-12-20).
 *
 *     node tools/measure-warstory.cjs beats 24     when hunger and the eve fall before a first war
 *     node tools/measure-warstory.cjs odds 24      how many results a push of x could change (the cap)
 *     node tools/measure-warstory.cjs cast 24      in-laws; battlegrounds; hawks and doves
 *     node tools/measure-warstory.cjs old 24       the old wars: how long ago, weddings, shared stars
 *     node tools/measure-warstory.cjs news 24      how old war news is at a port, and how many hops
 *     node tools/measure-warstory.cjs relief 12    what a month's worth of relief, and an envoy, actually buy
 *     node tools/measure-warstory.cjs cost         what each call costs, warm and cold (one seed)
 *     node tools/measure-warstory.cjs all 24
 *
 * WHY THIS EXISTS. The design (docs/superpowers/specs/2026-12-19-wars-with-
 * faces-design.md) was written from measurements on 20 seeds and says so
 * line by line; every threshold in warstory.js and in wars.js's "player's
 * hand" section quotes a number from here, and test/warstory.test.js pins
 * the ones the story depends on. Two gates in this project were written
 * from plausible-sounding numbers and excluded every case. Run this before
 * moving any of: HUNGER_AT, EVE_AT, ODDS_CAP, HOLD_CAP_M, RELIEF_DROP,
 * NEAR_HOPS, FAR_HOPS.
 *
 * Each seed costs about three seconds (Wars.summaries generates every
 * star once), so 24 seeds is a minute and a bit a section. */
'use strict';
global.window = global;
var path = require('path');
var S = path.join(__dirname, '..', 'src') + '/';
['vec3', 'rng', 'kepler', 'economy', 'generate'].forEach(function (m) { require(S + m + '.js'); });
var Galaxy = require(S + 'galaxy.js');
require(S + 'tradingfirm.js');
var W = require(S + 'wars.js'), H = require(S + 'houses.js'), WS = require(S + 'warstory.js');
var M = W.MONTH, Y = W.YEAR, DAY = 86400;
var what = process.argv[2] || 'all', N = +process.argv[3] || 24;
var NAMED = ['kawartha', 'driftwood', 'manifest', 'beaverton', 'alpha', 'halden', 'orrery', 'tallyman', 'sydorai', 'wren'];
var seeds = [];
for (var i = 0; i < N; i++) seeds.push(NAMED[i] || 's' + (i + 1));

function q(a, p) { a = a.slice().sort(function (x, y) { return x - y; }); return a.length ? a[Math.min(a.length - 1, Math.floor(p * a.length))] : NaN; }
function dist(a, f) { f = f === undefined ? 1 : f; return 'n=' + a.length + '  min ' + q(a, 0).toFixed(f) + '  p10 ' + q(a, 0.1).toFixed(f) + '  median ' + q(a, 0.5).toFixed(f) + '  p90 ' + q(a, 0.9).toFixed(f) + '  max ' + q(a, 1).toFixed(f); }
function hash01(s) { var h = 2166136261 >>> 0; for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; } h ^= h >>> 13; h = Math.imul(h, 0x5bd1e995) >>> 0; h ^= h >>> 15; return (h >>> 0) / 4294967296; }
function each(fn) { seeds.forEach(function (seed) { var gal = Galaxy.build(seed); fn(gal, W.history(gal, {}, 10 * Y), seed); W._reset(); }); }
function head(s) { console.log('\n=== ' + s + ' (' + seeds.length + ' seeds, ten years) ==='); }

var SECT = {
  beats: function () {
    head('beats: an empire\'s first war');
    var hung = [], eve = [], abs = [], gal1 = [], first = [], lean = [], leanB = [], lgal = [], slope = [], later = 0, year = 0, never = 0, months = 0;
    each(function (gal, h) {
      var seen = {}, gmin = 1e9, lmin = 1e9, lastEnd = {};
      h.wars.forEach(function (w) {
        if (seen[w.att]) { later++; if (Math.round((w.t0 - lastEnd[w.att]) / M) === 12) year++; lastEnd[w.att] = w.t1; return; }
        seen[w.att] = 1; lastEnd[w.att] = w.t1;
        var m0 = Math.round(w.t0 / M), hm = null, em = null, lm = null, pp = 0, pa = 0;
        for (var m = 1; m <= m0; m++) {
          var p = W.stateAt(gal, {}, m * M)[w.att].pressure / W.PRESSURE_WAR;
          if (lm === null && p >= WS.LEAN_AT) lm = m;
          if (hm === null && p >= WS.HUNGER_AT) hm = m;
          if (em === null && p >= WS.EVE_AT) em = m;
          if (m === m0 - 1) pp = p; if (m === m0) pa = p;
        }
        hung.push(m0 - hm); eve.push(m0 - em); abs.push(hm); lean.push(lm); first.push(m0); slope.push(100 * (pa - pp)); gmin = Math.min(gmin, hm);
        leanB.push(hm - lm); lmin = Math.min(lmin, lm);
      });
      gal1.push(gmin); lgal.push(lmin);
      /* "Once it has fought, its pressure never falls back under the war line." */
      h.stats.forEach(function (st) { Object.keys(seen).forEach(function (e) {
        var f = h.wars.filter(function (w) { return w.att === e; })[0];
        if (f && st.t > f.t0) { months++; if (st.s[e].pressure < W.PRESSURE_WAR) never++; } }); });
    });
    console.log('first war begins, month              ' + dist(first, 0));
    console.log('hunger (' + WS.HUNGER_AT + ' of the line) before it, months  ' + dist(hung, 0));
    console.log('the eve (' + WS.EVE_AT + ') before it, months          ' + dist(eve, 0));
    console.log('hunger begins, month (each empire)   ' + dist(abs, 0));
    console.log('first hunger in the galaxy, month    ' + dist(gal1, 0));
    console.log('lean (' + WS.LEAN_AT + ') begins, month             ' + dist(lean, 0));
    console.log('lean before hunger, months           ' + dist(leanB, 0));
    console.log('first lean in the galaxy, month      ' + dist(lgal, 0));
    console.log('pressure climb the month it starts, % of the line   ' + dist(slope, 1));
    console.log('later wars: ' + later + ', of which exactly 12 months after the last ended: ' + year);
    console.log('quarters after a first war with pressure back under the line: ' + never + ' of ' + months);
  },
  odds: function () {
    head('odds: what a push could change');
    var nw = 0, flips = { 0.05: 0, 0.10: 0, 0.12: 0, 0.15: 0, 0.20: 0 }, odds = [], won = 0;
    each(function (gal, h) { h.wars.forEach(function (w) {
      nw++; odds.push(w.odds); if (w.won) won++;
      var r = hash01(gal.seed + '|win|' + w.id);
      Object.keys(flips).forEach(function (c) { if (Math.abs(r - w.odds) < +c) flips[c]++; });
    }); });
    console.log(nw + ' wars; attacker won ' + (100 * won / nw).toFixed(1) + '%; odds ' + dist(odds, 2));
    Object.keys(flips).sort().forEach(function (c) { console.log('  a push of ' + (+c).toFixed(2) + ' could change ' + (100 * flips[c] / nw).toFixed(1) + '% of results' + (+c === W.ODDS_CAP ? '   <- Wars.ODDS_CAP' : '')); });
    var bands = {};
    odds.forEach(function (p) { var k = WS.oddsWords(p); bands[k] = (bands[k] || 0) + 1; });
    console.log('  in words: ' + Object.keys(bands).map(function (k) { return '"' + k + '" ' + (100 * bands[k] / nw).toFixed(0) + '%'; }).join(', '));
  },
  cast: function () {
    head('cast: in-laws, battlegrounds, hawks');
    var nw = 0, inlaw = 0, envoy = 0, again = 0, grounds = [], maxCount = [], sameHD = 0, emps = 0, cmds = [], hawkRules = 0, oldAgain = 0, perAtt = [];
    each(function (gal, h) {
      var rul = {}; H.list(gal).forEach(function (x) { if (x.ruling) rul[x.powerId] = x.id; });
      var seen = {}, cnt = {}, by = {};
      W.summaries(gal).empires.forEach(function (e) { emps++; var r = WS.roles(gal, e); if (r.hawk.id === r.dove.id) sameHD++; if (r.hawk.ruling) hawkRules++; });
      h.wars.forEach(function (w) {
        nw++; by[w.att] = (by[w.att] || 0) + 1;
        if (H.ties(gal, rul[w.att], w.t0).some(function (x) { return x.houseId === rul[w.def]; })) inlaw++;
        if (WS.cast(gal, {}, w.id, 10 * Y).envoy) envoy++;
        if (seen[w.star]) again++; seen[w.star] = 1; cnt[w.star] = (cnt[w.star] || 0) + 1;
      });
      Object.keys(by).forEach(function (e) { perAtt.push(by[e]); var lost = h.wars.filter(function (w) { return w.att === e && !w.won; }).length; cmds.push(lost + 1); });
      grounds.push(Object.keys(cnt).length);
      maxCount.push(Math.max.apply(0, Object.keys(cnt).map(function (k) { return cnt[k]; }).concat([0])));
      WS.oldWars(gal).forEach(function (o) { if (cnt[o.star]) oldAgain++; });
    });
    console.log(nw + ' wars; rulers in-laws on the day (Houses.ties): ' + (100 * inlaw / nw).toFixed(1) + '%; with an envoy (the heads\' own marriage): ' + (100 * envoy / nw).toFixed(1) + '%');
    console.log('wars over a star already fought over: ' + again + ' of ' + nw);
    console.log('distinct contested stars a galaxy     ' + dist(grounds, 0));
    console.log('most wars over one star, a galaxy     ' + dist(maxCount, 0));
    console.log('wars an attacking empire fights       ' + dist(perAtt, 0));
    console.log('commanders an empire goes through     ' + dist(cmds, 0));
    console.log('empires: ' + emps + '; hawk and dove the same house: ' + sameHD + '; the hawk is the ruling house: ' + hawkRules);
    console.log('old wars whose star is fought over again inside ten years: ' + oldAgain);
  },
  old: function () {
    head('old: the last war before the game');
    var ago = [], n = 0, wed = 0, prom = 0, none = 0, rulingWed = 0, len = [], perGal = [], dup = 0, fall = 0, firstOver = 0, gals = 0;
    each(function (gal, h) {
      var os = WS.oldWars(gal), stars = {};
      perGal.push(os.length); gals++;
      os.forEach(function (o) {
        n++; ago.push(-o.t1 / Y); len.push(o.months);
        if (o.wedding) { wed++; if (o.wedding.ruling) rulingWed++; } else if (o.promised) prom++; else none++;
        if (stars[o.star]) dup++; stars[o.star] = 1;
        if (!W.targetOf(gal, o.loser, o.winner, 0)) fall++;
      });
      if (h.wars.length && stars[h.wars[0].star]) firstOver++;
    });
    console.log(n + ' old wars; a galaxy has ' + dist(perGal, 0));
    console.log('ended, years before the game          ' + dist(ago, 1));
    console.log('lasted, months                        ' + dist(len, 0));
    console.log('sealed by a wedding the family page shows: ' + wed + ' (the present ruler\'s own: ' + rulingWed + '); by a betrothal still to come: ' + prom + '; by none: ' + none);
    console.log('two old wars over one star: ' + dup + ' (must be 0); the loser had nothing in reach on day one: ' + fall);
    console.log('galaxies whose FIRST new war is over an old war\'s star: ' + firstOver + ' of ' + gals);
  },
  news: function () {
    head('news: how old, how far');
    var days = [], hops = [], pieces = [], inEmp = [], d3 = 0, d2 = 0, d1 = 0, tot = 0;
    each(function (gal, h) {
      pieces.push(WS.roads(gal).pieces);
      var seen = {}, sum = W.summaries(gal);
      h.wars.forEach(function (w) {
        if (seen[w.star]) return; seen[w.star] = 1;
        var sp = WS.spread(gal, w.star);
        gal.stars.forEach(function (st) {
          var r = sp[st.id];
          if (!r || st.id === w.star || !st.factionId) return;
          days.push(r.t / DAY); hops.push(r.hops); tot++;
          if (r.hops <= WS.NEAR_HOPS) d3++; else if (r.hops <= WS.FAR_HOPS) d2++; else d1++;
          if (sum.byId[st.id] && (sum.byId[st.id].empire === w.att || sum.byId[st.id].empire === w.def)) inEmp.push(r.t / DAY);
        });
      });
    });
    console.log('pieces the nearest-four graph falls into   ' + dist(pieces, 0));
    console.log('age of news from a contested star at a settled star, days   ' + dist(days, 1));
    console.log('  ... at a star of either side, days                        ' + dist(inEmp, 1));
    console.log('hops                                                        ' + dist(hops, 0));
    console.log('detail 3 (<= ' + WS.NEAR_HOPS + ' hops): ' + (100 * d3 / tot).toFixed(0) + '% of ports;  2 (<= ' + WS.FAR_HOPS + '): ' + (100 * d2 / tot).toFixed(0) + '%;  1: ' + (100 * d1 / tot).toFixed(0) + '%');
  },
  relief: function () {
    head('relief and delay: what the levers buy');
    var res = {}, order = [];
    function note(k, v) { if (!res[k]) { res[k] = []; order.push(k); } res[k].push(v); }
    seeds.forEach(function (seed) {
      var gal = Galaxy.build(seed), base = W.history(gal, {}, 8 * Y), firsts = {}, seconds = {};
      base.wars.forEach(function (w) { if (!firsts[w.att]) firsts[w.att] = w; else if (!seconds[w.att]) seconds[w.att] = w; });
      Object.keys(firsts).forEach(function (e) {
        var f = firsts[e], s2 = seconds[e];
        [1, 2, 3, 6, 12].forEach(function (u) {
          /* Before the first war: u months' worth landed three months before it was due. */
          var G = {}; W.addDeed(G, { t: f.t0 - 3 * M, kind: 'relief', empire: e, v: u * W.RELIEF_T });
          var g1 = W.history(gal, G, 8 * Y).wars.filter(function (w) { return w.att === e; })[0];
          note('first war, ' + u + ' month(s) of relief three months before: months late', g1 ? Math.round((g1.t0 - f.t0) / M) : 99);
          if (s2) {
            var G2 = {}; W.addDeed(G2, { t: f.t1 + 2 * M, kind: 'relief', empire: e, v: u * W.RELIEF_T });
            var g2 = W.history(gal, G2, 8 * Y).wars.filter(function (w) { return w.att === e; })[1];
            note('later war, ' + u + ' month(s) of relief in the truce: months late', g2 ? Math.round((g2.t0 - s2.t0) / M) : 99);
          }
        });
        if (s2) [1, 2, 3].forEach(function (v) {
          var G3 = {}; W.addDeed(G3, { t: s2.t0 - M, kind: 'delay', empire: e, v: v });
          var g3 = W.history(gal, G3, 8 * Y), w3 = g3.wars.filter(function (w) { return w.att === e; })[1];
          note('later war, an envoy\'s ' + v + ' month(s): months late', w3 ? Math.round((w3.t0 - s2.t0) / M) : 99);
          note('  ... same id, same length, same result', w3 && w3.id === s2.id && w3.t1 - w3.t0 === s2.t1 - s2.t0 && w3.won === s2.won ? 1 : 0);
          /* How much of the REST of the history a delay disturbs. */
          var same = 0, tot = 0;
          base.wars.forEach(function (w) { if (w.t0 > s2.t0) { tot++; if (g3.wars.some(function (x) { return x.id === w.id && x.won === w.won; })) same++; } });
          if (tot) note('  ... later wars that still happen with the same result, %', 100 * same / tot);
        });
      });
      W._reset();
    });
    order.forEach(function (k) { console.log(k + '   ' + dist(res[k], 0)); });
  },
  cost: function () {
    console.log('\n=== cost, one seed (kawartha), this machine ===');
    function ms(fn, n) { var t0 = process.hrtime.bigint(); for (var i = 0; i < (n || 1); i++) fn(i); return Number(process.hrtime.bigint() - t0) / 1e6 / (n || 1); }
    var gal = Galaxy.build('kawartha'), G = {}, t = 6 * Y;
    console.log('Wars.summaries (every star, once)           ' + ms(function () { W.summaries(gal); }).toFixed(0) + ' ms');
    console.log('Wars.history to year 12, cold               ' + ms(function () { W.history(gal, G, 12 * Y); }).toFixed(1) + ' ms');
    W._reset(); W.summaries(gal);
    console.log('Warstory.index at year 6, cold (replay + beats)   ' + ms(function () { WS.index(gal, G, t); }).toFixed(1) + ' ms');
    console.log('Warstory.oldWars, cold                      ' + ms(function () { WS.oldWars(gal); }).toFixed(1) + ' ms');
    console.log('Warstory.roads, cold                        ' + ms(function () { WS.roads(gal); }).toFixed(1) + ' ms');
    var s = WS.index(gal, G, t).list[3], star = s.star, other = gal.stars[40].id;
    console.log('Warstory.spread, one origin, cold           ' + ms(function () { WS.spread(gal, gal.stars[7].id); }).toFixed(2) + ' ms');
    console.log('newsAt, first at a star                     ' + ms(function () { WS.newsAt(gal, G, other, t); }).toFixed(2) + ' ms');
    var calls = {
      'index (warm)': function () { WS.index(gal, G, t); },
      'beatAt(star)': function () { WS.beatAt(gal, G, star, t); },
      'newsAt': function () { WS.newsAt(gal, G, other, t); },
      'dockNews': function () { WS.dockNews(gal, G, other, t); },
      'says': function (i) { WS.says(gal, G, { key: 'k' + i, empire: s.att, star: other }, t); },
      'cast': function () { WS.cast(gal, G, s.id, t); },
      'upcoming + truces': function () { WS.upcoming(gal, G, t); WS.truces(gal, G, t); },
      'recapLines': function () { WS.recapLines(gal, G, t, { heard: function () { return true; } }); },
      'chartLines': function () { WS.chartLines(gal, G, star, t); },
      'relayLines': function () { WS.relayLines(gal, G, star, t); },
      'lorePages (all heard)': function () { WS.lorePages(gal, G, t, function () { return true; }); },
      'letters (all, to year 6)': function () { WS.letters(gal, G, t); }
    };
    Object.keys(calls).forEach(function (k) { calls[k](0); console.log((k + '                              ').slice(0, 30) + ms(calls[k], 200).toFixed(3) + ' ms warm'); });
    var Gd = {}; W.addDeed(Gd, { t: Y, kind: 'relief', empire: s.att, v: 200 });
    console.log('after a new deed: index rebuilt             ' + ms(function () { WS.index(gal, Gd, t); }).toFixed(1) + ' ms');
  }
};
(what === 'all' ? Object.keys(SECT) : [what]).forEach(function (k) {
  if (!SECT[k]) { console.log('no section "' + k + '": ' + Object.keys(SECT).join(', ')); process.exit(1); }
  SECT[k]();
});
