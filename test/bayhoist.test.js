/* bayhoist.test.js - down from a high bay door on a platform (2027-01-01).
 *
 *     node test/bayhoist.test.js
 *
 * Astra saw the way in at the spine stations go wrong inside. Two things did:
 *
 *   1. The curtained bays at the spines and the cylinders have their door
 *      high up a wall, and the stand had been moved on to the floor of the
 *      room. She came in through the door and fell to it, 400 to 490 m in
 *      four seconds, with nothing under her. Held here: every such door has
 *      a platform (Render.bayHoists) level with its sill and its floor; she
 *      goes down on it, with its deck under her the whole way, and comes down
 *      no other way between the door and her stand.
 *      Later that day the spines' lower bays were turned the right way up
 *      (test/spinebays.test.js) and the cylinders retired, so no station in
 *      the game has such a door. That is held first. The platform is then
 *      tried on the retired cylinders, which are the models that have them.
 *   2. She rolled 95 to 150 m past the hub lift, stopped and backed on to
 *      it. Held here: no way in turns straight back on itself.
 */
'use strict';
['vec3', 'rng', 'slipspace', 'kepler', 'mining', 'economy', 'generate', 'galaxy', 'sim', 'combat', 'hulls', 'ports', 'render']
  .forEach(function (m) { require('../src/' + m + '.js'); });
var Gen = global.Gen, Sim = global.Sim, R = global.Render, Lib = global.PortLib;
var pass = 0, fail = 0;
function ok(name, good, info) {
  if (good) { pass++; console.log('  ok    ' + name); } else { fail++; console.log('  FAIL  ' + name + (info ? '  ' + info : '')); }
}
function hoistOf(id, i) { return R.berthHoist ? R.berthHoist(id, i) : null; }
var HIGH = 0.03;       // radii from sill to floor that are a fall and not a step (Render.HOIST_DROP)

/* ---- no station in the game has a high door ---------------------------- */
var drop = [];
Object.keys(Lib).forEach(function (id) {
  if (!/^(spine|cylinder|skimmer|ring|fab|refinery|cradle)-/.test(id) || /-site-/.test(id) || R.PORT_HELD_BACK[id]) return;
  ((Lib[id].anchors || {}).berths || []).forEach(function (b, i) {
    var s = R.berthStandIn(id, i);
    if (s && s.length >= 4 && s[2] - R.berthDeck(id, i) >= HIGH) drop.push(id + ' ' + i);
  });
});
ok('no station in the game has a door high over its floor', !drop.length, drop.join(', '));
Object.keys(R.PORT_HELD_BACK).forEach(function (id) { if (/^cylinder/.test(id)) delete R.PORT_HELD_BACK[id]; });

/* ---- every model with a high door ------------------------------------- */
var high = 0, none = [], off = [], ids = Object.keys(Lib).filter(function (id) {
  return /^(spine|cylinder|skimmer|ring|fab|refinery)-/.test(id) && !/-site-/.test(id) && !(R.PORT_HELD_BACK || {})[id];
});
ids.forEach(function (id) {
  var bs = ((Lib[id].anchors || {}).berths || []);
  for (var i = 0; i < bs.length; i++) {
    var sIn = R.berthStandIn(id, i), deck = R.berthDeck(id, i);
    if (!sIn || sIn.length < 4 || sIn[2] - deck < HIGH) continue;
    high++;
    var h = hoistOf(id, i);
    if (!h) { none.push(id + ' ' + i); continue; }
    if (Math.abs(h.sill - sIn[2]) > 0.001 || Math.abs(h.sill - h.travel - deck) > 0.001) off.push(id + ' ' + i);
  }
});
ok('there are high bay doors to look at (' + high + ')', high >= 20);
ok('every one of them has a platform', !none.length, none.join(', '));
ok('whose top is the sill and whose foot is the floor', !off.length, off.join(', '));

