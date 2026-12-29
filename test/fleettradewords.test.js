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
/* Thirty days of berth and not one run: she says so, and does not call it
 * a loss (2026-12-29, below: "before her first run is finished"). */
check('what she has made, with no run behind her', idle.merchant.runs === 0 && FT.madeOf(idle) < 0 && FT.madeWords(idle, G.t + 30 * DAY) === 'no run finished yet  ·  stake 20,000 cr', FT.madeWords(idle, G.t + 30 * DAY));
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

/* ---- what the first review found unpinned (2026-12-29) -----------------------
 * The review removed these lines one at a time and no test failed: the
 * door or the word was there, and nothing held it. One check each. */
console.log('\nthe doors and words the first review found unpinned');
G.mail = []; G.journal = []; G.ledgerLog = [];
var pin = trader('Pinner'); TF.book(G, G.t); var PL = pin.merchant.leg;
var clamp = trader('Clampet'); waiting(0);
check('one on a leg, one waiting at her clamp', pin.merchant.phase === 'leg' && clamp.merchant.phase === 'idle');
check('her time to go is her leg\'s, and nothing at a clamp', Fleet.eta(pin, PL.t0) === PL.arrive - PL.t0 && Fleet.eta(pin, PL.arrive + 5) === 0 && Fleet.eta(clamp, G.t) === 0);
check('unloading a contract', Missions.unloadRefusal(G, clamp, { carrier: clamp.id }, G.sys.byId[clamp.port]) === BUSY);
function callRow(rec) {
  if (!G.radio) Radio.open(G);
  G.radio.mode = 'list'; G.radio.call = null; G.radio.compose = null; G.radio.letter = null; G.radio.tab = 'calls'; G.radio._c = null;
  var rs = Radio.rows(G, 'calls');
  for (var i = 0; i < rs.length; i++) if (rs[i].kind === 'ship' && rs[i].name.indexOf(rec.name) >= 0) { G.radio.sel = i; return rs[i]; }
  return null;
}
var pinRow = callRow(pin), clampRow = callRow(clamp);
check('the radio\'s call list says where she is bound', !!pinRow && pinRow.where.indexOf('trading → ' + PL.toName) === 0, pinRow && pinRow.where);
check('and where she lies', !!clampRow && clampRow.where.indexOf('trading at ' + clamp.portName) === 0, clampRow && clampRow.where);
/* Her port's board by radio: still in front of her while she turns round
 * at the clamp, gone once she has cast off. */
function board(rec, t) {
  G.t = t; callRow(rec);
  if (!Radio.act(G).ok) return 'no answer';
  var r = Radio.say(G, 'what are they paying for ' + TF.goodName(G.sys.byId[PL.from].market.order[0]) + '?');
  return (r.lines || []).join(' ');
}
var atClamp = board(pin, PL.t0 - 60), castOff = board(pin, PL.t0 + 60);
check('asked for the board before she casts off, she reads it', /Board at /.test(atClamp), atClamp);
check('and once she has: under way, no board', castOff.indexOf('Under way for ' + PL.toName + '. No board till we are alongside.') >= 0, castOff);

console.log('\nher second leg, her last runs, her letters and her days');
G.mail = []; G.journal = []; G.ledgerLog = [];
var two = trader('Twice'); TF.book(G, G.t);
var L1 = two.merchant.leg, sig1 = Fleet.routeFor(two).sig;
check('no last runs before her first sale', !/last runs: /.test(Fleet.report(G, two, L1.t0)));
TF.book(G, L1.arrive);
var L2 = two.merchant.leg;
check('she sold and is on a second leg', two.merchant.runs === 1 && !!L2 && L2.t0 > L1.t0);
check('her report has her last runs', /last runs: \d+ t .+ → /.test(Fleet.report(G, two, L1.arrive)), Fleet.report(G, two, L1.arrive));
var route2 = Fleet.routeFor(two);
check('the sky draws her second leg, not the first one kept', route2.sig !== sig1 && route2.to === L2.to && /^x\|/.test(route2.sig), sig1 + ' ' + route2.sig);
Fleet.recall(G, two, G.t); TF.book(G, L2.arrive);
/* "Nothing pays here" is said once until she next sells, and then may be
 * said again: a wait, a run, and a wait. */
G.mail = [];
var again = trader('Echo'); waiting(0);
check('first she waits, and says so once', again.merchant.waits === 1 && letters('Nothing pays here', again).length === 1);
TF.book(G, again.merchant.next);
var EL = again.merchant.leg;
check('then something pays and she carries it', !!EL && !!EL.cid);
var keepFloor = FT.TUNE.floorMin; FT.TUNE.floorMin = 1e9;
try { TF.book(G, EL.arrive + 3 * DAY); } finally { FT.TUNE.floorMin = keepFloor; }
check('she sold, waits again, and the letter is written a second time and no more', again.merchant.runs === 1 && again.merchant.waits === 4 &&
  letters('Nothing pays here', again).length === 2, letters('Nothing pays here', again).length);
