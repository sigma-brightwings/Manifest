/* fleetdesk.test.js - running your fleet from aboard (2026-12-24).
 *
 *     node test/fleetdesk.test.js
 *
 * Astra: "there should be a room on board any ship from which fleet
 * management can be performed", and for the hulls with no space for one,
 * "Console on small ships". Pinned here:
 *  - every hull has a place for it, fitted out any way: a room, the science
 *    station's seat where there is one space for both, or a console in the
 *    cockpit's wall; and which hulls get which;
 *  - it costs her nothing, and you can walk to it from your seat;
 *  - E opens the desk, the arrows and Enter give an order, and the ship
 *    flies it exactly as if a yard's FLEET tab had sent her;
 *  - every refusal says why, and a ship at another star is left to the
 *    FTL radio;
 *  - a small ship's console works from the pilot's seat on F5, and a big
 *    ship's F5 tab gives no orders and says where to go;
 *  - the Trade order (2026-12-29): a row for each stake she could be given,
 *    with the run it starts on; why not, in one row; and STAND HER DOWN.
 */
'use strict';
var H = require('./headless-boot.js');
var G = H.G, V = global.V, C = global.Combat, R = global.Render, W = global.Walk, F = global.Fleet, FD = global.FleetDesk, CK = global.ConsoleKit, SD = global.ShipDeck;
var DL = require('../src/devlaunch.js') && global.DevLaunch;
var pass = 0, fail = 0;
function check(n, c, d) {
  if (c) { pass++; console.log('  ok   ' + n + (d !== undefined ? '   ' + d : '')); }
  else { fail++; console.log('  FAIL  ' + n + (d !== undefined ? '   ' + d : '')); }
}
function said(re) { return H.texts.some(function (t) { return re.test(t); }); }
function press(k) { H.key(k); H.keyup(k); }
/* The scanner beside it paints its map on a canvas of its own. */
global.document.createElement = function () {
  return { width: 1, height: 1, style: {}, addEventListener: function () {}, getContext: function () { return new Proxy({}, { get: function (o, k) {
    if (k === 'createImageData' || k === 'getImageData') return function (w, h) { return { data: new Uint8ClampedArray(4 * (w || 1) * (h || 1)), width: w, height: h }; };
    if (k === 'measureText') return function (t) { return { width: String(t).length * 6 }; };
    return function () { return { addColorStop: function () {} }; };
  }, set: function () { return true; } }); } };
};
H.start('kawartha');

