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
 *
 * And what the review of 2026-12-31 found by pressing keys at it (sections
 * 9 to 13): the ship designer opens with the window put away; the cursor
 * is a row and not a number, and Enter presses only a row the player
 * chose; what the yard says is drawn in the window, where it can be read;
 * no text of the window's leaves the window; and the window is drawn on
 * foot, where the counters open it.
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
/* The window's own text is marked (zone 'yard'), so a check can ask where
 * the WINDOW printed and not where the page behind it did. main.js calls
 * it through global.Screens at the call, so standing round it works. */
var yardDraw0 = Sc.drawYardWindow, yardDraws = 0;
Sc.drawYardWindow = function () { yardDraws++; H.zone = 'yard'; try { return yardDraw0.apply(this, arguments); } finally { H.zone = null; } };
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
/* (2027-01-01: the bribe was row 0 here. It is at the foot now, so the
 * list begins with the STORES heading and the first row is under it.) */
var top4 = 0; while (rows[top4].head) top4++;
function rowOn(n) { var rr = Sc.yardRows(); while (rr[n] && rr[n].head) n++; return n; }
ok('the cursor opens on the first row that is not a heading', G.yard.sel === top4, String(top4));
H.key('ArrowDown');
ok('Down moves the cursor', G.yard.sel === rowOn(top4 + 1) && G.yard.sel > top4);
H.key('ArrowUp'); H.key('ArrowUp');
ok('Up moves it back and stops at the top', G.yard.sel === top4);
H.key('End'); H.frame(16);
ok('End is the last row', G.yard.sel === Sc.yardRows().length - 1, G.yard.sel + ' of ' + Sc.yardRows().length);
var lay = Sc.yardLayout();
ok('and the list has turned to show it', lay.first <= G.yard.sel && G.yard.sel < lay.first + lay.perPage, 'first ' + lay.first + ', ' + lay.perPage + ' a page');
H.key('ArrowDown');
ok('Down stops at the foot', G.yard.sel === Sc.yardRows().length - 1);
H.key('Home'); H.frame(16);
ok('Home is the first', G.yard.sel === top4 && Sc.yardLayout().first === 0);
H.key('PageDown'); H.frame(16);
ok('PageDown is a page on', G.yard.sel === Math.min(Sc.yardRows().length - 1, rowOn(top4 + lay.perPage)), G.yard.sel + ' with ' + lay.perPage + ' a page');
H.key('PageUp'); H.frame(16);
ok('PageUp a page back', G.yard.sel === top4);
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
G.shipTab = 'weapons'; G.openYard('buy'); H.frame(16);
H.key('F4'); H.key('3');
ok('the F-keys and the number row do not turn the page under it', G.panel === shipPanel && !!G.yard, 'panel ' + G.panel);
var cover0 = G.torpCover; H.key('c');
ok('the weapons tab under it does not get C', G.torpCover === cover0);
H.key('Tab');
ok('nor does the ship page get Tab', G.shipTab === 'weapons' && G.yardTab === 'hull', G.shipTab + ' / ' + G.yardTab);
G.yardTab = 'buy'; H.frame(16);
lay = Sc.yardLayout();
var tab0 = G.shipTab, inv0 = G.invSel;
/* A CLICK OUTSIDE THE WINDOW (rewritten 2026-12-31, the review). This
 * clicked (3, 3), where the F5 page has no hotspot: it passed with the
 * whole-screen catcher taken out of drawYardWindow, and with it out 17 of
 * the page's 19 hotspots outside the window acted (tabs turned, the icon
 * bar changed the page). So: every hotspot the page and the icon bar have
 * with the window shut, that lies clear of the window and its card and on
 * the screen, is clicked with the window up, and nothing may change. */
