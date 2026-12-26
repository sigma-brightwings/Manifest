/* baylane.test.js — past a docked L ship.
 *
 *     node test/baylane.test.js
 *
 * Astra's rule, 2026-12-24: ships using a station's L-size bay entrance can
 * always get past an L-size ship that is docked in it.
 *
 * A heavy bay is the way in to the small berths behind it, and its own berth
 * was in the middle of it. Held here, at every heavy bay other berths are
 * reached through, over the stations of six systems and at sizes from the
 * smallest to the largest built:
 *   1. the berth stands to one side, and a docked L ship there is clear of
 *      every rail that goes by, by the width of the widest ship that rides
 *      one; and the few bays with no room are the ones measured to have none;
 *   2. she fits where she stands, and her way in and out is clear;
 *   3. everything that was at the berth is still at the berth: the stand, the
 *      end of her rail, the clamps, the mark on the deck; and the ships going
 *      through still stop in the middle, on the lift where there is one;
 *   4. a ship put down in the middle whose berth is behind it is taken on to
 *      it, though the bay's own berth is not there.
 */
'use strict';
['vec3', 'rng', 'slipspace', 'kepler', 'mining', 'economy', 'generate', 'galaxy', 'sim', 'combat', 'hulls']
  .forEach(function (m) { require('../src/' + m + '.js'); });
require('../src/ports.js');
require('../src/render.js');
const R = globalThis.Render, Gen = globalThis.Gen, Sim = globalThis.Sim, V = globalThis.V;

let pass = 0, fail = 0;
function check(name, ok, detail) {
  if (ok) pass++; else fail++;
  console.log('  ' + (ok ? 'ok  ' : 'FAIL') + ' ' + name + (detail !== undefined ? '   ' + detail : ''));
}
function newShip(id, t) {
  return { hullId: id, bornId: id + '-1', dryMass: t, pos: V.zero(), vel: V.zero(), hullHp: 100, gear: true,
           fwd: { x: 1, y: 0, z: 0 }, up: { x: 0, y: 0, z: 1 }, right: { x: 0, y: -1, z: 0 },
           cleared: {}, maxAccel: 0.03, thrust: V.zero() };
}
const HULLS = [{ w: 0.072, h: 0.069, l: 0.164, rise: 0.028 }, { w: 0.054, h: 0.025, l: 0.080, rise: 0.006 }];
const WIDEST = 0.041;            // km, the Tanker: the widest hull that rides through to a small berth
const all = [], seen = {};
['kawartha', 'beaverton', 'driftwood', 'heartbeat', 'manifest', 'halden'].forEach(function (seed) {
  const sys = Gen.generateSystem(seed);
  sys.ports.forEach(function (p) {
    if (p.surface || p.seaPlatform || !p.docking) return;
    const m = R.portModelFor(p), k = m + p.radius.toFixed(2);
    if (!m || !globalThis.PortLib[m] || seen[k]) return;
    seen[k] = 1;
    const through = {};
    for (let b = 0; b < Gen.bayGeometry(p).berths; b++) {
      const rt = Gen.berthRoute(p, b);
      if (rt) (through[rt.entry] = through[rt.entry] || []).push(b);
    }
    Object.keys(through).forEach(function (e) { all.push({ sys: sys, p: p, m: m, E: +e, small: through[e], first: !seen[m] }); });
    seen[m] = 1;
  });
});
const name = function (s) { return s.m + ' ' + s.p.radius.toFixed(2) + ' km, bay ' + s.E; };

