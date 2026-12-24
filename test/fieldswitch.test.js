/* fieldswitch.test.js - the pilot's switch for magnetic field lines, and
 * the field in 3D on the orbit map (2026-12-24).
 *
 *     node test/fieldswitch.test.js
 *
 * Astra: opening the wings, and "being able to view the like magnetic field
 * lines of the local star or planet, and view those in 3D as well", are
 * "things that the player should be able to control". What this holds, with
 * the real main.js booted:
 *   - THE SWITCH: Shift+V steps AUTO, ON, OFF and round again, says which,
 *     and leaves plain V (the trajectory prediction) alone;
 *   - WHAT READS IT: every ship has the lines, with nothing fitted (Astra: "a
 *     ship would by definition have a magnetometer on it"); the hull's own
 *     reads the world it is at and that world's star, plainly, and a fitted
 *     one adds every other field in the system, and the detail;
 *   - KEPT: it is a preference, saved and loaded, and an old one without it
 *     is AUTO;
 *   - WHAT IS DRAWN: OFF nothing, ON the world's own field in flight and on
 *     F2, AUTO only what it always did;
 *   - THE MAP: the switch is a button there and says what the field is; the
 *     words are a button that frames it; nothing overprints;
 *   - 3D: turning the map's camera turns the field, the far half is told
 *     apart from the near one and dimmer, and the arrows run out of the
 *     north pole and in at the south;
 *   - THE ORDINARY STAR: a field for a sun that winds one and none for a sun
 *     that does not; closed loops with both feet on it, open lines that
 *     leave for good, and no line inside it;
 *   - THE COST: a small field is few strokes, and one that has not moved is
 *     not worked out twice.
 * That it reads as a field was looked at in a browser, not proved here.
 */
'use strict';
var H = require('./headless-boot.js');
require('../src/fieldlines.js');                 // the boot list has no need of it otherwise
if (!global.Stellar) require('../src/stellar.js');
if (!global.FieldView) require('../src/fieldview.js');
var G = null, FL = global.FieldLines, V = global.V, Sim = global.Sim, C = global.Combat, St = global.Stellar;
var pass = 0, fail = 0;
function check(n, c, d) {
  if (c) { pass++; console.log('  ok   ' + n + (d !== undefined ? '   ' + d : '')); }
  else { fail++; console.log('  FAIL ' + n + (d !== undefined ? '   ' + d : '')); }
}
function len(p) { return Math.sqrt(p.x * p.x + p.y * p.y + p.z * p.z); }

/* What reaches the renderer. There is no GPU here, so main.js falls back to
 * the 2D strokes, which are the near half only. */
var strokes = 0, bolts = global.Render.drawBolts2D;
global.Render.drawBolts2D = function (ctx, polys, tint) { strokes += polys.length; return bolts.apply(this, arguments); };
function drawn() { strokes = 0; H.frame(); return strokes; }

H.start('kawartha'); G = H.W.Game;
G.tutorial = null;
var world = G.sys.byId.b2;                        // Mirven II: a terran with a middling field
check('the first system has a world with a field', !!(world && world.magnetosphere), world && world.name);
var orb = Sim.polarOrbit(world, G.sys, G.t, world.radius * 0.8, 0.4);
['pos', 'vel', 'fwd', 'up', 'right'].forEach(function (k) { if (orb[k]) G.ship[k] = orb[k]; });
G.ship.docked = null; G.ship.landed = false; G.ship.landedOn = null;
G.lastMassiveBody = world; G.followShip = true; G.focus = null; G.viewMode = 'orbit';
H.frame(); H.frame();

console.log('--- the switch ---');
check('it starts at AUTO, which is how it was', G.fieldLines === 'auto');
G.ship.fit.utility0 = null;
var pred = G.showPrediction;
H.key('V', true);
check('nothing fitted: it still switches', C.magLevel(G.ship) === 0 && G.fieldLines === 'on', G.message);
check('and names the field without figures', G.message.indexOf(world.name + ': ') >= 0 && /field/.test(G.message) &&
      !/tilted|radii/.test(G.message));
