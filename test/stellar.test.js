/* stellar.test.js — the stars as engines: convection, activity, the snaps
 * of their flux loops, and what the light and the storms do to a ship.
 *
 *     node test/stellar.test.js
 *
 * Astra, 2026-12-16: "integrate the solar convective stuff ... the magnetic
 * protruberances are not chaotic enough, there should be more snapping of
 * lines of flux, with the corresponding particle storm. Being in the path
 * of it is not advised, even with shielding." And the filters: UV-C/B,
 * UV-A/blue, hard X-ray/gamma.
 *
 * What this holds:
 *   1. the physics anchors - the Sun comes out as the Sun, a fast red
 *      dwarf saturates, an A star has no dynamo, a magnetar is all field;
 *   2. same star, same storms: the schedules are hashes of the star alone;
 *   3. the snaps - loops snap, snap each other, and big ones raise storms;
 *   4. exposure falls off with distance and a storm comes after its flare;
 *   5. the filters cut what they say and nothing else;
 *   6. a shield takes a storm and drains, and a fifth always gets in;
 *   7. the dose: it accrues, it heals, docked is safe, it kills;
 *   8. the calibration: no ordinary star's habitable zone is lethal
 *      (tools/measure-stellar.cjs has the full distribution);
 *   9. the dose survives a save, and the filter modules fit.
 */
global.window = global.window || global;
['vec3', 'rng', 'kepler', 'economy', 'generate', 'sim'].forEach(function (m) {
  require('../src/' + m + '.js');
});
require('../src/combat.js');
require('../src/hulls.js');
require('../src/outside.js');
var Gen = global.Gen;
var Galaxy = require('../src/galaxy.js');
var Save = require('../src/save.js');
var St = require('../src/stellar.js');

var pass = 0, fail = 0;
function check(n, c, d) {
  if (c) { pass++; console.log('  ok   ' + n + (d ? '   ' + d : '')); }
  else { fail++; console.log('  FAIL  ' + n + (d ? '   ' + d : '')); }
}
function section(s) { console.log('\n' + s); }

var M_SUN = 1.98892e30, R_SUN = 696340, AU = St.AU_KM, DAY = 86400;
function star(o) {
  return { id: o.id || 'b0', kind: 'star', name: o.name || 'Test', type: o.type || 'G',
           mass: (o.m || 1) * M_SUN, radius: (o.r || 1) * R_SUN, temp: o.temp || 5778,
           luminosity: o.lum || 1, exotic: o.exotic };
}
/* Sol, by name: the rotation draw lands it on the slow branch most tags,
 * so the anchor is checked on the physics functions directly too. */
var SUN = star({ name: 'Sol' });

