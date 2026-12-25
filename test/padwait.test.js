/* padwait.test.js - your pad is yours until you have cleared it (2026-12-25).
 *
 * Astra: "ships waiting to park at your pad must wait 100 m off the edge of
 * it so the player ship can clear it." Asked of the timetable's own ships at
 * one port of every site model, at the moments they really come down, lie
 * there and leave (Sim.holdPads and giveWay in sim.js):
 *   - while you are on the pad, nobody else is on it, over it or coming up
 *     through it, and nobody waiting is nearer its edge than 100 m;
 *   - they get there, and back, without a jump;
 *   - with nobody claiming it, every ship is exactly where she always was.
 *
 *     node test/padwait.test.js
 */
'use strict';
global.window = global;
var path = require('path'), S = path.join(__dirname, '..', 'src') + path.sep;
['vec3', 'rng', 'kepler', 'economy', 'generate', 'sim', 'hulls', 'ports', 'render', 'combat'].forEach(function (m) { require(S + m + '.js'); });
var Galaxy = require(S + 'galaxy.js'), V = global.V || global.Vec3, Sim = global.Sim, Gen = global.Gen, Render = global.Render;
var pass = 0, fail = 0;
function check(n, c, d) {
  if (c) { pass++; console.log('  ok   ' + n + (d ? '   ' + d : '')); }
  else { fail++; console.log('  FAIL  ' + n + (d ? '   ' + d : '')); }
}
var WAIT = 100, EASE = 19, TOP = 1000;       // metres, seconds, metres of climb looked at

/* One busy port of every site model. */
var ports = [], seen = {}, g = Galaxy.build('kawartha');
for (var si = 0; si < g.stars.length && si < 90; si++) {
  var sys = Gen.generateSystem(g.stars[si].seed, Galaxy.systemOpts(g, g.stars[si]));
  (sys.pads || []).forEach(function (p) {
    if (!p.docking || !p.parentBody || p.seaPlatform) return;
    var id = Render.portModelFor(p) || 'proc';
    if ((seen[id] || 0) >= 1) return;
    var calls = sys.traffic.filter(function (r) { return !r.outboard && (r.to === p.id || r.from === p.id); });
    if (calls.length < 2) return;
    seen[id] = (seen[id] || 0) + 1;
    ports.push({ sys: sys, p: p, id: id, calls: calls });
  });
}

/* Metres, in the port's own frame: out from the middle, and up. */
function at(sys, p, t, pos) {
  var gb = Sim.groundBasis(p, sys, t), r = V.sub(pos, gb.entrance.pos);
  return { e: V.dot(r, gb.east) * 1000, n: V.dot(r, gb.north) * 1000, u: V.dot(r, gb.up) * 1000 };
}
function off(a) { return Math.sqrt(a.e * a.e + a.n * a.n); }
/* A hull as long as she is, however she is turned. */
function reach(o) { return (o.size || 0.03) * 500; }
function player(p) {
  return { hullId: 'talon', dryMass: 42, cargo: {}, cleared: {}, landed: true, landedAt: { pad: p.id }, pos: V.zero(), vel: V.zero() };
}
function flown(sys, p, t, km) {
  var gb = Sim.groundBasis(p, sys, t);
  return { hullId: 'talon', dryMass: 42, cargo: {}, cleared: {}, pos: V.addScaled(gb.entrance.pos, gb.up, km), vel: V.zero() };
}
/* When this ship is a minute off the pad, coming down and going up; and well
 * into her stay. By halving, on the timetable itself. */
function moments(r, p, sys) {
  var out = [], T = r.period, t0 = r.t0 + Math.ceil(-r.t0 / T) * T + T;
  var last = null, n = 400;
  for (var i = 0; i <= n; i++) {
    var t = t0 + T * i / n, st = Sim.trafficState(r, sys, t), here = st.phase === 'moored' && st.to.id === p.id;
    if (last !== null && here !== last) {
      var a = t - T / n, b = t;
      for (var k = 0; k < 40 && b - a > 0.5; k++) {
        var m = (a + b) / 2, sm = Sim.trafficState(r, sys, m);
        if ((sm.phase === 'moored' && sm.to.id === p.id) === last) a = m; else b = m;
      }
      out.push({ t: b, kind: here ? 'in' : 'out' });
      if (here) out.push({ t: b + 900, kind: 'stay' });
    }
    last = here;
  }
  return out;
}

