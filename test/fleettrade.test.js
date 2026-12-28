/* fleettrade.test.js - the fleet's Trade order (2026-12-28).
 *
 *     node test/fleettrade.test.js
 *
 * The owner asked on 2026-12-28 for a way to tell a ship of her own fleet
 * to go and trade on a stake, and approved the design the same day on the
 * trading house's terms (its hours at a clamp, its depth, its memory).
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

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
