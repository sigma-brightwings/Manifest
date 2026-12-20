/* main.js — the Electron shell.
 *
 * This file adds a window around the game and nothing else. The game itself
 * is untouched: index.html and src/*.js still run by double-clicking
 * index.html in a browser, exactly as before, and this shell loads the very
 * same files. If this directory were deleted the game would still work.
 *
 * Two decisions worth the words:
 *
 * The files are served over a custom `game://` scheme rather than loaded
 * from file://. Chromium treats file:// as an opaque origin: localStorage
 * is unreliable there and history.replaceState throws, which would cost the
 * save system and the seed-in-the-URL trick — the two things the game keeps
 * outside its own memory. A registered standard scheme is a real origin, so
 * both work, and the origin stays the same across every build and update,
 * which is what makes a save survive a new version.
 *
 * There is no preload and no Node in the renderer. The game asks the
 * platform for a canvas, a clock and localStorage; it has never wanted a
 * file system. Handing it one would only widen what a bug could reach.
 */
'use strict';

const { app, BrowserWindow, Menu, protocol, net, shell, ipcMain, dialog } = require('electron');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { readPacked, typeOf: packedType } = require('./packed.js');
const plansfs = require('./plansfs.js');
const prefs = require('./prefs.js');
const { launchUrl, wantLauncher } = require('./launch-url.js');

/* ---- THE RENAME CARRIES THE SAVES ------------------------------------
 *
 * The game was "Procedural Space Game" through 0.3.0-beta and is Manifest
 * from here on. The `game://` origin is unchanged, which is what the note
 * above says a save depends on — and it is only half of what a save
 * depends on. The other half is WHERE that origin's storage sits on disk,
 * and Electron derives that from productName: %APPDATA%\Procedural Space
 * Game yesterday, %APPDATA%\Manifest today. Rename the app and every
 * career quietly becomes a fresh start, with nothing broken and nothing
 * thrown.
 *
 * So: once, on the first run under the new name, if there is no storage
 * here yet and there is some under the old name, bring it across.
 *
 * COPIED, NOT MOVED, and that is the whole of the risk management. A copy
 * that fails half way leaves the original where it was; a move that fails
 * half way is a lost career. It also means an older build still finds its
 * own saves, which is what makes rolling back to 0.3.0-beta harmless.
 * The cost is one duplicated folder on one machine, once.
 *
 * Before app.whenReady() on purpose: the session that owns this storage is
 * built during startup, and a directory moved under a running session is
 * a directory the session is no longer looking at. */
const PREVIOUS_APP_NAME = 'Procedural Space Game';

function carrySavesAcrossTheRename() {
  try {
    const here = app.getPath('userData');
    if (fs.existsSync(here)) return;                 // moved already, or new install
    const before = path.join(path.dirname(here), PREVIOUS_APP_NAME);
    if (!fs.existsSync(before)) return;              // nothing to carry
    fs.cpSync(before, here, { recursive: true });
    console.log('carried saves across the rename: ' + before + ' -> ' + here);
  } catch (e) {
    /* A failed migration is a career that looks new, which is bad. A
     * migration that throws is a game that will not start at all, which is
     * worse — and the original is still sitting there either way. */
    console.error('could not carry saves across the rename: ' + e.message);
  }
}

/* PROBES NEVER TOUCH A REAL CAREER. tools/electron-probe.cjs sets this to a
 * scratch folder, so a probe's autosave lands there and not in %APPDATA%.
 * Before the migration on purpose: a probe has no saves to carry.
 * (Restored 2026-10-19 — written 2026-10-15 on Driftwood, committed, and
 * lost from this copy in a later merge.) */
if (process.env.MANIFEST_PROBE_USERDATA) {
  app.setPath('userData', process.env.MANIFEST_PROBE_USERDATA);
} else {
  carrySavesAcrossTheRename();
}

/* The game's own root: index.html and src/ sit one level above this file,
 * both in development and inside the packaged app, so one expression covers
 * both cases and there is no isPackaged branch to get wrong. */
const ROOT = path.join(__dirname, '..');

/* `--seed=<seed>` starts somewhere else (2026-12-11). Astra wanted the
 * desktop build to open on kawartha's ore-rich Zuexis, and the hash is the
 * only road in: `kawartha:s349` is that star's own seed, and star zero
 * carries its seed unchanged, so the flag drops you into exactly it. */
