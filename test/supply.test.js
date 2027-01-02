/* supply.test.js - a war's supply as four lines a side (2027-01-01).
 *
 *     node test/supply.test.js
 */
'use strict';
global.window = global;
var path = require('path'), S = path.join(__dirname, '..', 'src') + '/';
['vec3', 'rng', 'slipspace', 'kepler', 'mining', 'economy', 'generate'].forEach(function (m) { require(S + m + '.js'); });
var Eco = global.Economy, Gen = global.Gen, Galaxy = require(S + 'galaxy.js'), Wars = require(S + 'wars.js'), F = require(S + 'warfront.js'), Wk = require(S + 'works.js');
var pass = 0, fail = 0, DAY = 86400;
function ok(c, m) { if (c) { pass++; } else { fail++; console.log('FAIL  ' + m); } }

/* The history as it was before there were lines, for every war in ten years. */
var gal = Galaxy.build('front0'), before = JSON.stringify(Wars.history(gal, { warDeeds: [] }, 10 * Wars.YEAR).wars);
var Su = require(S + 'supply.js');
Wars._reset();
var hist = Wars.history(gal, { warDeeds: [] }, 10 * Wars.YEAR).wars;
ok(JSON.stringify(hist) === before, 'a war nobody touches is the war the seed always had');

var w = hist[0], G = { t: w.t0 + 20 * DAY, warDeeds: [], galaxy: gal }, t = G.t;
function lines(side, at) { return Su.linesAt(gal, G, w, side, at === undefined ? G.t : at); }
function line(side, id, at) { return lines(side, at).filter(function (l) { return l.id === id; })[0]; }
function deed(side, id, act, v, at) { return Wars.addDeed(G, { t: at, kind: 'line', war: w.id, star: w.star, side: side, line: id, act: act, v: v }); }

/* ---- what is on the board --------------------------------------------------- */
[w.att, w.def].forEach(function (s) {
  var l = lines(s);
  ok(l.length === 4 && l.every(function (x) { return x.days >= 0 && x.days <= Su.CAP && /^(open|thin|cut|starved)$/.test(x.how); }), 'four lines a side, each open, thin or cut, with days left');
  ok(l.every(function (x) { return x.from && x.from.name; }), 'and each runs from a station with a name');
  ok(l.every(function (x) {
    var st = gal.stars.filter(function (q) { return q.id === x.from.star; })[0], sys = Gen.generateSystem(st.seed, Galaxy.systemOpts(gal, st)), p = sys.byId[x.from.port];
    var role = Su.LINES.filter(function (q) { return q.id === x.id; })[0].role;
    return p && p.name === x.from.name && !p.classified && (role ? p.forceRole === role : p.market.rows.hydrogen.exporter) && Wars.ownerAt(gal, G, st.id, w.t0) === s;
  }), 'which is really there, in that side\'s space, and makes the thing');
});
var needy = Su.LINE_OF[F.needs(gal, w.att)];
ok(line(w.att, needy, w.t0).days * 2 === Su.LINES.filter(function (l) { return l.id === needy; })[0].start, 'a side starts with half as much of what it is shortest of');
ok(JSON.stringify(lines(w.att)) === JSON.stringify((Su._reset(), lines(w.att))), 'and a reload finds the same board');

/* ---- a cut ------------------------------------------------------------------ */
/* (One that is open, and that nobody is about to raid.) */
var pick = null;
[w.def, w.att].forEach(function (s) { lines(s).forEach(function (l) { if (!pick && l.how === 'open' && !l.raid) pick = { side: s, id: l.id }; }); });
var sd = pick.side, id = pick.id, was = line(sd, id), t1 = t + 3600, sgn = sd === w.def ? 1 : -1;
deed(sd, id, 'deny', Math.max(1, Math.round(was.days) - 5), t1); deed(sd, id, 'cut', 1, t1 + 60); G.t = t1 + 120;
var now = line(sd, id);
ok(now.how === 'cut' && now.back === Su.SWITCH_D && now.from.name === was.from.name && now.next && now.next.name !== was.from.name, 'a cut line names what was lost, what replaces it, and two weeks to get there');
ok(Math.abs(line(sd, id, t - DAY).days - was.days) <= 1, 'and the days before it are as they were');
var late = line(sd, id, t1 + 10 * DAY), back = line(sd, id, t1 + 15 * DAY);
ok(late.days < now.days && back.how !== 'cut' && back.from.name === now.next.name, 'it runs down while it is cut, and opens from the next works back');
ok(sgn * Su.shift(gal, w, G.warDeeds) > 0, 'running dry tells against the side it happened to (' + Su.shift(gal, w, G.warDeeds).toFixed(3) + ')');
var w2 = Wars.history(gal, G, 10 * Wars.YEAR).wars.filter(function (x) { return x.id === w.id; })[0];
ok(Math.abs(w2.shift - Math.max(-Wars.ODDS_CAP, Math.min(Wars.ODDS_CAP, Su.shift(gal, w, G.warDeeds)))) < 1e-9, 'and that is what the war\'s odds are moved by');
var dry = Su.dryOf(gal, G, w, sd);
ok(dry && dry[Su.LINES.filter(function (l) { return l.id === id; })[0].goods[0]] && dry[Su.LINES.filter(function (l) { return l.id === id; })[0].goods[0]][0][0] > t1 && dry[Su.LINES.filter(function (l) { return l.id === id; })[0].goods[0]][0][1] > dry[Su.LINES.filter(function (l) { return l.id === id; })[0].goods[0]][0][0], 'the days it is dry are known to the prices');

