/* microchips.test.js - the microchip station (2026-12-25): where the fabs
 * are, what they do to the markets, and the building itself.
 *
 *     node test/microchips.test.js
 */
'use strict';
global.window = global;
var fs = require('fs'), path = require('path'), zlib = require('zlib');
var S = path.join(__dirname, '..', 'src') + '/';
['vec3', 'rng', 'slipspace', 'kepler', 'mining'].forEach(function (m) { require(S + m + '.js'); });
var Eco = require(S + 'economy.js'), Gen = require(S + 'generate.js'), Galaxy = require(S + 'galaxy.js');
require(S + 'ports.js');
var Render = require(S + 'render.js');
var Sim = require(S + 'sim.js');
var CargoKit = require(S + 'cargokit.js');

var pass = 0, fail = 0;
function ok(c, m) { if (c) { pass++; } else { fail++; console.log('FAIL  ' + m); } }

/* ---- where they are ------------------------------------------------------ */
function near(seed, n) {
  var g = Galaxy.build(seed);
  return g.stars.filter(function (x) { return x.factionId; })
    .sort(function (a, b) { return Galaxy.distance3(a, g.home) - Galaxy.distance3(b, g.home); }).slice(0, n)
    .map(function (st) { return { seed: st.seed, opts: function () { return Galaxy.systemOpts(g, st); } }; });
}
var stars = [];
for (var s = 0; s < 12; s++) stars = stars.concat(near('chips' + s, 6));
var made = stars.map(function (st) { return Gen.generateSystem(st.seed, st.opts()); });
var fabs = [], twice = 0, grounded = 0;
made.forEach(function (sys) {
  var f = sys.ports.filter(function (p) { return p.market && p.market.role === 'fab'; });
  if (f.length > 1) twice++;
  f.forEach(function (p) { fabs.push({ p: p, sys: sys }); if (p.surface || p.underground) grounded++; });
});
ok(fabs.length > 0 && fabs.length < made.length / 2, 'some systems have a fab and most do not (' + fabs.length + ' of ' + made.length + ')');
ok(!twice, 'never two in one system (' + twice + ')');
ok(!grounded, 'every one is in orbit (' + grounded + ' are not)');
ok(fabs.every(function (f) { return f.p.market.roleName === 'Microchip fab' && f.p.market.dev >= 0.52; }),
   'each says what it is, over a world developed enough to run one');
ok(fabs.every(function (f) { return f.p.dressing.signs.some(function (g) { return /MICROCHIPS/.test(g.text); }); }), 'and says so on its boards');

/* NOTHING ELSE MOVES. The same stars with no fab built: every id, name,
 * orbit, patrol, sailing and market flow that was there before has to be
 * there still, so a career docked anywhere wakes up where it was. The fab
 * brings its own station and its own ships, and that is all. */
var without = stars.map(function (st) { return Gen.generateSystem(st.seed, Object.assign({}, st.opts(), { noFab: true })); });
var moved = [];
function flat(o) { return JSON.stringify(o, function (k, v) { return k === 'parentBody' || k === 'parent' && v && typeof v === 'object' || k === 'market' || k.charAt(0) === '_' ? undefined : v; }); }
made.forEach(function (a, i) {
  var b = without[i];
  var fab = a.ports.filter(function (p) { return p.market && p.market.role === 'fab'; })[0];
  var olds = a.ports.filter(function (p) { return p !== fab; });
  if (flat(a.patrols) !== flat(b.patrols)) moved.push('patrols ' + i);
  if (flat(a.traffic.filter(function (r) { return !fab || r.latePort !== fab.id; })) !== flat(b.traffic)) moved.push('traffic ' + i);
  if (a.bodies.length !== b.bodies.length + (fab ? 1 : 0) || olds.length !== b.ports.length) { moved.push('ports ' + i); return; }
  olds.forEach(function (p, k) {
    var q = b.ports[k];
    if (p.id !== q.id || p.name !== q.name || p.radius !== q.radius || p.livery !== q.livery || flat(p.orbit) !== flat(q.orbit)) moved.push(p.id);
    if (!p.market) return;
    if (p.market.role !== q.market.role) moved.push(p.id + ' role');
    Object.keys(q.market.rows).forEach(function (c) {
      var r = p.market.rows[c], o = q.market.rows[c];
      if (!r || r.prod !== o.prod || r.cons !== o.cons || r.cap !== o.cap) moved.push(p.id + ' ' + c);
    });
  });
});
ok(!moved.length, 'a fab moves nothing that was there before it (' + moved.slice(0, 5).join(', ') + ')');
ok(fabs.every(function (f) { return f.sys.traffic.some(function (r) { return r.latePort === f.p.id; }); }), 'and has ships of its own calling');
var hauled = fabs.filter(function (f) { return f.sys.traffic.some(function (r) { return r.from === f.p.id && r.out.some(function (c) { return c.cid === 'chips' && c.qty > 0; }); }); }).length;
ok(hauled > fabs.length / 3, 'some of them carrying the chips out (' + hauled + ' of ' + fabs.length + ' fabs)');
ok(JSON.stringify(made.map(function (x) { return x.ports.map(function (p) { return p.market && p.market.role; }); })) ===
   JSON.stringify(stars.map(function (st) { return Gen.generateSystem(st.seed, st.opts()).ports.map(function (p) { return p.market && p.market.role; }); })),
   'and the same star has the same fab twice');

