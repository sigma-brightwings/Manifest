/* npctraffic.test.js - the robberies the economy books, and the door
 * (2026-12-22).
 *
 *     node test/npctraffic.test.js
 *
 * Astra: "we're gonna need some rudimentary AI for the NPC ships. Because
 * I haven't seen a single NPC ship firing upon another nor have I actually
 * seen one like waiting in line for docking permission." Pinned:
 *  - raids.js: a robbery only on an arrival Economy.raidedArrival marks,
 *    mid-crossing, the same every time;
 *  - heard on the band from its start, by the ship's own lifted id, and
 *    closed as robbed when it ends unseen;
 *  - near you it is staged: a pirate woken alongside her, closing, and her
 *    stripping takes nothing off the shelf a second time;
 *  - the channel: ships call the port, get an answer, and say their place
 *    in a line that is the bookings' own order; the port answers; a ship
 *    with no berth is never "next in";
 *  - ships in a fight are on the channel; and the same moment still gives
 *    the same words.
 */
'use strict';
global.window = global.window || global;
['vec3', 'rng', 'kepler', 'economy', 'generate', 'sim'].forEach(function (m) { require('../src/' + m + '.js'); });
var Combat = require('../src/combat.js');
require('../src/crew.js');
require('../src/journal.js');
require('../src/missions.js');
require('../src/shiptrade.js');
var Band = require('../src/band.js');
var Galaxy = require('../src/galaxy.js');
var A = require('../src/aggression.js');
var Raids = require('../src/raids.js');
var V = global.V, Sim = global.Sim, Gen = global.Gen, Eco = global.Economy;
var AU = 1.495978707e8;

var pass = 0, fail = 0;
function check(n, c, d) {
  if (c) { pass++; console.log('  ok   ' + n + (d ? '   ' + d : '')); }
  else { fail++; console.log('  FAIL  ' + n + (d ? '   ' + d : '')); }
}
function hooks() { var h = { said: [], say: function (m) { h.said.push(m); }, sound: function () {} }; return h; }

/* A system with pirates and raided legs, and a robbery in a day of it. */
var g = Galaxy.build('kawartha');
var sys = null, star = null, inc = null;
for (var si = 0; si < g.stars.length && !inc; si++) {
  var cand = g.stars[si];
  if (!cand.factionId) continue;
  var sy = Gen.generateSystem(cand.seed, Galaxy.systemOpts(g, cand));
  sy.starId = cand.id;
  if (!(sy.raidOdds > 0) || !Raids.legsOf(sy).length) continue;
  for (var tt = 2e6; tt < 2e6 + 3 * 86400 && !inc; tt += 120) {
    var l = Raids.incidents(sy, tt);
    for (var li = 0; li < l.length && !inc; li++) {
      var st0 = Sim.trafficState(l[li].route, sy, l[li].at + 5);
      if (st0 && st0.phase === 'cruise') { inc = l[li]; sys = sy; star = cand; }
    }
  }
}
check('a pirate system with a robbery in it', !!inc, inc && (sys.name + ', ' + inc.route.name));

console.log('when and where');
(function () {
  var d = inc.leg.d, r = inc.route;
  check('only on an arrival the economy already marks as raided', Eco.raidedArrival(d, inc.n));
  var arrive = d.t0 + d.cruise + inc.n * d.period, depart = arrive - r.cruise;
  var u = (inc.at - depart) / r.cruise;
  check('mid-crossing, clear of both ports', u >= Raids.RAID_U_LO - 1e-9 && u <= Raids.RAID_U_HI + 1e-9, u.toFixed(3));
  var again = Raids.incidents(sys, inc.at + 10).filter(function (x) { return x.key === inc.key; })[0];
  check('the same robbery at the same moment, every time', again && again.at === inc.at);
  check('and over after RAID_S', !Raids.incidents(sys, inc.at + Raids.RAID_S + 1).some(function (x) { return x.key === inc.key; }));
  /* Every incident over three days is a raided arrival, and they are rare. */
  var seen = {}, bad = 0;
  for (var t = 2e6; t < 2e6 + 3 * 86400; t += 300) {
    Raids.incidents(sys, t).forEach(function (x) { seen[x.key] = x; if (!Eco.raidedArrival(x.leg.d, x.n)) bad++; });
  }
  check('nothing outside the economy\'s raids', bad === 0, Object.keys(sys._raidLegs || []).length + ' legs, ' + Object.keys(seen).length + ' robberies in 3 days');
  check('the channel names the pirate while it is on', !!Raids.onRoute(sys, inc.at + 30, r.id));
  var line = Sim.chatterFor(Sim.trafficState(r, sys, inc.at + 30), sys, inc.at + 30);
  check('and she says so', line && /mayday/.test(line.text), line && line.text);
})();

