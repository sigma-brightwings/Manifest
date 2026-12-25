/* backrooms.test.js - behind a station's shops (2026-12-24).
 *
 * Astra: "on stations I want there to be a bit more explorable geometry.
 * We're gonna need that if like going into a station to sabotage it is
 * going to be a like actual mission that can be completed", with "a reactor
 * room" and "the computer console, slash data center". walk.js backRooms
 * puts them off the cargo hall and the concourse. What is held here:
 *
 *   - the public deck is what it was: the rooms, their dressing and their
 *     furniture do not move, but for what hung where the two doorways are;
 *   - both doorways can be walked through at every port, whoever is in;
 *   - each of the two rooms can be left another way than it was entered,
 *     and the cable crawl is one of them, crouched and only crouched;
 *   - nobody on the deck is ever routed through the crawl;
 *   - what the two consoles say is what the game knows.
 *
 *     node test/backrooms.test.js
 */
'use strict';
var path = require('path');
var SRC = path.join(__dirname, '..', 'src');
['rng', 'economy', 'generate', 'galaxy', 'sim', 'crew', 'combat', 'mining', 'dressing', 'walk', 'npc', 'concourse'].forEach(function (m) {
  require(path.join(SRC, m + '.js'));
});
var Walk = global.Walk, Npc = global.Npc, C = global.Concourse, Sim = global.Sim, Eco = global.Economy;
var pass = 0, fail = 0;
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  ok   ' + name + (detail !== undefined ? '   ' + detail : '')); }
  else { fail++; console.log('  FAIL ' + name + (detail !== undefined ? '   ' + detail : '')); }
}
var BACK = ['service', 'service-e', 'service-n', 'reactorhall', 'datacenter', 'crawl-n', 'crawl-w'];
var FLEET = [[{ id: 'a', size: 'S', name: 'Talon', current: true }],
             [{ id: 'a', size: 'L', name: 'Mule', current: true }, { id: 'b', size: 'S', name: 'Errand' }],
             [{ id: 'a', size: 'M', name: 'Peregrine', current: true }]];
var OTHERS = [[], [{ name: 'Hesper', size: 'M' }, { name: 'Gannet', size: 'S' }, { name: 'Reliable', size: 'L' }]];
var LIV = ['civ', 'navy', 'syn', 'pir'];
function deck(i) {
  return Walk.layout('port-' + i, { seed: 'seed' + (i % 5), yard: i % 2 === 0, livery: LIV[i % 4], ships: FLEET[i % 3], others: OTHERS[i % 2], view: i % 3 === 0 });
}
var decks = [];
for (var i = 0; i < 60; i++) decks.push(deck(i));
function room(p, id) { return p.rooms.filter(function (r) { return r.id === id; })[0]; }
function item(p, k) { return p.items.filter(function (it) { return it.kind === k; })[0]; }

console.log('--- the rooms ---');
check('every station deck has them', decks.every(function (p) { return BACK.every(function (id) { return room(p, id); }); }), decks.length + ' ports');
check('no two rooms of a deck overlap', decks.every(function (p) {
  return p.rooms.every(function (a, m) {
    return p.rooms.every(function (b, n) { return m >= n || a.x1 <= b.x0 + 1e-9 || b.x1 <= a.x0 + 1e-9 || a.z1 <= b.z0 + 1e-9 || b.z1 <= a.z0 + 1e-9; });
  });
}));
check('the same port is the same building', JSON.stringify(deck(7)) === JSON.stringify(decks[7]));
var sea = Walk.layout('sea', { seed: 's', ships: FLEET[0], sea: { tube: 120, dome: 50, mine: 0, pads: [{ k: 0, mine: true }, { k: 1 }] } });
check('a sea platform\'s hub is as it was', !sea.rooms.some(function (r) { return r.back; }));

console.log('--- the public deck did not move ---');
/* The deck as it was: the same plan with the back rooms' own rooms, doors
 * and items left out, against one built with them switched off (no
 * concourse door is the only way to switch them off, so the dressing's
 * hook is stubbed and the plan compared before it). */
