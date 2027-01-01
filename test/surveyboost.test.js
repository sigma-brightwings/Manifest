/* surveyboost.test.js - the survey power boost (2027-01-01).
 *
 *     node test/surveyboost.test.js
 *
 * The owner's decision: spare reactor power sent to the survey instruments
 * improves the survey's yield, by a chance proportional to the extra power,
 * and the yield is FASTER COVERAGE. Design note:
 * docs/superpowers/specs/2027-01-01-survey-power-boost-design.md.
 *
 * What this holds:
 *   - OFF IS TODAY'S COVERAGE, to the byte: the maps three worlds give on
 *     three orbits are pinned to digests taken from the code BEFORE the
 *     boost existed, so the plain path cannot drift;
 *   - THE CHANCE is proportional to the extra power over the instruments'
 *     own draw, and capped;
 *   - NOT A DICE ROLL: the same flight gives the same map, flown or warped;
 *     more power resolves a superset; the order ground is covered in does
 *     not matter;
 *   - WHAT IT RESOLVES IS REALLY BESIDE THE SWATH, across a pole and the
 *     date line, and never past the horizon;
 *   - THE FAMILIES: the ore classes stay one inside the other, the
 *     sounder's union stays a union;
 *   - POWER: the boost counts as used, the yard does not judge by it, and
 *     the figure the gun brown-out rule reads never goes below zero for it;
 *   - REFUSALS carry their reasons;
 *   - THE SAVE: round trip, an old save loads OFF, the version is still 6;
 *   - NOBODY ELSE: a ship with no setting, a fleet record, a stand-in
 *     Combat are all untouched;
 *   - THE SETTING REACHES THE MAP (after review): a ship set to HALF or ALL
 *     and flown through Survey.step with no chance stated - the game's own
 *     path - maps what that chance maps, within the horizon, from the
 *     world's own numbers, on the warped arc as well.
 */
global.window = global.window || global;
var path = require('path'), fs = require('fs'), crypto = require('crypto'), ROOT = path.join(__dirname, '..');
['vec3', 'rng', 'slipspace', 'kepler', 'economy', 'generate', 'rings', 'sim', 'combat', 'hulls',
 'construction', 'weather', 'survey', 'fleet'].forEach(function (m) { require(path.join(ROOT, 'src', m + '.js')); });
var Save = require(path.join(ROOT, 'src', 'save.js'));
var Galaxy = require(path.join(ROOT, 'src', 'galaxy.js'));
var V = global.V, Sim = global.Sim, C = global.Combat, Sv = global.Survey, Gen = global.Gen, Fleet = global.Fleet;

var pass = 0, fail = 0;
function check(n, c, d) {
  if (c) { pass++; console.log('  ok   ' + n + (d ? '   ' + d : '')); }
  else { fail++; console.log('  FAIL  ' + n + (d ? '   ' + d : '')); }
}
function shipOf(hullId, fits) {
  var sh = { hullId: hullId, cargo: {}, credits: 5000, fittings: [] };
  C.initShip(sh);
  Sim.refreshShip(sh);
  sh.pos = { x: 0, y: 0, z: 0 }; sh.vel = { x: 0, y: 0, z: 0 };
  sh.fwd = { x: 0, y: 0, z: 1 }; sh.up = { x: 0, y: 1, z: 0 }; sh.right = { x: 1, y: 0, z: 0 };
  (fits || []).forEach(function (id) {
    var q = C.canFit(sh, id);
    if (!q.ok) throw new Error('cannot fit ' + id + ' on ' + hullId + ': ' + q.why);
    sh.fit[q.key] = id;
  });
  return sh;
}
function running(sh) { C.setSurvey(sh, true); C.spinSurvey(sh, C.SURVEY_SPIN_S + 1); return sh; }
/* Guarded, so that before the boost exists this file fails check by check
 * and says which, not on the first missing function. */
function setBoost(sh, lvl) { return C.setSurveyBoost ? C.setSurveyBoost(sh, lvl) : { ok: false, why: 'Combat.setSurveyBoost is not there' }; }
function boostOf(sh) { return C.surveyBoost ? C.surveyBoost(sh) : { level: 0, spare: 0, sent: 0, would: 0, inst: 0, why: 'Combat.surveyBoost is not there' }; }

/* Worlds that TURN under the orbit (survey.test.js says why), from two
 * galaxies, so the pins are not one seed's accident. */
function turning(b) {
  return b.kind === 'planet' && b.type === 'rocky' && b.rotation && b.rotation.period && b.rotation.period < 3 * 86400;
}
var WORLDS = [];
[['kawartha', 2], ['manifest', 1]].forEach(function (gw) {
  var gal = Galaxy.build(gw[0]), n = 0;
  for (var s = 0; s < 80 && n < gw[1]; s++) {
    var sy = Gen.generateSystem(gal.stars[s].seed, Galaxy.systemOpts(gal, gal.stars[s]));
    var w0 = sy.bodies.filter(turning)[0];
    if (w0) { WORLDS.push({ sys: sy, w: w0, name: gw[0] + '/' + w0.name }); n++; }
  }
});

/* A circular orbit by closed form, stepped through Survey.step.
 * o: { incl (deg), orbits, per (steps an orbit), rMul, boostP, G } */
