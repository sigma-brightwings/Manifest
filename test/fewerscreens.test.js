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
 *   - and it reads as one page: two titled boards, like things in like type;
 *   - the hold has what the cargo manifest had, and the eject buttons never
 *     give way to it;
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
Sc.draw = function (c, w, b, id) { shownId = id; H.zone = 'ship'; var r; try { r = screenDraw.apply(this, arguments); } finally { H.zone = null; } if (!r) fellBack = true; return r; };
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
/* (Each charge's name whole and how many, whichever way the row is set:
   * in a narrow column the count was what the ellipsis took.) */
  var rk = H.textBoxes.filter(function (b) { return b.x0 >= r.x0 - 2 && b.x0 < n.x0 - 20 && b.y0 > r.y1 && /ROCK (TORPEDO|CHARGE)|LOADED|aboard|  x\d/.test(b.s); }), rs = rk.map(function (b) { return b.s; }).join(' / ');
  ok(tag + ': both charges by name, with how many, and which is loaded', /GUILD ROCK TORPEDO/.test(rs) && /UNREGISTERED ROCK CHARGE/.test(rs) && /x2|2 aboard/.test(rs) && /x1|1 aboard/.test(rs) && /LOADED/.test(rs), rs);
  ok(tag + ': the racks stay left of NOSE', rk.length >= 2 && rk.every(function (b) { return b.x1 < n.x0; }));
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

console.log('--- WEAPONS is one page ---');
var inked = function (re) { return (H.textBoxes || []).filter(function (b) { return b.zone === 'ship' && re.test(b.s); }); };
var gunsWere = JSON.stringify(G.ship.fit), hullWas = G.ship.hullId;
[[1600, 900], [1280, 720], [900, 600], [760, 640]].forEach(function (d) {
  cockpit(); size(d[0], d[1]); G.openShipTab('weapons'); H.frame(16);
  var tag = d.join('x'), gt = inked(/^GUNS$/)[0], ot = inked(/^ORDNANCE$/)[0];
  ok(tag + ': each half has its title', !!gt && !!ot && inked(/^GUNS$/).length === 1 && inked(/^ORDNANCE$/).length === 1);
  if (!gt || !ot) return;
  ok(tag + ': in the same type', gt.px === ot.px, gt.px + ' and ' + ot.px);
  var heads = ['GROUP A', 'GROUP B', 'ROCK CHARGE RACKS', 'NOSE', 'LAUNCH'].map(function (x) { return inked(new RegExp('^' + x + '$'))[0]; });
  ok(tag + ': the headings under them too', heads.every(function (b) { return b && b.px === 12; }), heads.map(function (b) { return b && b.px; }).join(' '));
  var gun = inked(/accelerator|laser|cannon|^— empty/)[0], rack = inked(/GUILD ROCK TORPEDO/)[0];
  ok(tag + ': a gun and a charge are the same size', !!gun && !!rack && gun.px === rack.px, gun && rack && gun.px + ' and ' + rack.px);
  ok(tag + ': nothing on it is under 11 px or over 13', inked(/./).filter(function (b) { return b.y0 > 84; }).every(function (b) { return b.px >= 11 && b.px <= 13; }),
     inked(/./).filter(function (b) { return b.y0 > 84 && (b.px < 11 || b.px > 13); }).map(function (b) { return b.s + ' ' + b.px; }).join(' | '));
  var sw = G.hotspots.filter(function (h) { return h.hint === 'guard'; })[0];
  ok(tag + ': and the two reach from one side of the window to the other', gt.x0 < 30 && !!sw && sw.x + sw.w > d[0] - 60, sw && Math.round(sw.x + sw.w) + ' of ' + d[0]);
});
/* A ten-gun hull: every hardpoint has a row, at the smallest window too. */
G.ship.hullId = 'carrier'; G.ship.fit = {};
Combat.slotKeys(G.ship).forEach(function (k) { if (Combat.slotType(k) === 'hardpoint') G.ship.fit[k] = 'pulse'; });
[[1600, 900], [1280, 720], [900, 600], [760, 640]].forEach(function (d) {
  size(d[0], d[1]); G.openShipTab('weapons'); H.frame(16);
  ok(d.join('x') + ': ten hardpoints, ten rows, and no "more on F5" on F5', G.hotspots.filter(function (h) { return h.hint === 'fire group'; }).length === 10 && inked(/more on F5|F5 reassigns|taller/).length === 0,
     G.hotspots.filter(function (h) { return h.hint === 'fire group'; }).length);
});
var spot = G.hotspots.filter(function (h) { return h.hint === 'fire group'; })[0], key0 = Combat.slotKeys(G.ship).filter(function (k) { return Combat.slotType(k) === 'hardpoint'; })[0];
var was = Combat.groupOf(G.ship, key0); if (spot) spot.fn();
ok('a click on a gun moves it to the other group', Combat.groupOf(G.ship, key0) !== was, was + ' then ' + Combat.groupOf(G.ship, key0));
if (spot) spot.fn();
G.ship.hullId = hullWas; G.ship.fit = JSON.parse(gunsWere); Sim.refreshShip(G.ship); size(1600, 900);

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

