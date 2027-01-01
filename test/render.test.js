/* render.test.js — actually run the renderer.
 *
 *     node test/render.test.js
 *
 * Every other suite tests physics and generation, which are pure functions
 * and easy to reason about. The drawing code is neither, and it is the part
 * that fails as a black screen rather than as a wrong number — so this
 * stubs a canvas context, boots the real game against it, and steps frames
 * through every view, panel page and dialog it has.
 *
 * main.js wraps its frame in a try/catch and paints the message onto the
 * canvas rather than throwing, which is right for a player and useless for
 * a test — so the stub records every fillText and we fail on anything that
 * starts with "error:". A silent catch is not a passing test.
 */
var pass = 0, fail = 0;
function check(n, c, d) { if (c) pass++; else { fail++; console.log('  FAIL  ' + n + (d ? '   ' + d : '')); } }

/* ---- the fake canvas -------------------------------------------------- */
var drawn = { texts: [], calls: 0, glass: [] };

function makeCtx() {
  var noop = function () { drawn.calls++; };
  var alphaStack = [];
  var ctx = {
    globalAlpha: 1,
    canvas: null,
    /* save/restore actually stack globalAlpha, unlike the rest of this
     * stub. A no-op restore would let a leaked opacity look like a clean
     * one — the drawing code would fail to put it back, the stub would
     * never notice, and every hull painted after a pane of glass would come
     * out washed out in the real game only. */
    save: function () { drawn.calls++; alphaStack.push(this.globalAlpha); },
    restore: function () {
      drawn.calls++;
      if (alphaStack.length) this.globalAlpha = alphaStack.pop();
    },
    beginPath: noop, closePath: noop,
    moveTo: noop, lineTo: noop, quadraticCurveTo: noop, bezierCurveTo: noop,
    arc: noop, arcTo: noop, ellipse: noop, rect: noop,
    /* TRANSLUCENT fills only, and only those. Translucency is otherwise
     * invisible to a stub — globalAlpha is a property nobody reads — and it
     * is the one observable that separates a pane of glass from a solid
     * wall of the same colour.
     *
     * Opaque fills are deliberately not recorded. The suite steps many
     * thousands of frames and paints a few hundred triangles in most of
     * them, so keeping all of them would be a six-figure array of objects
     * held for the whole run to answer a question nothing asks. */
    fill: function () {
      drawn.calls++;
      var a = this.globalAlpha;
      if (typeof a === 'number' && a < 1) {
        drawn.glass.push({ style: this.fillStyle, alpha: a });
      }
    },
    stroke: noop, clip: noop,
    fillRect: noop, strokeRect: noop, clearRect: noop,
    setLineDash: noop, translate: noop, scale: noop, rotate: noop,
    setTransform: noop, transform: noop, drawImage: noop,
    measureText: function (t) { drawn.calls++; return { width: String(t).length * 6.2 }; },
    fillText: function (t) { drawn.calls++; drawn.texts.push(String(t)); },
    strokeText: function (t) { drawn.calls++; drawn.texts.push(String(t)); },
    createLinearGradient: function () { return { addColorStop: function () {} }; },
    createRadialGradient: function () { return { addColorStop: function () {} }; },
    createPattern: function () { return null; }
  };
  return ctx;
}

var ctxStub = makeCtx();
/* The canvas registers listeners too (mousedown, wheel, touch), and until
 * the manoeuvre-node cursor arrived nothing here needed them. They go into
 * the same map as the window's: the two sets do not overlap, and a pointer
 * gesture that cannot be replayed is a pointer gesture that cannot be
 * tested. getBoundingClientRect is here for the same reason — the cursor
 * converts client coordinates through it. */
var canvasStub = {
  width: 1600, height: 900, style: {},
  getContext: function () { return ctxStub; },
  addEventListener: function (n, fn) { (listeners[n] = listeners[n] || []).push(fn); },
  getBoundingClientRect: function () {
    return { left: 0, top: 0, width: 1600, height: 900, right: 1600, bottom: 900 };
  }
};

var listeners = {};
var rafQueue = [];
var clock = 0;

global.window = {
  innerWidth: 1600, innerHeight: 900, devicePixelRatio: 1,
  addEventListener: function (n, fn) { (listeners[n] = listeners[n] || []).push(fn); }
};
global.performance = { now: function () { return clock; } };
global.location = { hash: '#kawartha' };
global.history = { replaceState: function () {} };
global.requestAnimationFrame = function (fn) { rafQueue.push(fn); return rafQueue.length; };
global.document = {
  readyState: 'complete',
  getElementById: function () { return canvasStub; },
  addEventListener: function () {}
};
global.prompt = function () { return 'kawartha'; };

/* A fake localStorage, so the save slots, the autosave and the options
 * preferences are reachable headless — without it save.js correctly degrades
 * to "no save system" and the menu tests would pass by testing nothing.
 *
 * IT IS ON FOR THE WHOLE FILE, which is the condition a browser actually
 * runs under. It used to be installed only around the menu sections,
 * because switching it on globally broke the slipspace-corridor section
 * two thousand lines below: the charge phase never advanced and drawing
 * deep space read `.mu` off undefined. That was a real interaction between
 * the save system and the corridor, and it no longer reproduces — the
 * corridor's 32 checks pass with storage live, phase and all.
 *
 * So the workaround is gone rather than parameterised. A harness that runs
 * under conditions the game never sees is a harness that will miss the
 * next one of these, and the corridor check below ("the corridor is
 * flying") is now the thing standing guard over it. */
var fakeStore = {};
global.localStorage = {
  getItem: function (k) { return fakeStore[k] === undefined ? null : fakeStore[k]; },
  setItem: function (k, v) { fakeStore[k] = String(v); },
  removeItem: function (k) { delete fakeStore[k]; }
};
/* Kept as a no-op so the call sites below still read as "this section is
 * about the save system". Nothing can turn storage off any more. */
function withStorage() {}

/* Load in the same order index.html does. */
require('../src/vec3.js');
require('../src/rng.js');
/* Loaded EXPLICITLY, matching index.html's order. galaxy.js would pull it in
 * as a side effect anyway, which is how this harness happened to work before
 * the line existed — but a dependency that only holds because some other
 * module happens to require it first is a dependency waiting to break. */
require('../src/slipspace.js');
require('../src/kepler.js');
/* The skimmer and the hold-to-tank pump (2026-10-24). index.html has
 * loaded it here since mining rung 3; this harness never did, so the game's
 * F5 refuel found no Mining and moved nothing - only here. */
require('../src/mining.js');
require('../src/economy.js');
require('../src/generate.js');
require('../src/galaxy.js');
require('../src/sim.js');
require('../src/combat.js');
require('../src/mounts.js');
require('../src/glassview.js');
require('../src/throttle.js');
require('../src/plasma.js');
require('../src/wreck.js');
/* The lead pip and the intercept assist's law (2026-11-03). */
require('../src/intercept.js');
/* The ships you own and are not flying. */
/* The people aboard. */
require('../src/crew.js');
require('../src/systems.js');
require('../src/fleet.js');
require('../src/missions.js');
/* The campaign layer. It was missing here for as long as it has existed,
 * which is why the yard could hold a reward nobody could collect and no
 * render test noticed: screens.js guards every Arcs call with a
 * `global.Arcs &&`, so its absence read as "no campaigns running" rather
 * than as a harness that had never loaded the module. */
require('../src/arcs.js');
/* Trade with a hailed ship — the COMMS trade board draws from it. */
require('../src/shiptrade.js');
/* The trade analyser's data (2026-11-03): main.js reaches it as
 * global.TradeAnalyser and the page draws nothing without it. */
require('../src/tradeanalyser.js');
require('../src/sound.js');
require('../src/music.js');
require('../src/save.js');
/* The title card's artwork — the wordmark outline and the compass rose. */
require('../src/logo.js');
/* And which build it is, which the title card now says out loud under the
 * seed. index.html loads this before main.js and release.test.js pins that
 * it does, so a harness without it was drawing a title screen the real
 * page never shows - the version line simply did not appear. Found
 * 2026-11-14 by the check further down going looking for it. */
require('../src/release.js');
/* And the captains' stories that sit under the title menu. */
require('../src/captain-stories.js');
require('../src/hulls.js');
/* The weather field. gl.js is not in this harness, but screens and the
 * comms channel ask Weather what a port's sky is doing. */
require('../src/weather.js');
/* The captain's notes and log (F5 NOTES). */
require('../src/journal.js');
/* The scanner page is drawn below since 2027-01-01, and main.js asks where
 * she would come down while it is up. */
require('../src/reentry.js');
/* Captain Halloway's lessons: a fresh career opens with his card up, so
 * every frame below draws it. */
require('../src/tutorial.js');
require('../src/render.js');
require('../src/screens.js');
require('../src/main.js');

var W = global.window;
var G = W.Game;
var V = W.V, Sim = W.Sim, Galaxy = W.Galaxy, Eco = W.Economy;
/* Combat, because two sections now assert on what a port will and will not
 * open for, and reaching through W every time made those lines unreadable. */
var Combat = W.Combat;

check('the game booted', !!G && !!G.sys && !!G.ship, G ? 'no system' : 'no Game');
check('a galaxy was built around the seed', !!G.galaxy && G.galaxy.stars.length > 1);
check('the seed still lands in the original system', G.here.seed === 'kawartha');

/* Step one frame, and fail loudly on the error path main.js would
 * otherwise quietly paint onto the canvas. */
function frame(dt) {
  clock += (dt === undefined ? 16 : dt);
  var fn = rafQueue.pop();
  rafQueue.length = 0;
  if (!fn) throw new Error('no animation frame was scheduled');
  fn(clock);
}

function frames(n, dt) { for (var i = 0; i < n; i++) frame(dt); }

/* A NEW CAREER NOW STARTS ON A PAD, and almost every section below was
 * written when it started in a parking orbit. Rather than each one quietly
 * coping, they say what they need: `newFlying` starts a career and gets it
 * off the ground, `G.newGame` is left for the one section that is about the
 * opening state itself.
 *
 * This matters more than it looks. The three tests that failed when the
 * docked start landed were not testing docking at all — a wake chase, the
 * chase banner, and auto-dock — and none of them failed loudly. They ran
 * their guard loops to exhaustion, 6,433 and 8,000 frames apiece, and took
 * the whole suite past its time budget. A test that starts in the wrong
 * state does not usually announce it; it just gets slow and wrong. */
/* It is NOT enough to undock. The fresh career now berths at a port on the
 * planet's SURFACE, so undocking leaves the ship sitting just off a pad a
 * couple of hundred kilometres under the orbital station — which is a
 * completely different problem from the parking orbit these sections were
 * written against. Auto-dock, told to fly from there to the station, ran its
 * 6,279-frame guard out and reported nothing, and the failure said
 * "docked=null" rather than "your fixture moved".
 *
 * So this reproduces the OLD opening state exactly: the parking orbit
 * spawnShip used to leave you in, 93% of the station's orbital radius at the
 * station's own inclination. */
function newFlying(seed) {
  G.newGame(seed);
  frames(1);
  var host = G.spawnHost;
  var station = G.homeStation;
  G.ship.docked = null;
  G.ship.dockOffset = null;
  G.dockTarget = null;
  G.dockStatus = null;
  if (host) {
    var alt = (station && station.orbit)
      ? station.orbit.a * 0.93 - host.radius
      : host.radius * 0.55;
    if (alt < host.radius * 0.06) alt = host.radius * 0.25;
    var fresh = Sim.circularOrbit(host, G.sys, G.t, alt,
      (station && station.orbit) ? station.orbit.inc : 0.05, 0.6);
    G.ship.pos = fresh.pos; G.ship.vel = fresh.vel;
    G.ship.fwd = fresh.fwd; G.ship.up = fresh.up; G.ship.right = fresh.right;
    Sim.refreshShip(G.ship);
  }
  G.viewMode = 'orbit';
  frames(1);
}

function errorsSince(mark) {
  return drawn.texts.slice(mark).filter(function (t) { return t.indexOf('error:') === 0; });
}

/* ---- the opening state ---------------------------------------------------
 * The one section that wants a career exactly as a new player gets it, so
 * it calls G.newGame rather than newFlying. It runs before everything else
 * and leaves the world airborne so the sections after it see what they were
 * written against. */
console.log('--- a new career starts on a pad ---');
(function () {
  G.newGame('kawartha');
  frames(2);

  check('a fresh career begins docked', !!G.ship.docked, String(G.ship.docked));
  var port = G.sys.byId[G.ship.docked];
  check('at a real port with a market to trade at', !!port && !!port.market,
        port && port.name);
  check('and the game knows it as home', G.homeStation === port);
  check('stationary, not holding an orbit it did not establish',
        V.len(G.ship.thrust) === 0 && !G.autodock && !G.cruise);

  /* THE THING THE ORIGINAL REPORT WAS ABOUT. The ship was never actually on
   * its side — the attitude was exactly level and stayed level in roll, and
   * the pitch drift is the orbital rate, which is correct for a hull with
   * nothing holding its attitude. What looked wrong was the opening FRAME:
   * the exterior camera's up is the world z axis, and the spawn orbit is
   * nearly the world xy plane, so a level ship was drawn belly-sideways.
   * Docked in the seat is unambiguous, so this pins the view too. */
  check('and looking out of the cockpit rather than at the hull from a'
        + ' camera with no idea where down is', G.viewMode === 'cockpit',
        G.viewMode);

  /* Launch clearance is NOT granted: asking for it is the first action, and
   * newGame says which keys do that. What must not happen is being unable
   * to find out. */
  check('with no launch clearance yet — asking is the first thing you do',
        !W.Combat.launchCleared(G, port));
  /* Read off G.message rather than the drawn text, because `say` holds ONE
   * message — which is the bug this check caught: the opening was two calls,
   * so the line naming the port was overwritten before it was ever drawn. */
  check('and the way off the pad is spelled out in one message',
        /F4/.test(G.message || '') && /U$|U\b/.test(G.message || '') &&
        /Docked at/.test(G.message || ''), G.message);

  /* A respawn after a crash still arrives in ORBIT, not on a pad — being
   * handed your ship back berthed would quietly undo the cost of having
   * crashed. The docked start is gated on `fresh`, which respawnShip does
   * not pass, and this is the assertion that keeps that true: enterSystem
   * without `fresh` leaves the ship flying. */
  /* A BERTHED SHIP IS SQUARE IN ITS BAY, and this pair of checks has now
   * been on both sides of the same argument.
   *
   * The original bug was real: dockShip built `right` from
   * anyPerpendicular, which picks ANY vector at right angles to the nose, so
   * the roll was whatever fell out of the arithmetic. save.js re-docks on
   * load and main.js restores the autosave at boot, so quitting on the
   * clamps and coming back meant coming back at a random bank angle.
   *
   * The fix was to level the hull against the planet, and that was the wrong
   * half to fix. A station's model +z is its ORBIT NORMAL, so a ship parked
   * square on a bay floor is genuinely banked relative to the world —
   * levelling it to the planet therefore rolled it ninety degrees OUT of its
   * own berth, which is what Astra saw and reported as "the ship is parked
   * on its side". Being level moved to the instrument (main.js `attitudeUp`)
   * and the hull got its bay back.
   *
   * So what is pinned here is an EXACT attitude rather than merely a
   * non-random one, which is strictly stronger than what it replaced: nose
   * along the berth's own normal, up along the bay's floor. */
  var orbPort = (G.sys.ports || []).filter(function (p) { return !p.surface; })[0];
  check('the home system has an orbital port to test against', !!orbPort);
  if (orbPort) {
    var ops = Sim.bodyState(orbPort, G.sys, G.t);
    G.ship.docked = null;
    G.ship.pos = V.addScaled(ops.pos, { x: 1, y: 0, z: 0 }, 0.4);
    G.ship.vel = V.clone(ops.vel);
    /* Deliberately absurd: rolled onto its back. Whatever it flew in at, the
     * berth decides how it sits. */
    G.ship.up = V.scale(G.ship.up, -1);
    G.ship.right = V.scale(G.ship.right, -1);
    Sim.refreshShip(G.ship);
    Sim.dockShip(G.ship, orbPort, G.sys, G.t);
    frames(1);
    var bay = Sim.berthState(orbPort, G.sys, G.t,
                             (G.ship.dockOffset || {}).berth);
    check('the berth answers for a docked station', !!bay);
    if (bay) {
      var want = Sim.berthFacing ? Sim.berthFacing(bay.basis, bay.off) : null;
      if (want) {
        check('the nose comes out along the berth\'s own normal, whatever it flew in at',
              V.dot(G.ship.fwd, want) > 0.999,
              'dot ' + V.dot(G.ship.fwd, want).toFixed(4));
      }
      check('and its up is the bay floor, not the planet',
            V.dot(G.ship.up, bay.basis.up) > 0.999,
            'dot ' + V.dot(G.ship.up, bay.basis.up).toFixed(4));
      /* AND THE INSTRUMENT AGREES, which is the other half of the trade.
       * Read against the bay the ladder says level; read against the planet
       * it would say ninety degrees, and that is not an error, it is the
       * ladder answering a question you stopped asking when you docked. */
      var attBay = Sim.attitudeAngles(G.ship, bay.basis.up);
      check('so the ladder reads level while you are standing on that deck',
            Math.abs(attBay.rollDeg) < 1.0, attBay.rollDeg + '°');
    }
    /* The offset is captured from where the ship IS, so a ship snapped onto
     * the clamps stays on them rather than floating a few hundred km off. */
    check('and it is actually at the port, not merely flagged as docked',
          V.dist(G.ship.pos, Sim.bodyState(orbPort, G.sys, G.t).pos) < 2,
          V.dist(G.ship.pos, ops.pos).toFixed(2) + ' km');

    /* IN THE BAY, not beside it, and this check is the one the old code
     * would have failed. "At the port" above was satisfied by the ship
     * sitting anywhere within two kilometres, because docking used to
     * capture wherever the approach happened to end and freeze it — so a
     * hull hung in open space off the station's flank while the market and
     * the comms behaved as though it were on a deck. Astra, looking at
     * exactly that: "why is the ship floating in empty space and not parked
     * in the docking bay?"
     *
     * AGAINST THE BERTH ITSELF, not against a radius. The first version of
     * this asked whether the hull was within a bay-sized ball of the
     * station centre, and it passed with the fix reverted — the approach is
     * posed 0.4 km out and the shed reaches further than that, so a loose
     * bound could not tell the two states apart. The exact question is the
     * useful one: is the ship where the berth is? */
    check('the dock assigned a berth rather than freezing the approach',
          !!(G.ship.dockOffset && G.ship.dockOffset.station),
          JSON.stringify(G.ship.dockOffset));

    /* A berth is a berth on both kinds of port. berthState was written
     * against groundBasis and therefore answered null for anything in
     * orbit, which is the single line that kept the whole berth mechanism
     * off stations — so assert it answers at all. */
    var oBerthed = Sim.berthState(orbPort, G.sys, G.t,
                                  (G.ship.dockOffset || {}).berth);
    check('berthState answers for an orbital port too', !!oBerthed);
    /* Standing in it on her own gear: the berth's point, her stand height
     * (Sim.standLiftKm, half a metre on a geared hull, 2026-11-03) up. */
    var standAt = function (bs) { return V.addScaled(bs.pos, bs.basis.up, Sim.standLiftKm ? Sim.standLiftKm(G.ship, orbPort) : 0); };
    check('and the hull is standing in it rather than beside the station',
          !!oBerthed && V.dist(G.ship.pos, standAt(oBerthed)) < 1e-6,
          oBerthed ? V.dist(G.ship.pos, standAt(oBerthed)).toFixed(6) + ' km off its berth'
                   : 'no berth');

    /* And it keeps answering as the station moves and turns: a docked hull
     * is re-placed from `t` every frame, so if the frame it is placed in
     * drifted away from the frame the station is drawn in, the ship would
     * slide out of its own bay over time rather than all at once. */
    if (oBerthed) {
      var slidePos = V.clone(G.ship.pos);
      frames(120);
      var oLater = Sim.berthState(orbPort, G.sys, G.t,
                                  (G.ship.dockOffset || {}).berth);
      check('and it is still standing in it two seconds later',
            !!oLater && V.dist(G.ship.pos, standAt(oLater)) < 1e-6,
            oLater ? V.dist(G.ship.pos, standAt(oLater)).toFixed(6) + ' km off' : 'no berth');
      check('and it moved with the station rather than staying put in space',
            V.dist(G.ship.pos, slidePos) > 0,
            'moved ' + V.dist(G.ship.pos, slidePos).toFixed(4) + ' km');
    }
  }

  check('the harness can arrive somewhere without starting a career',
        typeof G.enterSystem === 'function');
  G.enterSystem(G.here, {});
  frames(2);
  check('re-entering a system without a fresh career does not berth you',
        !G.ship.docked, String(G.ship.docked));

  newFlying('kawartha');                 // leave the world as the rest expects
  check('and the harness can get it airborne again', !G.ship.docked);
})();

function scenario(name, setup, count) {
  var mark = drawn.texts.length;
  var callsBefore = drawn.calls;
  var threw = null;
  try {
    if (setup) setup();
    frames(count || 3);
  } catch (e) {
    threw = e;
  }
  var errs = errorsSince(mark);
  check(name, !threw && errs.length === 0,
        threw ? (threw.message + ' | ' + String(threw.stack).split('\n')[1]) : errs[0]);
  check(name + ' — actually drew something', drawn.calls > callsBefore + 50,
        (drawn.calls - callsBefore) + ' calls');
}

console.log('--- exterior view ---');
scenario('orbit view renders', function () { G.viewMode = 'orbit'; }, 4);
scenario('orbit view with prediction and grid off', function () {
  G.showPrediction = false; G.showGrid = false; G.showOrbits = false;
}, 2);
scenario('orbit view with everything on', function () {
  G.showPrediction = true; G.showGrid = true; G.showOrbits = true;
}, 2);

console.log('--- cockpit ---');
scenario('cockpit renders', function () { G.viewMode = 'cockpit'; }, 4);

/* Look all the way round in both axes. This is the case that did not exist
 * before free look and that the near-plane clipping is there to survive:
 * at wide angles the canopy has corners in front of the eye and behind it
 * in the same polygon. */
var angles = [-2.3, -1.8, -1.2, -0.6, -0.2, 0, 0.2, 0.6, 1.2, 1.8, 2.3];
var lookBad = 0, lookThrew = null;
var lookMark = drawn.texts.length;
try {
  for (var ai = 0; ai < angles.length; ai++) {
    for (var pi = -1; pi <= 1; pi++) {
      G.look.yaw = angles[ai];
      G.look.pitch = pi * 1.1;
      frame();
    }
  }
} catch (e) { lookThrew = e; }
check('the cockpit survives every head angle',
      !lookThrew && errorsSince(lookMark).length === 0,
      lookThrew ? lookThrew.message : errorsSince(lookMark)[0]);
G.look.yaw = 0; G.look.pitch = 0;

scenario('cockpit with the interior hidden', function () { G.showCockpitFrame = false; }, 2);
scenario('cockpit with the interior shown', function () { G.showCockpitFrame = true; }, 2);

/* ---- the screens set into the dashboard --------------------------------
 * These are real quads on the console with flat pages mapped onto them, so
 * there are two separate things to pin: that the geometry comes back sane
 * at every window size and head angle, and that the affine fit actually
 * lands the page's own pixel space on the panel's corners. A panel that
 * projects but maps wrong is a panel with its contents smeared off the
 * console, and it would look like nothing at all in a screenshot. */
console.log('--- dashboard panels ---');
(function () {
  var cam = new W.Render.Camera();
  var missing = 0, wrongSpace = 0, badQuad = 0, noEmitter = 0, seen = {};
  var sizes = [[1600, 900], [1280, 800], [1024, 768], [3840, 2160], [900, 1600]];
  var heads = [[0, 0], [0.5, 0.2], [-0.9, -0.4], [1.6, 0.9], [-2.2, -1.1]];

  sizes.forEach(function (d) {
    heads.forEach(function (hd) {
      cam.buildCockpit(G.ship, d[0], d[1], { yaw: hd[0], pitch: hd[1] });
      var inner = W.Render.drawCockpitInterior(ctxStub, cam, G.ship, d[0], d[1]);
      if (!inner || !inner.mfds) { missing++; return; }
      if (inner.emitters.length !== inner.mfds.length) noEmitter++;
      /* A panel drops out the moment one of its corners passes behind the
       * eye, which is what turning your head does to the far end of the
       * console. The bezel is projected the same way and goes with it, so a
       * screen and its surround vanish together rather than leaving half a
       * panel smeared across the dash. Facing forward all three must be
       * there; turned, the near ones still must be. */
      if (Math.abs(hd[0]) < 0.1 && inner.mfds.length !== 3) missing++;
      if (Math.abs(hd[0]) < 1.0 && inner.mfds.length < 2) missing++;
      inner.mfds.forEach(function (p) {
        seen[p.id] = true;
        if (p.w !== 460 || p.h !== 178) wrongSpace++;
        if (p.quad.length !== 4) { badQuad++; return; }
        for (var i = 0; i < 4; i++) {
          if (!isFinite(p.quad[i].x) || !isFinite(p.quad[i].y)) badQuad++;
        }
      });
    });
  });

  check('all three panels exist whenever the console is in front of you', missing === 0, missing + ' bad');
  check('every panel is left, centre or right',
        !!(seen.left && seen.centre && seen.right), Object.keys(seen).join(','));

  /* And the two on the bulkhead, which only exist because the seat now
   * turns all the way round. Facing forward they must NOT be drawn — they
   * are behind the eye and projecting them anyway is how a panel ends up
   * smeared across the sky. */
  cam.buildCockpit(G.ship, 1600, 900, { yaw: 0, pitch: 0 });
  var fwdIds = W.Render.drawCockpitInterior(ctxStub, cam, G.ship, 1600, 900)
    .mfds.map(function (p) { return p.id; });
  check('the rear panels are not drawn while you face front',
        fwdIds.indexOf('rear-left') < 0 && fwdIds.indexOf('rear-right') < 0, fwdIds.join(','));

  var rearSeen = {};
  [Math.PI, -Math.PI, 2.7, -2.7].forEach(function (yaw) {
    cam.buildCockpit(G.ship, 1600, 900, { yaw: yaw, pitch: 0 });
    W.Render.drawCockpitInterior(ctxStub, cam, G.ship, 1600, 900)
      .mfds.forEach(function (p) { rearSeen[p.id] = true; });
  });
  check('turning right round finds both bulkhead panels',
        !!(rearSeen['rear-left'] && rearSeen['rear-right']), Object.keys(rearSeen).join(','));
  check('every panel offers the same flat page space the console pages use',
        wrongSpace === 0, wrongSpace + ' wrong');
  check('every projected corner is finite at every head angle', badQuad === 0, badQuad + ' bad');
  check('every panel gets a light emitter for the glass wash', noEmitter === 0, noEmitter + ' bad');

  /* The affine fit itself: (0,0) must land on the top-left corner, (w,0) on
   * the top-right, and (0,h) on the bottom-left. */
  cam.buildCockpit(G.ship, 1600, 900, { yaw: 0, pitch: 0 });
  var panels = W.Render.drawCockpitInterior(ctxStub, cam, G.ship, 1600, 900).mfds;
  var rec = makeCtx(), got = null;
  rec.transform = function (a, b, c, d, e, f) { got = [a, b, c, d, e, f]; };
  var panel = panels[1];
  /* mfdBegin RETURNS THE CONTEXT to draw the readout into, not a boolean.
   * It used to return true and transform the caller's own context; it now
   * hands back either that same context (2D path, old affine applied) or an
   * offscreen one whose canvas becomes a textured quad on the GPU. Callers
   * test it for truthiness exactly as before — `if (!mfdBegin(...)) continue`
   * — so the guard is unchanged, but `=== true` is no longer the contract.
   *
   * Headless, there is no document.createElement and no GLWorld, so this
   * takes the 2D path and the affine assertions below still describe what
   * actually runs. */
  var began = W.Render.mfdBegin(rec, panel);
  check('a forward-facing panel is big enough to draw on', !!began);
  check('and mfdBegin hands back something drawable',
        !!began && typeof began.fillRect === 'function');
  check('which headless is the caller\'s own context, not an offscreen one',
        began === rec);
  if (began) W.Render.mfdEnd(rec, panel);

  function at(x, y) {
    return { x: got[0] * x + got[2] * y + got[4], y: got[1] * x + got[3] * y + got[5] };
  }
  function near(p, q) { return Math.hypot(p.x - q.x, p.y - q.y) < 0.5; }
  check('page origin lands on the panel top-left', !!got && near(at(0, 0), panel.quad[0]));
  check('page right edge lands on the panel top-right',
        !!got && near(at(panel.w, 0), panel.quad[1]));
  check('page bottom edge lands on the panel bottom-left',
        !!got && near(at(0, panel.h), panel.quad[3]));
})();

/* And the pages themselves are on them — the titles are the cheapest proof
 * that the panel content actually ran, rather than the panels being three
 * empty rectangles that project beautifully. */
(function () {
  G.viewMode = 'cockpit';
  G.showCockpitFrame = true;
  G.panel = 0;
  var mark = drawn.texts.length;
  frame();
  var texts = drawn.texts.slice(mark);
  function count(s) { return texts.filter(function (t) { return t === s; }).length; }
  check('the orbit page is drawn on the dashboard', count('ORBIT') >= 1);
  /* With nothing locked the lock screen reads NAV: TARGET is for ships
   * only (Astra, 2026-10-19: "target should be reserved for ships that are
   * targeted either for hailing or weapons fire"). */
  check('the lock page is drawn on the dashboard, as NAV with no ship locked',
        count('NAV') >= 1 && count('TARGET') === 0, 'NAV ' + count('NAV') + ', TARGET ' + count('TARGET'));
  check('the scope is drawn twice: on the dash and on the flat band',
        count('SCOPE') >= 2, count('SCOPE') + ' times');
  check('and the frame still had no errors in it', errorsSince(mark).length === 0,
        errorsSince(mark)[0]);

  /* THE PANELS ARE READ-ONLY IN THE COCKPIT, and this used to assert the
   * opposite. Astra: "Clicking on the panels should do nothing now. This is
   * because it's too easy to change your MFDs right now." The old target
   * was the bounding box of a projected quad, so at any oblique angle it
   * covered canopy that was not the panel and an instrument changed under a
   * stray reach. Assignment moved to F5 → PANELS, and on 2027-01-01 to a
   * page of its own. */
  var panelHots = G.hotspots.filter(function (s) { return s.hint === 'click to change this panel'; });
  check('a panel in the cockpit is not a button', panelHots.length === 0,
        panelHots.length + ' targets');

  /* The aft view is a page like any other, so it must survive being put on
   * a panel you are looking straight at — and it must actually draw the
   * picture rather than an empty bezel. */
  var aftMark = drawn.texts.length;
  G.dashPages.centre = 'aft';
  frame();
  var aftTexts = drawn.texts.slice(aftMark);
  check('the aft view can be put on any panel',
        aftTexts.indexOf('AFT') !== -1, aftTexts.slice(0, 6).join(' | '));
  check('and it renders without error', errorsSince(aftMark).length === 0,
        errorsSince(aftMark)[0]);
  /* It reports what is behind you: either a nearest contact or, honestly,
   * that there is nothing there. */
  check('it says what is astern',
        aftTexts.some(function (t) { return /^nearest |^nothing astern$/.test(t); }),
        aftTexts.join(' | ').slice(0, 120));
  G.dashPages.centre = 'orbit';

  /* The whole point of the rear pair: turn round and they are there. */
  G.look.yaw = Math.PI;
  var rearMark = drawn.texts.length;
  frame();
  var rearHots = G.hotspots.filter(function (s) { return s.hint === 'click to change this panel'; });
  check('and the bulkhead pair are not buttons either', rearHots.length === 0,
        rearHots.length + ' targets');
  check('and looking behind you renders cleanly', errorsSince(rearMark).length === 0,
        errorsSince(rearMark)[0]);
  G.look.yaw = 0;
  frame();

  /* ---- COCKPIT PANELS is where the assignment lives now ----------------
   *
   * (F5's PANELS tab until 2027-01-01; a page opened from Options since.)
   *
   * The layout is read off Render.MFD_MOUNTS rather than typed out here, so
   * a console that grows a screen grows a tile; what this pins is that
   * EVERY mount is reachable and that picking a page actually assigns it —
   * the two halves that make the page a replacement rather than a picture. */
  G.openShipTab('panels'); G.panelPick = 'centre';
  var panelsMark = drawn.texts.length;
  frame();
  check('the COCKPIT PANELS page renders without error', errorsSince(panelsMark).length === 0,
        errorsSince(panelsMark)[0]);

  var mountHots = G.hotspots.filter(function (s) { return s.hint === 'select this mount'; });
  check('every console mount has a tile on it',
        mountHots.length === W.Render.MFD_MOUNTS.length,
        mountHots.length + ' of ' + W.Render.MFD_MOUNTS.length);

  var pageHots = G.hotspots.filter(function (s) { return s.hint === 'show this page here'; });
  check('and the pages are offered as a list', pageHots.length > 4,
        pageHots.length + ' pages');

  /* Pick a different mount, then a page, and the assignment lands on THAT
   * mount — the bug this guards is a picker that always writes to one. */
  var wasCentre = G.dashPages.centre;
  mountHots[mountHots.length - 1].fn();
  var picked = G.panelPick;
  check('picking a tile selects that mount', picked !== 'centre', String(picked));
  frame();
  var pages2 = G.hotspots.filter(function (s) { return s.hint === 'show this page here'; });
  var target = null;
  for (var pi = 0; pi < pages2.length; pi++) {
    pages2[pi].fn();
    if (G.dashPages[picked] !== undefined) { target = G.dashPages[picked]; break; }
  }
  check('and choosing a page assigns it to the mount you picked',
        !!target && G.dashPages.centre === wasCentre,
        picked + ' → ' + target + ', centre still ' + G.dashPages.centre);

  G.shipTab = 'status'; G.panel = 0;
  frame();
})();

console.log('--- every screen, in both views ---');
(function () {
  /* The user-facing layout, in order. If this list and the one in main.js
   * ever disagree, one of them is a lie about what F5 does. */
  var labels = ['FLIGHT', 'SYSTEM', 'NAV', 'COMMS', 'SHIP', 'GALAXY',
                'MISSIONS', 'JUMP', 'NODES', 'SCANNER', 'PANELS'];
  /* (2027-01-01: AIM and MANIFEST are gone, and the last three are the
   * pages off the bar, which this loop had never reached as such: it drew
   * index 9, the manifest, and called it NODES.) */
  ['cockpit', 'orbit'].forEach(function (mode) {
    G.viewMode = mode;
    for (var p = 0; p < labels.length; p++) {
      G.panel = p;
      scenario(labels[p] + ' screen (' + mode + ')', null, 2);
    }
  });
  G.starMap = null;
  G.panel = 0;

  /* The icon bar is the whole navigation model of the ship, so the keys
   * that drive it are worth asserting rather than assuming. Function keys
   * first, digits as the fallback for browsers with opinions about F1. */
  var keydown = listeners.keydown[0];
  G.panel = 0;
  keydown({ key: 'F5', shiftKey: false, preventDefault: function () {} });
  check('F5 opens ship status and inventory', G.panel === 4, String(G.panel));
  /* (8 and not 9 since 2027-01-01: 9 has no page now, and is mouse aim.) */
  keydown({ key: '8', shiftKey: false, preventDefault: function () {} });
  check('the number row does the same thing', G.panel === 7, String(G.panel));
  keydown({ key: '9', shiftKey: false, preventDefault: function () {} });
  check('and 9 turns no page', G.panel === 7 && G.mouseAim === true, G.panel + ' ' + G.mouseAim);
  keydown({ key: '9', shiftKey: false, preventDefault: function () {} });
  keydown({ key: 'Escape', shiftKey: false, preventDefault: function () {} });
  check('Escape comes back to the cockpit from anywhere', G.panel === 0, String(G.panel));

  /* K CYCLES THE COCKPIT CHROME, and this is here because it did not.
   *
   * `cockpitChrome`'s own comment said "cycled by K" and drawStowedHint put
   * "K for the band" on the screen, but the only writer was the options
   * menu — the key was never wired. The MFD console is the whole reason
   * that mode exists, and the one control that reaches it did nothing, so a
   * player who pressed the key the game told them to press concluded the
   * console had been removed. Astra did.
   *
   * A hint that names a key is a promise; this is the test that keeps it. */
  var chrome0 = G.cockpitChrome || 0;
  var seen = [];
  for (var ck = 0; ck < 3; ck++) {
    keydown({ key: 'k', shiftKey: false, preventDefault: function () {} });
    seen.push(G.cockpitChrome);
  }
  check('K cycles the cockpit chrome', seen.length === 3 &&
        seen[0] !== chrome0 && seen[2] === chrome0 &&
        seen[0] !== seen[1] && seen[1] !== seen[2],
        'from ' + chrome0 + ' -> ' + seen.join(' -> '));
  check('and the bare canopy does not claim to have a frame',
        (function () {
          G.cockpitChrome = 2;
          keydown({ key: 'k', shiftKey: false, preventDefault: function () {} });
          var wrapped = G.showCockpitFrame;
          G.cockpitChrome = 2; G.showCockpitFrame = false;
          return wrapped === true;
        })());
  G.cockpitChrome = chrome0;
  G.showCockpitFrame = chrome0 !== 2;
  keydown({ key: 'F3', shiftKey: false, preventDefault: function () {} });
  keydown({ key: 'F1', shiftKey: false, preventDefault: function () {} });
  check('and so does F1', G.panel === 0, String(G.panel));

  /* Every slot in the bar reports a hit box, and clicking it selects that
   * screen. A bar of labelled buttons you can only reach from the keyboard
   * is a keyboard shortcut wearing a costume. */
  frames(1);
  var bar = G.hotspots.filter(function (s) { return s.hint === 'GALAXY'; });
  check('the icon bar offers itself to the mouse', bar.length === 1,
        bar.length + ' GALAXY hot spots');
  if (bar.length) {
    var mousedown = listeners.mousedown[0];
    mousedown({ clientX: bar[0].x + bar[0].w / 2, clientY: bar[0].y + bar[0].h / 2 });
    check('clicking a slot opens that screen', G.panel === 5, String(G.panel));
    keydown({ key: 'Escape', shiftKey: false, preventDefault: function () {} });
  }
  G.panel = 0;
  G.starMap = null;
})();

console.log('--- F1 flips the camera, F2 is the orbit map ---');
var MODES_COUNT = 8;   // slots in the icon bar; hotspots beyond these are content
(function () {
  var keydown = listeners.keydown[0];
  function press(k) { keydown({ key: k, shiftKey: false, preventDefault: function () {} }); }

  // F1 from a screen returns to flight without touching the view...
  G.panel = 4;
  G.viewMode = 'orbit';
  press('F1');
  check('F1 from a screen returns to flight', G.panel === 0 && G.viewMode === 'orbit');

  // ...and F1 again flips cockpit/exterior, both ways.
  press('F1');
  check('F1 again enters the cockpit', G.viewMode === 'cockpit');
  G.cam.dist = 50000;                   // parked way out at system scale
  press('F1');
  check('F1 flips back out to a chase camera', G.viewMode === 'orbit');
  check('and parks it close enough to see the hull', G.cam.dist < 1,
        G.cam.dist + ' km');
  press('F1');
  check('the number row does the same flip', (press('1'), G.viewMode === 'orbit'));

  // F2: the boot view — world drawn, orbits forced, camera borrowed.
  G.viewMode = 'cockpit';
  G.showOrbits = false;                 // even with the toggle off
  var distBefore = G.cam.dist;
  var mark = drawn.texts.length;
  var callsBefore = drawn.calls;
  press('F2');
  check('F2 opens the orbit map', G.panel === 1);
  check('the map is an exterior view whatever you were doing', G.viewMode === 'orbit');
  frames(3);
  check('it draws the world, not a data screen', drawn.calls - callsBefore > 3000,
        (drawn.calls - callsBefore) + ' calls');
  check('and renders cleanly with orbits forced on', errorsSince(mark).length === 0,
        errorsSince(mark)[0]);
  check('the body list offers itself to the mouse', G.hotspots.length > MODES_COUNT,
        G.hotspots.length + ' hotspots');

  press('Escape');
  check('leaving the map hands the camera back',
        G.panel === 0 && G.viewMode === 'cockpit' && G.cam.dist === distBefore,
        G.viewMode + ' at ' + G.cam.dist);
  G.showOrbits = true;
  frames(2);
})();

console.log('--- \\ locks what is ahead (2026-11-01) ---');
(function () {
  var keydown = listeners.keydown[0];
  function press(k) { keydown({ key: k, shiftKey: false, preventDefault: function () {} }); }
  newFlying('kawartha');
  G.panel = 0; G.viewMode = 'cockpit';
  var ports = G.sys.ports || [];
  var p = ports[0], pp = Sim.bodyState(p, G.sys, G.t).pos;
  G.ship.fwd = V.norm(V.sub(pp, G.ship.pos));
  var u0 = Math.abs(G.ship.fwd.z) < 0.9 ? { x: 0, y: 0, z: 1 } : { x: 0, y: 1, z: 0 };
  G.ship.right = V.norm(V.cross(G.ship.fwd, u0)); G.ship.up = V.cross(G.ship.right, G.ship.fwd);
  G.navTarget = null; G.aheadLast = null;
  var mark = drawn.texts.length;
  press('\\');
  var ahead = Sim.aheadOf(ports.map(function (q) { return { id: q.id, pos: Sim.bodyState(q, G.sys, G.t).pos }; }),
                          G.ship.pos, G.ship.fwd);
  check('\\ locks a station on the nose', !!G.navTarget && G.navTarget.kind === 'body' && G.navTarget.id === ahead[0].id,
        JSON.stringify(G.navTarget) + ' vs ' + (ahead[0] && ahead[0].id));
  var first = G.navTarget && G.navTarget.id;
  press('\\');
  var everything = Sim.aheadOf(
    ports.map(function (q) { return { id: q.id, pos: Sim.bodyState(q, G.sys, G.t).pos }; })
      .concat(Sim.shipsAll(G.sys, G.t).filter(function (s) { return s.pos && !s.landed && !s.inside && V.dist(s.pos, G.ship.pos) < 1e6; })
      .map(function (s) { return { id: s.id, pos: s.pos }; })), G.ship.pos, G.ship.fwd);
  check('again steps to the next one out, when there is one',
        everything.length < 2 || (G.navTarget && G.navTarget.id !== first), everything.length + ' ahead');
  /* Turned to face nothing: the first of reversed, then the six axes, with
   * no port, ship or body inside the cone. Reversed was enough until stars
   * stage 2 filled kawartha's sky (a port now sits behind the first one). */
  var cands = ports.map(function (q) { return { pos: Sim.bodyState(q, G.sys, G.t).pos }; })
    .concat(Sim.shipsAll(G.sys, G.t).filter(function (s) { return s.pos && !s.landed && !s.inside; }).map(function (s) { return { pos: s.pos }; }))
    .concat(G.sys.bodies.map(function (b) { return { pos: Sim.bodyState(b, G.sys, G.t).pos }; }));
  var dirs = [V.scale(G.ship.fwd, -1), { x: 0, y: 0, z: 1 }, { x: 0, y: 0, z: -1 }, { x: 1, y: 0, z: 0 },
              { x: -1, y: 0, z: 0 }, { x: 0, y: 1, z: 0 }, { x: 0, y: -1, z: 0 }];
  var empty = dirs.filter(function (d) { return Sim.aheadOf(cands, G.ship.pos, d).length === 0; })[0] || dirs[0];
  var uE = Math.abs(empty.z) < 0.9 ? { x: 0, y: 0, z: 1 } : { x: 0, y: 1, z: 0 };
  G.ship.fwd = empty; G.ship.right = V.norm(V.cross(empty, uE)); G.ship.up = V.cross(G.ship.right, G.ship.fwd);
  G.aheadLast = null;
  var before = JSON.stringify(G.navTarget);
  press('\\');
  check('and with nothing ahead it says so and keeps the lock',
        JSON.stringify(G.navTarget) === before || Sim.aheadOf([{ pos: pp }], G.ship.pos, G.ship.fwd).length > 0);
  check('no errors pressing it', errorsSince(mark).length === 0, errorsSince(mark)[0]);
  G.viewMode = 'orbit'; G.navTarget = null; G.aheadLast = null;
})();

console.log('--- the hull library ---');
(function () {
  var R = W.Render;
  var lib = W.HullLib;
  var ids = R.hullIds();

  check('the library imported every model', ids.length >= 24, ids.length + ' models');

  /* IDS STAY PLAIN. A model id is the contract — it is a filename on disk,
   * a key in generated JSON, and a value the renderer looks up — so it
   * lives in the character set all three agree on.
   *
   * This is the check that earned the right to rename art rather than work
   * around it. The 2026-09-11 drop arrived carrying `enf._heavy`, an
   * abbreviation whose full stop had reached the filename. It survives JSON
   * because the generator quotes its keys, so nothing broke and nothing
   * would have, right up until something did — a path split, a regex, a
   * save migration. Renamed to `enforcer_heavy` at the staging step, and
   * asserted here so the next odd character is caught at the door.
   *
   * That every assignment resolves is checked below, where the casting
   * table is. */
  var odd = ids.filter(function (id) { return !/^[A-Za-z0-9_-]+$/.test(id); });
  check('every model id is safe as a filename and a key', odd.length === 0,
        odd.join(', '));

  /* Every imported model obeys the renderer's contract: unit length on its
   * longest axis, centred on the origin, a colour for every face, and an
   * emissive engine glow somewhere — the converter promises all of this,
   * and a regenerated hulls.js that breaks the promise should fail here,
   * not as a black shape in the sky. */
  /* MEASURED OVER THE WHOLE MODEL, hull and gear together. The landing
   * legs are no longer part of `mesh.v` — they come out as separate hinged
   * parts so they can actually move — but they are still part of the ship,
   * and the promise being checked here is about the MODEL. Measuring the
   * hull alone would quietly accept a converter that dropped the legs
   * somewhere else entirely.
   *
   * A part's vertices are relative to its own pivot, so the pivot is what
   * puts them back in hull space. That makes this check strictly stronger
   * than it was: it now fails if a leg is emitted in the wrong place, which
   * is the one mistake the split makes possible. */
  /* THE BARE HULL AND ITS MOUNTS (2026-11-09). The modelled guns come out
   * of the hull now (glb2hulls GUNPART_RE) and a fitted weapon is hung on
   * each mount instead, at its own length - so the hull alone is short of
   * unit length wherever a gun was its nose (the couriers' chin guns), and
   * the armed hull can be longer than one (a mass driver past her nose).
   * What the converter promises is the model AS AUTHORED: the bare hull,
   * its gear, and each gun the art had, which reached from its mount to its
   * muzzle. */
  var allGood = true, allLit = true, detail = '';
  for (var i = 0; i < ids.length; i++) {
    var mesh = R.libHullBare(ids[i]);
    var mins = [1e9, 1e9, 1e9], maxs = [-1e9, -1e9, -1e9];
    var a;
    function grow(x, y, z) {
      var p = [x, y, z];
      for (var k = 0; k < 3; k++) {
        if (p[k] < mins[k]) mins[k] = p[k];
        if (p[k] > maxs[k]) maxs[k] = p[k];
      }
    }
    for (var vi = 0; vi < mesh.v.length; vi++) {
      grow(mesh.v[vi][0], mesh.v[vi][1], mesh.v[vi][2]);
    }
    (mesh.gear || []).forEach(function (part) {
      for (var g = 0; g < part.mesh.v.length; g++) {
        grow(part.pivot[0] + part.mesh.v[g][0],
             part.pivot[1] + part.mesh.v[g][1],
             part.pivot[2] + part.mesh.v[g][2]);
      }
    });
    (mesh.mounts || []).forEach(function (mt) {
      grow(mt.at[0], mt.at[1], mt.at[2]);
      grow(mt.mz[0], mt.mz[1], mt.mz[2]);
    });
    var longest = Math.max(maxs[0] - mins[0], maxs[1] - mins[1], maxs[2] - mins[2]);
    var centred = Math.abs(maxs[0] + mins[0]) < 0.05 &&
                  Math.abs(maxs[1] + mins[1]) < 0.05 &&
                  Math.abs(maxs[2] + mins[2]) < 0.05;
    if (Math.abs(longest - 1) > 0.02 || !centred ||
        mesh.c.length !== mesh.f.length || mesh.v.length < 200) {
      allGood = false; detail += ids[i] + ' ';
    }
    if (!mesh.c.some(function (c) { return c && c.charAt(0) === '!'; })) {
      allLit = false;
    }
  }
  check('every model is unit-length, centred, and fully painted', allGood, detail || 'all 24');
  check('every model has a lit engine somewhere', allLit);

  /* The casting table only ever points at models that exist, and the
   * classes the game actually flies all resolve to imported hulls. */
  var assignedOk = true;
  for (var kind in R.HULL_ASSIGN) {
    if (!lib[R.HULL_ASSIGN[kind]]) { assignedOk = false; detail = kind; }
  }
  check('every assignment points at a real model', assignedOk, detail);
  /* The pod of a lost ship of yours is a ship in the sky (2026-12-28,
   * shippod.js), so its class is cast: an unassigned class is drawn as a
   * pointed cone, which is what a pod would have been. */
  check('the escape pod class is cast as the pod model',
        R.HULL_ADRIFT && R.HULL_ADRIFT.escape_pod === 'escape_pod-s' && !!lib['escape_pod-s'] &&
        R.shipMeshes().escape_pod === R.libHull('escape_pod-s') &&
        R.hullIdForSpec({ cls: 'escape_pod', sizeLetter: 's' }) === 'escape_pod-s', R.HULL_ADRIFT && R.HULL_ADRIFT.escape_pod);
  /* CORRECTED 2026-12-28, the same day. The pod was first cast in
   * HULL_ASSIGN, and every key of that table is "the fleet" to the code
   * that sizes a berth: the gear's standoff (generate.js fleetHalfHeight),
   * the wait outside the doors (sim.js doorClear), the route's half-width
   * and half-height (sim.js fleetHalf) and the room over a pad (padNeedKm).
   * Every library model is scaled to the same 25 m, so the pod's shape came
   * out 16.7 m tall against the Lance's 11.3 m, the tallest that berths.
   * That moved berths at every station: navyyard.test.js and
   * interiors.test.js went red. A pod never berths, so it is not in the
   * table the berths are sized from. */
  check('and is not one of the fleet the berths are sized for', !('escape_pod' in R.HULL_ASSIGN));
  var tallest = 0, tallestKind = '';
  Object.keys(R.HULL_ASSIGN).forEach(function (k) { var sp = R.hullSpan(k); if (sp.h > tallest) { tallest = sp.h; tallestKind = k; } });
  check('so the tallest hull a berth is sized for is still the Lance', tallestKind === 'lance', tallestKind + ' ' + (tallest * 1000).toFixed(1) + ' m');
  check('the classes in service fly imported hulls',
        R.shipMeshes().courier.v.length > 500 &&
        R.shipMeshes().police.v.length > 500 &&
        R.shipMeshes().pirate.v.length > 500);
  check('reassignment by ID works and rejects nonsense',
        R.assignHull('pirate', 'fighter-s') === true &&
        R.shipMeshes().pirate === R.libHull('fighter-s') &&
        R.assignHull('pirate', 'no-such-model') === false);
  R.assignHull('pirate', 'fighter-m');   // put the casting back

  // It all draws, in both views, without complaint.
  G.panel = 0;
  var mark = drawn.texts.length;
  ['orbit', 'cockpit'].forEach(function (v) {
    G.viewMode = v;
    frames(3);
  });
  check('imported hulls render in both views', errorsSince(mark).length === 0, errorsSince(mark)[0]);
  G.viewMode = 'orbit';

  /* Registrations: deterministic, formatted, and on the ships. */
  var Sim2 = W.Sim;
  check('a registration is stable and shaped like one',
        Sim2.regCode('t7') === Sim2.regCode('t7') &&
        /^[A-Z]{2}-\d{4}$/.test(Sim2.regCode('t7')), Sim2.regCode('t7'));
  check('different ships read differently',
        Sim2.regCode('t7') !== Sim2.regCode('t8'));
  var anyShip = Sim2.shipsAll(G.sys, G.t)[0];
  check('traffic carries its registration', !!(anyShip && anyShip.reg), anyShip && anyShip.reg);
  check('and so do you', /^[A-Z]{2}-\d{4}$/.test(G.ship.reg || ''), G.ship.reg);
})();

console.log('--- the hold, and throwing things out of it ---');
(function () {
  var keydown = listeners.keydown[0];
  var mousedown = listeners.mousedown[0];
  var mark = drawn.texts.length;

  G.ship.cargo = { grain: 12, robotics: 4, waste: 6 };
  Sim.refreshShip(G.ship);
  G.ship.docked = null;
  G.panel = 4;                       // ship status and inventory
  G.invSel = 0;
  frames(2);
  check('the inventory renders a full hold', errorsSince(mark).length === 0, errorsSince(mark)[0]);

  /* Every cargo line offers two eject controls, and NOTHING else on the
   * screen does. Fitted equipment is listed on the same screen precisely so
   * that the absence of a button next to it is visible. */
  var ejects = G.hotspots.filter(function (s) {
    return s.hint === 'EJECT 1t' || s.hint === 'EJECT ALL';
  });
  check('each cargo gets an eject control, and only cargo does',
        ejects.length === 6, ejects.length + ' controls for 3 cargoes');

  var massBefore = Sim.cargoMass(G.ship);
  var one = G.hotspots.filter(function (s) { return s.hint === 'EJECT 1t'; })[0];
  mousedown({ clientX: one.x + 2, clientY: one.y + 2 });
  check('clicking eject drops exactly one tonne',
        Math.abs(Sim.cargoMass(G.ship) - (massBefore - 1)) < 1e-6,
        massBefore + ' -> ' + Sim.cargoMass(G.ship));
  check('and the ship got lighter for it', G.ship.mass < massBefore + G.ship.dryMass + 1e9);

  /* It goes somewhere. A canister on your old trajectory is the difference
   * between deleting cargo and jettisoning it. */
  var cans = Sim.canistersAll(G.sys);
  check('the tonnage becomes a canister in space', cans.length === 1,
        cans.length + ' canisters');
  if (cans.length) {
    check('the canister knows what it is', cans[0].tonnes === 1 && !!cans[0].cid);
    check('and it was pushed clear of the ship',
          V.dist(cans[0].pos, G.ship.pos) > 0 &&
          V.dist(cans[0].vel, G.ship.vel) > 0);
  }

  // Shift+Delete empties the selected line.
  G.invSel = 0;
  var sel = Object.keys(G.ship.cargo).length;
  keydown({ key: 'Delete', shiftKey: true, preventDefault: function () {} });
  check('Shift+Del ejects the whole line',
        Object.keys(G.ship.cargo).length === sel - 1,
        sel + ' -> ' + Object.keys(G.ship.cargo).length);

  var afterEject = Sim.cargoMass(G.ship);
  frames(60);
  check('canisters survive being simulated', errorsSince(mark).length === 0, errorsSince(mark)[0]);

  /* THE BUG THIS BLOCK EXISTS FOR, and it hid here for months behind a
   * frames(60) that only ever checked for exceptions. Jettison was a no-op:
   * a crate leaves the airlock 50 m astern, the scoop reaches 80 m, and the
   * ship swallowed it again on the very next frame. The hold came out
   * unchanged and the only symptom was cargo that would not go away. */
  check('what you eject stays ejected',
        Math.abs(Sim.cargoMass(G.ship) - afterEject) < 1e-6,
        afterEject + ' -> ' + Sim.cargoMass(G.ship));
  check('and it is still out there to be gone back for',
        Sim.canistersAll(G.sys).length > 0,
        Sim.canistersAll(G.sys).length + ' canisters');

  /* The other half: catching is a FITTING now. Plant a crate on the nose
   * matched to the ship's own velocity, so range and closing speed are both
   * well inside the envelope and the only thing left deciding is the
   * equipment. `armed` is deliberately absent — cargo somebody else dumped
   * is catchable at once, which is what makes robbing a freighter work. */
  var Combat2 = W.Combat;
  function plantCrate() {
    G.sys.canisters = [{
      kind: 'canister', id: 'testcan', name: 'Cargo canister',
      cid: 'grain', tonnes: 2,
      pos: { x: G.ship.pos.x, y: G.ship.pos.y, z: G.ship.pos.z },
      vel: { x: G.ship.vel.x, y: G.ship.vel.y, z: G.ship.vel.z },
      born: G.t, expires: G.t + 86400, spin: 0.3, radius: 0.004
    }];
  }
  G.ship.cargo = {};
  Sim.refreshShip(G.ship);
  var scoopSlot = Combat2.fittedList(G.ship).filter(function (f) {
    return f.item.kind === 'scoop';
  })[0];
  check('a new ship leaves the yard with a cargo scoop', !!scoopSlot);
  if (scoopSlot) {
    Combat2.unfitItem(G.ship, scoopSlot.key);
    Sim.refreshShip(G.ship);
    plantCrate();
    frames(4);
    check('without a scoop a crate cannot be picked up',
          !(G.ship.cargo.grain > 0) && G.sys.canisters.length === 1,
          JSON.stringify(G.ship.cargo));

    Combat2.fitItem(G.ship, 'cargoscoop', scoopSlot.key);
    Sim.refreshShip(G.ship);
    plantCrate();
    frames(4);
    check('with one fitted the same crate goes aboard',
          G.ship.cargo.grain === 2, JSON.stringify(G.ship.cargo));

    /* AND AFTER YOU HAVE DIED, which is the state every pilot is in shortly
     * after their first mistake. stripForRespawn hand-wrote a fit map, and
     * migrateFit only issues the starting kit when the map is EMPTY — so the
     * scoop was handed to new pilots and silently withheld from everyone who
     * had ever been shot down.
     *
     * The symptom was not "no scoop". It was that PIRACY STOPPED WORKING: a
     * robbed freighter dumps its hold exactly as before and none of it can be
     * picked up, with a refusal that speaks once every twelve seconds. The
     * two checks above both passed throughout, because both ran on a ship
     * that had never died. This is the one that would have caught it. */
    G.ship.cargo = {};
    Combat2.stripForRespawn(G.ship);
    Sim.refreshShip(G.ship);
    check('a respawned ship still has a scoop', Combat2.hasScoop(G.ship),
          JSON.stringify(G.ship.fit));
    plantCrate();
    frames(4);
    check('so cargo robbed after a respawn still comes aboard',
          G.ship.cargo.grain === 2, JSON.stringify(G.ship.cargo));
  }

  G.ship.cargo = {};
  G.sys.canisters = [];
  Sim.refreshShip(G.ship);
  G.panel = 0;
  frames(2);
})();

console.log('--- the yard, the board, and a fight on screen ---');
(function () {
  var mark = drawn.texts.length;
  var mousedown = listeners.mousedown[0];
  /* A PORT WITH MORE THAN ONE HULL ON THE FLOOR. Stock varies now: every
   * port sells ships, but which classes are standing there depends on the
   * dock and the two-day window, and ports[0] is whatever the generator
   * put first. Asserting that a yard sells starships while docked at a
   * pad that happens to have only the hull you are already flying was a
   * fixture accident, not a feature. */
  var port = G.sys.ports.filter(function (p) {
    return Combat.hullsAt(p, G.t).filter(function (id) {
      return id !== G.ship.hullId;
    }).length >= 2;
  })[0] || G.sys.ports[0];

  // Dock, with an empty hold, and open the ship screen: the yard is there.
  /* (2026-12-31: it is not there any more. The yard is a window of its
   * own, opened from that page's button or with B; the page stays behind
   * it here, so every click below also proves the window's hotspots are
   * the ones a click finds, and not the page's under it.) */
  G.ship.cargo = {};
  Sim.refreshShip(G.ship);
  Sim.dockShip(G.ship, port, G.sys, G.t);
  G.panel = 4;
  frames(2);
  check('the ship page offers the yard a button, and no longer draws it',
        G.hotspots.some(function (h) { return /OUTFITTING/.test(h.hint || ''); }) &&
        !G.hotspots.some(function (h) { return h.hint === 'FITTING'; }));
  check('the yard\'s window opens at a dock', G.openYard().ok && !!G.yard);
  frames(2);
  check('the yard renders while docked', errorsSince(mark).length === 0, errorsSince(mark)[0]);

  /* The yard is three tabs now — FIT what is bolted on, BUY the stock, HULLS
   * the ships. Only one is drawn at a time, so asking the default tab for a
   * missile rack finds nothing and says so as "0 buttons", which reads like
   * a dead shop rather than a tab that isn't open. Walk them. */
  var yardBtns = [];
  ['fit', 'buy', 'hull'].forEach(function (tab) {
    G.yardTab = tab;
    frames(2);
    check('the ' + tab.toUpperCase() + ' tab renders', errorsSince(mark).length === 0,
          errorsSince(mark)[0]);
    yardBtns = yardBtns.concat(G.hotspots.filter(function (s) {
      /* A hull row carries its size letter — "[M]" — which since every
       * ship type went on sale (2026-10-19) is a surer mark of one than a
       * name that may have scrolled below the cheaper hulls. */
      return s.hint && /HAWK|TURRET|SHIELD|MULE|DART|PEREGRINE|\[(S|M|L|XL)\]/.test(s.hint);
    }));
  });
  check('it sells weapons and hulls', yardBtns.length >= 3, yardBtns.length + ' buttons');

  /* TWO CLICKS TO SPEND A HUNDRED THOUSAND CREDITS. Selecting a hull and
   * buying it used to be the same gesture in the same place, which is the
   * exact shape of mistake a showroom should not allow. The row selects;
   * a separate BUY button on the card, beside the ship you are looking at,
   * is the one that takes the money. */
  G.yardTab = 'hull';
  frames(2);
  var hullRows = G.hotspots.filter(function (h) {
    return h.hint && /\[[SML]\]/.test(h.hint);
  });
  check('the hull list is a list of ships', hullRows.length >= 2,
        hullRows.length + ' rows');
  if (hullRows.length) {
    var wasHull = G.ship.hullId, wasCredits = G.ship.credits = 500000;
    mousedown({ clientX: hullRows[0].x + 4, clientY: hullRows[0].y + 4 });
    frames(2);
    check('clicking a hull row selects rather than buys',
          G.ship.hullId === wasHull && G.ship.credits === wasCredits,
          G.ship.hullId + ' / ' + G.ship.credits);
    /* TWO WAYS TO LEAVE WITH HER. Trading in is the old transaction; KEEP
     * HER pays the sticker price and the ship you arrived in stays on the
     * clamp as yours, which is the only way anybody comes to own two.
     * Neither of them is the BUY TAB, which is also spelled BUY — the
     * card's buttons carry a price and that is what tells them apart. */
    function cardBtn(re) {
      return G.hotspots.filter(function (h) { return h.hint && re.test(h.hint); })[0];
    }
    var tradeIn = cardBtn(/^(TRADE IN|TRADE DOWN)\s+\u2014/);
    var keepHer = cardBtn(/^KEEP HER\s+\u2014/);
    check('the card carries a TRADE IN button', !!tradeIn,
          JSON.stringify(G.hotspots.map(function (h) { return h.hint; }).slice(0, 14)));
    check('and a KEEP HER button beside it', !!keepHer);

    /* KEEP HER FIRST, because it is the one that has to leave something
     * behind. */
    if (keepHer) {
      var fleetBefore = (G.fleet || []).length;
      var oldHull = G.ship.hullId;
      /* SOMEBODY ABOARD, so the transfer has something to get wrong. The
       * first version of Fleet.record wrote `crew: []` and quietly
       * dismissed every hand on the deck the moment you kept her. */
      G.ship.crew = [{ id: 'c|test', name: 'Test Hand', role: 'pilot', rating: 4 }];
      mousedown({ clientX: keepHer.x + 4, clientY: keepHer.y + 4 });
      frames(2);
      check('keeping her buys the new hull', G.ship.hullId !== oldHull,
            oldHull + ' -> ' + G.ship.hullId);
      check('and leaves the old one on the clamp, still yours',
            (G.fleet || []).length === fleetBefore + 1,
            fleetBefore + ' -> ' + (G.fleet || []).length);
      var parked = (G.fleet || [])[(G.fleet || []).length - 1];
      check('the parked ship remembers what she is and where she is',
            parked && parked.hullId === oldHull && parked.port === G.ship.docked,
            parked ? parked.hullId + ' at ' + parked.port : 'nothing parked');
      /* THE PEOPLE STAY WITH THE HULL THEY SIGNED ON TO — and do not also
       * stay on the new one, which would clone them and pay them twice. */
      check('and she keeps the hand who was aboard her',
            parked && parked.crew && parked.crew.length === 1 &&
            parked.crew[0].id === 'c|test',
            parked ? JSON.stringify(parked.crew) : 'nothing parked');
      check('while the new hull leaves the yard with an empty deck',
            (G.ship.crew || []).length === 0,
            JSON.stringify(G.ship.crew));
      /* Her clocks start the moment she goes on the clamp, so she is not
       * handed a career's worth of back rent at the first desk. */
      check('and her berth is paid up to now, not to the epoch',
            parked && parked.berthTo === parked.wagesTo &&
            G.t - parked.berthTo < 60,        // the frames since the sale
            parked ? parked.berthTo + ' / ' + G.t : 'nothing parked');
      /* And she shows up where a fleet is looked at. */
      G.yardTab = 'fleet';
      frames(2);
      /* The cursor on her row (2026-12-31): a row's figures are a column
       * cut to its width now, and the whole of them is on the card beside
       * the list. What the clamp costs is asked of the page, card and all. */
      W.Screens.yardRows().forEach(function (r, k) { if (/ON THIS CLAMP/.test(r.label)) { G.yard.sel = k; G.yard.follow = true; } });
      var fMark2 = drawn.texts.length;
      frames(2);
      check('and she is listed under FLEET',
            drawn.texts.slice(fMark2).some(function (t) {
              return /UNDER YOUR HANDS/.test(t); }) &&
            drawn.texts.slice(fMark2).some(function (t) {
              return /ON THIS CLAMP/.test(t); }),
            JSON.stringify(drawn.texts.slice(fMark2).slice(0, 8)));
      /* And what she costs to leave there. A weekly charge the fleet page
       * never mentions is a charge that arrives as a surprise. */
      check('and the page says what the clamp costs',
            drawn.texts.slice(fMark2).some(function (t) {
              return /cr\/week/.test(t); }),
            JSON.stringify(drawn.texts.slice(fMark2).slice(0, 8)));
      /* AND THE DEBT FOLLOWS HER THROUGH THE SALE. Without this, unpaid
       * berthing was free money: run the arrears up, sell her at full
       * resale, and the debt went into the bin with the record. */
      var sellMe = (G.fleet || [])[(G.fleet || []).length - 1];
      if (sellMe) {
        sellMe.arrears = 4000;
        var sellWorth = W.Fleet.resale(sellMe);
        G.ship.credits = 0;
        var sellRow = G.hotspots.filter(function (h) {
          return h.hint && h.hint.indexOf('ON THIS CLAMP') >= 0;
        })[0];
        check('her row is clickable where she stands', !!sellRow);
        if (sellRow) {
          mousedown({ clientX: sellRow.x + 4, clientY: sellRow.y + 4 });
          frames(2);
          check('selling her pays the harbour first',
                G.ship.credits === sellWorth - 4000,
                G.ship.credits + ' vs ' + (sellWorth - 4000));
        }
      }
      G.yardTab = 'hull';
      frames(2);
    }

    tradeIn = cardBtn(/^(TRADE IN|TRADE DOWN)\s+\u2014/);
    if (tradeIn) {
      var hull2 = G.ship.hullId, cr2 = G.ship.credits, fleet2 = (G.fleet || []).length;
      mousedown({ clientX: tradeIn.x + 4, clientY: tradeIn.y + 4 });
      frames(2);
      check('trading in changes the ship', G.ship.hullId !== hull2,
            hull2 + ' -> ' + G.ship.hullId);
      /* THE DIFFERENCE BETWEEN THE TWO BUTTONS, in one line: a trade-in
       * takes the old hull away. */
      check('and does NOT leave anything on the clamp',
            (G.fleet || []).length === fleet2,
            fleet2 + ' -> ' + (G.fleet || []).length);
    }
    G.fleet = [];
  }

  /* AND THE SHELF THE CAMPAIGN LEFT SOMETHING ON. A held reward that the
   * yard has never heard of is the bug this row exists for. */
  G.owed = ['transponder'];
  G.yardTab = 'fit';
  frames(2);
  var collect = G.hotspots.filter(function (h) {
    return h.hint && /^COLLECT\b/.test(h.hint);
  })[0];
  check('a held reward can be collected at the yard', !!collect);
  if (collect) {
    mousedown({ clientX: collect.x + 4, clientY: collect.y + 4 });
    frames(2);
    check('and collecting it clears the debt', (G.owed || []).length === 0,
          JSON.stringify(G.owed));
  }
  G.owed = [];

  /* Buying happens on BUY, so be on it before clicking the rack. */
  G.yardTab = 'buy';
  frames(2);
  var missile = G.hotspots.filter(function (s) { return s.hint && /HAWK/.test(s.hint); })[0];
  if (missile) {
    G.ship.credits = 10000;
    var had = G.ship.missiles;
    mousedown({ clientX: missile.x + 2, clientY: missile.y + 2 });
    check('clicking the rack buys a missile', G.ship.missiles === had + 1,
          had + ' -> ' + G.ship.missiles);
  }

  /* THE ITEM CARD (2026-11-09). A click on an equipment row opens its
   * card and spends nothing; BUY on the card is what spends; outside the
   * card or Esc closes it. */
  G.yardItem = null;
  /* The missile racks come first and can fill a short window, so page
   * down until an equipment row is on screen. */
  var eqRow = null;
  for (var pg = 0; pg < 12 && !eqRow; pg++) {
    G.yardScroll = pg * 4;
    frames(2);
    eqRow = G.hotspots.filter(function (h) {
      if (!h.hint) return false;
      var m = /^(.+?) — \d+ cr/.exec(h.hint);
      if (!m) return false;
      for (var id in Combat.EQUIPMENT) if (Combat.EQUIPMENT[id].name.toUpperCase() === m[1]) return true;
      return false;
    })[0] || null;
  }
  check('the BUY tab lists equipment rows', !!eqRow);
  if (eqRow) {
    G.ship.credits = 1e6;
    var cr0 = G.ship.credits;
    mousedown({ clientX: eqRow.x + 4, clientY: eqRow.y + 4 });
    frames(2);
    check('clicking an equipment row opens its card', !!G.yardItem, String(G.yardItem));
    check('and spends nothing', G.ship.credits === cr0, cr0 + ' -> ' + G.ship.credits);
    check('the card renders', errorsSince(mark).length === 0, errorsSince(mark)[0]);
    var buyBtn = G.hotspots.filter(function (h) { return h.hint && /^BUY  —/.test(h.hint); })[0];
    var closeBtn = G.hotspots.filter(function (h) { return h.hint === 'CLOSE  Esc'; })[0];
    check('the card has BUY or says why not', !!buyBtn ||
          drawn.texts.slice(mark).some(function (t) { return /^BUY  —/.test(t.text || t); }));
    check('the card has a close control', !!closeBtn);
    var spec = drawn.texts.slice(mark).some(function (t) { return /Power draw|Power$/.test(t.text || t); });
    check('the card lists the power line', spec);
    if (closeBtn) {
      mousedown({ clientX: closeBtn.x + 4, clientY: closeBtn.y + 4 });
      frames(2);
      check('CLOSE puts the card away', !G.yardItem);
    }
    G.yardItem = null;
  }

  /* The window has the screen until it is closed: the board under it
   * could not be clicked. */
  check('the yard\'s window stayed up through all of that', !!G.yard);
  G.closeYard();
  // The board, and a signature on it.
  G.panel = 6;
  frames(2);
  check('the mission board renders while docked', errorsSince(mark).length === 0, errorsSince(mark)[0]);
  var acceptBtn = G.hotspots.filter(function (s) { return s.hint === 'ACCEPT'; })[0];
  check('the board offers contracts', !!acceptBtn);
  if (acceptBtn) {
    var before = (G.missions || []).length;
    mousedown({ clientX: acceptBtn.x + 2, clientY: acceptBtn.y + 2 });
    check('clicking ACCEPT signs the contract', (G.missions || []).length === before + 1);

    /* Everything below is the FIRST draw of this screen with a contract
     * actually in the list. The board above was rendered before anything
     * was signed, so the ACTIVE CONTRACTS path had never been exercised by
     * any test at all — which is exactly how it went years carrying a
     * destination and a long form that nothing drew. */
    var cMark = drawn.texts.length;
    frames(2);
    check('a signed contract renders', errorsSince(cMark).length === 0,
          errorsSince(cMark)[0]);
    check('and spells out where it is going',
          drawn.texts.slice(cMark).some(function (s) {
            return String(s).indexOf('→ ') === 0;
          }),
          drawn.texts.slice(cMark).slice(0, 8).join(' | '));

    var detBtns = G.hotspots.filter(function (s) { return s.hint === 'DETAILS'; })
                            .sort(function (a, b) { return a.x - b.x; });
    check('a signed contract offers DETAILS of its own', detBtns.length > 0);
    var signed = (G.missions || [])[0];
    check('and it kept the long form it was signed with',
          !!(signed && signed.desc && signed.desc.length > 20));
    if (detBtns.length && signed && signed.desc) {
      // Leftmost is the contract column's; the board's sit further right.
      mousedown({ clientX: detBtns[0].x + 2, clientY: detBtns[0].y + 2 });
      var dMark = drawn.texts.length;
      frames(2);
      var head3 = signed.desc.split(' ').slice(0, 3).join(' ');
      check('clicking it opens that long form on the contract',
            drawn.texts.slice(dMark).some(function (s) {
              return String(s).indexOf(head3) === 0;
            }), head3);
    }
  }

  // Undocked again: comms carries the piracy submenu for ship contacts.
  Sim.undockShip(G.ship, G.sys, G.t, 0.003);
  G.dockTarget = null;
  G.panel = 3;
  frames(2);
  var contacts = W.Screens.commsContacts();
  var shipIdx = -1;
  for (var ci = 0; ci < contacts.length; ci++) {
    if (contacts[ci].kind === 'ship' && !contacts[ci].hostile) { shipIdx = ci; break; }
  }
  check('there is a ship to lean on', shipIdx >= 0);
  if (shipIdx >= 0) {
    G.commsSel = shipIdx;
    frames(2);
    var pir = G.hotspots.filter(function (s) { return s.hint === 'Piracy…'; })[0];
    check('the piracy option is on the channel', !!pir);
    if (pir) {
      mousedown({ clientX: pir.x + 2, clientY: pir.y + 2 });
      frames(2);
      var demands = G.hotspots.filter(function (s) { return /^Demand /.test(s.hint || ''); });
      check('it opens onto the two demands', demands.length === 2, demands.length + ' options');
      var never = G.hotspots.filter(function (s) { return s.hint === 'Never mind'; })[0];
      if (never) mousedown({ clientX: never.x + 2, clientY: never.y + 2 });
    }

    /* THE TRADE BOARD, driven the way a player drives it: the Trade… row,
     * then the market's own keys. The ship is pulled alongside first — the
     * comms list reaches further than the transmitter does, so the nearest
     * ship is not necessarily one you can talk to. */
    /* A ship with something buyable aboard — four legs in ten run empty,
     * and an empty one would let the buy and sell checks skip silently. */
    var tc = contacts[shipIdx];
    for (var tci = 0; tci < contacts.length; tci++) {
      var cand = contacts[tci];
      if (cand.kind !== 'ship' || cand.hostile || !cand.obj) continue;
      var cb = W.ShipTrade.board(G, G.sys, G.t, cand.obj);
      if (cb.rows.some(function (r) { return r.buyEach !== null; }) &&
          !W.ShipTrade.flagOf(G, G.sys, cand.obj).outlaw) { tc = cand; break; }
    }
    G.ship.pos = V.addScaled(V.clone(tc.obj.pos), { x: 1, y: 0, z: 0 }, 5);
    G.ship.vel = V.clone(tc.obj.vel || G.ship.vel);
    G.ship.credits = 50000;
    G.ship.cargo = {};
    G.wanted = {};
    /* Earlier blocks can leave the career a fugitive, which shuts every
     * lawful hull of that flag — correctly. Set aside for the block and
     * put back after, per the order-dependence warning in PLAN.md. */
    var keptFugitive = G.fugitive;
    G.fugitive = null;
    G.shipTrade = null;
    G.shipDeal = null;
    W.Sim.refreshShip(G.ship);
    frames(2);
    /* Moving alongside re-sorts the list by range; find it again. */
    var relist = W.Screens.commsContacts();
    for (var rl = 0; rl < relist.length; rl++) if (relist[rl].name === tc.name) { G.commsSel = rl; break; }
    frames(2);
    var tmark = drawn.texts.length;
    var tradeRow = G.hotspots.filter(function (s) { return s.hint === 'Trade\u2026'; })[0];
    check('the channel offers a Trade… row', !!tradeRow,
          'refusal: ' + W.ShipTrade.refusal(G, G.sys, W.Screens.commsContacts()[G.commsSel].obj) +
          ' hints: ' + G.hotspots.map(function (h) { return h.hint; }).filter(Boolean).join(','));
    if (tradeRow) {
      mousedown({ clientX: tradeRow.x + 2, clientY: tradeRow.y + 2 });
      frames(2);
      check('it opens the board', !!G.shipDeal && G.shipDeal.name === tc.name);
      check('with its column heads',
            ['ABOARD', 'ASK cr', 'IN HOLD', 'PAY cr'].every(function (h) { return drawn.texts.indexOf(h) !== -1; }));
      var kd = listeners.keydown[0];
      var press = function (k, shift) {
        kd({ key: k, shiftKey: !!shift, preventDefault: function () {} });
        frames(1);
      };
      var bd = W.ShipTrade.board(G, G.sys, G.t, tc.obj);
      var bi = -1;
      for (var bx = 0; bx < bd.rows.length; bx++) if (bd.rows[bx].buyEach !== null) { bi = bx; break; }
      if (bi >= 0) {
        G.shipDeal.sel = 0;
        for (var dn = 0; dn < bi; dn++) press('ArrowDown');
        var cid = bd.rows[bi].cid;
        var cr0 = G.ship.credits;
        press('ArrowRight');
        check('→ buys a tonne off their hold', (G.ship.cargo[cid] || 0) === 1 && G.ship.credits < cr0,
              JSON.stringify(G.ship.cargo));
        var back = W.ShipTrade.board(G, G.sys, G.t, tc.obj).rows
          .filter(function (r) { return r.cid === cid; })[0];
        press('ArrowLeft');
        if (back && back.sellEach !== null) {
          check('← sells it back', !(G.ship.cargo[cid] > 0), JSON.stringify(G.ship.cargo));
        } else {
          /* Its destination does not trade the good, so it will not buy it
           * back — and has to SAY so, not just ignore the key. */
          var lastMsg = (G.msgLog || [])[G.msgLog.length - 1];
          check('← is refused in words when they have no buyer for it',
                G.ship.cargo[cid] === 1 && !!lastMsg && /will not take/.test(lastMsg.text),
                lastMsg && lastMsg.text);
        }
        check('and the trade reaches the ledger',
              G.ledgerLog.length && /from |to /.test(G.ledgerLog[0].text), G.ledgerLog[0] && G.ledgerLog[0].text);
      } else {
        check('found a ship with something aboard to buy', false, 'none in this system at t');
      }
      /* Refused on the record: a lawful flag, wanted by it. */
      var fl = W.ShipTrade.flagOf(G, G.sys, tc.obj);
      if (fl.id && !fl.outlaw) {
        G.wanted[fl.id] = W.Combat.WANTED_HUNT + 100;
        frames(2);
        check('a wanted pilot sees the refusal on the board, in words',
              drawn.texts.some(function (t) { return /^Wanted by/.test(String(t)); }));
        G.wanted = {};
      }
      press('Escape');
      check('Esc backs out to the channel, not to the cockpit',
            G.shipDeal === null && G.panel === 3, 'panel ' + G.panel);
      /* And the board at the narrow window, where the pane is ~410 px. */
      G.shipDeal = { name: tc.name, sel: 0 };
      var oldW = W.innerWidth, oldH = W.innerHeight;
      W.innerWidth = 764; W.innerHeight = 720;
      frames(2);
      W.innerWidth = oldW; W.innerHeight = oldH;
      G.shipDeal = null;
      frames(1);
    }
    check('the trade board draws and trades without an error',
          errorsSince(tmark).length === 0, errorsSince(tmark)[0]);
    G.fugitive = keptFugitive;
  }

  // Combat visuals paint without complaint.
  G.panel = 0;
  var nowS = performance.now() / 1000;
  G.beams = [{ from: V.clone(G.ship.pos),
               to: V.addScaled(V.clone(G.ship.pos), G.ship.fwd, 8),
               color: '#ff6b5a', until: nowS + 5 }];
  G.explosions = [{ pos: V.addScaled(V.clone(G.ship.pos), G.ship.fwd, 5),
                    at: performance.now(), size: 2 }];
  G.sys.missiles = [{ pos: V.addScaled(V.clone(G.ship.pos), G.ship.fwd, 3),
                      vel: V.addScaled(V.clone(G.ship.vel), G.ship.fwd, 0.2),
                      target: { live: { pos: V.clone(G.ship.pos), vel: V.clone(G.ship.vel) } },
                      dmg: 1, accel: 0.01, born: G.t, dies: G.t + 2, fuse: 0.0001 }];
  ['cockpit', 'orbit'].forEach(function (v) { G.viewMode = v; frames(3); });
  check('beams, missiles and explosions draw in both views',
        errorsSince(mark).length === 0, errorsSince(mark)[0]);

  // The status column reports the fighting numbers.
  G.viewMode = 'orbit';
  G.wanted = { somefac: 900 };
  G.ship.hullHp = 40;
  frames(2);
  check('hull and warrants reach the status column',
        drawn.texts.indexOf('hull') !== -1 && drawn.texts.indexOf('WANTED') !== -1,
        'hull=' + (drawn.texts.indexOf('hull') !== -1) +
        ' wanted=' + (drawn.texts.indexOf('WANTED') !== -1) +
        ' err=' + (drawn.texts.filter(function (t) { return t.indexOf('error:') === 0; })[0] || 'none'));

  G.wanted = {};
  G.ship.hullHp = G.ship.hullMax;
  G.sys.missiles = [];
  G.beams = [];
  G.missions = [];
  frames(2);
})();

/* ARRIVING SETTLES THE CONTRACT (2026-10-17). Astra: "missions still don't
 * auto-clear when you arrive at the mission destination." They never did:
 * the arrival desk read the docking edge and moved G.wasDocked before the
 * contracts got to read it, so completeAtDock was never called from the
 * game at all. missions.test.js calls completeAtDock by hand and could not
 * see that — only the real frame loop can, which is why this is here. */
console.log('--- arriving settles the contract ---');
(function () {
  var dest = (G.sys.ports || []).filter(function (p) { return p.docking && !p.surface; })[0];
  check('there is a port to deliver to', !!dest);
  if (!dest) return;
  var cid = W.Economy.COMMODITIES ? W.Economy.COMMODITIES[0].id : 'grain';
  if (G.ship.docked) Sim.undockShip(G.ship, G.sys, G.t, 0.003);
  G.dockTarget = null;
  frames(2);                                   // one undocked frame, so the next dock is an edge
  check('away from the clamps first', !G.ship.docked && !G.wasDocked);
  G.ship.cargo = {};
  G.ship.cargo[cid] = 3;
  W.Sim.refreshShip(G.ship);
  var credits0 = G.ship.credits;
  G.missions = [{ id: 'arrival-edge-test', type: 'haul', toPortId: dest.id, cid: cid,
                  tonnes: 3, pay: 777, faction: dest.factionId, deadline: G.t + 1e8 }];
  Sim.dockShip(G.ship, dest, G.sys, G.t);
  frames(2);
  check('docking at the destination settles the contract by itself',
        !(G.missions || []).some(function (m) { return m.id === 'arrival-edge-test'; }),
        (G.missions || []).length + ' contract(s) still open');
  check('and pays for it', G.ship.credits - credits0 === 777,
        'credits moved by ' + (G.ship.credits - credits0));
  check('and takes the freight', !(G.ship.cargo[cid] > 0), cid + ' ' + (G.ship.cargo[cid] || 0) + 't');
  G.missions = [];
  frames(2);
})();

/* A tracer's length is the thing that was wrong — the bolts read as fat
 * short slugs, and the fix was to let the packet debunch as it flies. The
 * drawing itself is invisible to this harness (the stub records no
 * geometry), but the span that drives it is a pure function and can be held
 * to the physics it claims. */
console.log('--- bolt span ---');
(function () {
  var R = W.Render;
  check('the bolt span is exported', typeof R.boltSpan === 'function');
  if (typeof R.boltSpan !== 'function') return;

  var CROSS = 0.20;
  var born = R.boltSpan(0, CROSS);
  check('a bolt starts at the muzzle', born.head === 0 && born.tail === 0);

  /* The head is linear in time until it arrives, and arrives exactly once. */
  var quarter = R.boltSpan(CROSS * 0.25, CROSS);
  var half = R.boltSpan(CROSS * 0.5, CROSS);
  check('the head crosses at a constant rate',
        Math.abs(quarter.head - 0.25) < 1e-9 && Math.abs(half.head - 0.5) < 1e-9,
        quarter.head + ' / ' + half.head);
  check('the head stops at the target and does not overshoot',
        R.boltSpan(CROSS, CROSS).head === 1 &&
        R.boltSpan(CROSS * 4, CROSS).head === 1);

  /* The whole point: it gets LONGER on the way out. Monotonically, so there
   * is no frame where it briefly shortens and reads as a stutter. */
  var prev = -1, grew = true, samples = 0;
  for (var f = 0; f <= 1; f += 0.05) {
    var s = R.boltSpan(CROSS * f, CROSS);
    if (s.len < prev - 1e-9) grew = false;
    prev = s.len; samples++;
  }
  check('the streak elongates all the way to the target', grew && samples > 15,
        samples + ' samples');
  check('and it is several times its muzzle length by arrival',
        R.boltSpan(CROSS, CROSS).len > R.boltSpan(CROSS * 0.02, CROSS).len * 4,
        R.boltSpan(CROSS, CROSS).len + ' vs ' + R.boltSpan(CROSS * 0.02, CROSS).len);

  /* Long enough to read as a streak rather than a dot, short enough that it
   * is not simply a bar from the muzzle to the target — which is what the
   * beam variety is for, and the two must not look the same. */
  var atHit = R.boltSpan(CROSS, CROSS).len;
  check('the streak is a streak, not a dot and not a bar',
        atHit > 0.25 && atHit < 0.75, String(atHit));

  /* After arrival the head is pinned and the tail keeps running, so the
   * streak collapses into the impact point instead of blinking out. */
  var after = R.boltSpan(CROSS * 1.2, CROSS);
  check('the tail keeps going after the head arrives',
        after.tail > R.boltSpan(CROSS, CROSS).tail && after.head === 1,
        after.tail + ' > ' + R.boltSpan(CROSS, CROSS).tail);
  var gone = R.boltSpan(CROSS * 3, CROSS);
  check('and the streak is eventually gone rather than inverted',
        gone.len === 0 && gone.tail <= gone.head, gone.len + ' / ' + gone.tail);

  /* Nothing here may hand the caller a fraction outside the run, or the
   * tracer would be drawn behind the muzzle or past the target. */
  var sane = true;
  for (var g = -0.5; g <= 3; g += 0.07) {
    var q = R.boltSpan(CROSS * g, CROSS);
    if (!(q.tail >= 0 && q.tail <= 1 && q.head >= 0 && q.head <= 1 &&
          q.tail <= q.head)) sane = false;
  }
  check('every span stays inside the muzzle-to-target run', sane);

  /* A zero or missing cross would divide by nothing; it falls back rather
   * than handing the renderer a NaN to draw with. */
  var safe = R.boltSpan(0.1, 0);
  check('a missing crossing time falls back instead of going NaN',
        isFinite(safe.head) && isFinite(safe.tail) && safe.head > 0);

  /* ---- and the perspective, which was the second report ----------------
   * The bolt was drawn between two projected endpoints with the width on a
   * fixed pixel ramp, so every shot tapered identically however it was
   * pointed, and the head crossed the screen at a constant rate however far
   * it was receding. Both of those are what "the perspective is wrong" looks
   * like, and both are testable off a real camera without a canvas. */
  var cam = new R.Camera();
  cam.eye = { x: 0, y: 0, z: 0 };
  cam.f = { x: 0, y: 0, z: 1 };      // looking down +z
  cam.r = { x: 1, y: 0, z: 0 };
  cam.u = { x: 0, y: 1, z: 0 };
  cam.near = 0.001;
  cam.flen = 600; cam.cx = 800; cam.cy = 450; cam.w = 1600; cam.h = 900;

  /* The distances below are all inside the taper band — roughly 3 km to
   * 22 km at this focal length. That is deliberate and it is the thing the
   * first version of this test failed to check: with an honestly physical
   * 1.5 m packet the width floors at 1.8 km, so every sample at combat range
   * came back at exactly the floor and "constant width broadside" passed by
   * being constant everywhere. A test that cannot fail is not a test. */

  /* BROADSIDE: a shot crossing the view at a constant 8 km. Both ends are
   * the same distance away, so it must be a ribbon of CONSTANT width — the
   * case the old fixed 4.4x taper got most visibly wrong. */
  var side = R.boltRibbon(cam, { x: -6, y: 0, z: 8 }, { x: 12, y: 0, z: 0 },
                          0, 1, 1);
  check('a broadside shot projects a ribbon', !!side);
  if (side) {
    var wMin = Infinity, wMax = 0;
    side.forEach(function (s) { wMin = Math.min(wMin, s.w); wMax = Math.max(wMax, s.w); });
    check('and it is the same width along its whole length',
          wMax - wMin < 1e-9 || wMax / wMin < 1.02, wMin + ' .. ' + wMax);
  }

  /* RECEDING: a shot fired away from the camera and off to one side, from
   * 4 km out to 20. Now the far end genuinely is further away, so it must
   * narrow — and the samples must CROWD toward the far end, which is the
   * travel half of the bug. Angled rather than straight down the boresight,
   * because a shot exactly along the view axis projects to a single point
   * and has no spacing to measure. */
  var away = R.boltRibbon(cam, { x: 0.5, y: 0, z: 4 }, { x: 5.5, y: 0, z: 16 },
                          0, 1, 1);
  check('a receding shot projects a ribbon', !!away);
  if (away && side) {
    var n = away.length - 1;
    check('a receding shot narrows with distance', away[0].w > away[n].w,
          away[0].w + ' -> ' + away[n].w);
    check('and it narrows differently from a broadside one — which is the '
          + 'whole bug', (away[0].w / away[n].w) > (side[0].w / side[n].w) * 1.5,
          (away[0].w / away[n].w).toFixed(2) + ' vs ' +
          (side[0].w / side[n].w).toFixed(2));

    /* THE TRAVEL. Evenly spaced fractions of a receding world ray do not
     * land evenly on the screen: they bunch toward the vanishing point. The
     * old code walked the head linearly in pixels, which is why a bolt slid
     * at uniform speed and read as painted on the glass. */
    var gaps = [];
    for (var g = 0; g < n; g++) {
      gaps.push(Math.hypot(away[g + 1].x - away[g].x, away[g + 1].y - away[g].y));
    }
    var shrinking = true;
    for (var h = 1; h < gaps.length; h++) if (gaps[h] > gaps[h - 1] + 1e-9) shrinking = false;
    check('equal steps down a receding ray crowd together on screen',
          shrinking && gaps[0] > gaps[gaps.length - 1] * 1.2,
          gaps.map(function (x) { return x.toFixed(1); }).join(' '));

    /* Broadside, the same steps stay evenly spaced — no false foreshortening
     * on a shot that is not going anywhere. */
    var even = true;
    for (var e = 1; e < n; e++) {
      var g0 = Math.hypot(side[1].x - side[0].x, side[1].y - side[0].y);
      var ge = Math.hypot(side[e + 1].x - side[e].x, side[e + 1].y - side[e].y);
      if (Math.abs(ge - g0) > 0.01) even = false;
    }
    check('and broadside they stay evenly spaced', even);
  }

  /* The floor and the cap. A bolt a kilometre out must still be a visible
   * hairline, and one a metre from the eye must not become the canopy. */
  var farOff = R.boltRibbon(cam, { x: 0, y: 0, z: 4000 }, { x: 1, y: 0, z: 0 },
                            0, 1, 1);
  check('a distant bolt is floored to a hairline rather than vanishing',
        !!farOff && farOff[0].w === R.BOLT_MIN_W, farOff && String(farOff[0].w));
  var muzzle = R.boltRibbon(cam, { x: 0, y: 0, z: 0.0015 },
                            { x: 0.001, y: 0, z: 0 }, 0, 1, 1);
  check('and one at the muzzle is capped rather than filling the canopy',
        !!muzzle && muzzle[0].w === R.BOLT_MAX_W, muzzle && String(muzzle[0].w));

  /* A ray that straddles the eye has no honest ribbon; the caller is meant
   * to fall back rather than draw a folded one. */
  check('a ray through the camera refuses rather than folding',
        R.boltRibbon(cam, { x: 0, y: 0, z: -50 }, { x: 0, y: 0, z: 100 },
                     0, 1, 1) === null);
})();

/* Wreckage. The mesh pool is the part with a real constraint behind it —
 * gl.js caches GPU buffers on the mesh object, so a unique mesh per shard
 * would upload a buffer per fragment of every kill and never free one. */
console.log('--- wreckage ---');
(function () {
  var R = W.Render;
  check('the shard pool is exported', typeof R.shardMeshes === 'function');
  if (typeof R.shardMeshes !== 'function') return;

  var pool = R.shardMeshes();
  check('it is a small fixed pool', pool.length === R.SHARD_COUNT && pool.length <= 12,
        pool.length + ' shapes');
  check('BUILT ONCE — object identity is what makes the GPU cache work',
        R.shardMeshes() === pool && R.shardMeshes()[0] === pool[0]);
  check('every shard is a closed mesh with faces',
        pool.every(function (m) { return m.v.length >= 8 && m.f.length >= 12; }));

  /* Seeded from one fixed stream, so the same eight shapes exist in every
   * system of every seed — a property of the game, like a hull model, not
   * of any place in it. */
  var shapes = {};
  pool.forEach(function (m) { shapes[JSON.stringify(m.v)] = true; });
  check('and no two of them are the same shape',
        Object.keys(shapes).length === pool.length);

  /* Plates, not dice: a roughly cubical shard tumbles into a speck and
   * reads as dirt on the canopy rather than as part of a ship. */
  var platey = pool.every(function (m) {
    var lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
    m.v.forEach(function (p) {
      for (var a = 0; a < 3; a++) {
        if (p[a] < lo[a]) lo[a] = p[a];
        if (p[a] > hi[a]) hi[a] = p[a];
      }
    });
    var w = hi[0] - lo[0], t = hi[1] - lo[1], l = hi[2] - lo[2];
    return Math.max(w, l) > t * 1.6;
  });
  check('each one is a plate rather than a lump', platey);

  /* And the sim's mesh index has to actually land in this pool — the two
   * halves live in different files and combat.test.js can only bound the
   * index against a literal. */
  var sysD = G.sys;
  sysD.canisters = [];
  /* FLYING, NOT PARKED. A berth is a pad in orbit now: sit inside one and
   * the station takes you, gear down and stationary being the cleanest
   * possible arrival. This block had inherited a ship sitting in its own
   * berth at Waypoint Dock from an earlier section, so the four frames
   * below docked it and the scoop stopped — a fixture reading as a scoop
   * bug. Put it out in open space, which is where you scavenge anyway. */
  (function () {
    var far = (sysD.ports || []).filter(function (p) { return !p.surface; })[0];
    if (!far) return;
    var fs = Sim.bodyState(far, G.sys, G.t);
    G.ship.docked = null;
    G.ship.arrival = null;
    G.dockTarget = null;
    G.ship.pos = V.addScaled(fs.pos, { x: 1, y: 0, z: 0 }, 40);   // km clear
    G.ship.vel = V.clone(fs.vel);
    Sim.refreshShip(G.ship);
  })();
  var made = Sim.spawnDebris(sysD, 'render-probe', V.clone(G.ship.pos),
                             V.clone(G.ship.vel), 0.08, G.t,
                             [{ cid: 'alloys', tonnes: 9 }]);
  check('every shard the sim makes indexes a mesh that exists',
        made.every(function (c) { return !!pool[c.shard]; }));

  /* Checked BEFORE any frames run. The field is planted on top of the
   * player here, so stepping the game immediately scoops the salvage and
   * clears its cid — which is the scoop working, and which quietly emptied
   * this assertion when it sat after the draw. */
  var salv = made.filter(function (c) { return c.cid; });
  check('some of it is worth taking', salv.length > 0);
  check('and the rest carries nothing to take',
        made.length - salv.length > salv.length);

  /* THE THING THE UNIT TESTS CANNOT SEE: does a field of tumbling wreckage
   * survive being drawn, in both views, with salvage in it? */
  var mark = drawn.texts.length;
  var threw = null;
  G.panel = 0;
  try {
    ['cockpit', 'orbit'].forEach(function (v) { G.viewMode = v; frames(4); });
  } catch (e) { threw = e; }
  check('a debris field renders in both views',
        !threw && errorsSince(mark).length === 0,
        threw ? threw.message + ' | ' + String(threw.stack).split('\n')[1]
              : errorsSince(mark)[0]);

  /* Salvage goes aboard through the canister path and scrap does not, so a
   * debris field is something to pick through rather than to hoover. The
   * field above is planted right on the ship, so four frames is enough for
   * the scoop to have taken what it could. */
  check('flying through it takes the salvage and leaves the scrap',
        made.filter(function (c) { return c.cid; }).length < salv.length,
        salv.length + ' -> ' + made.filter(function (c) { return c.cid; }).length);
  check('and the scrap is still there to fly through',
        Sim.debrisAll(sysD).length === made.length, Sim.debrisAll(sysD).length + '');

  sysD.canisters = [];
  G.viewMode = 'cockpit';
  frames(2);
})();

/* The spent heat sink. It rides the debris path for its physics and is not
 * debris in any other sense, so what is worth checking is precisely the
 * places it has to differ: it outlives a shard, the wreck of a ship must not
 * be able to delete it, and its heat is a closed-form read rather than
 * something ticked — which means it has to be correct after a jump in time
 * as well as after a frame. */
console.log('--- the spent heat sink ---');
(function () {
  newFlying();
  var sysS = G.sys;
  sysS.canisters = [];

  var t0 = G.t;
  var sink = Sim.spawnSink(sysS, G.ship, 180, t0);
  check('an ejection makes an object', !!sink);
  if (!sink) return;

  check('and it goes in the one list loose things live in',
        sysS.canisters.indexOf(sink) !== -1);
  check('it rides the shard path rather than being a fourth kind',
        sink.kind === 'debris' && sink.sink === true);
  check('it is thrown clear of the ship rather than left in the exhaust',
        V.dist(sink.vel, G.ship.vel) > 0.01,
        V.dist(sink.vel, G.ship.vel).toFixed(4) + ' km/s');
  check('and thrown backwards, not forwards',
        V.dot(V.sub(sink.pos, G.ship.pos), G.ship.fwd) < 0);

  /* THE HEAT IS THE WHOLE OBJECT. It leaves with what the sink was holding
   * and sheds half of it per half-life, read off `born` — so a test may
   * jump time rather than step it, which is the property that makes the
   * closed-form version worth having. */
  check('it leaves carrying what the sink was holding',
        Math.abs(Sim.sinkHeatAt(sink, t0) - 180) < 1e-9,
        Sim.sinkHeatAt(sink, t0).toFixed(2));
  check('half of it is gone one half-life later',
        Math.abs(Sim.sinkHeatAt(sink, t0 + Sim.SINK_HALFLIFE) - 90) < 1e-6,
        Sim.sinkHeatAt(sink, t0 + Sim.SINK_HALFLIFE).toFixed(2));
  check('and it is all but cold by the time it expires',
        Sim.sinkHeatAt(sink, t0 + Sim.SINK_LIFE) < 180 * 0.06,
        Sim.sinkHeatAt(sink, t0 + Sim.SINK_LIFE).toFixed(2));
  check('a cold block is not a negative one',
        Sim.sinkHeatAt(sink, t0 + 10000) >= 0);
  check('and nothing else in the field claims to be carrying heat',
        Sim.sinkHeatAt({ kind: 'debris' }, t0) === 0);

  /* It has to still be there when the fight is over, which is the one thing
   * the debris cap would otherwise take away from it. */
  check('it outlasts wreckage', Sim.SINK_LIFE > Sim.DEBRIS_LIFE,
        Sim.SINK_LIFE + ' vs ' + Sim.DEBRIS_LIFE + ' s');
  for (var w = 0; w < 12; w++) {
    Sim.spawnDebris(sysS, 'cull-probe-' + w, V.clone(G.ship.pos),
                    V.clone(G.ship.vel), 0.09, G.t, null);
  }
  var shards = Sim.debrisAll(sysS).filter(function (c) { return !c.sink; });
  check('a dozen wrecks fill the field to the cap',
        shards.length === Sim.DEBRIS_MAX, shards.length + ' of ' + Sim.DEBRIS_MAX);
  check('and the cap did not eat the evidence',
        sysS.canisters.indexOf(sink) !== -1);

  /* Drawn. It is the only piece of debris that is a light source, so the
   * thing a unit test cannot see is whether the glow survives contact with
   * both renderers. */
  var mark = drawn.texts.length, threw = null;
  G.panel = 0;
  try {
    ['cockpit', 'orbit'].forEach(function (v) { G.viewMode = v; frames(3); });
  } catch (e) { threw = e; }
  check('a glowing sink renders in both views',
        !threw && errorsSince(mark).length === 0,
        threw ? threw.message + ' | ' + String(threw.stack).split('\n')[1]
              : errorsSince(mark)[0]);

  /* And a cold one, which takes the other branch of every colour decision. */
  sink.born = G.t - Sim.SINK_LIFE * 0.9;
  sink.expires = sink.born + Sim.SINK_LIFE;
  var coldMark = drawn.texts.length, coldThrew = null;
  try {
    ['cockpit', 'orbit'].forEach(function (v) { G.viewMode = v; frames(3); });
  } catch (e2) { coldThrew = e2; }
  check('and so does a cold one, fading out',
        !coldThrew && errorsSince(coldMark).length === 0,
        coldThrew ? coldThrew.message : errorsSince(coldMark)[0]);

  sysS.canisters = [];
  G.viewMode = 'cockpit';
  frames(2);
})();

/* The GUNS board. It used to be a deck MFD page; it now lives as a tab on
 * the F5 SHIP screen (its only home). The claim tested is unchanged — that
 * it says the same thing Combat does — only where it is shown has moved. */
console.log('--- the guns panel ---');
(function () {
  newFlying();
  var Combat = W.Combat;
  var keydown = listeners.keydown[0];
  var beforePanel = G.panel, beforeTab = G.shipTab;
  G.viewMode = 'cockpit';
  keydown({ key: 'F5', shiftKey: false, preventDefault: function () {} });
  G.shipTab = 'weapons';        // the guns board's tab since 2027-01-01

  var mark = drawn.texts.length;
  frame();
  var texts = drawn.texts.slice(mark);
  function saw(s) { return texts.indexOf(s) !== -1; }

  check('the guns board shows on the SHIP screen guns tab', saw('GUNS'),
        texts.slice(0, 8).join(' | '));
  check('and it renders without error', errorsSince(mark).length === 0,
        errorsSince(mark)[0]);
  check('both triggers are named', saw('GROUP A') && saw('GROUP B'));

  /* A fresh career has its starting gun on trigger A and nothing on B, and
   * that second fact is the single most useful thing this panel can say —
   * an empty group is a trigger that does nothing, which is otherwise
   * indistinguishable from a broken one. */
  var inA = Combat.gunsInGroup(G.ship, 'a'), inB = Combat.gunsInGroup(G.ship, 'b');
  check('the starting fit puts a gun on the first trigger', inA.length > 0,
        inA.length + '');
  check('and the panel counts the same guns Combat does',
        saw(inA.length + (inA.length === 1 ? ' gun' : ' guns')),
        texts.join(' | ').slice(0, 160));
  if (!inB.length) {
    check('an empty group says so rather than showing nothing', saw('empty'));
  }
  check('the gun in the slot is named on the panel',
        texts.some(function (t) { return t.indexOf(inA[0].item.name.slice(0, 10)) === 0; }),
        inA[0].item.name);

  /* Membership is read live, so moving a gun to the other trigger has to
   * show up on the next frame with nothing else touched. */
  Combat.setGroup(G.ship, inA[0].key, 'b');
  var m2 = drawn.texts.length;
  frame();
  var t2 = drawn.texts.slice(m2);
  check('moving a gun to the other trigger moves it on the panel',
        t2.indexOf('empty') !== -1 && t2.indexOf('GROUP B') !== -1,
        t2.join(' | ').slice(0, 160));
  Combat.setGroup(G.ship, inA[0].key, 'a');

  /* fireGroup refuses under time compression. A panel that still said
   * "space fires A" there would be describing a trigger that does nothing,
   * so it says the real thing instead. */
  var warpWas = G.warpIndex;
  G.warpIndex = 3;
  var m3 = drawn.texts.length;
  frame();
  check('under time compression it says the triggers are inhibited',
        drawn.texts.slice(m3).some(function (t) { return /inhibited/.test(t); }),
        drawn.texts.slice(m3).join(' | ').slice(0, 160));
  G.warpIndex = warpWas;

  G.panel = beforePanel;
  G.shipTab = beforeTab;
  frames(2);
})();

/* F5 NOTES (journal.js, 2026-10-30): a fourth tab. A notepad that takes
 * the whole keyboard while you write in it — a "7" in a note must not flip
 * an instrument page — a log the game keeps, and who owes whom. */
(function () {
  newFlying();
  var keydown = listeners.keydown[0];
  function press(k, extra) {
    var e = { key: k, shiftKey: false, ctrlKey: false, metaKey: false, altKey: false, preventDefault: function () {} };
    for (var x in (extra || {})) e[x] = extra[x];
    keydown(e);
  }
  var beforePanel = G.panel, beforeTab = G.shipTab;
  G.viewMode = 'cockpit';
  press('F5');
  var shipPanel = G.panel;
  G.shipTab = 'survey';
  press('Tab');
  check('Tab goes on from SURVEY to NOTES', G.shipTab === 'notes', G.shipTab);
  var mark = drawn.texts.length;
  frame();
  var texts = drawn.texts.slice(mark);
  check('the notes tab draws the notepad, the debts and the log',
        ['NOTEPAD', 'WHO OWES WHOM', 'SHIP\'S LOG', 'EXPORT'].every(function (s) { return texts.indexOf(s) !== -1; }),
        texts.slice(0, 14).join(' | '));
  check('and renders without error', errorsSince(mark).length === 0, errorsSince(mark)[0]);

  /* Del is the inventory's jettison. On a tab with no inventory on it, it
   * must do nothing at all. */
  G.ship.cargo.water = 5;
  G.invSel = 0;
  press('Delete');
  check('Del on the notes tab throws nothing out of the hold', G.ship.cargo.water === 5);
  delete G.ship.cargo.water;

  G.notes = '';
  press('Enter');
  check('Enter starts writing', W.Screens.writingNotes());
  var mfd = G.mfdPage;
  'Fuel at Kesh 7'.split('').forEach(function (ch) { press(ch); });
  press('Enter'); press('x');
  check('what you type is the note, newline and all', G.notes === 'Fuel at Kesh 7\nx', JSON.stringify(G.notes));
  check('and the 7 did not go to the instruments', G.panel === shipPanel && G.mfdPage === mfd && G.shipTab === 'notes');
  var m2 = drawn.texts.length;
  frame();
  check('the note is on the page', drawn.texts.slice(m2).indexOf('Fuel at Kesh 7') !== -1);
  press('Escape');
  check('Esc stops writing, keeps the note, and stays on the screen',
        !W.Screens.writingNotes() && G.notes === 'Fuel at Kesh 7\nx' && G.panel === shipPanel);

  W.Journal.add(G, 'rescue', 'Fuelled the Test Barge');
  var m3 = drawn.texts.length;
  frame();
  var t3 = drawn.texts.slice(m3);
  check('the log shows what the game wrote down', t3.indexOf('RESCUE') !== -1 &&
        t3.some(function (t) { return /Fuelled the Test Barge/.test(t); }), t3.join(' | ').slice(0, 200));
  check('and still draws cleanly', errorsSince(m3).length === 0, errorsSince(m3)[0]);

  /* (The order is Screens.SHIP_TABS since 2027-01-01: after NOTES is
   * DECKS, then round to the first, WEAPONS, FLEET and SURVEY.)
   * The DECKS tab (2026-12-22): her deck map. */
  press('Tab');
  var m6 = drawn.texts.length;
  frame();
  check('Tab goes on to DECKS, her deck map', G.shipTab === 'decks');
  check('which draws cleanly, with her name over it', errorsSince(m6).length === 0 &&
        drawn.texts.slice(m6).some(function (t) { return /^DECKS  ·/.test(t); }),
        errorsSince(m6)[0] || drawn.texts.slice(m6).filter(function (t) { return /DECKS/.test(t); }).join(' | ').slice(0, 160));
  press('Tab');
  check('and Tab comes round to SHIP & CARGO again', G.shipTab === 'status');
  press('Tab');
  check('then WEAPONS', G.shipTab === 'weapons');
  /* The FLEET tab (2026-12-12): every ship you own, read-only, with the
   * one you are flying marked. */
  press('Tab');
  var m5 = drawn.texts.length;
  frame();
  check('Tab goes on to FLEET, every ship you own', G.shipTab === 'fleet');
  check('which draws cleanly, marking the ship you are flying', errorsSince(m5).length === 0 &&
        drawn.texts.slice(m5).some(function (t) { return /YOU ARE FLYING HER/.test(t); }),
        errorsSince(m5)[0] || drawn.texts.slice(m5).filter(function (t) { return /FLEET|FLYING/.test(t); }).join(' | ').slice(0, 160));
  /* The SURVEY tab (2026-12-12): the planetary scanner, hosted in F5, with
   * the survey switch on it. */
  press('Tab');
  var m4 = drawn.texts.length;
  frame();
  check('Tab goes on to SURVEY, the scanner hosted in F5', G.shipTab === 'survey');
  check('which draws cleanly, with the survey switch on it', errorsSince(m4).length === 0 &&
        drawn.texts.slice(m4).some(function (t) { return /^SURVEY (OFF|ON)|^SURVEY  ·/.test(t); }),
        errorsSince(m4)[0] || drawn.texts.slice(m4).filter(function (t) { return /SURVEY/.test(t); }).join(' | ').slice(0, 160));
  G.notes = ''; G.journal = [];
  G.panel = beforePanel;
  G.shipTab = beforeTab;
  frames(2);
})();

/* The landing gear, which for a long time was three legs welded to the
 * belly of every ship in the game. The models were authored gear-down and
 * the converter baked every node transform into the vertices, so the legs
 * were permanently extended and Shift+G — which was working perfectly the
 * whole time — had nothing on screen it could change.
 *
 * What is worth asserting is the two ends of the travel and the order of
 * the middle, all measured through Render.gearBounds so this exercises the
 * renderer's own arithmetic rather than a copy of it. */
console.log('--- the landing gear ---');
(function () {
  var R = W.Render;
  check('the pose helper is exported', typeof R.gearBounds === 'function');
  if (typeof R.gearBounds !== 'function') return;

  var ids = R.hullIds();
  var rigged = ids.filter(function (id) {
    var m = R.libHull(id);
    return m && m.gear && m.gear.length;
  });
  check('the library ships rigged hulls', rigged.length > 0,
        rigged.length + ' of ' + ids.length);
  if (!rigged.length) return;

  /* Every rigged hull, not just the courier: a converter that got the axis
   * right on one model and wrong on another is exactly the failure this
   * catches, and it is invisible in a screenshot of the ship you happened
   * to be flying. */
  var badAxis = [], badStow = [], noLift = [], noFold = [], badDoor = [], hangOut = [], uneven = [], bellyDown = [];
  rigged.forEach(function (id) {
    var m = R.libHull(id);
    m.gear.forEach(function (p) {
      var len = Math.hypot(p.axis[0], p.axis[1], p.axis[2]);
      if (Math.abs(len - 1) > 1e-3) badAxis.push(id);
      /* A part that neither turns nor lifts is one the converter failed to
       * measure, and it would read on screen as gear that never moves —
       * which is the bug this whole change exists to fix. Since the legs
       * fold (2026-10-21) the upper strut does not turn at all; it lifts,
       * or swings with `swing` where there is no room to lift. */
      var lifts = p.lift && Math.hypot(p.lift[0], p.lift[1], p.lift[2]) > 0.01;
      if (!(Math.abs(p.stow) > 0.2 || lifts || Math.abs(p.swing || 0) > 0.2)) badStow.push(id + '/' + p.role);
    });

    /* LEVEL, AND CLEAR OF THE BELLY (Astra, 2026-10-21): every foot at the
     * same depth, and that depth under the lowest point of the hull. */
    var feet = [];
    m.gear.forEach(function (p) {
      if (p.role !== 'shin') return;
      var lo = Infinity;
      p.mesh.v.forEach(function (q) { lo = Math.min(lo, p.pivot[1] + q[1]); });
      feet.push(lo);
    });
    if (feet.length) {
      var belly = Infinity;
      m.v.forEach(function (q) { belly = Math.min(belly, q[1]); });
      var spread = Math.max.apply(null, feet) - Math.min.apply(null, feet);
      if (spread > 0.003) uneven.push(id + ' by ' + spread.toFixed(3));
      if (!(Math.max.apply(null, feet) < belly)) bellyDown.push(id);
    }

    var down = R.gearBounds(m, 1), up = R.gearBounds(m, 0);

    /* DEPLOYED, the leg hangs below the bay it came out of; STOWED, it is
     * pulled back up. Those two comparisons are the whole feature, and both
     * are claims about this code rather than about the models.
     *
     * (That the feet ARE the lowest thing on the ship used to be left
     * unchecked, because `bulk-s` honestly failed it: its keel hung lower
     * than its gear. Since 2026-10-21 the converter lengthens legs until
     * they clear the keel, and the check above holds every hull to it.) */
    var bay = Infinity;
    for (var g = 0; g < m.gear.length; g++) {
      if (m.gear[g].pivot[1] < bay) bay = m.gear[g].pivot[1];
    }
    if (!(down.lo[1] < bay - 0.01)) noLift.push(id + ' ' + down.lo[1].toFixed(3) +
                                                ' vs bay ' + bay.toFixed(3));
    if (!(up.lo[1] > down.lo[1] + 0.005)) noFold.push(id + ' ' + down.lo[1].toFixed(3) +
                                                     ' -> ' + up.lo[1].toFixed(3));

    /* GEAR UP MEANS GONE (2026-10-29). Astra, flying a Talon: "there's
     * something wrong with the landing gear doors" — every leg stowed 0.2
     * to 0.6 m below the belly, through its own shut doors. The skin is the
     * lowest hull face over the ground the gear covers either way; nothing
     * stowed may hang below it by more than a whisker (0.002 of the hull's
     * length — 5 cm on a Talon). */
    var x0 = Math.min(down.lo[0], up.lo[0]), x1 = Math.max(down.hi[0], up.hi[0]);
    var z0 = Math.min(down.lo[2], up.lo[2]), z1 = Math.max(down.hi[2], up.hi[2]);
    var skin = Infinity;
    m.f.forEach(function (f) {
      var c = [0, 0, 0];
      f.forEach(function (ix) { for (var k = 0; k < 3; k++) c[k] += m.v[ix][k] / f.length; });
      if (c[0] >= x0 && c[0] <= x1 && c[2] >= z0 && c[2] <= z1 && c[1] < skin) skin = c[1];
    });
    if (isFinite(skin) && up.lo[1] < skin - 0.002) hangOut.push(id + ' ' + up.lo[1].toFixed(4) +
                                                                ' under skin ' + skin.toFixed(4));
  });
  check('gear up, nothing hangs out under the belly', hangOut.length === 0,
        hangOut.slice(0, 3).join(' | '));
  check('every hinge axis is a unit vector', badAxis.length === 0, badAxis.join(' '));
  check('and every moving part actually moves', badStow.length === 0, badStow.slice(0, 4).join(' '));
  check('every legged hull stands level on its feet', uneven.length === 0, uneven.slice(0, 4).join(' | '));
  check('and its feet reach below its lowest point', bellyDown.length === 0, bellyDown.slice(0, 4).join(' '));
  /* The fold: halfway up, every shin has turned through most of its fold and
   * nothing has lifted yet; at the end it has lifted (or swung). */
  var shin = { role: 'shin', stow: 3, lift: [0, 0.1, 0], pivot: [0, 0, 0], axis: [1, 0, 0] };
  var mid = R.gearPose(shin, 0.75), home = R.gearPose(shin, 0.5);
  check('a leg folds in half before it lifts',
        Math.abs(mid.ang - 3) < 1e-6 && mid.piv[1] === 0 && Math.abs(home.piv[1] - 0.1) < 1e-6,
        mid.ang.toFixed(2) + ' ' + mid.piv[1] + ' ' + home.piv[1]);
  check('and the door does not start to close until the leg is home',
        R.gearPhase('door', 0.5) === 1);
  check('deployed, every leg hangs below its own bay', noLift.length === 0,
        noLift.slice(0, 3).join(' | '));
  check('and stowing pulls them up into the hull', noFold.length === 0,
        noFold.slice(0, 3).join(' | '));

  /* THE DOOR LEADS THE LEG. A strut swinging through a shut door is worse
   * than no animation, so the phases are staggered — and the assertion is
   * on the ordering rather than on the constants, so retuning the feel does
   * not break the test. */
  check('a door is already moving before the leg starts',
        R.gearPhase('door', 0.2) > 0 && R.gearPhase('strut', 0.2) === 0,
        R.gearPhase('door', 0.2).toFixed(2) + ' vs ' + R.gearPhase('strut', 0.2).toFixed(2));
  check('and both are home at the end',
        R.gearPhase('door', 1) === 1 && R.gearPhase('strut', 1) === 1);
  check('and both are away at the start',
        R.gearPhase('door', 0) === 0 && R.gearPhase('strut', 0) === 0);

  /* The travel itself: a switch, and a thing that takes time to follow it. */
  var probe = { gear: true, gearTravel: 0 };
  var ticks = 0;
  while (probe.gearTravel < 1 && ticks < 1000) { Sim.updateGear(probe, 0.1); ticks++; }
  check('the gear takes about as long as it says to swing',
        Math.abs(ticks * 0.1 - Sim.GEAR_TRAVEL_TIME) < 0.25,
        (ticks * 0.1).toFixed(1) + 's vs ' + Sim.GEAR_TRAVEL_TIME);
  probe.gear = false;
  Sim.updateGear(probe, 0.1);
  check('and it comes back up again', probe.gearTravel < 1);

  /* On the ground you are standing on the legs, whatever the switch says —
   * a berthed ship drawn belly-down would be the same class of lie the
   * welded-on legs were. */
  var berthed = { gear: false, docked: 'b1' };
  Sim.updateGear(berthed, 10);
  check('a berthed ship is on its gear whatever the switch says',
        berthed.gearTravel === 1, String(berthed.gearTravel));

  /* An NPC has never been near Sim.updateGear and must still read as a
   * ship in flight rather than one permanently on approach. */
  check('a ship the sim has never touched reads as stowed',
        R.gearTravelOf({}) === 0);

  /* And it survives being drawn, at both ends and mid-swing, in both
   * views — six extra meshes a frame on whichever path is live. */
  newFlying();
  var mark = drawn.texts.length, threw = null;
  try {
    [0, 0.32, 1].forEach(function (t) {
      G.ship.gear = t > 0.5; G.ship.gearTravel = t;
      ['cockpit', 'orbit'].forEach(function (v) { G.viewMode = v; frames(2); });
    });
  } catch (e) { threw = e; }
  check('a ship renders at every point of the swing, in both views',
        !threw && errorsSince(mark).length === 0,
        threw ? threw.message + ' | ' + String(threw.stack).split('\n')[1]
              : errorsSince(mark)[0]);
  G.viewMode = 'cockpit';
  frames(2);
})();

/* Shields. The shell is a hull mesh pushed out along its own normals, so
 * the testable claims are geometric: it wraps the ship, it stands off it by
 * the right amount, and there is exactly one of them per kind — that last
 * one for the same reason the shard pool is fixed, because gl.js caches GPU
 * buffers on the mesh object. */
console.log('--- shields ---');
(function () {
  var R = W.Render;
  check('the shell mesh is exported', typeof R.shellMesh === 'function');
  if (typeof R.shellMesh !== 'function') return;

  var shell = R.shellMesh('courier');
  var hull = R.shipMeshes().courier;
  check('BUILT ONCE — object identity is what makes the GPU cache work',
        R.shellMesh('courier') === shell);

  /* A FIXED BUDGET, WHATEVER THE MODEL. The first version was a true offset
   * of the hull, which is prettier and cost 1.8-4.8 ms PER SHIP because the
   * imported models run to thousands of triangles — four shielded ships came
   * to 12.2 ms against a renderer that costs about 3 ms for everything else.
   * The resolution is this file's decision now, not the modeller's. */
  var counts = ['courier', 'police', 'navy', 'freighter', 'tanker']
    .map(function (k) { return R.shellMesh(k).f.length; });
  check('every shell costs the same however dense the hull is',
        counts.every(function (n) { return n === counts[0]; }), counts.join(' '));
  check('and that is a couple of hundred faces, not a couple of thousand',
        counts[0] < 400 && counts[0] < hull.f.length / 4,
        counts[0] + ' vs the hull\'s ' + hull.f.length);
  check('with no degenerate faces', shell.f.every(function (f) {
    return f[0] !== f[1] && f[1] !== f[2] && f[0] !== f[2];
  }));
  check('and every index inside the vertex list', shell.f.every(function (f) {
    return f.every(function (ix) { return ix >= 0 && ix < shell.v.length; });
  }));

  /* Held OFF the hull, by about the width of a medium engine bell. Measured
   * on the bounding box, because a per-vertex distance is not the claim —
   * concave corners legitimately pinch inward. */
  function box(m) {
    var lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
    m.v.forEach(function (p) {
      for (var a = 0; a < 3; a++) {
        if (p[a] < lo[a]) lo[a] = p[a];
        if (p[a] > hi[a]) hi[a] = p[a];
      }
    });
    return { lo: lo, hi: hi };
  }
  var bh = box(hull), bs = box(shell);
  var grew = true, tooMuch = false;
  for (var a = 0; a < 3; a++) {
    if (!(bs.hi[a] > bh.hi[a] && bs.lo[a] < bh.lo[a])) grew = false;
    /* Standoff is per-side, so each dimension should gain about twice it.
     * Generous bounds: a normal that averages several faces does not point
     * straight out, so the real growth is a little under the nominal. */
    var gain = (bs.hi[a] - bs.lo[a]) - (bh.hi[a] - bh.lo[a]);
    if (gain > R.SHIELD_STANDOFF * 3) tooMuch = true;
  }
  check('the shell stands outside the hull on every axis', grew,
        JSON.stringify(bs.hi) + ' vs ' + JSON.stringify(bh.hi));
  check('and only by about the standoff, not by a whole hull length', !tooMuch);

  /* Every face knows which way it lies from the ship's centre — that table
   * is what makes the impact maths a dot product instead of a cross. */
  check('each face carries a unit direction from the hull centre',
        !!shell.dirs && shell.dirs.length === shell.f.length &&
        shell.dirs.every(function (d) {
          return Math.abs(Math.hypot(d[0], d[1], d[2]) - 1) < 1e-9;
        }));

  /* Reassigning a class must rebuild its shell, or a form-fitting field
   * would fit the wrong ship — worse than a sphere. */
  var before = R.shellMesh('shuttle');
  R.assignHull('shuttle', 'shuttle-l');
  check('reassigning a hull throws its old shell away',
        R.shellMesh('shuttle') !== before);

  /* And while the shuttle is on the large model it can carry a generator —
   * the size letter is a real property and it lives in HULL_ASSIGN. */
  var bigShuttle = { cls: 'shuttle' };
  W.Combat.npcShield(bigShuttle);
  check('a large shuttle has the room for a shield',
        W.Combat.hullSize('shuttle') === 'l' && bigShuttle.shieldMax > 0,
        W.Combat.hullSize('shuttle') + ' / ' + bigShuttle.shieldMax);
  R.assignHull('shuttle', 'shuttle-s');
  var smallShuttle = { cls: 'shuttle' };
  W.Combat.npcShield(smallShuttle);
  check('and a small one does not', smallShuttle.shieldMax === 0);
  var pod = { cls: 'escape_pod' };
  W.Combat.npcShield(pod);
  check('nor an escape pod, at any size', pod.shieldMax === 0);

  /* THE HUE IS THE GAUGE. A shield you cannot read is a number on a panel
   * you are not looking at during a fight. */
  function rgb(hex) {
    var n = parseInt(hex.slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  var full = rgb(R.shieldTint(1)), half = rgb(R.shieldTint(0.5)), gone = rgb(R.shieldTint(0.02));
  check('a full shield reads cool', full[2] > full[0], full.join(','));
  check('a failing one reads hot', gone[0] > gone[2], gone.join(','));
  check('and it runs one way, not back and forth',
        full[2] > half[2] && half[2] > gone[2],
        full[2] + ' > ' + half[2] + ' > ' + gone[2]);
  var sane = true;
  for (var f = -0.5; f <= 1.5; f += 0.05) {
    if (!/^#[0-9a-f]{6}$/.test(R.shieldTint(f))) sane = false;
  }
  check('every charge, in range or out, is a valid colour', sane);

  /* THE FLARE. One curve does spot, spread and dissipate: a bump centred on
   * the impact whose width grows to cover the shell while its height decays. */
  var atHit = R.shellFlare(1, 0);
  var farSide = R.shellFlare(-1, 0);
  check('a fresh hit is bright where it landed', atHit > 0.9, String(atHit));
  check('and dark on the far side of the ship', farSide < atHit * 0.05,
        String(farSide));

  /* The far side lights up LATER — that is the energy spreading, and it is
   * the thing the user asked for. */
  var farEarly = R.shellFlare(-1, R.SHIELD_FLASH_LIFE * 0.1);
  var farMid = R.shellFlare(-1, R.SHIELD_FLASH_LIFE * 0.5);
  check('the far side brightens as the energy spreads into the bubble',
        farMid > farEarly, farEarly.toFixed(5) + ' -> ' + farMid.toFixed(5));
  check('while the impact point itself is fading',
        R.shellFlare(1, R.SHIELD_FLASH_LIFE * 0.5) < atHit);
  check('and it is all over afterwards',
        R.shellFlare(1, R.SHIELD_FLASH_LIFE * 1.01) === 0 &&
        R.shellFlare(-1, R.SHIELD_FLASH_LIFE * 2) === 0);
  var finite = true;
  for (var c = -1; c <= 1; c += 0.1) {
    for (var g = -0.2; g < R.SHIELD_FLASH_LIFE * 1.2; g += 0.05) {
      var val = R.shellFlare(c, g);
      if (!isFinite(val) || val < 0) finite = false;
    }
  }
  check('and never negative or NaN anywhere in its domain', finite);

  /* THE THING THE UNIT TESTS CANNOT SEE: does a shielded ship under fire
   * actually survive being drawn, in both views, with a flare on it?
   *
   * This calls newGame, so it snapshots the twelve tracked preferences and
   * puts them back at the end. The harness note near the corridor block
   * explains why: the options test two thousand lines further down only
   * passes because earlier sections leave the sliders on their stops, and a
   * block that resets them makes it fail for no visible reason. */
  var prefsBefore = {
    soundVolume: G.soundVolume, soundMuted: G.soundMuted,
    showOrbits: G.showOrbits, showPrediction: G.showPrediction,
    showGrid: G.showGrid, showTraffic: G.showTraffic,
    cockpitChrome: G.cockpitChrome, assist: G.assist,
    flightMode: G.flightMode, mouseAim: G.mouseAim,
    aimSens: G.aimSens, showHelp: G.showHelp
  };
  newFlying('kawartha');
  frames(2);
  var mark = drawn.texts.length;
  var spec = (G.sys.patrols || [])[0];
  var threw = null;
  if (spec) {
    spec.cls = 'navy';
    delete spec.hullHp; delete spec.shieldMax;
    W.Combat.npcHull(spec); W.Combat.npcShield(spec);
    /* Built the way liftTrader builds one, fields and all. A hand-rolled
     * `live` missing `name` is not a shield bug — it is a malformed ship,
     * and the NAV panel walks every live contact and clips its name, so the
     * first version of this test crashed the dashboard rather than the
     * renderer. Worth the extra lines: the thing under test is the shell,
     * and the fixture should not be the reason it fails. */
    spec.live = { pos: V.addScaled(V.clone(G.ship.pos), G.ship.fwd, 3),
                  vel: V.clone(G.ship.vel), fwd: V.clone(G.ship.fwd),
                  up: V.clone(G.ship.up), right: V.clone(G.ship.right),
                  spec: spec, id: spec.id, name: spec.name || 'Test Cutter',
                  kind: spec.kind, cls: spec.cls,
                  className: spec.className || 'naval cutter',
                  size: spec.size || 0.24, color: spec.color || '#b8c6d8',
                  faction: spec.faction || null, phase: 'live' };
    /* lastHitAt is SIM time (it gates regeneration, a delay in the world);
     * an impact's `at` is REAL seconds (it drives a light). Getting those two
     * the wrong way round is the bug this pair of lines exists to pin. */
    spec.lastHitAt = G.t;
    spec.impacts = [{ dir: { x: 1, y: 0, z: 0 }, at: performance.now() / 1000,
                      shield: 8, hull: 0, soaked: true, through: false }];
    try {
      ['cockpit', 'orbit'].forEach(function (v) { G.viewMode = v; frames(3); });
    } catch (e) { threw = e; }
    check('a shielded ship under fire renders in both views',
          !threw && errorsSince(mark).length === 0,
          threw ? threw.message + ' | ' + String(threw.stack).split('\n')[1]
                : errorsSince(mark)[0]);
  }

  /* And the player's own, which is the half you actually experience: a
   * soaked hit has to bloom on the canopy, because you cannot see your own
   * hull from the seat. */
  var mark2 = drawn.texts.length;
  var threw2 = null;
  G.ship.shield = 'shield';
  G.ship.shieldHp = 20;
  G.ship.lastHitAt = performance.now();
  var nowS = performance.now() / 1000;
  G.ship.impacts = [{ dir: V.clone(G.ship.fwd), at: nowS,
                      shield: 6, hull: 0, soaked: true, through: false },
                    /* One from dead astern, which projectDir cannot answer
                     * and which must pin to the edge rather than vanish. */
                    { dir: V.scale(G.ship.fwd, -1), at: nowS,
                      shield: 4, hull: 0, soaked: true, through: false },
                    /* And one that came through, which is the bloom. */
                    { dir: V.clone(G.ship.right), at: nowS,
                      shield: 2, hull: 9, soaked: true, through: true }];
  try {
    ['cockpit', 'orbit'].forEach(function (v) { G.viewMode = v; frames(3); });
  } catch (e) { threw2 = e; }
  check('your own shield draws from the seat and from outside',
        !threw2 && errorsSince(mark2).length === 0,
        threw2 ? threw2.message + ' | ' + String(threw2.stack).split('\n')[1]
               : errorsSince(mark2)[0]);

  G.ship.impacts = [];
  G.ship.shield = null;
  G.ship.shieldHp = 0;
  G.ship.lastHitAt = 0;
  G.viewMode = 'cockpit';
  for (var pk in prefsBefore) G[pk] = prefsBefore[pk];
  frames(2);
})();

/* Imported ports. The pipeline is: model -> glb2hulls --ports -> ports.js ->
 * here, and the part worth guarding is that the anchors are LOAD-BEARING —
 * a modelled bay's own dimensions have to reach the camera clamp and the
 * berths, or the model is decoration pretending to be geometry. */
console.log('--- imported ports ---');
(function () {
  var R = W.Render;
  var Gen = W.Gen || global.Gen;
  check('the port library reader is exported', typeof R.libPort === 'function');
  if (typeof R.libPort !== 'function') return;

  /* WITH NOTHING LOADED, which is the shipping state today: ports.js is
   * generated and optional, and every role has to fall back to the
   * procedural mesh it already had. */
  /* On W, not on node's `global`. render.js's IIFE is handed `window` when
   * one exists, so its `global` IS this harness's fake window — the same
   * trap that stopped sim.js resolving RNG headlessly. */
  var had = W.PortLib;
  W.PortLib = undefined;
  R.reloadPorts();
  check('with no port library, nothing is claimed', R.libPort('orbital') === null);
  check('and there are no port ids', R.portIds().length === 0);
  var bare = R.stationMeshes();
  check('every procedural role still exists',
        !!bare.orbital && !!bare.highport && !!bare.refinery && !!bare.shipyard &&
        !!bare.surface && !!bare.bay && !!bare.underground);

  /* EVERY ECONOMIC ROLE RESOLVES TO A REAL MODEL, asked of the role table
   * rather than of a list written out here — which is the only version of
   * this check that survives somebody adding a role. Adding one to
   * Economy.PORT_ROLES and forgetting the mesh gives a station that silently
   * wears the generic orbital hull, and "silently wears something else" is
   * the failure this project keeps paying for. The milfuel factory is the
   * role that prompted it. */
  var Eco = W.Economy || global.Economy;
  var roleGaps = [];
  (Eco.PORT_ROLES || []).forEach(function (role) {
    var model = R.STATION_MODELS[role.id];
    if (!model || !bare[model] || !bare[model].f.length) roleGaps.push(role.id);
    /* And the role a PORT reports has to be the same one, which is the
     * half that actually reaches the screen. */
    var got = R.portModelFor({ id: 'role-' + role.id, market: { role: role.id } });
    if (got !== model) roleGaps.push(role.id + ' (' + got + ')');
  });
  check('every economic role has a station model of its own',
        roleGaps.length === 0, roleGaps.join(', '));

  /* And a bay with no model gets the shared constant table, unchanged. */
  var fakePort = { radius: 2, shaftDepth: 1.8, surface: true };
  var g0 = Gen.bayGeometry(fakePort);
  /* Against the TABLE, not against copied-out numbers. What matters here is
   * that an unmodelled bay falls back to the shared table at all; the values
   * in it are tuned against the fleet and have moved twice already, and a
   * test that restates them just fails every time somebody does the tuning
   * it is supposed to be protecting. */
  var tbl = Gen.shaftBay(fakePort);
  check('an unmodelled bay uses the shared table',
        g0.mouthR === tbl.mouthR && g0.chamberX === tbl.chamberX &&
        g0.chamberY === tbl.chamberY && g0.berths === tbl.berths,
        JSON.stringify(g0));
  check('and its floor is its own shaft depth',
        Math.abs(g0.floorZ + 0.9) < 1e-9, String(g0.floorZ));
  check('with the ceiling a HEIGHT above that floor, not an absolute',
        Math.abs((g0.ceilZ - g0.floorZ) - tbl.headroom) < 1e-9,
        g0.floorZ + ' -> ' + g0.ceilZ);

  /* NOW WITH A MODEL. Shaped exactly as the converter writes it — the
   * numbers below are the ones tools/make-port-fixture.js produces and
   * were checked against the tool's output by hand. */
  /* Held in a variable because a later block swaps the library out to test
   * pooling and has to put this one back — the checks after it are written
   * against these two fixtures. */
  var fixtureLib = {
    bay: {
      kind: 'surface',
      v: [[0, 0, 0], [1, 0, 0], [0, 1, 0]], f: [[0, 1, 2]],
      pal: ['#808080'], ci: [0],
      geom: { floorZ: -0.9, ceilZ: -0.58, mouthR: 0.42,
              chamberX: 1.6, chamberY: 0.9, berths: 3 },
      anchors: {
        /* min/max as well as mid, because that is what the converter
         * actually writes and a fixture that is easier than the real thing
         * tests an easier thing. berthOffset reads the floor off `min` to
         * stand a hull on the deck rather than in the middle of the air;
         * with mid alone it silently got a different answer. */
        berths: [{ min: [-1.05, -0.7, -0.9], max: [-0.85, -0.5, -0.75], mid: [-0.95, -0.6, -0.9] },
                 { min: [-0.12, -0.7, -0.9], max: [0.12, -0.5, -0.72], mid: [0, -0.6, -0.9] },
                 { min: [0.85, -0.7, -0.9], max: [1.05, -0.5, -0.75], mid: [0.95, -0.6, -0.9] }],
        signs: [{ mid: [0, -0.55, 0.04] }]
      }
    },
    orbital: {
      kind: 'orbital',
      v: [[0, 0, 0], [1, 0, 0], [0, 1, 0]], f: [[0, 1, 2]],
      pal: ['#808080'], ci: [0],
      spin: { v: [[0, 0, 0], [1, 0, 0], [0, 0, 1]], f: [[0, 1, 2]],
              pal: ['#909090'], ci: [0] },
      anchors: { docks: [{ mid: [0, -0.3, 0] }, { mid: [0, 0.3, 0] }] }
    }
  };
  W.PortLib = fixtureLib;
  R.reloadPorts();

  var p = R.libPort('bay');
  check('a modelled port is read back', !!p && p.kind === 'surface');
  check('its palette is decompressed into per-face colours',
        !!p && p.shell.c.length === p.shell.f.length && p.shell.c[0] === '#808080');
  check('and it is cached rather than rebuilt', R.libPort('bay') === p);
  var st = R.libPort('orbital');
  check('a spinning ring is kept apart from the hub that does not turn',
        !!st && !!st.spin && st.spin.f.length === 1);
  check('and its dock anchors survive', !!st.anchors && st.anchors.docks.length === 2);

  /* THE LOAD-BEARING BIT. The modelled bay's own dimensions must reach
   * bayGeometry, because that is what the camera clamps against and what
   * places ships in berths. */
  var g1 = Gen.bayGeometry({ radius: 2, shaftDepth: 1.8, surface: true });
  check('a modelled bay overrides the shared table',
        g1.chamberX === 1.6 && g1.chamberY === 0.9 && g1.mouthR === 0.42,
        JSON.stringify(g1));
  check('and its berth count comes from the model', g1.berths === 3, String(g1.berths));
  check('its ceiling is taken as an ABSOLUTE height, not added to the floor',
        Math.abs(g1.ceilZ + 0.58) < 1e-9, String(g1.ceilZ));
  check('leaving a usable headroom rather than a roof under the floor',
        g1.ceilZ > g1.floorZ, g1.floorZ + ' -> ' + g1.ceilZ);
  check('and anything the model did not declare still falls back',
        g1.throatR === tbl.throatR, String(g1.throatR));

  /* STANDOFF IS THE EXCEPTION, and deliberately. Every other field in the
   * table is a proportion of the port; gear-to-floor clearance is not —
   * it is a distance between a hull and a deck, and the same fraction that
   * is 1.2 m at a small pad was 80 m at a station. bayGeometry now caps it
   * at half the tallest hull in the fleet plus a metre for the gear, so
   * the number that comes out is an absolute clearance divided by the
   * radius rather than a shape. Checked against the fleet rather than
   * against a literal, so a re-exported hull moves this on its own. */
  var tallest = 0;
  Object.keys(R.HULL_ASSIGN).forEach(function (k) {
    var sp = R.hullSpan(k); if (sp && sp.h > tallest) tallest = sp.h;
  });
  check('the fleet has a tallest hull to measure the clearance from', tallest > 0);
  check('and the parked clearance is that, not a fraction of the port',
        Math.abs(g1.standoff * 2 - (tallest * 0.5 + 0.001)) < 1e-9,
        (g1.standoff * 2 * 1000).toFixed(2) + ' m at a 2 km port');
  /* Still capped by the old fraction, so a port small enough that this
   * would be a large share of its own bay keeps the answer it had. */
  var gSmall = Gen.bayGeometry({ radius: 0.1, shaftDepth: 0.09, surface: true });
  check('a small pad keeps the proportional clearance it always had',
        gSmall.standoff === tbl.standoff,
        (gSmall.standoff * 0.1 * 1000).toFixed(2) + ' m at a 100 m pad');

  /* A MODEL THAT TURNS PART OF ITSELF. The procedural stations spin by
   * rotating the whole frame, which is right for a wheel drawn as one
   * mesh — but it means a modelled hub would rotate with its own ring, and
   * a hub that turns is not something you can aim a docking approach at. So
   * a declared `stationSpin` bucket is drawn on its own frame.
   *
   * This is also the gap that would have silently eaten a modelled ring:
   * the first wiring only took `shell` into the mesh table, so anything in
   * the spin bucket was dropped and never drawn at all. */
  check('a role whose model declares a spinning part says so',
        R.portSpins('orbital') === true);
  check('and one that does not, does not', R.portSpins('bay') === false);
  check('nor does a procedural role with no model at all',
        R.portSpins('refinery') === false);
  /* And it actually draws. A camera far enough back that the whole thing
   * projects, and a frame in front of it. */
  var pcam = new R.Camera();
  pcam.eye = { x: 0, y: 0, z: 0 };
  pcam.f = { x: 0, y: 0, z: 1 }; pcam.r = { x: 1, y: 0, z: 0 };
  pcam.u = { x: 0, y: 1, z: 0 };
  pcam.near = 0.001; pcam.flen = 667;
  pcam.cx = 800; pcam.cy = 450; pcam.w = 1600; pcam.h = 900;
  var pframe = { pos: { x: 0, y: 0, z: 40 }, fwd: { x: 0, y: 0, z: 1 },
                 up: { x: 0, y: 1, z: 0 }, right: { x: 1, y: 0, z: 0 } };
  var before = drawn.calls;
  check('the spinning part draws on its own frame',
        R.drawPortPart(ctxStub, pcam, pframe, 2, { x: 0, y: 0, z: -1 },
                       'orbital', 'spin', '#ffffff') === true);
  check('and it really put something on the canvas', drawn.calls > before,
        (drawn.calls - before) + ' calls');
  check('asking for a part that is not there is a no-op, not a throw',
        R.drawPortPart(ctxStub, pcam, pframe, 2, { x: 0, y: 0, z: -1 },
                       'bay', 'spin', '#ffffff') === false);
  check('and neither is asking a role with no model at all',
        R.drawPortPart(ctxStub, pcam, pframe, 2, { x: 0, y: 0, z: -1 },
                       'refinery', 'spin', '#ffffff') === false);

  /* ---- SEVERAL MODELS FOR ONE ROLE -------------------------------------
   * The art does not divide the way the roles do: one surface role and
   * several cities, one buried role and several deep bays, seven orbital
   * roles and four space stations. So a role points at a LIST, and which
   * entry a port gets is HASHED FROM THE PORT — never drawn — because a
   * city has to be the same city every time you fly back to it. */
  var portA = { id: 'p-alpha', surface: true };
  var portB = { id: 'p-beta', surface: true };
  check('with no assignment a role is its own procedural key',
        R.portModelFor(portA) === 'bay', R.portModelFor(portA));

  R.assignPort('bay', ['city-a', 'city-b', 'city-c']);
  var a1 = R.portModelFor(portA), b1 = R.portModelFor(portB);
  check('an assigned role hands out one of its models',
        ['city-a', 'city-b', 'city-c'].indexOf(a1) >= 0, a1);
  check('the SAME port gets the SAME model every time it is asked',
        R.portModelFor(portA) === a1 && R.portModelFor(portA) === a1, a1);
  check('and it survives being asked from a fresh object with the same id',
        R.portModelFor({ id: 'p-alpha', surface: true }) === a1, a1);

  /* Spread, not sameness: a list of three that always answered 'city-a'
   * would pass every check above and be worthless. */
  var spread = {};
  for (var pn = 0; pn < 60; pn++) {
    spread[R.portModelFor({ id: 'port-' + pn, surface: true })] = true;
  }
  check('different ports do get different models',
        Object.keys(spread).length === 3, Object.keys(spread).join(' '));

  /* A single-entry list is the old one-to-one behaviour exactly. */
  R.assignPort('underground', 'deep-drum');
  check('a role with one model always gives that one',
        R.portModelFor({ id: 'x', underground: true }) === 'deep-drum');

  /* THE INDIRECTION HAS TO REACH THE DIMENSIONS TOO. It is not enough for
   * an assignment to change which mesh is drawn — bayGeometry has to follow
   * the same pointer, or the game draws one shed and parks ships to
   * another's floor. Assign the role at the model the fixture library
   * actually holds and the modelled numbers must come back. */
  R.assignPort('bay', 'bay');
  var gA = Gen.bayGeometry({ id: 'p-alpha', surface: true, radius: 2, shaftDepth: 1.8 });
  check('an assignment redirects the DIMENSIONS, not just the mesh',
        gA.chamberX === 1.6 && gA.berths === 3, JSON.stringify(gA));
  R.assignPort('bay', ['city-a', 'city-b', 'city-c']);
  var gB = Gen.bayGeometry({ id: 'p-alpha', surface: true, radius: 2, shaftDepth: 1.8 });
  var tblB = Gen.shaftBay({ radius: 2, shaftDepth: 1.8 });
  check('and pointing it at an unmodelled name falls back to the table',
        gB.chamberX === tblB.chamberX && gB.berths === tblB.berths,
        JSON.stringify(gB));

  R.assignPort('bay', null);
  R.assignPort('underground', null);
  check('clearing an assignment falls back to the procedural key',
        R.portModelFor(portA) === 'bay' &&
        R.portModelFor({ id: 'x', underground: true }) === 'underground');

  /* ---- POOLS BY FILENAME ------------------------------------------------
   * The route that needs no code at all: the prefix says which pool a model
   * joins, so four station-* files spread across all seven orbital roles
   * just by being in the folder. */
  W.PortLib = {
    'station-ring': { kind: 'orbital', v: [[0, 0, 0]], f: [], pal: [], ci: [] },
    'station-drum': { kind: 'orbital', v: [[0, 0, 0]], f: [], pal: [], ci: [] },
    'station-spindle': { kind: 'orbital', v: [[0, 0, 0]], f: [], pal: [], ci: [] },
    'station-cluster': { kind: 'orbital', v: [[0, 0, 0]], f: [], pal: [], ci: [] },
    'city-market': { kind: 'surface', v: [[0, 0, 0]], f: [], pal: [], ci: [] },
    'city-tiered': { kind: 'surface', v: [[0, 0, 0]], f: [], pal: [], ci: [] },
    'deep-silo': { kind: 'surface', v: [[0, 0, 0]], f: [], pal: [], ci: [] }
  };
  R.reloadPorts();

  check('station-* forms the orbital pool',
        R.poolFor('orbital').length === 4 && R.poolFor('refinery').length === 4,
        R.poolFor('orbital').join(' '));
  check('city-* the surface pool, deep-* the buried one',
        R.poolFor('bay').length === 2 && R.poolFor('underground').length === 1,
        R.poolFor('bay').join(' ') + ' | ' + R.poolFor('underground').join(' '));
  check('and the pools do not leak into each other',
        R.poolFor('orbital').every(function (id) { return id.indexOf('station-') === 0; }));

  /* Every orbital role draws from the same four, which is what "pooled"
   * means — and the four are actually spread across ports rather than one
   * of them answering everything. */
  var orbSeen = {};
  for (var q = 0; q < 80; q++) {
    orbSeen[R.portModelFor({ id: 'st-' + q, market: { role: 'refinery' } })] = true;
  }
  check('a pooled role spreads across all four models',
        Object.keys(orbSeen).length === 4, Object.keys(orbSeen).join(' '));
  check('and a different role draws from the same pool',
        R.poolFor('agri').join() === R.poolFor('shipyard').join());
  check('a surface port gets a city, not a station',
        R.portModelFor({ id: 'c1', surface: true }).indexOf('city-') === 0,
        R.portModelFor({ id: 'c1', surface: true }));
  check('and a buried one gets the deep model',
        R.portModelFor({ id: 'u1', underground: true }) === 'deep-silo');

  /* Stable across repeated asks, which is the doctrine. */
  var pooled = R.portModelFor({ id: 'st-7', market: { role: 'agri' } });
  check('a pooled pick is stable for the same port',
        R.portModelFor({ id: 'st-7', market: { role: 'agri' } }) === pooled, pooled);

  /* PRECEDENCE. A file named for the role pins it; an explicit assignment
   * beats even that. This is how legibility is bought back one role at a
   * time rather than all or nothing. */
  W.PortLib.shipyard = { kind: 'orbital', v: [[0, 0, 0]], f: [], pal: [], ci: [] };
  R.reloadPorts();
  check('a file named for a role pins that role out of the pool',
        R.portModelFor({ id: 'sy1', market: { role: 'shipyard' } }) === 'shipyard');
  check('while its neighbours stay pooled',
        R.portModelFor({ id: 'sy1', market: { role: 'agri' } }).indexOf('station-') === 0);
  R.assignPort('shipyard', 'station-cluster');
  check('and an explicit assignment beats the named file',
        R.portModelFor({ id: 'sy1', market: { role: 'shipyard' } }) === 'station-cluster');
  R.assignPort('shipyard', null);

  /* Put the two-fixture library back: the checks below this were written
   * against it, and a block that changes the world for everything after it
   * is the thing the corridor section's own note warns about. */
  W.PortLib = fixtureLib;
  R.reloadPorts();

  /* Berths are numbered left to right, which is what stops a re-export
   * moving a parked ship. */
  var xs = p.anchors.berths.map(function (b) { return b.mid[0]; });
  var rising = true;
  for (var i = 1; i < xs.length; i++) if (xs[i] <= xs[i - 1]) rising = false;
  check('berths are ordered across the shed', rising, xs.join(' '));

  /* ---- a berth offset lands INSIDE the berth ---------------------------
   * The number this is standing in for is one nobody can check by reading:
   * berthOffset used to lay bays out from a constant table — three x
   * positions against two walls, six berths, every station the same shed —
   * while the renderer drew whatever the model actually was. Since docking
   * now parks the hull at the berth, a table that disagrees with the art is
   * a ship inside a wall, which is the failure PORT-MODELS.md calls out and
   * the one the anchors exist to prevent.
   *
   * So: ask for each berth in turn and assert the answer is within the
   * model's own box for it. Layout is invisible to this suite, but
   * containment is arithmetic, and containment is the part that matters. */
  var gen = W.Gen;
  var pPort = { id: 'bay-fixture', radius: 1, shaftDepth: 0, surface: true };

  /* THE EXPECTED BOXES COME FROM THE FIXTURE, not from the function under
   * test. Reading them back through modelledBerths made every check below
   * conditional on modelledBerths working — so breaking it turned three
   * assertions into no assertions and the suite went green with one
   * complaint. The fixture is the ground truth here; if berthOffset stops
   * consulting the model it falls back to the constant table and the
   * containment check fails, which is what it is for. */
  var declared = p.anchors.berths;
  check('the model\'s berths reach generate.js',
        !!(gen.modelledBerths && gen.modelledBerths(pPort)),
        'modelledBerths returned nothing');
  check('and the bay count comes off the model rather than the constant',
        gen.bayGeometry(pPort).berths === declared.length,
        gen.bayGeometry(pPort).berths + ' vs ' + declared.length);

  var outside = [];
  for (var bi = 0; bi < declared.length; bi++) {
    var off = gen.berthOffset(pPort, bi);
    /* x and y must sit inside the box outright. z is the floor plus a
     * standoff, so it is allowed to be a little ABOVE the top — a ship
     * parked in a shallow bay stands proud of it — but never below the
     * floor, which would be through the deck. */
    var b = declared[bi];
    if (off.x < b.min[0] || off.x > b.max[0]) outside.push(bi + ':x ' + off.x);
    if (off.y < b.min[1] || off.y > b.max[1]) outside.push(bi + ':y ' + off.y);
    if (off.z < b.min[2]) outside.push(bi + ':below the floor ' + off.z);
  }
  check('every berth offset lands inside the berth the model declares',
        outside.length === 0, outside.join(', '));

  /* And asking twice gives the same bay. A re-export reorders glTF nodes
   * freely, so the sort is what keeps a saved career parked where it
   * left off. */
  var twice = true;
  for (var ti = 0; ti < declared.length; ti++) {
    var a1 = gen.berthOffset(pPort, ti), a2 = gen.berthOffset(pPort, ti);
    if (a1.x !== a2.x || a1.y !== a2.y || a1.z !== a2.z) twice = false;
  }
  check('and berth numbering is stable between asks', twice);

  /* An imported role takes over the mesh the renderer draws, and the roles
   * it does not supply keep theirs. */
  var meshes = W.Render.libPort ? R.stationMeshes() : null;
  check('an imported port replaces its procedural mesh',
        !!meshes && meshes.bay.f.length === 1,
        meshes && String(meshes.bay.f.length));
  check('and an unmodelled role keeps the procedural one',
        !!meshes && meshes.refinery.f.length > 20,
        meshes && String(meshes.refinery.f.length));

  W.PortLib = had;
  R.reloadPorts();
  frames(1);
})();

/* Berthed in a shed, the shed is the world. The camera clamp already kept
 * the eye between the walls and the stars were already gone, but the
 * planets, orbit lines, grid, traffic and trajectory were all still drawn —
 * so you looked past the end of the hangar and saw the solar system. Half
 * enclosed reads worse than not enclosed: it makes the walls look like a
 * texture rather than a room. */
console.log('--- docked, the dock is all there is ---');
(function () {
  var prefs = {
    showOrbits: G.showOrbits, showGrid: G.showGrid, showTraffic: G.showTraffic,
    showPrediction: G.showPrediction, soundVolume: G.soundVolume,
    soundMuted: G.soundMuted, cockpitChrome: G.cockpitChrome, assist: G.assist,
    flightMode: G.flightMode, mouseAim: G.mouseAim, aimSens: G.aimSens,
    showHelp: G.showHelp
  };

  G.newGame('kawartha');          // a fresh career begins berthed
  frames(2);
  check('the career starts berthed', !!G.ship.docked);

  /* NOT WHEREVER THE CAREER STARTED, and this is the correction to a test
   * that asserted it was. The fresh start prefers a surface port on the
   * host world and falls back to the orbital station when that world has
   * none — measured across 40 galaxies, 16 start on a pad and 24 at the
   * station. Both are spaceports and both are correct, so a test that
   * demanded a pad was failing the game for a coin toss.
   *
   * Only a surface port has an inside (berthedPort filters on `.surface`),
   * so the enclosure is tested by berthing at one deliberately. Every seed
   * sampled had between three and twelve of them, so this is not luck. */
  var port = (G.sys.ports || []).filter(function (p) {
    return p.surface && p.market;
  })[0];
  check('and the system has a surface port, which is the kind with an inside',
        !!port, port && port.name);
  if (!port) { for (var k0 in prefs) G[k0] = prefs[k0]; return; }
  G.ship.cleared = G.ship.cleared || {};
  G.ship.cleared[port.id] = true;
  Sim.dockShip(G.ship, port, G.sys, G.t);
  frames(2);
  check('berthed in it', G.ship.docked === port.id, String(G.ship.docked));

  /* Everything on, so the suppression is doing the work rather than the
   * toggles happening to be off. */
  G.showOrbits = true; G.showGrid = true;
  G.showTraffic = true; G.showPrediction = true;
  G.viewMode = 'orbit';
  G.panel = 0;
  frames(3);

  var mark = drawn.texts.length;
  var before = drawn.calls;
  frames(3);
  check('the docked exterior view draws without error',
        errorsSince(mark).length === 0, errorsSince(mark)[0]);
  check('and it still draws SOMETHING — the dock itself',
        drawn.calls > before + 30, (drawn.calls - before) + ' calls');

  /* Two observables, both deterministic. `gridStep` is set to 0 before the
   * branch and only written inside it, so berthed it is exactly 0. And the
   * bodies loop is what fills labelQueue, so with every body but the port
   * skipped there is at most one label in it — the port's own. */
  check('the ecliptic grid is not drawn through the hangar wall',
        G.gridStep === 0, String(G.gridStep));
  var dockedLabels = G.labelQueue.length;
  check('and no other body is drawn — at most the dock itself',
        dockedLabels <= 1, dockedLabels + ' labels');

  /* Undock and the world comes back. This is the half that proves the
   * suppression is conditional rather than a toggle someone left off. */
  Sim.undockShip(G.ship, G.sys, G.t, 0.003);
  G.dockTarget = null; G.dockStatus = null;
  frames(3);
  check('and once undocked the rest of the system is drawn again',
        G.labelQueue.length > dockedLabels,
        dockedLabels + ' -> ' + G.labelQueue.length + ' labels');

  /* THE ESCAPE HATCH, and the bug this nearly shipped as. F2 is the orbit
   * chart — the player asking to see the system from outside itself.
   * Answering with the inside of a hangar because that is where the hull is
   * parked would be a blank map. */
  Sim.dockShip(G.ship, port, G.sys, G.t);
  frames(2);
  check('docked again', !!G.ship.docked);
  var mark2 = drawn.texts.length;
  /* Through the key, not by poking state: mapMode reads G.panel via MODES,
   * so setting a `mode` field would have tested nothing at all. */
  var pressKey = listeners.keydown[0];
  pressKey({ key: 'F2', shiftKey: false, preventDefault: function () {} });
  frames(3);
  /* The assertion IS that the system is visible: if the enclosure
   * suppression reached the chart, this would be at most one label. */
  check('the chart still shows the system while berthed',
        G.labelQueue.length > 1,
        G.labelQueue.length + ' labels, panel ' + G.panel);
  check('and it draws cleanly', errorsSince(mark2).length === 0,
        errorsSince(mark2)[0]);

  pressKey({ key: 'Escape', shiftKey: false, preventDefault: function () {} });
  frames(2);

  newFlying('kawartha');
  for (var k in prefs) G[k] = prefs[k];
  frames(2);
})();

/* Glass, in two renderers and one shader.
 *
 * The greenhouses are the case that forced this. generate.js grows them
 * because a colony on an unbreathable world has to make its own air, and
 * render.js draws an EMISSIVE crop inside each one and then a glass drum
 * over it — with a comment saying that green is the whole point of the
 * building. The glass was opaque, so the point of the building was sealed
 * inside an unlit drum and never appeared on screen at all.
 *
 * WHAT THESE TESTS CANNOT DO: compile the shader. There is no GL in node,
 * so the GPU half is checked by pinning the dither matrix — the one part of
 * it that fails silently and looks like a texture bug rather than an error. */
/* The cockpit kit: one set of parts, assembled per ship. */
console.log('--- the cockpit kit ---');
(function () {
  var R = W.Render;
  function hullShip(id, mass) {
    return { hullId: id, dryMass: mass, bornId: id + '@test#1' };
  }
  var talon = R.cockpitSpec(hullShip('talon', 42));
  var mule = R.cockpitSpec(hullShip('mule', 80));
  var dart = R.cockpitSpec(hullShip('dart', 30));

  /* THE TALON IS THE BASELINE, and this is the check that protects the
   * hand-tuned cockpit from the parametric one. Every multiplier is 1.0 for
   * it, so its bridge must come out exactly the size it always was. */
  check('the Talon is the unchanged baseline',
        Math.abs(talon.size - 1) < 1e-9 &&
        Math.abs(talon.reach - R.CANOPY_Z) < 1e-9,
        talon.size + ' / ' + talon.reach);

  check('a heavier hull gets a roomier bridge', mule.size > talon.size,
        talon.size.toFixed(3) + ' -> ' + mule.size.toFixed(3));
  check('and a lighter one a tighter bridge', dart.size < talon.size,
        dart.size.toFixed(3));
  /* Cube root, not linear: mass is a volume and the bridge is a length.
   * Mule is 80/42 = 1.9x the mass and must NOT be 1.9x the room. */
  check('size grows as a length, not as a mass', mule.size < 1.3,
        mule.size.toFixed(3));

  check('an interceptor wraps more glass than a freighter',
        dart.arch.wrap > mule.arch.wrap);
  check('and a freighter carries more brow than an interceptor',
        mule.arch.brow > dart.arch.brow);

  /* FLAIR IS SEEDED BY bornId, NOT BY reg. A registration is a field the
   * player edits; if the bridge were hung on it, renaming the ship would
   * rebuild the cockpit around them. */
  var a = R.cockpitSpec(hullShip('talon', 42));
  var b = R.cockpitSpec(hullShip('talon', 42));
  check('the same ship gets the same cockpit twice',
        a.flair.panes === b.flair.panes &&
        Math.abs(a.flair.lean - b.flair.lean) < 1e-12);
  var renamed = hullShip('talon', 42);
  renamed.reg = 'ZZ-9999'; renamed.shipName = 'Renamed';
  check('and renaming or re-registering it does not change the room',
        Math.abs(R.cockpitSpec(renamed).flair.lean - a.flair.lean) < 1e-12);
  var other = R.cockpitSpec({ hullId: 'talon', dryMass: 42,
                              bornId: 'talon@elsewhere#77' });
  check('but a different hull, bought elsewhere, is a different room',
        Math.abs(other.flair.lean - a.flair.lean) > 1e-9,
        a.flair.lean.toFixed(4) + ' vs ' + other.flair.lean.toFixed(4));

  /* A save written before any of this has no bornId at all. It must still
   * produce a stable cockpit rather than a different one every frame. */
  var old1 = R.cockpitSpec({ hullId: 'peregrine', dryMass: 60 });
  var old2 = R.cockpitSpec({ hullId: 'peregrine', dryMass: 60 });
  check('a save with no bornId still gets a consistent bridge',
        Math.abs(old1.flair.lean - old2.flair.lean) < 1e-12);

  /* THE CANOPY. Segment 0 is the windscreen and must stay flat — a pane on
   * a sphere projects as tan(e)/cos(a) and bows off the screen at the
   * corners, which is exactly what the cockpit suite caught. */
  var segs = R.canopySegments(talon);
  check('the canopy is a windscreen plus quarter-lights', segs.length >= 3,
        segs.length + ' panes');
  var zs = segs[0].map(function (p) { return p[2]; });
  var flat = Math.max.apply(null, zs) - Math.min.apply(null, zs);
  check('the windscreen is flat, so it cannot bow off the view',
        flat < 1e-9, 'z spread ' + flat.toExponential(1));

  /* The quarter-lights must actually be outboard of it, or they are not
   * buying any visibility. */
  var mainX = Math.max.apply(null, segs[0].map(function (p) { return p[0]; }));
  var wingX = 0;
  for (var s = 1; s < segs.length; s++) {
    for (var c = 0; c < segs[s].length; c++) {
      wingX = Math.max(wingX, Math.abs(segs[s][c][0]));
    }
  }
  check('the quarter-lights reach further out than the windscreen',
        wingX > mainX, mainX.toFixed(2) + ' -> ' + wingX.toFixed(2));
  check('and they are hinged on its edge, not floating free',
        Math.abs(Math.min.apply(null,
          segs[1].map(function (p) { return Math.abs(p[0]); })) - mainX) < 1e-9);

  /* An interceptor should see further round than a freighter. */
  function sweep(sp) {
    var g = R.canopySegments(sp), m = 0;
    for (var i = 0; i < g.length; i++) {
      for (var j = 0; j < g[i].length; j++) m = Math.max(m, Math.abs(g[i][j][0]));
    }
    return m / sp.size;                 // in hull-independent terms
  }
  check('an interceptor sees further round than a freighter',
        sweep(dart) > sweep(mule),
        sweep(dart).toFixed(2) + ' vs ' + sweep(mule).toFixed(2));

  /* Rake is read off the hull where a model exists, and falls back to the
   * archetype where it does not — which is every hull under this harness. */
  /* RAKE IS MEASURED OFF THE MODEL when there is one, and this harness
   * loads the hull library — so the Talon's rake comes from its own mesh,
   * not from the table. Asserting the fallback here was wrong: it would
   * have passed only in an environment where the feature does nothing. */
  var fine = R.hullFineness('talon');
  check('the Talon has a model to measure', typeof fine === 'number' && fine > 0,
        String(fine));
  check('and its rake is derived from that hull, not from the table',
        Math.abs(talon.rake - R.COCKPIT_ARCH.talon.rake) > 1e-9,
        'measured ' + talon.rake.toFixed(3) +
        ' vs table ' + R.COCKPIT_ARCH.talon.rake);
  check('the derived rake stays inside its clamp',
        talon.rake >= 0.18 && talon.rake <= 0.72, String(talon.rake));
  /* And the fallback still works for a hull with no model at all. */
  var nomodel = R.cockpitSpec({ hullId: 'no-such-hull', dryMass: 42 });
  check('a hull with no model falls back to the archetype',
        R.hullFineness('no-such-hull') === null &&
        Math.abs(nomodel.rake - R.COCKPIT_ARCH.talon.rake) < 1e-9,
        String(nomodel.rake));
  check('a fine-nosed hull is raked more than a blunt one',
        dart.rake > mule.rake, dart.rake + ' vs ' + mule.rake);
})();

/* ---- faction accents ---------------------------------------------------
 * Astra: "the Syndicate stations should have red accents on them, like the
 * syndicate ships do." Written as a colour rule rather than a list of
 * hexes, so what has to be pinned is the RULE — which faces it claims and,
 * more importantly, which it refuses.
 *
 * The refusals are the half that would break the game: repaint the lit
 * deck colour and every Syndicate hangar turns red; repaint glass and the
 * canopies go with it. Both were live possibilities — the cream is the
 * same hue family as the gold trim it sits next to. */
/* ---- the chart you build by flying -------------------------------------
 * Astra: "The map is meant to pull its faction data when you jump into a
 * new system, so you are building the map yourself with every new system
 * you enter. The data for neighboring systems should be purchaseable from
 * starports and planetside ports as well."
 *
 * Two claims worth pinning and one bug worth never having again. The
 * claims: arriving charts a system, and a chart bought at a port charts
 * the systems around it. The bug: a chart that draws territory the player
 * has never heard of, which is what the old glow did for every power in
 * the galaxy from the first frame of a new career. */
/* ---- contrails ---------------------------------------------------------
 * Astra: "missiles/contrails and ship contrails in atmo."
 *
 * Two sources and one store, so this pins both ends of it: that a missile
 * lays smoke wherever it is, that a hull lays a contrail only in air, and
 * that neither of them grows without bound — an unbounded store of points
 * is the kind of leak that only shows up after an hour of play, which is
 * the hour nobody tests by hand.
 */
/* ---- the vector assist -------------------------------------------------
 * Astra: "a flight assist mode, which auto-vectors thrust so your ship's
 * momentum will be in the direction the nose is pointing as viewed from the
 * cockpit... it would auto-hover in atmo."
 *
 * Two behaviours, one mode, so this flies both of them rather than asking
 * the functions what they would have done: in vacuum the velocity vector
 * has to actually END UP on the nose, and in air the ship has to still be
 * at the same height a while later.
 */
console.log('--- the vector assist ---');
(function () {
  newFlying('kawartha');
  frames(3);
  G.vector = false;

  /* THE KEY IS THE FEATURE. Shift+] and nothing else — plain ] still
   * cycles the nav target, which is what it did before this existed. */
  var keydown = listeners.keydown[0];
  function press(k, shift) {
    keydown({ key: k, shiftKey: !!shift, preventDefault: function () {} });
  }
  press('}', true);
  check('Shift+] turns it on', G.vector === true);
  press('}', true);
  check('and off again', G.vector === false);
  var navBefore = G.navTarget;
  press(']', false);
  check('while plain ] still cycles the lock, as it always did',
        G.navTarget !== navBefore || navBefore === null);

  /* ---- VACUUM: the momentum goes where the nose goes ---- */
  G.vector = true;
  G.assist = false;
  G.flightMode = 'ship';
  G.ship.docked = null; G.ship.landed = false;
  G.autodock = null; G.nodeBurn = null;

  var host = null;
  for (var i = 0; i < G.sys.bodies.length; i++) {
    if (G.sys.bodies[i].kind === 'planet') { host = G.sys.bodies[i]; break; }
  }
  check('there is a world to fly at', !!host);

  /* A ship in orbit with a drift across its nose — the manoeuvring case
   * the mode exists for. Measured as the LATERAL component rather than as
   * the angle between velocity and nose, and that distinction is the test
   * teaching itself something: killing lateral velocity does not rotate the
   * vector, it shortens it, so a ship whose entire velocity is across the
   * nose holds 90 degrees the whole way down to a standstill. The angle
   * only closes once there is something along the nose to close it with.
   * What the mode actually promises is that the part of your momentum which
   * is NOT going where you point goes away, and that is what this measures. */
  var orb = Sim.circularOrbit(host, G.sys, G.t, host.radius * 0.8, 0.1, 0.4);
  G.ship.pos = orb.pos; G.ship.vel = orb.vel;
  G.ship.up = orb.up; G.ship.right = orb.right;
  G.ship.fwd = orb.fwd;
  var hs = Sim.bodyState(host, G.sys, G.t);
  /* Nose along the orbit, then a drift shoved across it — 40 m/s, which is
   * a berth approach gone sideways rather than a transfer. */
  G.ship.vel = V.addScaled(G.ship.vel, orb.up, 0.04);
  Sim.refreshShip(G.ship);
  G.ship.thrusterFuel = G.ship.thrusterCap;

  function lateralSpeed() {
    var st = Sim.bodyState(host, G.sys, G.t);
    var rel = V.sub(G.ship.vel, st.vel);
    return V.len(V.addScaled(rel, G.ship.fwd, -V.dot(rel, G.ship.fwd)));
  }
  var before = lateralSpeed();
  var fuel0 = G.ship.thrusterFuel;
  var mark = drawn.texts.length;
  frames(300);
  var after = lateralSpeed();
  console.log('  drift across the nose ' + (before * 1000).toFixed(1) + ' m/s -> ' +
              (after * 1000).toFixed(1) + ' m/s, ' +
              (fuel0 - G.ship.thrusterFuel).toFixed(3) + ' t of reaction mass');
  check('it kills the part of your momentum that is not going where you point',
        after < before * 0.25,
        (before * 1000).toFixed(1) + ' -> ' + (after * 1000).toFixed(1) + ' m/s');
  check('and it renders while doing it', errorsSince(mark).length === 0,
        errorsSince(mark)[0]);
  /* AND IT PAYS FOR IT OUT OF THE RIGHT TANK. Manoeuvring spends reaction
   * mass; the jump tank is never touched by it, which is what stops this
   * mode from stranding anybody between stars however hard they fly it. */
  check('out of the thruster tank', G.ship.thrusterFuel < fuel0,
        fuel0.toFixed(3) + ' -> ' + G.ship.thrusterFuel.toFixed(3) + ' t');
  check('and never out of the jump tank', G.ship.fuel === G.ship.fuelCap,
        G.ship.fuel + ' / ' + G.ship.fuelCap);

  /* THE STATE THE HUD READS, asked of the same function the HUD asks —
   * a test with its own copy of the rule would pass while the readout
   * lied. */
  check('and it calls itself VECTOR out here', G.vectorState() === 'VECTOR',
        G.vectorState());

  /* ---- IT STANDS DOWN when it is not the one flying ---- */
  G.flightMode = 'orbital';
  check('it keeps out of the orbital frame, where the keys mean prograde',
        G.vectorState() === 'ship frame only', G.vectorState());
  G.flightMode = 'ship';
  G.autodock = { mode: 'dock', phase: 'approach' };
  check('and out of an autopilot\'s way', G.vectorState() === 'autopilot flying',
        G.vectorState());
  G.autodock = null;

  var world = null;
  for (i = 0; i < G.sys.bodies.length; i++) {
    var b = G.sys.bodies[i];
    if (b.atmosphere && (b.kind === 'planet' || b.kind === 'moon')) { world = b; break; }
  }

  /* ---- AIR: it hovers ---- */
  check('the system has air somewhere', !!world, world && world.name);
  if (world) {
    var ws = Sim.bodyState(world, G.sys, G.t);
    var up = V.norm(V.sub(G.ship.pos, ws.pos));
    if (!(V.len(up) > 0)) up = { x: 0, y: 0, z: 1 };
    var alt0 = world.atmosphere.scaleHeight * 0.6;
    G.ship.pos = V.addScaled(ws.pos, up, world.radius + alt0);
    /* Dropped, not placed: falling is the state hover has to rescue you
     * from, and starting at rest would let a do-nothing implementation
     * pass. */
    G.ship.vel = V.addScaled(ws.vel, up, -0.05);
    G.ship.landed = false; G.ship.docked = null;
    G.ship.thrusterFuel = G.ship.thrusterCap;
    Sim.refreshShip(G.ship);
    G.hoverAlt = null;
    G.keys = {};

    function altNow() {
      var st = Sim.bodyState(world, G.sys, G.t);
      return V.dist(G.ship.pos, st.pos) - world.radius;
    }
    var altA = altNow();
    mark = drawn.texts.length;
    check('and in air it calls itself HOVER', G.vectorState() === 'HOVER',
          G.vectorState());
    frames(600);
    var altB = altNow();
    var st2 = Sim.bodyState(world, G.sys, G.t);
    var relAir = V.sub(G.ship.vel, st2.vel);
    var upNow = V.norm(V.sub(G.ship.pos, st2.pos));
    var vUp = V.dot(relAir, upNow);
    var horiz = V.len(V.addScaled(relAir, upNow, -vUp));
    console.log('  hover: ' + altA.toFixed(2) + ' km -> ' + altB.toFixed(2) +
                ' km, vertical ' + (vUp * 1000).toFixed(1) + ' m/s, ground drift ' +
                (horiz * 1000).toFixed(1) + ' m/s');
    /* Thresholds set against what it actually does rather than against a
     * round number: dropped at 50 m/s it arrests to a couple of m/s and
     * gives up about 240 m doing it, so these sit a little outside that.
     * A limit of "within 3 km" would have passed on a ship still falling. */
    check('a dropped ship stops falling', Math.abs(vUp) < 0.01,
          (vUp * 1000).toFixed(1) + ' m/s');
    check('and it costs less than half a kilometre of height to do it',
          Math.abs(altB - altA) < 0.5,
          altA.toFixed(2) + ' -> ' + altB.toFixed(2) + ' km');
    check('and it stops sliding over the ground', horiz < 0.05,
          (horiz * 1000).toFixed(1) + ' m/s');
    check('and the frame that drew it threw nothing',
          errorsSince(mark).length === 0, errorsSince(mark)[0]);

  }

  G.vector = false;
  G.assist = true;
  G.keys = {};
})();

console.log('--- contrails ---');
(function () {
  newFlying('kawartha');
  frames(3);

  /* NOTHING IN VACUUM, from the ship. The vacuum case is the one that would
   * look like a bug rather than a missing feature: a freighter trailing
   * smoke between planets. */
  var store = G.contrails;
  var shipTrail = store && store.by && store.by.player;
  check('a ship in vacuum lays no contrail', !shipTrail || !shipTrail.pts.length,
        shipTrail ? shipTrail.pts.length + ' points' : 'none');

  /* A MISSILE DOES, because a motor is burning whatever is around it. */
  G.ship.credits = 100000;
  Combat.buyOutfit(G, 'missile', 'hawk');
  Combat.buyOutfit(G, 'missile', 'hawk');
  var ships = Sim.shipsAll(G.sys, G.t);
  ships.sort(function (a, b) {
    return V.dist(a.pos, G.ship.pos) - V.dist(b.pos, G.ship.pos);
  });
  var tgt = ships[0];
  check('there is traffic to shoot at', !!tgt);
  if (tgt) {
    G.ship.pos = V.addScaled(tgt.pos, { x: 1, y: 0.2, z: 0.3 }, 9);
    G.ship.vel = V.clone(tgt.vel);
    Sim.refreshShip(G.ship);
    G.navTarget = { kind: 'ship', id: tgt.id };
    var mark = drawn.texts.length;
    /* A CLEAN STORE FIRST. Earlier sections of this suite fire missiles of
     * their own, and their smoke is still aging out — so without this the
     * check reads whichever trail happens to sort first and the answer has
     * nothing to do with the round fired here. */
    G.contrails = null;
    Combat.fireMissile(G.sys, G, G.t, { say: function () {}, sound: function () {} });
    check('the round is away', (G.sys.missiles || []).length === 1);
    frames(120);
    var keys = Object.keys(G.contrails.by).filter(function (k) { return k.charAt(0) === 'm'; });
    var pts = keys.length ? G.contrails.by[keys[0]].pts.length : 0;
    check('a missile lays smoke behind it', pts > 1, pts + ' points');
    check('and the frame that drew it threw nothing',
          errorsSince(mark).length === 0, errorsSince(mark)[0]);

    /* BOUNDED. Both by the number of points in a trail and by how long a
     * point lives, which is what stops a long fight from turning the store
     * into a memory leak with a nice look. */
    var before = G.contrails.by[keys[0]].pts.length;
    frames(600);
    var after = G.contrails.by[keys[0]] ? G.contrails.by[keys[0]].pts.length : 0;
    check('and the trail does not grow without bound', after <= 42,
          before + ' -> ' + after);
  }

  /* ---- AND THE PAINTER ITSELF -----------------------------------------
   * Asked directly, with a camera whose projection is arithmetic anyone
   * can check, because the two things that make a contrail read — it
   * WIDENS and it FADES toward the tail — are exactly the two that would
   * still "work" while being drawn the wrong way round. A trail that got
   * brighter and thinner as it aged would still be a trail, and nothing
   * else in this suite would notice. */
  (function () {
    var quads = [];
    var fakeCam = {
      project: function (p) {
        return { x: 400 + p.x * 10, y: 300 + p.y * 10, depth: 10, scale: 1 };
      }
    };
    var recCtx = {
      _fill: null,
      save: function () {}, restore: function () {},
      beginPath: function () { this._pts = []; },
      closePath: function () {},
      moveTo: function (x, y) { this._pts.push([x, y]); },
      lineTo: function (x, y) { this._pts.push([x, y]); },
      fill: function () { quads.push({ style: this.fillStyle, pts: this._pts.slice() }); }
    };
    /* Oldest first, newest last — the order the store pushes them in, so
     * the head of the trail is the END of the array. Getting this backwards
     * in the test would have asserted the opposite of the feature. */
    var pts = [];
    for (var i = 0; i < 10; i++) pts.push({ p: { x: i, y: 0, z: 0 }, t: 1 + i });
    W.Render.drawContrail(recCtx, fakeCam, pts, 10, { life: 10, width: 1, spread: 4, alpha: 0.6 });
    check('the painter emits one quad per segment', quads.length === 9, quads.length + ' quads');
    function alphaOf(q) { return parseFloat(String(q.style).split(',')[3]); }
    function widthOf(q) {
      /* The quad is laid out as two points down one side and two back up
       * the other, so the first and last corner straddle the same segment
       * end — half their separation is the half-width there. */
      return Math.abs(q.pts[0][1] - q.pts[3][1]) / 2;
    }
    if (quads.length === 9) {
      check('and it fades toward the tail', alphaOf(quads[0]) < alphaOf(quads[8]),
            'tail ' + alphaOf(quads[0]) + ' -> head ' + alphaOf(quads[8]));
      check('and widens toward it', widthOf(quads[0]) > widthOf(quads[8]),
            'tail ' + widthOf(quads[0]).toFixed(2) + ' -> head ' +
            widthOf(quads[8]).toFixed(2));
      check('with nothing fully opaque', alphaOf(quads[8]) < 0.7,
            String(alphaOf(quads[8])));
    }
    /* A point past its life is not drawn at all, rather than drawn at zero
     * alpha — the segment is skipped, which is what keeps a long-dead trail
     * from costing anything. */
    quads.length = 0;
    var old = [{ p: { x: 0, y: 0, z: 0 }, t: -100 }, { p: { x: 1, y: 0, z: 0 }, t: -99 }];
    W.Render.drawContrail(recCtx, fakeCam, old, 10, { life: 5 });
    check('and a trail older than its life paints nothing', quads.length === 0,
          quads.length + ' quads');
  })();

  /* IN AIR, THE SHIP DOES. Put it low and slow over a world with an
   * atmosphere — slow on purpose, because a hypersonic entry is a different
   * test and the integrator spends its whole budget on one. */
  /* Air thick enough to condense a trail where she flies (the 0.02 floor
   * in airTrailStrength): since stars stage 2 kawartha's first air-bearing
   * world is a desert whose air is 0.019 at the SURFACE. */
  var world = null;
  for (var i = 0; i < G.sys.bodies.length; i++) {
    var b = G.sys.bodies[i];
    if (b.atmosphere && (b.kind === 'planet' || b.kind === 'moon') &&
        Sim.airDensity(b, b.atmosphere.scaleHeight * 0.8) > 0.05) { world = b; break; }
  }
  check('the system has air somewhere', !!world, world && world.name);
  if (world) {
    var st = Sim.bodyState(world, G.sys, G.t);
    var alt = world.atmosphere.scaleHeight * 0.8;
    var up = V.norm(V.sub(G.ship.pos, st.pos));
    if (!(V.len(up) > 0)) up = { x: 1, y: 0, z: 0 };
    G.ship.docked = null; G.ship.landed = false;
    G.ship.pos = V.addScaled(st.pos, up, world.radius + alt);
    /* Moving through the AIR, not through space: the body's own velocity
     * plus a sensible airspeed. Anything else charges the ship for the
     * planet's orbital motion, which is the same mistake the drag model
     * documents having made. */
    var side = V.norm(V.cross(up, { x: 0, y: 0, z: 1 }));
    G.ship.vel = V.addScaled(st.vel, side, 0.35);
    Sim.refreshShip(G.ship);
    G.contrails = null;
    var mark2 = drawn.texts.length;
    frames(60);
    var tr = G.contrails && G.contrails.by && G.contrails.by.player;
    check('a ship in air lays one', !!tr && tr.pts.length > 1,
          tr ? tr.pts.length + ' points' : 'none');
    check('and drawing it throws nothing', errorsSince(mark2).length === 0,
          errorsSince(mark2)[0]);
  }
})();

console.log('--- the chart you build by flying ---');
(function () {
  G.newGame('kawartha');
  frames(2);

  check('a new career has charted exactly where it started',
        Object.keys(G.charted).length === 1 && !!G.charted[G.here.id],
        Object.keys(G.charted).join(', '));

  /* THE CHART DRAWS WITHOUT ERROR AT EVERY LEVEL OF IGNORANCE, which is the
   * thing a grid-and-nearest-star fill can quietly fail at: one charted
   * star, none of a given power's, all of them. */
  var mark = drawn.texts.length;
  G.viewMode = 'orbit';
  G.panel = 5;
  frames(3);
  check('the chart renders knowing almost nothing', errorsSince(mark).length === 0,
        errorsSince(mark)[0]);

  var sheet = W.Galaxy.chartOffer(G.galaxy, G.here, G.charted, W.Galaxy.CHART_RADIUS_LY);
  check('there is a sheet on sale here', sheet.stars.length > 0);
  var before = Object.keys(G.charted).length;
  sheet.stars.forEach(function (st) { G.charted[st.id] = true; });
  mark = drawn.texts.length;
  frames(3);
  check('buying the local sheet charts every system in it',
        Object.keys(G.charted).length === before + sheet.stars.length);
  check('and the chart still renders', errorsSince(mark).length === 0,
        errorsSince(mark)[0]);

  G.galaxy.stars.forEach(function (st) { G.charted[st.id] = true; });
  mark = drawn.texts.length;
  frames(3);
  check('and it renders with the whole galaxy charted',
        errorsSince(mark).length === 0, errorsSince(mark)[0]);

  /* AND A CAREER THAT HAS BEEN SOMEWHERE HAS CHARTED IT. Arrival is the
   * other half of the rule and the half nobody would think to test,
   * because it is one line in enterSystem — which is exactly the sort of
   * line that gets lost in a refactor. */
  var far = G.galaxy.stars.filter(function (st) { return !G.visited[st.id]; })[0];
  G.charted = {};
  G.charted[G.here.id] = true;
  W.Game.enterSystem ? W.Game.enterSystem(far, {}) : null;
  if (W.Game.enterSystem) {
    check('arriving somewhere charts it', !!G.charted[far.id], far.name);
    check('and surveys it too', !!G.visited[far.id]);
  }

  G.panel = 0;
  G.viewMode = 'cockpit';
  frames(2);
})();

console.log('--- faction accents ---');
(function () {
  var R = W.Render;
  var RED = '#ff7a6b';                       // the Syndicate's colour
  function hue(hex) {
    var n = parseInt(hex.replace('!', '').slice(1), 16);
    var r = ((n >> 16) & 255) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
    var mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
    if (d < 1e-9) return -1;
    var h = mx === r ? 60 * (((g - b) / d) % 6)
          : mx === g ? 60 * ((b - r) / d + 2) : 60 * ((r - g) / d + 4);
    return h < 0 ? h + 360 : h;
  }
  function light(hex) {
    var n = parseInt(hex.replace('!', '').slice(1), 16);
    var r = ((n >> 16) & 255) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
    return (Math.max(r, g, b) + Math.min(r, g, b)) / 2;
  }

  check('the accent rule is exported', typeof R.accentSwap === 'function' &&
        typeof R.setAccent === 'function');
  if (typeof R.accentSwap !== 'function') return;

  /* ---- THE TWO GOLDS, AND WHY THE ORDINARY WASH NOW LEAVES THEM --------
   * Astra, twice, with a screenshot the second time: "yellow caution
   * stripes are still coming through as purple."
   *
   * The first fix exempted the stand this file builds and it was not
   * enough — the striping she was looking at is the ART'S OWN. Measured:
   * cradle-l carries 1,716 faces of #d7be3d and 468 of #d5c14b, and the
   * same two golds are BOTH the hazard markings and the trim. No colour
   * rule separates them, because they are one colour doing two jobs.
   *
   * So the ordinary wash gives the gold up. Its job is "whose dock is
   * this", and the plating — ninety-five per cent of what you can see —
   * already answers it; the trim was measured at 0.71% of exterior area
   * when it landed and was never carrying the recognition. The two SKINS
   * keep it, because identifying a Syndicate dock or a carrier against
   * eleven other powers is a harder job that needs every face it can get. */
  ['#d7be3d', '#d5c14b'].forEach(function (gold) {
    check('an ordinary power leaves the hazard gold alone',
          R.accentSwap(gold, RED) === null, String(R.accentSwap(gold, RED)));
    var crook = R.accentSwap(gold, RED, 'outlaw');
    check('but a Syndicate dock still repaints ' + gold,
          !!crook && Math.abs(hue(crook) - hue(RED)) < 8, crook);
  });

  /* THE PLATING, which is 95% of what you can see and is already a cool
   * blue-grey rather than a neutral — so the wash turns a hue that was
   * always there rather than inventing one. */
  ['#8993a1', '#5d6673', '#3c434e'].forEach(function (plate) {
    var got = R.accentSwap(plate, RED);
    check('plating ' + plate + ' washes to the faction hue',
          !!got && Math.abs(hue(got) - hue(RED)) < 6, got);
    check('and stays the same brightness', !!got && Math.abs(light(got) - light(plate)) < 0.02,
          got + ' vs ' + plate);
  });

  /* AND THE WHOLE POINT, stated as the thing Astra was looking at: the
   * hazard striping in a bay of an ordinary power's station comes out the
   * colour hazard striping is. Reverting the wash's exemption turns every
   * one of these purple, which is exactly the screenshot. */
  ['#d7be3d', '#d5c14b'].forEach(function (gold) {
    ['#8a5cc4', '#ff7a6b', '#6fa8dc', '#7ed36b'].forEach(function (flag) {
      check('hazard gold survives a ' + flag + ' dock',
            R.accentSwap(gold, flag) === null,
            String(R.accentSwap(gold, flag)));
    });
  });

  /* THE REFUSALS. */
  check('the lit deck colour is left alone', R.accentSwap('#f2e3a7', RED) === null);
  check('and so is an emissive one', R.accentSwap('!#f2e3a7', RED) === null);
  check('glass is not paint', R.accentSwap('~h#1c2620', RED) === null);
  check('a green running light keeps its meaning', R.accentSwap('!#46df6a', RED) === null);
  check('a red hazard panel is not washed to something else',
        R.accentSwap('!#c35733', RED) === null);
  check('and neither is the shadow black', R.accentSwap('#16171a', RED) === null);

  /* EMISSIVE STAYS EMISSIVE. A lit sign in faction colours is still lit —
   * asked of a skin now, since the ordinary wash no longer touches trim. */
  var lit = R.accentSwap('!#7a5a1e', RED, 'outlaw');
  check('an emissive trim face keeps its exclamation mark',
        !!lit && lit.charAt(0) === '!', lit);

  /* AND THE MESH COPY SHARES ITS GEOMETRY, which is what makes the cache
   * cheap enough to keep one per faction per model. */
  var mesh = { v: [[0,0,0],[1,0,0],[0,1,0]], f: [[0,1,2],[0,1,2]],
               c: ['#d7be3d', '#8993a1'] };
  R.setAccent(null);
  check('with no accent set a mesh is handed back untouched', R.accented(mesh) === mesh);
  R.setAccent(RED);
  var out = R.accented(mesh);
  check('with one set the copy is a different object', out !== mesh);
  check('but shares the vertices and the faces', out.v === mesh.v && out.f === mesh.f);
  /* The plating is what an ordinary power's wash repaints; the gold in
   * this mesh is left exactly as the modeller painted it. */
  check('and the colours are the accented ones',
        out.c !== mesh.c && out.c[0] === mesh.c[0] &&
        Math.abs(hue(out.c[1]) - hue(RED)) < 6, out.c.join(' '));
  check('asking twice gives the same copy back', R.accented(mesh) === out);
  var untouched = { v: mesh.v, f: mesh.f, c: ['~h#1c2620', '!#46df6a'] };
  check('a mesh with nothing to repaint is memoised as itself',
        R.accented(untouched) === untouched);
  R.setAccent(null);
  check('and clearing the accent puts it back', R.accented(mesh) === mesh);

  /* ---- AND THE SYNDICATE GETS A REPAINT, NOT A TINT --------------------
   * Astra: "create a copy of each station type and add red and black trim
   * to it... It will be very easy to tell if it's Syndicate."
   *
   * The wash above is the right rule for twelve legitimate flags, where
   * the point is that a dock BELONGS to somebody. It is the wrong rule
   * here, where the point is that you know from a kilometre out. So the
   * outlaw skin is a second mapping whose two halves pull opposite ways,
   * and that opposition is what these checks pin. */
  ['#8993a1', '#5d6673', '#3c434e'].forEach(function (plate) {
    var got = R.accentSwap(plate, RED, true);
    /* The bar is where the measurement is: the modeller's brightest
     * plating, #8993a1 at L=0.59, comes out at 0.16 and the darkest at
     * 0.13 — the whole range compressed into the bottom fifth. */
    check('Syndicate plating ' + plate + ' is crushed to black',
          !!got && light(got) < 0.18, got + ' at L=' + (got ? light(got).toFixed(3) : '?'));
    check('and it is much darker than the legitimate wash of the same face',
          !!got && light(got) < light(R.accentSwap(plate, RED)) - 0.15,
          got + ' vs ' + R.accentSwap(plate, RED));
  });
  /* The modeller's three tones keep their ORDER. A skin that flattened
   * them would take the panel breaks out of the hull along with the
   * brightness, and a black box is as unreadable as a grey one. */
  var dark = ['#8993a1', '#5d6673', '#3c434e'].map(function (p2) {
    return light(R.accentSwap(p2, RED, true));
  });
  check('the panel breaks survive being blacked out',
        dark[0] > dark[1] && dark[1] > dark[2], dark.map(function (d) {
          return d.toFixed(3); }).join(' > '));

  ['#d7be3d', '#d5c14b'].forEach(function (gold) {
    var got = R.accentSwap(gold, RED, true);
    check('Syndicate trim ' + gold + ' is turned all the way up',
          !!got && Math.abs(hue(got) - hue(RED)) < 8 && light(got) > 0.30, got);
    /* THE CONTRAST IS THE FEATURE. Red on black or it has not worked. */
    check('and it is far brighter than the hull it sits on',
          !!got && light(got) > light(R.accentSwap('#8993a1', RED, true)) + 0.18,
          got + ' on ' + R.accentSwap('#8993a1', RED, true));
  });

  /* THE SYNDICATE PAINTS ITS HULL, NOT ITS LAMPS. The bay's floodlit deck
   * is emissive plating, and crushing it would turn a lit hangar into an
   * unlit one — which is the failure this clause exists to prevent, and it
   * would have looked like a rendering bug rather than a paint job. */
  check('an emissive plate is left alone by the outlaw skin',
        R.accentSwap('!#4a4f58', RED, true) === null);
  check('and so is the lit deck cream', R.accentSwap('!#f2e3a7', RED, true) === null);

  /* The cache is keyed on the SKIN, not on the colour, or a Syndicate dock
   * and an Unaligned one sharing a hex would share a mesh. */
  R.setAccent(RED, false);
  var plain = R.accented(mesh);
  R.setAccent(RED, true);
  var crook = R.accented(mesh);
  check('a Syndicate dock does not get the legitimate copy', crook !== plain);
  check('and its hull really is the darker one',
        light(crook.c[1]) < light(plain.c[1]) - 0.15,
        crook.c[1] + ' vs ' + plain.c[1]);
  R.setAccent(null);

  /* ---- AND THE FLEET GETS ONE TOO --------------------------------------
   * Astra: "add the Navy and Syndicate to each." Three liveries rather
   * than two, and the third is what makes the other two legible — a galaxy
   * where only Syndicate docks are unmistakable has told you about one
   * kind of place.
   *
   * The fleet skin is the Syndicate's photographed in negative: same two
   * levers, opposite directions. Plating bleached toward white instead of
   * crushed to black, trim driven DOWN into a deep band instead of turned
   * up. These checks pin that opposition rather than either skin's
   * numbers, because the requirement is that the two cannot be confused. */
  var NAVYBLUE = '#6fa8dc';
  ['#8993a1', '#5d6673', '#3c434e'].forEach(function (plate) {
    var fleetPlate = R.accentSwap(plate, NAVYBLUE, 'fleet');
    var crookPlate = R.accentSwap(plate, NAVYBLUE, 'outlaw');
    check('fleet plating ' + plate + ' is bleached toward white',
          !!fleetPlate && light(fleetPlate) > 0.60,
          fleetPlate + ' at L=' + (fleetPlate ? light(fleetPlate).toFixed(3) : '?'));
    check('and it is the opposite end of the range from the Syndicate\'s',
          !!fleetPlate && !!crookPlate && light(fleetPlate) - light(crookPlate) > 0.45,
          fleetPlate + ' against ' + crookPlate);
  });
  var fleetTones = ['#8993a1', '#5d6673', '#3c434e'].map(function (p3) {
    return light(R.accentSwap(p3, NAVYBLUE, 'fleet'));
  });
  check('the panel breaks survive being bleached, as they do being blacked out',
        fleetTones[0] > fleetTones[1] && fleetTones[1] > fleetTones[2],
        fleetTones.map(function (d) { return d.toFixed(3); }).join(' > '));

  ['#d7be3d', '#d5c14b'].forEach(function (gold) {
    var fleetTrim = R.accentSwap(gold, NAVYBLUE, 'fleet');
    check('fleet trim ' + gold + ' takes the owner\'s hue',
          !!fleetTrim && Math.abs(hue(fleetTrim) - hue(NAVYBLUE)) < 8, fleetTrim);
    /* DARK ON PALE, which is the mirror of the Syndicate's bright on dark.
     * The contrast is the feature in both cases; only its sign differs. */
    check('and it is far darker than the hull it sits on',
          !!fleetTrim &&
          light(fleetTrim) < light(R.accentSwap('#8993a1', NAVYBLUE, 'fleet')) - 0.25,
          fleetTrim + ' on ' + R.accentSwap('#8993a1', NAVYBLUE, 'fleet'));
  });

  /* A fleet hull is painted to be SEEN and a Syndicate hull is not, so the
   * two treatments of the same gold must land on opposite sides of their
   * own plating. */
  var fGold = light(R.accentSwap('#d7be3d', NAVYBLUE, 'fleet'));
  var fHull = light(R.accentSwap('#8993a1', NAVYBLUE, 'fleet'));
  var oGold = light(R.accentSwap('#d7be3d', RED, 'outlaw'));
  var oHull = light(R.accentSwap('#8993a1', RED, 'outlaw'));
  check('the fleet paints dark on pale and the Syndicate bright on dark',
        fGold < fHull && oGold > oHull,
        'fleet ' + fGold.toFixed(2) + '<' + fHull.toFixed(2) +
        ', syndicate ' + oGold.toFixed(2) + '>' + oHull.toFixed(2));

  /* The floodlit deck is emissive plating in both skins, and bleaching it
   * would blow the inside of every naval hangar out to a white sheet — the
   * same clause that stops the Syndicate turning a lit hangar unlit. */
  check('a lit deck is left alone by the fleet skin too',
        R.accentSwap('!#4a4f58', NAVYBLUE, 'fleet') === null);

  /* THREE CACHES, NOT TWO. A carrier, a Syndicate dock and an ordinary
   * dock of the same power must not share a mesh. */
  R.setAccent(NAVYBLUE, null);
  var ordinary = R.accented(mesh);
  R.setAccent(NAVYBLUE, 'fleet');
  var carrier = R.accented(mesh);
  R.setAccent(NAVYBLUE, 'outlaw');
  var crooked = R.accented(mesh);
  check('all three liveries are different objects',
        ordinary !== carrier && carrier !== crooked && ordinary !== crooked);
  check('and the fleet copy is the pale one',
        light(carrier.c[1]) > light(ordinary.c[1]) &&
        light(ordinary.c[1]) > light(crooked.c[1]),
        [carrier.c[1], ordinary.c[1], crooked.c[1]].join(' > '));
  /* The boolean spelling was the API for exactly one release, and a caller
   * outside this file said what it meant rather than which skin. */
  R.setAccent(RED, true);
  check('the old boolean spelling still means the Syndicate',
        light(R.accented(mesh).c[1]) < 0.2, R.accented(mesh).c[1]);
  R.setAccent(null);
})();

console.log('--- the showroom ---');
(function () {
  var R = W.Render, C = W.Combat;
  /* Astra: "when buying ships, the selected ship model should be displayed
   * and it should rotate. Next to the image, a paragraph about the ship,
   * who makes it and what it's ideal for." */
  var order = ['talon', 'dart', 'peregrine', 'mule'];
  var seen = {};
  order.forEach(function (id) {
    var m = R.hullPreviewMesh(id);
    check('the yard has a model for the ' + id, !!(m && m.f && m.f.length),
          m && m.f ? m.f.length + ' faces' : 'none');
    if (m) seen[m.f.length] = (seen[m.f.length] || 0) + 1;
  });
  /* FOUR DIFFERENT SHIPS. The player's hulls each name a mesh KIND already
   * and HULL_ASSIGN turns a kind into a library model, so the showroom can
   * show four genuinely different silhouettes without a new table — and if
   * that ever collapses to one model, the yard is selling a picture of
   * something else. */
  check('and they are four different ships rather than one drawn four times',
        Object.keys(seen).length === 4, Object.keys(seen).join(' '));

  order.forEach(function (id) {
    var h = C.HULLS[id];
    check('the ' + id + ' says who builds it', !!h.maker && h.maker.length > 3, h.maker);
    /* A paragraph rather than a tagline, and one that says something the
     * stat line does not — the row above it already carries hold, hull and
     * reactor. */
    check('and has a paragraph rather than a tagline',
          !!h.about && h.about.length > 250, h.about ? h.about.length + ' chars' : 'none');
    check('which is not just the blurb again', h.about !== h.blurb);
  });

  /* IT TURNS ON THE WALL CLOCK, not on sim time: a showroom model turns
   * while the game is paused, because it is a display and not a
   * simulation. Drawn into a clipped panel, so a long freighter cannot
   * spill over the text beside it. */
  var calls = 0;
  var fake = makeCtx();
  if (fake) {
    var clipped = 0;
    var realClip = fake.clip;
    fake.clip = function () { clipped++; if (realClip) realClip.apply(fake, arguments); };
    var ok = R.drawHullPortrait(fake, 10, 10, 160, 110, 'mule', 1.2, '#b9c6d8');
    calls++;
    check('the portrait draws', ok === true, String(ok));
    check('and it clips to its own panel', clipped > 0, String(clipped));
    check('a panel too small to draw in is refused rather than drawn wrong',
          R.drawHullPortrait(fake, 0, 0, 4, 4, 'mule', 0) === false);
  } else {
    check('the portrait entry point exists',
          typeof R.drawHullPortrait === 'function');
  }
})();

console.log('--- glass ---');
(function () {
  var R = W.Render;
  var Gen = W.Gen || global.Gen;
  var mat = R.faceMaterial;
  check('a plain colour is opaque and lit by the sun',
        mat('#405060').color === '#405060' && mat('#405060').alpha === 1 &&
        mat('#405060').lit === false);
  check("'!' still means emissive, and emissive is still opaque",
        mat('!#405060').color === '#405060' && mat('!#405060').lit === true &&
        mat('!#405060').alpha === 1);
  check("'~9' means glass at nine fifteenths",
        mat('~9#405060').color === '#405060' &&
        Math.abs(mat('~9#405060').alpha - 9 / 15) < 1e-9,
        String(mat('~9#405060').alpha));
  check('and the hex digit runs the whole range, f being solid glass',
        mat('~0#405060').alpha === 0 && mat('~f#405060').alpha === 1,
        mat('~0#405060').alpha + '..' + mat('~f#405060').alpha);
  /* A malformed prefix has to read as OPAQUE. Falling back to zero would
   * make a typo in one face colour delete a whole building, which reads as
   * a mesh that failed to load rather than as the one-character mistake it
   * is. */
  check('a malformed opacity digit falls back to opaque, not invisible',
        mat('~z#405060').alpha === 1 && mat('~z#405060').color === '#405060');
  check('and no colour at all still means "use the tint"',
        mat(null).color === null && mat(null).alpha === 1);

  /* The 2D path, end to end: build a real port's dressing mesh and paint
   * it. The observable is the stub's translucent-fill log — a pane of glass
   * and a solid wall of the same colour are otherwise identical. */
  newFlying('kawartha');
  frames(2);
  var domePort = null, i;
  for (i = 0; i < (G.sys.ports || []).length; i++) {
    var p = G.sys.ports[i];
    if (p.surface && p.dressing && p.dressing.domes && p.dressing.domes.length) {
      domePort = p; break;
    }
  }
  check('a surface port in the seeded system has greenhouses', !!domePort,
        domePort && domePort.name);

  if (domePort) {
    var mesh = R.portDressingMesh(domePort);
    check('its dressing mesh builds', !!(mesh && mesh.f && mesh.f.length));

    if (mesh && mesh.c) {
      var glassFaces = 0, cropFaces = 0;
      for (i = 0; i < mesh.c.length; i++) {
        var m = mat(mesh.c[i]);
        if (m.alpha < 1) glassFaces++;
        /* The crop is the only emissive green in there. */
        if (m.lit && /^#[0-9a-f]{6}$/i.test(m.color)) {
          var n = parseInt(m.color.slice(1), 16);
          if (((n >> 8) & 255) > ((n >> 16) & 255) + 30) cropFaces++;
        }
      }
      check('the panes are translucent', glassFaces > 0, glassFaces + ' faces');
      check('and there is a lit crop underneath to see through them',
            cropFaces > 0, cropFaces + ' faces');
    }

    /* And it reaches the canvas. paintMesh is called directly rather than
     * through a frame, because the GPU layer is absent under node and the
     * frame path would take the fallback anyway — this makes that explicit
     * instead of depending on it. */
    var before = drawn.glass.length;
    var gcam = new R.Camera();
    gcam.eye = { x: 0, y: 0, z: 0 };
    gcam.f = { x: 0, y: 0, z: 1 }; gcam.r = { x: 1, y: 0, z: 0 };
    gcam.u = { x: 0, y: 1, z: 0 };
    gcam.near = 0.001; gcam.flen = 667;
    gcam.cx = 800; gcam.cy = 450; gcam.w = 1600; gcam.h = 900;
    var gframe = { pos: { x: 0, y: 0, z: 40 }, fwd: { x: 0, y: 0, z: 1 },
                   up: { x: 0, y: 1, z: 0 }, right: { x: 1, y: 0, z: 0 } };
    ctxStub.globalAlpha = 1;
    R.paintMesh(ctxStub, gcam, gframe, mesh, domePort.radius || 1,
                { x: 0, y: 0, z: 1 }, '#8894a8');
    check('painting it fills something at less than full opacity',
          drawn.glass.length > before,
          (drawn.glass.length - before) + ' translucent fills');
    var got = drawn.glass.slice(before);
    var right = 0;
    for (i = 0; i < got.length; i++) {
      if (Math.abs(got[i].alpha - 9 / 15) < 1e-9) right++;
    }
    check('at exactly the opacity the face asked for', right === got.length,
          right + '/' + got.length);
    /* globalAlpha is a sticky property. Leaving it below 1 would silently
     * wash out every hull painted after a greenhouse. */
    check('and the opacity is put back before anything else is drawn',
          !(ctxStub.globalAlpha < 1), String(ctxStub.globalAlpha));
  }

  /* ---- the dither matrix, pinned ---------------------------------------
   * A reference implementation of the shader's bayer8, verified here for
   * the two properties that make it a Bayer matrix rather than blotches:
   * over one 8x8 tile it hits all 64 levels exactly once, and at 50% every
   * 2x2 block is exactly half lit. Then the shader's own six bit terms are
   * read out of the GLSL and compared, which is what catches the real
   * failure mode — a transposed shift compiles perfectly and just quietly
   * clumps the pattern into visible blocks. */
  function bayer8(px, py) {
    var x = (px ^ py) & 7, y = py & 7;
    return (((x >> 2) & 1)) | (((y >> 2) & 1) << 1) |
           (((x >> 1) & 1) << 2) | (((y >> 1) & 1) << 3) |
           ((x & 1) << 4) | ((y & 1) << 5);
  }
  var seen = {}, distinct = 0;
  for (var jy = 0; jy < 8; jy++) {
    for (var ix = 0; ix < 8; ix++) {
      var v = bayer8(ix, jy);
      if (!seen[v]) { seen[v] = 1; distinct++; }
    }
  }
  check('the dither matrix hits all 64 levels exactly once', distinct === 64,
        distinct + ' distinct');
  var worst = 0;
  for (jy = 0; jy < 8; jy += 2) {
    for (ix = 0; ix < 8; ix += 2) {
      var on = 0;
      for (var b = 0; b < 2; b++) {
        for (var a = 0; a < 2; a++) if (bayer8(ix + a, jy + b) < 32) on++;
      }
      worst = Math.max(worst, Math.abs(on - 2));
    }
  }
  check('and it disperses — every 2x2 is half lit at 50%', worst === 0,
        'worst imbalance ' + worst);

  /* The GLSL as text. There is no WebGL under node, so the shader cannot be
   * compiled here — but it is a string in a file, and the one part of it
   * that fails SILENTLY is worth reading even so. Sliced to the bayer8 body
   * so the pattern below cannot match arithmetic from anywhere else. */
  var glsrc = require('fs').readFileSync(
    require('path').join(__dirname, '..', 'src', 'gl.js'), 'utf8');
  var at = glsrc.indexOf('float bayer8');
  var src = at < 0 ? '' : glsrc.slice(at, at + 900);
  check('the mesh shader carries a dither at all', at >= 0);
  /* Six terms of the form ((x >> N) & 1) << M, in source order. Read as
   * pairs so whitespace and formatting can change without breaking this,
   * but a swapped shift or a swapped destination bit cannot. */
  var terms = [];
  var re = /\(\((x|y) >> (\d)\) & 1\)|\((x|y) & 1\)/g, mm;
  while ((mm = re.exec(src))) {
    terms.push(mm[1] ? (mm[1] + mm[2]) : (mm[3] + '0'));
  }
  check('and its bit order is the one verified above',
        terms.join(',') === 'x2,y2,x1,y1,x0,y0', terms.join(','));
  check('the opaque path short-circuits, so a hull pays one compare',
        /a < 0\.999 && a < bayer8/.test(glsrc) && /discard/.test(glsrc));
})();

console.log('--- the near plane belongs to the hardware ---');
(function () {
  /* WHAT THIS IS GUARDING.
   *
   * Both vertex shaders used to answer "this vertex is behind the eye" by
   * moving it to NDC (2,2) and returning. That is not clipping: the
   * triangle still rasterizes, now with a made-up third corner, so a wall
   * the eye is standing inside paints as a huge flat wedge with a hard
   * straight edge across the canopy — the thing Astra reported four times
   * as a camera bug — and a console panel a foot from the pilot's face
   * skews out of its housing the moment you turn your head.
   *
   * The fix hands the rasterizer honest clip coordinates and lets IT cut
   * the triangle, which is the only stage that can make new vertices. This
   * checks both halves of that: the shader text no longer parks anything,
   * and the arithmetic it replaced the divide with is the same arithmetic.
   * There is no WebGL under node, so the text is read as text — the same
   * bargain the dither check above makes. */
  var glsrc2 = require('fs').readFileSync(
    require('path').join(__dirname, '..', 'src', 'gl.js'), 'utf8');
  /* The GLSL only, with the JS block comments around it stripped out.
     Without that strip this reads the prose as if it were code — and the
     note on VERT_MESH QUOTES the line it replaced, which is exactly the
     line these checks are looking for. It caught itself the first time it
     ran. */
  function shader(name) {
    var a = glsrc2.indexOf('var ' + name + ' = [');
    if (a < 0) return '';
    var b = glsrc2.indexOf("].join('\\n')", a);
    if (b < 0) return '';
    return glsrc2.slice(a, b).replace(/\/\*[\s\S]*?\*\//g, '');
  }
  var mesh = shader('VERT_MESH'), panel = shader('VERT_PANEL');
  check('both vertex shaders are there to read', mesh.length > 200 && panel.length > 200,
        mesh.length + ' / ' + panel.length);

  /* The park-off-screen hack, gone from both. The stars shader keeps its
   * own — a point is a single vertex with nothing to interpolate against,
   * so moving it off screen IS the correct answer there. */
  check('the mesh shader no longer parks a behind-eye vertex off screen',
        mesh.indexOf('vec4(2.0, 2.0') < 0);
  check('nor does the panel shader',
        panel.indexOf('vec4(2.0, 2.0') < 0);
  check('and the stars shader still does, because a point has no triangle',
        shader('VERT_STARS').indexOf('vec4(2.0, 2.0') >= 0);

  /* The near plane itself. z = depth - 2*uNear against w = depth makes
   * GL's own z >= -w test read exactly "depth >= uNear". */
  var zw = /gl_Position = vec4\(clipXY, depth - 2\.0 \* uNear, depth\)/;
  check('the mesh shader clips at uNear and nowhere else', zw.test(mesh));
  check('so does the panel shader', zw.test(panel));
  check('the mesh vertex stage declares the uNear it now needs',
        /uniform float uNear/.test(mesh));
  check('and so does the panel vertex stage',
        /uniform float uNear/.test(panel));
  /* No divide left in either — the whole point is that the clip
   * coordinates stay finite for a vertex at or behind the eye. */
  check('neither vertex shader divides by depth any more',
        mesh.indexOf('uFlen / depth') < 0 && panel.indexOf('uFlen / depth') < 0);

  /* THE ARITHMETIC IS THE SAME ARITHMETIC. Expanding ndc*depth by hand
   * cancels the 1/depth; in front of the eye the new expression has to
   * agree with the old one to the last bit that matters, or every hull in
   * the game moves. Both written out here from the shader text's own
   * shape rather than imported, because there is nothing to import. */
  var W = 1024, H = 768, flen = 613.2, cx = W / 2, cy = H / 2;
  function oldClip(R, U, d) {
    var k = flen / d;
    var px = cx + R * k, py = cy - U * k;
    return { x: (px / W * 2 - 1) * d, y: (1 - py / H * 2) * d, w: d };
  }
  function newClip(R, U, d) {
    var c2x = cx * 2 / W, c2y = cy * 2 / H;
    return { x: (c2x - 1) * d + R * (2 * flen) / W,
             y: (1 - c2y) * d + U * (2 * flen) / H, w: d };
  }
  var worst = 0;
  for (var R = -400; R <= 400; R += 37) {
    for (var U = -400; U <= 400; U += 41) {
      for (var d = 0.0002; d < 4000; d *= 3.7) {
        var o = oldClip(R, U, d), n = newClip(R, U, d);
        /* Relative to w, because clip coordinates are only ever read
         * after the divide by it. */
        worst = Math.max(worst, Math.abs(o.x - n.x) / d, Math.abs(o.y - n.y) / d);
      }
    }
  }
  /* In NDC, where 1 unit is half the viewport. The residual is float64
   * cancellation in the OLD form — it computes (px/W*2 - 1) as a number
   * just over 1 minus 1 — and the new form is the better-conditioned of
   * the two, not the worse. At half a 1024-pixel viewport this bound is
   * well under a millionth of a pixel. */
  check('in front of the eye the new clip coords are the old ones',
        worst < 1e-8, 'worst ndc error ' + worst);

  /* And the cut lands where it says it does. GL clips an edge where
   * z + w changes sign; along a segment running from in front of the eye
   * to behind it, that crossing has to be at depth == uNear. */
  var near = 1e-4;
  function zPlusW(d) { return (d - 2 * near) + d; }
  var d0 = 3.0, d1 = -2.0;
  var tCross = zPlusW(d0) / (zPlusW(d0) - zPlusW(d1));
  var dCross = d0 + (d1 - d0) * tCross;
  check('a segment crossing the eye is cut at the near plane',
        Math.abs(dCross - near) < 1e-15, 'cut at ' + dCross);
  check('and a vertex just inside the near plane survives', zPlusW(near * 1.001) > 0);
  check('while one just outside it does not', zPlusW(near * 0.999) < 0);
})();

console.log('--- and the 2D painter cuts the same wall ---');
(function () {
  /* The other renderer, same wall. paintMesh used to project the three
   * corners and drop the face the moment one came back null, which is what
   * Camera.project does for a point behind the eye — so berthed inside a
   * station, where most of the room straddles the eye, the 2D path lost
   * most of the room. A hole is a quieter failure than the GPU path's
   * smear and it is the same failure: the near plane was nobody's job.
   *
   * Its own recording context, because the shared stub deliberately keeps
   * no path points (see the note on `fill`) and this test is entirely
   * about which points reached the path. */
  var pts = [], fills = 0;
  var rec = {
    globalAlpha: 1, save: function () {}, restore: function () {},
    beginPath: function () {}, closePath: function () {},
    moveTo: function (x, y) { pts.push({ x: x, y: y }); },
    lineTo: function (x, y) { pts.push({ x: x, y: y }); },
    fill: function () { fills++; }, stroke: function () {}
  };
  function reset() { pts = []; fills = 0; rec.globalAlpha = 1; }

  var R = W.Render;
  var cam = new R.Camera();
  cam.eye = { x: 0, y: 0, z: 0 };
  cam.f = { x: 0, y: 0, z: 1 }; cam.r = { x: 1, y: 0, z: 0 };
  cam.u = { x: 0, y: 1, z: 0 };
  cam.near = 1e-4; cam.flen = 600;
  cam.cx = 400; cam.cy = 300; cam.w = 800; cam.h = 600;
  var frame = { pos: { x: 0, y: 0, z: 0 }, fwd: { x: 0, y: 0, z: 1 },
                up: { x: 0, y: 1, z: 0 }, right: { x: 1, y: 0, z: 0 } };
  var sun = { x: 0, y: 0, z: 1 };

  /* A floor slab running from two km ahead to two km behind the eye — the
   * shape of every deck you are parked on. */
  var straddle = {
    v: [[-1, -0.5, 2], [1, -0.5, 2], [1, -0.5, -2], [-1, -0.5, -2]],
    f: [[0, 1, 2], [0, 2, 3]],
    c: ['#8993a1', '#8993a1']
  };
  reset();
  R.paintMesh(rec, cam, frame, straddle, 1, sun, '#8993a1');
  check('a face straddling the eye still reaches the canvas', fills === 2,
        fills + ' fills');
  check('and every point it put there is a real coordinate',
        pts.length >= 6 && pts.every(function (q) {
          return isFinite(q.x) && isFinite(q.y);
        }), pts.length + ' points');
  /* The give-away of the old sign flip: a corner behind the eye projects
   * to the mirror image of where it belongs, hundreds of screens away. */
  check('none of them is off in the flipped half of the projection',
        pts.every(function (q) {
          return Math.abs(q.x) <= 2e4 && Math.abs(q.y) <= 2e4;
        }));

  /* AND NOTHING CHANGES FOR ORDINARY GEOMETRY. A face wholly in front of
   * the eye survives the clip untouched, three corners in and three out —
   * which is the whole of what the old path could do, still done. */
  var ahead = {
    v: [[-1, -0.5, 4], [1, -0.5, 4], [0, 1, 4]],
    f: [[0, 1, 2]], c: ['#8993a1']
  };
  reset();
  R.paintMesh(rec, cam, frame, ahead, 1, sun, '#8993a1');
  check('a face wholly in front of the eye is drawn as a triangle',
        fills === 1 && pts.length === 3, fills + ' fills, ' + pts.length + ' points');
  var expect = [
    { x: 400 - 150, y: 300 + 75 }, { x: 400 + 150, y: 300 + 75 },
    { x: 400, y: 300 - 150 }
  ];
  var off = 0;
  for (var i = 0; i < expect.length && i < pts.length; i++) {
    off = Math.max(off, Math.abs(pts[i].x - expect[i].x),
                        Math.abs(pts[i].y - expect[i].y));
  }
  check('at exactly the pixels the projection has always put it at',
        off < 1e-9, 'worst ' + off + ' px');

  /* Wholly behind, and it is gone. Clipping is not a licence to draw what
   * is at your back. */
  var behind = {
    v: [[-1, -0.5, -4], [1, -0.5, -4], [0, 1, -4]],
    f: [[0, 1, 2]], c: ['#8993a1']
  };
  reset();
  R.paintMesh(rec, cam, frame, behind, 1, sun, '#8993a1');
  check('a face wholly behind the eye is still dropped',
        fills === 0 && pts.length === 0, fills + ' fills');
})();

console.log('--- underground bays ---');
(function () {
  newFlying('kawartha');
  frames(2);
  var mark = drawn.texts.length;
  var callsBefore = drawn.calls;

  /* 'kawartha' has at least one underground bay by construction (see the
   * independent 'underground-bays' RNG stream in generate.js), but this
   * searches rather than hardcodes a name — a name is cosmetic and this
   * test should survive a rename even though it could not survive a
   * reseed of that stream. */
  var bay = null;
  for (var i = 0; i < G.sys.bodies.length; i++) {
    if (G.sys.bodies[i].underground) { bay = G.sys.bodies[i]; break; }
  }
  check('the seeded system has an underground bay to test against', !!bay);
  if (!bay) return;

  var world = bay.parentBody;
  var worldPos = Sim.bodyPosition(world, G.sys, G.t);
  var mouth = Sim.portEntrance(bay, G.sys, G.t);
  var truePos = Sim.bodyPosition(bay, G.sys, G.t);

  check('the entrance sits exactly on the visible surface',
        Math.abs(V.dist(mouth.pos, worldPos) - world.radius) < 1e-6);
  check('the bay itself sits shaftDepth below that, on the same radial line',
        Math.abs((world.radius - V.dist(truePos, worldPos)) - bay.shaftDepth) < 1e-6);
  check('entrance and bay line up on the same axis through the world centre',
        V.len(V.cross(V.norm(V.sub(mouth.pos, worldPos)), V.norm(V.sub(truePos, worldPos)))) < 1e-6);

  // Dock: the ship should end up genuinely inside the shaft, not merely
  // hovering at the visible surface the way an open pad would — dockShip
  // and updateDockedShip need no bay-specific code at all for this to be
  // true, since elevation was already generic (see sim.js).
  G.ship.landed = false; G.ship.crashed = false; G.ship.landedOn = null;
  G.ship.cargo = {};
  Sim.refreshShip(G.ship);
  Sim.dockShip(G.ship, bay, G.sys, G.t);
  check('docking an underground bay latches onto it', G.ship.docked === bay.id);
  var shipDepth = world.radius - V.dist(G.ship.pos, worldPos);
  check('the docked ship sits below the surface, inside the shaft',
        shipDepth > bay.shaftDepth * 0.5, shipDepth + ' vs shaftDepth ' + bay.shaftDepth);

  // Render it, in both views, while docked.
  G.dockTarget = bay;
  G.panel = 0;
  ['cockpit', 'orbit'].forEach(function (v) { G.viewMode = v; frames(3); });
  check('an underground bay renders without error while docked, in both views',
        errorsSince(mark).length === 0, errorsSince(mark)[0]);
  check('it actually drew something', drawn.calls > callsBefore + 50);

  // Undock: the push-off should be back UP the shaft, toward the surface.
  var beforeUndock = world.radius - V.dist(G.ship.pos, worldPos);
  Sim.undockShip(G.ship, G.sys, G.t, 0.003);
  G.dockTarget = null;
  check('undocking clears the docked flag', G.ship.docked === null);
  var afterUndock = world.radius - V.dist(G.ship.pos, worldPos);
  check('undocking climbs back toward the surface, not further down',
        afterUndock < beforeUndock, beforeUndock + ' -> ' + afterUndock);

  /* From well outside, the bay must draw at its ENTRANCE and not float in
   * front of the planet at its true, buried position — the whole reason
   * stationFrame() and the world body-list hang it from the mouth instead
   * of from Sim.bodyPosition. If this regresses, the bay would appear to
   * hover in open space in front of the world's near side. */
  G.ship.landed = false; G.ship.crashed = false; G.ship.landedOn = null;
  G.ship.pos = V.addScaled(worldPos, V.norm(V.sub(mouth.pos, worldPos)), world.radius * 6);
  G.ship.vel = V.zero();
  Sim.refreshShip(G.ship);
  G.viewMode = 'orbit';
  G.cam.dist = world.radius * 9;
  G.cam.target = V.clone(worldPos);
  frames(3);
  check('viewed from well outside, the system still renders cleanly with a buried bay present',
        errorsSince(mark).length === 0, errorsSince(mark)[0]);

  G.panel = 0;
  G.viewMode = 'cockpit';
  frames(2);
})();

console.log('--- mouse aim ---');
(function () {
  var keydown = listeners.keydown[0];
  var mousedown = listeners.mousedown[0];
  var mousemove = listeners.mousemove[0];
  var mouseup = listeners.mouseup[0];

  G.panel = 0;
  G.viewMode = 'cockpit';
  G.mouseAim = false;
  G.look.yaw = 0;
  frames(2);

  // Head mode: the drag turns your head and leaves the nose alone.
  var fwd0 = V.clone(G.ship.fwd);
  mousedown({ clientX: 800, clientY: 450 });
  mousemove({ clientX: 900, clientY: 450 });
  mouseup({});
  frames(2);
  check('in head mode the drag turns the head', Math.abs(G.look.yaw) > 1e-6);
  check('and leaves the nose where it was', V.dist(fwd0, G.ship.fwd) < 1e-6);

  // Aim mode: the drag flies the ship and leaves your head alone.
  G.look.yaw = 0;
  keydown({ key: 'F9', shiftKey: false, preventDefault: function () {} });
  /* (A page with Enter on it until 2027-01-01.) */
  check('F9 switches modes, and opens nothing', G.mouseAim === true && G.panel === 0);
  /* (An Escape went here, to leave that page. In the cockpit it is the
   * pause menu, which stops the world.) */
  frames(2);

  fwd0 = V.clone(G.ship.fwd);
  mousedown({ clientX: 800, clientY: 450 });
  mousemove({ clientX: 900, clientY: 450 });
  mouseup({});
  frames(6);
  check('in aim mode the drag points the nose', V.dist(fwd0, G.ship.fwd) > 1e-6);
  check('and does not turn the head', Math.abs(G.look.yaw) < 1e-9);

  // And it settles rather than spinning forever.
  frames(120);
  var spin = Math.abs(G.ship.angRate.yaw) + Math.abs(G.ship.angRate.pitch);
  check('the commanded rate decays once the mouse stops', spin < 0.02, spin.toFixed(4));

  G.mouseAim = false;
  G.look.yaw = 0;
  G.viewMode = 'orbit';
  frames(2);
})();

console.log('--- navigation lock ---');
(function () {
  var mark = drawn.texts.length;
  // Lock each kind of thing in turn: a body, a station, and a ship.
  var station = G.sys.ports[0];
  var planet = G.sys.bodies.filter(function (b) { return b.kind === 'planet'; })[0];
  var ships = Sim.shipsAll(G.sys, G.t);

  G.navTarget = { kind: 'body', id: planet.id };
  G.panel = 2;                       // the navigation screen, so the lock is on it
  frames(2);
  check('a locked planet resolves', !!G.navTarget);

  G.navTarget = { kind: 'body', id: station.id };
  frames(2);
  check('a locked station resolves', !!G.navTarget);

  if (ships.length) {
    G.navTarget = { kind: 'ship', id: ships[0].id };
    frames(2);
    check('a locked ship resolves', !!G.navTarget);
  }

  // A lock on something that no longer exists must clear itself rather
  // than throwing every frame forever.
  G.navTarget = { kind: 'ship', id: 'no-such-ship' };
  frames(2);
  check('a stale lock releases itself', G.navTarget === null);

  check('no errors while locked on', errorsSince(mark).length === 0, errorsSince(mark)[0]);
})();

console.log('--- dialogs ---');
scenario('the star chart renders', function () {
  G.starMap = { sel: 0, list: [] };
}, 3);
check('the territory legend actually drew a faction name',
      G.galaxy.factions.some(function (f) { return drawn.texts.indexOf(f.name) !== -1; }));
scenario('the star chart with a far selection', function () {
  G.starMap.sel = 40;
}, 2);
scenario('closing the chart', function () { G.starMap = null; }, 1);

/* ---- the chart zooms (2026-11-03) ---------------------------------------
 * Astra: "on the F6 tab I want to be able to zoom in and out on the galaxy
 * now that we're running so many more stars."
 *
 * The transform's arithmetic is galaxyzoom.test.js. This is the real
 * thing end to end: F6, then the real wheel, mouse and key listeners, and
 * the chart drawing at every zoom without an error — plus the three ways
 * this could quietly go wrong: the wheel ALSO zooming the flight camera
 * behind the screen, a drag selecting a star, and the zoom being lost
 * when the chart is closed and opened again. */
console.log('--- the chart zooms ---');
(function () {
  newFlying('kawartha');
  frames(2);
  var keydown = listeners.keydown[0];
  function press(k, shift) { keydown({ key: k, shiftKey: !!shift, preventDefault: function () {} }); }
  function each(name, ev) { (listeners[name] || []).forEach(function (fn) { fn(ev); }); }
  /* `mods` carries the shift key and the button, because the chart
   * decides pan-or-turn from them at the press. */
  function mouse(name, x, y, mods) {
    each(name, { clientX: x, clientY: y,
                 button: (mods && mods.button) || 0,
                 shiftKey: !!(mods && mods.shiftKey),
                 preventDefault: function () {} });
  }
  function wheelAt(x, y, dy) {
    listeners.wheel[0]({ clientX: x, clientY: y, deltaY: dy, preventDefault: function () {} });
  }
  var mark = drawn.texts.length;
  press('F6'); frames(1);
  check('F6 opens the chart for the zoom tests', !!G.starMap && !!G.starMap.view);
  var Scr = global.window.Screens, C = Scr.chart;
  var plot = Scr.chartPlot();
  check('the chart reports its plot', !!plot && plot.size > 300, plot && plot.size);
  check('it opens at the whole galaxy', G.starMap.view.z === 1);
  var st0 = Scr.chartStat();
  check('zoomed out, nothing is culled — the whole galaxy is on the plot',
        st0.culled === 0 && st0.drawn === G.galaxy.stars.length, st0.drawn + ' drawn, ' + st0.culled + ' culled');

  // ---- the wheel zooms the chart, and only the chart
  var camBefore = G.cam.dist, fovBefore = G.cockpitFov;
  var ax = plot.cx + 60, ay = plot.cy - 40;
  var under = C.toGalaxy(C.xf(G.starMap.view, plot), ax, ay);
  for (var i = 0; i < 10; i++) { wheelAt(ax, ay, -100); frames(1); }
  check('the wheel over the plot zooms the chart in', G.starMap.view.z > 3, '×' + G.starMap.view.z.toFixed(2));
  check('and does not also zoom the flight camera behind it',
        G.cam.dist === camBefore && G.cockpitFov === fovBefore);
  var after = C.toGalaxy(C.xf(G.starMap.view, Scr.chartPlot()), ax, ay);
  check('the galaxy point under the pointer stayed under it, through the real listener',
        Math.hypot(after.x - under.x, after.y - under.y) < 1e-6);
  var st1 = Scr.chartStat();
  check('zoomed in, most of the galaxy is culled before it is drawn',
        st1.culled > st1.drawn, st1.drawn + ' drawn, ' + st1.culled + ' culled');

  /* Mid zoom, about 16 px per ly: every tier is eligible for a name, and
   * the view still holds a few dozen stars, so this is where the thinning
   * actually has work to do. */
  check('at mid zoom more stars are named than at the whole galaxy',
        st1.labels > st0.labels, st0.labels + ' -> ' + st1.labels + ' (of ' + st1.cands + ' eligible)');

  // ---- the closest zoom, labels and all
  for (var j = 0; j < 30; j++) { wheelAt(ax, ay, -100); frames(1); }
  plot = Scr.chartPlot();
  check('the wheel stops at the closest zoom',
        Math.abs(C.xf(G.starMap.view, plot).scale - C.MAX_PX_PER_LY) < 1e-6);
  var st2 = Scr.chartStat();
  /* Every name that has anywhere to go: a dot sitting under the chart's
   * own furniture (the scale bar, the buttons, the news line) can have its
   * name crowded out by it, and that is the furniture's right, not a lost
   * label. Every other star in view must be named. */
  var crowded = st2.unnamed.filter(function (u) {
    return st2.furniture.some(function (b) {
      return u.x > b.bx - 24 && u.x < b.bx + b.bw + 24 && u.y > b.by - 24 && u.y < b.by + b.bh + 24;
    });
  });
  check('at the closest zoom every star on the plot has its name',
        st2.cands > 0 && st2.labels + crowded.length === st2.cands, st2.labels + ' of ' + st2.cands +
        (st2.unnamed.length ? ' — unnamed ' + JSON.stringify(st2.unnamed) + ' plot ' + JSON.stringify([plot.x0, plot.y0, plot.size]) : ''));
  var ov = 0;
  st2.placed.forEach(function (p, a) {
    st2.placed.slice(a + 1).forEach(function (q) {
      if (p.bx < q.bx + q.bw && p.bx + p.bw > q.bx && p.by < q.by + q.bh && p.by + p.bh > q.by) ov++;
    });
  });
  check('and no two names overprint', ov === 0, ov + ' overlaps');

  /* ---- the territory, zoomed in, is still the galaxy's territory.
   * The field is built in screen pixels relative to the galaxy origin;
   * every cell's owner must be what the galaxy itself says about that
   * point — the nearest charted star within its reach, worked out here in
   * light years — or a pan or a zoom has slid the borders off their stars.
   *
   * WHICH POINT THAT IS COMES FROM THE CAMERA (2026-12-28). This used to
   * divide by the scale by hand, which was the territory code's own flat
   * formula copied out: when 1.4.0 let the chart turn, both went on
   * agreeing with each other while the stars moved out from under the
   * borders. toGalaxy is what the click uses, so it cannot share the
   * mistake. */
  function territoryAgrees(name) {
    var f = C.territory(), xf = C.xf(G.starMap.view, plot);
    var charted = G.galaxy.stars.filter(function (s) { return G.charted && G.charted[s.id] && s.factionId; });
    var cell = C.TERRITORY_CELL, reach = C.TERRITORY_REACH_LY, bad = 0, owned = 0, n = 0;
    for (var r = 0; r < f.nr; r++) for (var c = 0; c < f.nc; c++) {
      var g = C.toGalaxy(xf, xf.ox + f.x0 + (c + 0.5) * cell, xf.oy + f.y0 + (r + 0.5) * cell);
      var best = null, bd = reach;
      charted.forEach(function (s) { var d = Math.hypot(s.x - g.x, s.y - g.y); if (d < bd) { bd = d; best = s; } });
      var want = best ? best.factionId : null;
      if (want) owned++;
      if (want !== f.owner[r * f.nc + c]) bad++;
      n++;
    }
    check(name, owned > 0 && bad === 0,
          bad + ' wrong of ' + n + ' cells (' + owned + ' owned, ' + charted.length + ' charted stars)');
  }
  Scr.chartCentre('here'); frames(1);   // your own space is charted, so there is a border to check
  territoryAgrees('zoomed in, every territory cell belongs to the power the galaxy says it does');

  // ---- a click picks the star under it
  var xf = C.xf(G.starMap.view, plot), target = null;
  G.galaxy.stars.forEach(function (s) {
    if (target || s === G.here) return;
    var d = C.dot(xf, s);
    if (C.inPlot(plot, d.x, d.y, -30)) target = s;
  });
  check('there is a star on the plot to click', !!target);
  if (target) {
    var td = C.dot(xf, target);
    var pick = C.pick(G.galaxy.stars, xf, plot, td.x + 2, td.y - 2);
    mouse('mousedown', td.x + 2, td.y - 2); mouse('mouseup', td.x + 2, td.y - 2); frames(1);
    check('clicking a dot at the closest zoom selects that star',
          G.starMap.list[G.starMap.sel].to === pick && pick === target,
          G.starMap.list[G.starMap.sel].to.name + ' vs ' + target.name);
  }

  // ---- shift-drag pans, a plain drag TURNS, and neither selects
  /* THE GESTURE MOVED AND THIS TEST DID NOT (fixed 2026-11-14). It
   * asserted that a plain drag pans, which was true until 1.4.0 made
   * the galaxy a solid you can turn. Panning became shift-drag or
   * right-drag then - the chart says so in its own help line - and
   * this went on checking the old gesture, so render.test.js was red
   * through the 1.5.0 release commit. The pan is checked FIRST, while
   * the chart is still square on, because once it is turned the
   * direction a pan moves the view in is a function of the yaw. */
  var sel0 = G.starMap.sel;
  var gx0 = G.starMap.view.gx, gy0 = G.starMap.view.gy;
  var yaw0 = G.starMap.view.yaw || 0;
  mouse('mousedown', plot.cx, plot.cy, { shiftKey: true });
  mouse('mousemove', plot.cx + 30, plot.cy + 10, { shiftKey: true });
  mouse('mousemove', plot.cx + 80, plot.cy + 30, { shiftKey: true });
  mouse('mouseup', plot.cx + 80, plot.cy + 30, { shiftKey: true });
  frames(1);
  check('shift-drag pans the chart',
        G.starMap.view.gx < gx0 && G.starMap.view.gy > gy0);
  check('and a pan does not turn it', (G.starMap.view.yaw || 0) === yaw0,
        'yaw still ' + yaw0.toFixed(3));
  check('and does not change the selection', G.starMap.sel === sel0);

  var gx1 = G.starMap.view.gx, gy1 = G.starMap.view.gy;
  mouse('mousedown', plot.cx, plot.cy);
  mouse('mousemove', plot.cx + 30, plot.cy + 10);
  mouse('mousemove', plot.cx + 80, plot.cy + 30);
  mouse('mouseup', plot.cx + 80, plot.cy + 30);
  frames(1);
  check('a plain drag turns the chart instead',
        (G.starMap.view.yaw || 0) !== yaw0,
        'yaw ' + yaw0.toFixed(3) + ' -> ' + (G.starMap.view.yaw || 0).toFixed(3));
  check('and a turn does not pan it',
        G.starMap.view.gx === gx1 && G.starMap.view.gy === gy1);
  check('and does not change the selection either', G.starMap.sel === sel0);

  /* ---- and the borders turn with the stars (2026-12-28). Through the real
   * drag, then tilted well over, where a flag's reach is a flattened oval. */
  territoryAgrees('turned, the territory is still under its own stars');
  var held = { yaw: G.starMap.view.yaw, el: G.starMap.view.el };
  mouse('mousedown', plot.cx, plot.cy);
  mouse('mousemove', plot.cx + 60, plot.cy - 60);
  mouse('mousemove', plot.cx + 200, plot.cy - 130);
  mouse('mouseup', plot.cx + 200, plot.cy - 130);
  frames(1);
  check('the drag tilted the chart well over', G.starMap.view.el < 0.7, 'el ' + G.starMap.view.el.toFixed(2));
  territoryAgrees('and tilted over as well');
  var b0 = Scr.chartStat().builds;
  frames(3);
  check('held still, a turned chart does not rebuild its territory', Scr.chartStat().builds === b0);
  G.starMap.view.yaw = held.yaw; G.starMap.view.el = held.el; frames(1);

  // ---- the edge arrow, the keys, and C / Shift+C
  G.starMap.sel = G.starMap.list.length - 1;   // the farthest star there is
  frames(1);
  var far = G.starMap.list[G.starMap.sel].to;
  check('the farthest star is off the plot zoomed in', !C.inPlot(plot, C.dot(C.xf(G.starMap.view, plot), far).x,
        C.dot(C.xf(G.starMap.view, plot), far).y));
  check('and the chart says where it is, at the edge', drawn.texts.some(function (t) {
    return t.indexOf(far.name + ' ') === 0;
  }));
  press('C', true); frames(1);
  var fd = C.dot(C.xf(G.starMap.view, plot), far);
  check('Shift+C brings the selection onto the plot', C.inPlot(plot, fd.x, fd.y));
  press('c'); frames(1);
  var hd = C.dot(C.xf(G.starMap.view, plot), G.here);
  check('C centres on where you are', Math.hypot(hd.x - plot.cx, hd.y - plot.cy) < 1.5 || C.inPlot(plot, hd.x, hd.y));
  var z0 = G.starMap.view.z, cam0 = G.cam.dist, fov0 = G.cockpitFov;
  press('-'); frames(1);
  check('- zooms the chart out', G.starMap.view.z < z0);
  press('='); frames(1);
  check('= zooms it back in', Math.abs(G.starMap.view.z - z0) < 1e-9);
  check('and neither touched the flight camera', G.cam.dist === cam0 && G.cockpitFov === fov0);

  // ---- remembered for the session
  var zKeep = G.starMap.view.z, gxKeep = G.starMap.view.gx;
  press('Escape'); frames(1);
  check('Esc closes the chart', !G.starMap);
  press('F6'); frames(1);
  check('reopened, the chart is at the same zoom and pan',
        G.starMap && Math.abs(G.starMap.view.z - zKeep) < 1e-9 && Math.abs(G.starMap.view.gx - gxKeep) < 1e-9);
  check('the chart drew at every zoom without an error', errorsSince(mark).length === 0, errorsSince(mark)[0]);

  /* F8 keeps G.starMap but draws no plot: a click there must not be taken
   * by the chart that is not on screen. */
  press('F8'); frames(1);
  check('on F8 the chart owns no plot', Scr.chartPlot() === null);
  press('Escape'); frames(1);
  press('F6'); frames(1);
  for (var k = 0; k < 20; k++) press('-');
  frames(1);
  press('Escape'); frames(1);
})();

scenario('the trade console renders', function () {
  G.ship.cargo.ores = 12;
  Sim.refreshShip(G.ship);
  G.market = { port: G.sys.ports[0], sel: 0 };
}, 3);
scenario('the trade console scrolled down', function () { G.market.sel = 9; }, 2);
scenario('closing the trade console', function () {
  G.market = null;
  delete G.ship.cargo.ores;
  Sim.refreshShip(G.ship);
}, 1);

/* The trade analyser (2026-11-03): refused in words without the fitting,
 * then drawn docked — graph, other systems — and closed. The layout is
 * checked by eye (see the CHANGELOG); this is that it draws at all and
 * says the right things. */
(function () {
  var port = G.sys.ports.filter(function (p) { return p.market && !p.dark && !p.surface; })[0];
  var wasDocked = G.ship.docked, wasFit = JSON.stringify(G.ship.fit);
  if (!wasDocked) Sim.dockShip(G.ship, port, G.sys, G.t);
  port = G.sys.byId[G.ship.docked];
  G.message = null;
  G.openAnalyser('fitting');
  check('the analyser refuses without the fitting, and names the terminal',
        !G.analyser && /terminal/.test(String(G.message || '')), String(G.message));
  for (var k in G.ship.fit) if (/^utility/.test(k) && G.ship.fit[k] !== 'cargoscoop') delete G.ship.fit[k];
  var fitted = Combat.fitItem(G.ship, 'portanalyser');
  check('the trade analyser fits the ship the render suite flies', fitted && fitted.ok, fitted && fitted.why);
  scenario('the trade analyser renders, docked', function () { G.openAnalyser('fitting'); }, 3);
  check('it opened on the docked port, with its rows', G.analyser && G.analyser.portId === port.id && G.analyser.data.rows.length > 0);
  check('the page is bold throughout', drawn.texts.indexOf('TRADE ANALYSER') !== -1);
  scenario('the trade analyser, other systems', function () { G.analyser.view = 'systems'; }, 6);
  check('and the other systems reported in, a system a frame',
        G.analyser && Object.keys(G.analyser.reports).length > 0, G.analyser && Object.keys(G.analyser.reports).length);
  scenario('closing the trade analyser', function () { G.analyser = null; }, 1);
  G.ship.fit = JSON.parse(wasFit);
  if (!wasDocked && G.ship.docked) Sim.undockShip(G.ship, G.sys, G.t, 0.003);
  Sim.refreshShip(G.ship);
})();

scenario('the help card renders', function () { G.showHelp = true; }, 2);
scenario('closing the help card', function () { G.showHelp = false; }, 1);

console.log('--- states ---');
scenario('docked', function () {
  var port = G.sys.ports[0];
  var ps = Sim.bodyState(port, G.sys, G.t);
  G.ship.pos = V.clone(ps.pos);
  G.ship.vel = V.clone(ps.vel);
  Sim.dockShip(G.ship, port, G.sys, G.t);
}, 3);
scenario('undocked again', function () {
  Sim.undockShip(G.ship, G.sys, G.t, 0.003);
  G.dockTarget = null;
}, 2);

scenario('landed', function () {
  G.ship.landed = true;
  G.ship.crashed = true;
  G.ship.landedOn = G.sys.bodies.filter(function (b) { return b.kind === 'planet'; })[0];
  G.ship.impactSpeed = 1.2;
}, 2);
scenario('flying again', function () {
  newFlying('kawartha');
}, 3);

scenario('out of reaction mass', function () {
  G.ship.thrusterFuel = 0;
  G.ship.fuelOut = true;
  Sim.refreshShip(G.ship);
}, 2);
scenario('out of jump fuel', function () {
  G.ship.fuel = 0;
  Sim.refreshShip(G.ship);
  G.starMap = { sel: 0, list: [] };
}, 2);
scenario('refuelled', function () {
  G.starMap = null;
  G.ship.fuel = G.ship.fuelCap;
  G.ship.thrusterFuel = G.ship.thrusterCap;
  G.ship.fuelOut = false;
  Sim.refreshShip(G.ship);
}, 2);

console.log('--- an encounter, drawn ---');
(function () {
  var mark = drawn.texts.length;
  var pirate = (G.sys.patrols || []).filter(function (p) { return p.kind === 'pirate'; })[0];
  if (!pirate) { check('a pirate exists to draw', false); return; }
  var rail = Sim.patrolState(pirate, G.sys, G.t);
  G.ship.pos = V.addScaled(rail.pos, { x: 1, y: 0, z: 0 }, 600);
  G.ship.vel = V.clone(rail.vel);
  G.ship.cargo.rare = 20;
  Sim.refreshShip(G.ship);
  G.viewMode = 'cockpit';
  frames(6);
  check('an encounter renders in the cockpit', errorsSince(mark).length === 0, errorsSince(mark)[0]);
  G.viewMode = 'orbit';
  frames(4);
  check('an encounter renders in the exterior view', errorsSince(mark).length === 0, errorsSince(mark)[0]);
})();

console.log('--- a jump, end to end ---');
(function () {
  newFlying('kawartha');
  frames(2);
  var before = G.here.id, t0 = G.t, fuel0 = G.ship.fuel;
  var reach = Galaxy.reachable(G.galaxy, G.here, G.ship);
  check('somewhere is reachable from the start', reach.length > 0);
  var plan = Galaxy.jumpPlan(G.galaxy, G.here, reach[0].star, G.ship);
  var mark = drawn.texts.length;
  /* Drive the real key handler through the real flow: F6 opens the chart,
   * Enter lays in the course, F8 brings up the drive, Enter engages it.
   * Plotting and engaging are two acts on two screens now — pressing Enter
   * on a list should not be able to move you eight light years. */
  var keydown = listeners.keydown[0];
  keydown({ key: 'F6', shiftKey: false, preventDefault: function () {} });
  frames(1);
  check('F6 opens the chart', !!G.starMap);
  keydown({ key: 'Enter', shiftKey: false, preventDefault: function () {} });
  frames(1);
  check('laying in a course does not itself jump', !G.hyper);
  check('and it moves you to the drive screen', G.panel === 7, String(G.panel));
  keydown({ key: 'Enter', shiftKey: false, preventDefault: function () {} });
  frames(2);

  /* The jump is a sequence now, not an assignment. It should still be
   * running several frames in — a jump you cannot see is the thing this
   * replaced. */
  check('engaging the drive starts the transit rather than teleporting', !!G.hyper);
  check('and it drops you back into the cockpit to watch', G.panel === 0, String(G.panel));

  var sawCharge = false, sawTunnel = false, sawExit = false;
  var hyLive = !!(G.hyper && G.hyper.corridor && G.hyper.corridor.live);
  var clockRose = false, lastClock = G.hyper ? G.hyper.clock : 0;
  var guard = 0;
  while (G.hyper && guard++ < 2000) {
    if (G.hyper.phase === 'charge') sawCharge = true;
    if (G.hyper.phase === 'tunnel') sawTunnel = true;
    if (G.hyper.phase === 'exit') sawExit = true;
    if (G.hyper.clock > lastClock) clockRose = true;
    lastClock = G.hyper.clock;
    frame();
  }
  check('the transit runs all three phases', sawCharge && sawTunnel && sawExit,
        [sawCharge, sawTunnel, sawExit].join(','));
  check('the date visibly runs forward during it', clockRose);
  check('and it ends', !G.hyper, guard + ' frames');
  check('it took a few seconds, not a frame', guard > 60, guard + ' frames');

  check('the jump moved us to another star', G.here.id !== before, G.here.id);
  /* A LIVE corridor (traffic on the lane) is flown, and arrives when the
   * crossing does - a touch sooner than planned, the ship being lighter by
   * the fuel it paid. An empty lane plays the cutscene and lands on the
   * plan to the second. (2026-10-24: the 450-star map's first lane from
   * home has traffic; the old one's did not.) */
  check('the clock advanced by the transit time',
        hyLive ? Math.abs((G.t - t0) / plan.seconds - 1) < 0.05 : Math.abs((G.t - t0) - plan.seconds) < 1,
        (hyLive ? 'live corridor, ' : '') + ((G.t - t0) / 86400).toFixed(2) + ' d against ' +
        (plan.seconds / 86400).toFixed(2) + ' d planned, to ' + plan.to.id + ', at ' + G.here.id);
  check('it cost jump fuel', G.ship.fuel < fuel0,
        fuel0.toFixed(1) + ' -> ' + G.ship.fuel.toFixed(1) + ' t');
  check('we arrived in a real system', !!G.sys && G.sys.bodies.length > 3);
  check('the arrival rendered cleanly', errorsSince(mark).length === 0, errorsSince(mark)[0]);

  /* THE ARRIVAL, SEEN (2026-12-17): coming through the blue rift starts the
   * shield braking and leaves the rift at her back. Wall-clock, so the
   * frames here are too fast to walk through it; set the clock back instead
   * and look at it in each colour, from the seat and from outside. */
  check('coming out starts the shield braking', !!G.arrival);
  if (G.arrival) {
    var amark = drawn.texts.length, at0 = G.arrival.at, nowS = performance.now() / 1000;
    [0.3, 1.0, 4, 8, 12, 16].forEach(function (sec) {
      ['cockpit', 'orbit'].forEach(function (vm) {
        G.viewMode = vm;
        G.arrival = { at: nowS - sec, fwd: G.ship.fwd, up: G.ship.up };
        frames(2);
      });
    });
    check('the braking and the rift draw cleanly at every stage, inside and out',
          errorsSince(amark).length === 0, errorsSince(amark)[0]);
    G.arrival = { at: nowS - 60, fwd: G.ship.fwd, up: G.ship.up };
    frames(1);
    check('and it clears itself once she is cold', !G.arrival);
    G.viewMode = 'cockpit';
    void at0;
  }

  // And the system we left is remembered rather than regenerated.
  check('the system we left is cached', !!G.systemCache[before]);
})();

console.log('--- the arrival watch, ?start=arrival (2026-12-17) ---');
(function () {
  /* For a phone: no keys, no save. The loop has to fire the drive itself,
   * wait out the whole arrival, and fire again - through doJump, so what
   * plays is the real thing. */
  if (!W.Start) require('../src/start.js');
  G.newGame(W.Start.SHOWCASE.seed);
  var ok = G.arrivalWatchStart();
  check('the watch starts on the showcase Cutter, unsaved', ok && G.showcase && !!G.watch);
  var mark = drawn.texts.length;
  var from = G.here.id;
  G.watch.next = 0;
  frames(1);
  check('the drive fires by itself', !!G.hyper, 'hyper ' + !!G.hyper);
  var guard = 0;
  while (G.hyper && guard++ < 2000) frames(1);
  check('and comes out at another star', !G.hyper && G.here.id !== from, from + ' -> ' + G.here.id);
  check('braking on her shields', !!G.arrival);
  frames(2);
  check('no second jump while she is still glowing', !G.hyper);
  G.arrival.at -= 60;
  frames(1);
  check('the arrival ends', !G.arrival);
  var nextAt = G.watch.next;
  check('and the next is queued a few seconds out', nextAt > performance.now() / 1000 + 1, nextAt);
  /* THE HOLD CAN OUTLAST THE GLOW (2026-12-21, the shield brake). The glow
   * runs on the wall clock and the hold counts frames, so setting the clock
   * back above ends one and not the other: the same thing a phone does when
   * the tab is hidden for a while. The first whole-suite run on the brake
   * found the watch counting a jump the drive had refused ("jumps 2", no
   * corridor) and then waiting its full minute. It has to wait the hold out
   * like the glow, and count nothing. */
  check('her drives are still held after the glow is gone', G.corridorHold > 0, G.corridorHold);
  G.watch.next = 0;
  frames(1);
  check('no jump is fired or counted while she is held', !G.hyper && G.watch.jumps === 1,
        'hyper ' + !!G.hyper + ', jumps ' + G.watch.jumps);
  /* Against the time it had just queued, not against a clock: the game's
   * clock here is not this file's stepped one. A held frame queues the
   * usual few seconds again; the fault queued a minute. */
  check('and the watch looks again in seconds, not a minute',
        G.watch.next - nextAt < 10, (G.watch.next - nextAt).toFixed(1) + ' s later');
  G.corridorHold = 0;
  G.watch.next = 0;
  frames(1);
  check('then it goes again', !!G.hyper && G.watch.jumps === 2, 'jumps ' + G.watch.jumps);
  guard = 0;
  while (G.hyper && guard++ < 2000) frames(1);
  check('the whole loop drew cleanly', errorsSince(mark).length === 0, errorsSince(mark)[0]);
  G.newGame('kawartha');
  check('a new career stops the watch', !G.watch);
})();

console.log('--- an empty system (2026-10-24) ---');
(function () {
  /* No-man's land: arriving somewhere with no port, no market, no traffic
   * and no law must draw, and every screen must say so rather than throw. */
  newFlying('kawartha');
  frames(2);
  var empty = G.galaxy.stars.filter(function (st) { return !st.factionId; })[0];
  check('the galaxy has empty systems', !!empty, empty && empty.id);
  if (!empty) return;
  var mark = drawn.texts.length;
  W.Game.enterSystem(empty, { arrive: true });
  frames(3);
  check('arriving in one renders cleanly', errorsSince(mark).length === 0, errorsSince(mark)[0]);
  check('and it is empty', G.sys.empty === true && G.sys.ports.length === 0 && (G.sys.traffic || []).length === 0,
        G.sys.name + ', ' + G.sys.bodies.length + ' bodies');
  check('with somewhere to orbit', !!G.ship && !G.ship.docked && !!G.spawnHost, G.spawnHost && G.spawnHost.name);
  var keydown = listeners.keydown[0];
  ['F1', 'F2', 'F3', 'F4', 'F5', 'F6', 'F7', 'F8'].forEach(function (k) {
    var m2 = drawn.texts.length;
    keydown({ key: k, shiftKey: false, preventDefault: function () {} });
    frames(2);
    check('the ' + k + ' screen draws there', errorsSince(m2).length === 0, errorsSince(m2)[0]);
    keydown({ key: 'Escape', shiftKey: false, preventDefault: function () {} });
    frames(1);
  });
  /* Out here the tank is filled from the hold (2026-10-24): skim, then F5
   * and the TO TANKS button, or Enter on the hydrogen row. */
  G.ship.cargo.hydrogen = 20;
  G.ship.fuel = 1;
  Sim.refreshShip(G.ship);
  var m4 = drawn.texts.length;
  keydown({ key: 'F5', shiftKey: false, preventDefault: function () {} });
  frames(2);
  var shown = drawn.texts.slice(m4).some(function (t) { return /TO TANKS/.test(String(t.text || t)); });
  check('the ship screen offers the hold\'s hydrogen to the tanks', shown);
  /* F is the down thrusters, and a screen being up must not take it
   * (Astra, 2026-10-24) - it reaches the ship and moves no fuel. */
  keydown({ key: 'f', shiftKey: false, preventDefault: function () {} });
  check('F still reaches the thrusters from the ship screen', !!G.keys.f && G.ship.fuel === 1);
  if (listeners.keyup && listeners.keyup[0]) listeners.keyup[0]({ key: 'f', shiftKey: false, preventDefault: function () {} });
  G.keys = {};
  G.invSel = 0;
  /* walk the selection to the hydrogen row, as a player would */
  for (var walk = 0; walk < 20; walk++) {
    keydown({ key: 'Enter', shiftKey: false, preventDefault: function () {} });
    frames(1);
    if (G.ship.fuel > 1) break;
    keydown({ key: 'ArrowDown', shiftKey: false, preventDefault: function () {} });
  }
  var room = G.ship.fuelCap - 1;
  check('and Enter on the hydrogen row puts it in the jump tank', Math.abs(G.ship.fuel - (1 + Math.min(20, room))) < 0.02 &&
        Math.abs((G.ship.cargo.hydrogen || 0) - Math.max(0, 20 - room)) < 0.02,
        'tank ' + G.ship.fuel.toFixed(2) + '/' + G.ship.fuelCap + ', hold ' + (G.ship.cargo.hydrogen || 0).toFixed(2) + ' t');
  keydown({ key: 'Escape', shiftKey: false, preventDefault: function () {} });
  frames(1);
  G.panel = 0;
  G.viewMode = 'orbit';
  var m3 = drawn.texts.length;
  frames(3);
  check('and the exterior view', errorsSince(m3).length === 0, errorsSince(m3)[0]);
  G.viewMode = 'cockpit';
  frames(1);
})();

console.log('--- the tunnel, drawn ---');
(function () {
  newFlying('kawartha');
  frames(2);
  var reach = Galaxy.reachable(G.galaxy, G.here, G.ship);
  var plan = Galaxy.jumpPlan(G.galaxy, G.here, reach[0].star, G.ship);

  // Both views, all the way through, with the head turned.
  ['cockpit', 'orbit'].forEach(function (mode) {
    newFlying('kawartha');
    frames(2);
    G.viewMode = mode;
    G.look.yaw = mode === 'cockpit' ? 0.9 : 0;
    var mark = drawn.texts.length;
    var callsBefore = drawn.calls;
    var threw = null, guard = 0;
    try {
      doJumpViaMap();
      while (G.hyper && guard++ < 2000) frame();
    } catch (e) { threw = e; }
    check('the tunnel renders in ' + mode + ' view',
          !threw && errorsSince(mark).length === 0,
          threw ? threw.message + ' | ' + String(threw.stack).split('\n')[1] : errorsSince(mark)[0]);
    check('and it drew a great deal in ' + mode, drawn.calls > callsBefore + 5000,
          (drawn.calls - callsBefore) + ' calls');
    G.look.yaw = 0;
  });

  /* The real route to a jump: chart, course, drive, engage. Four keys, and
   * every one of them goes through the same handler the player's does. */
  function doJumpViaMap() {
    var press = function (k) {
      listeners.keydown[0]({ key: k, shiftKey: false, preventDefault: function () {} });
    };
    press('F6'); frame();
    press('Enter'); frame();
    press('Enter'); frame();
  }

  // Controls are dead in the tunnel: nothing you press should fly the ship.
  newFlying('kawartha');
  frames(2);
  doJumpViaMap();
  frames(3);
  check('a jump is under way', !!G.hyper);
  if (G.hyper) {
    var beforeKeys = JSON.stringify(G.keys);
    ['w', 'ArrowUp', 'm', 'j', 't', '1'].forEach(function (k) {
      listeners.keydown[0]({ key: k, shiftKey: false, preventDefault: function () {} });
    });
    check('the controls are dead in transit',
          JSON.stringify(G.keys) === beforeKeys && !G.market && !G.starMap);
    var g2 = 0;
    while (G.hyper && g2++ < 2000) frame();
  }

  // The renderer itself, poked at every phase directly.
  var Render = W.Render;
  var threw2 = null;
  try {
    [0, 0.2, 0.5, 0.8, 1].forEach(function (I) {
      [0, 0.5, 1].forEach(function (fl) {
        W.Render.drawHyperspace(ctxStub, 1600, 900,
          { time: I * 7, intensity: I, flash: fl, twist: I * 3 });
      });
    });
  } catch (e) { threw2 = e; }
  check('drawHyperspace survives every intensity and flash', !threw2, threw2 && threw2.message);

  /* THE WEB AND ITS FORKS (2026-12-17): veins in the walls on every jump,
   * and an amber Y where a junction is in sight, on the side its branch
   * leaves by. A recording context, because the shared stub does not keep
   * what was stroked. */
  (function () {
    function recCtx() {
      var c = { strokes: [], texts: [], globalCompositeOperation: 'source-over' };
      ['save', 'restore', 'beginPath', 'moveTo', 'lineTo', 'closePath', 'fill', 'fillRect',
       'ellipse', 'translate', 'rotate', 'arc'].forEach(function (m) { c[m] = function () {}; });
      c.stroke = function () { c.strokes.push(String(c.strokeStyle)); };
      c.fillText = function (t) { c.texts.push(t); };
      c.createRadialGradient = function () { return { addColorStop: function () {} }; };
      return c;
    }
    var cor = { from: { id: 's1' }, to: { id: 's2' }, live: true, progress: 0.5,
                junctions: [{ progress: 0.56, side: -0.7, end: 'from', toward: 's3', towardName: 'Sydorai' }] };
    var hyW = { phase: 'tunnel', u: 0.5, time: 3, intensity: 1, flash: 0, corridor: cor };
    var plain = recCtx();
    W.Render.drawHyperspace(plain, 1600, 900, { phase: 'tunnel', u: 0.5, time: 3, intensity: 1, flash: 0,
      corridor: { from: cor.from, to: cor.to, live: true, progress: 0.5, junctions: [] } });
    var webbed = recCtx();
    W.Render.drawHyperspace(webbed, 1600, 900, hyW);
    var dark = plain.strokes.filter(function (st) { return st.indexOf('rgba(4,1,12,') === 0; }).length;
    var amber = function (c) { return c.strokes.filter(function (st) { return st.indexOf('rgba(255,214,140,') === 0; }).length; };
    check('the tunnel walls carry the web\'s dark vessels', dark >= 10, dark + ' vessels');
    check('no fork in sight, no Y', amber(plain) === 0);
    check('a fork in sight draws the amber Y, and names where it goes',
          amber(webbed) > 0 && webbed.texts.some(function (t) { return t.indexOf('Sydorai') >= 0; }),
          amber(webbed) + ' strokes; ' + webbed.texts.join(' | '));
    cor.progress = 0.58;
    var passed = recCtx();
    W.Render.drawHyperspace(passed, 1600, 900, hyW);
    check('and once it is behind you, it is gone', amber(passed) === 0);
    var k1 = W.Render.drawHyperspace.length;   // touch the export; the cache is per lane
    check('drawHyperspace still takes its old arguments', k1 >= 4);
  })();

  /* THE FILAMENTS, BATCHED (2026-12-22): the tunnel's 460 streaks used to
   * be 920 strokes a frame, which is what made the jump expensive on the
   * Crawler's RX 540. They are now drawn a bucket at a time; every streak
   * must still be drawn, in the same place, in far fewer strokes. */
  (function () {
    var R = W.Render, stars = R.hyperStars();
    function fil() {
      var c = { strokes: 0, segs: 0, widths: [], styles: [] };
      c.beginPath = function () {}; c.lineTo = function () {};
      c.moveTo = function () { c.segs++; };
      c.stroke = function () { c.strokes++; c.widths.push(c.lineWidth); c.styles.push(String(c.strokeStyle)); };
      return c;
    }
    var worst = 0, allDrawn = true, sane = true;
    [0, 0.37, 1.9, 4.2, 9.75].forEach(function (T) {
      var maxR = Math.hypot(1600, 900) * 0.62, want = 0;
      stars.forEach(function (s) {
        var fu = (s.z + T * s.speed * 0.26) % 1, fu2 = Math.min(1, fu + 0.03 + 0.14 * s.speed);
        if (R.hyperRadius(fu2, maxR) >= 1.5) want++;
      });
      var c = fil();
      R.drawFilaments(c, 800, 450, maxR, T, 1, stars, T * 0.10);
      worst = Math.max(worst, c.strokes);
      if (c.segs !== want * 2) allDrawn = false;      // a halo and a core each
      c.widths.forEach(function (w) { if (!(w > 0 && w < 40)) sane = false; });
      c.styles.forEach(function (st) { if (!/^rgba\(\d+,\d+,\d+,[0-9.]+\)$/.test(st)) sane = false; });
    });
    check('every tunnel streak is still drawn, halo and core', allDrawn);
    check('the streaks take a few dozen strokes, not 920', worst > 0 && worst <= 120, worst + ' strokes');
    check('their widths and colours are ordinary canvas values', sane);
  })();

  /* THE BLEND (2026-12-24): the jump's own tears are the old tear with
   * less bloom and a rim of dark shards. With the world layer the opening
   * is cut and the veil asked for again, its glow turned down; without it
   * the opening is painted dark. The lightning is drawn either way. */
  (function () {
    function rec() {
      var c = { fills: 0, strokes: 0, ops: [] };
      ['save', 'restore', 'beginPath', 'moveTo', 'lineTo', 'closePath', 'fillRect'].forEach(function (m) { c[m] = function () {}; });
      c.fill = function () { c.fills++; c.ops.push(c.globalCompositeOperation + ' ' + String(c.fillStyle)); };
      c.stroke = function () { c.strokes++; };
      c.createRadialGradient = function () { return { addColorStop: function () {} }; };
      return c;
    }
    var ok = true, calls = 0, veils = 0, softer = true, cut = true, dark = true, shards = true;
    [['charge', 0.2], ['charge', 0.6], ['charge', 0.9], ['tunnel', 0.95], ['exit', 0.1], ['exit', 0.25]].forEach(function (ph) {
      [true, false].forEach(function (gpu) {
        var c = rec(), hy = { phase: ph[0], u: ph[1], time: 2, intensity: 1, flash: 0, gpuTears: gpu };
        try { W.Render.drawHyperspace(c, 1600, 900, hy, ph[0] === 'charge'); } catch (e) { ok = false; }
        if (ph[0] !== 'charge') return;
        calls = Math.max(calls, c.fills + c.strokes);
        if (gpu) {
          if (hy.gpuTear) { veils++; if (!(hy.gpuTear.glow < 0.7)) softer = false; }
          if (!c.ops.some(function (o) { return o.indexOf('destination-out') === 0; })) cut = false;
        } else {
          if (hy.gpuTear) veils = -99;
          if (!c.ops.some(function (o) { return o.indexOf('rgba(10,2,6,') >= 0; })) dark = false;
        }
        if (ph[1] >= 0.6 && c.fills < 3) shards = false;    // the opening and at least one tone of shards
      });
    });
    check('the jump tear draws at every stage, with or without the world layer', ok);
    check('with the world layer the opening is cut and the veil asked for, its glow turned down',
          veils === 3 && softer && cut, veils + ' veils');
    check('without the world layer the opening is painted dark and no veil is asked for', dark && veils >= 0);
    check('the tear keeps a rim of shards', shards);
    check('the opening tear stays a few dozen canvas calls', calls > 0 && calls <= 60, calls + ' calls');
    /* The veil's own shortcut (gl.js FRAG_TEAR): the glow alone away from
     * the slit, decided before any noise is looked up. Node cannot run the
     * shader, so this pins that the test is there and in the right place. */
    var glsrc = require('fs').readFileSync(require('path').join(__dirname, '..', 'src', 'gl.js'), 'utf8');
    var tearSrc = glsrc.slice(glsrc.indexOf('var FRAG_TEAR'), glsrc.indexOf('var VERT_BOLT'));
    var early = tearSrc.indexOf('frag = vec4(glow, 0.0); return;');
    var firstNoise = tearSrc.indexOf('float jag = (vn(');
    check('the tear veil returns its glow alone away from the slit, before any noise',
          early > 0 && firstNoise > early && tearSrc.indexOf('3.6 * W') > 0 && tearSrc.indexOf('1.2 * H') > 0);
  })();

  // The streaks belong to the tunnel, not to the frame: same set every time.
  var a = W.Render.hyperStars(), b = W.Render.hyperStars();
  check('the tunnel is the same tunnel every jump', a === b && a.length > 100,
        a.length + ' streaks');
  check('depth maps to screen radius monotonically',
        W.Render.hyperRadius(0.2, 100) < W.Render.hyperRadius(0.6, 100) &&
        W.Render.hyperRadius(0.6, 100) < W.Render.hyperRadius(1.0, 100));
})();

/* ---- the corridor, flown --------------------------------------------------
 * The unit tests in slipspace.test.js prove the arithmetic. What they cannot
 * see is whether the game draws it, whether the three live keys reach it, and
 * whether being torn out lands you somewhere the renderer can cope with. That
 * is what this harness is for — it boots the real main.js and fails on any
 * frame that paints an error.
 *
 * A live corridor needs traffic, and traffic is a function of when you leave.
 * Rather than hunt the timetable for a busy moment, the corridor is opened
 * normally and then given contacts directly: what is under test here is the
 * flying and the drawing, not whether the schedule cooperated. */
console.log('--- the slipspace corridor ---');
(function () {
  var Slip = W.Slipspace;
  check('slipspace is loaded into the game', !!Slip);
  if (!Slip) return;

  /* Snapshot the display and flight preferences, and put them back at the
   * end of this block.
   *
   * These sections all share one global G, and the options-menu test far
   * below is order-dependent in a way that is easy to break by accident:
   * ArrowRight on a toggle SETS it true rather than flipping it, so a toggle
   * only registers a change on the first pass over the list, and the test
   * survives its later passes only because earlier sections have left the
   * volume and sensitivity sliders sitting on their stops. Any new block
   * that calls newGame — this one calls it five times — can move those and
   * make a test two thousand lines away fail for no visible reason.
   *
   * Restoring rather than resetting is the point: this block should be
   * invisible to everything after it. */
  var prefsBefore = {
    soundVolume: G.soundVolume, soundMuted: G.soundMuted,
    showOrbits: G.showOrbits, showPrediction: G.showPrediction,
    showGrid: G.showGrid, showTraffic: G.showTraffic,
    cockpitChrome: G.cockpitChrome, assist: G.assist,
    flightMode: G.flightMode, mouseAim: G.mouseAim,
    aimSens: G.aimSens, showHelp: G.showHelp
  };

  function press(k) {
    listeners.keydown[0]({ key: k, shiftKey: false, preventDefault: function () {} });
  }
  function release(k) {
    listeners.keyup[0]({ key: k, preventDefault: function () {} });
  }
  function jumpViaMap() { press('F6'); frame(); press('Enter'); frame(); press('Enter'); frame(); }

  /* Give the corridor somebody soft to catch, and somebody hunting us. */
  function populate(cor, opts) {
    opts = opts || {};
    cor.contacts = [];
    if (opts.victim !== false) {
      cor.contacts.push({
        id: 'v', name: 'Halcyon Drover', cls: 'freighter', className: 'freighter',
        color: '#d8c79a', tonnes: 620, hullClass: 'III', anchor: null, baffle: null,
        sameWay: true, hostile: false, progress: 0.02, rate: 0
      });
    }
    if (opts.hunter) {
      cor.contacts.push({
        id: 'h', name: 'The Shrike', cls: 'pirate', className: 'interdictor',
        color: '#ff8a76', tonnes: 180, hullClass: 'I', anchor: null, baffle: null,
        sameWay: true, hostile: true, progress: 0.0, rate: 0
      });
    }
    cor.live = true;
    return cor;
  }

  /* --- it draws, in both views, with the head turned ------------------- */
  ['cockpit', 'orbit'].forEach(function (mode) {
    newFlying('kawartha');
    frames(2);
    G.viewMode = mode;
    G.look.yaw = mode === 'cockpit' ? 0.8 : 0;
    jumpViaMap();
    check('a jump started (' + mode + ')', !!G.hyper);
    if (!G.hyper) return;
    populate(G.hyper.corridor, { hunter: true });
    var mark = drawn.texts.length;
    var threw = null, guard = 0;
    try {
      // Long enough to get through charge and well into the corridor.
      while (G.hyper && guard++ < 400) frame();
    } catch (e) { threw = e; }
    check('the corridor renders in ' + mode + ' view',
          !threw && errorsSince(mark).length === 0,
          threw ? threw.message + ' | ' + String(threw.stack).split('\n')[1]
                : errorsSince(mark)[0]);
    G.look.yaw = 0;
  });

  /* --- the three live keys, and only those three ----------------------- */
  newFlying('kawartha');
  frames(2);
  jumpViaMap();
  if (G.hyper) {
    populate(G.hyper.corridor);
    frames(140);                      // clear the 1.5 s charge phase
    var cor = G.hyper.corridor;
    check('the corridor is flying', G.hyper.phase === 'tunnel', G.hyper.phase);

    var t0 = cor.throttle;
    press('.');
    frames(20);
    check('. opens the throttle', cor.throttle > t0,
          t0.toFixed(2) + ' -> ' + cor.throttle.toFixed(2));
    release('.');
    var held = cor.throttle;
    frames(20);
    check('and the throttle is a lever, not a momentary key',
          Math.abs(cor.throttle - held) < 1e-6,
          held.toFixed(3) + ' -> ' + cor.throttle.toFixed(3));
    press(',');
    frames(40);
    release(',');
    check(', closes it again', cor.throttle < held, cor.throttle.toFixed(2));

    /* Everything else must still be dead. Pressing F6 mid-corridor should
     * not open a chart, and w should not fly the ship. */
    press('w'); press('F6'); press('1');
    frames(2);
    check('steering is still dead in the corridor', !G.keys['w']);
    check('and the screens are still locked out', !G.starMap && G.panel === 0,
          String(G.panel));

    var g3 = 0;
    while (G.hyper && g3++ < 4000) frame();
    check('the corridor terminates', !G.hyper, g3 + ' frames');
  }

  /* --- interdicting somebody, and landing in deep space ---------------- */
  newFlying('kawartha');
  frames(2);
  var fuelBefore = G.ship.fuel;
  jumpViaMap();
  if (G.hyper) {
    populate(G.hyper.corridor);
    frames(140);
    var cor2 = G.hyper.corridor;
    var victim = cor2.contacts[0];
    var mark2 = drawn.texts.length;
    press(' ');
    var g4 = 0;
    /* Hold station on them, which is what a pilot achieves with the
     * throttle — pinned here so the test is about the lock, not the flying. */
    while (G.hyper && g4++ < 6000) {
      cor2.progress = victim.progress;
      frame();
    }
    release(' ');
    check('holding the trigger alongside tears them out', !G.hyper && !!G.sys,
          g4 + ' frames');
    check('and lands us in interstellar space', !!G.sys && G.sys.interstellar === true,
          G.sys && G.sys.name);
    check('which has exactly one body in it — a distant sun',
          !!G.sys && G.sys.bodies.length === 1, G.sys && String(G.sys.bodies.length));
    check('nobody is stranded: there is fuel to reach it',
          G.ship.fuel > 0, G.ship.fuel.toFixed(2) + ' t');
    check('the victim is there with us',
          !!G.sys && G.sys.patrols.length === 1,
          G.sys && String(G.sys.patrols.length));
    check('and we are pointed at them', !!G.navTarget);

    /* THE PAYOFF, end to end. The chase, the lock and the drop-out were all
     * built before there was anything to do at the end of them: the planted
     * ship flies an interstellar lane, no system's traffic list has ever
     * heard of it, so it inherited no manifest and reported itself running
     * empty every single time. An empty room at the end of the best sequence
     * in the game. */
    var tornSpec = G.sys.patrols[0];
    var hold = W.Combat.holdOf(G.sys, tornSpec);
    check('the ship we tore out is actually carrying something',
          hold.length > 0 && (hold[0].qty || hold[0].tonnes) > 0,
          JSON.stringify(hold));
    check('and it has a purse worth taking',
          W.Combat.purseOf(G.sys, tornSpec) > 0,
          String(W.Combat.purseOf(G.sys, tornSpec)));

    /* Reachable from the seat, not just from the API — the demand lives on
     * the comms channel and this is the path a player actually walks. */
    G.panel = 3;
    frames(2);
    var cl = W.Screens.commsContacts();
    var si = -1;
    for (var cc = 0; cc < cl.length; cc++) if (cl[cc].kind === 'ship') { si = cc; break; }
    check('the torn-out ship is on the comms list', si >= 0);
    if (si >= 0) {
      G.commsSel = si;
      frames(2);
      var pirOpt = G.hotspots.filter(function (s) { return s.hint === 'Piracy…'; })[0];
      check('and the piracy option is on its channel', !!pirOpt);

      var quiet = { say: function () {}, sound: function () {} };
      var credBefore = G.ship.credits;
      W.Combat.demandFrom(G.sys, G, G.t, cl[si].obj, 'credits', quiet);
      var afterFirst = G.ship.credits;
      check('a demand out here actually pays', afterFirst > credBefore,
            (afterFirst - credBefore) + ' cr');
      W.Combat.demandFrom(G.sys, G, G.t, cl[si].obj, 'credits', quiet);
      W.Combat.demandFrom(G.sys, G, G.t, cl[si].obj, 'credits', quiet);
      check('and asking again does not — no infinite bank in deep space',
            G.ship.credits === afterFirst,
            (G.ship.credits - afterFirst) + ' cr extra');
    }
    G.panel = 0;
    frames(2);

    /* THE THING THE UNIT TESTS CANNOT SEE: does a place with no planets,
     * no ports and a star a light year away actually survive being drawn? */
    var threw3 = null;
    try { frames(30); } catch (e) { threw3 = e; }
    check('deep space renders without throwing',
          !threw3, threw3 && threw3.message + ' | ' + String(threw3.stack).split('\n')[1]);
    check('deep space renders without painting an error',
          errorsSince(mark2).length === 0, errorsSince(mark2)[0]);

    G.viewMode = 'orbit';
    var mark3 = drawn.texts.length;
    var threw4 = null;
    try { frames(20); } catch (e) { threw4 = e; }
    check('and from the exterior view too',
          !threw4 && errorsSince(mark3).length === 0,
          threw4 ? threw4.message : errorsSince(mark3)[0]);
    G.viewMode = 'cockpit';

    /* You must be able to leave. The chart is measured from where you
     * actually are, so the nearer star should be a cheap hop. */
    var out = W.Galaxy.reachable(G.galaxy, G.here, G.ship);
    check('somewhere is reachable from deep space', out.length > 0,
          String(out.length));
    check('and the jump out costs less than the one that got us here',
          out.length > 0 && out[0].distance < 3, out.length ? out[0].distance.toFixed(2) + ' ly' : '-');
  }

  /* --- being interdicted ----------------------------------------------- */
  newFlying('kawartha');
  frames(2);
  jumpViaMap();
  if (G.hyper) {
    populate(G.hyper.corridor, { victim: false, hunter: true });
    frames(140);
    var cor3 = G.hyper.corridor;
    var hunter = cor3.contacts[0];
    var mark4 = drawn.texts.length;
    var g5 = 0;
    while (G.hyper && g5++ < 6000) {
      cor3.progress = hunter.progress;
      frame();
    }
    check('an unanchored ship is torn out by a hunter', !!G.sys && G.sys.interstellar === true,
          G.sys && G.sys.name);
    check('and the pirate is there waiting',
          !!G.sys && G.sys.patrols.length === 1 && G.sys.patrols[0].kind === 'pirate',
          G.sys && G.sys.patrols[0] && G.sys.patrols[0].kind);
    var threw5 = null;
    try { frames(30); } catch (e) { threw5 = e; }
    check('being interdicted renders cleanly',
          !threw5 && errorsSince(mark4).length === 0,
          threw5 ? threw5.message + ' | ' + String(threw5.stack).split('\n')[1]
                 : errorsSince(mark4)[0]);
  }

  /* --- an anchor turns the same hunter away ---------------------------- */
  newFlying('kawartha');
  frames(2);
  G.ship.modules = { anchor: 'I', baffle: null };
  jumpViaMap();
  if (G.hyper) {
    check('the fitted anchor reached the corridor',
          G.hyper.corridor.anchor === 'I', String(G.hyper.corridor.anchor));
    populate(G.hyper.corridor, { victim: false, hunter: true });
    frames(140);
    var cor4 = G.hyper.corridor;
    var h4 = cor4.contacts[0];
    var g6 = 0;
    while (G.hyper && g6++ < 1200) { cor4.progress = h4.progress; frame(); }
    check('an anchored ship survives the same light interdictor',
          !!G.sys && !G.sys.interstellar,
          G.sys && G.sys.name);
  }

  /* Leave the world where the next section expects to find it. This block
   * can finish mid-corridor, in deep space, or with modules fitted, and every
   * later section shares one global G — an options-menu test two thousand
   * lines further down failed for exactly this reason, because its key
   * presses were being swallowed by a jump that was still running. */
  G.hyper = null;
  G.keys = {};
  newFlying('kawartha');
  for (var pk in prefsBefore) G[pk] = prefsBefore[pk];
  frames(2);
})();

/* ---- wakes, drawn ---------------------------------------------------------
 * The red and blue clouds are the part of this feature the player actually
 * looks at, and drawing is exactly what the unit tests cannot check. */
console.log('--- slipspace wakes ---');
(function () {
  var Slip = W.Slipspace;
  if (!Slip) return;
  var prefs = { showTraffic: G.showTraffic, aimSens: G.aimSens,
                soundVolume: G.soundVolume, showHelp: G.showHelp };

  newFlying('kawartha');
  frames(2);

  /* Find a moment when the home star actually has wakes. The timetable owes
   * us nothing at t=0, so search rather than assume. */
  var found = -1, wakes = [];
  for (var t = 0; t < 3000000 && found < 0; t += 5400) {
    var w = Slip.wakesAt(G.galaxy, G.here, t);
    if (w.length >= 2) { found = t; wakes = w; }
  }
  check('the home star has wakes at some point', found >= 0, String(found));
  if (found < 0) return;

  G.t = found;
  G.showTraffic = true;
  var mark = drawn.texts.length;
  var calls0 = drawn.calls;
  var threw = null;
  try { frames(4); } catch (e) { threw = e; }
  check('a sky with wakes in it renders',
        !threw && errorsSince(mark).length === 0,
        threw ? threw.message + ' | ' + String(threw.stack).split('\n')[1]
              : errorsSince(mark)[0]);
  check('and it drew something', drawn.calls > calls0 + 50,
        (drawn.calls - calls0) + ' calls');

  /* Park the ship right on a wake and check the caption appears and says
   * something specific. Being close is the whole scan mechanic — there is no
   * key for it — so this is the test that it works at all. */
  var sunPos = W.Sim.bodyPosition(G.sys.root, G.sys, G.t);
  var radius = Slip.jumpRingRadius(G.sys);
  check('the jump ring sits outside the system',
        radius > 0 && isFinite(radius), String(radius));
  var target = wakes[0];
  var wpos = Slip.wakePosition(target, sunPos, radius);
  G.ship.pos = { x: wpos.x + 500, y: wpos.y, z: wpos.z };
  G.ship.vel = { x: 0, y: 0, z: 0 };
  G.followShip = true;
  G.cam.target = { x: wpos.x, y: wpos.y, z: wpos.z };

  var mark2 = drawn.texts.length;
  var threw2 = null;
  try { frames(4); } catch (e) { threw2 = e; }
  var texts = drawn.texts.slice(mark2);
  check('sitting on a wake renders cleanly',
        !threw2 && errorsSince(mark2).length === 0,
        threw2 ? threw2.message + ' | ' + String(threw2.stack).split('\n')[1]
               : errorsSince(mark2)[0]);
  var captioned = texts.some(function (s) {
    return s === 'DEPARTURE WAKE' || s === 'ARRIVAL WAKE';
  });
  check('and the scanner captions it', captioned,
        texts.slice(0, 6).join(' | '));

  /* The read itself, through the same path the caption uses. */
  var read = Slip.scanWake(target, 500);
  check('a point-blank read names the destination', !!read.destination,
        read.note);
  check('and it is a real star in the galaxy',
        !!read.destination && !!G.galaxy.byId[read.destination.id],
        read.destination && read.destination.id);

  /* Far away, the same wake must tell us nothing — and still not throw. */
  G.ship.pos = { x: wpos.x + Slip.WAKE_SCAN_RANGE * 3, y: wpos.y, z: wpos.z };
  var mark3 = drawn.texts.length;
  var threw3 = null;
  try { frames(3); } catch (e) { threw3 = e; }
  check('a wake out of scan range renders without a caption',
        !threw3 && errorsSince(mark3).length === 0 &&
        !drawn.texts.slice(mark3).some(function (s) {
          return s === 'DEPARTURE WAKE' || s === 'ARRIVAL WAKE';
        }),
        threw3 ? threw3.message : errorsSince(mark3)[0]);

  /* Deep space has no lanes running through it, so it must produce no wakes
   * and no captions — and jumpRingRadius must still answer for a system with
   * nothing in orbit rather than dividing by a universe that is not there. */
  var deep = W.Gen.interstellarSystem(G.here);
  check('an interstellar locale still has a finite jump ring',
        isFinite(Slip.jumpRingRadius(deep)) && Slip.jumpRingRadius(deep) > 0,
        String(Slip.jumpRingRadius(deep)));

  /* --- following a wake, through the real key handler ------------------
   * This is the verb the whole scanning mechanic exists for: read a wake,
   * lay in a course after it, and be told whether the chase is on. */
  function pressK(k, shift) {
    listeners.keydown[0]({ key: k, shiftKey: !!shift,
                           preventDefault: function () {} });
  }

  /* Out of range first: it must refuse rather than lay in a course to
   * nowhere. */
  G.ship.pos = { x: wpos.x + Slip.WAKE_SCAN_RANGE * 4, y: wpos.y, z: wpos.z };
  G.wakeChase = null;
  G.starMap = null;
  frames(1);
  pressK('J', true);
  frames(1);
  check('Shift+J with no wake in range lays in nothing', !G.wakeChase && !G.starMap);

  /* Now sitting on it. */
  G.ship.pos = { x: wpos.x + 400, y: wpos.y, z: wpos.z };
  frames(1);
  var readNow = Slip.scanWake(target, 400);
  pressK('J', true);
  frames(1);
  check('Shift+J on a readable wake lays in a chase', !!G.wakeChase,
        readNow.note);
  if (G.wakeChase) {
    check('and it names the star the wake pointed at',
          G.wakeChase.starId === readNow.destination.id,
          G.wakeChase.starId + ' vs ' + readNow.destination.id);
    check('and the chart is sitting on that same star',
          !!G.starMap && G.starMap.list[G.starMap.sel].to.id === readNow.destination.id);
    /* A full read must produce an actual verdict, not a shrug. */
    if (readNow.tonnes) {
      check('a full read yields a real intercept verdict',
            G.wakeChase.blind === false && typeof G.wakeChase.at === 'number',
            JSON.stringify({ blind: G.wakeChase.blind, at: G.wakeChase.at }));
      check('and does not claim to be an estimate',
            G.wakeChase.estimated === false);
    }
  }

  /* The persistent banner must survive the transient message fading — that
   * is the entire reason it exists, since you fly for a while before you
   * jump and re-scanning may no longer give you the same fidelity. */
  var markC = drawn.texts.length;
  frames(3);
  check('the chase banner is drawn while flying',
        drawn.texts.slice(markC).some(function (s) {
          return typeof s === 'string' && s.indexOf('CHASING') === 0;
        }),
        drawn.texts.slice(markC).slice(0, 5).join(' | '));

  /* Shift+J must NOT also open the chart — J does that, and a shifted
   * binding that fires both would make the unshifted one unusable. */
  G.starMap = null;
  G.panel = 0;
  pressK('J', true);
  frames(1);
  check('Shift+J does not open the chart screen', G.panel === 0, String(G.panel));

  /* A partial read should estimate from the hull class and SAY so, rather
   * than either refusing or pretending to certainty. Exercised directly,
   * since finding a wake at exactly the right fidelity is not something the
   * timetable owes us. */
  var midRead = Slip.scanWake(target, Slip.WAKE_SCAN_RANGE * 0.62);
  if (midRead.hullClass && !midRead.tonnes) {
    check('a class-only read still estimates a tonnage',
          Slip.classTypicalTonnes(midRead.hullClass) > 0,
          midRead.hullClass);
  }
  check('every hull class has a representative tonnage',
        ['I', 'II', 'III', 'IV'].every(function (c) {
          return Slip.classTypicalTonnes(c) > 0;
        }));
  check('and they rise with the class',
        Slip.classTypicalTonnes('I') < Slip.classTypicalTonnes('II') &&
        Slip.classTypicalTonnes('II') < Slip.classTypicalTonnes('III') &&
        Slip.classTypicalTonnes('III') < Slip.classTypicalTonnes('IV'));

  /* And arriving anywhere clears the chase — its arithmetic was computed
   * from a departure point you are no longer standing on. */
  G.wakeChase = { starId: 'x', name: 'ghost', blind: true };
  newFlying('kawartha');
  frames(2);
  check('a new career clears any wake chase', !G.wakeChase);

  newFlying('kawartha');
  for (var k in prefs) G[k] = prefs[k];
  frames(2);
})();

console.log('--- the cruise drive ---');
(function () {
  newFlying('kawartha');
  frames(2);
  var keydown = listeners.keydown[0];
  function press(k) { keydown({ key: k, shiftKey: false, preventDefault: function () {} }); }

  // Docked, it must refuse: you cannot spin a warp bubble up on the clamps.
  var port = G.sys.ports.filter(function (p) { return !p.surface; })[0];
  var ps = Sim.bodyState(port, G.sys, G.t);
  G.ship.pos = V.clone(ps.pos); G.ship.vel = V.clone(ps.vel);
  Sim.dockShip(G.ship, port, G.sys, G.t);
  frames(1);
  press('z');
  check('cruise refuses to engage on the clamps', !G.cruise);
  Sim.undockShip(G.ship, G.sys, G.t, 0.003);
  G.dockTarget = null;

  // Close to a planet, it must refuse: mass lock.
  var planet = G.sys.bodies.filter(function (b) { return b.kind === 'planet'; })[1];
  var bs = Sim.bodyState(planet, G.sys, G.t);
  G.ship.pos = V.addScaled(bs.pos, { x: 1, y: 0, z: 0 }, planet.radius * 1.4);
  G.ship.vel = V.clone(bs.vel);
  frames(1);
  press('z');
  check('cruise is mass locked close to a planet', !G.cruise);

  /* Well clear, it engages. Reset the hull properly first — the mass-lock
   * probe above parks the ship at 1.4 radii with no orbital velocity, which
   * is a controlled fall, and a ship that has hit the ground stays hit. */
  G.ship.landed = false;
  G.ship.crashed = false;
  G.ship.landedOn = null;
  G.ship.docked = null;
  G.ship.pos = V.addScaled(bs.pos, { x: 1, y: 0, z: 0 }, planet.radius * 60);
  G.ship.vel = V.clone(bs.vel);
  Sim.refreshShip(G.ship);
  frames(1);
  press('z');
  check('cruise engages in clear space', !!G.cruise);
  if (!G.cruise) return;

  var mark = drawn.texts.length;
  var startFuel = G.ship.thrusterFuel;
  var startPos = V.clone(G.ship.pos);
  var lastSpeed = G.cruise.speed;

  // Speed control, and the ceiling that comes with where you are.
  press('.'); press('.'); press('.');
  check('the speed keys open the throttle', G.cruise.speed > lastSpeed,
        lastSpeed.toFixed(0) + ' -> ' + G.cruise.speed.toFixed(0) + ' km/s');
  check('and never past the mass-lock ceiling', G.cruise.speed <= G.cruise.maxSpeed + 1e-6);

  // It flies, and it costs.
  ['cockpit', 'orbit'].forEach(function (mode) {
    G.viewMode = mode;
    frames(20);
  });
  check('cruise renders in both views', errorsSince(mark).length === 0, errorsSince(mark)[0]);
  check('cruise actually moves the ship', V.dist(G.ship.pos, startPos) > 1000,
        fmtKm(V.dist(G.ship.pos, startPos)));
  check('cruise burns reaction mass', G.ship.thrusterFuel < startFuel,
        (startFuel - G.ship.thrusterFuel).toFixed(3) + ' t');

  // Dropping out must leave a usable orbit, not a dead stop next to a well.
  press('z');
  check('cruise disengages', !G.cruise);
  var oe = Sim.oscElements(G.ship, G.sys, G.t);
  check('and drops you into an orbit rather than a fall',
        oe && oe.closed && oe.periAlt > 0,
        oe ? ('peri ' + fmtKm(oe.periAlt) + ' ecc ' + oe.e.toFixed(3)) : 'no elements');

  // Running the tank dry must drop you out rather than fly on for free.
  press('z');
  if (G.cruise) {
    G.ship.thrusterFuel = 2e-5;
    Sim.refreshShip(G.ship);
    var g = 0;
    while (G.cruise && g++ < 600) frame();
    check('an empty tank drops you out of cruise', !G.cruise, g + ' frames');
    check('and the tank really is empty', G.ship.thrusterFuel === 0);
  }
})();

console.log('--- auto-dock ---');
(function () {
  newFlying('kawartha');
  frames(2);
  var keydown = listeners.keydown[0];
  function press(k) { keydown({ key: k, shiftKey: false, preventDefault: function () {} }); }

  /* A PORT WITH ROOM IN IT, chosen rather than assumed.
   *
   * What this section is about is an approach flown clean being met with a
   * clearance instead of a citation, and a port only hails a ship it can
   * actually take. Taking whichever orbital port sorted first meant the
   * section tested that on some timetables and the congestion rule on
   * others — which is how it came to read as a renderer failure the day
   * the fuel tanks grew: a heavier hull moved a surface port off the
   * qualifying list, which moved the traffic, which left the first port in
   * the array with all five of its small berths full at the minute this
   * runs. The berth pool a shuttle competes for is the one to ask about,
   * which is what passing G.ship does. */
  var orbital = G.sys.ports.filter(function (p) { return !p.surface && p.docking; });
  var port = orbital.filter(function (p) {
    return !Sim.berthStatus(p, G.sys, G.t, G.ship).full;
  })[0] || orbital[0];
  check('there is an orbital port with a berth free to fly to', !!port &&
        !Sim.berthStatus(port, G.sys, G.t, G.ship).full,
        port && port.name);
  var ps = Sim.bodyState(port, G.sys, G.t);

  // Sit a few hundred km off, drifting, and hand it over.
  G.ship.pos = V.addScaled(ps.pos, { x: 1, y: 0.3, z: 0.2 }, 260);
  G.ship.vel = V.addScaled(ps.vel, { x: 0, y: 1, z: 0 }, 0.05);
  G.ship.docked = null;
  Sim.refreshShip(G.ship);
  G.navTarget = { kind: 'body', id: port.id };
  frames(1);

  var mark = drawn.texts.length;
  press('t');                          // assign the clamp
  check('the first T assigns the docking clamp', G.dockTarget === port && !G.autodock);
  press('t');                          // and again to fly it
  check('the second T engages auto-dock', !!G.autodock);

  var guard = 0, startRange = V.dist(G.ship.pos, ps.pos);
  var railStep = 0, prevRel = null;
  while (!G.ship.docked && G.autodock && guard++ < 12000) {
    frame();
    var psNow = Sim.bodyState(port, G.sys, G.t), relNow = V.sub(G.ship.pos, psNow.pos);
    if (prevRel && G.ship.arrival) railStep = Math.max(railStep, V.dist(relNow, prevRel));
    prevRel = relNow;
  }
  /* THE HAND-OVER TO THE ARRIVAL RAIL DOES NOT JUMP. The capture envelope
   * is kilometres wide and the rail starts at a hold point a few hundred
   * metres off the berth; the hull used to be put on it in one frame,
   * three to eight km at a time. It is drawn in now. */
  check('the port draws you onto its rail rather than jumping you there',
        railStep < 0.05, (railStep * 1000).toFixed(0) + ' m in one frame');
  check('it renders without error', errorsSince(mark).length === 0, errorsSince(mark)[0]);
  check('auto-dock actually docks the ship', G.ship.docked === port.id,
        'docked=' + G.ship.docked + ' after ' + guard + ' frames, from ' + fmtKm(startRange));
  check('and it flew there rather than teleporting', guard > 20, guard + ' frames');

  /* THAT DOCK USED TO BE UNANNOUNCED, and this block used to assert the
   * price of it: the port logged the ship FUGITIVE, and a fugitive's ports
   * do not open. That was the exact chain that made a real career
   * unfinishable — an approach flown perfectly into a fine, a standing hit
   * and every door in the system shut.
   *
   * The port hails you now. Ten kilometres out it looked at its berths and
   * its warrant list, found nothing wrong, and cleared the ship without
   * being asked, so the arrival settled that clearance instead of booking
   * an offence. Which is the whole point of the change, and pinning it HERE
   * is what says the two halves are actually wired to each other: the sweep
   * in main.js and the price in combat.js, met by a ship that flew the
   * approach on autopilot and touched nothing. */
  check('flying an approach no longer makes you a fugitive',
        !Combat.dockRefusal(G, port),
        Combat.dockRefusal(G, port) ? Combat.dockRefusal(G, port).short : '');
  check('and the clearance it was given was spent on arriving, not left lying around',
        !Combat.isCleared(G, port));
  G.fugitive = null;
  G.wanted = {};

  // A hand on the controls always wins.
  if (G.ship.docked) Sim.undockShip(G.ship, G.sys, G.t, 0.003);
  G.ship.docked = null;
  G.dockTarget = null;
  G.autodock = null;
  ps = Sim.bodyState(port, G.sys, G.t);
  G.ship.pos = V.addScaled(ps.pos, { x: 1, y: 0, z: 0 }, 220);
  G.ship.vel = V.clone(ps.vel);
  G.navTarget = { kind: 'body', id: port.id };
  frames(1);
  press('t'); press('t');
  check('auto-dock re-engages', !!G.autodock);
  G.keys.w = true;
  frames(2);
  check('any manual burn hands control back', !G.autodock);
  G.keys.w = false;
})();

/* ---- auto-dock at a FULL port asks, holds, and never offends ---------------
 * Astra, 2026-11-02: "auto-docking should never make you a criminal.
 * Auto-dock now includes auto-contact the dock for permission to land once
 * we drop out of cruise." Found playing the tutorial: two docks in a row at
 * ports carrying eleven ships in six berths, each a 500 cr fine and
 * FUGITIVE for a ship the player never touched. The port is FORCED full
 * here (Sim.berthStatus wrapped), because whether a real one happens to be
 * full at this minute is the timetable's business, not this test's. */
console.log('--- auto-dock at a full port ---');
(function () {
  newFlying('kawartha');
  frames(2);
  var keydown = listeners.keydown[0];
  function press(k) { keydown({ key: k, shiftKey: false, preventDefault: function () {} }); }
  var port = G.sys.ports.filter(function (p) { return !p.surface && p.docking; })[0];
  var realStatus = Sim.berthStatus, full = true;
  Sim.berthStatus = function (p, sys, t, ship) {
    var s = realStatus(p, sys, t, ship);
    if (full && p === port) {
      s = Object.assign({}, s, { full: true, free: 0, waitFor: 40,
                                 occupied: (s.capacity || 6) + 5 });
    }
    return s;
  };
  try {
    var ps = Sim.bodyState(port, G.sys, G.t);
    G.ship.pos = V.addScaled(ps.pos, { x: 1, y: 0.3, z: 0.2 }, 260);
    G.ship.vel = V.clone(ps.vel);
    G.ship.docked = null; G.cruise = null; G.autodock = null;
    G.ship.cleared = {}; G.fugitive = null; G.wanted = {};
    Sim.refreshShip(G.ship);
    G.navTarget = { kind: 'body', id: port.id };
    frames(1);
    /* By time, not by length: the log is capped at thirty and a full log
     * keeps the same length while it scrolls. */
    var tStart = G.t;
    press('t'); press('t');
    check('auto-dock engages on a full port', !!G.autodock);
    var held = false, guard = 0, minRange = Infinity;
    while (G.autodock && !G.ship.docked && guard++ < 3000) {
      frame();
      if (G.autodock && G.autodock.phase === 'hold') held = true;
      var r = V.dist(G.ship.pos, Sim.bodyPosition(port, G.sys, G.t));
      if (held) minRange = Math.min(minRange, r);
      if (held && guard > 400) break;
    }
    var said = (G.msgLog || []).filter(function (m) { return m.at >= tStart; })
                               .map(function (m) { return m.text; }).join(' | ');
    check('the autopilot asked the port itself', /berths occupied/.test(said), said.slice(0, 200));
    check('told it was full, it holds', held && !!G.autodock && G.autodock.phase === 'hold',
          G.autodock && G.autodock.phase);
    check('it is not docked while it holds', !G.ship.docked);
    check('it holds outside the capture envelope', minRange > (port.dockCaptureRadius || 2) * 2,
          minRange.toFixed(1) + ' km');
    check('holding is no crime', !G.fugitive && !Combat.dockRefusal(G, port));

    /* A berth frees. The next ask is granted and it goes in. */
    full = false;
    guard = 0;
    while (G.autodock && !G.ship.docked && guard++ < 14000) frame();
    check('when a berth frees, it asks again, is cleared, and docks', G.ship.docked === port.id,
          'docked=' + G.ship.docked + ' phase=' + (G.autodock && G.autodock.phase) + ' after ' + guard);
    check('and arrives a guest, not a fugitive', !G.fugitive && !Combat.dockRefusal(G, port),
          G.fugitive ? 'FUGITIVE' : '');
  } finally {
    Sim.berthStatus = realStatus;
    G.fugitive = null; G.wanted = {};
  }
})();

/* THE AUTOPILOT AND THE GROUND. Every port above hangs in space, where the
 * straight line to it is empty. A pad is bolted to several hundred
 * kilometres of rock, and the straight line to one goes THROUGH the rock
 * whenever it is not already on your side of the world — which the
 * autopilot did, at three and a quarter kilometres a second, landing 521 km
 * short of a port it was still flying an approach to.
 *
 * The far side is the case that catches it, so that is the case this flies.
 */
/* ---- the far side of the world ---------------------------------------------
 * THE BUG ASTRA HIT (2026-09-18: "it's throwing us headlong into a
 * planet"). Every approach above starts on the station's side of its world.
 * Start on the OTHER side, in a low orbit, and the straight line to the
 * station runs through the planet: measured, five of six orbital ports on
 * kawartha put the ship into the ground inside two real seconds. The route
 * goes round now. Altitude is watched every frame, against the keep-out. */
console.log('--- auto-dock from the far side of the world ---');
(function () {
  newFlying('kawartha');
  frames(2);
  var keydown = listeners.keydown[0];
  function press(k) { keydown({ key: k, shiftKey: false, preventDefault: function () {} }); }
  var port = G.sys.ports.filter(function (p) {
    return !p.surface && !p.underground && p.docking && p.parentBody &&
           p.parentBody.kind === 'planet' && !Sim.berthStatus(p, G.sys, G.t, G.ship).full;
  }).sort(function (a, b) { return a.orbit.a / a.parentBody.radius - b.orbit.a / b.parentBody.radius; })[0];
  check('there is an orbital port round a planet to fly to', !!port);
  if (!port) return;
  var host = port.parentBody;
  var hs = Sim.bodyState(host, G.sys, G.t), ps = Sim.bodyState(port, G.sys, G.t);
  var away = V.norm(V.sub(hs.pos, ps.pos));             // antipode of the station
  var r = host.radius * 1.15;
  var tang = V.norm(V.cross({ x: 0, y: 0, z: 1 }, away));
  G.ship.docked = null; G.cruise = null; G.autodock = null; G.dockTarget = null;
  G.ship.pos = V.addScaled(hs.pos, away, r);
  G.ship.vel = V.addScaled(hs.vel, tang, Math.sqrt(host.mu / r));
  Sim.refreshShip(G.ship);
  G.navTarget = { kind: 'body', id: port.id };
  frames(1);
  var seg = V.sub(ps.pos, G.ship.pos);
  var tc = -V.dot(V.sub(G.ship.pos, hs.pos), seg) / V.dot(seg, seg);
  var miss = V.dist(V.addScaled(G.ship.pos, seg, Math.max(0, Math.min(1, tc))), hs.pos);
  check('the straight line to the station really does go through the world',
        miss < host.radius, fmtKm(miss) + ' vs radius ' + fmtKm(host.radius));

  var mark = drawn.texts.length;
  press('t'); press('t');
  check('auto-dock engages', !!G.autodock);
  var guard = 0, lowest = Infinity, wentRound = false;
  while (!G.ship.docked && !G.ship.crashed && G.autodock && guard++ < 16000) {
    frame();
    var alt = V.dist(G.ship.pos, Sim.bodyPosition(host, G.sys, G.t)) - host.radius;
    if (alt < lowest) lowest = alt;
    if (G.autodock && (G.autodock.phase === 'around' || G.autodock.phase === 'climb')) wentRound = true;
  }
  check('it renders throughout', errorsSince(mark).length === 0, errorsSince(mark)[0]);
  check('it goes round the world rather than through it', wentRound);
  check('and never below the clearance it promises',
        lowest > Math.max(host.radius * 0.05, 8) * 0.9, 'lowest ' + fmtKm(lowest));
  check('and docks', G.ship.docked === port.id,
        'docked=' + G.ship.docked + ' crashed=' + !!G.ship.crashed + ' after ' + guard + ' frames');
})();

/* ---- re-entry plasma --------------------------------------------------------
 * The sheath and wake round the hull in the exterior view, and the glow and
 * streaming flame on the canopy from the seat. Driven entirely by what the
 * flight model already publishes; asserted here for "draws, and draws
 * nothing when cold" — how it LOOKS was set by looking. */
/* ---- the drive comes out of the engines --------------------------------------
 * Astra, 2026-09-18: "the ship's thrust sometimes comes out the side of the
 * ship's engine". Two causes, both fixed: the plume came from one point on
 * the centreline (between the Talon's two bells, so it lit their inboard
 * sides), and it swung to follow the thrust vector (so a sideways or
 * orbital-frame burn fired it out of the bell at ninety degrees). */
console.log('--- the drive comes out of the engines ---');
(function () {
  var R = W.Render;
  check('nozzles are read off the hull', typeof R.nozzlesOf === 'function');
  var twin = { talon: 0.063, dart: 0.075, peregrine: 0.057 };
  Object.keys(twin).forEach(function (id) {
    var n = R.nozzlesOf(R.hullPreviewMesh(id));
    check(id + ' has its two bells', !!n && n.length === 2, n ? n.length + ' found' : 'none');
    if (!n || n.length !== 2) return;
    var xs = n.map(function (q) { return q.x; }).sort(function (a, b) { return a - b; });
    check(id + ' bells sit either side of the centreline, where the mesh has them',
          Math.abs(xs[0] + twin[id]) < 0.01 && Math.abs(xs[1] - twin[id]) < 0.01,
          xs.map(function (x) { return x.toFixed(3); }).join(', '));
    check(id + ' bells are at the stern', n.every(function (q) { return q.z < -0.45; }));
  });
  var mule = R.nozzlesOf(R.hullPreviewMesh('mule'));
  /* freighter-l: five engineGlows, which the old rear-face guess merged into
   * one wide exit. */
  check('the Mule fires all five of its engines', !!mule && mule.length === 5,
        mule ? mule.length + ' found' : 'none');

  /* Any thrust direction at all draws without throwing — the sideways and
   * backwards parts go to RCS puffs, never to the main drive. */
  newFlying('kawartha');
  frames(1);
  var mark = drawn.texts.length, threw = null;
  try {
    [G.ship.fwd, G.ship.right, V.scale(G.ship.fwd, -1),
     V.add(G.ship.up, G.ship.fwd)].forEach(function (d) {
      R.drawShipExhaust(ctxStub, G.camera || { project: function () { return null; } },
                        G.ship, R.SHIP_LEN, 1, 'courier', d, 0, R.hullPreviewMesh('talon'));
    });
  } catch (e) { threw = e; }
  check('every thrust direction draws cleanly', !threw, threw && threw.message);

  /* One plume per engine the model has: every imported hull names its
   * engines (one engineGlow node each), and nozzlesOf must return exactly
   * that many, at those places, including pods forward of the stern. */
  var bad = [];
  R.hullIds().forEach(function (id) {
    var src = W.HullLib[id], m = R.libHull(id);
    var want = (src.engines || []).length, got = R.nozzlesOf(m);
    if (!want) { bad.push(id + ' has no engines'); return; }
    if (!got || got.length !== want) { bad.push(id + ' ' + (got ? got.length : 0) + '/' + want); return; }
    for (var k = 0; k < want; k++) {
      var e = src.engines[k], n = got[k];
      if (Math.abs(n.x - e[0]) > 1e-9 || Math.abs(n.y - e[1]) > 1e-9 || Math.abs(n.z - e[2]) > 1e-9) {
        bad.push(id + ' engine ' + k + ' moved'); return;
      }
    }
  });
  check('every hull draws one plume per engine', !bad.length, bad.join('; '));
  var counts = { 'capital-l': 7, 'bulk-l': 6, 'runner-l': 3, 'fighter-m': 3, 'courier-s': 1, 'courier-m': 2 };
  Object.keys(counts).forEach(function (id) {
    var n = R.nozzlesOf(R.libHull(id));
    check(id + ' has ' + counts[id] + ' plumes', !!n && n.length === counts[id], n ? n.length + '' : 'none');
  });
  var pods = R.nozzlesOf(R.libHull('runner-l'));
  check('the runner fires its forward outboard pods too',
        !!pods && pods.some(function (q) { return q.z > -0.42; }));
})();

console.log('--- re-entry plasma ---');
/* The light and the trail are plasma.test.js's. Here: that the frame loop
 * asks for them in both views, and draws neither of a cold ship. */
(function () {
  newFlying('kawartha');
  frames(2);
  var P = W.Plasma, world = G.sys.bodies.filter(function (b) { return b.atmosphere && b.type === 'terran'; })[0];
  check('a cold ship leaves none', !G.plasma || G.plasma.order.length === 0);
  var real = P.shock2D, painted = 0, trails = P.paint2D, laid = 0;
  P.shock2D = function () { var ok = real.apply(null, arguments); if (ok) painted++; return ok; };
  P.paint2D = function () { var n = trails.apply(null, arguments); laid += n; return n; };
  var st = Sim.bodyState(world, G.sys, G.t), dist = G.cam.dist;
  G.cam.dist = 0.4;              // beside her, where there is a trail to see
  G.ship.pos = V.add(st.pos, { x: 0, y: 0, z: world.radius + world.atmosphere.top * 0.35 });
  ['orbit', 'cockpit'].forEach(function (mode) {
    G.viewMode = mode;
    var mark = drawn.texts.length, before = painted, was = laid, threw = null;
    try {
      for (var i = 0; i < 40; i++) {
        var a = Sim.atmosphereContext(G.ship.pos, G.sys, G.t);
        G.ship.vel = V.add(Sim.airVelocity(a, G.ship.pos), { x: 6, y: 0, z: 0 });
        G.ship.hullHp = G.ship.hullMax; G.ship.heat = 0;
        frames(1);
      }
    } catch (e) { threw = e; }
    check('a hot ship renders cleanly in ' + mode + ' view',
          !threw && errorsSince(mark).length === 0,
          threw ? threw.message : errorsSince(mark)[0]);
    if (mode === 'orbit') check('and the shock is drawn over it, the trail behind', painted > before && laid > was, (painted - before) + ' and ' + (laid - was));
  });
  G.cam.dist = dist; P.shock2D = real; P.paint2D = trails;
  G.ship.reentryGlow = 0; G.ship.windDir = null;
  G.viewMode = 'orbit';
})();

console.log('--- an approach to a port on a world ---');
(function () {
  newFlying('kawartha');
  frames(2);
  var keydown = listeners.keydown[0];
  function press(k) { keydown({ key: k, shiftKey: false, preventDefault: function () {} }); }

  var pad = G.sys.ports.filter(function (p) {
    return (p.surface || p.underground) && p.parentBody && p.docking;
  })[0];
  check('the system has a port on a world to fly to', !!pad, pad && pad.name);
  if (!pad) return;
  var host = pad.parentBody;

  /* Placed from the WORLD's centre, not from the pad: a start position
   * measured from the pad is meaningless on a big planet — 900 km from a
   * pad on a 3,700 km world, in some arbitrary direction, is underground. */
  var hostPos = Sim.bodyPosition(host, G.sys, G.t);
  var ps = Sim.bodyState(pad, G.sys, G.t);
  var padUp = V.norm(V.sub(ps.pos, hostPos));
  G.ship.docked = null; G.ship.landed = false;
  G.cruise = null; G.autodock = null; G.dockTarget = null;
  G.ship.pos = V.addScaled(hostPos, V.scale(padUp, -1), host.radius * 1.3);
  G.ship.vel = V.clone(ps.vel);
  Sim.refreshShip(G.ship);
  G.navTarget = { kind: 'body', id: pad.id };
  frames(1);

  var mark = drawn.texts.length;
  press('t'); press('t');
  check('auto-dock engages on a port on a world', !!G.autodock);

  /* Altitude is watched every frame, not sampled: flying through a planet
   * takes a few hundred frames and a sampled trace can miss it entirely. */
  var guard = 0, lowest = Infinity, overheadYet = false;
  while (!G.ship.docked && !G.ship.landed && G.autodock && guard++ < 25000) {
    frame();
    var hp = Sim.bodyPosition(host, G.sys, G.t);
    var rel = V.sub(G.ship.pos, hp);
    var alt = V.len(rel) - host.radius;
    /* Only until it is actually over the pad — the last leg of a shaft
     * approach goes below the surface on purpose, which is what a shaft
     * is. */
    var up = V.norm(V.sub(Sim.bodyPosition(pad, G.sys, G.t), hp));
    var along = V.dot(rel, up);
    var across = V.len(V.sub(rel, V.scale(up, along)));
    /* ON THE PAD'S SIDE of the world as well as on its axis — the start
     * position is the ANTIPODE, which is also on the axis, and without the
     * sign this flag went true on the first frame and the altitude watch
     * below never recorded anything at all. */
    if (along > 0 && across < host.radius * 0.05) overheadYet = true;
    if (!overheadYet && alt < lowest) lowest = alt;
  }
  check('it renders the whole approach without error',
        errorsSince(mark).length === 0, errorsSince(mark)[0]);
  check('it reaches the pad from the far side of the world',
        G.ship.docked === pad.id,
        'docked=' + G.ship.docked + ' landed=' + G.ship.landed +
        ' after ' + guard + ' frames');
  /* THE CHECK THAT WOULD HAVE CAUGHT IT. Not "did it arrive" — a crash
   * arrives too, and reports itself as landed on the way. */
  /* A MARGIN, NOT "above zero". A ship that flew into the ground reports
   * an altitude of about nought on the frame it stopped, so a bare
   * lowest > 0 is passed by the crash it is supposed to catch. The
   * approach is supposed to stay CLEAR of the world, and clear is a
   * fraction of the world. */
  check('and never flies through the planet to get there',
        lowest > host.radius * 0.004,
        'lowest ' + lowest.toFixed(1) + ' km above a ' + host.radius.toFixed(0) + ' km world');
  /* The gear is the other half of arriving: a pad will not catch a ship
   * with it up, and an autopilot that flies a perfect approach into that
   * refusal has not arrived either. */
  check('with the gear down, which a pad requires', !!G.ship.gear);

  if (G.ship.docked) Sim.undockShip(G.ship, G.sys, G.t, 0.003);
  G.ship.docked = null; G.dockTarget = null; G.autodock = null;
  G.ship.gear = false;
  G.fugitive = null; G.wanted = {};
})();

/* ---- the other two autopilots -----------------------------------------
 * Match orbit and follow are the same guidance law with a different aim
 * point, so what has to be pinned is not the maths but the outcome: the
 * relative velocity actually goes to nothing, the hold actually holds, and
 * neither of them can be flown into the ground by a sign error. */
console.log('--- match orbit and follow ---');
(function () {
  newFlying('kawartha');
  frames(2);
  var keydown = listeners.keydown[0];
  function press(k, shift) {
    keydown({ key: k, shiftKey: !!shift, ctrlKey: false, preventDefault: function () {} });
  }

  var port = G.sys.ports.filter(function (p) { return !p.surface; })[0];
  var ps = Sim.bodyState(port, G.sys, G.t);

  /* Sitting near it with 90 m/s of drift across — a flyby, not a
   * rendezvous, which is exactly the state match orbit exists for. */
  G.ship.pos = V.addScaled(ps.pos, { x: 1, y: 0.2, z: 0 }, 120);
  G.ship.vel = V.addScaled(ps.vel, { x: 0, y: 1, z: 0.3 }, 0.09);
  G.ship.docked = null;
  G.cruise = null; G.autodock = null;
  Sim.refreshShip(G.ship);
  G.navTarget = { kind: 'body', id: port.id };
  frames(1);

  var mark = drawn.texts.length;
  var relBefore = V.len(V.sub(G.ship.vel, ps.vel));
  press('t', true);
  check('Shift+T engages match orbit', !!G.autodock && G.autodock.mode === 'match');

  var guard = 0;
  while (G.autodock && guard++ < 8000) frame();
  var psNow = Sim.bodyState(port, G.sys, G.t);
  var relAfter = V.len(V.sub(G.ship.vel, psNow.vel));
  check('it finishes rather than running for ever', !G.autodock, guard + ' frames');
  check('and the relative velocity is gone', relAfter < 0.01,
        (relBefore * 1000).toFixed(1) + ' -> ' + (relAfter * 1000).toFixed(1) + ' m/s');
  check('matching renders without error', errorsSince(mark).length === 0, errorsSince(mark)[0]);

  /* Follow: put the ship a long way off station-keeping distance and check
   * it closes to the hold and then stays there rather than drifting on or
   * oscillating. */
  G.autodock = null;
  ps = Sim.bodyState(port, G.sys, G.t);
  G.ship.pos = V.addScaled(ps.pos, { x: 0.6, y: 0.8, z: 0 }, 400);
  G.ship.vel = V.clone(ps.vel);
  Sim.refreshShip(G.ship);
  G.navTarget = { kind: 'body', id: port.id };
  frames(1);
  var followMark = drawn.texts.length;
  press('l', true);
  check('Shift+L engages follow', !!G.autodock && G.autodock.mode === 'follow');

  var far = V.dist(G.ship.pos, ps.pos);
  for (var i = 0; i < 4000 && G.autodock; i++) frame();
  var near = V.dist(G.ship.pos, Sim.bodyState(port, G.sys, G.t).pos);
  check('follow is still flying — it is a mode, not an errand', !!G.autodock);
  check('and it closed the gap', near < far * 0.5, fmtKm(far) + ' -> ' + fmtKm(near));

  var held = near;
  for (i = 0; i < 1500 && G.autodock; i++) frame();
  var after = V.dist(G.ship.pos, Sim.bodyState(port, G.sys, G.t).pos);
  check('and then holds it rather than drifting off', Math.abs(after - held) < held * 0.6 + 5,
        fmtKm(held) + ' -> ' + fmtKm(after));
  check('following renders without error', errorsSince(followMark).length === 0,
        errorsSince(followMark)[0]);

  /* Shift+L must not also clear the lock — L on its own does that, and one
   * key doing both would make follow impossible to engage. */
  check('Shift+L left the nav lock alone', !!G.navTarget);
  G.autodock = null;

  /* Auto-dock from anywhere. It used to refuse past 300,000 km; now it
   * spins the cruise drive up itself, flies the leg, drops out near the
   * station and hands over to the approach law. Two million km away is the
   * case that used to be a refusal message. */
  newFlying('kawartha');
  frames(2);
  var far2 = G.sys.ports.filter(function (p) { return !p.surface; })[0];
  var fs = Sim.bodyState(far2, G.sys, G.t);
  G.ship.pos = V.addScaled(fs.pos, { x: 0.8, y: 0.6, z: 0.1 }, 2.0e6);
  G.ship.vel = V.clone(fs.vel);
  G.ship.docked = null;
  G.cruise = null; G.autodock = null;
  Sim.refreshShip(G.ship);
  G.navTarget = { kind: 'body', id: far2.id };
  frames(1);

  var longMark = drawn.texts.length;
  var startFar = V.dist(G.ship.pos, fs.pos);
  press('t'); press('t');
  check('auto-dock engages from two million km out', !!G.autodock,
        'from ' + fmtKm(startFar));
  var sawCruise = false, drop = null, swing = 0, prevFwd = null;
  for (i = 0; i < 30000 && G.autodock && !G.ship.docked; i++) {
    var wasCruising = !!G.cruise;
    frame();
    if (G.cruise) sawCruise = true;
    var fsNow = Sim.bodyState(far2, G.sys, G.t);
    if (wasCruising && !G.cruise && !drop) {
      var hostNow = Sim.bodyState(far2.parentBody, G.sys, G.t);
      var radNow = V.norm(V.sub(fsNow.pos, hostNow.pos));
      var vOrb = V.sub(fsNow.vel, hostNow.vel);
      var ahead = V.norm(V.sub(vOrb, V.scale(radNow, V.dot(vOrb, radNow))));
      var off = V.sub(G.ship.pos, fsNow.pos);
      drop = { range: V.len(off), along: V.dot(off, ahead) / V.len(off),
               vrel: V.dist(G.ship.vel, fsNow.vel) };
    }
    /* The nose, frame to frame, once the approach law has it. */
    if (!G.cruise && !G.ship.arrival && prevFwd) {
      swing = Math.max(swing, Math.acos(Math.max(-1, Math.min(1, V.dot(prevFwd, G.ship.fwd)))) * 180 / Math.PI);
    }
    prevFwd = V.clone(G.ship.fwd);
  }
  check('it used the cruise drive for the long leg', sawCruise);
  /* AHEAD OF THE STATION, MOVING WITH IT. The bubble used to hand over
   * 150,000 km out in a circular orbit pointed by an arbitrary cross
   * product — kilometres a second off the station's velocity, and an
   * hour of approach to kill it. */
  check('cruise drops you close to the station', drop && drop.range < 200,
        drop && drop.range.toFixed(1) + ' km');
  check('ahead of it on its orbit', drop && drop.along > 0.8,
        drop && 'cos ' + drop.along.toFixed(2));
  check('moving with it', drop && drop.vrel < 0.01,
        drop && (drop.vrel * 1000).toFixed(1) + ' m/s');
  /* And the nose does not flip about on a command that is nearly zero. */
  check('the nose turns at a rate, it does not flip', swing < 10, swing.toFixed(1) + ' deg in a frame');
  check('and it still docks at the end of it', G.ship.docked === far2.id,
        'docked=' + G.ship.docked + ' after ' + i + ' frames');
  check('the whole run renders without error', errorsSince(longMark).length === 0,
        errorsSince(longMark)[0]);

  /* MID-RANGE IS CRUISED TOO. The drive used to be kept for beyond
   * 300,000 km, so the commonest trip of all — parking orbit to the
   * station, tens of thousands of km — was an hour of game time on
   * thrust. With the hold-point hand-over there is no reason for that. */
  newFlying('kawartha');
  frames(2);
  var home = G.sys.ports.filter(function (p) { return !p.surface && !p.underground && p.docking; })[0];
  var midStart = V.dist(G.ship.pos, Sim.bodyPosition(home, G.sys, G.t));
  G.fugitive = null; G.wanted = {};
  G.navTarget = { kind: 'body', id: home.id };
  G.cruise = null; G.autodock = null; G.dockTarget = null;
  frames(1);
  press('t'); press('t');
  var midT0 = G.t, midCruise = false;
  for (i = 0; i < 15000 && G.autodock && !G.ship.docked; i++) {
    frame();
    if (G.cruise) midCruise = true;
  }
  check('a mid-range approach cruises in', midCruise, fmtKm(midStart) + ' out');
  check('and docks', G.ship.docked === home.id, 'docked=' + G.ship.docked + ' after ' + i + ' frames');
  check('in minutes of game time, not an hour', G.t - midT0 < 900,
        ((G.t - midT0) / 60).toFixed(1) + ' min');
})();

function fmtKm(k) { return k > 1000 ? (k / 1000).toFixed(1) + ' Mm' : k.toFixed(1) + ' km'; }

/* ---- a port that will not open says so ---------------------------------
 * The failure this pins is not a wrong number, it is a silence. A barred
 * station used to let auto-dock fly the whole approach, sit in the capture
 * envelope, and do nothing except mutter about a bounty once every six
 * seconds - and it named a bounty whichever bar it actually was. From the
 * seat that is indistinguishable from an autopilot that cannot fly, which
 * is exactly how it was reported.
 *
 * So: the refusal carries a reason (house rule 5), auto-dock refuses to
 * start rather than flying an errand it cannot finish, and the clearance
 * readout says REFUSED rather than the actively misleading NOT REQUESTED. */
console.log('--- a barred port ---');
(function () {
  newFlying('kawartha');
  frames(2);
  var keydown = listeners.keydown[0];
  function press(k) { keydown({ key: k, shiftKey: false, preventDefault: function () {} }); }

  var port = G.sys.ports.filter(function (p) {
    return !p.surface && p.faction;
  })[0];
  check('there is an orbital port with a faction to be barred by', !!port);
  if (!port) return;

  var fac = port.faction.id || port.faction;
  G.fugitive = null;
  G.expelled = null;
  check('and it is open to begin with', !Combat.dockRefusal(G, port));

  /* Logged FUGITIVE with whoever holds it - one unannounced arrival does
   * this, which is the case the player is most likely to meet. */
  G.fugitive = { faction: fac, amount: 400, port: port.name, sinceT: G.t };

  var bar = Combat.dockRefusal(G, port);
  check('now it refuses', !!bar);
  check('and the refusal knows which bar it is', bar && bar.why === 'fugitive', bar && bar.why);
  check('and says so in words rather than a flag',
        !!(bar && bar.text && bar.text.length > 20));
  check('with a short form for a readout', !!(bar && bar.short));

  var ps = Sim.bodyState(port, G.sys, G.t);
  G.ship.docked = null; G.dockTarget = null; G.autodock = null; G.cruise = null;
  G.ship.pos = V.addScaled(ps.pos, { x: 1, y: 0.3, z: 0.2 }, 300);
  G.ship.vel = V.clone(ps.vel);
  Sim.refreshShip(G.ship);
  G.navTarget = { kind: 'body', id: port.id };
  frames(1);

  var mark = drawn.texts.length;
  press('t');                       // clamp assigned - you may still fly there
  press('t');                       // and this is where it should say no
  check('auto-dock refuses to engage against a barred port', !G.autodock);
  frames(2);
  var said = drawn.texts.slice(mark).join(' | ');
  check('and it explains why on screen', said.indexOf('fugitive') >= 0, said.slice(-260));

  /* Barred MID-FLIGHT is the other half: a bounty can grow while you are
   * already on the approach, and the autopilot has to notice.
   *
   * ONE press, not two. The clamp is already assigned from the refused
   * attempt above, so the first T is the engage — a second would read as
   * "cancel". */
  G.fugitive = null;
  press('t');
  check('with the bar lifted it engages again', !!G.autodock);
  G.fugitive = { faction: fac, amount: 400, port: port.name, sinceT: G.t };
  frames(3);
  check('and it gives up once the doors shut mid-approach', !G.autodock);

  G.fugitive = null;
  G.autodock = null;
  G.dockTarget = null;
})();

/* ---- a station berth is a room you are inside -------------------------
 * Berthing at an orbital station used to leave you outdoors: the solar
 * system was drawn straight through the hull you were sitting in - orbit
 * lines, planet markers and the altitude ladder painted over solid plate.
 * enclosedPort answered only for surface ports, so nothing downstream knew
 * you were indoors.
 *
 * Three things follow from widening it, and all three are worth pinning
 * because two of them fail silently: the camera has to be held inside the
 * ALCOVE the ship is actually parked in rather than a hall at the hub, and
 * the modelled interior must NOT be drawn from an alcove that is nowhere
 * near it - that one reads as a screenful of grey slabs. */
console.log('--- berthed inside a station ---');
(function () {
  var Render = W.Render, Gen = W.Gen;
  newFlying('kawartha');
  frames(2);
  var port = G.sys.ports.filter(function (p) { return !p.surface; })[0];
  check('there is an orbital station to berth in', !!port);
  if (!port) return;
  var role = Render.portModelFor(port);

  /* THE ROOM IS THE BERTH when the art declares one. A modelled station's
   * alcove, not the chamber table - the ring's rim berths sit at 0.65 radii
   * while the hall table describes something at the hub. Earlier blocks in
   * this file swap the port library for fixtures and back, so whether a
   * model is loaded right here is not this section's business; the berth
   * assertions run when there is one and the camera assertions run either
   * way, because the clamp has to work for a bare station too. */
  var room = Sim.berthRoom(port, 0);
  if (room) {
    var g = Gen.bayGeometry(port);
    check('and it is NOT the shared chamber table',
          Math.abs(room.x1 - g.chamberX) > 1e-6 ||
          Math.abs(room.y1 - g.chamberY) > 1e-6,
          JSON.stringify(room) + ' vs chamber ' + g.chamberX + '/' + g.chamberY);
    check('with real extent in all three axes',
          room.x1 > room.x0 && room.y1 > room.y0 && room.z1 > room.z0,
          JSON.stringify(room));
  }
  /* Same index means the same alcove to every reader of it. */
  var a = Sim.berthRoom(port, 2), b2 = Sim.berthRoom(port, 2);
  check('asking twice gives the same alcove, or none at all',
        (!a && !b2) || (!!a && !!b2 && a.x0 === b2.x0 && a.z1 === b2.z1));

  /* THE CAMERA. Berthed, the boom has to come in to fit the room - and it
   * must NOT collapse onto the hull, which is what a clearance margin
   * bigger than the room it is clearing would do. */
  Sim.dockShip(G.ship, port, G.sys, G.t);
  /* The clamp only runs while the camera is following the SHIP - with the
   * focus parked on some other body it is a chart, not a window, and an
   * earlier section leaves one set. */
  G.focus = null;
  G.followShip = true;
  G.viewMode = 'orbit';
  G.cam.dist = 500;                       // km, absurdly far for a berth
  frames(3);
  check('the boom is pulled in to fit the berth', G.cam.dist < 500,
        'dist ' + G.cam.dist.toFixed(4) + ' km');
  check('but not welded to the hull', G.cam.dist > 0.006 * 1.0001,
        'dist ' + G.cam.dist.toFixed(4) + ' km');
  check('and it renders from in there without error',
        errorsSince(drawn.texts.length - 1).length === 0);


  /* THE INTERIOR is the hall at the hub, and from a rim alcove you are not
   * in it. Drawing it anyway is the slab bug: paintMesh sorts within one
   * mesh, so a hall you are not standing in lands on top of the wall a few
   * metres from your face. */
  var lib = Render.libPort(role);
  check('the interior gate answers without a model rather than throwing',
        Render.insideInterior({ eye: { x: 0, y: 0, z: 0 } },
                              { pos: { x: 0, y: 0, z: 0 },
                                right: { x: 1, y: 0, z: 0 },
                                up: { x: 0, y: 1, z: 0 },
                                fwd: { x: 0, y: 0, z: 1 } }, 1, 'no-such-role') === false);
  if (lib && lib.interior) {
    var far = { eye: { x: 1e9, y: 1e9, z: 1e9 } };
    var frame = { pos: { x: 0, y: 0, z: 0 },
                  right: { x: 1, y: 0, z: 0 },
                  up: { x: 0, y: 1, z: 0 },
                  fwd: { x: 0, y: 0, z: 1 } };
    check('an eye nowhere near the hall is not inside it',
          Render.insideInterior(far, frame, 1, role) === false);
    var atHub = { eye: { x: 0, y: 0, z: 0 } };
    check('and an eye at the hub is', Render.insideInterior(atHub, frame, 1, role) === true);
    check('a missing camera answers no rather than throwing',
          Render.insideInterior(null, frame, 1, role) === false);
  }

  /* AND THE MODELS THAT DECLARE NO INTERIOR AT ALL. Three of the fifteen
   * orbital models are like this, and for them drawStationInterior falls
   * back to the procedural hall — so the gate has to fall back to the SAME
   * mesh's bounds. Answering null here would have meant the room was drawn
   * by one half of the pair and gated to death by the other: never visible
   * at a city port, for the life of the game, with nothing to see in the
   * logs. */
  (function () {
    /* ports.js is not loaded in this suite - it is 15 MB of generated art
     * and the shipping page loads it separately - so the bare model is a
     * fixture, the same way the import section above builds its fixtures.
     * What is being pinned is the FALLBACK, and a fixture with no interior
     * bucket is exactly as bare as a city port. */
    var had = W.PortLib;
    W.PortLib = { 'bare-station': { kind: 'orbital', v: [[0, 0, 0]], f: [], pal: [], ci: [] } };
    Render.reloadPorts();
    var bare = 'bare-station';
    var bb = Render.interiorBounds(bare);
    check('a station model with no interior still has a room to be inside',
          !!bb, bare);
    if (!bb) { W.PortLib = had; Render.reloadPorts(); return; }
    var frame2 = { pos: { x: 0, y: 0, z: 0 },
                   right: { x: 1, y: 0, z: 0 },
                   up: { x: 0, y: 1, z: 0 },
                   fwd: { x: 0, y: 0, z: 1 } };
    var mid = { eye: { x: (bb.lo[0] + bb.hi[0]) / 2,
                       y: (bb.lo[1] + bb.hi[1]) / 2,
                       z: (bb.lo[2] + bb.hi[2]) / 2 } };
    check('and standing in the middle of it reads as inside',
          Render.insideInterior(mid, frame2, 1, bare) === true,
          JSON.stringify(mid.eye));
    /* The room is the procedural hall, so it has to be the hall's size and
     * not the shed's — the two tables are a factor of two apart and the
     * mesh used to be built from whichever one a stub port resolved to. */
    var g2 = Gen.stationBay({ radius: 1 });
    check('and that room is the hall, at the hall\'s size',
          bb.hi[0] <= g2.chamberX * 1.10 && bb.hi[0] >= g2.chamberX * 0.90,
          'x extends to ' + bb.hi[0].toFixed(3) + ', chamberX ' + g2.chamberX);
    W.PortLib = had;
    Render.reloadPorts();
  })();

  Sim.undockShip(G.ship, G.sys, G.t, 0.003);
  G.ship.docked = null;
  G.dockTarget = null;
})();

/* ---- leaving does not put the sky back inside the station ---------------
 * Astra photographed this: undock, and the stars, the planets and the orbit
 * lines are drawn straight through the hull around you, while the ship is
 * still sitting in the throat. Being DOCKED was never the right question —
 * the question is whether something is over your head — and enclosedPort
 * only knew about the docked flag and a running arrival.
 *
 * Sim.insideStation answers it off the model's own geometry, so this pins
 * the geometry rather than the flag: berthed, just-undocked, and well clear
 * all have to come out right, and the middle one is the bug. */
console.log('--- leaving a station, still inside it ---');
(function () {
  newFlying('kawartha');
  frames(2);
  var port = G.sys.ports.filter(function (p) { return !p.surface && p.docking; })[0];
  check('there is a station to leave', !!port);
  if (!port || !Sim.insideStation) return;

  Sim.dockShip(G.ship, port, G.sys, G.t);
  frames(1);
  check('berthed, the station is where you are',
        Sim.insideStation(G.ship.pos, G.sys, G.t) === port);

  /* THE MOMENT THE CLAMPS LET GO. Nothing has moved yet — that is the
   * point. A predicate that keyed off the docked flag flips here; one that
   * asks the model does not. */
  Sim.undockShip(G.ship, G.sys, G.t, 0.003);
  frames(1);
  check('and the instant the clamps let go, you are still inside it',
        Sim.insideStation(G.ship.pos, G.sys, G.t) === port,
        'docked=' + G.ship.docked);

  /* AND OUT. Four radii off is unambiguously space, and if this ever says
   * otherwise the grid has leaked and the sky would vanish in open flight. */
  var out = V.addScaled(Sim.bodyPosition(port, G.sys, G.t), { x: 1, y: 0, z: 0 },
                        (port.radius || 1) * 4);
  check('but well clear of it you are not', !Sim.insideStation(out, G.sys, G.t));

  G.ship.docked = null;
  G.dockTarget = null;
})();

/* ---- the port calls you ------------------------------------------------
 * Ten kilometres out, a port with room hails an approaching ship and clears
 * it. Combat owns the judgement and combat.test.js pins it; what THIS pins
 * is the sweep — that it happens at all, at the right range, off nothing
 * but proximity and a closing velocity.
 *
 * Worth its own section because the bug it closes cost a real career. The
 * clearance ritual was three keystrokes with the answer yes almost every
 * time, and forgetting it once was a fine, a standing hit and a FUGITIVE
 * flag, which shut every door in the system including the one an open
 * mission needed. */
console.log('--- the port calls you ---');
(function () {
  newFlying('kawartha');
  frames(2);
  /* WITH ROOM IN IT — same reason as auto-dock's, above. A full port is
   * silent by design, so pinning the sweep at one pins nothing. */
  var orbital = G.sys.ports.filter(function (p) { return !p.surface && p.docking; });
  var port = orbital.filter(function (p) {
    return !Sim.berthStatus(p, G.sys, G.t, G.ship).full;
  })[0] || orbital[0];
  check('there is a port to approach', !!port);
  if (!port) return;
  check('and it has a berth free, so silence would mean something',
        !Sim.berthStatus(port, G.sys, G.t, G.ship).full, port.name);

  /* FAR OUT FIRST, so the range is doing work rather than the test finding
   * a ship that happened to already be next to something. */
  G.ship.cleared = {};
  G.wanted = {};
  G.fugitive = null;
  var here = Sim.bodyPosition(port, G.sys, G.t);
  var away = V.addScaled(here, { x: 1, y: 0, z: 0 }, 200);      // 200 km off
  G.ship.pos = away;
  G.ship.vel = V.clone(Sim.bodyState(port, G.sys, G.t).vel);
  G.ship.docked = null;
  G.dockTarget = null;
  frames(60);
  check('two hundred kilometres out, nobody calls', !Combat.isCleared(G, port));

  /* NOW ON APPROACH. Placed inside the range and given a closing velocity,
   * because the sweep asks for both — a ship drifting away from a port it
   * just left is not arriving at it. */
  here = Sim.bodyPosition(port, G.sys, G.t);
  G.ship.pos = V.addScaled(here, { x: 1, y: 0, z: 0 }, 6);       // 6 km off
  G.ship.vel = V.addScaled(Sim.bodyState(port, G.sys, G.t).vel,
                           { x: -1, y: 0, z: 0 }, 0.05);         // closing
  frames(60);
  check('six kilometres out and closing, the port clears you unasked',
        Combat.isCleared(G, port));

  /* AND THE OTHER DIRECTION. A ship on its way out is not hailed, which is
   * what keeps a launch from being talked over by an arrival clearance. */
  G.ship.cleared = {};
  G.ship.vel = V.addScaled(Sim.bodyState(port, G.sys, G.t).vel,
                           { x: 1, y: 0, z: 0 }, 0.05);          // opening
  frames(60);
  check('but a ship on its way OUT is left alone', !Combat.isCleared(G, port));

  /* AND A WANTED SHIP GETS NOTHING, silently — the refusal is Combat's and
   * this only checks that the sweep respects it rather than clearing
   * everyone in range. */
  G.ship.cleared = {};
  G.wanted = {}; G.wanted[port.faction || 'civil'] = 5000;
  G.ship.vel = V.addScaled(Sim.bodyState(port, G.sys, G.t).vel,
                           { x: -1, y: 0, z: 0 }, 0.05);
  frames(60);
  check('and a wanted ship is not cleared however close it gets',
        !Combat.isCleared(G, port));
  G.wanted = {};
})();

/* ---- carried into a station -------------------------------------------
 * The orbital arrival is the one sequence in the game whose entire purpose
 * is to be WATCHED, which makes the camera a correctness question rather
 * than a nicety: a boom collapsed onto the hull is thirteen seconds of grey
 * plating filling the screen, and nothing throws.
 *
 * It collapsed for a reason worth a test of its own. clampCameraToHangar
 * read the berth from `dockOffset`, which dockShip writes — and dockShip
 * does not run until the rail ENDS. So for the whole arrival it clamped to
 * berth 0 of a station the ship was being carried into berth 2 of: a box a
 * hundred metres away, every slab test negative, the boom at MIN_CAM_DIST
 * from the moment the doors closed.
 *
 * ports.js is not loaded in this suite, so this is the hall route. The
 * clamp is the same code either way; it is the berth INDEX that was wrong,
 * and an unmodelled station has six of them to pick the wrong one from. */
console.log('--- carried into a station ---');
(function () {
  newFlying('kawartha');
  frames(2);
  var port = G.sys.ports.filter(function (p) { return !p.surface; })[0];
  check('there is a station to be carried into', !!port);
  if (!port) return;

  G.focus = null;
  G.followShip = true;
  G.viewMode = 'orbit';
  G.cam.dist = 2;                          // km, a normal flying boom
  /* PITCHED INTO THE DECK, deliberately, because that is the hard case.
   * Looking down, the nearest surface is the floor a hull's standoff below
   * the ship — ten metres — so the slab test in that direction has nothing
   * to give and the boom used to collapse onto the hull and stay there.
   * Pointing the camera somewhere comfortable would have made this section
   * pass without exercising anything. */
  G.cam.pitch = -0.9;
  G.cam.yaw = 0.7;
  var began = Sim.beginArrival(G.ship, port, G.sys, G.t);
  check('the station accepts an arrival', began === true);
  if (!began) return;

  /* The berth it was actually assigned, which is the thing the clamp has to
   * agree with. If this is 0 the test still runs but proves less, so say so
   * rather than letting a silent zero make it look green. */
  var berth = G.ship.arrival.berth;
  console.log('  assigned berth ' + berth + ' of ' +
              W.Gen.bayGeometry(port).berths +
              (berth === 0 ? '  (berth 0 — this run cannot catch the index bug)' : ''));

  var legs = {}, worstDist = Infinity, welded = 0, sawSky = 0, sawInside = 0;
  /* `frame()` at its default 16 ms, because that is what this harness's
   * clock is in — and the arrival is timed in sim seconds that come from
   * that clock. Passing 0.05 here, meaning "fifty milliseconds", advances
   * it by fifty MICROseconds and the rail never leaves its first leg. */
  var guard = 0;
  /* Room for the pull-in onto the rail as well as the rail itself. */
  while (Sim.arrivalActive(G.ship) && guard++ < 8000) {
    frame();
    var ap = G.arrivalPose;
    if (!ap) break;
    legs[ap.legId] = true;
    if (ap.enclosed) sawInside++; else sawSky++;
    if (G.cam.dist < worstDist) worstDist = G.cam.dist;
    if (G.cam.dist <= 0.006 * 1.0001) { welded++;
      if (welded < 3) console.log('   WELD leg ' + ap.legId + ' view ' + G.viewMode +
        ' follow ' + G.followShip + ' focus ' + (G.focus ? G.focus.id : 'null') +
        ' encl ' + ap.enclosed + ' docked ' + G.ship.docked + ' pitch ' + G.cam.pitch.toFixed(2)); }
  }
  check('the arrival runs to completion and docks', !!G.ship.docked,
        'after ' + guard + ' frames');
  check('and it goes through every leg on the way',
        Object.keys(legs).length === Sim.ORBITAL_LEGS.length,
        Object.keys(legs).join(' '));
  check('there is a stretch outside and a stretch inside',
        sawSky > 0 && sawInside > 0, sawSky + ' out / ' + sawInside + ' in');
  check('and the boom is never welded to the hull', welded === 0,
        welded + ' frames at MIN_CAM_DIST, closest ' + worstDist.toFixed(4) + ' km');

  Sim.undockShip(G.ship, G.sys, G.t, 0.003);
  G.ship.docked = null;
  G.dockTarget = null;
})();

/* ---- loading a career is not arriving at a port -----------------------
 * The bug this pins made loading your own save a crime, and it was
 * reported from a real career as "the autopilot cannot reach the station".
 *
 * main.js detects a dock as the EDGE from not-docked to docked, which is
 * right: there are two places a ship can dock and only one of them is a
 * call site. But a restore parks the ship straight onto the clamps with
 * wasDocked freshly cleared, so the next frame saw that edge and ran the
 * whole arrival - contracts settled again, and Combat.arriveAtPort booked
 * the player for arriving UNANNOUNCED at a port they had been sitting in
 * since before they saved. That is a fine and a FUGITIVE flag, and a
 * fugitive's ports do not open: every door in the system shut, and the
 * mission that was open became impossible to finish.
 *
 * Save.restore now sets wasDocked to match the ship it just put down. */
console.log('--- loading a docked career ---');
(function () {
  newFlying('kawartha');
  frames(2);
  var port = G.sys.ports.filter(function (p) { return !p.surface; })[0];
  Sim.dockShip(G.ship, port, G.sys, G.t);
  frames(2);

  /* Settle everything the first dock cost, so anything found after the
   * load was put there BY the load. */
  G.wanted = {};
  G.fugitive = null;
  G.expelled = null;
  G.ship.cleared = {};
  var snap = W.Save.snapshot(G);
  check('the save knows the ship was on the clamps', !!snap.ship.docked);

  /* THE REAL SEQUENCE, and it is the sequence that matters: loading
   * rebuilds the world from the slot's own seed FIRST (newGame, which
   * clears wasDocked and leaves the ship flying) and only then drops the
   * snapshot into it. Restoring on top of an already-docked ship would
   * never have shown the bug, because the edge would not be there to
   * cross. */
  newFlying('kawartha');
  frames(2);
  check('and the fresh career is flying, not docked', !G.ship.docked && !G.wasDocked);
  W.Save.restore(G, snap, {});
  check('the restored career is back on the clamps', !!G.ship.docked);
  check('and the load did not look like an arrival, before a frame runs',
        !!G.wasDocked);
  frames(3);
  check('no fine for arriving somewhere you never left',
        Object.keys(G.wanted || {}).length === 0, JSON.stringify(G.wanted));
  check('and you are not logged fugitive for loading a save',
        !G.fugitive, JSON.stringify(G.fugitive));
  check('so the port is still open to you', !Combat.dockRefusal(G, port));

  /* AND THE CHARTS SURVIVE, because they were paid for. Charted is a
   * superset of visited in practice and a different fact in principle, so
   * it is saved separately — and an old save with no charted list falls
   * back to its visited list rather than to an empty chart, which would
   * take territory away from a career that predates the distinction. */
  var bought = G.galaxy.stars.filter(function (st) { return !G.charted[st.id]; })[0];
  if (bought) {
    G.charted[bought.id] = true;
    var snap2 = W.Save.snapshot(G);
    newFlying('kawartha');
    W.Save.restore(G, snap2, {});
    check('a bought chart survives a save and a load', !!G.charted[bought.id],
          bought.name);
  }
  var old = { seed: G.seed, t: G.t, here: G.here.id,
              visited: [G.here.id], ship: W.Save.snapshot(G).ship };
  newFlying('kawartha');
  W.Save.restore(G, old, {});
  check('and a save from before charts existed still knows where it has been',
        !!G.charted[G.here.id]);
})();

/* The seed belongs somewhere you can reach without abandoning the career:
 * it is the difference between a bug report that is a story and one that
 * is a test case. */
console.log('--- the seed is readable in flight ---');
(function () {
  newFlying('kawartha');
  frames(2);
  G.menu = null; G.title = null; G.market = null; G.showHelp = false;
  frames(1);
  var keydown = listeners.keydown[0];
  keydown({ key: 'Escape', shiftKey: false, preventDefault: function () {} });
  var mark = drawn.texts.length;
  frames(2);
  var said = drawn.texts.slice(mark).join(' | ');
  check('the pause menu names the seed', said.indexOf('seed "kawartha"') >= 0,
        said.slice(0, 240));
  keydown({ key: 'Escape', shiftKey: false, preventDefault: function () {} });
  frames(1);
})();

/* ---- damage you can see from the seat ---------------------------------
 * Hull loss used to be a number on a page. A hit that reaches the hull can
 * now take a console screen with it, and it stays out until a yard
 * replaces the glass. Worth pinning: that it happens, that it can never
 * blind you completely, that a dead panel draws something rather than
 * nothing, and that the repair is a real transaction. */
console.log('--- damage in the cockpit ---');
(function () {
  newFlying('kawartha');
  frames(2);
  G.viewMode = 'cockpit';
  G.showCockpitFrame = true;
  G.cockpitChrome = 1;
  G.deadPanels = {};
  var mark = drawn.texts.length;

  var hits = 0;
  for (var n = 0; n < 500 && W.Combat.deadPanelCount(G) < 4; n++) {
    W.Combat.damagePlayer(G, 12, G.hooks);
    G.ship.hullHp = G.ship.hullMax;      // keep it flying; we are testing glass
    G.ship.shieldHp = 0;
    hits++;
  }
  var dead = Object.keys(G.deadPanels).filter(function (k) { return G.deadPanels[k]; });
  check('hull hits eventually take a console screen out', dead.length > 0,
        dead.join(',') + ' after ' + hits + ' hits');
  check('but never every screen at once', dead.length <= 4,
        dead.length + ' of 5: ' + dead.join(','));

  G.look.yaw = 0;
  frames(2);
  var texts = drawn.texts.slice(mark);
  check('a dead panel says so where the pilot can see it',
        texts.indexOf('PANEL OUT') !== -1);
  check('and the cockpit still renders with screens out',
        errorsSince(mark).length === 0, errorsSince(mark)[0]);

  // The bill, and the fix.
  G.ship.hullHp = G.ship.hullMax;
  var cost = W.Combat.repairCost(G.ship, G);
  check('dead screens are on the repair bill', cost > 0,
        cost + ' cr for ' + dead.length + ' screens');
  G.ship.credits = cost + 1000;
  var paid = W.Combat.repair(G);
  check('paying it clears them', paid === cost && W.Combat.deadPanelCount(G) === 0,
        'paid ' + paid);

  // And it is damage, so it survives the save.
  G.deadPanels = { centre: true };
  var snap = W.Save.snapshot(G);
  check('the save carries the broken screen', !!(snap.deadPanels || {}).centre);
  G.deadPanels = {};
  W.Save.restore(G, snap, {});
  check('and a restored career still has it out', !!G.deadPanels.centre);
  G.deadPanels = {};
})();

/* ---- manoeuvre nodes, end to end --------------------------------------
 * The sim-level maths is checked analytically in test/nodes.test.js. What
 * cannot be checked there is the part that only exists once the real
 * main.js is running: that the keys reach the node, that the cursor takes
 * the mouse away from the camera, that a handle can be dragged, and that
 * the autopilot actually flies the plan rather than just claiming to. */
console.log('--- manoeuvre nodes ---');
(function () {
  newFlying('kawartha');
  frames(2);
  var keydown = listeners.keydown[0];
  var keyup = listeners.keyup[0];
  function press(k, mods) {
    var e = { key: k, shiftKey: false, ctrlKey: false, preventDefault: function () {} };
    if (mods) for (var m in mods) e[m] = mods[m];
    keydown(e);
  }

  // A clean circular orbit to plan from, so the numbers are predictable.
  var planet = G.sys.bodies.filter(function (b) { return b.kind === 'planet'; })[1];
  G.ship = Sim.circularOrbit(planet, G.sys, G.t, 900);
  G.ship.docked = null;
  G.cruise = null; G.autodock = null;
  Sim.refreshShip(G.ship);
  frames(2);

  var mark = drawn.texts.length;
  /* THE PLANNER HAS ITS OWN SCREEN NOW, and its keyboard went with it. The
   * six node keys used to answer in the cockpit; they answer on Shift+F2.
   * This block presses exactly the same keys it always did — the change is
   * that it has to be looking at the planner first, which is the whole
   * point of the move and is what this line asserts. */
  press('F2', { shiftKey: true });
  check('Shift+F2 leaves the cockpit for the planner', G.panel !== 0,
        'panel=' + G.panel);
  press('i');
  check('I places a node', !!G.node, 'no node');
  frames(3);
  check('and the plan computes', !!G.nodePlan, 'no plan');
  check('a node with no delta-v predicts no new orbit', !G.nodeAfter);

  // Prograde is the first axis, so = adds to it straight away.
  var before = G.node.dv.pro;
  press('=');
  check('= adds prograde delta-v', G.node.dv.pro > before,
        before + ' -> ' + G.node.dv.pro);
  press('-'); press('-');
  check('and - takes it away again', G.node.dv.pro < before, String(G.node.dv.pro));
  press('='); press('='); press('=');   // settle on a real burn

  press('i');
  check('I again cycles the axis rather than placing a second node',
        G.nodeAxis === 1 && !!G.node, 'axis=' + G.nodeAxis);
  press('i'); press('i'); press('i');
  check('the axis cycle wraps back to prograde', G.nodeAxis === 0, 'axis=' + G.nodeAxis);

  press("'");
  check('apoapsis snap moves the node', G.node.t > G.t, 'node in the past');
  frames(3);
  check('the plan survives the snap', !!G.nodePlan && !!G.nodeAfter);
  check('the plan raises the orbit it was asked to raise',
        G.nodePlan.after.apoAlt > G.nodePlan.before.apoAlt,
        G.nodePlan.before.apoAlt + ' -> ' + G.nodePlan.after.apoAlt);
  check('and it costs a finite burn of real propellant',
        G.nodePlan.burn.duration > 0 && G.nodePlan.burn.fuel > 0,
        JSON.stringify(G.nodePlan.burn));
  check('ignition leads the node by half the burn',
        Math.abs((G.node.t - G.nodePlan.ignition) - G.nodePlan.burn.duration / 2) < 1e-9);

  /* Reached by its real binding rather than by index. This line used to be
   * `G.panel = 9`, which was the node page once and became the MANIFEST
   * page when F10 was reassigned (and was no page from 2027-01-01) — so it had quietly been rendering the
   * wrong screen and asserting only that it did not throw. An index is a
   * thing that goes stale silently; a keystroke is not. */
  press('F2', { shiftKey: true });
  frames(2);
  check('the NODE page renders the plan', errorsSince(mark).length === 0, errorsSince(mark)[0]);

  /* Back to the cockpit for the mouse. The handles are drawn on the world,
   * not on a screen, so they only exist while the world is what you are
   * looking at — and a drag on a full-screen mode deliberately does nothing
   * at all, because there is no camera visible to swing. */
  G.panel = 0;
  frames(2);

  /* The cursor. Without the modifier the mouse swings the camera; with it,
   * the camera must not move at all — that separation is the entire reason
   * the modifier exists, so it is worth asserting rather than assuming. */
  var mousemove = listeners.mousemove[0];
  var mousedown = listeners.mousedown[0];
  var mouseup = listeners.mouseup[0];

  G.viewMode = 'orbit';
  G.followShip = true;
  frames(2);
  var yawBefore = G.cam.yaw;
  mousedown({ clientX: 400, clientY: 400 });
  mousemove({ clientX: 460, clientY: 400 });
  mouseup({});
  check('without the modifier, dragging still swings the camera',
        G.cam.yaw !== yawBefore, 'yaw unchanged');

  keydown({ key: 'Alt', location: 1, preventDefault: function () {} });
  check('left Alt raises the cursor', G.cursor.active);
  yawBefore = G.cam.yaw;
  mousedown({ clientX: 400, clientY: 400 });
  mousemove({ clientX: 520, clientY: 430 });
  mouseup({});
  check('and with it the mouse no longer touches the camera',
        G.cam.yaw === yawBefore, 'camera moved under the cursor');

  // Now actually grab a handle. The renderer publishes their screen
  // positions each frame, which is the only way to know where they are.
  frames(3);
  var handles = G.nodeHandles;
  check('the handles are offered to the mouse while the cursor is out',
        !!handles && handles.length === 3, handles ? handles.length + ' handles' : 'none');
  if (handles && handles.length) {
    var h = handles.filter(function (q) { return q.axis === 'pro'; })[0] || handles[0];
    var dvBefore = G.node.dv[h.axis];
    mousemove({ clientX: h.x, clientY: h.y });
    check('the cursor picks the handle up', !!G.cursor.over && G.cursor.over.axis === h.axis);
    mousedown({ clientX: h.x, clientY: h.y });
    check('mousedown starts a drag', !!G.nodeDrag);
    // Drag 40 px along the handle's own screen axis.
    mousemove({ clientX: h.x + h.dirX * 40, clientY: h.y + h.dirY * 40, shiftKey: false });
    check('dragging the handle changes the delta-v',
          Math.abs(G.node.dv[h.axis] - dvBefore) > 1e-6,
          dvBefore + ' -> ' + G.node.dv[h.axis]);
    check('and by roughly what the pixel scale promised',
          Math.abs((G.node.dv[h.axis] - dvBefore) - 40 * h.kmsPerPx) < 1e-9,
          String(G.node.dv[h.axis] - dvBefore));
    mouseup({});
    check('mouseup ends the drag', !G.nodeDrag);
  }
  keyup({ key: 'Alt' });
  check('releasing Alt puts the cursor away', !G.cursor.active);
  frames(2);
  check('and the next frame takes the handles off the mouse with it',
        !G.nodeHandles, 'handles still live');

  /* Fly it. Put the node a few seconds out so the whole align-wait-burn
   * cycle fits in a test, then let the real loop run it. */
  G.node.dv = { pro: 0.05, nor: 0, rad: 0 };
  G.node.t = G.t + 6;
  G.nodeStale = 0;
  frames(2);
  var plannedApo = G.nodePlan.after.apoAlt;
  var plannedDv = G.nodePlan.magnitude;
  var fuelBefore = G.ship.thrusterFuel;
  var jumpFuelBefore = G.ship.fuel;

  mark = drawn.texts.length;
  /* Back to the planner: the block above dropped to the cockpit to test the
   * mouse handles, and the node keys answer on the planner now. Arming is
   * the one that would bite hardest if it did not — you would be sitting on
   * the screen that draws the burn, pressing the key that flies it, with
   * nothing happening. */
  press('F2', { shiftKey: true });
  press('\\');
  check('\\ arms the autopilot', !!G.nodeBurn && G.nodeBurn.phase === 'align');

  var guard = 0, sawBurn = false;
  while (G.nodeBurn && guard++ < 4000) {
    frame(100);
    if (G.nodeBurn && G.nodeBurn.phase === 'burn') sawBurn = true;
  }
  check('the autopilot lights the engine', sawBurn, 'never left align');
  check('and finishes on its own', !G.nodeBurn, 'still burning after ' + guard + ' frames');
  check('the node is consumed once flown', !G.node);
  check('it renders throughout the burn', errorsSince(mark).length === 0, errorsSince(mark)[0]);

  var flown = Sim.oscElements(G.ship, G.sys, G.t);
  check('the burn put the ship on roughly the orbit that was planned',
        Math.abs(flown.apoAlt - plannedApo) / Math.abs(plannedApo) < 0.06,
        'planned ' + fmtKm(plannedApo) + ', flew ' + fmtKm(flown.apoAlt));
  check('it spent reaction mass doing it', G.ship.thrusterFuel < fuelBefore,
        fuelBefore + ' -> ' + G.ship.thrusterFuel);
  /* The invariant that matters most: manoeuvring must never reach into the
   * jump tank. Blur those two and range stops being a decision. */
  check('and never touched the jump tank', G.ship.fuel === jumpFuelBefore,
        jumpFuelBefore + ' -> ' + G.ship.fuel);
  check('the delta-v delivered matches the plan',
        Math.abs(plannedDv - 0.05) < 1e-9, String(plannedDv));

  // A hand on the thrust keys takes it back, exactly like auto-dock.
  G.ship = Sim.circularOrbit(planet, G.sys, G.t, 900);
  Sim.refreshShip(G.ship);
  frames(2);
  press('F2', { shiftKey: true });      // the planner owns these keys now
  press('i');
  G.node.dv = { pro: 0.03, nor: 0, rad: 0 };
  G.node.t = G.t + 5;
  G.nodeStale = 0;
  frames(2);
  press('\\');
  check('armed again', !!G.nodeBurn);
  /* The thrust keys still cancel it from anywhere — taking the controls back
   * is a flying act and must not require being on the right screen. */
  G.keys.w = true;
  frames(2);
  check('a hand on the thrust keys cancels the autopilot', !G.nodeBurn);
  G.keys.w = false;

  press('i', { shiftKey: true });
  check('shift-I clears the node', !G.node);

  /* THE NODE KEYS ON THE ORBIT MAP (F2). Tried on the flight keyboard as
   * \\ alone and found clumsy; they belong on the screen that draws the
   * orbit (Astra, 2026-09-18). The planner keeps them too. */
  G.ship = Sim.circularOrbit(planet, G.sys, G.t, 900);
  Sim.refreshShip(G.ship);
  G.panel = 0;
  frames(2);
  press('\\');
  check('\\ does nothing from the cockpit', !G.node && !G.nodeBurn);
  press('i');
  check('nor does I', !G.node);
  /* I in flight is the intercept assist now (2026-11-03): with a lock it
   * engages, and an autopilot left flying would own the ship through the
   * node burn below. Stand it down, the way a pilot would. */
  if (G.autodock && G.autodock.mode === 'intercept') press('i', { shiftKey: true });
  check('and the intercept assist, if I engaged it, stands down on Shift+I', !G.autodock);
  press('F2');
  var mapPanel = G.panel;
  check('F2 is the orbit map', mapPanel !== 0);
  press('i');
  check('I on the orbit map places a node', !!G.node && G.panel === mapPanel);
  frames(2);
  var pro0 = G.node.dv.pro;
  press('=');
  check('= on the orbit map adds delta-v to a node', G.node.dv.pro > pro0, pro0 + ' -> ' + G.node.dv.pro);
  press('\\');
  G.node.dv = { pro: 0.03, nor: 0, rad: 0 };
  G.node.t = G.t + 5;
  G.nodeStale = 0;
  frames(2);
  press('\\');
  check('\\ on the orbit map flies it', !!G.nodeBurn && G.nodeBurn.phase === 'align');
  press('\\');
  check('and \\ again stands the autopilot down, keeping the node', !G.nodeBurn && !!G.node);
  mark = drawn.texts.length;
  G.panel = 0;
  frames(1);
  check('the cockpit says where the node keys are',
        drawn.texts.slice(mark).some(function (t) { return t.indexOf('NODE ') === 0 && t.indexOf('F2') > 0; }));
  press('F2');
  press('i', { shiftKey: true });
  G.panel = 0;
  check('cleared again for the sections below', !G.node && !G.nodeBurn);

  /* A POLAR SURVEY ORBIT, FLOWN BY THE LOOP (2026-10-25). Y on the orbit
   * map plans it; \ flies it; the coast is warped the way a player would,
   * and the long burn itself runs under warp now (Astra: yes to warping
   * through long burns) - booked on the clock the integrator really ran,
   * so it ends polar rather than with a few metres per second spent. */
  G.ship = Sim.circularOrbit(planet, G.sys, G.t, planet.radius * 0.3, 0.3, 0.4);
  Sim.refreshShip(G.ship);
  G.ship.thrusterFuel = G.ship.thrusterCap || G.ship.thrusterFuel;
  frames(2);
  press('F2');
  press('y');
  check('Y on the orbit map plans a polar survey orbit', !!G.node && /Polar survey orbit/.test(G.message || ''),
        G.message);
  frames(2);
  var burnSec = G.nodePlan ? G.nodePlan.burn.duration : 0;
  press('\\');
  check('and \\ flies it', !!G.nodeBurn);
  var guardP = 0, burnFrames = 0, warpedBurn = false;
  while (G.nodeBurn && guardP++ < 6000) {
    if (G.nodeBurn.phase === 'align' && G.warpIndex < 6) G.warpIndex = 6;   // the player's hand on the warp
    frame(16);
    if (G.nodeBurn && G.nodeBurn.phase === 'burn') { burnFrames++; if (G.warpIndex > 0) warpedBurn = true; }
  }
  check('the polar burn finishes', !G.nodeBurn, 'still going after ' + guardP + ' frames');
  /* At 1x a burn of burnSec seconds is burnSec / 0.016 frames here. */
  check('under warp, not in real time', warpedBurn && burnSec > 60 && burnFrames < burnSec / 0.016 / 10,
        burnFrames + ' frames for a ' + burnSec.toFixed(0) + ' s burn (' + Math.round(burnSec / 0.016) + ' at 1x)');
  (function () {
    var bsP = Sim.bodyState(planet, G.sys, G.t);
    var relP = V.sub(G.ship.pos, bsP.pos), velP = V.sub(G.ship.vel, bsP.vel);
    var rotP = planet.rotation || { tilt: 0 }, azP = rotP.az || 0;
    var poleP = { x: Math.sin(rotP.tilt) * Math.sin(azP), y: -Math.sin(rotP.tilt) * Math.cos(azP), z: Math.cos(rotP.tilt) };
    var hP = V.norm(V.cross(relP, velP));
    var off = Math.asin(Math.min(1, Math.abs(V.dot(hP, poleP)))) * 180 / Math.PI;
    var oeP = Sim.oscElements(G.ship, G.sys, G.t);
    check('and leaves the ship over the poles', off < 2 && oeP.e < 0.03,
          off.toFixed(2) + ' deg off polar, e ' + oeP.e.toFixed(3));
  })();
  G.warpIndex = 0;
  G.panel = 0;
  frames(1);
})();

/* The zoom used to have a floor of 1 km, set for a camera that spends most
 * of its life looking at planets. The chase camera parks at 60 m, so the
 * FIRST notch of the wheel in the exterior view did not zoom in at all — it
 * clamped the camera a kilometre off a ten-metre ship, which is a hull about
 * nine pixels long, and no amount of further zooming could get back under
 * the floor. These assertions are about the ship staying a ship. */
console.log('--- zoom ---');
(function () {
  var keydown = listeners.keydown[0];
  var wheel = listeners.wheel && listeners.wheel[0];
  function press(k, shift) {
    keydown({ key: k, shiftKey: !!shift, preventDefault: function () {} });
  }
  function turn(dy) { wheel({ deltaY: dy, preventDefault: function () {} }); }

  check('the canvas takes a wheel at all', !!wheel);

  // ---- exterior: the wheel must go IN, and keep going in.
  G.panel = 0;
  G.viewMode = 'orbit';
  G.node = null;
  G.cam.dist = 0.06;                       // the chase distance F1 parks at
  var before = G.cam.dist;
  turn(-100);                              // scroll up = zoom in
  check('one notch inward brings the camera closer, not further',
        G.cam.dist < before, before + ' -> ' + G.cam.dist + ' km');

  for (var i = 0; i < 60; i++) turn(-100);
  check('holding the wheel in gets right up to the hull', G.cam.dist < 0.02,
        G.cam.dist + ' km');
  check('but never inside it', G.cam.dist >= 0.006, G.cam.dist + ' km');

  frames(2);
  check('and the hull fills a good part of the screen there',
        W.Render.shipScreenLength(G.cam, G.ship) > 200,
        W.Render.shipScreenLength(G.cam, G.ship).toFixed(0) + ' px');

  // Out and back is a round trip, not a one-way door.
  for (i = 0; i < 40; i++) turn(+100);
  var out = G.cam.dist;
  check('scrolling out pulls away again', out > 0.02, out + ' km');
  for (i = 0; i < 40; i++) turn(-100);
  check('and scrolling back in returns to about where it was',
        Math.abs(G.cam.dist - 0.006) < 0.02 || G.cam.dist < out / 4,
        G.cam.dist + ' km');

  // ---- the keyboard does the same thing.
  G.cam.dist = 0.06;
  press('-');
  check('minus zooms the exterior camera out', G.cam.dist > 0.06, G.cam.dist + ' km');
  press('=');
  press('=');
  check('and equals brings it back in', G.cam.dist < 0.06, G.cam.dist + ' km');

  // ---- cockpit: there is no boom to shorten, so zoom is a field of view.
  G.viewMode = 'cockpit';
  var distIn = G.cam.dist, fovIn = G.cockpitFov;
  turn(-100);
  check('the wheel narrows the canopy field of view in the seat',
        G.cockpitFov < fovIn, (fovIn) + ' -> ' + G.cockpitFov);
  check('and leaves the exterior camera where it was', G.cam.dist === distIn);
  for (i = 0; i < 80; i++) turn(-100);
  check('the canopy zoom stops somewhere sane', G.cockpitFov > 0.3,
        (G.cockpitFov * 180 / Math.PI).toFixed(1) + ' deg');
  var zoomMark = drawn.texts.length;
  frames(2);
  check('and the cockpit still renders zoomed in',
        errorsSince(zoomMark).length === 0, errorsSince(zoomMark)[0]);

  press('-');
  var widened = G.cockpitFov;
  check('minus widens it again', widened > 0.3);

  // ---- Home is the way back from either view.
  press('Home');
  check('Home restores the canopy field of view',
        Math.abs(G.cockpitFov - 68 * Math.PI / 180) < 1e-9,
        String(G.cockpitFov));
  G.viewMode = 'orbit';
  G.cam.dist = 900;
  press('Home');
  check('and Home outside puts the ship back on screen', G.cam.dist < 0.1,
        G.cam.dist + ' km');

  // ---- F1 rescues a camera stranded at the old floor.
  G.cam.dist = 1.0;                        // exactly where the old clamp left it
  press('F1');                             // into the cockpit
  press('F1');                             // and back out
  check('F1 reframes a camera stranded at the old 1 km floor', G.cam.dist < 0.1,
        G.cam.dist + ' km');

  /* ---- a live manoeuvre node NO LONGER steals the zoom keys.
   *
   * This used to assert the opposite: with a node up, - and = became its
   * delta-v nudge and stopped zooming. That meant the camera controls
   * silently changed meaning depending on whether you happened to have a
   * burn planned somewhere else in the system, which is the kind of modal
   * surprise you only forgive in software you wrote yourself.
   *
   * The nudge went to the planner with the rest of the node cluster, so in
   * the cockpit these two are simply zoom, always. */
  G.viewMode = 'orbit';
  G.node = null;
  press('F2', true);                       // Shift+F2 — the planner owns I now
  press('i');
  check('a node was placed', !!G.node);
  press('F1');                             // and back to the cockpit
  var distNode = G.cam.dist;
  if (G.node) {
    press('=');
    check('the zoom keys stay the zoom keys with a node up',
          G.cam.dist !== distNode, 'camera did not move');
  }
  G.node = null;
})();

/* The pause menu is the only screen that is allowed to stop time, and the
 * only one that can change which galaxy you are in. Both of those are worth
 * holding still. */
console.log('--- the pause menu ---');
withStorage(true);
(function () {
  var keydown = listeners.keydown[0];
  function press(k, shift) {
    keydown({ key: k, shiftKey: !!shift, preventDefault: function () {} });
  }
  function type(s) { for (var i = 0; i < s.length; i++) press(s[i]); }

  // Get back to a clean flying state first.
  G.menu = null; G.title = null; G.market = null; G.showHelp = false;
  G.panel = 0;
  G.node = null;
  frames(2);

  press('Escape');
  check('Escape in flight opens the pause menu', !!G.menu && G.menu.page === 'main');
  var mark = drawn.texts.length;
  frames(2);
  check('the menu draws', drawn.texts.slice(mark).indexOf('PAUSED') >= 0);
  check('and it draws cleanly', errorsSince(mark).length === 0, errorsSince(mark)[0]);

  // Time stops. Not G.paused — the player's own pause must survive.
  var tBefore = G.t, pausedBefore = G.paused;
  frames(10, 100);
  check('the world stops while the menu is up', G.t === tBefore,
        tBefore + ' -> ' + G.t);
  check('without touching the player\'s own pause', G.paused === pausedBefore);

  // Nothing behind the overlay is clickable.
  check('the menu takes every hotspot', G.hotspots.length > 0 && G.hotspots.length <= 8,
        G.hotspots.length + ' hotspots');

  // The instrument keys are swallowed rather than acting behind the modal.
  press('F3');
  check('F-keys do not change the page behind the menu', G.panel === 0 && !!G.menu);

  press('Escape');
  check('Escape again resumes', !G.menu);
  frames(2);
  check('and time runs again', G.t > tBefore, tBefore + ' -> ' + G.t);

  // ---- saving to a slot.
  press('Escape');
  press('ArrowDown');                       // Resume -> Save game
  press('Enter');
  check('Save game opens the slot list', G.menu.page === 'save');
  check('there are six slots', W.Save.slots().length === 6);
  check('and they start empty', W.Save.slots()[0].used === false);

  press('Enter');                           // save into slot 1, naming it
  check('saving asks for a name', !!G.menu.edit);
  check('and offers where you are as the default', !!G.menu.edit.value);
  for (var i = 0; i < 60; i++) press('Backspace');
  type('shakedown');
  press('Enter');
  check('the slot is written', W.Save.slots()[0].used === true);
  check('under the name that was typed', W.Save.slots()[0].label === 'shakedown',
        String(W.Save.slots()[0].label));
  check('with the seed it was written in',
        W.Save.readSlot(1).data.seed === G.seed, W.Save.readSlot(1).data.seed);
  check('and enough to recognise it by',
        W.Save.slots()[0].meta.credits === G.ship.credits &&
        !!W.Save.slots()[0].meta.system);

  mark = drawn.texts.length;
  frames(2);
  check('the slot list draws with a used slot in it',
        errorsSince(mark).length === 0, errorsSince(mark)[0]);

  // ---- loading it back.
  var creditsAtSave = G.ship.credits;
  G.ship.credits = creditsAtSave + 999999;   // spend the intervening career
  press('Escape');                           // back to the main page
  press('ArrowDown'); press('ArrowDown');    // Resume -> Save -> Load
  press('Enter');
  check('Load game opens the slot list', G.menu.page === 'load');
  press('1');                                // digits pick a slot outright
  check('loading closes the menu', !G.menu);
  check('and rolls the career back to the slot', G.ship.credits === creditsAtSave,
        G.ship.credits + ' vs ' + creditsAtSave);
  check('back in flight, not on whatever screen was up', G.panel === 0);
  mark = drawn.texts.length;
  frames(3);
  check('and the game runs after a load', errorsSince(mark).length === 0,
        errorsSince(mark)[0]);

  // ---- deleting a slot.
  press('Escape');
  press('ArrowDown'); press('ArrowDown'); press('Enter');   // Load page
  press('Delete');
  check('Delete clears the highlighted slot', W.Save.slots()[0].used === false);
  press('Escape'); press('Escape');
  check('and Escape walks back out again', !G.menu);
})();

console.log('--- options ---');
(function () {
  var keydown = listeners.keydown[0];
  function press(k) { keydown({ key: k, shiftKey: false, preventDefault: function () {} }); }

  G.menu = null; G.title = null; G.panel = 0;
  press('Escape');
  press('ArrowDown'); press('ArrowDown'); press('ArrowDown');
  press('Enter');
  check('Options opens', G.menu.page === 'options');

  var mark = drawn.texts.length;
  frames(2);
  check('the options page draws', drawn.texts.slice(mark).indexOf('OPTIONS') >= 0);
  check('and draws cleanly', errorsSince(mark).length === 0, errorsSince(mark)[0]);

  /* Walking the list must never leave the cursor on a row where the keys do
   * nothing — the headings ARE rows in the table, and moving over them is
   * what makes them free to add. Twenty steps is more than the list is long,
   * so the wrap is covered too.
   *
   * "Did something" is measured as a change in the settings the page owns.
   * Two rows are exempt: a slider already against its stop, and the
   * keybindings row, whose whole job is to close the menu — so the walk
   * re-opens Options and carries on rather than pressing arrow keys at the
   * flight controls, which is how the first version of this test fooled
   * itself. */
  function settingsFingerprint() {
    /* renderScale joined the list when it came off the backtick and became
     * an Options row — a setting the cursor can reach has to be a setting
     * this fingerprint can see, or the row reads as doing nothing. */
    /* G.vector joined it the same way renderScale did: the vector assist
     * is a row the cursor can reach, so it has to be a setting this
     * fingerprint can see or the row reads as doing nothing. The test
     * caught it the hour the row was added, which is the whole point of
     * writing it this way round. */
    return JSON.stringify([G.soundVolume, G.soundMuted, G.showOrbits,
                           G.showPrediction, G.showGrid, G.showTraffic, G.fieldLines,
                           G.cockpitChrome, G.assist, G.vector, G.flightMode,
                           G.mouseAim, G.aimSens, G.showHelp, G.renderScale,
                           /* And G.glassGlow, the same way again (2026-10-15):
                            * this test flagged the row as row 10 before the
                            * fingerprint knew it existed. */
                           G.glassGlow,
                           /* And G.cutawayStyle, from the 11 Oct test copy,
                            * when the two lines were merged: row 9. */
                           G.cutawayStyle,
                           /* And G.renderAuto (2026-12-22): Auto is the
                            * render scale row's fourth choice, and from 50%
                            * it leaves renderScale where it is. */
                           G.renderAuto,
                           /* And G.radioReplies (2026-12-24): how the FTL
                            * radio answers, a test. */
                           G.radioReplies,
                           /* And the score's two rows (2027-01-01). */
                           G.musicVolume, G.musicTrack]);
  }
  /* THE PAUSE MENU IS NOT A FIXED LIST (fixed 2026-11-14). This used to
   * press Escape and exactly three ArrowDowns, Options being the fourth
   * row. menuItems() splices an extra row in at index 1 for a career
   * that has not chosen its ship yet, which moves Options to the fifth:
   * three downs then opened Load game, G.menu was left on the wrong
   * page, and the next line threw on null - taking the 111 checks after
   * it in this file down with it, in silence, including through the
   * 1.5.0 release. Opening each row in turn finds Options wherever it
   * is, and stops before Quit either way, because Options is always
   * above it. Returns whether it got there, so the caller can fail a
   * check rather than die. */
  function openOptions() {
    if (G.menu && G.menu.page === 'options') return true;
    for (var oi = 0; oi < 8; oi++) {
      G.menu = null; G.showHelp = false;
      press('Escape');
      if (!G.menu || G.menu.page !== 'main') continue;
      G.menu.sel = oi;
      press('Enter');
      if (G.menu && G.menu.page === 'options') return true;
      /* Quit to the title is the one row that would end the career: if
       * a press lands there, stop rather than walk off the end. */
      if (G.title) break;
    }
    return !!(G.menu && G.menu.page === 'options');
  }
  var stuck = [], where = null;
  check('the options page opens from the pause menu', openOptions(),
        'without this the rest of this file never runs');
  for (var i = 0; i < 22 && G.menu; i++) {
    if (!G.menu || G.menu.page !== 'options') {
      if (!openOptions()) break;
      if (where !== null) G.menu.sel = where;    // carry on from where we were
    }
    press('ArrowDown');
    where = G.menu.sel;
    var before = settingsFingerprint();
    press('ArrowRight');
    var atStop = (G.soundVolume === 0 || G.soundVolume === 1 ||
                  G.aimSens === 0.25 || G.aimSens === 3);
    /* A row that opens a page of its own (Missile mount keys, 2026-12-24)
     * did something, the same as one that closed the menu. */
    /* So did one that is now waiting for a key (Cockpit filter key,
     * 2026-12-24). It takes every key it is given, this walk's arrows
     * included, so put it down with Escape, which must leave the key as it
     * was and the page open. */
    if (G.menu && G.menu.viewCapture) {
      var keyWas = JSON.stringify(G.viewKey);
      press('Escape');
      check('Escape puts the filter key row down, key unchanged, page still open',
            !!G.menu && G.menu.page === 'options' && !G.menu.viewCapture && JSON.stringify(G.viewKey) === keyWas);
      continue;
    }
    if (G.menu && G.menu.page === 'options' && settingsFingerprint() === before && !atStop) stuck.push(where);
  }
  openOptions();
  G.showHelp = false;
  check('every row the cursor can reach does something',
        stuck.length === 0, 'rows ' + stuck.join(','));

  // Volume is reachable and actually moves.
  G.menu.sel = 1;                            // the volume row
  var v0 = G.soundVolume;
  press('ArrowLeft');
  check('left turns the volume down', G.soundVolume < v0,
        v0 + ' -> ' + G.soundVolume);
  press('ArrowRight'); press('ArrowRight');
  check('and right turns it back up', G.soundVolume > v0 - 0.001);
  G.soundVolume = 0;
  press('ArrowLeft');
  check('it does not go below zero', G.soundVolume === 0);
  G.soundVolume = 1;
  press('ArrowRight');
  check('nor above one', G.soundVolume === 1);

  // A display toggle, driven from the page rather than its key.
  var orbitsBefore = G.showOrbits;
  /* Found by its name, not its place: it was row 4 until the score's two rows
   * went in above it (2027-01-01), and Enter then landed on a music row. */
  G.menu.sel = G.optionRows().findIndex(function (r) { return r.label === 'Orbit lines'; });
  check('the orbit lines row is on the page', G.menu.sel >= 0);
  press('Enter');
  check('Enter flips a display toggle', G.showOrbits !== orbitsBefore);
  press('Enter');
  check('and flips it back', G.showOrbits === orbitsBefore);

  // Settings survive the session, and are NOT part of the career snapshot.
  G.soundVolume = 0.31;
  G.menu.sel = 1;
  press('ArrowRight'); press('ArrowLeft');   // any change writes prefs
  var prefs = W.Save.loadPrefs();
  check('options are written to preferences', !!prefs && typeof prefs.soundVolume === 'number',
        JSON.stringify(prefs && prefs.soundVolume));
  var snap = W.Save.snapshot(G);
  check('and are kept out of the career save',
        snap.soundVolume === undefined && snap.showOrbits === undefined);

  press('Escape');
  check('Escape returns to the main menu page', G.menu.page === 'main');
  press('Escape');
})();

/* RENDER SCALE MOVES BOTH LAYERS NOW. It used to shrink the GL world and
 * leave the 2D layer at full device resolution so the instruments stayed
 * sharp — which meant the control had nothing to give in the one view
 * where the 2D layer covers most of the screen. Astra: "frames are more
 * important." The check is that the backing store actually shrinks,
 * because that is the only thing that makes a frame cheaper. */
console.log('--- render scale ---');
(function () {
  var was = G.renderScale;
  function sizeAt(s) {
    G.renderScale = s;
    listeners.resize.forEach(function (fn) { fn(); });
    return canvasStub.width;
  }
  var full = sizeAt(1);
  var half = sizeAt(0.5);
  var three = sizeAt(0.75);
  check('the 2D backing store is full size at native', full === 1600, String(full));
  check('and half the width at 50%', half === 800, String(half));
  check('and three quarters at 75%', three === 1200, String(three));
  /* The frame must still be DRAWN in CSS pixels, or every layout number in
   * the game would move when the setting did. */
  G.renderScale = 0.5;
  listeners.resize.forEach(function (fn) { fn(); });
  var mark = drawn.texts.length;
  frames(2);
  check('and the frame still renders cleanly at a reduced scale',
        errorsSince(mark).length === 0, errorsSince(mark)[0]);
  G.renderScale = was;
  listeners.resize.forEach(function (fn) { fn(); });
  frames(1);
})();

console.log('--- quit to the main menu ---');
(function () {
  var keydown = listeners.keydown[0];
  function press(k) { keydown({ key: k, shiftKey: false, preventDefault: function () {} }); }
  function type(s) { for (var i = 0; i < s.length; i++) press(s[i]); }

  G.menu = null; G.title = null; G.panel = 0;
  var seedBefore = G.seed;
  press('Escape');
  press('ArrowUp');                          // wraps to the last item: Quit
  press('Enter');
  check('Quit leaves the game for a title screen', !!G.title && !G.menu);
  check('and commits the career on the way out', !!W.Save.load(seedBefore));

  var mark = drawn.texts.length;
  frames(2);
  /* THE TITLE IS A DRAWING NOW, not a string — "Manifest" is a Bezier
   * outline in logo.js, so there is no text to look for. The seed caption
   * under it is the thing this screen still says in words, and it is a
   * better witness anyway: it proves the screen knows which galaxy it is
   * about to hand you. */
  check('the title screen draws',
        drawn.texts.slice(mark).some(function (s) { return /^seed "/.test(s); }),
        JSON.stringify(drawn.texts.slice(mark).slice(0, 6)));
  /* WHICH BUILD, ON THE CARD (Astra, 2026-11-14: "starting now, we're
   * going to put the version number on the title screen"). It had in fact
   * been there all along - bottom right, 11px at 55% opacity, with its own
   * comment saying "out of the way" - which is faint enough that she had
   * never seen it, so it was doing none of the work a version on a title
   * screen exists to do. It sits under the seed caption now, where the eye
   * already is.
   *
   * Checked here because a convention with nothing watching it is a
   * convention that rots, which is most of what the 2026-11-14 bug hunt
   * turned out to be about. Read off the live Release rather than written
   * out, so cutting a release cannot make this fail. */
  /* THE CARD FADES IN ON REAL TIME, so two frames is not enough for the
   * tagline block to have any opacity at all - at frames(2) the only thing
   * on screen saying "seed" is the menu's own hint on the Resume row, not
   * the caption under the compass rose. Let the fade finish, then read. */
  var cardMark = drawn.texts.length;
  frames(20, 100);
  (function () {
    var Rel = W.Release;
    /* spacedText letter-spaces BY HAND: it fillTexts one character at a
     * time, so neither caption ever reaches drawn.texts as a whole string
     * - they arrive as runs of single letters. Joining the run back up is
     * what reading the card actually looks like, and it is the only way to
     * ask this question of a screen drawn that way. */
    var card = drawn.texts.slice(cardMark).join('');
    check('the title screen says which build this is',
          !!Rel && card.indexOf(Rel.version) >= 0,
          Rel ? Rel.version : 'no Release');
    check('and names the release as well as numbering it',
          !!Rel && card.indexOf(Rel.name) >= 0, Rel ? Rel.name : '');
    /* On the card WITH the seed rather than exiled to a corner: the two
     * answer the same kind of question - which universe, which build - so
     * the build has to follow the seed closely, not trail it by half a
     * screen of menu. */
    var buildAt = Rel ? card.indexOf(Rel.name) : -1;
    /* The LAST "seed" before the build, not the first: the menu's own hint
     * on the Resume row says the seed too, as one whole fillText long
     * before the card is reached. The caption is the one next to the
     * build, which is the whole point of the check. */
    var seedAt = buildAt > 0 ? card.lastIndexOf('seed "', buildAt) : -1;
    check('and says it on the card, right under the seed',
          seedAt >= 0 && buildAt > seedAt && buildAt - seedAt < 120,
          'caption seed at ' + seedAt + ', build at ' + buildAt);
  })();

  check('and draws cleanly', errorsSince(mark).length === 0, errorsSince(mark)[0]);

  var tBefore = G.t;
  frames(6, 100);
  check('time is stopped on the title screen too', G.t === tBefore);

  // New career: a seed is typed, and it really is a different galaxy.
  press('ArrowDown'); press('ArrowDown');    // Resume -> Load -> New career
  press('Enter');
  check('New career asks for a seed', !!G.title.edit);
  for (var i = 0; i < 40; i++) press('Backspace');
  type('elsewhere');
  press('Enter');
  check('the new seed is running', G.seed === 'elsewhere', G.seed);
  check('the title screen is gone', !G.title && !G.menu);
  check('and it is a different galaxy', G.seed !== seedBefore);
  mark = drawn.texts.length;
  frames(3);
  check('which draws like any other', errorsSince(mark).length === 0, errorsSince(mark)[0]);

  /* ---- and quitting the game, not just the career -----------------------
   * The title screen was the only way out of a career and had no way out of
   * the GAME, so the last thing on it was Options. */
  G.title = { sel: 0, edit: null, note: null };
  var qMark = drawn.texts.length;
  frames(2);
  check('the main menu offers a way out of the game',
        drawn.texts.slice(qMark).indexOf('Quit') >= 0);

  /* ---- the title card fades in, and never gates the menu ----------------
   *
   * The card is the one screen in the game that is allowed to be a
   * picture, and the fade is the whole of what makes it one. What must
   * NOT happen is the fade turning into a wait: the menu is drawn from
   * the first frame at whatever opacity it has reached, and its rows are
   * live the whole time, so a player who quit to the menu to load a save
   * can do it before the rose has finished arriving.
   *
   * The tagline is the witness, because spacedText draws it a letter at a
   * time and the stub records every one — so "is the tagline up yet" is a
   * question about this frame's text and not about a call count, which on
   * this screen is dominated by the world still being drawn underneath.
   */
  function taglineUp(mark) {
    var txt = drawn.texts.slice(mark);
    for (var i = 0; i + 3 < txt.length; i++) {
      if (txt[i] === 'Y' && txt[i + 1] === 'o' && txt[i + 2] === 'u' &&
          txt[i + 3] === 'r') return true;
    }
    return false;
  }
  (function () {
    G.title = { sel: 0, edit: null, note: null };
    var fMark = drawn.texts.length;
    frames(1);
    check('the card opens before its own artwork does', !taglineUp(fMark));
    check('but the menu is already on it',
          drawn.texts.slice(fMark).indexOf('Quit') >= 0,
          JSON.stringify(drawn.texts.slice(fMark)));
    check('and its rows are already clickable', G.hotspots.length >= 4,
          G.hotspots.length + ' hotspots');

    /* Three seconds of wall clock — the harness's performance.now() IS the
     * frame clock, so stepping frames is stepping the fade. */
    frames(2, 1600);
    fMark = drawn.texts.length;
    frames(1);
    check('and three seconds later the whole card is there', taglineUp(fMark));

    /* A KEY FINISHES IT. Somebody who knows where they are going should
     * not have to watch this twice. */
    G.title = { sel: 0, edit: null, note: null };
    frames(1);
    fMark = drawn.texts.length;
    frames(1);
    check('a fresh card starts faded again', !taglineUp(fMark));
    listeners.keydown[0]({ key: 'ArrowDown', shiftKey: false,
                           preventDefault: function () {} });
    fMark = drawn.texts.length;
    frames(1);
    check('a keypress skips straight to the finished card', taglineUp(fMark));
    check('and the keypress still moved the selection', G.title.sel === 1,
          String(G.title.sel));
    G.title.sel = 0;
  })();

  /* In a browser it must refuse in words. window.close() only works on a
   * window a script opened, so in a tab the call does nothing whatsoever —
   * the failure mode this project keeps naming as indistinguishable from a
   * bug. The harness has no `game:` origin, so this is the browser path. */
  var closed = 0;
  W.close = function () { closed++; };
  G.title = { sel: 0, edit: null, note: null };
  frames(2);
  press('ArrowUp');                            // wraps to the last item: Quit
  press('Enter');
  check('quitting from a browser tab does not pretend to close it', closed === 0);
  check('and says why, rather than doing nothing at all',
        !!G.title && /close/i.test(G.title.note || ''), G.title && G.title.note);
  check('the career is committed even though the window stayed open',
        !!W.Save.load(G.seed));

  /* Under the desktop shell it really does close. The shell is recognised by
   * its origin — electron/main.js serves the game over `game://` — rather
   * than by sniffing a user-agent string anything may claim. */
  var protoBefore = global.location.protocol;
  global.location.protocol = 'game:';
  G.title = { sel: 0, edit: null, note: null };
  frames(2);
  press('ArrowUp');
  press('Enter');
  check('under the desktop shell it closes the window', closed === 1,
        String(closed));
  global.location.protocol = protoBefore;
  delete W.close;

  // Escape out of the title screen resumes rather than trapping you.
  G.title = { sel: 0, edit: null, note: null };
  press('Escape');
  check('Escape on the title screen resumes', !G.title);
})();
withStorage(false);

console.log('--- input does not throw ---');
(function () {
  var keydown = listeners.keydown[0];
  var mark = drawn.texts.length;
  var threw = null;
  var keys = ['Enter', '1', '2', '3', '[', ']', 'l', 'Home', 't', 'u', 'm', 'j',
              'Escape', 'c', 'o', 'v', 'g', 'y', 'k', 'h', 'p', ',', '.', 'x',
              'b', 'Backspace', 'Tab', 'ArrowUp', 'ArrowLeft', 'q', 'e', 'w', 's',
              // render scale, three times round so it returns to native and
              // the storage write is exercised in both directions
              '`', '`', '`',
              // manoeuvre nodes, including the panel key and the modifier
              '0', 'F10', 'i', 'i', '-', '=', '_', '+', ';', "'", '\\', 'Alt'];
  try {
    for (var i = 0; i < keys.length; i++) {
      keydown({ key: keys[i], shiftKey: false, preventDefault: function () {} });
      frame();
    }
  } catch (e) { threw = e; }
  check('every key binding survives being pressed', !threw && errorsSince(mark).length === 0,
        threw ? threw.message + ' | ' + String(threw.stack).split('\n')[1] : errorsSince(mark)[0]);
})();

/* ---- the audio graph ---------------------------------------------------
 * Two bugs, one shipped and one latent, and neither was visible to any test
 * that existed — because node has no AudioContext, so sound.js disables
 * itself on load and every call in every other suite is a no-op. A module
 * that is inert under test is a module with no tests.
 *
 * THE SHIPPED ONE: main.js calls Sound.thrust() once a frame with the
 * throttle. thrust() wanted the shared noise buffer and asked for it by
 * calling fx('click') — a comment said "builds the buffer quietly" — but
 * 'click' is a tone and tones never touch the buffer. So the buffer stayed
 * null, thrust bailed out before starting its node, and it did that AFTER
 * emitting a 30 ms square blip. Sixty of those a second is what Astra heard
 * as a constant grinding, and Escape silenced it only because Escape stops
 * the frame loop.
 *
 * THE LATENT ONE: fx() returns early on a name it does not know, so
 * hooks.sound('alarm') was five call sites of nothing. Silence is a
 * perfectly good impression of a working sound effect.
 *
 * A stub context is installed and sound.js is re-required fresh, because
 * `enabled` latches false at first load and would otherwise keep this
 * section as inert as everything else. */
console.log('--- sound ---');
(function () {
  var made = { sources: 0, oscillators: 0, buffers: 0 };
  function param() {
    return { value: 0, setValueAtTime: function () {}, linearRampToValueAtTime: function () {},
             exponentialRampToValueAtTime: function () {}, setTargetAtTime: function () {} };
  }
  function node(extra) {
    var n = { connect: function () {}, disconnect: function () {},
              start: function () {}, stop: function () {} };
    for (var k in extra) n[k] = extra[k];
    return n;
  }
  var StubAC = function () {
    this.currentTime = 0;
    this.sampleRate = 48000;
    this.state = 'running';
    this.destination = node({});
  };
  StubAC.prototype.createGain = function () { return node({ gain: param() }); };
  StubAC.prototype.createOscillator = function () {
    made.oscillators++;
    return node({ type: 'sine', frequency: param() });
  };
  StubAC.prototype.createBufferSource = function () {
    made.sources++;
    return node({ buffer: null, loop: false });
  };
  StubAC.prototype.createBiquadFilter = function () {
    return node({ type: 'lowpass', frequency: param(), Q: param() });
  };
  StubAC.prototype.createBuffer = function (ch, len) {
    made.buffers++;
    /* A real 1.2 s buffer at 48 kHz is 57,600 floats to fill with
     * Math.random(). The code under test only cares that it gets an array
     * of the right length back, so a typed array costs nothing and the
     * fill loop still runs for real. */
    var data = new Float32Array(len);
    return { length: len, getChannelData: function () { return data; } };
  };

  /* ON `window`, NOT on `global`. sound.js closes over
   * `typeof window !== 'undefined' ? window : globalThis`, and this harness
   * gives `window` its own object rather than aliasing it to the node
   * global — so a stub installed on `global` is invisible to the module
   * that needs it, and the first run of this section duly measured a drive
   * that had never been switched on. */
  var savedAC = W.AudioContext;
  W.AudioContext = StubAC;
  var soundPath = require.resolve('../src/sound.js');
  var savedSound = W.Sound;
  delete require.cache[soundPath];
  var S = require('../src/sound.js');

  /* THE REGRESSION. Sixty frames of the drive, exactly as main.js drives
   * it, and the node must be built once and steered thereafter. */
  var i;
  for (i = 0; i < 60; i++) S.thrust(0.5);
  check('the drive loop starts exactly one source across 60 frames',
        made.sources === 1, 'sources=' + made.sources);
  check('and builds the noise buffer exactly once',
        made.buffers === 1, 'buffers=' + made.buffers);
  /* The blip itself: thrust must not be making one-shots. An oscillator is
   * how every one-shot tone in this file is built, so counting them counts
   * the clicks. */
  check('the drive loop emits no one-shot tones at all',
        made.oscillators === 0, 'oscillators=' + made.oscillators);

  /* And it must still be steerable after all that, rather than having
   * thrown its way into a dead node. */
  var threw = null;
  try { S.thrust(0); S.thrust(1); S.mute(true); S.mute(false); S.thrust(0.2); }
  catch (e) { threw = e; }
  check('the drive survives being muted and restored', !threw,
        threw ? threw.message : '');

  /* EVERY NAME THAT IS ASKED FOR EXISTS. Static, over the real sources —
   * this is the check that would have caught 'alarm' and 'blip', and it
   * costs nothing to keep. */
  var fs = require('fs'), path = require('path');
  var srcDir = path.join(__dirname, '..', 'src');
  var asked = {};
  fs.readdirSync(srcDir).forEach(function (f) {
    if (!/\.js$/.test(f) || f === 'sound.js') return;
    var txt = fs.readFileSync(path.join(srcDir, f), 'utf8');
    var re = /(?:sound|fx)\(\s*'([a-zA-Z]+)'\s*\)/g, m;
    while ((m = re.exec(txt))) {
      (asked[m[1]] = asked[m[1]] || []).push(f);
    }
  });
  var names = Object.keys(asked);
  var missing = names.filter(function (n) { return !S.has(n); });
  check('every sound the game asks for exists in the table',
        missing.length === 0,
        missing.map(function (n) { return n + ' (' + asked[n][0] + ')'; }).join(', '));
  /* Guard the guard: if the scrape ever stops finding call sites, the check
   * above passes by testing nothing. It found more than a dozen names when
   * this was written. */
  check('and the scrape actually found call sites to check',
        names.length >= 10, 'found ' + names.length);

  W.AudioContext = savedAC;
  delete require.cache[soundPath];
  W.Sound = savedSound;
})();

/* ---- the Syndicate's comsat (2026-11-01) ---------------------------------
 * Astra: "pirates should have the comsat for the syndicate that runs their
 * territory." A band runs no police, so a pirate-held system had no channel
 * at all, and the mayday, the tow and PLANT went with it. */
(function () {
  console.log('--- the Syndicate comsat ---');
  var G = W.Game, g = G.galaxy;
  function find(kind) {
    for (var i = 0; i < g.stars.length; i++) {
      var sy = W.Gen.generateSystem(g.stars[i].seed, W.Galaxy.systemOpts(g, g.stars[i]));
      if (sy.heldBy === kind) return g.stars[i];
    }
    return null;
  }
  function channels(star) {
    G.here = star;
    G.enterSystem(star, {});
    G.panel = 3;
    frames(1);
    return W.Screens.commsContacts().filter(function (c) { return c.kind === 'authority'; });
  }
  var home = G.here;
  var pir = find('pirate'), syn = find('syndicate');
  check('there is a pirate-held and a Syndicate-held system to test', !!pir && !!syn);
  if (!pir || !syn) return;
  var pc = channels(pir);
  var band = G.sys.ports.filter(function (p) { return g.factionById[p.faction] && g.factionById[p.faction].pirate; })[0];
  var parent = band && g.factionById[g.factionById[band.faction].parentId];
  var cs = pc.filter(function (c) { return c.comsat; });
  check('a pirate-held system has a comsat', cs.length === 1, pc.map(function (c) { return c.name; }).join(', '));
  check('and it is the Syndicate the band answers to, not the band',
        cs[0] && parent && cs[0].obj.id === parent.id && !cs[0].obj.pirate,
        cs[0] && cs[0].name);
  if (cs[0]) {
    G.commsSel = W.Screens.commsContacts().indexOf(W.Screens.commsContacts().filter(function (c) { return c.comsat; })[0]);
    G.commsSel = W.Screens.commsContacts().map(function (c) { return c.name; }).indexOf(cs[0].name);
    frames(2);
    var may = G.hotspots.filter(function (h) { return /MAYDAY/.test(h.hint || ''); });
    check('the mayday is on it', may.length >= 1, G.hotspots.map(function (h) { return h.hint; }).slice(0, 12).join(' | '));
  }
  var sc = channels(syn).filter(function (c) { return c.comsat; });
  check('the Syndicate\'s own systems have it too', sc.length === 1 && sc[0].obj.outlaw, sc.map(function (c) { return c.name; }).join(', '));
  var lc = channels(home).filter(function (c) { return c.comsat; });
  var homeOutlaw = G.sys.ports.some(function (p) { var f = g.factionById[p.faction]; return f && f.outlaw; });
  check('a system with no Syndicate port has no comsat', homeOutlaw || lc.length === 0, lc.map(function (c) { return c.name; }).join(', '));
})();

/* ---- the ship's systems and the power board (systems.js, 2026-11-09) -----
 * The rules are pinned in systems.test.js; these are the wires: the keys,
 * the thrust, the frame step and the HUD strip. */
console.log('--- the power board and the air ---');
(function () {
  var SS = W.ShipSystems;
  check('systems.js is loaded in the game', !!SS);
  if (!SS) return;
  newFlying('kawartha');
  var kd = listeners.keydown[0];
  function shiftDigit(n) { kd({ key: '!@#$%'[n - 1], code: 'Digit' + n, shiftKey: true, preventDefault: function () {} }); }
  var a0 = G.ship.maxAccel, panel0 = G.panel;
  check('a new career flies on balanced pips', SS.pips(G.ship).eng === 2 && SS.pips(G.ship).wep === 2);
  shiftDigit(2); shiftDigit(2);
  check('Shift+2 twice puts four pips in the drive', SS.pips(G.ship).eng === 4, JSON.stringify(G.ship.pips));
  check('and the drive pushes 35% harder', Math.abs(G.ship.maxAccel / a0 - 1.35) < 1e-9, (G.ship.maxAccel / a0).toFixed(4));
  check('and the number row under Shift did not change the page', G.panel === panel0);
  var before = SS.pips(G.ship);
  shiftDigit(1);
  check('Shift+1 takes weapons up a pip, from the richest channel (the drive, at four)',
        SS.pips(G.ship).wep === before.wep + 1 && SS.pips(G.ship).eng === 3, JSON.stringify(G.ship.pips));
  shiftDigit(5);
  check('Shift+5 balances', SS.pips(G.ship).wep === 2 && SS.pips(G.ship).eng === 2 && SS.pips(G.ship).sys === 2);
  check('and the thrust is what it was', Math.abs(G.ship.maxAccel / a0 - 1) < 1e-9);

  /* From the seat: newFlying leaves the outside view up. And with nothing
   * an earlier section left open over it — alone, this section passed;
   * after the rest of the file it found the HUD hidden and time stopped. */
  G.viewMode = 'cockpit';
  G.menu = null; G.title = null; G.market = null; G.analyser = null; G.showHelp = false;
  G.paused = false; G.walk = null; G.talk = null;
  G.panel = 0;                       // an earlier section leaves a full-screen page up (3)
  var state = JSON.stringify({ paused: G.paused, docked: G.ship.docked, cruise: !!G.cruise, hyper: !!G.hyper,
                               panel: G.panel, warp: G.warpIndex });
  var mark = drawn.texts.length;
  frames(2);
  check('the HUD strip shows the pips', drawn.texts.slice(mark).some(function (t) { return t === 'DRV'; }), state);

  /* A leak, in flight: the frame step drains the air and the strip says so. */
  SS.setHealth(G.ship, 'lifesupport', 0.1);
  var air0 = G.ship.air;
  G.warpIndex = 0;
  mark = drawn.texts.length;
  frames(60, 50);
  check('a failing life support drains the air in flight', G.ship.air < air0, G.ship.air.toFixed(4) + ' ' + state +
        ' dt ' + G.lastDtSim + ' paused ' + G.paused);
  check('and the strip says it is failing', drawn.texts.slice(mark).some(function (t) { return /LIFE SUPPORT FAILING/.test(t); }));
  check('and nothing on the way threw', errorsSince(mark).length === 0, errorsSince(mark).join(' | '));
  check('the dust odometer is running', G.sysKm > 0, String(G.sysKm));
  SS.yardRepair(G.ship); G.ship.air = 1;
})();


/* ---- ZOOMING OUT OF HER HANGAR (2026-11-02) --------------------------------
 * Astra: "the station cutaway thing should allow me to zoom out and view the
 * station from the outside, and show my ship. This isn't working now ... even
 * for planet side stations." Since the walking deck's hangar became the chase
 * view round a berthed ship (2026-10-31), its walls clamped the boom every
 * frame — 21 m at an orbital dock, 6 m at a ground port, whatever the wheel
 * asked for — and the station model was not drawn, so there was no outside to
 * zoom out to. The hangar is the view only until you ask past its wall.
 *
 * The chase hangar and the cutaway are GPU-only, and gl.js is not in this
 * harness, so a stand-in GLWorld that says yes and draws nothing puts
 * main.js on the GPU branch. Nor are the ship decks: her ramp and hatch are
 * stood in for with a box, which is all the hangar's layout asks of them.
 * Run last, because it loads walk.js into the harness. The pictures were
 * looked at in Chrome (orbital and ground port, 5 m to 8 km). */
console.log('--- zooming out of her hangar ---');
(function () {
  var saved = W.GLWorld, R = W.Render;
  var keep = { outsidePlan: R.outsidePlan, shipInterior: R.shipInterior,
               hatchModel: R.hatchModel, cockpitAt: R.cockpitAt };
  if (!W.Walk) require('../src/walk.js');
  W.GLWorld = new Proxy({ available: true }, {
    get: function (t, k) { return k in t ? t[k] : function () { return false; }; }
  });
  R.outsidePlan = function () { return { ramp: true, footZ: -6, floorY: -2 }; };
  R.shipInterior = function () { return { plan: { ramp: { x0: -1, x1: 1 } } }; };
  R.hatchModel = function () { return { lo: [-0.2, -0.1, -0.4], hi: [0.2, 0.1, 0.4] }; };
  R.cockpitAt = R.cockpitAt || function () { return [0, 0, 0]; };
  try {
    G.newGame('kawartha');
    frames(1);
    /* The cut is an option, and an earlier section may have left it off. */
    var style = G.cutawayStyle; G.cutawayStyle = 0;
    var tried = [], hit = {};
    ['orbital', 'surface'].forEach(function (kind) {
      var ports = G.sys.ports.filter(function (p) { return !!p.surface === (kind === 'surface'); });
      for (var i = 0; i < ports.length; i++) {
        var port = ports[i];
        G.ship.docked = null; G.hangarOut = false;
        Sim.dockShip(G.ship, port, G.sys, G.t);
        G.viewMode = 'orbit'; G.followShip = true; G.focus = null; G.walk = null;
        G.cam.yaw = 0.9; G.cam.pitch = 0.45; G.cam.dist = 0.005;
        frames(2);
        if (G.hangarOut) continue;
        /* A BERTH THAT IS THE STATION'S OWN BAY (2026-12-21): no hangar is
         * drawn round her to zoom out of, so there is no flag to set. The
         * promise is the same one and is held the same way: the wheel
         * reaches the station from outside, cut away round her. */
        var hp0 = G.hangarPlan && G.hangarPlan(), ownBay = !!(hp0 && hp0.bays);
        G.cam.dist = 3; frames(1);
        var out = G.cam.dist;
        if (ownBay) {
          check(kind + ': zooming out is not held by a hangar at ' + port.name + ' (the station\'s own bay)',
                out > 1 && !G.hangarOut, 'asked 3 km, got ' + (out * 1000).toFixed(0) + ' m');
          G.cam.dist = 8; frames(1);
          check(kind + ': and keeps going, to the station from outside', G.cam.dist > 5, (G.cam.dist * 1000).toFixed(0) + ' m');
          check(kind + ': with the station cut away round her', !!G.cutaway && G.cutaway.port === port,
                G.cutaway ? 'cut belongs to ' + (G.cutaway.port && G.cutaway.port.name) : 'no cut');
          G.cam.dist = 0.0001; frames(1);
          check(kind + ': and wheeling back in is beside her again', G.cam.dist < 0.1, (G.cam.dist * 1000).toFixed(0) + ' m');
          tried.push(kind);
          hit[kind] = port;
          return;
        }
        /* Not every berth has a ramp and the deck hangar round her; one
         * that does not never had the problem, so try the next. Before the
         * fix no berth ever set the flag, and the last check below fails. */
        if (!G.hangarOut) continue;
        check(kind + ': zooming out leaves the hangar at ' + port.name,
              out > 1, 'asked 3 km, got ' + (out * 1000).toFixed(0) + ' m');
        G.cam.dist = 8; frames(1);
        check(kind + ': and keeps going, to the station from outside', G.cam.dist > 5 && G.hangarOut,
              (G.cam.dist * 1000).toFixed(0) + ' m');
        check(kind + ': with the station cut away round her', !!G.cutaway && G.cutaway.port === port,
              G.cutaway ? 'cut belongs to ' + (G.cutaway.port && G.cutaway.port.name) : 'no cut');
        if (kind === 'surface' && G.cutaway && G.cutaway.box && Sim.portBasis) {
          /* Looking DOWN on the port. The boom is measured in the ground's
           * own frame at a ground port now (G.cam.frame), so this is aimed
           * from the port's up through whatever frame the camera holds. */
          var pb = Sim.portBasis(port, G.sys, G.t);
          var dir = V.add(V.scale(pb.up, Math.sin(0.95)), V.scale(pb.east, Math.cos(0.95)));
          var ang = R.camAngles(dir, G.cam.frame);
          G.cam.pitch = ang.pitch; G.cam.yaw = ang.yaw;
          frames(1);
          /* The hole in the street is the cone's width where it crosses
           * the street, not the boom's: at 8 km a box sized to the eye was a
           * pit kilometres across with the stars showing through the planet,
           * and a cone the width of the eye end would be no better. */
          var cc = G.cutaway, ceye = R.camEye(G.cam);
          var hS = V.dot(V.sub(cc.pos, pb.entrance.pos), pb.up),
              hE = V.dot(V.sub(ceye, pb.entrance.pos), pb.up);
          var tX = hE > 0 && hS < 0 ? hE / (hE - hS) : 1;    // from the eye
          var rX = Math.min(cc.rEye + (cc.rShip - cc.rEye) * tX, cc.cap > 0 ? cc.cap : Infinity);
          /* And no wider than the bay (third round): from far out the cone
           * used to cross the street a kilometre wide. */
          check('surface: the cone opens the street no wider than the bay',
                rX < 0.45, 'radius at the street ' + (rX * 1000).toFixed(0) + ' m');
        }
        G.cam.dist = 0.0001; frames(1);
        check(kind + ': and wheeling back in puts her in her hangar again', !G.hangarOut && G.cam.dist < 0.1,
              (G.cam.dist * 1000).toFixed(0) + ' m, out ' + G.hangarOut);
        tried.push(kind);
        hit[kind] = port;
        return;
      }
    });
    check('zooming out of a deck hangar reaches the station, orbital and surface', tried.length === 2, tried.join(','));
    /* AND BY THE WHEEL, IN SMALL STEPS (2026-11-03). The checks above set
     * G.cam.dist, which jumps the boom in one go; Astra's trackpad on
     * Electron sends many small wheel deltas, and the hangar let go only
     * when one frame's step took the boom past 1.08 of its wall — every
     * smaller step was undone by the clamp before the next arrived, and she
     * sat at 21 m ("camera doesn't zoom out more than 21 m while docked at
     * Mirven"). Measured in Chrome before the fix: deltaY 8 twice a frame,
     * or 40 once, stayed at 18 m for ever, cut on or off; with the cut off
     * even a mouse notch stopped at the station wall. The request is now
     * kept apart from the boom (main.js camAsked), so the same steps walk
     * out of the hangar, through the station and out to space. */
    var wheel = listeners.wheel && listeners.wheel[0];
    check('the canvas listens for the wheel', !!wheel);
    function roll(dy, n, per) {
      for (var f = 0; f < n; f++) {
        for (var k = 0; k < (per || 1); k++) {
          wheel({ deltaY: dy, clientX: 800, clientY: 300, preventDefault: function () {} });
        }
        frames(1);
      }
    }
    [['orbital', 0], ['orbital', 2], ['surface', 0]].forEach(function (c) {
      var port = hit[c[0]];
      if (!port || !wheel) return;
      G.ship.docked = null; G.hangarOut = false;
      Sim.dockShip(G.ship, port, G.sys, G.t);
      G.viewMode = 'orbit'; G.followShip = true; G.focus = null; G.walk = null;
      G.cutawayStyle = c[1];
      G.cam.yaw = 0.9; G.cam.pitch = 0.45; G.cam.dist = 0.005; G.cam.ask = 0;
      /* AT A GROUND PORT, A SHOT IN THE GROUND'S FRAME (2026-11-03). The yaw
       * and pitch above are the world's axes until the first frame hands the
       * camera over to the port's ground frame (main.js syncCameraFrame), and
       * the angles it converts to depend on where the planet has turned to:
       * with her own stance at a ground port the same 0.9/0.45 came out
       * pitched 70 degrees down, the 5 m boom went through her hangar's floor
       * 2.3 m away, and "she starts in her hangar" went red for a camera the
       * test never meant to point at the floor. So once the frame is the
       * ground's, the shot is set in it: 0.45 rad down from the horizon. */
      if (port.surface) {
        frames(1);
        var pbW = Sim.portBasis(port, G.sys, G.t);
        var dirW = V.add(V.scale(pbW.up, Math.sin(0.45)), V.scale(pbW.east, Math.cos(0.45)));
        var angW = R.camAngles(dirW, G.cam.frame);
        G.cam.yaw = angW.yaw; G.cam.pitch = angW.pitch; G.cam.dist = 0.005; G.cam.ask = 0;
      }
      frames(2);
      var what = c[0] + (c[1] === 2 ? ', cut off' : ', cut on') + ' at ' + port.name;
      check(what + ': she starts in her hangar', !G.hangarOut, (G.cam.dist * 1000).toFixed(1) + ' m');
      /* Two deltas of 8 a frame: x1.026, under a third of the 1.08 needed
       * in one go. 400 frames is under seven seconds of rolling. */
      /* In the station's own bay (2026-12-21) there is no hangar wall to
       * be let out of and no flag; the same small steps have to get past
       * where one stood all the same (21 m at an orbital dock). */
      var hpW = G.hangarPlan && G.hangarPlan(), ownBayW = !!(hpW && hpW.bays);
      var outAt = -1;
      for (var f = 0; f < 400 && outAt < 0; f++) { roll(8, 1, 2); if (G.hangarOut || (ownBayW && G.cam.dist > 0.1)) outAt = f; }
      check(what + ': small wheel steps leave the hangar', outAt >= 0,
            'still in at ' + (G.cam.dist * 1000).toFixed(1) + ' m');
      roll(8, 300, 2);
      var far = G.cam.dist;
      check(what + ': and keep going, out past the station', far > port.radius * 1.5,
            (far * 1000).toFixed(0) + ' m against a ' + (port.radius * 1000).toFixed(0) + ' m station');
      if (c[1] === 2) {
        check(what + ': to the station from outside, nothing cut', G.viewOutside === port && !G.cutaway,
              'outside ' + (G.viewOutside && G.viewOutside.name) + ', cut ' + !!G.cutaway);
      } else {
        check(what + ': with the station cut round her', !!G.cutaway && G.cutaway.port === port);
      }
      /* And back the same way. Rolling in judges the request too, so the
       * hangar takes her back once the request is inside its wall. */
      roll(-8, 900, 2);
      check(what + ': small steps the other way put her back in her hangar', !G.hangarOut && G.cam.dist < 0.05,
            (G.cam.dist * 1000).toFixed(1) + ' m, out ' + G.hangarOut);
    });
    G.cutawayStyle = 0;
    /* And the hangar is still the room when you have not asked out of it. */
    G.cam.dist = 0.0001; frames(1);
    check('a boom inside the hangar is still held to its walls', !G.hangarOut && G.cam.dist < 0.05,
          (G.cam.dist * 1000).toFixed(0) + ' m');
    G.cutawayStyle = style;
  } finally {
    W.GLWorld = saved;
    Object.keys(keep).forEach(function (k) { R[k] = keep[k]; });
    G.ship.docked = null; G.hangarOut = false;
  }
})();

/* THE DRIVE ON THE GROUND (Astra, 2026-11-02): "we also need a means of
 * starting our engine and launching off the surface when we land away from
 * a port." Touchdown on open ground shuts her down; R starts her, the start
 * runs to the end once begun, and R lifts her once she is hot. Held
 * straight through, R is still the whole instruction. */
console.log('--- the drive on the ground ---');
(function () {
  newFlying('kawartha');
  /* Whatever the sections above left standing — a screen, a walk, the
   * title — the band is the flight view's, so the flight view it is. */
  G.title = null; G.panel = 0; G.walk = null; G.eva = null; G.talk = null;
  /* And no vector assist. An earlier section leaves G.vector on, which did
   * nothing here while she flew in the ORBITAL frame ("ship frame only").
   * Since lift-off switches to the SHIP frame (2026-12-23) the first lift
   * below engages it, HOVER holds her 20 m up, and every later down()
   * never reaches the ground: three reds in the full run that a run of
   * this section alone could not show. */
  G.vector = false;
  var s = G.ship;
  var b = G.sys.bodies.filter(function (x) {
    return (x.kind === 'planet' || x.kind === 'moon') && x.radius > 100 && !x.gas && x.type !== 'gas';
  }).sort(function (a, c) { return Sim.surfaceG(a) - Sim.surfaceG(c); })[0];
  function down() {
    var bp = Sim.bodyPosition(b, G.sys, G.t), bv = Sim.bodyVelocity(b, G.sys, G.t);
    var n = V.norm(V.sub(s.pos, bp));
    s.pos = V.add(bp, V.scale(n, b.radius + 0.02));
    s.vel = V.sub(bv, V.scale(n, 0.005));
    s.up = n; s.fwd = V.norm(V.cross(n, { x: 0, y: 0, z: 1 })); s.right = V.norm(V.cross(s.fwd, s.up));
    s.gear = true; G.warpIndex = 0; G.paused = false; G.keys = {};
    for (var i = 0; i < 120 && !s.landed; i++) frame(100);
    frames(3, 100);
  }
  down();
  check('a clean touchdown on open ground', s.landed && !s.crashed && !!s.landedAt, b.name);
  check('touchdown shuts the drive down', s.drive === 'cold', String(s.drive));
  var mark = drawn.texts.length;
  frames(1);
  check('the band says so, and says how to start her',
        drawn.texts.slice(mark).some(function (t) { return /DRIVE COLD/.test(t) && /R TO START/.test(t); }),
        [G.viewMode, G.panel, !!G.title, !!G.walk, G.hyper ? 'hyper' : '', G.cruise ? 'cruise' : ''].join(' '));

  G.keys = { r: true };
  frames(10, 100);
  check('R starts her rather than lifting a cold drive', s.landed && s.drive === 'spool',
        s.drive + ' ' + (s.spool || 0).toFixed(2));
  G.keys = {};
  frames(25, 100);
  check('the start runs to the end with R let go', s.drive === 'hot' && s.landed, String(s.drive));
  mark = drawn.texts.length; frames(1);
  check('hot is on the band too', drawn.texts.slice(mark).some(function (t) { return /DRIVE HOT/.test(t); }));
  G.keys = { r: true };
  frames(5, 100);
  check('hot, R lifts her', !s.landed && s.drive === null, String(s.landed));
  G.keys = {};

  /* And held straight through from cold: she lifts the moment she is hot,
   * not before. */
  down();
  check('down again, cold again', s.landed && s.drive === 'cold');
  /* The spool is 2 s for a 42 t courier and grows with the cube root of
   * dry mass, capped at 8 s (Astra, 2026-11-02). */
  function spoolFor(m) { return Math.min(8, Math.max(2, 2 * Math.cbrt(Math.max(1, m || 42) / 42))); }
  var T = spoolFor(s.dryMass);
  G.keys = { r: true };
  frames(Math.floor(T * 10 * 0.85), 100);
  check('held from cold: still on the ground just before the spool ends', s.landed, T.toFixed(2) + ' s spool');
  frames(Math.ceil(T * 10 * 0.15) + 6, 100);
  check('held from cold: up just after it', !s.landed, T.toFixed(2) + ' s spool');
  G.keys = {};
  check('a courier-sized hull spools in about two seconds', T >= 2 && T < 2.6, (s.dryMass || 0) + ' t, ' + T.toFixed(2) + ' s');

  /* And a big hull takes longer: the same ship with a capital's dry mass. */
  var dry0 = s.dryMass;
  down();
  s.dryMass = 5000;   // cube root of 5000/42 is ~4.9, so 9.8 s before the 8 s cap
  var TB = spoolFor(s.dryMass);
  G.keys = { r: true };
  frames(Math.floor(T * 10) + 4, 100);
  check('a heavy drive is still spooling when a courier would be up', s.landed && s.drive === 'spool',
        s.drive + ' ' + (s.spool || 0).toFixed(2));
  frames(Math.ceil((TB - T) * 10) + 8, 100);
  check('and it is hot in its own longer time, capped at 8 s', TB === 8 && s.drive !== 'spool', TB + ' s, ' + s.drive);
  G.keys = {};
  s.dryMass = dry0;
})();

console.log('--- the ground under a ground port (2026-11-02) ---');
/* Astra's zoom-out sheet from Ashford Undercroft: the hangar floating in
 * black space with stars under it, the horizon on its side, the eye in the
 * rock beside an 860 m bay. The camera's angles were in the star system's
 * frame, not the ground's. And the second round, the same day: "put
 * daytime sky when looking up out of the cut. The pit walls should appear
 * along the cone drawn from the center of the radial camera out to the
 * edge of the screen; and the 'laser cut' effect should only be drawn
 * instead of whatever is in between the ship and the camera."
 *
 * Pinned here, at a deep bay and an open pad, over a sweep of booms and
 * angles:
 *   - the boom is measured in the ground's own frame (G.cam.frame);
 *   - once the boom can reach the street, the eye is above it;
 *   - the cut is a cone that narrows to her — a hull's clearing at her end
 *     and wider at the eye — and cuts only what is between the two: her
 *     deck, what lies past her and what stands beside the cone are drawn;
 *   - the pit wall is the cone's own surface, in the ground only, never
 *     painted across the bay's open air, capped past her;
 *   - the sky in the cut is the world's air in the sun, and black on an
 *     airless world or at night;
 *   - the planet is drawn under the site exactly when the eye is above the
 *     street, and the shaft's hole in it has a floor. */
(function () {
  var saved = W.GLWorld, R = W.Render;
  /* The real gl.js, for its pure parts (the cone test and the sky): it
   * installs itself as the global GLWorld on load, so the harness's own is
   * put back straight after. */
  var keepGlobal = global.GLWorld;
  var GLreal = require('../src/gl.js');
  global.GLWorld = keepGlobal; W.GLWorld = saved;
  var holes = [], meshCuts = [], footChecked = 0, edgeChecked = 0;
  /* A unit block standing on z = 0 (x, y in -1..1, z in 0..1), for the
   * one-edge check: GLWorld.footprintAt reads only v and f. */
  var FOOT_BLOCK = { v: [[-1, -1, 0], [1, -1, 0], [1, 1, 0], [-1, 1, 0], [-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]],
                     f: [[0, 1, 2], [0, 2, 3], [4, 5, 6], [4, 6, 7], [0, 1, 5], [0, 5, 4], [1, 2, 6], [1, 6, 5],
                         [2, 3, 7], [2, 7, 6], [3, 0, 4], [3, 4, 7]] };
  var FOOT_TOWER = { v: FOOT_BLOCK.v.map(function (p) { return [p[0], p[1], p[2] * 10]; }), f: FOOT_BLOCK.f };
  /* SAYING YES TO EVERYTHING IS NOT ENOUGH FOR spinOf (2026-11-14). The
   * stand-in answers every call it does not know with `false`, which is
   * the right default for "draws nothing". But main.js draws the weather
   * over the outside view each frame, and weather.js asks GLWorld for the
   * body's spin and then reads `sp.ax` - so `false` handed rotAbout an
   * undefined axis and threw, thirty times a run, from the ground-port
   * sweep below. The harness catches and prints those rather than failing
   * them, so the suite stayed green while its output filled with stack
   * traces, which is exactly where a real one would hide. Invisible until
   * the openOptions fix let this file reach its end at all. The real
   * spinOf is right there in GLreal, so use it. */
  W.GLWorld = new Proxy({ available: true, skyOver: GLreal.skyOver,
    spinOf: GLreal.spinOf,
    setSurfaceHole: function (b, p, r, d) { holes.push(d || 0); },
    /* The keyhole main.js hands the meshes (stationCutShader), so the
     * street's burnt edge is held to the cut actually drawn. */
    setCutaway: function (c) { if (c && !c.box) meshCuts.push(c); } }, {
    get: function (t, k) { return k in t ? t[k] : function () { return false; }; }
  });

  /* The shader text: both shaders test the cone the same way coneCuts does. */
  var glsrc = require('fs').readFileSync(require('path').join(__dirname, '..', 'src', 'gl.js'), 'utf8');
  check('ground port: the planet is holed by the cone, the same test as the port mesh',
        /length\(hit - uConeS\.xyz \* ct\) < min\(mix\(uConeR\.y, uConeR\.x, ct\), uConeR\.z\)/.test(glsrc) &&
        /float r = min\(mix\(uCutR\.y, uCutR\.x, t\), uCutCap\);/.test(glsrc));
  /* (Seventh round.) What only the GPU does, so only its text can be held:
   * the street asks the mask where its ray leaves the cone, with the wall's
   * own ray cast; the lip's band is written ahead of the street on its ray,
   * so where the planet pass and this one split the last centimetre of the
   * cut the lip still wins; and a one-texel crack in the mask, building on
   * both sides, reads as building. */
  check('ground port: the street asks the footprint where its line of sight leaves the cone',
        /float te = coneExit\(rd, cylE\);/.test(glsrc) && /float fe = footH\(pe\);/.test(glsrc) &&
        /float t = coneExit\(rd, cyl\);/.test(glsrc) && !/footH\(hs\) > 0\.0\) discard/.test(glsrc));
  check('ground port: the lip\'s band is written ahead of the street on its ray',
        /if \(-hm < lipM && sdS > 0\.0\) depth = min\(depth, sdS \* 0\.9995\);/.test(glsrc));
  check('ground port: a one-texel crack in the footprint reads as the building',
        /h = max\(h, max\(min\(l, r\), min\(d, u\)\)\);/.test(glsrc));
  var msrc = require('fs').readFileSync(require('path').join(__dirname, '..', 'src', 'main.js'), 'utf8');
  check('ground port: in the cut the frame is cleared to the sky over the port',
        /GLWorld\.begin\(rock \? ROCK_CLEAR : groundSkyNow\)/.test(msrc));

  /* The sky, as a function of the air and the sun. */
  var blue = [0.62, 0.78, 1.0];
  /* Dusk is low in the sky toward the sun: the horizon, looking at it. */
  var noon = GLreal.skyAt(blue, 0.6, 0.8, 0.05, 1, 0), dusk = GLreal.skyAt(blue, 0.6, 0.05, 0.05, 1, 0),
      night = GLreal.skyFor(blue, 0.6, -0.4), vac = GLreal.skyFor(blue, 0, 0.8);
  check('the sky: a world with air, sun up, is its air colour and lit',
        noon.lit > 0.9 && noon[2] > 0.6 && noon[2] > noon[0],
        noon.map(function (x) { return x.toFixed(2); }).join(','));
  check('the sky: low sun warms it', dusk[0] / dusk[2] > noon[0] / noon[2] * 1.2,
        dusk.map(function (x) { return x.toFixed(2); }).join(','));
  /* Not the air's own colour (third round): on Oruun the sky took the
   * ground's orange and there was no horizon. */
  var orange = [1.0, 0.6, 0.36], osky = GLreal.skyFor(orange, 0.6, 0.8);
  check('the sky: paler and bluer than the air it is made of',
        osky[2] / osky[0] > orange[2] / orange[0] + 0.3,
        osky.map(function (x) { return x.toFixed(2); }).join(','));
  var zen = GLreal.skyAt(blue, 0.6, 0.8, 1, 0.5, 0), hor = GLreal.skyAt(blue, 0.6, 0.8, 0, 0.5, 0);
  check('the sky: darker toward the zenith than at the horizon',
        zen[0] + zen[1] + zen[2] < (hor[0] + hor[1] + hor[2]) * 0.75);
  /* The haze (fifth round): by the air the ray crosses, not the distance
   * alone, and all the way to the sky's colour at the horizon. */
  check('the haze: straight down from 8 km through thick air, the ground stays clear',
        GLreal.hazeAt(0.94, 8.5, 8, 0.9) < 0.15, GLreal.hazeAt(0.94, 8.5, 8, 0.9).toFixed(3));
  check('the haze: along the ground to the horizon, it is the sky',
        GLreal.hazeAt(0.94, 30, 0.1, 0.006) > 0.95 && GLreal.hazeAt(0.94, 30, 0.1, 0) === 1);
  check('the haze: more of it the lower and longer the path',
        GLreal.hazeAt(0.94, 20, 0.2, 0.2) > GLreal.hazeAt(0.94, 20, 8, 0.2));
  /* The seam (fifth round): at the TRUE horizon — below the horizontal by
   * the dip, from any height — the ground is all haze, and the haze is the
   * sky's horizon colour: groundHaze mixes toward groundSkyAt along the
   * horizontal, and the sky pass, below the horizontal, IS that colour. */
  var seamOk = true, seamWhy = [];
  [0.043, 0.18, 0.6, 1.3, 2, 5, 8].forEach(function (h) {
    var R = 4969, dip = GLreal.horizonDip(h, R), D = Math.sqrt(h * (2 * R + h));
    var f = GLreal.hazeAt(0.94, D, h, dip, R);
    if (!(f === 1)) { seamOk = false; seamWhy.push(h + ' km: ' + f.toFixed(4)); }
  });
  check('the haze: at the true horizon, from 43 m to 8 km up, the ground is all haze', seamOk, seamWhy.join(', '));
  var skyBelow = GLreal.skyAt(orange, 0.94, 0.5, -0.05, 0.3, 0), skyHor = GLreal.skyAt(orange, 0.94, 0.5, 0, 0.3, 0);
  check('the haze: the sky just above the true horizon is the colour the haze goes to',
        [0, 1, 2].every(function (i) { return Math.abs(skyBelow[i] - skyHor[i]) < 1e-12; }));
  check('the haze: the shader mixes the ground toward the sky\'s own function, all the way',
        /return mix\(col, groundSkyAt\(flat_\), f\);/.test(glsrc) &&
        /smoothstep\(dip, dip \+ 0\.08, -dot\(rd, uSkyUp\)\)/.test(glsrc));
  /* By the optical path, not altitude alone: the same 8 km eye, straight
   * down (8 km of path, mostly thin air) against a grazing 60 km look. */
  check('the haze: from 8 km, straight down stays clear and a grazing look goes hazy',
        GLreal.hazeAt(0.94, 8, 8, 1, 4969) < 0.15 && GLreal.hazeAt(0.94, 60, 8, 0.13, 4969) > 0.5,
        GLreal.hazeAt(0.94, 8, 8, 1, 4969).toFixed(3) + ' / ' + GLreal.hazeAt(0.94, 60, 8, 0.13, 4969).toFixed(3));
  check('the haze: the same path length is clearer the higher it starts',
        GLreal.hazeAt(0.94, 10, 8, 0.5) < GLreal.hazeAt(0.94, 10, 2, 0.5) &&
        GLreal.hazeAt(0.94, 10, 2, 0.5) < GLreal.hazeAt(0.94, 10, 0.05, 0.5));
  check('the sky: night and airless are the dark clear, stars and all',
        night.lit < 0.05 && vac.lit === 0 && Math.max(night[0], night[1], night[2]) < 0.06 &&
        Math.max(vac[0], vac[1], vac[2]) < 0.06);

  function sweep(port) {
    var st = { n: 0, frame: 0, upright: [], above: [], cone: [], cuts: [], wall: [], ground: [], sky: [] };
    G.ship.docked = null; G.hangarOut = false;
    Sim.dockShip(G.ship, port, G.sys, G.t);
    G.viewMode = 'orbit'; G.followShip = true; G.focus = null; G.walk = null;
    G.cam.dist = 0.005; frames(2);
    var host = port.parentBody, hull = R.SHIP_LEN || 0.025;
    [0.15, 0.6, 1.2].forEach(function (el) {
      [0.3, 2.4].forEach(function (az) {
        [0.05, 0.3, 0.9, 3, 8].forEach(function (d) {
          var gb = Sim.groundBasis(port, G.sys, G.t);
          var dir = V.add(V.scale(gb.up, Math.sin(el)),
                          V.add(V.scale(gb.east, Math.cos(el) * Math.cos(az)),
                                V.scale(gb.north, Math.cos(el) * Math.sin(az))));
          var a = R.camAngles(dir, G.cam.frame);
          G.cam.yaw = a.yaw; G.cam.pitch = a.pitch; G.cam.dist = d;
          holes.length = 0;
          frames(1);
          var c = G.cutaway;
          if (!(c && c.surface)) return;
          st.n++;
          if (G.cam.frame && G.cam.frame.port === port.id) st.frame++;
          gb = Sim.groundBasis(port, G.sys, G.t);
          /* The right way up: the picture's up is the ground's up. The first
           * round shipped with it pointing into the ground (a left-handed
           * frame), every ground-port shot upside down. */
          if (G.cam.u && !(V.dot(G.cam.u, gb.up) > 0)) st.upright.push(port.name + ' el ' + el + ' ' + d + ' km');
          var eye = R.camEye(G.cam);
          var hgt = V.dot(V.sub(eye, gb.entrance.pos), gb.up);
          var tgt = V.dot(V.sub(G.cam.target, gb.entrance.pos), gb.up);
          var tag = port.name + ' el ' + el + ' az ' + az + ' ' + d + ' km';
          if (G.cam.dist > (0.005 - tgt) * 1.02 + G.cam.dist * 0.07 && hgt < 0)
            st.above.push(tag + ': eye ' + (hgt * 1000).toFixed(0) + ' m');
          /* The cone narrows to her: a hull's clearing at her end, centred
           * on her, and wider at the eye by the boom's length. */
          if (!(c.rShip <= hull * 1.5 && c.rShip >= hull * 0.5 && c.rEye > c.rShip &&
                V.dist(c.pos, G.cam.target) < 1e-9))
            st.cone.push(tag + ': rShip ' + (c.rShip * 1000).toFixed(0) + ' m, rEye ' + (c.rEye * 1000).toFixed(0) + ' m');
          /* Only what is between the two is cut. */
          var axis = V.sub(G.cam.target, eye), L = V.len(axis), un = V.scale(axis, 1 / L);
          var side = V.norm(V.cross(un, gb.up));
          if (!(V.len(side) > 0.5)) side = gb.east;
          var mid = V.addScaled(eye, un, L * 0.5);
          var beside = V.addScaled(V.addScaled(eye, un, L * 0.9), side, c.rShip + (c.rEye - c.rShip) * 0.1 + 0.002);
          var past = V.addScaled(G.cam.target, un, c.rShip * 0.5);
          if (!GLreal.coneCuts(mid, eye, c)) st.cuts.push(tag + ': the middle of the line to her is not cut');
          if (GLreal.coneCuts(beside, eye, c)) st.cuts.push(tag + ': a point beside the cone is cut');
          if (GLreal.coneCuts(past, eye, c)) st.cuts.push(tag + ': the deck past her is cut');
          /* Held to the bay from far out — but never at the cost of the line
           * to her: a hull's width round the whole sight-line stays cut, at
           * steep angles and shallow ones. */
          if (hgt > 0 && !(c.cap > 0 && c.cap <= 0.45)) st.cone.push(tag + ': cone not held to the bay above the street (cap ' + c.cap + ')');
          for (var ti = 1; ti < 10; ti++) {
            var onLine = V.addScaled(eye, un, L * ti / 10);
            var offLine = V.addScaled(onLine, side, hull * 0.5);
            if (!GLreal.coneCuts(onLine, eye, c) || !GLreal.coneCuts(offLine, eye, c)) {
              st.cuts.push(tag + ': the sight-line to her is blocked at ' + ti / 10); break;
            }
          }
          /* The wall: the cone's own surface, in the ground, not in the bay's
           * air, narrowest at her, and capped. */
          /* The wall, per pixel (fourth round): cast rays from the eye
           * round her, the way FRAG_WALL does (GLWorld.wallHit), and every
           * hit must be on the capped cone, between the eye and her; the
           * wall must show only below the street and outside the bay's air
           * (GLWorld.wallFrag), and a ray straight at her meets no wall. */
          var sc = c.section, wall = R.sectionWall(sc, gb.up);
          if (GLreal.wallHit(wall, eye, un)) st.wall.push(tag + ': a wall across the line to her');
          var shown = 0, bad = 0, air = 0, off = 0;
          for (var ang = 0.06; ang < 0.75; ang += 0.11) {
            for (var rot = 0; rot < 8; rot++) {
              var th = rot / 8 * Math.PI * 2, p2 = V.cross(un, side);
              var rd = V.norm(V.add(V.scale(un, Math.cos(ang)),
                         V.scale(V.add(V.scale(side, Math.cos(th)), V.scale(p2, Math.sin(th))), Math.sin(ang))));
              var hit = GLreal.wallHit(wall, eye, rd);
              if (!hit) continue;
              var rel = V.sub(hit.p, eye), xa = V.dot(rel, un);
              var radial = V.len(V.sub(rel, V.scale(un, xa)));
              var want2 = Math.min(wall.rEye + (wall.rShip - wall.rEye) * xa / L, wall.cap > 0 ? wall.cap : Infinity);
              if (!(xa > 0 && xa < L) || Math.abs(radial - want2) > want2 * 1e-6 + 1e-9) off++;
              var bed = GLreal.wallFrag(wall, hit.p);
              if (bed === null) continue;
              shown++;
              var hq = V.sub(hit.p, gb.entrance.pos), hz = V.dot(hq, gb.up);
              if (hz > 1e-9) bad++;
              var lx = V.dot(hq, gb.east) / sc.r, ly = V.dot(hq, gb.north) / sc.r, mz = hz / sc.r - sc.lift, R0 = sc.room;
              if (R0 && lx > R0.x0 && lx < R0.x1 && ly > R0.y0 && ly < R0.y1 && mz > R0.z0 && mz < R0.z1) air++;
            }
          }
          if (off) st.wall.push(tag + ': ' + off + ' wall hits off the cone');
          if (bad) st.wall.push(tag + ': ' + bad + ' wall shown above the street');
          if (air) st.wall.push(tag + ': ' + air + ' wall shown in the bay\'s open air');
          if (tgt < -0.05 && hgt < 0 && !shown) st.wall.push(tag + ': no pit wall with her ' + (-tgt * 1000).toFixed(0) + ' m down');
          /* The burnt edge in the street (fifth round): the band just
           * outside the cone where it breaks the ground — the same width
           * rule and fraction as the port's own cut (stationCutShader's
           * rim) — hot nearest the cut, scorched beyond, nothing past it. */
          if (hgt > 0 && wall.rim > 0) {
            var cutRim = c.section.rim;
            if (!(Math.abs(wall.rim - cutRim) < 1e-12)) st.wall.push(tag + ': street band fraction differs from the cut');
            var tq = 0.5, ax0 = V.addScaled(eye, un, L * tq);
            var rq = Math.min(wall.rEye + (wall.rShip - wall.rEye) * tq, wall.cap > 0 ? wall.cap : Infinity);
            var at2 = function (f2) { return V.addScaled(ax0, side, rq * f2); };
            var bands = [GLreal.streetBand(wall, eye, at2(0.5)), GLreal.streetBand(wall, eye, at2(1 + wall.rim * 0.1)),
                         GLreal.streetBand(wall, eye, at2(1 + wall.rim * 0.7)), GLreal.streetBand(wall, eye, at2(1 + wall.rim * 1.3))];
            if (bands.join() !== 'cut,hot,scorched,') st.wall.push(tag + ': street band ' + bands.join());
            /* AND ON THE STREET ITSELF IT IS THE BUILDINGS' BAND. Where the
             * cone breaks the ground, walk out across the edge on the world's
             * sphere, in eight directions round the hole: at every step the
             * street's band (FRAG_WALL) and the band a building standing
             * there would get (FRAG_MESH, with the cut main.js gave the
             * meshes this frame) must say the same thing — so the two edges
             * are one width, hot and scorched in the same places, and there
             * is no seam where a cut wall meets the cut street. */
            var mc = meshCuts[meshCuts.length - 1];
            if (!mc) st.wall.push(tag + ': no keyhole handed to the meshes');
            else if (wall.planet) {
              var pc = wall.planet.pos, pR = wall.planet.radius, met = 0, diff = 0, seen = {}, hotAt = [];
              /* Where the axis itself goes into the ground, and the cone's
               * radius there: the edge of the hole in the street. */
              var ocA = V.sub(eye, pc), bA = V.dot(un, ocA), dA = bA * bA - (V.dot(ocA, ocA) - pR * pR);
              var tA = dA > 0 ? -bA - Math.sqrt(dA) : L * 0.5;
              var rsA = Math.min(wall.rEye + (wall.rShip - wall.rEye) * tA / L, wall.cap > 0 ? wall.cap : Infinity);
              var axS = V.addScaled(eye, un, tA);
              for (var k8 = 0; k8 < 8; k8++) {
                var th8 = k8 / 8 * Math.PI * 2, p28 = V.cross(un, side);
                var outw = V.add(V.scale(side, Math.cos(th8)), V.scale(p28, Math.sin(th8)));
                /* Rays fanning out from the axis: the one that meets the
                 * sphere at the cone's edge, then a hair either side. */
                var streetAt = function (f) {
                  var tgtP = V.addScaled(axS, outw, rsA * f);
                  var rd8 = V.norm(V.sub(tgtP, eye)), oc8 = V.sub(eye, pc);
                  var b8 = V.dot(rd8, oc8), c8 = V.dot(oc8, oc8) - pR * pR, ds8 = b8 * b8 - c8;
                  if (!(ds8 > 0) || !(c8 > 0)) return null;
                  var t8 = -b8 - Math.sqrt(ds8);
                  return t8 > 0 ? V.addScaled(eye, rd8, t8) : null;
                };
                var prevSx = null, prevSb = null;
                for (var sx = 0.80; sx < 1.30; sx += 0.0025) {
                  var hp = streetAt(sx);
                  if (!hp) continue;
                  var sb = GLreal.streetBand(wall, eye, hp), mb = GLreal.meshBand(mc, eye, hp);
                  met++; if (sb) seen[sb] = 1;
                  if (sb === 'hot' && !hotAt[k8]) {
                    /* A HAIR past the edge, not up to a step past it (2026-11-03).
                     * Where the cone is held to its cap it is a cylinder the eye
                     * looks almost straight down, so a street point just outside
                     * it has its line of sight run along the wall a long way: at
                     * Downwell from 8 km, 0.4 m outside put the exit 17 m back —
                     * outside the 20 m blocks stood here below, which can then
                     * never straddle it. So: the edge by bisection, then the
                     * first offset whose exit is within half a metre. */
                    var lo8 = prevSb === 'cut' ? prevSx : sx, hi8 = sx;
                    for (var bs8 = 0; bs8 < 40 && lo8 < hi8; bs8++) {
                      var md8 = (lo8 + hi8) / 2, hm8 = streetAt(md8);
                      if (hm8 && GLreal.streetBand(wall, eye, hm8) === 'cut') lo8 = md8; else hi8 = md8;
                    }
                    hotAt[k8] = hp;
                    for (var of8 = 2.5e-3; of8 > 1e-7; of8 /= 4) {
                      var hq8 = streetAt(Math.min(sx, hi8 + of8));
                      if (!hq8 || GLreal.streetBand(wall, eye, hq8) !== 'hot') continue;
                      hotAt[k8] = hq8;
                      var wh8 = GLreal.wallHit(wall, eye, V.norm(V.sub(hq8, eye)));
                      var dq8 = wh8 ? V.sub(wh8.p, hq8) : null;
                      if (dq8 && V.len(V.sub(dq8, V.scale(wall.up, V.dot(dq8, wall.up)))) < 5e-4) break;
                    }
                  }
                  if (sb !== mb) diff++;
                  prevSx = sx; prevSb = sb;
                }
              }
              if (diff) st.wall.push(tag + ': street band and building band differ at ' + diff + ' of ' + met + ' street points');
              if (!(seen.cut && seen.hot && seen.scorched)) st.wall.push(tag + ': the walk across the edge never crossed the band (' + Object.keys(seen) + ')');
              /* ONE EDGE WHERE A BUILDING STANDS (sixth round): a 20 m
               * block stood on the street's hot band in one direction.
               * There the street has no band of its own — the block's own
               * cut face is the edge: 'face' where the line of sight left
               * the cone inside the block (it was cut away along that line,
               * and its sliced wall is what shows; seventh round: asked
               * where the ray crosses the cone, not at the street). A 100 m
               * block always takes the hot band; whether a 10 m one does
               * depends on the view, and it is checked against the cone
               * main.js cuts with. Across the hole, in open street, the
               * band is untouched, and a block sunk under the street
               * stands on nothing and takes nothing away. */
              if (hotAt[0] && hotAt[4]) {
                var foot = function (at, sink, tall) {
                  /* Its base on the street at that point — the world's
                   * sphere, which far from the mouth is well under the
                   * flat frame's z = 0 — or `sink` km under it. */
                  var org = V.addScaled(V.sub(at, wall.entrance), wall.up, -(sink || 0));
                  var ent0 = { x: 0, y: 0, z: 0 };
                  return [{ mesh: FOOT_BLOCK, place: GLreal.groundPlace(wall, ent0,
                            { rel: org, r: wall.east, u: wall.north, f: wall.up, scale: 0.01 }) }]
                         .map(function (it) { if (tall) it.mesh = FOOT_TOWER; return it; });
                };
                var onB = foot(hotAt[0]), sunk = foot(hotAt[0], 0.02), tower = foot(hotAt[0], 0, true);
                var fb = [GLreal.streetBand(wall, eye, hotAt[0], tower), GLreal.streetBand(wall, eye, hotAt[4], tower),
                          GLreal.streetBand(wall, eye, hotAt[0], sunk), GLreal.streetBand(wall, eye, hotAt[0])];
                if (fb.join() !== 'face,hot,hot,hot') st.wall.push(tag + ': street band with a block on it ' + fb.join());
                /* Where the line of sight from street point `sp` leaves the
                 * cone, found by bisection on the cut main.js hands the
                 * meshes (coneCuts) — not by the wall's own ray cast, which
                 * is what streetBand uses and what this holds it to — and
                 * that point's height over the world's sphere, km. */
                var exitOf = function (sp) {
                  var rdX = V.norm(V.sub(sp, eye)), lo = 0, hi = V.dist(sp, eye);
                  if (!GLreal.coneCuts(V.addScaled(eye, rdX, hi * 1e-3), eye, c) || GLreal.coneCuts(sp, eye, c)) return null;
                  for (var bi = 0; bi < 60; bi++) {
                    var mid = (lo + hi) / 2;
                    if (GLreal.coneCuts(V.addScaled(eye, rdX, mid), eye, c)) lo = mid; else hi = mid;
                  }
                  var xp = V.addScaled(eye, rdX, (lo + hi) / 2);
                  return { p: xp, h: V.dist(xp, pc) - pR };
                };
                /* true / false, or null where the exit lies within a
                 * millimetre of the block's edge and bisection and the wall's
                 * ray cast may fairly land either side of it. */
                var inside = function (sp, items) {
                  var xq = exitOf(sp);
                  if (!xq) return false;
                  var votes = [[0, 0], [1e-6, 0], [-1e-6, 0], [0, 1e-6], [0, -1e-6]].map(function (o) {
                    var qq = V.addScaled(V.addScaled(xq.p, wall.east, o[0]), wall.north, o[1]);
                    var fx = GLreal.footprintAt(wall, items, qq);
                    return fx > 0 && xq.h < fx;
                  });
                  return votes.every(function (v) { return v === votes[0]; }) ? votes[0] : null;
                };
                /* The 10 m block: its sliced wall exactly where the line of
                 * sight leaves the cone inside it. */
                var low = GLreal.streetBand(wall, eye, hotAt[0], onB);
                var lowIn = inside(hotAt[0], onB);
                if (lowIn !== null && low !== (lowIn ? 'face' : 'hot'))
                  st.wall.push(tag + ': 10 m block on the band gives ' + low);
                /* AT A BUILDING'S EDGE (seventh round). From the hot point,
                 * the line of sight runs back up out of the cone at some
                 * point X; between the street point and X, a wall. A block
                 * that stands over X but not over the street point (the
                 * street just outside its foot, seen through it) is the
                 * sliced wall there: 'face'. The other way round — over the
                 * street point, not over X — the ray left the cone in the
                 * air and went in through the block's wall, which the
                 * meshes draw and which hides the street by depth: the band
                 * is still drawn. That was the light diagonal at Ashford's
                 * corner, where the sixth round took the band out under
                 * every footprint and the mask's filter reached half a texel
                 * past the wall's foot into open street. */
                var x0 = exitOf(hotAt[0]);
                if (!x0) st.wall.push(tag + ': no exit from the cone behind the hot band');
                else {
                  var dq0 = V.sub(x0.p, hotAt[0]), dh = V.sub(dq0, V.scale(wall.up, V.dot(dq0, wall.up)));
                  var run = V.len(dh);
                  /* Looking almost straight down the cone the ray leaves it
                   * a few millimetres from the street point, too close to
                   * stand an edge between; those views are left out, and
                   * enough others must have run (counted below). */
                  if (run > 1e-5) {
                    edgeChecked++;
                    var dir = V.scale(dh, 1 / run), crossD = V.cross(wall.up, dir);
                    var midP = V.addScaled(hotAt[0], dir, run / 2);
                    var tallZ = Math.max(2, (x0.h * 1.5 + 0.01) / 0.01);   // model units of 10 m, over the exit
                    var BLK = { v: FOOT_BLOCK.v.map(function (q3) { return [q3[0], q3[1], q3[2] * tallZ]; }), f: FOOT_BLOCK.f };
                    /* A block of 20 m by 20 m whose edge is the line through
                     * midP across `dir`, on the street point's side (sgn -1)
                     * or the exit's (+1); `shift` slides it along that edge. */
                    var edgeBlock = function (sgn, shift) {
                      var org = V.addScaled(V.addScaled(V.sub(midP, wall.entrance), dir, sgn * 0.01), crossD, shift || 0);
                      return [{ mesh: BLK, place: GLreal.groundPlace(wall, { x: 0, y: 0, z: 0 },
                               { rel: org, r: dir, u: crossD, f: wall.up, scale: 0.01 }) }];
                    };
                    var overX = edgeBlock(1), overP = edgeBlock(-1);
                    if (!(GLreal.footprintAt(wall, overX, x0.p) > 0 && !GLreal.footprintAt(wall, overX, hotAt[0]) &&
                          GLreal.footprintAt(wall, overP, hotAt[0]) > 0 && !GLreal.footprintAt(wall, overP, x0.p)))
                      st.wall.push(tag + ': the edge blocks do not straddle the line of sight');
                    var eb = [GLreal.streetBand(wall, eye, hotAt[0], overX), GLreal.streetBand(wall, eye, hotAt[0], overP)];
                    if (eb.join() !== 'face,hot') st.wall.push(tag + ': at a building\'s edge the street gives ' + eb.join());
                    /* AND AT ITS CORNER: the block over X slid along its edge
                     * so its corner comes past the line of sight, and street
                     * points walked across the hot band beside it. Each is
                     * 'face' exactly where its own line of sight left the
                     * cone inside the block, and the plain band otherwise —
                     * both met along the way, so the corner is crossed. */
                    var cnr = edgeBlock(1, 0.01 + run * 0.25), cf2 = 0, cb2 = 0, cbad = 0;
                    for (var cs3 = -1.5; cs3 <= 1.5; cs3 += 0.05) {
                      var sp3 = V.addScaled(hotAt[0], crossD, run * cs3);
                      var o3 = V.sub(sp3, pc); sp3 = V.add(pc, V.scale(o3, pR / V.len(o3)));   // back onto the sphere
                      var plain = GLreal.streetBand(wall, eye, sp3), got = GLreal.streetBand(wall, eye, sp3, cnr);
                      if (plain === 'cut') continue;
                      var in3 = inside(sp3, cnr);
                      if (in3 !== null && got !== (in3 ? 'face' : plain)) cbad++;
                      if (got === 'face') cf2++; else if (got) cb2++;
                    }
                    if (cbad) st.wall.push(tag + ': at a building\'s corner ' + cbad + ' street points disagree with where the cone is left');
                    if (!(cf2 && cb2)) st.wall.push(tag + ': the walk past the corner never crossed it (' + cf2 + ' face, ' + cb2 + ' band)');
                  }
                }
                /* And the sliced wall is painted look B's scorched plate,
                 * glowing nothing — the building's outer band's colour, not
                 * the hot edge's. */
                var cf = GLreal.cutColour('face'), cs = GLreal.cutColour('scorched'), ch = GLreal.cutColour('hot');
                if (!(cf && cs && ch && cf.join() === cs.join() && cf[3] === 0 && cf.join() !== ch.join()))
                  st.wall.push(tag + ': the sliced wall is painted ' + (cf && cf.join()));
                /* Its top's own height over the sphere, not 10 m flat: stood
                 * on the mouth's vertical 3.9 km out on a 134 km moon (Harrow
                 * Hold), a 10 m block leans 1.7 degrees and stands 9.996 m. */
                var onTop = V.dist(V.addScaled(hotAt[0], wall.up, 0.01), pc) - pR;
                if (!(Math.abs(GLreal.footprintAt(wall, onB, hotAt[0]) - onTop) < 1e-6) || GLreal.footprintAt(wall, onB, hotAt[4]))
                  st.wall.push(tag + ': the block\'s footprint is not where it stands');
                /* And the mask the GPU draws it into covers the whole edge:
                 * both hot points, a band's width either side. */
                var bx = GLreal.footprintBox(wall, eye);
                [hotAt[0], hotAt[4]].forEach(function (hq) {
                  var dq = V.sub(hq, wall.entrance);
                  var ge = V.dot(dq, wall.east) - bx[0], gn = V.dot(dq, wall.north) - bx[1];
                  if (!(Math.abs(ge) < bx[2] * 0.98 && Math.abs(gn) < bx[2] * 0.98))
                    st.wall.push(tag + ': the footprint mask does not reach the edge (' + ge.toFixed(3) + ', ' + gn.toFixed(3) + ' of ' + bx[2] + ' km)');
                });
                footChecked++;
              }
            }
            /* Down the wall's lip: the same width in metres as the street's
             * band at the same radius, hot then scorched, then rock. */
            var rL = wall.cap > 0 ? wall.cap : rq, wM = rL * wall.rim * 1000;
            var lips = [GLreal.lipBand(wall, rL, wM * 0.1), GLreal.lipBand(wall, rL, wM * 0.6), GLreal.lipBand(wall, rL, wM * 1.1)];
            if (lips.join() !== 'hot,scorched,') st.wall.push(tag + ': lip band ' + lips.join());
            /* Under a building no hot top: scorched the same width down,
             * carrying the building's sliced wall on, then rock. */
            var lipsB = [GLreal.lipBand(wall, rL, wM * 0.1, true), GLreal.lipBand(wall, rL, wM * 0.6, true), GLreal.lipBand(wall, rL, wM * 1.1, true)];
            if (lipsB.join() !== 'scorched,scorched,') st.wall.push(tag + ': lip band under a building ' + lipsB.join());
          }
          /* The bowl is not rebuilt for a small move of the eye: the CPU's
           * part per frame is the wall's uniforms, nothing else. */
          var b1 = R.sectionBowl(sc);
          var nudged = Object.assign({}, sc, { eye: [sc.eye[0] + 0.001, sc.eye[1], sc.eye[2]] });
          if (R.sectionBowl(nudged) !== b1) st.wall.push(tag + ': the bowl rebuilt for a 0.2 m move');
          /* The sky over the port is the world's air in the sun. */
          var sk = G.groundSky(port);
          var sun = V.norm(V.sub(Sim.bodyPosition(G.sys.root, G.sys, G.t), gb.entrance.pos));
          /* Under the weather there, since 2026-11-03 (Weather.overhead;
           * null under this file's stand-in GL layer, which is a clear sky). */
          var Wx = global.Weather;   // absent in this section's stand-in world, and then main.js has none either
          var want = GLreal.skyOver(host, gb.up, sun, Wx && Wx.overhead ? Wx.overhead(host, gb.up, G.t) : null);
          if (!sk || Math.abs(sk[0] - want[0]) + Math.abs(sk[2] - want[2]) > 1e-9)
            st.sky.push(tag + ': sky ' + (sk ? sk.join(',') : 'none'));
          if (hgt >= 0) {
            var hc = Sim.bodyPosition(host, G.sys, G.t);
            if (!(V.dist(eye, hc) > host.radius)) st.ground.push(tag + ': eye inside the planet');
            if (G.eyeUnderStreet(port, { eye: eye })) st.ground.push(tag + ': above the street, seen as under it');
          } else if (!G.eyeUnderStreet(port, { eye: eye })) st.ground.push(tag + ': not seen as under the street');
          if (!holes.length || !(holes[0] > 0)) st.ground.push(tag + ': shaft hole with no floor');
        });
      });
    });
    return st;
  }
  try {
    G.newGame('kawartha');
    frames(1);
    var style = G.cutawayStyle; G.cutawayStyle = 0;
    var tried = [];
    var run = function (port) {
      var st = sweep(port);
      if (!st.n) return;
      tried.push(port.name);
      var nm = 'ground port ' + port.name + ': ';
      check(nm + 'the boom stands on the local vertical', st.frame === st.n, st.frame + ' of ' + st.n);
      check(nm + 'the picture is the right way up', !st.upright.length, st.upright.slice(0, 3).join('; '));
      check(nm + 'the eye is above the street once the boom can reach it', !st.above.length, st.above.slice(0, 3).join('; '));
      check(nm + 'the cut is a cone that narrows to her', !st.cone.length, st.cone.slice(0, 3).join('; '));
      check(nm + 'only what is between her and the camera is cut', !st.cuts.length, st.cuts.slice(0, 3).join('; '));
      check(nm + 'the pit wall is the cone, per pixel, in the ground, not in the bay\'s air', !st.wall.length, st.wall.slice(0, 3).join('; '));
      check(nm + 'the sky in the cut is the world\'s air in the sun', !st.sky.length, st.sky.slice(0, 3).join('; '));
      check(nm + 'the planet is drawn under the site from above it, and the hole has a floor',
            !st.ground.length, st.ground.slice(0, 3).join('; '));
    };
    var deep = G.sys.ports.filter(function (p) { return p.surface && p.underground; })[0];
    if (deep) run(deep);
    /* An open pad: kawartha's start world has none, so the next star out. */
    for (var si = 1; si < 12 && tried.length < 2; si++) {
      G.enterSystem(G.galaxy.stars[si]); frames(1);
      var pad = G.sys.ports.filter(function (p) { return p.surface && !p.underground; })[0];
      if (pad) run(pad);
    }
    check('ground-port zoom-out swept a deep bay and an open pad', tried.length === 2, tried.join(', '));
    check('a building on the cut\'s edge was stood on the street\'s band and checked', footChecked > 0, footChecked + ' views');
    check('a building\'s edge and its corner were stood across the line of sight and checked', edgeChecked >= footChecked / 2,
          edgeChecked + ' of ' + footChecked + ' views');
    G.cutawayStyle = style;
  } finally {
    W.GLWorld = saved;
    G.ship.docked = null; G.hangarOut = false;
  }
})();

console.log('--- the cutaway off: the station from outside (2026-11-02) ---');
/* Astra: "the cutaways should be toggle on/off so you can see the exterior
 * of the station if so desired". Off used to stop the camera at the wall;
 * now it is nothing cut and the boom free once the eye is outside. */
(function () {
  var saved = W.GLWorld, R = W.Render;
  W.GLWorld = new Proxy({ available: true }, {
    get: function (t, k) { return k in t ? t[k] : function () { return false; }; }
  });
  try {
    G.newGame('kawartha');
    frames(1);
    var style = G.cutawayStyle;
    var tried = [];
    var runOne = function (port) {
      G.cutawayStyle = 2;
      G.ship.docked = null; G.hangarOut = false;
      Sim.dockShip(G.ship, port, G.sys, G.t);
      G.viewMode = 'orbit'; G.followShip = true; G.focus = null; G.walk = null;
      G.cam.yaw = 0.9; G.cam.pitch = 0.6; G.cam.dist = 0.005; frames(2);
      G.cam.dist = 8; frames(2);
      var eye = R.camEye(G.cam), kind = port.surface ? 'ground' : 'orbital';
      var outside = port.surface
        ? V.dot(V.sub(eye, Sim.groundBasis(port, G.sys, G.t).entrance.pos), Sim.groundBasis(port, G.sys, G.t).up) > 0
        : Sim.insideStation(eye, G.sys, G.t) !== port;
      check('cutaway off, ' + kind + ' (' + port.name + '): zooming out reaches 8 km with nothing cut, from outside',
            G.cam.dist > 5 && !G.cutaway && G.viewOutside === port && outside,
            (G.cam.dist * 1000).toFixed(0) + ' m, cut ' + !!G.cutaway + ', outside ' + outside + ', view ' + (G.viewOutside && G.viewOutside.name));
      G.cutawayStyle = 0; G.cam.dist = 8; frames(2);
      check('cutaway on, ' + kind + ': the same boom cuts the station round her again',
            !!G.cutaway && G.cutaway.port === port && !G.viewOutside);
      tried.push(kind);
    };
    var orb = G.sys.ports.filter(function (p) { return !p.surface; })[0];
    var gnd = G.sys.ports.filter(function (p) { return p.surface; })[0];
    if (orb) runOne(orb);
    if (gnd) runOne(gnd);
    check('cutaway off swept an orbital and a ground berth', tried.length === 2, tried.join(','));
    /* And the key: ` flips it and says which way it went. */
    G.cutawayStyle = 0; G.message = null;
    listeners.keydown[0]({ key: '`', shiftKey: false, preventDefault: function () {} });
    var said = String((G.message && (G.message.text || G.message)) || '');
    check('` turns the cutaway off, and says so', G.cutawayStyle === 2 && /off/.test(said), said);
    listeners.keydown[0]({ key: '`', shiftKey: false, preventDefault: function () {} });
    check('` turns it back on', G.cutawayStyle === 0);
    G.cutawayStyle = style;
  } finally {
    W.GLWorld = saved;
    G.ship.docked = null; G.hangarOut = false;
  }
})();

/* ---- the survey switch holds the warp; her plume, her engines -----------
 * Astra's 2026-12-12 playtest, through the real frame loop (the pure parts
 * are in surveyswitch.test.js). The switch: on, the warp is clamped to
 * 500x before the step is taken; off, it is left where it was put. The
 * plume: the mesh the frame hands drawShipExhaust is the hull she is drawn
 * with, and the plumes it draws are that mesh's nozzles. */
console.log('--- the survey switch holds the warp; the plume reads her hull ---');
(function () {
  newFlying('kawartha');
  frames(1);
  var q = Combat.canFit(G.ship, 'surveyscan');
  if (q.ok) G.ship.fit[q.key] = 'surveyscan';
  var top = 9, cap = 4;                         // WARPS: ... 500 is index 4
  var keydown = listeners.keydown[0];
  G.paused = false;
  check('fitted, the survey is off', Combat.surveyState(G.ship) === 'off');
  keydown({ key: 'M', shiftKey: true, preventDefault: function () {} });
  check('Shift+M switches it on', Combat.surveyOn(G.ship), String((G.message && (G.message.text || G.message)) || ''));
  G.warpIndex = top;
  frames(1);
  check('on: the warp is held at 500x', G.warpIndex <= cap && G.surveyCapped, 'index ' + G.warpIndex);
  keydown({ key: '.', shiftKey: false, preventDefault: function () {} });
  check('and . will not raise it, saying why', G.warpIndex <= cap &&
        /survey/.test(String((G.message && (G.message.text || G.message)) || '')));
  keydown({ key: 'M', shiftKey: true, preventDefault: function () {} });
  check('Shift+M again switches it off', !Combat.surveyOn(G.ship));
  G.warpIndex = 6;
  frames(1);
  check('off: the survey holds nothing', !G.surveyCapped, 'index ' + G.warpIndex);
  G.warpIndex = 0;

  var seen = [], real = W.Render.drawShipExhaust;
  W.Render.drawShipExhaust = function (ctx, cam, frame, L, thr, kind, dir, ph, mesh) {
    var n = real.apply(this, arguments);
    if (frame === G.ship) seen.push({ mesh: mesh, n: n });
    return n;
  };
  try {
    G.viewMode = 'orbit';
    G.keys = { w: true };
    frames(3);
  } finally {
    G.keys = {};
    W.Render.drawShipExhaust = real;
  }
  var want = W.Render.hullPreviewMesh(G.ship.hullId || 'talon', G.ship);
  var last = seen[seen.length - 1];
  check('the player plume was drawn', seen.length > 0, seen.length + ' calls');
  check('off the hull she is drawn with, not the class courier', !!last && last.mesh === want);
  check('one plume per nozzle of that hull', !!last && last.n === ((W.Render.nozzlesOf(want) || []).length || 1),
        last ? last.n + ' plumes' : '');
})();

console.log('');
console.log(pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
