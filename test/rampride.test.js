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
 *
 * STILL CHOPPY (2026-12-18). All of that passed and the bug stood, because
 * it measured the airlock's number and not the ramp drawn from it: render.js
 * drew a ramp or a stair at the nearest twentieth of its travel, so a
 * Tallyman's stair sat still for twenty frames and jumped 0.29 m at its
 * foot, and the inner door beside it shivered 1, 0.98, 1 every other
 * frame (shipdeck.js updateDoors). Now, on frames alternating 14 and
 * 19 ms (with hitches), it also asserts:
 *   - what is drawn, from inside her (roomRamp) and from outside
 *     (rampExterior), is where the ramp is, every frame: a new pose each
 *     frame it moves, never back the way it came, its foot where the ramp
 *     at that exact travel puts it;
 *   - no jolt: from one frame to the next its speed changes no more than
 *     the ease's own greatest acceleration allows over those frames, and
 *     its first and last frames move at under a twentieth of its top speed;
 *   - every run takes at least 1.2x the 2026-12-12 time (3 + 1.5 sqrt(drop))
 *     and at most 18 s - Astra's "perhaps it should move more slowly";
 *   - building the pose each frame costs well under a millisecond;
 *   - an open door stays open, frame after frame.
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
 'dressing', 'walk', 'shipdeck', 'airlock', 'outside', 'eva'].forEach(function (m) { require('../src/' + m + '.js'); });
try { require('../src/ports.js'); } catch (e) { /* optional: every role falls back to its procedural mesh */ }
require('../src/main.js');

var W = global.window, G = W.Game, Sim = W.Sim, R = W.Render, Walk = W.Walk, Combat = W.Combat, SD = W.ShipDeck;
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
/* Uneven frames, as a browser gives them: 14 and 19 ms alternating (a
 * 60 Hz screen on a busy page), a 33 and a 50 among them, and a 100 ms
 * hitch (update's own ceiling). */
var JIT = [14, 19, 14, 19, 14, 19, 33, 14, 19, 14, 19, 50, 14, 19, 14, 19, 100, 19, 14, 19];
var ji = 0;
function jframe() { frame(JIT[ji++ % JIT.length]); }

var world = port && G.sys.bodies.filter(function (b) { return (b.kind === 'moon' || b.kind === 'planet') && b.radius > 0 && !/gas/i.test(b.type || b.class || ''); })[0];

