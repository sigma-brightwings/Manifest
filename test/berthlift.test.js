/* berthlift.test.js — a lift hull, berthed, gets you down to her hangar
 * and back aboard (2026-12-11).
 *
 *     node test/berthlift.test.js
 *
 * Astra, berthed in the Crawler at Aubade Depot: "the ramp ends many, many
 * metres below the ramp opening", and there was no getting down. Berth
 * mode sent every ramp all the way down; a lift's platform went 46 m under
 * her airlock, its well a hole nobody may step into, and nothing aboard or
 * in the hangar called it back. Now a lift waits at the top (airlock.js A
 * LIFT WAITS AT THE TOP), the landing's control sends it down with you on
 * it (main.js lockUse), and standing on it in the hangar calls it up
 * (main.js hangarWalk).
 *
 * The walking that joins the pieces lives in main.js, so this boots the
 * game headless the way render.test.js does and walks it, for every
 * lift-mode hull, at a station berth:
 *   - she berths with her lift up and her ramp hulls' ramps still down;
 *   - E at the landing, standing on the platform, sends it down;
 *   - it carries you down and you are on the hangar floor;
 *   - it does not carry you straight back up while you stand where it
 *     landed you;
 *   - off it and back on, it comes up with you, and you are aboard.
 */
var listeners = {}, rafQueue = [], clock = 0;
function noop() {}
var ctxStub = new Proxy({ globalAlpha: 1, canvas: null }, {
  get: function (t, k) {
    if (k in t) return t[k];
    if (k === 'measureText') return function (s) { return { width: String(s).length * 6.2 }; };
    if (k === 'createLinearGradient' || k === 'createRadialGradient') return function () { return { addColorStop: noop }; };
    if (k === 'createPattern') return function () { return null; };
    return noop;
  },
  set: function (t, k, v) { t[k] = v; return true; }
});
var canvasStub = {
  width: 1600, height: 900, style: {},
  getContext: function () { return ctxStub; },
  addEventListener: function (n, fn) { (listeners[n] = listeners[n] || []).push(fn); },
  getBoundingClientRect: function () { return { left: 0, top: 0, width: 1600, height: 900, right: 1600, bottom: 900 }; }
};
global.window = {
  innerWidth: 1600, innerHeight: 900, devicePixelRatio: 1,
  addEventListener: function (n, fn) { (listeners[n] = listeners[n] || []).push(fn); }
};
global.performance = { now: function () { return clock; } };
global.location = { hash: '#kawartha' };
global.history = { replaceState: noop };
global.requestAnimationFrame = function (fn) { rafQueue.push(fn); return rafQueue.length; };
global.document = { readyState: 'complete', getElementById: function () { return canvasStub; }, addEventListener: noop };
global.prompt = function () { return 'kawartha'; };
var store = {};
global.localStorage = {
  getItem: function (k) { return store[k] === undefined ? null : store[k]; },
  setItem: function (k, v) { store[k] = String(v); }, removeItem: function (k) { delete store[k]; }
};

/* index.html's order, as render.test.js loads it, with the walking
 * modules in before main.js. */
['vec3', 'rng', 'slipspace', 'kepler', 'mining', 'economy', 'generate', 'galaxy', 'sim', 'combat', 'intercept',
 'crew', 'systems', 'fleet', 'missions', 'arcs', 'shiptrade', 'tradeanalyser', 'sound', 'save', 'logo', 'release',
 'captain-stories', 'hulls', 'weather', 'journal', 'tutorial', 'throttle', 'render', 'screens',
 'dressing', 'walk', 'shipdeck', 'airlock'].forEach(function (m) { require('../src/' + m + '.js'); });
try { require('../src/ports.js'); } catch (e) { /* optional: every role falls back to its procedural mesh */ }
require('../src/main.js');

var W = global.window, G = W.Game, Sim = W.Sim, R = W.Render, Walk = W.Walk, Combat = W.Combat;
var pass = 0, fail = 0;
function check(n, c, d) {
  if (c) { pass++; console.log('  ok   ' + n + (d ? '   ' + d : '')); }
  else { fail++; console.log('  FAIL  ' + n + (d ? '   ' + d : '')); }
}
function frame(dt) {
  clock += (dt === undefined ? 16 : dt);
  var fn = rafQueue.pop();
  rafQueue.length = 0;
  if (!fn) throw new Error('no animation frame was scheduled');
  fn(clock);
}
function until(cond, n, dt) { for (var i = 0; i < n && !cond(); i++) frame(dt); return cond(); }
function pressE() { listeners.keydown[0]({ key: 'e', shiftKey: false, preventDefault: noop }); }

