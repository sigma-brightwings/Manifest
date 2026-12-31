/* measure-trade.cjs - what the fleet's Trade order makes, and beside what
 * (doctrine 6: measure before choosing a threshold; 2026-12-29).
 *
 *     node tools/measure-trade.cjs <mode> [seeds=20] [days=91]
 *
 * The seeds are 'seed0', 'seed1', ... as tools/measure-firms.cjs has them.
 * Each mode prints one table and exits 0.
 *
 *   order   each merchant hull (talon, mule, longhaul, leviathan, trader)
 *           on each stake (5,000 to 100,000 cr), alone: credits a day made
 *           for you, how idle she was, how many runs lost money, how much
 *           of her work was on her two busiest lanes, and the days to earn
 *           the hull's price.
 *   four    four Talons in one system on 50,000 cr each, and again four
 *           Mules: each ship's median as a share of one alone.
 *   beside  a Talon on 50,000 cr for a quarter, one line each: the Trade
 *           order; a rating-2, rating-3 and rating-5 house, before and
 *           after commission; the same runs flown by hand; a Talon with a
 *           gas skimmer on its best site, selling. Each confined to the
 *           one system, so the comparison is fair.
 *   least   a Talon by stake, 1,000 to 20,000 cr: what she makes a day
 *           against what she costs a day in berth and wages, and in how
 *           many seeds she was idle on fewer than a quarter of days.
 *   floor   the floor a run must clear, at 2, 4, 6 and 8 % of the lot's
 *           cost (and 150 cr): a Talon and a Mule on 20,000 cr.
 *   cost    milliseconds: one decision (FleetTrade.best) by hull, one
 *           preview at each of five stakes, and the first Fleet.systemFor
 *           of a system not yet built.
 *
 * WHAT IS MEASURED IS THE GAME'S OWN CODE. A career is built the way
 * tools/measure-firms.cjs builds one (a galaxy, its home system, a hull
 * at the most developed civilian port) and the order is given with
 * FleetTrade.give and booked with TradingFirm.book, the one loop the game
 * books her through. Nothing of the order is re-derived here. What each
 * run made, each waiting day and each berth is read off her record on
 * either side of FleetTrade.step, which is wrapped for that and put back.
 *
 * THE GAME'S CONSTANTS ARE MOVED AND PUT BACK, never left changed: each
 * mode that moves one (FleetTrade.TUNE for `least` and `floor`,
 * TradingFirm.JUMP_STARS for `beside`, the wrapped FleetTrade.step in
 * all) does it inside try/finally. A tool that left the floor at 8 %
 * behind it would make the next table a measurement of something else.
 *
 * WHAT "MADE FOR YOU" IS. Your purse at the end less your purse before
 * the order, with what she still holds counted in (her cash, and the lot
 * aboard at cost), over the days measured: the same sum as
 * FleetTrade.madeOf while the order stands, and the plain change in your
 * purse once it has ended. Her berth is already out of it, because she
 * pays it from the stake at each stop. Her crew's wages are NOT: you pay
 * those as for any fleet ship, and no harbour clock runs here to charge
 * them, so where wages matter the table takes them off in a column of
 * its own (TradingFirm.wagesPerDay, the house's own arithmetic).
 *
 * WHAT "IDLE" IS. Days she waited at a clamp with nothing worth carrying,
 * and every day after an order ended by itself (a worn stake, a full
 * hold), over all the days measured. A ship whose order ended on day 3
 * waited on few days and traded on fewer still; counting only the waits
 * would call her busy.
 */
'use strict';
global.window = global;
var path = require('path');
var S = path.join(__dirname, '..', 'src') + '/';
['vec3', 'rng', 'slipspace', 'kepler', 'mining'].forEach(function (m) { require(S + m + '.js'); });
var Eco = require(S + 'economy.js'), Gen = require(S + 'generate.js'), Galaxy = require(S + 'galaxy.js');
require(S + 'sim.js');
var Combat = require(S + 'combat.js'), Crew = require(S + 'crew.js'), Fleet = require(S + 'fleet.js');
require(S + 'survey.js');
require(S + 'tradeanalyser.js');
var TF = require(S + 'tradingfirm.js');
var FT = require(S + 'fleettrade.js');

