/* setdownplay.test.js - an auto-dock interrupted, and the landing after it, in
 * the whole game.
 *
 *     node test/setdownplay.test.js
 *
 * Astra's design, 2026-12-26: a pilot who has interrupted the auto-dock still
 * has to set down in the highlighted area for the clamps to take the ship.
 * What the clamps wait for is setdown.test.js; this is the game round them:
 * what T, the stick and the port's words do.
 */
'use strict';
global.window = global;
require('../src/ports.js');
Object.keys(global.PortLib).forEach(function (id) { if (/^(spine-m|yard-s|yard-m|cradle-m|cylinder-m|ring-m)$/.test(id)) global.PortGeo.load(id); });
const H = require('./headless-boot.js');
const G = H.G, V = global.V, Sim = global.Sim, Gen = global.Gen, R = global.Render;
let pass = 0, fail = 0;
function check(name, ok, info) {
  if (ok) pass++; else fail++;
  console.log((ok ? '  ok   ' : '  FAIL ') + name + (info !== undefined && info !== '' ? '   ' + info : ''));
}

/* ---- AN AUTO-DOCK INTERRUPTED -------------------------------------------- */
console.log('--- the auto-dock, interrupted ---');
H.start('kawartha');
G.tutorial = null;
for (let i = 0; i < 3; i++) H.frame(16);
['drawStationModel', 'drawStationInterior', 'drawMovers', 'drawStationOutworks', 'drawStationLights', 'drawShipModel', 'drawPortPart', 'paintMesh'].forEach(function (k) { if (R[k]) R[k] = function () { return 0; }; });
const s = G.ship;
const port = G.sys.ports.filter(function (p) { return !p.surface && !p.seaPlatform && p.docking && Gen.berthRoute(p, Sim.assignBerth(s, p)); })[0];
const berth = Sim.assignBerth(s, port), r = port.radius;
const inAir = [], held = [];
let stops = 0;
/* From the edge of the envelope to just outside the doors, on the line in. */
[8, 5, 3, 2, 1, 0.5, 0.1, 0].forEach(function (far) {
  if (s.docked) Sim.undockShip(s, G.sys, G.t, 0.003);
  s.docked = null; s.arrival = null; s.departed = null; s.cleared = {}; s.lentBay = null; s.deckRest = null; s.gear = true;
  G.autodock = null; G.dockTarget = port; G.handSaid = null; G.deckSaid = null; G.viewMode = 'orbit'; G.warpIndex = 0;
  G.focus = port; G.navTarget = { kind: 'body', id: port.id };
  function place() {
    const h = Sim.shipArrivalPose(s, port, G.sys, G.t, berth, 0, false), b = Sim.portBasis(port, G.sys, G.t);
    const away = V.norm(V.sub(h.pos, b.entrance.pos));
    s.pos = V.addScaled(h.pos, away, far); s.vel = h.vel; s.fwd = V.scale(away, -1);
  }
  place(); s.cleared[port.id] = true;
  H.key('t'); if (!G.autodock) H.key('t');
  const flying = !!G.autodock;
  H.frame(33);
  if (s.arrival) return;             // already carried in: nothing left to interrupt
  /* The stick. */
  G.autodock = null; stops++;
  for (let k = 0; k < 60; k++) { place(); s.vel = Sim.bodyState(port, G.sys, G.t).vel; H.frame(100); if (s.arrival || s.docked) { inAir.push(far + ' km'); break; } }
  if (!flying) held.push(far + ' km');
});
check('stopped anywhere on the way in, the clamps leave her to it', stops >= 5 && !inAir.length && !held.length, stops + ' places' + (inAir.length ? '; taken at ' + inAir.join(', ') : '') + (held.length ? '; T did nothing at ' + held.join(', ') : ''));
/* And from there she sets down on the outline, first beside it. */
function over(low, off) {
  const q = Sim.clampState(s, port, G.sys, G.t), m = Sim.landingMark(s, port), b = Sim.portBasis(port, G.sys, G.t), D = m.deck;
  const c = Math.cos(m.a), k = Math.sin(m.a);
  s.fwd = V.addScaled(V.scale(b.east, c), b.north, k); s.up = V.clone(b.up); s.right = V.addScaled(V.scale(b.east, k), b.north, -c);
  const e = D.x * r + k * off, o = D.y * r - c * off;
  s.pos = V.addScaled(V.addScaled(V.addScaled(b.entrance.pos, b.east, e), b.north, o), b.up, D.z * r + q.rest + low);
  s.vel = V.clone(b.entrance.vel);
}
const said = function (re) { return (G.msgLog || []).filter(function (m) { return re.test(m.text); }).length; };
s.arrival = null; s.docked = null; s.departed = null; s.cleared = {}; s.cleared[port.id] = true; G.autodock = null; G.dockTarget = port; G.deckSaid = null;
const mk = Sim.landingMark(s, port), off = mk.w / 2 + mk.margin + 0.006;
for (let k = 0; k < 40; k++) { over(0.004, 0); H.frame(50); }
check('held over the outline, nor there', !s.arrival && !s.docked);
/* Where there is deck beside it: how far, and which way, is the station's. */
[1, -1, 2, -2, 4, -4].forEach(function (f) { for (let k = 0; k < 40 && !s.arrival && !s.deckRest; k++) { over(0.0005 - 0.00025 * k, off * f); H.frame(50); } });
check('set down beside it, she is told where to go', !s.arrival && !s.docked && said(/off the mark.*green outline/) === 1, G.message);
let low = 0.004;
for (let k = 0; k < 200 && !s.arrival && !s.docked; k++) { low -= 0.0001; over(Math.max(0, low), 0); H.frame(50); }
check('set down on it, the lift has her', !!s.arrival && low < 0.0007, (low * 1e3).toFixed(1) + ' m up');
/* Left alone, the autopilot does the whole of it. */
s.arrival = null; s.docked = null; G.dockTarget = port; s.cleared[port.id] = true; s.departed = null;
{ const h = Sim.shipArrivalPose(s, port, G.sys, G.t, berth, 0, false); s.pos = h.pos; s.vel = h.vel; s.fwd = h.fwd; s.up = h.up; s.right = h.right; }
H.key('t'); if (!G.autodock) H.key('t');
for (let k = 0; k < 300 && !s.arrival; k++) H.frame(50);
check('and an auto-dock left alone carries her in as before', !!s.arrival && !s.arrival.reverse);

console.log(fail ? '\n' + fail + ' FAILED, ' + pass + ' passed' : '\nall ' + pass + ' passed');
process.exit(fail ? 1 : 0);
