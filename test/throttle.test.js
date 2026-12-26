/* throttle.test.js - the finer throttle, on the keys and in flight
 * (2026-12-25).
 *
 *     node test/throttle.test.js
 *
 * Shift was a fixed 8% of the engine and there was nothing between that and
 * all of it. Now the fine burn has a strength, the engines can be left firing
 * at a level, and a speed can be kept against a station or a world.
 *
 * The law and the steps are asked of throttle.js by itself. Everything after
 * that is pressed through the real main.js and flown by its own frame, because
 * most of what can go wrong is in who else thinks they are flying her: the
 * autopilots, the two assists, a berth, the cruise drive, a save.
 */
'use strict';
var H = require('./headless-boot.js');
var G = H.G, V = global.V, Sim = global.Sim, T = global.Throttle, R = global.Render;
global.DevLaunch || require('../src/devlaunch.js');
var DL = global.DevLaunch;
var pass = 0, fail = 0;
function check(n, c, d) {
  if (c) { pass++; console.log('  ok   ' + n + (d !== undefined && d !== '' ? '   ' + d : '')); }
  else { fail++; console.log('  FAIL  ' + n + (d !== undefined ? '   ' + d : '')); }
}
function down(k, o) {
  o = o || {};
  H.listeners.keydown.forEach(function (f) { f({ key: k, code: o.code || '', repeat: !!o.repeat, shiftKey: !!o.shift, preventDefault: function () {}, stopPropagation: function () {} }); });
}
function key(k, o) { down(k, o); H.keyup(k); }
function run(n, ms) { for (var i = 0; i < n; i++) H.frame(ms || 16); }
function said(re) { return re.test(String(G.message || '')); }
function pct(x) { return Math.round((x || 0) * 100); }
function ms(kms) { return (kms * 1000).toFixed(2) + ' m/s'; }
/* What the world looks like is not asked here, and painting a station through
 * the canvas stub is most of a second a frame. */
['drawStationModel', 'drawStationInterior', 'drawMovers', 'drawStationOutworks', 'drawStationLights', 'drawShipModel', 'drawPortPart', 'paintMesh'].forEach(function (k) { if (R[k]) R[k] = function () { return false; }; });

console.log('--- the steps ---');
var up = [], v = 0.01; while (v < 1) { up.push(pct(v)); v = T.nextLevel(v, 1, 1); } up.push(pct(v));
check('levels climb from 1% to 100% without repeating', up.length === T.LEVELS.length && up[up.length - 1] === 100, up.join(' '));
check('the fine burn stops at half', T.nextLevel(0.5, 1, T.FINE_MAX) === 0.5 && T.nextLevel(0.01, -1) === 0.01);
function walk(a, dir, n, fl) { var o = []; for (var i = 0; i < n; i++) { a = T.nextSpeed(a / 1000, dir, fl) * 1000; o.push(+a.toFixed(3)); } return o.join(' '); }
check('speeds go in ones, then fives, then tens', walk(8, 1, 4) === '9 10 15 20' && walk(45, 1, 3) === '50 60 70', walk(8, 1, 4));
check('and back down the same way', walk(60, -1, 3) === '50 45 40' && walk(15, -1, 3) === '10 9 8', walk(15, -1, 3));
check('an odd one tidies itself', walk(7212.6, 1, 1) === '8000' && walk(7212.6, -1, 1) === '7000' && walk(3.4, -1, 1) === '3');
check('through nothing to astern, or not', walk(1, -1, 3) === '0 -1 -2' && walk(-2, 1, 3) === '-1 0 1' && walk(1, -1, 2, true) === '0 0');
check('a preference is read, never trusted', T.cleanFine('x') === 0.08 && T.cleanFine(9) === 0.5 && T.cleanFine(-1) === 0.01 && T.cleanFine(0.2) === 0.2 && T.cleanFine(NaN) === 0.08);

