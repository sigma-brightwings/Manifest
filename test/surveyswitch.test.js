/* surveyswitch.test.js - Astra's 2026-12-12 playtest, the pure parts.
 *
 *     node test/surveyswitch.test.js
 *
 * What this holds (the warp clamp and the in-flight plume are driven
 * through the real frame loop in render.test.js, which boots the game):
 *   - THE SURVEY SWITCH: survey-type instruments are off by default, map
 *     nothing while off and their ground track while on (once spun up);
 *     they draw reactor power only while on, but the yard (canFit) still
 *     judges a fit as if they were on, and the switch refuses in words;
 *   - AN OLD SAVE: a payload without the flag loads as off;
 *   - THE LAPS: Sim.splitLaps keeps one revolution for the solid line, one
 *     for the dotted, and drops the rest, counting by angle swept;
 *   - THE PLUME: for every hull, the plumes drawn off the hull's own mesh
 *     are that mesh's nozzles - a Crawler fires six, not a courier's two;
 *   - THE SCANNER: the globe's radius scales with the zoom about the facing
 *     point; the cutaway's gravity contacts are an ink no layer uses;
 *   - THE CLOUDS: Weather.skyMap's cloud cover is there, cloudier under a
 *     cyclone than in calm air, and the same for the same hour.
 */
global.window = global.window || global;
var path = require('path'), fs = require('fs'), ROOT = path.join(__dirname, '..');
['vec3', 'rng', 'slipspace', 'kepler', 'economy', 'generate', 'rings', 'sim', 'combat', 'hulls',
 'construction', 'weather', 'gl', 'survey'].forEach(function (m) { require(path.join(ROOT, 'src', m + '.js')); });
var R = require(path.join(ROOT, 'src', 'render.js'));
require(path.join(ROOT, 'src', 'screens.js'));
var Save = require(path.join(ROOT, 'src', 'save.js'));
var Galaxy = require(path.join(ROOT, 'src', 'galaxy.js'));
var V = global.V, Sim = global.Sim, C = global.Combat, Sv = global.Survey, W = global.Weather, Gen = global.Gen;
var GL = global.GLWorld, Scr = global.Screens;

var pass = 0, fail = 0;
function check(n, c, d) {
  if (c) { pass++; console.log('  ok   ' + n + (d ? '   ' + d : '')); }
  else { fail++; console.log('  FAIL  ' + n + (d ? '   ' + d : '')); }
}
function shipOf(hullId) {
  var sh = { hullId: hullId, cargo: {}, credits: 5000, fittings: [] };
  C.initShip(sh);
  Sim.refreshShip(sh);
  sh.pos = { x: 0, y: 0, z: 0 }; sh.vel = { x: 0, y: 0, z: 0 };
  sh.fwd = { x: 0, y: 0, z: 1 }; sh.up = { x: 0, y: 1, z: 0 }; sh.right = { x: 1, y: 0, z: 0 };
  return sh;
}
function fitIn(sh, id) {
  var q = C.canFit(sh, id);
  if (q.ok) sh.fit[q.key] = id;
  return q;
}

/* ---- 1. THE SWITCH -------------------------------------------------- */
console.log('--- the survey switch ---');
var gal = Galaxy.build('kawartha');
var sh = shipOf('heavytug');
check('nothing fitted: the switch says so', C.surveyState(sh) === 'none' && !C.setSurvey(sh, true).ok,
      C.setSurvey(sh, true).why);
check('a survey scanner fits', fitIn(sh, 'surveyscan').ok);
check('fitted, it is OFF by default', C.surveyState(sh) === 'off' && !C.surveyRunning(sh));
var off = C.fitSummary(sh);
check('off, it draws nothing', off.powerSurvey > 0 && Math.abs(off.powerUsedOn - off.powerUsed - off.powerSurvey) < 1e-9,
      'used ' + off.powerUsed + ' MW, with it on ' + off.powerUsedOn);
