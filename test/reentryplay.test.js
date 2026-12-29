/* reentryplay.test.js - a re-entry aimed and flown in the whole game
 * (2026-12-29): set from the survey map, typed on the planner's page, or a
 * port off its list; planned with Y; flown by the node autopilot; and she
 * comes down where it was aimed. reentry.test.js holds the planning itself.
 *
 *     node test/reentryplay.test.js
 */
'use strict';
var H = require('./headless-boot.js');
var G = H.G, V = global.V, Sim = global.Sim, Sv = global.Survey, Re = global.Reentry;
var pass = 0, fail = 0;
function check(n, c, d) {
  if (c) { pass++; console.log('  ok   ' + n + (d ? '   ' + d : '')); }
  else { fail++; console.log('  FAIL  ' + n + (d ? '   ' + d : '')); }
}
function fakeCanvas() {
  var cv = { width: 300, height: 150, style: {} };
  var ctx = new Proxy({ canvas: cv }, {
    get: function (t, k) {
      if (k in t) return t[k];
      if (k === 'measureText') return function (x) { return { width: String(x).length * 6 }; };
      if (k === 'getImageData' || k === 'createImageData') return function (x, y, w, h) {
        if (h === undefined) { h = y; w = x; }
        return { width: w, height: h, data: new Uint8ClampedArray(Math.max(1, w * h * 4)) };
      };
      if (k === 'createLinearGradient' || k === 'createRadialGradient') return function () { return { addColorStop: function () {} }; };
      return function () {};
    },
    set: function (t, k, v) { t[k] = v; return true; }
  });
  cv.getContext = function () { return ctx; };
  return cv;
}
global.document.createElement = fakeCanvas;
H.start(); G.tutorial = null;
function frames(n) { for (var i = 0; i < n; i++) H.frame(16); }
frames(5);
var s = G.ship, here = (G.here && G.here.id) || 'sys';
var world = G.sys.bodies.filter(function (b) { return b.kind === 'planet' && Re.hasGround(b) && Re.portsOn(b, G.sys).length; })[0] ||
            G.sys.bodies.filter(function (b) { return b.kind === 'planet' && Re.hasGround(b); })[0];
var key = here + ':' + world.id;
var o = Sim.circularOrbit(world, G.sys, G.t, Math.max(world.radius * 0.3, world.atmosphere ? world.atmosphere.top * 1.5 : 0), 0.5, 0);
s.docked = null; s.dockedAt = null; s.tether = null; s.landed = false; s.landedOn = null; s.landedAt = null; s.arrival = null;
s.pos = o.pos; s.vel = o.vel; s.thrust = V.zero(); s.throttle = 0; s.thrusterFuel = s.thrusterCap;
G.navTarget = { kind: 'body', id: world.id }; G.aboard = null; G.walk = null; G.warpIndex = 0;
var us = Object.keys(s.fit).filter(function (k) { return /^utility/.test(k); })[0];
s.fit[us] = 'surveyscan'; Sim.refreshShip(s);
frames(3);

console.log('--- from the survey map ---');
var cell = Sv.cellOfLatLon(0.3, 1.1);
global.Screens.draw && frames(1);
G.scanUI = G.scanUI || { layer: 'res', filter: 0, lines: true, style: 0, sweep: 1, zoom: 0, plane: 'xy' };
G.scanUI.pin = { key: key, cell: cell };
H.key('F3', true); frames(3);
H.key('Y', true); frames(2);
check('Shift+Y takes the pinned cell as the target', !!G.reentry && G.reentry.body === world.id && Sv.cellOfLatLon(G.reentry.lat, G.reentry.lon) === cell, G.message);
check('and opens the re-entry page', G.reentryUI.open === true);

console.log('--- typed on the planner ---');
H.key('Enter'); frames(1);
check('Enter opens the field', global.Screens.editing());
for (var i = 0; i < 30; i++) H.key('Backspace');
'120 -12.5'.split('').forEach(function (c) { H.key(c); });
frames(1);
H.key('Enter'); frames(1);
check('what is typed is the target', G.reentry && Re.label(world, G.reentry.lat, G.reentry.lon).indexOf('X 120 ') === 0 && Math.abs(G.reentry.lat * 180 / Math.PI + 12.5) < 1e-6, G.message);
var was = JSON.stringify(G.reentry);
H.key('Enter'); for (i = 0; i < 30; i++) H.key('Backspace');
'400 5'.split('').forEach(function (c) { H.key(c); }); H.key('Enter'); frames(1);
check('a place that is not one is refused, and the last target kept', JSON.stringify(G.reentry) === was && /X runs from/.test(G.message), G.message);

