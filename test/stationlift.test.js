/* stationlift.test.js — the station lifts, the bay doors and the tank farms
 * Astra saw in one screenshot at Threshold Dock (2026-12-12).
 *
 *     node test/stationlift.test.js
 *
 * Claude outputs/station-lift-rotated.png, a Tallyman in Mirven:
 *   1. "the elevator pads are rotated ninety degrees from where they should
 *      be": on the lift up out of the hangar the ship went through the
 *      shaft wall. Her heading over the transfer was a blend of two bays'
 *      facings and ignored the shaft (now Sim.railPlan's), and the level pad was
 *      the tilted car's foreshortened footprint, shorter along the shaft
 *      than across it (Render levelPad, THE PAD IS AS LONG AS THE HOLE).
 *      Held here: on every model with a ridden lift, for a small, a medium
 *      and a large hull, the hull's footprint stays between the shaft's side
 *      walls for the whole time she is on the car, and the pad is at least
 *      as long along the shaft as the car itself.
 *   2. The bay doors left open slots at their edges. Held here: with every
 *      leaf shut, a cast along the berth's normal through any point of any
 *      opening meets a leaf or the frame (Render sealLeaves).
 *   3. The tank farm's cylinders were bare tubes. Held here: they carry
 *      more geometry than a bare tube, the same for the same seed, and the
 *      outwork stream they are drawn from is left exactly where it was, so
 *      no station's layout moves.
 *   4. (2026-12-19) And they were still one flat colour. Held here: they
 *      weather face by face and carry their markings; see section 4.
 *
 * The lift sweep reads the rails without the transfer router (Render.
 * clearRoute is set aside while it runs): the ride itself is never routed
 * (Sim.transferJob keeps a ride a ride), and the router's grid searches are
 * minutes across the library for corners this test does not look at.
 */
'use strict';
['vec3', 'rng', 'slipspace', 'kepler', 'mining', 'economy', 'generate', 'galaxy', 'sim', 'combat', 'hulls']
  .forEach(function (m) { require('../src/' + m + '.js'); });
try { require('../src/ports.js'); } catch (e) {}
require('../src/render.js');
const R = globalThis.Render, Gen = globalThis.Gen, Sim = globalThis.Sim, RNG = globalThis.RNG;

let pass = 0, fail = 0;
function check(c, msg, extra) {
  if (c) { pass++; console.log('  ok   ' + msg + (extra ? '   ' + extra : '')); }
  else { fail++; console.log('  FAIL ' + msg + (extra ? '   ' + extra : '')); }
}
function dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }

const HELD = R.PORT_HELD_BACK || {};
const ORBITAL = Object.keys(globalThis.PortLib || {}).filter(function (id) {
  const e = globalThis.PortLib[id];
  return e && e.kind === 'orbital' && e.anchors && e.anchors.berths && e.anchors.berths.length &&
         !HELD[id] && !e.entrances && !/-site-[sml]$/.test(id);
});
/* One per family, as interiors.test sweeps: the liveries share the plain
 * shell, except the Syndicate skimmer, whose hoist is its own. */
const PLAIN = ORBITAL.filter(function (id) { return !/-(navy|syn)-/.test(id) || /^skimmer-syn-/.test(id); });

/* ---- 1. ON THE CAR, INSIDE THE SHAFT ------------------------------------ */
console.log('--- on the lift, between the shaft walls ---');
const sys = Gen.generateSystem('cut-sweep');
const st = sys.ports.filter(function (p) { return !p.surface && p.docking; })[0];
const role = R.portRole(st);
/* A small hull, the Tallyman she was flying, and a large one. */
const HULLS = [['S', 'talon'], ['M', 'trader'], ['L', 'longhaul']];
const dims = {};
HULLS.forEach(function (h) {
  const Lkm = R.hullLength(h[1]), sp = R.hullSpan(h[1]);
  dims[h[1]] = { L: Lkm, W: sp.w / sp.l * Lkm };
});
/* Two station sizes: Threshold Dock's own (1.32 km), and a small station's
 * (0.75 km), where a shaft is narrowest in metres. */
