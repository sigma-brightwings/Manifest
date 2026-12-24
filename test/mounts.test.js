/* mounts.test.js - every missile mount on its own key and button (2026-12-24).
 *
 *     node test/mounts.test.js
 *
 * Astra: "missiles, for example, should not have to be fired from a screen
 * inside another menu. You could just set a key binding like mouse 3 or
 * mouse 4 or mouse 5 for different types of missile mount. The keys for
 * those mounts should be addressable."
 *
 * Boots the real main.js and presses the real keys, because the handler and
 * what stands in front of it are the whole feature: the decoy key had a
 * handler, tests of the function behind it, and nothing that ever pressed it.
 */
'use strict';
var H = require('./headless-boot.js');
var G = H.G, V = global.V, Sim = global.Sim, Combat = global.Combat, Mounts = global.Mounts;
var pass = 0, fail = 0;
function check(n, c, d) {
  if (c) { pass++; console.log('  ok   ' + n + (d ? '   ' + d : '')); }
  else { fail++; console.log('  FAIL  ' + n + (d ? '   ' + d : '')); }
}
H.start(); G.tutorial = null;
for (var i = 0; i < 5; i++) H.frame(16);
var s = G.ship;
var port = G.sys.byId[s.docked], ps = Sim.bodyState(port, G.sys, G.t);
var host = G.sys.byId[port.orbit && port.orbit.parent] || G.sys.root;
var out = V.norm(V.sub(ps.pos, Sim.bodyState(host, G.sys, G.t).pos));
function fly() {
  s.docked = null; s.dockedAt = null; s.dockOffset = null; s.tether = null;
  s.landed = false; s.landedOn = null; s.landedAt = null; s.crashed = false;
  s.pos = V.addScaled(ps.pos, out, 3000); s.vel = V.clone(ps.vel);
  G.aboard = null; G.walk = null; G.viewMode = 'cockpit'; G.warpIndex = 0; G.panel = 0; G.menu = null;
}
fly(); H.frame(16);
function key(k, o) {
  o = o || {};
  var stopped = 0;
  H.listeners.keydown.forEach(function (f) { f({ key: k, code: o.code || '', repeat: !!o.repeat, shiftKey: !!o.shift, preventDefault: function () { stopped++; }, stopPropagation: function () {} }); });
  H.keyup(k);
  return stopped;
}
function mouse(b) {
  var stopped = 0, ev = function () { return { button: b, clientX: 900, clientY: 300, preventDefault: function () { stopped++; } }; };
  (H.listeners.mousedown || []).forEach(function (f) { f(ev()); });
  (H.listeners.mouseup || []).forEach(function (f) { f(ev()); });
  return stopped;
}
function flying() { return (G.sys.missiles || []).map(function (m) { return m.torp ? 'torp' : m.mid; }).join(','); }
function rack(o) { s.racks = {}; for (var k in o) s.racks[k] = { id: k, n: o[k], batch: null }; s.missileId = null; Combat.syncRacks(s); G.sys.missiles = []; G.message = ''; G.hungSeeker = null; G.torpCover = false; G.torpGuard = null; }
function fresh() { G.sys.missiles = []; G.message = ''; }

console.log('--- the number belongs to the rack ---');
s.hullId = 'mule';
check('this hull has three', Combat.rackSlots(s) === 3);
rack({ starling: 4, hawk: 2, rocktorp: 2 });
function order() { return Combat.mountsOf(s).map(function (r) { return r ? r.id : '-'; }).join(' '); }
check('seekers first, the rock charge last', order() === 'hawk starling rocktorp', order());
s.racks.hawk.n = 0; Combat.syncRacks(s);
check('one running dry renumbers nobody', order() === '- starling rocktorp', order());
s.racks.hawk.n = 3; Combat.syncRacks(s);
check('and restocked it is back on its own key', order() === 'hawk starling rocktorp', order());
s.racks.hawk.n = 0; delete s.racks.rocktorp; s.racks.osprey = { id: 'osprey', n: 1, batch: null }; Combat.syncRacks(s);
check('a new kind takes the free mount before a dry one', order() === '- starling osprey', order());
s.racks.goshawk = { id: 'goshawk', n: 1, batch: null }; Combat.syncRacks(s);
check('and the dry one when there is no other', order() === 'goshawk starling osprey', order());
var snap = global.Save.snapshot ? global.Save.snapshot(G) : null;
if (snap) check('the number is in the save', snap.ship.racks.osprey.mount === 3, JSON.stringify(snap.ship.racks.osprey));

