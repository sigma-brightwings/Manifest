/* crawlerplay.test.js — the Crawler launcher's decisions, checked on Linux.
 *
 *     node test/crawlerplay.test.js
 *
 * tools/crawler-play.cjs (2026-12-21, Astra: "I need the electron launcher
 * for the Crawler so that I can test the features without the browser
 * overhead") pulls, installs and launches. The parts that can go wrong
 * quietly are decisions, not side effects — which checkout it is willing
 * to pull into, what it will skip, whether it notices the Intel chip — so
 * those are pure functions and this file checks them with no Electron, no
 * git and no network. Whether the window actually opens on the RX 540 can
 * only be seen on the Crawler.
 */
'use strict';
var fs = require('fs'), path = require('path');
var CP = require('../tools/crawler-play.cjs');
var pass = 0, fail = 0;
function check(name, ok, info) {
  if (ok) { pass++; console.log('  ok   ' + name); }
  else { fail++; console.log('  FAIL  ' + name + (info !== undefined ? '   ' + info : '')); }
}

console.log('--- arguments: ours are taken, the rest go to the game ---');
var a = CP.parseArgs([]);
check('no flags: pull, test profile, launch', !a.here && !a.noPull && !a.career && !a.dryRun && a.branch === null && a.passthrough.length === 0);
a = CP.parseArgs(['--here', '--no-pull', '--career', '--dry-run']);
check('the four switches are read', a.here && a.noPull && a.career && a.dryRun && a.errors.length === 0);
a = CP.parseArgs(['--branch', 'claude/x-y', '--seed=kawartha:s349']);
check('--branch <name> takes the next word', a.branch === 'claude/x-y');
check('--seed= passes through untouched', a.passthrough.length === 1 && a.passthrough[0] === '--seed=kawartha:s349');
a = CP.parseArgs(['--branch=main', '--showcase', '--no-sandbox']);
check('--branch=name works too', a.branch === 'main');
check('--showcase and unknown flags pass through, in order', a.passthrough.join(' ') === '--showcase --no-sandbox');
a = CP.parseArgs(['--branch']);
check('a bare --branch is refused, with a reason', a.errors.length === 1 && /branch name/.test(a.errors[0]));
a = CP.parseArgs(['--branch', '--here']);
check('--branch does not swallow the next flag as a branch name', a.branch === null && a.here && a.errors.length === 1);
a = CP.parseArgs(['--branch', 'main', '--no-pull']);
check('--branch with --no-pull is refused as a contradiction, in words', a.errors.some(function (e) { return /disagree/.test(e); }));