const RADII = [1.32, 0.75];
const savedRoute = R.clearRoute;
R.clearRoute = null;
let rides = 0, samples = 0, models = {};
const bad = [], shortPads = [];
try {
  PLAIN.forEach(function (id) {
    R.assignPort(role, id);
    const lp = R.libPort(id);
    if (!lp || !lp.movers) return;
    (lp.movers || []).forEach(function (mv) {
      if (!mv.level) return;
      /* The pad along the shaft reaches downhill past the car's own
       * foreshortened footprint, toward the bore's roof (levelPad, THE PAD
       * IS AS LONG AS THE HOLE): the plank no longer lies crosswise. */
      if (!(mv.level.hlDn > mv.level.hl * 1.05)) shortPads.push(id + ' ' + mv.node);
    });
    RADII.forEach(function (rad) {
      st.radius = rad;
      const nb = Math.max(1, Gen.bayGeometry(st).berths);
      for (let b = 0; b < nb; b++) {
        if (!Gen.berthRoute(st, b)) continue;
        const path = Sim.arrivalPath(st, b);
        if (!path || !path.rideMover) continue;
        const mv = lp.movers.filter(function (m) { return m.node === path.rideMover; })[0];
        if (!mv) continue;
        const ph = Sim.routePhases(path, rad);
        if (!ph) continue;
        rides++;
        models[id] = 1;
        const ax = mv.axis, hl = Math.hypot(ax[0], ax[1]);
        /* The shaft's walls either side of the car's line: the car's own
         * half-width across its run (the level pad's, which is the car's
         * footprint), or for a plumb car the half of its box it is narrowest. */
        const run = hl > 1e-6 ? [ax[0] / hl, ax[1] / hl, 0] : null;
        const across = run ? [-run[1], run[0], 0] : null;
        const half = mv.level ? mv.level.hw : Math.min(mv.max[0] - mv.min[0], mv.max[1] - mv.min[1]) / 2;
        const basis = Sim.portBasis(st, sys, 0);
        /* The whole time on the car, at a fine step. */
        const onCar = [];
        let t0 = -1;
        for (let el = 0; el < 2000; el += 0.25) {
          const p = Sim.arrivalPose(st, sys, 0, b, el);
          if (!p) break;
          const on = p.ride === 'board' || p.ride === 'ride' || p.ride === 'alight';
          if (on) { if (t0 < 0) t0 = el; onCar.push(p); }
          else if (t0 >= 0) break;
        }
        HULLS.forEach(function (h) {
          const D = dims[h[1]];
          let worst = 0;
          onCar.forEach(function (p) {
            samples++;
            const d = { x: p.pos.x - basis.entrance.pos.x, y: p.pos.y - basis.entrance.pos.y, z: p.pos.z - basis.entrance.pos.z };
            const c = [(d.x * basis.east.x + d.y * basis.east.y + d.z * basis.east.z) / rad,
                       (d.x * basis.north.x + d.y * basis.north.y + d.z * basis.north.z) / rad];
            const f = [p.fwd.x * basis.east.x + p.fwd.y * basis.east.y + p.fwd.z * basis.east.z,
                       p.fwd.x * basis.north.x + p.fwd.y * basis.north.y + p.fwd.z * basis.north.z];
            const fl = Math.hypot(f[0], f[1]) || 1;
            const fw = [f[0] / fl, f[1] / fl], rt = [fw[1], -fw[0]];
            let ext, off;
            if (across) {
              /* Her centre off the car's line, plus her footprint's reach across it. */
              off = Math.abs((c[0] - mv.mid[0]) * across[0] + (c[1] - mv.mid[1]) * across[1]);
              ext = (D.L / 2 * Math.abs(fw[0] * across[0] + fw[1] * across[1]) +
                     D.W / 2 * Math.abs(rt[0] * across[0] + rt[1] * across[1])) / rad;
            } else {
              off = 0;
              ext = Math.max(D.L / 2 * Math.abs(fw[0]) + D.W / 2 * Math.abs(rt[0]),
                             D.L / 2 * Math.abs(fw[1]) + D.W / 2 * Math.abs(rt[1])) / rad;
            }
            const over = off + ext - half;
            if (over > worst) worst = over;
          });
          if (worst > 1e-9) bad.push(id + '@' + rad + 'km b' + b + ' ' + h[0] + ' ' + h[1] + ' ' + (worst * rad * 1000).toFixed(1) + ' m through');
        });
      }
    });
  });
} finally {
  R.clearRoute = savedRoute;
}
check(rides > 0, 'there are ridden lifts to sweep', rides + ' rides on ' + Object.keys(models).join(', '));
check(!bad.length, 'S, M and L hulls stay between the shaft walls the whole time on the car',
      samples + ' samples' + (bad.length ? ': ' + bad.length + ' through, e.g. ' + bad.slice(0, 6).join('; ') : ''));
