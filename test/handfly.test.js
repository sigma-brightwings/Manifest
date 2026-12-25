/* handfly.test.js - the approach and the way out flown by hand, in the whole
 * game, and nothing shutting on her while she is carried.
 *
 *     node test/handfly.test.js
 *
 * Astra's design, 2026-12-25: the player can fly both the approach and the
 * way out by hand, and the green outline is where to land for the lift to a
 * deeper berth; and what takes hold of the ship and moves her knows what she
 * can hit, so nothing of her goes through a wall or a door.
 *
 * Three things were wrong, each found by measuring:
 *   - asking for a berth, or one press of T, sets the docking target, and with
 *     one set the station took any ship that was slow inside its envelope,
 *     kilometres out - so a careful pilot never reached the outline;
 *   - the doors ran on the ride's clock with whatever between them: 161 of 874
 *     rides had a leaf through the hull, and a Carrier docked across a lock
 *     shorter than she is had both gates shut on her;
 *   - a station's frame leaned by its orbit's eccentricity, so the walls were
 *     felt up to 21 m from where they are drawn.
 */
'use strict';
global.window = global;
require('../src/ports.js');
Object.keys(global.PortLib).forEach(function (id) { if (/^(spine-m|yard-s|yard-m|spine-navy-m|cradle-m|cradle-s|cylinder-m|ring-m)$/.test(id)) global.PortGeo.load(id); });
const H = require('./headless-boot.js');
const G = H.G, V = global.V, Sim = global.Sim, Gen = global.Gen, R = global.Render, Combat = global.Combat;
let pass = 0, fail = 0;
const T0 = Date.now();
function check(name, ok, info) {
  if (process.env.TIMES) process.stdout.write(((Date.now() - T0) / 1000).toFixed(0) + 's ');
  if (ok) pass++; else fail++;
  console.log((ok ? '  ok   ' : '  FAIL ') + name + (info !== undefined && info !== '' ? '   ' + info : ''));
}
function heard(re) { return (G.msgLog || []).filter(function (m) { return re.test(m.text); }).length; }

H.start('kawartha');
G.tutorial = null;
for (let i = 0; i < 3; i++) H.frame(16);
const s = G.ship;
/* What the station looks like is not asked here, and painting it through the
 * harness's canvas stub is half a second a frame this close. */
['drawStationModel', 'drawStationInterior', 'drawMovers', 'drawStationOutworks', 'drawStationLights', 'drawShipModel', 'drawPortPart', 'paintMesh'].forEach(function (k) { if (R[k]) R[k] = function () { return false; }; });
/* A station whose lift goes to her berth. */
const port = G.sys.ports.filter(function (p) {
  if (p.surface || p.seaPlatform || !p.docking || !global.PortGeo.loaded(R.portModelFor(p))) return false;
  return !!Gen.berthRoute(p, Sim.assignBerth(s, p));
})[0];
check('kawartha has a station with a lift to her berth, and its art is loaded', !!port, port && port.name + ', ' + R.portModelFor(port));
if (!port) process.exit(1);
const r = port.radius, berth = Sim.assignBerth(s, port), entry = Gen.berthRoute(port, berth).entry;

function clean() {
  if (s.docked) Sim.undockShip(s, G.sys, G.t, 0.003);
  s.docked = null; s.arrival = null; s.departed = null; s.cleared = {}; s.lentBay = null;
  G.autodock = null; G.cruise = null; G.dockTarget = null; G.aboard = null; G.walk = null; G.handSaid = null;
  /* From outside, and only for the clock (see autodockgate.test.js). */
  G.viewMode = 'orbit'; G.warpIndex = 0; G.market = null; G.fugitive = null; G.wanted = {};
  G.focus = port; G.navTarget = { kind: 'body', id: port.id };
}
/* Put on a pose of the ride, at rest in the station's frame: a pilot holding
 * her there. */
