/* rockwalk.js - walking on a belt rock (2026-12-13).
 *
 * Until now a rock said "nothing to walk on out here", because the ground
 * walk lays a flat patch round the hull and a rock has no such place: the
 * patch would be drawn floating over a boulder. Astra: "we want the crew to
 * be able to walk off the flat patch". So there is no patch. The rock's own
 * mesh is the floor, all the way round, and the grav-drive is your weight.
 *
 * EVERYTHING IS IN THE ROCK'S FRAME (Rings.rockBasis axes: right, up, fwd),
 * in km. A rock turns once in minutes and drifts at kilometres a second; a
 * walker kept in space would slide off it between frames. The caller turns
 * the eye into the world each frame.
 *
 * A DIRECTION AND A HEADING, NEVER LAT/LON. `d` is which way out from the
 * middle your feet are, `f` the way you face. `f` is carried along as the
 * ground tips under you rather than worked out again from north, because
 * north has two places where it means nothing and one of them is usually
 * beside the ship.
 *
 *   start(bodyId, dir, fwd, ground)          -> w { body, d, n, f, pitch, rise }
 *   look(w, dyaw, dpitch)                    -> the mouse
 *   step(w, keys, dt, ground, blocked)       -> { moved } km over the ground
 *   foot(w, ground), eye(w, ground)          -> points in the rock's frame
 *
 * ground(x, y, z) -> { r, n }: how far out the ground is along a unit
 * direction, km, and its face's normal. Pure: no Sim, no DOM, no clock. */
