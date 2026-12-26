/* railrelease.test.js — off the rail once the lift is up, and on to it from
 * the green outline.
 *
 *     node test/railrelease.test.js
 *
 * Astra's design, 2026-12-24: the player can release the ship from the rail
 * once the elevator has carried her up, and a glowing green outline marks
 * where to land for the elevator to her berth. It cuts the waiting.
 *
 * Held here, for one berth of each kind at one station of every design that
 * is entered through a heavy bay:
 *   1. asked for, the rail lets go at the top of the lift (or in the launch
 *      bay): sooner than the pad release, inside the station, her nose or her
 *      roof to the doors, which open for her, and she can fly straight out;
 *      not asked for, it carries her all the way as it always did;
 *   2. a cleared pilot has a mark on the deck of the bay whose doors open for
 *      her; put down on it by hand she is taken from there to her own berth,
 *      with no jump, turned by her own jets, and docked in it;
 *   3. the outline is drawn on that deck round her, and points the way her
 *      nose is to go.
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
function newShip() {
  return { hullId: 'talon', bornId: 't-1', dryMass: 80, pos: V.zero(), vel: V.zero(), hullHp: 100, gear: true,
           fwd: { x: 1, y: 0, z: 0 }, up: { x: 0, y: 0, z: 1 }, right: { x: 0, y: -1, z: 0 },
           cleared: {}, maxAccel: 0.03, thrust: V.zero() };
}
const seen = {}, stations = [];
['kawartha', 'beaverton', 'driftwood', 'heartbeat'].forEach(function (seed) {
  const sys = Gen.generateSystem(seed);
  sys.ports.forEach(function (p) {
    if (p.surface || p.seaPlatform || !p.docking) return;
    const m = R.portModelFor(p);
    if (!m || seen[m]) return;
    let b = -1;
    for (let i = 0; i < Gen.bayGeometry(p).berths && b < 0; i++) if (Gen.berthRoute(p, i)) b = i;
    if (b < 0) return;
    seen[m] = 1; stations.push({ sys: sys, p: p, m: m, b: b });
  });
});
const STEP = 0.1, T0 = 5000;

/* ---- 1. LET GO ------------------------------------------------------------ */
console.log('--- U on the rail: she is let go once the lift is up ---');
const notInside = [], noWay = [], shut = [], wall = [], stuck = [], jolt = [], changed = [], lines = [];
let least = Infinity, most = 0;
stations.forEach(function (s) {
  const p = s.p, sys = s.sys, ship = newShip();
  let t = T0;
  Sim.dockShip(ship, p, sys, t, s.b);
  Sim.undockShip(ship, sys, t, 0.003);
  const dur = ship.arrival.dur, said = Sim.railFreeIn(ship, sys, t);
  /* Asked for a little way into the ride, as a pilot would. */
  let last = null, now = null;
  while (ship.arrival && t < T0 + 400) {
    t += STEP;
    if (t > T0 + 3) ship.arrival.free = true;
    Sim.stepArrival(ship, sys, t);
    last = now;
    now = V.sub(ship.pos, Sim.bodyState(p, sys, t).pos);
  }
  const at = t - T0, legs = Sim.legsFor(p, s.b);
  let pad = 0;
  for (let i = 0; i < legs.length && legs[i].id !== 'settle'; i++) pad += legs[i].dur;
  const rel = ship.padReleased;
  if (!rel || !rel.early || Math.abs(at - said) > 0.3) stuck.push(s.m + ' let go at ' + at.toFixed(1) + ', said ' + said);
  if (!(at < dur - pad)) stuck.push(s.m + ' no sooner than the pad');
  if (Sim.insideStation(ship.pos, sys, t) !== p) notInside.push(s.m);
  if (!rel || (rel.way !== 'ahead' && rel.way !== 'overhead')) { noWay.push(s.m); return; }
  if (V.dist(now, last) > 0.005) jolt.push(s.m + ' ' + (V.dist(now, last) * 1000).toFixed(1) + ' m');
  least = Math.min(least, dur - at); most = Math.max(most, dur - at);
  lines.push(s.m + ' ' + at.toFixed(0) + ' of ' + dur.toFixed(0));
  /* Straight out, once the doors are open. */
  const axis = rel.way === 'overhead' ? ship.up : ship.fwd, t1 = t;
  let open = null, out = false, hit = false;
  while (t < t1 + 240 && !out && !hit) {
    t += STEP;
    const a = Sim.bodyState(p, sys, t - STEP), c = Sim.bodyState(p, sys, t);
    ship.vel = V.add(ship.vel, V.sub(c.vel, a.vel));
    if (open !== null && V.dot(V.sub(ship.vel, c.vel), axis) < 0.03) ship.vel = V.addScaled(ship.vel, axis, 0.005 * STEP);
    ship.pos = V.addScaled(ship.pos, ship.vel, STEP);
    const d = Sim.stationDoorState(p, sys, t, ship);
    if (d && d.open >= 0.999 && open === null) open = t - t1;
    if (Sim.insideStation(ship.pos, sys, t) !== p) out = true;
    else if (Sim.stationSolidAt(p, ship.pos, sys, t) === R.SOLID_WALL) hit = true;
  }
  if (open === null || open > 5.2) shut.push(s.m + ' ' + open);
  if (hit) wall.push(s.m);
  if (!out && !hit) stuck.push(s.m + ' never got out');
  /* Not asked for: the whole way out. */
  const s2 = newShip();
  Sim.dockShip(s2, p, sys, T0, s.b);
  Sim.undockShip(s2, sys, T0, 0.003);
  for (let u = 0; u < dur - 1; u += 0.5) Sim.stepArrival(s2, sys, T0 + u);
  if (!s2.arrival) changed.push(s.m);
});
check('stations to leave by a heavy bay', stations.length >= 10, lines.join(', '));
check('she is let go when it said she would be, sooner than on the pad', !stuck.length, stuck.join('; ') || 'saves ' + least.toFixed(0) + ' to ' + most.toFixed(0) + ' s of rail');
check('inside the station, without a jolt', !notInside.length && !jolt.length, notInside.concat(jolt).join(', '));
check('with her nose or her roof to the doors', !noWay.length, noWay.join(', '));
check('which open for her inside five seconds', !shut.length, shut.join(', '));
check('and she flies straight out', !wall.length, wall.join(', '));
check('a pilot who does not ask is carried all the way, as before', !changed.length, changed.join(', '));
/* Nowhere to let go on the way in, or off a rail. */
const s0 = stations[0], idle = newShip();
check('there is nothing to let go of off the rail', Sim.railFreeIn(idle, s0.sys, T0) === null);

