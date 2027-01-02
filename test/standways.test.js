/* standways.test.js — no berth's stand in another ship's way.
 *
 *     node test/standways.test.js
 *
 * Astra, 2026-12-28: "berthing from inside stations broken - look for any pad
 * geometry which protrudes into the hallways between elevator and berths /
 * berths and main airlock ... the transfer corridors for ships."
 *
 * A stand is drawn, and is not in the station's triangles: nothing that
 * keeps a ride off the walls (Sim.railClears) asks about one, and since
 * 2026-12-21 every berth has its stand standing whether or not it is yours.
 * Measured then, over the stations of six systems: seven rides went through
 * another berth's stand at three designs. The lamp masts of a medium spine's
 * heavy stand, by the wide hulls bound for the berths behind it; a navy
 * cylinder's, by a wingtip coming round on the way out; and at a small yard
 * the corner of the plate itself, for eight seconds each way, by the heavy
 * hull lining up next door.
 *
 * Held here: every berth's ride, in and out, by each size of hull that is
 * sent to it, as a box from just over her gear to her full height, against
 * every OTHER berth's stand sampled to a metre and a half. The designs
 * it happened at are walked finely, the rest at half a second. And that the
 * cure is not to have taken the stands away: nearly every mast and number
 * board is still standing, and no plate is cut to less than six tenths.
 */
'use strict';
['vec3', 'rng', 'slipspace', 'kepler', 'mining', 'economy', 'generate', 'galaxy', 'sim', 'combat', 'hulls']
  .forEach(function (m) { require('../src/' + m + '.js'); });
require('../src/ports.js');
require('../src/render.js');
const R = globalThis.Render, Gen = globalThis.Gen, Sim = globalThis.Sim, V = globalThis.V;

let pass = 0, fail = 0;
function check(name, ok, detail) {
  if (ok) pass++; else fail++;
  console.log('  ' + (ok ? 'ok  ' : 'FAIL') + ' ' + name + (detail !== undefined ? '   ' + detail : ''));
}
/* km. The hulls a heavy berth is given, and an ordinary one. */
const HULLS = { S: { w: 0.012, h: 0.005, l: 0.025 }, C: { w: 0.020, h: 0.008, l: 0.030 }, M: { w: 0.041, h: 0.020, l: 0.070 },
                L2: { w: 0.054, h: 0.025, l: 0.080 }, L: { w: 0.072, h: 0.069, l: 0.164 } };
const GEAR = 0.0004;             // km: her box starts this far over the rail, which is at her gear
/* The third was the medium navy cylinder, which no port is now (2027-01-01). */
const WAS = { 'spine-m': 1, 'yard-s': 1 };

const all = [], seen = {};
['kawartha', 'beaverton', 'driftwood', 'heartbeat', 'manifest', 'halden'].forEach(function (seed) {
  const sys = Gen.generateSystem(seed);
  sys.ports.forEach(function (p) {
    if (p.surface || p.seaPlatform || !p.docking) return;
    const m = R.portModelFor(p);
    if (!m || !globalThis.PortLib[m] || seen[m]) return;
    seen[m] = 1; all.push({ sys: sys, p: p, m: m });
  });
});

/* A stand's faces as points no further apart than `step` metres. */
function samples(dm, r, step) {
  const out = [];
  for (let i = 0; i < dm.f.length; i++) {
    const t = dm.f[i], A = dm.v[t[0]], B = dm.v[t[1]], C = dm.v[t[2]];
    if (!A || !B || !C) continue;
    const len = Math.max(Math.hypot(B[0] - A[0], B[1] - A[1], B[2] - A[2]), Math.hypot(C[0] - A[0], C[1] - A[1], C[2] - A[2])) * r * 1000;
    const N = Math.min(40, Math.max(1, Math.ceil(len / step)));
    for (let u = 0; u <= N; u++) for (let w = 0; w <= N - u; w++) {
      const s = u / N, q = w / N, k = 1 - s - q;
      out.push([A[0] * k + B[0] * s + C[0] * q, A[1] * k + B[1] * s + C[1] * q, A[2] * k + B[2] * s + C[2] * q]);
    }
  }
  return out;
}

