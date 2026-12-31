/* rockport.test.js - the pad on a rock, and the port dug under it
 * (2026-12-13).
 *
 *     node test/rockport.test.js
 *
 * Astra: "I will want the port itself but it will only have one landing pad
 * and be mostly for just mining crew to habitate in". So: engineers dig from
 * a level site, what opens is a named place of yours with one pad, and the
 * pad holds any hull you set down on it - no grav-drive, no clearance, no
 * fee, no market, no traffic. It is made from the outpost's own record and
 * lives where the rock's stand-in does, in sys.byId and in none of the lists
 * the rest of the game walks: that is pinned too, because it is why a port
 * with no market cannot trip anything that assumes every port has one.
 */
'use strict';
var H = require('./headless-boot.js');
H.lazy = true;   // frames nobody reads are not drawn: measured for this file, see headless-boot.js (2026-12-29)
var G = H.G, V = global.V, Sim = global.Sim, Rings = global.Rings, Op = global.Outposts, Cl = global.Claims, Cw = global.Crew, R = global.Render, RS = global.RockShelf, Combat = global.Combat, Save = global.Save;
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
var RID = field.id + ':' + idx, rock = Sim.rockBody(G.sys, RID), key = ((G.here && G.here.id) || 'sys') + ':' + rock.rockRef.beltId;
function world(d) { return Sim.bodyFixedDir(rock, G.t, d, false); }
function dirOf(at) { var c = Math.cos(at.lat); return { x: c * Math.cos(at.lon), y: c * Math.sin(at.lon), z: Math.sin(at.lat) }; }
function atOf(d) { return { lat: Math.asin(Math.max(-1, Math.min(1, d.z))), lon: Math.atan2(d.y, d.x) }; }
function turned(d, m, w) { var ax = V.norm(V.cross(d, { x: Math.sin(w || 1), y: 0.3, z: Math.cos(w || 1) })); return V.rotateAroundAxis(d, ax, m / 1000 / Sim.rockGroundDir(rock, d.x, d.y, d.z)); }
function ready(hull, drive) {
  if (hull) { s.hullId = hull; s.dryMass = Combat.HULLS[hull].dryMass; s._deck = null; s._cockpit = null; }
  s.airlock = null; s.docked = null; s.dockOffset = null; s.tether = null; s.crashed = false; s.landed = false; s.landedOn = null; s.landedAt = null;
  s.thrust = V.zero(); s.throttle = 0; s.gear = true; s.fit = drive ? { utility0: 'gravdrive' } : {}; s.gravOn = !!drive; s.gravHold = null; s.padLeft = null; s.settled = false; s.gravQuietUntil = 0;
  G.walk = null; G.eva = null; G.aboard = null; G.viewMode = 'cockpit'; G.warpIndex = 0; G.navTarget = null; G.keys = {};
  Sim.refreshShip(s); s.hullHp = s.hullMax;
}
function landAt(d) {
  ready(null, true);
  s.pos = V.add(Sim.bodyPosition(rock, G.sys, G.t), V.scale(world(d), rock.radius + 0.004));
  s.landed = true; s.landedOn = rock; s.landedAt = Sim.landSpot(rock, G.sys, G.t, s.pos); s.settled = false; frames(3);
}
G.claims = {}; G.claims[key] = { key: key, body: rock.rockRef.beltId, name: 'belt', t: G.t, until: G.t + 3650 * DAY };
G.surveys = {}; G.surveys[key] = { cov: 1 };
s.crew = [Cw.make('Kes Lund', 'engineer', 5, 'e1'), Cw.make('Bo Quist', 'gunner', 2, 'g1'), Cw.make('Ana Voss', 'engineer', 5, 'e2'), Cw.make('Ida Roe', 'pilot', 2, 'p1')];
s.credits = 900000; s.drones = 4; G.drones = []; G.outposts = []; G.stations = [];
landAt({ x: 1, y: 0, z: 0 });
var t0 = G.t, r = Op.foundOnFoot(G, G.sys, G.t, rock, atOf(turned(dirOf(s.landedAt), 60))), op = r.outpost;
Cl.act(G, G.sys, G.t, atOf(turned(dirOf(s.landedAt), 140, 3))); G.drones[0].stripRate = 1e-9; G.drones[0].grade = 0.343 / Cl.DRONE_RATE;
var lists0 = [G.sys.bodies.length, (G.sys.ports || []).length, (G.sys.pads || []).length, (G.sys.traffic || []).length, G.stations.length].join();