/* ---- and the way in, at stations that are in the game ------------------ */
var seen = {}, rode = 0, falls = [], bare = [], back = [], held = [];
['kawartha', 'beaverton', 'driftwood', 'heartbeat'].forEach(function (seed) {
  Gen.generateSystem(seed).ports.forEach(function (p) {
    if (p.surface || p.seaPlatform || !p.docking) return;
    var id = R.portModelFor(p);
    if (!id || seen[id] || !/^(spine|cylinder)-/.test(id)) return;
    seen[id] = 1;
    var r = p.radius || 1, g = Gen.bayGeometry(p);
    for (var b = 0; b < g.berths; b++) {
      var P = Sim.arrivalPath(p, b), at = id + ' ' + b;
      if (!P || !P.through || !P.through.length) continue;
      var pl = [P[P.length - 2]].concat(P.through, [P[P.length - 1]]);
      for (var i = 1; i + 1 < pl.length; i++) {
        var A = pl[i - 1], B = pl[i], C = pl[i + 1];
        var la = Math.hypot(B.x - A.x, B.y - A.y, B.z - A.z), lc = Math.hypot(C.x - B.x, C.y - B.y, C.z - B.z);
        var dot = (B.x - A.x) * (C.x - B.x) + (B.y - A.y) * (C.y - B.y) + (B.z - A.z) * (C.z - B.z);
        /* Along the floor: settling on to a lift that then goes up is meant. */
        if (Math.hypot(B.x - A.x, B.y - A.y) * r > 0.02 && Math.hypot(C.x - B.x, C.y - B.y) * r > 0.02 && dot < -0.9 * la * lc) back.push(at + ' ' + Math.round(lc * r * 1000) + ' m');
      }
      var h = hoistOf(id, b), sB = R.berthStandIn(id, b), door = Gen.berthApertures(p, b).mid;
      if (!sB || sB.length < 4 || sB[2] - R.berthDeck(id, b) < HIGH) continue;
      rode++;
      var L = Sim.legsFor(p, b), tot = Sim.arrivalTotal(p, b), t0 = tot - L[L.length - 1].dur, ph = Sim.routePhases(P, r);
      var prev = null, high1 = P[P.length - 1].z - R.berthDeck(id, b), top = sB[2] + high1, fell = 0, gap = 0;
      for (var t = t0; t <= tot; t += 0.1) {
        var q = Sim.railPoint(p, P, L, t), v = q.loc;
        /* In the room: inside its door, and over nothing but it. */
        var inRoom = prev && Math.abs(v.x - door[0]) < 0.25 && Math.abs(v.y - door[1]) < 0.25 && v.z < top + 0.002 && t > tot - 40;
        var on = h && Math.hypot(v.x - h.mid[0], v.y - h.mid[1]) < 1e-5;
        if (inRoom && !on) fell += Math.max(0, prev.z - v.z);
        if (on && q.ride === 'ride') Sim.carsCalled(P, ph, t - t0).movers.forEach(function (m) {
          if (m.node === h.node) gap = Math.max(gap, Math.abs(v.z - g.standoff - (h.sill + m.s)) * r);
        });
        prev = v;
      }
      if (fell > 0.01) falls.push(at + ' ' + Math.round(fell * r * 1000) + ' m');
      if (gap > 0.002) bare.push(at + ' ' + Math.round(gap * 1000) + ' m');
      if (!h) continue;
      /* It waits for her at the door, and stays down with her at the berth. */
      var left = Sim.carsLeft(p, b), mine = left && left.movers.filter(function (m) { return m.node === h.node; })[0];
      if (!mine || Math.abs(mine.s + h.travel) > 1e-6) held.push(at);
    }
  });
});
ok('ways in to ' + rode + ' such bays were ridden', rode >= 6);
ok('she comes down on the platform and no other way', !falls.length, falls.join(', '));
ok('with its deck under her the whole way', !bare.length, bare.join(', '));
ok('and it is there at the floor while she is in the berth', !held.length, held.join(', '));
ok('no way in turns straight back on itself', !back.length, back.join(', '));

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
