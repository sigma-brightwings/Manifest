/* shieldbrake.test.js — the shield brake's rules (2026-12-21).
 *
 *     node test/shieldbrake.test.js
 *
 * Astra: "for the braking can we have the shields turned up higher for
 * faster braking, but at the cost of brightening or lengthening the amount
 * of time the shields respond to being impinged upon by solar wind?" Then
 * "Matter in play", and the cost "Paid in shield".
 *
 * What this holds:
 *   1. the table: shield pips to drag factor, stop time, price and ring;
 *   2. a quote reads and an apply spends, once;
 *   3. the short cases: a shield that cannot cover the price brakes only as
 *      much harder as it paid for, and no generator is always balanced;
 *   4. arriving while already ringing leaves the longer ring, not the sum;
 *   5. the ring runs down slower the harder the wind blows;
 *   6. the wind is the wind main.js drew (the rule moved here, unchanged);
 *   7. the jump page's words.
 * The game's use of these (the hold on the drives, the recharge, the save)
 * is tested where it lives: further down this file for combat and the save,
 * shieldbrakeplay.test.js for the flying.
 */
global.window = global.window || global;
['vec3', 'rng', 'kepler', 'economy', 'generate', 'sim'].forEach(function (m) {
  require('../src/' + m + '.js');
});
var Combat = require('../src/combat.js');
require('../src/hulls.js');
require('../src/systems.js');
require('../src/slipspace.js');
var Gen = global.Gen, Sim = global.Sim, V = global.V;
var Galaxy = require('../src/galaxy.js');
var SB = require('../src/shieldbrake.js');

var pass = 0, fail = 0;
function check(n, c, d) {
  if (c) { pass++; console.log('  ok   ' + n + (d ? '   ' + d : '')); }
  else { fail++; console.log('  FAIL  ' + n + (d ? '   ' + d : '')); }
}
function near(a, b, e) { return Math.abs(a - b) <= (e === undefined ? 1e-9 : e); }
var CAP = Combat.MODULES.shield.cap;

/* A Talon with a generator and a full shield, holding `shd` shield pips. */
function ship(shd, hp, noGen) {
  var s = { hullId: 'talon', cargo: {}, credits: 5000, fittings: [] };
  Combat.initShip(s); Sim.refreshShip(s);
  /* Fitted to a slot: the slots are the truth and combat.js keeps
   * ship.shield in step with them (syncLegacy), so a flag set by hand would
   * be wiped at the next tick. */
  if (!noGen) Combat.fitItem(s, 'shield', 'internal0');
  s.shieldHp = noGen ? 0 : (hp === undefined ? CAP : hp);
  var rest = 8 - shd, a = Math.min(4, rest), b = Math.min(4, rest - a);
  s.pips = { wep: a, eng: b, shd: shd, sys: rest - a - b };
  return s;
}

console.log('--- the table ---');
check('the shield holds forty', CAP === 40, 'cap ' + CAP);
(function () {
  var q = SB.quote(ship(2));
  check('balanced: factor 1, no cost, no ring', q.factor === 1 && q.cost === 0 && q.paid === 0 && q.ring === 0 && q.pips === 2 && q.hasShield === true);
  check('balanced: stopped at 11.3 s', near(q.stopS, 11.3, 0.1), q.stopS.toFixed(2));
  q = SB.quote(ship(0));
  check('no pips: factor 0.4, free, 16.3 s', q.factor === 0.4 && q.cost === 0 && q.ring === 0 && near(q.stopS, 16.3, 0.1), q.stopS.toFixed(2));
  q = SB.quote(ship(1));
  check('one pip: factor 0.65, free, 13.5 s', q.factor === 0.65 && q.cost === 0 && q.ring === 0 && near(q.stopS, 13.5, 0.1), q.stopS.toFixed(2));
  q = SB.quote(ship(3));
  check('three pips: costs 10, rings 12 s, factor 1.5', q.cost === 10 && q.paid === 10 && q.ring === 12 && near(q.factor, 1.5) && near(q.stopS, 9.5, 0.1), q.stopS.toFixed(2));
  q = SB.quote(ship(4));
  check('four pips: costs 20, rings 24 s, factor 2.2, 8.0 s', q.cost === 20 && q.paid === 20 && q.ring === 24 && near(q.factor, 2.2) && near(q.stopS, 8.0, 0.1), q.stopS.toFixed(2));
})();

console.log('--- a quote reads, an apply spends ---');
(function () {
  var s = ship(4);
  SB.quote(s); SB.quote(s);
  check('a quote changes nothing', s.shieldHp === 40 && !s.shieldRing);
  var q = SB.apply(s);
  check('apply at four pips: 20 spent, ringing 24 s', s.shieldHp === 20 && s.shieldRing === 24 && q.paid === 20 && q.ring === 24);
  check('she is ringing', SB.ringing(s) === true && SB.ringing(ship(2)) === false);
  var b = ship(2); SB.apply(b);
  check('a balanced arrival spends nothing and does not ring', b.shieldHp === 40 && !SB.ringing(b));
})();