const SEED_ARG = process.argv.find(a => a.startsWith('--seed='));
const START_SEED = SEED_ARG ? SEED_ARG.slice('--seed='.length) : 'kawartha';
/* `--showcase` opens the showcase start (src/start.js SHOWCASE, 2026-12-12):
 * the same ?start=showcase the browser build takes. */
const SHOWCASE = process.argv.includes('--showcase');

/* Old integrated GPUs — the kind in the laptops this is meant to run on —
 * are sometimes on Chromium's blocklist for drivers that are in fact fine.
 * Being blocked means falling back to software WebGL, which turns a smooth
 * frame into a slideshow. Ask for the hardware; Chromium still refuses if
 * the driver genuinely cannot. */
app.commandLine.appendSwitch('ignore-gpu-blocklist');

/* Laptops with two GPUs (Intel integrated + discrete AMD) let Chromium pick,
 * and it tends to pick the Intel chip to save power. The game is the one
 * thing on this machine that wants the discrete card (an RX 540, 4 GB VRAM, on the Latitude 5424), so
 * ask for it. Like the switch above this is a request: Chromium and the
 * driver can still decline, and Windows' own per-app setting (Settings >
 * System > Display > Graphics) overrides it. Before app ready on purpose —
 * the GPU process is launched during startup and reads switches then. */
app.commandLine.appendSwitch('force_high_performance_gpu');

/* Must run before app ready: this is what makes `game://` a real origin
 * (secure, same-origin, storage-bearing) rather than an opaque one. */
protocol.registerSchemesAsPrivileged([{
  scheme: 'game',
  privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true }
}]);

function serveGameScheme() {
  protocol.handle('game', async (request) => {
    let pathname;
    try {
      pathname = decodeURIComponent(new URL(request.url).pathname);
    } catch (e) {
      return new Response('bad request', { status: 400 });
    }
    if (pathname === '/' || pathname === '') pathname = '/index.html';

    /* Resolve first, then check the result is still inside ROOT. Checking
     * the request string instead would be checking the attacker's spelling
     * rather than the file that actually gets opened. */
    const file = path.resolve(ROOT, '.' + pathname);
    if (file !== ROOT && !file.startsWith(ROOT + path.sep)) {
      return new Response('forbidden', { status: 403 });
    }
    /* Stored packed (tools/pack.cjs, 2026-10-30): the station geometry
     * ships as src/ports/*.js.gz, and is unpacked here, in memory, on the
     * way to the page. See electron/packed.js. */
    try {
      const packed = await readPacked(file);
      if (packed) return new Response(packed, { status: 200, headers: { 'content-type': packedType(file) } });
    } catch (e) {
      return new Response('unreadable: ' + pathname, { status: 500 });
    }
    return net.fetch(pathToFileURL(file).toString());
  });
}

/* A developer's run: not packaged, or started with --dev. It opens the
 * page with ?dev (devharness.js), and (2026-12-19) it alone gets the plans
 * bridge (game-preload.js) and the launcher. */
const DEV = !app.isPackaged || process.argv.includes('--dev');

/* The one game window. The launcher's Play and designer buttons reuse it
 * when it is open, rather than stacking games up. */
let gameWin = null;