(function (global) {
  'use strict';

  var EYE_M = 1.65;
  /* walk.js's own two paces: 2.8 and 6.0 since 2026-12-23 (Astra's playtest:
   * walking felt like a slow walk, and running like walking pace), 1.7 and 3.6
   * before. rockwalk.test holds the two files to the same numbers. */
  var WALK_KMS = 0.0028, RUN_KMS = 0.0060;
  /* No longer a step than this at once: the longest a frame ever took at
   * the old run. Whether a rise is a stair or a wall is judged against the
   * step (below), so a longer one takes a higher wall for a stair: at the
   * new run the edge of a levelled site jumped the view 44 cm in a frame,
   * and 81 at thirty frames a second, where 25 is
   * the most a walk may. And nobody runs up a bank steeper than two in one:
   * after a stride like that the rest of the frame's are not taken. */
  var STRIDE_KM = 0.00006;
  var EASE = 6;                              // 1/s: how fast you stand up square to a new face
  /* ...and no faster than this, rad/s. Two faces can meet at sixty degrees,
   * and the ease alone swung the view six degrees in its first frame. */
  var TIP = 1.6;
  var PITCH_UP = 1.2, PITCH_DOWN = -1.45;
  /* A change of height in one step bigger than this is a wall (the edge of
   * a levelled site), and is climbed. Less is a stair. */
  var WALL_KM = 0.0003;
  var CLIMB_KMS = 0.0025, DROP_KMS = 0.004;  // up a wall by hand; down it, slowly, the drive holding you
  var CLEAR_KM = 0.0005;                     // the eye keeps this much off the rock

  function Vx() { return global.V; }
  function plain(v) { return { x: v.x, y: v.y, z: v.z }; }
  function nrm(g) { return { x: g.n[0], y: g.n[1], z: g.n[2] }; }
  /* `f` carried round as `a` tips to `b`: the least turn that does it, so
   * walking straight stays straight. */
  function carry(f, a, b) {
    var v = Vx(), ax = v.cross(a, b), s = v.len(ax), c = v.dot(a, b);
    var out = s > 1e-12 ? v.rotateAroundAxis(f, v.scale(ax, 1 / s), Math.atan2(s, c)) : f;
    out = v.sub(out, v.scale(b, v.dot(out, b)));
    return v.len(out) > 1e-9 ? v.norm(out) : any(b);
  }
  function any(n) {
    var v = Vx();
    return v.norm(v.cross(Math.abs(n.z) < 0.9 ? { x: 0, y: 0, z: 1 } : { x: 1, y: 0, z: 0 }, n));
  }

  function start(bodyId, dir, fwd, ground) {
    var v = Vx(), d = v.norm(dir), n = v.norm(nrm(ground(d.x, d.y, d.z)));
    var f = v.sub(fwd || n, v.scale(n, v.dot(fwd || n, n)));
    return { body: bodyId, d: plain(d), n: plain(n), f: plain(v.len(f) > 1e-9 ? v.norm(f) : any(n)), pitch: 0, rise: 0 };
  }

  /* Positive yaw turns right, positive pitch up, as eva.js and the cockpit. */
  function look(w, dyaw, dpitch) {
    var v = Vx();
    if (dyaw) {
      var f = v.rotateAroundAxis(w.f, w.n, -dyaw);
      w.f = plain(v.norm(v.sub(f, v.scale(w.n, v.dot(f, w.n)))));
    }
    if (dpitch) w.pitch = Math.max(PITCH_DOWN, Math.min(PITCH_UP, w.pitch + dpitch));
  }

  function step(w, keys, dt, ground, blocked) {
    keys = keys || {}; dt = Math.max(0, dt || 0);
    var going = keys.w || keys.s || keys.a || keys.d;
    var n = going ? Math.min(12, Math.max(1, Math.ceil((keys.shift ? RUN_KMS : WALK_KMS) * dt / STRIDE_KM - 1e-6))) : 1, moved = 0;
    for (var i = 0; i < n; i++) {
      var s = stride(w, keys, dt / n, ground, blocked);
      moved += s.moved;
      if (s.steep) {
        /* The rest of the frame still passes: you go on standing up square. */
        if (i + 1 < n) stride(w, {}, dt * (n - i - 1) / n, ground, blocked);
        break;
      }
    }
    return { moved: moved };
  }
  function stride(w, keys, dt, ground, blocked) {
    var v = Vx();
    var r = v.cross(w.f, w.n), go = { x: 0, y: 0, z: 0 }, moved = 0, climbing = false, steep = false;
    if (keys.w) go = v.add(go, w.f);
    if (keys.s) go = v.sub(go, w.f);
    if (keys.d) go = v.add(go, r);
    if (keys.a) go = v.sub(go, r);
    if (dt > 0 && v.len(go) > 1e-6) {
      go = v.norm(go);
      var want = (keys.shift ? RUN_KMS : WALK_KMS) * dt;
      var from = v.scale(w.d, ground(w.d.x, w.d.y, w.d.z).r);
      var at = function (s) {
        var d = v.norm(v.addScaled(from, go, s)), k = ground(d.x, d.y, d.z).r;
        return { d: d, foot: v.scale(d, k), r: k };
      };
      var to = at(want), up = to.r - v.len(from), far = v.dist(to.foot, from);
      var wall = Math.abs(up) > WALL_KM && Math.abs(up) > 4 * want;
      /* Your heading lies along the face you are easing off, not the one
       * you are on, so a step can come out long or short over the ground.
       * Once is enough to put it right. */
      if (!wall && far > 1e-12) {
        to = at(want * Math.max(0.25, Math.min(2, want / far)));
        up = to.r - v.len(from);
        wall = Math.abs(up) > WALL_KM && Math.abs(up) > 4 * want;
      }
      if (blocked && blocked(from, to.foot)) to = null;
      else if (wall && up > 0 && w.rise < up) {
        /* At the foot of a wall: hand over hand, and the step is taken once
         * your eyes are where they will be at the top. */
        w.rise = Math.min(up, w.rise + CLIMB_KMS * dt);
        climbing = true;
        if (w.rise < up) to = null;
      }
      if (to) {
        moved = v.dist(to.foot, from);
        steep = Math.abs(up) > 2 * want;
        /* Over an edge your eyes stay where they are and come down after. */
        if (wall) w.rise = Math.max(0, w.rise - up);
        w.d = plain(to.d);
      }
    }
    if (!climbing && w.rise > 0) w.rise = Math.max(0, w.rise - DROP_KMS * dt);
    var n = v.norm(nrm(ground(w.d.x, w.d.y, w.d.z)));
    if (v.dot(n, w.n) < 1 - 1e-12) {
      var nn = v.norm(v.add(w.n, v.scale(v.sub(n, w.n), Math.min(1 - Math.exp(-EASE * dt), TIP * dt / Math.acos(Math.max(-1, Math.min(1, v.dot(n, w.n))))))));
      w.f = plain(carry(w.f, w.n, nn));
      w.n = plain(nn);
    }
    return { moved: moved, steep: steep };
  }

  function foot(w, ground) { return Vx().scale(w.d, ground(w.d.x, w.d.y, w.d.z).r); }

  /* Your eyes: a man's height off the face you stand square to. Where that
   * would put your head in the rock - at the foot of a wall that leans over
   * you - you stand up straighter, toward the line out from the middle,
   * along which there is never anything above you. */
  function eye(w, ground) {
    var v = Vx(), base = v.addScaled(foot(w, ground), w.d, w.rise || 0), h = EYE_M / 1000;
    function tryAt(k) {
      var e = v.addScaled(base, v.norm(v.add(v.scale(w.n, 1 - k), v.scale(w.d, k))), h), l = v.len(e);
      return { e: e, ok: l - ground(e.x / l, e.y / l, e.z / l).r >= CLEAR_KM };
    }
    var a = tryAt(0);
    if (a.ok) return a.e;
    var lo = 0, hi = 1;
    for (var i = 0; i < 8; i++) { var m = (lo + hi) / 2; if (tryAt(m).ok) hi = m; else lo = m; }
    return tryAt(hi).e;
  }

  var RockWalk = {
    start: start, look: look, step: step, foot: foot, eye: eye,
    EYE_M: EYE_M, WALK_KMS: WALK_KMS, RUN_KMS: RUN_KMS, EASE: EASE
  };
  global.RockWalk = RockWalk;
  if (typeof module !== 'undefined' && module.exports) module.exports = RockWalk;
})(typeof window !== 'undefined' ? window : globalThis);