function game(pos, vel) {
  return { seed: 'kawartha', t: inc.at, galaxy: g, here: star, sys: sys, standing: {}, journal: [], distress: [], band: [],
           ship: { pos: V.clone(pos), vel: V.clone(vel || { x: 0, y: 0, z: 0 }), cargo: {}, credits: 100,
                   hullMax: 100, hullHp: 100, fit: {}, docked: null } };
}
var patrols0 = sys.patrols.slice();
function fresh() {
  sys.patrols = patrols0.map(function (sp) { var c = {}; for (var k in sp) c[k] = sp[k]; c.live = null; c.target = null; c.threat = null; return c; });
  sys._ships = null; sys._traffic = null; sys._raidsHeard = null;
  (sys.traffic || []).forEach(function (r) { r.suppressed = false; r.dead = false; });
}

console.log('heard, not seen');
(function () {
  fresh();
  var t = inc.at + 5;
  var st = Sim.trafficState(inc.route, sys, t);
  var G = game(V.add(st.pos, { x: 0.3 * AU, y: 0, z: 0 }));
  var h = hooks();
  A.update(sys, G, t, 1, h);
  var e = (G.band || []).filter(function (x) { return x.kind === 'robbery'; })[0];
  check('on the band from the start', !!e, e && e.whoName);
  check('as her own lifted ship, so staging it later folds into one entry', e && e.who === inc.route.id + '-live');
  check('and the cockpit hears the call', h.said.some(function (m) { return /Open band/.test(m); }), h.said[0]);
  check('nobody staged out there', !sys.patrols.some(function (sp) { return sp.staged; }));
  A.update(sys, G, t + 60, 1, hooks());
  check('heard once, not every frame', (G.band || []).filter(function (x) { return x.kind === 'robbery'; }).length === 1);
  A.update(sys, G, inc.until + 1, 1, hooks());
  check('over unseen: she was robbed, as the economy says', e && e.done === 'robbed', e && e.done);
})();

console.log('seen');
var staged = null;
(function () {
  fresh();
  var t = inc.at + 5;
  var st = Sim.trafficState(inc.route, sys, t);
  var G = game(V.add(st.pos, { x: 800, y: 0, z: 0 }), st.vel);
  var h = hooks();
  A.update(sys, G, t, 1, h);
  var pir = sys.patrols.filter(function (sp) { return sp.staged === inc.key; })[0];
  staged = { G: G, pir: pir };
  check('a pirate is woken beside her', pir && pir.live && pir.kind === 'pirate', pir && pir.name);
  var v = pir && pir.target;
  check('and goes for her', v && v.liftedFrom === inc.route && pir.mode === 'chase' && v.threat === pir, v && v.name);
  check('her line is off the timetable while it is live', inc.route.suppressed === true);
  check('she is marked as the economy\'s robbery', v && v.scheduledRaid === inc.key);
  check('one band entry for it, not two', (G.band || []).filter(function (x) { return x.kind === 'robbery'; }).length === 1);
  var fl = Sim.fightLine(pir), fv = Sim.fightLine(v);
  check('the pirate is on the channel', fl && /heave to|weapons free/.test(fl.text), fl && fl.text);
  check('and so is she', fv && /mayday/.test(fv.text), fv && fv.text);
  var lines = Sim.chatterNear(sys, t, G.ship.pos, 0.75 * AU);
  check('both in the chatter list', lines.filter(function (L) { return L.fight; }).length >= 2,
        lines.filter(function (L) { return L.fight; }).map(function (L) { return L.text; }).join(' | '));
  check('still nearest first', lines.every(function (L, i) { return i === 0 || lines[i - 1].range <= L.range; }));
  /* Stripped: nothing more off her port's shelf. */
  var shorted = 0, real = global.ShipTrade.shortDelivery;
  global.ShipTrade.shortDelivery = function () { shorted++; };
  v.manifest = v.manifest && v.manifest.length ? v.manifest : [{ cid: 'grain', qty: 40 }];
  var took = A.strip(sys, G, pir, v, t + 30, hooks());
  global.ShipTrade.shortDelivery = real;
  check('stripping her takes nothing off the shelf twice', took && took.length && shorted === 0, (took || []).length + ' lines taken, ' + shorted + ' shortfalls');
  var after = Sim.fightLine(pir);
  check('and the pirate says he is going', after && /breaking off/.test(after.text), after && after.text);
})();

