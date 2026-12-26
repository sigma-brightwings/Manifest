/* clearanceagree.test.js - a port that offers a berth is a port that opens.
 *
 *     node test/clearanceagree.test.js
 *
 * Combat.clearanceRefusal (what the radio says) and Combat.dockRefusal (what
 * the door does) were two lists. The radio's knew about wanted, hostile and
 * full; the door's also knew about a hull too big for the port, berths shut
 * by a torpedo and an order to leave. A Capital, a Crawler or a Carrier was
 * told "Cleared in, berth is yours" at three ports in four, and then
 * "Docking DENIED" (2026-12-26).
 *
 * Every hull is asked about at every kind of port the galaxy has, by both,
 * with nothing in the way and with each thing that can be. Then the parts
 * that follow from a port saying no, in the whole game: a pad that will not
 * have her does not carry her down and book her for it, a clearance given
 * before the answer changed is taken back, and nobody is shut in.
 */
'use strict';
global.window = global;
require('../src/ports.js');
/* The home system's stations, loaded before anything asks where their bays are. */
['spine-m', 'ring-m', 'cradle-m', 'yard-m', 'cylinder-m'].forEach(function (id) { global.PortGeo.load(id); });
var H = require('./headless-boot.js');
var G = H.G, V = global.V, Sim = global.Sim, Gen = global.Gen, Render = global.Render, Combat = global.Combat;
var Galaxy = global.Galaxy, SS = global.ShipSystems;
var pass = 0, fail = 0;
function check(n, c, d) {
  if (c) { pass++; console.log('  ok   ' + n + (d ? '   ' + d : '')); }
  else { fail++; console.log('  FAIL  ' + n + (d ? '   ' + d : '')); }
}
var ROOM = { full: false }, FULL = { full: true, capacity: 4, occupied: 4, waitFor: 120 };
var DAY = 86400;

console.log('--- every hull, at every kind of port ---');
var gal = Galaxy.build('kawartha'), HULLS = Object.keys(Combat.HULLS);
function kindOf(p) {
  return (p.seaPlatform ? 'sea ' : p.underground ? 'underground ' : p.surface ? 'ground ' : 'orbital ') + ((p.market && p.market.role) || '?');
}
/* A station's art, read from disk. The harness has a `document`, and with one
 * PortGeo fetches as a browser does, so nothing would arrive and no bay be
 * measured. */
function art(id) { var d = global.document; delete global.document; try { global.PortGeo.load(id); } finally { global.document = d; } return global.PortGeo.loaded(id); }
/* Three of each kind; of the ones that take the biggest hulls, where the bays
 * are measured, the smallest and the largest as well as the first. */
var kinds = {}, all = [];
gal.stars.slice(0, 110).forEach(function (st) {
  var sys = Gen.generateSystem(st.seed, Galaxy.systemOpts(gal, st));
  sys.ports.forEach(function (p) { if (p.docking) (kinds[kindOf(p)] = kinds[kindOf(p)] || []).push({ p: p, sys: sys, star: st }); });
});
Object.keys(kinds).forEach(function (k) {
  var l = kinds[k], big = /^orbital (shipyard|highport|carrier)$/.test(k), pick = l.slice(0, big ? 1 : 3);
  if (big) {
    var by = l.slice().sort(function (a, b) { return a.p.radius - b.p.radius; });
    [by[0], by[by.length - 1]].forEach(function (x) { if (pick.indexOf(x) < 0) pick.push(x); });
  }
  pick.forEach(function (x) { x.kind = k; x.art = big && art(Render.portModelFor(x.p)); all.push(x); });
});
/* And one nobody deals: a yard somebody built too small for her. */
var tiny = Object.create(all.filter(function (x) { return x.kind === 'orbital shipyard'; })[0].p);
tiny.radius = 0.4; tiny.id = 'tiny';
all.push({ p: tiny, sys: { ports: [tiny], byId: { tiny: tiny } }, star: gal.stars[0], kind: 'a yard built small' });

