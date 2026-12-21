/* portleave.test.js - leaving a ground port, in the whole game (2026-12-16).
 *
 * Astra, user_bugs_found.txt: "we still have a bug where you aren't able to
 * take off vertically, nor does the auto-docking thing place you back on
 * the launch pad after being taken inside." Measured at Harrow Deep
 * (kawartha, Mirven II, 7.8 m/s²) before the fix:
 *
 *   - U on the MARKET screen undocked by its own call to Sim.undockShip:
 *     no launch clearance asked, no transfer, the old instant launch that
 *     stands her at the foot of the shaft 585 m down. Five seconds later
 *     she was a wreck on Mirven II at 26 m/s.
 *   - The pad hold let go on any of eight keys. Nose to the sky, R (the
 *     key every ground message calls "straight up") is sideways: she fell
 *     the 145 m the hold had her at and hit at 125 m/s. Q and E turn her
 *     and push nothing, and let her drop just the same.
 *
 *   - And the transfer never put her on the pad at all: it carried her up
 *     past it into that hold, 145 m over Harrow Deep. Astra chose
 *     (2026-12-16) that it sets her down on the launch pad, level on her
 *     gear, where R starts the drive and lifts her straight up. A portal
 *     with no pad (a mountain face, a runway's end) keeps the hold.
 *
 * transfer.test.js pins the rail itself at every kind of site; this pins
 * what the pilot's keys do with it, in the whole game.
 *
 *     node test/portleave.test.js
 */
'use strict';
var H = require('./headless-boot.js');
var G = H.G, V = global.V, Sim = global.Sim, Combat = global.Combat;
var pass = 0, fail = 0;
function check(n, c, d) {
  if (c) { pass++; console.log('  ok   ' + n + (d ? '   ' + d : '')); }
  else { fail++; console.log('  FAIL  ' + n + (d ? '   ' + d : '')); }
}
H.start(); G.tutorial = null;
for (var i = 0; i < 5; i++) H.frame(16);
var s = G.ship;
function said() { return G.message || ''; }
/* The heaviest ground port in the system: the one where a drop costs most. */
var port = G.sys.bodies.filter(function (b) { return b.surface && !b.seaPlatform && b.parentBody; })
  .sort(function (a, b) { return Sim.surfaceG(b.parentBody) - Sim.surfaceG(a.parentBody); })[0];
var world = port.parentBody;
function alt() { return (V.len(V.sub(s.pos, Sim.bodyPosition(world, G.sys, G.t))) - world.radius) * 1000; }
function frames(n) { for (var k = 0; k < n; k++) H.frame(16); }
function dockHere() {
  if (s.docked) Sim.undockShip(s, G.sys, G.t, 0.003);
  s.arrival = null; s.departed = null; s.padHold = null; s.landed = false; s.landedOn = null; s.landedAt = null; s.crashed = false;
  s.launchOk = null; G.market = null; G.keys = {};
  /* Cleared in, as a pilot would be: put in a berth uninvited is a
   * trespass, and the launch after it is refused as wanted. */
  s.cleared = s.cleared || {}; s.cleared[port.id] = true;
  Sim.dockShip(s, port, G.sys, G.t);
  G.dockTarget = null; G.aboard = null; G.walk = null; G.viewMode = 'cockpit'; G.warpIndex = 0; G.flightMode = 'ship';
  frames(3);
}
/* Up the rail to wherever it hands her over. */
function rideOut() { for (var k = 0; k < 60 * 90 && s.arrival; k++) H.frame(16); }
console.log('port: ' + port.name + ' on ' + world.name + ', ' + (Sim.surfaceG(world) * 1000).toFixed(2) + ' m/s²');

