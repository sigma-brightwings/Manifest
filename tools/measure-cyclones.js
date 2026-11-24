/* measure-cyclones.js - the cyclones (2026-11-22).
 *
 *     node tools/measure-cyclones.js
 *
 * Over a day of one world: how many are alive at once, where they are born
 * and how far they travel, the tropical ones and whether they are only
 * ever born over sea; and that they wind the right way for their
 * hemisphere (a point east of a northern centre is carried north, i.e.
 * anticlockwise seen from above).
 */
global.window = global.window || global;
require('../src/vec3.js'); require('../src/rng.js'); require('../src/kepler.js'); require('../src/economy.js');
var Gen = require('../src/generate.js'); var Galaxy = require('../src/galaxy.js'); require('../src/rings.js');
require('../src/sim.js'); var W = require('../src/weather.js'); require('../src/gl.js');
var GL = global.GLWorld;
var gal = Galaxy.build('kawartha'), worlds = [];
for (var s = 0; s < 40; s++) {
  var sy = Gen.generateSystem(gal.stars[s].seed, Galaxy.systemOpts(gal, gal.stars[s]));
  sy.bodies.forEach(function (b) { if (W.climateOn(b) && b.rotation) worlds.push(b); });
}
function latOf(c, ax) { return Math.asin(c.x * ax.x + c.y * ax.y + c.z * ax.z) * 180 / Math.PI; }
var b = worlds.filter(function (w) { return w.name === 'Mirven III'; })[0] || worlds[0];
var sp0 = GL.spinOf(b, 0), day = Math.abs(2 * Math.PI / sp0.windRate);
console.log(worlds.length + ' worlds with climate; looking at ' + b.name + ' (' + b.type + '), deck day ' + (day / 3600).toFixed(1) + ' h');
var counts = [], mid = 0, trop = 0, latsMid = [], latsTrop = [];
for (var i = 0; i < 400; i++) {
  var t = 5e6 + i * day / 100, sp = GL.spinOf(b, t), cs = sp.cyclones;
  counts.push(cs.length);
  cs.forEach(function (c) {
    if (c.kind === 'mid') { mid++; latsMid.push(Math.abs(latOf(c.c, sp.ax))); }
    else { trop++; latsTrop.push(Math.abs(latOf(c.c, sp.ax))); }
  });
}
function stat(a) { if (!a.length) return '-'; a.sort(function (x, y) { return x - y; }); return a[0].toFixed(0) + '..' + a[a.length - 1].toFixed(0) + ' deg'; }
console.log('alive at once: min ' + Math.min.apply(null, counts) + ' max ' + Math.max.apply(null, counts) +
            ' mean ' + (counts.reduce(function (x, y) { return x + y; }, 0) / counts.length).toFixed(1));
console.log('mid-latitude samples ' + mid + ' at ' + stat(latsMid) + ';  tropical samples ' + trop + ' at ' + stat(latsTrop));
/* Tropical worlds overall, and births over land (must be none). */
var tw = 0, tAlive = 0, overLand = 0;
worlds.forEach(function (w) {
  var T = W.terrainOf(w), sp = GL.spinOf(w, 0), d2 = Math.abs(2 * Math.PI / sp.windRate);
  if (!(T.ocean > 0.3)) return;
  tw++;
  for (var j = 0; j < 60; j++) {
    var sp2 = GL.spinOf(w, 1e6 + j * d2 / 7);
    sp2.cyclones.forEach(function (c) { if (c.kind === 'tropical') { tAlive++; if (c.life < 0.02 && W.elevationAt(w, c.c) >= T.ocean) overLand++; } });
  }
});
console.log(tw + ' worlds with open sea; tropical cyclone samples ' + tAlive + ', born over land ' + overLand);
/* Winding sense: take the first northern one and a point just east of it. */
var t9 = 5e6, sp9 = GL.spinOf(b, t9), F = W.flowFrame(sp9.ax);
var cN = sp9.cyclones.filter(function (c) { return latOf(c.c, sp9.ax) > 0 && Math.abs(c.twist) > 0.3; })[0];
if (cN) {
  var c = cN.c, ax = sp9.ax;
  var east = { x: ax.y * c.z - ax.z * c.y, y: ax.z * c.x - ax.x * c.z, z: ax.x * c.y - ax.y * c.x };
  var el = Math.hypot(east.x, east.y, east.z); east = { x: east.x / el, y: east.y / el, z: east.z / el };
  var p = { x: c.x + east.x * cN.r * 0.5, y: c.y + east.y * cN.r * 0.5, z: c.z + east.z * cN.r * 0.5 };
  var pl = Math.hypot(p.x, p.y, p.z); p = { x: p.x / pl, y: p.y / pl, z: p.z / pl };
  /* The lookup is wound by -twist*g, so the PATTERN turns by +twist*g:
   * where the lookup point goes, the pattern came from. */
  var q = W.cycloneAt(p, [cN], ax).p;
  var lookN = (q.x - p.x) * ax.x + (q.y - p.y) * ax.y + (q.z - p.z) * ax.z;
  console.log('northern cyclone twist ' + cN.twist.toFixed(2) + ': lookup east of centre moves ' + (lookN < 0 ? 'south' : 'north') +
              ', so the cloud there came from the ' + (lookN < 0 ? 'south: turning anticlockwise from above' : 'north: CLOCKWISE (wrong)'));
}
