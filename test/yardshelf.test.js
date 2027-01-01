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
   /* (2027-01-01: and the port's own business, last.) */
   hs.join('|') === ['STORES', 'WEAPONS', 'DEFENCES', 'DRIVES', 'SURVEY EQUIPMENT', 'SHIP SCANNERS', 'TRADE INSTRUMENTS', 'FITTINGS', 'DOCKSIDE'].filter(function (h) { return hs.indexOf(h) >= 0; }).join('|') &&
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
var needed = hsP.filter(function (h) { return h === 'STORES' || (h === 'DOCKSIDE' && /^(PAY OFF|BRIBE)/.test(rowsP[rowsP.length - 1].label)) || placedP.some(function (p) { return p.head === h; }); });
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

/* ======================================================================= */
/* B. GREEN AND RED NUMBERS. What the card says a purchase would change is
 * worked out by running the purchase itself on a copy of the ship
 * (Combat.fitPreview). These checks make the purchase for real, on the
 * real ship, measure her before and after with figures read here and not
 * through the previewer, and put her back. */
var Galaxy = global.Galaxy;
function measure(s) {
  var sum = Combat.fitSummary(s), full = Object.assign({}, s, { fuel: s.fuelCap });
  /* Two reaches (2027-01-01, the second review): `reach` is the range the
   * chart gives her as she is fuelled, which is what a purchase really
   * changes the moment it is made; `reachFull` is the tank filled. This
   * used to measure the full tank only, as the previewer did, and so
   * could not see the card promise a gain where the trade was a loss. */
  return { hull: s.hullMax, shield: s.shield ? Combat.MODULES.shield.cap : 0,
           reach: Galaxy.maxRange(s), reachFull: Galaxy.maxRange(full), cruise: Combat.cruiseTopC(s),
           power: sum.powerFreeOn, mass: sum.massFree, accel: s.maxAccel * 1000, hold: s.cargoCap };
}
var FIG = ['hull', 'shield', 'reach', 'reachFull', 'cruise', 'power', 'mass', 'accel', 'hold'];
/* What each figure is called and how it is printed, written out here and
 * not read from Combat.FIGURES: the words on the card are what is under
 * test. Before 2027-01-01 (the second review) only the number `by` was
 * held to the real change, and a previewer that printed every figure
 * doubled passed every check. */
var UNIT = { hull: ['', 0], shield: ['', 0], reach: [' ly', 1], reachFull: [' ly', 1], cruise: ['c', 1],
             power: [' MW', 1], mass: [' t', 1], accel: [' m/s\u00b2', 1], hold: [' t', 0] };
var LABEL = { hull: 'Hull', shield: 'Shield', reach: 'Jump reach', reachFull: 'Jump reach', cruise: 'Top speed',
              power: 'Free power', mass: 'Free fit mass', accel: 'Acceleration', hold: 'Hold' };
function fmt(by, f) { return (by > 0 ? '+' : '\u2212') + Math.abs(by).toFixed(UNIT[f][1]) + UNIT[f][0]; }
/* The lines the card should carry for a ship measured before and after:
 * one per figure that changes by an amount that can be printed; the two
 * reaches as one line where they print alike, each named where not. */
function wantLines(b, a) {
  var t = {}, out = [];
  FIG.forEach(function (f) { var by = a[f] - b[f]; t[f] = Math.abs(by) >= 0.5 * Math.pow(10, -UNIT[f][1]) ? fmt(by, f) : null; });
  var same = !!t.reach && t.reach === t.reachFull;
  FIG.forEach(function (f) {
    if (!t[f] || (f === 'reachFull' && same)) return;
    var lab = LABEL[f] + (same ? '' : f === 'reach' ? ', fuel aboard' : f === 'reachFull' ? ', tank full' : '');
    out.push({ s: lab + '  ' + t[f], ink: a[f] > b[f] ? '#7fe0a0' : '#ff7a6b' });
  });
  return out;
}
var lastReal = null;      // the last real purchase agree() made: the ship measured before and after
/* The ship, less her caches (a field named _something is one: her deck
 * plan, her cockpit's mesh; they hold rings of references and are rebuilt
 * when asked for). */
function data(k) { return k.charAt(0) !== '_'; }
function keepShip() { var o = {}; Object.keys(G.ship).filter(data).forEach(function (k) { o[k] = structuredClone(G.ship[k]); }); return o; }
function putBack(kept) {
  Object.keys(G.ship).filter(data).forEach(function (k) { delete G.ship[k]; });
  Object.assign(G.ship, structuredClone(kept));
}
function world() { return JSON.stringify([keepShip(), G.fleet || null, G.patron || null, G.standing || null, G.orders || null, G.missions ? G.missions.length : 0, G.hullWarned || null]); }
/* One row: its preview against the same purchase made for real. `real`
 * makes it. Returns a word about what differed, or ''. */
function agree(row, real) {
  var w0 = world();
  var p = Combat.fitPreview(G, row.preview);
  if (world() !== w0) return 'the preview changed the world';
  /* The real purchase is custom brought to the port, which its faction
   * notes and may warm to: that is put back with the ship. */
  var kept = keepShip(), purse = G.ship.credits, books = structuredClone([G.patron || null, G.standing || null]);
  G.ship.credits = 1e12;                       // the card does not let the purse decide what she would gain
  var b = measure(G.ship), r = real();
  var took = !!r && r !== 0 && r.ok !== false && !(typeof r === 'number' && r <= 0);
  var a = measure(G.ship);
  lastReal = took ? { b: b, a: a } : null;
  putBack(kept); G.ship.credits = purse;
  if (books[0]) G.patron = books[0]; else delete G.patron;
  if (books[1]) G.standing = books[1]; else delete G.standing;
  if (world() !== w0) return 'the ship was not put back (a fault in this test)';
  if (!!p.ok !== took) return 'preview ' + (p.ok ? 'went through' : 'was refused (' + p.why + ')') + ', the real one ' + (took ? 'went through' : 'was refused');
  if (!took) return p.deltas.length ? 'a refused purchase with figures on it' : '';
  var bad = '';
  FIG.forEach(function (f) {
    var d = p.deltas.filter(function (x) { return x.id === f; })[0], by = a[f] - b[f];
    if (d && Math.abs(d.by - by) > 1e-6 * Math.max(1, Math.abs(by))) bad = f + ' said ' + d.by + ', was ' + by;
    if (d && (d.good !== (by > 0))) bad = f + ' coloured wrongly';
    if (d && !/^[+\u2212-]/.test(d.text)) bad = f + ' has no sign: ' + d.text;
    /* The words, not only the number: what is printed is the real change,
     * printed (by either of two figures that agree to a millionth). */
    if (d && d.text !== fmt(by, f) && d.text !== fmt(d.by, f)) bad = f + ' prints ' + d.text + ' for a change of ' + fmt(by, f);
    /* The tank-full reach has no line of its own where it prints the same
     * as the reach with the fuel aboard: that line speaks for both. */
    var twin = f === 'reachFull' && !d ? p.deltas.filter(function (x) { return x.id === 'reach'; })[0] : null;
    if (twin && twin.text === fmt(by, f)) return;
    if (!d && Math.abs(by) >= (f === 'hull' || f === 'shield' || f === 'hold' ? 0.5 : 0.05)) bad = f + ' changed by ' + by + ' and was not said';
  });
  return bad;
}

