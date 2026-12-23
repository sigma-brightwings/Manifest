/* wing.js — a ship of yours that flies with you (2026-12-23).
 *
 * Astra asked for fleet orders that can be given without being aboard, and
 * of "Follow me" she said: "they should fly beside you, and either above,
 * behind or alongside, flying in formation that the ship attempts to keep,
 * regardless of pilot maneuvering". And of the distance: "Under the
 * "Fleet" tab, there should be a frame called "Formations" - there are a
 * few to choose from but basically you can tell it how far off the ship to
 * maintain distance so we don't have any kersploded ships because of a
 * slipspace aperture opening amidships."
 *
 * fleet.js is the harbour master's book: a parked ship is a record, and an
 * ordered one a timetable. Neither is a ship in the sky. This module is
 * where a record becomes one, beside you, and goes back to being a record
 * when she berths. It holds the rules and nothing else: which formations
 * there are, where each ship's place in one is, how close is too close, who
 * may be told to follow and why not.
 *
 * STAGE 1 IS FORMATION FLYING ONLY. She joins you from close by, keeps her
 * place, berths when you dock and waits when you jump. Calling her across
 * a system or the stars, following your jumps, and fighting beside you are
 * the later stages of docs/superpowers/specs/2026-12-23-fleet-follow-me-
 * design.md and are refused here in words rather than half done.
 */
