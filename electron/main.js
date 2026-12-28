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

const { app, BrowserWindow, Menu, protocol, net, session, shell, ipcMain, dialog, screen } = require('electron');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { readPacked, typeOf: packedType } = require('./packed.js');
const plansfs = require('./plansfs.js');
const prefs = require('./prefs.js');
const { launchUrl, wantLauncher } = require('./launch-url.js');
const gpuCheck = require('./gpu-check.js');
const gpuPref = require('./gpu-pref.js');
const gpuLinux = require('./gpu-linux.js');
const offline = require('./offline.js');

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
/* `--launcher` opens the developer's launcher, and makes the run a
 * developer's (as --dev does). Two launchers were built on 2026-12-19, on
 * two branches, both on this flag: the window (launcher.html: seed, start,
 * designers, tests) and the test range (src/devlaunch.js, ?start=dev: any
 * ship, crew, fit and place). Joined 2026-12-21: the flag opens the
 * window, and its TEST RANGE button opens the other.
 * `--scenario=<file.json>` launches a scenario kept as a file — what the
 * launcher's Export writes — straight into the game, so a test can be a
 * desktop shortcut. `npm run launcher` is the first of these. */
const LAUNCHER = process.argv.includes('--launcher');
const SCENARIO_ARG = process.argv.find(a => a.startsWith('--scenario='));
function scenarioQuery() {
  if (!SCENARIO_ARG) return '';
  try {
    const text = fs.readFileSync(SCENARIO_ARG.slice('--scenario='.length), 'utf8');
    JSON.parse(text);                        // a broken file is said here, not as a blank launch
    return 'scn=' + Buffer.from(text, 'utf8').toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  } catch (e) {
    console.error('--scenario: ' + e.message);
    return '';
  }
}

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
 * System > Display > Graphics) overrides it; gpu-check.js looks at what
 * came of it and warnIfWrongCard says so. Before app ready on purpose —
 * the GPU process is launched during startup and reads switches then. */
app.commandLine.appendSwitch('force_high_performance_gpu');

/* SharedArrayBuffer, so that the radio's letter writer (src/writermodel.js,
 * 2026-12-24, a test, off by default) can use more than one CPU thread. The
 * other way to have it is to make game:// cross-origin isolated, which
 * would put a condition on everything the page ever loads. */
app.commandLine.appendSwitch('enable-features', 'SharedArrayBuffer');

/* On Linux the card is chosen by how the program is started, so a start
 * without the launcher's choice in it is done over, once (gpu-linux.js). */
if (process.platform === 'linux') {
  const env = gpuLinux.wanted(prefs.read(app.getPath('userData')).gpu, process.env);
  if (env) { Object.assign(process.env, env); app.relaunch(); app.exit(0); }
}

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

/* A developer's run: not packaged, or started with --dev,
 * --launcher or --scenario=. It opens the
 * page with ?dev (devharness.js), and (2026-12-19) it alone gets the plans
 * bridge (game-preload.js) and the launcher. */
const DEV = !app.isPackaged || process.argv.includes('--dev') || LAUNCHER || !!SCENARIO_ARG;

/* The one game window. The launcher's Play and designer buttons reuse it
 * when it is open, rather than stacking games up. */
let gameWin = null;

/* FULL SCREEN, AND KEPT THERE (2026-12-27). On Linux full screen is a
 * request to the desktop, which can drop it, and the game is then in a box
 * with the taskbar showing. ELECTRON DOES NOT NOTICE: isFullScreen() goes on
 * saying yes and asking again does nothing (measured on Cinnamon, Mint's
 * desktop). So the window is measured against the screen it is on, and put
 * right by going out of full screen and back in. Looked at once it is up,
 * whenever its size changes and whenever it comes back to the front. F11 is
 * the player's word, and is what `wanted` holds. A desktop that never gives
 * the whole screen is asked three times and then left be. */
