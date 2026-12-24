/* lifthead.test.js - the cylinders' arm A rides flush at both ends: its
 * head comes up into the hall floor, and its foot stops at a landing in
 * the room under its mouth. And the cradles' hoist comes up flush into
 * its hall floor the same way (2026-12-23).
 *
 *     node test/lifthead.test.js
 *
 * Astra, 2026-12-22, before 1.9.0: "Right now its head stops 37 m down
 * inside a third opening in the hall floor, and its foot is a tube through
 * open space. The ship should ride arm A the whole way, flush at both
 * ends, like arms B and C after PR 29."
 *
 * Measured on cylinder-m before the fix: the art's top stop left the car's
 * deck 41 m under the hall floor, in a 250 x 190 m opening, with the bore's
 * roof 12 m proud of the floor at the slot's downhill end; at the foot the
 * car hung out of its door in a roofed room over the pod (300 x 113 m,
 * open to the pod below), and lib.landings refused it as "outside the
 * station" because it judged the landing at the door, beside the bore.
 *
 * Astra, 2026-12-23, from a playtest: a cradle station's cargo lift stops
 * short of its hall. Measured at Aubade Array (cradle-m): the car's deck
 * 21 m under the hall floor at its top stop, in a walled well, and 72 m at
 * Coldwater Post, the same model worn bigger. liftHeads had refused all
 * nine cradles ("the car's deck at the floor would not fit inside the
 * opening") on a pad 89 m wide, where the opening is 83 and the art's own
 * car 69: Render levelPad had measured the pad's width off a crossbar of
 * the shaft, and the pad poked through both walls of its bore the whole
 * ride. This file used to pin the cradles as having no head; it now holds
 * that they do, and that no pad is wider than the bore it runs in.
 *
 *   1. Render liftHeads (the head). Held here: every cylinder's arm A and
 *      every cradle's hoist, liveries too, gets one and every other
 *      inclined lift says in words why not; the car's deck at its new top
 *      stop is the floor's height; round the car, over the whole opening,
 *      the floor is there and nothing of the bore stands over it; the car's
 *      own deck is cut out of the plate; the car's underside has its bed
 *      all the way up; and resting there it holds neither of its shaft's
 *      blast doors open.
 *   2. Render chamberPlan (the foot). Held here: every arm A's landing is
 *      in that room, flush with the car's deck, a hull's height under the
 *      room's roof, held up by beams to the room's walls, not by columns
 *      standing in the pod.
 *   3. Sim seatRide: at the top she stands a standoff over the hall floor
 *      on the car and drives off it level, onto the floor; the car rests
 *      flush in the floor when nobody has sent for it.
 *   4. Same library, same head and landing: built twice, the same.
 *
 * Read without the transfer router (Render.clearRoute set aside, as
 * liftgates.test does): the ride and its stubs are never routed.
 */
'use strict';
['vec3', 'rng', 'slipspace', 'kepler', 'mining', 'economy', 'generate', 'galaxy', 'sim', 'combat', 'hulls']
  .forEach(function (m) { require('../src/' + m + '.js'); });
try { require('../src/ports.js'); } catch (e) {}
require('../src/render.js');
const R = globalThis.Render, Gen = globalThis.Gen, Sim = globalThis.Sim;
const M = 1320;                 // metres per model unit at the nominal 1.32 km port

