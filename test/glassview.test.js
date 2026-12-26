/* glassview.test.js - the filters on the cockpit glass (2026-12-24).
 *
 *     node test/glassview.test.js
 *
 * Astra pointed out on 2026-12-23 that the laminated glass had no
 * false-colour view to switch on, and on 2026-12-24 asked for one key that
 * steps the cockpit through every filter the star view has. The pressing is
 * done through the real main.js; the picture itself needs a graphics card,
 * so here it is the numbers handed to it.
 *
 *   1. one list, shared with the star view, and both new filters in it;
 *   2. what each fit opens, and the laminate by itself;
 *   3. the key: steps, skips, holds back to plain sight, says why not;
 *   4. where it works and where it does not;
 *   5. the key can be moved, and cannot be put on top of anything;
 *   6. the lights: what glows in what;
 *   7. the pointer to the strongest thing out of view;
 *   8. it leaves the field lines and the frame's order alone;
 *   9. close to a star, nothing white is drawn over it.
 */
'use strict';
var H = require('./headless-boot.js');
var fs = require('fs'), path = require('path');
var G = H.G, V = global.V, GV = global.GlassView, SV = global.StarViewer, M = global.Mounts;
var DL = require('../src/devlaunch.js') && global.DevLaunch;
var pass = 0, fail = 0;
function check(n, c, d) {
  if (c) { pass++; console.log('  ok   ' + n + (d !== undefined ? '   ' + d : '')); }
  else { fail++; console.log('  FAIL  ' + n + (d !== undefined ? '   ' + d : '')); }
}
function key(k, o) {
  o = o || {};
  H.listeners.keydown.forEach(function (f) { f({ key: k, code: o.code || '', repeat: !!o.repeat, shiftKey: !!o.shift, ctrlKey: !!o.ctrl, preventDefault: function () {}, stopPropagation: function () {} }); });
  if (!o.held) H.keyup(k);
}
function press(k, o) { var had = global.GLWorld; global.GLWorld = { available: card }; try { key(k, o); } finally { global.GLWorld = had; } }
function tap(o) { G.message = ''; press('~', Object.assign({ code: 'Backquote', shift: true }, o || {})); }
/* There is no graphics card in node. The key asks whether there is one, so
 * it is told yes while a key is down and the frames go on without. */
var card = true;
function ship(items, docked) {
  DL.apply(G, DL.normalize({ seed: 'kawartha', where: { kind: docked ? 'docked' : 'orbit', radii: 1.7, pose: 'seat' },
    ship: { hull: 'longhaul' }, fit: { standard: true, stock: true, items: items, force: true }, crew: { mode: 'none' } }), global.GameDev, { fresh: true });
  G.title = null; G.menu = null; G.tutorial = null; G.panel = 0; G.viewMode = 'cockpit'; G.walk = null; G.eva = null; G.station = null;
  G.glassView = 0; G.viewKey = null; G.mountKeys = null; G.message = ''; G.showHelp = false;
}
function said(re) { return re.test(String(G.message || '')); }
function views() { return GV.canList(G.ship).map(function (m) { return m.mode; }); }

H.start('kawartha');
console.log('--- 1. one list ---');
check('the seat steps through the star view\'s own list', GV.modeOf(3) === SV.MODES.filter(function (m) { return m.mode === 3; })[0]);
check('H-gamma and ultraviolet are in it, for both', !!GV.modeOf(7) && !!GV.modeOf(8), SV.MODES.map(function (m) { return m.label; }).join(' '));
check('every filter but white has a grade, in the order of its colours',
      SV.MODES.every(function (m) { return !m.mode || (GV.GRADE[m.mode] && GV.what(m.mode)); }) && !GV.GRADE[0]);
var sh = fs.readFileSync(path.join(__dirname, '../src/starsurface.js'), 'utf8');
function glsl(n) { var m = new RegExp('const vec3 ' + n + '\\s*= vec3\\(([^)]*)\\)').exec(sh); return m ? m[1].split(',').map(Number).join() : ''; }
check('and its colour is the surface shader\'s, so a star and the world beside it agree',
      glsl('TINT_HA') === GV.GRADE[3].tint.join() && glsl('TINT_HG') === GV.GRADE[7].tint.join() && glsl('TINT_CAK') === GV.GRADE[2].tint.join() &&
      glsl('TINT_NIR') === GV.GRADE[1].tint.join() && glsl('TINT_UV') === GV.GRADE[8].tint.join());

