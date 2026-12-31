/* linkbuoyplay.test.js - the FTL link buoy in the booted game (2026-12-29).
 *
 *     node test/linkbuoyplay.test.js
 *
 * The rules are held by linkbuoy.test.js. Here the real main.js is given the
 * keys a pilot would press at a buoy, and its pages and frames are read. */
'use strict';
var H = require('./headless-boot.js');
var G = H.G, V = global.V, Sim = global.Sim, R = global.Render, DAY = 86400;
global.DevLaunch || require('../src/devlaunch.js');
var DL = global.DevLaunch;
var pass = 0, fail = 0;
function check(n, c, d) {
  if (c) { pass++; console.log('  ok   ' + n); }
  else { fail++; console.log('  FAIL  ' + n + (d !== undefined ? '   ' + d : '')); }
}
function down(k, o) { o = o || {}; H.listeners.keydown.forEach(function (f) { f({ key: k, code: o.code || '', repeat: !!o.repeat, shiftKey: !!o.shift, preventDefault: function () {}, stopPropagation: function () {} }); }); }
function key(k, o) { down(k, o); H.keyup(k); }
function run(n, ms) { for (var i = 0; i < n; i++) H.frame(ms || 16); }
function said(re) { return re.test(String(G.message || '')); }
/* What a station looks like is not asked here, and painting one through the canvas stub is
 * most of a second a frame (test/throttle.test.js:34-36). */
['drawStationModel', 'drawStationInterior', 'drawMovers', 'drawStationOutworks', 'drawStationLights', 'drawShipModel', 'drawPortPart', 'paintMesh'].forEach(function (k) { if (R[k]) R[k] = function () { return false; }; });

H.start('kawartha');
function clear() {
  G.title = null; G.menu = null; G.tutorial = null; G.panel = 0; G.viewMode = 'cockpit'; G.walk = null; G.eva = null;
  G.keys = {}; G.message = ''; G.warpIndex = 0; G.vector = false; G.assist = true; G.flightMode = 'ship';
  G.autodock = null; G.nodeBurn = null; G.cruise = null; G.dockTarget = null; G.speedHold = null; G.heldThrottle = null; G.paused = false;
}
/* Flying, undocked, in the home system: throttle.test.js's orbit() (its lines 69 to 72). */
DL.apply(G, DL.normalize({ seed: 'kawartha', where: { kind: 'orbit', body: null, radii: 1.7, pose: 'seat' },
  ship: { hull: 'longhaul' }, fit: { standard: true, stock: true, items: [], force: true }, crew: { mode: 'none' } }), global.GameDev, { fresh: true });
clear(); G.ship.crew = []; G.navTarget = null; G.fine = 0.08; run(2);
/* The dev launcher says its own line 0.6 s in (src/devlaunch.js:599-600, said at
 * src/main.js:10683) and it would land on a line this test reads. */
G.startLine = null; G.message = '';

console.log('--- the buoy in the booted game ---');
var b = G.sys.buoy, host = b.parentBody, Cs = global.Comsats;
function draw(id) { H.texts = []; G.dashPage(id).draw(global.document.getElementById('x').getContext('2d'), 460, 178); return (H.texts || []).join(' | '); }
function firstLapse(st) { for (var j = 0; j < 60; j++) { var x = Cs.lapse(st.id, Cs.UPLINK, j); if (x) return x; } return null; }
/* At rest `km` from the buoy, off to the side of the line from its world, nose on the buoy. */
function standOff(km) {
  var s = G.ship, st = Sim.bodyStateAt(b, G.sys, G.t), hp = Sim.bodyPosition(host, G.sys, G.t), out = V.norm(V.sub(st.pos, hp));
  var side = V.norm(V.cross(out, Math.abs(out.z) < 0.9 ? { x: 0, y: 0, z: 1 } : { x: 1, y: 0, z: 0 }));
  s.pos = V.addScaled(st.pos, side, km); s.vel = V.clone(st.vel);
  s.fwd = V.scale(side, -1); s.right = V.clone(out); s.up = V.cross(s.right, s.fwd);
  G.followShip = true; G.focus = null; G.navTarget = null; G.dockTarget = null; G.autodock = null; G.speedHold = null; G.panel = 0; G.trajectory = null;
}
function labels() { return (G.labelQueue || []).map(function (q) { return q.text; }); }
check('the booted home system has its buoy', !!b && b.id === host.id + 'lb' && G.here.name === 'Mirven');

console.log('\n--- its words on the pages ---');
var t0 = G.t, sats0 = G.ship.comsats, ml = firstLapse(G.here);
try {
  G.t = ml.from - DAY; check('the RELAY page says the link buoy is lit', /  \u00b7  link buoy lit/.test(draw('relay')) && !/uplink/i.test(draw('relay')), draw('relay'));
  G.t = ml.from + DAY; check('and dark, in capitals', /  \u00b7  LINK BUOY DARK/.test(draw('relay')) && !/UPLINK/i.test(draw('relay')), draw('relay'));
  G.ship.comsats = 1;
  var mine = global.Screens.commsContacts().filter(function (c) { return c.kind === 'mysat'; })[0];
  check('her own com-sat row says the link buoy here is dark and the price chain broken', !!mine && /  \u00b7  link buoy here DARK - price chain broken$/.test(mine.who), mine && mine.who);
  G.t = ml.from - DAY; mine = global.Screens.commsContacts().filter(function (c) { return c.kind === 'mysat'; })[0];
  check('and nothing of it while the buoy is lit', !!mine && !/link buoy|uplink/i.test(mine.who), mine && mine.who);
} finally { G.t = t0; G.ship.comsats = sats0; }

console.log('\n--- hailed, and forced ---');
G.navTarget = null; G.panel = 0; H.key('F4'); H.frame(16);
var list = global.Screens.commsContacts(), at = -1; list.forEach(function (c, k) { if (c.kind === 'buoy') at = k; });
G.commsSel = at; H.frame(16);
check('on COMMS it is one row of its own kind', at >= 0 && list.filter(function (c) { return c.obj === b; }).length === 1);
G.message = ''; H.key('Enter');
check('Enter says what it is', said(/^Mirven link buoy  \u2014  FTL link buoy  \u00b7  (LIT|DARK)/), G.message);
G.message = ''; H.key('h');
check('H finds no panel to force', said(/Nothing there answers to a ground channel/), G.message);
check('no clearance was asked or given', !(G.ship.cleared && G.ship.cleared[b.id]));
G.panel = 0; H.frame(16);

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
