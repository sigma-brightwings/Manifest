/* measure-surveyboost.cjs - the survey power boost (2027-01-01).
 *
 *     node tools/measure-surveyboost.cjs            all three tables (about 12 minutes)
 *     node tools/measure-surveyboost.cjs --sweep    the chance sweep only
 *     node tools/measure-surveyboost.cjs --ships    the real ships only
 *     node tools/measure-surveyboost.cjs --wide     the wider check only (about 4 minutes)
 *
 * Doctrine 6: measure before choosing a threshold. The boost's chance is
 * p = min(CAP, K x extra MW / instrument MW) (survey.js, THE POWER BOOST),
 * and K and CAP were chosen from what this prints, not the other way round.
 *
 * 1. THE SWEEP. A survey scanner flown through Survey.step on circular
 *    orbits - equatorial, inclined, polar; low, usual and high - over
 *    worlds from three galaxies, at a STATED chance (the step's boostP, so
 *    K and CAP do not enter into it). For each: orbits to 50% and to 90%
 *    coverage, and the 90% figure as a share of the unboosted one. An orbit
 *    that never gets there says so: an equatorial orbit maps a band, and no
 *    amount of power makes it a world.
 * 2. THE SHIPS. Real hulls with real fits, the setting at OFF, HALF and
 *    ALL, through Combat's own power budget: what each is sending, the
 *    chance that comes to, and the orbits it saves.
 *
 * 3. THE WIDER CHECK (2027-01-01, after review). The cap was chosen on the
 *    sweep's 24 flights, where the most any flight saved at 0.7 was 49%. A
 *    reviewer flew worlds and orbits the sweep had not and found flights
 *    more than halved, so "never more than halves" was a fact about the
 *    sample and not about the game. This section is that check kept: three
 *    more galaxies at the sweep's orbits, and the sweep's own worlds at
 *    radii and inclinations it did not fly, out to the edge of the
 *    scanner's reach. It prints how many flights are more than halved at
 *    each chance, so the claim made to players is one this tool can show.
 *
 * The target the design set: ALL on a well-powered survey ship is a clear
 * gain - roughly a quarter to a half fewer orbits to 90% - and nothing ever
 * more than halves the time. The first half holds everywhere measured; the
 * second holds on the sweep and NOT on the wider check (section 3).
 */
global.window = global.window || global;
var path = require('path'), ROOT = path.join(__dirname, '..');
['vec3', 'rng', 'slipspace', 'kepler', 'economy', 'generate', 'rings', 'sim', 'combat', 'hulls',
 'construction', 'weather', 'survey'].forEach(function (m) { require(path.join(ROOT, 'src', m + '.js')); });
var Galaxy = require(path.join(ROOT, 'src', 'galaxy.js'));
var V = global.V, Sim = global.Sim, C = global.Combat, Sv = global.Survey, Gen = global.Gen;
var ARG = process.argv.slice(2), ONLY_SWEEP = ARG.indexOf('--sweep') >= 0, ONLY_SHIPS = ARG.indexOf('--ships') >= 0,
    ONLY_WIDE = ARG.indexOf('--wide') >= 0, ONE = ONLY_SWEEP || ONLY_SHIPS || ONLY_WIDE;

function shipOf(hullId, fits) {
  var sh = { hullId: hullId, cargo: {}, credits: 5000, fittings: [] };
  C.initShip(sh); Sim.refreshShip(sh);
  sh.pos = { x: 0, y: 0, z: 0 }; sh.vel = { x: 0, y: 0, z: 0 };
  (fits || []).forEach(function (id) {
    var q = C.canFit(sh, id);
    if (!q.ok) throw new Error('cannot fit ' + id + ' on ' + hullId + ': ' + q.why);
    sh.fit[q.key] = id;
  });
  C.setSurvey(sh, true); C.spinSurvey(sh, C.SURVEY_SPIN_S + 1);
  return sh;
}

/* Worlds that turn under the orbit (a tidally locked one maps a single
 * strip from a polar orbit however long it is flown, which is right and is
 * not what this measures): the first two of each galaxy, so a fast and a
 * slow day both turn up. */
