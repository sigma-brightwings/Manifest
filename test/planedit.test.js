/* planedit.test.js - editing a plan: snapping, doors, moving, hallways,
 * decks and ladders (2026-12-28).
 *
 *     node test/planedit.test.js
 *
 * The first designer accepted a room 1 m short of its neighbour and then
 * refused the door. Pinned here: near is enough; doors come with the room
 * and follow it; a hallway finds its own way or is refused with nothing
 * left behind; lifts and ladders join decks; and a file with a bad name or
 * a bad ladder is refused in words.
 */
global.window = global.window || global;
['vec3', 'rng', 'kepler', 'economy', 'generate', 'sim', 'combat'].forEach(function (m) { require('../src/' + m + '.js'); });
var SP = require('../src/stationplans.js'), PE = require('../src/planedit.js');
SP.refresh();
var pass = 0, fail = 0;
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  ok   ' + name); }
  else { fail++; console.log('  FAIL ' + name + (detail !== undefined ? '   ' + detail : '')); }
}
function put(p, id, x, z, size, deck) { var r = SP.place(p, id, x, z, deck || 'd0', 0, size); if (!r.ok) throw new Error(r.why); return r.piece; }
function overlapping(p) {
  var n = 0;
  p.pieces.forEach(function (a, i) { p.pieces.slice(i + 1).forEach(function (b) { if (SP.sharesDeck(a, b) && SP.overlaps(a, b)) n++; }); });
  return n;
}
/* Every door stands in a wall its rooms share. */
function doorsGood(p) {
  return p.doors.every(function (d) {
    var a = SP.byUid(p, d.a), b = SP.byUid(p, d.b);
    if (!a || !b) return false;
    if (d.axis === 'y') return !SP.sharesDeck(a, b);
    var w = SP.sharedWall(a, b, SP.doorNeeds(p, d.kind));
    return w && w.axis === d.axis && Math.abs(w.at - d.at) < 0.011 && Math.abs(d.along - w.along) <= (w.len - d.w) / 2 + 0.011;
  });
}

console.log('sizes');
var s = SP.blank('ship', 's');
var rx = put(s, 'reactor', 0, 0);
check('a ship\'s reactor room starts ship-sized', rx.x1 - rx.x0 < 4 && rx.z1 - rx.z0 < 5);
var o = SP.blank('orbit', 'o');
check('a station\'s stays as it was', SP.sizeOf('reactor', 'orbit').w === 10);
check('a ship room can be stretched, a station one cannot', SP.resizable(s, 'reactor') && !SP.resizable(o, 'reactor'));

console.log('snapping and doors');
var g = PE.snap(s, { x0: 3.6, x1: 5.1, z0: 0.4, z1: 8.4 }, ['d0'], null, 1);
check('a hallway 0.4 m short is brought to the wall', Math.abs(g.box.x0 - rx.x1) < 1e-9 && !g.hit && g.touches[0] === rx, JSON.stringify(g.box));
g = PE.snap(s, { x0: 2.5, x1: 4, z0: 0, z1: 8 }, ['d0'], null, 1);
check('one laid over a room is pushed out of it', !g.hit && g.touches.length === 1, JSON.stringify(g.box));
g = PE.snap(s, { x0: 3.4, x1: 4.9, z0: 3.8, z1: 9 }, ['d0'], null, 1);
check('one that only meets the corner slides along until a door fits', !!SP.sharedWall(rx, g.box, 0.9), JSON.stringify(g.box));
g = PE.snap(s, { x0: 20.04, x1: 22.04, z0: 0, z1: 2 }, ['d0'], null, 1);
check('far from everything it goes to the grid', g.box.x0 === 20 && !g.touches.length);
var hall = put(s, 'spine', rx.x1, 0, { w: 1.5, d: 12 });
check('a hallway gets a door to the room it touches', PE.connect(s, hall.uid).length === 1 && s.doors[0].w === 0.9);
var q = put(s, 'quarters', hall.x1, 0); PE.connect(s, q.uid);
var m = put(s, 'ship:medbay', hall.x1, q.z1); PE.connect(s, m.uid);
check('rooms beside a hallway join the hallway, not each other', s.doors.length === 3 && s.doors.every(function (d) { return d.a === hall.uid || d.b === hall.uid; }));

