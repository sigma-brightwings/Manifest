/* yardwindow.test.js - the yard is a window of its own (2026-12-31).
 *
 *     node test/yardwindow.test.js
 *
 * The outfitter used to be the lower right of the F5 SHIP page: a column
 * of centred 11 px buttons, each one line cut to the panel by a count of
 * characters, with nowhere to read what was cut. It is an overlay now, as
 * the market is (G.yard), with a list in 13 px type, left-aligned in two
 * columns under a cursor, and a card that says the whole of the row the
 * cursor is on. This file holds the window's rules:
 *
 *   - the ways in, and the refusals in words (not docked; a dark port
 *     opens on INDUSTRY alone, the one desk that relights her);
 *   - it is a screen, not world state: gone on undock, gone wherever the
 *     market is cleared, never up with the market or the analyser, never
 *     in a save;
 *   - it has the keyboard: cursor, pages, tabs, Enter as a click, Esc for
 *     the card and then the window, and nothing under it hears a key, a
 *     click or the wheel;
 *   - the F5 page no longer draws it and offers a button named for the
 *     port instead;
 *   - rows are 13 px and start at one left edge, and a row the list cuts
 *     is whole on the card.
 *
 * Whether its text overlaps is test/textoverlap.test.js's business.
 */
'use strict';
var fs = require('fs'), path = require('path');
var H = require('./headless-boot.js');
var G = H.G, Sc = global.Screens, Sim = global.Sim, Combat = global.Combat;
var pass = 0, fail = 0;
function ok(n, c, d) {
  if (c) { pass++; console.log('  ok   ' + n + (d !== undefined ? '   ' + d : '')); }
  else { fail++; console.log('  FAIL  ' + n + (d !== undefined ? '   ' + d : '')); }
}
H.boxes = true;
H.start(); G.tutorial = null;
for (var i = 0; i < 4; i++) H.frame(200);

var cv = global.document.getElementById('canvas');
function size(w, h) {
  cv.width = w; cv.height = h; global.innerWidth = w; global.innerHeight = h;
  (H.listeners.resize || []).forEach(function (f) { f({}); });
  H.frame(16);
}
function ev(kind, x, y, extra) {
  var e = { clientX: x, clientY: y, button: 0, buttons: kind === 'mouseup' ? 0 : 1, movementX: 0, movementY: 0,
            deltaY: 0, shiftKey: false, preventDefault: function () {}, stopPropagation: function () {} };
  for (var k in (extra || {})) e[k] = extra[k];
  (H.listeners[kind] || []).forEach(function (f) { f(e); });
}
function click(x, y) { ev('mousemove', x, y); ev('mousedown', x, y); ev('mouseup', x, y); }
function said(re) { return (G.msgLog || []).some(function (l) { return re.test(l.text); }); }
function forget() { G.msgLog = []; }
function lastSaid() { return (G.msgLog || []).map(function (l) { return l.text; }).join(' | '); }
function texts(re) { return (H.texts || []).filter(function (t) { return re.test(t); }); }
function flat(x) { return String(x).replace(/\s+/g, ' ').trim(); }
function dockAt(port) {
  G.ship.docked = null; G.ship.dockOffset = null;
  Sim.dockShip(G.ship, port, G.sys, G.t); G.ship.docked = port.id;
  G.panel = 0; H.frame(16);
}
function undock() { G.ship.docked = null; G.ship.dockOffset = null; }
function inside(b, r) { return b.x0 >= r.x - 0.5 && b.x1 <= r.x + r.w + 0.5 && b.y0 >= r.y - 0.5 && b.y1 <= r.y + r.h + 0.5; }

var home = G.sys.byId[G.ship.docked] || G.sys.ports[0];
var shipyard = G.sys.ports.filter(function (p) { return Combat.isShipyard(p); })[0];
G.ship.credits = 500000;

