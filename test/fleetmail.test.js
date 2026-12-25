/* fleetmail.test.js — orders to your own ships by FTL mail, "come to me",
 * and the better radios (2026-12-24).
 *
 * What has to be true:
 *  - an order by letter moves nothing until it REACHES her, is carried out at
 *    that instant whatever the frame rate, and is answered after it;
 *  - "come to me" ends where you were when you sent it, across the stars too,
 *    on her own fuel, and is refused in words when her tank will not do it;
 *  - on station she is beside you for as long as you coast, she keeps no
 *    berth, and she can be ordered on;
 *  - an order that finds nobody comes back and says so;
 *  - a fitted radio shortens the wait and is refused by a hull too small;
 *  - all of it survives a save, and a save from before it loads.
 */
'use strict';
var K = require('./radiokit.js');
var Radio = K.Radio, Fleet = K.Fleet, Sim = K.Sim, Combat = K.Combat, Galaxy = K.Galaxy;
var V = global.V, Kep = global.Kepler;
var check = K.check, section = K.section;
var SEED = 'kawartha';

function ready(rec) { rec.fuel = 37; rec.thrusterFuel = 16; return rec; }
/* Two stars, a ship of yours at the first, you in flight at the second. */
function apart(nPort) {
  Radio._reset();
  var stars = K.busyStars(SEED, 2), G = K.makeG(SEED, stars[0]);
  var rec = ready(K.parkedShip(G, 'Ninepin', nPort || 0));
  K.go(G, stars[1]);
  putInOrbit(G);
  return { G: G, rec: rec, stars: stars, home: K.systemFor(SEED, stars[0]) };
}
function putInOrbit(G) {
  var planet = G.sys.bodies.filter(function (b) { return b.kind === 'planet'; })[0];
  var o = Sim.circularOrbit(planet, G.sys, G.t, planet.radius * 1.5, 0.3, 0.7);
  G.ship.pos = o.pos; G.ship.vel = o.vel; G.ship.docked = null; G.ship.landed = false;
  return planet;
}
function order(intent, place) { return { intent: intent, slots: { place: place || null }, readAs: intent }; }
function run(G, t) { G.t = t; var l = Fleet.tick(G, G.sys, G.t); Radio.update(G, G.sys, G.t, { now: 0 }); return l; }
function replies(G) { return (G.mail || []).filter(function (m) { return m.kind === 'reply'; }); }
function other(sys, rec) { return sys.ports.filter(function (p) { return p.market && p.id !== rec.port; })[0]; }
/* Where the scope has her, and where a coasting you would be. */
function seen(G, rec, t) {
  Fleet.syncRoutes(G, G.sys);
  var r = G.sys.traffic.filter(function (x) { return x.fleetId === rec.id; });
  return r.length === 1 ? Sim.trafficState(r[0], G.sys, t) : null;
}
function coast(G, meet, t) {
  var h = G.sys.byId[meet.host];
  return V.add(Sim.bodyState(h, G.sys, t).pos, Kep.state(meet.el, h.mu, t).pos);
}

