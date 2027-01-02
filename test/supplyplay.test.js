/* supplyplay.test.js - a war's supply lines in the whole game (2027-01-01):
 * the board over the star chart by key and by mouse, a works of your own under
 * each of the three rules, and a load signed for and brought.
 *
 *     node test/supplyplay.test.js
 */
'use strict';
const H = require('./headless-boot.js');
const G = H.G, Wars = global.Wars, Su = global.Supply, Sc = global.Screens, Wk = global.Works, St = global.Stations;
let pass = 0, fail = 0;
function ok(c, m) { if (c) { pass++; } else { fail++; console.log('FAIL  ' + m); } }
const text = function () { return (H.texts || []).join('\n'); }, DAY = 86400;
const cv = global.document.getElementById('canvas');
function size(w, h) {
  cv.width = w; cv.height = h; global.innerWidth = w; global.innerHeight = h;
  (H.listeners.resize || []).forEach(function (f) { f({}); });
  H.frame(16);
}
/* Text laid over text, or out of the window. */
function clashes(w, h) {
  const b = (H.textBoxes || []).slice(), out = [];
  for (let i = 0; i < b.length; i++) {
    if (b[i].x1 > w + 1 || b[i].y1 > h + 1) out.push('off: ' + b[i].s);
    for (let j = i + 1; j < b.length; j++) {
      const ox = Math.min(b[i].x1, b[j].x1) - Math.max(b[i].x0, b[j].x0), oy = Math.min(b[i].y1, b[j].y1) - Math.max(b[i].y0, b[j].y0);
      if (ox > 2 && oy > 2) out.push(b[i].s + ' / ' + b[j].s);
    }
  }
  return out;
}

H.start('front0'); G.tutorial = null;
for (let i = 0; i < 3; i++) H.frame(16);
ok(G.warRules === 'lines', 'a career opens under Supply lines');
/* ---- at peace --------------------------------------------------------------- */
G.openStarMap ? G.openStarMap() : H.key('F6'); H.frame(16);
H.key('w'); H.frame(16);
ok(G.starMap && !G.starMap.war && !/SUPPLY LINES/.test(text()), 'with no war on there is no board and no button for one');
H.key('Escape');

/* ---- a war ------------------------------------------------------------------- */
Wars.summaries(G.galaxy);
const w = Wars.history(G.galaxy, G, 3 * Wars.YEAR).wars[0], front = G.galaxy.stars.find(function (s) { return s.id === w.star; });
G.t = w.t0 + 40 * DAY;
G.enterSystem(front, { fresh: true });
const port = G.sys.ports.filter(function (p) { return p.market && !p.market.blackMarket && p.market.rows.alloys && !p.surface && p.docking; })[0];
G.ship.docked = port.id; G.ship.credits = 1e6; G.ship.cargoCap = 9999; G.menu = null; G.panel = 0; G.market = null;
H.frame(16);
[[1440, 900], [1280, 720], [1024, 768], [900, 600]].forEach(function (z) {
  size(z[0], z[1]); H.boxes = true;
  if (!G.starMap) H.key('F6');
  G.starMap.war = null; H.frame(16);
  ok(/SUPPLY LINES  W/.test(text()), z + ': the chart has a button for it');
  H.key('w'); H.frame(16);
  ok(!!G.starMap.war && /THE WAR FOR/.test(text()) && Su.LINES.every(function (l) { return H.texts.filter(function (s) { return s === l.name; }).length >= 2; }), z + ': W opens the board, both sides, four lines each');
  for (let n = 0; n < 8; n++) {
    G.starMap.war.side = n >> 2; G.starMap.war.row = n & 3; H.textBoxes = []; H.frame(16);
    const c = clashes(z[0], z[1]);
    ok(!c.length, z + ' row ' + n + ': nothing printed over anything (' + c.slice(0, 2).join('; ') + ')');
    ok(/TO (CUT|OPEN|FILL) IT/.test(text()) && !/NaN|undefined/.test(text()), z + ' row ' + n + ': and it says what to do about it');
  }
});
H.boxes = false; size(1440, 900); G.starMap.war.side = 0; G.starMap.war.row = 0; H.frame(16);
H.key('ArrowDown'); ok(G.starMap.war.row === 1, 'down is the next line');
H.key('ArrowUp'); H.key('ArrowUp'); ok(G.starMap.war.row === 3, 'up goes round');
H.key('ArrowRight'); ok(G.starMap.war.side === 1, 'and across is the other side');
const spot = function (re) { H.frame(16); return G.hotspots.filter(function (h) { return re.test(h.hint || ''); }).pop(); };
const f = spot(/^Fuel: /);
f.fn(); ok(G.starMap.war.row === 0, 'a line can be clicked');
/* Somewhere else to go: Enter lays the course. */
const far = [0, 1].map(function (s) { return Su.linesAt(G.galaxy, G, w, [w.att, w.def][s], G.t).map(function (l, r) { return { s: s, r: r, l: l }; }); }).flat()
  .filter(function (x) { return x.l.from && x.l.from.star !== G.here.id; })[0];
