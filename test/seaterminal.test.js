/* seaterminal.test.js - the sea terminal off a land city's coast (2026-12-29).
 *
 *     node test/seaterminal.test.js
 *
 * Astra: "Seaports should be set off the coast of a city port as well" - and
 * chose both answers: a floating town at every platform there was
 * (seacity.test.js), and a new sea platform standing off the land cities.
 * This holds the second (generate.js attachSeaTerminals).
 *
 *   - NOTHING THAT WAS THERE MOVES: every port, market, route, patrol, lane,
 *     worker and escort of a system is the same with the terminals and
 *     without, bit for bit; the terminals and their own routes come after.
 *   - WHERE: on open sea over the rig's whole reach, inside the band on a
 *     twilight world, no further than SEA_TERM_MAX_KM from its city and at
 *     the distance it says, clear of every other platform.
 *   - WHAT: a sea platform like any other (the bay, the way in), with a
 *     market, its city's flag, a name of its own, and a route to its city.
 *   - THE PAIR: each end names the other; Gen.seaCity is null (no floating
 *     town), Sim.seaCityBasis is the city ashore.
 *   - Same seed, same terminals.
 */
global.window = global.window || global;
var path = require('path');
var ROOT = path.join(__dirname, '..');
['vec3', 'rng', 'slipspace', 'kepler', 'economy', 'generate', 'hulls', 'port-sites',
 'dressing', 'render', 'rings', 'sim', 'weather']
  .forEach(function (m) { require(path.join(ROOT, 'src', m + '.js')); });
var Gen = global.Gen, Sim = global.Sim, V = global.V, W = global.Weather;
var Galaxy = require(path.join(ROOT, 'src', 'galaxy.js'));

var pass = 0, fail = 0;
function check(n, c, d) {
  if (c) { pass++; console.log('  ok   ' + n + (d ? '   ' + d : '')); }
  else { fail++; console.log('  FAIL  ' + n + (d ? '   ' + d : '')); }
}

var gal = Galaxy.build('kawartha');
/* Everything a port is built from, the timetable and every list that walks
 * the ports: if the pass took a draw or was run too early, this changes. */
function strip(sy, skip) {
  var ports = sy.ports.filter(function (p) { return !skip || !p.seaTerminal; });
  return JSON.stringify(ports.map(function (p) {
    var m = p.market || {};
    return [p.id, p.name, p.radius, p.lat, p.lon, p.faction, p.livery, p.siteKind || null, p.underground,
            p.elevation, p.typeName, !!p.seaPlatform, p.seaCity || null, m.role, m.pop, m.dev,
            Object.keys(m.rows || {}).sort().map(function (k) {
              return k + ':' + (m.rows[k].prod || 0) + ':' + (m.rows[k].cons || 0) + ':' + (m.rows[k].base || 0);
            }).join(','),
            p.orbit ? [p.orbit.a, p.orbit.e, p.orbit.m0] : null,
            (p.dressing && p.dressing.signs || []).length];
  })) + JSON.stringify((sy.traffic || []).filter(function (r) {
    return !skip || !/sea\|\d+$/.test(String(r.id));
  }).map(function (r) {
    return [r.id, r.from, r.to, r.period, r.cruise, r.layover, r.t0, r.size, r.cls];
  })) + JSON.stringify((sy.patrols || []).map(function (r) { return [r.id, r.kind, r.faction]; })) +
    JSON.stringify([sy.lanes || null, (sy.workers || []).map(function (x) { return [x.id, x.home, x.cls, x.size]; }),
                    (sy.escorts || []).map(function (x) { return [x.id, x.kind, x.faction]; })]) +
    JSON.stringify(sy.bodies.filter(function (b) { return !skip || !b.seaTerminal; })
                     .map(function (b) { return [b.id, b.mass, b.radius]; }));
}
function qOf(lat, lon) { var c = Math.cos(lat); return [c * Math.cos(lon), c * Math.sin(lon), Math.sin(lat)]; }
function ang(a, b) { return Math.acos(Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2]))); }
function elev(w, lat, lon) { return W.elevationAt(w, W.padDir(w, lat, lon)); }