function turning(b) {
  /* Math.abs since 2027-01-01: a retrograde day is a negative period, and
   * without it a retrograde world passed however slowly it turned. The six
   * worlds of the sweep are the same six either way. */
  return b.kind === 'planet' && b.type === 'rocky' && b.rotation && b.rotation.period && Math.abs(b.rotation.period) < 4 * 86400;
}
function worldsOf(seeds) {
  var out = [];
  seeds.forEach(function (seed) {
    var gal = Galaxy.build(seed), n = 0;
    for (var s = 0; s < 80 && n < 2; s++) {
      var sy = Gen.generateSystem(gal.stars[s].seed, Galaxy.systemOpts(gal, gal.stars[s]));
      var w0 = sy.bodies.filter(turning)[0];
      if (w0) { out.push({ sys: sy, w: w0, name: seed + '/' + w0.name }); n++; }
    }
  });
  return out;
}
var WORLDS = worldsOf(['kawartha', 'manifest', 'boost']);

var PER = 120, MAX_ORBITS = 45;
/* Fly until 90%, or until three orbits have added nothing, or MAX_ORBITS.
 * `field` is the coverage read: 'cov' (ore), 'covM', 'covW'. */
function fly(W, sh, incl, rMul, boostP, field) {
  var world = W.w, sys = W.sys, G = { here: { id: 'meas' }, ship: sh, surveys: {} };
  var fr = Sv.spinFrame(world, 0), n = fr.n, e1 = fr.e1;
  var e2 = { x: n.y * e1.z - n.z * e1.y, y: n.z * e1.x - n.x * e1.z, z: n.x * e1.y - n.y * e1.x };
  var inc = incl * Math.PI / 180;
  var q = { x: e2.x * Math.cos(inc) + n.x * Math.sin(inc), y: e2.y * Math.cos(inc) + n.y * Math.sin(inc),
            z: e2.z * Math.cos(inc) + n.z * Math.sin(inc) };
  var r = world.radius * rMul, mu = 6.6743e-20 * world.mass, om = Math.sqrt(mu / (r * r * r));
  var P = 2 * Math.PI / om, dt = P / PER, o50 = null, o90 = null, cov = 0, lastGain = 0;
  var opts = typeof boostP === 'number' ? { boostP: boostP } : undefined;
  for (var i = 0; i <= MAX_ORBITS * PER; i++) {
    var t = i * dt, bs = Sim.bodyState(world, sys, t), c = Math.cos(om * t), sn = Math.sin(om * t);
    sh.pos = V.add(bs.pos, { x: (e1.x * c + q.x * sn) * r, y: (e1.y * c + q.y * sn) * r, z: (e1.z * c + q.z * sn) * r });
    sh.vel = V.add(bs.vel, { x: (-e1.x * sn + q.x * c) * r * om, y: (-e1.y * sn + q.y * c) * r * om, z: (-e1.z * sn + q.z * c) * r * om });
    Sv.step(G, sys, t, i === 0 ? 0 : dt, opts);
    var rec = G.surveys['meas:' + world.id], now = rec ? (rec[field || 'cov'] || 0) : 0;
    if (now > cov + 1e-9) { cov = now; lastGain = i; }
    if (o50 === null && cov >= 0.5) o50 = i / PER;
    if (cov >= 0.9) { o90 = i / PER; break; }
    if (i - lastGain > 3 * PER) break;
  }
  return { o50: o50, o90: o90, cov: cov };
}
function pad(s, n) { s = String(s); while (s.length < n) s += ' '; return s; }
function lpad(s, n) { s = String(s); while (s.length < n) s = ' ' + s; return s; }
function o(x) { return x === null ? '   -' : lpad(x.toFixed(1), 4); }

console.log('survey power boost - K ' + Sv.BOOST_K + ', CAP ' + Sv.BOOST_CAP + '\n');
console.log('worlds:');
WORLDS.forEach(function (W) {
  console.log('  ' + pad(W.name, 26) + ' day ' + lpad((W.w.rotation.period / 3600).toFixed(1), 5) + ' h   radius ' + Math.round(W.w.radius) + ' km');
});