var CASES = {
  'nothing in the way': function () {},
  'berths shut by a torpedo': function (g, x) { g.sabotage[x.star.id + ':' + x.p.id] = { until: 5 * DAY, port: x.p.id }; },
  'ordered out of the system': function (g, x) { g.expelled = { star: x.star.id }; g.ship.cargo.waste = 5; },
  'wanted': function (g, x) { g.wanted[x.p.faction || 'civil'] = 5000; },
  'fugitive': function (g, x) { g.fugitive = { faction: x.p.faction || 'civil', amount: 500 }; },
  'life support failing': function (g) { SS.setHealth(g.ship, 'lifesupport', 0.2); }
};
function career(x, hull) {
  return { t: 0, here: x.star, sys: x.sys, wanted: {}, standing: {}, sabotage: {}, fugitive: null, expelled: null,
           ship: { hullId: hull, dryMass: Combat.HULLS[hull].dryMass || 80, cargo: {}, cleared: {}, pos: V.zero() } };
}
check('there are ports of every kind to ask', Object.keys(kinds).length >= 20 && all.length >= 50, Object.keys(kinds).length + ' kinds, ' + all.length + ' ports');
Object.keys(CASES).forEach(function (name) {
  var asked = 0, no = 0, wrong = [], dumb = [], loud = [], noXL = 0;
  all.forEach(function (x) {
    HULLS.forEach(function (hull) {
      var g = career(x, hull), heard = [], hk = { say: function (m) { heard.push(m); }, sound: function () {} };
      CASES[name](g, x);
      var door = Combat.dockRefusal(g, x.p), at = hull + ' at ' + x.kind + ' ' + x.p.name;
      asked++; if (door) { no++; if (Combat.HULLS[hull].size === 'XL') noXL++; }
      var called = Combat.autoClearance(g, x.p, hk, ROOM);
      if (!!called !== !door || Combat.isCleared(g, x.p) !== !door) wrong.push(at + ' (called)');
      if (door && heard.length) loud.push(at);
      g.ship.cleared = {}; heard.length = 0;
      var r = Combat.requestClearance(g, x.p, hk, ROOM);
      if (r.granted !== !door || Combat.isCleared(g, x.p) !== !door) wrong.push(at + ' (asked)');
      if (door && (heard.length !== 1 || !/DENIED/.test(heard[0]) || (door.say && (r.reason !== door.why || heard[0].indexOf(door.say) < 0)))) dumb.push(at);
    });
  });
  check(name + ': the radio and the door agree', wrong.length === 0, asked + ' asked, ' + no + ' refused' + (wrong.length ? '; ' + wrong.length + ' wrong: ' + wrong.slice(0, 3).join('; ') : ''));
  check('  asked, it says why; not asked, it says nothing', !dumb.length && !loud.length, dumb.concat(loud).slice(0, 3).join('; '));
  if (name === 'nothing in the way') {
    check('  only the biggest hulls are too big, at some ports and not others', no === noXL && no > 0 && no < asked / 2);
    var home = all.filter(function (x) { return /^orbital (shipyard|highport|carrier)$/.test(x.kind); });
    check('  every yard, highport and fleet carrier dealt takes every hull', home.length >= 7 && home.every(function (x) {
      return (x.art && Sim.berthBoxes(x.p) || /carrier/.test(x.kind)) && HULLS.every(function (h) { return !Combat.clearanceRefusal(career(x, h), x.p, ROOM); }); }), home.length + ' of them, the bays measured');
    check('  a yard built too small does not take a Carrier', Combat.clearanceRefusal(career(all[all.length - 1], 'carrier'), tiny, ROOM).reason === 'toobig' && !Combat.clearanceRefusal(career(all[all.length - 1], 'talon'), tiny, ROOM));
  } else if (/torpedo|ordered|wanted|fugitive/.test(name)) check('  and it is no to every hull', no === asked);
});
var gH = career(all[0], 'talon'); gH.standing[all[0].p.faction || 'civil'] = -80;
check('hostile: refused on the radio, and the clamps still take her at a price, as before',
      Combat.clearanceRefusal(gH, all[0].p, ROOM).reason === 'hostile' && !Combat.dockRefusal(gH, all[0].p));
var gF = career(all[0], 'talon');
check('full: the same', Combat.clearanceRefusal(gF, all[0].p, FULL).reason === 'full' && !Combat.dockRefusal(gF, all[0].p));

