/* rockstep.test.js - off the ship and onto a rock, and home again
 * (2026-12-13). The whole game, through the real update and the real keys.
 *
 *     node test/rockstep.test.js
 *
 * rockwalk.test.js pins the walking. This pins what joins it to the game:
 * a ramp or a lift lets you off onto the rock while the grav-drive holds
 * you to it, and when it stops holding you are in a suit on a line long
 * enough to come home on - outside the rock, never in it, never lost.
 */
'use strict';
var H = require('./headless-boot.js');
H.lazy = true;   // frames nobody reads are not drawn: measured for this file, see headless-boot.js (2026-12-29)
var G = H.G, V = global.V, Sim = global.Sim, Rings = global.Rings, Mining = global.Mining, R = global.Render, RW = global.RockWalk, Combat = global.Combat;
var pass = 0, fail = 0;
function ok(n, c, d) {
  if (c) { pass++; console.log('  ok   ' + n + (d ? '   ' + d : '')); }
  else { fail++; console.log('  FAIL  ' + n + (d ? '   ' + d : '')); }
}
function said() { return G.message || ''; }
function frames(n, ms, each) { for (var i = 0; i < n; i++) { H.frame(ms || 16); if (each && each(i) === false) break; } }
H.start(); G.tutorial = null; frames(3);

/* A rock small enough to walk round: between 100 and 160 m. */
var field = null, idx = -1;
(G.sys.belts || []).forEach(function (b) { (b.fields || []).forEach(function (f) {
  for (var k = 0; k < f.count && !field; k++) { var z = Rings.fieldMember(f, k, G.sys, G.t).size; if (z >= 0.1 && z < 0.16) { field = f; idx = k; } }
}); });
var rockId = field.id + ':' + idx, rock = Sim.rockBody(G.sys, rockId), s = G.ship;
function alt(p) { var bp = Sim.bodyPosition(rock, G.sys, G.t); return (V.dist(p, bp) - Sim.rockGround(rock, G.sys, G.t, p)) * 1000; }

/* Set down on it in hull `id`, the drive fitted, and stand at the way out. */
function landIn(id) {
  var h = Combat.HULLS[id];
  G.walk = null; G.eva = null; G.aboard = null; G.talk = null; G.viewMode = 'cockpit'; G.warpIndex = 0; G.shattered = {};
  s.hullId = id; s.dryMass = h.dryMass; s._deck = null; s._cockpit = null; s.airlock = null;
  s.docked = null; s.dockOffset = null; s.tether = null; s.crashed = false; s.thrust = V.zero(); s.throttle = 0;
  s.gear = true; s.fit = { utility0: 'gravdrive' }; s.gravOn = true;
  Sim.refreshShip(s);
  var bs = Rings.rockBasis({ spin: rock.rockRef.spin }, G.t), bp = Sim.bodyPosition(rock, G.sys, G.t);
  var dir = V.norm(V.add(V.scale(bs.right, 0.8), V.scale(bs.up, 0.5)));
  s.pos = V.add(bp, V.scale(dir, rock.radius + 0.004));
  s.vel = Sim.surfaceVelocity(rock, s.pos, G.sys, G.t);
  s.landed = true; s.landedOn = rock; s.landedAt = Sim.landSpot(rock, G.sys, G.t, s.pos); s.settled = false;
  frames(3);
}
/* Out at the foot of her ramp, or on the platform of her lift, way down. */
function atFoot() {
  var p = R.shipInterior(s).plan, rp = p.ramp;
  G.startShipWalk('aboard');
  var a = s.airlock; a.side = 'out'; a.ramp = 1; a.want = 1; a.cycle = null;
  var w = G.walk; w.plan = p.decks ? p.decks.main : p; w.outside = false;
  w.x = (rp.x0 + rp.x1) / 2; w.z = rp.mode === 'lift' ? (rp.foot + rp.hinge) / 2 : rp.hinge - rp.len * Math.cos(rp.angle) + 0.05;
  return rp.mode === 'lift';
}
function fit() { s.gravOn = true; }
function feetErrM() {
  var f = RW.foot(G.eva.on, function (x, y, z) { var g = Sim.rockFace(rock, x, y, z); return { r: g.r * rock.radius, n: g.n }; });
  var w = V.add(Sim.bodyPosition(rock, G.sys, G.t), Sim.bodyFixedDir(rock, G.t, f, false));
  return Math.abs(V.dist(w, G.eva.pos) * 1000 - 1.65);
}

/* Which hull goes out by a ramp and which by a lift. */
var ids = Object.keys(Combat.HULLS), rampHull = null, liftHull = null;
ids.forEach(function (id) {
  var h = Combat.HULLS[id]; if (!h || !h.dryMass || (rampHull && liftHull)) return;
  try {
    var pl = R.shipInterior({ hullId: id, fit: {}, cargo: {}, dryMass: h.dryMass });
    var m = pl && pl.plan && pl.plan.ramp ? (pl.plan.ramp.mode === 'lift' ? 'lift' : 'ramp') : null;
    if (m === 'ramp' && !rampHull) rampHull = id;
    if (m === 'lift' && !liftHull) liftHull = id;
  } catch (e) { /* not a hull you walk */ }
});
console.log('  (ramp: ' + rampHull + ', lift: ' + liftHull + ')');

