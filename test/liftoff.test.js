/* liftoff.test.js - she leaves the ground from where she stands (2026-12-24).
 *
 * Filming the 1.9.0-a video a ship leaving a ground port jumped thirty
 * metres in one frame. Sim.liftOff put her there: +0.03 km along her up, in
 * the frame she lifted, at every pad, on open ground and off a rock. The
 * suites asked which WAY she went ("straight up": she did) and never how
 * far in one go.
 *
 * In the whole game, a frame at a time: one port of every site model in the
 * first systems of kawartha, small hulls and big, and the sea platforms -
 * where the same look found two more. She was told she was "on the pad" 36 m
 * over the deck (57 on a large pad), and a hop that settled back went
 * through the deck into the sea.
 *
 *     node test/liftoff.test.js
 */
'use strict';
var H = require('./headless-boot.js');
H.lazy = true;   // frames nobody reads are not drawn: measured for this file, see headless-boot.js (2026-12-29)
var G = H.G, V = global.V, Sim = global.Sim, Gen = global.Gen, Render = global.Render, Combat = global.Combat;
var pass = 0, fail = 0;
function check(n, c, d) {
  if (c) { pass++; console.log('  ok   ' + n + (d ? '   ' + d : '')); }
  else { fail++; console.log('  FAIL  ' + n + (d ? '   ' + d : '')); }
}
H.start(); G.tutorial = null;
for (var i = 0; i < 3; i++) H.frame(16);

/* Where she is off the port's own ground, in metres. The world goes some
 * hundreds of metres in a frame; in this frame a ship standing still is. */
function at(p) {
  var gb = Sim.groundBasis(p, G.sys, G.t), r = V.sub(G.ship.pos, gb.entrance.pos);
  return { e: V.dot(r, gb.east) * 1000, n: V.dot(r, gb.north) * 1000, u: V.dot(r, gb.up) * 1000 };
}
function m(x) { return x.toFixed(2); }
function become(id) {
  var s = G.ship;
  s.hullId = id; s.fit = null; s.turret = null; s._deck = null; s._cockpit = null;
  Combat.initShip(s); Sim.refreshShip(s);
}
function clean(p) {
  var s = G.ship;
  ['arrival', 'departed', 'padHold', 'landedOn', 'landedAt', 'launchOk', 'docked', 'drive'].forEach(function (k) { s[k] = null; });
  s.landed = false; s.crashed = false; s.cleared = {}; s.cleared[p.id] = true;
  G.wanted = {}; G.keys = {}; G.walk = null; G.market = null; G.aboard = null; G.dockTarget = null;
  G.viewMode = 'cockpit'; G.flightMode = 'ship'; G.warpIndex = 0;
}
/* Stood on the pad where the car would leave her (Sim.padSpotOf), without
 * riding it: the ride is transfer.test.js's and portleave.test.js's. */
function stand(p) {
  var s = G.ship;
  clean(p);
  Sim.dockShip(s, p, G.sys, G.t);
  var b = s.dockOffset.berth;
  var top = Sim.shipArrivalPose(s, p, G.sys, G.t, b, 0), gb = Sim.groundBasis(p, G.sys, G.t);
  var h = V.sub(top.pos, gb.entrance.pos), hand = { e: V.dot(h, gb.east), n: V.dot(h, gb.north), u: V.dot(h, gb.up) };
  var spot = Sim.padSpotOf(s, p, G.sys, G.t, b, hand);
  s.docked = null; s.dockOffset = null;
  /* Her clearance to land is spent, as docking spends it: with one in hand
   * the pad is hers to come back down to, and takes her in the next frame. */
  s.cleared = {};
  Sim.setDownOnPad(s, p, G.sys, G.t, spot.e, spot.n, null, spot.u);
  H.frame(16);
}
/* R held until she is off, then `more` frames. The most she moved in any one
 * frame, up and along the ground, from the last frame on her gear. */
function lift(p, more) {
  var s = G.ship, was = at(p), out = { off: false, step: 0, side: 0, first: null };
  G.keys.r = true;
  for (var f = 0; f < 700 && !out.off; f++) {
    was = at(p); H.frame(16);
    out.off = !s.landed;
  }
  for (f = 0; f <= more && out.off; f++) {
    var now = at(p), side = Math.hypot(now.e - was.e, now.n - was.n);
    if (out.first === null) out.first = now.u - was.u;
    out.step = Math.max(out.step, Math.abs(now.u - was.u)); out.side = Math.max(out.side, side);
    was = now;
    if (f < more) H.frame(16);
  }
  G.keys.r = false;
  out.at = was;
  return out;
}

console.log('--- one frame, at every kind of port ---');
var seen = {}, kinds = [], sea = null;
G.galaxy.stars.slice(0, 45).forEach(function (st) {
  var sys = Gen.generateSystem(st.seed, global.Galaxy.systemOpts(G.galaxy, st));
  (sys.pads || []).forEach(function (p) {
    if (!p.parentBody || !p.docking) return;
    var id = p.seaPlatform ? 'sea platform' : (Render.portModelFor(p) || 'procedural ' + Render.portRole(p));
    if (seen[id]) return;
    seen[id] = true;
    var k = { id: id, st: st, pid: p.id };
    kinds.push(k);
    if (p.seaPlatform) sea = k;
  });
});
/* 0.1 m in 16 ms is 6 m/s: the walking pace she leaves at and a few frames
 * of a courier's drive. */