console.log('--- the law ---');
var X = { x: 1, y: 0, z: 0 }, Y = { x: 0, y: 1, z: 0 }, dt = 0.016;
var h = T.hold({ rel: V.scale(Y, 0.01), set: 0.005, fwd: X, steer: true, dt: dt, limit: 1e-3 });
check('it never pushes harder than its limit', Math.abs(V.len(h.acc) - 1e-3) < 1e-12 && h.short);
h = T.hold({ rel: V.scale(X, 0.005), set: 0.005, fwd: X, steer: true, dt: dt, limit: 1e-3 });
check('at the speed, it is quiet', h.acc === null);
h = T.hold({ rel: V.scale(Y, 7), set: 7, fwd: X, steer: false, dt: dt, limit: 1e-2, pull: V.scale(X, -9e-3) });
check('against a world, off the nose and at the speed, gravity across the track is the orbit\'s', h.acc === null);
h = T.hold({ rel: V.scale(Y, 0.02), set: 0, fwd: X, steer: false, dt: dt, limit: 1e-2, pull: V.scale(X, -9e-3) });
check('short of thrust, it holds her up first', h.short && Math.abs(V.len(h.acc) - 1e-2) < 1e-9 && Math.abs(h.acc.x - 9e-3) < 1e-9 && h.acc.y < 0, JSON.stringify(h.acc));
h = T.hold({ rel: V.zero(), set: 0, fwd: X, steer: false, dt: dt, limit: 5e-3, pull: V.scale(X, -9e-3) });
check('and on a world too heavy for her it gives all it has, upward', Math.abs(h.acc.x - 5e-3) < 1e-9 && h.short);

/* ---- the game ---- */
H.start('kawartha');
function clear() {
  G.title = null; G.menu = null; G.tutorial = null; G.panel = 0; G.viewMode = 'cockpit'; G.walk = null; G.eva = null;
  G.keys = {}; G.message = ''; G.warpIndex = 0; G.vector = false; G.assist = true; G.flightMode = 'ship';
  G.autodock = null; G.nodeBurn = null; G.cruise = null; G.dockTarget = null; G.speedHold = null; G.heldThrottle = null; G.paused = false;
}
function orbit(radii, body) {
  DL.apply(G, DL.normalize({ seed: 'kawartha', where: { kind: 'orbit', body: body || null, radii: radii || 1.7, pose: 'seat' },
    ship: { hull: 'longhaul' }, fit: { standard: true, stock: true, items: [], force: true }, crew: { mode: 'none' } }), global.GameDev, { fresh: true });
  clear(); G.ship.crew = []; G.navTarget = null; G.fine = 0.08; run(2);
}
function throttle() { H.frame(16); return G.ship.throttle; }

console.log('--- the fine burn ---');
orbit();
G.keys.shift = true; G.keys.w = true;
check('Shift with W is the 8% it always was', Math.abs(throttle() - 0.08) < 1e-6);
key('+', { shift: true });
check('Shift with + makes it stronger', Math.abs(throttle() - 0.10) < 1e-6 && said(/Fine burn 10%/), G.message);
key('_', { shift: true }); key('_', { shift: true }); key('_', { shift: true });
check('Shift with - weaker, and it stays there', Math.abs(throttle() - 0.03) < 1e-6, pct(G.ship.throttle) + '%');
G.keys.shift = false;
check('without Shift the key is still the whole engine', Math.abs(throttle() - 1) < 1e-6);
G.keys = {};
var fov = G.cockpitFov, fine = G.fine;
key('='); check('= by itself still zooms', G.cockpitFov < fov && G.fine === fine);
key('-'); check('and so does -', Math.abs(G.cockpitFov - fov) < 1e-9 && G.fine === fine);
key('+'); check('and a number pad\'s +', G.cockpitFov < fov && G.fine === fine); key('-');
check('it is kept with the preferences', global.Save.loadPrefs().fine === fine, String(global.Save.loadPrefs().fine));

