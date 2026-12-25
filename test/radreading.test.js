/* radreading.test.js - the radiation panel has a top to its range (2026-12-24).
 *
 * Filming beside Ishranen, a magnetar, the panel read
 * "RAD 56560058323242048.0 Sv/h". The dose is the hard glow's inverse square
 * and is left exactly as it was: a magnetar kills. What was wrong was an
 * instrument with seventeen digits (Stellar.rateText).
 *
 *     node test/radreading.test.js
 */
'use strict';
var H = require('./headless-boot.js');
var St = require('../src/stellar.js');
var G = H.G, V = global.V, Sim = global.Sim, Gen = global.Gen, Galaxy = global.Galaxy;
var pass = 0, fail = 0, AU = 149597870.7, DAY = 86400;
function check(n, c, d) {
  if (c) { pass++; console.log('  ok   ' + n + (d ? '   ' + d : '')); }
  else { fail++; console.log('  FAIL  ' + n + (d ? '   ' + d : '')); }
}

console.log('--- the words ---');
check('a rate reads as it always did inside the range',
      St.rateText(0.0056) === '5.6 mSv/h' && St.rateText(0.05) === '0.050 Sv/h' && St.rateText(309.02) === '309.0 Sv/h');
check('and past the top it says so', [St.RATE_TOP * 1.001, 5.6560058323242048e16, Infinity, NaN].every(function (x) { return /^OFF SCALE/.test(St.rateText(x)); }),
      St.rateText(5.6e16));
check('the same for a storm', St.fluxText(0.734) === '0.73 P' && St.fluxText(16.42) === '16.4 P' && St.fluxText(1e12) === 'over 100,000 P');
check('the two tops are one', Math.abs(St.FLUX_TOP * St.P_SV_H - St.RATE_TOP) < 1e-6);
check('at the top a pilot has seconds', St.PILOT_LETHAL_SV / St.RATE_TOP * 3600 < 5, (St.PILOT_LETHAL_SV / St.RATE_TOP * 3600).toFixed(1) + ' s');

console.log('--- no place worth visiting is off the scale ---');
/* The measurement the top was chosen by, kept: every magnetar and pulsar of
 * three galaxies, at its innermost world, on the axis of every giant flare
 * of a year, as its light and then its storm arrive. */
var stars = [], worst = { rate: 0, P: 0 };
['kawartha', 'tamarack', 'quill'].forEach(function (seed) {
  var g = Galaxy.build(seed);
  g.stars.filter(function (s) { return s.exotic === 'mag' || s.exotic === 'ns'; }).forEach(function (st) {
    var sys = Gen.generateSystem(st.seed, Galaxy.systemOpts(g, st)), b = sys.root, p = St.profile(b), one = { stars: [b] };
    stars.push({ st: st, seed: seed, b: b });
    var a = sys.bodies.filter(function (x) { return x.kind === 'planet' && x.orbit; }).reduce(function (m, x) { return Math.min(m, x.orbit.a); }, Infinity);
    if (!isFinite(a)) return;
    function look(dir, t) {
      var ex = St.exposureAt(one, V.scale(dir, a), t);
      worst.rate = Math.max(worst.rate, St.ratesFor({}, ex).pilotRate); worst.P = Math.max(worst.P, ex.storm);
    }
    look({ x: 1, y: 0, z: 0 }, 1);
    var done = {};
    for (var t = 0; p.kind === 'magnetar' && t < 365 * DAY; t += 6 * 3600) St.regionsAt(p, t).forEach(function (r) {
      if (!r.giant || done[r.id]) return;
      done[r.id] = true;
      look(r.dirSnap, r.tSnap + a / 299792.458 + 1); look(r.dirSnap, r.tSnap + a / r.speed + 2);
    });
  });
});
check('the worst of a year at any innermost world reads as a number', worst.rate > 100 && worst.rate < St.RATE_TOP && worst.P < St.FLUX_TOP,
      stars.length + ' stars; ' + St.rateText(worst.rate) + ', ' + St.fluxText(worst.P));

console.log('--- in the game, beside every one of kawartha\'s ---');
H.start(); G.tutorial = null; for (var i = 0; i < 3; i++) H.frame(16);
var long = [], lived = [], filter = [], shown = 0, near = '';
var beside = stars.filter(function (x) { return x.seed === 'kawartha'; });
beside.forEach(function (x) {
  var star = G.galaxy.stars.filter(function (s) { return s.id === x.st.id; })[0], mag = star.exotic === 'mag';
  [10 * AU, AU, 0.1 * AU, 0.01 * AU, 1e5, 1e4, 900, 60].forEach(function (r) {
    if (G.ship.docked) Sim.undockShip(G.ship, G.sys, G.t, 0.003);
    G.enterSystem(star, { arrive: true });
    var s = G.ship, sun = G.sys.root;
    s.dose = 0; s.landed = false; s.crashed = false; s.heat = 0;
    var o = Sim.circularOrbit(sun, G.sys, G.t, r - sun.radius, 0, 0);
    s.pos = o.pos; s.vel = o.vel; G.warpIndex = 0;
    var t0 = G.t, died = null;
    /* The film's own case: G.rad for where she is, on the glass. */
    for (var f = 0; f < 40 && died === null; f++) {
      H.frame(f < 4 ? 16 : 100);
      (H.texts || []).forEach(function (l) {
        if (!/^RAD |^IN STORM|^STORM INBOUND|^WIND |STORM  —|INBOUND from/.test(l)) return;
        shown++;
        if (/\d{6,}/.test(l.replace(/,/g, ''))  && !/over 100,000 P|OVER 10,000/.test(l)) long.push(star.name + ': ' + l);
        if (r === 1e4 && mag && /^RAD/.test(l)) near = l;
      });
      if ((H.texts || []).some(function (l) { return /^RAD OFF/.test(l); }) && (H.texts || []).some(function (l) { return /LAMINATE WOULD HELP/.test(l); })) filter.push(star.name);
      if (G.ship !== s) died = G.t - t0;
    }
    if (mag && r <= 0.01 * AU && !(died !== null && died < 0.1)) lived.push(star.name + ' at ' + r.toFixed(0) + ' km');
  });
});
check('no reading on the glass runs past six digits', shown > 100 && long.length === 0, shown + ' lines read' + (long.length ? '; ' + long[0] : ''));
check('ten thousand kilometres off a magnetar it reads off scale', /^RAD OFF SCALE/.test(near), near);
check('and nobody is told a filter would help there', filter.length === 0, filter.join(', '));
check('a magnetar is as deadly as it was: dead at once inside a hundredth of an AU', lived.length === 0, lived.join(', '));

console.log('\n' + pass + ' passed, ' + fail + ' failed');
if (fail) process.exit(1);
