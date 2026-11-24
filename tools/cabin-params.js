/* cabin-params.js - the cockpit numbers for the exterior models, read from
 * the live code (Render.cabinParams, cockpitSpec, canopySegments), never
 * typed by hand. Moved here from C:\Users\Public on 2026-11-23.
 *
 *     node tools/cabin-params.js > out.md
 *
 * Prints the summary table (as in claude/cockpit-cabin-params.md), then,
 * per hull and fit, the actual glass: the windscreen's eight corners and
 * the right quarter-light's four (the left is its mirror in x). Metres,
 * from the pilot's eye at fit A: x right, y up, z forward. The seat column
 * is where the eye moves to in fits B and C; the glass does not move with it.
 */
global.window = global;
const path = require('path');
const SRC = path.join(__dirname, '..', 'src') + path.sep;
require(SRC + 'vec3.js'); require(SRC + 'rng.js'); require(SRC + 'kepler.js');
const C = require(SRC + 'combat.js');
require(SRC + 'hulls.js');
const R = require(SRC + 'render.js');
const rows = R.cabinParams();
const f2 = v => (v >= 0 ? ' ' : '') + v.toFixed(2);
let md = '';
/* The model file each hull flies (its .glb's name), as the renderer picks
 * it: Claude Design has the models, not the ship names (2026-11-23). */
const modelOf = id => { const m = R.hullPreviewMesh(id); return (m && (m.libId || (m.base && m.base.libId))) || '?'; };
const MODEL_EXTRA = { crawler: ' (+ crawler_navy, crawler_syndicate)' };
md += '| model file | hull | size | fit | room k | glass reach (m) | width x | top-edge x | wrap | brow | rake offset | seat x / y / z (m) | console |\n';
md += '|---|---|---|---|---|---|---|---|---|---|---|---|---|\n';
const panes = [];
rows.forEach(r => {
  const h = C.HULLS[r.hull] || {};
  const ship = { hullId: r.hull, dryMass: h.dryMass, cockpitLook: 'ABC'.indexOf(r.fit), bornId: 'params' };
  const sp = R.cockpitSpec(ship);
  const c = R.cabinOf(r.hull, 'ABC'.indexOf(r.fit));
  const k = sp.size;
  const mf = modelOf(r.hull) + '.glb' + (MODEL_EXTRA[r.hull] || '');
  md += '| ' + mf + ' | ' + r.hull + ' (' + (h.name || '') + ') | ' + (h.size || '') + ' | ' + r.fit + ' | ' + k.toFixed(3) + ' | ' + (sp.reach * k).toFixed(2) +
        ' | ' + Math.sqrt(c.wrap).toFixed(3) + ' | ' + (1 / c.brow).toFixed(3) + ' | ' + r.wrap + ' | ' + r.brow +
        ' | ' + (r.rakeOffset >= 0 ? '+' : '') + r.rakeOffset.toFixed(2) + ' | ' +
        [c.seat.x * k, c.seat.y * k, c.seat.z * k].map(v => v.toFixed(2)).join(' / ') + ' | ' + r.console + ' |\n';
  const segs = R.canopySegments(sp);
  panes.push('**' + mf + ', ' + r.hull + ', fit ' + r.fit + '**  \n' +
             'windscreen: ' + segs[0].map(p => '(' + p.map(f2).join(',') + ')').join(' ') + '  \n' +
             'quarter-light (right): ' + segs[1].map(p => '(' + p.map(f2).join(',') + ')').join(' ') + '\n');
});
const text = md + '\n## The glass, corner by corner\n\n' +
  'Windscreen: eight corners, clockwise from top-left. Quarter-light: hinge top, outer top, outer bottom, hinge bottom. ' +
  'Metres from the fit-A eye; x right, y up, z forward.\n\n' + panes.join('\n');
/* A path argument writes UTF-8 directly: PowerShell 5's `>` makes UTF-16. */
if (process.argv[2]) require('fs').writeFileSync(process.argv[2], text, 'utf8');
else process.stdout.write(text);
