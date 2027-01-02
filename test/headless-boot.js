/* headless-boot.js - the real main.js, booted under node with a clock the
 * test owns (2026-12-12, from the clock hunt's harness, itself after
 * test/rampride.test.js). Not a test: required by the ones that need the
 * whole game running - H.start(), H.frame(ms), H.key(k), H.G.
 * `performance.now()` is H.clock, so a test can sit in a menu for thirty
 * "seconds" without waiting for them. */
var path = require('path');
var ROOT = path.resolve(__dirname, '..').replace(/\\/g, '/');
var listeners = {}, rafQueue = [], H = { clock: 0 };
/* FRAMES NOBODY READS NEED NOT BE DRAWN (2026-12-29). A play test cranks
 * H.frame hundreds of times to let the game's time pass and then reads
 * one screen; the drawing of all the others went into this stub and was
 * thrown away, and it was close to half of what such a test cost. A test
 * that sets H.lazy = true has a frame updated and its drawing OWED
 * (main.js, G.skipDraw), and paid the moment the harness can tell that
 * somebody is looking:
 *
 *   - a read of H.texts, H.calls or H.textBoxes;
 *   - any key, click or other event, since a click lands on what the last
 *     draw laid out;
 *   - every DRAW_EVERY-th frame in a row regardless, so a state that
 *     throws only when drawn is still met, at an eighth of the price.
 *
 * IT IS ASKED FOR, FILE BY FILE, AND NOT THE RULE, and that was measured.
 * Made the rule, 23 of the 75 files that boot through here came out
 * different, 19 of them red and 4 passing with other numbers: they read
 * what drawing leaves behind by roads the harness cannot see - their own
 * counters wrapped round the canvas (fieldswitch: '0 strokes'), a hit
 * box off Screens (clipboard, fleetdesk), the camera the draw aims
 * (gravkey), the GL queue (glquiet). Those failed loudly; the fear is
 * the one that would pass quietly, a 'nothing is drawn here' that is
 * true because nothing was drawn. So a file is switched over only where
 * the saving was worth having AND its whole output, every line and every
 * number in it, came out the same both ways (MANIFEST_DRAW_OWED=1 turns
 * it on for any file, to make that comparison; MANIFEST_DRAW_ALL=1 turns
 * it off for all). Before switching another file over, do the same.
 *
 * An owed frame is drawn from the state its update left, which is what
 * it would have drawn - unless the test changed the game by hand in
 * between (H.G.panel = 3, then a read), where it draws the changed game:
 * call H.draw() before the change if the old picture is the point. */
var DRAW_EVERY = 8, owedRun = 0, kept = { texts: [], calls: {}, textBoxes: [] };
function payDraw() { if (H.G && H.G.drawOwed) H.G.drawNow(); }
['texts', 'calls', 'textBoxes'].forEach(function (k) {
  Object.defineProperty(H, k, { enumerable: true,
    get: function () { payDraw(); return kept[k]; },
    set: function (v) { kept[k] = v; } });
});
function listen(n, fn) {
  (listeners[n] = listeners[n] || []).push(function () { payDraw(); return fn.apply(this, arguments); });
}
function noop() {}
/* WHERE THE TEXT LANDS (2026-12-20). Astra, of the ordnance page: "text
 * should never clip over itself". H.texts only ever held the strings, so
 * nothing could ask whether two of them were drawn on top of each other.
 * With H.boxes = true (set before the frame) every fillText is also kept
 * as a rectangle in canvas pixels - H.textBoxes: { s, x0, y0, x1, y1, px,
 * zone } - through the same translate/scale, rectangular clip and
 * save/restore a browser would apply, and a later opaque fillRect or
 * clearRect takes away what it covers, as paint does. A glyph is taken as
 * 0.6 em wide (Menlo and DejaVu Mono; Consolas is 0.55), and with H.boxes
 * on, measureText answers by the same rule, so a line the page wrapped to
 * fit is not then reported as too wide. Off, nothing here changes what the
 * stub did before: the tests that count calls and read H.texts see the
 * same numbers. Rotated text is not boxed (its rectangle would be a lie). */
