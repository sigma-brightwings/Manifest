/* starviewer.test.js - the star view, inside the game (2026-12-24).
 *
 *     node test/starviewer.test.js
 *
 * Astra: the star view opens from the galaxy map inside the game, and
 * "based on what you have installed on your ship, you can tell how
 * magnetically active it is, if it's going to irradiate your crew to
 * death, how much it flares", with the system's political, social and
 * technological status, and an unexplored system nobody has seen "treated
 * as a high value survey target". And it is not a page over the game: that
 * froze it.
 *
 *   1. what each fit can read: scanner grades, the magnetometer;
 *   2. which filters each fit can draw the star in;
 *   3. what it would do to a crew, behind the filters you have;
 *   4. who lives there: visited systems say, unvisited ones do not;
 *   5. survey targets: nobody's flag, no beacon, not on a sheet you hold;
 *   6. it is drawn by the game, not by a page over it;
 *   7. the window and the readings fit the screen, wide or narrow.
 */
global.window = global.window || global;
['vec3', 'rng', 'kepler', 'economy', 'generate', 'sim', 'stellar', 'survey', 'starsurface', 'charts'].forEach(function (m) {
  require('../src/' + m + '.js');
});
var Gen = global.Gen;
var Galaxy = require('../src/galaxy.js');
var SV = require('../src/starviewer.js');
var fs = require('fs'), path = require('path');
var ROOT = path.join(__dirname, '..');

var pass = 0, fail = 0;
function check(n, c, d) {
  if (c) { pass++; console.log('  ok   ' + n + (d ? '   ' + d : '')); }
  else { fail++; console.log('  FAIL  ' + n + (d ? '   ' + d : '')); }
}
function section(s) { console.log('\n' + s); }

/* A ship's fit, read the way the game reads it (Combat.scanLevel and
 * magLevel go through the slots; here the fit is the answer). */
global.Combat = {
  scanLevel: function (s) { return s.scan || 0; },
  magLevel: function (s) { return s.mag || 0; },
  violenceLabel: function (v) { return v < 30 ? 'calm' : 'rough'; },
  corruptionLabel: function (c) { return c < 30 ? 'clean' : 'bent'; }
};

var gal = Galaxy.build('manifest');
var cache = {};
function sysOf(st) { return cache[st.id] || (cache[st.id] = Gen.generateSystem(st.seed, Galaxy.systemOpts(gal, st))); }
function G(opts) {
  opts = opts || {};
  return { galaxy: gal, here: gal.stars[0], visited: opts.visited || {}, charted: opts.charted || {}, t: 1e7 };
}
function read(st, ship, g) {
  var sys = sysOf(st);
  return SV.reading({ G: g || G(), star: st, sys: sys, body: SV.starsOf(sys)[0], ship: ship });
}
function sec(r, title) { return r.sections.filter(function (s) { return s.title === title; })[0]; }
function row(s, label) { var x = s && s.rows.filter(function (r) { return r[0] === label; })[0]; return x ? x[1] : null; }

var gStar = gal.stars.filter(function (s) { return s.cls === 'G' && !s.exotic; })[0];
var mStar = gal.stars.filter(function (s) { return s.cls === 'M' && !s.exotic; })[0];
var magStar = gal.stars.filter(function (s) { return s.exotic === 'mag'; })[0];
var apStar = gal.stars.filter(function (s) { return s.variant === 'Ap'; })[0];

section('--- 1. what each fit can read ---');
var bare = read(mStar, {});
check('light alone reads the star: class, light, size, metals', !sec(bare, 'THE STAR').lock &&
      row(sec(bare, 'THE STAR'), 'type') && row(sec(bare, 'THE STAR'), 'light') && /Fe\/H/.test(row(sec(bare, 'THE STAR'), 'metals') || ''));
check('with no scanner, activity is locked and says what reads it', /scanner/.test(sec(bare, 'ACTIVITY').lock || '') && !sec(bare, 'ACTIVITY').rows.length);
check('and so is the crew\'s dose', /scanner/.test(sec(bare, 'CREW RADIATION').lock || ''));
check('with no magnetometer, the field is locked', /magnetometer/.test(sec(bare, 'MAGNETIC FIELD').lock || ''));
var s1 = read(mStar, { scan: 1 }), s2 = read(mStar, { scan: 2 }), s3 = read(mStar, { scan: 3, mag: 1 });
check('a grade 1 scanner gives the activity in words, and how often it flares', row(sec(s1, 'ACTIVITY'), 'activity') && row(sec(s1, 'ACTIVITY'), 'big flares'));
check('but not the numbers, and says what does', !row(sec(s1, 'ACTIVITY'), 'spin') && /grade 2/.test(sec(s1, 'ACTIVITY').more || ''));
check('grade 2 gives spin, spots and storms', row(sec(s2, 'ACTIVITY'), 'spin') && row(sec(s2, 'ACTIVITY'), 'storms') !== null);
check('grade 3 adds its X-rays', !row(sec(s2, 'ACTIVITY'), 'X-rays') && /10\^/.test(row(sec(s3, 'ACTIVITY'), 'X-rays') || ''));
check('a magnetometer reads the field of a convective star in its spots', /kG in its spots/.test(row(sec(s3, 'MAGNETIC FIELD'), 'field') || ''));
if (apStar) check('and an Ap star\'s fossil field and its tilt', /fossil/.test(row(sec(read(apStar, { mag: 1 }), 'MAGNETIC FIELD'), 'field') || '') &&
                  /off its spin/.test(row(sec(read(apStar, { mag: 1 }), 'MAGNETIC FIELD'), 'tilt') || ''));
