/* fabfloor.test.js - the floor of a microchip fab, up in the hub
 * (2026-12-26, src/fabfloor.js).
 *
 *     node test/fabfloor.test.js
 *
 * The plan first, on its own: every room can be reached and left, nothing
 * lets you out through a wall however you push, and it costs no more to
 * draw than any other deck. Then the real game (headless-boot.js): the crew
 * lift from the berths' lobby and back, the weight on its panel, and floating
 * when you get there. */
'use strict';
var pass = 0, fail = 0;
function ok(c, m) { if (c) { pass++; console.log('ok   ' + m); } else { fail++; console.log('FAIL ' + m); } }
var H = require('./headless-boot.js'), W = global.window, G = H.G, FF = W.FabFloor;

/* ---- the plan ---------------------------------------------------------------- */
var LIVERIES = ['civ', 'navy', 'syn'], most = 0;
['s', 'm', 'l'].forEach(function (size) {
  LIVERIES.forEach(function (livery) {
    var P = FF.layout('port-' + size, { size: size, livery: livery }), name = size + ' ' + livery;
    P.ways.forEach(function (d) { d.open = 1; d.shut = false; });
    /* Flood it on a fine grid from the car. */
    var O = [P.spawn.x, P.spawn.y, P.spawn.z], Q = [O], seen = {}, rooms = {}, STEP = 0.4;
    function key(p) { return p.map(function (v, a) { return Math.round((v - O[a]) / STEP); }).join(); }
    seen[key(Q[0])] = 1;
    for (var i = 0; i < Q.length; i++) {
      var p = Q[i], c = FF.cellAt(P, p[0], p[1], p[2]);
      if (c) rooms[c.id] = 1;
      [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]].forEach(function (d) {
        var q = [p[0] + d[0] * STEP, p[1] + d[1] * STEP, p[2] + d[2] * STEP], k = key(q);
        if (!seen[k] && FF.free(P, q[0], q[1], q[2])) { seen[k] = 1; Q.push(q); }
      });
    }
    var shut = P.cells.filter(function (r) { return !rooms[r.id]; }).map(function (r) { return r.id; });
    ok(!shut.length, name + ': every one of its ' + P.cells.length + ' rooms can be floated to from the lift (' + shut.join() + ')');
    var bad = P.items.filter(function (it) {
      if (it.silent) return false;
      /* Somewhere to be, with it in reach and in front of you. */
      return !Q.some(function (p) {
        var c = FF.cellAt(P, p[0], p[1], p[2]), d = [it.x - p[0], it.y - p[1], it.z - p[2]], L = Math.hypot(d[0], d[1], d[2]);
        return c && c.id === it.cell && L < 2.2 && L > 0.4;
      });
    });
    ok(!bad.length, name + ': everything to use can be reached (' + bad.map(function (b) { return b.kind; }).join() + ')');
    var m = FF.meshFor(P);
    most = Math.max(most, m.f.length);
  });
});
ok(most < 33000, 'the dearest of them is ' + most + ' triangles, under the 33,000 of a berth deck');
var A = JSON.stringify(FF.layout('x', { size: 'm' })), B = JSON.stringify(FF.layout('x', { size: 'm' }));
var walls = LIVERIES.map(function (l) { return FF.meshFor(FF.layout('x', { size: 'm', livery: l })).c.join().length + '|' + FF.layout('x', { size: 'm', livery: l }).dress.trunk[0].col; });
ok(walls[0] !== walls[1] && walls[1] !== walls[2] && walls[0] !== walls[2], 'a navy fab, a Syndicate one and a civilian one are painted differently');
var quiet = FF.layout('x', { size: 'l' }).cells.filter(function (c) { return !W.Sound.AMB[c.kind]; });
ok(!quiet.length, 'every room of it has its own sound (' + quiet.map(function (c) { return c.kind; }).join() + ')');
ok(A === B, 'the same port has the same floor every time');