console.log('\n1. the ways in, and the refusals');
ok('the game hands out openYard and closeYard', typeof G.openYard === 'function' && typeof G.closeYard === 'function');
ok('the window is drawn and keyed by Screens', typeof Sc.drawYardWindow === 'function' && typeof Sc.yardKey === 'function' && typeof Sc.yardRows === 'function' && typeof Sc.yardLayout === 'function');
undock(); G.panel = 0; H.frame(16); forget();
var r0 = G.openYard();
ok('in flight it will not open, and says to dock', !G.yard && r0 && r0.ok === false && said(/dock/i), lastSaid());
forget(); H.key('b');
ok('and B in flight is still the missile key, not the yard', !G.yard);
dockAt(home); forget();
G.keys = { w: true };
H.key('b');
ok('B on the clamps opens it at the port you are docked at', !!G.yard && G.yard.port === home, G.yard && G.yard.port && G.yard.port.name);
ok('on FITTING, with the cursor on the first row', G.yardTab === 'fit' && G.yard.sel === 0, G.yardTab);
ok('and lets go of any key that was held', !G.keys.w);
H.frame(16);
ok('it draws its tabs', ['FITTING', 'BUY', 'HULLS', 'CREW', 'FLEET', 'INDUSTRY'].every(function (t) { return texts(new RegExp('^' + t + '$')).length === 1; }),
   texts(/^(FITTING|BUY|HULLS|CREW|FLEET|INDUSTRY)$/).join(' '));
var role = ((home.market && home.market.roleName) || 'Port').toUpperCase();
ok('and is named for the port, as the panel was', texts(/OUTFITTING/).some(function (t) { return t.indexOf(role) === 0; }), texts(/OUTFITTING/).join(' | '));
H.key('b');
ok('B again closes it', !G.yard);
ok('openYard takes a tab, and the old name for HULLS', G.openYard('hulls').ok && G.yardTab === 'hull' && !!G.yard, G.yardTab);
G.closeYard();
ok('closeYard puts it away', !G.yard);
G.openYard('nonsense');
ok('a tab it has never heard of is FITTING', !!G.yard && G.yardTab === 'fit', G.yardTab);
G.closeYard();

console.log('\n2. a dark port: INDUSTRY alone, and it says why');
home.dark = true; forget();
var rd = G.openYard('buy');
ok('it opens, on INDUSTRY whatever was asked for', !!G.yard && G.yardTab === 'works' && rd.ok, G.yardTab);
ok('and says the port is dark', said(/dark/i), lastSaid());
forget(); H.key('ArrowLeft'); H.frame(16);
ok('another tab is refused with the reason', G.yardTab === 'works' && said(/dark/i), G.yardTab + ' // ' + lastSaid());
forget(); H.key('Tab'); H.frame(16);
ok('by Tab as well', G.yardTab === 'works' && said(/dark/i));
var darkTab = G.hotspots.filter(function (h) { return h.hint === 'BUY'; })[0];
forget(); if (darkTab) darkTab.fn(); H.frame(16);
ok('and by a click on the tab', !!darkTab && G.yardTab === 'works' && said(/dark/i), lastSaid());
home.dark = false; G.closeYard();

console.log('\n3. a screen, not world state');
G.openYard(); H.frame(16);
undock(); H.frame(16);
ok('gone the frame after the ship leaves the berth', !G.yard);
dockAt(home); G.openYard();
undock(); H.key('ArrowDown');
ok('and a key that arrives before that frame is not the window\'s', !G.yard);
dockAt(home);
var src = fs.readFileSync(path.join(__dirname, '..', 'src', 'main.js'), 'utf8').split('\n');
var clears = src.filter(function (l) { return /G\.market = null/.test(l); });
var bare = clears.filter(function (l) { return !/G\.yard = null|closeYard\(\)/.test(l); });
ok('every line that clears the market clears the yard too', clears.length >= 12 && bare.length === 0, clears.length + ' lines, ' + bare.length + ' without: ' + bare.map(function (l) { return l.trim(); }).join(' / '));
G.market = { port: home, sel: 0 }; forget();
var rm = G.openYard();
ok('it will not open over the market, and says so', !G.yard && rm.ok === false && said(/market|trade/i), lastSaid());
G.market = null;
G.analyser = { via: 'terminal' }; forget();
rm = G.openYard();
ok('nor over the trade analyser', !G.yard && rm.ok === false && said(/analyser/i), lastSaid());
G.analyser = null;
G.openYard();
G.openAnalyser('terminal', home);
ok('and the analyser opening puts the yard away', !G.analyser || !G.yard, 'analyser ' + !!G.analyser + ', yard ' + !!G.yard);
G.analyser = null; G.closeYard();
G.openYard(); G.yard.sel = 3; G.yardItem = 'shield';
var snap = JSON.stringify(global.Save.snapshot(G));
ok('nothing of it is in a save', !/"yard"\s*:/.test(snap) && !/"yardItem"|"yardTab"|"yardScroll"/.test(snap));
G.yardItem = null; G.closeYard();