console.log('\nB1. the previewer');
ok('Combat works a purchase out on a copy of the ship', typeof Combat.fitPreview === 'function' && typeof Combat.shipFigures === 'function');
dockAt(rich); G.closeYard(); G.openYard('buy'); H.frame(16);
rows = Sc.yardRows();
var buyable = rows.filter(function (r) { return !r.head && eqOf(r) && !/LOCKED$/.test(r.label); });
ok('every thing on the shelf that can be looked at carries its purchase', buyable.length > 20 && buyable.every(function (r) { return typeof r.preview === 'function'; }), buyable.length + ' rows');

console.log('\nB2. for every thing in stock, what the card would say is what buying it does');
var tried = 0, went = 0, diffs = [], changed = {};
[rich, poor, shipyard].concat(ports).filter(function (p, i, a) { return p && a.indexOf(p) === i; }).forEach(function (port) {
  dockAt(port); G.closeYard(); G.openYard('buy'); H.frame(16);
  Sc.yardRows().forEach(function (row) {
    var it = eqOf(row);
    if (!it || row.head || typeof row.preview !== 'function') return;
    tried++;
    var p = Combat.fitPreview(G, row.preview);
    if (p.ok) { went++; p.deltas.forEach(function (d) { changed[d.id] = 1; }); }
    var why = agree(row, function () { return Combat.buyEquipment(G, it.id); });
    if (why) diffs.push(port.name + ' ' + it.id + ': ' + why);
  });
  G.closeYard();
});
ok('at every port in the system, every row', tried > 100 && went > 40 && diffs.length === 0, tried + ' rows tried, ' + went + ' that fit' + (diffs.length ? '; ' + diffs.length + ' differ: ' + diffs.slice(0, 3).join(' // ') : ''));
ok('between them they move the shield, the reach, the top speed, the power and the fit mass', ['shield', 'reach', 'cruise', 'power', 'mass'].every(function (f) { return changed[f]; }), Object.keys(changed).join(','));

console.log('\nB3. FITTING: what selling a fitted thing would change');
dockAt(rich);
var shieldKey = null;
(function () { var r = Combat.buyEquipment(G, 'shield'); shieldKey = r.ok ? r.key : null; })();
G.closeYard(); G.openYard('fit'); H.frame(16);
var fitRows = Sc.yardRows().filter(function (r) { return typeof r.preview === 'function'; });
ok('(a shield generator is fitted, to be sold)', !!shieldKey && G.ship.fit[shieldKey] === 'shield');
ok('each fitted thing that can be sold carries its sale', fitRows.length >= 2 && fitRows.every(function (r) { return /SELL \d+ cr/.test(r.sub) && typeof r.sellKey === 'string'; }), fitRows.length + ' rows');
var fdiffs = [];
fitRows.forEach(function (row) {
  var why = agree(row, function () { return Combat.sellFitted(G, row.sellKey); });
  if (why) fdiffs.push(row.label + ': ' + why);
});
ok('and the figures are the sale\'s own', fdiffs.length === 0, fdiffs.slice(0, 3).join(' // '));
var shRow = fitRows.filter(function (r) { return r.sellKey === shieldKey; })[0];
var shP = shRow ? Combat.fitPreview(G, shRow.preview) : { deltas: [] };
function dl(p, id) { return p.deltas.filter(function (d) { return d.id === id; })[0]; }
ok('selling the shield generator loses the shield (a loss) and frees power and fit mass (gains)',
   !!dl(shP, 'shield') && dl(shP, 'shield').by === -Combat.MODULES.shield.cap && dl(shP, 'shield').good === false &&
   !!dl(shP, 'power') && dl(shP, 'power').good === true && !!dl(shP, 'mass') && dl(shP, 'mass').good === true, JSON.stringify(shP.deltas.map(function (d) { return d.label + ' ' + d.text; })));

