/* barsky.test.js - the planet in the bar's window, at every station in orbit
 * (2026-12-23).
 *
 *     node test/barsky.test.js
 *
 * Filming 1.9.0-a found the planet in the bar's window at about one station
 * in nine: a station's up is its orbit normal (sim.js stationBasis), so the
 * planet sits on the deck's horizon, and the window, on whatever wall the
 * deck plan put it, mostly looked the other way. main.js barSkyFrame now
 * turns the world drawn behind the glass (walk.js viewSky) so the planet
 * stands out of the window with its top edge just under level.
 *
 * On the whole game booted headless: every station in orbit in a spread of
 * systems is docked at, its deck walked out onto, and a walker stood a metre
 * back from the glass. A ray from that eye through the pane is cast at the
 * planet's centre, at its top edge, and at the sky five degrees over it, in
 * the turned frame. All three must come through the glass. And the turn
 * touches nothing else: the deck's own frame and plan are the same after it.
 * Whether it looks right is a playtest (and was looked at headless, Dec 23). */
'use strict';
global.window = global;
require('../src/ports.js');
/* Real station art for the three models stationberths.test.js loads (the
 * whole library peaks over 4 GB); the rest are the unmodelled hall, whose
 * deck has its bar window all the same. */
['spine-m', 'ring-m', 'yard-m'].forEach(function (id) { if (global.PortLib && global.PortLib[id]) global.PortGeo.load(id); });
var H = require('./headless-boot.js');
var G = H.G, Sim = global.Sim, Walk = global.Walk;

var pass = 0, fail = 0;
function ok(c, msg, extra) {
  if (c) { pass++; console.log('  ok   ' + msg + (extra ? '   ' + extra : '')); }
  else { fail++; console.log('  FAIL ' + msg + (extra ? '   ' + extra : '')); }
}
function n3(a) { var l = Math.hypot(a[0], a[1], a[2]); return [a[0] / l, a[1] / l, a[2] / l]; }
function deck(F, d) { return [d[0] * F.right.x + d[1] * F.right.y + d[2] * F.right.z, d[0] * F.up.x + d[1] * F.up.y + d[2] * F.up.z, d[0] * F.fwd.x + d[1] * F.fwd.y + d[2] * F.fwd.z]; }
/* Does a ray from a metre back of the glass's foot, centred, at standing eye
 * height, in world direction `dw`, come through the pane (inside its frame)? */
function through(F, v, dw) {
  var d = deck(F, dw), zF = v.z - v.out, zW = v.z - 0.02, eye = [(v.x0 + v.x1) / 2, Walk.EYE, zF - 1.0];
  var yB = v.foot + 0.06, yT = v.top - 0.06;
  var zB = zF + (zW - zF) * (yB - v.foot) / (v.top - v.foot), zT = zF + (zW - zF) * (yT - v.foot) / (v.top - v.foot);
  var ny = -(zT - zB), nz = yT - yB, den = ny * d[1] + nz * d[2];
  if (Math.abs(den) < 1e-12) return false;
  var t = (ny * (yB - eye[1]) + nz * (zB - eye[2])) / den;
  if (!(t > 0)) return false;
  var x = eye[0] + d[0] * t, y = eye[1] + d[1] * t;
  return x >= v.x0 + 0.06 && x <= v.x1 - 0.06 && y >= yB && y <= yT;
}
/* Directions round the planet: its centre, a point at angle a off it on the
 * side towards the frame's up. */
function off(F, p, a) {
  var u = [F.up.x, F.up.y, F.up.z], pu = u[0] * p[0] + u[1] * p[1] + u[2] * p[2];
  u = n3([u[0] - p[0] * pu, u[1] - p[1] * pu, u[2] - p[2] * pu]);
  return n3([p[0] * Math.cos(a) + u[0] * Math.sin(a), p[1] * Math.cos(a) + u[1] * Math.sin(a), p[2] * Math.cos(a) + u[2] * Math.sin(a)]);
}
function copyFrame(F) {
  var o = {};
  ['pos', 'right', 'up', 'fwd'].forEach(function (k) { o[k] = { x: F[k].x, y: F[k].y, z: F[k].z }; });
  return o;
}
function shape(plan) {
  return plan.rooms.map(function (r) { return [r.id, r.kind, r.x0, r.x1, r.z0, r.z1, r.y1].join(','); }).join(';') + '|' + plan.doors.length;
}
function sameFrame(a, b) {
  return ['pos', 'right', 'up', 'fwd'].every(function (k) { return a[k].x === b[k].x && a[k].y === b[k].y && a[k].z === b[k].z; });
}

