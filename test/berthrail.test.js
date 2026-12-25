/* berthrail.test.js - something carries her through a station, and it is
 * drawn (2026-12-24).
 *
 *     node test/berthrail.test.js
 *
 * The rail was never modelled: between the lifts she crossed the halls 5
 * to 400 m over the floor on nothing. berthrail.js builds the track, the
 * guides and the carriage from the ride itself, so what this holds is that
 * the two agree, at every berth of a medium station of each design:
 *
 *   - the ride has a way, and wherever a lift is not carrying her there is
 *     track or a guide under or beside her and the carriage is at her feet;
 *   - nothing built stands in the room she takes up on her way (the first
 *     cut of it did: a climb's guides ran down across the track she left
 *     by, on five designs of seven);
 *   - nothing is built where a door leaf stands or slides, or anywhere the
 *     pilot flies: Astra's design is that the player flies the way in and out
 *     and lands on a green outline, with no rail across any of it;
 *   - every face of it is a triangle with a colour (wholemesh.test.js has
 *     why), and it stays inside a budget;
 *   - the same ride builds the same track;
 *   - on a lift the carriage stands on the car, on jacks where it is low.
 *
 * berthrailplay.test.js rides it in the whole game. What it LOOKS like is a
 * playtest. */
global.window = global;
require('../src/ports.js');
var DESIGNS = ['ring-m', 'spine-m', 'yard-m', 'cradle-m', 'refinery-m', 'skimmer-m', 'cylinder-m'];
['vec3', 'rng', 'kepler', 'economy', 'generate', 'sim', 'hulls', 'hullfit', 'berthrail'].forEach(function (m) { require('../src/' + m + '.js'); });
require('../src/render.js');
var V = global.V, Sim = global.Sim, Gen = global.Gen, Render = global.Render, BR = global.BerthRail;

var pass = 0, fail = 0;
function check(n, c, d) {
  if (c) { pass++; console.log('  ok   ' + n + (d ? '   ' + d : '')); }
  else { fail++; console.log('  FAIL  ' + n + (d ? '   ' + d : '')); }
}

/* ---- 1. the kit, against the ride ---------------------------------------- */
var TRI_MOST = 24000, CELL = 8;
/* Every edge of a mesh, a point each 1.5 m, binned. */
function points(m, R) {
  var grid = {};
  m.f.forEach(function (f) {
    for (var e = 0; e < 3; e++) {
      var a = m.v[f[e]], b = m.v[f[(e + 1) % 3]], l = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) * R, n = Math.max(1, Math.ceil(l / 1.5));
      for (var i = 0; i < n; i++) {
        var p = [0, 1, 2].map(function (x) { return (a[x] + (b[x] - a[x]) * i / n) * R; });
        var k = p.map(function (x) { return Math.round(x / CELL); }).join();
        (grid[k] = grid[k] || []).push(p);
      }
    }
  });
  return grid;
}
/* Is any of it inside her where she is at `s`? */
function inHer(grid, s, hl, hw, ht, from) {
  var r = Math.ceil(Math.hypot(hl, hw) / CELL) + 1, c = s.p.map(function (x) { return Math.round(x / CELL); }), f = s.f;
  for (var x = -r; x <= r; x++) for (var y = -r; y <= r; y++) for (var z = -1; z <= Math.ceil(ht / CELL) + 1; z++) {
    var g = grid[(c[0] + x) + ',' + (c[1] + y) + ',' + (c[2] + z)];
    if (g) for (var i = 0; i < g.length; i++) {
      var d = [g[i][0] - s.p[0], g[i][1] - s.p[1], g[i][2] - s.p[2]];
      if (d[2] > (from === undefined ? 0.8 : from) && d[2] < ht && Math.abs(d[0] * f[0] + d[1] * f[1]) < hl && Math.abs(d[0] * f[1] - d[1] * f[0]) < hw) return true;
    }
  }
  return false;
}