console.log('--- nothing that was there moves ---');
var mainMoved = [], buoyMoved = [];
var terms = [], sameRest = true, firstDiff = null, sameTwice = true, withAny = 0, order = true;
gal.stars.slice(0, 200).forEach(function (st) {
  var o = Galaxy.systemOpts(gal, st);
  var sy = Gen.generateSystem(st.seed, o);
  var off = Gen.generateSystem(st.seed, Object.assign({}, o, { noSeaTerminals: true }));
  if (strip(sy, true) !== strip(off, false)) { sameRest = false; firstDiff = firstDiff || (st.id + ' ' + st.seed); }
  if (off.ports.some(function (p) { return p.seaTerminal || p.seaTerminalId || p.seaCityPort; })) sameRest = false;
  /* the link buoy and the port its fuel is contracted to (2026-12-31) */
  var mA = Gen.mainPort && Gen.mainPort(sy), mB = Gen.mainPort && Gen.mainPort(off);
  if ((mA && mA.id) !== (mB && mB.id)) mainMoved.push(st.id);
  if (JSON.stringify(sy.buoy ? [sy.buoy.id, sy.buoy.orbit] : 0) !== JSON.stringify(off.buoy ? [off.buoy.id, off.buoy.orbit] : 0)) buoyMoved.push(st.id);
  var here = sy.ports.filter(function (p) { return p.seaTerminal; });
  if (!here.length) return;
  withAny++;
  /* last in the port list: nothing that was there is at a new index */
  if (sy.ports.slice(sy.ports.length - here.length).some(function (p) { return !p.seaTerminal; })) order = false;
  var again = Gen.generateSystem(st.seed, o);
  if (strip(sy, false) !== strip(again, false)) sameTwice = false;
  here.forEach(function (p) { terms.push({ p: p, sys: sy, star: st }); });
});
check('there are terminals in the sample', terms.length >= 20, terms.length + ' in ' + withAny + ' of 200 systems');
check('every other port, market, route, patrol, lane, worker and escort is as it was', sameRest, firstDiff || '');
check('the terminals are the last ports in the list', order);
check('same seed, same terminals', sameTwice);