function fly(W, sh, o) {
  var world = W.w, sys = W.sys;
  var G = o.G || { here: { id: 'test' }, ship: sh, surveys: {} };
  var fr = Sv.spinFrame(world, 0), n = fr.n, e1 = fr.e1;
  var e2 = { x: n.y * e1.z - n.z * e1.y, y: n.z * e1.x - n.x * e1.z, z: n.x * e1.y - n.y * e1.x };
  var inc = (o.incl === undefined ? 90 : o.incl) * Math.PI / 180;
  var q = { x: e2.x * Math.cos(inc) + n.x * Math.sin(inc), y: e2.y * Math.cos(inc) + n.y * Math.sin(inc),
            z: e2.z * Math.cos(inc) + n.z * Math.sin(inc) };
  var r = world.radius * (o.rMul || 1.3), mu = 6.6743e-20 * world.mass, om = Math.sqrt(mu / (r * r * r));
  var P = 2 * Math.PI / om, steps = Math.round((o.orbits || 2) * (o.per || 120)), dt = P / (o.per || 120);
  var opts = typeof o.boostP === 'number' ? { boostP: o.boostP } : undefined;
  for (var i = 0; i <= steps; i++) {
    var t = i * dt, bs = Sim.bodyState(world, sys, t), c = Math.cos(om * t), sn = Math.sin(om * t);
    sh.pos = V.add(bs.pos, { x: (e1.x * c + q.x * sn) * r, y: (e1.y * c + q.y * sn) * r, z: (e1.z * c + q.z * sn) * r });
    sh.vel = V.add(bs.vel, { x: (-e1.x * sn + q.x * c) * r * om, y: (-e1.y * sn + q.y * c) * r * om, z: (-e1.z * sn + q.z * c) * r * om });
    Sv.step(G, sys, t, i === 0 ? 0 : dt, opts);
  }
  return { G: G, rec: G.surveys['test:' + world.id] || {} };
}
var CELL_FIELDS = ['cells', 'cellsF', 'cells2', 'cellsM', 'cellsW', 'cellsW0', 'cellsW1', 'cellsW2', 'cellsW3'];
function digest(rec) {
  var h = crypto.createHash('sha1');
  CELL_FIELDS.forEach(function (f) { h.update(f + ':' + (rec[f] || '') + ';'); });
  return h.digest('hex').slice(0, 12);
}
function unpack(s) {
  var a = new Uint8Array(Sv.NCELL);
  for (var i = 0; i < Sv.NCELL; i++) a[i] = (parseInt((s || '').charAt(i >> 2) || '0', 16) >> (i & 3)) & 1;
  return a;
}
function count(a) { var n = 0; for (var i = 0; i < a.length; i++) n += a[i]; return n; }
function subset(a, b) { for (var i = 0; i < a.length; i++) if (a[i] && !b[i]) return false; return true; }

/* ---- 1. OFF IS TODAY'S COVERAGE -------------------------------------- */
console.log('--- off, the map is what it was before the boost existed ---');
/* Taken on 2027-01-01 from the commit before the boost (a263bb6, plus the
 * design note), by this file's own fly(): a heavy tug with a survey scanner
 * and a magnetometer, two orbits at 1.3 R, 120 steps an orbit. If one of
 * these moves, the PLAIN path changed, and every career's next orbit maps
 * different ground than it did. */
var PINS = {
  'kawartha/Linethor V@0': 'd92ad48cdb2c', 'kawartha/Linethor V@60': '7b8a387ee947', 'kawartha/Linethor V@90': '9cd9bc3e4d1f',
  'kawartha/Noostis VII@0': 'd92ad48cdb2c', 'kawartha/Noostis VII@60': '05e5533d8f7a', 'kawartha/Noostis VII@90': '859263583a24',
  'manifest/Ishex V@0': 'd92ad48cdb2c', 'manifest/Ishex V@60': '866674d41d9e', 'manifest/Ishex V@90': 'afb7b942850b'
  /* (The three equatorial pins are one digest: two orbits at the equator
   * map the same band of any world that turns.) */
};
var INCLS = [0, 60, 90];
WORLDS.forEach(function (W) {
  INCLS.forEach(function (incl) {
    var sh = running(shipOf('heavytug', ['surveyscan', 'magnetometer']));
    var key = W.name + '@' + incl, d = digest(fly(W, sh, { incl: incl }).rec);
    check('OFF, ' + key + ' maps the pinned ground', d === PINS[key], d + (d === PINS[key] ? '' : ' (pinned ' + PINS[key] + ')'));
  });
});
/* The same with the setting present and OFF, and with the switch's
 * spare megawatts sitting there unused: still the pinned ground. */
(function () {
  var W = WORLDS[0], sh = running(shipOf('heavytug', ['surveyscan', 'magnetometer']));
  sh.surveyBoost = 0;
  check('the setting at OFF is the same as no setting', digest(fly(W, sh, { incl: 90 }).rec) === PINS[W.name + '@90']);
  var sh2 = running(shipOf('heavytug', ['surveyscan', 'magnetometer']));
  check('and a stated chance of 0 is no boost', digest(fly(W, sh2, { incl: 90, boostP: 0 }).rec) === PINS[W.name + '@90']);
})();

/* ---- 2. THE CHANCE ---------------------------------------------------- */
console.log('--- the chance: proportional to the extra power, and capped ---');
var K = Sv.BOOST_K, CAP = Sv.BOOST_CAP, chance = Sv.boostChance || function () { return NaN; };
check('K and CAP are numbers, the cap a real chance under 1', K > 0 && CAP > 0 && CAP < 1, 'K ' + K + ', CAP ' + CAP);
check('no extra power, no chance', chance(0, 6) === 0 && chance(-1, 6) === 0);
check('no instrument to send it to, no chance', chance(5, 0) === 0);
var small = CAP / K / 8;               // a ratio an eighth of the way to the cap
check('it is K times the extra power over the instruments\' draw', Math.abs(chance(small * 6, 6) - K * small) < 1e-12,
      chance(small * 6, 6));
check('twice the power, twice the chance', Math.abs(chance(2 * small * 6, 6) - 2 * chance(small * 6, 6)) < 1e-12);
check('the same power into half the instrument is twice the chance', Math.abs(chance(small * 6, 3) - 2 * chance(small * 6, 6)) < 1e-12);
check('and it stops at the cap however much is sent', chance(1e6, 0.8) === CAP && chance(CAP / K * 6, 6) <= CAP);

/* On a real ship: a Talon with the deep array has little to spare over a
 * 6 MW instrument - under the cap at ALL, so HALF is visibly half of it. */
var sump = running(shipOf('talon', ['deepsurvey']));
var fs0 = C.fitSummary(sump);
setBoost(sump, 2);
var bAll = boostOf(sump), pAll = Sv.boostOf ? Sv.boostOf(sump) : NaN;
setBoost(sump, 1);
var bHalf = boostOf(sump), pHalf = Sv.boostOf ? Sv.boostOf(sump) : NaN;
check('ALL sends the whole of the spare power', Math.abs(bAll.sent - fs0.powerFreeOn) < 1e-9 && bAll.sent > 0,
      bAll.sent + ' of ' + fs0.powerFreeOn + ' MW');