/* A black site not found yet, or found, leaves the fab where it is. */
var shifted = stars.filter(function (st, i) {
  var fab = made[i].ports.filter(function (p) { return p.forceRole === 'fab'; })[0];
  if (!fab) return false;
  var o = st.opts(), host = made[i].bodies.filter(function (b) { return b.id === fab.orbit.parent; })[0];
  var c = Gen.generateSystem(st.seed, Object.assign({}, o, { blackSite: { id: host.id + 'bs', kind: 'works' } }));
  var g = c.ports.filter(function (p) { return p.forceRole === 'fab'; })[0];
  return !g || flat(g.orbit) !== flat(fab.orbit) || g.faction !== fab.faction || g.name !== fab.name;
});
ok(!shifted.length, 'finding a black site moves no fab (' + shifted.length + ' did)');

/* ---- the trade ----------------------------------------------------------- */
var T = 10 * 86400;
ok(fabs.every(function (f) { return f.p.market.rows.chips.exporter && f.p.market.rows.chips.prod > f.p.market.rows.chips.cons; }), 'every fab sells chips');
var wrong = [], hungry = 0;
made.forEach(function (sys) {
  sys.ports.forEach(function (p) {
    if (!p.market || p.dark) return;
    var need = Eco.chipsUsed(p.market), r = p.market.rows.chips;
    if (p.market.role === 'fab') return;
    if (need > 0) { hungry++; if (!r || Math.abs(r.cons - need) > 1e-9 || r.prod) wrong.push(p.id); } else if (r) wrong.push(p.id + ' has chips for nothing');
  });
});
ok(hungry > 0 && !wrong.length, 'whoever makes computers, robots or AI cores buys chips to do it, and nobody else (' + hungry + ' buy; ' + wrong.slice(0, 4).join(', ') + ')');
var losing = fabs.filter(function (f) {
  var feed = 0;
  Object.keys(Eco.FAB_FEED).forEach(function (c) { feed += Eco.FAB_FEED[c] * Eco.priceAt(f.p, c, T).sell; });
  return !(Eco.priceAt(f.p, 'chips', T).buy > feed * 1.4);
});
ok(!losing.length, 'no fab sells its chips for less than 1.4 times its feed (' + losing.length + ' do)');
/* At list price, chips are a part of what they go into, not most of it. */
ok(Object.keys(Eco.CHIPS_IN).every(function (c) { return Eco.CHIPS_IN[c] * Eco.BY_ID.chips.base < Eco.BY_ID[c].base * 0.25; }), 'chips are under a quarter of the price of anything made with them');
ok(fabs.every(function (f) { return f.p.market.rows.chips.cap <= Eco.BY_ID.chips.shelfMax; }), 'and no dock holds more than its shelf');
ok(Render.COM_ICON.chips === 'chip' && CargoKit.kindFor('chips') === 'secure', 'they have a mark on the HUD and travel locked');

