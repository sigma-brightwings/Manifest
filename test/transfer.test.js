/* transfer.test.js — getting in and out of the 24-09 ports the way the art
 * says you do.
 *
 *     node test/transfer.test.js
 *
 * Astra, 2026-09-24:
 *   - S and M hulls reach their bays through the L bay entrances, carried
 *     by the cargo elevators ("In Cradle station, for example").
 *   - The ground stations (pad, mountain, runway, and their city-built
 *     forms) have their bays underground; the way down is the site's own.
 *   - "fix that bug where you're re-docked immediately after the ship
 *     doesn't launch."
 *   - "a 'request transfer to exit pad' which takes you back the way you
 *     came in."
 */
global.window = global.window || global;
var V = require('../src/vec3.js');
require('../src/economy.js');
var Gen = require('../src/generate.js');
var Sim = require('../src/sim.js');
require('../src/hulls.js');
require('../src/ports.js');
var Render = require('../src/render.js');
var Galaxy = require('../src/galaxy.js');

var pass = 0, fail = 0;
function check(n, c, d) {
  if (c) { pass++; console.log('  ok   ' + n + (d ? '   ' + d : '')); }
  else { fail++; console.log('  FAIL  ' + n + (d ? '   ' + d : '')); }
}

/* ---- every S/M berth of every orbital design has a way in ------------- */
console.log('--- S/M in through the L bay ---');
/* OR DOCKED AT ITS OWN DOOR, SAYING WHY (2026-11-04). Every bay whose only
 * "route" in was an elevator bridge - a straight line through whatever lay
 * between two decks - was a hull through the structure at the exact test
 * (interiors.test: 58 of 166 inner legs). The converter now leaves such a
 * bay unrouted, docked at its own mouth, with the reason on the anchor. */
var lib = global.PortLib, smTotal = 0, smRouted = 0, missing = [], ownDoor = 0;
Object.keys(lib).forEach(function (id) {
  var m = lib[id];
  var b = m && m.anchors && m.anchors.berths;
  if (!b || m.entrances) return;                       // ground sites below
  var hasL = b.some(function (x) { return x.cls === 'L'; });
  if (!hasL) return;
  b.forEach(function (x) {
    if (x.cls !== 'SM') return;
    smTotal++;
    if (typeof x.entry === 'number' && x.via) smRouted++;
    else if (x.unrouted && /^(door|field|curtain)$/.test(x.kind || '')) ownDoor++;
    else missing.push(id + ':' + x.node);
  });
});
check('every S/M berth behind an L bay has a route in, or a door of its own and the reason it has no route',
      smTotal > 0 && smRouted + ownDoor === smTotal,
      smRouted + ' routed + ' + ownDoor + ' at their own doors / ' + smTotal + (missing.length ? '  missing ' + missing.slice(0, 6).join(' ') : ''));
['cradle-m', 'cradle-l'].forEach(function (id) {
  var m = lib[id];
  var n = m ? m.anchors.berths.filter(function (x) { return x.cls === 'SM' && x.via; }).length : 0;
  check(id + ': the small bays are reached by way of the heavy bay', n > 0 && !!m.carriers,
        n + ' routed, ' + (m && m.carriers ? m.carriers.length : 0) + ' carrier volume(s)');
});

/* AND THE HEAVY BAY THEY COME IN BY IS ONE YOU CAN FLY TO: a route in
 * through a bay with no clear line to open space is no way in at all. */
