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

console.log('\n--- not a place to start ---');
check('she did not start at it', G.homeStation && !G.homeStation.buoy && G.spawnHost && !G.spawnHost.buoy);
console.log('\n--- asked for a berth (Review Focus 3) ---');
standOff(0.4); G.navTarget = { kind: 'body', id: b.id }; G.message = ''; H.frame(16);
check('locked from 400 m, the frame draws', true);
H.key('t');
check('T on a locked buoy says there is no berth', said(/^No berth on a link buoy\.$/), G.message);
check('and assigns no clamp and starts no approach', G.dockTarget === null && !G.autodock);
H.key('t');
check('a second T is the same answer', said(/^No berth on a link buoy\.$/) && !G.autodock, G.message);
/* The camera's focus is a dock candidate too. */
G.focus = b; G.message = ''; H.key('t');
check('tracked by the camera and unlocked, T does not take it for a station', !said(/Docking clamp assigned/) && G.dockTarget === null && !G.autodock, G.message);
G.focus = null;
/* Intercepted, then T: the third road (the hand-over at src/main.js:4221). */
standOff(30); G.navTarget = { kind: 'body', id: b.id }; G.message = ''; H.key('i'); run(3);
check('I takes the buoy as an intercept', !!G.autodock && G.autodock.mode === 'intercept', G.message);
G.message = ''; H.key('t'); run(3);
check('T on the intercept is the same refusal, and the assist is still the intercept', said(/^No berth on a link buoy\.$/) && !!G.autodock && G.autodock.mode === 'intercept' && G.dockTarget === null, G.message);
check('and she is still somewhere', isFinite(G.ship.pos.x) && isFinite(G.ship.pos.y) && isFinite(G.ship.pos.z) && isFinite(G.ship.vel.x));
var seenAlong = [], k0 = 0;
standOff(4.8); G.navTarget = { kind: 'body', id: b.id }; G.autodock = null; G.message = ''; H.key('i');
for (k0 = 0; k0 < 1500 && !seenAlong.length; k0++) { H.frame(16); if (/^Alongside /.test(G.message || '')) seenAlong.push(G.message); }
check('alongside it, the hint does not offer to dock', seenAlong.length === 1 && /^Alongside Link buoy/.test(seenAlong[0]) && !/T docks from here/.test(seenAlong[0]) && /Holding until you take over/.test(seenAlong[0]), seenAlong[0] || G.message);
H.key('i', true); G.autodock = null;

console.log('\n--- a speed held against it ---');
standOff(0.4); H.frame(16); G.message = '';
key('<', { shift: true });
check('Shift with , holds her speed against the buoy, as against a station', !!G.speedHold && G.speedHold.ref.kind === 'station' && G.speedHold.ref.id === b.id && said(/SET SPEED .* against Link buoy/), G.message);
run(30);
check('and she stays beside it', !!G.speedHold && V.dist(G.ship.pos, Sim.bodyPosition(b, G.sys, G.t)) < 0.6 && isFinite(G.ship.pos.x), String(V.dist(G.ship.pos, Sim.bodyPosition(b, G.sys, G.t))));
key('x'); G.speedHold = null;

console.log('\n--- the NAV page ---');
standOff(0.4); G.navTarget = { kind: 'body', id: b.id }; H.frame(16);
var tp = draw('target');
check('the NAV page\'s port row says FTL link buoy, not Station', /\| port \| FTL link buoy \|/.test(tp + ' |') && !/\| Station( \||$)/.test(tp), tp);
var flagFac = G.sys.factionById[G.here.factionId] || G.galaxy.factionById[G.here.factionId];
check('and its flag row is the star\'s', !!flagFac && tp.indexOf('| flag | ' + flagFac.name.slice(0, 18)) >= 0, tp);

console.log('\n--- tracked by the camera ---');
var guard = 0; G.followShip = true; G.focus = null;
do { G.message = ''; H.key('Tab'); guard++; } while (G.focus !== b && guard < 200);
check('Tab reaches it, by its bare name: inside one system it needs no star', G.focus === b && said(/^Link buoy  \u2014  FTL link buoy$/), G.message);
H.frame(16);
check('and the frame draws with the camera on it', true);
guard = 0; do { H.key('Tab'); guard++; } while (G.focus !== host && guard < 200);
H.frame(16);
var far = 0; host.children.forEach(function (c) { if (c.orbit && !c.buoy) far = Math.max(far, c.orbit.a); });
check('its world is framed by its ports, not by the buoy', G.focus === host && Math.abs(G.cam.dist - (far > 0 ? far * 3 : Math.max(host.radius * 6, host.radius * 8))) < 1e-6, G.cam.dist + ' against buoy ' + b.orbit.a * 3);
G.focus = null; G.followShip = true;
G.navTarget = { kind: 'body', id: 'nowhere-lb' }; H.frame(16);
check('a lock on a body this system does not have draws a frame and holds nothing', G.navTarget === null);

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
