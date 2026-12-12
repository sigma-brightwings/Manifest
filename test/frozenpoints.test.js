/* frozenpoints.test.js - nothing is left standing in absolute space
 * (2026-12-12, the frozen-point hunt).
 *
 *     node test/frozenpoints.test.js
 *
 * Every position in this game is star-centred. A planet does 30-50 km/s
 * round its star, so a world point kept from one moment and used at a later
 * one is somewhere else unless it is carried along. Astra found the first
 * (a mining laser's beams fanning astern to sparks in empty space); the
 * hunt found the rest. Pinned here, in real kawartha systems with the
 * player free-falling in orbit:
 *  - a tow from low orbit keeps her above the ground, and the velocity it
 *    reports is the velocity she has (it dragged her 724 km under Aelost
 *    III in thirty seconds);
 *  - a rescue tender closes: her range never opens past where she cast off
 *    from (it reached 2.8x in Oruun);
 *  - the scene of your own mayday is where you are, and whoever answers is
 *    told how fast it is moving (it was 10,625 km off, inside the planet,
 *    five minutes in);
 *  - a shot that ends on a rock goes on ending on the rock.
 */
'use strict';
var path = require('path');
var ROOT = path.resolve(__dirname, '..');
global.window = global;
function req(m) { return require(path.join(ROOT, 'src', m + '.js')); }
['vec3', 'rng', 'kepler', 'economy', 'generate', 'galaxy', 'sim'].forEach(req);
var Combat = req('combat');
['rings', 'survey', 'mining', 'scars', 'crew', 'journal', 'missions', 'shiptrade', 'captains', 'shipai', 'aggression',
 'hunters', 'rumours', 'comsats', 'milsats'].forEach(function (m) { try { req(m); } catch (e) { /* optional */ } });
var V = global.V, Sim = global.Sim, Gen = global.Gen, Galaxy = global.Galaxy;

var pass = 0, fail = 0;
function check(n, c, d) {
  if (c) { pass++; console.log('  ok   ' + n + (d ? '   ' + d : '')); }
  else { fail++; console.log('  FAIL  ' + n + (d ? '   ' + d : '')); }
}
var gal = Galaxy.build('kawartha');
function sysOf(id) {
  var st = gal.stars.filter(function (s) { return s.id === id; })[0];
  var s = Gen.generateSystem(st.seed, Galaxy.systemOpts(gal, st)); s.starId = st.id;
  return { sys: s, star: st };
}
function hooks() { var h = { said: [], say: function (m) { h.said.push(m); }, sound: function () {}, ledger: function () {} }; return h; }
function game(sys, star, ship, t) {
  return { seed: 'kawartha', t: t, galaxy: gal, here: star, sys: sys, standing: {}, journal: [], distress: [], wanted: {},
           ledgerLog: [], marks: {}, missions: [], doneMissions: {}, beams: [], explosions: [], keys: {}, panel: 0,
           tenderKills: 0, ship: ship };
}
function fall(ship, sys, t, dt) {
  var left = dt;
  while (left > 1e-9) {
    var s = Math.min(1, left), a = Sim.acceleration(ship.pos, sys, t);
    ship.vel = V.addScaled(ship.vel, a, s / 2); ship.pos = V.addScaled(ship.pos, ship.vel, s);
    a = Sim.acceleration(ship.pos, sys, t + s); ship.vel = V.addScaled(ship.vel, a, s / 2); t += s; left -= s;
  }
  return t;
}
function portWorld(sys) {
  return sys.bodies.filter(function (b) {
    return b.kind === 'planet' && sys.ports.some(function (p) { return p.parentBody === b && !p.surface; });
  })[0];
}
var t0 = 1e6;

console.log('--- a tow from low orbit (Aelost) ---');
(function () {
  var o = sysOf('s4'), sys = o.sys, planet = portWorld(sys);
  var port = sys.ports.filter(function (p) { return p.parentBody === planet && !p.surface; })[0];
  var ship = Sim.circularOrbit(planet, sys, t0, planet.radius * 0.05, 0, 0.7);
  Combat.initShip(ship); Sim.refreshShip(ship);
  var d = V.dist(ship.pos, Sim.bodyPosition(port, sys, t0)), secs = 2 * Math.sqrt(d / 0.02);
  Sim.beginTow(ship, port, sys, t0, secs);
  var t = t0, minAlt = Infinity, worstVel = 0, prev = V.clone(ship.pos);
  for (var i = 0; i < 600; i++) {
    t += 1; var r = Sim.stepTow(ship, sys, t); if (!r || r.done) break;
    var pb = Sim.bodyState(planet, sys, t);
    minAlt = Math.min(minAlt, V.dist(ship.pos, pb.pos) - planet.radius);
    worstVel = Math.max(worstVel, V.len(V.sub(ship.vel, V.sub(ship.pos, prev)))); prev = V.clone(ship.pos);
  }
  check('she stays above ' + planet.name + ' for the first ten minutes', minAlt > 100, 'lowest ' + Math.round(minAlt) + ' km');
  check('and the velocity on the tape is the velocity she has', worstVel < 1, 'worst ' + worstVel.toFixed(2) + ' km/s apart');
  /* An older save's tow has no fromVel: it still runs, as it did. */
  var old = Sim.circularOrbit(planet, sys, t0, planet.radius * 0.05, 0, 0.7);
  Combat.initShip(old); Sim.refreshShip(old);
  Sim.beginTow(old, port, sys, t0, secs); delete old.tow.fromVel;
  var ok = true; try { Sim.stepTow(old, sys, t0 + 5); } catch (e) { ok = false; }
  check('a tow saved before the fix still steps', ok && isFinite(old.pos.x));
})();

