/* navyyard.test.js - the Carrier goes through a navy yard's doorway clear of it.
 *
 *     node test/navyyard.test.js
 *
 * Astra's decision, 2026-12-25: make the smallest navy yard big enough that
 * the Carrier does not touch its doorway. A yard's radius is drawn from 1.26
 * km up and its heavy door is cut to scale, and below about 1.6 km she was in
 * the metal for up to 8 s of the way in.
 *
 *   1. no navy yard in 90 systems is under its Gen.STATION_MIN, one at least is
 *      there because of it, and nothing else about any port moved;
 *   2. at that size and up, each of the three yards takes the Carrier, the
 *      Crawler and the Capital in and out clear of it, 2 m to spare all round;
 *   3. what is drawn from the size follows it: berths, doors, the outline, and
 *      a Carrier docked there in an older save;
 *   4. a ship an older save has close beside one that grew, or inside it, is
 *      put back at the same place by it, clear of the metal, once.
 *
 * The other types that take the largest ships are stationsize.test.js.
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
const MIN = Gen.STATION_MIN.shipyard.navy;

console.log('--- the yards the seeds deal ---');
let yards = 0, atMin = 0, ports = 0;
const under = [], capture = [], others = [];
for (let k = 0; k < 90; k++) {
  Gen.generateSystem('navy' + k).ports.forEach(function (p) {
    if (p.surface || p.seaPlatform) return;
    ports++;
    if (/^yard-navy/.test(R.portModelFor(p) || '')) {
      yards++;
      if (p.radius < MIN) under.push(p.name + ' ' + p.radius.toFixed(2));
      if (p.radius === MIN) atMin++;
      if (!(p.dockCaptureRadius >= p.radius * 4 - 1e-9)) capture.push(p.name);
    } else if (p.radius === MIN) others.push(p.name);
  });
}
check('no navy yard is under ' + MIN + ' km', yards >= 8 && !under.length, yards + ' yards of ' + ports + ' stations' + (under.length ? ': ' + under.join(', ') : ''));
check('some are that size because of it', atMin >= 1, atMin + ' of them');
check('they hear a ship from as far as a station that size does', !capture.length, capture.join(', '));
check('and no other station was touched', !others.length, others.join(', '));

console.log('--- in and out of the smallest ---');
const sys = Gen.generateSystem('kawartha');
const base = sys.ports.filter(function (p) { return !p.surface && !p.seaPlatform && p.docking && !/carrier|crawler|milfuel/.test(R.portRole(p)); })[0];
const touch = [], turned = [], deep = [], doors = [], marks = [], docked = [];
let rides = 0;
['yard-navy-s', 'yard-navy-m', 'yard-navy-l'].forEach(function (model) {
  R.assignPort(R.portRole(base), model);
  [MIN, MIN + 0.25, 2.4, 3.2].forEach(function (r) {
    const p = Object.assign({}, base, { radius: r, id: model + r, dockCaptureRadius: r * 4 }), basis = Sim.portBasis(p, sys, 0);
    ['carrier', 'crawler', 'capital'].forEach(function (id) {
      const ship = shipOf(id), tag = id + ' at ' + model + ' ' + r.toFixed(2);
      if (!Sim.berthFitsHull(ship, p)) { turned.push(tag); return; }
      const b = Sim.assignBerth(ship, p), h = Sim.railHull(ship, p), wide = { w: h.w + 0.004, h: h.h, l: h.l + 0.004, rise: 0 };
      if (Gen.berthRoute(p, b)) deep.push(tag);
      const ap = Gen.berthApertures(p, b), open = { open: 1, inner: 1, berthMid: ap && ap.mid };
      if (!ap || !ap.mid) doors.push(tag);
      [false, true].forEach(function (out) {
        const tot = out ? Sim.arrivalTotal(p, b) : Sim.arrivalRideTime(ship, p, b);
        let hits = 0;
        rides++;
        for (let t = 0; t <= tot; t += 0.25) {
          const q = Sim.shipArrivalPose(ship, p, sys, 0, b, t, out, true);
          if (Math.abs(V.dot(q.fwd, basis.up)) > 0.5) continue;
          const d = V.sub(q.pos, basis.entrance.pos);
          if (Sim.outlineHits(model, { x: V.dot(d, basis.east) / r, y: V.dot(d, basis.north) / r, z: V.dot(d, basis.up) / r },
                              Math.atan2(V.dot(q.fwd, basis.north), V.dot(q.fwd, basis.east)), wide, r, open)) hits++;
        }
        if (hits) touch.push(tag + (out ? ' out ' : ' in ') + (hits / 4) + ' s');
      });
      if (r !== MIN || id !== 'carrier') return;
      /* 3. The outline she is given, and a save that has her docked there. */
      ship.cleared[p.id] = 1;
      const m = Sim.landingMark(ship, p);
      if (!m || m.at !== b) marks.push(tag);
      sys.byId[p.id] = p;
      const was = shipOf(id);
      Sim.dockShip(was, p, sys, 1000, b);
      Sim.stepShip(was, sys, 1000, 0);
      const at = Sim.berthState(p, sys, 1000, b);
      if (V.dist(was.pos, V.addScaled(at.pos, at.basis.up, h.rise)) > 0.001) docked.push(tag);
    });
  });
});
check('the yards take all three hulls', !turned.length && rides === 72, rides + ' rides' + (turned.length ? ', refused ' + turned.join(', ') : ''));
check('in the L berth', !deep.length, deep.join(', '));
check('and none of them comes within 2 m of the doorway or the walls', !touch.length, touch.slice(0, 8).join(', '));
check('with a doorway of its own to open', !doors.length, doors.join(', '));
check('an outline at it to land on', !marks.length, marks.join(', '));
check('and the clamps hold her on her stand there', !docked.length, docked.join(', '));