(function () {
  /* An ORBITAL-role port, as in the lift sweep below: the seed's first
   * station is a shipyard since stars stage 2, and a shipyard wears the
   * yard's model whatever 'orbital' is set to. Found 2026-12-20: this
   * sweep had been asking yard-l the same question 63 times (and passing).
   * `wore` is what would have said so. */
  var fx = Gen.generateSystem('arrival-sweep').ports.filter(function (p) {
    return !p.surface && Render.portRole(p) === 'orbital';
  })[0];
  var shut = [], entries = 0, swept = 0, wore = 0;
  Object.keys(lib).forEach(function (id) {
    var m = lib[id];
    if (!m.anchors || !m.anchors.berths || m.entrances || /-site-/.test(id)) return;
    Render.assignPort('orbital', id);
    swept++;
    if (Render.portModelFor(fx) === id) wore++;
    var n = Gen.modelledBerths(fx).length, seen = {};
    for (var i = 0; i < n; i++) {
      var r = Gen.berthRoute(fx, i);
      if (!r || seen[r.entry]) continue;
      seen[r.entry] = true;
      entries++;
      var ap = Gen.berthApertures(fx, r.entry);
      if (!ap || ap.reachable === false) shut.push(id + ' berth ' + r.entry);
    }
  });
  Render.assignPort('orbital', null);
  check('the sweep\'s station wears each design in turn', swept > 0 && wore === swept, wore + '/' + swept);
  check('every heavy bay a route comes in by is reachable from open space', entries > 0 && shut.length === 0,
        (entries - shut.length) + '/' + entries + (shut.length ? '  shut: ' + shut.slice(0, 6).join(', ') : ''));
})();

/* ---- the ground sites ------------------------------------------------- */
console.log('--- the ground sites ---');
var gTotal = 0, gRouted = 0;
Object.keys(lib).forEach(function (id) {
  var m = lib[id];
  if (!/-site-[sml]$/.test(id) || !m.entrances) return;
  (m.anchors.berths || []).forEach(function (x) {
    gTotal++;
    if (typeof x.door === 'number' && x.doorVia && m.entrances[x.door]) gRouted++;
  });
});
check('every ground-site berth is reached from one of the site\'s entrances', gTotal > 0 && gRouted === gTotal,
      gRouted + '/' + gTotal);

var gal = Galaxy.build('kawartha');
function optsFor(st) {
  var fac = gal.factionById ? gal.factionById[st.factionId] : null;
  return fac ? { faction: fac, allFactions: gal.factions } : undefined;
}
var found = [];
for (var s = 0; s < gal.stars.length && found.length < 6; s++) {
  var sys = Gen.generateSystem(gal.stars[s].seed, optsFor(gal.stars[s]));
  (sys.ports || []).forEach(function (p) {
    if (found.length >= 6 || !p.surface || !p.docking) return;
    if (!/-site-[sml]$/.test(Render.portModelFor(p) || '')) return;
    if ((sys.pads || []).indexOf(p) < 0) return;
    found.push({ sys: sys, port: p });
  });
}
check('the galaxy has ground sites to land at', found.length > 0, found.length + ' sampled');

function newShip(pos, vel) {
  return { cls: 'courier', dryMass: 80, hullHp: 100, gear: true, thrusterCap: 10,
           pos: V.clone(pos), vel: V.clone(vel), cargo: {},
           fwd: { x: 1, y: 0, z: 0 }, up: { x: 0, y: 0, z: 1 }, right: { x: 0, y: -1, z: 0 },
           cleared: {} };
}