console.log('\n4. it has the keyboard');
size(1440, 900);
G.openYard('buy'); H.frame(16);
var rows = Sc.yardRows();
ok('BUY has more rows than one', rows.length > 3, rows.length + ' rows');
H.key('ArrowDown');
ok('Down moves the cursor', G.yard.sel === 1);
H.key('ArrowUp'); H.key('ArrowUp');
ok('Up moves it back and stops at the top', G.yard.sel === 0);
H.key('End'); H.frame(16);
ok('End is the last row', G.yard.sel === Sc.yardRows().length - 1, G.yard.sel + ' of ' + Sc.yardRows().length);
var lay = Sc.yardLayout();
ok('and the list has turned to show it', lay.first <= G.yard.sel && G.yard.sel < lay.first + lay.perPage, 'first ' + lay.first + ', ' + lay.perPage + ' a page');
H.key('ArrowDown');
ok('Down stops at the foot', G.yard.sel === Sc.yardRows().length - 1);
H.key('Home'); H.frame(16);
ok('Home is the first', G.yard.sel === 0 && Sc.yardLayout().first === 0);
H.key('PageDown'); H.frame(16);
ok('PageDown is a page on', G.yard.sel === Math.min(Sc.yardRows().length - 1, lay.perPage), G.yard.sel + ' with ' + lay.perPage + ' a page');
H.key('PageUp'); H.frame(16);
ok('PageUp a page back', G.yard.sel === 0);
G.yard.sel = 2;
H.key('ArrowRight'); H.frame(16);
ok('Right is the next tab, from its top', G.yardTab === 'hull' && G.yard.sel === 0, G.yardTab + ' ' + G.yard.sel);
H.key('ArrowLeft'); H.frame(16);
ok('Left the one before', G.yardTab === 'buy');
H.key('Tab'); H.frame(16);
ok('Tab is the next tab too', G.yardTab === 'hull');
H.key('Tab', true); H.frame(16);
ok('and Shift+Tab the one before', G.yardTab === 'buy');
G.yardTab = 'fit'; H.frame(16); H.key('ArrowLeft'); H.frame(16);
var lastTab = G.yardTab;
H.key('ArrowRight'); H.frame(16);
ok('the tabs go round', lastTab !== 'fit' && G.yardTab === 'fit', lastTab);

/* Enter is a click. An equipment row on BUY opens its card and spends
 * nothing, by either road. */
G.yardTab = 'buy'; H.frame(16);
rows = Sc.yardRows();
var eq = -1;
rows.forEach(function (r, k) {
  var m = /^(.+?) — \d+ cr/.exec(r.label);
  if (eq < 0 && m && !r.disabled) for (var id in Combat.EQUIPMENT) if (Combat.EQUIPMENT[id].name.toUpperCase() === m[1]) eq = k;
});
ok('(BUY has an equipment row that can be opened)', eq >= 0, eq >= 0 ? rows[eq].label : '');
var cr0 = G.ship.credits;
G.yard.sel = eq; G.yard.follow = true; H.frame(16);
H.key('Enter'); H.frame(16);
var byKey = G.yardItem;
ok('Enter on it opens its card and spends nothing', !!byKey && G.ship.credits === cr0, String(byKey));
ok('the card has BUY and CLOSE', G.hotspots.some(function (h) { return /^BUY  —/.test(h.hint || ''); }) && G.hotspots.some(function (h) { return h.hint === 'CLOSE  Esc'; }));
H.key('ArrowDown');
ok('the cursor stays where it is under an open card', G.yard.sel === eq);
H.key('Escape'); H.frame(16);
ok('Esc closes the card first, and the window stays', !G.yardItem && !!G.yard);
var spot = G.hotspots.filter(function (h) { return (h.hint || '').indexOf(rows[eq].label) === 0; })[0];
ok('the row is a hotspot that says the whole of itself', !!spot, spot && spot.hint);
if (spot) click(spot.x + 6, spot.y + 6);
H.frame(16);
ok('a click on the row does what Enter did', G.yardItem === byKey && G.ship.credits === cr0, String(G.yardItem));
/* Enter on the open card is its BUY. */
var hadFit = JSON.stringify(G.ship.fit);
var buyHot = G.hotspots.filter(function (h) { return /^BUY  —/.test(h.hint || ''); })[0];
forget(); H.key('Enter'); H.frame(16);
ok('Enter on the open card presses BUY, or says why it cannot', buyHot ? (JSON.stringify(G.ship.fit) !== hadFit || G.ship.credits < cr0) : (G.msgLog || []).length > 0,
   buyHot ? (cr0 - G.ship.credits) + ' cr spent' : lastSaid());