/* ---- the building -------------------------------------------------------- */
var lib = global.PortLib, want = { s: 3, m: 4, l: 6 };
['', '-navy', '-syn'].forEach(function (liv) {
  ['s', 'm', 'l'].forEach(function (z) {
    var id = 'fab' + liv + '-' + z, m = lib[id];
    ok(!!m, id + ' is in the library');
    if (!m) return;
    var L = m.anchors.berths.filter(function (b) { return b.kind === 'field'; });
    ok(L.length === 1 && m.anchors.berths.length === 1 + want[z], id + ': one heavy bay and ' + want[z] + ' small ones (' + m.anchors.berths.length + ')');
    var car = m.movers.filter(function (v) { return v.node === 'fabFreightCar'; })[0], lift = m.movers.filter(function (v) { return v.node === 'fabLiftPlatform'; })[0];
    ok(car && car.freight && lift && !lift.freight, id + ': the goods lift is marked as one, and the ships\' lift is not');
    ok(L[0].mid[2] > m.anchors.berths.filter(function (b) { return b !== L[0]; })[0].mid[2] + 0.3, id + ': the small bays hang well below the dock');
  });
});
/* Ships go down their own lift. */
var plain = { id: 'fab-test', name: 'Fab', radius: 2, market: { role: 'fab', pop: 2000 }, livery: 'civ' };
ok(Render.portModelFor(plain) === 'fab-m', 'a fab wears the fab (' + Render.portModelFor(plain) + ')');
ok(Render.portModelFor({ id: 'x', radius: 2, market: { role: 'fab', pop: 9000 }, livery: 'syn' }) === 'fab-syn-l', 'a big one in Syndicate hands the big black one');
var worn = {};
made.forEach(function (sys) { sys.ports.forEach(function (p) { if (/^fab/.test(Render.portModelFor(p) || '') !== !!(p.market && p.market.role === 'fab')) worn[p.id] = 1; }); });
ok(!Object.keys(worn).length, 'and nothing else does (' + Object.keys(worn).join() + ')');

/* Every small bay of a real one is reached down the ships' lift, and the
 * goods lift carries nobody. */
var rides = {}, one = {};
fabs.forEach(function (f) {
  var id = Render.portModelFor(f.p);
  if (one[id]) return;
  one[id] = 1;
  lib[id].anchors.berths.forEach(function (b, k) {
    var path = Sim.arrivalPath(f.p, k), by = path && path.rideMover || 'none';
    var heavy = b.kind === 'field';
    if (by !== (heavy ? 'none' : 'fabLiftPlatform')) rides[id + ' b' + k + ' ' + by] = 1;
  });
});
ok(Object.keys(one).length > 1 && !Object.keys(rides).length, 'every small bay is reached on the ships\' lift (' + Object.keys(one).join() + '; ' + Object.keys(rides).join(', ') + ')');

/* The goods lift keeps its own hours: a function of the time, never of who
 * is near it or what a transit has called. */
var at = Render.freightAt, seenTop = false, seenFoot = false, jump = 0, last = null;
for (var t = 0; t < 600; t += 0.5) {
  var f = at(0.7, t);
  if (f === 0) seenTop = true;
  if (f === 1) seenFoot = true;
  if (last !== null) jump = Math.max(jump, Math.abs(f - last));
  last = f;
}
ok(seenTop && seenFoot && jump * 0.7 / 0.5 < 0.0145, 'it reaches both ends and never goes faster than 14 m/s (' + (jump * 0.7 / 0.5 * 1000).toFixed(1) + ')');
ok(at(0.7, 1e9 + 33) === at(0.7, 1e9 + 33) && at(0.7, -50) >= 0 && at(0.7, -50) <= 1, 'at any time, before the epoch included');
var L2 = Render.libPort('fab-m'), mv = L2 && L2.movers.filter(function (m) { return m.node === 'fabFreightCar'; })[0];
ok(mv && mv.freight && mv.mesh.f.length > 20, 'the car is lifted out of the hull to be moved');
if (mv) {
  var frame = { pos: { x: 0, y: 0, z: 0 }, right: { x: 1, y: 0, z: 0 }, up: { x: 0, y: 1, z: 0 }, fwd: { x: 0, y: 0, z: 1 } };
  Render.setFreightClock(0);
  Render.setMoverStates([{ node: 'fabFreightCar', s: 0.1 }]);
  Render.setMoverRiders([{ pos: { x: 0, y: 0, z: -0.8 }, keelKm: 0 }]);
  var p0 = Render.moverPose(mv, frame, 2), low = 0;
  for (t = 0; t < 600; t += 2) { Render.setFreightClock(t); low = Math.max(low, Math.abs(Render.moverPose(mv, frame, 2))); }
  Render.setMoverStates([]); Render.setMoverRiders([]); Render.setFreightClock(0);
  ok(p0 === 0 && Math.abs(low - Math.max(Math.abs(mv.range[0]), Math.abs(mv.range[1]))) < 1e-9, 'and no ship calls it or drags it along');
}

/* The committed model is the one its maker writes. */
var made2 = require('../tools/make-fab-station.cjs').build('m');
var tmp = path.join(require('os').tmpdir(), 'fab-check-' + process.pid + '.glb');
made2.write(tmp);
var kept = zlib.gunzipSync(fs.readFileSync(path.join(__dirname, '..', 'ref', 'ports', 'fab-m.glb.gz')));
ok(Buffer.compare(fs.readFileSync(tmp), kept) === 0, 'ref/ports/fab-m.glb is what tools/make-fab-station.cjs writes');
fs.unlinkSync(tmp);

console.log(pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