function fillsScreen(win) {
  if (process.platform !== 'linux') return win.isFullScreen();
  const b = win.getBounds(), d = screen.getDisplayMatching(b).bounds;
  return b.width >= d.width - 2 && b.height >= d.height - 2;
}
function keepFullScreen(win) {
  const keep = { wanted: true };
  if (process.platform !== 'linux') return keep;
  let timer = null, tries = 0;
  const look = () => {
    timer = null;
    if (win.isDestroyed() || !keep.wanted || !win.isVisible() || win.isMinimized()) return;
    if (fillsScreen(win)) { tries = 0; return; }
    if (tries++ >= 3) return;
    win.setFullScreen(false); win.setFullScreen(true);
    soon();
  };
  const soon = () => { clearTimeout(timer); timer = setTimeout(look, 400); };
  ['show', 'focus', 'resize', 'restore'].forEach((e) => win.on(e, soon));
  win.on('closed', () => clearTimeout(timer));
  return keep;
}

function createWindow(opts) {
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

  const full = keepFullScreen(win);
  win.once('ready-to-show', () => win.show());

  win.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return;
    if (input.key === 'F11') {
      full.wanted = !fillsScreen(win);
      if (full.wanted && win.isFullScreen()) win.setFullScreen(false);
      win.setFullScreen(full.wanted);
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
    /* One address opens a window of the shell's own: the station workshop
     * (electron/workshop.js, 2026-12-20). That lets a page of the game,
     * the developer's panel say, offer the workshop as a plain link
     * without the renderer being handed Node to start it with. */
    if (url === WORKSHOP_URL) openWorkshop();
    else if (/^https?:/.test(url)) shell.openExternal(url);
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
  win.webContents.on('did-finish-load', () => warnIfWrongCard(win));

  /* The first game window is the one the launcher reuses (openGame). */
  if (!gameWin) {
    gameWin = win;
    win.on('closed', () => { if (gameWin === win) gameWin = null; });
  }

  /* A game window the station workshop or the launcher asked for opens on the address it
   * named: the game with a model the workshop has just converted, to be
   * looked at where it will be flown. Only ever the game's own page. */
  if (opts && opts.url && opts.url.startsWith('game://psg/index.html')) {
    win.loadURL(opts.url);
    if (process.env.MANIFEST_REPORT) scheduleLaunchReport(win, process.env.MANIFEST_REPORT);
    return win;
  }

  /* A developer's run (not packaged, or started with --dev) opens the
   * page with ?dev, which turns on the developer's panel (devharness.js).
   * The protocol handler reads only the path, so the query is harmless. */
  const scn = scenarioQuery();
  const query = [DEV ? 'dev=1' : '', SHOWCASE ? 'start=showcase' : scn ? 'start=dev' : '', scn]
    .filter(Boolean).join('&');
  win.loadURL('game://psg/index.html' + (query ? '?' + query : '') + '#' + encodeURIComponent(START_SEED));
  if (process.env.MANIFEST_REPORT) scheduleLaunchReport(win, process.env.MANIFEST_REPORT);
  return win;
}

function openGame(url) {
  if (gameWin && !gameWin.isDestroyed()) { gameWin.loadURL(url); gameWin.show(); gameWin.focus(); return gameWin; }
  return createWindow({ url });
}

/* ---- THE RIGHT GRAPHICS CARD (2026-12-24) -------------------------------
 * The switch at the top of this file asks for the fast card and Windows may
 * say no, in silence. gpu-check.js holds what counts as wrong and the words
 * for it; these ask the page and show the box. ONCE A RUN, never over a
 * probe (nobody is there to press the button; crawler-play also names a
 * profile, but its report file marks it as a person playing), and never
 * again once told so. The steps in the box are Windows' own, so elsewhere
 * it stays quiet. Like the launch report, it must never cost the game
 * anything: every failure here is silence. */
let gpuTold = false;

async function askCard(win) {
  const renderer = await win.webContents.executeJavaScript(gpuCheck.PAGE_PROBE, true);
  const info = await app.getGPUInfo('basic').catch(() => null);
  return gpuCheck.judge(renderer, info && info.gpuDevice);
}
function openCardSettings() { return shell.openExternal(gpuCheck.SETTINGS_URL); }

/* Starting again, for a card that counts from the next start. Quit and not
 * exit: the game saves as its window closes. The portable build is unpacked
 * into a folder that is deleted behind it, so it cannot start itself and the
 * player is asked to. */
function canRestart() { return !process.env.PORTABLE_EXECUTABLE_FILE; }
function restart() {
  if (process.platform === 'linux') gpuLinux.forget(process.env);
  app.relaunch(); app.quit();
}

/* What the warning's button does: Windows is told, and she starts again on
 * the right card. If Windows will not have it, or has it and took no notice,
 * its own page opens. */
async function useFastCard(win) {
  try {
    /* Told already and still on the slow chip: starting again would only
     * bring this same box back. */
    if (await gpuPref.get(process.execPath) === 'fast') return openCardSettings();
    await gpuPref.set(process.execPath, 'fast');
  }
  catch (e) { console.error('graphics card setting: ' + e.message); return openCardSettings(); }
  if (canRestart()) return restart();
  await dialog.showMessageBox(win, { type: 'info', title: 'Manifest', message: 'That is set.',
    detail: 'Close Manifest and start it again to use the faster card.', buttons: ['OK'] });
}

async function warnIfWrongCard(win) {
  if (gpuTold || process.platform !== 'win32') return;
  if (process.env.MANIFEST_PROBE_USERDATA && !process.env.MANIFEST_REPORT) return;
  try {
    const card = await askCard(win);
    if (gpuTold || !card.wrong || win.isDestroyed()) return;
    if (prefs.read(app.getPath('userData')).gpuQuiet) return;
    gpuTold = true;
    const say = gpuCheck.notice(card, process.execPath);
    const fixable = card.kind === 'integrated';
    const r = await dialog.showMessageBox(win, {
      type: 'warning', title: 'Manifest', message: say.message, detail: say.detail,
      buttons: fixable ? ['Use the ' + card.better, 'Play anyway'] : ['Play anyway'],
      defaultId: fixable ? 1 : 0, cancelId: fixable ? 1 : 0, noLink: true,
      checkboxLabel: 'Don\'t tell me again', checkboxChecked: false
    });
    if (r.checkboxChecked) prefs.write(app.getPath('userData'), { gpuQuiet: true });
    if (fixable && r.response === 0) await useFastCard(win);
  } catch (e) { console.error('graphics card check: ' + e.message); }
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
  /* The build's own name for itself (src/release.js), and the commit when it
   * is run from the source, since two runs of one version can differ. */
  ipcMain.handle('launcher:version', () => ({
    label: require('../src/release.js').label(),
    commit: (process.env.MANIFEST_COMMIT || readGitCommit() || '').slice(0, 7)
  }));
  /* The launcher says it on its own page, so Play need not say it again. */
  ipcMain.handle('launcher:gpu', async () => {
    const out = { system: process.platform === 'win32' ? 'Windows' : process.platform === 'linux' ? 'Linux' : 'the computer',
                  program: process.execPath, choice: 'auto', canChoose: false, fixable: false, wrong: false, note: '' };
    let card = gpuCheck.judge(null);
    try { card = await askCard(launcherWin); } catch (e) { /* said as unreadable */ }
    out.line = gpuCheck.line(card); out.wrong = card.wrong;
    if (card.wrong) gpuTold = true;
    if (process.platform === 'linux') {
      out.choice = gpuLinux.choiceOf(prefs.read(ud()).gpu);
      const has = await app.getGPUInfo('basic').catch(() => null);
      out.canChoose = !has || gpuCheck.chips(has.gpuDevice) !== 1 || out.choice !== 'auto';
      out.note = out.canChoose ? 'For Intel and AMD cards. Manifest keeps this for itself and changes nothing else on the computer. ' +
                                 'An NVIDIA card is chosen in NVIDIA\'s own settings.'
                               : 'This computer has one graphics chip, so there is nothing to choose.';
      return out;
    }
    if (process.platform !== 'win32') { out.note = 'The card cannot be chosen from here on this computer.'; return out; }
    out.fixable = card.wrong && card.kind === 'integrated';
    try { out.choice = await gpuPref.get(process.execPath); }
    catch (e) { out.note = 'Windows\' own setting could not be read: ' + e.message; return out; }
    const info = await app.getGPUInfo('basic').catch(() => null);
    /* No list is not "one chip": then it is left to the person. A choice
     * already made can always be taken back. */
    out.canChoose = !info || gpuCheck.chips(info.gpuDevice) !== 1 || out.choice !== 'auto';
    out.note = out.canChoose ? 'This sets Windows\' own graphics setting for this program only: ' + process.execPath
                             : 'This computer has one graphics chip, so there is nothing to choose.';
    return out;
  });
  ipcMain.handle('launcher:setGpu', async (e, choice) => {
    if (process.platform === 'linux') {
      if (choice !== 'auto' && gpuLinux.choiceOf(choice) !== choice) return { ok: false, why: 'That is not one of the choices' };
      try { prefs.write(ud(), { gpu: choice }); return { ok: true, restarts: true }; }
      catch (err) { return { ok: false, why: 'That could not be saved: ' + err.message }; }
    }
    if (process.platform !== 'win32') return { ok: false, why: 'The card cannot be chosen from here on this computer' };
    try { await gpuPref.set(process.execPath, choice); return { ok: true, restarts: canRestart() }; }
    catch (err) { return { ok: false, why: 'That could not be set: ' + err.message }; }
  });
  ipcMain.handle('launcher:restart', () => { if (canRestart()) restart(); });
  ipcMain.handle('launcher:gpuSettings', () => openCardSettings());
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
    /* On Windows this goes through a shell, so the group is a plain word or
     * it is refused: anything else could be read as a second command. */
    if (group && !/^[a-z]+$/.test(group)) return { ok: false, why: 'there is no test group called "' + group + '"' };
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

/* ---- THE LAUNCH REPORT (2026-12-21) ------------------------------------
 *
 * Opt-in, and only ever asked for by tools/crawler-play.cjs, which names
 * the file in MANIFEST_REPORT. Astra, 2026-12-21: "I need the electron
 * launcher for the Crawler so that I can test the features without the
 * browser overhead." A test run is only worth something if it says what
 * it ran on, and two things about this machine cannot be seen from the
 * window:
 *
 *   - WHICH GPU. The Crawler has an RX 540 beside the Intel UHD 620, and
 *     the switch above is a request Windows may overrule. CLAUDE.md: a
 *     dual-GPU laptop will happily run Electron on the integrated chip,
 *     and nothing measured is worth trusting until that has been checked.
 *     WEBGL_debug_renderer_info is the page's own answer, which is the one
 *     that matters — it is the adapter the game's context actually got.
 *   - WHETHER THE READER MODEL LOADED (src/embedder.js's window.__reader).
 *     Without it the game quietly reads typed messages with the phrase
 *     matcher, which looks like a working game and is a different one.
 *
 * About twelve seconds after the page loads, so the reader has had time to
 * get somewhere. EVERYTHING HERE IS IN A TRY/CATCH: a report is a nicety,
 * and a nicety that throws in the main process is a game that will not run.
 * MANIFEST_REPORT_DELAY_MS shortens the wait for a headless check. */
function readGitCommit() {
  try {
    const git = path.join(ROOT, '.git');
    const head = fs.readFileSync(path.join(git, 'HEAD'), 'utf8').trim();
    if (!head.startsWith('ref: ')) return head;          // detached: HEAD is the hash
    const ref = head.slice(5);
    const loose = path.join(git, ref);
    if (fs.existsSync(loose)) return fs.readFileSync(loose, 'utf8').trim() + ' (' + ref + ')';
    const packed = fs.readFileSync(path.join(git, 'packed-refs'), 'utf8').split('\n')
      .find(l => l.endsWith(' ' + ref));
    return packed ? packed.split(' ')[0] + ' (' + ref + ')' : null;
  } catch (e) { return null; }                           // a packaged build has no .git
}

function scheduleLaunchReport(win, file) {
  try {
    const delay = Math.max(0, Number(process.env.MANIFEST_REPORT_DELAY_MS) || 12000);
    win.webContents.once('did-finish-load', () => {
      const loadedAt = Date.now();
      setTimeout(async () => {
        const report = { at: new Date().toISOString(), version: app.getVersion(),
                         commit: process.env.MANIFEST_COMMIT || readGitCommit(),
                         userData: app.getPath('userData'), msAfterLoad: 0 };
        try {
          if (win.isDestroyed()) throw new Error('the window closed before the report was taken');
          /* The page half. Its own canvas, not the game's, and the context
           * is thrown away at once, so asking costs the game nothing. */
          report.page = await win.webContents.executeJavaScript(`(function () {
            var out = { gpu: null, reader: null };
            try {
              var c = document.createElement('canvas');
              var want = { powerPreference: 'high-performance' };   // as gl.js asks, or it may be told of another card
              var gl = c.getContext('webgl2', want) || c.getContext('webgl', want);
              if (!gl) out.gpu = { error: 'no WebGL context at all' };
              else {
                var ext = gl.getExtension('WEBGL_debug_renderer_info');
                out.gpu = {
                  vendor: String(ext ? gl.getParameter(ext.UNMASKED_VENDOR_WEBGL) : gl.getParameter(gl.VENDOR)),
                  renderer: String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)),
                  unmasked: !!ext
                };
                var lose = gl.getExtension('WEBGL_lose_context'); if (lose) lose.loseContext();
              }
            } catch (e) { out.gpu = { error: String(e && e.message || e) }; }
            try { var r = window.__reader; out.reader = r ? { stage: r.stage, ms: r.ms, error: r.error ? String(r.error) : null } : null; }
            catch (e) { out.reader = { error: String(e && e.message || e) }; }
            return out;
          })()`, true);
          /* The main process's view as well: which devices Chromium saw
           * and which it made active. Where the page's answer is the
           * adapter, this is the evidence for why. */
          try { report.gpuInfo = await app.getGPUInfo('basic'); } catch (e) { report.gpuInfo = { error: e.message }; }
          try { report.gpuFeatures = app.getGPUFeatureStatus(); } catch (e) { /* optional */ }
        } catch (e) {
          report.error = String(e && e.message || e);
        }
        try {
          report.msAfterLoad = Date.now() - loadedAt;
          fs.writeFileSync(file, JSON.stringify(report, null, 2));
          console.log('launch report: ' + JSON.stringify({ gpu: report.page && report.page.gpu,
                      reader: report.page && report.page.reader, error: report.error || null }));
        } catch (e) { console.error('could not write the launch report: ' + e.message); }
      }, delay);
    });
  } catch (e) {
    console.error('launch report not scheduled: ' + e.message);
  }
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

/* THE STATION WORKSHOP (2026-12-20). `--workshop` (npm run workshop) opens
 * the port-model editor in a window of its own instead of the game, and a
 * page can ask for it by opening WORKSHOP_URL. Everything about it is in
 * electron/workshop.js, required only here, when it is wanted: the
 * packaged game does not carry the workshop's tools and must not trip
 * over their absence at startup. The workshop is handed the way to open a
 * game window, so there is still one place that builds one. */
const WORKSHOP_URL = 'game://psg/workshop';
function openWorkshop() {
  require('./workshop.js').open({ openGame: (url) => createWindow({ url }) });
}

/* Nothing leaves (offline.js, 2026-12-25). Set before any window opens. The
 * workshop's page is served from this machine, so its flag counts as a
 * developer's run here, as does opening it from the panel. */
function keepOffline() {
  const dev = DEV || process.argv.includes('--workshop');
  const s = session.defaultSession;
  s.webRequest.onBeforeRequest((d, answer) => {
    const ok = offline.mayRequest(d.url, dev);
    if (!ok) console.error('refused a request to ' + d.url + ' - the game only reads its own files');
    answer({ cancel: !ok });
  });
  s.setPermissionRequestHandler((wc, permission, answer) => answer(offline.mayUse(permission, dev)));
  s.setPermissionCheckHandler((wc, permission) => offline.mayUse(permission, dev));
}

app.whenReady().then(() => {
  keepOffline();
  serveGameScheme();
  if (DEV) { plansIpc(); launcherIpc(); }
  if (process.argv.includes('--workshop')) openWorkshop();
  else if (wantLauncher({ dev: DEV, argv: process.argv, env: process.env })) openLauncher();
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
