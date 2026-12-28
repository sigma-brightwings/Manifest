/* chartafterload.test.js - the F6 chart reads a surveyed star after a load
 * (2026-12-28), in the whole game.
 *
 * Found by test/wingfightplay.test.js on the Follow me stage 2 branch,
 * jumping through the keys after a load: with the chart's selection on a
 * star already visited, drawStarMap threw
 *
 *     TypeError: Cannot read properties of undefined (reading 'bodies')
 *
 * in the SURVEYED panel. The panel read G.systemCache[star.id] raw, on the
 * understanding that a visited star is always in the cache. A visit does
 * put it there, but the cache is not saved: a load is newGame(seed), which
 * empties it, and then Save.restore, which brings back G.visited and
 * builds only the system you are in. So every visited star but the current
 * one was "surveyed" with nothing behind it. The frame loop catches the
 * throw, so the game went on, with that frame's chart cut off at the
 * panel. The code dates from 2026-10-10.
 *
 * galaxyzoom.test.js owns the chart's arithmetic and boots nothing; this
 * is the same chart with the real main.js under it, because the fault is
 * in what a load leaves behind, not in the transform.
 *
 *     node test/chartafterload.test.js
 */
'use strict';
var H = require('./headless-boot.js');
var G = H.G, Sim = global.Sim, Save = global.Save;
var pass = 0, fail = 0;
function check(n, c, d) {
  if (c) { pass++; console.log('  ok   ' + n + (d ? '   ' + d : '')); }
  else { fail++; console.log('  FAIL  ' + n + (d ? '   ' + d : '')); }
}
function frames(n) { for (var k = 0; k < n; k++) H.frame(16); }
/* The frame loop catches a drawing error and reports it, so a throw in the
 * chart shows up here and nowhere else. */
var errors = [], realError = console.error;
console.error = function () {
  errors.push(Array.prototype.map.call(arguments, function (a) { return String((a && a.stack) || a); }).join(' '));
};

H.start(); G.tutorial = null;
frames(5);
var s = G.ship;
/* Out of her berth into open space with a full tank, as jumpkeeps does. */
var star = (G.sys.stars || [G.sys.root])[0];
Sim.undockShip(s, G.sys, G.t, 0.003);
var o = Sim.circularOrbit(star, G.sys, G.t, 5 * global.Gen.AU, 0.1, 0);
s.pos = o.pos; s.vel = o.vel; s.arrival = null; s.padHold = null; s.landed = false; s.docked = null;
if (s.fuelCap) s.fuel = s.fuelCap;
frames(5);
var first = G.here;

/* One jump through the keys, to the first star on the chart's list that
 * she can reach and has not been to. */
function jump() {
  var from = G.here.id;
  if (G.ship.fuelCap) G.ship.fuel = G.ship.fuelCap;
  H.key('F6'); frames(1);
  var list = G.starMap ? G.starMap.list : [], pick = -1;
  for (var i = 0; i < list.length && pick < 0; i++) {
    if (!G.visited[list[i].to.id] && !list[i].to.restricted && !(list[i].shortfall > 0)) pick = i;
  }
  if (pick < 0) return false;
  G.starMap.sel = pick; frames(1);
  H.key('F8'); frames(1); H.key('Enter'); frames(2);
  var n = 0;
  while (G.hyper && n < 3000) { H.frame(16); n++; }
  /* Past the exit, and the hold on the drives after it. */
  frames(Math.round(20000 / 16));
  return G.here.id !== from && !G.hyper;
}

/* TWO jumps, not one. A new game builds the home system whatever the save
 * says (newGame enters it before the snapshot goes in), so the home star
 * is in the cache after any load and a test that goes home -> A and looks
 * back at home passes on the broken code. The star that shows the fault is
 * one visited on the way: home -> A -> B, load at B, look at A. */
console.log('--- visit a second star, and a third ---');
check('she arrives somewhere else', jump(), first.name + ' -> ' + G.here.name);
var mid = G.here;
check('and somewhere else again', jump() && G.here.id !== first.id, mid.name + ' -> ' + G.here.name);
check('the star between is surveyed, and is not home', !!G.visited[mid.id] && mid.id !== G.galaxy.home.id);
var last = G.here;
var hadCache = !!G.systemCache[mid.id];

console.log('--- save, and load as loadSlot does ---');
Save.writeSlot(1, G, 'chart after load');
var rec = Save.readSlot(1);
check('the slot reads back', !!rec && !!rec.data);
G.newGame(rec.data.seed);
Save.restore(G, rec.data, { enterSystem: G.enterSystem });
G.menu = null; G.title = null; G.panel = 0; G.market = null; G.paused = false; G.tutorial = null;
frames(3);
check('the load puts her where she was', G.here.id === last.id, G.here.name);
check('the star between is still surveyed after the load', !!G.visited[mid.id]);
check('and the load built only the system she is in (the case under test)',
      hadCache && !G.systemCache[mid.id] && !!G.systemCache[last.id]);

console.log('--- F6, on the star already visited ---');
errors.length = 0;
H.key('F6'); frames(1);
var at = -1;
(G.starMap ? G.starMap.list : []).forEach(function (p, i) { if (p.to.id === mid.id) at = i; });
check('the visited star is on the chart\'s list', at >= 0, G.starMap ? G.starMap.list.length + ' candidates' : 'no chart');
if (at >= 0) G.starMap.sel = at;
errors.length = 0;
frames(2);
check('the frame draws without throwing', errors.length === 0, errors.length ? errors[0].slice(0, 300) : '');
var texts = H.texts || [];
function row(label) { var i = texts.indexOf(label); return i >= 0 ? texts[i + 1] : undefined; }
check('the panel says SURVEYED', texts.indexOf('SURVEYED') >= 0);
check('with its worlds row', /\d+ planets, \d+ moons/.test(texts.join('\n')), String(row('worlds')));
check('and its ports row', texts.indexOf('ports') >= 0, String(row('ports')));
/* The chart is finished past the panel too: the frame used to stop there. */
var sys1 = G.systemCache[mid.id];
check('the system is built once and kept', !!sys1);
frames(2);
check('and is the same object on the next frame', G.systemCache[mid.id] === sys1);
check('it knows which star it is, as a visit would have left it', sys1 && sys1.starId === mid.id, String(sys1 && sys1.starId));

console.log('--- and it is the system a visit built ---');
var fresh = G.galaxy && global.Gen.generateSystem(mid.seed, global.Galaxy.systemOpts(G.galaxy, mid));
check('the same worlds as generating it fresh',
      sys1 && fresh && sys1.bodies.length === fresh.bodies.length && sys1.ports.length >= fresh.ports.length,
      sys1 && fresh ? sys1.bodies.length + ' bodies, ' + sys1.ports.length + ' ports' : '');

console.error = realError;
console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