console.log('--- the hold says what the manifest said ---');
/* The game clears an expired contract the moment it next looks, so the
 * list under test is put back before each drawing. */
var CONTRACTS = null, drawWas = Sc.draw, Eco = global.Economy;
Sc.draw = function () { if (CONTRACTS) G.missions = CONTRACTS.slice(); return drawWas.apply(this, arguments); };
var cargoWas = G.ship.cargo, fuelWas = G.ship.fuel, missionsWas = G.missions;
function load(c) { G.ship.cargo = c; G.invSel = 0; Sim.refreshShip(G.ship); }
function contracts() {
  return [{ id: 'c1', type: 'haul', cid: 'grain', tonnes: 8, toName: 'Farthing', pay: 900, deadline: G.t + 3 * 86400, text: 'Grain for Farthing' },
          { id: 'c2', type: 'haul', cid: 'alloys', tonnes: 20, toName: 'Anchor Yard', pay: 4000, deadline: G.t - 50, text: 'Alloys' },
          { id: 'c3', type: 'passage', cid: null, tonnes: 0, souls: 3, toName: 'Mirven', pay: 700, deadline: G.t + 9 * 86400, text: 'Passage for 3 to Mirven' }];
}
function rowOf(name) { var n = inked(new RegExp('^' + name + '$'))[0]; return n ? H.textBoxes.filter(function (b) { return b.zone === 'ship' && b !== n && b.x0 > n.x1 && Math.abs(b.y0 - n.y0) < 14; }).map(function (b) { return b.s; }) : []; }
fly(); load({ grain: 12, alloys: 20, narcotics: 2, water: 5, hydrogen: 1 }); G.ship.fuel = 0; CONTRACTS = contracts();
size(1600, 900); cockpit(); G.openShipTab('status'); H.frame(16);
ok('free cargo says so', rowOf('Water').indexOf('free to sell') >= 0, rowOf('Water').join(' | '));
ok('a cargo all on contract is CONTRACT', rowOf('Structural alloys').indexOf('CONTRACT') >= 0, rowOf('Structural alloys').join(' | '));
ok('one partly so says how much', rowOf('Grain').indexOf('8 t on contract') >= 0, rowOf('Grain').join(' | '));
ok('contraband is CONTRABAND', rowOf('Narcotics').indexOf('CONTRABAND') >= 0, rowOf('Narcotics').join(' | '));
function best(cid) {
  return G.sys.bodies.filter(function (b) { return b.market && !(b.hidden && !b.found); }).map(function (b) { var q = Eco.price(b, cid, G.t); return q && q.sell !== null ? { s: q.sell, n: b.name } : null; })
    .filter(Boolean).sort(function (a, b) { return b.s - a.s; })[0];
}
var bw = best('water');
ok('under way the worth is the best in the system, and where', !!bw && rowOf('Water').indexOf(bw.n) >= 0, bw && bw.n + ': ' + rowOf('Water').join(' | '));
ok('under it, what is spoken for', inked(/^WHAT IS SPOKEN FOR$/).length === 1 && inked(/^8 t Grain$/).length === 1 && inked(/^to Farthing$/).length === 1);
var late = inked(/^OVERDUE$/)[0], lateName = inked(/^20 t Structural alloys$/)[0];
ok('a late one is red, and first', !!late && !!lateName && late.ink === '#ff8a76' && lateName.ink === '#ff8a76' && lateName.y0 < inked(/^8 t Grain$/)[0].y0);
ok('one in time says how long is left', inked(/ left$/).length === 2, inked(/ left$/).map(function (b) { return b.s; }).join(' | '));
ok('and a passage goes by its name, not by no tonnes of nothing', inked(/^Passage for 3/).length === 1 && inked(/^0 t/).length === 0);
function total(re) { var l = inked(re)[0]; return l ? H.textBoxes.filter(function (b) { return b.zone === 'ship' && b.x0 > l.x1 && Math.abs(b.y0 - l.y0) < 2; }).map(function (b) { return b.s; })[0] : null; }
/* The sum of what the rows say, the contraband's row left out of it. */
var sum = 0; ['grain', 'alloys', 'water', 'hydrogen'].forEach(function (c) { var b = best(c); if (b) sum += b.s * G.ship.cargo[c]; });
var said = Number(String(total(/^Best in system$/)).replace(/[^0-9.]/g, ''));
ok('the totals: tonnes, credits, worth without the contraband, and the contraband', /^40 \//.test(total(/^Hold$/) || '') && !!total(/^Credits$/) && Math.abs(said - sum) < 2 && total(/^Contraband aboard$/) === '2 t',
   [total(/^Hold$/), total(/^Credits$/), total(/^Best in system$/), Math.round(sum), total(/^Contraband aboard$/)].join(' | '));
