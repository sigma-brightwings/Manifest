/* shippod.js - the pod a lost ship of yours leaves (2026-12-28, Follow me
 * stage 2).
 *
 * THE DESIGN (the owner's, 2026-12-23, spec section 8). A ship of yours
 * that is destroyed does not simply vanish with her people. She leaves ONE
 * pod with everyone who was aboard: her crew by name, her passengers by
 * number and by the passage contracts they travel on. What becomes of them
 * is one of three things, and each is something you can see happen:
 *
 *   - you fly to the pod and take them aboard, engine cold, as you would a
 *     hand adrift (outside.js): they are yours still;
 *   - nobody comes, and a tender from the nearest port with a hiring hall
 *     lands them there, paid to the day, where they are on the hiring list
 *     and can be signed again;
 *   - the pod is destroyed and they are names on a roll. That third end is
 *     the next task's: until it is built nothing aims at a pod, and a stray
 *     shot cannot end one (onHit below).
 *
 * WHAT IS BUILT HERE, AND WHAT CALLS IT. The record, the orbit it rides,
 * the live object in the sky, collecting it and the tender. Nothing in the
 * game calls `cast` yet: a follower still cannot be lost (the guard in
 * combat.js damageNpc stands until the task that lets her be hit). So this
 * module is whole and tested on its own before anything depends on it.
 *
 * TWO THINGS, KEPT APART.
 *   The RECORD, in G.pods, is the truth and is what is saved: plain JSON,
 *   who is aboard, an orbit and a clock. It exists at whatever star the
 *   ship was lost at, whether or not you are there.
 *   The SPEC is a ship in sys.patrols, made from the record while you are
 *   at that star and thrown away when you are not (sync). Being a ship in
 *   the patrols is what makes the pod lockable, listed in contacts, drawn
 *   and hittable with no new kind of nav target. It is never saved:
 *   sys.patrols is not, and a spec stored on a record would be a stale
 *   copy of the sky.
 *
 * WHY castAdrift IS NOT REUSED. outside.js already puts people in rescue
 * pods (one each) when your own ship strands them, and signs them straight
 * onto YOUR books as "adrift". A lost ship's people are not on your ship's
 * books and must not be put there by her loss: they come aboard only if
 * you go and get them. Their air does not run down either (a pod's never
 * has, outside.js stepAdrift), which is what lets a tender take hours.
 *
 * No draw is made in this file. When one is needed (which attackers turn
 * on a pod, the next task) it comes from WingFight.roll, a forked
 * substream of the system's seed, never the language's own generator.
 */
