/* wars.test.js - resource wars (claude/resource-wars.md).
 *
 *     node test/wars.test.js
 *
 * What this holds:
 *   - SEED + CLOCK: the same history every time; asking for year five
 *     directly gives what stepping there does;
 *   - THE TIMESCALE agreed with Astra: scarcity felt inside a year, no war
 *     in the first year, first wars in years two to three-ish, on three seeds;
 *   - wars only on a rival; a won war moves the star on its end date, not
 *     before; a lost one does not;
 *   - THE PLAYER COUNTS: corruption you leave behind raises chaos and brings
 *     the war sooner.
 */
global.window = global.window || global;
require('../src/vec3.js');
require('../src/rng.js');
require('../src/kepler.js');
require('../src/economy.js');
require('../src/generate.js');
var Galaxy = require('../src/galaxy.js');
var W = require('../src/wars.js');
/* The real bribe, not a record built by hand: the fault "the past stays
 * put" exists for was in how Combat wrote the record, and a test that
 * writes its own cannot see that. */
require('../src/sim.js');
var Combat = require('../src/combat.js');
var Y = W.YEAR;

var pass = 0, fail = 0;
function check(n, c, d) {
  if (c) { pass++; console.log('  ok   ' + n + (d ? '   ' + d : '')); }
  else { fail++; console.log('  FAIL  ' + n + (d ? '   ' + d : '')); }
}

var seeds = ['kawartha', 'driftwood', 'manifest'];
seeds.forEach(function (seed) {
  console.log('--- ' + seed + ' ---');
  var gal = Galaxy.build(seed);
  var h = W.history(gal, {}, 8 * Y);
  var first = h.wars.length ? h.wars[0].t0 / Y : Infinity;
  var st1 = W.stateAt(gal, {}, 1 * Y);
  var s1 = Object.keys(st1).map(function (e) { return st1[e].scarcity; });
  check('scarcity is felt inside a year', Math.min.apply(0, s1) > 0.3, s1.map(function (x) { return x.toFixed(2); }).join(' '));
  check('no war in the first year, the first by year three and a half', first >= 1 && first <= 3.5, 'first at ' + first.toFixed(2) + ' y');
  check('several by year eight', h.wars.length >= 5, h.wars.length + ' wars');
  check('only on rivals', h.wars.every(function (w) { return gal.rivals[w.att] && gal.rivals[w.att][w.def]; }));

  W._reset();
  var h2 = W.history(gal, {}, 8 * Y);
  check('the same seed gives the same wars', JSON.stringify(h2.wars) === JSON.stringify(h.wars));
  W._reset();
  W.history(gal, {}, 2 * Y);
  var h3 = W.history(gal, {}, 8 * Y);
  check('stepping there gives what asking directly does', JSON.stringify(h3.wars) === JSON.stringify(h.wars));

  var won = h.wars.filter(function (w) { return w.won; })[0];
  if (won) {
    var before = W.ownerAt(gal, {}, won.star, won.t1 - W.MONTH / 2);
    var after = W.ownerAt(gal, {}, won.star, won.t1 + 1);
    check('a won war moves the star on its end date', before === won.def && after === won.att,
          won.starName + ': ' + before + ' -> ' + after + ' at ' + (won.t1 / Y).toFixed(2) + ' y');
    check('and it is contested while it runs', !!W.contested(gal, {}, won.star, (won.t0 + won.t1) / 2) &&
          !W.contested(gal, {}, won.star, won.t1 + 1));
  }
  var lost = h.wars.filter(function (w) { return !w.won; })[0];
  if (lost) {
    check('a lost war leaves it where it was', W.ownerAt(gal, {}, lost.star, lost.t1 + 1) === W.ownerAt(gal, {}, lost.star, lost.t0 - 1));
  }

  if (seed === 'kawartha') {
    console.log('--- the player counts ---');
    var sum = W.summaries(gal);
    /* The cleanest empire, with a criminal career in a dozen of its systems. */
    var stA = W.stateAt(gal, {}, 1.5 * Y);
    var clean = Object.keys(stA).sort(function (a, b) { return stA[a].chaos - stA[b].chaos; })[0];
    var G = { corruptionShift: {} };
    sum.list.filter(function (r) { return r.empire === clean && !r.held; }).slice(0, 25).forEach(function (r) {
      G.corruptionShift[r.id] = { v: 60, t: 1.48 * Y };
    });
    var stB = W.stateAt(gal, G, 1.5 * Y);
    check('corruption you leave raises their chaos', stB[clean].chaos > stA[clean].chaos + 0.1,
          clean + ' chaos ' + stA[clean].chaos.toFixed(2) + ' -> ' + stB[clean].chaos.toFixed(2));
    var firstOf = function (hh) { var w = hh.wars.filter(function (x) { return x.att === clean; })[0]; return w ? w.t0 : Infinity; };
    var plain = firstOf(W.history(gal, {}, 8 * Y));
    G.corruptionShift = {};
    sum.list.filter(function (r) { return r.empire === clean && !r.held; }).forEach(function (r) {
      /* Recent: the shift halves every three weeks (Combat), so only
       * crime kept up near the decision moves it. */
      G.corruptionShift[r.id] = { v: 65, t: 1.95 * Y };
    });
    var pushed = firstOf(W.history(gal, G, 8 * Y));
    check('and brings their war sooner', pushed < plain, (plain / Y).toFixed(2) + ' y -> ' + (pushed / Y).toFixed(2) + ' y');

    /* THE PAST STAYS PUT (2026-12-19). Found while measuring for the
     * wars-with-faces design: a bribe was kept as ONE record a star,
     * {v, t}, the next bribe there overwrote it, and the history is
     * replayed from month 0 - so the first bribe's effect was gone from
     * every month before the second. On this seed a bribe in month 12
     * brought the first war forward four months, turned a win into a loss
     * and changed three wars; a bribe at year five put the unbribed
     * history back. A star that had changed hands changed back. */
    console.log('--- the past stays put ---');
    var att = h.wars[0].att, m0 = Math.round(h.wars[0].t0 / W.MONTH);
    var theirs = sum.list.filter(function (r) { return r.empire === att; });
    var bribeAll = function (Gp, t) {
      Gp.t = t;
      theirs.forEach(function (r) { Gp.here = { id: r.id }; Combat.bumpCorruption(Gp, 65); });
    };
    var early = function (Gp) {
      return W.history(gal, Gp, 8 * Y).wars.filter(function (w) { return w.t0 < 3 * Y; })
        .map(function (w) { return w.id + (w.won ? 'W' : 'L'); }).join(' ');
    };
    var unbribed = early({}), Gp = null, bribed = unbribed, mB = 0;
    for (var mm = m0 - 8; mm < m0 && bribed === unbribed; mm++) { Gp = {}; bribeAll(Gp, mm * W.MONTH); bribed = early(Gp); mB = mm; }
    check('a bribe before their first war changes how it goes', bribed !== unbribed, 'month ' + mB + ': ' + bribed);
    bribeAll(Gp, 5 * Y);
    check('and bribing again years later leaves the wars already fought alone', early(Gp) === bribed, early(Gp));

    /* A career saved before the log existed has only the one record a
     * star. It must read as it always did, and its first new bribe must
     * not wipe what that record did. */
    var Gold = { corruptionShift: {} };
    theirs.forEach(function (r) { Gold.corruptionShift[r.id] = { v: 65, t: mB * W.MONTH }; });
    check('an older save, one record a star, reads as it always did', early(Gold) === bribed);
    bribeAll(Gold, 5 * Y);
    check('and its first new bribe keeps what the old record did', early(Gold) === bribed, early(Gold));
    check('nobody who never bribed has a different history', early({ corruptionShift: {}, corruptionLog: {} }) === unbribed);
  }
});

