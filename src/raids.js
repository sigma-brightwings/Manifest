/* raids.js - the robberies the economy already books, given a where and a
 * when (2026-12-22).
 *
 * Astra, on a call: "I have not once yet seen one ship fire upon another."
 *
 * WHY SHE HAD NOT. aggression.js has run NPC-on-NPC violence since
 * October, and every piece of it works in its tests. But it only ever
 * starts inside the woken bubble round you (Sim.WAKE_RANGE, 3,000 km): a
 * pirate has to be awake, so within 3,000 km of you, and then find prey
 * within 2,500 km of HER that no cutter is within 30,000 km of
 * (Sim.POLICE_DETERRENT). Pirates loiter on wide orbits above the busiest
 * ports, which is exactly where the cutters fly. Measured with
 * tools/measure-npc-fights.cjs before a line of this was written: 72
 * three-hour runs, parked off a port or riding a lane in 36 systems over
 * six seeds. A pirate was awake near the player in none of them, and the
 * only NPC-on-NPC shots in any run (2 of 72) were cutters arresting
 * somebody.
 *
 * THE ROBBERIES WERE ALREADY HAPPENING, OFF STAGE. generate.js attachRaids
 * marks every delivery in a system with pirates in it with raid odds, and
 * Economy.raidedArrival says - closed form, from a hash - which arrivals
 * come in RAID_TAKE light. The port's shelf has shown it since October,
 * and the dock gossips about it (Aggression.raidNews). What no robbery had
 * was a place and a time.
 *
 * SO THIS GIVES IT ONE, and changes nothing about which ships are robbed:
 *
 *   WHEN   a seeded point between RAID_U_LO and RAID_U_HI of the crossing
 *          that arrival ends - mid-lane, out of both ports' patrols.
 *   WHERE  where her own timetable has her at that moment.
 *   HEARD  on the open band (band.js) for RAID_S, as a ship under attack:
 *          "Open band: the Slipstream Wain calling for help". Everybody in
 *          the system hears an emergency band; that is what one is for.
 *   SEEN   if you are within Sim.WAKE_RANGE of her while it is on, the
 *          robbery is staged for real: one of the system's own pirates is
 *          woken alongside her and aggression.js takes it from there - the
 *          demand, her answer (shipai.js), the guns, the stripping, and any
 *          cutter close enough to see it running him down. Answer the call
 *          and you can be in it.
 *
 * Pure function of the timetable and the clock, like the rest of traffic:
 * nothing here is saved, and skipping six hours of game time skips the
 * robberies in them. What it costs per frame is one cached scan of the
 * raided legs every SCAN_S of sim time - a few dozen hash lookups - and
 * nothing at all in a system without pirates.
 *
 * WHAT IT CHANGES, measured the same way: in those 72 runs, three
 * robberies were heard on the band and none happened close enough to
 * stage. They run about one a game day in a typical pirate system
 * (median 1, 90th centile 4, 97 pirate systems of 117 sampled), and 41%
 * of them pass within 3,000 km of some port while they are on. So this
 * makes them findable and heard, not frequent: a pilot who answers a call
 * on her own lane, or is working the port she is coming in to, sees it.
 *
 * KNOWN GAP: the closed form decides she arrives light whatever happens in
 * the fight. Drive the pirate off and her port is still short of what the
 * economy booked as taken. Making the rescue count needs a saved record of
 * the save, the way ShipTrade.shortDelivery saves a purchase; not done
 * here.
 */