var plainFlight = drawn();
check('and draws it', plainFlight > 5, plainFlight + ' strokes');
G.fieldLines = 'auto';
G.ship.fit.utility0 = 'magnetometer';
check('fitted', C.magLevel(G.ship) === 1);
H.key('V', true);
check('Shift+V: ON', G.fieldLines === 'on');
check('it says what the local field is', /Field lines ON/.test(G.message) && G.message.indexOf(world.name) >= 0 && /radii/.test(G.message), G.message);
var onFlight = drawn();
check('in flight, ON draws the field', onFlight > 10, onFlight + ' strokes');
check('and more of it than the built-in one', onFlight > plainFlight * 1.3, onFlight + ' > ' + plainFlight);
H.key('V', true);
check('Shift+V: OFF', G.fieldLines === 'off' && /OFF/.test(G.message));
check('OFF draws none', drawn() === 0);
FL.setStorm(world, 1);
check('not even in a storm', drawn() === 0);
H.key('V', true);
check('Shift+V: AUTO again', G.fieldLines === 'auto' && /AUTO/.test(G.message));
check('and the prediction never moved', G.showPrediction === pred);
H.key('v', false);
check('plain V still flips the prediction, and only that', G.showPrediction === !pred && G.fieldLines === 'auto');
H.key('v', false);

console.log('--- kept ---');
H.key('V', true);
var prefs = global.Save.loadPrefs && global.Save.loadPrefs();
check('the setting is saved with the other preferences', !prefs || prefs.fieldLines === 'on', JSON.stringify(prefs && prefs.fieldLines));
check('nonsense in a file is AUTO', FL.modeOf('plaid') === 'auto' && FL.modeOf(undefined) === 'auto');

console.log('--- the orbit map ---');
H.boxes = true;
H.key('F2'); H.frame(); H.textBoxes = []; var onMap = drawn();
check('F2 draws the field', onMap > 10, onMap + ' strokes');
var texts = (H.textBoxes || []).map(function (b) { return b.s; });
check('the switch is a button there', texts.some(function (s) { return /FIELD LINES\s+ON/.test(s); }) &&
      G.hotspots.some(function (h) { return /FIELD LINES/.test(h.hint || ''); }));
check('and the field is in words under it', texts.some(function (s) { return s.indexOf(world.name + ': ') === 0; }),
      texts.filter(function (s) { return s.indexOf(world.name + ': ') === 0; })[0]);
var mine = H.textBoxes.filter(function (b) { return /FIELD LINES\s|: .*field/.test(b.s); });
var over = [];
mine.forEach(function (a) { H.textBoxes.forEach(function (b) {
  if (a !== b && a.x0 < b.x1 - 1 && b.x0 < a.x1 - 1 && a.y0 < b.y1 - 1 && b.y0 < a.y1 - 1 && mine.indexOf(b) >= 0) over.push(a.s + ' / ' + b.s);
}); });
check('neither prints over the other', over.length === 0, over.join('; '));
G.hotspots.filter(function (h) { return /VIEW THE FIELD/.test(h.hint || ''); })[0].fn();
check('the words frame the field', G.focus === world && !G.followShip && G.cam.dist >= world.radius * 6);
G.hotspots.filter(function (h) { return /FIELD LINES/.test(h.hint || ''); })[0].fn();
check('the button steps it on', G.fieldLines === 'off');
check('and the map obeys', drawn() === 0);

console.log('--- the built-in one, on the map ---');
function readout() { H.textBoxes = []; var n = drawn(); return { n: n, s: H.textBoxes.map(function (b) { return b.s; }) }; }
function lookAt(b, k) { G.followShip = false; G.focus = b; G.cam.dist = b.radius * k; for (var i = 0; i < 90; i++) H.frame(33); }
G.ship.fit.utility0 = null; G.fieldLines = 'on';
var near0 = readout();
check('the local field is there with nothing fitted', near0.n > 5, near0.n + ' strokes');
check('with no N or S on it', near0.s.indexOf('N') < 0 && near0.s.indexOf('S') < 0);
check('and the button does not complain', near0.s.some(function (s) { return /FIELD LINES\s+ON/.test(s); }) &&
      !near0.s.some(function (s) { return /no magnetometer/i.test(s) && /FIELD/.test(s); }));
