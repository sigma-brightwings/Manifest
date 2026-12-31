/* orbitassist.test.js — T into orbit about a world with no port (2026-12-22).
 *
 *     node test/orbitassist.test.js
 *
 * Astra: "There is no mechanism for autopiloting in to orbit a planet
 * without any spaceport around it." The intercept assist already flew to a
 * world and let go in orbit about it, but T, the key everybody tries, only
 * docked, and round a moon close in to its planet the orbit it let go in
 * fell apart within an orbit or two (intercept.js, THE PARKING ORBIT).
 *
 * What is pinned here:
 *   - Intercept.parkingOrbit: prograde at 1.25 keep-outs when that holds,
 *     retrograde nearer the Hill limit, a hold over the world past it, and
 *     never under 1.05 keep-outs;
 *   - T on a planet or moon sets the orbit and says where she will park;
 *     T again flies it; T again stands it down; T on a star refuses and
 *     says why; T on a station still assigns the clamp;
 *   - and the sim: across seeds, planets with no port and moons, T-T
 *     arrives, the orbit is in the world's own plane and the promised way
 *     round, and coasting two orbits from the hand-over never goes under
 *     the keep-out. Where no orbit holds, the hold stays put.
 */
'use strict';
var pass = 0, fail = 0;
function check(n, c, d) {
  if (c) { pass++; console.log('  ok   ' + n + (d !== undefined ? '   ' + d : '')); }
  else { fail++; console.log('  FAIL  ' + n + (d !== undefined ? '   ' + d : '')); }
}
/* ---- a canvas that draws nothing, and records the text ----------------- */
var drawnTexts = [];
var drawn = { get texts() { payDraw(); return drawnTexts; } };   // a read pays the owed draw first: see frame()
function makeCtx() {
  var noop = function () {};
  return {
    globalAlpha: 1, canvas: null,
    save: noop, restore: noop, beginPath: noop, closePath: noop, moveTo: noop, lineTo: noop,
    quadraticCurveTo: noop, bezierCurveTo: noop, arc: noop, arcTo: noop, ellipse: noop, rect: noop,
    fill: noop, stroke: noop, clip: noop, fillRect: noop, strokeRect: noop, clearRect: noop,
    setLineDash: noop, translate: noop, scale: noop, rotate: noop, setTransform: noop, transform: noop,
    drawImage: noop,
    measureText: function (t) { return { width: String(t).length * 6.2 }; },
    fillText: function (t) { drawnTexts.push(String(t)); },
    strokeText: function (t) { drawnTexts.push(String(t)); },
    createLinearGradient: function () { return { addColorStop: noop }; },
    createRadialGradient: function () { return { addColorStop: noop }; },
    createPattern: function () { return null; }
  };
}
var ctxStub = makeCtx();
var listeners = {};
var canvasStub = {
  width: 1280, height: 720, style: {},
  getContext: function () { return ctxStub; },
  addEventListener: function (n, fn) { (listeners[n] = listeners[n] || []).push(fn); },
  getBoundingClientRect: function () { return { left: 0, top: 0, width: 1280, height: 720, right: 1280, bottom: 720 }; }
};
var rafQueue = [], clock = 0;
global.window = {
  innerWidth: 1280, innerHeight: 720, devicePixelRatio: 1,
  addEventListener: function (n, fn) { (listeners[n] = listeners[n] || []).push(fn); }
};
global.performance = { now: function () { return clock; } };
global.location = { hash: '#kawartha' };
global.history = { replaceState: function () {} };
global.requestAnimationFrame = function (fn) { rafQueue.push(fn); return rafQueue.length; };
global.document = { readyState: 'complete', getElementById: function () { return canvasStub; }, addEventListener: function () {} };
var fakeStore = {};
global.localStorage = {
  getItem: function (k) { return fakeStore[k] === undefined ? null : fakeStore[k]; },
  setItem: function (k, v) { fakeStore[k] = String(v); },
  removeItem: function (k) { delete fakeStore[k]; }
};

/* index.html's order. */
['vec3', 'rng', 'slipspace', 'kepler', 'mining', 'economy', 'generate', 'galaxy', 'sim', 'combat',
 'intercept', 'crew', 'fleet', 'missions', 'arcs', 'shiptrade', 'tradeanalyser', 'sound', 'save', 'logo',
 'captain-stories', 'hulls', 'weather', 'journal', 'tutorial', 'throttle', 'render', 'screens', 'main'
].forEach(function (m) { require('../src/' + m + '.js'); });

var W = global.window, G = W.Game, V = W.V, Sim = W.Sim, I = W.Intercept;
/* The real clock reads performance.now(), which is this stub; the solve's
 * cost measurement reads it too, so the cost numbers come from process.hrtime
 * through a second hook below. */