var MODES = ['order', 'four', 'beside', 'least', 'floor', 'cost'];
var mode = process.argv[2];
var SEEDS = +(process.argv[3] || 20), DAYS = +(process.argv[4] || 91);
var DAY = 86400, T0 = 10 * DAY;

if (MODES.indexOf(mode) < 0 || !(SEEDS >= 1) || !(DAYS >= 1)) {
  console.log('usage: node tools/measure-trade.cjs <' + MODES.join('|') + '> [seeds=20] [days=91]');
  process.exit(1);
}

/* ---- small arithmetic ------------------------------------------------------ */
function qs(a, fs) {
  a = a.slice().sort(function (x, y) { return x - y; });
  return fs.map(function (f) { return a.length ? a[Math.floor(f * (a.length - 1))] : NaN; });
}
function med(a) { return qs(a, [0.5])[0]; }
function num(v) { return isFinite(v) ? Math.round(v).toLocaleString('en-US') : '-'; }
function pct(v) { return isFinite(v) ? (100 * v).toFixed(v < 0.1 ? 1 : 0) + '%' : '-'; }
function padL(s, n) { s = String(s); while (s.length < n) s = ' ' + s; return s; }
function padR(s, n) { s = String(s); while (s.length < n) s += ' '; return s; }
/* A table: the first column to the left, the rest to the right, each as
 * wide as its widest cell. */
function table(rows) {
  var w = [];
  rows.forEach(function (r) { r.forEach(function (c, i) { w[i] = Math.max(w[i] || 0, String(c).length); }); });
  rows.forEach(function (r, ri) {
    console.log(r.map(function (c, i) { return i === 0 ? padR(c, w[i]) : padL(c, w[i]); }).join('  '));
    if (ri === 0) console.log(w.map(function (n) { return new Array(n + 1).join('-'); }).join('  '));
  });
}

/* ---- a career ---------------------------------------------------------------
 * One galaxy, its home system built afresh (so no career sees another's
 * dent in a market), and the port a ship is parked at: the most developed
 * civilian port, as measure-firms has it, and where a home system has no
 * civilian port, its most developed market of any kind (a Trade ship needs
 * a market, not a house). `civ` says which it was; the house's rows of
 * `beside` need a civilian port and leave such a seed out of every row. */
var GAL = {};
function career(seed) {
  var gal = GAL[seed] || (GAL[seed] = Galaxy.build(seed)), home = gal.home, cache = {};
  Fleet.systemFor = function (st) {
    if (!cache[st.id]) { cache[st.id] = Gen.generateSystem(st.seed, Galaxy.systemOpts(gal, st)); cache[st.id].starId = st.id; }
    return cache[st.id];
  };
  var sys = Fleet.systemFor(home);
  function byDev(a, b) { return b.market.dev - a.market.dev || (a.id < b.id ? -1 : 1); }
  var port = sys.ports.filter(function (p) { return TF.civilian(p, sys); }).sort(byDev)[0], civ = !!port;
  if (!port) port = sys.ports.filter(function (p) { return p.market && !p.dark; }).sort(byDev)[0];
  if (!port) return null;
  var ship = { cargo: {} };
  Combat.initShip(ship);
  ship.credits = 0;
  var G = { seed: seed, t: T0, galaxy: gal, here: home, sys: sys, ship: ship, fleet: [] };
  var n = 0;
  /* A hull at the port with a rating-3 pilot and `fit` in her utility
   * slots. Fleet.record makes an id from the clock, the hull and the
   * count of fittings, so two of one hull parked in one instant would
   * share it (in the build ledger for the owner); each gets its number. */
  function hull(hullId, fit) {
    var hs = {}; Combat.initShip(hs);
    hs.hullId = hullId; hs.cargo = {}; hs.fit = {};
    hs.crew = [Crew.make('Pilot', 'pilot', 3)];
    var rec = Fleet.park(G, hs, port.id, 'Measured ' + (++n));
    rec.id = rec.id + '-' + n;
    rec.portName = port.name;
    rec.fuel = Combat.HULLS[hullId].fuelCap;
    (fit || []).forEach(function (id, i) { rec.fit['utility' + (i + 1)] = id; });
    return rec;
  }
  return { seed: seed, gal: gal, home: home, sys: sys, port: port, civ: civ, G: G, hull: hull };
}