check('HALF sends half of it', Math.abs(bHalf.sent - fs0.powerFreeOn / 2) < 1e-9, bHalf.sent + ' MW');
check('the instrument figure is the array\'s own draw', Math.abs(bAll.inst - C.EQUIPMENT.deepsurvey.power) < 1e-9, bAll.inst + ' MW');
check('and the ship\'s chance is the formula on those figures',
      Math.abs(pAll - chance(bAll.sent, bAll.inst)) < 1e-12 && pAll > 0 && pAll < CAP, 'ALL ' + pAll);
check('HALF is half of ALL while neither is capped', Math.abs(pHalf - pAll / 2) < 1e-9, 'HALF ' + pHalf);
/* A gravimeter keeps no coverage: its draw is not in the denominator. */
var withGrav = running(shipOf('cutter', ['deepsurvey', 'gravIII']));
setBoost(withGrav, 2);
check('a gravimeter\'s draw is not counted against the boost', Math.abs(boostOf(withGrav).inst - C.EQUIPMENT.deepsurvey.power) < 1e-9,
      boostOf(withGrav).inst + ' MW of ' + C.fitSummary(withGrav).powerSurvey);

/* ---- 3. NOT A DICE ROLL ----------------------------------------------- */
console.log('--- the same flight gives the same map ---');
(function () {
  var W = WORLDS[1];
  function one(o) { return fly(W, running(shipOf('heavytug', ['surveyscan', 'magnetometer'])), o).rec; }
  var base = one({ incl: 90, orbits: 2 });
  var a = one({ incl: 90, orbits: 2, boostP: 0.5 }), b = one({ incl: 90, orbits: 2, boostP: 0.5 });
  check('boosted, it maps more than plain', a.cov > base.cov + 0.02, Math.round(base.cov * 100) + '% plain, ' + Math.round(a.cov * 100) + '% boosted');
  check('flown twice at 1x, the same cells both times', digest(a) === digest(b) && a.cells === b.cells && a.cellsM === b.cellsM, digest(a));
  check('everything the plain flight mapped, the boosted one mapped', subset(unpack(base.cells), unpack(a.cells)));
  var hi = one({ incl: 90, orbits: 2, boostP: 0.7 });
  check('same hash, moved threshold: more power resolves a superset', subset(unpack(a.cells), unpack(hi.cells)) && hi.cov > a.cov,
        Math.round(a.cov * 100) + '% at 0.5, ' + Math.round(hi.cov * 100) + '% at 0.7');
  /* Under warp: the two orbits in eight frames, and in one. */
  var w8 = one({ incl: 90, orbits: 2, per: 4, boostP: 0.5 }), w8b = one({ incl: 90, orbits: 2, per: 4, boostP: 0.5 });
  check('warped, the same flight gives the same cells too', w8.cells === w8b.cells && w8.cellsM === w8b.cellsM);
  /* The house tolerance for warp against flying (survey.test.js: 0.15),
   * because the plain swept set is itself only that close. */
  var plain8 = one({ incl: 90, orbits: 2, per: 4 });
  check('a warped boosted flight maps what a flown one maps', Math.abs(w8.cov - a.cov) < 0.15,
        'flown ' + a.cov.toFixed(3) + ', warped ' + w8.cov.toFixed(3));
  check('and the boost does not widen that gap', Math.abs(w8.cov - a.cov) <= Math.abs(plain8.cov - base.cov) + 0.02,
        'plain gap ' + Math.abs(plain8.cov - base.cov).toFixed(3) + ', boosted gap ' + Math.abs(w8.cov - a.cov).toFixed(3));
  /* The magnetometer has its own numbers: its boosted map is not the
   * scanner's, though both flew the same track. */
  check('the magnetometer\'s table is its own', a.cellsM !== a.cells && a.covM > base.covM);
})();

/* The rule itself, with the flying taken out: the same caps marked in
 * the order flown and in the order a warped frame walks them (backwards)
 * leave the same array, cell for cell. */
console.log('--- the order the ground is covered in does not matter ---');
var TAB = Sv.boostTable ? Sv.boostTable('test|world|boost:ore') : null;
var FR = { e1: { x: 1, y: 0, z: 0 }, e2: { x: 0, y: 1, z: 0 }, n: { x: 0, y: 0, z: 1 }, turn: 0, t: 0 };
function dirOf(latDeg, lonDeg) {
  var la = latDeg * Math.PI / 180, lo = lonDeg * Math.PI / 180;
  return { x: Math.cos(la) * Math.cos(lo), y: Math.cos(la) * Math.sin(lo), z: Math.sin(la) };
}
function centre(i) {
  var la = Math.floor(i / Sv.LON_BINS), lo = i % Sv.LON_BINS;
  return dirOf(-90 + la + 0.5, lo + 0.5);
}
function angle(a, b) { return Math.acos(Math.max(-1, Math.min(1, a.x * b.x + a.y * b.y + a.z * b.z))); }
(function () {
  if (!TAB) { check('there is a table of cell numbers', false, 'Survey.boostTable is not there'); return; }
  var caps = [];
  for (var k = 0; k < 40; k++) caps.push(dirOf(-80 + k * 4.1, k * 3.3));
  var w = 0.16, bst = { p: 0.6, tab: TAB };
  var fwd = new Uint8Array(Sv.NCELL), rev = new Uint8Array(Sv.NCELL), nf = 0, nr = 0;
  caps.forEach(function (d) { nf += Sv.markAt(fwd, FR, d, 0, 0, w, bst); });
  caps.slice().reverse().forEach(function (d) { nr += Sv.markAt(rev, FR, d, 0, 0, w, bst); });
  var same = true;
  for (var i = 0; i < Sv.NCELL; i++) if (fwd[i] !== rev[i]) { same = false; break; }
  check('forwards and backwards leave the same map', same && count(fwd) > 0, count(fwd) + ' cells');
  check('and the count markAt returns is the cells it set', nf === count(fwd) && nr === count(rev), nf + ' / ' + nr);
  var again = 0;
  caps.forEach(function (d) { again += Sv.markAt(fwd, FR, d, 0, 0, w, bst); });
  check('covering the same ground again adds nothing', again === 0);
  var t2 = Sv.boostTable('test|world|boost:ore');
  check('the table is the same table, asked twice', t2 === TAB || (t2.u[123] === TAB.u[123] && t2.u[64000] === TAB.u[64000]));
  var other = Sv.boostTable('test|otherworld|boost:ore'), diff = 0, under = 0;
  for (i = 0; i < Sv.NCELL; i++) { if (other.u[i] !== TAB.u[i]) diff++; if (TAB.u[i] < 0.25) under++; }
  check('another world has other numbers', diff > Sv.NCELL * 0.99);
  check('a quarter of the cells are under a chance of a quarter', Math.abs(under / Sv.NCELL - 0.25) < 0.01, (under / Sv.NCELL).toFixed(4));
})();

