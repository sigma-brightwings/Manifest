/* descentplay.test.js - a re-entry flown to a stop by the autopilot, in the
 * whole game (2026-12-29): the burn, the wait, the braking, the way down and
 * the hold over a ground port, and then T takes her in to dock.
 *
 *     node test/descentplay.test.js
 */
'use strict';
var H = require('./headless-boot.js');
H.lazy = true;   // frames nobody reads are not drawn: measured for this file, see headless-boot.js (2026-12-29)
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

var port = Re.portsOn(world, G.sys)[0], tg;
check('there is a port on the ground here', !!port, world.name + (port ? ', ' + port.name : ''));
if (port) {
  G.reentry = Re.clean({ star: (G.here && G.here.id) || null, body: world.id, lat: port.lat, lon: port.lon, name: port.name });
  tg = G.reentry;
  H.key('F2'); frames(2); H.key('Y', true); frames(2);
  check('the page opens with braking on', G.reentryUI.open && G.reentryUI.brake === true);
  H.key('y'); frames(3);
  var br = G.reentryBrake;
  check('the plan includes the braking', !!br && br.ok, br && (br.why || G.message));
  check('and the page knows it', !!(G.reentryLive && G.reentryLive.brake && G.reentryLive.brake.ok));
  var hull = s.hullHp, fuel = s.thrusterFuel, seen = {}, hot = 0;
  H.key('\\'); frames(1);
  check('\\ arms the lot', !!(G.nodeBurn && G.nodeBurn.brake), G.message);
  for (var i = 0; i < 60000 && G.nodeBurn && !(G.nodeBurn.brake && G.nodeBurn.brake.phase === 'hold'); i++) {
    var nb = G.nodeBurn, ph = nb.phase === 'descent' ? nb.brake.phase : nb.phase;
    if (!seen[ph]) { seen[ph] = 1; console.log('       ' + ph + ' at frame ' + i + '   ' + G.message); }
    /* A player leaning on the warp the whole way down. */
    G.warpIndex = Math.max(G.warpIndex, ph === 'align' && G.nodePlan.countdown > 400 ? 3 : ph === 'coast' ? 3 : ph === 'align' || ph === 'burn' ? 0 : 2);
    H.frame(33); hot = Math.max(hot, s.heat || 0);
  }
  var alt = V.dist(s.pos, Sim.bodyPosition(world, G.sys, G.t)) - world.radius, spot = Sim.landSpot(world, G.sys, G.t, s.pos);
  check('she waits, brakes, comes down and holds', !!(seen.coast && seen.brake && seen.descend && G.nodeBurn), i + ' frames, ' + G.message);
  check('over the port', Re.apart(world, spot, tg) < 0.3, Re.apart(world, spot, tg).toFixed(3) + ' km off');
  check('5 km up, and still', Math.abs(alt - 5) < 0.2 && V.dist(s.vel, Sim.surfaceVelocity(world, s.pos, G.sys, G.t)) < 0.01, alt.toFixed(2) + ' km');
  check('cool and whole', hot < 60 && s.hullHp === hull, 'hottest ' + hot.toFixed(0));
  check('on fuel she had', s.thrusterFuel > 0 && s.thrusterFuel <= fuel, (fuel - s.thrusterFuel).toFixed(3) + ' t');
  check('with the port locked', G.navTarget && G.navTarget.id === port.id);
  frames(300);
  check('and she stays there', !!G.nodeBurn && Math.abs(V.dist(s.pos, Sim.bodyPosition(world, G.sys, G.t)) - world.radius - 5) < 0.1);
  H.key('F1'); H.key('t'); frames(2);
  check('one T books a clamp and she keeps holding', !!G.nodeBurn, G.message);
  H.key('t'); frames(2);
  check('and another takes her over', !G.nodeBurn && !!G.autodock, G.message);
  for (i = 0; i < 12000 && !s.docked && G.ship === s; i++) H.frame(33);
  check('and docks her', !!s.docked, i + ' frames, ' + G.message);
}

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
