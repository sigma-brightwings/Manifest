/* setdown.test.js - the clamps wait until she has set down in the outline.
 *
 *     node test/setdown.test.js
 *
 * Astra's design, 2026-12-26: the clamps close once the ship has set down
 * inside the highlighted area, and that holds for a pilot who has interrupted
 * the auto-dock as well.
 *
 * They used to close on a ship whose middle came within 40 m of where it would
 * stand. Measured over 144 approaches flown to the outline, all of them were
 * taken out of the air. And with the clamps waiting, something has to hold her
 * up: the station's walls are felt by her middle, so a ship set down beside the
 * outline sank into the deck by up to half her height (Sim.deckRest).
 *
 * The auto-dock interrupted, in the whole game, is setdownplay.test.js.
 */
'use strict';
['vec3', 'rng', 'slipspace', 'kepler', 'mining', 'economy', 'generate', 'galaxy', 'sim', 'combat', 'hulls']
  .forEach(function (m) { require('../src/' + m + '.js'); });
require('../src/ports.js');
require('../src/render.js');
const R = globalThis.Render, Gen = globalThis.Gen, Sim = globalThis.Sim, V = globalThis.V, Combat = globalThis.Combat;

let pass = 0, fail = 0;
function check(name, ok, info) {
  if (ok) pass++; else fail++;
  console.log((ok ? '  ok   ' : '  FAIL ') + name + (info !== undefined && info !== '' ? '   ' + info : ''));
}
function bad(list) { return list.length ? list.length + ': ' + list.slice(0, 6).join(', ') : ''; }

const seen = {}, places = [];
['kawartha', 'beaverton', 'driftwood', 'heartbeat'].forEach(function (seed) {
  const sys = Gen.generateSystem(seed);
  sys.ports.forEach(function (p) {
    if (p.surface || p.seaPlatform || !p.docking) return;
    const m = R.portModelFor(p);
    if (!m || seen[m] || m === 'carrier') return;
    seen[m] = 1; places.push({ sys: sys, p: p, m: m });
  });
});
const HULLS = ['talon', 'meridian', 'capital', 'carrier'];

/* A ship over the outline: `along`, `side` and `low` in km as clampState has
 * them, tipped nose up by `pitch`. */
const DT = 0.1;
function deckAt(q, t, loc) {
  const b = Sim.portBasis(q.p, q.sys, t);
  return V.addScaled(V.addScaled(V.addScaled(b.entrance.pos, b.east, loc.x), b.north, loc.y), b.up, loc.z);
}
function local(q, t, pos) {
  const b = Sim.portBasis(q.p, q.sys, t), d = V.sub(pos, b.entrance.pos);
  return { x: V.dot(d, b.east), y: V.dot(d, b.north), z: V.dot(d, b.up) };
}
/* How the deck moves at a place on it. */
function deckVel(q, t, pos) {
  const l = local(q, t, pos);
  return V.sub(deckAt(q, t + 0.5, l), deckAt(q, t - 0.5, l));
}
function put(q, id, at, pitch) {
  const h = Combat.HULLS[id], b = Sim.portBasis(q.p, q.sys, 0);
  const s = { hullId: id, cls: h.cls, dryMass: h.dryMass, fuel: 30, fuelCap: 37, thrusterFuel: 100, hull: 100, hullMax: 100, hullHp: 100,
              pos: V.zero(), vel: V.zero(), thrust: V.zero(), angRate: { pitch: 0, yaw: 0, roll: 0 }, gear: true, cleared: {} };
  s.cleared[q.p.id] = true;
  const m = Sim.landingMark(s, q.p);
  if (!m) return null;
  const a = m.a, c = Math.cos(a), n = Math.sin(a), P = pitch || 0;
  const flat = V.addScaled(V.scale(b.east, c), b.north, n);
  s.fwd = V.addScaled(V.scale(flat, Math.cos(P)), b.up, Math.sin(P));
  s.up = V.addScaled(V.scale(b.up, Math.cos(P)), flat, -Math.sin(P));
  s.right = V.addScaled(V.scale(b.east, n), b.north, -c);
  s.pos = b.entrance.pos;
  const drop = Sim.clampState(s, q.p, q.sys, 0).drop, r = q.p.radius, D = m.deck;
  s.pos = deckAt(q, 0, { x: D.x * r + c * at.along + n * at.side, y: D.y * r + n * at.along - c * at.side, z: D.z * r + drop + at.low });
  s.vel = deckVel(q, 0, s.pos);
  s.mark = m;
  return s;
}
/* Flown for `secs`, or until the station has her. `v` is her speed over the
 * deck in m/s, kept up as a pilot would; null leaves her to it. */
