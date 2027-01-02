/* works.test.js - the four works (2026-12-26): where they stand, that they
 * move nothing that was there before, the trade, founding one, the owner's
 * half of the line, and opening missile crates.
 *
 *     node test/works.test.js
 */
'use strict';
global.window = global;
var path = require('path'), S = path.join(__dirname, '..', 'src') + '/';
['vec3', 'rng', 'slipspace', 'kepler', 'mining', 'economy', 'generate', 'sim', 'combat', 'crew', 'holdings', 'licence', 'claims'].forEach(function (m) { require(S + m + '.js'); });
var Eco = global.Economy, Gen = global.Gen, Sim = global.Sim, Combat = global.Combat;
var Galaxy = require(S + 'galaxy.js'), Cn = require(S + 'construction.js'), St = require(S + 'stations.js'), Wk = require(S + 'works.js');
var CargoKit = require(S + 'cargokit.js');
global.G = null;

var pass = 0, fail = 0, DAY = 86400;
function ok(c, m) { if (c) { pass++; } else { fail++; console.log('FAIL  ' + m); } }

/* ---- where they stand, and what they leave alone -------------------------- */
var stars = [];
for (var s = 0; s < 14; s++) (function (g) {
  g.stars.filter(function (x) { return x.factionId; })
    .sort(function (a, b) { return Galaxy.distance3(a, g.home) - Galaxy.distance3(b, g.home); }).slice(0, 6)
    .forEach(function (st) { stars.push({ seed: st.seed, opts: function () { return Galaxy.systemOpts(g, st); } }); });
})(Galaxy.build('works-t' + s));
var made = stars.map(function (x) { return Gen.generateSystem(x.seed, x.opts()); });
var bare = stars.map(function (x) { return Gen.generateSystem(x.seed, Object.assign(x.opts(), { noWorks: true })); });
var ROLES = Object.keys(Eco.WORKS), all = { foundry: [], powdermill: [], partsworks: [], arsenal: [] }, twice = 0;
made.forEach(function (sys) {
  ROLES.forEach(function (r) {
    var l = sys.ports.filter(function (p) { return p.market && p.market.role === r; });
    if (l.length > 1) twice++;
    l.forEach(function (p) { all[r].push({ p: p, sys: sys }); });
  });
});
ROLES.forEach(function (r) {
  ok(all[r].length > 4 && all[r].length < made.length * 0.6, 'some systems have a ' + r + ' and most do not (' + all[r].length + ' of ' + made.length + ')');
  ok(all[r].every(function (x) { return x.p.dressing.signs.some(function (g) { return g.text === Eco.ROLE_BY_ID[r].sign; }); }), 'every ' + r + ' says what it is outside');
});
ok(!twice, 'never two of one kind in a system (' + twice + ')');
ok(all.foundry.every(function (x) { return x.p.surface && !x.p.parentBody.atmosphere; }), 'every foundry is on the ground of an airless world');
ok(all.powdermill.every(function (x) {
  return !x.p.surface && x.p.parentBody.children.filter(function (c) { return c.market && c !== x.p; }).length === 0;
}), 'every powder mill has its world to itself');
ok(all.partsworks.every(function (x) { return x.p.parentBody.children.some(function (c) { return c.market && c.market.role === 'shipyard'; }); }), 'every parts works is over a world with a shipyard');
ok(all.arsenal.every(function (x) { return x.sys.patrols.some(function (p) { return p.kind === 'navy'; }) || x.sys.heldBy === 'syndicate'; }), 'every arsenal has a navy, or the Syndicate, to answer to');