var there = FL.candidates(G.sys, true).filter(function (c) { return !c.star && c.body !== world && c.body.kind !== 'moon'; })[0];
check('there is another world with a field here', !!there, there && there.body.name);
lookAt(there.body, 30);
var far0 = readout(), word0 = far0.s.filter(function (s) { return s.indexOf(there.body.name.slice(0, 6)) === 0 && /: /.test(s); })[0];
check('which the built-in one cannot reach, and says so', far0.n === 0 && /too far/.test(word0 || ''), far0.n + '  ' + word0);
G.ship.fit.utility0 = 'magnetometer';
var far1 = readout();
check('and a fitted one can', far1.n > 10 && !far1.s.some(function (s) { return /too far/.test(s); }), far1.n + ' strokes');
G.ship.fit.utility0 = null; lookAt(G.sys.root, 14);
var sun0 = drawn();
G.ship.fit.utility0 = 'magnetometer';
check('the local star is in reach of the built-in one', sun0 > 5, sun0 + ' strokes');
check('and plainer than a fitted one has it', drawn() > sun0 * 1.3, strokes + ' > ' + sun0);
var station = G.sys.bodies.filter(function (b) { return b.kind === 'station' && b.orbit && G.sys.byId[b.orbit.parent] && G.sys.byId[b.orbit.parent].kind !== 'star'; })[0];
check('around: a station\'s world and star, not the next world', !!station &&
      FL.around(G.sys.byId[station.orbit.parent], station, G.sys) && FL.around(G.sys.root, station, G.sys) &&
      !FL.around(there.body === G.sys.byId[station.orbit.parent] ? world : there.body, station, G.sys));
var pair = { byId: { m: { id: 'm', kind: 'barycenter' } } }, sunA = { id: 'a', kind: 'star', orbit: { parent: 'm' } },
    rock = { id: 'r', kind: 'planet', orbit: { parent: 'm' } }, other = { id: 'o', kind: 'planet', orbit: { parent: 'm' } };
check('in a double, both suns are the world\'s own and the next world is not', FL.around(sunA, rock, pair) && !FL.around(other, rock, pair));
check('no grade is worse than the one below it, and nonsense is the hull\'s own', FL.sight(1).chart > FL.sight(0).chart &&
      FL.sight(1).meridians > FL.sight(0).meridians && FL.sight(9) === FL.sight(1) && FL.sight(undefined) === FL.sight(0));
H.boxes = false; G.ship.fit.utility0 = 'magnetometer'; G.fieldLines = 'on'; G.focus = null; G.followShip = true;

console.log('--- 3D ---');
var R = world.radius, Z = { x: 0, y: 0, z: 1 }, SUN = { x: 1, y: 0, z: 0 };
var lines = FL.lines(R, 0.7, Z, SUN, 0, { radii: FL.chartRadii(R, 0.7, 0) });
function look(yaw, pitch, dist) {
  var cam = new global.Render.Camera();
  cam.target = { x: 0, y: 0, z: 0 }; cam.dist = dist; cam.yaw = yaw; cam.pitch = pitch;
  cam.build(1366, 768);
  return cam;
}
function shoot(yaw, pitch, dist, set, r, turn) {
  var cam = look(yaw, pitch, dist);
  return FL.project(set || lines, cam, { x: 0, y: 0, z: 0 }, V.norm(cam.eye), r || 1, turn || null,
    { core: 1, halo: 2, depth: 0.28, reach: R * 12, arrows: 2, I: function () { return 1; } });
}
var a = shoot(0.6, 0.35, R * 40), b2 = shoot(2.0, 0.35, R * 40);
check('there is a near half and a far half', a.front.length > 5 && a.back.length > 5, a.front.length + ' / ' + a.back.length);
function mean(l) { return l.reduce(function (s, q) { return s + q.I; }, 0) / l.length; }
check('the far half is the dimmer', mean(a.back) < mean(a.front) * 0.85, mean(a.back).toFixed(2) + ' < ' + mean(a.front).toFixed(2));
var sig = function (p) { return p.front.concat(p.back).map(function (q) { return q.pts[0].map(Math.round).join(','); }).join(' '); };
check('turning the camera turns the field', sig(a) !== sig(b2));
/* Pole up on the screen: the lines leave the top and come down the outside. */
var side = shoot(0, 0, R * 40), heads = side.front.concat(side.back).filter(function (q) { return q.pts.length === 3 &&
  Math.abs(Math.hypot(q.pts[0][0] - q.pts[1][0], q.pts[0][1] - q.pts[1][1]) - Math.hypot(8, 4.5)) < 0.01; });
