/* fleettrade.test.js - the fleet's Trade order (2026-12-28).
 *
 *     node test/fleettrade.test.js
 *
 * The owner asked on 2026-12-28 for the ships of her fleet that she is not
 * flying to be able to trade on their own, and approved the design (which
 * gives such a ship a stake) the same day on the trading house's terms
 * (its hours at a clamp, its depth, its memory).
 *
 * This file grows with the order, a section a task. What it pins down so
 * far is the CHOOSING alone (stage 1, task 2):
 *   - a run is a legal export of her port, to another lit market, inside
 *     her hold, the shelf and the stake, priced as the house prices;
 *   - the measure is profit a day with the berth counted, the leg timed
 *     with the lot aboard, and the tonnage searched, not simply filled;
 *   - a run that lost money is not offered until it is forgotten;
 *   - with nothing to carry she runs empty to the port whose run is best;
 *   - a planner that gives a leg no time is reported, never trusted;
 *   - asked twice she answers the same, and nothing of hers is touched;
 *   - and the module never draws a random number, reads the live market
 *     or reads your ledger.
 * And TAKING THE ORDER (stage 1, task 3):
 *   - who may take it, each refusal a sentence, in a fixed order, and
 *     whether another stake would change the answer;
 *   - the stake leaves your purse with the order and nothing is decided;
 *   - it comes back when she is stood down and by every way she can leave
 *     your fleet, once;
 *   - and while she trades she is billed no weekly berth.
 * And THE RUN BOOKED (stage 1, task 4):
 *   - her first run is the one the preview showed, bought from the stake,
 *     with the house's berth and turn, on a leg the sky can draw;
 *   - a ship with no house account ever opened is booked all the same;
 *   - a month in one call is a month in thirty, whatever the order of the
 *     fleet list, wherever you stand, and across a save and a load;
 *   - what is above the stake is paid at each sale, and she never holds
 *     more than the stake nor less than nothing;
 *   - no pilot, no array, a dark port, a stopped clock or a worn stake
 *     ends the order with the stake back, and otherwise she waits a day;
 *   - a losing run is not tried again for a week, and what was already
 *     aboard is sold as profit where a port lists it.
 * And A LOAD CHANGES NOTHING (stage 1, task 5):
 *   - an order read from a save is checked field by field: one that
 *     cannot be what it says is ended in words on the load, and only the
 *     cash that could really have been held comes back;
 *   - a port or a good that is not there, or is only a name every object
 *     answers to, ends the order before she is moved or anything is sold;
 *   - a sale is never more than her hold has, and the saved footprint is
 *     mended to pairs of numbers;
 *   - and a shortfall on a shelf at her star prices her the same whether
 *     you are at that star or another, with the saved list left unpruned.
 *
 * The harness (the loading block, check, world and its hull) is the one in
 * test/tradingfirm.test.js, with missions.js and fleettrade.js loaded too.
 */
'use strict';
global.window = global;
var path = require('path');
var SRC = path.join(__dirname, '..', 'src');
['vec3', 'rng', 'slipspace', 'kepler', 'mining'].forEach(function (m) { require(path.join(SRC, m + '.js')); });
var Eco = require(path.join(SRC, 'economy.js'));
var Gen = require(path.join(SRC, 'generate.js'));
var Galaxy = require(path.join(SRC, 'galaxy.js'));
require(path.join(SRC, 'sim.js'));
var Combat = require(path.join(SRC, 'combat.js'));
var Crew = require(path.join(SRC, 'crew.js'));
var Fleet = require(path.join(SRC, 'fleet.js'));
var Missions = require(path.join(SRC, 'missions.js'));
require(path.join(SRC, 'tradeanalyser.js'));
var Journal = require(path.join(SRC, 'journal.js'));
var TF = require(path.join(SRC, 'tradingfirm.js'));
require(path.join(SRC, 'fleettrade.js'));
var FT = global.FleetTrade;
var Save = require(path.join(SRC, 'save.js'));

var pass = 0, fail = 0;
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  ok   ' + name); }
  else { fail++; console.log('  FAIL ' + name + (detail !== undefined ? '   ' + detail : '')); }
}
var DAY = 86400, Q = TF.QUARTER, T0 = 10 * DAY;

/* ---- a world ------------------------------------------------------------
 * A galaxy, its home system, the most developed civilian port in it, and a
 * firm there whose numbers the test may override. Each world has its own
 * system cache, so two worlds never share a market; `use()` points Fleet's
 * systemFor at this world's before anything is booked. */
function world(seed, opt) {
  opt = opt || {};
  var gal = Galaxy.build(seed), home = gal.home, cache = {};
  var sysFor = function (st) {
    if (!cache[st.id]) { cache[st.id] = Gen.generateSystem(st.seed, Galaxy.systemOpts(gal, st)); cache[st.id].starId = st.id; }
    return cache[st.id];
  };
  var sys = sysFor(home);
  var port = sys.ports.filter(function (p) { return TF.civilian(p, sys); })
    .sort(function (a, b) { return b.market.dev - a.market.dev || (a.id < b.id ? -1 : 1); })[0];
  var ship = { credits: opt.credits == null ? 500000 : opt.credits, cargo: {}, pos: { x: 0, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 0 },
               fwd: { x: 1, y: 0, z: 0 }, up: { x: 0, y: 0, z: 1 }, right: { x: 0, y: 1, z: 0 } };
  Combat.initShip(ship);
  ship.credits = opt.credits == null ? 500000 : opt.credits;
  var G = { seed: seed, t: T0, galaxy: gal, here: home, sys: sys, ship: ship, fleet: [], visited: {}, charted: {},
            standing: {}, wanted: {}, missions: [], doneMissions: {} };
  var firm = port ? TF.statsFor('test|' + seed, port) : null;
  if (firm && opt.rating) { firm.rating = opt.rating; firm.commission = TF.COMMISSION[opt.rating]; firm.minAccount = TF.MIN_ACCOUNT[opt.rating]; }
  if (firm && opt.capacity) firm.capacity = opt.capacity;
  if (firm && opt.minAccount !== undefined) firm.minAccount = opt.minAccount;
  var w = { G: G, gal: gal, home: home, sys: sys, port: port, firm: firm, cache: cache, sysFor: sysFor,
            use: function () { Fleet.systemFor = sysFor; return w; } };
  w.hull = function (id, hullId, pilotRating, at) {
    var s = {}; Combat.initShip(s);
    s.hullId = hullId || 'talon'; s.cargo = {}; s.fit = {};
    s.crew = pilotRating ? [Crew.make('Pilot ' + id, 'pilot', pilotRating)] : [];
    var rec = Fleet.park(G, s, (at || port).id, id);
    rec.id = id;                          // Fleet.record's id is off Game.t, absent here
    rec.portName = (at || port).name;
    rec.fuel = Combat.HULLS[rec.hullId].fuelCap;
    return rec;
  };
  return w.use();
}

/* A fleet ship that could take the order: a hull at the world's port with a
 * rating-3 pilot and the Market survey array in a utility slot. */
function ship(w, id, hull, at) {
  var rec = w.hull(id, hull, 3, at);
  rec.fit.utility1 = 'tradescan';
  return rec;
}

/* ---- choosing a run (task 2) ---------------------------------------------- */
console.log('choosing a run');
var w = world('kawartha'); w.use();
var G = w.G, sys = w.sys, A = w.port, star = w.home.id;
var kes = ship(w, 'kes', 'talon');
var runs = FT.runsFrom(G, kes, sys, star, A, T0, 20000, {});
check('a home system has runs from its best port', runs.length > 0, runs.length);
var r = runs[0];
check('best first', runs.every(function (x, i) { return i === 0 || runs[i - 1].perDay >= x.perDay; }));
check('a legal export of this port', TF.legalGood(r.cid) && (A.market.rows[r.cid].exporter || r.cid === Eco.FUEL_ID));
check('to another lit market that lists it', r.to !== A.id && !!sys.byId[r.to].market.rows[r.cid] && !sys.byId[r.to].dark);
check('inside hold, shelf and stake', r.qty >= 1 && r.qty <= Fleet.capacityOf(kes).cargoCap && r.cost > 0 && r.cost <= 20000);
check('the cost is the house\'s sliced price', r.cost === Math.round(TF.lotValue(A, r.cid, TF.stockAt(G, star, A, r.cid, T0, 1, TF.orderTerms()), r.qty, +1, true, 1.7)));
check('the turn is the house\'s', r.turn === (r.leg.local ? 12 * 3600 : 1.5 * DAY));
var ghost = JSON.parse(JSON.stringify(kes)); ghost.cargo = {}; ghost.cargo[r.cid] = r.qty;
check('the leg is timed with the load aboard', r.travel === Fleet.planLeg(ghost, sys, r.to).cruise && r.travel > Fleet.planLeg(kes, sys, r.to).cruise);
check('her own record was not touched', Object.keys(kes.cargo || {}).length === 0);
var berth = TF.berthPerDay(kes) * Math.max(1, r.turn / DAY);
check('profit per day counts the berth', Math.abs(r.perDay - (r.profit - berth) / ((r.turn + r.travel) / DAY)) < 1e-6);
check('every run clears the floor', runs.every(function (x) { return x.profit - TF.berthPerDay(kes) * Math.max(1, x.turn / DAY) >= Math.max(FT.TUNE.floorMin, FT.TUNE.floorFrac * x.cost); }));
check('asked twice, the same answer', JSON.stringify(FT.runsFrom(G, kes, sys, star, A, T0, 20000, {})[0]) === JSON.stringify(r));

