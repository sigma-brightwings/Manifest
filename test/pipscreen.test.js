/* pipscreen.test.js - drop pips on the survey map, in the whole game
 * (2026-12-12). pips.test.js pins the release; this pins that the screen
 * places them: D on a pinned cell sets a pip from orbit and clears it on a
 * second press, Shift+D still drops at once, the cell is named X/Y on the
 * flat map and by latitude and longitude on the globe, both maps draw with
 * a pip on them, and the flight loop releases one as she passes over.
 *
 *     node test/pipscreen.test.js
 */
'use strict';
var H = require('./headless-boot.js');
var G = H.G, V = global.V, Sim = global.Sim, Sv = global.Survey, Cl = global.Claims;
var pass = 0, fail = 0;
function check(n, c, d) {
  if (c) { pass++; console.log('  ok   ' + n + (d ? '   ' + d : '')); }
  else { fail++; console.log('  FAIL  ' + n + (d ? '   ' + d : '')); }
}
/* The scanner paints its map on canvases of its own. Give the headless
 * document ones that take any call and hand back pixels of the size asked,
 * which is all the map and the globe's wrap need to run. */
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
      if (k === 'fillText') return function (x) { (H.texts = H.texts || []).push(String(x)); };
      return function () {};
    },
    set: function (t, k, v) { t[k] = v; return true; }
  });
  cv.getContext = function () { return ctx; };
  return cv;
}
global.document.createElement = fakeCanvas;
H.start(); G.tutorial = null;
for (var i = 0; i < 5; i++) H.frame(16);
var s = G.ship, here = (G.here && G.here.id) || 'sys';
var world = G.sys.bodies.filter(function (b) {
  if (b.kind !== 'planet' && b.kind !== 'moon') return false;
  var m = Sv.groundMap(b, G.sys); if (!m || !m.grade.ores) return false;
  var n = 0; for (var c = 0; c < Sv.NCELL; c += 97) if (m.grade.ores[c] > 0.05) n++;
  return n > Sv.NCELL / 97 * 0.5 && !b.atmosphere;
})[0] || G.sys.bodies.filter(function (b) { return b.kind === 'planet' || b.kind === 'moon'; })[0];
var key = here + ':' + world.id;
var all = new Uint8Array(Sv.NCELL); for (var c = 0; c < Sv.NCELL; c++) all[c] = 1;
G.surveys[key] = { key: key, kind: 'world', name: world.name, body: world.id, cov: 1, t: G.t, cells: Sv.packCells(all), grade: 1 };
G.claims[key] = { key: key, body: world.id, name: world.name, t: G.t, until: G.t + 365 * 86400 };
/* A polar orbit at 1.5 radii. */
var o = Sim.polarOrbit(world, G.sys, G.t, world.radius * 0.5, 0);
s.docked = null; s.dockedAt = null; s.tether = null; s.landed = false; s.landedOn = null; s.landedAt = null;
s.pos = o.pos; s.vel = o.vel; s.thrust = V.zero(); s.throttle = 0; s.drones = 1; s.thrusterFuel = Math.max(s.thrusterFuel || 0, 5);
G.navTarget = { kind: 'body', id: world.id }; G.aboard = null; G.walk = null; G.warpIndex = 0;
/* The map draws only for a ship with an instrument. */
var us = Object.keys(s.fit).filter(function (k) { return /^utility/.test(k) && s.fit[k] !== 'cargoscoop'; })[0] || Object.keys(s.fit).filter(function (k) { return /^utility/.test(k); })[0];
s.fit[us] = 'surveyscan'; Sim.refreshShip(s);
function said() { return G.message || ''; }
/* The cell her track crosses a sixth of an orbit ahead. */
var period = 2 * Math.PI * Math.sqrt(Math.pow(world.radius * 1.5, 3) / world.mu);
var ghost = { pos: V.clone(s.pos), vel: V.clone(s.vel) };
var probe = Sim.makeShip(ghost.pos, ghost.vel); Sim.refreshShip(probe);
Sim.advanceShip(probe, G.sys, G.t, period / 6, 3000);
var spot = Sim.landSpot(world, G.sys, G.t + period / 6, probe.pos), cell = Sv.cellOfLatLon(spot.lat, spot.lon);
G.scanUI = G.scanUI || { layer: 'res', filter: 0, lines: true, style: 0, sweep: 1, zoom: 0, plane: 'xy' };
G.scanUI.pin = { key: key, cell: cell };

