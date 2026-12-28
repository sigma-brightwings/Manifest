/* tutorialgate.test.js - does Halloway actually check? (2026-12-12)
 *
 *     node test/tutorialgate.test.js
 *
 * Astra's playtest: the tutorial "doesn't check whether or not you complete
 * any of the requests" - she "just pressed next a bunch of times". Her
 * career was not the usual one: opened with an explicit { easy, mining }
 * through Game.newGame, the ship then moved to a mining station. Pinned:
 *
 *  - A NORMAL NEW CAREER (the title card's New career: the Talon at home,
 *    Halloway on the channel) gates every task lesson on its done(). Driven
 *    through the real main.js frame loop, headless: each task lesson HOLDS
 *    through sixty idle frames, and PASSES when the real thing is done with
 *    the game's own keys and functions (the market's keys, U, ], the dock,
 *    Missions.accept, held W, the arrow keys, a prograde burn). Once on an
 *    orbital start (kawartha) and once on a ground start (tut-0, which has
 *    the CLIMB lesson).
 *  - AN EXPLICIT START HAS NO LESSONS. It is "taken at its word" (main.js
 *    newGame); with the lessons on, docking anywhere but his "home" passed
 *    LAUNCH, LOCK and AUTODOCK in one frame - which is what she saw.
 *  - A SKIP IS SAID TO BE A SKIP. SKIP STEP on a task card moves on, and
 *    the next card says it was skipped and does not claim it was done
 *    ("Docked." in flight, "Signed." with nothing signed); the log counts
 *    the skips.
 *
 * Boots the real main.js in index.html's own script order, as start.test.js
 * does, so nothing here is a second copy of the new-career path.
 */
'use strict';
var fs = require('fs'), path = require('path');
var ROOT = path.resolve(__dirname, '..');

var pass = 0, fail = 0;
function check(n, c, d) {
  if (c) { pass++; console.log('  ok   ' + n + (d ? '   ' + d : '')); }
  else { fail++; console.log('  FAIL  ' + n + (d ? '   ' + d : '')); }
}