/* ---- the Trade order, watched ------------------------------------------------
 * FleetTrade.step books the one event of hers that is due. Her record is
 * read before and after it:
 *   an arrival with a lot   one run; what it made is what came into her
 *                           cash and your purse, less what the lot cost
 *                           and the stop's berth (the sum her own log
 *                           line states);
 *   a decision that left    she cast off: that stop's berth;
 *   her on a leg
 *   a decision that added   a waiting day and its berth.
 *   a wait
 * TradingFirm.book reaches step through the global at each call, so the
 * wrapper is seen by the loop without the loop being touched. */
var WATCH = null, BOOKS = { n: 0, off: 0 };
function watched(fn) {
  var orig = FT.step;
  WATCH = {};
  FT.step = function (G, rec, t, out) {
    var st = WATCH[rec.id], m = rec.merchant;
    if (!st || !m) return orig.call(FT, G, rec, t, out);
    var leg = m.phase === 'leg' && m.leg ? m.leg : null;
    var held = m.cash + m.paid, cash0 = m.cash, waits0 = m.waits || 0;
    orig.call(FT, G, rec, t, out);
    var m2 = rec.merchant;
    if (!m2) { if (st.endedAt == null) st.endedAt = t; return; }
    if (leg) {
      if (leg.cid) st.runs.push({ net: (m2.cash + m2.paid - held) - leg.cost - leg.berth, lane: leg.from + '>' + leg.to + ':' + leg.cid });
      else st.hops++;
    } else if (m2.phase === 'leg' && m2.leg) { st.berth += m2.leg.berth; if (!m2.leg.cid) st.other += m2.leg.berth; }
    else if ((m2.waits || 0) === waits0 + 1) { st.waits++; st.berth += cash0 - m2.cash; st.other += cash0 - m2.cash; }
  };
  try { return fn(); } finally { FT.step = orig; WATCH = null; }
}

/* `n` ships of one hull at the home port, each given `stake`, booked a
 * day at a time for the days measured. One result a ship, in the order
 * they were given the order; null when the seed has no market port, and
 * a ship the order refused is reported with its reason. */
function trade(seed, hullId, stake, n) {
  var c = career(seed);
  if (!c) return null;
  var G = c.G, recs = [], out = [];
  G.ship.credits = stake * n;
  for (var i = 0; i < n; i++) recs.push(c.hull(hullId, ['tradescan']));
  recs.forEach(function (rec) {
    var purse = G.ship.credits, r = FT.give(G, rec, stake, T0);
    WATCH[rec.id] = { runs: [], hops: 0, waits: 0, berth: 0, other: 0, endedAt: null, refused: r.ok ? null : r.why, purse: purse };
  });
  for (var d = 1; d <= DAYS; d++) { G.t = T0 + d * DAY; TF.book(G, G.t); }
  /* Each ship's own account of what she made: what she paid you, what
   * she holds and the lot aboard at cost, less the stake. Read from the
   * purse it would be the four together. An order that ended has paid
   * all of it back, and `made` was kept at that instant below. */
  recs.forEach(function (rec) {
    var st = WATCH[rec.id], m = rec.merchant;
    var lanes = {}, top = [];
    st.runs.forEach(function (r) { lanes[r.lane] = (lanes[r.lane] || 0) + 1; });
    for (var k in lanes) top.push(lanes[k]);
    top.sort(function (a, b) { return b - a; });
    var endDays = st.endedAt == null ? DAYS : (st.endedAt - T0) / DAY;
    /* THE TOOL CHECKS ITSELF. What she made must be her runs added up,
     * less the berth of her empty hops and waiting days and of a leg she
     * is still on: if the two differ, the watching above has missed an
     * event and no column built on it can be believed. Counted, and
     * stated under every table. */
    var made = m ? FT.madeOf(rec) : st.made, sum = -st.other;
    st.runs.forEach(function (r) { sum += r.net; });
    if (m && m.phase === 'leg' && m.leg && m.leg.cid) sum -= m.leg.berth;
    BOOKS.n++;
    if (!st.refused && !(Math.abs(made - sum) < 0.5)) BOOKS.off++;
    out.push({
      refused: st.refused,
      made: made,
      perDay: made / DAYS,
      runs: st.runs.length,
      lost: st.runs.filter(function (r) { return r.net < 0; }).length,
      top2: st.runs.length ? ((top[0] || 0) + (top[1] || 0)) / st.runs.length : NaN,
      idle: st.refused ? 1 : Math.min(1, (st.waits + (DAYS - endDays)) / DAYS),
      ended: st.endedAt != null,
      berthPerDay: st.berth / DAYS,
      wagesPerDay: TF.wagesPerDay(rec),
      parkedBerthPerDay: TF.berthPerDay(rec)
    });
  });
  return out;
}
/* What an ended order made is the change it left in your purse. With one
 * ship that is the purse itself; with four it is hers alone only if it is
 * taken at the instant she ends, so `madeOf` is asked just before every
 * step and kept. */
