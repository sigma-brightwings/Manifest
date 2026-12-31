/* shipdeck.test.js — the inside of your own ship (2026-10-24).
 *
 *     node test/shipdeck.test.js
 *
 * Astra: "We need to have a modeled interior for every ship that doesn't
 * have one, specifically the cockpit. There needs to be doors that slide
 * into the structure of the ship to open the way from the cockpit into the
 * rest of the ship, and the syndicate ships need to have the dark grey and
 * red motif on the interior too." See claude/ship-interiors.md.
 *
 * What it holds, for every hull in the game:
 *   - there is a room, cut by exactly the panes the seat view has always had;
 *   - every wall stands outside the glass, so the glass is never covered;
 *   - you can get up, walk aft through both sliding doors to the airlock,
 *     and only while the doors are open;
 *   - the leaves slide INTO the bulkhead, out of the doorway;
 *   - the same ship is the same inside every time;
 *   - the Syndicate's hulls are dark grey and red, and nobody else's are.
 */
global.window = global.window || global;
['vec3', 'rng', 'kepler', 'economy', 'generate', 'sim'].forEach(function (m) { require('../src/' + m + '.js'); });
var Combat = require('../src/combat.js');
var Crew = require('../src/crew.js');
require('../src/hulls.js');
var Walk = require('../src/walk.js');
var SD = require('../src/shipdeck.js');
require('../src/render.js');
var R = global.Render;

var pass = 0, fail = 0;
function check(n, c, d) {
  if (c) { pass++; console.log('  ok   ' + n + (d ? '   ' + d : '')); }
  else { fail++; console.log('  FAIL  ' + n + (d ? '   ' + d : '')); }
}
function ship(id, born) {
  var h = Combat.HULLS[id];
  return { hullId: id, bornId: born || id + '-1', dryMass: h.dryMass };
}
var ids = Object.keys(Combat.HULLS);

console.log('--- a room for every hull ---');
var noRoom = [], badPanes = [], nan = [];
ids.forEach(function (id) {
  var d = R.shipInterior(ship(id));
  if (!d || !d.meshes.room.f.length) { noRoom.push(id); return; }
  /* One pane per window the seat view punches: main, two quarter-lights,
   * two side windows, the floor — as triangles, two per quad, six for the
   * eight-sided windscreen. */
  /* And, since 2026-10-25, a dome over each turret seat: ten segments in
   * two bands of quads and a cap of ten triangles. */
  var domes = (d.plan.turrets || []).length * (2 * 10 * 2 + 10);
  /* And on the two with a conning tower, the tower's glass all round the
   * bridge deck and lobby (towers.test.js) — more, never fewer. */
  /* And, since 2026-10-31, glass in the roof either side of the spine
   * (Render.canopyStyle): a fan of (corners - 2) triangles per pane,
   * counted off the geometry so a pane's shape can change. */
  /* And, since 2026-12-22, two triangles for each hull-side window in
   * a big hull's living rooms (hullwindows.js; hullwindows.test.js holds
   * where they are). */
  var hullWin = (d.plan.hullWindows || []).filter(function (w) { return !w.dropped; }).length * 2;
  var seatPanes = d.geom.windows.reduce(function (n, w) { return n + w.length - 2; }, 0) + domes + hullWin;
  var nP = d.meshes.portals.f.length;
  if (d.geom.windows.length !== 8) badPanes.push(id + ': ' + d.geom.windows.length + ' panes, not 8');
  if (d.plan.tower ? nP <= seatPanes : nP !== seatPanes) badPanes.push(id + ':' + nP);
  ['room', 'portals', 'seat'].forEach(function (k) {
    d.meshes[k].v.forEach(function (v) { if (!v.every(isFinite)) nan.push(id + ':' + k); });
  });
});
check('every hull has a room', !noRoom.length, noRoom.join(', ') || ids.length + ' hulls');
check('cut by exactly the panes the seat view has', !badPanes.length, badPanes.join(', '));
check('no vertex is NaN', !nan.length, nan.slice(0, 5).join(', '));

console.log('--- the glass is never covered ---');
/* From the seated eye (8 cm forward of the origin), a ray to the middle of
 * every pane must reach the pane before it meets any face of the room. */
function rayTri(o, d, a, b, c) {
  var e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], e2 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  var p = [d[1] * e2[2] - d[2] * e2[1], d[2] * e2[0] - d[0] * e2[2], d[0] * e2[1] - d[1] * e2[0]];
  var det = e1[0] * p[0] + e1[1] * p[1] + e1[2] * p[2];
  if (Math.abs(det) < 1e-12) return Infinity;
  var inv = 1 / det, s = [o[0] - a[0], o[1] - a[1], o[2] - a[2]];
  var u = (s[0] * p[0] + s[1] * p[1] + s[2] * p[2]) * inv;
  if (u < 0 || u > 1) return Infinity;
  var q = [s[1] * e1[2] - s[2] * e1[1], s[2] * e1[0] - s[0] * e1[2], s[0] * e1[1] - s[1] * e1[0]];
  var v = (d[0] * q[0] + d[1] * q[1] + d[2] * q[2]) * inv;
  if (v < 0 || u + v > 1) return Infinity;
  var t = (e2[0] * q[0] + e2[1] * q[1] + e2[2] * q[2]) * inv;
  return t > 1e-6 ? t : Infinity;
}
var covered = [];
ids.forEach(function (id) {
  var d = R.shipInterior(ship(id)), eye = [0, 0, 0.08];
  d.geom.windows.forEach(function (w, wi) {
    var c = [0, 0, 0];
    w.forEach(function (p) { c[0] += p[0] / w.length; c[1] += p[1] / w.length; c[2] += p[2] / w.length; });
    var dir = [c[0] - eye[0], c[1] - eye[1], c[2] - eye[2]];
    var paneT = 1;
    var m = d.meshes.room, hit = Infinity;
    for (var i = 0; i < m.f.length; i++) {
      var f = m.f[i];
      hit = Math.min(hit, rayTri(eye, dir, m.v[f[0]], m.v[f[1]], m.v[f[2]]));
    }
    if (hit < paneT - 1e-6) covered.push(id + ' pane ' + wi + ' at ' + hit.toFixed(3));
  });
});
check('from the seat, no wall stands between you and any window', !covered.length, covered.slice(0, 6).join('; '));
/* And the walls are there: aim just OUTSIDE a pane's edge — four
 * centimetres past each corner, away from the pane's middle — and the ray
 * meets the room close behind the glass. A window set in a wall, not a pane
 * hung in front of a distant box. Windscreen and both side windows; the
 * quarter-lights and the floor window are framed the same way. */
var open = [];
ids.forEach(function (id) {
  var d = R.shipInterior(ship(id)), eye = [0, 0, 0.08];
  [0, 3, 4].forEach(function (wi) {
    var w = d.geom.windows[wi], c = [0, 0, 0];
    w.forEach(function (p) { c[0] += p[0] / w.length; c[1] += p[1] / w.length; c[2] += p[2] / w.length; });
    w.forEach(function (p, pi) {
      var o = [p[0] - c[0], p[1] - c[1], p[2] - c[2]], ol = Math.sqrt(o[0] * o[0] + o[1] * o[1] + o[2] * o[2]) || 1;
      var q = [p[0] + o[0] / ol * 0.04, p[1] + o[1] / ol * 0.04, p[2] + o[2] / ol * 0.04];
      var dir = [q[0] - eye[0], q[1] - eye[1], q[2] - eye[2]], m = d.meshes.room, hit = Infinity;
      for (var i = 0; i < m.f.length; i++) {
        var f = m.f[i];
        hit = Math.min(hit, rayTri(eye, dir, m.v[f[0]], m.v[f[1]], m.v[f[2]]));
      }
      /* Where two panes share an edge — the windscreen and a quarter-light
       * meet at the hinge — just past one is the other, and glass is as
       * good an edge as wall. */
      d.geom.windows.forEach(function (o2, oi) {
        if (oi === wi) return;
        for (var j = 1; j + 1 < o2.length; j++) hit = Math.min(hit, rayTri(eye, dir, o2[0], o2[j], o2[j + 1]));
      });
      /* Within twice the distance: where the wall turns back along the line
       * of sight (cockpitGeometry, Q to R) a grazing ray meets wall a little
       * further out — still wall, and no sky. A hole would be no hit at all. */
      if (!(hit < 2)) open.push(id + ' pane ' + wi + ' corner ' + pi + (isFinite(hit) ? ' at ' + hit.toFixed(2) : ' nothing'));
    });
  });
});
check('and each window is set in a wall right round its edge, with no sky past it', !open.length, open.slice(0, 6).join(', '));

console.log('--- the plan ---');
var t = R.shipInterior(ship('talon'));
check('the same ship is the same inside every time',
      JSON.stringify(SD.plan(t.geom, { hullId: 'talon', size: 'S', key: t.spec.key }).rooms) ===
      JSON.stringify(SD.plan(t.geom, { hullId: 'talon', size: 'S', key: t.spec.key }).rooms));
/* 2026-10-26: the airlock left the end of the passage for its port side,
 * so its inner door is across the ship from the ramp in its floor (Astra:
 * "perpendicular to the ramp is another airlock door"). */
var tl = t.plan.rooms[2], tp = t.plan.rooms[1];
/* ...and since 2026-11-09 her service crawlspace (life support) after
 * them: the first three are still those three, which callers index.
 * 2026-12-19: and her radio room, last of all, and nothing else. */
check('cockpit, passage, airlock: the cockpit forward, the airlock off the passage\'s port side',
      t.plan.rooms.slice(0, 3).map(function (r) { return r.kind; }).join(',') === 'cockpit,passage,airlock' &&
      t.plan.rooms.slice(3).every(function (r) { return r.kind === 'lifesupport' || r.kind === 'radio'; }) &&
      t.plan.rooms.filter(function (r) { return r.kind === 'radio'; }).length === 1 && t.plan.rooms[t.plan.rooms.length - 1].kind === 'radio' &&
      t.plan.rooms[0].z0 > tp.z0 && tl.x1 <= tp.x0 + 1e-9 && tl.z1 <= tp.z1 && tl.z0 >= tp.z0 - 1e-9);
var lens = ['S', 'M', 'L', 'XL'].map(function (sz) {
  var p = SD.plan(t.geom, { hullId: 'talon', size: sz, key: 'x' });
  return p.rooms[1].z1 - p.rooms[1].z0;
});
/* A small ship's passage is as long as her airlock beside it needs, which
 * can be as long as a medium one's: never shorter. */
/* Since the 22° ramp (2026-11-03) that airlock - a 6.9 m ramp in its
 * floor for this default 2.6 m drop - sets the passage for a large one
 * too, so S, M and L can tie; a bigger ship's is still never the shorter. */
check('a bigger ship has a longer passage (never a shorter one)', lens[0] <= lens[1] && lens[1] <= lens[2] && lens[2] < lens[3],
      lens.map(function (l) { return l.toFixed(1); }).join(' < '));
check('the bulkhead is a metre and more behind the seat', t.geom.bulkZ <= -1.3, t.geom.bulkZ.toFixed(2) + ' m');

console.log('--- the doors ---');
var stuck = [], early = [];
/* Walk `p` straight aft from `from` until z is below `z`, the doors
 * opening as you come. */
function walkAft(p, from, z) {
  var w = Walk.start({ rooms: p.rooms, doors: p.doors, items: p.items, spawn: from });
  w.yaw = Math.PI;
  for (var i = 0; i < 2000; i++) {
    SD.updateDoors(p, w, 1 / 30);
    Walk.step(w, { w: true }, 1 / 30);
    if (w.z < z) break;
  }
  return w;
}
/* Walk `p` through each point of `pts` in turn, turning to face the next
 * (the reactor block's way aft is not a straight line: along the bridge,
 * out by its door, down the side passage, across, and aft). */