/* ---- 4. BESIDE ONE THAT GREW --------------------------------------------- */
console.log('--- a save made beside one that has grown since ---');
{
  ['outside', 'scars'].forEach(function (m) { require('../src/' + m + '.js'); });
  const Galaxy = require('../src/galaxy.js'), Save = require('../src/save.js');
  const grown = [], T = 5000;
  ['kawartha', 'beaverton'].forEach(function (seed) {
    const gal = Galaxy.build(seed);
    gal.stars.forEach(function (star) {
      if (grown.length >= 4) return;
      const sy = Gen.generateSystem(star.seed, Galaxy.systemOpts(gal, star));
      sy.ports.forEach(function (p) { if (p.dealtRadius && p.radius === MIN) grown.push({ seed: seed, gal: gal, star: star, sys: sy, p: p }); });
    });
  });
  check('there are yards that grew', grown.length >= 3, grown.map(function (g) { return g.p.name + ' ' + g.p.dealtRadius.toFixed(2); }).join(', '));
  const career = function (g) {
    const sh = shipOf('talon');
    sh.cargo = {}; sh.credits = 0; sh.fittings = [];
    Combat.initShip(sh); Sim.refreshShip(sh);
    return { seed: g.seed, t: T, here: g.star, sys: g.sys, galaxy: g.gal, ship: sh, visited: {}, charted: {}, standing: {}, surveys: {}, missions: [] };
  };
  const inWall = [], moved = [], speed = [], twice = [], far = [], pods = [], docks = [];
  let looked = 0, wereWall = 0;
  grown.forEach(function (g) {
    const p = g.p, was = p.dealtRadius, bs = Sim.bodyState(p, g.sys, T), model = R.portModelFor(p);
    const load = function (pos, min, extra) {
      const G = career(g);
      G.ship.pos = pos; G.ship.vel = V.add(bs.vel, { x: 0.004, y: -0.002, z: 0.001 });
      if (extra) extra(G);
      const data = JSON.parse(JSON.stringify(Save.snapshot(G)));
      delete data.stationMin;                     // as the first build to grow them wrote it
      if (min !== undefined) data.navyYardMin = min;
      const G2 = career(g);
      Save.restore(G2, data, {});
      return G2;
    };
    const old = Object.assign({}, p, { radius: was, id: p.id + '-as-dealt' });
    R.assignPort(R.portRole(old), model);
    g.sys.byId[old.id] = old;
    for (let i = 0; i < 260; i++) {
      /* All round it, from its middle to past the wall it has now. */
      const z = 1 - 2 * ((i * 0.618034) % 1), a = i * 2.39996, h = Math.sqrt(1 - z * z), d = was * (0.15 + 1.25 * ((i * 0.7548) % 1));
      const off = { x: Math.cos(a) * h * d, y: Math.sin(a) * h * d, z: z * d }, pos = V.add(bs.pos, off);
      if (R.portModelFor(old) !== model || Sim.stationSolidAt(old, pos, g.sys, T) === R.SOLID_WALL) continue;
      looked++;
      if (Sim.stationSolidAt(p, pos, g.sys, T) === R.SOLID_WALL) wereWall++;
      const s2 = load(pos).ship, tag = p.name + ' ' + i;
      if (Sim.stationSolidAt(p, s2.pos, g.sys, T) === R.SOLID_WALL) inWall.push(tag);
      if (V.dist(V.scale(V.sub(s2.pos, bs.pos), was / p.radius), off) > 1e-6) moved.push(tag);
      if (V.dist(V.sub(s2.vel, bs.vel), { x: 0.004, y: -0.002, z: 0.001 }) > 1e-9) speed.push(tag);
      if (i % 20 === 0 && V.dist(load(s2.pos, MIN).ship.pos, s2.pos) > 1e-9) twice.push(tag);
    }
    const out = V.add(bs.pos, { x: 0, y: 0, z: p.radius * 6 });
    if (V.dist(load(out).ship.pos, out) > 1e-9) far.push(p.name);
    const by = V.add(bs.pos, { x: was * 1.02, y: 0, z: 0 });
    const G3 = load(out, undefined, function (G) { G.adrift = [{ name: 'A', pos: by, vel: bs.vel, sysKey: g.star.id }, { name: 'B', pos: by, vel: bs.vel, sysKey: 'elsewhere' }]; });
    if (Math.abs(V.dist(G3.adrift[0].pos, bs.pos) - p.radius * 1.02) > 1e-6 || V.dist(G3.adrift[1].pos, by) > 1e-9) pods.push(p.name);
    const G4 = load(bs.pos, undefined, function (G) { G.ship.docked = p.id; });
    if (G4.ship.docked !== p.id) docks.push(p.name);
  });
  check('an older save there would have loaded in the metal', wereWall > 5, wereWall + ' of ' + looked + ' places');
  check('and now does not', !inWall.length, inWall.slice(0, 6).join(', '));
  check('she is at the same place by it, as much farther out as it grew', !moved.length, moved.slice(0, 6).join(', '));
  check('with the speed she had against it', !speed.length, speed.slice(0, 6).join(', '));
  check('saved again she stays where she is', !twice.length, twice.join(', '));
  check('one well clear of it is not moved', !far.length, far.join(', '));
  check('somebody adrift beside it is, in that system alone', !pods.length, pods.join(', '));
  check('and one docked there is in her berth', !docks.length, docks.join(', '));
}

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