function flat(o) { return JSON.stringify(o, function (k, v) { return k === 'parentBody' || k === 'parent' && v && typeof v === 'object' || k === 'market' || k.charAt(0) === '_' ? undefined : v; }); }
var NEW = { motors: 1, shipparts: 1, munitions: 1 }, moved = [];
made.forEach(function (a, i) {
  var b = bare[i], mine = {};
  ROLES.forEach(function (r) { all[r].forEach(function (x) { if (x.sys === a) mine[x.p.id] = 1; }); });
  if (flat(a.patrols) !== flat(b.patrols)) moved.push('patrols ' + i);
  if (flat(a.workers) !== flat(b.workers)) moved.push('workers ' + i);
  if (flat(a.traffic.filter(function (r) { return !mine[r.latePort]; })) !== flat(b.traffic)) moved.push('traffic ' + i);
  b.ports.forEach(function (q) {
    var p = a.byId[q.id];
    if (!p || p.name !== q.name || p.radius !== q.radius || flat(p.orbit) !== flat(q.orbit)) { moved.push(q.id); return; }
    if (!q.market) return;
    Object.keys(q.market.rows).forEach(function (c) {
      var r = p.market.rows[c], o = q.market.rows[c];
      if (NEW[c]) return;                  // what a system with a works in it sells for less, on purpose
      if (!r || r.prod !== o.prod || r.cons !== o.cons || r.cap !== o.cap || r.local !== o.local) moved.push(q.id + ' ' + c);
    });
  });
});
ok(!moved.length, 'the works move no port, ship, patrol or price that was there (' + moved.slice(0, 5).join(', ') + ')');
ok(flat(made.map(function (x) { return x.ports; })) === flat(stars.map(function (x) { return Gen.generateSystem(x.seed, x.opts()).ports; })), 'and the same star has the same works twice');

/* ---- the trade ------------------------------------------------------------- */
ROLES.forEach(function (r) {
  var w = Eco.WORKS[r], lose = 0, n = 0;
  all[r].forEach(function (x) {
    [20, 90, 200].forEach(function (d) {
      var feed = 0; n++;
      for (var f in w.feed) feed += w.feed[f] * Eco.priceAt(x.p, f, d * DAY).sell;
      if (!(Eco.priceAt(x.p, w.makes, d * DAY).buy > feed)) lose++;
    });
  });
  ok(lose <= n * 0.05, 'a ' + r + ' sells for more than its feed costs (' + lose + ' of ' + n + ' days lose)');
  if (w.makes !== 'alloys') {
    var cost = 0; for (var f in w.feed) cost += w.feed[f] * Eco.BY_ID[f].base;
    ok(Math.abs(Eco.BY_ID[w.makes].base / cost - Eco.WORKS_MARGIN) < 0.02, w.makes + ' is priced off its recipe');
  }
});
ok(['motors', 'munitions'].every(function (c) { return CargoKit.kindFor(c) === 'secure'; }), 'motors and munitions travel locked');
(function () {
  var a = all.arsenal[0].p, t = 40 * DAY;
  a.market.ledger.chips = { q: 1e6, t0: t - 6 * DAY }; a.market.ledger.motors = { q: 1e6, t0: t - 6 * DAY };
  var full = Eco.price(a, 'munitions', t);
  a.market.ledger.motors = { q: -1e6, t0: t - 6 * DAY };
  var none = Eco.price(a, 'munitions', t);
  ok(full.pace === 1 && none.pace < 0.4 && none.short === 'motors' && none.buy > full.buy, 'an arsenal with no motors slows, says so and charges more (' + none.pace + ')');
  delete a.market.ledger.motors; delete a.market.ledger.chips;
})();

/* ---- founding one ---------------------------------------------------------- */
var LOAD = { foundry: 'foundry', powdermill: 'powderline', partsworks: 'partsline', arsenal: 'armsline' };
ROLES.forEach(function (r) {
  var rows = Cn.canFound([LOAD[r], 'warehouse', 'quarters']).filter(function (x) { return x.ok; });
  ok(rows.length === 1 && rows[0].id === r, 'a ' + LOAD[r] + ', a warehouse and quarters found a ' + r);
});
var home = made.filter(function (sys) { return sys.ports.length > 3; })[0];
var busy = home.ports.filter(function (p) { return !p.surface; })[0].parentBody;
var empty = home.bodies.filter(function (b) { return (b.kind === 'moon' || b.kind === 'planet') && !(b.children || []).some(function (c) { return c.market; }) && b.type !== 'gasGiant' && b.type !== 'iceGiant'; })[0];
ok(/weight/.test(Wk.siteRefusal('foundry', 'orbital', busy, home)) && Wk.siteRefusal('foundry', 'surface', busy, home) === null, 'a foundry goes on the ground, and says why not in orbit');
ok(/goes up/.test(Wk.siteRefusal('powdermill', 'orbital', busy, home)) && Wk.siteRefusal('powdermill', 'orbital', empty, home) === null, 'a powder mill wants a world to itself, and says why');
ok(Wk.siteRefusal('partsworks', 'orbital', busy, home) === null && Wk.siteRefusal('arsenal', 'orbital', busy, home) === null, 'the other two go anywhere');