console.log('--- U on the market screen goes out the way the flight U does ---');
dockHere();
G.market = { port: port, sel: 0 };
H.key('u');
check('without launch clearance the doors stay shut', s.docked === port.id && !s.arrival && /doors are shut/i.test(said()), said());
check('and the market stays open to read it', !!G.market);
Combat.requestLaunch(G, port, null);
H.key('u');
check('with it, U on the market starts the transfer to the exit pad', !s.docked && !!(s.arrival && s.arrival.reverse), said());
check('and puts the market away', !G.market);
rideOut();
check('the car brings her out above the ground, not into the shaft', !s.arrival && alt() > 0 && !s.crashed, alt().toFixed(0) + ' m');

console.log('--- the transfer sets her down on the launch pad, and R lifts her ---');
/* Astra chose this on 2026-12-16: on the pad, level on her gear, drive
 * cold, R to start and R to lift - as off open ground and a rock's pad.
 * Every port in this system is a shed, and every shed has a pad. */
dockHere();
Combat.requestLaunch(G, port, null);
H.key('u');
rideOut();
var up0 = V.norm(V.sub(s.pos, Sim.bodyPosition(world, G.sys, G.t)));
var gb0 = Sim.groundBasis(port, G.sys, G.t), off0 = V.sub(s.pos, gb0.entrance.pos);
check('she is set down on the pad, not left in the air', s.landed && !s.crashed && s.landedAt && s.landedAt.pad === port.id,
      alt().toFixed(1) + ' m; ' + said());
check('standing level on her gear', V.dot(s.up, up0) > 0.99 && Math.abs(V.dot(s.fwd, up0)) < 0.05);
check('over the pad she rode up through', V.len(V.addScaled(off0, gb0.up, -V.dot(off0, gb0.up))) < 0.01 && alt() > 0 && alt() < 20,
      alt().toFixed(1) + ' m over the ground');
check('and told so, with the key that lifts her', /On the pad/.test(said()) && /\bR\b/.test(said()), said());
['w', 's', 'a', 'd', 'f', 'q', 'e'].forEach(function (k) {
  var a0 = alt();
  G.keys[k] = true; frames(60 * 3); G.keys[k] = false; frames(2);
  check(k.toUpperCase() + ' held 3 s leaves her standing on the pad', s.landed && !s.crashed && Math.abs(alt() - a0) < 0.5,
        a0.toFixed(1) + ' -> ' + alt().toFixed(1) + ' m; ' + said());
});
var t0 = G.t;
var aP = alt();
frames(60 * 30);
check('half a minute on the pad: still on it, the clock running', s.landed && Math.abs(alt() - aP) < 0.5 && G.t - t0 > 25,
      (G.t - t0).toFixed(1) + ' s of game time');
var a1 = alt(), liftedAt = -1;
G.keys['r'] = true;
for (var f1 = 0; f1 < 60 * 8; f1++) { H.frame(16); if (liftedAt < 0 && !s.landed) liftedAt = f1; }
G.keys['r'] = false;
check('R starts the drive and then lifts her straight up', !s.landed && !s.crashed && alt() > a1 + 100 && liftedAt > 60,
      'off the pad at ' + (liftedAt / 60).toFixed(1) + ' s, ' + a1.toFixed(0) + ' -> ' + alt().toFixed(0) + ' m');
frames(60 * 5);
check('and the pad does not take her back in', !s.docked && !s.arrival && !s.crashed, alt().toFixed(0) + ' m');

console.log('--- a hop off the pad comes down on the pad, not down the shaft ---');
/* Off the pad on R and let go: she falls back onto it. The pad was not
 * there - `departed` holds its catch off and the ground over a port is a
 * hole - so she fell through the shut doors and down the shaft, and the
 * ship was lost (Harrow Deep, 44 m and 42 m hops, before Sim.padReturn). */
