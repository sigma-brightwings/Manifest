/* liftrecess.test.js — the foot of a station's inclined lift sunk into its
 * floor, and a hull's gear on the deck in a bay that opens up or down.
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
 *   1. The art's inclined bores end in mid-air: they come out of the foot
 *      room's wall and the car's lowest stop is 40-120 m over the floor
 *      (spine-m's hoist D 83 m, the skimmer 42, the cradle 118). Render
 *      liftRecesses runs the car on down its line to the floor and cuts a
 *      pit for its wedge there. Held here: every inclined lift either gets
 *      its recess or says in words why not; spine, skimmer and cradle all
 *      get theirs; the car's deck at its new foot is flush with the floor;
 *      the floor plate is gone over the pit and the pit has a bottom.
 *   2. Sim seatRide seats the hull on that deck and drives her off level.
 *      Held here: at the foot she stands a standoff over the floor, the
 *      level stub is level and leaves room for her at its end, and the
 *      art's corner for the old stop (behind her and above her now) is not
 *      kept for her to double back to.
 *   3. "Nose out the whole way" stood her on her tail on the ring's launch
 *      bay floor and on her nose in the Syndicate yard's floor throats.
 *      Held here: in every bay whose normal is within 45 degrees of the
 *      frame's axis she arrives and parks level, belly to the deck, with
 *      room for her bow, stern and wings; every other bay faces exactly as
 *      it did. And the STAND under her lies the way she does (2026-12-23):
 *      Render.berthDressing went on laying it along the normal, so the
 *      ring's was a sheet with no thickness, 110 m tall, on edge across the
 *      lift car, and Astra photographed it.
 *   4. Same model, same recess: built again from the same library it comes
 *      out the same, to the triangle.
 *   5. A car nobody has sent for rests in its recess, deck flush with the
 *      floor and both shaft doors shut, and a ride calls it from there.
 *      Unless it also has a head (Render liftHeads): then it rests there,
 *      flush with the hall floor over the shaft. THE RULE CHANGED for the
 *      cradles on 2026-12-23, when their hoist was first able to reach its
 *      hall floor; until then they had only a foot to rest at.
 *
 * The rails are read without the transfer router (Render.clearRoute is set
 * aside, as stationlift.test does): a ride and a level stub are never
 * routed (Sim.transferJob keeps them as built), and the router's grid
 * searches are minutes across the library for corners not looked at here.
 */
'use strict';
['vec3', 'rng', 'slipspace', 'kepler', 'mining', 'economy', 'generate', 'galaxy', 'sim', 'combat', 'hulls']
  .forEach(function (m) { require('../src/' + m + '.js'); });
try { require('../src/ports.js'); } catch (e) {}
require('../src/render.js');
const R = globalThis.Render, Gen = globalThis.Gen, Sim = globalThis.Sim, V = globalThis.V;

let pass = 0, fail = 0;
function check(msg, c, extra) {
  if (c) { pass++; console.log('  ok   ' + msg + (extra ? '   ' + extra : '')); }
  else { fail++; console.log('  FAIL ' + msg + (extra ? '   ' + extra : '')); }
}

/* The first surface a ray meets in a mesh, in its own units, or Infinity. */
function rayHit(o, d, a, b, c) {
  const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], e2 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  const p = [d[1] * e2[2] - d[2] * e2[1], d[2] * e2[0] - d[0] * e2[2], d[0] * e2[1] - d[1] * e2[0]];
  const det = e1[0] * p[0] + e1[1] * p[1] + e1[2] * p[2];
  if (Math.abs(det) < 1e-14) return -1;
  const inv = 1 / det, t0 = [o[0] - a[0], o[1] - a[1], o[2] - a[2]];
  const u = (t0[0] * p[0] + t0[1] * p[1] + t0[2] * p[2]) * inv;
  if (u < 0 || u > 1) return -1;
  const q = [t0[1] * e1[2] - t0[2] * e1[1], t0[2] * e1[0] - t0[0] * e1[2], t0[0] * e1[1] - t0[1] * e1[0]];
  const v = (d[0] * q[0] + d[1] * q[1] + d[2] * q[2]) * inv;
  if (v < 0 || u + v > 1) return -1;
  const t = (e2[0] * q[0] + e2[1] * q[1] + e2[2] * q[2]) * inv;
  return t > 1e-7 ? t : -1;
}
function cast(sh, o, d) {
  let best = Infinity;
  for (const f of sh.f) {
    const a = sh.v[f[0]], b = sh.v[f[1]], c = sh.v[f[2]];
    if (!a || !b || !c) continue;
    const h = rayHit(o, d, a, b, c);
    if (h > 0 && h < best) best = h;
  }
  return best;
}

