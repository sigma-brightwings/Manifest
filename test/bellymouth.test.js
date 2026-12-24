/* bellymouth.test.js - down through her belly, and what colour the words
 * are (2026-12-24).
 *
 *     node test/bellymouth.test.js
 *
 * Astra: "upon passing through the bottom of my [Tallyman], I got a weird
 * clipping artifacting glitch that looked like it was something that was
 * only 1 pixel wide". Drawn frame by frame off the game's own draw list, it
 * was the hazard rim round the airlock's well: it stands 4 mm off a floor
 * the well's walls stopped at, and from down the ramp its edge showed
 * through that slit as a broken yellow line. On all 23 hulls. Beside it,
 * the walls hung 3 cm past the hazard band at her mouth, with no thickness;
 * and on a station's deck her airlock was drawn twice in the same place.
 *
 * And: "color of the control for going up or down ... that's usually meant
 * for the buttons, not the text that describes what the item does, and red
 * text indicates inaccessible".
 *
 * Holds, for every hull with a way out through her belly:
 *   - from below her deck no part of the rim can be seen past the walls;
 *   - the walls end at the hazard band, not below it;
 * and, in the running game with a stand-in for the GPU:
 *   - with her rooms drawn in place her airlock is drawn once;
 *   - the prompt for a lift going down, or a ramp going up, is the colour of
 *     any other prompt; one for a way out that is sealed is red. */
var H = require('./headless-boot.js'), G = H.G, W = H.W, R = W.Render, SD = W.ShipDeck, Combat = W.Combat;
var pass = 0, fail = 0;
function check(n, c, d) {
  if (c) { pass++; console.log('  ok   ' + n + (d ? '   ' + d : '')); }
  else { fail++; console.log('  FAIL  ' + n + (d ? '   ' + d : '')); }
}
H.start('kawartha');

console.log('--- the well, on every hull ---');
var EPS = 1e-6, n = 0, slit = [], shared = [], lip = [], short = [];
Object.keys(Combat.HULLS).forEach(function (id) {
  var s = { hullId: id, bornId: id + '-1', dryMass: Combat.HULLS[id].dryMass, airlock: { ramp: 1, want: 1 } };
  var d = R.shipInterior(s), p = d && d.plan, rp = p && p.ramp;
  if (!rp) return;
  n++;
  var fy = p.decks ? p.decks.main.floorY : p.floorY, L = R.hullLength(s), Lm = L * 1000, at = R.cockpitAt(s) || [0, 0, 0];
  var ext = R.rampExterior(s, R.hullPreviewMesh(id, s), L);
  var y = function (v) { return v[1] * Lm - at[1]; };
  var top = -Infinity, bot = Infinity;
  ext.well.f.forEach(function (f) { f.forEach(function (i) { var h = y(ext.well.v[i]); top = Math.max(top, h); bot = Math.min(bot, h); }); });
  /* The rim: what of the room lies flat round the well, just off the floor. */
  var room = d.meshes.room, rim = [];
  room.f.forEach(function (f) {
    var vs = f.map(function (i) { return room.v[i]; });
    if (vs.every(function (v) { return v[1] > fy + 0.001 && v[1] < fy + 0.02 && v[0] > rp.x0 - 0.1 && v[0] < rp.x1 + 0.1 && v[2] > rp.foot - 0.1 && v[2] < rp.hinge + 0.1; })) rim.push(vs);
  });
  if (rim.length < 8) short.push(id + ' ' + rim.length);
  /* Under the walls' top and outside them, it is hidden from every eye that
   * is inside the well and below her deck. */
  rim.forEach(function (vs) {
    vs.forEach(function (v) {
      if (v[1] > top + EPS) slit.push(id + ' by ' + ((v[1] - top) * 1000).toFixed(1) + ' mm');
      if (v[0] > rp.x0 - 0.001 && v[0] < rp.x1 + 0.001 && v[2] > rp.foot - 0.001 && v[2] < rp.hinge + 0.001) shared.push(id);
    });
  });
  /* The hazard band: the lowest thing on her ramp's part that is not the
   * ramp itself (the ramp is up for this one). */
  var up = R.rampExterior(Object.assign({}, s, { airlock: { ramp: 0, want: 0 } }), R.hullPreviewMesh(id, s), L);
  var band = Infinity;
  up.ramp.v.forEach(function (v) { band = Math.min(band, y(v)); });
  if (Math.abs(bot - band) > 1e-4) lip.push(id + ' ' + ((band - bot) * 1000).toFixed(1) + ' mm below the band');
});
check('every hull has a belly mouth to look at', n >= 20 && !short.length, n + ' hulls' + (short.length ? '; no rim found on ' + short.join(', ') : ''));
check('the airlock\'s rim is never above the walls that hide it from below', !slit.length, slit.slice(0, 4).join('; '));
check('...nor on the same edge as them, where single pixels leak', !shared.length, shared.slice(0, 4).join(', '));
check('the walls stop at the hazard band round the mouth', !lip.length, lip.slice(0, 4).join('; '));