check(!shortPads.length, 'every level pad runs along its shaft further than the tilted car\'s footprint', shortPads.join(', '));

/* The hull lies along the run on the car, not merely inside it: her nose
 * within a few degrees of the shaft's level line (either end). */
(function () {
  R.clearRoute = null;
  let worstDeg = 0, n = 0;
  try {
    ['spine-m', 'skimmer-m', 'cylinder-m', 'cradle-m'].forEach(function (id) {
      if (!globalThis.PortLib[id]) return;
      R.assignPort(role, id);
      st.radius = 1.32;
      const lp = R.libPort(id), basis = Sim.portBasis(st, sys, 0);
      const nb = Math.max(1, Gen.bayGeometry(st).berths);
      for (let b = 0; b < nb; b++) {
        if (!Gen.berthRoute(st, b)) continue;
        const path = Sim.arrivalPath(st, b);
        if (!path || !path.rideMover) continue;
        const mv = lp.movers.filter(function (m) { return m.node === path.rideMover; })[0];
        const hl = Math.hypot(mv.axis[0], mv.axis[1]);
        if (!(hl > 1e-6)) continue;
        for (let el = 0; el < 2000; el += 0.5) {
          const p = Sim.arrivalPose(st, sys, 0, b, el);
          if (!p) break;
          if (p.ride !== 'ride') continue;
          const f = [p.fwd.x * basis.east.x + p.fwd.y * basis.east.y + p.fwd.z * basis.east.z,
                     p.fwd.x * basis.north.x + p.fwd.y * basis.north.y + p.fwd.z * basis.north.z];
          const c = Math.abs(f[0] * mv.axis[0] + f[1] * mv.axis[1]) / (Math.hypot(f[0], f[1]) * hl);
          worstDeg = Math.max(worstDeg, Math.acos(Math.min(1, c)) * 180 / Math.PI);
          n++;
        }
      }
    });
  } finally { R.clearRoute = savedRoute; }
  check(n > 0 && worstDeg < 3, 'riding, her nose lies along the shaft', n + ' samples, worst ' + worstDeg.toFixed(1) + ' deg off');
})();

