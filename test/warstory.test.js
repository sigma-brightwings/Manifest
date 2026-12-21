/* warstory.test.js - wars with faces: the pure engine (2026-12-20).
 *
 *     node test/warstory.test.js
 *
 * docs/superpowers/specs/2026-12-19-wars-with-faces-design.md. What this
 * holds:
 *   - THE DESIGN'S NUMBERS, re-measured on 20 seeds and pinned: hunger at
 *     least five months before an empire's first war (median 9) and never
 *     before month 9; the eve at least three (median 5); the rulers
 *     in-laws in nine wars of ten; the old war over a star nobody else's
 *     old war was over, ended with today's borders. A change to wars.js or
 *     houses.js that moves one of these fails HERE, with the number.
 *   - SEED + CLOCK: the same stories, people and letters every time.
 *   - the beats in order; the two regimes; the truce as a date;
 *   - the cast: one commander until a war is lost; kin of the right houses;
 *   - news with an age: later the further, never stopping, an hour a hop
 *     by relay, less said the further it came;
 *   - the words: nothing unfilled, the nearest thing first, the old war on
 *     day one, and a war the player has not heard of not in the lore;
 *   - letters with stable ids, each delivered once;
 *   - a deed through Warstory.deed and Wars.addDeed moves the war and is
 *     remembered by the right houses.
 * Layout and tone are not testable: the lines have to be read. */
global.window = global.window || global;
var path = require('path'), fs = require('fs');
var S = path.join(__dirname, '..', 'src') + '/';
['vec3', 'rng', 'kepler', 'economy', 'generate'].forEach(function (m) { require(S + m + '.js'); });
var Galaxy = require(S + 'galaxy.js');
require(S + 'tradingfirm.js');
var W = require(S + 'wars.js'), H = require(S + 'houses.js'), WS = require(S + 'warstory.js');
var Y = W.YEAR, M = W.MONTH, DAY = 86400;

var pass = 0, fail = 0;
function check(n, c, d) {
  if (c) { pass++; console.log('  ok   ' + n + (d ? '   ' + d : '')); }
  else { fail++; console.log('  FAIL  ' + n + (d ? '   ' + d : '')); }
}
function q(a, p) { a = a.slice().sort(function (x, y) { return x - y; }); return a[Math.min(a.length - 1, Math.floor(p * a.length))]; }
function hash01(s) { var h = 2166136261 >>> 0; for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; } h ^= h >>> 13; h = Math.imul(h, 0x5bd1e995) >>> 0; h ^= h >>> 15; return (h >>> 0) / 4294967296; }

console.log('--- the design\'s numbers, on 20 seeds ---');
var SEEDS = ['kawartha', 'driftwood', 'manifest', 'beaverton', 'alpha', 'halden', 'orrery', 'tallyman', 'sydorai', 'wren',
             's11', 's12', 's13', 's14', 's15', 's16', 's17', 's18', 's19', 's20'];
var hung = [], eve = [], habs = [], labs = [], lbef = [], lgal = [], quota = 0, firsts = 0, nw = 0, inlaw = 0, flip = 0, bad = [], olds = 0, oldAgo = [], oldDup = 0, oldNotWinners = 0, oldPairs = 0,
    reach = 0, reachOf = 0, lateEve = 0, later = 0, sameHD = 0, unfilled = [], firstOld = 0;
