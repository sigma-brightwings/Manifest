/* stationwalks.test.js - the walk from a berth to the concourse, by the kind
 * of station (2027-01-02, src/stationwalks.js).
 *
 * On the berths of thirty-six station models, orbital and ground, as the
 * running game measures them (test/data/station-bays.json: main.js walkBerths).
 *
 *     node test/stationwalks.test.js
 */
'use strict';
global.window = global;
var path = require('path'), ROOT = path.join(__dirname, '..');
['rng', 'dressing', 'stationwalks', 'walkdress', 'walk'].forEach(function (f) { require(path.join(ROOT, 'src', f + '.js')); });
var Walk = global.Walk, SW = global.StationWalks, FIX = require('./data/station-bays.json');
var pass = 0, fail = 0;
function ok(c, name, extra) { if (c) pass++; else fail++; console.log((c ? '  ok   ' : '  FAIL ') + name + (extra ? '   ' + extra : '')); }
function deck(id, more) {
  var f = FIX[id], o = { seed: 's', kind: 'orbit', yard: true, livery: f.livery || 'civ', view: true, ships: [], others: [], shape: SW.shapeOf(id),
    berths: JSON.parse(JSON.stringify(f.berths)), berth: 0 };
  Object.keys(more || {}).forEach(function (k) { o[k] = more[k]; });
  return Walk.layout(f.id || id, o);
}
/* Every half metre a body can get to from the concourse, every door on the
 * deck open but the airless ones, which never are. */