section('--- 1. the physics anchors ---');
(function () {
  check('the Sun\'s envelope is about 30% of its radius',
        Math.abs(St.convectionDepth(1, 5778) - 0.29) < 0.03, St.convectionDepth(1, 5778).toFixed(3));
  check('a 0.3 M star is convective all the way down', St.convectionDepth(0.3, 3300) >= 0.99);
  check('an A star has next to no envelope', St.convectionDepth(1.9, 8500) < 0.03,
        St.convectionDepth(1.9, 8500).toExponential(2));
  var tau = St.turnoverDays(1);
  check('the Sun\'s turnover time is in the tens of days (Wright 2011: ~13-30)', tau > 8 && tau < 40, tau.toFixed(1));
  check('a red dwarf turns over far slower', St.turnoverDays(0.2) > 3 * tau);
  /* The Sun: Ro ~ 25/13 ~ 2; log Rx ~ -6.2 to -6.5 at solar minimum-mean. */
  var rxSun = St.xrayRatio(25 / tau);
  check('at the Sun\'s Rossby number its X-ray ratio is ~1e-6.3',
        Math.log10(rxSun) > -7.2 && Math.log10(rxSun) < -5.5, 'log Rx ' + Math.log10(rxSun).toFixed(2));
  check('below Ro 0.13 it saturates at 1e-3.13', Math.abs(St.xrayRatio(0.05) - St.RX_SAT) < 1e-12);
  check('saturation is activity 1', Math.abs(St.activityOf(St.RX_SAT) - 1) < 0.01);
  var a = St.activityOf(rxSun);
  check('the Sun sits low on the activity scale', a > 0.1 && a < 0.45, a.toFixed(2));

  var fr = St.bandFractions(5778);
  check('the Sun\'s UV-B+C share is a few percent', fr.uvb + fr.uvc > 0.005 && fr.uvb + fr.uvc < 0.08,
        (fr.uvb + fr.uvc).toFixed(4));
  var frHot = St.bandFractions(20000), frCool = St.bandFractions(3200);
  check('a B star is a UV lamp next to the Sun', frHot.uvb + frHot.uvc > 5 * (fr.uvb + fr.uvc));
  check('an M dwarf barely makes any', frCool.uvb + frCool.uvc < 0.2 * (fr.uvb + fr.uvc));

  var pM = St.profile(star({ type: 'M', m: 0.25, r: 0.27, temp: 3200, lum: 0.008, name: 'Fastred' }));
  var pA = St.profile(star({ type: 'A', m: 2, r: 1.8, temp: 8800, lum: 18, name: 'Lamp' }));
  check('an A star has no dynamo, however it spins', pA.activity < 0.15, pA.activity.toFixed(2));
  check('and no granulation drawn', pA.granCells === 0);
  check('a red dwarf\'s granules are finer than the Sun\'s', pM.granCells > St.profile(SUN).granCells);
  check('a red dwarf\'s CMEs mostly fail to escape when it is active (Alvarado-Gomez 2018)',
        pM.activity < 0.5 || pM.cmeEscape < 0.7, 'a ' + pM.activity.toFixed(2) + ' escape ' + pM.cmeEscape.toFixed(2));

  /* lum is R^2 T^4 for 12 km at 5 MK, as Gen.exoticPreview makes it: a
   * hundred-odd suns, nearly all of it X-ray. */
  var mag = St.profile(star({ exotic: 'mag', type: 'NS', m: 1.5, r: 12 / R_SUN, temp: 5e6, lum: 167, name: 'Spark' }));
  check('a magnetar spins in seconds', mag.rotDays * DAY >= 2 && mag.rotDays * DAY <= 12, (mag.rotDays * DAY).toFixed(1) + ' s');
  check('and is all field: activity 1, a constant hard glow', mag.activity === 1 && mag.hardBase > 100);
  check('it is drawn as its magnetosphere, not its 12 km', St.drawnRadius({ exotic: 'mag', radius: 12 }) === St.MAGNETAR_VIS_KM);
  check('an ordinary star is drawn at its radius', St.drawnRadius(SUN) === SUN.radius);

  /* The stranger suns of 1.8.0, by their codes. */
  var giant = St.profile(star({ exotic: 'giant', type: 'K III', m: 1.4, r: 20, temp: 4300, lum: 120, name: 'Swell' }));
  check('a red giant is convective most of the way down, and slow', giant.kind === 'giant' && giant.conv > 0.5 && giant.rotDays >= 200);
  check('so it is quiet, near the Sun\'s activity or under', giant.activity < 0.5, giant.activity.toFixed(2));
  check('and its granules are few and huge', giant.granCells > 0 && giant.granCells < 12);
  var ns = St.profile(star({ exotic: 'ns', type: 'NS', m: 1.4, r: 12 / R_SUN, temp: 4e5, lum: 0.01, name: 'Beacon' }));
  check('a pulsar has no loops and no storms, only a hard glow', ns.kind === 'pulsar' && ns.loopRate === 0 && ns.bigPerDay === 0 && ns.hardBase > 0);
  check('and asks for the laminate', St.wantsFilters(ns).indexOf('hard') >= 0);
  var wd = St.profile(star({ exotic: 'wd', type: 'D', m: 0.6, r: 0.0126, temp: 24000, lum: 0.05, name: 'Ember' }));
  var bs = St.profile(star({ exotic: 'B', type: 'B', m: 5, r: 3.6, temp: 17000, lum: 280, name: 'Lantern' }));
  check('a white dwarf and a B star run no dynamo', wd.kind === 'whitedwarf' && bs.kind === 'bluegiant' && wd.activity < 0.15 && bs.activity < 0.15);
  check('and both ask for UV glass', St.wantsFilters(wd).indexOf('uvbc') >= 0 && St.wantsFilters(bs).indexOf('uvbc') >= 0);
  var ens = St.exposureAt({ stars: [star({ exotic: 'ns', type: 'NS', m: 1.4, r: 12 / R_SUN, temp: 4e5, lum: 0.01, name: 'Beacon' })] },
                         { x: 0.03 * AU, y: 0, z: 0 }, 1e6, { noEvents: true });
  check('a pulsar\'s innermost worlds want the laminate, and are not instant death', ens.hard > 0.2 && ens.hard < 2, ens.hard.toFixed(2) + ' Sv/h at 0.03 AU');
})();