/* ---- 4. REALLY BESIDE THE SWATH --------------------------------------- */
console.log('--- what the boost resolves is beside the swath: poles and the date line ---');
(function () {
  if (!TAB) { check('the band is there to test', false); return; }
  var w = 0.2, pad = Sv.CELL_PAD;
  [['over the north pole', dirOf(89.2, 40)], ['over the south pole', dirOf(-90, 0)],
   ['on the date line', dirOf(3, 359.6)], ['in open ground', dirOf(-31, 141)]].forEach(function (c) {
    var plain = new Uint8Array(Sv.NCELL), full = new Uint8Array(Sv.NCELL), part = new Uint8Array(Sv.NCELL);
    Sv.markAt(plain, FR, c[1], 0, 0, w);
    Sv.markAt(full, FR, c[1], 0, 0, w, { p: 1, tab: TAB });
    Sv.markAt(part, FR, c[1], 0, 0, w, { p: 0.5, tab: TAB });
    var okFull = true, okPart = true, far = 0, band = 0, bandHit = 0;
    for (var i = 0; i < Sv.NCELL; i++) {
      var a = angle(centre(i), c[1]), inner = a <= w + pad + 1e-9, outer = a <= 2 * w + pad + 1e-9;
      /* At a chance of 1 the band is solid: exactly the cap twice as wide. */
      if (Math.abs(a - (w + pad)) > 1e-6 && Math.abs(a - (2 * w + pad)) > 1e-6) {
        if (!!full[i] !== outer) okFull = false;
        var want = inner || (outer && TAB.u[i] < 0.5);
        if (!!part[i] !== want) okPart = false;
      }
      if (part[i] && !plain[i]) { far = Math.max(far, a); band++; }
      if (outer && !inner) bandHit++;
    }
    check(c[0] + ': at a chance of 1, the swath and the whole band beside it', okFull && count(full) > count(plain) * 1.5,
          count(plain) + ' swept, ' + count(full) + ' with the band');
    check(c[0] + ': at a half, the swath and the band cells under a half - no others', okPart && subset(plain, part),
          band + ' of ' + bandHit + ' band cells');
    check(c[0] + ': nothing resolved is further than the band\'s edge', band > 0 && far <= 2 * w + pad + 1e-9,
          (far * 180 / Math.PI).toFixed(1) + ' deg, edge ' + ((2 * w + pad) * 180 / Math.PI).toFixed(1));
  });
  /* Across the date line: boosted cells on both sides of longitude 0. */
  var dl = new Uint8Array(Sv.NCELL); Sv.markAt(dl, FR, dirOf(3, 359.6), 0, 0, w, { p: 0.5, tab: TAB });
  var east = 0, west = 0;
  for (var lo = 0; lo < 30; lo++) { east += dl[93 * Sv.LON_BINS + lo]; west += dl[93 * Sv.LON_BINS + 359 - lo]; }
  check('the band wraps the date line', east > 5 && west > 5, east + ' east of it, ' + west + ' west');
  /* A band stated narrower than twice the swath (the horizon) is kept to. */
  var nar = new Uint8Array(Sv.NCELL); Sv.markAt(nar, FR, dirOf(-31, 141), 0, 0, w, { p: 1, tab: TAB, wOut: 0.25 });
  var okN = true;
  for (var j = 0; j < Sv.NCELL; j++) {
    var aj = angle(centre(j), dirOf(-31, 141));
    if (Math.abs(aj - (0.25 + pad)) > 1e-6 && !!nar[j] !== (aj <= 0.25 + pad)) okN = false;
  }
  check('a narrower band, when one is stated, is the band used', okN);
  var reach = Sv.boostReach || function () { return NaN; };
  /* A grade-1 swath is half the angle to the horizon, so its band ends at
   * the horizon; grade 4 is a third wider and has less left to gain. */
  var R = 6000, r = 1.3 * R, hor = Math.acos(R / r);
  var w1 = Sv.swathAt(R, r, 1), w4 = Sv.swathAt(R, r, 4);
  check('the band never reaches past the horizon', reach(w1, R, r) <= hor + 1e-9 && reach(w4, R, r) <= hor + 1e-9 && reach(w4, R, r) > w4,
        'grade 1 to ' + (reach(w1, R, r) * 57.3).toFixed(1) + ', grade 4 to ' + (reach(w4, R, r) * 57.3).toFixed(1) + ', horizon ' + (hor * 57.3).toFixed(1));
  check('nor further out than the swath is wide', reach(Sv.swathAt(R, 3 * R, 1), R, 3 * R) <= 2 * Sv.swathAt(R, 3 * R, 1) + 1e-9);
})();

