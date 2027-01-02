/* pullin.test.js - nothing in her way, from wherever she asks to dock to her
 * berth (2027-01-02).
 *
 *     node test/pullin.test.js
 *
 * Astra's playtest: at ring stations there is a wall the ship goes through on
 * docking. There were two.
 *   1. The procedural hall, drawn through the middle of every station whose
 *      model names no `interior`: across the docking shaft at every ring.
 *   2. The pull-in. Taken by hand from behind, she was drawn through the rim
 *      (Sim pullClear). And a tow put her down in the middle of the station
 *      and brought her out through it.
 */
'use strict';
const drawn = [];
globalThis.GLWorld = { available: true, queueMesh: function (c, f, m) { drawn.push(m); return true; } };
['vec3', 'rng', 'slipspace', 'kepler', 'mining', 'economy', 'generate', 'galaxy', 'sim', 'combat', 'hulls', 'ports', 'render']
  .forEach(function (m) { require('../src/' + m + '.js'); });
const R = globalThis.Render, Gen = globalThis.Gen, Sim = globalThis.Sim, V = globalThis.V;
let pass = 0, fail = 0;
function check(name, ok, detail) { if (ok) pass++; else fail++; console.log('  ' + (ok ? 'ok  ' : 'FAIL') + ' ' + name + (detail !== undefined ? '   ' + detail : '')); }

console.log('--- the old hall ---');
const wrong = []; let own = 0;
Object.keys(globalThis.PortLib).forEach(function (role) {
  const lib = R.libPort(role);
  if (!lib || !lib.shell || !lib.shell.f.length) return;
  drawn.length = 0;
  const did = R.drawStationInterior(null, {}, {}, 1, null, role, null);
  if (lib.interior && lib.interior.f.length) { if (did && drawn.length === 1) own++; else wrong.push(role + ' lost its own'); }
  else if (did || drawn.length) wrong.push(role);
});
check('a modelled station has its own rooms drawn and no others', own > 20 && !wrong.length, own + ' with an inside; wrong: ' + wrong.slice(0, 6).join(' '));
drawn.length = 0;
check('and one with no model still has the hall', R.drawStationInterior(null, {}, {}, 1, null, 'no-such-role', null) === true && drawn.length === 1);

console.log('--- the pull-in ---');
/* A place in the port's own frame, in radii, and back. */
function middle(p, sys, t) {
  const b = Sim.berthState(p, sys, t, 0), o = b.off, r = p.radius, B = b.basis;
  return { B: B, at: V.sub(b.pos, V.add(V.add(V.scale(B.east, o.x * r), V.scale(B.north, o.y * r)), V.scale(B.up, (o.z || 0) * r))) };
}
function shipAt(p, sys, d) {
  const m = middle(p, sys, 0), r = p.radius;
  const s = { id: 'me', hullId: 'wren', mass: 1, vel: V.zero(), fwd: V.scale(m.B.up, -1), up: m.B.north, right: m.B.east, cleared: {},
              pos: V.add(m.at, V.add(V.add(V.scale(m.B.east, d[0] * r), V.scale(m.B.north, d[1] * r)), V.scale(m.B.up, d[2] * r))) };
  s.cleared[p.id] = true;
  return s;
}
/* Flown, and the first thing she touches, as wide as she is. */
function flown(s, p, sys, role) {
  const lead = s.arrival.lead, r = p.radius, w = 0.011 / r, N = 100;
  let was = null;
  for (let i = 0; i < N; i++) {
    const t = lead * i / N, q = Sim.stepArrival(s, sys, t);
    if (!q) return 'let go of';
    const m = middle(p, sys, t), d = V.sub(q.pos, m.at), at = [V.dot(d, m.B.east) / r, V.dot(d, m.B.north) / r, V.dot(d, m.B.up) / r];
    if (was) for (const o of [[0, 0, 0], [w, 0, 0], [-w, 0, 0], [0, w, 0], [0, -w, 0], [0, 0, w], [0, 0, -w]]) {
      if (R.portSegmentHit(role, was.map(function (x, k) { return x + o[k]; }), at.map(function (x, k) { return x + o[k]; }), { open: 0, inner: 0 })) {
        return at.map(function (x) { return x.toFixed(2); }).join(', ');
      }
    }
    was = at;
  }
  return null;
}
const seen = {}, hit = [], towed = [];
let ways = 0, round = 0, tows = 0;
['kawartha', 'georgian', 'nipissing', 'beaverton'].forEach(function (seed) {
  const sys = Gen.generateSystem(seed);
  sys.ports.forEach(function (p) {
    const role = R.portModelFor(p);
    if (!role || seen[role] || p.surface || p.seaPlatform || !p.docking || !/^(ring|cradle|yard|spine)/.test(role)) return;
    seen[role] = 1;
    for (let k = 0; k < 60; k++) {
      const y = 1 - 2 * (k + 0.5) / 60, a = k * 2.399963, h = Math.sqrt(1 - y * y), far = 1.5 + (k * 7 % 10) / 10;
      const s = shipAt(p, sys, [h * Math.cos(a) * far, h * Math.sin(a) * far, y * far]);
      if (!Sim.beginArrival(s, p, sys, 0)) continue;
      ways++; if (s.arrival.via) round++;
      const at = flown(s, p, sys, role);
      if (at) hit.push(role + ' from side ' + k + ' at ' + at);
    }
    /* Under tow: where it hands her over is outside, and the rest is clear. */
    const s = shipAt(p, sys, [0, 0, 5]);
    Sim.beginTow(s, p, sys, 0);
    if (s.tow) {
      const T = s.tow.dur; s.tow.at -= T;
      tows++; Sim.stepTow(s, sys, 0);
      const at = s.arrival ? flown(s, p, sys, role) : 'no ride';
      if (at) towed.push(role + ' at ' + at);
    }
  });
});
console.log('  ' + Object.keys(seen).length + ' designs, ' + ways + ' ways in, ' + round + ' of them round the station, ' + tows + ' tows');
check('rings are among them', Object.keys(seen).filter(function (r) { return /^ring/.test(r); }).length >= 3);
check('from any side, she is not drawn through a wall', ways > 400 && !hit.length, hit.slice(0, 5).join('; '));
check('nor after a tow', tows > 5 && !towed.length, towed.slice(0, 5).join('; '));

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
