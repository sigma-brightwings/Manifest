/* faults.test.js — damage that has a place aboard (faults.js, 2026-12-30).
 *
 *     node test/faults.test.js
 *
 * The owner wanted a crossing to carry a standing sense of something to
 * look after: corridors worth walking and checking. systems.js keeps a
 * health per system, which is everywhere at once and so nowhere you can
 * go. A FAULT is that missing health at a spot. The one rule this file
 * holds, after every step of every section:
 *
 *     a system's missing health  ==  the sum of its faults' losses
 *
 * so systems.js stays the figure combat, power and the yard read, and
 * nothing that reads it had to change.
 */
global.window = global;
var path = require('path');
var SRC = path.join(__dirname, '..', 'src');
var SS = require(path.join(SRC, 'systems.js'));
var Faults = require(path.join(SRC, 'faults.js'));

var pass = 0, fail = 0;
function check(n, c, d) { if (c) pass++; else { fail++; console.log('  FAIL  ' + n + (d !== undefined ? '   ' + d : '')); } }
function near(a, b, e) { return Math.abs(a - b) <= (e || 1e-6); }
function ship() { var s = { hullId: 'courier', hullMax: 100, crew: [] }; SS.init(s); return s; }
/* THE RULE, for all five systems. */
function rule(s, where) {
  for (var i = 0; i < SS.SYSTEMS.length; i++) {
    var id = SS.SYSTEMS[i].id, gap = (1 - SS.health(s, id)) - Faults.missing(s, id);
    check('the rule holds for ' + id + ' ' + where, Math.abs(gap) < 1e-6, gap);
  }
}

console.log('--- a fault is where the missing health is ---');
(function () {
  var s = ship();
  var r = Faults.sync(s, null);
  check('a whole ship gains no fault', r.added.length === 0 && r.cleared.length === 0);
  check('and lists none', Faults.list(s).length === 0);
  check('and carries no list it did not need', !s.faults || s.faults.length === 0);
  rule(s, 'whole');

  SS.damage(s, 'reactor', 0.25);
  r = Faults.sync(s, null);
  var f = Faults.list(s, 'reactor');
  check('a loss becomes one fault', r.added.length === 1 && f.length === 1, f.length);
  check('of that system', f[0] && f[0].sys === 'reactor');
  check('carrying the loss', f[0] && near(f[0].loss, 0.25) && near(f[0].loss0, 0.25), f[0] && f[0].loss);
  check('a strike unless told otherwise', f[0] && f[0].kind === 'strike');
  check('and known about', f[0] && f[0].found === true);
  check('no other system has one', Faults.list(s).length === 1);
  rule(s, 'after one loss');
  var firstId = f[0].id;

  SS.damage(s, 'reactor', 0.1);
  r = Faults.sync(s, null, { kind: 'hit' });
  f = Faults.list(s, 'reactor');
  check('a second loss is a second fault', f.length === 2 && r.added.length === 1);
  check('the sum is the missing health', near(Faults.missing(s, 'reactor'), 0.35), Faults.missing(s, 'reactor'));
  check('the new one is a hit', r.added[0] && r.added[0].kind === 'hit');
  check('the first kept its name', f[0].id === firstId && f[1].id !== firstId);
  rule(s, 'after two');
  var secondId = f[1].id;

  check('syncing again changes nothing', Faults.sync(s, null).added.length === 0 && Faults.list(s).length === 2);

  console.log('--- health raised by somebody else ---');
  SS.setHealth(s, 'reactor', 0.9);
  r = Faults.sync(s, null);
  f = Faults.list(s, 'reactor');
  check('the faults shrink to match', near(Faults.missing(s, 'reactor'), 0.1), Faults.missing(s, 'reactor'));
  check('each in proportion', f.length === 2 && near(f[0].loss / f[1].loss, 2.5, 1e-4), f.length === 2 && f[0].loss / f[1].loss);
  check('what they were is remembered', near(f[0].loss0, 0.25) && near(f[1].loss0, 0.1));
  check('none cleared yet', r.cleared.length === 0);
  rule(s, 'after a raise');

  SS.damage(s, 'drive', 0.4);
  Faults.sync(s, null);
  SS.yardRepair(s);
  r = Faults.sync(s, null);
  check('a yard leaves no fault', Faults.list(s).length === 0, Faults.list(s).length);
  check('and says which went', r.cleared.indexOf(firstId) >= 0 && r.cleared.indexOf(secondId) >= 0 && r.cleared.length === 3, r.cleared.join(','));
  rule(s, 'after the yard');

  SS.damage(s, 'reactor', 0.2);
  r = Faults.sync(s, null);
  check('a name is never used twice', r.added[0] && r.added[0].id !== firstId && r.added[0].id !== secondId, r.added[0] && r.added[0].id);
  check('names say whose they are', r.added[0] && r.added[0].id.indexOf('reactor-') === 0);
})();