console.log('--- a track, guides and a carriage ---');
var sys0 = Gen.generateSystem('cut-sweep');
var stn = sys0.ports.filter(function (p) { return !p.surface && p.docking; })[0], role0 = Render.portRole(stn);
DESIGNS.forEach(function (id) {
  Render.assignPort(role0, id);
  stn.id = 'berthrail-' + id;
  var nb = global.PortLib[id].anchors.berths.length, Rm = stn.radius * 1000, sweeps = Render.doorSweeps(id, Rm);
  var noWay = [], inBay = [], want = 0, bare = 0, off = 0, run = 0, inWay = [], inDoor = 0, notTri = 0, most = 0, same = true;
  for (var b = 0; b < nb; b++) {
    var ship = { hullId: b % 2 ? 'tanker' : 'talon' };
    var way = Sim.rideWay(ship, stn, sys0, 0, b), kit = way && Render.berthRail(id, stn.radius, ship, way);
    /* Only a berth she is taken on to from the heavy bay has any: one with
     * doors of its own is flown, or reeled, straight in. */
    var routed = !!Gen.berthRoute(stn, b);
    if (routed) want++;
    if (routed !== !!(kit && kit.track)) noWay.push(b);
    if (!kit || !kit.track) continue;
    if (b === 0) {
      var again = Render.berthRail(id, stn.radius, ship, Sim.rideWay(ship, stn, sys0, 0, b));
      same = JSON.stringify(again.track) === JSON.stringify(kit.track);
    }
    [kit.track, kit.deck, kit.bogie].forEach(function (m) {
      if (m.c.length !== m.f.length) notTri++;
      m.f.forEach(function (f, i) { if (f.length !== 3 || !m.c[i] || f.some(function (q) { return !m.v[q] || !isFinite(m.v[q][0] + m.v[q][1] + m.v[q][2]); })) notTri++; });
    });
    most = Math.max(most, kit.track.f.length);
    var gone = 0;
    for (var i = 1; i < way.length; i++) {
      var p = way[i - 1], q = way[i];
      if (p.out || q.out) continue;
      var l = Math.hypot(q.p[0] - p.p[0], q.p[1] - p.p[1], q.p[2] - p.p[2]);
      gone += l;
      if (p.car || q.car || gone - l < kit.bay) continue;
      var mid = [0, 1, 2].map(function (x) { return (p.p[x] + q.p[x]) / 2; });
      var c = BR.at(kit, mid, false);
      run += l;
      if (!c.onTrack) bare += l;
      off = Math.max(off, Math.hypot(c.p[0] - mid[0], c.p[1] - mid[1], c.p[2] - mid[2]) > 0.01 && l > 0.5 ? l : 0);
    }
    var L = Render.hullLength(ship) * 1000, sp = Render.hullPreviewMesh(ship.hullId, ship).span, grid = points(kit.track, Rm);
    /* And none of it in what is hers to fly, with room about her and under
     * her: the doors, the bay, the green outline. */
    way.forEach(function (s, k) {
      if (s.out && inHer(grid, s, sp[2] * L / 2 + 8, sp[0] * L / 2 + 8, sp[1] * L + 8, -4)) inBay.push(b + ':' + k);
    });
    way.forEach(function (s, k) { if (!s.out && inHer(grid, s, sp[2] * L / 2 * 0.97, sp[0] * L / 2 * 0.97, sp[1] * L * 0.9)) inWay.push(b + ':' + k); });
    kit.track.v.forEach(function (v) {
      if (sweeps.some(function (g) { for (var x = 0; x < 3; x++) if (v[x] * Rm < g.min[x] || v[x] * Rm > g.max[x]) return false; return true; })) inDoor++;
    });
  }
  check(id + ': every berth past the heavy bay has one, and no other', want > 0 && !noWay.length, want + ' of ' + nb + ' berths' + (noWay.length ? ', wrong at ' + noWay.join() : ''));
  check(id + ': none of it is in what the pilot flies', !inBay.length, inBay.slice(0, 6).join(' '));
  check(id + ': and it runs the whole way she is not on a lift', run > 0 && bare / run < 0.01, Math.round(run) + ' m of it, ' + bare.toFixed(1) + ' m bare');
  check(id + ': with the carriage at her feet', off === 0, off ? 'but for ' + off.toFixed(1) + ' m' : '');
  check(id + ': nothing built is in her way', !inWay.length, inWay.slice(0, 6).join(' '));
  check(id + ': or a door\'s', !inDoor, inDoor ? inDoor + ' corners in a leaf\'s sweep' : '');
  check(id + ': all of it can be drawn, in budget', !notTri && most < TRI_MOST, most + ' triangles at most' + (notTri ? ', ' + notTri + ' bad faces' : ''));
  check(id + ': and is the same built twice', same);
});

