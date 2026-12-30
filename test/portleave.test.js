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
 *     gear, where R starts the drive and lifts her straight up.
 *
 * The fix that went to master (2026-12-18, Sim.stepPadHold) has the car's
 * hold carry her down to the pad and land her there, at every site and
 * whatever keys are held. transfer.test.js pins that rail and that hold at
 * every kind of site, a ship and a system at a time; this pins what the
 * pilot's keys and the pilot's screen do with it, in the whole game - the
 * layer where the first two of the bugs above were (2026-12-20).
 *
 *     node test/portleave.test.js
 */
'use strict';
var H = require('./headless-boot.js');
H.lazy = true;   // frames nobody reads are not drawn: measured for this file, see headless-boot.js (2026-12-29)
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
/* Up the rail to where it hands her to the car's hold... */
function rideOut() { for (var k = 0; k < 60 * 90 && s.arrival; k++) H.frame(16); }
/* ...and the hold's own last metres, down onto the pad. */
function setDown() { for (var k = 0; k < 60 * 120 && s.padHold; k++) H.frame(16); frames(2); }
console.log('port: ' + port.name + ' on ' + world.name + ', ' + (Sim.surfaceG(world) * 1000).toFixed(2) + ' m/s²');

console.log('--- U on the market screen goes out the way the flight U does ---');
/* Since 2026-12-20 asking for the car is asking for launch (Astra:
 * "requesting to be taken to the launch bay also grants launch
 * clearance"): U no longer stops at shut doors and sends her to F4. A
 * port that will not have her leave still keeps her, and says why. */
dockHere();
G.market = { port: port, sel: 0 };
var wantedWas = G.wanted;
G.wanted = {}; G.wanted[port.faction || 'civil'] = 1e9;
H.key('u');
check('a wanted pilot\'s U on the market is refused in the port\'s words, still in her berth',
      s.docked === port.id && !s.arrival && !s.crashed && /DENIED/.test(said()), said());
G.wanted = wantedWas;
dockHere();
G.market = { port: port, sel: 0 };
check('docked, no launch clearance asked for', !Combat.launchCleared(G, port));
H.key('u');
check('U on the market asks for launch itself and starts the transfer to the exit pad', !s.docked && !!(s.arrival && s.arrival.reverse), said());
check('and puts the market away', !G.market);
rideOut();
check('the car brings her out above the ground, not into the shaft', !s.arrival && alt() > 0 && !s.crashed, alt().toFixed(0) + ' m');

console.log('--- the transfer sets her down on the launch pad, and R lifts her ---');
/* Astra chose this on 2026-12-16: on the pad, level on her gear, drive
 * cold, R to start and R to lift - as off open ground and a rock's pad. */
dockHere();
H.key('u');                       // the cockpit's U, nothing asked on F4 first
rideOut();
check('the rail ends in the car\'s hold, over the pad', !!s.padHold && !s.landed && !s.crashed && alt() > 0, alt().toFixed(0) + ' m');
/* THE KEYS THAT USED TO DROP HER. The old hold let go on any of them and
 * she fell; this one is the car's, and sets her down whatever is held. */
['w', 's', 'a', 'd', 'f', 'q', 'e', 'r'].forEach(function (k) {
  if (!s.padHold) return;
  var a0 = alt();
  G.keys[k] = true; frames(45); G.keys[k] = false; frames(2);
  check(k.toUpperCase() + ' held on the way down does not take her off the car',
        !s.crashed && (s.landed || (!!s.padHold && alt() < a0 + 0.5)),
        a0.toFixed(0) + ' -> ' + alt().toFixed(0) + ' m, ' + (s.padHold ? 'held' : s.landed ? 'down' : 'LOOSE'));
});
setDown();
var up0 = V.norm(V.sub(s.pos, Sim.bodyPosition(world, G.sys, G.t)));
var gb0 = Sim.groundBasis(port, G.sys, G.t), off0 = V.sub(s.pos, gb0.entrance.pos);
check('she is set down on the pad, not left in the air', s.landed && !s.crashed && s.landedAt && s.landedAt.pad === port.id,
      alt().toFixed(1) + ' m; ' + said());
check('standing level on her gear', V.dot(s.up, up0) > 0.99 && Math.abs(V.dot(s.fwd, up0)) < 0.05);
check('over the pad she rode up through', V.len(V.addScaled(off0, gb0.up, -V.dot(off0, gb0.up))) < 0.01 && alt() > 0 && alt() < 20,
      alt().toFixed(1) + ' m over the ground');
check('and told so, with the key that lifts her', /On the pad/.test(said()) && /\bR\b/.test(said()), said());
/* ON THE PAD'S OWN DECK, AND STILL THERE AFTER A LOAD (2026-12-21). The pad
 * is where the car stood her (Sim.padSpotOf; padspot.test.js has every
 * kind of site), which at this port is the shaft's lid, proud of the
 * ground - and a load settles a landed ship afresh (settleLanded), which
 * stood her at the world's radius whatever she was standing on. */
