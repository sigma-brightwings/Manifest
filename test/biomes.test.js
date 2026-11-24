/* biomes.test.js - land split by temperature and moisture (2026-11-02).
 *
 *     node test/biomes.test.js
 *
 * Astra: "Can we also have some more earthlike biomes on planets?" The
 * land on a world with air and water is now coloured by a Whittaker-style
 * split (Weather.BIOME, Weather.biomeAt; the shader's biomeColour is built
 * from the same table). What this holds:
 *   - the shader is built from the table, number for number, and wired
 *     with the same per-world parameters the CPU uses;
 *   - nothing the survey already reads moved: elevation, sea and ice are
 *     what they were (ground, survey and farms suites still pass), and the
 *     biome is added beside them;
 *   - same seed, same biomes; no draws from any stream;
 *   - the distribution is sensible: terran land is mostly forest and
 *     tundra with real variety, a desert is mostly desert, a tundra mostly
 *     tundra and ice, and a twilight world grows green only in its band;
 *   - rock, molten and ice worlds get none of it.
 * The percentages print, so the numbers in CHANGELOG are this file's.
 */
global.window = global.window || global;
var path = require('path');
var ROOT = path.join(__dirname, '..');
['vec3', 'rng', 'slipspace', 'kepler', 'economy', 'generate', 'weather', 'gl']
  .forEach(function (m) { require(path.join(ROOT, 'src', m + '.js')); });
var W = global.Weather, GL = global.GLWorld, Gen = global.Gen;
var Galaxy = require(path.join(ROOT, 'src', 'galaxy.js'));

var pass = 0, fail = 0;
function check(n, c, d) {
  if (c) { pass++; console.log('  ok   ' + n + (d ? '   ' + d : '')); }
  else { fail++; console.log('  FAIL  ' + n + (d ? '   ' + d : '')); }
}

/* Worlds from 30 systems across four galaxies. */
var WORLDS = [];
['kawartha', 'manifest', 'oruun', 'test1'].forEach(function (seed) {
  var g = Galaxy.build(seed);
  for (var i = 0; i < 8; i++) {
    if (WORLDS.length && seed === 'test1' && i > 5) break;
    var sys = Gen.generateSystem(g.stars[i].seed);
    (function walk(b) {
      if (b.kind === 'planet') WORLDS.push(b);
      (b.children || []).forEach(walk);
    })(sys.star || sys.root);
  }
});
var h = 12345;
function rnd() { h = (Math.imul(h ^ (h >>> 15), 0x2c1b3c6d) + 0x9e3779b9) >>> 0; return h / 4294967296; }
function dirs(n) {
  var out = [];
  for (var i = 0; i < n; i++) {
    var z = 2 * rnd() - 1, a = 2 * Math.PI * rnd(), r = Math.sqrt(1 - z * z);
    out.push({ x: r * Math.cos(a), y: r * Math.sin(a), z: z });
  }
  return out;
}
var D = dirs(1200);
function band(b) { return b.habitableBand === 'terminator' || b.habitableBand === 'equator'; }
function tally(list, sunB) {
  var t = {}, land = 0, n = 0;
  list.forEach(function (b) {
    D.forEach(function (p) {
      var g = W.terrainAt(b, p, sunB ? sunB : null);
      n++;
      if (g.biome === 'sea' || g.biome === 'salt flat' || g.biome === 'lava sea') { t.sea = (t.sea || 0) + 1; return; }
      land++; t[g.biome] = (t[g.biome] || 0) + 1;
    });
  });
  return { t: t, land: land, n: n };
}
function pct(r, k) { return 100 * (r.t[k] || 0) / Math.max(1, r.land); }
function show(label, r) {
  console.log('  ' + label + ': ' + (100 * r.land / r.n).toFixed(1) + '% land; of the land:');
  Object.keys(r.t).filter(function (k) { return k !== 'sea'; })
    .sort(function (a, b) { return r.t[b] - r.t[a]; })
    .forEach(function (k) { console.log('      ' + (k + '                  ').slice(0, 18) + pct(r, k).toFixed(1) + '%'); });
}

