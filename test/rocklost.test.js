/* rocklost.test.js - a rock with your people on it (2026-12-13).
 *
 *     node test/rocklost.test.js
 *
 * A rock can be cut to nothing by a laser or broken by a torpedo. Astra
 * approved the rule on 2026-12-12: your own weapons refuse a rock your
 * people are on, in words; and if it is destroyed all the same, the outpost
 * and the port are lost and everybody on it becomes hands adrift to be
 * picked up - never dead. An ordinary hand adrift dies when the air runs
 * out, so these are in rescue pods, and that is pinned from both sides.
 */
'use strict';
var H = require('./headless-boot.js');
var G = H.G, V = global.V, Sim = global.Sim, Rings = global.Rings, Op = global.Outposts, Out = global.Outside, Cw = global.Crew, Mining = global.Mining, Combat = global.Combat, Save = global.Save;
var DAY = 86400, pass = 0, fail = 0;
function ok(n, c, d) {
  if (c) { pass++; console.log('  ok   ' + n + (d !== undefined ? '   ' + d : '')); }
  else { fail++; console.log('  FAIL  ' + n + (d !== undefined ? '   ' + d : '')); }
}
function frames(n, ms) { for (var i = 0; i < n; i++) H.frame(ms || 16); }
function said() { return G.message || ''; }
H.start(); G.tutorial = null; frames(3);
var field = null, found = [], s = G.ship;
(G.sys.belts || []).forEach(function (b) { (b.fields || []).forEach(function (f) {
  if (field) return; var got = [];
  for (var k = 0; k < f.count; k++) { var z = Rings.fieldMember(f, k, G.sys, G.t).size; if (z >= 0.12 && z < 0.3) got.push(k); }
  if (got.length > 1) { field = f; found = got; }
}); });
var RID = field.id + ':' + found[0], OTHER = field.id + ':' + found[1], rock = Sim.rockBody(G.sys, RID), key = ((G.here && G.here.id) || 'sys') + ':' + rock.rockRef.beltId;
G.claims = {}; G.claims[key] = { key: key, body: rock.rockRef.beltId, name: 'belt', t: G.t, until: G.t + 3650 * DAY };
G.surveys = {}; G.surveys[key] = { cov: 1 }; G.drones = []; G.outposts = []; G.stations = []; G.adrift = [];
s.crew = [Cw.make('Kes Lund', 'engineer', 5, 'e1'), Cw.make('Bo Quist', 'gunner', 2, 'g1'), Cw.make('Ana Voss', 'engineer', 4, 'e2'), Cw.make('Ida Roe', 'engineer', 2, 'e3'), Cw.make('Tam Orr', 'pilot', 2, 'p1')];
s.credits = 900000; var crew0 = s.crew.length;
/* Two founders and two engineers down there, and the port open. */
var op = Op.foundOnFoot(G, G.sys, G.t, rock, { lat: 0.3, lon: 0.4 }).outpost;
op.doneAt = G.t - 40 * DAY; op.announced = true; op.level = { work: 99, at: G.t - 30 * DAY, rate: 0, until: G.t + DAY }; op.levelSaid = true;
s.crew.filter(function (p) { return !p.out; }).slice(0, 2).forEach(function (p) { p.out = 'outpost'; p.outpost = op.id; });
op.dig = { work: Op.DIG_WORK, at: G.t - 1, rate: 0, stock: 0, paid: true }; op.team = [];
Op.tick(G, G.t, {}); frames(2);
var portId = op.portId;
ok('four people live on the rock', Op.teamAboardBooks(G, op).length === 4 && !!G.sys.byId[portId]);

