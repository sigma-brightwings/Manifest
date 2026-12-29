/* reentry.js - aiming a re-entry at a place on the ground (2026-12-29).
 *
 * From orbit there was nothing to aim at: the planner said whether a burn
 * ended in the ground, and never where. This keeps one target, a latitude
 * and longitude on a world, and answers two questions about it:
 *
 *   plan   which burn, on which orbit from here, brings her down on it;
 *   fall   where the path she is on, or would be on after a planned burn,
 *          reaches the ground if nothing more is done.
 *
 * Every answer is flown, not worked out: a copy of the ship goes down on the
 * game's own integrator, with her own mass and drag, through air that turns
 * with the world. The closed form below only says where to start looking.
 *
 * WHAT IT DOES NOT PROMISE. It is the fall with no hand on the controls. She
 * still has to be slowed, and a burn takes time where the plan takes none, so
 * the page goes on showing where she will really come down.
 *
 * X AND Y ARE THE SURVEY MAP'S. X is the map's display column in degrees,
 * which runs the other way on a world that turns the usual way (screens.js
 * scanFlip), Y is latitude. What the map shows for a cell can be typed here. */
(function (global) {
  'use strict';

  var V = global.V || (typeof require !== 'undefined' ? (require('./vec3.js'), global.V) : null);
  var TAU = Math.PI * 2, DEG = Math.PI / 180;

  var LAPS = 3.6;              // how far ahead it looks: nodePlan's coast stops at 4000 steps, 900 to a lap
  var MIN_LEAD = 20;           // seconds before the burn has to start, as the polar plan allows
  var CLOSE = 0.0015;          // of the world's radius: near enough to stop correcting
  var WIDE = 0.02;             // further off than this is not a plan
  var STEEP = [3, 6, 12, 20];  // the shallowest angle at the ground tried, degrees; steeper as each fails
  var WAIT_COST = 0.35;        // a lap's wait is worth this much of the burn: fuel for a burn is cheap, hours are not

  function flips(body) { return !!(body.rotation && body.rotation.period > 0); }
  function wrap(x, n) { return ((x % n) + n) % n; }

  /* ---- the target's name on the map ------------------------------------ */
  function toXY(body, lat, lon) {
    var x = wrap(lon / DEG, 360);
    return { x: wrap(flips(body) ? 360 - x : x, 360), y: lat / DEG };
  }
  function fromXY(body, x, y) {
    var lon = wrap(flips(body) ? 360 - x : x, 360) * DEG;
    if (lon > Math.PI) lon -= TAU;
    return { lat: y * DEG, lon: lon };
  }
  /* The middle of a column reads as its whole number, as on the survey map. */
  function label(body, lat, lon) {
    var p = toXY(body, lat, lon);
    var x = Math.min(359.9, Math.round(p.x * 10) / 10), y = Math.round(p.y * 10) / 10;
    var mid = Math.abs(p.x - Math.floor(p.x) - 0.5) < 0.01;
    return 'X ' + (mid ? Math.floor(p.x) : x.toFixed(1)) + '   Y ' + (y >= 0 ? '+' : '') + y.toFixed(1) + '\u00b0';
  }

  /* What a pilot typed, as a place. Two plain decimal numbers and nothing
   * else: anything this does not recognise whole is refused, with why. A
   * whole X is the map's column of that number, so its middle is meant. */
  var TYPED = /^\s*(?:x\s*[:=]?\s*)?(\d{1,3}(?:\.\d{1,4})?)\s*(?:[,;\s]\s*(?:y\s*[:=]?\s*)?|y\s*[:=]?\s*)([+-]?\d{1,2}(?:\.\d{1,4})?)\s*\u00b0?\s*$/i;
  function parse(text, body) {
    var m = TYPED.exec(String(text === undefined || text === null ? '' : text).slice(0, 40).replace(/\u2212/g, '-'));
    if (!m) return { ok: false, why: 'type X then Y, for example 120 -12.5' };
    var x = Number(m[1]), y = Number(m[2]);
    if (!(x >= 0 && x <= 360)) return { ok: false, why: 'X runs from 0 to 360' };
    if (!(y >= -90 && y <= 90)) return { ok: false, why: 'Y runs from -90 to +90' };
    if (m[1].indexOf('.') < 0 && x < 360) x += 0.5;
    var at = fromXY(body, x, y);
    return { ok: true, lat: at.lat, lon: at.lon };
  }

  function hasGround(body) {
    return !!(body && body.radius > 0 && body.mu > 0 && (body.kind === 'planet' || body.kind === 'moon') &&
              body.type !== 'gasGiant' && body.type !== 'iceGiant');
  }

  /* Ports standing on a world, sea ports with the rest. */
  function portsOn(body, sys) {
    return (sys.bodies || []).filter(function (b) {
      if (b.kind !== 'station' || !b.surface || typeof b.lat !== 'number' || typeof b.lon !== 'number') return false;
      var host = b.parentBody ? (b.parentBody.id || b.parentBody) : (b.orbit && b.orbit.parent);
      return host === body.id;
    });
  }

  function dirAt(Sim, body, t, lat, lon) {
    return V.norm(Sim.surfaceOffset(body, { lat: lat, lon: lon, elevation: 0 }, t).pos);
  }
  /* Kilometres over the ground between two places. */
  function apart(body, a, b) {
    var h = Math.pow(Math.sin((a.lat - b.lat) / 2), 2) +
            Math.cos(a.lat) * Math.cos(b.lat) * Math.pow(Math.sin((a.lon - b.lon) / 2), 2);
    return 2 * body.radius * Math.asin(Math.min(1, Math.sqrt(h)));
  }

  /* ---- the fall ---------------------------------------------------------
   * From a state, hands off, to the ground. Null when it does not get there
   * within `limit` seconds: it goes round, or away. `burn` is what the
   * engine still has to give first: { dv, seconds }, one direction held. */
  function fall(ship, sys, t, pos, vel, body, limit, burn, warm) {
    var Sim = global.Sim, g = Sim.makeShip(pos, vel);
    var lit = burn && burn.seconds > 0 ? t + burn.seconds : t;
    g.thrust = lit > t ? V.scale(burn.dv, 1 / burn.seconds) : V.zero();
    g.mass = Sim.shipMass(ship);
    g.dragArea = ship.dragArea;
    var top = body.atmosphere ? body.atmosphere.top : 0, air = null, tt = t;
    /* Her heat, banked as the game banks it, so the answer can say she burns
     * up on the way. Only when asked (`warm`): the search flies hundreds. */
    var burnt = null, hull0 = ship.hullHp;
    if (warm && hull0 > 0) ['heat', 'heatShed', 'silent', 'shield', 'shieldHp', 'hullHp'].forEach(function (k) { g[k] = ship[k]; });
    else warm = false;
    var alt = V.dist(g.pos, Sim.bodyPosition(body, sys, tt)) - body.radius;
    if (alt <= 0) return null;
    for (var n = 0; n < 12000 && tt - t < limit; n++) {
      var h = Sim.suggestedStep(g, sys, tt);
      if (alt < top) h = Math.min(h, 2);
      if (tt < lit) h = Math.min(h, 5, lit - tt); else g.thrust = V.zero();
      var p0 = V.clone(g.pos), v0 = V.clone(g.vel), a0 = alt;
      Sim.stepShip(g, sys, tt, h);
      alt = V.dist(g.pos, Sim.bodyPosition(body, sys, tt + h)) - body.radius;
      if (!air && top && a0 > top && alt <= top) air = place(Sim, body, sys, tt + h, g);
      if (warm && !burnt && alt > 0) {
        Sim.updateHeating(g, sys, tt + h, h);
        if (!(g.hullHp > 0)) { burnt = place(Sim, body, sys, tt + h, g); burnt.alt = alt; }
      }
      if (alt <= 0) {
        var lo = 0, hi = h;
        for (var i = 0; i < 24; i++) {
          var mid = (lo + hi) / 2;
          g.pos = V.clone(p0); g.vel = V.clone(v0);
          Sim.stepShip(g, sys, tt, mid);
          if (V.dist(g.pos, Sim.bodyPosition(body, sys, tt + mid)) > body.radius) lo = mid; else hi = mid;
        }
        var end = place(Sim, body, sys, tt + hi, g);
        end.air = air;
        end.burnt = burnt;
        end.hurt = warm ? 1 - Math.max(0, g.hullHp) / hull0 : 0;
        return end;
      }
      tt += h;
    }
    return null;
  }
  /* The node's burn as the autopilot flies it: lit half its length early, at
   * full thrust, in the one direction. At a few kilometres a second that is
   * minutes, and taking it as an instant put her down far from the target. */
  function fallAfter(ship, sys, tn, pos, vel, dv, burn, body, limit, warm) {
    var Sim = global.Sim, g = Sim.makeShip(pos, vel), left = burn.lead;
    g.thrust = V.zero();
    for (var tt = tn; left > 1e-9;) {
      var h = Math.min(left, Sim.suggestedStep(g, sys, tt));
      Sim.stepShip(g, sys, tt, -h);
      tt -= h; left -= h;
    }
    return fall(ship, sys, tn - burn.lead, g.pos, g.vel, body, limit + burn.duration, { dv: dv, seconds: burn.duration }, warm);
  }
  /* Where she is, and how fast, the moment that burn goes out. */
  function burnt(ship, sys, plan) {
    var Sim = global.Sim, g = Sim.makeShip(plan.pos, plan.vel), tt = plan.node.t, h;
    g.mass = Sim.shipMass(ship); g.dragArea = ship.dragArea; g.thrust = V.zero();
    for (var left = plan.burn.lead; left > 1e-9; left -= h, tt -= h) { h = Math.min(left, 5); Sim.stepShip(g, sys, tt, -h); }
    g.thrust = V.scale(plan.dvVec, 1 / plan.burn.duration);
    for (left = plan.burn.duration; left > 1e-9; left -= h, tt += h) { h = Math.min(left, 5); Sim.stepShip(g, sys, tt, h); }
    return { t: tt, pos: g.pos, vel: g.vel };
  }
  function place(Sim, body, sys, t, g) {
    var s = Sim.landSpot(body, sys, t, g.pos);
    return { lat: s.lat, lon: s.lon, t: t, speed: V.dist(g.vel, Sim.surfaceVelocity(body, g.pos, sys, t)) };
  }

  /* ---- the search -------------------------------------------------------
   * Leave level, touch the ground at the target. With the burn at the top of
   * the way down, the orbit is fixed by how far round the target is: it is
   * where the ground's distance and hers both fit one ellipse. */
  function levelOff(mu, r1, R, phi) {
    var den = r1 - R * Math.cos(phi), e = (r1 - R) / den;
    if (!(e > 0 && e < 1)) return null;
    var a = r1 / (1 + e), nu = Math.PI + phi;                  // at the ground, past the far point
    var E = 2 * Math.atan2(Math.sqrt(1 - e) * Math.sin(nu / 2), Math.sqrt(1 + e) * Math.cos(nu / 2));
    var M = wrap(E - e * Math.sin(E), TAU);
    return { v: Math.sqrt(mu * (1 - e) / r1), time: (M - Math.PI) / Math.sqrt(mu / (a * a * a)),
             steep: Math.atan2(e * Math.sin(phi), 1 - e * Math.cos(phi)) / DEG };
  }
  function shot(Sim, body, sys, t, rel, vrel, aim, steep) {
    var r1 = V.len(rel), up = V.scale(rel, 1 / r1), tau = 0, best = null;
    if (!(r1 > body.radius * 1.0005)) return null;
    for (var i = 0; i < 5; i++) {
      var to = dirAt(Sim, body, t + tau, aim.lat, aim.lon), c = Math.max(-1, Math.min(1, V.dot(up, to)));
      var side = V.sub(to, V.scale(up, c)), sl = V.len(side);
      if (sl < 1e-6) return null;
      var o = levelOff(body.mu, r1, body.radius, Math.acos(c));
      if (!o || !(o.time > 0) || o.steep < steep) return null;
      best = V.sub(V.scale(side, o.v / sl), vrel);
      tau = o.time;
    }
    return { dv: best, cost: V.len(best), tau: tau };
  }

  function plan(ship, sys, t, target) {
    var Sim = global.Sim, body = sys.byId && sys.byId[target.body];
    if (!body) return { why: 'the target is not in this system' };
    if (!hasGround(body)) return { why: body.name + ' has no ground to come down on' };
    if (Sim.dominantBody(ship.pos, sys, t) !== body) return { why: 'not in orbit about ' + body.name };
    var oe = Sim.oscElements(ship, sys, t);
    if (!oe || oe.body !== body || !oe.closed || !isFinite(oe.period)) return { why: 'not in orbit about ' + body.name };
    var air = body.atmosphere ? body.atmosphere.top : 0;
    if (oe.periAlt <= air) return { why: 'this orbit already comes down - climb above ' + (air ? 'the air' : 'the ground') + ' first' };

    /* Her orbit ahead, once; every try below reads it. */
    var g = Sim.makeShip(ship.pos, ship.vel), states = [], tt = t, end = t + oe.period * LAPS;
    g.thrust = V.zero();
    for (var n = 0; tt < end && n < 3600; n++) {
      var h = Math.min(Sim.suggestedStep(g, sys, tt), oe.period / 180);
      Sim.stepShip(g, sys, tt, h); tt += h;
      if (n % 4 === 0) {
        var bs = Sim.bodyState(body, sys, tt);
        /* A small moon close in to a giant holds no low orbit for a whole
         * lap: what is ahead ends where she would hit it or leave it. */
        if (V.dist(g.pos, bs.pos) < body.radius + air || Sim.frameBody(g.pos, sys, tt) !== body) break;
        states.push({ t: tt, rel: V.sub(g.pos, bs.pos), vrel: V.sub(g.vel, bs.vel) });
      }
    }

    /* Aiming can lengthen the burn, and a longer one starts earlier: leave
     * room for that, and look again further on if it still came too soon. */
    var close = null, room = MIN_LEAD * 3;
    for (var s = 0, again = 0; s < STEEP.length; s++) {
      var top = null;
      states.forEach(function (st) {
        var k = shot(Sim, body, sys, st.t, st.rel, st.vrel, target, STEEP[s]);
        if (!k || st.t - Sim.nodeBurn(ship, k.cost).lead - t < room) return;
        var score = k.cost * (1 + WAIT_COST * (st.t - t) / oe.period);
        if (!top || score < top.score) top = { t: st.t, score: score };
      });
      if (!top) continue;
      var p = settle(ship, sys, t, target, body, top.t, STEEP[s] / 2);
      if (p && p.t - p.burn.lead - t < MIN_LEAD) {
        room += p.burn.lead + MIN_LEAD;
        if (again++ < 3) s--;
        continue;
      }
      if (p && (!close || p.miss < close.miss)) close = p;
      if (close && close.miss < body.radius * CLOSE) break;
    }
    if (!close) return { why: 'no way down onto it from this orbit' };
    if (close.miss > body.radius * WIDE) return { why: 'the nearest this orbit gives is ' + Math.round(close.miss) + ' km off - change orbit and try again' };
    return close;
  }

  /* Fly it, see how far off it lands, aim that much the other way. The air
   * drops her short and a giant next door pulls her aside; both come out
   * here. How far the landing moves for a change of aim is not always one
   * for one, so it is measured as it goes (Broyden's rule on `J`, the aim
   * and the miss both laid flat on the ground at the target). */
  function settle(ship, sys, t, target, body, tn, steep) {
    var Sim = global.Sim, at = Sim.nodePlan(ship, sys, t, Sim.makeNode(tn, {}), { maxSteps: 20000 });
    if (!at || at.body !== body) return null;
    var n = unit(target), east = V.cross({ x: 0, y: 0, z: 1 }, n);
    east = V.len(east) > 1e-6 ? V.norm(east) : { x: 1, y: 0, z: 0 };
    var north = V.cross(n, east);
    var u = [0, 0], J = [1, 0, 0, 1], was = null, best = null;
    for (var i = 0; i < 12; i++) {
      var v = V.norm(V.add(n, V.add(V.scale(east, u[0]), V.scale(north, u[1]))));
      var k = shot(Sim, body, sys, tn, at.basis.rel, at.basis.vrel,
                   { lat: Math.asin(Math.max(-1, Math.min(1, v.z))), lon: Math.atan2(v.y, v.x) }, steep);
      var burn = k && Sim.nodeBurn(ship, k.cost);
      var down = k && fallAfter(ship, sys, tn, at.pos, at.vel, k.dv, burn, body, k.tau * 2 + 900);
      if (!down) {
        if (!was) break;
        u = [(u[0] + was.u[0]) / 2, (u[1] + was.u[1]) / 2];     // too far that way: half of it
        continue;
      }
      var miss = apart(body, down, target);
      if (!best || miss < best.miss) {
        best = { t: tn, dv: Sim.nodeAxesOf(at.basis, k.dv), magnitude: k.cost, burn: burn,
                 body: body, down: down, miss: miss };
      }
      if (miss < body.radius * CLOSE * 0.2) break;
      var g = unit(down), m = [V.dot(g, east), V.dot(g, north)];
      if (V.dot(g, n) < 0) break;                               // the far side: no flat map covers it
      if (was) {
        var du = [u[0] - was.u[0], u[1] - was.u[1]], dd = du[0] * du[0] + du[1] * du[1];
        if (dd > 1e-16) {
          var r0 = m[0] - was.m[0] - J[0] * du[0] - J[1] * du[1], r1 = m[1] - was.m[1] - J[2] * du[0] - J[3] * du[1];
          J = [J[0] + r0 * du[0] / dd, J[1] + r0 * du[1] / dd, J[2] + r1 * du[0] / dd, J[3] + r1 * du[1] / dd];
        }
      }
      was = { u: u, m: m };
      var det = J[0] * J[3] - J[1] * J[2];
      if (Math.abs(det) < 0.02) { J = [1, 0, 0, 1]; det = 1; }
      var s = [-(J[3] * m[0] - J[1] * m[1]) / det, -(J[0] * m[1] - J[2] * m[0]) / det];
      var len = Math.sqrt(s[0] * s[0] + s[1] * s[1]), cap = Math.min(1, 0.4 / Math.max(len, 1e-12));
      u = [u[0] + s[0] * cap, u[1] + s[1] * cap];
    }
    return best;
  }
  function unit(p) { return { x: Math.cos(p.lat) * Math.cos(p.lon), y: Math.cos(p.lat) * Math.sin(p.lon), z: Math.sin(p.lat) }; }

  /* Where she comes down as things stand: with what is left of a burn under
   * way ({ dv, seconds }), else after the planned node, else on the path she
   * is on. Null when that is not on this world at all. */
  function outlook(ship, sys, t, body, nodePlan, burning) {
    var Sim = global.Sim, air = body.atmosphere ? body.atmosphere.top : 0;
    if (!hasGround(body)) return null;
    if (!burning && nodePlan && nodePlan.body === body && nodePlan.magnitude > 1e-9) {
      if (nodePlan.after.periAlt > air) return null;
      return fallAfter(ship, sys, nodePlan.node.t, nodePlan.pos, nodePlan.vel, nodePlan.dvVec, nodePlan.burn, body, span(nodePlan.after), true);
    }
    var oe = Sim.oscElements(ship, sys, t);
    if (!oe || oe.body !== body || (!burning && oe.periAlt > air)) return null;
    return fall(ship, sys, t, ship.pos, ship.vel, body, span(oe), burning, true);
  }
  function span(oe) { return oe.closed && isFinite(oe.period) ? oe.period * 1.1 : 86400; }

  /* The ground she passes over in the next `seconds`, as places, hands off. */
  function track(ship, sys, t, body, seconds) {
    var Sim = global.Sim, g = Sim.makeShip(ship.pos, ship.vel), out = [], tt = t;
    g.thrust = V.zero();
    for (var n = 0; tt < t + seconds && n < 1000; n++) {
      if (n % 8 === 0) out.push(Sim.landSpot(body, sys, tt, g.pos));
      var h = Sim.suggestedStep(g, sys, tt);
      Sim.stepShip(g, sys, tt, h); tt += h;
      if (V.dist(g.pos, Sim.bodyPosition(body, sys, tt)) < body.radius) break;
    }
    return out;
  }

  /* A target as the game keeps it, or null if it is not one. Save files are
   * read through this too, so nothing in one is taken on trust. */
  function clean(o) {
    if (!o || typeof o !== 'object' || typeof o.body !== 'string') return null;
    if (typeof o.lat !== 'number' || typeof o.lon !== 'number' || !isFinite(o.lat) || !isFinite(o.lon)) return null;
    if (Math.abs(o.lat) > Math.PI / 2 + 1e-9 || Math.abs(o.lon) > TAU) return null;
    return { star: typeof o.star === 'string' || typeof o.star === 'number' ? o.star : null, body: o.body.slice(0, 80),
             lat: o.lat, lon: o.lon, name: typeof o.name === 'string' ? o.name.slice(0, 60) : null };
  }

  global.Reentry = { plan: plan, fall: fall, outlook: outlook, track: track, burnt: burnt, parse: parse, label: label, toXY: toXY, fromXY: fromXY,
                     portsOn: portsOn, hasGround: hasGround, apart: apart, clean: clean };
  if (typeof module !== 'undefined' && module.exports) module.exports = global.Reentry;
})(typeof window !== 'undefined' ? window : globalThis);
