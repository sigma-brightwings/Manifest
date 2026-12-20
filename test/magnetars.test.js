/* magnetars.test.js — the frontier's magnetars, put there for industry.
 *
 *     node test/magnetars.test.js
 *
 * Astra, 2026-12-16: "add more 'industry useful' stars than would typically
 * exist in a galaxy. We still need magnetars." The stranger suns of 1.8.0
 * (exotics.test.js) brought white dwarfs, giants, B stars and pulsars; this
 * holds the magnetar, which comes from its own pass after them.
 *
 *   1. the kind rides in the seed, and is not in the share roll that
 *      decided every stranger sun already shipped;
 *   2. the star: 1.3-2 M_sun, 12 km, millions of kelvin, all of it X-ray;
 *   3. its system: nobody's, no port, a rich remnant belt, worlds that
 *      survey r-process rich and none of them living;
 *   4. the galaxy: every star of 1.8.0 exactly where it was, each magnetar
 *      a hop from the frontier and never on top of another star;
 *   5. same seed, same magnetars.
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

var M_SUN = 1.98892e30;

section('--- 1. the kind, from the seed ---');
(function () {
  check('a magnetar is a kind the generator knows', !!Gen.EXOTIC_KINDS.mag && Gen.EXOTIC_KINDS.mag.cls === 'NS');
  check('read off its seed', Gen.exoticKind(Gen.exoticSeed('kawartha:s500', 'mag')) === 'mag');
  check('and not in the share roll that placed the stranger suns',
        Gen.EXOTIC_ORDER.indexOf('mag') < 0 && !Gen.EXOTIC_SHARE.mag);
})();

section('--- 2. the star ---');
(function () {
  var ok = true;
  for (var i = 0; i < 40; i++) {
    var pre = Gen.starPreview(Gen.exoticSeed('mag' + i + ':s9', 'mag'));
    var m = pre.mass / M_SUN;
    ok = ok && pre.exotic === 'mag' && m >= 1.3 && m <= 2.0 && Math.abs(pre.radius - 12) <= 1.01 &&
         pre.temp >= 3.5e6 && pre.temp <= 6.5e6 && pre.cls === 'NS';
  }
  check('1.3-2 M_sun, 12 km, millions of kelvin', ok);
  var St = require('../src/stellar.js');
  var pre = Gen.starPreview(Gen.exoticSeed('mag0:s9', 'mag'));
  var fr = St.bandFractions(pre.temp);
  /* The Rayleigh-Jeans tail of a 5 MK body still puts a few parts in ten
   * thousand of it in the visible - faint, as real ones are. */
  check('its light is nearly all X-ray: under a thousandth is glare', fr.blue + fr.uva < 1e-3, (fr.blue + fr.uva).toExponential(1));
  /* Drawn by gl.js FRAG_STELLAR, not the 1.8.2 surface model: that models
   * convection, which a neutron star has none of. gl.js routes on
   * StarSurface.forBody, so this is the drawing's switch. */
  var SS = require('../src/starsurface.js');
  var body = { id: 'b0', kind: 'star', name: pre.name, type: pre.cls, mass: pre.mass, radius: pre.radius,
               temp: pre.temp, luminosity: pre.luminosity, exotic: 'mag' };
  var sun = { id: 'b0', kind: 'star', name: 'Sol', type: 'G', mass: M_SUN, radius: 696340, temp: 5772, luminosity: 1 };
  check('no surface model for it, so it draws through its own shader', SS.forBody(body) === null);
  check('while an ordinary star keeps its 1.8.2 surface', !!SS.forBody(sun));
})();

