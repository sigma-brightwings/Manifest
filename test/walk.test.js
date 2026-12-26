/* walk.test.js — on foot in a station (2026-10-20).
 *
 * Astra: "full first person walking. We do need to model station interiors
 * to walk in." The rules checked here are the ones that make it a building
 * rather than a picture of one: the same port is the same plan every
 * visit; every room can be walked to from your berth; the doors are the
 * only way between rooms; berths get smaller the further they are from
 * the L port; and every ship of yours in port has a hatch you can reach.
 *
 *     node test/walk.test.js
 */
'use strict';
var path = require('path');
var Walk = require(path.join(__dirname, '..', 'src', 'walk.js'));

var pass = 0, fail = 0;
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  ok   ' + name); }
  else { fail++; console.log('  FAIL ' + name + (detail !== undefined ? '   ' + detail : '')); }
}

var ships = [
  { id: 'me', size: 'M', name: 'Long Haul', current: true },
  { id: 'f1', size: 'L', name: 'Big Sister' },
  { id: 'f2', size: 'S', name: 'Errand' }
];
var plan = Walk.layout('port-7', { seed: 'kawartha', yard: true, ships: ships });

console.log('--- the plan ---');
check('the same port is the same building every visit',
      JSON.stringify(plan) === JSON.stringify(Walk.layout('port-7', { seed: 'kawartha', yard: true, ships: ships })));
check('another port is another building',
      JSON.stringify(plan.rooms) !== JSON.stringify(Walk.layout('port-8', { seed: 'kawartha', yard: true, ships: ships }).rooms) ||
      JSON.stringify(Walk.layout('port-9', { seed: 'kawartha', ships: [] }).rooms) !==
      JSON.stringify(Walk.layout('port-10', { seed: 'kawartha', ships: [] }).rooms));
var kinds = plan.rooms.map(function (r) { return r.kind; });
['lport', 'corridor', 'berth', 'concourse', 'bar', 'crewhall'].forEach(function (k) {
  check('it has a ' + k, kinds.indexOf(k) >= 0);
});
var berths = plan.rooms.filter(function (r) { return r.kind === 'berth'; });
var rank = { L: 0, M: 1, S: 2 };
var bySide = [-1, 1].map(function (sd) {
  return berths.filter(function (b) { return b.side === sd; }).sort(function (a, b) { return a.z0 - b.z0; });
});
check('berths get smaller the further they are from the L port (Astra)', bySide.every(function (list) {
  for (var i = 1; i < list.length; i++) if (rank[list[i].size] < rank[list[i - 1].size]) return false;
  return true;
}));
check('no two rooms overlap', plan.rooms.every(function (a, i) {
  return plan.rooms.every(function (b, j) {
    return i >= j || a.x1 <= b.x0 || b.x1 <= a.x0 || a.z1 <= b.z0 || b.z1 <= a.z0;
  });
}));
check('a shipyard has a yard counter', plan.items.some(function (it) { return it.kind === 'yard'; }));
check('a port without a yard has none',
      !Walk.layout('p', { seed: 's', ships: [] }).items.some(function (it) { return it.kind === 'yard'; }));

console.log('--- walking it ---');
check('you start where you can stand', Walk.standable(plan, plan.spawn.x, plan.spawn.z));
/* Flood the floor from the spawn on a quarter-metre grid, moving the way
 * step() moves: one axis at a time, only onto standable ground. */
