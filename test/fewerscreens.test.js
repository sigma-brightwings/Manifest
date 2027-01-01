/* fewerscreens.test.js - eight screens and six tabs (2027-01-01).
 *
 *     node test/fewerscreens.test.js
 *
 * docs/superpowers/specs/2027-01-01-fewer-screens-design.md. The bar had ten
 * slots and F5 eight tabs. What is held here:
 *
 *   - the bar is F1 to F8, and the pages past it are reached by their own
 *     bindings wherever they now stand in the table;
 *   - F9 and 9 switch mouse aim where you are, and F10 and 0 open F5 on its
 *     first tab, behind the guards the two keys always had;
 *   - Screens.SHIP_TABS is the one order: the strip, Tab, Shift+Tab, hints;
 *   - WEAPONS is the guns board and the ordnance panel on one tab, with the
 *     torpedo keys, and Delete there throws nothing out of the hold;
 *   - the launch guard falls shut on every way off that tab;
 *   - the panel picker is a page opened from Options, and Esc goes back.
 */
'use strict';
var H = require('./headless-boot.js');
var G = H.G, Sc = global.Screens, Sim = global.Sim, Combat = global.Combat;
var pass = 0, fail = 0;
function ok(n, c, d) {
  if (c) { pass++; console.log('  ok   ' + n + (d !== undefined ? '   ' + d : '')); }
  else { fail++; console.log('  FAIL  ' + n + (d !== undefined ? '   ' + d : '')); }
}
H.boxes = true;
var screenDraw = Sc.draw, shownId = null, fellBack = false;
Sc.draw = function (c, w, b, id) { shownId = id; var r = screenDraw.apply(this, arguments); if (!r) fellBack = true; return r; };
H.start(); G.tutorial = null;
for (var i = 0; i < 4; i++) H.frame(200);

var cv = global.document.getElementById('canvas');
function size(w, h) {
  cv.width = w; cv.height = h; global.innerWidth = w; global.innerHeight = h;
  (H.listeners.resize || []).forEach(function (f) { f({}); });
  H.frame(16);
}
function key(k, o) {
  o = o || {};
  H.listeners.keydown.forEach(function (f) { f({ key: k, code: o.code || '', repeat: !!o.repeat, shiftKey: !!o.shift, preventDefault: function () {}, stopPropagation: function () {} }); });
}
function texts(re) { return (H.texts || []).filter(function (t) { return re.test(t); }); }
function cockpit() {
  G.menu = null; G.title = null; G.market = null; G.analyser = null; G.station = null; G.lsConsole = null; G.talk = null;
  G.closeYard(); G.panel = 0; G.hyper = null; H.frame(16);
}
function shown() { H.frame(16); return G.panel === 0 ? 'flight' : shownId; }
function fly() { G.ship.docked = null; G.ship.dockOffset = null; G.ship.landed = false; G.panel = 0; H.frame(16); }
var home = G.sys.byId[G.ship.docked] || G.sys.ports[0];
function dock() { Sim.dockShip(G.ship, home, G.sys, G.t); G.ship.docked = home.id; G.panel = 0; H.frame(16); }
fly();

console.log('--- the bar ---');
size(1600, 900);
var BAR = ['FLIGHT', 'ORBITS', 'NAV', 'COMMS', 'SHIP', 'GALAXY', 'MISSIONS', 'JUMP'];
var slots = G.hotspots.filter(function (h) { return BAR.concat(['AIM', 'MANIFEST', 'PANELS', 'NODES']).indexOf(h.hint) >= 0 && h.y > 800; })
  .sort(function (a, b) { return a.x - b.x; });
