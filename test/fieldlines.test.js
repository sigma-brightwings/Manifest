/* fieldlines.test.js - a magnetic field you can see (2026-12-22).
 *
 *     node test/fieldlines.test.js
 *
 * Astra: field lines near anything with a strong field, lit up when a CME
 * hits. The lines took a fitted magnetometer until 2026-12-24; now every ship
 * has them, and a fitted one adds range and detail (fieldswitch.test.js). What this holds:
 *   - THE DIPOLE: every line leaves the world's surface and comes back to it,
 *     never dips inside it, and crosses the magnetic equator near L radii;
 *   - THE WIND: the day side is squeezed inside the standoff, the night side
 *     is dragged out past it;
 *   - A STORM: the standoff shrinks, the tail stretches, the lines burn
 *     brighter;
 *   - ON SCREEN: too small to read draws nothing; near, the quiet field is a
 *     faint lacework and a storm several times brighter;
 *   - WHICH BODIES: strong fields and the magnetic stars, never a world with
 *     none or a moon's trace of one;
 *   - THE AURORAE: a storm on a world brightens its aurorae and pushes the
 *     ovals toward the equator, and nothing about that asks what is fitted;
 *   - NO GATE: main.js draws the lines whatever is fitted, and asks the storms
 *     first, so the aurorae burn with the lines OFF too.
 */
global.window = global;
var fs = require('fs'), path = require('path');
require('../src/vec3.js');
require('../src/rng.js');
require('../src/kepler.js');
require('../src/economy.js');
var Gen = require('../src/generate.js');
var Galaxy = require('../src/galaxy.js');
require('../src/rings.js');
require('../src/sim.js');
require('../src/weather.js');
require('../src/stellar.js');
var FL = require('../src/fieldlines.js');
var GL = require('../src/gl.js');

var pass = 0, fail = 0;
function check(n, c, d) {
  if (c) { pass++; console.log('  ok   ' + n + (d !== undefined ? '   ' + d : '')); }
  else { fail++; console.log('  FAIL ' + n + (d !== undefined ? '   ' + d : '')); }
}
function len(p) { return Math.sqrt(p.x * p.x + p.y * p.y + p.z * p.z); }
function dot(a, b) { return a.x * b.x + a.y * b.y + a.z * b.z; }

var R = 70000, Z = { x: 0, y: 0, z: 1 }, SUN = { x: 1, y: 0, z: 0 };

/* ---- the dipole, quiet ---------------------------------------------------- */
var quiet = FL.lines(R, 0.9, Z, SUN, 0);
var rmpQ = FL.standoff(R, 0.9, 0);
check('a strong giant stands its field off tens of radii', rmpQ / R > 20 && rmpQ / R < 45, (rmpQ / R).toFixed(1) + ' R');
check('a rock stands off about ten', Math.abs(FL.standoff(6400, 0.5, 0) / 6400 - 12) < 3, (FL.standoff(6400, 0.5, 0) / 6400).toFixed(1) + ' R');
check('there are lines', quiet.length >= FL.MERIDIANS * 3, quiet.length + ' polylines');
var inside = 0, minR = Infinity;
quiet.forEach(function (l) { l.pts.forEach(function (p) { var r = len(p); if (r < minR) minR = r; if (r < R * 0.999) inside++; }); });
check('no line dips inside the world', inside === 0, 'closest ' + (minR / R).toFixed(3) + ' R');
/* The innermost shell is closed on every meridian: both feet on the ground. */
var inner = FL.lines(R, 0.9, Z, SUN, 0, { shells: [0.2] });
var closed = inner.filter(function (l) {
  return Math.abs(len(l.pts[0]) / R - 1) < 0.15 && Math.abs(len(l.pts[l.pts.length - 1]) / R - 1) < 0.15;
}).length;
check('the inner shell leaves the ground and comes back to it', closed === FL.MERIDIANS, closed + ' of ' + FL.MERIDIANS);
/* Its equatorial crossing on the night side sits near L radii (stretched a
 * little) and on the day side a little inside it. */
