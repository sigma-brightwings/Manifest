/* fieldview.test.js — the star's field, as a pilot is shown it.
 *
 *     node test/fieldview.test.js
 *
 * Astra, 2026-12-21: "we need a way in game for a pilot to view the star's
 * twisting magnetic field lines to know that you are gonna have to brace
 * your ship with higher power to shields, and turn into the wind to
 * minimize course disturbance."
 *
 * stormwind.test.js holds the model: the wind-up, the forecast, the push.
 * This holds the view of it (src/fieldview.js), which is plain data until
 * its two draw functions, so what a pilot is told can be read here word
 * for word - and so can what they are not:
 *
 *  - THE PICTURE is the forecast's regions that can be seen from the ship,
 *    worst first, the same every time, and as old as the light is.
 *  - THE WORDS never say when. A winding region gets its strain, its size,
 *    its odds and what it would do if it went this minute; "ERUPTED" and a
 *    time to arrival appear only once it has gone, and been seen to.
 *  - NO MAGNETOMETER, NO FIGURES: the picture is every pilot's, the
 *    numbers are the instrument's.
 *  - THE ADVICE is this ship's own: what her shield lets in at the power
 *    it is given, and what full power would.
 *  - IT FITS. The first cut of the cockpit page clipped every second line
 *    at the half that mattered; the panel's lines are held to what a
 *    460 px panel takes.
 *  - IT IS WHERE IT SAYS: the scanner's STAR layer (J, or its button, on
 *    no other button at any window width) and the STAR panel page.
 *
 * Suites are blind to layout. That the loops read as loops was looked at
 * in a headless browser, not proved here.
 */
'use strict';
global.window = global.window || global;
['vec3', 'rng', 'kepler', 'economy', 'generate', 'sim'].forEach(function (m) { require('../src/' + m + '.js'); });
require('../src/combat.js');
var SS = require('../src/systems.js');
var St = require('../src/stellar.js');
var FV = require('../src/fieldview.js');
var V = global.V;

var pass = 0, fail = 0;
function check(n, c, d) {
  if (c) { pass++; console.log('  ok   ' + n + (d !== undefined ? '   ' + d : '')); }
  else { fail++; console.log('  FAIL  ' + n + (d !== undefined ? '   ' + d : '')); }
}
function section(s) { console.log('\n' + s); }

var M_SUN = 1.98892e30, R_SUN = 696340, AU = St.AU_KM, DAY = 86400;
function star(o) {
  return { id: o.id || 'b0', kind: 'star', name: o.name || 'Test', type: o.type || 'G',
           mass: (o.m || 1) * M_SUN, radius: (o.r || 1) * R_SUN, temp: o.temp || 5778,
           luminosity: o.lum || 1, exotic: o.exotic, pos: o.pos };
}
/* The active K dwarf stormwind.test.js picks, by the same rule. */
var KD = null;
for (var ni = 0; ni < 40 && !KD; ni++) {
  var cand = star({ name: 'Wind' + ni, type: 'K', m: 0.75, r: 0.74, temp: 4700, lum: 0.22 });
  if (St.profile(cand).bigPerDay > 0.8) KD = cand;
}
var SYS = { stars: [KD], seed: '' };
var HZ = Math.sqrt(KD.luminosity) * AU;
var POS = { x: HZ, y: 0, z: 0 };
var LIGHT = HZ / 299792.458;

/* Every picture over sixty days, a quarter hour apart: enough to meet
 * every phase and every branch of the advice. */
var PICS = [];
for (var t0 = 0; t0 < 60 * DAY; t0 += 900) PICS.push(FV.picture(SYS, POS, t0));
function allText(W) {
  var out = [W.short].concat(W.advice.slice(0, 1));
  W.regions.forEach(function (r) { out.push(r.l1, r.l2, r.s2); });
  return out;
}

section('the picture');
check('no star, no picture', FV.picture({ stars: [] }, POS, 0) === null && FV.picture(null, POS, 0) === null);
var p1 = FV.picture(SYS, POS, 20 * DAY), p2 = FV.picture(SYS, POS, 20 * DAY);
check('the same place and time is the same picture', JSON.stringify(p1.rows) === JSON.stringify(p2.rows));
var fc = St.forecastAt(SYS, POS, 20 * DAY, true)[0];
check('every region is either shown or counted round the back', p1.rows.length + p1.hidden === fc.regions.length,
      p1.rows.length + ' + ' + p1.hidden + ' of ' + fc.regions.length);
