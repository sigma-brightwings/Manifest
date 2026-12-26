/* stationburn.js - how hard a pilot may burn inside a station (2026-12-25).
 *
 * The approach and the way out can be flown by hand now (handFlownIn,
 * main.js), and nothing said how. Every drive here is a fusion torch: opened
 * up in a sealed bay it fills the room with plasma, neutrons and gamma. So a
 * station limits how hard you may burn inside it. Go over and it tells you;
 * keep going and it fines you.
 *
 * THE RULE IS ON ACCELERATION, NOT ON THROTTLE. The old fine burn (8%) is
 * 6.6 m/s2 in a near-empty fighter and 0.15 in a laden Carrier, so a
 * throttle limit would mean something different in every hull.
 *
 * WHERE THE NUMBERS CAME FROM, measured 2026-12-25 on the 23 hulls and the
 * approaches to 26 station models (doctrine 6):
 *   - there is next to nothing to hold against in there. A station is in free
 *     fall: keeping still at the far edge of one took 0.06 m/s2 at worst over
 *     157 of them. Ground ports are another matter (up to 9.8), and are not
 *     covered: a ship there is on a pad or on the car.
 *   - the approach from the hold to the deck is 1.7 km (3.4 at most), and the
 *     limit hardly changes how long it takes: at 20 m/s, 92 s with 5 m/s2 to
 *     hand, 88 with 10, 95 with 3. What it changes is stopping. From 20 m/s,
 *     the fastest clean seat (LAND_SAFE_SPEED), 5 stops her in 40 m, 3 in 67
 *     and 2 in 100.
 *   - full burn is over 5 in every hull but the Carrier. 8% is over it in four
 *     of 23, all of them near empty.
 *
 * WHAT COUNTS. The burn the pilot asks for: hand keys, and anything that
 * holds a key's worth of thrust for them. Never the rail, a lift, an
 * autopilot, the flight assist, or a shove from something else, none of which
 * is the pilot's burn; main.js hands step() the pilot's own thrust and nothing
 * more. BRAKING NEVER COUNTS, however hard: a wall is worse than a burn. Nor
 * does anything done with the air failing or under fire.
 *
 * A TAP IS NOT AN OFFENCE. Time over the limit goes into a bucket that drains
 * at a quarter of the rate it fills: half a second in it and the station
 * speaks, three more and it fines. The drain is slow so that a burn chopped
 * into taps is still the burn it adds up to. In REAL seconds, because it is
 * the pilot's reaction being timed and warp would shorten it.
 *
 * THE FINE NEVER SHUTS A DOOR. A bounty over WANTED_HUNT closes the berths
 * and stops a launch, which would trap a ship already inside. So what cannot
 * be paid on the spot is worked off instead (G.workoff, combat.js), as a fine
 * settled that way always has been.
 *
 * EVERYTHING TO TUNE IS IN `RULE`. */
