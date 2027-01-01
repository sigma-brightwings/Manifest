/* fleettab.test.js - the F5 FLEET tab (2026-12-12).
 *
 *     node test/fleettab.test.js
 *
 * Astra, playing: "we're supposed to be able to have a fleet, right?" The
 * fleet was real but listed only at a shipyard's FLEET tab. Pinned:
 *  - Fleet.overview, the rows the F5 tab draws, for 0, 1 and 3 ships: the
 *    ship you are flying first and marked; each other ship's name, hull,
 *    where she is (port and star, or under way), hull %, crew, hold and
 *    what she is doing (stored, on orders);
 *  - "berthed here" is the yard's own rule (Fleet.berthedWithYou) - the
 *    same port at THIS star, not under orders - and it says so in words:
 *    walk to her hatch. Anywhere else the row says where the door is.
 *  - with no other ship the tab says so honestly;
 *  - the tab is drawn on F5 through the real frame, and draws cleanly.
 *
 * Boots the real main.js headless, as start.test.js does.
 */
'use strict';
var fs = require('fs'), path = require('path');
var ROOT = path.resolve(__dirname, '..');

var pass = 0, fail = 0;
function check(n, c, d) {
  if (c) { pass++; console.log('  ok   ' + n + (d ? '   ' + d : '')); }
  else { fail++; console.log('  FAIL  ' + n + (d ? '   ' + d : '')); }
}

var noop = function () {};
var texts = [];
var ctx = new Proxy({
  measureText: function (t) { return { width: String(t).length * 6.2 }; },
  fillText: function (t) { texts.push(String(t)); },
  createLinearGradient: function () { return { addColorStop: noop }; },
  createRadialGradient: function () { return { addColorStop: noop }; },
  createPattern: function () { return null; },
  getImageData: function () { return { data: [] }; }
}, {
  get: function (o, k) { return k in o ? o[k] : noop; },
  set: function (o, k, v) { o[k] = v; return true; }
});
var listeners = {}, raf = [], clock = 0;
var canvas = {
  width: 1600, height: 900, style: {}, getContext: function () { return ctx; },
  addEventListener: function (n, f) { (listeners[n] = listeners[n] || []).push(f); },
  getBoundingClientRect: function () { return { left: 0, top: 0, width: 1600, height: 900 }; }
};
global.window = global;
global.innerWidth = 1600; global.innerHeight = 900; global.devicePixelRatio = 1;
global.addEventListener = function (n, f) { (listeners[n] = listeners[n] || []).push(f); };
global.performance = { now: function () { return clock; } };
global.location = { hash: '#kawartha' };
global.history = { replaceState: noop };
global.requestAnimationFrame = function (f) { raf.push(f); return raf.length; };
/* createElement hands out its OWN canvas: shared with the view, an
 * offscreen buffer sized to 200 px (portraits, icons) shrank the whole
 * frame to 200 px wide and every row of the tab was clipped to nothing. */
global.document = { readyState: 'complete', getElementById: function () { return canvas; },
                    addEventListener: noop,
                    createElement: function () {
                      return { width: 1, height: 1, style: {}, getContext: function () { return ctx; },
                               addEventListener: noop, toDataURL: function () { return ''; } };
                    } };
var store = {};
global.localStorage = {
  getItem: function (k) { return store[k] === undefined ? null : store[k]; },
  setItem: function (k, v) { store[k] = String(v); },
  removeItem: function (k) { delete store[k]; }
};
var errors = [];
var origErr = console.error;
console.error = function () { errors.push([].slice.call(arguments).join(' ')); origErr.apply(console, arguments); };
var html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
var srcs = [];
html.replace(/<script[^>]*src="([^"]+)"/g, function (_, s) { srcs.push(s); return _; });
srcs.filter(function (s) { return !/gl\.js$|npcgl\.js$|embedder\.js$/.test(s); })
    .forEach(function (s) { require(path.join(ROOT, s)); });

var G = global.Game, F = global.Fleet, C = global.Combat;
function frame() { clock += 16; var f = raf.pop(); raf.length = 0; if (f) f(clock); }
function key(k) {
  (listeners.keydown || []).forEach(function (fn) {
    fn({ key: k, code: k, preventDefault: noop, stopPropagation: noop, target: {} });
  });
}
/* The F5 FLEET tab, drawn by the real frame; what it wrote. */
function fleetTexts() {
  G.viewMode = 'cockpit';
  if (G.shipTab !== 'fleet') key('F5');
  G.shipTab = 'fleet';
  var e0 = errors.length;
  texts.length = 0;
  frame();
  return { texts: texts.slice(), errors: errors.slice(e0) };
}
function has(tx, re) { return tx.some(function (t) { return re.test(t); }); }

G.newGame('kawartha');
G.tutorial = null;                    // his card is not what is under test
G.title = null; G.menu = null;
var port = G.sys.byId[G.ship.docked];
check('a new career, docked at ' + port.name, !!port);

/* A parked hull, the way Combat.takeCommand parks one. */
function parkedShip(hullId, name, portId, portName, star, starName) {
  var s = { hullId: hullId, cargo: {}, fit: {}, crew: [] };
  C.initShip(s);
  var rec = F.record(s, portId, name);
  rec.id = 'ft-' + name;
  rec.portName = portName; rec.star = star; rec.starName = starName;
  rec.berthTo = rec.wagesTo = G.t + 30 * 86400;
  return F.add(G, rec);
}