console.log('\nB4. the card prints them: green for a gain, red for a loss, nothing for what does not change');
var GREEN = '#7fe0a0', RED = '#ff7a6b';
function cardLines() {
  var Lc = Sc.yardLayout().card;
  return yardBoxes().filter(function (b) { return b.x0 >= Lc.x - 0.5 && b.x1 <= Lc.x + Lc.w + 0.5 && b.y0 >= Lc.y - 0.5 && b.y1 <= Lc.y + Lc.h + 0.5; });
}
function onCard(row, at) {
  G.yard.sel = at; G.yard.follow = true; H.frame(16); H.frame(16);
  return cardLines();
}
[[1440, 900], [760, 640]].forEach(function (dm) {
  size(dm[0], dm[1]); G.closeYard(); G.openYard('fit'); H.frame(16);
  var all = Sc.yardRows(), at = -1; all.forEach(function (r, k) { if (r.sellKey === shieldKey) at = k; });
  var lines = onCard(all[at], at), tag = dm.join('x');
  var shieldLine = lines.filter(function (b) { return /^Shield\b/.test(b.s); })[0];
  var powerLine = lines.filter(function (b) { return /^Free power\b/.test(b.s); })[0];
  ok(tag + ': the loss is there, signed, in red', !!shieldLine && /\u2212\d/.test(shieldLine.s) && shieldLine.ink === RED, shieldLine ? shieldLine.s + ' ' + shieldLine.ink : 'no line');
  ok(tag + ': the gain is there, signed, in green', !!powerLine && /\+\d/.test(powerLine.s) && /MW/.test(powerLine.s) && powerLine.ink === GREEN, powerLine ? powerLine.s + ' ' + powerLine.ink : 'no line');
  ok(tag + ': and says what it is the change of', lines.some(function (b) { return /^IF YOU SELL IT/.test(b.s); }));
  ok(tag + ': a figure that does not change has no line', !lines.some(function (b) { return /^(Hull|Jump reach|Top speed|Acceleration|Hold)\b/.test(b.s); }), lines.map(function (b) { return b.s; }).join(' | '));
  ok(tag + ': in type no smaller than 12 px', lines.every(function (b) { return b.px >= 12; }));
  G.closeYard(); G.openYard('buy'); H.frame(16);
  all = Sc.yardRows(); at = -1;
  all.forEach(function (r, k) { var it = eqOf(r); if (at < 0 && it && it.kind === 'reactor' && r.preview && Combat.fitPreview(G, r.preview).ok) at = k; });
  lines = at >= 0 ? onCard(all[at], at) : [];
  var pl = lines.filter(function (b) { return /^Free power\b/.test(b.s); })[0], ml = lines.filter(function (b) { return /^Free fit mass\b/.test(b.s); })[0];
  ok(tag + ': a reactor on BUY: more power in green, less fit mass in red, under IF YOU BUY IT', at >= 0 && !!pl && pl.ink === GREEN && !!ml && ml.ink === RED &&
     lines.some(function (b) { return /^IF YOU BUY IT/.test(b.s); }), (pl ? pl.s : '-') + ' / ' + (ml ? ml.s : '-'));
  G.closeYard();
});
size(1440, 900);
/* The purse does not decide the figures; a thing that will not fit has none. */
dockAt(rich); G.closeYard();
var purseB = G.ship.credits; G.ship.credits = 1;
G.openYard('buy'); H.frame(16);
var poorRow = Sc.yardRows().filter(function (r) { var it = eqOf(r); return it && it.kind === 'reactor' && r.preview; })[0];
var poorP = poorRow ? Combat.fitPreview(G, poorRow.preview) : null;
ok('a thing you cannot afford still says what it would change', !!poorP && poorP.ok && poorP.deltas.length > 0 && /short/.test(poorRow.sub), poorRow && poorRow.sub);
G.ship.credits = purseB;
var twin = Sc.yardRows().filter(function (r) { var it = eqOf(r); return it && it.id === 'shield' && r.preview; })[0];
var twinP = twin ? Combat.fitPreview(G, twin.preview) : null;
ok('a thing that will not fit says why and gives no figures', !!twinP && twinP.ok === false && twinP.deltas.length === 0 && /already fitted/.test(twinP.why), twinP && twinP.why);
G.closeYard();
Combat.sellFitted(G, shieldKey);

console.log('\nB5. HULLS: the hull under the cursor against the ship you are in');
var hullPorts = ports.filter(function (p) { return Combat.hullsAt(p, G.t).filter(function (id) { return id !== G.ship.hullId; }).length > 0; });
var hTried = 0, hWent = 0, hdiffs = [], hChanged = {};
hullPorts.forEach(function (port) {
  dockAt(port); G.closeYard(); G.openYard('hull'); H.frame(16);
  Sc.yardRows().forEach(function (row) {
    if (!row.hull || typeof row.preview !== 'function') return;
    hTried++;
    var p = Combat.fitPreview(G, row.preview);
    if (p.ok) { hWent++; p.deltas.forEach(function (d) { hChanged[d.id] = 1; }); }
    var why = agree(row, function () { return Combat.buyHull(G, row.hull, false, { look: 0 }); });
    if (why) hdiffs.push(port.name + ' ' + row.hull + ': ' + why);
  });
  G.closeYard();
});
ok('every hull on every floor in the system: the figures are the trade-in\'s own', hTried >= 3 && hWent >= 2 && hdiffs.length === 0,
   hTried + ' hulls tried, ' + hWent + ' that can be traded for' + (hdiffs.length ? '; ' + hdiffs.slice(0, 3).join(' // ') : ''));
ok('between them they move hull points, hold, reach and acceleration', ['hull', 'hold', 'reach', 'accel'].every(function (f) { return hChanged[f]; }), Object.keys(hChanged).join(','));
dockAt(hullPorts[0]); G.closeYard(); G.openYard('hull'); H.frame(16);
var hAll = Sc.yardRows(), hAt = -1;
hAll.forEach(function (r, k) { if (hAt < 0 && r.hull && r.preview && Combat.fitPreview(G, r.preview).ok) hAt = k; });
var hLines = hAt >= 0 ? onCard(hAll[hAt], hAt) : [], hP = hAt >= 0 ? Combat.fitPreview(G, hAll[hAt].preview) : { deltas: [] };
var hHull = hLines.filter(function (b) { return /^Hull\b/.test(b.s); })[0], hHold = hLines.filter(function (b) { return /^Hold\b/.test(b.s); })[0];
ok('the card sets her against your ship: hull points and hold, signed and coloured', !!hHull && !!hHold && hLines.some(function (b) { return /^AGAINST YOUR /.test(b.s); }) &&
   hHull.ink === (dl(hP, 'hull').good ? GREEN : RED) && hHold.ink === (dl(hP, 'hold').good ? GREEN : RED), (hHull ? hHull.s : '-') + ' / ' + (hHold ? hHold.s : '-'));
/* Built to order: she cannot be traded for today, so nothing can be run.
 * The card says so, and gives the two figures that are her papers'. */
if (shipyard) {
  dockAt(shipyard); G.closeYard(); G.openYard('hull'); H.frame(16);
  var bAll = Sc.yardRows(), bAt = -1;
  bAll.forEach(function (r, k) { if (bAt < 0 && r.hull && !r.disabled && /on the slip/.test(r.label)) bAt = k; });
  var bLines = bAt >= 0 ? onCard(bAll[bAt], bAt) : [];
  var bh = bAt >= 0 ? Combat.HULLS[bAll[bAt].hull] : null;
  var bHull = bLines.filter(function (b) { return /^Hull\b/.test(b.s); })[0];
  ok('a hull built to order: her papers against your ship, and it says they are her papers', bAt >= 0 && bLines.some(function (b) { return /BY HER PAPERS/.test(b.s); }) &&
     (bh.hullMax === G.ship.hullMax ? !bHull : (!!bHull && bHull.ink === (bh.hullMax > G.ship.hullMax ? GREEN : RED))), bHull ? bHull.s : 'no hull line');
}