var realNow = function () { var t = process.hrtime(); return t[0] * 1e3 + t[1] / 1e6; };

/* FRAMES NOBODY READS ARE NOT DRAWN (2026-12-29): headless-boot.js has
 * the reasoning, and intercept.test.js the same lines. The drawing a
 * frame is owed (main.js, G.skipDraw) is paid before any key and before
 * `drawn.texts` is read, and every eighth frame is drawn regardless, so
 * errors() still meets what only drawing throws. */
var owedRun = 0;
function payDraw() { if (G && G.drawOwed) G.drawNow(); }
function frame(dt) {
  clock += (dt === undefined ? 16 : dt);
  var fn = rafQueue.pop();
  rafQueue.length = 0;
  if (!fn) throw new Error('no animation frame was scheduled');
  G.skipDraw = !process.env.MANIFEST_DRAW_ALL && ++owedRun % 8 !== 0; G.drawOwed = false;
  fn(clock);
  G.skipDraw = false;
}
function frames(n, dt) { for (var i = 0; i < n; i++) frame(dt); }
function keydown(k, shift) { payDraw(); listeners.keydown[0]({ key: k, shiftKey: !!shift, preventDefault: function () {} }); }
function errors() { return drawn.texts.filter(function (t) { return t.indexOf('error:') === 0; }); }
function lastSaid() { return G.message || ''; }
/* A parking orbit round the home world, as render.test's newFlying does. */
function newFlying(seed) {
  G.newGame(seed);
  G.title = null; G.menu = null;
  frames(1);
  var host = G.spawnHost, station = G.homeStation;
  G.ship.docked = null; G.ship.dockOffset = null; G.dockTarget = null; G.dockStatus = null;
  G.ship.landed = false; G.ship.landedOn = null; G.ship.padHold = null; G.ship.arrival = null;
  if (G.tutorial) G.tutorial = null;
  if (host) {
    var alt = (station && station.orbit && !station.surface) ? station.orbit.a * 0.93 - host.radius : host.radius * 0.55;
    if (alt < host.radius * 0.06) alt = host.radius * 0.25;
    var fresh = Sim.circularOrbit(host, G.sys, G.t, alt, 0.05, 0.6);
    G.ship.pos = fresh.pos; G.ship.vel = fresh.vel;
    G.ship.fwd = fresh.fwd; G.ship.up = fresh.up; G.ship.right = fresh.right;
    Sim.refreshShip(G.ship);
  }
  G.viewMode = 'cockpit';
  G.panel = 0;
  G.warpIndex = 0;
  frames(1);
}
/* Put the ship somewhere, moving with something. */
function placeAt(pos, vel) {
  G.ship.pos = V.clone(pos); G.ship.vel = V.clone(vel);
  G.ship.docked = null; G.ship.landed = false; G.cruise = null; G.autodock = null;
  G.ship.thrusterFuel = Math.max(G.ship.thrusterFuel, G.ship.thrusterCap || 20);
  Sim.refreshShip(G.ship);
}

/* The same two numbers main.js uses (keepOutRadius, hillRadiusOf). */
function keepOf(b) {
  var clear = Math.max(b.radius * 0.05, 8);
  if (b.atmosphere && b.atmosphere.top > clear) clear = b.atmosphere.top;
  return b.radius + clear;
}
function hillOf(b) {
  if (!b.orbit) return Infinity;
  var central = Sim.orbitMu(b, G.sys) - b.mu;
  return b.orbit.a * (1 - (b.orbit.e || 0)) * Math.cbrt(b.mu / (3 * central));
}
function orbitNormal(b) {
  var p = G.sys.byId[b.orbit.parent];
  var bs = Sim.bodyState(b, G.sys, G.t), ps = Sim.bodyState(p, G.sys, G.t);
  return V.norm(V.cross(V.sub(bs.pos, ps.pos), V.sub(bs.vel, ps.vel)));
}
function rel(b) {
  var bs = Sim.bodyState(b, G.sys, G.t);
  return { r: V.sub(G.ship.pos, bs.pos), v: V.sub(G.ship.vel, bs.vel) };
}