dockHere();
Combat.requestLaunch(G, port, null);
H.key('u');
rideOut();
var aPad = alt(), hull0 = s.hullHp;
G.keys['r'] = true;
for (var f2 = 0; f2 < 60 * 8 && !(alt() > aPad + 30); f2++) H.frame(16);
G.keys['r'] = false;
var hopTop = alt();
for (f2 = 0; f2 < 60 * 40 && !(s.landed || s.docked || s.crashed); f2++) H.frame(16);
frames(2);
check('let go ' + (hopTop - aPad).toFixed(0) + ' m up, she comes down on the pad again',
      s.landed && !s.crashed && !s.docked && s.landedAt && s.landedAt.pad === port.id && Math.abs(alt() - aPad) < 0.5,
      alt().toFixed(1) + ' m (pad ' + aPad.toFixed(1) + '), hull ' + hull0.toFixed(0) + ' -> ' + s.hullHp.toFixed(0));
check('and told she is back on the pad, with the key that lifts her', /Back on the pad/.test(said()) && /\bR\b/.test(said()), said());
var a5 = alt();
G.keys['r'] = true; frames(60 * 8); G.keys['r'] = false;
check('and R lifts her off it again', !s.landed && !s.crashed && alt() > a5 + 100, a5.toFixed(0) + ' -> ' + alt().toFixed(0) + ' m');

console.log('--- off a portal, the hold lets go only on thrust that climbs ---');
/* A mountain or a runway portal has no pad: the transfer hands her over
 * held clear of the ground, nose to the sky (stepArrival; the models are
 * not loaded under this harness, so the hold is put on her the way
 * stepArrival puts it). */
dockHere();
Sim.undockShip(s, G.sys, G.t, 0.003); s.arrival = null;
s.padHold = { port: port.id, at: G.t, e: 0, n: 0, h0: 0.12 };
G.padHoldSaid = false;
frames(10);
check('held clear of the ground, nose to the sky', !!s.padHold && !s.crashed && alt() > 100 &&
      V.dot(s.fwd, V.norm(V.sub(s.pos, Sim.bodyPosition(world, G.sys, G.t)))) > 0.99, alt().toFixed(0) + ' m');
['r', 'f', 'a', 'd', 'q', 'e'].forEach(function (k) {
  var a0 = alt();
  G.keys[k] = true; frames(60 * 3); G.keys[k] = false; frames(2);
  check(k.toUpperCase() + ' held 3 s does not drop her', !s.crashed && alt() > a0 - 5 && !!s.padHold,
        a0.toFixed(0) + ' -> ' + alt().toFixed(0) + ' m, ' + (s.padHold ? 'held' : 'loose') + '; ' + said());
});
check('and the refusal says W is the key that climbs', /\bW climbs out\b/.test(said()), said());
/* Nobody at the stick for two minutes and more: still there. The hold let
 * go after 120 s, over the shaft, and she fell back down it and was lost. */
var a2 = alt();
frames(60 * 130);
check('an empty cockpit is still held after two minutes', !!s.padHold && !s.crashed && Math.abs(alt() - a2) < 5,
      a2.toFixed(0) + ' -> ' + alt().toFixed(0) + ' m');
/* The ORBITAL frame, where W is prograde - level with the ground here, the
 * frame that once flew a tutorial ship sideways into the pad at 178 m/s. */
G.flightMode = 'orbital';
var a3 = alt();
G.keys['w'] = true; frames(60 * 3); G.keys['w'] = false; frames(2);
check('in the orbital frame W does not drop her either', !!s.padHold && !s.crashed && alt() > a3 - 5, a3.toFixed(0) + ' -> ' + alt().toFixed(0) + ' m');
check('and the words name D, radial out, as the key that climbs there', /\bD climbs out\b/.test(said()), said());
G.flightMode = 'ship';
var a4 = alt();
G.keys['w'] = true; frames(60 * 8); G.keys['w'] = false;
check('W takes her up and away', !s.padHold && !s.landed && !s.crashed && alt() > a4 + 100,
      a4.toFixed(0) + ' -> ' + alt().toFixed(0) + ' m');

console.log('\n' + pass + ' passed, ' + fail + ' failed');
if (fail) process.exit(1);
