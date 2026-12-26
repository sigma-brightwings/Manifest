/* throttle.js - how hard the pilot's own drive pushes, in steps finer than
 * all or nothing (2026-12-25).
 *
 * What was here before was two settings and no more: a burn key was the
 * whole engine, and the same key with Shift was a fixed 8% of it. That is
 * enough to cross a system and not enough to move about inside a station,
 * where the whole engine is a fusion torch in a closed room and 8% of a
 * light courier is still a hard shove. So three things, one pair of keys:
 *
 *   FINE BURN      Shift with a burn key, as ever, and the strength is a
 *                  setting now. It stays where it is put.
 *   HELD THROTTLE  the engines go on firing the way you were burning, at a
 *                  level, with nobody's finger on the key. For long burns.
 *   SET SPEED      the ship keeps a speed against one named thing. For
 *                  stations, and for coming down onto a world.
 *
 * Shift with + and - changes whichever of them is live, so there is one
 * place to reach for "a bit more" and "a bit less" whatever is flying.
 *
 * SET SPEED MEANS TWO THINGS, because the two places it is used want two
 * things (the same split the vector assist makes between VECTOR and HOVER):
 *
 *   against a STATION, she goes where the nose points, at that speed. There
 *   is no orbit to respect: the station shares yours. Below zero she backs.
 *
 *   against a WORLD, it holds how FAST and leaves WHERE to the orbit. The
 *   other law, pointed off the line of travel in low orbit, would try to
 *   turn seven kilometres a second of good orbital velocity and empty the
 *   tank doing it. Held along the way she is going, a circular orbit costs
 *   nothing to keep and a descent comes down at the speed it was given.
 *   With the vector assist on the pilot has asked for the nose to lead, so
 *   it does. And a set speed of nothing is "stay there", whole.
 *
 * AGAINST A STATION IT NEVER PUSHES HARDER THAN THE FINE BURN. An engine
 * that fires itself inside a station should do it gently, and the strength
 * is already a thing the pilot sets. `limit` is that ceiling, an
 * ACCELERATION and not a percentage, because the same percentage throws a
 * light ship and nudges a loaded one: anything that later wants to cap how
 * hard a ship may push somewhere has one number to lower (main.js
 * speedLimit).
 *
 * Pure: the steps, the law and the words. main.js holds the state, decides
 * what the speed is measured against and when to let go. */