var MOST = 0.1;
var rows = [];
kinds.forEach(function (k, n) {
  G.enterSystem(k.st, { fresh: true });
  var p = G.sys.byId[k.pid], model = Render.portModelFor(p);
  if (model && global.PortGeo && global.PortGeo.load) global.PortGeo.load(model);
  (k === sea ? ['talon', 'meridian'] : [['talon', 'meridian', 'tanker'][n % 3]]).forEach(function (hull) {
    become(hull);
    /* Every hull can beat every world here: what is asked is how she
     * leaves, not whether she can. */
    G.ship.maxAccel = Math.max(G.ship.maxAccel || 0, 2 * Sim.surfaceG(p.parentBody));
    G.ship.throttle = 1;
    stand(p);
    var stood = G.ship.landed, r = lift(p, 6);
    /* And on up for two seconds: at some of these the timetable has a ship
     * standing up through the very pad (dockPose), and she must be out of
     * the way by now (holdPads; padwait.test.js). */
    var u0 = r.at.u;
    G.keys.r = true; r.shoved = 0;
    for (var f = 0, was = r.at; f < 120 && r.off; f++) { H.frame(16); var now = at(p); r.shoved = Math.max(r.shoved, was.u - now.u, Math.hypot(now.e - was.e, now.n - was.n)); was = now; }
    G.keys.r = false; r.rose = was.u - u0;
    r.id = k.id + '/' + hull; r.stood = stood; r.flying = !G.ship.landed && !G.ship.crashed && !G.ship.arrival && !G.ship.docked;
    rows.push(r);
  });
});
function bad(f) { return rows.filter(function (r) { return !f(r); }).map(function (r) { return r.id + ' ' + m(r.step) + ' m'; }).join(', '); }
function most(k) { return rows.reduce(function (a, r) { return Math.max(a, r[k]); }, 0); }
check('ports of every shape were tried, a sea platform among them', kinds.length >= 20 && !!sea, kinds.length + ' kinds, ' + rows.length + ' lift-offs');
check('she stood on each pad and R took her off it', rows.every(function (r) { return r.stood && r.off; }), bad(function (r) { return r.stood && r.off; }));
check('in the frame she lifts she moves no more than a frame of flying', rows.every(function (r) { return r.first > 0 && r.first < MOST; }),
      'the most, ' + m(most('first')) + ' m; ' + bad(function (r) { return r.first > 0 && r.first < MOST; }));
check('nor in any of the next six', rows.every(function (r) { return r.step < MOST; }), 'the most, ' + m(most('step')) + ' m');
check('and never sideways', rows.every(function (r) { return r.side < 0.02; }), 'the most, ' + m(most('side')) + ' m');
check('the ground she left does not take her back', rows.every(function (r) { return r.flying; }), bad(function (r) { return r.flying; }));

check('and nothing over the pad stops her or knocks her aside', rows.every(function (r) { return r.rose > 10 && r.shoved < 0.05; }),
      'the least she rose in two seconds, ' + m(rows.reduce(function (a, r) { return Math.min(a, r.rose); }, 1e9)) + ' m; ' + bad(function (r) { return r.rose > 10 && r.shoved < 0.05; }));

console.log('--- a sea platform: on its deck, and back on its deck ---');
G.enterSystem(sea.st, { fresh: true }); become('talon');
var rig = G.sys.byId[sea.pid], s = G.ship;
[0, 1].forEach(function (berth) {
  clean(rig);
  Sim.dockShip(s, rig, G.sys, G.t, berth);
  var inBerth = at(rig);
  s.docked = rig.id; H.frame(16);
  Sim.undockShip(s, G.sys, G.t, 0.003, { transfer: true });
  for (var f = 0; f < 4000 && (s.arrival || s.padHold); f++) H.frame(50);
  H.frame(16);
  var on = at(rig), name = Gen.seaPad(berth).large ? 'large pad' : 'ordinary pad';
  check(name + ': the car sets her down on the deck she was berthed on, not over it',
        s.landed && !s.crashed && Math.abs(on.u - inBerth.u) < 0.1 && Math.hypot(on.e - inBerth.e, on.n - inBerth.n) < 0.5,
        'berthed at ' + m(inBerth.u) + ' m, set down at ' + m(on.u));
  var hull0 = s.hullHp, up = lift(rig, 10);
  for (f = 0; f < 1500 && !(s.landed || s.crashed || s.docked); f++) H.frame(16);
  H.frame(16);
  var back = at(rig);
  check(name + ': let go a moment after lifting, she comes down on the deck, not through it',
        up.off && s.landed && !s.crashed && s.hullHp === hull0 && Math.abs(back.u - on.u) < 0.1,
        m(on.u) + ' -> ' + m(up.at.u) + ' -> ' + m(back.u) + ' m, hull ' + s.hullHp);
});

console.log('\n' + pass + ' passed, ' + fail + ' failed');
if (fail) process.exit(1);
