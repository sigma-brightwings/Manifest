/* flythrough.test.js - a ship goes through a station on her own autopilot,
 * facing the way she is moving, and always stands on something.
 *
 *     node test/flythrough.test.js
 *
 * Astra's design, 2026-12-25. Small and medium ships fly the way through a
 * station to their berths, nose first, with room to turn at every junction,
 * up and down as well as to either side. L and XL ships fly straight into the
 * L berth and stay there. Nothing carries them but the station's own lifts:
 * the track and carriage drawn for a day under the ship are gone, and what
 * they were hiding is put right (she was landed 6 to 19 m over the floor).
 *
 * Over one station of every design in six systems:
 *   1. a small ship and a wide medium one are within 30 degrees of the way
 *      they are moving for all but a few hundredths of it, in three
 *      dimensions, lifts aside; what is left is the last 150 m on to a deck,
 *      steps aside shorter than she is, and the middle of a turn;
 *   2. every L and XL hull is given a berth marked L that opens on to space;
 *   3. her feet are on a floor, a lift or a stand wherever she is set down;
 *   4. her thrusters push the way she is speeding up, and brake her;
 *   5. put down by hand, any hull is taken with her middle in the outline;
 *   6. a long hull goes in at a tilted doorway level, and comes about inside
 *      without her bow going through a wall.
 */
'use strict';
['vec3', 'rng', 'slipspace', 'kepler', 'mining', 'economy', 'generate', 'galaxy', 'sim', 'combat', 'hulls']
  .forEach(function (m) { require('../src/' + m + '.js'); });
require('../src/ports.js');
require('../src/render.js');
const R = globalThis.Render, Gen = globalThis.Gen, Sim = globalThis.Sim, V = globalThis.V, Combat = globalThis.Combat;

let pass = 0, fail = 0;
function check(name, ok, detail) {
  if (ok) pass++; else fail++;
  console.log('  ' + (ok ? 'ok  ' : 'FAIL') + ' ' + name + (detail !== undefined ? '   ' + detail : ''));
}
function shipOf(id) {
  return { hullId: id, dryMass: Combat.HULLS[id].dryMass, pos: V.zero(), vel: V.zero(),
           fwd: { x: 1, y: 0, z: 0 }, up: { x: 0, y: 0, z: 1 }, right: { x: 0, y: -1, z: 0 }, cleared: {} };
}
const seen = {}, stations = [];
['kawartha', 'beaverton', 'driftwood', 'heartbeat', 'algonquin', 'muskoka'].forEach(function (seed) {
  const sys = Gen.generateSystem(seed);
  sys.ports.forEach(function (p) {
    if (p.surface || p.seaPlatform || !p.docking) return;
    const m = R.portModelFor(p);
    if (!m || seen[m]) return;
    seen[m] = 1; stations.push({ sys: sys, p: p, m: m });
  });
});
check('stations of enough designs to mean something', stations.length >= 18, stations.length + ' designs');