var sorted = true, facing = true, labels = true, seen = 0, hid = 0;
PICS.forEach(function (p) {
  seen += p.rows.length; hid += p.hidden;
  p.rows.forEach(function (r, i) {
    if (i && r.threat > p.rows[i - 1].threat) sorted = false;
    if (r.facing < -0.12) facing = false;
    if (r.label !== 'R' + (i + 1)) labels = false;
  });
});
check('worst first, and named R1 down in that order', sorted && labels);
check('nothing drawn is round the far side', facing, seen + ' shown, ' + hid + ' hidden over 60 days');
check('and the far side does hide some', hid > 0 && seen > 0);
check('the light is as old as the distance', Math.abs(p1.light - LIGHT) < 1e-6, p1.light.toFixed(1) + ' s');
var B = p1.basis;
check('north up: the axes are square, and the star\'s pole lies up the page',
      Math.abs(V.dot(B.right, B.up)) < 1e-9 && Math.abs(V.dot(B.up, B.n)) < 1e-9 &&
      V.dot(p1.p.axis || { x: 0, y: 0, z: 1 }, B.up) > 0 && Math.abs(V.dot(p1.p.axis || { x: 0, y: 0, z: 1 }, B.right)) < 1e-9);

section('seen late');
/* One region caught winding, followed over its snap. */
var ev = null;
for (var i = 0; i < PICS.length && !ev; i++) {
  var w = PICS[i].rows.filter(function (r) { return r.phase === 'winding' && r.facing > 0.3 && r.tSnap - i * 900 < 3600 && r.tSnap > i * 900; })[0];
  if (w) ev = w;
}
check('a region is caught within the hour of its snap', !!ev, ev && ev.id);
if (ev) {
  var rowAt = function (t) { return FV.picture(SYS, POS, t).rows.filter(function (r) { return r.id === ev.id; })[0]; };
  var mid = rowAt(ev.tSnap + LIGHT * 0.5), after = rowAt(ev.tSnap + LIGHT + 2);
  check('it has gone, and the ship still sees it winding: the light is on its way', !!mid && mid.phase === 'winding', LIGHT.toFixed(0) + ' s of light');
  check('when the light lands, it is seen to go', !!after && after.phase === 'flare');
  var Wm = FV.words(FV.picture(SYS, POS, ev.tSnap + LIGHT * 0.5), null, 1);
  var rm = Wm.regions.filter(function (r) { return r.id === ev.id; })[0];
  check('and until then nothing on the page says it has', !!rm && !/ERUPTED|storm here in/.test(rm.l1 + rm.l2 + rm.s2), rm && rm.l2);
}

section('the words never say when');
var whenBad = [], goneBad = [], windN = 0, goneN = 0;
PICS.forEach(function (p) {
  var W = FV.words(p, null, 1);
  W.regions.forEach(function (r, i) {
    var row = p.rows[i], txt = r.l1 + ' | ' + r.l2 + ' | ' + r.s2;
    if (r.phase === 'winding') {
      windN++;
      /* Before the snap: no verdict, and the only time on the line is the
       * storm's flight, which is distance and not the schedule. */
      if (/ERUPTED|storm here in|no storm/.test(txt)) whenBad.push(txt);
      if (!/if it went now/.test(r.l2) || !/now:/.test(r.s2)) whenBad.push('no "if it went now": ' + txt);
    } else {
      goneN++;
      if (!/ERUPTED|no storm/.test(r.l2) || /if it went now|erupts \d|always erupts/.test(txt)) goneBad.push(txt);
      if (!row.cme && /ERUPTED/.test(r.l2)) goneBad.push('held down, called erupted: ' + txt);
    }
  });
});
check('a winding region is odds and "if it went now", never a verdict', windN > 100 && !whenBad.length, windN + ' rows' + (whenBad[0] ? '  ' + whenBad[0] : ''));
check('one that has gone is said plainly, and is no longer a forecast', goneN > 5 && !goneBad.length, goneN + ' rows' + (goneBad[0] ? '  ' + goneBad[0] : ''));
/* The only clock on a winding region's line is the storm's flight time,
 * which is distance over speed and says nothing of the schedule. */
