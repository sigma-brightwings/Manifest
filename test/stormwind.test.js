/* stormwind.test.js — a storm seen coming, braced for, and turned into.
 *
 *     node test/stormwind.test.js
 *
 * Astra, 2026-12-21: "we need a way in game for a pilot to view the star's
 * twisting magnetic field lines to know that you are gonna have to brace
 * your ship with higher power to shields, and turn into the wind to
 * minimize course disturbance."
 *
 * Three things had to become true for that sentence to mean anything, and
 * this file holds each:
 *
 *   1. THE WIND-UP. A big snap used to come from nowhere. Each one is now
 *      the end of a region's winding (Stellar.regionOf), which a pilot can
 *      watch tighten - and nothing in the storm schedule moved to make it
 *      so: the same star throws the same storms it threw before.
 *   2. THE FORECAST is the storm. What forecastAt says a region would
 *      arrive with, where, is what exposureAt then delivers.
 *   3. THE WIND. A storm pushes (exposureAt's `wind`, Stellar.windOn):
 *      less with her nose to it, less with power to the shield, hardly at
 *      all on a bare hull - and a board on balanced pips takes exactly the
 *      dose it always took.
 *
 * tools/measure-stormwind.cjs has where the push's one free number came
 * from; the scanner's STAR layer and the cockpit page have their own file.
 */
global.window = global.window || global;
var fs = require('fs'), path = require('path');
['vec3', 'rng', 'kepler', 'economy', 'generate', 'sim'].forEach(function (m) {
  require('../src/' + m + '.js');
});
require('../src/combat.js');
var SS = require('../src/systems.js');
var St = require('../src/stellar.js');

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
           luminosity: o.lum || 1, exotic: o.exotic };
}

/* An active K dwarf: plenty of storms to choose among. The first name of a
 * fixed list whose rotation draw lands it active, so the file does not
 * depend on any one tag's luck. */
var KD = null, P = null;
for (var ni = 0; ni < 40 && !KD; ni++) {
  var cand = star({ name: 'Wind' + ni, type: 'K', m: 0.75, r: 0.74, temp: 4700, lum: 0.22 });
  if (St.profile(cand).bigPerDay > 0.8) { KD = cand; P = St.profile(cand); }
}
var SYS = { stars: [KD], seed: '' };
var HZ = Math.sqrt(KD.luminosity) * AU;

/* Its first few eruptions after day 200, from the schedule itself. */
var K0 = Math.floor(200 * DAY / 3600), CMES = [], FLARES = [];
for (var k = K0; k < K0 + 24 * 60 && (CMES.length < 6 || FLARES.length < 3); k++) {
  St.bigBucket(P, k).forEach(function (ev) {
    if (ev.giant) return;
    if (ev.cme && CMES.length < 6) CMES.push(ev);
    if (!ev.cme && FLARES.length < 3) FLARES.push(ev);
  });
}
var EV = CMES[0];

section('--- 1. the wind-up: a storm has a past ---');
(function () {
  check('there is an active star and it erupts', !!KD && CMES.length === 6 && FLARES.length === 3, KD && KD.name + ', ' + P.bigPerDay.toFixed(2) + ' big snaps a day');
  var W = St.windupS(P, EV);
  check('a region winds for hours on a sun, never past two days', W >= 3600 && W <= 48 * 3600, (W / 3600).toFixed(1) + ' h');
  check('nothing is there before the winding starts', St.regionOf(P, EV, EV.t - W - 1) === null);
  var a = St.regionOf(P, EV, EV.t - 0.75 * W), b = St.regionOf(P, EV, EV.t - 0.25 * W), c = St.regionOf(P, EV, EV.t - 1);
  check('then it is winding, and the strain only rises', a && b && c && a.phase === 'winding' && c.phase === 'winding' &&
        a.strain < b.strain && b.strain < c.strain, a && [a.strain, b.strain, c.strain].map(function (x) { return x.toFixed(2); }).join(' < '));
  check('it lets go between 70% and 100%, at its own limit', c.thr >= St.STRAIN_FLOOR && c.thr <= 1 && Math.abs(c.strain - c.thr) < 0.01, c.thr.toFixed(3));
  var thrs = CMES.concat(FLARES).map(function (ev) { return St.regionOf(P, ev, ev.t - 1).thr; });
  check('and the limit is not the same for every region', Math.max.apply(null, thrs) - Math.min.apply(null, thrs) > 0.03,
        thrs.map(function (x) { return x.toFixed(2); }).join(' '));
  var f = St.regionOf(P, EV, EV.t + 0.05 * c.flareS), g = St.regionOf(P, EV, EV.t + c.flareS + 0.5 * c.relaxS);
  check('the snap is a flare, and the strain drops', f && f.phase === 'flare' && f.F > 0.4 && g && g.phase === 'relaxing' && g.strain < 0.3 * c.thr,
        f && f.F.toFixed(2) + ', then ' + (g && g.strain.toFixed(2)));
  check('and afterwards the region is gone', St.regionOf(P, EV, EV.t + c.flareS + c.relaxS + 1) === null);
  var small = CMES.concat(FLARES).slice().sort(function (x, y) { return x.e - y.e; });
  check('a bigger snap winds for longer', St.windupS(P, small[small.length - 1]) > St.windupS(P, small[0]),
        (St.windupS(P, small[0]) / 3600).toFixed(1) + ' h to ' + (St.windupS(P, small[small.length - 1]) / 3600).toFixed(1) + ' h');
  check('its size reads as a flare class, M or X against the star\'s own', /^(M\d(\.\d)?|X\d+(\.\d)?)$/.test(c.cls), c.cls);
  check('whether it will erupt is given as odds, the schedule\'s own', c.odds > 0 && c.odds < 1 && c.odds === St.eruptOdds(P, EV.e), c.odds.toFixed(2));
  var mag = star({ name: 'Vesk', type: 'NS', m: 1.4, r: 12 / R_SUN, temp: 4e6, lum: 300, exotic: 'mag' });
  var pm = St.profile(mag), mw = St.maxWindupS(pm);
  check('a magnetar winds in minutes, not hours', mw >= 120 && mw <= 3600, (mw / 60).toFixed(1) + ' min at most');
})();