/* ---- 1. NOSE FIRST, UP AND DOWN TOO -------------------------------------- */
console.log('--- facing the way she is moving ---');
const STEP = 0.2;
const worst = { small: [], big: [] };
let km = 0, off = 0, climbs = 0, nosed = 0, pushes = 0, wrongPush = 0;
function ride(s, id, out) {
  const p = s.p, ship = shipOf(id), b = Sim.assignBerth(ship, p), basis = Sim.portBasis(p, s.sys, 0);
  if (!Sim.arrivalPath(p, b)) return null;
  const tot = out ? Sim.arrivalTotal(p, b) : Sim.arrivalRideTime(ship, p, b), Q = [];
  for (let i = 0; i <= Math.ceil(tot / STEP); i++) Q.push(Sim.shipArrivalPose(ship, p, s.sys, 0, b, out ? Math.max(0, tot - i * STEP) : Math.min(tot, i * STEP), out, true));
  let go = 0, bad = 0;
  for (let i = 1; i < Q.length; i++) {
    const q = Q[i], d = V.sub(q.pos, Q[i - 1].pos), l = V.len(d);
    if (l / STEP < 0.001 || q.ride === 'ride' || /lift|pad|board/.test(q.legId)) continue;
    const up = V.dot(d, basis.up) / l, c = V.dot(q.fwd, d) / l;
    go += l;
    if (c < 0.86) bad += l;
    if (Math.abs(up) > 0.95 && l / STEP > 0.02) { climbs++; if (Math.abs(q.fwd.x * basis.up.x + q.fwd.y * basis.up.y + q.fwd.z * basis.up.z) > 0.7) nosed++; }
  }
  km += go; off += bad;
  return go > 0 ? { share: bad / go, bad: bad, tag: s.m + ' ' + id + ' b' + b + (out ? ' out' : ' in') } : null;
}
stations.forEach(function (s) {
  ['talon', 'runner'].forEach(function (id) { [false, true].forEach(function (o) { const q = ride(s, id, o); if (q) worst.small.push(q); }); });
});
const by = function (a, b) { return b.share - a.share; };
worst.small.sort(by);
check('small and medium ships are nose first for 97 hundredths of the way', off / km < 0.03,
      (100 * (1 - off / km)).toFixed(1) + '% of ' + km.toFixed(0) + ' km');
check('and for six sevenths of the worst of the rides', worst.small[0].share < 1 / 7,
      worst.small.slice(0, 3).map(function (q) { return q.tag + ' ' + (100 * q.share).toFixed(0) + '% off'; }).join(', '));
check('she points up and down the shafts she flies', climbs > 200 && nosed / climbs > 0.7, nosed + ' of ' + climbs + ' looks');

/* ---- 2. THE L BERTH ------------------------------------------------------ */
console.log('--- L and XL ships ---');
const deep = [], back = [], fits = [];
stations.forEach(function (s) {
  let any = false;
  for (let i = 0; i < Gen.bayGeometry(s.p).berths; i++) {
    const o = Gen.berthOffset(s.p, i);
    if (o && (o.cls ? o.cls === 'L' : o.large) && !Gen.berthRoute(s.p, i)) any = true;
  }
  Object.keys(Combat.HULLS).forEach(function (id) {
    const h = Combat.HULLS[id];
    if (h.size !== 'L' && h.size !== 'XL') return;
    const b = Sim.assignBerth(shipOf(id), s.p), o = Gen.berthOffset(s.p, b);
    fits.push(id);
    if (Gen.berthRoute(s.p, b) || (any && o.cls && o.cls !== 'L')) deep.push(s.m + ' ' + id + ' b' + b);
    const plan = Sim.railPlan(s.p, b, false, Sim.railHull(shipOf(id), s.p));
    if (plan && plan.backsIn) back.push(s.m + ' ' + id);
  });
});
check('fly straight into an L berth, and no deeper', !deep.length, fits.length + ' asked' + (deep.length ? ': ' + deep.slice(0, 6).join(', ') : ''));
check('and none of them backs in', !back.length, back.slice(0, 6).join(', '));
check('an L ship waits for the L berth, as an XL one does', Sim.needsLargeBerth(shipOf('longhaul')) && Sim.needsLargeBerth(shipOf('crawler')) && !Sim.needsLargeBerth(shipOf('runner')));

