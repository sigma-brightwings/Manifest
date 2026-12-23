/* crowds.test.js — people on a deck give each other room (2026-12-22).
 *
 *     node test/crowds.test.js
 *
 * Astra, playtesting a capital ship: "there's only one very narrow hallway
 * from the flight deck all the way to the back of the ship ... it causes
 * the NPCs to sort of stack up and mill about in an unnatural looking
 * way". Asked whether to redraw the hull or make the crew's pathing
 * smarter: "Both", and "anything that makes the crew pathing smarter, is
 * like we want that"; and "if the capital ship has that problem, then
 * basically every ship will. Because they're all built around the same
 * structure."
 *
 * What it holds:
 *   - on every crewed hull, your own crew and a boarded ship's, for half
 *     an hour: people are hardly ever in each other. Before (measured with
 *     this test on 1.8.3): a Carrier's own crew 22 % of the time, a
 *     Capital's 15 %, a boarded Trader 20 %; after, 0.2 %, 1.3 % and 2.8 %;
 *   - two crewmen meeting head on in a 1.3 m passage pass on the right,
 *     without touching, and both get where they were going;
 *   - somebody standing in a passage stands against its wall, not in the
 *     middle of it;
 *   - nobody is ever outside the ship, and on a station deck nobody walks
 *     through a wall;
 *   - the Capital's and the Carrier's long runs to her decks' band are twin
 *     passageways, each walked one way: out along one, back along the
 *     other;
 *   - the door from the hold onto her decks is a doorway in the wall (it
 *     was solid plating) and no stack of cargo stands in front of it,
 *     loaded or not;
 *   - the same scene at the same moment is still the same scene.
 */
global.window = global.window || global;
['vec3', 'rng', 'kepler', 'economy', 'generate', 'sim'].forEach(function (m) { require('../src/' + m + '.js'); });
var Combat = require('../src/combat.js');
var Crew = require('../src/crew.js');
require('../src/hulls.js');
var Walk = require('../src/walk.js');
var SD = require('../src/shipdeck.js');
require('../src/render.js');
require('../src/npcmodel.js');
var Npc = require('../src/npc.js');
var ND = global.NavalDeck;
var R = global.Render;

var pass = 0, fail = 0;
function check(n, c, d) {
  if (c) { pass++; console.log('  ok   ' + n + (d ? '   ' + d : '')); }
  else { fail++; console.log('  FAIL  ' + n + (d ? '   ' + d : '')); }
}
function rosterFor(id) {
  var need = Crew.crewNeeded(id, true), roster = [], k = 0, extra = Combat.HULLS[id].size === 'XL' ? 2 : 0;
  ['engineer', 'gunner', 'pilot'].forEach(function (role) {
    for (var n = 0; n < Math.max(1, need[role] || 0) + extra; n++) roster.push({ id: 'c' + (k++), name: role + n, role: role, rating: 3 });
  });
  return roster;
}
function aboard(plan, p) {
  if (Walk.roomAt(plan, p.x, p.z)) return true;
  return plan.doors.some(function (d) { return p.x >= d.x0 - 0.01 && p.x <= d.x1 + 0.01 && p.z >= d.z0 - 0.01 && p.z <= d.z1 + 0.01; });
}
/* Run a scene, and add up: pair-seconds people spend in each other (not
 * sat or lying down), person-seconds present, standing spots in passages
 * off the wall, and anybody ever off the deck. */