function flood(plan) {
  var S = 0.5, seen = {}, c = plan.rooms.filter(function (r) { return r.id === 'concourse'; })[0];
  plan.doors.forEach(function (d) { var b = plan.bays[d.berth]; if (d.slide && !(b && b.bay.airless)) { d.open = 1; d.shut = false; } });
  var q = [];
  for (var sx = c.x0 + 2; sx < c.x1 - 2 && !q.length; sx += S) if (Walk.standable(plan, Math.round(sx / S) * S, Math.round((c.z0 + c.z1) / 2 / S) * S)) q.push([Math.round(sx / S), Math.round((c.z0 + c.z1) / 2 / S)]);
  seen[q[0].join()] = 1;
  while (q.length) {
    var a = q.pop();
    [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(function (d) {
      var x = a[0] + d[0], z = a[1] + d[1], k = x + ',' + z;
      if (seen[k] || !Walk.standable(plan, x * S, z * S) || !Walk.standable(plan, (x - d[0] / 2) * S, (z - d[1] / 2) * S)) return;
      seen[k] = 1; q.push([x, z]);
    });
  }
  return function (x, z, r) {
    var n = Math.ceil((r === undefined ? 1 : r) / S);
    for (var i = -n; i <= n; i++) for (var j = -n; j <= n; j++) if (seen[(Math.round(x / S) + i) + ',' + (Math.round(z / S) + j)]) return true;
    return false;
  };
}
var ids = Object.keys(FIX), over = [], off = [], cutoff = [], missing = [], noStair = [], lifts = [], places = [], same = [], far = {}, blocked = [], outline = {};
ids.forEach(function (id) {
  var p = deck(id), by = {};
  p.rooms.forEach(function (r) { by[r.id] = r; });
  p.rooms.forEach(function (a, i) {
    p.rooms.slice(i + 1).forEach(function (b) {
      if (a.x1 > b.x0 + 1e-6 && b.x1 > a.x0 + 1e-6 && a.z1 > b.z0 + 1e-6 && b.z1 > a.z0 + 1e-6) over.push(id + ' ' + a.id + '/' + b.id);
    });
  });
  p.doors.forEach(function (d) {
    var bad = [d.a, d.b].some(function (rid) {
      var r = by[rid]; if (!r) return true;
      return d.axis === 'x' ? !((Math.abs(r.x0 - d.at) < 1e-6 || Math.abs(r.x1 - d.at) < 1e-6) && d.z0 >= r.z0 - 1e-6 && d.z1 <= r.z1 + 1e-6)
                            : !((Math.abs(r.z0 - d.at) < 1e-6 || Math.abs(r.z1 - d.at) < 1e-6) && d.x0 >= r.x0 - 1e-6 && d.x1 <= r.x1 + 1e-6);
    });
    if (bad) off.push(id + ' ' + d.a + '-' + d.b);
  });
  var at = flood(p);
  p.rooms.forEach(function (r) {
    if (r.low) return;
    var air = !(r.bay && r.bay.airless), here = false;
    for (var x = r.x0 + 1; x < r.x1 && !here; x += 1) for (var z = r.z0 + 1; z < r.z1 && !here; z += 1) here = Walk.roomAt(p, x, z) === r && at(x, z, 0);
    if (here !== air) cutoff.push(id + ' ' + r.id);
  });
  p.items.forEach(function (it) { if (!it.prop && !it.silent && Walk.roomAt(p, it.x, it.z) && !(Walk.roomAt(p, it.x, it.z).bay) && !at(it.x, it.z, 1.5)) blocked.push(id + ' ' + it.kind); });
  ['market', 'yard', 'freight', 'bar', 'crew', 'departures', 'notices', 'reactorctl', 'admin'].forEach(function (k) { if (!p.items.some(function (it) { return it.kind === k; })) missing.push(id + ' ' + k); });
  if (p.rooms.filter(function (r) { return r.back; }).length !== 7) missing.push(id + ' back rooms');
  p.bays.forEach(function (b, n) {
    if (b.index !== n || b.id !== 'berth' + n || !b.door) missing.push(id + ' berth ' + n);
    if (b.bay.link === 'lift' && !b.bay.airless && !b.stair) noStair.push(id + ' ' + n);
    if (b.callItem && !at(b.callItem.x, b.callItem.z, 1.5)) lifts.push(id + ' ' + n);
  });
  far[id] = Math.round(Math.max.apply(null, p.bays.map(function (b) { var l = p.rooms.filter(function (r) { return r.id === 'concourse'; })[0]; return Math.abs(b.door.at - (l.x0 + l.x1) / 2) + Math.abs((b.door.z0 + b.door.z1) / 2 - (l.z0 + l.z1) / 2); })));
  places.push(p.rooms.filter(function (r) { return r.kind === 'place'; }).length);
  if (JSON.stringify(deck(id)) !== JSON.stringify(deck(id))) same.push(id);
  outline[id] = p;
});
/* Through the bay's door and on to the head of the stair, at knee, chest and
 * eye height, in the middle and to either hand: nothing the bay's fittings
 * draw is across it. */
function across(p, k) {
  var b = p.bays[k], m = Walk.bayMesh(p, k), d = b.door, zc = (d.z0 + d.z1) / 2, into = b.side < 0 ? -1 : 1;
  var xa = d.at + into * 1, xb = d.at - into * (SW.STAIR.top + 0.5), hit = false;
  [-1, 0, 1].forEach(function (dz) { [0.6, 1.2, 1.7].forEach(function (y) { m.f.forEach(function (f) {
    for (var i = 2; i < f.length && !hit; i++) {
      var A = m.v[f[0]], B = m.v[f[i - 1]], C = m.v[f[i]], z = zc + dz * 0.9 + 0.013, yy = y + 0.007;
      var s1 = (B[1] - A[1]) * (z - A[2]) - (B[2] - A[2]) * (yy - A[1]), s2 = (C[1] - B[1]) * (z - B[2]) - (C[2] - B[2]) * (yy - B[1]), s3 = (A[1] - C[1]) * (z - C[2]) - (A[2] - C[2]) * (yy - C[1]);
      if (!((s1 > 0 && s2 > 0 && s3 > 0) || (s1 < 0 && s2 < 0 && s3 < 0))) continue;
      var t = s1 + s2 + s3, x = (s2 * A[0] + s3 * B[0] + s1 * C[0]) / t;
      hit = (x - xa) * (x - xb) < 0;
    }
  }); }); });
  return hit;
}
var walled = [];
ids.forEach(function (id) { outline[id].bays.forEach(function (b, k) { if (b.stair && across(outline[id], k)) walled.push(id + ' ' + k); }); });
ok(ids.length >= 36 && ids.every(function (id) { return SW.shapeOf(id); }), 'every model is laid out as its kind', ids.length + ' models');
ok(!over.length, 'no room is in another', over.slice(0, 6).join(', '));
ok(!off.length, 'every doorway is in both its rooms\u2019 walls', off.slice(0, 6).join(', '));
ok(!cutoff.length, 'every room with air in it is walked to, and no airless one', cutoff.slice(0, 8).join(', '));
ok(!missing.length, 'every counter, board, berth and back room is there', missing.slice(0, 6).join(', '));
ok(!blocked.length, 'everything there is to use is walked up to', blocked.slice(0, 6).join(', '));
ok(!noStair.length && !lifts.length, 'a berth is reached on foot, and its lift panel is still there', noStair.concat(lifts).slice(0, 6).join(', '));
ok(!walled.length, 'nothing stands across the head of a berth\u2019s stair', walled.length + ': ' + walled.slice(0, 6).join(', '));
ok(Math.min.apply(null, places) >= 2, 'there are places to pass on the way', places.join(' '));
ok(!same.length, 'the same port is the same building every time', same.join(', '));

console.log('       metres to the furthest berth: ' + ids.map(function (id) { return id + ' ' + far[id]; }).join(', '));
if (process.env.OUTLINE) Object.keys(outline).forEach(function (id) { var p = outline[id]; console.log(id, p.rooms.map(function (r) { return r.id + '[' + [r.x0, r.x1, r.z0, r.z1].map(Math.round).join(' ') + ']'; }).join(' ')); });
console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