/* ---- 2. LAND ON THE MARK -------------------------------------------------- */
console.log('--- put down on the green outline, the lift takes her to her berth ---');
const noMark = [], wrongDoor = [], notTaken = [], jumps = [], wrongBerth = [], spun = [];
let marks = 0, jets = 0;
stations.forEach(function (s) {
  const p = s.p, sys = s.sys, ship = newShip();
  if (Sim.landingMark(ship, p)) noMark.push(s.m + ' marked uncleared');
  ship.cleared[p.id] = true;
  const mark = Sim.landingMark(ship, p), mine = Sim.assignBerth(ship, p), via = Gen.berthRoute(p, mine);
  if (!mark || mark.berth !== mine || mark.at !== (via ? via.entry : mine) || mark.lift !== !!via) { noMark.push(s.m); return; }
  marks++;
  if (!mark.lift) return;                          // her berth has its own door: she lands in it
  /* Hanging outside, cleared: the doors that open are the mark's. */
  let t = T0, basis = Sim.portBasis(p, sys, t), d = null;
  ship.pos = V.addScaled(basis.entrance.pos, basis.up, p.radius * 3);
  for (let i = 0; i < 80; i++) d = Sim.stationDoorState(p, sys, t + i * STEP, ship, true);
  if (!d || d.berth !== mark.at || !(d.open >= 0.999)) wrongDoor.push(s.m);
  /* Down on it, 10 m off the middle and the wrong way round, at 1 m/s: her
   * feet on the deck, which is what the clamps wait for (setdown.test.js). */
  t = T0 + 10;
  const st = Sim.berthState(p, sys, t, mark.at);
  basis = Sim.portBasis(p, sys, t);
  /* On the mark itself, which is in the middle of the bay and not at the
   * bay's own berth (Sim.layBy). */
  const dk = mark.deck, r = p.radius;
  ship.vel = V.addScaled(st.vel, basis.up, -0.001);
  ship.fwd = V.scale(Sim.berthFacing(basis, Gen.berthOffset(p, mark.at)), 1);
  ship.up = V.clone(basis.up); ship.right = V.cross(ship.fwd, ship.up);
  ship.pos = V.clone(basis.entrance.pos);
  ship.pos = V.addScaled(V.addScaled(V.addScaled(basis.entrance.pos, basis.east, dk.x * r + 0.01 * Math.cos(mark.a)), basis.north, dk.y * r + 0.01 * Math.sin(mark.a)),
                         basis.up, dk.z * r + Sim.clampState(ship, p, sys, t).rest);
  Sim.checkImpact(ship, sys, t, true, V.addScaled(ship.pos, ship.vel, -STEP), t - STEP);
  if (!ship.arrival || ship.docked || ship.arrival.berth !== mine) { notTaken.push(s.m); return; }
  const loc = function (tt) { const b = Sim.portBasis(p, sys, tt), q = V.sub(ship.pos, b.entrance.pos); return [V.dot(q, b.east), V.dot(q, b.north), V.dot(q, b.up)]; };
  let was = loc(t), fwd = V.clone(ship.fwd), far = 0, turn = 0;
  const full = Sim.arrivalRideTime(ship, p, mine), began = t;
  while (ship.arrival && t < began + 400) {
    t += STEP;
    const q = Sim.stepArrival(ship, sys, t), now = loc(t);
    if (q && q.turning) jets++;
    far = Math.max(far, Math.hypot(now[0] - was[0], now[1] - was[1], now[2] - was[2]) / STEP);
    turn = Math.max(turn, Math.acos(Math.max(-1, Math.min(1, V.dot(ship.fwd, fwd)))) * 180 / Math.PI / STEP);
    was = now; fwd = V.clone(ship.fwd);
  }
  if (far > 0.5) jumps.push(s.m + ' ' + (far * 1000).toFixed(0) + ' m/s');
  if (turn > 110) spun.push(s.m + ' ' + turn.toFixed(0) + ' deg/s');
  if (ship.docked !== p.id || ship.dockOffset.berth !== mine || !(t - began < full)) wrongBerth.push(s.m);
});
check('a cleared pilot has a mark, and an uncleared one none', !noMark.length && marks >= 10, marks + ' stations' + (noMark.length ? ': ' + noMark.join(', ') : ''));
check('the doors that open for her are the ones over the mark', !wrongDoor.length, wrongDoor.join(', '));
check('put down on it, the rail takes her from there', !notTaken.length, notTaken.join(', '));
check('with no jump and no snap', !jumps.length && !spun.length && jets > 0, jumps.concat(spun).join(', '));
check('and she is docked in her own berth, in less than the whole ride', !wrongBerth.length, wrongBerth.join(', '));

