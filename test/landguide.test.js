/* landguide.test.js - the landing guide says what the landing is.
 *
 *     node test/landguide.test.js
 *
 * Astra's design, 2026-12-25: for docking by hand, a target area to put the
 * ship down on, a marker that shows an overshoot, and whether the bottom of
 * the hull is parallel with the floor (src/landguide.js). Held here at one
 * station of every design in the game's own systems, for a small, a medium
 * and two large hulls:
 *   1. everything is read in the deck's frame: standing on the mark she reads
 *      as standing on it, a ship keeping still over a deck that is going round
 *      its planet is not drifting, and a tilt is a tilt against the deck;
 *   2. an overshoot shows before it happens, and slowing down clears it;
 *   3. WHAT IT CALLS GOOD COUNTS. She is flown on from wherever the guide says
 *      GOOD, however high: her place when she touches has to be inside
 *      the outline, and the game's own landing test has to take her, free of
 *      charge. If the clamps' rules move and the guide does not, this fails;
 *   4. and it is said of nothing but a landing: not climbing, not hovering, not
 *      under the deck. The first
 *      version said it of all of those, and this file passed, because it left
 *      out every state the guide had no touchdown for.
 */
'use strict';
['vec3', 'rng', 'slipspace', 'kepler', 'mining', 'economy', 'generate', 'galaxy', 'sim', 'combat', 'hulls', 'hullfit']
  .forEach(function (m) { require('../src/' + m + '.js'); });
require('../src/ports.js');
require('../src/render.js');
const LG = require('../src/landguide.js');
const R = globalThis.Render, Gen = globalThis.Gen, Sim = globalThis.Sim, V = globalThis.V, Combat = globalThis.Combat;

let pass = 0, fail = 0;
function check(name, ok, detail) {
  if (ok) pass++; else fail++;
  console.log('  ' + (ok ? 'ok  ' : 'FAIL') + ' ' + name + (detail !== undefined && detail !== '' ? '   ' + detail : ''));
}
const FEET = Sim.DECK_TOUCH_KM;      // down is this near the deck
const HULLS = ['talon', 'mule', 'capital', 'carrier'], T = 5000, DEG = Math.PI / 180;
function shipOf(id, p) {
  return { hullId: id, dryMass: Combat.HULLS[id].dryMass, fuel: 1, fuelCap: 1, thrusterFuel: 1, thrusterCap: 1, cargo: {}, gear: true, hullHp: 100, hullMax: 100,
           pos: V.zero(), vel: V.zero(), fwd: { x: 1, y: 0, z: 0 }, up: { x: 0, y: 0, z: 1 }, right: { x: 0, y: -1, z: 0 }, cleared: { [p.id]: true } };
}
let seed = 7;
function rnd() { seed = (seed * 16807) % 2147483647; return seed / 2147483647; }

const seen = {}, places = [];
['kawartha', 'beaverton', 'driftwood', 'heartbeat'].forEach(function (name) {
  const sys = Gen.generateSystem(name);
  sys.ports.forEach(function (p) {
    const m = R.portModelFor(p);
    if (p.surface || p.seaPlatform || !p.docking || !m || seen[m] || !Gen.modelledBerths(p)) return;
    seen[m] = 1; places.push({ sys: sys, p: p, m: m });
  });
});

/* A hand on the deck: puts her at along, side and height (km, off the pose she
 * stands in on the mark), moving over the deck at va, vs, vu (km/s), turned by
 * yaw, pitch and roll (degrees; nose up, right side up). */
