/* airlock.js — your ship's way out, and the seal on it (2026-10-26).
 *
 * Astra: "create a set of stairs/ramp which can be opened from both inside
 * and outside the ship and which allows travel from inside to outside of
 * the ship", "ensure that all models have a pathway to the exterior which
 * will seal against vacuum", and "climb into them from the ramp, up and
 * into a room which seals the ramp and then perpendicular to the ramp is
 * another airlock door which opens into the main interior of the ship."
 * Asked: the two doors are NEVER open together — every trip in or out is a
 * cycle, whatever is outside — and you put a suit on in the airlock
 * wherever the air outside is not air, so you can walk out anywhere you can
 * set down.
 *
 * The room and the ramp are shipdeck.js's (plan.ramp). This is only the
 * state, on the ship so it is saved with her:
 *
 *   side    'in'  — the airlock is at the ship's pressure: the inner door
 *                   works, the ramp is up and sealed.
 *           'out' — it is at the outside's: the inner door is held shut,
 *                   the ramp (or, docked, the berth hatch) is yours.
 *   cycle   null, or { to: 'in'|'out', t, then } while it pumps; nothing
 *           else moves while it does.
 *   ramp    0 raised and sealed .. 1 down on the ground.
 *   want    where the ramp is going.
 *   hatch   docked only: the berth hatch is open (0/1).
 *
 * Pure: no rendering, no Game. main.js calls step() every frame and
 * request() when you press something; the tests call both directly. */
