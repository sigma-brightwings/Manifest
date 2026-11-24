/* map-biomes.cjs - a world's surface as a flat map, from Weather.terrainAt
 * and biomeAt (the CPU's copy of what the shader paints), old moisture
 * beside new (2026-11-22).
 *
 *     node tools/map-biomes.cjs <outdir> [worldName ...]
 *
 * Writes <outdir>/biomes-<name>.png: top, noise-only moisture (climMix 0);
 * bottom, tied to the climate. Equirectangular, north up, longitude
 * increasing to the right.
 */
global.window = global.window || global;
require('../src/vec3.js'); require('../src/rng.js'); require('../src/kepler.js'); require('../src/economy.js');
const Gen = require('../src/generate.js'), Galaxy = require('../src/galaxy.js'); require('../src/rings.js');
require('../src/sim.js'); const W = require('../src/weather.js');
const sharp = require('sharp'), path = require('path');
const out = process.argv[2], want = process.argv.slice(3).filter(a => a !== '--hot');
const gal = Galaxy.build('kawartha'), worlds = [];
for (let s = 0; s < 60; s++) {
  const sy = Gen.generateSystem(gal.stars[s].seed, Galaxy.systemOpts(gal, gal.stars[s]));
  sy.bodies.forEach(b => { if (W.climateOn(b) && W.BIOME.worlds[b.type]) worlds.push(b); });
}
let pick = want.length ? worlds.filter(b => want.indexOf(b.name) >= 0) : [];
if (!pick.length) {
  /* The terran with the most land, and Mirven II. */
  const land = b => { let n = 0; for (let i = 0; i < 400; i++) { const z = 1 - 2 * (i + 0.5) / 400, r = Math.sqrt(1 - z * z), a = i * 2.39996;
    if (W.elevationAt(b, { x: r * Math.cos(a), y: r * Math.sin(a), z }) > W.terrainOf(b).ocean) n++; } return n; };
  const ter = worlds.filter(b => b.type === 'terran').sort((a, b) => land(b) - land(a));
  pick = [ter[0], worlds.find(b => b.name === 'Mirven II')].filter(Boolean);
}
/* --hot (2026-11-22): top without the heat drying the ground (hotDry 0),
 * bottom with it, on the worlds with the most hot land. */
const HOT = process.argv.indexOf('--hot') >= 0, DRY = W.BIOME.hotDry, MIX = W.BIOME.climMix;
if (HOT) {
  const hotLand = b => { let n = 0; for (let i = 0; i < 600; i++) { const z = 1 - 2 * (i + 0.5) / 600, r = Math.sqrt(1 - z * z), a = i * 2.39996;
    const p = { x: r * Math.cos(a), y: r * Math.sin(a), z }, g = W.terrainAt(b, p, null);
    if ((g.sea || 0) > 0.5 || (g.ice || 0) > 0.5) continue;
    if (W.biomeAt(b, p, W.elevationAt(b, p), 0, 0, null).t >= 5 / 6) n++; } return n; };
  pick = worlds.filter(b => b.type === 'terran' || b.type === 'ocean').map(b => [b, hotLand(b)])
    .sort((a, b) => b[1] - a[1]).slice(0, 2).map(x => x[0]);
}
const Wd = 360, Hd = 180;
function render(b, mix) {
  if (HOT) { W.BIOME.climMix = MIX; W.BIOME.hotDry = mix ? DRY : 0; }
  else W.BIOME.climMix = mix;
  const k = W.spinAxis(b), F = W.flowFrame(k), buf = Buffer.alloc(Wd * Hd * 3);
  const T = W.terrainOf(b), seaC = (T.sea || '#1f5586').match(/\w\w/g).map(h => parseInt(h, 16));
  for (let y = 0; y < Hd; y++) for (let x = 0; x < Wd; x++) {
    const lat = (90 - (y + 0.5)) * Math.PI / 180, lon = (x + 0.5) * Math.PI / 180;
    const cl = Math.cos(lat), p = { x: cl * (Math.cos(lon) * F.e1.x + Math.sin(lon) * F.e2.x) + Math.sin(lat) * k.x,
      y: cl * (Math.cos(lon) * F.e1.y + Math.sin(lon) * F.e2.y) + Math.sin(lat) * k.y,
      z: cl * (Math.cos(lon) * F.e1.z + Math.sin(lon) * F.e2.z) + Math.sin(lat) * k.z };
    const e = W.elevationAt(b, p), g = W.terrainAt(b, p, null);
    let c;
    if ((g.sea || 0) > 0.5) c = seaC;
    else if ((g.ice || 0) > 0.5) c = [235, 240, 248];
    else { const bio = W.biomeAt(b, p, e, g.sea || 0, g.ice || 0, null); c = bio.rgb.map(v => Math.round(255 * Math.max(0, Math.min(1, v * (0.82 + 0.34 * e))))); }
    const i = (y * Wd + x) * 3; buf[i] = c[0]; buf[i + 1] = c[1]; buf[i + 2] = c[2];
  }
  return buf;
}
(async () => {
  require('fs').mkdirSync(out, { recursive: true });
  for (const b of pick) {
    const a = render(b, 0), c = render(b, 0.65);
    const both = Buffer.concat([a, Buffer.alloc(Wd * 4 * 3, 0), c]);
    await sharp(both, { raw: { width: Wd, height: Hd * 2 + 4, channels: 3 } }).resize(Wd * 3).png()
      .toFile(path.join(out, (HOT ? 'deserts-' : 'biomes-') + b.name.replace(/\W+/g, '_') + '.png'));
    console.log('wrote ' + b.name + ' (' + b.type + ')');
  }
})();
