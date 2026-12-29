/* Ordering a ship of your own design (yarddesign.js, 2026-12-28): who will
 * take the order, what comes out of the hold and the purse, delivery, and
 * that she comes back from a save - or, when the save has been tampered
 * with, that the career still does. */
require('./headless-boot.js');
var G0 = globalThis, SP = G0.StationPlans, S = G0.ShipPlans, C = G0.CustomHull, Y = G0.YardDesign, Combat = G0.Combat, Save = G0.Save, D = G0.Designer;
var pass = 0, fail = 0;
function ok(c, m) { if (c) pass++; else { fail++; console.log('FAIL ' + m); } }
SP.refresh();

var galaxy = G0.Galaxy.build('kawartha'), at = null;
galaxy.stars.some(function (st) {
  var sys = G0.Gen.generateSystem(st.seed, { faction: galaxy.factionById[st.factionId], allFactions: galaxy.factions });
  sys.starId = st.id;
  var ports = sys.bodies.filter(function (b) { return b.market && b.docking !== false; });
  var yard = ports.filter(function (p) { return Combat.isShipyard(p); })[0], other = ports.filter(function (p) { return !Combat.isShipyard(p); })[0];
  if (yard && other) at = { star: st, sys: sys, yard: yard, other: other };
  return !!at;
});
ok(at, 'there is a shipyard to order from');
function career(credits) {
  var planet = at.sys.bodies.filter(function (b) { return b.kind === 'planet'; })[0], s = G0.Sim.circularOrbit(planet, at.sys, 0, planet.radius * 0.6, 0.1, 0);
  Combat.initShip(s);
  s.docked = at.yard.id; s.credits = credits; s.cargo = {}; s.hot = {};
  return { seed: 'kawartha', galaxy: galaxy, here: at.star, sys: at.sys, t: 1000, ship: s, missions: [], fleet: [], orders: [], standing: {}, powers: {}, ledgerLog: [] };
}
function plan(id, name) { var p = S.fromHull(id).plan; p.name = name; return p; }

/* who takes the order */
var G = career(1e6), p = plan('talon', 'Sparrow'), bill = C.cost(p);
var q = Y.quote(G, p, {});
ok(q.ok && q.pay.credits === bill.total && q.days === Combat.BUILD_DAYS.S, 'a sound design is quoted at its bill: ' + q.why);
G.ship.docked = at.other.id;
ok(!Y.quote(G, p, {}).ok && !Y.place(G, p, {}).ok && !Y.open(G).ok && !G.designer, 'only a shipyard takes it');
G.ship.docked = null;
ok(!Y.place(G, p, {}).ok, 'and not from out in space');
G.ship.docked = at.yard.id;
var broken = plan('talon', 'Holed'); broken.pieces = broken.pieces.filter(function (x) { return x.id !== 'cockpit'; });
var r = Y.place(G, broken, {});
ok(!r.ok && /cockpit/.test(r.why) && G.orders.length === 0 && G.ship.credits === 1e6, 'a design with something wrong is refused, saying what, and nothing is spent: ' + r.why);
ok(!Y.quote(G, SP.blank('ship', 'untitled'), {}).ok, 'nothing drawn is nothing to order');
G.ship.credits = bill.total - 1;
r = Y.place(G, p, {});
ok(!r.ok && /short/.test(r.why) && G.ship.credits === bill.total - 1, 'a credit short is refused: ' + r.why);

/* materials */
G = career(1e6);
G.ship.cargo = { alloys: 500, computers: 0.05, water: 4 };
G.ship.hot = { computers: 0.05 };
G.missions = [{ cid: 'alloys', tonnes: 497 }];
G.ship.cargoCost = { alloys: { cr: 3000, t: 3 } };
var need = bill.mats.alloys;
ok(need > 3, 'the talon takes more than three tonnes of alloys, for the test below');
q = Y.quote(G, p, { alloys: 1e9, computers: 1e9, water: 4 });
ok(Math.abs(q.have.alloys - 3) < 1e-9, 'alloys under contract are not offered: ' + q.have.alloys);
ok(q.have.computers === 0, 'nor are stolen ones');
ok(!q.pay.taken.water && Math.abs(q.pay.credits - Math.round(bill.total - 3 * C.matPrice('alloys'))) <= 1, 'three tonnes come off the price at what they are worth');
r = Y.place(G, p, { alloys: 1, computers: 1e9, bad: 5, chemicals: -4 });
ok(r.ok && Math.abs(G.ship.cargo.alloys - 499) < 1e-9 && G.ship.cargo.computers === 0.05 && G.ship.cargo.water === 4, 'only what was handed over leaves the hold');
ok(G.ship.credits === 1e6 - r.cost && r.cost === Math.round(bill.total - C.matPrice('alloys')), 'and only what it did not cover leaves the purse');
ok(Math.abs(G.ship.cargoCost.alloys.cr - 2000) < 1, 'what those tonnes cost goes with them: ' + JSON.stringify(G.ship.cargoCost));
var labour = C.settle(bill, { alloys: 1e9, computers: 1e9, robotics: 1e9, fusion: 1e9, chemicals: 1e9, textiles: 1e9, rare: 1e9, medical: 1e9 }, { alloys: 1e9, computers: 1e9, robotics: 1e9, fusion: 1e9, chemicals: 1e9, textiles: 1e9, rare: 1e9, medical: 1e9 });
ok(labour.credits >= bill.labour, 'labour is always credits');
ok(!Y.quote(G, p, { alloys: NaN, computers: Infinity }).pay.taken.alloys, 'a tonnage that is not a number hands over nothing');