G.yardItem = null; G.ship.credits = cr0; H.frame(16);
/* Enter on a row that cannot be pressed says the row's own reason. */
rows = Sc.yardRows();
var dead = -1;
rows.forEach(function (r, k) { if (dead < 0 && r.disabled && r.sub) dead = k; });
if (dead < 0) { G.yardTab = 'hull'; H.frame(16); rows = Sc.yardRows(); rows.forEach(function (r, k) { if (dead < 0 && r.disabled && r.sub) dead = k; }); }
ok('(there is a row that cannot be pressed)', dead >= 0, dead >= 0 ? rows[dead].label : '');
G.yard.sel = dead; forget(); H.key('Enter');
ok('Enter on it does nothing but say its reason', (G.msgLog || []).length === 1 && flat(G.msgLog[0].text).indexOf(flat(rows[dead].sub).slice(0, 20)) >= 0, lastSaid());
H.key('Escape');
ok('Esc with no card closes the window', !G.yard);

console.log('\n5. nothing under it listens');
G.panel = 0; H.key('F5'); H.frame(16);
var shipPanel = G.panel;
G.shipTab = 'ordnance'; G.openYard('buy'); H.frame(16);
H.key('F4'); H.key('3');
ok('the F-keys and the number row do not turn the page under it', G.panel === shipPanel && !!G.yard, 'panel ' + G.panel);
var cover0 = G.torpCover; H.key('c');
ok('the ordnance tab under it does not get C', G.torpCover === cover0);
H.key('Tab');
ok('nor does the ship page get Tab', G.shipTab === 'ordnance' && G.yardTab === 'hull', G.shipTab + ' / ' + G.yardTab);
G.yardTab = 'buy'; H.frame(16);
lay = Sc.yardLayout();
var tab0 = G.shipTab, inv0 = G.invSel;
click(3, 3); H.frame(16);
ok('a click outside the window lands on nothing and leaves it up', !!G.yard && G.panel === shipPanel && G.shipTab === tab0);
click(lay.win.x + lay.win.w - 40, lay.win.y + lay.win.h - 4); H.frame(16);
ok('a click on the window\'s own edge is the window\'s', !!G.yard && G.panel === shipPanel && G.invSel === inv0);
var sc0 = G.yardScroll;
ev('wheel', lay.list.x + 30, lay.list.y + 30, { deltaY: 120 }); H.frame(16);
ok('the wheel over the list turns the list', Sc.yardRows().length > lay.perPage ? G.yardScroll > sc0 : G.yardScroll === sc0, sc0 + ' -> ' + G.yardScroll);
var zoom0 = JSON.stringify([G.cam && G.cam.dist, G.fov, G.zoom]);
ev('wheel', 3, 3, { deltaY: 120 });
ok('and the wheel anywhere else is nobody\'s', JSON.stringify([G.cam && G.cam.dist, G.fov, G.zoom]) === zoom0);
var close = G.hotspots.filter(function (h) { return h.hint === 'close the yard'; })[0];
ok('it has a close box', !!close);
if (close) click(close.x + 3, close.y + 3);
ok('which closes it', !G.yard);
G.panel = 0; H.frame(16);
ok('and leaves no wheel region behind in the cockpit', Sc.wheelAt(lay.list.x + 30, lay.list.y + 30, 1) === false);