console.log('the door');
(function () {
  var calls = 0, answers = 0, holding = 0, controls = 0, numbered = 0, badNext = 0, badRank = 0, lyingNamed = 0;
  ['kawartha', 'alpha', 'pigeon'].forEach(function (seed) {
    var gx = Galaxy.build(seed);
    for (var s = 0; s < gx.stars.length && s < 12; s++) {
      var str = gx.stars[s];
      if (!str.factionId) continue;
      var sx = Gen.generateSystem(str.seed, Galaxy.systemOpts(gx, str));
      if (!sx.ports || !sx.ports.length) continue;
      for (var k = 0; k < 8; k++) {
        var t = 2e6 + k * 4321;
        var q = Sim.queueAt(sx, t);
        /* The line: places 1..n, in the order the berths come free. */
        Object.keys(q).forEach(function (pid) {
          var line = q[pid];
          line.forEach(function (st, i) {
            var c = Sim.chatterFor(st, sx, t);
            var m = c && /number (\d+)/.exec(c.text);
            if (m) { numbered++; if (+m[1] !== i + 1 && !(i > 0 && line[i - 1].anchoredUntil === st.anchoredUntil)) badRank++; }
            if (i === 0 && c && !/next (in|down)/.test(c.text) && !(line[1] && line[1].anchoredUntil === st.anchoredUntil)) badRank++;
          });
        });
        sx.ports.forEach(function (p) {
          var list = Sim.trafficAll(sx, t);
          var cl = Sim.controlLine(sx, t, p, list);
          if (!cl) return;
          controls++;
          var mm = /next in ([A-Z]{2}-\d{4})/.exec(cl.text);
          if (mm) {
            var first = (q[p.id] || [])[0];
            if (!first || first.reg !== mm[1]) badNext++;
          }
          /* Nobody lying off with no berth is ever next in. */
          list.forEach(function (st) {
            if (st.to !== p || st.phase !== 'anchored') return;
            var c2 = Sim.chatterFor(st, sx, t);
            if (c2 && /no (berth|pad)/.test(c2.text) && mm && mm[1] === st.reg) lyingNamed++;
          });
        });
        Sim.trafficAll(sx, t).forEach(function (st) {
          var c = Sim.chatterFor(st, sx, t);
          if (!c) return;
          if (/requesting clearance/.test(c.text)) calls++;
          if (/cleared (in|down)|told to hold|no berth at/.test(c.text)) answers++;
          if (/holding|lying off/.test(c.text) && st.phase === 'anchored') holding++;
        });
      }
    }
  });
  check('ships call the port as they come in', calls > 0, calls + '');
  check('and get an answer', answers > 0, answers + '');
  check('ships holding say so', holding > 0, holding + ' holding, ' + numbered + ' by number');
  check('a place in the line is the order the berths come free', badRank === 0, badRank + ' out of order');
  check('the port answers too', controls > 0, controls + ' control lines');
  check('"next in" names the head of the line', badNext === 0, badNext + ' wrong');
  check('and never a ship with no berth', lyingNamed === 0);
})();

console.log('the same moment, the same words');
(function () {
  var sx = Gen.generateSystem('kawartha');
  var here = Sim.bodyPosition(sx.ports[0], sx, 2e6);
  var a = Sim.chatterNear(sx, 2e6, here, 0.75 * AU), b = Sim.chatterNear(sx, 2e6, here, 0.75 * AU);
  check('including the controllers', JSON.stringify(a.map(function (L) { return L.id + L.text; })) ===
        JSON.stringify(b.map(function (L) { return L.id + L.text; })) && a.some(function (L) { return L.control; }),
        a.filter(function (L) { return L.control; }).length + ' control lines');
  check('every line still has an ID, a message and a destination', a.every(function (L) { return L.id && L.text && L.dest; }));
})();

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