/* ---- 2. SHUT DOORS SEAL -------------------------------------------------- */
console.log('--- the bay doors, shut, leave no gap ---');
function rayTri(o, d, a, b, c) {
  const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], e2 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  const p = [d[1] * e2[2] - d[2] * e2[1], d[2] * e2[0] - d[0] * e2[2], d[0] * e2[1] - d[1] * e2[0]];
  const det = dot(e1, p);
  if (Math.abs(det) < 1e-14) return -1;
  const inv = 1 / det, s = [o[0] - a[0], o[1] - a[1], o[2] - a[2]];
  const u = dot(s, p) * inv;
  if (u < 0 || u > 1) return -1;
  const q = [s[1] * e1[2] - s[2] * e1[1], s[2] * e1[0] - s[0] * e1[2], s[0] * e1[1] - s[1] * e1[0]];
  const v = dot(d, q) * inv;
  if (v < 0 || u + v > 1) return -1;
  return dot(e2, q) * inv;
}
(function () {
  let openings = 0, rays = 0;
  const leaky = [], elsewhere = [];
  PLAIN.forEach(function (id) {
    const d = R.portDoors(id);
    if (!d || !d.apertures) return;
    d.apertures.forEach(function (ap, ai) {
      /* An opening whose own leaves hang somewhere else (refinery-s's hold
       * gate, half a radius along the wall from the berth it is given to)
       * has no door in it to seal; it is listed, not judged. */
      const own = d.leaves.filter(function (l) {
        if (l.car || l.field || l.inner || !l.berthMid) return false;
        if (l.berthMid[0] !== ap.mid[0] || l.berthMid[1] !== ap.mid[1] || l.berthMid[2] !== ap.mid[2]) return false;
        let sx = 0, sy = 0, k = 0;
        l.mesh.f.forEach(function (fc) { fc.forEach(function (q) { const v = l.mesh.v[q], dd = [v[0] - ap.mid[0], v[1] - ap.mid[1], v[2] - ap.mid[2]]; sx += dot(dd, ap.basis[0]); sy += dot(dd, ap.basis[1]); k++; }); });
        return k && Math.abs(sx / k) <= ap.hb[0] * 1.2 && Math.abs(sy / k) <= ap.hb[1] * 1.2;
      });
      if (!own.length) { elsewhere.push(id + ' #' + ai); return; }
      openings++;
      const n = ap.normal, reach = Math.max(ap.hb[0], ap.hb[1]) * 1.6 + 0.6;
      /* Leaves shut (the art's pose) and the frame, near this opening. */
      const tris = [];
      function take(m) {
        m.f.forEach(function (fc) {
          for (let j = 1; j + 1 < fc.length; j++) {
            const a = m.v[fc[0]], b = m.v[fc[j]], c = m.v[fc[j + 1]];
            const cx = (a[0] + b[0] + c[0]) / 3 - ap.mid[0], cy = (a[1] + b[1] + c[1]) / 3 - ap.mid[1], cz = (a[2] + b[2] + c[2]) / 3 - ap.mid[2];
            if (Math.abs(cx) > reach || Math.abs(cy) > reach || Math.abs(cz) > reach) continue;
            tris.push(a, b, c);
          }
        });
      }
      take(d.hull);
      d.leaves.forEach(function (l) { if (!l.car && !l.field) take(l.mesh); });
      const N = 15;
      let gaps = 0;
      for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
        const u = -0.98 + 1.96 * i / (N - 1), v = -0.98 + 1.96 * j / (N - 1);
        const o = [0, 1, 2].map(function (k) {
          return ap.mid[k] + n[k] * (ap.along - 0.01) + ap.basis[0][k] * u * ap.hb[0] + ap.basis[1][k] * v * ap.hb[1];
        });
        rays++;
        let hit = false;
        for (let q = 0; q < tris.length && !hit; q += 3) {
          const t = rayTri(o, n, tris[q], tris[q + 1], tris[q + 2]);
          if (t > 0 && t < 0.5) hit = true;
        }
        if (!hit) gaps++;
      }
      if (gaps) leaky.push(id + ' #' + ai + ' ' + gaps + '/' + (N * N));
    });
  });
  check(openings > 0, 'there are bay doors to close', openings + ' openings');
  check(!leaky.length, 'shut, the leaves and the frame cover every opening edge to edge',
        rays + ' casts' + (leaky.length ? ': open to space at ' + leaky.join(', ') : '') +
        (elsewhere.length ? '   (doors not in their opening, not judged: ' + elsewhere.join(', ') + ')' : ''));
})();

/* The ground sites (pads, runways, mountains), whose bays had the same fault
 * and two of their own: see THE GROUND SITES' DOORS below. */
const SITES = Object.keys(globalThis.PortLib || {}).filter(function (id) { return /-site-[sml]$/.test(id) && !HELD[id]; });

/* AND THE HOLE IS THE SIZE OF ITS DOORS (2026-12-31). Every ring's launch
 * hatch was cut 2.2 times as long as the doors that close it, because one
 * long face of its frame was taken for part of a door (render.js
 * framesToHull); skimmers were at 1.9 and the large yard at 3.5. The seals
 * then closed the false hole, so the check above was content. Measured
 * against the art's own boxes for the leaves. An opening is a little bigger
 * than they are by design (a lapped leaf travels past its frame, and a
 * field's doors are cut to the panel): up to 1.32. */