section('--- 2. same star, same storms ---');
(function () {
  var a = star({ name: 'Twin', type: 'K', m: 0.7, r: 0.7, temp: 4500, lum: 0.25 });
  var b = star({ name: 'Twin', type: 'K', m: 0.7, r: 0.7, temp: 4500, lum: 0.25 });
  check('two copies of one star share a profile', JSON.stringify(St.profile(a).axis) === JSON.stringify(St.profile(b).axis) &&
        St.profile(a).rotDays === St.profile(b).rotDays);
  check('the profile ignores whatever seed a caller passes', St.profile(a, 'x').tag === St.profile(b, 'y').tag);
  var k = 1234;
  check('the big-snap schedule is the same on both', JSON.stringify(St.bigBucket(St.profile(a), k)) === JSON.stringify(St.bigBucket(St.profile(b), k)));
  var c = star({ name: 'Other', type: 'K', m: 0.7, r: 0.7, temp: 4500, lum: 0.25 });
  /* Most hour-long buckets are empty on a quiet star, so count only the
   * ones where something happened on either. */
  var diff = 0, busy = 0;
  for (var j = 0; j < 600; j++) {
    var ja = JSON.stringify(St.bigBucket(St.profile(a), j)), jc = JSON.stringify(St.bigBucket(St.profile(c), j));
    if (ja === '[]' && jc === '[]') continue;
    busy++; if (ja !== jc) diff++;
  }
  check('another star has its own', busy > 5 && diff === busy, diff + ' of ' + busy + ' busy buckets differ');
  var sys = { stars: [a] };
  var pos = { x: 0.5 * AU, y: 0, z: 0 };
  var e1 = St.exposureAt(sys, pos, 3e6), e2 = St.exposureAt({ stars: [b] }, pos, 3e6);
  check('exposure at a place and time is a pure function', e1.uv === e2.uv && e1.storm === e2.storm && e1.hard === e2.hard);
  /* Nothing is written onto the body: the universe pin and every save see
   * exactly the star objects they did before. */
  check('and nothing is written onto the star', Object.keys(a).sort().join() === Object.keys(b).sort().join() &&
        Object.keys(a).indexOf('profile') < 0);
})();

section('--- 3. the snaps ---');
(function () {
  var s = star({ name: 'Busy', type: 'M', m: 0.3, r: 0.3, temp: 3300, lum: 0.012 });
  var p = St.profile(s);
  var snapped = 0, sym = 0, loops = 0, big = 0, cmes = 0, sample = null, sampleT = 0;
  for (var i = 0; i < 200; i++) {
    var t = 5e6 + i * 977;
    var L = St.loopsAt(p, t);
    loops += L.length;
    L.forEach(function (l) {
      if (t >= l.tSnap) snapped++;
      if (l.triggered) sym++;
      if (!sample && t < l.tSnap && t > l.t0 + 0.3 * l.life) { sample = l; sampleT = t; }
    });
  }
  for (var k = 0; k < 400; k++) St.bigBucket(p, k).forEach(function (ev) { big++; if (ev.cme) cmes++; });
  check('an active dwarf is crowded with loops', loops / 200 > 3, (loops / 200).toFixed(1) + ' at a time');
  check('loops snap', snapped > 0, snapped + ' seen snapped');
  check('and snap each other (sympathetic cascades)', sym > 0, sym + ' set off by a neighbour');
  check('big snaps happen every day or so on an active star', big / (400 * St.BIG_S / DAY) > 1,
        (big / (400 * St.BIG_S / DAY)).toFixed(1) + ' a day');
  check('and some raise storms', cmes > 0 && cmes < big, cmes + ' of ' + big + ' escape');
  /* By activity, not by name: which branch a star's spin lands on is a
   * hash of the star, so compare a saturated profile against the Sun's. */
  var q = St.profile(SUN), hot = p.activity > q.activity ? p : q, cool = hot === p ? q : p;
  check('a less active star snaps less, and erupts less', hot.activity > cool.activity &&
        cool.snapP < hot.snapP && cool.bigPerDay < hot.bigPerDay,
        'a ' + cool.activity.toFixed(2) + ' vs ' + hot.activity.toFixed(2));
  check('a whole loop was caught before its snap', !!sample);
  if (sample) {
    var sh = St.loopShape(p, sample, sampleT, 9);
    var pts = sh.pts;
    check('a loop is a polyline that leaves the surface and comes back to it',
          pts.length === 9 && Math.abs(len(pts[0]) - 1) < 0.05 && Math.abs(len(pts[8]) - 1) < 0.05 && len(pts[4]) > 1.01,
          'feet ' + len(pts[0]).toFixed(3) + ' / ' + len(pts[8]).toFixed(3) + ', apex ' + len(pts[4]).toFixed(3));
  }
  var vis = St.visibleLoops(p, 5e6, 8, 13);
  check('the renderer gets at most what it asked for', vis.length <= 8 && (!vis.length || vis[0].pts.length === 13));
  function len(v) { return Math.sqrt(v.x * v.x + v.y * v.y + v.z * v.z); }
})();

