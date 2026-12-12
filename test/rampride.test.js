/* rampride.test.js - the ride down her ramp, stair or lift is smooth,
 * slow and the same on every hull (2026-12-12).
 *
 *     node test/rampride.test.js
 *
 * Astra, boarding her Tallyman in the browser build: "there's a bit of
 * choppiness on the lift from the Tallyman down to the bay", "perhaps it
 * should move more slowly", and "make sure that works for all ships".
 * Measured headless, frame by frame, before the fix: every ramp, stair and
 * lift went all the way in 4 s flat and linear (a Crawler's 46 m platform
 * at 11.5 m/s from a standing start), and the walker's eye stood on LAST
 * frame's platform - main.js ran the airlock after the walker - so the
 * platform sat 0.18 m to 0.58 m off your feet, the gap changing with every
 * frame time.
 *
 * Boots the game headless as berthlift.test.js does and, for every hull, at
 * a berth (to the hangar), in flight (to a spacewalk) and landed (to the
 * ground), lowers and raises her way out on uneven frame times, and asserts:
 *   - it never moves against the way it was sent, frame to frame;
 *   - it eases: the first and last tenth of its travel take longer than a
 *     tenth in the middle;
 *   - a whole run takes between 5 and 14 s, and longer than the old 4 s;
 *   - riding a lift, the eye's floor is the platform's height to 1 cm,
 *     every frame, the whole way down and up.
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
 'captain-stories', 'hulls', 'weather', 'journal', 'tutorial', 'render', 'screens',
 'dressing', 'walk', 'shipdeck', 'airlock', 'outside', 'eva'].forEach(function (m) { require('../src/' + m + '.js'); });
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
var AL = W.Airlock;
/* Uneven frames, as a browser gives them: a 33 and a 50 among the 16s, and
 * a 100 ms hitch (update's own ceiling). */
var JIT = [16, 17, 15, 33, 16, 12, 20, 16, 50, 16, 100, 16];
var ji = 0;
function jframe() { frame(JIT[ji++ % JIT.length]); }

var world = port && G.sys.bodies.filter(function (b) { return (b.kind === 'moon' || b.kind === 'planet') && b.radius > 0 && !/gas/i.test(b.type || b.class || ''); })[0];

function setup(id, cx) {
  var s = G.ship, h = Combat.HULLS[id];
  G.walk = null; G.talk = null; G.eva = null; G.aboard = null;
  s.docked = null; s.dockOffset = null; s.landed = false; s.landedOn = null; s.landedAt = null; s.crashed = false;
  s.hullId = id; s.dryMass = h.dryMass; s._deck = null; s._cockpit = null; s.airlock = null;
  if (cx === 'berth') Sim.dockShip(s, port, G.sys, G.t);
  else if (cx === 'landed') {
    var bp = Sim.bodyPosition(world, G.sys, G.t), n = { x: 0, y: 0, z: 1 };
    s.pos = { x: bp.x, y: bp.y, z: bp.z + world.radius + 0.005 };
    s.vel = Sim.surfaceVelocity ? Sim.surfaceVelocity(world, s.pos, G.sys, G.t) : s.vel;
    s.landed = true; s.landedOn = world; s.settled = false;
  }
  frame(); frame();
}
function ctxOf(cx) { return { landed: cx === 'landed', docked: cx === 'berth', vacuum: cx === 'flight', berth: cx === 'berth' }; }
/* Where your feet are, in her deck's metres (the platform's frame). */
function feet(rp, fy) {
  var w = G.walk;
  if (!w) return null;
  var e = (w.eyeDy || 0);
  if (w.plan && w.plan.hangar) return w.plan.hangar.gy + (w.dy || 0) + e;
  if (w.outside) return (fy - rp.drop) + (w.dy || 0) + e;
  return w.plan.floorY + (w.rideDy || 0) + (w.dy || 0) + e;
}
/* One run to `to`, recorded frame by frame. */
function run(rp, fy, to, carried) {
  var a = G.ship.airlock, rows = [], t = 0, prev = a.ramp, against = 0, worst = 0, k = 0;
  while (k++ < 2000) {
    var before = clock;
    jframe();
    t += (clock - before) / 1000;
    a = G.ship.airlock;
    if ((to === 1 && a.ramp < prev - 1e-12) || (to === 0 && a.ramp > prev + 1e-12)) against++;
    if (carried && G.walk && !(G.walk.ship && G.walk.outside === false && G.walk.plan.deck && G.walk.plan.deck !== 'main')) {
      var f = feet(rp, fy);
      if (f !== null && (G.walk.plan.hangar || G.walk.outside || onPlat(rp))) {
        var gap = Math.abs(f - (fy - rp.drop * a.ramp));
        if (gap > worst) worst = gap;
      }
    }
    rows.push([t, a.ramp]);
    prev = a.ramp;
    if (a.ramp === to) break;
  }
  var dur = rows.length ? rows[rows.length - 1][0] : 0;
  /* Time to cover a band of the travel, measured in fraction of the way. */
  function cover(lo, hi) {
    var t0 = null, t1 = null, last = 0;
    rows.forEach(function (r) {
      var f = to === 1 ? r[1] : 1 - r[1];
      if (t0 === null && f >= lo) t0 = last;
      if (t1 === null && f >= hi) t1 = r[0];
      last = r[0];
    });
    return (t1 === null || t0 === null) ? 0 : t1 - t0;
  }
  return { reached: a.ramp === to, against: against, dur: dur, worst: worst,
           head: cover(0, 0.1), mid: cover(0.45, 0.55), tail: cover(0.9, 1) };
}
function onPlat(rp) {
  var w = G.walk;
  return w && w.ship && !w.outside && w.x >= rp.x0 && w.x <= rp.x1 && w.z <= rp.hinge && w.z >= rp.foot;
}