/* ---- 1. CLEAR OF THE WAY THROUGH ------------------------------------------- */
console.log('--- a docked L ship is out of the way ---');
const noRoom = [], inWay = [], close = [], far = [], spots = {};
let near = Infinity;
all.forEach(function (s) {
  const p = s.p, r = p.radius, by = Sim.layBy(p, s.E), off = Gen.berthOffset(p, s.E);
  if (!by) { noRoom.push(name(s)); if (off.lane) inWay.push(name(s) + ' says aside'); return; }
  spots[(by.km * 1e3).toFixed(0)] = 1;
  const lift = (globalThis.PortLib[s.m].cars || []).some(function (q) { return q.node === (Sim.arrivalPath(p, s.small[0]).car || null); });
  if (by.km > (lift ? 0.70 : 0.34)) far.push(name(s) + ' ' + (by.km * 1e3).toFixed(0));
  const f = Sim.berthFacing({ east: { x: 1, y: 0, z: 0 }, north: { x: 0, y: 1, z: 0 }, up: { x: 0, y: 0, z: 1 } }, off);
  const a = Math.atan2(f.y, f.x), c = Math.cos(a), n = Math.sin(a), H = HULLS[by.hull];
  /* One small berth's whole rail at every bay, all of them at the first bay
   * of each design: they part company only past the middle. */
  let gap = Infinity;
  (s.first ? s.small : s.small.slice(0, 1)).forEach(function (b) {
    const path = Sim.arrivalPath(p, b), pts = path.slice(0, 8).concat(path.through || [], [path[9]]);
    for (let i = 1; i < pts.length; i++) for (let k = 0; k <= 60; k++) {
      const q = ['x', 'y', 'z'].map(function (w) { return (pts[i - 1][w] + (pts[i][w] - pts[i - 1][w]) * k / 60 - (w === 'z' ? off.z : off[w])) * r; });
      if (Math.abs(q[2]) > 0.07) continue;
      const al = Math.max(0, Math.abs(q[0] * c + q[1] * n) - H.l / 2), ac = Math.max(0, Math.abs(q[0] * n - q[1] * c) - H.w / 2);
      gap = Math.min(gap, Math.hypot(al, ac));
    }
  });
  near = Math.min(near, gap);
  if (gap < WIDEST / 2 + 0.008) close.push(name(s) + ' ' + (gap * 1e3).toFixed(0) + ' m');
});
check('nearly every heavy bay stands its berth to one side', noRoom.length <= all.length * 0.05, (all.length - noRoom.length) + ' of ' + all.length + ' bays; no room at ' + noRoom.join(', '));
check('where there is no room, the berth is left in the middle', !inWay.length, inWay.join('; '));
check('every rail through goes by with the widest hull to spare', !close.length, 'nearest ' + (near * 1e3).toFixed(0) + ' m from her side to the middle of the way; ' + close.join('; '));
check('and she is not sent far for it', !far.length, Object.keys(spots).join(', ') + ' m to the side; ' + far.join('; '));

/* ---- 2. SHE FITS, AND GETS THERE -------------------------------------------- */
console.log('--- she fits there, and her way in and out is clear ---');
const walls = [], blocked = [];
all.forEach(function (s) {
  const by = Sim.layBy(s.p, s.E);
  if (!by) return;
  const H = HULLS[by.hull], off = Gen.berthOffset(s.p, s.E);
  for (let k = 0; k < 12; k++) if (Sim.outlineHits(s.m, off, k * Math.PI / 6, H, s.p.radius, { open: 0, inner: 0 })) { walls.push(name(s) + ' at ' + k * 30); break; }
  if (!Sim.railClears(s.p, s.E, H)) blocked.push(name(s));
});
check('she can turn all the way round there and touch nothing', !walls.length, walls.join('; '));
check('her own way in and out touches nothing', !blocked.length, blocked.join('; '));

/* On the floor that is drawn, at the height every stand is over its deck. */
const floats = [];
all.forEach(function (s) {
  if (!Sim.layBy(s.p, s.E)) return;
  const r = s.p.radius, off = Gen.berthOffset(s.p, s.E), mid = Gen.berthOffset(s.p, s.E, true);
  const stand = (mid.z - R.berthDeck(s.m, s.E)) * r, q = R.floorUnder(s.m, off.x, off.y, off.z);
  if (q !== null && q * r < 0.12 && (q * r < stand - 0.001 || q * r > stand + 0.012)) floats.push(name(s) + ' ' + (q * r * 1e3).toFixed(1) + ' for ' + (stand * 1e3).toFixed(1));
});
check('she stands on the floor drawn there, not in it and not over it', !floats.length, floats.join('; '));

/* And indoors: the cells the rooms are kept in are as big as a hull, and one
 * with the deck through it read as a wall with the sky over it. */
const sky = [];
all.forEach(function (s) {
  if (!Sim.layBy(s.p, s.E)) return;
  const tot = Sim.arrivalTotal(s.p, s.E);
  let was = false;
  for (let k = 0; k <= 60; k++) {
    const q = Sim.arrivalPose(s.p, s.sys, 0, s.E, tot * k / 60), now = Sim.insideStation(q.pos, s.sys, 0) === s.p;
    if (was && !now) { sky.push(name(s) + ' at ' + (tot * k / 60).toFixed(0) + ' s'); return; }
    was = now;
  }
  if (!was) sky.push(name(s) + ' never indoors');
});
check('and once she is indoors on the way there she stays indoors', !sky.length, sky.join('; '));