console.log('--- the dig ---');
var t1 = t0 + 8 * DAY; Op.tick(G, t1, {}); G.t = t1; frames(2);
ok('not before it is level', /^the site is not level yet - \d+ days?$/.test(Op.postRefusal(G, G.sys, G.t)), Op.postRefusal(G, G.sys, G.t));
ok('and the page says the same', global.Screens.rockOutpostRows(G, G.sys, G.t, op).filter(function (x) { return x.label === 'Dig'; })[0].why === Op.postRefusal(G, G.sys, G.t));
G.t = t0 + 20 * DAY; Op.tick(G, G.t, {}); frames(2);
ok('level, and no station licence asked for', Op.postRefusal(G, G.sys, G.t) === null, Op.postRefusal(G, G.sys, G.t));
ok('the Guild brings the stores in', Op.contractStores(G, G.sys, G.t).ok);
var post = Op.postTeam(G, G.sys, G.t, {});
ok('two engineers go down', post.ok && op.team.length === 2 && !op.licence, post.text || post.why);
var lines = [], cr0 = null, doneAt = Op.digDoneAt(op);
Op.tick(G, doneAt - 1, {});
ok('not a second early', !op.port);
G.t = doneAt + 10; Op.tick(G, G.t, { say: function (l) { lines.push(l); } }); frames(2);
var port = G.sys.byId[op.portId];
ok('the dig opens a port', !!op.port && !!port && port.rockPad && port.habitat && port.parentBody === rock && port.name === op.portName, op.portName);
ok('and says what it is, and what it will take', lines.length === 1 && /is open/.test(lines[0]) && /ship of yours up to 55 m/.test(lines[0]), lines[0]);
ok('nothing in the lists the game walks', [G.sys.bodies.length, (G.sys.ports || []).length, (G.sys.pads || []).length, (G.sys.traffic || []).length, G.stations.length].join() === lists0 && !port.market, lists0);
cr0 = s.credits; Op.tick(G, G.t + 365 * DAY, {}); if (global.Stations) global.Stations.settle(G, G.t + 365 * DAY, {});
ok('no bill', s.credits === cr0);
ok('the people stay down there', Cw.present(s).length === 2 && Op.teamAboardBooks(G, op).length === 2 && global.Outside.statusOf(G, s.crew[0]) === 'at ' + op.portName, global.Outside.statusOf(G, s.crew[0]));
ok('its name is its own, and the same every time', Op.portNameFor(op) === op.portName && op.portName !== op.name);

console.log('--- the deck ---');
var m = R.rockPadMesh(), top = -Infinity, wide = 0;
m.v.forEach(function (v) { top = Math.max(top, v[2]); wide = Math.max(wide, Math.hypot(v[0], v[1])); });
ok('the deck is the drawn ground', top < 0.05 && wide < 20, (top * 1000).toFixed(0) + ' mm proud, ' + wide.toFixed(1) + ' m');

console.log('--- coming in with no grav-drive ---');
var siteDir = { x: op.site.c[0], y: op.site.c[1], z: op.site.c[2] };
function padUp() { var n = op.site.n; return world({ x: n[0], y: n[1], z: n[2] }); }
function padPos() { return Sim.bodyPosition(port, G.sys, G.t); }
function hang(d, gapKm) {
  var out = Sim.rockGroundDir(rock, d.x, d.y, d.z) + gapKm;
  s.pos = V.add(Sim.bodyPosition(rock, G.sys, G.t), V.scale(world(d), out)); s.vel = Sim.surfaceVelocity(rock, s.pos, G.sys, G.t);
  s.fwd = V.norm(V.cross(world(d), world({ x: 0.3, y: 0.2, z: 0.9 }))); s.up = world(d); s.right = V.cross(s.fwd, s.up);
}
function wait(n, until) { for (var i = 0; i < n; i++) { H.frame(50); if (until && until()) return i * 0.05; } return null; }
function offPadM() { var rel = V.sub(s.pos, padPos()), u = padUp(); return { out: V.len(V.sub(rel, V.scale(u, V.dot(rel, u)))) * 1000, up: V.dot(rel, u) * 1000 }; }
var hulls = Object.keys(Combat.HULLS);
ready('talon', false); hang(siteDir, 0.2); s.gear = false; frames(3);
ok('gear up: held off, and told', !s.landed && /gear down/i.test(said()), said());
s.gear = true;
var secs = wait(4000, function () { return s.landed; }), o = offPadM();
ok('gear down: the pad takes her in', s.landed && s.landedOn === rock && !s.crashed && o.out < 20, (secs || 0).toFixed(0) + ' s, ' + o.out.toFixed(1) + ' m from the middle');
ok('no damage', s.hullHp === s.hullMax);
frames(3);
ok('level on it', V.dot(s.up, padUp()) > 0.99999);
var fr0 = Sim.standFrame(rock, port, G.t);
ok('and square to it', Math.abs(V.dot(s.fwd, fr0.north)) > 0.9999, V.dot(s.fwd, fr0.north).toFixed(6));
/* From dead opposite, the rock between: carried, not dropped where she is. */
ready('talon', false); hang({ x: -siteDir.x, y: -siteDir.y, z: -siteDir.z }, 0.25);
secs = wait(12000, function () { return s.landed; }); o = offPadM();
ok('from the far side of the rock, carried round to it', s.landed && !s.crashed && o.out < 20, (secs || 0).toFixed(0) + ' s, ' + o.out.toFixed(1) + ' m from the middle');
/* And from all round it. Dead opposite the pad she was once counted as
 * touching it, through the rock, and set down from two hundred metres up. */