check('the game booted', !!G && !!G.sys && !!G.ship);
G.newGame('kawartha');
frame();
G.title = null; G.menu = null; G.panel = 0; G.paused = false;
var port = G.sys.ports.filter(function (p) { return p.docking && !p.surface && !p.seaPlatform; })[0];
check('an orbital station to berth at', !!port, port && port.name);

function reset(id) {
  var s = G.ship, h = Combat.HULLS[id];
  G.walk = null; G.talk = null;
  s.docked = null; s.dockOffset = null; s.landed = false;
  s.hullId = id; s.dryMass = h.dryMass; s._deck = null; s._cockpit = null; s.airlock = null;
  Sim.dockShip(s, port, G.sys, G.t);
  frame(); frame();
}

var lifts = Object.keys(Combat.HULLS).filter(function (id) {
  var d = R.shipInterior({ hullId: id, bornId: id + '-1', dryMass: Combat.HULLS[id].dryMass, cargo: {} });
  return d && d.plan.ramp && d.plan.ramp.mode === 'lift';
});
check('there are lift-mode hulls to try', lifts.length > 0, lifts.join(', '));

/* A ramp hull is untouched: berthed, her ramp still comes down by itself. */
if (port) {
  reset('talon');
  until(function () { return G.ship.airlock && G.ship.airlock.ramp >= 1; }, 400, 33);
  check('a ramp hull berths with her ramp down, as before', G.ship.airlock && G.ship.airlock.berth && G.ship.airlock.ramp === 1,
        G.ship.airlock && ('ramp ' + G.ship.airlock.ramp));
}

var bad = [];
(port ? lifts : []).forEach(function (id) {
  function no(why) { bad.push(id + ': ' + why); }
  reset(id);
  var a = G.ship.airlock, d = R.shipInterior(G.ship), p = d.plan, rp = p.ramp;
  if (!a || !a.berth) return no('not in berth mode');
  if (a.want !== 0 || a.ramp !== 0) return no('her lift was sent down on berthing (want ' + a.want + ', ramp ' + a.ramp + ')');
  /* Aboard, on her platform at the landing's control, facing aft. */
  var deck = p.decks ? p.decks.main : p;
  G.walk = Walk.start(deck);
  G.walk.ship = true; G.walk.outside = false;
  G.walk.x = rp.xc; G.walk.z = rp.hinge - 0.35; G.walk.yaw = Math.PI;
  frame();
  var near = G.walk && G.walk.near;
  if (!near || near.kind !== 'ramp') return no('the landing\'s control is not under your hand (' + (near ? near.kind : 'nothing') + ')');
  pressE();
  if (G.ship.airlock.want !== 1) return no('E at the landing did not send the lift down');
  if (!until(function () { return G.walk && !G.walk.ship && G.walk.plan.hangar; }, 600, 33)) return no('the lift did not land you in the hangar');
  var H = G.walk.plan.hangar;
  /* Where it landed you, it stays down. */
  frame(33); frame(33); frame(33);
  if (G.ship.airlock.want !== 1) return no('it went straight back up with you as you arrived');
  /* Off it, and back on: it comes up and you are aboard. */
  var off = Walk.hangarToStation(H, rp.xc, rp.foot - 2.5);
  G.walk.x = off.x; G.walk.z = off.z; frame(33);
  var on = Walk.hangarToStation(H, rp.xc, (rp.foot + rp.hinge) / 2);
  G.walk.x = on.x; G.walk.z = on.z; frame(33);
  if (G.ship.airlock.want !== 0) return no('standing on the lowered platform did not call it up');
  if (!until(function () { return G.walk && G.walk.ship; }, 600, 33)) return no('it did not carry you back aboard');
});
check('every lift hull, berthed: on the platform, down, into the hangar, back up and aboard', !bad.length && lifts.length > 0,
      lifts.length + ' hulls' + (bad.length ? ': ' + bad.join('; ') : ''));

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
