/* yardshelf.test.js - what the yard's window gained on 2027-01-01.
 *
 *     node test/yardshelf.test.js
 *
 * The window itself, its keys and its cursor are test/yardwindow.test.js's;
 * whether its text overlaps or leaves it is test/textoverlap.test.js's.
 * This file holds the four things the owner decided next (2026-12-31 and
 * 2027-01-01):
 *
 *   A. THE SHELF HAS HEADINGS. The BUY list is sorted under the groups
 *      src/catalogue.js keeps, survey equipment under a heading of its
 *      own with each family on its own line and each class numbered. A
 *      heading is not a row: the cursor steps over it and nothing presses
 *      it. The shop and the catalogue page read the one table.
 *   B. GREEN AND RED NUMBERS. The card says what buying, selling or
 *      trading in for the thing under the cursor would change on the ship,
 *      and every figure it gives is the figure the real purchase gives.
 *   C. YOUR OWN SHIP IN VIEW, from her side, from above and from ahead.
 *   D. What the first review left: the wheel and the cursor stay together,
 *      a held Esc closes one thing, the NAME field goes with its tab, and
 *      one thing on the shelf is one row.
 */
'use strict';
var H = require('./headless-boot.js');
var G = H.G, Sc = global.Screens, Sim = global.Sim, Combat = global.Combat, Cat = global.Catalogue;
var pass = 0, fail = 0;
function ok(n, c, d) {
  if (c) { pass++; console.log('  ok   ' + n + (d !== undefined ? '   ' + d : '')); }
  else { fail++; console.log('  FAIL  ' + n + (d !== undefined ? '   ' + d : '')); }
}
H.boxes = true;
var yardDraw0 = Sc.drawYardWindow;
Sc.drawYardWindow = function () { H.zone = 'yard'; try { return yardDraw0.apply(this, arguments); } finally { H.zone = null; } };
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
function keydown(k, extra) {
  var e = { key: k, shiftKey: false, repeat: false, preventDefault: function () {}, stopPropagation: function () {} };
  for (var q in (extra || {})) e[q] = extra[q];
  (H.listeners.keydown || []).forEach(function (f) { f(e); });
}
function keyup(k) { (H.listeners.keyup || []).forEach(function (f) { f({ key: k, shiftKey: false, preventDefault: function () {} }); }); }
function said(re) { return (G.msgLog || []).some(function (l) { return re.test(l.text); }); }
function forget() { G.msgLog = []; }
function lastSaid() { return (G.msgLog || []).map(function (l) { return l.text; }).join(' | '); }
function dockAt(port) {
  G.ship.docked = null; G.ship.dockOffset = null;
  Sim.dockShip(G.ship, port, G.sys, G.t); G.ship.docked = port.id;
  G.panel = 0; H.frame(16);
}
function yardBoxes() { return (H.textBoxes || []).filter(function (b) { return b.zone === 'yard'; }); }
/* The thing a BUY row sells: by its picture, or, for a LOCKED row, which
 * has none, by its name (no two things on the books share one). */
var BY_NAME = {};
Object.keys(Combat.EQUIPMENT).forEach(function (k) { var it = Combat.EQUIPMENT[k]; BY_NAME[it.name.toUpperCase()] = it; });
function eqOf(r) {
  var m = /^eq_(.+)$/.exec((r && r.icon) || '');
  if (m && Combat.EQUIPMENT[m[1]]) return Combat.EQUIPMENT[m[1]];
  var lock = /^(.+?)(  ·  CLASS [IV]+)? — LOCKED$/.exec((r && r.label) || '');
  return lock ? BY_NAME[lock[1]] || null : null;
}

G.ship.credits = 900000;
var ports = G.sys.ports.slice();
function shelfSize(p) { return Combat.stockAt(G, p).length; }
var rich = ports.slice().sort(function (a, b) { return shelfSize(b) - shelfSize(a); })[0];
var poor = ports.slice().sort(function (a, b) { return shelfSize(a) - shelfSize(b); })[0];
var shipyard = ports.filter(function (p) { return Combat.isShipyard(p); })[0];
size(1440, 900);

