/* universe-pin.test.js - a career must wake up where it went to sleep.
 *
 *     node test/universe-pin.test.js
 *
 * See tools/universe-fingerprint.js for why. In short: a save holds only what
 * the player changed, so a generator change that moves a star, an orbit or a
 * port silently strands every career that stood there. This test compares the
 * universe now against the one pinned at the current save epoch.
 *
 *   - Things ADDED are fine (old careers never knew them) and are listed.
 *   - Things MOVED or REMOVED fail, unless save.js VERSION was bumped.
 *   - A navy yard GROWN to the least size one is built (Astra's decision of
 *     2026-12-25) is listed and passes, if everything else about it is as
 *     pinned: a career docked there is in the same berth of the same station
 *     on the same orbit (navyyard.test.js), so nobody is stranded.
 *   - If VERSION was bumped, this fails once more, asking for a re-pin:
 *         node tools/pin-universe.js
 */
'use strict';
var fs = require('fs'), path = require('path');
var F = require('../tools/universe-fingerprint.js');
var Save = require('../src/save.js');

var pass = 0, fail = 0;
function check(n, c, d) { if (c) pass++; else { fail++; console.log('  FAIL  ' + n + (d ? '   ' + d : '')); } }

console.log('--- the universe a career stands on ---');
var file = path.join(__dirname, 'universe-pin.json');
var pin = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null;
check('a pin exists (node tools/pin-universe.js)', !!pin);
check('save.js exports its epoch', typeof Save.VERSION === 'number', String(Save.VERSION));

if (pin) {
  check('the pin was taken at this save epoch (if not: re-pin, the bump said careers reset)',
        pin.epoch === Save.VERSION, 'pin ' + pin.epoch + ', save.js ' + Save.VERSION);
  if (pin.epoch === Save.VERSION) {
    var res = F.compare(pin.print, F.fingerprint());
    function show(list) { return list.length + (list.length ? ': ' + list.slice(0, 8).join(', ') + (list.length > 8 ? ' ...' : '') : ''); }
    if (res.added.length) console.log('  info  added since the pin (additive, fine): ' + show(res.added));
    if (res.moved.length) {
      var dealt = F.compare(pin.print, F.fingerprint(true)).moved;
      var grown = res.moved.filter(function (k) { return dealt.indexOf(k) < 0; });
      if (grown.length) console.log('  info  grown on purpose where it stands (NAVY_YARD_MIN): ' + show(grown));
      res.moved = dealt;
    }
    check('nothing a career stands on has moved', res.moved.length === 0, show(res.moved));
    check('nothing a career stands on has gone', res.removed.length === 0, show(res.removed));
  }
}

console.log('\n' + pass + ' passed, ' + fail + ' failed');
if (fail) process.exitCode = 1;