console.log('--- 2. what each fit opens ---');
ship([]); check('nothing fitted, nothing but plain sight', views().join() === '0', views().join());
ship(['hullscan']); check('a hull scanner opens infrared, both hydrogen lines and calcium', views().join() === '0,1,3,7,2', views().join());
ship(['combatscan']); check('a combat scanner adds Doppler', views().join() === '0,1,3,7,2,4', views().join());
ship(['combatanalyser']); check('the combat analyser adds ultraviolet and X-rays', views().join() === '0,1,3,7,2,8,4,5', views().join());
ship(['magnetometer']); check('a magnetometer opens the field view', views().join() === '0,6', views().join());
ship(['hardlaminate']); check('the laminate opens ultraviolet and X-rays by itself', views().join() === '0,8,5', views().join());
check('but not on the galaxy map, where the star is light years off the glass', !SV.allowed(GV.modeOf(5), SV.gearOf(G.ship)));

console.log('--- 3. the key ---');
ship([]); tap();
check('with nothing fitted it stays plain, and says what to buy', G.glassView === 0 && said(/laminate/) && said(/hull scanner/) && said(/magnetometer/), G.message);
ship(['hardlaminate', 'magnetometer']); var seen = [];
for (var i = 0; i < 4; i++) { tap(); seen.push(G.glassView); }
check('it steps over what she cannot see, and round to plain sight', seen.join() === '8,5,6,0', seen.join());
check('back at plain sight it says what would add more', said(/Plain sight/) && said(/hull scanner/), G.message);
tap(); check('each view says what to look for', said(/UV 160nm/) && said(/drives/), G.message);
tap({ held: true }); tap({ repeat: true, held: true }); tap({ repeat: true });
check('held, it goes straight back to plain sight and stays there', G.glassView === 0 && said(/^Plain sight$|^$/), G.message);
key('`', { code: 'Backquote' }); check('` alone is still the station cutaway', G.glassView === 0);
tap(); tap(); G.ship.slots = {}; G.ship.filters = {};
check('sell what it needed and the view goes with it', GV.current(G) === 0);

console.log('--- 4. where it works ---');
ship(['hardlaminate']); G.viewMode = 'orbit'; tap();
check('from outside it says the filters are on the glass', G.glassView === 0 && said(/cockpit glass/), G.message);
G.viewMode = 'cockpit'; G.panel = 4; tap(); check('on a screen it does nothing', G.glassView === 0); G.panel = 0;
G.lsConsole = { sel: 0 }; tap(); check('nor at the systems console', G.glassView === 0); G.lsConsole = null;
G.showHelp = true; tap(); check('nor with help up', G.glassView === 0); G.showHelp = false;
card = false; tap();
check('with no graphics card layer it says so', G.glassView === 0 && said(/graphics card/), G.message); card = true;
ship(['hardlaminate'], true); tap(); check('at a berth it works', G.glassView === 8);

console.log('--- 5. moving the key ---');
ship(['hardlaminate']);
check('out of the box it is Shift+`', GV.words(G) === 'Shift+`');
function ev(k, code, shift) { return { key: k, code: code, shiftKey: !!shift }; }
[['a flight key', ev('b', 'KeyB')], ['field lines', ev('V', 'KeyV', true)], ['a missile mount', ev('PageUp', 'PageUp')],
 ['a mount with Shift', ev('PageUp', 'PageUp', true)], ['the power board', ev('!', 'Digit1', true)], ['a page', ev('6', 'Digit6')]].forEach(function (t) {
  var r = GV.bindKey(G, t[1]); check('refused, with a reason: ' + t[0], !r.ok && r.why.length > 20 && GV.words(G) === 'Shift+`', r.why);
});
check('Pause takes it', GV.bindKey(G, ev('Pause', 'Pause')).ok && GV.words(G) === 'Pause');
press('Pause', { code: 'Pause' }); check('and works', G.glassView === 8);
tap(); check('and the old one no longer does', G.glassView === 8);
check('a missile mount cannot then have it', !M.bindKey(G, 1, ev('Pause', 'Pause')).ok);
check('Shift+6 is free', GV.bindKey(G, ev('^', 'Digit6', true)).ok && GV.words(G) === 'Shift+6');
check('a preference file is checked, not trusted', GV.cleanKey(null).code === 'Backquote' && GV.cleanKey({ code: 'KeyV', shift: true }).code === 'Backquote' &&
      GV.cleanKey({ code: 'Pause', shift: false }).code === 'Pause' && GV.cleanKey('x').shift === true);
