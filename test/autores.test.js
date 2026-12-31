/* autores.test.js — auto resolution (2026-12-22).
 *
 *     node test/autores.test.js
 *
 * Astra's pick for the Crawler (a Latitude 5424 with an RX 540): let the
 * game choose the render scale. The fourth choice on the Options row moves
 * G.renderScale between 100%, 75% and 50% by how fast the frames come
 * (main.js, AUTO RESOLUTION). The frames here are the game's own frame
 * loop, run headless, with the time between them set by the test, so a
 * "slow machine" is just frames 25 ms apart.
 *
 * What this holds to:
 *   - off unless chosen, and the three fixed choices are where they were;
 *   - slow frames step it down, one step at a time, and no lower than 50%;
 *   - fast frames step it back up, after a wait that doubles each time a
 *     step up turns out too much;
 *   - frames between the two speeds move nothing;
 *   - a frame late enough to be a load, the title card and the pages are
 *     not judged;
 *   - the backing store really follows the scale (that is the saving), and
 *     the choice is kept for the next start.
 */
var H = require('./headless-boot.js');
H.lazy = true;   // frames nobody reads are not drawn: measured for this file, see headless-boot.js (2026-12-29)
var pass = 0, fail = 0;
function check(n, c, d) { if (c) { pass++; console.log('  ok   ' + n + (d ? '   ' + d : '')); } else { fail++; console.log('  FAIL ' + n + (d ? '   ' + d : '')); } }

H.start();
var G = H.G, A = G.autoRes, K = A.K;
var canvas = global.document.getElementById('view');
function frames(ms, seconds) { var n = Math.ceil(seconds * 1000 / ms); for (var i = 0; i < n; i++) H.frame(ms); }
var SLOW_MS = 25, FAST_MS = 16, MID_MS = 19;   // 40, 62 and 52 frames a second

console.log('--- the numbers ---');
check('slow is under 48 frames a second, fast over 56', Math.abs(K.SLOW - 1 / 48) < 1e-12 && Math.abs(K.FAST - 1 / 56) < 1e-12);
check('the test\'s three speeds sit where they should', SLOW_MS / 1000 > K.SLOW && FAST_MS / 1000 < K.FAST &&
      MID_MS / 1000 < K.SLOW && MID_MS / 1000 > K.FAST);
check('the steps are the row\'s own three', K.SCALES.join(',') === '1,0.75,0.5');

console.log('--- off unless chosen ---');
check('auto is off on a new machine', G.renderAuto === false && G.renderScale === 1);
frames(SLOW_MS, K.SETTLE + K.DOWN * 3);
check('slow frames leave a fixed scale alone', G.renderScale === 1);

console.log('--- the Options row ---');
/* The row, found by its label in the Options page the pause menu opens. */
function scaleRow() {
  var rows = (G.optionRows && G.optionRows()) || null;
  if (!rows) return null;
  for (var i = 0; i < rows.length; i++) if (rows[i].label === 'Render scale') return rows[i];
  return null;
}
var row = scaleRow();
check('the row is reachable for the test', !!row);
if (row) {
  check('it offers the three steps and then auto', row.options.length === 4 &&
        /^100%/.test(row.options[0]) && /^75%/.test(row.options[1]) && /^50%/.test(row.options[2]) && /^Auto/.test(row.options[3]),
        row.options.join(' | '));
  row.set(3);
  check('choosing auto turns it on', G.renderAuto === true && row.get() === 3);
  check('...and keeps the choice for next time', global.localStorage.getItem('psg1|renderScale') === 'auto');
}

console.log('--- slow frames step it down ---');
var full = canvas.width;
frames(SLOW_MS, K.SETTLE + K.DOWN + 0.2);
check('one step down after ' + K.DOWN + ' s of slow frames', G.renderScale === 0.75, String(G.renderScale));
check('...and the backing store shrinks with it', canvas.width === Math.floor(full * 0.75), canvas.width + ' of ' + full);
frames(SLOW_MS, K.SETTLE + K.DOWN + 0.2);
check('a second step down if they stay slow', G.renderScale === 0.5, String(G.renderScale));
frames(SLOW_MS, (K.SETTLE + K.DOWN) * 3);
check('...and no lower than 50%', G.renderScale === 0.5);

console.log('--- fast frames step it back up ---');
var s0 = A.state();
frames(FAST_MS, K.SETTLE + K.UP - 0.5);
check('not before the wait', G.renderScale === 0.5);
frames(FAST_MS, 1);
check('one step up after ' + K.UP + ' s of fast frames', G.renderScale === 0.75, String(G.renderScale));
/* That step was too much: slow again at once. */
frames(SLOW_MS, K.SETTLE + K.DOWN + 0.2);
check('a step up that turns out too much is undone', G.renderScale === 0.5);
check('...and the next wait is twice as long', A.state().wait === K.UP * 2, A.state().wait + ' s');
frames(FAST_MS, K.SETTLE + K.UP + 1);
check('so the old wait no longer brings it up', G.renderScale === 0.5);
frames(FAST_MS, K.UP);
check('the doubled one does', G.renderScale === 0.75);
frames(FAST_MS, K.SETTLE + A.state().wait + 1);
check('and once it holds, on up to native', G.renderScale === 1, String(G.renderScale));

console.log('--- between the speeds nothing moves ---');
var moves = A.state().moves;
frames(MID_MS, 40);
check('52 frames a second for 40 s moves nothing', A.state().moves === moves && G.renderScale === 1);

console.log('--- what is not judged ---');
frames(SLOW_MS, K.DOWN - 0.4);
H.frame(K.HITCH * 1000 + 100);
frames(SLOW_MS, K.DOWN - 0.4);
check('a frame late enough to be a load starts the count again', G.renderScale === 1);
G.panel = 2;                 // an instrument page, not the orbit map
frames(SLOW_MS, (K.SETTLE + K.DOWN) * 2);
check('a full-screen page is not judged', G.renderScale === 1);
G.panel = 0;
G.title = { sel: 0, edit: null, note: null };
frames(SLOW_MS, (K.SETTLE + K.DOWN) * 2);
check('nor is the title card', G.renderScale === 1);
G.title = null;
frames(SLOW_MS, K.DOWN + 0.4);
check('back in flight, slow frames count again', G.renderScale === 0.75);

console.log('--- a fixed choice turns it off ---');
if (row) {
  row.set(0);
  check('choosing 100% turns auto off and goes native', G.renderAuto === false && G.renderScale === 1 && row.get() === 0);
  frames(SLOW_MS, (K.SETTLE + K.DOWN) * 2);
  check('...and slow frames leave it there', G.renderScale === 1);
  check('...and the stored choice is the number again', global.localStorage.getItem('psg1|renderScale') === '1');
}

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