section('--- 2. the same star, the same storms ---');
(function () {
  var t = EV.t - 0.5 * St.windupS(P, EV);
  var A = St.regionsAt(P, t), twin = St.regionsAt(St.profile(star({ name: KD.name, type: 'K', m: 0.75, r: 0.74, temp: 4700, lum: 0.22 })), t);
  check('regionsAt lists the region that is winding', A.some(function (r) { return r.id === EV.id && r.phase === 'winding'; }), A.length + ' regions');
  check('the next to go first', A.every(function (r, i) { return !i || A[i - 1].tSnap <= r.tSnap; }));
  check('the same star gives the same list, strains and all',
        JSON.stringify(A.map(function (r) { return [r.id, r.strain, r.thr, r.cls, r.lat, r.lon]; })) ===
        JSON.stringify(twin.map(function (r) { return [r.id, r.strain, r.thr, r.cls, r.lat, r.lon]; })));
  /* Every big snap due inside its own wind-up is on the list: the view
   * cannot be surprised by a storm it did not show. */
  var missing = 0, due = 0;
  for (var k = Math.floor(t / 3600); k <= Math.floor((t + St.maxWindupS(P)) / 3600); k++) {
    St.bigBucket(P, k).forEach(function (ev) {
      if (ev.t - St.windupS(P, ev) > t || ev.t <= t) return;
      due++;
      if (!A.some(function (r) { return r.id === ev.id; })) missing++;
    });
  }
  check('no snap that is winding now is missing from it', due > 0 && missing === 0, due + ' due');
  var src = fs.readFileSync(path.join(__dirname, '..', 'src', 'stellar.js'), 'utf8');
  var mk = src.slice(src.indexOf('function makeBig'), src.indexOf('function makeBig') + 2500);
  check('the erupt roll is the one draw it always was', /var escapes = r\.next\(\) < eruptOdds\(p, e\);/.test(mk));
})();

