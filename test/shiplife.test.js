/* shiplife.test.js - what ships do when nobody is fighting (2027-01-01).
 *
 *     node test/shiplife.test.js
 *
 * Each rule in ShipLife.RAIL and WATCH is made to fire on a ship picked
 * from a real system's real timetable, and the promises the file makes are
 * held: the timetable is never touched, nobody jumps, nobody outflies her
 * own drive, everybody is home before her berth comes free, and the same
 * career is the same whatever the frame rate. */
var H = require('./headless-boot.js');
H.start();
var V = global.V, Sim = global.Sim, L = global.ShipLife, Gen = global.Gen, C = global.Combat;
var pass = 0, fail = 0;
function check(n, c, d) { if (c) { pass++; console.log('  ok   ' + n + (d !== undefined ? '   ' + d : '')); } else { fail++; console.log('  FAIL ' + n + (d !== undefined ? '   ' + d : '')); } }

/* A ship in the roads with an hour and more to wait, and no law about. */
function scene(n) {
  for (var s = 0, found = 0; s < 40; s++) {
    var sys = Gen.generateSystem('shiplife-' + s);
    for (var t = 1e6; t < 1e6 + 5 * 86400; t += 7200) {
      var a = Sim.trafficAll(sys, t).filter(function (x) { return x.phase === 'anchored' && x.anchoredUntil - t > 5400; })[0];
      if (a && found++ === (n || 0)) { sys.patrols = []; return { sys: sys, t: t, id: a.id, seed: 'shiplife-' + s }; }
    }
  }
}
function game(sc, pos, vel) {
  return { seed: 'kawartha', sys: sc.sys, t: sc.t, wanted: {}, ship: { pos: pos, vel: vel, fwd: { x: 1, y: 0, z: 0 }, up: { x: 0, y: 0, z: 1 }, right: { x: 0, y: -1, z: 0 }, crew: [], cargo: {}, fit: {}, hullId: 'talon' } };
}
function at(sys, t, id) { return Sim.trafficAll(sys, t).filter(function (x) { return x.id === id; })[0]; }
function rail(sys, t, id) { var r = at(sys, t, id).route; return Sim.trafficState(r, sys, t); }
/* Run the scene: `you(t)` says where you are. Keeps every line said. */
function run(G, sc, secs, dt, you, each) {
  var said = [], hooks = { say: function (m) { said.push(m); } };
  for (var i = 0, n = Math.round(secs / dt); i < n; i++) {
    G.t = sc.t = sc.t + dt;
    if (you) you(G, sc.t);
    L.update(sc.sys, G, sc.t, dt, hooks);
    if (each) each(sc.t);
  }
  return said;
}
/* You hold `off` km from her rail, still beside her. */
function beside(id, off) { return function (G, t) { var r = rail(G.sys, t, id); G.ship.pos = V.add(r.pos, off); G.ship.vel = V.clone(r.vel); }; }
function only(ids, fn) {
  var keep = L.RAIL.slice();
  L.RAIL.length = 0; keep.forEach(function (r) { if (ids.indexOf(r.id) >= 0) L.RAIL.push(r); });
  try { return fn(); } finally { L.RAIL.length = 0; keep.forEach(function (r) { L.RAIL.push(r); }); }
}
function entry(sc) { return sc.sys._life && sc.sys._life.at[sc.id]; }
/* Her dials, set by hand: what the rule does is under test, not who she is. */
function mind(sc, G, d) { L.update(sc.sys, G, sc.t, 0.05, null); var e = entry(sc); e.dials = { nerve: 0.5, greed: 0.5, discipline: 0.5, heat: 0.5, cohesion: 0.5, probity: 0.5 }; for (var k in d) e.dials[k] = d[k]; e.did = {}; return e; }

