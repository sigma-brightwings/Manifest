/* gravkey.test.js - Shift+K and the grav-drive, in the whole game
 * (2026-12-12). gravdrive.test.js pins what the drive does in the sim;
 * this pins that the game runs it: the key switches it, unfitted it says
 * so, a frame loop with it on beside a rock sets her down, and a rock shot
 * out from under her is told to the pilot.
 *
 *     node test/gravkey.test.js
 */
'use strict';
var H = require('./headless-boot.js');
var G = H.G, V = global.V, Sim = global.Sim, Rings = global.Rings, Mining = global.Mining;
var pass = 0, fail = 0;
function check(n, c, d) {
  if (c) { pass++; console.log('  ok   ' + n + (d ? '   ' + d : '')); }
  else { fail++; console.log('  FAIL  ' + n + (d ? '   ' + d : '')); }
}
H.start(); G.tutorial = null;
for (var i = 0; i < 5; i++) H.frame(16);
var s = G.ship;
function said() { return G.message || ''; }

H.key('k', true);
check('unfitted, Shift+K says so and stays off', !s.gravOn && /no grav-drive fitted/i.test(said()), said());

var field = null, idx = -1;
(G.sys.belts || []).forEach(function (b) { (b.fields || []).forEach(function (f) {
  if (field) return;
  for (var k = 0; k < f.count; k++) { var z = Rings.fieldMember(f, k, G.sys, G.t).size; if (z >= 0.1 && z < 0.8) { field = f; idx = k; return; } }
}); });
var slot = Object.keys(s.fit).filter(function (k) { return /^utility/.test(k); })[0] || Object.keys(s.fit)[0];
s.fit[slot] = 'gravdrive'; Sim.refreshShip(s);
var m = Rings.fieldMember(field, idx, G.sys, G.t), bs = Rings.rockBasis(m, G.t);
s.docked = null; s.dockedAt = null; s.tether = null; s.landed = false; s.landedOn = null; s.landedAt = null;
s.pos = V.add(m.pos, V.scale(bs.right, m.size + 0.05)); s.vel = V.clone(m.vel);
s.gear = true; s.thrust = V.zero(); s.throttle = 0; G.aboard = null; G.walk = null; G.viewMode = 'cockpit'; G.warpIndex = 0;
H.key('k', true);
check('fitted, Shift+K switches it on', s.gravOn === true && /grav-drive on/i.test(said()), said());
var threw = null, frames = 0;
/* H.frame keeps only the last frame's text, so the line is looked for as she settles. */
var sawHold = null;
try {
  for (; frames < 4000 && !s.landed; frames++) {
    H.frame(16);
    if (!sawHold) sawHold = (H.texts || []).filter(function (t) { return /GRAV-DRIVE HOLDS/.test(t); })[0] || null;
  }
} catch (e) { threw = e; }
check('the frame loop raises nothing', !threw, threw ? String(threw.stack || threw).slice(0, 300) : '');
check('and sets her down on the rock', s.landed && s.landedOn && s.landedOn.kind === 'rock' && !s.crashed, 'after ' + frames + ' frames');
check('the HUD said what it had hold of', !!sawHold, sawHold);
check('and once down, only that it is on', (H.texts || []).some(function (t) { return /GRAV-DRIVE ON/.test(t); }));
/* THE OUTSIDE CAMERA STAYS OUT OF THE ROCK (2026-12-12). Seen in the browser:
 * Enter for the exterior view, and the eye was 19 m inside the rock looking
 * at the back of its faces, the ship nowhere. The open-ground clamp keeps
 * the eye off a world's sphere; a rock's ground is the face she stands on. */
console.log('--- the outside view on a rock ---');
(function () {
  var s = G.ship, V = global.V;
  if (!s.landed || !s.landedOn || !s.landedOn.rockRef) { check('(she is not on a rock here, nothing to look at)', true); return; }
  G.viewMode = 'orbit'; G.followShip = true; G.aboard = null; G.walk = null;
  var worst = Infinity, seen = 0;
  [[0.7, 0.38], [0.7, -1.2], [2.6, -0.6], [4.4, 0.9], [5.5, -1.5], [1.9, 3.0]].forEach(function (yp) {
    G.cam.yaw = yp[0]; G.cam.pitch = yp[1]; G.cam.dist = 0.0744;
    H.frame(16); H.frame(16);
    if (!G.cam.eye) return;
    seen++;
    worst = Math.min(worst, V.dot(V.sub(G.cam.eye, s.pos), s.up) + 0.004);
  });
  check('the camera has an eye to ask about', seen === 6);
  check('from every side asked, the eye is above the face she stands on', worst > 0, (worst * 1000).toFixed(1) + ' m above it at the lowest');
})();


/* A drone planted here, in the whole game: N through the real key. */
var Cl = global.Claims, bkey = ((G.here && G.here.id) || 'sys') + ':' + s.landedOn.rockRef.beltId;
G.claims = G.claims || {}; G.claims[bkey] = { key: bkey, body: s.landedOn.rockRef.beltId, name: 'belt', t: G.t, until: G.t + 365 * 86400 };
G.surveys = G.surveys || {}; G.surveys[bkey] = { cov: 1 };
s.drones = 1;
H.key('n');
check('N plants a drone on the rock', (G.drones || []).length === 1 && G.drones[0].rock && s.drones === 0, said());
var sawPtr = null;
for (var pf = 0; pf < 5 && !sawPtr; pf++) { H.frame(16); sawPtr = (H.texts || []).filter(function (t) { return /YOUR DRONE/.test(t); })[0] || null; }
check('and it is marked on the HUD', !!sawPtr, sawPtr);
G.shattered = G.shattered || {}; G.shattered[Mining.rockKey(G, { id: field.id + ':' + idx })] = G.t;
H.frame(16); H.frame(16);
H.clock += 1500; H.frame(16);
check('the drone on it is lost with it', (G.drones || []).length === 0);
check('her rock destroyed: adrift', !s.landed, said());
H.key('k', true);
check('Shift+K again switches it off', s.gravOn === false);

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
