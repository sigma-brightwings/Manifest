/* fleettradewords.test.js - what a ship trading on your account says, and
 * what everything else says to her (2026-12-28).
 *
 * The fleet's Trade order (src/fleettrade.js) puts a ship of yours to work
 * on a stake. While she trades, every other door that would take her (a
 * port order, come to me, a work loop, your wing, a trading house, taking
 * command, a contract's freight) refuses her in one sentence, and she
 * says what she is doing in the fleet's own places: her report, her row,
 * the yard's line, the sky. What she writes while she is booked is pinned
 * here too: a ledger line for a sale you could have seen, a journal line
 * for each day she sold and one when she stands down, and four letters.
 *
 * It boots the whole game (wing-helpers.js), since the sentences live in
 * eight modules. The rules of the order itself are test/fleettrade.test.js.
 *
 *     node test/fleettradewords.test.js
 */
'use strict';
var T = require('./wing-helpers.js'), H = T.H, G = T.G;
/* The headless boot does not load the radio (main.js runs without it), and
 * her letters and "stand down" by letter go through it: loaded here, as
 * wing.test.js does. */
if (!global.Radio) require('../src/radio.js');
var FT = global.FleetTrade, TF = global.TradingFirm, Fleet = global.Fleet, Wing = global.Wing, Combat = global.Combat, Missions = global.Missions, Radio = global.Radio;
var pass = 0, fail = 0;
function check(n, c, d) {
  if (c) { pass++; console.log('  ok   ' + n + (d !== undefined ? '   ' + d : '')); }
  else { fail++; console.log('  FAIL  ' + n + (d !== undefined ? '   ' + d : '')); }
}
H.start();
var DAY = 86400, BUSY = 'she is trading on your account - stand her down first';
/* A parked Talon with the array, given the order now on 20,000 cr.
 * Fleet.record makes an id from the clock, the hull and the count of
 * fittings, and several of these are parked at one instant (booking a
 * month does not move G.t), so each is given its name in its id: her
 * letters, her row and an order by radio all find her by it. */
function trader(name, change) {
  var r = T.park('talon', name); r.id += '-' + name; r.fit.utility1 = 'tradescan'; if (change) change(r);
  G.ship.credits = 200000; FT.give(G, r, 20000, G.t); return r;
}
/* Booked for `days` with nothing clearing the floor, so whoever is due waits. */
function waiting(days) { var keep = FT.TUNE.floorMin; FT.TUNE.floorMin = 1e9; try { TF.book(G, G.t + days * DAY); } finally { FT.TUNE.floorMin = keep; } }
function letters(subject, rec) { return (G.mail || []).filter(function (m) { return m.kind === 'fleet' && m.subject === subject && m.replyTo && m.replyTo.id === rec.id; }); }
function lines(name) { return (G.journal || []).filter(function (e) { return e.text.indexOf(name) === 0; }); }
/* "Stand down" by letter through the radio's own door, landed and answered. */
function byRadio(rec) {
  var m = Radio.mailOrder(G, rec, { intent: 'order.recall', slots: { place: null }, readAs: 'order.recall' }, 'stand down', G.t);
  if (!m.ok) return 'not sent: ' + m.why;
  G.t = m.due + 0.1; Fleet.tick(G, G.sys, G.t); Radio.update(G, G.sys, G.t, { now: 0 });
  return JSON.stringify((G.mail || []).filter(function (x) { return x.kind === 'reply'; }));
}

console.log('\nwaiting, and stood down by radio');
check('the sentence', FT.BUSY === BUSY);
G.mail = []; G.journal = []; G.ledgerLog = [];
var idle = trader('Idle'); waiting(30);
check('nothing pays: one letter, not one a day', idle.merchant.waits === 31 && letters('Nothing pays here', idle).length === 1, idle.merchant.waits);
check('at a port', /^trading at .+, next run in [\d.]+ (min|h|d)$/.test(FT.phaseOf(idle, G.t)), FT.phaseOf(idle, G.t));
check('what she has made', /^(made|lost) [\d,]+ cr in \d+ runs? in [\d.]+ (min|h|d)  ·  stake 20,000 cr$/.test(FT.madeWords(idle, G.t + 30 * DAY)), FT.madeWords(idle, G.t + 30 * DAY));
check('taking command, either way', ['keep', 'tradein'].every(function (m) { return /is trading on your account — stand her down first$/.test(Combat.commandRefusal(G, idle, m)); }));
check('loading a contract', Missions.loadRefusal(G, idle, { cid: 'alloys', tonnes: 1 }, G.sys.byId[idle.port]) === BUSY);
check('an idle trading ship on your own clamp is not "berthed here"', idle.port === G.ship.docked && !Fleet.berthedWithYou(G, idle));
var wren = trader('Wren'); waiting(0);
check('by radio, an idle ship stands down at once and says so', /Standing down\. The stake is back with you\./.test(byRadio(wren)) && !wren.merchant);