console.log('--- your own weapons ---');
function face(id, gapKm) {                          // off a rock's sunlit side, nose on it, matched
  var b = Sim.rockBody(G.sys, id), bp = Sim.bodyPosition(b, G.sys, G.t), out = V.norm(V.scale(bp, -1));
  G.walk = null; G.eva = null; s.docked = null; s.landed = false; s.landedOn = null; s.landedAt = null; s.crashed = false; s.gravOn = false; s.gear = false; s.thrust = V.zero(); s.throttle = 0;
  s.pos = V.addScaled(bp, out, b.radius + gapKm); s.vel = V.clone(Sim.bodyVelocity(b, G.sys, G.t));
  s.fwd = V.scale(out, -1); s.up = V.norm(V.cross(s.fwd, Math.abs(s.fwd.z) < 0.9 ? { x: 0, y: 0, z: 1 } : { x: 1, y: 0, z: 0 })); s.right = V.cross(s.fwd, s.up);
  G.keys = {}; G.warpIndex = 0;
}
ok('occupied, in words', Op.occupied(G, RID) === 'your people are on it' && Op.occupied(G, OTHER) === null);
var gun = { range: 3, dmg: 1, mining: true, pulseTonnes: 5, piece: 2 }, lines = [], hooks = { say: function (l) { lines.push(l); }, sound: function () {} };
face(RID, 0.5); G.rockWear = {};
var r = Mining.cut(G.sys, G, G.t, gun, Infinity, hooks);
ok('your laser will not cut it', !!r && r.refused === 'your people are on it' && r.chunk === null && !G.rockWear[Mining.rockKey(G, { id: RID })], JSON.stringify(r && r.refused));
face(OTHER, 0.5);
var other = null; for (var i = 0; i < 20 && !(other && other.chunk); i++) other = Mining.cut(G.sys, G, G.t, gun, Infinity, hooks);
ok('the next rock along still cuts', !!other && !other.refused && G.rockWear[Mining.rockKey(G, { id: OTHER })].m > 0);
function load() { s.racks = { rocktorp: { n: 2 } }; s.missiles = 2; s.missileId = 'rocktorp'; G.torpCover = true; G.sys.missiles = []; }
face(RID, 2); load(); lines = [];
var lt = Combat.launchTorpedo(G.sys, G, G.t, 'rocktorp', hooks);
ok('nor a torpedo launch', !lt.ok && G.sys.missiles.length === 0 && lines[0] === 'Torpedo held  -  your people are on it', lines[0]);
ok('and the round is still in the rack', s.racks.rocktorp && s.racks.rocktorp.n === 2);
s.fwd = V.scale(s.fwd, -1); s.right = V.cross(s.fwd, s.up); G.torpCover = true; lines = [];
lt = Combat.launchTorpedo(G.sys, G, G.t, 'rocktorp', hooks);
ok('pointed away from it, she launches', lt.ok, lines[0]); G.sys.missiles = [];

console.log('--- destroyed all the same ---');
/* Standing on the pad when it goes. */
s.gear = true; var fr = Sim.standFrame(rock, G.sys.byId[portId], G.t);
s.pos = V.addScaled(Sim.bodyPosition(G.sys.byId[portId], G.sys, G.t), fr.up, 0.014); s.vel = Sim.surfaceVelocity(rock, s.pos, G.sys, G.t); s.fwd = fr.north; s.up = fr.up; s.right = V.cross(s.fwd, s.up);
for (i = 0; i < 600 && !s.landed; i++) H.frame(50); frames(3);
ok('(she is on the pad)', s.landed && !!Sim.onPad(s, G.sys, G.t));
var rep0 = JSON.stringify(G.crewRep || G.hallRep || null), rockVel = Sim.bodyVelocity(rock, G.sys, G.t);
var heard = []; G.messageUntil = 0;
G.shattered = {}; G.shattered[Mining.rockKey(G, { id: RID })] = G.t;
H.clock += 2000; for (i = 0; i < 3; i++) { H.frame(16); heard.push(said()); }
ok('outpost and port are gone', G.outposts.length === 0 && !G.sys.byId[portId] && !(G.sys.rockPads || []).length);
ok('it is said, with who got out', heard.some(function (l) { return /is destroyed\. The outpost is lost; .*Kes Lund.* got out in rescue pods - fly to them\./.test(l); }), heard.filter(function (l) { return /destroyed/.test(l); })[0]);
ok('she is adrift, not inside nothing', !s.landed && !s.docked && isFinite(s.pos.x) && V.dist(s.vel, rockVel) < 0.02);
/* Out of reach at once: the pods are picked up as she drifts among them. */
s.pos = V.addScaled(s.pos, s.up, 50); frames(1);
var left = G.adrift.length, back = Cw.present(s).length;
ok('everyone is adrift or already aboard, nobody dead', left + back === crew0 && left >= 1 && G.adrift.every(function (p) { return p.pod && !p.dead; }) && s.crew.length === crew0, left + ' in pods, ' + back + ' aboard');
ok('their line says so', Out.statusOf(G, s.crew.filter(function (p) { return p.out === 'adrift'; })[0]) === 'adrift in a rescue pod', Out.statusOf(G, s.crew.filter(function (p) { return p.out === 'adrift'; })[0]));