/* ======================================================================= */
console.log('--- the rule: Intercept.parkingOrbit ---');
(function () {
  var far = I.parkingOrbit(1000, 1e9);
  check('a planet (a huge Hill sphere) parks prograde at 1.25 keep-outs',
        !far.none && !far.retrograde && Math.abs(far.radius - 1250) < 1e-9, JSON.stringify(far));
  var mid = I.parkingOrbit(1000, 3000);          // 1250 > 0.3 x 3000, 1050 < 0.42 x 3000
  check('nearer the Hill limit it goes retrograde', !mid.none && mid.retrograde, JSON.stringify(mid));
  check('and no higher than the retrograde limit', mid.radius <= 3000 * I.ORBIT_RETRO_HILL + 1e-9, mid.radius.toFixed(0));
  var tight = I.parkingOrbit(1000, 2550);        // 1050 < 0.42 x 2550 = 1071
  check('squeezed, it still never goes under 1.05 keep-outs', !tight.none && tight.radius >= 1050 - 1e-9, JSON.stringify(tight));
  var none = I.parkingOrbit(1000, 2400);         // 1050 > 0.42 x 2400 = 1008
  check('past it there is no orbit, and it says so', !!none.none, JSON.stringify(none));
  check('a prograde orbit is never pressed down to fit', !I.parkingOrbit(1000, 4000).retrograde === (1250 <= 0.3 * 4000) &&
        I.parkingOrbit(1000, 4000).retrograde, JSON.stringify(I.parkingOrbit(1000, 4000)));
  check('no orbit to measure against (Infinity, 0, NaN) is a planet\'s case',
        [Infinity, 0, NaN].every(function (h) { var p = I.parkingOrbit(500, h); return !p.none && !p.retrograde && p.radius === 625; }));
})();

/* ======================================================================= */
console.log('--- the key: T on a world ---');
newFlying('kawartha');
(function () {
  var moon = G.sys.bodies.filter(function (b) { return b.kind === 'moon' && b.mu > 0; })[0];
  var planet = G.sys.bodies.filter(function (b) { return b.kind === 'planet' && b !== G.spawnHost; })[0] || G.spawnHost;
  var star = G.sys.bodies.filter(function (b) { return b.kind === 'star'; })[0];
  placeAt(G.ship.pos, G.ship.vel);
  G.navTarget = { kind: 'body', id: planet.id };
  keydown('t');
  check('the first T on a planet sets the orbit, and does not fly yet', !G.autodock && G.orbitArm === planet.id, lastSaid());
  check('and says where she will park', /Orbit set: .* up, (prograde|retrograde)/.test(lastSaid()) || /No orbit about/.test(lastSaid()), lastSaid());
  keydown('t');
  check('the second T flies it, on the intercept assist, to the world',
        !!G.autodock && G.autodock.mode === 'intercept' && G.autodock.rails && G.autodock.rails.kind === 'world' &&
        G.autodock.lock.id === planet.id, lastSaid());
  check('and says how to take over', /Any stick input takes over/.test(lastSaid()), lastSaid());
  keydown('t');
  check('a third T stands it down', !G.autodock && /Orbit autopilot stood down/.test(lastSaid()), lastSaid());

  if (moon) {
    G.navTarget = { kind: 'body', id: moon.id };
    keydown('t');
    var park = I.parkingOrbit(keepOf(moon), hillOf(moon));
    check('T on a moon tells you which way round, or that no orbit holds',
          park.none ? /No orbit about .* holds this close to/.test(lastSaid())
                    : new RegExp(park.retrograde ? 'retrograde \\(' : 'prograde').test(lastSaid()), lastSaid());
    G.orbitArm = null;
  }
  if (star) {
    G.navTarget = { kind: 'body', id: star.id };
    keydown('t');
    check('T on a star refuses, and says why', !G.autodock && /Too hot to park beside/.test(lastSaid()), lastSaid());
  }
  var port = G.sys.ports.filter(function (p) { return !p.surface && !p.underground && p.orbit && !p.rockPad; })[0];
  if (port) {
    G.navTarget = { kind: 'body', id: port.id };
    G.dockTarget = null;
    keydown('t');
    check('T on a station still assigns the clamp', G.dockTarget === port && !G.autodock, lastSaid());
    G.dockTarget = null;
  }
  G.navTarget = null;
  keydown('t');
  check('with nothing locked it says what T is for', /Lock a station to dock, or a planet or moon to orbit/.test(lastSaid()), lastSaid());
})();

/* ======================================================================= */
/* THE SIM. T-T from a parking orbit about the home world to each world
 * without a port (and every moon), fly it, then coast. */