SEEDS.forEach(function (seed) {
  var gal = Galaxy.build(seed), G = {}, ix = WS.index(gal, G, 8 * Y), sum = W.summaries(gal);
  var rul = {}; H.list(gal).forEach(function (x) { if (x.ruling) rul[x.powerId] = x.id; });
  ix.list.forEach(function (s) {
    if (s.t0 > 10 * Y) return;
    nw++;
    if (!(s.lean <= s.hunger && s.hunger <= s.eve && s.eve <= s.t0 && s.t0 < s.t1)) bad.push(seed + ' ' + s.id);
    if (H.ties(gal, rul[s.att], s.t0).some(function (x) { return x.houseId === rul[s.def]; })) inlaw++;
    if (Math.abs(hash01(gal.seed + '|win|' + s.id) - s.war.odds) < W.ODDS_CAP) flip++;
    if (s.regime === 'pressure') { hung.push(Math.round((s.t0 - s.hunger) / M)); eve.push(Math.round((s.t0 - s.eve) / M)); habs.push(Math.round(s.hunger / M));
      labs.push(Math.round(s.lean / M)); lbef.push(Math.round((s.hunger - s.lean) / M)); }
    else { later++; if (s.lean !== s.prev.t1 || Math.abs((s.hunger - s.lean) - WS.LEAN_TRUCE_M * M) > 1 || Math.abs((s.t0 - s.eve) - 3 * M) > 1) lateEve++; }
  });
  var fl = ix.list.filter(function (s) { return s.regime === 'pressure'; });
  if (fl.length) lgal.push(Math.round(Math.min.apply(null, fl.map(function (s) { return s.lean; })) / M));
  /* The quota letter: one a first war, dated the day lean begins, none for a truce. */
  var ql = WS.letters(gal, G, 8 * Y).filter(function (l) { return l.kind === 'quota'; });
  firsts += fl.filter(function (s) { return s.lean <= 8 * Y && s.lean < s.hunger; }).length; quota += ql.length;
  ql.forEach(function (l) { if (!fl.some(function (s) { return s.lean === l.t; })) unfilled.push(seed + ' quota letter off its day: ' + l.subject); });
  sum.empires.forEach(function (e) { var r = WS.roles(gal, e); if (r.hawk.id === r.dove.id) sameHD++; });
  /* The old war: one a pair of rivals, a star each, and the winner holds it today. */
  var os = WS.oldWars(gal), stars = {}, pairs = 0;
  sum.empires.forEach(function (a, i) { sum.empires.slice(i + 1).forEach(function (b) { if (gal.rivals[a] && gal.rivals[a][b]) pairs++; }); });
  oldPairs += pairs; olds += os.length;
  os.forEach(function (o) {
    oldAgo.push(-o.t1 / Y);
    if (stars[o.star]) oldDup++; stars[o.star] = 1;
    if (sum.byId[o.star].empire !== o.winner) oldNotWinners++;
    [o.name, o.treaty, o.cost, o.grudge, o.commander.name, o.governor.name, WS.lorePage(gal, G, o.id, 0).prose].forEach(function (x) { if (!x || /[{}]|undefined|null/.test(x)) unfilled.push(seed + ': ' + x); });
  });
  if (ix.list.length && stars[ix.list[0].star]) firstOld++;
  /* News never stops: from the first contested star to every settled star. */
  if (ix.list.length) { var sp = WS.spread(gal, ix.list[0].star);
    gal.stars.forEach(function (st) { if (st.exotic === 'mag') return; reachOf++; if (sp[st.id] && isFinite(sp[st.id].t)) reach++; }); }
  /* Every dock, a few dates, nothing unfilled. */
  [0, 0.9 * Y, 2.5 * Y, 5 * Y].forEach(function (t) {
    for (var i = 0; i < gal.stars.length; i += 23) {
      var st = gal.stars[i], d = WS.dockLine(gal, G, st.id, t);
      if (d && (/[{}]|undefined|null|NaN/.test(d) || d.charAt(0) !== d.charAt(0).toUpperCase())) unfilled.push(seed + ' dock: ' + d);
      var sy = st.factionId ? WS.says(gal, G, { key: 'p' + i, empire: st.factionId, star: st.id }, t) : null;
      if (sy && /[{}]|undefined|null|NaN/.test(sy)) unfilled.push(seed + ' says: ' + sy);
    }
  });
  W._reset();
});
check('the beats are in order in every war', bad.length === 0, nw + ' wars' + (bad.length ? '; ' + bad.slice(0, 3).join(', ') : ''));
check('hunger at least five months before an empire\'s first war, median nine', q(hung, 0) >= 5 && q(hung, 0.5) >= 8 && q(hung, 0.5) <= 10,
      'min ' + q(hung, 0) + ', median ' + q(hung, 0.5) + ', max ' + q(hung, 1) + ' over ' + hung.length + ' first wars');
check('and nobody is hungry before month nine', q(habs, 0) >= 9, 'earliest month ' + q(habs, 0) + ', median ' + q(habs, 0.5));
/* Lean years, the first of the six beats (Astra, 2026-12-21: "Earlier 'lean
 * years' stage matches reality."). 45% of the line, as measured on 24 seeds:
 * month 5 to 12 (median 9), 3 to 10 months before hunger (median 6), and the
 * first lean empire in a galaxy at month 5 to 7. */
check('lean years begin between month five and twelve, median nine', q(labs, 0) >= 5 && q(labs, 1) <= 12 && q(labs, 0.5) >= 8 && q(labs, 0.5) <= 10,
      'min ' + q(labs, 0) + ', median ' + q(labs, 0.5) + ', max ' + q(labs, 1));
