/* habitat.test.js - off the ship, over the pad, down the elevator and into
 * the quarters under the rock, and back (2026-12-13).
 *
 *     node test/habitat.test.js
 *
 * Astra: "upon which a landing pad with elevator can be set up", and of what
 * is at the bottom of it: "mostly for just mining crew to habitate in". One
 * unbroken walk through the whole game, and the people you left there are
 * the people you find.
 */
'use strict';
var H = require('./headless-boot.js');
H.lazy = true;   // frames nobody reads are not drawn: measured for this file, see headless-boot.js (2026-12-29)
var G = H.G, V = global.V, Sim = global.Sim, Rings = global.Rings, Op = global.Outposts, Cl = global.Claims, Cw = global.Crew, R = global.Render, Walk = global.Walk, Combat = global.Combat;
var DAY = 86400, pass = 0, fail = 0;
function ok(n, c, d) {
  if (c) { pass++; console.log('  ok   ' + n + (d !== undefined ? '   ' + d : '')); }
  else { fail++; console.log('  FAIL  ' + n + (d !== undefined ? '   ' + d : '')); }
}
function frames(n, ms) { for (var i = 0; i < n; i++) H.frame(ms || 16); }
function said() { return G.message || ''; }
H.start(); G.tutorial = null; frames(3);
var field = null, idx = -1, s = G.ship;
(G.sys.belts || []).forEach(function (b) { (b.fields || []).forEach(function (f) {
  for (var k = 0; k < f.count && !field; k++) { var z = Rings.fieldMember(f, k, G.sys, G.t).size; if (z >= 0.12 && z < 0.2) { field = f; idx = k; } }
}); });
var rock = Sim.rockBody(G.sys, field.id + ':' + idx), key = ((G.here && G.here.id) || 'sys') + ':' + rock.rockRef.beltId;
G.claims = {}; G.claims[key] = { key: key, body: rock.rockRef.beltId, name: 'belt', t: G.t, until: G.t + 3650 * DAY };
G.surveys = {}; G.surveys[key] = { cov: 1 }; G.drones = []; G.outposts = [];
s.crew = [Cw.make('Kes Lund', 'engineer', 5, 'e1'), Cw.make('Bo Quist', 'gunner', 2, 'g1'), Cw.make('Ana Voss', 'engineer', 4, 'e2'), Cw.make('Ida Roe', 'medic', 2, 'm1')];
s.credits = 900000;
/* The port, made by its own rules with the waiting taken out. */
var r = Op.foundOnFoot(G, G.sys, G.t, rock, { lat: 0.3, lon: 0.4 }), op = r.outpost;
op.doneAt = G.t - 40 * DAY; op.announced = true; op.level = { work: 99, at: G.t - 30 * DAY, rate: 0, until: G.t + DAY }; op.levelSaid = true;
op.dig = { work: Op.DIG_WORK, at: G.t - 1, rate: 0, stock: 0, paid: true }; op.team = [];
Op.tick(G, G.t, {}); frames(2);
var port = G.sys.byId[op.portId];
function land(hull) {
  s.hullId = hull; s.dryMass = Combat.HULLS[hull].dryMass; s._deck = null; s._cockpit = null; s.airlock = null;
  s.docked = null; s.dockOffset = null; s.tether = null; s.crashed = false; s.landed = false; s.landedOn = null; s.landedAt = null; s.padLeft = null;
  s.thrust = V.zero(); s.throttle = 0; s.gear = true; s.fit = {}; s.gravOn = false; s.settled = false;
  G.walk = null; G.eva = null; G.aboard = null; G.viewMode = 'cockpit'; G.keys = {}; Sim.refreshShip(s);
  var fr = Sim.standFrame(rock, port, G.t);
  s.pos = V.addScaled(Sim.bodyPosition(port, G.sys, G.t), fr.up, 0.014); s.vel = Sim.surfaceVelocity(rock, s.pos, G.sys, G.t);
  s.fwd = V.clone(fr.north); s.up = V.clone(fr.up); s.right = V.cross(s.fwd, s.up);
  for (var i = 0; i < 600 && !s.landed; i++) H.frame(50);
  frames(3);
}
function atFoot() {
  var p = R.shipInterior(s).plan, rp = p.ramp;
  G.startShipWalk('aboard');
  var a = s.airlock; a.side = 'out'; a.ramp = 1; a.want = 1; a.cycle = null;
  var w = G.walk; w.plan = p.decks ? p.decks.main : p; w.outside = false;
  w.x = (rp.x0 + rp.x1) / 2; w.z = rp.mode === 'lift' ? (rp.foot + rp.hinge) / 2 : rp.hinge - rp.len * Math.cos(rp.angle) + 0.05;
}
function headM() {                                  // the walker's feet from the elevator, over the pad, metres
  var fr = Sim.standFrame(rock, port, G.t), c = V.add(Sim.bodyPosition(port, G.sys, G.t), V.scale(fr.right, R.LIFT_HEAD.x / 1000));
  var rel = V.sub(G.eva.pos, c), h = V.dot(rel, fr.up);
  return V.len(V.sub(rel, V.scale(fr.up, h))) * 1000;
}

