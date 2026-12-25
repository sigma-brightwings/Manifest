/* Warships and service ships are drawn at their hulls' own lengths
 * (2026-12-23). Astra asked for the ships to be smaller too, since they
 * don't need to be that big, then "Shrink warships only". They had been 1.5 to 6.5
 * times the hull they fly - a 240 m cutter fitted at 37 m, a 520 m capital
 * you walk at 150 m. This holds each patrol class's size to its hull's
 * fitted length, so a hull refit moves the sky with it or fails here, and
 * checks the freight classes were left alone (the economy reads them).
 */
global.window = global.window || global;
['vec3', 'rng', 'kepler', 'economy', 'generate', 'sim'].forEach(function (m) { require('../src/' + m + '.js'); });
var Combat = require('../src/combat.js');
require('../src/hulls.js');
require('../src/render.js');
var Gen = global.Generate || require('../src/generate.js');
var R = global.Render;

var pass = 0, fail = 0;
function ok(c, m) { if (c) { pass++; console.log('ok   ' + m); } else { fail++; console.log('FAIL ' + m); } }

/* The hull each class flies, by its mesh key in the catalogue. */
function hullFor(mesh) {
  for (var id in Combat.HULLS) if (Combat.HULLS[id].mesh === mesh) return id;
  return null;
}
var P = Gen.PATROL_CLASSES;
['police', 'merc', 'pirate', 'navy', 'capital', 'tender', 'tug'].forEach(function (cls) {
  var hid = hullFor(cls), lenM = hid ? R.hullLength(hid) * 1000 : NaN, sizeM = P[cls].size * 1000;
  ok(hid && Math.abs(lenM - sizeM) < 1,
     cls + ' is drawn at its hull\'s length: ' + sizeM.toFixed(0) + ' m against ' + hid + ' ' + lenM.toFixed(0) + ' m');
});
var hh = hullFor('enforcer_heavy'), hl = R.hullLength(hh) * 1000;
ok(Math.abs(Gen.HEAVY_SPEC.size * 1000 - hl) < 1, 'the Syndicate heavy is drawn at ' + hh + '\'s ' + hl.toFixed(0) + ' m');
ok(Math.abs(P.capital.size * 1000 - 150) < 1, 'a capital is 150 m, the length you walk her at');

/* Freight was not asked to shrink: its size is its hold. */
var src = require('fs').readFileSync(require('path').join(__dirname, '../src/generate.js'), 'utf8');
[['freighter', '0.120'], ['tanker', '0.150'], ['hauler', '0.090'], ['liner', '0.145'], ['bulk', '0.230']].forEach(function (p) {
  ok(new RegExp('\\b' + p[0] + ':\\s*\\{ size: ' + p[1].replace('.', '\\.')).test(src), p[0] + ' keeps its size (' + p[1] + ' km)');
});

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