function createWindow(url) {
  const win = new BrowserWindow({
    /* Full screen from the first frame: a cockpit with a title bar above it
     * is a cockpit in a box. F11 gets the desktop back. The width/height
     * below are what the window falls back to the moment it leaves full
     * screen, so they still matter. */
    fullscreen: true,
    width: 1440,
    height: 900,
    minWidth: 900,
    minHeight: 600,
    /* The game's own void, so there is no white flash before the first
     * frame lands. */
    backgroundColor: '#04060c',
    show: false,
    title: 'Manifest',
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      backgroundThrottling: false,
      spellcheck: false,
      /* The station designer's plans bridge: on a developer's run only,
       * and it reaches one folder (plansfs.js). There is still no Node in
       * the page and, in a release, no preload at all. */
      preload: DEV ? path.join(__dirname, 'game-preload.js') : undefined
    }
  });

  /* The default menu binds Ctrl+W, Ctrl+R and a dozen function keys. The
   * game uses F1-F10 for its instrument pages and would lose them to a menu
   * nobody wants. F11 and F12 are put back by hand below. */
  Menu.setApplicationMenu(null);

  win.once('ready-to-show', () => win.show());

  win.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return;
    if (input.key === 'F11') {
      win.setFullScreen(!win.isFullScreen());
      event.preventDefault();
    } else if (input.key === 'F12') {
      win.webContents.toggleDevTools();
      event.preventDefault();
    }
  });

  /* Nothing in the game navigates anywhere, so anything that tries is
   * either a bug or something unwelcome. Links open in the real browser;
   * the window itself never leaves the game. */
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith('game://')) event.preventDefault();
  });

  /* WHEN THE WINDOW DIES, SAY WHY. 2026-10-15: auto-dock at Ashford
   * Undercroft, a solid grey screen, and the app closed — with nothing
   * left behind but a burst of LiveKernelEvent 141 (GPU timeout) in the
   * Windows event log. A grey window that vanishes is Chromium losing its
   * GPU process, and Electron exits once that has happened too often;
   * none of it reached the game, so the game could not report it. These
   * lines put the reason in a file you can read afterwards. */
  watchForCrashes(win);

  /* A developer's run (not packaged, or started with --dev) opens the
   * page with ?dev, which turns on the developer's panel (devharness.js).
   * The protocol handler reads only the path, so the query is harmless. */
  const dev = DEV;
  const query = [dev ? 'dev=1' : '', SHOWCASE ? 'start=showcase' : ''].filter(Boolean).join('&');
  win.loadURL(url || ('game://psg/index.html' + (query ? '?' + query : '') + '#' + encodeURIComponent(START_SEED)));
  gameWin = win;
  win.on('closed', () => { if (gameWin === win) gameWin = null; });
  return win;
}

function openGame(url) {
  if (gameWin && !gameWin.isDestroyed()) { gameWin.loadURL(url); gameWin.show(); gameWin.focus(); return gameWin; }
  return createWindow(url);
}

/* ---- THE LAUNCHER (2026-12-19) ------------------------------------------
 * Astra: "I need that to have an electron based launcher and developer
 * harness." On a developer's run it opens before the game (launch-url.js
 * wantLauncher: not for a release, not for the probes, not when the
 * command line already says what to start). */
let launcherWin = null;
function openLauncher() {
  if (launcherWin && !launcherWin.isDestroyed()) { launcherWin.show(); launcherWin.focus(); return launcherWin; }
  launcherWin = new BrowserWindow({
    width: 760, height: 860, minWidth: 640, minHeight: 600, backgroundColor: '#04060c', title: 'Manifest - launcher',
    autoHideMenuBar: true,
    webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: true,
                      preload: path.join(__dirname, 'launcher-preload.js') }
  });
  launcherWin.loadFile(path.join(__dirname, 'launcher.html'));
  launcherWin.on('closed', () => { launcherWin = null; });
  return launcherWin;
}