var wrong = [], slow = 0;
for (var dq = 0; dq < 10; dq++) {
  ready('talon', false); var e0 = V.norm({ x: -siteDir.x + 0.25 * Math.sin(dq), y: -siteDir.y + 0.25 * Math.cos(dq * 1.7), z: -siteDir.z + 0.2 * Math.sin(dq * 2.3) }); hang(e0, 0.3);
  var tt = 0, jump = 0, pv = V.clone(s.pos), pb = Sim.bodyPosition(rock, G.sys, G.t);
  for (var z1 = 0; z1 < 8000 && !s.landed; z1++) { H.frame(50); var nb = Sim.bodyPosition(rock, G.sys, G.t); jump = Math.max(jump, V.dist(V.sub(s.pos, nb), V.sub(pv, pb))); pv = V.clone(s.pos); pb = nb; tt += 0.05; }
  if (!s.landed || s.crashed || s.hullHp !== s.hullMax || offPadM().out > 5 || jump > 0.012) wrong.push(dq + ': ' + s.landed + ' ' + offPadM().out.toFixed(0) + ' m, jump ' + (jump * 1000).toFixed(1));
  slow = Math.max(slow, tt);
}
ok('from ten places over there, every one onto the pad, unhurt, with no jump', wrong.length === 0, (wrong.join('; ') || 'slowest ' + slow.toFixed(0) + ' s'));
/* A ship with a drive of her own still chooses where she sits. */
ready('talon', true); var elsewhere = turned(siteDir, 110, 4); hang(elsewhere, 0.06);
wait(4000, function () { return s.landed; }); o = offPadM();
ok('with a drive, she may land elsewhere on it', s.landed && o.out > 40, o.out.toFixed(0) + ' m off');
/* Lifting off from there is leaving the rock, pad and all. */
s.throttle = 1; var lo = Sim.liftOff(s, G.sys, G.t); s.throttle = 0; s.gravOn = false; s.settled = false;
var taken = false; for (var lq = 0; lq < 400; lq++) { H.frame(50); if (s.landed || (s.gravHold && s.gravHold.pad)) taken = true; }
ok('lifted off from elsewhere on the rock, the pad leaves her be', lo.ok && !taken, said());
/* Under time warp she is still set down ON it (the branch review: at 500x she
 * came down 29 m to one side and was told she was on the pad). */
var offs = [], worstOff = 0;
[4, 6, 9].forEach(function (wi) {
  ready('talon', false); hang(siteDir, 0.3); frames(2);
  for (var wq = 0; wq < 600 && !s.landed; wq++) { G.warpIndex = wi; H.frame(16); }
  var wo = s.landed ? offPadM().out : 999;
  worstOff = Math.max(worstOff, wo); offs.push(s.landed ? wo.toFixed(1) : 'never'); G.warpIndex = 0; frames(3);
});
ok('at any warp you ask for, onto the pad', worstOff < 5 && s.hullHp === s.hullMax, offs.join(', ') + ' m');
var worstGap = 0, worstId = '', tried = 0;
hulls.forEach(function (id) {
  if (R.hullLength({ hullId: id, fit: {}, dryMass: Combat.HULLS[id].dryMass }) > Sim.PAD_MAX) return;
  ready(id, false); hang(siteDir, 0.012); if (wait(600, function () { return s.landed; }) === null) { worstGap = 99; worstId = id + ' never landed'; return; }
  frames(3); tried++;
  var f = R.hullFit(s), gap = Math.abs(offPadM().up + f.ground);
  if (gap > worstGap) { worstGap = gap; worstId = id; }
});
ready('meridian', false); hang(siteDir, 0.05); frames(60);
ok('a liner is told she will not fit', !s.landed && /too small for her/.test(said()), said());
ok('each hull that can use it stands on the deck', tried === 18 && worstGap < 0.3, tried + ' hulls, worst ' + worstGap.toFixed(3) + ' m (' + worstId + ')');