var r1 = C.setSurvey(sh, true);
check('switched on, it spins up first', r1.ok && C.surveyState(sh) === 'spin' && !C.surveyRunning(sh), r1.why);
var on = C.fitSummary(sh);
check('on, its draw is counted', Math.abs(on.powerUsed - off.powerUsedOn) < 1e-9 && on.surveyOn,
      on.powerUsed + ' MW');
C.spinSurvey(sh, C.SURVEY_SPIN_S * 0.5);
check('half the spin-up in: still not running', C.surveyState(sh) === 'spin');
C.spinSurvey(sh, C.SURVEY_SPIN_S * 0.6);
check('spun up: running', C.surveyState(sh) === 'on' && C.surveyRunning(sh));
C.setSurvey(sh, false);
check('off again, and the spin goes with it', C.surveyState(sh) === 'off' && !(sh.surveySpin > 0));
check('the warp it holds to is 500x', C.SURVEY_WARP === 500);
check('every survey kind is on the one switch',
      ['surveyscan', 'gravI', 'magnetometer', 'metI'].every(function (id) { return C.isSurveyItem(C.EQUIPMENT[id]); }) &&
      !C.isSurveyItem(C.EQUIPMENT.skimmer));

/* THE YARD JUDGES WITH THE SWITCH ON. A hull of our own whose reactor is
 * a deep array plus one megawatt: with the array off there is room for a
 * cryogenic gradiometer, with it on there is not - and canFit says no. */
console.log('--- the yard judges the fit with the switch on ---');
C.HULLS.__svtest = Object.assign({}, C.HULLS.heavytug, { id: '__svtest' });
var tight = shipOf('__svtest');
var base0 = C.fitSummary(tight);
C.HULLS.__svtest.powerMW = (C.HULLS.heavytug.powerMW || 0) - base0.powerFree + C.EQUIPMENT.deepsurvey.power + 1;
check('the deep array fits', fitIn(tight, 'deepsurvey').ok);
var ts = C.fitSummary(tight);
check('off, the reactor has room a gradiometer would fit in', ts.powerFree >= C.EQUIPMENT.gravIII.power,
      ts.powerFree + ' MW free off, ' + ts.powerFreeOn + ' on');
var q3 = C.canFit(tight, 'gravIII');
check('but canFit refuses it, judged with the switch on, and says why',
      !q3.ok && /MW/.test(q3.why || ''), q3.why);
C.HULLS.__svtest.powerMW -= 1.5;          // now the array alone is too much
var r2 = C.setSurvey(tight, true);
check('a switch the reactor cannot carry refuses, in words', !r2.ok && /MW/.test(r2.why), r2.why);
delete C.HULLS.__svtest;

/* ---- 2. MAPPING ONLY WHILE ON ---------------------------------------- */
console.log('--- nothing maps while off ---');
function turning(b) { return b.kind === 'planet' && b.type === 'rocky' && !(b.rotation && b.rotation.period > 3 * 86400); }
var sys = null, world = null;
for (var s = 0; s < 60 && !world; s++) {
  var sy = Gen.generateSystem(gal.stars[s].seed, Galaxy.systemOpts(gal, gal.stars[s]));
  var w0 = sy.bodies.filter(turning)[0];
  if (w0) { sys = sy; world = w0; }
}
function fly(G, orbits) {
  var fr = Sv.spinFrame(world, 0), n = fr.n, e1 = fr.e1;
  var q = { x: n.x, y: n.y, z: n.z };                       // polar
  var r = world.radius * 1.3, mu = 6.6743e-20 * world.mass, om = Math.sqrt(mu / (r * r * r));
  var P = 2 * Math.PI / om, dt = P / 200;
  for (var t = 0; t <= P * orbits; t += dt) {
    var bs = Sim.bodyState(world, sys, t), c = Math.cos(om * t), sn = Math.sin(om * t);
    G.ship.pos = V.add(bs.pos, { x: (e1.x * c + q.x * sn) * r, y: (e1.y * c + q.y * sn) * r, z: (e1.z * c + q.z * sn) * r });
    G.ship.vel = V.add(bs.vel, { x: (-e1.x * sn + q.x * c) * r * om, y: (-e1.y * sn + q.y * c) * r * om, z: (-e1.z * sn + q.z * c) * r * om });
    Sv.step(G, sys, t, t === 0 ? 0 : dt);
  }
  var rec = G.surveys['test:' + world.id];
  return rec ? rec.cov : 0;
}
var gs = shipOf('heavytug'); fitIn(gs, 'surveyscan'); fitIn(gs, 'magnetometer');
var Goff = { here: { id: 'test' }, ship: gs, surveys: {} };
var covOff = fly(Goff, 2);
check('switched off, two polar orbits map nothing', covOff === 0 && !((Goff.surveys['test:' + world.id] || {}).covM > 0),
      Math.round(covOff * 100) + '%');
