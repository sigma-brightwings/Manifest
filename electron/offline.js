/* offline.js - what the desktop shell lets a page reach (2026-12-25).
 *
 * The game makes no request to anything but its own files. That was true
 * because nothing in src/ asks for anything else, which is a habit and not
 * a guarantee. These two rules make it one: the shell refuses the request
 * whatever asked for it. The page has the same rule in its own words (the
 * Content-Security-Policy at the top of index.html), which is what guards
 * the browser build.
 *
 * Pure, so it is tested without Electron (test/offline.test.js).
 */
'use strict';

/* The game's own files, and data already inside the page. */
const OWN = ['game:', 'file:', 'data:', 'blob:', 'devtools:'];

/* `dev` is a developer's run (main.js DEV) or the station workshop, whose
 * page comes from a server on this machine and nowhere else. */
function mayRequest(url, dev) {
  let u;
  try { u = new URL(url); } catch (e) { return false; }
  if (OWN.indexOf(u.protocol) >= 0) return true;
  return !!dev && (u.protocol === 'http:' || u.protocol === 'ws:') && u.hostname === '127.0.0.1';
}

/* The one permission the game asks for: the mouse, to look around with.
 * A developer's panel also copies a link. Camera, microphone, location,
 * notifications and the rest are refused without a prompt. */
function mayUse(permission, dev) {
  return permission === 'pointerLock' || permission === 'fullscreen' ||
    (!!dev && permission === 'clipboard-sanitized-write');
}

module.exports = { mayRequest, mayUse };