/* ======================================================================= */
console.log('\nA1. one table sorts the shelf and the catalogue page');
ok('the catalogue lays a shelf out, and says a thing\'s group and class', !!Cat && typeof Cat.shelve === 'function' && typeof Cat.groupOf === 'function' && typeof Cat.classOf === 'function');
var E = Combat.EQUIPMENT;
function grp(id) { return Cat.groupOf ? Cat.groupOf(E[id]) : Cat.EQ_GROUP[E[id].kind]; }
ok('survey, gravity, atmosphere and magnetic instruments are SURVEY EQUIPMENT',
   ['surveyscan', 'gammasurvey', 'deepsurvey', 'shieldsurvey', 'gravI', 'gravII', 'gravIII', 'gravIV', 'magnetometer'].every(function (id) { return grp(id) === 'survey'; }) &&
   Object.keys(E).filter(function (k) { return E[k].kind === 'sounder'; }).every(function (k) { return grp(k) === 'survey'; }));
ok('hull and combat scanners are SHIP SCANNERS: they read ships, not worlds',
   Object.keys(E).filter(function (k) { return E[k].kind === 'scanner'; }).length >= 2 &&
   Object.keys(E).filter(function (k) { return E[k].kind === 'scanner'; }).every(function (k) { return grp(k) === 'shipscan'; }));
ok('the market array and the trade analyser are TRADE INSTRUMENTS',
   Object.keys(E).filter(function (k) { return E[k].kind === 'analyser' || E[k].kind === 'portanalyser'; }).length >= 2 &&
   Object.keys(E).filter(function (k) { return E[k].kind === 'analyser' || E[k].kind === 'portanalyser'; }).every(function (k) { return grp(k) === 'tradeinst'; }));
var pageGroups = Cat.groups(null), labels = pageGroups.map(function (g) { return g.label; });
ok('the catalogue page has the same three shelves, and no SENSORS', labels.indexOf('SURVEY EQUIPMENT') >= 0 && labels.indexOf('SHIP SCANNERS') >= 0 &&
   labels.indexOf('TRADE INSTRUMENTS') >= 0 && labels.indexOf('SENSORS') < 0, labels.join(' | '));
var cls = Cat.classOf ? function (id) { return Cat.classOf(E[id]); } : function () { return null; };
ok('a class is the instrument\'s own number', !!cls('surveyscan') && cls('surveyscan').roman === 'I' && cls('gammasurvey').roman === 'II' && cls('deepsurvey').roman === 'III' &&
   cls('shieldsurvey').roman === 'IV' && cls('gravIII').roman === 'III' && cls('gravIV').n === 4);
ok('the magnetometer is one instrument and has no class; a gun is no survey instrument', !!cls('magnetometer') && cls('magnetometer').roman === '' && cls('phpulse') === null);
var pageSurvey = pageGroups.filter(function (g) { return g.id === 'survey'; })[0];
var fams = pageSurvey ? pageSurvey.items.map(function (e) { return e.kind; }).filter(function (k, i, a) { return !i || a[i - 1] !== k; }) : [];
ok('on the page the families stand in the shelf\'s order', fams.join(',') === 'survey,gravity,sounder,magnet', fams.join(','));

console.log('\nA2. the BUY list under its headings, at ' + rich.name);
dockAt(rich); G.closeYard(); G.openYard('buy'); H.frame(16);
var rows = Sc.yardRows();
function heads(rr) { return rr.filter(function (r) { return r.head === 1; }).map(function (r) { return r.label; }); }
var hs = heads(rows);
ok('it has headings', hs.length >= 5, hs.join(' | '));
ok('in the catalogue\'s order, stores first as the shelf always had them',
   hs.join('|') === ['STORES', 'WEAPONS', 'DEFENCES', 'DRIVES', 'SURVEY EQUIPMENT', 'SHIP SCANNERS', 'TRADE INSTRUMENTS', 'FITTINGS'].filter(function (h) { return hs.indexOf(h) >= 0; }).join('|') &&
   hs.indexOf('SURVEY EQUIPMENT') >= 0 && hs.indexOf('SHIP SCANNERS') >= 0 && hs.indexOf('TRADE INSTRUMENTS') >= 0, hs.join(' | '));
/* Which heading, and which family line, each thing for sale stands under. */
function under(rr) {
  var out = [], h = null, sub = null;
  rr.forEach(function (r, k) {
    if (r.head === 1) { h = r.label; sub = null; return; }
    if (r.head === 2) { sub = r.label; return; }
    var it = eqOf(r);
    if (it) out.push({ it: it, head: h, sub: sub, label: r.label, k: k });
  });
  return out;
}
var placed = under(rows);
var labelOf = {}; Cat.GROUPS.forEach(function (g) { labelOf[g.id] = g.label; });
var wrong = placed.filter(function (p) { return p.head !== labelOf[grp(p.it.id)]; });
ok('every thing on the shelf stands under the heading the catalogue gives it', placed.length > 20 && wrong.length === 0,
   placed.length + ' things' + (wrong.length ? ', wrong: ' + wrong.slice(0, 3).map(function (p) { return p.it.id + ' under ' + p.head; }).join(', ') : ''));
