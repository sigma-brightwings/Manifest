#!/usr/bin/env node
/* crawler-play.cjs — update the test checkout and play it in Electron.
 *
 *     tools\crawler-play.cmd [flags] [anything for the game]
 *     node tools/crawler-play.cjs --dry-run --here
 *
 * Astra, 2026-12-21: "I need the electron launcher for the Crawler so that
 * I can test the features without the browser overhead." The shell already
 * existed (electron/main.js, `npm start`); what did not exist was one
 * double-click that does every step between "an agent pushed" and "the
 * feature is on screen", in the right checkout, without touching the real
 * career. In order:
 *
 *   1 guard    refuse to run anywhere but the TEST checkout
 *              (X:\Shared_AI\manifest-test, or MANIFEST_TEST_DIR) unless
 *              --here. CLAUDE.md: Astra's own working copy, X:\Manifest, is
 *              not to be pulled into or reset, and a launcher that pulls is
 *              exactly the tool that would do it by accident.
 *   2 update   git pull --ff-only, or --branch <name> to fetch and switch.
 *              A dirty tree or a fast-forward that will not go STOPS, with
 *              the reason; nothing here ever resets, stashes or discards.
 *   3 install  npm install, only when package-lock.json changed since the
 *              last launch (its hash is kept in .crawler-play.json), or
 *              Electron is missing. A full install on every launch is a
 *              minute of nothing.
 *   4 unpack   node tools/pack.cjs unpack — the station geometry is stored
 *              packed and a fresh pull may have changed it.
 *   5 models   node tools/fetch-models.mjs, once, if the reader model is not
 *              staged. If that fails the game still runs, on the phrase
 *              matcher, and this says so instead of stopping.
 *   6 launch   Electron with --dev and everything not recognised here passed
 *              through (--seed=, --showcase). A separate, persistent test
 *              profile by default, so a test autosave never lands on the
 *              career in %APPDATA%\Manifest; --career uses the real one.
 *   7 report   electron/main.js writes .crawler-last-launch.json ~12 s after
 *              the page loads (MANIFEST_REPORT); this prints which GPU the
 *              page actually got — loudly if it is the Intel chip — the
 *              reader's stage, and any crash.log lines from this run.
 *   8 exit     with Electron's exit code.
 *
 * The decisions are pure functions (parseArgs, isTestCheckout, plan,
 * summarise) so test/crawlerplay.test.js can check them on Linux with no
 * Electron, git or network; main() is the thin layer of side effects.
 *
 * Plain node, no dependencies: it has to run before `npm install` has. */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const cp = require('node:child_process');
const crypto = require('node:crypto');

const DEFAULT_TEST_DIR = 'X:\\Shared_AI\\manifest-test';
/* Named so the refusal can say WHOSE checkout it is, not just "not this". */
const ASTRAS_COPY = 'X:\\Manifest';
const STATE_FILE = '.crawler-play.json';
const PROFILE_DIR = '.crawler-profile';
const REPORT_FILE = '.crawler-last-launch.json';

/* ---- arguments --------------------------------------------------------- */

const HELP = [
  'tools\\crawler-play.cmd [flags] [game flags]',
  '',
  '  --here            run in this checkout even if it is not the test one',
  '  --branch <name>   fetch origin <name> and switch to it before launching',
  '  --no-pull         do not touch git at all',
  '  --career          play on the real career (%APPDATA%\\Manifest), not the test profile',
  '  --dry-run         print the steps and stop',
  '  --help            this',
  '',
  'Anything else goes to the game: --seed=kawartha:s349, --showcase.',
  'MANIFEST_TEST_DIR overrides the test checkout (default ' + DEFAULT_TEST_DIR + ').'
].join('\n');

/* Everything this launcher does not know is the game's. An unknown flag is
 * therefore never an error here — main.js is the one who knows whether
 * --seed= is spelled right. */