console.log('--- the held throttle ---');
orbit(); run(3);
key('>', { shift: true });
check('Shift with . lights the main drive at the fine burn, and says so', !!G.heldThrottle && said(/HELD THROTTLE 8%.*nose/), G.message);
var v0 = V.clone(G.ship.vel), g0 = G.ship.maxAccel, fwd0 = V.clone(G.ship.fwd);
check('nobody is on the key and she is burning', Math.abs(throttle() - 0.08) < 1e-6 && V.dot(V.norm(G.ship.thrust), fwd0) > 0.999);
for (var i = 0; i < 6; i++) key('+', { shift: true });
check('Shift with + takes it up, and leaves the fine burn alone', Math.abs(throttle() - 0.40) < 1e-6 && G.fine === 0.08, pct(G.ship.throttle) + '%');
H.texts.length = 0; H.frame(16);
check('the glass says what is firing', !!G.throttleBadge && /HELD THROTTLE 40%/.test(G.throttleBadge.text), G.throttleBadge && G.throttleBadge.text);
G.keys.arrowup = true; run(60); G.keys = {};
check('turning her does not end it, and the push follows the nose', !!G.heldThrottle && V.dot(V.norm(G.ship.thrust), G.ship.fwd) > 0.999);
key('/'); H.frame(16);
check('nor does changing the control frame, which does not swing it either', !!G.heldThrottle && V.dot(V.norm(G.ship.thrust), G.ship.fwd) > 0.999); key('/');
down('w'); H.frame(16);
check('a burn key ends it, and has the burn', !G.heldThrottle && Math.abs(G.ship.throttle - 1) < 1e-6 && said(/you have the burn/), G.message);
H.keyup('w');
check('and when that comes up she coasts', throttle() === 0);
G.keys.d = true; G.keys.shift = true; key('>', { shift: true }); H.frame(16);
check('switched on under a burn, it keeps that burn', !!G.heldThrottle && V.dot(V.norm(G.ship.thrust), G.ship.right) > 0.999, G.message);
run(20); G.keys = {}; run(3);
check('and letting go of the key is not the end of it', !!G.heldThrottle && G.ship.throttle > 0);
key('x'); check('X cuts it', !G.heldThrottle && throttle() === 0 && said(/Thrust cut.*held throttle off/), G.message);
key('>', { shift: true }); key('>', { shift: true });
check('and so does its own key', !G.heldThrottle && throttle() === 0);
down('>', { shift: true }); for (i = 0; i < 5; i++) down('>', { shift: true, repeat: true });
check('held down, the key is one press', !!G.heldThrottle);

console.log('--- what puts it down ---');
function hold() { clear(); key('>', { shift: true }); H.frame(16); if (!G.heldThrottle) throw new Error('not held: ' + G.message); }
orbit(); hold(); G.warpIndex = 2; var f0 = G.ship.thrusterFuel; run(10);
check('warp burns the tank as fast as it runs the clock, as a held key does', G.heldThrottle && f0 - G.ship.thrusterFuel > 0);
G.warpIndex = 0; G.ship.thrusterFuel = 1e-7; run(3);
check('a dry tank, and it says so', !G.heldThrottle && said(/tank dry.*held throttle off/), G.message);
G.ship.thrusterFuel = G.ship.thrusterCap; run(3);
check('it does not light again by itself', G.ship.throttle === 0);
hold(); G.nodeBurn = { }; global.__noop = 1; G.nodePlan = null; H.frame(16);
check('an autopilot taking her', !G.heldThrottle); G.nodeBurn = null;
hold(); key(';', { code: 'Semicolon' }); H.frame(16);
check('getting up with nobody to hand her to', !!G.walk && !G.heldThrottle && G.ship.throttle === 0, G.message);
orbit(); hold(); G.paused = true; var vp = V.clone(G.ship.vel); run(5);
check('paused, nothing moves', V.dist(vp, G.ship.vel) === 0 && !!G.heldThrottle); G.paused = false;
orbit(6); hold(); key('z'); H.frame(16);
check('the cruise drive', !!G.cruise && !G.heldThrottle, G.message);
key('>', { shift: true }); check('which keeps it off, and says why', !G.heldThrottle && said(/cruise drive has a speed/), G.message);
key('z'); run(3); check('and it is still off when she drops out', !G.heldThrottle && G.ship.throttle === 0);
hold(); var old = G.ship; H.start('kawartha'); G.tutorial = null; run(2);
check('a new career', G.ship !== old && !G.heldThrottle);
key('>', { shift: true }); check('and at a berth it is refused with the reason', G.ship.docked ? !G.heldThrottle && said(/clamps/) : true, G.message);

console.log('--- the autopilots ---');
orbit();
var st = G.sys.ports.filter(function (p) { return !p.surface && !p.seaPlatform && p.docking; })[0];
G.navTarget = { kind: 'body', id: st.id };
key('i'); H.frame(16);
check('the intercept assist is flying', !!G.autodock && !G.autodock.standby, G.autodock && G.autodock.mode);
if (!G.cruise) {
  key('>', { shift: true }); H.frame(16);
  check('a held throttle takes her, and it stands by as it does for a burn', !!G.heldThrottle && G.autodock && G.autodock.standby);
  H.frame(16);
  check('both say so, on lines of their own', G.interceptBadge && G.throttleBadge && G.throttleBadge.y >= G.interceptBadge.y + 24);
  key('i'); H.frame(16);
  check('I hands her back, and the engines are the assist\'s again', !G.heldThrottle && G.autodock && !G.autodock.standby);
}

