/* descent.js - braking a re-entry, down to a stop over the place it was aimed
 * at (2026-12-29). reentry.js says which way down; hands off, that way meets
 * the air at orbital speed, and most hulls burn up in it.
 *
 * One pilot, `command`, says what the engine should do now. The autopilot
 * asks it every frame and `fly` asks it for a ghost of the ship, so what the
 * page promises is what the autopilot then flies. It works from where she is
 * and never from a stored path: whatever the air, a moon next door or a late
 * start did to her is in the next answer.
 *
 *   coast    down the way the first burn put her on, until stopping over the
 *            target would take START of her engine;
 *   brake    one push that arrives over the target, still against the
 *            ground, at `stop` km up - above the air's heat if need be;
 *   descend  straight down from there, never faster than she stays cool at;
 *   hold     HOLD km over the target, until the pilot takes her.
 */
(function (global) {
  'use strict';
  var V = global.V;

  var HOLD = 5;                // km: clear of a ground port's own 2.5 km, so nobody is taken in unasked
  var START = 0.72;            // of the engine: when the braking starts, with the rest kept for what comes up
  var ARC = Math.PI / 3;       // the target has to be this near before a straight push at it means anything
  var LIFT = 1.15;             // times her weight: an engine weaker than this cannot set her down gently
  var COOL = 60;               // of the hull's 100: as warm as a plan may let her get
  var SINK = 1.2;              // km/s, the fastest she is let down
  var DONE = 5;                // s of braking left when the descent takes over

  function weight(body, r) { return body.mu / (r * r); }
  function pull(body, rel) { var r = V.len(rel); return V.scale(rel, -body.mu / (r * r * r)); }
  function over(body, tg, t, alt) {
    return global.Sim.surfaceOffset(body, { lat: tg.lat, lon: tg.lon, elevation: alt }, t);
  }

  /* The push that gets from here to standing over the target in T seconds,
   * changing evenly from `now` to `then`; `peak` is the harder of the two. */
  function push(body, tg, t, rel, vrel, alt, T) {
    var f = over(body, tg, t + T, alt), g0 = pull(body, rel), g1 = pull(body, f.pos);
    var zem = V.sub(V.sub(f.pos, V.addScaled(rel, vrel, T)), V.scale(V.addScaled(g1, g0, 2), T * T / 6));
    var zev = V.sub(V.sub(f.vel, vrel), V.scale(V.add(g0, g1), T / 2));
    var now = V.addScaled(V.scale(zem, 6 / (T * T)), zev, -2 / T), then = V.addScaled(V.scale(zem, -6 / (T * T)), zev, 4 / T);
    return { T: T, now: now, peak: Math.max(V.len(now), V.len(then)) };
  }
  /* Braking evenly to a stop takes twice as long as the distance at this
   * speed. That time falls as she nears the target, and the push it needs
   * grows: when it has grown enough is when to start. (The gentlest push of
   * all is no guide - with time enough, hanging on her engine always is.) */
  function even(body, tg, t, rel, vrel, alt) {
    for (var i = 0, T = 0; i < 4; i++) {
      var f = over(body, tg, t + T, alt);
      T = Math.max(DONE * 2, 2 * V.dist(f.pos, rel) / Math.max(1e-3, V.dist(vrel, f.vel)));
    }
    return push(body, tg, t, rel, vrel, alt, T);
  }

  function begin(body, target, stop) {
    return { phase: 'coast', body: body, target: { lat: target.lat, lon: target.lon, name: target.name || null }, stop: Math.max(HOLD, stop), end: 0 };
  }

  /* What the engine should do now, km/s^2 (or null for nothing), moving `st`
   * on to its next part when it is time. */
  function command(st, ship, sys, t, amax) {
    var Sim = global.Sim, body = st.body, bs = Sim.bodyState(body, sys, t);
    var rel = V.sub(ship.pos, bs.pos), vrel = V.sub(ship.vel, bs.vel), r = V.len(rel), up = V.scale(rel, 1 / r);
    if (st.phase === 'coast') {
      if (V.dot(up, V.norm(over(body, st.target, t, 0).pos)) < Math.cos(ARC)) return null;
      var p = even(body, st.target, t, rel, vrel, st.stop);
      st.need = p.peak / amax;
      /* On a heavy world most of her engine only holds her up. */
      /* On a small moon she is slow enough to stop in a few kilometres, and
       * would be under the height to stop at before that was near. */
      var low = r - body.radius < st.stop * 2 - V.dot(vrel, up) * 20;
      if (!low && st.need < Math.max(START, (1 + weight(body, r) / amax) / 2)) return null;
      st.phase = 'brake'; st.end = t + p.T;
    }
    if (st.phase === 'brake') {
      if (st.end - t > DONE) return clip(push(body, st.target, t, rel, vrel, st.stop, st.end - t).now, amax);
      st.phase = 'descend';
    }
    var alt = r - body.radius, at = over(body, st.target, t, alt), g = weight(body, r);
    var side = V.sub(rel, at.pos), gone = V.sub(vrel, at.vel);
    side = V.addScaled(side, up, -V.dot(side, up));
    var h = alt - HOLD, slack = Math.max(amax * 0.9 - g, amax * 0.02) * 0.5;
    var down = h > 0 ? Math.min(Math.sqrt(2 * slack * h), h * 0.25, SINK) : h * 0.25;
    /* No faster than her bare hull sheds the heat of: that goes as the cube. */
    var sp = V.len(gone), hot = sp > 0.05 ? Sim.heatFlux({ pos: ship.pos, vel: ship.vel }, sys, t) : 0;
    if (hot > 0.5) down = Math.min(down, Math.max(0.05, sp * Math.pow(9 / hot, 1 / 3)));
    var way = Math.min(V.len(side) * 0.12, 0.3), want = V.scale(up, -down);
    if (way > 1e-7) want = V.addScaled(want, side, -way / V.len(side));
    if (st.phase === 'descend' && Math.abs(h) < 0.05 && sp < 0.003 && V.len(side) < 0.1) st.phase = 'hold';
    return clip(V.addScaled(V.scale(V.sub(want, gone), 0.6), up, g), amax);
  }
  function clip(a, amax) { var n = V.len(a); return n > amax ? V.scale(a, amax / n) : a; }

  /* Fly it on a ghost from `pos`, `vel` at `t`: { ok, brake, hold, heat, dv }
   * with times in game seconds, or { ok: false, why }. */
  function fly(ship, sys, t, pos, vel, body, target, stop, from) {
    var Sim = global.Sim, g = Sim.makeShip(pos, vel), amax = ship.maxAccel;
    g.mass = Sim.shipMass(ship); g.dragArea = ship.dragArea; g.thrust = V.zero();
    g.heat = ship.heat || 0; g.heatShed = ship.heatShed; g.silent = ship.silent;
    var st = begin(body, target, stop), out = { ok: false, stop: st.stop, brake: 0, hold: 0, heat: g.heat, dv: 0, low: Infinity };
    if (from) { st.phase = from.phase; st.end = from.end; }
    var top = body.atmosphere ? body.atmosphere.top : 0, tt = t, alt = 0;
    for (var n = 0; n < 9000; n++) {
      var was = st.phase, a = command(st, g, sys, tt, amax);
      if (st.phase === 'hold') { out.ok = true; out.hold = tt; return out; }
      if (was === 'coast' && st.phase !== 'coast') {
        out.brake = tt;
        /* Already late by the time it could begin. */
        if (st.need > 0.97) { out.why = 'no room left to brake before the target'; return out; }
      }
      g.thrust = a || V.zero();
      alt = V.dist(g.pos, Sim.bodyPosition(body, sys, tt)) - body.radius;
      var h = st.phase === 'coast' ? Math.min(Sim.suggestedStep(g, sys, tt), st.need > 0.3 || alt < Math.max(top, st.stop * 4) ? 2 : 10) : st.phase === 'brake' ? 1 : 0.5;
      Sim.stepShip(g, sys, tt, h); tt += h;
      if (top) Sim.updateHeating(g, sys, tt, h);
      out.dv += V.len(g.thrust) * h;
      out.heat = Math.max(out.heat, g.heat);
      alt = V.dist(g.pos, Sim.bodyPosition(body, sys, tt)) - body.radius;
      if (st.phase !== 'coast') out.low = Math.min(out.low, alt);
      if (alt < (st.phase === 'coast' ? 0 : HOLD * 0.6)) { out.why = 'she would meet the ground before she stopped'; return out; }
      if (out.heat > COOL) { out.why = 'the air would take her before she slowed'; return out; }
    }
    out.why = 'she would not come to a stop over it';
    return out;
  }

  /* The lowest place to stop that keeps her cool. */
  function plan(ship, sys, t, pos, vel, body, target) {
    if (!(ship.maxAccel > weight(body, body.radius) * LIFT)) return { ok: false, why: 'her engine is too weak to hold her up on ' + body.name };
    var top = body.atmosphere ? body.atmosphere.top : 0, last = null;
    var stops = top > HOLD ? [HOLD, top * 0.35, top * 0.7, top] : [HOLD, Math.max(20, body.radius * 0.01)];
    for (var i = 0; i < stops.length; i++) {
      last = fly(ship, sys, t, pos, vel, body, target, stops[i]);
      if (last.ok) return last;
    }
    return last;
  }

  global.Descent = { begin: begin, command: command, fly: fly, plan: plan, HOLD: HOLD };
  if (typeof module !== 'undefined' && module.exports) module.exports = global.Descent;
})(typeof window !== 'undefined' ? window : globalThis);
