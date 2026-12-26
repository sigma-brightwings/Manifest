/* stationsize.test.js - the smallest station of every type takes the largest
 * ships that dock there.
 *
 *     node test/stationsize.test.js
 *
 * Astra's decision, 2026-12-26: make the smallest size of any station type
 * suit the largest ships there are now. The Crawler is left out: she is not
 * meant to dock. The sizes and what they were measured from are at
 * Gen.STATION_MIN; the navy's yards came first and have navyyard.test.js.
 *
 *   1. no yard or highport the seeds deal is under its least size, some are
 *      there because of it, and nothing else about any port moved;
 *   2. at that size and up the Carrier, the Capital, the Meridian and the
 *      Leviathan fly straight into an L berth, in and out, and touch nothing;
 *   3. the two bands of spine where the Carrier was parked with her nose in a
 *      wall while there was room nearer in;
 *   4. a ship an older save has close beside one that grew is put back at the
 *      same place by it, from either size it has been.
 *
 * The largest ships the other types take, at the smallest there is of each,
 * are walked by berths.test.js and flythrough.test.js at the sizes there are; here the
 * four longest at 0.74 km.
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
function bad(list) { return list.length ? list.length + ': ' + list.slice(0, 6).join(', ') : ''; }
function shipOf(id) {
  return { hullId: id, dryMass: Combat.HULLS[id].dryMass, pos: V.zero(), vel: V.zero(),
           fwd: { x: 1, y: 0, z: 0 }, up: { x: 0, y: 0, z: 1 }, right: { x: 0, y: -1, z: 0 }, cleared: {} };
}
const MIN = Gen.STATION_MIN;

console.log('--- what the seeds deal ---');
{
  const under = [], grew = {}, many = {}, capture = [], others = [], odd = [];
  for (let k = 0; k < 120; k++) {
    Gen.generateSystem('sizes' + k).ports.forEach(function (p) {
      if (p.surface || p.seaPlatform) return;
      const role = p.market && p.market.role, least = MIN[role] && MIN[role][p.livery], key = p.livery + ' ' + role;
      if (p.dealtRadius && !(least && p.radius === least && p.dealtRadius < least)) odd.push(p.name);
      if (!least) { if (p.dealtRadius) others.push(p.name); return; }
      many[key] = (many[key] || 0) + 1;
      if (p.dealtRadius) grew[key] = (grew[key] || 0) + 1;
      if (p.radius < least) under.push(p.name + ' ' + p.radius.toFixed(2));
      if (!(p.dockCaptureRadius >= p.radius * 4 - 1e-9)) capture.push(p.name);
    });
  }
  const keys = Object.keys(many).sort();
  check('no yard or highport is under its least size', keys.length >= 4 && !under.length, keys.map(function (k) { return k + ' ' + (grew[k] || 0) + ' of ' + many[k] + ' grown'; }).join(', ') + bad(under));
  check('some are that size because of it', (grew['civ shipyard'] || 0) > 0 && (grew['civ highport'] || 0) > 0);
  check('they hear a ship from as far as a station that size does', !capture.length, bad(capture));
  check('and no other station was touched', !others.length && !odd.length, bad(others.concat(odd)));
  check('the ports it is for are the ones that take XL ships', Object.keys(MIN).every(function (r) { return Combat.takesXL({ market: { role: r } }); }) &&
        ['orbital', 'agri', 'mining', 'reprocessing', 'milfuel', 'refinery'].every(function (r) { return !Combat.takesXL({ market: { role: r } }); }));
}

const sys = Gen.generateSystem('kawartha');
const base = sys.ports.filter(function (p) { return !p.surface && !p.seaPlatform && p.docking && !/carrier|crawler|milfuel/.test(R.portRole(p)); })[0];
/* In and out of `model` at `r`: null if she touches nothing with `spare` km
 * to spare all round and flies straight into an L berth, or what is wrong. A
 * look every fifth of a second, which is closer than her turns are planned. */
