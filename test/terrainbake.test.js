/* BAKED TERRAIN (2026-12-22): the planet's continents and its climate's
 * upwind elevation drawn once into a cube map and read back, for the Crawler
 * (a Latitude 5424 with an RX 540). What this file holds to:
 *
 *   1. THE FIELD IS THE FIELD. The baked planet shader and the bake shader
 *      are made from the planet shader's own lines, so they cannot drift:
 *      the live fallback is those lines word for word, and the bake takes
 *      its noise, its elevation and its upwind step from the same source.
 *   2. THE FACE TABLE. The bake turns a texel back into a direction; the
 *      cube map turns a direction into a texel. Read forwards (the GL face
 *      table, written out here from the spec) and backwards (GL._terrainBake
 *      .faceDir, the JS twin of the shader's bakeDir), every direction comes
 *      home, and the GLSL says what the JS says.
 *   3. IT LOOKS THE SAME, MEASURED. On the generator's own worlds, a 512 cube
 *      of half floats read with straight-line filtering puts the field out
 *      by so little that the shore's blend moves by about one 255th (99th
 *      percentile) and the marsh edge, the sharpest the field drives, by a
 *      few. The numbers print; the changelog's are these.
 *   4. THE RUNTIME, on a pretend WebGL2: the baked program is linked when the
 *      card can render to half floats and not otherwise; a big world is baked
 *      one face a frame and then read; a framebuffer the driver will not
 *      take puts every world back to live terrain.
 */
global.window = global.window || global;
var path = require('path');
var ROOT = path.join(__dirname, '..');
['vec3', 'rng', 'slipspace', 'kepler', 'economy', 'generate', 'weather', 'gl']
  .forEach(function (m) { require(path.join(ROOT, 'src', m + '.js')); });
var W = global.Weather, GL = global.GLWorld, Gen = global.Gen;
var Galaxy = require(path.join(ROOT, 'src', 'galaxy.js'));
var TB = GL._terrainBake;

var pass = 0, fail = 0;
function check(n, c, d) {
  if (c) { pass++; console.log('  ok   ' + n + (d ? '   ' + d : '')); }
  else { fail++; console.log('  FAIL  ' + n + (d ? '   ' + d : '')); }
}

/* ---- 1. the field is the field --------------------------------------- */
var body = GL.planetShaderSource(), baked = GL.planetBakedShaderSource(), bake = GL.terrainBakeShaderSource();
var LIVE = '  float elev = fbm(sp);\n  elev = mix(elev, fbm(sp * 0.55 + elev * 1.4), 0.45);\n';
check('the planet shader still has the two elevation lines the bake hooks', body.indexOf(LIVE) >= 0);
check('the baked planet shader was made', typeof baked === 'string' && baked.length > body.length);
check('the bake shader was made', typeof bake === 'string' && bake.length > 0);
check('the baked shader keeps the live field, word for word, as its fallback',
      baked.indexOf('  else {\n  elev = fbm(sp);\n  elev = mix(elev, fbm(sp * 0.55 + elev * 1.4), 0.45);\n  }') >= 0);
check('...and reads the bake with one fetch at the body-fixed direction',
      /textureLod\(uTerrain, \(sp - uSeed\) \/ 2\.6, 0\.0\)\.rg/.test(baked));
