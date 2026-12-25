/* starsurface.test.js -- a star up close: winding, flares, and the glue (1.8.2).
 *
 *     node test/starsurface.test.js
 *
 * What has to hold:
 *   - the surface model is a pure function of the star and the clock, and
 *     reading it moves nothing the generator made (doctrines 1 and 2);
 *   - it keeps the game's own radius and temperature for every star;
 *   - the winding builds, lets go at a flare and relaxes back to nothing,
 *     with no jump where one cycle hands over to the next;
 *   - flares come in sensible sizes, and "next flare" names one that does
 *     go off;
 *   - every uniform gl.js sets is one the shader declares, so a typo is a
 *     failed test and not a silently black star.
 * The picture itself is not checked here: it has to be looked at (the
 * test page, tools/star-surface.html, renders the same shader).
 */
'use strict';
var fs = require('fs'), path = require('path');
var ROOT = path.join(__dirname, '..');
var Gen = require('../src/generate.js');
var SS = require('../src/starsurface.js');

var pass = 0, fail = 0;
function check(name, ok, info) {
  if (ok) { pass++; console.log('  ok   ' + name); }
  else { fail++; console.log('  FAIL ' + name + (info !== undefined ? '   ' + info : '')); }
}

var SEEDS = ['kawartha', 'beaverton', 'driftwood', 'manifest', 'mirven', 'a1', 'a2', 'a3', 'a4', 'a5',
             'b1', 'b2', 'b3', 'b4', 'b5', 'c1', 'c2', 'c3', 'c4', 'c5'];

console.log('--- the game\'s stars, read and left alone ---');
var built = 0, sameRT = 0, untouched = 0, again = 0, before, after;
function flat(o) { var k = Object.keys(o).sort(), out = {}; k.forEach(function (x) { if (typeof o[x] !== 'object' || o[x] === null) out[x] = o[x]; }); return JSON.stringify(out) + Object.keys(o).length; }
SEEDS.forEach(function (seed) {
  var sys = Gen.generateSystem(seed, { noMultiples: true });
  var star = sys.bodies ? sys.bodies[0] : sys.star;
  if (!star || star.kind !== 'star') return;
  before = flat(star);
  var c = SS.forBody(star);
  if (!c) return;
  built++;
  if (Math.abs(c.D.R - star.radius) < 1e-6 * star.radius && Math.abs(c.D.T - star.temp) < 0.5) sameRT++;
  after = flat(star);
  if (before === after) untouched++;
  var again2 = Gen.generateSystem(seed, { noMultiples: true });
  var star2 = again2.bodies ? again2.bodies[0] : again2.star;
  var c2 = SS.forBody(star2);
  if (c2 && c2.D.ageGyr === c.D.ageGyr && c2.surf[0] === c.surf[0] && c2.loops.length === c.loops.length) again++;
});
check('a surface for every ordinary star sampled', built === SEEDS.length, built + ' of ' + SEEDS.length);
check('each keeps the radius and temperature the generator gave it', sameRT === built, sameRT + ' of ' + built);
check('reading it changes nothing on the star', untouched === built, untouched + ' of ' + built);
check('the same seed, a fresh system: the same surface', again === built, again + ' of ' + built);
check('white dwarfs and pulsars keep their own drawing', SS.forBody({ kind: 'star', exotic: 'wd', mass: 1.2e30 }) === null &&
      SS.forBody({ kind: 'star', exotic: 'ns', mass: 2.8e30 }) === null);

