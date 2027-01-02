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

/* Without the four works (2026-12-26), whose ships call at the fabs too:
 * works.test.js is theirs. */
/* ---- where they are ------------------------------------------------------ */
function near(seed, n) {
  var g = Galaxy.build(seed);
  return g.stars.filter(function (x) { return x.factionId; })
    .sort(function (a, b) { return Galaxy.distance3(a, g.home) - Galaxy.distance3(b, g.home); }).slice(0, n)
    /* Without the sea terminals (2026-12-29): they are built after the fab,
     * and a terminal's ferries run to every port over its world, a fab
     * included - so with them the "nothing else moves" comparison below
     * would be reading the terminals' ships, not the fab's doing. */
    .map(function (st) { return { seed: st.seed, opts: function () { return Object.assign({}, Galaxy.systemOpts(g, st), { noWorks: true, noSeaTerminals: true }); } }; });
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
/* A FACTORY SHORT OF CHIPS SLOWS (2026-12-26). Every seller of a good with
 * chips in it, in the systems made above. */
(function () {
  var DAY = 86400, t = 30 * DAY, n = 0, starved = 0, thinner = 0, dearer = 0, sameDay = 0, later = 0, short = 0, choked = 0, robbed = 0, unmoved = 0, others = 0;
  made.forEach(function (sys) {
    var fab = sys.ports.some(function (p) { return p.market && p.market.role === 'fab'; });
    sys.ports.forEach(function (p) {
      var m = p.market, r = m && m.rows.chips;
      if (!m) return;
      if (!r || !r.cons) { others++; if (Eco.chipPace(p, t) === 1) unmoved++; return; }
      var c = Object.keys(Eco.CHIPS_IN).filter(function (id) { return m.rows[id] && m.rows[id].exporter && m.rows[id].prod > 0; })[0];
      if (!c) return;
      n++;
      var kept = m.ledger.chips;
      m.ledger.chips = { q: 1e6, t0: t - 6 * DAY };
      var full = Eco.price(p, c, t);
      m.ledger.chips = { q: -1e6, t0: t - 6 * DAY };
      var none = Eco.price(p, c, t);
      if (full.pace === 1 && Math.abs(none.pace - Eco.TUNE.chipFloor) < 1e-9) starved++;
      if (none.stock < full.stock * 0.8) thinner++;
      if (none.buy > full.buy) dearer++;
      delete m.ledger.chips;
      var before = Eco.price(p, c, t);
      if (before.pace < 0.85) {
        short++;
        Eco.applyTrade(p, 'chips', -r.cap, t);
        if (Eco.price(p, c, t).buy === before.buy) sameDay++;
        var paid = Eco.price(p, c, t + 4 * DAY);
        delete m.ledger.chips;
        if (paid.buy < Eco.price(p, c, t + 4 * DAY).buy) later++;
      }
      /* The chips on their way, bought off every ship that has them for a
       * week: one lost load is made up by the next. */
      var ds = m.inbound.filter(function (q) { return q.cid === 'chips'; });
      if (fab && ds.length) {
        robbed++;
        m.shorts = [];
        ds.forEach(function (d) {
          var k = Math.floor((t - d.t0 - d.cruise) / d.period);
          for (var at = d.t0 + d.cruise + k * d.period; at > t - 7 * DAY; at -= d.period) m.shorts.push({ cid: 'chips', qty: d.qty, at: at, period: d.period });
        });
        if (Eco.chipPace(p, t) < 1) choked++;
        delete m.shorts;
      }
      if (kept) m.ledger.chips = kept;
    });
  });
  ok(n > 100 && starved === n, 'with chips it runs flat out, with none at ' + Eco.TUNE.chipFloor + ' (' + starved + '/' + n + ')');
  ok(thinner > n * 0.95 && dearer === n, 'and then there is less on the shelf, dearer (' + thinner + ', ' + dearer + '/' + n + ')');
  ok(short > 20 && sameDay === short, 'chips sold to a slow one change nothing the same minute (' + sameDay + '/' + short + ')');
  ok(later === short, 'and four days on it is making more, cheaper (' + later + '/' + short + ')');
  ok(robbed > 5 && choked > robbed * 0.6, 'a week of chip loads that never arrive slows it (' + choked + '/' + robbed + ')');
  ok(others > 50 && unmoved === others, 'a port with no such factory is untouched (' + unmoved + '/' + others + ')');
  /* Docked, hour by hour, the same port steps the same way. */
  var P = null;
  made.some(function (sys) { return sys.ports.some(function (p) { var r = p.market && p.market.rows.computers; if (r && r.exporter && p.market.rows.chips) { P = p; return true; } return false; }); });
  var at0 = { x: 0, y: 0, z: 0 }, here = function () { return at0; };
  function dock(chips) {
    P.market.live = null; P.market.ledger = {};
    Eco.update({ ports: [P] }, t, at0, here);
    P.market.live.chips = chips; P.market.live.computers = P.market.rows.computers.cap * 0.3;
    for (var h = 1; h <= 12; h++) { P.market.live.chips = chips; Eco.update({ ports: [P] }, t + h * 3600, at0, here); }
    var v = P.market.live.computers;
    P.market.live = null; P.market.ledger = {};
    return v;
  }
  ok(dock(P.market.rows.chips.cap) > dock(0), 'and while you sit docked with it');
})();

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

/* ---- weight, from the hub to the berths (sim.js stationWeight) ---------- */
/* A ship on the lift: none at the hub, a whole g at the berth, evenly
 * between, and the same place in the station always gives the same. */
var felt = {};
fabs.forEach(function (f) {
  var id = Render.portModelFor(f.p);
  if (felt[id]) return;
  var sys = made.filter(function (s) { return s.ports.indexOf(f.p) >= 0; })[0], t0 = 5000, V = global.V3 || global.Vec3;
  if (!sys) return;
  var kinds = lib[id].anchors.berths, small = -1, heavy = -1, n = kinds.length;
  for (var k = 0; k < n; k++) if (Sim.airlessBerth(f.p, k)) heavy = k; else small = k;
  function g(b, el) {
    var q = Sim.arrivalPose(f.p, sys, t0, b, el);
    return q ? Sim.stationWeight(f.p, sys, t0, q.pos) : null;
  }
  var run = [], back = 0;
  for (var e = 0; e <= 300; e += 1) run.push(g(small, e));
  for (k = 1; k < run.length; k++) back = Math.max(back, run[k - 1] - run[k]);
  felt[id] = { hub: run[0], berth: run[300], mid: run.filter(function (v) { return v > 0.1 && v < 0.9; }).length, back: back, heavy: g(heavy, 300) };
});
var F3 = Object.keys(felt).map(function (id) { return felt[id]; });
ok(F3.length > 1 && F3.every(function (o) { return o.hub < 0.02 && o.berth > 0.99; }), 'a ship weighs nothing coming into the hub and a whole g at her berth (' + JSON.stringify(felt) + ')');
ok(F3.every(function (o) { return o.mid > 5 && o.back < 0.03; }), 'and it comes on as the lift takes her down');
ok(F3.every(function (o) { return o.heavy < 0.02; }), 'a heavy hull stays up in the hub, with none');
made.slice(0, 30).forEach(function (sys) { sys.ports.forEach(function (p) {
  if (p.market && p.market.role === 'fab') return;
  if (Sim.stationWeight(p, sys, 0, { x: 1, y: 2, z: 3 }) !== 1) ok(false, 'every other port is 1 g all over (' + p.name + ')');
}); });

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

/* THE HUB OPENED UP (2026-12-26): the fab's door stands open on a hall, the
 * dock has its catwalks and crane, the shaft its marks and the crew's lift,
 * the gallery a track and a cargo hall. All of it was put in round the way
 * ships already go, so none of it may be in that way: through the bay's gate
 * and across the dock, down the shaft on the lift, along the gallery. */
(function () {
  var fitted = /^(fabDoor|fabHall|liftHead|dockWalk|dockPipe|dockCrane|shaftLevel|shaftDown|crewLift|goodsTrack|goodsTrolley|goodsLoad|cargoStack|cargoRoom)/;
  ['s', 'm', 'l'].forEach(function (z) {
    var T = require('../tools/make-fab-station.cjs').build(z), g = require('../tools/make-fab-station.cjs').SIZES[z];
    var F = -12.5, P = -82, LZ = 16, way = [['the dock', -15.1, 15.1, F + 0.1, F + 25.3, 8.6, 58], ['the shaft', -7.4, 7.4, P + 0.1, F, 8.6, 23.4], ['the gallery', -g.g, g.g, P + 0.1, P + 7.2, LZ - 4.45, LZ + 4.45]];
    (g.front || []).forEach(function (x) { way.push(['a front berth\'s door', x - 4.45, x + 4.45, P + 0.1, P + 7.2, LZ, LZ + 10]); });
    (g.back || []).forEach(function (x) { way.push(['a back berth\'s door', x - 4.45, x + 4.45, P + 0.1, P + 7.2, LZ - 10, LZ]); });
    var n = 0, hit = [];
    T.nodes.forEach(function (N) {
      if (N.mesh === undefined || !fitted.test(N.name) || N.matrix) return;
      n++;
      var a = T.accessors[T.meshes[N.mesh].primitives[0].attributes.POSITION], lo = a.min, hi = a.max;
      way.forEach(function (w) { if (lo[0] < w[2] && hi[0] > w[1] && lo[1] < w[4] && hi[1] > w[3] && lo[2] < w[6] && hi[2] > w[5]) hit.push(N.name + ' in ' + w[0]); });
    });
    ok(n > 100 && !hit.length, 'fab-' + z + ': none of its ' + n + ' fittings stands in the ships\' way (' + hit.slice(0, 4).join(', ') + ')');
    /* The door is a way in: nothing across it, and a floor behind it. */
    var across = T.nodes.filter(function (N) {
      if (N.mesh === undefined || N.matrix) return false;
      var a = T.accessors[T.meshes[N.mesh].primitives[0].attributes.POSITION];
      return a.min[0] < 2 && a.max[0] > -2 && a.min[1] < F + 5 && a.max[1] > F + 2 && a.min[2] < 5 && a.max[2] > -3 && !/^hub/.test(N.name) && N.name !== 'yoke';
    }).map(function (N) { return N.name; });
    ok(!across.length && T.nodes.some(function (N) { return N.name === 'fabHallDeck'; }), 'fab-' + z + ': and you can see through the open door into the hall (' + across.join() + ')');
    ok(T.tris < 22000, 'fab-' + z + ' is ' + T.tris + ' triangles, under the 22,000 the largest was allowed');
  });
})();

/* The committed model is the one its maker writes. */
var made2 = require('../tools/make-fab-station.cjs').build('m');
var tmp = path.join(require('os').tmpdir(), 'fab-check-' + process.pid + '.glb');
made2.write(tmp);
var kept = zlib.gunzipSync(fs.readFileSync(path.join(__dirname, '..', 'ref', 'ports', 'fab-m.glb.gz')));
ok(Buffer.compare(fs.readFileSync(tmp), kept) === 0, 'ref/ports/fab-m.glb is what tools/make-fab-station.cjs writes');
fs.unlinkSync(tmp);

console.log(pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