/* ---- 1. THE SWEEP ------------------------------------------------------ */
var PS = [0, 0.25, 0.5, 0.6, 0.7, 0.75, 0.8, 0.9, 1];
var ORBITS = [['polar', 90, 1.3], ['inclined 60', 60, 1.3], ['polar low', 90, 1.05], ['polar high', 90, 2.0], ['equatorial', 0, 1.3]];
function sweep() {
  console.log('\n1. ORBITS TO 90% (and to 50%) AT A STATED CHANCE - survey scanner');
  console.log('   ' + pad('', 40) + PS.map(function (p) { return lpad('p=' + p, 10); }).join(''));
  var share = PS.map(function () { return []; });
  WORLDS.forEach(function (W) {
    ORBITS.forEach(function (ob) {
      var base = null, cells = PS.map(function (p, k) {
        var f = fly(W, shipOf('heavytug', ['surveyscan']), ob[1], ob[2], p);
        if (k === 0) base = f;
        if (f.o90 !== null && base.o90 !== null) share[k].push({ v: f.o90 / base.o90, at: W.name + ' ' + ob[0] });
        return f.o90 === null ? lpad('never ' + Math.round(f.cov * 100) + '%', 10) : lpad(f.o90.toFixed(1) + '/' + f.o50.toFixed(1), 10);
      });
      console.log('   ' + pad(W.name, 26) + pad(ob[0] + ' ' + ob[2] + 'R', 14) + cells.join(''));
    });
  });
  console.log('\n   ORBITS TO 90% AS A SHARE OF UNBOOSTED (rows that reach 90%: ' + share[0].length + ')');
  console.log('   ' + pad('chance', 8) + pad('mean', 8) + pad('least saved', 13) + pad('most saved', 12) + 'where the most was saved');
  PS.forEach(function (p, k) {
    var a = share[k]; if (!a.length) return;
    var mean = a.reduce(function (s, x) { return s + x.v; }, 0) / a.length;
    var lo = a.reduce(function (m, x) { return x.v < m.v ? x : m; }), hi = a.reduce(function (m, x) { return x.v > m.v ? x : m; });
    console.log('   ' + pad(p, 8) + pad(mean.toFixed(2), 8) + pad(hi.v.toFixed(2), 13) + pad(lo.v.toFixed(2), 12) + lo.at);
  });
  /* The Guild's array reads a third wider already, so its band is what is
   * left to the horizon: it gains less. */
  var W0 = WORLDS[1] || WORLDS[0];
  console.log('\n   GRADE 4 (shielded array) on ' + W0.name + ', polar 1.3 R: ' + [0, 0.5, 0.75, 1].map(function (p) {
    var f = fly(W0, shipOf('cutter', ['shieldsurvey']), 90, 1.3, p);
    return 'p=' + p + ' ' + (f.o90 === null ? 'never' : f.o90.toFixed(1));
  }).join('   '));
}

/* ---- 2. THE SHIPS ------------------------------------------------------ */
var SHIPS = [
  ['Talon, survey scanner', 'talon', ['surveyscan'], 'cov'],
  ['Sump, survey scanner', 'sump', ['surveyscan'], 'cov'],
  ['Talon, deep array', 'talon', ['deepsurvey'], 'cov'],
  ['Sump, deep array', 'sump', ['deepsurvey'], 'cov'],
  ['Sump, deep array + reactor', 'sump', ['deepsurvey', 'reactor2'], 'cov'],
  ['Mule, deep array', 'mule', ['deepsurvey'], 'cov'],
  ['Cutter, deep array', 'cutter', ['deepsurvey'], 'cov'],
  ['Cutter, full suite', 'cutter', ['deepsurvey', 'magnetometer', 'gravIII', 'metIII'], 'cov'],
  ['Sump, shielded + coil + reactor', 'sump', ['shieldsurvey', 'magnetometer', 'reactor2'], 'cov'],
  ['Heavy tug, magnetometer only', 'heavytug', ['magnetometer'], 'covM']
];
function ships() {
  console.log('\n2. REAL SHIPS - polar and inclined at 1.3 R, mean over ' + WORLDS.length + ' worlds; orbits to 90%');
  console.log('   ' + pad('ship', 33) + pad('spare/inst MW', 15) + pad('OFF', 7) + pad('HALF', 28) + 'ALL');
  SHIPS.forEach(function (row) {
    var cols = [0, 1, 2].map(function (lvl) {
      var sum = 0, n = 0, b = null;
      WORLDS.forEach(function (W) {
        [[90, 1.3], [60, 1.3]].forEach(function (ob) {
          var sh = shipOf(row[1], row[2]);
          var r = C.setSurveyBoost(sh, lvl);
          b = C.surveyBoost(sh); b.ok = r.ok; b.p = Sv.boostOf(sh);
          var f = fly(W, sh, ob[0], ob[1], undefined, row[3]);
          if (f.o90 !== null) { sum += f.o90; n++; }
        });
      });
      return { mean: n ? sum / n : null, b: b };
    });
    var b0 = cols[0].b, off = cols[0].mean;
    function cell(c) {
      if (c.mean === null) return 'never';
      return c.mean.toFixed(1) + '  ' + c.b.sent.toFixed(1) + ' MW ' + Math.round(c.b.p * 100) + '%  -' + Math.round(100 * (1 - c.mean / off)) + '%';
    }
    console.log('   ' + pad(row[0], 33) + pad(b0.spare.toFixed(1) + ' / ' + b0.inst.toFixed(1), 15) + pad(off === null ? 'never' : off.toFixed(1), 7) +
                pad(cell(cols[1]), 28) + cell(cols[2]));
  });
  console.log('   (each cell: orbits, MW sent, the chance, and the orbits saved against OFF)');
}

