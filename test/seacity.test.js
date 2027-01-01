/* seacity.test.js - the town a seaport stands off (2026-12-29).
 *
 *     node test/seacity.test.js
 *
 * Astra: "Seaports should be set off the coast of a city port as well."
 * No sea platform has a coast (generate.js seaCitySite has the measurement),
 * so each has a floating town four kilometres over the water.
 *
 * What this holds:
 *   - WHICH PORTS: every sea platform has a town, bar the terminals off a
 *     land city, and nothing else does;
 *     same seed, same town; the pass still moves nothing (the port's own
 *     fields are what they were without it);
 *   - WHERE: four kilometres off, outside the port's capture envelope and
 *     the next platform's, spread round the compass rather than all one way;
 *   - IN THE WORLD: Sim.seaCityBasis puts the centre and the quay ON the
 *     sea (the world curves 3 m in 4 km; a flat frame hangs the town in the
 *     air), the shuttle deck at its height, and the harbour toward the rig;
 *   - THE MESH: every one of the sixteen towns is inside its stated reach,
 *     has its quay and its shuttle deck where Gen.seaCity says they are,
 *     and a skyline taller than the rig's derrick.
 * The picture itself has to be looked at: a suite is blind to layout.
 */
global.window = global.window || global;
var path = require('path');
var ROOT = path.join(__dirname, '..');
['vec3', 'rng', 'slipspace', 'kepler', 'economy', 'generate', 'hulls', 'port-sites',
 'dressing', 'render', 'rings', 'sim', 'weather']
  .forEach(function (m) { require(path.join(ROOT, 'src', m + '.js')); });
var R = global.Render, Gen = global.Gen, Sim = global.Sim, V = global.V;
var Galaxy = require(path.join(ROOT, 'src', 'galaxy.js'));

var pass = 0, fail = 0;
function check(n, c, d) {
  if (c) { pass++; console.log('  ok   ' + n + (d ? '   ' + d : '')); }
  else { fail++; console.log('  FAIL  ' + n + (d ? '   ' + d : '')); }
}

var gal = Galaxy.build('kawartha');
var C = Gen.SEA_CITY;

console.log('--- which ports, and where ---');
var towns = [], strays = 0, missing = 0, same = true, octant = [0, 0, 0, 0, 0, 0, 0, 0];
var insideEnvelope = 0, nearNeighbour = Infinity, wrongDist = 0, variants = {};
gal.stars.slice(0, 160).forEach(function (st) {
  var o = Galaxy.systemOpts(gal, st);
  var sy = Gen.generateSystem(st.seed, o), again = Gen.generateSystem(st.seed, o);
  sy.ports.forEach(function (p, i) {
    var c = Gen.seaCity(p);
    if (!p.seaPlatform) { if (c || p.seaCity) strays++; return; }
    /* A sea terminal's city is the one ashore (seaterminal.test.js). */
    if (p.seaTerminal) { if (c || p.seaCity) strays++; return; }
    if (!c) { missing++; return; }
    towns.push({ p: p, sys: sy, c: c });
    if (JSON.stringify(p.seaCity) !== JSON.stringify(again.ports[i].seaCity)) same = false;
    if (Math.abs(c.dist - C.km) > 1e-9) wrongDist++;
    if (c.dist - c.r <= (p.dockCaptureRadius || 0)) insideEnvelope++;
    octant[Math.floor(c.bearing / (Math.PI / 4)) % 8]++;
    variants[Math.floor(c.seed * 16)] = true;
    /* the next platform on the same world, and its envelope */
    p.parentBody.children.forEach(function (q) {
      if (q === p || !q.seaPlatform) return;
      var a = Sim.seaCityBasis(p, sy, 0), b = Sim.groundBasis(q, sy, 0);
      nearNeighbour = Math.min(nearNeighbour, V.dist(a.pos, b.entrance.pos) - c.r - (q.dockCaptureRadius || 0));
    });
  });
});
check('there are sea platforms in the sample', towns.length >= 40, towns.length + ' in 160 systems');
check('every sea platform has a town', missing === 0, missing + ' without');
check('nothing else has one: no ground port, no station, no terminal', strays === 0, strays + ' strays');
check('same seed, same town', same);
check('four kilometres off, every one', wrongDist === 0);
check('the whole town is outside its port\'s capture envelope', insideEnvelope === 0,
      'nearest edge ' + (C.km - C.r).toFixed(2) + ' km');
check('and clear of the next platform\'s on the same world', nearNeighbour > 1,
      nearNeighbour === Infinity ? 'no world in the sample has two' : nearNeighbour.toFixed(1) + ' km to spare');
var lo = Math.min.apply(null, octant), hi = Math.max.apply(null, octant);
/* Loose on purpose: 89 towns in 8 bins scatter (22 in one, 6 in another,
 * and over all 512 systems 22 to 37 of 238). What it catches is the first
 * cut's fault - a hash of the port id alone, which put 59 of 238 one way
 * because 'b36' is a port in dozens of systems. */
check('the towns stand round the compass, not all one way', lo >= towns.length / 8 * 0.25 && hi <= towns.length / 8 * 2.5,
      'per octant ' + octant.join(' '));