console.log('--- where ---');
var L = Gen.seaLayout(), foot = L.reach + 0.2;
var dry = 0, far = 0, wrongKm = 0, crowded = 0, offBand = 0, iced = 0, minKm = Infinity, maxKm = 0, minGap = Infinity;
terms.forEach(function (t) {
  var p = t.p, w = p.parentBody, city = t.sys.byId[p.seaCityPort];
  var T = W.terrainOf(w), wet = T.ocean - (W.digFloor(w) - T.ocean);
  var q = qOf(p.lat, p.lon);
  var bad = elev(w, p.lat, p.lon) > wet;
  for (var k = 0; k < 16 && !bad; k++) {
    /* a ring at the rig's reach, by small steps of latitude and longitude */
    var a = k * Math.PI / 8, dLat = Math.sin(a) * foot / w.radius, dLon = Math.cos(a) * foot / w.radius / Math.cos(p.lat);
    if (elev(w, p.lat + dLat, p.lon + dLon) > wet) bad = true;
  }
  if (bad) dry++;
  var km = ang(q, qOf(city.lat, city.lon)) * w.radius;
  if (Math.abs(km - p.seaCityKm) > 0.01) wrongKm++;
  if (km > Gen.SEA_TERM_MAX_KM) far++;
  minKm = Math.min(minKm, km); maxKm = Math.max(maxKm, km);
  w.children.forEach(function (c) {
    if (c === p || !c.seaPlatform) return;
    var g = ang(q, qOf(c.lat, c.lon)) * w.radius;
    minGap = Math.min(minGap, g);
    if (g < 20 - 1e-6) crowded++;
  });
  if (w.habitableBand === 'equator' && Math.abs(p.lat) > 0.23) offBand++;
  if (w.habitableBand === 'terminator') {
    var ring = (((city.lon % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI) < Math.PI ? 1 : -1) * (Math.PI / 2 - 0.15);
    if (Math.abs(Math.atan2(Math.sin(p.lon - ring), Math.cos(p.lon - ring))) > 0.07 || Math.abs(p.lat) > 1.45) offBand++;
  }
  if (W.terrainAt(w, W.padDir(w, p.lat, p.lon)).ice > 0.05) iced++;
});
check('every terminal stands on open sea, over the rig\'s whole reach', dry === 0, dry + ' with ground under them');
check('none is under the ice', iced === 0);
check('none is further from its city than the limit', far === 0,
      minKm.toFixed(0) + ' to ' + maxKm.toFixed(0) + ' km, limit ' + Gen.SEA_TERM_MAX_KM);
check('and each says how far it is', wrongKm === 0);
check('no coast is narrower than the search starts from', minKm >= 30, 'nearest ' + minKm.toFixed(0) + ' km');
check('none stands within 20 km of another platform', crowded === 0,
      minGap === Infinity ? 'no world in the sample has two' : 'closest pair ' + minGap.toFixed(0) + ' km');
check('on a twilight world it is inside the band, as every pad is', offBand === 0);

console.log('--- what it is, and the pair ---');
var notSea = 0, noMarket = 0, wrongFlag = 0, dupName = 0, noRoute = 0, notFirst = 0, pairBad = 0, townBad = 0, basisBad = 0;
var bayBad = 0, pathBad = 0, wrongId = 0, cityHas = 0;
terms.forEach(function (t) {
  var p = t.p, sy = t.sys, city = sy.byId[p.seaCityPort];
  if (!p.seaPlatform || !p.surface || p.underground || p.coastal || p.typeName !== 'Sea Terminal') notSea++;
  if (p.id !== city.id + 'sea' || sy.byId[p.id] !== p || sy.pads.indexOf(p) < 0) wrongId++;
  if (!p.market || !p.market.role || !Object.keys(p.market.rows || {}).length) noMarket++;
  if (p.faction !== city.faction) wrongFlag++;
  if (sy.ports.filter(function (o) { return o.name === p.name; }).length !== 1 || !/\S+ \S+/.test(p.name)) dupName++;
  var routes = sy.traffic.filter(function (r) { return String(r.id).indexOf('ps|' + p.id + '|') === 0; });
  if (!routes.some(function (r) { return r.to === city.id || r.from === city.id; })) noRoute++;
  if (!routes.length || (routes[0].to !== city.id && routes[0].from !== city.id)) notFirst++;
  if (city.seaTerminalId !== p.id || Gen.seaCityPort(sy, p) !== city || city.seaPlatform) pairBad++;
  if (Gen.seaCity(p) !== null || p.seaCity) townBad++;
  var b = Sim.seaCityBasis(p, sy, 500), cb = Sim.groundBasis(city, sy, 500), tb = Sim.groundBasis(p, sy, 500);
  if (!b || !b.far || b.port !== city || V.dist(b.pos, cb.entrance.pos) > 1e-9 ||
      V.dot(b.toPort, V.norm(V.sub(tb.entrance.pos, cb.entrance.pos))) < 0.99 || Math.abs(V.dot(b.toPort, b.up)) > 1e-9) basisBad++;
  var g = Gen.bayGeometry(p);
  if (!g || !g.sea || g.berths !== L.pads.length) bayBad++;
  var path0 = Sim.arrivalPath(p, 0);
  if (!path0 || !path0.length) pathBad++;
  if (city.seaTerminalId) cityHas++;
});
check('each is a sea platform, open to the sky, typed Sea Terminal', notSea === 0);
check('with its city\'s id and "sea", and in the system\'s tables', wrongId === 0);
check('with a market of its own', noMarket === 0);
check('under its city\'s flag', wrongFlag === 0);
check('with a name no other port in the system has', dupName === 0, terms.slice(0, 4).map(function (t) {
  return t.p.name + ' (' + t.sys.byId[t.p.seaCityPort].name + ')';
}).join(', '));
check('with a route to its city', noRoute === 0);
check('which is the first of its routes', notFirst === 0);
check('each end names the other', pairBad === 0 && cityHas === terms.length);
check('it has no floating town: its city is ashore', townBad === 0);
check('Sim.seaCityBasis is the city, facing the terminal, marked far', basisBad === 0);
check('it has the platform\'s bay, all its pads', bayBad === 0);
check('and a way in to pad 0', pathBad === 0);
/* a city has one terminal at most, and a terminal is nobody's city */
var chained = terms.filter(function (t) { return t.sys.byId[t.p.id + 'sea']; }).length;
check('no terminal has a terminal of its own', chained === 0);

/* The link buoy (2026-12-31) hangs over the main port's world, and is hung
 * before the terminals are added. A terminal is always a highport, so in a
 * system with no highport of its own it became the main port afterwards,
 * and the buoy's fuel was contracted to a rig on another world (6 of 221
 * claimed systems on kawartha, when the two met on master). */
check('no system\'s main port is a terminal, or moved for one', mainMoved.length === 0, mainMoved.join(','));
check('and no link buoy moved', buoyMoved.length === 0, buoyMoved.join(','));

console.log('\n' + pass + ' ok, ' + fail + ' FAIL');
process.exit(fail ? 1 : 0);
