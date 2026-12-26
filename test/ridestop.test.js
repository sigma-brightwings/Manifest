/* ridestop.test.js - T on the way in hands her over, wherever that is safe.
 *
 *     node test/ridestop.test.js
 *
 * Astra's design, 2026-12-26: a pilot who has interrupted the auto-dock still
 * has to set down in the highlighted area for the clamps to take the ship.
 * T said "Auto-dock cancelled" on the way in, and the ride went on to the
 * berth. Now it stops her and hands her over (Sim.stopArrival), until she is
 * down on the outline; from there the clamps or the lift have her, and it says
 * no.
 *
 * Every station design, a small ship and the biggest that fits, stopped every
 * three seconds of the ride. What happens after, in the whole game, is
 * setdownplay.test.js.
 */
'use strict';
['vec3', 'rng', 'slipspace', 'kepler', 'mining', 'economy', 'generate', 'galaxy', 'sim', 'combat', 'hulls']
  .forEach(function (m) { require('../src/' + m + '.js'); });
require('../src/ports.js');
require('../src/render.js');
const R = globalThis.Render, Gen = globalThis.Gen, Sim = globalThis.Sim, V = globalThis.V, Combat = globalThis.Combat;

let pass = 0, fail = 0;
function check(name, ok, info) {
  if (ok) pass++; else fail++;
  console.log((ok ? '  ok   ' : '  FAIL ') + name + (info !== undefined && info !== '' ? '   ' + info : ''));
}
function bad(list) { return list.length ? list.length + ': ' + list.slice(0, 6).join(', ') : ''; }

const seen = {}, places = [];
let ground = null;
['kawartha', 'beaverton', 'driftwood', 'heartbeat'].forEach(function (seed) {
  const sys = Gen.generateSystem(seed);
  sys.ports.forEach(function (p) {
    if (p.surface && p.docking && !p.seaPlatform && !ground) ground = { sys: sys, p: p };
    if (p.surface || p.seaPlatform || !p.docking) return;
    const m = R.portModelFor(p);
    if (!m || seen[m]) return;
    seen[m] = 1; places.push({ sys: sys, p: p, m: m });
  });
});
const DT = 0.1;
function ship(id, p) {
  const h = Combat.HULLS[id];
  const s = { hullId: id, cls: h.cls, dryMass: h.dryMass, fuel: 30, fuelCap: 37, thrusterFuel: 100, hull: 100, hullMax: 100, hullHp: 100,
              pos: V.zero(), vel: V.zero(), thrust: V.zero(), angRate: { pitch: 0, yaw: 0, roll: 0 }, gear: true, cleared: {} };
  s.cleared[p.id] = true;
  return s;
}
function local(q, t, pos) {
  const b = Sim.portBasis(q.p, q.sys, t), d = V.sub(pos, b.entrance.pos);
  return [V.dot(d, b.east), V.dot(d, b.north), V.dot(d, b.up)];
}
function gap(a, b) { return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]); }
/* From `far` km off the hold, up and to one side of the way in. */
function begin(q, s, far) {
  const b = Sim.portBasis(q.p, q.sys, 0), h = Sim.shipArrivalPose(s, q.p, q.sys, 0, Sim.assignBerth(s, q.p), 0);
  if (!h) return false;
  const out = V.norm(V.sub(h.pos, b.entrance.pos));
  s.pos = V.addScaled(V.addScaled(h.pos, out, far), b.up, far * 0.3); s.vel = h.vel; s.fwd = V.scale(out, -1); s.up = V.clone(b.up); s.right = V.norm(V.cross(s.fwd, s.up));
  return Sim.beginArrival(s, q.p, q.sys, 0);
}
function snap(s) { const c = Object.assign({}, s); c.arrival = Object.assign({}, s.arrival); c.cleared = Object.assign({}, s.cleared); return c; }