function hold(pose) {
  s.pos = pose.pos; s.vel = pose.vel; s.fwd = pose.fwd; s.up = pose.up; s.right = pose.right;
}
const poseAt = function (el, out) { return Sim.shipArrivalPose(s, port, G.sys, G.t, berth, el, out); };

console.log('--- flown in by hand ---');
clean();
hold(poseAt(0));
s.cleared[port.id] = true;
check('she is cleared', Combat.isCleared(G, port));
const mark = Sim.landingMark(s, port);
check('with an outline to land on, at the lift', !!mark && mark.lift && mark.at === entry);
/* What asking for a berth does (screens.js), and the first press of T. */
G.dockTarget = port;
let taken = 0;
for (let k = 0; k < 40; k++) { hold(poseAt(0)); H.frame(33); if (s.arrival || s.docked) taken++; }
check('stopped in front of the doors with the berth asked for, she is still the pilot\'s', !taken && G.dockStatus.inRange && G.dockStatus.slowEnough);
check('and is told so, once, with the key that brings her in', heard(/yours to fly in.*green outline.*T: have us/) === 1, G.message);

H.key('t');
check('T is that key', !!G.autodock && G.autodock.mode === 'dock');
G.autodock = null; G.dockTarget = port;

/* In along the way the doors open for, to the outline, a frame at a time and
 * no faster than a careful pilot. The game's own step does the rest: the
 * doors, the walls and the clamps. */
const land = Sim.arrivalPath(port, berth), hp = s.hullHp;
let t0 = 0; { const L = Sim.legsFor(port, berth); for (let i = 0; i < 3; i++) t0 += L[i].dur; }
let el = 0, frames = 0, shutAt = null, hit = null;
s.gear = true;
/* Waiting for the doors, as she would. */
for (let k = 0; k < 120; k++) { hold(poseAt(0)); H.frame(50); }
const door = Sim.stationDoorState(port, G.sys, G.t, s, s.cleared[port.id]);
check('the doors in front of her are open', door && door.berth === entry && door.open > 0.99);
while (el < t0 && !s.arrival && !s.docked && frames < 6000) {
  el = Math.min(t0, el + 0.05);
  const was = poseAt(el);
  hold(was);
  H.frame(50); frames++;
  if (s.lastLandingHit && s.lastLandingHit.wall) { hit = el; break; }
}
check('she can be flown in to it without touching a wall', hit === null && s.hullHp === hp, hit === null ? '' : 'at ' + hit.toFixed(1) + ' s along');
check('and landed on it, the lift takes her', !!s.arrival && s.arrival.berth === berth, s.docked ? 'docked at once' : el.toFixed(1) + ' of ' + t0.toFixed(1));
for (let k = 0; k < 6000 && !s.docked; k++) H.frame(100);
check('down to her own berth', s.docked === port.id && s.dockOffset.berth === berth);

console.log('--- and out ---');
H.key('u');
check('U puts her on the rail', !!s.arrival && !!s.arrival.reverse);
H.key('u');
for (let k = 0; k < 6000 && s.arrival; k++) H.frame(100);
check('and U again lets go of her inside', !s.arrival && !s.docked && Sim.insideStation(s.pos, G.sys, G.t) === port, G.message);
let back = 0;
for (let k = 0; k < 100; k++) { H.frame(50); if (s.arrival || s.docked) back++; }
const out = Sim.stationDoorState(port, G.sys, G.t, s, false);
check('nobody takes her back while she waits for the doors', !back && out && out.open > 0.99);
/* Out the way she came, by hand. */
const basis = Sim.portBasis(port, G.sys, G.t), ap = Gen.berthApertures(port, entry), n0 = ap.normal;
s.lastLandingHit = null;
const hp2 = s.hullHp;
let gone = 0;
for (let k = 0; k < 1500 && Sim.insideStation(s.pos, G.sys, G.t); k++) {
  const b = Sim.portBasis(port, G.sys, G.t);
  const n = V.addScaled(V.addScaled(V.scale(b.east, n0[0]), b.north, n0[1]), b.up, n0[2]);
  s.vel = V.addScaled(Sim.bodyState(port, G.sys, G.t).vel, n, 0.02);
  H.frame(50); gone++;
}
check('and she flies out through them', !Sim.insideStation(s.pos, G.sys, G.t) && s.hullHp === hp2, gone + ' frames');