(function () {
  var D = global.Dressing, real = D.applyBack, snap = null;
  D.applyBack = function (plan) { snap = { dress: JSON.parse(JSON.stringify(plan.dress)), items: plan.items.length, props: JSON.stringify(plan.items.filter(function (i) { return i.prop; })) }; return real.apply(null, arguments); };
  var gone = 0, moved = 0, high = 0, added = 0, wide = 0;
  for (var k = 0; k < 24; k++) {
    var p = deck(k), old = snap;
    if (JSON.stringify(p.items.filter(function (i) { return i.prop; }).slice(0, JSON.parse(old.props).length)) !== old.props) moved++;
    Object.keys(old.dress).forEach(function (id) {
      var a = old.dress[id].map(function (q) { return JSON.stringify(q); }), now = {};
      p.dress[id].forEach(function (q) { now[JSON.stringify(q)] = 1; });
      var lost = a.filter(function (q) { return !now[q]; });
      if (id !== 'cargo' && id !== 'concourse') { if (lost.length) moved++; return; }
      gone += lost.length;
      lost.forEach(function (q) { JSON.parse(q).pts.forEach(function (v) { if (v[1] > 2.75) high++; }); });
    });
    /* Nothing is left hanging in either doorway. */
    p.doors.filter(function (d) { return d.word; }).forEach(function (d) {
      var ax = d.axis === 'x' ? 0 : 2, al = 2 - ax, g0 = ax ? d.x0 : d.z0, g1 = ax ? d.x1 : d.z1;
      p.dress[d.a].forEach(function (q) {
        if (!q.pts.every(function (v) { return Math.abs(v[ax] - d.at) < 0.45; })) return;
        var ys = q.pts.map(function (v) { return v[1]; }), as = q.pts.map(function (v) { return v[al]; });
        if (Math.max.apply(null, ys) - Math.min.apply(null, ys) < 0.02) return;
        if (Math.min.apply(null, ys) < d.h - 0.02 && Math.min.apply(null, as) < g1 - 0.02 && Math.max.apply(null, as) > g0 + 0.02) wide++;
      });
    });
  }
  D.applyBack = real;
  check('no furniture moved, and no other room was touched', moved === 0, moved);
  check('what came off the two walls was in the doorways', gone > 0 && high === 0, gone + ' plates at 24 ports, ' + high + ' of them over the door');
  check('and nothing is left across either doorway', wide === 0, wide);
})();

