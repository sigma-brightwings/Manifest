/* clipboard.js — the game's own copy and paste (2026-12-25).
 *
 * Astra's design: a clipboard that lives inside the game, so copy and paste
 * work while the lock on outside access stays shut. The notes used to ask
 * the browser for the computer's clipboard, and since the desktop shell
 * refuses every permission but the mouse and full screen
 * (electron/offline.js), that could only ever fail in the installed game.
 *
 * So: ONE STRING, HELD HERE, AND NOWHERE ELSE. Nothing in this file touches
 * navigator.clipboard, and test/offline.test.js checks that no shipped
 * script but the developer's panel does. What you copy in another program
 * is not seen here, and what you copy here is not seen there. It is not
 * saved with a career either: it lasts until the game is closed, and
 * carries over when you load another career, which is a use for it.
 *
 * The other half is the ONE-LINE FIELDS: names, a save's label, a seed, a
 * message, a line on the radio. Four files each had their own copy of
 * "Backspace drops one, a letter adds one", and three of them typed a "v"
 * when you pressed Ctrl+V. fieldKey() is the one copy. A field has no
 * moving caret (it is a callsign box, not a word processor), so its only
 * selection is all or nothing: Ctrl+A takes the line, and whatever comes
 * next replaces it. Without that, pasting a seed over the one already in
 * the box would mean cutting the old one first, which would put the old
 * one on the clipboard in place of the seed.
 *
 * The notepad's selection is journal.js's business; it only keeps its text
 * here. Pure, so it is tested without a screen (test/clipboard.test.js). */
(function (global) {
  'use strict';

  var MAX = 20000;          // the notepad's own cap (journal.js NOTES_MAX)
  var held = '';

  /* Line ends as the notepad keeps them, tabs as it types them, and no
   * other control characters: a note can come out of somebody else's save. */
  function clean(s) {
    return String(s === undefined || s === null ? '' : s).replace(/\r\n?/g, '\n').replace(/\t/g, '  ')
      .replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, '').slice(0, MAX);
  }
  /* Copying nothing keeps what was there: Ctrl+C with nothing selected is a
   * slip, and it must not cost you the thing you were carrying. */
  function put(s) {
    s = clean(s);
    if (!s) return false;
    held = s;
    return true;
  }
  function get() { return held; }
  function has() { return !!held; }
  function clear() { held = ''; }

  /* What a key press asks for: 'copy', 'cut', 'paste', 'all', 'undo', or null.
   * Not with Alt down: on many keyboards AltGr arrives as Ctrl+Alt, and is
   * somebody typing an accented letter. */
  var CHORDS = { c: 'copy', x: 'cut', v: 'paste', a: 'all', z: 'undo' };
  function chorded(e) { return !!(e && (e.ctrlKey || e.metaKey) && !e.altKey); }
  function chord(e) {
    return chorded(e) && typeof e.key === 'string' ? CHORDS[e.key.toLowerCase()] || null : null;
  }
  function modifier(k) { return k === 'Shift' || k === 'Control' || k === 'Alt' || k === 'AltGraph' || k === 'Meta' || k === 'CapsLock'; }

  /* One key into a one-line field: o[prop] is its text. Enter and Escape are
   * the caller's. `opts.max` caps it; `opts.allow(ch)` returns the character
   * to add, or '' to refuse it, and may read the field as it stands (the
   * registration does), so a paste goes in a character at a time, through
   * the same gate as typing.
   *
   * Two marks are left on `o`: `picked`, the prop whose whole line is
   * selected, and `clipSay`, a few words for the caller to show, which the
   * next key takes away. Returns true if the text changed. */
  function fieldKey(o, prop, e, opts) {
    var k = e.key, was = String(o[prop] === undefined || o[prop] === null ? '' : o[prop]);
    var max = (opts && opts.max) || Infinity, allow = opts && opts.allow;
    if (modifier(k)) return false;
    o.clipSay = null;
    var all = o.picked === prop && !!was, what = chord(e);
    function add(s) {
      if (all) o[prop] = '';
      var start = o[prop].length, left = 0;
      for (var i = 0; i < s.length; i++) {
        var ch = o[prop].length < max ? (allow ? allow(s[i]) : s[i]) : '';
        if (ch) o[prop] += ch; else left++;
      }
      /* Nothing got in: the line it was about to replace stays. */
      if (o[prop].length === start) { o[prop] = was; return s.length; }
      o.picked = null;
      return left;
    }

    if (what === 'all') { o.picked = was ? prop : null; return false; }
    if (what === 'copy' || what === 'cut') {
      if (!put(was)) { o.clipSay = 'Nothing to ' + what; return false; }
      o.clipSay = what === 'cut' ? 'Cut' : 'Copied';
      if (what === 'cut') { o[prop] = ''; o.picked = null; }
      return what === 'cut';
    }
    if (what === 'paste') {
      if (!held) { o.clipSay = 'Nothing copied in the game yet'; return false; }
      /* One line: a page of notes goes in as a sentence. */
      var line = held.replace(/^\n+|\n+$/g, '').replace(/\s*\n\s*/g, ' ');
      var lost = add(line);
      o.clipSay = lost >= line.length ? 'None of that fits here'
                : lost ? 'Pasted, less ' + lost + (lost === 1 ? ' character' : ' characters') : 'Pasted';
      return o[prop] !== was;
    }
    if (k === 'Backspace' || (k === 'Delete' && all)) {
      o[prop] = all ? '' : was.slice(0, -1);
      o.picked = null;
      return o[prop] !== was;
    }
    if (typeof k === 'string' && k.length === 1 && !chorded(e)) { add(k); return o[prop] !== was; }
    /* An arrow, Home, End: what lets go of a selection everywhere else. */
    o.picked = null;
    return false;
  }
  function picked(o, prop) { return !!o && o.picked === prop && !!o[prop]; }

  var Clipboard = {
    MAX: MAX, clean: clean, put: put, get: get, has: has, clear: clear,
    chord: chord, chorded: chorded, modifier: modifier, fieldKey: fieldKey, picked: picked
  };

  /* Not `Clipboard`: a browser has one of those already, and it is the
   * computer's. */
  global.GameClip = Clipboard;
  if (typeof module !== 'undefined' && module.exports) module.exports = Clipboard;
})(typeof window !== 'undefined' ? window : this);
