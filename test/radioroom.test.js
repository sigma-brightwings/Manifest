/* radioroom.test.js — walk up to the FTL radio and press E (2026-12-19).
 *
 * Astra: "FTL radio should be an instrument you interact with on the top
 * deck", and "make sure it is a reachable room on all models and that the
 * console opens its own window which you can't really easily get to from
 * the F 1-F12 menus."
 *
 * shipdeck.test.js holds the room (every hull, reached on foot) and
 * radio.test.js holds the window's rules. What is held HERE is the join,
 * through the real main.js:
 *
 *  - no F-key opens it; E at the set does, and it draws cleanly;
 *  - while it is up the keyboard is the radio's;
 *  - a save made with it open holds no trace of it;
 *  - it shuts when you are no longer on the deck (it must never float over
 *    the cockpit);
 *  - aboard somebody else's ship her radio refuses in words, and your
 *    window stays shut.
 *
 * Boots the real main.js headless, as fleettab.test.js does. Somebody
 * else's ship is boarded the way a player boards her: out onto the station
 * deck, up to her berth, E.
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
function key(k, repeat) {
  (listeners.keydown || []).forEach(function (fn) {
    fn({ key: k, code: k, repeat: !!repeat, preventDefault: noop, stopPropagation: noop, target: {} });
  });
}
/* A press of the left button at a point on the canvas. */
function click(x, y) {
  (listeners.mousedown || []).forEach(function (fn) {
    fn({ clientX: x, clientY: y, button: 0, buttons: 1, preventDefault: noop, stopPropagation: noop, target: canvas });
  });
}
G.newGame('kawartha'); G.tutorial = null; G.title = null; G.menu = null;
frame();
function standUp() { G.walk = null; G.panel = 0; G.viewMode = 'cockpit'; key('o'); frame(); return !!G.walk; }
function atRadio() {
  var it = G.walk.plan.items.filter(function (i) { return i.kind === 'radio'; })[0];
  if (!it) return null;
  G.walk.x = it.x; G.walk.z = it.counter[3] + 0.4; G.walk.yaw = Math.PI; G.walk.pitch = 0;
  frame(); return it;
}
function has(re) { return texts.some(function (t) { return re.test(t); }); }

console.log('your own radio');
['F1', 'F2', 'F3', 'F4', 'F5', 'F6', 'F7', 'F8', 'F9', 'F10', 'F11', 'F12'].forEach(function (f) { key(f); frame(); });
check('no F-key opens the radio', !G.radio);
G.panel = 0;
check('you can stand up', standUp());
var it = atRadio();
/* Where the F-key bar's icons are, before the window is up: they are still
 * drawn under it. */
var barSpots = (G.hotspots || []).map(function (s) { return [s.x + s.w / 2, s.y + s.h / 2]; });
check('standing at it, the thing in front of you is the FTL radio', !!it && G.walk.near === it && it.label === 'FTL radio');
key('e'); texts.length = 0; var e0 = errors.length; frame();
check('E opens its window, drawn cleanly', !!G.radio && has(/FTL RADIO/) && has(/No mail/) && errors.length === e0);
var x0 = G.walk.x, z0 = G.walk.z, pn = G.panel;
key('F4'); key('w'); frame(); frame();
check('while it is up the keyboard is the radio\'s: no panel changes and you do not walk off',
      !!G.radio && G.panel === pn && G.walk.x === x0 && G.walk.z === z0);
/* THE MOUSE AS WELL (2026-12-20, the branch's review). The window lets the
 * pointer go, and the F-key bar is drawn live beneath it: a click on an
 * icon paged the instrument under the window with the window still up and
 * the keyboard still the radio's. */
barSpots.forEach(function (q) { click(q[0], q[1]); frame(); });
check('and so is the mouse: a click where the F-key bar is pages nothing under it',
      barSpots.length > 0 && !!G.radio && G.panel === pn && !G.menu, barSpots.length + ' places clicked, panel ' + G.panel);
/* A HELD E (same review). E opens it and E shuts it, and a key held past
 * the repeat delay sent both in turn: the window flickered, and stayed
 * open or shut by chance. */
key('e', true); key('e', true); key('e', true); frame();
check('a held E does not shut it again', !!G.radio);
key('Tab'); texts.length = 0; frame();
check('Tab shows the call list', !!G.radio && G.radio.tab === 'calls' && has(/No call signs on file/));
/* Review focus 5: this slice saves nothing. */
check('a save made now holds no trace of the window', JSON.stringify(global.Save.snapshot(G)).indexOf('"radio"') < 0);
key('Escape'); frame();
check('Esc shuts it and leaves you standing there', !G.radio && !!G.walk && !G.menu);
key('e'); frame(); var upAgain = !!G.radio;
key('e'); frame(); var shutByE = !G.radio;
key('e', true); frame(); key('e', true); frame(); key('e', true); frame();
check('E shuts it too, and held on after that does not open it again', upAgain && shutByE && !G.radio);
/* Review focus 3: the walk ends some other way. */
key('e'); frame();
var wasUp = !!G.radio;
G.walk = null; frame();
check('and it shuts by itself when you are no longer on the deck', wasUp && !G.radio);
/* The same, before a frame has had the chance to shut it: the first key
 * after the deck is gone is the game's, not a window's nobody can see. */
standUp(); atRadio(); key('e'); frame();
var wasUp2 = !!G.radio, p0 = G.panel;
G.walk = null; G.viewMode = 'cockpit'; key('F4');
check('a key pressed once the deck is gone is not swallowed by a window you cannot see',
      wasUp2 && !G.radio && G.panel !== p0, 'panel ' + p0 + ' -> ' + G.panel);
G.panel = 0;

/* Review focus 4. Boarded for real: boardAtBerth is behind E at her berth. */
console.log('somebody else\'s radio');
G.walk = null; G.panel = 0; G.menu = null; G.startWalk(); frame();
var berths = G.walk ? G.walk.plan.items.filter(function (i) { return i.kind === 'other'; }) : [];
check('there is a ship moored here to board', berths.length > 0);
var hers = berths[0], found = false;
if (hers) {
  for (var dx = -2; dx <= 2.01 && !found; dx += 0.2) for (var dz = -2; dz <= 2.01 && !found; dz += 0.2) {
    G.walk.x = hers.x + dx; G.walk.z = hers.z + dz; G.walk.yaw = Math.atan2(-dx, -dz); frame();
    found = G.walk.near === hers;
  }
  key('e'); frame();
}
check('E at her berth takes you aboard her', !!G.aboard && !!G.walk && !!G.walk.ship);
if (G.aboard) {
  /* Her radio may be a deck up; ask every deck of her plan. */
  var rit = atRadio();
  check('she has a radio where you came aboard', !!rit && G.walk.near === rit);
  texts.length = 0; key('e'); frame(); frame();
  check('her radio refuses in words, and your window stays shut', !G.radio && has(/Her radio/));
}

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