console.log('--- the short cases ---');
(function () {
  var s = ship(4, 5), q = SB.quote(s);
  check('four pips on a shield of 5: pays 5, factor 1.3, rings 6 s', q.cost === 20 && q.paid === 5 && near(q.factor, 1.3) && near(q.ring, 6), JSON.stringify(q));
  SB.apply(s);
  check('...and it is left empty, not negative', s.shieldHp === 0 && near(s.shieldRing, 6));
  q = SB.quote(ship(4, 0));
  check('four pips on an empty shield: the balanced brake, no ring', q.factor === 1 && q.paid === 0 && q.ring === 0 && near(q.stopS, 11.3, 0.1));
  var e = ship(4, 0); SB.apply(e);
  check('...and applying it leaves her not ringing', e.shieldHp === 0 && !SB.ringing(e));
  q = SB.quote(ship(4, 0, true));
  check('no generator at four pips: balanced, free', q.hasShield === false && q.pips === 4 && q.factor === 1 && q.cost === 0 && q.paid === 0 && q.ring === 0);
  q = SB.quote(ship(0, 0, true));
  check('no generator at no pips: balanced too', q.factor === 1 && near(q.stopS, 11.3, 0.1));
  var bad = ship(2); bad.shieldHp = NaN;
  q = SB.quote(bad);
  check('a shield charge that is not a number is read as empty', q.paid === 0 && q.factor === 1);
})();

console.log('--- already ringing ---');
(function () {
  var s = ship(3); s.shieldRing = 30;
  SB.apply(s);
  check('ringing 30 s, then three pips: still 30, not 42', s.shieldRing === 30);
  check('...and the ten was still spent', s.shieldHp === 30);
  var t = ship(4); t.shieldRing = 3;
  SB.apply(t);
  check('ringing 3 s, then four pips: 24', t.shieldRing === 24);
})();

console.log('--- the ring runs down ---');
(function () {
  var s = ship(2); s.shieldRing = 24;
  check('six seconds in still space: 18 left', SB.stepRing(s, 0, 6) === 18 && s.shieldRing === 18);
  s.shieldRing = 24;
  check('six seconds in a full wind: 21 left', SB.stepRing(s, 1, 6) === 21);
  s.shieldRing = 24;
  check('a wind over 1 counts as 1', SB.stepRing(s, 5, 6) === 21);
  s.shieldRing = 24;
  check('a wind that is not a number counts as none', SB.stepRing(s, NaN, 6) === 18);
  s.shieldRing = 2;
  check('never below nothing', SB.stepRing(s, 0, 60) === 0 && s.shieldRing === 0 && !SB.ringing(s));
  s.shieldRing = 24; check('glow 1 at 24 s', SB.ringGlow(s) === 1);
  s.shieldRing = 40; check('glow 1 above 24 s', SB.ringGlow(s) === 1);
  s.shieldRing = 12; check('glow 0.5 at 12 s', SB.ringGlow(s) === 0.5);
  s.shieldRing = 0; check('glow 0 at rest', SB.ringGlow(s) === 0);
})();

console.log('--- the wind ---');
(function () {
  var gal = Galaxy.build('kawartha');
  var here = gal.stars[0];
  var sys = Gen.generateSystem(here.seed, Galaxy.systemOpts(gal, here));
  var stars = sys.stars || [sys.root];
  var st = stars.filter(function (x) { return x && x.kind === 'star'; })[0];
  var sp = Sim.bodyState(st, sys, 0).pos;
  var at = function (au) { return V.add(sp, V.scale({ x: 1, y: 0, z: 0 }, au * Gen.AU)); };
  var w = SB.windAt(at(1), sys, 0);
  /* The strongest of the system's stars at that spot, worked out here. */
  var want = 0;
  stars.forEach(function (x) {
    if (!x || x.kind !== 'star') return;
    var d = V.dist(at(1), Sim.bodyState(x, sys, 0).pos) / Gen.AU;
    want = Math.max(want, Math.min(1, 0.6 * Math.sqrt(x.luminosity || 1) / (d * d)));
  });
  check('at 1 AU the wind is 0.6 root L over d squared, capped at 1', w && near(w.k, want) && want >= Math.min(1, 0.6 * Math.sqrt(st.luminosity || 1)) - 1e-9, w ? w.k + ' vs ' + want : 'null');
  check('it blows from the star', !w || (near(V.len(w.dir), 1, 1e-9) && V.dot(w.dir, { x: -1, y: 0, z: 0 }) > 0.999));
  check('far out there is none', SB.windAt(at(5000), sys, 0) === null);
  check('no system, no wind', SB.windAt(at(1), null, 0) === null && SB.windAt(null, sys, 0) === null);
  check('the constant is the one main.js had', SB.WIND_K_AU === 0.6);
})();

console.log('--- the jump page line ---');
check('balanced', SB.line(ship(2)) === '11 s, no cost', SB.line(ship(2)));
check('four pips, full', SB.line(ship(4)) === '8 s, costs 20 shield, rings 24 s', SB.line(ship(4)));
check('three pips, full', SB.line(ship(3)) === '10 s, costs 10 shield, rings 12 s', SB.line(ship(3)));
check('no pips', SB.line(ship(0)) === '16 s, no cost', SB.line(ship(0)));
check('no generator', SB.line(ship(4, 0, true)) === '11 s (no shield to drive it)', SB.line(ship(4, 0, true)));

