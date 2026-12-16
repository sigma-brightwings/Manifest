/* exotics.test.js — the frontier's strange stars: magnetars, white dwarfs
 * and blue giants, put there for industry.
 *
 *     node test/exotics.test.js
 *
 * Astra, 2026-12-16: "add more 'industry useful' stars than would typically
 * exist in a galaxy. We still need magnetars."
 *
 * What this holds:
 *   1. the kind is read off the seed alone (Gen.exoticOf), so a system
 *      generated on its own knows what it is;
 *   2. the stars themselves: masses, radii, temperatures in range;
 *   3. their systems: nobody's, no ports, a rich debris belt, worlds that
 *      survey richer than an ordinary system's;
 *   4. the galaxy: appended last, out of their own stream - every ordinary
 *      star of every galaxy is exactly where it was (doctrine 2) - each a
 *      hop from the frontier and never on top of another star;
 *   5. same seed, same strange stars.
 */
global.window = global.window || global;
['vec3', 'rng', 'kepler', 'economy', 'generate', 'sim'].forEach(function (m) {
  require('../src/' + m + '.js');
});
var Gen = global.Gen;
var Galaxy = require('../src/galaxy.js');
var Survey = require('../src/survey.js');
var Rings = require('../src/rings.js');

var pass = 0, fail = 0;
function check(n, c, d) {
  if (c) { pass++; console.log('  ok   ' + n + (d ? '   ' + d : '')); }
  else { fail++; console.log('  FAIL  ' + n + (d ? '   ' + d : '')); }
}
function section(s) { console.log('\n' + s); }
function dist(a, b) { var dx = a.x - b.x, dy = a.y - b.y, dz = a.z - b.z; return Math.sqrt(dx * dx + dy * dy + dz * dz); }

var M_SUN = 1.98892e30, R_SUN = 696340;

section('--- 1. the kind, from the seed ---');
(function () {
  var O = Gen.EXOTIC_ORDER;
  var count = {};
  O.forEach(function (k) { count[k] = (count[k] || 0) + 1; });
  check('24 of them', O.length === 24);
  check('6 magnetars, 10 white dwarfs, 8 blue giants', count.magnetar === 6 && count.whitedwarf === 10 && count.bluegiant === 8,
        JSON.stringify(count));
  check('x0 is a magnetar, so every galaxy has one', O[0] === 'magnetar');
  check('the kind is read off the seed', Gen.exoticOf('kawartha:x0') === O[0] && Gen.exoticOf('kawartha:x7') === O[7]);
  check('an ordinary seed is nothing strange', !Gen.exoticOf('kawartha:s12') && !Gen.exoticOf('kawartha'));
  check('an index past the list is nothing', !Gen.exoticOf('kawartha:x' + O.length));
})();

section('--- 2. the stars themselves ---');
(function () {
  var ok = { magnetar: true, whitedwarf: true, bluegiant: true }, seen = {};
  for (var s = 0; s < 8; s++) {
    for (var i = 0; i < Gen.EXOTIC_ORDER.length; i++) {
      var pre = Gen.starPreview('exo' + s + ':x' + i), m = pre.mass / M_SUN, r = pre.radius / R_SUN;
      var k = pre.exotic;
      seen[k] = (seen[k] || 0) + 1;
      if (k === 'magnetar') ok[k] = ok[k] && m >= 1.3 && m <= 2.0 && Math.abs(pre.radius - 12) < 1 && pre.temp > 3e6 && pre.cls === 'NS';
      if (k === 'whitedwarf') ok[k] = ok[k] && m >= 0.55 && m <= 0.85 && r > 0.008 && r < 0.02 && pre.temp >= 7000 && pre.temp <= 42000 && pre.cls === 'DA';
      if (k === 'bluegiant') ok[k] = ok[k] && m >= 5 && m <= 12 && r >= 5 && r <= 12 && pre.temp >= 12500 && pre.temp <= 24000 && pre.cls === 'B' &&
                                   pre.luminosity > 100;
    }
  }
  check('every seed\'s exotics are what their slot says', seen.magnetar === 48 && seen.whitedwarf === 80 && seen.bluegiant === 64);
  check('magnetars: 1.3-2 M, 12 km, millions of kelvin', ok.magnetar);
  check('white dwarfs: Earth-sized, 0.55-0.85 M, 7,000-42,000 K', ok.whitedwarf);
  check('blue giants: 5-12 M, 5-12 R, a hundred suns and more', ok.bluegiant);
  var a = Gen.starPreview('exo0:x0'), b = Gen.starPreview('exo0:x0');
  check('the same seed is the same star', JSON.stringify(a) === JSON.stringify(b));
})();