/* B6 (2027-01-01, the second review). Two things the checks above let
 * through. The card gave one jump reach, on a full tank, and did not say
 * so: a full Talon traded for a Longhaul read "+7.4 ly" in green while the
 * range she left with fell by nine light years, because the fuel aboard
 * goes across into a bigger tank and a heavier ship. And nothing read the
 * card itself against the purchase: B2 to B5 held the previewer's numbers,
 * B4 two lines' colours. Here every line on the card, as drawn, is set
 * against the ship measured before and after the real thing. */
console.log('\nB6. the lines on the card are the real change, and the reach is the reach she leaves with');
size(1440, 900);
function coloured(lines) { return lines.filter(function (b) { return b.ink === GREEN || b.ink === RED; }); }
function flat(ls) { return ls.map(function (b) { return b.s.replace(/\s+/g, ' ').trim() + ' ' + b.ink; }).join(' | '); }
/* Every row of a tab that goes through: the card's coloured lines against
 * wantLines of the real before and after. Returns what differed. */
function cardHolds(real, pick, seen) {
  var bad = [], all = Sc.yardRows();
  all.forEach(function (row, at) {
    if (row.head || typeof row.preview !== 'function' || !pick(row)) return;
    var why = agree(row, function () { return real(row); });
    if (why) { bad.push(row.label.trim() + ': ' + why); return; }
    if (!lastReal) return;
    var want = wantLines(lastReal.b, lastReal.a), got = coloured(onCard(row, at));
    /* A hull that changes nine things has more lines than the card has
     * room for above the drawing of your ship: the card is then a frame
     * that scrolls, and the rest is read by turning it with the wheel. */
    var Lc = Sc.yardLayout().card;
    for (var turn = 0; turn < 8 && Sc.yardLayout().cardScrolls && got.length < want.length; turn++) {
      var wy = got.length ? got[0].y0 : Lc.y + Lc.h / 2;       // over the words: the picture above them is not the frame
      ev('mousemove', Lc.x + Lc.w / 2, wy); ev('wheel', Lc.x + Lc.w / 2, wy, { deltaY: 100 }); H.frame(16);
      coloured(cardLines()).forEach(function (l) { if (!got.some(function (g) { return g.s === l.s; })) got.push(l); });
    }
    seen.n++; seen.lines += want.length;
    if (want.some(function (w) { return /fuel aboard/.test(w.s); })) seen.split++;
    if (want.some(function (w) { return /fuel aboard/.test(w.s) && w.ink === RED; }) && want.some(function (w) { return /tank full/.test(w.s) && w.ink === GREEN; })) seen.opposed++;
    if (flat(got) !== flat(want)) bad.push(row.label.trim() + ': the card says [' + flat(got) + '], the purchase did [' + flat(want) + ']');
  });
  return bad;
}
var fuelWas = G.ship.fuel;
/* A full tank, as a ship is that has just been fuelled at this dock. */
G.ship.fuel = G.ship.fuelCap;
dockAt(rich); G.closeYard(); G.openYard('buy'); H.frame(16);
var seenB = { n: 0, lines: 0, split: 0, opposed: 0 };
var cb = cardHolds(function (row) { return Combat.buyEquipment(G, eqOf(row).id); }, function (row) { return !!eqOf(row); }, seenB);
ok('BUY, tank full: every line drawn on every card is the purchase\'s own, to the digit', seenB.n > 20 && seenB.lines > 40 && cb.length === 0,
   seenB.n + ' cards, ' + seenB.lines + ' lines' + (cb.length ? '; ' + cb.length + ' differ: ' + cb.slice(0, 2).join(' // ') : ''));
/* Two fifths of a tank: what a drive or a tank adds today is not what it
 * adds once she is filled, and the card gives each under its own name. */
G.ship.fuel = Math.round(G.ship.fuelCap * 0.4);
G.closeYard(); G.openYard('buy'); H.frame(16);
var seenP = { n: 0, lines: 0, split: 0, opposed: 0 };
var cp = cardHolds(function (row) { return Combat.buyEquipment(G, eqOf(row).id); }, function (row) { return !!eqOf(row); }, seenP);
ok('BUY, tank two fifths full: the same, and where today\'s reach and the full tank\'s differ each line says which it is', seenP.n > 20 && seenP.split >= 1 && cp.length === 0,
   seenP.n + ' cards, ' + seenP.split + ' with the two reaches apart' + (cp.length ? '; ' + cp.length + ' differ: ' + cp.slice(0, 2).join(' // ') : ''));
/* A hull: the fuel aboard goes across with you. */
G.ship.fuel = G.ship.fuelCap;
var seenH = { n: 0, lines: 0, split: 0, opposed: 0 }, ch = [];
hullPorts.forEach(function (port) {
  dockAt(port); G.closeYard(); G.openYard('hull'); H.frame(16);
  ch = ch.concat(cardHolds(function (row) { return Combat.buyHull(G, row.hull, false, { look: 0 }); }, function (row) { return !!row.hull; }, seenH));
  G.closeYard();
});
ok('HULLS, tank full: every line on every hull\'s card is the trade-in\'s own', seenH.n >= 2 && ch.length === 0,
   seenH.n + ' cards, ' + seenH.lines + ' lines' + (ch.length ? '; ' + ch.length + ' differ: ' + ch.slice(0, 2).join(' // ') : ''));
ok('a hull with a bigger tank: less reach with the fuel aboard in red, more with the tank full in green, each named', seenH.opposed >= 1, seenH.opposed + ' of ' + seenH.n + ' hulls');
G.ship.fuel = fuelWas;
G.closeYard(); dockAt(rich);

/* ======================================================================= */
/* C. YOUR OWN SHIP IN VIEW. The window shows the ship you are in, from her
 * side, from above and from ahead, by Render.drawHullProfile: the drawing
 * the hull card uses, given this ship so she wears her own guns. */
var R = global.Render, realProfile = R.drawHullProfile, drawn = [];
R.drawHullProfile = function (c, x, y, w, h, id, paint, opts) {
  var lay = realProfile.apply(R, arguments);
  drawn.push({ x: x, y: y, w: w, h: h, id: id, opts: opts || null, lay: lay });
  return lay;
};
function mine() { return drawn.filter(function (d) { return d.opts && d.opts.ship === G.ship; }); }
function look(tab) { G.closeYard(); G.openYard(tab); H.frame(16); drawn.length = 0; H.frame(16); return Sc.yardLayout(); }
function within(a, b) { return a.x >= b.x - 0.5 && a.y >= b.y - 0.5 && a.x + a.w <= b.x + b.w + 0.5 && a.y + a.h <= b.y + b.h + 0.5; }