var routedRail = 0, rode = 0, noseUp = 0, stayedOut = 0, instantOut = 0, rearm = 0, openedOnce = 0;
found.forEach(function (f) {
  var sys = f.sys, port = f.port, t = 0;
  var st = Sim.bodyState ? Sim.bodyState(port, sys, t) : null;
  var sh = newShip(st ? st.pos : { x: 0, y: 0, z: 0 }, st ? st.vel : { x: 0, y: 0, z: 0 });
  Sim.dockShip(sh, port, sys, t);
  if (sh.docked !== port.id) return;
  var berth = sh.dockOffset.berth;
  var path = Sim.arrivalPath(port, berth);
  if (path && path.through && path.through.length >= 2) routedRail++;

  /* The transfer: the rail backwards, out to the pad. */
  sh.launchOk = 'x';
  Sim.undockShip(sh, sys, t, 0.003, { transfer: true });
  if (!sh.arrival || !sh.arrival.reverse) return;
  var dur = sh.arrival.dur, tt = t, steps = 0;
  while (sh.arrival && steps++ < 4000) { tt += 0.25; Sim.stepArrival(sh, sys, tt); }
  if (!sh.arrival && !sh.docked) rode++;
  /* The car's last metres: the hold carries her to the pad and sets her
   * down level on it (2026-12-18; it used to hand her over nose to the
   * sky, where R pushed her sideways into the ground). */
  var hs = 0;
  while (sh.padHold && hs++ < 4000) { tt += 0.25; Sim.stepPadHold(sh, sys, tt, false); }
  var gb = Sim.groundBasis ? Sim.groundBasis(port, sys, tt) : null;
  if (gb && sh.landed && !sh.crashed && sh.landedAt && sh.landedAt.pad === port.id &&
      V.dot(sh.up, gb.up) > 0.999) noseUp++;
  if (sh.launchOk === null) openedOnce++;
  sh.landed = false; sh.landedOn = null; sh.landedAt = null;

  /* THE BUG: nothing on the throttle, sinking back onto the pad — several
   * frames INSIDE its envelope — and the pad must not take the ship back. */
  var psT = Sim.bodyState(port, sys, tt);
  sh.pos = V.clone(psT.pos); sh.vel = V.clone(psT.vel);
  for (var k = 0; k < 12; k++) { Sim.checkImpact(sh, sys, tt, true); }
  if (!sh.docked && !sh.arrival) stayedOut++;

  /* Asking for clearance again lets you back in without going anywhere. */
  sh.landed = false; sh.landedOn = null; sh.landedAt = null;
  sh.pos = V.clone(psT.pos); sh.vel = V.clone(psT.vel);
  sh.cleared[port.id] = true;
  Sim.checkImpact(sh, sys, tt, true);
  if (sh.docked === port.id || sh.arrival) rearm++;

  /* And the old instant launch (tests, a save restore) keeps you out too. */
  var sh2 = newShip(st.pos, st.vel);
  Sim.dockShip(sh2, port, sys, t);
  Sim.undockShip(sh2, sys, t, 0.003);
  for (var k2 = 0; k2 < 12; k2++) Sim.checkImpact(sh2, sys, t + k2 * 0.05, true);
  if (!sh2.docked && !sh2.arrival) instantOut++;
});
var n = found.length;
check('a ground berth\'s rail follows the site\'s own route down', routedRail === n, routedRail + '/' + n);
check('the exit-pad transfer rides the ship back out and lets go', rode === n, rode + '/' + n);
check('and sets it down level on the launch pad', noseUp === n, noseUp + '/' + n);
check('the launch clearance is spent when the car reaches the top', openedOnce === n, openedOnce + '/' + n);
check('a ship that does not throttle up is NOT re-docked by the pad', stayedOut === n, stayedOut + '/' + n);
check('asking for clearance again lets you back in', rearm === n, rearm + '/' + n);
check('the instant launch keeps you out as well', instantOut === n, instantOut + '/' + n);

/* ---- and out of a small bay the way it came in, in orbit -------------- */
console.log('--- out through the heavy bay ---');
var orbTried = 0, orbOut = 0;
for (var s3 = 0; s3 < gal.stars.length && orbTried < 6; s3++) {
  var sy3 = Gen.generateSystem(gal.stars[s3].seed, optsFor(gal.stars[s3]));
  (sy3.ports || []).forEach(function (p) {
    if (orbTried >= 6 || p.surface || !p.docking) return;
    var n3 = (Gen.modelledBerths(p) || []).length, k3 = -1;
    for (var i3 = 0; i3 < n3; i3++) if (Gen.berthRoute(p, i3)) { k3 = i3; break; }
    if (k3 < 0) return;
    orbTried++;
    var st3 = Sim.bodyState(p, sy3, 0);
    var sh3 = newShip(st3.pos, st3.vel);
    Sim.dockShip(sh3, p, sy3, 0, k3);
    Sim.undockShip(sh3, sy3, 0, 0.003);
    var t3 = 0, n4 = 0;
    while (sh3.arrival && n4++ < 4000) { t3 += 0.25; Sim.stepArrival(sh3, sy3, t3); }
    for (var k4 = 0; k4 < 8; k4++) Sim.checkImpact(sh3, sy3, t3, true);
    if (!sh3.arrival && !sh3.docked && sh3.departed && sh3.departed.port === p.id) orbOut++;
  });
}
check('a small bay behind a heavy one is left the way it was entered', orbTried > 0 && orbOut === orbTried,
      orbOut + '/' + orbTried);