console.log('--- the drive off ---');
landIn(rampHull); s.gravOn = false; atFoot(); frames(3);
ok('drive off: refused, in words', G.eva === null && !!G.walk && /grav-drive is off/.test(said()), said());

console.log('--- and on ---');
landIn(rampHull); fit(); atFoot(); frames(3);
var rampOut = !!(G.eva && G.eva.on);
ok('drive on: you are out on it', rampOut && G.eva.on.body === rockId && !G.walk, said());
landIn(liftHull); fit(); atFoot(); frames(3);
ok('a ramp hull and a lift hull both', rampOut && !!(G.eva && G.eva.on), liftHull);
H.key('e'); frames(2);
ok('and back onto the lift, which does not drop you straight out', !G.eva && !!G.walk && G.walk.ship);
frames(30);
ok('...a second later either', !G.eva && !!G.walk);

landIn(rampHull); fit(); atFoot(); frames(3);
/* Away from her: whichever of four headings is clear. */
var on = G.eva.on, walkedM = 0, best = null;
var away = Sim.bodyFixedDir(rock, G.t, V.norm(V.sub(G.eva.pos, s.pos)), true);
on.f = (function () { var f = V.sub(away, V.scale(on.n, V.dot(away, on.n))); return V.norm(V.len(f) > 1e-6 ? f : on.f); })();
var last = null, worstFeet = 0;
function local() { return V.scale(on.d, rock.radius * Sim.rockFace(rock, on.d.x, on.d.y, on.d.z).r); }
last = local(); H.key('w');
frames(3750, 16, function () { var p = local(); walkedM += V.dist(p, last) * 1000; last = p; worstFeet = Math.max(worstFeet, feetErrM()); });
H.keyup('w');
/* A minute at the deck's walk (it was 90-110 m, at 1.7 m/s, until the pace
 * went to 2.8 on 2026-12-23), within a tenth. */
var minute = 60 * global.Walk.WALK;
ok('60 s on W covers ground', walkedM > minute * 0.9 && walkedM < minute * 1.1, walkedM.toFixed(1) + ' m of ' + minute.toFixed(0));
ok('and you are still on the rock', worstFeet < 0.5 && alt(G.eva.pos) > 0.5 && alt(G.eva.pos) < 2, 'eye ' + alt(G.eva.pos).toFixed(2) + ' m over it');
var p0 = local(); frames(120, 16);
ok('standing, you turn with it', V.dist(local(), p0) === 0 && V.dist(G.eva.vel, Sim.surfaceVelocity(rock, G.eva.pos, G.sys, G.t)) < 1e-9);
ok('the world still runs', !G.paused && G.warpIndex === 0);
var told = (H.texts || []).join(' | ');
ok('the HUD says what holds you', /held by the grav-drive/.test(told) && !/SUIT JETS/.test(told), told.slice(0, 160));

console.log('--- her hull is solid ---');
landIn(rampHull); fit(); atFoot(); frames(3); on = G.eva.on;
/* Round her at a run, always turning in toward her middle: never inside. */
var inside = 0, steps = 0; H.key('w');
for (var hi = 0; hi < 2400; hi++) (function (i) {
  var to = Sim.bodyFixedDir(rock, G.t, V.sub(s.pos, G.eva.pos), true), f = V.sub(to, V.scale(on.n, V.dot(to, on.n)));
  if (V.len(f) > 0.0001) on.f = V.norm(V.rotateAroundAxis(V.norm(f), on.n, (i % 600) / 600 * 1.2));
  /* In her frame: between two frames she moves the best part of a kilometre. */
  function beside() { var r = V.sub(G.eva.pos, s.pos); return { x: V.dot(r, s.right), y: V.dot(r, s.up) - 0.0006, z: V.dot(r, s.fwd) }; }
  var b0 = beside(); steps++;
  H.frame(16);
  var b1 = beside();
  function back(q) { return V.add(s.pos, V.add(V.add(V.scale(s.right, q.x), V.scale(s.up, q.y)), V.scale(s.fwd, q.z))); }
  var before = back(b0), after = back(b1);
  if (R.hullSegmentHit(s, before, after, 0)) inside++;
})(hi);
H.keyup('w');
ok('not through your own hull', inside === 0, inside + ' of ' + steps + ' steps crossed her skin');

