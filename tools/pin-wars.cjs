/* pin-wars.cjs - the wars every seed has, written down (2026-12-20).
 *
 *     node tools/pin-wars.cjs                  print the pin from src/wars.js
 *     node tools/pin-wars.cjs path/to/wars.js  ... from another copy of it
 *     node tools/pin-wars.cjs --write [path]   write test/wars-pin.json
 *
 * WHY. The wars-with-faces design (docs/superpowers/specs/2026-12-19-...)
 * hangs flags, journal lines and letters on a war, and its constraint is
 * "a test must show that the wars of today's seeds are unchanged". The pin
 * in test/wars-pin.json was taken from the wars.js of commit a129a54 (the
 * last before the pinned past went in: `git show a129a54:src/wars.js` into
 * a scratch file, and this tool pointed at it), and test/wars.test.js holds
 * the present engine, with nothing on the player's record, to it war for
 * war. RE-PIN ONLY ON PURPOSE: a re-pin says every career's history moved. */
'use strict';
global.window = global;
var path = require('path'), fs = require('fs'), crypto = require('crypto');
var S = path.join(__dirname, '..', 'src') + '/';
['vec3', 'rng', 'kepler', 'economy', 'generate'].forEach(function (m) { require(S + m + '.js'); });
var Galaxy = require(S + 'galaxy.js');
var args = process.argv.slice(2), write = args.indexOf('--write') >= 0;
var file = args.filter(function (a) { return a !== '--write'; })[0] || (S + 'wars.js');
var W = require(path.resolve(file));
var SEEDS = ['kawartha', 'driftwood', 'manifest', 'beaverton', 'alpha', 'halden', 'orrery', 'tallyman', 'sydorai', 'wren'];
var YEARS = 13;
/* Numbers are hashed at nine significant figures, not all seventeen
 * (2026-12-23). The pin taken at full precision on Linux failed on the
 * Crawler (Windows) with every war in the readable list matching: same ids,
 * months, odds to six places and outcomes. A last-bit difference in a float
 * from the maths library or the node build moved the sha1 while no war
 * moved. Nine figures is far finer than anything a war is decided on and far
 * coarser than a rounding ulp. The pin was retaken from the same a129a54
 * wars.js under this rule. That changes how it is hashed, not what is
 * pinned: it is not a re-pin in the sense the header warns of. */
function sig9(k, v) { return typeof v === 'number' && isFinite(v) && v !== Math.round(v) ? +v.toPrecision(9) : v; }
function pinOf(seed) {
  var gal = Galaxy.build(seed), h = W.history(gal, {}, YEARS * W.YEAR);
  var owner = Object.keys(h.owner).sort().map(function (k) { return k + '=' + h.owner[k]; }).join(',');
  return { wars: h.wars.length,
           sha: crypto.createHash('sha1').update(JSON.stringify(h.wars, sig9) + '|' + owner + '|' + JSON.stringify(h.stats, sig9)).digest('hex'),
           /* Readable, so a failure says WHICH war moved and not only that one did. */
           list: h.wars.map(function (w) { return w.id + ' ' + Math.round(w.t0 / W.MONTH) + '-' + Math.round(w.t1 / W.MONTH) + ' ' + w.odds.toFixed(6) + (w.won ? ' W' : ' L'); }) };
}
if (require.main === module) {
  var out = { from: path.basename(path.dirname(path.resolve(file))) + '/' + path.basename(file), years: YEARS, seeds: {} };
  SEEDS.forEach(function (s) { out.seeds[s] = pinOf(s); console.log(s + ': ' + out.seeds[s].wars + ' wars  ' + out.seeds[s].sha); });
  if (write) { fs.writeFileSync(path.join(__dirname, '..', 'test', 'wars-pin.json'), JSON.stringify(out, null, 1) + '\n'); console.log('written'); }
}
module.exports = { pinOf: pinOf, SEEDS: SEEDS, YEARS: YEARS };