/* ---- the ring in the shield's own rules (combat.js) ------------------- */
console.log('--- a ringing shield does not recharge ---');
var said = [];
var HOOKS = { say: function (m) { said.push(m); }, sound: function () {} };
var kgal = Galaxy.build('kawartha');
var khere = kgal.stars[0];
function world(au, shd, hp, ring) {
  var sys = Gen.generateSystem(khere.seed, Galaxy.systemOpts(kgal, khere));
  var st = (sys.stars || [sys.root])[0];
  var s = ship(shd === undefined ? 2 : shd, hp);
  s.pos = V.add(Sim.bodyState(st, sys, 0).pos, V.scale({ x: 1, y: 0, z: 0 }, au * Gen.AU));
  s.vel = { x: 0, y: 0, z: 0 }; s.fwd = { x: 0, y: 1, z: 0 }; s.up = { x: 0, y: 0, z: 1 }; s.right = { x: 1, y: 0, z: 0 };
  s.throttle = 0;
  /* Last hit long ago: the quiet delay is already served. */
  s.shieldQuiet = 100; s._shieldHitSeen = s.lastHitAt;
  if (ring) s.shieldRing = ring;
  return { ship: s, sys: sys, t: 0, wanted: {}, standing: {}, missions: [], doneMissions: {}, beams: [], explosions: [] };
}
function run(G, seconds) {
  for (var i = 0; i < seconds; i++) { G.t += 1; Combat.update(G.sys, G, G.t, 1, HOOKS); }
}
(function () {
  var G = world(500, 2, 30, 12);
  check('out there the wind is nothing', SB.windAt(G.ship.pos, G.sys, 0) === null);
  run(G, 11);
  check('ringing 12 s, eleven seconds on: not a point back', G.ship.shieldHp === 30 && SB.ringing(G.ship), G.ship.shieldHp + ' hp, ring ' + G.ship.shieldRing);
  run(G, 2);
  check('thirteen seconds on: the ring is out and it is recharging', !SB.ringing(G.ship) && G.ship.shieldHp > 30, String(G.ship.shieldHp));

  var W = world(0.3, 2, 30, 12);
  var w = SB.windAt(W.ship.pos, W.sys, 0);
  check('close in the wind is full', w && w.k === 1, w ? String(w.k) : 'null');
  run(W, 23);
  check('in a full wind a 12 s ring is still ringing at 23 s', SB.ringing(W.ship) && W.ship.shieldHp <= 30, 'ring ' + W.ship.shieldRing);
  run(W, 2);
  check('...and out by 25 s', !SB.ringing(W.ship), 'ring ' + W.ship.shieldRing);

  /* A shield that is not ringing recharges as it always did: the same run
   * with the module taken away comes to the same charge. */
  var A = world(500, 2, 30, 0); run(A, 5);
  var keep = global.ShieldBrake; delete global.ShieldBrake;
  var B = world(500, 2, 30, 0);
  try { run(B, 5); } finally { global.ShieldBrake = keep; }
  check('not ringing: recharge is what it was', A.ship.shieldHp === B.ship.shieldHp && A.ship.shieldHp > 30, A.ship.shieldHp + ' vs ' + B.ship.shieldHp);

  /* The quiet count is not reset by the ring: a ring shorter than the quiet
   * delay still leaves the delay to serve. */
  var Q = world(500, 2, 30, 2); Q.ship.shieldQuiet = 0;
  run(Q, 4);
  check('ring over but the quiet delay not served: still no recharge', !SB.ringing(Q.ship) && Q.ship.shieldHp === 30);
})();

console.log('--- a ringing shield gives no cover ---');
(function () {
  var G = world(500, 2, 40, 6);
  G.ship.fit.internal1 = 'shroud';
  check('she has a shroud', Combat.hasShroud(G.ship));
  G.silentOn = true;
  run(G, 1);
  check('silent running asked for, ringing: not dark', G.ship.silent === false);
  run(G, 6);
  check('the ring out: dark', !SB.ringing(G.ship) && G.ship.silent === true);

  var T = world(500, 2, 40, 7.2);
  T.ship.fit.internal1 = 'shroud';
  said.length = 0;
  var r = Combat.toggleSilent(T, HOOKS);
  check('turning it on while ringing is refused', r === false && !T.silentOn);
  check('...and says why and for how long', said.length === 1 && /ringing/.test(said[0]) && /\b8 s\b/.test(said[0]), said[0]);
  T.silentOn = true; said.length = 0;
  check('turning it off while ringing is never refused', Combat.toggleSilent(T, HOOKS) === false && T.silentOn === false && /off/.test(said[0] || ''), said[0]);
  T.ship.shieldRing = 0;
  check('not ringing: it goes on as before', Combat.toggleSilent(T, HOOKS) === true && T.silentOn === true);
})();

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
