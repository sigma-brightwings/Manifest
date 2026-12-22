/* liftgates.test.js — blast doors at both ends of a station's inclined
 * lift, run as an airlock, and a landing out from the bore where the foot
 * could not be sunk into a floor.
 *
 *     node test/liftgates.test.js
 *
 * Astra, 2026-12-19: "where the pit would break through the outer hull,
 * close it as a housing, and a landing built out from the wall, as well as
 * the toothed blast doors to put an airlock between different levels of
 * the station. If this requires some minor internal reshuffling of station
 * geometry, do it." (The housing is liftrecess.test's.)
 *
 *   1. Render liftGates hangs an interleaved pair across each inclined
 *      bore near each end, opened by the car's own place on its run.
 *      Held here: every inclined lift gets its pair or says in words why
 *      not; the spine, cradle, cylinder and Syndicate hoist all get theirs;
 *      the two doors are never open together anywhere on the run; a door is
 *      wide open whenever the car is in its plane; shut, the leaves close
 *      the car's whole section, and open they clear it.
 *   2. Render liftLandings, at the feet liftRecesses could not sink: the
 *      bore cut back to its door, the car brought on out of it until a hull
 *      clears the door's head, and a platform flush with its deck. Held
 *      here: every such foot gets its landing or says why not; the
 *      Syndicate hoists get theirs (the cylinders' arms B and C did until
 *      2026-12-21, when their feet were sunk into the plated hall floor
 *      instead), and arm A gets one in the room under its mouth; the platform is
 *      flush with the deck, has nothing over it for a hull's height, and
 *      the door's head is a hull's height over that deck.
 *   3. Sim seatRide sets her down on the landing and drives her on.
 *      Held here: at the foot she stands a standoff over the landing, the
 *      stub is level and ends with her wholly on the platform, and nothing
 *      of the art's old climb up under the car is left before it.
 *   4. Same model, same doors and landings: built again it comes out the
 *      same, to the triangle.
 *
 * Read without the transfer router (Render.clearRoute set aside, as
 * liftrecess.test does): the ride and its stubs are never routed.
 */
'use strict';
['vec3', 'rng', 'slipspace', 'kepler', 'mining', 'economy', 'generate', 'galaxy', 'sim', 'combat', 'hulls']
  .forEach(function (m) { require('../src/' + m + '.js'); });
try { require('../src/ports.js'); } catch (e) {}
require('../src/render.js');
const R = globalThis.Render, Gen = globalThis.Gen, Sim = globalThis.Sim;

let pass = 0, fail = 0;
function check(msg, c, extra) {
  if (c) { pass++; console.log('  ok   ' + msg + (extra ? '   ' + extra : '')); }
  else { fail++; console.log('  FAIL ' + msg + (extra ? '   ' + extra : '')); }
}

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
  return (e2[0] * q[0] + e2[1] * q[1] + e2[2] * q[2]) * inv;
}
function cast(sh, o, d) {
  let best = Infinity;
  for (const f of sh.f) {
    const a = sh.v[f[0]], b = sh.v[f[1]], c = sh.v[f[2]];
    if (!a || !b || !c) continue;
    const t = rayHit(o, d, a, b, c);
    if (t > 1e-7 && t < best) best = t;
  }
  return best;
}

const HELD = {};
const ORBITAL = Object.keys(globalThis.PortLib || {}).filter(function (id) {
  const e = globalThis.PortLib[id];
  return e && e.kind === 'orbital' && e.anchors && e.anchors.berths && e.anchors.berths.length &&
         !HELD[id] && !e.entrances && !/-site-[sml]$/.test(id);
});
/* One per family, the liveries sharing the plain shell, except the
 * Syndicate skimmer, whose hoist is its own (as liftrecess.test). */
const PLAIN = ORBITAL.filter(function (id) { return !/-(navy|syn)-/.test(id) || /^skimmer-syn-/.test(id); });
const family = function (id) { return /^skimmer-syn-/.test(id) ? 'skimmer-syn' : id.replace(/-(navy|syn)/, '').replace(/-[sml]$/, ''); };

