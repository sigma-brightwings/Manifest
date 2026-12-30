/* walltouch.test.js - a station's wall stops her where she touches it.
 *
 *     node test/walltouch.test.js
 *
 * A station goes along its orbit at tens of kilometres a second, so in one
 * frame both it and the ship cross half a kilometre of space. The wall she
 * touched was found in the station's own frame and the place she was put back
 * at in the world's, somewhere along that half a kilometre: a ship drifting
 * into a wall at 5 m/s was thrown up to 610 m at 60 frames a second and 1900 m
 * at 20 (2026-12-27). Here she drifts into the walls from all round, and no
 * frame may move her further than she was going. And the autopilot, called
 * from in among the girders, brings her out of them whole: it flew straight
 * out through whatever was there, at up to 165 m/s.
 */
'use strict';
global.window = global;
require('../src/ports.js');
['spine-m', 'yard-m'].forEach(function (id) { global.PortGeo.load(id); });
global.PortGeo.unload = function () { return false; };
const H = require('./headless-boot.js');
H.lazy = true;   // frames nobody reads are not drawn: measured for this file, see headless-boot.js (2026-12-29)
const G = H.G, V = global.V, Sim = global.Sim, R = global.Render;
let pass = 0, fail = 0;
function check(name, ok, info) {
  if (ok) pass++; else fail++;
  console.log((ok ? '  ok   ' : '  FAIL ') + name + (info !== undefined && info !== '' ? '   ' + info : ''));
}
H.start('kawartha');
G.tutorial = null;
H.frame(16);
Object.keys(R).forEach(function (k) { if (/^(draw|paint)/.test(k) && typeof R[k] === 'function') R[k] = function () { return false; }; });
const s = G.ship, find = function (m) { return G.sys.ports.filter(function (p) { return !p.surface && p.docking && R.portModelFor(p) === m; })[0]; };
if (s.docked) Sim.undockShip(s, G.sys, G.t, 0.003);
function fresh() {
  s.docked = null; s.arrival = null; s.departed = null; s.landed = false; s.crashed = false; s.cleared = {}; s.hullHp = 100; s.gear = true;
  s.lastLandingHit = null; s.angRate = { pitch: 0, yaw: 0, roll: 0 }; s.thrusterFuel = global.Combat.HULLS.talon.thrusterCap;
  G.autodock = null; G.walk = null; G.warpIndex = 0;
  Sim.refreshShip(s);
}
/* Fourteen directions, evenly round a ball. */
const N = 14, ROUND = [];
for (let k = 0; k < N; k++) {
  const a = k * 2.39996, z = 1 - 2 * (k + 0.5) / N, q = Math.sqrt(1 - z * z);
  ROUND.push([q * Math.cos(a), q * Math.sin(a), z]);
}

console.log('--- drifting into the walls at 5 m/s ---');
const p = find('spine-m'), r = p.radius;
[16, 33, 50].forEach(function (ms) {
  let most = 0, met = 0, through = 0;
  ROUND.forEach(function (d) {
    const h = R.portSegmentHit('spine-m', [d[0] * 3, d[1] * 3, d[2] * 3], [0, 0, 0]);
    if (!h) return;
    fresh(); G.assist = false;
    const out = 3 * (1 - h.t) * r + 0.02;
    const at = function (t) {
      const b = Sim.portBasis(p, G.sys, t);
      return V.addScaled(V.addScaled(V.addScaled(b.entrance.pos, b.east, d[0] * out), b.north, d[1] * out), b.up, d[2] * out);
    };
    const b = Sim.portBasis(p, G.sys, G.t), dir = V.addScaled(V.addScaled(V.scale(b.east, d[0]), b.north, d[1]), b.up, d[2]);
    s.pos = at(G.t); s.vel = V.addScaled(V.sub(at(G.t + 0.5), at(G.t - 0.5)), dir, -0.005);
    const rel = function () {
      const c = Sim.portBasis(p, G.sys, G.t), x = V.sub(s.pos, c.entrance.pos);
      return [V.dot(x, c.east), V.dot(x, c.north), V.dot(x, c.up)];
    };
    const from = rel();
    let was = from, big = 0;
    for (let i = 0; i < 6000 / ms; i++) {
      H.frame(ms);
      const now = rel();
      if (R.portSegmentHit('spine-m', was.map(function (x) { return x / r; }), now.map(function (x) { return x / r; }))) through++;
      big = Math.max(big, Math.hypot(now[0] - was[0], now[1] - was[1], now[2] - was[2]) * 1000);
      was = now;
    }
    /* 30 m of drift, and a wall 20 m off. */
    if (d.reduce(function (n, x, i) { return n + x * (from[i] - was[i]); }, 0) < 0.028) met++;
    most = Math.max(most, big);
  });
  check(ms + ' ms frames: no touch moves her more than a couple of metres', met >= 5 && most < 2, met + ' walls met, at most ' + most.toFixed(1) + ' m in a frame');
  check('...and none takes her through a wall', through === 0, through ? through + ' did' : '');
});

console.log('--- the autopilot, called from in among the girders ---');
const y = find('yard-m'), LOST = [-0.7, 0.7, 0];
/* The two it lost her from first, then a few more from round there. */
ROUND.filter(function (d) { return d[0] * LOST[0] + d[1] * LOST[1] > 0.55; }).forEach(function (d) {
  [0.7, 1].forEach(function (far) {
    fresh(); G.assist = true; s.cleared[y.id] = true;
    const b = Sim.portBasis(y, G.sys, G.t), D = far * y.radius;
    s.pos = V.addScaled(V.addScaled(V.addScaled(Sim.bodyPosition(y, G.sys, G.t), b.east, d[0] * D), b.north, d[1] * D), b.up, d[2] * D);
    s.vel = Sim.bodyVelocity(y, G.sys, G.t);
    G.dockTarget = y; G.navTarget = { kind: 'body', id: y.id };
    H.key('t'); if (!G.autodock) H.key('t');
    const t0 = G.t, on = !!G.autodock;
    while (G.t - t0 < 300 && !s.arrival && !s.docked && !s.crashed && s.hullHp > 0) H.frame(50);
    check('from ' + d.map(function (x) { return x.toFixed(1); }).join(', ') + ' at ' + far + ' radii: brought in whole', on && !!(s.arrival || s.docked) && s.hullHp === 100,
          (G.t - t0).toFixed(0) + ' s, hull ' + s.hullHp.toFixed(0));
  });
});

console.log('\n' + (fail ? fail + ' FAILED, ' : 'all ') + pass + ' passed');
process.exit(fail ? 1 : 0);
