/* outside.js - somebody is out on the hull (2026-11-13).
 *
 * Astra: "wants damaged ships on multi-deck vessels to stay reachable, e.g.
 * EVA repairs by an engineer; accelerating while an untethered engineer is
 * outside strands them; EVA pack has a 12-hour oxygen candle and emergency
 * transponder naming their ship; deliberately abandoning them reflects on
 * that captain (12 hours is the grace period to return); firing on a suited
 * person with transponder on is one of the heaviest crimes."
 *
 * NOT eva.js. That is the PLAYER's suit, flown with the keys, for crossing
 * to a ship you have disabled. This is somebody else out there doing a job
 * while you sit in the seat - you do not fly them, you decide whether to
 * burn while they are out, and whether to come back.
 *
 * THE ONLY IN-FLIGHT REPAIR IN THE GAME. A yard charges 9 cr a hull point
 * and has you docked; an engineer on a line charges nothing and has you
 * drifting. That is the trade, and it is why the tether question has teeth:
 *
 *   TETHERED    slower, and a burn just drags them along on the line.
 *   UNTETHERED  faster - they can reach the whole hull instead of what the
 *               line allows - and if you light the engine they are not
 *               coming with you.
 *
 * WHAT MAKES IT A MORAL MECHANIC RATHER THAN A FINE. Leaving somebody is
 * not an offence the law charges, because nobody saw it. It costs you the
 * only thing that can cost you here: hands will not sign with you. The
 * hiring hall is a village, the beacon was transmitting your ship's name
 * for twelve hours, and everybody heard it.
 *
 * Seeded nothing, drawing nothing: all of this is player-caused, lives in
 * the save, and touches no rng.
 */