section('--- an order by letter, carried out when it reaches her ---');
(function () {
  var a = apart(), G = a.G, rec = a.rec, dest = other(a.home, rec), t0 = G.t;
  var target = Radio.lookupReg(G, rec.reg), line = 'make for ' + dest.name;
  var rd = Radio.read(line, Radio.letterContext(G, rec));
  check('it is read as an order, and a weighty one', rd.intent === 'order.goto' && rd.weighty, rd.intent);
  var before = JSON.stringify(rec), r = Radio.sendMessage(G, target, line, rd, t0);
  check('sent, with when she has it and when her answer is back', r.ok && r.at > t0 && r.due > r.at, JSON.stringify([r.at - t0, r.due - t0]));
  run(G, r.at - 0.01);
  check('until it reaches her nothing about her has changed', JSON.stringify(rec) === before);
  run(G, r.at + 0.01);
  check('then she is under way, from the instant it arrived', rec.order && rec.order.to === dest.id && rec.order.t0 === r.at);
  check('and you have not heard yet', replies(G).length === 0);
  run(G, r.due + 1);
  var L = replies(G)[0];
  check('her answer lands after that, and says she is going', L && /Making for/.test(L.body.join(' ')) && /Ada Vance/.test(L.from), L && L.body.join(' | '));
  check('it says when your order reached her', L && /reached her/.test(L.body[1]), L && L.body[1]);
  check('and you can call her back from it', L.replyTo && L.replyTo.id === rec.id);

  /* One long frame gives the same history as many short ones. */
  function career(step) {
    var b = apart(), g = b.G, d1 = other(b.home, b.rec);
    var d2 = b.home.ports.filter(function (p) { return p.market && p.id !== b.rec.port && p.id !== d1.id; })[0] || { id: b.rec.port, name: b.rec.portName };
    var first = Radio.mailOrder(g, b.rec.id, order('order.goto', d1), 'one', g.t);
    var eta = Fleet.planLeg(b.rec, b.home, d1.id).cruise;
    /* The second is on the wire when the first leg ends. */
    var second = Radio.mailOrder(g, b.rec.id, order('order.goto', d2), 'two', g.t);
    g.ftl.orders[1].at = first.at + eta + 600; g.ftl.orders[1].due = first.at + eta + 1200;
    var end = first.at + eta + 3600;
    for (var t = g.t + step; t < end; t += step) run(g, t);
    run(g, end);
    return JSON.stringify([b.rec.order && b.rec.order.to, b.rec.order && b.rec.order.t0, b.rec.thrusterFuel, replies(g).map(function (m) { return m.body.join('|'); }).sort()]);
  }
  var one = career(1e9), many = career(5000);
  check('two orders and the arrival between them, in one frame or in many', one === many && /Making for/.test(one), one + '\n' + many);
})();

section('--- an order that finds nobody ---');
(function () {
  var a = apart(), G = a.G, rec = a.rec, dest = other(a.home, rec);
  var r = Radio.mailOrder(G, rec.id, order('order.goto', dest), 'go', G.t);
  Fleet.remove(G, rec.id);
  run(G, r.due + 1);
  check('sold while it was on the wire: it comes back and says so', /Undelivered/.test(replies(G)[0].subject) && /not on your book/.test(replies(G)[0].body.join(' ')), replies(G)[0].body.join(' | '));
  a = apart(); G = a.G; rec = a.rec;
  r = Radio.mailOrder(G, rec.id, order('order.hold'), 'hold', G.t);
  G.ship.reg = rec.reg; Fleet.remove(G, rec.id); run(G, r.due + 1);
  check('you took her yourself: it says that', /You have her yourself/.test(replies(G)[0].body.join(' ')));
  a = apart(); G = a.G; rec = a.rec;
  r = Radio.mailOrder(G, rec.id, order('order.goto', other(a.home, rec)), 'go', G.t);
  rec.crew = []; run(G, r.due + 1);
  check('nobody aboard: undelivered, and nothing moved', /nobody aboard/.test(replies(G)[0].body.join(' ')) && !rec.order);
  G.hyper = {};
  check('nothing is sent from slipspace', /slipspace/.test(Radio.mailOrder(G, rec.id, order('order.hold'), 'x', G.t).why));
  check('a question is not an order', Radio.mailOrder({ fleet: [rec] }, rec, { intent: 'news' }, 'x', 0).ok === false);
})();