console.log('--- T-T arrives, and the orbit holds: seeds x worlds ---');
var SEEDS = process.env.OA_SEEDS ? +process.env.OA_SEEDS : 5;
var runs = [];
(function () {
  var seeds = ['kawartha'];
  for (var i = 1; i < SEEDS; i++) seeds.push('ip-' + i);
  seeds.forEach(function (sd) {
    newFlying(sd);
    if (!G.spawnHost) return;
    var hosted = {};
    G.sys.ports.forEach(function (p) { if (p.parentBody) hosted[p.parentBody.id] = true; });
    var worlds = G.sys.bodies.filter(function (b) {
      return (b.kind === 'moon' || (b.kind === 'planet' && !hosted[b.id])) && b.mu > 0 && b.orbit;
    }).slice(0, 3);
    worlds.forEach(function (w) {
      newFlying(sd);
      placeAt(G.ship.pos, G.ship.vel);
      G.navTarget = { kind: 'body', id: w.id };
      G.orbitArm = null;
      keydown('t'); keydown('t');
      var run = { label: sd + ' ' + w.kind + ' ' + w.name, w: w, park: I.parkingOrbit(keepOf(w), hillOf(w)) };
      runs.push(run);
      if (!G.autodock) { run.why = 'refused: ' + lastSaid(); return; }
      for (var g = 0; g < 8000; g++) {
        frame(50);
        if (G.ship.crashed || G.ship.landed || G.ship.docked) break;
        if (!G.autodock) break;
        if (G.autodock.phase === 'alongside') break;
      }
      run.msg = lastSaid();
      if (G.ship.crashed) { run.why = 'crashed on the way: ' + lastSaid(); return; }
      if (run.park.none) {
        run.arrived = !!G.autodock && G.autodock.phase === 'alongside' && /^Holding .* over .* on thrusters/.test(run.msg);
        if (!run.arrived) { run.why = 'no hold: ' + run.msg; return; }
        frames(2000, 50);
        var hr = rel(w);
        run.holdAlt = V.len(hr.r) - w.radius;
        run.held = !G.ship.crashed && Math.abs(V.len(hr.r) - run.park.radius) < Math.max(1, (run.park.radius - w.radius) * 0.1);
        G.autodock = null;
        return;
      }
      run.arrived = !G.autodock && /orbit about/.test(run.msg);
      if (!run.arrived) { run.why = 'no orbit: ' + run.msg; return; }
      var a = rel(w);
      var h = V.norm(V.cross(a.r, a.v)), n = orbitNormal(w);
      run.planeDot = V.dot(h, n);
      run.retroSaid = /retrograde/.test(run.msg);
      /* Coast two orbits, hands off, on the clock the player would use. */
      var P = 2 * Math.PI * Math.sqrt(Math.pow(V.len(a.r), 3) / w.mu), t0 = G.t, low = Infinity;
      G.warpIndex = 3;
      for (var k = 0; k < 20000 && G.t - t0 < 2 * P; k++) {
        frame(50);
        if (G.ship.crashed) break;
        low = Math.min(low, V.len(rel(w).r));
      }
      run.coastPeriods = (G.t - t0) / P;
      run.lowOverKeep = low / keepOf(w);
      run.crashed = !!G.ship.crashed;
      G.autodock = null; G.cruise = null; G.warpIndex = 0;
    });
  });
})();
runs.forEach(function (r) {
  console.log('    ' + r.label + ': ' + (r.park.none ? 'hold' : r.park.retrograde ? 'retrograde' : 'prograde') + ' at ' +
              (r.park.radius - r.w.radius).toFixed(0) + ' km up' +
              (r.why ? '  MISS ' + r.why
               : r.park.none ? '  held at ' + r.holdAlt.toFixed(0) + ' km'
               : '  plane ' + r.planeDot.toFixed(3) + ', coasted ' + r.coastPeriods.toFixed(2) + ' orbits, lowest ' + r.lowOverKeep.toFixed(3) + ' keep-outs' + (r.crashed ? ' CRASHED' : '')));
});
var orbits = runs.filter(function (r) { return !r.park.none; }), holds = runs.filter(function (r) { return r.park.none; });
check('there are planets with no port and moons to try it on', runs.length >= 8, runs.length + ' worlds');
check('there is at least one of each: prograde, retrograde, hold',
      orbits.some(function (r) { return !r.park.retrograde; }) && orbits.some(function (r) { return r.park.retrograde; }) && holds.length > 0);
check('T-T arrives every time', runs.every(function (r) { return r.arrived; }),
      runs.filter(function (r) { return r.arrived; }).length + ' of ' + runs.length);
var arrivedOrbits = orbits.filter(function (r) { return r.arrived; });
check('the orbit is in the world\'s own plane, the promised way round',
      arrivedOrbits.every(function (r) { return r.park.retrograde ? r.planeDot < -0.98 : r.planeDot > 0.98; }));
check('and the hand-over says retrograde exactly when it is',
      arrivedOrbits.every(function (r) { return r.retroSaid === !!r.park.retrograde; }));
check('coasting two orbits, nobody crashes', arrivedOrbits.every(function (r) { return !r.crashed; }));
check('and nobody goes under the keep-out',
      arrivedOrbits.every(function (r) { return r.lowOverKeep >= 1; }),
      'lowest ' + Math.min.apply(null, arrivedOrbits.map(function (r) { return r.lowOverKeep; })).toFixed(3));
check('a hold stays where it said it would', holds.every(function (r) { return r.held; }));
check('nothing drawn raised an error', errors().length === 0, errors()[0]);

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