let pass = 0, fail = 0;
function check(msg, c, extra) {
  if (c) { pass++; console.log('  ok   ' + msg + (extra ? '   ' + extra : '')); }
  else { fail++; console.log('  FAIL ' + msg + (extra ? '   ' + extra : '')); }
}
function rayHit(o, d, a, b, c) {
  const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], e2 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  const p = [d[1] * e2[2] - d[2] * e2[1], d[2] * e2[0] - d[0] * e2[2], d[0] * e2[1] - d[1] * e2[0]];
  const det = e1[0] * p[0] + e1[1] * p[1] + e1[2] * p[2];
  if (Math.abs(det) < 1e-14) return -1;
  const inv = 1 / det, t0 = [o[0] - a[0], o[1] - a[1], o[2] - a[2]];
  const u = (t0[0] * p[0] + t0[1] * p[1] + t0[2] * p[2]) * inv;
  if (u < 0 || u > 1) return -1;
  const q = [t0[1] * e1[2] - t0[2] * e1[1], t0[2] * e1[0] - t0[0] * e1[2], t0[0] * e1[1] - t0[1] * e1[0]];
  const v = (d[0] * q[0] + d[1] * q[1] + d[2] * q[2]) * inv;
  if (v < 0 || u + v > 1) return -1;
  const t = (e2[0] * q[0] + e2[1] * q[1] + e2[2] * q[2]) * inv;
  return t > 1e-7 ? t : -1;
}
/* The faces within `rad` of (cx, cy) in plan, once per car. */
function nearFaces(sh, cx, cy, rad) {
  const out = [];
  for (const f of sh.f) {
    const a = sh.v[f[0]], b = sh.v[f[1]], c = sh.v[f[2]];
    if (!a || !b || !c) continue;
    if (Math.max(a[0], b[0], c[0]) < cx - rad || Math.min(a[0], b[0], c[0]) > cx + rad) continue;
    if (Math.max(a[1], b[1], c[1]) < cy - rad || Math.min(a[1], b[1], c[1]) > cy + rad) continue;
    out.push([a, b, c]);
  }
  return out;
}
function cast(T, o, d) {
  let best = Infinity;
  for (const t of T) { const h = rayHit(o, d, t[0], t[1], t[2]); if (h > 0 && h < best) best = h; }
  return best;
}
function frame(mv) {
  const L = mv.level, ux = L.uphill[0], uy = L.uphill[1];
  return {
    a: function (p) { return (p[0] - mv.mid[0]) * ux + (p[1] - mv.mid[1]) * uy; },
    c: function (p) { return -(p[0] - mv.mid[0]) * uy + (p[1] - mv.mid[1]) * ux; },
    P: function (a, c, z) { return [mv.mid[0] + ux * a - uy * c, mv.mid[1] + uy * a + ux * c, z]; },
    k: (mv.axis[2] > 0 ? 1 : -1) * Math.hypot(mv.axis[0], mv.axis[1])
  };
}

const ORBITAL = Object.keys(globalThis.PortLib || {}).filter(function (id) {
  const e = globalThis.PortLib[id];
  return e && e.kind === 'orbital' && e.anchors && e.anchors.berths && e.anchors.berths.length &&
         !e.entrances && !/-site-[sml]$/.test(id);
});
/* One per family, the liveries sharing the plain shell (as liftgates.test). */
const PLAIN = ORBITAL.filter(function (id) { return !/-(navy|syn)-/.test(id) || /^skimmer-syn-/.test(id); });
/* The cradles' liveries are looked at too: nine converted models, and all
 * nine had the fault. */
const LOOK = PLAIN.concat(ORBITAL.filter(function (id) { return /^cradle-(navy|syn)-/.test(id); }));
/* The lifts whose art comes up into an opening in a hall floor. */
const comesUp = function (id, node) { return /armBoreA/.test(node) || (/^cradle-/.test(id) && node === 'hoistCar'); };
const CYL = ORBITAL.filter(function (id) { return /^cylinder-/.test(id); });