/* ---- THE PINNED PAST (wars-with-faces design section 8, 2026-12-20) -------
 * "With an empty list the history must be identical to today's, war for
 * war, and a test says so." Written FIRST, before a line of the deeds:
 * test/wars-pin.json is the history the wars.js of the commit before gave,
 * ten seeds out to year thirteen (tools/pin-wars.cjs says how it was
 * taken), and the engine with nothing on the player's record is held to
 * it - every war, every owner, every quarterly reading. */
console.log('--- with nothing done, the wars every seed had ---');
var Pin = require('../tools/pin-wars.cjs'), pinned = require('./wars-pin.json');
var movedSeeds = [];
Pin.SEEDS.forEach(function (seed) {
  W._reset();
  var now = Pin.pinOf(seed), was = pinned.seeds[seed];
  if (!was || now.sha !== was.sha) movedSeeds.push(seed + ': ' + (was ? now.list.filter(function (l, i) { return l !== was.list[i]; }).slice(0, 2).join('; ') || 'same wars, other fields' : 'not pinned'));
});
check('war for war, on ten seeds, thirteen years', movedSeeds.length === 0 && pinned.years >= 12, movedSeeds.length ? movedSeeds.join(' // ') : Object.keys(pinned.seeds).map(function (k) { return pinned.seeds[k].wars; }).join('+') + ' wars');

