/* shieldbrakeplay.test.js - the shield brake, flown in the whole game
 * (2026-12-21).
 *
 * Astra: "for the braking can we have the shields turned up higher for
 * faster braking, but at the cost of brightening or lengthening the amount
 * of time the shields respond to being impinged upon by solar wind?" Then
 * "Matter in play", "Paid in shield", and yes to: a faster brake frees the
 * cruise and jump drives sooner, with every arrival held until she has
 * stopped.
 *
 * shieldbrake.test.js pins the rules (the table, the price, the ring) a
 * ship at a time. This pins what the pilot's keys and screen do with them:
 *   1. coming out of the corridor sets the brake by her shield pips, takes
 *      the price and starts the hold;
 *   2. while she sheds the corridor, cruise, a new jump and the intercept
 *      assist refuse and say how long; thrusters still work;
 *   3. a pause does not run the hold down and warp does not shorten it;
 *   4. an autopilot that wants cruise during the hold waits in silence;
 *   5. torn out again while still ringing: the longer ring, a fresh hold;
 *   6. the brake she sees is the brake she got (hotter when harder);
 *   7. a whole jump, key to arrival, at four pips.
 *
 *     node test/shieldbrakeplay.test.js
 */
'use strict';
var H = require('./headless-boot.js');
var G = H.G, V = global.V, Sim = global.Sim, Combat = global.Combat, SB = global.ShieldBrake;
var pass = 0, fail = 0;
function check(n, c, d) {
  if (c) { pass++; console.log('  ok   ' + n + (d ? '   ' + d : '')); }
  else { fail++; console.log('  FAIL  ' + n + (d ? '   ' + d : '')); }
}
function near(a, b, e) { return Math.abs(a - b) <= e; }
function said() { return G.message || ''; }
function frames(n) { for (var k = 0; k < n; k++) H.frame(16); }
function seconds(sec) { frames(Math.round(sec * 1000 / 16)); }

H.start(); G.tutorial = null;
frames(5);
var s = G.ship;
/* Out of her berth and into open space, 5 AU from the star: clear of every
 * world's mass lock, with nothing of the port's still holding her. */
function openSpace() {
  var star = (G.sys.stars || [G.sys.root])[0];
  if (s.docked) Sim.undockShip(s, G.sys, G.t, 0.003);
  var o = Sim.circularOrbit(star, G.sys, G.t, 5 * global.Gen.AU, 0.1, 0);
  s.pos = o.pos; s.vel = o.vel;
  s.arrival = null; s.departed = null; s.padHold = null; s.landed = false; s.landedOn = null; s.docked = null; s.crashed = false;
  G.market = null; G.keys = {}; G.aboard = null; G.walk = null; G.viewMode = 'cockpit'; G.warpIndex = 0; G.paused = false;
  G.autodock = null; G.arrival = null; G.corridorHold = 0;
  if (G.cruise) H.key('z');
  frames(3);
}
openSpace();
Combat.fitItem(s, 'shield', 'internal0');
var CAP = Combat.MODULES.shield.cap;
function setPips(shd) {
  var rest = 8 - shd, a = Math.min(4, rest), b = Math.min(4, rest - a);
  s.pips = { wep: a, eng: b, shd: shd, sys: rest - a - b };
}
function arrive(shd, keepShield) {
  setPips(shd);
  if (!keepShield) { s.shieldHp = CAP; s.shieldRing = 0; }
  if (G.cruise) H.key('z');
  G.startArrival();
}
function free() { G.corridorHold = 0; G.arrival = null; s.shieldRing = 0; s.shieldHp = CAP; if (G.cruise) { H.key('z'); frames(2); } }

console.log('--- coming out sets the brake by her shield pips ---');
check('the game exports the arrival for this test', typeof G.startArrival === 'function' && typeof G.arrivalNow === 'function');
check('she has a shield, full', !!s.shield && s.shieldHp === CAP, s.shield + ' ' + s.shieldHp);
arrive(2);
check('balanced: the plain brake, held 11.3 s, nothing paid', G.arrival && G.arrival.f === 1 && near(G.corridorHold, 11.3, 0.1) && s.shieldHp === CAP && !SB.ringing(s),
      'f ' + (G.arrival && G.arrival.f) + ', hold ' + G.corridorHold);