console.log('\nC1. beside the window, where the card has the room');
dockAt(rich);
[[1440, 900], [1280, 720]].forEach(function (dm) {
  size(dm[0], dm[1]);
  var tag = dm.join('x');
  ['fit', 'buy', 'hull', 'crew'].forEach(function (tab) {
    var L = look(tab), d = mine()[0];
    ok(tag + ' ' + tab + ': she is drawn, by the hull card\'s drawing, as the ship she is', L.cardSide && mine().length === 1 && d.id === G.ship.hullId && !!d.lay,
       mine().length + ' drawings');
    ok(tag + ' ' + tab + ': from her side, from above and from ahead', !!d && !!d.lay && !!d.lay.top && !!d.lay.side && !!d.lay.front && d.opts.front === true);
    ok(tag + ' ' + tab + ': on the card, in the place the layout gives', !!d && !!L.ship && within(d, L.ship) && within(L.ship, L.card) && d.w >= 200 && d.h >= 90, d ? d.w + 'x' + d.h : '');
    var title = yardBoxes().filter(function (b) { return /^YOUR SHIP\b/.test(b.s); })[0];
    ok(tag + ' ' + tab + ': under her name, in type no smaller than 12 px', !!title && title.px >= 12 && title.s.indexOf(Combat.HULLS[G.ship.hullId].name.toUpperCase()) > 0 &&
       !!d && title.y1 <= d.y + 0.5, title ? title.s : 'no title');
    /* The card's words keep clear of her. */
    var words = yardBoxes().filter(function (b) { return b !== title && b.x0 >= L.card.x && b.x1 <= L.card.x + L.card.w; });
    ok(tag + ' ' + tab + ': and the card\'s words do not run over her', !!L.ship && words.every(function (b) { return b.y1 <= L.ship.y + 0.5 || b.y0 >= L.ship.y + L.ship.h - 0.5; }),
       L.ship ? words.filter(function (b) { return !(b.y1 <= L.ship.y + 0.5 || b.y0 >= L.ship.y + L.ship.h - 0.5); }).map(function (b) { return b.s; }).slice(0, 2).join(' | ') : 'no place for her');
  });
});

console.log('\nC2. in a narrow window, behind a button that says what it is');
[[1024, 768], [900, 600], [760, 640]].forEach(function (dm) {
  size(dm[0], dm[1]);
  var tag = dm.join('x');
  G.yard && (G.yard.shipView = false);
  var L = look('buy');
  var spot = G.hotspots.filter(function (h) { return /^YOUR SHIP/.test(h.hint || ''); })[0];
  var label = yardBoxes().filter(function (b) { return /^YOUR SHIP/.test(b.s); })[0];
  ok(tag + ': the card is inside the window and she is not drawn yet', !L.cardSide && mine().length === 0 && !L.ship);
  ok(tag + ': there is a button for her, labelled, in 12 px, inside the window', !!spot && !!label && label.px >= 12 &&
     spot.x >= L.win.x && spot.x + spot.w <= L.win.x + L.win.w && spot.y >= L.win.y && spot.y + spot.h <= L.win.y + L.win.h, label ? label.s : 'no label');
  var clash = label ? yardBoxes().filter(function (b) { return b !== label && b.x0 < spot.x + spot.w && b.x1 > spot.x && b.y0 < spot.y + spot.h && b.y1 > spot.y; }) : [];
  ok(tag + ': nothing is printed under it', clash.length === 0, clash.map(function (b) { return b.s; }).join(' | '));
  if (spot) spot.fn();
  H.frame(16); drawn.length = 0; H.frame(16);
  L = Sc.yardLayout();
  var d = mine()[0];
  ok(tag + ': pressed, she is drawn in the card\'s place, three views', mine().length === 1 && !!d.lay && !!d.lay.front && d.id === G.ship.hullId && !!L.ship && within(d, L.ship) && within(L.ship, L.card),
     mine().length + ' drawings');
  var back = G.hotspots.filter(function (h) { return /^ROW DETAILS/.test(h.hint || ''); })[0];
  ok(tag + ': and the button now says how to have the row\'s card back', !!back && yardBoxes().some(function (b) { return /^ROW DETAILS/.test(b.s) && b.px >= 12; }));
  H.key('v'); H.frame(16); drawn.length = 0; H.frame(16);
  ok(tag + ': V does the same as the button: the row\'s card is back', mine().length === 0 && !Sc.yardLayout().ship && yardBoxes().some(function (b) { return /^YOUR SHIP/.test(b.s); }));
  H.key('v'); H.frame(16); drawn.length = 0; H.frame(16);
  ok(tag + ': and again shows her', mine().length === 1);
  H.key('v'); H.frame(16);
});
size(1440, 900);

console.log('\nC3. a ship of your own design is drawn the same way');
var CH = global.CustomHull, SPl = global.ShipPlans;
var plan = SPl.fromHull('mule').plan; plan.name = 'Test Barge';
var reg = CH.register(plan);
ok('(a design is built)', reg.ok && CH.isCustom(reg.id), reg.why || reg.id);
var wasHull = G.ship.hullId;
G.ship.hullId = reg.id;
var Lc = look('fit'), dc = mine()[0];
ok('she is drawn under her own id, three views, inside the box', !!dc && dc.id === reg.id && !!dc.lay && !!dc.lay.front && !!Lc.ship && within(dc, Lc.ship), dc ? dc.id : 'not drawn');
ok('and named', yardBoxes().some(function (b) { return /^YOUR SHIP\b.*TEST BARGE/.test(b.s); }));
G.ship.hullId = wasHull;
G.closeYard();
R.drawHullProfile = realProfile;

/* ======================================================================= */
/* D. WHAT THE FIRST REVIEW LEFT. (That nothing in the window is printed
 * under 12 px, at five sizes, is test/textoverlap.test.js's.) */
console.log('\nD1. one thing on the shelf is one row');
/* Threshold Dock listed PHOTON PULSE LASER three times. The cause: the
 * equipment table keeps every id the game has ever shipped as a second
 * name for the same entry (pulse and c1pulse are phpulse), so that an old
 * save still means something, and the port's stock was read by walking the
 * table's names. Three names, one gun: not three in stock, and not three
 * offers that differ. */
