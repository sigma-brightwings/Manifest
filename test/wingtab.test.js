/* wingtab.test.js - the F5 FLEET tab as a page you act on (2026-12-23).
 *
 * Astra: "The "Fleet" tab on the F5 menu should allow you to send an FTL
 * radio message and have the ship come to you". Until now the tab was
 * read-only, and it had a fault: the keys under it were still the cargo
 * list's, so on a tab that shows no cargo the arrows moved a selection you
 * could not see and Delete threw a tonne of it overboard.
 *
 * Pinned here:
 *   1. the tab's keys are its own: nothing is jettisoned, the hidden cargo
 *      selection does not move, and Up/Down choose a ship of yours.
 *
 *     node test/wingtab.test.js
 */
'use strict';
var T = require('./wing-helpers.js');
var H = T.H, G = T.G, Fleet = global.Fleet;
var pass = 0, fail = 0;
function check(n, c, d) {
  if (c) { pass++; console.log('  ok   ' + n + (d !== undefined ? '   ' + d : '')); }
  else { fail++; console.log('  FAIL  ' + n + (d !== undefined ? '   ' + d : '')); }
}

H.start();
var eco = global.Economy, cid = eco.FUEL_ID === 'hydrogen' ? 'hydrogen' : Object.keys(eco.BY_ID)[0];
G.ship.cargo[cid] = 5;
/* A second line in the hold, so the hidden cargo selection has somewhere to go. */
var cid2 = Object.keys(eco.BY_ID).filter(function (k) { return k !== cid; })[0];
G.ship.cargo[cid2] = 3;
var kes = T.park('talon', 'Kestrel');
var mule = T.park('mule', 'Mule');

console.log('\n1. the tab has its own keys');
T.fleetTab();
G.invSel = 0;
var before = T.totalCargo(G.ship), invBefore = G.invSel;
H.key('Delete'); H.frame(16);
check('Delete on the Fleet tab throws nothing out', T.totalCargo(G.ship) === before, T.totalCargo(G.ship) + ' of ' + before);
H.key('Backspace'); H.frame(16);
check('Backspace on the Fleet tab throws nothing out', T.totalCargo(G.ship) === before);
G.fleetSel = 0;
H.key('ArrowDown'); H.frame(16);
check('Down does not move the hidden cargo selection', G.invSel === invBefore, G.invSel);
check('Down selects the next ship', G.fleetSel === 1, G.fleetSel);
H.key('ArrowDown'); H.frame(16);
check('Down stops at the last ship', G.fleetSel === 1, G.fleetSel);
H.key('ArrowUp'); H.frame(16);
check('Up goes back', G.fleetSel === 0, G.fleetSel);
H.key('ArrowUp'); H.frame(16);
check('Up stops at the first', G.fleetSel === 0, G.fleetSel);
check('the selected ship is marked in the drawn text',
      H.texts.some(function (s) { return s.indexOf('› KESTREL') === 0; }),
      H.texts.filter(function (s) { return /KESTREL/.test(s); })[0]);
check('and only her', H.texts.filter(function (s) { return s.indexOf('› ') === 0; }).length === 1);
G.fleetSel = 9; H.frame(16);
check('a selection past the end is brought back when drawn', G.fleetSel === 1, G.fleetSel);
/* The cargo list's own tab still jettisons: the fix is the Fleet tab's. */
G.shipTab = 'status'; G.invSel = 0; H.frame(16);
H.key('Delete'); H.frame(16);
check('on STATUS, Delete still jettisons one', T.totalCargo(G.ship) === before - 1, T.totalCargo(G.ship));

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