function keepMade(fn) {
  return watched(function () {
    var inner = FT.step;
    FT.step = function (G, rec, t, out) {
      var st = WATCH[rec.id];
      if (st && rec.merchant) st.made = FT.madeOf(rec);
      inner.call(FT, G, rec, t, out);
      /* An arrival pays what is over the stake and the decision after it
       * may end the order: both are steps, so the sum kept is current. */
      if (st && rec.merchant) st.made = FT.madeOf(rec);
    };
    try { return fn(); } finally { FT.step = inner; }
  });
}
function seedsOf(fn) {
  var out = [], skipped = [];
  for (var s = 0; s < SEEDS; s++) {
    var r = fn('seed' + s);
    if (r == null) skipped.push('seed' + s); else out.push(r);
  }
  out.skipped = skipped;
  return out;
}
function head(title) {
  console.log('--- ' + title + ' ---');
  console.log('    ' + SEEDS + ' seeds (seed0..seed' + (SEEDS - 1) + '), ' + DAYS + ' days, a rating-3 pilot, the home system\'s most developed civilian port');
  console.log('    (its most developed market where it has no civilian port);');
  console.log('    least stake ' + num(FT.TUNE.leastStake) + ' cr, floor ' + FT.TUNE.floorMin + ' cr and ' + pct(FT.TUNE.floorFrac) +
              ' of the lot, as fleettrade.js has them today unless the table says it moved one.');
}
function skippedNote(a) {
  if (a && a.skipped.length) console.log('    left out (no market port in the home system): ' + a.skipped.join(', '));
  if (BOOKS.n) console.log('    self-check: ' + BOOKS.off + ' of ' + BOOKS.n + ' ships\' runs, hops and waits did not add up to what she made (must be 0).');
}

/* One cell of ships: every seed's result for one hull, stake and count. */
function cell(hullId, stake, n) {
  var per = seedsOf(function (seed) { return trade(seed, hullId, stake, n || 1); });
  return per;
}
function pooled(per, f) {
  var a = 0, b = 0;
  per.forEach(function (ships) { ships.forEach(function (x) { var r = f(x); a += r[0]; b += r[1]; }); });
  return b ? a / b : NaN;
}

/* ---- order ------------------------------------------------------------------- */
function modeOrder() {
  head('the Trade order, one ship alone, by hull and stake');
  var rows = [['hull (price)', 'stake', 'cr/day min', 'p10', 'MEDIAN', 'p90', 'max', '% of stake/day', 'idle days', 'runs lost', 'on 2 lanes', 'runs', 'ended', 'days to hull price']];
  var note = null;
  keepMade(function () {
    ['talon', 'mule', 'longhaul', 'leviathan', 'trader'].forEach(function (h) {
      [5000, 10000, 20000, 50000, 100000].forEach(function (stake) {
        var per = cell(h, stake, 1);
        note = per;
        var one = per.map(function (s) { return s[0]; });
        var pd = one.map(function (x) { return x.perDay; }), q = qs(pd, [0, 0.1, 0.5, 0.9, 1]);
        var price = Combat.HULLS[h].price;
        rows.push([h + ' (' + num(price) + ')', num(stake), num(q[0]), num(q[1]), num(q[2]), num(q[3]), num(q[4]),
                   (100 * q[2] / stake).toFixed(1) + '%',
                   pct(pooled(per, function (x) { return [x.idle, 1]; })),
                   pct(pooled(per, function (x) { return [x.lost, x.runs]; })),
                   pct(med(one.filter(function (x) { return x.runs > 0; }).map(function (x) { return x.top2; }))),
                   num(med(one.map(function (x) { return x.runs; }))),
                   one.filter(function (x) { return x.ended; }).length + '/' + one.length,
                   q[2] > 0 ? num(price / q[2]) : 'never']);
      });
    });
  });
  table(rows);
  console.log('cr/day: made for you a day, her berth paid, her crew\'s wages not taken off. idle days: waiting at a clamp, or after the');
  console.log('order ended by itself. runs lost: runs that sold for less than the lot and the stop\'s berth cost, of all runs. on 2 lanes:');
  console.log('the median share of a ship\'s runs on her two busiest lanes (port to port, one good). runs: median a ship. ended: orders');
  console.log('that ended by themselves before the last day.');
  skippedNote(note);
}