section('--- come to me, from another star ---');
(function () {
  var a = apart(), G = a.G, rec = a.rec, d = Galaxy.distance3(a.stars[0], a.stars[1]);
  var fuel0 = rec.fuel, meet = Fleet.meetHere(G);
  check('where you are is an orbit about the world below you', meet.ok && meet.host && meet.el.a > G.sys.byId[meet.host].radius, JSON.stringify(meet));
  var r = Radio.mailOrder(G, rec.id, order('order.come'), 'I am under attack, come to me', G.t);
  run(G, r.at + 0.01);
  var sh = Fleet.corridorShip(ready(JSON.parse(JSON.stringify(rec)))), want = Galaxy.jumpFuel(sh, d);
  check('she jumps on her own fuel, the tonnes your own jump would cost', rec.order && rec.order.jump && Math.abs(fuel0 - rec.fuel - want) < 1e-6, (fuel0 - rec.fuel) + ' vs ' + want);
  check('and takes the time your own jump would, and the hour to get clear', Math.abs(rec.order.cruise - Fleet.JUMP_CLEAR_S - Galaxy.jumpSeconds(d, sh)) < 1e-6);
  run(G, r.due + 1);
  var said = replies(G)[0].body.join(' ');
  check('her answer says how far, where to and when she is there', /Coming to you, \d+\.\d ly to /.test(said) && /On station off .* in \d/.test(said) && /t of hydrogen left/.test(said), said);
  check('in the corridor she is on nobody\'s scope', seen(G, rec, G.t) === null);
  var arrive = rec.order.t0 + rec.order.cruise;
  run(G, arrive - 1);
  check('a second early she is not there', rec.star === a.stars[0].id && !Fleet.onStation(rec));
  var lines = run(G, arrive + 1);
  check('on the clock she is at your star, and it is said', rec.star === a.stars[1].id && Fleet.onStation(rec) && lines.some(function (l) { return /on station/.test(l); }), lines.join(' | '));
  var gap0 = V.dist(seen(G, rec, G.t).pos, coast(G, meet, G.t));
  var later = arrive + Fleet.CLOSE_UP_S + 1; run(G, later);
  var st = seen(G, rec, later), gap = V.dist(st.pos, coast(G, meet, later));
  check('she comes out a way behind you and closes up', gap0 > 150 && gap0 < 300 && gap < 5.5 && gap > 4, gap0.toFixed(1) + ' -> ' + gap.toFixed(2) + ' km');
  var worst = 0;
  for (var k = 0; k < 40; k++) { var tk = later + k * 7919; worst = Math.max(worst, V.dist(seen(G, rec, tk).pos, coast(G, meet, tk))); }
  check('and stays there for as long as you coast', worst < 5.5, worst.toFixed(2) + ' km');
  check('at your speed', V.dist(st.vel, V.add(Sim.bodyState(G.sys.byId[meet.host], G.sys, later).vel, Kep.state(meet.el, G.sys.byId[meet.host].mu, later).vel)) < 0.05);
  check('she is on no clamp: no berth, not here to board', rec.port === null && !Fleet.berthedWithYou(G, rec) && Fleet.at(G, G.sys.ports[0].id).length === 0);
  check('every list says so', /on station/.test(Fleet.describe(rec, G.sys)) && /on station/.test(Fleet.report(G, rec, later)) &&
        /on station/.test(Fleet.overview(G, G.sys, later).ships[0].where));
  check('and the band', /on station/.test(Sim.chatterFor(st, G.sys, later).text), JSON.stringify(Sim.chatterFor(st, G.sys, later)));

  /* On from there. */
  rec.thrusterFuel = 16;
  var dest = G.sys.ports.filter(function (p) { return p.market; })[0], t1 = later + 100;
  var from = seen(G, rec, t1).pos, o = Fleet.order(G, rec, G.sys, dest.id, t1);
  check('she can be sent on to a port', o.ok && rec.order.to === dest.id, o.why);
  check('and leaves from beside you, not from somewhere else', V.dist(seen(G, rec, t1 + 1).pos, from) < 40, V.dist(seen(G, rec, t1 + 1).pos, from).toFixed(1) + ' km in a second');
  run(G, o.arriveAt + 1);
  check('and berths there', !rec.order && rec.port === dest.id && rec.portName === dest.name);
})();