function run(sc, plan, secs, dt) {
  var t = 0, touch = 0, present = 0, mid = [], off = [];
  for (var s = 0; s < secs / dt; s++) {
    t += dt;
    SD.updateDoors(plan, null, dt, Npc.update(sc, dt, { now: t, t: 20000 + t, playerWalking: false, helmFree: false }));
    var ps = sc.people.filter(function (p) { return !p.away && p.sit < 0.5 && p.lie < 0.5; });
    present += ps.length * dt;
    for (var i = 0; i < ps.length; i++) {
      for (var j = i + 1; j < ps.length; j++) if (Math.hypot(ps[i].x - ps[j].x, ps[i].z - ps[j].z) < 0.45) touch += dt;
    }
    if (s % Math.round(5 / dt)) continue;
    sc.people.forEach(function (p) {
      if (p.away) return;
      if (!aboard(plan, p) && off.length < 4) off.push(p.name + '@' + p.x.toFixed(1) + ',' + p.z.toFixed(1));
      var r = Walk.roomAt(plan, p.x, p.z);
      if (p.act === 'stand' && r && r.kind === 'passage' && r.x1 - r.x0 < 1.6 && Math.abs(p.x - (r.x0 + r.x1) / 2) < 0.2 &&
          mid.length < 4) mid.push(p.name + '@' + p.x.toFixed(2) + ',' + p.z.toFixed(2));
    });
  }
  return { touch: touch, present: present, frac: present ? touch / present : 0, off: off, mid: mid };
}

console.log('--- half an hour aboard every crewed hull ---');
var ids = Object.keys(Combat.HULLS).filter(function (id) { return Combat.HULLS[id].size !== 'S'; });
var worst = [], worstFrac = 0, offShip = [], midPass = [], capFrac = 0;
ids.forEach(function (id) {
  var h = Combat.HULLS[id];
  var ship = { hullId: id, bornId: id + '-1', dryMass: h.dryMass, crew: rosterFor(id) };
  var d = R.shipInterior(ship), plan = d.plan.decks ? d.plan.decks.main : d.plan;
  var own = run(Npc.shipScene(plan, ship, { t: 20000 }), plan, 1800, 0.2);
  var d2 = R.shipInterior({ hullId: id, bornId: id + '-v', dryMass: h.dryMass }), plan2 = d2.plan.decks ? d2.plan.decks.main : d2.plan;
  var navy = id === 'capital' || id === 'carrier' || id === 'cutter';
  var info = { id: 'v-' + id, name: 'Visit ' + id, faction: 'f1', cls: navy ? 'navy' : 'freighter', souls: 8, size: h.size };
  var vis = run(Npc.visitScene(plan2, info, { t: 20000 }), plan2, 1800, 0.2);
  [['own', own], ['boarded', vis]].forEach(function (k) {
    var r = k[1];
    if (process.env.CROWD_ALL) console.log('     ' + id + ' ' + k[0] + ' ' + (100 * r.frac).toFixed(2) + '%');
    if (r.frac > 0.03) worst.push(id + ' ' + k[0] + ' ' + (100 * r.frac).toFixed(1) + '%');
    worstFrac = Math.max(worstFrac, r.frac);
    if (id === 'capital' || id === 'carrier') capFrac = Math.max(capFrac, r.frac);
    offShip = offShip.concat(r.off.map(function (o) { return id + ':' + o; }));
    midPass = midPass.concat(r.mid.map(function (o) { return id + ':' + o; }));
  });
});
check('nobody is in anybody else for more than 3 % of the time, own crew or boarded, on any hull', !worst.length,
      worst.join(', ') || 'worst ' + (100 * worstFrac).toFixed(1) + '% over ' + ids.length + ' hulls');
check('on the Capital and the Carrier, under 2 %', capFrac < 0.02, (100 * capFrac).toFixed(2) + '%');
check('nobody aboard is ever outside the ship', !offShip.length, offShip.slice(0, 4).join('  '));
check('a hand standing in a passage stands against its wall, not in the middle', !midPass.length, midPass.slice(0, 4).join('  '));