console.log('moving and stretching');
var r = PE.move(s, m.uid, hall.x1, 8);
check('a moved room keeps its door, in the wall', r.ok && doorsGood(s) && s.doors.length === 3, JSON.stringify(r));
var was = SP.stringify(s);
r = PE.move(s, m.uid, 0, 0);
check('onto another room it is refused by name, and nothing changes', !r.ok && /overlap the Reactor room/.test(r.why) && SP.stringify(s) === was, r.why);
r = PE.move(s, m.uid, 40, 40);
check('taken away, its door goes with the wall', r.ok && r.gone === 1 && s.doors.length === 2 && doorsGood(s));
r = PE.resize(s, hall.uid, { x0: hall.x0, x1: hall.x1, z0: 0, z1: 5 });
check('a shortened hallway keeps the doors that still fit', r.ok && doorsGood(s) && s.doors.length === 2);
r = PE.resize(s, hall.uid, { x0: hall.x0, x1: hall.x0 + 0.5, z0: 0, z1: 5 });
check('narrower than a door is refused', !r.ok && /narrower/.test(r.why));
r = PE.copy(s, q.uid);
check('a copy lands clear of everything', r.ok && !overlapping(s) && r.piece.id === 'quarters');
r = PE.turn(s, m.uid);
check('a room turns where it stands', r.ok && Math.abs((m.x1 - m.x0) - 3.2) < 0.011);

var edge = SP.blank('ship', 'e'), far = put(edge, 'cargo', 1995, 0, { w: 5, d: 6 }); PE.copy(edge, far.uid);
check('a copy at the edge of the plan stays inside it', edge.pieces.length === 2 && SP.parse(SP.stringify(edge)).ok);

console.log('hallways');
function two(ax, az, bx, bz, extra) {
  var p = SP.blank('ship', 'h'), a = put(p, 'cockpit', ax, az), b = put(p, 'cargo', bx, bz);
  (extra || []).forEach(function (e) { put(p, 'ship:compartment', e[0], e[1], { w: e[2], d: e[3] }); });
  return { p: p, a: a, b: b };
}
[['straight on', two(0, 20, -0.5, 0)], ['a corner', two(0, 20, 15, 0)], ['round a room in the way', two(0, 20, -0.5, 0, [[-4, 10, 12, 3]])],
 ['a short gap', two(0, 7, -0.5, 0)], ['two rooms in the way', two(0, 30, 0, 0, [[-6, 20, 12, 2], [-2, 12, 14, 2]])]].forEach(function (c) {
  var t = c[1], h = PE.hallway(t.p, t.a.uid, t.b.uid, 1.5, 'd0');
  var seen = {}, st = [t.a.uid]; seen[t.a.uid] = 1;
  while (st.length) { var u = st.pop(); t.p.doors.forEach(function (d) { var v = d.a === u ? d.b : d.b === u ? d.a : null; if (v && !seen[v]) { seen[v] = 1; st.push(v); } }); }
  check(c[0] + ': joined end to end, over nothing', h.ok && seen[t.b.uid] && !overlapping(t.p) && doorsGood(t.p), JSON.stringify(h) + JSON.stringify(t.p.pieces.slice(2)));
});
var boxed = two(0, 20, 0, 0, [[-3, 17.1, 9, 2.9], [-3, 23, 9, 2], [-3, 20, 3, 3], [2.8, 20, 3.2, 3]]), bw = SP.stringify(boxed.p);
r = PE.hallway(boxed.p, boxed.a.uid, boxed.b.uid, 1.5, 'd0');
check('a room shut in has no way out: refused, nothing left behind', !r.ok && /no way through/.test(r.why) && SP.stringify(boxed.p) === bw, r.why);