/* ---- 2. on a lift, it stands on the car ------------------------------------
 * Half way along the longest run of the way a lift has her, with the station
 * drawn through a stand-in GPU: what is under the carriage must reach the
 * car. A yard's car rides 6.4 m under her feet, a ring's 2.3, a cradle's is
 * level with them. */
console.log('--- on a lift ---');
[['yard-m', 6.36], ['ring-m', 2.3], ['cradle-m', 0]].forEach(function (w) {
  var id = w[0], had = global.GLWorld, drawn = [], cam = { eye: V.zero() }, sun = { x: 1, y: 0, z: 0 };
  Render.assignPort(role0, id);
  stn.id = 'berthrail-lift-' + id;
  var ship = { hullId: 'talon' }, r = stn.radius, b = Sim.portBasis(stn, sys0, 0), way = Sim.rideWay(ship, stn, sys0, 0, 0), kit = Render.berthRail(id, r, ship, way);
  var runs = [], cur = null;
  way.forEach(function (s) { if (!s.car) cur = null; else { if (!cur) runs.push(cur = []); cur.push(s); } });
  runs.sort(function (x, y) { return y[y.length - 1].el - y[0].el - (x[x.length - 1].el - x[0].el); });
  if (!runs.length) return check(id + ': its first berth is reached by a lift', false);
  var el = (runs[0][0].el + runs[0][runs[0].length - 1].el) / 2, p = Sim.shipArrivalPose(ship, stn, sys0, 0, 0, el);
  var at = { pos: V.zero(), right: { x: 1, y: 0, z: 0 }, up: { x: 0, y: 1, z: 0 }, fwd: { x: 0, y: 0, z: 1 } };
  var d = V.sub(p.pos, b.entrance.pos), pos = { x: V.dot(d, b.east), y: V.dot(d, b.north), z: V.dot(d, b.up) };
  var drop = Sim.standLiftKm(ship, stn) + Gen.bayGeometry(stn).standoff * r, feet = [pos.x * 1000, pos.y * 1000, (pos.z - drop) * 1000];
  global.GLWorld = { available: true, queueMesh: function (c, f, m) { drawn.push(m); return true; } };
  try {
    Render.setMoverRiders([{ pos: pos, keelKm: drop }]);
    Render.setMoverStates(p.mover ? (p.movers || [p.mover]) : []);
    Render.drawStationModel(null, cam, at, r, sun, id, null, { open: 1 - p.gates.apron, inner: 1 - p.gates.inner, berth: typeof p.entry === 'number' ? p.entry : 0, car: p.car || null }, null);
    drawn = [];
    Render.drawBerthRail(null, cam, at, r, sun, kit, feet, [1, 0, 0], false, null, true);
  } finally { global.GLWorld = had; Render.setMoverRiders([]); Render.setMoverStates([]); }
  var low = 0;
  drawn.filter(function (m) { return m !== kit.track; }).forEach(function (m) { m.v.forEach(function (v) { low = Math.min(low, v[2] * r * 1000); }); });
  check(id + ': the carriage reaches down to the car', kit.car !== null && Math.abs(kit.car + w[1]) < 0.4 && Math.abs(low + Math.max(w[1], 0.48)) < 0.6,
        'car ' + (kit.car === null ? 'not found' : (-kit.car).toFixed(2) + ' m under her feet') + ', the carriage down to ' + (-low).toFixed(2));
});

/* No floor in reach of its legs (a cylinder's bay, most skimmers'): an arm
 * out from the kerb of the bay's stand, all of it under her feet, since that
 * is where ships come by. */
var fake = { hl: 9, hw: 3, radius: 1000 }, reach = global.BerthRail.arm(fake, [30, 40, 0]).v.map(function (v) { return [v[0] * -0.6 + v[1] * -0.8, v[2]]; });
check('the arm goes from the stand to under the carriage, and stays under her feet',
      Math.abs(Math.max.apply(null, reach.map(function (v) { return v[0]; })) * 1000 - 50) < 0.5 &&
      Math.max.apply(null, reach.map(function (v) { return v[1]; })) < 0,
      (Math.max.apply(null, reach.map(function (v) { return v[0]; })) * 1000).toFixed(1) + ' m of 50');

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