/* ---- floating ------------------------------------------------------------------ */
var P = FF.layout('x', { size: 'm' });
P.ways.forEach(function (d) { d.open = 1; d.shut = false; });
var w = FF.start(P);
function put(x, y, z, yaw) { w.x = x; w.y = y; w.z = z; w.yaw = yaw || 0; w.pitch = 0; w.vx = w.vy = w.vz = 0; }
function run(keys, s) { for (var t = 0; t < s; t += 1 / 60) FF.step(w, keys, 1 / 60); }
var speed = function () { return Math.hypot(w.vx, w.vy, w.vz); };
put(0, 2, 0.5, 0);
run({ w: 1 }, 0.6);
ok(w.vz > 1.8 && w.vz < 3, 'off a wall you push away at a walk (' + w.vz.toFixed(2) + ' m/s)');
var z0 = w.z; run({}, 0.5);
ok(w.z - z0 > 0.3, 'and keep going with no key held (' + (w.z - z0).toFixed(2) + ' m in half a second)');
run({ x: 1 }, 4);
ok(speed() < 0.02, 'X stops you, wherever you are (' + speed().toFixed(3) + ' m/s)');
put(0, 2, 4.5, 0);
run({ ' ': 1 }, 0.6); ok(w.y > 2.05, 'Space is up'); run({ x: 1 }, 2);
var y1 = w.y; run({ crouch: 1 }, 0.6); ok(w.y < y1, 'Ctrl or C is down');
/* Pushed about at random for ten minutes, never through a wall. */
var rnd = 7, out = 0, stuck = 0;
function r() { rnd = (rnd * 16807) % 2147483647; return rnd / 2147483647; }
put(0, 2, 4.5, 0);
for (var i = 0; i < 1200; i++) {
  w.yaw = r() * 6.283; w.pitch = (r() - 0.5) * 3;
  var k = { w: r() < 0.7, s: r() < 0.1, a: r() < 0.3, d: r() < 0.3, ' ': r() < 0.3, crouch: r() < 0.3, shift: r() < 0.5 };
  for (var j = 0; j < 5; j++) { FF.step(w, k, 0.1); if (!FF.free(P, w.x, w.y, w.z)) out++; }
}
ok(!out, 'ten minutes of being thrown about never puts you in a wall or out of the station (' + out + ')');
/* From a dead stop in the middle of the largest room you can still get to a wall. */
var far = 0;
for (var gz = 19; gz < 65; gz += 0.5) for (var gx = -2; gx <= 2; gx += 0.25) for (var gy = 0.5; gy < 4.6; gy += 0.25) far = Math.max(far, FF.nearest(P, gx, gy, gz));
ok(far <= FF.REACH, 'anywhere in the trunk there is something in reach (' + far.toFixed(2) + ' m at most)');
P.cells.forEach(function (c) {
  put((c.x0 + c.x1) / 2, (c.y0 + c.y1) / 2, (c.z0 + c.z1) / 2);
  if (!FF.free(P, w.x, w.y, w.z)) return;
  run({ w: 1 }, 14);
  if (speed() > 0.3 && FF.free(P, w.x, w.y, w.z) && FF.nearest(P, w.x, w.y, w.z) > 1.6) stuck++;
});
ok(!stuck, 'and from a dead stop in the middle of any room you can always reach something to push on');

/* And with the keys alone, the doors working as they do in the game: out of
 * the car, in through the gowning and the shower, along the trunk, up into
 * a workroom and back by the service way. */
P = FF.layout('x', { size: 'm' });
w = FF.start(P);
var secs0 = 0;
function to(x, y, z) {
  for (var n = 0; n < 600; n++) {
    if (Math.hypot(x - w.x, y - w.y, z - w.z) < 0.5) return true;
    w.yaw = Math.atan2(x - w.x, z - w.z); w.pitch = Math.atan2(y - w.y, Math.hypot(x - w.x, z - w.z));
    FF.step(w, { w: true, shift: true }, 0.05); FF.updateDoors(P, w, 0.05, null, false); secs0 += 0.05;
  }
  return false;
}
var legs = [[0, 1.6, 4.5], [0, 1.4, 8], [0, 1.3, 12], [0, 1.3, 17], [0.6, 2.6, 21], [0, 2.5, 42], [0, 6.5, 42], [0, 9, 36.5], [0, 9, 28]];
ok(legs.every(function (l) { return to(l[0], l[1], l[2]); }) && FF.cellAt(P, w.x, w.y, w.z).id === 'stores', 'from the car to the exposing room and back through a service way on the keys alone, in ' + Math.round(secs0) + ' s');