function found(r, id) {
  var st = { id: id, name: 'Test ' + r, star: 'x', type: r, typeName: r, kind: 'orbital', host: empty.id,
             orbit: { parent: empty.id, a: empty.radius * 1.7, e: 0, inc: 0, lan: 0, argp: 0, m0: 0 },
             crates: [LOAD[r], 'warehouse', 'quarters'], order: [0, 1, 2], rates: { unpack: 1.5, ferry: 1 },
             startedAt: 0, hand: { 0: 0, 1: 0, 2: 0 }, crew: [], licence: null, faction: home.ports[0].faction, crawler: {}, stock: {}, seedKey: 'k' + r };
  return { st: st, port: St.makePort(st, home) };
}
ROLES.forEach(function (r) {
  var x = found(r, 'w' + r), m = x.port.market, w = Eco.WORKS[r];
  ok(m.role === r && m.rows[w.makes].prod > 0 && Object.keys(w.feed).every(function (f) { return m.rows[f].cons > 0; }), 'a founded ' + r + ' makes and buys what a ' + r + ' does');
  ok(Math.abs(Wk.rate(x.st, r) - m.worksBy[r]) < 1e-9, 'and half its line is the owner\'s');
  ok(St.incomeWeek(x.st).market > 0, 'and it earns');
});

/* ---- your half of the line -------------------------------------------------- */
(function () {
  var x = found('partsworks', 'wline'), st = x.st, port = x.port, w = Eco.WORKS.partsworks, t0 = 10 * DAY;
  var ship = { docked: port.id, credits: 0, cargo: { alloys: 85, rare: 10, chips: 5, grain: 9 }, cargoCap: 200 };
  var G = { ship: ship, sys: home, stations: [st], t: t0, here: { id: 'x' } };
  ok(!Wk.feedFromHold({ ship: { docked: null, cargo: {} }, sys: home, here: { id: 'x' } }, st, 'partsworks', t0).ok, 'nothing goes in unless you are at her desk');
  var r = Wk.feedFromHold(G, st, 'partsworks', t0);
  ok(r.ok && Math.abs(r.tonnes - 100) < 1e-6 && ship.cargo.grain === 9 && !ship.cargo.alloys, 'the bins take what the line eats and nothing else (' + r.tonnes + ')');
  var per = Wk.rate(st, 'partsworks');
  var five = Wk.lineAt(st, 'partsworks', t0 + 5 * DAY);
  ok(Math.abs(five.out - 5 * per) < 1e-6 && !five.short, 'five days make five days\' worth');
  ok(Math.abs(five.feed.alloys - (85 - 5 * per * w.feed.alloys)) < 1e-6, 'and eat five days\' worth');
  var late = Wk.lineAt(st, 'partsworks', t0 + 400 * DAY);
  ok(Math.abs(late.out - 100) < 1e-6 && late.short, 'and it stops when the feed is gone, not before and not after (' + late.out + ')');
  var a = Wk.lineAt(st, 'partsworks', t0 + 9 * DAY).out;
  var copy = JSON.parse(JSON.stringify(st)); Wk.feedFromHold(G, copy, 'partsworks', t0 + 4 * DAY);
  ok(Math.abs(Wk.lineAt(copy, 'partsworks', t0 + 9 * DAY).out - a) < 1e-6, 'looking in on it on the way changes nothing, and it survives a save');
  G.t = t0 + 400 * DAY;
  var got = Wk.takeProduct(G, st, 'partsworks', G.t);
  ok(got.ok && got.tonnes >= 99 && ship.cargo.shipparts === got.tonnes && ship.credits === 0, 'what it made is yours, free (' + got.tonnes + ' t)');
  ship.cargo = { alloys: 9999, rare: 999, chips: 999 };
  Wk.feedFromHold(G, st, 'partsworks', G.t);
  ok(Math.abs(Wk.lineAt(st, 'partsworks', G.t).feed.alloys - per * Wk.BIN_DAYS * w.feed.alloys) < 0.01, 'a bin holds a month of feed and no more');
  st.dark = true;
  ok(Wk.lineAt(st, 'partsworks', G.t + 9 * DAY).made === 0, 'a dark station makes nothing');
})();