console.log('--- where it is ---');
var SEATS = 3, got = {}, none = [], lost = [], cut = [], spill = [], sill = [], stair = [], tight = [];
Object.keys(C.HULLS).forEach(function (id) {
  for (var fit = 0; fit < 4; fit++) for (var look = 0; look < SEATS; look++) {
    var her = { hullId: id, dryMass: C.HULLS[id].dryMass, cockpitLook: look, turret: fit & 1 ? 'turret' : null, cargo: {}, crew: [], fwd: V.zero(), fit: fit & 2 ? { utility0: 'surveyscan' } : {} };
    var tag = id + (fit & 1 ? ' turret' : '') + (fit & 2 ? ' survey' : '') + ' look ' + look;
    var d = R.shipInterior(her), p = d.plan, f = p.fleet;
    if (!f || !f.console) { none.push(tag); continue; }
    (got[id] = got[id] || []).push(f.cockpit ? 'cockpit' : f.shared ? 'shared' : 'room');
    if (((p.fitted || {}).misfit || []).length > 0 && f.hw && p.fitted.misfit.indexOf('fleet') >= 0) lost.push(tag);
    if (f.shared !== undefined && !p.science) lost.push(tag + ' shares nothing');
    /* On foot: from the seat, or from that deck's lift. */
    var room = SD.roomById(p, f.room), dp = p.decks ? p.decks[room.deck] : p, it = f.console;
    var car = p.decks && room.deck !== 'bridge' ? dp.rooms.filter(function (q) { return q.kind === 'lift'; })[0] : null;
    var at = car ? [0, (car.z0 + car.z1) / 2] : [p.spawn.x, p.spawn.z];
    dp.doors.forEach(function (q) { q.open = 1; q.shut = false; });
    var N = 0.1, seen = {}, q = [[Math.round(at[0] / N), Math.round(at[1] / N)]], hit = false, n = 0;
    /* The Carrier's plot is off her launch deck, 80 m and more from her
     * lift across her hangar bays: her deck takes more of the search. */
    var budget = p.launch ? 4000000 : 300000;
    while (q.length && !hit && n++ < budget) {
      var c = q.pop(), key = c[0] + ',' + c[1];
      if (seen[key]) continue;
      seen[key] = 1;
      var x = c[0] * N, z = c[1] * N;
      if (!W.standable(dp, x, z)) continue;
      if (Math.hypot(x - it.x, z - it.z) < 1.1 && W.roomAt(dp, x, z) === room) {
        var near = W.facing({ plan: dp, x: x, z: z, yaw: Math.atan2(it.x - x, it.z - z), pitch: 0 });
        hit = near === it;
      }
      q.push([c[0] + 1, c[1]], [c[0] - 1, c[1]], [c[0], c[1] + 1], [c[0], c[1] - 1]);
    }
    if (!hit) cut.push(tag);
    if (f.cockpit) {
      if (!W.standable(dp, it.x, it.z)) tight.push(tag);
      if (Math.abs(SD.floorAt(p, it.x, it.z) - (p.raised ? p.raised.rise : 0)) > 1e-9) stair.push(tag);
      var g = d.geom, glass = g.sides && g.sides[f.side < 0 ? 0 : 1];
      if (glass) { var lo = Math.min.apply(null, glass.map(function (v) { return v[1]; })); if (g.floorY + SD.fleetWallTop(g) > lo) sill.push(tag); }
    }
    if (d.meshes.kit) {
      var bad = d.meshes.kit.v.filter(function (v) { return !v.every(isFinite) || !p.rooms.some(function (r) { return v[0] > r.x0 - 0.02 && v[0] < r.x1 + 0.02 && v[2] > r.z0 - 0.02 && v[2] < r.z1 + 0.02; }); });
      if (bad.length) spill.push(tag + ' ' + bad.length);
    }
  }
});
function all(k) { return Object.keys(got).filter(function (id) { return got[id].slice(0, 6).every(function (x) { return x === k; }); }); }
check('every hull has somewhere to run the fleet from, however she is fitted', !none.length, none.slice(0, 4).join(', ') || undefined);
check('the small ones and the Capital: a console in the cockpit',
      all('cockpit').sort().join() === 'bollard,capital,fighter,talon,wren', all('cockpit').join(', '));
/* The Sump and the Heavy Tug have the room, and give it up to a turret's
 * position: with both, either would lose her hold. */
var other = Object.keys(C.HULLS).filter(function (id) { return all('cockpit').indexOf(id) < 0; });
/* The Carrier's is her fleet plot, in her command section (2026-12-24,
 * shipdeck.js commandSection), so she is one of them. */
check('every other hull has the room', other.length === 18 && other.every(function (id) { return got[id].slice(0, 3).join() === 'room,room,room'; }), other.length + ' of ' + Object.keys(C.HULLS).length);
var gives = other.filter(function (id) { return got[id][3] !== 'room'; });
check('and keeps it with a turret fitted, but for two whose hold it would cost', gives.sort().join() === 'heavytug,sump' && gives.every(function (id) { return got[id][3] === 'cockpit'; }), gives.join(', '));
check('nothing of it stands outside her', !lost.length, lost.slice(0, 4).join(', ') || undefined);
check('you can walk to it, and it is what E finds there', !cut.length, cut.slice(0, 6).join(', ') || undefined);
check('at the console in the wall there is somewhere to stand, off the stair', !tight.length && !stair.length, tight.concat(stair).slice(0, 4).join(', ') || undefined);
check('and it is under the side glass', !sill.length, sill.slice(0, 4).join(', ') || undefined);
check('what they are made of stays inside the rooms', !spill.length, spill.slice(0, 4).join(', ') || undefined);
/* It costs her nothing: against a plan made with nobody asking for one. */
var keep = SD.FLEET_COCKPIT, worse = [];
Object.keys(C.HULLS).forEach(function (id) {
  [null, 'turret'].forEach(function (tur) {
    var a = R.shipInterior({ hullId: id, dryMass: C.HULLS[id].dryMass, turret: tur, cargo: {}, crew: [], fwd: V.zero(), fit: {}, bornId: 'a' }).plan;
    SD.FLEET_COCKPIT = null;
    var b = R.shipInterior({ hullId: id, dryMass: C.HULLS[id].dryMass, turret: tur, cargo: { grain: 3 }, crew: [], fwd: V.zero(), fit: {}, bornId: 'a' }).plan;
    SD.FLEET_COCKPIT = keep;
    b.rooms.forEach(function (r) {
      var s = SD.roomById(a, r.id);
      if (r.kind !== 'passage' && (!s || (s.x1 - s.x0) * (s.z1 - s.z0) < (r.x1 - r.x0) * (r.z1 - r.z0) - 0.05)) worse.push(id + ' ' + r.id);
    });
    /* Her command section's plot is part of her decks, asked for or not. */
    if (b.fleet && !b.fleet.own) worse.push(id + ' was not planned without');
  });
});
check('and it takes no other room, nor any of one', !worse.length, worse.slice(0, 5).join(', ') || undefined);
check('its desk and its console are drawn from the console kit', !!CK.fleet && !!CK.fleetWall);