section('--- 3. the forecast is the storm ---');
(function () {
  /* Stand on the axis of an eruption at the habitable zone, before it. */
  var d = EV.dir, pos = { x: d.x * HZ, y: d.y * HZ, z: d.z * HZ };
  var tBefore = EV.t - 0.3 * St.windupS(P, EV);
  var fc = St.forecastAt(SYS, pos, tBefore);
  var row = fc[0] && fc[0].regions.filter(function (r) { return r.id === EV.id; })[0];
  check('the forecast names the region, aimed at you', !!row && row.aim < 0.02 && row.inPath, row && (row.aim * 180 / Math.PI).toFixed(2) + ' deg off its axis');
  /* Then live through it and find the worst it did. */
  var flight = (HZ - KD.radius) / EV.speed, seen = 0, wsum = null, tHit = null;
  for (var t = EV.t + flight * 0.98; t < EV.t + flight * 1.6; t += 30) {
    var ex = St.exposureAt(SYS, pos, t);
    var mine = ex.storms.filter(function (s) { return s.id === EV.id; })[0];
    if (mine && mine.flux > seen) { seen = mine.flux; tHit = t; wsum = ex; }
  }
  check('and the storm arrives with what was forecast', seen > 0 && Math.abs(seen - row.peak) < 0.03 * row.peak,
        'forecast ' + row.peak.toFixed(3) + ' P, arrived ' + seen.toFixed(3) + ' P');
  check('when it said', tHit !== null && Math.abs((tHit - EV.t) - row.flight) < 0.03 * row.flight + 60,
        'forecast ' + (row.flight / 3600).toFixed(2) + ' h after the snap, arrived ' + ((tHit - EV.t) / 3600).toFixed(2) + ' h');
  /* A place well off its axis is told it is out of the path, and is. */
  var up = Math.abs(d.z) < 0.9 ? { x: 0, y: 0, z: 1 } : { x: 1, y: 0, z: 0 };
  var sx = d.y * up.z - d.z * up.y, sy = d.z * up.x - d.x * up.z, sz = d.x * up.y - d.y * up.x, sl = Math.hypot(sx, sy, sz);
  var side = { x: sx / sl * HZ, y: sy / sl * HZ, z: sz / sl * HZ };
  var rowS = St.forecastAt(SYS, side, tBefore)[0].regions.filter(function (r) { return r.id === EV.id; })[0];
  var hitS = 0;
  for (var t2 = EV.t + flight * 0.98; t2 < EV.t + flight * 1.6; t2 += 120) {
    St.exposureAt(SYS, side, t2).storms.forEach(function (s) { if (s.id === EV.id) hitS = Math.max(hitS, s.flux); });
  }
  check('ninety degrees off its axis the forecast says clear, and it is', rowS && !rowS.inPath && rowS.peak === 0 && hitS === 0);
  /* A snap that does not erupt winds up just the same - that is what the
   * odds are for. */
  var FL = FLARES[0], rf = St.regionOf(P, FL, FL.t - 0.2 * St.windupS(P, FL));
  check('a region that will only flare looks the same on the way up', rf && rf.phase === 'winding' && rf.strain > 0 && rf.odds > 0 && rf.odds < 1 && rf.cme === false);
  check('facing: the region is on the near side for a pilot on its axis', row.facing > 0.5, row.facing.toFixed(2));
  wsum.__pos = pos; module.exports = { ex: wsum, pos: pos, flux: seen };
})();