check('at least three months before hunger, median six', q(lbef, 0) >= 3 && q(lbef, 0.5) >= 5 && q(lbef, 0.5) <= 7, 'min ' + q(lbef, 0) + ', median ' + q(lbef, 0.5) + ', max ' + q(lbef, 1));
check('and some empire in every galaxy is lean by month seven', lgal.length === SEEDS.length && q(lgal, 0) >= 5 && q(lgal, 1) <= 7, 'month ' + q(lgal, 0) + ' to ' + q(lgal, 1));
check('one quota letter a first war, none for a truce', quota === firsts && quota > 30, quota + ' letters, ' + firsts + ' first wars');
check('the eve at least three months before, median five', q(eve, 0) >= 3 && q(eve, 0.5) >= 4 && q(eve, 0.5) <= 6, 'min ' + q(eve, 0) + ', median ' + q(eve, 0.5));
check('every later war: lean is the truce\'s first four months, the eve its last three', later > 100 && lateEve === 0, later + ' later wars, ' + lateEve + ' off');
check('the rulers are in-laws in nine wars of ten', inlaw / nw > 0.82 && inlaw / nw < 0.95, (100 * inlaw / nw).toFixed(1) + '% of ' + nw);
check('a push of ODDS_CAP could change about a quarter of results, never most', flip / nw > 0.2 && flip / nw < 0.34, (100 * flip / nw).toFixed(1) + '% at ' + W.ODDS_CAP);
check('every empire has a hawk and a dove, and they are two houses', sameHD === 0);
check('an old war for every pair of rivals', olds === oldPairs && olds >= SEEDS.length, olds + ' over ' + SEEDS.length + ' galaxies');
check('each over its own star, which the winner holds today', oldDup === 0 && oldNotWinners === 0, oldDup + ' shared, ' + oldNotWinners + ' not the winner\'s');
check('some years before the game, within living memory', q(oldAgo, 0) >= 2 && q(oldAgo, 1) <= 45, q(oldAgo, 0).toFixed(1) + ' to ' + q(oldAgo, 1).toFixed(1) + ' years, median ' + q(oldAgo, 0.5).toFixed(1));
check('the first new war is often over an old war\'s star', firstOld >= SEEDS.length / 4, firstOld + ' of ' + SEEDS.length + ' galaxies');
check('war news reaches every star there is', reach === reachOf, reach + ' of ' + reachOf);
check('no line anywhere has a hole in it', unfilled.length === 0, unfilled.slice(0, 4).join(' // '));

console.log('--- kawartha ---');
var gal = Galaxy.build('kawartha'), G = {}, T = 9 * Y;
var ix = WS.index(gal, G, T), sum = W.summaries(gal);
check('no Math.random anywhere in it', !/Math\.random/.test(fs.readFileSync(S + 'warstory.js', 'utf8')));
var snap = function () { return JSON.stringify(WS.index(gal, G, T).list.map(function (s) { var c = WS.cast(gal, G, s, T);
  return [s.id, s.hunger, s.eve, s.t0, s.t1, c.hawk.house.id, c.dove.house.id, c.commander.name, c.governor.name, c.envoy && c.envoy.name]; })) +
  JSON.stringify(WS.oldWars(gal)) + JSON.stringify(WS.letters(gal, G, T)); };
var one = snap(); W._reset(); WS._reset();
check('the same stories, people and letters every time', snap() === one);
ix = WS.index(gal, G, T);

console.log('--- beats ---');
var s1 = ix.list[0], s2 = ix.byEmp[s1.att][1];
check('an empire\'s first war comes by pressure, its next by date', s1.regime === 'pressure' && s2.regime === 'truce');
var seq = [s1.lean - DAY, s1.lean + DAY, s1.hunger + DAY, s1.eve + DAY, s1.t0 + DAY, s1.t1 + DAY, s1.t1 + 2 * M].map(function (t) { var b = WS.beatAt(gal, G, s1.att, t); return b ? b.beat : '-'; }).join(' ');
check('nothing, lean, hunger, the eve, the war, its end, and then the truce', seq === '- lean hunger eve war ' + (s1.war.won ? 'fall' : 'relief') + ' lean', seq + '   (the truce opens as the next war\'s lean)');
var bl = WS.beatAt(gal, G, s1.att, s1.lean + DAY), bt = WS.beatAt(gal, G, s2.att, s2.lean + 2 * M), bh = WS.beatAt(gal, G, s2.att, s2.hunger + DAY);
check('lean names no star and is not a truce the first time; after a war it is', bl.named === false && bl.truce === false && bt.beat === 'lean' && bt.truce === true && bh.beat === 'hunger' && bh.truce === true);
var cap1 = gal.factionById[s1.att].capitalId;
var dl = WS.dockLine(gal, G, cap1, s1.lean + 2 * M), jl = WS.chronicle(gal, G, s1.id, s1.hunger).filter(function (e) { return e.beat === 'lean'; });
check('lean is on the capital\'s dock and in the chronicle', !!dl && !/[{}]|undefined|null/.test(dl) && jl.length === 1 && !/[{}]|undefined/.test(jl[0].text), dl);
check('lean is in the recap and coming up', WS.recapLines(gal, G, s1.lean + DAY, { heard: function () { return true; } }).some(function (r) { return r.kind === 'lean' && r.war === s1.id; }) &&
      WS.upcoming(gal, G, s1.lean + DAY).some(function (u) { return u.id === s1.id && !u.named; }));
