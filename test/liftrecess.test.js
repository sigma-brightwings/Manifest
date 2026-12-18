/* liftrecess.test.js — the feet of the inclined lifts, and the bays that
 * open straight up or down (2026-12-18).
 *
 *     node test/liftrecess.test.js
 *
 * Astra, 2026-12-16: "fix that glitch inside stations where the elevator
 * shaft protrudes from the wall where instead the elevator car should ride
 * down into a recess onto which the ship can simply forward thrust onto the
 * elevator. The ship should also yaw and or roll such that its landing legs
 * will be in contact with the surface of the launch gate when arriving
 * there."
 *
 *   1. Every inclined lift in every orbital model ends at a floor: carried
 *      down its incline into a recess cut in the room's floor (Render
 *      liftFeet, `recess`), or, where the incline runs out of the room
 *      before it meets one (the cylinders' arm bores, the Syndicate
 *      skimmer's hoist), stopped where a landing built out at its deck's
 *      height takes the hull (`landing`).
 *   2. Its deck there is flush with that floor or landing, the hole under
 *      the pad is cut and closed underneath, and the drawn car's run reaches
 *      it.
 *   3. The rail rides the hull down to it and drives her straight off,
 *      level, on her gear over the car's deck, onto floor (Sim.seatRide).
 *   4. A bay that opens straight up or down parks her belly-down, level on
 *      a heading, and every arrival through one stays level (Sim.berthFacing,
 *      Gen.berthOffset `vertical`). Surface ports are untouched.
 *
 * Blind to layout, as every test here is: it proves the deck meets the
 * floor and the hole is open, never that the pit reads well in the game.
 * The transfer router is set aside (Render.clearRoute) as stationlift.test
 * does: the stubs on and off a lift are never routed, and a full routing
 * pass across the library is minutes this file does not need.
 */
'use strict';
['vec3', 'rng', 'slipspace', 'kepler', 'mining', 'economy', 'generate', 'galaxy', 'sim', 'combat', 'hulls']
  .forEach(function (m) { require('../src/' + m + '.js'); });
try { require('../src/ports.js'); } catch (e) {}
require('../src/render.js');
const R = globalThis.Render, Gen = globalThis.Gen, Sim = globalThis.Sim, V = globalThis.V || require('../src/vec3.js');

let pass = 0, fail = 0;
function check(c, msg, extra) {
  if (c) { pass++; console.log('  ok   ' + msg + (extra ? '   ' + extra : '')); }
  else { fail++; console.log('  FAIL ' + msg + (extra ? '   ' + extra : '')); }
}

const HELD = R.PORT_HELD_BACK || {};
const ORBITAL = Object.keys(globalThis.PortLib || {}).filter(function (id) {
  const e = globalThis.PortLib[id];
  return e && e.kind === 'orbital' && e.anchors && e.anchors.berths && e.anchors.berths.length &&
         !HELD[id] && !e.entrances && !/-site-[sml]$/.test(id);
});
/* The models with an inclined lift (the index carries the movers, so this
 * loads nothing), and of those one per family for the rides, as
 * stationlift.test: the liveries share the plain shell, except the
 * Syndicate skimmer, whose hoist is its own. */
function inclined(id) {
  return (globalThis.PortLib[id].movers || []).some(function (m) {
    return m.axis && Math.abs(m.axis[2]) > 0.15 && Math.abs(m.axis[2]) < 0.97;
  });
}
const LIFTED = ORBITAL.filter(inclined);
const PLAIN = LIFTED.filter(function (id) { return !/-(navy|syn)-/.test(id) || /^skimmer-syn-/.test(id); });
/* The models with a bay whose normal is within 60 degrees of straight up or
 * down: the only ones that can have a vertical bay (45), read off the index. */
function steep(id) {
  return (globalThis.PortLib[id].anchors.berths || []).some(function (b) { return b.normal && Math.abs(b.normal[2]) >= 0.5; });
}
const STEEP = ORBITAL.filter(steep);
const ONLY = { open: 1, inner: 1, onlyMine: true, berthMid: [9, 9, 9] };
/* Flush: 1e-4 radii is 0.13 m at Threshold Dock's 1.32 km. */
const FLUSH = 1e-4;

