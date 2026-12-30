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

console.log('--- faults keep apart from each other ---');
/* Found by the branch's review (2026-12-30): nothing kept two faults
 * apart, and in a fighter's cockpit five weapons hits landed on one spot.
 * The walker faces the nearest, so only the first could ever be mended by
 * hand. Four faults in every system of every hull, three ship names each. */
(function () {
  var stacked = [], close = 0, pairs = 0, unplaced = 0;
  hullIds.forEach(function (hullId) {
    var plan = planOf(hullId);
    ['Aster', 'Brand', 'Culver'].forEach(function (name) {
      var s = { hullId: hullId, shipName: name, hullMax: 100, crew: [] }; SS.init(s);
      for (var n = 0; n < 4; n++) {
        SS.SYSTEMS.forEach(function (sd) { SS.damage(s, sd.id, 0.08); });
        Faults.sync(s, plan, { kind: 'hit' });
      }
      var l = Faults.list(s);
      for (var i = 0; i < l.length; i++) {
        if (l[i].room === null) { unplaced++; continue; }
        for (var j = i + 1; j < l.length; j++) {
          if (l[j].room === null || String(l[i].deck) !== String(l[j].deck)) continue;
          var d = Math.sqrt(Math.pow(l[i].x - l[j].x, 2) + Math.pow(l[i].z - l[j].z, 2));
          pairs++;
          if (d < 0.35 - 1e-9) { close++; if (stacked.length < 5) stacked.push(hullId + ' ' + l[i].id + '/' + l[j].id + ' ' + d.toFixed(2)); }
        }
      }
    });
  });
  check('no two faults of a ship within 0.35 m of each other, on any hull', close === 0, close + ' of ' + pairs + ' pairs: ' + stacked.join(', '));
  check('and none left without a place for want of room', unplaced === 0, unplaced);
})();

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

console.log('--- mending by hand ---');
(function () {
  var s = ship();
  SS.damage(s, 'drive', 0.2); Faults.sync(s, null);
  var f = Faults.list(s, 'drive')[0];
  check('a fresh fault can be mended', Faults.mendRefusal(s, f.id) === null, Faults.mendRefusal(s, f.id));
  check('an unknown one cannot, and says so', Faults.mendRefusal(s, 'drive-999') === 'no such fault' && Faults.mend(s, 'drive-999', 1).ok === false);
  var eta = Faults.mendEta(s, f.id);
  check('it says how long', eta > 0 && isFinite(eta), eta);
  check('the median fault is a minute or two of work, not ten', near(eta, 0.14 / Faults.HAND_RATE, 1e-6) && Faults.HAND_RATE > SS.REPAIR_RATE * 3, Faults.HAND_RATE);
  var r = Faults.mend(s, f.id, 1);
  check('a second of work takes a second off', r.ok && !r.done && near(0.2 - f.loss, Faults.HAND_RATE, 1e-9), 0.2 - f.loss);
  check('and gives it to the system', near(SS.health(s, 'drive'), 0.8 + Faults.HAND_RATE, 1e-9), SS.health(s, 'drive'));
  rule(s, 'part way through a mend');
  var steps = 0;
  while (!r.done && steps < 100000) { r = Faults.mend(s, f.id, 0.5); steps++; }
  check('small steps end at the remainder', r.done && near(f.loss, 0.06), f.loss);
  check('having taken about as long as it said', near(steps * 0.5 + 1, eta, 1), steps * 0.5 + 1 + ' vs ' + eta);
  check('the system has the rest back', near(SS.health(s, 'drive'), 0.94), SS.health(s, 'drive'));
  check('what it was is still remembered', near(f.loss0, 0.2));
  rule(s, 'after a whole mend');
  var before = f.loss, hBefore = SS.health(s, 'drive');
  r = Faults.mend(s, f.id, 5);
  check('hands can do no more, in those words', r.ok === false && r.why === 'patched as far as hands can take it — a yard does the rest' && Faults.mendRefusal(s, f.id) === r.why, r.why);
  check('and the refusal changed nothing', f.loss === before && SS.health(s, 'drive') === hBefore);
  check('no time left on it', Faults.mendEta(s, f.id) === 0);

  /* One enormous step: a save loaded after a week away, a stalled tab. */
  var t = ship();
  SS.damage(t, 'shields', 0.2); SS.damage(t, 'weapons', 0.5); Faults.sync(t, null);
  var g = Faults.list(t, 'shields')[0];
  r = Faults.mend(t, g.id, 1e7);
  check('one huge step ends at the same figures', r.ok && r.done && near(g.loss, 0.06) && near(SS.health(t, 'shields'), 0.94), g.loss);
  check('and no system is over whole', SS.SYSTEMS.every(function (x) { return SS.health(t, x.id) <= 1; }));
  check('nor is another system touched', near(SS.health(t, 'weapons'), 0.5));
  rule(t, 'after one huge step');
  check('nonsense time mends nothing', Faults.mend(t, Faults.list(t, 'weapons')[0].id, NaN).loss === 0.5 && Faults.mend(t, Faults.list(t, 'weapons')[0].id, -5).loss === 0.5);

  /* Who helps, and what power does. */
  var a = ship(), b = ship(), c = ship();
  [a, b, c].forEach(function (x) { SS.damage(x, 'lifesupport', 0.3); Faults.sync(x, null); });
  b.crew = [{ role: 'engineer' }]; c.crew = [{ role: 'engineer' }];
  var ida = Faults.list(a)[0].id;
  check('an engineer aboard makes it shorter', Faults.mendEta(b, ida) < Faults.mendEta(a, ida), Faults.mendEta(b, ida) + ' vs ' + Faults.mendEta(a, ida));
  var plain = Faults.mendEta(c, ida);
  for (var i = 0; i < 4; i++) SS.push(c, 'sys');
  check('power to the subsystems, shorter still', Faults.mendEta(c, ida) < plain, Faults.mendEta(c, ida) + ' vs ' + plain);

  /* The reactor gives its power back as it is mended. */
  var q = ship();
  SS.damage(q, 'reactor', 0.5); Faults.sync(q, null);
  var low = SS.pipsAvailable(q);
  Faults.mend(q, Faults.list(q, 'reactor')[0].id, 1e7);
  check('a mended reactor feeds more than a broken one', SS.pipsAvailable(q) > low, SS.pipsAvailable(q) + ' vs ' + low);
  rule(q, 'after the reactor');

  /* Somebody else raised the system meanwhile: the fault that is left may
   * already be under what hands could have reached. */
  var u = ship();
  SS.damage(u, 'drive', 0.4); Faults.sync(u, null);
  SS.setHealth(u, 'drive', 0.95); Faults.sync(u, null);
  var left = Faults.list(u, 'drive')[0];
  check('a fault already under its remainder asks for a yard', left && left.loss < Faults.REMAIN * left.loss0 && /a yard does the rest/.test(Faults.mendRefusal(u, left.id)), left && left.loss);
})();

