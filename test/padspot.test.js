/* padspot.test.js - the launch pad is where the car had her (2026-12-21).
 *
 * The 2026-12-18 set-down ("Set down on the pad, R lifts", Astra,
 * 2026-12-16) ended every ground departure with the ship landed and level -
 * and every suite asked exactly that, landed and level, and never WHERE.
 * Looked at in a running build three days later, Larkspur Resort wearing
 * each site model in turn:
 *
 *   - at a mountain door the car hands her over on the apron at the foot
 *     of the face, 34 to 67 m under the port's datum. She was raised out of
 *     the pit and left "ON THE GROUND" in mid-air over it.
 *   - at a runway she is handed over on the deck, feet 6 to 14 m over the
 *     datum; she was lowered through the deck and stood under it.
 *   - at a large pad, 5 to 9 m under the pad the car had just had her on.
 *
 * She stands where the car stood her now (Sim.padSpotOf): the rail's own
 * pad point at a pad site, the hand-over at a portal. And because a pad
 * can be under the datum, the air over it has to be air (Sim.padWell) or
 * she cannot leave it: before that, a hull lifted off a mountain's apron
 * was caught again at every height up to ground level.
 *
 * One port of every site model the first sixty kawartha systems hold, and
 * the procedural shafts beside them.
 *
 *     node test/padspot.test.js
 */
'use strict';
global.window = global.window || global;
var V = require('../src/vec3.js');
require('../src/economy.js');
var Gen = require('../src/generate.js');
var Sim = require('../src/sim.js');
require('../src/hulls.js');
require('../src/ports.js');
var Render = require('../src/render.js');
var Galaxy = require('../src/galaxy.js');
var PG = global.PortGeo;

var pass = 0, fail = 0;
function check(n, c, d) {
  if (c) { pass++; console.log('  ok   ' + n + (d ? '   ' + d : '')); }
  else { fail++; console.log('  FAIL  ' + n + (d ? '   ' + d : '')); }
}
var gal = Galaxy.build('kawartha');
function optsFor(st) {
  var fac = gal.factionById ? gal.factionById[st.factionId] : null;
  return fac ? { faction: fac, allFactions: gal.factions } : undefined;
}
function newShip(pos, vel) {
  return { cls: 'courier', hullId: 'talon', dryMass: 80, hullHp: 100, gear: true, thrusterCap: 10,
           pos: V.clone(pos), vel: V.clone(vel), cargo: {},
           fwd: { x: 1, y: 0, z: 0 }, up: { x: 0, y: 0, z: 1 }, right: { x: 0, y: -1, z: 0 },
           cleared: {} };
}
/* Her place in the port's ground frame, in metres. */
function at(port, sys, t, pos) {
  var gb = Sim.groundBasis(port, sys, t), r = V.sub(pos, gb.entrance.pos);
  return { e: V.dot(r, gb.east) * 1000, n: V.dot(r, gb.north) * 1000, u: V.dot(r, gb.up) * 1000 };
}
function put(sh, port, sys, t, e, n, u, climb) {
  var gb = Sim.groundBasis(port, sys, t);
  sh.pos = V.add(gb.entrance.pos, V.add(V.add(V.scale(gb.east, e / 1000), V.scale(gb.north, n / 1000)), V.scale(gb.up, u / 1000)));
  sh.vel = V.addScaled(gb.entrance.vel, gb.up, climb);
}
function m1(x) { return x.toFixed(1); }