/* ---- a fleet ----------------------------------------------------------------- */
function board(hull, items) {
  DL.apply(G, DL.normalize({ seed: 'kawartha', where: { kind: 'orbit', radii: 1.7, pose: 'seat' }, ship: { hull: hull },
    fit: { standard: true, stock: true, items: items || [], force: true }, crew: { mode: 'none' } }), global.GameDev, { fresh: true });
  G.title = null; G.menu = null; G.tutorial = null; G.panel = 0; G.ship.crew = []; G.sys.missiles = []; G.fleet = []; G.fleetUI = null;
  H.frame();
  G.walk = null; G.station = null; G.viewMode = 'cockpit';
}
function pilot(name) { return { id: 'p-' + name, name: name, role: 'pilot', rating: 3, wage: 60 }; }
function owned(hullId, name, port, o) {
  var s = { hullId: hullId, cargo: {}, fit: {}, crew: [] };
  C.initShip(s);
  var rec = F.record(s, port.id, name);
  rec.id = 'fd-' + name; rec.portName = port.name; rec.star = G.here.id; rec.starName = G.here.name;
  rec.thrusterFuel = C.HULLS[hullId].thrusterCap || 10;
  rec.berthTo = rec.wagesTo = G.t; rec.crew = [pilot(name + '\'s pilot')];
  for (var k in (o || {})) rec[k] = o[k];
  return F.add(G, rec);
}
function goTo() {
  H.key(';'); H.frame();
  var w = G.walk, S = w.plan.ship || w.plan, f = S.fleet, r = SD.roomById(S, f.room);
  w.plan = S.decks ? S.decks[r.deck] : S;
  var it = f.console;
  if (it.yaw !== undefined) { w.x = it.x; w.z = it.z + 0.9; w.yaw = it.yaw; }
  else { w.x = it.x; w.z = it.z - 0.35; w.yaw = 0; }
  w.pitch = 0; H.frame();
  return it;
}