(function (global) {
  'use strict';

  var RAID_S = 20 * 60;        // s she is on the band: the hold-up, the stripping, the run
  var RAID_U_LO = 0.3;         // of the crossing: well clear of the port she left...
  var RAID_U_HI = 0.7;         // ...and of the one she is bound for
  var SCAN_S = 30;             // s of sim time between looks at the timetable
  var STAGE_BEHIND_KM = 40;    // where the pirate is when you get there: closing on her

  function V() { return global.V; }
  function S() { return global.Sim; }
  function A() { return global.Aggression; }
  function hash01(s) {
    if (A() && A().hash01) return A().hash01(s);
    var h = 2166136261 >>> 0;
    for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
    return (h >>> 0) / 4294967296;
  }

  /* Every raided leg in the system, once: the delivery that carries the
   * odds and the route that flies it. Cached on the system, which is
   * regenerated on every jump and load. */
  function legsOf(sys) {
    /* Ports added after generation (a dig, a resort) bring routes that
     * generate.js raidRoute marks then, so the cache follows the count. */
    var nTr = (sys.traffic || []).length;
    if (sys._raidLegs && sys._raidLegsN === nTr) return sys._raidLegs;
    var out = [], byRoute = {};
    (sys.traffic || []).forEach(function (r) { byRoute[r.id] = r; });
    (sys.ports || []).forEach(function (p) {
      var inbound = p.market && p.market.inbound;
      if (!inbound) return;
      inbound.forEach(function (d) {
        if (!(d.raidP > 0) || !d.route || !byRoute[d.route]) return;
        out.push({ d: d, route: byRoute[d.route], port: p });
      });
    });
    sys._raidLegs = out;
    sys._raidLegsN = nTr;
    return out;
  }

  /* The pirate who does it: one who lurks over either end of her run if
   * there is one, else any pirate in the system, picked by the same hash
   * every time. */
  function pirateFor(sys, leg, key) {
    var all = (sys.patrols || []).filter(function (p) { return p.kind === 'pirate' && !p.dead; });
    if (!all.length) return null;
    var r = leg.route;
    var near = all.filter(function (p) { return p.lurkAt === r.from || p.lurkAt === r.to; });
    var pool = near.length ? near : all;
    return pool[Math.floor(hash01('raider|' + key) * pool.length) % pool.length];
  }

  /* When the robbery of arrival n on this leg starts. */
  function startOf(leg, n) {
    var d = leg.d, r = leg.route;
    var arrive = d.t0 + d.cruise + n * d.period;
    var depart = arrive - r.cruise;
    var u = RAID_U_LO + (RAID_U_HI - RAID_U_LO) * hash01('raidat|' + d.raidKey + '|' + n);
    return depart + u * r.cruise;
  }

  /* Every robbery on, now: started, and not yet RAID_S old. Each leg is
   * looked at for the arrival in flight and the one after (a robbery is
   * before the arrival it spoils, so it can belong to the next one). */
  function incidents(sys, t) {
    var Eco = global.Economy, out = [];
    if (!sys || !Eco || !Eco.raidedArrival) return out;
    var legs = legsOf(sys);
    for (var i = 0; i < legs.length; i++) {
      var leg = legs[i], d = leg.d;
      if (!(d.period > 0)) continue;
      var n0 = Math.floor((t - (d.t0 + d.cruise)) / d.period);
      for (var n = n0; n <= n0 + 1; n++) {
        if (n < 0 || !Eco.raidedArrival(d, n)) continue;
        var at = startOf(leg, n);
        if (t < at || t >= at + RAID_S) continue;
        out.push({ key: d.raidKey + '|' + n, leg: leg, n: n, at: at, until: at + RAID_S,
                   route: leg.route, port: leg.port });
      }
    }
    return out;
  }

  /* The ship on the band before anybody has lifted her off her rail:
   * named the way Combat.liftTrader names her, so that if she IS lifted
   * the band carries on with the same entry rather than opening a second
   * one (Band.open folds by kind and ship). */
  function railShip(route, state) {
    return { id: route.id + '-live', name: route.name, faction: route.faction ||
             (state && state.from && state.from.faction) || null,
             live: { pos: state.pos } };
  }

  var _now = { at: -Infinity, sysId: null, list: [] };
  function current(sys, t) {
    var bucket = Math.floor(t / SCAN_S);
    var sid = sys.starId || sys.seed || sys.name;
    if (_now.at !== bucket || _now.sysId !== sid || _now.sys !== sys) {
      _now = { at: bucket, sysId: sid, sys: sys, list: incidents(sys, t) };
    }
    return _now.list;
  }

  /* Is she being robbed right now, for the channel (Sim.chatterFor)? The
   * pirate's name if so. A staged robbery is not asked about here: her
   * route is suppressed and her line comes off the live ship. */
  function onRoute(sys, t, routeId) {
    if (!sys || !routeId || !sys.raidOdds) return null;
    var list = current(sys, t);
    for (var i = 0; i < list.length; i++) {
      var inc = list[i];
      if (inc.route.id !== routeId || t < inc.at || t >= inc.until) continue;
      var p = pirateFor(sys, inc.leg, inc.key);
      return { pirate: p ? p.name : null, until: inc.until };
    }
    return null;
  }

  /* Once a frame, from Aggression.update. */
  function update(sys, G, t, hooks) {
    if (!sys || !G || !S() || !A()) return;
    if (!sys.raidOdds && !legsOf(sys).length) return;
    var heard = sys._raidsHeard || (sys._raidsHeard = {});
    var list = current(sys, t);
    var Sm = S(), ship = G.ship;
    var canSee = ship && ship.pos && !ship.docked && !ship.landed;
    for (var i = 0; i < list.length; i++) {
      var inc = list[i];
      if (t >= inc.until) continue;
      var h = heard[inc.key];
      var state = Sm.trafficState(inc.route, sys, t);
      if (!state || !state.pos || inc.route.dead) continue;
      var pirate = pirateFor(sys, inc.leg, inc.key);
      if (!pirate) continue;
      if (!h) {
        h = heard[inc.key] = { at: t, until: inc.until, route: inc.route, staged: false, pirate: pirate };
        /* On the band from the moment it starts. */
        A().band(G, sys, t, hooks, 'robbery', railShip(inc.route, state), pirate);
      }
      if (h.staged || !canSee) continue;
      /* Close enough to see it: stage it. Only out on the lane, only a
       * ship nobody has already lifted, and only a pirate who is not busy
       * somewhere else near you. */
      if (state.phase !== 'cruise' || state.towed || state.adrift) continue;
      if (V().dist(state.pos, ship.pos) > Sm.WAKE_RANGE) continue;
      if (pirate.live || inc.route.suppressed) continue;
      if (stage(sys, G, pirate, state, inc, t, hooks)) h.staged = true;
    }
    /* Over, unseen: the band says what the economy already says. */
    for (var k in heard) {
      var e = heard[k];
      if (e.closed || t < e.until) continue;
      e.closed = true;
      if (!e.staged && global.Band) global.Band.close(G, t, 'robbery', { id: e.route.id + '-live', name: e.route.name }, 'robbed');
    }
  }

  function stage(sys, G, pirate, state, inc, t, hooks) {
    var Vv = V(), Sm = S();
    var back = Vv.len(state.vel) > 1e-6 ? Vv.norm(state.vel) : { x: 1, y: 0, z: 0 };
    var side = Vv.norm(Vv.cross(back, state.up || { x: 0, y: 0, z: 1 }));
    if (!(Vv.len(side) > 0.5)) side = { x: 0, y: 1, z: 0 };
    var at = Vv.add(state.pos, Vv.add(Vv.scale(back, -STAGE_BEHIND_KM), Vv.scale(side, STAGE_BEHIND_KM * 0.4)));
    var rail = { pos: at, vel: Vv.clone(state.vel), fwd: back, up: state.up || { x: 0, y: 0, z: 1 },
                 right: side, from: null, to: null, route: null };
    Sm.wakeNpc(pirate, rail, sys);
    pirate.loot = null;
    pirate.scoop = null;
    var v = A().startRobbery(sys, G, pirate, state, t, hooks);
    if (!v) { Sm.sleepNpc(pirate); return false; }
    /* The economy has already taken her cargo off the shelf at her port
     * (Economy.raidedArrival). Stripping her for real must not take it a
     * second time: aggression.js strip reads this. */
    v.scheduledRaid = inc.key;
    pirate.staged = inc.key;
    return true;
  }

  var Raids = {
    RAID_S: RAID_S, RAID_U_LO: RAID_U_LO, RAID_U_HI: RAID_U_HI, SCAN_S: SCAN_S,
    legsOf: legsOf, incidents: incidents, startOf: startOf, pirateFor: pirateFor,
    update: update, stage: stage, onRoute: onRoute
  };
  global.Raids = Raids;
  if (typeof module !== 'undefined' && module.exports) module.exports = Raids;
})(typeof window !== 'undefined' ? window : globalThis);