console.log('--- an autopilot and a stranger, as before ---');
clean();
hold(poseAt(0)); G.dockTarget = port;
for (let k = 0; k < 30 && !s.arrival; k++) { hold(poseAt(0)); s.cleared = {}; H.frame(16); }
check('a ship that has not been cleared is taken where she stops', !!s.arrival);
s.arrival = null;

/* ---- NOTHING SHUTS ON HER ------------------------------------------------ */
console.log('--- no door shuts on a ship ---');
function shipOf(id) {
  const h = Combat.HULLS[id];
  return { hullId: id, bornId: id + '-1', cls: h.cls, dryMass: h.dryMass, fuel: 30, fuelCap: 37, hull: 100, hullMax: 100,
           pos: V.zero(), vel: V.zero(), fwd: { x: 1, y: 0, z: 0 }, up: { x: 0, y: 0, z: 1 }, right: { x: 0, y: 1, z: 0 }, cleared: {} };
}
const seen = {}, places = [];
['kawartha', 'beaverton', 'driftwood', 'heartbeat', 'algonquin'].forEach(function (seed) {
  const sys = Gen.generateSystem(seed);
  sys.ports.forEach(function (p) {
    const m = R.portModelFor(p);
    if (p.surface || p.seaPlatform || !p.docking || seen[m] || !global.PortGeo.loaded(m)) return;
    seen[m] = 1; places.push({ sys: sys, p: p, m: m });
  });
});
const inDoor = [], jumps = [], parked = [];
let rides = 0, heldOpen = 0;
places.forEach(function (q) {
  const p = q.p, rr = p.radius;
  ['mule', 'meridian', 'capital', 'crawler', 'carrier'].forEach(function (id) {
    const sh = shipOf(id), b = Sim.assignBerth(sh, p), path = Sim.arrivalPath(p, b), hull = Sim.railHull(sh, p);
    if (!path) return;
    const via = typeof path.entry === 'number', at = Gen.berthApertures(p, via ? path.entry : b), to = via ? Gen.berthApertures(p, b) : null;
    const box = { w: hull.w, h: hull.h, l: hull.l, rise: 0 }, tot = Sim.arrivalRideTime(sh, p, b), bs = Sim.portBasis(p, q.sys, 0);
    const doors = function (o, i, d) { return { open: o, inner: i, berthMid: at && at.mid, innerTo: d, innerToMid: to && to.mid }; };
    [false, true].forEach(function (rev) {
      rides++;
      const tag = id + ' at ' + q.m + ' b' + b + (rev ? ' out' : ' in');
      let hits = 0, was = null, fast = 0;
      /* The way in lasts until she has come round on her stand, which for a
       * long hull is after the rail stops; the way out is the rail alone. */
      const end = rev ? Sim.arrivalTotal(p, b) : tot;
      for (let t = 0; t <= end; t += 0.2) {
        const z = Sim.shipArrivalPose(sh, p, q.sys, 0, b, t, rev), g = z.gates;
        if (was) fast = Math.max(fast, Math.abs(g.apron - was.apron), Math.abs(g.inner - was.inner));
        was = g;
        if (Math.round(t * 5) % 3 || Math.abs(V.dot(z.fwd, bs.up)) > 0.5) continue;
        const d = V.sub(z.pos, bs.entrance.pos), a = Math.atan2(V.dot(z.fwd, bs.north), V.dot(z.fwd, bs.east));
        const pt = { x: V.dot(d, bs.east) / rr, y: V.dot(d, bs.north) / rr, z: V.dot(d, bs.up) / rr };
        if (Sim.outlineHits(q.m, pt, a, box, rr, doors(1, 1, 1))) continue;       // a wall: railnose.test.js
        if (Sim.outlineHits(q.m, pt, a, box, rr, doors(1 - g.apron, 1 - g.inner, typeof g.dest === 'number' ? 1 - g.dest : 0))) hits++;
      }
      if (hits) inDoor.push(tag + ' ' + hits);
      if (fast > 0.5) jumps.push(tag + ' ' + fast.toFixed(2));
    });
    /* And once she is docked, however long she stays. */
    if (via) return;
    Sim.dockShip(sh, p, q.sys, 100, b);
    Sim.updateDockedShip(sh, q.sys, 100);
    const across = Sim.doorsAcross(p, b, sh, q.sys, 100);
    let st = null;
    for (let t = 100; t < 130; t += 0.5) { Sim.updateDockedShip(sh, q.sys, t); st = Sim.stationDoorState(p, q.sys, t, sh); }
    if (across) heldOpen++;
    if ((across && across.outer && st.open < 0.99) || (across && across.inner && st.inner < 0.99) || (!(across && across.outer) && st.open > 0.01)) parked.push(id + ' at ' + q.m);
  });
});
check('stations and hulls enough to mean something', places.length >= 3 && rides >= 24, places.map(function (q) { return q.m; }).join(', ') + ', ' + rides + ' rides');
check('no leaf is in her on the way in or out', !inDoor.length, inDoor.join(', '));
check('and the gates still run, never jump', !jumps.length, jumps.join(', '));
check('a hull longer than the lock keeps the doors she is lying in open, and no other does', !parked.length && heldOpen > 0, heldOpen + ' lying across' + (parked.length ? ': ' + parked.join(', ') : ''));