section('--- 4. exposure: distance, light, storms ---');
(function () {
  var s = SUN, sys = { stars: [s] };
  var e1 = St.exposureAt(sys, { x: AU, y: 0, z: 0 }, 1e6, { noEvents: true });
  var e2 = St.exposureAt(sys, { x: 2 * AU, y: 0, z: 0 }, 1e6, { noEvents: true });
  check('the steady light falls as 1/r^2', Math.abs(e1.glare / e2.glare - 4) < 0.05, (e1.glare / e2.glare).toFixed(3));
  check('1 AU from the Sun is background, not a hazard', e1.uv < 0.001 && e1.hard < 1e-4,
        'uv ' + e1.uv.toExponential(2) + ' Sv/h');

  /* A storm: find one aimed at a point, and check its flare came first. */
  var m = star({ name: 'Stormy', type: 'M', m: 0.4, r: 0.42, temp: 3500, lum: 0.03 });
  var p = St.profile(m), found = null;
  for (var k = 100; k < 4000 && !found; k++) {
    var bb = St.bigBucket(p, k);
    for (var j = 0; j < bb.length; j++) if (bb[j].cme && bb[j].e > p.e0 * 3) { found = bb[j]; break; }
  }
  check('an active star throws a sizeable storm within a few months', !!found);
  if (found) {
    var rAU = 0.15, at = { x: found.dir.x * rAU * AU, y: found.dir.y * rAU * AU, z: found.dir.z * rAU * AU };
    var ssys = { stars: [m] };
    var light = rAU * AU / St.C_KMS;
    var flight = (rAU * AU - m.radius) / found.speed;
    var before = St.exposureAt(ssys, at, found.t + light * 0.5);
    var flash = St.exposureAt(ssys, at, found.t + light + 1);
    var hit = St.exposureAt(ssys, at, found.t + flight + 60);
    check('nothing of it has arrived before its light', !before.storms.some(function (x) { return x.id === found.id; }));
    check('its light brings the flare and a warning of the storm',
          flash.flare > 0 && flash.coming.some(function (c) { return c.id === found.id && c.eta > 0; }));
    var mine = hit.storms.filter(function (x) { return x.id === found.id; })[0];
    check('then the storm itself, on its axis', !!mine && mine.flux > 0, mine ? mine.flux.toFixed(3) + ' P' : 'none');
    var away = { x: -at.x, y: -at.y, z: -at.z };
    var miss = St.exposureAt(ssys, away, found.t + flight + 60);
    check('and nothing on the far side of the star', !miss.storms.some(function (x) { return x.id === found.id; }));

    /* The canopy flashes by the flare's light HERE (Astra, 2026-12-20:
     * "cockpit glare was still too high"): the first cut flashed by the
     * flare's share alone, the same white flash at any distance. */
    var far = { x: at.x * 10, y: at.y * 10, z: at.z * 10 };
    var flashFar = St.exposureAt(ssys, far, found.t + light * 10 + 1);
    check('the flare is called wherever you are', flashFar.flare > 0.5 * flash.flare,
          flash.flare.toFixed(3) + ' near, ' + flashFar.flare.toFixed(3) + ' 10x further');
    var ratio = flash.flareGlare / flashFar.flareGlare;
    check('but its light on the glass falls as 1/r^2', ratio > 50 && ratio < 200, ratio.toFixed(0) + 'x');
    check('and at most doubles the star\'s own blue light', flash.flareGlare <= flash.glare * 1.0001,
          flash.flareGlare.toFixed(3) + ' over ' + flash.glare.toFixed(3));
  }

  /* What the glass does with it (Stellar.canopyGlare): the numbers are
   * measured in its comment; these hold the shape. */
  var cgHz = St.canopyGlare(0.3, 0.3, 0.3, false);
  check('at a habitable zone: no haze, half the canopy bloom, a faint flicker for a big flare',
        cgHz.veil === 0 && Math.abs(cgHz.bloom - 0.5) < 1e-9 && cgHz.flash > 0.01 && cgHz.flash < 0.06,
        JSON.stringify(cgHz));
  var cgOut = St.canopyGlare(0.02, 0.02, 0.02, false);
  check('at the outer moons: nothing, not even a flare', cgOut.veil === 0 && cgOut.flash < 0.01 && cgOut.bloom <= 0.25);
  var cgIn = St.canopyGlare(3, 3, 3, false);
  check('near the inner world: a haze, never a wall', cgIn.veil > 0.2 && cgIn.veil <= St.GLARE_VEIL_MAX && cgIn.flash <= 0.3,
        JSON.stringify(cgIn));
  check('and however close you go, the haze stops at its cap', St.canopyGlare(50, 50, 50, false).veil === St.GLARE_VEIL_MAX);
  check('the photochromic layer darkens by the raw light, only when fitted',
        St.canopyGlare(0.3, 0, 3, true).dark > 0.2 && St.canopyGlare(0.3, 0, 3, false).dark === 0);

  var mag = star({ exotic: 'mag', type: 'NS', m: 1.5, r: 12 / R_SUN, temp: 5e6, lum: 167, name: 'Spark' });
  var em = St.exposureAt({ stars: [mag] }, { x: 1 * AU, y: 0, z: 0 }, 1e6, { noEvents: true });
  check('a magnetar\'s hard glow is lethal at 1 AU in hours', em.hard * 6 > St.PILOT_LETHAL_SV, em.hard.toFixed(0) + ' Sv/h');
  /* Its remnant belt sits 6-12 sqrt(L) AU out (rings.js) and a jump comes
   * out at MAG_ARRIVE_REL sqrt(L), the middle of it. */
  var beltAU = St.MAG_ARRIVE_REL * Math.sqrt(167);
  var em2 = St.exposureAt({ stars: [mag] }, { x: beltAU * AU, y: 0, z: 0 }, 1e6, { noEvents: true });
  check('and a working hazard, not a wall, out at its belt', em2.hard < 0.1 && em2.hard > 0.01,
        em2.hard.toFixed(3) + ' Sv/h at ' + beltAU.toFixed(0) + ' AU');
  var em6 = St.exposureAt({ stars: [mag] }, { x: 6 * Math.sqrt(167) * AU, y: 0, z: 0 }, 1e6, { noEvents: true });
  check('the same at any magnetar: 0.05 Sv/h at the belt\'s inner edge', Math.abs(em6.hard - 0.05) < 0.005, em6.hard.toFixed(3));
})();