section('--- 3. its system ---');
var gal = Galaxy.build('kawartha');
var mags = gal.stars.filter(function (s) { return s.exotic === 'mag'; });
(function () {
  check('there are ' + Galaxy.MAGNETARS_PER_MAP + ' of them', mags.length === Galaxy.MAGNETARS_PER_MAP, String(mags.length));
  var empty = true, belts = true, rich = true, bare = true, notes = true, rare = [];
  mags.forEach(function (st) {
    var sys = Gen.generateSystem(st.seed, Galaxy.systemOpts(gal, st));
    if ((sys.ports || []).length || !sys.empty || sys.exotic !== 'mag' || sys.root.exotic !== 'mag') empty = false;
    if (sys.systemNote !== Gen.MAGNETAR_NOTE) notes = false;
    var belt = (sys.belts || []).filter(function (b) { return b.id === 'belt-exotic'; })[0];
    if (!belt || !(belt.metal >= Rings.DEBRIS.mag.metal[0] - 1e-9) || !belt.boost) { belts = false; return; }
    var dep = Survey.deposits(belt, sys);
    var r = dep.filter(function (d) { return d.cid === 'rare'; })[0], f = dep.filter(function (d) { return d.cid === 'fissile'; })[0];
    rare.push(r ? r.grade : 0);
    if (!f || f.grade < 0.3) rich = false;
    if (sys.bodies.some(function (b) { return b.habitable || b.type === 'terran' || b.type === 'ocean'; })) bare = false;
  });
  check('nobody holds one, whatever the caller asks, and there is no port', empty);
  check('the system page says why', notes);
  check('each has its remnant belt', belts);
  check('rich in fissiles', rich);
  check('and in rare metals', rare.length && Math.min.apply(null, rare) > 0.4, rare.map(function (x) { return x.toFixed(2); }).join(' '));
  check('no world round one is living', bare);
  check('its worlds read the r-process', /r-process/.test(Survey.metallicityReading(0.2, 'mag').line) &&
        Survey.metalFactor(0, 'rare', 'mag') === Survey.metalFactor(0, 'rare', 'ns'));
  var o = { faction: gal.factions[0], allFactions: gal.factions };
  var forced = Gen.generateSystem(mags[0].seed, o);
  check('even handed a faction', forced.empty && !(forced.ports || []).length && o.empty === undefined);
})();

section('--- 4. the galaxy ---');
(function () {
  ['kawartha', 'tamarack', 'quill'].forEach(function (seed) {
    var g = Galaxy.build(seed), plain = Galaxy.build(seed, { noMagnetars: true });
    var head = g.stars.slice(0, plain.stars.length);
    check(seed + ': every 1.8.0 star is where it was, stranger suns included',
          head.length === plain.stars.length && JSON.stringify(head) === JSON.stringify(plain.stars));
    var m = g.stars.slice(plain.stars.length);
    check(seed + ': the magnetars come after, ids continuing',
          m.length === Galaxy.MAGNETARS_PER_MAP && m.every(function (s, i) { return s.exotic === 'mag' && s.id === 's' + (plain.stars.length + i); }));
    var hop = true, worst = 99, nobody = true;
    m.forEach(function (x) {
      var near = Infinity;
      plain.stars.forEach(function (s) {
        if (!s.factionId && !s.restricted && !s.blackSite && !s.exotic) near = Math.min(near, dist(s, x));
      });
      if (near > Galaxy.MAGNETAR_HOP[1] + 1e-9) hop = false;
      g.stars.forEach(function (s) { if (s !== x) worst = Math.min(worst, dist(s, x)); });
      if (x.factionId) nobody = false;
    });
    check(seed + ': each a hop from an unclaimed star', hop);
    check(seed + ': none on top of another star', worst >= Galaxy.MIN_SEPARATION * 1.5 - 1e-9 || worst >= 1.65 - 1e-9, 'closest ' + worst.toFixed(2) + ' ly');
    check(seed + ': nobody holds one', nobody);
    check(seed + ': none off the map (inside the cluster rim)',
          m.every(function (x) { return Math.hypot(x.x, x.y) <= g.radius + 1e-9; }));
  });
})();

section('--- 5. same seed, same magnetars ---');
(function () {
  var a = Galaxy.build('kawartha').stars.filter(function (s) { return s.exotic === 'mag'; });
  check('built twice, identical', JSON.stringify(a) === JSON.stringify(mags));
  var s1 = Gen.generateSystem(a[0].seed, Galaxy.systemOpts(gal, a[0])), s2 = Gen.generateSystem(a[0].seed, Galaxy.systemOpts(gal, a[0]));
  check('and so are their systems', JSON.stringify(s1.bodies.map(function (x) { return [x.id, x.name, x.mass, x.type]; })) ===
        JSON.stringify(s2.bodies.map(function (x) { return [x.id, x.name, x.mass, x.type]; })) &&
        JSON.stringify(s1.belts.map(function (x) { return [x.id, x.inner, x.outer, x.metal]; })) ===
        JSON.stringify(s2.belts.map(function (x) { return [x.id, x.inner, x.outer, x.metal]; })));
})();

console.log('\nmagnetars: ' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