var G = 0.25, seen = {}, queue = [[Math.round(plan.spawn.x / G), Math.round(plan.spawn.z / G)]];
seen[queue[0].join(',')] = true;
while (queue.length) {
  var c = queue.shift();
  [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(function (d) {
    var n = [c[0] + d[0], c[1] + d[1]], key = n.join(',');
    if (seen[key]) return;
    /* Crouched: a station has a crawl since 2026-12-24 (backRooms), which is
     * a room like the rest to somebody on their haunches. */
    if (!Walk.standable(plan, n[0] * G, n[1] * G, true)) return;
    seen[key] = true; queue.push(n);
  });
}
function reached(x, z) {
  for (var dx = -2; dx <= 2; dx++) for (var dz = -2; dz <= 2; dz++) {
    if (seen[(Math.round(x / G) + dx) + ',' + (Math.round(z / G) + dz)]) return true;
  }
  return false;
}
var unreached = plan.rooms.filter(function (r) { return !reached((r.x0 + r.x1) / 2, (r.z0 + r.z1) / 2); });
check('every room can be walked to from your berth', !unreached.length, unreached.map(function (r) { return r.id; }).join(','));
var unreachedItems = plan.items.filter(function (it) { return !reached(it.x + (it.counter ? 0 : 0), it.z) &&
  !Object.keys(seen).some(function (k) {
    var p = k.split(',').map(Number);
    return Math.hypot(p[0] * G - it.x, p[1] * G - it.z) < Walk.REACH;
  }); });
check('and everything in it can be reached to use', !unreachedItems.length, unreachedItems.map(function (i) { return i.label; }).join(','));

var spine = plan.rooms.filter(function (r) { return r.id === 'spine'; })[0];
var b0 = berths[0];
var wallX = b0.side < 0 ? b0.x1 : b0.x0;
var midZ = (b0.z0 + b0.z1) / 2, offDoor = b0.z0 + 0.6;
check('you cannot stand inside a wall', !Walk.standable(plan, wallX, offDoor));
check('but you can stand in a doorway', Walk.standable(plan, wallX, midZ));
check('nor outside the station', !Walk.standable(plan, 500, 500));

/* Walk the corridor: hold W from the L port side and you go up the spine. */
var w = Walk.start(plan);
w.x = 0; w.z = 1; w.yaw = 0;
for (var t = 0; t < 60; t++) Walk.step(w, { w: true }, 0.1);
check('W walks you forward up the spine', w.z > 9, w.z.toFixed(2));
var before = w.x;
w.yaw = Math.PI / 2;          // face +x, into the spine's wall between doors
w.z = spine.z1 - 0.2 > spine.z0 ? Math.min(spine.z1 - 1, w.z) : w.z;
for (t = 0; t < 40; t++) Walk.step(w, { w: true }, 0.1);
check('a wall stops you (or a door lets you through, never the bare wall)',
      Walk.standable(plan, w.x, w.z), w.x.toFixed(2) + ',' + w.z.toFixed(2) + ' from ' + before.toFixed(2));
check('Shift runs', (function () {
  var a = Walk.start(plan); a.x = 0; a.z = 1; a.yaw = 0;
  var b = Walk.start(plan); b.x = 0; b.z = 1; b.yaw = 0;
  Walk.step(a, { w: true }, 0.5); Walk.step(b, { w: true, shift: true }, 0.5);
  return b.z - 1 > (a.z - 1) * 1.8;
})());

console.log('--- your ships ---');
var hatches = plan.items.filter(function (it) { return it.ship; });
check('every ship of yours in port has a hatch', hatches.length === ships.length, hatches.length);
check('each in a berth of her own size', hatches.every(function (it) {
  var br = plan.rooms.filter(function (r) { return r.id === it.berth; })[0];
  return br.size === Walk.sizeClass(it.ship.size);
}));
var mine = hatches.filter(function (it) { return it.kind === 'mine'; })[0];
check('you step out beside your own ship\'s hatch',
      mine && Math.hypot(plan.spawn.x - mine.x, plan.spawn.z - mine.z) < Walk.REACH);
var w2 = Walk.start(plan);
Walk.step(w2, {}, 0.016);
check('you step out facing into the berth, your back to her', w2.near !== mine);
w2.yaw += Math.PI;
Walk.step(w2, {}, 0.016);
check('turn round and E acts on your own ship', w2.near === mine, w2.near && w2.near.label);

/* NO TWO WALLS IN ONE PLANE (2026-11-02). Astra, at the bar: "the door is
 * glitchy". Neighbouring rooms each built their shared wall at the same
 * plane, and with nothing culled on the GPU the two faces fought for every
 * pixel round the doorway. In the mesh, a wall face of one colour must not
 * lie in the same plane as an overlapping wall face of another. */
(function () {
  var pl = Walk.layout('port-7', { seed: 'kawartha', yard: true, ships: ships });
  var m = Walk.meshFor(pl);
  var walls = [];
  for (var fi = 0; fi < m.f.length; fi++) {
    var tri = m.f[fi].map(function (ix) { return m.v[ix]; });
    var ax = [0, 2].filter(function (k) { return tri.every(function (p) { return Math.abs(p[k] - tri[0][k]) < 1e-9; }); })[0];
    if (ax === undefined || tri.every(function (p) { return Math.abs(p[1] - tri[0][1]) < 1e-9; })) continue;
    var o = ax === 0 ? 2 : 0;
    walls.push({ ax: ax, at: tri[0][ax], c: m.c[fi].replace('!', ''),
                 u0: Math.min.apply(null, tri.map(function (p) { return p[o]; })), u1: Math.max.apply(null, tri.map(function (p) { return p[o]; })),
                 v0: Math.min.apply(null, tri.map(function (p) { return p[1]; })), v1: Math.max.apply(null, tri.map(function (p) { return p[1]; })) });
  }
  var byPlane = {}, fights = 0, eg = '';
  walls.forEach(function (w) { var k = w.ax + '|' + w.at.toFixed(4); (byPlane[k] = byPlane[k] || []).push(w); });
  Object.keys(byPlane).forEach(function (k) {
    var L = byPlane[k];
    for (var i = 0; i < L.length && fights < 50; i++) for (var j = i + 1; j < L.length; j++) {
      var a = L[i], b = L[j];
      if (a.c === b.c) continue;
      if (Math.min(a.u1, b.u1) - Math.max(a.u0, b.u0) > 0.05 && Math.min(a.v1, b.v1) - Math.max(a.v0, b.v0) > 0.05) {
        fights++; if (!eg) eg = k + ' ' + a.c + ' vs ' + b.c;
      }
    }
  });
  check('no two rooms\' walls are drawn in the same plane (the bar door\'s flicker)', fights === 0, fights + ' ' + eg);
})();

console.log('--- labels keep off the room title and the use-prompt (2026-11-03) ---');
(function () {
  /* At Waypoint Dock, at the trade terminal, looking down at it: the 2.4 m
   * label projected to y ~ 18 on an 800 x 560 view and printed through the
   * room title. Every label baseline from the top of the screen to the
   * bottom, at the middle and off to one side, must come out clear of
   * every reserved box. */
  var W = 800, H = 560, tw = 98;   // "Trade terminal" in bold 11 px monospace
  var res = Walk.walkReserved(W, H, { label: 'Trade terminal' });
  var bad = 0, eg = '';
  for (var sy = -40; sy < H; sy += 1) {
    [W / 2, W / 2 + 120, 60].forEach(function (sx) {
      var y = Walk.labelClear(sx, sy, tw, res);
      res.forEach(function (r) {
        if (sx + tw / 2 > r.x0 && sx - tw / 2 < r.x1 && y + 3 > r.y0 && y - 10 < r.y1) { bad++; if (!eg) eg = sx + ',' + sy + ' -> ' + y; }
      });
    });
  }
  check('no label baseline lands on the title band or the use-prompt', bad === 0, bad + ' ' + eg);
  check('the terminal label seen looking down moves BELOW the title band',
        Walk.labelClear(W / 2, 18, tw, res) > Walk.TITLE_BAND.y1);
  check('and a label nowhere near either is left where it was', Walk.labelClear(W / 2, 200, tw, res) === 200);
})();

/* THE HANGAR IS THE STATION'S BERTH (2026-11-18). Astra, docked in an L bay
 * after Halloway's run, found an S-size room standing in the middle of it.
 * With a measured bay (main.js berthBay), the hangar is that bay: its floor
 * wall to wall, its height, and she stands where she was parked in it. */
console.log('--- the hangar is the berth she is in ---');
(function () {
  var hg = { box: [-6, -14, 6, 12], hull: [-5, -13, 5, 11], height: 6, foot: { x: 0, z: -12 }, gy: -2,
             bay: { box: [-26, -63, 26, 41], h: 30 } };
  var p = Walk.layout('port-bay', { seed: 'kawartha', ships: [{ id: 'a', size: 'S', current: true, hangar: hg }] });
  var H = p.hangar, r = H && p.rooms.filter(function (q) { return q.id === H.room; })[0];
  check('a measured bay gives the hangar', !!r);
  if (!r) return;
  check('as wide as the bay', Math.abs((r.x1 - r.x0) - 104) < 1e-6, (r.x1 - r.x0) + ' m');
  check('as deep as the bay', Math.abs((r.z1 - r.z0) - 52) < 1e-6, (r.z1 - r.z0) + ' m');
  check('as tall as the bay', Math.abs((r.y1 - r.y0) - 30) < 1e-6, (r.y1 - r.y0) + ' m');
  /* Her centre sits where it was in the bay, not the bay's middle: the bay
   * runs 41 ahead of her and 63 behind, so she is 11 m off its centre. */
  var c = Walk.hangarToStation(H, 0, 0), mid = (r.x0 + r.x1) / 2;
  check('and she stands where she was parked in it, not centred', Math.abs(Math.abs(c.x - mid) - 11) < 1e-6,
        (c.x - mid).toFixed(2) + ' m off the middle');
  var old = Walk.layout('port-bay', { seed: 'kawartha', ships: [{ id: 'a', size: 'S', current: true,
    hangar: { box: hg.box, hull: hg.hull, height: 6, foot: hg.foot, gy: -2 } }] });
  var ro = old.rooms.filter(function (q) { return q.id === old.hangar.room; })[0];
  check('without a measure the old hangar stands', Math.abs((ro.x1 - ro.x0) - (26 + 2 * Walk.HANGAR_MARGIN)) < 1e-6);
})();

console.log('\n' + pass + ' passed, ' + fail + ' failed');
if (fail) process.exit(1);
