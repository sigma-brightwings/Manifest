/* stationplans.test.js - the station and ship plan format (2026-12-19).
 *
 *     node test/stationplans.test.js
 *
 * Astra: "a good place to start would be taking every current ship type,
 * module type, and ship subsystem, and turning each of them into its own
 * section. Stellar cartography and geophysics can be reached from the same
 * room". And the order rule: "After the entryway and ship pathing, then
 * crew elevators and catwalks can be added." Pinned here:
 *  - every hull and every module kind in the game has a section;
 *  - the survey kinds share one room type;
 *  - placing refuses overlaps, doors need a shared wall, crew ways wait;
 *  - a plan file that is broken is refused with its reason, never thrown.
 */
global.window = global.window || global;
var pass = 0, fail = 0;
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  ok   ' + name + (detail !== undefined ? '   ' + detail : '')); }
  else { fail++; console.log('  FAIL ' + name + (detail !== undefined ? '   ' + detail : '')); }
}
['vec3', 'rng', 'kepler', 'economy', 'generate', 'sim'].forEach(function (m) { require('../src/' + m + '.js'); });
var Combat = require('../src/combat.js');
var SP = require('../src/stationplans.js');

console.log('the catalogue');
var missingHull = Object.keys(Combat.HULLS).filter(function (id) { return !SP.PIECES['hull:' + id]; });
check('every hull type is a section', missingHull.length === 0, missingHull.join(' '));
var kinds = {};
Object.keys(Combat.EQUIPMENT).forEach(function (id) { var e = Combat.EQUIPMENT[id]; kinds[e.slot + '/' + e.kind] = 1; });
var missingMod = Object.keys(kinds).filter(function (k) { return !SP.PIECES['mod:' + k]; });
check('every module kind is a section', missingMod.length === 0, missingMod.join(' '));
check('every subsystem is a section', SP.SUBSYSTEMS.every(function (s) { return SP.PIECES[s]; }));
check('stellar cartography and geophysics share the survey room',
  ['survey', 'magnet', 'gravity', 'sounder'].every(function (k) { return SP.consoleRoom(k) === 'survey'; }));
check('a survey module section sits in a survey room', SP.PIECES['mod:utility/survey'].room === 'survey');
check('a gun has an outside part', SP.PIECES['mod:hardpoint/gun'].exterior === true);
check('every piece is in a group', Object.keys(SP.PIECES).every(function (id) { return SP.GROUPS.indexOf(SP.PIECES[id].group) >= 0; }));

console.log('a blank plan');
var p = SP.blank('orbit', 'x');
check('format 1, one deck, nothing on it', p.format === 1 && p.decks.length === 1 && p.pieces.length === 0);
check('ship is a kind, with a mode of its own', SP.KINDS.indexOf('ship') >= 0 && SP.MODES.ship[0] === 'ship');

console.log('placing');
var a = SP.place(p, 'berthM', 0, 0, 'd0', 0);
check('a berth goes down', a.ok, a.why);
var b = SP.place(p, 'berthM', 4, 0, 'd0', 0);
check('a second on top of it is refused, and says why', !b.ok && /overlap/.test(b.why), b.why);
var r = SP.place(p, 'berthM', -20, -20, 'd0', 90);
check('turned 90 degrees west of the origin, it is as wide as it was deep',
  r.ok && Math.abs((r.piece.x1 - r.piece.x0) - SP.PIECES.berthM.d) < 1e-9 && r.piece.x0 < 0, r.ok ? (r.piece.x1 - r.piece.x0) : r.why);
var sp = SP.place(p, 'spine', SP.PIECES.berthM.w, 0, 'd0', 0);
check('a spine beside the berth', sp.ok, sp.why);
var d1 = SP.addDoor(p, a.piece.uid, sp.piece.uid);
check('a door on the wall they share', d1.ok, d1.why);
var d2 = SP.addDoor(p, a.piece.uid, r.piece.uid);
check('no door between rooms that do not touch', !d2.ok && /share a wall/.test(d2.why), d2.why);
var cw = SP.place(p, 'catwalk', 60, 60, 'd0', 0);
check('a catwalk waits for the entry and the ship paths', !cw.ok && /after the entry and the ship paths/.test(cw.why), cw.why);
var rm = SP.remove(p, sp.piece.uid);
check('removing the spine takes its door with it', rm.ok && p.doors.length === 0);
check('removing what is not there says so', !SP.remove(p, 'nope').ok);

console.log('reading a plan file');
var bad1 = SP.parse('{');
check('broken text is refused', !bad1.ok && /not a plan file|JSON/i.test(bad1.why), bad1.why);
var bad2 = SP.parse('{"format":2,"kind":"orbit","name":"x","decks":[],"pieces":[],"doors":[]}');
check('a newer format is refused, naming it', !bad2.ok && /format 2/.test(bad2.why), bad2.why);
var q = SP.blank('orbit', 'y'); q.pieces.push({ uid: 'p1', id: 'nonsense', x0: 0, x1: 1, z0: 0, z1: 1, deck: 'd0' });
var bad3 = SP.parse(JSON.stringify(q));
check('an unknown piece is refused, naming it', !bad3.ok && /nonsense/.test(bad3.why), bad3.why);
var rt = SP.parse(SP.stringify(p));
check('a plan survives being written and read', rt.ok && SP.stringify(rt.plan) === SP.stringify(p), rt.why);

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
