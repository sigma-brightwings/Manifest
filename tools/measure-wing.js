/* measure-wing.js - how well a ship on your wing keeps her place
 * (2026-12-23, Follow me stage 1).
 *
 * Two numbers in src/wing.js and src/sim.js are measured, not chosen
 * (CLAUDE.md doctrine 6): how far out of place, for how long, is "falling
 * behind", and above what simulation step she can no longer be flown and
 * is held in her slot instead. This prints the two tables they were read
 * from. Run it again after touching the formation law in Sim.steerNpc.
 *
 *     node tools/measure-wing.js            both tables (about 8 minutes)
 *     node tools/measure-wing.js a          table (a) only
 *     node tools/measure-wing.js b          table (b) only
 *
 * It boots the real game (test/headless-boot.js) and flies it, 20 frames a
 * second: the same frame order as play, your ship first and then the sky.
 */
'use strict';
var path = require('path');
var T = require(path.join(__dirname, '..', 'test', 'wing-helpers.js'));
var H = T.H, G = T.G;
var which = process.argv[2] || 'ab';

H.start(); G.tutorial = null;
for (var i0 = 0; i0 < 5; i0++) H.frame(16);
var Sim = global.Sim, V = global.V, Wing = global.Wing, Combat = global.Combat;
var s = G.ship;
var FPS = 20, STEP = 1000 / FPS;

function flying() {
  s.arrival = null; s.departed = null; s.padHold = null; s.landed = false; s.landedOn = null; s.landedAt = null;
  s.docked = null; s.crashed = false;
  G.market = null; G.keys = {}; G.aboard = null; G.walk = null; G.viewMode = 'cockpit'; G.warpIndex = 0; G.paused = false;
  G.autodock = null; G.arrival = null; G.corridorHold = 0; G.panel = 0; G.menu = null;
}
/* You, alone, 5 AU from the star, with one ship put in her slot. */
function stage(hullId, formationId) {
  (G.sys.patrols || []).slice().forEach(function (sp) { if (sp.follower) G.sys.patrols.splice(G.sys.patrols.indexOf(sp), 1); });
  G.sys._ships = null;
  G.fleet = [];
  if (s.docked) Sim.undockShip(s, G.sys, G.t, 0.003);
  var star = (G.sys.stars || [G.sys.root])[0];
  var o = Sim.circularOrbit(star, G.sys, G.t, 5 * global.Gen.AU, 0.1, 0);
  s.pos = o.pos; s.vel = o.vel;
  if (s.fuelCap) s.fuel = s.fuelCap;
  if (s.thrusterFuelCap) s.thrusterFuel = s.thrusterFuelCap;
  flying();
  G.formation = { id: formationId, keepKm: 2.0 };
  var rec = T.park(hullId, 'Wing');
  rec.follow = { t0: G.t, live: true };
  H.frame(STEP); H.frame(STEP);
  return Wing.specOf(G.sys, rec);
}
function run(sec, sp, each) {
  var n = Math.round(sec * FPS);
  for (var i = 0; i < n; i++) { H.frame(STEP); if (each) each(Wing.outOfPlaceKm(G, sp), (i + 1) / FPS); }
}
function pad(x, n) { x = String(x); while (x.length < n) x = ' ' + x; return x; }
function padr(x, n) { x = String(x); while (x.length < n) x += ' '; return x; }

/* (a) THE SCRIPT: 20 s steady, 30 s of your full burn, 60 s coasting, a
 * 90 degree yaw (her slot swings round you), 40 s. */