/* ---- four -------------------------------------------------------------------- */
function modeFour() {
  head('four ships in one system on 50,000 cr each, against one alone');
  var rows = [['hull', 'ship', 'median cr/day', 'share of one alone', 'idle days', 'runs lost']];
  var note = null;
  keepMade(function () {
    ['talon', 'mule'].forEach(function (h) {
      var alone = cell(h, 50000, 1), four = cell(h, 50000, 4);
      note = alone;
      var a = med(alone.map(function (s) { return s[0].perDay; }));
      rows.push([h, 'one alone', num(a), '100%', pct(pooled(alone, function (x) { return [x.idle, 1]; })),
                 pct(pooled(alone, function (x) { return [x.lost, x.runs]; }))]);
      for (var i = 0; i < 4; i++) {
        var mine = four.map(function (s) { return [s[i]]; });
        var m = med(mine.map(function (s) { return s[0].perDay; }));
        rows.push([h, 'ship ' + (i + 1) + ' of four', num(m), pct(m / a), pct(pooled(mine, function (x) { return [x.idle, 1]; })),
                   pct(pooled(mine, function (x) { return [x.lost, x.runs]; }))]);
      }
      var mean = med(four.map(function (s) { return (s[0].perDay + s[1].perDay + s[2].perDay + s[3].perDay) / 4; }));
      rows.push([h, 'the four, a ship', num(mean), pct(mean / a), pct(pooled(four, function (x) { return [x.idle, 1]; })),
                 pct(pooled(four, function (x) { return [x.lost, x.runs]; }))]);
      /* Seed by seed as well: the four's mean over that seed's one alone. */
      var ratios = [];
      four.forEach(function (s, k) {
        var one = alone[k][0].perDay;
        if (one > 0) ratios.push((s[0].perDay + s[1].perDay + s[2].perDay + s[3].perDay) / 4 / one);
      });
      rows.push([h, 'seed by seed, median', '', pct(med(ratios)), '', '']);
    });
  });
  table(rows);
  console.log('Ships are numbered in the order they were given the order, all at one port in the same instant; equal events are booked');
  console.log('by id. "the four, a ship" is the median over seeds of the four ships\' mean. Two hulls are measured together, not all five.');
  skippedNote(note);
}

/* ---- beside ------------------------------------------------------------------ */
/* One quarter of a house on `budget`, the way measure-firms opens one:
 * the firm at the port forced to `rating`, its least account waived. */
function house(seed, rating, budget, hand) {
  var c = career(seed);
  if (!c || !c.civ) return null;
  var G = c.G, firm = TF.statsFor('measure|' + seed, c.port);
  firm.rating = rating; firm.minAccount = 0; firm.capacity = 5;
  firm.commission = TF.COMMISSION[rating];
  G.ship.credits = budget;
  var rec = c.hull('talon');
  var r = TF.engage(G, firm, c.port, c.sys, { hulls: [rec.id], budget: budget, goods: [] }, T0);
  if (!r.ok) return { refused: r.why };
  var con = r.contract;
  if (hand) { con.hand = hand; con.commission = 0; }
  TF.book(G, T0 + TF.QUARTER);
  var h = con.history[0];
  /* An account that ran dry closes before its review: the quarter is
   * the budget gone, less what was remitted (measure-firms' own rule). */
  var profit = h ? h.profit : Math.round((con.withdrawn || 0) - budget);
  return { before: profit, after: profit - (h ? h.commission || 0 : 0), jumps: con.jumps || 0, runs: con.legs || 0,
           wages: TF.wagesPerDay(rec) * TF.QUARTER / DAY };
}
/* A Talon with a gas skimmer and nothing else, selling at her port, on
 * each site the fleet will let her work for the whole quarter: the best
 * of them is her line. */
