/* launch-url.js - where the launcher sends the game (2026-12-19).
 *
 * Pure, so it is tested without Electron (test/launcher.test.js). The
 * game reads ?dev (devharness.js), ?start= (main.js: showcase, mining,
 * arrival), ?design= and &plan= (designer.js), and the seed from the hash,
 * as it always has.
 */
'use strict';
const STARTS = ['normal', 'mining', 'showcase', 'arrival'];
const DESIGNS = ['ground', 'orbit', 'floating', 'ship'];

function launchUrl(o) {
  o = o || {};
  const q = [];
  if (o.dev) q.push('dev=1');
  if (o.design) {
    if (DESIGNS.indexOf(o.design) < 0) throw new Error('there is no "' + o.design + '" designer - it is ground, orbit, floating or ship');
    q.push('design=' + o.design);
    if (o.plan) q.push('plan=' + encodeURIComponent(o.plan));
  } else {
    const start = o.start || 'normal';
    if (STARTS.indexOf(start) < 0) throw new Error('there is no "' + start + '" start - it is normal, mining, showcase or arrival');
    if (start !== 'normal') q.push('start=' + start);
  }
  return 'game://psg/index.html' + (q.length ? '?' + q.join('&') : '') + '#' + encodeURIComponent(o.seed || 'kawartha');
}

/* The launcher opens first on a developer's run, and stands aside for the
 * probes (tools/electron-probe.cjs sets MANIFEST_PROBE_USERDATA) and for a
 * command line that already says what to start.
 *
 * TWO LAUNCHERS (2026-12-23). This window and the in-page scenario
 * launcher (src/devlaunch.js) were both written on 2026-12-19, on two
 * branches, and both took `--launcher`. They met in the 1.9.0 merge.
 * `--launcher` stays the in-page one's: `npm run launcher` and the
 * Crawler's shortcuts are built on it. So it, `--scenario=` and
 * `--workshop` are commands that already say what to start, and this
 * window stands aside for them; `--launcher-window` is now the way to ask
 * for this one outright. */
const SAYS_WHAT_TO_START = ['--showcase', '--no-launcher', '--launcher', '--workshop'];
function wantLauncher(o) {
  if (!o.dev) return false;
  const argv = o.argv || [];
  /* --launcher-window asks for it outright, so a probe can look at it too. */
  if (argv.indexOf('--launcher-window') >= 0) return true;
  if (o.env && o.env.MANIFEST_PROBE_USERDATA) return false;
  return !argv.some(a => SAYS_WHAT_TO_START.indexOf(a) >= 0 || a.indexOf('--seed=') === 0 || a.indexOf('--scenario=') === 0);
}
module.exports = { STARTS, DESIGNS, launchUrl, wantLauncher };