function tableA() {
  console.log('\n(a) one ship following your ' + s.hullId + ' (' + (s.maxAccel * 1000).toFixed(1) + ' m/s2) at 2.0 km, 20 frames a second');
  console.log('    script: 20 s steady, 30 s full burn, 60 s coast, 90 degree yaw, 40 s');
  console.log('    ' + padr('hull', 10) + padr('formation', 10) + pad('m/s2', 6) + pad('steady', 9) + pad('burn 10s', 10) + pad('burn 20s', 10) +
              pad('burn 30s', 10) + pad('worst', 9) + pad('back <100m', 12) + pad('yaw worst', 11) + pad('back <100m', 12) +
              pad('past 4 km at', 14) + pad('for', 9));
  var cases = [];
  Wing.FORMATIONS.forEach(function (f) { cases.push(['talon', f.id]); });
  ['mule', 'longhaul', 'leviathan', 'capital'].forEach(function (h) { cases.push([h, 'astern']); });
  cases.forEach(function (c) {
    var sp = stage(c[0], c[1]);
    var steady = 0, at = {}, worst = 0, back = null, yawWorst = 0, yawBack = null;
    /* "Past 4 km": twice her slot's distance, which is the most a turn of
     * yours can put her out by (a half turn swings a 2 km slot 4 km). When
     * she first passed it, in seconds from the start of the burn, and the
     * longest she stayed past it. */
    var LIMIT = 4, firstOver = null, overRun = 0, overLongest = 0;
    function over(e, tFromBurn) {
      if (e > LIMIT) { if (firstOver === null) firstOver = tFromBurn; overRun += 1 / FPS; overLongest = Math.max(overLongest, overRun); }
      else overRun = 0;
    }
    run(20, sp, function (e) { steady = Math.max(steady, e); });
    H.key('w');
    run(30, sp, function (e, t) { worst = Math.max(worst, e); if (t === 10 || t === 20 || t === 30) at[t] = e; over(e, t); });
    H.keyup('w');
    run(60, sp, function (e, t) { worst = Math.max(worst, e); if (back === null && e < 0.1) back = t; over(e, 30 + t); });
    var f0 = V.clone(s.fwd), r0 = V.clone(s.right);
    s.fwd = r0; s.right = V.scale(f0, -1);
    run(40, sp, function (e, t) { yawWorst = Math.max(yawWorst, e); if (yawBack === null && e < 0.1) yawBack = t; over(e, 90 + t); });
    console.log('    ' + padr(c[0], 10) + padr(c[1], 10) + pad((sp.accel * 1000).toFixed(1), 6) + pad((steady * 1000).toFixed(0) + ' m', 9) +
                pad(at[10].toFixed(2) + ' km', 10) + pad(at[20].toFixed(2) + ' km', 10) + pad(at[30].toFixed(2) + ' km', 10) +
                pad(worst.toFixed(2) + ' km', 9) + pad(back === null ? '> 60 s' : back.toFixed(1) + ' s', 12) +
                pad(yawWorst.toFixed(2) + ' km', 11) + pad(yawBack === null ? '> 40 s' : yawBack.toFixed(1) + ' s', 12) +
                pad(firstOver === null ? 'never' : firstOver.toFixed(1) + ' s', 14) + pad(overLongest ? overLongest.toFixed(1) + ' s' : '-', 9));
  });
}

/* (b) TIME WARP: a Talon behind you in steady flight, 600 frames at each
 * step of main.js WARPS. The step is what the frame really took
 * (G.lastDtSim): warp is capped by how far the integrator can safely go. */
function tableB() {
  console.log('\n(b) a talon behind your ' + s.hullId + ' at 2.0 km, steady flight 5 AU out, 600 frames at each warp step');
  console.log('    ' + pad('warp', 9) + pad('dtSim', 12) + pad('worst error', 16) + pad('error at end', 16));
  var steps = [1, 5, 25, 100, 500, 2500, 10000, 50000, 250000, 1000000];
  steps.forEach(function (w, wi) {
    var sp = stage('talon', 'astern');
    G.warpIndex = wi;
    var worst = 0, dts = [];
    for (var i = 0; i < 600; i++) {
      H.frame(STEP);
      if (!sp.live) break;
      dts.push(G.lastDtSim || 0);
      worst = Math.max(worst, Wing.outOfPlaceKm(G, sp));
    }
    dts.sort(function (a, b) { return a - b; });
    var dt = dts[Math.floor(dts.length / 2)] || 0;
    var end = sp.live ? Wing.outOfPlaceKm(G, sp) : NaN;
    function km(x) { return !isFinite(x) ? 'gone' : x < 1 ? (x * 1000).toFixed(0) + ' m' : x < 1e4 ? x.toFixed(1) + ' km' : x.toExponential(1) + ' km'; }
    console.log('    ' + pad(w + 'x', 9) + pad(dt < 10 ? dt.toFixed(3) + ' s' : dt.toFixed(0) + ' s', 12) + pad(km(worst), 16) + pad(km(end), 16));
    G.warpIndex = 0;
  });
}

if (which.indexOf('a') >= 0) tableA();
if (which.indexOf('b') >= 0) tableB();
console.log('');
process.exit(0);