var rows = [], seen = {}, systems = 0;
for (var s = 0; s < gal.stars.length && systems < 60; s++) {
  var sys = Gen.generateSystem(gal.stars[s].seed, optsFor(gal.stars[s]));
  systems++;
  (sys.ports || []).forEach(function (p) {
    if (!p.surface || !p.docking || p.seaPlatform || !p.parentBody) return;
    if ((sys.pads || []).indexOf(p) < 0) return;
    var model = Render.portModelFor(p), id = model || ('procedural ' + Render.portRole(p));
    if (seen[id]) return;
    if (model && PG && PG.load) PG.load(model);
    var t = 0, st = Sim.bodyState(p, sys, t), sh = newShip(st.pos, st.vel);
    Sim.dockShip(sh, p, sys, t);
    if (sh.docked !== p.id) return;
    var berth = sh.dockOffset.berth;
    sh.launchOk = 'x';
    Sim.undockShip(sh, sys, t, 0.003, { transfer: true });
    if (!sh.arrival || !sh.arrival.reverse) return;
    seen[id] = true;
    var row = { id: id, port: p, sys: sys, portal: null };
    /* The car's ride out, and every place it had her on the way. */
    var tt = t, k = 0, track = [];
    while (sh.arrival && k++ < 40000) { tt += 0.05; Sim.stepArrival(sh, sys, tt); if (sh.arrival) track.push(at(p, sys, tt, sh.pos)); }
    row.hand = at(p, sys, tt, sh.pos);
    row.handedToHold = !!sh.padHold && !sh.landed;
    var last = track[track.length - 1], before = track[Math.max(0, track.length - 40)];
    /* A portal: the car's last two seconds were along the ground, not up. */
    row.portal = !!last && Math.abs(last.u - before.u) < Math.hypot(last.e - before.e, last.n - before.n);
    var moved = 0, prev = row.hand, k2 = 0, rose = 0;
    while (sh.padHold && k2++ < 40000) {
      tt += 0.05; Sim.stepPadHold(sh, sys, tt, false);
      var now = at(p, sys, tt, sh.pos);
      moved += Math.abs(now.u - prev.u); rose = Math.max(rose, now.u - row.hand.u); prev = now;
    }
    row.down = at(p, sys, tt, sh.pos); row.moved = moved; row.rose = rose;
    row.stand = Sim.padStandKm(sh) * 1000;
    row.landed = !!(sh.landed && !sh.crashed && sh.landedAt && sh.landedAt.pad === p.id);
    /* The lowest the car had her while she was over the spot she now
     * stands on: at a pad site, the car standing on the pad. */
    row.car = null;
    track.forEach(function (f) {
      if (Math.hypot(f.e - row.down.e, f.n - row.down.n) < 1.5 && (!row.car || f.u < row.car.u)) row.car = f;
    });
    /* And the rail's own pad point: the foot of its first leg down. */
    var legs = Sim.legsFor(p, berth), pose = legs && legs.length ? Sim.shipArrivalPose(sh, p, sys, tt, berth, legs[0].dur) : null;
    row.railPad = pose ? at(p, sys, tt, pose.pos) : null;
    /* Held there, a second later, by the ground she is landed on. */
    Sim.updateLandedShip(sh, sys, tt + 1);
    row.kept = at(p, sys, tt + 1, sh.pos);
    /* R: the drive lit, straight up for twenty seconds. */
    var g = Sim.surfaceG(p.parentBody), push = Math.max(0.03, g * 3), t2 = tt + 1, dt = 0.05;
    sh.maxAccel = push; sh.throttle = 1;
    row.lift = Sim.liftOff(sh, sys, t2).ok;
    row.caught = null;
    for (var i = 0; i < 400 && row.lift && !row.caught; i++) {
      var gb = Sim.groundBasis(p, sys, t2);
      sh.vel = V.addScaled(sh.vel, gb.up, (push - g) * dt); sh.pos = V.addScaled(sh.pos, sh.vel, dt); t2 += dt;
      Sim.checkImpact(sh, sys, t2, true);
      if (sh.landed || sh.crashed || sh.docked || sh.arrival) row.caught = (sh.crashed ? 'crashed' : sh.landed ? 'landed' : 'taken in') + ' at ' + m1(at(p, sys, t2, sh.pos).u) + ' m';
    }
    row.top = at(p, sys, t2, sh.pos).u;
    /* A hop: 20 m over the pad, 5 m to one side, sinking at 2 m/s. */
    var hop = newShip(st.pos, st.vel);
    hop.departed = { port: p.id, berth: 0, surface: true, pad: { e: row.down.e / 1000, n: row.down.n / 1000, u: row.down.u / 1000 } };
    put(hop, p, sys, t2, row.down.e + 5, row.down.n, row.down.u + 20, -0.002);
    var free = true;
    for (var j = 0; j < 400 && !(hop.landed || hop.crashed || hop.docked || hop.arrival); j++) {
      var gh = Sim.groundBasis(p, sys, t2);
      hop.pos = V.addScaled(hop.pos, gh.up, -0.002 * dt);
      Sim.checkImpact(hop, sys, t2, true);
      if (j < 100 && (hop.landed || hop.crashed)) free = false;       // the first 10 m down are air
    }
    row.hopFree = free;
    row.hop = at(p, sys, t2, hop.pos);
    row.hopPad = !!(hop.landed && !hop.crashed && hop.landedAt && hop.landedAt.pad === p.id);
    row.hopHull = hop.hullHp;
    /* The path drawn ahead of her as she climbs out: 10 m over the pad. */
    var ghost = newShip(st.pos, st.vel);
    ghost.departed = hop.departed = { port: p.id, berth: 0, surface: true, pad: { e: row.down.e / 1000, n: row.down.n / 1000, u: row.down.u / 1000 } };
    put(ghost, p, sys, t2, row.down.e, row.down.n, row.down.u + 10, 0.004);
    row.ghostHit = !!Sim.checkImpact(ghost, sys, t2);
    rows.push(row);
  });
}

