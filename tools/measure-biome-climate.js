/* measure-biome-climate.js - do the biomes follow the climate? (2026-11-22)
 *
 *     node tools/measure-biome-climate.js
 *
 * Over the terran and ocean worlds of four galaxies: the land's mean
 * biome moisture by latitude band, and the share of land that is dry
 * (desert or steppe) - once with the moisture from noise alone (the old
 * way, climMix 0) and once tied to the climate. Tied, the dry belts at
 * about 30 degrees should be the driest land and the rain belt the
 * wettest; and the correlation between biome moisture and the climate's
 * wetness should rise.
 */
global.window = global.window || global;
require('../src/vec3.js'); require('../src/rng.js'); require('../src/kepler.js'); require('../src/economy.js');
var Gen = require('../src/generate.js'); var Galaxy = require('../src/galaxy.js'); require('../src/rings.js');
require('../src/sim.js'); var W = require('../src/weather.js');
var worlds = [];
['kawartha', 'elsewhere', 'holton', 'mirven'].forEach(function (g) {
  var gal = Galaxy.build(g);
  for (var s = 0; s < 14; s++) {
    var sy = Gen.generateSystem(gal.stars[s].seed, Galaxy.systemOpts(gal, gal.stars[s]));
    sy.bodies.forEach(function (b) { if ((b.type === 'terran' || b.type === 'ocean') && W.climateOn(b)) worlds.push(b); });
  }
});
var dirs = [];
for (var k = 0; k < 900; k++) {
  var z = 1 - 2 * (k + 0.5) / 900, r = Math.sqrt(1 - z * z), ph = k * 2.39996;
  dirs.push({ x: r * Math.cos(ph), y: r * Math.sin(ph), z: z });
}
var DRY = { desert: 1, steppe: 1, savanna: 1 };
function run(mix) {
  W.BIOME.climMix = mix;
  var bands = [0, 15, 25, 35, 50, 65, 90].map(function () { return { m: 0, n: 0, dry: 0 }; });
  var sx = 0, sy = 0, sxx = 0, syy = 0, sxy = 0, nn = 0;
  worlds.forEach(function (b) {
    var k2 = W.spinAxis(b);
    dirs.forEach(function (p) {
      var g = W.terrainAt(b, p, null);
      if (!g || g.sea > 0.5 || g.ice > 0.5) return;
      var bio = W.biomeAt(b, p, W.elevationAt(b, p), g.sea || 0, g.ice || 0, null);
      if (bio.snow > 0.5 || bio.rock > 0.5) return;
      var lat = Math.abs(Math.asin(p.x * k2.x + p.y * k2.y + p.z * k2.z)) * 180 / Math.PI;
      var bi = lat < 15 ? 0 : lat < 25 ? 1 : lat < 35 ? 2 : lat < 50 ? 3 : lat < 65 ? 4 : 5;
      bands[bi].m += bio.m; bands[bi].n++; if (DRY[bio.name]) bands[bi].dry++;
      var cw = W.climateAtFixed(b, p, 0).wet;
      sx += cw; sy += bio.m; sxx += cw * cw; syy += bio.m * bio.m; sxy += cw * bio.m; nn++;
    });
  });
  var corr = (nn * sxy - sx * sy) / Math.sqrt((nn * sxx - sx * sx) * (nn * syy - sy * sy));
  return { bands: bands, corr: corr, n: nn };
}
var labels = ['0-15', '15-25', '25-35', '35-50', '50-65', '65+'];
[0, 0.65].forEach(function (mix) {
  var R = run(mix);
  console.log((mix ? 'tied to the climate (climMix ' + mix + ')' : 'noise alone (the old way)') + ' - ' + worlds.length + ' worlds, ' + R.n + ' land samples, corr(moisture, climate) ' + R.corr.toFixed(2));
  R.bands.slice(0, 6).forEach(function (bd, i) {
    console.log('   ' + (labels[i] + '      ').slice(0, 7) + ' moisture ' + (bd.n ? (bd.m / bd.n).toFixed(2) : ' -  ') + '   dry land ' + (bd.n ? (100 * bd.dry / bd.n).toFixed(0) + '%' : '-'));
  });
});
