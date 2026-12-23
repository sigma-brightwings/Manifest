/* ruleswork.test.js - the station rules work with one another
 * (2026-12-19).
 *
 *     node test/ruleswork.test.js
 *
 * Astra: "make sure the rules actually work with one another." Pinned:
 *  - every rule the designer shows is read by the generator for the kind
 *    it is shown for, and changes that kind's stations and no other;
 *  - "largest nearest the entry" orders the berths as it says;
 *  - a berth range below the ships that need berths still berths them;
 *  - the rooms other systems depend on - the market desk (trade), the
 *    crew hall (hiring) and the bar (who you talk to) - are not switches
 *    that could break those systems: every station plan must have them,
 *    and the check says why; a shipyard plan also needs its yard counter;
 *  - how often a plan stands in is one setting, the kind's, not two;
 *  - the defaults leave every station as it was.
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
function berths(kind, id) { return Walk.layout(id || 'port7', { seed: 'kawartha', kind: kind }).rooms.filter(function (r) { return r.kind === 'berth'; }); }
function sizes(kind, id) { return berths(kind, id).map(function (r) { return r.size; }).join(''); }

console.log('each kind reads its own rules');
var orbit0 = sizes('orbit'), ground0 = sizes('ground');
global.STATION_PLANS = { plans: [], rules: { ground: { berths: { L: [1, 1], M: [2, 3], S: [7, 7] } } } };
check('ground rules change ground ports', (sizes('ground').match(/S/g) || []).length === 7, sizes('ground'));
check('and leave orbital ports alone', sizes('orbit') === orbit0, sizes('orbit') + ' vs ' + orbit0);
global.STATION_PLANS = { plans: [], rules: { orbit: { berths: { L: [1, 1], M: [2, 3], S: [7, 7] } } } };
check('orbit rules change orbital ports', (sizes('orbit').match(/S/g) || []).length === 7);
check('and leave ground ports alone', sizes('ground') === ground0);
check('a port with no kind is orbital, as before', sizes(undefined) === sizes('orbit'));
delete global.STATION_PLANS;

console.log('largest nearest the entry');
check('by default the berths run L, then M, then S', /^L+M+S+$/.test(orbit0), orbit0);
global.STATION_PLANS = { plans: [], rules: { orbit: { largestNearEntry: false } } };
var rev = sizes('orbit');
check('turned off, they run S, then M, then L from the port', /^S+M+L+$/.test(rev), rev);
check('with the same berths, only reordered', rev.split('').sort().join('') === orbit0.split('').sort().join(''));
delete global.STATION_PLANS;

console.log('ships still get berths');
global.STATION_PLANS = { plans: [], rules: { orbit: { berths: { L: [0, 0], M: [0, 0], S: [0, 0] } } } };
var many = Walk.layout('port7', { seed: 'kawartha', kind: 'orbit', ships: [{ id: 'current', size: 'M', current: true }], others: [{ size: 'L' }, { size: 'S' }] });
var bs = many.rooms.filter(function (r) { return r.kind === 'berth'; }).map(function (r) { return r.size; }).sort().join('');
check('rules of none still berth your ship and the ships moored there', bs === 'LMS', bs);
delete global.STATION_PLANS;

console.log('rooms other systems depend on');
check('the rules have no switch for the market, the crew hall or the bar',
  ['market', 'crewhall', 'bar'].every(function (r) { return !(r in SP.rules('orbit').rooms); }), JSON.stringify(SP.rules('orbit').rooms));
var p = SP.blank('orbit', 'bare');
SP.place(p, 'lport', 0, 0, 'd0', 0);
var c = SP.check(p), why = c.problems.map(function (q) { return q.why; }).join(' | ');
check('a station plan with no market desk, crew hall or bar is a problem, and says why',
  /market desk/i.test(why) && /crew hall/i.test(why) && /bar/i.test(why) && /trade|hir/i.test(why), why);
var ship = SP.blank('ship', 'boat'); SP.place(ship, 'airlock', 0, 0, 'd0', 0);
check('a ship plan needs none of them', !SP.check(ship).problems.some(function (q) { return /market desk|crew hall/i.test(q.why); }));
var rock = SP.blank('rock', 'pad'); SP.place(rock, 'shafthead', 0, 0, 'd0', 0);
check('nor a rock pad, which has no concourse', !SP.check(rock).problems.some(function (q) { return /market desk/i.test(q.why); }));
check('a shipyard plan still needs its yard counter', /yard counter/.test(SP.suits({ kind: 'orbit', pieces: [], suits: { roles: ['shipyard'], sizes: ['M'] } }, { kind: 'orbit', role: 'shipyard', size: 'M' }).why));

console.log('one share');
check('a new plan carries no share of its own', !('share' in SP.blank('orbit', 'x')));
check('the share is the kind\'s rule', SP.rules('orbit').share === 0.25);
global.STATION_PLANS = { plans: [], rules: { orbit: { share: 0.6 } } };
check('and changing it changes it', SP.rules('orbit').share === 0.6);
delete global.STATION_PLANS;

console.log('the designer shows only what is read');
check('berth rules exist for orbit and ground', SP.RULES_READ.orbit.indexOf('berths') >= 0 && SP.RULES_READ.ground.indexOf('berths') >= 0);
check('not for sea, cloud or rock, whose berths come from their pads', ['sea', 'cloud', 'rock'].every(function (k) { return SP.RULES_READ[k].indexOf('berths') < 0; }));

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