section('--- 5. the filters ---');
(function () {
  var ex = { glare: 1, uv: 1, hard: 1, storm: 0 };
  var none = St.behindFilters({ filters: {} }, ex);
  var uv = St.behindFilters({ filters: { uvbc: true } }, ex);
  var both = St.behindFilters({ filters: { uvbc: true, blue: true } }, ex);
  var hard = St.behindFilters({ filters: { hard: true } }, ex);
  check('no filter, everything through', none.uv === 1 && none.glare === 1 && none.hard === 1 && none.stormMul === 1);
  check('the UV-C/B coat takes 99% of the UV', Math.abs(uv.uv - 0.01) < 1e-9);
  check('and is clear glass to the eye', uv.glare === 1);
  check('photochromic takes the glare as well', both.glare < 0.1 && both.uv < 0.02);
  check('the laminate takes 85% of the hard', Math.abs(hard.hard - 0.15) < 1e-9);
  check('and some of a storm\'s secondaries, not all', hard.stormMul > 0.5 && hard.stormMul < 1);
  check('the laminate does nothing for the UV', hard.uv === 1);

  var C = global.Combat, M = C.MODULES || C.EQUIPMENT;
  ['uvcoat', 'photochromic', 'hardlaminate'].forEach(function (id) {
    var it = (C.EQUIPMENT || M)[id];
    check(id + ' is on sale', !!it && it.kind === 'filter' && it.price > 0);
  });
  var sh = { hullId: 'talon', cargo: {}, credits: 99999, fittings: [] };
  C.initShip(sh); global.Sim.refreshShip(sh);
  var f1 = C.canFit(sh, 'photochromic');
  check('the photochromic canopy fits a utility slot', f1.ok, f1.why);
  if (f1.ok) {
    sh.fit[f1.key] = 'photochromic'; C.syncLegacy(sh);
    check('and gives the ship both UV filters', sh.filters.uvbc && sh.filters.blue && !sh.filters.hard);
    var f2 = C.canFit(sh, 'uvcoat');
    check('a second canopy treatment is refused, with a reason', !f2.ok && /fitted/.test(f2.why), f2.why);
  }
  var f3 = C.canFit(sh, 'hardlaminate');
  check('the laminate goes in an internal slot, or says why not', f3.ok || (typeof f3.why === 'string' && f3.why.length > 3), f3.why);
  if (f3.ok) {
    sh.fit[f3.key] = 'hardlaminate'; C.syncLegacy(sh);
    check('and adds the hard filter to the union', sh.filters.hard && sh.filters.uvbc);
  }
})();