/* Through the Options page. */
G.viewKey = null; key('Escape');
var rows = H.G.menu ? true : false; check('Esc opens the menu', rows);
G.menu.page = 'options'; G.menu.viewCapture = true;
key('Shift', { held: true }); check('Shift on its way down is not the answer', G.menu.viewCapture);
key('V', { code: 'KeyV', shift: true }); check('a taken key says why and keeps waiting', G.menu.viewCapture && /already does something/.test(G.menu.note || ''), G.menu.note);
key('|', { code: 'Backslash', shift: true }); check('a free one is set', !G.menu.viewCapture && GV.words(G) === 'Shift+\\', G.menu.note);
G.menu.viewCapture = true; key('Escape'); check('Esc leaves it as it was', !G.menu.viewCapture && G.menu.page === 'options' && GV.words(G) === 'Shift+\\');

console.log('--- 6. the lights ---');
function I(mode, o) { var g = GV.glowOf(mode, o); return g ? g.I : 0; }
var burn = { kind: 'ship', thr: 1, px: 20 }, cold = { kind: 'ship', thr: 0, px: 20 };
check('a burning drive shows in heat, both hydrogen lines, ultraviolet and X-rays', [1, 3, 7, 8, 5].every(function (m) { return I(m, burn) > 0.3; }));
check('H-gamma is the fainter of the two lines', I(7, burn) < I(3, burn));
check('a cold ship is dark in all but heat', I(1, cold) > 0 && [3, 7, 2, 8, 5].every(function (m) { return I(m, cold) === 0; }));
check('a struck shield flashes in X-rays', I(5, { kind: 'ship', thr: 0, px: 20, hit: 1 }) > 0.8);
var near = GV.glowOf(4, { kind: 'ship', px: 10, vr: 2 }), away = GV.glowOf(4, { kind: 'ship', px: 10, vr: -2 });
check('Doppler: blue coming, red going, nothing holding station', near.col[2] > near.col[0] && away.col[0] > away.col[2] && !GV.glowOf(4, { kind: 'ship', px: 10, vr: 0 }));
check('the field view marks a raised shield and not a bare hull', I(6, { kind: 'ship', px: 10, shield: 1 }) > 0.3 && I(6, burn) === 0);
var fd = GV.glowOf(6, { kind: 'field', k: 1, px: 40, axis: [0, -1, 0] });
check('and a world\'s field, by its axis as the eye has it, in that view alone', fd.signed && fd.r === 40 && fd.col[1] === -1 && !GV.glowOf(5, { kind: 'field', k: 1, px: 40, axis: [0, -1, 0] }));
var sun = I(5, { kind: 'star', px: 5, hard: 0, soft: 1.2e-6 }), mag = I(5, { kind: 'star', px: 5, hard: 200, soft: 110 });
check('a quiet sun is dim in X-rays, a magnetar is not', sun < 0.7 && mag >= 1.2, sun.toFixed(2) + ' ' + mag.toFixed(2));
check('hot stars keep their light in ultraviolet and red dwarfs lose it; infrared the other way', GV.skyK(8) > 0 && GV.skyK(1) < 0);
check('a storm lifts the X-ray sky', GV.gradeFor(5, 50).floor[2] > GV.gradeFor(5, 0).floor[2] && GV.gradeFor(0) === null);

console.log('--- 7. the pointer ---');
var cam = { eye: { x: 0, y: 0, z: 0 }, r: { x: 1, y: 0, z: 0 }, u: { x: 0, y: 1, z: 0 }, f: { x: 0, y: 0, z: 1 }, cx: 500, cy: 300, flen: 600 }, box = { x: 0, y: 0, w: 1000, h: 600 };
function pt(x, y, z, k) { return { name: 's', pos: { x: x, y: y, z: z }, I: k === undefined ? 1 : k }; }
check('in view, no arrow', GV.pointer([pt(0, 0, 10)], cam, box) === null);
var pr = GV.pointer([pt(10, 0, 1)], cam, box), pb = GV.pointer([pt(-1, 0, -10)], cam, box), pu = GV.pointer([pt(0, 10, 1)], cam, box);
check('off one side it points to that side', pr.dx > 0.99 && pr.x > 900);
check('behind, it points the short way round', pb.dx < -0.99 && pb.x < 100);
check('above, it points up the screen', pu.dy < -0.99 && pu.y < 60);
check('dead astern it still points somewhere, on the glass', (function (p) { return isFinite(p.x) && p.y >= 0 && Math.abs(p.dx * p.dx + p.dy * p.dy - 1) < 1e-9; })(GV.pointer([pt(0, 0, -5)], cam, box)));
check('it is the strongest that gets it', GV.pointer([pt(10, 0, 1, 0.2), pt(-10, 0, 1, 0.9)], cam, box).dx < 0 && GV.pointer([], cam, box) === null);
check('a world in the way hides a star', GV.hidden(cam.eye, { x: 0, y: 0, z: 100 }, [{ pos: { x: 1, y: 0, z: 50 }, R: 5 }]) && !GV.hidden(cam.eye, { x: 0, y: 0, z: 100 }, [{ pos: { x: 9, y: 0, z: 50 }, R: 5 }, { pos: { x: 0, y: 0, z: 150 }, R: 5 }]));