var aSet = alt(), deck0 = global.Gen.bayGeometry(port).lift * port.radius;
check('her gear is on the pad\'s deck, not sunk to the ground under it',
      s.landedAt && s.landedAt.padAt && Math.abs(s.landedAt.padAt.u - Sim.padStandKm(s) - deck0) < 0.001 && deck0 > 0.002,
      'feet ' + ((s.landedAt.padAt.u - Sim.padStandKm(s)) * 1000).toFixed(1) + ' m over the ground, the deck ' + (deck0 * 1000).toFixed(1));
s.settled = false; frames(3);
check('settled again, as after a load, she stands exactly where she stood', s.landed && s.settled && Math.abs(alt() - aSet) < 0.05,
      aSet.toFixed(2) + ' -> ' + alt().toFixed(2) + ' m');
check('in the SHIP frame, where R is up, the line sends her nowhere first', !/SHIP frame/.test(said()), said());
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
rideOut(); setDown();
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

console.log('--- standing on the pad, there is no path left on the screen ---');
/* The prediction stops being worked out once she is landed, and what it
 * last drew stayed where it was: an "impact in" mark counting down under a
 * hull already standing on her gear. A hop that falls back is the case
 * that plots one - a path into the ground - right before she lands. */
dockHere();
Combat.requestLaunch(G, port, null);
H.key('u');
rideOut(); setDown();
G.showPrediction = true;
var aPad2 = alt(), plotted = false;
G.keys['r'] = true;
for (var f3 = 0; f3 < 60 * 8 && !(alt() > aPad2 + 30); f3++) H.frame(16);
G.keys['r'] = false;
for (f3 = 0; f3 < 60 * 40 && !(s.landed || s.docked || s.crashed); f3++) { H.frame(16); if (G.trajectory) plotted = true; }
frames(5);
check('falling back, her path was plotted', plotted);
check('and down on the pad again it is gone', s.landed && !s.crashed && !G.trajectory,
      G.trajectory ? 'a path is still drawn' + (G.trajectory.impact ? ', with its impact mark' : '') : 'none');

console.log('--- what the port says while the car has her, and in the ORBITAL frame ---');
/* TWO SETS OF WORDS LEFT OVER FROM THE OLD HOLD (2026-12-21).
 *
 * Asked for cruise, a jump or the intercept assist in the car's last
 * metres, she was refused with "the pad is holding you - thrust to take
 * the stick": the old hold's way out, and since 2026-12-18 a key that does
 * nothing. A refusal that names a remedy has to name one that works.
 *
 * And "R lifts her straight up" is true in the SHIP frame only. The frame
 * is not reset by docking, and in ORBITAL R lifts her off the pad and is
 * then across her orbit: measured here with R held, 36 m up, 90 m sideways
 * in ten seconds, lost at 67 m/s. So the pad's line sends her to the SHIP
 * frame first, and a lift-off in ORBITAL says what R has just become.
 *
 * 2026-12-23, Astra's choice ("Lift-off switches to SHIP frame"): the
 * warning had to be read and acted on in the second she left the ground.
 * Lift-off changes the frame itself now, says so, and R held from the pad
 * in the ORBITAL frame takes her up like any other lift-off. */
dockHere();
H.key('u');
rideOut();
H.key('z');
check('asked to cruise in the car\'s last metres, the refusal says what is happening and names no key',
      !!s.padHold && /setting you down on the pad/.test(said()) && !/thrust/i.test(said()), said());
G.flightMode = 'orbital';
setDown();
check('set down in the ORBITAL frame, the pad\'s line says lift-off will switch to the SHIP frame, and asks for no key first',
      s.landed && /On the pad/.test(said()) && /lift-off switches to the SHIP frame/.test(said()) && !/first/.test(said()) && /\bR\b/.test(said()), said());
var aOrb = alt();
G.keys['r'] = true;
for (var f4 = 0; f4 < 60 * 8 && s.landed; f4++) H.frame(16);
var saidAtLift = said();
check('lift-off in it switches her to the SHIP frame, and says so with the key back',
      !s.landed && !s.crashed && G.flightMode === 'ship' && /SHIP frame/.test(saidAtLift) && /R is up/.test(saidAtLift) && /\/ for ORBITAL/.test(saidAtLift), saidAtLift);
/* The measurement that started this, run again: R held for 20 s. */
var gbO = Sim.groundBasis(port, G.sys, G.t), offO = V.sub(s.pos, gbO.entrance.pos);
var side0 = V.len(V.addScaled(offO, gbO.up, -V.dot(offO, gbO.up)));
frames(60 * 20);
G.keys['r'] = false;
gbO = Sim.groundBasis(port, G.sys, G.t); offO = V.sub(s.pos, gbO.entrance.pos);
var upO = V.dot(offO, gbO.up) * 1000, sideO = (V.len(V.addScaled(offO, gbO.up, -V.dot(offO, gbO.up))) - side0) * 1000;
check('and R held from the pad takes her up, not sideways into the ground',
      !s.landed && !s.crashed && alt() > aOrb + 500 && Math.abs(sideO) < 0.2 * upO,
      alt().toFixed(0) + ' m up, ' + sideO.toFixed(0) + ' m aside');
G.flightMode = 'ship';

console.log('\n' + pass + ' passed, ' + fail + ' failed');
if (fail) process.exit(1);
