/* weather-layer.test.js - the scanner's live WEATHER layer and its
 * forecast (2026-11-22).
 *
 *     node test/weather-layer.test.js
 *
 * Astra: "weather data should be shown in the planetary scan view" - a live
 * layer (cloud, storms, cyclones and their tracks, the wind) and a forecast
 * stepping it ahead, the sounder's grade gating how far. What this holds:
 *   - THE MAP IS THE SKY: Weather.skyMap at a place says exactly what the
 *     porthole's path (climateAt + sample) says there, so the scanner and
 *     the canopy cannot disagree; it is a pure function of the hour, and a
 *     forecast is that function at a later hour;
 *   - ITS GRID: Survey's sky cells cover the world once, at 2 degrees, and
 *     every survey cell falls in the one under it;
 *   - THE GRADE: no sounder, no forecast; grades forecast 3, 6, 12 hours;
 *   - A STORM HAS A NAME: each cyclone carries an id that stays the same
 *     hour to hour while it lives, so a track joins one storm and not two;
 *   - THE SCREEN: the layer is W, the forecast [ and ], it reads the sky
 *     only with a sounder fitted, never further than the grade, and the
 *     day's part of the climate is one function (dayAt_) for both paths.
 */
global.window = global.window || global;
var path = require('path'), fs = require('fs'), ROOT = path.join(__dirname, '..');
['vec3', 'rng', 'slipspace', 'kepler', 'economy', 'generate', 'rings', 'sim', 'weather', 'gl', 'survey']
  .forEach(function (m) { require(path.join(ROOT, 'src', m + '.js')); });
var W = global.Weather, GL = global.GLWorld, Gen = global.Gen, Sv = global.Survey;
var Galaxy = require(path.join(ROOT, 'src', 'galaxy.js'));
var scr = fs.readFileSync(path.join(ROOT, 'src', 'screens.js'), 'utf8');
var wsrc = fs.readFileSync(path.join(ROOT, 'src', 'weather.js'), 'utf8');

var pass = 0, fail = 0;
function check(n, c, d) {
  if (c) { pass++; console.log('  ok   ' + n + (d ? '   ' + d : '')); }
  else { fail++; console.log('  FAIL  ' + n + (d ? '   ' + d : '')); }
}
var gal = Galaxy.build('kawartha'), body = null, sys = null, ocean = null, oSys = null;
for (var s = 0; s < 40 && (!body || !ocean); s++) {
  var sy = Gen.generateSystem(gal.stars[s].seed, Galaxy.systemOpts(gal, gal.stars[s]));
  sy.bodies.forEach(function (b) {
    if (!body && b.type === 'terran' && W.climateOn(b)) { body = b; sys = sy; }
    if (!ocean && b.type === 'ocean' && W.climateOn(b)) { ocean = b; oSys = sy; }
  });
}
ocean = ocean || body; oSys = oSys || sys;
function turn(v, k, a) {
  var c = Math.cos(a), si = Math.sin(a), kd = k.x * v.x + k.y * v.y + k.z * v.z;
  return { x: v.x * c + (k.y * v.z - k.z * v.y) * si + k.x * kd * (1 - c),
           y: v.y * c + (k.z * v.x - k.x * v.z) * si + k.y * kd * (1 - c),
           z: v.z * c + (k.x * v.y - k.y * v.x) * si + k.z * kd * (1 - c) };
}

/* ---- 1. THE MAP IS THE SKY ------------------------------------------- */
console.log('--- the map is the sky (' + body.name + ', ' + body.type + ') ---');
var t = 86400 * 40.3 + 1800, dirs = Sv.skyDirs(body), map = W.skyMap(body, sys, t, dirs);
check('a map comes back, one value a sky cell', map && map.cloud.length === dirs.length && dirs.length === Sv.SKY_LAT * Sv.SKY_LON,
      dirs.length + ' cells');
var sp = GL.spinOf(body, t), k = W.spinAxis(body), seed = W.hashSeed(body.id), worst = 0, n = 0, worstS = 0;
for (var i = 0; i < dirs.length; i += 53) {
  var nW = turn(dirs[i], k, sp.phase);
  var r = W.sample(nW, sp, seed, body.atmosphere.cloud, W.climateAt(body, sys, nW, t));
  worst = Math.max(worst, Math.abs(r.cloud - map.cloud[i])); worstS = Math.max(worstS, Math.abs(r.storm - map.storm[i])); n++;
}
check('and it says what climateAt + sample say at the same place', worst < 1e-4 && worstS < 1e-4,
      n + ' places, worst cloud ' + worst.toExponential(1) + ', storm ' + worstS.toExponential(1));
var again = W.skyMap(body, sys, t, dirs), same = true;
for (i = 0; i < map.cloud.length; i++) if (again.cloud[i] !== map.cloud[i] || again.storm[i] !== map.storm[i]) { same = false; break; }
check('the same hour twice is the same map', same);
var later = W.skyMap(body, sys, t + 6 * 3600, dirs), moved = 0;
for (i = 0; i < map.cloud.length; i++) moved += Math.abs(later.cloud[i] - map.cloud[i]);
check('six hours on, the sky has moved', moved / map.cloud.length > 0.02, 'mean change ' + (moved / map.cloud.length).toFixed(3));
var cov = 0; for (i = 0; i < map.cloud.length; i++) cov += map.cloud[i];
check('there is weather on it, and clear sky', cov / map.cloud.length > 0.03 && cov / map.cloud.length < 0.97,
      'cover ' + (cov / map.cloud.length).toFixed(2));