console.log('--- the player\'s hand ---');
W._reset();
var galK = Galaxy.build('kawartha'), T = 12 * Y, M = W.MONTH;
var base = JSON.parse(JSON.stringify(W.history(galK, {}, T).wars));
function warsOf(G) { return W.history(galK, G, T).wars; }
function sig(ws) { return ws.map(function (w) { return w.id + '@' + Math.round(w.t0 / M) + '-' + Math.round(w.t1 / M) + (w.won ? 'W' : 'L'); }).join(' '); }
function hash01(s) { var h = 2166136261 >>> 0; for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; } h ^= h >>> 13; h = Math.imul(h, 0x5bd1e995) >>> 0; h ^= h >>> 15; return (h >>> 0) / 4294967296; }
check('an empty list, and a list of deeds that move nothing, are the same history',
      JSON.stringify(warsOf({ warDeeds: [] })) === JSON.stringify(base) &&
      JSON.stringify(warsOf({ warDeeds: [{ t: Y, kind: 'deed', war: base[0].id, what: 'evacuated' }] })) === JSON.stringify(base));

/* ODDS. A war is won when its roll is under its odds: one whose roll is
 * within the cap can be turned, one further off cannot be, whatever is
 * spent on it. */
var roll = function (w) { return hash01(galK.seed + '|win|' + w.id); };
var close = base.filter(function (w) { var d = roll(w) - w.odds; return Math.abs(d) < W.ODDS_CAP - 0.01 && Math.abs(d) > 0.005; })[0];
var farW = base.filter(function (w) { return Math.abs(roll(w) - w.odds) > W.ODDS_CAP + 0.02; })[0];
var toward = function (w, flip) { return (w.won === flip) ? w.def : w.att; };
var Go = {}; 
for (var k = 0; k < 3; k++) W.addDeed(Go, { t: close.t0 + (k + 1) * 86400, kind: 'odds', star: close.star, side: toward(close, true), v: 0.04, war: close.id, what: 'report' });
var turned = warsOf(Go).filter(function (w) { return w.id === close.id; })[0];
check('three reports turn a war that was close', !!turned && turned.won !== close.won && Math.abs(turned.shift) <= W.ODDS_CAP + 1e-9 && turned.odds === close.odds,
      close.starName + ': odds ' + close.odds.toFixed(2) + ', roll ' + roll(close).toFixed(2) + ', shift ' + (turned && turned.shift));
check('and the odds as they stand are the odds with the hand on them', Math.abs(W.oddsOf(turned) - (close.odds + turned.shift)) < 1e-9 && W.oddsOf(close) === close.odds);
var Gf = {};
for (k = 0; k < 20; k++) W.addDeed(Gf, { t: farW.t0 + (k + 1) * 3600, kind: 'odds', star: farW.star, side: toward(farW, true), v: 0.12 });
var notTurned = warsOf(Gf).filter(function (w) { return w.id === farW.id; })[0];
check('twenty cannot turn one that was not: the push is capped', notTurned.won === farW.won && Math.abs(Math.abs(notTurned.shift) - W.ODDS_CAP) < 1e-9, 'cap ' + W.ODDS_CAP + ', roll ' + roll(farW).toFixed(2) + ' against ' + farW.odds.toFixed(2));
var Gb2 = {};
W.addDeed(Gb2, { t: close.t0 + 86400, kind: 'odds', star: close.star, side: close.att, v: 0.1 });
W.addDeed(Gb2, { t: close.t0 + 2 * 86400, kind: 'odds', star: close.star, side: close.def, v: 0.1 });
check('told to both sides, it moves nothing', sig(warsOf(Gb2)) === sig(base));

/* THE PAST STAYS PUT, for deeds as for bribes. */
var cut = base[Math.floor(base.length / 2)].t1 + 86400, Gp2 = {};
base.forEach(function (w) { W.addDeed(Gp2, { t: cut, kind: 'odds', star: w.star, side: w.def, v: 0.12 }); });
galK.factions.forEach(function (f) { W.addDeed(Gp2, { t: cut, kind: 'relief', empire: f.id, v: 6 * W.RELIEF_T }); W.addDeed(Gp2, { t: cut, kind: 'delay', empire: f.id, v: 3 }); });
var after = warsOf(Gp2), endedBefore = base.filter(function (w) { return w.t1 <= cut; });
check('a deed today changes nothing that had ended', endedBefore.length > 5 && endedBefore.every(function (w) { return after.some(function (x) { return JSON.stringify(x) === JSON.stringify(w); }); }), endedBefore.length + ' wars over by then, all as they were');
check('and does change what had not', sig(after) !== sig(base));
check('the list is append-only: a deed dated before the last is refused, with the reason', (function () { var r = W.addDeed(Gp2, { t: cut - 86400, kind: 'delay', empire: 'gf0', v: 1 }); return !r.ok && /pinned/.test(r.why); })());
check('and an entry cannot be edited afterwards', (function () { try { Gp2.warDeeds[0].v = 9; } catch (e) { /* strict mode throws */ } return Gp2.warDeeds[0].v === 0.12; })());
check('refusals say why', [W.addDeed({}, null), W.addDeed({}, { kind: 'odds', v: 0.1 }), W.addDeed({}, { kind: 'relief', v: 100 }), W.addDeed({}, { kind: 'delay', empire: 'gf0', v: 0 })]
      .every(function (r) { return !r.ok && typeof r.why === 'string' && r.why.length > 20; }));