if (magStar) check('and a magnetar past the quantum limit', /magnetar/.test(row(sec(read(magStar, { mag: 1 }), 'MAGNETIC FIELD'), 'field') || ''));
check('the same star reads the same every time', JSON.stringify(read(mStar, { scan: 3, mag: 1 })) === JSON.stringify(s3));

section('--- 2. which filters each fit can draw it in ---');
function modesFor(ship) { var g = SV.gearOf(ship); return SV.MODES.filter(function (m) { return SV.allowed(m, g); }).map(function (m) { return m.mode; }); }
check('white light needs nothing', JSON.stringify(modesFor({})) === '[0]');
check('a grade 1 scanner adds infrared, H-alpha, H-gamma and calcium K', JSON.stringify(modesFor({ scan: 1 })) === '[0,1,3,7,2]');
check('grade 2 adds Doppler, grade 3 ultraviolet and X-rays', modesFor({ scan: 2 }).indexOf(8) < 0 && modesFor({ scan: 3 }).indexOf(8) >= 0 && modesFor({ scan: 2 }).indexOf(4) >= 0 && modesFor({ scan: 2 }).indexOf(5) < 0 && modesFor({ scan: 3 }).indexOf(5) >= 0);
check('the magnetogram is the magnetometer\'s', modesFor({ mag: 1 }).indexOf(6) >= 0 && modesFor({ scan: 3 }).indexOf(6) < 0);

section('--- 3. what it would do to a crew ---');
var gd = read(gStar, { scan: 2 });
check('a quiet G star is safe to live by at its temperate orbit', /safe/.test(row(sec(gd, 'CREW RADIATION'), 'steady light') || ''), row(sec(gd, 'CREW RADIATION'), 'steady light'));
check('and the page says where that is', /temperate orbit/.test(sec(gd, 'CREW RADIATION').where || ''));
if (magStar) {
  var mg0 = read(magStar, { scan: 2 }), mgH = read(magStar, { scan: 2, filters: { hard: true } });
  check('a magnetar is deadly to a crew', /deadly/.test(row(sec(mg0, 'CREW RADIATION'), 'steady light') || ''), row(sec(mg0, 'CREW RADIATION'), 'steady light'));
  check('and asks for the X/gamma laminate', /X\/gamma/.test(row(sec(mg0, 'CREW RADIATION'), 'filters') || ''));
  check('which, fitted, it no longer asks for', /all it calls for/.test(row(sec(mgH, 'CREW RADIATION'), 'filters') || ''));
  var svh = function (t) { var m = /([\d.e+-]+) (\u00b5|m)?Sv\/h/.exec(t || ''); return m ? +m[1] * (m[2] === 'm' ? 1e-3 : m[2] ? 1e-6 : 1) : NaN; };
  var r0 = svh(row(sec(mg0, 'CREW RADIATION'), 'dose rate')), rH = svh(row(sec(mgH, 'CREW RADIATION'), 'dose rate'));
  check('and the dose behind it is lower', rH < r0, r0 + ' -> ' + rH);
}
check('a grade 1 scanner gives the verdict without the numbers', row(sec(read(gStar, { scan: 1 }), 'CREW RADIATION'), 'steady light') && !row(sec(read(gStar, { scan: 1 }), 'CREW RADIATION'), 'dose rate'));

section('--- 4. who lives there ---');
var peopled = gal.stars.filter(function (s) { return sysOf(s).ports.length > 2 && sysOf(s).government; })[0];
var vis = {}; vis[peopled.id] = true;
var seen = read(peopled, {}, G({ visited: vis })), unseen = read(peopled, {}, G());
check('a visited system gives its government, factions, ports and technology',
      row(sec(seen, 'THE SYSTEM'), 'government') && row(sec(seen, 'THE SYSTEM'), 'ports') && /\d+%/.test(row(sec(seen, 'THE SYSTEM'), 'technology') || ''));
