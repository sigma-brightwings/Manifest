/* worksplay.test.js - the works and the war, in the whole game (2026-12-26):
 * what the market says in wartime, that selling to a side at war counts, your
 * own works on the yard's page, and missile crates opened at the counter.
 *
 *     node test/worksplay.test.js
 */
'use strict';
const H = require('./headless-boot.js');
const G = H.G, Eco = global.Economy, Wars = global.Wars, F = global.Warfront, St = global.Stations, Wk = global.Works;
let pass = 0, fail = 0;
function ok(c, m) { if (c) { pass++; } else { fail++; console.log('FAIL  ' + m); } }
const text = function () { return (H.texts || []).join('\n'); };
const DAY = 86400;

H.start('front0'); G.tutorial = null;
for (let i = 0; i < 3; i++) H.frame(16);
/* ---- a market in wartime -------------------------------------------------- */
Wars.summaries(G.galaxy);
const w = Wars.history(G.galaxy, G, 3 * Wars.YEAR).wars[0];
const front = G.galaxy.stars.filter(function (s) { return s.id === w.star; })[0];
G.t = w.t0 + 40 * DAY;
G.enterSystem(front, { fresh: true });
const port = G.sys.ports.filter(function (p) { return p.market && !p.market.blackMarket && p.market.rows.alloys && !p.surface && p.docking; })[0];
G.ship.docked = port.id; G.ship.credits = 1e6; G.ship.cargoCap = 9999; G.menu = null; G.panel = 0;
G.market = { port: port, sel: 0 }; H.frame(16);
ok(/AT WAR/.test(text()) && /shortest of/.test(text()), 'and says there is a war on and what its side lacks');
ok(/gone to the war/.test(text()), 'and which shelves it has been at');
ok(!/NaN|undefined/.test(text()), 'and nothing on it is not a number');
/* Selling what they need, from the terminal, is a push. */
const need = F.needs(G.galaxy, F.here(G.sys, G.t).side), rows = Eco.priceList(port, G.t).map(function (r) { return r.id; });
if (rows.indexOf(need) >= 0) {
  G.ship.cargo = {}; G.ship.cargo[need] = 4000; G.market.sel = rows.indexOf(need);
  const n0 = (G.warDeeds || []).length, held = G.ship.cargo[need];
  H.key('End'); H.frame(16);
  ok(G.ship.cargo[need] !== held && ((G.warDeeds || []).length > n0 || Object.keys(G.warWork || {}).length > 0), 'selling ' + need + ' there counts for the side that bought it');
}
G.market = null;
/* The frame's own work: the sum spread over frames, and a system kept up. */
Wars._reset(); F._reset(); G.sys._warKey = null;
let frames = 0;
while (!Wars.ready(G.galaxy) && frames < 4000) { H.frame(16); frames++; }
for (let i = 0; i < 40; i++) H.frame(16);
ok(Wars.ready(G.galaxy) && frames > 100 && G.sys._warKey, 'the galaxy is summed up across frames, not in one (' + frames + ')');

/* ---- a works of your own ---------------------------------------------------- */
const home = G.sys, host = home.bodies.filter(function (b) { return b.kind === 'moon' || b.kind === 'planet'; })[2];
const st = { id: 'play1', name: 'Longfuse Arsenal', star: G.here.id, starName: G.here.name, type: 'arsenal', typeName: 'Arsenal', kind: 'orbital', host: host.id, hostName: host.name,
  orbit: { parent: host.id, a: host.radius * 1.8, e: 0, inc: 0, lan: 0, argp: 0, m0: 0 },
  crates: ['armsline', 'warehouse', 'quarters'], order: [0, 1, 2], rates: { unpack: 1.5, ferry: 1 }, foundN: 3, added: [], recs: [],
  startedAt: G.t - 40 * DAY, hand: { 0: G.t - 30 * DAY, 1: G.t - 30 * DAY, 2: G.t - 30 * DAY }, crew: [], licence: null, faction: null, crawler: {}, stock: {}, seedKey: 'play', announced: true, seized: false };
G.stations = [st];
St.inject(G, home, G.here.id);
const mine = home.byId[St.portId(st)];
ok(mine && mine.market.role === 'arsenal' && mine.market.rows.munitions.prod > 0, 'an arsenal you founded is an arsenal');
G.ship.docked = mine.id; G.ship.cargo = { motors: 30, alloys: 20, chips: 3 };
const R = Wk.feedFromHold(G, st, 'arsenal', G.t);
ok(R.ok, 'its bins fill from the hold');
const snap = JSON.parse(JSON.stringify(global.Save.snapshot(G)));
ok(JSON.stringify((snap.stations || [])[0].lines) === JSON.stringify(st.lines), 'and the save keeps them');
G.t += 5 * DAY; H.frame(16);
/* The yard's window (its own since 2026-12-31), every row of INDUSTRY, and
 * worked from the keyboard: the rows carry figures that run while you look. */
const Sc = global.Screens;
G.menu = null; G.market = null;
const opened = G.openYard('works'); H.frame(16); H.frame(16);
ok(opened.ok && G.yard && G.yardTab === 'works' && /YOUR STATIONS/.test(text()), 'the yard has an industry page');
const find = function (re) { return Sc.yardRows().findIndex(function (r) { return re.test(r.label); }); };
ok(find(/YOUR LINE/) >= 0 && find(/TAKE MUNITIONS/) >= 0, 'your half of the line is on it');
ok(!/NaN|undefined/.test(text()) && !Sc.yardRows().some(function (r) { return /NaN|undefined/.test(r.label + r.sub); }), 'with nothing on it that is not a number');
const press = function (re) { G.yard.sel = find(re); H.frame(16); G.t += 600; H.frame(16); H.key('Enter'); H.frame(16); };
delete G.ship.cargo.munitions;
press(/TAKE MUNITIONS/);
ok(G.ship.cargo.munitions > 0, 'and what it made comes aboard on one Enter, with the count still running');
/* Crates at the counter, under STORES and nowhere above it. */
G.ship.racks = {}; G.ship.missiles = 0;
G.ship.cargo.munitions = 5; G.yardTab = 'buy'; H.frame(16); H.frame(16);
const buy = Sc.yardRows(), crate = find(/MUNITIONS IN YOUR HOLD/);
ok(crate >= 0, 'the counter offers to open a crate');
const headOf = function (n) { return Sc.yardRows().slice(0, n).filter(function (r) { return r.head; }).map(function (r) { return r.label; }).join(); };
ok(headOf(crate) === 'STORES', 'under the first heading, STORES (' + headOf(crate) + ')');
const fill = find(/^ +FILL A RACK OF/);
ok(fill > crate && !buy[fill].disabled, 'and a rack that is short can be filled');
if (fill >= 0) {
  const had = G.ship.cargo.munitions;
  press(/^ +FILL A RACK OF/);
  ok(G.ship.cargo.munitions < had, 'on one Enter, out of the hold');
}
/* Where nobody sells a missile the crates still come under the heading. */
const soldAt = global.Combat.missileSoldAt;
global.Combat.missileSoldAt = function () { return false; };
G.ship.cargo.munitions = 5; H.frame(16);
ok(headOf(find(/MUNITIONS IN YOUR HOLD/)) === 'STORES', 'also at a port that sells no missiles');
global.Combat.missileSoldAt = soldAt;
G.closeYard();

console.log(pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
