/* sounder.test.js - the weather sounder (met data slice 2, 2026-11-22).
 *
 *     node test/sounder.test.js
 *
 * A climate is weather over a year, so the sounder records a world one
 * season at a time, and only the season that is happening. What this holds:
 *   - THE SEASONS ARE THE SUN'S: four quarters, solstice-based, quarter 0 the
 *     northern summer; a moon keeps its planet's year, not its own month;
 *   - THE THREE RUNGS: a radiometer, a sounder and a limb sounder array, one
 *     to a ship, in a utility slot, each dearer than the last; read from the
 *     slot map the yard fits them into;
 *   - THE CLIMATE MAP IS SEEDED DATA: the same world reads the same twice,
 *     and the rain belt walks toward the summer hemisphere between seasons;
 *   - RECORDING: a pass writes the season it is in and no other; nothing is
 *     recorded with no sounder, on an airless world, or out of reach - and
 *     the limb sounder reaches where the others cannot.
 */
global.window = global.window || global;
require('../src/vec3.js'); require('../src/rng.js'); require('../src/kepler.js'); require('../src/economy.js');
var Gen = require('../src/generate.js'); var Galaxy = require('../src/galaxy.js'); require('../src/rings.js');
var Sim = require('../src/sim.js'); var W = require('../src/weather.js');
var C = require('../src/combat.js'); var Sv = require('../src/survey.js');
var V = global.V;

var pass = 0, fail = 0;
function check(n, c, d) {
  if (c) { pass++; console.log('  ok   ' + n + (d ? '   ' + d : '')); }
  else { fail++; console.log('  FAIL  ' + n + (d ? '   ' + d : '')); }
}

var gal = Galaxy.build('kawartha');
var tilted = [], moonOf = null, airless = null, sysOf = {};
for (var s = 0; s < gal.stars.length && s < 60; s++) {
  var sy = Gen.generateSystem(gal.stars[s].seed, Galaxy.systemOpts(gal, gal.stars[s]));
  sy.bodies.forEach(function (b) {
    if (b.kind === 'star' || !b.orbit) return;
    sysOf[b.id + '@' + s] = sy;
    if (b.kind === 'planet' && W.climateOn(b) && W.obliquity(b, sy) > 0.3) tilted.push({ b: b, sy: sy });
    if (!moonOf && b.kind === 'moon' && b.parentBody && b.parentBody.kind === 'planet' &&
        W.obliquity(b.parentBody, sy) > 0.2) moonOf = { b: b, sy: sy };
    if (!airless && b.kind === 'planet' && !b.atmosphere) airless = { b: b, sy: sy };
  });
}
console.log('--- ' + tilted.length + ' tilted worlds with weather ---');
var w = tilted[0], body = w.b, sys = w.sy;

/* ---- 1. THE SEASONS --------------------------------------------------- */
console.log('--- the seasons ---');
check('four season names, the northern summer first',
      W.SEASON_NAMES.length === 4 && /northern summer/.test(W.SEASON_NAMES[0]));
var P = body.orbit.period, seen = {}, order = [], last = -1;
for (var k = 0; k < 256; k++) {
  var q = W.seasonOf(body, sys, k * P / 256);
  seen[q] = (seen[q] || 0) + 1;
  if (q !== last) { order.push(q); last = q; }
}
check('a year visits all four seasons', Object.keys(seen).length === 4, JSON.stringify(seen));
check('each season is about a quarter of the year',
      [0, 1, 2, 3].every(function (q2) { return seen[q2] > 256 * 0.18 && seen[q2] < 256 * 0.32; }));
var steps = 0;
for (var o = 1; o < order.length; o++) if (order[o] === (order[o - 1] + 1) % 4) steps++;
check('they come in order', steps === order.length - 1, order.join(','));
check('the year repeats', W.seasonOf(body, sys, 0.1 * P) === W.seasonOf(body, sys, 1.1 * P));
if (moonOf) {
  /* The moon tilts its own axis, so its quarter boundaries can sit a
   * little off its planet's - but its year IS the planet's year. */
  var m = moonOf.b, pp = m.parentBody, agree = 0, repeat = 0, Y = pp.orbit.period, mo = m.orbit.period;
  for (var j = 0; j < 32; j++) {
    var tj = (j + 0.5) * Y / 32;
    if (W.seasonOf(m, moonOf.sy, tj) === W.seasonOf(pp, moonOf.sy, tj)) agree++;
    if (W.seasonOf(m, moonOf.sy, tj) === W.seasonOf(m, moonOf.sy, tj + Y)) repeat++;
  }
  check('a moon\'s seasons follow its planet\'s', agree >= 28, agree + ' of 32 agree, ' + m.name + ' of ' + pp.name);
  check('and repeat on the planet\'s year', repeat >= 31, repeat + ' of 32');
  /* Within one of its own months a moon sees at most one change of season,
   * which it would not if the season ran on the month. */
  var flips = 0, prev = W.seasonOf(m, moonOf.sy, 0.3 * Y);
  for (var j2 = 1; j2 <= 16; j2++) {
    var cur = W.seasonOf(m, moonOf.sy, 0.3 * Y + j2 * mo / 16);
    if (cur !== prev) flips++;
    prev = cur;
  }
  check('not on its own month', mo < Y / 8 ? flips <= 1 : true, flips + ' changes in a month of ' + (mo / 86400).toFixed(1) + ' d');
} else check('found a moon of a tilted planet to test', false);