(function () {
  let openings = 0, worst = 0;
  const big = [];
  PLAIN.concat(SITES).forEach(function (id) {
    const d = R.portDoors(id);
    if (!d || !d.apertures) return;
    d.apertures.forEach(function (ap, ai) {
      const own = d.leaves.filter(function (l) {
        return l.box && !l.field && !l.inner && l.berthMid && l.berthMid.every(function (x, k) { return x === ap.mid[k]; });
      });
      if (!own.length) return;
      openings++;
      const reach = [0, 0];
      own.forEach(function (l) {
        for (let c = 0; c < 8; c++) {
          const p = [0, 1, 2].map(function (k) { return ((c >> k) & 1 ? l.box.max[k] : l.box.min[k]) - ap.mid[k]; });
          for (let x = 0; x < 2; x++) reach[x] = Math.max(reach[x], Math.abs(dot(p, ap.basis[x])));
        }
      });
      for (let x = 0; x < 2; x++) {
        const k = ap.hb[x] / reach[x];
        worst = Math.max(worst, k);
        if (k > 1.5) big.push(id + ' #' + ai + ' x' + k.toFixed(1));
      }
    });
  });
  check(openings > 0 && !big.length, 'no opening is cut far past the doors that close it',
        openings + ' openings, worst x' + worst.toFixed(2) + (big.length ? ': ' + big.join(', ') : ''));
})();

/* THE GROUND SITES' DOORS SHUT, AND OPEN CLEAR (2026-12-31). The art has them
 * standing open and the game took that for shut, so a small bay's doors
 * covered a fifth of its opening; and a door made from a field panel was
 * measured by somebody else's points, which put its opening at the wrong
 * depth. Cast through each opening where its doors are, shut and open. */
(function () {
  /* The leaves are told apart by a record the converter writes. A site
   * converted without it falls back to boxes that overlap. */
  const lost = [];
  SITES.forEach(function (id) {
    const e = globalThis.PortLib[id];
    e.anchors.gates.forEach(function (g) {
      if (/^leafGroup_berth/.test(g.node) && !(e.doorFaces && (e.doorFaces[g.node] || []).length)) lost.push(id + ' ' + g.node);
    });
  });
  check(SITES.length > 0 && !lost.length, 'every ground bay leaf has its faces written down', SITES.length + ' sites' + (lost.length ? ': ' + lost.slice(0, 4).join(', ') : ''));
})();
(function () {
  let bays = 0;
  const gaps = [], blocked = [];
  SITES.forEach(function (id) {
    R.portDoors(id).apertures.forEach(function (ap, ai) {
      const nl = Math.sqrt(dot(ap.normal, ap.normal)), hit = [0, 0];
      bays++;
      for (let i = 0; i < 9; i++) for (let j = 0; j < 9; j++) for (let open = 0; open < 2; open++) {
        const at = function (w) {
          return [0, 1, 2].map(function (k) {
            return ap.mid[k] + ap.normal[k] / nl * (ap.along + w) + ap.basis[0][k] * ap.hb[0] * ((i - 4) * 0.23 + 0.003) + ap.basis[1][k] * ap.hb[1] * ((j - 4) * 0.23 + 0.005);
          });
        };
        if (R.leafHit(id, at(-0.03), at(0.03), { open: open, berthMid: ap.mid })) hit[open]++;
      }
      if (hit[0] < 81) gaps.push(id + ' #' + ai + ' ' + hit[0] + '/81');
      if (hit[1]) blocked.push(id + ' #' + ai + ' ' + hit[1] + '/81');
    });
  });
  check(bays > 0 && !gaps.length, 'every ground bay is closed by its doors', bays + ' bays' + (gaps.length ? ': ' + gaps.slice(0, 6).join(', ') : ''));
  check(!blocked.length, 'and open, they are out of the way', blocked.slice(0, 6).join(', '));
})();

