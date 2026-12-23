/* makeshortcut.test.js — the Desktop icon's rules (tools/make-shortcut.cjs).
 * Pure: plan() and psCommand() only; nothing here writes a shortcut. */
'use strict';
const MS = require('../tools/make-shortcut.cjs');

let pass = 0, fail = 0;
function check(name, ok) {
  if (ok) pass++; else { fail++; console.log('FAIL ' + name); }
}

const base = {
  root: 'X:\\Manifest', platform: 'win32',
  electron: 'X:\\Manifest\\node_modules\\electron\\dist\\electron.exe',
  icon: 'X:\\Manifest\\build\\icon.ico',
  desktop: 'C:\\Users\\Astra\\OneDrive\\Desktop', startMenu: 'C:\\Users\\Astra\\AppData\\Roaming\\Microsoft\\Windows\\Start Menu\\Programs'
};
const w = (o) => Object.assign({}, base, o);

let p = MS.plan(base, {});
check('one Desktop link by default', p.ok && p.links.length === 1 && p.links[0].file === base.desktop + '\\Manifest.lnk');
check('it runs electron on the checkout, quoted', p.links[0].target === base.electron && p.links[0].args === '"X:\\Manifest"');
check('it starts in the checkout', p.links[0].cwd === base.root);
check('its picture is our .ico', p.links[0].icon === base.icon);

p = MS.plan(base, { startMenu: true });
check('--start-menu adds a second link there', p.ok && p.links.length === 2 && p.links[1].file.indexOf('Programs\\Manifest.lnk') > 0);

p = MS.plan(w({ electron: null }), {});
check('no electron: refused, saying npm install', !p.ok && /npm install/.test(p.why));
p = MS.plan(w({ platform: 'linux' }), {});
check('not Windows: refused, saying npm start', !p.ok && /npm start/.test(p.why));
p = MS.plan(w({ desktop: null }), {});
check('no Desktop found: refused in words', !p.ok && /Desktop/.test(p.why));
p = MS.plan(w({ icon: null }), {});
check('no .ico: still made, with electron\'s own picture', p.ok && p.links[0].icon === base.electron);

const cmd = MS.psCommand(MS.plan(w({ root: "X:\\Astra's games\\Manifest" }), {}).links);
check('a quote in the path is doubled for PowerShell', cmd.indexOf("'\"X:\\Astra''s games\\Manifest\"'") > 0);
check('every link is saved', (cmd.match(/\$l\.Save\(\)/g) || []).length === 1);
check('icon index 0 is given', cmd.indexOf("icon.ico,0'") > 0);
check('the command never runs git', !/git/i.test(cmd));

console.log(pass + ' passed, ' + fail + ' failed');
process.exitCode = fail ? 1 : 0;