console.log('--- 8. it leaves the rest alone ---');
ship(['hardlaminate']); G.fieldLines = 'on'; tap();
check('field lines on, and the view on, together', G.fieldLines === 'on' && G.glassView === 8);
press('V', { code: 'KeyV', shift: true }); check('Shift+V is still the field lines\', and leaves the view as it is', G.glassView === 8);
var gl = fs.readFileSync(path.join(__dirname, '../src/gl.js'), 'utf8');
var end = gl.slice(gl.indexOf('GL.end = function'), gl.indexOf('GL.end = function') + 2600);
check('the filter goes on after the world, and before the field lines, the cockpit and the panels',
      end.indexOf('drawMeshes()') < end.indexOf('drawGrade()') && end.indexOf('drawGrade()') < end.indexOf('drawBolts()') && end.indexOf('drawBolts()') < end.indexOf('drawCockpit()'));
check('and is off again at the start of every frame', /GL\.begin = function \(bg\) \{\s*ssMode = 0;\s*glass = null;/.test(gl));

console.log('--- 9. close to a star ---');
/* The real frame, seven radii off a star, on a card that takes everything
 * and draws nothing. The canopy's haze (drawCanopyGlare) asks
 * Stellar.canopyGlare with all four numbers; the bloom only asks with one. */
if (!global.Stellar) require('../src/stellar.js');
(function () {
  ship(['combatanalyser', 'hardlaminate', 'magnetometer', 'photochromic']);
  var St = global.Stellar, was = St.canopyGlare, hadGL = global.GLWorld, haze = 0, glows = [], filter = false;
  var star = (G.sys.stars || [G.sys.root])[0], at = global.Sim.bodyPosition(star, G.sys, G.t);
  var dir = V.norm({ x: 0.6, y: -0.75, z: 0.28 }), R = 7;
  St.canopyGlare = function () { if (arguments.length > 2) haze++; return was.apply(St, arguments); };
  global.GLWorld = new Proxy({ available: true, setGlass: function () { filter = true; return true; }, queueGlow: function (o) { glows.push(o); return true; } },
    { get: function (t, k) { return k in t ? t[k] : function () { return false; }; } });
  function look(mode, radii) {
    R = radii; haze = 0; glows = []; filter = false;
    G.paused = true; G.glassView = mode;
    G.ship.pos = V.addScaled(at, dir, star.radius * R);
    G.ship.vel = V.clone(global.Sim.bodyState(star, G.sys, G.t).vel);
    G.ship.fwd = V.scale(dir, -1); G.ship.right = V.norm(V.cross(G.ship.fwd, { x: 0, y: 0, z: 1 })); G.ship.up = V.cross(G.ship.right, G.ship.fwd);
    G.look.yaw = 0; G.look.pitch = 0;
    var ex = St.exposureAt(G.sys, G.ship.pos, G.t);
    G.rad = { ex: ex, rates: St.ratesFor(G.ship, ex), wind: null };
    H.frame(16);
    var mid = V.dist(G.ship.pos, at);
    return { haze: haze, on: filter, over: glows.some(function (g) { return g.r >= 16 && Math.abs(g.depth - (mid - star.radius)) < star.radius * 0.02; }),
             behind: glows.some(function (g) { return Math.abs(g.depth - (mid - star.radius * 0.05)) < star.radius * 0.02; }) };
  }
  try {
    var plain = look(0, 7);
    check('plain sight keeps its glare', plain.haze > 0 && !plain.on, plain.haze);
    var all = [1, 3, 7, 2, 8, 4, 5, 6].map(function (m) { return look(m, 7); });
    check('no filter is hazed over', all.every(function (a) { return a.on && a.haze === 0; }), all.map(function (a) { return a.haze; }).join(' '));
    check('and the star\'s own glow is behind its disc in every one', all.every(function (a) { return a.behind && !a.over; }));
    var far = look(5, 400);
    check('from far off, where it is a point, the glow is in front', far.over && !far.behind);
    check('back in plain sight the glare is back', look(0, 7).haze > 0);
  } finally { St.canopyGlare = was; global.GLWorld = hadGL; G.glassView = 0; }
})();
check('the glow goes behind bit by bit', GV.overDisc(0) === 1 && GV.overDisc(16) === 0.5 && GV.overDisc(24) === 0 && GV.overDisc(900) === 0);

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