function skim(seed) {
  var c0 = career(seed);
  if (!c0 || !c0.civ) return null;
  var sites = Fleet.workSites(c0.sys).filter(function (s) { return s.kind === 'skim'; }).map(function (s) { return s.body.id; });
  var best = null;
  sites.forEach(function (id) {
    var c = career(seed), G = c.G, rec = c.hull('talon', ['skimmer']);
    var r = Fleet.startWork(G, rec, c.sys, id, 'sell', T0, 'skim');
    if (!r.ok) return;
    for (var d = 1; d <= DAYS; d++) { G.t = T0 + d * DAY; Fleet.bookAllWork(G, G.t); }
    if (!best || G.ship.credits > best.made) best = { made: G.ship.credits, site: r.work.siteName, wages: TF.wagesPerDay(rec) * DAYS };
  });
  return best || { made: 0, site: null, wages: 0 };
}
function modeBeside() {
  head('a Talon on 50,000 cr for a quarter, beside what the game already has, each kept to one system');
  var Q = TF.QUARTER / DAY, STAKE = 50000;
  var keepJ = TF.JUMP_STARS.slice(), rows = [['', 'cr a quarter p10', 'MEDIAN', 'p90', 'median less her crew\'s wages', 'seeds', 'note']];
  var skippedCiv = [], jumped = 0;
  function line(name, vals, wages, note) {
    var q = qs(vals, [0.1, 0.5, 0.9]);
    rows.push([name, num(q[0]), num(q[1]), num(q[2]), wages == null ? 'paid by the house' : num(med(wages)), String(vals.length), note || '']);
  }
  try {
    /* A house trades into JUMP_STARS[rating] other systems. Zeroed for
     * the measurement and put back below. */
    for (var j = 0; j < TF.JUMP_STARS.length; j++) TF.JUMP_STARS[j] = 0;
    keepMade(function () {
      var seeds = [];
      for (var s = 0; s < SEEDS; s++) { var c = career('seed' + s); if (c && c.civ) seeds.push('seed' + s); else skippedCiv.push('seed' + s); }
      var order = seeds.map(function (seed) { return trade(seed, 'talon', STAKE, 1)[0]; });
      /* Scaled to the house's quarter when the days asked for differ. */
      var k = Q / DAYS;
      line('the Trade order, her berth paid', order.map(function (x) { return x.made * k; }),
           order.map(function (x) { return (x.made - x.wagesPerDay * DAYS) * k; }),
           'idle ' + pct(order.reduce(function (a, x) { return a + x.idle; }, 0) / Math.max(1, order.length)) + ' of days');
      [2, 3, 5].forEach(function (r) {
        var hs = seeds.map(function (seed) { return house(seed, r, STAKE); }).filter(function (x) { return x && !x.refused; });
        hs.forEach(function (x) { jumped += x.jumps; });
        line('a rating-' + r + ' house, before commission', hs.map(function (x) { return x.before; }), null, '');
        line('a rating-' + r + ' house, after commission', hs.map(function (x) { return x.after; }), null,
             'commission ' + pct(TF.COMMISSION[r]));
      });
      var hand = seeds.map(function (seed) { return house(seed, 3, STAKE, { speed: 20, jumps: 0 }); }).filter(function (x) { return x && !x.refused; });
      hand.forEach(function (x) { jumped += x.jumps; });
      line('the same runs flown by hand', hand.map(function (x) { return x.before; }),
           hand.map(function (x) { return x.before - x.wages; }), 'every hour of the quarter');
      var sk = seeds.map(skim);
      line('a Talon with a gas skimmer, selling', sk.map(function (x) { return x.made * k; }),
           sk.map(function (x) { return (x.made - x.wages) * k; }),
           sk.filter(function (x) { return x.site; }).length + ' of ' + sk.length + ' seeds have a site she can work');
    });
  } finally {
    for (var j2 = 0; j2 < keepJ.length; j2++) TF.JUMP_STARS[j2] = keepJ[j2];
  }
  table(rows);
  console.log('The Trade order and the skimmer are measured over ' + DAYS + ' days and stated for the house\'s quarter of ' + Q + '. A house pays its');
  console.log('hulls\' crews, berths and insurance from the account, so its figure after commission is what reaches you. The Trade order');
  console.log('pays her berth from the stake; you pay her crew (' + num(med([TF.wagesPerDay({ crew: [Crew.make('Pilot', 'pilot', 3)] })])) +
              ' cr a day for the one pilot), taken off in the fifth column. Flown by hand is the');
  console.log('same decision rule at the counter\'s own price with an hour or two at each clamp (measure-firms\' baseline), with no');
  console.log('wages in it either. Jumps made by any house or hand row while confined: ' + jumped + ' (must be 0).');
  skippedNote(null);
  if (skippedCiv.length) console.log('    left out of every row (no civilian port in the home system for a house): ' + skippedCiv.join(', '));
}