function hand(q, ship, mark, t) {
  const p = q.p, r = p.radius || 1, b = Sim.portBasis(p, q.sys, t), c = Math.cos(mark.a), s = Math.sin(mark.a);
  const F = V.addScaled(V.scale(b.east, c), b.north, s), S = V.addScaled(V.scale(b.east, s), b.north, -c), U = b.up;
  const up0 = Gen.bayGeometry(p).standoff * r + Sim.railHull(ship, p).rise;
  function place(tt, a, d, u) {
    const bb = Sim.portBasis(p, q.sys, tt), f = V.addScaled(V.scale(bb.east, c), bb.north, s), g = V.addScaled(V.scale(bb.east, s), bb.north, -c);
    return V.addScaled(V.addScaled(V.addScaled(V.addScaled(V.addScaled(V.addScaled(bb.entrance.pos, bb.east, mark.deck.x * r), bb.north, mark.deck.y * r),
      bb.up, mark.deck.z * r + up0), f, a), g, d), bb.up, u);
  }
  return {
    place: place,
    put: function (a, d, u, va, vs, vu, yaw, pitch, roll) {
      ship.pos = place(t, a, d, u);
      /* Over the deck, so the deck's own motion there is in it. */
      ship.vel = V.scale(V.sub(place(t + 0.5, a + va * 0.5, d + vs * 0.5, u + vu * 0.5), place(t - 0.5, a - va * 0.5, d - vs * 0.5, u - vu * 0.5)), 1);
      let f = F, rt = S, up = U;
      const turn = function (ax, by) { f = V.rotateAroundAxis(f, ax, by); rt = V.rotateAroundAxis(rt, ax, by); up = V.rotateAroundAxis(up, ax, by); };
      if (yaw) turn(U, -yaw * DEG);
      if (pitch) turn(rt, pitch * DEG);
      if (roll) turn(f, -roll * DEG);
      ship.fwd = f; ship.right = rt; ship.up = up;
      ship.docked = null; ship.arrival = null; ship.hullHp = 100; ship.lastLandingHit = null; ship.crashed = false; ship.gear = true;
      return LG.read(ship, p, mark, q.sys, t);
    }
  };
}