console.log('--- a set speed against a station ---');
/* Off the station's upper side, clear of its walls, at rest beside it. */
function beside(km, vel, flank) {
  orbit(); var b = Sim.portBasis(st, G.sys, G.t), s = G.ship;
  s.pos = V.addScaled(b.entrance.pos, flank ? b.north : b.up, km); s.vel = V.add(b.entrance.vel, vel || V.zero());
  s.fwd = V.clone(b.up); s.right = V.clone(b.east); s.up = V.cross(s.right, s.fwd);
  G.trajectory = null; H.frame(16); return b;
}
function rel() { return V.sub(G.ship.vel, Sim.bodyVelocity(st, G.sys, G.t)); }
function off() { var b = Sim.portBasis(st, G.sys, G.t), d = V.sub(G.ship.pos, b.entrance.pos); return { e: V.dot(d, b.east), n: V.dot(d, b.north), u: V.dot(d, b.up) }; }
beside(5 * st.radius);
key('<', { shift: true });
check('Shift with , takes the speed she has, against the station', G.speedHold && G.speedHold.ref.kind === 'station' && G.speedHold.set === 0 && said(new RegExp('SET SPEED .* against ' + st.name)), G.message);
for (i = 0; i < 5; i++) key('+', { shift: true });
var most = 0; for (i = 0; i < 400; i++) { H.frame(16); most = Math.max(most, G.ship.throttle); }
var along = V.dot(rel(), G.ship.fwd), side = V.len(V.addScaled(rel(), G.ship.fwd, -along));
check('five presses is 5 m/s, along the nose', Math.abs(along - 0.005) < 2e-5 && side < 2e-5, ms(along) + ', ' + ms(side) + ' across');
check('and she never pushed harder than the fine burn', most <= 0.08 + 1e-6, 'at most ' + pct(most) + '%');
check('the glass has the speed, what it is against and what she is doing', G.throttleBadge && /SET SPEED 5\.0 m\/s.*against .*now [45]\.\d m\/s/.test(G.throttleBadge.text), G.throttleBadge && G.throttleBadge.text);
var lit = 0; f0 = G.ship.thrusterFuel; for (i = 0; i < 300; i++) { H.frame(16); if (G.ship.throttle > 0) lit++; }
check('at the speed, the drive is nearly always out', lit < 60, lit + ' frames in 300');
G.keys.arrowup = true; run(70); G.keys = {}; run(700);
along = V.dot(rel(), G.ship.fwd); side = V.len(V.addScaled(rel(), G.ship.fwd, -along));
check('turned, she goes where the nose points now', Math.abs(along - 0.005) < 3e-5 && side < 3e-5, ms(along) + ', ' + ms(side) + ' across');
G.keys.shift = true; G.keys.d = true; run(60);
var slide = V.dot(rel(), G.ship.right);
check('D slides her while it is down', slide > 1e-3 && !!G.speedHold, ms(slide));
G.keys = {}; run(600);
check('and she stops sliding when it comes up, at the same speed ahead', Math.abs(V.dot(rel(), G.ship.right)) < 3e-5 && Math.abs(G.speedHold.set - 0.005) < 1e-9);
G.keys.w = true; G.keys.shift = true; run(60); G.keys = {}; run(2);
var kept = G.speedHold.set; run(200);
check('W flies her to a new speed and she keeps it', kept > 0.0055 && Math.abs(V.dot(rel(), G.ship.fwd) - kept) < 3e-5, ms(kept));
for (i = 0; i < 30 && G.speedHold.set > -0.002 + 1e-9; i++) key('_', { shift: true });
run(1200);
check('below nothing she backs away', Math.abs(V.dot(rel(), G.ship.fwd) + 0.002) < 3e-5, ms(V.dot(rel(), G.ship.fwd)));
key('x'); check('X lets go of it', !G.speedHold && said(/set speed off/), G.message);

/* The station keeps one face to its world, so its walls move: out to the
 * side of it, not over the pole it turns about, where they would not. */
beside(1.3 * st.radius, null, true); key('<', { shift: true });
if (G.speedHold.set !== 0) while (G.speedHold.set !== 0) key(G.speedHold.set > 0 ? '_' : '+', { shift: true });
run(600); var o0 = off(), t0 = G.t; run(1500, 100); var o1 = off();
var crept = Math.hypot(o1.e - o0.e, o1.n - o0.n, o1.u - o0.u) / (G.t - t0);
check('set to nothing, she keeps her place beside the wall', crept < 2e-5, ms(crept) + ' over ' + Math.round(G.t - t0) + ' s, ' + (V.dist(G.ship.pos, Sim.bodyPosition(st, G.sys, G.t))).toFixed(2) + ' km out');