G.starMap.war.side = far.s; G.starMap.war.row = far.r; H.frame(16);
ok(!!spot(/^PLOT /), 'it can be plotted from the board');
H.key('Enter'); H.frame(16);
ok(!G.starMap.war && G.starMap.list[G.starMap.sel].to.id === far.l.from.star, 'Enter goes back to the chart with that star chosen');
H.key('w'); H.key('Escape'); ok(G.starMap && !G.starMap.war, 'Esc closes the board and not the chart');
/* Headlines: the war is news. */
const odds = JSON.stringify(Wars.history(G.galaxy, G, 3 * Wars.YEAR).wars);
G.warRules = 'headlines'; H.frame(16); H.key('w'); H.frame(16);
ok(!G.starMap.war && !/SUPPLY LINES/.test(text()) && /WAR:/.test(text()), 'under Headlines there is no board, only the news');
ok(JSON.stringify(Wars.history(G.galaxy, G, 3 * Wars.YEAR).wars) === odds, 'and it is the same war');
G.warRules = 'tonnes'; H.frame(16); H.key('w'); H.frame(16);
ok(/IT BURNS/.test(text()), 'the Quartermaster also sees the tonnes');
H.key('Escape'); H.key('Escape');
/* In the options. */
G.menu = { page: 'options', sel: 0, edit: null, note: null }; H.frame(16);
ok(/War rules/.test(text()) && /Quartermaster/.test(text()), 'the options have the rules');
const row = spot(/War rules/); if (row) { row.fn(); ok(G.warRules === 'headlines', 'and change them'); }
G.menu = null; G.warRules = 'lines';

/* ---- a works of your own ------------------------------------------------------- */
const home = G.sys, host = home.bodies.filter(function (b) { return b.kind === 'moon' || b.kind === 'planet'; })[2];
const st = { id: 'play1', name: 'Longfuse Arsenal', star: G.here.id, starName: G.here.name, type: 'arsenal', typeName: 'Arsenal', kind: 'orbital', host: host.id, hostName: host.name,
  orbit: { parent: host.id, a: host.radius * 1.8, e: 0, inc: 0, lan: 0, argp: 0, m0: 0 },
  crates: ['armsline', 'warehouse', 'quarters'], order: [0, 1, 2], rates: { unpack: 1.5, ferry: 1 }, foundN: 3, added: [], recs: [],
  startedAt: G.t - 40 * DAY, hand: { 0: G.t - 30 * DAY, 1: G.t - 30 * DAY, 2: G.t - 30 * DAY }, crew: [], licence: null, faction: null, crawler: {}, stock: {}, seedKey: 'play', announced: true, seized: false };