function parseArgs(argv) {
  const o = { here: false, branch: null, noPull: false, career: false, dryRun: false,
              help: false, passthrough: [], errors: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--here') o.here = true;
    else if (a === '--no-pull') o.noPull = true;
    else if (a === '--career') o.career = true;
    else if (a === '--dry-run') o.dryRun = true;
    else if (a === '--help' || a === '-h' || a === '/?') o.help = true;
    else if (a.startsWith('--branch=')) o.branch = a.slice('--branch='.length) || null;
    else if (a === '--branch') {
      const next = argv[i + 1];
      if (next === undefined || next.startsWith('--')) o.errors.push('--branch needs a branch name after it');
      else { o.branch = next; i++; }
    } else o.passthrough.push(a);
  }
  if (o.branch === null && argv.some(a => a === '--branch=')) o.errors.push('--branch= needs a branch name after it');
  /* A "branch" that starts with a dash would reach git as an OPTION —
   * `--branch=--upload-pack=...` is `git fetch origin --upload-pack=...`
   * (review, 2026-12-21). No real branch is spelled that way. */
  if (o.branch && o.branch.startsWith('-')) o.errors.push('--branch ' + o.branch + ' is not a branch name: names cannot start with "-"');
  if (o.branch && o.noPull) o.errors.push('--branch and --no-pull disagree: switching branch needs git, --no-pull forbids it');
  return o;
}

/* ---- which checkout ---------------------------------------------------- */

/* One spelling for a path: absolute, forward slashes, no trailing slash,
 * lower case. Windows paths are compared case-insensitively because the
 * file system is (X:\shared_ai IS X:\Shared_AI); a drive-letter path is
 * resolved with win32 rules even when this runs on Linux, so the test can
 * check the Crawler's paths here. */
function normalisePath(p) {
  if (!p) return '';
  const win = /^[a-zA-Z]:/.test(p) || p.includes('\\');
  let r = win ? path.win32.resolve(p) : path.posix.resolve(p);
  r = r.replace(/\\/g, '/');
  if (r.length > 1 && !/^[a-zA-Z]:\/$/.test(r)) r = r.replace(/\/+$/, '');
  return r.toLowerCase();
}

/* `root` may be one path or several spellings of the same checkout; see
 * main() for why there are two. Any spelling that is the test path makes
 * it the test checkout, and any spelling that is Astra's copy makes it hers.
 *
 * ASTRA'S COPY IS CHECKED FIRST, AND NOTHING MAKES IT A TEST CHECKOUT
 * (review, 2026-12-21). As first written the test-path comparison came
 * first, so MANIFEST_TEST_DIR=x:\manifest — one stale `setx`, and the
 * generic refusal below even suggests setting it to "this folder" — made
 * X:\Manifest "the test checkout" and the next launch git-pulled into it.
 * And --here there ran the full update too. CLAUDE.md says that copy "is
 * not to be pulled into or reset", with no exception for asking nicely, so
 * --here there now means "play it as it stands": `noGit`, and plan() skips
 * the update and says why. */
function isTestCheckout(root, env, here) {
  const testDir = (env && env.MANIFEST_TEST_DIR) || DEFAULT_TEST_DIR;
  const roots = [].concat(root).filter(Boolean).map(normalisePath);
  const shown = [].concat(root).filter(Boolean)[0] || '';
  const t = normalisePath(testDir), mine = normalisePath(ASTRAS_COPY);
  if (roots.indexOf(mine) >= 0) {
    if (here) return { ok: true, testDir, here: true, noGit: true,
                       reason: 'this is ' + ASTRAS_COPY + ', Astra\'s own working copy; --here runs it as it stands, ' +
                               'and git is not touched here, --here or not' };
    return { ok: false, testDir, reason: 'this is ' + ASTRAS_COPY + ', Astra\'s own working copy, which is never ' +
             'pulled into or reset' + (t === mine ? ' (MANIFEST_TEST_DIR names it, which does not change that)' : '') +
             '. Run the launcher in ' + (t === mine ? DEFAULT_TEST_DIR : testDir) +
             ', or pass --here to play this copy as it stands, without git.' };
  }
  if (roots.indexOf(t) >= 0) return { ok: true, testDir, reason: 'this is the test checkout' };
  if (here) return { ok: true, testDir, here: true,
                     reason: 'not the test checkout (' + testDir + '), but --here says run anyway' };
  return { ok: false, testDir, reason: shown + ' is not the test checkout (' + testDir + '). Run it there, set ' +
           'MANIFEST_TEST_DIR to this folder, or pass --here.' };
}

/* ---- the plan ---------------------------------------------------------- */