beside(5 * st.radius); key('<', { shift: true }); key('+', { shift: true }); G.warpIndex = 2; run(300);
check('it holds with the clock wound up', G.speedHold && Math.abs(V.dot(rel(), G.ship.fwd) - 0.001) < 5e-5, ms(V.dot(rel(), G.ship.fwd)) + ' at x25');
G.warpIndex = 0; var bb = Sim.portBasis(st, G.sys, G.t);
G.ship.pos = V.addScaled(G.ship.pos, bb.up, 200); H.frame(16);
check('too far from the station, it lets go and says why', !G.speedHold && said(/km away.*coasts/), G.message);
beside(20, { x: 2, y: 0, z: 0 }); key('<', { shift: true });
check('a station only being passed is not what it is against', G.speedHold && G.speedHold.ref.kind === 'world', G.message);
beside(5 * st.radius); G.navTarget = { kind: 'body', id: st.id }; key('<', { shift: true }); for (i = 0; i < 3; i++) key('+', { shift: true }); run(400);
check('flight assist, on a lock, does not argue with it', Math.abs(V.dot(rel(), G.ship.fwd) - 0.003) < 3e-5 && G.ship.throttle < 0.02);

/* A station's own limit on how hard a ship may burn inside it, if the game
 * has one: a stand-in for it here, at a figure of no meaning. */
var had = global.StationBurn;
beside(5 * st.radius); key('<', { shift: true }); G.fine = 0.5;
global.StationBurn = { limitFor: function () { return 0.0015; } };
for (i = 0; i < 8; i++) key('+', { shift: true });
most = 0; for (i = 0; i < 500; i++) { H.frame(16); most = Math.max(most, V.len(G.ship.thrust)); }
check('it keeps under a station\'s limit, whatever the fine burn is set to', Math.abs(most - 0.0015) < 1e-9 && Math.abs(V.dot(rel(), G.ship.fwd) - 0.008) < 3e-5, (most * 1000).toFixed(2) + ' m/s²');
if (had) global.StationBurn = had; else delete global.StationBurn;
G.fine = 0.08;

console.log('--- a set speed against a world ---');
orbit(1.7);
var world = Sim.frameBody(G.ship.pos, G.sys, G.t);
function height() { return V.dist(G.ship.pos, Sim.bodyPosition(world, G.sys, G.t)) - world.radius; }
key('<', { shift: true });
check('in orbit it is against the world', G.speedHold.ref.kind === 'world' && G.speedHold.ref.id === world.id && !G.speedHold.ref.ground, G.message);
var per = 2 * Math.PI * Math.sqrt(Math.pow(height() + world.radius, 3) / world.mu), a0 = height(), end = G.t + per;
f0 = G.ship.thrusterFuel; G.warpIndex = 4; for (i = 0; i < 40000 && G.t < end; i++) H.frame(16);
check('once round, the orbit is the orbit and the tank is nearly as it was', G.speedHold && Math.abs(height() - a0) < 0.03 * a0 && f0 - G.ship.thrusterFuel < 0.02 * G.ship.thrusterCap,
  height().toFixed(1) + ' km from ' + a0.toFixed(1) + ', ' + (f0 - G.ship.thrusterFuel).toFixed(3) + ' of ' + G.ship.thrusterCap + ' t');
G.warpIndex = 0;
G.fine = 0.08; var sp0 = G.speedHold.set; G.keys.shift = true; G.keys.w = true; run(30); G.keys = {}; run(2);
check('a burn moves the setting here too', G.speedHold && Math.abs(G.speedHold.set - sp0) > 1e-6, ms(sp0) + ' to ' + ms(G.speedHold.set));
key('<', { shift: true }); check('its own key lets go', !G.speedHold && said(/Set speed off/));