function ride(model, r, id, spare, anyBerth) {
  const p = Object.assign({}, base, { radius: r, id: model + r, dockCaptureRadius: r * 4 }), basis = Sim.portBasis(p, sys, 0), ship = shipOf(id);
  if (!Sim.berthFitsHull(ship, p)) return 'refused';
  const b = Sim.assignBerth(ship, p), h = Sim.railHull(ship, p), wide = { w: h.w + spare * 2, h: h.h, l: h.l + spare * 2, rise: 0 };
  if (!anyBerth && Gen.berthRoute(p, b)) return 'taken deeper in';
  const ap = Gen.berthApertures(p, b), open = { open: 1, inner: 1, berthMid: ap && ap.mid };
  let worst = 0;
  [false, true].forEach(function (out) {
    const tot = out ? Sim.arrivalTotal(p, b) : Sim.arrivalRideTime(ship, p, b);
    let hits = 0;
    for (let t = 0; t <= tot; t += 0.2) {
      const q = Sim.shipArrivalPose(ship, p, sys, 0, b, t, out, true), u = V.dot(q.fwd, basis.up);
      if (Math.abs(u) > 0.98) continue;
      const d = V.sub(q.pos, basis.entrance.pos);
      if (Sim.outlineHits(model, { x: V.dot(d, basis.east) / r, y: V.dot(d, basis.north) / r, z: V.dot(d, basis.up) / r },
                          Math.atan2(V.dot(q.fwd, basis.north), V.dot(q.fwd, basis.east)), wide, r, open, Math.asin(u))) hits++;
    }
    worst = Math.max(worst, hits);
  });
  return worst ? 'touches for ' + (worst * 0.2).toFixed(1) + ' s' : null;
}

console.log('--- in and out of the smallest ---');
{
  const XL = ['carrier', 'capital', 'meridian', 'leviathan'], wrong = [];
  let n = 0;
  const sweep = function (model, sizes, ids) {
    R.assignPort(R.portRole(base), model);
    sizes.forEach(function (r) { ids.forEach(function (id) { n++; const w = ride(model, r, id, 0); if (w) wrong.push(id + ' at ' + model + ' ' + r.toFixed(2) + ' ' + w); }); });
  };
  [['yard', MIN.shipyard.civ], ['yard-syn', MIN.shipyard.syn], ['yard-navy', MIN.shipyard.navy]].forEach(function (q) {
    ['s', 'm', 'l'].forEach(function (z) { sweep(q[0] + '-' + z, [q[1]], XL); sweep(q[0] + '-' + z, [q[1] + 0.15, q[1] + 0.6, 3.6, 5.5], ['carrier']); });
  });
  ['cradle', 'cylinder', 'ring', 'spine'].forEach(function (k) {
    ['s', 'm', 'l'].forEach(function (z) {
      sweep(k + '-' + z, [MIN.highport.civ], XL);
      sweep(k + '-' + z, [2.05, 2.45, 3.1, 4.6], ['carrier']);
      ['syn', 'navy'].forEach(function (l) { if (globalThis.PortLib[k + '-' + l + '-' + z]) sweep(k + '-' + l + '-' + z, [MIN.highport[l]], ['carrier']); });
    });
  });
  check('all four take their own L berth, in and out, and touch nothing', !wrong.length, n + ' ships' + (wrong.length ? '; ' + bad(wrong) : ''));
  const nose = [];
  [['spine-s', [2.21, 2.25, 2.28]], ['spine-m', [2.83, 2.87, 2.95]]].forEach(function (q) {
    R.assignPort(R.portRole(base), q[0]);
    q[1].forEach(function (r) { ['carrier', 'capital'].forEach(function (id) { const w = ride(q[0], r, id, 0); if (w) nose.push(id + ' at ' + q[0] + ' ' + r + ' ' + w); }); });
  });
  check('and at the spines where she was parked with her nose in a wall', !nose.length, bad(nose));
  /* What it was: a civil yard and a large spine as small as they were dealt. */
  R.assignPort(R.portRole(base), 'yard-m'); const y = ride('yard-m', 2.0, 'carrier', 0);
  R.assignPort(R.portRole(base), 'spine-l'); const s = ride('spine-l', 1.6, 'carrier', 0);
  check('smaller than that, they do not take her so', y === 'taken deeper in' && s === 'refused', y + '; ' + s);
  const small = [];
  ['cradle', 'cylinder', 'ring', 'spine', 'refinery', 'skimmer'].forEach(function (k) {
    const m = globalThis.PortLib[k + '-s'] ? k + '-s' : k + '-l';
    R.assignPort(R.portRole(base), m);
    ['tanker', 'longhaul', 'cutter', 'peregrine'].forEach(function (id) { const w = ride(m, 0.74, id, 0); if (w) small.push(id + ' at ' + m + ' ' + w); });
  });
  check('the types that take nothing bigger than an L take those at 0.74 km', !small.length, bad(small));
}