section('--- 6. a storm and a shield ---');
(function () {
  function ship(hp) { return { shield: true, shieldHp: hp, shieldMax: 40, dose: 0, crew: [], filters: {} }; }
  var a = ship(40), b = { shield: false, shieldHp: 0, dose: 0, crew: [], filters: {} };
  var ex = { glare: 0, uv: 0, hard: 0, storm: 2 };
  var ra = St.applyDose(a, ex, 1, function () { return 0.99; });
  var rb = St.applyDose(b, ex, 1, function () { return 0.99; });
  check('a shield takes most of a storm', ra.stormIn < 0.5 * rb.stormIn, ra.stormIn.toFixed(2) + ' P of 2 in');
  check('but a fifth always gets through', Math.abs(ra.stormIn - 2 * St.SHIELD_LEAK) < 1e-6);
  check('and holding it drains the shield', a.shieldHp < 40, a.shieldHp.toFixed(2));
  var c = ship(0.1);
  var rc = St.applyDose(c, { storm: 20, uv: 0, hard: 0, glare: 0 }, 1, function () { return 0.99; });
  check('a big storm outlasts the shield, and what it cannot pay for gets in', rc.stormIn > 0.8 * 20 && c.shieldHp <= 1e-9,
        rc.stormIn.toFixed(1) + ' P of 20');
})();

section('--- 7. the dose ---');
(function () {
  var s = { shield: false, dose: 0, crew: [{ name: 'A', dose: 0 }], passengers: 0, filters: {} };
  St.applyDose(s, { glare: 0, uv: 0.5, hard: 0.5, storm: 0 }, 3600, function () { return 0.99; });
  check('an hour at 1 Sv/h is a sievert', Math.abs(s.dose - 1) < 0.01, s.dose.toFixed(3));
  check('the crew, mostly not behind glass, take less of the UV', s.crew[0].dose < s.dose && s.crew[0].dose > 0.5);
  var before = s.dose;
  St.applyDose(s, null, St.DOSE_HALF_LIFE, Math.random);
  check('it heals with a fortnight\'s half-life', Math.abs(s.dose - before / 2) < 0.01, s.dose.toFixed(3));
  var d = { docked: true, dose: 0, crew: [], filters: {} };
  St.applyDose(d, { glare: 9, uv: 9, hard: 9, storm: 9 }, 3600, Math.random);
  check('docked, the port\'s mass is in the way', d.dose === 0);
  check('and the HUD reads nothing', St.ratesFor(d, { uv: 9, hard: 9, storm: 9, glare: 9 }).pilotRate === 0);
  var w = { shield: false, dose: 0.2, crew: [], filters: {} };
  var r = St.applyDose(w, { glare: 0, uv: 0, hard: 0.2, storm: 0 }, 3600, Math.random);
  check('crossing a threshold is reported once', r.crossed === 0.25);
  var k = { shield: false, dose: 7.9, crew: [{ name: 'B', dose: 4.4 }], filters: {} };
  var rk = St.applyDose(k, { glare: 0, uv: 0, hard: 0.5, storm: 0 }, 3600, Math.random);
  check('past the crew\'s limit, they die', rk.deaths.length === 1 && k.crew.length === 0);
  check('past the pilot\'s, it is lethal', rk.lethal);
  /* SEEDED DICE, AND MORE THAN ONE DAY OF THEM (2026-12-21). This was one
   * day drawn from Math.random, and one day in 28 every passenger is dead
   * by its end (7,049 of 200,000 such days), so the file went red by
   * chance 3.5% of the time - as it did in a run that had nothing to do
   * with stars. The game's dice stay live; the test's are a fixed stream,
   * and the claim is made of 200 days: somebody dies every day, nearly
   * every day leaves somebody alive, and no single hour takes most of
   * them. Measured on five seeds before the numbers were chosen: 200 of
   * 200 days with a death, 188 to 194 with survivors, 3 the most in an
   * hour. */
  var dice = new global.RNG('stellar-test-pax'), roll = function () { return dice.next(); };
  var DAYS = 200, deathDays = 0, leftDays = 0, worstHour = 0, lostAll = 0;
  for (var day = 0; day < DAYS; day++) {
    var px = { shield: false, dose: 0, crew: [], passengers: 20, paxDose: 5, filters: {} };
    var lost = 0;
    for (var i = 0; i < 24; i++) {
      var hr = St.applyDose(px, { glare: 0, uv: 0, hard: 0.01, storm: 0 }, 3600, roll).paxLost;
      lost += hr; worstHour = Math.max(worstHour, hr);
    }
    if (lost > 0) deathDays++;
    if (px.passengers > 0) leftDays++;
    lostAll += lost;
  }
  check('passengers past their limit die over hours, not all at once',
        deathDays === DAYS && leftDays >= DAYS * 0.9 && worstHour < 10,
        (lostAll / DAYS).toFixed(1) + ' of 20 in a day on average, ' + leftDays + '/' + DAYS +
        ' days leave survivors, ' + worstHour + ' the most in one hour');
})();

