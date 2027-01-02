/* warfront.test.js - what a war eats, and what cutting it off does (2026-12-26).
 *
 *     node test/warfront.test.js
 */
'use strict';
global.window = global;
var path = require('path'), S = path.join(__dirname, '..', 'src') + '/';
['vec3', 'rng', 'slipspace', 'kepler', 'mining', 'economy', 'generate'].forEach(function (m) { require(S + m + '.js'); });
var Eco = global.Economy, Gen = global.Gen, Galaxy = require(S + 'galaxy.js'), Wars = require(S + 'wars.js'), F = require(S + 'warfront.js');
var ST = require(S + 'shiptrade.js');
var pass = 0, fail = 0, DAY = 86400;
function ok(c, m) { if (c) { pass++; } else { fail++; console.log('FAIL  ' + m); } }

var gal = Galaxy.build('front0');
/* Summed a few stars at a time, as a frame does it, and all at once. */
var steps = 0;
while (!Wars.warm(gal, 9)) steps++;
var slow = JSON.stringify(Wars.summaries(gal));
Wars._reset();
ok(steps > 5 && slow === JSON.stringify(Wars.summaries(gal)), 'summing the galaxy up a few stars at a time gives the same sum');

var G = { t: 0, warDeeds: [] };
var w = Wars.history(gal, G, 3 * Wars.YEAR).wars[0], t = w.t0 + 45 * DAY;
ok(w.t0 >= Wars.EARLIEST, 'no war before anybody starts looking for one');
var front = gal.stars.filter(function (s) { return s.id === w.star; })[0];
function sysOf(st) { return Gen.generateSystem(st.seed, Galaxy.systemOpts(gal, st)); }
var sys = sysOf(front);
function board(sy, at) {
  var o = {};
  sy.ports.forEach(function (p) { if (p.market) Object.keys(p.market.rows).forEach(function (c) { o[p.id + ' ' + c] = Eco.priceAt(p, c, at); }); });
  return o;
}
var peace = board(sys, t);
F.apply(gal, G, sys, front, t, true);
var war = board(sys, t), before = board(sys, w.t0 - DAY), dear = 0, n = 0, thin = 0, strayed = [], fuel = 0, fuels = 0;
Object.keys(peace).forEach(function (k) {
  var c = k.split(' ')[1], a = peace[k], b = war[k];
  if (Eco.CHIPS_IN[c]) return;          // a factory short of chips slows: microchips.test.js
  if (!Eco.WAR_EATS[c]) { if (a.sell !== b.sell || a.stock !== b.stock) strayed.push(k); return; }
  n++; if (b.sell > a.sell * 1.15) dear++; if (b.stock < a.stock || !a.stock) thin++;
  if (c === 'hydrogen') { fuels++; if (b.stock > 20) fuel++; }
});
ok(n > 10 && dear === n && thin === n, 'over the contested star everything a fleet is made of is dearer and thinner (' + dear + ', ' + thin + ' of ' + n + ')');
ok(!strayed.length, 'and grain is still grain (' + strayed.slice(0, 3).join(', ') + ')');
ok(fuel === fuels, 'and there is still fuel to leave on (' + fuel + ' of ' + fuels + ' ports)');
var ref = sysOf(front);
ok(JSON.stringify(board(ref, w.t0 - DAY)) === JSON.stringify(before), 'the day before it began, every price is the peacetime one');
var after = w.t1 + 100 * DAY, alone = Wars.history(gal, G, after).wars.filter(function (x) { return x.t0 < after && x.t1 > after - 100 * DAY && (x.att === w.att || x.def === w.att || x.att === w.def || x.def === w.def); });
if (alone.length === 1) ok(JSON.stringify(board(ref, after)) === JSON.stringify(board(sys, after)), 'and a hundred days after it ends they are again');
var p0 = sys.ports.filter(function (p) { return p.market && p.market.rows.alloys; })[0];
ok(Math.abs(Eco.lotPrice(p0, 'alloys', 1, -1, t).each / Eco.price(p0, 'alloys', t).sell - 1) < 0.02, 'a lot sells at the price on the board');
var again = sysOf(front); F.apply(gal, { t: t }, again, front, t, true);
ok(JSON.stringify(board(again, t)) === JSON.stringify(war), 'and a reload finds the same prices');

/* A star of nobody at war. */
var out = gal.stars.filter(function (s) { var o = Wars.ownerAt(gal, G, s.id, w.t0); return s.factionId && o !== w.att && o !== w.def; })[0];
if (out) { var so = sysOf(out); F.apply(gal, G, so, out, t, true); ok(!so.ports.some(function (p) { return p.market && p.market.wars; }) || so.wars.length, 'an empire not fighting pays nothing for it'); }
ok(F.nearness(0) === 1 && F.nearness(32) < 0.6 && F.nearness(500) >= F.FAR, 'worst at the front, less with distance, never nothing');