/* ---- least ------------------------------------------------------------------- */
function modeLeast() {
  var keep = FT.TUNE.leastStake;
  var rows = [['stake', 'median cr/day', 'p10', 'berth she paid /day', 'wages /day', 'parked berth /day', 'parked berth + wages /day',
               'median clears it', 'seeds idle under a quarter of days', 'ended']];
  var note = null;
  try {
    /* So that stakes under today's least stake can be given at all. */
    head('the least stake: a Talon by stake (the least stake itself lowered to 1 cr for this table, and put back)');
    FT.TUNE.leastStake = 1;
    keepMade(function () {
      [1000, 2000, 5000, 10000, 20000].forEach(function (stake) {
        var per = cell('talon', stake, 1), one = per.map(function (s) { return s[0]; });
        note = per;
        var q = qs(one.map(function (x) { return x.perDay; }), [0.1, 0.5]);
        var wages = med(one.map(function (x) { return x.wagesPerDay; })), parked = med(one.map(function (x) { return x.parkedBerthPerDay; }));
        var busy = one.filter(function (x) { return x.idle < 0.25; }).length;
        rows.push([num(stake), num(q[1]), num(q[0]), num(med(one.map(function (x) { return x.berthPerDay; }))), num(wages), num(parked),
                   num(parked + wages), q[1] > parked + wages ? 'yes' : 'no', busy + '/' + one.length + ' = ' + pct(busy / Math.max(1, one.length)),
                   one.filter(function (x) { return x.ended; }).length + '/' + one.length]);
      });
    });
  } finally { FT.TUNE.leastStake = keep; }
  table(rows);
  console.log('median cr/day is made for you after the berth she paid at her stops (the fourth column, already taken off). wages: her one');
  console.log('rating-3 pilot. parked berth: what the harbour bills the same ship a day lying idle (the weekly berth over seven), for');
  console.log('scale. "median clears it": the median is more than parked berth and wages together.');
  skippedNote(note);
}

/* ---- floor ------------------------------------------------------------------- */
function modeFloor() {
  var keep = { min: FT.TUNE.floorMin, frac: FT.TUNE.floorFrac };
  var rows = [['floor', 'hull', 'median cr/day', 'p10', 'runs lost', 'runs (all seeds)', 'idle days']];
  var note = null;
  try {
    head('the floor a run must clear: 150 cr and a share of what the lot cost, on 20,000 cr (the share moved for each row, and put back)');
    FT.TUNE.floorMin = 150;
    keepMade(function () {
      [0.02, 0.04, 0.06, 0.08].forEach(function (f) {
        FT.TUNE.floorFrac = f;
        ['talon', 'mule'].forEach(function (h) {
          var per = cell(h, 20000, 1), one = per.map(function (s) { return s[0]; });
          note = per;
          var q = qs(one.map(function (x) { return x.perDay; }), [0.1, 0.5]);
          var runs = one.reduce(function (a, x) { return a + x.runs; }, 0), lost = one.reduce(function (a, x) { return a + x.lost; }, 0);
          rows.push([pct(f), h, num(q[1]), num(q[0]), lost + ' = ' + (runs ? (100 * lost / runs).toFixed(1) + '%' : '-'), num(runs),
                     pct(pooled(per, function (x) { return [x.idle, 1]; }))]);
        });
      });
    });
  } finally { FT.TUNE.floorMin = keep.min; FT.TUNE.floorFrac = keep.frac; }
  table(rows);
  console.log('runs lost: runs that sold for less than the lot and the stop\'s berth cost, of all runs of all seeds.');
  skippedNote(note);
}

