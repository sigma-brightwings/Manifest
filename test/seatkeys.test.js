/* seatkeys.test.js - four things you could buy and not use (2026-12-24).
 *
 *     node test/seatkeys.test.js
 *
 * Astra: "can you think of any feature or component that the player should
 * be able to activate but doesn't currently have a control for?" These are
 * the four that were finished and only wanted a key:
 *  - the heat sink, which nothing armed (J);
 *  - the decoy and the ECM jammer, whose keys the INCOMING warning gives and
 *    which stood you up out of the seat instead (O, Shift+O; ; stands up);
 *  - the hung missile, whose alarm says BACKSPACE and which nothing answered.
 *
 * Every check presses the key through the real main.js. combat.test.js has
 * always tested the functions behind them, and all four were unreachable.
 */
'use strict';
var H = require('./headless-boot.js');
var G = H.G, V = global.V, Sim = global.Sim, C = global.Combat, Mounts = global.Mounts;
var DL = require('../src/devlaunch.js') && global.DevLaunch;
var pass = 0, fail = 0;
function check(n, c, d) {
  if (c) { pass++; console.log('  ok   ' + n + (d !== undefined ? '   ' + d : '')); }
  else { fail++; console.log('  FAIL  ' + n + (d !== undefined ? '   ' + d : '')); }
}
function key(k, o) {
  o = o || {};
  H.listeners.keydown.forEach(function (f) { f({ key: k, code: o.code || '', repeat: !!o.repeat, shiftKey: !!o.shift, preventDefault: function () {}, stopPropagation: function () {} }); });
  if (!o.held) H.keyup(k);
}
var s, rnd = Math.random;
function ship(items, docked) {
  DL.apply(G, DL.normalize({ seed: 'kawartha', where: { kind: docked ? 'docked' : 'orbit', radii: 1.7, pose: 'seat' },
    ship: { hull: 'longhaul' }, fit: { standard: true, stock: true, items: items, force: true }, crew: { mode: 'none' } }), global.GameDev, { fresh: true });
  G.title = null; G.menu = null; G.tutorial = null; G.panel = 0; G.viewMode = 'cockpit'; G.walk = null;
  G.sink = null; G.sinkCoolUntil = 0; G.hungSeeker = null; G.message = ''; G.warpIndex = 0;
  G.sys.missiles = []; G.sys.decoys = [];
  s = G.ship; s.crew = []; H.frame(16);
}
function said(re) { return re.test(String(G.message || '')); }

H.start('kawartha');
console.log('--- the heat sink, on J ---');
ship(['sinklauncher']); s.sinks = 3; s.heat = 80;
check('she has a launcher', C.sinkRackSize(s) === 3);
key('j');
check('J fires one and the hull cools at once', s.sinks === 2 && G.sink && G.sink.live && s.heat < 25, 'heat ' + s.heat.toFixed(1) + '  ' + G.message);
key('j', { repeat: true, held: true }); key('j');
check('one press is one charge, and the next says why not', s.sinks === 2 && said(/already live/), G.message);
G.sink = null; G.sinkCoolUntil = G.t + 5; key('j');
check('cycling, it says how long', s.sinks === 2 && said(/cycling/), G.message);
G.sinkCoolUntil = 0; G.panel = 4; key('j');
check('on a screen J spends nothing', s.sinks === 2 && !G.sink); G.panel = 0;
s.sinks = 0; key('j'); check('empty, it says so', said(/empty/), G.message);
G.message = ''; key('j', { shift: true }); check('Shift+J is still the wake', !G.sink && !said(/rack empty/), G.message);
ship([]); key('j'); check('with none fitted, it says so', said(/No heat sink launcher/), G.message);
ship(['sinklauncher'], true); s.sinks = 3; key('j');
check('at a berth the charge is kept', s.sinks === 3 && !G.sink && said(/berth/), G.message);

console.log('--- the decoy and the jammer, on the keys the warning gives ---');
ship(['decoylauncher', 'ecm']); s.decoys = 12;
/* Police fired, off the bow and closing: the shape Combat gives one. */
var hunter = { pos: V.addScaled(s.pos, s.fwd, 4), vel: V.addScaled(s.vel, s.fwd, -0.1), atPlayer: true, from: 'x', dmg: 20, accel: 0.05, born: G.t, dies: G.t + 60, fuse: 0.05 };
G.sys.missiles = [hunter];
H.texts.length = 0; H.frame(16);
var warn = H.texts.filter(function (t) { return /^INCOMING/.test(t); })[0] || '';
check('the warning names them', /DECOYS 12 \[O\]/.test(warn) && /\[SHIFT\+O\]/.test(warn), warn);
Math.random = function () { return 0; }; key('o'); Math.random = rnd;
check('O fires a decoy, the seeker takes it, and you keep the seat', s.decoys === 11 && !G.walk && !!hunter.decoy, G.message);
key('o', { repeat: true, held: true });
check('held, it is one decoy', s.decoys === 11);
key('o', { shift: true });
check('Shift+O switches the jammer on', G.ecmOn === true && !G.walk);
key('O', { shift: true });
check('and off', G.ecmOn === false && !G.walk);
G.panel = 4; key('o'); check('the decoy still goes from a screen', s.decoys === 10); G.panel = 0;
ship([]); key('o');
check('with none fitted it says so, and how to stand up', !G.walk && said(/No decoy launcher fitted/) && said(/; gets you up/), G.message);
key('o', { shift: true }); check('the jammer too', !G.walk && !G.ecmOn && said(/No ECM jammer fitted/), G.message);