function fmtH(x) {
  if (x < 90) return Math.max(1, Math.round(x)) + ' s';
  if (x < 5400) return Math.round(x / 60) + ' min';
  if (x < 172800) return (x / 3600).toFixed(1) + ' h';
  return (x / 86400).toFixed(1) + ' d';
}
var clocks = [], clockN = 0;
PICS.forEach(function (p) {
  var W = FV.words(p, null, 1);
  W.regions.forEach(function (r, i) {
    if (r.phase !== 'winding') return;
    ((r.l1 + ' ' + r.l2 + ' ' + r.s2).match(/\d+(\.\d+)? (s|min|h|d)\b/g) || []).forEach(function (tok) {
      clockN++;
      if (tok !== fmtH(p.rows[i].flight)) clocks.push(tok + ' in: ' + r.l2);
    });
  });
});
check('the only time on a winding line is how long its storm would take to cross', clockN > 50 && !clocks.length, clockN + ' times read' + (clocks[0] ? '  ' + clocks[0] : ''));

section('no magnetometer, no figures');
var figBad = [], figGood = 0, figRows = 0;
PICS.forEach(function (p) {
  var W0 = FV.words(p, null, 0), W1 = FV.words(p, null, 1);
  W0.regions.forEach(function (r) {
    var txt = r.l1 + ' | ' + r.l2 + ' | ' + r.s2;
    /* R1..R5 are names, not figures. And a storm already thrown is called
     * to every ship with its hours (the cockpit's own warning does that),
     * so the hours to arrival stay; its strength does not. */
    var bare = txt.replace(/\bR\d\b/g, '');
    if (r.phase !== 'winding') bare = bare.replace(/storm here in \d+(\.\d+)? (s|min|h|d)/g, '');
    if (/\d/.test(bare)) figBad.push(txt);
  });
  [W0.short, W0.advice[0]].forEach(function (a) { if (/\d/.test(String(a).replace(/\bR\d\b/g, ''))) figBad.push(a); });
  W1.regions.forEach(function (r) {
    if (r.phase !== 'winding') return;
    figRows++;
    if (/^R\d   [MX]\d+(\.\d)?   STRAIN \d+%/.test(r.l1) && /erupts \d+%|always erupts/.test(r.l2)) figGood++;
  });
  if (!W0.note || W1.note) figBad.push('note: ' + W0.note + ' / ' + W1.note);
  if (W0.regions.length !== W1.regions.length) figBad.push('a region withheld');
});
check('without one: every region is listed and not one number is given', !figBad.length, figBad[0]);
check('with one: class, strain to the percent and odds on every winding region', figRows > 100 && figGood === figRows, figGood + ' of ' + figRows);
check('and the page says which you are getting', /No magnetometer/.test(FV.words(p1, null, 0).note));

section('the advice is this ship\'s own');
function ship(shd, o) {
  var s = SS.init({ shield: true, shieldHp: 40, crew: [], dose: 0, passengers: 0 });
  s.pips = { wep: 2, eng: 2, shd: shd, sys: 2 };
  for (var k in (o || {})) s[k] = o[k];
  return s;
}
function brace(s) { return FV.words(p1, s, 1).advice.filter(function (a) { return /^BRACE/.test(a); })[0]; }
var top = SS.PIP_F[SS.PIP_F.length - 1];
var bal = brace(ship(2)), full = brace(ship(4)), low = brace(ship(0));
function pct(s) { var m = /(\d+)% of a storm gets in/.exec(s || ''); return m ? +m[1] : null; }
check('balanced power: a fifth gets in, and it says what full power would do',
      pct(bal) === Math.round(100 * St.SHIELD_LEAK) && bal.indexOf(Math.round(100 * St.SHIELD_LEAK / top) + '% at full power') > 0, bal);
check('full power: less gets in, and it says she is as braced as she gets',
      pct(full) === Math.round(100 * St.SHIELD_LEAK / top) && /as braced as she gets/.test(full), full);