var here = WS.beatAt(gal, G, s1.star, s1.t0 + DAY), aft = WS.beatAt(gal, G, s1.star, s1.t1 + 3 * M);
check('at the star itself the war is here, and "after" stays', here && here.here && here.beat === 'war' && aft && aft.here && aft.beat === 'after');
check('nobody names the star while it is only hunger', WS.beatAt(gal, G, s1.att, s1.hunger + DAY).named === false && WS.beatAt(gal, G, s1.att, s1.eve + DAY).named === true);
var up = WS.upcoming(gal, G, s2.eve + DAY).filter(function (u) { return u.id === s2.id; })[0];
check('what is coming: the star, and the day when it is a truce running out', up && up.named && up.sure && up.star === s2.star && Math.abs(up['in'] - (s2.t0 - s2.eve - DAY)) < 2, up && up.starName + ' ' + up.when);
var up1 = WS.upcoming(gal, G, s1.eve + DAY).filter(function (u) { return u.id === s1.id; })[0];
check('a first war is only "roughly when"', up1 && !up1.sure && !/\d/.test(up1.when), up1 && up1.when);
check('nothing is coming on day one', WS.upcoming(gal, G, 0).length === 0);
var tr = WS.truces(gal, G, s1.t1 + 2 * M).filter(function (x) { return x.empire === s1.att; })[0];
check('the truce ends the day the next war begins', tr && tr.ends === s2.t0 && tr.last.id === s1.id && tr.next.id === s2.id, tr && WS.span(tr.left) + ' left');
check('an empire\'s mood before any of it', WS.mood(gal, G, s1.att, M).mood === 'quiet' && WS.mood(gal, G, s1.att, s1.hunger + DAY).mood !== 'quiet' && WS.mood(gal, G, s1.att, s1.lean + DAY).mood !== 'quiet');

console.log('--- the cast ---');
var byAtt = ix.byEmp[s1.att], changes = 0, wrong = 0;
for (var i = 1; i < byAtt.length; i++) {
  var a = WS.cast(gal, G, byAtt[i - 1], T).commander.name, b = WS.cast(gal, G, byAtt[i], T).commander.name;
  if ((a !== b) !== !byAtt[i - 1].war.won) wrong++;
  if (a !== b) changes++;
}
check('one commander until a war is lost, then another', wrong === 0 && changes > 0, changes + ' replaced over ' + byAtt.length + ' wars');
var lostS = byAtt.filter(function (s, i) { return i > 0 && !byAtt[i - 1].war.won; })[0], cL = lostS && WS.cast(gal, G, lostS, T);
check('and what became of the one who lost is a line', !!(cL && cL.replaced && cL.replaced.line.indexOf(cL.replaced.who.name) === 0 && cL.replaced.who.name !== cL.commander.name), cL && cL.replaced && cL.replaced.line);
var c1 = WS.cast(gal, G, s1, T), byHouse = {}; H.list(gal).forEach(function (h) { byHouse[h.id] = h; });
check('the commander is the hawk\'s kin, the governor the defender\'s', c1.commander.houseId === c1.hawk.house.id &&
      W.empireOf(gal, byHouse[c1.governor.houseId].powerId) === s1.def && c1.hawk.house.powerId === s1.att && c1.dove.house.powerId === s1.att);
check('named the way their house names people', c1.commander.name.indexOf(c1.hawk.house.surname) >= 0 && c1.governor.name.indexOf(byHouse[c1.governor.houseId].surname) >= 0,
      c1.commander.name + '; ' + c1.governor.name);
check('the hawk wants what a war serves more than the dove does', c1.hawk.temper.want.war > c1.dove.temper.want.war, c1.hawk.temper.want.id + ' / ' + c1.dove.temper.want.id);
var withEnvoy = ix.list.filter(function (s) { return WS.cast(gal, G, s, T).envoy; });
var env = withEnvoy.length ? WS.cast(gal, G, withEnvoy[0], T) : null;
check('the envoy was born to one ruling house and sits at the other', !!env && [env.attRuler.house.id, env.defRuler.house.id].sort().join() === [env.envoy.home, env.envoy.court].sort().join(),
      env && env.envoy.name + ', ' + withEnvoy.length + ' of ' + ix.list.length + ' wars');
var creeds = sum.empires.map(function (e) { return WS.creed(gal, e); });
check('each empire says what it is for, and no two say the same', creeds.every(function (c) { return c && c.length > 10; }) && new Set(creeds).size === creeds.length, creeds.join(' | '));
var tl = WS.temperLine(gal, c1.hawk.house.id);
check('a house in a sentence', /wants .*, fears /.test(tl), tl);

console.log('--- battlegrounds ---');
var counts = {}; ix.list.forEach(function (s) { counts[s.star] = (counts[s.star] || 0) + 1; });
var hot = Object.keys(counts).sort(function (a, b) { return counts[b] - counts[a]; })[0], hotS = ix.byStar[hot];
var bg = WS.battleground(gal, G, hot, T), lastHot = hotS.filter(function (s) { return s.t0 <= T; }).pop();
check('a star keeps count of its wars', bg.count === hotS.filter(function (s) { return s.t0 <= T; }).length + (bg.old ? 1 : 0) && bg.count >= 2, bg.name + ': ' + bg.count);
check('and the war is called by its number', bg.count >= 3 && WS.warName(gal, G, lastHot) === 'the ' + WS.ord(bg.count) + ' war for ' + bg.name &&
      WS.warName(gal, G, hotS[0]) === 'the ' + (bg.old ? 'second ' : '') + 'war for ' + bg.name, WS.warName(gal, G, lastHot));