console.log('--- the timetable is not touched ---');
var sc = scene(0), id = sc.id;
check('(a ship waiting in the roads)', !!sc, sc && sc.seed);
var G = game(sc, V.zero(), V.zero()), far = { x: 12, y: 0, z: 0 }, lim = 0, jump = 0, last = null, most = 0, lastV = null;
beside(id, far)(G, sc.t);
var said0 = run(G, sc, 1800, 0.5, beside(id, far), function (t) {
  var e = entry(sc); if (!e) return;
  most = Math.max(most, V.len(e.off));
  if (last) { jump = Math.max(jump, V.dist(e.off, last)); lim = Math.max(lim, V.dist(e.vel, lastV) / 0.5); }
  last = V.clone(e.off); lastV = V.clone(e.vel);
});
var route = at(sc.sys, sc.t, id).route, push = Gen.SHIP_CLASSES[route.cls].accel;
check('half an hour in the roads and she has shifted her berth', most > 0.3, most.toFixed(2) + ' km');
check('never more than the rule allows', most <= L.SHIFT_KM + 1e-6);
check('she flew there: no step is a jump', jump < 0.03, (jump * 1000).toFixed(1) + ' m in half a second at most');
check('inside her own drive', lim <= push * 1.6, (lim * 1e6 / 1000).toFixed(2) + ' m/s2 against ' + (push * 1000).toFixed(2));
var fresh = Gen.generateSystem(sc.seed), r1 = Sim.trafficState(route, sc.sys, sc.t);
var r2 = Sim.trafficState(fresh.traffic.concat(fresh.workers || []).filter(function (x) { return x.id === id; })[0], fresh, sc.t);
check('and the timetable still says what an untouched system says', V.dist(r1.pos, r2.pos) < 1e-6 && r1.phase === r2.phase);
var shown = at(sc.sys, sc.t, id);
check('what is shown is the rail with her offset on it', Math.abs(V.dist(shown.pos, r1.pos) - V.len(entry(sc).off)) < 0.02);

console.log('--- home before her berth comes free ---');
sc = scene(1); id = sc.id; G = game(sc, V.zero(), V.zero());
var free0 = at(sc.sys, sc.t, id).anchoredUntil, e;
sc.t = free0 - 1500; beside(id, far)(G, sc.t);
e = mind(sc, G, {}); e.off = { x: 1, y: 1, z: 0 }; e.to = V.clone(e.off); e.on = true;
var atFree = null, landed = 0;
run(G, sc, 1700, 1, beside(id, far), function (t) { var q = entry(sc); if (atFree === null && t >= free0) atFree = q ? V.len(q.off) : 0; });
check('she is on her rail when it does', atFree !== null && atFree < 0.1, atFree === null ? 'never' : (atFree * 1000).toFixed(0) + ' m off');