console.log('\neverything else refuses her');
var kes = trader('Kestrel'); TF.book(G, G.t);
var L = kes.merchant.leg;
check('she is on a leg', kes.merchant.phase === 'leg' && !!L);
var other = G.sys.ports.filter(function (p) { return p.market && p.id !== kes.port; })[0];
check('a port order', Fleet.canOrder(G, kes, G.sys, other.id).why === BUSY);
check('come to me', Fleet.planCome(G, kes, G.sys, Fleet.meetHere(G, G.sys)).why === BUSY);
check('work', Fleet.planWork(G, kes, G.sys, (Fleet.skimSites(G.sys)[0] || {}).id, 'sell', 'skim').why === BUSY);
check('follow me', Wing.canFollow(G, kes, G.sys, G.t).why === BUSY);
check('a house', /is trading on your account — stand her down first$/.test(TF.hullRefusal(G, kes, {}, G.here.id)));
check('the wing says nothing of her', Wing.words(G, kes, G.sys, G.t) === null);
check('by radio, stand down on a leg is understood and answered with when', /Standing down after this run\. Alongside in /.test(byRadio(kes)) && kes.merchant.stop === true);

console.log('\nwhat she says');
check('on a leg', FT.phaseOf(kes, L.t0) === 'trading → ' + L.toName + ', ' + L.qty + ' t of ' + TF.goodName(L.cid) + ', alongside in ' + TF.fmtSpan(L.arrive - L.t0) + ', then standing down');
check('her report', /trading → /.test(Fleet.report(G, kes, G.t)) && /stake 20,000 cr/.test(Fleet.report(G, kes, G.t)));
check('her line in the yard', /trading → /.test(Fleet.describe(kes, G.sys)));
var row = Fleet.overview(G, G.sys, G.t).ships.filter(function (r) { return r.id === kes.id; })[0];
check('her row', /^under way → /.test(row.where) && /^trading on your account: → /.test(row.doing) && row.berthedHere === false && row.command === 'to take command, stand her down first');
check('in the sky only once she has cast off', FT.routeLeg(kes, L.t0 - 1) === null && FT.routeLeg(kes, L.t0) === L);
G.t = L.t0 + 1; Fleet.syncRoutes(G, G.sys);
check('as a freighter on a one-way leg', G.sys.traffic.some(function (r) { return r.kind === 'fleet' && r.oneWay && r.to === L.to; }));

console.log('\nwhat is written when she sells and stands down');
check('the idle ship is stood down first, at once, so only Kestrel is counted below', Fleet.recall(G, idle, G.t).ok && !idle.merchant && lines('Idle stands down at ').length === 1);
G.ledgerLog = []; G.journal = [];
TF.book(G, L.arrive);
check('the ledger has the sale', G.ledgerLog.length === 1 && /^Kestrel sold \d+ t of .+ at .+, [+-][\d,]+ cr$/.test(G.ledgerLog[0].text) && G.ledgerLog[0].t === L.arrive);
check('the journal has her day and her standing down, not each sale', lines('Kestrel').length === 2 && /^Kestrel sold 1 load for [+-][\d,]+ cr$/.test(lines('Kestrel sold')[0].text) && lines('Kestrel stands down at ').some(function (e) { return /: (made|lost) /.test(e.text) && e.t === L.arrive; }));
var ended = letters('Stood down at ' + L.toName, kes);
check('a letter says it is ended and what came back', !kes.merchant && ended.length === 1 && /cr of the stake is back in your account\.$/.test(ended[0].body[2]));

console.log('\nthe same at a star you are not in');
/* Her system is this one, answered for another star's id, so only "where you are" differs. */
var star2 = G.galaxy.stars.filter(function (s) { return s.id !== G.here.id; })[0], sysFor0 = Fleet.systemFor;
Fleet.systemFor = function () { return G.sys; };
var far = trader('Farrow', function (r) { r.star = star2.id; r.starName = star2.name; });
TF.book(G, G.t); far.merchant.stop = true;
var FL = far.merchant.leg, led0 = JSON.stringify(G.ledgerLog); TF.book(G, FL.arrive); Fleet.systemFor = sysFor0;
check('a sale at another star writes no ledger line here', far.port === FL.to && JSON.stringify(G.ledgerLog) === led0);
check('and her journal and her letter are what they are at home', !far.merchant && lines('Farrow').length === 2 && lines('Farrow stands down at ')[0].at === star2.name && letters('Stood down at ' + FL.toName, far).length === 1);

console.log('\ntrouble');
var nh = trader('Helmless'); TF.book(G, G.t); var NL = nh.merchant.leg; nh.crew = []; TF.book(G, NL.arrive);
var deck = letters('Nobody at the helm', nh)[0];
check('a lost pilot: the sale completes, the order ends, the deck writes', !nh.merchant && nh.port === NL.to && !!deck && deck.from === 'The deck, "Helmless"' && /still aboard\.$|is empty\.$/.test(deck.body[2]));
var ls = trader('Loser'); TF.book(G, G.t); var LL = ls.merchant.leg; LL.cost = 1e7; TF.book(G, LL.arrive);
var loss = letters('A run lost money', ls)[0];
check('a losing run: a letter that names it', !!loss && /^\d+ t .+ → .+  -[\d,]+ cr$/.test(loss.body[0]) && loss.body[1] === 'We will leave that run alone for a week.', loss && loss.body[0]);

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