/* ---- 2. THE RUNGS ----------------------------------------------------- */
console.log('--- the three rungs ---');
var ids = ['metI', 'metII', 'metIII'], items = ids.map(function (id) { return C.EQUIPMENT[id]; });
check('all three exist', items.every(Boolean));
check('each is a sounder, for a utility slot, one to a ship', items.every(function (it) {
  return it && it.kind === 'sounder' && it.uniqueGroup === 'sounder' && /utility/.test(it.slot || it.slotType || 'utility');
}));
check('each is dearer than the last', items[1].price > items[0].price && items[2].price > items[1].price,
      items.map(function (it) { return it.price; }).join(' < '));
function shipWith(list) {
  var fit = {};
  list.forEach(function (id, k2) { fit['utility' + k2] = id; });
  /* Switched on and spun up (2026-12-12, Astra's playtest: the survey
   * instruments are off until switched on, Combat.setSurvey). What these
   * ships are for is what a RUNNING sounder records; the switch has its
   * own suite (surveyswitch.test.js). */
  return { hullId: 'talon', fit: fit, surveyOn: true, surveySpin: 1 };
}
check('sounderLevel reads nothing from an empty ship', C.sounderLevel(shipWith([])) === 0);
check('sounderLevel reads each rung from its slot',
      [1, 2, 3].every(function (g) { return C.sounderLevel(shipWith([ids[g - 1]])) === g; }));
check('a sounder is not a scanner or a gravimeter',
      C.surveyLevel(shipWith(['metIII'])) === 0 && C.gravLevel(shipWith(['metIII'])) === 0);
check('a gravimeter is not a sounder', C.sounderLevel(shipWith(['gravIV'])) === 0);

/* ---- 3. THE CLIMATE MAP ----------------------------------------------- */
console.log('--- the climate map ---');
check('a world with weather has a climate to record', Sv.metOn(body));
if (airless) check('an airless one has none', !Sv.metOn(airless.b), airless.b.name);
var m0 = Sv.climateMap(body, sys, 0), m2 = Sv.climateMap(body, sys, 2);
check('one cell per survey cell', m0.wet.length === Sv.LON_BINS * Sv.LAT_BINS && m0.stormy.length === m0.wet.length);
check('asked twice, the same map (cached)', Sv.climateMap(body, sys, 0) === m0);
var finite = true;
for (var c = 0; c < m0.wet.length; c += 37) if (!isFinite(m0.wet[c]) || m0.wet[c] < 0) finite = false;
check('rain is finite and never negative', finite);
/* The rain belt follows the sun: the band just north of the equator is
 * wetter in the northern summer than the southern, and the band just
 * south is the other way about. */
function band(map, la0, la1) {
  var a = 0, n = 0;
  for (var la = la0; la < la1; la++) for (var lo = 0; lo < Sv.LON_BINS; lo++) { a += map.wet[(la + 90) * Sv.LON_BINS + lo]; n++; }
  return a / n;
}
var nN0 = band(m0, 5, 25), nN2 = band(m2, 5, 25), sS0 = band(m0, -25, -5), sS2 = band(m2, -25, -5);
check('the rain belt walks north in the northern summer', nN0 > nN2, nN0.toFixed(3) + ' vs ' + nN2.toFixed(3));
check('and south in the southern summer', sS2 > sS0, sS2.toFixed(3) + ' vs ' + sS0.toFixed(3));
/* The middle latitudes have seasons too: the storm track rides poleward
 * in its hemisphere's summer (CL_BAND_FOLLOW). */