section('--- 8. the calibration (doctrine 6) ---');
(function () {
  /* The full distribution is tools/measure-stellar.cjs's (30 seeds, 30
   * days a star). This holds the lines that matter, on samples small
   * enough to run every time:
   *   - no ordinary star's steady light is lethal to live in;
   *   - the typical habitable zone, storms and all, stays under the
   *     second warning with a shield up;
   *   - the worst storm a habitable zone sees is dangerous through a
   *     shield, and not certain death, and it is called well ahead;
   *   - a magnetar's belt kills unfiltered and is workable filtered.
   * A ten-day window is not a distribution - one capped storm in it
   * reads as a lifetime's dose - so the storm line is judged on the
   * storm itself, not on an average that happens to contain it. */
  var EQ = St.DOSE_HALF_LIFE / Math.LN2 / 3600;
  var worstSteady = 0, eqs = [], n = 0;
  for (var si = 0; si < 6; si++) {
    var g = Galaxy.build('stellar-cal' + si, { noExotics: true });
    for (var j = 0; j < 5; j++) {
      var st = g.stars[Math.floor((j + 0.5) * g.stars.length / 5)];
      var pre = Gen.starPreview(st.seed);
      var body = { id: 'b0', kind: 'star', name: pre.name, type: pre.cls, mass: pre.mass,
                   radius: pre.radius, temp: pre.temp, luminosity: pre.luminosity };
      var at = { x: Math.sqrt(pre.luminosity) * AU, y: 0, z: 0 };
      var steady = St.exposureAt({ stars: [body] }, at, 3e7, { noEvents: true });
      worstSteady = Math.max(worstSteady, (steady.uv + steady.hard) * EQ);
      var sum = 0, steps = 240;
      for (var i = 0; i < steps; i++) {
        var ex = St.exposureAt({ stars: [body] }, at, 3e7 + i * 3600 + (i * 7919 % 1800));
        sum += ex.uv + ex.hard + ex.storm * St.P_SV_H * St.SHIELD_LEAK;
      }
      eqs.push(sum / steps * EQ);
      n++;
    }
  }
  eqs.sort(function (x, y) { return x - y; });
  check('no ordinary star\'s steady light is lethal to live in (' + n + ' sampled)', worstSteady < St.PILOT_LETHAL_SV,
        'worst ' + worstSteady.toFixed(2) + ' Sv');
  check('the typical habitable zone stays under the second warning', eqs[n >> 1] < St.PILOT_WARN_SV[1],
        'median ' + eqs[n >> 1].toFixed(3) + ' Sv');

  /* The worst storm: a capped eruption from a young, saturated G star,
   * on its axis, at the habitable zone, through a shield regenerating at
   * 1.2 a second (what it can pay for: 3 P held). */
  var young = { id: 'b0', kind: 'star', name: 'Syynxor', type: 'G', mass: 1.05 * M_SUN, radius: 1.05 * R_SUN,
                temp: 5900, luminosity: 1.25 };
  var yp = St.profile(young), cap = null;
  for (var k = 0; k < 20000 && !cap; k++) {
    St.bigBucket(yp, k).forEach(function (ev) { if (!cap && ev.cme && ev.e / yp.e0 > 200) cap = ev; });
  }
  check('a saturated G star throws a capped storm', !!cap && yp.activity > 0.8, 'activity ' + yp.activity.toFixed(2));
  if (cap) {
    var dAU = Math.sqrt(young.luminosity), on = { x: cap.dir.x * dAU * AU, y: cap.dir.y * dAU * AU, z: cap.dir.z * dAU * AU };
    var warnH = (dAU * AU / cap.speed - dAU * AU / St.C_KMS) / 3600;
    var t0 = cap.t + dAU * AU / cap.speed * 0.9, shSv = 0, peak = 0;
    for (var m = 0; m < 1200; m++) {
      var e = St.exposureAt({ stars: [young] }, on, t0 + m * 300);
      var P = 0; e.storms.forEach(function (s) { if (s.id === cap.id) P += s.flux; });
      peak = Math.max(peak, P);
      shSv += (St.SHIELD_LEAK * P + Math.max(0, (1 - St.SHIELD_LEAK) * P - 3)) * St.P_SV_H * 300 / 3600;
    }
    check('it is dangerous even through a shield', shSv > 1, shSv.toFixed(2) + ' Sv, peak ' + peak.toFixed(1) + ' P');
    check('and not certain death for the pilot', shSv < St.PILOT_LETHAL_SV);
    check('and its light calls it hours ahead', warnH > 6, warnH.toFixed(1) + ' h');
  }

  var magPre = null;
  var g2 = Galaxy.build('stellar-cal0');
  g2.stars.some(function (s) { if (s.exotic === 'mag') { magPre = Gen.starPreview(s.seed); return true; } });
  check('the frontier has a magnetar', !!magPre);
  if (magPre) {
    var mb = { id: 'b0', kind: 'star', name: magPre.name, type: magPre.cls, mass: magPre.mass, radius: magPre.radius,
               temp: magPre.temp, luminosity: magPre.luminosity, exotic: 'mag' };
    var beltAt = St.MAG_ARRIVE_REL * Math.sqrt(magPre.luminosity);   // mid-belt, where a jump drops you
    var em = St.exposureAt({ stars: [mb] }, { x: beltAt * AU, y: 0, z: 0 }, 3e7, { noEvents: true });
    check('living at its belt unfiltered would kill you', em.hard * EQ > St.PILOT_LETHAL_SV, (em.hard * EQ).toFixed(1) + ' Sv');
    check('and a laminate makes a working visit possible', em.hard * 0.15 * 24 < 0.5, (em.hard * 0.15 * 24).toFixed(2) + ' Sv/day');
  }
})();

