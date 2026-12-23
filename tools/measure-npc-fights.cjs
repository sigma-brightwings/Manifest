/* measure-npc-fights.cjs — how often a pilot actually sees one NPC fire on
 * another (2026-12-22).
 *
 *     node tools/measure-npc-fights.cjs [hours] [systemsPerSeed]
 *
 * Astra, on a call: "I have not once yet seen one ship fire upon another."
 * aggression.js has had NPC-on-NPC violence since October, so the question
 * is not whether it exists but how often its conditions are ever met
 * around a player. This runs the real per-frame pair - Sim.updateEncounters
 * then Aggression.update - with the player parked in two places a pilot
 * actually is, and counts every shot one NPC fires at another:
 *
 *   PORT  1,000 km off a port, riding along with it;
 *   LANE  200 km beside a hull in cruise between worlds, riding with her.
 *
 * Sim time steps at DT seconds, the way a frame does at moderate warp.
 *
 * 2026-12-22, `node tools/measure-npc-fights.cjs 3 6` (72 runs of 3 h):
 * a pirate awake near you in 0 runs; NPC-on-NPC shots in 2 (both cutters
 * arresting somebody), with or without raids.js; with it, 3 robberies
 * heard on the band.
 */
'use strict';
global.window = global.window || global;
['vec3', 'rng', 'kepler', 'economy', 'generate', 'sim'].forEach(function (m) { require('../src/' + m + '.js'); });
var Combat = require('../src/combat.js');
require('../src/crew.js');
require('../src/journal.js');
require('../src/missions.js');
require('../src/shiptrade.js');
try { require('../src/captains.js'); require('../src/shipai.js'); } catch (e) { /* optional */ }
try { require('../src/band.js'); } catch (e) { /* optional */ }
var Galaxy = require('../src/galaxy.js');
var A = require('../src/aggression.js');
/* With raids.js (the default) and without it, to compare: --no-raids. */
var NO_RAIDS = process.argv.indexOf('--no-raids') >= 0;
if (!NO_RAIDS) require('../src/raids.js');
var V = global.V, Sim = global.Sim, Gen = global.Gen;

var ARGS = process.argv.slice(2).filter(function (a) { return a.charAt(0) !== '-'; });
var HOURS = +(ARGS[0] || 2);
var PER_SEED = +(ARGS[1] || 6);
var DT = 2;
var SEEDS = ['kawartha', 'alpha', 'pigeon', 'manifest', 'reverie', 'orrin'];

var runs = 0, runsWithShot = 0, shots = 0, kinds = {}, said = {}, wokeKinds = {}, runsWithPirateAwake = 0;
var started = Date.now();

function shipAt(pos, vel) {
  return { pos: V.clone(pos), vel: V.clone(vel), cargo: {}, credits: 1000, hullMax: 100, hullHp: 100,
           fit: {}, docked: null, landed: null };
}

function runOne(g, star, sys, where, t0, follow) {
  sys.patrols = (sys._patrols0 || (sys._patrols0 = sys.patrols)).map(function (sp) {
    /* A fresh copy each run: live state is written onto the specs. */
    var c = {}; for (var k in sp) c[k] = sp[k]; c.live = null; c.target = null; c.threat = null; return c;
  });
  sys._ships = null; sys._traffic = null;
  var p0 = follow(t0);
  if (!p0) return;
  var G = { seed: g.seed, t: t0, galaxy: g, here: star, sys: sys, standing: {}, journal: [], distress: [],
            band: [], ship: shipAt(p0.pos, p0.vel) };
  var seen = 0, pirateAwake = false;
  var hooks = { say: function (m) { var key = m.replace(/[A-Z][a-z]+(?: [A-Z][a-z]+)*/g, 'X').slice(0, 40); said[key] = (said[key] || 0) + 1; },
                sound: function () {} };
  var realFire = Combat.damageNpc;
  var steps = Math.round(HOURS * 3600 / DT);
  for (var i = 0; i < steps; i++) {
    var t = t0 + i * DT;
    var p = follow(t);
    if (!p) break;
    G.ship.pos = p.pos; G.ship.vel = p.vel; G.t = t;
    var nb = (G.beams || []).length;
    try {
      Sim.updateEncounters(sys, t, DT, G.ship);
      A.update(sys, G, t, DT, hooks);
    } catch (e) { console.log('  error', sys.name, e.message); break; }
    var nb2 = (G.beams || []).length;
    if (nb2 > nb) { seen += nb2 - nb; }
    G.beams = [];
    sys.patrols.forEach(function (sp) {
      if (sp.live) {
        wokeKinds[sp.kind] = (wokeKinds[sp.kind] || 0) + (i % 300 === 0 ? 1 : 0);
        if (sp.kind === 'pirate') pirateAwake = true;
      }
    });
  }
  Combat.damageNpc = realFire;
  runs++;
  if (pirateAwake) runsWithPirateAwake++;
  if (seen) { runsWithShot++; shots += seen; kinds[where] = (kinds[where] || 0) + 1; }
}

SEEDS.forEach(function (seed) {
  var g = Galaxy.build(seed);
  var used = 0;
  for (var s = 0; s < g.stars.length && used < PER_SEED; s++) {
    var star = g.stars[s];
    if (!star.factionId) continue;
    var sys = Gen.generateSystem(star.seed, Galaxy.systemOpts(g, star));
    sys.starId = star.id;
    if (!sys.ports || sys.ports.length < 2 || !(sys.traffic || []).length) continue;
    used++;
    var t0 = 2e6 + used * 77777;
    /* PORT: the busiest port's neighbourhood. */
    var port = sys.ports[used % sys.ports.length];
    runOne(g, star, sys, 'port', t0, function (t) {
      var pp = Sim.bodyPosition(port, sys, t), pv = Sim.bodyVelocity ? Sim.bodyVelocity(port, sys, t) : null;
      if (!pp) return null;
      return { pos: V.add(pp, { x: 1000, y: 0, z: 0 }), vel: pv || { x: 0, y: 0, z: 0 } };
    });
    /* LANE: beside a hull in cruise. */
    var cr = Sim.trafficAll(sys, t0).filter(function (x) { return x.phase === 'cruise' && x.route && !x.route.local; })[0];
    if (cr) {
      var rid = cr.route;
      runOne(g, star, sys, 'lane', t0, function (t) {
        var st = Sim.trafficState ? Sim.trafficState(rid, sys, t) : null;
        if (!st || !st.pos) return null;
        return { pos: V.add(st.pos, { x: 200, y: 0, z: 0 }), vel: st.vel };
      });
    }
  }
});

console.log(NO_RAIDS ? 'WITHOUT raids.js' : 'with raids.js');
console.log('hours per run', HOURS, 'dt', DT, 's; runs', runs, 'in', ((Date.now() - started) / 1000).toFixed(1), 's');
console.log('runs with any NPC-on-NPC shot:', runsWithShot, '(' + (100 * runsWithShot / Math.max(1, runs)).toFixed(1) + '%)', 'shots', shots, JSON.stringify(kinds));
console.log('runs with a pirate awake near you:', runsWithPirateAwake);
console.log('awake, by kind (samples):', JSON.stringify(wokeKinds));
var top = Object.keys(said).sort(function (a, b) { return said[b] - said[a]; }).slice(0, 15);
top.forEach(function (k) { console.log('  said', said[k], k); });