/* ---- ROUND THE CORNERS ------------------------------------------------------
 * How much of her speed changes between two frames of a ride. It was up to
 * 196 m/s, at every corner that is not a lift. */
console.log('--- she goes round a corner, not from one line to the next ---');
const jolts = [];
let most = 0;
places.forEach(function (q) {
  const p = q.p, bs = Sim.portBasis(p, q.sys, 0), n = (Gen.modelledBerths(p) || []).length;
  for (let b = 0; b < n; b++) {
    if (!Sim.arrivalPath(p, b)) continue;
    const tot = Sim.arrivalTotal(p, b);
    let at = null, vel = null, worst = 0;
    for (let t = 0; t <= tot; t += 1 / 30) {
      const z = Sim.arrivalPose(p, q.sys, 0, b, t), x = V.sub(z.pos, bs.entrance.pos);
      if (at) {
        const v = V.scale(V.sub(x, at), 30);
        if (vel) worst = Math.max(worst, V.dist(v, vel) * 1e3);
        vel = v;
      }
      at = x;
    }
    most = Math.max(most, worst);
    if (worst > 45) jolts.push(q.m + ' b' + b + ' ' + worst.toFixed(0));
  }
});
check('no jolt between frames', !jolts.length, 'most ' + most.toFixed(0) + ' m/s' + (jolts.length ? '; ' + jolts.join(', ') : ''));

/* ---- THE FRAME IS SQUARE --------------------------------------------------- */
let lean = 0;
G.sys.ports.forEach(function (p) {
  if (p.surface || p.seaPlatform) return;
  for (let t = 0; t < 2e5; t += 2e4) {
    const b = Sim.portBasis(p, G.sys, t);
    if (b) lean = Math.max(lean, Math.abs(V.dot(b.east, b.north)), Math.abs(V.dot(b.east, b.up)), Math.abs(V.dot(b.north, b.up)));
  }
});
check('a station\'s axes are square to each other all the way round its orbit', lean < 1e-9, lean.toExponential(1));

console.log(fail ? '\n' + fail + ' FAILED, ' + pass + ' passed' : '\nall ' + pass + ' passed');
process.exit(fail ? 1 : 0);