/* Not simply a full hold: a Mule on a small stake leaves room. */
var mule = ship(w, 'mule', 'mule');
var m = FT.runsFrom(G, mule, sys, star, A, T0, 20000, {})[0];
check('the lot is one of the eighths of the most she could take', m.qty < Fleet.capacityOf(mule).cargoCap);
check('a bigger stake never does worse', FT.runsFrom(G, mule, sys, star, A, T0, 100000, {})[0].perDay >= m.perDay - 1e-6);

var b = {}; b[r.to + '|' + r.cid] = T0 + DAY;
check('a burnt run is not offered', !FT.runsFrom(G, kes, sys, star, A, T0, 20000, b).some(function (x) { return x.to === r.to && x.cid === r.cid; }));
b[r.to + '|' + r.cid] = T0 - 1;
check('until it is forgotten', FT.runsFrom(G, kes, sys, star, A, T0, 20000, b)[0].cid === r.cid);
check('no stake, no run', FT.runsFrom(G, kes, sys, star, A, T0, 0, {}).length === 0 && FT.best(G, kes, sys, star, A, T0, 0, {}) === null);
var keepFloor = FT.TUNE.floorMin; FT.TUNE.floorMin = 1e9;
check('nothing clears an impossible floor', FT.best(G, kes, sys, star, A, T0, 20000, {}) === null);
FT.TUNE.floorMin = keepFloor;
sys.byId[r.to].dark = true;
check('a dark port is nowhere to sell', !FT.runsFrom(G, kes, sys, star, A, T0, 20000, {}).some(function (x) { return x.to === r.to; }));
sys.byId[r.to].dark = false;

/* Running empty. Every port of this system has runs, so the case is forced: every run
 * from A is burnt, and she must hop to the port whose best run is best. */
var allBurnt = {}; runs.forEach(function (x) { allBurnt[x.to + '|' + x.cid] = T0 + 1; });
check('with every run from here burnt there is nothing to carry', FT.runsFrom(G, kes, sys, star, A, T0, 20000, allBurnt).length === 0);
var e = FT.best(G, kes, sys, star, A, T0, 20000, allBurnt);
check('so she runs empty to a port that has one', e && e.kind === 'empty' && e.to !== A.id && e.then.cost > 0 && e.perDay > 0, JSON.stringify(e));
var atC = JSON.parse(JSON.stringify(kes)); atC.port = e.to;
check('and the run she is promised is that port\'s best when she gets there, light', e.travel === Fleet.planLeg(kes, sys, e.to).cruise &&
  JSON.stringify(e.then) === JSON.stringify(FT.runsFrom(G, atC, sys, star, sys.byId[e.to], T0 + e.turn + e.travel, 20000, allBurnt)[0]));

/* A planner that gives a leg no time (Review Focus 2). */
var pl0 = Fleet.planLeg; Fleet.planLeg = function () { var l = pl0.apply(this, arguments); if (l) l.cruise = NaN; return l; };
var stuckRuns = FT.runsFrom(G, kes, sys, star, A, T0, 20000, {}), stuckBest = FT.best(G, kes, sys, star, A, T0, 20000, {}), stuckPv = FT.preview(G, kes, 20000, T0);
Fleet.planLeg = pl0;
check('a leg with no time is never a run, and the chooser says so', stuckRuns.length === 0 && stuckRuns.stuck === true && stuckBest.kind === 'stuck' && !stuckPv.ok && stuckPv.why === 'her clock stopped');
check('an honest planner is not stuck', !runs.stuck);

var pv = FT.preview(G, kes, 20000, T0);
check('the preview is the same run', pv.ok && pv.plan.kind === 'carry' && pv.plan.run.cid === r.cid && pv.plan.run.qty === r.qty);
check('and reads as the design has it', /^\d+ t of [a-z ]+ to .+: [\d,]+ cr in [\d.]+ (min|h|d)  ·  [\d.]+ % of the stake a day$/.test(pv.text), pv.text);
check('the most she could use is a real sum', FT.mostUseful(G, kes, T0) >= r.cost);