/* ---- 3. THE TANKS ARE PLATE -------------------------------------------- */
console.log('--- the tank farm\'s cylinders are dressed ---');
(function () {
  let dressed = 0, same = 0, streamKept = 0;
  const SEEDS = ['kawartha', 'mirven', 'halden', 'oruun', 'ashford', 'driftwood'];
  SEEDS.forEach(function (seed) {
    const a = new RNG('outworks|' + seed), b = new RNG('outworks|' + seed), shadow = new RNG('outworks|' + seed);
    const m1 = R.outworkPart('tanks', a), m2 = R.outworkPart('tanks', b);
    /* What the old tank farm drew from the stream, in order: the count,
     * then one colour toss per tank. Nothing more may be drawn. */
    const nT = 3 + shadow.int(0, 2);
    for (let i = 0; i < nT; i++) shadow.chance(0.3);
    const bare = nT * 40 + 12 + 2 * 12;              // tubes, truss, two lamps at most
    if (m1.f.length > bare * 2) dressed++;
    if (JSON.stringify(m1) === JSON.stringify(m2)) same++;
    if (a.range(0, 1) === shadow.range(0, 1)) streamKept++;
  });
  check(dressed === SEEDS.length, 'each tank farm carries well over a bare tube\'s geometry', dressed + '/' + SEEDS.length);
  check(same === SEEDS.length, 'the same seed dresses its tanks the same way', same + '/' + SEEDS.length);
  check(streamKept === SEEDS.length, 'the outwork stream is drawn exactly as before, so no layout moves', streamKept + '/' + SEEDS.length);
})();

/* ---- 4. THE TANKS ARE WORN AND MARKED (2026-12-19) --------------------- *
 * Astra: "giving the tanks some grime and other markings". Held here:
 *   - every colour an outwork carries is one gl.js can read. The 1.7.2
 *     dressing's caps, seams and hatch came out 'rgb(NaN,NaN,5)' because a
 *     second shadeHex further down the file replaced the first, and gl.js
 *     drew them in its fallback grey;
 *   - each tank's shell is no longer one colour: it weathers face by face;
 *   - every farm carries a contents ring, and the hazardous ones a band of
 *     hazard gold and black;
 *   - the stencilled number stands proud of the face it is on, so nothing
 *     z-fights the shell.
 */
console.log('--- the tank farms are worn and marked ---');
(function () {
  /* Paint weathers with the tank, so the markings are found by what kind
   * of colour they are rather than by their exact hex. */
  function hsl(hex) {
    const n = parseInt(hex.slice(1), 16), r = (n >> 16 & 255) / 255, g = (n >> 8 & 255) / 255, b = (n & 255) / 255;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn;
    if (!d) return [0, 0, l];
    const sat = d / (1 - Math.abs(2 * l - 1));
    let h = mx === r ? ((g - b) / d) % 6 : (mx === g ? (b - r) / d + 2 : (r - g) / d + 4);
    return [(h * 60 + 360) % 360, sat, l];
  }
  const HEX = /^(!|~[0-9a-f])?#[0-9a-f]{6}$/;   // lit, glass at h/15, or plain
  const SEEDS = ['kawartha', 'mirven', 'halden', 'oruun', 'ashford', 'driftwood', 'beaverton', 'ironwake'];
  let readable = 0, worn = 0, ringed = 0, hazard = 0, proud = 0, stencils = 0;
  const bad = [];
  ['tanks', 'stack', 'solar', 'mast', 'scaffold', 'green'].forEach(function (kind) {
    SEEDS.forEach(function (seed) {
      const m = R.outworkPart(kind, new RNG('outworks|' + seed));
      const odd = m.c.filter(function (c) { return !HEX.test(String(c)); });
      if (!odd.length) readable++; else bad.push(kind + ' ' + seed + ': ' + odd[0]);
    });
  });
  check(readable === 6 * SEEDS.length, 'every outwork face carries a colour gl.js can read', readable + '/' + 6 * SEEDS.length +
        (bad.length ? '   e.g. ' + bad.slice(0, 2).join(', ') : ''));

  const R0 = 0.034, apo = R0 * Math.cos(Math.PI / 10);
  SEEDS.forEach(function (seed) {
    const m = R.outworkPart('tanks', new RNG('outworks|' + seed));
    /* The shell's own faces: the ones whose corners all lie on the tank's
     * radius about some tank's axis (the tanks stand 0.085 apart along x). */
    const shades = {};
    let gold = 0, black = 0, ring = 0;
    const H = 0.065, dz = 2 * H / 12;
    m.f.forEach(function (f, i) {
      const c = m.c[i];
      const onShell = f.every(function (vi) {
        const v = m.v[vi], cx = Math.round(v[0] / 0.0425) * 0.0425;
        return Math.abs(Math.hypot(v[0] - cx, v[1]) - R0) < 1e-9 && Math.abs(v[2]) < 0.0651;
      });
      if (onShell) {
        shades[c] = 1;
        const zc = f.reduce(function (a, vi) { return a + m.v[vi][2]; }, 0) / 3, q = hsl(c);
        /* The contents ring is the second slice from the outer end; the
         * hazard band the second and third from the inner one. */
        if (zc > H - 2 * dz && zc < H - dz && (q[1] > 0.3 || q[2] < 0.2)) ring++;
        if (zc > -H + dz && zc < -H + 3 * dz) {
          if (q[0] > 35 && q[0] < 62 && q[1] > 0.4) gold++;
          if (q[2] < 0.15) black++;
        }
      }
      if (c === '#1c1d1f') {
        stencils++;
        /* Every corner of a stroke at or beyond the face it is laid on. */
        const ok = f.every(function (vi) {
          const v = m.v[vi], cx = Math.round(v[0] / 0.0425) * 0.0425, x = v[0] - cx, y = v[1];
          const a = Math.atan2(y, x), k = Math.floor(((a / (2 * Math.PI)) * 10 + 10) % 10);
          const th = (k + 0.5) / 10 * 2 * Math.PI;
          return x * Math.cos(th) + y * Math.sin(th) >= apo + 1e-5;
        });
        if (ok) proud++;
      }
    });
    if (Object.keys(shades).length > 20) worn++;
    if (ring > 0) ringed++;
    if (gold > 0 && black > 0) hazard++;
  });
  check(worn === SEEDS.length, 'every farm\'s shells weather face by face, not one flat colour', worn + '/' + SEEDS.length);
  check(ringed === SEEDS.length, 'every farm carries its contents ring', ringed + '/' + SEEDS.length);
  check(hazard > 0, 'farms holding fuel or oxidiser carry hazard bands', hazard + '/' + SEEDS.length);
  check(stencils > 0 && proud === stencils, 'the stencilled numbers stand proud of the shell', proud + '/' + stencils + ' strokes');
})();