ok('eight slots, in the order the keys had', slots.map(function (s) { return s.hint; }).join() === BAR.join(), slots.map(function (s) { return s.hint; }).join(' '));
['flight', 'system', 'navigation', 'comms', 'ship', 'galaxy', 'missions', 'jump'].forEach(function (id, n) {
  G.panel = n ? 0 : 4; key('F' + (n + 1));
  /* (The orbit map is drawn over the world by main.js, not by Screens.) */
  ok('F' + (n + 1) + ' is still ' + id, G.panel === n && (id === 'system' || shown() === id), G.panel + ' ' + shown());
});
cockpit(); key('F2', { shift: true }); ok('Shift+F2 is still the node planner', shown() === 'node', shown());
cockpit(); key('F3', { shift: true }); ok('Shift+F3 is still the scanner', shown() === 'scanner', shown());

console.log('--- F9 and 9: mouse aim, where you are ---');
['F9', '9'].forEach(function (k) {
  cockpit(); G.mouseAim = false; G.message = '';
  key(k);
  ok(k + ' in the cockpit turns it on and opens nothing', G.mouseAim === true && G.panel === 0, 'panel ' + G.panel);
  ok(k + ' says so', /mouse aim on/i.test(G.message), G.message);
  key(k, { repeat: true });
  ok(k + ' held does not switch it back', G.mouseAim === true);
  key(k);
  ok(k + ' again turns it off, and says so', G.mouseAim === false && /mouse aim off/i.test(G.message), G.message);
  G.panel = 2; key(k);
  ok(k + ' on a screen leaves you on it', G.mouseAim === true && G.panel === 2, 'panel ' + G.panel);
});
G.trigger = { a: true, b: true }; G.mouseAim = true; cockpit(); key('F9');
ok('turned off, it lets go of the triggers', !G.mouseAim && !(G.trigger && (G.trigger.a || G.trigger.b)));
function neither(tag, k9, k0) {
  G.mouseAim = false; var p = G.panel;
  key(k9); key(k0);
  ok(tag + ': ' + k9 + ' and ' + k0 + ' do nothing of theirs', G.mouseAim === false && G.panel === p, 'panel ' + G.panel);
}
cockpit(); dock();
G.hyper = { t: 0 }; neither('in the tunnel', 'F9', 'F10'); neither('in the tunnel', '9', '0'); cockpit();
G.market = { port: home, sel: 0 }; neither('at the market', 'F9', 'F10'); neither('at the market', '9', '0'); cockpit();
G.analyser = { via: 'terminal' }; neither('at the analyser', 'F9', 'F10'); cockpit();
G.openYard('buy'); H.frame(16); ok('(the yard is open)', !!G.yard);
neither('in the yard', 'F9', 'F10'); neither('in the yard', '9', '0'); cockpit();
fly();
G.lsConsole = { sel: 0 }; neither('at the systems console', 'F9', '0'); neither('at the systems console', '9', '0'); cockpit();
G.power0 = JSON.stringify(G.ship.pips); key('!', { shift: true, code: 'Digit1' });
ok('Shift+1 is still the power board', JSON.stringify(G.ship.pips) !== G.power0 && G.panel === 0); delete G.power0;

console.log('--- F10 and 0: the ship and her cargo ---');
['F10', '0'].forEach(function (k) {
  cockpit(); G.shipTab = 'decks'; key(k);
  ok(k + ' opens F5 on its first tab', shown() === 'ship' && G.shipTab === 'status', shown() + ' ' + G.shipTab);
  G.shipTab = 'notes'; key(k);
  ok(k + ' from another tab comes to the first', shown() === 'ship' && G.shipTab === 'status', G.shipTab);
});
cockpit(); G.shipTab = 'notes'; key('F5');
ok('F5 opens where you left it', shown() === 'ship' && G.shipTab === 'notes', G.shipTab);