const HELD = R.PORT_HELD_BACK || {};
const ORBITAL = Object.keys(globalThis.PortLib || {}).filter(function (id) {
  const e = globalThis.PortLib[id];
  return e && e.kind === 'orbital' && e.anchors && e.anchors.berths && e.anchors.berths.length &&
         !HELD[id] && !e.entrances && !/-site-[sml]$/.test(id);
});
/* One per family, as stationlift.test sweeps: the liveries share the plain
 * shell, except the Syndicate skimmer, whose hoist is its own. */
const PLAIN = ORBITAL.filter(function (id) { return !/-(navy|syn)-/.test(id) || /^skimmer-syn-/.test(id); });
const family = function (id) { return id.replace(/-(navy|syn)/, '').replace(/-[sml]$/, ''); };

const sys = Gen.generateSystem('cut-sweep');
const st = sys.ports.filter(function (p) { return !p.surface && p.docking; })[0];
const role = R.portRole(st);
const RAD = 1.32, M = RAD * 1000;          // Threshold Dock's radius; metres a model unit

/* The fleet's widest hull, the cross-section every transfer is proved for
 * (Sim fleetHalf), in km: every hull is drawn to the same 25 m length (the
 * capitals' true lengths are for the shipyard, not a station bay). */
let fleetW = 0, fleetH = 0, fleetL = 0;
Object.keys(R.HULL_ASSIGN || {}).forEach(function (k) {
  const sp = R.hullSpan(k);
  if (!sp) return;
  fleetW = Math.max(fleetW, sp.w / 2); fleetH = Math.max(fleetH, sp.h / 2);
  fleetL = Math.max(fleetL, sp.l / 2);
});