console.log('--- a drone at your feet, and home ---');
landIn(rampHull); fit(); atFoot(); frames(3); on = G.eva.on;
on.f = V.norm(V.sub(Sim.bodyFixedDir(rock, G.t, V.norm(V.sub(G.eva.pos, s.pos)), true), V.scale(on.n, V.dot(Sim.bodyFixedDir(rock, G.t, V.norm(V.sub(G.eva.pos, s.pos)), true), on.n))));
H.key('w'); frames(1200, 16); H.keyup('w');
var key = ((G.here && G.here.id) || 'sys') + ':' + rock.rockRef.beltId;
G.claims = {}; G.claims[key] = { key: key, body: rock.rockRef.beltId, name: 'belt', t: G.t, until: G.t + 365 * 86400 };
G.surveys = {}; G.surveys[key] = { cov: 1 }; s.drones = 3; G.drones = [];
H.key('n'); frames(1);
var d = G.drones[0], spot = d && V.sub(Sim.surfaceOffset(rock, { lat: d.at.lat, lon: d.at.lon, elevation: 0 }, G.t).pos, V.sub(G.eva.pos, Sim.bodyPosition(rock, G.sys, G.t)));
ok('N plants at your feet', G.drones.length === 1 && V.len(spot) * 1000 < 2.2 && s.drones === 2, said());
H.key('w'); frames(1200, 16); H.keyup('w'); H.key('n'); frames(1);
ok('and another twenty metres on', G.drones.length === 2 && s.drones === 1, said());
H.key('n'); frames(1);
ok('beside one, N empties it and plants none', G.drones.length === 2 && s.drones === 1, said());
H.key('e'); frames(1);
ok('E out here says what is in reach', !!G.eva && /ramp/i.test(said()), said());
var mine = G.rampFootWorld(s).world, md = V.norm(Sim.bodyFixedDir(rock, G.t, V.sub(mine, Sim.bodyPosition(rock, G.sys, G.t)), true));
on.d = { x: md.x, y: md.y, z: md.z }; frames(2);
H.key('e'); frames(2);
ok('E at the ramp takes you in', G.eva === null && !!G.walk && !!G.walk.ship && !G.walk.underway, said());

console.log('--- the hold goes while you are out ---');
function strandFrom(angle, how) {
  landIn(rampHull); fit(); atFoot(); frames(3); on = G.eva.on;
  var ax = V.norm(V.cross(md, Math.abs(md.z) < 0.9 ? { x: 0, y: 0, z: 1 } : { x: 1, y: 0, z: 0 }));
  var dd = V.rotateAroundAxis(md, ax, angle); on.d = { x: dd.x, y: dd.y, z: dd.z }; frames(90);
  how(); frames(2);
  var r = { out: !!G.eva && !G.eva.on, said: said(), line: G.eva && G.eva.lineKm, dist: V.dist(G.eva.pos, G.rampFootWorld(s).world), minAlt: Infinity, home: null };
  H.key('h');
  for (var i = 0; i < 12000 && r.home === null; i++) {
    H.frame(50);
    if (!G.eva) break;
    if (!Mining.isGone(G, { id: rockId })) r.minAlt = Math.min(r.minAlt, alt(G.eva.pos));
    if (V.dist(G.eva.pos, G.rampFootWorld(s).world) < 0.004) r.home = i * 0.05;
  }
  H.keyup('h'); H.key('e'); frames(2);
  r.aboard = !G.eva && !!G.walk;
  return r;
}
[['150 m round', 1.5], ['right round the far side', 3.1]].forEach(function (c) {
  var r = strandFrom(c[1], function () { s.gravOn = false; });
  ok(c[0] + ': a suit, with line enough', r.out && r.line >= r.dist && /hold is gone/.test(r.said), r.said + '  line ' + (r.line * 1000).toFixed(0) + ' m, off ' + (r.dist * 1000).toFixed(0) + ' m');
  ok('  never inside the rock', r.minAlt > 0.5, r.minAlt.toFixed(2) + ' m at the lowest');
  ok('  home within 10 minutes', r.home !== null && r.home < 600, r.home === null ? 'never' : r.home.toFixed(0) + ' s');
  ok('  and in at the ramp', r.aboard);
});
var g = strandFrom(1.5, function () { G.shattered[Mining.rockKey(G, { id: rockId })] = G.t; });
ok('rock gone: a suit, and the ship is adrift', g.out && !s.landed, g.said);
ok('  and home from there too', g.home !== null && g.home < 600 && g.aboard, g.home === null ? 'never' : g.home.toFixed(0) + ' s');
G.shattered = {};

/* A world with ground is walked as it always was. */
var world = G.sys.bodies.filter(function (b) { return (b.kind === 'moon' || b.kind === 'planet') && b.radius > 0 && !/gas/i.test(b.type || b.class || ''); })[0];
G.eva = null; landIn(rampHull); s.landedOn = world;
var wp = Sim.bodyPosition(world, G.sys, G.t); s.pos = { x: wp.x, y: wp.y, z: wp.z + world.radius + 0.005 }; s.landedAt = Sim.landSpot(world, G.sys, G.t, s.pos); s.settled = false; frames(2);
atFoot(); frames(3);
ok('a planet still uses its own walk', !G.eva && G.walk && G.walk.outside === true, said());

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