arrive(4);
check('four pips: drag 2.2, held 8.0 s, 20 paid, ringing 24 s', G.arrival.f === 2.2 && near(G.corridorHold, 8.0, 0.1) && s.shieldHp === CAP - 20 && s.shieldRing === 24,
      'f ' + G.arrival.f + ', hold ' + G.corridorHold + ', hp ' + s.shieldHp + ', ring ' + s.shieldRing);
arrive(0);
check('no pips: drag 0.4, held 16.3 s, nothing paid', G.arrival.f === 0.4 && near(G.corridorHold, 16.3, 0.1) && s.shieldHp === CAP && !SB.ringing(s));

console.log('--- while she sheds the corridor the drives wait, and say so ---');
free(); arrive(2); seconds(1);
H.key('z'); frames(1);
check('cruise is refused, with the reason and the seconds', !G.cruise && /shedding the corridor/i.test(said()) && /\b\d+ s\b/.test(said()), said());
H.key('F6'); frames(1); H.key('F8'); frames(1); H.key('Enter'); frames(2);
check('a jump is refused the same way', !G.hyper && /shedding the corridor/i.test(said()) && /no jump/.test(said()), said());
G.panel = 0; G.starMap = G.starMap || null;
var port = G.sys.bodies.filter(function (b) { return b.kind === 'station' && !b.surface && !b.underground && !b.rockPad; })[0];
G.navTarget = { kind: 'body', id: port.id };
H.key('i'); frames(1);
check('the intercept assist is refused the same way', !G.autodock && /shedding the corridor/i.test(said()) && /intercept/.test(said()), said());
var v0 = V.clone(s.vel);
seconds(0.5);
var drift = V.dist(s.vel, v0);
v0 = V.clone(s.vel);
G.keys['w'] = true; seconds(0.5); G.keys['w'] = false;
var burn = V.dist(s.vel, v0);
check('thrusters still answer during the hold', G.corridorHold > 0 && burn > drift * 20 && burn > 1e-6, 'burn ' + burn.toExponential(2) + ' km/s against drift ' + drift.toExponential(2));
var left = G.corridorHold;
seconds(left + 0.5);
check('the hold runs out by itself', G.corridorHold === 0, String(G.corridorHold));
H.key('z'); frames(1);
check('and then cruise engages', !!G.cruise, said());
H.key('z'); frames(2);

console.log('--- a pause does not run it down, and warp does not shorten it ---');
free(); arrive(2);
var h0 = G.corridorHold;
G.paused = true;
for (var p = 0; p < 300; p++) H.frame(100);
check('thirty seconds paused: the hold has not moved', G.corridorHold === h0, h0 + ' -> ' + G.corridorHold);
G.paused = false;
G.warpIndex = 2;
h0 = G.corridorHold;
seconds(2);
check('two seconds at warp: two seconds off, no more', near(h0 - G.corridorHold, 2, 0.1), (h0 - G.corridorHold).toFixed(3));
G.warpIndex = 0;

console.log('--- an autopilot that wants cruise waits in silence ---');
free(); openSpace();
s.cleared = s.cleared || {}; s.cleared[port.id] = true;
G.navTarget = { kind: 'body', id: port.id }; G.dockTarget = port;
arrive(2);
H.key('t'); frames(1);
check('auto-dock takes the approach during the hold', !!G.autodock, said());
var saidCount = 0, lastUntil = G.messageUntil;
for (var f = 0; f < Math.round(5000 / 16); f++) {
  H.frame(16);
  if (G.messageUntil !== lastUntil) { lastUntil = G.messageUntil; if (/shedding the corridor/i.test(said())) saidCount++; }
}
check('over five seconds the refusal is not repeated at her', saidCount <= 1 && !G.cruise && !!G.autodock, saidCount + ' times; ' + said());
seconds(G.corridorHold + 3);
check('and when the hold is out the autopilot spins the drive up itself', !!G.cruise || (G.autodock && G.autodock.phase !== 'cruise'), 'phase ' + (G.autodock && G.autodock.phase) + '; ' + said());
if (G.autodock) H.key('t');
frames(2);