section('--- 4. the wind ---');
(function () {
  var ex = module.exports.ex, pos = module.exports.pos, flux = module.exports.flux;
  var out = { x: pos.x / HZ, y: pos.y / HZ, z: pos.z / HZ };
  var quiet = St.exposureAt(SYS, pos, EV.t - 0.3 * St.windupS(P, EV));
  var wl = Math.hypot(ex.wind.x, ex.wind.y, ex.wind.z);
  check('a storm blows straight out from its star, as hard as it is', Math.abs(wl - ex.storm) < 1e-9 &&
        (ex.wind.x * out.x + ex.wind.y * out.y + ex.wind.z * out.z) / wl > 0.999999, wl.toFixed(3) + ' P');
  check('still space has no wind', (quiet.storm > 0) === (Math.hypot(quiet.wind.x, quiet.wind.y, quiet.wind.z) > 0) && St.windOn({ shield: true, shieldHp: 40 }, { wind: { x: 0, y: 0, z: 0 } }) === null);
  function ship(fwd, o) {
    var s = { shield: true, shieldHp: 40, fwd: fwd, crew: [], dose: 0 };
    if (o) for (var key in o) s[key] = o[key];
    return SS.init(s);
  }
  var toStar = { x: -out.x, y: -out.y, z: -out.z };
  var perp = Math.abs(out.z) < 0.9 ? { x: 0, y: 0, z: 1 } : { x: 1, y: 0, z: 0 };
  var bx = out.y * perp.z - out.z * perp.y, by = out.z * perp.x - out.x * perp.z, bz = out.x * perp.y - out.y * perp.x, bl = Math.hypot(bx, by, bz);
  var beam = { x: bx / bl, y: by / bl, z: bz / bl };
  var wb = St.windOn(ship(beam), ex), wn = St.windOn(ship(toStar), ex), wt = St.windOn(ship(out), ex);
  check('beam-on she takes all of it: 1 mm/s^2 a P', wb && Math.abs(wb.sail - 1) < 1e-9 && Math.abs(wb.a - St.WIND_KMS2_PER_P * flux) < 1e-15 && St.WIND_KMS2_PER_P === 1e-6,
        wb && (wb.a * 1e6).toFixed(3) + ' mm/s^2 in ' + flux.toFixed(3) + ' P');
  check('and it pushes her away from the star', wb.acc.x * out.x + wb.acc.y * out.y + wb.acc.z * out.z > 0.999999 * wb.a);
  check('nose into the wind, a quarter of it', Math.abs(wn.sail - St.SAIL_NOSE) < 1e-9 && Math.abs(wn.a - 0.25 * wb.a) < 1e-15 && wn.nose > 0.999, wn.sail);
  check('tail to it, half: the drive end is the wide end', Math.abs(wt.sail - St.SAIL_TAIL) < 1e-9 && wt.nose < -0.999, wt.sail);
  var sails = [0, 15, 30, 45, 60, 75, 90].map(function (deg) {
    var c = Math.cos(deg * Math.PI / 180), s = Math.sin(deg * Math.PI / 180);
    return St.sailOf({ fwd: { x: toStar.x * c + beam.x * s, y: toStar.y * c + beam.y * s, z: toStar.z * c + beam.z * s } }, toStar);
  });
  check('every degree toward the wind is worth something', sails.every(function (v, i) { return !i || v > sails[i - 1]; }),
        sails.map(function (v) { return v.toFixed(2); }).join(' '));
  check('a record with no attitude shows all of herself, as every storm assumed', St.sailOf({}, toStar) === 1);
  /* Bracing. */
  var braced = ship(beam); braced.pips = { wep: 2, eng: 2, shd: 4, sys: 0 };
  var slack = ship(beam); slack.pips = { wep: 4, eng: 4, shd: 0, sys: 0 };
  var wB = St.windOn(braced, ex), wS = St.windOn(slack, ex);
  check('full power to the shield cuts the push by its 28%', Math.abs(wB.a - wb.a / 1.28) < 1e-15 && wB.brace === 1.28, (wB.a / wb.a).toFixed(3));
  check('and none to it lets more through', Math.abs(wS.a - wb.a / 0.72) < 1e-15, (wS.a / wb.a).toFixed(3));
  var bare = ship(beam, { shieldHp: 0 }), wBare = St.windOn(bare, ex);
  check('a bare hull is a poor sail: it stops little, and so is pushed little', !wBare.shielded && Math.abs(wBare.a - St.SAIL_BARE * wb.a) < 1e-15, (wBare.a / wb.a).toFixed(2));
})();

section('--- 5. bracing and the dose ---');
(function () {
  var ex = module.exports.ex;
  function ship(pips, fwd) {
    var s = SS.init({ shield: true, shieldHp: 40, crew: [], dose: 0, passengers: 0 });
    if (pips) s.pips = pips;
    if (fwd) s.fwd = fwd;
    return s;
  }
  var bal = St.ratesFor(ship(), ex), up = St.ratesFor(ship({ wep: 2, eng: 2, shd: 4, sys: 0 }), ex), dn = St.ratesFor(ship({ wep: 4, eng: 4, shd: 0, sys: 0 }), ex);
  var none = St.ratesFor(SS.init({ shield: false, shieldHp: 0, crew: [], dose: 0 }), ex);
  check('with no shield all of a storm gets in', none.stormIn === ex.storm, none.stormIn.toFixed(3) + ' P');
  check('on balanced pips a fifth of it does, exactly as it always did', bal.stormIn === ex.storm * St.SHIELD_LEAK, (bal.stormIn / none.stormIn).toFixed(4));
  check('with full power to the shield, less: 15.6%', Math.abs(up.stormIn / none.stormIn - St.SHIELD_LEAK / 1.28) < 1e-12, (up.stormIn / none.stormIn).toFixed(4));
  check('with none, more: 27.8%', Math.abs(dn.stormIn / none.stormIn - St.SHIELD_LEAK / 0.72) < 1e-12, (dn.stormIn / none.stormIn).toFixed(4));
  /* The shield's own charge: showing less of herself costs it less. */
  var out = { x: module.exports.pos.x / HZ, y: module.exports.pos.y / HZ, z: module.exports.pos.z / HZ };
  var nose = ship(null, { x: -out.x, y: -out.y, z: -out.z }), side = ship(null, null);
  St.applyDose(nose, ex, 10); St.applyDose(side, ex, 10);
  var dNose = 40 - nose.shieldHp, dSide = 40 - side.shieldHp;
  check('a storm drains the shield, as it always did', dSide > 0, dSide.toFixed(4) + ' pts in 10 s');
  check('nose into it drains a quarter as fast', Math.abs(dNose / dSide - St.SAIL_NOSE) < 1e-6, (dNose / dSide).toFixed(3));
  check('a ship no board was ever set up on is braced exactly 1', St.braceOf({ shield: true, shieldHp: 40 }) === 1);
})();

