/* measure-deserts.js - how much of a world's hottest land is desert
 * (2026-11-22, Astra: deserts "about 20% of the planet's hottest").
 *
 *     node tools/measure-deserts.js
 *
 * Land in the hottest temperature band (t >= 5/6, the grid's hot row: the
 * band whose names are desert, savanna and rainforest), over terran and
 * ocean worlds in four galaxies: what share is desert, and where it sits.
 */
global.window = global.window || global;
require('../src/vec3.js'); require('../src/rng.js'); require('../src/kepler.js'); require('../src/economy.js');
var Gen = require('../src/generate.js'); var Galaxy = require('../src/galaxy.js'); require('../src/rings.js');
require('../src/sim.js'); var W = require('../src/weather.js');
if (process.argv[2] != null) W.BIOME.hotDry = +process.argv[2];   // sweep: node tools/measure-deserts.js 0.5
if (process.argv[3] != null) W.BIOME.hotHi = +process.argv[3];
var rf = 0;
var worlds = [];
['kawartha', 'elsewhere', 'holton', 'mirven'].forEach(function (g) {
  var gal = Galaxy.build(g);
  for (var s = 0; s < 14; s++) {
    var sy = Gen.generateSystem(gal.stars[s].seed, Galaxy.systemOpts(gal, gal.stars[s]));
    sy.bodies.forEach(function (b) { if ((b.type === 'terran' || b.type === 'ocean') && W.climateOn(b)) worlds.push(b); });
  }
});
var dirs = [];
for (var k = 0; k < 1500; k++) {
  var z = 1 - 2 * (k + 0.5) / 1500, r = Math.sqrt(1 - z * z), ph = k * 2.39996;
  dirs.push({ x: r * Math.cos(ph), y: r * Math.sin(ph), z: z });
}
var ms = [];
var hot = 0, des = 0, sav = 0, land = 0, desAll = 0, worldsHot = 0, lat = [0, 0, 0, 0];
worlds.forEach(function (b) {
  var k2 = W.spinAxis(b), wh = 0;
  dirs.forEach(function (p) {
    var g = W.terrainAt(b, p, null);
    if ((g.sea || 0) > 0.5 || (g.ice || 0) > 0.5) return;
    var bio = W.biomeAt(b, p, W.elevationAt(b, p), g.sea || 0, g.ice || 0, null);
    land++;
    if (bio.name === 'desert') desAll++;
    if (bio.t < 5 / 6 || bio.snow > 0.5 || bio.rock > 0.5 || bio.wet > 0.5) return;
    hot++; wh++; ms.push(bio.m);
    if (bio.name === 'desert') {
      des++;
      var la = Math.abs(Math.asin(p.x * k2.x + p.y * k2.y + p.z * k2.z)) * 180 / Math.PI;
      lat[la < 15 ? 0 : la < 25 ? 1 : la < 40 ? 2 : 3]++;
    }
    if (bio.name === 'savanna') sav++;
    if (bio.name === 'rainforest') rf++;
  });
  if (wh) worldsHot++;
});
console.log(worlds.length + ' worlds, ' + worldsHot + ' with hot land; land samples ' + land + ', hot ' + hot + ' (' + (100 * hot / land).toFixed(0) + '% of land)');
console.log('of the hot land: desert ' + (100 * des / hot).toFixed(1) + '%, savanna ' + (100 * sav / hot).toFixed(1) + '%, rainforest ' + (100 * rf / hot).toFixed(1) + '%  (hotDry ' + W.BIOME.hotDry + ', hotHi ' + W.BIOME.hotHi + ')');
console.log('desert of all land: ' + (100 * desAll / land).toFixed(1) + '%');
ms.sort(function (a, b) { return a - b; });
console.log('hot-land moisture quantiles: ' + [0.05, 0.1, 0.2, 0.3, 0.5, 0.7, 0.9].map(function (q) { return q + ':' + ms[Math.floor(q * ms.length)].toFixed(2); }).join(' '));
console.log('hot desert by latitude: 0-15 ' + lat[0] + ', 15-25 ' + lat[1] + ', 25-40 ' + lat[2] + ', 40+ ' + lat[3]);
