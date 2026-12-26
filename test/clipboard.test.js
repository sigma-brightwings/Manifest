/* clipboard.test.js - the game's own copy and paste (2026-12-25).
 *
 *     node test/clipboard.test.js
 *
 * Astra's design: a clipboard inside the game, so copy and paste work while
 * the lock on outside access stays shut. Pinned:
 *
 *  - what it holds, what it cleans, and that copying nothing loses nothing;
 *  - a one-line field: the whole line copied, cut, replaced; a paste through
 *    the same gate and cap as typing, and told what did not fit;
 *  - and in the whole game, with a computer's clipboard in place that
 *    records every touch and answers as the desktop lock does: the F5 notes
 *    by key, by drag, by Shift+click and by button, one step of undo, a
 *    note's text into a ship's name, a save's name, a new career's seed, a
 *    registration and a radio line, a letter copied, and the computer's
 *    clipboard never asked for anything.
 */
'use strict';
var H = require('./headless-boot.js');
var Lock = require('../electron/offline.js');
var G = H.G, Sc = global.Screens, C = global.GameClip, J = global.Journal, R = require('../src/radio.js');
var pass = 0, fail = 0;
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  ok   ' + name); }
  else { fail++; console.log('  FAIL ' + name + (detail !== undefined ? '   ' + detail : '')); }
}
function section(n) { console.log('\n' + n); }

/* The computer's clipboard, behind the lock. */
var touched = [];
var theirs = {};
['readText', 'read', 'writeText', 'write'].forEach(function (f) {
  theirs[f] = function () {
    touched.push(f);
    var may = Lock.mayUse(/^read/.test(f) ? 'clipboard-read' : 'clipboard-sanitized-write', false);
    return may ? Promise.resolve('FROM OUTSIDE') : Promise.reject(new Error('refused'));
  };
});
var nav = Object.create(global.navigator || {});
Object.defineProperty(nav, 'clipboard', { get: function () { touched.push('clipboard'); return theirs; } });
Object.defineProperty(global, 'navigator', { value: nav, configurable: true, writable: true });

section('--- what it holds ---');
check('nothing to begin with', !C.has() && C.get() === '');
check('what is put on it', C.put('Kesh, dock 7') && C.get() === 'Kesh, dock 7');
check('copying nothing keeps what was there', !C.put('') && !C.put(null) && C.get() === 'Kesh, dock 7');
C.put('a\r\nb\tc\u0000\u001b[1m\u007f');
check('line ends and tabs as the notes keep them, no control characters', C.get() === 'a\nb  c[1m', JSON.stringify(C.get()));
C.put(new Array(30000).join('x'));
check('no longer than the notepad', C.get().length === C.MAX && C.MAX === J.NOTES_MAX);

