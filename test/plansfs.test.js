/* plansfs.test.js - plan files, and the one folder they may live in
 * (2026-12-19).
 *
 *     node test/plansfs.test.js
 *
 * The game page has no file system and is not getting one. On a
 * developer's Electron run, a narrow bridge lets the designer list, load
 * and save plan files in data/stations/<kind>/ and nowhere else. Pinned:
 * names that could reach outside the folder are refused with a reason;
 * a save never writes anything but its own file; a broken plan is refused.
 */
var fs = require('fs'), path = require('path'), os = require('os');
var pass = 0, fail = 0;
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  ok   ' + name + (detail !== undefined ? '   ' + detail : '')); }
  else { fail++; console.log('  FAIL ' + name + (detail !== undefined ? '   ' + detail : '')); }
}
var PF = require('../electron/plansfs.js');
var root = fs.mkdtempSync(path.join(os.tmpdir(), 'plansfs-'));

console.log('names');
['../x', 'a/b', 'a\\b', 'con', 'NUL', 'com1', '.', '', 'x'.repeat(200), ' lead'].forEach(function (n) {
  var r = PF.safePath(root, 'orbit', n);
  check('refuses "' + (n.length > 20 ? n.slice(0, 12) + '...' : n) + '"', !r.ok && r.why, r.why);
});
var good = PF.safePath(root, 'orbit', 'Ring Yard 2');
check('takes "Ring Yard 2"', good.ok && good.file === path.join(root, 'data', 'stations', 'orbit', 'Ring Yard 2.json'), good.file);
check('refuses a kind that is not one', !PF.safePath(root, 'moon', 'x').ok);

console.log('saving and loading');
var text = JSON.stringify({ format: 1, kind: 'orbit', name: 'Ring Yard 2', decks: [{ id: 'd0', y: 0 }], pieces: [], doors: [] });
var s = PF.save(root, 'orbit', 'Ring Yard 2', text);
check('saves', s.ok, s.why);
var l = PF.load(root, 'orbit', 'Ring Yard 2');
check('loads what it saved', l.ok && l.text === text);
check('lists it', PF.list(root, 'orbit').names.indexOf('Ring Yard 2') >= 0);
check('lists nothing for a kind with no folder yet', PF.list(root, 'cloud').ok && PF.list(root, 'cloud').names.length === 0);
var bad = PF.save(root, 'orbit', 'broken', '{');
check('refuses a broken plan', !bad.ok && /plan/.test(bad.why), bad.why);
var wrongKind = PF.save(root, 'orbit', 'liar', JSON.stringify({ format: 1, kind: 'sea', decks: [{}], pieces: [], doors: [] }));
check('refuses a plan saved under the wrong kind', !wrongKind.ok && /sea/.test(wrongKind.why), wrongKind.why);
var escape = PF.save(root, 'orbit', '../../evil', text);
check('never writes outside the folder', !escape.ok && !fs.existsSync(path.join(root, 'evil.json')) && !fs.existsSync(path.join(root, 'data', 'evil.json')));
var all = [];
(function walk(d) { fs.readdirSync(d).forEach(function (f) { var p = path.join(d, f); if (fs.statSync(p).isDirectory()) walk(p); else all.push(path.relative(root, p)); }); })(root);
check('the only file anywhere is the one saved', all.length === 1 && all[0] === path.join('data', 'stations', 'orbit', 'Ring Yard 2.json'), all.join(','));
var rs = PF.saveRules(root, JSON.stringify({ orbit: { berths: { S: [3, 5] } } }));
check('rules save beside the plans', rs.ok && fs.existsSync(path.join(root, 'data', 'stations', 'rules.json')), rs.why);
check('broken rules are refused', !PF.saveRules(root, '{').ok);

fs.rmSync(root, { recursive: true, force: true });
console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
