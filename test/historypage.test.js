/* historypage.test.js - the encyclopedia's HISTORY pages, as drawn (2026-12-16).
 *
 *     node test/historypage.test.js
 *
 * legends.test.js counts a page's characters. Drawn at 1024x600, a fully
 * heard page still lost its last lines, because a portrait square with
 * nothing to show took the top 60% of the card. Astra: nothing on these
 * pages is to be cut off. So this one draws them, at the smallest window
 * electron/main.js allows, and looks for every word. */
var H = require('./headless-boot.js');
var pass = 0, fail = 0;
function check(n, c, d) { if (c) { pass++; console.log('  ok   ' + n + (d ? '   ' + d : '')); } else { fail++; console.log('  FAIL ' + n + (d ? '   ' + d : '')); } }
H.start();
var G = H.G, Leg = global.Legends, Cat = global.Catalogue;
var texts = [], rows = [];
var ctx = new Proxy({ globalAlpha: 1 }, {
  get: function (t, k) {
    if (k in t) return t[k];
    if (k === 'measureText') return function (s) { return { width: String(s).length * 6.6 }; };
    if (k === 'createLinearGradient' || k === 'createRadialGradient') return function () { return { addColorStop: function () {} }; };
    if (k === 'fillText') return function (s, x, y) { texts.push(String(s)); rows.push(y); };
    return function () {};
  }, set: function (t, k, v) { t[k] = v; return true; }
});
function words(s) { return s.replace(/[“”]/g, ' ').split(/\s+/).filter(Boolean); }

G.showCatalogue = true;
Object.keys(Leg.KEY_OF).forEach(function (t) { Leg.note(G, t); });
var gs = Cat.groups(G), gi = -1;
gs.forEach(function (g, i) { if (g.id === 'history') gi = i; });
check('the HISTORY tab is there', gi >= 0);
var cut = [], foot = 0, quotes = [];
gs[gi].items.forEach(function (e, i) {
  G.catalogue = { group: gi, sel: i, scroll: 0 };
  texts = []; rows = [];
  global.Screens.drawCatalogue(ctx, 900, 600);
  foot = Math.max(foot, Math.max.apply(null, rows));
  var page = words(texts.join(' ')).join(' ');
  var lost = e.prose.split('\n').filter(function (l) { return page.indexOf(words(l).join(' ')) < 0; });
  if (lost.length) cut.push(e.name + ' (' + lost.length + ' lines)');
  if (/-said$/.test(e.id) && /””|““/.test(texts.join(' '))) quotes.push(e.name);
});
check('every line of every page is drawn at 900x600, with everything heard', cut.length === 0, cut.join(', '));
check('and inside the window', foot < 584, foot + '');
check('each thing said has its own quote marks, never doubled', quotes.length === 0, quotes.join(', '));

H.frame(); H.frame();
check('the pip board is not drawn over the encyclopedia', H.texts.indexOf('CATALOGUE') >= 0 && H.texts.indexOf('WEP') < 0);
G.showCatalogue = false; H.frame();
check('and comes back when it is shut', H.texts.indexOf('WEP') >= 0);
console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