check('there are arrows', heads.length >= 8, heads.length);
check('and at the equator they run from the north pole toward the south', heads.every(function (q) {
  return q.pts[1][1] > (q.pts[0][1] + q.pts[2][1]) / 2; }));
var still = FL.lines(R, 1, Z, SUN, 0, { radii: [2, 4], still: true });
check('with no wind the field is the same all round', still.length === 2 * FL.MERIDIANS &&
      Math.abs(Math.max.apply(null, still.map(function (l) { return Math.max.apply(null, l.pts.map(len)); })) / R - 4) < 0.05);

console.log('--- the ordinary star ---');
var star = G.sys.root, all = FL.candidates(G.sys, true), auto = FL.candidates(G.sys);
check('ON has the local star in it', all.some(function (c) { return c.body === star && c.star === 'sun'; }), star.name);
check('AUTO never did, and does not now', !auto.some(function (c) { return c.star === 'sun'; }));
var dead = { bodies: [{ id: 'q', kind: 'star', radius: 1e6 }] }, prof = St.profile;
St.profile = function () { return { bigPerDay: 0, giantPerDay: 0, activity: 0 }; };
check('a sun that winds no field shows none', FL.candidates(dead, true).length === 0);
St.profile = prof;
check('and it is said in words', FL.words(null) === 'no field to speak of');
var sl = FL.starLines(), closedL = sl.filter(function (l) { return !l.open; }), openL = sl.filter(function (l) { return l.open; });
check('closed loops have both feet on the star', closedL.length > 0 && closedL.every(function (l) {
  return Math.abs(len(l.pts[0]) - 1) < 0.01 && Math.abs(len(l.pts[l.pts.length - 1]) - 1) < 0.01; }));
check('open lines have one, and go', openL.length > 0 && openL.every(function (l) {
  var p = len(l.pts[0]), q = len(l.pts[l.pts.length - 1]);
  return Math.abs(Math.min(p, q) - 1) < 0.01 && Math.abs(Math.max(p, q) - FL.OPEN) < 0.01; }));
check('out of the north, in at the south', openL.every(function (l) {
  return l.pts[0].z > 0 ? len(l.pts[0]) < 2 : len(l.pts[0]) > 2; }));
check('nothing inside it', sl.every(function (l) { return l.pts.every(function (p) { return len(p) > 0.999; }); }));
var bend = 0;
openL.forEach(function (l) { for (var i = 2; i < l.pts.length; i++) {
  var u = V.norm(V.sub(l.pts[i - 1], l.pts[i - 2])), w = V.norm(V.sub(l.pts[i], l.pts[i - 1]));
  bend = Math.max(bend, Math.acos(Math.min(1, V.dot(u, w))) * 180 / Math.PI);
} });
check('no elbow in an open line', bend < 16, bend.toFixed(1) + ' degrees at the sharpest');
G.followShip = false; G.focus = star; G.cam.dist = star.radius * 14;
for (var f = 0; f < 90; f++) H.frame(33);
check('the map draws the star\'s field', drawn() > 10, strokes + ' strokes');

console.log('--- the cost ---');
function segs(p) { return p.front.concat(p.back).reduce(function (s, q) { return s + q.pts.length - 1; }, 0); }
var big = segs(shoot(0.6, 0.35, R * 40)), small = segs(shoot(0.6, 0.35, R * 800));
check('a field across the screen is a couple of thousand strokes at most', big < 2500, big);
check('a far one is a fraction of that', small < big * 0.4, small);
FL.forget();
var one = FL.linesKept('k', R, 0.7, Z, SUN, 0), two = FL.linesKept('k', R, 0.7, { x: 0.001, y: 0, z: 1 }, SUN, 0.001);
check('a field that has not moved is not worked out again', one === two);
check('one that has, is', FL.linesKept('k', R, 0.7, { x: 0.02, y: 0, z: 0.9998 }, SUN, 0) !== one &&
      FL.linesKept('k', R, 0.7, { x: 0.02, y: 0, z: 0.9998 }, SUN, 0.5) !== one);

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