console.log('--- getting up ---');
key(';', { code: 'Semicolon' }); H.frame(16);
check('; stands you up in flight', !!G.walk && G.walk.underway);
ship([]); key('ö', { code: 'Semicolon' }); H.frame(16);
check('by its place on the board, whatever is printed there', !!G.walk);
ship([], true); key('o'); H.frame(16); check('at a berth O still does', !!G.walk);
ship([], true); key(';'); H.frame(16); check('and so does ;', !!G.walk);
ship([]); G.panel = 1; key(';'); H.frame(16);
check('on the orbit map ; is the map\'s', !G.walk); G.panel = 0;
check('a missile mount cannot take it', !!Mounts.takenBy({ key: ';', code: 'Semicolon' }) && !!Mounts.takenBy({ key: 'ö', code: 'Semicolon' }) &&
      Mounts.clean([{ key: 'Semicolon', mouse: 1 }])[0].key === null);

console.log('--- a missile hung on its rail ---');
function rack(o) { s.racks = {}; for (var k in o) s.racks[k] = { id: k, n: o[k], batch: null }; s.missileId = null; C.syncRacks(s); }
function rounds() { return ['bootleg', 'hawk'].map(function (id) { return id + ' ' + (s.racks[id] ? s.racks[id].n : 0); }).join(', '); }
/* A real hang, through the trigger. Rolled to hang, then to cook off. */
function hang(boot, hawk) {
  ship([]); rack({ bootleg: boot, hawk: hawk }); C.armRack(s, 'bootleg'); s.heat = 90;
  var p = G.sys.patrols.filter(function (q) { return !q.dead; })[0];
  Sim.wakeNpc(p, { pos: V.addScaled(s.pos, s.fwd, 5), vel: V.clone(s.vel), fwd: V.scale(s.fwd, -1), up: V.clone(s.up), right: V.scale(s.right, -1) }, G.sys);
  G.navTarget = { kind: 'ship', id: p.id };
  Math.random = function () { return 0; };
  key('b'); Math.random = rnd;
  return !!G.hungSeeker;
}
var hull;
check('one hangs, and the alarm names the key', hang(5, 3) && said(/BACKSPACE/) && said(/4 left/), G.message);
hull = s.hullHp; key('Backspace');
check('Backspace drops that rack and leaves the other', !G.hungSeeker && rounds() === 'bootleg 0, hawk 3' && s.hullHp === hull, G.message);
check('the last round hung', hang(1, 3) && said(/0 left/) && s.missileId === 'hawk', G.message);
key('Backspace');
check('and the clean rack is not the one that goes', !G.hungSeeker && rounds() === 'bootleg 0, hawk 3', G.message);
hang(5, 3); G.panel = 4; key('Backspace');
check('it answers on any screen', !G.hungSeeker && rounds() === 'bootleg 0, hawk 3'); G.panel = 0;
hang(5, 3); hull = s.hullHp; Math.random = function () { return 0.999; };
for (var i = 0; i < 80 && G.hungSeeker; i++) H.frame(50);
Math.random = rnd;
check('left alone and hot, it cooks off and costs hull', !G.hungSeeker && s.hullHp < hull && said(/COOKED OFF/), G.message);
C.syncRacks(s);
check('its rounds are gone for good, the others are not', rounds() === 'bootleg 0, hawk 3', rounds());
ship([]); rack({ hawk: 3 }); s.cargo.waste = 4; key('Backspace');
check('with nothing hung Backspace throws nothing out', rounds() === 'bootleg 0, hawk 3' && s.cargo.waste === 4);

console.log('--- and H says so ---');
G.showHelp = false; key('h');
var all = [];
for (i = 0; i < 12; i++) { H.texts.length = 0; H.frame(16); all = all.concat(H.texts); if (G.helpPage >= G.helpPages - 1) break; key('PageDown'); }
key('h');
[/heat sink/, /decoy, fired aft/, /ECM jammer on/, /hung on its rail/, /up out of the seat, in flight/].forEach(function (re) {
  check('H has ' + re.source, all.some(function (t) { return re.test(t); }));
});
check('J is no longer the chart', !all.some(function (t) { return t === 'J or F6'; }));

console.log((fail ? 'FAILED ' : 'passed ') + pass + ' ok, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