var ids = Object.keys(Combat.HULLS);
var CTXS = ['berth', 'flight', 'landed'];
check('a world to land on', !!world, world && world.name);
var bad = { dir: [], ease: [], dur: [], eye: [], reach: [] }, seen = { ramp: 0, stair: 0, lift: 0 }, durs = {};
(port && world ? ids : []).forEach(function (id) {
  CTXS.forEach(function (cx) {
    setup(id, cx);
    var d = R.shipInterior(G.ship), p = d && d.plan, rp = p && p.ramp;
    if (!rp) return;
    var fy = p.decks ? p.decks.main.floorY : p.floorY, a = AL.state(G.ship), lift = rp.mode === 'lift';
    var tag = id + '/' + cx + '/' + rp.mode;
    seen[rp.mode]++;
    if (cx !== 'berth') { a.side = 'out'; a.cycle = null; a.ramp = 0; a.want = 0; a.run = null; }
    else { a.ramp = 0; a.want = 0; a.run = null; }
    if (lift) {
      var deck = p.decks ? p.decks.main : p;
      G.walk = Walk.start(deck); G.walk.ship = true; G.walk.outside = false;
      G.walk.underway = cx === 'flight';
      G.walk.x = rp.xc; G.walk.z = (rp.hinge + rp.foot) / 2; G.walk.yaw = Math.PI;
    }
    var r = AL.request(G.ship, 'lower', ctxOf(cx));
    if (!r.ok) { bad.reach.push(tag + ' (lower refused: ' + r.why + ')'); return; }
    var down = run(rp, fy, 1, lift);
    /* Up again: on a berth or the ground you ride it; in flight you are
     * out in the suit by now and it comes up empty. */
    if (G.walk && G.walk.plan && G.walk.plan.hangar) G.walk.liftHold = true;
    AL.request(G.ship, 'raise', ctxOf(cx));
    var up = run(rp, fy, 0, lift && cx !== 'flight');
    [['down', down], ['up', up]].forEach(function (pr) {
      var n = tag + ' ' + pr[0], m = pr[1];
      if (!m.reached) { bad.reach.push(n); return; }
      if (m.against) bad.dir.push(n + ' x' + m.against);
      if (!(m.head > m.mid && m.tail > m.mid)) bad.ease.push(n + ' (' + m.head.toFixed(2) + '/' + m.mid.toFixed(2) + '/' + m.tail.toFixed(2) + ' s)');
      if (!(m.dur >= 5 && m.dur <= 14 && m.dur > AL.RAMP_S * 1.2)) bad.dur.push(n + ' ' + m.dur.toFixed(2) + ' s');
      if (m.worst > 0.01) bad.eye.push(n + ' ' + m.worst.toFixed(3) + ' m');
    });
    durs[id] = rp.mode + ' ' + rp.drop.toFixed(1) + ' m ' + down.dur.toFixed(1) + ' s';
  });
});
console.log('  durations: ' + Object.keys(durs).map(function (k) { return k + ' ' + durs[k]; }).join(', '));
check('ramp, stair and lift hulls are all tried', seen.ramp > 0 && seen.stair > 0 && seen.lift > 0,
      'ramp ' + seen.ramp + ', stair ' + seen.stair + ', lift ' + seen.lift + ' runs');
check('every hull, every context: it gets all the way down and back up', !bad.reach.length, bad.reach.join('; '));
check('it never moves against the way it was sent, frame to frame', !bad.dir.length, bad.dir.join('; '));
check('it eases in and out: the first and last tenth are slower than the middle', !bad.ease.length, bad.ease.slice(0, 8).join('; '));
check('a whole run takes 5..14 s, slower than the old 4 s', !bad.dur.length, bad.dur.slice(0, 8).join('; '));
check('riding a lift, your feet are on the platform to 1 cm every frame', !bad.eye.length, bad.eye.slice(0, 8).join('; '));

/* A long frame does not jump it: one 0.5 s step moves it no further than
 * a tenth of a second would. */
var s0 = { hullId: 'crawler', bornId: 'crawler-1', dryMass: Combat.HULLS.crawler.dryMass, cargo: {} };
var pd = R.shipInterior(s0).plan;
AL.state(s0); s0.airlock.side = 'out';
AL.request(s0, 'lower', { landed: true });
for (var i = 0; i < 60; i++) AL.step(s0, pd, 0.1, { landed: true });
var mid0 = s0.airlock.ramp;
AL.step(s0, pd, 0.5, { landed: true });
var big = s0.airlock.ramp - mid0;
AL.step(s0, pd, 0.1, { landed: true });
var small = s0.airlock.ramp - mid0 - big;
check('a long frame moves it no more than a tenth of a second does', big > 0 && big <= small * 1.05, big.toFixed(4) + ' vs ' + small.toFixed(4));

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