console.log('--- the winding ---');
var sun = SS.forBody({ kind: 'star', name: 'Testsol', mass: 1.98892e30, radius: 696340, temp: 5772, color: '#fff3c4' });
var regs = sun.loops.regions || [];
check('a Sun-like star has active regions to wind', regs.length > 0, regs.length);
var r0 = regs[0], worst = 0, maxS = 0;
if (r0) {
  for (var n = 3; n < 40; n++) {
    var tB = (n - r0.ph) * r0.Tc;                   // a cycle boundary
    var a = SS.regionState(r0, tB - 1), b = SS.regionState(r0, tB + 1);
    worst = Math.max(worst, Math.abs(a.S - b.S));
    for (var k = 0; k < 40; k++) maxS = Math.max(maxS, SS.regionState(r0, tB + k / 40 * r0.Tc).S);
  }
  check('no jump in the shear where one cycle hands over to the next', worst < 0.02, worst.toFixed(4));
  check('and it does build up: radians of shear stored', maxS > 1.4, maxS.toFixed(2));
  var mid = SS.regionState(r0, (10 - r0.ph + 0.5) * r0.Tc), pre = SS.regionState(r0, (10 - r0.ph + 0.85) * r0.Tc);
  check('more wound late in a cycle than halfway', pre.S > mid.S, mid.S.toFixed(2) + ' -> ' + pre.S.toFixed(2));
  check('a Sun-like region lets go every few hours to a few days', r0.Tc > 2 * 3600 && r0.Tc < 5 * 86400, (r0.Tc / 3600).toFixed(1) + ' h');
}

console.log('--- the flares ---');
var counts = { A: 0, B: 0, C: 0, M: 0, X: 0 }, cmes = 0, N = 3000;
for (var i = 0; i < N; i++) {
  var st = SS.regionState(r0, (i - r0.ph + 0.9) * r0.Tc);
  counts[SS.flareClass(st.logF).charAt(0)]++;
  if (st.cme) cmes++;
}
check('most of a quiet star\'s flares are C class or smaller', counts.B + counts.C + counts.A > 0.75 * N, JSON.stringify(counts));
check('M class happens', counts.M > 0.01 * N, counts.M);
check('X class is rare', counts.X < 0.03 * N, counts.X);
check('some flares throw off a CME, most do not', cmes > 0.03 * N && cmes < 0.6 * N, cmes);
check('flare classes are written the way GOES writes them', SS.flareClass(-5.3) === 'C5.0' && SS.flareClass(-4) === 'X1.0' && SS.flareClass(-6.0001) === 'C1.0',
      [SS.flareClass(-5.3), SS.flareClass(-4), SS.flareClass(-6.0001)].join(' '));
var T0 = 1.5e8, nx = SS.nextFlares(sun.loops, T0)[0];
check('"next flare" is in the future', nx && nx.t > T0);
var at = SS.regionState(regs[nx.reg], nx.t + 1);
check('and it does go off then', at.phase === 'flare' && at.F > 0, at.phase);
check('and is the size it said', SS.flareClass(at.logF) === nx.cls, SS.flareClass(at.logF) + ' vs ' + nx.cls);
var fl = SS.flareBuf();
SS.loopTexture(sun.loops, nx.t + 0.2 * at.fd * regs[nx.reg].Tc, null, fl);
check('during it, the ribbons are lit', fl.n > 0 && fl.sum > 0, fl.n);
var quiet = SS.flareBuf(), quietT = nx.t - 0.4 * regs[nx.reg].Tc;
SS.loopTexture(sun.loops, quietT, null, quiet);
var anyOther = SS.nextFlares(sun.loops, quietT).some(function (f) { return f.t < quietT; });
check('between flares the region is dark', !anyOther && quiet.now.filter(function (f) { return f.reg === nx.reg; }).length === 0);
/* THE FLASH (2026-12-21). Astra: "in the current star viewer, there is no
 * 'flash' when a flare occurs. Not even in the X-ray." A flare was ribbons
 * a few pixels wide and nothing else. Now each flaring region carries one
 * point of light for the shader's flareFlash, sized by the flare's class. */