console.log('--- into a save and out again ---');
(function () {
  var Save = global.Save, dart = planOf('dart');
  check('the save version has not moved', Save.VERSION === 6, Save.VERSION);
  function flat(x) { return x.map(function (f) { return [f.id, f.sys, f.loss, f.loss0, f.kind, f.found, f.room, f.deck, f.x, f.z, f.wall].join('|'); }).join('  '); }

  var s = ship();
  SS.damage(s, 'drive', 0.3); Faults.sync(s, dart);
  SS.damage(s, 'lifesupport', 0.25); Faults.sync(s, dart, { kind: 'hit' });
  Faults.mend(s, Faults.list(s, 'drive')[0].id, 20);
  var packed = JSON.parse(JSON.stringify(Faults.pack(s)));
  var t = ship(); t.sys = JSON.parse(JSON.stringify(s.sys));
  Faults.unpack(t, packed);
  check('what was packed comes back the same', flat(Faults.list(t)) === flat(Faults.list(s)) && Faults.list(t).length === 2, flat(Faults.list(t)));
  check('and syncing it changes nothing', (function () { var r = Faults.sync(t, dart); return !r.added.length && !r.cleared.length && flat(Faults.list(t)) === flat(Faults.list(s)); })());
  SS.damage(t, 'drive', 0.1); Faults.sync(t, dart);
  var ids = Faults.list(t).map(function (f) { return f.id; });
  check('a fault after the reload gets a name nobody has', ids.length === 3 && ids.filter(function (x, i) { return ids.indexOf(x) === i; }).length === 3, ids.join(','));
  check('a whole ship packs to nothing', Faults.pack(ship()) === null);

  console.log('--- a save from before there were faults ---');
  function old() { var o = ship(); o.shipName = 'Marigold'; o.sys = { drive: 0.55, shields: 0.8, reactor: 1 }; Faults.unpack(o, undefined); Faults.sync(o, dart); return o; }
  var a = old(), b = old();
  check('one fault for each damaged system', Faults.list(a).length === 2 && Faults.list(a, 'drive').length === 1 && Faults.list(a, 'shields').length === 1, Faults.list(a).length);
  check('known about, and somewhere', Faults.list(a).every(function (f) { return f.found === true && f.room !== null; }));
  check('the same place every time it is loaded', flat(Faults.list(a)) === flat(Faults.list(b)), flat(Faults.list(a)) + '   vs   ' + flat(Faults.list(b)));
  rule(a, 'on an old save');
  var c = ship(); c.shipName = 'Bramble'; c.sys = { drive: 0.55, shields: 0.8 }; Faults.unpack(c, undefined); Faults.sync(c, dart);
  check('another ship of the same hull is hurt somewhere of her own', flat(Faults.list(c)) !== flat(Faults.list(a)));
  check('the stream is seeded, not the clock', (function () { var r1 = Faults.seeded(a), r2 = Faults.seeded(a); return r1() === r2() && typeof r1() === 'number'; })());

  console.log('--- a save from a stranger ---');
  function hostile(name, data, sys) {
    var h = ship(); h.sys = sys || { drive: 0.5, weapons: 0.9 };
    var threw = null;
    try { Faults.unpack(h, data); Faults.sync(h, dart); } catch (e) { threw = e.message; }
    check(name + ': nothing thrown', threw === null, threw);
    var l = Faults.list(h);
    check(name + ': every fault left is a real one', l.length <= Faults.MAX + SS.SYSTEMS.length && l.every(function (f) {
      return SS.BY_ID[f.sys] && isFinite(f.loss) && f.loss > 0 && f.loss <= 1 && f.loss0 >= f.loss && /^(strike|hit|wear|breach)$/.test(f.kind) &&
        typeof f.id === 'string' && f.id.length < 40 && typeof f.found === 'boolean' && isFinite(f.x) && isFinite(f.z) &&
        dart.rooms.some(function (r) { return r.id === f.room && f.x >= r.x0 && f.x <= r.x1 && f.z >= r.z0 && f.z <= r.z1; });
    }), JSON.stringify(l).slice(0, 200));
    var uniq = {}; l.forEach(function (f) { uniq[f.id] = 1; });
    check(name + ': no two share a name', Object.keys(uniq).length === l.length);
    rule(h, 'after ' + name);
    return h;
  }
  hostile('not a list', { length: 3, 0: {} });
  hostile('a word', 'faults');
  hostile('a number', 7);
  hostile('nothings', [null, undefined, 0, 'x', [], {}]);
  hostile('a loss that is not a number', [{ id: 'drive-1', sys: 'drive', loss: NaN, loss0: 0.5 }]);
  hostile('a loss of fifty', [{ id: 'drive-1', sys: 'drive', loss: 50, loss0: 50 }]);
  hostile('a loss below nothing', [{ id: 'drive-1', sys: 'drive', loss: -0.5, loss0: 0.5 }]);
  hostile('a system there is none of', [{ id: 'warp-1', sys: 'warp', loss: 0.5, loss0: 0.5 }, { id: 'x-2', sys: '__proto__', loss: 0.5, loss0: 0.5 }]);
  hostile('a place off the ship', [{ id: 'drive-1', sys: 'drive', loss: 0.5, loss0: 0.5, room: 'engine', deck: 'main', x: 1e300, z: -1e300 }]);
  hostile('a place that is not a number', [{ id: 'drive-1', sys: 'drive', loss: 0.5, loss0: 0.5, room: 'engine', deck: 'main', x: 'left', z: {} }]);
  hostile('a room with a name a page long', [{ id: 'drive-1', sys: 'drive', loss: 0.5, loss0: 0.5, room: new Array(5000).join('r'), deck: new Array(5000).join('d'), x: 0, z: 0 }]);
  hostile('names that are not names', [{ id: { toString: function () { throw new Error('ran'); } }, sys: 'drive', loss: 0.25, loss0: 0.25 }, { id: new Array(999).join('i'), sys: 'drive', loss: 0.25, loss0: 0.25 }]);
  hostile('two with one name', [{ id: 'drive-1', sys: 'drive', loss: 0.25, loss0: 0.25 }, { id: 'drive-1', sys: 'drive', loss: 0.25, loss0: 0.25 }]);
  hostile('a kind there is none of', [{ id: 'drive-1', sys: 'drive', loss: 0.5, loss0: 0.1, kind: '<img src=x onerror=alert(1)>', found: 'yes', wall: 'ceiling' }]);
  var many = []; for (var i = 0; i < 10000; i++) many.push({ id: 'drive-' + i, sys: 'drive', loss: 0.01, loss0: 0.01 });
  var big = hostile('ten thousand of them', many);
  check('ten thousand: only so many are kept', Faults.list(big).length <= 65, Faults.list(big).length);
  var more = hostile('more damage than the ship has', [{ id: 'drive-1', sys: 'drive', loss: 0.9, loss0: 0.9 }, { id: 'reactor-2', sys: 'reactor', loss: 0.4, loss0: 0.4 }]);
  check('a fault the systems do not bear out is gone', Faults.list(more, 'reactor').length === 0 && near(Faults.missing(more, 'drive'), 0.5));
  check('a bad kind reads as a strike', (function () { var h = ship(); h.sys = { drive: 0.5 }; Faults.unpack(h, [{ id: 'drive-1', sys: 'drive', loss: 0.5, loss0: 0.5, kind: 'zzz' }]); return Faults.list(h)[0].kind === 'strike'; })());
  check('a hidden fault stays hidden', (function () { var h = ship(); h.sys = { drive: 0.5 }; Faults.unpack(h, [{ id: 'drive-1', sys: 'drive', loss: 0.5, loss0: 0.5, kind: 'wear', found: false }]); return Faults.list(h)[0].found === false && Faults.list(h)[0].kind === 'wear'; })());

  console.log('--- through the real save ---');
  var G = H.G, was = { sys: G.ship.sys, faults: G.ship.faults, seq: G.ship.faultSeq };
  var own = Render.shipInterior(G.ship).plan;
  G.ship.sys = {}; G.ship.faults = []; G.ship.faultSeq = 0;
  SS.damage(G.ship, 'drive', 0.3); SS.damage(G.ship, 'weapons', 0.2); Faults.sync(G.ship, own);
  var want = flat(Faults.list(G.ship));
  var snap = JSON.parse(JSON.stringify(Save.snapshot(G)));
  check('the save carries them', Array.isArray(snap.ship.faults) && snap.ship.faults.length === 2, JSON.stringify(snap.ship.faults).slice(0, 120));
  check('and is still version 6', snap.v === 6, snap.v);
  G.ship.faults = []; G.ship.faultSeq = 0; G.ship.sys = {};
  Save.restore(G, snap);
  check('and a restore puts them back', flat(Faults.list(G.ship)) === want, flat(Faults.list(G.ship)) + '   wanted   ' + want);
  delete snap.ship.faults;
  Save.restore(G, snap);
  Faults.sync(G.ship, own);
  check('a save without them loads, and the damage is found aboard', Faults.list(G.ship).length === 2 && Faults.list(G.ship).every(function (f) { return f.room !== null; }));
  rule(G.ship, 'after an older save');

  console.log('--- parked, and come back to ---');
  /* A ship you park damaged is damaged when you come back (fleet.js keeps
   * her `sys`); the holes go with her, and do not follow you into the next. */
  G.ship.sys = {}; G.ship.faults = []; G.ship.faultSeq = 0;
  SS.damage(G.ship, 'shields', 0.3); Faults.sync(G.ship, own);
  var parked = flat(Faults.list(G.ship));
  var rec = JSON.parse(JSON.stringify(global.Fleet.record(G.ship, null, 'Parked')));
  check('her record carries her faults', Array.isArray(rec.faults) && rec.faults.length === 1 && rec.faults[0].sys === 'shields');
  var next = { hullId: G.ship.hullId, sys: {}, faults: [{ id: 'drive-9', sys: 'drive', loss: 0.2, loss0: 0.2, kind: 'strike', found: true, room: null, deck: null, x: 0, z: 0 }], faultSeq: 9 };
  Faults.unpack(next, rec.faults); next.sys = rec.sys;
  check('and stepping aboard her finds them where they were', flat(Faults.list(next)) === parked, flat(Faults.list(next)));
  check('with none of the last ship\'s', Faults.list(next, 'drive').length === 0);
  delete rec.faults;
  Faults.unpack(next, rec.faults); Faults.sync(next, own);
  check('a record from before has her damage found aboard', Faults.list(next).length === 1 && Faults.list(next)[0].sys === 'shields' && Faults.list(next)[0].room !== null);
  G.ship.sys = was.sys; G.ship.faults = was.faults; G.ship.faultSeq = was.seq;
})();

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