/* The surface under a point, by a cast through the model as the game
 * collides with it: its height, or null. */
function floorUnder(id, x, y, z, depth) {
  const h = R.portSegmentHit(id, [x, y, z], [x, y, z - depth], ONLY);
  return h && typeof h.t === 'number' ? z - h.t * depth : null;
}

/* ---- 2. FLUSH WITH THE FLOOR, THE HOLE OPEN, THE RUN REACHING IT --------- */
function measureFoot(id, mv, f) {
  const ax = mv.axis, tag = id + ' ' + mv.node;
  const deck = mv.deck + ax[2] * f.s;
  if (Math.abs(deck - f.z) > 1e-9) flush.notFlush.push(tag + ' deck off its own foot');
  if (!(mv.range[0] <= f.s + 1e-12 && f.s <= mv.range[1] + 1e-12)) flush.short.push(tag);
  /* The drawn car goes there when it is sent there. */
  R.setMoverStates([{ node: mv.node, s: f.s }]);
  if (Math.abs(R.moverPose(mv, null, 1) - f.s) > 1e-12) flush.notThere.push(tag);
  R.setMoverStates([]);
  const hd = f.heading, ac = [-hd[1], hd[0]];
  function at(along, across) { return [f.c[0] + hd[0] * along + ac[0] * across, f.c[1] + hd[1] * along + ac[1] * across]; }
  /* Where the hull drives off: just past the pad's end (over the kerb, for
   * a recess, and either side of it), and for a landing that bridges to a
   * floor, on that floor. */
  const probes = [];
  if (f.kind === 'recess') {
    flush.pits++;
    const by = f.pad + 0.0016 + 0.0022 + 0.0007;
    probes.push(at(by, 0), at(by, f.half * 0.6), at(by, -f.half * 0.6));
    probes.push(at(0, f.half + 0.0016 + 0.0022 + 0.0007), at(0, -(f.half + 0.0016 + 0.0022 + 0.0007)));
  } else {
    flush.lands++;
    probes.push(at(f.pad + 0.004, 0), at(f.pad + 0.004, f.half * 0.6), at(f.pad + 0.004, -f.half * 0.6));
    if (!f.air) probes.push(at(f.edge + 0.004, 0));
  }
  probes.forEach(function (q) {
    const z = floorUnder(id, q[0], q[1], deck + 0.003, 0.006);
    const off = z === null ? Infinity : Math.abs(z - deck);
    if (off > flush.worst) flush.worst = off;
    if (off > FLUSH) flush.notFlush.push(tag + ' ' + (z === null ? 'no floor' : (off * 1320).toFixed(2) + ' m'));
  });
  if (f.kind === 'recess') {
    /* Under the pad's middle the floor is cut away (the car itself is drawn
     * on its own, so the cast meets the pit), and the pit is closed
     * underneath: the bed, the bore's floor carried on. */
    const z2 = floorUnder(id, f.c[0], f.c[1], deck + 0.002, f.info.depth + 0.012);
    if (z2 === null) flush.open.push(tag);
    else if (z2 > deck - 0.002) flush.noHole.push(tag + ' floor at ' + (deck - z2).toFixed(4));
  }
}

/* ---- 1. EVERY INCLINED LIFT HAS A FOOT ----------------------------------- */
console.log('--- every inclined lift ends at a floor ---');
const feet = [];
const none = [];
/* Each model is let go once it has been measured: its derived geometry
 * (Render.portGeometryArrived forgets it) and its triangles, the index
 * entry put back as it was before PortGeo fetched them. Held all at once,
 * the library was 4.7 GB in this file alone. */