var E = Combat.EQUIPMENT;
ok('(an old id is still the same thing under another name, as saves need)', E.c1pulse === E.phpulse && E.pulse === E.phpulse && E.beam === E.piint);
var twice = [], rowsTwice = [], byOwnId = true;
ports.forEach(function (port) {
  var seen = [];
  Combat.stockAt(G, port).forEach(function (e) {
    if (seen.indexOf(e.item) >= 0) twice.push(port.name + ': ' + e.item.name); else seen.push(e.item);
  });
  dockAt(port); G.closeYard(); G.openYard('buy'); H.frame(16);
  var labels = {};
  Sc.yardRows().forEach(function (r) {
    if (r.head) return;
    if (labels[r.label]) rowsTwice.push(port.name + ': ' + r.label); labels[r.label] = 1;
    var m = /^eq_(.+)$/.exec(r.icon || '');
    if (m && E[m[1]] && E[m[1]].id !== m[1]) byOwnId = false;
  });
  G.closeYard();
});
ok('no port\'s stock holds a thing twice', twice.length === 0, twice.length + ' repeats' + (twice.length ? ': ' + twice.slice(0, 3).join(' // ') : ''));
ok('no BUY list has two rows that read the same', rowsTwice.length === 0, rowsTwice.length + ' repeats' + (rowsTwice.length ? ': ' + rowsTwice.slice(0, 2).join(' // ') : ''));
ok('and each row sells the thing under its own id', byOwnId);
dockAt(rich);

console.log('\nD2. the wheel and the cursor stay together');
size(760, 640);
G.closeYard(); G.openYard('buy'); H.frame(16);
H.key('ArrowDown'); H.key('ArrowDown'); H.frame(16);
var L0 = Sc.yardLayout(), chosenAt = G.yard.sel, chosenRow = Sc.yardRows()[chosenAt].label;
ok('(a row is chosen with the keys, near the top of a long list)', G.yard.armed === true && Sc.yardRows().length > L0.perPage * 3, chosenRow);
for (var wn = 0; wn < 12; wn++) ev('wheel', L0.list.x + 30, L0.list.y + 30, { deltaY: 120 });
/* Enter at once, before a frame is drawn: the row it would have pressed
 * is the one chosen, which is no longer on the page. */
var purseD = G.ship.credits; forget();
H.key('Enter');
ok('Enter straight after the wheel presses nothing: the row chosen is off the page', !G.yardItem && G.ship.credits === purseD, String(G.yardItem));
H.frame(16);
var L1 = Sc.yardLayout();
ok('the list turned under the wheel', L1.first > chosenAt, 'first row ' + L1.first);
ok('the cursor came with it: it is on a row of the page', G.yard.sel >= L1.first && G.yard.sel < L1.first + L1.perPage && !Sc.yardRows()[G.yard.sel].head, G.yard.sel + ' on a page from ' + L1.first);
ok('and the list was not pulled back to where the cursor had been', L1.first === G.yardScroll && G.yardScroll > 0);
G.yardItem = null; forget();
/* Fresh from the wheel, with a frame drawn: the cursor is at rest. */
ev('wheel', L1.list.x + 30, L1.list.y + 30, { deltaY: 120 }); ev('wheel', L1.list.x + 30, L1.list.y + 30, { deltaY: 120 });
ev('wheel', L1.list.x + 30, L1.list.y + 30, { deltaY: 120 }); ev('wheel', L1.list.x + 30, L1.list.y + 30, { deltaY: 120 });
ev('wheel', L1.list.x + 30, L1.list.y + 30, { deltaY: 120 }); ev('wheel', L1.list.x + 30, L1.list.y + 30, { deltaY: 120 });
ev('wheel', L1.list.x + 30, L1.list.y + 30, { deltaY: 120 }); ev('wheel', L1.list.x + 30, L1.list.y + 30, { deltaY: 120 });
H.frame(16);
var L2 = Sc.yardLayout(), restRow = Sc.yardRows()[G.yard.sel];
ok('a row the wheel brought the cursor to is not a row chosen', G.yard.armed === false && G.yard.sel >= L2.first && G.yard.sel < L2.first + L2.perPage);
H.key('Enter'); H.frame(16);
/* (A row that cannot be pressed says its reason instead, as it always did.) */
ok('so Enter names it and presses nothing', !G.yardItem && G.ship.credits === purseD && (restRow.disabled ? said(/./) : said(/Enter again to choose it/)), lastSaid());
var namedAt = G.yard.sel;
H.key('Enter'); H.frame(16);
ok('and Enter again is that same row, in view', G.yard.sel === namedAt && G.ship.credits === purseD && (restRow.disabled ? !G.yardItem : !!G.yardItem), String(G.yardItem));
G.yardItem = null;
/* Back up: the cursor comes back up with the page. */
for (wn = 0; wn < 40; wn++) ev('wheel', L2.list.x + 30, L2.list.y + 30, { deltaY: -120 });
H.frame(16);
var L3 = Sc.yardLayout();
ok('wheeled back to the top, the cursor is on the page there too', L3.first === 0 && G.yard.sel < L3.perPage && !Sc.yardRows()[G.yard.sel].head, String(G.yard.sel));
/* The keys still turn the list to the cursor. */
H.key('End'); H.frame(16);
var L4 = Sc.yardLayout();
ok('End still takes the cursor to the last row and the list with it', G.yard.sel === Sc.yardRows().length - 1 && L4.first + L4.perPage === Sc.yardRows().length);