section('--- a one-line field ---');
(function () {
  function k(o, key, mods, opts) { var e = { key: key }; for (var m in (mods || {})) e[m] = mods[m]; return C.fieldKey(o, 'value', e, opts || { max: 10 }); }
  var ctrl = { ctrlKey: true }, f = { value: '' };
  'Gannet'.split('').forEach(function (c) { k(f, c); });
  check('letters type and Backspace takes one', f.value === 'Gannet' && k(f, 'Backspace') && f.value === 'Ganne');
  k(f, 'c', ctrl);
  check('Ctrl+C copies the line and leaves it', C.get() === 'Ganne' && f.value === 'Ganne' && f.clipSay === 'Copied');
  k(f, '!');
  check('the word about it goes with the next key', f.clipSay === null && f.value === 'Ganne!');
  k(f, 'x', ctrl);
  check('Ctrl+X takes it away', f.value === '' && C.get() === 'Ganne!');
  k(f, 'c', ctrl);
  check('an empty line copies nothing, and says so', C.get() === 'Ganne!' && f.clipSay === 'Nothing to copy');
  k(f, 'v', { metaKey: true });
  check('Cmd+V pastes', f.value === 'Ganne!');
  k(f, 'v', ctrl);
  check('a paste stops at the cap and says how much was left', f.value === 'Ganne!Gann' && f.clipSay === 'Pasted, less 2 characters', f.clipSay);
  k(f, 'v', ctrl);
  check('a full box says none of it fits', f.value === 'Ganne!Gann' && f.clipSay === 'None of that fits here');
  k(f, 'a', ctrl);
  check('Ctrl+A takes the whole line', C.picked(f, 'value'));
  k(f, 'Shift'); k(f, 'Control');
  check('a modifier on its own does not let go', C.picked(f, 'value'));
  k(f, 'v', ctrl);
  check('and a paste takes its place', f.value === 'Ganne!' && !C.picked(f, 'value'));
  k(f, 'a', ctrl); k(f, 'ArrowLeft'); k(f, 'z');
  check('an arrow lets go', f.value === 'Ganne!z');
  k(f, 'a', ctrl); k(f, 'Q');
  check('a letter takes its place', f.value === 'Q');
  k(f, 'a', ctrl); k(f, 'Backspace');
  check('Backspace clears it', f.value === '');
  k(f, 's', ctrl);
  check('Ctrl with any other letter types nothing', f.value === '');
  k(f, '@', { ctrlKey: true, altKey: true });
  check('AltGr types', f.value === '@');
  C.put('\none\n  two\n'); f.value = '';
  k(f, 'v', ctrl);
  check('lines go into one line as words', f.value === 'one two', JSON.stringify(f.value));
  var digits = { max: 10, allow: function (c) { return /[0-9]/.test(c) ? c : ''; } };
  C.put('abc'); f.value = '12'; k(f, 'a', ctrl); k(f, 'v', ctrl, digits);
  check('a paste the box refuses leaves the line that was there', f.value === '12' && f.clipSay === 'None of that fits here');
  C.clear(); k(f, 'v', ctrl);
  check('with nothing copied it says so', f.clipSay === 'Nothing copied in the game yet' && f.value === '12');
})();

section('--- the F5 notes, in the game ---');
H.start(); G.tutorial = null;
for (var i = 0; i < 6; i++) H.frame(100);
function press(k, mods) {
  var e = { key: k, shiftKey: false, ctrlKey: false, metaKey: false, altKey: false, preventDefault: function () {}, stopPropagation: function () {} };
  for (var m in (mods || {})) e[m] = mods[m];
  H.listeners.keydown.forEach(function (f) { f(e); });
}
function mouse(kind, x, y, mods) {
  var e = { clientX: x, clientY: y, button: 0, buttons: kind === 'mouseup' ? 0 : 1, movementX: 0, movementY: 0, shiftKey: false,
            preventDefault: function () {}, stopPropagation: function () {} };
  for (var m in (mods || {})) e[m] = mods[m];
  (H.listeners[kind] || []).forEach(function (f) { f(e); });
}
function spot(hint) { var s = G.hotspots.filter(function (h) { return h.hint === hint; }); return s[s.length - 1]; }
function click(hint) { H.frame(16); var s = spot(hint); if (!s) return false; mouse('mousemove', s.x + 3, s.y + 3, { buttons: 0 }); mouse('mousedown', s.x + 3, s.y + 3); mouse('mouseup', s.x + 3, s.y + 3); H.frame(16); return true; }
var ctrl = { ctrlKey: true }, shift = { shiftKey: true };
C.clear();
press('F5'); G.shipTab = 'notes'; G.notes = ''; H.frame(16);
press('Enter');
check('writing', Sc.writingNotes());
press('v', ctrl);
check('Ctrl+V with nothing copied changes nothing, and stays writing', G.notes === '' && Sc.writingNotes());
'buy ore at Kesh'.split('').forEach(function (c) { press(c); });
press('c', ctrl);
check('Ctrl+C with nothing selected copies nothing', !C.has());
press('ArrowLeft', { shiftKey: true, ctrlKey: true });
press('c', ctrl);
check('a word selected and copied', C.get() === 'Kesh' && G.notes === 'buy ore at Kesh', JSON.stringify(C.get()));
press('End'); press(' '); press('v', ctrl);
check('and pasted at the caret', G.notes === 'buy ore at Kesh Kesh', JSON.stringify(G.notes));
press('a', ctrl); press('x', ctrl);
check('all of it cut', G.notes === '' && C.get() === 'buy ore at Kesh Kesh');
press('z', ctrl);
check('Ctrl+Z puts it back', G.notes === 'buy ore at Kesh Kesh');
press('z', ctrl);
check('and again takes it back out', G.notes === '');
press('z', ctrl); press('a', ctrl); press('q');
check('a stray letter over everything', G.notes === 'q');
press('z', ctrl);
check('is one Ctrl+Z from being mended', G.notes === 'buy ore at Kesh Kesh');
G.notes = 'another career\'s page';
press('z', ctrl);
check('but it never lands in a page it did not come from', G.notes === 'another career\'s page');