var worst = 1e9, over = [], jumps = [], fast = 0, moved = 0, waited = 0, below = 0, changed = 0, close = 1e9, looks = 0, back = 0;
ports.forEach(function (q) {
  var sys = q.sys, p = q.p, r = p.radius * 1000;
  q.calls.slice(0, 4).forEach(function (route) {
    moments(route, p, sys).forEach(function (mo) {
      looks++;
      /* You are on the pad from before she comes to ten minutes after, then
       * three and a half kilometres up and going. */
      sys._padClaims = null; sys._traffic = null; sys._ships = null;
      var from = mo.t - 150, till = mo.t + 150, end = till + 90, prev = {}, dt = 0.5;
      var me = player(p);
      Sim.holdPads(flown(sys, p, from, 4), sys, from);
      for (var t = from; t <= end; t += dt) {
        Sim.holdPads(t < from + 5 ? flown(sys, p, t, 2) : t < till ? me : flown(sys, p, t, 4), sys, t);
        var claimed = sys._padClaims && sys._padClaims[p.id], spots = [];
        q.calls.forEach(function (rr) {
          /* The rest of the port's ships, every few seconds. */
          if (rr !== route && Math.round((t - from) / dt) % 10) return;
          var o = Sim.trafficState(rr, sys, t), a = at(sys, p, t, o.pos), half = reach(o);
          var keep = sys._padClaims; sys._padClaims = null;
          var raw = Sim.trafficState(rr, sys, t); sys._padClaims = keep;
          var b = at(sys, p, t, raw.pos);
          if (!claimed && (o.pos.x !== raw.pos.x || o.pos.y !== raw.pos.y || o.pos.z !== raw.pos.z)) changed++;
          /* How much faster than her own timetable she is moving. */
          var was = prev[rr.id], d = { e: a.e - b.e, n: a.n - b.n, u: a.u - b.u };
          /* Held below until she was due fifty kilometres off is not a jump
           * anyone can see: from under the ground to a dot. */
          if (was && !(was.hid && off(b) + Math.abs(b.u) > 45000)) {
            var step = Math.sqrt(Math.pow(d.e - was.e, 2) + Math.pow(d.n - was.n, 2) + Math.pow(d.u - was.u, 2)) / (t - was.t);
            /* Her own way is as fast as she flies it; catching it up may add
             * the eased share of what she is behind (smootherstep over 18 s
             * is 0.105 a second at its quickest). */
            var own = Math.sqrt(Math.pow(b.e - was.b.e, 2) + Math.pow(b.n - was.b.n, 2) + Math.pow(b.u - was.b.u, 2)) / (t - was.t);
            var behind = Math.sqrt(b.e * b.e + b.n * b.n + b.u * b.u);
            step -= own + 0.11 * behind;
            if (rr.id !== route.id) step = 0;
            if (step > fast) { fast = step; jumps[0] = [q.id, o.name, o.phase, 'at', (t - mo.t).toFixed(1), mo.kind, step.toFixed(0) + ' m/s'].join(' '); }
          }
          d.t = t; d.b = b; d.hid = a.u + reach(o) < 0;
          prev[rr.id] = d;
          if (t < from + 5 + EASE || t >= till) return;
          var hid = a.u + half < 0;
          if (hid) { below++; return; }
          if (a.u > TOP + half) return;
          if (Math.abs(a.u) > 1e5 || off(a) > 1e5) return;
          waited++;
          if (off(a) - half - r < worst) worst = off(a) - half - r;
          if (off(a) - half - r < WAIT - 0.01) over.push([q.id, o.name, o.phase, 'L', (half * 2).toFixed(0), 'off', (off(a) - half - r).toFixed(0), 'up', a.u.toFixed(0), 'at', (t - mo.t).toFixed(1), mo.kind].join(' '));
          if (o.phase === 'moored') spots.push({ a: a, half: half });
        });
        for (var i = 0; i < spots.length; i++) for (var j = i + 1; j < spots.length; j++) {
          var A = spots[i].a, B = spots[j].a;
          close = Math.min(close, Math.sqrt(Math.pow(A.e - B.e, 2) + Math.pow(A.n - B.n, 2)));
        }
      }
      back += sys._padClaims && sys._padClaims[p.id] ? 1 : 0;
    });
  });
});
console.log('  ' + ports.length + ' kinds of port, ' + looks + ' comings, stays and goings, ' + waited + ' waiting samples, ' + below + ' below');
check('every kind of ground port was looked at', ports.length >= 20, ports.length + '');
check('nobody is within 100 m of the edge of a pad you are on', waited > 0 && !over.length, 'nearest ' + worst.toFixed(1) + ' m' + (over.length ? '; ' + over.length + ': ' + over.slice(0, 6).join(' | ') : ''));
check('no two of them wait in the same place', close > 60, close.toFixed(0) + ' m apart');
check('nothing jumps on the way out there or back', fast < 120, jumps[0]);
check('unclaimed, every ship is where she always was', changed === 0 && back === 0, changed + ' moved, ' + back + ' still held');

/* A SEA PLATFORM shares its pads out by the timetable, and with the deck
 * full the last one it gives away is yours. Every ship found on it. */
var yours = 0, near = 1e9, others = 0, rigs = 0, floor = Gen.seaLayout().reach;
for (si = 0; si < g.stars.length && si < 90 && rigs < 16; si++) {
  var sw = Gen.generateSystem(g.stars[si].seed, Galaxy.systemOpts(g, g.stars[si]));
  (sw.pads || []).forEach(function (p) {
    if (!p.seaPlatform || !p.docking || !p.parentBody) return;
    rigs++;
    var me = player(p), berth = Sim.assignBerth(me, p);
    me.departed = { port: p.id, berth: berth, surface: true };
    for (var k = 0; k < 40; k++) {
      var t = k * 9001 + 100;
      sw.traffic.forEach(function (r) {
        if (r.to !== p.id && r.from !== p.id) return;
        sw._padClaims = null;
        var raw = Sim.trafficState(r, sw, t);
        if (raw.phase !== 'moored' || raw.to !== p) return;
        Sim.holdPads(me, sw, t);
        var o = Sim.trafficState(r, sw, t);
        if (Sim.seaTrafficPad(p, sw, t, r) === berth) { yours++; near = Math.min(near, off(at(sw, p, t, o.pos)) - reach(o) - floor * 1000); }
        else if (V.dist(o.pos, raw.pos) > 0) others++;
      });
    }
  });
}
check('at a sea platform the ship given your pad waits 100 m off the rig', yours > 5 && near > WAIT - 0.01, yours + ' of them, nearest ' + near.toFixed(1) + ' m');
check('and the ships on the other pads stay on them', others === 0, others + ' moved');
console.log('\n' + pass + ' passed' + (fail ? ', ' + fail + ' FAILED' : ''));
process.exit(fail ? 1 : 0);