check('...and takes the upwind elevation from the bake or works it out live',
      /cUp = tBake \? tTab\.y : elevFixed\(/.test(baked));
/* Take the three swaps back out and it is the planet shader again. */
var undone = baked
  .replace('uniform highp samplerCube uTerrain;\nuniform vec2 uTerrK;\n', '')
  .replace(/  bool tBake = [\s\S]*?  else \{\n  elev = fbm\(sp\);\n(  elev = mix[^\n]*\n)  \}\n/, '  float elev = fbm(sp);\n$1')
  .replace('cUp = tBake ? tTab.y : elevFixed(', 'cUp = elevFixed(');
check('nothing else in the planet shader changed', undone === body);
var noise = body.slice(body.indexOf('float hash13(vec3 p) {'), body.indexOf('float clBand('));
check('the bake uses the planet shader\'s own noise', noise.length > 200 && bake.indexOf(noise) >= 0);
check('...its own elevation lines', bake.indexOf(LIVE) >= 0);
var up = body.slice(body.indexOf('    vec3 ee = cross('), body.indexOf('    climY = climateWet('));
check('...and its own upwind step', /cUp = elevFixed\(/.test(up) && bake.indexOf(up) >= 0);
check('the bake writes elevation to r and the upwind elevation to g',
      /frag = vec4\(elevBase, cUp, 0\.0, 1\.0\);/.test(bake));

/* ---- 2. the face table ------------------------------------------------ */
/* Forwards, as the GL ES 3.0 spec's table 3.21 has it: the major axis
 * picks the face, and sc, tc over |ma| are its s and t. */
function forward(d) {
  var ax = Math.abs(d[0]), ay = Math.abs(d[1]), az = Math.abs(d[2]);
  if (ax >= ay && ax >= az) return d[0] > 0 ? [0, -d[2] / ax, -d[1] / ax] : [1, d[2] / ax, -d[1] / ax];
  if (ay >= az) return d[1] > 0 ? [2, d[0] / ay, d[2] / ay] : [3, d[0] / ay, -d[2] / ay];
  return d[2] > 0 ? [4, d[0] / az, -d[1] / az] : [5, -d[0] / az, -d[1] / az];
}
var h = 2468;
function rnd() { h = (Math.imul(h ^ (h >>> 15), 0x2c1b3c6d) + 0x9e3779b9) >>> 0; return h / 4294967296; }
function unit(v) { var l = Math.hypot(v[0], v[1], v[2]); return [v[0] / l, v[1] / l, v[2] / l]; }
var worst = 0, faces = [0, 0, 0, 0, 0, 0];
for (var i = 0; i < 6000; i++) {
  var d = unit([rnd() * 2 - 1, rnd() * 2 - 1, rnd() * 2 - 1]);
  var f = forward(d); faces[f[0]]++;
  var back = unit(TB.faceDir(f[0], f[1], f[2]));
  worst = Math.max(worst, Math.hypot(back[0] - d[0], back[1] - d[1], back[2] - d[2]));
}
check('every direction comes home through the face table', worst < 1e-12, 'worst ' + worst.toExponential(1));
check('...through all six faces', faces.every(function (n) { return n > 500; }), faces.join(' '));
/* The GLSL bakeDir says the same as the JS twin. */
var glslDir = bake.match(/vec3 bakeDir\(int f, float s, float t\) \{([\s\S]*?)\n\}/);
var rets = glslDir ? glslDir[1].match(/return vec3\(([^)]*)\)/g) : [];
var want = ['1.0, -t, -s', '-1.0, -t, s', 's, 1.0, t', 's, -1.0, -t', 's, -t, 1.0', '-s, -t, -1.0'];
check('the shader\'s bakeDir is the JS face table', rets && rets.length === 6 &&
      rets.every(function (r, k) { return r === 'return vec3(' + want[k] + ')'; }));
var js = [0, 1, 2, 3, 4, 5].map(function (k) { return TB.faceDir(k, 0.3, -0.7).join(','); });
var fromWant = want.map(function (w) {
  return w.split(',').map(function (x) { x = x.trim(); var s = 0.3, t = -0.7; return eval(x); }).join(',');
});
check('...and the JS face table is that list', js.join('|') === fromWant.join('|'));
check('the bake runs the faces in GL order (+x -x +y -y +z -z)',
      /TEXTURE_CUBE_MAP_POSITIVE_X \+ w\.face/.test(require('fs').readFileSync(path.join(ROOT, 'src', 'gl.js'), 'utf8')));

/* ---- 3. it looks the same, measured ------------------------------------ */
/* A value as the RG16F texel keeps it: ten bits of mantissa. */
function half(v) {
  if (v === 0) return 0;
  var st = Math.pow(2, Math.floor(Math.log2(Math.abs(v))) - 10);
  return Math.round(v / st) * st;
}
var WORLDS = [];
['kawartha', 'manifest', 'oruun'].forEach(function (seed) {
  var g = Galaxy.build(seed);
  for (var i = 0; i < 8; i++) {
    var sys = Gen.generateSystem(g.stars[i].seed);
    (function walk(b) {
      if (b.kind === 'planet' && b.type !== 'gasGiant' && b.type !== 'iceGiant') WORLDS.push(b);
      (b.children || []).forEach(walk);
    })(sys.star || sys.root);
  }
});
function obj(v) { return { x: v[0], y: v[1], z: v[2] }; }
var N = TB.N, errs = [];
WORLDS.slice(0, 8).forEach(function (b) {
  function at(fc, x, y) { return W.elevationAt(b, obj(unit(TB.faceDir(fc, (x + 0.5) / N * 2 - 1, (y + 0.5) / N * 2 - 1)))); }
  for (var k = 0; k < 500; k++) {
    var d = unit([rnd() * 2 - 1, rnd() * 2 - 1, rnd() * 2 - 1]), f = forward(d);
    var x = (f[1] + 1) / 2 * N - 0.5, y = (f[2] + 1) / 2 * N - 0.5;
    var i0 = Math.floor(x), j0 = Math.floor(y), fx = x - i0, fy = y - j0;
    if (i0 < 0 || j0 < 0 || i0 + 1 >= N || j0 + 1 >= N) { k--; continue; }
    var v = (half(at(f[0], i0, j0)) * (1 - fx) + half(at(f[0], i0 + 1, j0)) * fx) * (1 - fy) +
            (half(at(f[0], i0, j0 + 1)) * (1 - fx) + half(at(f[0], i0 + 1, j0 + 1)) * fx) * fy;
    errs.push(Math.abs(v - W.elevationAt(b, obj(d))));
  }
});
function q(a, p) { a = a.slice().sort(function (x, y) { return x - y; }); return a[Math.min(a.length - 1, Math.floor(p * a.length))]; }
/* What an elevation error does to the picture: every use of the field is a
 * blend, and the steepest a smoothstep over a width w can turn is 1.5 / w.
 * The shore is a smoothstep 0.07 wide (uOcean +- 0.035); the steepest edge
 * the field drives is the marsh's, 0.02 wide (biomeColour's wetW). In
 * steps of 255, that is how far the blend - land to sea, dry to marsh - can
 * move, before it is multiplied by how different the two colours are. */
function steps(err, w) { return err * 1.5 / w * 255; }
var e50 = q(errs, 0.5), e99 = q(errs, 0.99), eMax = q(errs, 1);
console.log('  ' + errs.length + ' points on ' + WORLDS.slice(0, 8).length + ' worlds; ' + N + ' texels a face, RG16F');
console.log('  elevation off by: median ' + e50.toExponential(2) + ', 99th ' + e99.toExponential(2) + ', worst ' + eMax.toExponential(2));
console.log('  shore blend moved, in 255ths: median ' + steps(e50, 0.07).toFixed(2) + ', 99th ' + steps(e99, 0.07).toFixed(2) + ', worst ' + steps(eMax, 0.07).toFixed(2));
console.log('  marsh edge moved, in 255ths: median ' + steps(e50, 0.02).toFixed(2) + ', 99th ' + steps(e99, 0.02).toFixed(2) + ', worst ' + steps(eMax, 0.02).toFixed(2));
/* And where the shore is sharper than a pixel - from far off - it is
 * where the field crosses sea level, moved by the error over the slope:
 * under err / 0.07 of a pixel, since a sub-pixel shore has a slope over
 * 0.07 a pixel. */
console.log('  a shore sharper than a pixel moves under ' + (eMax / 0.07).toFixed(4) + ' px');
check('the bake reads the field to within a thousandth everywhere', eMax < 1e-3);
check('the shore moves by under two 255ths of its blend (99th percentile)', steps(e99, 0.07) < 2, steps(e99, 0.07).toFixed(2));
check('...and under four at worst', steps(eMax, 0.07) < 4, steps(eMax, 0.07).toFixed(2));
check('the steepest edge, the marsh, by under six 255ths (99th percentile)', steps(e99, 0.02) < 6, steps(e99, 0.02).toFixed(2));
check('the bake is read where a pixel spans at least 1/BAKE_K of the largest texel',
      Math.abs(TB.MIN_RAD - (2 / TB.N) / TB.K) < 1e-15);

/* ---- 4. the runtime, on a pretend WebGL2 ------------------------------- */
function fakeGL(opt) {
  var log = [], ids = 0, consts = {}, prog = null, programs = {};
  function C(name) { if (!(name in consts)) consts[name] = 0x9000 + Object.keys(consts).length; return consts[name]; }
  var target = {
    canvas: null, drawingBufferWidth: 800, drawingBufferHeight: 600,
    getExtension: function (n) { return n === 'EXT_color_buffer_float' ? (opt.float ? {} : null) : (n === 'WEBGL_debug_renderer_info' ? null : {}); },
    getSupportedExtensions: function () { return []; },
    getShaderParameter: function () { return true; },
    getProgramParameter: function () { return true; },
    getShaderInfoLog: function () { return ''; },
    getProgramInfoLog: function () { return ''; },
    getUniformLocation: function (p, name) { return { name: name, prog: p }; },
    getAttribLocation: function () { return 0; },
    getParameter: function (p) {
      if (p === C('VIEWPORT')) return [0, 0, 800, 600];
      if (p === C('MAX_SAMPLES')) return 4;
      if (p === C('MAX_TEXTURE_SIZE')) return 8192;
      return null;
    },
    getContextAttributes: function () { return {}; },
    isContextLost: function () { return false; },
    isEnabled: function () { return false; },
    checkFramebufferStatus: function () { return opt.fbo ? C('FRAMEBUFFER_COMPLETE') : 0; },
    shaderSource: function (s, src) { s.src = src; },
    createShader: function () { return { id: ++ids }; },
    createProgram: function () { return { id: ++ids, srcs: [] }; },
    attachShader: function (p, s) { p.srcs.push(s.src); },
    useProgram: function (p) { prog = p; },
    drawArrays: function (mode, a, n) { log.push({ fn: 'drawArrays', prog: prog, n: n }); }
  };
  var gl = new Proxy(target, {
    get: function (t, k) {
      if (k in t) return t[k];
      if (typeof k === 'string' && /^[A-Z0-9_]+$/.test(k)) return C(k);
      return function () {
        var a = Array.prototype.slice.call(arguments);
        log.push({ fn: k, args: a, prog: prog });
        if (/^create/.test(k)) return { id: ++ids, kind: k };
        return undefined;
      };
    }
  });
  return { gl: gl, log: log, C: C };
}
function boot(opt) {
  var f = fakeGL(opt);
  var canvas = { width: 800, height: 600, style: {}, getContext: function (k) { return k === 'webgl2' ? f.gl : null; },
                 addEventListener: function () {} };
  var ok = GL.init(canvas);
  if (GL.resize) GL.resize(800, 600, 1);
  return { f: f, ok: ok };
}
var world = WORLDS[0];
var cam = { r: { x: 1, y: 0, z: 0 }, u: { x: 0, y: 1, z: 0 }, f: { x: 0, y: 0, z: 1 },
            eye: { x: 0, y: 0, z: 0 }, flen: 800, cx: 400, cy: 300 };
function frame(rpx, b) {
  GL.begin();
  GL.queueBody(b || world, { x: 400, y: 300, depth: 2e4 }, rpx, cam, { x: 0, y: 0, z: 1 }, 0, { x: 0, y: 0, z: 2e4 });
  GL.end();
}
function terrK(f) {
  var last = null;
  f.log.forEach(function (e) { if (e.fn === 'uniform2f' && e.args[0] && e.args[0].name === 'uTerrK') last = e.args; });
  return last;
}

var A = boot({ float: true, fbo: true });
check('a card with half-float targets boots', A.ok !== false);
var linkedBaked = A.f.log.some(function (e) { return e.fn === 'linkProgram' && e.args[0].srcs.indexOf(baked) >= 0; });
check('...and links the planet program that reads the bake', linkedBaked);
var bakeDraws = function (f) { return f.log.filter(function (e) { return e.fn === 'drawArrays' && e.n === 3 && e.prog && e.prog.srcs.indexOf(bake) >= 0; }).length; };
frame(40);
check('a small world is not baked', bakeDraws(A.f) === 0 && !TB.facesOf(world));
check('...and reads no bake', terrK(A.f) && terrK(A.f)[1] === 0);
for (var fr = 0; fr < 5; fr++) frame(300);
check('a big world is baked a face a frame', bakeDraws(A.f) === 5 && TB.facesOf(world) === 5,
      bakeDraws(A.f) + ' faces');
check('...and is not read while it is unfinished', terrK(A.f)[1] === 0);
frame(300);
check('the sixth face finishes it, and the world reads its bake', bakeDraws(A.f) === 6 && terrK(A.f)[1] === 1);
check('...with the footprint the shader is told', Math.abs(terrK(A.f)[2] - TB.MIN_RAD) < 1e-12);
frame(300);
check('a finished world is not baked again', bakeDraws(A.f) === 6);
frame(40);
check('...and still reads its bake when it is small', terrK(A.f)[1] === 1);
var giant = null;
for (var gi = 0; gi < 8 && !giant; gi++) {
  (function walk(b) { if (!giant && (b.type === 'gasGiant' || b.type === 'iceGiant')) giant = b; (b.children || []).forEach(walk); })((function (sy) { return sy.star || sy.root; })(Gen.generateSystem(Galaxy.build('kawartha').stars[gi].seed)));
}
if (giant) {
  var before = bakeDraws(A.f);
  frame(300, giant);
  check('a gas giant has no terrain to bake', bakeDraws(A.f) === before && terrK(A.f)[1] === 0);
}
/* Four big worlds share three bakes: the fourth waits until one has gone
 * unseen for BAKE_IDLE frames instead of throwing out a world still drawn. */
var others = WORLDS.filter(function (b) { return b.id !== world.id; }).slice(0, 3);
var texOf = {};
A.f.log.length = 0;
others.slice(0, 2).forEach(function (b) { for (var k = 0; k < 6; k++) frame(300, b); });
var st = GL._terrainBake.state();
check('three big worlds are all kept', Object.keys(st.worlds).length === 3 &&
      others.slice(0, 2).every(function (b) { return TB.facesOf(b) === 6; }) && TB.facesOf(world) === 6);
frame(300, others[2]);
st = GL._terrainBake.state();
check('a fourth waits while the oldest was drawn not long ago', !TB.facesOf(others[2]) && TB.facesOf(world) === 6);
for (var k = 0; k < TB.IDLE; k++) frame(300, others[2]);
st = GL._terrainBake.state();
check('...and takes its room once it has gone unseen for BAKE_IDLE frames',
      !TB.facesOf(world) && TB.facesOf(others[2]) >= 1 && Object.keys(st.worlds).length <= TB.KEEP,
      Object.keys(st.worlds).length + ' kept');
check('...whose bake is freed', A.f.log.filter(function (e) { return e.fn === 'deleteTexture'; }).length >= 1);

var B = boot({ float: false, fbo: true });
var linkedPlain = B.f.log.some(function (e) { return e.fn === 'linkProgram' && e.args[0].srcs.indexOf(body) >= 0; });
check('a card without half-float targets links the planet program as it was', linkedPlain && !GL._terrainBake.state());
frame(300);
check('...and never bakes', bakeDraws(B.f) === 0);

var Cc = boot({ float: true, fbo: false });
frame(300);
check('a framebuffer the driver will not take stops the bake for good', GL._terrainBake.state().failed === true && bakeDraws(Cc.f) === 0);
frame(300);
check('...and the world draws live', terrK(Cc.f)[1] === 0);

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