G.notes = 'first line\n\nthird line'; H.frame(16);
var area = spot('write here');
check('the page is there to click', !!area);
/* Column zero of the first line is 4 px into the hotspot. The stub's
 * letters are 6.2 px wide and a line is 17. */
function X(col) { return area.x + 4 + col * 6.2; }
function Y(row) { return area.y + 8 + row * 17; }
mouse('mousemove', X(6), Y(0), { buttons: 0 });
mouse('mousedown', X(6), Y(0)); mouse('mousemove', X(3), Y(2)); mouse('mousemove', X(5), Y(2)); H.frame(16);
mouse('mouseup', X(5), Y(2));
press('c', ctrl);
check('a drag selects, across an empty line', C.get() === 'line\n\nthird', JSON.stringify(C.get()));
mouse('mousemove', X(0), Y(0));
press('c', ctrl);
check('and stops at the release', C.get() === 'line\n\nthird');
mouse('mousemove', X(0), Y(0), { buttons: 0 }); mouse('mousedown', X(0), Y(0)); mouse('mouseup', X(0), Y(0));
mouse('mousemove', X(5), Y(0), { buttons: 0 }); mouse('mousedown', X(5), Y(0), shift); mouse('mouseup', X(5), Y(0));
press('c', ctrl);
check('a click, then a Shift+click, selects between them', C.get() === 'first', JSON.stringify(C.get()));
mouse('mousemove', X(2), Y(2), { buttons: 0 }); mouse('mousedown', X(2), Y(2)); mouse('mouseup', X(2), Y(2)); H.frame(16);
check('a plain click lets go, and greys CUT and COPY', !spot('CUT') && !spot('COPY') && !!spot('PASTE'));
press('a', ctrl);
check('the CUT button', click('CUT') && G.notes === '' && C.get() === 'first line\n\nthird line' && Sc.writingNotes(), JSON.stringify(G.notes));
check('the PASTE button', click('PASTE') && G.notes === 'first line\n\nthird line' && Sc.writingNotes());
press('Home', shift);
check('the COPY button', click('COPY') && C.get() === 'third line' && G.notes === 'first line\n\nthird line', JSON.stringify(C.get()));
G.notes = new Array(J.NOTES_MAX - 3).join('x'); press('End', ctrl); press('v', ctrl);
check('a full page takes what fits', G.notes.length === J.NOTES_MAX && /thir$/.test(G.notes), G.notes.slice(-8));
press('Escape'); H.frame(16);
check('the three buttons go with the caret', !Sc.writingNotes() && !spot('CUT') && !spot('COPY') && !spot('PASTE'));
G.notes = '';