console.log('--- she moves over ---');
function flypast(nerve, miss, kms) {
  var s = scene(0), g = game(s, V.zero(), V.zero()), r0 = rail(s.sys, s.t, s.id);
  return only(['giveway'], function () {
    var t0 = s.t + 60, near = Infinity, you = function (G1, t) { var r = rail(s.sys, t, s.id); G1.ship.pos = V.add(r.pos, { x: (t - t0) * kms, y: miss, z: 0 }); G1.ship.vel = V.add(r.vel, { x: kms, y: 0, z: 0 }); };
    you(g, s.t); mind(s, g, { nerve: nerve });
    var when = null, said = run(g, s, 90, 0.1, you, function (t) { var q = entry(s); if (!q) return; if (when === null && q.rule) when = t0 - t; near = Math.min(near, V.dist(g.ship.pos, V.add(rail(s.sys, t, s.id).pos, q.off))); });
    return { when: when, near: near, said: said };
  });
}
var f1 = flypast(0.1, 0.1, 0.2), f2 = flypast(0.9, 0.1, 0.2);
check('a hundred metres off her at 200 m/s is too near, and she goes', f1.near > 0.2, f1.near.toFixed(2) + ' km');
check('the nervous one sooner than the brave one', f1.when > f2.when + 10, f1.when.toFixed(0) + ' s out against ' + f2.when.toFixed(0));
check('and she has something to say about it', f1.said.some(function (x) { return /"/.test(x); }), f1.said[0]);
check('five kilometres off she does not stir', flypast(0.1, 5, 0.2).when === null);
check('nor for a ship creeping alongside', flypast(0.1, 0.1, 0.02).when === null);

console.log('--- trouble next door ---');
function shots(nerve) {
  var s = scene(0), g = game(s, V.zero(), V.zero()), you = beside(s.id, far);
  return only(['clear'], function () {
    you(g, s.t); mind(s, g, { nerve: nerve }); g.lastFiredAt = s.t;
    var said = run(g, s, 75, 0.25, you), q = entry(s), out = V.len(q.off), toYou = V.dist(g.ship.pos, V.add(rail(s.sys, s.t, s.id).pos, q.off)), plume = q.throttle;
    run(g, s, 900, 1, you);
    var back = entry(s);
    return { out: out, away: toYou, said: said, back: back ? V.len(back.off) : 0 };
  });
}
var t1 = shots(0.1), t2 = shots(0.95);
check('shots twelve kilometres off, and a nervous one clears out', t1.out > 0.8 && t1.away > 12.5, t1.out.toFixed(1) + ' km in 75 s: ' + t1.said[0]);
check('a brave one stays', t2.out === 0);
check('and she comes back when it is quiet', t1.back < 0.05, (t1.back * 1000).toFixed(0) + ' m');

console.log('--- who you are to her ---');
function met(band, rules, km) {
  var s = scene(0), g = game(s, V.zero(), V.zero()), you = beside(s.id, { x: km, y: 0, z: 0 }), Cap = global.Captains, real = Cap.opinion;
  Cap.opinion = function () { return { band: band, profile: { faction: 'f' } }; };
  try { return only(rules, function () {
    you(g, s.t); mind(s, g, { nerve: 0.2, discipline: 0.1 });
    var roll = 0, said = run(g, s, 85, 0.25, you, function () { var q = entry(s); roll = Math.max(roll, Math.abs(q.roll || 0)); });
    var q = entry(s), her = at(s.sys, s.t, s.id);
    return { roll: roll, said: said, off: V.len(q.off), facing: V.dot(her.fwd, V.norm(V.sub(g.ship.pos, her.pos))), fwdLen: V.len(her.fwd), square: Math.abs(V.dot(her.fwd, her.up)) + Math.abs(V.dot(her.fwd, her.right)) };
  }); } finally { Cap.opinion = real; }
}
var m1 = met('glad', ['salute', 'wary'], 10), m2 = met('furious', ['salute', 'wary'], 10), m3 = met('neutral', ['salute', 'wary'], 10);
check('a friend rocks her wings, and says so once', m1.roll > 0.3 && m1.said.length === 1 && m1.off === 0, m1.said[0]);
check('one you wronged edges off with her nose on you', m2.off > 0.2 && m2.facing > 0.9 && m2.roll === 0, m2.off.toFixed(2) + ' km, facing ' + m2.facing.toFixed(2));
check('a stranger does neither', m3.roll === 0 && m3.off === 0);
check('her attitude stays a proper frame', Math.abs(m2.fwdLen - 1) < 1e-6 && m2.square < 1e-6);

console.log('--- warp, and the same twice ---');
sc = scene(0); G = game(sc, V.zero(), V.zero()); beside(sc.id, far)(G, sc.t); e = mind(sc, G, {});
e.off = { x: 2, y: 0, z: 0 }; e.to = V.clone(e.off); e.on = true;
var big = 0; run(G, sc, 2400, 60, beside(sc.id, far), function () { var q = entry(sc); if (q) big = Math.max(big, V.len(q.off)); });
check('a minute a frame: everybody goes home and nothing blows up', big <= 2.001 && V.len(entry(sc).off) < 1e-3, big.toFixed(3));
/* Shots at the start, so that she has somewhere to go. */
function track(dt) { var s = scene(0), g = game(s, V.zero(), V.zero()); beside(s.id, far)(g, s.t); g.lastFiredAt = s.t; mind(s, g, { nerve: 0.1 }); run(g, s, 120, dt, beside(s.id, far)); return entry(s).off; }
var k1 = track(1 / 20), k2 = track(1 / 20), k3 = track(1 / 50);
check('the same career does the same thing', V.dist(k1, k2) === 0);
check('at any frame rate', V.len(k1) > 1 && V.dist(k1, k3) < V.len(k1) * 0.03, (V.dist(k1, k3) * 1000).toFixed(1) + ' m apart after flying ' + V.len(k1).toFixed(1) + ' km');

console.log('--- a patrol has somewhere to be ---');
function beat() {
  for (var s = 0; s < 60; s++) {
    var sys = Gen.generateSystem('beat-' + s), t = 2e6;
    var cop = (sys.patrols || []).filter(function (p) { return p.kind === 'police' && p.faction !== 'outlaw' && p.rail.type !== 'port' && !p.escorting; })[0];
    if (!cop) continue;
    sys.patrols = [cop];
    return { sys: sys, t: t, cop: cop };
  }
}
var b = beat(), cop = b.cop, rs = Sim.patrolState(cop, b.sys, b.t);
G = game(b, V.add(rs.pos, { x: 300, y: 0, z: 0 }), V.clone(rs.vel));
/* You coast beside her rail. */
function patrol(secs, dt, each) {
  var said = [], hooks = { say: function (m) { said.push(m); } };
  for (var i = 0; i < secs / dt; i++) {
    b.t += dt; G.t = b.t;
    var q = Sim.railState(cop, b.sys, b.t); G.ship.pos = V.add(q.pos, { x: 300, y: 0, z: 0 }); G.ship.vel = V.clone(q.vel);
    Sim.updateEncounters(b.sys, b.t, dt, G.ship);
    L.update(b.sys, G, b.t, dt, hooks);
    if (each) each();
  }
  return said;
}
var modes = {}, scannedFirst = true, saidB = patrol(900, 0.25, function () { modes[cop.mode] = 1; if (cop.mode === 'errand' && !cop.scanned) scannedFirst = false; });
check('she reads your papers first', cop.scanned && scannedFirst);
check('and then goes about her business', cop.mode === 'errand' && !!cop.errand, Object.keys(modes).join(' ') + ': ' + saidB.join(' / '));
check('the panel has words for it', /beat|looking over/.test(L.words(cop) || ''), L.words(cop));
patrol(900, 0.25);
var offRail = V.dist(cop.live.pos, Sim.railState(cop, b.sys, b.t).pos);
check('which is her own rail, and she keeps to it', offRail < 2, offRail.toFixed(3) + ' km off it');
cop.hostileToPlayer = true; cop.mode = 'attack';
patrol(1, 0.25);
check('shot at, she is back in a moment: no errand outlives a fight', !cop.errand && cop.mode === 'attack');
/* You fall free now, as a ship does; her place by you is six km off. */
var lastR = [], lat = 0, ang = 0, was = null;
G.ship.pos = V.add(cop.live.pos, { x: 6, y: 0, z: 0 }); G.ship.vel = V.clone(cop.live.vel);
for (var fi = 0; fi < 2400; fi++) {
  b.t += 0.25; G.t = b.t;
  G.ship.vel = V.addScaled(G.ship.vel, Sim.acceleration(G.ship.pos, b.sys, b.t), 0.25);
  G.ship.pos = V.addScaled(G.ship.pos, G.ship.vel, 0.25);
  Sim.updateEncounters(b.sys, b.t, 0.25, G.ship);
  var bear = V.norm(V.sub(cop.live.pos, G.ship.pos));
  if (was) ang += Math.acos(Math.min(1, V.dot(bear, was)));
  was = bear; lastR.push(V.dist(cop.live.pos, G.ship.pos)); lat = Math.max(lat, V.dist(cop.live.vel, G.ship.vel));
}
check('and she circles you, at her range', Math.min.apply(null, lastR) > 3 && Math.max.apply(null, lastR) < 10 && lat < 0.07 && ang > 1, Math.min.apply(null, lastR).toFixed(1) + ' to ' + Math.max.apply(null, lastR).toFixed(1) + ' km, ' + (lat * 1000).toFixed(0) + ' m/s, ' + (ang * 57.3).toFixed(0) + ' degrees in ten minutes');
check('with her guns on you', V.dot(cop.live.fwd, V.norm(V.sub(G.ship.pos, cop.live.pos))) > 0.95);

/* A visit, with a ship in the roads to make it to. */
sc = scene(0); G = game(sc, V.zero(), V.zero()); beside(sc.id, far)(G, sc.t);
var her = at(sc.sys, sc.t, sc.id);
var c2 = { id: 'zz', name: 'Test Warden', kind: 'police', className: 'interceptor', faction: 'f', accel: 0.0315, size: 0.033,
           rail: { type: 'orbit', parent: her.to.parentId || (her.to.parentBody && her.to.parentBody.id) || sc.sys.root.id, el: null }, mode: 'inspect', scanned: true, modeSince: 999,
           live: { id: 'zz', pos: V.add(her.pos, { x: 60, y: 0, z: 0 }), vel: V.clone(her.vel), fwd: { x: 1, y: 0, z: 0 }, up: { x: 0, y: 0, z: 1 }, right: { x: 0, y: -1, z: 0 } } };
sc.sys.patrols = [c2];
L.WATCH.forEach(function (r) { if (r.id === 'beat') r._when = r.when, r.when = function () { return null; }; });
var close = Infinity, went = null, dodged = false;
run(G, sc, 400, 0.25, beside(sc.id, far), function (t) {
  var f = L.focus(c2, sc.sys, t);
  if (!f) return;
  if (!went) went = c2.errand.name;
  var keepUp = sc.sys.patrols; sc.sys.patrols = [c2]; c2.live.mode = c2.mode;
  Sim.steerNpc(c2, sc.sys, t, 0.25, f); sc.sys.patrols = keepUp;
  close = Math.min(close, V.dist(c2.live.pos, f.pos));
  var hv = sc.sys._life.at[f.id]; if (hv && hv.rule === 'giveway') dodged = true;
});
L.WATCH.forEach(function (r) { if (r._when) { r.when = r._when; delete r._when; } });
check('with a ship waiting in the roads, she goes and looks at it', went && close < 5 && close > 1.5, went + ', to ' + close.toFixed(1) + ' km');
check('and the one she visits holds still for it', !dodged);

var wb = sc.sys.bodies.filter(function (q) { return q.kind === 'planet'; })[0], wc = Sim.bodyPosition(wb, sc.sys, sc.t), R = wb.radius;
function w3(x, y) { return V.add(wc, { x: x * R, y: y * R, z: 0 }); }
check('nobody flies home through a planet', L.worldBetween(sc.sys, sc.t, w3(2, 0), w3(-2, 0)) && !L.worldBetween(sc.sys, sc.t, w3(2, 0), w3(2, 1)));
check('a berth on the ground can be reached from above it and not from behind',
      !L.worldBetween(sc.sys, sc.t, w3(1.5, 0), w3(1, 0)) && L.worldBetween(sc.sys, sc.t, w3(-1.5, 0), w3(1, 0)));

console.log('--- who is that ---');
sc = scene(0); id = null;
/* Curiosity is drawn per ship, so ask until a scene has a curious one. */
var stared = 0, asked = 0;
for (var q = 0; q < 8; q++) {
  var sq = scene(q); if (!sq) break;
  var gq = game(sq, V.zero(), V.zero()); asked++;
  only(['look'], function () {
    var nigh = beside(sq.id, { x: 5, y: 0, z: 0 }); nigh(gq, sq.t); mind(sq, gq, { discipline: 0.3 });
    run(gq, sq, 20, 0.25, nigh); var w = entry(sq);
    if (w && w.rule === 'look') stared++;
  });
}
check('come in close and some of them turn to look, not all', stared > 0 && stared < asked, stared + ' of ' + asked);

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