section('--- 6. main.js applies it, and knows where it does not ---');
(function () {
  var src = fs.readFileSync(path.join(__dirname, '..', 'src', 'main.js'), 'utf8');
  var a = src.indexOf('function stepRadiation(dt)'), body = src.slice(a, src.indexOf('\n  }\n', a));
  check('the frame step asks what the storm is doing to her', /var wnd = St\.windOn \? St\.windOn\(s, ex\) : null;/.test(body));
  check('and kicks her velocity by it, after the pause check', body.indexOf('s.vel.x += wnd.acc.x * dt') > body.indexOf('if (G.paused || !(dt > 0)) return cap;'));
  check('docked and landed never reach it', body.indexOf('if (s.docked || s.landed) return cap;') < body.indexOf('St.windOn'));
  var ws = src.slice(src.indexOf('function windSheltered(s)'), src.indexOf('function windSheltered(s)') + 700);
  check('nor a ship in air, under tow or on a tube', /s\.tow \|\| tubed\(\)/.test(ws) && /Sim\.atmosphereContext\(s\.pos, G\.sys, G\.t\)/.test(ws));
  /* fieldview.test.js flies the lee of a station; these are the hands
   * that cannot be put on her without the whole of what they belong to. */
  check('nor one in cruise, on a port\'s car, held by a pad, or with her pilot outside on a line',
        /G\.cruise \|\| s\.arrival \|\| s\.padHold \|\| G\.eva/.test(ws));
  check('nor one the slipspace exit field is still stopping', /G\.corridorHold > 0\) return true/.test(ws));
  check('the HUD has the wind line and the marker', src.indexOf("'INTO THE WIND'") > 0 && src.indexOf("l3 = 'WIND ' + fmtWindAcc(wd.a)") > 0);
  check('and the storm call reads the leak off the ship', src.indexOf("Math.round(leakNow * 100) + '% getting through'") > 0 && src.indexOf("a fifth getting through'") < 0);
  check('no save field was added for it', !/radWind/.test(fs.readFileSync(path.join(__dirname, '..', 'src', 'save.js'), 'utf8')));
})();

section('--- 7. the flash out of the canopy is the snap ---');
(function () {
  var Df = St.regionOf(P, EV, EV.t).flareS;
  var before = St.flashesAt(P, EV.t - 1, 4).filter(function (f) { return f.id === EV.id; });
  var at = St.flashesAt(P, EV.t + 0.1 * Df, 4).filter(function (f) { return f.id === EV.id; })[0];
  var late = St.flashesAt(P, EV.t + 0.9 * Df, 4).filter(function (f) { return f.id === EV.id; })[0];
  var reg = St.regionOf(P, EV, EV.t + 0.1 * Df);
  check('a region that is still winding does not flash', before.length === 0);
  check('at its snap it does, from where it stands on the star', !!at && at.w > 0 &&
        Math.abs(at.dir.x - reg.dirNow.x) + Math.abs(at.dir.y - reg.dirNow.y) + Math.abs(at.dir.z - reg.dirNow.z) < 1e-12,
        at && at.w.toFixed(2));
  check('as bright as its class, in the surface model\'s own units', !!at && Math.abs(at.w - Math.min(8, Math.sqrt(reg.rel))) < 1e-9, reg.cls);
  check('and it fades', !!at && (!late || late.w < 0.2 * at.w), late ? late.w.toFixed(3) : 'gone');
  var many = 0, over = false, order = true;
  for (var t = 0; t < 40 * DAY; t += 600) {
    var L = St.flashesAt(P, t, 4);
    if (L.length) many++;
    if (L.length > 4) over = true;
    for (var i = 1; i < L.length; i++) if (L[i].w > L[i - 1].w) order = false;
  }
  check('never more than the shader holds, brightest first', many > 20 && !over && order, many + ' flashing moments in 40 days');
  check('a star that winds nothing never flashes', St.flashesAt({ bigPerDay: 0, giantPerDay: 0 }, 1e6, 4).length === 0);
  var glsrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'gl.js'), 'utf8');
  check('the drawn star asks for them, by the light that has arrived', glsrc.indexOf('St.flashesAt(St.profile(b), q.t - rl / 299792.458') > 0);
})();

console.log('\nstormwind: ' + pass + ' passed, ' + fail + ' failed');
if (fail) process.exit(1);
