/* pin-houses.cjs - the families every seed has, written down (2026-12-20).
 *
 *     node tools/pin-houses.cjs                    print the pin from src/houses.js
 *     node tools/pin-houses.cjs path/to/houses.js  ... from another copy of it
 *     node tools/pin-houses.cjs --write [path]     write test/houses-pin.json
 *
 * WHY. Tempers went into houses.js on 2026-12-20 "drawn from the house's
 * own new stream", and the wars-with-faces design's constraint is that "no
 * existing name, border, captain or war may move". This is the proof kept:
 * test/houses-pin.json was taken from the houses.js of commit a129a54, the
 * last one without tempers (`git show a129a54:src/houses.js` into a
 * scratch file, this tool pointed at it), and test/houses.test.js holds
 * the present file to it - every house, and its head, spouse, heir,
 * children and ties on five dates, and sixty kin a power. RE-PIN ONLY ON
 * PURPOSE: a re-pin says somebody's name changed. */
'use strict';
global.window = global;
var path = require('path'), fs = require('fs'), crypto = require('crypto');
var S = path.join(__dirname, '..', 'src') + '/';
['vec3', 'rng', 'economy', 'generate'].forEach(function (m) { require(S + m + '.js'); });
var Galaxy = require(S + 'galaxy.js');
require(S + 'tradingfirm.js');
var args = process.argv.slice(2), write = args.indexOf('--write') >= 0;
var file = args.filter(function (a) { return a !== '--write'; })[0] || (S + 'houses.js');
var SEEDS = ['kawartha', 'driftwood', 'manifest', 'beaverton', 'alpha', 'halden'];
var YEAR = 365 * 86400;
function bookOf(H, seed) {
  var g = Galaxy.build(seed), out = { list: H.list(g), at: {}, ties: {}, kin: {} };
  [-20, 0, 7, 25, 60].forEach(function (y) {
    out.list.forEach(function (h) { out.at[h.id + '@' + y] = H.at(g, h.id, y * YEAR); out.ties[h.id + '@' + y] = H.ties(g, h.id, y * YEAR); });
  });
  g.factions.forEach(function (f) { for (var k = 0; k < 60; k++) out.kin[f.id + '|' + k] = H.kin(g, f.id, 'm' + k, 0, 0.5); });
  return out;
}
function pinOf(H, seed) {
  var b = bookOf(H, seed);
  return { houses: b.list.length, sha: crypto.createHash('sha1').update(JSON.stringify(b)).digest('hex'),
           names: b.list.map(function (h) { return h.id + ' ' + h.surname + ' ' + b.at[h.id + '@0'].head.name + ' = ' + b.at[h.id + '@0'].spouse.name; }) };
}
if (require.main === module) {
  var H = require(path.resolve(file));
  var out = { seeds: {} };
  SEEDS.forEach(function (s) { out.seeds[s] = pinOf(H, s); console.log(s + ': ' + out.seeds[s].houses + ' houses  ' + out.seeds[s].sha); });
  if (write) { fs.writeFileSync(path.join(__dirname, '..', 'test', 'houses-pin.json'), JSON.stringify(out, null, 1) + '\n'); console.log('written'); }
}
module.exports = { pinOf: pinOf, SEEDS: SEEDS };