var oldStar = WS.oldWars(gal)[0];
check('the old war counts: the next one there is the second', WS.battleground(gal, G, oldStar.star, 0).count === 1 && WS.battleground(gal, G, oldStar.star, 0).both);

console.log('--- the old war ---');
var o = WS.oldWars(gal)[0];
check('dated, with a name, a treaty and people', o.t1 < 0 && o.t0 < o.t1 && /^the /.test(o.name) && /^the /.test(o.treaty) && !!o.commander.name && !!o.governor.name,
      o.name + ', ' + (-o.t1 / Y).toFixed(1) + ' y ago, ' + o.treaty + '; ' + o.commander.name + ' / ' + o.governor.name);
check('signed by whoever headed each house that year', o.signed.winner.name === H.at(gal, o.houses.winner.id, o.t1).head.name && o.signed.loser.name === H.at(gal, o.houses.loser.id, o.t1).head.name);
var wedded = [];
SEEDS.slice(0, 6).forEach(function (seed) { var g2 = Galaxy.build(seed); WS.oldWars(g2).forEach(function (x) { if (x.wedding) wedded.push([g2, x]); }); });
check('where a wedding sealed it, it is one the family page already has, after the war', wedded.length > 0 && wedded.every(function (p) {
  var x = p[1], w = x.wedding; return w.t > x.t1 && w.t < 0 && H.weddings(p[0], w.of).some(function (m) { return m.t === w.t && m.mate.houseId === w.into && m.name === w.who; }); }),
  wedded.length + ' weddings on six seeds');
W._reset(); ix = WS.index(gal, G, T);
var vets = 0, young = 0, n = 400;
for (i = 0; i < n; i++) { if (WS.veteran(gal, { key: 'v' + i, empire: o.winner, age: 70 }, 0)) vets++; if (WS.veteran(gal, { key: 'v' + i, empire: o.winner, age: 20 }, 0)) young++; }
check('people old enough were in it, and nobody who was a child', vets > n / 5 && young === 0, vets + ' of ' + n + ' at seventy');
var anyVet = null; for (i = 0; i < n && !anyVet; i++) anyVet = WS.veteran(gal, { key: 'v' + i, empire: o.loser, age: 70 }, 0);
check('and say where they were', !!anyVet && /^I was /.test(WS.oldWarSays(gal, { key: 'v' + (i - 1), empire: o.loser, age: 70 }, 0)), WS.oldWarSays(gal, { key: 'v' + (i - 1), empire: o.loser, age: 70 }, 0));
var said = {}, st0 = sum.list.filter(function (r) { return r.empire === o.loser; })[5];
['winner', 'loser'].forEach(function (k) { said[k] = WS.oldWarSays(gal, { key: 'nobody', empire: o[k], star: st0.id }, 0, { about: null }); });
check('the two sides do not tell it alike', said.winner !== said.loser, said.winner + ' // ' + said.loser);
check('why the rulers were married off can be asked', WS.oldWarSays(gal, { key: 'x', empire: o.winner }, 0, { about: 'wedding' }).length > 20, WS.oldWarSays(gal, { key: 'x', empire: o.winner }, 0, { about: 'wedding' }));
check('on day one every settled dock has the old war to talk about', sum.list.filter(function (r) { return r.empire; }).every(function (r) { var d = WS.dockNews(gal, G, r.id, 0); return d && d.kind === 'old'; }),
      WS.dockLine(gal, G, o.star, 0));
check('the day it ended is kept', (function () { var d = WS.dockNews(gal, G, o.star, o.t1 + 20 * Y); return d && /years today/.test(d.text); })(), WS.dockLine(gal, G, o.star, o.t1 + 20 * Y));
check('and a port can be told to keep quiet about it some months', (function () { var q = 0; sum.list.slice(0, 80).forEach(function (r) { if (r.empire && !WS.dockNews(gal, G, r.id, 0, { quiet: 0.5 })) q++; }); return q > 10 && q < 70; })());

console.log('--- news with an age ---');
var war = ix.list[1], tw = war.t0 + 20 * DAY, sp = WS.spread(gal, war.star);
var settled = sum.list.filter(function (r) { return r.empire && r.id !== war.star && sp[r.id]; }).sort(function (a, b) { return sp[a.id].t - sp[b.id].t; });
var nearSt = settled[0], farSt = settled[settled.length - 1];
function about(starId, t, opts) { return WS.newsAt(gal, G, starId, t, opts).filter(function (x) { return x.id === war.id; })[0]; }
var nN = about(nearSt.id, tw), nF = about(farSt.id, tw);
check('the next star over knows it is a war; the far end is still on the eve', nN && nN.beat === 'war' && nF && nF.beat !== 'war' && nF.stale,
      'near ' + (nN.age / DAY).toFixed(1) + ' d: ' + nN.beat + '; far ' + (nF.age / DAY).toFixed(1) + ' d: ' + nF.beat);