dock(); G.openShipTab('status'); H.frame(16);
var here = Eco.price(home, 'water', G.t);
ok('in dock it is what this port pays', inked(/^WORTH HERE$/).length === 1 && !!total(/^Worth here$/) && (here && here.sell !== null ? rowOf('Water').length > 3 : rowOf('Water').indexOf('—') >= 0), rowOf('Water').join(' | '));
fly();

[[1600, 900], [1280, 720], [900, 600], [760, 640]].forEach(function (d) {
  ['flying', 'docked'].forEach(function (st) {
    if (st === 'docked') dock(); else fly();
    G.ship.fuel = 0; load({ grain: 12, alloys: 20, narcotics: 2, waste: 5, hydrogen: 1, parcel: 1, medicine: 3 }); size(d[0], d[1]); G.openShipTab('status'); H.frame(16);
    var tag = d.join('x') + ' ' + st, ej = G.hotspots.filter(function (h) { return /^EJECT/.test(h.hint); }), words = inked(/^EJECT ALL$/);
    ok(tag + ': eject buttons, whole and in the window', ej.length >= 8 && ej.length === 2 * words.length && ej.every(function (h) { return h.x + h.w <= d[0] && h.w >= (h.hint.length * 6); }), ej.length);
    ok(tag + ': TO TANKS is on the hydrogen row', (function () { var t; for (var q = 0; q < 7; q++) { G.invSel = q; H.frame(16); t = t || G.hotspots.some(function (h) { return h.hint === 'TO TANKS'; }); } G.invSel = 0; H.frame(16); return t; })());
    ok(tag + ': what is on contract is said, if only under the name', inked(/^(CONTRACT|8 t on contract)$/).length === 2, inked(/CONTRACT|on contract/).map(function (b) { return b.s; }).join(' | '));
    ok(tag + ': and the totals are all there', !!total(/^Hold$/) && !!total(/^Credits$/) && !!total(/^(Worth here|Best in system)$/) && !!total(/^Contraband aboard$/));
  });
});

/* A hold longer than the window. */
fly(); size(900, 600); var many = {}; Object.keys(Eco.BY_ID).slice(0, 20).forEach(function (k, n) { many[k] = 30 - n; }); load(many); G.openShipTab('status'); H.frame(16);
var NAMES = Object.keys(many).map(function (k) { return { n: Eco.BY_ID[k].name, t: many[k] }; }).sort(function (a, b) { return b.t - a.t; }).map(function (x) { return x.n; });
function showing(n) { return (H.textBoxes || []).some(function (b) { return b.zone === 'ship' && b.s === n && b.y1 < 560; }); }
ok('a long hold says which of how many', inked(/^1–\d+ of 20/).length === 1, inked(/ of 20/).map(function (b) { return b.s; }).join());
ok('and shows its first', showing(NAMES[0]) && !showing(NAMES[19]));
for (i = 0; i < 19; i++) key('ArrowDown');
H.frame(16); ok('the arrows bring the last into view', G.invSel === 19 && showing(NAMES[19]) && !showing(NAMES[0]));
var ejAll = G.hotspots.filter(function (h) { return h.hint === 'EJECT 1t'; }).pop(), lastId = Object.keys(many)[19], had = G.ship.cargo[lastId];
ejAll.fn(); ok('and its button is that row\'s', G.ship.cargo[lastId] === had - 1, had + ' then ' + G.ship.cargo[lastId]);
H.frame(16); var overRow = G.hotspots.filter(function (h) { return h.hint === 'EJECT 1t'; })[0];
for (i = 0; i < 20; i++) { Sc.wheelAt(overRow.x - 60, overRow.y, -1); H.frame(16); }
ok('the wheel turns it back, and the selection stays', showing(NAMES[0]) && G.invSel === 19);
key('ArrowUp'); H.frame(16); ok('and the next arrow comes back to the selection', showing(NAMES[18]));

/* Nothing aboard and nothing signed: one panel of it, not two. */
CONTRACTS = []; load({}); [[1600, 900], [760, 640]].forEach(function (d) {
  size(d[0], d[1]); H.frame(16);
  var he = inked(/^HOLD EMPTY$/)[0], sp = inked(/^WHAT IS SPOKEN FOR$/)[0], cr = inked(/^Credits$/)[0];
  ok(d.join('x') + ': and nothing is 0 t, not 0.00', /^0 \//.test(total(/^Hold$/) || ''), total(/^Hold$/));
  ok(d.join('x') + ': empty, it says so once, and the lower panel is as small as its words', !!he && !!sp && !!cr && inked(/^No contracts signed/).length === 1 && d[1] - 54 - sp.y0 < 150, sp && Math.round(d[1] - 54 - sp.y0) + ' px');
});
ok('the manifest page is gone', Sc.draw(cv.getContext('2d'), 800, 600, 'manifest') === false);
fellBack = false;
CONTRACTS = null; Sc.draw = drawWas; G.missions = missionsWas; G.ship.cargo = cargoWas; G.ship.fuel = fuelWas; Sim.refreshShip(G.ship); size(1600, 900); cockpit();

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