section('--- come to me, when she cannot ---');
(function () {
  var a = apart(), G = a.G, rec = a.rec;
  rec.fuel = 1;
  var why = Fleet.come(G, rec, a.home, Fleet.meetHere(G), G.t);
  check('a tank too low is refused with the tonnes', !why.ok && /needs \d+\.\d t of hydrogen, she has 1\.0 t/.test(why.why), why.why);
  check('and nothing was burned or changed', rec.fuel === 1 && !rec.order && rec.star === a.stars[0].id);
  rec.fuel = 37; rec.cargo = { iron: 60 };
  var laden = Fleet.planCome(G, rec, a.home, Fleet.meetHere(G)); rec.cargo = {};
  var light = Fleet.planCome(G, rec, a.home, Fleet.meetHere(G));
  check('a full hold costs her more fuel and more time for the same jump', laden.jump.fuel > light.jump.fuel && laden.jump.secs > light.jump.secs);
  var bare = G.galaxy.stars.filter(function (s) { return !s.factionId; })
    .sort(function (x, y) { return Galaxy.distance3(x, a.stars[0]) - Galaxy.distance3(y, a.stars[0]); })[0];
  var sys = K.systemFor(SEED, bare);
  if (!(sys.ports || []).length) {
    K.go(G, bare); putInOrbit(G);
    var m = Fleet.meetHere(G), need = Fleet.planCome(G, rec, a.home, m);
    if (need.ok) {
      rec.fuel = need.jump.fuel * 1.5;
      var no = Fleet.planCome(G, rec, a.home, m);
      check('to a star with no port she must have the fuel to leave again', !no.ok && /there and back/.test(no.why), no.why);
    }
  }
  rec.crew = [];
  check('no pilot, no coming', /nobody aboard can helm her/.test(Fleet.planCome(G, rec, a.home, Fleet.meetHere(G)).why));
})();

section('--- come to me, under one star ---');
(function () {
  Radio._reset();
  var bad = [], n = 0, legs = [];
  ['kawartha', 'beaverton', 'driftwood', 'manifest'].forEach(function (seed) {
    K.busyStars(seed, 3).forEach(function (star) {
      var G = K.makeG(seed, star), port;
      G.sys.ports.filter(function (p) { return p.market; }).slice(0, 4).forEach(function (p, i) {
        var rec = ready(K.parkedShip(G, 'Ship' + i, i));
        putInOrbit(G);
        var meet = Fleet.meetHere(G), r = Fleet.come(G, rec, G.sys, meet, G.t);
        if (!r.ok) { bad.push(seed + ' ' + star.name + ': ' + r.why); return; }
        n++; legs.push(r.order.cruise / 3600);
        /* No jump at the seam between the leg and holding station. */
        var tA = r.arriveAt, b4 = seen(G, rec, tA - 0.5);
        G.t = tA + 0.5; Fleet.tick(G, G.sys, G.t);
        var af = seen(G, rec, tA + 0.5), step = V.dist(b4.pos, af.pos), sp = V.len(af.vel);
        if (step > sp + 30) bad.push(seed + ' ' + star.name + ' seam ' + step.toFixed(0) + ' km at ' + sp.toFixed(0) + ' km/s');
        if (!(V.dist(af.pos, coast(G, meet, tA + 0.5)) < 5.5)) bad.push('not beside you');
      });
    });
  });
  legs.sort(function (x, y) { return x - y; });
  check(n + ' runs from ports of twelve systems all end beside you', n > 20 && !bad.length, bad.slice(0, 4).join(' ; '));
  console.log('       hours: least ' + legs[0].toFixed(1) + ', median ' + legs[legs.length >> 1].toFixed(1) + ', most ' + legs[legs.length - 1].toFixed(1));

  /* Falling, escaping and landed all still give her somewhere to be. */
  var G = K.makeG(SEED), planet = putInOrbit(G), h0 = Sim.bodyState(planet, G.sys, G.t);
  [['falling straight down', 0], ['escaping', 6]].forEach(function (c) {
    G.ship.vel = V.add(h0.vel, V.scale(V.sub(G.ship.vel, h0.vel), c[1])); 
    var m = Fleet.meetHere(G), host = G.sys.byId[m.host];
    check(c[0] + ': a round orbit clear of the ground', m.ok && m.el.e < 0.95 && m.el.a * (1 - m.el.e) > host.radius && isFinite(m.el.m0), JSON.stringify(m.el));
    putInOrbit(G);
  });
  G.ship.landed = true; G.ship.landedOn = planet; G.ship.pos = V.add(h0.pos, { x: planet.radius, y: 0, z: 0 }); G.ship.vel = V.clone(h0.vel);
  var ml = Fleet.meetHere(G);
  check('on the ground: she holds over you', ml.ok && ml.host === planet.id && ml.el.a > planet.radius && /over/.test(ml.name));
  G.ship.landed = false; G.ship.docked = G.sys.ports[1].id;
  var rec = ready(K.parkedShip(G, 'Dockside', 0));
  if (rec.port === G.ship.docked) rec.port = G.sys.ports[0].id;
  var r = Fleet.come(G, rec, G.sys, Fleet.meetHere(G), G.t);
  check('on a clamp: she comes alongside at your port', r.ok && rec.order.to === G.ship.docked && !rec.order.meet, r.why);
  run(G, r.arriveAt + 1);
  check('and is berthed with you', Fleet.berthedWithYou(G, rec));
})();

