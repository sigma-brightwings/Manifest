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
var r = SP.place(p, 'berthM', -200, -200, 'd0', 90);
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


console.log('the ships they are checked for');
check('an M berth is wider than the widest M hull', SP.PIECES.berthM.w >= SP.ENVELOPE.M.w && SP.PIECES.berthM.d >= SP.ENVELOPE.M.d);
check('an XL hull berths by her own section, not an L berth', SP.PIECES['hull:carrier'] && SP.PIECES['hull:carrier'].d >= SP.ENVELOPE.XL.d);

/* An orbital station: the L port at the south, an open bay north of it,
 * the berths along its north edge (L, then M, then S), a spine up the west
 * side to walk from the port to the berths, and a bar off the spine. */
function orbitPlan(bayW) {
  var o = SP.blank('orbit', 'test');
  var P = function (id, x, z, deck, rot, size) { var r = SP.place(o, id, x, z, deck, rot, size); if (!r.ok) throw new Error(r.why); return r.piece.uid; };
  var u = {};
  u.port = P('lport', 0, 0, 'd0', 0, { w: 60, d: 40 });
  u.bay = P('approach', 4, 40, 'd0', 0, { w: bayW, d: 120 });
  u.spine = P('spine', 0, 40, 'd0', 0, { w: 4, d: 175 });
  u.L = P('berthL', 4, 160, 'd0', 0);
  u.M = P('berthM', 4 + SP.PIECES.berthL.w, 160, 'd0', 0);
  u.S = P('berthS', 4 + SP.PIECES.berthL.w + SP.PIECES.berthM.w, 160, 'd0', 0);
  u.bar = P('bar', -14, 100, 'd0', 0);
  /* A station needs its market desk and crew hall too (REQUIRED_ROOMS). */
  u.market = P('market', -10, 120, 'd0', 0);
  u.hall = P('crewhall', -12, 140, 'd0', 0);
  [['port', 'spine'], ['spine', 'L'], ['L', 'M'], ['M', 'S'], ['spine', 'bar'], ['spine', 'market'], ['spine', 'hall']].forEach(function (pr) {
    var d = SP.addDoor(o, u[pr[0]], u[pr[1]]); if (!d.ok) throw new Error(pr.join('-') + ': ' + d.why);
  });
  return { plan: o, u: u };
}
console.log('checking a plan');
var op = orbitPlan(120), c1 = SP.check(op.plan);
check('a sound orbital plan passes', c1.ok && c1.entry.ok && c1.ships.ok && c1.reach.ok, JSON.stringify(c1.problems));
check('each berth has its path drawn', [op.u.L, op.u.M, op.u.S].every(function (b) { return c1.ships.paths[b] && c1.ships.paths[b].length > 1; }));
check('crew ways open once the entry and the ship paths pass', SP.crewUnlocked(op.plan));
var cat = SP.place(op.plan, 'catwalk', -1.5, 60, 'd0', 0);
if (cat.ok) SP.addDoor(op.plan, cat.piece.uid, op.u.spine);
check('and a catwalk can go in', cat.ok, cat.why);
check('the plan is finished', SP.finished(op.plan).ok, SP.finished(op.plan).why);

var narrow = orbitPlan(30), c2 = SP.check(narrow.plan);
var why2 = c2.problems.map(function (p) { return p.why; }).join(' | ');
check('a 30 m bay is too narrow for the L and the M berths', !c2.ships.ok && /L/.test(why2) && /\bM\b/.test(why2), why2);
check('the reason gives the gap', /narrowest gap \d+ m/.test(why2), why2);
check('but an S ship still gets in', !!c2.ships.paths[narrow.u.S]);

var nobar = orbitPlan(120);
nobar.plan.doors = nobar.plan.doors.filter(function (d) { return d.b !== nobar.u.bar && d.a !== nobar.u.bar; });
var c3 = SP.check(nobar.plan);
check('a bar with no door cannot be reached, and is named', !c3.reach.ok && /Bar/.test(c3.reach.why), c3.reach.why);

var broken = orbitPlan(120);
var bc = SP.place(broken.plan, 'catwalk', -1.5, 60, 'd0', 0); SP.addDoor(broken.plan, bc.piece.uid, broken.u.spine);
SP.remove(broken.plan, broken.u.bay);
var f4 = SP.finished(broken.plan);
check('breaking the bay after a catwalk went in: not finished, crew ways named', !f4.ok && /crew ways/i.test(f4.why), f4.why);
check('and catwalks are locked again', !SP.crewUnlocked(broken.plan));

var noEntry = SP.blank('orbit', 'n');
check('a plan with no entry says so', !SP.check(noEntry).entry.ok && /entry/i.test(SP.check(noEntry).entry.why));

/* A ground port: the shaft head runs from the surface deck down to the bay
 * deck, and the berth is down there. */
var g = SP.blank('ground', 'g');
g.decks.push({ id: 'd1', y: -40 });
var sh = SP.place(g, 'shafthead', 0, 0, ['d0', 'd1'], 0, { w: 60, d: 60 });
var gb = SP.place(g, 'berthM', 60, 0, 'd1', 0);
var cg = SP.check(g);
check('a ground berth reached down the shaft passes', sh.ok && gb.ok && cg.ships.ok, JSON.stringify(cg.problems));
check('and the path goes down a deck', cg.ships.paths[gb.piece.uid] && cg.ships.paths[gb.piece.uid].some(function (c) { return c[0] === 'd1'; }) &&
  cg.ships.paths[gb.piece.uid].some(function (c) { return c[0] === 'd0'; }));
