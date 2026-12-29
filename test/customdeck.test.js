/* A ship built from a design (customdeck.js, customhull.js): that a yard's
 * checks pass what can be built and name what cannot, that every room and
 * console aboard can be walked to on foot, and that her outside holds her
 * rooms. */
require('./headless-boot.js');
var G = globalThis, SP = G.StationPlans, S = G.ShipPlans, C = G.CustomHull, D = G.CustomDeck, W = G.Walk, H = G.Combat.HULLS, R = G.Render;
var pass = 0, fail = 0;
function ok(c, m) { if (c) pass++; else { fail++; console.log('FAIL ' + m); } }
SP.refresh();

/* Every standing place on foot from her airlock: a flood over a 10 cm grid,
 * doors open, changing decks where the deck ways are. */
function walkFrom(plan) {
  var ST = 0.1, views = plan.decks ? Object.keys(plan.decks).map(function (k) { return plan.decks[k]; }) : [plan], seen = views.map(function () { return {}; }), q = [];
  plan.doors.forEach(function (d) { d.shut = false; });
  function go(v, x, z) { var k = Math.round(x / ST) + ',' + Math.round(z / ST); if (seen[v][k] || !W.standable(views[v], Math.round(x / ST) * ST, Math.round(z / ST) * ST)) return; seen[v][k] = 1; q.push([v, Math.round(x / ST) * ST, Math.round(z / ST) * ST]); }
  var lock = views.map(function (v, i) { return v.rooms.some(function (r) { return r.id === 'airlock'; }) ? i : -1; }).filter(function (i) { return i >= 0; })[0];
  go(lock, plan.aboard.x, plan.aboard.z);
  while (q.length) {
    var c = q.pop();
    go(c[0], c[1] + ST, c[2]); go(c[0], c[1] - ST, c[2]); go(c[0], c[1], c[2] + ST); go(c[0], c[1], c[2] - ST);
    views[c[0]].items.forEach(function (it) {
      if ((it.kind !== 'climb' && it.kind !== 'deckway') || Math.hypot(it.x - c[1], it.z - c[2]) > 0.5) return;
      var to = views.map(function (v) { return v.deck; }).indexOf(it.to);
      if (it.kind === 'climb') go(to, it.tx, it.tz); else go(to, it.arrive.x, it.arrive.z);
    });
  }
  return { views: views, near: function (v, x, z, r) { return Object.keys(seen[v]).some(function (k) { var p = k.split(','); return Math.hypot(p[0] * ST - x, p[1] * ST - z) <= r; }); } };
}
function shipOf(id) { return { hullId: id, dryMass: H[id].dryMass, cargoCap: H[id].cargoCap, cargo: { alloys: H[id].cargoCap }, fit: {} }; }
function aboard(name, plan) {
  var r = C.register(plan);
  ok(r.ok, name + ': can be built' + (r.ok ? '' : ' - ' + r.why));
  if (!r.ok) return null;
  var d = R.shipInterior(shipOf(r.id)), p = d.plan, w = walkFrom(p), rooms = 0, lost = [];
  ok(p.custom, name + ': her rooms are her own');
  w.views.forEach(function (v, i) {
    v.rooms.forEach(function (q) { rooms++; if (!w.near(i, (q.x0 + q.x1) / 2, (q.z0 + q.z1) / 2, Math.hypot(q.x1 - q.x0, q.z1 - q.z0) / 2)) lost.push(q.label || q.id); });
    v.items.forEach(function (it) { if (!it.silent && it.kind !== 'dash' && !w.near(i, it.x, it.z, 0.6)) lost.push(it.label || it.kind); });
  });
  ok(!lost.length, name + ': everything aboard can be walked to, from the airlock' + (lost.length ? ' - not ' + lost.join(', ') : ''));
  ['seat', 'radio', 'ramp', 'hatch'].forEach(function (k) { if (k !== 'radio' || plan.pieces.some(function (q) { return q.id === 'ship:radio'; })) ok(p.items.some(function (it) { return it.kind === k; }), name + ': has her ' + k); });
  ok(p.items.some(function (it) { return it.kind === 'lifesupport' || it.kind === 'engine'; }), name + ': her air can be seen to');
  ['room', 'portals', 'seat'].forEach(function (k) { ok(d.meshes[k].v.every(function (v) { return v.every(isFinite); }), name + ': ' + k + ' is all somewhere'); });
  Object.keys(d.meshes.leaves).forEach(function (k) { ok(p.doors.some(function (q) { return q.id === k; }), name + ': leaf ' + k + ' has a door'); });
  var ids = {}; p.doors.concat(p.rooms).forEach(function (q) { ids[q.id] = (ids[q.id] || 0) + 1; });
  ok(Object.keys(ids).every(function (k) { return ids[k] === 1 || k === 'airlock'; }), name + ': no two rooms or doors share a name');
  outside(name, r.id, p);
  return { id: r.id, plan: p, walk: w };
}
/* Her model holds every room, and she stands on her own feet. */
function outside(name, id, p) {
  var src = G.HullLib[id], fit = R.hullFit ? R.hullFit(id) : G.HullFit[id], L = G.HullFit[id].len, at = G.HullFit[id].at, bad = 0;
  var lo = [9, 9, 9], hi = [-9, -9, -9];
  src.v.forEach(function (v) { for (var a = 0; a < 3; a++) { lo[a] = Math.min(lo[a], v[a]); hi[a] = Math.max(hi[a], v[a]); } });
  ok(Math.abs(hi[2] - lo[2] - 1) < 1e-6 && Math.abs(hi[0] + lo[0]) < 1e-6, name + ': her model is one long, about her middle');
  /* A ray up from inside a room comes out of her skin once more than it
   * goes in; a housing laid over the skin counts its own two. */
  function inside(x, y, z) {
    var n = 0, q = [(at[0] + x) / L, (at[1] + y) / L, (at[2] + z) / L];
    src.f.forEach(function (f) {
      var a = src.v[f[0]], b = src.v[f[1]], c = src.v[f[2]], d = (b[0] - a[0]) * (c[2] - a[2]) - (c[0] - a[0]) * (b[2] - a[2]);
      if (Math.abs(d) < 1e-14) return;
      var u = ((q[0] - a[0]) * (c[2] - a[2]) - (c[0] - a[0]) * (q[2] - a[2])) / d, v = ((b[0] - a[0]) * (q[2] - a[2]) - (q[0] - a[0]) * (b[2] - a[2])) / d;
      if (u < 0 || v < 0 || u + v > 1) return;
      if (a[1] + u * (b[1] - a[1]) + v * (c[1] - a[1]) > q[1]) n += d > 0 ? 1 : -1;
    });
    return n !== 0;
  }
  p.rooms.forEach(function (r) {
    if (r.id === 'cockpit') return;
    var y = (p.deckY ? p.deckY[r.deck] : p.floorY);
    [[r.x0, r.z0], [r.x1, r.z0], [r.x0, r.z1], [r.x1, r.z1]].forEach(function (c, i) {
      [0.0137, r.y1 - 0.0137].forEach(function (h) { if (!inside(c[0] + (i % 2 ? -0.0171 : 0.0171), y + h, c[1] + (i > 1 ? -0.0193 : 0.0193))) bad++; });
    });
  });
  ok(!bad, name + ': every corner of every room is inside her hull (' + bad + ' are not)');
  ok(src.gear.length >= 3 && src.gear.length <= 4, name + ': stands on three legs or four');
  var ground = G.HullFit[id].ground / L;
  src.gear.forEach(function (g) {
    var foot = Math.min.apply(null, g.v.map(function (v) { return v[1]; })) + g.pivot[1];
    ok(Math.abs(foot - ground) < 1e-3, name + ': ' + g.id + ' reaches the ground');
  });
  /* Folded, each leg is inside her or its own housing. */
  src.gear.forEach(function (g) {
    var c = Math.cos(g.stow), s = Math.sin(g.stow), out = g.v.filter(function (v) { var y = v[1] * c - v[2] * s, z = v[1] * s + v[2] * c; return !insideM([g.pivot[0] + v[0] + 1e-5, g.pivot[1] + y, g.pivot[2] + z + 1e-5]); }).length;
    ok(out === 0, name + ': ' + g.id + ' folds away (' + out + ' points of it do not)');
  });
  function insideM(m) { return inside(m[0] * L - at[0], m[1] * L - at[1], m[2] * L - at[2]); }
  var rp = p.ramp, x0 = rp.x0, x1 = rp.x1;
  src.gear.forEach(function (g) {
    var x = g.pivot[0] * L - at[0], z = g.pivot[2] * L - at[2];
    ok(x < x0 - 0.3 || x > x1 + 0.3 || z > rp.hinge + 0.3 || z < rp.hinge - Math.max(rp.run, rp.len) - 0.3, name + ': ' + g.id + ' does not stand in the way out');
  });
  ok(R.shipMuzzlesFor(shipOf(id)), name + ': shots leave from somewhere');
}