section('--- stand down, and a crew nobody pays ---');
(function () {
  var a = apart(), G = a.G, rec = a.rec;
  Fleet.come(G, rec, a.home, Fleet.meetHere(G), G.t);
  run(G, rec.order.t0 + rec.order.cruise + 1);
  var near = rec.order.meet.nearName, r = Radio.mailOrder(G, rec, order('order.recall'), 'stand down', G.t);
  rec.thrusterFuel = 16;
  check('under your own star it is there in a second or so', r.at - G.t <= 1 && r.due - G.t <= 2);
  run(G, r.due + 0.1);
  check('stand down from station: she makes for the nearest port', rec.order && rec.order.toName === near, rec.order && rec.order.toName);

  a = apart(); G = a.G; rec = a.rec;
  Fleet.come(G, rec, a.home, Fleet.meetHere(G), G.t);
  run(G, rec.order.t0 + rec.order.cruise + 1);
  G.ship.credits = 0; rec.wagesTo = G.t;
  G.t += 9 * K.DAY; Fleet.settle(G, G.t);
  check('unpaid for a week on station: they put her in, then leave', !rec.crew.length && !rec.order && !!G.sys.byId[rec.port], JSON.stringify([rec.port, rec.crew.length]));
})();

section('--- the radio you send it on ---');
(function () {
  var a = apart(), G = a.G, far = a.stars[0];
  var basic = Radio.shipLag(G, far), d = Galaxy.distance3(a.stars[0], a.stars[1]);
  check('the built-in set: seconds, more for further', basic > 7 && basic < 90 && Math.abs(basic - (Radio.LINK_S + 2 * Radio.LY_S * d)) < 1e-9, basic);
  check('under your own star, near instant on any set', Radio.shipLag(G, a.stars[1]) === Radio.NEAR_S);
  function wear(hullId, id) {
    var s = { hullId: hullId, credits: 1e6, cargo: {}, fit: {}, crew: [] };
    Combat.initShip(s); s.fit = { core0: s.fit.core0 };
    var can = Combat.canFit(s, id);
    if (can.ok) s.fit[can.key] = id;
    return { can: can, ship: s };
  }
  var refuse = wear('talon', 'fleetradio').can;
  check('a small hull is refused it, and told why', !refuse.ok && /size M or bigger/.test(refuse.why), refuse.why);
  check('a medium hull is refused the big one', !wear('mule', 'commandradio').can.ok);
  var fleet = wear('mule', 'fleetradio'), cmd = wear('meridian', 'commandradio');
  check('a medium hull takes the fleet set, an XL the command array', fleet.can.ok && cmd.can.ok, fleet.can.why + ' / ' + cmd.can.why);
  G.ship = Object.assign({}, G.ship, { hullId: 'mule', fit: fleet.ship.fit });
  var t2 = Radio.shipLag(G, far);
  G.ship = Object.assign({}, G.ship, { hullId: 'meridian', fit: cmd.ship.fit });
  var t3 = Radio.shipLag(G, far);
  check('each is quicker than the last', basic > t2 && t2 > t3 && t3 >= Radio.NEAR_S, [basic, t2, t3].map(function (x) { return x.toFixed(1); }).join(' > '));
  Radio.open(G);
  check('the window names the fitted set', /Command FTL array/.test(Radio.view(G).ship), Radio.view(G).ship);
  check('only one of them at a time', !Combat.canFit(G.ship, 'fleetradio').ok);
  var hulls = Object.keys(Combat.HULLS), fits = { fleetradio: [], commandradio: [] };
  hulls.forEach(function (h) { ['fleetradio', 'commandradio'].forEach(function (id) { if (wear(h, id).can.ok) fits[id].push(h); }); });
  check('every M, L and XL hull can carry the fleet set', fits.fleetradio.length === hulls.filter(function (h) { return Combat.HULLS[h].size !== 'S'; }).length, fits.fleetradio.join(' '));
  check('every L and XL hull can carry the array', fits.commandradio.length === hulls.filter(function (h) { return /L$/.test(Combat.HULLS[h].size); }).length, fits.commandradio.join(' '));
})();

