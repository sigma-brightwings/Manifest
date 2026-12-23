/* launcher.test.js - the address the launcher opens the game at
 * (2026-12-19).
 *
 *     node test/launcher.test.js
 *
 * Astra: "I need that to have an electron based launcher and developer
 * harness." The launcher (electron/launcher.html) picks a seed, a start,
 * the dev panel, and Play or one of the four designers; launchUrl turns
 * those into the game:// address. Pinned: every start and every designer;
 * awkward seeds survive; a start or a designer that is not one is refused
 * in words; and when the launcher stands aside (probes, --seed).
 */
var pass = 0, fail = 0;
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  ok   ' + name + (detail !== undefined ? '   ' + detail : '')); }
  else { fail++; console.log('  FAIL ' + name + (detail !== undefined ? '   ' + detail : '')); }
}
var LU = require('../electron/launch-url.js');
var base = 'game://psg/index.html';
check('a normal start is the plain game', LU.launchUrl({ seed: 'kawartha', start: 'normal', dev: false }) === base + '#kawartha');
check('dev adds dev=1', LU.launchUrl({ seed: 'kawartha', start: 'normal', dev: true }) === base + '?dev=1#kawartha');
['mining', 'showcase', 'arrival'].forEach(function (s) {
  check('start ' + s, LU.launchUrl({ seed: 'k', start: s, dev: true }) === base + '?dev=1&start=' + s + '#k');
});
['ground', 'orbit', 'floating', 'ship'].forEach(function (d) {
  check('designer ' + d, LU.launchUrl({ seed: 'k', dev: true, design: d }) === base + '?dev=1&design=' + d + '#k');
});
check('a plan to open', LU.launchUrl({ seed: 'k', dev: true, design: 'orbit', plan: 'Ring Yard 2' }) === base + '?dev=1&design=orbit&plan=Ring%20Yard%202#k');
var odd = LU.launchUrl({ seed: 'a b#c', start: 'normal' });
check('a seed with a space and a # survives', odd === base + '#a%20b%23c' && decodeURIComponent(odd.split('#')[1]) === 'a b#c', odd);
var t1 = null; try { LU.launchUrl({ seed: 'k', start: 'warp' }); } catch (e) { t1 = e.message; }
check('a start that is not one is refused, and says why', t1 && /warp/.test(t1), t1);
var t2 = null; try { LU.launchUrl({ seed: 'k', design: 'moon' }); } catch (e) { t2 = e.message; }
check('a designer that is not one is refused', t2 && /moon/.test(t2), t2);
check('an empty seed falls back to kawartha', /#kawartha$/.test(LU.launchUrl({ seed: '', start: 'normal' })));

/* The test range (src/devlaunch.js) from the window, 2026-12-21. main.js
 * ignores ?start=dev without ?dev, so the address always carries both. */
check('the test range is a start, and is always a developer run', LU.launchUrl({ seed: 'k', start: 'dev', dev: false }) === base + '?dev=1&start=dev#k');

console.log('when the launcher stands aside');
check('on a developer run it opens first', LU.wantLauncher({ dev: true, argv: ['.'], env: {} }));
check('not in a release', !LU.wantLauncher({ dev: false, argv: [], env: {} }));
check('not for a probe', !LU.wantLauncher({ dev: true, argv: ['.'], env: { MANIFEST_PROBE_USERDATA: 'x' } }));
check('not with --seed, --showcase or --no-launcher', ['--seed=x', '--showcase', '--no-launcher'].every(function (a) {
  return !LU.wantLauncher({ dev: true, argv: ['.', a], env: {} });
}));

check('not with --scenario= or --workshop, which say what to open', ['--scenario=x.json', '--workshop'].every(function (a) {
  return !LU.wantLauncher({ dev: true, argv: ['.', a], env: {} });
}));

check('--launcher asks for it, even for a probe', LU.wantLauncher({ dev: true, argv: ['.', '--launcher'], env: { MANIFEST_PROBE_USERDATA: 'x' } }));

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
