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

/* ---- T WHILE SHE IS BEING FLOWN IN --------------------------------------
 * It said "Auto-dock cancelled" and the ride went on to the berth. Now it
 * stops her and hands her over until she is down on the green outline
 * (ridestop.test.js has every design), and past it the words say so. */
console.log('--- T on the way in ---');
function ride(upTo, key) {
  s.docked = null; s.departed = null; s.arrival = null; s.rideStopped = null; s.deckRest = null; s.cleared = {}; s.cleared[port.id] = true; s.hull = s.hullMax;
  G.dockTarget = port; G.autodock = { mode: 'dock', target: port, lock: { kind: 'body', id: port.id }, phase: 'close', elapsed: 0 }; G.handSaid = null; G.wasDocked = false;
  const h = Sim.shipArrivalPose(s, port, G.sys, G.t, berth, 0, false), b = Sim.portBasis(port, G.sys, G.t);
  const away = V.norm(V.sub(h.pos, b.entrance.pos));
  s.pos = V.addScaled(h.pos, away, 3); s.vel = h.vel; s.fwd = V.scale(away, -1);
  Sim.beginArrival(s, port, G.sys, G.t);
  const lead = s.arrival.lead, by = lead + Sim.rideStopBy(port, s.arrival.berth), at = upTo(lead, by, s.arrival.dur);
  while (s.arrival && G.t - s.arrival.at < at) H.frame(100);
  const n = (G.msgLog || []).length; H.key(key || 't');
  return { after: (G.msgLog || []).slice(n).map(function (m) { return m.text; }), was: G.message };
}
const loose = [], hurt = [], silent = [], notDown = [], again = [];
[function () { return 2; }, function (lead) { return lead - 1; }, function (lead) { return lead + 1; }, function (lead) { return lead + 4; },
 function (lead, by) { return lead + 0.55 * (by - lead); }, function (lead, by) { return lead + 0.62 * (by - lead); }].forEach(function (f, i) {
  const u = i === 3 ? 'u' : 't', w = ride(f, u), hp = s.hull, tag = 'stop ' + (i + 1);
  if (G.autodock || !/Auto-dock off\. Stopping her/.test(G.message) || /cancelled/.test(G.message)) silent.push(tag + ' ' + G.message);
  for (let k = 0; k < 90 && s.arrival; k++) H.frame(100);
  if (s.arrival) { loose.push(tag + ' never let go'); return; }
  H.frame(50);
  if (!/yours to fly in.*green outline/.test(G.message)) silent.push(tag + ' ' + G.message);
  const inside = !!Sim.insideStation(s.pos, G.sys, G.t);
  if (inside === /T: have us/.test(G.message)) silent.push(tag + ' offers the wrong thing: ' + G.message);
  /* Six seconds with nobody touching anything. */
  for (let k = 0; k < 60; k++) H.frame(100);
  if (s.arrival || s.docked) loose.push(tag + ' taken in the air');
  if (s.hull < hp || s.crashed) hurt.push(tag);
  if (!Sim.landingMark(s, port) || !s.cleared[port.id] || s.departed) loose.push(tag + ' lost the outline');
  H.key('t');
  if (inside ? !!G.autodock : !G.autodock) again.push(tag + ' ' + G.message);
  G.autodock = null;
  let low = 0.004;
  for (let k = 0; k < 200 && !s.arrival && !s.docked; k++) { low -= 0.0001; over(Math.max(0, low), 0); H.frame(50); }
  if (!(s.arrival || s.docked) || low > 0.0007) notDown.push(tag + ' ' + (low * 1e3).toFixed(1) + ' m');
});
check('T stops her and hands her over, from six kinds of place', !loose.length, loose.join(', '));
check('...in words that are true', !silent.length, silent.join(' | '));
check('...unhurt, left alone for six seconds', !hurt.length, hurt.join(', '));
check('...and the clamps have her once she is down on the outline', !notDown.length, notDown.join(', '));
check('T again: outside it brings her in, inside it says to clear the doors', !again.length, again.join(' | '));
/* Down on the outline, and past it. */
ride(function (lead, by) { return by - 1; });
check('down on the outline, T says the station has her', /Too late to stop: she is down on the green outline/.test(G.message) && !!s.arrival && !s.arrival.stop, G.message);
ride(function (lead, by) { return by + 2; });
check('past the outline, T says the autopilot still has her', /Too late to stop: she is past the green outline/.test(G.message) && !!s.arrival && !s.arrival.stop, G.message);
for (let k = 0; k < 3000 && s.arrival; k++) H.frame(100);
check('...and it takes her to her berth', s.docked === port.id);

console.log(fail ? '\n' + fail + ' FAILED, ' + pass + ' passed' : '\nall ' + pass + ' passed');
process.exit(fail ? 1 : 0);
