/* planrules.test.js - the station rules the generator reads (2026-12-19).
 *
 *     node test/planrules.test.js
 *
 * Astra chose the designer "with a bit of rule settings": a few of the
 * generator's numbers, editable in the designer, read for every station
 * that has no hand-made plan. Pinned: with the default rules every deck
 * plan is exactly what it was (same seed, same universe); changed rules
 * change the stations; a plan that lacks a room its role needs is refused
 * for that role, with the reason.
 */
global.window = global.window || global;
var pass = 0, fail = 0;
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  ok   ' + name + (detail !== undefined ? '   ' + detail : '')); }
  else { fail++; console.log('  FAIL ' + name + (detail !== undefined ? '   ' + detail : '')); }
}
['vec3', 'rng', 'kepler', 'economy', 'generate', 'sim'].forEach(function (m) { require('../src/' + m + '.js'); });
require('../src/combat.js');
var Walk = require('../src/walk.js');
var SP = require('../src/stationplans.js');

function decks() {
  var out = [];
  for (var i = 0; i < 40; i++) {
    out.push(JSON.stringify(Walk.layout('port' + i, {
      seed: 'kawartha', yard: i % 3 === 0,
      ships: i % 4 === 0 ? [{ id: 'current', size: 'M', current: true }] : [],
      others: i % 5 === 0 ? [{ size: 'S' }, { size: 'L' }] : []
    })));
  }
  return out;
}
console.log('the defaults change nothing');
delete global.StationPlans;
var before = decks();
global.StationPlans = SP;
var after = decks();
var same = before.every(function (s, i) { return s === after[i]; });
check('40 deck plans are the same with the default rules as with none', same);
/* The same 40 decks from walk.js as it was before there were rules
 * (commit 40fd6bd), hashed then and pinned here. */
/* Less the rooms behind the shops (walk.js backRooms, 2026-12-24), which
 * are added to a deck and must move nothing on it: take them off and the
 * old pin still has to match. */
function publicDeck(x) {
  var p = JSON.parse(x);
  p.rooms = p.rooms.filter(function (r) { return !r.back; });
  p.doors = p.doors.filter(function (d) { return !d.back; });
  p.items = p.items.filter(function (it) { return it.kind !== 'reactorctl' && it.kind !== 'admin'; });
  p.boards = p.boards.filter(function (b) { return b.id !== 'traffic'; });
  return JSON.stringify(p);
}
var h = require('crypto').createHash('sha256'); after.forEach(function (x) { h.update(publicDeck(x)); });
check('and the same as walk.js made them before rules existed', h.digest('hex') === '9b0130d5a1585f48396d13708850bea0dddc2a7e115fae49b6984f4f91d77d1e');
check('the defaults are today\'s numbers', JSON.stringify(SP.RULES_DEFAULT.orbit.berths) === JSON.stringify({ L: [1, 1], M: [2, 3], S: [2, 4] }));

console.log('changed rules change the stations');
global.STATION_PLANS = { plans: [], rules: { orbit: { berths: { L: [1, 1], M: [2, 3], S: [6, 6] } } } };
var six = decks().every(function (s) { return JSON.parse(s).rooms.filter(function (r) { return r.size === 'S'; }).length >= 6; });
check('with S set to 6, every orbital deck has six S berths', six);
check('rules() reads them', SP.rules('orbit').berths.S[0] === 6 && SP.rules('orbit').largestNearEntry === true);
delete global.STATION_PLANS;
check('and without them the defaults are back', SP.rules('orbit').berths.S[1] === 4);

console.log('which stations a plan suits');
var p = SP.blank('orbit', 'yardless');
p.suits.roles = ['shipyard']; p.suits.sizes = ['M'];
var s1 = SP.suits(p, { kind: 'orbit', role: 'shipyard', size: 'M' });
check('a shipyard plan with no yard counter is refused, and says why', !s1.ok && /yard counter/.test(s1.why), s1.why);
SP.place(p, 'yardcounter', 0, 0, 'd0', 0);
check('with one it suits', SP.suits(p, { kind: 'orbit', role: 'shipyard', size: 'M' }).ok);
var s3 = SP.suits(p, { kind: 'ground', role: 'shipyard', size: 'M' });
check('not a ground port', !s3.ok && /orbit/.test(s3.why), s3.why);
var s4 = SP.suits(p, { kind: 'orbit', role: 'mining', size: 'M' });
check('nor a role it was not marked for', !s4.ok && /mining/.test(s4.why), s4.why);

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