console.log('--- at the desk ---');
board('longhaul');
var it = goTo();
check('a Longhaul\'s fleet room: that is what is in front of you', G.walk.near === it && it.label === 'Fleet desk', G.walk.near && G.walk.near.label);
press('e'); H.frame();
check('with no other ship it says how to get one', G.station && G.station.kind === 'fleet' && said(/^FLEET  ·  /) && said(/^You own no other ship\.$/) && said(/KEEP HER/));
press('Enter'); press('ArrowDown'); H.frame();
check('and its keys do nothing worse', !!G.station);
var ports = G.sys.ports, A = ports[0], B = ports[1];
var one = owned('trader', 'Marigold', A), two = owned('talon', 'Sparrow', B), idle = owned('mule', 'Dobbin', A, { crew: [] });
var gone = owned('talon', 'Farflung', A, { star: 'elsewhere', starName: 'Elsewhere' });
H.frame();
check('your ships are listed, the first one picked', G.fleetUI.ship === one.id && said(/^MARIGOLD /) && said(/^SPARROW /) && said(/^ORDERS  ·  MARIGOLD$/) && said(/^SEND HER TO$/));
press('ArrowRight'); H.frame();
var list = FD.current(G, G.t), first = list.filter(function (o) { return o.ok; })[0], dest = first.id.split(':')[1];
var q = F.quote(G, one, G.sys, dest), t0 = G.t, fuel = one.thrusterFuel;
check('each port has its time and what it burns', first.detail === F.fmtEta(q.cruise) + ', ' + q.fuel.toFixed(1) + ' t of reaction mass', first.label + ': ' + first.detail);
press('Enter'); H.texts.length = 0; H.frame();
check('Enter sends her, as the yard\'s own order would', one.order && one.order.to === dest && Math.abs(one.order.cruise - q.cruise) < 1 && Math.abs(fuel - one.thrusterFuel - q.fuel) < 1e-6);
check('she answers, and you see it', G.fleetUI.note.ok && /Marigold's pilot: "Making for /.test(G.fleetUI.note.text) && said(/Making for /), G.fleetUI.note.text);
check('and there is a ship out there flying it', G.sys.traffic.some(function (r) { return r.kind === 'fleet' && r.fleetId === one.id; }));
var o1 = FD.orders(G, one, G.t);
check('under way she takes no other, and says when she will', o1.length === 1 && !o1[0].ok && /under way for .*alongside in/.test(o1[0].detail), o1[0].detail);
press('ArrowDown'); H.frame();
check('the arrows move down the ships', G.fleetUI.ship === two.id && G.fleetUI.col === 'ships');
var no = FD.orders(G, idle, G.t);
check('nobody aboard: refused in the fleet\'s own words', !no.some(function (o) { return o.ok; }) && /nobody aboard can helm her/.test(no[0].detail), no[0].detail);
var far = FD.orders(G, gone, G.t);
check('another star: that is the FTL radio\'s, and it says so', far.length === 1 && !far[0].ok && /Elsewhere/.test(far[0].detail) && /FTL radio/.test(far[0].detail), far[0].detail);
FD.pick(G, gone.id); G.fleetUI.col = 'orders'; press('Enter');
check('and Enter on that sends nothing', !gone.order && !G.fleetUI.note.ok);
/* Work, and calling her home from it. */
var worker = owned('mule', 'Bucket', A, { fit: { utility0: 'skimmer' } });
var wo = FD.orders(G, worker, G.t).filter(function (o) { return /^work:.*:sell$/.test(o.id); })[0];
check('one fitted for it can be put to work', !!wo && /cr a day/.test(wo.detail), wo && wo.label + ': ' + wo.detail);
var rw = wo ? wo.go(G.t) : {};
check('and goes', rw.ok && !!worker.work, rw.text);
var rc = FD.orders(G, worker, G.t);
check('then the one order is to recall her', rc.length === 1 && rc[0].id === 'recall' && rc[0].go(G.t).ok && worker.work.stopAfter !== undefined);
check('once', !FD.orders(G, worker, G.t)[0].ok && /standing down/.test(FD.orders(G, worker, G.t)[0].detail));
two.trade = { firm: 'x' };
check('a ship on a trading house\'s book is theirs to direct', /their orders/.test(FD.orders(G, two, G.t)[0].detail)); delete two.trade;
G.hyper = { dummy: 1 };
check('nothing gets out of slipspace', /slipspace/.test(FD.reach(G, two))); G.hyper = null;
H.frame();
press('w'); var x0 = G.walk.x, z0 = G.walk.z; H.frame();
check('W is the list there, not a step', G.walk.x === x0 && G.walk.z === z0);
press('Escape'); H.frame();
check('Esc stands you up, and no menu opens', !G.station && !G.menu && !!G.walk);
check('nothing of it is saved', JSON.stringify(global.Save.serialise ? global.Save.serialise(G) : {}).indexOf('fleetUI') < 0);

console.log('--- one space for two ---');
board('samaritan', ['surveyscan']);
goTo();
var P = G.walk.plan.ship || G.walk.plan, has = P.fleet;
if (!has.shared) { G.ship.turret = null; Object.keys(G.ship.fit).forEach(function (k) { if (/turret/.test(k)) delete G.ship.fit[k]; }); G.walk = null; goTo(); has = (G.walk.plan.ship || G.walk.plan).fleet; }
check('a Samaritan with a scanner and no turret has them on one seat', has.shared === true && has.console.label === 'Science and fleet station', has.console.label);
press('e'); H.frame();
check('it opens as the science station', G.station && G.station.kind === 'science' && said(/Tab the fleet/));
press('Tab'); H.frame();
check('and Tab is the fleet', G.station.kind === 'fleet' && said(/^FLEET  ·  /) && said(/Tab survey/));
press('e'); H.frame();
check('E stands you up from there', !G.station);

console.log('--- small ships ---');
board('talon');
var s1 = owned('trader', 'Marigold', G.sys.ports[0]), s2 = owned('talon', 'Sparrow', G.sys.ports[1]);
it = goTo();
check('the console in a Talon\'s wall is what E finds', G.walk.near === it && it.label === 'Fleet console', G.walk.near && G.walk.near.label);
press('e'); H.frame();
check('and opens the same desk', G.station && G.station.kind === 'fleet' && said(/^ORDERS  ·  MARIGOLD$/));
press('e'); H.frame();
G.walk = null; H.frame();
H.key('F5'); G.shipTab = 'fleet'; H.texts.length = 0; H.frame();
check('in the seat it is at your hand: F5 FLEET is the desk', global.Screens.fleetAtHand() && said(/^ORDERS  ·  MARIGOLD$/) && said(/YOU ARE FLYING HER/));
press('ArrowRight'); press('Enter'); H.frame();
check('and gives the order from there', !!s1.order, G.fleetUI.note && G.fleetUI.note.text);
H.key('Tab'); check('Tab still moves on, to SURVEY', G.shipTab === 'survey', G.shipTab);
board('longhaul');
var s3 = owned('trader', 'Marigold', G.sys.ports[0]);
H.key('F5'); G.shipTab = 'fleet'; H.texts.length = 0; H.frame();
check('a big ship\'s tab gives none, and says where to go', !global.Screens.fleetAtHand() && said(/To give orders, go to the fleet room/) && said(/^MARIGOLD /));
press('ArrowRight'); press('Enter'); H.frame();
check('and its keys send nobody', !s3.order);

/* No text over text (textoverlap.test.js's rule), with a long fleet, long
 * names and a refusal two lines deep, at the sizes that test uses. */
/* A ship that came when you called her (fleet.js, "come to me") holds
 * station beside you under that order, and is not under way. */
console.log('--- one you called to you ---');
board('longhaul');
var called = owned('mule', 'Dobbin', G.sys.ports[0], { fit: { utility0: 'skimmer' } });
var came = F.come(G, called, G.sys, F.meetHere(G), G.t);
FD.pick(G, called.id);
var rows = FD.current(G, G.t);
check('on her way she takes nothing, and says when she is there', came.ok && !rows[0].ok && /under way for your position .*, there in /.test(rows[0].detail), rows[0].detail || came.why);
G.t = came.arriveAt + 5; F.tick(G, G.sys, G.t);
rows = FD.current(G, G.t);
check('on station she can be sent to any port, the one she left as well', F.onStation(called) && rows[0].ok && rows.some(function (o) { return o.id === 'send:' + G.sys.ports[0].id && o.ok; }), rows[0].label + ': ' + rows[0].detail);
check('and work is refused with what to do about it', rows.some(function (o) { return o.head === 'PUT HER TO WORK' && !o.ok && /Send her to one first/.test(o.detail); }));
FD.give(G, 0, G.t);
check('and she goes', !F.onStation(called) && !!called.order && called.order.kind !== 'come', G.fleetUI.note.text);

/* THE TRADE ORDER AT THE DESK (2026-12-29, fleettrade.js). A ship with a
 * Market survey array is offered a row for each stake she could be given,
 * with the run she would start on and what it returns; one without is told
 * why in one row; one that is trading has a single order, to stand her
 * down. This section opens its own console and ends by standing its ship
 * down, so the purse and the fleet are as the next section expects. The
 * steps are read from FleetTrade.TUNE and never written here as numbers:
 * the least stake is still for the owner to rule on. */
console.log('--- TRADE at the desk ---');
var FT = global.FleetTrade;
board('longhaul'); G.ship.credits = 60000;
var here = G.sys.ports.filter(function (p) { return p.market; })[0];
var tr = owned('talon', 'Tradewind of the Outer Reach', here, { fit: { utility1: 'tradescan' } });
var bare = owned('talon', 'Bare', here);
var rows = FD.orders(G, tr, G.t), trade = rows.filter(function (o) { return /^trade:/.test(o.id); });
check('a TRADE heading with a row a stake step', trade.length >= 1 && trade.length <= 5 && trade[0].head === 'TRADE' && trade[0].id === 'trade:' + FT.TUNE.leastStake);
check('no step above your purse', trade.every(function (o) { return +o.id.slice(6) <= 60000; }));
check('no step twice, none below the least stake, and the steps are the function\'s', new Set(trade.map(function (o) { return o.id; })).size === trade.length && trade.every(function (o) { return +o.id.slice(6) >= FT.TUNE.leastStake; }) &&
  trade.map(function (o) { return +o.id.slice(6); }).join() === FT.stakeSteps(G, tr, G.t).join());
check('each is labelled with its sum, and only the first carries the heading', trade.every(function (o, k) { return o.label === 'TRADE ON ' + (+o.id.slice(6)).toLocaleString('en-US') + ' cr' && (k === 0 || !o.head); }));
check('the group comes after SEND HER TO and before PUT HER TO WORK', (function () {
  var ids = rows.map(function (o) { return o.id; }), at = ids.indexOf(trade[0].id), heads = rows.filter(function (o) { return o.head; }).map(function (o) { return o.head; });
  return /^(send:|nosend)/.test(ids[at - 1]) && heads.indexOf('SEND HER TO') < heads.indexOf('TRADE') && (heads.indexOf('PUT HER TO WORK') < 0 || heads.indexOf('TRADE') < heads.indexOf('PUT HER TO WORK'));
})(), rows.filter(function (o) { return o.head; }).map(function (o) { return o.head; }).join(' > '));
var keepLeast = FT.TUNE.leastStake, big = G.ship.credits; G.ship.credits = 1e7;
[1000, 10000, 20000].forEach(function (least) {
  FT.TUNE.leastStake = least; var st = FT.stakeSteps(G, tr, G.t);
  check('least stake ' + least + ': first, rising, no step twice, at most five', st[0] === least && st.length <= 5 && st.every(function (s, i) { return i === 0 || s > st[i - 1]; }), st.join());
});
/* Decision 13 of the stage 1 plan, with what she could use held out of it
 * (mostUseful is hers to answer and is replaced for these four lines). */
var most0 = FT.mostUseful;
try {
  FT.TUNE.leastStake = 5000;
  FT.mostUseful = function () { return 1e9; };
  check('room for all six: the least stake and the four largest', FT.stakeSteps(G, tr, G.t).join() === '5000,20000,50000,100000,200000', FT.stakeSteps(G, tr, G.t).join());
  G.ship.credits = 60000;
  check('the ones above your purse are dropped', FT.stakeSteps(G, tr, G.t).join() === '5000,10000,20000,50000', FT.stakeSteps(G, tr, G.t).join());
  G.ship.credits = 1e7; FT.mostUseful = function () { return 12000; };
  check('and the ones above what she could use, rounded up to the next step', FT.stakeSteps(G, tr, G.t).join() === '5000,10000,20000', FT.stakeSteps(G, tr, G.t).join());
  FT.mostUseful = function () { return 20000; };
  check('a step she could use exactly is kept and the next is not', FT.stakeSteps(G, tr, G.t).join() === '5000,10000,20000', FT.stakeSteps(G, tr, G.t).join());
} finally { FT.mostUseful = most0; }
FT.TUNE.leastStake = keepLeast; G.ship.credits = keepLeast - 1;
check('a purse below the least stake still shows the one step', FT.stakeSteps(G, tr, G.t).join() === String(keepLeast));
check('and its row says both figures and cannot be given', (function () {
  var o = FD.orders(G, tr, G.t).filter(function (x) { return /^trade:/.test(x.id); });
  return o.length === 1 && o[0].ok === false && o[0].detail === 'you have ' + (keepLeast - 1).toLocaleString('en-US') + ' cr, and the stake is ' + keepLeast.toLocaleString('en-US') + ' cr';
})());
/* The desk keeps a ship's orders for a second (FD.current). What decides
 * her TRADE rows is in the key it keeps them under, so a purse that has
 * just changed and an array just fitted are not a second late. */
G.ship.credits = 60000; FD.pick(G, tr.id);
var kept = FD.current(G, G.t).filter(function (o) { return /^trade:/.test(o.id); }).length;
G.ship.credits = keepLeast - 1;
var now1 = FD.current(G, G.t).filter(function (o) { return /^trade:/.test(o.id); });
check('the kept list is made again when your purse changes', kept > 1 && now1.length === 1 && now1[0].ok === false, kept + ' then ' + now1.length);
FD.pick(G, bare.id);
var kept2 = FD.current(G, G.t).some(function (o) { return o.id === 'notrade'; });
bare.fit.utility1 = 'tradescan';
check('and when she is fitted with the array', kept2 && !FD.current(G, G.t).some(function (o) { return o.id === 'notrade'; }));
delete bare.fit.utility1; FD.pick(G, tr.id);
G.ship.credits = big;
check('the detail is the run she would start with', trade[0].ok && /% of the stake a day$/.test(trade[0].detail), trade[0].detail);
check('and it is the same run the order then starts', (function () { var pv = FT.preview(G, tr, FT.TUNE.leastStake, G.t); return pv.text === trade[0].detail; })());
var nb = FD.orders(G, bare, G.t).filter(function (o) { return o.head === 'TRADE'; })[0];
check('no array: one row that says why', nb.id === 'notrade' && nb.ok === false && nb.detail === 'she has no market survey array fitted');
check('and it is the only TRADE row she has', FD.orders(G, bare, G.t).filter(function (o) { return /^(trade:|notrade)/.test(o.id); }).length === 1 && nb.label === 'NOT YET');
/* A reason is not an order: it stands last, under the wing order and the
 * formations, so it pushes nothing she can be told off the desk. */
check('and it is the last row of her list, after the wing order', (function () { var l = FD.orders(G, bare, G.t), ids = l.map(function (o) { return o.id; }); return l[l.length - 1].id === 'notrade' && ids.indexOf('wing:follow') >= 0 && ids.indexOf('wing:follow') < ids.length - 1; })());
/* The purse changes between the preview and Enter (Review Focus 4). */
var stale = trade[trade.length - 1], want = +stale.id.slice(6); G.ship.credits = want - 1;
var ans = stale.go(G.t);
check('pressed with less than it names: refused with both figures, nothing taken', !ans.ok && ans.why === 'you have ' + (want - 1).toLocaleString('en-US') + ' cr, and the stake is ' + want.toLocaleString('en-US') + ' cr' && G.ship.credits === want - 1 && !tr.merchant);
/* A row built while a run paid, pressed when none does: she is not sent
 * out to wait her stake away on the strength of a line a second old. */
G.ship.credits = 60000;
var floor0 = FT.TUNE.floorMin; FT.TUNE.floorMin = 1e9;
var dry = trade[0].go(G.t), dryRow = FD.orders(G, tr, G.t).filter(function (o) { return /^trade:/.test(o.id); })[0];
FT.TUNE.floorMin = floor0;
check('pressed when nothing pays any more: refused in words, nothing taken', !dry.ok && /^nothing in this system pays from /.test(dry.why) && G.ship.credits === 60000 && !tr.merchant, dry.why);
check('and a row built then is greyed with that reason', dryRow.ok === false && dryRow.detail === dry.why);
goTo(); press('e'); H.frame(); FD.pick(G, tr.id); press('ArrowRight');
var i = FD.current(G, G.t).map(function (o) { return o.id; }).indexOf('trade:' + FT.TUNE.leastStake);
G.fleetUI.sel = i; press('Enter');
check('Enter gives it, in her pilot\'s voice', !!tr.merchant && G.ship.credits === 60000 - FT.TUNE.leastStake && /: "Trading on [\d,]+ cr\. First run: /.test(G.fleetUI.note.text), G.fleetUI.note.text);
check('and the answer is the run, whole, without the percentage', G.fleetUI.note.text === 'Tradewind of the Outer Reach\'s pilot: "Trading on ' + FT.TUNE.leastStake.toLocaleString('en-US') + ' cr. First run: ' + trade[0].detail.split('  \u00b7  ')[0] + '."', G.fleetUI.note.text);
var after = FD.orders(G, tr, G.t);
check('a trading ship shows STAND HER DOWN and nothing else', after.length === 1 && after[0].id === 'standdown' && after[0].label === 'STAND HER DOWN' && after[0].head === 'TRADE');
check('at her clamp it says the order ends where she lies', after[0].ok === true && after[0].detail === 'she ends the order where she lies and the stake comes back');
FD.pick(G, tr.id);
var keptIdle = FD.current(G, G.t)[0].detail;
global.TradingFirm.book(G, G.t);
check('the kept list is made again when she casts off', keptIdle === after[0].detail && FD.current(G, G.t)[0].detail !== keptIdle);
var onLeg = FD.orders(G, tr, G.t)[0];
check('on a leg it says where she will berth', tr.merchant.phase === 'leg' && onLeg.detail === 'she finishes the run she is on, sells, and berths at ' + tr.merchant.leg.toName, onLeg.detail);
var r2 = onLeg.go(G.t);
check('on a leg she answers with when', r2.ok && /Standing down after this run\. Alongside in /.test(r2.text));
check('and the kept list knows at once', FD.current(G, G.t)[0].ok === false && /^She is standing down/.test(FD.current(G, G.t)[0].detail));
check('and then the row says so and cannot be pressed twice', /^She is standing down after this run, alongside in /.test(FD.orders(G, tr, G.t)[0].detail) && FD.orders(G, tr, G.t)[0].ok === false);
check('the house hull\'s line is as it was', (function () { var two = owned('talon', 'Lent', here); two.trade = { firm: 'x' }; var was = /their orders/.test(FD.orders(G, two, G.t)[0].detail); delete two.trade; return was; })());
var hold = owned('talon', 'Out', here, { fit: { utility1: 'tradescan' } }); hold.orbit = { body: G.sys.bodies[0].id, name: 'a world' };
check('a ship off a berth gets the reason, not silence', FD.orders(G, hold, G.t).some(function (o) { return o.id === 'notrade' && /in orbit about|lying off/.test(o.detail); }));
global.TradingFirm.book(G, tr.merchant.leg.arrive);
check('she sells, stands down, and what she held is home: nobody is left trading for the next section', !tr.merchant && G.ship.credits > 60000 - FT.TUNE.leastStake && !FT.any(G));
/* Stood down at her clamp: the order ends at once and the stake is back. */
var purse1 = G.ship.credits, gave = FD.orders(G, tr, G.t).filter(function (o) { return o.id === 'trade:' + FT.TUNE.leastStake; })[0].go(G.t);
var down = FD.orders(G, tr, G.t)[0].go(G.t);
check('stood down where she lies: she says the stake is back, and it is', gave.ok && down.ok && down.text === 'Tradewind of the Outer Reach\'s pilot: "Standing down. The stake is back with you."' && !tr.merchant && G.ship.credits === purse1, down.text);

console.log('--- its page ---');
board('longhaul');
for (var fi = 0; fi < 14; fi++) {
  var fr = owned(fi % 2 ? 'mule' : 'trader', 'The Long Way Home by Halden Yard ' + fi, G.sys.ports[fi % G.sys.ports.length], fi === 3 ? { crew: [] } : fi === 5 ? { star: 'x', starName: 'Somewhere a Long Way Off' } : {});
  if (fi === 7) F.order(G, fr, G.sys, G.sys.ports[0].id, G.t);
}
var cx = global.document.getElementById('canvas').getContext('2d'), printed = [], pieces = 0;
H.boxes = true;
[[1600, 900], [1280, 720], [1100, 640]].forEach(function (dim) {
  [0, 3, 5, 7, 13].forEach(function (at) {
    ['ships', 'orders'].forEach(function (col) {
      FD.pick(G, G.fleet[at].id); FD.ui(G).col = col;
      FD.ui(G).note = { ok: false, text: 'needs 14.2 t of reaction mass, she has 0.3 t, and there is nobody at the yard who would sell her any more of it today' };
      H.textBoxes = []; H.zone = 'screen';
      global.Screens.drawFleetScreen(cx, dim[0], dim[1] - 40, 'Longhaul Freighter', null);
      H.zone = null;
      var bs = H.textBoxes.filter(function (b) { return b.zone === 'screen'; });
      pieces += bs.length;
      for (var i = 0; i < bs.length; i++) for (var j = i + 1; j < bs.length; j++) {
        var a = bs[i], b = bs[j];
        if (Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) > 2 && Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0) > 0.25 * Math.min(a.px, b.px)) {
          printed.push(dim[0] + ' ' + col + ' ' + at + ': "' + a.s.slice(0, 30) + '" over "' + b.s.slice(0, 30) + '"');
        }
      }
    });
  });
});
H.boxes = false;
check('no text on it is printed over other text', pieces > 500 && !printed.length, pieces + ' pieces' + (printed.length ? ', ' + printed.length + ': ' + printed.slice(0, 3).join('; ') : ''));