console.log('--- the rescue tender closes (Oruun, Unaq) ---');
['s1', 's7'].forEach(function (sid) {
  var o = sysOf(sid), sys = o.sys, planet = portWorld(sys);
  if (!planet) return;
  var ship = Sim.circularOrbit(planet, sys, t0, planet.radius * 0.5, 0.1, 0);
  Combat.initShip(ship); ship.cargo = {}; ship.credits = 5000; ship.thrusterFuel = 0; ship.fuelOut = true; ship.fuel = 2;
  Sim.refreshShip(ship);
  var G = game(sys, o.star, ship, t0), h = hooks();
  Combat.updateRescue(sys, G, t0, 0.1, h);
  if (!G.rescue) { check(sys.name + ': a tender answers', false, h.said.join(' | ')); return; }
  var spec = sys.patrols.filter(function (p) { return p.id === G.rescue.responder; })[0], r = G.rescue;
  var t = t0, T = r.handoffAt - r.scrambleUntil, dt = Math.max(0.5, T / 1500), d0 = null, maxD = 0;
  while (t < r.handoffAt - dt) {
    t = fall(ship, sys, t, dt); G.t = t;
    Combat.updateRescue(sys, G, t, dt, h);
    if (t < r.scrambleUntil) continue;
    var dd = V.dist(Sim.patrolState(spec, sys, t).pos, ship.pos);
    if (d0 === null) d0 = dd;
    maxD = Math.max(maxD, dd);
  }
  check(sys.name + ': her range never opens by a tenth', maxD < d0 * 1.1,
        Math.round(d0) + ' km at cast-off, ' + Math.round(maxD) + ' km at most');
});

console.log('--- the scene of a mayday is where you are (Aelost) ---');
(function () {
  var o = sysOf('s4'), sys = o.sys, planet = portWorld(sys);
  var ship = Sim.circularOrbit(planet, sys, t0, planet.radius * 0.3, 0.1, 0);
  Combat.initShip(ship); ship.cargo = {}; ship.credits = 5000; Sim.refreshShip(ship);
  var G = game(sys, o.star, ship, t0), h = hooks();
  var r = Combat.mayday(sys, G, t0, Combat.HELP_SECURITY, h), call = G.distress[0];
  check('somebody answers', !!(r && r.responder), r && r.text);
  if (!r || !r.responder) return;
  var t = t0;
  for (var i = 0; i < 300; i++) { t = fall(ship, sys, t, 1); G.t = t; Combat.updateDistress(sys, G, t, h); }
  check('five minutes on, the scene is the ship', V.dist(call.pos, ship.pos) < 1, V.dist(call.pos, ship.pos).toFixed(3) + ' km');
  check('the responder is aimed there', r.responder.respondPos && V.dist(r.responder.respondPos, ship.pos) < 1);
  check('and told how fast it is going', r.responder.respondVel && V.len(V.sub(r.responder.respondVel, ship.vel)) < 1e-6);
  call.until = t; Combat.updateDistress(sys, G, t + 1, h);
  check('let go, she is told nothing more', !r.responder.respondPos && !r.responder.respondVel);
})();

console.log('--- a beam that ends on a rock (Unameen) ---');
(function () {
  var Start = req('start'), o = sysOf('s353'), sys = o.sys;
  var at = Start.miningStand(sys, 0);
  var ship = Sim.makeShip(at.pos, at.vel);
  Combat.initShip(ship);
  Start.outfitMining(ship, { t: 0 });
  ship.fwd = at.fwd; ship.right = V.norm(V.cross(at.fwd, at.up)); ship.up = V.cross(ship.right, ship.fwd);
  var G = game(sys, o.star, ship, 0), h = hooks();
  G.keys[' '] = true;
  Combat.update(sys, G, 0, 0.1, h);
  var b = (G.beams || []).filter(function (x) { return x.target && x.target.rock; })[0];
  check('the laser found the rock', !!b);
  if (!b) return;
  check('its end carries the rock\'s velocity', b.target.vel && V.len(V.sub(b.target.vel, at.rock.vel)) < 1e-6 && b.target.t0 === 0);
  /* 0.4 s on, the carried end is still on the face; the bare point is not. */
  var later = V.addScaled(b.target.pos, b.target.vel, 0.4);
  var rockThen = V.addScaled(at.rock.pos, at.rock.vel, 0.4);
  check('0.4 s later it is still on the face', Math.abs(V.dist(later, rockThen) - at.rock.size) < 0.05,
        'left where it struck it would be ' + V.dist(b.target.pos, later).toFixed(1) + ' km away');
})();

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
