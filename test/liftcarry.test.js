/* liftcarry.test.js — in a lift's shaft she is ON the lift (2026-12-21).
 *
 *     node test/liftcarry.test.js
 *
 * Astra, from her berth at Threshold Dock (a spine): "cargo elevators still
 * have the ship fly down through them once the ship could technically reach
 * the exit of the station - the elevator's travel must complete before the
 * ship can move off it, and the slab cargo lifts need to sit flush with the
 * floor plate at the top or bottom of the shaft."
 *
 * Measured that day on every spine: the way from the heavy bay to the lower
 * bays goes UP the hub lift from the hall floor and then DOWN hoist D, and
 * a route rode one lift (Gen.berthRoute's `ride`, Sim.routePhases). The
 * other was flown: at spine-m 85 m straight up the hub shaft in the middle
 * of a drive, the slab left on the hall floor under her (it was never drawn
 * moving at all: Render keeps it as a `car`, and only the ring's car had a
 * pose to be drawn at). A departure is that run backwards, which is the
 * ship flying down the shaft that she saw.
 *
 * Held here, on the routed rails of every spine (the one family whose
 * routes take two lifts) and every skimmer (whose sort lift stands in an
 * open hall, see OPEN_HALL; the sweep below says what it looked at), sampling
 * the whole arrival four times a second:
 *   1. IN A SHAFT, THE DECK IS UNDER HER. Whenever the hull is inside the
 *      column a lift's deck sweeps, that lift's deck - where the pose says
 *      it is drawn - is no more than HOVER under her keel. HOVER is the
 *      height she is carried along a hall over its floor (measured 0.0081,
 *      0.0086 and 0.0099 radii over the three hubs' slabs at rest; the
 *      fault was 0.06 and more), so driving over a slab that is lying
 *      flush in the floor is driving over the floor.
 *   2. SHE DOES NOT MOVE ALONG A SHAFT EXCEPT ON ITS CAR. Whenever she is
 *      in a slab's column and climbing or sinking, the pose calls it a ride
 *      and that deck is at her keel (SEATED) - or she is within HOVER of
 *      the deck, being set down on it or lifted off it.
 *   3. THE TRAVEL COMPLETES BEFORE SHE MOVES OFF. From the sample a ride
 *      starts to the sample it ends she does not move across the deck, and
 *      the pose reports the settle at each end ('board', 'alight').
 *   4. NO CAR JUMPS, and every car she called was home when the rail began
 *      and is where she got off it when it ends (it waits for her there;
 *      until 2026-12-27 it went home empty) - so a departure, which is this
 *      rail run backwards, starts and ends the same way.
 *   5. THE SLAB'S STOPS: at the foot of its run the hub slab is flush with
 *      the hall floor (its rest), and where she leaves it for the hoist its
 *      deck is level with the hoist's deck.
 * Like every suite here it is blind to how it looks.
 */
'use strict';
['vec3', 'rng', 'slipspace', 'kepler', 'mining', 'economy', 'generate', 'galaxy', 'sim', 'combat', 'hulls']
  .forEach(function (m) { require('../src/' + m + '.js'); });
try { require('../src/ports.js'); } catch (e) {}
require('../src/render.js');
const R = globalThis.Render, Gen = globalThis.Gen, Sim = globalThis.Sim;

let pass = 0, fail = 0;
function check(c, msg, extra) {
  if (c) { pass++; console.log('  ok   ' + msg + (extra ? '   ' + extra : '')); }
  else { fail++; console.log('  FAIL ' + msg + (extra ? '   ' + extra : '')); }
}

const HOVER = 0.015, SEATED = 0.0015, DT = 0.25;
/* AT BOTH ENDS OF THE SIZES THE GALAXY BUILDS (2026-12-21). A station's
 * radius ran from 1.32 to 6.70 km over ten systems sampled that day, and
 * the routed way is not the same shape at both: the router keeps a hull's
 * clearance from the walls in metres, so in a big station it can hug a
 * corner a small one cannot. The first cut of the fix was measured at 1.32
 * only (Threshold Dock is 1.31), where the way up the hub shaft stands
 * 0.011 to 0.031 radii INSIDE the slab's edge. At 3.5 and up it stands
 * 0.004 to 0.008 OUTSIDE it, in the gap between the slab and the hoist's
 * head - still the lift's shaft, 455 m of it at 6.7 km - and the fix did
 * not see it. Nothing else plumb on any spine's way is nearer a slab than
 * 0.087. So "in a slab's shaft", for climbing and sinking, is its
 * footprint and NEAR round it. */
const RADII = [1.32, 6.7], NEAR = 0.02;
/* Lengths below are radii; the messages give them as metres at 1.32 km. */
const sys = Gen.generateSystem('cut-sweep');
/* One station for each size: a rail's leg table is kept by station and
 * model (Sim legsFor), rightly, since no station changes size - so one
 * station resized under it would be timed at the first size it was asked
 * at. */