/* ---- 0 ships ---------------------------------------------------------------- */
console.log('--- no other ship ---');
G.fleet = [];
var ov = F.overview(G, G.sys, G.t);
check('the overview has the ship you fly, and no others', ov.flying && ov.ships.length === 0);
check('the flying row says where and that you are flying her',
      /docked at /.test(ov.flying.where) && ov.flying.doing === 'flying her now' && ov.flying.hullName === 'Talon Courier',
      JSON.stringify(ov.flying));
check('...with her hull, crew and hold', ov.flying.condition === 100 && ov.flying.crew === 0 && /hold empty/.test(ov.flying.hold),
      ov.flying.condition + '% ' + ov.flying.hold);
var d0 = fleetTexts();
check('F5 FLEET draws cleanly', d0.errors.length === 0, d0.errors[0]);
check('...marking the ship you are flying', has(d0.texts, /YOU ARE FLYING HER/));
check('...and says honestly there is no other', has(d0.texts, /^You own no other ship\./));

/* ---- 1 ship, at this port --------------------------------------------------- */
console.log('--- one other ship, on this clamp ---');
var kes = parkedShip('trader', 'Peregrine', port.id, port.name, G.here.id, G.here.name);
kes.hullHp = C.HULLS.trader.hullMax / 2;
kes.cargo = { grain: 12 };
kes.crew = [{ name: 'A' }, { name: 'B' }];
ov = F.overview(G, G.sys, G.t);
var r1 = ov.ships[0];
check('one row, her name and hull', ov.ships.length === 1 && r1.name === 'Peregrine' && r1.hullName === C.HULLS.trader.name,
      JSON.stringify(r1));
check('where: this port, this star', r1.where === port.name + ', ' + G.here.name, r1.where);
check('condition, crew and hold', r1.condition === 50 && r1.crew === 2 && /^12 t aboard \(grain\)/.test(r1.hold), r1.hold);
check('doing: stored', /^stored/.test(r1.doing), r1.doing);
check('BERTHED HERE, by the yard\'s own rule', r1.berthedHere === true && F.berthedWithYou(G, kes));
check('...and the row says to walk to her hatch', /berthed here — walk to her hatch/.test(r1.command), r1.command);
var d1 = fleetTexts();
check('drawn: her row and BERTHED HERE', d1.errors.length === 0 && has(d1.texts, /^(› )?PEREGRINE .*BERTHED HERE/), d1.errors[0]);
check('drawn: "walk to her hatch"', has(d1.texts, /walk to her hatch/));
check('the tab is read-only: F5 FLEET takes command of nobody', G.ship.hullId === 'talon' && F.byId(G, kes.id));

/* ---- 3 ships ------------------------------------------------------------------ */
console.log('--- three other ships ---');
var other = G.sys.ports.filter(function (p) { return p.id !== port.id && p.market; })[0];
var far = parkedShip('talon', 'Wren', 'b7', 'Far Haven', 'sX', 'Elsewhere');
/* The same port id at ANOTHER star is not here (port ids are per system). */
far.port = port.id;
var run = parkedShip('talon', 'Pilgrim', port.id, port.name, G.here.id, G.here.name);
run.order = { toId: other.id, toName: other.name, t0: G.t, cruise: 5 * 3600 };
ov = F.overview(G, G.sys, G.t);
var byName = {};
ov.ships.forEach(function (r) { byName[r.name] = r; });
check('three rows', ov.ships.length === 3, ov.ships.map(function (r) { return r.name; }).join(', '));
check('Peregrine is still berthed here', byName.Peregrine.berthedHere);
check('Wren is at another star: where says so, and she is not "here" though her port id matches',
      byName.Wren.where === 'Far Haven, Elsewhere' && !byName.Wren.berthedHere && !F.berthedWithYou(G, far), byName.Wren.where);
check('...and her row says where the door is', /to take command, walk to her hatch where she's berthed/.test(byName.Wren.command));
check('Pilgrim is under way, on orders, with an ETA, and not "here"',
      /under way → /.test(byName.Pilgrim.where) && /^on orders: alongside .* in 5\.0 h/.test(byName.Pilgrim.doing) &&
      !byName.Pilgrim.berthedHere, byName.Pilgrim.where + ' / ' + byName.Pilgrim.doing);
var d3 = fleetTexts();
check('drawn: all three, cleanly', d3.errors.length === 0 && ['PEREGRINE', 'WREN', 'PILGRIM'].every(function (n) {
  /* The chosen ship's row leads with a chevron (2026-12-23, wingtab.test.js). */
  return has(d3.texts, new RegExp('^(› )?' + n + ' '));
}), d3.errors[0]);
check('drawn: only one BERTHED HERE', d3.texts.filter(function (t) { return /BERTHED HERE/.test(t); }).length === 1);

/* Off the clamp, nobody is berthed with you. */
global.Sim.undockShip(G.ship, G.sys, G.t, 0.003); G.ship.arrival = null;
ov = F.overview(G, G.sys, G.t);
check('undocked: nothing is "berthed here", and the flying row says in flight',
      ov.ships.every(function (r) { return !r.berthedHere; }) && /^in flight/.test(ov.flying.where), ov.flying.where);

/* Tab cycles to it (Screens.SHIP_TABS), after WEAPONS since 2027-01-01. */
G.shipTab = 'weapons';
key('Tab');
check('Tab goes from WEAPONS to FLEET', G.shipTab === 'fleet', G.shipTab);
key('Tab');
check('...then SURVEY', G.shipTab === 'survey', G.shipTab);
key('Tab');
check('...then NOTES', G.shipTab === 'notes', G.shipTab);
key('Tab');
check('...then DECKS, her deck map (2026-12-22)', G.shipTab === 'decks', G.shipTab);
key('Tab');
check('...and round to SHIP & CARGO', G.shipTab === 'status', G.shipTab);

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