/* ---- who and what moves in it ---------------------------------------------------- */
['s', 'm', 'l'].forEach(function (size) {
  var P = FF.layout('port-' + size, { size: size }), D = P.ways.filter(function (d) { return d.slide; }), bad = [], n = 0;
  D.forEach(function (d) { d.open = 1; d.shut = false; });
  ok(P.posts.length === P.cells.filter(function (c) { return !/^fab(lift|head|lock|shower|trunk|pass)$/.test(c.kind); }).length, size + ': somebody can work in every workroom');
  P.posts.forEach(function (a) { P.posts.forEach(function (b) {
    if (a === b) return;
    var path = FF.staffPath(P, a, b);
    n++;
    if (!path) { bad.push(a.cell + ' to ' + b.cell + ': no way'); return; }
    for (var i = 0; i + 1 < path.length; i++) for (var k = 0; k <= 20; k++) {
      var u = k / 20, q = ['x', 'y', 'z'].map(function (c) { return path[i][c] + (path[i + 1][c] - path[i][c]) * u; });
      if (!FF.free(P, q[0], q[1], q[2])) { bad.push(a.cell + ' to ' + b.cell + ' at ' + q.map(function (v) { return v.toFixed(1); }).join()); return; }
    }
  }); });
  ok(!bad.length, size + ': all ' + n + ' ways between two posts are clear the whole way (' + bad.length + ' not: ' + bad.slice(0, 3).join('; ') + ')');
  var sc = FF.staffScene(P, { seed: 'kawartha' }), moved = {}, lost = 0;
  D.forEach(function (d) { d.open = 0; d.shut = true; });
  for (var t = 0; t < 1800; t += 0.1) {
    var hold = W.Npc.update(sc, 0.1, { now: t });
    FF.updateDoors(P, null, 0.1, hold, false);
    sc.people.forEach(function (p) {
      var at = FF.cellAt(P, p.x + Math.sin(p.yaw) * Math.sin(p.tilt) * 0.95, p.y + Math.cos(p.tilt) * 0.95, p.z + Math.cos(p.yaw) * Math.sin(p.tilt) * 0.95);
      if (!at) lost++; else (moved[p.id] = moved[p.id] || {})[at.id] = 1;
    });
  }
  ok(!lost && sc.people.every(function (p) { return Object.keys(moved[p.id]).length > 3; }), size + ': in half an hour all ' + sc.people.length + ' of the people get about, and none leaves the rooms (' + lost + ')');
});
var pods = FF.podsAt(P, 1000), pods2 = FF.podsAt(P, 1000);
ok(pods.join() === pods2.join() && pods.length > 3 && pods.every(function (z) { return z >= 18 && z <= P.end; }), 'the wafers\' pods are where the clock says, along the trunk');

/* ---- the ride ------------------------------------------------------------------- */
ok(FF.rideAt(0) === 0 && FF.rideAt(FF.RIDE_S) === 1, 'the ride runs from the berths to the hub');
var km = [1.3, 6.7].map(FF.runKm), secs = km.map(FF.realSeconds);
ok(FF.RIDE_S <= 8 && secs[0] > 30 && secs[1] < 300, 'it takes ' + FF.RIDE_S + ' s of yours; a real lift\'s ' + Math.round(secs[0]) + ' to ' + Math.round(secs[1]) + ' s is what the panel says');