console.log('--- nothing to sync ---');
(function () {
  check('no ship is no crash', (function () { try { var r = Faults.sync(null, null); return r.added.length === 0; } catch (e) { return false; } })());
  check('a ship systems.js has never seen is whole', (function () { var s = {}; Faults.sync(s, null); return Faults.list(s).length === 0; })());
  check('the remainder is what the field cap leaves', near(Faults.REMAIN, 1 - SS.FIELD_CAP));
})();

console.log('--- where a fault goes: every hull the game has ---');
/* The real plans, from the real game: placement is only worth anything
 * against the rooms a player will actually walk. */
var H = require('./headless-boot.js');
H.start('kawartha');
var Render = global.Render, Combat = global.Combat, Walk = global.Walk;
function planOf(hullId) {
  var d = Render.shipInterior(Object.assign({}, H.G.ship, { hullId: hullId }));
  return d ? d.plan : null;
}
/* A small seeded stream, so a failure here is the same failure tomorrow. */
function seeded(n) { var a = n >>> 0 || 1; return function () { a = (a + 0x6D2B79F5) >>> 0; var t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function deckView(plan, deck) { return plan.decks ? plan.decks[deck] : plan; }
function gapTo(box, x, z) {                       // how far a point is from a box in plan
  var dx = Math.max(box.x0 - x, 0, x - box.x1), dz = Math.max(box.z0 - z, 0, z - box.z1);
  return Math.sqrt(dx * dx + dz * dz);
}
/* The way through a door: the gap in the wall, not the wide box around it
 * that opens the door as you come up. Worked out here from the door's own
 * numbers, not asked of faults.js, so the two can disagree. */
function opening(d) {
  if (d.axis === 'z') return { x0: d.x0, x1: d.x1, z0: d.at, z1: d.at };
  if (d.axis === 'x') return { x0: d.at, x1: d.at, z0: d.z0, z1: d.z1 };
  return d;
}
var PER = 20, tightBy = {};
/* And a ship the player drew herself: three decks, from the designer. The
 * same drawing customdeck.test.js walks through, copied so that this file
 * does not depend on that one's order of work. */
var SP = global.StationPlans;
function drawn() {
  var p = SP.blank('ship', 'Three Decks'), d0 = 'd0';
  function put(id, x0, x1, z0, z1, decks) { var q = { uid: 'p' + (++p.seq), id: id, decks: [].concat(decks), x0: x0, x1: x1, z0: z0, z1: z1, rot: 0 }; p.pieces.push(q); return q; }
  p.decks = [{ id: d0, y: 0 }, { id: 'd1', y: -3 }, { id: 'd2', y: -6 }]; p.pieces = []; p.doors = [];
  var cock = put('cockpit', -1.5, 1.5, 4, 7, d0), hall = put('spine', -0.8, 0.8, -2, 4, d0), lift = put('lift', -1.2, 1.2, -4.4, -2, [d0, 'd1', 'd2']);
  var mid = put('spine', -0.8, 0.8, -2, 5, 'd1'), eng = put('engine', -2.4, 2.4, -10, -4.4, 'd1'), ls = put('lifesupport', 0.8, 3.4, 0, 3, 'd1'), quart = put('quarters', -4.8, -0.8, -1, 3, 'd1'), radio = put('ship:radio', 0.8, 2.8, 1, 3, d0);
  var hold = put('cargo', -3, 3, -10, -4.4, 'd2'), lock = put('airlock', -1.3, 1.3, -2, 4, 'd2'), store = put('ship:stores', -1.3, 1.3, 4, 7, 'd2');
  [[cock, hall], [hall, lift], [mid, lift], [mid, ls], [mid, quart], [eng, lift], [radio, hall], [hold, lift], [lock, lift]].forEach(function (d) { var r = SP.addDoor(p, d[0].uid, d[1].uid, 'door'); if (!r.ok) console.log('door', d[0].id, d[1].id, r.why); });
  var l = SP.addLadder(p, mid.uid, store.uid, 0, 4.5); if (!l.ok) console.log('ladder', l.why);
  return p;
}
var own = global.CustomHull.register(drawn());
check('the drawn ship can be built', own.ok, own.why);
var hullIds = Object.keys(Combat.HULLS);
if (own.ok && hullIds.indexOf(own.id) < 0) hullIds.push(own.id);   // a drawn hull is looked up, not listed
hullIds.forEach(function (hullId) {
  var plan = planOf(hullId), rnd = seeded(hullId.length * 7919 + 13);
  if (!plan) { check(hullId + ' has an interior to place in', false); return; }
  var bad = { room: 0, door: 0, item: 0, stand: 0, nul: 0, tier: 0 }, tight = 0, n = 0, lsIn = 0, lsRooms = plan.rooms.filter(function (r) { return r.kind === 'lifesupport'; }).length;
  SS.SYSTEMS.forEach(function (sys) {
    for (var i = 0; i < PER; i++) {
      var at = Faults.place(plan, sys.id, rnd); n++;
      if (!at) { bad.nul++; continue; }
      var room = plan.rooms.filter(function (r) { return r.id === at.room && String(r.deck) === String(at.deck); })[0];
      if (!room || at.x < room.x0 || at.x > room.x1 || at.z < room.z0 || at.z > room.z1) { bad.room++; continue; }
      if (sys.id === 'lifesupport' && room.kind === 'lifesupport') lsIn++;
      if (!(at.clear >= Faults.CLEAR_MIN && at.clear <= Faults.CLEAR)) bad.tier++;
      if (at.clear < Faults.CLEAR) tight++;
      plan.doors.forEach(function (d) { if (String(d.deck) === String(at.deck) && d.x0 !== undefined && gapTo(opening(d), at.x, at.z) < at.clear - 1e-9) bad.door++; });
      plan.items.forEach(function (it) { if (String(it.deck) === String(at.deck) && Math.hypot(it.x - at.x, it.z - at.z) < at.clear - 1e-9) bad.item++; });
      /* Somewhere to stand within a metre: E reaches 1.8 m (walk.js REACH),
       * so a metre is a fault you can plainly get at. Searched on a grid,
       * because the ground beside a tank is a strip a few probes miss. */
      var dv = deckView(plan, at.deck), ok = false;
      for (var gx = -1; gx <= 1.0001 && !ok; gx += 0.1) for (var gz = -1; gz <= 1.0001 && !ok; gz += 0.1) {
        ok = gx * gx + gz * gz <= 1.0001 && Walk.standable(dv, at.x + gx, at.z + gz, true);
      }
      if (!ok) bad.stand++;
    }
  });
  check(hullId + ': every fault has a place', bad.nul === 0, bad.nul + ' of ' + n);
  check(hullId + ': inside a room of her own', bad.room === 0, bad.room);
  check(hullId + ': a clearance it can name', bad.tier === 0, bad.tier);
  if (tight) tightBy[hullId] = tight + '/' + n;
  check(hullId + ': clear of every doorway', bad.door === 0, bad.door);
  check(hullId + ': clear of everything you use', bad.item === 0, bad.item);
  check(hullId + ': within a metre of somewhere to stand', bad.stand === 0, bad.stand);
  if (lsRooms) check(hullId + ': life support faults are in life support', lsIn === PER, lsIn + ' of ' + PER);
});

/* MEASURED, not asserted: how often a room was too small for the full
 * clearance. A crawlspace 0.8 m wide cannot keep anything 0.6 m from its
 * own door and tanks, and the fault still belongs in that room. */
console.log('  placed closer than ' + Faults.CLEAR + ' m: ' + (Object.keys(tightBy).map(function (k) { return k + ' ' + tightBy[k]; }).join(', ') || 'none'));

console.log('--- placed late, and placed again ---');
(function () {
  var s = ship(), dart = planOf('dart'), carrier = planOf('carrier');
  SS.damage(s, 'drive', 0.3);
  var threw = false;
  try { Faults.sync(s, null); } catch (e) { threw = true; }
  var f = Faults.list(s)[0];
  check('damage with no plan to hand does not throw', !threw);
  check('and leaves the fault unplaced', f && f.room === null);
  check('which says so in words', Faults.where(f, null) === 'not yet found aboard' && Faults.where(f, dart) === 'not yet found aboard');
  Faults.sync(s, dart, { rnd: seeded(5) });
  check('the next sync with a plan places it', f.room !== null && dart.rooms.some(function (r) { return r.id === f.room; }), f.room);
  check('and then it can say where', /\S/.test(Faults.where(f, dart)) && Faults.where(f, dart) !== 'not yet found aboard', Faults.where(f, dart));
  var was = { x: f.x, z: f.z, room: f.room };
  Faults.sync(s, dart, { rnd: seeded(99) });
  check('a placed fault stays where it is', f.x === was.x && f.z === was.z && f.room === was.room);

  /* A new hull under the same damage: nothing is lost, everything is found again. */
  SS.damage(s, 'lifesupport', 0.2); Faults.sync(s, dart, { rnd: seeded(6) });
  var losses = Faults.list(s).map(function (x) { return x.loss; }).join(',');
  Faults.sync(s, carrier, { rnd: seeded(7) });
  var moved = Faults.list(s);
  check('another hull: every fault is in one of HER rooms', moved.every(function (x) { return carrier.rooms.some(function (r) { return r.id === x.room && String(r.deck) === String(x.deck); }); }),
        moved.map(function (x) { return x.room + '@' + x.deck; }).join(' '));
  check('and none changed size', moved.map(function (x) { return x.loss; }).join(',') === losses);
  rule(s, 'after a change of hull');

  check('no interior, no place', Faults.place(null, 'drive', seeded(1)) === null);
  check('a plan with no rooms, no place', Faults.place({ rooms: [], doors: [], items: [] }, 'drive', seeded(1)) === null);
})();

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