var pageOf = {}; Cat.groups(null).forEach(function (g) { g.items.forEach(function (e) { pageOf[e.id] = g.label; }); });
ok('and the catalogue page files it under the same one', placed.every(function (p) { return pageOf[p.it.id] === p.head; }));
var stockIds = Combat.stockAt(G, rich).map(function (e) { return e.item.id; });
ok('nothing in stock is left off, and nothing is there that is not in stock',
   stockIds.every(function (id) { return placed.some(function (p) { return p.it.id === id; }); }) && placed.every(function (p) { return stockIds.indexOf(p.it.id) >= 0; }));
var sv = placed.filter(function (p) { return p.head === 'SURVEY EQUIPMENT'; });
var subs = sv.map(function (p) { return p.sub; }).filter(function (s, i, a) { return !i || a[i - 1] !== s; });
ok('survey equipment is set apart by family, each on a line of its own',
   subs.join('|') === ['Surface and ore survey', 'Gravity, for interiors', 'Atmosphere', 'Magnetic field'].join('|'), subs.join(' | '));
ok('each family holds its own kind and no other', sv.every(function (p) {
  return p.sub === { survey: 'Surface and ore survey', gravity: 'Gravity, for interiors', sounder: 'Atmosphere', magnet: 'Magnetic field' }[p.it.kind];
}));
var noClass = sv.filter(function (p) { return p.it.kind !== 'magnet' && !new RegExp('CLASS ' + Cat.classOf(p.it).roman + '\\b').test(p.label); });
ok('each row shows its class number', sv.length >= 8 && noClass.length === 0, sv.map(function (p) { return p.label; }).slice(0, 4).join(' | '));
var ascend = true;
sv.forEach(function (p, i) { if (i && sv[i - 1].sub === p.sub && Cat.classOf(sv[i - 1].it).n > Cat.classOf(p.it).n) ascend = false; });
ok('and the classes ascend inside a family', ascend);
var other = placed.filter(function (p) { return p.head !== 'SURVEY EQUIPMENT'; }), inOrder = true;
Object.keys(labelOf).forEach(function (g) {
  var mine = other.filter(function (p) { return p.head === labelOf[g]; }).map(function (p) { return p.it.id; });
  var stock = stockIds.filter(function (id) { return mine.indexOf(id) >= 0; });
  if (mine.join(',') !== stock.join(',')) inOrder = false;
});
ok('under every other heading the port\'s own stock order is kept', inOrder);
ok('a survey family\'s line is not printed anywhere else', rows.filter(function (r) { return r.head === 2; }).length === subs.length);
var empty = [];
rows.forEach(function (r, k) {
  if (!r.head) return;
  var nx = rows[k + 1];
  if (!nx || nx.head === 1 || (r.head === 2 && nx.head)) empty.push(r.label);
});
ok('no heading stands over nothing', empty.length === 0, empty.join(' | '));

console.log('\nA3. a heading with nothing under it is not shown, at ' + poor.name);
dockAt(poor); G.closeYard(); G.openYard('buy'); H.frame(16);
var rowsP = Sc.yardRows(), hsP = heads(rowsP), placedP = under(rowsP);
var needed = hsP.filter(function (h) { return h === 'STORES' || placedP.some(function (p) { return p.head === h; }); });
ok('only the headings that have something', hsP.length < hs.length && needed.length === hsP.length, hsP.join(' | ') + '   (' + shelfSize(poor) + ' things in stock)');
var emptyP = [];
rowsP.forEach(function (r, k) { if (r.head && (!rowsP[k + 1] || rowsP[k + 1].head === 1 || (r.head === 2 && rowsP[k + 1].head))) emptyP.push(r.label); });
ok('and none over nothing', emptyP.length === 0, emptyP.join(' | '));