/* ---- 3. HER FEET --------------------------------------------------------- */
console.log('--- what she stands on ---');
/* The top of a mesh under (x, y), moved by `sh`, no higher than z. */
function top(m, sh, x, y, z) {
  let best = null;
  if (!m || !m.f) return null;
  m.f.forEach(function (t) {
    const a = m.v[t[0]];
    for (let j = 1; j + 1 < t.length; j++) {
      const b = m.v[t[j]], c = m.v[t[j + 1]], X = x - sh[0], Y = y - sh[1];
      const D = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]);
      if (Math.abs(D) < 1e-14) continue;
      const u = ((X - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (Y - a[1])) / D, w = ((b[0] - a[0]) * (Y - a[1]) - (X - a[0]) * (b[1] - a[1])) / D;
      if (u < 0 || w < 0 || u + w > 1) continue;
      const h = a[2] + u * (b[2] - a[2]) + w * (c[2] - a[2]) + sh[2];
      if (h < z && (best === null || h > best)) best = h;
    }
  });
  return best;
}
const hung = [], marks = [];
let stood = 0;
stations.forEach(function (s) {
  const p = s.p, g = Gen.bayGeometry(p), r = p.radius, n = g.berths, d = R.portDoors(s.m), lib = R.libPort(s.m), kinds = {};
  if (s.m === 'carrier') return;                    // the fleet's own ship: her berths hold a hull in clamps
  for (let i = 0; i < n; i++) Sim.layBy(p, i);
  R.standsOf(p);
  function under(x, y, z, pose) {
    const see = [], hi = z + 0.0006, dn = R.floorUnder(s.m, x, y, hi), mv = pose && (pose.movers || (pose.mover ? [pose.mover] : [])) || [];
    if (dn !== null) see.push(hi - dn);
    const f = function (node) { return pose && pose.car && pose.car.node === node ? pose.car.f : 0; };
    ((d && d.leaves) || []).forEach(function (lf) {
      if (lf.car && !lf.hatch) see.push(top(lf.mesh, lf.axis.map(function (a) { return a * lf.travel * f(lf.node); }), x, y, hi));
    });
    ((lib && lib.movers) || []).forEach(function (m) {
      const at = mv.filter(function (q) { return q.node === m.node; })[0];
      see.push(top(m.mesh, m.axis.map(function (a) { return a * (at ? at.s : 0); }), x, y, hi));
    });
    for (let k = 0; k < n; k++) {
      const D = R.berthDressing(s.m, k, r), S = D && D.stand;
      if (!S || (D.overCar && pose && pose.car && pose.car.node === D.overCar)) continue;
      const cg = D.rides && d.leaves.filter(function (l) { return l.car && l.node === D.rides; })[0];
      const o = S.o.map(function (q, a) { return q + (cg ? cg.axis[a] * cg.travel * f(D.rides) : 0); });
      const dx = x - o[0], dy = y - o[1];
      if (Math.abs(dx * S.f[0] + dy * S.f[1]) < S.a && Math.abs(dx * S.r[0] + dy * S.r[1]) < S.b && o[2] < hi) see.push(o[2]);
    }
    const h = see.filter(function (q) { return q !== null; });
    return h.length ? (z - Math.max.apply(null, h)) * r * 1000 : Infinity;
  }
  for (let b = 0; b < n; b++) {
    const path = Sim.arrivalPath(p, b);
    if (!path) continue;
    const LEGS = Sim.legsFor(p, b), tot = Sim.arrivalTotal(p, b);
    const kind = [path.length, path.car, path.carriage, path.rideMover, (path.rides || []).length].join();
    if (kinds[kind]) continue;
    kinds[kind] = 1;
    const at = [];
    let acc = 0, last = '', t0 = 0;
    LEGS.forEach(function (L) {
      if (L.id === 'settle' || (L.id === 'lift' && L.dur > 0)) at.push([L.id, acc + L.dur / 2]);
      acc += L.dur;
    });
    if (LEGS.length > 5) for (let t = tot - LEGS[8].dur; t < tot; t += 0.25) {
      const q = Sim.railPoint(p, path, LEGS, t).ride;
      if (q === 'ride' && last !== 'ride') t0 = t;
      if (q !== 'ride' && last === 'ride') at.push(['ride', (t0 + t) / 2]);
      last = q;
    }
    at.push(['stand', tot - 0.01]);
    at.forEach(function (w) {
      const q = Sim.railPoint(p, path, LEGS, w[1]).loc, pose = Sim.arrivalPose(p, s.sys, 0, b, w[1], false);
      const gap = under(q.x + 0.0002, q.y + 0.0003, q.z - g.standoff, pose);
      stood++;
      if (!(Math.abs(gap) < 0.6)) hung.push(s.m + ' b' + b + ' ' + w[0] + ' ' + gap.toFixed(1) + ' m');
    });
  }
  /* And the green outline itself, for a pilot landing by hand. */
  const ship = shipOf('talon');
  ship.cleared[p.id] = 1;
  const mark = Sim.landingMark(ship, p);
  if (mark) {
    const gap = under(mark.deck.x + 0.0002, mark.deck.y + 0.0003, mark.deck.z, null);
    if (!(Math.abs(gap) < 0.6)) marks.push(s.m + ' ' + gap.toFixed(1) + ' m');
  }
});
check('at the bay, on every lift and in her berth her feet are on it', !hung.length && stood > 60, stood + ' places' + (hung.length ? ': ' + hung.slice(0, 8).join(', ') : ''));
check('and the green outline lies on what is drawn under it', !marks.length, marks.slice(0, 8).join(', '));

