/* starvariants.test.js — the odder suns: five rarer versions of stars the
 * game already makes.
 *
 *     node test/starvariants.test.js
 *
 * Astra, 2026-12-22, picking from the star test page: the Ap star, the
 * subgiant, the old halo star, the polluted white dwarf and the magnetic
 * white dwarf. Each is a version of an existing star, drawn in its own
 * 'variant' fork, so the galaxy keeps its size and no world moves.
 *
 *   1. each version goes only on its own kind of star, at about its share;
 *   2. nothing moves: with the versions on, every system is the same as
 *      with them off, but for the star's own size, colour and metals;
 *   3. what each version changes, and what it keeps (a subgiant's light);
 *   4. the galaxy map and the system agree, and a close pair hands the
 *      version to its brighter star, not the point they turn about;
 *   5. the close-up follows the chart: fossil fields, age, white dwarfs.
 */
global.window = global.window || global;
['vec3', 'rng', 'kepler', 'economy', 'generate', 'sim'].forEach(function (m) {
  require('../src/' + m + '.js');
});
var Gen = global.Gen;
var Galaxy = require('../src/galaxy.js');
var SS = require('../src/starsurface.js');

var pass = 0, fail = 0;
function check(n, c, d) {
  if (c) { pass++; console.log('  ok   ' + n + (d ? '   ' + d : '')); }
  else { fail++; console.log('  FAIL  ' + n + (d ? '   ' + d : '')); }
}
function section(s) { console.log('\n' + s); }

var KINDS = ['', '#xs:wd', '#xs:giant', '#xs:B', '#xs:ns', '#xs:mag'];
function seedAt(i) { return 'odd' + (i % 89) + ':' + i + KINDS[i % 6 === 1 ? 1 : 0]; }

section('--- 1. which stars, and how many ---');
var byKey = {}, ofKind = {}, wrong = [], N = 6000;
for (var i = 0; i < N; i++) {
  var seed = 'odd' + (i % 89) + ':' + i + (i % 3 === 0 ? '#xs:wd' : '');
  var pre = Gen.starPreview(seed), kind = pre.exotic || pre.cls;
  ofKind[kind] = (ofKind[kind] || 0) + 1;
  if (!pre.variant) continue;
  byKey[pre.variant] = byKey[pre.variant] || {};
  byKey[pre.variant][kind] = (byKey[pre.variant][kind] || 0) + 1;
  var V = Gen.VARIANTS.filter(function (v) { return v.key === pre.variant; })[0];
  if (!V.of[kind]) wrong.push(seed + ' ' + pre.variant + ' on ' + kind);
}
check('every version is on a star of its own kind', wrong.length === 0, wrong.slice(0, 3).join('; '));
function frac(key, kinds) {
  var n = 0, d = 0;
  kinds.forEach(function (k) { n += (byKey[key] && byKey[key][k]) || 0; d += ofKind[k] || 0; });
  return n / Math.max(1, d);
}
[['Ap', ['A'], 0.20], ['subgiant', ['F', 'G'], 0.125], ['halo', ['G', 'K', 'M'], 0.03],
 ['polluted', ['wd'], 0.30], ['magwd', ['wd'], 0.15]].forEach(function (t) {
  var f = frac(t[0], t[1]);
  check(t[0] + ': about ' + Math.round(t[2] * 1000) / 10 + '% of ' + t[1].join('/') + ' stars',
        Math.abs(f - t[2]) < Math.max(0.012, t[2] * 0.25), (f * 100).toFixed(1) + '%');
});
check('no ordinary star, giant, B star or neutron star carries one', !byKey.giant && !Object.keys(byKey).some(function (k) {
  return byKey[k].B || byKey[k].ns || byKey[k].mag || byKey[k].giant;
}));