function underState() { return JSON.stringify([G.panel, G.shipTab, !!G.yard, G.yardTab, !!G.showHelp, !!G.showCatalogue, !!G.menu, !!G.market, !!G.analyser, G.invSel, G.viewMode]); }
[[1440, 900], [760, 640]].forEach(function (d) {
  G.closeYard(); size(d[0], d[1]); G.panel = shipPanel; G.shipTab = 'status'; H.frame(16); H.frame(16);
  var pageHots = G.hotspots.map(function (h) { return { x: h.x, y: h.y, w: h.w, h: h.h, hint: h.hint }; });
  /* (They are live with the window shut: the premise of the check.) */
  var live = 0;
  pageHots.forEach(function (h) {
    var cx = h.x + h.w / 2, cy = h.y + h.h / 2;
    if (cx < 0 || cx >= d[0] || cy < 0 || cy >= d[1] || !h.hint || /OUTFITTING/.test(h.hint)) return;
    var b = underState(); click(cx, cy); H.frame(16);
    if (underState() !== b) live++;
    G.menu = null; G.market = null; G.analyser = null; G.showHelp = false; G.showCatalogue = false; G.closeYard(); G.panel = shipPanel; G.shipTab = 'status'; H.frame(16);
  });
  G.openYard('buy'); H.frame(16); H.frame(16);
  var L = Sc.yardLayout();
  function inRect(px, py, r) { return px >= r.x && px <= r.x + r.w && py >= r.y && py <= r.y + r.h; }
  var outside = pageHots.filter(function (h) {
    var cx = h.x + h.w / 2, cy = h.y + h.h / 2;
    return cx >= 0 && cx < d[0] && cy >= 0 && cy < d[1] && !inRect(cx, cy, L.win) && !inRect(cx, cy, L.card);
  });
  var acted = [];
  outside.forEach(function (h) {
    var b = underState(); click(h.x + h.w / 2, h.y + h.h / 2); H.frame(16);
    if (underState() !== b) {
      acted.push(String(h.hint));
      G.menu = null; G.market = null; G.analyser = null; G.showHelp = false; G.showCatalogue = false; G.panel = shipPanel; G.shipTab = 'status';
      if (!G.yard) G.openYard('buy');
      H.frame(16);
    }
  });
  ok(d.join('x') + ': (the page under it has hotspots clear of the window, live when it is shut)', outside.length >= 5 && live >= 3, outside.length + ' clear of it, ' + live + ' that act with it shut');
  ok(d.join('x') + ': a click on any of them with the window up does nothing and leaves it up', acted.length === 0 && !!G.yard, acted.length + ' acted: ' + acted.slice(0, 4).join(' / '));
});
size(1440, 900); G.closeYard(); G.panel = shipPanel; G.shipTab = 'weapons'; G.openYard('buy'); H.frame(16); H.frame(16);
lay = Sc.yardLayout(); tab0 = G.shipTab; inv0 = G.invSel;
click(lay.win.x + lay.win.w - 40, lay.win.y + lay.win.h - 4); H.frame(16);
ok('a click on the window\'s own edge is the window\'s', !!G.yard && G.panel === shipPanel && G.invSel === inv0);
var sc0 = G.yardScroll;
ev('wheel', lay.list.x + 30, lay.list.y + 30, { deltaY: 120 }); H.frame(16);
ok('the wheel over the list turns the list', Sc.yardRows().length > lay.perPage ? G.yardScroll > sc0 : G.yardScroll === sc0, sc0 + ' -> ' + G.yardScroll);
/* THE WHEEL ANYWHERE ELSE (rewritten 2026-12-31, the review). This read
 * G.cam.dist, G.fov and G.zoom, and the wheel changes none of the three
 * from the seat: it passed with the wheel let through to the camera. The
 * view is whatever the wheel moves with the window shut, found by rolling
 * it there first. */
function view() { return JSON.stringify([G.cam, G.cockpitFov, G.fov, G.zoom]); }
var hadYard = { tab: G.yardTab, scroll: G.yardScroll };
G.closeYard(); H.frame(16);
var v0 = view(); ev('wheel', 3, 3, { deltaY: 240 }); var wheelMoves = view() !== v0;
ev('wheel', 3, 3, { deltaY: -240 });
G.openYard(hadYard.tab); H.frame(16); G.yardScroll = hadYard.scroll; H.frame(16);
ok('(with the window shut the wheel there zooms the view)', wheelMoves);
var zoom0 = view();
ev('wheel', 3, 3, { deltaY: 240 });
ok('and the wheel anywhere else is nobody\'s: the view behind does not zoom', view() === zoom0);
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
    /* (2027-01-01: the BUY list has headings. A heading is not a row: it
     * is printed at an edge of its own, has nothing to say on the card and
     * cannot hold the cursor, so it is left out of these three. Its own
     * rules are test/yardshelf.test.js's.) */
    var shown = rows.slice(lay.first, lay.first + lay.perPage).filter(function (r) { return !r.head; });
    var heads = rows.filter(function (r) { return r.head; }).map(function (r) { return r.label; });
    bs = bs.filter(function (b) { return heads.indexOf(b.s) < 0; });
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
      if (r.head) continue;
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

/* (2027-01-01: onto the second ROW showing, and Down to the next ROW; a
 * heading may lie between, and the cursor does not stand on one.) */