/* ---- cost -------------------------------------------------------------------- */
function ms(fn) { var a = process.hrtime.bigint(); fn(); return Number(process.hrtime.bigint() - a) / 1e6; }
function modeCost() {
  console.log('--- what a decision costs, in milliseconds on this machine (' + process.platform + ', node ' + process.version + ') ---');
  console.log('    ' + SEEDS + ' seeds; each figure the median and the worst of its calls. Read it again on the machine the game is played on.');
  var rows = [['what', 'calls', 'median ms', 'worst ms']];
  var cs = seedsOf(function (seed) { return career(seed); });
  var CALLS = 200;
  ['talon', 'mule', 'longhaul', 'leviathan', 'trader'].forEach(function (h) {
    var recs = cs.map(function (c) { return c.hull(h, ['tradescan']); });
    var times = [];
    /* The 200 are spread over the seeds, an hour apart on each, on 50,000
     * cr; five calls first that are not counted, so the figure is the
     * code's and not the engine warming to it. */
    for (var i = -5; i < CALLS; i++) {
      var k = ((i % cs.length) + cs.length) % cs.length, c = cs[k], t = T0 + Math.floor(Math.abs(i) / cs.length) * 3600;
      var dt = ms(function () { FT.best(c.G, recs[k], c.sys, c.home.id, c.port, t, 50000, {}); });
      if (i >= 0) times.push(dt);
    }
    var q = qs(times, [0.5, 1]);
    rows.push(['one decision (FleetTrade.best), ' + h, String(times.length), q[0].toFixed(2), q[1].toFixed(2)]);
  });
  var one = [], five = [];
  cs.forEach(function (c) {
    var rec = c.hull('talon', ['tradescan']), sum = 0;
    [5000, 10000, 20000, 50000, 100000].forEach(function (stake) {
      var dt = ms(function () { FT.preview(c.G, rec, stake, T0); });
      one.push(dt); sum += dt;
    });
    five.push(sum);
  });
  var q1 = qs(one, [0.5, 1]), q5 = qs(five, [0.5, 1]);
  rows.push(['one preview (a Talon, one stake)', String(one.length), q1[0].toFixed(2), q1[1].toFixed(2)]);
  rows.push(['a desk refresh: five previews', String(five.length), q5[0].toFixed(2), q5[1].toFixed(2)]);
  /* A system nobody has built yet: the star nearest each seed's home
   * that has a faction, through the same Fleet.systemFor a career uses. */
  var first = [];
  cs.forEach(function (c) {
    career(c.seed);                                    // a fresh cache, and Fleet.systemFor pointed at it
    var near = c.gal.stars.filter(function (s) { return s.id !== c.home.id && s.factionId; })
      .sort(function (a, b) { return Galaxy.distance3(a, c.home) - Galaxy.distance3(b, c.home) || (a.id < b.id ? -1 : 1); })[0];
    if (near) first.push(ms(function () { Fleet.systemFor(near); }));
  });
  var qf = qs(first, [0.5, 1]);
  rows.push(['the first Fleet.systemFor of a system not yet built', String(first.length), qf[0].toFixed(2), qf[1].toFixed(2)]);
  table(rows);
  console.log('The limits these are read against (stage 1, task 8): one decision under 5 ms, a desk refresh of five previews under 16 ms.');
  skippedNote(cs);
}

({ order: modeOrder, four: modeFour, beside: modeBeside, least: modeLeast, floor: modeFloor, cost: modeCost })[mode]();
process.exit(0);
