/* tube.js — the boarding tube, and who has hold of it (2026-12-25).
 *
 * Astra decided the pilot needs a way to control the docking tube that
 * carries crew from one ship to another during boarding. Until now the tube
 * was one number (`tether.tube`, 0..1) that ran itself out in six seconds,
 * and one key that made it vanish and sent her away in the same frame.
 *
 * This is the tube by itself: how far out it is, whether it is sealed to the
 * hatch, and whether there is air in it. It knows nothing of ships, so the
 * same tube can join two ships (boarding.js, main.js holdTether) or a ship
 * and a station whose berth has no air in it. Whoever owns the two hatches
 * poses it; this only says what state it is in and what may be done next.
 *
 *   run    0 on its drum .. 1 at the far hatch
 *   latch  0 loose .. 1 sealed to that hatch
 *   air    0 vacuum .. 1 the same air as the ships: OPEN, walk through
 *   dir    +1 going out, -1 coming in, 0 stopped where it is
 *
 * The three are gone through in order and undone in the opposite order, so
 * there is never air in a tube that is not sealed, and it never moves while
 * it is sealed. Any of it can be stopped or turned round part-way.
 *
 *   make({ run, dir, runS })    -> a tube (runS: seconds to run right out)
 *   command(r, 'out'|'in', ctx) -> { ok, why, say, castOff }
 *        'out' sends it out, stops it, or sends it on;
 *        'in' brings it in, stops it, or (already in) asks to part company.
 *        ctx.inside    somebody is at the far end or in it: a name, or true
 *        ctx.hatchOpen a hatch onto it is open with somebody at it
 *        ctx.refused   why the other side will not have it run out
 *   step(r, dt, ctx)            -> null | 'touch' | 'open' | 'empty' | 'free' | 'stowed'
 *        ctx.clear === false holds the air in: a hatch onto it is still open
 *   open(r) stowed(r) phase(r)  -> what it is, now
 *   words(r)                    -> { state, out, in, way } for a panel
 *   line(from, to, floor)       -> the line it lies along, from its owner's
 *        hatch: straight, or (floor given) down, across under both, and up
 *   mesh(r, line)               -> the sleeve as far as it is out, in metres
 *
 * Pure: no rendering, no Game. Plain IIFE, `module.exports` for the tests. */