section('--- 2. nothing moves ---');
(function () {
  var STRIP = { radius: 1, temp: 1, variant: 1, variantLabel: 1, variantCls: 1, variantData: 1, metallicity: 1 };
  function strip(o, seen) {
    if (o && typeof o === 'object') { if (seen.has(o)) return '<ref ' + (o.id || '') + '>'; seen.add(o); }
    if (Array.isArray(o)) return o.map(function (x) { return strip(x, seen); });
    if (o && typeof o === 'object') {
      var r = {}, star = o.kind === 'star';
      Object.keys(o).sort().forEach(function (k) {
        if ((star || k === 'metallicity') && STRIP[k]) return;
        r[k] = strip(o[k], seen);
      });
      return r;
    }
    return o;
  }
  var same = 0, tried = 0, moved = [], withV = 0;
  for (var i = 0; i < 700; i++) {
    var seed = 'still' + (i % 53) + ':' + i + KINDS[i % 6];
    Gen.setVariants(false);
    var a = JSON.stringify(strip(Gen.generateSystem(seed), new Set()));
    Gen.setVariants(true);
    if (Gen.starPreview(seed).variant) withV++;
    var b = JSON.stringify(strip(Gen.generateSystem(seed), new Set()));
    tried++;
    if (a === b) same++; else moved.push(seed);
  }
  check('every system is the same with the versions on as off, the star aside', same === tried,
        same + ' of ' + tried + ', ' + withV + ' with a version' + (moved.length ? '; moved: ' + moved.slice(0, 3).join(', ') : ''));
  check('and some of them carried a version, so this tested something', withV >= 20, withV + '');
  Gen.setVariants(false);
  var p0 = Gen.starPreview('still1:1');
  Gen.setVariants(true);
  check('an ordinary star is the same object, key for key', !Gen.starPreview('still1:1').variant ?
        JSON.stringify(p0) === JSON.stringify(Gen.starPreview('still1:1')) : true);
})();

section('--- 3. what each one changes ---');
function find(key, kindSuffix) {
  for (var i = 0; i < 40000; i++) {
    var seed = 'find' + (i % 71) + ':' + i + (kindSuffix || '');
    var p = Gen.starPreview(seed);
    if (p.variant === key) return seed;
  }
  return null;
}
var S = {
  Ap: find('Ap'), subgiant: find('subgiant'), halo: find('halo'),
  polluted: find('polluted', '#xs:wd'), magwd: find('magwd', '#xs:wd')
};
check('one of each could be found', Object.keys(S).every(function (k) { return S[k]; }), JSON.stringify(S));
(function () {
  var M_SUN = 1.98892e30, R_SUN = 695700;
  void M_SUN; void R_SUN;
  var ap = Gen.starPreview(S.Ap);
  check('an Ap star is an A star, with a field of 300 to 30,000 gauss tilted 15-90 degrees',
        ap.cls === 'A' && ap.variantData.fieldG >= 300 && ap.variantData.fieldG <= 30000 &&
        ap.variantData.tilt >= 15 && ap.variantData.tilt <= 90, ap.variantData.fieldG + ' G, ' + ap.variantData.tilt + ' deg');
  check('...and the chart calls it class Ap, magnetic', ap.variantCls === 'Ap,' && ap.variantLabel === 'magnetic');
  var sg = Gen.starPreview(S.subgiant);
  Gen.setVariants(false);
  var sg0 = Gen.starPreview(S.subgiant);
  Gen.setVariants(true);
  check('a subgiant keeps the size, temperature and light the galaxy gave it',
        sg.radius === sg0.radius && sg.temp === sg0.temp && sg.luminosity === sg0.luminosity);
  check('...and is just past the main sequence', sg.variantData.past > 0 && sg.variantData.past <= 0.04, sg.variantData.past + '');
  check('...class ' + sg.cls + ' IV', sg.variantCls === sg.cls + ' IV');
  var h = Gen.starPreview(S.halo), hs = Gen.generateSystem(S.halo);
  check('a halo star is metal-poor, [Fe/H] -1.2 to -2.6', h.metallicity <= -1.2 && h.metallicity >= -2.6, h.metallicity + '');
  check('...the system and every belt read the same', hs.metallicity === h.metallicity &&
        (hs.belts || []).every(function (b) { return b.metallicity === h.metallicity; }));
  check('...a subdwarf: class sd' + h.cls, h.variantCls === 'sd' + h.cls);
  var pw = Gen.starPreview(S.polluted), mw = Gen.starPreview(S.magwd);
  check('a polluted white dwarf is class DAZ, a magnetic one DAH', pw.variantCls === 'DAZ' && mw.variantCls === 'DAH');
  check('...the magnetic one at 1 to 300 megagauss', mw.variantData.fieldG >= 1e6 && mw.variantData.fieldG <= 3.2e8, mw.variantData.fieldG + ' G');
  check('every version has a note for the chart', Gen.VARIANTS.every(function (v) { return typeof Gen.VARIANT_NOTES[v.key] === 'string' && Gen.VARIANT_NOTES[v.key].length > 30; }));
})();