var src = require('fs').readFileSync(require('path').join(__dirname, '../src/fleettrade.js'), 'utf8');
check('no Math.random', !/Math\.random/.test(src));
var code = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
check('she never reads the live market', !/\.\s*(stock|price|lotPrice|priceAt|ledgerAt|systemAnalysis|analyticStock|quoteStock)\s*\(/.test(code));
/* The ledger is written (Task 6), never read: the guard, an unshift, and the cut to six lines. */
check('nor your ledger', (code.match(/ledgerLog[^\n]{0,12}/g) || []).every(function (s) { return /^ledgerLog(\)|\.unshift\(|\.length\s*[>=] )/.test(s); }));

/* The house's booking loop asks this module, once it is loaded, whether
 * anyone trades and when each is due (TradingFirm.book). From the task
 * that loads the file into the game those two answers must exist, or the
 * loop throws on every frame of a career with no Trade ship in it. */
console.log('\nloaded beside the house');
check('nobody trades yet', FT.any(G) === false && FT.any({}) === false && FT.any(null) === false);
check('a ship with no order is never due', FT.nextAt(kes) === undefined && FT.nextAt(null) === undefined);
kes.merchant = { next: T0 + 5 * DAY };
check('a marked record is counted, and due when it says', FT.any(G) === true && FT.nextAt(kes) === T0 + 5 * DAY);
var booked = null; try { booked = TF.book(G, T0 + DAY); } catch (err) { booked = String(err); }
check('the house books past her while she is not due', Array.isArray(booked) && booked.length === 0, String(booked));
kes.merchant = null;
try { booked = TF.book(G, T0 + DAY); } catch (err2) { booked = String(err2); }
check('and books with nobody trading at all', Array.isArray(booked) && booked.length === 0 && !G.firms, String(booked));

/* ---- taking the order, the stake, and every way out (task 3) ----------------
 * Every refusal is a sentence and is given in a fixed order; the stake
 * leaves your purse when she takes the order and comes back by every way
 * the order can end, a ship leaving the fleet included (Fleet.remove);
 * while she trades she is billed no weekly berth. */
console.log('\ntaking the order');
var w3 = world('kawartha'); w3.use();
var G3 = w3.G, LEAST = FT.TUNE.leastStake;
function fresh(id, hull) { return ship(w3, id, hull || 'talon'); }
function why(rec, stake) { var r = FT.canTrade(G3, rec, stake === undefined ? LEAST : stake); return r.ok ? 'OK' : r.why; }
var k = fresh('k1');
check('a fitted, crewed ship on a clamp may', why(k) === 'OK');
check('no ship', why(null) === 'no such ship');
var p = fresh('p1'); p.partner = { name: 'Ines Okoro' };
check('a partner\'s ship', why(p) === 'Ines Okoro\'s ship: she is not yours to command');
var h = fresh('h1'); h.trade = { contract: 'x' };
check('lent to a house', /^she trades for .* - stand her down first$/.test(why(h)));
var wk = fresh('w1'); wk.work = { siteName: 'Brann' };
check('working', why(wk) === 'she is working Brann - recall her first');
var fo = fresh('f1'); fo.follow = {};
check('following', why(fo) === 'she is following you - tell her to hold first');
var uw = fresh('u1'); uw.order = { to: 'x', toName: 'X' };
check('under way', why(uw) === 'she is already under way');
var os = fresh('s1'); os.order = { kind: 'come', on: true, meet: { name: 'high over Mirven IV' } };
check('holding station where you called her is not "under way"', why(os) === 'she is on station high over Mirven IV - order her to a port first');
var ob = fresh('o1'); ob.orbit = { body: 'b1', name: 'Mirven IV' };
check('in orbit', why(ob) === 'she is in orbit about Mirven IV - order her to a port first');
var lo = fresh('o2'); lo.orbit = { off: true, name: 'Carrow Ring' };
check('lying off a port', why(lo) === 'she is lying off Carrow Ring - order her to a port first');
var np = fresh('n1'); np.crew = [];
check('no pilot', why(np) === 'nobody aboard can helm her');
var ar = fresh('a1'); ar.arrears = 300;
check('in arrears', why(ar) === 'the harbour will not release her — 300 cr owed');
var na = fresh('na'); na.fit = {};
check('no array', why(na) === 'she has no market survey array fitted');
var nh = fresh('nh'), cap0 = Fleet.capacityOf;
Fleet.capacityOf = function () { var c = cap0.apply(this, arguments); c.cargoCap = 0; return c; };
check('no hold', why(nh) === 'she has no hold to trade with'); Fleet.capacityOf = cap0;
var gone = fresh('g1'); gone.port = 'nowhere';
check('no clamp here', why(gone) === 'her clamp is not in this system');
var dk = fresh('d1'); w3.port.dark = true;
check('a dark port', why(dk) === 'her port has no market to trade at'); w3.port.dark = false;
var others = w3.sys.ports.filter(function (q) { return q !== w3.port && q.market && !q.dark; });
others.forEach(function (q) { q.dark = true; });
check('one market is no trade', why(dk) === 'there is only one market in this system');
others.forEach(function (q) { q.dark = false; });
var cb = fresh('c1'); var bad = Object.keys(Eco.BY_ID).filter(function (c) { return Eco.BY_ID[c].contraband; })[0]; cb.cargo = {}; cb.cargo[bad] = 4;
check('contraband aboard, named', why(cb) === 'she has 4 t of ' + TF.goodName(bad) + ' aboard that she may not trade - unload her first');
var fr = fresh('m1'); G3.missions.push({ id: 'mm', carrier: 'm1', cid: 'alloys', tonnes: 12 });
check('the harness has the contracts module', typeof Missions.carriedBy === 'function');
check('contract freight aboard, named', why(fr) === 'she is carrying 12 t of ' + TF.goodName('alloys') + ' on contract - deliver it first'); G3.missions.length = 0;
check('not a whole number', why(k, 5000.5) === 'a stake is a whole number of credits' && why(k, '5000') === 'a stake is a whole number of credits' && why(k, NaN) === 'a stake is a whole number of credits');
check('below the least stake', why(k, LEAST - 1) === 'the least stake is ' + LEAST.toLocaleString('en-US') + ' cr');
check('above the most', why(k, FT.STAKE_MAX + 1) === 'the most a ship can be staked is 10,000,000 cr');
check('a refusal says whether another stake would change it', FT.canTrade(G3, k, LEAST - 1).stake === true && FT.canTrade(G3, k, 0.5).stake === true && !FT.canTrade(G3, na, LEAST).stake && !FT.canTrade(G3, null, LEAST).stake);
G3.ship.credits = LEAST - 1;
check('more than your purse, both figures', why(k) === 'you have ' + (LEAST - 1).toLocaleString('en-US') + ' cr, and the stake is ' + LEAST.toLocaleString('en-US') + ' cr');
check('a refused order takes nothing', !FT.give(G3, k, LEAST, T0).ok && G3.ship.credits === LEAST - 1 && !k.merchant);

console.log('\nthe stake, and every way out');
G3.ship.credits = 100000;
var g = FT.give(G3, k, 20000, T0);
check('the stake leaves your purse when she takes the order', g.ok && G3.ship.credits === 80000 && k.merchant.cash === 20000 && k.merchant.stake === 20000);
check('she is due at once and has decided nothing', FT.nextAt(k) === T0 && k.merchant.phase === 'idle' && FT.any(G3));
check('twice is refused', why(k, 20000) === 'she is trading already');
check('pay refuses what is not a sum', !FT.pay(G3, NaN) && !FT.pay(G3, -1) && !FT.pay(G3, Infinity) && !FT.pay(G3, '5') && G3.ship.credits === 80000);
check('and pays what is', FT.pay(G3, 0) && FT.pay(G3, 5) && G3.ship.credits === 80005); G3.ship.credits = 80000;
var sd = Fleet.recall(G3, k, T0 + 60);
check('stood down idle: the order ends at once and the stake is back', sd.ok && sd.at === T0 + 60 && !k.merchant && G3.ship.credits === 100000 && k.berthTo === T0 + 60);
check('a ship that is not trading still says so', Fleet.recall(G3, k, T0).why === 'she is not working');

/* Every way she can leave the fleet returns what she holds first. */
['sold', 'taken', 'boarded', 'partner', 'lost', 'foreclosed'].forEach(function (how, i) {
  var r = fresh('out' + i); G3.ship.credits = 50000;
  FT.give(G3, r, 20000, T0); r.merchant.cash = 13000; r.merchant.phase = 'leg';
  r.merchant.leg = { kind: 'local', from: r.port, to: r.port, t0: T0, arrive: T0 + DAY, cid: null, qty: 0, cost: 0 };
  var out = Fleet.remove(G3, r.id);
  check('removed (' + how + '): what she held is yours first', out === r && G3.ship.credits === 43000 && !r.merchant, G3.ship.credits);
});
var f2 = fresh('fc'); G3.ship.credits = 20000; FT.give(G3, f2, 20000, T0); f2.arrears = 0; f2.berthTo = T0 - 400 * DAY;
/* Nothing is due: Fleet.settle books the trading house's loop (fleet.js:359), which would
 * send a due ship to FT.step, and step is Task 4's. Only the berth rule is under test. */
f2.merchant.next = T0 + 2 * DAY;
G3.ship.credits = 0; Fleet.settle(G3, T0 + DAY);
check('a trading ship is not billed weekly berth and is not foreclosed', !!Fleet.byId(G3, 'fc') && !(f2.arrears > 0));
check('ending twice pays once', FT.endFor(G3, f2, T0, 'x').ok && !FT.endFor(G3, f2, T0, 'x').ok);

/* Beyond the plan's list: the leg case of standing down, and the one sum. */
var lg = fresh('leg1'); G3.ship.credits = 30000; FT.give(G3, lg, 20000, T0);
lg.cargo = { alloys: 7 }; lg.merchant.cash = 12000; lg.merchant.basis = 9000; lg.merchant.paid = 500;
check('what she has made is one sum', FT.madeOf(lg) === 500 + 12000 + 9000 - 20000 && FT.madeOf(k) === 0);
lg.merchant.phase = 'leg';
lg.merchant.leg = { kind: 'local', from: lg.port, to: lg.port, t0: T0, arrive: T0 + DAY, cid: 'alloys', qty: 7, cost: 9000 };
var s1 = Fleet.recall(G3, lg, T0 + 60), s2 = Fleet.recall(G3, lg, T0 + 120);
check('stood down on a leg she finishes it: nothing is paid yet', s1.ok && s1.at === T0 + DAY && lg.merchant.stop === true && G3.ship.credits === 10000);
check('asked twice, the same arrival', s2.ok && s2.at === s1.at);
check('nobody to stand down', FT.standDown(G3, k, T0).why === 'she is not trading' && FT.standDown(G3, null, T0).why === 'she is not trading');
var portWas = lg.port, wagesWas = lg.wagesTo, e3 = FT.endFor(G3, lg, T0 + 90, 'x');
check('the ending pays what she held and leaves her port, cargo and wages alone', e3.ok && e3.paid === 12000 && G3.ship.credits === 22000 &&
  lg.port === portWas && lg.cargo.alloys === 7 && lg.wagesTo === wagesWas && lg.berthTo === T0 + 90);
var hx = fresh('hx'); G3.ship.credits = 20000; FT.give(G3, hx, 20000, T0); hx.merchant.cash = 'lots';
var e4 = FT.endFor(G3, hx, T0, 'x');
check('a holding that is not a sum is not paid, and the order still ends', e4.ok && e4.paid === 0 && G3.ship.credits === 0 && !hx.merchant);

/* ---- the run booked (task 4) ------------------------------------------------ */
console.log('\na run, booked');
function digest(w) {
  var G = w.G;
  return JSON.stringify([Math.round(G.ship.credits),
    (G.firms ? G.firms.contracts : []).map(function (c) { return [c.firmKey, Math.round(c.cash), c.legs, JSON.stringify(c.log)]; }),
    G.fleet.slice().sort(function (a, b) { return a.id < b.id ? -1 : 1; }).map(function (r) { return [r.id, r.port, JSON.stringify(r.cargo), JSON.stringify(r.trade), JSON.stringify(r.merchant)]; }),
    Object.keys((G.firms && G.firms.foot) || {}).sort().map(function (k) { return [k, G.firms.foot[k]]; })]);
}
var w4 = world('kawartha'); w4.use();
var G4 = w4.G, s4 = ship(w4, 'kes', 'talon');
var pv4 = FT.preview(G4, s4, 20000, T0);
FT.give(G4, s4, 20000, T0);
check('no account has ever been opened here', !G4.firms);
TF.book(G4, T0);
var L = s4.merchant.leg, run = pv4.plan.run;
check('her first run is the one the preview showed', s4.merchant.phase === 'leg' && L.cid === run.cid && L.qty === run.qty && L.to === run.to && L.cost === run.cost);
check('the cargo is aboard and paid for from the stake', s4.cargo[L.cid] === L.qty && s4.merchant.cash === 20000 - L.cost - L.berth && s4.merchant.basis === L.cost);
check('the stop\'s berth is the house\'s', L.berth === Math.round(TF.berthPerDay(s4) * Math.max(1, run.turn / DAY)));
check('she casts off after the turn and arrives after the laden leg', L.t0 === T0 + run.turn && L.arrive === L.t0 + run.travel && s4.merchant.next === L.arrive);
check('the leg is a route the sky can draw', L.kind === 'local' && L.from === w4.port.id && typeof L.parentId !== 'undefined' && L.distance > 0 && L.cruise === run.travel);
check('the market felt it', w4.port.market.ledger[L.cid].q === -L.qty);
check('and the footprint has it, in the shape the save keeps', Array.isArray(G4.firms.contracts) && G4.firms.contracts.length === 0 && Object.keys(G4.firms.foot).length === 1);
check('your purse has only lost the stake', G4.ship.credits === 500000 - 20000);
check('booking again does nothing', TF.book(G4, L.arrive - 1).length === 0 && s4.merchant.leg === L);
var before = G4.ship.credits;
TF.book(G4, L.arrive);
var M = s4.merchant;
check('she sold where she said', s4.port === L.to && M.runs === 1 && !(L.cid in s4.cargo && s4.cargo[L.cid] > 0));
check('the stake is whole again and the profit is yours', M.cash + M.basis <= 20000 && G4.ship.credits - before === M.paid && M.paid >= 0);
check('made is one sum', FT.madeOf(s4) === M.paid + M.cash + M.basis - M.stake);
check('the run is on her log', M.log.length === 1 && /^\d+ t .+ → .+  [+-][\d,]+ cr$/.test(M.log[0]), M.log[0]);
check('and she has already decided again', M.next > L.arrive);

console.log('\na month in one call and in thirty, a house hull and a Trade ship on one lane');
function lane(seed) {
  var w = world(seed, { rating: 3, capacity: 3, minAccount: 0 }); w.use();
  var hh = w.hull('h-a', 'talon', 3), mm = ship(w, 'm-a', 'talon'), m2 = ship(w, 'm-b', 'mule');
  TF.engage(w.G, w.firm, w.port, w.sys, { hulls: [hh.id], budget: 40000 }, T0);
  FT.give(w.G, mm, 20000, T0); FT.give(w.G, m2, 50000, T0);
  return w;
}
var END = T0 + 30 * DAY, one = lane('kawartha'), many = lane('kawartha'), rev = lane('kawartha');
one.use(); TF.book(one.G, END);
check('booked again at the same instant: nothing', TF.book(one.G, END).length === 0);
many.use(); for (var d = 1; d <= 30; d++) TF.book(many.G, T0 + d * DAY);
check('a month in one call is a month in thirty', digest(one) === digest(many));
rev.use(); rev.G.fleet.reverse(); TF.book(rev.G, END);
check('and the fleet list\'s order does not matter', digest(one) === digest(rev));
/* Wherever you are (Goal 4): the same month booked with you at another star, so her system
 * comes from Fleet.systemFor and not from G.sys. */
var away = lane('kawartha'); away.use();
var elsewhere = away.gal.stars.filter(function (s) { return s.id !== away.home.id; })[0];
away.G.here = elsewhere; away.G.sys = away.sysFor(elsewhere); TF.book(away.G, END);
check('and it is the same month with you at another star', digest(one) === digest(away));
var mm1 = Fleet.byId(one.G, 'm-a'), hh1 = Fleet.byId(one.G, 'h-a');
check('both really traded', mm1.merchant.runs > 2 && TF.contractFor(one.G, hh1).legs > 2, mm1.merchant.runs);
check('she never held more than her stake, nor less than nothing', mm1.merchant.cash >= 0 && mm1.merchant.cash <= 20000);
check('all three wrote one footprint', Object.keys(one.G.firms.foot).length > 2);

console.log('\nsaved in the middle of a run');
var A5 = lane('kawartha'); A5.use(); TF.book(A5.G, T0 + 9.3 * DAY);
var mid = Fleet.byId(A5.G, 'm-a');
check('she is saved in the middle of a run', mid.merchant.phase === 'leg' && mid.merchant.leg.arrive > T0 + 9.3 * DAY, mid.merchant.phase);
var snap = JSON.parse(JSON.stringify(Save.snapshot(A5.G)));
var B5 = world('kawartha', { rating: 3, capacity: 3, minAccount: 0 });
B5.G.fleet = snap.fleet; B5.G.firms = snap.firms; B5.G.t = snap.t; B5.G.ship.credits = snap.ship.credits;
A5.use(); TF.book(A5.G, T0 + 40 * DAY); B5.use(); TF.book(B5.G, T0 + 40 * DAY);
check('a reload trades exactly as no reload would have', digest(A5) === digest(B5));
check('on save version 6', snap.v === 6);

console.log('\nwhat ends her, and waiting');
var w6 = world('kawartha'); w6.use(); var G6 = w6.G;
function going(id) { var r = ship(w6, id, 'talon'); G6.ship.credits = 100000; FT.give(G6, r, 20000, T0); return r; }
var a6 = going('a'); a6.crew = []; TF.book(G6, T0);
check('nobody at the helm: the order ends there and the stake is back', !a6.merchant && G6.ship.credits === 100000);
var b6 = going('b'); b6.fit = {}; TF.book(G6, T0);
check('her array taken out: ended, stake back', !b6.merchant && G6.ship.credits === 100000);
var c6 = going('c'); w6.port.dark = true; TF.book(G6, T0);
check('her port gone dark: ended, stake back', !c6.merchant && G6.ship.credits === 100000); w6.port.dark = false;
var d6 = going('d'); var fm = FT.TUNE.floorMin; FT.TUNE.floorMin = 1e9; TF.book(G6, T0);
check('nothing pays: she waits a day and pays a day\'s berth', d6.merchant.next === T0 + DAY && d6.merchant.waits === 1 && d6.merchant.cash === 20000 - Math.round(TF.berthPerDay(d6)));
TF.book(G6, T0 + 30 * DAY);
check('she goes on waiting while she can pay her berth', !!d6.merchant && d6.merchant.waits === 31, d6.merchant && d6.merchant.waits);
TF.book(G6, T0 + 400 * DAY);
check('and a stake worn below a day\'s berth ends the order with what is left', !d6.merchant && G6.ship.credits >= 80000 && G6.ship.credits < 80000 + Math.round(TF.berthPerDay(d6)), G6.ship.credits);
/* Staked at the least stake, her first idle day must not end the order (Decision 4). */
var d7 = ship(w6, 'd7', 'talon'); G6.ship.credits = 100000; FT.give(G6, d7, FT.TUNE.leastStake, T0 + 400 * DAY);
TF.book(G6, T0 + 402 * DAY);
check('on the least stake she waits more than one day', !!d7.merchant && d7.merchant.waits === 3, d7.merchant && d7.merchant.waits);
TF.book(G6, T0 + 800 * DAY);
check('and still ends, with what is left', !d7.merchant && G6.ship.credits >= 100000 - FT.TUNE.leastStake && G6.ship.credits < 100000 - FT.TUNE.leastStake + Math.round(TF.berthPerDay(d7)));
FT.TUNE.floorMin = fm;
/* The wear is what stops her: a run would clear on her whole stake, not on what is left. */
var d8 = going('d8'); d8.merchant.cash = 250; TF.book(G6, T0);
check('worn down with runs she can no longer afford: ended at once, not left waiting', !d8.merchant && G6.ship.credits === 80250, G6.ship.credits);
var e6 = going('e'); TF.book(G6, T0); var at6 = Fleet.recall(G6, e6, T0 + 60);
check('stood down on a leg: she finishes it', at6.ok && at6.at === e6.merchant.leg.arrive && e6.merchant.stop === true);
var to6 = e6.merchant.leg.to, c0 = G6.ship.credits; TF.book(G6, at6.at);
check('sells, berths where she sold, and the stake and the last profit are paid', !e6.merchant && e6.port === to6 && G6.ship.credits > c0 && e6.berthTo === at6.at);
var f6 = going('f'); var pl = Fleet.planLeg; Fleet.planLeg = function () { var l = pl.apply(this, arguments); l.cruise = NaN; return l; };
var passes = 0, st = FT.step; FT.step = function () { passes++; return st.apply(this, arguments); };
TF.book(G6, T0 + DAY); Fleet.planLeg = pl; FT.step = st;
check('a clock that would not move ends the order in a handful of passes, with nothing bought', !f6.merchant && passes < 5 && G6.ship.credits === 100000 && Object.keys(f6.cargo || {}).length === 0, passes + ' ' + G6.ship.credits);
var g6 = going('g'); TF.book(G6, T0 + 2 * DAY); var lg = g6.merchant.leg;
if (lg && lg.cid) { g6.merchant.leg.cost = 1e7; TF.book(G6, lg.arrive);
  check('a run that lost money is not tried again for a week', g6.merchant.burnt[lg.to + '|' + lg.cid] === lg.arrive + 7 * DAY); }
var h6 = going('h'); h6.cargo = { alloys: 3 }; TF.book(G6, T0);
check('legal cargo already aboard rides with her first lot', h6.cargo.alloys >= 3);
/* ...and is sold where a port lists it, as profit (Decision 7). Two careers, alike but for
 * 3 t of a good her first port of call lists and does not sell. */
function landed(extra) {
  var w = world('kawartha'); w.use(); var r = ship(w, 'h', 'talon'); FT.give(w.G, r, 20000, T0); TF.book(w.G, T0);
  var lg = r.merchant.leg, rows = w.sys.byId[lg.to].market.rows;
  var x = w.sys.byId[lg.to].market.order.filter(function (c) { return TF.legalGood(c) && c !== lg.cid && c !== Eco.FUEL_ID && !rows[c].exporter; })[0];
  if (extra) r.cargo[x] = extra;
  TF.book(w.G, lg.arrive); return { r: r, x: x };
}
var plain = landed(0), laden = landed(3);
check('what she had aboard is sold at her first port that lists it', !!laden.x && !(laden.r.cargo[laden.x] > 0));
check('and counts as profit', FT.madeOf(laden.r) > FT.madeOf(plain.r), FT.madeOf(laden.r) + ' ' + FT.madeOf(plain.r));

console.log('\nseveral ships');
var w7 = world('kawartha'); w7.use();
var x1 = ship(w7, 'x1', 'mule'), x2 = ship(w7, 'x2', 'mule');
FT.give(w7.G, x1, 100000, T0); FT.give(w7.G, x2, 100000, T0); TF.book(w7.G, T0);
var l1 = x1.merchant.leg, l2 = x2.merchant.leg;
check('the second sees the first\'s purchase', !l1 || !l2 || l1.cid !== l2.cid || l1.to !== l2.to || l2.qty < l1.qty || l2.cost / l2.qty > l1.cost / l1.qty);

/* ---- a load changes nothing (task 5) ----------------------------------------- */
console.log('\na save is a stranger\'s file');
function loaded(change) {
  var a = world('kawartha'); a.use(); var s = ship(a, 'kes', 'talon');
  FT.give(a.G, s, 20000, T0); TF.book(a.G, T0);
  var snap = JSON.parse(JSON.stringify(Save.snapshot(a.G))); change(snap.fleet[0], snap);
  var b = world('kawartha'); b.use(); b.G.ship.credits = 1000;
  b.G.fleet = snap.fleet; b.G.firms = snap.firms; b.lines = FT.onLoad(b.G); return b;
}
var ok5 = loaded(function () {});
check('a good record loads with her order standing and says nothing', !!ok5.G.fleet[0].merchant && ok5.lines.length === 0 && ok5.G.ship.credits === 1000);
[['a stake that is a string', function (r) { r.merchant.stake = '1e9'; }, 0],
 ['a stake past the bound', function (r) { r.merchant.stake = 1e9; r.merchant.cash = 1e9; }, 0],
 ['negative cash', function (r) { r.merchant.cash = -5; }, 0],
 ['cash above the stake', function (r) { r.merchant.cash = 5e6; }, 0],
 ['a clock that is null', function (r) { r.merchant.next = null; }, null],
 ['a leg that arrives before it began', function (r) { r.merchant.leg.arrive = 0; }, null],
 ['a phase nobody wrote', function (r) { r.merchant.phase = 'x'; }, null],
 ['a stop that is not yes or no', function (r) { r.merchant.stop = 'soon'; }, null],
 ['letters told that are a list', function (r) { r.merchant.told = [1]; }, null],
 ['a day\'s sum that is not a number', function (r) { r.merchant.day = { d: 10, n: 1, cr: 'lots', t: T0 }; }, null],
 ['a day with a count that is not a count', function (r) { r.merchant.day = { d: 10, n: -1, cr: 5, t: T0 }; }, null],
 ['two sets of orders', function (r) { r.trade = { contract: 'x' }; }, null],
 ['an order that is an array', function (r) { r.merchant = [1]; }, 0]
].forEach(function (c) {
  var b = loaded(c[1]), rec = b.G.fleet[0];
  check(c[0] + ': the order is ended in words and nothing throws', !rec.merchant && b.lines.length === 1 && /could not be read from the save and is ended: [\d,]+ cr returned$/.test(b.lines[0]), b.lines[0]);
  if (c[2] === 0) check(c[0] + ': nothing is paid that was not held', b.G.ship.credits === 1000);
  else check(c[0] + ': the cash she really held comes back', b.G.ship.credits >= 1000 && b.G.ship.credits <= 21000);
});
[['a leg to a port that does not exist', function (r) { r.merchant.leg.to = 'nowhere'; }],
 ['a leg to a port that is a prototype\'s', function (r) { r.merchant.leg.to = '__proto__'; }],
 ['a leg from a port that is a prototype\'s', function (r) { r.merchant.leg.from = 'constructor'; }],
 ['a berth that is a prototype\'s', function (r) { r.port = '__proto__'; }],
 ['a good that is contraband', function (r) { r.merchant.leg.cid = Object.keys(Eco.BY_ID).filter(function (c) { return Eco.BY_ID[c].contraband; })[0]; }],
 ['a good that is not a good', function (r) { r.merchant.leg.cid = '__proto__'; }],
 ['another that is not a good', function (r) { r.merchant.leg.cid = 'constructor'; }]
].forEach(function (c) {
  var b = loaded(c[1]), rec = b.G.fleet[0], t = rec.merchant ? rec.merchant.next : T0, port0 = rec.port, foot0 = JSON.stringify(b.G.firms.foot);
  check(c[0] + ': the shape passes on load', !!rec.merchant);
  TF.book(b.G, t);
  check(c[0] + ': ended before it is booked, and what she held comes back', !rec.merchant && b.G.ship.credits >= 1000);
  check(c[0] + ': she was not moved and nothing was sold', rec.port === port0 && JSON.stringify(b.G.firms.foot) === foot0);
});
var odd = loaded(function (r) { r.cargo.constructor = 2; }), orec = odd.G.fleet[0], oleg = orec.merchant.leg;
TF.book(odd.G, oleg.arrive);
check('cargo that is not a good is not sold as one (Decision 7)', orec.port === oleg.to && orec.cargo.constructor === 2);
var big = loaded(function (r) { r.merchant.leg.qty = 99999; }), br = big.G.fleet[0], bigCid = br.merchant.leg.cid, had = br.cargo[bigCid];
TF.book(big.G, br.merchant.next);
/* Of the good she carried (2026-12-31). This read every row of the footprint, and passed only
 * while her next purchase happened to be no bigger than this sale: with a sea terminal at
 * Harrow she sells her 7 t there and loads 11 t of another good for the next leg, which is
 * no sale at all and failed the check. */
check('a sale is never more than her hold has', big.G.firms.foot && Object.keys(big.G.firms.foot).filter(function (k) { return k.split('|')[2] === bigCid; }).every(function (k) { return big.G.firms.foot[k].every(function (e) { return Math.abs(e[1]) <= had; }); }));
var ft = loaded(function (r, s) { s.firms.foot.junk = 'x'; s.firms.foot.half = [[1, 2], ['a', 3], [4], [5, Infinity], null]; });
check('footprint entries are pairs of finite numbers, or they are dropped', ft.G.firms.foot.junk === undefined && JSON.stringify(ft.G.firms.foot.half) === '[[1,2]]');

/* Wherever you are, with the mend in the comparison: a shortfall on the shelf she first
 * buys from, attached as entering her system attaches it in one career, and as a far
 * system's is attached (`{ star, keep }`, what main.js systemFor now does) in the other. */
var ST = require(path.join(SRC, 'shiptrade.js'));
function short(w) { w.G.shipTrade = { shorts: [{ star: w.home.id, port: w.port.id, cid: pv4.plan.run.cid, qty: 40, at: T0 - DAY, period: DAY }] }; }
var atHome = lane('kawartha'); short(atHome); ST.attach(atHome.G, atHome.sys, T0);
atHome.use(); TF.book(atHome.G, END);
var afar = lane('kawartha'); short(afar);
var star2 = afar.gal.stars.filter(function (s) { return s.id !== afar.home.id; })[0];
afar.G.here = star2; afar.G.sys = afar.sysFor(star2);
Fleet.systemFor = function (st) { var s = afar.sysFor(st); ST.attach(afar.G, s, afar.G.t, { star: st.id, keep: true }); return s; };
TF.book(afar.G, END);
check('a shortfall at her star is priced the same from home and from afar', digest(atHome) === digest(afar));
check('and it was felt', digest(atHome) !== digest(one));
check('booking from afar pruned nothing', afar.G.shipTrade.shorts.length === 1);

/* ---- what the first review found (2026-12-29) --------------------------------
 * THE UNSAVED LEDGER, REACHED SIDEWAYS. The market keeps its own ledger of
 * recent trades on each shelf (Economy.applyTrade writes it for every lot,
 * hers included, and leaving a port's range writes it too). It is not in
 * a save. The house's closed form reads the chips entry of it to pace a
 * port's chip-fed factories (economy.js chipPace), so until this fix her
 * price for computers, robotics and AI cores at a port that makes them
 * hung on that ledger, and a reload priced them differently. The grep
 * above only reads fleettrade.js and could not see a read two modules
 * away; these two run it instead. */
console.log('\nthe unsaved market ledger never reaches her prices');
var wc = world('kawartha'); wc.use();
var chipFed = null;
wc.sys.ports.forEach(function (p) {
  var ch = p.market && p.market.rows.chips;
  if (chipFed || !ch || !(ch.cons > 0)) return;
  ['computers', 'robotics', 'aicores'].forEach(function (cid) {
    var row = p.market.rows[cid];
    if (!chipFed && row && row.prod > 0 && row.exporter) chipFed = { port: p, cid: cid, cap: ch.cap };
  });
});
check('the home system has a chip-fed export to ask about', !!chipFed);
if (chipFed) {
  var tq = T0 + 5 * DAY, clean = TF.stockAt(wc.G, wc.home.id, chipFed.port, chipFed.cid, tq, 1, TF.orderTerms());
  chipFed.port.market.ledger.chips = { q: -chipFed.cap, t0: T0 };   // what a chips trade leaves, and no save keeps
  var dented = TF.stockAt(wc.G, wc.home.id, chipFed.port, chipFed.cid, tq, 1, TF.orderTerms());
  var houseDented = Eco.analyticStock(chipFed.port, chipFed.cid, tq);
  delete chipFed.port.market.ledger.chips;
  check('her shelf does not move when only the unsaved chips ledger does', clean === dented, clean + ' ' + dented);
  check('and the market\'s own closed form still feels it, as before', houseDented !== Eco.analyticStock(chipFed.port, chipFed.cid, tq));
}
/* Whole careers, on the seed and the fleet the review's run diverged on:
 * four ships about the system on 50,000 cr each, saved at day 9.3 and
 * loaded into markets that have no ledger, against the same career with
 * no reload; and the same career with every market's ledger wiped at that
 * moment without a save at all. */
function four(seed) {
  var w = world(seed); w.use();
  var lit = w.sys.ports.filter(function (p) { return p.market && !p.dark; }), hulls = ['talon', 'mule', 'longhaul', 'talon'];
  for (var i = 0; i < 4 && i < lit.length; i++) FT.give(w.G, ship(w, 'm' + i, hulls[i], lit[(i * 3) % lit.length]), 50000, T0);
  return w;
}
var CUT = T0 + 9.3 * DAY, FAR = T0 + 90 * DAY;
var fa = four('mirven'); TF.book(fa.G, CUT);
var fsnap = JSON.parse(JSON.stringify(Save.snapshot(fa.G)));
var fb = world('mirven'); fb.G.fleet = fsnap.fleet; fb.G.firms = fsnap.firms; fb.G.t = fsnap.t; fb.G.ship.credits = fsnap.ship.credits;
var fc = four('mirven'); TF.book(fc.G, CUT);
check('chips were traded before the save, so the ledger had something to lose', fa.sys.ports.some(function (p) { return p.market && p.market.ledger && p.market.ledger.chips; }));
fc.sys.ports.forEach(function (p) { if (p.market) p.market.ledger = {}; });
fa.use(); TF.book(fa.G, FAR); fb.use(); TF.book(fb.G, FAR); fc.use(); TF.book(fc.G, FAR);
check('three months with a save and a load in them are the three months without', digest(fa) === digest(fb), Math.round(fa.G.ship.credits) + ' ' + Math.round(fb.G.ship.credits));
check('and the same with the unsaved ledger simply wiped', digest(fa) === digest(fc), Math.round(fa.G.ship.credits) + ' ' + Math.round(fc.G.ship.credits));
check('they really traded', fa.G.fleet.every(function (r) { return !r.merchant || r.merchant.runs > 2; }));

/* THE ORDER IS NOT A WAY ROUND THE HARBOUR. Weekly berth is billed in
 * arrears, in whole weeks, off her berth clock (Fleet.berthDue), and a
 * trading ship is passed over by that bill. Until this fix every ending
 * set the clock to the instant of the ending, so giving the order and
 * standing her down in the same breath forgave whatever was on it: a
 * Mule parked ten weeks paid no berth at all if that was done before
 * each docking. Now the clock comes back holding the time it held when
 * the order was given. */
console.log('\nthe order forgives no berth');
var wb = world('kawartha'); wb.use(); var Gb = wb.G, WEEK = 7 * DAY;
var bm = ship(wb, 'berthed', 'mule'); bm.berthTo = T0 - 4 * WEEK - 3 * DAY;
var owed0 = Fleet.berthDue(bm, T0);
check('four whole weeks are owed before the order', owed0.weeks === 4 && owed0.cr > 0, JSON.stringify(owed0));
Gb.ship.credits = 100000; FT.give(Gb, bm, 20000, T0); FT.standDown(Gb, bm, T0);
check('given and stood down in the same instant: the same four weeks are owed', !bm.merchant && Gb.ship.credits === 100000 &&
  JSON.stringify(Fleet.berthDue(bm, T0)) === JSON.stringify(owed0), JSON.stringify(Fleet.berthDue(bm, T0)));
/* The time she traded is still not billed twice: her clock held 4 weeks
 * and 3 days when the order was given, and holds that after 20 days of it. */
FT.give(Gb, bm, 20000, T0); bm.merchant.next = T0 + 99 * DAY; FT.standDown(Gb, bm, T0 + 20 * DAY);
check('and after twenty days trading her clock holds what it held, no more', bm.berthTo === T0 + 20 * DAY - (4 * WEEK + 3 * DAY) && Fleet.berthDue(bm, T0 + 20 * DAY).weeks === 4);
/* The whole dodge, as the review ran it: ten weeks parked, docking every
 * 6.5 days, with and without the order given and recalled before each. */
function parked(dodge) {
  var w = world('kawartha'); w.use(); var r = ship(w, 'p', 'mule'); r.crew = []; r.berthTo = T0; r.wagesTo = T0;
  w.G.ship.credits = 100000;
  for (var t = T0 + 6.5 * DAY; t <= T0 + 70 * DAY; t += 6.5 * DAY) {
    if (dodge) { r.crew = [Crew.make('P', 'pilot', 3)]; r.wagesTo = t; FT.give(w.G, r, 5000, t); Fleet.recall(w.G, r, t); r.crew = []; }
    w.G.t = t; Fleet.settle(w.G, t);
  }
  return 100000 - w.G.ship.credits;
}
var honest = parked(false), dodged = parked(true);
check('ten weeks parked cost the same with the order given and recalled before every docking', honest > 0 && dodged === honest, honest + ' ' + dodged);
/* An order that cannot be read ends the same way. */
var bs = ship(wb, 'scrapped', 'mule'); bs.berthTo = T0 - 4 * WEEK - 3 * DAY; Gb.ship.credits = 100000; FT.give(Gb, bs, 20000, T0);
bs.merchant.next = null; Gb.t = T0; FT.onLoad(Gb);
check('an unreadable order ended on a load forgives none either', !bs.merchant && Fleet.berthDue(bs, T0).weeks === 4);
var bh = ship(wb, 'hostile', 'mule'); bh.berthTo = T0 - 3 * DAY; Gb.ship.credits = 100000; FT.give(Gb, bh, 20000, T0);
bh.merchant.since = T0 + 1e9; bh.merchant.next = null; FT.onLoad(Gb);
check('and a "since" in the future bills her no more than a parked ship would owe', !bh.merchant && bh.berthTo === T0 - 3 * DAY);
var ba = ship(wb, 'ahead', 'mule'); ba.berthTo = T0 + 2 * DAY; Gb.ship.credits = 100000; FT.give(Gb, ba, 20000, T0); FT.standDown(Gb, ba, T0 + DAY);
check('a clock already ahead of the ending is left where it was', ba.berthTo === T0 + 2 * DAY);

/* A FULL HOLD IS REFUSED, NOT STAKED. She buys only into free hold, and
 * what is already aboard is sold only where a run of her own takes her
 * (decision 7). So a ship with no free tonne had no run, ever: until the
 * first review she took the order all the same, waited at the clamp a
 * day at a time and paid berth out of the stake until it was gone (a
 * Talon with 64 t of water on 20,000 cr: ended on day 93 with 98 cr and
 * no run, in a system that pays an empty Talon thousands a day). A
 * skimmer back with a hold of hydrogen is the likely real case. */
console.log('\na full hold');
var wf = world('kawartha'); wf.use(); var Gf = wf.G;
var full = ship(wf, 'full', 'talon'), capF = Fleet.capacityOf(full).cargoCap;
full.cargo = { water: capF }; Gf.ship.credits = 100000;
var cf = FT.canTrade(Gf, full, 20000);
check('a ship with no free hold is refused in a sentence', !cf.ok && cf.why === 'her hold is full - unload her first' && !cf.stake, JSON.stringify(cf));
check('and the order takes nothing', !FT.give(Gf, full, 20000, T0).ok && Gf.ship.credits === 100000 && !full.merchant);
full.cargo = { water: capF - 1 };
check('one free tonne is a hold to trade with', FT.canTrade(Gf, full, 20000).ok);
/* Should her hold fill while she trades (a sale the desk would not take
 * leaves the lot aboard; a save says so), the order ends with the stake
 * back at her next decision and does not wait it away. */
var fl = ship(wf, 'filled', 'talon'); Gf.ship.credits = 100000; FT.give(Gf, fl, 20000, T0);
fl.cargo = { water: Fleet.capacityOf(fl).cargoCap }; Gf.journal = [];
TF.book(Gf, T0 + 30 * DAY);
check('a hold that fills under the order ends it at once, the whole stake back', !fl.merchant && Gf.ship.credits === 100000 && fl.cargo.water === capF, Gf.ship.credits);
check('and the journal says why', (Gf.journal || []).some(function (e) { return /^filled stands down at .+\(her hold is full\)$/.test(e.text); }), JSON.stringify(Gf.journal));

/* THE STOP'S BERTH IS SET ASIDE BEFORE THE LOT IS BOUGHT. The plan counts
 * the berth against every run, and the booking takes it from her cash
 * after the buy, as much as is there. Until the first review the buy
 * could take all of it: a lot was admitted whenever it cost no more than
 * her cash, so on a run that used nearly the whole stake the berth the
 * plan had charged was taken from nobody (kawartha, a Talon on 5,000 cr,
 * sixty days: 12 of 59 legs short, 1,683 of 13,589 cr never charged). */
console.log('\nthe berth is set aside before the buy');
function berthOf(rec, local) { return Math.round(TF.berthPerDay(rec) * Math.max(1, (local ? 12 * 3600 : 1.5 * DAY) / DAY)); }
var ws = world('kawartha'); ws.use();
var sm = ship(ws, 'small', 'talon');
var smRuns = FT.runsFrom(ws.G, sm, ws.sys, ws.home.id, ws.port, T0, 5000, {});
check('on a small stake every run leaves its berth in her cash', smRuns.length > 0 && smRuns.every(function (x) { return x.cost + berthOf(sm, x.leg.local) <= 5000; }),
  JSON.stringify(smRuns.map(function (x) { return [x.cost, berthOf(sm, x.leg.local)]; })));
[['kawartha', 'talon', 5000], ['kawartha', 'mule', 5000], ['mirven', 'mule', 10000]].forEach(function (c) {
  var w = world(c[0]); w.use(); var r = ship(w, 'a', c[1]); FT.give(w.G, r, c[2], T0);
  var legs = 0, short = 0, low = Infinity, seen = null, st = FT.step;
  FT.step = function (G, rec) {
    var out = st.apply(this, arguments), m = rec.merchant, L = m && m.leg;
    if (L && L.t0 !== seen) { seen = L.t0; legs++; if (L.berth !== berthOf(rec, L.local)) short++; }
    if (m) low = Math.min(low, m.cash);
    return out;
  };
  try { TF.book(w.G, T0 + 60 * DAY); } finally { FT.step = st; }
  check(c.join(' ') + ': sixty days, and every stop paid its whole berth', legs > 10 && short === 0 && low >= 0, legs + ' legs, ' + short + ' short, least cash ' + low);
});
/* The empty hop the same: with every run from here burnt, the run she is
 * promised at the far port is one she can pay for after the hop's berth. */
var hopW = world('kawartha'); hopW.use(); var hp = ship(hopW, 'hop', 'talon');
var hb = {}; FT.runsFrom(hopW.G, hp, hopW.sys, hopW.home.id, hopW.port, T0, 5000, {}).forEach(function (x) { hb[x.to + '|' + x.cid] = T0 + 99 * DAY; });
var hop = FT.best(hopW.G, hp, hopW.sys, hopW.home.id, hopW.port, T0, 5000, hb);
check('a hop\'s promised run fits what the hop\'s berth leaves', !!hop && hop.kind === 'empty' &&
  hop.then.cost + berthOf(hp, hop.then.leg.local) + berthOf(hp, hop.leg.local) <= 5000, JSON.stringify(hop && [hop.kind, hop.then && hop.then.cost]));

/* A STRANGER'S FILE, THREE MORE WAYS (the first review, 2026-12-29). */
console.log('\na save\'s sums are whole, its cargo is bounded by her hold, and an idle order has no leg');
[['cash with a fraction', function (r) { r.merchant.cash += 0.4; }],
 ['paid with a fraction', function (r) { r.merchant.paid = 0.4; }],
 ['a basis with a fraction', function (r) { r.merchant.basis += 0.5; }],
 ['a lot\'s cost with a fraction', function (r) { r.merchant.leg.cost += 0.25; }],
 ['a stop\'s berth with a fraction', function (r) { r.merchant.leg.berth += 0.25; }],
 ['a leg left on an idle order', function (r) { r.merchant.phase = 'idle'; }]
].forEach(function (c) {
  var b = loaded(c[1]), rec = b.G.fleet[0];
  check(c[0] + ': the order is ended on the load', !rec.merchant && b.lines.length === 1, b.lines[0]);
  check(c[0] + ': and only whole credits come back', Number.isInteger(b.G.ship.credits) && b.G.ship.credits >= 1000 && b.G.ship.credits <= 21000, b.G.ship.credits);
});
/* What an arrival sells is what her hold could carry, whatever the saved
 * cargo says, and only if it is a number at all. Until this fix a good
 * saved as the string "1e9" was sold as a thousand million tonnes and
 * paid to the purse, and a lot of 1e300 took the purse past whole-number
 * arithmetic. */
function dearest(b, rec) {
  var B = b.sys.byId[rec.merchant.leg.to], top = 0;
  B.market.order.forEach(function (c) { var q = Eco.quoteStock(B, c, 0); if (q && q.sell > top) top = q.sell; });
  return top * Fleet.capacityOf(rec).cargoCap;
}
var hs = loaded(function (r) {
  var w = world('kawartha'), B = w.sys.byId[r.merchant.leg.to];
  var x = B.market.order.filter(function (c) { return TF.legalGood(c) && c !== r.merchant.leg.cid; })[0];
  r.cargo[x] = '1e9'; r.merchant.stop = true;
}), hr = hs.G.fleet[0], hBound = dearest(hs, hr), hCap = Fleet.capacityOf(hr).cargoCap;
check('a cargo that is a word passes the load (it is not her order)', !!hr.merchant);
TF.book(hs.G, hr.merchant.next);
check('cargo saved as a word is not sold as a tonnage', hs.G.ship.credits <= 1000 + 20000 + 2 * hBound, hs.G.ship.credits + ' ' + hBound);
check('and no shelf was handed more than a hold', Object.keys(hs.G.firms.foot).every(function (k) { return hs.G.firms.foot[k].every(function (e) { return Math.abs(e[1]) <= hCap; }); }));
var hq = loaded(function (r) { r.cargo[r.merchant.leg.cid] = 1e300; r.merchant.leg.qty = 9007199254740991; r.merchant.stop = true; }), hqr = hq.G.fleet[0], hqBound = dearest(hq, hqr);
TF.book(hq.G, hqr.merchant.next);
check('a lot saved as 1e300 t sells a hold of it and no more', Number.isSafeInteger(hq.G.ship.credits) && hq.G.ship.credits <= 1000 + 20000 + hqBound, hq.G.ship.credits + ' ' + hqBound);
check('and no shelf was handed more than a hold', Object.keys(hq.G.firms.foot).every(function (k) { return hq.G.firms.foot[k].every(function (e) { return Math.abs(e[1]) <= hCap; }); }));
var wsx = world('kawartha'); wsx.use(); var sx = ship(wsx, 'word', 'talon'), sxRun = FT.preview(wsx.G, sx, 20000, T0).plan.run;
FT.give(wsx.G, sx, 20000, T0); sx.cargo[sxRun.cid] = '3'; TF.book(wsx.G, T0);
check('a lot bought on top of cargo saved as a word is a number of tonnes', !sx.merchant || !sx.merchant.leg || typeof sx.cargo[sx.merchant.leg.cid] === 'number', JSON.stringify(sx.cargo));

/* THE HOP'S PREVIEW STATES THE HOP. She chooses an empty hop on the pair,
 * hop and run together with both berths (plan.perDay), and the desk shows
 * the measure she chooses by. Until the first review the line gave the
 * second leg's figures alone: "10,845 cr in 14 h, 96 % of the stake a
 * day" for a pair that made 47 % over 27 hours. */
console.log('\nan empty hop, previewed');
var wh = world('kawartha'); wh.use(); var hk = ship(wh, 'hk', 'talon'), hbn = {};
FT.runsFrom(wh.G, hk, wh.sys, wh.home.id, wh.port, T0, 20000, {}).forEach(function (x) { hbn[x.to + '|' + x.cid] = T0 + 99 * DAY; });
hk.merchant = { burnt: hbn };
var hpv = FT.preview(wh.G, hk, 20000, T0); hk.merchant = null;
check('with every run from here burnt the preview is a hop', hpv.ok && hpv.plan.kind === 'empty', JSON.stringify(hpv.why));
if (hpv.ok && hpv.plan.kind === 'empty') {
  var hpl = hpv.plan, hm = /^she runs empty to (.+) first, then (\d+) t of [a-z ]+ to (.+): ([\d,]+) cr in ([\d.]+ (?:min|h|d))  ·  ([\d.]+) % of the stake a day$/.exec(hpv.text);
  check('it reads as the design has it', !!hm && hm[1] === hpl.toName && +hm[2] === hpl.then.qty && hm[3] === hpl.then.toName, hpv.text);
  var hpct = hpl.perDay / 20000 * 100;
  check('the percentage is the pair\'s, the one she chose by', !!hm && hm[6] === (hpct < 1 ? hpct.toFixed(1) : String(Math.round(hpct))), hpv.text + '   ' + hpct);
  var hsecs = hpl.turn + hpl.travel + hpl.then.turn + hpl.then.travel, hnet = hpl.perDay * hsecs / DAY;
  check('the credits are the run\'s less both berths', !!hm && hm[4] === Math.round(hnet).toLocaleString('en-US'), hpv.text + '   ' + hnet);
  check('and the time is the hop and the run together', !!hm && hm[5] === TF.fmtSpan(hsecs), hpv.text + '   ' + TF.fmtSpan(hsecs));
}

/* ---- booking rules the first review could remove without a test failing ------ */
console.log('\nbooking rules, one check each');
/* The hop is measured over the pair with BOTH stops' berth (`e` is the
 * forced hop of the choosing section, on 20,000 cr). */
var eSecs = e.turn + e.travel + e.then.turn + e.then.travel;
var eNet = e.then.profit - TF.berthPerDay(kes) * Math.max(1, e.turn / DAY) - TF.berthPerDay(kes) * Math.max(1, e.then.turn / DAY);
check('an empty hop is charged its own stop\'s berth as well as the run\'s', Math.abs(e.perDay - eNet / (eSecs / DAY)) < 1e-6, e.perDay + ' ' + eNet / (eSecs / DAY));
/* The same hop, booked: nothing of the kind was ever taken through step. */
var wr = world('kawartha'); wr.use(); var hopper = ship(wr, 'hopper', 'talon'); FT.give(wr.G, hopper, 20000, T0);
var hopBurnt = {}; FT.runsFrom(wr.G, hopper, wr.sys, wr.home.id, wr.port, T0, 20000, {}).forEach(function (x) { hopBurnt[x.to + '|' + x.cid] = T0 + 99 * DAY; });
hopper.merchant.burnt = hopBurnt;
var hopPlan = FT.preview(wr.G, hopper, 20000, T0).plan;
TF.book(wr.G, T0);
var HL = hopper.merchant.leg;
check('booked, she casts off empty for the port the plan named', hopPlan.kind === 'empty' && hopper.merchant.phase === 'leg' && !!HL && HL.cid === null && HL.qty === 0 && HL.cost === 0 &&
  HL.to === hopPlan.to && HL.t0 === T0 + hopPlan.turn && HL.arrive === HL.t0 + hopPlan.travel, JSON.stringify(HL));
check('with nothing aboard and the hop\'s berth paid', Object.keys(hopper.cargo).length === 0 && HL.berth === berthOf(hopper, HL.local) && hopper.merchant.cash === 20000 - HL.berth);
check('she says she is running empty', /^trading → .+, running empty, alongside in /.test(FT.phaseOf(hopper, HL.t0)), FT.phaseOf(hopper, HL.t0));
TF.book(wr.G, HL.arrive);
var HL2 = hopper.merchant.leg;
check('an empty arrival is no run and no line on her log', hopper.merchant.runs === 0 && hopper.merchant.log.length === 0 && hopper.port === hopPlan.to);
check('and the run she was promised is the one she takes', !!HL2 && HL2.cid === hopPlan.then.cid && HL2.to === hopPlan.then.to && HL2.qty === hopPlan.then.qty && HL2.from === hopPlan.to, JSON.stringify(HL2));
/* Expired entries leave her burnt list when a new one is written. */
var wx = world('kawartha'); wx.use(); var bx = ship(wx, 'bx', 'talon'); FT.give(wx.G, bx, 20000, T0); TF.book(wx.G, T0);
var BL = bx.merchant.leg; bx.merchant.burnt['old|water'] = BL.arrive - 1; bx.merchant.burnt['young|water'] = BL.arrive + DAY; BL.cost = 10000000;
TF.book(wx.G, BL.arrive);
check('a losing run is written on her list, the forgotten one leaves it, the live one stays', bx.merchant.burnt[BL.to + '|' + BL.cid] === BL.arrive + 7 * DAY &&
  !('old|water' in bx.merchant.burnt) && bx.merchant.burnt['young|water'] === BL.arrive + DAY, JSON.stringify(bx.merchant.burnt));
/* What else is aboard is sold only if it is hers to trade: the house's
 * rule, asked for every good at the arrival and not only for her lot. */
(function () {
  var w = world('kawartha'); w.use(); var r = ship(w, 'h', 'talon'); FT.give(w.G, r, 20000, T0); TF.book(w.G, T0);
  var lg = r.merchant.leg, rows = w.sys.byId[lg.to].market.rows;
  var x = w.sys.byId[lg.to].market.order.filter(function (c) { return TF.legalGood(c) && c !== lg.cid && c !== Eco.FUEL_ID && !rows[c].exporter; })[0];
  r.cargo[x] = 3; r.merchant.stop = true;
  var legal0 = TF.legalGood; TF.legalGood = function (c) { return c !== x && legal0(c); };
  try { TF.book(w.G, lg.arrive); } finally { TF.legalGood = legal0; }
  check('a good aboard that is not hers to trade is not sold at an arrival', !r.merchant && r.port === lg.to && r.cargo[x] === 3, JSON.stringify(r.cargo));
})();
/* Two sets of orders, each of the four. */
[['working a site as well', function (r) { r.work = {}; }], ['under an order as well', function (r) { r.order = {}; }], ['on your wing as well', function (r) { r.follow = {}; }]
].forEach(function (c) {
  var b = loaded(c[1]), rec = b.G.fleet[0];
  check(c[0] + ': ended on the load, her cash back', !rec.merchant && b.lines.length === 1 && b.G.ship.credits > 1000 && b.G.ship.credits <= 21000, b.lines[0]);
});
/* An unreadable order ended days after it was given: the clock holds what
 * it held (the berth section pins the same instant; this pins that the
 * time traded is not billed, and that scrap resumes the clock at all). */
var bq = ship(wb, 'scrapped2', 'mule'); bq.berthTo = T0 - 4 * WEEK - 3 * DAY; Gb.ship.credits = 100000; FT.give(Gb, bq, 20000, T0);
bq.merchant.next = null; Gb.t = T0 + 20 * DAY; FT.onLoad(Gb); Gb.t = T0;
check('an unreadable order ended twenty days on: her clock holds what it held', !bq.merchant && bq.berthTo === T0 + 20 * DAY - (4 * WEEK + 3 * DAY));
/* Three rules of "the berth is set aside" that the careers above pass by
 * without: each is asked directly here.
 * A lot is refused when its SLICED cost is over what she may spend. The
 * most she is tried at is what her spending buys at the top ask, so with
 * a shelf made 5 % dearer by the slice the full lot is always over. */
(function () {
  var w = world('kawartha'); w.use(); var r = ship(w, 'dear', 'talon'), lot0 = TF.lotValue;
  TF.lotValue = function (port, cid, st, qty, side, depth, mul) {
    return side > 0 && depth ? 1.05 * lot0(port, cid, st, qty, side, false, mul) : lot0.apply(this, arguments);
  };
  var rs; try { rs = FT.runsFrom(w.G, r, w.sys, w.home.id, w.port, T0, 5000, {}); } finally { TF.lotValue = lot0; }
  check('a lot whose slices cost more than she may spend is not a run', rs.length > 0 && rs.every(function (x) { return x.cost + berthOf(r, x.leg.local) <= 5000; }),
    JSON.stringify(rs.map(function (x) { return x.cost; })));
})();
/* The run promised after a hop is asked on her cash less the hop's berth.
 * Looked for on the first stake where that berth changes the answer (a
 * lot bound by the shelf and not by her cash is the same either way). */
(function () {
  var found = null;
  [5000, 3000, 2000, 1500, 1000, 700].some(function (cash) {
    var h = FT.best(hopW.G, hp, hopW.sys, hopW.home.id, hopW.port, T0, cash, hb);
    if (!h || h.kind !== 'empty') return false;
    var at = JSON.parse(JSON.stringify(hp)); at.port = h.to;
    var C = hopW.sys.byId[h.to], tC = T0 + h.turn + h.travel;
    var onLeft = FT.runsFrom(hopW.G, at, hopW.sys, hopW.home.id, C, tC, cash - berthOf(hp, h.leg.local), hb)[0];
    var onAll = FT.runsFrom(hopW.G, at, hopW.sys, hopW.home.id, C, tC, cash, hb)[0];
    if (JSON.stringify(onLeft) === JSON.stringify(onAll)) return false;
    found = { cash: cash, same: JSON.stringify(h.then) === JSON.stringify(onLeft) };
    return true;
  });
  check('there is a stake on which the hop\'s berth changes the run after it', !!found);
  check('and the run after the hop is the far port\'s best on what that berth leaves', !!found && found.same, JSON.stringify(found));
})();
/* And the desk is held to the same sum when she buys. */
(function () {
  var w = world('kawartha'); w.use(); var r = ship(w, 'desk', 'talon'); FT.give(w.G, r, 5000, T0);
  var trade0 = TF.trade, limit = null;
  TF.trade = function (G, P, starId, port, cid, qty, t, side, maxCr) { if (side > 0) limit = maxCr; return trade0.apply(this, arguments); };
  try { TF.book(w.G, T0); } finally { TF.trade = trade0; }
  var lg = r.merchant.leg;
  check('the desk may take her cash less the stop\'s berth, and no more', !!lg && limit === 5000 - berthOf(r, lg.local), limit);
})();

/* The measured limits (stage 1, task 8, 2026-12-29). The floor is fixed
 * from tools/measure-trade.cjs's `floor` table and is written here as a
 * literal: it is the house's own 150 cr and 4 %, which stand because no
 * run of a ship alone lost money at 4 % (the rule asks for fewer than
 * 5 %).
 *
 * The least stake is NOT fixed, and that is pinned too so it cannot be
 * forgotten. The same measurement put her outside the target the design
 * set (above a confined rating-3 house, where the target is between a
 * rating-2 and a rating-3 one), and that question is the owner's: the
 * terms she trades on are not this stage's to move. The rule's answer on
 * today's table (2,000 cr) clears its line by 17 cr a day, so it would
 * not survive any change to those terms, and it is left provisional at
 * 5,000 cr until she rules. When she has, the two checks marked WAITING
 * below are replaced by the plan's own (done 2026-12-29, see below):
 *     'the least stake is the measured one'  FT.TUNE.leastStake === <the figure>
 *     'nothing is still provisional'         !/PROVISIONAL/.test(srcT)
 * Replacing them then is the task finished, not a test weakened. */
console.log('\nthe measured limits');
var srcT = require('fs').readFileSync(require('path').join(__dirname, '../src/fleettrade.js'), 'utf8');
check('the floor is the measured one', FT.TUNE.floorMin === 150 && FT.TUNE.floorFrac === 0.04);
check('the floor is the house\'s own, as the table let it stand', FT.TUNE.floorMin === TF.MARGIN_MIN && FT.TUNE.floorFrac === TF.MARGIN_FRAC);
check('the floor is no longer marked provisional',
  !srcT.split('\n').some(function (l) { return /floorMin|floorFrac/.test(l) && /PROVISIONAL/.test(l); }));
check('the table is written beside them', /measure-trade\.cjs/.test(srcT) && /2026-12-\d\d/.test(srcT));
check('and it is the floor\'s table, with its rule', /measure-trade\.cjs floor/.test(srcT) && /fewer than 5 %/.test(srcT));
check('the cost is recorded, and as a cloud machine\'s', /measure-trade\.cjs cost/.test(srcT) && /cloud machine/.test(srcT));
/* 2026-12-29: the owner ruled the same day, with the tables in front of
 * her: she stays on the house's terms, and the least stake is 5,000 cr.
 * These two are the plan's own checks, in place of the two that held the
 * provisional mark while the question was open. */
check('the least stake is the one ruled on', FT.TUNE.leastStake === 5000);
check('nothing is still provisional', !/PROVISIONAL/.test(srcT));
check('and the ruling is written beside it, with its date', /leastStake\s+FIXED 2026-12-29/.test(srcT));

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
