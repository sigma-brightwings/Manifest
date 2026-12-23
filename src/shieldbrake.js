/* shieldbrake.js — the shield as a brake out of slipspace, and what braking
 * hard costs it (2026-12-21).
 *
 * Astra: "for the braking can we have the shields turned up higher for
 * faster braking, but at the cost of brightening or lengthening the amount
 * of time the shields respond to being impinged upon by solar wind?" Asked
 * whether that should be for the look alone or matter in play: "Matter in
 * play". Asked what the cost should be: "Paid in shield".
 *
 * So the shield pips she holds as she comes out of the corridor set how
 * hard the field brakes her (slipspace.js: arrivalBrake takes a drag
 * factor). Balanced or lower is free. Harder than balanced is paid for out
 * of the shield's charge, and leaves the shield ringing: it does not
 * recharge, it glows brighter in the solar wind, and it gives no cover for
 * silent running until the ring has run down. The ring runs down in game
 * time, and slower the harder the wind blows on it, which is her
 * "lengthening": close to a star a rung shield stays rung longer.
 *
 * WHAT THIS FILE OWNS. The table (pips to drag, price and ring), the quote
 * and the spending of it, the ring's run-down, and the wind strength the
 * ring and the shell both read (moved here from main.js, unchanged, so the
 * rules and the drawing cannot disagree about what "wind" is). It draws
 * nothing and knows nothing of the game's state beyond the ship it is
 * handed: main.js holds the drives while she sheds the corridor, combat.js
 * holds the recharge and the cover, save.js keeps the ring.
 *
 * THE NUMBERS ARE A FIRST TABLE (doctrine 6: measure before choosing).
 * The stop times are measured (tools/measure-brake.js: drag x0.4 stops at
 * 16.3 s, x0.65 at 13.5, x1 at 11.3, x1.5 at 9.5, x2.2 at 8.0). What was
 * also measured (tools/measure-arrival.js, 88 systems) is that braking
 * hard does NOT bring her out usefully nearer the world: the median
 * standoff is 1.7 s of cruise. I had proposed that and the measurement
 * overturned it; the gain is being free of the corridor sooner. The prices
 * and ring times are NOT measured: they are a first guess to be flown, and
 * the spec lists the play checks (ten arrivals at 0, 2 and 4 pips; a
 * torn-out fight at 0 and 4; the ring against the real run-in time).
 *
 * Only the player's ship. Other ships arrive on the plain curve.
 */