section('--- at the set ---');
(function () {
  var a = apart(), G = a.G, rec = a.rec;
  Radio.open(G);
  K.selectRow(G, 'calls', function (r) { return r.kind === 'ship'; });
  check('the key is on the screen when one of your ships is picked', /\[M\]/.test(Radio.view(G).keys), Radio.view(G).keys);
  Radio.key(G, 'm');
  check('M writes to her without her registration', Radio.view(G).mode === 'compose' && /Ninepin/.test(Radio.view(G).compose.to), JSON.stringify(Radio.view(G).compose));
  K.type(G, 'come to me'); Radio.key(G, 'Enter');
  check('read back', Radio.view(G).compose.readAs === 'an order: come to where you are now', Radio.view(G).compose.readAs);
  Radio.key(G, 'Enter');
  check('sent, and the note gives both times', /She has it in \d+ s, her answer is back in \d+ s/.test(Radio.view(G).note), Radio.view(G).note);
  run(G, G.t + 60);
  check('and she comes', rec.order && rec.order.kind === 'come');
  K.selectRow(G, 'calls', function (r) { return r.kind === 'relay'; }); Radio.key(G, 'M');
  check('M on anybody else says what it is for', Radio.view(G).mode === 'list' && /ship of your own/.test(Radio.view(G).note));
  var ctx = Radio.letterContext(G, rec), miss = [];
  [['come to me', 'order.come'], ['I need help, I am under attack', 'order.come'], ['get over here', 'order.come'], ['join me here', 'order.come'],
   ['rendezvous with me', 'order.come'], ['come home', 'order.recall'], ['stand down', 'order.recall'], ['hold position', 'order.hold'],
   ['where are you', 'where'], ['report', 'order.report'], ['do not come here', 'unknown'], ['make for ' + other(a.home, { port: 'x' }).name, 'order.goto'],
   ['is it safe there', 'traffic']].forEach(function (c) { var i = Radio.read(c[0], ctx).intent; if (i !== c[1]) miss.push(c[0] + ' -> ' + i); });
  check('thirteen lines read as they should be', !miss.length, miss.join(' ; '));
  check('a captain who is not yours is never read an order', Radio.read('come to me', { kind: 'letter', people: [], places: [] }).intent.indexOf('order.') !== 0);
})();

section('--- it survives a save ---');
(function () {
  var a = apart(), G = a.G, rec = a.rec;
  Radio.mailOrder(G, rec.id, order('order.come'), 'come to me', G.t);
  var again = JSON.parse(JSON.stringify({ ftl: G.ftl, fleet: G.fleet }));
  G.ftl = again.ftl; G.fleet = again.fleet; rec = G.fleet[0];
  run(G, G.t + 60);
  check('an order on the wire is still on it after a reload', rec.order && rec.order.kind === 'come');
  run(G, rec.order.t0 + rec.order.cruise + 400);
  var p0 = seen(G, rec, G.t).pos;
  G.fleet = JSON.parse(JSON.stringify(G.fleet)); rec = G.fleet[0]; Fleet.forgetRoute(rec.id); G.sys.traffic = G.sys.traffic.filter(function (r) { return r.kind !== 'fleet'; });
  check('and a ship on station is where she was', V.dist(seen(G, rec, G.t).pos, p0) < 1e-6);
  delete G.ftl.orders;
  check('a save from before this has no orders and does not mind', Radio.nextOrderAt(G) === null && Array.isArray(Fleet.tick(G, G.sys, G.t + 1)));
})();

K.done();
