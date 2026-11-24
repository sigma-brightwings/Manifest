/* pin-universe.js - record what the universe looks like at this save epoch.
 *
 *     node tools/pin-universe.js
 *
 * Run it only when test/universe-pin.test.js says the epoch was bumped, or
 * when you have looked at what it says moved and decided careers may break
 * (and bumped save.js VERSION to say so). Never run it just to make the test
 * pass: that is the one thing the pin exists to stop. */
'use strict';
var fs = require('fs'), path = require('path');
var F = require('./universe-fingerprint.js');
var Save = require('../src/save.js');
var pin = { epoch: Save.VERSION, pinnedAt: new Date().toISOString().slice(0, 10), print: F.fingerprint() };
var file = path.join(__dirname, '..', 'test', 'universe-pin.json');
fs.writeFileSync(file, JSON.stringify(pin) + '\n', 'utf8');
var n = 0;
Object.keys(pin.print).forEach(function (s) {
  n += Object.keys(pin.print[s].stars).length;
  Object.keys(pin.print[s].systems).forEach(function (k) { n += Object.keys(pin.print[s].systems[k]).length; });
});
console.log('pinned epoch ' + pin.epoch + ': ' + n + ' things across ' + F.SEEDS.join(', ') + ' -> test/universe-pin.json');
