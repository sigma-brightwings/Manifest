/* shiplife.js - what ships do when nobody is fighting (2027-01-01).
 *
 * Astra: "develop a rules based set of algorithms which will make NPC
 * ships act more lively."
 *
 * THE QUIET HALF. shipai.js and aggression.js decide who robs, chases,
 * runs and answers, and they are busy; but most ships you ever see are in
 * no fight, and those did nothing at all. Measured before a rule was
 * written (1,440 samples over 24 seeds, a viewer 12 km off a port):
 *
 *     ships within 20 km      1.9        and at a relative speed
 *     ships within 60 km      3.2        whose median was ZERO
 *     of those within 200 km  86% anchored in the roads, waiting for a berth
 *
 * They hung there like cut-outs. Nobody moved over for you, nobody minded
 * a gunfight next door, a captain who owed you her ship did not so much as
 * dip a wing. And a patrol that had read your papers parked 45 km off your
 * beam and stayed there until you left.
 *
 * THE RULES are the two tables RAIL and WATCH below. A rule is data plus
 * two functions:
 *
 *     id     what it is called (and what a test and the probe ask for)
 *     pri    which one wins when several want her
 *     cool   seconds before the same ship does the same thing again
 *     when   (ctx) -> null, or whatever `act` needs: is it time?
 *     act    (ctx, hit) -> { off, face, rock, hold, say }
 *
 * Every THINK_S each ship near you asks them in order of `pri`. A rule may
 * break in on a lower one and never on a higher one, and what she is doing
 * runs out its `hold` otherwise, so she does not flicker between two minds.
 * Who she is decides the rest: thresholds read her dials (shipai.js nerve,
 * heat, discipline...), so the same freight captain is always the one who
 * moves over early. To add a habit, add a row.
 *
 * WHAT A RULE MAY TOUCH. Traffic is on rails (doctrine 3), and the rail is
 * the economy: which berth, when, with what. So none of this changes a
 * timetable. A RAILED ship gets an OVERLAY - a short, bounded offset from
 * her rail and an attitude - laid on in Sim.trafficAll after the timetable
 * has answered, and trafficState, which berths, markets and mission clocks
 * ask, never sees it. The offset is flown, not set: a critically damped
 * approach at what her class's drive can give, in closed form, so it is
 * the same path at 20 frames a second and at 60 and cannot blow up under
 * warp. It is home again before her berth comes free. A WOKEN patrol is
 * already integrated, and gets an errand instead (`spec.errand`): somebody
 * else to fly to (Sim.updateEncounters asks `focus`).
 *
 * NEAR YOU ONLY, AND NEVER SAVED. Ships past FORGET_KM have no entry, and
 * what was drawn for one comes off a hash of the seed, her id and the hour,
 * never Math.random and never another feature's stream (doctrines 1, 2).
 */
