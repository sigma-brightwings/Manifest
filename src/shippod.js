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
 *   - the pod is destroyed and they are names on a roll. As first built
 *     (the task before) nothing aimed at a pod and a stray shot could not
 *     end one. Now some of the ships that came to kill turn on it (THE
 *     POD UNDER FIRE, below), it can be destroyed, and you can save it
 *     three ways: reach it, kill its hunter, or draw the hunter's fire.
 *
 * WHAT IS BUILT HERE, AND WHAT CALLS IT. The record, the orbit it rides,
 * the live object in the sky, collecting it, the tender, the hunt and the
 * roll of the lost. Nothing in the game calls `cast` yet: a follower still
 * cannot be lost (the guard in combat.js damageNpc stands until the task
 * that lets her be hit). So this module is whole and tested on its own
 * before anything depends on it.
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
 * ONE DRAW IS MADE IN THIS FILE, and it is seeded: whether a killer that
 * came to kill turns on the pod (turnsOn). It comes from WingFight.roll,
 * a forked substream of the system's seed, never the language's own
 * generator, and a test reads this file to see that.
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
    var n = folk(list).map(function (p) { return p.name; });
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
  /* A RECORD IS READ AS WHAT IT HOLDS, NOT AS WHAT IT SHOULD (2026-12-28,
   * the review of the finished stage). G.pods comes out of a save, and a
   * save is a file anyone can have edited or half written. The review
   * loaded pods whose people were a string, whose passages held a null
   * and whose orbit was missing: each threw inside the frame, every
   * frame, and one landed the same two people again each frame until the
   * save was fifteen times its size. Save.restore now drops or mends such
   * a record (save.js); these are the second line, so that a reader given
   * one anyway answers as if the bad part were not there:
   *   folk      only entries that are a person with a name;
   *   passagesOf only entries that are a contract;
   *   pax       a whole number of passengers, none if it is not one;
   *   okEl      an orbit Kepler.state can ride: six finite numbers, a
   *             size above nothing, closed (kepler.js carries no other). */
  function fin(x) { return typeof x === 'number' && isFinite(x); }
  function folk(list) {
    return Array.isArray(list) ? list.filter(function (p) { return p && typeof p === 'object' && typeof p.name === 'string'; }) : [];
  }
  function passagesOf(pod) {
    return pod && Array.isArray(pod.passages) ? pod.passages.filter(function (m) { return m && typeof m === 'object'; }) : [];
  }
  function soulsOf(m) { return fin(m.souls) && m.souls > 0 ? Math.floor(m.souls) : 0; }
  function pax(pod) { return pod && fin(pod.passengers) && pod.passengers > 0 ? Math.floor(pod.passengers) : 0; }
  function okEl(el) {
    return !!el && typeof el === 'object' && fin(el.a) && el.a > 0 && fin(el.e) && el.e >= 0 && el.e < 1 &&
           fin(el.inc) && fin(el.lan) && fin(el.argp) && fin(el.m0);
  }
  function aboard(pod) { return folk(pod.people).length + pax(pod); }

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
  function hostOf(pod, sys) {
    var host = sys && sys.byId ? sys.byId[pod.host] : null;
    if (!host && sys) host = sys.root;
    return host || null;
  }
  function state(pod, sys, t) {
    var K = global.Kepler, S = global.Sim, V = global.V;
    if (!pod || typeof pod !== 'object' || !K || !S || !V || !fin(t)) return null;
    var host = hostOf(pod, sys);
    if (!host) return null;
    var fr = freeOf(pod), rel = null;
    if (fr && t >= fr.until) { settle(pod, sys, host, fr); fr = null; host = hostOf(pod, sys); }
    if (fr) rel = conic(fr.r, fr.v, host.mu, t - fr.t0);
    if (!rel) {
      if (!okEl(pod.el)) return null;
      rel = K.state(pod.el, host.mu, t);
    }
    var hs = S.bodyState(host, sys, t);
    return { pos: V.add(hs.pos, rel.pos), vel: V.add(hs.vel, rel.vel) };
  }

  /* ---- A PATH THAT IS NOT AN ORBIT SHE COULD KEEP (2026-12-28) -----------
   *
   * WHAT THE REVIEW OF THE FINISHED STAGE FOUND. The paragraph above says
   * the pod has to keep the velocity she had, and it did only when she
   * died on an orbit Fleet.holdOrbit calls one she can hold. Escaping, at
   * 0.95 eccentric or more, with a periapsis under the safe floor or an
   * apoapsis outside the body's reach, holdOrbit hands back a ROUND orbit
   * at that height, which is right for a ship told to come and wait and
   * wrong for a pod: it started where she died and left at the difference
   * between her velocity and a round orbit's. Measured by the review,
   * three radii from the home port's world: at 1.45 times circular speed
   * (just past escape, an ordinary arrival or departure pass) 3.5 km/s
   * and 35 km away after ten seconds; at twice, 6.8 km/s and 68 km; at
   * five times, 26 km/s and 261 km. The pod announced as away was gone
   * from beside you in seconds, and its hunter with it.
   *
   * WHAT IS DONE, AND WHICH OF THE TWO WAYS. kepler.js cannot carry such
   * a path: its state() is closed orbits only, by design and by its own
   * header (0 <= e < 1). So the pod is not given elements for it. It
   * COASTS FROM HER POSITION AND VELOCITY under the pull of the body that
   * governed there, and is SETTLED LATER on an orbit it can keep. The
   * coast is the true two-body path in closed form (`conic`, below: the
   * universal-variable form of Kepler's equation, one formula for an
   * ellipse, a parabola and a hyperbola), not a straight line: a straight
   * line beside a world falls behind a ship that is falling round it by
   * metres a second each second, and the header's reason for not
   * coasting straight stands. Nothing is integrated: the place at any
   * time is a pure function of the record and the clock, as an orbit's
   * is, so warp and a save leave it where it should be.
   *
   * THE RECORD carries `free: { r, v, t0, until }`: her position and
   * velocity relative to that body at the instant `t0`, and the hour the
   * coast ends. `el` is still there and is still the round orbit, so a
   * record whose `free` is missing or damaged has a place (the place it
   * had before this), and the save's shape only grew.
   *
   * WHEN IT IS SETTLED (`until`, decided once in `cast` and saved). At
   * the first of three things, none of them a number chosen here:
   *   - it would pass under the body's safe floor (holdOrbit's own floor,
   *     handed back by it): a pod is not flown through the ground;
   *   - it would leave the body's reach (holdOrbit's own reach): beyond
   *     it another body's pull governs and this path is not its path;
   *   - twelve hours, the candle outside.js burns for a hand adrift
   *     (Outside.O2_SECONDS), which is how long that file lets anything
   *     coast before it says it will not for longer.
   * The path is looked along at one sample a minute of those twelve
   * hours and the crossing found to the second between two samples.
   * Settling is Fleet.holdOrbit again, asked at the place and velocity
   * the path has reached: if that is an orbit it can keep (about the body
   * it has drifted into the reach of, often) it keeps its velocity, and
   * otherwise it takes the round one there. That step can change its
   * velocity; it happens hours after the loss and not beside you in the
   * fight. A ship lost on or under the floor has no path to keep and
   * takes the round orbit at once, as before. */
  var COAST_SAMPLES = 720;             // one a minute of Outside.O2_SECONDS
  function vec(v) { return !!v && typeof v === 'object' && fin(v.x) && fin(v.y) && fin(v.z); }
  function freeOf(pod) {
    var f = pod && pod.free;
    if (!f || typeof f !== 'object' || !vec(f.r) || !vec(f.v) || !fin(f.t0) || !fin(f.until)) return null;
    if (!(f.r.x * f.r.x + f.r.y * f.r.y + f.r.z * f.r.z > 0)) return null;
    return f;
  }
  /* Stumpff's two functions, with their series where the closed forms
   * lose their digits. */
  function stC(z) {
    if (z > 1e-6) return (1 - Math.cos(Math.sqrt(z))) / z;
    if (z < -1e-6) return (Math.cosh(Math.sqrt(-z)) - 1) / -z;
    return 0.5 - z / 24 + z * z / 720;
  }
  function stS(z) {
    var q;
    if (z > 1e-6) { q = Math.sqrt(z); return (q - Math.sin(q)) / (q * q * q); }
    if (z < -1e-6) { q = Math.sqrt(-z); return (Math.sinh(q) - q) / (q * q * q); }
    return 1 / 6 - z / 120 + z * z / 5040;
  }
  /* Where a body at `r0` moving at `v0` about a mass `mu` is `dt` seconds
   * on, { pos, vel } relative to that mass, on any conic. The equation
   * for the universal anomaly rises all the way (its slope is the
   * distance, which is never negative), so it is bracketed and then
   * solved by Newton's step kept inside the bracket: it cannot run away
   * near a parabola as an unguarded step does. Null if the numbers are
   * not ones it can use. */
  function conic(r0, v0, mu, dt) {
    var V = global.V;
    if (!vec(r0) || !vec(v0) || !(mu > 0) || !fin(dt)) return null;
    var rn = V.len(r0);
    if (!(rn > 0)) return null;
    if (dt === 0) return { pos: V.clone(r0), vel: V.clone(v0) };
    var sm = Math.sqrt(mu), vr = V.dot(r0, v0) / rn, alpha = 2 / rn - V.dot(v0, v0) / mu;
    function F(x) {
      var z = alpha * x * x;
      return rn * vr / sm * x * x * stC(z) + (1 - alpha * rn) * x * x * x * stS(z) + rn * x - sm * dt;
    }
    var sgn = dt > 0 ? 1 : -1, lo = 0, hi = sgn * sm * Math.abs(dt) / rn, n = 0;
    while (sgn * F(hi) < 0 && n++ < 200) { lo = hi; hi *= 2; }
    if (!fin(F(hi)) || n >= 200) return null;
    if (sgn < 0) { var sw = lo; lo = hi; hi = sw; }
    var x = (lo + hi) / 2;
    for (var i = 0; i < 100; i++) {
      var z = alpha * x * x, f = F(x);
      if (f > 0) hi = x; else lo = x;
      var slope = rn * vr / sm * x * (1 - z * stS(z)) + (1 - alpha * rn) * x * x * stC(z) + rn;
      var nx = slope > 0 ? x - f / slope : NaN;
      if (!(nx > lo && nx < hi)) nx = (lo + hi) / 2;
      if (Math.abs(nx - x) <= 1e-14 * Math.max(1, Math.abs(x))) { x = nx; break; }
      x = nx;
    }
    var zz = alpha * x * x, c = stC(zz), sS = stS(zz);
    var fg = 1 - x * x / rn * c, gg = dt - x * x * x / sm * sS;
    var pos = V.add(V.scale(r0, fg), V.scale(v0, gg)), r = V.len(pos);
    if (!(r > 0) || !fin(r)) return null;
    var fd = sm / (r * rn) * (alpha * x * x * x * sS - x), gd = 1 - x * x / r * c;
    var vel = V.add(V.scale(r0, fd), V.scale(v0, gd));
    return vec(pos) && vec(vel) ? { pos: pos, vel: vel } : null;
  }
  /* The `free` of a pod cast at `at` when holdOrbit did not keep her
   * conic, or null when there is no path to keep. */
  function freePath(sys, orbit, at, t) {
    var S = global.Sim, V = global.V, Out = global.Outside, host = orbit.body;
    var hs = S.bodyState(host, sys, t), r = V.sub(at.pos, hs.pos), v = V.sub(at.vel, hs.vel);
    var floor = orbit.floor, reach = orbit.reach;
    if (!vec(r) || !vec(v) || !(V.len(r) > floor)) return null;
    var span = Out && Out.O2_SECONDS > 0 ? Out.O2_SECONDS : 12 * 3600, step = span / COAST_SAMPLES;
    function outside(dt) {
      var st = conic(r, v, host.mu, dt), d = st ? V.len(st.pos) : NaN;
      return !st || !(d > floor) || (reach > 0 && d > reach);
    }
    var until = span;
    for (var k = 1; k <= COAST_SAMPLES; k++) {
      if (!outside(k * step)) continue;
      var a = (k - 1) * step, b = k * step;
      while (b - a > 1) { var m = (a + b) / 2; if (outside(m)) b = m; else a = m; }
      until = a;
      break;
    }
    if (!(until > 0)) return null;
    return { r: { x: r.x, y: r.y, z: r.z }, v: { x: v.x, y: v.y, z: v.z }, t0: t, until: t + until };
  }
  /* The coast is over: the record is given the orbit Fleet.holdOrbit
   * finds for where the path had taken it, and `free` is gone. If that
   * cannot be worked out the round orbit it has carried all along
   * stands. */
  function settle(pod, sys, host, fr) {
    var S = global.Sim, V = global.V, F = global.Fleet;
    delete pod.free;
    var rel = conic(fr.r, fr.v, host.mu, fr.until - fr.t0);
    if (!rel || !F || !F.holdOrbit) return;
    var hs = S.bodyState(host, sys, fr.until);
    var at = { pos: V.add(hs.pos, rel.pos), vel: V.add(hs.vel, rel.vel) };
    var o = F.holdOrbit(sys, at.pos, at.vel, fr.until);
    if (!o || !o.body || !okEl(o.el)) return;
    trim(o.el, o.body, sys, at, fr.until);
    if (!okEl(o.el)) return;
    pod.host = o.host; pod.el = o.el;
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
  /* AND AN ORBIT ROUNDER THAN ITS ELEMENTS CAN SAY IS TAKEN AS ROUND
   * (2026-12-28, found by the line-up measurement below). Under 1e-9
   * eccentric, kepler.js gives an orbit no periapsis to measure from
   * (argp 0) but keeps the eccentricity it found, so the ellipse it
   * hands back is the right shape turned the wrong way: out by up to
   * twice a times e in height, which the trim along the track cannot
   * reach. Measured 5 AU out: 7 of 120 casts were on such an orbit and
   * their pods came out 0.14 to 1.38 km from the ship. Such an orbit is
   * made exactly round at her height here (her speed differs from that
   * orbit's by under a part in a thousand million), the epoch moved to
   * the new period, and the trim then does the rest. */
  var ROUND_E = 1e-9;                  // kepler.js elementsFromState's own line for "has a periapsis"
  function trim(el, host, sys, at, t) {
    var K = global.Kepler, S = global.Sim, V = global.V;
    if (!(el.e > ROUND_E)) {
      var r0 = V.dist(at.pos, S.bodyState(host, sys, t).pos);
      if (r0 > 0) {
        var mNow = el.m0 + K.meanMotion(el.a, host.mu) * t;
        el.e = 0; el.a = r0;
        el.m0 = mNow - K.meanMotion(el.a, host.mu) * t;
      }
    }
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
    if (!fin(pod.tenderAt)) return n + 'no tender: no port in this system';
    return n + (t >= pod.tenderAt ? 'tender due' : 'tender in ' + spanWords(pod.tenderAt - t));
  }

  /* ---- the record ---------------------------------------------------------
   *
   * { id: 'pod|' + rec.id, ship, reg, hullId, star, host, el, t0, hullHp,
   *   free: { r, v, t0, until } (only on a path that is not an orbit she
   *   could keep: A PATH THAT IS NOT AN ORBIT, above),
   *   people: [person], passengers: n, passages: [mission], wagesTo,
   *   by: { id, name, kind } | null, hunter: id | null, fireAt: t | null,
   *   port: id | null, portName, tenderAt: t | null, called: false }
   *
   * `people` are Crew.carry copies: the whole person, wage and all, and
   * nothing of where they were. `passengers` is a count because the game
   * has no names for passengers; `passages` are the contracts they travel
   * on, taken off your books (Missions.takePassages), while freight she
   * carried passes to you as a debt, by the rule already written for your
   * own lost hull. `hunter` and `fireAt` are the hunt (THE POD UNDER FIRE,
   * below): the id of the killer that has turned on it and the hour from
   * which that killer may fire, both null when nobody hunts it. They are
   * decided here, once, at the loss, and saved, so nothing ever draws
   * again and a reload cannot roll a second time. `called` is whether it
   * has made its last call.
   *
   * `at` is { pos, vel }: where she was and how she was moving. `by` is
   * the ship that destroyed her, or null. Wages are settled to this moment
   * and the day they are paid to is kept (`wagesTo`), so whoever ends up
   * paying them next pays from there. It makes one radio call and one line
   * in the log. It does NOT put anybody who was aboard her on your own
   * ship's books.
   *
   * HER HANDS DOWN AT AN OUTPOST COME ONTO YOUR BOOKS (2026-12-28, the
   * review). They were not aboard, so they are not in the pod. But her
   * record was the only books they were on (outposts.js keeps a world's
   * drilling team on its own ship's books), and WingFight.lost has just
   * removed it: flown by the review, such a hand was then in no fleet,
   * pod, crew, hiring list or roll, and still marked as taken in every
   * hall. When your OWN hull is lost such hands stay on your books
   * (main.js, combat.js); a lost ship of yours now does the same for
   * hers. They are paid to the loss with the rest of her crew, keep
   * their `out` and `outpost` (they are still down there, and so stand
   * no watch and draw no wage at your desk, as your own outposted hands
   * do not), and it is said. */
  function cast(G, sys, rec, at, by, t, hooks) {
    var Crew = global.Crew, F = global.Fleet, M = global.Missions, C = global.Combat;
    if (!G || !sys || !rec || !at) return null;
    /* Whoever is down at an outpost of yours was not aboard. */
    var people = (rec.crew || []).filter(function (p) { return p && p.out !== 'outpost'; })
                                 .map(function (p) { return Crew && Crew.carry ? Crew.carry(p) : { id: p.id, name: p.name, role: p.role, rating: p.rating }; });
    var down = (rec.crew || []).filter(function (p) { return p && typeof p === 'object' && p.out === 'outpost'; });
    var passages = M && M.takePassages ? M.takePassages(G, rec.id) : [];
    var paid = F.settleWages(G, people.concat(down), rec.wagesTo, t);
    var orbit = F.holdOrbit(sys, at.pos, at.vel, t);
    trim(orbit.el, orbit.body, sys, at, t);
    var free = orbit.held === false ? freePath(sys, orbit, at, t) : null;
    var pod = {
      id: 'pod|' + rec.id, ship: rec.name, reg: rec.reg || null, hullId: rec.hullId,
      star: hereId(G), host: orbit.host, el: orbit.el, t0: t,
      hullHp: (C && C.NPC_HULL && C.NPC_HULL.escape_pod) || 30,
      people: people, passengers: rec.passengers || 0, passages: passages, wagesTo: paid.paidTo,
      by: by ? { id: by.id, name: by.name || 'a ship', kind: by.kind || null } : null,
      hunter: null, fireAt: null,
      port: null, portName: null, tenderAt: null, called: false
    };
    if (free) pod.free = free;
    var port = portFor(sys, at.pos, t);
    if (port) {
      pod.port = port.id; pod.portName = port.name;
      pod.tenderAt = t + tenderSeconds(sys, pod, t);
    }
    if (by && turnsOn(sys, pod.id, by)) { pod.hunter = by.id; pod.fireAt = t + LINEUP_S; }
    (G.pods = G.pods || []).push(pod);
    var line = rec.name + "'s pod is away: " + whoWords(people, pod.passengers) + '. ' +
               (port ? 'Beacon lit.' : 'No port in this system: no tender will come.');
    if (hooks && hooks.say) hooks.say(line, 9);
    if (hooks && hooks.sound) hooks.sound('alarm');
    jot(G, 'crew', line, { t: t });
    if (down.length && G.ship) {
      var moved = down.filter(function (p) { return !(G.ship.crew || []).some(function (q) { return q && q.id === p.id; }); });
      /* Moved between your ships' books, not signed: the day she joined
       * stays as it is (crew.js join with `keep`). */
      moved.forEach(function (p) {
        if (Crew && Crew.join) Crew.join(G, G.ship, p, null, { keep: true });
        else (G.ship.crew = (G.ship.crew || []).slice()).push(p);
      });
      if (moved.length) {
        var dline = namesOf(moved) + (moved.length === 1 ? ' was' : ' were') + ' down at an outpost and not aboard the ' + rec.name +
                    ': still there, and on your books now.';
        if (hooks && hooks.say) hooks.say(dline, 6);
        jot(G, 'crew', dline, { t: t });
      }
    }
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
   * It returns the lines to be said, as Wing.sync does: a hunt that is
   * dropped says so (keepHunt, below). */
  function sync(G, sys, t, hooks) {
    var lines = [];
    if (!G || !sys || !G.ship || !G.ship.pos) return lines;
    /* ONE PASS OVER EACH LIST (2026-12-28, the review). This looked every
     * pod's ship up by walking the patrols, and every ship's pod up by
     * walking the pods, inside loops over the same two lists: the square
     * of the pods at a star, each frame. Measured by the review with
     * 3,000 pods in a padded save: 75 ms a frame against 10. Now the pods
     * here are indexed by id once, the patrols are walked once (dropping
     * what should not be there and keeping what is, without a splice for
     * each), and the pods once. Two records under one id are one pod: the
     * first is flown and the second has no ship. */
    var here = hereId(G), pods = Array.isArray(G.pods) ? G.pods : [], ps = sys.patrols || [];
    var mine = {}, flown = {}, i, pod;
    for (i = 0; i < pods.length; i++) {
      pod = pods[i];
      if (pod && typeof pod === 'object' && pod.star === here && typeof pod.id === 'string' && !mine['$' + pod.id]) mine['$' + pod.id] = pod;
    }
    var kept = [], dropped = false;
    for (var o = 0; o < ps.length; o++) {
      var sp0 = ps[o];
      if (sp0 && sp0.pod) {
        if (!mine['$' + sp0.id] || !sp0.live || flown['$' + sp0.id]) { sp0.live = null; dropped = true; continue; }
        flown['$' + sp0.id] = sp0;
      }
      kept.push(sp0);
    }
    if (dropped) { ps.length = 0; for (o = 0; o < kept.length; o++) ps.push(kept[o]); sys._ships = null; }
    for (i = 0; i < pods.length; i++) {
      pod = pods[i];
      if (!pod || typeof pod !== 'object' || mine['$' + pod.id] !== pod) continue;
      var st = state(pod, sys, t);
      if (!st) continue;
      var spec = flown['$' + pod.id];
      if (!spec) {
        spec = makeSpec(pod, st);
        (sys.patrols = sys.patrols || []).push(spec);
        sys._ships = null;
      } else {
        spec.live.pos = st.pos; spec.live.vel = st.vel;
        pod.hullHp = spec.hullHp;
      }
      if (pod.hunter !== null && pod.hunter !== undefined) {
        var gone = keepHunt(sys, pod);
        if (gone) lines.push(gone);
      }
    }
    return lines;
  }

  /* ---- THE POD UNDER FIRE (2026-12-28) -----------------------------------
   *
   * WHO TURNS ON A POD. The owner's design (2026-12-23) is that a pod is
   * usually left alone and that the worst is possible: some of those who
   * came to kill you finish the job. `cameToKill` is that reading of a
   * ship, and it is narrow on purpose:
   *
   *   - a hunter (hunters.js: the navy's, sent for you by name, and the
   *     Syndicate's squads);
   *   - the Syndicate's own (police by kind under the outlaw flag);
   *   - a ship of a faction that fires on you on sight (`onSight`, set by
   *     aggression.js when a faction's standing with you has fallen to
   *     hostile). The game has no flag for a faction at war with you and
   *     this is the nearest thing to one.
   *
   * and never a pirate, who wants cargo and has no use for a boat full
   * of people. Lawful police are not on the list either: the law wants an
   * arrest. Two consequences of reading it this way, both meant:
   *
   *   1. `onSight` is set on EVERY patrol of a faction hostile to you, its
   *      lawful police included, so those police do turn on pods. "The
   *      law wants an arrest" holds for the police of a faction that is
   *      not hostile to you.
   *   2. A naval hunter is read two ways. Asked whether a ship on your
   *      wing may fire on it first, it is the law (WingFight.mayFire);
   *      asked about the pod, it is one who came to kill.
   *
   * HOW OFTEN (POD_FIRE_P). Of those, the share that turn on a pod. This
   * is a rate, not a threshold, and no measurement can choose it: it is
   * how often the owner wants the worst to be possible. 0.5 is a first
   * value and is put to her as a call. The draw is seeded on the pod and
   * the killer (turnsOn), so the same loss in the same system always
   * goes the same way, and it is made once, in `cast`.
   *
   * HOW LONG YOU HAVE (LINEUP_S). The seconds after the ship dies before
   * her killer may fire on the pod. MEASURED, not chosen
   * (tools/measure-wingfight.js lineup, 2026-12-28): a stock Talon with
   * her one photon pulse laser, coasting 5 AU out at 20 frames a second,
   * flown through the keys by the game's own attitude and thrust laws
   * from the moment of the pod's call; the pod 2.0 km astern, where a
   * ship in the default formation dies; the killer 2 to 20 km from the
   * pod (inside its own mass driver's reach, having just killed with it)
   * at a seeded bearing. Three killers (naval hunter, Syndicate
   * enforcer, squad), 40 seeds each. All three carry the mass driver, so
   * they differ only in the seeds drawn. Two scripts:
   *
   *   A  turn, burn for the pod, brake, and come to rest beside it inside
   *      the pickup reach with the engine cold;
   *   B  turn on the killer and land one hit (which draws its fire).
   *
   *   seconds     least   25th  median   75th   90th   worst
   *   A            25.2   25.3    25.4   25.4   25.5    25.6
   *   B             1.1    4.1     6.0    6.9    7.3     7.8
   *   quicker       1.1    4.1     6.0    6.9    7.3     7.8
   *
   * WHAT DECIDES IT: the 75th percentile of the quicker script, rounded
   * up to the next 5 s: 6.9 s, so 10. The rule asks that three players in
   * four who act at once be in time by one route or the other; rounded
   * up, all 120 were (the worst took 7.8 s), and one who does nothing is
   * not. A WAS NEVER THE QUICKER (0 of 120): turning the nose on a ship
   * takes a few seconds and crossing 2 km and stopping takes twenty-odd.
   * So reaching the pod is a rescue after the fight, or a way to save it
   * from a hunter you have already driven off, and what saves it inside
   * the line-up time is your gun. The pod's speed beside you at the call
   * was under a centimetre a second in every case. */
  var POD_FIRE_P = 0.5;
  var LINEUP_S = 10;
  function cameToKill(sp) {
    return !!sp && !!(sp.hunter || (sp.kind === 'police' && sp.faction === 'outlaw') || sp.onSight) && sp.kind !== 'pirate';
  }
  /* The whole of the draw, on its own so a test can ask it of two hundred
   * pods. With no wingfight.js there is no roll and nothing hunts a pod. */
  function turnsOn(sys, podId, by) {
    var W = global.WingFight;
    if (!cameToKill(by) || !W || !W.roll) return false;
    return W.roll(sys, 'pod-fire|' + podId + '|' + by.id) < POD_FIRE_P;
  }
  function killerName(pod, cap) {
    var C = global.Combat, by = pod.by && typeof pod.by === 'object' && typeof pod.by.name === 'string' ? pod.by : { name: 'a ship' };
    if (C && C.theName) return cap ? C.TheName(by) : C.theName(by);
    return (cap ? 'The ' : 'the ') + by.name;
  }
  function patrol(sys, id) {
    var ps = (sys && sys.patrols) || [];
    for (var i = 0; i < ps.length; i++) if (ps[i] && !ps[i].pod && ps[i].id === id) return ps[i];
    return null;
  }
  function isWing(sp) { return !!sp && !!sp.follower && !!sp.live; }

  /* THE HUNT IS KEPT OR DROPPED HERE, ONCE A FRAME (sync), by looking the
   * hunter up in the sky by its id. It cannot be left to the fire loop:
   * combat.js updateNpcFire passes a dead ship by and does not run at
   * all while you are docked or landed, so a hunter that died would
   * never be asked and its hunt would never end.
   *
   * It is dropped when the hunter is
   *   - not in this sky: no patrol of that id, or one asleep on its rail
   *     (no `live`). That is every load (sys.patrols is not saved, and a
   *     hunter squad is dispatched again under a new id) and every hunter
   *     left behind;
   *   - dead, disabled or struck;
   *   - breaking off, or no longer hostile to you;
   *   - hit by you since the loss, or hit last by a ship on your wing
   *     since the loss. That is drawing its fire, the third of the
   *     design's ways to save a pod, and her hit counts as yours does.
   *
   * and it is said once, by the line this returns, which sync hands to
   * main.js. Nothing is said for a hunter that died: its destruction has
   * just been said. A hunt once dropped is never taken up again; the
   * draw was made at the loss and is not made twice. */
  function keepHunt(sys, pod) {
    var sp = patrol(sys, pod.hunter), line = null;
    /* A patrol's id is made again by whoever next needs one, so a ship
     * under the hunter's id and another name is not the hunter. */
    if (sp && pod.by && pod.by.name && sp.name && sp.name !== pod.by.name) sp = null;
    if (!sp || !sp.live) line = killerName(pod, true) + ' is gone: ' + pod.ship + "'s pod is left alone";
    else if (sp.dead) line = '';
    else if (sp.disabled || sp.surrendered || sp.mode === 'breakoff' || !sp.hostileToPlayer ||
             sp.firedOnByYou > pod.t0 || (isWing(sp.lastHitBy) && sp.lastHitAt > pod.t0)) {
      line = killerName(pod, true) + ' breaks off from ' + pod.ship + "'s pod";
    }
    if (line === null) return null;
    pod.hunter = null; pod.fireAt = null;
    return line || null;
  }

  /* The pod `sp` may fire on now: its live ship, when `sp` is the hunter
   * of a pod here and that pod's hour has come. It reads and changes
   * nothing: the dropping is keepHunt's. WingFight.aimAt asks it for the
   * NPC fire loop, and adds the gun's reach. */
  function huntedBy(sys, G, sp, t) {
    var pods = (G && G.pods) || [], here = hereId(G);
    if (!sp || sp.id === undefined || sp.id === null) return null;
    for (var i = 0; i < pods.length; i++) {
      var pod = pods[i];
      if (!pod || pod.star !== here || pod.hunter !== sp.id || !fin(pod.fireAt) || !(t >= pod.fireAt)) continue;
      var ps = specOf(sys, pod);
      if (ps && ps.live && !ps.dead) return ps;
    }
    return null;
  }

  /* HIT BY A SHIP THAT IS NOT YOU (combat.js damageNpcBy, which has taken
   * the points off the spec and marked who and when; your own weapons do
   * nothing to a pod at all). A pod runs none of a ship's answers: no
   * heat, no turning on whoever fired, no drive to lose, no surrender, no
   * wreck.
   *
   * As first built (the task before this one) nothing aimed at a pod, the
   * only shot that could arrive was a stray one, and the hull was held at
   * 1 so a stray could not end it. That hold is gone: a pod is fired on
   * now (above), and a shot is a shot whoever it was meant for.
   *
   * THE FIRST HIT MAKES THE LAST CALL, once: who is firing and how many
   * are aboard. The pod has hull for one hit of the heaviest gun and no
   * more (combat.js NPC_HULL.escape_pod), so the call is the warning that
   * leaves you one cooldown to act in. At no hull it is destroyed. */
  function soulsWord(n) { return n + (n === 1 ? ' soul' : ' souls'); }
  function onHit(sys, G, spec, by, t, hooks) {
    if (!spec) return;
    var pod = byId(G, spec.id), C = global.Combat;
    if (!pod) return;
    pod.hullHp = spec.hullHp;
    if (!pod.called) {
      pod.called = true;
      var who = by && by.name ? (C && C.theName ? C.theName(by) : 'the ' + by.name) : 'somebody';
      if (hooks && hooks.say) hooks.say(pod.ship + "'s pod: " + who + ' is firing on us. ' + soulsWord(aboard(pod)) + ' aboard.', 9);
      if (hooks && hooks.sound) hooks.sound('warn');
    }
    if (!(spec.hullHp > 0)) destroyed(G, sys, pod, by, t, hooks);
  }

  /* DESTROYED: EVERYONE ABOARD IS KILLED IN ACTION. This is the third of
   * the design's ends and the only one with no way back.
   *
   * THE ROLL (G.lost) is a career list of its own, saved, and never
   * capped, because the journal keeps its last 300 lines and so cannot be
   * the roll. One entry a person:
   *   { name, role, rating, ship, t, star, where, served, signedAt,
   *     by, byId, byKind }
   * `where` is the body whose pull the pod rode; `served` is the words
   * for how long they were with you (Crew.servedWords), fixed at the
   * hour they died; `by` is the killer's name as its transponder gives
   * it, `byId` and `byKind` what killerOf knows it by afterwards.
   * Passengers have no names in this game, so they are one line in the
   * journal, by number, and not on the roll.
   *
   * WHAT IT DOES NOT DO. No crime, no standing lost and nothing against
   * your name with crews (Outside.died costs reputation and standing and
   * is not called): the kill is the killer's and none of it is booked to
   * you. Each passage aboard is ended with no fee and no penalty, which
   * is the owner's ruling for a pod destroyed. The dead keep their
   * `handsTaken` mark, so no hall offers them again. And combat.js
   * killNpc is not called: there is an explosion where the pod was and
   * nothing else, no wreck and no canisters of a boat full of people. */
  function destroyed(G, sys, pod, by, t, hooks) {
    var Crew = global.Crew, M = global.Missions, V = global.V, C = global.Combat;
    var host = sys && sys.byId ? sys.byId[pod.host] : null;
    var where = (host && host.name) || 'the star';
    var who = by && by.name ? (C && C.theName ? C.theName(by) : 'the ' + by.name) : 'a ship';
    var n = aboard(pod);
    folk(pod.people).forEach(function (p) {
      var served = Crew && Crew.servedWords ? Crew.servedWords(p, t) : '';
      (G.lost = G.lost || []).push({
        name: p.name, role: p.role, rating: p.rating, ship: pod.ship, t: t, star: pod.star, where: where,
        served: served, signedAt: p.signedAt || null,
        by: by && by.name ? by.name : null, byId: by ? by.id : null, byKind: by ? by.kind || null : null
      });
      jot(G, 'crew', 'Killed in action: ' + p.name + ', ' + p.role + ' of the ' + pod.ship + '. ' +
          (served ? served.charAt(0).toUpperCase() + served.slice(1) + '. ' : '') +
          'Her pod was destroyed by ' + who + ' off ' + where + '.', { t: t, at: where });
    });
    if (pax(pod) > 0) {
      jot(G, 'crew', 'Killed in action: ' + paxWord(pax(pod)) + ' of the ' + pod.ship +
          '. Her pod was destroyed by ' + who + ' off ' + where + '.', { t: t, at: where });
    }
    passagesOf(pod).forEach(function (m) {
      var words = 'Passage ended: ' + paxWord(soulsOf(m)) + ' from the ' + pod.ship + ' were lost when her pod was destroyed by ' + who + '. No penalty.';
      if (M && M.endQuietly) M.endQuietly(G, m, words);
    });
    var spec = sys ? specOf(sys, pod) : null;
    if (spec) {
      if (spec.live && V) {
        var blast = {
          pos: V.clone(spec.live.pos), at: (typeof performance !== 'undefined' ? performance.now() : 0),
          size: 0.5, vel: V.clone(spec.live.vel), t: t
        };
        (G.explosions = G.explosions || []).push(blast);
        if (global.Wreck) global.Wreck.from(G, sys, spec, blast, t);
      }
      spec.dead = true; spec.killedBy = by || null;
    }
    remove(G, pod);
    if (hooks && hooks.say) hooks.say(pod.ship + "'s pod is gone. " + n + ' lost.', 9);
    if (hooks && hooks.sound) hooks.sound('explosion');
  }

  /* REMEMBERED. The newest entry on the roll, at this star, made by this
   * ship: by its id, or failing that by its name and kind, because a
   * hunter squad's id is made again each time it is dispatched
   * (hunters.js) and the ship that did it is still the ship that did it.
   * At this star only: a patrol's id is its own only within one system.
   * The contacts list says it of such a ship for as long as it is in the
   * sky (screens.js). */
  function killerOf(G, spec) {
    var l = G && Array.isArray(G.lost) ? G.lost : [], here = hereId(G), i;
    if (!spec || !l.length) return null;
    for (i = l.length - 1; i >= 0; i--) if (l[i] && l[i].star === here && l[i].byId !== null && l[i].byId === spec.id) return l[i];
    for (i = l.length - 1; i >= 0; i--) {
      if (l[i] && l[i].star === here && l[i].by && l[i].by === spec.name && (l[i].byKind || null) === (spec.kind || null)) return l[i];
    }
    return null;
  }

  /* THE ROLL AS LINES, for the Fleet tab in both its forms (screens.js):
   * a heading and one entry a person, newest first, each wrapped to
   * `cols` by the caller's own wrap and never clipped, as many whole
   * entries as `maxLines` holds and then how many more. Nothing at all
   * when nobody is lost, or when there is not room for the heading and
   * one line. Each line is { t, head }. */
  function rollLines(G, cols, maxLines, wrap) {
    var l = G && Array.isArray(G.lost) ? G.lost : [], out = [];
    if (!l.length || !(maxLines >= 2)) return out;
    out.push({ t: 'THE LOST', head: true });
    var shown = 0;
    /* What is not a word is not drawn as one (2026-12-28): the roll is
     * out of a save, and an entry that is no entry reads as unknown. */
    function word(x, or) { return typeof x === 'string' && x ? x : or; }
    for (var i = l.length - 1; i >= 0; i--) {
      var e = l[i] && typeof l[i] === 'object' ? l[i] : {};
      var ls = wrap(word(e.name, '?') + ', ' + word(e.role, 'crew') + '  \u00b7  ' + word(e.ship, '?') + '  \u00b7  ' + word(e.by, 'lost'), cols);
      /* A line is kept back for "and N more" unless this is the last. */
      if (out.length + ls.length > maxLines - (i > 0 ? 1 : 0)) break;
      for (var k = 0; k < ls.length; k++) out.push({ t: ls[k] });
      shown++;
    }
    if (shown < l.length) out.push({ t: 'and ' + (l.length - shown) + ' more' });
    return out;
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
    if (folk(pod.people).length) return true;
    if (!(pax(pod) > 0) || !(free > 0)) return false;
    var under = 0, fits = false;
    passagesOf(pod).forEach(function (m) { under += soulsOf(m); if (soulsOf(m) <= free) fits = true; });
    return fits || pax(pod) > under;
  }
  function step(G, sys, t, hooks) {
    var lines = [], s = G && G.ship, V = global.V, Out = global.Outside;
    if (!s || !sys || !s.pos || G.paused || s.docked || s.landed) return lines;
    if (V && s.thrust && V.len(s.thrust) > BURN_EPS) return lines;
    var reach = Out && Out.PICKUP_KM ? Out.PICKUP_KM : 0.35, here = hereId(G), pods = (Array.isArray(G.pods) ? G.pods : []).slice();
    for (var i = 0; i < pods.length; i++) {
      var pod = pods[i];
      if (!pod || typeof pod !== 'object' || pod.star !== here || !canBoard(G, pod)) continue;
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
   * line says who waits and for what.
   *
   * THEIR PAY IS BROUGHT TO YOUR CREW'S CLOCK, NOT TO NOW (2026-12-28, the
   * review). This paid them to the hour of the pickup and put them on
   * your books. But your ship has ONE wage clock (ship.wagesTo), it moves
   * only at a desk, and the next desk pays everyone aboard from it: so
   * every day between your last desk and the pickup was paid twice, once
   * here or at the loss and once at the desk. Flown by the review: two
   * hands at 100 cr a day, lost ten days after a desk, taken aboard at
   * once, docked a day later: 5,300 cr charged for 3,300 cr of work. The
   * overcharge was their wages times the days since your last desk, on
   * every pickup. So they are settled to ship.wagesTo: paid the gap if
   * their own clock is behind it, and given back what was paid past it
   * if ahead (it usually is: the loss paid them to the loss), by the part
   * of a day as well as the day, since two clocks need not strike
   * together. From there the desk's one clock pays each day once. Money
   * that moves is said, with why. If you cannot cover a gap you pay what
   * you have and the line says how much was not met. A ship that has
   * never been to a desk has no clock yet; they are paid to now, which is
   * where the first desk starts it.
   *
   * AND A PASSAGE'S DEADLINE DOES NOT RUN IN THE POD (2026-12-28, the
   * review). Missions.update never sees a contract while it rides in a
   * pod, so its day came and went there unremarked, and it was handed
   * back as it was: one now past its day and its patience was abandoned
   * on the next update, the passengers off your ship in open space and a
   * double loss of standing, where leaving them for the tender cost
   * nothing. The rescue was the worse choice. Each passage that comes
   * aboard has its deadline moved on by the time it spent in the pod. */
  function recover(G, pod, t, hooks) {
    var F = global.Fleet, C = global.Combat, Out = global.Outside, s = G.ship;
    var Crew = global.Crew, came = folk(pod.people), paxIn = 0, payLine = '';
    if (came.length && Crew && Crew.dailyWage) {
      var from = fin(pod.wagesTo) ? pod.wagesTo : t, to = fin(s.wagesTo) ? s.wagesTo : t, perDay = 0;
      came.forEach(function (p) { perDay += Crew.dailyWage(p) || 0; });
      var due = Math.round(perDay * (to - from) / (Crew.WAGE_DAY || 86400));
      if (due > 0) {
        var met = Math.min(due, Math.max(0, Math.floor(s.credits || 0)));
        s.credits = (s.credits || 0) - met;
        payLine = met + ' cr of back pay brings ' + pod.ship + "'s people up to your own crew's last desk" +
                  (met < due ? '; ' + (due - met) + ' cr of it could not be met' : '') + '.';
      } else if (due < 0) {
        s.credits = (s.credits || 0) - due;
        payLine = pod.ship + "'s people were paid past your own crew's last desk: " + (-due) +
                  ' cr comes back, and the next desk pays them with your crew.';
      }
      pod.wagesTo = to;
    }
    pod.passengers = pax(pod);
    var inPod = fin(pod.t0) && t > pod.t0 ? t - pod.t0 : 0;
    came.forEach(function (p) {
      if (Out && Out.bringIn) Out.bringIn(s, p);
      else (s.crew = (s.crew || []).slice()).push(p);
    });
    pod.people = [];
    var left = [], under = 0;
    passagesOf(pod).forEach(function (m) {
      var n = soulsOf(m);
      if (C.seatsFree(s) >= n) {
        s.passengers = (s.passengers || 0) + n; pod.passengers -= n; paxIn += n;
        m.carrier = null;
        if (inPod > 0 && fin(m.deadline)) m.deadline += inPod;
        (G.missions = G.missions || []).push(m);
      } else { left.push(m); under += n; }
    });
    pod.passages = left;
    var loose = Math.max(0, Math.min((pod.passengers || 0) - under, C.seatsFree(s)));
    if (loose > 0) { s.passengers = (s.passengers || 0) + loose; pod.passengers -= loose; paxIn += loose; }
    pod.passengers = Math.max(0, pod.passengers || 0);
    var line = '';
    if (came.length || paxIn) {
      var who = whoWords(came, paxIn);
      line = 'Taken aboard from ' + pod.ship + "'s pod: " + who + '.';
      jot(G, 'rescue', 'Took ' + who + ' aboard from ' + pod.ship + "'s pod", { t: t });
    }
    if (pod.passengers > 0) {
      line += (line ? ' ' : '') + 'No seats for ' + pod.passengers + ' of ' + pod.ship + "'s passengers: " +
              (!fin(pod.tenderAt) ? 'no tender will come here; come back with seats.'
                                                                    : 'they wait in the pod for the tender.');
    } else remove(G, pod);
    if (line && hooks && hooks.say) hooks.say(line, 8);
    if (payLine) {
      if (hooks && hooks.say) hooks.say(payLine, 6);
      jot(G, 'crew', payLine, { t: t });
    }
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
    var lines = [], pods = (G && Array.isArray(G.pods) ? G.pods : []).slice();
    for (var i = 0; i < pods.length; i++) {
      var pod = pods[i];
      if (!pod || typeof pod !== 'object' || !fin(pod.tenderAt) || t < pod.tenderAt) continue;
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
  /* OUT OF THE BOOK FIRST (2026-12-28, the review). The pod was taken off
   * G.pods on the last line, after its people had been put ashore and its
   * passages ended. Anything that threw in between left it in the book
   * with its hour still passed, so the next frame landed the same people
   * again: measured by the review, two more entries in G.ashore every
   * frame and a save grown from 3,003 to 46,735 bytes in ten seconds. A
   * landing is now begun once whatever happens in it. */
  function land(G, pod, at, hooks) {
    var F = global.Fleet, M = global.Missions;
    remove(G, pod);
    var who = folk(pod.people);
    var paid = F.settleWages(G, who, fin(pod.wagesTo) ? pod.wagesTo : at, at);
    pod.wagesTo = paid.paidTo;
    var where = typeof pod.portName === 'string' && pod.portName ? pod.portName : 'the nearest port';
    who.forEach(function (p) {
      (G.ashore = Array.isArray(G.ashore) ? G.ashore : []).push({ person: p, port: pod.port, star: pod.star, t: at });
    });
    passagesOf(pod).forEach(function (m) {
      var words = 'Passage ended: ' + paxWord(soulsOf(m)) + ' from the ' + pod.ship + ' landed at ' + where + ' by a tender. No fee, no penalty.';
      if (M && M.endQuietly) M.endQuietly(G, m, words);
    });
    var line = who.length
      ? 'A tender landed ' + pod.ship + "'s people at " + where + ': ' + namesOf(who) +
        '. Paid to the day; they are on the hiring list there.'
      : 'A tender landed ' + pod.ship + "'s " + paxWord(pax(pod)) + ' at ' + where + '.';
    jot(G, 'crew', line, { t: at, at: where });
    if (hooks && hooks.say && pod.star === hereId(G)) hooks.say(line, 9);
    return line;
  }

  var ShipPod = {
    POD_LEN_KM: POD_LEN_KM, POD_FIRE_P: POD_FIRE_P, LINEUP_S: LINEUP_S,
    cast: cast, remove: remove, byId: byId, state: state,
    portFor: portFor, tenderSeconds: tenderSeconds, rowWords: rowWords,
    specOf: specOf, sync: sync, onHit: onHit,
    cameToKill: cameToKill, turnsOn: turnsOn, huntedBy: huntedBy,
    destroyed: destroyed, killerOf: killerOf, rollLines: rollLines,
    step: step, recover: recover, tick: tick, land: land, conic: conic
  };

  global.ShipPod = ShipPod;
  if (typeof module !== 'undefined' && module.exports) module.exports = ShipPod;
})(typeof window !== 'undefined' ? window : globalThis);
