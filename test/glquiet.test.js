/* glquiet.test.js — nothing for the graphics card under a covered screen
 * (2026-12-22).
 *
 *     node test/glquiet.test.js
 *
 * Astra, on the Crawler's RX 540: "anything that will speed up the game
 * ... is something we want to do." The title card and the full-screen pages
 * cover the world, and the world was drawn behind them every frame anyway.
 * main.js now draws the world layer on the first covered frame and leaves
 * it alone after that (glQuietFrame / glFlush). Node has no WebGL, so the
 * world layer here is a stand-in that counts what it is asked to do.
 */
var H = require('./headless-boot.js');
var pass = 0, fail = 0;
function check(n, c, d) { if (c) { pass++; console.log('  ok   ' + n + (d ? '   ' + d : '')); } else { fail++; console.log('  FAIL ' + n + (d ? '   ' + d : '')); } }

H.start();
var G = H.G;

/* A world layer that is "available", records begin/end and the queue and
 * draw calls, and answers every other call with nothing. */
var n = { begin: 0, end: 0, queued: 0 };
var fake = new Proxy({ available: true }, {
  get: function (t, k) {
    if (k in t) return t[k];
    if (k === 'begin') return function () { n.begin++; };
    if (k === 'end') return function () { n.end++; };
    if (typeof k === 'string' && /^queue|^draw/.test(k)) return function () { n.queued++; return false; };
    return function () {};      // everything else: done, nothing to say
  }
});
var realGL = global.GLWorld;
global.GLWorld = fake;
function reset() { n.begin = 0; n.end = 0; n.queued = 0; }
function frames(k) { for (var i = 0; i < k; i++) H.frame(16); }

console.log('--- the title card ---');
G.title = { sel: 0, edit: null, note: null };
reset(); frames(1);
check('the first title frame clears the world layer once', n.begin === 1 && n.end === 1, n.begin + '/' + n.end);
reset(); frames(30);
check('every title frame after it leaves the world layer alone', n.begin === 0 && n.end === 0 && n.queued === 0,
      n.begin + '/' + n.end + ', ' + n.queued + ' queued');
check('and the title card is still drawn', (H.texts || []).some(function (s) { return /^seed "/.test(s); }),
      (H.texts || []).slice(0, 4).join(' | '));

console.log('--- a resize draws it once more ---');
var w0 = global.innerWidth;
global.innerWidth = 1280;
(H.listeners.resize || []).forEach(function (f) { f({}); });
reset(); frames(3);
check('the frame after a resize is drawn, then the layer is quiet again', n.begin === 1 && n.end === 1, n.begin + '/' + n.end);
global.innerWidth = w0;
(H.listeners.resize || []).forEach(function (f) { f({}); });
G.title = null;

console.log('--- a full-screen page ---');
G.panel = 2;                // any instrument page that is not the orbit map
var mapPage = G.panel;
reset(); frames(1);
var firstBegin = n.begin, firstEnd = n.end;
reset(); frames(20);
check('the first page frame is drawn as before (begun and flushed)', firstBegin === 1 && firstEnd === 1,
      firstBegin + '/' + firstEnd);
check('later page frames leave the world layer alone', n.begin === 0 && n.end === 0, n.begin + '/' + n.end);
G.panel = 0;

console.log('--- leaving the page forgets the key ---');
var flew = true;
try { frames(1); } catch (e) { flew = false; }
check('a flying frame in between runs', flew);
G.panel = mapPage;
reset(); frames(1);
check('a page opened again draws its first frame again', n.begin === 1 && n.end === 1, n.begin + '/' + n.end);
G.panel = 0;

global.GLWorld = realGL;
console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