/* WHAT IS UNDER A GROUND PORT'S STREET IS LIT BY ITS BAYS when you look down
 * at it from above (2027-01-01, gl.js setBayLit): the sun lit one face and
 * left the back of the same door, and half the walls, black. No GL here, so
 * what is held is the wiring: the street's height reaches the renderer, the
 * shader is given it, and main.js always takes it off again, or the next
 * thing drawn would be lit as a cellar. What it looks like has to be looked
 * at. */
(function () {
  const fs = require('fs'), path = require('path');
  const src = function (f) { return fs.readFileSync(path.join(__dirname, '..', 'src', f), 'utf8'); };
  const got = [], had = globalThis.GLWorld;
  globalThis.GLWorld = { setBayLit: function (z) { got.push(z); } };
  try { R.setBayLit(-0.0076); R.setBayLit(null); } finally { globalThis.GLWorld = had; }
  check(got.length === 2 && got[0] === -0.0076 && got[1] === null, 'the street\'s height reaches the renderer, and comes off', JSON.stringify(got));
  const main = src('main.js'), gl = src('gl.js');
  const on = main.indexOf('Render.setBayLit(street)'), draw = main.indexOf('Render.drawStationModel(', on), off = main.indexOf('Render.setBayLit(null)', draw);
  check(on > 0 && draw > on && off > draw && off - on < 1500, 'set round the one port\'s own model and cleared after it', [on, draw, off].join(' '));
  check(/vLoc\.z < uBay\.x/.test(gl) && /'uBay'/.test(gl) && /uniform3f\(meshUni\.uBay/.test(gl), 'the shader is told where the street is, every mesh', '');
  /* The bays are under the street and something stands over it, at every
   * site: with either false the split by height would mean nothing. */
  const lift = Gen.bayGeometry({ radius: 1, shaftDepth: 1 }).lift;
  const odd = SITES.filter(function (id) {
    const z = R.portDoors(id).hull.v.map(function (v) { return v[2]; });
    return !(z.some(function (q) { return q > -lift; }) && globalThis.PortLib[id].anchors.berths.every(function (b) { return b.mid[2] < -lift; }));
  });
  check(SITES.length > 0 && odd.length === 0, 'every site has its berths under the street and its town over it', odd.join(', ') || SITES.length + ' sites');
})();

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
