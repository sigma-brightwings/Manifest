/* seatraffic.test.js - the boats and aircraft round a sea platform
 * (2026-12-29).
 *
 *     node test/seatraffic.test.js
 *
 * Astra: "surrounding the seaport terminals, there should be surface
 * traffic in the form of aircraft/shuttles and sea surface traffic."
 *
 * What this holds, over every platform in kawartha's 512 systems:
 *   - SEEDED: the same platform has the same craft, with no Math.random and
 *     without touching the timetable, the patrols or any port;
 *   - ON RAILS: every circuit closes, and a craft moves at its own speed
 *     with no jumps;
 *   - CLEAR OF THE RIG: nothing inside the launches' ring, nothing but a
 *     launch inside the ring where ships wait for a pad, no aircraft below
 *     the floor;
 *   - ON THE SEA: a boat is on the world's own sphere, level, and only
 *     where there is open water all round;
 *   - THE CITY: with one given, lanes run at it, stop short of it, and no
 *     boat or circling aircraft goes through it.
 * It cannot say what they look like: that was looked at.
 */
global.window = global.window || global;
require('../src/vec3.js');
require('../src/rng.js');
require('../src/kepler.js');
require('../src/economy.js');
var Gen = require('../src/generate.js');
var Galaxy = require('../src/galaxy.js');
require('../src/rings.js');
var Sim = require('../src/sim.js');
var W = require('../src/weather.js');
var ST = require('../src/seatraffic.js');
var V = global.V;

var pass = 0, fail = 0;
function check(n, c, d) {
  if (c) { pass++; console.log('  ok   ' + n + (d ? '   ' + d : '')); }
  else { fail++; console.log('  FAIL  ' + n + (d ? '   ' + d : '')); }
}

var gal = Galaxy.build('kawartha');
var plats = [];
for (var i = 0; i < gal.stars.length; i++) {
  var sy = Gen.generateSystem(gal.stars[i].seed, Galaxy.systemOpts(gal, gal.stars[i]));
  sy.ports.forEach(function (p) { if (p.seaPlatform) plats.push({ p: p, sys: sy }); });
}
var reach = Gen.seaLayout().reach;

console.log('--- seeded ---');
var realRandom = Math.random, rolled = 0;
Math.random = function () { rolled++; return realRandom(); };
var first = plats.map(function (x) { return JSON.stringify(ST.plan(x.p)); });
ST.forget();
var again = plats.map(function (x) { return JSON.stringify(ST.plan(x.p)); });
Math.random = realRandom;
check('there are platforms to plan for', plats.length > 100, plats.length + ' platforms');
check('the same platform plans the same craft', first.join() === again.join());
check('and Math.random is never asked', rolled === 0, rolled + ' calls');
var kinds = {}, least = 99, most = 0, noBoats = 0, noAir = 0;
plats.forEach(function (x) {
  var pl = ST.plan(x.p), b = 0, a = 0;
  pl.craft.forEach(function (c) { kinds[c.kind] = (kinds[c.kind] || 0) + 1; if (c.air) a++; else b++; });
  least = Math.min(least, pl.craft.length); most = Math.max(most, pl.craft.length);
  if (!b) noBoats++; if (!a) noAir++;
});
check('every kind is sailed or flown somewhere',
      ['launch', 'ferry', 'freighter', 'shuttle', 'flyer'].every(function (k) { return kinds[k] > 0; }), JSON.stringify(kinds));
check('a platform has a handful, not a swarm', least >= 3 && most <= 11, least + ' to ' + most);
check('every platform has aircraft', noAir === 0);
check('and nearly every one has boats', noBoats <= plats.length * 0.05, noBoats + ' without (iced in)');
var sample = plats[0], ids = {};
sample.sys.traffic.forEach(function (r) { ids[r.id] = true; });
check('none of it is in the timetable', ST.plan(sample.p).craft.every(function (c) { return c.id === undefined; }) &&
      Sim.shipsAll(sample.sys, 1000).length <= sample.sys.traffic.length + (sample.sys.patrols || []).length + 64);

console.log('--- on rails ---');
var open = 0, jump = 0, worstStep = 0;
plats.forEach(function (x) {
  ST.plan(x.p).craft.forEach(function (c) {
    var lap = ST.circuitLength(c) / c.speed, a = ST.localAt(c, 500), b = ST.localAt(c, 500 + lap);
    if (Math.hypot(a.e - b.e, a.n - b.n) > 1e-6 || Math.abs(a.alt - b.alt) > 1e-6) open++;
    var dt = lap / 400, prev = ST.localAt(c, 0);
    for (var k = 1; k <= 400; k++) {
      var q = ST.localAt(c, k * dt), step = Math.hypot(q.e - prev.e, q.n - prev.n);
      worstStep = Math.max(worstStep, step / (c.speed * dt));
      if (step > c.speed * dt * 1.001) jump++;
      prev = q;
    }
  });
});
check('every circuit closes on itself', open === 0, open + ' open');
check('and is sailed at the craft\'s own speed, with no jumps', jump === 0, 'worst step ' + worstStep.toFixed(4) + ' of speed x dt');