var lone = SP.blank('orbit', 'l'); SP.place(lone, 'lift', 0, 0, 'd0', 0);
check('a lift on one deck is a problem', SP.check(lone).problems.some(function (p) { return /lift/i.test(p.why) && /two decks/.test(p.why); }));


console.log('power, from the reactor outward');
/* A small ship: a corridor running north, the reactor and the survey room
 * off its east side, the cockpit, the airlock and a gun off its west. */
function shipPlan(gunAt) {
  var o = SP.blank('ship', 'boat'), u = {};
  /* The coordinates below are for the pieces' own sizes; a ship plan starts
   * its rooms smaller (sizeOf, 2026-12-28), so the sizes are said. */
  var P = function (k, id, x, z, size) { size = size || { w: SP.PIECES[id].w, d: SP.PIECES[id].d }; var r = SP.place(o, id, x, z, 'd0', 0, size); if (!r.ok) throw new Error(k + ': ' + r.why); u[k] = r.piece.uid; };
  P('hall', 'spine', 0, 0, { w: 4, d: 40 });
  P('reactor', 'reactor', 4, 0);
  P('survey', 'mod:utility/survey', 4, 34);
  P('cockpit', 'cockpit', -6, 0);
  P('lock', 'airlock', -4, 30);
  P('gun', 'mod:hardpoint/gun', gunAt[0], gunAt[1]);
  ['reactor', 'survey', 'cockpit', 'lock', 'gun'].forEach(function (k) {
    var d = SP.addDoor(o, u.hall, u[k]); if (!d.ok) throw new Error(k + ': ' + d.why);
  });
  return { plan: o, u: u };
}
var sp1 = shipPlan([-6, 10]), pw = SP.power(sp1.plan);
check('everything aboard has power', Object.keys(sp1.u).every(function (k) { return pw.powered[sp1.u[k]]; }), JSON.stringify(pw.carried));
check('nothing is merely carried', pw.carried.length === 0, JSON.stringify(pw.carried));
var hops = {}; pw.flow.forEach(function (f) { hops[f[1]] = f[0]; });
check('power runs reactor, then the corridor, then the survey room', hops[sp1.u.hall] === sp1.u.reactor && hops[sp1.u.survey] === sp1.u.hall);
check('the corridor knows it serves the reactor and the survey room',
  SP.serves(sp1.plan, sp1.u.hall).indexOf(sp1.u.reactor) >= 0 && SP.serves(sp1.plan, sp1.u.hall).indexOf(sp1.u.survey) >= 0);
check('the plan check reports power', SP.check(sp1.plan).power && SP.check(sp1.plan).power.ok);

var sp2 = shipPlan([-6, 10]); SP.remove(sp2.plan, sp2.u.hall);
var pw2 = SP.power(sp2.plan), cw2 = pw2.carried.map(function (c) { return c.why; }).join(' | ');
check('cut the corridor and the survey room is only carried, and says so', /Survey/.test(cw2) && /no power/.test(cw2), cw2);
check('and so is the gun', /Gun/.test(cw2), cw2);
check('carried things do not stop a plan being finished', !/no power/.test(SP.finished(sp2.plan).why || ''));

var sp3 = shipPlan([4, 12]), pw3 = SP.power(sp3.plan);
var g3 = pw3.carried.filter(function (c) { return c.uid === sp3.u.gun; })[0];
check('a gun with no mount on the hull edge is powered but carried', pw3.powered[sp3.u.gun] && g3 && /no mount/.test(g3.why), g3 && g3.why);

var sp4 = shipPlan([-6, 10]);
var r2 = SP.place(sp4.plan, 'reactor', -10, 18, 'd0', 0, { w: 10, d: 8 }); SP.addDoor(sp4.plan, sp4.u.hall, r2.piece.uid);
var pw4 = SP.power(sp4.plan);
check('two reactors: each piece counted once', pw4.flow.length === Object.keys(pw4.powered).length - 2, pw4.flow.length + ' vs ' + Object.keys(pw4.powered).length);

var st = orbitPlan(120), pst = SP.power(st.plan);
check('a station with no reactor takes power from the port mains', pst.powered[st.u.bar] && pst.carried.length === 0, JSON.stringify(pst.carried));


console.log('walking a plan');
var wp = orbitPlan(120), wk = SP.toWalk(wp.plan, 'd0');
var walkPieces = wp.plan.pieces.filter(function (q) { var L = SP.PIECES[q.id].layer; return L !== 'flight'; });
check('one walk room per walkable piece, the same boxes', wk.rooms.length === walkPieces.length && walkPieces.every(function (q) {
  var r = wk.rooms.filter(function (x) { return x.id === q.uid; })[0];
  return r && r.x0 === q.x0 && r.x1 === q.x1 && r.z0 === q.z0 && r.z1 === q.z1;
}));
check('the open bay is not a room you can walk in', !wk.rooms.some(function (r) { return r.id === wp.u.bay; }));
check('one door per plan door', wk.doors.length === wp.plan.doors.length);
var portRoom = wk.rooms.filter(function (r) { return r.id === wp.u.port; })[0];
check('you start in the entry', wk.spawn.x > portRoom.x0 && wk.spawn.x < portRoom.x1 && wk.spawn.z > portRoom.z0 && wk.spawn.z < portRoom.z1);
var Walk = require('../src/walk.js'), w0 = Walk.start(wk);
check('and the walking code takes it', w0.x === wk.spawn.x && Walk.standable ? Walk.standable(wk, w0.x, w0.z) : true);
check('berths are walk.js berths, with their size', wk.rooms.filter(function (r) { return r.kind === 'berth'; }).every(function (r) { return r.size; }));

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