/* facts: { root, guard, platform, branch (current), lockChanged,
 * electronPresent, modelsStaged }. Returns the steps, each a plain line;
 * `run: false` marks a step that will be skipped and says why. Nothing
 * here reads the disk: main() gathers the facts, so the same plan is what
 * --dry-run prints and what the real run does. */
function plan(opts, facts) {
  const steps = [];
  const add = (id, run, text) => steps.push({ id, run, text });
  /* --branch in Astra's copy is a request to switch HER branch, which is
   * the thing the guard exists to prevent; quietly dropping it would launch
   * a branch she did not ask for. Refused, in words. */
  if (facts.guard.ok && facts.guard.noGit && opts.branch) {
    add('guard', false, 'REFUSE: --branch would switch branches in ' + ASTRAS_COPY + ', Astra\'s own working copy. ' +
        'Use the test checkout (' + facts.guard.testDir + ') for other branches.');
    return steps;
  }
  add('guard', facts.guard.ok, facts.guard.ok ? facts.guard.reason : 'REFUSE: ' + facts.guard.reason);
  if (!facts.guard.ok) return steps;
  if (opts.noPull) add('update', false, 'skip git: --no-pull');
  else if (facts.guard.noGit) add('update', false, 'skip git: ' + ASTRAS_COPY + ' is never pulled into');
  else if (opts.branch) add('update', true, 'git fetch origin ' + opts.branch + ', switch to it, fast-forward only');
  else add('update', true, 'git pull --ff-only on ' + (facts.branch || 'the current branch'));
  const needInstall = facts.lockChanged || !facts.electronPresent;
  add('install', needInstall, needInstall
      ? 'npm install (' + (!facts.electronPresent ? 'electron is not installed' : 'package-lock.json changed since the last launch') + ')'
      : 'skip npm install: package-lock.json is unchanged since the last launch');
  add('unpack', true, 'node tools/pack.cjs unpack');
  add('models', !facts.modelsStaged, facts.modelsStaged
      ? 'skip models: lang/ and vendor/transformers are staged'
      : 'node tools/fetch-models.mjs (the reader model is not staged)');
  const profile = opts.career
    ? 'the REAL career profile (--career): saves made now are your saves'
    : 'the test profile ' + path.join(facts.root, PROFILE_DIR);
  add('launch', true, 'electron . --dev' + (opts.passthrough.length ? ' ' + opts.passthrough.join(' ') : '') + ' on ' + profile);
  add('report', true, 'wait for ' + REPORT_FILE + ' and print the GPU, the reader and any new crash.log lines');
  add('exit', true, 'exit with electron\'s exit code');
  return steps;
}

/* ---- the summary ------------------------------------------------------- */

/* report: what main.js wrote (or null); crashLines: crash.log lines new
 * since launch. Returns { lines, intel, problems }. INTEL IS SHOUTED: the
 * whole reason this report exists is that a dual-GPU laptop puts Electron
 * on the integrated chip without a word, and every frame time measured
 * there is a measurement of the wrong card. */
function summarise(report, crashLines) {
  const lines = [], problems = [];
  let intel = false;
  if (!report) {
    lines.push('no launch report: the window closed (or the page never loaded) before main.js wrote it');
    problems.push('no report');
  } else {
    const gpu = report.page && report.page.gpu;
    if (report.error) { lines.push('report error: ' + report.error); problems.push(report.error); }
    if (gpu && gpu.renderer) {
      intel = /intel/i.test(gpu.renderer) || /intel/i.test(gpu.vendor || '');
      if (intel) {
        lines.push('!!! GPU: ' + gpu.renderer + ' — THE INTEGRATED INTEL CHIP, NOT THE RX 540.');
        lines.push('!!! Frame times from this run measure the wrong card. Set Manifest/electron.exe to');
        lines.push('!!! "High performance" in Settings > System > Display > Graphics and launch again.');
        problems.push('integrated GPU');
      } else {
        lines.push('GPU: ' + gpu.renderer + (gpu.vendor ? '  (' + gpu.vendor + ')' : ''));
      }
      if (/swiftshader|llvmpipe|software|basic render/i.test(gpu.renderer)) {
        lines.push('!!! that is SOFTWARE rendering: Chromium found no usable GPU driver');
        problems.push('software rendering');
      }
    } else if (gpu && gpu.error) {
      lines.push('GPU: unknown (' + gpu.error + ')'); problems.push('no GPU answer');
    } else if (!report.error) {
      lines.push('GPU: the page gave no answer');
    }
    const r = report.page && report.page.reader;
    if (!r) lines.push('reader: window.__reader was not there (the embedder never started)');
    else if (r.error) {
      /* First line only: transformers.js errors arrive with a twelve-line
       * stack of minified frames, which buried the GPU line above it on
       * the first headless run (2026-12-21). */
      const first = String(r.error).split(/\r?\n/)[0].slice(0, 240);
      lines.push('reader: ' + (r.stage || '?') + ' — ' + first);
      lines.push('        typed messages fall back to the phrase matcher');
      problems.push('reader error');
    }
    else lines.push('reader: ' + r.stage + (r.ms ? ' after ' + r.ms + ' ms' : ''));
    lines.push('build: ' + (report.version || '?') + (report.commit ? ' at ' + report.commit : ''));
  }
  const crashes = (crashLines || []).filter(l => l.trim());
  if (crashes.length) {
    lines.push('crash.log, this run (' + crashes.length + ' line' + (crashes.length === 1 ? '' : 's') + '):');
    crashes.slice(-12).forEach(l => lines.push('  ' + l));
    if (crashes.length > 12) lines.push('  (' + (crashes.length - 12) + ' earlier lines in crash.log)');
    problems.push('crash.log');
  } else {
    lines.push('crash.log: nothing new');
  }
  return { lines, intel, problems };
}