/* DELAY and RELIEF. The same war, later: same id, same length. */
var attK = base[0].att, mine = base.filter(function (w) { return w.att === attK; }), w1 = mine[0], w2 = mine[1];
var Gd = {}; W.addDeed(Gd, { t: w2.t0 - M, kind: 'delay', empire: attK, v: 2 });
var d2 = warsOf(Gd).filter(function (w) { return w.att === attK; })[1];
check('an envoy\'s two months: the same war, two months late', d2.id === w2.id && Math.round((d2.t0 - w2.t0) / M) === 2 && d2.delayed === 2 && d2.t1 - d2.t0 === w2.t1 - w2.t0,
      w2.starName + ' month ' + Math.round(w2.t0 / M) + ' -> ' + Math.round(d2.t0 / M));
var Gr = {}; W.addDeed(Gr, { t: w1.t1 + 2 * M, kind: 'relief', empire: attK, v: 3 * W.RELIEF_T });
var r2 = warsOf(Gr).filter(function (w) { return w.att === attK; })[1];
check('ore landed in the truce lengthens it, a month for every ' + W.RELIEF_T + ' t', r2.id === w2.id && Math.round((r2.t0 - w2.t0) / M) === 3);
var Gr1 = {}; W.addDeed(Gr1, { t: w1.t0 - 3 * M, kind: 'relief', empire: attK, v: 6 * W.RELIEF_T });
var r1 = warsOf(Gr1).filter(function (w) { return w.att === attK; })[0];
check('before its first war, relief lowers the pressure and the war comes later', r1.id === w1.id && r1.t0 > w1.t0 && W.reliefAt(Gr1, attK, w1.t0 - 2 * M) > 0.1 && W.reliefAt(Gr1, attK, w1.t0 + 2 * Y) === 0,
      'month ' + Math.round(w1.t0 / M) + ' -> ' + Math.round(r1.t0 / M));
var Gc = {};
for (k = 0; k < 6; k++) W.addDeed(Gc, { t: w2.t0 - 2 * M + k * 86400, kind: 'delay', empire: attK, v: 3 });
W.addDeed(Gc, { t: w2.t0 - M, kind: 'relief', empire: attK, v: 50 * W.RELIEF_T });
var c2 = warsOf(Gc).filter(function (w) { return w.att === attK; })[1];
check('a war can be put off, never stopped: ' + W.HOLD_CAP_M + ' months at most', c2.id === w2.id && Math.round((c2.t0 - w2.t0) / M) === W.HOLD_CAP_M);
check('a delay is spent on the war it delayed, not the one after', (function () { var third = warsOf(Gd).filter(function (w) { return w.att === attK; })[2], b3 = mine[2];
  return !third || !b3 || Math.round((third.t0 - d2.t1) / M) === 12; })());
var before = sig(warsOf(Gd)); W.addDeed(Gd, { t: T - Y, kind: 'delay', empire: attK, v: 1 });
check('a new deed is a new history without anybody resetting the cache', sig(warsOf(Gd)) !== before || warsOf(Gd).some(function (w) { return w.delayed === 1; }));

/* YOUR THREAD. */
var Gt = {};
W.addDeed(Gt, { t: Y, kind: 'deed', war: 'x', what: 'evacuated', owed: 'house-a' });
W.addDeed(Gt, { t: 2 * Y, kind: 'delay', empire: 'gf0', v: 1, war: 'y', what: 'envoy-delivered', owed: ['house-a', 'house-b'], grudge: 'house-c' });
check('who owes you and who holds what against you', W.standingWith(Gt, 'house-a').owes.length === 2 && W.standingWith(Gt, 'house-b').net === 1 && W.standingWith(Gt, 'house-c').net === -1 &&
      W.standingWith(Gt, 'house-z').net === 0 && W.deedsFor(Gt, 'y').length === 1 && W.deedsFor(Gt, 'y')[0].what === 'envoy-delivered');
check('a deed is dated now unless it says otherwise', (function () { var G5 = { t: 777 }; return W.addDeed(G5, { kind: 'deed', what: 'left' }).deed.t === 777; })());

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