/* ---- 3. THE OUTLINE ------------------------------------------------------- */
console.log('--- the outline ---');
const off = [], small = [], backward = [];
stations.forEach(function (s) {
  const p = s.p, ship = newShip(), r = p.radius;
  ship.cleared[p.id] = true;
  const mark = Sim.landingMark(ship, p), kit = R.landingMarkKit(mark, r);
  let lo = Infinity, hi = -Infinity, al = 0, sd = 0;
  const c = Math.cos(mark.a), n = Math.sin(mark.a);
  kit.edge.v.forEach(function (v) {
    const x = (v[0] - mark.deck.x) * r, y = (v[1] - mark.deck.y) * r;
    al = Math.max(al, Math.abs(x * c + y * n)); sd = Math.max(sd, Math.abs(x * n - y * c));
    lo = Math.min(lo, (v[2] - mark.deck.z) * r); hi = Math.max(hi, (v[2] - mark.deck.z) * r);
  });
  if (lo < -0.0005 || hi > 0.002) off.push(s.m + ' ' + (lo * 1000).toFixed(1) + '..' + (hi * 1000).toFixed(1) + ' m');
  if (!(al > mark.l / 2 && sd > mark.w / 2 && al < mark.l / 2 + 0.012 && sd < mark.w / 2 + 0.012)) small.push(s.m);
  /* The last chevron is the furthest along, and each points that way. */
  const mid = kit.chev.map(function (m) { return m.v.reduce(function (q, v) { return q + ((v[0] - mark.deck.x) * c + (v[1] - mark.deck.y) * n); }, 0) / m.v.length; });
  if (!(mid[0] < mid[1] && mid[1] < mid[2])) backward.push(s.m);
});
check('it lies on the deck', !off.length, off.join(', '));
check('round her, with a few metres over', !small.length, small.join(', '));
check('and its chevrons run the way her nose is to point', !backward.length, backward.join(', '));

console.log(fail ? '\n' + fail + ' FAILED, ' + pass + ' passed' : '\nall ' + pass + ' passed');
process.exit(fail ? 1 : 0);