/* ---- 3. THE WIDER CHECK ------------------------------------------------ */
function wide() {
  /* The reviewer's seeds, so the figures that overturned the claim are the
   * figures printed here. 3 R is the edge of a scanner's reach (RANGE_R);
   * 45 degrees at 1.1 and 1.2 R never reaches 90% unboosted and drops out. */
  var SETS = [
    { worlds: worldsOf(['oos-one', 'oos-two', 'review']), radii: [1.05, 1.3, 2], incls: [90, 60] },
    { worlds: WORLDS, radii: [1.1, 1.2, 1.5, 3], incls: [90, 75, 45] }
  ];
  var WP = [0.5, 0.6, 0.7], rows = WP.map(function () { return []; });
  console.log('\n3. THE WIDER CHECK - survey scanner, orbits to 90%: unboosted, then each chance as a share of it');
  console.log('   ' + pad('', 40) + pad('off', 8) + WP.map(function (p) { return lpad('p=' + p, 8); }).join(''));
  SETS.forEach(function (set) {
    set.worlds.forEach(function (W) {
      set.radii.forEach(function (rm) {
        set.incls.forEach(function (inc) {
          var base = fly(W, shipOf('heavytug', ['surveyscan']), inc, rm, 0);
          var cells = WP.map(function (p, k) {
            var f = fly(W, shipOf('heavytug', ['surveyscan']), inc, rm, p);
            if (base.o90 === null || f.o90 === null) return lpad('-', 8);
            rows[k].push({ v: f.o90 / base.o90, at: W.name + ' incl ' + inc + ' ' + rm + ' R', a: base.o90, b: f.o90,
                           day: Math.abs(W.w.rotation.period) / 3600 });
            return lpad((f.o90 / base.o90).toFixed(2), 8);
          });
          console.log('   ' + pad(W.name + ' (' + (W.w.rotation.period / 3600).toFixed(1) + ' h)', 30) + pad('incl ' + inc + ' ' + rm + ' R', 10) +
                      pad(base.o90 === null ? 'never ' + Math.round(base.cov * 100) + '%' : lpad(base.o90.toFixed(1), 5), 8) + cells.join(''));
        });
      });
    });
  });
  console.log('\n   ' + pad('chance', 8) + pad('rows', 6) + pad('mean', 8) + pad('most saved', 12) + pad('more than halved', 18) + 'where the most was saved');
  WP.forEach(function (p, k) {
    var a = rows[k]; if (!a.length) return;
    var mean = a.reduce(function (s, x) { return s + x.v; }, 0) / a.length;
    var lo = a.reduce(function (m, x) { return x.v < m.v ? x : m; });
    var under = a.filter(function (x) { return x.v < 0.5; });
    console.log('   ' + pad(p, 8) + pad(a.length, 6) + pad(mean.toFixed(2), 8) + pad(lo.v.toFixed(2), 12) + pad(under.length + ' of ' + a.length, 18) +
                lo.at + ' (' + lo.a.toFixed(1) + ' -> ' + lo.b.toFixed(1) + ')');
  });
  var k7 = WP.indexOf(Sv.BOOST_CAP);
  if (k7 >= 0) {
    console.log('\n   MORE THAN HALVED AT THE CAP (' + Sv.BOOST_CAP + '):');
    rows[k7].filter(function (x) { return x.v < 0.5; }).sort(function (x, y) { return x.v - y.v; }).forEach(function (x) {
      console.log('   ' + pad(x.at, 40) + x.a.toFixed(2) + ' -> ' + x.b.toFixed(2) + '   share ' + x.v.toFixed(2) + '   day ' + x.day.toFixed(1) + ' h');
    });
  }
}

if (!ONE || ONLY_SWEEP) sweep();
if (!ONE || ONLY_SHIPS) ships();
if (!ONE || ONLY_WIDE) wide();