Fleet.recall(G, again, EL.arrive + 3 * DAY);
/* One journal line for each day she sold on, written when that day is
 * over; and your trade ledger keeps its six lines. */
G.journal = []; G.ledgerLog = [];
var days = trader('Dayling'), t0d = G.t; TF.book(G, t0d + 8 * DAY);
var dl = lines('Dayling sold'), dset = {};
dl.forEach(function (e) { dset[Math.floor(e.t / DAY)] = true; });
check('eight days, and she is still trading with seven sales or more behind her', !!days.merchant && days.merchant.runs >= 7, days.merchant && days.merchant.runs);
check('a journal line for each selling day that is over, one a day', dl.length >= 3 && Object.keys(dset).length === dl.length &&
  dl.every(function (e) { return /^Dayling sold \d+ loads? for [+-][\d,]+ cr$/.test(e.text); }), dl.length + ' lines, ' + Object.keys(dset).length + ' days');
check('the loads on those lines are her runs, less the day not yet closed', dl.reduce(function (n, e) { return n + +/sold (\d+) /.exec(e.text)[1]; }, 0) ===
  days.merchant.runs - (days.merchant.day ? days.merchant.day.n : 0));
check('your ledger keeps six lines however many she sells', G.ledgerLog.length === 6 && G.ledgerLog.some(function (e) { return /^Dayling sold /.test(e.text); }), G.ledgerLog.length);
check('and her log keeps her last five runs', FT.lastRuns(days).length === 5);
Fleet.recall(G, days, t0d + 8 * DAY);

/* ---- what a look at the running game found (2026-12-29) ----------------------
 * Three faults of wording, none of them in what she does.
 *
 * BEFORE HER FIRST RUN IS FINISHED. The first stop's berth is charged when
 * she casts off, so a minute after the order was given her row and the
 * yard's HER RUNS read "lost 214 cr in 0 runs in 1 min": true to the
 * credit, and it read as a fault in the order. While no run is finished
 * she says that and her stake; the sum underneath (madeOf) is unchanged
 * and the berth is still charged. From her first sale the made/lost
 * sentence stands. An order that ENDS with no run finished says what the
 * berth came to, since by then it is the whole of the account and there
 * is no "yet".
 *
 * ONE ARRIVAL, ONE WAY OF SAYING WHEN. Her row said "alongside in 4.5 d"
 * (the house's fmtSpan), her answer and the desk's NO ORDERS line said
 * "108 h" (the fleet's fmtEta), and the yard's click said "1d" under a row
 * that read "41 h" (the log's age). Every duration of the order is now
 * FleetTrade.span, the one her row has always used. Her leg is stretched
 * to 108 h here because the house's and the fleet's part company only
 * past two days; under that they happen to agree. The yard's click is
 * held where the yard is drawn (test/textoverlap.test.js). */
console.log('\nbefore her first run is finished, and one way of saying when');
G.mail = []; G.journal = []; G.ledgerLog = [];
var FD = global.FleetDesk;
var newly = trader('Newly'); TF.book(G, G.t);
var NWL = newly.merchant.leg;
check('cast off: the berth is charged and no run is finished', !!NWL && newly.merchant.runs === 0 && FT.madeOf(newly) < 0, FT.madeOf(newly));
check('she does not call that a loss', FT.madeWords(newly, NWL.t0) === 'no run finished yet  ·  stake 20,000 cr', FT.madeWords(newly, NWL.t0));
check('nor do her report and her row', [Fleet.report(G, newly, NWL.t0), Fleet.overview(G, G.sys, NWL.t0).ships.filter(function (r) { return r.id === newly.id; })[0].doing].every(function (s) {
  return /  ·  no run finished yet  ·  stake 20,000 cr/.test(s) && !/lost|made/.test(s); }), Fleet.report(G, newly, NWL.t0));