/* No motors, no missiles. */
(function () {
  var G0 = G.warDeeds; G.warDeeds = [];
  var d = w.t0 + 5 * DAY;
  deed(w.att, 'motors', 'deny', 60, d); deed(w.att, 'motors', 'cut', 1, d + 1);
  ok(lines(w.att, d + 3 * DAY).filter(function (l) { return l.id === 'missiles'; })[0].how === 'starved', 'an arsenal with no motors stops');
  var n = lines(w.att, d + 9 * DAY).filter(function (l) { return l.id === 'motors'; })[0];
  ok(n.neutral && n.neutral.who !== w.att && n.neutral.who !== w.def && n.neutral.from, 'a week dry, somebody outside the war sells to them, from a named place');
  G.warDeeds = G0;
})();

/* Dated: a deed after the war is over moves nothing in it. */
(function () {
  var G0 = G.warDeeds; G.warDeeds = [];
  deed(w.def, 'fuel', 'deny', 60, w.t1 + DAY); deed(w.def, 'fuel', 'cut', 1, w.t1 + DAY);
  var r = Wars.history(gal, G, 10 * Wars.YEAR).wars.filter(function (x) { return x.id === w.id; })[0];
  ok(r.won === w.won && !r.shift, 'a war that is over cannot be starved');
  G.warDeeds = G0;
})();

/* ---- by trading, as the game does it ---------------------------------------- */
(function () {
  G.warDeeds = []; G.warWork = {}; G.t = t;
  var l = line(w.def, 'missiles'), st = gal.stars.filter(function (q) { return q.id === l.from.star; })[0];
  var sys = Gen.generateSystem(st.seed, Galaxy.systemOpts(gal, st));
  G.here = st; G.sys = sys; F.apply(gal, G, sys, st, t, true);
  ok(F.here(sys, t) && F.here(sys, t).side === w.def, '(the arsenal\'s own system is at war)');
  var r1 = F.supplied(gal, G, sys, 'munitions', -12, t);
  ok(!(r1 && r1.line) && line(w.def, 'missiles').how === 'open' && line(w.def, 'missiles').days < l.days - 1.5, 'buying some of an arsenal\'s run costs them days');
  var r2 = F.supplied(gal, G, sys, 'munitions', -10, t + 60);
  ok(r2 && r2.line && r2.line.act === 'cut' && /cut .* missiles line/.test(F.word(gal, r2)), 'buying it out cuts the line, and you are told');
  G.t = t + 120;
  ok(line(w.def, 'missiles').how === 'cut', 'and the board says so');
  var r3 = F.supplied(gal, G, sys, 'munitions', 22, t + 180);
  G.t = t + 240;
  ok(r3 && r3.line && r3.line.act === 'open' && line(w.def, 'missiles').how === 'open', 'selling them a load opens it again');
  var other = gal.stars.filter(function (q) { return q.factionId && q.id !== st.id && Wars.ownerAt(gal, G, q.id, t) === w.def; })[0], so = Gen.generateSystem(other.seed, Galaxy.systemOpts(gal, other));
  G.here = other; G.sys = so; F.apply(gal, G, so, other, t, true);
  var n = G.warDeeds.length;
  F.supplied(gal, G, so, 'munitions', -40, t + 300);
  ok(!G.warDeeds.slice(n).some(function (e) { return e.act === 'cut'; }) && G.warDeeds.slice(n).some(function (e) { return e.act === 'deny'; }), 'anywhere else it costs them days and cuts nothing');
})();

