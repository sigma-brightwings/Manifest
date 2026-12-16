/* entrances.test.js — the lift's shaft, and the tram's and the escape
 * trunks' ways in marked (2026-12-12).
 *
 *     node test/entrances.test.js
 *
 * From Astra's playtest:
 *   - riding the deck lift she could see out into open space: nothing was
 *     drawn round the car's travel (shipdeck.js THE LIFT SHAFT);
 *   - the engineering tram "needs better signage, little gates that open,
 *     and flashing lights so the player can tell they are about to
 *     transition from one space to another", and the trunks' ends the same
 *     (shipdeck.js WAYS INTO ANOTHER SPACE).
 *
 * What it holds:
 *   - on every hull with the lift, the shaft encloses the car's whole
 *     travel, and between every pair of stops its fore and aft walls are
 *     solid across the car's doorway - no hole there to see space through;
 *     its holes are only at landing doors;
 *   - every tram platform and every escape trunk end has a sign, a gate or
 *     hatch, and a lamp pair, in the meshes;
 *   - a gate's door entry opens to a walker at it (updateDoors) when the
 *     tram is at its platform, and stays shut when the tram is away;
 *   - the lamps: steady, alternating while the gate is open, red with the
 *     tram out at low hull (navaldeck's battery rule).
 */
global.window = global.window || global;
['vec3', 'rng', 'kepler', 'economy', 'generate', 'sim'].forEach(function (m) { require('../src/' + m + '.js'); });
var Combat = require('../src/combat.js');
require('../src/crew.js');
require('../src/hulls.js');
require('../src/walk.js');
var SD = require('../src/shipdeck.js');
require('../src/airlock.js');
require('../src/render.js');
var R = global.Render;

