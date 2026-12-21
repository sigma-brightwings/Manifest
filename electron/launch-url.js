/* launch-url.js - where the launcher sends the game (2026-12-19).
 *
 * Pure, so it is tested without Electron (test/launcher.test.js). The
 * game reads ?dev (devharness.js), ?start= (main.js: showcase, mining,
 * arrival), ?design= and &plan= (designer.js), and the seed from the hash,
 * as it always has.
 */
'use strict';
/* 'dev' is the test range (src/devlaunch.js): the form that starts you in
 * any ship, with any crew, fit and money, anywhere. */
const STARTS = ['normal', 'mining', 'showcase', 'arrival', 'dev'];
const DESIGNS = ['ground', 'orbit', 'floating', 'ship'];

function launchUrl(o) {
  o = o || {};
  const q = [];
  /* The game ignores ?start=dev without ?dev, and would open an ordinary
   * career instead, so the test range always carries both. */
  if (o.dev || o.start === 'dev') q.push('dev=1');
  if (o.design) {
    if (DESIGNS.indexOf(o.design) < 0) throw new Error('there is no "' + o.design + '" designer - it is ground, orbit, floating or ship');
    q.push('design=' + o.design);
    if (o.plan) q.push('plan=' + encodeURIComponent(o.plan));
  } else {
    const start = o.start || 'normal';
    if (STARTS.indexOf(start) < 0) throw new Error('there is no "' + start + '" start - it is normal, mining, showcase, arrival or dev');
    if (start !== 'normal') q.push('start=' + start);
  }
  return 'game://psg/index.html' + (q.length ? '?' + q.join('&') : '') + '#' + encodeURIComponent(o.seed || 'kawartha');
}

/* The launcher opens first on a developer's run, and stands aside for the
 * probes (tools/electron-probe.cjs sets MANIFEST_PROBE_USERDATA) and for a
 * command line that already says what to start. */
function wantLauncher(o) {
  if (!o.dev) return false;
  /* --launcher asks for it outright, so a probe can look at it too. */
  if ((o.argv || []).indexOf('--launcher') >= 0) return true;
  if (o.env && o.env.MANIFEST_PROBE_USERDATA) return false;
  return !(o.argv || []).some(a => a === '--showcase' || a === '--no-launcher' || a === '--workshop' ||
    a.indexOf('--seed=') === 0 || a.indexOf('--scenario=') === 0);
}
module.exports = { STARTS, DESIGNS, launchUrl, wantLauncher };