var peakT = nx.t + 0.1 * at.fd * regs[nx.reg].Tc, pk = SS.flareBuf();
SS.loopTexture(sun.loops, peakT, null, pk);
var fAt = [pk.f[0], pk.f[1], pk.f[2]], rc = regs[nx.reg].c;
check('a flaring region carries a flash', pk.fn >= 1 && pk.f[3] > 0, pk.fn + ' ' + pk.f[3]);
check('standing on the star, over the region that flared',
      Math.abs(Math.hypot(fAt[0], fAt[1], fAt[2]) - 1) < 1e-4 && fAt[0] * rc[0] + fAt[1] * rc[1] + fAt[2] * rc[2] > 0.97,
      (fAt[0] * rc[0] + fAt[1] * rc[1] + fAt[2] * rc[2]).toFixed(4));
check('at its peak it is the size its class says', Math.abs(pk.f[3] - SS.flashPeak(at.logF)) < 0.06 * SS.flashPeak(at.logF),
      pk.f[3].toFixed(3) + ' vs ' + SS.flashPeak(at.logF).toFixed(3));
check('one flash a region, however many loops it has', pk.fn <= SS.FLASH_MAX && pk.fn <= regs.length && pk.n >= 2, pk.fn + ' flashes, ' + pk.n + ' kernels');
check('between flares there is none', quiet.fn === 0, quiet.fn);
var late = SS.flareBuf();
SS.loopTexture(sun.loops, nx.t + 0.9 * at.fd * regs[nx.reg].Tc, null, late);
check('it dies away well before the ribbons do', late.fn === 0 || late.f[3] < 0.15 * pk.f[3], late.fn ? (late.f[3] / pk.f[3]).toFixed(3) : 'gone');
check('an X flare flashes ten times a C flare, an M1 is the unit',
      Math.abs(SS.flashPeak(-5) - 1) < 1e-9 && Math.abs(SS.flashPeak(-4) / SS.flashPeak(-6) - 10) < 1e-6 && SS.flashPeak(-1) === 8,
      [SS.flashPeak(-6), SS.flashPeak(-5), SS.flashPeak(-4)].map(function (x) { return x.toFixed(2); }).join(' '));
var m = SS.forBody({ kind: 'star', name: 'Testdwarf', mass: 0.3 * 1.98892e30, radius: 696340 * Math.pow(0.3, 0.8), temp: 3200, color: '#ff7a52' });
var mSun = regs.map(function (r) { return r.Tc; }), mDw = (m.loops.regions || []).map(function (r) { return r.Tc; });
check('an active red dwarf flares more often than the Sun', mDw.length && Math.min.apply(null, mDw) < Math.min.apply(null, mSun),
      mDw.map(function (t) { return (t / 3600).toFixed(1); }).join(',') + ' h vs ' + mSun.map(function (t) { return (t / 3600).toFixed(1); }).join(','));
var a2 = SS.forBody({ kind: 'star', name: 'Testvega', mass: 2.1 * 1.98892e30, radius: 696340 * Math.pow(2.1, 0.8), temp: 9500, color: '#cfe0ff' });
check('an A star, with no convection to wind its field, never flares', !(a2.loops.regions && a2.loops.regions.length));
check('the equator laps the poles on a Sun-like star', SS.diffAlpha(sun.D) > 0.15 && SS.diffAlpha(sun.D) < 0.3, SS.diffAlpha(sun.D).toFixed(3));