check('and are not all one layout', Object.keys(variants).length >= 10, Object.keys(variants).length + ' of 16 layouts in use');

console.log('--- in the world ---');
var worstSea = 0, worstQuay = 0, worstPad = 0, worstAim = 1, worstFlat = 0, worstLevel = 0, smallest = Infinity;
towns.forEach(function (t) {
  var p = t.p, w = p.parentBody, b = Sim.seaCityBasis(p, t.sys, 1234.5);
  var gb = Sim.groundBasis(p, t.sys, 1234.5), hs = Sim.bodyState(w, t.sys, 1234.5);
  smallest = Math.min(smallest, w.radius);
  worstSea = Math.max(worstSea, Math.abs(V.dist(b.pos, hs.pos) - w.radius));
  worstQuay = Math.max(worstQuay, Math.abs(V.dist(b.quay, hs.pos) - w.radius));
  worstPad = Math.max(worstPad, Math.abs(V.dist(b.pad, hs.pos) - w.radius - C.padZ));
  worstAim = Math.min(worstAim, V.dot(b.toPort, V.norm(V.sub(gb.entrance.pos, b.pos))));
  worstLevel = Math.max(worstLevel, Math.abs(V.dot(b.toPort, b.up)), Math.abs(V.dot(b.left, b.up)));
  /* what a flat frame would have done: the town's centre off the sea */
  var flat = V.add(gb.entrance.pos, V.add(V.scale(gb.east, t.c.x), V.scale(gb.north, t.c.y)));
  worstFlat = Math.max(worstFlat, V.dist(flat, hs.pos) - w.radius);
});
check('the town\'s centre is on the sea', worstSea < 1e-6, 'worst ' + (worstSea * 1e6).toFixed(3) + ' mm');
check('the quay is on the sea', worstQuay < 1e-6, 'worst ' + (worstQuay * 1e6).toFixed(3) + ' mm');
check('the shuttle deck is at its height over the sea', worstPad < 1e-6, (C.padZ * 1000) + ' m');
check('the harbour side faces the rig', worstAim > 0.9999, 'worst cos ' + worstAim.toFixed(6));
check('and the town stands level where it is', worstLevel < 1e-9);
check('(a flat frame would hang it off the water)', worstFlat > 0.001,
      (worstFlat * 1000).toFixed(1) + ' m on the smallest world, ' + Math.round(smallest) + ' km');
check('no town for a port that is not a platform', Sim.seaCityBasis({ id: 'x', surface: true }, towns[0].sys, 0) === null);

console.log('--- the mesh ---');
var worstReach = 0, minTris = Infinity, maxTris = 0, minTop = Infinity, quayOk = true, padOk = true, sunk = true;
var rig = R.seaPlatformMesh(), rigTop = 0;
rig.v.forEach(function (p) { rigTop = Math.max(rigTop, p[2]); });
for (var v = 0; v < 16; v++) {
  var m = R.seaCityMesh((v + 0.5) / 16), top = 0, quay = false, pad = false, low = 0;
  m.v.forEach(function (p) {
    worstReach = Math.max(worstReach, Math.hypot(p[0], p[1]));
    top = Math.max(top, p[2]); low = Math.min(low, p[2]);
    /* deck at the quay, within a few metres of the water */
    if (Math.abs(p[0] - C.quay) < 0.004 && Math.abs(p[1]) < 0.09 && p[2] > 0.002 && p[2] < 0.008) quay = true;
    /* the shuttle deck's top, over the middle */
    if (Math.hypot(p[0], p[1]) < 0.04 && Math.abs(p[2] - C.padZ) < 1e-4) pad = true;
  });
  /* nothing stands on the shuttle deck: no vertex over it inside its circle */
  m.v.forEach(function (p) { if (Math.hypot(p[0], p[1]) < 0.024 && p[2] > C.padZ + 0.002) pad = false; });
  if (!quay) quayOk = false;
  if (!pad) padOk = false;
  if (low > -0.02) sunk = false;
  minTris = Math.min(minTris, m.f.length); maxTris = Math.max(maxTris, m.f.length); minTop = Math.min(minTop, top);
  if (m.c && m.c.length !== m.f.length) quayOk = false;
}
check('every layout is inside the reach Gen states', worstReach <= C.r, worstReach.toFixed(3) + ' of ' + C.r + ' km');
check('every layout has its quay where Gen.seaCity puts it', quayOk);
check('and a clear shuttle deck over the middle at its height', padOk);
check('its columns go down into the water', sunk);
check('the skyline is taller than the rig', minTop > rigTop * 1.5,
      'lowest town ' + (minTop * 1000).toFixed(0) + ' m, rig ' + (rigTop * 1000).toFixed(0) + ' m');
check('a few thousand triangles, not tens of thousands', minTris > 1500 && maxTris < 8000, minTris + ' to ' + maxTris);
check('the same seed is the same mesh, kept', R.seaCityMesh(0.3) === R.seaCityMesh(0.3));

console.log('\n' + pass + ' ok, ' + fail + ' FAIL');
process.exit(fail ? 1 : 0);