const STS = sys.ports.filter(function (p) { return !p.surface && p.docking; });
const MODELS = ['spine-s', 'spine-m', 'spine-l', 'skimmer-s', 'skimmer-m', 'skimmer-l'].filter(function (id) { return globalThis.PortLib && globalThis.PortLib[id]; });
/* A LIFT THAT STANDS IN AN OPEN HALL (2026-12-21). The skimmers' sort lift
 * is a slab in the floor of the sort hall, and the hall is one room from
 * that floor to the deck 436 m over it: cast through skimmer-l's triangles
 * that day, nothing stands between z 0.32 and 0.635 anywhere within the
 * hall round the slab - no shaft walls, no floor between. The ways to the
 * shelf bays fly the hall (56 to 183 m over its floor, the converter's
 * via points), and where one passes over the slab it is over the floor
 * like anywhere else in the room - and bay 5's way climbs 132 m there, in
 * the air of the room. So rules 1 and 2 hold for such a lift only on a
 * rail that calls it. And none should: the first cut of extraRides took
 * skimmer-l bay 5's climb over the slab for a ride, and the slab came 183 m
 * up off the floor to meet her in mid-air and let her go in mid-air 132 m
 * higher - a lift stopping at neither end of its run, at no deck at all,
 * which is the opposite of "flush with the floor plate at the top or
 * bottom of the shaft". Rule 5 holds that. */
const OPEN_HALL = { sortLiftCar: true };

/* Every lift of a model as the renderer draws it: the slabs it keeps as
 * cars (fitted to their decks, Render fitCarRuns) and the hoists it keeps
 * as movers. `s` runs along `axis` from the pose the art left it in. */
function liftsOf(id) {
  const out = [];
  const doors = R.portDoors(id), lib = R.libPort(id);
  ((doors && doors.cars) || []).forEach(function (c) {
    if (!c.min || !c.max || !c.d || Math.abs(c.d[0]) + Math.abs(c.d[1]) > 1e-9 || !c.d[2]) return;
    out.push({ node: c.node, slab: true, axis: [0, 0, c.d[2] > 0 ? 1 : -1], range: [0, Math.abs(c.d[2])],
               min: c.min, max: c.max, deck: c.max[2], rest: 0 });
  });
  ((lib && lib.movers) || []).forEach(function (m) {
    if (!m.axis || !m.range || !(m.range[1] - m.range[0] > 1e-6)) return;
    const low = m.foot || m.landing;
    out.push({ node: m.node, slab: false, axis: m.axis, range: m.range, min: m.min, max: m.max,
               deck: typeof m.deck === 'number' ? m.deck : m.max[2], rest: low ? low.s : 0 });
  });
  return out;
}
/* Where the pose has a lift, along its axis. */
function stateOf(L, p) {
  if (L.slab) return (p.car && p.car.node === L.node) ? p.car.f * (L.range[1] - L.range[0]) : L.rest;
  const list = p.movers || (p.mover ? [p.mover] : []);
  for (let i = 0; i < list.length; i++) if (list[i] && list[i].node === L.node) return list[i].s;
  return L.rest;
}

let berths = 0, twoLift = 0;
const worst = { hover: 0, hoverAt: '', climb: 0, climbAt: '', slide: 0, slideAt: '', jump: 0, jumpAt: '', home: 0, homeAt: '' };
const settles = { rides: 0, board: 0, alight: 0 };
const slabStops = [];

