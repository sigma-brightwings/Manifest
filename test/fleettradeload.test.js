/* fleettradeload.test.js - a Trade order through the game's own load
 * (2026-12-29, after the first review of the Trade order).
 *
 * test/fleettrade.test.js reads an order from a save by calling
 * FleetTrade.onLoad itself, and re-implements what main.js systemFor does
 * for a far star inside its own Fleet.systemFor. That pins the rules and
 * not the wiring: the review removed, one at a time, the line of
 * Save.restore that calls onLoad, the `keep` that stops a load pruning the
 * saved shortfalls, and the block of main.js systemFor that puts a far
 * star's shortfalls on its shelves, and no test failed. This file boots
 * the real game (wing-helpers.js) and goes through Save.snapshot,
 * Save.restore and main.js's own Fleet.systemFor, so each of the three is
 * held by a check that fails without it.
 *
 *     node test/fleettradeload.test.js
 */
'use strict';
var T = require('./wing-helpers.js'), H = T.H, G = T.G;
var FT = global.FleetTrade, TF = global.TradingFirm, Fleet = global.Fleet, Save = global.Save, ST = global.ShipTrade;
var pass = 0, fail = 0;
function check(n, c, d) {
  if (c) { pass++; console.log('  ok   ' + n); }
  else { fail++; console.log('  FAIL  ' + n + (d !== undefined ? '   ' + d : '')); }
}
H.start();
var DAY = 86400;
/* As test/fleettradewords.test.js makes one: Fleet.record's id is off the
 * clock, and two ships parked in one instant would share it. */
function trader(name) {
  var r = T.park('talon', name); r.id += '-' + name; r.fit.utility1 = 'tradescan';
  G.ship.credits = 200000; FT.give(G, r, 20000, G.t); return r;
}
function byName(name) { return G.fleet.filter(function (r) { return r && r.name === name; })[0]; }

console.log('\nSave.restore reads every order');
check('the game\'s own systemFor is the fleet\'s', typeof Fleet.systemFor === 'function' && Fleet.systemFor(G.here) === G.sys);
var good = trader('Goodwin'), bad = trader('Badger');
TF.book(G, G.t);
check('both are on a leg', good.merchant.phase === 'leg' && bad.merchant.phase === 'leg');
/* A shortfall long faded at this star (entering a system forgets it; a
 * load must not), and a second star with a market to hang a fresh one on. */
var far = null, farPort = null;
G.galaxy.stars.some(function (s) {
  if (s.id === G.here.id) return false;
  var sys = Fleet.systemFor(s), p = sys.ports.filter(function (q) { return q.market; })[0];
  if (!p) return false;
  far = s; farPort = p; return true;
});
check('there is another star with a market', !!far && !!farPort);
var herePort = G.sys.ports.filter(function (p) { return p.market; })[0];
var cid = herePort.market.order[0], farCid = farPort.market.order[0];
G.shipTrade = G.shipTrade || {};
G.shipTrade.shorts = [{ star: G.here.id, port: herePort.id, cid: cid, qty: 5, at: G.t - 5000 * DAY, period: DAY },
                      { star: far.id, port: farPort.id, cid: farCid, qty: 40, at: G.t - DAY, period: DAY }];
var faded = JSON.parse(JSON.stringify(G.shipTrade.shorts));
ST.attach(G, G.sys, G.t);
check('entering a system would forget the faded one (so the next check means something)', G.shipTrade.shorts.length === 1);
G.shipTrade.shorts = faded;

var snap = JSON.parse(JSON.stringify(Save.snapshot(G)));
check('the save is version 6 and carries both orders', snap.v === 6 && snap.fleet.filter(function (r) { return r.merchant; }).length === 2);
snap.fleet.filter(function (r) { return r.name === 'Badger'; })[0].merchant.cash = -5;
var purse = snap.ship.credits;
G.journal = [];
Save.restore(G, snap, {});
var g2 = byName('Goodwin'), b2 = byName('Badger');
check('the good order stands after the load', !!g2 && !!g2.merchant && g2.merchant.stake === 20000 && g2.merchant.phase === 'leg');
check('the order that held less than nothing is ended by the load itself', !!b2 && b2.merchant === null);
check('and nothing was paid for it', G.ship.credits === purse, G.ship.credits + ' ' + purse);
var said = (G.journal || []).filter(function (e) { return /could not be read from the save and is ended: 0 cr returned$/.test(e.text); });
check('with one line in the journal that says so', said.length === 1 && /^Badger's trade order /.test(said[0].text), JSON.stringify(G.journal));

console.log('\na load prunes nothing, and a far star\'s shortfalls reach its shelves');
check('the load kept the faded shortfall', Array.isArray(G.shipTrade.shorts) && G.shipTrade.shorts.length === 2, JSON.stringify(G.shipTrade));
var farSys = Fleet.systemFor(far), fp = farSys.byId[farPort.id];
check('the far star\'s shortfall is on its port\'s shelf when a booking asks for that system', !!fp.market.shorts && fp.market.shorts.length === 1 && fp.market.shorts[0].cid === farCid,
  JSON.stringify(fp.market.shorts));
check('and asking pruned nothing from the saved list', G.shipTrade.shorts.length === 2);
/* The stamp goes stale when the list grows: a new shortfall is attached
 * on the next asking, not left off because the system was seen before. */
G.shipTrade.shorts.push({ star: far.id, port: farPort.id, cid: farCid, qty: 7, at: G.t, period: DAY });
check('a shortfall added later is attached on the next asking', (Fleet.systemFor(far).byId[farPort.id].market.shorts || []).length === 2);

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