function setup(id, cx) {
  var s = G.ship, h = Combat.HULLS[id];
  G.walk = null; G.talk = null; G.eva = null; G.aboard = null;
  s.docked = null; s.dockOffset = null; s.landed = false; s.landedOn = null; s.landedAt = null; s.crashed = false;
  s.hullId = id; s.dryMass = h.dryMass; s._deck = null; s._cockpit = null; s.airlock = null;
  if (cx === 'berth') Sim.dockShip(s, port, G.sys, G.t);
  else if (cx === 'flight') {
    /* Well clear of everything (2026-12-18): she used to be left where
     * the berth had put her, and a carrier left there struck the station,
     * the game respawned you in a Talon, and her ride back up was measured
     * on the Talon's airlock, already up - a pass that measured nothing. */
    var wp = Sim.bodyPosition(world, G.sys, G.t);
    s.pos = { x: wp.x, y: wp.y, z: wp.z + world.radius * 30 };
    if (Sim.bodyVelocity) s.vel = Sim.bodyVelocity(world, G.sys, G.t);
  } else if (cx === 'landed') {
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
/* Her ramp as drawn: the lowest point of each part, in her deck's metres,
 * and the parts themselves (to see whether a new pose was drawn). From
 * inside, roomRamp; from outside, rampExterior in her model units. */
function lowY(mesh, off, scale, shift) {
  var lo = Infinity, oy = off ? off[1] : 0;
  for (var i = 0; i < mesh.v.length; i++) if (mesh.v[i][1] < lo) lo = mesh.v[i][1];
  return (lo + oy) * (scale || 1) - (shift || 0);
}
var COST = { n: 0, ms: 0, worst: 0, all: [] };
function drawn(d, rp, fy) {
  var s = G.ship, t = s.airlock.ramp, t0 = process.hrtime.bigint();
  var room = R.roomRamp(d, t, s)[0];
  var mesh = R.hullPreviewMesh(s.hullId, s), L = R.hullLength(s), Lm = L * 1000, at = R.cockpitAt(s) || [0, 0, 0];
  var ext = R.rampExterior(s, mesh, L);
  var ms = Number(process.hrtime.bigint() - t0) / 1e6;
  if (t > 0 && t < 1) { COST.n++; COST.ms += ms; COST.worst = Math.max(COST.worst, ms); COST.all.push(ms); }
  var lift = rp.mode === 'lift', exact = SD.rampMesh(R.rampPalette(d.plan), rp, fy, t);
  var outPart = lift ? ext.platform : ext.ramp, outOff = lift ? ext.platformOff : null;
  return { t: t, room: room.mesh, out: outPart,
           roomLow: lowY(room.mesh, room.off), exactLow: lowY(exact),
           outLow: lowY(outPart, outOff, Lm, at[1]), skin: ext.lowM + 0.03 };
}
/* The ease's greatest acceleration, in travel per second squared: the
 * second derivative of airlock.js's ease, found numerically (so it holds
 * for whichever curve is in there), over a run's time squared. */
var EASE_ACC = (function () {
  var e = AL.ease || function (u) { return u * u * (3 - 2 * u); }, h = 1e-4, m = 0;
  for (var u = h; u < 1 - h; u += 1e-3) m = Math.max(m, Math.abs(e(u + h) - 2 * e(u) + e(u - h)) / (h * h));
  return m;
})();
/* One run to `to`, recorded frame by frame. */
function run(rp, fy, to, carried, d) {
  var a = G.ship.airlock, rows = [], t = 0, prev = a.ramp, against = 0, worst = 0, k = 0;
  var dur0 = AL.travelS(d.plan) * Math.abs(to - a.ramp), aMax = EASE_ACC / (dur0 * dur0);
  var held = 0, drawnBack = 0, drawnOff = 0, jolt = 0, joltWorst = 0, vPrev = null, dtPrev = null, vs = [];
  var dPrev = drawn(d, rp, fy), mine = G.ship, lost = false;
  while (k++ < 3000) {
    var before = clock;
    jframe();
    var dtF = (clock - before) / 1000;
    t += dtF;
    if (G.ship !== mine) { lost = true; break; }
    a = G.ship.airlock;
    /* Its speed over this frame, in travel a second, on the time the
     * airlock was given (update clamps a frame to 0.1 s). */
    var dtE = Math.min(0.1, dtF), v = Math.abs(a.ramp - prev) / dtE;
    vs.push(v);
    if (vPrev !== null && a.ramp !== to) {
      var allow = 1.15 * aMax * (dtE + dtPrev) / 2 + 1e-9, dv = Math.abs(v - vPrev);
      if (dv > allow) jolt++;
      joltWorst = Math.max(joltWorst, dv / allow);
    }
    vPrev = v; dtPrev = dtE;
    var dNow = drawn(d, rp, fy);
    if (a.ramp !== prev) {
      /* From inside: a new pose whenever it moved, its foot exactly the
       * ramp's at this travel, never back up (or down) the way it came. */
      if (dNow.room === dPrev.room || dNow.out === dPrev.out) held++;
      if (Math.abs(dNow.roomLow - dNow.exactLow) > 1e-6) drawnOff++;
      /* From outside, the same, once the ramp hangs below her belly doors
       * and their stripes (above them, the lowest thing drawn is those). */
      if (dNow.exactLow < dNow.skin - 0.01 && Math.abs(dNow.outLow - dNow.exactLow) > 1e-4) drawnOff++;
      var goingDown = to === 1;
      if ((goingDown && dNow.roomLow > dPrev.roomLow + 1e-9) || (!goingDown && dNow.roomLow < dPrev.roomLow - 1e-9)) drawnBack++;
    }
    dPrev = dNow;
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
  var vTop = Math.max.apply(null, vs.concat([0]));
  /* The first frame it moves and the last one before it arrives. */
  var moved = vs.filter(function (x) { return x > 0; });
  return { reached: !lost && a.ramp === to, lost: lost, against: against, dur: dur, worst: worst,
           head: cover(0, 0.1), mid: cover(0.45, 0.55), tail: cover(0.9, 1),
           held: held, drawnBack: drawnBack, drawnOff: drawnOff, jolt: jolt, joltWorst: joltWorst,
           startV: moved.length ? moved[0] / vTop : 1, stopV: moved.length > 1 ? moved[moved.length - 2] / vTop : 1 };
}
function onPlat(rp) {
  var w = G.walk;
  return w && w.ship && !w.outside && w.x >= rp.x0 && w.x <= rp.x1 && w.z <= rp.hinge && w.z >= rp.foot;
}

var ids = Object.keys(Combat.HULLS);
var CTXS = ['berth', 'flight', 'landed'];
check('a world to land on', !!world, world && world.name);
var bad = { dir: [], ease: [], dur: [], eye: [], reach: [], held: [], drawn: [], jolt: [], ends: [] }, seen = { ramp: 0, stair: 0, lift: 0 }, durs = {}, joltWorst = 0;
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
    var down = run(rp, fy, 1, lift, d);
    /* Up again: on a berth or the ground you ride it; in flight you are
     * out in the suit by now and it comes up empty. */
    if (G.walk && G.walk.plan && G.walk.plan.hangar) G.walk.liftHold = true;
    AL.request(G.ship, 'raise', ctxOf(cx));
    var up = run(rp, fy, 0, lift && cx !== 'flight', d);
    [['down', down], ['up', up]].forEach(function (pr) {
      var n = tag + ' ' + pr[0], m = pr[1];
      if (!m.reached) { bad.reach.push(n + (m.lost ? ' (the game took her away mid-run)' : '')); return; }
      if (m.against) bad.dir.push(n + ' x' + m.against);
      if (!(m.head > m.mid && m.tail > m.mid)) bad.ease.push(n + ' (' + m.head.toFixed(2) + '/' + m.mid.toFixed(2) + '/' + m.tail.toFixed(2) + ' s)');
      /* The 2026-12-12 time for this drop, which Astra still found quick. */
      var was = 3 + 1.5 * Math.sqrt(rp.drop);
      if (!(m.dur >= 5 && m.dur <= 18 && m.dur > AL.RAMP_S * 1.2 && m.dur >= was * 1.2)) bad.dur.push(n + ' ' + m.dur.toFixed(2) + ' s (was ' + was.toFixed(1) + ')');
      if (m.worst > 0.01) bad.eye.push(n + ' ' + m.worst.toFixed(3) + ' m');
      if (m.held) bad.held.push(n + ' x' + m.held);
      if (m.drawnBack || m.drawnOff) bad.drawn.push(n + ' back x' + m.drawnBack + ', off x' + m.drawnOff);
      if (m.jolt) bad.jolt.push(n + ' x' + m.jolt + ' (' + m.joltWorst.toFixed(2) + 'x)');
      joltWorst = Math.max(joltWorst, m.joltWorst);
      if (!(m.startV < 0.05 && m.stopV < 0.05)) bad.ends.push(n + ' (' + m.startV.toFixed(3) + ' / ' + m.stopV.toFixed(3) + ' of top speed)');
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
check('a whole run takes 5..18 s, and at least 1.2x its 2026-12-12 time', !bad.dur.length, bad.dur.slice(0, 8).join('; '));
check('riding a lift, your feet are on the platform to 1 cm every frame', !bad.eye.length, bad.eye.slice(0, 8).join('; '));
check('drawn from inside and outside, a new pose every frame it moves (not a twentieth at a time)', !bad.held.length, bad.held.slice(0, 8).join('; '));
check('what is drawn is where the ramp is, and never goes back the way it came', !bad.drawn.length, bad.drawn.slice(0, 8).join('; '));
check('no jolt: frame to frame its speed changes no more than the ease allows', !bad.jolt.length,
      bad.jolt.length ? bad.jolt.slice(0, 8).join('; ') : 'worst ' + joltWorst.toFixed(2) + ' of the bound');
check('it starts and stops gently: first and last frames under a twentieth of top speed', !bad.ends.length, bad.ends.slice(0, 8).join('; '));
/* Wall time, so it is held loosely: the worst single frame is whatever
 * the collector chose to do then (20-27 ms, in a process that has built
 * every hull), and with the rest of the ships group and other work on the
 * machine the 99th percentile went from 1.2 to 2.3 ms. Nine frames in ten
 * are the ride. Inside and outside together, on this machine. */
COST.all.sort(function (x, y) { return x - y; });
var pc = function (q) { return COST.all.length ? COST.all[Math.floor(COST.all.length * q)] : Infinity; };
check('building the pose each frame it moves is cheap (mean and 90th percentile under 1 ms)', COST.n > 0 && COST.ms / COST.n < 1 && pc(0.9) < 1,
      COST.n + ' frames, mean ' + (COST.ms / Math.max(1, COST.n)).toFixed(3) + ' ms, 90% ' + pc(0.9).toFixed(3) + ', 99% ' + pc(0.99).toFixed(3) +
      ' ms, worst ' + COST.worst.toFixed(2) + ' ms');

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

/* AN OPEN DOOR STAYS OPEN (2026-12-18, shipdeck.js updateDoors). The
 * inner door at the top of a Tallyman's stair, you standing at it, on
 * 14/19 ms frames: it opens and then holds at 1, not 1, 0.98, 1, 0.98. */
var tp = R.shipInterior({ hullId: 'trader', bornId: 'trader-1', dryMass: Combat.HULLS.trader.dryMass, cargo: {} }).plan;
var lockDoor = AL.innerDoor(tp), opens = [];
if (lockDoor) {
  lockDoor.locked = false; lockDoor.open = 0;
  /* Standing in its doorway, found as updateDoors finds it. */
  var at = lockDoor.axis === 'x' ? { x: (lockDoor.wall[0] + lockDoor.wall[1]) / 2, z: lockDoor.zc }
         : { x: lockDoor.xc !== undefined ? lockDoor.xc : 0, z: lockDoor.wall ? (lockDoor.wall[0] + lockDoor.wall[1]) / 2 : lockDoor.at };
  for (var fi = 0; fi < 200; fi++) { SD.updateDoors(tp, at, fi % 2 ? 0.019 : 0.014, {}); opens.push(lockDoor.open); }
}
var firstOpen = opens.indexOf(1);
check('an open door stays open, frame after frame', firstOpen > 0 && opens.slice(firstOpen).every(function (o) { return o === 1; }),
      firstOpen < 0 ? 'never opened' : 'open at frame ' + firstOpen + ', then ' + opens.slice(firstOpen, firstOpen + 6).join(' '));

/* ABOARD A VISITOR AT A SEA PLATFORM (2026-12-23). Up the hatch at the end
 * of her pad's tube you are in the ship on THAT pad: she was put on the pad
 * after yours, and, posed before the clock moved, half a kilometre from the
 * rig drawn outside her windows (a planet's own speed, a frame of it). */
var gal = W.Galaxy.build('kawartha'), rigStar = gal.stars.filter(function (st) { return st.id === 's91'; })[0];
G.enterSystem(rigStar, null); frame();
var rig = G.sys.ports.filter(function (p) { return p.seaPlatform; })[0], hatch = null;
G.title = null; G.menu = null; G.panel = 0; G.paused = false;
check('a sea platform to visit at', !!rig, rig && rig.name);
if (rig) {
  port = rig;
  for (var hr = 0; hr < 60 && !hatch; hr++) {
    G.t += 3600; setup('talon', 'berth'); G.startWalk();
    /* Not the pad after yours, where she used to be put. */
    hatch = G.walk.plan.items.filter(function (it) { return it.kind === 'other' && it.other.pad !== (G.ship.dockOffset.berth + 1) % W.Gen.SEA_PADS; })[0];
  }
  check('somebody berthed on another pad', !!hatch, hatch && hatch.label);
  if (hatch) {
    G.walk.near = hatch; G.walk.x = hatch.x; G.walk.z = hatch.z; pressE();
    var ab = G.aboard, apart = [];
    for (var vf = 0; vf < 4 && G.aboard; vf++) {
      frame(vf % 2 ? 19 : 14);
      var st = Sim.trafficState(ab.route, G.sys, G.t);
      apart.push(W.V.dist(ab.ship.pos, st.pos) * 1000 + 100 * (1 - W.V.dot(ab.ship.fwd, st.fwd)));
    }
    check('boarded, you are where she is berthed, facing as she does, every frame', apart.length === 4 && Math.max.apply(null, apart) < 0.05,
          apart.map(function (x) { return x.toFixed(2); }).join(' ') + ' m');
  }
}

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