/* ---- a headless page (start.test.js's) ----------------------------------- */
var noop = function () {};
var ctx = new Proxy({
  measureText: function (t) { return { width: String(t).length * 6.2 }; },
  fillText: noop,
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
global.document = { readyState: 'complete', getElementById: function () { return canvas; },
                    addEventListener: noop, createElement: function () { return canvas; } };
var store = {};
global.localStorage = {
  getItem: function (k) { return store[k] === undefined ? null : store[k]; },
  setItem: function (k, v) { store[k] = String(v); },
  removeItem: function (k) { delete store[k]; }
};
var html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
var srcs = [];
html.replace(/<script[^>]*src="([^"]+)"/g, function (_, s) { srcs.push(s); return _; });
srcs.filter(function (s) { return !/gl\.js$|npcgl\.js$|embedder\.js$/.test(s); })
    .forEach(function (s) { require(path.join(ROOT, s)); });

var G = global.Game, T = global.Tutorial, Sim = global.Sim, V = global.V, Eco = global.Economy,
    M = global.Missions, C = global.Combat;
check('the game booted', !!G && !!T && !!G.ship);

function frame() { clock += 16; var f = raf.pop(); raf.length = 0; if (f) f(clock); }
function frames(n) { for (var i = 0; i < n; i++) frame(); }
function key(k, o) {
  (listeners.keydown || []).forEach(function (fn) {
    fn(Object.assign({ key: k, code: k, preventDefault: noop, stopPropagation: noop, target: {} }, o || {}));
  });
}
function keyUp(k) {
  (listeners.keyup || []).forEach(function (fn) { fn({ key: k, code: k, preventDefault: noop, target: {} }); });
}
/* THE LONG STRETCHES (the car up a shaft, the climb, easing out of a bay)
 * are run with the F7 missions screen up: the simulation and the held W
 * are the same, but the world is not drawn, which is most of a frame's
 * cost headless (13 ms against 7). The keys that steer are G.keys, which
 * every screen leaves alone; the arrow keys are not, so ATTITUDE is flown
 * from the cockpit. */
function offScreen(fn) { key('F7'); try { fn(); } finally { key('F1'); } }
function tenv() { return { sys: G.sys, t: G.t, now: clock / 1000 }; }

/* The title card's New career, the way start.test.js presses it. */
function newCareer(seed) {
  global.location.hash = '#' + seed;
  G.seed = seed;
  G.title = { sel: 2, edit: null, note: null, born: -1e9 };
  key('Enter'); key('Enter');
  frames(2);
}
/* The market, open on one good's row: what openMarket leaves, with the row
 * the cursor would be walked to (marketRows is Economy.priceList's order). */
function marketOn(cid) {
  var port = G.sys.byId[G.ship.docked];
  var ids = Eco.priceList(port, G.t).map(function (r) { return r.id; });
  G.market = { port: port, sel: Math.max(0, ids.indexOf(cid)) };
}
function dockAt(port) {
  var ds = Sim.bodyState(port, G.sys, G.t);
  G.ship.pos = V.clone(ds.pos); G.ship.vel = V.clone(ds.vel);
  G.ship.cleared = G.ship.cleared || {}; G.ship.cleared[port.id] = true;
  Sim.dockShip(G.ship, port, G.sys, G.t);
}
/* Sixty frames (a second) of doing nothing: a gated lesson is still there. */
function holds(tut, label) {
  var s = tut.step;
  frames(60);
  check(label + ': ' + s.toUpperCase() + ' holds while you do nothing', tut.step === s, s + ' -> ' + tut.step);
}
function moved(tut, from, label) {
  check(label + ': ' + from.toUpperCase() + ' passes when it is done', tut.step !== from, 'now ' + tut.step);
}

/* ---- a. a normal new career, walked through the real loop ----------------- */
function walk(seed) {
  console.log('--- a normal new career on ' + seed + ' ---');
  newCareer(seed);
  var tut = G.tutorial;
  check(seed + ': New career is the Talon at home with Halloway on HELLO',
        !G.title && G.ship.hullId === 'talon' && G.start === null && tut && tut.step === 'hello' && tut.pickAtEnd === true);
  holds(tut, seed);
  T.press(G, 'next', tenv()); frames(2);
  check(seed + ': NEXT on his greeting goes to BUY', tut.step === 'buy', tut.step);

  /* BUY: ten tonnes with Shift+→, then Esc. */
  holds(tut, seed);
  marketOn(tut.cid);
  key('ArrowRight', { shiftKey: true });
  frames(3);
  check(seed + ': bought with the market still open, BUY still waits for the console to close',
        tut.bought >= 10 && tut.step === 'buy', tut.bought + ' t, ' + tut.step);
  key('Escape'); frames(2);
  moved(tut, 'buy', seed);

  /* LAUNCH: U; a ground port asks first, and rides the car up. */
  holds(tut, seed);
  var home = G.sys.byId[G.ship.docked];
  if (home.surface) C.requestLaunch(G, home, G.hooks);
  key('u');
  var k;
  offScreen(function () { for (k = 0; k < 4000 && tut.step === 'launch'; k++) frame(); });
  moved(tut, 'launch', seed);

  /* CLIMB, on a ground start: the car has set her down on the pad
   * (2026-12-18), so hold R - it starts the drive, then lifts her. */
  if (tut.surfaceStart) {
    check(seed + ': a ground start climbs next', tut.step === 'climb', tut.step);
    check(seed + ': standing on the launch pad', !!G.ship.landed && !!G.ship.landedAt && G.ship.landedAt.pad === home.id);
    holds(tut, seed);
    offScreen(function () {
      G.keys.r = true;
      for (k = 0; k < 20000 && tut.step === 'climb'; k++) frame();
      G.keys.r = false;
    });
    moved(tut, 'climb', seed);
    check(seed + ': ...and climbed, not crashed', !G.ship.crashed);
  }

  /* LOCK: ] walks the lock to his station. */
  check(seed + ': on LOCK, with nothing locked for you', tut.step === 'lock' &&
        !(G.navTarget && G.navTarget.id === tut.dest), tut.step);
  holds(tut, seed);
  for (k = 0; k < 600 && !(G.navTarget && G.navTarget.id === tut.dest); k++) key(']');
  frames(2);
  moved(tut, 'lock', seed);

  /* AUTODOCK: docked where a finished autopilot leaves her. */
  holds(tut, seed);
  dockAt(G.sys.byId[tut.dest]);
  frames(3);
  moved(tut, 'autodock', seed);

  /* SELL: End sells the lot, Esc. */
  check(seed + ': on SELL', tut.step === 'sell', tut.step);
  holds(tut, seed);
  marketOn(tut.cid);
  key('End'); frames(2);
  key('Escape'); frames(2);
  moved(tut, 'sell', seed);

  /* CONTRACT: a haul off this port's own board, through Missions.accept. */
  check(seed + ': on CONTRACT', tut.step === 'contract', tut.step);
  holds(tut, seed);
  var port = G.sys.byId[G.ship.docked];
  var offer = M.boardAt(port, G.sys, G.galaxy, G.here, G.t, G).filter(function (o) {
    return o.type === 'haul' && o.toPortId && G.sys.byId[o.toPortId] && (!o.toStarId || o.toStarId === G.here.id);
  })[0];
  var r = offer ? M.accept(G, offer, G.hooks) : null;
  frames(2);
  check(seed + ': a haul off the board is signed', r && r.ok, r && r.why);
  moved(tut, 'contract', seed);

  /* UNDOCK: U, and feather W until she is out of the hull. */
  check(seed + ': on UNDOCK', tut.step === 'undock', tut.step);
  holds(tut, seed);
  key('u');
  offScreen(function () {
    for (k = 0; k < 4000 && tut.step === 'undock'; k++) { G.keys.w = k % 4 === 0; frame(); }
    G.keys.w = false;
  });
  moved(tut, 'undock', seed);

  /* ATTITUDE: hold the pitch key. */
  check(seed + ': on ATTITUDE', tut.step === 'attitude', tut.step);
  holds(tut, seed);
  key('ArrowUp');
  for (k = 0; k < 3000 && tut.step === 'attitude'; k++) frame();
  keyUp('ArrowUp');
  moved(tut, 'attitude', seed);

  /* BURN: prograde, a little a frame, until the far side lifts. */
  check(seed + ': on BURN', tut.step === 'burn', tut.step);
  holds(tut, seed);
  for (k = 0; k < 600 && tut.step === 'burn'; k++) {
    var oe = Sim.oscElements(G.ship, G.sys, G.t), vb = Sim.bodyVelocity(oe.body, G.sys, G.t);
    G.ship.vel = V.add(G.ship.vel, V.scale(V.norm(V.sub(G.ship.vel, vb)), 0.01));
    frame();
  }
  moved(tut, 'burn', seed);

  /* LANDING: docked by a machine is not landed by hand. The landing itself is
   * flown in landlesson.test.js; here the guide was up the frame before. */
  check(seed + ': on LANDING', tut.step === 'landing', tut.step);
  holds(tut, seed);
  dockAt(G.sys.byId[tut.dest]);
  frames(3);
  check(seed + ': docked with no hand on the stick, LANDING stays', tut.step === 'landing', tut.step);
  tut.guideAt = tut.dest; frames(2);
  moved(tut, 'landing', seed);
  Sim.undockShip(G.ship, G.sys, G.t, 0.003); G.ship.arrival = null; frames(2);

  /* DELIVER: dock at the contract's port; the dock settles it. */
  check(seed + ': on DELIVER', tut.step === 'deliver', tut.step);
  holds(tut, seed);
  dockAt(G.sys.byId[tut.contract.toPortId]);
  frames(3);
  check(seed + ': docking at ' + tut.contract.toName + ' settles the contract and passes DELIVER to FAREWELL',
        tut.delivered && tut.step === 'farewell', tut.step);
  check(seed + ': nothing was skipped on the way', !(tut.skippedSteps || []).length, JSON.stringify(tut.skippedSteps));
}
walk('kawartha');
walk('tut-0');

/* ---- b. an explicit start ---------------------------------------------------- */
console.log('--- an explicit start ---');
G.newGame('kawartha', { difficulty: 'easy', focus: 'mining' });
check('an explicit { easy, mining } start has no lessons', !G.tutorial && T.card(G, tenv()) === null,
      G.tutorial && G.tutorial.step);
/* Astra's evening: the ship then docked at another station. No card comes
 * up, and nothing falls through. */
var other = G.sys.ports.filter(function (p) { return p.id !== G.ship.docked && p.market && !p.surface && p.docking !== false; })[0];
Sim.undockShip(G.ship, G.sys, G.t, 0.003); G.ship.arrival = null;
dockAt(other);
frames(5);
check('...and docked elsewhere, still no card', !G.tutorial && T.card(G, tenv()) === null);
check('...and no ship choice is waiting', !G.startPending && !G.menu);
G.newGame('kawartha', { difficulty: 'hard', focus: null });
check('an explicit HARD start has none either', !G.tutorial);

/* ---- c. a skip is a skip ----------------------------------------------------- */
console.log('--- skipping says so ---');
newCareer('kawartha');
var tut = G.tutorial;
T.press(G, 'next', tenv()); frames(2);
check('NEXT on a talk card is not a skip', !tut.justSkipped && !(tut.skippedSteps || []).length);
marketOn(tut.cid); key('ArrowRight', { shiftKey: true }); key('Escape'); frames(2);
key('u'); frames(5);
for (var k = 0; k < 600 && !(G.navTarget && G.navTarget.id === tut.dest); k++) key(']');
frames(2);
check('bought, launched and locked for real', tut.step === 'autodock', tut.step);
T.press(G, 'skip', tenv()); frames(2);
var cd = T.card(G, tenv());
check('SKIP STEP on AUTODOCK goes on to SELL, still in flight', tut.step === 'sell' && !G.ship.docked, tut.step);
check('...and the card says the docking was skipped', /Skipped the docking/.test(cd.words), cd.words.slice(0, 80));
check('...and does not say "Docked."', !/Docked\./.test(cd.words), cd.words.slice(0, 80));
T.press(G, 'skip', tenv()); frames(2);
cd = T.card(G, tenv());
check('SKIP STEP on SELL: CONTRACT does not claim a profit', tut.step === 'contract' && !/clear on one hold/.test(cd.words) &&
      /Skipped the selling/.test(cd.words), cd.words.slice(0, 80));
T.press(G, 'skip', tenv()); frames(2);
cd = T.card(G, tenv());
check('SKIP STEP on CONTRACT: UNDOCK does not say "Signed."', tut.step === 'undock' && !/Signed\./.test(cd.words) &&
      /Skipped the contract/.test(cd.words), cd.words.slice(0, 100));
/* A lesson done for real clears the note. */
offScreen(function () {
  for (k = 0; k < 4000 && tut.step === 'undock'; k++) { G.keys.w = k % 4 === 0; frame(); }
  G.keys.w = false;
});
cd = T.card(G, tenv());
check('a lesson passed for real is not called skipped', tut.step === 'attitude' && !/Skipped/.test(cd.words), tut.step);
while (tut.step !== 'farewell' && !tut.ended) T.press(G, 'skip', tenv());
T.press(G, 'close', tenv()); frames(2);
check('the log counts the skips rather than calling the lessons done',
      (G.journal || []).some(function (e) { return /lessons over, \d+ of them skipped/.test(e.text); }),
      (G.journal || []).map(function (e) { return e.text; }).filter(function (t) { return /Halloway/.test(t); }).join(' | '));

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