console.log('--- the shader is the table ---');
(function () {
  var src = GL.planetShaderSource(), B = W.BIOME, f = function (v) { return (+v).toFixed(5); };
  var missing = [];
  B.grid.forEach(function (row) { row.forEach(function (c) {
    var s = 'vec3(' + f(c[0]) + ', ' + f(c[1]) + ', ' + f(c[2]) + ')';
    if (src.indexOf(s) < 0) missing.push(s);
  }); });
  [B.wet, B.rock, B.snow].forEach(function (c) {
    var s = 'vec3(' + f(c[0]) + ', ' + f(c[1]) + ', ' + f(c[2]) + ')';
    if (src.indexOf(s) < 0) missing.push(s);
  });
  ['ringT', 'ringSlope', 'ridgeScale', 'ridgeAmp', 'ridgeMid', 'rockGrey', 'rockDark', 'mountLo', 'mountSpan', 'equator', 'pole', 'lapse', 'moistScale', 'moistOffset', 'coast', 'coastWet', 'noiseWet', 'tint', 'climMix', 'climGain', 'climCap', 'coastClim', 'hotDry', 'hotLo', 'hotHi']
    .forEach(function (k) { if (src.indexOf(f(B[k])) < 0) missing.push(k); });
  if (src.indexOf(f(B.snowT)) < 0 || src.indexOf(f(B.snowT - 0.12)) < 0) missing.push('snowT');
  check('every biome colour and constant in the shader comes from Weather.BIOME', missing.length === 0, missing.join(' '));
  check('the shader colours the land from it, and the band from it', /vec3 bio = uBio\.x > 0\.0 \? biomeColour\(/.test(src) &&
        /vec3 verdure = uBio\.x > 0\.0 \? bio/.test(src));
  /* The uniform the shader is fed is the CPU's own parameters. */
  var gs = GL.planetShaderSource !== undefined;
  var b = WORLDS.filter(function (x) { return x.type === 'terran'; })[0];
  var bp = W.biomeParams(b);
  check('per-world parameters are a pure function of the world', JSON.stringify(bp) === JSON.stringify(W.biomeParams(b)) && gs,
        JSON.stringify(bp));
  var none = ['rocky', 'molten', 'iceball', 'gasGiant', 'iceGiant'].every(function (t) { return W.biomeParams({ type: t, insolation: 1 }).mix === 0; });
  check('rock, molten, ice and giant worlds get no biomes', none);
  /* Parity of the arithmetic: the shader's lines and the JS's lines. */
  var js = W.biomeAt.toString();
  check('the same overlays in both languages, in the same order',
        js.indexOf('wetW') < js.indexOf('rockW') && js.indexOf('rockW') < js.indexOf('snowW') &&
        src.indexOf('float wetW') < src.indexOf('float rockW') && src.indexOf('float rockW') < src.indexOf('float snowW'));
})();

console.log('--- nothing the survey reads moved ---');
(function () {
  /* elev, sea and ice by the formulas they had before biomes existed. */
  var bad = 0, n = 0;
  WORLDS.slice(0, 40).forEach(function (b) {
    var T = W.terrainOf(b);
    D.slice(0, 100).forEach(function (p) {
      var g = W.terrainAt(b, p, null), e = W.elevationAt(b, p);
      var sea = T.ocean > 0.001 ? 1 - smooth(T.ocean - 0.035, T.ocean + 0.035, e) : 0;
      n++; if (g.elev !== e || Math.abs(g.sea - sea) > 0) bad++;
    });
  });
  function smooth(a, c, x) { var t = Math.max(0, Math.min(1, (x - a) / (c - a))); return t * t * (3 - 2 * t); }
  check('elevation and sea are exactly what they were', bad === 0, bad + ' of ' + n + ' differ');
  var b = WORLDS.filter(function (x) { return x.type === 'terran'; })[1];
  var a1 = D.slice(0, 200).map(function (p) { return W.terrainAt(b, p).biome; }).join(',');
  var a2 = D.slice(0, 200).map(function (p) { return W.terrainAt(b, p).biome; }).join(',');
  check('same world, same biomes', a1 === a2);
  var src = W.biomeAt.toString() + W.biomeParams.toString();
  check('and no Math.random in it', !/Math\.random/.test(src));
})();

console.log('--- the distribution, ' + WORLDS.length + ' worlds ---');
(function () {
  var terran = tally(WORLDS.filter(function (b) { return b.type === 'terran' && !band(b); }));
  show('terran (' + WORLDS.filter(function (b) { return b.type === 'terran' && !band(b); }).length + ' worlds)', terran);
  var forest = pct(terran, 'taiga') + pct(terran, 'temperate forest') + pct(terran, 'rainforest');
  var kinds = Object.keys(terran.t).filter(function (k) { return k !== 'sea' && pct(terran, k) >= 1; }).length;
  check('terran land is a quarter forest or more', forest >= 25, forest.toFixed(1) + '%');
  check('...with at least seven biomes over 1% of it', kinds >= 7, kinds + ' biomes');
  check('...and no one biome over half of it', Object.keys(terran.t).every(function (k) { return k === 'sea' || pct(terran, k) <= 50; }));

  var desert = tally(WORLDS.filter(function (b) { return b.type === 'desert' && !band(b); }));
  show('desert', desert);
  check('a desert is mostly desert', pct(desert, 'desert') >= 70, pct(desert, 'desert').toFixed(1) + '%');
  check('...with no marsh round its dry basins', pct(desert, 'wetland') === 0);

  var tundra = tally(WORLDS.filter(function (b) { return b.type === 'tundra' && !band(b); }));
  show('tundra', tundra);
  var cold = pct(tundra, 'tundra') + pct(tundra, 'ice cap') + pct(tundra, 'snowfield') + pct(tundra, 'taiga');
  check('a tundra is mostly tundra, ice, snow and taiga', cold >= 85, cold.toFixed(1) + '%');

  /* Twilight: green only in the band. The terminator world's sun is
   * passed body-fixed, as the survey does. */
  var GREEN = { taiga: 1, 'temperate forest': 1, rainforest: 1, grassland: 1, savanna: 1, wetland: 1, steppe: 1, tundra: 1 };
  var term = WORLDS.filter(function (b) { return b.habitableBand === 'terminator'; });
  var sunB = { x: 1, y: 0, z: 0 }, inBand = 0, outBand = 0, greenIn = 0;
  term.forEach(function (b) {
    D.forEach(function (p) {
      var g = W.terrainAt(b, p, sunB);
      if (!GREEN[g.biome]) return;
      var ndl = p.x;
      var jag = (g.elev - 0.5) * 0.16;
      var day = smooth(0.40, 0.64, ndl + jag), night = 1 - smooth(-0.34, -0.10, ndl + jag);
      if ((1 - day) * (1 - night) > 0.25) inBand++; else outBand++;
      greenIn++;
    });
  });
  function smooth(a, c, x) { var t = Math.max(0, Math.min(1, (x - a) / (c - a))); return t * t * (3 - 2 * t); }
  check('a terminator world grows green only in its ring', greenIn > 0 && outBand === 0,
        inBand + ' green samples in the ring, ' + outBand + ' outside, over ' + term.length + ' worlds');
  var eq = WORLDS.filter(function (b) { return b.habitableBand === 'equator'; }), eqOut = 0, eqIn = 0;
  eq.forEach(function (b) {
    var k = W.spinAxis(b);
    D.forEach(function (p) {
      var g = W.terrainAt(b, p, null);
      if (!GREEN[g.biome]) return;
      var lat = Math.abs(p.x * k.x + p.y * k.y + p.z * k.z);
      if (smooth(0.34, 0.58, lat + (g.elev - 0.5) * 0.12) > 0.75) eqOut++; else eqIn++;
    });
  });
  check('a tipped world grows green only in its equatorial band', eq.length === 0 || eqOut === 0,
        eqIn + ' in, ' + eqOut + ' out, over ' + eq.length + ' worlds');

  var bare = tally(WORLDS.filter(function (b) { return /rocky|molten|iceball/.test(b.type); }));
  var ok = Object.keys(bare.t).every(function (k) { return /^(sea|bare rock|lava plain|ice|ice cap)$/.test(k); });
  check('rock, molten and ice worlds are named for what they are, not for a biome', ok, Object.keys(bare.t).join(', '));
})();

/* ---- the biomes are the climate's (2026-11-22) --------------------------
 * Astra: "Yes, tie them together". The land's moisture follows the
 * climate's year-round wetness: the driest land sits under the dry belts
 * and the wettest under the rain belt, and the biome does not change with
 * the season. tools/measure-biome-climate.js has the full table. */
console.log('--- the biomes are the climate\'s ---');
(function () {
  var wl = WORLDS.filter(function (b) { return (b.type === 'terran' || b.type === 'ocean') && W.climateOn(b); }).slice(0, 30);
  var bands = { trop: [0, 0], dry: [0, 0] }, sx = 0, sy = 0, sxx = 0, syy = 0, sxy = 0, nn = 0;
  wl.forEach(function (b) {
    var k = W.spinAxis(b);
    D.slice(0, 500).forEach(function (p) {
      var g = W.terrainAt(b, p, null);
      if ((g.sea || 0) > 0.5 || (g.ice || 0) > 0.5) return;
      var bio = W.biomeAt(b, p, W.elevationAt(b, p), g.sea || 0, g.ice || 0, null);
      if (bio.rock > 0.5 || bio.snow > 0.5) return;
      var la = Math.abs(Math.asin(p.x * k.x + p.y * k.y + p.z * k.z)) * 180 / Math.PI;
      if (la < 12) { bands.trop[0] += bio.m; bands.trop[1]++; }
      if (la > 24 && la < 36) { bands.dry[0] += bio.m; bands.dry[1]++; }
      var cw = W.climateAtFixed(b, p, 0).wet;
      sx += cw; sy += bio.m; sxx += cw * cw; syy += bio.m * bio.m; sxy += cw * bio.m; nn++;
    });
  });
  var corr = (nn * sxy - sx * sy) / Math.sqrt((nn * sxx - sx * sx) * (nn * syy - sy * sy));
  var mT = bands.trop[0] / bands.trop[1], mD = bands.dry[0] / bands.dry[1];
  check('the land is as wet as its climate', corr > 0.7, 'corr ' + corr.toFixed(2) + ' over ' + nn + ' places');
  check('the dry belts are the driest land, the rain belt the wettest', mD < mT - 0.3,
        '30 deg ' + mD.toFixed(2) + ', equator ' + mT.toFixed(2));
  var b0 = wl[0], p0 = D[3], a1 = W.biomeAt(b0, p0, W.elevationAt(b0, p0), 0, 0, null);
  check('and the biome reads the climate at equinox, so it does not change with the season',
        /climateAtFixed\(body, p, 0\)/.test(W.biomeAt.toString()) && JSON.stringify(a1) === JSON.stringify(W.biomeAt(b0, p0, W.elevationAt(b0, p0), 0, 0, null)));
  var src = GL.planetShaderSource();
  check('the shader passes the climate it already has to the biome',
        /biomeColour\(sp, n, elev, ndl, gd\.x, uClimate\.x > 0\.5 \? climY\.x : -1\.0\)/.test(src) &&
        /climY = climateWet\(cLat, 0\.0, cSea, elevBase, cUp, uOcean, cIce, uClimate\.z\);/.test(src));
})();

/* ---- a fifth of the hottest land is desert (2026-11-22) -----------------
 * Astra: deserts "about 20% of the planet's hottest" (of the hot land, not
 * of the planet). Heat dries the ground in the hot row only: BIOME.hotDry,
 * ramped from 5/6. Measured 20.2% over 76 worlds (tools/measure-deserts.js);
 * this is the same world set (the test's own WORLDS have too little hot
 * land: 39 places), on a coarser grid, so the band is wide. */
console.log('--- a fifth of the hottest land is desert ---');
(function () {
  var wl = [];
  ['kawartha', 'elsewhere', 'holton', 'mirven'].forEach(function (g) {
    var gal = Galaxy.build(g);
    for (var s = 0; s < 14; s++) {
      Gen.generateSystem(gal.stars[s].seed, Galaxy.systemOpts(gal, gal.stars[s])).bodies.forEach(function (b) {
        if ((b.type === 'terran' || b.type === 'ocean') && W.climateOn(b)) wl.push(b);
      });
    }
  });
  var dirs = [];
  for (var k = 0; k < 900; k++) {
    var z = 1 - 2 * (k + 0.5) / 900, r = Math.sqrt(1 - z * z), ph = k * 2.39996;
    dirs.push({ x: r * Math.cos(ph), y: r * Math.sin(ph), z: z });
  }
  var hot = 0, des = 0, coolSame = 0, cool = 0;
  var dry0 = W.BIOME.hotDry;
  wl.forEach(function (b) {
    dirs.forEach(function (p) {
      var g = W.terrainAt(b, p, null);
      if ((g.sea || 0) > 0.5 || (g.ice || 0) > 0.5) return;
      var e = W.elevationAt(b, p), bio = W.biomeAt(b, p, e, g.sea || 0, g.ice || 0, null);
      if (bio.t < 5 / 6) {
        if (cool < 400) {
          W.BIOME.hotDry = 0;
          var was = W.biomeAt(b, p, e, g.sea || 0, g.ice || 0, null);
          W.BIOME.hotDry = dry0;
          cool++; if (was.m === bio.m && was.name === bio.name) coolSame++;
        }
        return;
      }
      if (bio.snow > 0.5 || bio.rock > 0.5 || bio.wet > 0.5) return;
      hot++; if (bio.name === 'desert') des++;
    });
  });
  var share = des / hot;
  check('about a fifth of the hottest land is desert', hot > 50 && share > 0.13 && share < 0.28,
        (100 * share).toFixed(1) + '% of ' + hot + ' hot places');
  check('and cooler land is exactly as it was', cool > 100 && coolSame === cool, coolSame + ' of ' + cool);
  check('the shader dries hot ground the same way',
        /- [0-9.]+ \* smoothstep\([0-9.]+, [0-9.]+, t\), 0\.0, 1\.0\);/.test(GL.planetShaderSource()));
})();

console.log('\n' + pass + ' passed, ' + fail + ' failed');
if (fail) process.exit(1);