/* ---- side effects ------------------------------------------------------ */

const ROOT = path.resolve(__dirname, '..');
const say = s => console.log('crawler-play: ' + s);
const isWin = process.platform === 'win32';

function sh(cmd, args, extra) {
  return cp.spawnSync(cmd, args, Object.assign({ cwd: ROOT, stdio: 'inherit' }, extra || {}));
}
function git(args) {
  const r = cp.spawnSync('git', args, { cwd: ROOT, encoding: 'utf8' });
  return { ok: r.status === 0, out: (r.stdout || '').trim(), err: ((r.stderr || '') + (r.error ? r.error.message : '')).trim() };
}
function stop(why, code) { say('STOPPED: ' + why); process.exit(code === undefined ? 1 : code); }

function readState() {
  try { return JSON.parse(fs.readFileSync(path.join(ROOT, STATE_FILE), 'utf8')); } catch (e) { return {}; }
}
function writeState(s) {
  try { fs.writeFileSync(path.join(ROOT, STATE_FILE), JSON.stringify(s, null, 2)); }
  catch (e) { say('could not write ' + STATE_FILE + ': ' + e.message + ' (next launch will install again)'); }
}
function lockHash() {
  try { return crypto.createHash('sha256').update(fs.readFileSync(path.join(ROOT, 'package-lock.json'))).digest('hex'); }
  catch (e) { return null; }
}
/* Read node_modules/electron/path.txt directly rather than require() the
 * package: since Electron 3x its index.js DOWNLOADS the binary when it is
 * missing, which turned a --dry-run into a 100 MB fetch the first time this
 * was tried (2026-12-21). Asking where Electron is must not install it. */
function electronPath() {
  const pkg = path.join(ROOT, 'node_modules', 'electron');
  let rel = isWin ? 'electron.exe' : 'electron';
  try { rel = fs.readFileSync(path.join(pkg, 'path.txt'), 'utf8').trim() || rel; } catch (e) { /* default name */ }
  const exe = path.join(pkg, 'dist', rel);
  return fs.existsSync(exe) ? exe : null;
}
function modelsStaged() {
  return fs.existsSync(path.join(ROOT, 'lang')) && fs.existsSync(path.join(ROOT, 'vendor', 'transformers'));
}
/* Where main.js will write crash.log. app.getPath('userData') is
 * %APPDATA%\Manifest on Windows and ~/.config/Manifest on Linux, unless the
 * profile is overridden — which it is, except under --career. */
function crashLogPath(profile) {
  if (profile) return path.join(profile, 'crash.log');
  const base = isWin ? (process.env.APPDATA || path.join(require('node:os').homedir(), 'AppData', 'Roaming'))
    : process.platform === 'darwin' ? path.join(require('node:os').homedir(), 'Library', 'Application Support')
    : (process.env.XDG_CONFIG_HOME || path.join(require('node:os').homedir(), '.config'));
  return path.join(base, 'Manifest', 'crash.log');
}
function fileSize(f) { try { return fs.statSync(f).size; } catch (e) { return 0; } }
function newLines(f, from) {
  try {
    const buf = fs.readFileSync(f);
    return buf.subarray(Math.min(from, buf.length)).toString('utf8').split(/\r?\n/).filter(Boolean);
  } catch (e) { return []; }
}