console.log('\nA4. a heading is not a row: the cursor steps over it');
dockAt(rich); G.closeYard(); G.openYard('buy'); H.frame(16);
rows = Sc.yardRows();
var firstRow = 0; while (rows[firstRow] && rows[firstRow].head) firstRow++;
var lastRow = rows.length - 1; while (rows[lastRow] && rows[lastRow].head) lastRow--;
ok('(the shelf has headings among ' + rows.length + ' rows)', rows.some(function (r) { return r.head; }) && rows.length > 30);
ok('the window opens with the cursor on a row, at rest', !rows[G.yard.sel].head && G.yard.sel === firstRow && !G.yard.armed, 'row ' + G.yard.sel);
var landed = [], steps = 0;
H.key('Home'); H.frame(16);
for (var d = 0; d < rows.length + 4; d++) { H.key('ArrowDown'); H.frame(16); steps++; if (Sc.yardRows()[G.yard.sel].head) landed.push(G.yard.sel); }
ok('Down, all the way to the foot, never rests on a heading', landed.length === 0 && G.yard.sel === lastRow, landed.join(',') + ' / at ' + G.yard.sel + ' of ' + rows.length);
var seenUp = {}; seenUp[G.yard.sel] = 1;
for (d = 0; d < rows.length + 4; d++) { H.key('ArrowUp'); H.frame(16); seenUp[G.yard.sel] = 1; if (Sc.yardRows()[G.yard.sel].head) landed.push(G.yard.sel); }
ok('nor Up, all the way back', landed.length === 0 && G.yard.sel === firstRow, 'at ' + G.yard.sel);
ok('and every row that is a thing was stood on, on the way', rows.every(function (r, k) { return r.head ? !seenUp[k] : !!seenUp[k]; }));
var pageLand = [];
H.key('Home'); H.frame(16);
for (d = 0; d < 12; d++) { H.key('PageDown'); H.frame(16); if (Sc.yardRows()[G.yard.sel].head) pageLand.push(G.yard.sel); }
for (d = 0; d < 12; d++) { H.key('PageUp'); H.frame(16); if (Sc.yardRows()[G.yard.sel].head) pageLand.push(G.yard.sel); }
H.key('End'); H.frame(16); if (Sc.yardRows()[G.yard.sel].head) pageLand.push(G.yard.sel);
ok('the page keys, Home and End never rest on one either', pageLand.length === 0, pageLand.join(','));
/* Put on a heading from outside, as the tests and probes do. */
var hk = -1; rows.forEach(function (r, k) { if (hk < 0 && r.head === 1 && k > firstRow) hk = k; });
G.yard.sel = hk; G.yard.follow = true; H.frame(16);
ok('a cursor put on a heading from outside goes to the row under it', G.yard.sel === hk + (rows[hk + 1].head ? 2 : 1) && !Sc.yardRows()[G.yard.sel].head, hk + ' -> ' + G.yard.sel);
forget(); var item0 = G.yardItem;
H.key('Enter'); H.frame(16); H.key('Escape'); H.frame(16);
ok('and Enter there is about that row, never the heading', !said(new RegExp(rows[hk].label + '\\b')) || said(/cursor is on|fitted|No:/), lastSaid());
/* The pointer: a click on a heading does nothing, and moving onto one
 * does not take the cursor. */
G.closeYard(); G.openYard('buy'); H.frame(16); H.key('Home'); H.frame(16);
var L = Sc.yardLayout(), hv = -1;
Sc.yardRows().forEach(function (r, k) { if (hv < 0 && r.head && k >= L.first && k < L.first + L.perPage) hv = k; });
var selWas = G.yard.sel, hx = L.list.x + 60, hy = L.list.y + (hv - L.first) * L.pitch + 8;
click(hx, hy); H.frame(16);
ok('a click on a heading opens nothing and leaves the cursor where it was', hv >= 0 && G.yard.sel === selWas && !G.yardItem, 'heading row ' + hv + ', cursor ' + G.yard.sel);
ok('a heading has no button under it', !G.hotspots.some(function (h) { return h.hint && Sc.yardRows()[hv] && String(h.hint).indexOf(Sc.yardRows()[hv].label) === 0; }));
var drawnHeads = yardBoxes().filter(function (b) { return /^(STORES|WEAPONS|DEFENCES|DRIVES|SURVEY EQUIPMENT|SHIP SCANNERS|TRADE INSTRUMENTS|FITTINGS)$/.test(b.s); });
ok('the headings on the page are drawn, in type no smaller than the rows\'', drawnHeads.length >= 1 && drawnHeads.every(function (b) { return b.px >= 13; }), drawnHeads.map(function (b) { return b.s + ' ' + b.px; }).join(', '));
G.closeYard();

/*@B@*/

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