console.log('--- one table of tabs ---');
var ORDER = ['status', 'weapons', 'fleet', 'survey', 'notes', 'decks'];
var TABS = Sc.SHIP_TABS || [];
ok('six, most used first', TABS.map(function (t) { return t.id; }).join() === ORDER.join(), TABS.map(function (t) { return t.id; }).join(' '));
cockpit(); key('F5'); G.shipTab = 'status';
var went = [], back = [];
for (i = 0; i < 6; i++) { key('Tab'); went.push(G.shipTab); }
for (i = 0; i < 6; i++) { key('Tab', { shift: true }); back.push(G.shipTab); }
ok('Tab walks them and comes round', went.join() === ORDER.slice(1).concat(['status']).join(), went.join(' '));
ok('Shift+Tab walks them back', back.join() === ORDER.slice(1).reverse().concat(['status']).join(), back.join(' '));
H.frame(16);
var strip = G.hotspots.filter(function (h) { return h.hint === 'tab'; });
ok('the strip has the same six', strip.length === 6 && TABS.every(function (t) { return texts(/./).indexOf(t.label) >= 0; }), strip.length);
strip.forEach(function (h, n) { h.fn(); ok('  a click on the ' + (n + 1) + ' of them opens ' + ORDER[n], G.shipTab === ORDER[n], G.shipTab); });
ORDER.forEach(function (id, n) {
  G.shipTab = id; H.frame(16);
  var next = TABS[(n + 1) % 6], re = new RegExp('^Tab ' + (next ? next.label.toLowerCase() : '?'));
  ok(id + ': its hint names the tab that Tab opens', texts(re).length === 1, texts(/^Tab /).join(' | ').slice(0, 60));
});
['guns', 'ordnance'].forEach(function (was) {
  cockpit(); G.openShipTab(was); ok('asked for ' + was + ', it opens WEAPONS', shown() === 'ship' && G.shipTab === 'weapons', G.shipTab);
  G.shipTab = was; H.frame(16); ok('and a page left on ' + was + ' draws as WEAPONS', G.shipTab === 'weapons', G.shipTab);
  G.shipTab = was; key('Tab'); ok('and Tab goes on from there', G.shipTab === 'fleet', G.shipTab);
});

console.log('--- WEAPONS ---');
var rackWas = G.ship.racks;
G.ship.racks = { rocktorp: { id: 'rocktorp', n: 2, batch: null }, syndtorp: { id: 'syndtorp', n: 1, batch: null } };
Combat.syncRacks(G.ship);
function at(re) { return (H.textBoxes || []).filter(function (b) { return re.test(b.s); })[0]; }
[[1600, 900, true], [1280, 720, true], [1100, 640, false], [900, 600, false], [760, 640, false]].forEach(function (d) {
  cockpit(); G.message = ''; size(d[0], d[1]); G.openShipTab('weapons'); H.frame(16); H.frame(16);
  var tag = d[0] + 'x' + d[1], g = at(/^GROUP A$/), n = at(/^NOSE$/), r = at(/^ROCK CHARGE RACKS$/), f = at(/^IN FLIGHT/), l = at(/^LIFT GUARD/);
  ok(tag + ': the guns and the ordnance are both on it', !!g && !!n && !!r && !!f && !!l, [!!g, !!n, !!r, !!f, !!l].join());
  if (!g || !r) return;
  ok(tag + (d[2] ? ': side by side' : ': one above the other'), d[2] ? r.x0 > at(/^GROUP B$/).x1 : r.y0 > at(/hull heat/).y1, Math.round(g.x0) + ',' + Math.round(g.y0) + ' and ' + Math.round(r.x0) + ',' + Math.round(r.y0));
  ok(tag + ': nothing runs off the window', H.textBoxes.every(function (b) { return b.x1 <= d[0] + 0.5; }), H.textBoxes.filter(function (b) { return b.x1 > d[0]; }).map(function (b) { return b.s; }).join(' | '));
  ok(tag + ': the racks stay left of NOSE', H.textBoxes.filter(function (b) { return /^(LOADED| {8})/.test(b.s); }).every(function (b) { return b.x1 < n.x0; }));
});
size(1600, 900);
var launched = 0, launch0 = Combat.launchTorpedo;
Combat.launchTorpedo = function () { launched++; return launch0.apply(this, arguments); };
cockpit(); G.openShipTab('weapons'); H.frame(16);
G.torpCover = false; G.torpPick = 'rocktorp';
key('ArrowDown'); ok('an arrow picks the other charge', G.torpPick === 'syndtorp', G.torpPick);
key('Enter'); ok('Enter with the guard down launches nothing', launched === 1 && !(G.sys.missiles || []).length);
key('c'); ok('C lifts the guard', G.torpCover === true);
H.frame(16); ok('and it stays up while you look at it', G.torpCover === true);
key('c'); ok('C again lowers it', G.torpCover === false);
G.ship.cargo.water = 5; G.invSel = 0;
key('Delete'); key('Backspace'); key('Delete', { shift: true });
ok('Delete and Backspace throw nothing out of a hold you cannot see', G.ship.cargo.water === 5, String(G.ship.cargo.water));
delete G.ship.cargo.water;
G.analyser = { via: 'terminal' }; var cov = G.torpCover; key('c');
ok('and the analyser over the page keeps its keys from it', G.torpCover === cov); G.analyser = null;

