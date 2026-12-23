/* make-shortcut.cjs — put a Manifest icon on the Desktop that starts the game.
 *
 *     tools\make-shortcut.cmd                 (double-click it; once is enough)
 *     node tools/make-shortcut.cjs --start-menu   also add one to the Start menu
 *     node tools/make-shortcut.cjs --dry-run      say what it would make, make nothing
 *
 * Astra, 2026-12-21: "what I want is an icon I can click which launches
 * Manifest". What prompted it: a pull, then index.html double-clicked from
 * disk, and every port drawn as the old procedural stand-in. A file:// page
 * cannot read the station geometry, which is stored packed
 * (src/ports/*.js.gz, tools/pack.cjs) until `npm run unpack` writes the
 * plain copies, so after a pull it shows whatever was last unpacked or
 * nothing at all. Electron does not have that problem: electron/main.js
 * unpacks the geometry in memory on the way to the page.
 *
 * So the icon is Electron on THIS checkout - `electron.exe "<checkout>"`,
 * the same thing as `npm start` - and not a packaged build. A packaged
 * build (npm run dist:win) is a snapshot and would need building again
 * after every pull; this shortcut runs whatever the checkout holds, so a
 * pull is all an update takes. It plays the REAL career (%APPDATA%\Manifest),
 * as npm start does. It never runs git: what is in the checkout is what
 * you play, and pulling stays yours to do.
 *
 * One consequence of not being packaged: electron/main.js opens an
 * unpackaged run with ?dev=1, so the developer's panel is THERE (Ctrl+`
 * toggles it) though nothing of it shows until asked for.
 *
 * The icon is build/icon.ico, drawn by tools/make-icon.js --ico: a Windows
 * shortcut takes its picture only from an .ico or an .exe.
 *
 * The .lnk is written by PowerShell's WScript.Shell, passed as -Command
 * and not as a .ps1 file: the Crawler refuses unsigned scripts, and an
 * inline command is not a script file (the same reason crawler-play is a
 * .cmd).
 *
 * The rules - where things are, what is refused and why - are plan() and
 * psCommand(), pure, tested under node (test/makeshortcut.test.js).
 */
'use strict';

const fs = require('fs');
const path = require('path');
const cp = require('child_process');

/* PowerShell single-quoted string: '' is the only escape it has, and
 * nothing inside is expanded. A checkout under a folder called "Astra's"
 * must not break the command. */
function psq(s) { return "'" + String(s).replace(/'/g, "''") + "'"; }

/* facts: { root, platform, electron (path or null), icon (path or null),
 *          desktop, startMenu (folder or null) }
 * opts:  { startMenu, dryRun }
 * Returns { ok, why, links: [{ file, target, args, cwd, icon }] }. */
function plan(facts, opts) {
  opts = opts || {};
  if (facts.platform !== 'win32') {
    return { ok: false, why: 'This makes a Windows shortcut (.lnk); on ' + facts.platform +
             ' start the game with `npm start` from ' + facts.root + '.' };
  }
  if (!facts.electron) {
    return { ok: false, why: 'Electron is not installed in ' + facts.root +
             ' (node_modules\\electron). Run `npm install` there once, then run this again.' };
  }
  if (!facts.desktop) return { ok: false, why: 'Could not find your Desktop folder.' };
  /* Quoted, because a checkout path can hold spaces and Electron reads the
   * first argument as the app's folder. */
  const link = {
    target: facts.electron,
    args: '"' + facts.root + '"',
    cwd: facts.root,
    /* Without our .ico the shortcut still works, with Electron's own atom
     * for a picture - worse, but not a reason to refuse. */
    icon: facts.icon || facts.electron
  };
  const links = [Object.assign({ file: path.win32.join(facts.desktop, 'Manifest.lnk') }, link)];
  if (opts.startMenu) {
    if (!facts.startMenu) return { ok: false, why: 'Could not find your Start menu folder.' };
    links.push(Object.assign({ file: path.win32.join(facts.startMenu, 'Manifest.lnk') }, link));
  }
  return { ok: true, links: links };
}

/* One PowerShell command that writes every link. */
function psCommand(links) {
  return ['$sh = New-Object -ComObject WScript.Shell'].concat(links.map(l =>
    '$l = $sh.CreateShortcut(' + psq(l.file) + '); ' +
    '$l.TargetPath = ' + psq(l.target) + '; ' +
    '$l.Arguments = ' + psq(l.args) + '; ' +
    '$l.WorkingDirectory = ' + psq(l.cwd) + '; ' +
    '$l.IconLocation = ' + psq(l.icon + ',0') + '; ' +
    '$l.Description = ' + psq('Manifest') + '; ' +
    '$l.Save()')).join('; ');
}

/* ---- the impure half: look, then do ------------------------------------ */

function electronExe(root) {
  const pkg = path.join(root, 'node_modules', 'electron');
  let rel = process.platform === 'win32' ? 'electron.exe' : 'electron';
  try { rel = fs.readFileSync(path.join(pkg, 'path.txt'), 'utf8').trim() || rel; } catch (e) { /* default */ }
  const exe = path.join(pkg, 'dist', rel);
  return fs.existsSync(exe) ? exe : null;
}

/* The shell's own answer for Desktop and Start menu, not %USERPROFILE%\Desktop:
 * OneDrive moves the Desktop and a guessed path would put the icon nowhere. */
function shellFolder(name) {
  const r = cp.spawnSync('powershell', ['-NoProfile', '-Command',
    "[Environment]::GetFolderPath('" + name + "')"], { encoding: 'utf8' });
  const out = (r.stdout || '').trim();
  return r.status === 0 && out ? out : null;
}

function main(argv) {
  const opts = { startMenu: argv.includes('--start-menu'), dryRun: argv.includes('--dry-run') };
  const root = path.resolve(__dirname, '..');
  const win = process.platform === 'win32';
  let icon = path.join(root, 'build', 'icon.ico');
  if (!fs.existsSync(icon)) {
    const r = cp.spawnSync(process.execPath, [path.join(root, 'tools', 'make-icon.js'), '--ico'], { stdio: 'inherit' });
    if (r.status !== 0 || !fs.existsSync(icon)) icon = null;
  }
  const facts = {
    root: root, platform: process.platform, electron: electronExe(root), icon: icon,
    desktop: win ? shellFolder('Desktop') : null,
    startMenu: win && opts.startMenu ? shellFolder('Programs') : null
  };
  const p = plan(facts, opts);
  if (!p.ok) { console.log('make-shortcut: ' + p.why); return 1; }
  p.links.forEach(l => console.log((opts.dryRun ? 'would make ' : 'making ') + l.file +
    '\n    runs ' + l.target + ' ' + l.args + '\n    icon ' + l.icon));
  if (opts.dryRun) return 0;
  const r = cp.spawnSync('powershell', ['-NoProfile', '-Command', psCommand(p.links)], { stdio: 'inherit' });
  if (r.status !== 0) { console.log('make-shortcut: PowerShell could not write the shortcut (exit ' + r.status + ').'); return 1; }
  console.log('Done. Double-click Manifest on your Desktop to play. After a git pull it runs the new build: no need to run this again.');
  return 0;
}

if (require.main === module) process.exitCode = main(process.argv.slice(2));
module.exports = { plan, psCommand, psq };