function launcherIpc() {
  const ud = () => app.getPath('userData');
  const root = () => prefs.plansRoot(ud(), ROOT, app.isPackaged);
  ipcMain.handle('launcher:prefs', () => Object.assign(prefs.read(ud()), { plansRoot: root() }));
  ipcMain.handle('launcher:setPrefs', (e, p) => prefs.write(ud(), p));
  ipcMain.handle('launcher:play', (e, o) => {
    try { openGame(launchUrl(o)); return { ok: true }; } catch (err) { return { ok: false, why: err.message }; }
  });
  ipcMain.handle('launcher:design', (e, mode) => {
    const p = prefs.read(ud());
    try { openGame(launchUrl({ seed: p.seed, dev: true, design: mode })); return { ok: true }; }
    catch (err) { return { ok: false, why: err.message }; }
  });
  ipcMain.handle('launcher:pickFolder', async () => {
    const r = await dialog.showOpenDialog(launcherWin, { title: 'The repo the plans go in', properties: ['openDirectory'] });
    if (r.canceled || !r.filePaths.length) return { ok: false };
    prefs.write(ud(), { plansFolder: r.filePaths[0] });
    return { ok: true, folder: r.filePaths[0] };
  });
  ipcMain.handle('launcher:crashLog', async () => {
    const f = path.join(ud(), 'crash.log');
    if (!fs.existsSync(f)) return { ok: false, why: 'no crash log - nothing has crashed on this machine' };
    const err = await shell.openPath(f);
    return err ? { ok: false, why: err } : { ok: true };
  });
  ipcMain.handle('launcher:runTests', (e, group) => {
    const send = (line) => { if (launcherWin && !launcherWin.isDestroyed()) launcherWin.webContents.send('launcher:testLine', line); };
    const cwd = root();
    if (!fs.existsSync(path.join(cwd, 'tools', 'run-tests.js'))) return { ok: false, why: 'no tools/run-tests.js in ' + cwd + ' - set the plans folder to the repo' };
    const args = ['tools/run-tests.js'].concat(group ? [group] : []);
    let child;
    try { child = spawn('node', args, { cwd: cwd, shell: process.platform === 'win32' }); }
    catch (err) { return { ok: false, why: 'node could not be started: ' + err.message }; }
    send('$ node ' + args.join(' ') + '   (in ' + cwd + ')');
    let buf = '';
    const feed = (d) => { buf += d; const lines = buf.split(/\r?\n/); buf = lines.pop(); lines.forEach(send); };
    child.stdout.on('data', feed); child.stderr.on('data', feed);
    child.on('error', (err) => send('node could not be started - is Node.js installed and on the PATH? (' + err.message + ')'));
    child.on('close', (code) => { if (buf) send(buf); send('-- finished, exit ' + code); });
    return { ok: true };
  });
}

function crashLog(line) {
  try {
    fs.appendFileSync(path.join(app.getPath('userData'), 'crash.log'),
                      new Date().toISOString() + '  ' + line + '\n');
  } catch (e) { /* a log that cannot be written must never take the game with it */ }
}

function watchForCrashes(win) {
  win.webContents.on('render-process-gone', (event, details) => {
    crashLog('renderer gone: ' + details.reason + ' (exit ' + details.exitCode + ')');
  });
  win.webContents.on('unresponsive', () => crashLog('window unresponsive'));
  win.webContents.on('responsive', () => crashLog('window responsive again'));
  /* The game's own console errors, which otherwise die with the window. */
  /* Event object only (2026-12-13, Electron 45). The positional arguments
   * were deprecated in 35 and Electron warns whenever a listener so much as
   * declares them, so the old read-either fallback went; everything it read
   * is on the event, with level as a string. */
  win.webContents.on('console-message', (event) => {
    if (event.level === 'error') {
      crashLog('console error: ' + event.message + '  @ ' + event.sourceId + ':' + event.lineNumber);
    }
  });
}

/* The GPU process is not the window's, so it is watched from the app. */
app.on('child-process-gone', (event, details) => {
  crashLog(details.type + ' process gone: ' + details.reason +
           ' (exit ' + details.exitCode + ')' + (details.name ? ' ' + details.name : ''));
});

/* The plans bridge's other end (2026-12-19), registered on a developer's
 * run only. The folder is the launcher's setting (prefs.js plansRoot). */
function plansIpc() {
  const root = () => prefs.plansRoot(app.getPath('userData'), ROOT, app.isPackaged);
  ipcMain.handle('plans:folder', () => ({ ok: true, folder: root() }));
  ipcMain.handle('plans:list', (e, kind) => plansfs.list(root(), kind));
  ipcMain.handle('plans:load', (e, kind, name) => plansfs.load(root(), kind, name));
  ipcMain.handle('plans:save', (e, kind, name, text) => plansfs.save(root(), kind, name, text));
  ipcMain.handle('plans:loadRules', () => plansfs.loadRules(root()));
  ipcMain.handle('plans:saveRules', (e, text) => plansfs.saveRules(root(), text));
  ipcMain.handle('launcher:open', () => { if (typeof openLauncher === 'function') openLauncher(); return { ok: true }; });
}

app.whenReady().then(() => {
  serveGameScheme();
  if (DEV) { plansIpc(); launcherIpc(); }
  if (wantLauncher({ dev: DEV, argv: process.argv, env: process.env })) openLauncher();
  else createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

/* The game saves on beforeunload, which the window close fires, so quitting
 * on last-window-closed is also what commits the career. */
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