/* ---- 4. HER OWN THRUSTERS ------------------------------------------------ */
console.log('--- what flies her ---');
stations.slice(0, 6).forEach(function (s) {
  const ship = shipOf('talon'), b = Sim.assignBerth(ship, s.p), tot = Sim.arrivalTotal(s.p, b);

  for (let el = 1; el < tot - 1; el += 0.4) {
    const q = Sim.shipArrivalPose(ship, s.p, s.sys, 0, b, el, false), n = Sim.shipArrivalPose(ship, s.p, s.sys, 0, b, el + 0.2, false, true);
    const o = Sim.shipArrivalPose(ship, s.p, s.sys, 0, b, el - 0.2, false, true);
    if (q.ride === 'ride') { if (q.push) wrongPush++; continue; }
    const gain = V.dot(V.sub(V.sub(n.pos, q.pos), V.sub(q.pos, o.pos)), q.fwd);
    if (Math.abs(q.push) > 0.2) { pushes++; if (q.push * gain < 0) wrongPush++; }

  }
});
check('they push the way she is gaining way, and are out on a lift', pushes > 60 && !wrongPush, pushes + ' looks, ' + wrongPush + ' wrong');
{
  const plan = { a0: 0, p0: 0, turns: [{ by: 0, up: Math.PI / 2, dur: 4, at: 5 }] };
  const a = Sim.planHeading(plan, 5), z = Sim.planHeading(plan, 9), up = Sim.planHeading(plan, 3.2);
  check('a pitch is planned like any other turn', Math.abs(a.p - Math.PI / 4) < 1e-6 && Math.abs(z.p - Math.PI / 2) < 1e-9 && up.pjet > 0.5 && z.pjet === 0 && a.a === 0);
}

/* ---- 5. PUT DOWN BY HAND ------------------------------------------------- */
console.log('--- how far off the outline she may be put down ---');
/* Astra's design, 2026-12-26: set down inside the outline. It is her own size
 * and 5 m over, so a bigger ship has more of it. What the clamps wait for
 * otherwise is setdown.test.js. */
{
  const room = [];
  stations.filter(function (s) { return s.m !== 'carrier'; }).slice(0, 6).forEach(function (s) {
    const p = s.p, basis = Sim.portBasis(p, s.sys, 0), g = Gen.bayGeometry(p);
    ['talon', 'capital', 'crawler', 'carrier'].forEach(function (id) {
      const ship = shipOf(id);
      ship.cleared[p.id] = 1; ship.gear = true; ship.vel = V.clone(basis.entrance.vel);
      const m = Sim.landingMark(ship, p);
      if (!m) return;
      const rise = Sim.railHull(ship, p).rise, edge = (m.w / 2 + m.margin) * 1000, took = [edge - 1, edge + 1].map(function (off) {
        let q = V.addScaled(basis.entrance.pos, basis.up, (m.deck.z + (g.standoff || 0)) * p.radius + rise);
        q = V.addScaled(q, basis.east, m.deck.x * p.radius - Math.sin(m.a) * off / 1000);
        ship.pos = V.addScaled(q, basis.north, m.deck.y * p.radius + Math.cos(m.a) * off / 1000);
        const c = Sim.berthCapture(ship, s.sys, 0);
        return !!c && c.berth === m.at;
      });
      room.push({ ok: took[0] && !took[1], tag: s.m + ' ' + id });
    });
  });
  const bad = room.filter(function (q) { return !q.ok; });
  check('a metre inside its edge is on it for every hull, and a metre outside is not', room.length > 16 && !bad.length,
        room.length + ' landings' + (bad.length ? ': ' + bad.slice(0, 6).map(function (q) { return q.tag; }).join(', ') : ''));
}