(function (global) {
  'use strict';

  /* ---- the numbers --------------------------------------------------- */
  var O2_SECONDS = 12 * 3600;        // the candle. Astra's figure.
  var GRACE = O2_SECONDS;            // and so the grace period is the same
  /* Hull points an hour, before the hand's rating. A rating-3 engineer on a
   * free line mends about 11 points an hour, so a badly holed Talon is
   * most of a day's work - slow enough that a yard is still worth docking
   * for, fast enough to save a ship that cannot reach one. */
  var MEND_PER_HOUR = 5;
  var RATING_MEND = 0.45;            // + this much per point of rating
  var TETHER_MEND = 0.55;            // on the line, you reach less of her
  /* Below this the hull cannot be worked on from outside at all: she is
   * not holed any more, she is coming apart, and that is a yard job. */
  var MEND_FLOOR = 0.08;

  /* What leaving somebody costs. Not a bounty - a name. */
  var REP_DEATH = -25;               // they died out there
  var REP_SCARE = -6;                // you came back, but only just
  var REP_RECOVER = 2;               // you went back for them promptly
  var REP_MIN = -60, REP_MAX = 20;
  /* Standing with whoever's space it happened in: a beacon ran for twelve
   * hours with your name on it and then stopped. */
  var STANDING_DEATH = -12;

  var PICKUP_KM = 0.35;              // close enough to take them aboard
  var BURN_EPS = 1e-9;               // any thrust at all counts
  var KEEP_DEAD = 7 * 86400;         // a stopped beacon is let go after a week

  function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }

  /* ---- who is out ------------------------------------------------------ */
  function current(G) { return (G && G.outside) || null; }

  /* Inside the hull - not on the books. A hand already outside, or on a
   * beacon, is not an engineer you can send out (crew.js present). */
  function engineersAboard(G) {
    var C = global.Crew, s = G && G.ship;
    if (!s) return [];
    var list = (C && C.present) ? C.present(s)
             : (s.crew || []).filter(function (p) { return p && !p.out; });
    return list.filter(function (p) { return p && p.role === 'engineer'; });
  }

  /* ---- the roster is the books (2026-11-18) -----------------------------
   * Astra: the crew roster means who is ON YOUR BOOKS. So a hand going out,
   * being cast off, or coming back never leaves or re-enters the list -
   * their record is flagged (`out: 'hull' | 'adrift'`) and the flag
   * cleared. Only death takes them off. Before this, a cast-off hand stayed
   * listed as if aboard, a rescue pushed a SECOND copy, and a hand who died
   * outside stayed on the list - where refusal() counted them and send()
   * put the dead engineer over the side again.
   *
   * Matched by id; by name only for a record that has no id at all, so two
   * id-less records can never be mistaken for each other by `undefined`. */
  function sameHand(a, b) {
    if (!a || !b) return false;
    if (a.id != null && b.id != null) return a.id === b.id;
    if (a.id == null && b.id == null) return !!a.name && a.name === b.name;
    return false;
  }
  function onBooks(s, who) {
    var list = (s && s.crew) || [];
    for (var i = 0; i < list.length; i++) if (sameHand(list[i], who)) return list[i];
    return null;
  }
  /* The whole person, with what you agreed to pay them (crew.js carry). */
  function person(p) {
    var Cw = global.Crew;
    return Cw && Cw.carry ? Cw.carry(p) : { id: p.id, name: p.name, role: p.role, rating: p.rating };
  }
  function markOut(s, who, how) {
    var p = onBooks(s, who);
    if (p) p.out = how;
    return p;
  }
  /* Back inside: clear the flag, or - for a hand who somehow is not on the
   * books (a career from before this) - sign them back on once. */
  function bringIn(s, who) {
    if (!s) return null;
    var p = onBooks(s, who);
    if (p) { delete p.out; return p; }
    var rec = person(who);
    (s.crew = (s.crew || []).slice()).push(rec);
    return rec;
  }
  function strikeOff(s, who) {
    if (!s || !s.crew) return;
    s.crew = s.crew.filter(function (p) { return !sameHand(p, who); });
  }

  /* Make the books agree with who is actually outside. Cheap (a crew is a
   * handful of people) and run every frame from step(), which is what
   * mends a career saved under the old bug: a doubled Ada is folded back
   * into one, a dead one struck off, and the flags set from G.outside and
   * G.adrift rather than trusted. */
  function reconcile(G) {
    var s = G && G.ship;
    if (!s || !Array.isArray(s.crew) || !s.crew.length) return;
    var kept = [], changed = false;
    for (var i = 0; i < s.crew.length; i++) {
      var p = s.crew[i];
      if (!p) { changed = true; continue; }
      var dup = false;
      for (var k = 0; k < kept.length; k++) if (sameHand(kept[k], p)) { dup = true; break; }
      if (dup) { changed = true; continue; }
      kept.push(p);
    }
    var adrift = (G.adrift || []);
    /* A death not yet struck off (a career saved under the old bug) is
     * struck now, ONCE: `struck` is set so a later hand with the same id -
     * should one ever sign on - is not struck off by an old beacon. */
    var out = kept.filter(function (p) {
      for (var a = 0; a < adrift.length; a++) {
        var d = adrift[a];
        if (d && d.dead && !d.struck && sameHand(d, p)) return false;
      }
      return true;
    });
    for (var c = 0; c < adrift.length; c++) if (adrift[c] && adrift[c].dead) adrift[c].struck = true;
    if (out.length !== kept.length) changed = true;
    for (var j = 0; j < out.length; j++) {
      var q = out[j], how = null;
      if (G.outside && sameHand(G.outside, q)) how = 'hull';
      else {
        for (var b = 0; b < adrift.length; b++) {
          var r = adrift[b];
          if (r && !r.dead && sameHand(r, q)) { how = 'adrift'; break; }
        }
      }
      if (how) { if (q.out !== how) q.out = how; }
      /* A drilling team down at an outpost (outposts.js) is out for its
       * own reason, not this file's: leave it be. */
      else if (q.out && q.out !== 'outpost') delete q.out;
    }
    if (changed) s.crew = out;
  }

  /* What the crew screen says after their name, or null if they are in. */
  function statusOf(G, p) {
    if (!p || !p.out) return null;
    if (p.out === 'outpost') {
      var Op = global.Outposts, l = Op && G ? Op.list(G) : [], op = null;
      for (var k = 0; k < l.length; k++) if (l[k].id === p.outpost) op = l[k];
      if (!op) return 'down at an outpost';
      if (op.port) return (op.rock ? 'at ' : 'waiting at ') + op.portName;
      /* Founders stay whether or not anybody is digging (2026-12-13). */
      return (op.team || []).some(function (m) { return m.id === p.id; }) ? 'drilling on ' + op.name : 'at the outpost on ' + op.name;
    }
    if (p.out === 'hull') {
      var o = current(G);
      return 'outside' + (o && sameHand(o, p) ? (o.tether ? ' on the line' : ' OFF the line') +
             ', ' + hoursWord(o.o2) + ' air' : '');
    }
    var list = (G && G.adrift) || [];
    for (var i = 0; i < list.length; i++) {
      var r = list[i];
      if (r && !r.dead && sameHand(r, p)) {
        var here = (G.here && G.here.id) || 'sys';
        if (r.pod) return 'adrift in a rescue pod' + (r.sysKey === here ? '' : ', in another system');
        return 'adrift, ' + hoursWord(r.o2) + ' air' + (r.sysKey === here ? '' : ', in another system');
      }
    }
    return 'adrift';
  }

  /* Why they cannot go out, or null. The board and the button say the same
   * words, because they ask the same function. */
  function refusal(G) {
    var s = G && G.ship;
    if (!s) return 'no ship';
    if (G.outside) return 'somebody is already outside';
    if (s.docked) return 'not from a berth - she has to be in open space';
    if (s.landed) return 'not on the ground';
    if (G.hyper) return 'not in the corridor';
    if (!engineersAboard(G).length) return 'no engineer aboard';
    if (!(s.hullMax > 0)) return 'nothing to work on';
    var f = (s.hullHp || 0) / s.hullMax;
    if (f >= 0.999) return 'she is not damaged';
    if (f < MEND_FLOOR) return 'too far gone to patch from outside - she needs a yard';
    return null;
  }

  function mendRate(rec, tether) {
    var r = MEND_PER_HOUR * (1 + RATING_MEND * ((rec && rec.rating) || 1));
    return r * (tether ? TETHER_MEND : 1);
  }

  /* Send one out. `who` is a crew record, or the best engineer aboard. */
  function send(G, t, who, tether, hooks) {
    var no = refusal(G);
    if (no) return { ok: false, why: no };
    var crewList = engineersAboard(G);
    var rec = who || crewList[0];
    for (var i = 0; i < crewList.length; i++) {
      if (!who && (crewList[i].rating || 0) > (rec.rating || 0)) rec = crewList[i];
    }
    if (!rec) return { ok: false, why: 'no engineer aboard' };
    G.outside = {
      id: rec.id, name: rec.name, role: rec.role, rating: rec.rating || 1,
      t0: t, o2: O2_SECONDS, tether: tether !== false,
      mended: 0, warnedO2: false
    };
    markOut(G.ship, rec, 'hull');
    if (hooks && hooks.say) {
      hooks.say(rec.name + ' is outside' + (G.outside.tether ? ', on the line' : ', off the line') +
                ' - ' + Math.round(mendRate(rec, G.outside.tether)) + ' hull an hour', 6);
    }
    return { ok: true, who: G.outside };
  }

  /* Clip on or unclip, from the seat. */
  function setTether(G, on, hooks) {
    var o = current(G);
    if (!o) return { ok: false, why: 'nobody is outside' };
    o.tether = !!on;
    if (hooks && hooks.say) {
      hooks.say(o.name + (on ? ' is back on the line' :
                ' has unclipped - do not burn'), on ? 4 : 6);
    }
    return { ok: true };
  }

  /* Bring them in. */
  function recall(G, t, hooks) {
    var o = current(G);
    if (!o) return { ok: false, why: 'nobody is outside' };
    var s = G.ship;
    G.outside = null;
    if (hooks && hooks.say) {
      hooks.say(o.name + ' is back aboard' +
                (o.mended > 0 ? ' - ' + Math.round(o.mended) + ' hull mended' : ''), 5);
    }
    bringIn(s, o);
    return { ok: true, mended: o.mended };
  }

  /* ---- the thing that strands them ------------------------------------- */
  /* Called every frame from the sim. Any thrust at all, with somebody out
   * and off the line, and they are behind you. */
  /* `opts.noPickup` suppresses the collection check at the end. A
   * slipspace transit hands its whole interval to this function at
   * once (main.js, at the tunnel swap) and nobody is taken aboard out
   * of a tunnel - but their air still runs, which is the whole point
   * of being handed the interval at all. */
  function step(G, dt, hooks, opts) {
    reconcile(G);
    var o = current(G);
    var s = G && G.ship;
    if (o && s) {
      /* The burn test comes first: a ship that lights up this frame strands
       * them this frame, before any of the bookkeeping below. */
      var V = global.V;
      var thrust = V && s.thrust ? V.len(s.thrust) : 0;
      if (!o.tether && thrust > BURN_EPS) {
        strand(G, G.t, hooks);
      } else {
        var was = o.o2;
        o.o2 = Math.max(0, o.o2 - dt);
        warnAir(o, was, o.o2, hooks);
        /* Mending, while there is hull to mend and air to do it in. */
        if (o.o2 > 0 && s.hullMax > 0 && s.hullHp < s.hullMax) {
          var add = mendRate(o, o.tether) * (dt / 3600);
          var room = s.hullMax - s.hullHp;
          if (add > room) add = room;
          s.hullHp += add;
          o.mended += add;
          if (s.hullHp >= s.hullMax - 1e-9 && hooks && hooks.say) {
            hooks.say(o.name + ' has her sound again - bring them in', 6);
          }
        }
        /* Air gone, and they were never cast off: they are on the hull of a
         * ship that is right here. That is a death you watched. */
        if (o.o2 <= 0) died(G, G.t, o, hooks, true);
      }
    }
    stepAdrift(G, dt, hooks);
    /* AND PICKING THEM UP IS FLYING TO THEM, nothing more. The same rule
     * the cargo scoop uses: get close enough and it is done. There is no
     * button, because at the moment you are finally alongside somebody you
     * nearly killed, hunting for a control is the wrong thing to be doing.
     * Only with the engine cold - you do not collect a person at speed. */
    if (!(opts && opts.noPickup) &&
        !G.paused && G.ship && !G.ship.docked && !G.ship.landed) {
      var Vp = global.V;
      var moving = Vp && G.ship.thrust ? Vp.len(G.ship.thrust) : 0;
      if (moving <= BURN_EPS) {
        var near = pickupAt(G);
        if (near) recover(G, G.t, near, hooks);
      }
    }
  }

  /* Cast off. The hand keeps the ship's velocity at the moment you lit the
   * engine, which is why they fall behind rather than vanishing. */
  function strand(G, t, hooks) {
    var o = current(G), s = G.ship, V = global.V;
    if (!o || !s) return null;
    G.outside = null;
    var rec = {
      id: o.id, name: o.name, role: o.role, rating: o.rating,
      pos: V && s.pos ? V.clone(s.pos) : { x: 0, y: 0, z: 0 },
      vel: V && s.vel ? V.clone(s.vel) : { x: 0, y: 0, z: 0 },
      o2: o.o2, t0: t,
      /* The beacon. It says whose ship, which is the whole reason leaving
       * them costs anything at all. */
      beacon: true,
      shipName: s.name || (G.reg && G.reg.name) || 'your ship',
      reg: s.reg || (G.reg && G.reg.code) || null,
      sysKey: (G.here && G.here.id) || 'sys',
      mended: o.mended, dead: false, mourned: false
    };
    (G.adrift = G.adrift || []).push(rec);
    /* Still on your books - flagged, so the crew screen shows the air
     * running down instead of pretending they are aboard. */
    markOut(s, o, 'adrift');
    if (hooks && hooks.say) {
      hooks.say(o.name + ' IS OFF THE HULL - you burned with them unclipped. ' +
                'Beacon is up. ' + hoursWord(rec.o2) + ' of air.', 12);
    }
    if (hooks && hooks.sound) hooks.sound('alarm');
    jot(G, 'crew', o.name + ' was cast off ' + (rec.shipName ? 'from ' + rec.shipName : '') +
        ' - beacon up, ' + hoursWord(rec.o2) + ' of air');
    return rec;
  }

  /* OUT OF A ROCK THAT IS NO LONGER THERE (2026-12-13, outposts.js
   * sweepRocks). Not cast off a hull in a suit: these had a habitat with
   * rescue pods in it, and a pod makes its own air. So the same record, the
   * same beacon and the same way of bringing them in - fly to them - but
   * `pod`, and the clock that kills a hand on a candle does not run. Two
   * hundred metres apart, so that each is somebody you go to. */
  var POD_APART = 0.2;
  /* BY WHERE THE ROCK WAS, AND STAYING THERE (the branch review, 2026-12-13).
   * A hand off a hull coasts in a straight line, which is near enough for the
   * twelve hours they have. A pod has no such clock, and a straight line off
   * a belt's orbit is four thousand kilometres out in a day and millions in a
   * month: alive, and never to be found. So a pod keeps the rail of the rock
   * it left (`rail`: which rock, and how far off it), which goes on being
   * worked out whether or not the rock is there (rings.js fieldMember). */
  function onRail(G, r) {
    var Sim = global.Sim, V = global.V, here = (G.here && G.here.id) || 'sys';
    if (!r.rail || !Sim || !Sim.rockBody || !G.sys || r.sysKey !== here) return false;
    var b = Sim.rockBody(G.sys, r.rail.rock);
    if (!b) return false;
    var st = Sim.bodyState(b, G.sys, G.t || 0);
    r.pos = V.add(st.pos, r.rail.off); r.vel = V.clone(st.vel);
    return true;
  }
  function castAdrift(G, people, pos, vel, t, rockId) {
    var V = global.V, s = G.ship, n = people.length, out = [];
    people.forEach(function (p, i) {
      var rec = Object.assign(person(p), { pod: true,
                  pos: V.add(pos, { x: (i - (n - 1) / 2) * POD_APART, y: 0, z: 0 }), vel: V.clone(vel),
                  o2: O2_SECONDS, t0: t, beacon: true, shipName: (s && s.name) || 'your ship', reg: (s && s.reg) || null,
                  sysKey: (G.here && G.here.id) || 'sys', mended: 0, dead: false, mourned: false });
      if (rockId) rec.rail = { rock: rockId, off: { x: (i - (n - 1) / 2) * POD_APART, y: 0, z: 0 } };
      (G.adrift = G.adrift || []).push(rec); out.push(rec);
      if (s && !onBooks(s, p)) (s.crew = (s.crew || []).slice()).push(person(p));
      if (s) markOut(s, p, 'adrift');
    });
    return out;
  }

  /* ---- the warnings ----------------------------------------------------
   * FIRED ON THE CROSSING, NOT ON THE STATE. Under time warp a single step
   * is hours long, so "say something once the air is under an hour" never
   * says anything: the step that would have triggered it jumps from six
   * hours to dead. Every mark the step passed over fires, in order, which
   * means the warp that kills them is also the warp that tells you. */
  var AIR_MARKS = [6 * 3600, 3 * 3600, 3600, 900];

  function warnAir(o, was, now, hooks) {
    if (!hooks || !hooks.say) return;
    o.warned = o.warned || {};
    for (var i = 0; i < AIR_MARKS.length; i++) {
      var m = AIR_MARKS[i];
      if (was > m && now <= m && !o.warned[m]) {
        o.warned[m] = true;
        hooks.say(o.name + ' has ' + hoursWord(m) + ' of air left',
                  m <= 3600 ? 9 : 6);
      }
    }
  }

  function hoursWord(sec) {
    var h = sec / 3600;
    if (h >= 2) return Math.round(h) + ' hours';
    if (h >= 1) return 'an hour';
    return Math.max(1, Math.round(sec / 60)) + ' minutes';
  }

  /* Everybody drifting, every frame: the air runs out whether or not you
   * are in the same system. */
  function stepAdrift(G, dt, hooks) {
    var list = G && G.adrift;
    if (!list || !list.length) return;
    var V = global.V;
    for (var i = 0; i < list.length; i++) {
      var r = list[i];
      if (r.dead) continue;
      if (r.pod) { if (!onRail(G, r) && V && r.pos && r.vel) r.pos = V.add(r.pos, V.scale(r.vel, dt)); continue; }
      var wasAir = r.o2;
      r.o2 = Math.max(0, r.o2 - dt);
      /* The same crossing-based warning, and this is the case it was
       * written for: a hand on a beacon dies while you are under warp
       * somewhere else, and the only thing that can save them is the game
       * telling you before the clock runs out rather than after. */
      warnAir(r, wasAir, r.o2, hooks);
      /* They coast. No gravity here on purpose: a body on a beacon a few
       * hundred km out is a point you fly back to, not an orbit to solve. */
      if (V && r.pos && r.vel) r.pos = V.add(r.pos, V.scale(r.vel, dt));
      if (r.o2 <= 0) died(G, G.t, r, hooks, false);
    }
    /* A stopped beacon is kept a week, then let go. Every record here goes
     * into every save, and nothing reads a dead one - the journal is where
     * the death is remembered. In place, so a caller holding the array (the
     * save, a test) sees the same list. */
    var now = (G && typeof G.t === 'number') ? G.t : 0;
    for (var j = list.length - 1; j >= 0; j--) {
      var d = list[j];
      if (d && d.dead && d.struck && now - (d.diedAt || 0) > KEEP_DEAD) list.splice(j, 1);
    }
  }

  /* ---- coming back ----------------------------------------------------- */
  /* Everyone adrift in this system, for the nav list and the comms band. */
  function liveHere(G) {
    var here = (G && G.here && G.here.id) || 'sys';
    return ((G && G.adrift) || []).filter(function (r) {
      return !r.dead && r.sysKey === here;
    });
  }

  /* As places to steer at (main.js navList). A person is not a body and not a
   * ship, so a kind of their own, as a field contact has. */
  function navRows(G) {
    var V = global.V, s = G && G.ship;
    if (!V || !s || !s.pos) return [];
    return liveHere(G).filter(function (r) { return r.pos; }).map(function (r) {
      if (r.pod) onRail(G, r);
      /* (An `obj`, small and plain: the lock's readouts ask it for a size.) */
      return { kind: 'adrift', id: r.id, obj: { id: r.id, kind: 'adrift', name: r.name, radius: 0.002 }, name: r.name + (r.pod ? ' - RESCUE POD' : ' - SUIT BEACON'),
               type: r.pod ? 'yours, safe in a pod' : 'yours, ' + hoursWord(r.o2) + ' of air',
               pos: V.clone(r.pos), vel: V.clone(r.vel || V.zero()), color: '#ffb86b', range: V.dist(r.pos, s.pos) };
    });
  }

  /* Near enough to take aboard? */
  function pickupAt(G) {
    var V = global.V, s = G && G.ship;
    if (!V || !s || !s.pos) return null;
    var list = liveHere(G);
    for (var i = 0; i < list.length; i++) {
      if (V.dist(s.pos, list[i].pos) <= PICKUP_KM) return list[i];
    }
    return null;
  }

  function recover(G, t, rec, hooks) {
    rec = rec || pickupAt(G);
    if (!rec) return { ok: false, why: 'nobody within reach' };
    var idx = (G.adrift || []).indexOf(rec);
    if (idx >= 0) G.adrift.splice(idx, 1);
    /* Clears the flag on the record already on the books - never a second
     * copy of them (the old putAboard did, every rescue). */
    if (G.ship) bringIn(G.ship, rec);
    /* Nobody left these behind and nobody was nearly lost: your name with
     * the hiring halls is not in it. */
    if (rec.pod) {
      if (hooks && hooks.say) hooks.say(rec.name + ' is aboard, out of the pod.', 6);
      jot(G, 'crew', rec.name + ' picked up from a rescue pod');
      return { ok: true, who: rec, spare: rec.o2 };
    }
    /* How close it was decides what it did to your name. */
    var left = rec.o2 / O2_SECONDS;
    var d = left > 0.5 ? REP_RECOVER : REP_SCARE;
    bumpRep(G, d);
    if (hooks && hooks.say) {
      hooks.say(rec.name + ' is aboard' +
                (left > 0.5 ? '.' : ' with ' + hoursWord(rec.o2) + ' to spare. They will remember that.'),
                7);
    }
    jot(G, 'crew', rec.name + ' recovered with ' + hoursWord(rec.o2) + ' of air left');
    return { ok: true, who: rec, spare: rec.o2 };
  }

  /* ---- and not coming back --------------------------------------------- */
  function died(G, t, rec, hooks, onHull) {
    if (rec.dead) return;
    rec.dead = true;
    rec.diedAt = t;
    if (G.outside && sameHand(G.outside, rec)) G.outside = null;
    /* Off the books. The one thing that takes a hand off the roster: no
     * wage runs to the dead, and no engineer count sends them out again. */
    strikeOff(G.ship, rec);
    rec.struck = true;
    bumpRep(G, REP_DEATH);
    /* Whoever's space it was. A beacon with your ship's name ran for twelve
     * hours and then stopped; somebody logged that. */
    var fac = factionHere(G);
    if (fac && global.Missions && global.Missions.bumpStanding) {
      global.Missions.bumpStanding(G, fac, STANDING_DEATH);
    }
    if (hooks && hooks.say) {
      hooks.say(onHull
        ? rec.name + ' is dead on the hull. The air ran out while you sat there.'
        : rec.name + "'s beacon has stopped.", 14);
    }
    if (hooks && hooks.sound) hooks.sound('alarm');
    jot(G, 'crew', rec.name + ' died ' + (onHull ? 'on the hull' : 'adrift') +
        ' - ' + (onHull ? 'the air ran out' : 'the beacon stopped') +
        '. Hands will have heard.');
  }

  function factionHere(G) {
    var sys = G && G.sys;
    if (!sys) return null;
    if (sys.faction) return sys.faction;
    var ports = sys.ports || [];
    for (var i = 0; i < ports.length; i++) if (ports[i].faction) return ports[i].faction;
    return null;
  }

  /* ---- your name among hands ------------------------------------------- */
  function rep(G) { return (G && typeof G.crewRep === 'number') ? G.crewRep : 0; }
  function bumpRep(G, d) {
    if (!G || !d) return rep(G);
    G.crewRep = clamp(rep(G) + d, REP_MIN, REP_MAX);
    return G.crewRep;
  }

  /* What your name does to a hiring hall. Read by crew.js forHire. A hand
   * who has heard about you wants more to sign, and the good ones do not
   * sign at all. */
  function hallEffect(G) {
    var r = rep(G);
    if (r >= 0) return { fewer: 0, feeMul: 1, maxRating: 5, word: null };
    var bad = -r / -REP_MIN;                      // 0..1
    return {
      fewer: Math.round(bad * 3),                 // up to three fewer berths
      feeMul: 1 + bad * 0.9,                      // up to nearly double
      maxRating: bad > 0.66 ? 2 : bad > 0.33 ? 3 : 4,
      word: bad > 0.66 ? 'They know what you did.'
          : bad > 0.33 ? 'Word about you got here first.'
          : 'They have heard something about you.'
    };
  }

  function jot(G, kind, text) {
    if (global.Journal && global.Journal.add) {
      try { global.Journal.add(G, kind, text); } catch (e) {}
    }
  }

  var Outside = {
    O2_SECONDS: O2_SECONDS, GRACE: GRACE, PICKUP_KM: PICKUP_KM,
    MEND_PER_HOUR: MEND_PER_HOUR, RATING_MEND: RATING_MEND,
    TETHER_MEND: TETHER_MEND, MEND_FLOOR: MEND_FLOOR,
    REP_DEATH: REP_DEATH, REP_SCARE: REP_SCARE, REP_RECOVER: REP_RECOVER,
    REP_MIN: REP_MIN, REP_MAX: REP_MAX, STANDING_DEATH: STANDING_DEATH,
    current: current, refusal: refusal, engineersAboard: engineersAboard,
    mendRate: mendRate, send: send, setTether: setTether, recall: recall,
    step: step, strand: strand, stepAdrift: stepAdrift,
    liveHere: liveHere, pickupAt: pickupAt, recover: recover, castAdrift: castAdrift, navRows: navRows,
    rep: rep, bumpRep: bumpRep, hallEffect: hallEffect, hoursWord: hoursWord,
    KEEP_DEAD: KEEP_DEAD, reconcile: reconcile, statusOf: statusOf, sameHand: sameHand
  };
  global.Outside = Outside;
  if (typeof module !== 'undefined' && module.exports) module.exports = Outside;
})(typeof window !== 'undefined' ? window : globalThis);
