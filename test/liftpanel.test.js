/* liftpanel.test.js — down on the lift, the airlock is overhead
 * (2026-12-16).
 *
 *     node test/liftpanel.test.js
 *
 * Astra, back from a spacewalk at the Crawler (user_bugs_found,
 * 2026-12-12): "the outer door closed while the player was still outside,
 * then the view jumped and the player was suddenly inside". What you can
 * reach is found flat (walk.js facing, x and z only), and on every lift
 * hull the inner door's panel is within reach of the platform's x and z.
 * So from the platform at the bottom of the well, E cycled an airlock you
 * were not in: the outer door shut over you and the end of the cycle put
 * you inside.
 *
 * Boots the game headless (berthlift.test.js's way) and, for every
 * lift-mode hull in open space with her lift down and you on it, as a
 * spacewalk's return leaves you (main.js placeOnRamp):
 *   - facing the inner door's panel, E does not cycle the airlock, and the
 *     panel's words do not offer to;
 *   - the lift's post still calls it up;
 *   - and once up, the same panel cycles you in.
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
 'dressing', 'walk', 'shipdeck', 'airlock', 'eva'].forEach(function (m) { require('../src/' + m + '.js'); });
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

var lifts = Object.keys(Combat.HULLS).filter(function (id) {
  var d = R.shipInterior({ hullId: id, bornId: id + '-1', dryMass: Combat.HULLS[id].dryMass, cargo: {} });
  return d && d.plan.ramp && d.plan.ramp.mode === 'lift';
});
check('there are lift-mode hulls to try', lifts.length > 0, lifts.join(', '));

/* In open space: off the clamp, not landed, where she is. */
function reset(id) {
  var s = G.ship, h = Combat.HULLS[id];
  G.walk = null; G.talk = null; G.eva = null;
  s.docked = null; s.dockOffset = null; s.landed = false; s.arrival = null;
  s.hullId = id; s.dryMass = h.dryMass; s._deck = null; s._cockpit = null;
  s.airlock = { side: 'out', ramp: 1, want: 1, hatch: 0, cycle: null };
  frame();
}

var cycled = [], worded = [], noPost = [], noCycle = [];
lifts.forEach(function (id) {
  reset(id);
  var d = R.shipInterior(G.ship), p = d.plan, rp = p.ramp, deck = p.decks ? p.decks.main : p;
  var hatch = deck.items.filter(function (it) { return it.kind === 'hatch'; })[0];
  if (!hatch) { noCycle.push(id + ': no panel'); return; }
  /* On the platform, at its end nearest the panel, facing it, held as a
   * spacewalk's return holds you. */
  G.walk = Walk.start(deck);
  G.walk.ship = true; G.walk.outside = false; G.walk.evaHold = true; G.walk.underway = true;
  G.walk.x = Math.max(rp.x0 + 0.35, Math.min(rp.x1 - 0.35, hatch.x)); G.walk.z = rp.hinge - 0.35;
  G.walk.yaw = Math.atan2(hatch.x - G.walk.x, hatch.z - G.walk.z);
  frame();
  var near = G.walk && G.walk.near;
  if (near && near.kind === 'hatch') {
    if (/cycle/i.test(near.label || '')) worded.push(id + ' "' + near.label + '"');
    pressE(); frame();
    if (G.ship.airlock.cycle || G.ship.airlock.side !== 'out') cycled.push(id);
  }
  /* The post calls it up. */
  var post = deck.items.filter(function (it) { return it.kind === 'ramp'; })[0];
  G.ship.airlock.cycle = null; G.ship.airlock.side = 'out'; G.ship.airlock.ramp = 1; G.ship.airlock.want = 1;
  G.walk.yaw = Math.atan2(post.x - G.walk.x, post.z - G.walk.z);
  frame();
  if (!G.walk.near || G.walk.near.kind !== 'ramp') { noPost.push(id + ' (' + (G.walk.near ? G.walk.near.kind : 'nothing') + ')'); return; }
  pressE();
  if (!until(function () { return G.ship.airlock.ramp === 0; }, 900, 33)) { noPost.push(id + ' did not come up'); return; }
  /* Up: the panel works. */
  G.walk.x = hatch.x; G.walk.z = hatch.z - 0.6; G.walk.yaw = 0;
  frame();
  if (!G.walk.near || G.walk.near.kind !== 'hatch') { noCycle.push(id + ' (' + (G.walk.near ? G.walk.near.kind : 'nothing') + ')'); return; }
  pressE(); frame();
  if (!G.ship.airlock.cycle && G.ship.airlock.side === 'out') noCycle.push(id);
});
check('down on the lift, the inner door\'s panel does not cycle the airlock', !cycled.length, lifts.length + ' hulls' + (cycled.length ? ': ' + cycled.join(', ') : ''));
check('...nor offer to', !worded.length, worded.join('; '));
check('the lift\'s post still calls it up, with you on it', !noPost.length, noPost.join('; '));
check('up in the airlock, the same panel cycles you in', !noCycle.length, noCycle.join('; '));

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