console.log('--- onto the pad ---');
land('talon');
ok('down on the pad, no grav-drive aboard', s.landed && !!Sim.onPad(s, G.sys, G.t) && !Sim.hasGravDrive(s));
atFoot(); frames(3);
ok('out of the ship is the pad, on foot', !!(G.eva && G.eva.on) && !G.walk, said());
ok('no grav-drive needed', G.rockHold(rock) === null);
ok('and the HUD says what holds you', (H.texts || []).some(function (t) { return /held by the pad/.test(t); }));

console.log('--- the elevator head ---');
var minGap = Infinity, who = '';
Object.keys(Combat.HULLS).forEach(function (id) {
  var sh = { hullId: id, fit: {}, dryMass: Combat.HULLS[id].dryMass, gear: true }, L = R.hullLength(sh);
  if (L > Sim.PAD_MAX) return;
  var g = R.hullFit(sh).ground;
  R.hullPreviewMesh(id, sh).v.forEach(function (v) {
    if (v[1] * L * 1000 - g > R.LIFT_HEAD.tall + 0.5 || Math.abs(v[2] * L * 1000) > R.LIFT_HEAD.half + 1) return;      // above it, or fore and aft of it
    var gap = R.LIFT_HEAD.x - R.LIFT_HEAD.half - Math.abs(v[0]) * L * 1000;
    if (gap < minGap) { minGap = gap; who = id; }
  });
});
ok('the elevator head clears every hull', minGap > 1, minGap.toFixed(2) + ' m (' + who + ')');
var hm = R.liftHeadMesh(), far = 0, lo = 9, hi = 0;
hm.v.forEach(function (v) { far = Math.max(far, Math.hypot(v[0], v[1])); lo = Math.min(lo, v[2]); hi = Math.max(hi, v[2]); });
ok('and stands on the levelled floor', far < 19.5 && lo < 0 && lo > -0.5 && Math.abs(hi - R.LIFT_HEAD.tall) < 0.6, far.toFixed(1) + ' m out, ' + hi.toFixed(1) + ' m tall');
/* Walk to it from the ramp, and into it. */
var on = G.eva.on;
function steer() {
  var fr = Sim.standFrame(rock, port, G.t), c = V.add(Sim.bodyPosition(port, G.sys, G.t), V.add(V.scale(fr.right, R.LIFT_HEAD.x / 1000), V.scale(fr.north, steer.n / 1000)));
  var v = Sim.bodyFixedDir(rock, G.t, V.sub(c, G.eva.pos), true); v = V.sub(v, V.scale(on.n, V.dot(v, on.n)));
  on.f = V.norm(v); return V.len(v) * 1000;
}
steer.n = 14; H.key('w'); for (var q = 0; q < 3000 && steer() > 1; q++) H.frame(16);
steer.n = 0; for (q = 0; q < 900; q++) { steer(); H.frame(16); }
H.keyup('w'); frames(2);
ok('you can walk to it, and not through it', headM() > 1.7 && headM() < 3.5, headM().toFixed(2) + ' m from its middle');
ok('the prompt is there', (H.texts || []).some(function (t) { return /E {2}- {2}the elevator/.test(t); }));