(function (global) {
  'use strict';

  var RULE = {
    limit: 0.005,          // km/s2: 5 m/s2
    tap: 0.5,              // s over it before the station speaks
    ease: 3,               // s more to ease off before the fine
    drain: 0.25,           // how fast the bucket empties, against how fast it fills
    fine: 250,             // cr, the first
    growth: 2,             // each repeat costs this many times the last (1: a flat fine)
    fineMax: 2000,         // cr, where it stops growing
    standing: -1,          // from the second on, as for taking an occupied berth
    forget: 30 * 86400,    // s of game time clean, and the next is a first again
    brakeCos: -0.5,        // burning this squarely against her own motion is braking
    brakeSpeed: 0.001      // km/s: slower than this there is nothing to brake
  };

  function Sm() { return global.Sim; }
  function ms2(a) { return (a * 1000).toFixed(1); }
  function limitWords() { return String(+(RULE.limit * 1000).toFixed(1)) + ' m/s\u00b2'; }

  /* The station whose rule applies to her now, or null: she is loose, not on
   * its rail, in a room or a doorway of one in orbit. (Sim.insideStation leaves
   * out ground ports, and a hold in front of the doors.) */
  function portOver(ship, sys, t) {
    if (!ship || !sys || ship.docked || ship.landed || ship.crashed) return null;
    if (ship.arrival && Sm() && Sm().arrivalActive && Sm().arrivalActive(ship)) return null;
    return Sm() && Sm().insideStation ? Sm().insideStation(ship.pos, sys, t) : null;
  }

  /* How hard she may burn here, km/s2: Infinity where nobody minds. For
   * anything that flies to a number, like a set speed. */
  function limitFor(ship, sys, t) { return portOver(ship, sys, t) ? RULE.limit : Infinity; }

  function braking(ship, burn, port, sys, t) {
    var V = global.V, rel = V.sub(ship.vel, Sm().bodyState(port, sys, t).vel), v = V.len(rel);
    return v > RULE.brakeSpeed && V.dot(rel, burn) <= RULE.brakeCos * v * V.len(burn);
  }

  function lawOf(port, sys) {
    return port.faction || (sys && sys.factions && sys.factions[0] && sys.factions[0].id) || 'civil';
  }

  /* What the next one costs there. */
  function nextFine(G, fac) {
    var was = (G.hotBurns || {})[fac];
    var n = was && G.t - was.t < RULE.forget ? was.n : 0;
    return { n: n, cost: Math.min(RULE.fineMax, Math.round(RULE.fine * Math.pow(RULE.growth, n))) };
  }

  /* Book one. Money on the spot, the rest worked off. */
  function book(G, port) {
    var fac = lawOf(port, G.sys), due = nextFine(G, fac), had = Math.max(0, Math.floor(G.ship.credits || 0));
    var paid = Math.min(had, due.cost), left = due.cost - paid;
    G.ship.credits -= paid;
    if (left > 0) {
      G.workoff = G.workoff || {};
      G.workoff[fac] = (G.workoff[fac] || 0) + left;
    }
    G.hotBurns = G.hotBurns || {};
    G.hotBurns[fac] = { n: due.n + 1, t: G.t };
    var hit = due.n > 0 ? RULE.standing : 0;
    if (hit && global.Missions) global.Missions.bumpStanding(G, fac, hit);
    if (global.Journal) global.Journal.add(G, 'law', 'Fined ' + due.cost + ' cr at ' + port.name + ' for a hard burn inside the station');
    return { fine: due.cost, paid: paid, left: left, standing: hit, faction: fac, next: nextFine(G, fac).cost };
  }

  /* One frame. `burn` is the pilot's own thrust (km/s2, a vector), `dt` real
   * seconds, `opts.excused` true while she is under fire. Leaves what the HUD
   * draws in G.stationBurn, which is never saved. Returns 'warned', the fine,
   * or null. */
  function step(G, burn, dt, hooks, opts) {
    var ship = G.ship, port = portOver(ship, G.sys, G.t), b = G.stationBurn;
    if (!port) {
      /* Out through the doors and straight back in is the same burn; a berth
       * is the end of it. */
      if (b && (ship.docked || ship.landed || !(b.held > 0))) G.stationBurn = null;
      else if (b) { b.held = Math.max(0, b.held - dt * RULE.drain); b.over = b.inside = false; }
      return null;
    }
    if (!b || b.port !== port.id) b = G.stationBurn = { port: port.id, held: 0, told: false };
    var a = burn ? global.V.len(burn) : 0, Sy = global.ShipSystems;
    b.inside = true;
    b.accel = a;
    /* A hair's grace, so that flying exactly AT the limit is under it. */
    b.over = a > RULE.limit * 1.001;
    b.braking = b.over && braking(ship, burn, port, G.sys, G.t);
    b.excused = !!((opts && opts.excused) || (Sy && Sy.emergency && Sy.emergency(ship)));
    b.counts = b.over && !b.braking && !b.excused;
    b.held = b.counts ? b.held + dt : Math.max(0, b.held - dt * RULE.drain);
    b.left = Math.max(0, RULE.tap + RULE.ease - b.held);
    if (b.held < RULE.tap / 2) b.told = false;
    if (!b.counts) return null;

    if (!b.told && b.held >= RULE.tap) {
      b.told = true;
      if (hooks && hooks.say) {
        hooks.say(port.name + ': "Ease off! You are burning at ' + ms2(a) + ' m/s\u00b2 and the limit in here is ' + limitWords() +
                  (port.player ? '. Those are your own people."' : '. People live in here."'), 5);
      }
      if (hooks && hooks.sound) hooks.sound('warn');
      return 'warned';
    }
    if (b.held < RULE.tap + RULE.ease) return null;
    /* Still at it. Three more seconds of this is the next one. */
    b.held = RULE.tap;
    /* Nobody fines herself. */
    if (port.player) { b.told = false; return null; }
    var r = book(G, port);
    if (hooks && hooks.say) {
      hooks.say(port.name + ': "Dangerous burning inside the station. ' + r.fine + ' cr' +
                (r.left ? ', and you will work off the ' + r.left + ' you do not have' : '') + '. The next is ' + r.next + '."' +
                (r.standing ? '  (standing ' + r.standing + ')' : ''), 8);
    }
    if (hooks && hooks.sound) hooks.sound('warn');
    return r;
  }

  /* What the HUD says, or null. `level` 0 under it, 1 close or not counted,
   * 2 over it with the clock running. */
  function readout(G) {
    var b = G.stationBurn;
    if (!b || !b.inside) return null;
    var frac = b.accel / RULE.limit, text = 'BURN ' + ms2(b.accel) + ' / ' + limitWords();
    if (b.counts && b.held >= RULE.tap) return { level: 2, frac: frac, text: '\u25bc EASE OFF   ' + text + '   ' + b.left.toFixed(1) + ' s' };
    if (b.over) return { level: 1, frac: frac, text: text + (b.braking ? '   BRAKING' : '') };
    return { level: frac > 0.8 ? 1 : 0, frac: frac, text: text };
  }

  var StationBurn = { RULE: RULE, portOver: portOver, limitFor: limitFor, nextFine: nextFine, step: step, readout: readout };
  global.StationBurn = StationBurn;
  if (typeof module !== 'undefined' && module.exports) module.exports = StationBurn;
})(typeof window !== 'undefined' ? window : globalThis);