var showing = []; Sc.yardRows().forEach(function (r, k) { if (!r.head && k >= lay.first && k < lay.first + lay.perPage) showing.push(k); });
ev("mousemove", lay.list.x + 40, lay.list.y + lay.pitch * (showing[1] - lay.first) + 5); H.frame(16);
ok('the pointer over a row puts the cursor on it', G.yard.sel === showing[1], String(G.yard.sel));
H.key('ArrowDown'); H.frame(16); H.frame(16);
ok('and at rest it does not take the cursor back from the keys', G.yard.sel === showing[2], String(G.yard.sel));

G.closeYard();

console.log('\n9. the ship designer opens with the window put away');
/* The review, 2026-12-31: DESIGN YOUR OWN opened the designer and left
 * G.yard set. main.js's pointer-move branch for the window returned before
 * the designer heard the pointer, so a drag panned nothing and no piece
 * could be moved; and 'Walk it' from the board walked the plan under a
 * yard window that took every key. */
if (shipyard && global.YardDesign && global.Designer) {
  size(1440, 900); dockAt(shipyard); G.closeYard(); G.openYard('hull'); H.frame(16); H.frame(16);
  var dz = -1; Sc.yardRows().forEach(function (r, k) { if (dz < 0 && /^DESIGN YOUR OWN/.test(r.label)) dz = k; });
  ok('(HULLS at a shipyard has DESIGN YOUR OWN, and it can be pressed)', dz >= 0 && !Sc.yardRows()[dz].disabled, dz >= 0 ? Sc.yardRows()[dz].label + ' | ' + Sc.yardRows()[dz].sub : 'no such row');
  G.yard.sel = dz; G.yard.follow = true; H.frame(16);
  /* It is the tab's first row since the bribe went to the foot
   * (2027-01-01), and the cursor was already resting there, not chosen:
   * an arrow off it and back is the choosing. */
  H.key('ArrowDown'); H.key('ArrowUp'); H.frame(16);
  ok('(the cursor is on it, chosen)', G.yard.sel === dz && G.yard.armed === true);
  H.key('Enter'); H.frame(16);
  ok('Enter on it opens the designer', !!G.designer);
  ok('and the yard\'s window is put away', !G.yard);
  if (G.designer) {
    var dd = G.designer; dd.page = null; dd.ask = null; H.frame(16);
    var cam0 = JSON.stringify([dd.cam.x, dd.cam.z]);
    ev('mousedown', 800, 450, { button: 2, buttons: 2 }); ev('mousemove', 700, 380, { button: 2, buttons: 2 });
    var cam1 = JSON.stringify([dd.cam.x, dd.cam.z]);
    ev('mouseup', 700, 380, { button: 2 }); H.frame(16);
    ok('the designer hears the pointer: a right-drag pans the drawing', cam1 !== cam0, cam0 + ' -> ' + cam1);
    /* Any other road to the board: a window set behind it does not stay. */
    G.yard = { port: shipyard, sel: 0, tab: 'hull' };
    ev('mousemove', 690, 370, { buttons: 0 });
    ok('a window found behind the designer is put away by the next pointer move, not obeyed', !G.yard);
    G.yard = { port: shipyard, sel: 0, tab: 'hull' };
    H.key('ArrowDown');
    ok('or by the next key', !G.yard);
    global.Designer.close(G); G.walk = null; H.frame(16);
  }
  G.closeYard();
} else ok('(no shipyard or no designer in this build)', true);

console.log('\n10. the cursor is a row, and Enter presses only a row you chose');
/* The review, 2026-12-31. Row 0 on every tab is a one-press spend (REPAIR
 * HULL, PAY OFF BOUNTY, BRIBE THE HARBOURMASTER) and the window opened
 * with the cursor on it: B then Enter from the docked cockpit paid the
 * bribe. (Since 2027-01-01 only the repair is at the top; the other two
 * are last.) And the cursor was an index: a press that changed the list left
 * it on whatever slid under, live. */