/* On every hull and every way she can be laid out there is somewhere to
 * stand from which E is the desk. The smallest room, on a Crawler with no
 * turret, first left a strip 5 cm wide between the doorway and the chair. */
var cramped = [], laid = 0;
Object.keys(global.Combat.HULLS).forEach(function (id) {
  [0, 1, 2, 3].forEach(function (b) {
    ['A', 'B'].forEach(function (bv) {
      var p = global.Render.shipInterior({ hullId: id, dryMass: C.HULLS[id].dryMass, blockVariant: bv, turret: b & 1 ? 'turret' : null, cargo: {}, crew: [],
                                           fwd: global.V.zero(), fit: b & 2 ? { utility0: 'surveyscan' } : {} }).plan;
      laid++;
      var at = p.fleet && p.fleet.console;
      if (!at) { cramped.push(id + b + bv + ': none'); return; }
      var q = p.decks ? p.decks[at.deck] : p, n = 0;
      q.doors.forEach(function (d) { if (d.slide) { d.open = 1; d.shut = false; } });
      for (var dx = -1.2; dx <= 1.2; dx += 0.08) for (var dz = -1; dz <= 1.2; dz += 0.08) {
        var x = at.x + dx, z = at.z + dz;
        if (!global.Walk.standable(q, x, z)) continue;
        var near = global.Walk.facing({ plan: q, x: x, z: z, yaw: Math.atan2(-dx, -dz) });
        if (near && near.label === at.label) n++;
      }
      q.doors.forEach(function (d) { if (d.slide) { d.open = 0; d.shut = true; } });
      if (n < 5) cramped.push(id + b + bv + ': ' + n);
    });
  });
});
check('on all ' + laid + ' layouts there is room to stand at it', laid > 180 && !cramped.length, cramped.join(', '));

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
