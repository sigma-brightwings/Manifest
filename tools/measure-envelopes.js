/* measure-envelopes.js - how big a ship of each size class really is
 * (2026-12-19), for the station plans' ship-path check.
 *
 *     node tools/measure-envelopes.js
 *
 * "Measure before thresholds" (CLAUDE.md): the berth a plan offers an M
 * ship has to fit the biggest M hull there is, so this reads every hull's
 * box the way the hangar does (Render.hangarSpec, the hull and her ramp's
 * foot, in metres) and prints the largest per class. XL is measured on
 * its own: walk.js walks an XL in an L berth, but the first run put the
 * 300 m carrier into the L figure, and an L bay that size is nonsense - so
 * an XL hull berths by its own hull section. The numbers go into
 * StationPlans.ENVELOPE.
 */
global.window = global.window || global;
['vec3', 'rng', 'kepler', 'economy', 'generate', 'sim'].forEach(function (m) { require('../src/' + m + '.js'); });
var Combat = require('../src/combat.js');
require('../src/crew.js'); require('../src/hulls.js'); require('../src/walk.js');
require('../src/shipdeck.js'); require('../src/render.js');
var R = global.Render;
var best = {}, none = [];
Object.keys(Combat.HULLS).forEach(function (id) {
  var h = Combat.HULLS[id], sz = h.size === 'S' ? 'S' : h.size === 'M' ? 'M' : h.size === 'XL' ? 'XL' : 'L';
  var spec = null;
  try { spec = R.hangarSpec({ hullId: id }); } catch (e) { spec = null; }
  var b = spec && (spec.hull || spec.box);
  if (!b) { none.push(id); return; }
  var w = b[2] - b[0], d = b[3] - b[1], hgt = spec.height || 0;
  var cur = best[sz] || { w: 0, d: 0, h: 0, ids: {} };
  if (w > cur.w) { cur.w = w; cur.ids.w = id; }
  if (d > cur.d) { cur.d = d; cur.ids.d = id; }
  if (hgt > cur.h) { cur.h = hgt; cur.ids.h = id; }
  best[sz] = cur;
});
['S', 'M', 'L', 'XL'].forEach(function (sz) {
  var c = best[sz];
  if (!c) { console.log(sz + ': no hulls measured'); return; }
  console.log(sz + ': widest ' + c.w.toFixed(1) + ' m (' + c.ids.w + '), longest ' + c.d.toFixed(1) +
              ' m (' + c.ids.d + '), tallest ' + c.h.toFixed(1) + ' m (' + c.ids.h + ')');
});
if (none.length) console.log('no hangar box for: ' + none.join(' '));