check('what a port knows is how things stood when the news left', nN.asOf === tw - nN.age && nF.beat === WS.beatOf(war, nF.asOf) );
check('at rumour\'s speed: seven hours a light year and a day\'s wait a hop', (function () { var r = WS.roads(gal).links[war.star], k = Object.keys(r)[0];
  return Math.abs(sp[k].t - Math.min.apply(0, Object.keys(r).map(function (id) { return id === k ? r[id] * 7 * 3600 + DAY : Infinity; }))) < 1 || sp[k].t <= r[k] * 7 * 3600 + DAY; })());
check('it never stops: the far end hears in the end', about(farSt.id, war.t0 + sp[farSt.id].t + DAY).beat === 'war', (sp[farSt.id].t / DAY).toFixed(0) + ' days, ' + sp[farSt.id].hops + ' hops');
check('and loses detail on the way', nN.detail === 3 && nF.detail < nN.detail, 'near ' + nN.detail + ', far ' + nF.detail);
var rF = about(farSt.id, tw, { relay: true });
check('by relay it is an hour a hop, and nothing is lost', rF.via === 'relay' && rF.age === sp[farSt.id].hops * 3600 && rF.beat === 'war' && rF.detail === 3, (rF.age / 3600) + ' h');
check('the relay is the caller\'s to say: a chain that does not reach is ships', about(farSt.id, tw, { relay: function () { return false; } }).via === 'ships' &&
      about(farSt.id, tw, { relay: function () { return 3; } }).age === 3 * 3600);
check('the freshest news comes first', WS.newsAt(gal, G, farSt.id, 4 * Y).every(function (x, i, a) { return !i || a[i - 1].age <= x.age; }));
var Gh = {}, first = WS.hear(Gh, WS.newsAt(gal, Gh, nearSt.id, tw), tw, gal), again = WS.hear(Gh, WS.newsAt(gal, Gh, nearSt.id, tw), tw, gal);
check('hearing it marks it heard, once', first.length > 0 && again.length === 0 && WS.heard(Gh, war.id) && first.every(function (f) { return f.text && !/[{}]/.test(f.text); }), first.map(function (f) { return f.text; }).join(' / '));
var later2 = WS.hear(Gh, WS.newsAt(gal, Gh, nearSt.id, war.t1 + 2 * M), war.t1 + 2 * M, gal).filter(function (f) { return f.war === war.id; });
check('and a later beat is news again', later2.length === 1 && Gh.warsHeard[war.id].beat !== 'war', later2[0] && later2[0].text);

console.log('--- the words ---');
var dHere = WS.dockNews(gal, G, war.star, tw), cw = WS.cast(gal, G, war, tw);
check('at the star, the dock talks about the war on top of it, and names who', dHere.kind === 'here' && dHere.war === war.id && (dHere.text.indexOf(cw.commander.name) >= 0 || dHere.text.indexOf(cw.governor.name) >= 0), dHere.text);
var dFar = WS.dockNews(gal, G, farSt.id, war.t0 + sp[farSt.id].t + 5 * DAY);
check('one line at most, and a far port says how old its news is', typeof WS.dockLine(gal, G, farSt.id, tw) === 'string' && !!dFar, dFar && dFar.text);
check('the key changes when there is something new to say', WS.dockNews(gal, G, war.star, tw).key === WS.dockNews(gal, G, war.star, tw + DAY).key &&
      WS.dockNews(gal, G, war.star, tw).key !== WS.dockNews(gal, G, war.star, war.t1 + DAY).key);
var inAtt = sum.list.filter(function (r) { return r.empire === war.att && r.id !== war.star && sp[r.id] && sp[r.id].t < 15 * DAY; })[0] || sum.list.filter(function (r) { return r.empire === war.att; })[0];
var hawkSays = WS.says(gal, G, { key: 'h', empire: war.att, houseId: cw.hawk.house.id, star: inAtt.id }, war.t0 + 40 * DAY);
var doveSays = WS.says(gal, G, { key: 'd', empire: war.att, houseId: cw.dove.house.id, star: inAtt.id }, war.t0 + 40 * DAY);
var dockSays = WS.says(gal, G, { key: 'r', empire: war.def, star: war.star }, war.t0 + 40 * DAY);
check('the hawk, the dove and somebody on the dock say three different things', new Set([hawkSays, doveSays, dockSays]).size === 3, hawkSays + ' // ' + doveSays + ' // ' + dockSays);
check('the Syndicate has its own view', /price|navies|customs|cost/i.test(WS.says(gal, G, { key: 's', empire: 'outlaw', star: war.star }, war.t0 + 40 * DAY)));
check('the odds in words, low to high', WS.oddsWords(0.1) === 'nobody is betting on them' && WS.oddsWords(0.5) === 'even money' && WS.oddsWords(0.9) === 'a formality' &&
      [0.2, 0.35, 0.44, 0.5, 0.6, 0.7, 0.8].map(WS.oddsWords).filter(function (x, i, a) { return a.indexOf(x) === i; }).length === 7, WS.oddsLine(gal, G, war, tw));
