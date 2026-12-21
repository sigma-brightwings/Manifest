/* radio.test.js — the FTL radio's window: its rules, apart from the screen.
 *
 *     node test/radio.test.js
 *
 * Plan Task 3 of docs/superpowers/plans/2026-12-19-ftl-radio-room-and-window.md,
 * verbatim as the base: the window opens on the inbox, says so when a list
 * is empty, refuses in words, keeps every key while it is up, will not open
 * in slipspace, and lists whatever a source hands it. The letters, the
 * calls and the reader each have a file of their own (radiomail,
 * radiocalls, radioread).
 */
'use strict';
var pass = 0, fail = 0;
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  ok   ' + name); }
  else { fail++; console.log('  FAIL ' + name + (detail !== undefined ? '   ' + detail : '')); }
}

var Radio = require('../src/radio.js');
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

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