var t0 = Date.now(); for (var rep = 0; rep < 5; rep++) W.skyMap(body, sys, t + 60 * (rep + 1), dirs); var per = (Date.now() - t0) / 5;
check('a map, once the climate is kept, is cheap enough to redraw twice a second', per < 150, per.toFixed(0) + ' ms');
check('an airless world has no sky to map', W.skyMap({ id: 'x', type: 'rock' }, sys, t, dirs) === null);

/* ---- 2. ITS GRID ------------------------------------------------------ */
console.log('--- the grid ---');
var hit = new Uint8Array(Sv.SKY_LAT * Sv.SKY_LON), okIdx = true;
for (var c = 0; c < Sv.NCELL; c++) { var kc = Sv.skyCell(c); if (kc < 0 || kc >= hit.length) { okIdx = false; break; } hit[kc]++; }
var full = true; for (i = 0; i < hit.length; i++) if (hit[i] !== Sv.SKY_STEP * Sv.SKY_STEP) { full = false; break; }
check('every survey cell falls in a sky cell, four to each', okIdx && full);
/* The sky cell's direction is its four survey cells' centre. */
var fr = Sv.spinFrame(body, 0), cS = Sv.cellOfLatLon(45 * Math.PI / 180 + 0.001, 1.0), dS = dirs[Sv.skyCell(cS)];
var latS = Math.asin(dS.x * fr.n.x + dS.y * fr.n.y + dS.z * fr.n.z) * 180 / Math.PI;
check('and the sky cell is where its survey cells are', Math.abs(latS - 45) < 2.1, latS.toFixed(2) + ' deg for a cell at 45');

/* ---- 3. THE GRADE ----------------------------------------------------- */
console.log('--- the grade ---');
check('forecast hours by grade are 0, 3, 6, 12', JSON.stringify(Sv.SKY_AHEAD) === '[0,3,6,12]');
check('no ship, no sounder: no forecast', Sv.skyAhead(null) === 0 && Sv.skyAhead({ fit: {} }) === 0);

/* ---- 4. A STORM HAS A NAME ------------------------------------------- */
console.log('--- a storm keeps its name (' + ocean.name + ') ---');
/* The game's weather is quick enough to watch (a low crosses ~6 degrees an
 * hour on a day-long world), so "the same storm" is "not a jump": two
 * different storms sharing a name would be tens of degrees apart. */
var ids = 0, unique = true, kept = 0, keptN = 0, jumps = 0, moves = [];
for (var h = 0; h < 60; h++) {
  var tt = 86400 * 12 + h * 3600, now = GL.spinOf(ocean, tt).cyclones || [], next = GL.spinOf(ocean, tt + 3600).cyclones || [];
  var seen = {};
  now.forEach(function (cy) {
    ids++;
    if (!cy.id || seen[cy.id]) unique = false;
    seen[cy.id] = 1;
    var nx = next.filter(function (q) { return q.id === cy.id; })[0];
    if (nx) {
      keptN++;
      var d = Math.acos(Math.min(1, cy.c.x * nx.c.x + cy.c.y * nx.c.y + cy.c.z * nx.c.z)) * 180 / Math.PI;
      moves.push(d);
      if (d < 20) kept++; else jumps++;
    }
  });
}
check('every cyclone has an id, none shared at one hour', ids > 50 && unique, ids + ' storm-hours');
check('an hour later the same id is the same storm, a little further on', keptN > 40 && jumps === 0,
      kept + ' of ' + keptN + ' moved under 20 degrees, median ' +
      (moves.sort(function (a, b) { return a - b; })[moves.length >> 1] || 0).toFixed(1) + ', most ' + (moves[moves.length - 1] || 0).toFixed(1));

/* ---- 5. THE SCREEN ---------------------------------------------------- */
console.log('--- the screen ---');
check('W is the weather layer, [ and ] the forecast', /key === 'w'\) \{ ui\.layer = 'wx'/.test(scr) &&
      /ui\.layer === 'wx' && \(key === '\[' \|\| key === '\]'\)/.test(scr));
check('the sky is read only with a sounder fitted', /ui\.layer === 'wx' && Sv\.skyNow && Sv\.sounderLevel\(G\.ship\) > 0 \? scanSky/.test(scr));
check('and the forecast never further than the grade', /ui\.ahead = Math\.max\(0, Math\.min\(most, ui\.ahead \| 0\)\)/.test(scr));
check('the button row is laid out to fit, spilling to a second row', /rowEnd = w - panelW - pad - 8/.test(scr));
check('the day is one function for the porthole and the map', /return dayAt_\(localHour\(body, sys, nWorld, t\), c\)/.test(wsrc) &&
      /c = dayAt_\(retro \? -h : h, c\)/.test(wsrc));

console.log('\n' + pass + ' passed, ' + fail + ' failed');
if (fail) process.exit(1);