console.log('--- fired from the seat ---');
/* Rockets need no lock, so what left the rail is the key and nothing else. */
rack({ hawk: 2, starling: 6 });
key('PageDown');
check('PgDn fires mount 2', flying() === 'starling' && s.racks.starling.n === 5, flying() + ' ' + G.message);
fresh(); key('PageDown', { code: 'PageDown', shift: true });
check('and with Shift held for fine thrust', flying() === 'starling');
fresh(); key('PageDown', { repeat: true });
check('a held key is one missile, not a rack', flying() === '');
key('PageUp');
check('PgUp is mount 1, which wants a lock and says so', flying() === '' && /needs a ship lock/.test(G.message) && s.missileId === 'hawk', G.message);
key('End');
check('an empty mount says it is empty', /mount 3 is empty/i.test(G.message), G.message);
s.hullId = 'talon'; key('End');
check('and one she has not got says how many she has', /No mount 3 on this hull/.test(G.message), G.message);
s.hullId = 'mule';

console.log('--- and by the mouse ---');
[['cockpit', true], ['cockpit', false], ['orbit', false]].forEach(function (v) {
  G.viewMode = v[0]; G.mouseAim = v[1]; H.frame(16); G.hotspots = [];
  rack({ hawk: 2, starling: 6 });
  var kept = mouse(3);
  check('mouse 4 fires mount 2  (' + v[0] + (v[1] ? ', mouse aim' : '') + ')', flying() === 'starling', flying());
  check('and the browser does not go Back', kept >= 2, 'stopped ' + kept);
  fresh(); mouse(1);
  check('mouse 3 is mount 1', flying() === '' && /ship lock/.test(G.message), G.message);
  fresh(); kept = mouse(4);
  check('mouse 5 is mount 3, and not Forward', /mount 3 is empty/i.test(G.message) && kept >= 2, G.message);
});
G.viewMode = 'cockpit'; G.mouseAim = false;

console.log('--- not where the keys mean something else ---');
rack({ hawk: 2, starling: 6 });
G.panel = 4; G.shipTab = 'status'; H.frame(16); G.message = '';
key('PageDown'); key('PageUp'); mouse(3);
check('nothing fires with a screen open', flying() === '' && s.racks.starling.n === 6, G.message);
G.panel = 0; key('Escape'); H.frame(16); G.message = '';
check('the menu is up', !!G.menu);
key('PageDown'); mouse(3);
check('nor behind the menu', flying() === '');
G.menu = null;

console.log('--- a rock torpedo is two presses ---');
rack({ starling: 2, rocktorp: 2 });
check('it has a mount', order() === 'starling rocktorp -', order());
key('PageDown');
check('the first lifts the guard and launches nothing', flying() === '' && G.torpCover && /GUARD UP/.test(G.message), G.message);
key('PageDown');
check('a double-tap is still one press', flying() === '' && s.racks.rocktorp.n === 2);
G.t += 1; key('PageDown');
check('the second launches', flying() === 'torp' && s.racks.rocktorp.n === 1, flying() + ' ' + G.message);
check('and the guard is down again', !G.torpCover && !G.torpGuard);
fresh(); key('PageDown'); G.t += 8; H.frame(16);
check('left alone, the guard falls shut', !G.torpCover && !G.torpGuard, G.message);
G.torpCover = true; fresh(); key('PageDown');
check('a guard left up on the panel does not make the key one press', flying() === '');
check('firing a rocket leaves the torpedoes alone', (function () { fresh(); key('PageUp'); return flying() === 'starling' && s.racks.rocktorp.n === 1; })());