/* ---- 5. THE FAMILIES --------------------------------------------------- */
console.log('--- the ore classes stay nested, the sounder\'s union stays a union ---');
(function () {
  var W = WORLDS[0], sh = running(shipOf('cutter', ['deepsurvey', 'magnetometer', 'metII']));
  var rec = fly(W, sh, { incl: 75, orbits: 2, boostP: 0.5 }).rec;
  var c1 = unpack(rec.cells), cF = unpack(rec.cellsF), c2 = unpack(rec.cells2);
  check('the deep array mapped all three classes, boosted', count(c1) > 0 && count(cF) > 0 && count(c2) > 0);
  check('fissile ground is inside common ground, rare inside fissile', subset(cF, c1) && subset(c2, cF) &&
        rec.cells === rec.cellsF && rec.cellsF === rec.cells2);
  /* The sounder needs a world with weather: the first one that has it. */
  var wet = null, gal = Galaxy.build('kawartha');
  for (var s = 0; s < 120 && !wet; s++) {
    var sy = Gen.generateSystem(gal.stars[s].seed, Galaxy.systemOpts(gal, gal.stars[s]));
    var b0 = sy.bodies.filter(function (b) { return b.kind === 'planet' && Sv.metOn(b) && b.rotation && b.rotation.period < 3 * 86400; })[0];
    if (b0) wet = { sys: sy, w: b0, name: b0.name };
  }
  var shW = running(shipOf('cutter', ['surveyscan', 'metII']));
  var plainW = fly(wet, running(shipOf('cutter', ['surveyscan', 'metII'])), { incl: 75, orbits: 2 }).rec;
  var recW = fly(wet, shW, { incl: 75, orbits: 2, boostP: 0.5 }).rec;
  var u = unpack(recW.cellsW), any = new Uint8Array(Sv.NCELL);
  Sv.MET_FIELDS.forEach(function (f) { var a = unpack(recW[f]); for (var i = 0; i < a.length; i++) if (a[i]) any[i] = 1; });
  check('the sounder records more ground boosted', recW.covW > plainW.covW + 0.02 && plainW.covW > 0,
        wet.name + ': ' + Math.round(plainW.covW * 100) + '% plain, ' + Math.round(recW.covW * 100) + '% boosted');
  check('its all-seasons map is the union of its seasons', count(u) > 0 && subset(u, any) && subset(any, u), count(u) + ' cells');
  check('and its table is not the scanner\'s', recW.cellsW !== recW.cells);
  /* A ring takes its planet's equatorial band, boosted or not. */
  check('the ore record is a version-2 record still', rec.v === 2 && rec.grade === 3);
})();

/* ---- 6. POWER ---------------------------------------------------------- */
console.log('--- the power sent counts as used ---');
(function () {
  var sh = shipOf('sump', ['deepsurvey']);
  var off = C.fitSummary(sh);
  var r0 = setBoost(sh, 2);
  var set = C.fitSummary(sh);
  check('ALL can be chosen with the instruments off', r0.ok, r0.why);
  check('but nothing is sent, or drawn, until they are on', boostOf(sh).sent === 0 && set.powerUsed === off.powerUsed && set.powerFree === off.powerFree,
        boostOf(sh).why);
  C.setSurvey(sh, true);
  var on = C.fitSummary(sh), b = boostOf(sh);
  check('on at ALL, the reactor is fully drawn', Math.abs(on.powerUsed - on.powerCap) < 1e-9 && Math.abs(on.powerFree) < 1e-9,
        on.powerUsed + ' of ' + on.powerCap + ' MW');
  check('the summary says how much of that is the boost', Math.abs(on.powerBoost - b.sent) < 1e-9 && Math.abs(on.powerBoost - off.powerFreeOn) < 1e-9 &&
        Math.abs(on.powerSpare - off.powerFreeOn) < 1e-9, on.powerBoost + ' MW');
  check('the yard\'s figures do not move: it judges the fit, not the setting',
        on.powerUsedOn === off.powerUsedOn && on.powerFreeOn === off.powerFreeOn);
  check('so a ship left on ALL can still be fitted', C.canFit(sh, 'magnetometer').ok, C.canFit(sh, 'magnetometer').why);
  setBoost(sh, 1);
  var half = C.fitSummary(sh);
  check('at HALF, half the spare is drawn and half is free', Math.abs(half.powerFree - off.powerFreeOn / 2) < 1e-9, half.powerFree + ' MW free');
  setBoost(sh, 0);
  var none = C.fitSummary(sh);
  check('OFF gives it all back', none.powerUsed === off.powerUsedOn && !(none.powerBoost > 0));
  /* The gun brown-out rule (fireGroup) acts on powerFree < 0. The boost is
   * a share of what is spare, so it takes the margin to zero and never
   * past it - and when the ship is over budget for another reason there is
   * nothing spare, nothing is sent, and the page is told why. */
  setBoost(sh, 2);
  C.HULLS.__bstest = Object.assign({}, C.HULLS.sump, { id: '__bstest', powerMW: C.HULLS.sump.powerMW - off.powerFreeOn - 2 });
  var over = running(shipOf('sump', ['deepsurvey']));
  over.surveyBoost = 2; over.hullId = '__bstest';
  var ov = C.fitSummary(over), bo = boostOf(over);
  check('a ship already over budget sends nothing', ov.powerFree < 0 && !(ov.powerBoost > 0) && bo.sent === 0, ov.powerFree + ' MW free');
  check('and says there is no spare power', /spare/.test(bo.why || ''), bo.why);
  check('the boost never deepens a brown-out', ov.powerUsed === ov.powerUsedOn);
  delete C.HULLS.__bstest;
})();