const went = [], quick = [], kept = [], jumps = [], late = [], silly = [];
let stops = 0, noes = 0, rides = 0, longest = 0;
places.forEach(function (q) {
  ['talon', 'capital', 'carrier'].forEach(function (id) {
    const s = ship(id, q.p), what = q.m + ' ' + id;
    if (id !== 'talon' && !(Sim.berthFitsHull ? Sim.berthFitsHull(s, q.p, Sim.assignBerth(s, q.p)) : true)) return;
    if (!Sim.landingMark(s, q.p) || !begin(q, s, id === 'talon' ? 6 : 1.5)) return;
    rides++;
    s.departed = { port: q.p.id, berth: 0 };     // launched from here earlier
    const a0 = s.arrival, by = (a0.lead || 0) + Sim.rideStopBy(q.p, a0.berth), end = a0.dur;
    /* The hardest the ride itself speeds up or slows on the way to the doors. */
    let own = 0;
    { const c = snap(s); let was = local(q, 0, c.pos), v0 = null;
      for (let k = 1; k * DT < by; k++) { Sim.stepArrival(c, q.sys, k * DT); const now = local(q, k * DT, c.pos), v = gap(now, was) / DT; if (v0 !== null) own = Math.max(own, Math.abs(v - v0) / DT); v0 = v; was = now; } }
    let t = 0;
    for (let at = 1; at < end - 0.5; at += 3) {
      while (t < at - 1e-9) { t = Math.min(at, t + DT); Sim.stepArrival(s, q.sys, t); }
      const c = snap(s), w = Sim.stopArrival(c, q.sys, t), tag = what + ' at ' + at + ' s';
      if (!w) { silly.push(tag); continue; }
      if (!w.ok) {
        noes++;
        /* Too late only if she is on the outline within the time it takes to
         * stop, or past it. */
        let on = by - at < 0.25 && 'lift';
        if (!on) {
          const d = snap(s); d.pos = s.pos;
          for (let k = 0; k <= 40 && !on; k++) { Sim.stepArrival(d, q.sys, t + k * DT); if (Sim.clampState(d, q.p, q.sys, t + k * DT).takes) on = 'down'; }
        }
        if (!on || (w.why !== on && !(on === 'lift' && w.why === 'down'))) silly.push(tag + ' ' + w.why);
        if (!c.arrival || c.arrival.stop) kept.push(tag);
        continue;
      }
      stops++; longest = Math.max(longest, w.wait);
      let was = local(q, t, c.pos), v0 = null, tt = t, worst = 0;
      for (let k = 0; k < 400 && c.arrival; k++) {
        tt += DT; Sim.stepArrival(c, q.sys, tt);
        const now = local(q, tt, c.pos), v = gap(now, was) / DT;
        if (v0 !== null) worst = Math.max(worst, Math.abs(v - v0) / DT);
        v0 = v; was = now;
      }
      if (c.arrival || c.docked) { kept.push(tag); continue; }
      if (tt - t > w.wait + 2 * DT) late.push(tag);
      if (worst > Math.max(0.13, own * 1.1)) jumps.push(tag + ' ' + (worst * 1e3).toFixed(0) + ' m/s2, ride ' + (own * 1e3).toFixed(0));
      /* Hers: standing still beside the station, still cleared, and the
       * outline still lit. */
      const p1 = local(q, tt, c.pos), free = V.addScaled(c.pos, c.vel, 0.5), p2 = local(q, tt + 0.5, free);
      if (v0 > 0.008 || gap(p1, p2) / 0.5 > 0.001) quick.push(tag + ' ' + (v0 * 1e3).toFixed(1) + ', ' + (gap(p1, p2) * 2e3).toFixed(1) + ' m/s');
      if (!c.cleared[q.p.id] || c.departed || !Sim.landingMark(c, q.p) || !c.rideStopped || Sim.clampState(c, q.p, q.sys, tt).takes) went.push(tag);
      if (Sim.stationDoorState(q.p, q.sys, tt + 3, c, true).berth !== Sim.landingMark(c, q.p).at) went.push(tag + ' doors');
    }
  });
});
check('stopped wherever it can be, and only there', !silly.length, rides + ' rides, ' + places.length + ' designs, ' + stops + ' stops, ' + noes + ' too late' + (silly.length ? '; ' + bad(silly) : ''));
check('a stop ends the ride, and too late leaves it running', !kept.length, bad(kept));
check('...in the time it said, never more than ten seconds', !late.length && longest < 10, longest.toFixed(1) + ' s ' + bad(late));
check('...braking no harder than the ride does', !jumps.length, bad(jumps));
check('...and she is handed over standing still', !quick.length, bad(quick));
check('...still cleared, the outline lit and its doors hers', !went.length, bad(went));

/* Asked twice, or where there is nothing to hand over. */
{
  const q = places.filter(function (x) { const s = ship('talon', x.p); return Sim.landingMark(s, x.p); })[0], s = ship('talon', q.p);
  begin(q, s, 6); for (let t = 0; t < 8; t += DT) Sim.stepArrival(s, q.sys, t);
  const one = Sim.stopArrival(s, q.sys, 8), two = Sim.stopArrival(s, q.sys, 8 + one.wait / 2);
  check('asked twice, she is still stopping', one.ok && two.ok && two.already && Math.abs(two.wait - one.wait / 2) < 1e-6);
  const u = ship('talon', q.p); u.cleared = {}; begin(q, u, 6); Sim.stepArrival(u, q.sys, 3);
  check('with no clearance there is no outline, so the ride goes on', Sim.stopArrival(u, q.sys, 3).why === 'mark' && !!u.arrival && !u.arrival.stop);
  if (ground) {
    const g = ship('talon', ground.p); g.arrival = { port: ground.p.id, berth: 0, at: 0, lead: 0, dur: 40 };
    check('a pad on a world says no', Sim.stopArrival(g, ground.sys, 3).why === 'ground');
  }
  check('and not docked, nothing', Sim.stopArrival(ship('talon', q.p), q.sys, 0) === null);
}

console.log(fail ? '\n' + fail + ' FAILED, ' + pass + ' passed' : '\nall ' + pass + ' passed');
process.exit(fail ? 1 : 0);