console.log('copies of the game\'s own ships');
S.list().forEach(function (h) { if (h.size !== 'XL') aboard(h.id, S.fromHull(h.id).plan); });

console.log('a ship on three decks');
function drawn() {
  var p = SP.blank('ship', 'Three Decks'), d0 = 'd0';
  function put(id, x0, x1, z0, z1, decks) { var q = { uid: 'p' + (++p.seq), id: id, decks: [].concat(decks), x0: x0, x1: x1, z0: z0, z1: z1, rot: 0 }; p.pieces.push(q); return q; }
  p.decks = [{ id: d0, y: 0 }, { id: 'd1', y: -3 }, { id: 'd2', y: -6 }]; p.pieces = []; p.doors = [];
  var cock = put('cockpit', -1.5, 1.5, 4, 7, d0), hall = put('spine', -0.8, 0.8, -2, 4, d0), lift = put('lift', -1.2, 1.2, -4.4, -2, [d0, 'd1', 'd2']);
  var mid = put('spine', -0.8, 0.8, -2, 5, 'd1'), eng = put('engine', -2.4, 2.4, -10, -4.4, 'd1'), ls = put('lifesupport', 0.8, 3.4, 0, 3, 'd1'), quart = put('quarters', -4.8, -0.8, -1, 3, 'd1'), radio = put('ship:radio', 0.8, 2.8, 1, 3, d0);
  var hold = put('cargo', -3, 3, -10, -4.4, 'd2'), lock = put('airlock', -1.3, 1.3, -2, 4, 'd2'), store = put('ship:stores', -1.3, 1.3, 4, 7, 'd2');
  [[cock, hall], [hall, lift], [mid, lift], [mid, ls], [mid, quart], [eng, lift], [radio, hall], [hold, lift], [lock, lift]].forEach(function (d) { var r = SP.addDoor(p, d[0].uid, d[1].uid, 'door'); if (!r.ok) console.log('door', d[0].id, d[1].id, r.why); });
  var l = SP.addLadder(p, mid.uid, store.uid, 0, 4.5); if (!l.ok) console.log('ladder', l.why);
  return p;
}
var three = aboard('three decks', drawn());
if (three) {
  var pl = three.plan;
  ok(pl.decks.bridge && pl.decks.main && Object.keys(pl.decks).length === 3, 'her decks are the bridge, the airlock\'s and one more (' + Object.keys(pl.decks) + ')');
  ok(pl.decks.main.rooms.some(function (r) { return r.id === 'airlock'; }), 'the deck called main has the airlock');
  ok(three.walk.views.every(function (v) { return v.items.some(function (it) { return it.kind === 'deckway'; }); }), 'the lift can be called from all three');
  var one = drawn(); one.pieces.forEach(function (q) { if (q.id === 'airlock') { q.decks = ['d0']; q.x0 = -4.6; q.x1 = -0.8; q.z0 = -2; q.z1 = 4; } });
  one.pieces = one.pieces.filter(function (q) { return ['cockpit', 'spine', 'lift', 'airlock', 'engine'].indexOf(q.id) >= 0 && q.decks[0] !== 'd2'; });
}