/* ---- 7. REFUSALS ------------------------------------------------------- */
console.log('--- refusals carry their reasons ---');
(function () {
  var bare = shipOf('heavytug');
  var r1 = setBoost(bare, 2);
  check('nothing fitted: refused, and it says an instrument is needed', !r1.ok && /instrument/.test(r1.why || '') && !(bare.surveyBoost > 0), r1.why);
  var grav = shipOf('heavytug', ['gravI']);
  var r2 = setBoost(grav, 1);
  check('a gravimeter alone: refused, because it keeps no map to speed up', !r2.ok && /gravimeter/i.test(r2.why || ''), r2.why);
  C.HULLS.__bstight = Object.assign({}, C.HULLS.heavytug, { id: '__bstight' });
  var tight = shipOf('__bstight', ['surveyscan']);
  C.HULLS.__bstight.powerMW -= C.fitSummary(tight).powerFreeOn;      // exactly enough, none to spare
  var r3 = setBoost(tight, 2);
  check('no spare power: refused, and it says so in megawatts', !r3.ok && /spare/.test(r3.why || '') && /MW/.test(r3.why || ''), r3.why);
  delete C.HULLS.__bstight;
  var ok = shipOf('heavytug', ['surveyscan']);
  var r4 = setBoost(ok, 7), r5 = setBoost(ok, 'ALL');
  check('a setting that is not OFF, HALF or ALL is refused', !r4.ok && !r5.ok && !(ok.surveyBoost > 0), r4.why);
  var r6 = setBoost(ok, 2);
  check('chosen with the switch off, it says when it takes effect', r6.ok && /switch|on/i.test(r6.why || ''), r6.why);
  check('and until then the reason nothing is sent is that they are off', /off/.test(boostOf(ok).why || ''), boostOf(ok).why);
  C.setSurvey(ok, true);
  check('switched on, it is sending and there is no reason to give', boostOf(ok).sent > 0 && boostOf(ok).why === '');
  var r7 = setBoost(ok, 0);
  check('OFF is never refused', r7.ok && ok.surveyBoost === 0 && boostOf(ok).sent === 0, r7.why);
  check('nor is it refused on a ship with nothing fitted', setBoost(bare, 0).ok);
  var cyc = C.cycleSurveyBoost ? [C.cycleSurveyBoost(ok), C.cycleSurveyBoost(ok), C.cycleSurveyBoost(ok)] : [];
  check('the button steps OFF, HALF, ALL and round again', cyc.length === 3 && cyc[0].ok && ok.surveyBoost === 0 &&
        /HALF/.test(cyc[0].why) && /ALL/.test(cyc[1].why) && /off/i.test(cyc[2].why), cyc.map(function (c) { return c.why; }).join(' | '));
  /* The words for the page: spare, sent, and the chance as a percentage. */
  C.setSurveyBoost && C.setSurveyBoost(ok, 2);
  var none = { text: '', line: '', why: '' }, words = Sv.boostWords ? Sv.boostWords(ok) : none;
  check('the full line gives the spare MW, the MW sent and the chance', /MW spare/.test(words.line) && /MW sent/.test(words.line) && /\d+%/.test(words.line), words.line);
  check('and so does the button, in the room it has', /BOOST ALL/.test(words.text) && /MW sent of [\d.]+ spare/.test(words.text) && /\d+%/.test(words.text) &&
        words.text.length <= 45, words.text + ' (' + words.text.length + ' characters)');
  C.setSurvey(ok, false);
  var wOff = Sv.boostWords ? Sv.boostWords(ok) : none;
  check('with the switch off the button says so, and what is spare', /survey off/.test(wOff.text) && /MW spare/.test(wOff.text), wOff.text);
  check('and the reason is there to be said in full', /off/.test(wOff.why || '') && /0\.0 MW sent/.test(wOff.line), wOff.line + ' / ' + wOff.why);
  C.setSurveyBoost && C.setSurveyBoost(ok, 0);
  var w0 = Sv.boostWords ? Sv.boostWords(ok) : none;
  check('at OFF the button gives the spare power and its key', /BOOST OFF/.test(w0.text) && /MW spare/.test(w0.text) && /Shift\+B/.test(w0.text) && w0.why === '', w0.text);
  var wBare = Sv.boostWords ? Sv.boostWords(bare) : none, wGrav = Sv.boostWords ? Sv.boostWords(grav) : none;
  check('with nothing to boost the button says what is missing', /no instrument/.test(wBare.text) && /gravimeter/.test(wGrav.text), wBare.text + ' | ' + wGrav.text);
  /* The widest it gets: a Cutter sending 26.2 MW. */
  var big = running(shipOf('cutter', ['deepsurvey'])); setBoost(big, 1);
  var wBig = Sv.boostWords ? Sv.boostWords(big) : none;
  check('the longest label still fits the button', wBig.text.length > 0 && wBig.text.length <= 45, wBig.text + ' (' + wBig.text.length + ')');
})();

/* ---- 8. THE SAVE -------------------------------------------------------- */
console.log('--- the setting is saved; an old save loads with it OFF ---');
(function () {
  var gal = Galaxy.build('kawartha'), star = gal.stars[0], sys0 = Gen.generateSystem(star.seed, Galaxy.systemOpts(gal, star));
  function career(shipIn) {
    return { seed: 'kawartha', t: 1000, here: star, sys: sys0, galaxy: gal, ship: shipIn,
             visited: {}, charted: {}, standing: {}, surveys: {}, missions: [] };
  }
  var s = running(shipOf('talon', ['surveyscan'])); setBoost(s, 2);
  var snap = Save.snapshot(career(s));
  check('the setting is in the payload', snap.ship.surveyBoost === 2, String(snap.ship.surveyBoost));
  var back = career(shipOf('talon', ['surveyscan'])); Save.restore(back, snap, {});
  check('and comes back as it was', back.ship.surveyBoost === 2 && boostOf(back.ship).level === 2);
  var old = JSON.parse(JSON.stringify(snap)); delete old.ship.surveyBoost;
  var G3 = career(shipOf('talon', ['surveyscan'])); G3.ship.surveyBoost = 2; Save.restore(G3, old, {});
  check('a payload from before it loads, and loads OFF', G3.ship.surveyBoost === 0 && boostOf(G3.ship).level === 0);
  var bad = [7, -1, 'ALL', 1.5, null, true, { a: 1 }].every(function (v) {
    var p2 = JSON.parse(JSON.stringify(snap)); p2.ship.surveyBoost = v;
    var G4 = career(shipOf('talon', ['surveyscan'])); Save.restore(G4, p2, {});
    return G4.ship.surveyBoost === 0;
  });
  check('a value a stranger wrote into the file loads OFF', bad);
  check('the save version was not bumped: it is 6', snap.v === 6 && old.v === snap.v, 'v' + snap.v);
  var sHalf = shipOf('talon', ['surveyscan']); setBoost(sHalf, 1);
  check('HALF round-trips too', Save.snapshot(career(sHalf)).ship.surveyBoost === 1);
})();

