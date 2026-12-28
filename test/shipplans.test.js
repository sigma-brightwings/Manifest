/* shipplans.test.js - every ship in the game opens in the designer
 * (2026-12-28).
 *
 *     node test/shipplans.test.js
 *
 * For every hull: the plan is a good file, no two rooms overlap, every door
 * the game has is there, every room can be walked to from the airlock, and
 * the ship's own layout is the same afterwards.
 */
global.window = global.window || global;
['vec3', 'rng', 'kepler', 'economy', 'generate', 'sim', 'combat', 'crew', 'hulls', 'walk', 'consolekit', 'shipdeck', 'airlock', 'render', 'stationplans', 'planedit', 'shipplans'].forEach(function (m) { require('../src/' + m + '.js'); });
var SP = global.StationPlans, S = global.ShipPlans, H = global.Combat.HULLS;
SP.refresh();
var pass = 0, fail = 0;
function check(name, cond, detail) {
  if (cond) { pass++; if (process.env.V) console.log('  ok   ' + name); }
  else { fail++; console.log('  FAIL ' + name + (detail !== undefined ? '   ' + String(detail).slice(0, 600) : '')); }
}
function hers(id) { return global.Render.shipInterior({ hullId: id, bornId: id + '-1', dryMass: H[id].dryMass, cargo: {}, airlock: { ramp: 0 } }).plan; }
function face(p) { return JSON.stringify((p.decks ? Object.keys(p.decks).map(function (k) { return p.decks[k]; }) : [p]).map(function (d) { return [d.rooms, d.doors.map(function (q) { return [q.a, q.b, q.axis, q.at, q.w]; })]; })); }
check('every hull is on the list', S.list().length === Object.keys(H).length);
var sizes = {};
S.list().forEach(function (h) {
  var gp = hers(h.id), before = face(gp), r = S.fromHull(h.id);
  check(h.id + ' opens', r.ok, r.why);
  if (!r.ok) return;
  var p = r.plan, back = SP.parse(SP.stringify(p));
  check(h.id + ': it is a good plan file', back.ok, back.why);
  var over = [];
  p.pieces.forEach(function (a, i) { p.pieces.slice(i + 1).forEach(function (b) { if (SP.sharesDeck(a, b) && SP.overlaps(a, b)) over.push(SP.label(a) + '/' + SP.label(b)); }); });
  check(h.id + ': no two rooms overlap', !over.length, over.join(', '));
  check(h.id + ': every door she has is there', r.lost === 0, r.lost + ' lost');
  var c = SP.check(p);
  /* The Carrier's stowage is reached by a hoist for ships, in the game too. */
  var cut = c.problems.filter(function (q) { return /no way to walk/.test(q.why) && !(h.id === 'carrier' && /^Stowage/.test(q.why)); });
  check(h.id + ': one way in, and every room walked to from it', c.entry.ok && !cut.length, c.entry.why || cut.map(function (q) { return q.why; }).join('; '));
  var rooms = (gp.decks ? Object.keys(gp.decks).map(function (k) { return gp.decks[k]; }) : [gp]).reduce(function (n, d) { return n + d.rooms.length; }, 0);
  var spans = p.pieces.reduce(function (n, q) { return n + q.decks.length; }, 0);
  /* The Talon's crawlspace is two rooms on one side of her, one of them too
   * narrow to build: her plan has it as the one space it is. */
  var joined = h.id === 'talon' ? 1 : 0;
  check(h.id + ': none of her rooms is left out', spans === rooms - joined, spans + ' of ' + rooms);
  var z = S.sizeClass(p);
  check(h.id + ': by her decks she is the size she is sold as', z.size === h.size, z.size + ' at ' + Math.round(z.area) + ' m2, sold as ' + h.size);
  check(h.id + ': and has every room said to be common to that size', !z.lacks.length, z.lacks.join());
  (sizes[h.size] = sizes[h.size] || []).push(p.pieces.map(function (q) { return q.id; }));
  check(h.id + ': she is as she was', face(hers(h.id)) === before && face(gp) === before);
  if (process.env.V) console.log('     ' + p.pieces.length + ' rooms, ' + p.doors.length + ' doors, ' + p.decks.length + ' decks; ' + c.problems.map(function (q) { return q.why; }).slice(0, 4).join('; '));
});
Object.keys(sizes).forEach(function (z) {
  var all = sizes[z][0].filter(function (id, i, l) { return l.indexOf(id) === i && sizes[z].every(function (s) { return s.indexOf(id) >= 0; }); });
  check('what every ' + z + ' hull has is all on its list', all.slice().sort().join() === S.COMMON[z].slice().sort().join(), all.join());
});
check('a ship there is not is refused in words', !S.fromHull('constructor').ok && !S.fromHull('nope').ok);
console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