console.log('--- the guard falls shut on every way off it ---');
function lifted() { cockpit(); G.openShipTab('weapons'); H.frame(16); G.torpCover = false; key('c'); if (!G.torpCover) ok('(the guard was up)', false); }
[['Tab', function () { key('Tab'); }], ['Shift+Tab', function () { key('Tab', { shift: true }); }],
 ['a click on the strip', function () { G.hotspots.filter(function (h) { return h.hint === 'tab'; })[2].fn(); H.frame(16); }],
 ['Esc', function () { key('Escape'); }], ['F1', function () { key('F1'); }], ['F3', function () { key('F3'); }], ['F10', function () { key('F10'); }],
 ['being put back in the cockpit', function () { G.panel = 0; H.frame(16); }]].forEach(function (w) {
  lifted(); w[1](); ok(w[0], !G.torpCover && !G.torpGuard);
});
cockpit(); key('Escape'); G.menu = null;
G.torpCover = true; G.torpGuard = { at: G.t, until: G.t + 6 }; H.frame(16);
ok('a guard a mount key lifted keeps its own clock', G.torpCover === true); G.torpCover = false; G.torpGuard = null;
Combat.launchTorpedo = launch0;
G.ship.racks = rackWas; Combat.syncRacks(G.ship);

console.log('--- the cockpit panels page ---');
function rowAt(label) { for (var k = 0, rs = G.optionRows(); k < rs.length; k++) if (rs[k].label === label) return k; return -1; }
cockpit(); fellBack = false; key('Escape'); ok('(the menu is up)', !!G.menu);
G.menu.page = 'options'; G.menu.sel = rowAt('Cockpit panels'); H.frame(16);
ok('Options has the row', G.menu.sel > 0 && texts(/^Cockpit panels$/).length === 1, String(G.menu.sel));
key('Enter');
ok('and it opens the page', !G.menu && shown() === 'panels' && !fellBack, shown());
ok('which is the picker: every mount, and the pages', G.hotspots.filter(function (h) { return h.hint === 'select this mount'; }).length === global.Render.MFD_MOUNTS.length &&
   G.hotspots.filter(function (h) { return h.hint === 'show this page here'; }).length > 4);