const hits = [];
let rides = 0, masts = 0, mastsOf = 0, boards = 0, stands = 0, thin = [];
all.forEach(function (s) {
  const p = s.p, r = p.radius, n = Gen.bayGeometry(p).berths;
  R.standsOf(p);
  const dress = [];
  for (let k = 0; k < n; k++) {
    const dm = R.berthDressing(s.m, k, r);
    if (!dm || !dm.stand || !dm.f || typeof dm.f[0] !== 'object') continue;
    const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
    dm.v.forEach(function (x) { for (let i = 0; i < 3; i++) { lo[i] = Math.min(lo[i], x[i]); hi[i] = Math.max(hi[i], x[i]); } });
    dress[k] = { dm: dm, P: samples(dm, r, 1.5), lo: lo, hi: hi };
    stands++; masts += dm.masts || 0; mastsOf += 4; if (dm.board) boards++;
    /* 55 by 35 m to a side is the whole plate; a level pad's or a throat's is smaller for its own reasons. */
    if (dm.stand.b * r * 1000 < 0.6 * 35 - 0.01 && dm.stand.a * r * 1000 > 40) thin.push(s.m + ' ' + (k + 1));
  }
  const bs0 = Sim.berthState(p, s.sys, 0, 0), B = bs0.basis, o = bs0.off;
  const O = V.sub(bs0.pos, V.add(V.add(V.scale(B.east, o.x * r), V.scale(B.north, o.y * r)), V.scale(B.up, (o.z || 0) * r)));
  const dt = WAS[s.m] ? 0.1 : 0.5;
  for (let b = 0; b < n; b++) {
    const path = Sim.arrivalPath(p, b);
    if (!path) continue;
    const tot = Sim.arrivalTotal(p, b);
    (Gen.berthOffset(p, b).large ? ['L', 'L2', 'M', 'C'] : ['S', 'C', 'M']).forEach(function (hn) {
      [false, true].forEach(function (out) {
        const H = HULLS[hn], hit = {};
        rides++;
        for (let el = 0; el <= tot; el += dt) {
          const q = Sim.arrivalPose(p, s.sys, 0, b, el, out, H);
          if (!q) break;
          const d = V.sub(q.pos, O), c = [V.dot(d, B.east) / r, V.dot(d, B.north) / r, V.dot(d, B.up) / r];
          const ax = [q.fwd, q.right, q.up].map(function (a) { return [V.dot(a, B.east), V.dot(a, B.north), V.dot(a, B.up)]; });
          const he = [H.l / 2 / r, H.w / 2 / r, (H.h - GEAR) / 2 / r];
          const cc = [0, 1, 2].map(function (i) { return c[i] + ax[2][i] * (GEAR + (H.h - GEAR) / 2) / r; });
          const reach = Math.hypot(H.l, H.w, H.h) / r;
          for (let k = 0; k < n; k++) {
            const D = dress[k];
            if (!D || k === b || hit[k]) continue;
            /* Away for this ride, as drawn (Render standAway): over the car she rides, or on her own open doors. */
            if (D.dm.overCar && path.car === D.dm.overCar) continue;
            if (typeof D.dm.onDoorsOf === 'number' && D.dm.onDoorsOf === b) continue;
            if (c[0] < D.lo[0] - reach || c[0] > D.hi[0] + reach || c[1] < D.lo[1] - reach || c[1] > D.hi[1] + reach ||
                c[2] < D.lo[2] - reach || c[2] > D.hi[2] + reach) continue;
            for (let i = 0; i < D.P.length; i++) {
              const x = D.P[i], e = [x[0] - cc[0], x[1] - cc[1], x[2] - cc[2]];
              if (Math.abs(e[0] * ax[0][0] + e[1] * ax[0][1] + e[2] * ax[0][2]) > he[0]) continue;
              if (Math.abs(e[0] * ax[1][0] + e[1] * ax[1][1] + e[2] * ax[1][2]) > he[1]) continue;
              if (Math.abs(e[0] * ax[2][0] + e[1] * ax[2][1] + e[2] * ax[2][2]) > he[2]) continue;
              hit[k] = true;
              hits.push(s.m + ' berth ' + (b + 1) + (out ? ' out' : ' in') + ', hull ' + hn + ', through the stand of berth ' + (k + 1) + ' at ' + el.toFixed(1) + ' s');
              break;
            }
          }
        }
      });
    });
  }
});

console.log('standways: ' + all.length + ' station designs, ' + rides + ' rides, ' + stands + ' stands');
check('the two designs it happened at that are still flown are among them', all.filter(function (s) { return WAS[s.m]; }).length === 2);
check('no ride goes through another berth\'s stand', rides > 200 && !hits.length, hits.slice(0, 8).join('; '));
check('and the masts are still standing nearly everywhere', masts >= 0.85 * mastsOf, masts + ' of ' + mastsOf);
check('and the number boards', boards >= 0.85 * stands, boards + ' of ' + stands);
check('no plate cut to less than six tenths', !thin.length, thin.join('; '));

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