section('--- out of the notes, into everything else ---');
C.put('Gannet\'s Rest');
var named = null;
Sc.beginEdit({ label: 'SHIP NAME', value: 'Old Name', max: 24, allow: function (c) { return /[A-Za-z0-9 .'\-]/.test(c) ? c : ''; }, commit: function (v) { named = v; } });
press('a', ctrl); H.frame(16); press('v', ctrl); press('Enter');
check('a ship\'s name', named === 'Gannet\'s Rest', named);
(function () {
  /* The registration's gate reads the box as it fills. */
  var got = null;
  Sc.beginEdit({ label: 'REGISTRATION', value: '', max: 7, commit: function (v) { got = v; }, allow: function (c) {
    var u = c.toUpperCase(), n = Sc.editState().value.length;
    return n < 2 ? (/[A-HJ-NPR-Z]/.test(u) ? u : '') : n === 2 ? (u === '-' ? '-' : '') : (/[0-9]/.test(u) ? u : '');
  } });
  C.put('ab-1234'); press('v', ctrl); press('Enter');
  check('a registration, through its own gate', got === 'AB-1234', got);
})();
(function () {
  var got = null;
  G.menu = { page: 'save', sel: 0, edit: { title: 'Name save 1', value: 'Kesh', max: 40, commit: function (v) { got = v; } } };
  C.put('before the war'); H.frame(16);
  press('a', ctrl); H.frame(16); press('v', ctrl); H.frame(16); press('Enter');
  check('a save\'s name', got === 'before the war', got);
  G.menu = null;
  G.title = { sel: 0, edit: { title: 'Seed', value: 'kawartha', max: 32, commit: function (v) { got = v; } } };
  C.put('driftwood'); press('a', ctrl); press('v', ctrl); press('Enter');
  check('a new career\'s seed', got === 'driftwood', got);
  G.title = null;
})();
(function () {
  G.radio = { tab: 'calls', sel: 0, note: null, mode: 'call', call: { name: 'x', input: '', lines: [], draft: null } };
  C.put('come to me');
  function rk(k, mods) { var e = { key: k }; for (var m in (mods || {})) e[m] = mods[m]; R.key(G, k, e); }
  rk('v', ctrl);
  check('a line on the radio', G.radio.call.input === 'come to me' && G.radio.note === 'Pasted', G.radio.note);
  G.radio.call.draft = { text: 'come to me' }; rk('c', ctrl);
  check('copying it keeps the draft read from it', !!G.radio.call.draft && G.radio.note === 'Copied');
  rk('!');
  check('typing drops it, as before', !G.radio.call.draft && G.radio.call.input === 'come to me!');
  G.mail = [{ id: 'm1', from: 'Orla Vance', place: 'Kesh', subject: 'The ore', body: ['Bring it Tuesday.', 'Dock 7.'], choices: [], t: G.t, read: true }];
  G.radio = { tab: 'inbox', sel: 0, note: null, mode: 'letter', letter: 'm1', choice: 0 };
  rk('c', ctrl);
  check('Ctrl+C on a letter copies it, and calls nobody', C.get() === 'Orla Vance, Kesh\nThe ore\nBring it Tuesday.\nDock 7.' && G.radio.mode === 'letter', JSON.stringify(C.get()));
  rk('x', ctrl);
  check('and Ctrl+X does not delete it', G.radio.mode === 'letter' && !G.mail[0].deleted && G.mail.length === 1);
  G.radio = null; G.mail = [];
})();
H.start('beaverton');
check('it carries over to another career', /^Orla Vance/.test(C.get()));
check('and is not written into a save', JSON.stringify(global.Save.snapshot(G)).indexOf('Orla Vance') < 0);

section('--- and the lock ---');
check('the desktop still refuses the computer\'s clipboard, both ways', !Lock.mayUse('clipboard-read', false) && !Lock.mayUse('clipboard-sanitized-write', false));
check('and in all of that the game never asked for it', touched.length === 0, touched.join(', '));

console.log('\n' + pass + ' passed, ' + fail + ' failed');
if (fail) process.exit(1);
