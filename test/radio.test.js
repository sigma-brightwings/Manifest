/* radio.test.js — the FTL radio's window: its rules, apart from the screen
 * (radio.js, 2026-12-19).
 *
 *     node test/radio.test.js
 *
 * Plan Task 3 of docs/superpowers/plans/2026-12-19-ftl-radio-room-and-window.md,
 * verbatim as the base. Pinned:
 *   - it opens on the inbox; an empty inbox and an empty call list each
 *     say so in words;
 *   - Enter on nothing refuses in words, and the window shows the refusal;
 *   - Tab swaps inbox and call list; the arrows stop at a list's ends;
 *   - every key is the console's while it is up (so no F-key and no walk
 *     key gets past it); Esc and E leave;
 *   - in slipspace it will not open, and says why;
 *   - the seam the later slices fill: a source's rows are listed, a ready
 *     row opens, a row that is not ready says why in its own words.
 * The letters, the calls and the reader each have a file of their own
 * (radiomail, radiocalls, radioread). Both radio branches wrote this file
 * from the same plan; they were one file again on 2026-12-21.
 */
'use strict';
var pass = 0, fail = 0;
function check(n, c, d) {
  if (c) { pass++; console.log('  ok   ' + n + (d ? '   ' + d : '')); }
  else { fail++; console.log('  FAIL  ' + n + (d !== undefined ? '   ' + d : '')); }
}

var Radio = require('../src/radio.js');

console.log('--- the radio\'s window ---');
var G = { t: 0, hyper: null };
check('it opens on the inbox', Radio.open(G).ok === true && G.radio.tab === 'inbox' && G.radio.sel === 0);
var v = Radio.view(G);
check('titled, and an empty inbox says so', v.title === 'FTL RADIO' && v.inbox.rows.length === 0 && v.inbox.empty === 'No mail');
check('an empty call list says so', v.calls.rows.length === 0 && v.calls.empty === 'No call signs on file');
check('Enter on nothing refuses in words, and the window shows it',
      Radio.act(G).why === 'Nothing to open' && Radio.view(G).note === 'Nothing to open');
Radio.key(G, 'Tab');   check('Tab goes to the call list', G.radio.tab === 'calls');
Radio.key(G, 'Tab');   check('and back', G.radio.tab === 'inbox');
check('every key is the console\'s while it is up', Radio.key(G, 'F4') === true && Radio.key(G, 'w') === true && G.radio.tab === 'inbox');
Radio.key(G, 'Escape'); check('Esc leaves', G.radio === null);
Radio.open(G); Radio.key(G, 'e'); check('so does E', G.radio === null);
G.hyper = {}; var r = Radio.open(G);
check('in slipspace it will not open, and says why', r.ok === false && r.why === 'No carrier in slipspace' && !G.radio);
G.hyper = null;
/* The seam the later slices fill. */
var opened = 0;
Radio.addSource('calls', function () { return [
  { name: 'Relay, Rhoolm', where: 'Rhoolm', ready: true, open: function () { opened++; } },
  { name: 'Capt. Tariq Dusk', where: 'Karanis', ready: false, why: 'you lied to him at Karanis' }]; });
Radio.open(G); Radio.key(G, 'Tab');
check('a source\'s rows are listed', Radio.view(G).calls.rows.length === 2);
Radio.key(G, 'ArrowUp'); check('the list stops at its top', G.radio.sel === 0);
Radio.key(G, 'Enter');  check('a ready line opens', opened === 1);
Radio.key(G, 'ArrowDown'); Radio.key(G, 'ArrowDown'); check('and stops at its bottom', G.radio.sel === 1);
Radio.key(G, 'Enter');
check('a line that is not ready says why, in its own words', opened === 1 && Radio.view(G).note === 'you lied to him at Karanis');
Radio._reset(); check('sources can be forgotten', Radio.view(G).calls.rows.length === 0);

/* ---- beyond the plan: the shape a dumb drawer paints ------------------------ */
v = Radio.view(G);
check('the view is plain data with one mode at a time',
      v.mode === 'list' && v.letter === null && v.call === null && v.compose === null && typeof v.keys === 'string');
check('a view with the window shut is still a view', Radio.view({ t: 0 }).title === 'FTL RADIO');
check('nothing is waiting on a ship nobody has written to',
      Radio.waiting(G).mail === 0 && Radio.waiting(G).calls === 0 && Radio.waiting(G).line === null);
Radio.close(G);
check('a key with the window shut is taken and does nothing', Radio.key(G, 'Enter') === true && !G.radio);

/* The seam's own promises (master's radio.js, slice 1): addSource says
 * whether it took the source, and a source that throws does not take the
 * window down - its rows are simply not listed that frame. */
check('addSource says yes to a list it knows, no to one it does not',
      Radio.addSource('calls', function () { return []; }) === true && Radio.addSource('nonsense', function () { return []; }) === false &&
      Radio.addSource('inbox', 'not a function') === false);
Radio.addSource('inbox', function () { throw new Error('a broken source'); });
Radio.addSource('inbox', function () { return [null, { from: 'A friend', subject: 'Still here', when: 'now', unread: true }]; });
Radio.open(G);
var vb = null; try { vb = Radio.view(G); } catch (e) { vb = null; }
check('a source that throws is passed over, and a null row is not listed',
      !!vb && vb.inbox.rows.length === 1 && vb.inbox.rows[0].from === 'A friend');
Radio._reset(); Radio.close(G);

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