var Lin = 0.2 * rmpQ / R, eqDay = 0, eqNight = 0;
inner.forEach(function (l) { l.pts.forEach(function (p) {
  if (Math.abs(p.z) < R * 0.6) { if (p.x > 0) eqDay = Math.max(eqDay, len(p)); else eqNight = Math.max(eqNight, len(p)); }
}); });
check('the inner shell crosses the equator near L radii', eqDay / R > Lin * 0.75 && eqDay / R < Lin * 1.02 && eqNight / R >= Lin * 0.98,
      'L ' + Lin.toFixed(1) + ', day ' + (eqDay / R).toFixed(1) + ', night ' + (eqNight / R).toFixed(1));

/* ---- the wind ------------------------------------------------------------- */
function extent(lines, sun) {
  var day = 0, night = 0;
  lines.forEach(function (l) { l.pts.forEach(function (p) { var a = dot(p, sun); if (a > day) day = a; if (-a > night) night = -a; }); });
  return { day: day, night: night };
}
var eQ = extent(quiet, SUN);
check('the day side stays inside the standoff', eQ.day <= rmpQ * 1.001, (eQ.day / R).toFixed(1) + ' R of ' + (rmpQ / R).toFixed(1));
check('the night side is dragged out past it', eQ.night > rmpQ * 1.2, (eQ.night / R).toFixed(1) + ' R');

/* ---- a storm -------------------------------------------------------------- */
var stormy = FL.lines(R, 0.9, Z, SUN, 1);
var rmpS = FL.standoff(R, 0.9, 1), eS = extent(stormy, SUN);
check('a storm pushes the standoff in', rmpS < rmpQ * 0.7, (rmpQ / R).toFixed(1) + ' -> ' + (rmpS / R).toFixed(1) + ' R');
check('and the day side with it', eS.day < eQ.day, (eQ.day / R).toFixed(1) + ' -> ' + (eS.day / R).toFixed(1) + ' R');
check('the tail stretches against the standoff', eS.night / rmpS > eQ.night / rmpQ,
      (eQ.night / rmpQ).toFixed(2) + ' -> ' + (eS.night / rmpS).toFixed(2) + ' standoffs');
check('stormLevel: none is none, a big storm saturates', FL.stormLevel(0) === 0 && FL.stormLevel(5) > 0.99 && FL.stormLevel(0.1) > 0.2);
check('a turned field still never dips inside', FL.lines(R, 0.9, { x: 0.6, y: 0, z: 0.8 }, SUN, 0.7).every(function (l) {
  return l.pts.every(function (p) { return len(p) >= R * 0.999; });
}));

/* ---- on screen ------------------------------------------------------------ */
check('too small to read draws nothing', FL.intensity(20, 1) === 0);
var iq = FL.intensity(400, 0), is = FL.intensity(400, 1);
check("near and quiet, a faint lacework", iq > 0.08 && iq < 0.25, iq.toFixed(2));
check('in a storm, several times brighter', is > iq * 4, is.toFixed(2));

/* ---- which bodies --------------------------------------------------------- */
var gal = Galaxy.build('kawartha');
var giants = 0, giantsIn = 0, noneIn = 0, weakIn = 0, total = 0;
gal.stars.slice(0, 40).forEach(function (st) {
  var sys = Gen.generateSystem(st.seed, { faction: gal.factionById[st.factionId], allFactions: gal.factions });
  var c = FL.candidates(sys), ids = {};
  c.forEach(function (x) { ids[x.body.id] = true; });
  total += c.length;
  sys.bodies.forEach(function (b) {
    if (b.type === 'gasGiant' || b.type === 'iceGiant') { giants++; if (ids[b.id]) giantsIn++; }
    if (b.kind !== 'star' && !b.magnetosphere && ids[b.id]) noneIn++;
    if (b.magnetosphere && b.magnetosphere.strength < FL.MIN_STRENGTH && ids[b.id]) weakIn++;
  });
});
check('every giant is drawn', giants > 0 && giantsIn === giants, giantsIn + ' of ' + giants);
check('a world with no field never is', noneIn === 0);
check('a trace of a field is left out', weakIn === 0);
/* An Ap star or a magnetic white dwarf (the odder suns, once generate.js
 * marks them) shows its own fossil field, tilted as its chart says. */