(function (global) {
  'use strict';

  /* THE FORMATIONS. A direction in YOUR ship's frame, [right, up, forward],
   * so the formation turns as you turn: "regardless of pilot maneuvering"
   * is her problem to solve, not a reason for the slot to stay where it
   * was. Astra named three ("above, behind or alongside"); alongside is
   * two because a pilot cares which side, and echelon is the one a second
   * and third ship read best in. The order is the order the frame lists
   * them and Left/Right step through. */
  var FORMATIONS = [
    { id: 'astern',  name: 'Astern',           dir: [0, 0, -1] },
    { id: 'abeam-s', name: 'Abeam, starboard', dir: [1, 0, 0] },
    { id: 'abeam-p', name: 'Abeam, port',      dir: [-1, 0, 0] },
    { id: 'above',   name: 'Above',            dir: [0, 1, 0] },
    { id: 'echelon', name: 'Echelon',          dir: [0.6, 0, -0.8] }
  ];
  var BY_ID = {};
  FORMATIONS.forEach(function (f) { BY_ID[f.id] = f; });

  /* Three, because each one is a real ship stepped every frame and the
   * formation has to stay readable from the seat. */
  var MAX = 3;
  var DEFAULT = { id: 'astern', keepKm: 2.0 };
  var KEEP_STEP = 0.1, KEEP_MAX = 20, KEEP_FLOOR = 0.2;

  /* A hull's length in km, by the renderer's own table when it is loaded
   * (it is not under some node tests), else the common 25 m. */
  function hullLenKm(hullId) {
    var C = global.Combat, R = global.Render;
    if (!C || !C.HULLS || !C.HULLS[hullId]) return 0.025;
    return R && R.hullLength ? R.hullLength(hullId) : 0.025;
  }

  /* THE LEAST SAFE DISTANCE, centre to centre, for `her` hull in a
   * formation whose biggest hull is `big`.
   *
   * What it must clear is her own arrival rift, for the day she jumps in
   * to her slot (stage 5): the rift trails from 0.4 to 3.0 of her hull
   * lengths astern of where she emerges and stands 1.6 lengths tall
   * (ARRIVAL_RIFT_RUN and ARRIVAL_RIFT_H in main.js), so 3.0 + 0.8 = 3.8
   * of her lengths in any direction holds all of it. Add half the biggest
   * hull, since the distance is between centres, and a quarter again as
   * margin. Rounded UP to the keep-off's own step, and never under 200 m:
   * a Talon's figure works out at 134 m, which is closer than a slot can
   * be held through a turn.
   *
   * Astra: "so we don't have any kersploded ships because of a slipspace
   * aperture opening amidships". (And, hers, kept for the late game: that
   * same aperture as a weapon, "like telefragging".) */
  function leastKm(herHullId, bigHullId) {
    var need = 1.25 * (3.8 * hullLenKm(herHullId) + 0.5 * hullLenKm(bigHullId));
    /* In whole tenths, so the figure is one the keep-off can be set to;
     * the 1e-9 keeps a need that IS a tenth from rounding up past it. */
    return Math.max(KEEP_FLOOR, Math.ceil(need * 10 - 1e-9) / 10);
  }

  /* The ships told to follow, in the order they were told: the first is
   * nearest you in the formation and keeps that place. */
  function followers(G) {
    return ((G && G.fleet) || []).filter(function (r) { return r && r.follow; }).sort(function (a, b) {
      var d = (a.follow.t0 || 0) - (b.follow.t0 || 0);
      return d || (String(a.id) < String(b.id) ? -1 : String(a.id) > String(b.id) ? 1 : 0);
    });
  }

  /* The least for the formation as it stands: the worst of the followers,
   * each against the longest hull present, yours included. One ship that
   * needs room widens it for all of them, because the slots are multiples
   * of one distance. */
  function leastFor(G) {
    var fs = followers(G);
    if (!fs.length) return KEEP_FLOOR;
    var big = G.ship && G.ship.hullId, bigLen = hullLenKm(big);
    fs.forEach(function (r) { if (hullLenKm(r.hullId) > bigLen) { big = r.hullId; bigLen = hullLenKm(big); } });
    var least = KEEP_FLOOR;
    fs.forEach(function (r) { least = Math.max(least, leastKm(r.hullId, big)); });
    return least;
  }

  /* The career's setting, or the default. Reads only: an untouched career
   * saves no `formation` at all. */
  function formation(G) {
    var f = G && G.formation;
    if (f && BY_ID[f.id] && f.keepKm > 0) return { id: f.id, keepKm: f.keepKm };
    return { id: DEFAULT.id, keepKm: DEFAULT.keepKm };
  }

  function setFormation(G, id, keepKm) {
    if (!BY_ID[id]) return { ok: false, why: 'no such formation' };
    var k = Math.round((+keepKm || 0) / KEEP_STEP) * KEEP_STEP;
    k = Math.max(leastFor(G), Math.min(KEEP_MAX, k));
    k = Math.round(k * 10) / 10;
    G.formation = { id: id, keepKm: k };
    return { ok: true, formation: { id: id, keepKm: k } };
  }

  /* Where the index'th follower (0 nearest) flies, in your frame, km. */
  function slotOff(id, index, keepKm) {
    var f = BY_ID[id];
    if (!f) return null;
    var k = keepKm * ((index | 0) + 1);
    return [f.dir[0] * k + 0, f.dir[1] * k + 0, f.dir[2] * k + 0];
  }

  /* ---- where she is when she is not at a berth -----------------------------
   *
   * A parked ship is at a port (rec.port). A ship that left a berth to fly
   * with you and then stopped (you landed, you jumped, you told her to
   * hold) is at no port: she is IN ORBIT, and `rec.orbit` says about what.
   * It is its own field and not part of `rec.follow`, because Hold ends
   * the following and she is still in orbit afterwards (the first draft of
   * the design had it as `follow.at` and that could not survive a Hold).
   *
   * `rec.port` is left alone, as her last real port. A build that has
   * never heard of this module reads her as berthed there, which is a
   * kinder thing to find in an old save than a ship at no port at all.
   *
   * Two kinds, one field: about a WORLD she holds overhead, and off a PORT
   * (`off: true`, one that could not take her hull) she lies fifty
   * kilometres out, the way a heavy that never takes a berth does. */
  function orbitOf(sys, bodyId) {
    var b = sys && sys.byId ? sys.byId[bodyId] : null;
    if (!b) return null;
    var o = { body: b.id, name: b.name || 'a body' };
    if (b.kind === 'station') o.off = true;
    return o;
  }
  function homeBody(rec) { return rec ? (rec.orbit ? rec.orbit.body : rec.port) : null; }

  /* How far from the body's centre she holds, km. Off a port: clear of
   * its traffic. About a world: half a radius up, but never more than
   * 1,000 km. PLAN CHANGE (2026-12-23): the plan said 1.5 radii + 50 flat.
   * About a giant that is tens of thousands of km above anything you can
   * be doing there, far outside the range she can rejoin you from
   * (Sim.WAKE_RANGE, 3,000 km), so a ship left in orbit while you landed
   * on a big world would never have come down to you again. */
  var ORBIT_ALT_MAX = 1000, PORT_OFFING = 50;
  function orbitRadiusKm(body) {
    var R = body.radius || 0;
    if (body.kind === 'station') return PORT_OFFING + 1.5 * R;
    return R + Math.min(0.5 * R + 50, ORBIT_ALT_MAX);
  }

  /* Where a ship that is not live is, in this system: at her port, or in
   * her orbit on the side of the body nearest `nearPos`. "Nearest you" is
   * on purpose: she keeps station above wherever you are on that world,
   * so the ship you left overhead is overhead when you lift, and not on
   * the far side because the clock ran. Null if her body is not here. */
  function parkedState(rec, sys, t, nearPos) {
    var S = global.Sim, V = global.V;
    var body = sys && sys.byId ? sys.byId[homeBody(rec)] : null;
    if (!body || !S || !V) return null;
    var bs = S.bodyState(body, sys, t);
    if (!rec.orbit) return { pos: bs.pos, vel: bs.vel, body: body };
    var dir = nearPos ? V.sub(nearPos, bs.pos) : null;
    var len = dir ? V.len(dir) : 0;
    dir = len > 1e-6 ? V.scale(dir, 1 / len) : { x: 1, y: 0, z: 0 };
    return { pos: V.addScaled(bs.pos, dir, orbitRadiusKm(body)), vel: bs.vel, body: body };
  }

  function placeWords(rec) {
    if (rec.orbit) return (rec.orbit.off ? 'lying off ' : 'in orbit about ') + rec.orbit.name;
    return rec.portName || 'her berth';
  }
  function fmtKm(d) {
    if (d >= 1e6) return (d / 1e6).toFixed(1) + ' million km';
    return String(Math.round(d)).replace(/\B(?=(\d{3})+(?!\d))/g, ',') + ' km';
  }

  /* ---- the order ---------------------------------------------------------
   *
   * WHO MAY BE TOLD TO FOLLOW. The order of the refusals is the order a
   * captain would ask the questions in: is she mine, is she free, is there
   * anyone to fly her, is she held, can she reach me. Each is a sentence
   * (CLAUDE.md doctrine 5), and the two that are limits of THIS STAGE say
   * "yet" or "for now", so nobody takes them for the rule. */
  function canFollow(G, rec, sys, t) {
    var F = global.Fleet, S = global.Sim, V = global.V;
    if (!rec) return { ok: false, why: 'no such ship' };
    if (rec.partner) return { ok: false, why: rec.partner.name + '\'s ship: she is not yours to command' };
    if (rec.follow) return { ok: false, why: 'she is following you already' };
    if (rec.trade) return { ok: false, why: F.tradeWhy(G, rec) };
    if (rec.work) return { ok: false, why: 'she is working ' + rec.work.siteName + ' - recall her first' };
    /* Stage 4 lets Follow me replace a port order; until she can fly a leg
     * that ends at you, the honest answer is to wait for the one she is on. */
    if (rec.order) return { ok: false, why: 'she is under way for ' + rec.order.toName + ' - she can join you when she is alongside' };
    if (!(rec.crew || []).length) return { ok: false, why: 'nobody is aboard to answer' };
    if (!F.pilotOf(rec)) return { ok: false, why: 'nobody aboard can helm her' };
    if (rec.arrears > 0) return { ok: false, why: 'the harbour will not release her — ' + rec.arrears + ' cr owed' };
    if (rec.star && G.here && rec.star !== G.here.id) {
      return { ok: false, why: 'she is at ' + (rec.starName || 'another star') + ': she cannot cross the stars to you yet' };
    }
    if (followers(G).length >= MAX) return { ok: false, why: 'three ships are on your wing already' };
    if (!F.berthedWithYou(G, rec)) {
      var ps = G.ship ? parkedState(rec, sys, t, G.ship.pos) : null;
      var d = ps ? V.dist(ps.pos, G.ship.pos) : Infinity;
      if (!(d <= S.WAKE_RANGE)) {
        return { ok: false, why: 'she is at ' + placeWords(rec).replace(/^(in orbit about|lying off) /, '') +
                                 (isFinite(d) ? ', ' + fmtKm(d) + ' off' : '') +
                                 ': she can only join you from close by, for now' };
      }
    }
    return { ok: true };
  }

  /* FOLLOW ME. One ship that needs more room widens the formation for all
   * of them (leastFor), and the caller is told so it can say so. */
  function follow(G, rec, sys, t) {
    var can = canFollow(G, rec, sys, t);
    if (!can.ok) return can;
    rec.follow = { t0: t };
    var f = formation(G), least = leastFor(G), raised = null;
    if (least > f.keepKm + 1e-9) { G.formation = { id: f.id, keepKm: least }; raised = least; }
    return { ok: true, raisedTo: raised };
  }

  /* HOLD. The following ends and she stays where she is: on her clamp, or
   * in the orbit she was already waiting in. */
  function hold(G, rec, sys, t) {
    if (!rec) return { ok: false, why: 'no such ship' };
    if (!rec.follow) return { ok: false, why: 'she is not following you' };
    delete rec.follow;
    return { ok: true, at: placeWords(rec) };
  }

  /* What the Fleet tab and her own report say of her, or null when this
   * module has nothing to say (an ordinary parked ship, or one on a port
   * order, a work order or a firm's book: those words are fleet.js's).
   * `where: null` means "where the book already says she is". */
  function words(G, rec, sys, t) {
    if (!rec || rec.order || rec.work || rec.trade) return null;
    if (!rec.follow && !rec.orbit) return null;
    var F = global.Fleet;
    if (rec.follow && rec.follow.live) {
      var f = BY_ID[formation(G).id];
      return { where: 'on your wing', doing: 'following: ' + f.name.toLowerCase(),
               say: 'on your wing, ' + f.name.toLowerCase() };
    }
    if (rec.orbit) {
      var w = placeWords(rec);
      if (!rec.follow) return { where: w, doing: 'holding', say: w + ', holding' };
      return { where: w, doing: 'following: waiting' + (rec.follow.why ? ': ' + rec.follow.why : ''),
               say: w + ', waiting for you' };
    }
    var here = F && F.berthedWithYou(G, rec);
    return { where: null,
             doing: here ? 'following: she lifts when you do' : 'following: waiting at ' + placeWords(rec),
             say: 'on the clamp at ' + placeWords(rec) + ', ready to lift with you' };
  }

  global.Wing = {
    FORMATIONS: FORMATIONS, MAX: MAX, DEFAULT: DEFAULT, KEEP_STEP: KEEP_STEP, KEEP_MAX: KEEP_MAX,
    hullLenKm: hullLenKm, leastKm: leastKm, followers: followers, leastFor: leastFor,
    formation: formation, setFormation: setFormation, slotOff: slotOff,
    orbitOf: orbitOf, homeBody: homeBody, orbitRadiusKm: orbitRadiusKm, parkedState: parkedState,
    canFollow: canFollow, follow: follow, hold: hold, words: words
  };
})(typeof window !== 'undefined' ? window : globalThis);
