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
 * routes take two lifts; the sweep below says what it looked at), sampling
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
 *   4. NO CAR JUMPS, and every car she called is home again when the rail
 *      ends and was home when it began - so a departure, which is this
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
const sys = Gen.generateSystem('cut-sweep');
const st = sys.ports.filter(function (p) { return !p.surface && p.docking; })[0];
const role = R.portRole(st);
const MODELS = ['spine-s', 'spine-m', 'spine-l'].filter(function (id) { return globalThis.PortLib && globalThis.PortLib[id]; });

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

MODELS.forEach(function (id) {
  R.assignPort(role, id);
  st.radius = 1.32;
  const lifts = liftsOf(id);
  const g = Gen.bayGeometry(st), so = g.standoff || 0;
  const basis = Sim.portBasis(st, sys, 0);
  const rad = st.radius;
  for (let b = 0; b < Math.max(1, g.berths); b++) {
    const path = Sim.arrivalPath(st, b);
    if (!path || path.length < 10 || !path.through || path.car || path.carriage) continue;
    berths++;
    const total = Sim.arrivalTotal(st, b);
    const used = {};
    let prev = null, prevS = null, rideFrom = null, seenBoard = false, lastRide = null;
    for (let el = 0; el <= total + 1e-9; el += DT) {
      const p = Sim.arrivalPose(st, sys, 0, b, Math.min(el, total));
      if (!p) continue;
      const d = { x: p.pos.x - basis.entrance.pos.x, y: p.pos.y - basis.entrance.pos.y, z: p.pos.z - basis.entrance.pos.z };
      const c = [(d.x * basis.east.x + d.y * basis.east.y + d.z * basis.east.z) / rad,
                 (d.x * basis.north.x + d.y * basis.north.y + d.z * basis.north.z) / rad,
                 (d.x * basis.up.x + d.y * basis.up.y + d.z * basis.up.z) / rad];
      const keel = c[2] - so;
      const at = id + ' b' + b + ' ' + el.toFixed(2) + ' s ' + p.legId + (p.ride ? ':' + p.ride : '');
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
        if (!inX || !inY) return;
        if (want < L.range[0] - 0.004 || want > L.range[1] + 0.004) return;       // over or under the whole run
        const gap = keel - (L.deck + L.axis[2] * s);
        /* 1. the deck is under her. */
        if (Math.abs(gap) > worst.hover) { worst.hover = Math.abs(gap); worst.hoverAt = at + ' ' + L.node; }
        if (Math.abs(gap) <= SEATED) onDeck = L;
        /* 2. climbing or sinking only on the car, as a ride. */
        if (prev && Math.abs(c[2] - prev[2]) > 2e-4 && Math.abs(c[0] - prev[0]) + Math.abs(c[1] - prev[1]) < Math.abs(c[2] - prev[2]) * 0.2 + 1e-5 && L.slab) {
          /* ...or setting down on it or lifting off it: she comes to a
           * slab at the hall's height, stops over it, and is lowered that
           * last HOVER on to the deck (Sim slabSeat). */
          const bad = ((p.ride === 'ride' && Math.abs(gap) <= SEATED) || Math.abs(gap) <= HOVER) ? 0 : Math.abs(c[2] - prev[2]);
          if (bad > worst.climb) { worst.climb = bad; worst.climbAt = at + ' ' + L.node; }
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
            slabStops.push({ id: id, b: b, node: rideFrom.lift.node, from: rideFrom.s0, to: sNow[rideFrom.lift.node], lift: rideFrom.lift, keelTo: lastRide.c[2] - so, lifts: lifts, sNow: sNow });
          }
        }
        rideFrom = null; seenBoard = p.ride === 'board';
      }
      prev = c; prevS = sNow;
    }
    if (Object.keys(used).length >= 2) twoLift++;
    /* 4. home at both ends. */
    [0, total].forEach(function (el) {
      const p = Sim.arrivalPose(st, sys, 0, b, el);
      lifts.forEach(function (L) {
        const off = p ? Math.abs(stateOf(L, p) - L.rest) : 0;
        if (off > worst.home) { worst.home = off; worst.homeAt = id + ' b' + b + ' at ' + el.toFixed(1) + ' s ' + L.node; }
      });
    });
  }
});

console.log('--- in a lift\'s shaft she is on the lift ---');
check(berths > 0 && twoLift > 0, 'the sweep rode routed rails that call two lifts', berths + ' routed berths on ' + MODELS.join(', ') + ', ' + twoLift + ' calling two lifts');
check(worst.hover <= HOVER, 'in a shaft, the lift\'s deck is under her keel', 'worst ' + (worst.hover * 1320).toFixed(0) + ' m at ' + worst.hoverAt);
check(worst.climb === 0, 'she climbs or sinks in a slab\'s shaft only riding it, deck at her keel', worst.climb ? 'worst step ' + (worst.climb * 1320).toFixed(1) + ' m at ' + worst.climbAt : '');
check(worst.slide < 1e-4, 'she does not move across a deck while it runs', 'worst ' + (worst.slide * 1320).toFixed(2) + ' m' + (worst.slideAt ? ' at ' + worst.slideAt : ''));
check(settles.rides > 0 && settles.board === settles.rides && settles.alight === settles.rides, 'every ride has its settle at each end',
      settles.rides + ' rides, ' + settles.board + ' boarded at rest, ' + settles.alight + ' alighted at rest');
/* A car at the top of its eased run moves 1.5 times its mean speed: the
 * hoists' 345 m in 6 s is 21.6 m a sample (measured), RIDE_SPEED's cap 30 m.
 * A car put somewhere it was not is its whole travel at once, 85 m and up. */
check(worst.jump <= 0.03, 'no car jumps', 'worst step ' + (worst.jump * 1320).toFixed(1) + ' m in ' + DT + ' s' + (worst.jumpAt ? ' at ' + worst.jumpAt : ''));
check(worst.home < 1e-6, 'every car is home when the rail begins and when it ends', worst.home ? (worst.home * 1320).toFixed(1) + ' m off at ' + worst.homeAt : '');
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