console.log('--- the shader and its glue ---');
var src = SS.GLSL_CORE + SS.GLSL_GAME_MAIN;
var gljs = fs.readFileSync(path.join(ROOT, 'src', 'gl.js'), 'utf8');
var list = /var SS_UNI = \[([^\]]*)\]/.exec(gljs);
var names = list ? list[1].match(/'(\w+)'/g).map(function (s) { return s.slice(1, -1); }) : [];
var vert = /var VERT_BODY = \[([\s\S]*?)\]\.join/.exec(gljs);
var missing = names.filter(function (nm) {
  var re = new RegExp('uniform\\s+\\w+\\s+[^;]*\\b' + nm + '\\b');
  return !re.test(src) && !(vert && re.test(vert[1].replace(/'/g, '')));
});
check('gl.js sets ' + names.length + ' uniforms, and the shader declares every one', names.length > 30 && missing.length === 0, missing.join(', '));
check('the game\'s main() is the one main()', (src.match(/void main\(\)/g) || []).length === 1);
check('one #version line, first', src.indexOf('#version 300 es') === 0 && src.lastIndexOf('#version') === 0);
var page = fs.readFileSync(path.join(ROOT, 'src', 'starview.html'), 'utf8');
check('the viewer page runs the same file', page.indexOf('<script src="starsurface.js"></script>') >= 0);
check('the old test page address still leads to it', fs.readFileSync(path.join(ROOT, 'tools', 'star-surface.html'), 'utf8').indexOf('../src/starview.html') >= 0);

/* THE CLOSE-UP ON A REAL STAR (2026-12-18). The galaxy map hands the viewer
 * gameParams(body) for each of a system's stars; the flight view builds its
 * surface from the same numbers. If the two ever drifted apart, the star in
 * the viewer would be a different star from the one out of the window. */
var bodies = [
  { kind: 'star', name: 'Halsey', type: 'G', color: '#fff3c4', mass: 1.98892e30, radius: 696340, temp: 5772, metallicity: -0.2 },
  { kind: 'star', name: 'Ommer', type: 'M', color: '#ffb070', mass: 0.4 * 1.98892e30, radius: 300000, temp: 3400, metallicity: 0.1 },
  { kind: 'star', name: 'Tarrow', type: 'B', color: '#a9c6ff', mass: 4.2 * 1.98892e30, radius: 2.3e6, temp: 16000, exotic: 'B', exoticLabel: 'blue B star', metallicity: 0.05 },
  { kind: 'star', name: 'Corve', type: 'K III', color: '#ff9a5c', mass: 1.4 * 1.98892e30, radius: 1.5e7, temp: 4300, exotic: 'giant', exoticLabel: 'red giant', metallicity: -0.4 },
  { kind: 'star', name: 'Pell', type: 'D', color: '#e4ecff', mass: 0.6 * 1.98892e30, radius: 8770, temp: 16000, exotic: 'wd', exoticLabel: 'white dwarf' },
  { kind: 'star', name: 'Quist', type: 'NS', color: '#d6ecff', mass: 1.5 * 1.98892e30, radius: 12, temp: 400000, exotic: 'ns', exoticLabel: 'neutron star' }
];
var sameAll = true, jsonOk = true;
bodies.forEach(function (b) {
  var p = SS.gameParams(b);
  if (JSON.stringify(JSON.parse(JSON.stringify(p))) !== JSON.stringify(p)) jsonOk = false;
  var c = SS.forBody(b);
  if (!c) return;
  var D = SS.deriveGame(JSON.parse(JSON.stringify(p)));
  var loops = SS.loopsFor(D, p.surface, p.fossil);
  if (JSON.stringify(D) !== JSON.stringify(c.D) || JSON.stringify(p.surface) !== JSON.stringify(c.surf) ||
      JSON.stringify(loops) !== JSON.stringify(c.loops) || p.feh !== c.feh) sameAll = false;
});
check('the viewer is handed exactly the star the flight view draws (age, surface, loops, metals)', sameAll);
check('and it survives the trip through a URL as JSON', jsonOk);
check('a giant keeps its real age past the main sequence, and its generator size', SS.gameParams(bodies[3]).ageFrac === 1.12 && SS.gameParams(bodies[3]).R === 1.5e7);
var pw = SS.gameParams(bodies[4]), pn = SS.gameParams(bodies[5]);
check('remnants are answered for the viewer though forBody still declines them', pw.exotic === 'wd' && pn.exotic === 'ns' && !SS.forBody(bodies[4]) && !SS.forBody(bodies[5]));
check('a neutron star gets a pulsar\'s spin and field, never a magnetar\'s', pn.period >= 0.03 && pn.period <= 8 && pn.nsField.B >= 1e11 && pn.nsField.B < 4.4e13);
/* And a magnetar (stars as engines, exotic 'mag'): declined by forBody like
 * the other remnants, and handed to the viewer as a neutron star with a
 * magnetar's field and spin, so the viewer draws it as one. */
var magB = { kind: 'star', name: 'Vesk', type: 'NS', color: '#c8dcff', mass: 1.4 * 1.98892e30, radius: 12, temp: 4e6, exotic: 'mag', exoticLabel: 'magnetar' };
var pm = SS.gameParams(magB);
check('a magnetar is declined by forBody and handed over with a magnetar\'s field and spin',
      !SS.forBody(magB) && pm.exotic === 'mag' && pm.nsField && pm.nsField.B >= 1e14 && pm.nsField.B <= 1e15 && pm.period >= 2 && pm.period <= 12);
check('and the viewer draws a game magnetar as a neutron star', page.indexOf("p.exotic === 'mag' ? 'ns'") >= 0);
check('the same star every time', JSON.stringify(SS.gameParams(bodies[0])) === JSON.stringify(SS.gameParams(bodies[0])));
check('the viewer reads a real star from its hash and loads it', page.indexOf('[#&]star=') >= 0 && page.indexOf('S.deriveGame(st.real)') >= 0 && page.indexOf('if (GAME) loadGame(') >= 0);
check('and hands Escape back to the game', page.indexOf("starview: 'close'") >= 0);
var mainSrc = fs.readFileSync(path.join(ROOT, 'src', 'main.js'), 'utf8');
/* Off the galaxy map until the game draws it itself (2026-12-24): the page
 * over the game froze it. Nothing in the game may open the page. */
check('the galaxy map does not open the page over the game', !/key === 'v'[\s\S]{0,200}openStarView/.test(mainSrc) && mainSrc.indexOf('starview.html#star=') < 0 && mainSrc.indexOf('openStarView(') < 0);
var scrSrc = fs.readFileSync(path.join(ROOT, 'src', 'screens.js'), 'utf8');
check('and neither key hint offers V', scrSrc.indexOf('V the star up close') < 0 && scrSrc.indexOf('V up close') < 0);
var html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
check('index.html loads it before gl.js', html.indexOf('src/starsurface.js') > 0 && html.indexOf('src/starsurface.js') < html.indexOf('src/gl.js'));

/* The flash is one function, shared: the viewer's main and the game's both
 * call it, and both renderers hand it the flashes. */
check('the shader draws the flash, in X-rays with the telescope\'s cross',
      SS.GLSL_CORE.indexOf('vec3 flareFlash(vec3 ro, vec3 rd, float pixAng)') > 0 && SS.GLSL_CORE.indexOf('uniform vec4 uFlashAt[4]') > 0 &&
      /if \(uMode == 5\) \{[\s\S]{0,400}spike \+=/.test(SS.GLSL_CORE));
check('the game\'s star flashes too, on the disc and off the limb', (SS.GLSL_GAME_MAIN.match(/flareFlash\(ro, rd, pixAng\)/g) || []).length === 2);
check('the viewer adds it last and is handed the flashes', /col \+= flareFlash\(ro, rd, pixAng\);\s*frag = vec4/.test(page) && page.indexOf('gl.uniform4fv(U.uFlashAt, flares.f)') > 0 && page.indexOf("'uFlashAt', 'uFlashN'") > 0);
var glSrc = fs.readFileSync(path.join(ROOT, 'src', 'gl.js'), 'utf8');
check('and so is the game\'s renderer', glSrc.indexOf("'uFlashAt', 'uFlashN'") > 0 && glSrc.indexOf('fAt = ss.fl.f') > 0 && glSrc.indexOf('gl.uniform4fv(u.uFlashAt, fAt)') > 0);

console.log('\n' + pass + ' passed, ' + fail + ' failed');
if (fail) process.exit(1);