check('but the world under you is still the one the scanner shows', Goff._surveyNow === 'test:' + world.id);
var gs2 = shipOf('heavytug'); fitIn(gs2, 'surveyscan');
C.setSurvey(gs2, true); C.spinSurvey(gs2, C.SURVEY_SPIN_S + 1);
var Gon = { here: { id: 'test' }, ship: gs2, surveys: {} };
var covOn = fly(Gon, 2);
check('switched on, the same orbits map the ground', covOn > 0.2, Math.round(covOn * 100) + '%');
var gs3 = shipOf('heavytug'); fitIn(gs3, 'surveyscan'); C.setSurvey(gs3, true);
var Gspin = { here: { id: 'test' }, ship: gs3, surveys: {} };
check('switched on but not spun up, nothing yet', fly(Gspin, 1) === 0);

/* ---- 3. AN OLD SAVE -------------------------------------------------- */
console.log('--- an old save loads with the switch off ---');
var star = gal.stars[0], sys0 = Gen.generateSystem(star.seed, Galaxy.systemOpts(gal, star));
function career(shipIn) {
  return { seed: 'kawartha', t: 1000, here: star, sys: sys0, galaxy: gal, ship: shipIn,
           visited: {}, charted: {}, standing: {}, surveys: {}, missions: [] };
}
var sOn = shipOf('talon'); fitIn(sOn, 'surveyscan'); C.setSurvey(sOn, true); C.spinSurvey(sOn, 10);
var snap = Save.snapshot(career(sOn));
check('the switch is in the payload', snap.ship.surveyOn === true);
var back = career(shipOf('talon')); Save.restore(back, snap, {});
check('and comes back on, spinning up again', back.ship.surveyOn === true && !(back.ship.surveySpin > 0));
var old = JSON.parse(JSON.stringify(snap)); delete old.ship.surveyOn;
var G3 = career(shipOf('talon')); Save.restore(G3, old, {});
check('a payload with no flag loads, and loads as off', G3.ship.surveyOn === false && !C.surveyOn(G3.ship));
check('the save version was not bumped for it', old.v === snap.v);

/* ---- 4. THE LAPS ------------------------------------------------------ */
console.log('--- one lap solid, one dotted, then cut ---');
function ringPts(laps, perLap, ecc) {
  var out = [];
  for (var i = 0; i <= laps * perLap; i++) {
    var th = 2 * Math.PI * i / perLap, rr = 7000 * (1 - ecc * ecc) / (1 + ecc * Math.cos(th));
    out.push({ x: rr * Math.cos(th), y: rr * Math.sin(th) * 0.95, z: rr * Math.sin(th) * 0.31 });
  }
  return out;
}
var L5 = Sim.splitLaps(ringPts(5, 120, 0));
function sweptOf(list) {
  var a = 0;
  for (var k = 1; k < list.length; k++) {
    var p = list[k - 1], q = list[k];
    a += Math.atan2(V.len(V.cross(p, q)), V.dot(p, q));
  }
  return a / (2 * Math.PI);
}
check('five laps in: the first is one revolution', Math.abs(sweptOf(L5.first) - 1) < 1e-6,
      L5.first.length + ' points, ' + sweptOf(L5.first).toFixed(6) + ' turns');