console.log('--- passing in a passage ---');
(function () {
  /* The Longhaul's passage: 18 m of it, 1.3 m wide. Two of her crew, sent
   * from either end of it to the other at once. */
  var id = 'longhaul', h = Combat.HULLS[id];
  var crew = [{ id: 'a', name: 'Fore Hand', role: 'engineer', rating: 3 }, { id: 'b', name: 'Aft Hand', role: 'engineer', rating: 3 }];
  var ship = { hullId: id, bornId: id + '-1', dryMass: h.dryMass, crew: crew };
  var d = R.shipInterior(ship), plan = d.plan, ps = plan.rooms.filter(function (r) { return r.kind === 'passage'; })[0];
  var sc = Npc.shipScene(plan, ship, { t: 0 });
  var A = sc.people[0], B = sc.people[1];
  var fore = { x: 0, z: ps.z1 - 0.8 }, aft = { x: 0, z: ps.z0 + 0.8 };
  A.x = fore.x; A.z = fore.z; B.x = aft.x; B.z = aft.z; A.sit = B.sit = A.lie = B.lie = 0;
  Npc.approach(sc, A, aft, 0, 60); Npc.approach(sc, B, fore, 0, 60);
  var now = 0, closest = Infinity, sideA = null, sideB = null;
  for (var s = 0; s < 400; s++) {
    now += 0.05;
    SD.updateDoors(plan, null, 0.05, Npc.update(sc, 0.05, { now: now, t: now }));
    var g = Math.hypot(A.x - B.x, A.z - B.z);
    if (g < closest) { closest = g; sideA = A.x; sideB = B.x; }
  }
  var arrived = Math.hypot(A.x - aft.x, A.z - aft.z) < 0.7 && Math.hypot(B.x - fore.x, B.z - fore.z) < 0.7;
  check('two meeting head on in a 1.3 m passage pass without touching', closest >= 0.45, 'closest ' + closest.toFixed(2) + ' m');
  /* Going aft (-z) the right hand is to port (-x); going forward, starboard. */
  check('each on their own right', sideA < -0.1 && sideB > 0.1, 'aft-going at x ' + (sideA || 0).toFixed(2) + ', forward-going at x ' + (sideB || 0).toFixed(2));
  check('and both get where they were going', arrived, A.x.toFixed(2) + ',' + A.z.toFixed(2) + ' / ' + B.x.toFixed(2) + ',' + B.z.toFixed(2));
})();

console.log('--- a station deck ---');
(function () {
  var plan = Walk.layout('crowd-test-port', { seed: 'kawartha', yard: true, ships: [{ id: 's', size: 'M', name: 'Abby', current: true }] });
  var port = { id: 'crowd-test-port', name: 'Test Port', market: { dev: 0.9 }, livery: 'navy' };
  var real = global.Sim.berthOccupants;
  global.Sim.berthOccupants = function () {
    var o = [];
    for (var i = 0; i < 6; i++) o.push({ name: 'S' + i, route: { id: 'r' + i, faction: 'f1', cls: 'freighter', souls: 4, size: 'M' } });
    return o;
  };
  var sc = Npc.stationScene(plan, port, {}, { t: 5000, seed: 'kawartha', livery: 'navy', corruption: 30 });
  var same = Npc.stationScene(plan, port, {}, { t: 5000, seed: 'kawartha', livery: 'navy', corruption: 30 });
  check('the same deck at the same moment is the same scene',
        JSON.stringify(sc.people.map(function (p) { return [p.name, p.x, p.z, p.yaw]; })) ===
        JSON.stringify(same.people.map(function (p) { return [p.name, p.x, p.z, p.yaw]; })));
  var walls = [], t = 0, ms = 0, n = 0;
  for (var s = 0; s < 30 * 300; s++) {
    t += 1 / 30;
    var t0 = process.hrtime();
    Npc.update(sc, 1 / 30, { now: t, t: 5000 + t, player: { x: 0, z: -6 } });
    var e = process.hrtime(t0); ms += e[0] * 1e3 + e[1] / 1e6; n++;
    if (s % 30) continue;
    sc.people.forEach(function (p) {
      if (!Walk.roomAt(plan, p.x, p.z) && walls.length < 4) walls.push(p.name + '@' + p.x.toFixed(1) + ',' + p.z.toFixed(1));
    });
  }
  check('nobody walks through a wall in five minutes on a busy deck', !walls.length, walls.join('  ') || sc.people.length + ' people');
  /* A frame on the Crawler is 16 ms; the people on a deck are scenery,
   * and stay a small part of it (measured 0.03 ms here). */
  check('a busy deck\'s people cost under half a millisecond a frame', ms / n < 0.5, (1000 * ms / n).toFixed(0) + ' us a tick, ' + sc.people.length + ' people');
  global.Sim.berthOccupants = real;
})();