const off = [], drifting = [], tilts = [], noOver = [], notTaken = [], charged = [], falseGood = [], outside = [], early = [], lost = [], inAir = [];
let flown = 0, high = 0, kinds = { small: 0, large: 0 }, hubSlip = 0, none = [];
places.forEach(function (q) {
  HULLS.forEach(function (id) {
    const ship = shipOf(id, q.p), mark = Sim.landingMark(ship, q.p), tag = id + ' at ' + q.m;
    if (!mark) { none.push(tag); return; }
    const h = hand(q, ship, mark, T);
    /* 1. */
    let S = h.put(0, 0, 0, 0, 0, 0, 0, 0, 0);
    if (Math.abs(S.height) > 1e-4 || Math.abs(S.low) > 1e-4 || S.flat > 1e-4 || S.tilt > 0.01 || Math.abs(S.heading) > 1e-3 || S.state !== 'good' ||
        S.dist > 1e-4 || !Sim.clampState(ship, q.p, q.sys, T).takes) off.push(tag + ' ' + S.state + ' ' + (S.height * 1e3).toFixed(2) + ' m, ' + (S.dist * 1e3).toFixed(1) + ' m from the mark');
    if (S.drift > 1e-5 || Math.abs(S.down) > 1e-5) drifting.push(tag + ' ' + (S.drift * 1e3).toFixed(3));
    ship.vel = V.clone(Sim.portBasis(q.p, q.sys, T).entrance.vel);
    hubSlip = Math.max(hubSlip, LG.read(ship, q.p, mark, q.sys, T).drift * 1e3);
    S = h.put(0.01, 0.02, 0.1, 0.003, -0.002, -0.004, 30, 10, 0);
    if (Math.abs(S.pos.along - 0.01) > 1e-5 || Math.abs(S.pos.side - 0.02) > 1e-5 || Math.abs(S.height - 0.1) > 1e-5 ||
        Math.abs(S.vel.along - 0.003) > 1e-5 || Math.abs(S.vel.side + 0.002) > 1e-5 || Math.abs(S.down - 0.004) > 1e-5 ||
        Math.abs(S.heading - 30 * DEG) > 1e-3 || Math.abs(S.pitch - 10) > 0.01 || Math.abs(S.roll) > 0.01) tilts.push(tag + ' ' + JSON.stringify([S.pos, S.vel, S.pitch, S.roll, S.heading]));
    const lowBy = S.height - S.low;
    if (Math.abs(lowBy - Math.sin(10 * DEG) * mark.l / 2) > 1e-4) tilts.push(tag + ' lowest corner');
    const rough = h.put(0, 0, 0.15, 0, 0, -0.004, 0, 0, 8).state, over = h.put(0, 0, 0.15, 0, 0, -0.004, 0, 0, 20).state;
    if (rough !== 'high' || over !== 'tilt') tilts.push(tag + ' high up, 8 degrees says ' + rough + ', 20 says ' + over);
    S = h.put(0, 0, 0.025, 0, 0, -0.004, 0, 0, 8);
    if (Math.abs(S.roll - 8) > 0.01 || Math.abs(S.pitch) > 0.01 || S.level || S.state !== 'tilt') tilts.push(tag + ' roll ' + S.roll.toFixed(2) + ' ' + S.state);
    /* 2. In along the outline, an outline's half length short of its middle:
     * fast enough to be past the far edge, and slow enough not to be. */
    const back = mark.l / 2 + 0.03, quick = (back + mark.l / 2 + 0.03) / LG.LOOK_S, gentle = back / LG.LOOK_S;
    S = h.put(-back, 0, 0.12, quick, 0, 0, 0, 0, 0);
    const slow = h.put(-back, 0, 0.12, gentle, 0, 0, 0, 0, 0);
    if (!S.over || S.end.along <= mark.l / 2 || slow.over || !slow.inArea) noOver.push(tag);
    /* ...sideways, and coming down as well: the marker is the place itself. */
    S = h.put(0, -0.02, 0.02, 0, 0.012 + mark.w / 4, -0.005, 0, 0, 0);
    if (!S.over || !S.lands || Math.abs(S.end.side - (-0.02 + (0.012 + mark.w / 4) * (0.02 - FEET) / 0.005)) > 1e-4) noOver.push(tag + ' sideways ' + S.state);
    /* 3. */
    for (let k = 0, n = 0; k < 300 && n < 6; k++) {
      const a = (rnd() - 0.5) * mark.l * 1.2, d = (rnd() - 0.5) * mark.w * 1.6, u = 0.005 + rnd() * (k % 2 ? 0.05 : 0.2);
      const va = (rnd() - 0.5) * 0.008, vs = (rnd() - 0.5) * 0.005, vu = -0.002 - rnd() * 0.012 + (k % 9 ? 0 : 0.016);
      const yaw = (rnd() - 0.5) * 360, pitch = (rnd() - 0.5) * 6, roll = (rnd() - 0.5) * 6;
      S = h.put(a, d, u, va, vs, vu, yaw, pitch, roll);
      if (S.state !== 'good') continue;
      const low = S.height - S.low, tt = Math.max(0, (u - low - FEET) / -vu);                     // worked out here, not asked of it
      if (!(vu < 0 && tt <= LG.TOUCH_S + 0.01)) { early.push(tag + ' ' + tt.toFixed(1) + ' s'); continue; }
      if (Math.abs(a + va * tt) > S.area.hl + 1e-6 || Math.abs(d + vs * tt) > S.area.hw + 1e-6) outside.push(tag);
      if (tt > LG.LOOK_S) high++;
      n++; flown++; kinds[id === 'capital' || id === 'carrier' ? 'large' : 'small']++;
      let took = false, from = V.clone(ship.pos);
      /* Held as she is to the deck, which turns under her by a degree on the way. */
      const b0 = Sim.portBasis(q.p, q.sys, T), axes = ['fwd', 'up', 'right'].map(function (k) { return [k, V.dot(ship[k], b0.east), V.dot(ship[k], b0.north), V.dot(ship[k], b0.up)]; });
      for (let i = 1; i <= (tt + 1) * 10 && !took; i++) {
        const t = T + i * 0.1, w = i * 0.1;
        ship.pos = h.place(t, a + va * w, d + vs * w, u + vu * w);
        const bt = Sim.portBasis(q.p, q.sys, t);
        axes.forEach(function (x) { ship[x[0]] = V.addScaled(V.addScaled(V.scale(bt.east, x[1]), bt.north, x[2]), bt.up, x[3]); });
        const over = Sim.clampState(ship, q.p, q.sys, t);
        ship.vel = V.sub(h.place(t + 0.5, a + va * (w + 0.5), d + vs * (w + 0.5), u + vu * (w + 0.5)), h.place(t - 0.5, a + va * (w - 0.5), d + vs * (w - 0.5), u + vu * (w - 0.5)));
        /* It says so all the way down, and she is still in its hands. */
        const say = over && over.low > FEET ? LG.read(ship, q.p, mark, q.sys, t) : null;
        if (say && say.state !== 'good') lost.push(tag + ' ' + (over.low * 1e3).toFixed(1) + ' m up: ' + say.state);
        const next = V.clone(ship.pos);
        Sim.checkImpact(ship, q.sys, t, true, from, t - 0.1);
        from = next;
        took = !!(ship.docked || ship.arrival);
        if (took && over.low > FEET + 1e-9) inAir.push(tag + ' ' + (over.low * 1e3).toFixed(1) + ' m up');
      }
      if (!took) notTaken.push(tag); else if (ship.hullHp < 100) charged.push(tag);
    }
    /* 4. */
    [['climbing', 'high', 0.1, 0.01, 0], ['hovering', 'high', 0.06, 0, 0], ['hovering far up', 'aim', 2, 0, 0], ['sinking from well up', 'high', 0.25, -0.002, 0],
     ['under the deck', 'under', -0.1, 0, 0], ['under it and sinking', 'under', -0.1, -0.004, 0], ['under it and climbing', 'under', -0.05, 0.004, 0],
     /* The clamps take her facing anywhere, and turn her themselves. */
     ['sideways', 'good', 0.04, -0.004, 90], ['sideways the other way', 'good', 0.04, -0.004, -90], ['backwards', 'good', 0.04, -0.004, 180]].forEach(function (c) {
      const Z = h.put(0, 0, c[2], 0, 0, c[3], c[4], 0, 0);
      if (Z.state !== c[1]) falseGood.push(tag + ' ' + c[0] + ': ' + Z.state);
      if (c[1] !== 'good' && Z.lands) falseGood.push(tag + ' ' + c[0] + ': shown coming down');
    });
    /* Down on the deck, and off the outline: the clamps wait, and so does it. */
    [[mark.l / 2 + 0.02, 0], [0, mark.w / 2 + 0.02]].forEach(function (c) {
      const Z = h.put(c[0], c[1], 0, 0, 0, 0, 0, 0, 0);
      if (Z.state === 'good' || Z.lands || Sim.clampState(ship, q.p, q.sys, T).why !== 'outside') falseGood.push(tag + ' down beside the outline: ' + Z.state);
    });
    /* Skimming in at the deck's own height she is down as she crosses the edge. */
    S = h.put(-(mark.l / 2 + 0.03), 0, 0, mark.l / 5 + 0.02, 0, 0, 0, 0, 0);
    if (S.over || !h.put(-(mark.l / 2 + 0.03), 0, 0.02, mark.l / 5 + 0.02, 0, 0, 0, 0, 0).over) noOver.push(tag + ' skimming in ' + S.state);
    /* And never good for one that would cost her: too fast, or gear up. */
    S = h.put(0, 0, 0.03, 0, 0, -0.03, 0, 0, 0);
    if (S.state !== 'fast' || !(S.damage > 0)) falseGood.push(tag + ' 30 m/s ' + S.state);
    h.put(0, 0, 0.03, 0, 0, -0.004, 0, 0, 0); ship.gear = false;
    if (LG.read(ship, q.p, mark, q.sys, T).state !== 'gear') falseGood.push(tag + ' gear up');
  });
});
console.log('--- the landing guide, ' + places.length + ' station designs ---');
check('designs enough to mean something, and an outline for every hull at each', places.length >= 15 && !none.length, none.join(', '));
check('on the mark she reads as on it: level, square, feet on the deck, where the clamps want her', !off.length, off.slice(0, 4).join(', '));
check('still over the deck is no drift, wherever the bay is', !drifting.length, drifting.slice(0, 4).join(', '));
check('and matching the station\'s middle is not still over the deck', hubSlip > 0.05, 'up to ' + hubSlip.toFixed(2) + ' m/s');
check('place, drift, pitch, roll and heading are the deck\'s', !tilts.length, tilts.slice(0, 3).join(', '));
check('an overshoot shows before it happens, and slowing clears it', !noOver.length, noOver.slice(0, 4).join(', '));
check('landings flown on from GOOD', kinds.small > 100 && kinds.large > 40 && high > 100, flown + ' of them, ' + high + ' from more than ' + LG.LOOK_S + ' s up, ' + kinds.large + ' in a Capital or a Carrier');
check('every one is on her way down', !early.length, early.slice(0, 4).join(', '));
check('and touches inside the outline', !outside.length, outside.length + ' outside ' + outside.slice(0, 4).join(', '));
check('it says so the whole way down', !lost.length, lost.length + ' ' + lost.slice(0, 4).join(', '));
check('every one is taken by the clamps', !notTaken.length, notTaken.slice(0, 4).join(', '));
check('once she is down, and not before', !inAir.length, inAir.slice(0, 4).join(', '));
check('and costs her nothing', !charged.length, charged.slice(0, 4).join(', '));
check('good is never said climbing, hovering, under the deck, down beside the outline, too fast or gear up; and it is, whichever way she faces', !falseGood.length, falseGood.slice(0, 4).join(', '));

console.log(fail ? '\n' + fail + ' FAILED, ' + pass + ' passed' : '\nall ' + pass + ' passed');
process.exit(fail ? 1 : 0);