/* ---- weight, on the way ------------------------------------------------------------- */
/* It grows with how far you are from the hub, as a turning station's does. */
var law = 0;
for (i = 0; i <= 100; i++) law = Math.max(law, Math.abs(FF.weightAt(i / 100) - (1 - i / 100)));
ok(law < 1e-12, 'your weight grows evenly from none at the hub to 1 g at the berths');
km.forEach(function (K) {
  var most = 0, least = 9, step = 0, was = null;
  for (var h = 0; h <= 1.00001; h += 0.0005) { var g = FF.feltAt(K, h); most = Math.max(most, g); least = Math.min(least, g); if (was !== null) step = Math.max(step, Math.abs(g - was)); was = g; }
  ok(FF.feltAt(K, 0) === 1 && Math.abs(FF.feltAt(K, 1)) < 1e-9 && most < 1.13 && least > -0.06 && step < 0.012,
     K.toFixed(1) + ' km: the lift\'s own start and stop press ' + (most - 1).toFixed(2) + ' g at the berths and lift you ' + (-least).toFixed(2) + ' g at the hub, with no jerk');
});
/* Ridden, both ways, at three frame rates and with hands off and on. */
function rideOnce(K, up, hz, from, keysAt) {
  var P = FF.layout('x', { size: 'm' }), w = FF.start(P), o = { out: 0, hit: 0, top: 0, floor: 0 };
  if (from) { w.x = from[0]; w.y = from[1]; w.z = from[2]; }
  for (var t = up ? FF.RIDE_IN : 0; t < FF.RIDE_S; t += 1 / hz) {
    var s = FF.rideAt(t), h = up ? s : 1 - s, v0 = w.vy;
    FF.ride(w, keysAt ? keysAt(t, h) : {}, 1 / hz, FF.feltAt(K, h));
    var c = FF.cellAt(P, w.x, w.y, w.z);
    if (!c || c.id !== 'lift' || !FF.free(P, w.x, w.y, w.z)) o.out++;
    if (v0 < -0.05 && w.vy === 0) o.hit = Math.max(o.hit, -v0);
    if (h > 0.2 && h < 0.4) o.top = Math.max(o.top, w.y);
  }
  o.w = w;
  return o;
}
var EYE = 1.65, lost = 0, hard = 0, off = [], feet = 0;
km.forEach(function (K) {
  [20, 60, 144].forEach(function (hz) {
    var u = rideOnce(K, true, hz);
    lost += u.out; off.push(u.w.y - EYE);
    [[5.4, 1.65, 4.5], [4.4, 2.6, 3.4], [6.6, 0.4, 5.6], [5.5, 2.67, 4.5]].forEach(function (p) {
      var d = rideOnce(K, false, hz, p);
      lost += d.out; hard = Math.max(hard, d.hit); feet = Math.max(feet, Math.abs(d.w.y - EYE));
    });
  });
});
ok(Math.min.apply(0, off) > -0.01 && Math.max.apply(0, off) < 0.3 && off[5] > 0.01, 'going up, you stand until there is nothing to stand with, and at a big one your feet leave the floor as it stops (' + off.map(function (v) { return v.toFixed(2); }).join(' ') + ' m)');
ok(feet < 1e-6 && hard < 3.5, 'going down, wherever you float in the car, you are set on your feet, at ' + hard.toFixed(1) + ' m/s at most');
var low = rideOnce(km[1], true, 60, null, function (t) { return { ' ': Math.floor(t * 2) % 2 === 0 }; });
ok(low.top > EYE + 0.2, 'a jump on the way goes ' + (low.top - EYE).toFixed(2) + ' m, more than the 0.25 of one at the berths');
var rnd = 7;
for (i = 0; i < 40; i++) lost += rideOnce(km[i % 2], i % 3 > 0, 30, null, function () {
  rnd = (rnd * 16807) % 2147483647;
  return { w: rnd & 1, s: rnd & 2, a: rnd & 4, d: rnd & 8, ' ': rnd & 16, crouch: rnd & 32, shift: rnd & 64 };
}).out;
ok(!lost, 'and nothing you press takes you out of the car');

