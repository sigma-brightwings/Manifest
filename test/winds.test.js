/* winds.test.js - weather that moves like weather (2026-11-22).
 *
 *     node test/winds.test.js
 *
 * Astra: "cheaply simulate and animate planetary weather more believably".
 * What this holds:
 *   - THE WIND BELTS: trades from the east, westerlies from the west,
 *     polar easterlies; cloud over the ground goes that way, measured by
 *     following the field (with the walk held still, which is its own
 *     motion); the two layers' blend keeps the field's statistics, and the
 *     shader takes its layers in a loop it cannot flatten;
 *   - CYCLONES: a pure function of world and hour; never more than the
 *     shader holds; middle-latitude ones in the storm tracks, tropical
 *     ones only on worlds with sea and only born over it; winding
 *     anticlockwise from above in the north, clockwise in the south; wetter
 *     and stormier at the heart; and the same list reaches the shader;
 *   - THE DAY: afternoon storms over wet land, dawn fog over sea, and none
 *     of it in the climate a sounder records.
 */
global.window = global.window || global;
require('../src/vec3.js'); require('../src/rng.js'); require('../src/kepler.js'); require('../src/economy.js');
var Gen = require('../src/generate.js'); var Galaxy = require('../src/galaxy.js'); require('../src/rings.js');
require('../src/sim.js'); var W = require('../src/weather.js'); require('../src/gl.js');
var GL = global.GLWorld, K = W.K;
var fs = require('fs'), path = require('path');
var glsrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'gl.js'), 'utf8');

var pass = 0, fail = 0;
function check(n, c, d) {
  if (c) { pass++; console.log('  ok   ' + n + (d ? '   ' + d : '')); }
  else { fail++; console.log('  FAIL  ' + n + (d ? '   ' + d : '')); }
}
var D = Math.PI / 180;
var gal = Galaxy.build('kawartha'), worlds = [], sysOf = new Map();
for (var s = 0; s < 40; s++) {
  var sy = Gen.generateSystem(gal.stars[s].seed, Galaxy.systemOpts(gal, gal.stars[s]));
  sy.bodies.forEach(function (b) { if (W.climateOn(b) && b.rotation) { worlds.push(b); sysOf.set(b, sy); } });
}
var ocean = worlds.filter(function (b) { return b.type === 'ocean'; })[0] || worlds[0];
var terran = worlds.filter(function (b) { return b.type === 'terran'; })[0] || worlds[0];

/* ---- 1. THE WIND BELTS ------------------------------------------------ */
console.log('--- the wind belts ---');
check('the trades blow from the east', W.windF(10 * D) < -0.15, W.windF(10 * D).toFixed(2));
check('the westerlies from the west', W.windF(49 * D) > 0.7, W.windF(49 * D).toFixed(2));
check('polar easterlies round the poles', W.windF(75 * D) < -0.1, W.windF(75 * D).toFixed(2));
check('and the same both sides of the equator', Math.abs(W.windF(30 * D) - W.windF(-30 * D)) < 1e-12);
var sp0 = GL.spinOf(ocean, 1e6);
check('spinOf hands out the flow clock', sp0.flow >= 0 && sp0.flow < 1 && Math.abs(sp0.windDir) === 1 && sp0.windRate !== 0);
/* Weights: a pair that always sums to one, and one layer alone most of the time. */
var alone = 0, sumOK = true;
for (var i = 0; i < 400; i++) {
  var L = W.flowLayers({ x: Math.cos(i), y: Math.sin(i * 1.3), z: Math.cos(i * 0.7) }, Object.assign({}, sp0, { flow: i / 400 }), 1);
  if (Math.abs(L.wA + L.wB - 1) > 1e-9) sumOK = false;
  if (L.wA === 0 || L.wB === 0) alone++;
}
check('the two layers\' weights sum to one', sumOK);
check('one layer alone for most of the cycle', alone / 400 > 0.6, (100 * alone / 400).toFixed(0) + '%');
/* The blend keeps the field: cloud above a cut is the same share for one
 * field and for an even blend of two. */
