/* newcareer.test.js - a new career is new, and a clock put back is not a
 * jammed gun (2026-12-12, the clock hunt).
 *
 *     node test/newcareer.test.js
 *
 * Pinned, in the real main.js booted headless (test/headless-boot.js):
 *  - EVERY field Save.restore assigns on G is back at its empty value after
 *    New career (Save.clear + newGame). The list is read out of save.js's
 *    own source, so a field added to restore and forgotten in Save.blank
 *    fails here by name. Measured before the fix: 47 of 47 survived.
 *  - the guns fire after the clock goes back: fire late in one career, start
 *    another at t = 0, and the trigger still answers. Before, the cooldown
 *    stamped at t = 3600 held them dead for an hour with no message.
 *  - you are not left on foot, paused, or reading the old career's comms.
 */
'use strict';
var fs = require('fs'), path = require('path');
var H = require('./headless-boot.js');
var G = H.G, Save = global.Save;
var pass = 0, fail = 0;
function check(n, c, d) {
  if (c) { pass++; console.log('  ok   ' + n + (d ? '   ' + d : '')); }
  else { fail++; console.log('  FAIL  ' + n + (d ? '   ' + d : '')); }
}

H.start(); G.tutorial = null;
for (var i = 0; i < 5; i++) H.frame(16);

console.log('--- everything a load sets, a new career clears ---');
var src = fs.readFileSync(path.join(__dirname, '..', 'src', 'save.js'), 'utf8');
var body = src.slice(src.indexOf('function restore(G, data, deps)'));
body = body.slice(0, body.indexOf('\n  function ', 10));
var names = {};
body.replace(/^\s{4}G\.([A-Za-z_]\w*) = /mg, function (m, k) { names[k] = 1; return m; });
/* What newGame builds for itself, or restore only moves the clock with. */
['t', 'seed', 'galaxy', 'sys', 'here', 'ship', 'stations'].forEach(function (k) { delete names[k]; });
var keys = Object.keys(names).sort();
check('restore assigns a fair number of fields', keys.length >= 40, keys.length + ' fields');
var survived = [];
keys.forEach(function (k) {
  var mark = { MARK: k };
  G[k] = mark;
  Save.clear('kawartha'); G.newGame('kawartha', null);
  if (G[k] === mark) survived.push(k);
});
check('none of the old career survives New career', survived.length === 0, survived.join(' '));

console.log('--- the clock put back ---');
G.newGame('kawartha', null); G.title = null; G.menu = null; G.tutorial = null;
G.t = 3600;
G.gunCool = { hardpoint0: 3604 }; G.turretCoolUntil = 3700; G.sinkCoolUntil = 3700;
G.walk = { fake: true }; G.paused = true; G.msgLog = [{ text: 'old career' }];
G.cutProgress = { t: 3600, frac: 0.5 }; G.cutting = { id: 'x' };
G.newGame('kawartha', null);
check('no cooldown from the old career\'s future', Object.keys(G.gunCool || {}).length === 0 &&
      !G.turretCoolUntil && !G.sinkCoolUntil);
check('in the seat, not on foot in the old ship', G.walk === null && G.eva == null && G.aboard == null);
check('and the clock is running', G.paused === false);
check('the comms log is this career\'s', (G.msgLog || []).every(function (m) { return m.text !== 'old career'; }));
check('nothing half cut', !G.cutting && !G.cutProgress);

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