check('and its violence and corruption', row(sec(seen, 'THE SYSTEM'), 'violence') && row(sec(seen, 'THE SYSTEM'), 'corruption'));
check('an unvisited one gives only its flag and its beacons', !row(sec(unseen, 'THE SYSTEM'), 'government') &&
      row(sec(unseen, 'THE SYSTEM'), 'flag') && /heard/.test(row(sec(unseen, 'THE SYSTEM'), 'beacons') || ''));
check('and says why', /unknown until somebody goes/.test(sec(unseen, 'THE SYSTEM').note || ''));

section('--- 5. survey targets ---');
var empty = gal.stars.filter(function (s) { return !gal.factionById[s.factionId] && !sysOf(s).ports.length; })[0];
var tEmpty = read(empty, {});
check('nobody\'s flag and no beacon: a high-value survey target', tEmpty.target && tEmpty.target.level === 'high', tEmpty.target && tEmpty.target.text);
check('priced the way the Cartographers price a sheet', /\d+ cr/.test(tEmpty.target.text));
var v2 = {}; v2[empty.id] = true;
check('not once you have been', !read(empty, {}, G({ visited: v2 })).target);
var ch = {}; ch[empty.id] = true;
check('nor high-value once a sheet of it is in your hands', !(read(empty, {}, G({ charted: ch })).target || {}).level || read(empty, {}, G({ charted: ch })).target.level !== 'high');
check('a peopled system is not one', !(unseen.target && unseen.target.level === 'high'));
var nHigh = 0;
gal.stars.forEach(function (s) { var r = read(s, {}); if (r.target && r.target.level === 'high') nHigh++; });
check('the unclaimed, unbeaconed part of the galaxy, and no more', nHigh > 0 && nHigh < gal.stars.length, nHigh + ' of ' + gal.stars.length);

section('--- 6. drawn by the game, not a page over it ---');
var mainSrc = fs.readFileSync(path.join(ROOT, 'src', 'main.js'), 'utf8');
var glSrc = fs.readFileSync(path.join(ROOT, 'src', 'gl.js'), 'utf8');
var html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
check('no frame of the test page anywhere in the game', mainSrc.indexOf('starview.html#star=') < 0 && mainSrc.indexOf("createElement('iframe')") < 0);
check('V on the galaxy map opens the star view', /key === 'v' && global\.StarViewer[\s\S]{0,160}StarViewer\.open\(/.test(mainSrc));
/* But for the line that says the browser has taken full screen (fullscreen.js), which goes over every page. */
check('the frame loop and the hand-cranked step both draw it, and nothing else, while it is up',
      /StarViewer\.isOpen\(\)\) \{ global\.StarViewer\.frame\(ctx, canvas, pixelScale\(\), dt\); drawFullScreenNote\(\); requestAnimationFrame\(frame\); return; \}/.test(mainSrc) &&
      /G\.step = function \(dt\) \{[\s\S]{0,200}StarViewer\.frame\(/.test(mainSrc));
check('it has the keyboard while it is up', /StarViewer\.isOpen\(\)\) \{[\s\S]{0,200}StarViewer\.key\(e\)/.test(mainSrc));
check('the filter goes back to white light every frame', /GL\.begin = function \(bg\) \{\s*ssMode = 0;/.test(glSrc) && glSrc.indexOf('gl.uniform1i(u.uMode, ssMode)') > 0);
check('index.html loads it after gl.js and before main.js', html.indexOf('src/starviewer.js') > html.indexOf('src/gl.js') && html.indexOf('src/starviewer.js') < html.indexOf('src/main.js'));
var scr = fs.readFileSync(path.join(ROOT, 'src', 'screens.js'), 'utf8');
check('the chart has a View star button for a touch screen', /'VIEW STAR  V', function \(\) \{ global\.StarViewer\.open\(/.test(scr));

section('--- 7. it fits the screen ---');
[[1920, 1080], [1280, 720], [1024, 768], [412, 915], [360, 640]].forEach(function (wh) {
  var L = SV.layoutFor(wh[0], wh[1]), w = L.win;
  check(wh[0] + 'x' + wh[1] + ': the window is on screen and the readings beside or under it',
        w.x >= 0 && w.y >= 0 && w.x + w.s <= wh[0] && w.y + w.s <= wh[1] && L.txt.w > 120 &&
        (L.wide ? L.txt.x >= w.x + w.s : L.txt.y >= w.y + w.s), (L.wide ? 'wide' : 'narrow') + ', window ' + Math.round(w.s));
});

console.log('\n' + pass + ' passed, ' + fail + ' failed');
if (fail) process.exit(1);
