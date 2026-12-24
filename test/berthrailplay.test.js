/* berthrailplay.test.js - the carriage is under her, ridden in the whole
 * game (2026-12-24).
 *
 *     node test/berthrailplay.test.js
 *
 * berthrail.test.js holds the track to the ride's own path. This holds the
 * picture to both: at a spine station she is taken in and brought out again
 * with a stand-in GPU that keeps what it is handed, and the carriage must be
 * drawn at her feet every frame she is inside and off a lift, both ways.
 *
 * The art is loaded before the harness: see autodockgate.test.js. */
global.window = global;
require('../src/ports.js');
Object.keys(global.PortLib).forEach(function (id) {
  if (/^spine(-navy|-syn)?-[sml]$/.test(id)) global.PortGeo.load(id);
});
var H = require('./headless-boot.js');
var G = H.G, V = global.V, Sim = global.Sim, Render = global.Render, BR = global.BerthRail;

var pass = 0, fail = 0;
function check(n, c, d) {
  if (c) { pass++; console.log('  ok   ' + n + (d ? '   ' + d : '')); }
  else { fail++; console.log('  FAIL  ' + n + (d ? '   ' + d : '')); }
}

console.log('--- ridden in the whole game ---');
(function () {
  H.start('kawartha');
  G.tutorial = null;
  for (var i = 0; i < 3; i++) H.frame(16);
  var s = G.ship, port = G.sys.ports.filter(function (p) {
    var id = Render.portModelFor(p);
    return !p.surface && !p.underground && p.docking && /^spine/.test(id || '') && global.PortGeo.loaded(id);
  })[0];
  check('kawartha has a spine station with its art loaded', !!port);
  if (!port) return;
  var had = global.GLWorld, build = BR.buildJob, kits = [], drawn;
  BR.buildJob = function* (spec) { var k = yield* build(spec); kits.push(k); return k; };
  global.GLWorld = new Proxy({ available: true, queueMesh: function (cam, frame, mesh) { drawn.push({ m: mesh, at: frame.pos }); return true; } },
                             { get: function (t, k) { return k in t ? t[k] : function () { return false; }; } });
  /* Ride until it is over, and say on how many frames she was in there off a
   * lift, on how many of those the carriage and the track were drawn, and
   * how far the carriage was from her feet. */
  function same(x, m) { return x.m === m || !!(x.m && x.m.v === m.v); }
  function ride() {
    var out = { frames: 0, owed: 0, had: 0, track: 0, none: 0, off: 0, stray: 0 };
    for (; s.arrival && out.frames < 6000; out.frames++) {
      drawn = [];
      H.frame(50);
      var a = s.arrival, ap = G.arrivalPose;
      if (!a || !ap) break;
      var feet = Sim.rideFeet(s, port, G.sys, G.t, a.berth, a.entry, ap), kit = kits[kits.length - 1];
      if (feet.out && !ap.enclosed && kit) {
        /* Still outside: the carriage waits in there, never under her. */
        var w = drawn.filter(function (x) { return same(x, kit.deck); })[0];
        if (w && V.dist(w.at, s.pos) < 0.02) out.stray++;
      }
      if (feet.out || ap.legId === 'lift' || ap.legId === 'pad' || /^(board|ride|alight)$/.test(ap.ride || '')) continue;
      out.owed++;
      if (!kit) { out.none++; continue; }
      if (drawn.some(function (x) { return same(x, kit.track); })) out.track++;
      var d = drawn.filter(function (x) { return same(x, kit.deck); })[0];
      if (!d) continue;
      out.had++;
      /* Straight under her: the deck is drawn from her feet's own spot. */
      var up = Sim.portBasis(port, G.sys, G.t).up, dv = V.sub(d.at, s.pos), h = V.dot(dv, up);
      out.off = Math.max(out.off, V.len(V.addScaled(dv, up, -h)) * 1000);
    }
    return out;
  }
  function owes(name, r) {
    check(name + ': nothing is drawn under her while she is outside', r.stray === 0, r.stray ? r.stray + ' frames' : '');
    check(name + ': she is carried part of the way off a lift', r.owed > 60, r.owed + ' of ' + r.frames + ' frames');
    check(name + ': the track is up before she is in there', r.none === 0, r.none ? r.none + ' frames with none' : '');
    check(name + ': the carriage is drawn on every one of those frames', r.had === r.owed, r.had + ' of ' + r.owed);
    check(name + ': straight under her', r.had > 0 && r.off < 1.5, r.off.toFixed(2) + ' m off at most');
    check(name + ': and so is the track', r.track === r.owed, r.track + ' of ' + r.owed);
  }
  if (s.docked) Sim.undockShip(s, G.sys, G.t, 0.003);
  s.docked = null; s.arrival = null; G.autodock = null; G.aboard = null; G.walk = null; G.viewMode = 'orbit'; G.warpIndex = 0;
  var st = Sim.bodyState(port, G.sys, G.t), b0 = Sim.portBasis(port, G.sys, G.t);
  s.pos = V.addScaled(st.pos, b0.up, port.radius * 3); s.vel = V.clone(st.vel);
  G.focus = port;
  H.frame(16);
  /* To a berth she is carried to through a heavy bay: that is the long ride,
   * and the one a launch goes out by too. */
  var nb = (global.Gen.modelledBerths(port) || []).length, berth = -1;
  for (i = 0; i < nb && berth < 0; i++) if (global.Gen.berthRoute(port, i)) berth = i;
  check('it has a berth reached through its heavy bay', berth >= 0, 'berth ' + berth + ' of ' + nb);
  check('the port takes her', !!Sim.beginArrival(s, port, G.sys, G.t) && !!s.arrival);
  s.arrival.berth = berth; s.arrival.entry = global.Gen.berthRoute(port, berth).entry; s.arrival.dur = Sim.arrivalTotal(port, berth);
  owes('in', ride());
  check('she docks', s.docked === port.id, 'berth ' + (s.dockOffset && s.dockOffset.berth));
  for (i = 0; i < 40; i++) H.frame(50);
  G.walk = null; G.aboard = null; G.viewMode = 'orbit';
  H.key('u'); H.frame(50);
  check('U starts her out', !!(s.arrival && s.arrival.reverse), G.message);
  owes('out', ride());
  check('one track did for both', kits.length === 1, kits.length + ' built');
  global.GLWorld = had; BR.buildJob = build;
})();

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
