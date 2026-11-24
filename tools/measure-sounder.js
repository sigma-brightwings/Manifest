/* measure-sounder.js - the weather sounder (met data slice 2, 2026-11-22).
 *
 *     node tools/measure-sounder.js
 *
 * 1. The climate map: what one season costs to build, and that it shows
 *    the rain belt walking with the sun (wet by latitude band, northern
 *    summer against southern).
 * 2. A recording: a ship in a polar orbit with each grade of sounder,
 *    stepped through Survey.step for a world's year, reporting coverage
 *    per season and metSpan - so a whole year really is four seasons and
 *    the grades really do differ.
 */
global.window = global.window || global;
require('../src/vec3.js'); require('../src/rng.js'); require('../src/kepler.js'); require('../src/economy.js');
var Gen = require('../src/generate.js'); require('../src/galaxy.js'); require('../src/rings.js');
var Sim = require('../src/sim.js'); var W = require('../src/weather.js');
var C = require('../src/combat.js'); var Sv = require('../src/survey.js');
var V = global.V;

var sys = null, body = null;
for (var sd = 1; sd < 40 && !body; sd++) {
  var s = Gen.generateSystem(sd);
  s.bodies.forEach(function (b) {
    if (body || b.kind !== 'planet' || !W.climateOn(b) || !b.orbit) return;
    if (W.obliquity(b, s) > 0.25) { body = b; sys = s; }
  });
}
console.log('world ' + body.name + ' (' + body.type + ') tilt ' + (W.obliquity(body, sys) * 57.3).toFixed(1) + ' deg');
function bands(m) {
  var acc = {};
  for (var i = 0; i < m.wet.length; i++) {
    var lat = Math.floor(i / Sv.LON_BINS) - 90, k = Math.floor((lat + 90) / 20);
    acc[k] = acc[k] || [0, 0]; acc[k][0] += m.wet[i]; acc[k][1]++;
  }
  return Object.keys(acc).map(function (k) { return (k * 20 - 90) + '..' + (k * 20 - 70) + ':' + (acc[k][0] / acc[k][1]).toFixed(2); }).join('  ');
}
var t0 = Date.now(), m0 = Sv.climateMap(body, sys, 0), ms = Date.now() - t0;
var m2 = Sv.climateMap(body, sys, 2);
console.log('one season built in ' + ms + ' ms');
console.log('northern summer  ' + bands(m0));
console.log('southern summer  ' + bands(m2));

/* A polar orbit at 1.4 R, flown through Survey.step for a whole year. */
function fly(grade) {
  var G = { here: { id: 'meas' }, surveys: {}, t: 0,
            ship: { pos: null, vel: null, fit: {}, docked: null, landed: false } };
  /* Fit it the yard's way: the first utility slot. */
  var keys = C.slotKeys ? C.slotKeys(G.ship) : [];
  var uk = keys.filter(function (k) { return /util/.test(k); })[0] || 'utility0';
  G.ship.fit[uk] = ['', 'metI', 'metII', 'metIII'][grade];
  var lvl = C.sounderLevel(G.ship);
  var P = body.orbit.period, r = body.radius * (grade === 3 ? 4.5 : 1.4);
  var mu = 6.6743e-20 * body.mass, om = Math.sqrt(mu / (r * r * r));
  var fr = Sv.spinFrame(body, 0), n = fr.n, e1 = fr.e1;
  var e2 = { x: n.y * e1.z - n.z * e1.y, y: n.z * e1.x - n.x * e1.z, z: n.x * e1.y - n.y * e1.x };
  var inc = 86 * Math.PI / 180;
  var q = { x: e2.x * Math.cos(inc) + n.x * Math.sin(inc), y: e2.y * Math.cos(inc) + n.y * Math.sin(inc), z: e2.z * Math.cos(inc) + n.z * Math.sin(inc) };
  /* A few days of orbits in each season's middle, not the whole year
   * frame by frame: the record only cares which season a pass is in. */
  var log = [], hit50 = null, hit95 = null;
  for (var season = 0; season < 4; season++) {
    var mid = null;
    for (var k = 0; k < 64 && mid === null; k++) { var tt = k * P / 64; if (W.seasonOf(body, sys, tt) === season) mid = tt; }
    var days = 3 * 86400, dt = 2 * Math.PI / om / 120;
    for (var tt2 = mid; tt2 < mid + days; tt2 += dt) {
      var bs = Sim.bodyState(body, sys, tt2), a = om * (tt2 - mid), c = Math.cos(a), sn = Math.sin(a);
      G.ship.pos = V.add(bs.pos, { x: (e1.x * c + q.x * sn) * r, y: (e1.y * c + q.y * sn) * r, z: (e1.z * c + q.z * sn) * r });
      G.ship.vel = V.add(bs.vel, { x: (-e1.x * sn + q.x * c) * r * om, y: (-e1.y * sn + q.y * c) * r * om, z: (-e1.z * sn + q.z * c) * r * om });
      Sv.step(G, sys, tt2, tt2 === mid ? 0 : dt).forEach(function (mm) { if (/WEATHER/.test(mm)) log.push(mm); });
      if (season === 0) {
        var rc = G.surveys['meas:' + body.id];
        if (rc && hit50 === null && (rc.covW0 || 0) >= 0.5) hit50 = (tt2 - mid) / 3600;
        if (rc && hit95 === null && (rc.covW0 || 0) >= 0.95) hit95 = (tt2 - mid) / 3600;
      }
    }
  }
  var rec = G.surveys['meas:' + body.id] || {};
  console.log('grade ' + grade + ' (level ' + lvl + ', ' + uk + ') at ' + (r / body.radius).toFixed(1) + ' R: seasons ' +
              [0, 1, 2, 3].map(function (s2) { return Math.round(100 * (rec['covW' + s2] || 0)) + '%'; }).join(' / ') +
              '  union ' + Math.round(100 * (rec.covW || 0)) + '%  span ' + Sv.metSpan(rec).toFixed(2) + '  msgs ' + log.length +
              '  | one season: 50% in ' + (hit50 === null ? '-' : hit50.toFixed(1) + ' h') + ', 95% in ' + (hit95 === null ? '-' : hit95.toFixed(1) + ' h'));
  if (grade === 2) log.slice(0, 3).forEach(function (l) { console.log('    ' + l); });
}
[1, 2, 3].forEach(fly);