/* ---- your hand -------------------------------------------------------------- */
var here = F.here(sys, t), need = F.needs(gal, here.side);
ok(!!Eco.BY_ID[need] && F.WORTH[need] > 0, 'each side is short of something you can haul (' + need + ')');
var odds0 = Wars.oddsOf(w);
function warNow() { return Wars.history(gal, G, 3 * Wars.YEAR).wars.filter(function (x) { return x.id === w.id; })[0]; }
G.t = t;
ok(F.supplied(gal, G, sys, 'grain', 5000, t) === null && !G.warDeeds.length, 'nobody wins a war with your grain');
F.supplied(gal, G, sys, need, 1, t);
ok(!G.warDeeds.length && G.warWork[w.id].v > 0, 'one tonne is remembered and moves nothing');
F.supplied(gal, G, sys, need, -1, t);
ok(Math.abs(G.warWork[w.id].v) < 1e-9, 'a load bought from a side and sold back to it comes to nothing');
var load = F.STEP / F.WORTH[need];
var r = F.supplied(gal, G, sys, need, load, t);
ok(r && r.side === here.side && G.warDeeds.length === 1 && G.warDeeds[0].v === 2 * F.PUSH, 'what a side is shortest of counts double');
ok(Math.sign(Wars.oddsOf(warNow()) - odds0) === (here.side === w.att ? 1 : -1), 'supplying it helps it');
F.supplied(gal, G, sys, need, -3 * load, t + DAY);
ok(Math.sign(Wars.oddsOf(warNow()) - odds0) === (here.side === w.att ? -1 : 1), 'and cutting it off hurts it');
F.supplied(gal, G, sys, need, -1e6, t + 2 * DAY);
ok(Math.abs(Wars.oddsOf(warNow()) - odds0) <= Wars.ODDS_CAP + 1e-9, 'but never past the cap');
ok(Wars.history(gal, G, 3 * Wars.YEAR).wars.length > 0 && /better/.test(F.word(gal, r)), 'and the pilot is told');
var calm = F.supplied(gal, { t: DAY }, sysOf(front), need, 1e5, DAY);
ok(calm === null, 'in peacetime it is only trade');

/* A ship you stop never makes her delivery. */
(function () {
  var route = sys.traffic.filter(function (r) { return r.period > 0 && !r.oneWay && !r.playerPort && (r.out || []).some(function (m) { return m.qty > 5 && sys.byId[r.to].market.rows[m.cid]; }); })[0];
  var m = route.out.filter(function (x) { return x.qty > 5 && sys.byId[route.to].market.rows[x.cid]; })[0], to = sys.byId[route.to];
  var at = route.t0 + Math.ceil((t - route.t0) / route.period) * route.period + 60, G2 = { t: at, here: front, galaxy: gal, warDeeds: [] };
  delete to.market.shorts;
  var full = Eco.priceAt(to, m.cid, at + route.cruise + DAY).stock;
  ST.lostCargo(G2, sys, { kind: 'trader', liftedFrom: route }, [{ cid: m.cid, qty: m.qty }], at);
  ok(to.market.shorts && to.market.shorts.length === 1 && Eco.priceAt(to, m.cid, at + route.cruise + DAY).stock <= full, 'a hauler you destroy leaves her port short');
  ok(ST.lostCargo(G2, sys, { kind: 'pirate' }, [{ cid: m.cid, qty: 9 }], at) === null && to.market.shorts.length === 1, 'and a pirate leaves nobody short');

  /* Killed for you by a ship on your wing is killed by you. Killed by anybody
   * else is not: aggression.js books a pirate's. */
  ['sim', 'combat'].forEach(function (m) { require(S + m + '.js'); });
  G2.ship = { pos: { x: 0, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 0 } };
  function killedBy(by) {
    delete to.market.shorts;
    var h = { id: 'h1', name: 'Halcyon', kind: 'trader', liftedFrom: route, manifest: [{ cid: m.cid, qty: m.qty }] };
    global.Combat.killNpc(sys, G2, h, at, {}, by);
    delete route.dead; delete route.diedAt;
    return (to.market.shorts || []).length;
  }
  ok(killedBy(null) === 1 && killedBy({ id: 'w1', name: 'Wren', follower: true }) === 1, 'your guns or a ship on your wing, her port goes short once');
  ok(killedBy({ id: 'x1', name: 'Scrag', kind: 'pirate' }) === 0, 'and somebody else\'s kill is not yours');
})();

/* A ship that trades for you, and a house's hulls, deal at the board's own
 * prices: the war's bid is in them, and a reload does not change them. */
(function () {
  var TF = require(S + 'tradingfirm.js');
  var p = sys.ports.filter(function (q) { return q.market && q.market.rows.alloys; })[0], r = p.market.rows.alloys;
  var st = Eco.analyticStock(p, 'alloys', t), calmly = TF.lotValue(p, 'alloys', st, 1, -1, false), now = TF.lotValue(p, 'alloys', st, 1, -1, false, 1, t);
  ok(now > calmly * 1.05 && Math.abs(now / Eco.priceAt(p, 'alloys', t).sell - 1) < 1e-9, 'a hull trading for you is paid what the board says in a war');
  var fresh = { t: t, warDeeds: [], galaxy: gal, here: front, sys: sysOf(front) };
  Wars._reset();
  ok(F.apply(gal, fresh, fresh.sys, front, t) === null && !fresh.sys.wars, 'just after a load the wars are not worked out yet');
  ok(F.settle(fresh) && fresh.sys.wars.length > 0 && !F.settle(fresh), 'and a caller that cannot wait has them at once, and only once');
  /* An arsenal: its pace is the closed form's when asked bare. */
  var a = { id: 'ars', market: { role: 'arsenal', rows: { munitions: { prod: 10, cons: 0, cap: 300, base: 0.5, amp: 0, periodS: DAY, phase: 0, local: 1 }, motors: { prod: 0, cons: 7, cap: 200, base: 0.5, amp: 0, periodS: DAY, phase: 0, local: 1 } }, ledger: {}, inbound: [] } };
  var was = Eco.analyticStock(a, 'munitions', t), bare = Eco.analyticStock(a, 'munitions', t, true);
  Eco.applyTrade(a, 'motors', 95, t - 3 * DAY);
  ok(Eco.analyticStock(a, 'munitions', t) < was && Eco.analyticStock(a, 'munitions', t, true) === bare, 'buying up an arsenal\'s motors slows it, but not in a price that must survive a reload');
})();

console.log(pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
