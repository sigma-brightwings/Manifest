/* planfixes.test.js - what the whole-branch review of the designer found
 * (2026-12-19), pinned so it stays fixed.
 *
 *     node test/planfixes.test.js
 *
 *  - a hand-edited plan file can never make the checks throw: unknown or
 *    empty decks, boxes inside out or kilometres wide, duplicate or
 *    missing piece numbers are refused at the door, with the reason;
 *  - a piece number or deck id is never handed out twice;
 *  - the checks are quick enough to run on every click, even with every
 *    berth still unreachable, and still give the narrowest gap;
 *  - crew ways placed before the path broke are named as problems;
 *  - rule values that are not sensible fall back to the defaults.
 */
global.window = global.window || global;
var pass = 0, fail = 0;
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  ok   ' + name + (detail !== undefined ? '   ' + detail : '')); }
  else { fail++; console.log('  FAIL ' + name + (detail !== undefined ? '   ' + detail : '')); }
}
['vec3', 'rng', 'kepler', 'economy', 'generate', 'sim'].forEach(function (m) { require('../src/' + m + '.js'); });
require('../src/combat.js');
var SP = require('../src/stationplans.js');

function base() {
  var p = SP.blank('orbit', 'x');
  SP.place(p, 'lport', 0, 0, 'd0', 0);
  SP.place(p, 'berthS', 0, 40, 'd0', 0);
  return JSON.parse(SP.stringify(p));
}
console.log('broken files are refused, never thrown');
var cases = {
  'a piece on a deck that is not there': function (o) { o.pieces[0].decks = ['d01']; },
  'a piece on no deck': function (o) { o.pieces[0].decks = []; },
  'a deck with no id': function (o) { o.decks = [{ y: 0 }]; },
  'two decks with one id': function (o) { o.decks = [{ id: 'd0', y: 0 }, { id: 'd0', y: -10 }]; },
  'a box inside out': function (o) { o.pieces[0].x1 = o.pieces[0].x0 - 5; },
  'a box a thousand kilometres wide': function (o) { o.pieces[0].x1 = 1e6; },
  'two pieces with one number': function (o) { o.pieces[1].uid = o.pieces[0].uid; },
  'a piece with no number': function (o) { delete o.pieces[0].uid; }
};
Object.keys(cases).forEach(function (k) {
  var o = base(); cases[k](o);
  var r, threw = null;
  try { r = SP.parse(JSON.stringify(o)); } catch (e) { threw = e.message; }
  check(k + ': refused with a reason', !threw && r && !r.ok && r.why, threw || (r && r.why));
});
var thrown = 0;
for (var i = 0; i < 200; i++) {
  var o = base();
  var keys = Object.keys(cases); cases[keys[i % keys.length]](o);
  if (i % 3 === 0) o.pieces[1].x0 = -i;
  try { var r = SP.parse(JSON.stringify(o)); if (r.ok) { SP.check(r.plan); SP.finished(r.plan); SP.power(r.plan); } } catch (e) { thrown++; }
}
check('200 mangled plans: nothing throws', thrown === 0, thrown + ' threw');

console.log('numbers are never handed out twice');
var o2 = base(); o2.pieces[0].uid = 'p1'; o2.pieces[1].uid = 'p3'; delete o2.seq;
var r2 = SP.parse(JSON.stringify(o2));
var np = SP.place(r2.plan, 'bar', 200, 200, 'd0', 0);
check('the next piece after p1 and p3 is not p3', np.ok && np.piece.uid !== 'p3' && np.piece.uid !== 'p1', np.piece && np.piece.uid);
var o3 = base(); o3.decks = [{ id: 'd0', y: 0 }, { id: 'd2', y: -20 }];
var r3 = SP.parse(JSON.stringify(o3));
check('a new deck after d0 and d2 gets an id of its own', SP.newDeckId(r3.plan) !== 'd0' && SP.newDeckId(r3.plan) !== 'd2', SP.newDeckId(r3.plan));

console.log('quick enough for every click');
/* A big orbit plan mid-layout: six L berths and an XL hull berth, none
 * joined to the bay yet - the case that took seconds before. */
var big = SP.blank('orbit', 'big');
SP.place(big, 'lport', 0, 0, 'd0', 0, { w: 60, d: 40 });
SP.place(big, 'approach', 0, 40, 'd0', 0, { w: 400, d: 100 });
for (var b = 0; b < 6; b++) SP.place(big, 'berthL', b * 60, 200, 'd0', 0);
SP.place(big, 'hull:carrier', 0, 300, 'd0', 0);
var t0 = Date.now(), cb = SP.check(big), t1 = Date.now() - t0;
check('a check of seven unreachable berths takes under 400 ms', t1 < 400, t1 + ' ms');
check('and each is still named, with a gap', cb.problems.filter(function (q) { return /narrowest gap \d+ m/.test(q.why); }).length === 7,
  cb.problems.map(function (q) { return q.why; }).join(' | '));
var t2 = Date.now(); SP.finished(big); SP.crewUnlocked(big);
check('finishing and unlocking it too', Date.now() - t2 < 800, (Date.now() - t2) + ' ms');

console.log('crew ways named when their path breaks');
var c = SP.blank('orbit', 'c');
var port = SP.place(c, 'lport', 0, 0, 'd0', 0).piece;
var bay = SP.place(c, 'approach', 0, 40, 'd0', 0).piece;
var be = SP.place(c, 'berthS', 0, 100, 'd0', 0).piece;
var sp = SP.place(c, 'spine', -4, 0, 'd0', 0, { w: 4, d: 129 }).piece;
SP.addDoor(c, port.uid, sp.uid); SP.addDoor(c, sp.uid, be.uid);
var cat = SP.place(c, 'catwalk', -5.5, 10, 'd0', 0);
SP.addDoor(c, cat.piece.uid, sp.uid);
SP.remove(c, bay.uid);
var cc = SP.check(c);
check('the catwalk is a problem, and says why', cc.problems.some(function (q) { return q.uid === cat.piece.uid && /crew ways/i.test(q.why); }),
  cc.problems.map(function (q) { return q.why; }).join(' | '));

console.log('rules that are not sensible fall back');
[['2', '3'], [3, 1], '23', [1.5, 2], [-1, 2], [0, 99]].forEach(function (bad) {
  global.STATION_PLANS = { plans: [], rules: { orbit: { berths: { M: bad } } } };
  var m = SP.rules('orbit').berths.M;
  check('M = ' + JSON.stringify(bad) + ' falls back to 2 to 3', m[0] === 2 && m[1] === 3, JSON.stringify(m));
});
global.STATION_PLANS = { plans: [], rules: { orbit: null } };
var threw2 = null; try { SP.rules('orbit'); } catch (e) { threw2 = e.message; }
check('a null kind does not throw', !threw2, threw2);
delete global.STATION_PLANS;

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