/* ---- their move, and stopping it -------------------------------------------- */
(function () {
  G.warDeeds = [];
  var r = Su._replay(gal, w, []), m = r.moves.filter(function (x) { return x.came === 'cut' || x.came === 'thin'; })[0];
  ok(r.moves.length > 1 && r.moves.every(function (x) { return x.at - x.word === 10; }), 'each side moves against the other, and word of it comes ten days before');
  var at = w.t0 + (m.word + 3) * DAY + 60, l = Su.linesAt(gal, G, w, m.on, at).filter(function (x) { return x.id === m.line; })[0];
  ok(l.raid && l.raid.by === m.by && l.raid.days === 7, 'the board says who, which line and how soon');
  var star = gal.stars.filter(function (q) { return q.id === l.from.star; })[0];
  ok(Su.fought(gal, G, gal.stars.filter(function (q) { return q.id !== star.id; })[0], { kind: 'pirate' }, at) === null, 'a pirate shot somewhere else saves nothing');
  var g = Su.fought(gal, G, star, { kind: 'pirate' }, at);
  ok(g && g.act === 'guard' && /is off/.test(Su.word(gal, g)), 'one shot where they were coming does');
  ok(Su._replay(gal, w, G.warDeeds).moves.filter(function (x) { return x.by === m.by && x.at === m.at; })[0].came === 'guarded', 'and the raid comes to nothing');
  ok(Su.fought(gal, G, star, { kind: 'pirate' }, at + 60) === null, 'once');
})();

/* ---- news -------------------------------------------------------------------- */
(function () {
  G.warDeeds = []; Su._reset();
  ok(Su.news(gal, G, t, [w.id]).length === 0, 'the first look after a load says nothing');
  deed(w.def, 'parts', 'cut', 1, t + 60);
  var n = Su.news(gal, G, t + 120, [w.id]);
  ok(n.length === 1 && /parts line .* is cut/.test(n[0]), 'then what has changed, once (' + n[0] + ')');
  ok(Su.news(gal, G, t + 180, [w.id]).length === 0, 'and not again');
})();

/* ---- the rules ---------------------------------------------------------------- */
ok(Su.rules({}) === 'lines' && Su.rules({ warRules: 'tonnes' }) === 'tonnes' && Su.rules({ warRules: 'x' }) === 'lines', 'supply lines unless the career says otherwise');
ok(Su.RULES.map(function (r) { return r.name; }).join() === 'Headlines,Supply lines,Quartermaster', 'three to choose from');
(function () {
  var st = { star: w.star, rules: undefined, books: { works: { arsenal: 2 } }, lines: { arsenal: { feed: { motors: 6, alloys: 3.5, chips: 0.5 }, out: 1, at: 0 } } };
  var g = { warRules: 'tonnes', galaxy: gal, t: 2 * DAY };
  ok(Wk.follow(g, st, 0) && st.rules === 'tonnes' && !Wk.follow(g, st, 0), 'a works runs under the career\'s rules');
  ok(Math.abs(Wk.lineAt(st, 'arsenal', 2 * DAY, g).out - 5) < 1e-6, 'quartermaster: out of its bins');
  g.warRules = 'lines'; Wk.follow(g, st, 2 * DAY);
  ok(Math.abs(st.lines.arsenal.out - 5) < 1e-6 && Math.abs(Wk.lineAt(st, 'arsenal', 12 * DAY, g).out - 25) < 1e-6, 'supply lines: what was made stays made, and it runs on with nothing in its bins');
  g.warRules = 'headlines'; Wk.follow(g, st, 12 * DAY);
  ok(Math.abs(Wk.lineAt(st, 'arsenal', 50 * DAY, g).out - 25) < 1e-6 && Wk.soldWeek(st) > 0, 'headlines: nothing more to fetch, and ' + Wk.soldWeek(st) + ' cr a week instead');
  /* In a war, a works of yours waits for its line. */
  var gw = { warRules: 'lines', galaxy: gal, warDeeds: [] }, own = { star: w.star, rules: 'lines', books: { works: { arsenal: 2 } }, lines: { arsenal: { feed: {}, out: 0, at: w.t0 } } };
  var side = Wars.ownerAt(gal, gw, w.star, w.t0), full = Wk.lineAt(own, 'arsenal', w.t0 + 14 * DAY, gw).out;
  Wars.addDeed(gw, { t: w.t0 + 60, kind: 'line', war: w.id, star: w.star, side: side, line: 'motors', act: 'deny', v: 60 });
  Wars.addDeed(gw, { t: w.t0 + 61, kind: 'line', war: w.id, star: w.star, side: side, line: 'motors', act: 'cut', v: 1 });
  ok(Wk.lineAt(own, 'arsenal', w.t0 + 14 * DAY, gw).out < full * 0.3, 'and a works of yours stops while the line that feeds it is dry');
})();

console.log(pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
