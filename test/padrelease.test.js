/* padrelease.test.js — "move to launch pad" ends ON the pad, with the doors
 * open and the ship her pilot's.
 *
 *     node test/padrelease.test.js
 *
 * Astra, 2026-12-20: "'move to launch pad' should also grant launch
 * permission and release control to the ship at the moment the doors have
 * opened."
 *
 * At a station the transfer to the exit pad was the arrival run backwards
 * to its very first frame: across to the heavy bay's stand (the pad), the
 * outer doors run back, and then the rail carried her on out through the
 * throat, shut the doors in front of her and held her three seconds more
 * before letting go. Measured on the home system's stations, she was let go
 * 15 to 34 s after she had reached the pad with the doors open, outside,
 * with the launch already flown for her.
 *
 * Held here, on every berth of every station in the home system that has a
 * rail out:
 *   - a transfer lets go INSIDE the station, when the outer doors are open;
 *   - not before they are open, and not seconds after;
 *   - at rest in the station's frame, and the doors stay open over her;
 *   - an idle pilot is not drifted into a wall while she reads the message;
 *   - a plain undock (U) is not changed: the rail still carries her out.
 * The launch permission and the port's words are main.js's (exitTransfer);
 * the last section boots the real game for those.
 */
'use strict';
global.window = global.window || global;
['vec3', 'rng', 'slipspace', 'kepler', 'mining', 'economy', 'generate', 'galaxy', 'sim', 'combat', 'hulls']
  .forEach(function (m) { require('../src/' + m + '.js'); });
try { require('../src/ports.js'); } catch (e) {}
require('../src/render.js');
const Sim = global.Sim, Gen = global.Gen, V = global.V, R = global.Render, Combat = global.Combat;

let pass = 0, fail = 0;
function check(msg, c, extra) {
  if (c) { pass++; console.log('  ok   ' + msg + (extra ? '   ' + extra : '')); }
  else { fail++; console.log('  FAIL ' + msg + (extra ? '   ' + extra : '')); }
}

const sys = Gen.generateSystem('kawartha');
const stations = sys.ports.filter(function (p) { return !p.surface && !p.seaPlatform && p.docking; });
function newShip() {
  const h = Combat.HULLS.talon;
  return { hullId: 'talon', bornId: 'talon-1', dryMass: h.dryMass, fuel: 30, fuelCap: 37, thrusterFuel: 16, thrusterCap: 16,
           hull: 100, hullMax: 100, pos: V.zero(), vel: V.zero(), fwd: { x: 1, y: 0, z: 0 }, up: { x: 0, y: 0, z: 1 },
           right: { x: 0, y: 1, z: 0 }, cleared: {}, maxAccel: 0.03 };
}
const STEP = 0.1;
/* Run a departure to the moment the rail lets go. */
function leave(port, b, opts) {
  const ship = newShip(), t0 = 5000;
  Sim.dockShip(ship, port, sys, t0, b);
  /* Parked a while, so the airlock is where a parked ship leaves it. */
  for (let w = 0; w < 80; w++) Sim.stationDoorState(port, sys, t0 - 8 + w * STEP, ship);
  Sim.undockShip(ship, sys, t0, 0.003, opts);
  if (!ship.arrival) return null;
  const dur = ship.arrival.dur;
  let el = 0, doorAtEnd = 0, openedAt = null;
  while (ship.arrival && el < dur + 60) {
    el += STEP;
    const d = Sim.stationDoorState(port, sys, t0 + el, ship);
    if (d && d.open >= 0.999 && openedAt === null) openedAt = el;
    doorAtEnd = d ? d.open : 0;
    Sim.stepArrival(ship, sys, t0 + el);
  }
  return { ship: ship, t: t0 + el, el: el, dur: dur, door: doorAtEnd, openedAt: openedAt };
}