console.log('decks');
var k = SP.blank('ship', 'k');
var lift = put(k, 'lift', 0, 0), top = put(k, 'spine', 0, 2.2, { w: 1.5, d: 6 });
PE.connect(k, lift.uid);
r = PE.addDeck(k, 'd0', 1);
check('a lift carries on to a new deck under it', r.ok && r.carried === 1 && lift.decks.length === 2 && k.decks[1].y === -3.2);
var low = put(k, 'spine', 0, 2.2, { w: 1.5, d: 6 }, r.id); PE.connect(k, low.uid);
check('and a room down there gets a door to it', k.doors.length === 2 && doorsGood(k));
var mid = PE.addDeck(k, 'd0', 1);
check('a deck put between two is between them, and the lift passes it', mid.ok && PE.sorted(k).join() === 'd0,' + mid.id + ',' + r.id && lift.decks.length === 3);
check('a deck with a room on it is not removed', !PE.removeDeck(k, r.id).ok);
check('an empty one is', PE.removeDeck(k, mid.id).ok && k.decks.length === 2 && lift.decks.length === 2);
r = PE.span(k, lift.uid, 'd0', 'd0');
check('a lift cut back to one deck loses the door below', r.ok && lift.decks.length === 1 && k.doors.length === 1);
put(k, 'ship:stores', 0, -2, null, low.decks[0]);
var ks = SP.stringify(k); r = PE.span(k, lift.uid, 'd0', low.decks[0]);
check('one with something in its way names it, and stays', !r.ok && /Stores on deck 2/.test(r.why) && SP.stringify(k) === ks, r.why);

console.log('ladders');
r = PE.ladder(k, 0.7, 5, 'd0', 1);
check('a ladder joins the room under', r.ok && r.door.axis === 'y' && doorsGood(k), r.why);
check('and the walk and the power follow it', SP.serves(k, top.uid).length === 1 && k.doors.length === 2);
check('there is one between two rooms', !PE.ladder(k, 0.7, 6, 'd0', 1).ok);
var solo = put(k, 'ship:office', 20, 0); r = PE.ladder(k, 21, 1, 'd0', 1);
check('where there is no room under, it says so', !r.ok && /no room under/.test(r.why), r.why);
r = PE.move(k, low.uid, 30, 30);
check('a ladder goes when its room is taken away', r.ok && !k.doors.some(function (d) { return d.axis === 'y'; }));
PE.move(k, low.uid, 0, 2.2); PE.ladder(k, 0.7, 5, 'd0', 1);
SP.remove(k, low.uid);
check('or deleted', !k.doors.some(function (d) { return d.axis === 'y'; }));

console.log('files');
low = put(k, 'spine', 0, 2.2, { w: 1.5, d: 6 }, low.decks[0]); PE.ladder(k, 0.7, 5, 'd0', 1);
low.name = 'Lower hall'; k.decks[1].name = 'Hold';
var back = SP.parse(SP.stringify(k));
check('names and ladders survive a file', back.ok && SP.stringify(back.plan) === SP.stringify(k), back.why);
function broken(f) { var c = JSON.parse(SP.stringify(k)); f(c); var out; try { out = SP.parse(JSON.stringify(c)); } catch (e) { return 'threw ' + e.message; } return out.ok ? 'accepted' : 'refused'; }
[['a name that is not text', function (c) { c.pieces[0].name = { a: 1 }; }], ['a name with a line break', function (c) { c.pieces[0].name = 'a\nb'; }],
 ['a name as long as a page', function (c) { c.decks[0].name = new Array(500).join('x'); }], ['a ladder on one deck', function (c) { c.doors[0].axis = 'y'; }],
 ['a door between decks', function (c) { c.doors[c.doors.length - 1].axis = 'x'; }], ['a door nowhere', function (c) { c.doors[0].at = null; }],
 ['a door on no axis', function (c) { c.doors[0].axis = 'q'; }], ['a piece called constructor', function (c) { c.pieces[0].id = 'constructor'; }],
 ['a door to constructor', function (c) { c.doors[0].b = 'constructor'; }], ['a room on deck constructor', function (c) { c.pieces[0].decks = ['constructor']; }]].forEach(function (b) {
  var got = broken(b[1]); check(b[0] + ' is refused', got === 'refused', got);
});

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