(function (global) {
  'use strict';
  var V = global.V;
  var Gen = global.Gen;

  /* By shield pips held, 0 to 4. COST is a share of the shield's capacity;
   * RING is seconds of ring at the full price. */
  var FACTOR = [0.4, 0.65, 1, 1.5, 2.2];
  var COST = [0, 0, 0, 0.25, 0.5];
  var RING = [0, 0, 0, 12, 24];
  /* The ring at which the shell's extra glow is full: the longest ring one
   * arrival can leave. */
  var RING_FULL = 24;
  /* Wind strength at 1 AU from a star of one solar luminosity (it was
   * main.js's, 2026-12-17, with the idle shield). */
  var WIND_K_AU = 0.6;

  function shieldCap() {
    var C = global.Combat;
    return (C && C.MODULES && C.MODULES.shield && C.MODULES.shield.cap) || 40;
  }
  function heldPips(ship) {
    var S = global.ShipSystems;
    var n = S && S.pips ? S.pips(ship).shd : 2;
    return Math.max(0, Math.min(FACTOR.length - 1, n | 0));
  }

  /* What an arrival now would be: reads, changes nothing. A hull with no
   * generator always brakes balanced, whatever pips it holds (the drive's
   * own exit field does the work, and there is nothing to turn up). A
   * shield that cannot cover the price pays what it has and brakes only as
   * much harder as it paid for. */
  function quote(ship) {
    var pips = heldPips(ship);
    var has = !!(ship && ship.shield);
    var q = { pips: pips, hasShield: has, factor: 1, cost: 0, paid: 0, ring: 0, stopS: 0 };
    if (has) {
      var hp = ship.shieldHp > 0 ? ship.shieldHp : 0;
      q.cost = COST[pips] * shieldCap();
      q.paid = Math.min(q.cost, hp);
      var share = q.cost > 0 ? q.paid / q.cost : 1;
      q.factor = pips > 2 ? 1 + (FACTOR[pips] - 1) * share : FACTOR[pips];
      q.ring = RING[pips] * share;
    }
    var Slip = global.Slipspace;
    q.stopS = Slip && Slip.arrivalStop ? Slip.arrivalStop(q.factor) : 0;
    return q;
  }

  /* The arrival itself: the quote, spent. Arriving while already ringing
   * leaves the longer ring, not the sum, so jump after jump cannot stack
   * an endless one. */
  function apply(ship) {
    var q = quote(ship);
    if (!ship) return q;
    if (q.paid > 0) ship.shieldHp = Math.max(0, (ship.shieldHp || 0) - q.paid);
    if (q.ring > 0) ship.shieldRing = Math.max(ship.shieldRing || 0, q.ring);
    return q;
  }

  /* `k` is the wind on her, 0 to 1. In still space a second of game time
   * is a second off the ring; in a full wind it is half a second. */
  function stepRing(ship, k, dt) {
    if (!ship) return 0;
    var kk = k > 0 ? Math.min(1, k) : 0;
    var step = dt > 0 ? dt / (1 + kk) : 0;
    ship.shieldRing = Math.max(0, (ship.shieldRing || 0) - step);
    return ship.shieldRing;
  }
  function ringing(ship) { return !!ship && (ship.shieldRing || 0) > 0; }
  function ringGlow(ship) { return Math.min(1, ((ship && ship.shieldRing) || 0) / RING_FULL); }

  /* The solar wind at a place: the strongest of the system's stars there,
   * as { k: 0..1, dir: unit vector toward that star }, or null where there
   * is none worth drawing. k = 0.6 root L over d squared in AU, capped at
   * 1. This is main.js's stellarWind as it stood, with the system and the
   * time passed in. */
  function windAt(pos, sys, t) {
    var Sim = global.Sim;
    var stars = sys && (sys.stars || (sys.root ? [sys.root] : null));
    if (!stars || !pos || !Sim) return null;
    var AU = Gen.AU;
    var best = null;
    for (var i = 0; i < stars.length; i++) {
      var st = stars[i];
      if (!st || st.kind !== 'star') continue;
      var sp = Sim.bodyState(st, sys, t).pos;
      var d = V.dist(pos, sp) / AU;
      if (!(d > 0)) continue;
      var k = WIND_K_AU * Math.sqrt(st.luminosity || 1) / (d * d);
      if (!best || k > best.k) best = { k: Math.min(1, k), dir: V.scale(V.sub(sp, pos), 1 / (d * AU)) };
    }
    return best && best.k > 0.004 ? best : null;
  }

  /* The jump page's words for it (doctrine 5: she is told the price before
   * she pays it). */
  function line(ship) {
    var q = quote(ship);
    var stop = Math.round(q.stopS) + ' s';
    if (!q.hasShield) return stop + ' (no shield to drive it)';
    if (!(q.paid > 0)) return stop + ', no cost';
    return stop + ', costs ' + Math.round(q.paid) + ' shield, rings ' + Math.round(q.ring) + ' s';
  }

  var ShieldBrake = {
    FACTOR: FACTOR, COST: COST, RING: RING, RING_FULL: RING_FULL, WIND_K_AU: WIND_K_AU,
    quote: quote, apply: apply, stepRing: stepRing, ringing: ringing, ringGlow: ringGlow,
    windAt: windAt, line: line
  };
  global.ShieldBrake = ShieldBrake;
  if (typeof module !== 'undefined' && module.exports) module.exports = ShieldBrake;
})(typeof window !== 'undefined' ? window : globalThis);