(function (global) {
  'use strict';
  function V3() { return global.V; }
  function S() { return global.Sim; }
  function SA() { return global.ShipAI; }

  var NEAR_KM = 120;          // the rules are asked inside this...
  var FORGET_KM = 300;        // ...and an overlay out here is dropped: 2 km of it is under half a degree
  var THINK_S = 0.5;
  /* Above this step (about 120x warp at 60 frames a second) nobody starts
   * anything and everybody goes home: a wing waggle is over inside one
   * frame, and a ship that has moved over is only a ship in the wrong place. */
  var CALM_DT = 2;
  var SAY_EVERY_S = 45;       // one line from all of them together, at most this often

  /* ---- a draw that is hers ---------------------------------------------- */
  function draw(seed, id, what) {
    var s = 'shiplife|' + seed + '|' + id + '|' + what, h = 2166136261;
    for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
  }
  /* A direction, from two draws: even over the sphere. */
  function drawDir(seed, id, what) {
    var z = draw(seed, id, what + 'z') * 2 - 1, a = draw(seed, id, what + 'a') * Math.PI * 2, r = Math.sqrt(1 - z * z);
    return { x: r * Math.cos(a), y: r * Math.sin(a), z: z };
  }
  var MIDDLING = { nerve: 0.5, greed: 0.5, discipline: 0.5, heat: 0.5, cohesion: 0.5, probity: 0.5 };
  function dialsOf(G, sys, contact) {
    var A = SA(), d = A && A.dials ? A.dials(G, sys, contact) : null;
    return d || MIDDLING;
  }
  /* km/s^2: what her class pushes. The timetable's own figure
   * (generate.js SHIP_CLASSES), so she never outflies her own crossing. */
  function pushOf(route) {
    var Gn = global.Gen, c = Gn && Gn.SHIP_CLASSES ? Gn.SHIP_CLASSES[route.cls] : null;
    return (route.accel || (c && c.accel) || 0.0015);
  }

  /* ---- the railed ships' rules ------------------------------------------ */
  function waiting(c) { return c.st.phase === 'anchored'; }
  function cap(s) { return s.charAt(0).toUpperCase() + s.slice(1); }
  function nameOf(st) { var n = st.name || 'a ship'; return /^the /i.test(n) ? n : 'the ' + n; }

  /* How soon and how near something passes her: seconds and the miss as a
   * vector from it to her, in her frame. Null if it is going away. */
  function passing(c, o) {
    var V = V3(), rel = V.sub(c.pos, o.pos), rv = V.sub(c.vel, o.vel), v2 = V.dot(rv, rv);
    if (v2 < 1e-10) return null;
    var tca = -V.dot(rel, rv) / v2;
    if (!(tca > 0)) return null;
    return { in: tca, miss: V.addScaled(rel, rv, tca), speed: Math.sqrt(v2) };
  }

  /* 50 m/s: below it you are coming alongside her on purpose (to hail her,
   * tow her, put a tube across), and a ship that backed off from that
   * could never be met. */
  var PASS_KMS = 0.05;
  var RAIL = [
    /* SHE MOVES OVER. Something is about to pass closer than is decent.
     * How long she gives it is her nerve: the wary go at the first sign,
     * the brave sit still until it is rude. */
    { id: 'giveway', pri: 90, cool: 0,
      when: function (c) {
        var V = V3(), horizon = 15 + 45 * (1 - c.d.nerve), best = null;
        c.others.forEach(function (o) {
          /* Not for a patrol braking to look her over: she has been told who
           * is coming, and a straight line drawn through somebody who is
           * slowing down always ends in a collision. Measured: every dodge
           * in two hours of roads was this, and wrong. */
          if (o.id === c.id || o.visits === c.id) return;
          var p = passing(c, o);
          if (!p || p.in > horizon || p.speed < PASS_KMS) return;
          var room = 0.35 + 4 * ((c.st.size || 0.05) + (o.size || 0.05));
          if (V.len(p.miss) >= room) return;
          if (!best || p.in < best.in) best = { in: p.in, miss: p.miss, room: room, o: o, speed: p.speed };
        });
        return best;
      },
      act: function (c, h) {
        var V = V3(), m = V.len(h.miss);
        /* Dead on, any way out will do: across the line of it, upward. */
        var way = m > 1e-4 ? V.scale(h.miss, 1 / m) : V.norm(V.cross(V.sub(c.vel, h.o.vel), c.st.up));
        var add = h.room - m;
        return { off: V.addScaled(c.e.off, way, add), hold: h.in + 20,
                 say: h.o.you && m < 0.25 ? cap(nameOf(c.st)) + ': "' + pick(c, 'mind', c.d.heat > 0.6
                   ? ['Watch where you are pointing that!', 'Are you blind? I am parked here!']
                   : ['Moving over. Mind your distance, please.', 'Sheering off. You are very close.']) + '"' : null };
      } },

    /* TROUBLE NEXT DOOR. Shots within TROUBLE_KM: she puts distance behind
     * her, the nervous further and at once, and stays out there a while
     * after it goes quiet. The bravest stay where they are. */
    { id: 'clear', pri: 80, cool: 60,
      when: function (c) {
        var V = V3(), t = c.trouble;
        if (!t || c.d.nerve > 0.85) return null;
        var d = V.dist(t.pos, c.pos);
        return d < TROUBLE_KM * (1.3 - c.d.nerve) && d > 1e-6 ? { from: t.pos, d: d } : null;
      },
      act: function (c, h) {
        var V = V3(), way = V.scale(V.sub(c.pos, h.from), 1 / h.d), km = 3 + 9 * (1 - c.d.nerve);
        return { off: V.scale(way, km), face: way, hold: 90 + 90 * (1 - c.d.nerve), burn: true,
                 say: cap(nameOf(c.st)) + ' ' + pick(c, 'clear', ['lights her drive and opens the distance',
                   'wants no part of this and stands off', 'is clearing the area']) };
      } },

    /* YOU, AND SHE KNOWS WHO YOU ARE. Somebody you have wronged, or whose
     * flag has a price on you, edges off and keeps her nose on you. */
    { id: 'wary', pri: 60, cool: 120,
      when: function (c) {
        if (!c.you || c.you.d > 15 || c.d.nerve > 0.7) return null;
        return c.badly() ? c.you : null;
      },
      act: function (c, y) {
        var V = V3(), way = V.scale(V.sub(c.pos, y.pos), 1 / Math.max(y.d, 1e-6));
        return { off: V.scale(way, 1 + 2 * (1 - c.d.nerve)), face: 'you', hold: 90 };
      } },

    /* A FRIEND DIPS HER WINGS, and says so, once each time you meet. */
    { id: 'salute', pri: 50, cool: 86400,
      when: function (c) { return c.you && c.you.d < 25 && !c.trouble && c.fondly() ? c.you : null; },
      act: function (c) {
        return { face: 'you', rock: true, hold: 14,
                 say: cap(nameOf(c.st)) + ' rocks her wings at you' };
      } },

    /* WHO IS THAT. You come in close to a ship with nothing to do, and
     * some of them turn to look: the ones with least to keep them busy. */
    { id: 'look', pri: 30, cool: 600,
      when: function (c) {
        if (!waiting(c) || !c.you || c.you.d > 8) return null;
        return draw(c.seed, c.id, 'curious') < 0.75 - 0.5 * c.d.discipline ? c.you : null;
      },
      act: function (c) { return { face: 'you', hold: 25 + 35 * draw(c.seed, c.id, 'stare' + c.hour) }; } },

    /* SHE SHIFTS HER BERTH IN THE ROADS. Anchored is hours long, and a
     * crew with hours to fill moves up, makes room, gets out of the sun.
     * A new spot up to SHIFT_KM off her own, under her own drive. */
    { id: 'shift', pri: 10, cool: 150,
      when: function (c) {
        if (!waiting(c) || c.left < HOME_S + 300) return null;
        return draw(c.seed, c.id, 'shift' + Math.floor(c.t / SHIFT_S)) < 0.4 ? true : null;
      },
      act: function (c) {
        var V = V3(), k = 'spot' + Math.floor(c.t / SHIFT_S);
        var to = V.scale(drawDir(c.seed, c.id, k), SHIFT_KM * (0.35 + 0.65 * draw(c.seed, c.id, k)));
        var go = V.sub(to, c.e.off);
        return { off: to, face: V.len(go) > 1e-6 ? V.norm(go) : null, until: 'there', hold: 200, burn: true };
      } }
  ];
  var TROUBLE_KM = 60, TROUBLE_S = 25;
  /* A ship in the roads thinks about moving every SHIFT_S and does it two
   * times in five: one of the three near you (measured) is under way about
   * half the time. HOME_S before her berth comes free she is on her rail. */
  var SHIFT_KM = 1.6, SHIFT_S = 180, HOME_S = 240;

  function pick(c, what, list) { return list[Math.floor(draw(c.seed, c.id, what + c.hour) * list.length) % list.length]; }

  /* ---- the state ----------------------------------------------------------
   * sys._life = { t, at: { shipId: entry }, sayAt }. An entry is one ship's
   * overlay: `off` and `vel` (km, km/s, on top of her rail), `to` (where
   * the offset is going), `fwd`/`up` once she is not pointing where her
   * rail points, and `rule`, `until`, `did` for the table. */
  function lifeOf(sys) { return sys._life || (sys._life = { at: {}, sayAt: -Infinity }); }

  /* Nobody on a clamp, on a pad, inside a hangar, coming down or going up,
   * nor one with a dead tank: those belong to the port, or to Upkeep. */
  function free(st) {
    return !!st && !!st.pos && !!st.vel && (st.phase === 'anchored' || st.phase === 'cruise' || st.phase === 'approach') &&
           !st.landed && !st.inside && !st.adrift && !st.landing && !(st.route && st.route.adrift);
  }

  /* Laid on by Sim.trafficAll, on a COPY: the state is the timetable's. */
  function overlay(sys, t, list) {
    var L = sys._life;
    if (!L || L.t === undefined || Math.abs(t - L.t) > 30) return list;
    var V = V3();
    for (var i = 0; i < list.length; i++) {
      var st = list[i], e = st && L.at[st.id];
      if (!e || !e.on) continue;
      /* Coming down or going up she is given back to the port: what is
       * left of her offset is flown out on the way (it is home by then
       * unless warp jumped the warning), and on a clamp there is none. */
      if (st.phase === 'moored' || st.landed || st.inside || st.adrift) continue;
      var o = {};
      for (var k in st) o[k] = st[k];
      o.rail = st;                    // where the timetable has her, for update
      o.pos = V.add(st.pos, e.off);
      o.vel = V.add(st.vel, e.vel);
      if (e.fwd) {
        o.fwd = e.fwd; o.up = e.up; o.right = V.cross(e.fwd, e.up);
        if (e.roll) {
          var c = Math.cos(e.roll), s = Math.sin(e.roll), r0 = o.right;
          o.right = V.add(V.scale(r0, c), V.scale(o.up, s));
          o.up = V.sub(V.scale(o.up, c), V.scale(r0, s));
        }
      }
      if (e.throttle > (o.throttle || 0)) o.throttle = e.throttle;
      o.doing = e.rule || null;
      list[i] = o;
    }
    return list;
  }

  /* One step of the offset toward `to`, critically damped, exact for any
   * step: no frame rate in it and nothing to go unstable at warp. The
   * stiffness is her drive's: w^2 * distance is her acceleration. */
  function fly(e, a, dt) {
    var V = V3(), y = V.sub(e.off, e.to), d = V.len(y);
    var w = Math.min(0.5, Math.sqrt(a / Math.max(e.reach || d, 0.02)));
    var q = V.addScaled(e.vel, y, w), x = Math.exp(-w * dt);
    e.off = V.add(e.to, V.scale(V.addScaled(y, q, dt), x));
    var before = e.vel;
    e.vel = V.scale(V.addScaled(e.vel, q, -w * dt), x);
    var used = dt > 1e-6 ? V.dist(e.vel, before) / dt / a : 0;
    e.throttle = e.burn && used > 0.08 ? Math.min(1, 0.25 + used) : 0;
    if (d < 1e-4 && V.len(e.vel) < 1e-6) { e.off = V.clone(e.to); e.vel = V.zero(); }
  }
  /* Her nose toward `want`, no faster than a hull that size turns: a
   * shuttle six degrees a second, a freighter two and a half, a bulk
   * carrier a little over one. */
  function turn(e, want, up, size, dt) {
    var V = V3(), c = Math.max(-1, Math.min(1, V.dot(e.fwd, want))), ang = Math.acos(c);
    var step = Math.max(1.2, Math.min(6, 0.3 / Math.max(size || 0.05, 0.01))) * Math.PI / 180 * dt;
    var k = ang < 1e-4 ? 1 : Math.min(1, step / ang), f;
    if (k >= 1) f = want;
    else {
      var side = V.addScaled(want, e.fwd, -c);
      if (V.len(side) < 1e-5) side = V.len(V.cross(e.fwd, e.up)) > 1e-6 ? V.cross(e.fwd, e.up) : { x: 0, y: 0, z: 1 };
      f = V.norm(V.add(V.scale(e.fwd, Math.cos(step)), V.scale(V.norm(side), Math.sin(step))));
    }
    /* Her up follows, blended, so she rolls back as she swings back. */
    var u = V.add(V.scale(e.up, 1 - Math.min(1, dt * 0.3)), V.scale(up, Math.min(1, dt * 0.3)));
    var r = V.cross(f, u);
    if (V.len(r) < 1e-6) r = V.cross(f, e.right0 || { x: 0, y: 0, z: 1 });
    if (V.len(r) < 1e-6) r = V.cross(f, { x: 1, y: 0, z: 0 });
    r = V.norm(r);
    e.fwd = f; e.up = V.cross(r, f);
    return ang * (1 - k);
  }

  /* Where the shooting is, if there is any: yours in the last TROUBLE_S,
   * or somebody fighting. */
  function troubleNear(sys, G, t) {
    var ship = G.ship;
    if (ship && !ship.docked && G.lastFiredAt !== undefined && t >= G.lastFiredAt && t - G.lastFiredAt < TROUBLE_S) return { pos: ship.pos, you: true };
    var p = sys.patrols || [];
    for (var i = 0; i < p.length; i++) {
      if (!p[i].live || p[i].dead || p[i].disabled) continue;
      if (p[i].mode === 'attack' || (p[i].hostileToPlayer && ship && V3().dist(p[i].live.pos, ship.pos) < 20)) return { pos: p[i].live.pos };
    }
    return null;
  }

  function context(sys, G, t, st, e, others, trouble, L) {
    var V = V3(), ship = G.ship, pos = V.add(st.pos, e.off), vel = V.add(st.vel, e.vel);
    var you = ship && ship.pos && !ship.docked && !ship.landed ? { pos: ship.pos, d: V.dist(ship.pos, pos) } : null;
    var c = { sys: sys, G: G, t: t, st: st, id: st.id, e: e, pos: pos, vel: vel, others: others, trouble: trouble, you: you,
              seed: (G.seed || '') + '|' + (sys.seed || ''), hour: Math.floor(t / 3600),
              d: e.dials || (e.dials = dialsOf(G, sys, st)),
              left: st.anchoredUntil !== undefined ? st.anchoredUntil - t : Infinity };
    /* What she thinks of you, asked once a minute: captains.js reads her
     * memory and the rumours, which is too much for twice a second. */
    function band() {
      if (e.bandAt === undefined || t - e.bandAt > 60 || t < e.bandAt) {
        var C = global.Captains, op = null;
        try { op = C && C.opinion ? C.opinion(G, sys, st) : null; } catch (err) { op = null; }
        e.band = op ? op.band : 'neutral';
        e.flag = op && op.profile ? op.profile.faction : null;
        e.bandAt = t;
      }
      return e.band;
    }
    c.fondly = function () { var b = band(); return b === 'glad' || b === 'grateful' || b === 'warm'; };
    c.badly = function () { var b = band(); return b === 'furious' || b === 'angry' || !!(G.wanted && e.flag && G.wanted[e.flag] > 0); };
    return c;
  }

  function begin(c, rule, hit, L, hooks) {
    var V = V3(), e = c.e, r = rule.act(c, hit);
    if (!r) return;
    e.rule = rule.id; e.pri = rule.pri; e.since = c.t; e.until = c.t + r.hold; e.there = r.until === 'there';
    e.did = e.did || {}; e.did[rule.id] = c.t;
    e.burn = !!r.burn; e.face = r.face || null; e.rock = !!r.rock;
    if (r.off) {
      /* Never toward the port she lies off: the part of it that points at
       * the dock is taken out. */
      var off = r.off, port = c.st.to && c.sys.byId ? c.sys.byId[c.st.to.id || c.st.to] : null, Sm = S();
      if (port && c.st.phase === 'anchored' && Sm && Sm.bodyState) {
        var out = V.sub(c.st.pos, Sm.bodyState(port, c.sys, c.t).pos);
        if (V.len(out) > 1e-6) { out = V.norm(out); var inw = V.dot(off, out); if (inw < 0) off = V.addScaled(off, out, -inw); }
      }
      e.to = off;
      e.reach = V.dist(e.off, e.to);
    }
    if (r.say && hooks && hooks.say && c.you && c.you.d < 60 && c.t - L.sayAt >= SAY_EVERY_S) { L.sayAt = c.t; hooks.say(r.say, 5); }
  }
  function goHome(e) {
    var V = V3();
    e.rule = null; e.pri = 0; e.face = null; e.rock = false; e.burn = false;
    e.to = V.zero(); e.reach = V.len(e.off);
  }

  function update(sys, G, t, dt, hooks) {
    if (!sys || !G || !G.ship || !G.ship.pos || !V3() || !S() || !S().trafficState) return;
    var L = lifeOf(sys), V = V3(), ship = G.ship;
    /* A load, a jump or a clock put back: nobody remembers anything. */
    if (L.t !== undefined && (t < L.t || t - L.t > 3600)) { L.at = {}; L.sayAt = -Infinity; }
    L.t = t;
    dt = Math.max(0, dt || 0);
    var calm = dt > CALM_DT, think = !calm && (L.thinkAt === undefined || t >= L.thinkAt || t < L.thinkAt - THINK_S);
    if (think) L.thinkAt = t + THINK_S;
    if (!calm) watch(sys, G, t, L, hooks, think);

    /* The list has the overlay on it already; `rail` is the timetable's
     * own state under it. This frame was drawn up before they move here, so
     * what they do now is seen on the next one: a metre or two late, and
     * the list is not built twice. */
    var list = S().trafficAll(sys, t), near = [], i, e, st, seen = {};
    for (i = 0; i < list.length; i++) {
      st = list[i];
      if (!st || !st.pos || !st.route) continue;
      var d = V.dist(st.pos, ship.pos);
      e = L.at[st.id];
      if (d > (e ? FORGET_KM : NEAR_KM)) continue;
      var rail = st.rail || st;
      if (!free(rail) && !(e && (rail.phase === 'descent' || rail.phase === 'liftoff'))) continue;
      if (!e) {
        /* Made when she comes near, and it does nothing until a rule does. */
        e = L.at[st.id] = { off: V.zero(), vel: V.zero(), to: V.zero(), on: false, at: t };
      }
      seen[st.id] = true;
      near.push({ st: rail, e: e, d: d });
    }
    for (var id in L.at) if (!seen[id]) delete L.at[id];
    if (!near.length) return;

    var others = null, trouble = null;
    if (think) {
      trouble = troubleNear(sys, G, t);
      others = near.map(function (n) { return { id: n.st.id, pos: V.add(n.st.pos, n.e.off), vel: V.add(n.st.vel, n.e.vel), size: n.st.size }; });
      if (!ship.docked && !ship.landed) others.push({ id: 'you', you: true, pos: ship.pos, vel: ship.vel, size: 0.03 });
      (sys.patrols || []).forEach(function (p) { if (p.live && !p.dead) others.push({ id: p.id, pos: p.live.pos, vel: p.live.vel, size: p.size,
        visits: p.mode === 'errand' && p.errand ? p.errand.id : undefined }); });
    }
    near.forEach(function (n) { step(sys, G, t, dt, n.st, n.e, others, trouble, L, hooks, think, calm); });
  }

  function step(sys, G, t, dt, st, e, others, trouble, L, hooks, think, calm) {
    var V = V3(), ok = free(st), left = st.anchoredUntil !== undefined ? st.anchoredUntil - t : Infinity;
    /* HER BERTH IS COMING FREE, or there is no time for any of this: home. */
    if ((!ok || calm || left < HOME_S) && (e.rule || V.len(e.to) > 0)) goHome(e);
    else if (e.rule && (t >= e.until || (e.there && V.dist(e.off, e.to) < 0.03 && V.len(e.vel) < 1e-3))) {
      /* A shift of berth is where she lies now; anything else was for a
       * reason that has passed. */
      var stays = e.there && waiting({ st: st });
      if (stays) { e.rule = null; e.pri = 0; e.face = null; e.burn = false; e.there = false; }
      else goHome(e);
    }
    if (think && ok && left >= HOME_S) {
      var c = context(sys, G, t, st, e, others, trouble, L);
      for (var i = 0; i < RAIL.length; i++) {
        var r = RAIL[i];
        if (e.rule && r.pri <= (e.pri || 0) && !(r.id === 'giveway' && e.rule === 'giveway')) break;
        if (r.cool && e.did && e.did[r.id] !== undefined && t - e.did[r.id] < r.cool) continue;
        var hit = r.when(c);
        if (hit) { begin(c, r, hit, L, hooks); break; }
      }
    }
    /* Nothing in hand and nothing left over: she is her rail. */
    var idle = !e.rule && !e.fwd && V.len(e.off) < 1e-5 && V.len(e.to) === 0;
    if (idle) { e.on = false; return; }
    e.on = true;
    fly(e, pushOf(st.route || {}), dt);
    var want = null;
    if (e.face === 'you' && G.ship) want = V.sub(G.ship.pos, V.add(st.pos, e.off));
    else if (e.face) want = e.face;
    if (want && V.len(want) > 1e-6) {
      if (!e.fwd) { e.fwd = V.clone(st.fwd); e.up = V.clone(st.up); }
      turn(e, V.norm(want), st.up, st.size, dt);
    } else if (e.fwd && turn(e, V.norm(st.fwd), st.up, st.size, dt) < 1e-3 && V.dot(e.up, st.up) > 0.9999) { e.fwd = e.up = null; }
    /* Three rocks of the wings, eased in and out. */
    if (e.rock && e.fwd) {
      var s = (t - e.since) / 9;
      e.roll = s < 1 ? 0.45 * Math.sin(s * Math.PI * 6) * Math.sin(s * Math.PI) : 0;
    } else e.roll = 0;
  }

  /* ---- the woken ones: a patrol has somewhere to be ------------------------
   *
   * Lifted off her rail within 3,000 km of you (Sim.WAKE_RANGE), a patrol
   * flew to 45 km off your beam, read your papers, and then kept you
   * company until you docked. So did a naval cutter, a tug and a carrier.
   * Now, once she is done with you, she looks at somebody else, and then
   * she goes back to her beat, which is her own rail: she rides it, still
   * awake, and is met again by anyone who crosses it.
   *
   *   errand = { kind: 'visit', id, until }   alongside a ship in the roads
   *            { kind: 'beat' }               back to her rail
   *
   * She is the law throughout: still counted (Sim.policeNearby reads her
   * live position and deters over 30,000 km), still startled into a
   * pursuit by aggression.js, whose `target` ends an errand on the spot. */
  var VISIT_KM = 250, VISIT_OFF_KM = 3, DWELL_S = 50, VISITS_MAX = 2;
  var WATCHERS = { police: 1, navy: 1, merc: 1, tug: 1, tender: 1, capital: 1 };
  function atEase(sys, G, sp) {
    return !!sp.live && !!WATCHERS[sp.kind] && !sp.dead && !sp.disabled && !sp.adrift && !sp.hostileToPlayer && !sp.target && !sp.threat &&
           !sp.defendTarget && !sp.rescue && !sp.questioning && !sp.escorting && !sp.ordered && !sp.respondTo && !sp.follower &&
           !sp.hunter && !sp.demanding && !sp.pod && !sp.fugitive && !sp.pursuing && !sp.skirmish && !sp.tubeJoined && !sp.turncoat &&
           !(sp.rail && sp.rail.type === 'port') && !!sp.rail &&
           !(G.shakedown && G.shakedown.spec === sp) && !(G.ship.ecmLoud && sp.kind === 'police') &&
           !(sys.tithe === 'suspected' && sp.faction === 'outlaw') &&
           (sp.mode === 'inspect' || sp.mode === 'shadow' || sp.mode === 'errand');
  }
  /* A world in the way. She closes in a straight line, so an errand on the
   * far side of a planet is an errand through it: not begun, and dropped if
   * the world turns into it. The clearance asked is never more than half
   * what either end has, or nobody could go back to a berth on the ground. */
  function worldBetween(sys, t, P, Q) {
    var V = V3(), d = V.sub(Q, P), dd = V.dot(d, d);
    if (dd < 1e-9) return false;
    return (sys.bodies || []).some(function (b) {
      if (!b.radius || (b.kind !== 'planet' && b.kind !== 'moon' && b.kind !== 'star')) return false;
      var c = S().bodyPosition(b, sys, t);
      var s = Math.max(0, Math.min(1, V.dot(V.sub(c, P), d) / dd));
      var keep = 0.5 * Math.min(200, V.dist(P, c) - b.radius, V.dist(Q, c) - b.radius);
      return V.dist(c, V.addScaled(P, d, s)) < b.radius + keep - 0.5;
    });
  }
  var WATCH = [
    { id: 'visit', pri: 20,
      when: function (c) {
        var sp = c.sp;
        if ((sp.kind !== 'police' && sp.kind !== 'navy') || (sp._visits || 0) >= VISITS_MAX) return null;
        var V = V3(), best = null, bd = VISIT_KM;
        S().trafficAll(c.sys, c.t).forEach(function (st) {
          if (st.phase !== 'anchored' || !free(st) || (sp._seen && sp._seen[st.id])) return;
          var d = V.dist(st.pos, sp.live.pos);
          if (d < bd && d > VISIT_OFF_KM * 2 && !worldBetween(c.sys, c.t, sp.live.pos, st.pos)) { bd = d; best = st; }
        });
        return best;
      },
      act: function (c, st) {
        var sp = c.sp;
        (sp._seen = sp._seen || {})[st.id] = 1;
        sp._visits = (sp._visits || 0) + 1;
        sp.errand = { kind: 'visit', id: st.id, name: st.name, leave: null, until: c.t + 900 };
        return cap(nameOf(sp)) + (sp.kind === 'navy' ? ' falls off to look over ' : ' moves on to ') + nameOf(st);
      } },
    { id: 'beat', pri: 10,
      when: function (c) {
        var q = S().railState(c.sp, c.sys, c.t);
        return q && !worldBetween(c.sys, c.t, c.sp.live.pos, q.pos) ? q : null;
      },
      act: function (c) { c.sp.errand = { kind: 'beat' }; return cap(nameOf(c.sp)) + ' goes back to ' + (c.sp.kind === 'police' ? 'her beat' : 'her station'); } }
  ];

  function stopErrand(sp) {
    sp.errand = null;
    if (sp.mode === 'errand') { sp.mode = sp.kind === 'police' ? 'inspect' : 'shadow'; sp.modeSince = 0; sp.standoffKm = null; }
  }
  function watch(sys, G, t, L, hooks, think) {
    (sys.patrols || []).forEach(function (sp) {
      if (sp.errand && !sp.live) { sp.errand = null; sp._visits = 0; sp._seen = null; return; }
      if (!sp.live) return;
      if (!atEase(sys, G, sp)) { if (sp.errand) stopErrand(sp); return; }
      if (sp.mode === 'errand' && sp.errand) {
        /* A look takes DWELL_S once she is there; one she never reaches is
         * given up at `until`. */
        if (sp.errand.kind === 'visit') {
          var st = contact(sys, sp.errand.id, t);
          if (st && sp.errand.leave === null && V3().dist(st.pos, sp.live.pos) < VISIT_OFF_KM * 2) sp.errand.leave = t + DWELL_S * (0.7 + 0.6 * draw(G.seed, sp.id, 'dwell' + sp._visits));
          if (!st || t > sp.errand.until || (sp.errand.leave !== null && t > sp.errand.leave)) sp.errand.done = true;
        }
        if (think && sp.errand.kind === 'beat') {
          var home = S().railState(sp, sys, t);
          if (!home || worldBetween(sys, t, sp.live.pos, home.pos)) { stopErrand(sp); return; }
        }
        if (!sp.errand.done) return;
      } else {
        /* Done with you: a cop when she has read your papers, and a while
         * after, so that the one looking at you is seen to look. */
        if (!think || (sp.modeSince || 0) < 40 + 50 * draw(G.seed, sp.id, 'linger')) return;
        if (sp.kind === 'police' && sp.mode === 'inspect' && !sp.scanned) return;
      }
      var c = { sys: sys, G: G, t: t, sp: sp }, took = false;
      for (var i = 0; i < WATCH.length; i++) {
        var hit = WATCH[i].when(c);
        if (!hit) continue;
        var line = WATCH[i].act(c, hit);
        took = true;
        sp.mode = 'errand'; sp.modeSince = 0;
        sp.standoffKm = sp.errand.kind === 'visit' ? VISIT_OFF_KM : 0;
        if (line && hooks && hooks.say && t - L.sayAt >= SAY_EVERY_S && V3().dist(sp.live.pos, G.ship.pos) < 120) { L.sayAt = t; hooks.say(line, 5); }
        break;
      }
      /* Looked her over and no way home yet: back to keeping you company. */
      if (!took && sp.errand) stopErrand(sp);
    });
  }
  function contact(sys, id, t) {
    var list = S().trafficAll(sys, t);
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return free(list[i]) ? list[i] : null;
    return null;
  }
  /* Who she is flying at, for Sim.updateEncounters: null is you. */
  function focus(spec, sys, t) {
    var er = spec.errand;
    if (spec.mode !== 'errand' || !er || spec.hostileToPlayer || spec.target) return null;
    return er.kind === 'visit' ? contact(sys, er.id, t) : S().railState(spec, sys, t);
  }
  /* An attacker's way round whoever she is shooting at (Sim.steerNpc): a
   * velocity across the line between them. The plane is hers and the
   * direction turns over every so often, both off her id. */
  var WEAVE_KMS = 0.06;
  function weave(spec, bearing, ship, t) {
    var V = V3(), ai = spec._ai, nerve = ai && ai.dials ? ai.dials.nerve : 0.5;
    var n = drawDir('weave', spec.id, 'plane'), side = V.cross(n, bearing);
    if (V.len(side) < 0.05) side = V.cross(ship.up || { x: 0, y: 0, z: 1 }, bearing);
    if (V.len(side) < 1e-6) return V.zero();
    /* Long: her law answers in about fifty seconds (Sim.steerNpc, w), and a
     * quicker weave than that is averaged away before she has flown it. */
    var period = 240 + 160 * draw('weave', spec.id, 'period');
    return V.scale(V.norm(side), WEAVE_KMS * (0.4 + 0.6 * nerve) * Math.sin(t / period * Math.PI * 2));
  }
  /* The contacts panel's words for it (main.js drawEncounterPanel). */
  function words(spec) {
    var er = spec && spec.mode === 'errand' ? spec.errand : null;
    return !er ? null : er.kind === 'visit' ? 'looking over ' + nameOf(er) : spec.kind === 'police' ? 'on her beat' : 'on station';
  }

  var ShipLife = {
    RAIL: RAIL, WATCH: WATCH, NEAR_KM: NEAR_KM, FORGET_KM: FORGET_KM, THINK_S: THINK_S, CALM_DT: CALM_DT, SAY_EVERY_S: SAY_EVERY_S,
    SHIFT_KM: SHIFT_KM, TROUBLE_KM: TROUBLE_KM, VISIT_KM: VISIT_KM, VISIT_OFF_KM: VISIT_OFF_KM,
    draw: draw, free: free, overlay: overlay, update: update, focus: focus, weave: weave, words: words, atEase: atEase, worldBetween: worldBetween, _fly: fly
  };
  global.ShipLife = ShipLife;
  if (typeof module !== 'undefined' && module.exports) module.exports = ShipLife;
})(typeof window !== 'undefined' ? window : globalThis);