const savedRoute = R.clearRoute;
R.clearRoute = null;
try {
  /* ---- 1. THE FOOT IS A RECESS IN THE FLOOR ----------------------------- */
  console.log('--- the foot of an inclined lift is a recess in its floor ---');
  let lifts = 0, built = 0, mute = [], notFlush = [], noTravel = [], plate = [], bottomless = [];
  const byFamily = {}, refused = [];
  let worstFlush = 0;
  PLAIN.forEach(function (id) {
    const lib = R.libPort(id);
    if (!lib || !lib.movers) return;
    const report = lib.recesses || [];
    lib.movers.forEach(function (mv) {
      if (!mv.level) return;
      lifts++;
      const info = report.filter(function (r) { return r.node === mv.node; })[0];
      if (!info || !(info.built || (typeof info.why === 'string' && info.why.length > 8))) { mute.push(id + ' ' + mv.node); return; }
      if (!info.built) { refused.push(id + ' ' + mv.node + ': ' + info.why); return; }
      built++;
      byFamily[family(id)] = (byFamily[family(id)] || 0) + 1;
      const L = mv.level, ax = mv.axis, s = mv.foot.s;
      /* The deck at the new foot against the floor it was sunk to. */
      const deckAt = L.top + ax[2] * s, off = Math.abs(deckAt - mv.foot.floor);
      worstFlush = Math.max(worstFlush, off);
      if (off > 0.0003) notFlush.push(id + ' ' + mv.node + ' ' + (off * M).toFixed(2) + ' m');
      if (!(Math.abs(s - mv.foot.art) > 0.001)) noTravel.push(id + ' ' + mv.node);
      /* Straight down through the car's middle at its foot, from just over
       * the floor: the plate is cut out there, and the pit has a bed. */
      const o = [mv.mid[0] + ax[0] * s, mv.mid[1] + ax[1] * s, mv.foot.floor + 0.003];
      const h = cast(lib.shell, o, [0, 0, -1]);
      if (h < 0.003 + 0.0006) plate.push(id + ' ' + mv.node + ' ' + ((h - 0.003) * M).toFixed(1) + ' m');
      else if (!(h - 0.003 <= (info.pitDepth || 0) + 0.006)) bottomless.push(id + ' ' + mv.node + ' ' + (isFinite(h) ? ((h - 0.003) * M).toFixed(0) + ' m' : 'nothing'));
    });
  });
  check('there are inclined lifts to look at', lifts > 0, lifts + ' on ' + PLAIN.length + ' models');
  check('every one is recessed, or says in words why not', mute.length === 0,
        built + ' recessed' + (mute.length ? '; silent: ' + mute.join(', ') : '') +
        (refused.length ? '\n         not recessed: ' + refused.join('\n                       ') : ''));
  check('the spine, the skimmer and the cradle all get theirs',
        ['spine', 'skimmer', 'cradle'].every(function (f) { return byFamily[f] > 0; }), JSON.stringify(byFamily));
  check('at its new foot the car\'s deck is flush with the floor', notFlush.length === 0,
        notFlush.length ? notFlush.join(', ') : 'worst ' + (worstFlush * M).toFixed(2) + ' m');
  check('and the car runs further down than the art left it', noTravel.length === 0, noTravel.join(', '));
  check('the floor plate is cut out over the pit', plate.length === 0, plate.join(', '));
  check('and the pit has a bed under the car', bottomless.length === 0, bottomless.join(', '));

  /* ---- 2. DOWN INTO IT AND STRAIGHT OFF --------------------------------- */
  console.log('--- the ride goes down into the recess and she drives straight off ---');
  let rides = 0, perched = [], tilted = [], cramped = [], doubled = [];
  const seen = {};
  PLAIN.forEach(function (id) {
    R.assignPort(role, id);
    if (R.portModelFor(st) !== id) return;
    st.radius = RAD;
    const lib = R.libPort(id), g = Gen.bayGeometry(st), n = Math.max(1, g.berths), r = st.radius;
    for (let b = 0; b < n; b++) {
      if (!Gen.berthRoute(st, b)) continue;
      const p = Sim.arrivalPath(st, b);
      if (!p || !p.rideMover || !(p.rideFoot >= 0)) continue;
      /* A foot with a landing instead (liftgates.test) is not a recess. */
      const mv = lib.movers.filter(function (m) { return m.node === p.rideMover; })[0];
      if (!mv || !mv.foot) continue;
      const key = id + p.rideMover + p.rideFoot;
      if (seen[key]) continue;
      seen[key] = 1;
      rides++;
      const k = p.rideAt, pl = [p[p.length - 2]].concat(p.through, [p[p.length - 1]]);
      const S = p.rideFoot === 1 ? pl[k + 1] : pl[k];
      const C = p.rideFoot === 1 ? pl[k + 2] : pl[k - 1];
      const N = p.rideFoot === 1 ? pl[k + 3] : pl[k - 2];
      const tag = id + ' b' + b + ' ' + p.rideMover;
      if (Math.abs(S.z - g.standoff - mv.foot.floor) > 0.0005) perched.push(tag + ' ' + ((S.z - g.standoff - mv.foot.floor) * M).toFixed(1) + ' m');
      if (!p.rideLevel || !p.rideLevel[p.rideFoot] || Math.abs(C.z - S.z) > 1e-9) { tilted.push(tag); continue; }
      /* Room for her at the stub's end: the leg proved a half-span past it. */
      const ux = C.x - S.x, uy = C.y - S.y, ul = Math.hypot(ux, uy);
      const past = [C.x + ux / ul * fleetW / r, C.y + uy / ul * fleetW / r, C.z];
      if (!R.routeLegClear(id, [S.x, S.y, S.z], past, { w: fleetW / r, h: fleetH / r })) cramped.push(tag);
      /* Not back over the pit to the art's old corner. */
      if (N) {
        const back = ((N.x - C.x) * ux + (N.y - C.y) * uy) / ul;
        if (back < -ul / 2 && N.z - C.z > fleetH * 2 / r) doubled.push(tag + ' ' + (back * M).toFixed(0) + ' m back, ' + ((N.z - C.z) * M).toFixed(0) + ' m up');
      }
    }
  });
  check('there are rides down to a recessed foot', rides > 0, rides + ' (one per lift and end, per model)');
  check('at the foot she stands a standoff over the floor, not over the old stop', perched.length === 0, perched.join(', '));
  check('on and off the foot is level', tilted.length === 0, tilted.join(', '));
  check('and the level stub leaves room for her at its end', cramped.length === 0, cramped.join(', '));
  check('she does not double back over the pit to the art\'s old corner', doubled.length === 0, doubled.join(', '));

  /* ---- 3. GEAR ON THE DECK IN A BAY THAT OPENS UP OR DOWN --------------- */
  console.log('--- in a bay that opens up or down she stands on her gear ---');
  let vertical = 0, through = 0, wrongFlag = [], notLevel = [], rollIn = [], noDeck = [], noRoom = [], moved = [];
  let stands = 0, across = [], sheets = [], tipped = [], buried = [], doorsOf = [], carOf = [];
  /* How square a box is: 1, or 0 for a sheet. */
  const boxy = function (v, i) {
    const e = [v[i + 1], v[i + 2], v[i + 4]].map(function (q) { return [q[0] - v[i][0], q[1] - v[i][1], q[2] - v[i][2]]; });
    const det = e[0][0] * (e[1][1] * e[2][2] - e[1][2] * e[2][1]) - e[0][1] * (e[1][0] * e[2][2] - e[1][2] * e[2][0]) +
                e[0][2] * (e[1][0] * e[2][1] - e[1][1] * e[2][0]);
    return Math.abs(det) / (Math.hypot.apply(null, e[0]) * Math.hypot.apply(null, e[1]) * Math.hypot.apply(null, e[2]));
  };
  ORBITAL.forEach(function (id) {
    R.assignPort(role, id);
    if (R.portModelFor(st) !== id) return;
    st.radius = RAD;
    const lib = R.libPort(id), sh = lib.solidShell || lib.shell;
    const g = Gen.bayGeometry(st), n = Math.max(1, g.berths), r = st.radius;
    for (let b = 0; b < n; b++) {
      const off = Gen.berthOffset(st, b);
      if (!off || !off.normal) continue;
      const nz = Math.abs(off.normal[2]);
      if (!!off.vertical !== (nz > 0.7 && !off.level)) wrongFlag.push(id + ' b' + b + ' nz ' + nz.toFixed(2));
      const bs = Sim.berthState(st, sys, 0, b);
      if (!bs) continue;
      const up = bs.basis.up, want = Sim.berthFacing(bs.basis, off);
      /* THE STAND LIES THE WAY SHE LIES, asked of every berth there is and
       * not that every plate is flat: six of the Syndicate yards' throats
       * lean ten degrees, and so does the ship in them. */
      const dress = R.berthDressing(id, b, r), sf = dress && dress.stand && dress.stand.f, sr = sf && dress.stand.r;
      if (sf) {
        stands++;
        const nose = V.norm(V.addScaled(V.addScaled(V.scale(bs.basis.east, sf[0]), bs.basis.north, sf[1]), up, sf[2]));
        if (!(V.dot(nose, want) > 0.99999) || Math.abs(sf[0] * sr[0] + sf[1] * sr[1] + sf[2] * sr[2]) > 1e-6) across.push(id + ' b' + b);
        for (let q = 0; q + 8 <= dress.v.length; q += 8) if (!(boxy(dress.v, q) > 0.1)) { sheets.push(id + ' b' + b); break; }
        if (off.vertical && Math.abs(sf[2]) + Math.abs(sr[2]) > 1e-9) tipped.push(id + ' b' + b);
        if (dress.onDoorsOf !== null) doorsOf.push(id + ' b' + dress.onDoorsOf);
        if (dress.overCar) carOf.push(id + ' b' + b + ' ' + dress.overCar);
        /* A level plate over a throat's sloping floor, between its walls:
         * from over its middle to every edge and corner of it, a metre up,
         * nothing of the station is in the way. */
        if (off.vertical) {
          const S = dress.stand, over = 1 / (r * 1000);
          for (let i = 0; i < 9; i++) {
            const da = (i % 3 - 1) * S.a, db = (Math.floor(i / 3) - 1) * S.b;
            if (i !== 4 && R.portSegmentHit(id, [S.o[0], S.o[1], S.o[2] + over],
                [S.o[0] + sf[0] * da + sr[0] * db, S.o[1] + sf[1] * da + sr[1] * db, S.o[2] + over])) { buried.push(id + ' b' + b); break; }
          }
        }
      } else across.push(id + ' b' + b + ' (no stand)');
      if (!off.vertical) {
        /* Everything else faces exactly as before: the normal, or its level
         * part on a level pad. */
        let nn = off.normal;
        if (off.level && Math.abs(nn[0]) + Math.abs(nn[1]) > 1e-6) nn = [nn[0], nn[1], 0];
        const old = V.norm(V.addScaled(V.addScaled(V.scale(bs.basis.east, nn[0]), bs.basis.north, nn[1]), up, nn[2]));
        if (V.dot(old, want) < 1 - 1e-9) moved.push(id + ' b' + b);
        continue;
      }
      vertical++;
      const ship = { cls: 'courier', dryMass: 80, pos: V.zero(), vel: V.zero(), thrust: V.zero(),
                     fwd: { x: 0, y: 0, z: 1 }, up: { x: 0, y: 1, z: 0 }, right: { x: -1, y: 0, z: 0 }, cleared: {} };
      Sim.refreshShip(ship);
      Sim.dockShip(ship, st, sys, 0, b);
      if (!(V.dot(ship.up, up) > 0.999 && Math.abs(V.dot(ship.fwd, up)) < 1e-6)) {
        notLevel.push(id + ' b' + b + ' up.dot ' + V.dot(ship.up, up).toFixed(3));
      }
      /* Under her belly the deck, a stand's height off: 13 m on every other
       * bay (standoff and stand), the ring's launch floor 16 m. */
      const o = [off.x, off.y, off.z];
      const belly = cast(sh, o, [0, 0, -1]) * M;
      if (!(belly < 20)) noDeck.push(id + ' b' + b + ' ' + belly.toFixed(1) + ' m');
      /* Room for bow and stern along her nose, and her wings across it. */
      const toM = function (v) { return [V.dot(v, bs.basis.east), V.dot(v, bs.basis.north), V.dot(v, up)]; };
      const F = toM(ship.fwd), Rt = toM(ship.right);
      const room = [cast(sh, o, F), cast(sh, o, F.map(function (x) { return -x; })),
                    cast(sh, o, Rt), cast(sh, o, Rt.map(function (x) { return -x; }))];
      if (room[0] * r < fleetL || room[1] * r < fleetL || room[2] * r < fleetW || room[3] * r < fleetW) {
        noRoom.push(id + ' b' + b + ' ' + room.map(function (x) { return (x * M).toFixed(0); }).join('/') + ' m');
      }
    }
    /* And level on to it, on her gear: her own bay, or a berth reached down
     * through one. Farther off she faces the way she is moving, nose down the
     * bay from the hold (2026-12-25, flythrough.test.js), and she is never on
     * her side. */
    for (let b2 = 0; b2 < n; b2++) {
      const o2 = Gen.berthOffset(st, b2), rt = Gen.berthRoute(st, b2);
      const viaV = rt && typeof rt.entry === 'number' && Gen.berthOffset(st, rt.entry).vertical;
      if (!o2 || !(o2.vertical || viaV)) continue;
      through++;
      const tot = Sim.arrivalTotal(st, b2), basis = Sim.portBasis(st, sys, 0), L = Sim.legsFor(st, b2);
      let down = 0;
      for (let i = 0; i < 3; i++) down += L[i].dur;           // lineup, open, enter
      const deck = Sim.arrivalPose(st, sys, 0, b2, down);
      for (let el = 0; el <= tot; el += 0.5) {
        const pose = Sim.arrivalPose(st, sys, 0, b2, el);
        if (!pose) continue;
        const side = Math.abs(V.dot(pose.right, basis.up)), near = pose.leg >= 2 && V.dist(pose.pos, deck.pos) < 0.05 || /settle|admit|pad|lift|board/.test(pose.legId) || pose.ride === 'ride';
        if (side > 0.02 || (near && !(V.dot(pose.up, basis.up) > 0.999))) {
          rollIn.push(id + ' b' + b2 + ' at ' + el.toFixed(1) + ' s (' + pose.legId + ') up.dot ' + V.dot(pose.up, basis.up).toFixed(3) + ' side ' + side.toFixed(2));
          break;
        }
      }
    }
  });
  check('there are bays that open up or down', vertical > 0, vertical + ' (the rings\' launch bays and the Syndicate yards\' throats)');
  check('exactly the bays within 45 degrees of the axis, and not already on a level pad, count as opening up or down', wrongFlag.length === 0, wrongFlag.join(', '));
  check('parked there she is level, belly to the deck', notLevel.length === 0, notLevel.join(', '));
  check('and it is a deck under her, a stand\'s height down', noDeck.length === 0, noDeck.join(', '));
  check('with room for her bow, stern and wings', noRoom.length === 0, noRoom.join(', '));
  check('she comes level on to it from 50 m off, stays level on every lift, and is never on her side', through > 0 && rollIn.length === 0,
        through + ' arrivals' + (rollIn.length ? ': ' + rollIn.join(', ') : ''));
  check('every other bay faces exactly as it did', moved.length === 0, moved.join(', '));
  check('every berth\'s stand lies along the nose of the ship on it', stands > 300 && across.length === 0, stands + ' stands ' + across.join(', '));
  check('level where she is laid level', tipped.length === 0, tipped.join(', '));
  check('clear of the floor and the walls it lies between, at the smallest station', buried.length === 0, buried.join(', '));
  check('a stand on its own doors knows it: the Syndicate yards\' six throats and no other', doorsOf.length === 6 && doorsOf.every(function (q) { return /^yard-syn/.test(q); }), doorsOf.join(', '));
  /* The stand goes while that car is called (Render.standAway), so a stand
   * wrongly thought to be on one would blink out under a parked ship. */
  check('a stand on a lift knows it: every ring\'s heavy bay and no other', carOf.length === 9 && carOf.every(function (q) { return /^ring-.* ringLiftPlatform$/.test(q); }), carOf.join(', '));
  check('and no box of any stand is a sheet', sheets.length === 0, sheets.join(', '));

  /* ---- 5. AT REST THE CAR IS IN ITS RECESS -------------------------------
   * Astra, 2026-12-20, with a picture of Anchor Yard's hoist car standing
   * in its foot room like a yellow wall: "this thing should not block the
   * entry to the elevator shaft itself, it needs to continue past the
   * middle of the room and embed flush with the deck plate". The recess
   * was already there (section 1) and a ride already went down into it
   * (section 2), but a car nobody had sent for was still drawn where the
   * art left it, part-way up its run: measured on the library, its deck
   * 72 to 240 m over the floor it should be part of, and on the spine and
   * the cradle one of its shaft's blast doors held open around it.
   *
   * 2026-12-23, from Astra's playtest: the cradles' hoist now comes up
   * flush into its hall floor (lifthead.test), and a car that does that
   * waits up there, as the cylinders' arm A has since 2026-12-22, so that
   * the hall has a floor and not a pit while nobody rides. So a car is
   * held here to the floor of the end it is supposed to rest at, and which
   * end that is is stated here and not read back from the game: the head
   * where there is one. What 2026-12-20 asked for is held at either end:
   * flush with a floor, and neither blast door held open. Render
   * REST_AT_HEAD turns the rule round; if Astra does, `restAt` below is
   * the line to turn with it.
   *
   * 2026-12-24: Astra did, for the cradles: "Wait at the bottom". A car
   * with a recess at its foot rests in it, head or no head (Render
   * moverHome); only arm A, whose foot is a landing, waits at its head. */
  console.log('--- a car nobody has sent for rests flush in its recess, behind shut doors, head or no head ---');
  const restAt = function (mv) { return mv.foot; };
  const atHead = {}, atFoot = {};
  let rests = 0, proud = [], ajar = [], awayHome = [];
  let worstRest = 0;
  const noFrame = { pos: { x: 0, y: 0, z: 0 }, right: { x: 1, y: 0, z: 0 }, up: { x: 0, y: 1, z: 0 }, fwd: { x: 0, y: 0, z: 1 } };
  R.setMoverStates([]);
  R.setMoverRiders([]);
  PLAIN.forEach(function (id) {
    const lib = R.libPort(id);
    if (!lib || !lib.movers) return;
    lib.movers.forEach(function (mv) {
      if (!mv.level || !mv.foot) return;
      rests++;
      const s = R.moverPose(mv, noFrame, RAD);
      (mv.head ? atHead : atFoot)[family(id)] = 1;
      const off = Math.abs(mv.level.top + mv.axis[2] * s - restAt(mv).floor);
      worstRest = Math.max(worstRest, off);
      if (off > 0.0003) proud.push(id + ' ' + mv.node + ' ' + (off * M).toFixed(0) + ' m');
      (mv.gates || []).forEach(function (gt, i) {
        if (R.liftGateOpen(gt, s) > 0) ajar.push(id + ' ' + mv.node + ' door ' + i);
      });
    });
  });
  PLAIN.forEach(function (id) {
    R.assignPort(role, id);
    if (R.portModelFor(st) !== id) return;
    st.radius = RAD;
    const lib = R.libPort(id), g = Gen.bayGeometry(st), n = Math.max(1, g.berths);
    for (let b = 0; b < n; b++) {
      if (!Gen.berthRoute(st, b)) continue;
      const p = Sim.arrivalPath(st, b);
      if (!p || !p.rideMover) continue;
      const mv = lib.movers.filter(function (m) { return m.node === p.rideMover; })[0];
      if (!mv || !mv.foot) continue;
      const rest = restAt(mv);
      if (Math.abs(p.rideHome - rest.s) > 1e-9) awayHome.push(id + ' b' + b + ' ' + p.rideMover + ' home ' + p.rideHome.toFixed(4) + ', rests ' + rest.s.toFixed(4));
    }
  });
  check('there are recessed cars to look at', rests > 0, rests + '');
  check('the cradles have heads, the spines and the skimmers none; all rest in their recesses',
        !!atHead.cradle && !atFoot.cradle && !!atFoot.spine && !!atFoot.skimmer && !atHead.spine && !atHead.skimmer,
        'head: ' + Object.keys(atHead).join(', ') + '; recess: ' + Object.keys(atFoot).join(', '));
  check('at rest its deck is flush with the floor of the end it rests at', proud.length === 0,
        proud.length ? proud.join(', ') : 'worst ' + (worstRest * M).toFixed(2) + ' m');
  check('and both its shaft\'s blast doors are shut', ajar.length === 0, ajar.join(', '));
  check('a ride sends for it from there and sends it back there', awayHome.length === 0, awayHome.slice(0, 6).join(', '));

  /* ---- 4. SAME MODEL, SAME RECESS ---------------------------------------- */
  console.log('--- the same model is recessed the same way ---');
  const snap = function (id) {
    const lib = R.libPort(id);
    return JSON.stringify({ rec: lib.recesses, mv: lib.movers.map(function (m) { return [m.node, m.range, m.foot]; }),
                            v: lib.shell.v.length, f: lib.shell.f.length, z: lib.shell.v.slice(-50) });
  };
  const ids = PLAIN.filter(function (id) { return /^(spine|skimmer|cradle)-m$/.test(id); });
  const before = ids.map(snap);
  R.reloadPorts();
  const after = ids.map(snap);
  check('built again from the same library, every recess comes out the same', ids.length > 0 && before.every(function (s, i) { return s === after[i]; }),
        ids.join(', '));
} finally {
  R.clearRoute = savedRoute;
}

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