console.log('\n6. the F5 page, and the roads that used to lead to it');
G.panel = 0; H.key('F5'); G.shipTab = 'status'; H.frame(16); H.frame(16);
ok('F5 at a dock no longer draws the yard', texts(/^(FITTING|BUY|HULLS|CREW|INDUSTRY)$/).length === 0 && texts(/^FLEET$/).length === 1 && !texts(/^(POWER|MASS|SLOTS) [\d.]+ \/ /).length,
   texts(/^(FITTING|BUY|HULLS|CREW|FLEET|INDUSTRY)$/).join(' '));
var door = G.hotspots.filter(function (h) { return /OUTFITTING/.test(h.hint || ''); })[0];
ok('it has a button named for the port', !!door && door.hint.indexOf(role) === 0 && texts(/OUTFITTING/).length === 1, door && door.hint);
ok('which names the key', !!door && /\bB\b/.test(door.hint), door && door.hint);
if (door) click(door.x + 5, door.y + 5);
ok('and opens the window', !!G.yard && G.yard.port === home);
G.closeYard();
G.ship.cargo = {}; Sim.refreshShip(G.ship); H.frame(16);
ok('the button is there with an empty hold as well', G.hotspots.some(function (h) { return /OUTFITTING/.test(h.hint || ''); }) && texts(/^HOLD EMPTY$/).length === 1);
undock(); H.frame(16);
ok('and not in flight', !G.hotspots.some(function (h) { return /OUTFITTING/.test(h.hint || ''); }));
dockAt(home);
/* The concourse counters (walk.js): the yard's and the crew hall's. */
function counter(kind) {
  G.closeYard(); G.panel = 0; G.yardTab = 'fit';
  var walk0 = G.walk;
  G.walk = { near: { kind: kind } };
  try { G.useNear(false); } finally { G.walk = walk0; }
  return G.yard ? G.yardTab : null;
}
ok('the yard counter on the concourse opens the window on HULLS, and no F-page', counter('yard') === 'hull' && G.panel === 0, String(G.yardTab) + ', panel ' + G.panel);
ok('the crew hall\'s opens it on CREW', counter('crew') === 'crew' && G.panel === 0, String(G.yardTab));
G.closeYard();
/* FITTING's own link to the shelf stays inside the window. */
G.openYard('fit'); H.frame(16);
var toBuy = Sc.yardRows().filter(function (r) { return !r.disabled && /BUY/.test(r.label + ' ' + (r.sub || '')); })[0];
if (toBuy) { toBuy.fn(); H.frame(16); }
ok('a FITTING row that sends you to BUY turns the tab and keeps the window', !toBuy || (G.yardTab === 'buy' && !!G.yard), toBuy ? toBuy.label : 'no such row on this ship');
G.closeYard();
var words = ['src/main.js', 'src/start.js', 'src/tutorial.js', 'src/combat.js', 'src/crewstation.js', 'src/screens.js'].map(function (f) {
  return fs.readFileSync(path.join(__dirname, '..', f), 'utf8').split('\n').filter(function (l) {
    /* Words the player reads, not the comments that keep the history. */
    return /['"`]/.test(l) && !/^\s*(\/\*|\*|\/\/)/.test(l) &&
           /F5 for the yard|the yard is F5|yard \(F5\)|on its F5 page|docked \(F5\)|F5 while docked\)|F5, and (on the yard|CREW on)|F5 → the yard|F5, CREW|F5, FLEET\./.test(l);
  }).map(function (l) { return f + ': ' + l.trim().slice(0, 70); });
}).reduce(function (a, b) { return a.concat(b); }, []);
ok('no line the player reads still sends them to F5 for the yard', words.length === 0, words.join(' // '));

