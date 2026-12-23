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

  global.Wing = {
    FORMATIONS: FORMATIONS, MAX: MAX, DEFAULT: DEFAULT, KEEP_STEP: KEEP_STEP, KEEP_MAX: KEEP_MAX,
    hullLenKm: hullLenKm, leastKm: leastKm, followers: followers, leastFor: leastFor,
    formation: formation, setFormation: setFormation, slotOff: slotOff
  };
})(typeof window !== 'undefined' ? window : globalThis);