function update(opts) {
  const dirty = git(['status', '--porcelain', '--untracked-files=no']);
  if (!dirty.ok) stop('git could not read this checkout: ' + (dirty.err || 'is git installed and on PATH?'));
  if (dirty.out) {
    stop('the tree has uncommitted changes to tracked files, so pulling could mix them with what arrives. ' +
         'Nothing was discarded. Commit or put them aside yourself, or run with --no-pull.\n' + dirty.out);
  }
  if (opts.branch) {
    const f = git(['fetch', 'origin', opts.branch]);
    if (!f.ok) stop('git fetch origin ' + opts.branch + ' failed: ' + f.err);
    const local = git(['rev-parse', '--verify', '--quiet', 'refs/heads/' + opts.branch]).ok;
    const sw = local ? git(['switch', opts.branch]) : git(['switch', '-c', opts.branch, '--track', 'origin/' + opts.branch]);
    if (!sw.ok) stop('could not switch to ' + opts.branch + ': ' + sw.err);
    const ff = git(['merge', '--ff-only', 'origin/' + opts.branch]);
    if (!ff.ok) stop(opts.branch + ' has commits of its own that origin does not, so it cannot fast-forward. ' +
                     'Nothing was reset; sort it out by hand. git said: ' + ff.err);
    say('on ' + opts.branch + ' at ' + git(['rev-parse', '--short', 'HEAD']).out);
  } else {
    const p = git(['pull', '--ff-only']);
    if (!p.ok) stop('git pull --ff-only failed, so nothing changed. Common causes: a detached HEAD, a branch with ' +
                    'local commits, no upstream, or no network. git said: ' + p.err);
    say((p.out.split('\n').pop() || 'up to date') + ' (' + git(['rev-parse', '--short', 'HEAD']).out + ')');
  }
}