/* ---- 4. A SAVE BESIDE ONE THAT GREW --------------------------------------- */
console.log('--- a save made beside one that has grown since ---');
{
  ['outside', 'scars'].forEach(function (m) { require('../src/' + m + '.js'); });
  const Galaxy = require('../src/galaxy.js'), Save = require('../src/save.js'), T = 5000, want = {}, moved = [], still = [], first = [];
  ['kawartha', 'beaverton'].forEach(function (seed) {
    const gal = Galaxy.build(seed);
    gal.stars.forEach(function (star) {
      if (Object.keys(want).length >= 4) return;
      const sy = Gen.generateSystem(star.seed, Galaxy.systemOpts(gal, star));
      sy.ports.forEach(function (p) { const k = p.livery + ' ' + p.market.role; if (p.dealtRadius && !want[k]) want[k] = { seed: seed, gal: gal, star: star, sys: sy, p: p }; });
    });
  });
  const keys = Object.keys(want).sort();
  check('there are some of four types', keys.length >= 4, keys.map(function (k) { return k + ' ' + want[k].p.dealtRadius.toFixed(2); }).join(', '));
  keys.forEach(function (k) {
    const g = want[k], p = g.p, mid = Sim.bodyState(p, g.sys, T);
    const load = function (pos, edit) {
      const career = function () {
        const sh = shipOf('talon'); sh.cargo = {}; sh.credits = 0; sh.fittings = [];
        Combat.initShip(sh); Sim.refreshShip(sh);
        return { seed: g.seed, t: T, here: g.star, sys: g.sys, galaxy: g.gal, ship: sh, visited: {}, charted: {}, standing: {}, surveys: {}, missions: [] };
      };
      const A = career(), B = career(); A.ship.pos = pos; A.ship.vel = mid.vel;
      const data = JSON.parse(JSON.stringify(Save.snapshot(A)));
      edit(data); Save.restore(B, data, {});
      return B.ship.pos;
    };
    const off = { x: p.dealtRadius * 0.9, y: p.dealtRadius * 0.5, z: 0.1 }, pos = V.add(mid.pos, off);
    const was = function (from) { return V.add(mid.pos, V.scale(off, p.radius / from)); };
    if (V.dist(load(pos, function (d) { delete d.stationMin; }), was(p.dealtRadius)) > 1e-6) moved.push(k);
    if (V.dist(load(pos, function () {}), pos) > 1e-9) still.push(k);
    /* From the build that had grown the navy's yards alone. */
    const navy = p.livery === 'navy' && p.market.role === 'shipyard';
    if (V.dist(load(pos, function (d) { delete d.stationMin; d.navyYardMin = 1.65; }), navy ? pos : was(p.dealtRadius)) > 1e-6) first.push(k);
  });
  check('from before, she is at the same place by it, as much farther out as it grew', !moved.length, moved.join(', '));
  check('from now, she is where she was', !still.length, still.join(', '));
  check('from the day only the navy yards had grown, the rest have', !first.length, first.join(', '));
}

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