check('starved: more gets in than balanced', pct(low) > pct(bal), low);
check('what it prints is what the dose model takes', pct(full) === Math.round(100 * St.SHIELD_LEAK / St.braceOf(ship(4))));
check('no shield fitted is said as that', /no shield fitted/.test(brace(null)) && /no shield fitted/.test(brace({ shield: null, shieldHp: 0 })));
check('a shield knocked down is said as that', /shield is down/.test(brace(ship(2, { shieldHp: 0 }))), brace(ship(2, { shieldHp: 0 })));
var turn = FV.words(p1, ship(2), 1).advice.filter(function (a) { return /^TURN/.test(a); })[0];
check('and the turn is the model\'s quarter', /quarter/.test(turn || '') && St.SAIL_NOSE === 0.25, turn);
/* The line that names a threat names a real one. */
var adviceBad = [], named = 0;
PICS.forEach(function (p) {
  var W = FV.words(p, ship(2), 1), a = W.advice[0], pk = p.pick;
  if (/^IF R1 ERUPTS/.test(a)) { named++; if (!/^IF R1 GOES/.test(W.short)) adviceBad.push('short: ' + W.short); if (!(pk.phase === 'winding' && pk.inPathNow && pk.danger >= 0.55)) adviceBad.push(a); }
  if (/^A STORM IS COMING/.test(a) && !(pk.phase !== 'winding' && pk.cme && pk.inPath)) adviceBad.push(a);
  if (/Nothing wound up is pointed/.test(a) && p.rows.some(function (r) { return r.phase === 'winding' && r.inPathNow; })) adviceBad.push(a);
});
check('"if R1 erupts" is said only of a wound region pointed at her', named > 10 && !adviceBad.length, named + ' times' + (adviceBad[0] ? '  ' + adviceBad[0] : ''));
var quietStar = { p: { rotDays: 20 }, star: { name: 'Still' }, rows: [], hidden: 0, pick: null, stars: 1, index: 0, quiet: true, rAU: 1, rKm: AU, light: 499, t: 0 };
check('a star that winds nothing says so, and gives no drill', FV.words(quietStar, null, 1).advice.length === 1 && /winds no field/.test(FV.words(quietStar, null, 1).advice[0]));
check('no star at all is one plain line', FV.words(null, null, 1).regions.length === 0 && FV.words(null, null, 1).advice.length === 1);

section('it fits the cockpit panel');
/* A 460 px panel leaves the list about 300 px beside the disc: fifty
 * characters of its 10 px type, and its soft-key strip takes sixty-two. */
var longS2 = '', longShort = '';
PICS.forEach(function (p) {
  [0, 1].forEach(function (lvl) {
    var W = FV.words(p, ship(2), lvl);
    W.regions.slice(0, 2).forEach(function (r) { if ((r.s2 || '').length > longS2.length) longS2 = r.s2; });
    var foot = FV.panelFoot(p, W, null);
    if (foot.length > longShort.length) longShort = foot;
  });
});
check('a region\'s second line is fifty characters or fewer', longS2.length > 0 && longS2.length <= 50, longS2.length + ': ' + longS2);
check('the foot is sixty-two or fewer', longShort.length > 0 && longShort.length <= 62, longShort.length + ': ' + longShort);
var stormFoot = FV.panelFoot(p1, FV.words(p1, null, 1), { P: 19.4, a: 2.4e-5, sail: 1 });
check('in a storm the foot is the storm, and the worst one measured still fits', /^STORM/.test(stormFoot) && stormFoot.length <= 62, stormFoot);

section('the loops');
var loopsOk = true, feet = true, n = 0, twist = { lo: 0, hi: 0, nlo: 0, nhi: 0 };
PICS.forEach(function (p, i) {
  if (i % 12) return;
  p.rows.forEach(function (row) {
    var L = FV.arcade(p, row, 0);
    if (L.length < 3 || L.length > 7) loopsOk = false;
    L.forEach(function (pts) {
      n++;
      if (pts.length !== FV.SEG + 1) loopsOk = false;
      pts.forEach(function (q) { if (!isFinite(q[0] + q[1] + q[2])) loopsOk = false; });
      var a = pts[0], b = pts[pts.length - 1];
      if (Math.abs(Math.hypot(a[0], a[1], a[2]) - 1) > 1e-6 || Math.abs(Math.hypot(b[0], b[1], b[2]) - 1) > 1e-6) feet = false;
      /* How far the loop strays from the straight line between its feet,
       * against its length: the S. */
      if (row.phase === 'winding') {
        var m = pts[Math.round(FV.SEG * 0.25)], s = 0.25;
        var cx = a[0] + (b[0] - a[0]) * s, cy = a[1] + (b[1] - a[1]) * s, cz = a[2] + (b[2] - a[2]) * s;
        var len = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
        /* take the height out: only the sideways part is twist */
        var mm = Math.hypot(m[0], m[1], m[2]), cm = Math.hypot(cx, cy, cz);
        var dev = Math.hypot(m[0] / mm - cx / cm, m[1] / mm - cy / cm, m[2] / mm - cz / cm) / len;
        if (row.strain < 0.25) { twist.lo += dev; twist.nlo++; } else if (row.strain > 0.6) { twist.hi += dev; twist.nhi++; }
      }
    });
  });
});
check('three to seven loops a region, every point a number', loopsOk && n > 200, n + ' loops');
check('every loop stands on the surface at both feet', feet);
check('a wound region\'s loops are bent further off the line between their feet than a slack one\'s',
      twist.nlo > 10 && twist.nhi > 10 && twist.hi / twist.nhi > 1.5 * twist.lo / twist.nlo,
      (twist.lo / twist.nlo).toFixed(3) + ' slack, ' + (twist.hi / twist.nhi).toFixed(3) + ' wound');