console.log('--- twin passageways (navaldeck.js passRun) ---');
['capital', 'carrier'].forEach(function (id) {
  var nd = ND.layout(id, {}), byDeck = {};
  nd.rooms.forEach(function (r) { if (r.kind === 'lobby') (byDeck[r.deck] = byDeck[r.deck] || []).push(r); });
  var single = [], badPair = [];
  Object.keys(byDeck).forEach(function (dk) {
    var ls = byDeck[dk], long = ls.filter(function (r) { return Math.max(r.x1 - r.x0, r.z1 - r.z0) >= 8; });
    long.forEach(function (r) { if (!r.twin) single.push(dk + ':' + r.id); });
    var tw = ls.filter(function (r) { return r.twin; });
    if (tw.length && (tw.length !== 2 || tw[0].flow.dir === tw[1].flow.dir)) badPair.push(dk);
    tw.forEach(function (r) {
      var doors = nd.links.filter(function (l) { return l.type === 'door' && (l.a === r.id || l.b === r.id); });
      if (doors.length < 1) badPair.push(dk + ':' + r.id + ' no door');
    });
  });
  check(id + ': every long run to her band is two passageways', !single.length, single.join(', ') || Object.keys(byDeck).length + ' decks');
  check(id + ': in pairs, walked opposite ways, each with its doors', !badPair.length, badPair.join(', '));
});
['capital', 'carrier'].forEach(function (id) {
  var h = Combat.HULLS[id], d = R.shipInterior({ hullId: id, bornId: id + '-1', dryMass: h.dryMass, cargo: {} }), p = d.plan;
  var wrong = [], seen = 0;
  Object.keys(p.decks).forEach(function (dk) {
    var pl = p.decks[dk], tw = pl.rooms.filter(function (r) { return r.twin; });
    if (tw.length !== 2) return;
    seen++;
    /* From the room at one end of the pair to the room at the other, and
     * back: which of the two each way goes through. */
    var ends = {};
    tw.forEach(function (r) {
      pl.doors.forEach(function (dd) { if (dd.a === r.id || dd.b === r.id) ends[dd.a === r.id ? dd.b : dd.a] = true; });
    });
    var er = Object.keys(ends).map(function (rid) { return pl.rooms.filter(function (r) { return r.id === rid; })[0]; }).filter(Boolean);
    if (er.length < 2) { wrong.push(dk + ' ends'); return; }
    var mid = function (r) { return { x: (r.x0 + r.x1) / 2, z: (r.z0 + r.z1) / 2 }; };
    var via = function (path) {
      for (var i = 0; i < path.length; i++) { var r = Walk.roomAt(pl, path[i].x, path[i].z); if (r && r.twin) return r.id; }
      return null;
    };
    var out = via(Npc.route(pl, mid(er[0]), mid(er[1]))), back = via(Npc.route(pl, mid(er[1]), mid(er[0])));
    if (!out || !back || out === back) wrong.push(dk + ' ' + out + '/' + back);
  });
  check(id + ': her crew go out along one passageway and back along the other', seen > 0 && !wrong.length, wrong.join(', ') || seen + ' decks');
});

console.log('--- the way from the hold onto her decks ---');
/* A ray through each doorway from the hold to her decks, from each side,
 * through the room meshes: it must reach the far side. */