console.log('\n7. 13 px rows from one left edge, and the whole of a row on the card');
function rowBoxes() {
  var lay = Sc.yardLayout();
  return (H.textBoxes || []).filter(function (b) { return inside(b, lay.list); });
}
var TABS = ['fit', 'buy', 'hull', 'crew', 'fleet', 'works'];
[[1440, 900], [760, 640]].forEach(function (d) {
  var tag = d.join('x');
  size(d[0], d[1]);
  dockAt(shipyard || home);
  var tabs = TABS.concat(shipyard ? ['modules'] : []);
  tabs.forEach(function (tab) {
    G.closeYard(); G.openYard(tab); H.frame(16); H.frame(16);
    var lay = Sc.yardLayout(), bs = rowBoxes(), rows = Sc.yardRows();
    var shown = rows.slice(lay.first, lay.first + lay.perPage);
    var labels = bs.filter(function (b) { return shown.some(function (r) { return b.s === r.label || (/…$/.test(b.s) && r.label.indexOf(b.s.slice(0, -1)) === 0); }); });
    var lefts = {}; labels.forEach(function (b) { lefts[Math.round(b.x0)] = 1; });
    ok(tag + ' ' + tab + ': it is on the tab asked for', G.yardTab === tab, G.yardTab);
    ok(tag + ' ' + tab + ': every row on the page is drawn, in 13 px type', labels.length >= shown.length && bs.length > 0 && bs.every(function (b) { return b.px === 13; }),
       labels.length + ' labels for ' + shown.length + ' rows; sizes ' + Object.keys(bs.reduce(function (m, b) { m[b.px] = 1; return m; }, {})).join(','));
    ok(tag + ' ' + tab + ': labels start at one left edge', Object.keys(lefts).length === 1, Object.keys(lefts).join(','));
    var subs = bs.filter(function (b) { return labels.indexOf(b) < 0; }), sl = {};
    subs.forEach(function (b) { sl[Math.round(b.x0)] = 1; });
    ok(tag + ' ' + tab + ': and their figures at another', Object.keys(sl).length <= 1 && (!subs.length || +Object.keys(sl)[0] > +Object.keys(lefts)[0]), Object.keys(sl).join(','));
    ok(tag + ' ' + tab + ': the window and its card are on the screen', lay.win.x >= 0 && lay.win.y >= 0 && lay.win.x + lay.win.w <= d[0] && lay.win.y + lay.win.h <= d[1] &&
       lay.card.x >= 0 && lay.card.y >= 0 && lay.card.x + lay.card.w <= d[0] && lay.card.y + lay.card.h <= d[1], JSON.stringify(lay.card));
    /* Walk the cursor down every row: whatever the list cut, the card has. */
    var lost = [], cutSeen = 0, small = 0;
    for (var k = 0; k < rows.length; k++) {
      G.yard.sel = k; G.yard.follow = true; H.frame(16);
      var L = Sc.yardLayout(), r = Sc.yardRows()[k];
      if (!r) break;
      var cardBoxes = (H.textBoxes || []).filter(function (b) { return inside(b, L.card); });
      var cardText = flat(cardBoxes.map(function (b) { return b.s; }).join(' '));
      if (cardBoxes.some(function (b) { return b.px < 12; })) small++;
      var want = [flat(r.label)].concat(r.sub ? String(r.sub).split(/\s+·\s+/).map(flat) : []).filter(Boolean);
      var miss = want.filter(function (piece) { return cardText.indexOf(piece) < 0; });
      if (L.cardScrolls) miss = cardText.indexOf(want[0].split(' ')[0]) < 0 ? [want[0]] : [];
      if (miss.length) lost.push(r.label.trim().slice(0, 24) + ' [' + miss[0].slice(0, 30) + ']');
      if ((H.textBoxes || []).some(function (b) { return inside(b, L.list) && /…$/.test(b.s); })) cutSeen++;
    }
    ok(tag + ' ' + tab + ': the card says the whole of every row, cursor on it', lost.length === 0, rows.length + ' rows' + (lost.length ? ', lost: ' + lost.slice(0, 3).join(' // ') : ''));
    ok(tag + ' ' + tab + ': in type no smaller than 12 px', small === 0, small + ' rows with smaller type');
    if (d[0] === 760 && tab === 'buy') ok(tag + ' ' + tab + ': (the list does cut rows here, so the card is carrying something)', cutSeen > 0, cutSeen + ' frames with a cut row');
  });
  var L2 = Sc.yardLayout();
  if (d[0] === 1440) ok(tag + ': the card stands beside the window', L2.cardSide === true && L2.card.x >= L2.win.x + L2.win.w, JSON.stringify(L2.card));
  else ok(tag + ': too narrow for that, the card lies inside the window', L2.cardSide === false && L2.card.x >= L2.win.x && L2.card.x + L2.card.w <= L2.win.x + L2.win.w &&
          L2.card.y >= L2.win.y && L2.card.y + L2.card.h <= L2.win.y + L2.win.h, JSON.stringify(L2.card) + ' in ' + JSON.stringify(L2.win));
});
/* The picture: an item with a model has it on the card. */
size(1440, 900); G.closeYard(); G.openYard('buy'); H.frame(16);
var iconRow = -1; Sc.yardRows().forEach(function (r, k) { if (iconRow < 0 && r.icon && global.Render.itemKey && global.Render.itemKey(r.icon)) iconRow = k; });
if (iconRow >= 0) {
  G.yard.sel = iconRow; G.yard.follow = true; H.frame(16);
  ok('a row with a model has its picture on the card', Sc.yardLayout().cardPicture === true);
} else ok('(no item models in this build: the card is words alone)', true);
G.yard.sel = 0; H.frame(16);
/* The pointer moves the cursor when it moves, and not when it rests. */
G.closeYard(); G.openYard('buy'); H.frame(16);
lay = Sc.yardLayout();