(function (global) {
  'use strict';

  /* How long the pod is drawn, km. Not a rule and not measured: it is the
   * size of a picture. 8 m, a boat for a small ship's company; the hulls
   * that can follow you run from 20 m up. */
  var POD_LEN_KM = 0.008;
  var BURN_EPS = 1e-9;               // any thrust at all counts (outside.js)

  function jot(G, kind, text, opts) {
    var J = global.Journal;
    if (J && G) J.add(G, kind, text, opts);
  }
  /* "A", "A and B", "A, B and C". */
  function namesOf(list) {
    var n = (list || []).map(function (p) { return p.name; });
    if (n.length <= 1) return n.join('');
    return n.slice(0, -1).join(', ') + ' and ' + n[n.length - 1];
  }
  function paxWord(n) { return n + (n === 1 ? ' passenger' : ' passengers'); }
  /* Who is aboard, for a line: "Ada and Bo, with 3 passengers", "Ada",
   * "3 passengers". */
  function whoWords(people, pax) {
    var who = namesOf(people);
    if (who && pax > 0) return who + ', with ' + paxWord(pax);
    return who || paxWord(pax);
  }
  function hereId(G) { return G && G.here ? G.here.id : null; }
  function byId(G, id) {
    var l = (G && G.pods) || [];
    for (var i = 0; i < l.length; i++) if (l[i] && l[i].id === id) return l[i];
    return null;
  }
  function aboard(pod) { return (pod.people || []).length + (pod.passengers || 0); }

  /* ---- where it is ------------------------------------------------------
   *
   * ON THE ORBIT SHE DIED ON, closed form. The record holds the body whose
   * pull governed there and the elements of the conic through her position
   * and velocity at that instant (Fleet.holdOrbit, the one rule a fleet
   * order's "come to where I am" already uses), and its place at any time
   * is Kepler.state on those elements added to where that body is, as
   * sim.js evaluates a meeting point. So a pod left behind is where it
   * should be when you come back, at any warp, and a save holds elements
   * and not a position that has gone stale by the time it is loaded.
   *
   * NOT A FIXED OFFSET FROM THE BODY, which this stage's plan first wrote.
   * The ship, her killer and you are all moving at orbital speed past any
   * such point, kilometres a second: a pod pinned to it would be out of the
   * killer's gun range and out of your reach within seconds, and neither
   * the hunt nor the rescue could happen. It has to keep the velocity she
   * had.
   *
   * AND NOT COASTING IN A STRAIGHT LINE from that position and velocity,
   * which is what outside.js does for a hand adrift over twelve hours and
   * says of itself that it will not do for longer: a straight line off an
   * orbit drifts millions of km in a month, and a pod may wait that long
   * at a star with no port. */
  function state(pod, sys, t) {
    var K = global.Kepler, S = global.Sim, V = global.V;
    var host = sys && sys.byId ? sys.byId[pod.host] : null;
    if (!host && sys) host = sys.root;
    if (!host || !K || !S || !V) return null;
    var rel = K.state(pod.el, host.mu, t), hs = S.bodyState(host, sys, t);
    return { pos: V.add(hs.pos, rel.pos), vel: V.add(hs.vel, rel.vel) };
  }

  /* THE ELEMENTS, TRIMMED TO THE PLACE (2026-12-28). Elements made from a
   * position and velocity do not give that position back exactly when the
   * orbit is very nearly round: where along it she is comes out of angles
   * that lose half their digits there. Near a world it is nothing (under
   * a centimetre at three radii). Measured 5 AU from a star on an orbit
   * 1.3e-10 eccentric: 5.6 km and 11.1 km from where she was, in two
   * runs. That is a pod appearing kilometres from the ship it came out
   * of. The error is almost all along the track, so the epoch anomaly is
   * moved by the time it takes to cover it; two steps leave 0.10 km
   * (measured, the same two cases), which is the part not along the
   * track. Done here and not in Fleet.holdOrbit, whose other caller (a
   * fleet order to come to you) parks its ship 5 km astern on purpose and
   * is left exactly as it was. */
  function trim(el, host, sys, at, t) {
    var K = global.Kepler, S = global.Sim, V = global.V;
    for (var k = 0; k < 2; k++) {
      var rel = K.state(el, host.mu, t), sp = V.len(rel.vel);
      if (!(sp > 1e-12)) return el;
      var along = V.dot(V.sub(at.pos, V.add(S.bodyState(host, sys, t).pos, rel.pos)), rel.vel) / sp;
      el.m0 += K.meanMotion(el.a, host.mu) * along / sp;
    }
    return el;
  }

  /* ---- the port, and the tender's hour ----------------------------------
   *
   * THE PORT is the nearest in this system that has a hiring hall: not
   * dark, and with a market, because Crew.forHire answers nobody for a
   * port without one and people landed there would be on no list. Nearest
   * by straight distance from `pos` at `t`. None, and the answer is null:
   * no tender comes (the existing rescue refuses the same way, "nothing in
   * this system can reach you"), the pod's call says so, and its people
   * wait for you. A tender from another star belongs with the stage that
   * builds the route across the stars. */
  function portFor(sys, pos, t) {
    var S = global.Sim, V = global.V, best = null, bestD = Infinity;
    ((sys && sys.ports) || []).forEach(function (p) {
      if (!p || p.dark || !p.market) return;
      var d = V.dist(S.bodyState(p, sys, t).pos, pos);
      if (d < bestD) { bestD = d; best = p; }
    });
    return best;
  }
  /* COMPUTED, NOT CHOSEN: the scramble the rescue service already takes
   * (Combat.RESCUE_SCRAMBLE) and a Samaritan's crossing out and back over
   * the distance from that port to the pod, by the fleet's own arithmetic
   * for a crossing (Fleet.legTimes; an unfitted, empty Samaritan with no
   * pilot named flies at the base throttle). Null with no port. */
  function tenderSeconds(sys, pod, t) {
    var C = global.Combat, F = global.Fleet, S = global.Sim, V = global.V;
    var port = pod && pod.port && sys && sys.byId ? sys.byId[pod.port] : null;
    if (!port || port.dark || !port.market) return null;
    var st = state(pod, sys, t);
    if (!st) return null;
    var dist = V.dist(S.bodyState(port, sys, t).pos, st.pos);
    return C.RESCUE_SCRAMBLE + 2 * F.legTimes({ hullId: 'samaritan', fit: {}, cargo: {} }, dist).cruise;
  }

  function spanWords(s) {
    var m = Math.max(1, Math.round(s / 60));
    if (m < 60) return m + ' min';
    var h = Math.floor(m / 60);
    if (h < 48) return h + ' h ' + (m % 60) + ' min';
    return Math.floor(h / 24) + ' d ' + (h % 24) + ' h';
  }
  /* What the contacts list says of a pod, where a follower's row says "on
   * your wing": how many are in it and when the tender is due, or that
   * none is coming and why. On the screen for as long as it is true, not
   * only in a radio call that has scrolled away. */
  function rowWords(pod, t) {
    var n = aboard(pod) + ' aboard  \u00b7  ';
    if (pod.tenderAt === null || pod.tenderAt === undefined) return n + 'no tender: no port in this system';
    return n + (t >= pod.tenderAt ? 'tender due' : 'tender in ' + spanWords(pod.tenderAt - t));
  }

  /* ---- the record ---------------------------------------------------------
   *
   * { id: 'pod|' + rec.id, ship, reg, hullId, star, host, el, t0, hullHp,
   *   people: [person], passengers: n, passages: [mission], wagesTo,
   *   by: { id, name, kind } | null, hunter: id | null, fireAt: t | null,
   *   port: id | null, portName, tenderAt: t | null, called: false }
   *
   * `people` are Crew.carry copies: the whole person, wage and all, and
   * nothing of where they were. `passengers` is a count because the game
   * has no names for passengers; `passages` are the contracts they travel
   * on, taken off your books (Missions.takePassages), while freight she
   * carried passes to you as a debt, by the rule already written for your
   * own lost hull. `hunter`, `fireAt` and `called` are the next task's (a
   * killer that turns on the pod, and the pod's last call); they are here
   * so the record has one shape from the first save that holds one.
   *
   * `at` is { pos, vel }: where she was and how she was moving. `by` is
   * the ship that destroyed her, or null. Wages are settled to this moment
   * and the day they are paid to is kept (`wagesTo`), so whoever ends up
   * paying them next pays from there. It makes one radio call and one line
   * in the log. It does NOT touch your own ship's crew. */
  function cast(G, sys, rec, at, by, t, hooks) {
    var Crew = global.Crew, F = global.Fleet, M = global.Missions, C = global.Combat;
    if (!G || !sys || !rec || !at) return null;
    /* Whoever is down at an outpost of yours was not aboard. */
    var people = (rec.crew || []).filter(function (p) { return p && p.out !== 'outpost'; })
                                 .map(function (p) { return Crew && Crew.carry ? Crew.carry(p) : { id: p.id, name: p.name, role: p.role, rating: p.rating }; });
    var passages = M && M.takePassages ? M.takePassages(G, rec.id) : [];
    var paid = F.settleWages(G, people, rec.wagesTo, t);
    var orbit = F.holdOrbit(sys, at.pos, at.vel, t);
    trim(orbit.el, orbit.body, sys, at, t);
    var pod = {
      id: 'pod|' + rec.id, ship: rec.name, reg: rec.reg || null, hullId: rec.hullId,
      star: hereId(G), host: orbit.host, el: orbit.el, t0: t,
      hullHp: (C && C.NPC_HULL && C.NPC_HULL.escape_pod) || 30,
      people: people, passengers: rec.passengers || 0, passages: passages, wagesTo: paid.paidTo,
      by: by ? { id: by.id, name: by.name || 'a ship', kind: by.kind || null } : null,
      hunter: null, fireAt: null,
      port: null, portName: null, tenderAt: null, called: false
    };
    var port = portFor(sys, at.pos, t);
    if (port) {
      pod.port = port.id; pod.portName = port.name;
      pod.tenderAt = t + tenderSeconds(sys, pod, t);
    }
    (G.pods = G.pods || []).push(pod);
    var line = rec.name + "'s pod is away: " + whoWords(people, pod.passengers) + '. ' +
               (port ? 'Beacon lit.' : 'No port in this system: no tender will come.');
    if (hooks && hooks.say) hooks.say(line, 9);
    if (hooks && hooks.sound) hooks.sound('alarm');
    jot(G, 'crew', line, { t: t });
    return pod;
  }

  /* Out of the book, and its ship out of the sky you are in. */
  function remove(G, pod) {
    var l = (G && G.pods) || [], i = l.indexOf(pod);
    if (i >= 0) l.splice(i, 1);
    var sys = G && G.sys, sp = sys ? specOf(sys, pod) : null;
    if (sp) dropSpec(sys, sp);
  }

  /* ---- the live object --------------------------------------------------- */
  function specOf(sys, pod) {
    var ps = (sys && sys.patrols) || [];
    for (var i = 0; i < ps.length; i++) if (ps[i].pod && ps[i].id === pod.id) return ps[i];
    return null;
  }
  function dropSpec(sys, spec) {
    var ps = sys.patrols || [], i = ps.indexOf(spec);
    if (i >= 0) ps.splice(i, 1);
    spec.live = null;
    sys._ships = null;
  }
  /* A ship in the patrols, shaped as wing.js shapes a follower: no rail
   * (`lifted`), and a live state carrying everything the renderer, the
   * contacts list and the target panel read off a ship, because nothing
   * decorates a ship that is already live (sim.js patrolState). Class
   * `escape_pod` is a row in combat's tables (hull points, no shield,
   * unarmed, no cooling) and in the renderer's hull assignments; size
   * letter `s` because the pod model is the small one. `throttle: 0`:
   * no plume. It carries your colour: it is one of yours. */
  function makeSpec(pod, st) {
    var C = global.Combat, V = global.V;
    var max = (C && C.NPC_HULL && C.NPC_HULL.escape_pod) || 30;
    var fwd = { x: 1, y: 0, z: 0 }, up = { x: 0, y: 0, z: 1 };
    var spec = {
      id: pod.id, kind: 'pod', pod: true, owned: true,
      cls: 'escape_pod', className: 'Escape pod', sizeLetter: 's', size: POD_LEN_KM,
      name: pod.ship + ' pod', reg: pod.reg || undefined,
      color: '#ffd27f', faction: null,
      hullHp: Math.min(max, typeof pod.hullHp === 'number' ? pod.hullHp : max), hullMax: max,
      shieldMax: 0, shieldHp: 0,
      rail: { type: 'lifted' }, mode: 'adrift', modeSince: 0,
      live: { pos: V.clone(st.pos), vel: V.clone(st.vel), fwd: fwd, up: up, right: V.cross(fwd, up), phase: 'live', throttle: 0 }
    };
    var L = spec.live;
    L.spec = spec; L.kind = 'pod'; L.id = spec.id; L.name = spec.name; L.cls = spec.cls;
    L.className = spec.className; L.size = spec.size; L.sizeLetter = spec.sizeLetter;
    L.color = spec.color; L.faction = null; L.mode = 'adrift'; L.owned = true; L.hostile = false;
    if (spec.reg) L.reg = spec.reg;
    return spec;
  }

  /* ONCE A FRAME, straight after Wing.sync and before Sim steps the sky
   * (main.js). First it takes out every pod's ship that should not be
   * there: one whose record is gone (collected, landed, a career swapped
   * under it), or is at another star, or which has no `live`. That last is
   * a jump: Sim.sleepAll nulls `live` on every patrol, and a spec left
   * like that would otherwise sit beside the new one under the same id
   * (wing.js has the same rule for a follower). Then every pod at this
   * star with no ship in the sky gets one, and each is put where its orbit
   * says it is now. Sim does not step a pod (updateEncounters passes it
   * by), so this is the only thing that moves one. The spec's hull points
   * are the live figure while it flies and are written back to the record
   * here, as a follower's are, so a save holds them.
   *
   * It returns the lines to be said, as Wing.sync does. None yet: the
   * next task's hunt is kept or dropped here and says so. */
  function sync(G, sys, t, hooks) {
    var lines = [];
    if (!G || !sys || !G.ship || !G.ship.pos) return lines;
    var here = hereId(G), pods = G.pods || [], ps = sys.patrols || [];
    for (var o = ps.length - 1; o >= 0; o--) {
      if (!ps[o].pod) continue;
      var rec = byId(G, ps[o].id);
      if (!rec || rec.star !== here || !ps[o].live) dropSpec(sys, ps[o]);
    }
    for (var i = 0; i < pods.length; i++) {
      var pod = pods[i];
      if (!pod || pod.star !== here) continue;
      var st = state(pod, sys, t);
      if (!st) continue;
      var spec = specOf(sys, pod);
      if (!spec) {
        spec = makeSpec(pod, st);
        (sys.patrols = sys.patrols || []).push(spec);
        sys._ships = null;
      } else {
        spec.live.pos = st.pos; spec.live.vel = st.vel;
        pod.hullHp = spec.hullHp;
      }
    }
    return lines;
  }

  /* HIT BY A SHIP THAT IS NOT YOU (combat.js damageNpcBy, which has taken
   * the points off the spec and marked who and when; your own weapons do
   * nothing to a pod at all). A pod runs none of a ship's answers: no
   * heat, no turning on whoever fired, no drive to lose, no surrender, no
   * wreck. In this task nothing aims at a pod, so the only shot that can
   * arrive is a stray one, and a stray shot does not end it: the hull is
   * held at 1 or more. The next task replaces the hold with the pod's last
   * call and its destruction. */
  function onHit(sys, G, spec, by, t, hooks) {
    if (!spec) return;
    if (!(spec.hullHp >= 1)) spec.hullHp = 1;
    var pod = byId(G, spec.id);
    if (pod) pod.hullHp = spec.hullHp;
  }

  /* ---- collecting it ------------------------------------------------------
   *
   * FLYING TO IT IS COLLECTING IT, by the rule a person adrift is collected
   * (outside.js step): inside Outside.PICKUP_KM, engine cold, neither
   * docked nor landed, the clock running. No button. And only when
   * somebody can come aboard: it has crew in it, or passengers you have
   * seats for. A pod holding only passengers you cannot seat is left
   * alone, so its line is not said again every frame you sit beside it. */
  function canBoard(G, pod) {
    var C = global.Combat, free = C && C.seatsFree ? C.seatsFree(G.ship) : 0;
    if ((pod.people || []).length) return true;
    if (!(pod.passengers > 0) || !(free > 0)) return false;
    var under = 0, fits = false;
    (pod.passages || []).forEach(function (m) { under += m.souls || 0; if ((m.souls || 0) <= free) fits = true; });
    return fits || pod.passengers > under;
  }
  function step(G, sys, t, hooks) {
    var lines = [], s = G && G.ship, V = global.V, Out = global.Outside;
    if (!s || !sys || !s.pos || G.paused || s.docked || s.landed) return lines;
    if (V && s.thrust && V.len(s.thrust) > BURN_EPS) return lines;
    var reach = Out && Out.PICKUP_KM ? Out.PICKUP_KM : 0.35, here = hereId(G), pods = (G.pods || []).slice();
    for (var i = 0; i < pods.length; i++) {
      var pod = pods[i];
      if (!pod || pod.star !== here || !canBoard(G, pod)) continue;
      var st = state(pod, sys, t);
      if (st && V.dist(st.pos, s.pos) <= reach) lines.push(recover(G, pod, t, hooks));
    }
    return lines;
  }

  /* Everyone who can come aboard does. Crew first: they are yours still,
   * paid to this moment and put back on your books by the one function
   * that never makes a second copy of a hand (Outside.bringIn). Then the
   * passengers, a whole contract at a time while you have the seats for
   * it, as every other path that boards a passenger asks seatsFree: the
   * contract comes back onto your books with no carrier, yours to finish.
   * Passengers under no contract come as far as the seats go. If everyone
   * came, the pod is done. If not, it stays, with no crew in it, and the
   * line says who waits and for what. */
  function recover(G, pod, t, hooks) {
    var F = global.Fleet, C = global.Combat, Out = global.Outside, s = G.ship;
    var paid = F.settleWages(G, pod.people, pod.wagesTo, t);
    pod.wagesTo = paid.paidTo;
    var came = pod.people || [], pax = 0;
    came.forEach(function (p) {
      if (Out && Out.bringIn) Out.bringIn(s, p);
      else (s.crew = (s.crew || []).slice()).push(p);
    });
    pod.people = [];
    var left = [], under = 0;
    (pod.passages || []).forEach(function (m) {
      var n = m.souls || 0;
      if (C.seatsFree(s) >= n) {
        s.passengers = (s.passengers || 0) + n; pod.passengers -= n; pax += n;
        m.carrier = null;
        (G.missions = G.missions || []).push(m);
      } else { left.push(m); under += n; }
    });
    pod.passages = left;
    var loose = Math.max(0, Math.min((pod.passengers || 0) - under, C.seatsFree(s)));
    if (loose > 0) { s.passengers = (s.passengers || 0) + loose; pod.passengers -= loose; pax += loose; }
    pod.passengers = Math.max(0, pod.passengers || 0);
    var line = '';
    if (came.length || pax) {
      var who = whoWords(came, pax);
      line = 'Taken aboard from ' + pod.ship + "'s pod: " + who + '.';
      jot(G, 'rescue', 'Took ' + who + ' aboard from ' + pod.ship + "'s pod", { t: t });
    }
    if (pod.passengers > 0) {
      line += (line ? ' ' : '') + 'No seats for ' + pod.passengers + ' of ' + pod.ship + "'s passengers: " +
              (pod.tenderAt === null || pod.tenderAt === undefined ? 'no tender will come here; come back with seats.'
                                                                    : 'they wait in the pod for the tender.');
    } else remove(G, pod);
    if (line && hooks && hooks.say) hooks.say(line, 8);
    return line;
  }

  /* ---- nobody collects it: the tender ------------------------------------
   *
   * ON THE CLOCK, wherever you are (main.js, beside Fleet.tick). It does
   * not run every frame: cruise returns from the frame before it, as it
   * does before Fleet.tick, so after a crossing it catches up. A pod whose
   * hour has passed is therefore landed AS OF THAT HOUR, not as of the
   * tick: its people are paid to the day the tender landed them, not to
   * the day you came out of cruise. A pod with no tender is never
   * landed. */
  function tick(G, t, hooks) {
    var lines = [], pods = ((G && G.pods) || []).slice();
    for (var i = 0; i < pods.length; i++) {
      var pod = pods[i];
      if (!pod || pod.tenderAt === null || pod.tenderAt === undefined || t < pod.tenderAt) continue;
      var line = land(G, pod, pod.tenderAt, hooks);
      if (line) lines.push(line);
    }
    return lines;
  }
  /* LANDED. Paid to `at`; each person on that port's list (G.ashore, read
   * by Crew.forHire; they keep their `handsTaken` mark, so the hall does
   * not also offer the stranger they were hired as); each passage ended
   * with no fee and no penalty (Missions.endQuietly: the design grants
   * that when a pod is destroyed and is silent on passengers landed alive
   * somewhere that is not where they were going; they did not arrive, so
   * no fee, and you did not lose them, so no penalty). One line in the
   * log, dated the hour it happened, and said aloud only if you are at
   * that star to hear it. */
  function land(G, pod, at, hooks) {
    var F = global.Fleet, M = global.Missions;
    var paid = F.settleWages(G, pod.people, pod.wagesTo, at);
    pod.wagesTo = paid.paidTo;
    var where = pod.portName || 'the nearest port';
    (pod.people || []).forEach(function (p) {
      (G.ashore = G.ashore || []).push({ person: p, port: pod.port, star: pod.star, t: at });
    });
    (pod.passages || []).forEach(function (m) {
      var words = 'Passage ended: ' + paxWord(m.souls || 0) + ' from the ' + pod.ship + ' landed at ' + where + ' by a tender. No fee, no penalty.';
      if (M && M.endQuietly) M.endQuietly(G, m, words);
    });
    var line = (pod.people || []).length
      ? 'A tender landed ' + pod.ship + "'s people at " + where + ': ' + namesOf(pod.people) +
        '. Paid to the day; they are on the hiring list there.'
      : 'A tender landed ' + pod.ship + "'s " + paxWord(pod.passengers || 0) + ' at ' + where + '.';
    jot(G, 'crew', line, { t: at, at: where });
    remove(G, pod);
    if (hooks && hooks.say && pod.star === hereId(G)) hooks.say(line, 9);
    return line;
  }

  var ShipPod = {
    POD_LEN_KM: POD_LEN_KM,
    cast: cast, remove: remove, byId: byId, state: state,
    portFor: portFor, tenderSeconds: tenderSeconds, rowWords: rowWords,
    specOf: specOf, sync: sync, onHit: onHit,
    step: step, recover: recover, tick: tick, land: land
  };

  global.ShipPod = ShipPod;
  if (typeof module !== 'undefined' && module.exports) module.exports = ShipPod;
})(typeof window !== 'undefined' ? window : globalThis);