console.log('--- the armed rack ---');
rack({ goshawk: 1, hawk: 1, starling: 1 }); s.racks.rocktorp = { id: 'rocktorp', n: 1, batch: null };
var seen = []; for (i = 0; i < 3; i++) { Combat.nextRack(s); seen.push(s.missileId); }
check('Shift+B walks every seeker past a torpedo', seen.join(' ') === 'hawk starling goshawk', seen.join(' '));
rack({ bootleg: 5, starling: 2 }); Combat.armRack(s, 'bootleg'); G.hungSeeker = { until: G.t + 2, rack: 5, kind: 'bootleg' };
key('PageDown');
check('with a seeker hung another mount neither fires nor is armed', s.missileId === 'bootleg' && flying() === '', G.message);
G.hungSeeker = null;

console.log('--- the keys are the player\'s ---');
function open() { G.menu = { page: 'mounts', sel: 0, edit: null, note: null, capture: 0 }; H.frame(16); }
function drew(re) { H.texts.length = 0; H.frame(16); return H.texts.some(function (t) { return re.test(t); }); }
open();
check('the page draws the mounts and their keys', drew(/^Mouse 3 or PgUp$/) && drew(/^Mount 1   /));
key('Enter');
check('a row waits for a key', G.menu.capture === 1 && drew(/press a key or button/));
key('k', { code: 'KeyK' });
check('a key with a job is refused, by name', G.menu.capture === 1 && /cockpit chrome/.test(G.menu.note), G.menu.note);
key('5', { code: 'Digit5' });
check('so is a page key', G.menu.capture === 1 && /pages/.test(G.menu.note), G.menu.note);
key('*', { code: 'NumpadMultiply' });
check('a free one is taken', !G.menu.capture && Mounts.table(G)[0].key === 'NumpadMultiply', G.menu.note);
key('Enter'); mouse(2);
check('the right button is a fire group', G.menu.capture === 1 && /fire group B/.test(G.menu.note), G.menu.note);
mouse(4);
check('a button another mount has is swapped', Mounts.table(G)[0].mouse === 4 && Mounts.table(G)[2].mouse === 1, G.menu.note);
key('Enter'); key('Escape');
check('Esc leaves it as it was', G.menu && G.menu.page === 'mounts' && !G.menu.capture && Mounts.table(G)[0].mouse === 4);
var prefs = global.Save.loadPrefs();
if (prefs) check('and it is kept', prefs.mountKeys[0].key === 'NumpadMultiply', JSON.stringify(prefs.mountKeys[0]));
key('Escape'); check('Esc again is back to Options, on the same row', G.menu.page === 'options');
G.menu = null; H.frame(16);
rack({ starling: 6 });
key('PageUp'); check('the old key is free', flying() === '');
key('*', { code: 'NumpadMultiply', shift: true }); check('the new one fires', flying() === 'starling', G.message);
fresh(); mouse(4); check('and the new button', flying() === 'starling');
open(); G.menu.sel = 1; key('Backspace');
check('Backspace clears a mount', !Mounts.table(G)[1].key && Mounts.table(G)[1].mouse === null);
G.menu.sel = 6; key('Enter');
check('and one row puts them all back', JSON.stringify(Mounts.table(G)) === JSON.stringify(Mounts.defaults()));
G.menu = null;
check('a spoiled preference is not a crash', (function () {
  var c = Mounts.clean([{ key: 7, mouse: 'x' }, null, { key: 'End', mouse: 4 }, { key: 'End', mouse: 4 }]);
  return c.length === 6 && c[0].key === null && c[0].mouse === null && c[1].key === 'PageDown' && c[2].key === 'End' && c[3].key === null && c[3].mouse === null;
})());
check('no default key is one the refusals would refuse', Mounts.defaults().every(function (d) { return !Mounts.takenBy({ key: d.key === 'Quote' ? "'" : d.key, code: d.key }); }));

