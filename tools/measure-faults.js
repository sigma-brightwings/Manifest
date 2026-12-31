/* measure-faults.js — how big is a fault, before choosing how fast a pair
 * of hands mends one (doctrine 6: measure before choosing a threshold).
 *
 *     node tools/measure-faults.js
 *
 * Not a test. It prints the distribution of loss per fault from the two
 * things that make faults today — dust (ShipSystems.travel) and gunfire
 * (ShipSystems.hullDamage) — and what the life support console takes to put
 * the same health back, so Faults.HAND_RATE can be set against real figures
 * and its comment can quote them. Run it again if either source changes.
 */
global.window = global;
var path = require('path');
var SRC = path.join(__dirname, '..', 'src');
require(path.join(SRC, 'vec3.js'));
require(path.join(SRC, 'kepler.js'));
var Rng = require(path.join(SRC, 'rng.js'));
require(path.join(SRC, 'economy.js'));
require(path.join(SRC, 'generate.js'));
require(path.join(SRC, 'galaxy.js'));
require(path.join(SRC, 'sim.js'));
var Combat = require(path.join(SRC, 'combat.js'));
var SS = require(path.join(SRC, 'systems.js'));
var Faults = require(path.join(SRC, 'faults.js'));

var N = 2000;
/* Its own seeded stream: the same figures every run. */
function stream(seed) { var a = seed >>> 0; return function () { a = (a + 0x6D2B79F5) >>> 0; var t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function fresh(hullId) { var h = Combat.HULLS[hullId]; var s = { hullId: hullId, hullMax: h.hullMax, crew: [] }; SS.init(s); return s; }
function pct(a, p) { return a[Math.min(a.length - 1, Math.floor(a.length * p))]; }
function row(name, a) {
  a.sort(function (x, y) { return x - y; });
  console.log(name.padEnd(34) + 'n ' + String(a.length).padStart(5) + '   median ' + pct(a, 0.5).toFixed(3) + '   90th ' + pct(a, 0.9).toFixed(3) + '   worst ' + a[a.length - 1].toFixed(3));
  return pct(a, 0.5);
}

/* DUST: a whole ship each time, so no strike is clipped by an earlier one. */
var rnd = stream(20261230), dust = [];
while (dust.length < N) {
  var hit = SS.travel(fresh('dart'), 1e12, rnd);       // far enough that a strike is near certain
  if (hit) dust.push(hit.from - hit.to);
}

/* GUNFIRE: every gun the game has, against every hull, in the proportion a
 * hit gets through to a system at all (hullDamage rolls for that itself). */
var guns = Object.keys(Combat.GUNS || {}).map(function (k) { var g = Combat.GUNS[k]; return g.dmg || g.damage; }).filter(function (d) { return d > 0; });
var hulls = Object.keys(Combat.HULLS), fight = [], tries = 0;
while (fight.length < N && tries < 1e7) {
  tries++;
  var s = fresh(hulls[Math.floor(rnd() * hulls.length)]);
  var h2 = SS.hullDamage(s, guns[Math.floor(rnd() * guns.length)], rnd);
  if (h2) fight.push(h2.from - h2.to);
}

console.log('loss per fault (fraction of a system\'s health)');
var mDust = row('  dust strike', dust), mFight = row('  hit in a fight', fight);
var mAll = row('  both together', dust.concat(fight));
console.log('  (' + guns.length + ' guns, ' + hulls.length + ' hulls; ' + (100 * fight.length / tries).toFixed(0) + '% of hits reach a system)');

/* What hands put back: all but the remainder. */
var back = function (loss) { return loss * (1 - Faults.REMAIN); };
console.log('\nthe console, putting the same health back (balanced power, sysMul ' + SS.sysMul(fresh('dart')) + ')');
[['median dust strike', mDust], ['median hit in a fight', mFight], ['median of both', mAll]].forEach(function (r) {
  var t0 = back(r[1]) / SS.REPAIR_RATE, t1 = back(r[1]) / (SS.REPAIR_RATE * 1.5);
  console.log('  ' + r[0].padEnd(24) + back(r[1]).toFixed(3) + ' of a system:   no engineer ' + t0.toFixed(0).padStart(5) + ' s   one engineer ' + t1.toFixed(0).padStart(5) + ' s');
});

console.log('\nby hand, no engineer, at a rate that mends the median of both in 60 / 90 / 120 s');
[60, 90, 120].forEach(function (t) {
  var rate = back(mAll) / t;
  console.log('  ' + String(t).padStart(3) + ' s:  HAND_RATE ' + rate.toExponential(3) + ' (1/' + (1 / rate).toFixed(0) + ')   dust median ' + (back(mDust) / rate).toFixed(0) + ' s   fight median ' + (back(mFight) / rate).toFixed(0) + ' s   = ' + (rate / SS.REPAIR_RATE).toFixed(1) + 'x the console');
});
if (Faults.HAND_RATE) {
  var hr = Faults.HAND_RATE;
  console.log('\nFaults.HAND_RATE as set: ' + hr.toExponential(3) + ' (1/' + (1 / hr).toFixed(0) + ')   median of both ' + (back(mAll) / hr).toFixed(0) + ' s   dust ' + (back(mDust) / hr).toFixed(0) + ' s   fight ' + (back(mFight) / hr).toFixed(0) + ' s   worst ' + (back(Math.max(dust[dust.length - 1], fight[fight.length - 1])) / hr).toFixed(0) + ' s');
}