console.log('--- a transfer to the pad lets go on the pad, doors open ---');
let rails = 0, outside = [], shut = [], late = [], moving = [], closed = [], hit = [], lostLate = Infinity, worstLate = 0;
let carried = 0, uChanged = [], heldForDoor = 0;
const noWay = [], ways = {}, flewInto = [], neverOut = [];
stations.forEach(function (port) {
  const n = Gen.bayGeometry(port).berths, tag0 = port.name + ' [' + R.portModelFor(port) + ']';
  for (let b = 0; b < n; b++) {
    const got = leave(port, b, { transfer: true });
    if (!got) continue;
    rails++;
    const tag = tag0 + ' b' + b, ship = got.ship;
    if (Sim.insideStation(ship.pos, sys, got.t) !== port) { outside.push(tag); continue; }
    if (!(got.door >= 0.999)) shut.push(tag + ' ' + got.door.toFixed(2));
    /* The moment she is on the pad with the doors open, give or take a
     * step: not held on the rail after that. The airlock usually has the
     * doors back long before she has crossed the station to the pad, so
     * the moment is whichever comes later. */
    const legs = Sim.legsFor(port, b);
    let tPad = 0;
    for (let i = 0; i < legs.length && legs[i].id !== 'settle'; i++) tPad += legs[i].dur;
    const due = Math.max(got.openedAt === null ? 0 : got.openedAt, got.dur - tPad);
    const lag = got.el - due;
    if (got.el > got.dur - tPad + 2 * STEP) heldForDoor++;
    worstLate = Math.max(worstLate, lag);
    if (lag > 2 * STEP + 1e-9) late.push(tag + ' ' + lag.toFixed(1) + ' s after');
    const ps = Sim.bodyState(port, sys, got.t);
    const rel = V.len(V.sub(ship.vel, ps.vel));
    if (rel > 0.0005) moving.push(tag + ' ' + (rel * 1000).toFixed(2) + ' m/s');
    /* Twenty seconds with nobody at the controls: the doors stay open over
     * her and she is not carried into a wall. */
    let t = got.t, bad = false, doorsOk = true;
    for (let k = 0; k < 200; k++) {
      t += STEP;
      ship.pos = V.addScaled(ship.pos, V.add(ship.vel, V.zero()), STEP);
      const ps2 = Sim.bodyState(port, sys, t), ps1 = Sim.bodyState(port, sys, t - STEP);
      ship.vel = V.add(ship.vel, V.sub(ps2.vel, ps1.vel));       // she co-orbits: the station's own acceleration
      const d = Sim.stationDoorState(port, sys, t, ship);
      if (!d || d.open < 0.999) doorsOk = false;
      if (Sim.stationSolidAt(port, ship.pos, sys, t) === R.SOLID_WALL) bad = true;
    }
    if (!doorsOk) closed.push(tag);
    if (bad) hit.push(tag);
    /* AND SHE CAN FLY OUT, the way the port says the doors are. A pad's way
     * out is not always past her nose: a ring's pad is the floor of its
     * well. One axis held, 5 m/s2 up to 30 m/s, straight out, no wall. */
    const again = leave(port, b, { transfer: true });
    const way = again.ship.padReleased && again.ship.padReleased.way;
    if (way !== 'ahead' && way !== 'overhead') { noWay.push(tag + ' ' + way); continue; }
    ways[way] = (ways[way] || 0) + 1;
    const s2 = again.ship, axis = way === 'ahead' ? s2.fwd : s2.up;
    let t2 = again.t, out = false, wall = false;
    for (let k = 0; k < 2400 && !out && !wall; k++) {
      t2 += STEP;
      const pa = Sim.bodyState(port, sys, t2 - STEP), pb = Sim.bodyState(port, sys, t2);
      s2.vel = V.add(s2.vel, V.sub(pb.vel, pa.vel));
      if (V.len(V.sub(s2.vel, pb.vel)) < 0.03) s2.vel = V.addScaled(s2.vel, axis, 0.005 * STEP);
      s2.pos = V.addScaled(s2.pos, s2.vel, STEP);
      if (Sim.stationSolidAt(port, s2.pos, sys, t2) === R.SOLID_WALL) wall = true;
      else if (Sim.insideStation(s2.pos, sys, t2) !== port) out = true;
    }
    if (wall) flewInto.push(tag + ' (' + way + ')');
    else if (!out) neverOut.push(tag + ' (' + way + ')');
  }
  /* And a plain undock from the same berths. */
  for (let b = 0; b < n; b++) {
    const got = leave(port, b);
    if (!got) continue;
    carried++;
    if (Sim.insideStation(got.ship.pos, sys, got.t) === port) uChanged.push(tag0 + ' b' + b);
    if (Math.abs(got.el - got.dur) > 2 * STEP) uChanged.push(tag0 + ' b' + b + ' ' + got.el.toFixed(1) + ' of ' + got.dur.toFixed(1) + ' s');
  }
});
check('there are rails out to look at', rails > 0, rails + ' berths on ' + stations.length + ' stations');
check('she is let go inside the station, on the pad', outside.length === 0, outside.length + ' let go outside' + (outside.length ? ': ' + outside.slice(0, 4).join(', ') : ''));
check('with the outer doors open', shut.length === 0, shut.slice(0, 4).join(', '));
check('at the moment they have opened, not seconds after', late.length === 0, late.length ? late.slice(0, 4).join(', ') : 'worst ' + worstLate.toFixed(1) + ' s; ' + heldForDoor + ' held on the pad for a door still running');
check('at rest in the station\'s frame', moving.length === 0, moving.slice(0, 4).join(', '));
check('the doors stay open over her for as long as she sits there', closed.length === 0, closed.slice(0, 4).join(', '));
check('and twenty seconds with nobody at the controls puts her into no wall', hit.length === 0, hit.slice(0, 4).join(', '));
check('the release says which way the doors are: ahead, or overhead', noWay.length === 0,
      noWay.length ? noWay.slice(0, 4).join(', ') : JSON.stringify(ways));