var rec0 = WS.recapLines(gal, {}, 0), recN = WS.recapLines(gal, G, s2.eve + DAY, { heard: function () { return true; } });
check('the recap looks forward: on day one, the peace; later, the truce and its day', rec0.length === 1 && rec0[0].kind === 'old' && recN.some(function (l) { return l.kind === 'truce' && /truce ends in/.test(l.text); }) && recN.length <= 4,
      rec0[0].text + ' // ' + recN[0].text);
check('and says nothing of a war nobody told you about', WS.recapLines(gal, { warsHeard: {} }, s2.eve + DAY).every(function (l) { return l.kind === 'old'; }));
var ch = WS.chartLines(gal, G, war.star, tw);
check('the chart names the people behind the cross', ch.length >= 4 && ch.join('|').indexOf(cw.commander.name) >= 0 && ch.join('|').indexOf(cw.governor.name) >= 0, ch.join(' | '));
check('but not for a war you have not heard of', WS.chartLines(gal, { warsHeard: {} }, war.star, tw, { heard: {} }).every(function (l) { return l.indexOf(cw.commander.name) < 0; }));
var rl = WS.relayLines(gal, G, war.star, tw);
check('a call to the star\'s relay gives its own news, as of now', rl.length >= 1 && rl[0].indexOf(war.starName) === 0 && /blockade/.test(rl[0]), rl[0]);
check('and a quiet system says so', WS.relayLines(gal, G, nearSt.id, 0).join() === 'No war news on this relay.');
check('a war\'s own dated lines, in order', (function () { var c = WS.chronicle(gal, G, war.id, T); return c.length >= 3 && c.every(function (e, i) { return !i || c[i - 1].t <= e.t; }) && c[c.length - 1].t === war.t1; })(),
      WS.chronicle(gal, G, war.id, T).map(function (e) { return WS.dateWord(e.t) + ' ' + e.text; }).pop());

console.log('--- the lore ---');
check('a war you have not heard of has no page', WS.lorePage(gal, { warsHeard: {} }, war.id, T) === null);
var Gl = { warsHeard: {} }; Gl.warsHeard[war.id] = { t: tw, beat: 'war', d: 3 };
var pg = WS.lorePage(gal, Gl, war.id, T);
check('one you have heard of does, without an ending you were not told', !!pg && pg.group === 'wars' && !pg.specs.some(function (r) { return r[0] === 'Outcome'; }) && /not heard how it ended/.test(pg.prose), pg && pg.name + ': ' + pg.prose);
Gl.warsHeard[war.id].beat = 'after';
check('and with it once you were', WS.lorePage(gal, Gl, war.id, T).specs.some(function (r) { return r[0] === 'Outcome'; }));
Gl.warsHeard[war.id] = { t: tw, beat: 'war', d: 1 };
check('news that came a long way names nobody', WS.lorePage(gal, Gl, war.id, T).specs.length === 2 && JSON.stringify(WS.lorePage(gal, Gl, war.id, T)).indexOf(cw.commander.name) < 0);
var pages = WS.lorePages(gal, Gl, T);
check('the old wars are in it from the start, and only the wars heard of beside them', pages.length === WS.oldWars(gal).length + 1 && pages.every(function (p) { return p.id && p.name && p.prose && p.links.length >= 2; }));
check('or not, for powers you have never met', WS.lorePages(gal, Gl, T, null, { known: function () { return false; } }).length === 1);

console.log('--- letters ---');
var all = WS.letters(gal, G, T), ids = all.map(function (l) { return l.id; });
check('letters are plain, whole and in order', all.length > 20 && all.every(function (l, i) { return l.id && isFinite(l.t) && l.from && l.place && l.subject && l.body.length && l.kind && !/[{}]|undefined/.test(l.from + l.subject + l.body.join(' ')) && (!i || all[i - 1].t <= l.t); }), all.length + ' by year nine');
check('every id is its own', new Set(ids).size === ids.length);
var got = [], tPrev = 0;
for (var tt = 40 * DAY; tt <= T; tt += 40 * DAY) { WS.dueLetters(gal, G, tPrev, tt).forEach(function (l) { got.push(l.id); }); tPrev = tt; }
WS.dueLetters(gal, G, tPrev, T).forEach(function (l) { got.push(l.id); });
check('asked for span by span, each arrives exactly once', got.slice().sort().join() === ids.slice().sort().join());
var notice = all.filter(function (l) { return l.id === 'war|' + s2.id + '|notice'; })[0];
check('a power gives notice when its truce is in its last three months', !!notice && notice.t === s2.eve && notice.kind === 'notice' && notice.body.join(' ').indexOf(WS.dateWord(s2.t0)) >= 0, notice && notice.from + ': ' + notice.subject);
var adv = all.filter(function (l) { return l.id === 'war|' + s1.id + '|advisory'; })[0];
check('before a first war it is the dove who writes', !!adv && adv.from.indexOf(WS.cast(gal, G, s1, T).dove.house.surname) >= 0, adv && adv.from + ': ' + adv.body[0]);
check('and nothing comes from powers that do not know you', WS.letters(gal, G, T, { known: function () { return false; } }).length === 0);
var endL = all.filter(function (l) { return l.war === war.id && (l.kind === 'proclamation' || l.kind === 'dispatch'); })[0];
check('the end of a war is a letter from whoever holds the star', !!endL && endL.t === war.t1 && (endL.kind === 'proclamation') === !!war.war.won, endL && endL.from);

