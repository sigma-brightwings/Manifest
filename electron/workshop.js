/* workshop.js — the station workshop in a window of the Electron shell
 * (2026-12-20).
 *
 *     electron . --workshop        (npm run workshop)
 *
 * Astra, on trying the workshop: "I'd prefer to merge and try it from
 * master running on an electron launcher." Until then it was a node server
 * and whatever browser was to hand (`npm run workshop:serve` still is).
 * Here the same server starts inside the shell's main process, on a
 * loopback port the system picks, and a window opens on it: one command,
 * no terminal to leave running, no browser to find.
 *
 * Why the page is served over http here and not over the game's `game://`
 * scheme: the workshop's server is more than files. It saves models, runs
 * the converter and runs the game's own code on the result
 * (tools/workshop/serve.js), and the page reaches all of that with fetch.
 * Opening the very origin the browser build uses means there is one
 * workshop, not a second that behaves a little differently in the shell.
 *
 * A DEVELOPMENT CHECKOUT ONLY. The packaged game carries neither tools/
 * nor ref/ports (package.json build.files), so a build started with
 * --workshop says so, and why, instead of opening an empty window.
 *
 * Kept out of main.js so that file stays what its first line says, a
 * window around the game and nothing else. main.js requires this only when
 * the workshop is asked for, and this requires the server only once it
 * knows the server is there.
 */
'use strict';

const { app, BrowserWindow, Menu, dialog, shell } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const SERVER = path.join(ROOT, 'tools', 'workshop', 'serve.js');
const MODELS = path.join(ROOT, 'ref', 'ports');

/* Null when the workshop can run here, else the reason in words. */
function unavailable() {
  if (!fs.existsSync(SERVER)) {
    return 'The station workshop runs from a development checkout of Manifest. ' +
           'This copy has no tools/workshop folder (the packaged game does not carry it).';
  }
  if (!fs.existsSync(MODELS)) {
    return 'The station workshop edits the port models in ref/ports, and this copy has no such folder.';
  }
  return null;
}

let win = null;

/* `openGame(url)` opens a game window on a game:// address; main.js hands
 * it in, so the one place that knows how a game window is built stays the
 * one place. */
function open(opts) {
  if (win && !win.isDestroyed()) { win.focus(); return; }
  const why = unavailable();
  if (why) return refuse(why);
  /* The server is started once for the life of the app and left running:
   * a game window opened from the workshop may outlive the workshop's own. */
  require(SERVER).start(0).then((port) => {
    win = createWindow('http://127.0.0.1:' + port, opts || {});
  }, (e) => refuse('The station workshop could not start its server: ' + e.message));
}

function refuse(why) {
  dialog.showErrorBox('Station workshop', why);
  /* Started for the workshop alone, there is now nothing on screen and
   * nothing that will ever put anything there. */
  if (BrowserWindow.getAllWindows().length === 0) app.quit();
}

function createWindow(origin, opts) {
  const w = new BrowserWindow({
    /* A tool, not a cockpit: an ordinary window with its title bar, so it
     * sits beside an editor or the game. F11 fills the screen. */
    width: 1500,
    height: 950,
    minWidth: 1000,
    minHeight: 640,
    backgroundColor: '#0e1217',          // the page's own background: no white flash
    show: false,
    title: 'Station workshop',
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      spellcheck: false
    }
  });

  /* As for the game: the default menu's accelerators would take Ctrl+Z,
   * Ctrl+S, Ctrl+D and Delete before the page saw them, and those are the
   * workshop's undo, save, duplicate and delete. */
  Menu.setApplicationMenu(null);

  w.once('ready-to-show', () => w.show());

  w.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return;
    if (input.key === 'F11') {
      w.setFullScreen(!w.isFullScreen());
      event.preventDefault();
    } else if (input.key === 'F12') {
      w.webContents.toggleDevTools();
      event.preventDefault();
    } else if (input.key === 'F5') {
      w.webContents.reload();             // goes through the unsaved-changes question below
      event.preventDefault();
    }
  });

  /* The page opens exactly one kind of window: the game, to look at a
   * model it has just put there ("Use in game", then the link under the
   * results). In a browser that is a tab on the workshop's own server. In
   * the shell it has to be a real game window on game://, or the game
   * would run under a second origin and see none of its own saves or the
   * launcher's stored scenarios. Anything else on the web goes to the real
   * browser; nothing else opens at all. */
  w.webContents.setWindowOpenHandler(({ url }) => {
    let u = null;
    try { u = new URL(url); } catch (e) { return { action: 'deny' }; }
    if (u.origin === origin && u.pathname === '/index.html') {
      if (opts.openGame) opts.openGame('game://psg/index.html' + u.search + u.hash);
    } else if (/^https?:$/.test(u.protocol) && u.origin !== origin) {
      shell.openExternal(url);
    }
    return { action: 'deny' };
  });
  w.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith(origin + '/tools/workshop/')) event.preventDefault();
  });

  /* UNSAVED CHANGES. The page asks, through beforeunload, not to be closed
   * with edits unsaved. A browser answers that with its own "leave site?"
   * box. Electron shows nothing: the window simply refuses to close, with
   * no word of why, which reads as a hung app. So the question is put
   * here. (Calling preventDefault on this event is what lets the close go
   * ahead: it prevents the prevention.) */
  w.webContents.on('will-prevent-unload', (event) => {
    const leave = dialog.showMessageBoxSync(w, {
      type: 'question',
      buttons: ['Stay', 'Leave without saving'],
      defaultId: 0,
      cancelId: 0,
      title: 'Station workshop',
      message: 'This model has changes that are not saved.',
      detail: 'Save writes them to ref/ports. Leaving now loses them.'
    }) === 1;
    if (leave) event.preventDefault();
  });

  w.on('closed', () => { if (win === w) win = null; });
  w.loadURL(origin + '/tools/workshop/index.html');
  return w;
}

module.exports = { open, unavailable };