console.log('--- torn out again while still ringing ---');
free(); openSpace();
arrive(4);
seconds(3);
var ringWas = s.shieldRing, hpWas = s.shieldHp;
check('three seconds on she is still ringing, a little less', ringWas < 24 && ringWas > 20 && hpWas === CAP - 20, 'ring ' + ringWas + ', hp ' + hpWas);
arrive(3, true);
check('the longer ring stands, not the sum', s.shieldRing === ringWas, s.shieldRing + ' against ' + ringWas);
check('the second brake is paid for too', s.shieldHp === hpWas - 10, String(s.shieldHp));
check('and the hold starts again at that brake\'s length', G.arrival.f === 1.5 && near(G.corridorHold, 9.5, 0.1), 'f ' + G.arrival.f + ', hold ' + G.corridorHold);

console.log('--- the brake she sees is the brake she got ---');
free(); arrive(4); seconds(0.5);
var hot = G.arrivalNow();
free(); arrive(0); seconds(0.5);
var soft = G.arrivalNow();
check('half a second out, a four-pip brake burns hotter than a no-pip one', hot && soft && hot.brake.T > soft.brake.T + 500, hot && soft ? hot.brake.T.toFixed(0) + ' K against ' + soft.brake.T.toFixed(0) + ' K' : 'none');
check('and has shed more of her speed', hot.brake.u < soft.brake.u, hot.brake.u.toFixed(3) + ' against ' + soft.brake.u.toFixed(3));

console.log('--- she is told before she jumps, and while it rings ---');
free(); openSpace();
function texts() { return (H.texts || []).join(' | '); }
H.key('F6'); frames(1); H.key('F8'); frames(2);
setPips(4); s.shieldHp = CAP; s.shieldRing = 0; frames(2);
check('the jump page has a shield brake line', /shield brake/.test(texts()), texts().slice(0, 200));
check('at four pips, full: what it costs and how long it rings', texts().indexOf('8 s, costs 20 shield, rings 24 s') >= 0);
setPips(2); frames(2);
check('moving the pips changes the line on the next frame', texts().indexOf('11 s, no cost') >= 0 && texts().indexOf('costs 20') < 0);
Combat.unfitItem(s, 'internal0');
frames(2);
check('with no generator it says so', !s.shield && texts().indexOf('11 s (no shield to drive it)') >= 0, 'shield ' + s.shield);
Combat.fitItem(s, 'shield', 'internal0'); s.shieldHp = CAP;
G.panel = 0; frames(2);
check('at rest the status panel shows the plain shield', texts().indexOf(CAP + ' / ' + CAP) >= 0 && !/ring \d+s/.test(texts()));
arrive(4); G.arrival = null; G.corridorHold = 0; frames(2);
check('ringing, it says so and for how long', /20 \/ 40 ring 2[34]s/.test(texts()), (texts().match(/\d+ \/ 40[^|]*/) || [''])[0]);

/* REVIEW FIXES (2026-12-21). A fresh reviewer flew the branch and found
 * four things the tests above let through. Each has its check here. */