RADII.forEach(function (RAD, ri) {
const st = STS[ri], role = R.portRole(st);
MODELS.forEach(function (id) {
  R.assignPort(role, id);
  st.radius = RAD;
  const lifts = liftsOf(id);
  const g = Gen.bayGeometry(st), so = g.standoff || 0;
  const basis = Sim.portBasis(st, sys, 0);
  const rad = st.radius;
  for (let b = 0; b < Math.max(1, g.berths); b++) {
    const path = Sim.arrivalPath(st, b);
    if (!path || path.length < 10 || !path.through || path.car || path.carriage) continue;
    berths++;
    const total = Sim.arrivalTotal(st, b);
    const used = {}, railHover = {}, railClimb = {};
    let prev = null, prevS = null, rideFrom = null, seenBoard = false, lastRide = null;
    for (let el = 0; el <= total + 1e-9; el += DT) {
      const p = Sim.arrivalPose(st, sys, 0, b, Math.min(el, total));
      if (!p) continue;
      const d = { x: p.pos.x - basis.entrance.pos.x, y: p.pos.y - basis.entrance.pos.y, z: p.pos.z - basis.entrance.pos.z };
      const c = [(d.x * basis.east.x + d.y * basis.east.y + d.z * basis.east.z) / rad,
                 (d.x * basis.north.x + d.y * basis.north.y + d.z * basis.north.z) / rad,
                 (d.x * basis.up.x + d.y * basis.up.y + d.z * basis.up.z) / rad];
      const keel = c[2] - so;
      const at = id + ' r' + RAD + ' b' + b + ' ' + el.toFixed(2) + ' s ' + p.legId + (p.ride ? ':' + p.ride : '');
      const sNow = {};
      let onDeck = null;
      lifts.forEach(function (L) {
        const s = stateOf(L, p);
        sNow[L.node] = s;
        /* 4. no jumps; called cars noted. */
        if (prevS && Math.abs(s - prevS[L.node]) > worst.jump) { worst.jump = Math.abs(s - prevS[L.node]); worst.jumpAt = at + ' ' + L.node; }
        if (Math.abs(s - L.rest) > 1e-6) used[L.node] = true;
        /* The deck position that would put this lift under her keel here,
         * and whether she is in the column it sweeps. */
        const want = Math.abs(L.axis[2]) > 0.3 ? (keel - L.deck) / L.axis[2] : null;
        if (want === null) return;
        const wc = Math.max(L.range[0], Math.min(L.range[1], want));
        const inX = c[0] > L.min[0] + L.axis[0] * wc && c[0] < L.max[0] + L.axis[0] * wc;
        const inY = c[1] > L.min[1] + L.axis[1] * wc && c[1] < L.max[1] + L.axis[1] * wc;
        const pad = L.slab ? NEAR : 0;
        const nearX = c[0] > L.min[0] + L.axis[0] * wc - pad && c[0] < L.max[0] + L.axis[0] * wc + pad;
        const nearY = c[1] > L.min[1] + L.axis[1] * wc - pad && c[1] < L.max[1] + L.axis[1] * wc + pad;
        if (!nearX || !nearY) return;
        if (want < L.range[0] - 0.004 || want > L.range[1] + 0.004) return;       // over or under the whole run
        const gap = keel - (L.deck + L.axis[2] * s);
        /* 1. the deck is under her. */
        if (inX && inY) {
          if (!railHover[L.node] || Math.abs(gap) > railHover[L.node].gap) railHover[L.node] = { gap: Math.abs(gap), at: at + ' ' + L.node };
          if (Math.abs(gap) <= SEATED) onDeck = L;
        }
        /* 2. climbing or sinking only on the car, as a ride. */
        if (prev && Math.abs(c[2] - prev[2]) > 2e-4 && Math.abs(c[0] - prev[0]) + Math.abs(c[1] - prev[1]) < Math.abs(c[2] - prev[2]) * 0.2 + 1e-5 && L.slab) {
          /* ...or setting down on it or lifting off it: she comes to a
           * slab at the hall's height, stops over it, and is lowered that
           * last HOVER on to the deck (Sim slabSeat). */
          const bad = ((p.ride === 'ride' && Math.abs(gap) <= SEATED) || Math.abs(gap) <= HOVER) ? 0 : Math.abs(c[2] - prev[2]);
          if (bad > 0 && (!railClimb[L.node] || bad > railClimb[L.node].step)) railClimb[L.node] = { step: bad, at: at + ' ' + L.node };
        }
      });
      /* 3. she does not cross the deck while the car runs. */
      if (p.ride === 'board') seenBoard = true;
      if (p.ride === 'ride') {
        if (!rideFrom) { rideFrom = { c: prev || c, lift: onDeck, board: seenBoard }; settles.rides++; if (seenBoard) settles.board++; }
        lastRide = { c: c, lift: onDeck };
        if (onDeck && rideFrom.lift === onDeck) {
          /* From where the car stood before this sample: the run has
           * already begun by the first sample that calls it a ride. */
          const L = onDeck, s = sNow[L.node], s0 = rideFrom.s0 === undefined ? (rideFrom.s0 = (prevS ? prevS[L.node] : s)) : rideFrom.s0;
          const off = Math.abs((c[0] - L.axis[0] * (s - s0)) - rideFrom.c[0]) + Math.abs((c[1] - L.axis[1] * (s - s0)) - rideFrom.c[1]);
          if (off > worst.slide) { worst.slide = off; worst.slideAt = at + ' ' + L.node; }
        }
      } else {
        if (rideFrom) {
          if (p.ride === 'alight') settles.alight++;
          if (rideFrom.lift && rideFrom.lift.slab && lastRide) {
            slabStops.push({ id: id + ' r' + RAD, b: b, node: rideFrom.lift.node, from: rideFrom.s0, to: sNow[rideFrom.lift.node], lift: rideFrom.lift, keelTo: lastRide.c[2] - so, lifts: lifts, sNow: sNow });
          }
        }
        rideFrom = null; seenBoard = p.ride === 'board';
      }
      prev = c; prevS = sNow;
    }
    if (Object.keys(used).length >= 2) twoLift++;
    Object.keys(railHover).forEach(function (node) {
      if (OPEN_HALL[node] && !used[node]) return;
      if (railHover[node].gap > worst.hover) { worst.hover = railHover[node].gap; worst.hoverAt = railHover[node].at; }
    });
    Object.keys(railClimb).forEach(function (node) {
      if (OPEN_HALL[node] && !used[node]) return;
      if (railClimb[node].step > worst.climb) { worst.climb = railClimb[node].step; worst.climbAt = railClimb[node].at; }
    });
    /* 4. home at the start, and where she got off it at the end. */
    const got = {};
    (function each(ph) { if (!ph) return; each(ph.pre); if (ph.S) got[ph.node] = ph.S[1]; each(ph.post); })(Sim.routePhases(path, rad));
    [0, total].forEach(function (el) {
      const p = Sim.arrivalPose(st, sys, 0, b, el);
      lifts.forEach(function (L) {
        const off = p ? Math.abs(stateOf(L, p) - (el && got[L.node] !== undefined ? got[L.node] : L.rest)) : 0;
        if (off > worst.home) { worst.home = off; worst.homeAt = id + ' r' + RAD + ' b' + b + ' at ' + el.toFixed(1) + ' s ' + L.node; }
      });
    });
  }
});
});