size(1440, 900); dockAt(home); G.closeYard(); G.panel = 0; H.frame(16);
G.ship.credits = 500000; G.ship.hullHp = G.ship.hullMax - 10;
forget(); H.key('b'); H.frame(16);
var first = Sc.yardRows()[G.yard.sel];
ok('(a hurt hull: the window opens with the cursor on REPAIR HULL, which can be pressed)', G.yard.sel === 0 && /^REPAIR HULL/.test(first.label) && !first.disabled, first.label);
var purse = G.ship.credits, hp = G.ship.hullHp;
H.key('Enter'); H.frame(16);
ok('B then Enter spends nothing and repairs nothing', G.ship.credits === purse && G.ship.hullHp === hp, (purse - G.ship.credits) + ' cr spent');
ok('it says which row the cursor is on, and that Enter again chooses it', said(/REPAIR HULL/) && said(/Enter again/), lastSaid());
forget(); H.key('Enter'); H.frame(16);
ok('the second Enter is the press: the hull is repaired and paid for', G.ship.hullHp === G.ship.hullMax && G.ship.credits < purse && said(/Hull repaired/), lastSaid());
var under = Sc.yardRows()[G.yard.sel];
ok('(REPAIR HULL has left the list, and another live row stands where the cursor is)', !!under && !/^REPAIR HULL/.test(under.label), under && under.label);
purse = G.ship.credits; forget();
H.key('Enter'); H.frame(16);
ok('Enter again does not press the row that slid under the cursor', G.ship.credits === purse, (purse - G.ship.credits) + ' cr spent on ' + (under && under.label));
ok('it says where the cursor now is instead', !!under && (under.disabled || (said(/Enter again/) && flat(lastSaid()).indexOf(flat(under.label)) >= 0)), lastSaid());
G.closeYard();
/* An arrow is a choosing. */
G.ship.hullHp = G.ship.hullMax - 10; purse = G.ship.credits;
H.key('b'); H.frame(16); H.key('ArrowDown'); H.key('ArrowUp'); forget(); H.key('Enter'); H.frame(16);
ok('a row the arrows put the cursor on is pressed by the first Enter', G.ship.hullHp === G.ship.hullMax && G.ship.credits < purse, lastSaid());
G.closeYard();
/* A turned tab is not. */
G.ship.hullHp = G.ship.hullMax - 10; purse = G.ship.credits;
G.openYard('fit'); H.frame(16); H.key('ArrowDown'); H.key('ArrowRight'); H.frame(16);
forget(); H.key('Enter'); H.frame(16);
ok('the top of a tab just turned to is not chosen: Enter spends nothing', G.yardTab === 'buy' && G.yard.sel === 0 && G.ship.credits === purse && G.ship.hullHp < G.ship.hullMax && said(/Enter again/), G.yardTab + ' // ' + lastSaid());
G.ship.hullHp = G.ship.hullMax; G.closeYard();
/* The pointer moving onto a row chooses it, and a click acts at once. */
G.openYard('buy'); H.frame(16); H.frame(16);
rows = Sc.yardRows(); eq = -1;
rows.forEach(function (r, k) {
  var m = /^(.+?) — \d+ cr/.exec(r.label);
  if (eq < 0 && m && !r.disabled) for (var id in Combat.EQUIPMENT) if (Combat.EQUIPMENT[id].name.toUpperCase() === m[1]) eq = k;
});
/* (2027-01-01: Down until the cursor is on it, not `eq` presses: the
 * headings above it are stepped over, so the presses are fewer.) */
H.key('Home'); for (var dn = 0; dn < eq && G.yard.sel < eq; dn++) H.key('ArrowDown');
H.frame(16);
var chosen = Sc.yardRows()[G.yard.sel].label;
ok('(the arrows have the cursor on an equipment row)', eq > 0 && G.yard.sel === eq, chosen);
/* A ROW ADDED ABOVE IT: the cursor goes with its row. */
G.ship.hullHp = G.ship.hullMax - 10; H.frame(16);
ok('a row added above the cursor moves the cursor with its row', G.yard.sel === eq + 1 && Sc.yardRows()[G.yard.sel].label === chosen, G.yard.sel + ': ' + Sc.yardRows()[G.yard.sel].label);
purse = G.ship.credits; H.key('Enter'); H.frame(16);
ok('and it is still the row chosen: Enter opens its card, and the hull is not repaired by it', !!G.yardItem && G.ship.hullHp < G.ship.hullMax && G.ship.credits === purse, String(G.yardItem));
G.yardItem = null; G.ship.hullHp = G.ship.hullMax; H.frame(16);
ok('taken away again, the cursor comes back with its row', G.yard.sel === eq && Sc.yardRows()[G.yard.sel].label === chosen, String(G.yard.sel));
/* A click on a row acts at once, as it always did. */
var spot2 = G.hotspots.filter(function (h) { return (h.hint || '').indexOf(chosen) === 0; })[0];
G.closeYard(); G.openYard('buy'); H.frame(16); G.yardScroll = Math.max(0, eq - 2); H.frame(16); H.frame(16);
spot2 = G.hotspots.filter(function (h) { return (h.hint || '').indexOf(chosen) === 0; })[0];
if (spot2) click(spot2.x + 6, spot2.y + 6);
H.frame(16);
ok('a click on a row still acts at once, on a window just opened', !!spot2 && !!G.yardItem, String(G.yardItem));
G.yardItem = null; G.closeYard();
/* THE TWINS: the same label on two rows, and the first one's press takes
 * its rows away so the second slides into its place. Two fleet ships each
 * have SELL rows; here it is made with the least machinery, two hands for
 * hire, by standing a list of rows under the window's own cursor code. */