function share(fn, cut) { var c = 0; for (var j = 0; j < 30000; j++) if (fn() > cut) c++; return c / 30000; }
function rr() { return Math.random() * 400 - 200; }
var one = share(function () { return W.fbm(rr(), rr(), rr()); }, 0.50);
var two = share(function () { return W.vblend(W.fbm(rr(), rr(), rr()), W.fbm(rr(), rr(), rr()), 0.5, 0.5, K.MEAN4); }, 0.50);
check('the blend keeps the field\'s share over a cut', Math.abs(one - two) < 0.02, (100 * one).toFixed(1) + '% vs ' + (100 * two).toFixed(1) + '%');
/* Motion over the ground, with the walk held still. */
function ringVals(b, lat, t) {
  var sp = Object.assign({}, GL.spinOf(b, t), { weather: 0, cyclones: [] }), ax = sp.ax, F = W.flowFrame(ax), out = [];
  for (var j = 0; j < 360; j++) {
    var lo = j * D, cl = Math.cos(lat);
    var bf = { x: cl * (Math.cos(lo) * F.e1.x + Math.sin(lo) * F.e2.x) + Math.sin(lat) * ax.x,
               y: cl * (Math.cos(lo) * F.e1.y + Math.sin(lo) * F.e2.y) + Math.sin(lat) * ax.y,
               z: cl * (Math.cos(lo) * F.e1.z + Math.sin(lo) * F.e2.z) + Math.sin(lat) * ax.z };
    var a = sp.phase, c = Math.cos(a), sn = Math.sin(a), kd = ax.x * bf.x + ax.y * bf.y + ax.z * bf.z;
    var wv = { x: bf.x * c + (ax.y * bf.z - ax.z * bf.y) * sn + ax.x * kd * (1 - c),
               y: bf.y * c + (ax.z * bf.x - ax.x * bf.z) * sn + ax.y * kd * (1 - c),
               z: bf.z * c + (ax.x * bf.y - ax.y * bf.x) * sn + ax.z * kd * (1 - c) };
    var Lr = W.flowLayers(wv, sp, 1);
    out.push({ v: Lr.a ? W.fbm(Lr.a.x, Lr.a.y, Lr.a.z) : 0, w: Lr.wA });
  }
  return out;
}
function drift(b, latD) {
  var T = K.FLOW_SPAN / Math.abs(GL.spinOf(b, 0).windRate), t0 = 1e6 + T * 0.3, dt = T * 0.15;
  var a = ringVals(b, latD * D, t0), c = ringVals(b, latD * D, t0 + dt), best = -1e9, at = 0;
  for (var sh = -30; sh <= 30; sh++) {
    var cc = 0, nn = 0, ma = 0, mb = 0;
    for (var j = 0; j < 360; j++) { var q = c[(j + sh + 360) % 360]; if (a[j].w > 0 && q.w > 0) { cc += a[j].v * q.v; ma += a[j].v; mb += q.v; nn++; } }
    if (nn < 30) continue;
    cc = cc / nn - (ma / nn) * (mb / nn);
    if (cc > best) { best = cc; at = sh; }
  }
  return at * (GL.spinOf(b, 0).windDir || 1);
}
var dW = drift(ocean, 50), dT = drift(ocean, -12);
check('cloud at 50 degrees runs east over the ground', dW > 0, dW + ' deg');
check('cloud in the tropics drifts west over it', dT < 0, dT + ' deg');
check('the shader takes its layers in a loop it cannot flatten',
      /for \(int li = 0; li < 2; li\+\+\) \{/.test(glsrc) && /if \(li >= nLay\) break;/.test(glsrc));
check('the shader\'s wind is Weather.windF', /float windF\(float lat\)/.test(glsrc) && /windF\(flat0\) \* @FLOW_SPAN@ \* uFlow\.y/.test(glsrc));

/* ---- 2. CYCLONES ------------------------------------------------------ */
console.log('--- cyclones ---');
var t1 = 7.7e6, cs1 = GL.spinOf(ocean, t1).cyclones, cs1b = W.cyclones(ocean, t1, GL.spinOf(ocean, t1));
check('a pure function of the world and the hour',
      JSON.stringify(cs1) === JSON.stringify(cs1b) && JSON.stringify(cs1) === JSON.stringify(GL.spinOf(ocean, t1).cyclones));
var maxN = 0, latBad = [], tropLand = 0, tropOnDry = 0, anyTrop = 0, sumN = 0, nS = 0;
worlds.slice(0, 60).forEach(function (w) {
  var T = W.terrainOf(w), dy = Math.abs(2 * Math.PI / GL.spinOf(w, 0).windRate);
  for (var j = 0; j < 30; j++) {
    var sp = GL.spinOf(w, 2e6 + j * dy / 6), ax = sp.ax;
    maxN = Math.max(maxN, sp.cyclones.length); sumN += sp.cyclones.length; nS++;
    sp.cyclones.forEach(function (c) {
      var la = Math.abs(Math.asin(c.c.x * ax.x + c.c.y * ax.y + c.c.z * ax.z)) / D;
      if (c.kind === 'mid' && (la < 38 || la > 68)) latBad.push(w.name + ' ' + la.toFixed(0));
      if (c.kind === 'tropical') {
        anyTrop++;
        if (la > 36) latBad.push(w.name + ' tropical ' + la.toFixed(0));
        if (!(T.ocean > 0.3) || T.lava) tropOnDry++;
        if (c.life < 0.02 && W.elevationAt(w, c.c) >= T.ocean) tropLand++;
      }
    });
  }
});
check('never more than the shader holds', maxN <= K.CY_MAX, 'at most ' + maxN + ', ' + (sumN / nS).toFixed(1) + ' on average');
check('there are some', sumN / nS > 1.5);
check('middle-latitude ones keep to the storm tracks, tropical ones to the tropics', latBad.length === 0, latBad.slice(0, 4).join('; '));
check('tropical ones exist', anyTrop > 0, anyTrop + ' samples');
check('only on worlds with open sea', tropOnDry === 0);
check('and only born over it', tropLand === 0);
/* Winding sense, from the lookup: east of a northern centre the lookup
 * moves south (the cloud there came from the south: anticlockwise). */
function sense(hemi) {
  for (var j = 0; j < 80; j++) {
    var sp = GL.spinOf(ocean, 3e6 + j * 3000), ax = sp.ax;
    var c = sp.cyclones.filter(function (q) { return Math.sign(q.c.x * ax.x + q.c.y * ax.y + q.c.z * ax.z) === hemi && Math.abs(q.twist) > 0.5; })[0];
    if (!c) continue;
    var C = c.c, e = { x: ax.y * C.z - ax.z * C.y, y: ax.z * C.x - ax.x * C.z, z: ax.x * C.y - ax.y * C.x };
    var el = Math.hypot(e.x, e.y, e.z);
    var p = { x: C.x + e.x / el * c.r * 0.5, y: C.y + e.y / el * c.r * 0.5, z: C.z + e.z / el * c.r * 0.5 };
    var pl = Math.hypot(p.x, p.y, p.z); p = { x: p.x / pl, y: p.y / pl, z: p.z / pl };
    var q = W.cycloneAt(p, [c], ax).p;
    return Math.sign((q.x - p.x) * ax.x + (q.y - p.y) * ax.y + (q.z - p.z) * ax.z) * (GL.spinOf(ocean, 0).windDir || 1);
  }
  return 0;
}
check('northern cyclones turn anticlockwise seen from above', sense(1) === -1);
check('southern ones clockwise', sense(-1) === 1);
var strong = null, axS = null;
for (var j = 0; j < 200 && !strong; j++) {
  var spx = GL.spinOf(ocean, 4e6 + j * 2000);
  strong = spx.cyclones.filter(function (c) { return c.kind === 'mid' && c.wet > K.CY_MID_WET * 0.8; })[0] || null;
  axS = spx.ax;
}
if (strong) {
  /* Round a ring at half its radius: arms and the slots between them. */
  var C = strong.c, kc = axS.x * C.x + axS.y * C.y + axS.z * C.z;
  var nN = { x: axS.x - C.x * kc, y: axS.y - C.y * kc, z: axS.z - C.z * kc }, nl = Math.hypot(nN.x, nN.y, nN.z);
  nN = { x: nN.x / nl, y: nN.y / nl, z: nN.z / nl };
  var wW = { x: C.y * nN.z - C.z * nN.y, y: C.z * nN.x - C.x * nN.z, z: C.x * nN.y - C.y * nN.x };
  var wMax = 0, wMin = 9, wSum = 0, sSum = 0;
  for (var a = 0; a < 72; a++) {
    var ang = a * 5 * D, rr2 = strong.r * 0.5;
    var p = { x: C.x + (nN.x * Math.cos(ang) + wW.x * Math.sin(ang)) * rr2, y: C.y + (nN.y * Math.cos(ang) + wW.y * Math.sin(ang)) * rr2,
              z: C.z + (nN.z * Math.cos(ang) + wW.z * Math.sin(ang)) * rr2 };
    var pl = Math.hypot(p.x, p.y, p.z); p = { x: p.x / pl, y: p.y / pl, z: p.z / pl };
    var at = W.cycloneAt(p, [strong], axS);
    wMax = Math.max(wMax, at.wetMul); wMin = Math.min(wMin, at.wetMul); wSum += at.wetMul; sSum += at.stormAdd;
  }
  var far = W.cycloneAt({ x: -C.x, y: -C.y, z: -C.z }, [strong], axS);
  check('its arms are wetter and the slots between them drier', wMax > 1.3 && wMin < 0.9,
        'x' + wMin.toFixed(2) + '..x' + wMax.toFixed(2));
  check('wetter and stormier overall than outside it', wSum / 72 > 1.05 && sSum / 72 > 0.1 && far.wetMul === 1 && far.stormAdd === 0,
        'x' + (wSum / 72).toFixed(2) + ' +' + (sSum / 72).toFixed(2));
} else check('found a cyclone near its peak', false);
check('the shader draws the same arms', /float arm = 0\.5 \+ 0\.5 \* cos\(@CY_ARMS@ \* \(phi \+ \(cyQ\.x < 0\.0 \? -1\.0 : 1\.0\) \* @CY_SPIRAL@ \* log\(cu\)\)\);/.test(glsrc));
check('the shader\'s array is CY_MAX long', /uniform vec4 uCy\[10\];/.test(glsrc) && K.CY_MAX === 10);
check('the shader winds it the same way', /nbT = spinAbout\(nbT, cyP\.xyz, -cyQ\.x \* cg\);/.test(glsrc));

/* ---- 3. THE DAY ------------------------------------------------------- */
console.log('--- the day ---');
var tsys = sysOf.get(terran), dayL = Math.abs(terran.rotation.period);
var land = [], seaP = [];
for (var k = 0; k < 2000 && (land.length < 25 || seaP.length < 25); k++) {
  var z = 1 - 2 * (k + 0.5) / 2000, r = Math.sqrt(1 - z * z), ph = k * 2.39996;
  var p = { x: r * Math.cos(ph), y: r * Math.sin(ph), z: z }, c = W.climateAtFixed(terran, p, 0);
  if ((c.sea || 0) < 0.1 && c.wet > 1.05 && land.length < 25) land.push(p);
  if ((c.sea || 0) > 0.9 && seaP.length < 25) seaP.push(p);
}
function toWorld(p, t) {
  var k2 = W.spinAxis(terran), a = GL.spinOf(terran, t).phase;
  var cA = Math.cos(a), sA = Math.sin(a), kd = k2.x * p.x + k2.y * p.y + k2.z * p.z;
  return { x: p.x * cA + (k2.y * p.z - k2.z * p.y) * sA + k2.x * kd * (1 - cA),
           y: p.y * cA + (k2.z * p.x - k2.x * p.z) * sA + k2.y * kd * (1 - cA),
           z: p.z * cA + (k2.x * p.y - k2.y * p.x) * sA + k2.z * kd * (1 - cA) };
}
var by = { aft: [0, 0], morn: [0, 0], dawnFog: [0, 0], noonFog: [0, 0] };
for (var q = 0; q < 32; q++) {
  var tq = 3e6 + q * dayL / 32;
  land.forEach(function (p) {
    var c = W.climateAt(terran, tsys, toWorld(p, tq), tq), h = c.hour / D / 15 + 12;
    if (h > 14 && h < 17) { by.aft[0] += c.stormy; by.aft[1]++; }
    if (h > 7 && h < 10) { by.morn[0] += c.stormy; by.morn[1]++; }
  });
  seaP.forEach(function (p) {
    var c = W.climateAt(terran, tsys, toWorld(p, tq), tq), h = c.hour / D / 15 + 12;
    if (h > 5.5 && h < 8) { by.dawnFog[0] += c.fog; by.dawnFog[1]++; }
    if (h > 11 && h < 14) { by.noonFog[0] += c.fog; by.noonFog[1]++; }
  });
}
function avg(a) { return a[1] ? a[0] / a[1] : NaN; }
check('wet land storms in the afternoon', avg(by.aft) > avg(by.morn) + 0.3, avg(by.aft).toFixed(2) + ' vs morning ' + avg(by.morn).toFixed(2));
check('the sea fogs at dawn and clears by noon', avg(by.dawnFog) > 0.4 && avg(by.noonFog) < 0.05,
      avg(by.dawnFog).toFixed(2) + ' vs ' + avg(by.noonFog).toFixed(2));
check('the climate a sounder records has no hour in it', W.climateAtFixed(terran, land[0], 0).hour === undefined &&
      W.climateAtFixed(terran, land[0], 0).fog === undefined);
check('the shader keeps the same day', /float hr = atan\(dot\(nE, cross\(uSpinAxis, sE\)\), dot\(nE, sE\)\) \* uFlow\.y;/.test(glsrc) &&
      /- @DAY_FOG_CUT@ \* dayFog/.test(glsrc));

console.log('');
console.log(pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