console.log('--- on foot, with something standing in for the GPU ---');
var drawn = [], rooms = 0, texts = [];
var ctx = document.getElementById('c').getContext('2d');
ctx.fillText = function (s) { texts.push([String(s), String(ctx.fillStyle)]); };
document.createElement = function () { return { width: 1, height: 1, style: {}, getContext: function () { return ctx; }, addEventListener: function () {} }; };
var hadGL = global.GLWorld;
global.GLWorld = new Proxy({
  available: true,
  begin: function () { drawn = []; rooms = 0; },
  queueMesh: function (cam, frame, mesh) { drawn.push(mesh); return true; },
  queueCockpit: function () { rooms++; return true; }
}, { get: function (t, k) { return k in t ? t[k] : function () { return false; }; }, set: function () { return true; } });
var port = G.sys.ports.filter(function (p) { return p.docking && !p.surface && !p.seaPlatform; })[0];
function aboard(id) {
  var s = G.ship;
  G.walk = null; G.talk = null; G.eva = null; G.aboard = null;
  s.docked = null; s.dockOffset = null; s.landed = false; s.landedOn = null; s.crashed = false;
  s.hullId = id; s.dryMass = Combat.HULLS[id].dryMass; s._deck = null; s._cockpit = null; s.airlock = null;
  W.Sim.dockShip(s, port, G.sys, G.t);
  G.viewMode = 'cockpit'; H.frame(); H.key('o'); H.keyup('o'); H.frame();
  var p = R.shipInterior(s).plan;
  G.walk.plan = p.decks ? p.decks.main : p;
  return p;
}
var lp = aboard('trader'), rp = lp.ramp, twice = 0, looked = 0;
for (var i = 0; i < 1200 && G.ship.airlock.ramp < 1; i++) H.frame();
G.walk.x = (rp.x0 + rp.x1) / 2; G.walk.z = rp.hinge + 0.3; G.walk.yaw = Math.PI; G.walk.pitch = 0;
for (i = 0; i < 160; i++) {
  H.key('w'); H.frame();
  if (!G.walk || G.walk.ship) continue;
  var ext = R.rampExterior(G.ship, R.hullPreviewMesh(G.ship.hullId, G.ship), R.hullLength(G.ship));
  if (!rooms) continue;
  looked++;
  if (drawn.indexOf(ext.bay) >= 0 || drawn.indexOf(ext.well) < 0) twice++;
}
H.keyup('w');
check('down her stair onto the station\'s deck, her airlock is drawn once', looked > 40 && twice === 0, twice + ' of ' + looked + ' frames drew it twice');

/* The prompt under the middle of the view, for what is in front of you. */
var PLAIN = '#ffe9a8';
function prompt(re) {
  texts = [];
  H.frame();
  return texts.filter(function (t) { return t[0].indexOf('E  \u2014  ') === 0 && re.test(t[0]); })[0] || null;
}
function standAt(p, kind) {
  var it = (G.walk.plan.items || p.items).filter(function (x) { return x.kind === kind; })[0];
  if (!it) return;
  G.walk.x = it.x; G.walk.z = it.z + 0.5; G.walk.yaw = Math.PI; G.walk.pitch = -0.3;
  H.frame();
}
lp = aboard('sump'); standAt(lp, 'ramp');
var down = prompt(/\u25BC/);
check('the way down on a lift is said in the plain colour, arrow and all', !!down && down[1] === PLAIN, JSON.stringify(down));
G.ship.airlock.ramp = 1; G.ship.airlock.want = 1; G.ship.airlock.run = null; standAt(lp, 'ramp');
var up = prompt(/\u25B2/);
check('and the way up', !!up && up[1] === PLAIN, JSON.stringify(up));
/* Sealed to the ship, off the station: nothing to use until she cycles. */
G.walk = null; G.ship.docked = null; G.ship.dockOffset = null; G.ship.airlock = null;
var wp = W.Sim.bodyPosition(port, G.sys, G.t);
G.ship.pos = { x: wp.x, y: wp.y, z: wp.z + 5e4 };
if (W.Sim.bodyVelocity) G.ship.vel = W.Sim.bodyVelocity(port, G.sys, G.t);
H.frame(); H.key('o'); H.keyup('o'); H.frame();
if (G.walk) { G.walk.plan = lp.decks ? lp.decks.main : lp; standAt(lp, 'ramp'); }
var shut = G.walk ? prompt(/sealed/) : null;
check('a way out that is sealed is said in red', !!shut && shut[1] === '#ff6b5a', JSON.stringify(shut));
global.GLWorld = hadGL;

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
