/* rockoutpostscreen.test.js - the rock outpost you can see and run
 * (2026-12-13).
 *
 *     node test/rockoutpostscreen.test.js
 *
 * Nothing in the game drew an outpost or had a page for one: a world's is
 * run from the survey map's cells, and a rock has no map. Pinned: what the
 * page says at each stage, that a button that will not work says why in the
 * same words the rule itself uses, how it opens and shuts, and that the
 * model is a closed thing standing on the ground.
 */
'use strict';
var H = require('./headless-boot.js');
var G = H.G, V = global.V, Sim = global.Sim, Rings = global.Rings, Op = global.Outposts, Cl = global.Claims, Cw = global.Crew, Sc = global.Screens, R = global.Render;
var DAY = 86400, pass = 0, fail = 0;
function ok(n, c, d) {
  if (c) { pass++; console.log('  ok   ' + n + (d !== undefined ? '   ' + d : '')); }
  else { fail++; console.log('  FAIL  ' + n + (d !== undefined ? '   ' + d : '')); }
}
function frames(n, ms) { for (var i = 0; i < n; i++) H.frame(ms || 16); }
H.start(); G.tutorial = null; frames(3);
var field = null, idx = -1, s = G.ship;
(G.sys.belts || []).forEach(function (b) { (b.fields || []).forEach(function (f) {
  for (var k = 0; k < f.count && !field; k++) { var z = Rings.fieldMember(f, k, G.sys, G.t).size; if (z >= 0.15 && z < 0.4) { field = f; idx = k; } }
}); });
var rock = Sim.rockBody(G.sys, field.id + ':' + idx), key = ((G.here && G.here.id) || 'sys') + ':' + rock.rockRef.beltId;
function land() {
  var bs = Rings.rockBasis({ spin: rock.rockRef.spin }, G.t);
  s.docked = null; s.dockOffset = null; s.tether = null; s.crashed = false; s.thrust = V.zero(); s.throttle = 0; s.gear = true;
  s.fit = { utility0: 'gravdrive' }; s.gravOn = true; Sim.refreshShip(s);
  s.pos = V.add(Sim.bodyPosition(rock, G.sys, G.t), V.scale(bs.right, rock.radius + 0.004));
  s.landed = true; s.landedOn = rock; s.landedAt = Sim.landSpot(rock, G.sys, G.t, s.pos); s.settled = false;
  G.walk = null; G.eva = null; G.aboard = null; G.viewMode = 'cockpit'; frames(3);
}
land();
G.claims = {}; G.claims[key] = { key: key, body: rock.rockRef.beltId, name: 'belt', t: G.t, until: G.t + 3650 * DAY };
G.surveys = {}; G.surveys[key] = { cov: 1 };
s.crew = [Cw.make('Kes Lund', 'engineer', 3, 'e1'), Cw.make('Bo Quist', 'gunner', 2, 'g1'), Cw.make('Ana Voss', 'engineer', 4, 'e2')];
s.credits = 500000; s.drones = 4; G.drones = []; G.outposts = []; G.stations = [];
/* Out on foot, `m` metres from her, facing away. */
function outAt(m) {
  var a = s.landedAt, c = Math.cos(a.lat), d = { x: c * Math.cos(a.lon), y: c * Math.sin(a.lon), z: Math.sin(a.lat) };
  var ax = V.norm(V.cross(d, { x: 0.2, y: 0.3, z: 0.9 })), e = V.rotateAroundAxis(d, ax, m / 1000 / Sim.rockGroundDir(rock, d.x, d.y, d.z));
  G.eva = global.Eva.start({ pos: s.pos, vel: s.vel, fwd: s.fwd, up: s.up });
  G.eva.on = global.RockWalk.start(rock.id, e, V.cross(ax, d), function (x, y, z) { var g = Sim.rockFace(rock, x, y, z); return { r: g.r * rock.radius, n: g.n }; });
  frames(2);
}
outAt(60);
H.key('f'); frames(2);
var op = G.outposts[0];
ok('F founds it where you stand', !!op && op.rock.i === idx, G.message);
function dirOf(at) { var c = Math.cos(at.lat); return { x: c * Math.cos(at.lon), y: c * Math.sin(at.lon), z: Math.sin(at.lat) }; }
function offM() { var d = dirOf(op.at), r = Sim.rockGroundDir(rock, d.x, d.y, d.z); return Math.acos(Math.min(1, V.dot(d, G.eva.on.d))) * r * 1000; }
ok('and you step back out of its way', offM() > 5 && offM() < 8, offM().toFixed(1) + ' m');