console.log('--- silent running says why it dropped ---');
free(); openSpace();
var shroudFit = Combat.fitItem(s, 'shroud', 'internal1');
G.silentOn = true; G.ecmOn = false; G.silentBreakUntil = 0; s.throttle = 0;
frames(3);
function strip() { return ((H.texts || []).filter(function (x) { return /SHIFT\+X/.test(x); })[0]) || ''; }
check('dark before the arrival', s.silent === true && /^SILENT RUNNING/.test(strip()), 'fit ' + JSON.stringify(shroudFit) + '; ' + strip());
arrive(4); G.arrival = null; G.corridorHold = 0; frames(2);
check('ringing from the brake, her cover is gone', s.silent === false && SB.ringing(s), 'silent ' + s.silent + ', ring ' + s.shieldRing);
check('and the strip says it is the shield ringing, with the seconds', /^SHIELD RINGING 2[34] s/.test(strip()), JSON.stringify(strip()));
s.shieldRing = 0; frames(2);
check('rung out, she is dark again by herself', s.silent === true && /^SILENT RUNNING/.test(strip()), strip());
G.silentOn = false; Combat.unfitItem(s, 'internal1'); frames(2);

console.log('--- the ring runs down in cruise too ---');
free(); openSpace();
arrive(4); G.arrival = null; G.corridorHold = 0; frames(1);
H.key('z'); frames(2);
check('ringing, and in cruise', !!G.cruise && SB.ringing(s), said());
var r0 = s.shieldRing;
seconds(3);
check('three seconds of cruise take about three seconds off the ring', near(r0 - s.shieldRing, 3, 0.3), (r0 - s.shieldRing).toFixed(3) + ' s off');
r0 = s.shieldRing;
G.paused = true;
for (var cp = 0; cp < 50; cp++) H.frame(100);
check('paused in cruise, it does not move', s.shieldRing === r0, r0 + ' -> ' + s.shieldRing);
G.paused = false;
if (G.cruise) { H.key('z'); frames(2); }

console.log('--- a whole jump at four pips ---');
free(); openSpace();
setPips(4); s.shieldHp = CAP; s.shieldRing = 0;
if (s.fuelCap) s.fuel = s.fuelCap;
var from = G.here.name;
H.key('F6'); frames(1); H.key('F8'); frames(1); H.key('Enter'); frames(2);
check('the jump starts', !!G.hyper, said());
var n = 0;
while (G.hyper && n < 3000) { H.frame(16); n++; }
check('she arrives somewhere else', G.here.name !== from && !G.hyper, from + ' -> ' + G.here.name);
check('on the hard brake: drag 2.2, 20 paid, ringing', G.arrival && G.arrival.f === 2.2 && G.ship.shieldHp <= CAP - 20 + 2 && SB.ringing(G.ship),
      'f ' + (G.arrival && G.arrival.f) + ', hp ' + G.ship.shieldHp + ', ring ' + G.ship.shieldRing);
check('still held, with under 8 s to go', G.corridorHold > 5 && G.corridorHold < 8, String(G.corridorHold));
H.key('z'); frames(1);
check('cruise waits for it', !G.cruise && /shedding the corridor/i.test(said()), said());
seconds(G.corridorHold + 0.5);
H.key('z'); frames(1);
check('then goes', !!G.cruise, said());

console.log('--- a new hull or a new career does not inherit the hold ---');
s = G.ship;
if (G.cruise) { H.key('z'); frames(2); }
G.corridorHold = 0; G.arrival = null;
arrive(2); seconds(1);
check('held, and braking', G.corridorHold > 5 && !!G.arrival, String(G.corridorHold));
s.landed = true; s.crashed = true;
H.key('b');
check('a crash hands her a new hull', G.ship !== s || /Respawned/.test(said()), said());
check('which is not still shedding a corridor', G.corridorHold === 0 && !G.arrival, 'hold ' + G.corridorHold + ', arrival ' + !!G.arrival);
frames(2);
s = G.ship;
arrive(2); seconds(1);
check('held again', G.corridorHold > 5 && !!G.arrival, String(G.corridorHold));
G.newGame('kawartha'); H.frame(16); G.title = null; G.menu = null; G.panel = 0; G.paused = false; G.tutorial = null;
check('a new career (and a load, which starts as one) begins with no hold and no brake glow', G.corridorHold === 0 && !G.arrival,
      'hold ' + G.corridorHold + ', arrival ' + !!G.arrival);

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
