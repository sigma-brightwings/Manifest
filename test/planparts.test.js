/* planparts.test.js - lifts, angled cargo elevators, stairs, ladders and
 * blast doors in the station designer (2026-12-20).
 *
 *     node test/planparts.test.js
 *
 * Astra: "station designer needs to be able to have those angled cargo
 * elevators and vertical lifts, blast doors, etc included in it." The
 * game has them: the 45-degree cargo lift a ship rides down at a ground
 * port (render.js levelPad), the vertical pad lift, and the blast doors
 * that shut the bays off from each other (sim.js routeDoors). Pinned:
 *  - an angled cargo elevator joins decks and carries a ship down it;
 *  - stairs join decks for people; an inclined ladder does too, and is a
 *    crew way, so it waits for the entry and the ship paths;
 *  - doors come in kinds - door, blast door, airlock, hatch - a blast door
 *    may close off a bay, a door that is not a kind is refused, and the
 *    kind survives a file and a walk.
 */
global.window = global.window || global;
var pass = 0, fail = 0;
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  ok   ' + name + (detail !== undefined ? '   ' + detail : '')); }
  else { fail++; console.log('  FAIL ' + name + (detail !== undefined ? '   ' + detail : '')); }
}
['vec3', 'rng', 'kepler', 'economy', 'generate', 'sim'].forEach(function (m) { require('../src/' + m + '.js'); });
require('../src/combat.js');
var SP = require('../src/stationplans.js');
var P = SP.PIECES;

console.log('the pieces');
check('an angled cargo elevator is an elevator that joins decks, for ships, at 45 degrees',
  P.inclinelift && P.inclinelift.group === 'elevators' && P.inclinelift.joinsDecks && P.inclinelift.layer === 'flight' && P.inclinelift.incline === 45);
check('the vertical pad lift is still there', P.padlift && P.padlift.joinsDecks);
check('stairs join decks, for people', P.stairs && P.stairs.joinsDecks && P.stairs.layer === 'walk' && P.stairs.group === 'interstitial');
check('an inclined ladder is a crew way that joins decks', P.ladder && P.ladder.group === 'crewways' && P.ladder.joinsDecks);
check('the door kinds', JSON.stringify(SP.DOOR_KINDS) === JSON.stringify(['door', 'blast', 'airlock', 'hatch']));

console.log('a ship rides the angled elevator down');
var g = SP.blank('ground', 'g');
g.decks.push({ id: 'd1', y: -40 });
SP.place(g, 'shafthead', 0, 0, 'd0', 0, { w: 60, d: 60 });
var inc = SP.place(g, 'inclinelift', 60, 0, ['d0', 'd1'], 0, { w: 80, d: 60 });
var bay = SP.place(g, 'berthL', 140, 0, 'd1', 0);
check('placed across two decks', inc.ok && bay.ok, (inc.why || '') + (bay.why || ''));
var cg = SP.check(g);
check('the L berth at the bottom can be flown into', cg.ships.ok && cg.ships.paths[bay.piece.uid], JSON.stringify(cg.problems));
var path = cg.ships.paths[bay.piece.uid] || [];
check('and the way in goes down the elevator', path.some(function (c) { return c[0] === 'd1' && c[1] > 60 && c[1] < 140; }));

console.log('doors in kinds');
var o = SP.blank('orbit', 'o');
var port = SP.place(o, 'lport', 0, 0, 'd0', 0).piece;
var ap = SP.place(o, 'approach', 0, 40, 'd0', 0, { w: 60, d: 60 }).piece;
var b = SP.place(o, 'berthS', 60, 40, 'd0', 0).piece;
var bd = SP.addDoor(o, ap.uid, b.uid, 'blast');
check('a blast door closes the berth off from the bay', bd.ok && bd.door.kind === 'blast', bd.why);
check('as wide as the wall it closes', bd.ok && bd.door.w >= Math.min(SP.PIECES.berthS.d, 60) - 1e-9, bd.door && bd.door.w);
var sp = SP.place(o, 'spine', -4, 0, 'd0', 0, { w: 4, d: 80 }).piece;
var al = SP.addDoor(o, port.uid, sp.uid, 'airlock');
check('an airlock between the port and the spine', al.ok && al.door.kind === 'airlock', al.why);
var plain = SP.addDoor(o, sp.uid, ap.uid);
check('a door with no kind is a door', !plain.ok || plain.door.kind === 'door', plain.why);
var bad = SP.addDoor(o, b.uid, port.uid, 'portcullis');
check('a door that is not a kind is refused, and says why', !bad.ok && /portcullis/.test(bad.why), bad.why);
check('a blast door does not stop the ship getting in', SP.check(o).ships.ok, JSON.stringify(SP.check(o).problems));
var rt = SP.parse(SP.stringify(o));
check('the kinds survive the file', rt.ok && rt.plan.doors.some(function (d) { return d.kind === 'blast'; }) && rt.plan.doors.some(function (d) { return d.kind === 'airlock'; }));
var q = JSON.parse(SP.stringify(o)); q.doors[0].kind = 'portcullis';
check('a file with a door that is not a kind is refused', !SP.parse(JSON.stringify(q)).ok && /portcullis/.test(SP.parse(JSON.stringify(q)).why));
var w = SP.toWalk(o, 'd0');
check('and the walk knows which doors are which', w.doors.some(function (d) { return d.kind === 'airlock'; }));

console.log('a ladder waits like the other crew ways');
var l = SP.blank('orbit', 'l'); l.decks.push({ id: 'd1', y: -10 });
var lr = SP.place(l, 'ladder', 0, 0, ['d0', 'd1'], 0);
check('an inclined ladder is locked on a plan with no entry yet', !lr.ok && /after the entry and the ship paths/.test(lr.why), lr.why);

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