/* the slip, a save, delivery, and flying her */
function round(g) { var data = JSON.parse(JSON.stringify(Save.snapshot(g))), g2 = career(0); return { data: data, load: function () { g2.fleet = []; g2.orders = []; Save.restore(g2, data, {}); return g2; } }; }
function forget(id) { delete Combat.HULLS[id]; }
var id = r.order.hullId, before = JSON.stringify(Combat.HULLS[id].cargoCap);
ok(C.isCustom(id) && Object.keys(Combat.HULLS).indexOf(id) < 0, 'her hull is real and on nobody else\'s floor');
var sv = round(G);
forget(id);
var L = sv.load();
ok(Combat.HULLS[id] && L.orders.length === 1 && L.orders[0].hullId === id && JSON.stringify(Combat.HULLS[id].cargoCap) === before, 'a ship on the slip comes back from a save');
ok(L.designsLost === 0, 'and nothing is said to be lost');
var said = Combat.deliverOrders(L, L.orders[0].due + 1);
ok(said.length === 1 && /Sparrow/.test(said[0]) && L.fleet.length === 1 && L.fleet[0].hullId === id, 'she is handed over: ' + said[0]);
L.t = L.fleet[0].berthTo - 86400;
var tc = Combat.takeCommand(L, L.fleet[0].id, 'keep');
ok(tc.ok && L.ship.hullId === id && L.ship.cargoCap === Combat.HULLS[id].cargoCap, 'and can be taken command of: ' + tc.why);
sv = round(L); forget(id); var L2 = sv.load();
ok(L2.ship.hullId === id && L2.ship.dryMass === Combat.HULLS[id].dryMass && L2.fleet[0].hullId === 'talon', 'the ship you are in comes back as she was');
ok(Object.keys(sv.data.designs).length === 1, 'a design is saved once');

/* a save nobody should trust */
[['no drawing at all', function (d) { delete d.designs; }],
 ['a drawing that is not text', function (d) { d.designs[id].plan = { toString: 1 }; }],
 ['nonsense', function (d) { d.designs[id].plan = '{"kind":"ship","pieces":[{}]}'; }],
 ['a drawing no yard would build', function (d) { var x = JSON.parse(d.designs[id].plan); x.pieces = x.pieces.slice(0, 1); d.designs[id].plan = JSON.stringify(x); }],
 ['a list where the drawings go', function (d) { d.designs = [1]; }],
 ['a hull id from nowhere', function (d) { d.ship.hullId = 'own-0000000000000000'; }]
].forEach(function (c) {
  var s3 = round(L); forget(id); c[1](s3.data);
  var g3 = null, err = null;
  try { g3 = s3.load(); } catch (e) { err = e; }
  ok(g3 && Combat.HULLS[g3.ship.hullId] && g3.ship.hullId === 'talon' && g3.designsLost === 1, c[0] + ': the career loads, in a stock hull, and says so' + (err ? ' - ' + err.stack : ''));
  ok(({}).polluted === undefined, c[0] + ': nothing else is touched');
  ok(C.register(p).ok, c[0] + ': and she can be built again');
});
var old = round(career(5)); delete old.data.designs; delete old.data.yardDraft;
var o2 = old.load();
ok(o2.ship.hullId === 'talon' && o2.designsLost === 0 && o2.yardDraft === null, 'a save from before all this loads as it did');

/* the designer over a career */
G = career(1e6);
var stood = G.walk = { x: 1, z: 2 };
ok(Y.open(G).ok && G.designer && G.designer.yard && G.walk === null && G.designer.mode === 'ship', 'the yard opens the designer');
D.openShip(G, 'talon');
ok(G.designer.bill && G.designer.unbuilt && G.designer.unbuilt.length === 0, 'which prices her and finds nothing wrong');
ok(Save.snapshot(G).designs, 'and the career can still be saved');
Y.leave(G);
ok(!G.designer && G.walk === stood && G.yardDraft, 'leaving puts you back where you stood, and keeps the drawing');
Y.open(G);
ok(G.designer.plan.pieces.length > 3 && !G.designer.page, 'which is there when you come back');
Y.leave(G);
G.yardDraft = 'rubbish';
ok(Y.open(G).ok && G.designer.page === 'open', 'and a kept drawing that cannot be read is just a new sheet');

console.log(pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