console.log('what a yard will not build');
function refuses(what, change, words) {
  var p = drawn(); change(p, function (id, n) { return p.pieces.filter(function (q) { return q.id === id; })[n || 0]; });
  var r = C.problems(p);
  ok(r.length && r.some(function (q) { return words.test(q.why); }), what + (r.length ? ': ' + r[0].why : ': was let through'));
}
refuses('no cockpit', function (p, a) { p.pieces.splice(p.pieces.indexOf(a('cockpit')), 1); p.doors.shift(); }, /cockpit/);
refuses('no airlock', function (p, a) { var l = a('airlock'); p.doors = p.doors.filter(function (d) { return d.a !== l.uid && d.b !== l.uid; }); p.pieces.splice(p.pieces.indexOf(l), 1); }, /entry/);
refuses('a room in front of the glass', function (p) { p.pieces.push({ uid: 'p90', id: 'ship:lounge', decks: ['d0'], x0: -1.5, x1: 1.5, z0: 7, z1: 9, rot: 0 }); SP.addDoor(p, 'p90', p.pieces[0].uid, 'door'); }, /glass nose/);
refuses('decks on top of each other', function (p) { p.decks[1].y = -2; }, /too close|deck/);
refuses('a tiny airlock', function (p, a) { var l = a('airlock'); l.z0 = -2; l.z1 = -0.9; }, /airlock/);
refuses('a room under the way out', function (p, a) { var l = a('airlock'), s = a('ship:stores'); p.decks.push({ id: 'd3', y: -9 }); a('lift').decks.push('d3'); p.pieces.push({ uid: 'p91', id: 'cargo', decks: ['d3'], x0: -2, x1: 2, z0: -2, z1: 4, rot: 0 }); SP.addDoor(p, 'p91', a('lift').uid, 'door'); }, /way out/);
refuses('a hull no berth would take', function (p, a) { a('spine', 1); p.pieces.push({ uid: 'p92', id: 'spine', decks: ['d1'], x0: 3.4, x1: 40, z0: 1, z1: 2, rot: 0 }); SP.addDoor(p, 'p92', a('lifesupport').uid, 'door'); }, /berth/);

