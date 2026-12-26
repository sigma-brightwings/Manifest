/* backroomsplay.test.js - behind the shops, in the running game (2026-12-24).
 *
 * test/backrooms.test.js holds the plan; this drives main.js at real ports:
 * the deck with the station's own berths on it (which are up to 150 m a
 * side, so the back rooms must stay clear of them), E at both consoles, the
 * traffic board in the data center, and the crawl's hatch.
 *
 *     node test/backroomsplay.test.js
 */
'use strict';
global.window = global;
require('../src/ports.js');
/* Real station art for the three models stationberths.test.js loads (the
 * whole library peaks over 4 GB): their berths are the measured ones. */
['spine-m', 'ring-m', 'yard-m'].forEach(function (id) { if (global.PortLib && global.PortLib[id]) global.PortGeo.load(id); });
var H = require('./headless-boot.js');
var G = H.G, Sim = H.W.Sim, Walk = H.W.Walk;
var pass = 0, fail = 0;
function ok(c, name, extra) { if (c) pass++; else fail++; console.log((c ? '  ok   ' : '  FAIL ') + name + (extra ? '   ' + extra : '')); }
H.start('kawartha');
for (var i = 0; i < 3; i++) H.frame(16);

function stepOut(p) {
  G.walk = null; G.aboard = null;
  Sim.dockShip(G.ship, p, G.sys, G.t);
  G.startWalk();
  return G.walk && G.walk.plan;
}
/* From the middle of the cargo hall, on foot, over the public hall and the
 * back rooms only: a bay's floor is other tests' business. */
function reaches(plan, goals) {
  var S = 0.25, c = plan.rooms.filter(function (r) { return r.id === 'cargo'; })[0];
  var seen = {}, q = [[Math.round((c.x0 + c.x1) / 2 / S), Math.round((c.z0 + 1.5) / S)]];
  seen[q[0].join()] = 1;
  while (q.length) {
    var a = q.pop();
    [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(function (d) {
      var x = a[0] + d[0], z = a[1] + d[1], k = x + ',' + z;
      if (seen[k] || z * S < c.z0 || !Walk.standable(plan, x * S, z * S)) return;
      seen[k] = 1; q.push([x, z]);
    });
  }
  return goals.every(function (g) {
    for (var dx = -2; dx <= 2; dx++) for (var dz = -2; dz <= 2; dz++) if (seen[(Math.round(g.x / S) + dx) + ',' + (Math.round(g.z / S) + dz)]) return true;
    return false;
  });
}
var bayed = 0, widest = 0, n = 0, over = [], cut = [], without = [], surf = 0, first = null, firstStar = null;
G.galaxy.stars.slice(0, 8).forEach(function (st) {
  G.walk = null; G.aboard = null; G.ship.docked = null;
  G.enterSystem(st);
  G.sys.ports.forEach(function (p) {
    if (p.seaPlatform || !p.market) return;
    var plan = stepOut(p);
    if (!plan || !plan.rooms.some(function (r) { return r.id === 'concourse'; })) return;
    n++; if (p.surface) surf++;
    var back = plan.rooms.filter(function (r) { return r.back; });
    if (back.length !== 7) { without.push(p.name); return; }
    if (!first && !p.surface) { first = p; firstStar = st; }
    if (plan.bays) { bayed++; plan.bays.forEach(function (b) { widest = Math.max(widest, b.x1 - b.x0, b.z1 - b.z0); }); }
    back.forEach(function (a) {
      plan.rooms.forEach(function (b) {
        if (a === b || a.x1 <= b.x0 + 1e-9 || b.x1 <= a.x0 + 1e-9 || a.z1 <= b.z0 + 1e-9 || b.z1 <= a.z0 + 1e-9) return;
        over.push(p.name + ' ' + a.id + '/' + b.id);
      });
    });
    if (!reaches(plan, plan.items.filter(function (it) { return it.kind === 'reactorctl' || it.kind === 'admin'; }))) cut.push(p.name);
  });
});
ok(n > 20 && surf > 0 && surf < n, 'orbital and ground ports looked at', n + ', ' + surf + ' of them on the ground');
ok(!without.length, 'every one has the back rooms', without.slice(0, 4).join(', '));
ok(!over.length && bayed > 20 && widest > 60, 'clear of every berth the station really has', bayed + ' decks with their own berths, the widest ' + Math.round(widest) + ' m' + (over.length ? '  ' + over.slice(0, 4).join(', ') : ''));
ok(!cut.length, 'both consoles are walked to from the cargo hall', cut.slice(0, 4).join(', '));

/* One port, played. */
G.walk = null; G.ship.docked = null; G.enterSystem(firstStar);
first = G.sys.byId[first.id];
var plan = stepOut(first), w = G.walk;
function at(kind) {
  var it = plan.items.filter(function (x) { return x.kind === kind; })[0];
  w.x = it.x; w.z = it.z; w.yaw = 0; w.pitch = 0;
  G.message = ''; H.frame(16); H.frame(16);
  return it;
}
var t0 = Date.now();
var it = at('reactorctl');
ok(w.near === it, 'at the reactor\'s console E is for the console, not the engineer beside it', w.near && w.near.label);
H.key('e'); H.keyup('e');
ok(/^Reactor control: /.test(G.message), 'E reads it', G.message);
it = at('admin');
ok(w.near === it, 'and at the administration console', w.near && w.near.label);
var said = [];
for (var k = 0; k < 6; k++) { H.key('e'); H.keyup('e'); said.push(G.message); }
var titles = said.map(function (s) { return s.split(':')[0]; });
ok(['TRAFFIC', 'MARKET', 'HARBOUR MASTER', 'STAFF'].every(function (t) { return titles.indexOf(t) >= 0; }), 'E turns its pages, and comes round again', titles.join(', '));
ok(/harbour master/.test(said.filter(function (s) { return /^STAFF/.test(s); })[0]), 'the staff page has whoever is on this deck');
/* The traffic board on the wall behind you. */
var dc = plan.rooms.filter(function (r) { return r.id === 'datacenter'; })[0];
w.x = (dc.x0 + dc.x1) / 2; w.z = dc.z0 + 4.5; w.yaw = Math.PI; w.pitch = 0;
H.frame(16); H.frame(16);
ok((H.texts || []).some(function (s) { return /data center/i.test(s); }), 'the room is named on screen');
/* The hatch, upright. */
w.x = dc.x0 + 2.4 + 0.65; w.z = dc.z1 - 0.5; w.yaw = 0; G.message = '';
G.keys.w = true; for (k = 0; k < 20; k++) H.frame(16); G.keys.w = false;
ok(w.z < dc.z1 && /crouch/.test(G.message || ''), 'walked into upright, the crawl\'s hatch says to crouch', G.message);
G.message = ''; G.keys.w = true; G.keys.crouch = true;
for (k = 0; k < 200; k++) H.frame(16);
G.keys.w = false; G.keys.crouch = false;
var in1 = Walk.roomAt(plan, w.x, w.z);
ok(in1 && in1.id === 'crawl-n' && !G.message, 'crouched, you are in it', in1 && in1.label);
console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