console.log('--- and they are said where you look ---');
rack({ hawk: 2, starling: 6 }); G.panel = 0; G.menu = null;
G.showHelp = false; key('h');
var all = [], pages = 0;
for (i = 0; i < 12; i++) { H.texts.length = 0; H.frame(16); all = all.concat(H.texts); pages = G.helpPages; if (G.helpPage >= pages - 1) break; key('PageDown'); }
function has(re) { return all.some(function (t) { return re.test(t); }); }
check('H lists each mount on its key', has(/^Mouse 4 or PgDn$/) && has(/fire missile mount 2/));
check('and every section of itself, first to last, over ' + pages + ' pages', has(/^GAME$/) && has(/^COMBAT/) && has(/^THE HOLD/) && has(/^NOT ON THE KEYBOARD/));
check('its page keys fire nothing', flying() === '');
key('PageUp'); check('and turn back', pages < 2 || G.helpPage === pages - 2);
key('h'); check('H closes it', !G.showHelp);

console.log('--- not from a crew station ---');
/* A gunnery station reads the same mouse and keyboard (crewstation.js,
 * 2026-12-24). Your hands are on the turret there, or on the systems board
 * or the scanner, and none of them is the missile trigger. */
var DL = require('../src/devlaunch.js') && global.DevLaunch;
DL.apply(G, DL.normalize({ seed: 'kawartha', where: { kind: 'orbit', radii: 1.7, pose: 'seat' },
  ship: { hull: 'longhaul' }, fit: { standard: true, stock: true, items: ['turret'], force: true }, crew: { mode: 'none' } }), global.GameDev, { fresh: true });
G.title = null; G.menu = null; G.tutorial = null; G.panel = 0; G.viewMode = 'cockpit'; Mounts.reset(G);
s = G.ship; s.crew = []; H.frame(16);
var slots = Combat.rackSlots(s);
function loadAll() { rack(slots > 1 ? { starling: 6, rocktorp: 2 } : { starling: 6 }); }
/* Every button and key a mount has, twice, which is what a torpedo takes. */
function pressAll() {
  var held = 0;
  for (var turn = 0; turn < 2; turn++) {
    Mounts.table(G).forEach(function (m) {
      if (m.mouse !== null && !(mouse(m.mouse) > 0) && m.mouse > 2) held++;   // 3 and 4 are Back and Forward
      if (m.key) key(m.key === 'Quote' ? "'" : m.key, { code: m.key });
    });
    H.frame(600);
  }
  return held;
}
function aboard() { return Object.keys(s.racks).map(function (id) { return s.racks[id].n; }).join(' '); }
loadAll(); var full = aboard();
pressAll(); check('in the pilot\'s seat they fire', aboard() !== full, full + ' -> ' + aboard());
key(';'); H.frame(16);
check('up out of the seat', !!G.walk);
loadAll(); pressAll(); check('on your feet nothing fires', aboard() === full && !G.torpGuard, aboard());
function sit(role) {
  var it = G.walk.plan.items.filter(function (i) { return i.kind === 'station' && i.role === role; })[0];
  if (!it) return null;
  G.walk.x = it.x + (it.x < 0 ? 0.7 : -0.7); G.walk.z = it.z; G.walk.yaw = it.x < 0 ? -Math.PI / 2 : Math.PI / 2; G.walk.pitch = 0;
  H.frame(16); key('e'); H.frame(16);
  return G.station && G.station.kind;
}
['gunner', 'engineer'].forEach(function (role) {
  var kind = sit(role); if (!kind) { check('there is a ' + role + ' station to sit at', false); return; }
  loadAll(); G.turretCoolUntil = 0; G.beams = [];
  var let_ = pressAll();
  check('at the ' + kind + ' console nothing fires and you stay sat', aboard() === full && !G.torpGuard && G.station && G.station.kind === kind, aboard());
  check('nor does the turret, from them', G.beams.length === 0);
  check('and the browser is still kept from going back', let_ === 0);
  key('Escape'); H.frame(16);
  check('Esc stands you up', !G.station && !!G.walk);
});


console.log((fail ? 'FAILED ' : 'passed ') + pass + ' ok, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