function rows(t) { var o = {}; Sc.rockOutpostRows(G, G.sys, t === undefined ? G.t : t, op).forEach(function (r) { o[r.label] = r; }); return o; }
function at(days) { var t = op.orderedAt + days * DAY; Op.tick(G, t, {}); return t; }
var r = rows();
ok('five rows', Sc.rockOutpostRows(G, G.sys, G.t, op).map(function (x) { return x.label; }).join() === 'Bins,Crew,Site,Dig,Stores');
ok('building: says when it stands', /stands in 5 days/.test(r.Dig.value) && /still being built/.test(r.Bins.why), r.Dig.value + ' / ' + r.Bins.why);
ok('who is down there', /Kes Lund/.test(r.Crew.value) && /Ana Voss/.test(r.Crew.value), r.Crew.value);
var t1 = at(6); r = rows(t1);
ok('standing, no drone', r.Site.value === 'needs a drone on this rock', r.Site.value);
ok('empty, says the rule\'s own words', !!r.Bins.why && r.Bins.why === Op.collectAll(G, G.sys, t1, op).why, r.Bins.why);
/* A drone, and time. */
var bs0 = dirOf(op.at), far = V.norm(V.add(bs0, { x: 0.5, y: -0.4, z: 0.2 }));
G.t = t1; var pl = Cl.act(G, G.sys, t1, { lat: Math.asin(far.z), lon: Math.atan2(far.y, far.x) });
G.drones[0].grade = 0.343 / Cl.DRONE_RATE; G.drones[0].stripRate = 1e-9;
Op.tick(G, t1, {}); var t2 = t1 + 4.4 * DAY; Op.tick(G, t2, {}); r = rows(t2);
ok('levelling, with a percent and the days left', /^levelling 4[0-9]%, 6 days$/.test(r.Site.value), r.Site.value + ' ' + (pl.why || ''));
ok('the bins by what is in them', /^1 t of /.test(r.Bins.value) && r.Bins.button.label === 'EMPTY' && !r.Bins.why, r.Bins.value);
G.claims[key].until = t2; Op.tick(G, t2 + 5, {}); r = rows(t2 + DAY);
ok('claim lapsed', /^claim lapsed/.test(r.Site.value), r.Site.value);
G.claims[key].until = t2 + 3650 * DAY; Op.tick(G, t2 + DAY, {});
var t3 = t2 + 30 * DAY; Op.tick(G, t3, {}); G.t = t3; r = rows(t3);
ok('level', r.Site.value === 'level', r.Site.value);
ok('a button that will not work says why, in the rule\'s words', r.Dig.why === Op.postRefusal(G, G.sys, t3) && r.Stores.why === Op.contractRefusal(G, G.sys, t3) && r.Crew.why === Op.recallRefusal(G, G.sys, t3),
   [r.Dig.why, r.Stores.why, r.Crew.why].join(' | '));
/* A dig, set down by hand here (rockport.test.js has the rule for starting one). */
op.dig = { work: 30, at: t3, rate: 0, stock: 20, paid: true }; op.team = [{ id: 'c|e1', name: 'Kes Lund', rating: 3 }]; op.dig.rate = Op.teamRate(op);
r = rows(t3);
ok('digging', /1 digging, 25%/.test(r.Dig.value) && /^20 t of alloys on site, 10 t short/.test(r.Stores.value), r.Dig.value + ' / ' + r.Stores.value);
var t4 = Op.stallAt(op) + DAY; r = rows(t4);
ok('stalled', /STALLED/.test(r.Dig.value), r.Dig.value);
ok('alloys aboard: the button is UNLOAD', (function () { s.cargo.alloys = 5; var q = rows(t4).Stores; delete s.cargo.alloys; return q.button.label === 'UNLOAD'; })());
delete op.dig; op.team = [];