var GLYPH = 0.6;
var draw = { tx: 0, ty: 0, sx: 1, sy: 1, rot: false, clip: null, path: null, stack: [] };
function fontPx(f) { var m = /(\d+(?:\.\d+)?)px/.exec(String(f || '')); return m ? +m[1] : 10; }
function devRect(x, y, w, h) {
  var x0 = draw.tx + x * draw.sx, y0 = draw.ty + y * draw.sy, x1 = draw.tx + (x + w) * draw.sx, y1 = draw.ty + (y + h) * draw.sy;
  return { x0: Math.min(x0, x1), y0: Math.min(y0, y1), x1: Math.max(x0, x1), y1: Math.max(y0, y1) };
}
function opaque(t) {
  if (!((t.globalAlpha === undefined ? 1 : t.globalAlpha) > 0.6)) return false;
  var c = String(t.fillStyle || '');
  var m = /rgba\([^)]*,\s*([0-9.]+)\s*\)/.exec(c);
  if (m) return +m[1] > 0.6;
  if (/^#[0-9a-f]{8}$/i.test(c)) return parseInt(c.slice(7), 16) > 153;
  return /^#|^rgb\(/.test(c);
}
/* Paint over: a box wholly under the rectangle goes; one it crosses the
 * full height or width of is cut back to what still shows. */
function cover(r) {
  if (!kept.textBoxes) return;
  kept.textBoxes = kept.textBoxes.filter(function (b) {
    if (r.x1 <= b.x0 || r.x0 >= b.x1 || r.y1 <= b.y0 || r.y0 >= b.y1) return true;
    var fullH = r.y0 <= b.y0 + 0.5 && r.y1 >= b.y1 - 0.5, fullW = r.x0 <= b.x0 + 0.5 && r.x1 >= b.x1 - 0.5;
    if (fullH && fullW) return false;
    if (fullH) { if (r.x0 <= b.x0) b.x0 = r.x1; else if (r.x1 >= b.x1) b.x1 = r.x0; else return true; }
    else if (fullW) { if (r.y0 <= b.y0) b.y0 = r.y1; else if (r.y1 >= b.y1) b.y1 = r.y0; else return true; }
    return b.x1 - b.x0 > 1 && b.y1 - b.y0 > 1;
  });
}
function boxText(t, s, x, y) {
  s = String(s);
  if (draw.rot || !s.trim() || !((t.globalAlpha === undefined ? 1 : t.globalAlpha) > 0.05)) return;
  var px = fontPx(t.font), w = s.length * px * GLYPH, al = t.textAlign || 'start', bl = t.textBaseline || 'alphabetic';
  var lx = al === 'center' ? x - w / 2 : (al === 'right' || al === 'end') ? x - w : x;
  var ty = bl === 'top' || bl === 'hanging' ? y : bl === 'middle' ? y - px * 0.5 : bl === 'bottom' || bl === 'ideographic' ? y - px : y - px * 0.8;
  var b = devRect(lx, ty, w, px);
  if (draw.clip) {
    b.x0 = Math.max(b.x0, draw.clip.x0); b.y0 = Math.max(b.y0, draw.clip.y0);
    b.x1 = Math.min(b.x1, draw.clip.x1); b.y1 = Math.min(b.y1, draw.clip.y1);
    if (b.x1 - b.x0 < 1 || b.y1 - b.y0 < 1) return;
  }
  b.s = s; b.px = px * Math.abs(draw.sy); b.zone = H.zone || null;
  b.ink = String(t.fillStyle || '');       // its colour (2027-01-01: the yard's green and red numbers)
  (kept.textBoxes = kept.textBoxes || []).push(b);
}
var KEPT = ['font', 'textAlign', 'textBaseline', 'globalAlpha', 'fillStyle'];
var boxOps = {
  save: function (t) { var o = { tx: draw.tx, ty: draw.ty, sx: draw.sx, sy: draw.sy, rot: draw.rot, clip: draw.clip, p: {} };
    KEPT.forEach(function (k) { o.p[k] = t[k]; }); draw.stack.push(o); },
  restore: function (t) { var o = draw.stack.pop(); if (!o) return;
    draw.tx = o.tx; draw.ty = o.ty; draw.sx = o.sx; draw.sy = o.sy; draw.rot = o.rot; draw.clip = o.clip;
    KEPT.forEach(function (k) { t[k] = o.p[k]; }); },
  translate: function (t, x, y) { draw.tx += x * draw.sx; draw.ty += y * draw.sy; },
  scale: function (t, x, y) { draw.sx *= x; draw.sy *= (y === undefined ? x : y); },
  rotate: function (t, a) { if (a) draw.rot = true; },
  setTransform: function (t, a, b, c, d, e, f) {
    if (typeof a === 'object' && a) { f = a.f; e = a.e; d = a.d; c = a.c; b = a.b; a = a.a; }
    draw.sx = a === undefined ? 1 : a; draw.sy = d === undefined ? 1 : d; draw.tx = e || 0; draw.ty = f || 0; draw.rot = !!(b || c); },
  resetTransform: function () { draw.sx = draw.sy = 1; draw.tx = draw.ty = 0; draw.rot = false; },
  beginPath: function () { draw.path = null; },
  rect: function (t, x, y, w, h) { draw.path = draw.path === null ? devRect(x, y, w, h) : false; },
  clip: function () { var r = draw.path; if (!r) return;
    draw.clip = draw.clip ? { x0: Math.max(r.x0, draw.clip.x0), y0: Math.max(r.y0, draw.clip.y0), x1: Math.min(r.x1, draw.clip.x1), y1: Math.min(r.y1, draw.clip.y1) } : r; },
  fillRect: function (t, x, y, w, h) { if (opaque(t) && !draw.rot) cover(devRect(x, y, w, h)); },
  clearRect: function (t, x, y, w, h) { if (!draw.rot) cover(devRect(x, y, w, h)); }
};
var ctxStub = new Proxy({ globalAlpha: 1, canvas: null }, {
  get: function (t, k) {
    if (k in t) return t[k];
    if (k === 'measureText') return function (s) { return { width: String(s).length * (H.boxes ? fontPx(t.font) * GLYPH : 6.2) }; };
    if (k === 'createLinearGradient' || k === 'createRadialGradient') return function () { return { addColorStop: noop }; };
    if (k === 'createPattern') return function () { return null; };
    if (k === 'fillText') return function (s, x, y) { (kept.texts = kept.texts || []).push(String(s)); if (H.boxes) boxText(t, s, x, y); };
    return function () {
      kept.calls[k] = (kept.calls[k] || 0) + 1;
      if (H.boxes && boxOps[k]) boxOps[k].apply(null, [t].concat([].slice.call(arguments)));
    };
  },
  set: function (t, k, v) { t[k] = v; return true; }
});
var canvasStub = { width: 1600, height: 900, style: {}, getContext: function () { return ctxStub; },
  addEventListener: listen,
  getBoundingClientRect: function () { return { left: 0, top: 0, width: 1600, height: 900, right: 1600, bottom: 900 }; } };
