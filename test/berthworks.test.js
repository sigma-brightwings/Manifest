/* berthworks.test.js - what stands round a berth, by what the station does
 * (2027-01-02, src/berthworks.js, render.js berthWorks).
 *
 * Over a station of every orbital design in four systems: the works are
 * there, on the floor, in nobody's way and not in each other; and the ship
 * that uses the berth never touches them, in or out, whichever way she is
 * turned at each point of the way. standways.test.js asks the same of the
 * stands themselves.
 *
 *     node test/berthworks.test.js
 */
'use strict';
['vec3', 'rng', 'slipspace', 'kepler', 'mining', 'economy', 'generate', 'galaxy', 'sim', 'combat', 'hulls', 'ports', 'berthworks', 'render']
  .forEach(function (m) { require('../src/' + m + '.js'); });
const R = globalThis.Render, Gen = globalThis.Gen, Sim = globalThis.Sim, V = globalThis.V, BW = globalThis.BerthWorks;
let pass = 0, fail = 0;
function check(name, ok, detail) { if (ok) pass++; else fail++; console.log('  ' + (ok ? 'ok  ' : 'FAIL') + ' ' + name + (detail !== undefined ? '   ' + detail : '')); }
const HULLS = { C: { w: 0.020, h: 0.008, l: 0.030 }, M: { w: 0.041, h: 0.020, l: 0.070 }, L2: { w: 0.054, h: 0.025, l: 0.080 }, L: { w: 0.072, h: 0.069, l: 0.164 } };

