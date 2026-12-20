/* headless-boot.js - the real main.js, booted under node with a clock the
 * test owns (2026-12-12, from the clock hunt's harness, itself after
 * test/rampride.test.js). Not a test: required by the ones that need the
 * whole game running - H.start(), H.frame(ms), H.key(k), H.G.
 * `performance.now()` is H.clock, so a test can sit in a menu for thirty
 * "seconds" without waiting for them. */
var path = require('path');
var ROOT = path.resolve(__dirname, '..').replace(/\\/g, '/');
var listeners = {}, rafQueue = [], H = { clock: 0, calls: {} };
function noop() {}
var ctxStub = new Proxy({ globalAlpha: 1, canvas: null }, {
  get: function (t, k) {
    if (k in t) return t[k];
    if (k === 'measureText') return function (s) { return { width: String(s).length * 6.2 }; };
    if (k === 'createLinearGradient' || k === 'createRadialGradient') return function () { return { addColorStop: noop }; };
    if (k === 'createPattern') return function () { return null; };
    if (k === 'fillText') return function (s) { (H.texts = H.texts || []).push(String(s)); };
    return function () { H.calls[k] = (H.calls[k] || 0) + 1; };
  },
  set: function (t, k, v) { t[k] = v; return true; }
});
var canvasStub = { width: 1600, height: 900, style: {}, getContext: function () { return ctxStub; },
  addEventListener: function (n, fn) { (listeners[n] = listeners[n] || []).push(fn); },
  getBoundingClientRect: function () { return { left: 0, top: 0, width: 1600, height: 900, right: 1600, bottom: 900 }; } };
global.window = global; global.innerWidth = 1600; global.innerHeight = 900; global.devicePixelRatio = 1; global.__x = {
}; global.addEventListener = function (n, fn) { (listeners[n] = listeners[n] || []).push(fn); };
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
var mods = ('logo,release,vec3,rng,slipspace,kepler,rings,rockshelf,rockwalk,survey,gravity,interior,claims,outposts,charts,wars,mining,economy,appeal,generate,galaxy,sim,scars,combat,intercept,start,massdriver,crew,outside,systems,fleet,construction,dressing,walk,station-plans,stationplans,designer,cargokit-data,cargokit,navaldeck,shipdeck,airlock,tithe,tradeanalyser,tradingfirm,npcmodel,npc,portrait,people-data,rig,people,holdings,missions,fieldwork,intel,band,arcs,shiptrade,houses,captains,shipai,messages,favours,upkeep,journal,recap,legends,concourse,fixer,tutorial,rumours,dialogue,boarding,eva,arms,licence,stations,digs,comsats,milsats,aggression,hunters,sound,save,hulls,hullfit,port-sites,itemmodels,lore,catalogue,render,weather,icons,screens,captain-stories').split(',');
(H.extra || []).concat(mods).forEach(function (m) { require(ROOT + '/src/' + m + '.js'); });
try { require(ROOT + '/src/ports.js'); } catch (e) {}
require(ROOT + '/src/main.js');
H.W = global.window; H.G = H.W.Game; H.listeners = listeners;
H.frame = function (dt) { H.clock += (dt === undefined ? 16 : dt); var fn = rafQueue.pop(); rafQueue.length = 0; if (!fn) throw new Error('no raf'); H.texts = []; H.calls = {}; fn(H.clock); };
H.key = function (k, shift) { listeners.keydown.forEach(function (f) { f({ key: k, shiftKey: !!shift, preventDefault: noop, stopPropagation: noop }); }); };
H.keyup = function (k) { (listeners.keyup || []).forEach(function (f) { f({ key: k, shiftKey: false, preventDefault: noop }); }); };
H.start = function (seed) { H.G.newGame(seed || 'kawartha'); H.frame(); H.G.title = null; H.G.menu = null; H.G.panel = 0; H.G.paused = false; };
module.exports = H;