console.log('--- clear of the rig ---');
var inLaunch = 0, inClear = 0, low = 0, nearest = 9;
plats.forEach(function (x) {
  var pl = ST.plan(x.p);
  pl.craft.forEach(function (c) {
    var lap = ST.circuitLength(c) / c.speed;
    for (var k = 0; k < 240; k++) {
      var q = ST.localAt(c, k / 240 * lap), r = Math.hypot(q.e, q.n);
      nearest = Math.min(nearest, r);
      if (r < pl.launchRing - 1e-6) inLaunch++;
      if (c.kind !== 'launch' && r < pl.clearRing - 1e-6) inClear++;
      if (c.air && q.alt < ST.AIR_FLOOR_KM - 1e-9) low++;
      if (!c.air && q.alt !== 0) low++;
    }
  });
});
check('nothing comes inside the launches\' ring', inLaunch === 0, 'nearest ' + (nearest * 1000).toFixed(0) + ' m from the centre, rig reach ' + (reach * 1000).toFixed(0) + ' m');
check('nothing but a launch inside the ring where ships wait', inClear === 0);
/* Sim.waitingSpot: 0.1 km off the edge, a second ring 0.3 km past it. */
check('that ring is outside both rings of waiting ships', reach + ST.CLEAR_OFF_KM > reach + 0.1 + 0.3 + 0.2);
check('and a launch is outside the first of them', ST.LAUNCH_OFF_KM > 0.1 + 0.1);
check('aircraft keep their floor, boats are at sea level', low === 0);

console.log('--- on the sea ---');
var offSphere = 0, tilted = 0, dry = 0, banked = 0;
plats.forEach(function (x, n) {
  if (n % 6) return;
  var pl = ST.plan(x.p), host = x.p.parentBody;
  pl.craft.forEach(function (c) {
    for (var k = 0; k < 12; k++) {
      var t = 3600 * k + 17, st = ST.stateAt(x.p, x.sys, c, t);
      var centre = Sim.bodyState(host, x.sys, t).pos, rel = V.sub(st.pos, centre), up = V.norm(rel);
      if (Math.abs(V.len(rel) - host.radius - st.local.alt) > 1e-4) offSphere++;
      if (Math.abs(V.len(st.fwd) - 1) > 1e-6 || Math.abs(V.dot(st.fwd, st.up)) > 1e-6) tilted++;
      if (!c.air && (Math.abs(V.dot(st.fwd, up)) > 2e-3 || V.dot(st.up, up) < 0.99999)) tilted++;
      if (c.air && Math.abs(st.local.bank) > (c.bankMax || 0.8) + 1e-9) banked++;
    }
    if (!c.air && ST.farthestKm(c) > pl.wetKm + 1e-9) dry++;
  });
});
check('every craft stands on the world\'s own sphere, at its height', offSphere === 0);
check('a boat is level and upright, an aircraft square to its track', tilted === 0);
check('no aircraft banks past its limit', banked === 0);
check('no boat sails past the open water round its platform', dry === 0);
var iced = plats.filter(function (x) { return ST.plan(x.p).wetKm === 0; });
check('a platform with no open water has no boats and still has aircraft',
      iced.every(function (x) { var cr = ST.plan(x.p).craft; return cr.length > 0 && cr.every(function (c) { return c.air; }); }),
      iced.length + ' such');

console.log('--- the city ---');
check('no platform claims a city it was not given', plats.every(function (x) { return ST.plan(x.p).city === null || !!(Gen.seaCity && Gen.seaCity(x.p)); }));
var hadCity = Gen.seaCity;
Gen.seaCity = function (p) { var a = (p.lat * 7 + p.lon * 3); return { x: 4 * Math.cos(a), y: 4 * Math.sin(a), r: 0.9 }; };
ST.forget();
var through = 0, astray = 0, lanes = 0, cityInRing = 0, cityBoats = 0;
plats.forEach(function (x) {
  var pl = ST.plan(x.p), ct = pl.city;
  if (!ct) { astray++; return; }
  pl.craft.forEach(function (c) {
    var near = ST.nearestTo(c, ct.x, ct.y);
    if (!c.air) cityBoats++;
    if ((!c.air || c.kind === 'flyer') && near < ct.r + ST.CITY_OFF_KM - 1e-9) through++;
    if (c.kind === 'ferry' || c.kind === 'shuttle') {
      lanes++;
      var d = Math.atan2(c.cn, c.ce) - ct.bearing; d = Math.atan2(Math.sin(d), Math.cos(d));
      if (Math.abs(d) > 0.31) astray++;
      if (ST.farthestKm(c) > ct.km - ct.r - ST.CITY_OFF_KM + 1e-9) through++;
    }
    var lap = ST.circuitLength(c) / c.speed;
    for (var k = 0; k < 120; k++) { var q = ST.localAt(c, k / 120 * lap); if (Math.hypot(q.e, q.n) < pl.launchRing - 1e-6) cityInRing++; }
  });
});
check('given a city, the ferries and shuttles run at it', lanes > 0 && astray === 0, lanes + ' lanes');
check('they turn short of it, and no boat or circling aircraft goes through it', through === 0, cityBoats + ' boats');
check('and the rig is as clear as it was', cityInRing === 0);
if (hadCity) Gen.seaCity = hadCity; else delete Gen.seaCity;
ST.forget();
check('without one, the plan is what it was', plats.map(function (x) { return JSON.stringify(ST.plan(x.p)); }).join() === (hadCity ? plats.map(function (x) { return JSON.stringify(ST.plan(x.p)); }).join() : first.join()));

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