function walkVia(p, from, pts) {
  var w = Walk.start({ rooms: p.rooms, doors: p.doors, items: p.items, spawn: from }), k = 0;
  for (var i = 0; i < 4000 && k < pts.length; i++) {
    var dx = pts[k][0] - w.x, dz = pts[k][1] - w.z;
    if (Math.hypot(dx, dz) < 0.15) { k++; continue; }
    w.yaw = Math.atan2(dx, dz);
    SD.updateDoors(p, w, 1 / 30);
    Walk.step(w, { w: true }, 1 / 30);
  }
  return w;
}
function blockWay(p, lockZ) {
  var bd = SD.roomByKind(p, 'bridgedeck'), dB = SD.doorById(p, 'bridge');
  var side = p.rooms.filter(function (r) { return r.id === 'bk-side'; })[0], cross = p.rooms.filter(function (r) { return r.id === 'bk-cross'; })[0];
  var sx = (side.x0 + side.x1) / 2, cz = (cross.z0 + cross.z1) / 2, pts = [];
  if (dB.axis === 'x') pts.push([0, dB.zc], [sx, dB.zc]);
  else pts.push([dB.xc, bd.z0 + 0.5], [dB.xc, side.z1 - 0.5]);
  pts.push([sx, cz], [0, cz], [0, lockZ - 0.2]);
  return pts;
}
ids.forEach(function (id) {
  var d = R.shipInterior(ship(id)), whole = d.plan;
  whole.doors.forEach(function (dd) { dd.open = 0; dd.shut = true; });
  /* A decked hull (2026-10-25): aft on the bridge deck into the lift, and
   * on the main deck out of it aft to the airlock. */
  var p = whole.decks ? whole.decks.bridge : whole;
  /* Shut, the doorway is wall: a step into the sill is refused. */
  var dBr = SD.doorById(whole, 'bridge'), bz = dBr.wall[1];
  /* The reactor block's door is off the centreline: its own middle. */
  if (whole.block ? Walk.standable(p, dBr.axis === 'x' ? (dBr.wall[0] + dBr.wall[1]) / 2 : dBr.xc,
                                   dBr.axis === 'x' ? dBr.zc : (dBr.wall[0] + dBr.wall[1]) / 2) : Walk.standable(p, 0, bz)) early.push(id);
  var lockZ = SD.roomByKind(whole, 'airlock').z1 - 0.5;
  if (whole.block) {
    var wb = walkVia(p, p.spawn, blockWay(whole, lockZ));
    if (!(wb.z < lockZ)) stuck.push(id + ' (' + whole.block + ') x=' + wb.x.toFixed(2) + ' z=' + wb.z.toFixed(2));
  } else if (whole.decks && whole.carZ) {
    var carMid = (whole.carZ[0] + whole.carZ[1]) / 2;
    var w1 = walkAft(p, p.spawn, carMid);
    if (!(w1.z < carMid)) stuck.push(id + ' bridge z=' + w1.z.toFixed(2));
    var w2 = walkAft(whole.decks.main, { x: 0, z: carMid, yaw: Math.PI }, lockZ);
    if (!(w2.z < lockZ)) stuck.push(id + ' main z=' + w2.z.toFixed(2));
  } else {
    var w = walkAft(p, p.spawn, lockZ);
    if (!(w.z < lockZ)) stuck.push(id + ' z=' + w.z.toFixed(2));
  }
});
check('a shut door is wall', !early.length, early.join(', '));
check('get up, walk aft, and the doors open for you all the way to the airlock (by the lift on a decked hull)', !stuck.length, stuck.join(', '));
var p0 = t.plan;
p0.doors.forEach(function (dd) { dd.open = 1; });
SD.updateDoors(p0, { x: 0, z: 50 }, 5);
check('and close behind you when you are gone', p0.doors.every(function (dd) { return dd.open === 0 && dd.shut; }));
check('a leaf slides its whole width into the wall', Math.abs(SD.leafTravel(1) - SD.DOOR_HW) < 1e-12 &&
      SD.leafTravel(0) === 0 && SD.leafTravel(0.5) > 0 && SD.leafTravel(0.5) < SD.DOOR_HW);
/* The open leaf lies between the bulkhead's two faces, out of the doorway:
 * its inner edge at the jamb, its body inside the wall. */
var leaf = t.meshes.leaves.bridge[1], lx = Infinity, lzs = [];
leaf.v.forEach(function (v) { lx = Math.min(lx, v[0] + SD.leafTravel(1)); lzs.push(v[2]); });
var wall = p0.doors[0].wall;
check('open, it is out of the doorway and inside the bulkhead',
      lx >= SD.DOOR_HW - 1e-9 && Math.min.apply(null, lzs) > wall[0] - 0.01 && Math.max.apply(null, lzs) < wall[1] + 0.01,
      'inner edge ' + lx.toFixed(3) + ' m, between ' + wall[0].toFixed(2) + ' and ' + wall[1].toFixed(2));
var near = Walk.facing(Walk.start({ rooms: p0.rooms, doors: p0.doors, items: p0.items, spawn: { x: 0, z: p0.bay, yaw: 0 } }));
check('standing up, facing forward, E takes the seat', !!near && near.kind === 'seat', near && near.kind);
/* (The cockpit's: since 2026-11-09 the crawlspace's air bottles are
 * furniture too, aft of it. Four of them since 2026-12-24: the fourth is
 * the cabinet of the fleet console in her side wall, whose `station` in
 * front of it is the thing to use: fleetdesk.test.js.) */
check('the dash and consoles are furniture, never something to use',
      p0.items.filter(function (i) { return i.silent && (i.kind === 'dash' || i.kind === 'console'); }).length === 4 &&
      p0.items.filter(function (i) { return (i.kind === 'dash' || i.kind === 'console') && !i.silent; }).length === 0);

console.log('--- the bridge and the crew ---');
/* Astra: "M and L size ships might have multiple crew stations on the
 * bridge", "match the geometry of the ship, but with multiple crew
 * stations", and "All ships which have crew stations require crew
 * quarters." A station for every hand the hull needs with you at the helm,
 * a bunk for each and one for you. */
function kinds(p) { return p.rooms.map(function (r) { return r.kind; }); }
var wrongStations = [], wrongBunks = [], noQuarters = [], soloExtra = [];
ids.forEach(function (id) {
  var p = R.shipInterior(ship(id)).plan, need = Crew.crewNeeded(id, true);
  var size = Combat.HULLS[id].size;
  if (size === 'S') {
    /* Only the Lance's gunner console behind you, in the cockpit itself. */
    var inBridge = p.stations.filter(function (st) { return !st.cockpit; }).length;
    if (inBridge || kinds(p).indexOf('quarters') >= 0 || kinds(p).indexOf('bridgedeck') >= 0) soloExtra.push(id);
    return;
  }
  var want = Math.min(SD.STATION_MAX, need.engineer + need.gunner);
  if (p.stations.length !== want) wrongStations.push(id + ' ' + p.stations.length + '/' + want);
  if (p.stations.length && kinds(p).indexOf('quarters') < 0) noQuarters.push(id);
  if (p.bunks !== need.total + 1) wrongBunks.push(id + ' ' + p.bunks);
});
check('a one-seat ship is one seat: no bridge deck, no quarters', !soloExtra.length, soloExtra.join(', '));
check('every crewed hull has a station for every hand she needs (up to the deck\'s ' + SD.STATION_MAX + ')',
      !wrongStations.length, wrongStations.join(', '));
check('every ship with crew stations has crew quarters', !noQuarters.length, noQuarters.join(', '));
check('a bunk for every hand and one for you', !wrongBunks.length, wrongBunks.join(', '));
var kp = R.shipInterior(ship('peregrine')).plan;
check('a Peregrine\'s bridge: two engineering stations and gunnery',
      kp.stations.map(function (s) { return s.role; }).join(',') === 'engineer,engineer,gunner');
var cr = SD.stationRoles({ engineer: 6, gunner: 3 });
check('a crowded bridge shares its stations out, gunnery included',
      cr.length === SD.STATION_MAX && cr.indexOf('gunner') >= 0 && cr.indexOf('engineer') >= 0, cr.join(','));
/* Everything reachable: from where you stand up, with the doors open,
 * every room on every hull — so no station or bunk walls anything off. */
/* A walker can always crouch (2026-11-09): the fill is a crouched one, so
 * an S hull's service crawlspace (walk.js LOW PLACES) is reached; that
 * every room but the crawlspace is reached UPRIGHT is held below. */