console.log('--- down ---');
H.key('e'); frames(3);
ok('E at the head: down to the habitat', !!G.walk && !G.eva && !!G.walk.plan.habitat && !G.walk.ship, said());
frames(60);
ok('and you stay there', !!G.walk && !!G.walk.plan.habitat);
var plan = G.walk.plan;
/* Every room, walked: a flood over the standable floor from where you came in. */
var seen = {}, queue = [[Math.round(plan.spawn.x / 0.25), Math.round(plan.spawn.z / 0.25)]], rooms = {};
seen[queue[0].join()] = 1;
while (queue.length) {
  var c = queue.pop(), rm = Walk.roomAt(plan, c[0] * 0.25, c[1] * 0.25); if (rm) rooms[rm.id] = (rooms[rm.id] || 0) + 1;
  [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(function (d) {
    var n = [c[0] + d[0], c[1] + d[1]], k = n.join();
    if (!seen[k] && Walk.standable(plan, n[0] * 0.25, n[1] * 0.25)) { seen[k] = 1; queue.push(n); }
  });
}
var unreachable = plan.rooms.filter(function (x) { return !(rooms[x.id] > 8); }).map(function (x) { return x.id; });
ok('every room is reachable on foot', plan.rooms.length === 5 && unreachable.length === 0, plan.rooms.map(function (x) { return x.label; }).join(', ') + (unreachable.length ? ' NOT ' + unreachable : ''));
ok('and everything in them', plan.items.filter(function (it) { return !it.silent; }).every(function (it) {
  return Object.keys(seen).some(function (k) { var p = k.split(','); return Math.hypot(p[0] * 0.25 - it.x, p[1] * 0.25 - it.z) < 1.8 && Walk.roomAt(plan, p[0] * 0.25, p[1] * 0.25) === Walk.roomAt(plan, it.x, it.z); });
}));
var bad = plan.items.filter(function (it) { return ['market', 'bar', 'yard', 'freight', 'tradeterm', 'mine', 'fleet', 'other'].indexOf(it.kind) >= 0; });
ok('no market, bar, yard or freight', bad.length === 0);
ok('the same quarters every visit', JSON.stringify(Walk.rockLayout(op.portId, { people: 2 }).rooms) === JSON.stringify(Walk.rockLayout(op.portId, { people: 2 }).rooms));
ok('a bunk each, and never fewer than four', Walk.rockLayout('x', { people: 2 }).bunks === 4 && Walk.rockLayout('x', { people: 7 }).bunks >= 7);
var sc = G.npcSceneNow(), met = (sc ? sc.people : []).map(function (p) { return p.id; }), expected = Op.teamAboardBooks(G, op).map(function (p) { return p.id; });
ok('your people are there', met.slice().sort().join() === expected.slice().sort().join() && met.length === 2, met.join(' '));
ok('standing where there is floor', sc.people.every(function (p) { return Walk.standable(plan, p.post.x, p.post.z); }));
ok('each in a place of their own', Math.hypot(sc.people[0].post.x - sc.people[1].post.x, sc.people[0].post.z - sc.people[1].post.z) > 0.7);
function use(kind) { var it = plan.items.filter(function (x) { return x.kind === kind; })[0]; G.walk.near = it; G.useNear(); frames(2); return it; }
use('rockstores');
ok('the stores open the outpost\'s page', G.rockOutpostPanel === op.id);
H.key('Escape'); frames(2);
var n0 = Cw.present(s).length; use('rockcrew');
ok('fetching them back works from here', Cw.present(s).length === n0 + 2, said());
frames(2);
ok('and they are not still standing there', G.npcSceneNow().people.length === 0);

use('rockcrew');
ok('with nobody there, the same board leaves two of them', Cw.present(s).length === n0 && Op.teamAboardBooks(G, op).length === 2 && s.crew[0].out === 'outpost', said());
frames(2);
ok('and there they are', G.npcSceneNow().people.length === 2);
var crewRow = global.Screens.rockOutpostRows(G, G.sys, G.t, op).filter(function (x) { return x.label === 'Crew'; })[0];
ok('the page offers whichever of the two makes sense', crewRow.button.label === 'FETCH BACK' && !crewRow.why, crewRow.value);

console.log('--- up ---');
use('rocklift');
ok('and up again beside the ship', !!(G.eva && G.eva.on) && !G.walk && headM() < 4 && s.landed, G.eva ? headM().toFixed(2) + ' m from the head' : 'not out');
/* Back aboard by the ramp. */
var md = Sim.bodyFixedDir(rock, G.t, V.sub(G.rampFootWorld(s).world, Sim.bodyPosition(rock, G.sys, G.t)), true), l = V.len(md);
G.eva.on.d = { x: md.x / l, y: md.y / l, z: md.z / l }; frames(2); H.key('e'); frames(2);
ok('and home up the ramp', !G.eva && !!G.walk && !!G.walk.ship);
/* A hull with a lift instead of a ramp. */
land('sump'); atFoot(); frames(3);
ok('a lift hull lets you off the same', !!(G.eva && G.eva.on));

console.log('--- your people are your people ---');
/* The branch review's: each of these lost you the people you had left safe. */
var lives = function () { return Op.teamAboardBooks(G, op).map(function (p) { return p.name; }).sort().join(); }, names = lives();
ok('(two live there)', names === 'Ana Voss,Kes Lund', names);
/* You keep this hull and buy another: her crew go into the fleet record. */
G.fleet = [{ id: 'old', name: 'Old hull', port: null, crew: s.crew, wagesTo: G.t, berthTo: G.t, order: {} }]; s.crew = [];
Op.tick(G, G.t, {});
ok('changed ships: they are still there, and still yours', lives() === names && G.fleet[0].crew.length === 2 && G.fleet[0].crew.every(function (p) { return !p.out; }), lives() + ' / gone with the old hull: ' + G.fleet[0].crew.map(function (p) { return p.name; }).join());
G.fleet = []; if (!s.crew.length) s.crew = [];
/* You are killed in flight. */
var both = s.crew.slice(); s.crew.push(Cw.make('Bo Quist', 'gunner', 2, 'g1'));
Combat.stripForRespawn(s);
ok('your ship lost: those aboard are gone, those under the rock are not', lives() === names && s.crew.length === 2, lives());
s.crew = both.slice(); s.crew.push(Cw.make('Tam Orr', 'pilot', 5, 'p9'));
/* And a week nobody is paid: the hands aboard walk off. */
s.credits = 0; s.wagesTo = G.t - 60 * DAY; global.Fleet.settle(G, G.t);
ok('unpaid: the same', lives() === names && !s.crew.some(function (p) { return p.name === 'Tam Orr'; }), s.crew.map(function (p) { return p.name; }).join());
s.crew = both.slice();

console.log('--- the rock goes while you are down there ---');
s.credits = 1000; land('talon'); atFoot(); frames(3);
var fr9 = Sim.standFrame(rock, port, G.t), q9 = Sim.bodyFixedDir(rock, G.t, V.add(fr9.pos, V.add(V.scale(fr9.right, 0.0168), V.scale(fr9.north, 0.0025))), true), l9 = V.len(q9);
G.eva.on.d = { x: q9.x / l9, y: q9.y / l9, z: q9.z / l9 }; frames(2); H.key('e'); frames(3);
ok('(below)', !!G.walk && !!G.walk.habitat);
G.adrift = []; G.shattered = {}; G.shattered[global.Mining.rockKey(G, { id: rock.id })] = G.t; H.clock += 2000; frames(4);
ok('you are in your ship, and they are out', !G.walk && !G.eva && !s.landed && G.outposts.length === 0 && G.adrift.length + Cw.present(s).length === 2, G.adrift.length + ' in pods');

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