function kind(re) { return rows.filter(function (r) { return re.test(r.id); }); }
function every(list, fn) { return list.length > 0 && list.every(fn); }
function worst(list, fn) { var w = null; list.forEach(function (r) { var v = fn(r); if (!w || v > w.v) w = { v: v, r: r }; }); return w ? m1(w.v) + ' m at ' + w.r.id : 'none'; }
function names(list) { return list.map(function (r) { return r.id; }).join(', '); }
var mountains = kind(/^mountain/), runways = kind(/^runway/), pads = kind(/^pad/), shafts = kind(/^(?!mountain|runway|pad)/);

console.log('--- the sites ---');
check('a mountain door, a runway and a pad site are all in the sample', mountains.length > 0 && runways.length > 0 && pads.length > 0,
      rows.length + ' kinds of port: ' + mountains.length + ' mountain, ' + runways.length + ' runway, ' + pads.length + ' pad, ' + shafts.length + ' other');
check('every one ends landed on the port\'s pad', every(rows, function (r) { return r.landed; }),
      names(rows.filter(function (r) { return !r.landed; })) || rows.length + '/' + rows.length);
check('mountain doors and runways hand her over along the ground; pad sites from above',
      every(mountains.concat(runways), function (r) { return r.portal; }) && every(pads, function (r) { return !r.portal; }));

/* The game says "On the pad - R lifts her" when ITS step of the hold ends
 * it (main.js padHoldStep). A hold that ended inside the rail's last step,
 * as a portal's would with nowhere to go, was never heard from. */
check('the rail always hands her to the hold, even where the hold has nowhere to take her', every(rows, function (r) { return r.handedToHold; }),
      names(rows.filter(function (r) { return !r.handedToHold; })));

console.log('--- where she is stood ---');
check('at a mountain door she stands where the car left her, on the apron under the datum',
      every(mountains, function (r) { return Math.hypot(r.down.e - r.hand.e, r.down.n - r.hand.n, r.down.u - r.hand.u) < 0.05 && r.down.u < -10; }),
      mountains.map(function (r) { return r.id + ' ' + m1(r.down.u) + ' m'; }).join(', '));
check('and is never lifted out of the pit to hang over it', every(mountains, function (r) { return r.rose < 0.05 && r.moved < 0.05; }),
      'most raised: ' + worst(mountains, function (r) { return r.rose; }));
check('on a runway she stands on the deck by the door, not under it',
      every(runways, function (r) { return Math.hypot(r.down.e - r.hand.e, r.down.n - r.hand.n, r.down.u - r.hand.u) < 0.05 && r.down.u - r.stand > 3; }),
      runways.map(function (r) { return r.id + ' feet ' + m1(r.down.u - r.stand) + ' m up'; }).join(', '));
check('at a pad site she comes down to where the car stood on the pad, and no further',
      /* (2 m: the car rounds the corner at the foot of the lift, and the
       * ride is looked at every twentieth of a second.) */
      every(pads, function (r) { return r.car && Math.abs(r.down.u - r.car.u) < 2 && r.down.u < r.hand.u - 30; }),
      'furthest from the car\'s own height: ' + worst(pads, function (r) { return r.car ? Math.abs(r.down.u - r.car.u) : 999; }));