/* ---- down the ring's lift, not through its wall (2026-10-17) ----------
 * Astra: "passing internal elevator shafts in ring station; the ship
 * passes thru the wall instead of waiting for doors to open and then
 * sitting on the elevator pad." */
console.log('--- the airlock, then the lift ---');
(function () {
  /* An ORBITAL-role port, the role the ring models are assigned to below:
   * since stars stage 2 the seed's first orbital port is a shipyard, which
   * wears the yard's model whatever 'orbital' is set to. */
  var fx0 = Gen.generateSystem('arrival-sweep').ports.filter(function (p) {
    return !p.surface && Render.portRole(p) === 'orbital';
  })[0];
  /* A fresh id per model: Sim caches leg timings per port and berth, and
   * in the game a port never changes which model it wears. */
  var asModel = function (id) {
    Render.assignPort('orbital', id);
    return Object.assign({}, fx0, { id: fx0.id + '@' + id });
  };
  var fx;
  ['ring-s', 'ring-m', 'ring-l'].forEach(function (id) {
    fx = asModel(id);
    var n = (Gen.modelledBerths(fx) || []).length, b = -1;
    for (var i = 0; i < n; i++) if (Gen.berthRoute(fx, i)) { b = i; break; }
    if (b < 0) { check(id + ': has a routed small bay', false); return; }
    var path = Sim.arrivalPath(fx, b), legs = Sim.legsFor(fx, b);
    var sys = Gen.generateSystem('arrival-sweep');
    var ids = legs.map(function (L) { return L.id; }).join(',');
    check(id + ': the hull stops at the heavy bay for the airlock to cycle',
          ids === 'lineup,open,enter,settle,admit,board,lift,pad,transfer', ids);
    /* Slots: 3 the L stand, 6 on the car at the top, 7 the car's foot, 9 the stand. */
    var Ls = path[3], top = path[6], foot = path[7], stand = path[9];
    check(id + ': the hull goes STRAIGHT down the well and the shaft, not across',
          Math.abs(foot.x - Ls.x) < 1e-9 && Math.abs(foot.y - Ls.y) < 1e-9 &&
          Math.abs(top.x - Ls.x) < 1e-9 && Ls.z > top.z && top.z > foot.z + 0.1,
          'well ' + (Ls.z - top.z).toFixed(3) + ', shaft ' + (top.z - foot.z).toFixed(3));

    /* THE CAR RIDES WITH THE SHIP: the hull's run down the shaft is exactly
     * the car's travel, and the car's position is the hull's own eased u. */
    var car = global.PortLib[id].cars[0];
    check(id + ': the ride is exactly the car\'s travel',
          path.car === car.node && Math.abs((foot.z - top.z) - car.d[2]) < 1e-9,
          path.car + ' ride ' + (foot.z - top.z).toFixed(4) + ' vs d ' + car.d[2]);
    var acc = 0, starts = [];
    for (var k = 0; k < legs.length; k++) { starts.push(acc); acc += legs[k].dur; }
    var together = 0, sampled = 0;
    for (var s = 1; s < 10; s++) {
      var q = Sim.arrivalPose(fx, sys, 0, b, starts[6] + legs[6].dur * s / 10);
      if (!q) continue;
      sampled++;
      if (q.legId === 'lift' && q.car && Math.abs(q.car.f - q.u) < 1e-12) together++;
    }
    check(id + ': through the ride the car is exactly where the hull is', sampled === 9 && together === 9,
          together + '/' + sampled);
    var p0 = Sim.arrivalPose(fx, sys, 0, b, 0), pE = Sim.arrivalPose(fx, sys, 0, b, acc - 1e-6);
    var onBoard = Sim.arrivalPose(fx, sys, 0, b, starts[6] - 1e-6);
    check(id + ': the car waits at the top, and is home again when the rail ends',
          p0.car.f === 0 && onBoard.car.f === 0 && pE.car.f < 1e-6,
          'start ' + p0.car.f + ', boarded ' + onBoard.car.f + ', end ' + pE.car.f.toExponential(1));
    var midT = Sim.arrivalPose(fx, sys, 0, b, starts[8] + legs[8].dur * 0.4);
    check(id + ': and is still at the bottom while the hull rolls off it',
          midT && midT.car.f === 1, midT ? 'f ' + midT.car.f : 'no pose');
    check(id + ': it takes time to ride, then sits on the pad',
          legs[6].dur >= 4 && legs[7].dur > 0, legs[6].dur.toFixed(1) + ' s + ' + legs[7].dur + ' s');

    /* The hatch must be open by the time the hull leaves the stand. */
    var atDrop = Sim.arrivalPose(fx, sys, 0, b, starts[5] + 0.01);
    check(id + ': the floor hatch is open before the hull sinks through it',
          atDrop && atDrop.gates.inner < 0.01 && atDrop.legId === 'board',
          atDrop ? atDrop.legId + ' inner ' + atDrop.gates.inner.toFixed(3) : 'no pose');
    /* And the run across the spoke deck is level: off the car, onto the stand. */
    var pts = [foot].concat(path.through, [stand]), dzMax = 0;
    for (var qq = 1; qq < pts.length; qq++) dzMax = Math.max(dzMax, Math.abs(pts[qq].z - pts[0].z));
    check(id + ': the transfer rolls along the deck, no hop off the platform', dzMax < 0.005,
          'dz ' + dzMax.toFixed(4));

    /* ---- and the renderer draws the car there, and you hit it there ---- */
    var dd = Render.portDoors(id);
    var cars = dd.leaves.filter(function (l) { return l.car; });
    var hatches = dd.leaves.filter(function (l) { return l.hatch; });
    check(id + ': the car and its hatch come out of the hull as moving parts',
          cars.length === 1 && hatches.length === 2 && cars[0].mesh.f.length > 0,
          cars.length + ' car (' + (cars[0] ? cars[0].mesh.f.length : 0) + ' faces), ' + hatches.length + ' hatch panels');
    var Lmid = Gen.berthApertures(fx, Gen.berthRoute(fx, b).entry).mid;
    var down = [car.mid[0], car.mid[1], car.mid[2] + 0.05], up2 = [car.mid[0], car.mid[1], car.mid[2] - 0.05];
    var atRest = Render.leafHit(id, down, up2, { open: 0, inner: 1, berthMid: Lmid,
                                                  car: { node: car.node, f: 0 } });
    var gone = Render.leafHit(id, down, up2, { open: 0, inner: 1, berthMid: Lmid,
                                                car: { node: car.node, f: 1 } });
    var shut = Render.leafHit(id, down, up2, { open: 0, inner: 0, berthMid: Lmid,
                                                car: { node: car.node, f: 1 } });
    /* RIDDEN AWAY, THE SHAFT IS COVERED (2026-11-03). Astra: "when the
     * elevator is not there, there should be a blast door covering the
     * shaft". The hatch over the shaft is shut exactly while the car is
     * away (Render carShafts / partState), so where the car was is still
     * solid - the hatch, not the car - whatever the inner gate says. */
    var hatchOnly = Render.leafHit(id, down, up2, { open: 0, inner: 1, berthMid: Lmid,
                                                     car: { node: car.node, f: 1 } });
    check(id + ': the car is solid where it is, and its shaft is covered once it has gone',
          !!atRest && !!gone && !!hatchOnly, 'at rest ' + (atRest ? 'hit' : 'miss') + ', ridden away ' + (gone ? 'hit' : 'miss'));
    check(id + ': and a shut hatch still closes the well', !!shut, shut ? 'hit' : 'miss');
  });
  /* A routed model with no lift under its heavy bay: no ride, no idling. */
  fx = asModel('cradle-m');
  var nC = (Gen.modelledBerths(fx) || []).length, bC = -1;
  for (var iC = 0; iC < nC; iC++) if (Gen.berthRoute(fx, iC)) { bC = iC; break; }
  if (bC >= 0) {
    var lc = Sim.legsFor(fx, bC);
    check('cradle-m: no car under the heavy bay, so board, lift and pad take no time',
          lc[5].dur === 0 && lc[6].dur === 0 && lc[7].dur === 0,
          lc[5].dur + ' / ' + lc[6].dur + ' / ' + lc[7].dur);
  }
  Render.assignPort('orbital', null);
})();