(function (global) {
  'use strict';

  var CYCLE_S = 5.0;          // s to pump down or up, suit on or off with it
  var RAMP_S = 4.0;           // s for the ramp to go all the way (before 2026-12-12; see travelS)
  var INNER_SHUT = 0.02;      // the inner door counts as shut below this
  /* A HEAVY MECHANISM, EASED (2026-12-12). Astra, boarding her Tallyman in
   * the browser build: "there's a bit of choppiness on the lift from the
   * Tallyman down to the bay", "perhaps it should move more slowly", and
   * "make sure that works for all ships". Every ramp, stair and lift went
   * all the way in RAMP_S flat, linear, whatever it carried: a Crawler's
   * 46 m platform at 11.5 m/s from a standing start to a dead stop, a
   * Talon's 3 m ramp at under 1 m/s. Now each run is smoothstepped over a
   * time that grows with the square root of the drop it covers, so a big
   * hull's lift is slower than before but not three times as slow as a
   * small one's ramp. Measured drops: 2.8 m (cutter) .. 47.5 m (capital),
   * giving 5.5 s .. 13.3 s (a Crawler 13.2 s, a Tallyman's stair 6.5 s;
   * longer since, below).
   * RIDE_DT: a long frame (a GC pause, a tab coming back) moves it no more
   * than a tenth of a second, so it never jumps under you.
   *
   * SLOWER AGAIN, AND NO JOLT AT THE ENDS (2026-12-18). The same bug, still
   * open: most of what she saw was render.js drawing the ramp at the
   * nearest twentieth of its travel (liveRamp), but she asked for slower
   * and smoothstep starts with a jolt - its speed is zero at the ends but
   * its acceleration is not, a platform yanked into motion. Smootherstep
   * (6u^5 - 15u^4 + 10u^3) starts and stops with no acceleration at all,
   * and peaks at 1.875x its mean speed where smoothstep peaked at 1.5x; so
   * every run takes 1.25x as long, which leaves its top speed exactly
   * where it was and every other moment of it slower. A Crawler's lift
   * 16.5 s, a Tallyman's stair 8.1 s, a Talon's ramp 7.1 s. */
  var TRAVEL_BASE = 3.75, TRAVEL_PER_ROOT_M = 1.875, RIDE_DT = 0.1;
  function travelS(plan) {
    var rp = plan && plan.ramp;
    var drop = rp && rp.drop > 0 ? rp.drop : 3;
    return TRAVEL_BASE + TRAVEL_PER_ROOT_M * Math.sqrt(drop);
  }
  function smooth(u) { u = Math.max(0, Math.min(1, u)); return u * u * u * (u * (6 * u - 15) + 10); }
  /* One frame of the ramp toward `want`. A run is { from, to, t, dur, at }
   * on the airlock (additive, saved with her; an old save has none and
   * starts one from wherever her ramp is). A new run starts whenever the
   * target changes or something else has set the ramp outright (`at` is
   * the last value this wrote) - a reversal part-way starts from where the
   * platform is, so the position never steps back within a run. */
  function moveRamp(a, plan, dt) {
    var r = a.run;
    if (r && (typeof r !== 'object' || !(r.dur > 0) || r.to !== a.want || r.at !== a.ramp)) r = a.run = null;
    if (!r) {
      if (a.ramp === a.want) return;
      var span = Math.abs(a.want - a.ramp);
      r = a.run = { from: a.ramp, to: a.want, t: 0, dur: Math.max(0.5, travelS(plan) * span), at: a.ramp };
    }
    r.t += Math.min(RIDE_DT, Math.max(0, dt));
    a.ramp = r.t >= r.dur ? r.to : r.from + (r.to - r.from) * smooth(r.t / r.dur);
    r.at = a.ramp;
    if (r.t >= r.dur) a.run = null;
  }

  function state(ship) {
    if (!ship) return null;
    var a = ship.airlock;
    if (!a || typeof a !== 'object') a = ship.airlock = {};
    if (a.side !== 'in' && a.side !== 'out') a.side = 'in';
    if (typeof a.ramp !== 'number' || !(a.ramp >= 0)) a.ramp = 0;
    if (a.ramp > 1) a.ramp = 1;
    if (typeof a.want !== 'number') a.want = a.ramp > 0.5 ? 1 : 0;
    if (typeof a.hatch !== 'number') a.hatch = 0;
    if (a.cycle && (a.cycle.to !== 'in' && a.cycle.to !== 'out')) a.cycle = null;
    if (a.side === 'in') { a.want = 0; }
    return a;
  }

  /* The outer side is shut: the ramp up and the berth hatch closed. */
  function outerShut(a) { return a.ramp <= 0 && !(a.hatch > 0); }

  /* Whether the ship is fit to fly: nothing hanging open under her. */
  function sealed(ship) {
    var a = state(ship);
    return !!a && outerShut(a) && a.want === 0;
  }

  /* Breathe it without a suit? Off the world's own spectrograph line
   * (generate.js `composition`), which says "breathable" for exactly the
   * worlds you can. */
  function breathable(body) {
    return !!(body && body.composition && /breathable/.test(body.composition) &&
              !/not breathable|unbreathable/.test(body.composition));
  }

  /* The inner door, as the door code sees it. */
  function innerDoor(plan) {
    if (!plan || !plan.doors) return null;
    for (var i = 0; i < plan.doors.length; i++) if (plan.doors[i].id === 'lock') return plan.doors[i];
    return null;
  }

  /* One frame. `ctx`: { landed, docked }. Holds the inner door shut unless
   * the room is at the ship's pressure, runs a cycle once both ends are
   * shut, moves the ramp. Returns any event worth saying out loud. */
  function step(ship, plan, dt, ctx) {
    var a = state(ship);
    if (!a) return null;
    ctx = ctx || {};
    dt = Math.max(0, dt || 0);
    var door = innerDoor(plan);
    var ev = null;
    /* BERTHED IN A HANGAR (2026-10-31). Astra, asked whether the cycle
     * rule holds in a pressurised station: "Open while docked". So while
     * she sits in her hangar (`ctx.berth`) the ramp comes down and stays
     * down, and the inner door works like any other - one walk from her
     * seat to the station deck. The rule comes back the moment she leaves:
     * the ramp comes up and the room is the ship's again. */
    /* A LIFT WAITS AT THE TOP (2026-12-11). Astra, berthed in the Crawler
     * at Aubade Depot: "the ramp ends many, many metres below the ramp
     * opening", and there was no getting down. A ramp or a stair sent all
     * the way down is the way into the hangar, but a lift's platform
     * sent down is 46 m under the airlock, its well a hole nobody may step
     * into (main.js armRampWell), and nothing aboard called it back. So a
     * lift-mode ramp starts berth mode raised, platform level with the
     * landing: you step onto it and send it down (main.js lockUse), and in
     * the hangar standing on it calls it up again (main.js hangarWalk).
     * Every other ramp still comes down on its own, as before. */
    if (ctx.berth) {
      if (!a.berth) {
        var isLift = !!(plan && plan.ramp && plan.ramp.mode === 'lift');
        a.berth = true; a.cycle = null; a.side = 'out'; a.want = isLift ? 0 : 1; a.hatch = 0; ev = 'berth';
      }
      if (door) door.locked = false;
      moveRamp(a, plan, dt);
      return ev;
    }
    if (a.berth) { a.berth = false; a.side = 'in'; a.want = 0; a.hatch = 0; a.cycle = null; }
    /* Nobody opens the inner door while the room is not the ship's. */
    if (door) door.locked = !(a.side === 'in' && !a.cycle);
    var innerShut = !door || door.open <= INNER_SHUT;

    if (a.cycle) {
      /* Going in: the ramp comes up and the hatch shuts first. */
      if (a.cycle.to === 'in') { a.want = 0; a.hatch = 0; }
      if (innerShut && outerShut(a)) {
        a.cycle.t += dt;
        if (a.cycle.t >= CYCLE_S) {
          a.side = a.cycle.to;
          var then = a.cycle.then;
          a.cycle = null;
          ev = a.side === 'in' ? 'in' : 'out';
          if (a.side === 'out') {
            if (then === 'open' && ctx.landed) { a.want = 1; ev = 'lowering'; }
            else if (then === 'open' && ctx.docked) { a.hatch = 1; ev = 'hatch'; }
            /* Out in open space (2026-10-31, the spacewalk): the ramp
             * opens onto nothing, and down it is the way out in a suit.
             * A LIFT WAITS AT THE TOP HERE TOO (2026-12-16), as it does in
             * a hangar: sent down by itself it went empty, 46 m under a
             * Crawler's airlock, and the game said "Walk down it". You
             * step onto the platform and send it down (main.js lockUse). */
            else if (then === 'open' && ctx.vacuum) {
              if (plan && plan.ramp && plan.ramp.mode === 'lift') ev = 'vacuum-lift';
              else { a.want = 1; ev = 'vacuum'; }
            }
          }
          if (door) door.locked = !(a.side === 'in');
        }
      }
    }
    /* The ramp goes only from the outside's side of the seal, and only
     * where there is ground under it. */
    if (a.side === 'in' || a.cycle && a.cycle.to === 'in') a.want = 0;
    if (!ctx.landed && !ctx.vacuum && a.want > 0) a.want = 0;
    if (!ctx.docked) a.hatch = 0;
    moveRamp(a, plan, dt);
    return ev;
  }

  /* Press something. `action`:
   *   'out'   — cycle out, then lower the ramp (landed) or open the hatch
   *             (docked);
   *   'in'    — raise the ramp, shut the hatch, cycle in;
   *   'lower' / 'raise' — the ramp alone, from the outside's side of the
   *             seal (the panel at its foot, or the airlock's own);
   * `ctx`: { landed, docked, flying, inLock (the walker is in the airlock) }.
   * Returns { ok, why, say } — `why` in words the game can print. */
  function request(ship, action, ctx) {
    var a = state(ship);
    ctx = ctx || {};
    if (!a) return { ok: false, why: 'no ship' };
    /* In her hangar the ramp stays down and both doors work: the lift
     * hulls' controls still raise and lower their platform. */
    if (a.berth) {
      if (action === 'raise') { a.want = 0; return { ok: true, say: 'Lift coming up' }; }
      if (action === 'lower') { a.want = 1; return { ok: true, say: 'Lift coming down' }; }
      return { ok: false, why: 'she is open to the hangar while she is berthed' };
    }
    if (a.cycle) return { ok: false, why: 'the airlock is cycling' };
    if (action === 'out') {
      if (a.side === 'out') {
        if ((ctx.landed || ctx.vacuum) && a.ramp < 1) { a.want = 1; return { ok: true, say: ctx.vacuum ? 'Ramp opening onto open space' : 'Ramp coming down' }; }
        if (ctx.docked && !a.hatch) { a.hatch = 1; return { ok: true, say: 'Hatch open' }; }
        return { ok: false, why: 'the way out is already open' };
      }
      /* `vacuum`: in open space, and the caller says a spacewalk is a thing
       * this ship's people can do (main.js lockCtx, 2026-10-31). Without
       * it, the old refusal stands. */
      if (!ctx.landed && !ctx.docked && !ctx.vacuum) return { ok: false, why: 'nothing out there but vacuum  —  set her down or dock first' };
      a.cycle = { to: 'out', t: 0, then: 'open' };
      return { ok: true, say: ctx.vacuum ? 'Cycling out  —  suit sealed, pumping down to vacuum'
                         : ctx.breathable === false ? 'Cycling out  —  suit on, pumping down' : 'Cycling out  —  equalising' };
    }
    if (action === 'in') {
      if (a.side === 'in') return { ok: false, why: 'the airlock is already sealed to the ship' };
      a.want = 0; a.hatch = 0;
      a.cycle = { to: 'in', t: 0, then: null };
      return { ok: true, say: a.ramp > 0 ? 'Ramp coming up  —  then cycling in' : 'Cycling in' };
    }
    if (action === 'lower') {
      if (a.side !== 'out') return { ok: false, why: 'the airlock is sealed to the ship  —  cycle out first' };
      if (!ctx.landed && !ctx.vacuum) return { ok: false, why: 'no ground under her to lower it onto' };
      a.want = 1;
      return { ok: true, say: ctx.vacuum ? 'Ramp opening onto open space' : 'Ramp coming down' };
    }
    if (action === 'raise') {
      if (a.ramp <= 0 && a.want === 0) return { ok: false, why: 'the ramp is already up' };
      a.want = 0;
      return { ok: true, say: 'Ramp coming up' };
    }
    return { ok: false, why: 'no such thing to do' };
  }

  /* What the airlock's controls offer right now, for the label over them. */
  function panelLabel(ship, ctx) {
    var a = state(ship);
    ctx = ctx || {};
    if (a.berth) return 'Berthed  -  open to the hangar';
    if (a.cycle) return a.cycle.to === 'out' ? 'Cycling out…' : 'Cycling in…';
    if (a.side === 'in') return ctx.landed ? 'Cycle out and lower the ramp' : ctx.docked ? 'Cycle out to the berth'
                             : ctx.vacuum ? 'Suit up and cycle out  —  open space' : 'Airlock  —  sealed';
    return a.ramp > 0 || a.hatch ? 'Close up and cycle in' : 'Cycle in';
  }

  /* For the airlock's lamp: green when the way out is open to you. */
  function lampGreen(ship) {
    var a = state(ship);
    return !!a && (a.berth || (a.side === 'out' && !a.cycle));
  }

  var Airlock = {
    CYCLE_S: CYCLE_S, RAMP_S: RAMP_S, travelS: travelS, RIDE_DT: RIDE_DT, ease: smooth,
    state: state, step: step, request: request, sealed: sealed,
    breathable: breathable, panelLabel: panelLabel, lampGreen: lampGreen, innerDoor: innerDoor
  };
  global.Airlock = Airlock;
  if (typeof module !== 'undefined' && module.exports) module.exports = Airlock;
})(typeof window !== 'undefined' ? window : globalThis);