G.stations = [st]; St.inject(G, home, G.here.id);
G.ship.docked = home.byId[St.portId(st)].id; G.ship.cargo = {};
for (let i = 0; i < 40; i++) H.frame(16);
ok(st.rules === 'lines', 'a works of yours is under the career\'s rules');
ok((G.warDeeds || []).some(function (e) { return e.act === 'spare' && e.line === 'missiles'; }), 'and stands by for the side whose space it is in');
G.t += 3 * DAY; H.frame(16);
G.openYard('works'); H.frame(16); H.frame(16);
const find = function (re) { return Sc.yardRows().findIndex(function (r) { return re.test(r.label); }); };
const line = Sc.yardRows()[find(/YOUR LINE/)];
ok(line && /buys her own feed|stopped: no motors/.test(line.sub) && find(/FEED IT/) < 0, 'its page asks for no feed (' + (line && line.sub) + ')');
if (find(/TAKE MUNITIONS/) >= 0 && !Sc.yardRows()[find(/TAKE MUNITIONS/)].disabled) {
  const cr = G.ship.credits; G.yard.sel = find(/TAKE MUNITIONS/); H.frame(16); H.key('Enter'); H.frame(16);
  ok(G.ship.cargo.munitions > 0 && cr - G.ship.credits === G.ship.cargo.munitions * Wk.feedCost('arsenal'), 'what it made is yours for the price of its feed');
}
const wk0 = St.forecast(st).market; G.warRules = 'headlines'; H.frame(16); H.frame(16);
ok(St.forecast(st).market > wk0 && find(/FEED IT/) < 0, 'under Headlines it sells your half for you, in her weekly pay');
G.warRules = 'tonnes'; H.frame(16); H.frame(16);
ok(find(/FEED IT/) >= 0 && St.forecast(st).market === wk0, 'and as Quartermaster its bins are yours to fill');
G.closeYard(); G.warRules = 'lines'; G.stations = [];

/* ---- a load signed for ---------------------------------------------------------- */
G.ship.docked = port.id; G.ship.cargoCap = 50; G.ship.cargo = {};
const at = G.sys.ports.filter(function (p) { return p.market; }).map(function (p) {
  return { p: p, o: global.Missions.boardAt(p, G.sys, G.galaxy, G.here, G.t, G).filter(function (o) { return o.warLine; })[0] };
}).filter(function (x) { return x.o; })[0];
ok(!!at, 'a port at war posts a load for the line its side has least of');
if (at) {
  const o = at.o, short = Su.shortest(G.galaxy, G, w, global.Warfront.here(G.sys, G.t).side, G.t);
  ok(o.warLine === short.id && o.tonnes === 30 && o.bring && o.toPortId === at.p.id && o.deadline - G.t <= 20 * DAY + 1, 'sized to your hold, twenty days to bring it (' + o.text + ')');
  ok(/^Bring 30t/.test(o.text) && /wants 30 tonnes/.test(o.desc) && !/no hull/.test(o.desc), 'and it reads as something wanted, not something to haul (' + o.desc + ')');
  ok(o.pay > global.Economy.priceAt(at.p, o.cid, G.t).sell * o.tonnes, 'and it pays over the counter\'s price');
  G.ship.docked = at.p.id; G.ship.cargo[o.cid] = 30;
  const cr = G.ship.credits, n = (G.warDeeds || []).length, r = global.Missions.accept(G, o, { say: function () {}, sound: function () {} });
  ok(r.ok && G.ship.credits > cr && !(G.missions || []).some(function (m) { return m.id === o.id; }), 'with the goods already aboard it is settled at the desk');
  ok((G.warDeeds || []).slice(n).some(function (e) { return e.kind === 'line' && e.act === 'add' && e.line === o.warLine; }), 'and the line is the longer for it');
  ok(!global.Missions.boardAt(at.p, G.sys, G.galaxy, G.here, G.t, G).some(function (x) { return x.id === o.id && !(G.doneMissions || {})[x.id]; }), 'once');
}
console.log(pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