console.log('--- in the whole game ---');
H.start('kawartha'); G.tutorial = null;
for (var i = 0; i < 3; i++) H.frame(16);
/* What a station looks like is not asked here (handfly.test.js). */
['drawStationModel', 'drawStationInterior', 'drawMovers', 'drawStationOutworks', 'drawStationLights', 'drawShipModel', 'drawPortPart', 'paintMesh'].forEach(function (k) { if (Render[k]) Render[k] = function () { return false; }; });
var s = G.ship, mark = 0;
function become(id) {
  s.hullId = id; s.fit = null; s.turret = null; s._deck = null; s._cockpit = null;
  Combat.initShip(s); Sim.refreshShip(s); s.cargo = s.cargo || {}; s.cargo.waste = 0;
}
function clean(id) {
  ['arrival', 'departed', 'padHold', 'landedOn', 'landedAt', 'launchOk', 'docked', 'dockOffset', 'lentBay'].forEach(function (k) { s[k] = null; });
  s.landed = false; s.crashed = false; s.cleared = {};
  G.wanted = {}; G.standing = {}; G.fugitive = null; G.expelled = null; G.sabotage = {};
  G.autodock = null; G.dockTarget = null; G.wasDocked = false; G.viewMode = 'orbit'; G.warpIndex = 0;
  G.market = null; G.aboard = null; G.walk = null; G.keys = {};
  become(id); s.hullHp = s.hullMax || 100; s.gear = true;
  G.msgLog = [];
}
function heard(re) { return (G.msgLog || []).filter(function (m) { return re.test(m.text); }).length; }
/* Held `h` km over a pad, sinking slowly, for a frame. */
function over(p, h, dt) {
  var ps = Sim.bodyState(p, G.sys, G.t), gb = Sim.groundBasis(p, G.sys, G.t);
  s.pos = V.addScaled(ps.pos, gb.up, h);
  /* Over the pad she would have, at a platform: the middle of one is its hub. */
  if (p.seaPlatform && s.departed && s.departed.pad) s.pos = V.addScaled(V.addScaled(s.pos, gb.east, s.departed.pad.e), gb.north, s.departed.pad.n);
  s.vel = V.addScaled(ps.vel, gb.up, -0.0005); s.gear = true;
  H.frame(dt || 600);
}
/* Long enough there for the port to have looked (it looks twice a second,
 * and a frame is a tenth of that at most). */
function hang(p, h) { for (var k = 0; k < 14 && !s.arrival && !s.docked; k++) over(p, h); }
function comeDown(p) {
  for (var h = 5; h > 0.12 && !s.docked && !s.arrival && !s.landed && !s.crashed; h -= 0.08) over(p, h);
  for (var k = 0; k < 400 && !s.docked && !s.arrival && !s.landed && !s.crashed; k++) over(p, 0.12 - k * 0.001, 50);
}
function shut(p) { G.sabotage[((G.here && G.here.id) || 'sys') + ':' + p.id] = { until: G.t + 30 * DAY, port: p.id, name: p.name }; }
function order() { G.expelled = { star: G.here.id, faction: 'outlaw', sinceT: G.t }; s.cargo.waste = 5; }
function record() { return !G.fugitive && !Object.keys(G.wanted).some(function (k) { return G.wanted[k] > 0; }) && !Object.keys(G.standing).some(function (k) { return G.standing[k] < 0; }); }

var pad = G.sys.ports.filter(function (p) { return p.surface && !p.seaPlatform; })[0];
clean('talon'); comeDown(pad);
check('a pad still calls a Talon in and takes her down', !!s.arrival || s.docked === pad.id, pad.name);
[['capital', null, 'too big'], ['crawler', null, 'too big'], ['talon', shut, 'torpedo strike'], ['talon', order, 'order to leave']].forEach(function (c) {
  clean(c[0]); if (c[1]) c[1](pad);
  comeDown(pad);
  var who = c[0] + (c[1] ? ', ' + c[2] : '');
  check(who + ': the pad does not take her down, and she stands on it', !s.arrival && !s.docked && s.landed && !s.crashed && s.hullHp >= (s.hullMax || 100));
  check('  told why, once, and nothing on her record', heard(new RegExp('pad stays shut.*' + c[2])) === 1 && !heard(/Cleared in/) && record(), JSON.stringify(G.wanted));
  H.key('G', true); H.frame(16);
  check('  the gear does not get her in either', !s.arrival && s.landed && heard(/will not take you down/) === 1);
  G.keys.r = true; for (var k = 0; k < 700 && s.landed; k++) H.frame(30);
  for (k = 0; k < 20; k++) H.frame(30);
  G.keys.r = false;
  check('  and she can lift off again', !s.landed && !s.docked && !s.arrival && !s.crashed);
});
clean('talon'); G.wanted[pad.faction || 'civil'] = 5000; comeDown(pad);
for (i = 0; i < 6000 && s.arrival; i++) H.frame(100);
check('a wanted pilot still gets down on a pad, and is booked for it, as before', s.docked === pad.id && !!G.fugitive);
clean('talon'); order(); hang(pad, 3); hang(pad, 1.1);
check('under an order to leave, held off over the pad', !!s.departed && !s.arrival && heard(/pad stays shut/) === 1);
s.cargo.waste = 0; hang(pad, 1);
check('the tailings gone, the same pad calls her in', !!s.arrival && heard(/Cleared in/) === 1);