check('and that one axis held takes her out of the station through no wall', flewInto.length === 0 && neverOut.length === 0,
      (flewInto.length ? 'into a wall: ' + flewInto.slice(0, 4).join(', ') : '') + (neverOut.length ? ' never out: ' + neverOut.slice(0, 4).join(', ') : ''));
check('a plain undock is unchanged: the rail carries her out, its whole length', carried > 0 && uChanged.length === 0, carried + ' berths' + (uChanged.length ? '; ' + uChanged.slice(0, 4).join(', ') : ''));

/* ---- THE WORDS AND THE PERMISSION, in the running game -------------------
 * main.js exitTransfer, driven the way the F4 row drives it. */
console.log('--- asked for on F4: the launch is granted and the port says she is yours ---');
const H = require('./headless-boot.js');
H.start();
const G = H.G, W = H.W;
const home = G.sys.byId[G.ship.docked];
check('a new career is docked at a station', !!home && !home.surface, home ? home.name : 'not docked');
if (home && !home.surface) {
  /* A berth with a rail out (some are open clamps: nothing to ride). */
  const nb = W.Gen.bayGeometry(home).berths;
  let rode = -1;
  for (let b = 0; b < nb && rode < 0; b++) {
    W.Sim.dockShip(G.ship, home, G.sys, G.t, b);
    G.ship.launchOk = null;
    G.msgLog = [];
    G.exitTransfer(home);
    if (G.ship.arrival) rode = b;
  }
  check('there is a berth to ride out of', rode >= 0, 'berth ' + rode + ' of ' + nb);
  check('the launch is granted as the transfer starts', W.Combat.launchCleared(G, home));
  let frames = 0;
  while (W.Sim.arrivalActive(G.ship) && frames < 20000) { H.frame(100); frames++; }
  const log = (G.msgLog || []).map(function (m) { return m.text; }).join(' | ');
  check('the rail lets go of her inside, on the pad', !G.ship.arrival && !G.ship.docked &&
        W.Sim.insideStation(G.ship.pos, G.sys, G.t) === home, (frames / 10).toFixed(0) + ' s');
  check('the port says the doors are open, she is cleared and she is hers',
        /doors are open (ahead|overhead)/i.test(log) && /cleared to launch/i.test(log) && /yours/i.test(log), log.slice(-200));
  check('she still holds the launch while she is on the pad', W.Combat.launchCleared(G, home));
  for (let k = 0; k < 20; k++) H.frame(100);
  check('nothing takes her back: two seconds on she is still free, still inside',
        !G.ship.arrival && !G.ship.docked && W.Sim.insideStation(G.ship.pos, G.sys, G.t) === home);
  /* The pad is a berth's stand or beside one, and a free hull by a berth
   * it holds no docking clearance for is told off (main.js nagUncleared).
   * She was put there by the port a moment ago. */
  const after = (G.msgLog || []).map(function (m) { return m.text; }).join(' | ');
  check('and the port does not then tell her off for being in the bay it put her in',
        !/not been given|clamps stay open/i.test(after), after.slice(-160));
  /* Out of the doors, by whatever means: the launch is spent. */
  const ps = W.Sim.bodyState(home, G.sys, G.t);
  G.ship.pos = W.V.add(ps.pos, { x: (home.radius || 1) * 6, y: 0, z: 0 });
  G.ship.vel = ps.vel;
  for (let k = 0; k < 5; k++) H.frame(100);
  check('once she is out of the station the launch is spent', !W.Combat.launchCleared(G, home));
}

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