(function () {
  G.openYard('fit'); H.frame(16);
  var real = Sc.yardRows, pressed = [];
  ok('the window hands out its cursor rule for a list', typeof Sc.yardHoldCursor === 'function');
  if (typeof Sc.yardHoldCursor !== 'function') { G.closeYard(); return; }
  function mk(names) { return names.map(function (nm) { return { label: nm, sub: '', disabled: false, fn: function () { pressed.push(nm); } }; }); }
  var yd = { sel: 0, tab: G.yardTab };
  var a = mk(['ALDER', '   SELL HER', '   HER RUNS', 'BIRCH', '   SELL HER', '   HER RUNS']);
  Sc.yardHoldCursor(yd, a);
  ok('a list just met: the cursor rests at the top, not chosen', yd.sel === 0 && yd.armed === false);
  yd.sel = 1; Sc.yardHoldCursor(yd, a);
  ok('put on the first SELL HER, it is chosen', yd.sel === 1 && yd.armed === true);
  var b = mk(['BIRCH', '   SELL HER', '   HER RUNS']);
  Sc.yardHoldCursor(yd, b);
  ok('the first ship gone and her twin\'s SELL HER under the cursor: the same words, and NOT chosen', yd.sel === 1 && yd.armed === false, 'sel ' + yd.sel + ', armed ' + yd.armed);
  /* One of its kind is followed; the last row gone is a rest on the new last row. */
  yd.sel = 3; Sc.yardHoldCursor(yd, a);
  Sc.yardHoldCursor(yd, mk(['NEW ROW', 'ANOTHER', 'ALDER', '   SELL HER', '   HER RUNS', 'BIRCH', '   SELL HER', '   HER RUNS']));
  ok('a row that is the only one of its name is followed to its new place, still chosen', yd.sel === 5 && yd.armed === true, 'sel ' + yd.sel);
  yd.sel = 7; Sc.yardHoldCursor(yd, mk(['NEW ROW', 'ANOTHER', 'ALDER', '   SELL HER', '   HER RUNS', 'BIRCH', '   SELL HER', '   HER RUNS']));
  Sc.yardHoldCursor(yd, mk(['ALDER', '   ■ STAND HER DOWN']));
  ok('a list folded under the cursor leaves it on the last row, not chosen', yd.sel === 1 && yd.armed === false, 'sel ' + yd.sel + ', armed ' + yd.armed);
  /* Figures alone changing is the same row. */
  var c1 = mk(['TOP', 'MISSILE — 40 cr  (3 aboard)']), c2 = mk(['TOP', 'MISSILE — 40 cr  (4 aboard)']);
  yd.sel = 0; Sc.yardHoldCursor(yd, c1); yd.sel = 1; Sc.yardHoldCursor(yd, c1); Sc.yardHoldCursor(yd, c2);
  ok('a label whose figures alone changed, in a list the same length, is the same row', yd.sel === 1 && yd.armed === true);
  G.closeYard();
})();
/* THE PORT'S BUSINESS IS UNDER THE SHIP'S (2027-01-01, fewer screens). PAY
 * OFF BOUNTY and BRIBE THE HARBOURMASTER stood above the fittings, so the
 * window's cursor rested on a bribe whenever the hull was whole. */