console.log('--- in a lift\'s shaft she is on the lift ---');
check(berths > 0 && twoLift > 0, 'the sweep rode routed rails that call two lifts', berths + ' routed rails on ' + MODELS.join(', ') + ' at ' + RADII.join(' and ') + ' km, ' + twoLift + ' calling two lifts');
check(worst.hover <= HOVER, 'in a shaft, the lift\'s deck is under her keel', '(metres as at 1.32 km) worst ' + (worst.hover * 1320).toFixed(0) + ' m at ' + worst.hoverAt);
check(worst.climb === 0, 'she climbs or sinks in a slab\'s shaft only riding it, deck at her keel', worst.climb ? 'worst step ' + (worst.climb * 1320).toFixed(1) + ' m at ' + worst.climbAt : '');
check(worst.slide < 1e-4, 'she does not move across a deck while it runs', 'worst ' + (worst.slide * 1320).toFixed(2) + ' m' + (worst.slideAt ? ' at ' + worst.slideAt : ''));
check(settles.rides > 0 && settles.board === settles.rides && settles.alight === settles.rides, 'every ride has its settle at each end',
      settles.rides + ' rides, ' + settles.board + ' boarded at rest, ' + settles.alight + ' alighted at rest');
/* A car at the top of its eased run moves 1.5 times its mean speed: the
 * hoists' 345 m in 6 s is 21.6 m a sample (measured), RIDE_SPEED's cap 30 m.
 * A car put somewhere it was not is its whole travel at once, 85 m and up. */
check(worst.jump <= 0.03, 'no car jumps', 'worst step ' + (worst.jump * 1320).toFixed(1) + ' m in ' + DT + ' s' + (worst.jumpAt ? ' at ' + worst.jumpAt : ''));
check(worst.home < 1e-6, 'every car is home when the rail begins, and where she got off it when it ends', worst.home ? (worst.home * 1320).toFixed(1) + ' m off at ' + worst.homeAt : '');
const slabRides = slabStops.length;
let footOff = 0, headOff = 0, headAt = '';
slabStops.forEach(function (q) {
  const lo = Math.min(q.from, q.to), hi = Math.max(q.from, q.to);
  footOff = Math.max(footOff, Math.abs(lo));
  /* Level with another lift's deck at the stop she leaves it by, or at the
   * end of its own run (the deck over the shaft). */
  let best = Math.abs(hi - (q.lift.range[1] - q.lift.range[0]));
  q.lifts.forEach(function (L) {
    if (L === q.lift) return;
    [L.range[0], L.range[1], L.rest].forEach(function (s) {
      best = Math.min(best, Math.abs((q.lift.deck + hi) - (L.deck + L.axis[2] * s)));
    });
  });
  if (best > headOff) { headOff = best; headAt = q.id + ' b' + q.b; }
});
check(slabRides > 0 && footOff < 1e-6, 'a ridden slab\'s lower stop is its rest, flush with the floor it lies in', slabRides + ' slab rides, worst ' + (footOff * 1320).toFixed(2) + ' m');
check(slabRides > 0 && headOff <= SEATED, 'and its upper stop is level with the deck she leaves it for', 'worst ' + (headOff * 1320).toFixed(2) + ' m' + (headAt ? ' at ' + headAt : ''));

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