function fill(p, from, upright) {
  from = from || p.spawn;
  /* Several starting points flood as one (a naval deck is entered by its
   * lift, its tram and its ladders); a naval deck at 20 cm, being up to
   * 250 m long — still finer than any doorway's walkable width (0.4 m). */
  var froms = Array.isArray(from) ? from : [from];
  p.doors.forEach(function (d) { if (d.slide) { d.open = 1; d.shut = false; } });
  var big = p.rooms.some(function (r) { return r.kind === 'naval'; });
  var h = big ? 0.2 : 0.05, ox = froms[0].x, oz = froms[0].z, seen = {}, q = [];
  froms.forEach(function (f) {
    var k = Math.round((f.x - ox) / h) + ',' + Math.round((f.z - oz) / h);
    if (!seen[k]) { seen[k] = 1; q.push([Math.round((f.x - ox) / h), Math.round((f.z - oz) / h)]); }
  });
  while (q.length) {
    var c = q.pop();
    [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(function (d) {
      var i = c[0] + d[0], j = c[1] + d[1], key = i + ',' + j;
      if (seen[key] || !Walk.standable(p, ox + i * h, oz + j * h, !upright)) return;
      seen[key] = 1; q.push([i, j]);
    });
  }
  return function (x, z) { return !!seen[Math.round((x - ox) / h) + ',' + Math.round((z - oz) / h)]; };
}
var cutOff = [];
/* Each deck of a decked hull on its own, from the lift (2026-10-25): the
 * lift is the only way between them, and the tramway is ridden, not
 * walked. */
function eachDeck(whole, fn) {
  if (!whole.decks) { fn(whole, whole.spawn); return; }
  groupStarts(deckStarts(whole)).forEach(function (st) { fn(st[0], st[1]); });
}
function groupStarts(list) {
  var by = [], seen = [];
  list.forEach(function (st) {
    var i = seen.indexOf(st[0]);
    if (i < 0) { seen.push(st[0]); by.push([st[0], [st[1]]]); } else by[i][1].push(st[1]);
  });
  return by;
}
/* Where a deck can be walked from: the lift's car on every deck it stops
 * at, both ends of the tram, and (the naval decks, 2026-11-23) wherever a
 * ladder, a scuttle or a trunk lands you. A deck no lift stops at is
 * reached by climbing. */
function deckStarts(whole) {
  var out = [];
  /* A hull with an engineering flat and no lift (2026-11-23): her own deck
   * from where you come aboard. */
  if (whole.carZ) {
    var mid = { x: 0, z: (whole.carZ[0] + whole.carZ[1]) / 2 };
    whole.deckOrder.forEach(function (dk) { out.push([whole.decks[dk], mid]); });
  } else out.push([whole.decks.main, whole.aboard], [whole.decks.main, whole.spawn]);
  if (whole.tram) {
    var td = whole.decks[whole.tram.deck || 'junction'];
    out.push([td, { x: whole.tram.x || 0, z: whole.tram.offB }], [td, { x: whole.tram.x || 0, z: whole.tram.offA }]);
  }
  whole.items.forEach(function (it) {
    if (it.kind === 'climb' && whole.decks[it.to]) out.push([whole.decks[it.to], { x: it.tx, z: it.tz }]);
  });
  /* The Carrier's hoist (shipdeck.js launchBay, 2026-12-22): you step off
   * it at either gate, on either of its decks. */
  if (whole.launch) whole.launch.hoist.stops.forEach(function (dk) {
    var hz = whole.launch.hoist;
    [hz.z1 + 0.6, hz.z0 - 0.6].forEach(function (z) { out.push([whole.decks[dk], { x: hz.x, z: z }]); });
  });
  return out;
}
var lowUpright = [];
ids.forEach(function (id) {
  eachDeck(R.shipInterior(ship(id)).plan, function (p, from) {
    var has = fill(p, from), up = fill(p, from, true);
    p.rooms.forEach(function (r) {
      /* A crouched body comes LOW_RADIUS from a low room's walls. */
      var m0 = r.low ? Walk.LOW_RADIUS + 0.02 : 0.35, m1 = r.low ? Walk.LOW_RADIUS + 0.02 : 0.3;
      var ok = false, okUp = false, st = r.kind === 'naval' ? 0.2 : 0.05;
      for (var x = r.x0 + m0; x < r.x1 - m1 && !(ok && okUp); x += st)
        for (var z = r.z0 + m0; z < r.z1 - m1 && !(ok && okUp); z += st) { if (has(x, z)) ok = true; if (up(x, z)) okUp = true; }
      /* The far platform and the engine room are the tram's end. */
      if (!ok && r.walk !== false && !(r.id === 'platform-aft' || (r.kind === 'engine' && r.deck === 'junction'))) cutOff.push(id + ':' + r.kind + (r.sub ? '/' + r.sub + ' ' + r.id : ''));
      /* Standing up, a low room is never reached, and every other room is
       * reached as it always was. */
      if (r.low ? okUp : (ok && !okUp)) lowUpright.push(id + ':' + r.id);
    });
    p.doors.forEach(function (d) { if (d.slide) { d.open = 0; d.shut = true; } });
  });
});
check('every room on every ship can be walked to', !cutOff.length, cutOff.join(', '));
check('upright, everywhere but a crawlspace; and into a crawlspace only crouched', !lowUpright.length, lowUpright.join(', '));
/* The helm keeps its bulkhead where the seat has always had it; the
 * doorway through it is an open arch, and the sliding door is aft of the
 * bridge deck. */
var kd = R.shipInterior(ship('peregrine'));
var helm = SD.doorById(kd.plan, 'helm'), bdoor = SD.doorById(kd.plan, 'bridge');
check('the helm\'s bulkhead has not moved', !!helm && Math.abs(helm.wall[1] - kd.geom.bulkZ) < 1e-9);
check('its doorway is an open arch, never shut', helm.arch && !helm.slide && helm.shut === false);
/* The reactor block (shipdeck.js BLOCK_HULLS, Astra's sketch): through
 * the bridge's starboard wall at its forward end (A), or its aft wall from
 * the side passage (B). Every other crewed hull: its aft end. */
/* B on the Tanker: the Peregrine's hull has no room for B's avionics bay
 * without costing her hold, so she is always laid out as A. */
var kdA = R.shipInterior(Object.assign(ship('peregrine'), { blockVariant: 'A' })).plan, kdB = R.shipInterior(Object.assign(ship('tanker'), { blockVariant: 'B' })).plan;
var bdA = SD.doorById(kdA, 'bridge'), bdB = SD.doorById(kdB, 'bridge'), dkA = SD.roomByKind(kdA, 'bridgedeck'), dkB = SD.roomByKind(kdB, 'bridgedeck');
check('the bridge door is at the bridge deck\'s aft end (the reactor block: its side, or its aft wall)',
      bdA.axis === 'x' && Math.abs(bdA.wall[0] - dkA.x1) < 1e-9 && bdA.zc > (dkA.z0 + dkA.z1) / 2 &&
      bdB.axis === 'z' && Math.abs(bdB.wall[1] - dkB.z0) < 1e-9 && bdB.xc > 0 &&
      ['wren', 'bollard'].every(function (h) { var q = R.shipInterior(ship(h)).plan, b = SD.doorById(q, 'bridge'), dk = SD.roomByKind(q, 'bridgedeck');
        return !dk || Math.abs(b.wall[1] - dk.z0) < 1e-9; }));
/* E at a station says whose it is. */
var st0 = kd.plan.stations[0];
var at = Walk.start({ rooms: kd.plan.rooms, doors: kd.plan.doors, items: kd.plan.items,
                      spawn: { x: 0, z: st0.z, yaw: st0.side < 0 ? -Math.PI / 2 : Math.PI / 2 } });
var nearSt = Walk.facing(at);
check('in the aisle, facing a station, E is that station', !!nearSt && nearSt.kind === 'station' && nearSt.role === st0.role,
      nearSt && nearSt.label);
/* The quarters' door is a door: wall while it is shut, and its leaves go
 * into the passage wall, out of the doorway, when it opens. */
var qd = SD.doorById(kd.plan, 'quarters');
qd.open = 0; qd.shut = true;
check('the quarters door, shut, is wall', !Walk.standable(kd.plan, (qd.wall[0] + qd.wall[1]) / 2, qd.zc));
SD.updateDoors(kd.plan, { x: -0.3, z: qd.zc }, 5);
check('and opens as you reach it', qd.open === 1 && !qd.shut &&
      Walk.standable(kd.plan, (qd.wall[0] + qd.wall[1]) / 2, qd.zc));
var ql = kd.meshes.leaves.quarters[1], qz = Infinity, qxs = [];
ql.v.forEach(function (v) { qz = Math.min(qz, v[2] + SD.leafTravel(1)); qxs.push(v[0]); });
check('open, its leaves are out of the doorway and inside the wall',
      qz >= qd.zc + SD.DOOR_HW - 1e-9 && Math.min.apply(null, qxs) > qd.wall[0] - 0.01 && Math.max.apply(null, qxs) < qd.wall[1] + 0.01);
qd.open = 0; qd.shut = true;

console.log('--- whose colours ---');
var syn = ids.filter(function (id) { return R.shipInterior(ship(id)).plan.palette === 'syndicate'; }).sort();
check('the Syndicate\'s hulls and only theirs are dark grey and red', syn.join(',') === 'enforcer,enforcerheavy,runner', syn.join(','));
check('the Syndicate\'s Crawler is too', SD.paletteFor('crawler', 'crawler_syndicate') === 'syndicate');
check('the Navy\'s are navy', ['capital', 'carrier', 'cutter'].every(function (id) {
  return R.shipInterior(ship(id)).plan.palette === 'navy';
}));
var sp = SD.PALETTES.syndicate;
function rgb(h) { h = h.replace('!', ''); var n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
var grey = ['wall', 'floor', 'ceil', 'console', 'bulk', 'leaf'].every(function (k) {
  var c = rgb(sp[k]); return Math.max.apply(null, c) - Math.min.apply(null, c) < 12 && c[0] < 80;
});
var red = ['leafEdge', 'trim', 'hazard'].every(function (k) { var c = rgb(sp[k]); return c[0] > 2 * c[1] && c[0] > 2 * c[2]; });
check('the Syndicate\'s room is dark grey where you put a hand or a foot', grey);
check('and red where something is telling you something', red);
var synRoom = R.shipInterior(ship('enforcer')).meshes.room.c;
check('and the Enforcer\'s room is built from it', synRoom.indexOf(sp.wall) >= 0 && synRoom.indexOf(sp.trim) >= 0 &&
      synRoom.indexOf(SD.PALETTES.civil.wall) < 0);

console.log('--- a Crawler in somebody\'s colours ---');
/* Astra: "Player crawlers can have syndicate livery if they're operating
 * for the Syndicate." Commissioned or repainted at their own yard, to a
 * captain they trust as far as an Enforcer's (40); a navy's the same way. */
var synYard = { id: 'y1', name: 'Red Slip', faction: 'outlaw', market: { role: 'shipyard' } };
var navYard = { id: 'y2', name: 'Fleet Slip', faction: 'empire', market: { role: 'shipyard' } };
var civYard = { id: 'y3', name: 'Free Slip', faction: 'civil', market: { role: 'shipyard' } };
var synDock = { id: 'y4', name: 'Red Dock', faction: 'outlaw', market: { role: 'trade' } };
function Gw(st) { return { standing: st || {}, warrants: {}, ship: { hullId: 'crawler', credits: 50000 } }; }
check('a civilian livery anywhere', Combat.liveryRefusal(Gw(), civYard, 'civ') === null);
check('the Syndicate\'s only at a yard they hold', !!Combat.liveryRefusal(Gw({ outlaw: 90 }), civYard, 'syn') &&
      !!Combat.liveryRefusal(Gw({ outlaw: 90 }), synDock, 'syn'));
check('and only to a captain they trust', !!Combat.liveryRefusal(Gw({ outlaw: 39 }), synYard, 'syn') &&
      Combat.liveryRefusal(Gw({ outlaw: 40 }), synYard, 'syn') === null,
      Combat.liveryRefusal(Gw({ outlaw: 39 }), synYard, 'syn'));
check('a navy\'s only at its own yard, to an ally', !!Combat.liveryRefusal(Gw({ empire: 90 }), synYard, 'navy') &&
      !!Combat.liveryRefusal(Gw({ empire: 20 }), navYard, 'navy') &&
      Combat.liveryRefusal(Gw({ empire: 40 }), navYard, 'navy') === null);
var crawler = { hullId: 'crawler', bornId: 'cr-1', dryMass: Combat.HULLS.crawler.dryMass };
check('a civilian Crawler is civilian inside', R.shipInterior(crawler).plan.palette === 'civil');
crawler.livery = 'syn';
check('in Syndicate colours she is theirs inside too', R.shipInterior(crawler).plan.palette === 'syndicate');
crawler.livery = 'navy';
check('and a navy\'s, navy', R.shipInterior(crawler).plan.palette === 'navy');
var other = { hullId: 'talon', bornId: 't-1', dryMass: 42, livery: 'syn' };
check('no other hull takes a livery', !Combat.LIVERY_HULLS.talon);
check('the fleet record carries it', (function () {
  require('../src/fleet.js');
  var rec = global.Fleet.record({ hullId: 'crawler', livery: 'syn', liveryFaction: 'outlaw', fit: {}, cargo: {} }, 'p1', 'Red Mule');
  return rec.livery === 'syn' && rec.liveryFaction === 'outlaw';
})());

/* A repaint, end to end, at a Syndicate yard. */
var Gr = Gw({ outlaw: 45 });
Gr.sys = { byId: { y1: synYard } };
Gr.ship.docked = 'y1';
var r1 = Combat.repaintLivery(Gr, 'syn');
check('a trusted captain can have her repainted in their colours, for the price',
      r1.ok && Gr.ship.livery === 'syn' && Gr.ship.credits === 50000 - Combat.REPAINT_PRICE, r1.why);
check('she stays theirs until she is repainted', !Combat.repaintLivery(Gr, 'syn').ok && Gr.ship.livery === 'syn');
var r2 = Combat.repaintLivery(Gr, 'civ');
check('and the same yard paints her back to civilian', r2.ok && Gr.ship.livery === null);
Gr.ship.hullId = 'talon';
check('nobody paints a Talon in faction colours', !Combat.repaintLivery(Gr, 'syn').ok);

console.log('--- the rest of her (2026-10-25) ---');
/* Astra: "S ships aren't all one seaters... M ships should have a small
 * medbay, while S ships have medical supplies in the cockpit." */
var wrongRooms = [], wrongTurrets = [], wrongSecond = [], noKit = [], unreachable = [], wrongBeds = [];
var WANT_SECOND = { wren: 'copilot', bollard: 'copilot', fighter: 'gunner', talon: null };
ids.forEach(function (id) {
  var d = R.shipInterior(ship(id)), p = d.plan, size = Combat.HULLS[id].size, need = Crew.crewNeeded(id, true);
  var ks = kinds(p);
  var has = function (k) { return ks.indexOf(k) >= 0 || p.rooms.some(function (r) { return r.kind === 'naval' && r.sub === k; }); };
  if (size === 'S') {
    if (has('medbay') || has('engine') || has('cargo') || has('turret')) wrongRooms.push(id);
    if (p.second !== WANT_SECOND[id]) wrongSecond.push(id + ':' + p.second);
    if (!p.items.some(function (it) { return it.kind === 'medkit'; })) noKit.push(id);
  } else {
    /* The reactor block: reactor control (the drive console's place) and
     * the reactor for the engine room, the medical cabinet in the bunks
     * room for the medbay. */
    var cab = p.items.some(function (it) { return it.kind === 'medcab'; });
    if (p.block ? (!has('reactorctl') || !has('reactor') || !has('cargo') || !cab ||
                   !p.items.some(function (it) { return it.kind === 'engine'; }))
                : (!has('medbay') || !has('engine') || !has('cargo'))) wrongRooms.push(id + ' ' + ks.join('/'));
    /* And the turret-fitted deck is walked too, below. */
    p = R.shipInterior(Object.assign(ship(id), { turret: 'turret' })).plan;
    /* No turret fitted, no turret position; fit one and it is there, one
     * seat — the one gunner a turret takes (crew.js turretCrewing). */
    if (has('turret')) wrongRooms.push(id + ' turret without a turret');
    var pt = R.shipInterior(Object.assign(ship(id), { turret: 'turret' })).plan;
    if (pt.turrets.length !== 1 || !pt.rooms.some(function (r) { return r.kind === 'turret'; })) wrongTurrets.push(id + ' ' + pt.turrets.length);
    if (!p.block && p.beds.length !== (size === 'M' ? 1 : 2)) wrongBeds.push(id + ' ' + p.beds.length);
  }
  /* Every room and every labelled thing in it can be walked to from the
   * airlock, with the doors open: a flood fill over the deck at 10 cm. */
  /* Deck by deck on a decked hull, from the lift — and on the junction
   * from the far end of the tram too, which is how engineering is reached. */
  var whole = p, starts = [];
  if (whole.decks) starts = deckStarts(whole);
  else starts.push([whole, whole.aboard]);
  var cells = {}, seenAll = {};
  groupStarts(starts).forEach(function (st) {
    var dpl = st[0], dk0 = dpl.deck || 'main';
    var S = dpl.rooms.some(function (r) { return r.kind === 'naval'; }) ? 5 : 10;     // cells a metre
    dpl.doors.forEach(function (dd) { if (dd.slide) { dd.open = 1; dd.shut = false; } });
    var q = [], seen = {};
    st[1].forEach(function (f) { var k0 = [Math.round(f.x * S), Math.round(f.z * S)]; if (!seen[k0]) { seen[k0] = true; q.push(k0); } });
    var list = cells[dk0] = cells[dk0] || [];
    while (q.length) {
      var c = q.pop(); list.push([c[0] / S, c[1] / S]);
      [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(function (o) {
        var n = [c[0] + o[0], c[1] + o[1]];
        /* Crouching allowed (2026-11-09: the S crawlspace). */
        if (seen[n] || !Walk.standable(dpl, n[0] / S, n[1] / S, true)) return;
        seen[n] = true; q.push(n);
      });
    }
    dpl.doors.forEach(function (dd) { if (dd.slide) { dd.open = 0; dd.shut = true; } });
  });
  var near = function (x, z, r, dk) {
    var lists = dk ? [cells[dk] || []] : Object.keys(cells).map(function (k) { return cells[k]; });
    return lists.some(function (l) { return l.some(function (c) { return Math.abs(c[0] - x) < r && Math.abs(c[1] - z) < r && Math.hypot(c[0] - x, c[1] - z) < r; }); });
  };
  whole.rooms.forEach(function (rm) {
    if (rm.walk === false) return;
    if (!near((rm.x0 + rm.x1) / 2, (rm.z0 + rm.z1) / 2, Math.max(rm.x1 - rm.x0, rm.z1 - rm.z0) / 2, whole.decks ? rm.deck : null)) unreachable.push(id + ':' + rm.kind);
  });
  whole.items.forEach(function (it) {
    if (it.silent || !it.label) return;
    if (!near(it.x, it.z, 1.2, whole.decks ? it.deck : null)) unreachable.push(id + ':' + it.kind);
  });
});
check('S: no medbay, engine room, turret or cargo bay', !wrongRooms.filter(function (s) { return s.indexOf(' ') < 0; }).length);
check('M and up: a medbay, an engine room and a cargo bay; no turret position unless a turret is fitted',
      !wrongRooms.filter(function (s) { return s.indexOf(' ') >= 0; }).length, wrongRooms.join(', '));
check('a fitted turret puts one turret seat aboard every M and up', !wrongTurrets.length, wrongTurrets.join(', '));
check('S: a fitted turret is worked from the seat — no turret room', !R.shipInterior(Object.assign(ship('talon'), { turret: 'turret' })).plan.rooms.some(function (r) { return r.kind === 'turret'; }));
check('a small medbay (one bed) on an M, two beds from L', !wrongBeds.length, wrongBeds.join(', '));
check('Wren and Bollard have a co-pilot\'s seat, the Lance a gunner\'s, the Talon one seat',
      !wrongSecond.length, wrongSecond.join(', '));
check('every S cockpit carries medical supplies', !noKit.length, noKit.join(', '));
check('every room and everything labelled in it can be walked to from the airlock',
      !unreachable.length, unreachable.slice(0, 8).join(', '));
/* The second seat is optional: she still flies with nobody in it. */
check('the second seat asks nobody to be hired', ['wren', 'bollard', 'fighter'].every(function (id) {
  return Crew.crewNeeded(id, true).total === 0;
}));

console.log('--- conning towers, decks and the lift (2026-10-25) ---');
/* Astra: the Capital and Carrier have a conning tower with the bridge on
 * top and an elevator down; the stops are the bridge, the main deck and
 * airlock, the hangar (Carrier only), and a junction from which engineering
 * is reached — by tram, she chose; the other XL hulls get decks and a lift. */
var decked = ids.filter(function (id) { return !!R.shipInterior(ship(id)).plan.carZ; }).sort();
check('the five XL hulls have a lift, and nothing else does', decked.join(',') === 'capital,carrier,crawler,leviathan,meridian', decked.join(','));
/* Every L and XL hull has more than one deck (2026-11-23): the L hulls an
 * engineering flat, reached by ladder and trunk. */
var multi = ids.filter(function (id) { return !!R.shipInterior(ship(id)).plan.decks; }).sort();
check('the XL hulls have more than one deck; the Crawler an engineering flat as well', multi.join(',') === 'capital,carrier,crawler,leviathan,meridian', multi.join(','));
var cw = R.shipInterior(ship('crawler')).plan;
/* 2026-12-23, Astra: "Three decks, one of which is the reactor room and
 * below that, the crew quarters, FTL-radio room, an OPS section for
 * engineering" - and the holds under them. Her flat is deck 1 now, right
 * under the cockpit, on the lift; no junction, no tram, no stair. */
check('the Crawler\'s flat: a reactor, its control room and auxiliary machinery, deck 1 under her cockpit, on her lift',
      ['reactor', 'reactorctl', 'aux'].every(function (k) { return cw.rooms.some(function (r) { return r.deck === 'flat' && r.sub === k; }); }) &&
      cw.deckOrder.join(',') === 'bridge,flat,crew,main' && cw.deckY.junction === undefined && !cw.tram &&
      cw.doors.some(function (d) { return d.id === 'lift-flat' && d.lift; }));
var badDeck = [];
decked.forEach(function (id) {
  var p = R.shipInterior(ship(id)).plan, order = p.deckOrder;
  /* The naval decks (2026-11-23) stop at every deck the layout gives her
   * lift; the Crawler's stay as they were. */
  var want = SD.STACK[id] ? 'bridge,flat,crew,main' : p.naval ? null : 'bridge,main,junction';
  if (want && order.join(',') !== want) badDeck.push(id + ' stops ' + order.join(','));
  if (p.naval && (order[0] !== 'bridge' || order.indexOf('main') < 0 || order.length < 3)) badDeck.push(id + ' naval stops ' + order.join(','));
  if (Math.abs(p.deckY.bridge - p.deckY.main - (SD.STACK[id] ? SD.STACK[id].main : SD.TOWER[id])) > 1e-9) badDeck.push(id + ' tower');
  for (var i = 1; i < order.length; i++) if (!(p.deckY[order[i]] < p.deckY[order[i - 1]])) badDeck.push(id + ' order of floors');
  order.forEach(function (dk, hi) {
    var dp = p.decks[dk];
    if (!dp.rooms.some(function (r) { return r.kind === 'lift'; })) badDeck.push(id + ':' + dk + ' no car');
    if (!dp.doors.some(function (d) { return d.lift; })) badDeck.push(id + ':' + dk + ' no landing');
    var btn = dp.items.filter(function (it) { return it.kind === 'liftbtn'; });
    if (btn.length !== order.length - 1) badDeck.push(id + ':' + dk + ' buttons ' + btn.length);
    btn.forEach(function (b) {
      var up = order.indexOf(b.to) < hi;
      if (b.label.charAt(0) !== (up ? '▲' : '▼') || !b.aim) badDeck.push(id + ':' + dk + ' button ' + b.label);
    });
    if (dp.floorY !== p.deckY[dk]) badDeck.push(id + ':' + dk + ' floor');
  });
  /* The bridge deck is all forward of the car, every other deck all aft:
   * no deck is ever seen from another but through the lift. */
  /* The naval decks' rooms are closed compartments the length of her, so
   * this holds for her own (shipdeck.js) rooms. */
  /* 2026-12-19: but for the radio room, which is off the lobby's port wall
   * and runs aft BESIDE the car, outboard of its wall and never past its
   * aft end - so it is over nothing of the deck below, which starts there. */
  p.decks.bridge.rooms.forEach(function (r) {
    if (r.kind === 'radio') {
      if (r.z0 < p.carZ[0] - 1e-6 || r.x1 > -SD.CAR_HW - SD.SHAFT_GAP + 1e-6) badDeck.push(id + ' radio room over the lift shaft or past its aft end');
      return;
    }
    if (r.kind !== 'lift' && r.z0 < p.carZ[1] - 1e-6) badDeck.push(id + ' bridge room ' + r.kind + ' aft of the car');
  });
  order.slice(1).forEach(function (dk) {
    p.decks[dk].rooms.forEach(function (r) { if (r.kind !== 'lift' && r.kind !== 'naval' && r.z1 > p.carZ[0] + 1e-6) badDeck.push(id + ' ' + dk + ' room ' + r.kind + ' forward of the car'); });
  });
  /* The engine room is down at the junction, at the tram's far end — or,
   * on the naval decks, on her engineering deck with the tram. */
  var engs = p.rooms.filter(function (r) { return r.kind === 'engine'; });
  var nEng = p.rooms.filter(function (r) { return r.kind === 'naval' && r.sub === 'engine'; });
  if (SD.STACK[id]) {
    /* OPS, across her crew deck's passage's aft end. */
    if (engs.length !== 1 || engs[0].deck !== 'crew' || !engs[0].ops) badDeck.push(id + ' OPS');
  } else if (p.naval && !p.naval.flat) {
    if (!nEng.length || (p.tram && !nEng.every(function (r) { return r.deck === p.tram.deck; }))) badDeck.push(id + ' naval engine room');
  } else if (engs.length !== 1 || engs[0].deck !== 'junction' || !(engs[0].z1 <= p.tram.z0)) badDeck.push(id + ' engine room');
  /* A long spine, unless her hull is not there to hold one (shipdeck.js
   * planFitted, 2026-10-31: the Capital's tower stands 44 m off her
   * centreline, and a tramway straight aft from under it leaves her skin
   * at 30 m). */
  var spineFit = p.fitted && p.fitted.shortened && p.fitted.shortened.spine;
  if (p.tram && !(p.tram.z1 - p.tram.z0 >= 30) && !spineFit) badDeck.push(id + ' spine ' + (p.tram.z1 - p.tram.z0));
  if (p.tram && spineFit && !(p.tram.z1 - p.tram.z0 >= 4)) badDeck.push(id + ' fitted spine ' + (p.tram.z1 - p.tram.z0));
  if (!p.tram && !p.naval && !SD.STACK[id]) badDeck.push(id + ' no tram');
  if (!p.decks.main.items.some(function (it) { return it.kind === 'hatch'; })) badDeck.push(id + ' no hatch on the main deck');
  if (p.decks.main.rooms.some(function (r) { return r.kind === 'cockpit'; })) badDeck.push(id + ' cockpit below');
  /* Below the junction, the hangar clears it: its roof is under the
   * tramway's floor, which runs aft over the same ground. */
  if (p.deckY.hangar !== undefined && !(p.deckY.hangar + SD.HANGAR[2] < p.deckY.junction - 0.35)) badDeck.push(id + ' hangar roof');
  /* Every deck she has is a walk plan, the lift's or not. */
  (p.deckAll || order).forEach(function (dk) { if (!p.decks[dk] || p.decks[dk].floorY !== p.deckY[dk]) badDeck.push(id + ':' + dk + ' no deck plan'); });
  var d = R.shipInterior(ship(id));
  if (!d.meshes.car || !d.meshes.tram || !d.meshes.car.doors.f.length) badDeck.push(id + ' car/tram mesh');
  if (d.meshes.room.v.some(function (v) { return !v.every(isFinite); })) badDeck.push(id + ' NaN');
});
check('each deck: a car, a landing, a button per other deck (▲ up, ▼ down, picked by looking)', !badDeck.length, badDeck.slice(0, 6).join('; '));
var cp = R.shipInterior(ship('carrier')).plan;
function hangarOf(p) { return SD.roomByKind(p, 'hangar') || p.rooms.filter(function (r) { return r.kind === 'naval' && r.sub === 'hangar'; })[0]; }
check('the Carrier\'s hangar has three pads marked', cp.hangarPads.length === 3 && !!hangarOf(cp) &&
      cp.hangarPads.every(function (pd) { var b = hangarOf(cp); return cp.rooms.some(function (r) { return r.sub === 'hangar' && pd.x > r.x0 && pd.x < r.x1 && pd.z > r.z0 && pd.z < r.z1; }) || (pd.x > b.x0 && pd.x < b.x1); }));
check('only the Carrier has a hangar', decked.every(function (id) { return (id === 'carrier') === !!hangarOf(R.shipInterior(ship(id)).plan); }));
/* Looking at a button picks it, not the nearest one (walk.js aim). */
var mp = cp.decks.main, cm = { x: 0, z: (cp.carZ[0] + cp.carZ[1]) / 2 };
var bts = mp.items.filter(function (it) { return it.kind === 'liftbtn'; });
var picked = bts.every(function (b) {
  var w = Walk.start({ rooms: mp.rooms, doors: mp.doors, items: mp.items, spawn: { x: cm.x - 0.2, z: cm.z, yaw: 0 } });
  w.yaw = Math.atan2(b.x - w.x, b.z - w.z);
  var it = Walk.facing(w);
  return it === b;
});
check('in the car, the button you look at is the one E presses', picked, bts.map(function (b) { return b.label; }).join(' | '));

/* The buttons in the car are arrows: green up, red down, for the stop it
 * is at (2026-12-12, Astra). */
var badBtn = [];
decked.forEach(function (id) {
  var d = R.shipInterior(ship(id)), p = d.plan, car = d.meshes.car, n = p.deckOrder.length;
  if (!car || !car.btns || car.btns.length !== n) { badBtn.push(id + ' sets'); return; }
  p.deckOrder.forEach(function (dk, hi) {
    var bm = car.btns[hi], up = 0, down = 0;
    (bm.c || []).forEach(function (c) { if (c === SD.LIFT_UP) up++; else if (c === SD.LIFT_DOWN) down++; });
    if (up !== hi || down !== n - 1 - hi) badBtn.push(id + ':' + dk + ' ' + up + ' up ' + down + ' down');
    /* an up arrow's point is its highest vertex, a down arrow's its lowest */
    bm.f.forEach(function (f, k) {
      if (bm.c[k] !== SD.LIFT_UP && bm.c[k] !== SD.LIFT_DOWN) return;   // the placards' letters
      var ys = f.map(function (i) { return bm.v[i][1]; }).sort(function (a, b) { return a - b; });
      var pointsUp = ys[1] - ys[0] < 1e-9;
      if (pointsUp !== (bm.c[k] === SD.LIFT_UP)) badBtn.push(id + ':' + dk + ' arrow ' + k + ' points the wrong way');
    });
    if (SD.liftBtnSet(p, p.deckY[dk]) !== hi) badBtn.push(id + ':' + dk + ' set picked');
  });
});
check('the car\'s buttons are arrows: green up, red down, for the deck it is at', badBtn.length === 0, badBtn.slice(0, 4).join('; '));

/* ...and each has its placard (2026-12-12, Astra: small signage by every
 * control): over it the deck it goes to, under it UP or DOWN, every
 * letter on the panel's face and inside the panel, none on the next
 * button's. */
var badTag = [], badInk = [], ups = {}, downs = {};
decked.forEach(function (id) {
  var d = R.shipInterior(ship(id)), p = d.plan, car = d.meshes.car, n = p.deckOrder.length;
  if (!car || !car.btns) return;
  var bs = Math.min(0.4, (1.9 - 0.7) / Math.max(1, n - 2));
  p.deckOrder.forEach(function (dk, hi) {
    /* Under each arrow, which of UP and DOWN is lettered there is told by
     * how much lettering it takes: the colour no longer says (below). */
    var bm = car.btns[hi], under = [], over = [], z0 = p.carZ[0] + 0.35;
    for (var i = 0; i < n - 1; i++) { under.push(0); over.push(0); }
    bm.f.forEach(function (f, k) {
      var c = bm.c[k];
      if (c === SD.LIFT_UP || c === SD.LIFT_DOWN) return;
      if (c !== SD.LIFT_TAG) { badInk.push(id + ':' + dk + ' ' + c); return; }
      var my = 0, mz = 0;
      f.forEach(function (i) {
        var v = bm.v[i];
        my += v[1] / f.length; mz += v[2] / f.length;
        if (v[1] < 1.0 || v[1] > 1.5) badTag.push(id + ':' + dk + ' letter off the panel at y ' + v[1].toFixed(2));
      });
      (my < 1.25 ? under : over)[Math.max(0, Math.min(n - 2, Math.round((mz - z0) / bs)))]++;
    });
    under.forEach(function (c, i) { (i < hi ? ups : downs)[c] = 1; });
    if (over.some(function (c) { return !c; })) badTag.push(id + ':' + dk + ' no deck names');
  });
});
var upN = Object.keys(ups).map(Number), downN = Object.keys(downs).map(Number);
if (upN.length !== 1 || downN.length !== 1 || !(upN[0] > 0 && downN[0] > upN[0])) badTag.push('UP takes ' + upN + ' faces, DOWN ' + downN);
check('every lift button has its placard: the deck over it, UP or DOWN under it', badTag.length === 0, badTag.slice(0, 4).join('; '));
/* 2026-12-24: green and red are for the buttons, not the words, and red
 * words mean a thing you cannot use. */
check('green and red are the arrows\' alone: every word on the panel is the same plain white', badInk.length === 0, badInk.slice(0, 4).join('; '));

console.log('--- two abreast (2026-11-22) ---');
/* Astra: "the player doesn't have to be centered in every ship; some of
 * the bigger ones can have two seats, like an airplane." The cockpit fit
 * that seats you on the left of two (Render.cabinOf, L/XL fit B) moves the
 * helm there on the deck too, puts the co-pilot's chair across the aisle,
 * and stands you up behind your own seat. Every other fit keeps the one
 * centre seat. */
var abreastBad = [], centreBad = [], aisleBad = [], eBad = [], meshBad = [];
ids.forEach(function (id) {
  [0, 1, 2].forEach(function (look) {
    var s = ship(id); s.cockpitLook = look;
    var spec = R.cockpitSpec(s), d = R.shipInterior(s), p = d.plan;
    var sx = spec.seat ? spec.seat.x : 0;
    var helm = p.items.filter(function (i) { return i.kind === 'seat'; });
    var cop = p.items.filter(function (i) { return i.kind === 'copilot'; });
    var tag = id + ' ' + 'ABC'[look];
    if (helm.length !== 1) { abreastBad.push(tag + ' ' + helm.length + ' helm seats'); return; }
    if (Math.abs(sx) > 0.05) {
      /* Your seat where the seat view puts your eye; its twin mirrored. */
      if (Math.abs(helm[0].x - sx) > 1e-6) abreastBad.push(tag + ' helm at ' + helm[0].x + ', eye at ' + sx);
      if (cop.length !== 1 || !cop[0].abreast || Math.abs(cop[0].x + sx) > 1e-6) abreastBad.push(tag + ' no twin chair');
      if (Math.abs(p.spawn.x - sx) > 1e-6) abreastBad.push(tag + ' stand up at ' + p.spawn.x);
      /* Side by side and clear of each other - a flight deck's pair, with
       * the pedestal between them and the way out behind, so no aisle is
       * asked for - and neither in a side console. */
      var lo = helm[0].x < cop[0].x ? helm[0] : cop[0], hi = lo === helm[0] ? cop[0] : helm[0];
      if (!(hi.counter[0] - lo.counter[2] > 0.1)) aisleBad.push(tag + ' chairs ' + (hi.counter[0] - lo.counter[2]).toFixed(2) + ' m apart');
      var cx = d.geom.consoleX;
      [helm[0], cop[0]].forEach(function (it) {
        if (it.counter[0] < -cx || it.counter[2] > cx) aisleBad.push(tag + ' ' + it.kind + ' in a console');
      });
      /* Both chairs drawn: yours while you are out of it, the twin always. */
      var xs = function (m) { var lo = Infinity, hi = -Infinity; m.v.forEach(function (v) { lo = Math.min(lo, v[0]); hi = Math.max(hi, v[0]); }); return [lo, hi]; };
      var sm = xs(d.meshes.seat), fm = xs(d.meshes.fittings);
      if (!(sm[0] >= sx - 0.27 && sm[1] <= sx + 0.27)) meshBad.push(tag + ' your chair drawn at ' + sm.map(function (v) { return v.toFixed(2); }));
      if (!(fm[1] >= -sx + 0.25)) meshBad.push(tag + ' no twin drawn');
    } else {
      if (Math.abs(helm[0].x) > 1e-9 || Math.abs(p.spawn.x) > 1e-9) centreBad.push(tag + ' helm moved off centre');
      if (cop.some(function (c) { return c.abreast; })) centreBad.push(tag + ' a twin chair it should not have');
    }
    /* Standing up, facing forward, E takes YOUR seat, not the co-pilot's. */
    var bp = p.decks ? p.decks.bridge : p;
    var near = Walk.facing(Walk.start({ rooms: bp.rooms, doors: bp.doors, items: bp.items, spawn: { x: p.spawn.x, z: p.bay !== undefined ? p.bay : p.spawn.z, yaw: 0 } }));
    if (!near || near.kind !== 'seat') eBad.push(tag + ' faces ' + (near && near.kind));
  });
});
var abreastN = ids.filter(function (id) { var s = ship(id); s.cockpitLook = 1; var sp = R.cockpitSpec(s); return sp.seat && Math.abs(sp.seat.x) > 0.05; });
check('on a two-abreast fit, the helm is where the seat view puts your eye, with its twin across the aisle',
      !abreastBad.length && abreastN.length > 0, abreastBad.slice(0, 5).join('; ') || abreastN.length + ' hulls: ' + abreastN.join(', '));
check('every other fit keeps the one centre seat', !centreBad.length, centreBad.slice(0, 5).join('; '));
check('the two chairs stand clear of each other, and neither in a side console', !aisleBad.length, aisleBad.slice(0, 5).join('; '));
check('both chairs are drawn where they stand', !meshBad.length, meshBad.slice(0, 5).join('; '));
check('stood up behind your own seat, facing forward, E takes it', !eBad.length, eBad.slice(0, 5).join('; '));
/* Every room still reachable, walking from where you stand up now: the
 * whole ship on a one-deck hull, the bridge deck (where the helm is) on a
 * decked one - its other decks are reached by the lift, as before. */
var cutAbreast = [];
abreastN.forEach(function (id) {
  var s = ship(id); s.cockpitLook = 1;
  var whole = R.shipInterior(s).plan, p = whole.decks ? whole.decks.bridge : whole;
  var has = fill(p, whole.spawn);
  p.rooms.forEach(function (r) {
    var ok = false;
    for (var x = r.x0 + 0.35; x < r.x1 - 0.3 && !ok; x += 0.05)
      for (var z = r.z0 + 0.35; z < r.z1 - 0.3 && !ok; z += 0.05) if (has(x, z)) ok = true;
    if (!ok && !(r.id === 'platform-aft' || (r.kind === 'engine' && r.deck === 'junction'))) cutAbreast.push(id + ':' + r.kind);
  });
  p.doors.forEach(function (d) { if (d.slide) { d.open = 0; d.shut = true; } });
});
check('with the helm moved, every room is still reachable', !cutAbreast.length, cutAbreast.slice(0, 6).join(', '));
console.log('--- life support (2026-11-09) ---');
/* Astra: "build ship's life support into the game, including adding a
 * life support room with a console which can be used to repair the ship's
 * systems, as well as displaying the health of each", and for the small
 * ones "a small crouch-height service crawlspace aft of the seat on every
 * S hull, holding the console". */
var lsCount = [], lsRoom = [], lsFace = [], lsS = [], lsHull = [], lsMesh = [];
ids.forEach(function (id) {
  var shp = ship(id), d = R.shipInterior(shp), p = d.plan, size = Combat.HULLS[id].size;
  /* A reactor-block hull has no life support room yet: where it goes beside
   * the block is undecided (integration 2026-12-08, shipdeck.js stbdNeed). */
  if (p.block) return;
  var its = p.items.filter(function (it) { return it.kind === 'lifesupport'; });
  if (its.length !== 1) { lsCount.push(id + ' ' + its.length); return; }
  var it = its[0], rooms = p.rooms.filter(function (r) { return r.kind === 'lifesupport'; });
  var dr = SD.doorById(p, 'lifesupport');
  if (it.label !== 'Life support console' || !it.counter || Math.abs(it.yaw - Math.PI) > 1e-9) lsCount.push(id + ' console ' + it.label);
  if (!rooms.length || !dr || !dr.slide) { lsRoom.push(id + ' no room/door'); return; }
  var home = SD.roomById(p, p.life.room);
  /* The console is in its room, against the aft wall. */
  if (!(it.x > home.x0 && it.x < home.x1 && it.z > home.z0 && it.z < home.z1) || Math.abs(it.counter[1] - home.z0) > 1e-9) lsRoom.push(id + ' console not on its aft wall');
  if (size === 'S') {
    if (!rooms.every(function (r) { return r.low && r.label === 'Service crawlspace'; }) || !dr.low || !dr.hatch || dr.label !== 'Service crawlspace' || dr.a !== 'cockpit')
      lsS.push(id + ' not a crawlspace through the cockpit');
    var hgt = home.y1 - home.y0;
    if (!(hgt < Walk.EYE && hgt > Walk.CROUCH_EYE + 0.15)) lsS.push(id + ' deckhead ' + hgt.toFixed(2));
    /* Aft of the seat, on the cockpit's floor. */
    if (!(dr.z1 < SD.SEAT[1])) lsS.push(id + ' hatch not aft of the seat ' + dr.z1.toFixed(2));
    var rise = p.raised ? p.raised.rise : 0;
    if (Math.abs(SD.floorAt(p, (home.x0 + home.x1) / 2, (home.z0 + home.z1) / 2) - rise) > 1e-9 ||
        Math.abs(SD.floorAt(p, (dr.wall[0] + dr.wall[1]) / 2, dr.zc) - rise) > 1e-9) lsS.push(id + ' not on the cockpit floor');
    if (Math.abs(home.y0 - rise) > 1e-9) lsS.push(id + ' y0');
  } else {
    /* Or, on a hull whose own rooms are hosted in her decks (shipdeck.js
     * HOSTED, 2026-12-21), off one of the band's starboard passageways. */
    /* Or her crew deck's passage, on the Crawler (shipdeck.js STACK,
     * 2026-12-23: "the crew quarters, FTL-radio room, an OPS section"). */
    var stacked = !!SD.STACK[id];
    var offPass = dr.a === 'passage' || (home.hosted && /^nv-passage/.test(dr.a)) || (stacked && dr.a === 'crew-passage');
    if (rooms.length !== 1 || home.low || home.label !== 'Life support' || dr.label !== 'Life support door' || !offPass || home.side !== 1)
      lsRoom.push(id + ' not a room off the passage to starboard');
    if (p.decks && home.deck !== (stacked ? 'crew' : 'main')) lsRoom.push(id + ' on the ' + home.deck + ' deck');
  }
  /* In front of it, facing aft (crouched in a crawlspace), E is it. */
  var dp = p.decks ? p.decks[it.deck] : p;
  var w = Walk.start({ rooms: dp.rooms, doors: dp.doors, items: dp.items, spawn: { x: it.x, z: it.counter[3] + 0.4, yaw: Math.PI } });
  w.crouch = home.low ? 1 : 0;
  if (!Walk.standable(dp, w.x, w.z, home.low)) lsFace.push(id + ' cannot stand in front of it');
  var f = Walk.facing(w);
  if (f !== it) lsFace.push(id + ' faces ' + (f && f.kind));
  /* Its screen faces the one working it: left is +x, the face toward +z
   * and up. */
  var fy = (p.decks ? p.deckY.main : p.floorY) + (it.floorDy || 0);
  var sc = SD.lifeSupportScreen(it, fy);
  var ok = sc.every(function (q) { return q.every(isFinite); }) && sc[0][0] > sc[1][0] && sc[0][1] > sc[3][1] && sc[0][2] < sc[3][2];
  if (!ok) lsFace.push(id + ' screen');
  /* Inside her hull, from its own floor to its deckhead. */
  var fitr = R.hullFitter(shp);
  if (fitr) rooms.forEach(function (rm) {
    var y0 = fy - (it.floorDy || 0) + (rm.y0 || 0), out = 0;
    for (var x = rm.x0 + 0.1; x <= rm.x1 - 0.1 + 1e-9; x += 0.2)
      for (var z = rm.z0 + 0.1; z <= rm.z1 - 0.1 + 1e-9; z += 0.25)
        [y0 + 0.1, y0 + (rm.y1 - (rm.y0 || 0)) - 0.1].forEach(function (y) { if (!fitr.inside(x, y, z)) out++; });
    if (out) lsHull.push(id + ' ' + rm.id + ' ' + out + ' samples out');
  });
  if (!d.meshes.leaves.lifesupport || d.meshes.leaves.lifesupport.length !== 2) lsMesh.push(id + ' leaves');
  if (d.meshes.room.v.some(function (v) { return !v.every(isFinite); })) lsMesh.push(id + ' NaN');
});
check('every hull has exactly one life support console, facing into its room', !lsCount.length, lsCount.join(', '));
check('M and up: a Life support room off the passage to starboard, its own sliding door, on the main deck of a decked hull (the Crawler\'s crew deck)', !lsRoom.length, lsRoom.join(', '));
check('S: a service crawlspace through a hatch in the cockpit, aft of the seat, on the cockpit floor, its deckhead between a crouched eye and a standing one',
      !lsS.length, lsS.join(', '));
check('in front of the console, E is the console; and its screen faces whoever works it', !lsFace.length, lsFace.join(', '));
check('every life support room is inside her hull, floor to deckhead', !lsHull.length, lsHull.join(', '));
check('its door has its leaves, and its meshes are finite', !lsMesh.length, lsMesh.join(', '));
check('and from her airlock its console can be walked to (crouching, on an S hull)',
      !unreachable.some(function (u) { return /:(lifesupport)$/.test(u); }), unreachable.filter(function (u) { return /lifesupport/.test(u); }).join(', '));

/* THE RADIO ROOM (2026-12-19). Astra: "an instrument you interact with on
 * the top deck"; "make sure it is a reachable room on all models". One room,
 * one FTL radio in it, on every hull: off the lift lobby on the bridge deck
 * of a hull that has a lift, the last room down the starboard wall of the
 * passage on every other. The sizes below are the ones measured against
 * the real fitter over all 23 hulls that day
 * (docs/superpowers/specs/2026-12-19-ftl-radio-design.md); what these
 * checks cannot see is whether the room reads as a radio room - that is
 * looked at, hull by hull. */
console.log('--- the radio room ---');
var LIFT = { capital: 1, carrier: 1, meridian: 1, leviathan: 1, crawler: 1 };
var RW = { S: 1.3, M: 1.6, L: 2.0, XL: 2.2 }, RL = { S: 1.8, M: 1.8, L: 2.0, XL: 2.2 };
function radioOf(shp) {
  var d = R.shipInterior(shp), p = d.plan;
  var rooms = p.rooms.filter(function (r) { return r.kind === 'radio'; });
  /* The deck it is on: the bridge deck of a lift hull, the main deck of a
   * hull whose only other deck is an engineering flat. */
  return { d: d, p: p, bp: p.decks ? p.decks[rooms.length ? rooms[0].deck : 'bridge'] : p,
           its: p.items.filter(function (i) { return i.kind === 'radio'; }),
           rooms: rooms, dr: SD.doorById(p, 'radio') };
}
function radioFaults(shp, tag) {
  var o = radioOf(shp), out = [];
  if (o.its.length !== 1 || o.rooms.length !== 1 || !o.dr || !o.dr.slide) return [tag + ' has ' + o.its.length + ' consoles, ' + o.rooms.length + ' rooms'];
  var it = o.its[0];
  /* From where you stand up out of the seat; on a deck the seat is not on
   * (the Crawler's crew deck), from that deck's lift car, which the seat's
   * deck reaches by its own lift (checked above, deck by deck). */
  var lc = o.bp !== o.p && o.bp.floorY !== o.p.floorY ? o.bp.rooms.filter(function (r) { return r.kind === 'lift'; })[0] : null;
  var has = fill(o.bp, lc ? { x: 0, z: (lc.z0 + lc.z1) / 2 } : o.p.spawn, true);
  /* The fill's grid is 20 cm on a hull with naval compartments (the
   * reactor block), so one point 5 cm clear of the desk can fall in a cell
   * that is not: any of the floor in front of the desk will do, and the
   * exact place E is pressed from is asked of the walker itself. */
  var rr = o.rooms[0], got = false;
  for (var gx = rr.x0 + 0.3; gx <= rr.x1 - 0.3 + 1e-9; gx += 0.05)
    for (var gz = it.counter[3] + 0.3; gz <= rr.z1 - 0.3 + 1e-9; gz += 0.05) if (has(gx, gz)) got = true;
  if (!got) out.push(tag + ' cut off');
  /* And the floor a body works the set from, not only the room: the flood
   * reaching some corner of it and the one point at the set being
   * standable did not, together, say the two were joined. (2026-12-21,
   * the merge's review: this branch's check, which the merge had dropped
   * for the one above; both are kept.) */
  var stood = false;
  for (var sz = it.counter[3] + 0.3; sz <= it.counter[3] + 0.75 && !stood; sz += 0.05)
    for (var sx = it.x - 0.2; sx <= it.x + 0.2 + 1e-9 && !stood; sx += 0.05) stood = has(sx, sz);
  if (!stood) out.push(tag + ' cannot reach the set');
  if (!Walk.standable(o.bp, it.x, it.counter[3] + 0.4, false)) out.push(tag + ' cannot stand at the set');
  o.bp.doors.forEach(function (d0) { if (d0.slide) { d0.open = 0; d0.shut = true; } });
  var w = Walk.start({ rooms: o.bp.rooms, doors: o.bp.doors, items: o.bp.items, spawn: { x: it.x, z: it.counter[3] + 0.4, yaw: Math.PI } });
  if (Walk.facing(w) !== it) out.push(tag + ' E is not the radio');
  return out;
}
var rdOne = [], rdPlace = [], rdSize = [], rdHull = [], rdCost = [], rdMesh = [];
ids.forEach(function (id) {
  var shp = ship(id), o = radioOf(shp), p = o.p, size = Combat.HULLS[id].size;
  rdOne = rdOne.concat(radioFaults(shp, id));
  if (o.rooms.length !== 1 || o.its.length !== 1) return;
  var rr = o.rooms[0], it = o.its[0], pas = p.rooms[1];
  if (it.label !== 'FTL radio' || rr.label !== 'Radio room' || !p.radio || p.radio.room !== 'radio' || p.radio.console !== it) rdOne.push(id + ' names');
  if (SD.STACK[id]) {
    /* Her crew deck's, to port, off its passage (2026-12-23). */
    if (rr.deck !== 'crew' || rr.side !== -1 || o.dr.a !== 'crew-passage') rdPlace.push(id + ' not off the crew passage to port');
  } else if (LIFT[id]) {
    if (rr.deck !== 'bridge' || rr.side !== -1 || o.dr.a !== 'lobby') rdPlace.push(id + ' not off the lobby to port');
  } else {
    if (rr.side !== 1 || o.dr.a !== 'passage' || rr.low || (p.decks && rr.deck !== 'main')) rdPlace.push(id + ' not off the passage to starboard');
    /* But for the fleet room (2026-12-24), which goes in after everything a
     * ship already had and so stands aft of the radio's. */
    p.rooms.forEach(function (q) {
      if (q !== rr && q.kind !== 'fleet' && q.deck === rr.deck && q.x0 >= pas.x1 - 1e-9 && q.z1 > pas.z0 && rr.z1 > q.z0 - 0.3 - SD.WALL_T + 1e-9) rdPlace.push(id + ' not aft of ' + q.id);
    });
  }
  var wd = rr.x1 - rr.x0, ln = rr.z1 - rr.z0;
  if (Math.abs(ln - RL[size]) > 1e-9 || wd > RW[size] + 1e-9 || wd < 1.1 - 1e-9) rdSize.push(id + ' ' + wd.toFixed(2) + 'x' + ln.toFixed(2));
  var fitr = R.hullFitter(shp), fy = p.decks ? p.deckY[rr.deck] : p.floorY, outN = 0;
  if (fitr) for (var x = rr.x0 + 0.1; x <= rr.x1 - 0.1 + 1e-9; x += 0.2)
    for (var z = rr.z0 + 0.1; z <= rr.z1 - 0.1 + 1e-9; z += 0.25)
      [fy + 0.1, fy + SD.RADIO_H - 0.1].forEach(function (y) { if (!fitr.inside(x, y, z)) outN++; });
  if (outN) rdHull.push(id + ' ' + outN + ' samples out');
  var f = p.fitted || { omitted: [], misfit: [] };
  if (f.omitted.length || f.misfit.length) rdCost.push(id + ' lost ' + f.omitted.concat(f.misfit).join('+'));
  if (size !== 'S' && !p.rooms.some(function (q) { return q.kind === 'cargo'; })) rdCost.push(id + ' has no hold');
  var lv = o.d.meshes.leaves.radio;
  if (!lv || lv.length !== 2) rdMesh.push(id + ' leaves');
  if (o.d.meshes.room.v.some(function (v) { return !v.every(isFinite); })) rdMesh.push(id + ' NaN');
  /* Drawn where the plan says, at her own deck's height: a shell and a console are at least 24 corners.
   * Counted from the room's own walls outboard, not 2 cm inboard of them:
   * the frame of a door cut in the passage wall ends on the room's inboard
   * wall, and with nothing of the room drawn at all those corners alone
   * passed this on 18 hulls. (2026-12-21: both radio branches found that;
   * this one also asks for the outboard wall and the desk by name, below.) */
  var xi0 = rr.side < 0 ? rr.x0 - 0.02 : rr.x0 + 0.02, xi1 = rr.side < 0 ? rr.x1 - 0.02 : rr.x1 + 0.02;
  var inBox = o.d.meshes.room.v.filter(function (v) {
    return v[0] > xi0 && v[0] < xi1 && v[2] > rr.z0 - 0.02 && v[2] < rr.z1 + 0.02 && v[1] > fy - 0.02 && v[1] < fy + SD.RADIO_H + 0.02;
  }).length;
  if (inBox < 24) rdMesh.push(id + ' only ' + inBox + ' corners in the room');
  /* The doorway's own frame is some of those, so the count alone passed
   * on 18 hulls with no room drawn: the wall across from the door and the
   * top of the desk are asked for by name. */
  var outb = rr.side > 0 ? rr.x1 : rr.x0;
  function inRoom(v) { return v[0] > rr.x0 - 0.02 && v[0] < rr.x1 + 0.02 && v[2] > rr.z0 - 0.02 && v[2] < rr.z1 + 0.02 && v[1] > fy - 0.02 && v[1] < fy + SD.RADIO_H + 0.02; }
  if (o.d.meshes.room.v.filter(function (v) { return inRoom(v) && Math.abs(v[0] - outb) < 0.02; }).length < 4) rdMesh.push(id + ' no outboard wall');
  if (o.d.meshes.room.v.filter(function (v) { return inRoom(v) && Math.abs(v[1] - (fy + it.desk)) < 0.005 && v[2] < it.counter[3] + 0.01; }).length < 4) rdMesh.push(id + ' no desk');
});
check('every hull has one radio room, one FTL radio in it, reached on foot from the seat, and E there is the radio', !rdOne.length, rdOne.join(', '));
check('lift hulls: off the lobby to port on the bridge deck; the Crawler: off her crew deck\'s passage to port; every other hull: last down the starboard wall of the passage', !rdPlace.length, rdPlace.join(', '));
check('sized for her class, and never fitted narrower than 1.1 m', !rdSize.length, rdSize.join(', '));
check('every radio room is inside her hull, floor to deckhead', !rdHull.length, rdHull.join(', '));
check('and it cost no hull a room', !rdCost.length, rdCost.join(', '));
check('its door has its leaves, its meshes are finite, and it is drawn in its own room at its own deck', !rdMesh.length, rdMesh.join(', '));
/* The Capital's and the Carrier's lobby and bridge are glazed: not where the radio room now stands. */
var rdGlass = [];
['capital', 'carrier'].forEach(function (id) {
  var o = radioOf(ship(id)), rr = o.rooms[0], P = o.d.meshes.portals, fy = o.p.deckY.bridge;
  if (!rr) { rdGlass.push(id + ' no room'); return; }
  P.f.forEach(function (f) {
    var xs = f.map(function (i) { return P.v[i][0]; }), zs = f.map(function (i) { return P.v[i][2]; }), ys = f.map(function (i) { return P.v[i][1]; });
    var hit = Math.min.apply(null, xs) < rr.x1 + SD.WALL_T + 0.05 && Math.max.apply(null, xs) > rr.x0 &&
              Math.min.apply(null, zs) < rr.z1 + 0.6 && Math.max.apply(null, zs) > rr.z0 &&
              Math.min.apply(null, ys) < fy + SD.RADIO_H && Math.max.apply(null, ys) > fy;
    if (hit) rdGlass.push(id);
  });
});
check('no window of a glazed bridge looks into the radio room\'s wall', !rdGlass.length, rdGlass.slice(0, 2).join(', '));
/* Review focus 1: not the default of her hull. */
var rdVar = [];
ids.forEach(function (id) {
  [{ turret: 'turret' }, { bornId: id + '-2' }, { bornId: id + '-3' }, { blockVariant: 'A' }, { blockVariant: 'B' }].forEach(function (v, i) {
    rdVar = rdVar.concat(radioFaults(Object.assign(ship(id), v), id + '#' + i));
  });
});
check('with a turret fitted, another ship of her class, or either reactor-block layout, she still has it and it is still reached', !rdVar.length, rdVar.slice(0, 8).join(', '));
/* Review focus 2: no hull to fit to. */
var rdBare = [];
['S', 'M', 'L', 'XL'].forEach(function (sz) {
  var pb = SD.plan(t.geom, { hullId: 'talon', size: sz, key: 'x' });
  if (pb.rooms.filter(function (r) { return r.kind === 'radio'; }).length !== 1 || !pb.radio) rdBare.push(sz);
});
check('a plan made with no hull to fit to still has its radio room', !rdBare.length, rdBare.join(', '));

/* The walker: upright, the hatch refuses you and says why; crouched, in
 * you go, and in there you stay down until you are out. */
var tw = R.shipInterior(ship('talon')).plan, th = SD.doorById(tw, 'lifesupport');
tw.doors.forEach(function (d0) { if (d0.slide) { d0.open = 1; d0.shut = false; } });
var side = th.side, wx = side * (tw.rooms[0].x1 - 0.32);
var wk = Walk.start({ rooms: tw.rooms, doors: tw.doors, items: tw.items, spawn: { x: wx, z: th.zc, yaw: side * Math.PI / 2 } });
for (var st1 = 0; st1 < 60; st1++) Walk.step(wk, { w: true }, 1 / 30);
check('upright, the hatch is a wall, and the walker is told to crouch', Math.abs(wk.x - wx) < 0.05 && wk.needCrouch === true,
      'x ' + wk.x.toFixed(2) + ' needCrouch ' + wk.needCrouch);
for (st1 = 0; st1 < 90; st1++) Walk.step(wk, { w: true, crouch: true }, 1 / 30);
var inCrawl = tw.rooms.some(function (r) { return r.low && wk.x > r.x0 && wk.x < r.x1 && wk.z > r.z0 && wk.z < r.z1; });
check('crouched, through it into the crawlspace', inCrawl, 'x ' + wk.x.toFixed(2) + ' z ' + wk.z.toFixed(2));
for (st1 = 0; st1 < 30; st1++) Walk.step(wk, {}, 1 / 30);
check('and let go of crouch in there, you stay down', wk.crouch === 1 && wk.low === true, 'crouch ' + wk.crouch);
tw.doors.forEach(function (d0) { if (d0.slide) { d0.open = 0; d0.shut = true; } });
check('nobody who cannot crouch goes in: a low place is not ground to a walker standing up', !tw.rooms.some(function (r) {
  return r.low && Walk.standable(tw, (r.x0 + r.x1) / 2, (r.z0 + r.z1) / 2);
}));

console.log('--- what holds the screens up (2026-11-09) ---');
/* Astra, of the overhead screen: "screen floating in mid air, there's
 * nothing connecting this monitor to the wall". Every arm of every
 * screen's mount, followed from the housing toward its end, meets the
 * room's own wall or deckhead there (a ray along it hits a face of the
 * room within 3 cm of its end) and meets no glass first. */
var floating = [], noArms = [], mountMiss = [];
ids.forEach(function (id) {
  var d = R.shipInterior(ship(id)), mts = d.meshes.mounts || [];
  ['overhead', 'rear-left', 'rear-right'].forEach(function (mid) {
    var mt = mts.filter(function (q) { return q.id === mid; })[0];
    if (!mt) { mountMiss.push(id + ' ' + mid); return; }
    if (mid === 'overhead' ? mt.arms.length < 2 : mt.arms.length < 1) noArms.push(id + ' ' + mid + ' ' + mt.arms.length);
    mt.arms.forEach(function (a) {
      var dir = [a.to[0] - a.from[0], a.to[1] - a.from[1], a.to[2] - a.from[2]];
      var L = Math.sqrt(dir[0] * dir[0] + dir[1] * dir[1] + dir[2] * dir[2]);
      dir = dir.map(function (v) { return v / L; });
      var hit = Infinity, glass = Infinity, m = d.meshes.room, pm = d.meshes.portals;
      for (var i = 0; i < m.f.length; i++) hit = Math.min(hit, rayTri(a.from, dir, m.v[m.f[i][0]], m.v[m.f[i][1]], m.v[m.f[i][2]]));
      for (i = 0; i < pm.f.length; i++) glass = Math.min(glass, rayTri(a.from, dir, pm.v[pm.f[i][0]], pm.v[pm.f[i][1]], pm.v[pm.f[i][2]]));
      if (!(Math.abs(hit - L) < 0.03) || glass < hit) floating.push(id + ' ' + mid + ' ' + a.surface + ' arm ' + L.toFixed(2) + ' m, room at ' + (isFinite(hit) ? hit.toFixed(2) : 'none') + (glass < hit ? ', glass first' : ''));
    });
  });
});
check('every hull: the overhead and both rear screens have mounts', !mountMiss.length, mountMiss.join(', '));
check('the overhead screen hangs on two arms, each rear screen on at least one', !noArms.length, noArms.join(', '));
check('and every arm reaches solid wall or deckhead, never glass', !floating.length, floating.slice(0, 6).join('; '));

console.log('--- the bridge bulkhead is drawn once (2026-12-16) ---');
/* Astra: a z-fight on a bulkhead just outside the Bollard's airlock. Her
 * cockpit's stair is all landing (stepZ on doorZ), and its soffit stood in
 * the bridge bulkhead's cockpit face, a wall-coloured band over the bulk-
 * coloured face. On every hull: in the plane of that face, no two faces of
 * different colours overlap by more than a sliver. Faces only; the lit trim
 * round the door stands 4 mm proud of it on purpose. */
(function () {
  function faces(m) {
    var out = [];
    (m && m.f || []).forEach(function (f, i) {
      for (var k = 1; k + 1 < f.length; k++) out.push({ p: [m.v[f[0]], m.v[f[k]], m.v[f[k + 1]]], c: String(m.c ? m.c[i] : '') });
    });
    return out;
  }
  function overlap(A, B) {
    /* Separating axes in (x, y): both are triangles in one z plane. */
    var P = [A.p, B.p];
    for (var pi = 0; pi < 2; pi++) for (var e = 0; e < 3; e++) {
      var p0 = P[pi][e], p1 = P[pi][(e + 1) % 3], nx = p1[1] - p0[1], ny = p0[0] - p1[0], nl = Math.hypot(nx, ny);
      if (nl < 1e-9) return false;
      nx /= nl; ny /= nl;
      var a = A.p.map(function (q) { return q[0] * nx + q[1] * ny; }), b = B.p.map(function (q) { return q[0] * nx + q[1] * ny; });
      if (Math.max.apply(null, a) <= Math.min.apply(null, b) + 0.002 || Math.max.apply(null, b) <= Math.min.apply(null, a) + 0.002) return false;
    }
    return true;
  }
  var twice = [], looked = 0;
  ids.forEach(function (id) {
    var d = R.shipInterior(ship(id)), p = d && d.plan, dB = p && SD.doorById(p, 'bridge');
    if (!dB || !dB.wall || !d.meshes || !d.meshes.room) return;
    looked++;
    /* The cockpit face, wherever the deck's mesh put it (the room is one
     * mesh by now, any raise already applied). */
    var z = dB.wall[1];
    var inPlane = faces(d.meshes.room).filter(function (T) {
      return T.p.every(function (v) { return Math.abs(v[2] - z) < 0.001; });
    });
    for (var i = 0; i < inPlane.length; i++) for (var j = i + 1; j < inPlane.length; j++) {
      if (inPlane[i].c === inPlane[j].c || !overlap(inPlane[i], inPlane[j])) continue;
      twice.push(id + ' ' + inPlane[i].c + '/' + inPlane[j].c);
      i = inPlane.length; break;
    }
  });
  check('every hull\'s bridge bulkhead face is one colour wherever it is drawn', looked > 10 && !twice.length,
        looked + ' hulls' + (twice.length ? ': ' + twice.join(', ') : ''));
})();

/* ---- every compartment is marked (2026-12-21) -------------------------
 * Astra, on the Capital: "there are no markings for rooms". Every naval
 * room you can walk into - not a passageway - is named: over a door into
 * it, or, below the damage-control deck where its bulkheads have none, on
 * its own bulkheads inside (shipdeck.js navalPlacards). */
(function () {
  console.log('--- every compartment is marked ---');
  var bare = [], counts = [];
  ids.forEach(function (id) {
    var p = R.shipInterior(ship(id)).plan, decks = p.decks || { main: p }, signed = null, n = 0;
    for (var k in decks) if (decks[k].naval && decks[k].naval.placards) signed = decks[k].naval.placards;
    for (var k2 in decks) {
      decks[k2].rooms.forEach(function (r) {
        if (r.kind !== 'naval' || /^(passage|cross|lobby|tramway)$/.test(r.sub)) return;
        n++;
        if (!signed || !signed[r.id]) bare.push(id + ' ' + k2 + ' ' + r.label);
      });
    }
    if (n) counts.push(id + ' ' + n);
  });
  check('every naval room is named, over its door or on its bulkhead', !bare.length,
        bare.length ? bare.slice(0, 6).join('; ') + (bare.length > 6 ? ' ... ' + bare.length : '') : counts.join(', '));
})();

console.log('--- a fault\'s mark on the wall (faults.js, 2026-12-30) ---');
/* Damage with a place has to be SEEN at that place, or the walk-round is a
 * hunt for a floating label. This holds where the mark is; what it looks
 * like was looked at (tests are blind to that). */
(function () {
  var Faults = require('../src/faults.js'), SS = global.ShipSystems || require('../src/systems.js');
  function seeded(n) { var a = n >>> 0 || 1; return function () { a = (a + 0x6D2B79F5) >>> 0; var t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
  var KINDS = ['strike', 'hit', 'wear', 'breach'];
  var offWall = 0, outside = 0, placed = 0, noMark = 0, badY = 0;
  ['talon', 'dart', 'fighter', 'crawler', 'carrier'].forEach(function (hullId, hi) {
    var d = R.shipInterior({ hullId: hullId }), plan = d.plan, rnd = seeded(41 + hi);
    SS.SYSTEMS.forEach(function (sys, si) {
      for (var k = 0; k < 4; k++) {
        var at = Faults.place(plan, sys.id, rnd);
        var f = { id: sys.id + '-' + k, sys: sys.id, loss: 0.2, loss0: 0.2, kind: KINDS[(si + k) % 4], found: true, room: at.room, deck: at.deck, x: at.x, z: at.z, wall: at.wall };
        var m = SD.faultMarkAt(plan, f, false);
        placed++;
        if (!m || !m.mesh || !m.mesh.v.length) { noMark++; continue; }
        var room = plan.rooms.filter(function (r) { return r.id === f.room && String(r.deck) === String(f.deck); })[0];
        var wallAt = room[f.wall], axis = f.wall.charAt(0) === 'x' ? 0 : 2;
        m.mesh.v.forEach(function (v) {
          var x = v[0] + m.off[0], y = v[1] + m.off[1], z = v[2] + m.off[2], along = axis === 0 ? x : z;
          if (Math.abs(along - wallAt) > 0.05 + 1e-9) offWall++;
          if (x < room.x0 - 1e-6 || x > room.x1 + 1e-6 || z < room.z0 - 1e-6 || z > room.z1 + 1e-6) outside++;
          if (y < m.floorY - 1e-6 || y > m.floorY + (room.y1 - room.y0) + 1e-6) badY++;
        });
      }
    });
  });
  check('every placed fault has a mark', noMark === 0 && placed === 100, noMark + ' of ' + placed);
  check('every vertex within 5 cm of its wall', offWall === 0, offWall);
  check('and inside its room\'s box', outside === 0, outside);
  check('between that room\'s floor and its ceiling', badY === 0, badY);

  var shapes = KINDS.map(function (k) { var m = SD.faultMark(k, 'x0', 1, false); return m.v.length + ':' + m.c.join(','); });
  check('each kind is a shape of its own', shapes.filter(function (x, i) { return shapes.indexOf(x) === i; }).length === 4, shapes.map(function (x) { return x.split(':')[0]; }).join(' '));
  check('a patched one is different again, and the same whatever it was', (function () {
    var p = KINDS.map(function (k) { var m = SD.faultMark(k, 'x0', 1, true); return m.v.length + ':' + m.c.join(','); });
    return p.every(function (x) { return x === p[0]; }) && shapes.indexOf(p[0]) < 0;
  })());
  check('the same mark asked for twice is the same mesh (one upload, not one a fault)', SD.faultMark('hit', 'z1', 1, false) === SD.faultMark('hit', 'z1', 1, false));
  check('something on it glows, so it is seen from the door', KINDS.every(function (k) { return SD.faultMark(k, 'x0', 1, false).c.some(function (c) { return c.charAt(0) === '!'; }); }));
  check('an unplaced fault has none', SD.faultMarkAt(R.shipInterior({ hullId: 'dart' }).plan, { sys: 'drive', room: null, deck: null, x: 0, z: 0, kind: 'hit' }, false) === null);
  check('nor one whose room this ship has not got', SD.faultMarkAt(R.shipInterior({ hullId: 'dart' }).plan, { sys: 'drive', room: 'no-such-room', deck: 'main', x: 0, z: 0, wall: 'x0', kind: 'hit' }, false) === null);

  /* What the room draw is handed: nothing for a ship with no faults. */
  var whole = { hullId: 'dart' }, hurt = { hullId: 'dart', faults: [] };
  var dd = R.shipInterior(hurt).plan, at2 = Faults.place(dd, 'drive', seeded(9));
  hurt.faults.push({ id: 'drive-1', sys: 'drive', loss: 0.2, loss0: 0.2, kind: 'strike', found: true, room: at2.room, deck: at2.deck, x: at2.x, z: at2.z, wall: at2.wall });
  hurt.faults.push({ id: 'drive-2', sys: 'drive', loss: 0.2, loss0: 0.2, kind: 'wear', found: false, room: at2.room, deck: at2.deck, x: at2.x, z: at2.z, wall: at2.wall });
  check('a ship with no faults adds nothing to the draw', R.faultParts(whole).length === 0 && R.faultParts({ hullId: 'dart', faults: [] }).length === 0);
  check('one found fault, one part', R.faultParts(hurt).length === 1, R.faultParts(hurt).length);

  /* Without the card (the flat view, walk.js draw) it is still there to
   * be seen: a small bright box at the same spot. */
  function fills(withFault) {
    var n = 0, ctx = { fillRect: function () {}, beginPath: function () {}, moveTo: function () {}, lineTo: function () {}, closePath: function () {}, stroke: function () {},
      fill: function () { n++; }, save: function () {}, restore: function () {}, fillText: function () {}, measureText: function () { return { width: 10 }; }, strokeRect: function () {}, arc: function () {}, setLineDash: function () {}, strokeText: function () {} };
    var view = dd.decks ? dd.decks[at2.deck] : dd, keep = view.items;
    var nrm = { x0: [1, 0], x1: [-1, 0], z0: [0, 1], z1: [0, -1] }[at2.wall];
    if (withFault) view.items = keep.concat([{ kind: 'fault', fault: 'drive-1', x: at2.x, z: at2.z, deck: at2.deck, label: 'x', tag: 'Fault' }]);
    Walk.draw(ctx, { plan: view, x: at2.x + nrm[0] * 0.9, z: at2.z + nrm[1] * 0.9, yaw: Math.atan2(-nrm[0], -nrm[1]), pitch: 0, eye: 1.6 }, 800, 600);
    view.items = keep;
    return n;
  }
  var bare = fills(false), marked = fills(true);
  check('the flat view draws a fault too', marked > bare, bare + ' fills without, ' + marked + ' with');
})();

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