global.window = global; global.innerWidth = 1600; global.innerHeight = 900; global.devicePixelRatio = 1; global.__x = {
}; global.addEventListener = listen;
global.performance = { now: function () { return H.clock; } };
/* A test may set global.__bootSearch (e.g. '?design=orbit') before requiring
 * this, for the boot paths that read the query (2026-12-19). */
global.location = { hash: '#kawartha', search: global.__bootSearch || '' };
global.history = { replaceState: noop };
global.requestAnimationFrame = function (fn) { rafQueue.push(fn); return rafQueue.length; };
global.document = { readyState: 'complete', getElementById: function () { return canvasStub; }, addEventListener: noop };
global.prompt = function () { return 'kawartha'; };
var store = {};
global.localStorage = { getItem: function (k) { return store[k] === undefined ? null : store[k]; },
  setItem: function (k, v) { store[k] = String(v); }, removeItem: function (k) { delete store[k]; } };
var mods = ('logo,release,vec3,rng,slipspace,kepler,rings,rockshelf,rockwalk,survey,gravity,interior,claims,outposts,charts,wars,mining,economy,appeal,generate,galaxy,sim,scars,shotlook,combat,intercept,start,massdriver,crew,outside,systems,shieldbrake,fleet,construction,dressing,stationwalks,walkdress,walk,fabfloor,station-plans,stationplans,designer,cargokit-data,cargokit,navaldeck,consolekit,shipdeck,airlock,crewstation,tithe,tradeanalyser,tradingfirm,npcmodel,npc,portrait,people-data,rig,people,holdings,missions,fieldwork,intel,band,arcs,shiptrade,houses,captains,shipai,messages,favours,upkeep,journal,recap,legends,concourse,fixer,tutorial,rumours,dialogue,boarding,eva,arms,licence,stations,digs,comsats,milsats,aggression,hunters,sound,music,save,hulls,hullfit,port-sites,itemmodels,lore,catalogue,berthworks,render,weather,icons,screens,captain-stories').split(',');
(H.extra || []).concat(mods).forEach(function (m) { require(ROOT + '/src/' + m + '.js'); });
try { require(ROOT + '/src/ports.js'); } catch (e) {}
require(ROOT + '/src/mounts.js');
require(ROOT + '/src/glassview.js');
require(ROOT + '/src/throttle.js');
require(ROOT + '/src/starviewer.js');
require(ROOT + '/src/tube.js');
require(ROOT + '/src/wing.js');           // Follow me; on its own line for the same reason
require(ROOT + '/src/wingfight.js');      // Follow me, stage 2; on its own line for the same reason
require(ROOT + '/src/shiplife.js');       // what ships do when nobody is fighting; on its own line for the same reason
require(ROOT + '/src/shippod.js');        // the pod a lost ship leaves; on its own line for the same reason
require(ROOT + '/src/fleettrade.js');     // the fleet's Trade order; on its own line for the same reason, and before fleetdesk.js, which will ask it
require(ROOT + '/src/fleetdesk.js');      // on its own line: the list above is one line that every new file edits
require(ROOT + '/src/faults.js');         // where her damage is, aboard; on its own line for the same reason
['planedit', 'shipplans', 'customdeck', 'customhull', 'yarddesign', 'designerui'].forEach(function (m) { require(ROOT + '/src/' + m + '.js'); });   // the designer's other parts
require(ROOT + '/src/stationburn.js');
require(ROOT + '/src/landguide.js');      // likewise
require(ROOT + '/src/reentry.js');        // likewise
require(ROOT + '/src/descent.js');        // likewise
require(ROOT + '/src/plasma.js');         // likewise
require(ROOT + '/src/fullscreen.js');     // likewise; asleep unless the page says document.fullscreenEnabled
require(ROOT + '/src/wreck.js');          // likewise
require(ROOT + '/src/main.js');
H.W = global.window; H.G = H.W.Game; H.listeners = listeners;
H.frame = function (dt) {
  H.clock += (dt === undefined ? 16 : dt); var fn = rafQueue.pop(); rafQueue.length = 0; if (!fn) throw new Error('no raf');
  kept.texts = []; kept.calls = {}; kept.textBoxes = []; draw.tx = draw.ty = 0; draw.sx = draw.sy = 1; draw.rot = false; draw.clip = null; draw.path = null; draw.stack = []; if (H.boxes) ctxStub.globalAlpha = 1;
  /* Owed, unless it is this frame's turn to be drawn anyway (see the top). */
  var owe = (H.lazy || process.env.MANIFEST_DRAW_OWED) && !process.env.MANIFEST_DRAW_ALL && ++owedRun % DRAW_EVERY !== 0;
  H.G.skipDraw = owe; H.G.drawOwed = false;
  fn(H.clock);
  H.G.skipDraw = false;
};
/* Pay what is owed now: for a test about to change the game by hand. */
H.draw = payDraw;
H.key = function (k, shift) { listeners.keydown.forEach(function (f) { f({ key: k, shiftKey: !!shift, preventDefault: noop, stopPropagation: noop }); }); };
H.keyup = function (k) { (listeners.keyup || []).forEach(function (f) { f({ key: k, shiftKey: false, preventDefault: noop }); }); };
H.start = function (seed) { H.G.newGame(seed || 'kawartha'); H.frame(); H.G.title = null; H.G.menu = null; H.G.panel = 0; H.G.paused = false; };
module.exports = H;