console.log('the row she gets');
var id = three && three.id, row = H[id];
ok(C.isCustom(id) && Object.keys(H).indexOf(id) < 0, 'she is not one of the ships anybody sells');
ok(C.register(drawn()).id === id, 'the same plan is the same ship');
var other = drawn(); other.name = 'Another'; ok(C.idOf(other) !== id, 'and another plan is another');
['dryMass', 'thrustKN', 'thrusterCap', 'fuelCap', 'cargoCap', 'hullMax', 'rackSlots', 'powerMW', 'fitMass', 'price'].forEach(function (k) { ok(row[k] >= 0 && isFinite(row[k]), k + ' is a figure (' + row[k] + ')'); });
var top = {}; Object.keys(H).forEach(function (k) { var h = H[k]; if (h.size !== row.size) return; ['thrustKN', 'cargoCap', 'hullMax', 'powerMW'].forEach(function (f) { top[f] = Math.max(top[f] || 0, h[f]); }); });
Object.keys(top).forEach(function (f) { ok(row[f] <= top[f], f + ' is no better than the best of her size (' + row[f] + ' / ' + top[f] + ')'); });

console.log('out of a file');
[null, 5, '', '{', '{"format":1}', JSON.stringify({ format: 1, kind: 'ship', name: '<b>', decks: [], pieces: [], doors: [] }), new Array(500000).join('x')].forEach(function (t) { ok(C.registerText(t) === null, 'nonsense is not a ship: ' + String(t).slice(0, 20)); });
ok(C.registerText(SP.stringify(drawn())) === id, 'and hers is hers');

/* A place for each gun she can carry, and no more. */
['talon', 'mule', 'longhaul'].forEach(function (id) {
  var p = S.fromHull(id).plan, n = C.figures(p).slots.hardpoint, k = D.skin(p, R.cockpitGeometry(R.cockpitSpec({ dryMass: C.figures(p).dryMass }))).src.mounts.length;
  ok(k === n, id + ': ' + k + ' gun mounts on her for ' + n + ' guns');
});
console.log(pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