const INDEX = {};
LIFTED.concat(STEEP).forEach(function (id) { if (globalThis.PortLib[id].lazy) INDEX[id] = Object.assign({}, globalThis.PortLib[id]); });
function forget(id) {
  if (R.portGeometryArrived) R.portGeometryArrived(id);
  if (!INDEX[id]) return;
  globalThis.PortLib[id] = Object.assign({}, INDEX[id]);
  try { delete require.cache[require.resolve('../src/ports/' + id + '.js')]; } catch (e) {}
}
const flush = { notFlush: [], noHole: [], open: [], short: [], notThere: [], worst: 0, pits: 0, lands: 0 };
LIFTED.forEach(function (id) {
  const lp = R.libPort(id);
  (lp && lp.movers || []).forEach(function (mv) {
    if (!mv.level) return;
    if (!mv.foot || !mv.foot.kind) { none.push(id + ' ' + mv.node); return; }
    const e = { id: id, mv: { node: mv.node }, f: mv.foot };
    feet.push(e);
    measureFoot(id, mv, mv.foot);
  });
  forget(id);
});
const kinds = {};
feet.forEach(function (e) { kinds[e.f.kind] = (kinds[e.f.kind] || 0) + 1; });
check(feet.length >= 40 && !none.length, 'every inclined lift in every orbital model has a recess or a landing',
      feet.length + ' lifts in ' + LIFTED.length + ' models: ' + JSON.stringify(kinds) + (none.length ? '; none: ' + none.join(', ') : ''));
(function () {
  const bad = [];
  feet.forEach(function (e) {
    const want = /^armBore/.test(e.mv.node) || /^skimmer-syn-/.test(e.id) ? 'landing'
               : /^(spine|skimmer|cradle)/.test(e.id) && e.mv.node !== 'spineHoistDCar' ? 'recess' : null;
    if (want && e.f.kind !== want) bad.push(e.id + ' ' + e.mv.node + ' ' + e.f.kind);
  });
  check(!bad.length, 'the spines\' upper hoists, the skimmers and the cradles dig a recess; the cylinders\' arms and the Syndicate hoist get landings',
        bad.join('; '));
})();

/* ---- 2. FLUSH WITH THE FLOOR, THE HOLE OPEN, THE RUN REACHING IT --------- */
console.log('--- the deck is the floor at the foot ---');
check(!flush.notFlush.length, 'the deck at the foot is flush with the floor or landing round it, to 0.13 m at 1.32 km',
      flush.pits + ' recesses, ' + flush.lands + ' landings, worst ' + (isFinite(flush.worst) ? (flush.worst * 1320).toFixed(3) + ' m' : 'none') +
      (flush.notFlush.length ? '; ' + flush.notFlush.slice(0, 6).join('; ') : ''));
check(!flush.noHole.length, 'the floor is cut away under the pad in its recess', flush.noHole.slice(0, 6).join('; '));
check(!flush.open.length, 'and the recess is closed underneath (the housing)', flush.open.slice(0, 6).join('; '));
check(!flush.short.length && !flush.notThere.length, 'the drawn car\'s run reaches its foot, and it is drawn there when sent',
      flush.short.concat(flush.notThere).slice(0, 6).join('; '));