H.start('kawartha');
for (var i = 0; i < 3; i++) H.frame(16);

var want = { s446: 1, s88: 1, s14: 1 };   // Longshore (filmed), the largest planet, a station round a moon
var stars = G.galaxy.stars.filter(function (s, k) { return k < 12 || want[s.id]; });
var small = [];                       // centre out of the glass with the planet not filling it
var n = 0, before = 0, centre = 0, edge = 0, star = 0, untouched = 0, orbitHost = 0, none = [];
stars.forEach(function (st) {
  G.walk = null; G.aboard = null; G.ship.docked = null;
  G.enterSystem(st);
  G.sys.ports.forEach(function (p) {
    if (p.surface || p.seaPlatform) return;
    G.walk = null; G.aboard = null;
    Sim.dockShip(G.ship, p, G.sys, G.t);
    G.startWalk();
    var plan = G.walk && G.walk.plan, bar = plan && plan.rooms.filter(function (r) { return r.kind === 'bar'; })[0];
    if (!bar || !bar.view) return;
    n++;
    var host = p.parentBody;
    if (host && host.kind !== 'star') orbitHost++;
    G.walk.x = (bar.view.x0 + bar.view.x1) / 2; G.walk.z = bar.view.z - bar.view.out - 1.0;
    var ss = Sim.bodyState(p, G.sys, G.t), hs = Sim.bodyState(host, G.sys, G.t);
    var to = n3([hs.pos.x - ss.pos.x, hs.pos.y - ss.pos.y, hs.pos.z - ss.pos.z]);
    var dist = Math.hypot(hs.pos.x - ss.pos.x, hs.pos.y - ss.pos.y, hs.pos.z - ss.pos.z), angR = Math.asin(host.radius / dist);
    var F = G.stationFrameFor(plan), F0 = copyFrame(F), shape0 = shape(plan);
    if (through(F, bar.view, to)) before++;
    var S = G.barSkyFrame(F);
    if (!S) { none.push(st.id + '/' + p.id); return; }
    if (through(S, bar.view, to)) centre++; else if (angR < Math.PI / 4) small.push(st.id + '/' + p.id);
    if (through(S, bar.view, off(S, to, angR * 0.98))) edge++;
    if (through(S, bar.view, off(S, to, angR + 5 * Math.PI / 180))) star++;
    if (sameFrame(F, F0) && sameFrame(G.stationFrameFor(plan), F0) && shape(plan) === shape0) untouched++;
  });
});
console.log('  ' + n + ' stations in orbit with a bar window in ' + stars.length + ' systems; the planet\'s centre was in the glass at ' + before + ' before the turn');
ok(n > 50 && orbitHost === n, 'every one of them is round a planet or a moon', orbitHost + '/' + n);
ok(none.length === 0, 'every one has a sky to turn', none.length ? none.slice(0, 5).join(', ') : '');
ok(edge === n, "the planet's top edge comes through the glass at every one", edge + '/' + n);
ok(star === n, 'and the stars over it', star + '/' + n);
/* By the reason and not by a count (2026-12-26): a planet more than 45
 * degrees either side of its centre cannot fit, and how many stations hang
 * that low goes up whenever more are built. */
ok(!small.length && centre > n * 0.9, "and its centre, but where a planet is so close it fills the view", centre + '/' + n + (small.length ? '; ' + small.join(', ') : ''));
ok(untouched === n, "the deck's own frame and plan are what they were", untouched + '/' + n);

console.log('\n' + pass + ' ok, ' + fail + ' FAIL');
if (fail) process.exit(1);
