/* berthrail.js - what carries her through a station (2026-12-24).
 *
 * Astra: "It's probably like the invisible rail the ship rides while taking
 * um, being taken down an elevator shaft into a station."
 *
 * It was. The docking ride (Sim.arrivalPose) is a path, and on its lifts
 * there is a car under her; but between the lifts, and down the throat from
 * the doors to her stand, nothing had ever been modelled to carry her.
 * Measured across the station designs, casting straight down from her keel
 * all the way in: about half of every routed ride she crossed the
 * station's halls 5 to 400 m over the floor with nothing under her at all.
 *
 * So the way in gets the thing it has always been called. Three parts:
 *
 *   THE TRACK, on every stretch that is level or nearly: two rails on ties
 *   on a box beam, a lamp every so often, a pylon to the floor (or a pair of
 *   hangers to the roof, whichever is nearer) wherever there is one in reach.
 *   THE GUIDES, on every stretch that climbs or drops: a rail up either
 *   side of the way she goes, clear of her wingtips, tied back to the wall.
 *   THE CARRIAGE under her feet the whole way: a level deck with hazard
 *   edges, on a bogie on the track, with an arm out to each guide between
 *   them. It waits where she sets down in the bay, on the bay's stand or on
 *   its own legs, or an arm from the stand, takes her from there, and is
 *   under her until she is on her stand.
 *
 * NOTHING HERE DECIDES WHERE SHE GOES. The way is read off the ride itself
 * (Sim.rideWay), so it is under her whatever the ride becomes, and a change
 * to the ride moves the track with it. No random draw is made: the same way
 * is the same track.
 *
 * WHERE THERE IS NO TRACK. In any part a pilot can fly: the approach, the
 * doors, the bay she lands in and the green outline on its deck are clear
 * (Sim.rideWay, `out`), and the track starts behind the inner gate. On a
 * lift: the car is what carries her, and it has its own shaft; the carriage
 * stands on the car, on jacks where the car is lower than her feet (render.js
 * drawBerthRail). And in the line of every door leaf the way goes through
 * (`gaps`), because a door has to shut across it.
 *
 * It is drawn, not solid. The track is behind an inner gate that is shut
 * whenever the ship is her pilot's; the carriage waiting in the bay is all
 * below where her feet come to rest.
 *
 * Built once a ride and then three or four meshes a frame. Metres,
 * in the station's own frame - x east, y north, z up, off its middle - until
 * the last step, which divides by the radius as every station mesh is kept.
 */