(function () {
  var fake = { bodies: [{ id: 'b0', kind: 'star', radius: 1.4e6, variant: 'Ap', variantData: { fieldG: 3000, tilt: 60, az: 90 } },
                        { id: 'b1', kind: 'star', radius: 8e3, variant: 'magwd', variantData: { fieldG: 4e7, tilt: 30, az: 0 } },
                        { id: 'b2', kind: 'star', radius: 7e5, variant: 'subgiant', variantData: { past: 0.02 } }] };
  var c = FL.candidates(fake), by = {};
  c.forEach(function (x) { by[x.body.id] = x; });
  check('an Ap star and a magnetic white dwarf show their fields; a subgiant does not',
        by.b0 && by.b1 && !by.b2 && Math.abs(by.b0.tilt - Math.PI / 3) < 1e-9 && by.b1.strength > by.b0.strength);
})();

/* ---- the aurorae ---------------------------------------------------------- */
var sys0 = null, world = null;
for (var i = 0; i < 40 && !world; i++) {
  var st0 = gal.stars[i];
  sys0 = Gen.generateSystem(st0.seed, { faction: gal.factionById[st0.factionId], allFactions: gal.factions });
  world = sys0.bodies.filter(function (b) { return b.magnetosphere && b.atmosphere && b.atmosphere.rho0 > 0; })[0] || null;
}
check('found a world with a field and air', !!world, world && (world.name + ' (' + world.type + ')'));
if (world) {
  FL.clearStorms();
  var a0 = GL.auroraUniforms(world, 0, 0.5);
  FL.setStorm(world, 1);
  var a1 = GL.auroraUniforms(world, 0, 0.5);
  check('a storm brightens the aurorae', a1.mag[3] > a0.mag[3] * 2.5, a0.mag[3].toFixed(3) + ' -> ' + a1.mag[3].toFixed(3));
  check('and pushes the ovals toward the equator', a1.a[3] > a0.a[3], a0.a[3].toFixed(3) + ' -> ' + a1.a[3].toFixed(3));
  check('the storm is per world', FL.stormOf(world) === 1 && FL.stormOf({ id: 'elsewhere' }) === 0);
  FL.clearStorms();
  check('cleared, the aurorae are as they were', GL.auroraUniforms(world, 0, 0.5).mag[3] === a0.mag[3]);
}
var glSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'gl.js'), 'utf8');
var auBody = glSrc.slice(glSrc.indexOf('function auroraUniforms'), glSrc.indexOf('GL.auroraUniforms = auroraUniforms'));
check('the aurorae ask nothing about what is fitted', !/magLevel|Combat|ship/.test(auBody));

/* ---- no gate ------------------------------------------------------------- */
/* A Windows checkout has CRLF line endings (.gitattributes: text=auto), so
 * the '\n  }\n' that ends the function below is not there to find. Read
 * the source with LF line endings on every system. */
var mainSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'main.js'), 'utf8').replace(/\r\n/g, '\n');
var fn = mainSrc.slice(mainSrc.indexOf('function drawFieldLines'));
fn = fn.slice(0, fn.indexOf('\n  }\n') + 4);
var off = fn.indexOf("=== 'off'"), storms = fn.indexOf('updateFieldStorms(cam');
check('nothing fitted stops the lines being drawn', fn.length > 200 && !/magLevel/.test(fn));
check('the storms are asked before the switch, for the aurorae', storms > 0 && storms < off);
var html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
check('fieldlines.js loads after stellar.js and before gl.js and main.js',
      html.indexOf('src/stellar.js') < html.indexOf('src/fieldlines.js') &&
      html.indexOf('src/fieldlines.js') < html.indexOf('src/gl.js') &&
      html.indexOf('src/fieldlines.js') < html.indexOf('src/main.js'));

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