console.log('--- staying, leaving ---');
ready('talon', false); hang(siteDir, 0.05); wait(2000, function () { return s.landed; }); frames(3);
var b0 = Sim.bodyFixedDir(rock, G.t, V.sub(s.pos, padPos()), true); G.t += 30 * DAY; frames(3);
var b1 = Sim.bodyFixedDir(rock, G.t, V.sub(s.pos, padPos()), true);
ok('and stays there as the rock turns', s.landed && V.dist(b0, b1) * 1000 < 0.01, (V.dist(b0, b1) * 1e6).toFixed(3) + ' mm');
/* Saved on the pad, loaded on the pad, in a system that never saw the rock. */
var snap = JSON.parse(JSON.stringify(Save.snapshot(G))), upWas = V.dot(s.up, padUp());
Save.restore(G, snap, { enterSystem: G.enterSystem }); s = G.ship; op = G.outposts[0]; rock = G.sys.byId[RID]; port = G.sys.byId[op.portId]; frames(3);
ok('saved on the pad, loaded on the pad', s.landed && s.landedOn && s.landedOn.id === RID && !!port && port.rockPad && offPadM().out < 20 && V.dot(s.up, padUp()) > 0.99999, 'was ' + upWas.toFixed(6));
/* From where she stands (2026-12-24): U put her thirty metres up in the
 * frame it was pressed, and these two asked for the thirty. */
var stoodAt = offPadM().up;
H.key('u'); frames(2);
ok('U and she is away, climbing from the deck and not put up over it', !s.landed && !s.docked && offPadM().up > stoodAt && offPadM().up < stoodAt + 1, said() + ', ' + (offPadM().up - stoodAt).toFixed(2) + ' m up');
var min = Infinity; wait(1200, function () { min = Math.min(min, offPadM().up); return false; });
ok('and is not pulled straight back', !s.landed && min > stoodAt && offPadM().up > 25, offPadM().up.toFixed(0) + ' m up a minute on');
hang(siteDir, 0.9); frames(3); hang(siteDir, 0.1);
ok('come back, and it takes her again', wait(3000, function () { return s.landed; }) !== null);
frames(3);

console.log('--- finding it ---');
H.key('u'); frames(2); hang(siteDir, 3); frames(2);
var row = G.navRows().filter(function (x) { return x.id === op.portId; })[0];
ok('it is on the nav list', !!row && row.name === op.portName && Math.abs(row.range - 3) < 0.1, row && row.range.toFixed(2) + ' km');
G.navTarget = { kind: 'body', id: op.portId }; frames(2);
ok('a lock on it holds', !!G.navTarget && G.navTarget.id === op.portId);
H.key('t'); frames(1);
ok('the autopilot says how to come in', !G.autodock && !G.dockTarget && new RegExp(op.portName + ' has no tug').test(said()), said());

console.log('--- every page, with it there ---');
var threw = [], err0 = console.error; console.error = function (e) { threw.push(String((e && e.stack) || e).slice(0, 300)); };
function tryIt(name, fn) { try { fn(); } catch (e) { threw.push(name + ': ' + String(e.stack || e).slice(0, 300)); } }
function pages(where) {
  ['F1', 'F2', 'F3', 'F4', 'F5', 'F6', 'F7', 'F8', 'F9', 'F10'].forEach(function (k) {
    tryIt(where + ' ' + k, function () { H.key(k); frames(6); H.key(k, true); frames(4); ['ArrowDown', 'ArrowUp', 'Tab'].forEach(function (q) { H.key(q); frames(2); }); G.panel = 0; frames(1); });
  });
}
pages('locked in flight');
tryIt('map', function () { G.viewMode = 'orbit'; frames(4); G.viewMode = 'map'; frames(4); G.viewMode = 'cockpit'; frames(2); });
G.cruise = null; G.autodock = null; ready('talon', false); hang(siteDir, 0.05); wait(2000, function () { return s.landed; }); frames(3);
ok('down on it again', s.landed);
pages('on the pad');
G.viewMode = 'cockpit'; G.panel = 0; if (!s.landed) console.log('   (left it during the pages: ' + said() + ')');
tryIt('two days of it', function () { for (var q = 0; q < 200; q++) { G.t += 864; H.frame(50); } });
tryIt('mission boards', function () { (G.sys.ports || []).slice(0, 6).forEach(function (p) { if (global.Missions && global.Missions.board) global.Missions.board(p, G.sys, G.t, G); }); });
console.error = err0;
ok('nothing throws', threw.length === 0, threw[0]);
ok('and she is still on her pad', s.landed && offPadM().out < 20, s.landed + ' ' + offPadM().out.toFixed(1) + ' m  ' + said());

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