console.log('--- walking it ---');
var S = 0.2;
/* Flood the floor from `from`; `low`: crouched or not; `skip`: a door not to use. */
function flood(p, from, low, skip) {
  var plan = p;
  if (skip) { plan = Object.create(p); plan.doors = p.doors.filter(function (d) { return skip.indexOf(d) < 0; }); }
  var seen = {}, q = [[Math.round(from.x / S), Math.round(from.z / S)]];
  seen[q[0].join()] = 1;
  while (q.length) {
    var c = q.pop();
    [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(function (d) {
      var a = c[0] + d[0], b = c[1] + d[1], key = a + ',' + b;
      if (seen[key] || !Walk.standable(plan, a * S, b * S, low)) return;
      seen[key] = 1; q.push([a, b]);
    });
  }
  return function (x, z) {
    for (var dx = -2; dx <= 2; dx++) for (var dz = -2; dz <= 2; dz++) if (seen[(Math.round(x / S) + dx) + ',' + (Math.round(z / S) + dz)]) return true;
    return false;
  };
}
var UP = BACK.slice(0, 5), miss = [], lowMiss = [], consoleMiss = [];
decks.slice(0, 24).forEach(function (p, n) {
  var up = flood(p, p.spawn, false), down = flood(p, p.spawn, true);
  var at = function (r) { return r.pit ? [r.x0 + 1.5, r.z0 + 1.2] : r.id === 'datacenter' ? [r.x0 + 1.5, r.z0 + 3] : [(r.x0 + r.x1) / 2, (r.z0 + r.z1) / 2]; };
  UP.forEach(function (id) { var a = at(room(p, id)); if (!up(a[0], a[1])) miss.push(n + ' ' + id); });
  ['crawl-n', 'crawl-w'].forEach(function (id) { var a = at(room(p, id)); if (up(a[0], a[1]) || !down(a[0], a[1])) lowMiss.push(n + ' ' + id); });
  ['reactorctl', 'admin'].forEach(function (k) { var it = item(p, k); if (!up(it.x, it.z)) consoleMiss.push(n + ' ' + k); });
});
check('from your berth, on your feet, to every room but the crawl', !miss.length, miss.slice(0, 4).join('; '));
check('the crawl is ground for a crouched walker and nobody else', !lowMiss.length, lowMiss.slice(0, 4).join('; '));
check('and up to both consoles', !consoleMiss.length, consoleMiss.slice(0, 4).join('; '));
(function () {
  var p = decks[0], pub = p.doors.filter(function (d) { return d.word; }), low = p.doors.filter(function (d) { return d.low; });
  check('two ways in from the public deck, three low doors on the crawl', pub.length === 2 && low.length === 3);
  var rc = item(p, 'reactorctl'), ad = item(p, 'admin');
  check('either way in will do for both rooms', pub.every(function (d) { var f = flood(p, p.spawn, false, [d]); return f(rc.x, rc.z) && f(ad.x, ad.z); }));
  /* Shut each room's own door: the crawl still lets you out. */
  ['reactorhall', 'datacenter'].forEach(function (id) {
    var own = p.doors.filter(function (d) { return !d.low && (d.a === id || d.b === id); });
    var it = id === 'reactorhall' ? rc : ad;
    check('with its door shut, the ' + room(p, id).label.toLowerCase() + ' is left by the crawl', own.length === 1 && flood(p, it, true, own)(p.spawn.x, p.spawn.z) && !flood(p, it, false, own)(p.spawn.x, p.spawn.z));
  });
  /* Walk the crawl with the keys, end to end, and time it. */
  var w = Walk.start(p), d1 = room(p, 'crawl-n'), d2 = room(p, 'crawl-w'), t = 0;
  w.x = (d1.x0 + d1.x1) / 2; w.z = d1.z0 - 0.6; w.yaw = 0;
  Walk.step(w, { w: true }, 0.05);
  for (var k = 0; k < 40; k++) Walk.step(w, { w: true }, 0.05);
  check('upright, the hatch stops you and says why', w.z < d1.z0 && w.needCrouch === true, w.z.toFixed(2));
  while (w.z < (d2.z0 + d2.z1) / 2 && t < 60) { Walk.step(w, { w: true, crouch: true }, 0.05); t += 0.05; }
  w.yaw = -Math.PI / 2;
  var stood = false;
  while (w.x > d2.x0 - 0.6 && t < 60) { Walk.step(w, { w: true }, 0.05); t += 0.05; if (w.x < d2.x1 - 1 && w.x > d2.x0 + 1 && w.crouch < 0.9) stood = true; }
  check('crouched, you come out in the reactor hall', Walk.roomAt(p, w.x, w.z).id === 'reactorhall' && t < 60, t.toFixed(1) + ' s');
  check('and it keeps you down whether the key is held or not', !stood);
  check('the well is railed: you cannot stand over it', !Walk.standable(p, 12, room(p, 'reactorhall').pit[1] + 2) && !Walk.standable(p, 12, room(p, 'reactorhall').pit[1] - 0.2));
})();

console.log('--- the picture ---');
(function () {
  var bad = 0, floor = 0, p = decks[0], rx = room(p, 'reactorhall'), m = Walk.meshFor(p);
  Object.keys(p.dress).forEach(function (id) { p.dress[id].forEach(function (q) { q.pts.forEach(function (v) { if (!v.every(isFinite)) bad++; }); }); });
  check('every corner of every plate is a number', bad === 0);
  m.f.forEach(function (f) {
    var c = [0, 1, 2].map(function (k) { return (m.v[f[0]][k] + m.v[f[1]][k] + m.v[f[2]][k]) / 3; });
    if (Math.abs(c[1]) < 0.003 && Math.hypot(c[0] - (rx.pit[0] + rx.pit[2]) / 2, c[2] - (rx.pit[1] + rx.pit[3]) / 2) > 2 && c[0] > rx.pit[0] && c[0] < rx.pit[2] && c[2] > rx.pit[1] && c[2] < rx.pit[3]) floor++;
  });
  check('there is no floor over the reactor\'s well', floor === 0, floor);
  /* Cherenkov light is the same blue whoever owns the station. */
  function glow(q) {
    return q.dress.reactorhall.filter(function (x) { return x.lit && x.pts.every(function (v) { return v[1] < -1.4; }); }).map(function (x) { return x.col; });
  }
  var blue = glow(p);
  check('the core is lit blue under the water, and the same at all four liveries', blue.length > 200 && blue.every(function (c) {
    var h = parseInt(c.replace('!', '').slice(1), 16); return (h & 255) > (h >> 16 & 255);
  }) && LIV.every(function (l, k) { return glow(decks[k]).filter(function (c, i) { return c !== blue[i]; }).length === 0; }), blue.length);
  check('coolant pumps stand in the hall, and the hall is still walked round', p.dress && Walk.standable(p, rx.x1 - 3.2, rx.z0 + 10) && !Walk.standable(p, rx.x1 - 1.7, rx.z0 + 10.1));
  var most = 0, mostBack = 0;
  decks.slice(0, 12).forEach(function (q) {
    var tot = 0, bk = 0;
    Object.keys(q.dress).forEach(function (id) { tot += q.dress[id].length; if (BACK.indexOf(id) >= 0) bk += q.dress[id].length; });
    most = Math.max(most, tot); mostBack = Math.max(mostBack, bk);
  });
  check('the new rooms add under 5,000 plates to the deck\'s one mesh', mostBack < 5000, mostBack + ' of ' + most);
  check('in every room\'s own colours at all four liveries', LIV.every(function (l, k) { return decks[k].livery === l && decks[k].dress.reactorhall.length > 500 && decks[k].dress.datacenter.length > 300; }));
})();

console.log('--- the people ---');
var g = global.Galaxy.build('kawartha');
var star = g.stars.filter(function (s) { return s.name === 'Mirven'; })[0];
var sys = global.Gen.generateSystem(star.seed, { faction: g.factionById[star.factionId], allFactions: g.factions });
var ports = sys.ports.filter(function (p) { return p.market; });
var port = ports.filter(function (p) { return /Threshold/.test(p.name); })[0] || ports[0];
var t0 = 86400 * 3 + 7919;
(function () {
  var p = Walk.layout(port.id, { seed: 'kawartha', yard: true, ships: FLEET[2] });
  var sc = Npc.stationScene(p, port, sys, { t: t0, seed: 'kawartha' });
  var last = sc.people.slice(-2).map(function (q) { return q.staff; });
  check('a reactor engineer and the harbour master are on shift, last on the list', last.join() === 'Reactor engineer,Harbour master', last.join());
  check('each in their own room', Walk.roomAt(p, sc.people[sc.people.length - 2].x, sc.people[sc.people.length - 2].z).id === 'reactorhall' &&
        Walk.roomAt(p, sc.people[sc.people.length - 1].x, sc.people[sc.people.length - 1].z).id === 'datacenter');
  var rc = item(p, 'reactorctl'), ad = item(p, 'admin');
  var way = Npc.route(p, { x: ad.x, z: ad.z }, { x: rc.x, z: rc.z });
  check('walking from one to the other, they go by the service way', way.length > 3 && way.every(function (q) { var r = Walk.roomAt(p, q.x, q.z); return r && !r.low; }));
  /* Ten minutes of the deck's life: everybody stays on floor. */
  var off = 0, crawl = 0;
  for (var k = 0; k < 2400; k++) {
    Npc.update(sc, 0.25, { now: k * 0.25, t: t0 + k * 0.25, player: null, playerWalking: true });
    if (k % 20) continue;
    sc.people.forEach(function (q) { var r = Walk.roomAt(p, q.x, q.z); if (!r) off++; else if (r.low) crawl++; });
  }
  check('ten minutes on, nobody is off the deck or in the crawl', off === 0 && crawl === 0, off + ' off, ' + crawl + ' in the crawl');

  console.log('--- the consoles say what is so ---');
  var G = { t: t0, ship: { docked: port.id, name: 'Peregrine' }, here: star, wanted: {}, sabotage: {} };
  var cap = Sim.berthCapacity(port), occ = Sim.berthOccupants(port, sys, t0).length, b = C.berthsNow(G, port, sys, t0);
  check('berths taken is the timetable\'s count and you', b.cap === cap && b.taken === Math.min(cap, occ + 1), b.taken + ' of ' + b.cap);
  var rl = C.reactorLine(G, port, sys, t0);
  check('the reactor reads its load', rl.indexOf(cap + ' berths') > 0 && rl.indexOf(b.taken + ' with a ship') > 0, rl);
  check('it burns fissiles, as every station does, and says what the market has', port.market.reactor > 0 &&
        rl.indexOf('fissiles in store ' + Math.round(Eco.stock(port, 'fissile', t0)).toLocaleString('en-US') + ' t') > 0 && !/hydrogen|plasma/i.test(rl), rl);
  G.sabotage[star.id + ':' + port.id] = { until: t0 + 5.2 * 86400, port: port.id, t: t0 };
  check('holed by a torpedo, it says the berths are shut and for how long', /berths shut for 6 more days/.test(C.reactorLine(G, port, sys, t0)), C.reactorLine(G, port, sys, t0));
  G.sabotage = {};
  var pg = C.adminPages(G, port, sys, t0, sc.people), by = {};
  pg.forEach(function (x) { by[x.id] = x; console.log('         ' + x.title + ':  ' + x.text); });
  check('traffic, the market, the harbour master and the staff, as Astra listed them', by.traffic && by.market && by.harbour && by.staff);
  var nx = C.schedule(port, sys, t0).departures.filter(function (x) { return x.status !== 'AT ANCHOR'; })[0];
  check('the next out is the timetable\'s', !nx || by.traffic.text.indexOf(nx.name + ' for ' + nx.to) > 0);
  check('nothing owed, nothing said to be', /nothing outstanding/.test(by.harbour.text));
  G.wanted[port.faction] = 1200;
  check('a bounty here is on it', /1,200 credits outstanding/.test(C.adminPages(G, port, sys, t0, sc.people).filter(function (x) { return x.id === 'harbour'; })[0].text));
  G.wanted = {};
  var longest = '';
  ports.forEach(function (q) {
    for (var h = 0; h < 4; h++) {
      G.ship.docked = q.id;
      C.adminPages(G, q, sys, t0 + h * 21600, sc.people).map(function (x) { return x.title + ':  ' + x.text; }).concat(C.reactorLine(G, q, sys, t0 + h * 21600)).forEach(function (s) { if (s.length > longest.length) longest = s; });
    }
  });
  check('every page fits the one line it is said on', longest.length <= 128, longest.length + ': ' + longest);
})();

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