(function (global) {
  'use strict';

  var V = global.V || (typeof require !== 'undefined' ? require('./vec3.js') : null);

  /* Close together at the bottom, where one point is a third of the push,
   * and in tens at the top, where nobody can feel one point. */
  var LEVELS = [0.01, 0.02, 0.03, 0.05, 0.08, 0.10, 0.15, 0.20, 0.25, 0.30,
                0.40, 0.50, 0.60, 0.70, 0.80, 0.90, 1.00];
  var FINE_DEFAULT = 0.08;      // what Shift always was
  var FINE_MAX = 0.50;          // past half, "fine" is the wrong word for it

  function nextLevel(v, dir, max) {
    var i, top = max || 1;
    if (dir > 0) {
      for (i = 0; i < LEVELS.length; i++) if (LEVELS[i] > v + 1e-6) return Math.min(top, LEVELS[i]);
      return top;
    }
    for (i = LEVELS.length - 1; i >= 0; i--) if (LEVELS[i] < v - 1e-6) return Math.min(top, LEVELS[i]);
    return LEVELS[0];
  }

  /* A preference file is read, never trusted. */
  function cleanFine(v) {
    return typeof v === 'number' && isFinite(v) ? Math.max(LEVELS[0], Math.min(FINE_MAX, v)) : FINE_DEFAULT;
  }

  /* Steps of a speed, in m/s: single metres where a berth is flown, wider
   * as the number grows, and always onto a round one, so a speed taken off
   * the ship as she was (7,212.6) tidies itself at the first press. */
  var BANDS = [[10, 1], [50, 5], [200, 10], [1000, 50], [5000, 250], [Infinity, 1000]];
  function bandStep(a) {
    for (var i = 0; i < BANDS.length; i++) if (a < BANDS[i][0]) return BANDS[i][1];
    return 1000;
  }
  function nextSpeed(kms, dir, floorAtZero) {
    var v = kms * 1000, sign = v < 0 ? -1 : 1, a = Math.abs(v), out;
    var away = dir * sign > 0 || a < 1e-6;           // away from zero, or leaving it
    if (a < 1e-6) { sign = dir > 0 ? 1 : -1; }
    if (away) {
      var su = bandStep(a + 1e-6);
      out = (Math.floor(a / su + 1e-6) + 1) * su;
    } else {
      var sd = bandStep(Math.max(0, a - 1e-6));
      out = Math.max(0, (Math.ceil(a / sd - 1e-6) - 1) * sd);
    }
    out = out * sign / 1000;
    if (floorAtZero && out < 0) out = 0;
    return out === 0 ? 0 : out;                      // and never -0
  }

  /* ---- the law -----------------------------------------------------------
   * o.rel    velocity against the reference, km/s
   * o.set    the speed to keep, km/s
   * o.fwd    the nose
   * o.steer  the nose leads (a station, or the vector assist)
   * o.flat   unit "up", when something else is holding the height: only the
   *          part along the ground is this law's
   * o.pull   gravity against the reference, km/s^2, met before it is felt
   * o.dt     the step this push will last, s
   * o.limit  the most it may push, km/s^2
   *
   * Returns { acc, short }: the push, or null for none, and whether the
   * limit stopped it from doing all it wanted. */
  var GAIN = 0.5;               // of the error, a step: see below
  var QUIET = 5e-6;             // 5 mm/s: not worth lighting the drive for
  var NO_PULL = 1e-5;           // 1 cm/s^2
  function hold(o) {
    var rel = o.rel, fwd = o.fwd, pull = o.pull || V.zero(), want;
    if (o.flat) {
      rel = V.addScaled(rel, o.flat, -V.dot(rel, o.flat));
      pull = V.zero();
      fwd = V.addScaled(fwd, o.flat, -V.dot(fwd, o.flat));
      /* Nose straight up or down there is no "ahead" along the ground. */
      if (V.len(fwd) < 1e-3) return { acc: null, short: false };
      fwd = V.norm(fwd);
    }
    if (o.steer || o.flat || o.set === 0) {
      want = V.scale(fwd, o.set);
    } else {
      var sp = V.len(rel);
      var u = sp > 1e-3 ? V.scale(rel, 1 / sp) : fwd;  // under 1 m/s she has no way on: the nose says
      want = V.addScaled(rel, u, o.set - sp);
      pull = V.scale(u, V.dot(pull, u));
    }
    var err = V.sub(want, rel), miss = V.len(err);
    if (miss < QUIET && V.len(pull) < NO_PULL) return { acc: null, short: false };
    /* Half the error a step and not all of it. The step is guessed from the
     * last one, and a frame half as long again would turn "all of it" into
     * overshoot; at half, a step guessed wrong by anything up to four times
     * still closes. */
    var acc = V.sub(V.scale(err, GAIN / Math.max(o.dt, 1e-3)), pull);
    var mag = V.len(acc), lim = Math.max(0, o.limit);
    if (mag < 1e-9) return { acc: null, short: false };
    if (mag > lim) {
      /* What gravity takes is paid first. Cut both by the same share and a
       * ship correcting a sideways drift would start to fall. */
      var g = V.len(pull);
      if (g >= lim) acc = V.scale(pull, -lim / Math.max(g, 1e-12));
      else {
        var push = V.scale(err, GAIN / Math.max(o.dt, 1e-3)), k = 1;
        /* The largest share of the push that fits beside it. */
        var pp = V.dot(push, push), pg = -2 * V.dot(push, pull), gg = g * g - lim * lim;
        if (pp > 1e-24) k = Math.max(0, Math.min(1, (-pg + Math.sqrt(Math.max(0, pg * pg - 4 * pp * gg))) / (2 * pp)));
        acc = V.sub(V.scale(push, k), pull);
      }
      return { acc: acc, short: true };
    }
    return { acc: acc, short: false };
  }

  /* ---- the words --------------------------------------------------------- */
  function pct(v) { return Math.round(v * 100) + '%'; }

  /* Which way a held burn pushes, as marks: arrows for her own axes, the
   * orbit's own names for the orbit's. */
  var SHIP_MARK = { w: 'nose', s: 'tail', a: '◀', d: '▶', r: '▲', f: '▼' };
  var ORBIT_MARK = { w: 'PRO', s: 'RET', a: 'R-', d: 'R+', r: 'N+', f: 'N-' };
  var BURN = ['w', 's', 'a', 'd', 'r', 'f'];
  function marks(keys, frame) {
    var m = frame === 'orbital' ? ORBIT_MARK : SHIP_MARK;
    return BURN.filter(function (k) { return keys[k]; }).map(function (k) { return m[k]; }).join(' ');
  }

  var api = {
    LEVELS: LEVELS, FINE_DEFAULT: FINE_DEFAULT, FINE_MAX: FINE_MAX, BURN: BURN,
    nextLevel: nextLevel, cleanFine: cleanFine, nextSpeed: nextSpeed,
    hold: hold, pct: pct, marks: marks
  };
  global.Throttle = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