check('the colour runs cold to hot with the strain', FV.strainColour(0.05) !== FV.strainColour(0.6) && FV.strainColour(0.6) !== FV.strainColour(1));

/* ---- in the game ------------------------------------------------------------
 * The real main.js, booted with the star model loaded (the shared boot
 * leaves it out, and the modules above are already in the cache). */
var H = require('./headless-boot.js');
var G = H.G;
H.start(); G.tutorial = null;
for (var f = 0; f < 5; f++) H.frame(16);
G.aboard = null; G.walk = null; G.viewMode = 'cockpit'; G.warpIndex = 0; G.panel = 0;
H.frame(16);

section('the scanner\'s STAR layer');
/* The map layers paint into a canvas of their own (sweepkey.test.js). */
global.document.createElement = function () {
  function pixels(w, h) { return { width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }; }
  var c2 = new Proxy({}, {
    get: function (t, k) {
      if (k in t) return t[k];
      if (k === 'createImageData') return pixels;
      if (k === 'getImageData') return function (x, y, w, h) { return pixels(w, h); };
      if (k === 'measureText') return function (str) { return { width: String(str).length * 6.2 }; };
      return function () {};
    },
    set: function (t, k, v) { t[k] = v; return true; }
  });
  return { width: 1, height: 1, style: {}, getContext: function () { return c2; }, addEventListener: function () {} };
};
function texts(re) { return (H.texts || []).filter(function (t) { return re.test(t); }); }
function button(re) { return (G.hotspots || []).filter(function (h) { return re.test(h.hint || '') && h.w < 400 && h.h < 60; })[0] || null; }
H.key('F3', true); H.frame(16);
check('Shift+F3 is the planetary scanner', texts(/PLANETARY SCANNER/).length > 0);
H.key('j'); H.keyup('j'); H.frame(16); H.frame(16);
check('J there is the STAR layer', G.scanUI && G.scanUI.layer === 'star');
check('and it draws this system\'s star and what to do about it',
      texts(/MAGNETIC FIELD/).length === 1 && texts(/^WHAT TO DO/).length === 1 && texts(/^TURN:/).length === 1,
      texts(/MAGNETIC FIELD/)[0]);
check('the header owns up to the key', texts(/R\/M\/B\/G\/I\/K\/W\/J layer/).length > 0);
var nStars = G.sys.stars.length, before = G.scanUI.starPic && G.scanUI.starPic.index;
if (nStars > 1) {
  H.key(']'); H.keyup(']'); H.frame(16);
  var nxt = G.scanUI.starPic.index;
  H.key('['); H.keyup('['); H.frame(16);
  check('[ and ] walk the suns of a multiple', nxt === (before + 1) % nStars && G.scanUI.starPic.index === before, nStars + ' stars');
} else {
  H.key(']'); H.keyup(']'); H.frame(16);
  check('] with one sun stays on it', G.scanUI.starPic.index === 0);
}
G.scanUI.star = null;
H.key('r'); H.keyup('r'); H.frame(16);
check('R goes back to the map', G.scanUI.layer !== 'star' && texts(/MAGNETIC FIELD/).length === 0);
H.key('Escape'); H.frame(16);

/* This hull starts with no instrument, so the scanner's own page is
 * empty and draws no layer buttons. It has to say the star page is there. */