(function (global) {
  'use strict';

  var RUN_S = 6;            // s to run right out: what it always took
  var LATCH_S = 1.5;        // s to seal to the hatch, or let go of it
  var AIR_S = 3;            // s to fill, or to empty
  var STEP_MAX = 0.1;       // a long frame moves it no further than this (airlock.js RIDE_DT)

  function make(o) {
    o = o || {};
    var run = o.run > 0 ? Math.min(1, o.run) : 0;
    return { run: run, latch: o.open ? 1 : 0, air: o.open ? 1 : 0,
             dir: o.dir === undefined ? (o.open ? 0 : 1) : o.dir, runS: o.runS > 0 ? o.runS : RUN_S };
  }
  function open(r) { return !!(r && r.air >= 1 && r.latch >= 1); }
  function stowed(r) { return !r || !(r.run > 0); }

  function phase(r) {
    if (!r) return 'stowed';
    if (open(r) && r.dir >= 0) return 'open';
    if (r.air > 0 || r.latch >= 1) return r.dir > 0 ? 'filling' : r.dir < 0 ? (r.waiting ? 'waiting' : r.air > 0 ? 'emptying' : 'freeing') : 'sealed';
    if (r.latch > 0) return r.dir > 0 ? 'sealing' : r.dir < 0 ? 'freeing' : 'touching';
    if (r.run >= 1) return r.dir > 0 ? 'sealing' : r.dir < 0 ? 'reeling' : 'touching';
    if (r.run > 0) return r.dir > 0 ? 'running' : r.dir < 0 ? 'reeling' : 'stopped';
    return r.dir > 0 ? 'running' : 'stowed';
  }

  /* What a panel says it is doing, what each control would do now, and
   * which way it is going (+1 out, -1 in, 0 still). A null label is a
   * control with nothing to do. */
  function words(r) {
    var p = phase(r), pc = r ? Math.round(r.run * 100) + '%' : '';
    var state = { stowed: 'ON ITS DRUM', running: 'RUNNING OUT  ' + pc, reeling: 'COMING IN  ' + pc, stopped: 'STOPPED  ' + pc,
                  touching: 'AT THE HATCH, NOT SEALED', sealing: 'SEALING', filling: 'FILLING WITH AIR', sealed: 'SEALED, NOT FULL',
                  open: 'OPEN', emptying: 'LETTING THE AIR OUT', waiting: 'WAITING FOR THE HATCH TO SHUT', freeing: 'LETTING GO' }[p];
    var d = r ? r.dir : 0;
    if (p === 'open') d = 0;
    if (p === 'stowed' && d < 0) d = 0;
    return { phase: p, state: state, way: d,
             out: p === 'open' ? null : d > 0 ? 'stop' : p === 'stowed' ? 'run it out' : r.run >= 1 ? 'open it again' : 'send it out',
             'in': p === 'stowed' ? 'let her go' : d < 0 ? 'stop' : 'bring it in' };
  }

  function command(r, what, ctx) {
    ctx = ctx || {};
    if (!r) return { ok: false, why: 'there is no tube' };
    var w = words(r);
    if (what === 'out') {
      if (w.phase === 'open') return { ok: false, why: 'it is open already' };
      if (w.way > 0) { r.dir = 0; return { ok: true, say: 'Tube stopped' }; }
      if (ctx.refused) return { ok: false, why: ctx.refused };
      r.dir = 1; r.waiting = false;
      return { ok: true, say: r.latch > 0 ? 'Tube sealing' : 'Tube running out' };
    }
    /* NOBODY IS LEFT AT THE WRONG END OF IT. Bringing it in is refused, not
     * queued, while somebody is through it or in it: the press that would
     * have stranded them does nothing at all. */
    if (ctx.inside) return { ok: false, why: (ctx.inside === true ? 'somebody is' : ctx.inside + ' is') + ' at the other end of it' };
    if (w.phase === 'stowed') return { ok: true, castOff: true };
    if (w.way < 0) { r.dir = 0; r.waiting = false; return { ok: true, say: 'Tube stopped' }; }
    if (ctx.hatchOpen) return { ok: false, why: 'the hatch onto it is open  -  cycle the airlock in first' };
    r.dir = -1;
    return { ok: true, say: r.air > 0 ? 'Letting the air out of the tube' : r.latch > 0 ? 'Tube letting go' : 'Tube coming in' };
  }

  /* One frame: one of the three moves, never two. */
  function step(r, dt, ctx) {
    if (!r) return null;
    dt = Math.max(0, Math.min(STEP_MAX, dt || 0));
    r.waiting = false;
    if (!r.dir || !dt) return null;
    if (r.dir > 0) {
      if (r.run < 1) { r.run = Math.min(1, r.run + dt / r.runS); return r.run >= 1 ? 'touch' : null; }
      if (r.latch < 1) { r.latch = Math.min(1, r.latch + dt / LATCH_S); return null; }
      r.air = Math.min(1, r.air + dt / AIR_S);
      if (r.air < 1) return null;
      r.dir = 0;
      return 'open';
    }
    if (r.air > 0) {
      if (ctx && ctx.clear === false) { r.waiting = true; return null; }
      r.air = Math.max(0, r.air - dt / AIR_S);
      return r.air > 0 ? null : 'empty';
    }
    if (r.latch > 0) { r.latch = Math.max(0, r.latch - dt / LATCH_S); return r.latch > 0 ? null : 'free'; }
    r.run = Math.max(0, r.run - dt / r.runS);
    if (r.run > 0) return null;
    r.dir = 0;
    return 'stowed';
  }

  /* ---- where it lies ------------------------------------------------------
   * In whatever frame and unit the two hatches are given in. Straight from
   * one to the other (belly to belly), or, given a floor to pass under, out
   * of one belly, across beneath and up into the other (side by side). */
  function line(from, to, floor) {
    if (floor === undefined || floor === null) return [from, to];
    return [from, [from[0], floor, from[2]], [to[0], floor, to[2]], to];
  }

  /* The collar's colour, and the panel's: amber until you can walk through. */
  var LAMP = { off: '#6f7f95', amber: '#ffb86b', green: '#7dffb0' };
  function lamp(r) { return open(r) ? LAMP.green : LAMP.amber; }

  /* A ribbed sleeve a metre in radius along that line (km in, metres out),
   * as much of it as is out, from its owner's end. Its mouth is a collar in
   * the lamp's colour, so whether you can walk through it can be read from
   * outside. Kept on the tube, and rebuilt when it has moved: two tubes
   * drawn in one frame each keep their own. (main.js slotTubeMesh, moved
   * here so that a station can draw the same one.) */
  function mesh(r, pts) {
    var run = Math.max(0.02, r.run), col = lamp(r);
    var key = pts.map(function (p) { return p.join(','); }).join('|') + '|' + Math.round(run * 120) + '|' + col;
    if (r.kept && r.kept.key === key) return r.kept.mesh;
    var P = pts.map(function (p) { return [p[0] * 1000, p[1] * 1000, p[2] * 1000]; });
    var total = 0, i;
    for (i = 1; i < P.length; i++) total += Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1], P[i][2] - P[i - 1][2]);
    var want = total * run, v = [], f = [], c = [], N = 10, R = 1.0, RIB = 1.2, mouth = null;
    function ring(A, d, p, q, s, rad) {
      for (var j = 0; j < N; j++) {
        var a = j / N * Math.PI * 2, ca = Math.cos(a) * rad, sa = Math.sin(a) * rad;
        v.push([A[0] + d[0] * s + p[0] * ca + q[0] * sa, A[1] + d[1] * s + p[1] * ca + q[1] * sa, A[2] + d[2] * s + p[2] * ca + q[2] * sa]);
      }
    }
    function skin(a, b, paint) {
      for (var j = 0; j < N; j++) {
        var a0 = a + j, a1 = a + (j + 1) % N, b0 = b + j, b1 = b + (j + 1) % N;
        f.push([a0, a1, b1]); c.push(paint);
        f.push([a0, b1, b0]); c.push(paint);
      }
    }
    for (i = 1; i < P.length && want > 1e-3; i++) {
      var A = P[i - 1], B = P[i], d = [B[0] - A[0], B[1] - A[1], B[2] - A[2]], len = Math.hypot(d[0], d[1], d[2]);
      if (len < 1e-6) continue;
      var use = Math.min(len, want); want -= use;
      d = [d[0] / len, d[1] / len, d[2] / len];
      var tmp = Math.abs(d[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
      var p = [d[1] * tmp[2] - d[2] * tmp[1], d[2] * tmp[0] - d[0] * tmp[2], d[0] * tmp[1] - d[1] * tmp[0]];
      var pl = Math.hypot(p[0], p[1], p[2]); p = [p[0] / pl, p[1] / pl, p[2] / pl];
      var q = [d[1] * p[2] - d[2] * p[1], d[2] * p[0] - d[0] * p[2], d[0] * p[1] - d[1] * p[0]];
      var rings = Math.max(1, Math.ceil(use / RIB)), base = v.length, k;
      for (k = 0; k <= rings; k++) ring(A, d, p, q, use * k / rings, R * (k % 2 ? 0.9 : 1));
      for (k = 0; k < rings; k++) skin(base + k * N, base + (k + 1) * N, k % 2 ? '#5d636b' : '#787f88');
      mouth = { A: A, d: d, p: p, q: q, s: use };
    }
    if (mouth) {
      var m0 = v.length;
      ring(mouth.A, mouth.d, mouth.p, mouth.q, Math.max(0, mouth.s - 0.35), R * 1.18);
      ring(mouth.A, mouth.d, mouth.p, mouth.q, mouth.s, R * 1.18);
      skin(m0, m0 + N, col);
    }
    r.kept = { key: key, mesh: f.length ? { v: v, f: f, c: c } : null };
    return r.kept.mesh;
  }

  var BoardTube = { make: make, command: command, step: step, open: open, stowed: stowed, phase: phase, words: words,
                    line: line, mesh: mesh, lamp: lamp, LAMP: LAMP, RUN_S: RUN_S, LATCH_S: LATCH_S, AIR_S: AIR_S };
  global.BoardTube = BoardTube;
  if (typeof module !== 'undefined' && module.exports) module.exports = BoardTube;
})(typeof window !== 'undefined' ? window : globalThis);