section('--- 3. their systems ---');
var gal = Galaxy.build('kawartha');
(function () {
  var ex = gal.stars.filter(function (s) { return s.exotic; });
  var allEmpty = true, allBelts = true, richer = true, notes = true, kinds = {};
  var exoticRare = [], ordinaryRare = [];
  ex.forEach(function (st) {
    var sys = Gen.generateSystem(st.seed, Galaxy.systemOpts(gal, st));
    kinds[st.exotic] = 1;
    if ((sys.ports || []).length || !sys.empty || sys.exotic !== st.exotic || sys.root.exotic !== st.exotic) allEmpty = false;
    var belt = (sys.belts || []).filter(function (b) { return b.id === 'belt-exotic'; })[0];
    /* Metal by kind: a blue giant's is the unfinished system's ice and
     * crust, so it is the ores boost that makes it, not the metal. */
    var spec = Rings.DEBRIS[st.exotic];
    if (!belt || !(belt.metal >= spec.metal[0] - 1e-9) || !belt.boost) { allBelts = false; return; }
    var dep = Survey.deposits(belt, sys);
    var rare = dep.filter(function (d) { return d.cid === 'rare' || /rare|precious/i.test(d.name); })[0];
    exoticRare.push(rare ? rare.grade : 0);
    if (st.exotic === 'magnetar' && !dep.some(function (d) { return /fissile/i.test(d.cid + d.name) && d.grade > 0.3; })) richer = false;
    if (!/Nobody holds/.test(sys.systemNote || '')) notes = false;
  });
  /* The ordinary belts of the same galaxy, for comparison. */
  gal.stars.filter(function (s) { return !s.exotic; }).slice(0, 60).forEach(function (st) {
    var sys = Gen.generateSystem(st.seed, Galaxy.systemOpts(gal, st));
    (sys.belts || []).filter(function (b) { return b.kind === 'belt'; }).forEach(function (b) {
      var d = Survey.deposits(b, sys).filter(function (x) { return x.cid === 'rare' || /rare|precious/i.test(x.name); })[0];
      ordinaryRare.push(d ? d.grade : 0);
    });
  });
  function med(l) { var s = l.slice().sort(function (x, y) { return x - y; }); return s[s.length >> 1] || 0; }
  check('all three kinds are in the galaxy', kinds.magnetar && kinds.whitedwarf && kinds.bluegiant);
  check('nobody holds one, and there is no port in it', allEmpty);
  check('each has its debris belt, as rich as its kind says', allBelts);
  check('a magnetar\'s belt carries fissiles', richer);
  check('their belts survey richer in rare metals than ordinary belts', med(exoticRare) > med(ordinaryRare) + 0.1,
        'median ' + med(exoticRare).toFixed(2) + ' vs ' + med(ordinaryRare).toFixed(2) + ' over ' + ordinaryRare.length + ' ordinary belts');
  check('and the system page says why nobody is there', notes);

  /* The worlds of a magnetar system survey rich in what a supernova makes. */
  var mag = ex.filter(function (s) { return s.exotic === 'magnetar'; })[0];
  var msys = Gen.generateSystem(mag.seed, Galaxy.systemOpts(gal, mag));
  var rocky = msys.bodies.filter(function (b) { return (b.kind === 'planet' || b.kind === 'moon') && !/giant/i.test(b.type || ''); });
  var floorOK = rocky.length > 0 && rocky.every(function (b) {
    var d = Survey.deposits(b, msys), f = d.filter(function (x) { return x.cid === 'fissile'; })[0];
    return f && f.grade >= 0.4 - 1e-9;
  });
  check('a magnetar\'s solid worlds all carry fissiles worth the trip', floorOK, rocky.length + ' worlds');
  check('Rings.debris knows all three kinds', Rings.DEBRIS && Rings.DEBRIS.magnetar && Rings.DEBRIS.whitedwarf && Rings.DEBRIS.bluegiant);
})();

