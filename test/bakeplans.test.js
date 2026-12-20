/* bakeplans.test.js - finished plans baked into the game (2026-12-19).
 *
 *     node test/bakeplans.test.js
 *
 * The browser build and the web demo have no file system, so
 * tools/bake-plans.js writes the finished plans and the rules into
 * src/station-plans.js. Pinned: a draft is left out; the output is the
 * same on a second run; the rules come through.
 */
global.window = global.window || global;
var fs = require('fs'), path = require('path'), os = require('os');
var pass = 0, fail = 0;
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  ok   ' + name + (detail !== undefined ? '   ' + detail : '')); }
  else { fail++; console.log('  FAIL ' + name + (detail !== undefined ? '   ' + detail : '')); }
}
var Bake = require('../tools/bake-plans.js');
var SP = global.StationPlans;
var root = fs.mkdtempSync(path.join(os.tmpdir(), 'bake-'));
var dir = path.join(root, 'data', 'stations', 'orbit');
fs.mkdirSync(dir, { recursive: true });

/* A finished plan: the L port, a bay, one S berth off it, walked to. */
var p = SP.blank('orbit', 'Small Ring');
var port = SP.place(p, 'lport', 0, 0, 'd0', 0).piece;
var bay = SP.place(p, 'approach', 0, 40, 'd0', 0).piece;
var berth = SP.place(p, 'berthS', 0, 100, 'd0', 0).piece;
var sp = SP.place(p, 'spine', -4, 0, 'd0', 0, { w: 4, d: 129 }).piece;
SP.addDoor(p, port.uid, sp.uid); SP.addDoor(p, sp.uid, berth.uid);
/* The rooms a station needs (REQUIRED_ROOMS), off the spine's west side. */
['market', 'crewhall', 'bar'].forEach(function (id, i) {
  var r = SP.place(p, id, -4 - SP.PIECES[id].w, 20 + i * 16, 'd0', 0).piece; SP.addDoor(p, sp.uid, r.uid);
});
check('the test plan is finished', SP.finished(p).ok, SP.finished(p).why);
fs.writeFileSync(path.join(dir, 'Small Ring.json'), SP.stringify(p));
var draft = SP.blank('orbit', 'Draft'); SP.place(draft, 'berthS', 0, 0, 'd0', 0);
fs.writeFileSync(path.join(dir, 'Draft.json'), SP.stringify(draft));
fs.writeFileSync(path.join(dir, 'Broken.json'), '{');
fs.writeFileSync(path.join(root, 'data', 'stations', 'rules.json'), JSON.stringify({ orbit: { berths: { S: [3, 5] } } }));

var out1 = Bake.bake(root), out2 = Bake.bake(root);
check('the same output twice', out1.text === out2.text);
var ctx = {}; new Function('window', out1.text)(ctx);
var baked = ctx.STATION_PLANS;
check('the finished plan is in', baked && baked.plans.length === 1 && baked.plans[0].name === 'Small Ring');
check('the draft and the broken file are left out, and said so', out1.skipped.length === 2 &&
  out1.skipped.some(function (s) { return /Draft/.test(s); }) && out1.skipped.some(function (s) { return /Broken/.test(s); }), out1.skipped.join(' | '));
check('the rules come through', baked.rules.orbit.berths.S[0] === 3);
check('it says it is generated', /generated/i.test(out1.text.slice(0, 300)));

fs.rmSync(root, { recursive: true, force: true });
console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