const sys = Gen.generateSystem('cut-sweep');
const st = sys.ports.filter(function (p) { return !p.surface && p.docking; })[0];
const role = R.portRole(st);
const RAD = 1.32, M = RAD * 1000;

let fleetW = 0, fleetH = 0;
Object.keys(R.HULL_ASSIGN || {}).forEach(function (k) {
  const sp = R.hullSpan(k);
  if (!sp) return;
  fleetW = Math.max(fleetW, sp.w / 2); fleetH = Math.max(fleetH, sp.h / 2);
});

/* A car's frame: along its bore on the level (uphill), across it, up. */
function frame(mv) {
  const L = mv.level, ux = L.uphill[0], uy = L.uphill[1];
  return {
    a: function (p) { return (p[0] - mv.mid[0]) * ux + (p[1] - mv.mid[1]) * uy; },
    c: function (p) { return -(p[0] - mv.mid[0]) * uy + (p[1] - mv.mid[1]) * ux; },
    P: function (a, c, z) { return [mv.mid[0] + ux * a - uy * c, mv.mid[1] + uy * a + ux * c, z]; },
    k: (mv.axis[2] > 0 ? 1 : -1) * Math.hypot(mv.axis[0], mv.axis[1])
  };
}

const savedRoute = R.clearRoute;
R.clearRoute = null;
try {
  /* ---- 1. AN AIRLOCK ON EVERY INCLINED LIFT ----------------------------- */
  console.log('--- a blast door at each end of an inclined lift, never both open ---');
  let lifts = 0, gated = 0, mute = [], bothOpen = [], shutOnCar = [], gap = [], blocks = [];
  const byFamily = {}, refused = [];
  PLAIN.forEach(function (id) {
    const lib = R.libPort(id);
    if (!lib || !lib.movers) return;
    const report = lib.liftGates || [];
    lib.movers.forEach(function (mv) {
      if (!mv.level) return;
      lifts++;
      const info = report.filter(function (r) { return r.node === mv.node; })[0];
      if (!info || !(info.built || (typeof info.why === 'string' && info.why.length > 8))) { mute.push(id + ' ' + mv.node); return; }
      if (!info.built) { refused.push(id + ' ' + mv.node + ': ' + info.why); return; }
      gated++;
      byFamily[family(id)] = (byFamily[family(id)] || 0) + 1;
      const F = frame(mv), L = mv.level, gs = mv.gates || [];
      const tag = id + ' ' + mv.node;
      /* Along the whole run, the car's own travel as it is drawn. */
      const lo = Math.min(mv.range[0], mv.range[1]), hi = Math.max(mv.range[0], mv.range[1]);
      for (let q = 0; q <= 400; q++) {
        const s = lo + (hi - lo) * q / 400;
        const op = gs.map(function (g) { return R.liftGateOpen(g, s); });
        if (op.length === 2 && op[0] > 0 && op[1] > 0) { bothOpen.push(tag + ' at ' + (s * M).toFixed(0) + ' m'); break; }
        const a = F.k * s;
        for (let j = 0; j < gs.length; j++) {
          if (gs[j].a >= a - L.hlDn && gs[j].a <= a + L.hlUp && op[j] < 1) { shutOnCar.push(tag + ' ' + gs[j].end + ' at ' + (s * M).toFixed(0) + ' m'); q = 401; break; }
        }
      }
      /* Shut, the leaves close the car's section: across it and from its
       * floor to its deck at the door. Open, none is left in it. */
      gs.forEach(function (g) {
        let cLo = Infinity, cHi = -Infinity, zLo = Infinity, zHi = -Infinity, inside = 0;
        g.leaves.forEach(function (lf) {
          lf.mesh.v.forEach(function (p) {
            cLo = Math.min(cLo, F.c(p)); cHi = Math.max(cHi, F.c(p));
            zLo = Math.min(zLo, p[2]); zHi = Math.max(zHi, p[2]);
            const o = [p[0] + lf.axis[0] * lf.travel, p[1] + lf.axis[1] * lf.travel, p[2] + lf.axis[2] * lf.travel];
            if (Math.abs(F.c(o)) < L.hw * 0.98) inside++;
          });
        });
        const deckAt = L.top + L.tan * (g.a + (g.end === 'foot' ? L.hlDn : -L.hlUp));
        const floorAt = L.floorMid + L.tan * g.a;
        if (!(cLo <= -L.hw && cHi >= L.hw && zLo <= floorAt + 0.002 && zHi >= deckAt)) {
          gap.push(tag + ' ' + g.end + ' across ' + (cLo * M).toFixed(0) + '..' + (cHi * M).toFixed(0) + ' of ±' + (L.hw * M).toFixed(0) +
                   ', up ' + ((zLo - floorAt) * M).toFixed(0) + '..' + ((zHi - deckAt) * M).toFixed(0) + ' m');
        }
        if (inside) blocks.push(tag + ' ' + g.end + ' ' + inside + ' corners');
      });
    });
  });
  check('there are inclined lifts to look at', lifts > 0, lifts + ' on ' + PLAIN.length + ' models');
  check('every one gets its doors, or says in words why not', mute.length === 0,
        gated + ' with doors' + (mute.length ? '; silent: ' + mute.join(', ') : '') +
        (refused.length ? '\n         none: ' + refused.join('\n               ') : ''));
  check('the spine, the cradle, the cylinder and the Syndicate hoist all get theirs',
        ['spine', 'cradle', 'cylinder', 'skimmer-syn'].every(function (f) { return byFamily[f] > 0; }), JSON.stringify(byFamily));
  check('the two doors are never open together', bothOpen.length === 0, bothOpen.join(', '));
  check('a door is wide open whenever the car is in its plane', shutOnCar.length === 0, shutOnCar.join(', '));
  check('shut, the leaves close the car\'s whole section', gap.length === 0, gap.join('; '));
  check('open, no leaf is left in it', blocks.length === 0, blocks.join(', '));

  /* ---- 2. A LANDING WHERE THE FOOT COULD NOT BE SUNK -------------------- */
  console.log('--- a landing out from the bore where the foot could not be sunk ---');
  let feet = 0, landed = 0, quiet = [], notFlush = [], roofed = [], noPlate = [], lowHead = [], armA = [];
  const landFam = {}, notLanded = [];
  PLAIN.forEach(function (id) {
    const lib = R.libPort(id);
    if (!lib || !lib.movers) return;
    const rec = lib.recesses || [], rep = lib.landings || [];
    lib.movers.forEach(function (mv) {
      if (!mv.level || mv.foot) return;
      const r0 = rec.filter(function (r) { return r.node === mv.node; })[0];
      if (!r0 || r0.built || /already flush/.test(r0.why || '')) return;
      feet++;
      const info = rep.filter(function (r) { return r.node === mv.node; })[0];
      const tag = id + ' ' + mv.node;
      if (!info || !(info.built || (typeof info.why === 'string' && info.why.length > 8))) { quiet.push(tag); return; }
      if (/armBoreA/.test(mv.node)) armA.push(tag + (info.built ? ' BUILT' : ': ' + info.why));
      if (!info.built) { notLanded.push(tag + ': ' + info.why); return; }
      landed++;
      landFam[family(id) + ' ' + mv.node] = 1;
      const Ld = mv.landing, L = mv.level, F = frame(mv);
      const deckAt = L.top + mv.axis[2] * Ld.s;
      if (Math.abs(deckAt - Ld.deck) > 1e-9) notFlush.push(tag + ' ' + ((deckAt - Ld.deck) * M).toFixed(2) + ' m');
      /* Over it, for a hull's height: nothing. Under its top: its plate. */
      for (let fa = 1; fa <= 3; fa++) for (let fc = -1; fc <= 1; fc++) {
        const p = F.P(Ld.a1 - Ld.len * fa / 4, fc * Ld.hw * 0.6, Ld.deck + 0.003);
        const up = cast(lib.shell, p, [0, 0, 1]);
        if (up < 0.024 - 0.003) { roofed.push(tag + ' ' + (up * M).toFixed(0) + ' m over'); fa = 4; break; }
        const dn = cast(lib.shell, p, [0, 0, -1]);
        if (!(dn < 0.0035)) { noPlate.push(tag); fa = 4; break; }
      }
      /* The foot door's head over the deck she drives in on. */
      const g = (mv.gates || []).filter(function (x) { return x.end === 'foot'; })[0];
      if (g && g.open.zHi - Ld.deck < 0.02 - 1e-6) lowHead.push(tag + ' ' + ((g.open.zHi - Ld.deck) * M).toFixed(1) + ' m');
    });
  });
  check('there are feet that could not be sunk', feet > 0, feet + '');
  check('each gets a landing, or says in words why not', quiet.length === 0,
        landed + ' landings' + (quiet.length ? '; silent: ' + quiet.join(', ') : '') +
        (notLanded.length ? '\n         none: ' + notLanded.join('\n               ') : ''));
  /* 2026-12-21: the cylinders' arms B and C no longer need one. Their run
   * comes down to the hall floor over an opening the art left in it, which
   * liftRecesses now plates (Render floorOpening), so their foot is sunk
   * flush with the floor like the spine's - liftrecess.test and
   * liftmouth.test hold that. Only the Syndicate hoist still stands in the
   * air over its room, and arm A's goes in the room under its mouth. */
  check('the Syndicate hoist gets its landing', !!landFam['skimmer-syn hoistCar'], Object.keys(landFam).join(', '));
  check('and the cylinders\' arms B and C are sunk instead (no landing)',
        ['cylinder armBoreBCar', 'cylinder armBoreCCar'].every(function (k) { return !landFam[k]; }),
        Object.keys(landFam).join(', '));
  /* 2026-12-22 (Render chamberPlan): arm A's bore past its foot door is
   * the station's skin, so it is not cut back; the landing goes in the
   * roofed room the art's own foot stop hangs the car in, over the pod. */
  check('arm A gets its landing in the room under its mouth', armA.length > 0 && armA.every(function (t) { return / BUILT$/.test(t); }),
        armA.join('; '));
  check('the landing is flush with the car\'s deck at its stop', notFlush.length === 0, notFlush.join(', '));
  check('nothing over it for a hull\'s height', roofed.length === 0, roofed.join(', '));
  check('and it has a plate under its top', noPlate.length === 0, noPlate.join(', '));
  check('the foot door\'s head is a hull\'s height over that deck', lowHead.length === 0, lowHead.join(', '));

  /* ---- 3. SHE SETS DOWN ON IT AND DRIVES ON ----------------------------- */
  console.log('--- she sets down on the landing and drives straight on ---');
  let rides = 0, perched = [], tilted = [], offPlate = [], underCar = [], awayHome = [], adrift = [];
  const seen = {};
  R.setMoverStates([]);
  R.setMoverRiders([]);
  PLAIN.forEach(function (id) {
    R.assignPort(role, id);
    if (R.portModelFor(st) !== id) return;
    st.radius = RAD;
    const lib = R.libPort(id), g = Gen.bayGeometry(st), n = Math.max(1, g.berths), r = st.radius;
    for (let b = 0; b < n; b++) {
      if (!Gen.berthRoute(st, b)) continue;
      const p = Sim.arrivalPath(st, b);
      if (!p || !p.rideMover || !(p.rideFoot >= 0)) continue;
      const mv = lib.movers.filter(function (m) { return m.node === p.rideMover; })[0];
      if (!mv || mv.foot || !mv.landing) continue;
      const key = id + p.rideMover + p.rideFoot;
      if (seen[key]) continue;
      seen[key] = 1;
      rides++;
      const Ld = mv.landing, F = frame(mv), L = mv.level;
      /* Home is the landing, or the head where the car comes up flush
       * into the floor over it (Render liftHeads: lifthead.test). */
      const home = mv.head ? mv.head.s : Ld.s;
      if (Math.abs(p.rideHome - home) > 1e-9) awayHome.push(id + ' b' + b + ' ' + p.rideMover);
      if (Math.abs(R.moverPose(mv, null, RAD) - home) > 1e-9) adrift.push(id + ' ' + p.rideMover);
      const k = p.rideAt, pl = [p[p.length - 2]].concat(p.through, [p[p.length - 1]]);
      const S = p.rideFoot === 1 ? pl[k + 1] : pl[k];
      const C = p.rideFoot === 1 ? pl[k + 2] : pl[k - 1];
      const N = p.rideFoot === 1 ? pl[k + 3] : pl[k - 2];
      const tag = id + ' b' + b + ' ' + p.rideMover;
      if (Math.abs(S.z - g.standoff - Ld.deck) > 0.0005) perched.push(tag + ' ' + ((S.z - g.standoff - Ld.deck) * M).toFixed(1) + ' m');
      if (!p.rideLevel || !p.rideLevel[p.rideFoot] || Math.abs(C.z - S.z) > 1e-9) { tilted.push(tag); continue; }
      const aC = F.a([C.x, C.y, C.z]), w = fleetW / r;
      if (!(aC >= Ld.a0 + w * 0.9 && aC <= Ld.a1 - w * 0.9)) {
        offPlate.push(tag + ' ' + ((aC - Ld.a1) * M).toFixed(0) + ' m off the car, platform ' + (Ld.len * M).toFixed(0) + ' m');
      }
      if (N) {
        const aN = F.a([N.x, N.y, N.z]), cN = Math.abs(F.c([N.x, N.y, N.z]));
        if (aN > Ld.a0 - w && aN < Ld.a1 + L.hlDn + L.hlUp && cN < Math.max(Ld.hw, L.hw) + w && N.z < C.z - fleetH / r) {
          underCar.push(tag + ' ' + ((C.z - N.z) * M).toFixed(0) + ' m under');
        }
      }
    }
  });
  check('there are rides to a landing', rides > 0, rides + ' (one per lift and end, per model)');
  check('at the foot she stands a standoff over the landing', perched.length === 0, perched.join(', '));
  check('on and off the landing is level', tilted.length === 0, tilted.join(', '));
  check('the stub ends with her wholly on the platform', offPlate.length === 0, offPlate.join(', '));
  check('nothing of the old climb up under the car is left before it', underCar.length === 0, underCar.join(', '));
  /* 2026-12-20, with the recesses (liftrecess.test section 5): a car's home
   * is its stop at the foot, deck level with what she drives on to. */
  check('a car nobody has sent for stands at its landing (or flush at its head)', adrift.length === 0, adrift.join(', '));
  check('and a ride sends for it from there and back there', awayHome.length === 0, awayHome.join(', '));

  /* ---- 4. THE SAME MODEL, THE SAME DOORS AND LANDINGS ------------------- */
  console.log('--- the same model builds the same doors and landings ---');
  const probe = ['skimmer-syn-m', 'cylinder-m'].filter(function (id) { return ORBITAL.indexOf(id) >= 0; });
  const sig = function (id) {
    const lib = R.libPort(id);
    return JSON.stringify({
      v: lib.shell.v.length, f: lib.shell.f.length, sv: lib.solidShell.v.length,
      g: (lib.movers || []).map(function (m) { return (m.gates || []).map(function (g) { return [g.end, g.a.toFixed(9)]; }); }),
      l: (lib.movers || []).map(function (m) { return m.landing ? [m.landing.s.toFixed(9), m.landing.len.toFixed(9)] : null; })
    });
  };
  const first = probe.map(sig);
  if (R.reloadPorts) R.reloadPorts();
  const again = probe.map(sig);
  check('built again from the same library, they come out the same', probe.length > 0 && first.every(function (s, i) { return s === again[i]; }),
        probe.join(', '));
} finally {
  R.clearRoute = savedRoute;
}

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
