/* spinebays.test.js - the spine stations' lower bays, right way up (2027-01-01).
 *
 *     node test/spinebays.test.js
 *
 * Astra found the ships' corridor at a spine meeting its bay off the bay's
 * floor. The art had the lower rooms upside down, landing square on the
 * roof, and Render.libPort turns them over about their own doors (turnBays).
 * Held here, of every spine in the library: that the floor either side of
 * each door is one floor and the one she stands on, that the room round it is
 * whole, and that nothing of the station is standing in it.
 */
'use strict';
['vec3', 'rng', 'slipspace', 'kepler', 'mining', 'economy', 'generate', 'galaxy', 'sim', 'combat', 'hulls', 'ports', 'render']
  .forEach(function (m) { require('../src/' + m + '.js'); });
var R = global.Render, Lib = global.PortLib, pass = 0, fail = 0;
function ok(name, good, info) {
  if (good) { pass++; console.log('  ok    ' + name); } else { fail++; console.log('  FAIL  ' + name + (info ? '  ' + info : '')); }
}
var STEP = 0.0015;      // radii: the sill plates are 0.0007 to 0.0013 proud, at every bay
var steps = [], holes = [], off = [], lifts = [], halls = [], thin = [], full = [], turned = 0, doors = 0;
Object.keys(Lib).filter(function (id) { return /^spine-/.test(id); }).forEach(function (id) {
  var lib = R.libPort(id);
  turned += lib.turnedBays;
  lib.anchors.berths.slice().sort(function (a, b) {
    return a.mid[0] - b.mid[0] || a.mid[1] - b.mid[1] || a.mid[2] - b.mid[2];
  }).forEach(function (b, i) {
    if (b.kind !== 'curtain') return;
    doors++;
    var u = [-b.normal[0], -b.normal[1]], w = [-u[1], u[0]], z = b.mid[2], tag = id + ' ' + i;
    var at = function (a, c, h) { return [b.mid[0] + u[0] * a + w[0] * c, b.mid[1] + u[1] * a + w[1] * c, h === undefined ? z : h]; };
    var cast = function (p, d, len) {
      var h = R.portSegmentHit(id, p, [p[0] + d[0] * len, p[1] + d[1] * len, p[2] + d[2] * len]);
      return h ? h.t * len : null;
    };
    var fl = function (a, c) { var t = cast(at(a, c), [0, 0, -1], 1); return t === null ? null : z - t; };
    var corr = fl(-0.008, 0);
    [0.004, 0.012, 0.03, 0.06, 0.1].forEach(function (a) {
      var f = fl(a, 0);
      if (corr === null || f === null || Math.abs(f - corr) > STEP) steps.push(tag + ' at ' + a + ': ' + f + ' to ' + corr);
    });
    /* A whole room: wall, wall, far wall and roof, whichever way she looks. */
    for (var k = 0; k < 12; k++) {
      var g = k * Math.PI / 6, d = [u[0] * Math.cos(g) + w[0] * Math.sin(g), u[1] * Math.cos(g) + w[1] * Math.sin(g), 0];
      if (cast(at(0.06, 0, b.max[2] + 0.02), d, 1) === null) holes.push(tag + ' ' + k * 30);
    }
    var tall = cast(at(0.06, 0), [0, 0, 1], 1);
    if (tall === null) holes.push(tag + ' roof'); else if (tall < 0.08) halls.push(tag);
    /* And nothing of the station stands in it: open to one height all over. */
    [0.03, 0.08, 0.13].forEach(function (a) {
      [-0.08, -0.04, 0, 0.04, 0.08].forEach(function (c) {
        var t = cast(at(a, c), [0, 0, 1], 1);
        if (tall !== null && (t === null || Math.abs(t - tall) > 0.02)) full.push(tag + ' at ' + a + ', ' + c);
      });
    });
    /* The wall its door is in has come whole: a front and a back to it. */
    var dz = b.max[2] - b.min[2], dw = Math.abs((b.max[1] - b.min[1]) * u[0]) + Math.abs((b.max[0] - b.min[0]) * u[1]);
    [[dw * 0.9, z], [-dw * 0.9, z], [0, b.max[2] + dz * 0.5], [dw * 1.2, b.max[2] + dz], [-dw * 1.2, b.max[2] + dz]].forEach(function (q) {
      var f1 = cast(at(0.05, q[0], q[1]), [-u[0], -u[1], 0], 0.07), b1 = f1 === null ? null : cast(at(0.05 - f1 - 0.0125, q[0], q[1]), [u[0], u[1], 0], 0.0125);
      if (f1 === null || b1 === null || 0.0125 - b1 < 0.0015) thin.push(tag + ' ' + q.map(function (x) { return x.toFixed(3); }) + ' ' + f1 + ' ' + b1);
    });
    var deck = R.berthDeck(id, i);
    if (Math.abs(deck - corr) > STEP) off.push(tag + ' ' + deck);
    if (R.berthHoist(id, i)) lifts.push(tag);
  });
});
ok('there are upside-down bays to turn (' + turned + ' of ' + doors + ')', turned === 24 && doors > turned);
ok('the corridor and the bay are one floor at every door', !steps.length, steps.slice(0, 6).join(', '));
ok('and she stands on it', !off.length, off.join(', '));
ok('every room is whole', !holes.length, holes.slice(0, 8).join(', '));
ok('and the wall its door is in has a front and a back', !thin.length, thin.slice(0, 5).join(', '));
ok('with nothing of the station standing in it', !full.length, full.slice(0, 6).join(', '));
ok('with its height over her', !halls.length, halls.join(', '));
ok('and no platform is left at a door with no drop', !lifts.length, lifts.join(', '));

/* ---- the turn itself, on the art as it came ---------------------------- */
var id0 = 'spine-l', lib0 = R.libPort(id0), raw = Lib[id0];
ok('the index the models are read from is as it was', JSON.stringify(raw.anchors.berths) === JSON.stringify(lib0.anchors.berths) &&
   raw.anchors !== lib0.anchors);
ok('every face kept its paint', lib0.shell.c.length === lib0.shell.f.length);

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