function install(state) {
  /* npm is npm.cmd on Windows, and spawning a .cmd needs a shell since
   * Node's 2024 fix for batch-file argument injection. PowerShell's
   * script-signing policy is why it is not `npm` from a .ps1. */
  const r = isWin ? sh('npm.cmd', ['install'], { shell: true }) : sh('npm', ['install']);
  if (r.status !== 0) stop('npm install failed (exit ' + r.status + (r.error ? ', ' + r.error.message : '') + '); see above.');
  state.lockHash = lockHash();
  writeState(state);
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) { console.log(HELP); return 0; }
  if (opts.errors.length) { opts.errors.forEach(e => say('STOPPED: ' + e)); return 2; }

  let real = ROOT;
  try { real = fs.realpathSync.native(ROOT); } catch (e) { /* the resolved path will do */ }
  const state = readState();
  /* BOTH SPELLINGS go to the guard (review, 2026-12-21). On Windows
   * realpathSync.native resolves a MAPPED NETWORK DRIVE to its UNC path
   * (X:\Shared_AI\... becomes \\server\share\...) and a subst drive to
   * its target, so comparing only the real path refused the test checkout
   * on exactly the kind of drive a folder named Shared_AI tends to be — and
   * no longer recognised Astra's copy by name either. The resolved path is
   * the drive-letter spelling the user and CLAUDE.md use. */
  const facts = {
    root: real,
    guard: isTestCheckout([ROOT, real], process.env, opts.here),
    platform: process.platform,
    branch: git(['rev-parse', '--abbrev-ref', 'HEAD']).out || null,
    lockChanged: lockHash() !== state.lockHash,
    electronPresent: !!electronPath(),
    modelsStaged: modelsStaged()
  };
  const steps = plan(opts, facts);
  if (opts.dryRun) {
    say('dry run — nothing will be done');
    steps.forEach((s, i) => say('[' + (i + 1) + '/' + steps.length + '] ' + s.id + ': ' + s.text));
    return facts.guard.ok ? 0 : 2;
  }
  const step = id => { const s = steps.find(x => x.id === id); say(id + ': ' + s.text); return s.run; };

  if (!step('guard')) return 2;
  if (step('update')) update(opts);

  /* The plan was made before the pull; the pull may have changed the
   * lockfile, so ask again rather than trust the earlier answer. */
  if (!opts.noPull && !facts.guard.noGit) facts.lockChanged = lockHash() !== state.lockHash;
  if (facts.lockChanged || !electronPath()) { say('install: npm install'); install(state); }
  else say('install: skip, package-lock.json unchanged since the last launch');

  say('unpack: node tools/pack.cjs unpack');
  const u = sh(process.execPath, [path.join('tools', 'pack.cjs'), 'unpack']);
  if (u.status !== 0) stop('tools/pack.cjs unpack failed (exit ' + u.status + '); the station geometry may be stale.');

  if (!modelsStaged()) {
    say('models: node tools/fetch-models.mjs');
    const m = sh(process.execPath, [path.join('tools', 'fetch-models.mjs')]);
    if (m.status !== 0 || !modelsStaged()) {
      say('the reader model is not staged; the game will read typed messages with the phrase matcher');
    }
  } else say('models: staged');

  const exe = electronPath();
  if (!exe) stop('electron is not in node_modules even after npm install; run npm install by hand and read what it says.');
  const profile = opts.career ? null : path.join(ROOT, PROFILE_DIR);
  if (opts.career) say('WARNING: --career — this run plays and autosaves on your real career in %APPDATA%\\Manifest.');
  else fs.mkdirSync(profile, { recursive: true });
  const reportFile = path.join(ROOT, REPORT_FILE);
  try { fs.unlinkSync(reportFile); } catch (e) { /* none from last time */ }
  const crashFile = crashLogPath(profile);
  const crashFrom = fileSize(crashFile);

  const env = Object.assign({}, process.env, {
    MANIFEST_REPORT: reportFile,
    MANIFEST_COMMIT: git(['rev-parse', '--short', 'HEAD']).out || ''
  });
  if (profile) env.MANIFEST_PROBE_USERDATA = profile;
  else delete env.MANIFEST_PROBE_USERDATA;
  /* A shell that set this for something else would make Electron act as
   * plain node and never open a window. */
  delete env.ELECTRON_RUN_AS_NODE;

  const args = ['.', '--dev'].concat(opts.passthrough);
  say('launch: ' + exe + ' ' + args.join(' ') + (profile ? '  (test profile)' : '  (REAL career)'));
  const child = cp.spawn(exe, args, { cwd: ROOT, env, stdio: 'inherit' });

  let reported = false, shownCrash = 0;
  const report = () => {
    if (reported) return;
    let data = null;
    try { data = JSON.parse(fs.readFileSync(reportFile, 'utf8')); } catch (e) { return; }
    reported = true;
    const crashes = newLines(crashFile, crashFrom);
    shownCrash = crashes.length;
    say('report:');
    summarise(data, crashes).lines.forEach(l => console.log('  ' + l));
  };
  const started = Date.now();
  let nagged = false;
  const poll = setInterval(() => {
    report();
    if (!reported && !nagged && Date.now() - started > 60000) {
      nagged = true; say('no launch report after a minute; the page may not have loaded. Still waiting.');
    }
  }, 1000);

  return new Promise(resolve => {
    child.on('error', e => { clearInterval(poll); say('STOPPED: electron would not start: ' + e.message); resolve(1); });
    child.on('exit', (code, signal) => {
      clearInterval(poll);
      report();
      if (!reported) {
        say('report:');
        summarise(null, newLines(crashFile, crashFrom)).lines.forEach(l => console.log('  ' + l));
      } else {
        const late = newLines(crashFile, crashFrom).slice(shownCrash);
        if (late.length) { say('crash.log, written after the report:'); late.slice(-12).forEach(l => console.log('  ' + l)); }
      }
      say('electron exited ' + (signal ? 'on ' + signal : 'with ' + code));
      resolve(signal ? 1 : (code || 0));
    });
  });
}

module.exports = { parseArgs, isTestCheckout, normalisePath, plan, summarise,
                   DEFAULT_TEST_DIR, ASTRAS_COPY, STATE_FILE, PROFILE_DIR, REPORT_FILE };

if (require.main === module) {
  Promise.resolve().then(main).then(code => process.exit(code || 0),
    e => { say('STOPPED: ' + (e && e.stack || e)); process.exit(1); });
}