const savedRoute = R.clearRoute;
R.clearRoute = null;
try {
  /* ---- 1. THE HEAD COMES UP FLUSH INTO THE HALL FLOOR ------------------- */
  console.log('--- the heads of arm A and the cradle hoist come up flush into the hall floor ---');
  let lifts = 0, mute = [], headed = [], others = [], notFlush = [], gaps = [], proud = [], plated = [], bedless = [], silentA = [], wide = [], ajar = [];
  const unwalled = [];
  let tightest = Infinity, tightOn = '';
  LOOK.forEach(function (id) {
    const lib = R.libPort(id);
    if (!lib || !lib.movers) return;
    lib.movers.forEach(function (mv) {
      if (!mv.level) return;
      lifts++;
      const info = (lib.heads || []).filter(function (r) { return r.node === mv.node; })[0];
      const tag = id + ' ' + mv.node;
      if (!info || !(info.built || (typeof info.why === 'string' && info.why.length > 8))) { mute.push(tag); return; }
      /* THE PAD INSIDE ITS BORE: sideways from just over the deck, at
       * seven places through the middle of the run, to the wall on each
       * side; the middle one of the seven, so a doorway or a rail on the
       * way does not decide it. The cradles' pads and arm A's were 4 to 6 m
       * through both walls until 2026-12-23. Width against width: the
       * cylinders' arms B and C are narrower than their bores but stand off
       * their centre line (cylinder-m 6 m to one wall, 56 to the other),
       * which is its own matter and not held here. The lifts that come up
       * into a floor are held to the nearer wall as well: width alone would
       * pass a pad set to one side and through it. */
      const FP = frame(mv), Lp = mv.level, az = mv.axis[2];
      const Tp = nearFaces(lib.shell, mv.mid[0], mv.mid[1], (Math.abs(mv.range[0]) + Math.abs(mv.range[1]) + Lp.hlDn + Lp.hw) * 1.2);
      const walls = [-1, 1].map(function (sd) {
        const ws = [];
        for (let q = 0; q < 7; q++) {
          const s = mv.range[0] + (mv.range[1] - mv.range[0]) * (0.25 + 0.5 * q / 6);
          ws.push(cast(Tp, FP.P(FP.k * s, 0, Lp.top + az * s + 0.002), [-Lp.uphill[1] * sd, Lp.uphill[0] * sd, 0]));
        }
        return ws.sort(function (x, y) { return x - y; })[3];
      });
      const room = walls[0] + walls[1] - 2 * Lp.hw;
      if (!isFinite(room)) unwalled.push(tag);
      else {
        if (room < tightest) { tightest = room; tightOn = tag; }
        if (comesUp(id, mv.node) && Math.min(walls[0], walls[1]) < Lp.hw) {
          wide.push(tag + ' ' + ((Lp.hw - Math.min(walls[0], walls[1])) * M).toFixed(1) + ' m through its nearer wall');
        } else if (room < 0) wide.push(tag + ' ' + (-room * M).toFixed(1) + ' m wider');
      }
      if (comesUp(id, mv.node) && !info.built) silentA.push(tag + ': ' + info.why);
      if (!info.built) return;
      if (!comesUp(id, mv.node)) others.push(tag);
      headed.push(tag + ' +' + (info.rise * M).toFixed(0) + ' m');
      const L = mv.level, F = frame(mv), H = mv.head, fz = H.floor;
      const deck = L.top + mv.axis[2] * H.s;
      if (Math.abs(deck - fz) > 0.0002) notFlush.push(tag + ' ' + ((deck - fz) * M).toFixed(2) + ' m');
      const aN = F.k * H.s, box = info.opening.box;
      const T = nearFaces(lib.shell, (box[0] + box[2]) / 2, (box[1] + box[3]) / 2,
                          Math.max(box[2] - box[0], box[3] - box[1]) / 2 + 0.02);
      /* Over the whole opening, outside the car's deck and its clearance:
       * the floor at fz, and nothing over it. */
      let holes = 0, high = 0;
      for (let gi = 0; gi <= 24; gi++) for (let gj = 0; gj <= 24; gj++) {
        const x = box[0] + (box[2] - box[0]) * (0.01 + 0.98 * gi / 24), y = box[1] + (box[3] - box[1]) * (0.01 + 0.98 * gj / 24);
        const p = [x, y, 0], a = F.a(p), c = F.c(p);
        if (a > aN - L.hlDn - 0.004 && a < aN + L.hlUp + 0.004 && Math.abs(c) < L.hw + 0.004) continue;
        const dn = cast(T, [x, y, fz + 0.06], [0, 0, -1]);
        if (!(Math.abs(fz + 0.06 - dn - fz) < 0.0015)) {
          if (dn < 0.06 - 0.0015) high++; else holes++;
        }
      }
      if (holes) gaps.push(tag + ' ' + holes + ' of 625 points with no floor');
      if (high) proud.push(tag + ' ' + high + ' of 625 points with something over the floor');
      /* The car's deck cut out of the plate: no floor under its middle. */
      const mid = F.P(aN, 0, fz + 0.001), under = cast(T, mid, [0, 0, -1]);
      if (under < 0.004) plated.push(tag);
      /* Under the car's uphill end, a bed (its own, or the art's) a hair
       * under the incline. */
      const aUp = aN + L.hlUp - 0.003, inc = L.floorMid + L.tan * aUp;
      const bed = cast(T, F.P(aUp, 0, inc + 0.002), [0, 0, -1]);
      if (!(bed < 0.004)) bedless.push(tag);
      /* Up in the floor it stands clear of both its shaft's doors. */
      (mv.gates || []).forEach(function (g) {
        const op = R.liftGateOpen(g, H.s);
        if (op > 0) ajar.push(tag + ' ' + g.end + ' door ' + (op * 100).toFixed(0) + '% open');
      });
    });
  });
  check('there are inclined lifts to look at', lifts > 0, lifts + ' on ' + LOOK.length + ' models');
  check('no car\'s pad is wider than the bore it runs in', wide.length === 0 && unwalled.length === 0,
        wide.length || unwalled.length ? wide.join(', ') + (unwalled.length ? '; no walls found: ' + unwalled.join(', ') : '') : 'least room ' + (tightest * M).toFixed(1) + ' m, ' + tightOn);
  check('every one is brought up flush at its head, or says in words why not', mute.length === 0, mute.join(', '));
  check('every cylinder\'s arm A and every cradle\'s hoist is', silentA.length === 0 &&
        ['cylinder-s', 'cylinder-m', 'cylinder-l'].every(function (id) { return headed.some(function (t) { return t.indexOf(id + ' armBoreACar') === 0; }); }) &&
        ['cradle-s', 'cradle-m', 'cradle-l', 'cradle-navy-s', 'cradle-navy-m', 'cradle-navy-l', 'cradle-syn-s', 'cradle-syn-m', 'cradle-syn-l']
          .every(function (id) { return headed.some(function (t) { return t.indexOf(id + ' hoistCar') === 0; }); }),
        headed.join('; ') + (silentA.length ? '; not: ' + silentA.join('; ') : ''));
  check('and no other lift (their heads are where the art meant)', others.length === 0, others.join(', '));
  check('its deck at the top is the floor\'s height', notFlush.length === 0, notFlush.join(', '));
  check('round the car the whole opening has floor', gaps.length === 0, gaps.join('; '));
  check('and nothing of the bore stands over that floor', proud.length === 0, proud.join('; '));
  check('the car\'s own deck is cut out of the plate', plated.length === 0, plated.join(', '));
  check('and it rides on a bed all the way up', bedless.length === 0, bedless.join(', '));
  check('up there it holds neither of its shaft\'s blast doors open', ajar.length === 0, ajar.join(', '));

  /* ---- 2. THE FOOT STOPS AT A LANDING IN THE ROOM UNDER ITS MOUTH ------- */
  console.log('--- the foot of arm A stops at a landing in the room under its mouth ---');
  let feet = 0, notIn = [], roofLow = [], unbeamed = [], towers = [];
  CYL.forEach(function (id) {
    const lib = R.libPort(id);
    if (!lib || !lib.movers) return;
    lib.movers.forEach(function (mv) {
      if (!/armBoreA/.test(mv.node) || !mv.level) return;
      feet++;
      const tag = id + ' ' + mv.node;
      const info = (lib.landings || []).filter(function (r) { return r.node === mv.node; })[0];
      if (!info || !info.built || !info.chamber || !mv.landing) { notIn.push(tag + ': ' + (info && info.why)); return; }
      const Ld = mv.landing, F = frame(mv);
      /* The room's roof a hull's height over the deck, all along it. */
      const T = nearFaces(lib.shell, F.P((Ld.a0 + Ld.a1) / 2, 0, 0)[0], F.P((Ld.a0 + Ld.a1) / 2, 0, 0)[1], Ld.len + 0.1);
      let least = Infinity;
      for (let fa = 0; fa <= 4; fa++) for (let fc = -1; fc <= 1; fc++) {
        least = Math.min(least, cast(T, F.P(Ld.a1 - Ld.len * fa / 4, fc * Ld.hw * 0.5, Ld.deck + 0.001), [0, 0, 1]) + 0.001);
      }
      if (!(least >= 0.024 && least < 0.12)) roofLow.push(tag + ' ' + (least * M).toFixed(0) + ' m');
      if (!(info.beams >= 2)) unbeamed.push(tag + ' ' + info.beams);
      if (info.columns) towers.push(tag + ' ' + info.columns);
    });
  });
  check('every cylinder has an arm A to look at', feet === CYL.length, feet + ' of ' + CYL.length);
  check('each stops at a landing in the room under its mouth', notIn.length === 0, notIn.join('; '));
  check('a hull\'s height under that room\'s roof, all along it', roofLow.length === 0, roofLow.join(', '));
  check('held up by beams to the room\'s walls', unbeamed.length === 0, unbeamed.join(', '));
  check('not by columns standing in the pod', towers.length === 0, towers.join(', '));

  /* ---- 3. SHE RIDES IT THE WHOLE WAY ------------------------------------ */
  console.log('--- she rides arm A and the cradle hoist all the way up, and drives off flush ---');
  const sys = Gen.generateSystem('cut-sweep');
  const st = sys.ports.filter(function (p) { return !p.surface && p.docking; })[0];
  const role = R.portRole(st);
  st.radius = 1.32;
  let rides = 0, perched = [], tilted = [], offFloor = [], away = [], drawn = [], headless = [], unridden = [];
  R.setMoverStates([]);
  R.setMoverRiders([]);
  ['cylinder-s', 'cylinder-m', 'cylinder-l', 'cradle-s', 'cradle-m', 'cradle-l'].forEach(function (id) {
    R.assignPort(role, id);
    if (R.portModelFor(st) !== id) return;
    const lib = R.libPort(id), g = Gen.bayGeometry(st), n = Math.max(1, g.berths);
    const mv = lib.movers.filter(function (m) { return comesUp(id, m.node); })[0];
    if (!mv || !mv.head) { headless.push(id); return; }
    const before = rides;
    const F = frame(mv), fz = mv.head.floor, L = mv.level;
    /* At rest: up in the floor at its head, or in its recess where its
     * foot is one (the cradles; Astra, 2026-12-24: "Wait at the bottom"). */
    const restS = mv.foot ? mv.foot.s : mv.head.s;
    if (Math.abs(R.moverPose(mv, null, st.radius) - restS) > 1e-9) drawn.push(id);
    for (let b = 0; b < n; b++) {
      if (!Gen.berthRoute(st, b)) continue;
      const p = Sim.arrivalPath(st, b);
      if (!p || p.rideMover !== mv.node) continue;
      rides++;
      const tag = id + ' b' + b;
      if (Math.abs(p.rideHome - restS) > 1e-9) away.push(tag);
      /* The head end is the one that is not the foot. */
      const head = p.rideFoot === 1 ? 0 : 1;
      const k = p.rideAt, pl = [p[p.length - 2]].concat(p.through, [p[p.length - 1]]);
      const S = head === 1 ? pl[k + 1] : pl[k], C = head === 1 ? pl[k + 2] : pl[k - 1];
      if (Math.abs(S.z - g.standoff - fz) > 0.0005) perched.push(tag + ' ' + ((S.z - g.standoff - fz) * M).toFixed(1) + ' m');
      if (!p.rideLevel || !p.rideLevel[head] || Math.abs(C.z - S.z) > 1e-9) { tilted.push(tag); continue; }
      /* Off the car's uphill end, over the floor. */
      const aC = F.a([C.x, C.y, C.z]);
      if (!(aC > F.k * mv.head.s + L.hlUp)) offFloor.push(tag + ' ' + ((aC - F.k * mv.head.s - L.hlUp) * M).toFixed(0) + ' m short of the car\'s end');
    }
    if (rides === before) unridden.push(id);
  });
  check('there are rides up to every one of those heads', rides > 0 && !headless.length && !unridden.length,
        rides + (headless.length ? '; no head: ' + headless.join(', ') : '') + (unridden.length ? '; no ride: ' + unridden.join(', ') : ''));
  check('at the top she stands a standoff over the hall floor', perched.length === 0, perched.join(', '));
  check('on and off the car at the top is level', tilted.length === 0, tilted.join(', '));
  check('and her stub off it ends on the floor past the car', offFloor.length === 0, offFloor.join(', '));
  check('a car nobody has sent for rests flush in the floor (a cradle\'s in its recess)', drawn.length === 0, drawn.join(', '));
  check('and a ride sends for it from there', away.length === 0, away.join(', '));

  /* ---- 4. THE SAME MODEL, THE SAME HEAD AND LANDING --------------------- */
  console.log('--- the same model builds the same head and landing ---');
  const sig = function (id) {
    const lib = R.libPort(id);
    return JSON.stringify({
      v: lib.shell.v.length, f: lib.shell.f.length, sv: lib.solidShell.v.length,
      h: (lib.movers || []).map(function (m) { return m.head ? [m.head.s.toFixed(9), m.head.floor.toFixed(9)] : null; }),
      l: (lib.movers || []).map(function (m) { return m.landing ? [m.landing.s.toFixed(9), m.landing.len.toFixed(9)] : null; })
    });
  };
  const twice = ['cylinder-m', 'cradle-m'];
  const first = twice.map(sig);
  if (R.reloadPorts) R.reloadPorts();
  const again = twice.map(sig);
  check('built again from the same library, they come out the same', first.every(function (s, i) { return s === again[i]; }), twice.join(', '));
} finally {
  R.clearRoute = savedRoute;
}

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