section('--- 4. the galaxy ---');
(function () {
  ['kawartha', 'tamarack', 'quill', 'osprey'].forEach(function (seed) {
    var g = Galaxy.build(seed), plain = Galaxy.build(seed, { noExotics: true });
    var ord = g.stars.filter(function (s) { return !s.exotic; });
    var same = ord.length === plain.stars.length && ord.every(function (s, i) {
      var p = plain.stars[i];
      return s.id === p.id && s.seed === p.seed && s.x === p.x && s.y === p.y && s.z === p.z &&
             s.factionId === p.factionId && !!s.restricted === !!p.restricted && !!s.blackSite === !!p.blackSite;
    });
    check(seed + ': every ordinary star is where it was without them', same);
    var ex = g.stars.filter(function (s) { return s.exotic; });
    check(seed + ': all 24 placed, appended, ids x0..x23',
          ex.length === 24 && g.stars.slice(-24).every(function (s, i) { return s.id === 'x' + i && s.seed === seed + ':x' + i; }));
    var hop = true, apart = true, nobody = true, worst = 99;
    ex.forEach(function (x) {
      var near = Infinity;
      ord.forEach(function (s) {
        var d = dist(s, x);
        if (!s.factionId && !s.restricted && !s.blackSite) near = Math.min(near, d);
      });
      if (near > 5.5 + 1e-9) hop = false;
      g.stars.forEach(function (s) { if (s !== x) worst = Math.min(worst, dist(s, x)); });
      if (x.factionId) nobody = false;
    });
    check(seed + ': each a hop (<= 5.5 ly) from an unclaimed star', hop);
    check(seed + ': none on top of another star', worst >= 1.1 * 1.5 - 1e-9, 'closest ' + worst.toFixed(2) + ' ly');
    check(seed + ': nobody holds one', nobody);
    var names = {};
    var unique = g.stars.every(function (s) { if (names[s.name]) return false; names[s.name] = 1; return true; });
    check(seed + ': every star\'s name is still its own', unique);
  });
})();

section('--- 5. same seed, same strange stars ---');
(function () {
  var a = Galaxy.build('kawartha').stars.filter(function (s) { return s.exotic; });
  var b = Galaxy.build('kawartha').stars.filter(function (s) { return s.exotic; });
  check('built twice, identical', JSON.stringify(a.map(function (s) { return [s.id, s.name, s.x, s.y, s.z, s.exotic]; })) ===
        JSON.stringify(b.map(function (s) { return [s.id, s.name, s.x, s.y, s.z, s.exotic]; })));
  var st = a[0];
  var s1 = Gen.generateSystem(st.seed, Galaxy.systemOpts(gal, st)), s2 = Gen.generateSystem(st.seed, Galaxy.systemOpts(gal, st));
  check('and so are their systems', JSON.stringify(s1.bodies.map(function (x) { return [x.id, x.name, x.mass]; })) ===
        JSON.stringify(s2.bodies.map(function (x) { return [x.id, x.name, x.mass]; })) &&
        JSON.stringify(s1.belts.map(function (x) { return [x.id, x.inner, x.outer, x.metal]; })) ===
        JSON.stringify(s2.belts.map(function (x) { return [x.id, x.inner, x.outer, x.metal]; })));
})();

console.log('\nexotics: ' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