console.log('\nD3. the wheel does not turn the list under an open card');
[[760, 640], [1440, 900]].forEach(function (dm) {
  size(dm[0], dm[1]);
  var tag = dm.join('x');
  G.closeYard(); G.openYard('buy'); H.frame(16);
  var Lw = Sc.yardLayout();
  ev('wheel', Lw.list.x + 30, Lw.list.y + 30, { deltaY: 120 }); H.frame(16);
  var scrolled = G.yardScroll, all = Sc.yardRows(), item = null;
  all.forEach(function (r) { var it = eqOf(r); if (!item && it && r.preview) item = it.id; });
  G.yardItem = item; H.frame(16); H.frame(16);
  ok(tag + ': (the list was turned, and an item card is open over it)', scrolled > 0 && G.yardItem === item);
  var selW = G.yard.sel;
  ev('wheel', Lw.list.x + 30, Lw.list.y + 30, { deltaY: 120 });
  ev('wheel', Lw.list.x + 30, Lw.list.y + 30, { deltaY: -120 }); ev('wheel', Lw.list.x + 30, Lw.list.y + 30, { deltaY: -120 });
  ev('wheel', Lw.card.x + 30, Lw.card.y + Lw.card.h / 2, { deltaY: 120 });
  H.frame(16);
  ok(tag + ': the wheel over the list moves nothing', G.yardScroll === scrolled && G.yard.sel === selW && G.yardItem === item, scrolled + ' -> ' + G.yardScroll);
  ok(tag + ': and nothing is left to take it', Sc.wheelAt(Lw.list.x + 30, Lw.list.y + 30, 1) === false && Sc.wheelAt(Lw.card.x + 30, Lw.card.y + Lw.card.h / 2, 1) === false);
  G.yardItem = null; H.frame(16);
  ev('wheel', Lw.list.x + 30, Lw.list.y + 30, { deltaY: 120 }); H.frame(16);
  ok(tag + ': with the card shut the wheel turns the list again', G.yardScroll > scrolled);
});
if (shipyard) {
  size(760, 640); dockAt(shipyard); G.closeYard(); G.openYard('modules'); H.frame(16);
  var Lm = Sc.yardLayout();
  ev('wheel', Lm.list.x + 30, Lm.list.y + 30, { deltaY: 120 }); H.frame(16);
  var scM = G.yardScroll;
  G.yardModule = global.Construction.CRATES[0].id; H.frame(16); H.frame(16);
  ev('wheel', Lm.list.x + 30, Lm.list.y + 30, { deltaY: -120 }); H.frame(16);
  ok('nor under a crate card', G.yardScroll === scM && !!G.yardModule, scM + ' -> ' + G.yardScroll);
  G.yardModule = null; dockAt(rich);
}

console.log('\nD4. Esc held down closes one thing');
size(1440, 900);
G.closeYard(); G.openYard('buy'); H.frame(16);
var anItem = null; Sc.yardRows().forEach(function (r) { var it = eqOf(r); if (!anItem && it && r.preview) anItem = it.id; });
G.yardItem = anItem; H.frame(16);
keydown('Escape'); H.frame(16);
ok('Esc shuts the open card', G.yardItem === null && !!G.yard);
/* LOOKED AT AFTER EVERY REPEAT (2027-01-01, the second review). These two
 * checks sent six repeats and looked once, at the end. Without the fix
 * each repeat toggles the pause menu, so after an even number it was shut
 * again and the check passed with the fix taken out. */
var escBad = [];
for (var rp = 0; rp < 7; rp++) { keydown('Escape', { repeat: true }); H.frame(16); if (!G.yard || G.menu) escBad.push(rp + 1); }
ok('held, it does not go on to shut the window: not after any repeat', !!G.yard && !G.menu && escBad.length === 0, escBad.length ? 'wrong after repeat ' + escBad.join(', ') : '');
keyup('Escape');
keydown('Escape'); H.frame(16);
ok('let go and pressed again, it shuts the window', !G.yard && !G.menu);
escBad = [];
for (rp = 0; rp < 7; rp++) { keydown('Escape', { repeat: true }); H.frame(16); if (G.menu || G.yard) escBad.push(rp + 1); }
ok('held, it does not go on to open the pause menu: not after any repeat', !G.menu && !G.yard && escBad.length === 0, escBad.length ? 'the menu was up after repeat ' + escBad.join(', ') : '');
keyup('Escape');
keydown('Escape'); H.frame(16);
ok('let go and pressed again, it is the pause menu\'s, as anywhere', !!G.menu);
keyup('Escape');
G.menu = null; G.paused = false; H.frame(16);
/* Another key between: a held Esc that was let go without the keyup being
 * heard (the window lost the keyboard) must not swallow Esc for ever. */
G.openYard('buy'); H.frame(16);
keydown('Escape'); H.frame(16);
keydown('Escape'); H.frame(16);
ok('Esc pressed afresh with no keyup heard is still a press', !!G.menu);
keyup('Escape'); G.menu = null; G.paused = false; H.frame(16);

console.log('\nD5. the order sheet\'s NAME field goes when the tab changes');
if (shipyard) {
  dockAt(shipyard); G.closeYard(); G.openYard('hull'); H.frame(16);
  var toBuild = Combat.orderList(G, shipyard).filter(function (e) { return !e.why; })[0];
  function openName() {
    G.yardHull = toBuild.id; G.yardBuild = true; H.frame(16);
    var nr = Sc.yardRows().filter(function (r) { return /^  NAME:/.test(r.label); })[0];
    if (nr) nr.fn();
    H.frame(16);
    return Sc.editing();
  }
  ok('(the NAME field is up on the order sheet)', !!toBuild && openName());
  var crewTab = G.hotspots.filter(function (h) { return h.hint === 'CREW'; }).pop();
  if (crewTab) crewTab.fn();
  H.frame(16);
  ok('a click on another tab turns to it and puts the field away', G.yardTab === 'crew' && !Sc.editing(), G.yardTab + (Sc.editing() ? ', still editing' : ''));
  ok('and no field is drawn over the new tab', !yardBoxes().some(function (b) { return b.s === 'HER NAME'; }));
  keydown('ArrowDown'); H.frame(16);
  ok('the keys are the window\'s again', G.yard.armed === true);
  G.yardTab = 'hull'; H.frame(16);
  ok('(and up again)', openName());
  G.yardTab = 'fleet'; H.frame(16);
  ok('a tab turned by anything else puts it away too', !Sc.editing());
  G.yardBuild = false; G.yardOrder = null; G.yardHull = null;
  G.closeYard(); dockAt(rich);
}
console.log('\nD6. a dark port\'s refusal is said whole, inside the window');
/* It already was when this was written (2027-01-01): wrapped into the band
 * for what the yard says, two lines at every size. Held here so that it
 * stays so, at the port with the longest name in the system. */
