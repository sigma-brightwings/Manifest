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
 * transfer.test.js pins the rail itself; this pins what the pilot's keys
 * do with it.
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

console.log('--- the hold lets go only on thrust that climbs ---');
dockHere();
Combat.requestLaunch(G, port, null);
H.key('u');
rideOut();
var held = !!s.padHold || !!s.landed;
check('handed over held (or standing), not falling', held && !s.crashed, alt().toFixed(0) + ' m');
var nose = V.dot(s.fwd, V.norm(V.sub(s.pos, Sim.bodyPosition(world, G.sys, G.t))));
/* Whatever way she is handed over, each of these keys is one that does not
 * climb from that attitude, and none may drop her. */
var noClimb = nose > 0.6 ? ['r', 'f', 'a', 'd', 'q', 'e'] : ['w', 's', 'a', 'd', 'q', 'e', 'f'];
noClimb.forEach(function (k) {
  var a0 = alt();
  G.keys[k] = true; frames(60 * 3); G.keys[k] = false; frames(2);
  check(k.toUpperCase() + ' held 3 s does not drop her', !s.crashed && alt() > a0 - 5 && (!!s.padHold || !!s.landed),
        a0.toFixed(0) + ' -> ' + alt().toFixed(0) + ' m, ' + (s.padHold ? 'held' : s.landed ? 'standing' : 'loose') + '; ' + said());
});
check('and the refusal says which key climbs', /\b(W|R)\b.*(climb|lift)/i.test(said()), said());
/* Nobody at the stick for two minutes and more: still there. The hold let
 * go after 120 s, over the shaft, and she fell back down it and was lost. */
if (s.padHold) {
  var a2 = alt();
  frames(60 * 130);
  check('an empty cockpit is still held after two minutes', !!s.padHold && !s.crashed && Math.abs(alt() - a2) < 5,
        a2.toFixed(0) + ' -> ' + alt().toFixed(0) + ' m');
}
/* The ORBITAL frame, where W is prograde - level with the ground here, the
 * frame that once flew a tutorial ship sideways into the pad at 178 m/s. */
if (s.padHold) {
  G.flightMode = 'orbital';
  var a3 = alt();
  G.keys['w'] = true; frames(60 * 3); G.keys['w'] = false; frames(2);
  check('in the orbital frame W does not drop her either', !!s.padHold && !s.crashed && alt() > a3 - 5, a3.toFixed(0) + ' -> ' + alt().toFixed(0) + ' m');
  check('and the words name D, radial out, as the key that climbs there', /\bD climbs out\b/.test(said()), said());
  G.flightMode = 'ship';
}
var climbKey = nose > 0.6 ? 'w' : 'r';
var a1 = alt();
G.keys[climbKey] = true; frames(60 * 8); G.keys[climbKey] = false;
check(climbKey.toUpperCase() + ' takes her up and away', !s.padHold && !s.landed && !s.crashed && alt() > a1 + 100,
      a1.toFixed(0) + ' -> ' + alt().toFixed(0) + ' m');

console.log('\n' + pass + ' passed, ' + fail + ' failed');
if (fail) process.exit(1);