ok('and says where Esc goes', texts(/Esc back to Options/).length === 1 && texts(/COCKPIT PANELS/).length === 1);
var vm = G.viewMode; key('Enter', { repeat: true }); ok('the Enter that opened it, held, does not flip the view', G.viewMode === vm && shown() === 'panels');
key('Escape');
ok('Esc goes back to that row of Options', G.panel === 0 && !!G.menu && G.menu.page === 'options' && G.menu.sel === rowAt('Cockpit panels'));
key('Escape', { repeat: true }); ok('and held, no further', !!G.menu && G.menu.page === 'options');
key('Escape'); ok('a fresh Esc goes on to the menu', !!G.menu && G.menu.page === 'main');
cockpit(); G.openShipTab('panels'); ok('the old tab\'s name opens the page', shown() === 'panels', shown());
ok('and says Esc is the cockpit', texts(/Esc back to the cockpit/).length === 1);
key('Escape'); ok('which it is, when Options did not open it', G.panel === 0 && !G.menu);
cockpit(); G.menu = { page: 'options', sel: rowAt('Cockpit panels'), edit: null, note: null }; key('Enter'); key('F3'); key('Escape');
ok('nor does a page opened after it go back to Options', G.panel === 0 && !G.menu);
G.title = null; G.menu = { page: 'options', sel: 1, edit: null, note: null, fromTitle: true };
ok('from the title card the row is not offered', rowAt('Cockpit panels') === -1 && G.optionRows().every(Boolean));
cockpit();

console.log('--- Options ---');
var aim = G.optionRows()[rowAt('Mouse aim')];
G.mouseAim = false; var offSays = aim.options && aim.options[aim.get()];
aim.set(1); var onSays = aim.options && aim.options[aim.get()];
ok('mouse aim\'s row says what each way does', G.mouseAim === true && /^Off.*head/.test(offSays) && /^On.*nose/.test(onSays), offSays + ' / ' + onSays);
aim.set(0); ok('and turns it off again', G.mouseAim === false);
[[1600, 900], [1280, 720], [1100, 640]].forEach(function (d) {
  size(d[0], d[1]); G.menu = { page: 'options', sel: 1, edit: null, note: null }; G.mouseAim = true; H.frame(16);
  var last = at(/^Catalogue/), foot = at(/^up\/down moves/);
  ok(d.join('x') + ': every row is above the key line', !!last && !!foot && last.y1 <= foot.y0, last && foot && Math.round(last.y1) + ' over ' + Math.round(foot.y0));
  ok(d.join('x') + ': mouse aim\'s words are not cut', texts(/^On — the mouse points the nose$/).length === 1);
});
G.mouseAim = false; size(1600, 900); cockpit();

console.log('--- the words say where things are ---');
var fs = require('fs'), path = require('path'), dir = path.join(__dirname, '..', 'src');
var stale = [];
fs.readdirSync(dir).filter(function (f) { return /\.js$/.test(f); }).forEach(function (f) {
  var src = fs.readFileSync(path.join(dir, f), 'utf8');
  if (src.length > 4e6) return;                       // generated meshes
  src.replace(/\/\*[\s\S]*?\*\//g, '').split('\n').forEach(function (line) {
    (line.match(/'(?:[^'\\\n]|\\.)*'/g) || []).forEach(function (s) {
      if (/F5[^']{0,6}(PANELS|GUNS|ORDNANCE|STATUS)|ORDNANCE tab|GUNS tab|PANELS tab|AIM SCREEN|MANIFEST SCREEN|STATUS & INVENTORY/i.test(s)) stale.push(f + ': ' + s);
    });
  });
});
ok('nothing in the game names a tab that is gone', stale.length === 0, stale.join(' | '));
G.showHelp = true; var help = '';
for (i = 0; i < 20; i++) { G.helpPage = i; H.frame(16); help += ' ' + (H.texts || []).join(' '); if (i >= (G.helpPages || 1) - 1) break; }
G.showHelp = false;
ok('help has F9 as the switch', /mouse aim on \/ off/.test(help));
ok('and F10 as F5\'s first tab, not manoeuvre planning', !/F10 Manoeuvre/.test(help) && /F10 F5 on its first tab/.test(help));
ok('and no longer counts ten screens', !/ten screens/.test(help));
ok('no frame fell back to the cockpit for want of a page', !fellBack);

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