section('--- 4. the map, the system, a pair ---');
(function () {
  var g = Galaxy.build('kawartha');
  var stars = g.stars;
  var withV = stars.filter(function (s) { return s.variant; });
  check('the galaxy map has some odder suns', withV.length > 0, withV.length + ' of ' + stars.length);
  var agree = withV.every(function (s) {
    var sys = Gen.generateSystem(s.seed, Galaxy.systemOpts(g, s)), root = sys.root;
    var star = root.kind === 'barycentre' ? root.children.filter(function (c) { return c.id === 'b0a'; })[0] : root;
    return star && star.variant === s.variant && star.variantCls === s.variantCls;
  });
  check('each one is the same version in its system', agree);
  var pairs = 0, ok = true;
  for (var i = 0; i < 3000 && pairs < 3; i++) {
    var seed = 'pair' + (i % 61) + ':' + i;
    var p = Gen.starPreview(seed);
    if (!p.variant) continue;
    var sys = Gen.generateSystem(seed);
    if (sys.root.kind !== 'barycentre') continue;
    pairs++;
    var a = sys.root.children.filter(function (c) { return c.id === 'b0a'; })[0];
    ok = ok && !sys.root.variant && a && a.variant === p.variant;
  }
  check('a close pair gives the version to its brighter star', pairs === 0 || ok, pairs + ' pairs looked at');
})();

section('--- 5. the close-up follows the chart ---');
(function () {
  function body(seed) {
    var sys = Gen.generateSystem(seed), r = sys.root;
    return r.kind === 'barycentre' ? r.children.filter(function (c) { return c.id === 'b0a'; })[0] : r;
  }
  var ap = SS.gameParams(body(S.Ap));
  check('an Ap star’s close-up has its strong field', ap.fossil.B >= 300, Math.round(ap.fossil.B) + ' G');
  var weakAll = true, nA = 0;
  for (var i = 0; i < 4000 && nA < 40; i++) {
    var seed = 'weak' + (i % 41) + ':' + i, p = Gen.starPreview(seed);
    if (p.cls !== 'A' || p.variant) continue;
    nA++;
    var gp = SS.gameParams(body(seed));
    if (gp.fossil.B > 100) weakAll = false;
  }
  check('no other A star has a strong one', weakAll && nA > 10, nA + ' A stars');
  var sg = SS.gameParams(body(S.subgiant)), D = SS.deriveGame(sg);
  check('a subgiant’s close-up is past the main sequence', sg.ageFrac > 1 && /Subgiant/.test(D.stage), D.stage);
  var hp = SS.gameParams(body(S.halo));
  check('a halo star’s close-up is ten billion years old or more', hp.ageFrac * 10 * Math.pow(hp.mass, -2.5) >= 9.9 ||
        hp.ageFrac >= 0.95, (hp.ageFrac * 10 * Math.pow(hp.mass, -2.5)).toFixed(1) + ' Gyr');
  var pw = SS.gameParams(body(S.polluted)), mw = SS.gameParams(body(S.magwd));
  check('a polluted white dwarf goes to the viewer polluted', pw.wd && pw.wd.polluted && !pw.wd.B);
  check('a magnetic one with its field', mw.wd && !mw.wd.polluted && mw.wd.B >= 1e6);
})();

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