(function () {
  var wantedWas = G.wanted, shiftWas = G.corruptionShift;
  size(1440, 900); dockAt(home); G.ship.credits = 500000;
  G.wanted = {}; G.wanted[home.faction] = 900; G.corruptionShift = {};
  var BUSINESS = /^(PAY OFF BOUNTY|BRIBE THE HARBOURMASTER)/;
  [false, true].forEach(function (hurt) {
    G.ship.hullHp = G.ship.hullMax - (hurt ? 10 : 0);
    ['fit', 'buy', 'hull', 'crew', 'fleet', 'works'].forEach(function (t) {
      G.closeYard(); G.openYard(t); H.frame(16); H.frame(16);
      var rr = Sc.yardRows(), tag = t + (hurt ? ', hurt' : ''), at = [], head = -1, rep = -1;
      rr.forEach(function (r, k) { if (BUSINESS.test(r.label)) at.push(k); if (r.head && r.label === 'DOCKSIDE') head = k; if (/^REPAIR HULL/.test(r.label)) rep = k; });
      ok(tag + ': bounty and bribe are both there, last, under DOCKSIDE', at.length === 2 && at[1] === rr.length - 1 && at[0] === rr.length - 2 && head === rr.length - 3, at.join() + ' of ' + rr.length + ', heading ' + head);
      ok(tag + ': ' + (hurt ? 'repair is first, and the cursor on it' : 'no repair to pay for'), hurt ? rep === 0 && G.yard.sel === 0 : rep === -1);
      var on = rr[G.yard.sel];
      /* (A tab with no rows of its own has nowhere else for it to stand.) */
      if (head > 0) ok(tag + ': the cursor opens on neither', !!on && !BUSINESS.test(on.label) && !on.head && !G.yard.armed, on && on.label);
    });
  });
  G.ship.hullHp = G.ship.hullMax; G.closeYard(); G.openYard('fit'); H.frame(16);
  var s0 = Sc.yardRows()[0];
  ok('a whole ship: FITTING opens on her own first slot', /^HARDPOINT 1/.test(s0.label.trim()) && G.yard.sel === 0, s0.label);
  /* One press still does not pay it, wherever the cursor was left. */
  H.key('End'); H.frame(16); var last = Sc.yardRows()[G.yard.sel].label;
  ok('End reaches the bribe', /^BRIBE/.test(last), last);
  G.closeYard(); var purse = G.ship.credits; G.openYard('fit'); H.frame(16); H.key('Enter'); H.frame(16);
  ok('opened again the cursor is back at the top, and Enter pays nothing', G.ship.credits === purse && G.yard.sel === 0);
  G.closeYard(); G.wanted = wantedWas; G.corruptionShift = shiftWas; H.frame(16);
})();

console.log('\n11. what the yard says is drawn in the window');
/* The review, 2026-12-31: every say() the yard makes was printed by the
 * HUD above the deck and then painted over by the window, at every size.
 * The refusals were being given to nobody. They are drawn inside the
 * window now (Sc.yardLayout().say is where), whole. */