TF.book(G, NWL.arrive);
check('after her first sale the sum is said as it was', newly.merchant.runs === 1 && /^(made|lost) [\d,]+ cr in 1 run in [\d.]+ (min|h|d)  ·  stake 20,000 cr$/.test(FT.madeWords(newly, NWL.arrive)), FT.madeWords(newly, NWL.arrive));
var NW2 = newly.merchant.leg, when = G.t;
NW2.arrive = when + 108 * 3600;
var inRow = 'alongside in ' + TF.fmtSpan(108 * 3600);
check('her row says when in days', inRow === 'alongside in 4.5 d' && FT.phaseOf(newly, when).indexOf(inRow) >= 0 && FT.span(108 * 3600) === '4.5 d', FT.phaseOf(newly, when));
var down = FD.orders(G, newly, when)[0].go(when);
check('her answer at the desk says the same', down.ok && /Standing down after this run\. Alongside in 4\.5 d\."$/.test(down.text), down.text || down.why);
check('and the desk\'s line after it', FD.orders(G, newly, when)[0].detail === 'She is standing down after this run, alongside in 4.5 d.', FD.orders(G, newly, when)[0].detail);
var byR = byRadio(newly);
check('and her answer by radio', /Standing down after this run\. Alongside in 4\.5 d\./.test(byR), byR);
FT.endFor(G, newly, G.t, 'stood down');
/* The ending with no run behind her: Idle's journal line, far above, was
 * "lost 6,634 cr in 0 runs". */
var never = trader('Never'); waiting(2); Fleet.recall(G, never, G.t + 2 * DAY);
var nl = lines('Never stands down at ')[0];
check('an order that ends with no run finished says what the berth came to', !never.merchant && !!nl && /: no run finished, [\d,]+ cr of berth paid in [\d.]+ (min|h|d)\s+·\s+stake 20,000 cr$/.test(nl.text), nl && nl.text);
var atOnce = trader('Atonce'); Fleet.recall(G, atOnce, G.t);
var al = lines('Atonce stands down at ')[0];
check('and one ended before anything was charged says only that', !!al && /: no run finished\s+·\s+stake 20,000 cr$/.test(al.text), al && al.text);

/* HER ANSWER TO TRADE AND THE ROW IT WAS PRESSED FROM (the third thing the
 * look found: the row said 4,689 cr and her answer 4,690). It is not two
 * roundings of one sum. The row is up to a second old when it is pressed
 * (fleetdesk.js current), the order is given at the instant of the press,
 * and the far shelf's forecast had moved a credit in between: measured
 * here on a Talon at 20,000 cr, 858 of 20,000 pairs of previews one second
 * apart differ, each by a credit of proceeds. Her answer states the run
 * as the booking will ask it, at the instant the stake is taken, which is
 * the one she flies; forcing the row's figure into it would have her say
 * a sum her own booking does not hold. So it is left, and pinned: pressed
 * at the row's own instant the two agree to the credit, and pressed later
 * her answer is that instant's. */
var third = T.park('talon', 'Third'); third.id += '-Third'; third.fit.utility1 = 'tradescan'; G.ship.credits = 200000;
var trow = FD.orders(G, third, G.t).filter(function (o) { return o.id === 'trade:20000'; })[0];
var later = 0;
for (var dk = 1; dk <= 600 && !later; dk++) { var pk = FT.preview(G, third, 20000, G.t + dk); if (pk.ok && pk.text !== trow.detail) later = dk; }
var purse3 = G.ship.credits, same = trow.go(G.t);
check('pressed at the row\'s own instant, her answer is the row\'s run to the credit', same.ok && same.text.indexOf('First run: ' + trow.detail.split('  ·  ')[0] + '.') >= 0, same.text || same.why);
FT.endFor(G, third, G.t, 'stood down'); G.ship.credits = purse3;
var late = later ? trow.go(G.t + later) : null;
check('pressed later, it is the run as it stands at the press', !!late && late.ok && late.text.indexOf('First run: ' + FT.preview(G, ghost3(), 20000, G.t + later).text.split('  ·  ')[0] + '.') >= 0, late ? late.text || late.why : 'no later instant differed in ten minutes');
function ghost3() { var g = {}; for (var k in third) g[k] = third[k]; g.merchant = null; return g; }
if (third.merchant) FT.endFor(G, third, G.t + later, 'stood down');

console.log('\non your wing');
/* The live wing, last in the file because you have to cast off for it: a record that somehow carries Follow me and the order
 * together is not flown (wing.js sync). A plain follower beside her is
 * the control that the frame did lift somebody. */
(function () {
  var Wing = global.Wing, Sim = global.Sim, V = global.V, s = G.ship, port = G.sys.byId[s.docked];
  var plainF = T.park('talon', 'Follower'); plainF.id += '-Follower';
  var both = T.park('talon', 'Twoheart'); both.id += '-Twoheart'; both.fit.utility1 = 'tradescan';
  var f1 = Wing.follow(G, plainF, G.sys, G.t), f2 = Wing.follow(G, both, G.sys, G.t);
  both.merchant = { v: 1, stake: 20000, cash: 20000, paid: 0, basis: 0, since: G.t, next: G.t + 1e9, phase: 'idle', leg: null,
                    stop: false, runs: 0, waits: 0, burnt: {}, log: [], day: null, told: {} };
  Sim.undockShip(s, G.sys, G.t, 0.003);
  var ps = Sim.bodyState(port, G.sys, G.t), hs = Sim.bodyState(port.parentBody, G.sys, G.t);
  s.pos = V.addScaled(ps.pos, V.norm(V.sub(ps.pos, hs.pos)), port.radius + 5); s.vel = V.clone(ps.vel);
  s.docked = null; s.landed = false; s.arrival = null; s.departed = null; s.padHold = null;
  Wing.sync(G, G.sys, G.t);
  check('both took Follow me, and the plain one lifts', f1.ok && f2.ok && !!Wing.specOf(G.sys, plainF), f1.why || f2.why);
  check('a record with the order and Follow me together is not flown', !Wing.specOf(G.sys, both) && !both.follow.live);
  both.merchant = null;
  Wing.sync(G, G.sys, G.t);
  check('and is, once the order is off her', !!Wing.specOf(G.sys, both));
})();

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
