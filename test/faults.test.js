/* faults.test.js — damage that has a place aboard (faults.js, 2026-12-30).
 *
 *     node test/faults.test.js
 *
 * The owner wanted a crossing to carry a standing sense of something to
 * look after: corridors worth walking and checking. systems.js keeps a
 * health per system, which is everywhere at once and so nowhere you can
 * go. A FAULT is that missing health at a spot. The one rule this file
 * holds, after every step of every section:
 *
 *     a system's missing health  ==  the sum of its faults' losses
 *
 * so systems.js stays the figure combat, power and the yard read, and
 * nothing that reads it had to change.
 */
global.window = global;
var path = require('path');
var SRC = path.join(__dirname, '..', 'src');
var SS = require(path.join(SRC, 'systems.js'));
var Faults = require(path.join(SRC, 'faults.js'));

var pass = 0, fail = 0;
function check(n, c, d) { if (c) pass++; else { fail++; console.log('  FAIL  ' + n + (d !== undefined ? '   ' + d : '')); } }
function near(a, b, e) { return Math.abs(a - b) <= (e || 1e-6); }
function ship() { var s = { hullId: 'courier', hullMax: 100, crew: [] }; SS.init(s); return s; }
/* THE RULE, for all five systems. */
function rule(s, where) {
  for (var i = 0; i < SS.SYSTEMS.length; i++) {
    var id = SS.SYSTEMS[i].id, gap = (1 - SS.health(s, id)) - Faults.missing(s, id);
    check('the rule holds for ' + id + ' ' + where, Math.abs(gap) < 1e-6, gap);
  }
}

console.log('--- a fault is where the missing health is ---');
(function () {
  var s = ship();
  var r = Faults.sync(s, null);
  check('a whole ship gains no fault', r.added.length === 0 && r.cleared.length === 0);
  check('and lists none', Faults.list(s).length === 0);
  check('and carries no list it did not need', !s.faults || s.faults.length === 0);
  rule(s, 'whole');

  SS.damage(s, 'reactor', 0.25);
  r = Faults.sync(s, null);
  var f = Faults.list(s, 'reactor');
  check('a loss becomes one fault', r.added.length === 1 && f.length === 1, f.length);
  check('of that system', f[0] && f[0].sys === 'reactor');
  check('carrying the loss', f[0] && near(f[0].loss, 0.25) && near(f[0].loss0, 0.25), f[0] && f[0].loss);
  check('a strike unless told otherwise', f[0] && f[0].kind === 'strike');
  check('and known about', f[0] && f[0].found === true);
  check('no other system has one', Faults.list(s).length === 1);
  rule(s, 'after one loss');
  var firstId = f[0].id;

  SS.damage(s, 'reactor', 0.1);
  r = Faults.sync(s, null, { kind: 'hit' });
  f = Faults.list(s, 'reactor');
  check('a second loss is a second fault', f.length === 2 && r.added.length === 1);
  check('the sum is the missing health', near(Faults.missing(s, 'reactor'), 0.35), Faults.missing(s, 'reactor'));
  check('the new one is a hit', r.added[0] && r.added[0].kind === 'hit');
  check('the first kept its name', f[0].id === firstId && f[1].id !== firstId);
  rule(s, 'after two');
  var secondId = f[1].id;

  check('syncing again changes nothing', Faults.sync(s, null).added.length === 0 && Faults.list(s).length === 2);

  console.log('--- health raised by somebody else ---');
  SS.setHealth(s, 'reactor', 0.9);
  r = Faults.sync(s, null);
  f = Faults.list(s, 'reactor');
  check('the faults shrink to match', near(Faults.missing(s, 'reactor'), 0.1), Faults.missing(s, 'reactor'));
  check('each in proportion', f.length === 2 && near(f[0].loss / f[1].loss, 2.5, 1e-4), f.length === 2 && f[0].loss / f[1].loss);
  check('what they were is remembered', near(f[0].loss0, 0.25) && near(f[1].loss0, 0.1));
  check('none cleared yet', r.cleared.length === 0);
  rule(s, 'after a raise');

  SS.damage(s, 'drive', 0.4);
  Faults.sync(s, null);
  SS.yardRepair(s);
  r = Faults.sync(s, null);
  check('a yard leaves no fault', Faults.list(s).length === 0, Faults.list(s).length);
  check('and says which went', r.cleared.indexOf(firstId) >= 0 && r.cleared.indexOf(secondId) >= 0 && r.cleared.length === 3, r.cleared.join(','));
  rule(s, 'after the yard');

  SS.damage(s, 'reactor', 0.2);
  r = Faults.sync(s, null);
  check('a name is never used twice', r.added[0] && r.added[0].id !== firstId && r.added[0].id !== secondId, r.added[0] && r.added[0].id);
  check('names say whose they are', r.added[0] && r.added[0].id.indexOf('reactor-') === 0);
})();

console.log('--- nothing to sync ---');
(function () {
  check('no ship is no crash', (function () { try { var r = Faults.sync(null, null); return r.added.length === 0; } catch (e) { return false; } })());
  check('a ship systems.js has never seen is whole', (function () { var s = {}; Faults.sync(s, null); return Faults.list(s).length === 0; })());
  check('the remainder is what the field cap leaves', near(Faults.REMAIN, 1 - SS.FIELD_CAP));
})();

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