function sayShown(msg) {
  var L = Sc.yardLayout();
  if (!L || !L.say) return { ok: false, why: 'no band' };
  var bs = (H.textBoxes || []).filter(function (b) { return b.zone === 'yard' && inside(b, L.say); });
  var got = flat(bs.map(function (b) { return b.s; }).join(' '));
  var inWin = L.say.x >= L.win.x && L.say.x + L.say.w <= L.win.x + L.win.w && L.say.y >= L.win.y && L.say.y + L.say.h <= L.win.y + L.win.h;
  var rowsUnder = (H.textBoxes || []).filter(function (b) { return b.zone === 'yard' && bs.indexOf(b) < 0 && b.x0 < L.say.x + L.say.w && b.x1 > L.say.x && b.y0 < L.say.y + L.say.h && b.y1 > L.say.y; });
  return { ok: got === flat(msg) && bs.every(function (b) { return b.px >= 12; }), got: got, inWin: inWin, under: rowsUnder.length, band: L.say, L: L };
}
[[1440, 900], [1280, 720], [1024, 768], [760, 640]].forEach(function (d) {
  ['the cockpit', 'F5'].forEach(function (behind) {
    var tag = d.join('x') + ' over ' + behind;
    size(d[0], d[1]); dockAt(home); G.closeYard(); G.panel = 0; if (behind === 'F5') H.key('F5');
    G.ship.credits = 500000; G.message = null;
    G.openYard('buy'); H.frame(16); H.frame(16);
    ok(tag + ': (nothing said, no band, and the list has its whole room)', Sc.yardLayout().say === null);
    var per0 = Sc.yardLayout().perPage;
    var rr = Sc.yardRows(), deadRow = -1; rr.forEach(function (r, k) { if (deadRow < 0 && r.disabled && r.sub) deadRow = k; });
    G.yard.sel = deadRow; G.yard.follow = true; H.frame(16); forget(); H.key('Enter'); H.frame(16);
    var msg = ((G.msgLog || [])[0] || {}).text || '';
    var sh = sayShown(msg);
    ok(tag + ': Enter on a row that cannot be pressed: its reason is on the screen, whole, in the window', deadRow >= 0 && !!msg && sh.ok && sh.inWin, '"' + msg.slice(0, 40) + '" drawn as "' + String(sh.got).slice(0, 40) + '" ' + JSON.stringify(sh.band));
    ok(tag + ': no row is printed under it, and the cursor\'s row is still on the page', sh.ok && sh.under === 0 && sh.L.first <= G.yard.sel && G.yard.sel < sh.L.first + sh.L.perPage && sh.L.perPage < per0, sh.under + ' under; rows ' + sh.L.first + '+' + sh.L.perPage + ' of ' + per0 + ', cursor ' + G.yard.sel);
    ok(tag + ': and it is printed once, not under the window as well', (H.textBoxes || []).filter(function (b) { return b.zone !== 'yard' && msg && b.s.indexOf(msg.slice(0, 12)) === 0; }).length === 0);
    /* The longest thing it says: a dark port's reason. */
    home.dark = true; G.closeYard(); forget(); G.openYard('buy'); H.frame(16); H.frame(16);
    var dmsg = ((G.msgLog || [])[0] || {}).text || '';
    var ds = sayShown(dmsg);
    ok(tag + ': a dark port\'s reason, said as it opens, is on the screen whole', /DARK/.test(dmsg) && ds.ok && ds.inWin && ds.under === 0, '"' + String(ds.got).slice(0, 60) + '" ' + JSON.stringify(ds.band));
    home.dark = false; G.closeYard(); G.message = null;
    /* From an open card. */
    G.openYard('buy'); H.frame(16); H.frame(16);
    var it = null; Sc.yardRows().forEach(function (r) { var m = /^eq_(.+)$/.exec(r.icon || ''); if (!it && m && Combat.EQUIPMENT[m[1]]) it = m[1]; });
    G.ship.credits = 0; G.yardItem = it; H.frame(16); H.frame(16); forget(); H.key('Enter'); H.frame(16);
    var cmsg = ((G.msgLog || [])[0] || {}).text || '';
    var L3 = Sc.yardLayout();
    var cb = L3.say ? (H.textBoxes || []).filter(function (b) { return b.zone === 'yard' && inside(b, L3.say); }) : [];
    var clear = !!L3.say && !!L3.over && (L3.say.y >= L3.over.y + L3.over.h || L3.say.y + L3.say.h <= L3.over.y || L3.say.x >= L3.over.x + L3.over.w || L3.say.x + L3.say.w <= L3.over.x);
    ok(tag + ': with an item card up, what Enter says is on the screen whole, clear of the card and the icon bar', !!it && !!cmsg && flat(cb.map(function (b) { return b.s; }).join(' ')) === flat(cmsg) && clear &&
       L3.say.y >= 0 && L3.say.y + L3.say.h <= d[1] - 40 && L3.say.x >= 0 && L3.say.x + L3.say.w <= d[0], '"' + cmsg.slice(0, 50) + '" ' + JSON.stringify(L3.say) + ' card ' + JSON.stringify(L3.over));
    G.yardItem = null; G.ship.credits = 500000; G.closeYard(); G.message = null; G.panel = 0;
  });
});

console.log('\n12. none of the window\'s text leaves the window');
/* The review, 2026-12-31: the window's and the card's RECTANGLES were held
 * to the screen and its texts to each other, and nothing asked whether a
 * text was inside its window. Seven tabs at a fixed 112 px (784 px in a
 * 736 px window on a 760 px screen) left this file and textoverlap green.
 * Every piece the window prints, with the cursor on every row of every
 * tab, lies in the window or in its card. */
[[1440, 900], [760, 640]].forEach(function (d) {
  size(d[0], d[1]); dockAt(shipyard || home); G.message = null;
  TABS.concat(shipyard ? ['modules'] : []).forEach(function (tab) {
    G.closeYard(); G.openYard(tab); H.frame(16); H.frame(16);
    var n = Sc.yardRows().length, out = [], seen = 0;
    for (var k = 0; k < Math.max(1, n); k++) {
      if (n) { G.yard.sel = k; G.yard.follow = true; }
      H.frame(16);
      var L = Sc.yardLayout();
      (H.textBoxes || []).forEach(function (b) {
        if (b.zone !== 'yard') return;
        seen++;
        if (!inside(b, L.win) && !inside(b, L.card)) out.push('row ' + k + ' "' + b.s.slice(0, 28) + '" at ' + Math.round(b.x0) + '-' + Math.round(b.x1) + ',' + Math.round(b.y0));
      });
    }
    ok(d.join('x') + ' ' + tab + ': every piece of its text is inside the window or its card', seen > 0 && out.length === 0, seen + ' pieces' + (out.length ? ', ' + out.length + ' outside: ' + out.slice(0, 2).join(' // ') : ''));
  });
});
G.closeYard();