/* ---- in the game ------------------------------------------------------------------ */
H.start('kawartha');
for (i = 0; i < 3; i++) H.frame(16);
var port = null, plain = null;
G.galaxy.stars.slice().sort(function (a, b) { return W.Galaxy.distance3(a, G.galaxy.home) - W.Galaxy.distance3(b, G.galaxy.home); }).slice(0, 80).some(function (st) {
  G.enterSystem(st);
  port = G.sys.ports.filter(function (p) { return p.market && p.market.role === 'fab'; })[0] || null;
  return port;
});
ok(!!port, 'a fab within eighty stars of home' + (port ? ': ' + port.name : ''));
if (port) {
  W.Sim.dockShip(G.ship, port, G.sys, G.t);
  G.viewMode = 'cockpit';
  G.startWalk();
  var deck = G.walk.plan, lift = deck.items.filter(function (it) { return it.kind === 'fablift'; });
  ok(lift.length === 1, 'the berths\' lobby has one way up to the fabs');
  /* Nothing else on the deck moved for it. */
  var lobby = W.Walk.roomAt(deck, lift[0].x, lift[0].z);
  ok(lobby && /lift/.test(lobby.kind), 'it is in the lobby of the ships\' own lifts');
  G.walk.x = lift[0].arrive.x; G.walk.z = lift[0].z - 1.3; G.walk.yaw = 0;
  H.frame(16);
  ok(G.walk.near && G.walk.near.kind === 'fablift', 'facing it, E offers it');
  H.key('e');
  ok(G.walk.ride && G.walk.ride.kind === 'fablift' && G.walk.ride.up, 'and takes you up');
  H.boxes = true;
  var said = [], w0 = null, t = 0, over = [];
  while (G.walk.ride && t < 20) {
    H.texts = []; H.textBoxes = [];
    H.frame(50); t += 0.05;
    H.texts.forEach(function (s) { var m = /^Weight\s+([\d.]+) g/.exec(s); if (m) said.push(+m[1]); });
    if (Math.abs(t - 3.5) < 0.03) {
      var mine = H.textBoxes.filter(function (b) { return /^Weight|^Run |above the berths/.test(b.s); });
      mine.forEach(function (a) { H.textBoxes.forEach(function (b) { if (a !== b && a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1) over.push(a.s + ' / ' + b.s); }); });
      ok(mine.length === 3, 'the car\'s panel says how high, how heavy and how far');
    }
  }
  H.boxes = false;
  ok(!over.length, 'with nothing written over it (' + over.join('; ') + ')');
  ok(Math.abs(t - FF.RIDE_S) < 0.2, 'the ride is ' + t.toFixed(1) + ' s');
  ok(said.length > 40 && said[0] > 0.98 && Math.max.apply(0, said) < 1.13 && said[said.length - 1] < 0.02 &&
     said.slice(said.indexOf(Math.max.apply(0, said))).every(function (v, i, a) { return !i || v <= a[i - 1]; }), 'your weight goes from 1 g, and the push of starting, to none on the way');
  var up = G.walk;
  ok(up.plan.fab && up.plan.portId === port.id && W.Walk.roomOf(up).id === 'lift', 'and you are in the car, at the fabs');
  for (i = 0; i < 40; i++) H.frame(50);
  ok(up.plan.car.open === 1 && !up.plan.car.shut, 'its door opens');
  for (i = 0; i < 60; i++) { G.keys = { w: true }; H.frame(50); }
  ok(W.Walk.roomOf(up).id === 'head', 'and the walking keys float you out of it');
  /* The control room's console reads the port's own shelves. */
  var con = up.plan.items.filter(function (i) { return i.kind === 'fabconsole'; })[0];
  up.x = con.x + 1.2; up.y = 1.8; up.z = con.z; up.vx = up.vy = up.vz = 0; up.yaw = -Math.PI / 2; up.pitch = -0.2;
  H.frame(16);
  ok(up.near && up.near.kind === 'fabconsole', 'the control room\'s console can be used');
  H.key('e'); H.texts = []; H.frame(16);
  var pct = Math.round(W.Economy.stock(port, 'chips', G.t) / port.market.rows.chips.cap * 100);
  ok(H.texts.some(function (s) { return s.indexOf('Chips in store ' + pct + '%') >= 0; }), 'and says what is on the shelves (chips ' + pct + '%)');
  ok(W.Npc.lastScene && W.Npc.lastScene.fab && W.Npc.lastScene.people.length > 2, 'there are people at work up here');
  /* E on the car's panel goes down again, to where you came from. */
  up.x = 5.6; up.y = 1.6; up.z = 4.5; up.vx = up.vy = up.vz = 0; up.yaw = Math.PI / 2; up.pitch = 0;
  H.frame(16);
  ok(up.near && up.near.kind === 'fablift', 'the car\'s own panel offers the way down');
  H.key('e');
  t = 0;
  while (G.walk.ride && t < 20) { H.frame(50); t += 0.05; }
  ok(!G.walk.plan.fab && G.walk.plan.portId === port.id && W.Walk.roomAt(G.walk.plan, G.walk.x, G.walk.z).kind === lobby.kind, 'and puts you back in the lobby');
  ok(G.walk.dy === 0 && G.walk.y === undefined, 'on your feet');
  /* Every other port's deck is as it was: no lift where there are no fabs. */
  plain = G.sys.ports.filter(function (p) { return p !== port && !p.surface && !p.seaPlatform; })[0];
  if (plain) {
    W.Sim.dockShip(G.ship, plain, G.sys, G.t);
    G.startWalk();
    ok(!G.walk.plan.items.some(function (it) { return it.kind === 'fablift'; }), 'a port with no fabs has no such lift (' + plain.name + ')');
  }
}

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