/* Down onto somewhere with no air: a kilometre up, stopped, nose level. */
var bare = G.sys.bodies.filter(function (b) { return (b.kind === 'moon' || b.kind === 'planet') && !b.atmosphere && !b.gasGiant && b.radius > 300 && b.mu / (b.radius * b.radius) > 5e-4 && b.mu / (b.radius * b.radius) < 0.6 * G.ship.maxAccel; })[0];
check('kawartha has a bare world to come down on', !!bare, bare && bare.name + ', ' + (bare.mu / (bare.radius * bare.radius) * 1000).toFixed(1) + ' m/s² against ' + (G.ship.maxAccel * 1000).toFixed(1));
function above(b, km, noseUp) {
  orbit(1.5, b.id); var c = Sim.bodyPosition(b, G.sys, G.t), u = V.norm(V.sub(G.ship.pos, c)), s = G.ship;
  s.pos = V.addScaled(c, u, Sim.surfaceRadius ? Math.max(b.radius + km, b.radius + km) : b.radius + km);
  s.vel = Sim.surfaceVelocity(b, s.pos, G.sys, G.t);
  s.right = V.norm(V.cross(Math.abs(u.z) < 0.9 ? { x: 0, y: 0, z: 1 } : X, u)); s.fwd = V.norm(V.cross(u, s.right)); s.up = u;
  if (noseUp) { var t = s.fwd; s.fwd = u; s.up = V.scale(t, -1); }
  G.trajectory = null; world = b; return u;
}
function gnd() { return V.sub(G.ship.vel, Sim.surfaceVelocity(world, G.ship.pos, G.sys, G.t)); }
if (bare) {
  above(bare, 12); key('<', { shift: true });
  check('low down it is against the ground', G.speedHold.ref.ground && said(/ground/), G.message);
  G.speedHold.set = 0; a0 = height(); run(1200);
  check('set to nothing, she stands on the engine', Math.abs(height() - a0) < 0.005 && V.len(gnd()) < 3e-4, ((height() - a0) * 1000).toFixed(1) + ' m, ' + ms(V.len(gnd())));
  G.keys.f = true; G.keys.shift = true; run(120); G.keys = {}; run(3);
  var fall = G.speedHold.set; a0 = height(); t0 = G.t; run(1200);
  var rate = (a0 - height()) / (G.t - t0);
  check('pushed down and let go, she comes down at that and gets no faster', fall > 5e-4 && Math.abs(rate - fall) < 0.05 * fall + 3e-4, ms(fall) + ' set, ' + ms(rate) + ' down');
  G.keys = {}; key('x'); run(30);
  check('and X lets the world have her', V.len(gnd()) > fall);
}

console.log('--- with the vector assist ---');
orbit(1.7); world = Sim.frameBody(G.ship.pos, G.sys, G.t); G.vector = true;
G.ship.vel = V.addScaled(Sim.bodyVelocity(world, G.sys, G.t), G.ship.fwd, 0.05);
key('<', { shift: true }); G.speedHold.set = 0.05; G.keys.arrowleft = true; run(40); G.keys = {}; run(900);
var wr = V.sub(G.ship.vel, Sim.bodyVelocity(world, G.sys, G.t));
check('against a world the nose leads, because it was asked to', V.dot(V.norm(wr), G.ship.fwd) > 0.999 && Math.abs(V.len(wr) - 0.05) < 1e-3, ms(V.len(wr)));
var airy = G.sys.bodies.filter(function (b) { return (b.kind === 'planet' || b.kind === 'moon') && b.atmosphere && b.radius < 9000 && b.mu / (b.radius * b.radius) < 0.8 * G.ship.maxAccel; })[0];
if (airy) {
  above(airy, Math.min(10, airy.atmosphere.top * 0.4)); G.vector = true; H.frame(16);
  key('<', { shift: true }); G.speedHold.set = 0; for (i = 0; i < 12; i++) key('+', { shift: true });
  run(300); a0 = height(); run(1200);
  check('over ' + airy.name + ' the hover keeps her height and this gives her way on', Math.abs(height() - a0) < 0.02 && Math.abs(V.dot(gnd(), G.ship.fwd) - G.speedHold.set) < 1e-3,
    ms(V.dot(gnd(), G.ship.fwd)) + ' of ' + ms(G.speedHold.set) + ', height ' + ((height() - a0) * 1000).toFixed(1) + ' m out');
} else check('an airy world to hover over', false);

console.log('--- the help says the keys ---');
G.showHelp = true; var words = '';
for (i = 0; i < 12; i++) { G.helpPage = i; H.frame(16); words += ' ' + H.texts.join(' '); }
G.showHelp = false;
check('all of them', /Shift \+ \./.test(words) && /Shift \+ ,/.test(words) && /fine burn stronger/.test(words));

console.log('passed ' + pass + ' ok, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