ev("mousemove", lay.list.x + 40, lay.list.y + lay.pitch * 2 + 5); H.frame(16);
ok('the pointer over a row puts the cursor on it', G.yard.sel === lay.first + 2, String(G.yard.sel));
H.key('ArrowDown'); H.frame(16); H.frame(16);
ok('and at rest it does not take the cursor back from the keys', G.yard.sel === lay.first + 3, String(G.yard.sel));

G.closeYard();

/* Last, because it throws the world away: a new career. */
dockAt(home); G.openYard();
G.newGame('kawartha');
ok('a new career clears it', !G.yard);

/* THE INSTRUCTOR'S STRIP. A new career has lessons on, and with the window
 * up his card folds to a strip across the top of the screen, as it does
 * over the market. In a small window the yard's title was drawn under it.
 * Docked, as a new career starts. */
console.log('\n8. under the instructor\'s strip');
G.title = null; G.menu = null; G.paused = false; H.frame(16);
ok('(the new career is docked, with its lessons on)', !!G.ship.docked && !!G.tutorial, String(G.ship.docked));
[[1440, 900], [760, 640]].forEach(function (d) {
  size(d[0], d[1]);
  G.closeYard(); var r = G.openYard('buy'); H.frame(16); H.frame(16);
  var strip = (H.textBoxes || []).filter(function (b) { return /^HALLOWAY /.test(b.s); })[0];
  var L = Sc.yardLayout();
  ok(d.join('x') + ': the window is up and his strip is over it', r.ok && !!G.yard && !!strip, JSON.stringify(r));
  ok(d.join('x') + ': the window starts below the strip, and still ends above the icon bar', !!strip && L.win.y >= 45 && L.win.y >= strip.y1 && L.win.y + L.win.h <= d[1] - 40,
     JSON.stringify(L.win) + ' strip to ' + (strip && strip.y1));
  var inWin = (H.textBoxes || []).filter(function (b) { return b.y0 >= L.win.y - 0.5 && b.y1 <= L.win.y + L.win.h + 0.5 && b.x0 >= L.win.x - 0.5; });
  var under = (H.textBoxes || []).filter(function (b) { return b.y1 <= L.win.y && b.y0 < 48 && /OUTFITTING|^[\d,]+ cr$/.test(b.s); });
  ok(d.join('x') + ': and none of its title is left under him', inWin.some(function (b) { return /OUTFITTING/.test(b.s); }) && under.length === 0, under.map(function (b) { return b.s; }).join(' | '));
  ok(d.join('x') + ': the list still has room for rows', L.perPage >= 4, String(L.perPage));
});
G.closeYard();

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