console.log('--- a deed, and who remembers it ---');
var Gd = { t: s2.eve + 10 * DAY }, hasEnv = ix.list.filter(function (s) { return s.regime === 'truce' && WS.cast(gal, G, s, T).envoy; })[0] || s2;
Gd.t = hasEnv.eve + 10 * DAY;
var d1 = WS.deed(gal, Gd, hasEnv.id, 'envoy-delivered'), cd = WS.cast(gal, G, hasEnv, T);
check('carrying the envoy is a delay of one to three months, owed by the dove, held by the hawk', d1.kind === 'delay' && d1.v >= 1 && d1.v <= 3 && d1.owed === cd.dove.house.id && d1.grudge === cd.hawk.house.id && d1.v === WS.envoyDelay(gal, hasEnv.id), d1.v + ' months');
var r1 = W.addDeed(Gd, d1), moved = WS.story(gal, Gd, hasEnv.id, T);
check('and the war begins that much later, the same war', r1.ok && !!moved && Math.round((moved.t0 - hasEnv.t0) / M) === d1.v && moved.t1 - moved.t0 === hasEnv.t1 - hasEnv.t0, hasEnv.starName + ': month ' + Math.round(hasEnv.t0 / M) + ' -> ' + (moved && Math.round(moved.t0 / M)));
check('the truce everybody counts down is longer', WS.truces(gal, Gd, Gd.t).filter(function (x) { return x.empire === hasEnv.att; })[0].ends === moved.t0);
var stand = W.standingWith(Gd, cd.dove.house.id), stH = W.standingWith(Gd, cd.hawk.house.id);
check('the dove\'s house owes you; the hawk\'s holds it against you', stand.owes.length === 1 && stand.net === 1 && stH.against.length === 1 && stH.net === -1);
var dl = WS.letters(gal, Gd, T).filter(function (l) { return l.to === 'you'; });
check('and both write, some weeks on', dl.length === 2 && dl.some(function (l) { return l.kind === 'thanks' && l.from.indexOf(cd.dove.house.surname) >= 0; }) && dl.some(function (l) { return l.kind === 'grievance' && l.from.indexOf(cd.hawk.house.surname) >= 0; }) &&
      dl.every(function (l) { return l.t > Gd.t + 20 * DAY && !/[{}]/.test(l.body.join(' ')); }), dl.map(function (l) { return l.from + ': ' + l.body[0]; }).join(' // '));
check('a deed too late is refused, and says why', typeof WS.deed(gal, Gd, hasEnv.id, 'envoy-delivered', { t: moved.t0 + DAY }).refused === 'string' &&
      /over/.test(WS.deed(gal, Gd, hasEnv.id, 'report', { t: moved.t1 + DAY, side: hasEnv.att }).refused), WS.deed(gal, Gd, hasEnv.id, 'envoy-delivered', { t: moved.t0 + DAY }).refused);
var rp = WS.deed(gal, G, war.id, 'report', { t: war.t0 + DAY, side: war.def }), lie = WS.deed(gal, G, war.id, 'lie', { t: war.t0 + DAY, side: war.att });
check('a report moves the odds toward whoever receives it', rp.kind === 'odds' && rp.side === war.def && rp.v === WS.ODDS_STEP && rp.owed === cw.governor.houseId && rp.grudge === cw.hawk.house.id);
check('a lie moves them the same, and nobody owes for it', lie.kind === 'odds' && lie.v === rp.v && !lie.owed && lie.lied === cw.hawk.house.id);
check('a report to both moves nothing', WS.deed(gal, G, war.id, 'report-both', { t: war.t0 + DAY }).kind === 'deed' && /which/.test(WS.deed(gal, G, war.id, 'report', { t: war.t0 + DAY }).refused));
var Gv = {}; W.addDeed(Gv, WS.deed(gal, Gv, war.id, 'evacuated', { t: war.t0 + DAY, who: 'kin' }));
check('who you took out is remembered and moves no war', W.standingWith(Gv, cw.governor.houseId).owes.length === 1 &&
      JSON.stringify(W.history(gal, Gv, T).wars) === JSON.stringify(W.history(gal, {}, T).wars) && W.deedsFor(Gv, war.id).length === 1);

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