console.log('\n13. on foot: the counters open a window that is drawn');
/* The review, 2026-12-31: the road in from a concourse counter was tested
 * for G.yard and G.yardTab alone, on a G.walk made up for the purpose. The
 * walk view is a separate draw path from the cockpit's, and with its call
 * to Screens.drawYardWindow taken out everything stayed green. A real
 * walk, the real counter, and the window asked for on the screen. */
(function () {
  var found = null;
  G.sys.ports.forEach(function (p) {
    if (found || p.seaPlatform || !p.market) return;
    G.closeYard(); G.walk = null; G.aboard = null;
    Sim.dockShip(G.ship, p, G.sys, G.t); G.ship.docked = p.id;
    G.startWalk();
    var plan = G.walk && G.walk.plan;
    var it = plan ? (plan.items || []).filter(function (i) { return i.kind === 'yard'; })[0] : null;
    if (it) found = { port: p, item: it }; else G.walk = null;
  });
  ok('(a port in this system has a yard counter on its concourse)', !!found, found ? found.port.name : 'none');
  if (!found) return;
  var role13 = ((found.port.market && found.port.market.roleName) || 'Port').toUpperCase();
  [[1440, 900], [760, 640]].forEach(function (d) {
    var tag = d.join('x') + ' on foot';
    size(d[0], d[1]); G.closeYard(); G.message = null;
    G.walk.near = found.item; G.useNear(false);
    yardDraws = 0; H.frame(16); H.frame(16);
    var L = Sc.yardLayout();
    var mine = (H.textBoxes || []).filter(function (b) { return b.zone === 'yard'; });
    ok(tag + ': E at the yard counter opens the window on HULLS, still on foot', !!G.walk && !!G.yard && G.yardTab === 'hull', String(G.yardTab));
    ok(tag + ': and it is DRAWN, once a frame, with its title and its tabs', yardDraws === 2 && mine.some(function (b) { return b.s.indexOf(role13) === 0 && /OUTFITTING/.test(b.s); }) &&
       ['FITTING', 'BUY', 'HULLS', 'CREW', 'FLEET', 'INDUSTRY'].every(function (t) { return mine.some(function (b) { return b.s === t; }); }), yardDraws + ' draws, ' + mine.length + ' pieces');
    ok(tag + ': inside the screen, above the icon bar', !!L && L.win.x >= 0 && L.win.y >= 0 && L.win.x + L.win.w <= d[0] && L.win.y + L.win.h <= d[1] - 40 &&
       mine.every(function (b) { return inside(b, L.win) || inside(b, L.card); }), L && JSON.stringify(L.win));
    var at0 = JSON.stringify([G.walk.x, G.walk.z, G.walk.yaw]);
    H.key('w'); for (var q = 0; q < 10; q++) H.frame(16);
    (H.listeners.keyup || []).forEach(function (f) { f({ key: 'w', code: 'KeyW', preventDefault: function () {} }); });
    ok(tag + ': W does not walk under it', JSON.stringify([G.walk.x, G.walk.z, G.walk.yaw]) === at0);
    /* What it says is in the window here too: the walk view prints the
     * line itself, at its own place, under where the window stands. */
    var rr = Sc.yardRows(), deadRow = -1; rr.forEach(function (r, k) { if (deadRow < 0 && r.disabled && r.sub) deadRow = k; });
    if (deadRow >= 0) {
      G.yard.sel = deadRow; G.yard.follow = true; H.frame(16); forget(); H.key('Enter'); H.frame(16);
      var msg = ((G.msgLog || [])[0] || {}).text || '';
      ok(tag + ': and what it says is on the screen, in the window', !!msg && sayShown(msg).ok && sayShown(msg).inWin, '"' + msg.slice(0, 40) + '" drawn as "' + String(sayShown(msg).got).slice(0, 40) + '"');
    }
    H.key('Escape'); H.frame(16);
    ok(tag + ': Esc closes it and leaves you standing there', !G.yard && !!G.walk);
  });
  G.walk = null; G.aboard = null; G.closeYard(); G.message = null;
  dockAt(home);
})();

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