(function (global) {
  'use strict';

  /* Everything hangs off the plane her feet are on, and is under it. */
  var SKIN = 0.06;                 // the deck's top over that plane: under her pads, never fighting a floor
  var DECK_T = 0.5;                // the deck
  var RAIL_TOP = -1.3, RAIL_H = 0.45, RAIL_W = 0.4, GAUGE = 4.4;
  var TIE_H = 0.3, TIE_W = 0.7, BEAM_W = 1.8, BEAM_H = 1.5;
  var UNDER = RAIL_TOP - RAIL_H - TIE_H - BEAM_H;          // the underside of it all
  var STEEP = 0.14;                // a climb over 8 degrees rides the guides: a level deck on a track that steep would be in it
  var SHORT = 6;                   // m: a stretch shorter than this gets nothing of its own
  var TIE_EVERY = 11, TIES = 420;  // m between ties, and the most of them one way may have
  var PYLON_EVERY = 64, PYLONS = 110, PYLON_MAX = 320, HANGER_MAX = 140;
  var LAMP_EVERY = 44;
  var BRACKET_EVERY = 72, BRACKET_MAX = 240;

  var STEEL = '#8d97a3', DARK = '#5a626d', TIE = '#6a737e', PLATE = '#6b7480';
  var YEL = '#d9a820', BLK = '#1a1b1d', LAMP = '!#ffc766', TAIL = '!#ff5a3c';

  function sub(a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
  function mad(a, d, k) { return [a[0] + d[0] * k, a[1] + d[1] * k, a[2] + d[2] * k]; }
  function len(a) { return Math.sqrt(a[0] * a[0] + a[1] * a[1] + a[2] * a[2]); }
  function unit(a) { var l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }
  function dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
  function cross(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }

  function mesh() { return { v: [], f: [], c: [] }; }
  /* A box between two points, `w` across and `h` high, hung so that its top
   * is `top` over the line. `s` is its sideways axis, square to the run. */
  function bar(m, a, b, s, w, h, top, col) {
    var d = unit(sub(b, a)), u = cross(s, d), n = m.v.length, i;
    if (u[2] < 0 || (Math.abs(u[2]) < 1e-6 && top < 0 && dot(u, [0, 0, 1]) < 0)) u = [-u[0], -u[1], -u[2]];
    [a, b].forEach(function (p) {
      [[-1, 0], [1, 0], [1, -1], [-1, -1]].forEach(function (q) {
        m.v.push(mad(mad(p, s, q[0] * w / 2), u, top + q[1] * h));
      });
    });
    var Q = [[0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7], [0, 3, 2, 1], [4, 5, 6, 7]];
    for (i = 0; i < 6; i++) {
      m.f.push([n + Q[i][0], n + Q[i][1], n + Q[i][2]], [n + Q[i][0], n + Q[i][2], n + Q[i][3]]);
      m.c.push(col, col);
    }
  }
  /* An upright (or any strut) from a to b, square, `w` thick. */
  function strut(m, a, b, w, col) {
    var d = unit(sub(b, a)), s = Math.abs(d[2]) > 0.9 ? [1, 0, 0] : unit(cross(d, [0, 0, 1]));
    s = unit(sub(s, mad([0, 0, 0], d, dot(s, d))));
    bar(m, a, b, s, w, w, w / 2, col);
  }
  function flat(d) { var h = Math.hypot(d[0], d[1]); return h > 1e-6 ? [d[0] / h, d[1] / h, 0] : null; }

  /* The way, cut into stretches: [{ kind: 'track' | 'guide', pts, side,
   * off }], from its samples. A sample is { p: [x, y, z] of her feet, f and
   * r: her nose and her right on the level, car, out }. */
  function stretches(way) {
    var out = [], cur = null, i;
    for (i = 1; i < way.length; i++) {
      var a = way[i - 1], b = way[i], d = sub(b.p, a.p), l = len(d);
      if (l < 0.02) continue;
      if (a.car || b.car || a.out || b.out) { cur = null; continue; }
      var kind = Math.abs(d[2]) / l > STEEP ? 'guide' : 'track';
      if (!cur || cur.kind !== kind) { cur = { kind: kind, pts: [a.p], from: a, len: 0, i0: i - 1 }; out.push(cur); }
      cur.pts.push(b.p); cur.len += l; cur.i1 = i;
    }
    /* A dip or a rise too short to be a climb of its own belongs to the
     * track either side of it. */
    var keep = [];
    out.forEach(function (s) {
      var last = keep[keep.length - 1];
      if (last && last.i1 === s.i0 && (s.len < SHORT || (last.kind === s.kind))) {
        if (last.kind === 'track' && s.kind === 'track') { last.pts = last.pts.concat(s.pts.slice(1)); last.len += s.len; last.i1 = s.i1; return; }
      }
      if (s.len >= SHORT) keep.push(s);
    });
    keep.forEach(function (s) { s.pts = simplify(s.pts, 0.12); });
    return keep;
  }
  /* The corners of a line, to `e` metres (Douglas-Peucker). */
  function simplify(P, e) {
    if (P.length < 3) return P.slice();
    var a = P[0], b = P[P.length - 1], d = sub(b, a), l = len(d), far = 0, at = 0;
    for (var i = 1; i < P.length - 1; i++) {
      var q = sub(P[i], a), t = l > 1e-9 ? Math.max(0, Math.min(1, dot(q, d) / (l * l))) : 0;
      var o = len(sub(q, mad([0, 0, 0], d, t)));
      if (o > far) { far = o; at = i; }
    }
    if (far <= e) return [a, b];
    return simplify(P.slice(0, at + 1), e).slice(0, -1).concat(simplify(P.slice(at), e));
  }

  function inBox(p, bx, pad) {
    return p[0] > bx.min[0] - pad && p[0] < bx.max[0] + pad && p[1] > bx.min[1] - pad && p[1] < bx.max[1] + pad &&
           p[2] > bx.min[2] - pad && p[2] < bx.max[2] + pad;
  }
  /* A straight run a-b less what of it is in the way of a door: [[a, b]...].
   * or of her: `inWay` is sweepOf's. `probe` is where across the run to ask
   * (the rail lines, the beam). */
  function clearOf(a, b, gaps, probe, inWay, pad) {
    var d = sub(b, a), l = len(d), out = [], open = null, n = Math.max(1, Math.ceil(l)), k;
    var near = gaps.filter(function (g) {
      for (var x = 0; x < 3; x++) if (Math.max(a[x], b[x]) < g.min[x] - 30 || Math.min(a[x], b[x]) > g.max[x] + 30) return false;
      return true;
    });
    /* Asked of the box the probes themselves run in: the track right under
     * her is below all of her, and that is nearly all of the track. */
    var lo = [], hi = [];
    for (k = 0; k < 3; k++) {
      var o0 = Math.min.apply(null, probe.map(function (o) { return o[k]; })), o1 = Math.max.apply(null, probe.map(function (o) { return o[k]; }));
      lo.push(Math.min(a[k], b[k]) + o0 - pad); hi.push(Math.max(a[k], b[k]) + o1 + pad);
    }
    var her = inWay.near(lo, hi, 0);
    if (!near.length && !her.length) return [[a, b]];
    for (k = 0; k <= n; k++) {
      var p = mad(a, d, k / n);
      var shut = probe.some(function (o) {
        var q = [p[0] + o[0], p[1] + o[1], p[2] + o[2]];
        return near.some(function (g) { return inBox(q, g, 1.2); }) || (her.length && inWay.hits(q, her, pad));
      });
      if (!shut && open === null) open = k;
      if ((shut || k === n) && open !== null) {
        var e = shut ? k - 1 : k;
        if ((e - open) / n * l > 1) out.push([mad(a, d, open / n), mad(a, d, e / n)]);
        open = null;
      }
    }
    return out;
  }

  /* THE ROOM SHE TAKES UP, all the way along: a box as long, as wide and as
   * tall as she is, carried from each sample of the way to the next at the
   * heading she has there. Nothing is built in it. Without this the foot of
   * a climb's guides stood across the track she leaves by, and a pylon could
   * come down through a room she is lifted through (measured on every
   * design: test/berthrail.test.js). Exact for a straight carry: each side of
   * the box is a line in how far along she is, so a point is in her way when
   * the three spans of it overlap. */
  var SKIRT = 0.5;                 // m over her feet it starts
  var BY_GUIDE = 0.25, BY_TRACK = 1.1;   // m kept clear about her
  function sweepOf(way, hl, hw, ht) {
    var segs = [], far = Math.hypot(hl, hw) + 3;
    for (var i = 1; i < way.length; i++) {
      var a = way[i - 1], b = way[i];
      if (a.out && b.out) continue;
      var sg = { a: a.p, d: sub(b.p, a.p), f: [a.f], lo: [0, 0, 0], hi: [0, 0, 0] };
      [b.f, a.g, b.g].forEach(function (n) { if (n && !sg.f.some(function (o) { return dot(o, n) > 0.9999; })) sg.f.push(n); });
      for (var x = 0; x < 3; x++) {
        sg.lo[x] = Math.min(a.p[x], b.p[x]) + (x < 2 ? -far : SKIRT);
        sg.hi[x] = Math.max(a.p[x], b.p[x]) + (x < 2 ? far : ht + 3);
      }
      segs.push(sg);
    }
    function span(o, v, lo, hi, w) {   // lo < o - v t < hi, for t in w
      if (Math.abs(v) < 1e-9) return o > lo && o < hi;
      var p = (o - hi) / v, q = (o - lo) / v;
      w[0] = Math.max(w[0], Math.min(p, q)); w[1] = Math.min(w[1], Math.max(p, q));
      return w[0] < w[1];
    }
    return {
      near: function (a, b, pad) {
        return segs.filter(function (s) {
          for (var x = 0; x < 3; x++) if (Math.max(a[x], b[x]) + pad < s.lo[x] || Math.min(a[x], b[x]) - pad > s.hi[x]) return false;
          return true;
        });
      },
      hits: function (p, list, pad) {
        for (var i = 0; i < list.length; i++) {
          var s = list[i], o = sub(p, s.a);
          for (var k = 0; k < s.f.length; k++) {
            var f = s.f[k], w = [0, 1];
            if (span(o[2], s.d[2], SKIRT, ht + pad, w) &&
                span(o[0] * f[0] + o[1] * f[1], s.d[0] * f[0] + s.d[1] * f[1], -hl - pad, hl + pad, w) &&
                span(o[0] * f[1] - o[1] * f[0], s.d[0] * f[1] - s.d[1] * f[0], -hw - pad, hw + pad, w)) return true;
          }
        }
        return false;
      }
    };
  }

  /* THE BAY IS HERS TO MOVE ABOUT IN, so the track starts behind its inner
   * gate and not at the stand: the carriage crosses the bay's deck on its own
   * wheels. Cuts what is short of the first gate off the stretches, and
   * answers how many metres that was. Where the lift is in the bay itself (a
   * ring's), everything short of the lift; where the bay opens on a hall
   * with no gate between (a cradle's), as far in as other bays' gates are. */
  var LIFT_IN_BAY = 150, BAY_DEEP = 300;   // m from where she sets down
  function behindTheGate(S, way, gaps) {
    var first = way.filter(function (s) { return !s.out; })[0], cut = 0, i;
    if (!S.length || !first || first.car || len(sub(S[0].pts[0], first.p)) > 3) return 0;
    var lift = 0;
    for (i = 1; i < way.length; i++) if (!way[i].out && !way[i - 1].out) { if (way[i].car) break; lift += len(sub(way[i].p, way[i - 1].p)); }
    if (lift < LIFT_IN_BAY) {
      while (S.length && cut < lift - 0.5) cut += S.shift().len;
      return cut;
    }
    var cross = gates(S, gaps, lift);
    var upTo = cross === null ? BAY_DEEP : cross;
    while (S.length && cut + S[0].len <= upTo) cut += S.shift().len;
    if (S.length) {
      var P = S[0].pts, left = upTo - cut;
      while (P.length > 2 && len(sub(P[1], P[0])) <= left) { left -= len(sub(P[1], P[0])); P = P.slice(1); }
      S[0].pts = [mad(P[0], unit(sub(P[1], P[0])), left)].concat(P.slice(1));
      S[0].len -= upTo - cut;
    }
    return upTo;
  }
  /* How far along she is clear of the first gate she goes through, or null
   * for none short of the lift. */
  function gates(S, gaps, lift) {
    var run = 0, inGate = false, i, k;
    for (var s = 0; s < S.length; s++) for (i = 1; i < S[s].pts.length; i++) {
      var a = S[s].pts[i - 1], d = sub(S[s].pts[i], a), l = len(d), n = Math.max(1, Math.ceil(l));
      for (k = 0; k <= n; k++) {
        if (run + l * k / n > lift) return null;
        var p = mad(a, d, k / n), hit = gaps.some(function (g) { return inBox([p[0], p[1], p[2] + 1.5], g, 1.2) || inBox([p[0], p[1], p[2] + 9], g, 1.2); });
        if (hit) { inGate = true; continue; }
        if (!inGate) continue;
        return run + l * k / n;
      }
      run += l;
    }
    return null;
  }

  /* `spec`: way (above), radius (m), halfL, halfW and tall (hers, m), gaps (boxes
   * a door leaf stands in or sweeps, m), hit(a, b) -> the share of a-b to
   * the station's nearest wall, or null for none. */
  function build(spec) { var g = buildJob(spec), o; do { o = g.next(); } while (!o.done); return o.value; }
  /* The same in slices, a few metres of it a step, for main.js to build over
   * a run of frames: a long way is a tenth of a second's work. */
  function* buildJob(spec) {
    var S = stretches(spec.way), m = mesh(), gaps = spec.gaps || [], bay = behindTheGate(S, spec.way, spec.gaps || []), hit = spec.hit || function () { return null; };
    if (!S.length) return null;
    /* Where the station takes her on: the carriage waits there for her. */
    var first = spec.way.filter(function (s) { return !s.out; })[0];
    function reach(p, d, max) { var h = hit(p, mad(p, d, max)); return h === null ? Infinity : h * max; }
    var total = 0, tracked = 0;
    S.forEach(function (s) { total += s.len; if (s.kind === 'track') tracked += s.len; });
    var tieEvery = Math.max(TIE_EVERY, tracked / TIES), pylEvery = Math.max(PYLON_EVERY, tracked / PYLONS);
    var stats = { track: 0, guide: 0, pylons: 0, hangers: 0, brackets: 0, gaps: 0 };

    /* Would a strut from a to b stand in her way anywhere on the ride, or in
     * a door's? */
    var inWay = sweepOf(spec.way, spec.halfL, spec.halfW, spec.tall);
    function blocks(a, b, w) {
      var list = inWay.near(a, b, 1), d = sub(b, a), n = Math.max(1, Math.ceil(len(d) / 2));
      for (var k = 0; k <= n; k++) {
        var p = mad(a, d, k / n);
        if (list.length && inWay.hits(p, list, w / 2 + 0.3)) return true;
        for (var g = 0; g < gaps.length; g++) if (inBox(p, gaps[g], w / 2 + 0.3)) return true;
      }
      return false;
    }

    for (var si = 0; si < S.length; si++) {
      if (S[si].kind === 'track') yield* track(S[si]); else yield* guide(S[si]);
    }

    function* track(s) {
      var toTie = 0, toPyl = pylEvery * 0.4, toLamp = LAMP_EVERY * 0.5;
      for (var i = 1; i < s.pts.length; i++) {
        var a = s.pts[i - 1], b = s.pts[i], d = unit(sub(b, a)), h = flat(d), side = [-h[1], h[0], 0];
        /* Run each length on a little into the next at a corner, so the
         * outside of the turn is closed. */
        var A = i > 1 ? mad(a, d, -0.6) : a, B = i < s.pts.length - 1 ? mad(b, d, 0.6) : b;
        var half = GAUGE / 2;
        var probe = [];
        [-half, 0, half].forEach(function (k) { [RAIL_TOP, UNDER].forEach(function (z) { probe.push([side[0] * k, side[1] * k, z]); }); });
        var runs = clearOf(A, B, gaps, probe, inWay, BY_TRACK);
        yield;
        stats.gaps += Math.max(0, runs.length - 1);
        for (var ri = 0; ri < runs.length; ri++) {
          var P = runs[ri][0], Q = runs[ri][1], L = len(sub(Q, P)), k;
          stats.track += L;
          [-half, half].forEach(function (o) { bar(m, mad(P, side, o), mad(Q, side, o), side, RAIL_W, RAIL_H, RAIL_TOP, STEEL); });
          bar(m, P, Q, side, BEAM_W, BEAM_H, RAIL_TOP - RAIL_H - TIE_H, DARK);
          for (k = toTie; k < L; k += tieEvery) bar(m, mad(P, d, Math.max(0, k - TIE_W / 2)), mad(P, d, Math.min(L, k + TIE_W / 2)), side, GAUGE + 1.6, TIE_H, RAIL_TOP - RAIL_H, TIE);
          toTie = k - L;
          for (k = toLamp; k < L; k += LAMP_EVERY) [-1, 1].forEach(function (g) {
            var c = mad(mad(P, d, k), side, g * (half + 0.75));
            bar(m, mad(c, d, -0.22), mad(c, d, 0.22), side, 0.3, 0.34, RAIL_TOP - RAIL_H + 0.34, LAMP);
          });
          toLamp = k - L;
          for (k = toPyl; k < L; k += pylEvery) { stand(mad(P, d, k), d, side); yield; }
          toPyl = k - L;
          /* Where it stops, at a door or a lift, the ends are striped. */
          [[P, d], [Q, mad([0, 0, 0], d, -1)]].forEach(function (e) {
            for (var q = 0; q < 6; q++) {
              var o = (q - 2.5) * (GAUGE + 1.6) / 6, c = mad(e[0], side, o);
              bar(m, mad(c, e[1], -0.05), mad(c, e[1], 0.5), side, (GAUGE + 1.6) / 6, 0.5, RAIL_TOP - RAIL_H + 0.1, q % 2 ? BLK : YEL);
            }
          });
        }
      }
    }
    /* Down to a floor or up to a roof, whichever is nearer. */
    function stand(p, d, side) {
      var top = [p[0], p[1], p[2] + UNDER];
      var down = reach([p[0], p[1], top[2] - 0.3], [0, 0, -1], PYLON_MAX);
      if (down < 0.6) return;                      // it is lying on the floor
      var out = Math.max(spec.halfW, spec.halfL * 0.6) + 4;
      var h0 = mad(p, side, out), h1 = mad(p, side, -out);
      var up = Math.max(reach(h0, [0, 0, 1], HANGER_MAX), reach(h1, [0, 0, 1], HANGER_MAX));
      if (down <= up && down < PYLON_MAX) {
        var foot = [p[0], p[1], top[2] - 0.3 - down], w = Math.min(4.5, 1.3 + down * 0.012);
        if (blocks(top, foot, w * 1.8)) return;
        strut(m, top, foot, w, STEEL);
        bar(m, mad(foot, d, -w * 0.9), mad(foot, d, w * 0.9), side, w * 1.8, 0.4, 0.4, DARK);
        /* A head to it, as wide as the track. */
        bar(m, mad(top, d, -w / 2), mad(top, d, w / 2), side, GAUGE + 1.2, 0.8, 0, STEEL);
        stats.pylons++;
        return;
      }
      if (!(up < HANGER_MAX)) return;
      if (reach(p, side, out) < out || reach(p, mad([0, 0, 0], side, -1), out) < out) return;   // a wall inboard of them
      var z = p[2] + UNDER + 0.4;
      if ([h0, h1].some(function (q) { return blocks([q[0], q[1], z], [q[0], q[1], z + HANGER_MAX], 0.7); }) ||
          blocks([h0[0], h0[1], z], [h1[0], h1[1], z], 1.2)) return;
      bar(m, mad([p[0], p[1], z], d, -0.6), mad([p[0], p[1], z], d, 0.6), side, out * 2 + 1.2, 0.9, 0, STEEL);
      [h0, h1].forEach(function (q) {
        var u = reach([q[0], q[1], z], [0, 0, 1], HANGER_MAX + 20);
        if (isFinite(u)) strut(m, [q[0], q[1], z], [q[0], q[1], z + u], 0.7, STEEL);
      });
      stats.hangers++;
    }

    /* A rail up each side of a climb. Which sides: hers, if there is room
     * between her and the wall there, else fore and aft of her. */
    function* guide(s) {
      var P = s.pts, a = P[0], b = P[P.length - 1], w = s.from, best = null;
      var run = flat(sub(b, a)), level = Math.hypot(b[0] - a[0], b[1] - a[1]), rise = Math.abs(b[2] - a[2]);
      /* On a slope the rails go up either side of the way itself. */
      var tries = run && level > rise * 0.05 ? [[-run[1], run[0], 0]] : [w.r, w.f];
      tries.forEach(function (sd) {
        if (best || !sd) return;
        var ext = Math.abs(dot(sd, w.r)) * spec.halfW + Math.abs(dot(sd, w.f)) * spec.halfL, room = Infinity;
        for (var k = 0; k <= 10; k++) {
          var t = 0.04 + 0.92 * k / 10, p = along(P, t);
          room = Math.min(room, reach(p, sd, ext + 6), reach(p, mad([0, 0, 0], sd, -1), ext + 6));
        }
        var off = Math.min(ext + 2.5, room - 0.8);
        if (off >= ext + 0.75) best = { side: sd, off: off };
      });
      if (!best) return;
      s.side = best.side; s.off = best.off;
      for (var i = 1; i < P.length; i++) {
        var d = unit(sub(P[i], P[i - 1]));
        yield;
        [-1, 1].forEach(function (g) {
          var A = mad(P[i - 1], s.side, g * s.off), B = mad(P[i], s.side, g * s.off);
          var fwd = unit(cross(d, s.side)), flanges = [];
          [-0.45, 0.45].forEach(function (x) { [-0.66, 0.66].forEach(function (y) { flanges.push(mad(mad([0, 0, 0], s.side, x), fwd, y)); }); });
          clearOf(A, B, gaps, flanges, inWay, BY_GUIDE).forEach(function (r) {
            /* An I of three plates: a rail that reads as one end on. */
            var P0 = r[0], P1 = r[1], L = len(sub(P1, P0));
            stats.guide += L;
            bar(m, P0, P1, s.side, 0.35, 1.1, 0.55, STEEL);
            [-0.55, 0.55].forEach(function (o) { bar(m, mad(P0, fwd, o), mad(P1, fwd, o), s.side, 0.9, 0.22, 0.11, DARK); });
            for (var k = BRACKET_EVERY / 2; k < L; k += BRACKET_EVERY) {
              var c = mad(P0, d, k), o = [s.side[0] * g, s.side[1] * g, 0], far = reach(mad(c, o, 0.5), o, BRACKET_MAX);
              if (isFinite(far) && !blocks(mad(c, o, 0.2), mad(c, o, 0.5 + far), 0.5)) { strut(m, mad(c, o, 0.2), mad(c, o, 0.5 + far), Math.min(1.6, 0.5 + far * 0.008), DARK); stats.brackets++; }
              var lm = mad(c, d, 3);
              if (!blocks(lm, mad(lm, d, 0.8), 0)) strut(m, lm, mad(lm, d, 0.8), 1.3, LAMP);
            }
          });
        });
      }
    }

    /* THE CARRIAGE. As big as her: a third of her length either way of her
     * middle and most of the width her legs stand on. */
    var hl = Math.max(4.5, Math.min(70, spec.halfL * 0.72)), hw = Math.max(3.2, Math.min(34, spec.halfW * 0.5));
    var deck = mesh(), X = [1, 0, 0], q;
    /* Its frame: x to her right, y along her nose, z up. */
    bar(deck, [0, -hl, 0], [0, hl, 0], X, hw * 2, DECK_T, SKIN, PLATE);
    var nS = Math.max(4, Math.round(hl / 1.6));
    [-1, 1].forEach(function (g) {
      for (q = 0; q < nS * 2; q++) {
        var y0 = -hl + q * hl / nS;
        bar(deck, [g * (hw + 0.2), y0, 0], [g * (hw + 0.2), y0 + hl / nS, 0], X, 0.4, DECK_T + 0.16, SKIN + 0.02, q % 2 ? BLK : YEL);
      }
      [-1, 1].forEach(function (e) {
        bar(deck, [g * (hw - 0.5), e * hl, 0], [g * (hw - 0.5), e * (hl + 0.5), 0], X, 0.7, 0.45, 0, e > 0 ? LAMP : TAIL);
      });
    });
    var bogie = mesh(), bl = Math.max(3, Math.min(hl * 0.8, 22));
    /* The bogie turns with the track, not with her. */
    bar(bogie, [0, -bl, 0], [0, bl, 0], X, GAUGE * 0.62, 0.55, -DECK_T + SKIN, DARK);
    for (var e = -1; e <= 1; e += 2) {
      for (var g = -1; g <= 1; g += 2) {
        bar(bogie, [g * GAUGE / 2, e * bl * 0.72 - 1.1, 0], [g * GAUGE / 2, e * bl * 0.72 + 1.1, 0], X, 0.6, 0.8, RAIL_TOP + 0.8, BLK);
      }
    }
    /* And an arm out to each guide, a pair for each climb. */
    S.forEach(function (s) {
      if (s.kind !== 'guide' || !s.side) return;
      var am = mesh();
      [-1, 1].forEach(function (g) {
        var a = mad([0, 0, -0.35], s.side, g * Math.min(hw * 0.6, s.off * 0.3)), b = mad([0, 0, -0.35], s.side, g * (s.off - 0.5));
        strut(am, a, b, 0.7, STEEL);
        strut(am, mad(b, [0, 0, 1], -1.2), mad(b, [0, 0, 1], 1.2), 0.9, YEL);
      });
      s.arms = am;
    });

    /* Its own colours in every dock: hazard gold is gold whoever's flag is up
     * (render.js accented, noAccent). */
    var R = spec.radius;
    function done(o) { return o.f.length ? { v: o.v.map(function (p) { return [p[0] / R, p[1] / R, p[2] / R]; }), f: o.f, c: o.c, noAccent: true } : null; }
    S.forEach(function (s) { if (s.arms) s.arms = done(s.arms); });
    return { track: done(m), deck: done(deck), bogie: done(bogie), hl: hl, hw: hw, radius: R, stretches: S, home: first.p, nose: first.f, bay: bay, stats: stats, length: total };
  }
  /* The carriage's four jacks, down `drop` metres from her feet to the car
   * it is standing on, in the deck's own frame. */
  function jacks(kit, drop) {
    var m = mesh(), x = kit.hw - 0.9, y = kit.hl * 0.78, R = kit.radius, w = Math.min(1.1, 0.5 + kit.hw * 0.04);
    [-1, 1].forEach(function (g) {
      [-1, 1].forEach(function (e) {
        var c = [g * x, e * y, 0];
        strut(m, mad(c, [0, 0, 1], SKIN - DECK_T), mad(c, [0, 0, 1], -drop), w, STEEL);
        strut(m, mad(c, [0, 0, 1], SKIN - DECK_T), mad(c, [0, 0, 1], -Math.max(DECK_T, drop * 0.45)), w * 1.5, DARK);
        bar(m, [c[0], c[1] - w, -drop], [c[0], c[1] + w, -drop], [1, 0, 0], w * 2, 0.2, 0.2, YEL);
      });
      if (drop > 3) strut(m, [g * x, -y, -drop * 0.8], [g * x, y, SKIN - DECK_T - 0.4], 0.4, DARK);
    });
    return { v: m.v.map(function (p) { return [p[0] / R, p[1] / R, p[2] / R]; }), f: m.f, c: m.c, drop: drop, noAccent: true };
  }
  /* An arm out from the bay's stand to the carriage, where there is no floor
   * for its legs: two box beams with a lattice between, all of it under her
   * feet. `to`: from the carriage to the stand's kerb, m; built off the kerb. */
  function arm(kit, to) {
    var m = mesh(), R = kit.radius, L = Math.hypot(to[0], to[1]), top = SKIN - DECK_T, n = Math.max(1, Math.round(L / 6)), i;
    if (L > 0.5) {
      var d = [-to[0] / L, -to[1] / L, 0], s = [d[1], -d[0], 0], w = Math.min(kit.hl, kit.hw) * 0.7;
      var P = function (a, e) { return [d[0] * a + s[0] * e * w, d[1] * a + s[1] * e * w, 0]; };
      [-1, 1].forEach(function (e) {
        bar(m, P(-1.5, e), P(L, e), s, 0.7, 1.3, top, STEEL);
        bar(m, P(-0.4, e), P(0.8, e), s, 1.1, 1.7, top + 0.05, YEL);
      });
      for (i = 0; i < n; i++) {
        var a = L * i / n, b = L * (i + 1) / n, z = mad([0, 0, 0], [0, 0, 1], top - 0.65);
        strut(m, sub(P(a, i % 2 ? 1 : -1), mad([0, 0, 0], z, -1)), sub(P(b, i % 2 ? -1 : 1), mad([0, 0, 0], z, -1)), 0.35, DARK);
      }
    }
    return { v: m.v.map(function (p) { return [p[0] / R, p[1] / R, p[2] / R]; }), f: m.f, c: m.c, noAccent: true };
  }
  function along(P, t) {
    var L = [], tot = 0, i;
    for (i = 1; i < P.length; i++) { L.push(len(sub(P[i], P[i - 1]))); tot += L[i - 1]; }
    t *= tot;
    for (i = 0; i < L.length; i++) { if (t <= L[i] || i === L.length - 1) return mad(P[i], sub(P[i + 1], P[i]), L[i] > 0 ? Math.min(1, t / L[i]) : 0); t -= L[i]; }
    return P[P.length - 1];
  }

  /* Where the carriage is for her feet at `p` (m): under her anywhere the
   * station has her, and waiting where it takes her on until then (`out`).
   * { p, dir (the track's way, or null), stretch } */
  function at(kit, p, out) {
    var here = out ? kit.home : p, best = null, bd = Infinity;
    kit.stretches.forEach(function (s) {
      for (var i = 1; i < s.pts.length; i++) {
        var a = s.pts[i - 1], d = sub(s.pts[i], a), l = len(d), t = l > 0 ? Math.max(0, Math.min(1, dot(sub(here, a), d) / (l * l))) : 0;
        var o = len(sub(here, mad(a, d, t)));
        if (o < bd - 1e-6) { bd = o; best = { s: s, d: d }; }
      }
    });
    var on = best && bd < 3;
    return { p: here, dir: on ? flat(best.d) : null, stretch: on ? best.s : null, onTrack: !!on };
  }

  global.BerthRail = { build: build, buildJob: buildJob, jacks: jacks, arm: arm, at: at, stretches: stretches, simplify: simplify,
                       UNDER: UNDER, RAIL_TOP: RAIL_TOP, SKIN: SKIN, STEEP: STEEP };
  if (typeof module !== 'undefined' && module.exports) module.exports = global.BerthRail;
})(typeof window !== 'undefined' ? window : globalThis);