console.log('--- a yes already in hand ---');
var orb = G.sys.ports.filter(function (p) { return !p.surface && p.docking; });
var small = orb.filter(function (p) { return p.market.role === 'orbital'; }), yard = orb.filter(function (p) { return p.market.role === 'shipyard'; })[0];
/* A long way from everything. */
function away() { var b = Sim.bodyState(yard, G.sys, G.t); s.pos = V.addScaled(b.pos, { x: 0, y: 0, z: 1 }, 4000); s.vel = V.clone(b.vel); H.frame(600); }
[['a torpedo into it', function () { shut(small[0]); }, /withdrawn.*torpedo/, 1],
 ['an order to leave', order, /withdrawn.*order to leave/, 2],
 ['a Talon traded for a Capital', function () { become('capital'); }, /withdrawn.*too big/, 1]].forEach(function (c) {
  clean('talon'); away();
  s.cleared[small[0].id] = true; s.cleared[yard.id] = true; s.lentBay = small[0].id; H.frame(600);
  var before = Combat.isCleared(G, small[0]) && Combat.isCleared(G, yard) && !heard(/withdrawn/);
  c[1](); for (var k = 0; k < 14; k++) H.frame(600);
  check(c[0] + ' takes the clearance back, and says so once', before && !Combat.isCleared(G, small[0]) && s.lentBay === null && heard(c[2]) === c[3], heard(/withdrawn/) + ' said');
  check('  and nobody else\'s', Combat.isCleared(G, yard) === (c[3] === 1));
});
clean('talon'); s.cleared[small[0].id] = true; become('capital');
var again = Combat.requestClearance(G, small[0], { say: function () {} }, ROOM);
check('asked again in the bigger hull, the answer is no and the old yes is gone', !again.granted && again.reason === 'toobig' && !Combat.isCleared(G, small[0]));
clean('talon'); s.cleared[pad.id] = true; hang(pad, 1);
var riding = !!s.arrival; shut(pad); for (i = 0; i < 6000 && !s.docked && s.arrival; i++) H.frame(100);
check('a ship already on the lift when it shuts is brought down, and not booked', riding && s.docked === pad.id && record() && !heard(/withdrawn/));

/* Inside the station when it happens: the doors have to let her out. */
clean('talon'); away();
var hall = orb.filter(function (p) { return !!Gen.berthRoute(p, Sim.assignBerth(s, p)); })[0];
check('there is a station with a hall behind doors', !!hall, hall && hall.name);
if (hall) {
  var berth = Sim.assignBerth(s, hall), t0 = 0, L = Sim.legsFor(hall, berth);
  for (i = 0; i < 3; i++) t0 += L[i].dur;
  var hold = function (el) { var q = Sim.shipArrivalPose(s, hall, G.sys, G.t, berth, el); s.pos = q.pos; s.vel = q.vel; s.fwd = q.fwd; s.up = q.up; s.right = q.right; };
  s.cleared[hall.id] = true;
  var el = t0; do { el -= 0.5; hold(el); } while (el > 0 && Sim.insideStation(s.pos, G.sys, G.t) !== hall);
  /* A little off the floor, so she is in the hall and not down. */
  hold(el * 0.8); if (Sim.insideStation(s.pos, G.sys, G.t) !== hall) hold(el);
  var spot = Sim.insideStation(s.pos, G.sys, G.t) === hall; H.frame(16);
  G.wanted[hall.faction || 'civil'] = 5000;
  for (i = 0; i < 400; i++) { hold(el * 0.8); H.frame(50); }
  var door = Sim.stationDoorState(hall, G.sys, G.t, s, s.cleared[hall.id]);
  check('wanted while she is in the hall: the clearance goes, and the doors open to let her out',
        spot && !Combat.isCleared(G, hall) && heard(/withdrawn/) === 1 && !s.docked && !!door && door.open > 0.99, door && door.open);
}

console.log('--- failing life support, in a hull that does not fit ---');
clean('capital'); away(); SS.setHealth(s, 'lifesupport', 0.2);
check('her life support is failing', SS.emergency(s));
var sos = Combat.requestClearance(G, small[0], { say: function () {} }, ROOM);
check('the port cannot make room, and names the nearest that can', !sos.granted && sos.elsewhere === yard.id && sos.text.indexOf(yard.name) > 0, sos.text);
check('and that one takes her, full or not', Combat.requestClearance(G, yard, { say: function () {} }, FULL).granted);
shut(yard);
sos = Combat.requestClearance(G, small[0], { say: function () {} }, ROOM);
check('with that one shut too, it says there is nowhere here', sos.elsewhere === null && /No port in this system/.test(sos.text), sos.text);

console.log('--- a platform at sea ---');
var rig = all.filter(function (x) { return x.p.seaPlatform; })[0];
G.enterSystem(rig.star, { fresh: true }); s = G.ship;
rig = G.sys.byId[rig.p.id];
clean('meridian'); comeDown(rig);
check('a liner is not taken down through the deck, or booked', !s.docked && !s.arrival && s.landed && s.landedAt.pad === rig.id && record() && s.hullHp >= (s.hullMax || 100), rig.name);

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