/* ---- 3. THE BERTH IS THERE, AND THE WAY THROUGH IS NOT --------------------- */
console.log('--- the stand, the rail, the clamps and the mark go with the berth ---');
const stand = [], ends = [], clamps = [], mark = [], middle = [], onLift = [], doors = [], drift = [];
all.filter(function (s) { return Sim.layBy(s.p, s.E) && s.first; }).forEach(function (s) {
  const p = s.p, r = p.radius, off = Gen.berthOffset(p, s.E), b = s.small[0], T = 4000;
  const km = function (a, q) { return Math.hypot(a.x - q.x, a.y - q.y, a.z - q.z) * r; };
  R.standsOf(p);
  const dr = R.berthDressing(s.m, s.E, r);
  if (!dr || Math.hypot(dr.stand.o[0] - off.x, dr.stand.o[1] - off.y) * r > 0.001) stand.push(name(s));
  if (dr && dr.overCar) onLift.push(name(s));
  const own = Sim.arrivalPath(p, s.E), thru = Sim.arrivalPath(p, b);
  if (km(own[4], off) > 0.001) ends.push(name(s));
  /* In plan. Its height is the floor's there, or the lift's (flythrough.test.js):
   * the stand it used to be over has gone aside with the berth. */
  if (km(thru[3], { x: off.lane.x, y: off.lane.y, z: thru[3].z }) > 0.001 || thru[3].z > off.lane.z + 1e-6) middle.push(name(s));
  if (km(own[2], thru[2]) > 0.001) doors.push(name(s));
  const ship = newShip('capital', 9000);
  Sim.dockShip(ship, p, s.sys, T, s.E);
  Sim.stepShip(ship, s.sys, T, 0);
  if (V.dist(ship.pos, Sim.berthState(p, s.sys, T, s.E).pos) > 0.05) clamps.push(name(s));
  /* Out again on the rail, from beside the way through: no push at a jamb. */
  Sim.undockShip(ship, s.sys, T, 0.003);
  if (!ship.arrival || !ship.arrival.reverse) drift.push(name(s));
  const big = newShip('capital', 9000); big.cleared[p.id] = true;
  const m1 = Sim.landingMark(big, p), sm = newShip('talon', 80); sm.cleared[p.id] = true;
  const m2 = Sim.landingMark(sm, p);
  if (m1 && m1.at === s.E && !m1.lift && km(m1.deck, { x: off.x, y: off.y, z: m1.deck.z }) > 0.001) mark.push(name(s) + ' hers');
  if (m2 && m2.at === s.E && m2.lift && km(m2.deck, { x: off.lane.x, y: off.lane.y, z: m2.deck.z }) > 0.001) mark.push(name(s) + ' the lift\'s');
});
check('the stand is drawn where she stands', !stand.length, stand.join('; '));
check('and never on a lift', !onLift.length, onLift.join('; '));
check('her rail ends there', !ends.length, ends.join('; '));
check('and starts at the same doors as every other', !doors.length, doors.join('; '));
check('the clamps hold her there', !clamps.length, clamps.join('; '));
check('she leaves on the rail, not pushed straight at the wall beside the doors', !drift.length, drift.join('; '));
check('a ship going through still stops in the middle', !middle.length, middle.join('; '));
check('the mark is the berth for her, and the middle for a ship the lift takes', !mark.length, mark.join('; '));

/* ---- 4. PUT DOWN IN THE MIDDLE ---------------------------------------------- */
console.log('--- put down in the middle by hand, she is taken on ---');
const left = [], one = {};
let took = 0;
all.forEach(function (s) {
  if (one[s.m] || !Sim.layBy(s.p, s.E)) return;
  one[s.m] = 1;
  const p = s.p, T = 4000, ship = newShip('talon', 80); ship.cleared[p.id] = true;
  const mk = Sim.landingMark(ship, p);
  if (!mk || !mk.lift) return;
  const bs = Sim.berthState(p, s.sys, T, mk.at), o = bs.off, r = p.radius;
  if (!o.lane) return;
  ship.pos = V.addScaled(V.addScaled(V.addScaled(bs.pos, bs.basis.east, (o.lane.x - o.x) * r), bs.basis.north, (o.lane.y - o.y) * r), bs.basis.up, (o.lane.z - o.z) * r);
  ship.vel = V.clone(bs.vel);
  /* Level, and down on it: the clamps wait for that (setdown.test.js). */
  ship.fwd = bs.basis.east; ship.up = bs.basis.up; ship.right = V.scale(bs.basis.north, -1);
  ship.pos = V.addScaled(ship.pos, bs.basis.up, -Sim.clampState(ship, p, s.sys, T).low);
  const got = Sim.berthCapture(ship, s.sys, T);
  if (!got || got.berth !== mk.at) left.push(name(s)); else took++;
});
check('caught where the outline is', took > 5 && !left.length, took + ' designs; ' + left.join('; '));

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