check('the second is the next revolution', Math.abs(sweptOf(L5.second) - 1) < 1e-6,
      L5.second.length + ' points, ' + sweptOf(L5.second).toFixed(6) + ' turns');
check('and nothing past two is kept', Math.abs(L5.laps - 2) < 1e-9 && L5.first.length + L5.second.length < 260,
      L5.laps.toFixed(3) + ' laps swept');
check('the two meet at the boundary', L5.first[L5.first.length - 1] === L5.second[0]);
/* Eccentric, and sampled unevenly - steps are adaptive in the predictor -
 * so counting points or time would put the cut in the wrong place. */
var ecc = ringPts(4, 90, 0.6).filter(function (p, i) { return i % 3 === 0 || (i % 90) > 40; });
var Le = Sim.splitLaps(ecc), last = Le.first[Le.first.length - 1];
check('an eccentric, unevenly sampled orbit still cuts at a full turn',
      Math.abs(Math.atan2(last.y / 0.95, last.x)) < 0.01 && Math.abs(sweptOf(Le.first) - 1) < 1e-6, 'cut at ' + (Math.atan2(last.y / 0.95, last.x) * 180 / Math.PI).toFixed(1) + ' deg');
var shortP = ringPts(1, 100, 0).slice(0, 60);
var Ls = Sim.splitLaps(shortP);
check('less than a lap is all solid', Ls.first.length === 60 && Ls.second.length === 0);
var fall = [];
for (var fi = 0; fi < 50; fi++) fall.push({ x: 7000 - fi * 100, y: 0, z: 0 });
check('a straight fall (no sweep) is all lap one', Sim.splitLaps(fall).first.length === 50);
var msrc = fs.readFileSync(path.join(ROOT, 'src', 'main.js'), 'utf8');
check('both integrated paths are drawn through the splitter',
      /drawLaps\(ctx, cam, G\.trajectory\.points/.test(msrc) && /drawLaps\(ctx, cam, G\.nodeAfter\.points/.test(msrc));
check('the impact mark is still drawn off the whole horizon', /G\.trajectory\.impact\.rel/.test(msrc));

/* ---- 5. THE PLUME ---------------------------------------------------- */
console.log('--- the player plume comes out of her own engines ---');
var ctxStub = new Proxy({}, { get: function (t, k) {
  if (k in t) return t[k];
  return function () { return { addColorStop: function () {} }; };
}, set: function (t, k, v) { t[k] = v; return true; } });
var camStub = { project: function (p) { return { x: p.x, y: p.y, scale: 1, z: 1 }; }, eye: { x: 0, y: 0, z: -10 } };
var badP = [];
Object.keys(C.HULLS).forEach(function (id) {
  var shp = shipOf(id), mesh = R.hullPreviewMesh(id, shp);
  var want = (R.nozzlesOf(mesh) || []).length || 1;
  var got = R.drawShipExhaust(ctxStub, camStub, shp, R.hullLength(shp), 1, 'courier', null, 0, mesh);
  if (got !== want) badP.push(id + ' ' + got + '/' + want);
});
check('for every hull, the plumes drawn are its mesh\'s nozzles', !badP.length, badP.join('; ') || Object.keys(C.HULLS).length + ' hulls');
var crw = shipOf('crawler');
check('the Crawler fires six', (R.nozzlesOf(R.hullPreviewMesh('crawler', crw)) || []).length === 6);
check('main.js hands the player plume her drawn hull',
      /'courier', G\.ship\.thrust, performance\.now\(\) \/ 1000, playerPlumeMesh\(G\.ship\)\)/.test(msrc) &&
      /Render\.hullPreviewMesh\(\(ship && ship\.hullId\) \|\| 'talon', ship\)/.test(msrc));

/* ---- 6. THE SCANNER ---------------------------------------------------- */
console.log('--- the scanner: the globe zooms; contacts have their own ink ---');
var Rs = [0, 1, 2, 3].map(function (z) { return Scr.scanGlobeView({ zoom: z, sweep: 1 }, null, 360, 180, 40, 100, 720, 360); });
check('the globe\'s radius scales with the zoom',
      Rs.every(function (v, i) { return Math.abs(v.R - Rs[0].R * Scr.SCAN_ZOOMS[i]) < 1e-9; }),
      Rs.map(function (v) { return v.R; }).join(', '));
check('and is clipped to the map rectangle',
      Rs.every(function (v) { return v.clip.x >= 40 && v.clip.y >= 100 && v.clip.x + v.clip.w <= 760 && v.clip.y + v.clip.h <= 460; }));
check('zoomed about the point facing you: the centre stays put',
      Rs.every(function (v) { return v.cx === Rs[0].cx && v.cy === Rs[0].cy && v.yaw === Rs[0].yaw; }));
check('the cutaway\'s gravity contacts are an ink no layer uses', Scr.intContactClash() > 90,
      'nearest layer ' + Scr.intContactClash().toFixed(0) + ' apart in RGB');

/* ---- 7. THE CLOUDS ------------------------------------------------------ */
console.log('--- the weather layer draws clouds, cyclones as spirals ---');
var wb = null, wsys = null;
for (var s2 = 0; s2 < 40 && !wb; s2++) {
  var sy2 = Gen.generateSystem(gal.stars[s2].seed, Galaxy.systemOpts(gal, gal.stars[s2]));
  sy2.bodies.forEach(function (b) { if (!wb && (b.type === 'terran' || b.type === 'ocean') && W.climateOn(b)) { wb = b; wsys = sy2; } });
}
var dirs = Sv.skyDirs(wb), map = null, tW = 0;
for (var h = 0; h < 200; h++) {
  tW = 86400 * 40 + h * 3600;
  map = W.skyMap(wb, wsys, tW, dirs);
  if (map && map.cyclones.length) break;
}
check('a sky with a cyclone in it', !!map && map.cyclones.length > 0, wb.name + ', ' + (map ? map.cyclones.length : 0) + ' storms');
var nonEmpty = 0, below = 0;
for (var i = 0; i < map.cover.length; i++) { if (map.cover[i] > 0.05) nonEmpty++; if (map.cover[i] + 1e-6 < map.cloud[i]) below++; }
check('cloud cover is there', nonEmpty > map.cover.length * 0.05, Math.round(nonEmpty / map.cover.length * 100) + '% of the sky');
check('and never less than the deck under it', below === 0);
var inS = 0, nIn = 0, calm = 0, nCalm = 0;
for (i = 0; i < dirs.length; i++) {
  var dd = dirs[i], near = Infinity, nearR = 1;
  map.cyclones.forEach(function (cy) {
    var ang = Math.acos(Math.max(-1, Math.min(1, dd.x * cy.c.x + dd.y * cy.c.y + dd.z * cy.c.z)));
    if (ang / cy.r < near) { near = ang / cy.r; nearR = cy.r; }
  });
  if (near < 0.6) { inS += map.cover[i]; nIn++; }
  else if (near > 3) { calm += map.cover[i]; nCalm++; }
}
check('under a cyclone is cloudier than calm air', nIn > 0 && inS / nIn > calm / nCalm,
      (inS / Math.max(1, nIn)).toFixed(2) + ' vs ' + (calm / Math.max(1, nCalm)).toFixed(2));
var again = W.skyMap(wb, wsys, tW, dirs), same = true;
for (i = 0; i < map.cover.length; i++) if (again.cover[i] !== map.cover[i]) { same = false; break; }
check('the same world and hour is the same cover', same);
var ssrc = fs.readFileSync(path.join(ROOT, 'src', 'screens.js'), 'utf8');
check('the weather layer paints the cover', /sky\.cover \? \(sky\.cover\[i00\]/.test(ssrc));

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