console.log('--- opening it ---');
G.t = t3; land(); outAt(60); frames(2);
var dd = dirOf(op.at);
/* Walk at it from twelve metres: stopped at five. */
var ax2 = V.norm(V.cross(dd, { x: 0.1, y: 0.9, z: 0.2 })), st = V.rotateAroundAxis(dd, ax2, 0.012 / Sim.rockGroundDir(rock, dd.x, dd.y, dd.z));
G.eva.on.d = { x: st.x, y: st.y, z: st.z }; frames(90);
var to = V.sub(dd, st); G.eva.on.f = V.norm(V.sub(to, V.scale(G.eva.on.n, V.dot(to, G.eva.on.n))));
H.key('e'); frames(1);
ok('twelve metres off, E is not for it', !G.rockOutpostPanel);
H.key('w'); frames(900); H.keyup('w');
ok('you cannot walk into it', offM() > 4.5 && offM() < 6, offM().toFixed(2) + ' m');
frames(2);
ok('the prompt is there', (H.texts || []).some(function (x) { return /E {2}- {2}the outpost/.test(x); }));
ok('and the mark', (H.texts || []).some(function (x) { return /^OUTPOST/.test(x); }), (H.texts || []).filter(function (x) { return /OUTPOST/.test(x); })[0]);
H.key('e'); frames(2);
ok('E within six metres opens it', G.rockOutpostPanel === op.id);
ok('and it is on the screen', ['BINS', 'CREW', 'SITE', 'DIG', 'STORES'].every(function (l) { return (H.texts || []).indexOf(l) >= 0; }));
H.key('s'); frames(30); H.keyup('s');
ok('the keys are the page\'s while it is up', offM() < 6);
H.key('Escape'); frames(2);
ok('Esc shuts it and leaves you standing there', !G.rockOutpostPanel && !!G.eva && !G.menu);
G.eva = null; frames(2);
var knob = (G.hotspots || []).filter(function (h) { return h.hint === 'OUTPOST'; })[0];
ok('from the seat, landed there, there is a button for it', !!knob);
if (knob) knob.fn(); frames(2);
ok('which opens the same page', G.rockOutpostPanel === op.id);
H.key('Escape'); frames(1);
G.drones = [];                                     // off screen, only the nearest is pointed at
s.landed = false; s.landedOn = null; s.landedAt = null; s.gravOn = false; s.pos = V.add(s.pos, V.scale(s.up, 2)); frames(2);
ok('marked in flight, two kilometres off', (H.texts || []).some(function (x) { return /^OUTPOST .*km/.test(x); }), (H.texts || []).filter(function (x) { return /^OUTPOST/.test(x); })[0]);

console.log('--- the models ---');
[['half built', R.outpostMesh(false), 4, 5], ['built', R.outpostMesh(true), 4, 5], ['the drone', R.droneMesh(), 1.6, 3]].forEach(function (m) {
  var me = m[1], lo = Infinity, hi = -Infinity, rad = 0, root = me.v.map(function (_, i) { return i; }), open = {}, vol = {};
  function f(i) { while (root[i] !== i) i = root[i]; return i; }
  me.v.forEach(function (v) { lo = Math.min(lo, v[2]); hi = Math.max(hi, v[2]); rad = Math.max(rad, Math.hypot(v[0], v[1])); });
  me.f.forEach(function (t) { root[f(t[1])] = f(t[0]); root[f(t[2])] = f(t[0]); });
  me.f.forEach(function (t) {
    var a = me.v[t[0]], b = me.v[t[1]], c = me.v[t[2]], k = f(t[0]);
    vol[k] = (vol[k] || 0) + (a[0] * (b[1] * c[2] - b[2] * c[1]) + a[1] * (b[2] * c[0] - b[0] * c[2]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6;
    for (var e = 0; e < 3; e++) { var p = t[e], q = t[(e + 1) % 3], kk = p < q ? p + '|' + q : q + '|' + p; open[kk] = (open[kk] || 0) + (p < q ? 1 : -1); }
  });
  ok(m[0] + ' stands on the ground, inside its box', Math.abs(lo) < 1e-9 && hi <= m[3] && rad <= m[2], lo + ' to ' + hi.toFixed(2) + ' m, radius ' + rad.toFixed(2));
  ok('  closed, and every part of it faces out', Object.keys(open).every(function (k) { return open[k] === 0; }) && Object.keys(vol).every(function (k) { return vol[k] > 0; }) && me.c.length === me.f.length, Object.keys(vol).length + ' parts');
});
ok('building it adds to it', R.outpostMesh(true).f.length > R.outpostMesh(false).f.length);

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