var pass = 0, fail = 0;
function check(n, c, d) {
  if (c) { pass++; console.log('  ok   ' + n + (d ? '   ' + d : '')); }
  else { fail++; console.log('  FAIL  ' + n + (d ? '   ' + d : '')); }
}
function ship(id) {
  var h = Combat.HULLS[id];
  return { hullId: id, bornId: id + '-1', dryMass: h.dryMass, cargo: {} };
}
/* Is (u, y) on the plane z = z covered by a triangle of `m` lying in it? */
function covered(m, z, x, y) {
  for (var i = 0; i < m.f.length; i++) {
    var a = m.v[m.f[i][0]], b = m.v[m.f[i][1]], c = m.v[m.f[i][2]];
    if (Math.abs(a[2] - z) > 1e-4 || Math.abs(b[2] - z) > 1e-4 || Math.abs(c[2] - z) > 1e-4) continue;
    var d1 = (x - b[0]) * (a[1] - b[1]) - (a[0] - b[0]) * (y - b[1]);
    var d2 = (x - c[0]) * (b[1] - c[1]) - (b[0] - c[0]) * (y - c[1]);
    var d3 = (x - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (y - a[1]);
    var neg = d1 < 0 || d2 < 0 || d3 < 0, pos = d1 > 0 || d2 > 0 || d3 > 0;
    if (!(neg && pos)) return true;
  }
  return false;
}

var all = {};
Object.keys(Combat.HULLS).forEach(function (id) {
  var d = R.shipInterior(ship(id));
  if (d && d.plan) all[id] = d;
});

console.log('--- the lift shaft ---');
var liftHulls = 0, shaftBad = [];
Object.keys(all).forEach(function (id) {
  var p = all[id].plan, room = all[id].meshes.room;
  if (!(p.decks && p.carZ)) return;
  liftHulls++;
  var S = SD.liftShaft(p);
  if (!S) { shaftBad.push(id + ' no shaft'); return; }
  var ys = p.deckOrder.map(function (dk) { return p.deckY[dk]; }).sort(function (a, b) { return a - b; });
  var lo = ys[0], hi = ys[ys.length - 1];
  if (!(S.y0 <= lo && S.y1 >= hi + SD.CAR_H)) shaftBad.push(id + ' spans ' + S.y0.toFixed(1) + '..' + S.y1.toFixed(1) + ' for travel ' + lo.toFixed(1) + '..' + (hi + SD.CAR_H).toFixed(1));
  if (!(S.x0 < -SD.CAR_HW && S.x1 > SD.CAR_HW && S.z0 < p.carZ[0] && S.z1 > p.carZ[1])) shaftBad.push(id + ' does not stand round the car');
  /* Solid across the doorway (x 0, and near its jambs) at every height
   * between stops, on both faces, except a landing's own door. */
  [S.z0, S.z1].forEach(function (z, fi) {
    for (var y = lo + 0.1; y < hi + SD.CAR_H - 0.1; y += 0.25) {
      var atDoor = S.holes[fi ? 'z1' : 'z0'].some(function (h) { return y > h.v0 - 1e-6 && y < h.v1 + 1e-6; });
      if (atDoor) continue;
      [0, -0.4, 0.4].forEach(function (x) {
        if (!covered(room, z, x, y)) shaftBad.push(id + ' open at z ' + z.toFixed(2) + ' y ' + y.toFixed(2) + ' x ' + x);
      });
    }
  });
  /* A hole at every landing door, and it is where the door is. */
  p.doors.filter(function (dd) { return dd.lift; }).forEach(function (dd) {
    var hs = S.holes.z0.concat(S.holes.z1).filter(function (h) { return h.deck === dd.deck; });
    if (!hs.length) shaftBad.push(id + ' no hole for ' + dd.id);
  });
});
check('every lift hull has a shaft round the car\'s whole travel, solid between stops, open at its landings',
      liftHulls > 0 && !shaftBad.length, liftHulls + ' hulls' + (shaftBad.length ? ': ' + shaftBad.slice(0, 6).join('; ') : ''));

console.log('--- signs, gates and lamps at the tram and the trunks ---');
var cueBad = [], nTram = 0, nTrunk = 0, nCue = 0;
Object.keys(all).forEach(function (id) {
  var p = all[id].plan, cm = all[id].meshes.cues || [];
  var byCue = {};
  cm.forEach(function (e) { byCue[e.cue] = e; });
  /* What there should be: one per platform, two per trunk. */
  if (p.tram) {
    ['a', 'b'].forEach(function (end) {
      nTram++;
      var cue = (p.cues || []).filter(function (c) { return c.kind === 'tram' && c.end === end; })[0];
      if (!cue) { cueBad.push(id + ' tram ' + end + ' no cue'); return; }
      if (!/TRAM/.test(cue.sign)) cueBad.push(id + ' tram ' + end + ' sign "' + cue.sign + '"');
    });
  }
  p.items.filter(function (it) { return it.kind === 'climb' && it.via === 'trunk' && it.up; }).forEach(function (it) {
    ['lo', 'hi'].forEach(function (end) {
      nTrunk++;
      var cue = (p.cues || []).filter(function (c) { return c.kind === 'trunk' && c.link === it.link && c.end === end && c.deck === (end === 'lo' ? it.deck : it.to); })[0];
      if (!cue) { cueBad.push(id + ' trunk ' + it.link + ' ' + end + ' no cue'); return; }
      if (cue.sign !== 'ESCAPE TRUNK  ' + (end === 'lo' ? '▲' : '▼')) cueBad.push(id + ' trunk sign "' + cue.sign + '"');
    });
  });
  (p.cues || []).forEach(function (cue) {
    nCue++;
    var e = byCue[cue.id], g = (p.gates || []).filter(function (q) { return q.id === cue.gate; })[0];
    if (!g || !g.slide) cueBad.push(id + ' ' + cue.id + ' no gate');
    if (!e) { cueBad.push(id + ' ' + cue.id + ' not drawn'); return; }
    /* Two leaves parting, or (a trunk's hatch in a tight corner) one cover
     * drawn off whole; either way opened all the way - the mouth clear. */
    var Lh = cue.kind === 'tram' ? SD.GATE_HW - 0.02 : SD.TRUNK_HW + 0.04;
    var full = e.leaves.length === 2 ? e.travel >= Lh - 1e-6 : e.leaves.length === 1 && cue.kind === 'trunk' && e.travel >= 2 * Lh - 1e-6;
    if (!full) cueBad.push(id + ' ' + cue.id + ' leaves ' + e.leaves.length + ' travel ' + e.travel.toFixed(2) + ' (not all the way open)');
    ['on', 'a', 'b', 'red'].forEach(function (k) { if (!e.lamps[k] || !e.lamps[k].f.length) cueBad.push(id + ' ' + cue.id + ' no ' + k + ' lamps'); });
    /* A lamp pair: two lit boxes when steady, one when alternating. */
    var lit = function (mm) { return mm.c.filter(function (c) { return c === '!#ffb02e'; }).length; };
    if (!(lit(e.lamps.on) === 2 * lit(e.lamps.a) && lit(e.lamps.a) === lit(e.lamps.b) && lit(e.lamps.a) > 0)) cueBad.push(id + ' ' + cue.id + ' not a pair');
    /* The sign is in the deck's mesh: lit sign colour near the cue. */
    var room = all[id].meshes.room, fy = p.deckY ? p.deckY[cue.deck] : p.floorY;
    var signed = room.f.some(function (f, i) {
      if (room.c[i] !== '!#ffd36b') return false;
      var v = room.v[f[0]];
      return Math.abs(v[0] - cue.x) < 1.6 && Math.abs(v[2] - cue.z) < 1.2 && v[1] > fy && v[1] < fy + 3.2;
    });
    if (!signed) cueBad.push(id + ' ' + cue.id + ' no sign');
    /* A hatch's leaves stay in their room as they open. */
    if (cue.kind === 'trunk') {
      var rm = p.rooms.filter(function (q) { return q.deck === cue.deck && cue.x >= q.x0 && cue.x <= q.x1 && cue.z >= q.z0 && cue.z <= q.z1; })[0];
      if (rm) e.leaves.forEach(function (lm, i) {
        lm.v.forEach(function (v) {
          var x = v[0] + e.dirs[i][0] * e.travel, z = v[2] + e.dirs[i][2] * e.travel;
          if (x < rm.x0 - 0.02 || x > rm.x1 + 0.02 || z < rm.z0 - 0.02 || z > rm.z1 + 0.02) cueBad.push(id + ' ' + cue.id + ' hatch leaf leaves its room');
        });
      });
    }
  });
});
var uniq = cueBad.filter(function (v, i, a) { return a.indexOf(v) === i; });
check('every tram platform and trunk end has a sign, a gate or hatch, and a lamp pair',
      nTram > 0 && nTrunk > 0 && !uniq.length, nTram + ' platforms, ' + nTrunk + ' trunk ends, ' + nCue + ' cues' + (uniq.length ? ': ' + uniq.slice(0, 6).join('; ') : ''));

console.log('--- the gates open to the walker ---');
var gateBad = [], gates = 0;
Object.keys(all).forEach(function (id) {
  var p = all[id].plan;
  if (!p.tram || !p.decks) return;
  var dp = p.decks[p.tram.deck || 'junction'];
  ['a', 'b'].forEach(function (end) {
    var g = dp.gates.filter(function (q) { return q.gate === 'tram' && q.end === end; })[0];
    if (!g) { gateBad.push(id + ' ' + end + ' not on its deck'); return; }
    gates++;
    var walker = { x: g.xc, z: g.at + (end === 'a' ? 0.6 : -0.6) };
    /* The tram at this platform: it opens. */
    p.live = { tramZ: end === 'a' ? p.tram.a : p.tram.b };
    g.open = 0;
    for (var k = 0; k < 20; k++) SD.updateDoors(dp, walker, 0.1, {});
    if (!(g.open === 1 && !g.shut)) gateBad.push(id + ' ' + end + ' stays shut with the tram in (' + g.open + ')');
    /* Away from it: shut, and drawn shut. */
    p.live = { tramZ: end === 'a' ? p.tram.b : p.tram.a };
    for (k = 0; k < 20; k++) SD.updateDoors(dp, walker, 0.1, {});
    if (!(g.open === 0 && g.shut)) gateBad.push(id + ' ' + end + ' opens with the tram away');
    /* Nobody at it: shut. */
    p.live = { tramZ: end === 'a' ? p.tram.a : p.tram.b };
    for (k = 0; k < 20; k++) SD.updateDoors(dp, { x: g.xc + 20, z: g.at + 20 }, 0.1, {});
    if (g.open !== 0) gateBad.push(id + ' ' + end + ' open with nobody at it');
  });
  p.live = undefined;
  /* A trunk's hatch: opens from either end, on either deck's view. */
  (p.gates || []).filter(function (g) { return g.gate === 'trunk'; }).forEach(function (g) {
    Object.keys(g.ends).forEach(function (dk) {
      var view = p.decks[dk];
      if (!view || view.gates.indexOf(g) < 0) { gateBad.push(id + ' ' + g.id + ' not on deck ' + dk); return; }
      g.open = 0;
      for (var k2 = 0; k2 < 20; k2++) SD.updateDoors(view, { x: g.ends[dk][0], z: g.ends[dk][1] + 0.3 }, 0.1, {});
      if (g.open !== 1) gateBad.push(id + ' ' + g.id + ' shut to a walker on ' + dk);
    });
    g.open = 0;
  });
});
check('a tram gate opens to a walker at it with the tram in, stays shut with it away; a trunk hatch opens from both ends',
      gates > 0 && !gateBad.length, gates + ' gates' + (gateBad.length ? ': ' + gateBad.slice(0, 6).join('; ') : ''));

console.log('--- the lamps ---');
var lampBad = [], navalTram = null;
Object.keys(all).forEach(function (id) { if (!navalTram && all[id].plan.tram && all[id].plan.tram.battery) navalTram = id; });
if (navalTram) {
  var d = all[navalTram], p = d.plan, cm = d.meshes.cues;
  var e = cm.filter(function (q) { return q.cue === 'tram-a'; })[0];
  var g = p.gates.filter(function (q) { return q.id === 'gate-tram-a'; })[0];
  p.live = { tramZ: p.tram.a }; g.open = 0;
  var lampOf = function (hull, t) {
    var parts = SD.cueParts(p, [e], hull, t);
    var m = parts[parts.length - 1].mesh;
    return m === e.lamps.on ? 'on' : m === e.lamps.a ? 'a' : m === e.lamps.b ? 'b' : m === e.lamps.red ? 'red' : '?';
  };
  if (lampOf(1, 0) !== 'on' || lampOf(1, 0.5) !== 'on') lampBad.push('not steady at rest');
  g.open = 1;
  var seen = {};
  for (var t = 0; t < 2; t += 0.1) seen[lampOf(1, t)] = true;
  if (!(seen.a && seen.b && !seen.on)) lampBad.push('not alternating at the gate: ' + Object.keys(seen));
  g.open = 0;
  p.live = { tramZ: (p.tram.a + p.tram.b) / 2 };
  seen = {};
  for (t = 0; t < 2; t += 0.1) seen[lampOf(1, t)] = true;
  if (!(seen.a && seen.b)) lampBad.push('not alternating while the tram runs');
  p.live = { tramZ: p.tram.a };
  var st = SD.tramState(p, 0.3);
  if (lampOf(0.3, 0) !== 'red' || st.ok || !st.why) lampBad.push('not red with the hull at 30 %: ' + JSON.stringify(st));
  if (lampOf(0.5, 0) === 'red') lampBad.push('red at 50 %');
  /* Out, the gate does not open however near you are. */
  g.open = 1;
  var lv = SD.cueParts(p, [e], 0.3, 0)[0];
  if (lv.off[0] !== 0) lampBad.push('gate drawn open with the tram out');
  g.open = 0; p.live = undefined;
}
check('lamps: steady at rest, alternating at the gate or with the tram running, red with it out at low hull',
      !!navalTram && !lampBad.length, (navalTram || 'no naval tram') + (lampBad.length ? ': ' + lampBad.join('; ') : ''));

/* THE TRAM'S RULES, ENFORCED (2026-12-16). shipdeck.js tramState carried
 * "NOT ENFORCED: main.js startRide does not ask this yet": the lamps went
 * red at low hull and the tram ran anyway, at full speed on battery, and a
 * ride began at your platform even with the tram at the other one. main.js
 * now rides what SD.tramPlan says. */
console.log('--- the tram: out, on battery, and fetched to you ---');
if (navalTram) {
  var tp0 = all[navalTram].plan, T = tp0.tram, len = Math.abs(T.b - T.a);
  tp0.live = { tramZ: T.a };
  var plan1 = SD.tramPlan(tp0, 'b', 1);
  check('at sea, from her platform: no fetch, a full-speed ride to the far end', plan1.ok && !plan1.fetch && plan1.ride.z0 === T.a && plan1.ride.z1 === T.b &&
        Math.abs(plan1.ride.dur - (len / SD.TRAM_SPEED + 2)) < 1e-9, plan1.ride && plan1.ride.dur.toFixed(2) + ' s');
  var plan2 = SD.tramPlan(tp0, 'a', 1);
  check('from the other platform she is fetched first, then rides', plan2.ok && plan2.fetch && plan2.fetch.z0 === T.a && plan2.fetch.z1 === T.b &&
        plan2.ride.z0 === T.b && plan2.ride.z1 === T.a);
  var plan3 = SD.tramPlan(tp0, 'b', 0.6);
  check('under 75 % hull (GQ by herself) she runs on battery, at half speed', plan3.ok && plan3.battery &&
        Math.abs(plan3.ride.dur - (len / (SD.TRAM_SPEED * T.battery.speed) + 2)) < 1e-9, plan3.ride && plan3.ride.dur.toFixed(2) + ' s');
  var plan4 = SD.tramPlan(tp0, 'b', 0.3);
  check('under 40 % she is out, and says why', !plan4.ok && /hull is under 40/.test(plan4.why || ''), plan4.why);
  tp0.live = undefined;
} else check('a naval tram to test', false);
var plainTram = Object.keys(all).filter(function (id) { return all[id].plan.tram && !all[id].plan.tram.battery; })[0];
if (plainTram) {
  var pt = all[plainTram].plan;
  pt.live = { tramZ: pt.tram.a };
  check('a tram with no battery never goes out, whatever the hull', SD.tramPlan(pt, 'b', 0.1).ok, plainTram);
  pt.live = undefined;
}

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