/* ---- 3. RIDDEN DOWN TO IT, AND OFF LEVEL -------------------------------- */
console.log('--- ridden to the floor and driven off level ---');
const sys = Gen.generateSystem('cut-sweep');
const st = sys.ports.filter(function (p) { return !p.surface && p.docking; })[0];
const role = R.portRole(st);
const R0 = st.radius;
const savedRoute = R.clearRoute;
R.clearRoute = null;
try {
  (function () {
    st.radius = 1.32;
    let rides = 0, poses = 0;
    const seatBad = [], stubBad = [], poseBad = [], families = {};
    PLAIN.forEach(function (id) {
      R.assignPort(role, id);
      const lp = R.libPort(id), g = Gen.bayGeometry(st), basis = Sim.portBasis(st, sys, 0);
      const nb = Math.max(1, g.berths);
      for (let b = 0; b < nb; b++) {
        if (!Gen.berthRoute(st, b)) continue;
        const path = Sim.arrivalPath(st, b);
        if (!path || !path.rideMover || !path.rideFoot) continue;
        const mv = lp.movers.filter(function (m) { return m.node === path.rideMover; })[0];
        if (!mv || !mv.foot) continue;
        rides++;
        families[id.split('-')[0] + ' ' + mv.foot.kind] = 1;
        const f = mv.foot, end = path.rideFoot.end;
        const pl = [path[6]].concat(path.through, [path[9]]);
        const k = path.rideAt, seatI = end === 0 ? k : k + 1, stubI = end === 0 ? k - 1 : k + 2;
        const seat = pl[seatI], stub = pl[stubI];
        const tag = id + ' b' + b + ' ' + mv.node;
        if (Math.abs(seat.z - (f.z + g.standoff)) > 1e-9 || Math.hypot(seat.x - f.c[0], seat.y - f.c[1]) > 1e-9) {
          seatBad.push(tag + ' seat off the foot by ' + Math.hypot(seat.x - f.c[0], seat.y - f.c[1], seat.z - f.z - g.standoff).toFixed(4));
        }
        if (Math.abs(path.rideS[end] - f.s) > 1e-12) seatBad.push(tag + ' car not sent to the foot');
        /* Off level, past the pad's end, over floor (or the landing) at the
         * deck's height. */
        const lv = path.rideLevel && path.rideLevel[end];
        const runOut = stub ? Math.hypot(stub.x - seat.x, stub.y - seat.y) : 0;
        /* Under her just past the pad's end (and a recess's kerb), on the
         * way off: the floor, or the landing (one out into the room is
         * driven off its far end). */
        const w = stub && runOut > 0 ? (f.pad + (f.kind === 'recess' ? 0.0016 + 0.0022 + 0.0007 : 0.003)) / runOut : 0;
        const under = stub ? floorUnder(id, seat.x + (stub.x - seat.x) * w, seat.y + (stub.y - seat.y) * w, stub.z, g.standoff + 0.003) : null;
        if (!lv || !stub || Math.abs(stub.z - seat.z) > 1e-12) stubBad.push(tag + ' not level');
        else if (runOut < f.pad - 1e-9) stubBad.push(tag + ' still on the pad (' + runOut.toFixed(4) + ' < ' + f.pad.toFixed(4) + ')');
        else if (under === null || Math.abs(under - f.z) > FLUSH) stubBad.push(tag + ' no floor under the drive off' + (under === null ? '' : ' (' + (under - f.z).toFixed(4) + ')'));
        else if (!f.air && runOut < f.edge) stubBad.push(tag + ' stops short of the floor');
        /* On the car at the foot: level, on her gear over its deck. */
        const tot = Sim.arrivalTotal(st, b);
        for (let el = 0; el <= tot; el += 0.25) {
          const p = Sim.arrivalPose(st, sys, 0, b, el);
          if (!p || !p.mover || Math.abs(p.mover.s - f.s) > 1e-12) continue;
          if (!(p.ride === 'board' || p.ride === 'alight')) continue;
          poses++;
          const d = V.sub(p.pos, basis.entrance.pos);
          const zM = V.dot(d, basis.up) / st.radius;
          const deck = mv.deck + mv.axis[2] * p.mover.s;
          const lvl = V.dot(p.up, basis.up);
          if (lvl < 0.9999 || Math.abs(zM - g.standoff - deck) > 1e-6) {
            poseBad.push(tag + ' at ' + el.toFixed(2) + 's: up.up ' + lvl.toFixed(5) + ', keel ' + ((zM - g.standoff - deck) * 1320).toFixed(2) + ' m off the deck');
            break;
          }
        }
      }
      forget(id);
    });
    check(rides >= 20, 'there are routes ridden down to a foot', rides + ' rides: ' + Object.keys(families).join(', '));
    check(!seatBad.length, 'the lower stop of every such ride is on the car at its foot, and the car is sent there', seatBad.slice(0, 6).join('; '));
    check(!stubBad.length, 'she drives off it level, clear of the pad, onto floor at the deck\'s height', stubBad.slice(0, 6).join('; '));
    check(poses > 0 && !poseBad.length, 'on the car at the foot she is level, on her gear over its deck', poses + ' poses' + (poseBad.length ? '; ' + poseBad.slice(0, 4).join('; ') : ''));
  })();

  /* ---- 4. BELLY-DOWN IN A BAY THAT OPENS UP OR DOWN ----------------------- */
  console.log('--- belly-down in the vertical bays ---');
  (function () {
    st.radius = 1.32;
    const flagged = [], wrongFlag = [], notLevel = [], railBad = [];
    let railPoses = 0, through = 0;
    STEEP.forEach(function (id) {
      R.assignPort(role, id);
      const g = Gen.bayGeometry(st), nb = Math.max(1, g.berths), basis = Sim.portBasis(st, sys, 0);
      const vert = {};
      for (let b = 0; b < nb; b++) {
        const off = Gen.berthOffset(st, b), n = off.normal;
        const should = !!(n && Math.abs(n[2]) >= Math.SQRT1_2 && !off.level);
        if (!!off.vertical !== should) wrongFlag.push(id + ' b' + b);
        if (!off.vertical) continue;
        vert[b] = true;
        flagged.push(id + ' b' + b);
        const fw = Sim.berthFacing(basis, off);
        if (Math.abs(V.dot(fw, basis.up)) > 1e-9) notLevel.push(id + ' b' + b);
      }
      /* Every arrival into one, or in through one, level the whole way. */
      for (let b2 = 0; b2 < nb; b2++) {
        const rt = Gen.berthRoute(st, b2);
        if (!vert[b2] && !(rt && vert[rt.entry])) continue;
        if (!vert[b2]) through++;
        const tot = Sim.arrivalTotal(st, b2);
        for (let el = 0; el <= tot; el += 0.5) {
          const p = Sim.arrivalPose(st, sys, 0, b2, el);
          if (!p) continue;
          railPoses++;
          const u = V.dot(p.up, basis.up);
          if (u < 0.999) { railBad.push(id + ' b' + b2 + ' at ' + el.toFixed(1) + 's, up.up ' + u.toFixed(3)); break; }
        }
      }
      forget(id);
    });
    check(flagged.length >= 10 && !wrongFlag.length,
          'exactly the orbital bays within 45 degrees of straight up or down, off a level pad, are flagged vertical',
          flagged.length + ' bays in ' + STEEP.length + ' of ' + ORBITAL.length + ' models that have a steep bay at all (' +
          flagged.slice(0, 3).join(', ') + ' ...)' + (wrongFlag.length ? '; wrong: ' + wrongFlag.slice(0, 6).join(', ') : ''));
    check(!notLevel.length, 'a hull parked in one faces level', notLevel.slice(0, 6).join(', '));
    check(through > 0 && railPoses > 0 && !railBad.length,
          'every arrival into one, or in through one, keeps her belly-down the whole way',
          railPoses + ' poses, ' + through + ' through a vertical heavy bay' + (railBad.length ? '; ' + railBad.slice(0, 4).join('; ') : ''));
  })();

  /* Surface ports are untouched. */
  (function () {
    let n = 0, flagged = 0;
    for (let s = 0; s < 30 && n < 40; s++) {
      const sy = Gen.generateSystem('liftrecess-ground-' + s);
      (sy.ports || []).forEach(function (p) {
        if (!p.surface || !p.docking) return;
        const nb = Math.max(1, Gen.bayGeometry(p).berths);
        for (let b = 0; b < nb; b++) { n++; if (Gen.berthOffset(p, b).vertical) flagged++; }
      });
    }
    check(n > 0 && flagged === 0, 'no surface berth is flagged vertical', n + ' surface berths');
  })();
} finally {
  R.clearRoute = savedRoute;
  R.assignPort(role, null);
  st.radius = R0;
}

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