/* ---- 2026-11-02: the transfer, and what it leaves you in ---------------
 * Astra: "when I was requesting being moved to the launch pad the ship just
 * clipped through walls instead of following the internal geometry of the
 * station"; "no elevators in internal elevator shafts"; "if anything
 * interrupts the 'move me to the launch pad' it softlocks the game"; "half
 * the ship was buried in the surface and I couldn't gain any altitude". */
(function () {
  console.log('--- the shed: down its own duct, inside its own hall ---');
  var sheds = [];
  for (var s5 = 0; s5 < gal.stars.length && sheds.length < 4; s5++) {
    var sy5 = Gen.generateSystem(gal.stars[s5].seed, optsFor(gal.stars[s5]));
    (sy5.ports || []).forEach(function (p) {
      if (sheds.length < 4 && p.surface && Render.portModelFor(p) === 'underground') sheds.push({ sys: sy5, port: p });
    });
  }
  check('the galaxy has procedural sheds to sample', sheds.length > 0, sheds.length + '');
  var outDuct = 0, outHall = 0, samples = 0, worst = 0;
  sheds.forEach(function (f) {
    var port = f.port, sys = f.sys, g = Gen.bayGeometry(port), r = port.radius;
    var duct = (g.mouthR + g.throatR) / 2;
    var basis = Sim.portBasis(port, sys, 0);
    for (var b = 0; b < g.berths; b++) {
      var tot = Sim.arrivalTotal(port, b);
      for (var el = 0; el <= tot; el += tot / 300) {
        /* Every pose under the ground, not just the enclosed legs: the
         * drop itself is the `pad` leg (slot 1 to the shaft foot), which is
         * where the old incline left the duct. */
        var pose = Sim.arrivalPose(port, sys, 0, b, el);
        if (!pose) continue;
        var d = V.sub(pose.pos, basis.entrance.pos);
        var x = V.dot(d, basis.east) / r, y = V.dot(d, basis.north) / r, z = V.dot(d, basis.up) / r;
        if (z >= 0) continue;
        samples++;
        /* Above the hall's ceiling the only open rock is the duct. */
        if (z > g.ceilZ && (Math.abs(x) > duct || Math.abs(y) > duct)) {
          outDuct++; worst = Math.max(worst, Math.max(Math.abs(x), Math.abs(y)) - duct);
        }
        if (z <= g.ceilZ && (Math.abs(x) > g.chamberX || Math.abs(y) > g.chamberY)) {
          outHall++; worst = Math.max(worst, Math.max(Math.abs(x) - g.chamberX, Math.abs(y) - g.chamberY));
        }
      }
    }
  });
  /* It was a 45-degree incline nobody had modelled: the shaft foot four pad
   * radii outside a hall 0.42 wide, and the hull in rock the whole way. */
  check('in the shaft, the hull is inside the duct', samples > 0 && outDuct === 0, outDuct + ' of ' + samples + ' outside');
  check('in the hall, the hull is inside its walls', outHall === 0, outHall + ' outside, worst ' + worst.toFixed(3) + ' radii');

  console.log('--- a ridden lift is under the hull riding it ---');
  /* Every orbital model whose heavy-bay route rides a lift on its way
   * across: while the hull is boarding, riding and getting off, the car
   * the renderer draws (Render.moverPose, keel at the rail's standoff) has
   * its top at the keel, not above it. It was up to 0.42 radii above. */
  var seen = {}, rides = 0, hoisted = 0, above = 0, worstR = 0, worstAt = '';
  var frame = { pos: { x: 0, y: 0, z: 0 }, right: { x: 1, y: 0, z: 0 }, up: { x: 0, y: 1, z: 0 }, fwd: { x: 0, y: 0, z: 1 } };
  /* Two rounds. The stations in the game first; then with the retired
   * cylinders let back in, because since 2027-01-01 they are the only models
   * with a platform under a high bay door (test/bayhoist.test.js). */
  var live6 = 0, back6 = {};
  for (var s7 = 0; s7 < gal.stars.length * 2; s7++) {
    var s6 = s7 % gal.stars.length;
    if (s7 === gal.stars.length) {
      live6 = rides;
      Object.keys(Render.PORT_HELD_BACK).forEach(function (k) {
        if (/^cylinder/.test(k)) { back6[k] = Render.PORT_HELD_BACK[k]; delete Render.PORT_HELD_BACK[k]; }
      });
    }
    var sy6 = Gen.generateSystem(gal.stars[s6].seed, optsFor(gal.stars[s6]));
    (sy6.ports || []).forEach(function (p) {
      var id = Render.portModelFor(p);
      if (p.surface || seen[id]) return;
      seen[id] = true;
      var lib = global.PortLib && global.PortLib[id];
      if (!lib || !lib.movers) return;
      var g6 = Gen.bayGeometry(p), basis = Sim.portBasis(p, sy6, 0), r = p.radius;
      for (var b = 0; b < g6.berths; b++) {
        var path = Sim.arrivalPath(p, b);
        if (!path || !(path.rideAt >= 1) || !path.rideMover) continue;
        var tot = Sim.arrivalTotal(p, b), legs6 = Sim.legsFor(p, b), ph6 = Sim.routePhases(path, r);
        var from6 = tot - legs6[legs6.length - 1].dur;
        for (var el = 0; el <= tot; el += tot / 300) {
          var pose = Sim.arrivalPose(p, sy6, 0, b, el);
          if (!pose || !(pose.ride === 'board' || pose.ride === 'ride' || pose.ride === 'alight')) continue;
          var d = V.sub(pose.pos, basis.entrance.pos);
          var loc = { x: V.dot(d, basis.east) / r, y: V.dot(d, basis.north) / r, z: V.dot(d, basis.up) / r };
          Render.setMoverRiders([{ pos: loc, keelKm: g6.standoff }]);
          /* The car's DECK (Render.libPort movers, 2026-11-03), not its box:
           * an inclined car's box top is far over the deck it carries on. */
          /* THE LIFT THAT HAS HER (2027-01-01). This held every ride against
           * the way's named one, and a way may take more: at the cylinders
           * the arm's car and then the platform under her bay's door. */
          var on6 = ph6 && Sim.ridePoint(ph6, el - from6);
          var mvR = (Render.libPort(id).movers || []).filter(function (m) { return on6 && m.node === on6.node; })[0];
          if (!mvR) continue;              // a slab, drawn as a car and not a mover
          if (mvR.bay !== undefined) hoisted++;
          var sp = Render.moverPose(mvR, frame, 1);
          var top = (typeof mvR.deck === 'number' ? mvR.deck : mvR.max[2]) + mvR.axis[2] * sp;
          var gap = (loc.z - g6.standoff) - top;
          rides++;
          if (gap < -0.002) { above++; if (-gap > worstR) { worstR = -gap; worstAt = id + ' b' + b; } }
        }
      }
    });
  }
  Render.setMoverRiders([]);
  Object.keys(back6).forEach(function (k) { Render.PORT_HELD_BACK[k] = back6[k]; });
  check('there are ridden lifts to check', live6 > 0, live6 + ' samples in the game, ' + (rides - live6) + ' at retired models');
  check('the platforms under the high bay doors among them', hoisted > 100, hoisted + ' samples');
  check('and no car is ever above the keel of the hull it carries', above === 0,
        above + ' above, worst ' + worstR.toFixed(3) + ' radii at ' + worstAt);

  console.log('--- set down on the launch pad, and R lifts her straight up ---');
  /* 2026-12-18 (Astra's pick, 2026-12-16: "Set down on the pad, R lifts").
   * The hold used to lift her 45 m over the pad nose to the sky and let go
   * on any key or after two minutes; R then pushed her sideways into the
   * ground at 125 m/s. Now it carries her to the pad and lands her there. */
  var held = 0, onPad = 0, level = 0, keyed = 0, lifted = 0, straight = 0, kept = 0, back = 0, n7 = 0;
  var worstStand = 0;
  found.concat(sheds).forEach(function (f) {
    var sys = f.sys, port = f.port, t = 0;
    var st = Sim.bodyState(port, sys, t);
    var sh = newShip(st.pos, st.vel);
    Sim.dockShip(sh, port, sys, t);
    if (sh.docked !== port.id) return;
    sh.launchOk = 'x';
    Sim.undockShip(sh, sys, t, 0.003, { transfer: true });
    var tt = t, steps = 0;
    while (sh.arrival && steps++ < 4000) { tt += 0.25; Sim.stepArrival(sh, sys, tt); }
    n7++;
    if (sh.padHold) held++;
    /* A pilot leaning on every key: the hold does not let go into the air. */
    var dropped = false, k = 0;
    while (sh.padHold && k++ < 2000) {
      tt += 0.25;
      Sim.stepPadHold(sh, sys, tt, true);
      if (sh.padHold && !sh.landed && sh.crashed) dropped = true;
    }
    if (!dropped && !sh.padHold) keyed++;
    var gb = Sim.groundBasis(port, sys, tt);
    if (sh.landed && !sh.crashed && sh.landedAt && sh.landedAt.pad === port.id) onPad++;
    if (V.dot(sh.up, gb.up) > 0.999 && Math.abs(V.dot(sh.fwd, gb.up)) < 1e-3) level++;
    var hgt = V.dot(V.sub(sh.pos, gb.entrance.pos), gb.up);
    /* Her gear on the PAD, which is not the datum (2026-12-21). This asked
     * for her gear's height over the port's ground level, and so pinned
     * the thing that was wrong: at these sites that is under a pad's deck
     * or in the air over a mountain's apron. The pad is where the car had
     * her (Sim.padSpotOf); padspot.test.js asks where that is, site by
     * site, and this asks that she is held exactly there. */
    var spot7 = sh.landedAt && sh.landedAt.padAt;
    worstStand = Math.max(worstStand, spot7 ? Math.abs(hgt - spot7.u) : 1);
    /* R, with a drive that beats the world: off, straight up, and the pad
     * does not take her back as she clears it. */
    sh.maxAccel = 1; sh.throttle = 1;
    var p0 = V.clone(sh.pos), lo = Sim.liftOff(sh, sys, tt);
    if (lo.ok && !sh.landed) lifted++;
    var up0 = Sim.groundBasis(port, sys, tt).up, dir = V.norm(V.sub(sh.pos, p0));
    if (V.dot(dir, up0) > 0.99 && V.dot(V.norm(V.sub(sh.vel, gb.entrance.vel)), up0) > 0.99) straight++;
    if (sh.departed && sh.departed.port === port.id) kept++;
    /* A hop that settles back: down into the mouth of her own shaft, not
     * riding the car. She is set down on the pad, not lost down the shaft. */
    var gb2 = Sim.groundBasis(port, sys, tt);
    sh.pos = V.addScaled(gb2.entrance.pos, gb2.up, -0.002);
    sh.vel = V.addScaled(gb2.entrance.vel, gb2.up, -0.002);
    Sim.checkImpact(sh, sys, tt, true);
    if (sh.landed && !sh.crashed && sh.landedAt && sh.landedAt.pad === port.id && !sh.docked) back++;
  });
  check('the transfer ends in the car\'s hold', n7 > 0 && held === n7, held + '/' + n7);
  check('which sets her down whatever keys are held, and never lets go into the air', keyed === n7, keyed + '/' + n7);
  check('landed on the launch pad, on this port', onPad === n7, onPad + '/' + n7);
  check('level on her gear: up is the ground\'s, the nose flat', level === n7, level + '/' + n7);
  check('standing at the height of the pad the car had her on', worstStand < 1e-4, (worstStand * 1000).toFixed(2) + ' m worst');
  check('R (liftOff) takes her off the pad', lifted === n7, lifted + '/' + n7);
  check('straight up', straight === n7, straight + '/' + n7);
  check('and the pad she left does not take her straight back', kept === n7, kept + '/' + n7);
  check('a hop that settles into her own shaft lands on the pad, not down it', back === n7, back + '/' + n7);

  /* Docking ends a hold the way it ends an arrival. */
  var f0 = found[0];
  if (f0) {
    var sh0 = newShip(Sim.bodyState(f0.port, f0.sys, 0).pos, Sim.bodyState(f0.port, f0.sys, 0).vel);
    sh0.padHold = { port: f0.port.id, at: 0, e: 0, n: 0, h0: 0 };
    Sim.dockShip(sh0, f0.port, f0.sys, 0);
    check('docking clears a hold', !sh0.padHold);
  }
})();

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