/* A line fitted to a station that was something else first. */
(function () {
  var st = { id: 'wsecond', name: 'Second', star: 'x', type: 'market', typeName: 'Market station', kind: 'orbital', host: empty.id,
             orbit: { parent: empty.id, a: empty.radius * 1.9, e: 0, inc: 0, lan: 0, argp: 0, m0: 0 },
             crates: ['market', 'warehouse', 'quarters'], order: [0, 1, 2], rates: { unpack: 1.5, ferry: 1 }, foundN: 3, added: [],
             startedAt: 0, hand: { 0: 0, 1: 0, 2: 0 }, crew: [], licence: null, faction: null, crawler: {}, stock: {}, seedKey: 'second' };
  var p = St.makePort(st, home), t = 50 * DAY;
  st.crates.push('partsline', 'warehouse'); st.added.push({ idx: 3, at: t }, { idx: 4, at: t }); st.hand[3] = t; st.hand[4] = t;
  St.applyUpgrades({}, home, st, t + DAY);
  var rows = p.market.rows;
  ok(rows.shipparts && rows.shipparts.prod > 0 && rows.chips.cons > 0 && Wk.rolesOf(st)[0] === 'partsworks', 'a line fitted later works too, and brings its appetite');
  ok(Object.keys(rows).every(function (c) { return isFinite(rows[c].cap) && rows[c].cap > 0; }), 'and every shelf it adds is a number');
})();

/* ---- a sea terminal, built after the works ----------------------------------- */
(function () {
  var g = Galaxy.build('kawartha'), seen = 0, deaf = [];
  g.stars.filter(function (x) { return x.factionId; }).slice(0, 60).forEach(function (st) {
    var sys = Gen.generateSystem(st.seed, Galaxy.systemOpts(g, st));
    if (!sys.ports.some(function (p) { return p.forceRole === 'partsworks'; })) return;
    sys.ports.forEach(function (p) {
      var r = p.seaTerminal && p.market.rows.shipparts;
      if (!r || !r.importer) return;
      seen++; if (!r.nearSupply) deaf.push(p.name);
    });
  });
  ok(seen > 5 && !deaf.length, 'a sea terminal pays the near price for what a works in its system makes (' + seen + ')');
})();

/* ---- at a warship yard ----------------------------------------------------- */
(function () {
  /* Belolm on seed ontario: a yard whose naval berths are all off the chart. */
  var g = Galaxy.build('ontario'), st = g.stars.filter(function (x) { return x.name === 'Belolm'; })[0];
  var sys = Gen.generateSystem(st.seed, Galaxy.systemOpts(g, st));
  var navy = sys.ports.filter(function (p) { return p.livery === 'navy' && p.forceRole && Eco.WORKS[p.forceRole]; });
  ok(st.restricted && navy.length > 0 && navy.every(function (p) { return p.classified && p.classified.unlisted; }), 'the navy\'s own works at a warship yard is off the chart like its berths');
})();

/* ---- missile crates --------------------------------------------------------- */
(function () {
  var hull = Object.keys(Combat.HULLS).filter(function (h) { return Combat.HULLS[h].rackSlots === 1; })[0];
  var ship = Sim.createShip ? Sim.createShip() : {};
  ship.hullId = hull; ship.cargo = { munitions: 3 }; ship.racks = {}; ship.missiles = 0; ship.missileId = 'hawk'; ship.cargoCap = 60;
  var G = { ship: ship };
  var r = Wk.openCrate(G, 'hawk');
  ok(r.ok && ship.missiles === Combat.MISSILES.hawk.rack && ship.cargo.munitions === 2, 'a tonne fills a rack of Hawks');
  ok(Wk.crateRefusal(G, 'hawk') === 'rack full' && Wk.crateRefusal(G, 'osprey') === 'no rack free', 'a full rack and a hull with no room say so');
  ship.racks = {}; ship.missiles = 0; ship.cargo.munitions = 1;
  ok(/takes 2 t/.test(Wk.crateRefusal(G, 'osprey')), 'the radar seekers take two');
  ok(!Wk.openCrate(G, 'bootleg').ok && !Wk.openCrate(G, 'rocktorp').ok, 'no crate opens into bootlegs or rock torpedoes');
  ok(Combat.MISSILES.hawk.price * Combat.MISSILES.hawk.rack > 1.5 * Eco.BY_ID.munitions.base, 'and a crate is cheaper than the counter');
})();

console.log(pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