function soup(m) {
  var n = 0; m.f.forEach(function (f) { n += f.length - 2; });
  var A = new Float64Array(n * 9), k = 0;
  m.f.forEach(function (f) {
    for (var j = 1; j + 1 < f.length; j++) {
      [f[0], f[j], f[j + 1]].forEach(function (ix, q) { var v = m.v[ix]; A[k * 9 + q * 3] = v[0]; A[k * 9 + q * 3 + 1] = v[1]; A[k * 9 + q * 3 + 2] = v[2]; });
      k++;
    }
  });
  return { A: A, n: n };
}
function cast(S, o, d) {
  var A = S.A, best = Infinity;
  for (var i = 0; i < S.n; i++) {
    var b = i * 9, ax = A[b], ay = A[b + 1], az = A[b + 2];
    var e1x = A[b + 3] - ax, e1y = A[b + 4] - ay, e1z = A[b + 5] - az, e2x = A[b + 6] - ax, e2y = A[b + 7] - ay, e2z = A[b + 8] - az;
    var px = d[1] * e2z - d[2] * e2y, py = d[2] * e2x - d[0] * e2z, pz = d[0] * e2y - d[1] * e2x, det = e1x * px + e1y * py + e1z * pz;
    if (det > -1e-12 && det < 1e-12) continue;
    var inv = 1 / det, sx = o[0] - ax, sy = o[1] - ay, sz = o[2] - az, u = (sx * px + sy * py + sz * pz) * inv;
    if (u < -1e-7 || u > 1 + 1e-7) continue;
    var qx = sy * e1z - sz * e1y, qy = sz * e1x - sx * e1z, qz = sx * e1y - sy * e1x, v = (d[0] * qx + d[1] * qy + d[2] * qz) * inv;
    if (v < -1e-7 || u + v > 1 + 1e-7) continue;
    var t = (e2x * qx + e2y * qy + e2z * qz) * inv;
    if (t > 1e-5 && t < best) best = t;
  }
  return best;
}
['capital', 'carrier'].forEach(function (id) {
  var h = Combat.HULLS[id];
  [['empty', {}], ['loaded', { ore: 4000, water: 2000, metals: 3000 }]].forEach(function (ld) {
    var d = R.shipInterior({ hullId: id, bornId: id + '-1', dryMass: h.dryMass, cargo: ld[1] }), p = d.plan;
    var S = soup(d.meshes.room), cg = p.rooms.filter(function (r) { return r.kind === 'cargo'; })[0];
    var joins = p.doors.filter(function (dd) { return /^nv-join/.test(dd.id); }), shut = [], blocked = [];
    /* AT HER SMALLER SIZE (2026-12-23; Astra: "make the ships smaller too").
     * Two doors where the run from the hold to her decks is long enough to
     * be built twin (navaldeck.js passRun, TWIN_MIN 8 m); at 180 m the
     * Carrier's is under 2 m, one passageway by passRun's own rule. And the
     * Capital's join is off her passage, aft of the airlock, not through a
     * hold (her hold is hosted in the decks, shipdeck.js HOSTED): its way
     * is still cast both ways, but there is no hold for cargo to block. */
    var runOf = function (dd) {
      var lb = p.rooms.filter(function (r) { return r.id === (dd.a === (cg && cg.id) || dd.a === 'passage' ? dd.b : dd.a); })[0];
      return lb ? Math.max(lb.x1 - lb.x0, lb.z1 - lb.z0) : 0;
    };
    var wantJoins = joins.length && runOf(joins[0]) >= 8 ? 2 : 1;
    var viaHold = joins.length && cg && (joins[0].a === cg.id || joins[0].b === cg.id);
    joins.forEach(function (dd) {
      var y = p.deckY[dd.deck] + 1.2, o = [dd.wall[0] - 0.6, y, dd.zc], need = dd.wall[1] - o[0] + 0.3;
      var far = [o[0] + need + 0.3, y, dd.zc];
      if (!(cast(S, o, [1, 0, 0]) > need) || !(cast(S, far, [-1, 0, 0]) > need)) shut.push(dd.id);
      var inX = Math.abs(dd.wall[1] - cg.x0) < 1e-3 ? function (o2) { return cg.x0 + o2; } : function (o2) { return cg.x1 - o2; };
      if (viaHold && ![0.4, 0.8, 1.2].every(function (o2) { return Walk.standable(p.decks.main, inX(o2), dd.zc); })) blocked.push(dd.id);
    });
    if (ld[0] === 'empty') check(id + ': ' + (wantJoins === 2 ? 'two doors' : 'a door') + ' from ' + (viaHold ? 'the hold' : 'her deck') + ' onto her decks',
                                 joins.length === wantJoins, joins.length + ' (run ' + (joins.length ? runOf(joins[0]).toFixed(1) : '-') + ' m)');
    check(id + ' (' + ld[0] + '): each is a doorway through the wall, from both sides', joins.length && !shut.length, shut.join(', '));
    check(id + ' (' + ld[0] + '): and no cargo stands in front of it', joins.length && !blocked.length, blocked.join(', '));
  });
});

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