function fly(q, s, secs, v) {
  const b = Sim.portBasis(q.p, q.sys, 0), m = s.mark;
  let t = s.t || 0, least = Infinity;
  for (const end = t + secs; t < end && !s.docked && !s.arrival && !s.crashed;) {
    if (v) {
      const k = Sim.portBasis(q.p, q.sys, t), c = Math.cos(m.a), n = Math.sin(m.a);
      s.vel = V.addScaled(V.addScaled(V.addScaled(deckVel(q, t, s.pos), k.east, (c * v[0] + n * v[1]) / 1e3), k.north, (n * v[0] - c * v[1]) / 1e3), k.up, v[2] / 1e3);
    }
    const was = Sim.clampState(s, q.p, q.sys, t);
    if (was) { s.last = was; least = Math.min(least, was.low); }
    t = Sim.advanceShip(s, q.sys, t, DT).t;
  }
  s.t = t; s.least = least;
  return s;
}
function taken(s) { return !!(s.docked || s.arrival); }

console.log('--- the clamps wait for the deck ---');
const early = [], missed = [], air = [], beside = [], sunk = [], onIn = [], corner = [], levelled = [], slant = [], belly = [], under = [], turned = [], rising = [];
let n = 0, most = 0, aside = 0, shafts = 0;
places.forEach(function (q) {
  HULLS.forEach(function (id) {
    const tag = q.m + ' ' + id;
    let s = put(q, id, { along: 0, side: 0, low: 0.02 });
    if (!s) return;
    n++;
    const hl = s.mark.l / 2, hw = s.mark.w / 2;
    /* Straight down at 2 m/s, near a corner of the outline. */
    s = fly(q, put(q, id, { along: hl * 0.8, side: -hw * 0.8, low: 0.02 }), 20, [0, 0, -2]);
    if (!taken(s)) missed.push(tag);
    else { most = Math.max(most, s.last.low * 1e3); if (s.last.low > 0.0008) early.push(tag + ' ' + (s.last.low * 1e3).toFixed(1) + ' m'); }
    if (s.hullHp !== 100) missed.push(tag + ' hurt');
    /* Holding 3 m over the middle of it. */
    if (taken(fly(q, put(q, id, { along: 0, side: 0, low: 0.003 }), 5, [0, 0, 0]))) air.push(tag);
    /* Down outside it, past the end or the side that has the deck. */
    let out = null;
    const round = [];
    [0.012, 0.025, 0.05, 0.09].forEach(function (w) { round.push([hl + w, 0], [-hl - w, 0], [0, hw + w], [0, -hw - w]); });
    round.forEach(function (o) {
      if (out) return;
      const c = put(q, id, { along: o[0], side: o[1], low: 0.003 });
      const l = local(q, 0, c.pos), r = q.p.radius, a = [l.x / r, l.y / r, l.z / r], d = Sim.clampState(c, q.p, q.sys, 0).drop;
      /* A floor, not the edge of one: under her middle and 4 m each way. */
      const lows = [[0, 0], [4, 0], [-4, 0], [0, 4], [0, -4]].map(function (e) {
        const tops = R.floorsAt(q.m, c.mark.deck, 0.4 / r, a[0] + e[0] / 1e3 / r, a[1] + e[1] / 1e3 / r);
        return tops.map(function (z) { return (z - a[2]) * r + d; }).filter(function (z) { return z < 0.02; }).sort(function (u, v) { return v - u; })[0];
      });
      const flat = lows.every(function (z) { return z > -0.006 && z < 0.001 && Math.abs(z - lows[0]) < 0.001; });
      if (flat) c.floor = lows[0];
      if (flat) out = { s: c, o: o };
    });
    if (out) {
      aside++;
      s = fly(q, out.s, 5, [0, 0, -2]);
      const l0 = Sim.clampState(s, q.p, q.sys, s.t);
      if (taken(s) || !s.deckRest || s.deckRest.why !== 'outside') beside.push(tag);
      fly(q, s, 10);
      const l1 = Sim.clampState(s, q.p, q.sys, s.t);
      if (taken(s) || Math.abs(l1.low - l0.low) > 0.0015 || Math.abs(l1.low - 0.003 - s.floor) > 0.002) sunk.push(tag + ' ' + (l1.low * 1e3).toFixed(1));
      /* Slid across on to it. */
      const go = [-Math.sign(out.o[0]) * 4, -Math.sign(out.o[1]) * 4, -0.2];
      if (!taken(fly(q, s, 30, go))) onIn.push(tag);
    }
    /* On a corner, 35 degrees nose up; then level. */
    s = fly(q, put(q, id, { along: 0, side: 0, low: 0.003 }, 35 * Math.PI / 180), 5, [0, 0, -2]);
    if (taken(s) || !s.deckRest || s.deckRest.why !== 'tilt' || Math.abs(Sim.clampState(s, q.p, q.sys, s.t).low) > 0.002) corner.push(tag);
    const b = Sim.portBasis(q.p, q.sys, s.t);
    s.fwd = V.addScaled(V.scale(b.east, Math.cos(s.mark.a)), b.north, Math.sin(s.mark.a)); s.up = V.clone(b.up);
    if (!taken(fly(q, s, 30, [0, 0, -8]))) levelled.push(tag);
    /* Coming in at a slant, more along than down. */
    s = fly(q, put(q, id, { along: -hl * 0.7 - 0.0, side: 0, low: 0.004 }), 12, [Math.min(3, hl * 1.2e3 / 4), 0, -1]);
    if (!taken(s)) slant.push(tag + ' ' + (Sim.clampState(s, q.p, q.sys, s.t).low * 1e3).toFixed(1));
    /* Gear up: taken, and charged for a hard one as ever. */
    s = put(q, id, { along: 0, side: 0, low: 0.01 }); s.gear = false; fly(q, s, 5, [0, 0, -30]);
    const g = put(q, id, { along: 0, side: 0, low: 0.01 }); fly(q, g, 5, [0, 0, -30]);
    if (!(taken(s) || s.crashed) || !taken(g) || !(s.hullHp < g.hullHp) || !(g.hullHp < 100)) belly.push(tag);
    /* Under the deck is not down on it. */
    if (Sim.clampState(put(q, id, { along: 0, side: 0, low: -s.last.drop - 0.004 }), q.p, q.sys, 0).takes) under.push(tag);
    /* Nor is coming up through it: down the open shaft of a lift with no
     * clearance, then cleared and climbing. Let through, and taken once she is
     * over it and sets down. */
    if (s.mark.lift && id === 'talon') {
      s = put(q, id, { along: 0, side: 0, low: 0.01 }); s.cleared = {};
      fly(q, s, 8, [0, 0, -4]);
      const sunkTo = local(q, s.t, s.pos), top = q.p.radius * s.mark.deck.z;
      s.cleared[q.p.id] = true;
      const at = Sim.clampState(s, q.p, q.sys, s.t);
      /* (Or thrown clear by a wall on the way down, which is not this.) */
      if (at.why === 'under' && at.inside && !s.crashed && sunkTo.z > top - 0.06) {
        shafts++;
        for (let k = 0; k < 40 && !taken(s) && !(Sim.clampState(s, q.p, q.sys, s.t).low > 0.004); k++) fly(q, s, 0.5, [0, 0, 4]);
        const c = Sim.clampState(s, q.p, q.sys, s.t);
        if (taken(s) || !(c.low > 0)) rising.push(tag + ' ' + (taken(s) ? 'taken at ' + (s.last.low * 1e3).toFixed(1) : 'stuck at ' + (c.low * 1e3).toFixed(1)));
        else if (!taken(fly(q, s, 10, [0, 0, -2])) || s.last.low < -0.002) rising.push(tag + ' then not down, ' + (Sim.clampState(s, q.p, q.sys, s.t).low * 1e3).toFixed(1) + ' ' + Sim.clampState(s, q.p, q.sys, s.t).why);
      }
    }
    /* Sideways on. */
    s = put(q, id, { along: 0, side: 0, low: 0.003 });
    const f = s.fwd; s.fwd = s.right; s.right = V.scale(f, -1);
    if (!taken(fly(q, s, 5, [0, 0, -2]))) turned.push(tag);
  });
});
check('designs and hulls enough to mean something', places.length >= 10 && n >= 40, places.length + ' designs, ' + n + ' outlines');
check('set down inside the outline, she is taken, unhurt', !missed.length, bad(missed));
check('and not before her feet are on the deck', !early.length, 'at most ' + most.toFixed(2) + ' m up' + (early.length ? '; ' + bad(early) : ''));
check('hovering 3 m over it, she is not', !air.length, bad(air));
check('down beside it, she is not, and why is said', aside > 15 && !beside.length, aside + ' decks beside' + (beside.length ? '; ' + bad(beside) : ''));
check('and stands on the deck there, not in it', !sunk.length, bad(sunk));
check('slid across on to it, she is', !onIn.length, bad(onIn));
check('down on a corner, she is not', !corner.length, bad(corner));
check('and once level, she is', !levelled.length, bad(levelled));
check('coming in at a slant, she reaches the deck', !slant.length, bad(slant));
check('hard, and gear up, it costs what it did', !belly.length, bad(belly));
check('from under the deck, she is not', !under.length, bad(under));
check('nor coming up through it from the shaft below, until she sets down', shafts >= 6 && !rising.length, shafts + ' shafts' + (rising.length ? '; ' + bad(rising) : ''));
check('whichever way her nose points, she is', !turned.length, bad(turned));

console.log(fail ? '\n' + fail + ' FAILED, ' + pass + ' passed' : '\nall ' + pass + ' passed');
process.exit(fail ? 1 : 0);