check('straight down the line she was handed over on, give or take the lift\'s lean',
      every(pads.concat(shafts), function (r) { return Math.hypot(r.down.e - r.hand.e, r.down.n - r.hand.n) < 5 && r.down.u < r.hand.u; }),
      'furthest aside: ' + worst(pads.concat(shafts), function (r) { return Math.hypot(r.down.e - r.hand.e, r.down.n - r.hand.n); }));
/* A plain shaft's car runs on down the duct under the pad, so the lowest it
 * had her there is the hall floor; its pad is the rail's own pad point. */
check('over a plain shaft she stands at the rail\'s pad point, on or over the datum, not down the duct',
      every(shafts, function (r) { return r.railPad && Math.abs(r.down.u - r.railPad.u) < 0.05 && r.down.u >= r.stand - 0.05; }),
      shafts.length + ' kinds; lowest feet ' + m1(Math.min.apply(null, shafts.map(function (r) { return r.down.u - r.stand; }))) + ' m over the datum');
check('and the ground she is landed on holds her at that height', every(rows, function (r) { return Math.abs(r.kept.u - r.down.u) < 0.05; }),
      'most moved: ' + worst(rows, function (r) { return Math.abs(r.kept.u - r.down.u); }));

console.log('--- leaving it, and coming back down on it ---');
check('R lifts her off every one of them', every(rows, function (r) { return r.lift; }));
check('and she climbs clear: not caught again on the way up, even from under the datum',
      every(rows, function (r) { return !r.caught && r.top > r.down.u + 1000; }),
      names(rows.filter(function (r) { return r.caught; }).map(function (r) { return { id: r.id + ' ' + r.caught }; })) || 'lowest start ' + m1(Math.min.apply(null, rows.map(function (r) { return r.down.u; }))) + ' m');
check('the path drawn ahead of her does not end where she stands', every(rows, function (r) { return !r.ghostHit; }),
      names(rows.filter(function (r) { return r.ghostHit; })));
check('a hop that sinks back is in the air until it reaches the pad', every(rows, function (r) { return r.hopFree; }),
      names(rows.filter(function (r) { return !r.hopFree; })));
check('and comes down on the pad again, at the pad\'s own height, where she came down',
      every(rows, function (r) { return r.hopPad && Math.abs(r.hop.u - r.down.u) < 0.05 && Math.abs(r.hop.e - r.down.e - 5) < 0.05 && Math.abs(r.hop.n - r.down.n) < 0.05; }),
      names(rows.filter(function (r) { return !(r.hopPad && Math.abs(r.hop.u - r.down.u) < 0.05); })) || 'furthest off the pad\'s height: ' + worst(rows, function (r) { return Math.abs(r.hop.u - r.down.u); }));
check('unhurt at 2 m/s', every(rows, function (r) { return r.hopHull === 100; }));

console.log('--- a save from before this ---');
(function () {
  var r = mountains[0] || rows[0];
  if (!r) { check('there is a site to try it at', false); return; }
  var p = r.port, sys = r.sys, st = Sim.bodyState(p, sys, 0), sh = newShip(st.pos, st.vel);
  /* A hold as 2026-12-18 wrote it: no pad spot. It ends where it used to. */
  sh.padHold = { port: p.id, at: 0, e: r.hand.e / 1000, n: r.hand.n / 1000, h0: r.hand.u / 1000, fwd: { e: 0, n: 1, u: 0 } };
  sh.departed = { port: p.id, berth: 0, surface: true };
  var tt = 0, k = 0;
  while (sh.padHold && k++ < 40000) { tt += 0.05; Sim.stepPadHold(sh, sys, tt, false); }
  var d = at(p, sys, tt, sh.pos);
  check('a hold saved without a pad spot still sets her down, at the datum as it did', sh.landed && !sh.crashed && Math.abs(d.u - r.stand) < 0.05,
        m1(d.u) + ' m (her gear is ' + m1(r.stand) + ' m)');
  /* And a departure saved without one: the shaft's catch, as it was. */
  var hop = newShip(st.pos, st.vel);
  hop.departed = { port: p.id, berth: 0, surface: true };
  check('a departure saved without one has no column of air', !Sim.padWell(hop, sys, tt));
})();

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