var longest = ports.slice().sort(function (a, b) { return b.name.length - a.name.length; })[0];
dockAt(longest); longest.dark = true;
[[1440, 900], [1280, 720], [1024, 768], [900, 600], [760, 640]].forEach(function (dm) {
  size(dm[0], dm[1]);
  G.closeYard(); G.message = null; G.openYard('fit'); H.frame(16);
  var shut = G.hotspots.filter(function (h) { return h.hint === 'BUY'; }).pop();
  if (shut) shut.fn();
  H.frame(16); H.frame(16);
  var Ld = Sc.yardLayout(), tag = dm.join('x');
  var inBand = yardBoxes().filter(function (b) { return Ld.say && b.y0 >= Ld.say.y - 0.5 && b.y1 <= Ld.say.y + Ld.say.h + 0.5 && b.x0 >= Ld.say.x - 0.5 && b.x1 <= Ld.say.x + Ld.say.w + 0.5; });
  var whole = inBand.map(function (b) { return b.s; }).join(' ');
  ok(tag + ': a shut tab, clicked, keeps you on INDUSTRY and says why', G.yardTab === 'works' && !!Ld.say && whole.indexOf(longest.name + ' is DARK') === 0, whole.slice(0, 40));
  ok(tag + ': all of it, uncut, in 12 px or more', /pay her account up on INDUSTRY\.$/.test(whole) && whole.indexOf('\u2026') < 0 && inBand.every(function (b) { return b.px >= 12; }), whole.slice(-40));
  ok(tag + ': and the band is inside the window', !!Ld.say && Ld.say.x >= Ld.win.x && Ld.say.x + Ld.say.w <= Ld.win.x + Ld.win.w && Ld.say.y >= Ld.win.y && Ld.say.y + Ld.say.h <= Ld.win.y + Ld.win.h);
});
longest.dark = false; G.message = null; G.closeYard(); dockAt(rich);
size(1440, 900);

console.log('\nD7. on HULLS the card and the deal beside TRADE IN are about one ship');
/* Found in the look of 2027-01-01: the cursor was on the Mule Freighter,
 * the card gave the Mule's figures, and TRADE IN under it still bought
 * the Wren Shuttle, the last one clicked. */
(function () {
  var withHulls = ports.filter(function (p) { return Combat.hullsAt(p, G.t).filter(function (id) { return id !== G.ship.hullId; }).length >= 3; })[0];
  ok('(a floor with three hulls on it)', !!withHulls);
  if (!withHulls) return;
  dockAt(withHulls); G.closeYard(); G.yardBuild = false; G.yardHull = null; G.openYard('hull'); H.frame(16);
  function floor() { return Sc.yardRows().map(function (r, k) { return { r: r, k: k }; }).filter(function (q) { return q.r.hull && !q.r.disabled && q.r.preview; }); }
  function cardText() { var c = Sc.yardLayout().card; return yardBoxes().filter(function (b) { return b.x0 >= c.x && b.x1 <= c.x + c.w && b.y0 >= c.y && b.y1 <= c.y + c.h; }).map(function (b) { return b.s; }).join(' '); }
  var f = floor(), bad = [], said = 0;
  keydown('Home');
  for (var k = 0; k < 40 && G.yard.sel < f[f.length - 1].k; k++) {
    keydown('ArrowDown'); H.frame(16);
    var r = Sc.yardRows()[G.yard.sel];
    if (r.hull && r.preview) { said++; if (G.yardHull !== r.hull) bad.push(r.hull + ' against ' + G.yardHull); }
  }
  ok('the arrows choose the ship they stop on', said === f.length && bad.length === 0, said + ' of ' + f.length + (bad.length ? ': ' + bad[0] : ''));
  ok('and the card does not speak of another', !/buttons below are for/i.test(cardText()));
  /* The pointer crosses other rows on its way down to the button, so it
   * looks and does not choose; the card then says whose the button is. */
  var was = G.yardHull, L = Sc.yardLayout(), to = floor().filter(function (q) { return q.r.hull !== was; })[0];
  ev('mousemove', L.list.x + 40, L.list.y + (to.k - G.yardScroll) * L.pitch + 8); H.frame(16); H.frame(16);
  ok('the pointer passing over a row does not change the ship on the deal', G.yard.sel === to.k && G.yardHull === was, 'sel ' + G.yard.sel + ', ' + G.yardHull);
  ok('and the card names the ship the buttons are for', cardText().toUpperCase().indexOf('THE BUTTONS BELOW ARE FOR THE ' + Combat.HULLS[was].name.toUpperCase()) >= 0, cardText().slice(0, 130));
  click(L.list.x + 40, L.list.y + (to.k - G.yardScroll) * L.pitch + 8); H.frame(16); H.frame(16);
  ok('a click chooses her, and the line goes', G.yardHull === to.r.hull && !/buttons below are for/i.test(cardText()), String(G.yardHull));
  if (shipyard) {
    dockAt(shipyard); G.closeYard(); G.openYard('hull'); H.frame(16);
    var tb = Combat.orderList(G, shipyard).filter(function (e) { return !e.why; })[0];
    G.yardHull = tb.id; G.yardBuild = true; H.frame(16);
    keydown('Home');
    for (k = 0; k < 60; k++) keydown('ArrowDown');
    H.frame(16);
    ok('an order sheet that is up is not changed by the arrows on the way to it', G.yardBuild === true && G.yardHull === tb.id, G.yardHull + ' ' + G.yardBuild);
  }
  G.yardBuild = false; G.yardOrder = null; G.yardHull = null; G.closeYard(); dockAt(rich);
})();

console.log('\nD8. what a purchase changes is read before what it comes with');
(function () {
  dockAt(rich); G.closeYard(); G.openYard('buy'); H.frame(16);
  var k = Sc.yardRows().map(function (r, n) { return r.preview && !r.disabled && r.sub ? n : -1; }).filter(function (n) { return n >= 0; })[0];
  G.yard.sel = k; H.frame(16); H.frame(16);
  var c = Sc.yardLayout().card, bs = yardBoxes().filter(function (b) { return b.x0 >= c.x && b.x1 <= c.x + c.w; });
  var d = bs.filter(function (b) { return b.ink === '#7fe0a0' || b.ink === '#ff7a6b'; })[0];
  var first = Sc.yardRows()[k].sub.split(/\s+·\s+/)[0].trim(), w = bs.filter(function (b) { return b.s.trim() === first; })[0];
  ok('the coloured figures stand above the row\'s other words', !!d && !!w && d.y0 < w.y0, (d ? d.s + ' at ' + Math.round(d.y0) : 'none') + ', ' + (w ? w.s + ' at ' + Math.round(w.y0) : first + ' not found'));
  G.closeYard();
})();

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