ok('and a lock is put on the first of them', !!G.navTarget && G.navTarget.kind === 'adrift', JSON.stringify(G.navTarget));

console.log('--- the pods ---');
/* Cast again by hand, so all four are out, well away from the ship. */
var who = s.crew.slice(0, 4); G.adrift = [];
Out.castAdrift(G, who, V.addScaled(s.pos, s.up, 80), s.vel, G.t);
ok('two hundred metres apart', G.adrift.length === 4 && Math.abs(V.dist(G.adrift[0].pos, G.adrift[1].pos) - 0.2) < 1e-6);
var snap = JSON.parse(JSON.stringify(Save.snapshot(G)));
ok('saved with pods out', snap.adrift ? snap.adrift.length === 4 && snap.adrift.every(function (p) { return p.pod; }) : JSON.stringify(snap).split('"pod":true').length === 5);
for (i = 0; i < 365; i++) Out.step(G, DAY, hooks, { noPickup: true });
ok('still alive a year on', G.adrift.length === 4 && !G.adrift.some(function (p) { return p.dead; }) && s.crew.length === crew0);
ok('listed on the comms band as what they are', global.Screens.commsContacts().some(function (c) { return /Kes Lund/.test(c.name) && /RESCUE POD/.test(c.name) && !/of air/.test(c.who); }));
var name0 = JSON.stringify(Out.rep(G)); s.thrust = V.zero();
for (i = 0; i < 12 && G.adrift.length; i++) { s.pos = V.clone(G.adrift[0].pos); s.vel = V.clone(G.adrift[0].vel); Out.step(G, 1e-6, hooks); }   // only the pods coast in here, not the ship
ok('flown to, they come aboard', Cw.present(s).length === crew0 && G.adrift.length === 0);
ok('and it costs your name nothing, nor earns it anything', JSON.stringify(Out.rep(G)) === name0, name0);
/* FOUND, A MONTH LATER (the branch review): they are on the nav list, a lock
 * on one holds, and they are still where the rock was - a pod coasting in a
 * straight line was four thousand kilometres off the rock's path in a day. */
G.adrift = []; s.pos = V.addScaled(Sim.bodyPosition(rock, G.sys, G.t), s.up, 40); s.vel = V.clone(Sim.bodyVelocity(rock, G.sys, G.t));
Out.castAdrift(G, s.crew.slice(0, 4), Sim.bodyPosition(rock, G.sys, G.t), Sim.bodyVelocity(rock, G.sys, G.t), G.t, RID);
var row = G.navRows().filter(function (x) { return x.kind === 'adrift'; });
ok('every pod is on the nav list', row.length === 4 && /RESCUE POD/.test(row[0].name) && Math.abs(row[0].range - 40) < 1, row.length + ', ' + (row[0] && row[0].name));
if (row[0]) G.navTarget = { kind: 'adrift', id: row[0].id }; frames(2);
ok('and a lock on one holds', !!G.navTarget && G.navTarget.kind === 'adrift');
var tWas = G.t; G.t += 30 * DAY; Out.step(G, 30 * DAY, hooks, { noPickup: true });
var offKm = G.adrift.map(function (p) { return V.dist(p.pos, Sim.bodyPosition(rock, G.sys, G.t)); });
ok('a month on they are still where the rock was', Math.max.apply(null, offKm) < 1, offKm.map(function (x) { return x.toFixed(2); }).join(' ') + ' km');
ok('and which rock is in the save', JSON.parse(JSON.stringify(Save.snapshot(G))).adrift === undefined || G.adrift.every(function (p) { return p.rail && p.rail.rock === RID; }));
G.t = tWas;
/* And somebody cast off the hull is who they always were. */
G.adrift = [{ id: 'c|p1', name: 'Tam Orr', role: 'pilot', rating: 2, pos: V.addScaled(s.pos, s.up, 80), vel: V.clone(s.vel), o2: 3600, sysKey: (G.here && G.here.id) || 'sys', dead: false }];
Out.step(G, 7200, hooks, { noPickup: true });
ok('a hand cast off the hull still runs out of air', G.adrift[0].dead === true);

Save.restore(G, snap, { enterSystem: G.enterSystem }); s = G.ship; frames(2);
ok('loaded with pods out', G.adrift.length === 4 && G.adrift.every(function (p) { return p.pod && !p.dead; }));

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