console.log('--- which checkout it will touch ---');
var env0 = {};
check('the test checkout is accepted', CP.isTestCheckout('X:\\Shared_AI\\manifest-test', env0, false).ok);
check('in any letter case', CP.isTestCheckout('x:\\shared_ai\\MANIFEST-TEST', env0, false).ok);
check('with forward slashes', CP.isTestCheckout('X:/Shared_AI/manifest-test', env0, false).ok);
check('with a trailing slash', CP.isTestCheckout('X:\\Shared_AI\\manifest-test\\', env0, false).ok);
check('with a .. in it', CP.isTestCheckout('X:\\Shared_AI\\other\\..\\manifest-test', env0, false).ok);
var mine = CP.isTestCheckout('X:\\Manifest', env0, false);
check('Astra\'s own copy is refused', !mine.ok);
check('and the refusal says whose it is and what to do', /Astra's own working copy/.test(mine.reason) && /--here/.test(mine.reason), mine.reason);
check('in lower case too', !CP.isTestCheckout('x:/manifest/', env0, false).ok);
var other = CP.isTestCheckout('D:\\elsewhere\\manifest', env0, false);
check('any other checkout is refused, with the test path in the reason', !other.ok && other.reason.indexOf(CP.DEFAULT_TEST_DIR) >= 0, other.reason);
check('a prefix of the test path is not the test path', !CP.isTestCheckout('X:\\Shared_AI\\manifest-test-old', env0, false).ok);
check('--here overrides, and says so', CP.isTestCheckout('D:\\elsewhere\\manifest', env0, true).ok && CP.isTestCheckout('D:\\elsewhere\\manifest', env0, true).here);
/* Review, 2026-12-21: Astra's copy is never pulled into, by any road. */
var mineHere = CP.isTestCheckout('X:\\Manifest', env0, true);
check('--here in Astra\'s copy runs it, but with git off', mineHere.ok && mineHere.noGit, JSON.stringify(mineHere));
var envMine = { MANIFEST_TEST_DIR: 'x:/manifest/' };
var mineEnv = CP.isTestCheckout('X:\\Manifest', envMine, false);
check('MANIFEST_TEST_DIR naming Astra\'s copy does not make it the test checkout', !mineEnv.ok && /does not change that/.test(mineEnv.reason), JSON.stringify(mineEnv));
check('and with --here it is still git-off', CP.isTestCheckout('X:\\Manifest', envMine, true).noGit === true);
check('the guard takes several spellings: the drive-letter one is enough (a mapped drive realpaths to UNC)',
      CP.isTestCheckout(['X:\\Shared_AI\\manifest-test', '\\\\crawler\\shared\\Shared_AI\\manifest-test'], env0, false).ok);
check('and Astra\'s copy is recognised by either spelling',
      !CP.isTestCheckout(['\\\\crawler\\x\\Manifest', 'X:\\Manifest'], { MANIFEST_TEST_DIR: '\\\\crawler\\x\\Manifest' }, false).ok);
a = CP.parseArgs(['--branch=--upload-pack=evil']);
check('a --branch that starts with a dash is refused, so it never reaches git as an option', a.errors.some(function (e) { return /cannot start with "-"/.test(e); }), a.errors.join('|'));
a = CP.parseArgs(['--branch', '-x']);
check('in the two-word spelling too', a.errors.some(function (e) { return /cannot start/.test(e); }));
var envO = { MANIFEST_TEST_DIR: '/home/user/Manifest' };
check('MANIFEST_TEST_DIR moves the test checkout (POSIX)', CP.isTestCheckout('/home/user/Manifest/', envO, false).ok);
check('and the old default is then just another checkout', !CP.isTestCheckout('X:\\Shared_AI\\manifest-test', envO, false).ok);
check('MANIFEST_TEST_DIR in Windows spelling, compared case-blind',
      CP.isTestCheckout('d:/Play/Test', { MANIFEST_TEST_DIR: 'D:\\play\\test' }, false).ok);
check('the override does not make Astra\'s copy acceptable', !CP.isTestCheckout('X:\\Manifest', envO, false).ok);

console.log('--- the plan ---');
function facts(over) {
  var f = { root: 'X:\\Shared_AI\\manifest-test', guard: CP.isTestCheckout('X:\\Shared_AI\\manifest-test', {}, false),
            platform: 'win32', branch: 'main', lockChanged: false, electronPresent: true, modelsStaged: true };
  for (var k in over) f[k] = over[k];
  return f;
}
function ids(steps) { return steps.map(function (s) { return s.id; }).join(','); }
function stepOf(steps, id) { return steps.filter(function (s) { return s.id === id; })[0]; }
var p = CP.plan(CP.parseArgs([]), facts({}));
check('the steps run in the order the task gives', ids(p) === 'guard,update,install,unpack,models,launch,report,exit', ids(p));
check('default update is a fast-forward pull of the current branch', stepOf(p, 'update').run && /pull --ff-only on main/.test(stepOf(p, 'update').text));
check('an unchanged lockfile skips npm install, and says why', !stepOf(p, 'install').run && /unchanged/.test(stepOf(p, 'install').text));
check('staged models are not fetched again', !stepOf(p, 'models').run);
check('the default profile is the test profile in the checkout', /test profile/.test(stepOf(p, 'launch').text) && stepOf(p, 'launch').text.indexOf(CP.PROFILE_DIR) >= 0);
check('launch always carries --dev', /electron \. --dev/.test(stepOf(p, 'launch').text));
p = CP.plan(CP.parseArgs(['--no-pull']), facts({}));
check('--no-pull skips git, in words', !stepOf(p, 'update').run && /--no-pull/.test(stepOf(p, 'update').text));
p = CP.plan(CP.parseArgs(['--branch', 'claude/jolly']), facts({}));
check('--branch fetches and switches', stepOf(p, 'update').run && /fetch origin claude\/jolly/.test(stepOf(p, 'update').text));
p = CP.plan(CP.parseArgs(['--career', '--seed=kawartha:s349']), facts({}));
check('--career names the real profile and warns', /REAL career/.test(stepOf(p, 'launch').text));
check('passthrough flags reach the launch line', /--seed=kawartha:s349/.test(stepOf(p, 'launch').text));
p = CP.plan(CP.parseArgs([]), facts({ lockChanged: true }));
check('a changed lockfile installs', stepOf(p, 'install').run && /changed/.test(stepOf(p, 'install').text));
p = CP.plan(CP.parseArgs([]), facts({ electronPresent: false }));
check('a missing Electron installs even with the lockfile unchanged', stepOf(p, 'install').run && /not installed/.test(stepOf(p, 'install').text));
p = CP.plan(CP.parseArgs([]), facts({ modelsStaged: false }));
check('unstaged models are fetched', stepOf(p, 'models').run);
p = CP.plan(CP.parseArgs([]), facts({ root: 'X:\\Manifest', guard: CP.isTestCheckout('X:\\Manifest', {}, false) }));
check('a refused checkout plans nothing past the guard', ids(p) === 'guard' && !p[0].run && /^REFUSE: /.test(p[0].text));
var gHere = CP.isTestCheckout('X:\\Manifest', {}, true);
p = CP.plan(CP.parseArgs(['--here']), facts({ root: 'X:\\Manifest', guard: gHere }));
check('--here in Astra\'s copy skips the update, and says why', !stepOf(p, 'update').run && /never pulled into/.test(stepOf(p, 'update').text), stepOf(p, 'update').text);
check('but still launches', stepOf(p, 'launch').run);
p = CP.plan(CP.parseArgs(['--here', '--branch', 'main']), facts({ root: 'X:\\Manifest', guard: gHere }));
check('--branch in Astra\'s copy is refused at the guard, in words', ids(p) === 'guard' && !p[0].run && /switch branches/.test(p[0].text), p[0].text);

console.log('--- the summary shouts about the Intel chip ---');
function rep(renderer, vendor, reader) {
  return { version: '1.8.3', commit: 'abc1234 (refs/heads/main)',
           page: { gpu: { vendor: vendor, renderer: renderer, unmasked: true }, reader: reader } };
}
var s = CP.summarise(rep('ANGLE (Intel, Intel(R) UHD Graphics 620 Direct3D11 vs_5_0 ps_5_0, D3D11)', 'Google Inc. (Intel)',
                         { stage: 'ready', ms: 2100, error: null }), []);
check('an Intel renderer is flagged', s.intel && s.problems.indexOf('integrated GPU') >= 0);
check('loudly, and with the fix', /!!!.*INTEGRATED INTEL/.test(s.lines.join('\n')) && /High performance/.test(s.lines.join('\n')));
s = CP.summarise(rep('ANGLE (AMD, Radeon RX 540 Direct3D11 vs_5_0 ps_5_0, D3D11)', 'Google Inc. (AMD)',
                     { stage: 'ready', ms: 2100, error: null }), []);
check('the RX 540 is not flagged', !s.intel && s.problems.length === 0, s.problems.join(','));
check('and is named', /GPU: ANGLE \(AMD, Radeon RX 540/.test(s.lines[0]));
check('the reader stage and time are reported', s.lines.some(function (l) { return /reader: ready after 2100 ms/.test(l); }));
check('the build is reported', s.lines.some(function (l) { return /1\.8\.3 at abc1234/.test(l); }));
check('no crash lines says so', s.lines.some(function (l) { return /crash\.log: nothing new/.test(l); }));
s = CP.summarise(rep('ANGLE (Mesa, llvmpipe (LLVM 20.1.2 256 bits), OpenGL 4.5)', 'Google Inc. (Mesa)',
                     { stage: 'failed at loading model', ms: 162, error: 'Error: not found\n    at f (x.js:1:2)\n    at g (x.js:3:4)' }), []);
check('software rendering is flagged', s.problems.indexOf('software rendering') >= 0);
check('a reader error is reported on one line, without its stack',
      s.lines.some(function (l) { return /reader: failed at loading model — Error: not found$/.test(l); }) &&
      !s.lines.some(function (l) { return /at f \(x\.js/.test(l); }));
check('and says what the game falls back to', /phrase matcher/.test(s.lines.join('\n')));
s = CP.summarise(null, ['2026-12-21T01:00:00Z  renderer gone: crashed (exit 1)']);
check('no report is said in words', /no launch report/.test(s.lines[0]));
check('crash.log lines from this run are shown', s.lines.some(function (l) { return /renderer gone: crashed/.test(l); }) && s.problems.indexOf('crash.log') >= 0);
var many = []; for (var i = 0; i < 20; i++) many.push('line ' + i);
s = CP.summarise(rep('AMD Radeon RX 540', 'AMD', { stage: 'ready', ms: 1, error: null }), many);
check('a long crash.log is cut to its last twelve lines, with a count of the rest',
      s.lines.some(function (l) { return /line 19/.test(l); }) && !s.lines.some(function (l) { return /line 7$/.test(l); }) &&
      s.lines.some(function (l) { return /8 earlier lines/.test(l); }));
s = CP.summarise({ version: '1.8.3', error: 'the window closed before the report was taken' }, []);
check('a report that carries an error says it', /report error: the window closed/.test(s.lines.join('\n')));

console.log('--- electron/main.js writes the report, and cannot be taken down by it ---');
var main = fs.readFileSync(path.join(__dirname, '..', 'electron', 'main.js'), 'utf8');
/* Since the 1.9.0 merge (2026-12-23) the gate also holds the report to the
 * first game window (the launcher can open more than one in a run), so the
 * condition may carry `&& !reportScheduled`; MANIFEST_REPORT still gates it. */
check('main.js only reports when MANIFEST_REPORT names a file', /if \(process\.env\.MANIFEST_REPORT( && !reportScheduled)?\) \{?[^\n]*scheduleLaunchReport\(/.test(main));
var at = main.indexOf('function scheduleLaunchReport(');
var body = at >= 0 ? main.slice(at, main.indexOf('\nfunction ', at + 10)) : '';
check('the report function exists', body.length > 0);
check('it asks the page for the unmasked adapter', /WEBGL_debug_renderer_info/.test(body) && /UNMASKED_RENDERER_WEBGL/.test(body));
check('it reads window.__reader', /window\.__reader/.test(body));
check('through executeJavaScript', /executeJavaScript/.test(body));
check('it writes the version and commit', /app\.getVersion\(\)/.test(body) && /MANIFEST_COMMIT/.test(body));
check('its outermost statement is a try', /^function scheduleLaunchReport\([^)]*\) \{\s*try \{/.test(body));
var tries = (body.match(/\btry \{/g) || []).length, catches = (body.match(/\bcatch \(/g) || []).length;
check('every try has its catch', tries > 0 && tries === catches, tries + ' try, ' + catches + ' catch');
check('the write itself is guarded', /try \{[^}]*writeFileSync\(file/.test(body));
check('it checks the window still exists before asking it', /isDestroyed\(\)/.test(body));

console.log('--- the files around it ---');
var ROOT = path.join(__dirname, '..');
var ign = fs.readFileSync(path.join(ROOT, '.gitignore'), 'utf8').split(/\r?\n/);
[CP.STATE_FILE, CP.PROFILE_DIR + '/', CP.REPORT_FILE].forEach(function (n) {
  check('.gitignore ignores ' + n, ign.indexOf(n) >= 0);
});
var cmd = fs.readFileSync(path.join(ROOT, 'tools', 'crawler-play.cmd'), 'utf8');
check('the .cmd runs from the repo root', /cd \/d "%~dp0\.\."/.test(cmd));
check('and hands every argument to the script', /node tools\\crawler-play\.cjs %\*/.test(cmd));
check('and pauses on failure so the reason stays on screen', /if not "%CODE%"=="0"[\s\S]*pause/.test(cmd));
check('with Windows line endings, which cmd.exe wants', /\r\n/.test(cmd) && !/[^\r]\n/.test(cmd));
var src = fs.readFileSync(path.join(ROOT, 'tools', 'crawler-play.cjs'), 'utf8');
check('the launcher never resets, stashes or cleans', !/['"](reset|stash|clean|checkout)['"]/.test(src));
check('and never require()s electron, whose index.js downloads it', !/require\([^)]*['"]electron['"]\)/.test(src) &&
      !/require\(path\.join\(ROOT, 'node_modules', 'electron'\)\)/.test(src));

console.log('\n' + pass + ' passed, ' + fail + ' failed');
if (fail) process.exit(1);