/* ---- 6. THE LONG ONES ----------------------------------------------------- */
console.log('--- the longest hulls, in and out ---');
/* The Syndicate yards' doorways lean, and the way in came down through them at
 * 22 degrees: her bow was in the doorway with the rest of her still high, and
 * the Carrier took the top of the frame at every yard from 1.8 km to 3. In the
 * spines and cylinders she was a second or eight in a wall, coming about: the
 * turn was looked at every two seconds, and from where a short ship would be. */
{
  const sys = stations[0].sys, touch = [];
  const base = sys.ports.filter(function (p) { return !p.surface && !p.seaPlatform && p.docking && !/carrier|crawler|milfuel/.test(R.portRole(p)); })[0];
  let rides = 0;
  [['yard-syn-s', [1.9, 2.1, 2.5]], ['yard-syn-m', [1.9, 2.1, 2.5]], ['yard-syn-l', [1.9, 2.1, 2.7]],
   ['spine-m', [1.97, 2.79]], ['spine-l', [2, 2.52]], ['cylinder-m', [2, 2.24]]].forEach(function (d) {
    R.assignPort(R.portRole(base), d[0]);
    d[1].forEach(function (r) {
      const p = Object.assign({}, base, { radius: r, id: d[0] + r, dockCaptureRadius: r * 4 }), basis = Sim.portBasis(p, sys, 0);
      ['carrier', 'crawler', 'capital'].forEach(function (id) {
        const ship = shipOf(id);
        if (!Sim.berthFitsHull(ship, p)) return;
        const b = Sim.assignBerth(ship, p), h = Sim.railHull(ship, p), ap = Gen.berthApertures(p, b);
        if (Gen.berthRoute(p, b)) { touch.push(id + ' at ' + d[0] + ' ' + r + ' not in an L berth'); return; }
        [false, true].forEach(function (out) {
          const tot = out ? Sim.arrivalTotal(p, b) : Sim.arrivalRideTime(ship, p, b);
          let hits = 0;
          rides++;
          for (let t = 0; t <= tot; t += 0.25) {
            const q = Sim.shipArrivalPose(ship, p, sys, 0, b, t, out, true), c = V.sub(q.pos, basis.entrance.pos);
            if (Math.abs(V.dot(q.fwd, basis.up)) > 0.5) continue;
            if (Sim.outlineHits(d[0], { x: V.dot(c, basis.east) / r, y: V.dot(c, basis.north) / r, z: V.dot(c, basis.up) / r },
                                Math.atan2(V.dot(q.fwd, basis.north), V.dot(q.fwd, basis.east)), { w: h.w, h: h.h, l: h.l, rise: 0 }, r,
                                { open: 1, inner: 1, berthMid: ap && ap.mid })) hits++;
          }
          if (hits > 1) touch.push(id + ' at ' + d[0] + ' ' + r + (out ? ' out ' : ' in ') + hits / 4 + ' s');
        });
      });
    });
  });
  check('none of them touches the station', rides >= 80 && !touch.length, rides + ' rides' + (touch.length ? ': ' + touch.join(', ') : ''));
}

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