console.log('--- saved ---');
var file = global.Save.snapshot ? global.Save.snapshot(G) : null;
if (file) check('the target is in the save', JSON.stringify(file.reentry) === JSON.stringify(G.reentry));

H.key('b'); frames(1);
check('B turns the braking off', G.reentryUI.brake === false);
console.log('--- planned and flown ---');
H.key('y'); frames(3);
check('Y puts the burn on the planner', !!G.node && !!G.nodePlan, G.message);
check('and the page says where she comes down after it', !!(G.reentryLive && G.reentryLive.down && G.reentryLive.planned) && G.reentryLive.miss < world.radius * 0.01,
      G.reentryLive && G.reentryLive.miss !== null ? G.reentryLive.miss.toFixed(1) + ' km off' : '');
H.key('\\'); frames(1);
check('\\ arms the autopilot', !!G.nodeBurn, G.message);
var tg = G.reentry, lit = false;
for (i = 0; i < 60000 && G.nodeBurn; i++) { G.warpIndex = Math.max(G.warpIndex, G.nodeBurn.phase === 'align' && G.nodePlan.countdown > 400 ? 3 : 0); H.frame(33); lit = lit || (G.nodeBurn && G.nodeBurn.phase === 'burn'); }
check('the burn is flown to its end', lit && !G.nodeBurn, i + ' frames');
var end = Re.outlook(s, G.sys, G.t, world, null);
check('and the path she is on comes down at the target', end && Re.apart(world, end, tg) < world.radius * 0.02,
      end ? Re.apart(world, end, tg).toFixed(1) + ' km off, radius ' + world.radius.toFixed(0) : 'does not come down');
G.reentryStale = 0; frames(2);
check('which is what the page shows', G.reentryLive && G.reentryLive.miss !== null && Math.abs(G.reentryLive.miss - Re.apart(world, end, tg)) < world.radius * 0.005);

console.log('--- and back ---');
H.key('Y', true); frames(1);
check('Shift+Y goes back to the planner', G.reentryUI.open === false);
H.key('Y', true); frames(1);
check('and out to the page again', G.reentryUI.open === true);

/* All the way down in the game itself, twice: once as she is, once with
 * her hull made good every frame, so nothing can stop her. The page has to have said how each ends. */
function carry(tough) {
  var ship = G.ship, last = null;
  for (var n = 0; n < 40000; n++) {
    var alt = V.dist(ship.pos, Sim.bodyPosition(world, G.sys, G.t)) - world.radius;
    if (G.ship !== ship || ship.landed || alt < 0.5) break;
    last = { alt: alt, spot: Sim.landSpot(world, G.sys, G.t, ship.pos), hull: ship.hullHp };
    G.warpIndex = alt > (world.atmosphere ? world.atmosphere.top : 0) * 1.5 ? 2 : 0;
    if (tough) ship.hullHp = 1e9;
    H.frame(50);
  }
  last.lost = G.ship !== ship || !(ship.hullHp > 0);
  return last;
}
function same() { return { pos: V.clone(s.pos), vel: V.clone(s.vel), t: G.t, hull: s.hullHp, heat: s.heat, shield: s.shieldHp }; }
console.log('--- carried down by the game ---');
var at0 = same();
s.hullHp = 1e9;
end = Re.outlook(s, G.sys, G.t, world, null);
check('with heat no object, the page says she reaches the ground', end && !end.burnt);
var fell = carry(true);
check('and she does, at the target', !fell.lost && Re.apart(world, fell.spot, tg) < world.radius * 0.01,
      Re.apart(world, fell.spot, tg).toFixed(1) + ' km off, last seen ' + fell.alt.toFixed(1) + ' km up');
if (G.ship === s) {
  s.pos = at0.pos; s.vel = at0.vel; G.t = at0.t; s.hullHp = at0.hull; s.heat = at0.heat; s.shieldHp = at0.shield;
  s.landed = false; s.landedOn = null; s.landedAt = null; s.docked = null;
  end = Re.outlook(s, G.sys, G.t, world, null);
  check('as she is, the page says she burns up', !!(end && end.burnt), end && end.burnt ? end.burnt.alt.toFixed(1) + ' km up' : '');
  fell = carry();
  check('and she does, at that height', fell.lost && Math.abs(fell.alt - end.burnt.alt) < 5, fell.alt.toFixed(1) + ' km up');
}


console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