section('--- 9. the dose survives a save ---');
(function () {
  var gal = Galaxy.build('kawartha');
  var here = gal.stars[0];
  var sys = Gen.generateSystem(here.seed, Galaxy.systemOpts(gal, here));
  function newShip() {
    var sh = { hullId: 'talon', cargo: {}, credits: 5000, fittings: [] };
    global.Combat.initShip(sh); global.Sim.refreshShip(sh);
    sh.pos = { x: 0, y: 0, z: 0 }; sh.vel = { x: 0, y: 0, z: 0 };
    sh.fwd = { x: 0, y: 1, z: 0 }; sh.up = { x: 0, y: 0, z: 1 }; sh.right = { x: 1, y: 0, z: 0 };
    return sh;
  }
  function career() {
    return { seed: 'kawartha', t: 1000, here: here, sys: sys, galaxy: gal, ship: newShip(), visited: {},
             charted: {}, standing: {}, surveys: {}, missions: [] };
  }
  var G = career();
  G.ship.dose = 1.75; G.ship.paxDose = 0.4;
  G.ship.crew = [{ name: 'C', dose: 2.2 }];
  var snap = JSON.parse(JSON.stringify(Save.snapshot(G)));
  var G2 = career();
  Save.restore(G2, snap, {});
  check('the pilot\'s dose comes back', Math.abs((G2.ship.dose || 0) - 1.75) < 1e-9, String(G2.ship.dose));
  check('the passengers\' too', Math.abs((G2.ship.paxDose || 0) - 0.4) < 1e-9);
  check('and each crew member\'s rides on their record', G2.ship.crew && G2.ship.crew[0] && G2.ship.crew[0].dose === 2.2);
  var old = JSON.parse(JSON.stringify(snap));
  delete old.ship.dose; delete old.ship.paxDose;
  var G3 = career();
  Save.restore(G3, old, {});
  check('a save from before the stars reads as no dose', G3.ship.dose === 0 && G3.ship.paxDose === 0);
  check('and the save version was not bumped (doctrine 4)', snap.v === Save.VERSION);
})();

console.log('\nstellar: ' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