const all = [], seen = {};
['kawartha', 'nipissing', 'georgian', 'huron'].forEach(function (seed) {
  const sys = Gen.generateSystem(seed);
  sys.ports.forEach(function (p) {
    const m = !p.surface && !p.seaPlatform && p.docking && R.portModelFor(p);
    if (m && BW.kindOf(m) && !seen[m]) { seen[m] = 1; all.push({ sys: sys, p: p, m: m }); }
  });
});
const kinds = {}, bare = [], overlap = [], struck = [], onStand = [], wrong = [];
let berths = 0, pieces = 0, rides = 0;
all.forEach(function (s) {
  const p = s.p, r = p.radius, n = Gen.bayGeometry(p).berths, K = r * 1000, W = [];
  kinds[BW.kindOf(s.m)] = 1;
  R.standsOf(p);
  for (let b = 0; b < n; b++) {
    const d = R.berthDressing(s.m, b, r), w = d && d.works, name = s.m + ' ' + (b + 1);
    berths++;
    if (!w) { bare.push(name); continue; }
    pieces += w.pieces.length;
    w.pieces.forEach(function (q, i) {
      if (q.what !== 'bridge' && !BW.SETS[BW.kindOf(s.m)].some(function (f) { return f.name === q.what; })) wrong.push(name + ' ' + q.what);
      if (q.what !== 'bridge') w.pieces.slice(i + 1).forEach(function (t) { if (t.what !== 'bridge' && q.box[0] < t.box[2] && q.box[2] > t.box[0] && q.box[1] < t.box[3] && q.box[3] > t.box[1]) overlap.push(name + ' ' + q.what + '/' + t.what); });
    });
    /* Every corner and every middle of every face, in the stand's metres. */
    const st = d.stand, P = [], lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
    w.f.forEach(function (t) {
      const A = w.v[t[0]], B = w.v[t[1]], C = w.v[t[2]];
      [[1, 0, 0], [0, 1, 0], [0, 0, 1], [1 / 3, 1 / 3, 1 / 3], [0.5, 0.5, 0], [0.5, 0, 0.5], [0, 0.5, 0.5]].forEach(function (k) { P.push([0, 1, 2].map(function (i) { return A[i] * k[0] + B[i] * k[1] + C[i] * k[2]; })); });
    });
    P.forEach(function (x) { for (let i = 0; i < 3; i++) { lo[i] = Math.min(lo[i], x[i]); hi[i] = Math.max(hi[i], x[i]); } });
    const F = new Float64Array(P.length * 3); P.forEach(function (x, i) { F[i * 3] = x[0]; F[i * 3 + 1] = x[1]; F[i * 3 + 2] = x[2]; });
    W[b] = { F: F, lo: lo, hi: hi };
    /* None of it over a plate a walker is on, but the bridge, and that high. */
    for (let b2 = 0; b2 < n; b2++) {
      const o = R.berthDressing(s.m, b2, r); if (!o || !o.stand) continue;
      const t = o.stand;
      if (P.some(function (x) { const e = [x[0] - t.o[0], x[1] - t.o[1]], c = (x[2] - t.o[2]) * K;
        return c > -3 && c < 25 && Math.abs(e[0] * t.f[0] + e[1] * t.f[1]) < t.a && Math.abs(e[0] * t.r[0] + e[1] * t.r[1]) < t.b; })) onStand.push(name + ' on ' + (b2 + 1));
    }
  }
  const bs0 = Sim.berthState(p, s.sys, 0, 0), B = bs0.basis, o = bs0.off;
  const O = V.sub(bs0.pos, V.add(V.add(V.scale(B.east, o.x * r), V.scale(B.north, o.y * r)), V.scale(B.up, (o.z || 0) * r)));
  for (let b = 0; b < n; b++) {
    if (!Sim.arrivalPath(p, b)) continue;
    const tot = Sim.arrivalTotal(p, b);
    (Gen.berthOffset(p, b).large ? ['L', 'L2'] : ['M', 'C']).forEach(function (hn) { [false, true].forEach(function (out) {
      const H = HULLS[hn], he = [H.l / 2 / r, H.w / 2 / r, H.h / 2 / r], reach = Math.hypot(H.l, H.w, H.h) / 2 / r;
      rides++;
      /* No step over 6 m with any works within 300 m of her: in half a second
       * she can go through a thing. */
      let was = null, dt = 0.5;
      for (let el = 0; el <= tot; el += dt) {
        const q = Sim.arrivalPose(p, s.sys, 0, b, el, out, H); if (!q) break;
        const d = V.sub(q.pos, O), v = was ? V.len(V.sub(d, was)) * 1000 / dt : 40;
        was = d;
        const at = [V.dot(d, B.east) / r, V.dot(d, B.north) / r, V.dot(d, B.up) / r];
        dt = W.some(function (w) { return w && [0, 1, 2].every(function (i) { return at[i] > w.lo[i] - 0.3 / r && at[i] < w.hi[i] + 0.3 / r; }); }) ? Math.max(0.03, Math.min(0.5, 6 / Math.max(v * 1.3, 1))) : 0.5;
        const ax = [q.fwd, q.right, q.up].map(function (a) { return [V.dot(a, B.east), V.dot(a, B.north), V.dot(a, B.up)]; });
        const cc = [V.dot(d, B.east) / r, V.dot(d, B.north) / r, V.dot(d, B.up) / r].map(function (x, i) { return x + ax[2][i] * he[2]; });
        for (let k = 0; k < n; k++) {
          const w = W[k]; if (!w || w.hit) continue;
          /* On a yard's carriage they go up and down with her. */
          if (k === b && R.berthDressing(s.m, b, r).rides) continue;
          if ([0, 1, 2].some(function (i) { return cc[i] < w.lo[i] - reach || cc[i] > w.hi[i] + reach; })) continue;
          const F = w.F, r2 = reach * reach;
          let hit = false;
          for (let j = 0; j < F.length && !hit; j += 3) {
            const x = F[j] - cc[0], y = F[j + 1] - cc[1], z = F[j + 2] - cc[2];
            if (x * x + y * y + z * z > r2) continue;
            hit = Math.abs(x * ax[0][0] + y * ax[0][1] + z * ax[0][2]) < he[0] && Math.abs(x * ax[1][0] + y * ax[1][1] + z * ax[1][2]) < he[1] && Math.abs(x * ax[2][0] + y * ax[2][1] + z * ax[2][2]) < he[2];
          }
          if (hit) {
            w.hit = true; struck.push(s.m + ' berth ' + (b + 1) + (out ? ' out' : ' in') + ' hull ' + hn + ' through the works of ' + (k + 1) + ' at ' + el.toFixed(1) + ' s');
          }
        }
      }
    }); });
  }
});
console.log('berthworks: ' + all.length + ' designs, ' + berths + ' berths, ' + pieces + ' pieces, ' + rides + ' rides');
check('all seven kinds of station are among them', Object.keys(kinds).length === 7, Object.keys(kinds).join(' '));
check('a berth has the works of its own kind of station', !wrong.length, wrong.slice(0, 5).join('; '));
/* A ring's heavy bay is the head of its lift, with nowhere to put any. */
check('and every berth has some but a ring\'s lift head', bare.every(function (b) { return /^ring/.test(b); }), bare.join(', '));
check('no piece is in another', !overlap.length, overlap.slice(0, 5).join('; '));
check('nothing stands on a stand, or under 25 m over one', !onStand.length, onStand.slice(0, 5).join('; '));
check('no ship touches any of it, in or out', rides > 100 && !struck.length, struck.slice(0, 6).join('; '));
console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