console.log('--- D on the pinned cell ---');
G.scanUI.globe = false;
global.Screens.scannerKey('d', { shiftKey: false });
check('D from orbit sets a pip, and drops nothing', (G.pips || []).length === 1 && G.pips[0].cell === cell && (G.drones || []).length === 0, said());
check('named X and Y on the flat map', /Pip set at X \d+   Y [+-]\d/.test(said()), said());
global.Screens.scannerKey('d', { shiftKey: false });
check('D again clears it', G.pips.length === 0 && /Pip cleared at X/.test(said()), said());
G.scanUI.globe = true;
global.Screens.scannerKey('d', { shiftKey: false });
check('on the globe it is named by latitude and longitude', G.pips.length === 1 && /Pip set at \d+° [NS]  \d+° [EW]/.test(said()), said());

console.log('--- both maps draw with a pip on them ---');
var threw = null, sawFlat = null, sawGlobe = null;
try {
  H.key('F3', true);
  G.scanUI.globe = false;
  for (var f = 0; f < 6; f++) { H.frame(16); sawFlat = sawFlat || (H.texts || []).filter(function (t) { return /DROP PIP/.test(t); })[0]; }
  G.scanUI.globe = true;
  for (var g = 0; g < 6; g++) { H.frame(16); sawGlobe = sawGlobe || (H.texts || []).filter(function (t) { return /DROP PIP/.test(t); })[0]; }
} catch (e) { threw = e; }
check('nothing raised', !threw, threw ? String(threw.stack || threw).slice(0, 300) : '');
check('the flat map offers to clear the pip under the pin', /CLEAR DROP PIP/.test(sawFlat || ''), sawFlat);
check('and so does the globe', /CLEAR DROP PIP/.test(sawGlobe || ''), sawGlobe);
var note = (H.texts || []).filter(function (t) { return /Shift\+D drops now/.test(t); })[0];
check('the strip says what D and Shift+D do, with the globe\'s coordinates', !!note && /PIP \d+° [NS]/.test(note), note);

console.log('--- the pass, flown by the game ---');
G.panel = 0; G.warpIndex = 0;
threw = null;
var frames = 0, fuel0 = s.thrusterFuel;
try {
  /* A third of an orbit of game time, in frames of real time at warp. */
  G.warpIndex = 6;
  for (; frames < 6000 && G.pips.length; frames++) H.frame(16);
} catch (e2) { threw = e2; }
check('the flight loop raises nothing', !threw, threw ? String(threw.stack || threw).slice(0, 300) : '');
check('and the pod went as she passed over it', G.pips.length === 0 && (G.drones || []).length === 1 && s.drones === 0, 'after ' + frames + ' frames; ' + said());
check('onto the pip\'s cell', G.drones[0] && Sv.cellOfLatLon(G.drones[0].at.lat, G.drones[0].at.lon) === cell);

console.log('--- Shift+D is the drop at once ---');
s.drones = 1; s.thrusterFuel = 5;
var other = (cell + 5 * Sv.LON_BINS + 7) % Sv.NCELL;
G.scanUI.pin = { key: key, cell: other };
var before = G.drones.length;
global.Screens.scannerKey('d', { shiftKey: true });
check('Shift+D drops now, as D used to', G.drones.length === before + 1 || /Drone: /.test(said()), said());
check('and sets no pip', G.pips.length === 0);

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