H.key('F3', true); H.key('r'); H.keyup('r'); H.frame(16);
check('with nothing fitted, the empty page says J needs no instrument', texts(/^J  —  the star's magnetic field/).length === 1, texts(/^NO INSTRUMENT/)[0]);
H.key('Escape'); H.frame(16);

/* On no other button, at every width. (sweepkey.test.js asks the same of
 * the sweep button against this one, on the map and cutaway pages.) */
function setWidth(px) { global.innerWidth = px; (H.listeners.resize || []).forEach(function (fn) { fn(); }); }
function lies(a, b) { return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h; }
[1920, 1600, 1440, 1100, 1000, 900].forEach(function (px) {
  setWidth(px);
  H.key('F3', true); H.key('j'); H.keyup('j'); H.frame(16); H.frame(16);
  var b = (G.hotspots || []).filter(function (h) { return h.w === 48 && h.h === 22; })[0] || null;
  var named = (H.texts || []).indexOf('STAR') >= 0;
  var hit = !b ? ['no button'] : (G.hotspots || []).filter(function (h) {
    return h !== b && h.w < 400 && h.h < 60 && lies(b, h);
  }).map(function (h) { return String(h.hint || h.w + 'x' + h.h); });
  check(px + ' wide: the STAR button is on the screen and on no other',
        !!b && named && !hit.length && b.x >= 0 && b.x + b.w <= px,
        b ? Math.round(b.x) + ',' + Math.round(b.y) + (hit.length ? '  lies on ' + hit.join(' | ') : '') : '');
  H.key('Escape'); H.frame(16);
});
setWidth(1600);

section('the cockpit panel page');
var pg = G.dashPage && G.dashPage('star');
check('STAR is a page a panel can be given', !!pg && pg.title === 'STAR' && typeof pg.draw === 'function');
if (pg) {
  H.texts = [];
  var threw = null;
  try { pg.draw(global.document.getElementById('x').getContext('2d'), 460, 178); } catch (e) { threw = e; }
  check('it draws, with the star\'s name on it', !threw && texts(/STAR  ·  FIELD/).length === 1 &&
        texts(new RegExp('^' + String(FV.picture(G.sys, G.ship.pos, G.t).star.name).toUpperCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))).length >= 1,
        threw ? String(threw) : (H.texts || []).slice(0, 3).join(' | '));
}

section('the wind, and the lee of a station');
/* One system must not break another: the station rides a rail and is not
 * pushed, so a wind on the ship alone would shove her at the wall of the
 * bay she is being berthed in. Within 1.8 radii of a station she is in
 * its lee. Asked of the real frame step, in a real storm. */
(function () {
  var Sim = global.Sim, s = G.ship;
  var port = (G.sys.ports || []).filter(function (p) { return p && !p.surface && p.docking; })[0];
  check('this system has a station to hide behind', !!port, port && port.name);
  if (!port) return;
  s.docked = null; s.dockedAt = null; s.landed = false; G.cruise = null; G.autodock = null; G.panel = 0;
  var r = port.radius || 1, hit = null;
  for (var t = G.t + 3600; t < G.t + 200 * DAY && !hit; t += 1800) {
    var pp = Sim.bodyPosition(port, G.sys, t);
    if (St.exposureAt(G.sys, pp, t).storm > 0.3) hit = t;
  }
  check('a storm crosses the station within 200 days', hit !== null, hit !== null ? ((hit - G.t) / DAY).toFixed(1) + ' d on' : '');
  if (hit === null) return;
  G.paused = true; G.t = hit;
  var at = Sim.bodyPosition(port, G.sys, hit);
  function windAt(radii) {
    s.pos = { x: at.x, y: at.y, z: at.z + r * radii };
    s.vel = Sim.bodyVelocity ? Sim.bodyVelocity(port, G.sys, hit) : s.vel;
    H.frame(16);
    return G.rad && G.rad.wind;
  }
  var far = windAt(40), near = windAt(1.5), edge = windAt(2.2);
  check('forty radii off, the storm pushes her', !!far && far.a > 0, far && (far.a * 1e6).toFixed(2) + ' mm/s²');
  check('inside 1.8 radii she is in the station\'s lee: no push', near === null);
  check('and just outside it the wind is back', !!edge && edge.a > 0);
  check('the dose does not hide: the storm is still read there', windAt(1.5) === null && G.rad.ex.storm > 0.3, G.rad.ex.storm.toFixed(2) + ' P');
  G.paused = false;
})();

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