/* ---- 9. NOBODY ELSE ------------------------------------------------------ */
console.log('--- the player\'s ship only ---');
(function () {
  var npc = shipOf('cutter', ['deepsurvey']); npc.surveyOn = true;
  var before = C.fitSummary(npc);
  check('a ship with no setting draws no boost', !(before.powerBoost > 0) && before.powerUsed === before.powerUsedOn && boostOf(npc).level === 0);
  var mine = running(shipOf('cutter', ['deepsurvey'])); setBoost(mine, 2);
  var rec = Fleet.record(mine, 'port', 'Parked');
  check('a fleet record does not carry the setting', rec.surveyBoost === undefined && !('surveyBoost' in rec));
  /* Survey.step is called for G.ship, once, from the frame loop. */
  var main = fs.readFileSync(path.join(ROOT, 'src', 'main.js'), 'utf8');
  var calls = 0;
  fs.readdirSync(path.join(ROOT, 'src')).forEach(function (f) {
    if (!/\.js$/.test(f) || f === 'survey.js') return;
    var m = fs.readFileSync(path.join(ROOT, 'src', f), 'utf8').match(/Survey\.step\(/g);
    calls += m ? m.length : 0;
  });
  check('only the frame loop steps a survey, and only for the player\'s ship', calls === 1 && /Survey\.step\(G, G\.sys, G\.t, G\.lastDtSim\)/.test(main), calls + ' call(s)');
  /* A stand-in Combat from before the boost (survey.test.js and
   * magnetometer.test.js use one): it maps, unboosted, and nothing throws. */
  var real = global.Combat;
  global.Combat = { surveyLevel: function () { return 1; } };
  var W = WORLDS[0], G = { here: { id: 'test' }, ship: { pos: null, vel: null }, surveys: {} }, threw = null, r2 = null;
  try { r2 = fly(W, G.ship, { incl: 90, orbits: 1, G: G }).rec; } catch (e) { threw = e; }
  global.Combat = real;
  var shp = running(shipOf('heavytug', ['surveyscan']));
  var plain = fly(W, shp, { incl: 90, orbits: 1 }).rec;
  check('a Combat with no boost in it still maps, and maps plain', !threw && r2 && r2.cells === plain.cells, threw ? String(threw) : '');
  check('no Math.random anywhere in the boost', (function () {
    var src = fs.readFileSync(path.join(ROOT, 'src', 'survey.js'), 'utf8');
    var a = src.indexOf('THE POWER BOOST'), b = src.indexOf('function markAt');
    return a > 0 && b > a && !/Math\.random/.test(src.slice(a, b + 4000));
  })());
})();

/* ---- 10. THE SETTING REACHES THE MAP ---------------------------------- */
/* Added 2027-01-01 after review. Everything above proves the setting, the
 * power figures, the formula and the marking rule each on its own, and
 * every boosted flight above STATES its chance (opts.boostP). None flew
 * the way the game does: a ship with the setting on and Survey.step left to
 * read it. A step that ignored the ship altogether passed all of the above.
 * These go through the game's own path - no stated chance. */
console.log('--- the ship\'s own setting, through Survey.step, as the game calls it ---');
(function () {
  var W = WORLDS[0];
  function tug(lvl) {
    var sh = running(shipOf('heavytug', ['surveyscan', 'magnetometer']));
    if (lvl) { var r = setBoost(sh, lvl); if (!r.ok) throw new Error(r.why); }
    return sh;
  }
  var shAll = tug(2), pShip = Sv.boostOf ? Sv.boostOf(shAll) : NaN;
  var off = fly(W, tug(0), { incl: 90 }).rec, all = fly(W, shAll, { incl: 90 }).rec;
  var stated = fly(W, tug(0), { incl: 90, boostP: pShip }).rec;
  check('the ship at ALL has a chance to send', pShip > 0 && pShip <= CAP, String(pShip));
  check('set to ALL and flown, it maps more than the same ship at OFF', all.cov > off.cov + 0.02 && digest(off) === PINS[W.name + '@90'],
        Math.round(off.cov * 100) + '% off, ' + Math.round(all.cov * 100) + '% at ALL');
  check('and maps exactly what that chance, stated, maps', digest(all) === digest(stated) && all.cells === stated.cells && all.cellsM === stated.cellsM, digest(all));
  check('everything OFF mapped, ALL mapped', subset(unpack(off.cells), unpack(all.cells)) && subset(unpack(off.cellsM), unpack(all.cellsM)));
  /* HALF on a ship under the cap is a smaller chance, and a map between. */
  function tal(lvl) { var sh = running(shipOf('talon', ['deepsurvey'])); if (lvl) setBoost(sh, lvl); return sh; }
  /* (A Talon's 1.2 MW over a 6 MW array is a few per cent: enough to see.) */
  var t0 = fly(W, tal(0), { incl: 90 }).rec, t1 = fly(W, tal(1), { incl: 90 }).rec, t2 = fly(W, tal(2), { incl: 90 }).rec;
  check('HALF maps between OFF and ALL, each inside the next', subset(unpack(t0.cells), unpack(t1.cells)) && subset(unpack(t1.cells), unpack(t2.cells)) &&
        count(unpack(t0.cells)) < count(unpack(t1.cells)) && count(unpack(t1.cells)) < count(unpack(t2.cells)),
        count(unpack(t0.cells)) + ' / ' + count(unpack(t1.cells)) + ' / ' + count(unpack(t2.cells)) + ' cells');
  /* Switched off, the setting is sending nothing: the chance is of what is
   * SENT, not of what the setting would send. */
  var idle = shipOf('heavytug', ['surveyscan']); setBoost(idle, 2);
  check('with the instruments off the ship\'s chance is none, whatever the setting', Sv.boostOf(idle) === 0 && boostOf(idle).would > 0,
        'would send ' + boostOf(idle).would + ' MW');

  /* ON THE ARC A WARPED FRAME WALKS: all three ore classes take the band,
   * so they stay one map (at 120 steps an orbit the arc is one cap the
   * frame before already marked, and proves nothing about itself). */
  var deep = running(shipOf('cutter', ['deepsurvey', 'magnetometer'])); setBoost(deep, 2);
  var dw = fly(W, deep, { incl: 75, orbits: 2, per: 4 }).rec;
  var deep0 = running(shipOf('cutter', ['deepsurvey', 'magnetometer']));
  var dw0 = fly(W, deep0, { incl: 75, orbits: 2, per: 4 }).rec;
  check('warped at ALL, the three ore classes are still one map', dw.cells === dw.cellsF && dw.cellsF === dw.cells2 && dw.cov > dw0.cov + 0.02,
        Math.round(dw0.cov * 100) + '% off, ' + Math.round(dw.cov * 100) + '% at ALL');
  check('and the magnetometer\'s is boosted on the arc too', dw.covM > dw0.covM + 0.02);

  /* THE HORIZON, IN THE GAME'S PATH. One frame, no arc: the Guild's array
   * and the best sounder both read wider than half-way to the horizon, so
   * twice their swath is past it. Nothing the frame marks may be. */
  var ONE_FRAME = 1e-6;            // fly() rounds it to a single step at t = 0
  function bodyDir(world, sys, sh) {
    var fr = Sv.spinFrame(world, 0), bs = Sim.bodyState(world, sys, 0), d = V.norm(V.sub(sh.pos, bs.pos));
    var x = V.dot(d, fr.e1), y = V.dot(d, fr.e2), z = V.dot(d, fr.n), c = Math.cos(-fr.turn), s = Math.sin(-fr.turn);
    return { x: x * c - y * s, y: x * s + y * c, z: z };
  }
  function furthest(packed, d) {
    var a = unpack(packed), far = 0, n = 0;
    for (var i = 0; i < a.length; i++) if (a[i]) { n++; far = Math.max(far, angle(centre(i), d)); }
    return { far: far, n: n };
  }
  var wet = null, gal = Galaxy.build('kawartha');
  for (var s = 0; s < 120 && !wet; s++) {
    var sy = Gen.generateSystem(gal.stars[s].seed, Galaxy.systemOpts(gal, gal.stars[s]));
    var b0 = sy.bodies.filter(function (b) { return b.kind === 'planet' && Sv.metOn(b) && b.rotation && b.rotation.period < 3 * 86400; })[0];
    if (b0) wet = { sys: sy, w: b0, name: b0.name };
  }
  var guild = running(shipOf('sump', ['shieldsurvey', 'metIII', 'reactor2'])); setBoost(guild, 2);
  var one = fly(wet, guild, { incl: 90, orbits: ONE_FRAME }).rec, dB = bodyDir(wet.w, wet.sys, guild);
  var hor = Math.acos(1 / 1.3), edge = hor + Sv.CELL_PAD + 1e-9;
  var fO = furthest(one.cells, dB), fW = furthest(one.cellsW, dB);
  var w4 = Sv.swathAt(wet.w.radius, 1.3 * wet.w.radius, 4);
  check('one frame of the Guild\'s array at ALL marks its band', Sv.boostOf(guild) > 0 && fO.n > 0 && fO.far > w4 + Sv.CELL_PAD,
        fO.n + ' cells, furthest ' + (fO.far * 57.2958).toFixed(1) + ' deg, swath ' + (w4 * 57.2958).toFixed(1));
  check('and none of it is past the horizon', fO.far <= edge && 2 * w4 > hor,
        'horizon ' + (hor * 57.2958).toFixed(1) + ' deg, twice the swath ' + (2 * w4 * 57.2958).toFixed(1));
  check('nor is any of the sounder\'s', fW.n > 0 && fW.far <= edge, fW.n + ' cells, furthest ' + (fW.far * 57.2958).toFixed(1) + ' deg');

  /* WHOSE NUMBERS. The table is the world's: another world of the same
   * system, the same body id in another system, and another instrument
   * family each have their own. */
  var tagOf = Sv.boostTag || function () { return ''; };
  var sysA = WORLDS[0].sys, sysB = WORLDS[1].sys, pl = sysA.bodies.filter(function (b) { return b.kind === 'planet'; });
  var twin = sysB.bodies.filter(function (b) { return b.id === pl[0].id; })[0];
  check('two worlds of one system have different tags', pl.length > 1 && tagOf(sysA, pl[0], 'ore') !== tagOf(sysA, pl[1], 'ore'),
        tagOf(sysA, pl[0], 'ore') + ' | ' + tagOf(sysA, pl[1], 'ore'));
  check('the same body id in another system has a different tag', !!twin && tagOf(sysA, pl[0], 'ore') !== tagOf(sysB, twin, 'ore'),
        twin ? tagOf(sysB, twin, 'ore') : 'no body ' + pl[0].id + ' in the second system');
  check('and each instrument family its own', tagOf(sysA, pl[0], 'ore') !== tagOf(sysA, pl[0], 'mag') && tagOf(sysA, pl[0], 'mag') !== tagOf(sysA, pl[0], 'met'));
  /* And it is THAT tag the game's path uses: one frame over this world
   * marks the band cells whose number in this world's table is under the
   * ship's chance, and not those another world's table would give. */
  var solo = running(shipOf('heavytug', ['surveyscan'])); setBoost(solo, 2);
  var f1 = fly(W, solo, { incl: 90, orbits: ONE_FRAME }).rec, d1 = bodyDir(W.w, W.sys, solo), got = unpack(f1.cells);
  var w1 = Sv.swathAt(W.w.radius, 1.3 * W.w.radius, 1), frI = { e1: { x: 1, y: 0, z: 0 }, e2: { x: 0, y: 1, z: 0 }, n: { x: 0, y: 0, z: 1 }, turn: 0, t: 0 };
  function expect(tag) {
    var a = new Uint8Array(Sv.NCELL);
    Sv.markAt(a, frI, d1, 0, 0, w1, { p: Sv.boostOf(solo), tab: Sv.boostTable(tag), wOut: Sv.boostReach(w1, W.w.radius, 1.3 * W.w.radius) });
    return a;
  }
  function same(a, b) { for (var i = 0; i < a.length; i++) if (a[i] !== b[i]) return false; return true; }
  var sysTag = W.sys.seedTag || W.sys.name;      // the convention bodyDeposits and groundMap use
  var other = W.sys.bodies.filter(function (b) { return b.kind === 'planet' && b.id !== W.w.id; })[0];
  check('one frame marks this world\'s numbers', count(got) > 0 && same(got, expect(sysTag + '|' + W.w.id + '|boost:ore')), count(got) + ' cells');
  check('not a neighbouring world\'s, nor the magnetometer\'s', !!other && !same(got, expect(sysTag + '|' + other.id + '|boost:ore')) &&
        !same(got, expect(sysTag + '|' + W.w.id + '|boost:mag')));
})();

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