function stormPeak(map, lo, hi) {
  var best = -1e9, at = 0;
  for (var la = lo; la <= hi; la++) {
    var a = 0;
    for (var lo2 = 0; lo2 < Sv.LON_BINS; lo2++) a += map.stormy[(la + 90) * Sv.LON_BINS + lo2];
    if (a > best) { best = a; at = la; }
  }
  return at;
}
var pkN0 = stormPeak(m0, 35, 80), pkN2 = stormPeak(m2, 35, 80);
check('the northern storm track rides poleward in the northern summer', pkN0 > pkN2 + 3,
      pkN0 + ' vs ' + pkN2 + ' deg, tilt ' + (W.obliquity(body, sys) * 57.3).toFixed(0));
check('by no more than the tilt allows', pkN0 - pkN2 <= 2 * W.obliquity(body, sys) * 57.3 * W.K.CL_BAND_FOLLOW + 3);

/* ---- 4. RECORDING ----------------------------------------------------- */
console.log('--- recording ---');
/* A polar orbit at rR radii for `hours`, in the middle of `season`. */
function fly(fit, rR, season, hours) {
  var G = { here: { id: 'snd' }, surveys: {}, t: 0, ship: { hullId: 'talon', pos: null, vel: null, fit: fit, docked: null, landed: false, surveyOn: true, surveySpin: 1 } };
  var r = body.radius * rR, mu = 6.6743e-20 * body.mass, om = Math.sqrt(mu / (r * r * r));
  var fr = Sv.spinFrame(body, 0), n = fr.n, e1 = fr.e1;
  var e2 = { x: n.y * e1.z - n.z * e1.y, y: n.z * e1.x - n.x * e1.z, z: n.x * e1.y - n.y * e1.x };
  var inc = 86 * Math.PI / 180;
  var qv = { x: e2.x * Math.cos(inc) + n.x * Math.sin(inc), y: e2.y * Math.cos(inc) + n.y * Math.sin(inc), z: e2.z * Math.cos(inc) + n.z * Math.sin(inc) };
  var mid = null;
  for (var k3 = 0; k3 < 64 && mid === null; k3++) { var tt = k3 * P / 64; if (W.seasonOf(body, sys, tt) === season) mid = tt + P / 32; }
  var dt = 2 * Math.PI / om / 120, msgs = [];
  for (var t2 = mid; t2 < mid + hours * 3600; t2 += dt) {
    var bs = Sim.bodyState(body, sys, t2), a = om * (t2 - mid), cs = Math.cos(a), sn = Math.sin(a);
    G.ship.pos = V.add(bs.pos, { x: (e1.x * cs + qv.x * sn) * r, y: (e1.y * cs + qv.y * sn) * r, z: (e1.z * cs + qv.z * sn) * r });
    G.ship.vel = V.add(bs.vel, { x: (-e1.x * sn + qv.x * cs) * r * om, y: (-e1.y * sn + qv.y * cs) * r * om, z: (-e1.z * sn + qv.z * cs) * r * om });
    Sv.step(G, sys, t2, t2 === mid ? 0 : dt).forEach(function (mm) { if (/WEATHER/.test(mm)) msgs.push(mm); });
  }
  return { rec: G.surveys['snd:' + body.id] || {}, msgs: msgs };
}
var f2 = fly({ utility0: 'metII' }, 1.4, 2, 12);
check('a sounder records the season it flies in', (f2.rec.covW2 || 0) > 0.5, Math.round(100 * (f2.rec.covW2 || 0)) + '%');
check('and no other', !(f2.rec.covW0 > 0) && !(f2.rec.covW1 > 0) && !(f2.rec.covW3 > 0));
check('the union counts it', (f2.rec.covW || 0) >= (f2.rec.covW2 || 0) - 1e-9);
check('the grade is kept', f2.rec.gradeW === 2);
check('one season is a quarter of a year on record', Math.abs(Sv.metSpan(f2.rec) - 0.25 * f2.rec.covW2) < 0.02,
      Sv.metSpan(f2.rec).toFixed(3));
check('metSeasons names it', Sv.metSeasons(f2.rec, 0.01).length === 1 && Sv.metSeasons(f2.rec, 0.01)[0] === 2);
check('it says so, naming the season', f2.msgs.length > 0 && f2.msgs.some(function (mm) { return /southern summer/.test(mm); }),
      f2.msgs[0] || '-');
var f0 = fly({}, 1.4, 0, 3);
check('no sounder, no weather', !(f0.rec.covW > 0) && !f0.msgs.length);
var fLo = fly({ utility0: 'metI' }, 4.5, 0, 3), fHi = fly({ utility0: 'metIII' }, 4.5, 0, 3);
check('a radiometer cannot reach from 4.5 radii', !(fLo.rec.covW0 > 0));
check('a limb sounder can', (fHi.rec.covW0 || 0) > 0.05, Math.round(100 * (fHi.rec.covW0 || 0)) + '%');

console.log('');
console.log(pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
