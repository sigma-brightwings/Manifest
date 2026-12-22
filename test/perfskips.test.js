/* perfskips.test.js — work the RX 540 was doing that nobody saw (2026-12-22).
 *
 *     node test/perfskips.test.js
 *
 * Each section pins one skip to the thing that makes it lossless.
 *
 * Astra, 2026-12-22, on the Crawler's RX 540: "anything that will speed up
 * the game ... is something we want to do. Especially if it barely changes
 * the look of planets at all." Below 3 km of eye height under a world's
 * own sky the planet shader takes the cloud deck off the ground (offG) and
 * every cloud term is multiplied by zero, so drawBodies now sends uCloud 0
 * there and the block is never run. Node cannot run the shader, so this
 * pins the two halves to each other: the JS test and the GLSL's own 3 km.
 */
global.window = global;
var GL = require('../src/gl.js');

var pass = 0, fail = 0;
function check(n, c, d) {
  if (c) { pass++; console.log('  ok   ' + n + (d ? '   ' + d : '')); }
  else { fail++; console.log('  FAIL  ' + n + (d ? '   ' + d : '')); }
}

var hidden = GL._cloudsHiddenBelowDeck;
check('the per-draw test is reachable', typeof hidden === 'function');

var R = 6371;
var world = { id: 'w1', radius: R, atmosphere: { rho0: 1.225, cloud: 0.6 } };
var other = { id: 'w2', radius: 1737, atmosphere: { rho0: 1.225, cloud: 0.6 } };
var bare = { id: 'w3', radius: 2000 };
var up = { x: 0, y: 0, z: 1 }, sun = { x: 1, y: 0, z: 0 };
function at(h) { return { rel: { x: 0, y: 0, z: -(R + h) } }; }   // centre minus eye

console.log('--- the ground sky decides ---');
GL.setGroundSky(null);
check('no ground sky: clouds always drawn', !hidden(world, at(0.01)));
GL.setGroundSky(world, up, sun);
check('on the ground under its sky: skipped', hidden(world, at(0.002)));
check('at 2.9 km: skipped', hidden(world, at(2.9)));
check('at 3.1 km: drawn (the fade toward 10 km starts here)', !hidden(world, at(3.1)));
check('at 40 km: drawn', !hidden(world, at(40)));
check('another world in the same frame keeps its clouds', !hidden(other, { rel: { x: 0, y: 0, z: -(1737 + 0.5) } }));
GL.setGroundSky(world, up, sun, null, 0);
check('a sky with no air in it (thin 0) does not count: uSkyA.w is 0 there', !hidden(world, at(0.5)));
GL.setGroundSky(bare, up, sun);
check('an airless world under its own black sky keeps the old path', !hidden(bare, { rel: { x: 0, y: 0, z: -2000.5 } }));
GL.setGroundSky(null);

console.log('--- the shader still says 3 km ---');
var src = GL.planetShaderSource();
check('offG is smoothstep(3.0, 10.0, eye height) under the ground sky',
      /float offG = uSkyA\.w > 0\.0 \? smoothstep\(3\.0, 10\.0, sqrt\(dot\(oc, oc\)\) - uWorldRadius\) : 1\.0;/.test(src));
check('the cloud block is gated on uCloud', src.indexOf('if (uCloud > 0.001) {') >= 0);
/* Every cloud term outside the block is zeroed by offG, so the skip is
 * lossless only while each of them still carries it. */
check('the deck mask carries offG', src.indexOf('mask *= offG;') >= 0);
check('the sunward mask (shadows) carries offG', /maskS = smoothstep\(thresh, thresh \+ [^;]*, clS\) \* offG;/.test(src));
check('the low layer carries offG', /lowM = smoothstep\(cutL, cutL \+ [^;]*, lowF\) \* offG;/.test(src));
check('the storms ride on the mask', /float storm = smoothstep\([^;]*\* mask;/.test(src));
check('uCloud is read nowhere else outside the block',
      (src.match(/uCloud/g) || []).length === 4, (src.match(/uCloud/g) || []).length + ' uses');

console.log('--- a star up close: the corners cost one test ---');
(function () {
  var SS = require('../src/starsurface.js');
  var m = SS.GLSL_GAME_MAIN || '';
  var cut = m.indexOf('if (!hit && rr > uPad) discard;'), lp = m.indexOf('loops(uSpin * ro');
  check('the game\'s star main is reachable', m.length > 0);
  check('past the corona a miss is discarded before the loops are traced', cut > 0 && lp > cut);
  check('a hit still returns before the corona test, as it always did',
        m.indexOf('if (hit) {') > lp && m.indexOf('return;', m.indexOf('if (hit) {')) < m.indexOf('float g = exp(-(rr - 1.0)'));
})();

console.log('--- the chart nobody sees, on foot ---');
(function () {
  var fs = require('fs'), path = require('path');
  var main = fs.readFileSync(path.join(__dirname, '../src/main.js'), 'utf8');
  var at = main.indexOf('function offscreenCtx(');
  var body = main.slice(at, main.indexOf('\n  }\n', at));
  check('offscreenCtx is still there', at > 0);
  check('its canvas is one pixel and never grown to the window',
        /offCanvas\.width = 1; offCanvas\.height = 1;/.test(body) && !/Math\.ceil\(w \* ps\)/.test(body));
  /* Lossless only while nothing reads it back. */
  check('nothing draws it anywhere or reads it back', (main.match(/offCanvas/g) || []).length === 6,
        (main.match(/offCanvas/g) || []).length + ' mentions');
})();

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
