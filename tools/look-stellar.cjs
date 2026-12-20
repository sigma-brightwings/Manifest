/* look-stellar.cjs - draw stars alone through FRAG_STELLAR, to LOOK at them.
 *
 *     node tools/look-stellar.cjs [outDir]
 *
 * The suite cannot see (CLAUDE.md: "Anything visual has to be looked at"),
 * and the game will not show you a saturated red dwarf, a magnetar and a
 * blue giant side by side. This does: a headless Chromium compiles the
 * shader gl.js really uses (GL.STELLAR), fills its uniforms the way
 * gl.js drawStellar does - from Stellar.visual, so the loops are the loops
 * the game would draw at that moment - and writes one PNG per star, at a
 * moment chosen to have a snap in it where there is one.
 *
 * A harness, not a test: it exits 0 whatever it draws, and the PNGs are for
 * a person. Needs Playwright (preinstalled in the cloud workspace).
 */
'use strict';
var fs = require('fs'), path = require('path');
global.window = global;
var SRC = path.join(__dirname, '..', 'src');
require(path.join(SRC, 'vec3.js'));
require(path.join(SRC, 'rng.js'));
var St = require(path.join(SRC, 'stellar.js'));
var GL = require(path.join(SRC, 'gl.js'));

var out = process.argv[2] || path.join(process.cwd(), 'stellar-look');
fs.mkdirSync(out, { recursive: true });

var M_SUN = 1.98892e30, R_SUN = 696340;
function star(name, cls, massSol, temp, radSol, color, exotic, lum) {
  var s = { id: 'b0', kind: 'star', name: name, type: cls, mass: massSol * M_SUN,
            radius: radSol * R_SUN, temp: temp, color: color,
            luminosity: lum !== undefined ? lum : Math.pow(massSol, 3.5) };
  if (exotic) s.exotic = exotic;
  return s;
}
/* A name whose hashed rotation lands where we want it. */
function find(make, want) {
  for (var i = 0; i < 4000; i++) {
    var s = make('Probe' + i);
    if (want(St.profile(s))) return s;
  }
  return make('Probe0');
}
var stars = [
  ['sunlike', find(function (n) { return star(n, 'G', 1.0, 5780, 1.0, '#fff3c4'); },
                   function (p) { return p.activity > 0.25 && p.activity < 0.4; })],
  ['active-k', find(function (n) { return star(n, 'K', 0.75, 4700, 0.78, '#ffb26b'); },
                    function (p) { return p.activity > 0.6 && p.activity < 0.85; })],
  ['flare-m', find(function (n) { return star(n, 'M', 0.28, 3200, 0.33, '#ff7a52'); },
                   function (p) { return p.activity > 0.95; })],
  /* The stranger suns by their generate.js codes, and the magnetar. */
  ['magnetar', star('Probe', 'NS', 1.5, 4.5e6, 12 / R_SUN, '#c9b8ff', 'mag', 60)],
  ['whitedwarf', star('Probe', 'D', 0.6, 24000, 0.0126, '#e4ecff', 'wd', 0.05)],
  ['bstar', star('Probe', 'B', 5, 17000, 3.6, '#a9c6ff', 'B', 280)],
  ['redgiant', star('Probe', 'K III', 1.4, 4300, 20, '#ff9a5c', 'giant', 120)],
  ['pulsar', star('Probe', 'NS', 1.4, 4e5, 12 / R_SUN, '#d6ecff', 'ns', 0.01)]
];
/* And the two close up, where the convection has pixels to show in: the
     third entry is the disc's radius in pixels. */
stars.push(['sunlike-close', stars[0][1], 700]);
stars.push(['flare-m-close', stars[2][1], 700]);

/* A moment with a snap in view: walk forward until a loop is flashing. */
function moment(s) {
  var p = St.profile(s);
  var t0 = 86400 * 40;
  var step = p.kind === 'magnetar' || p.kind === 'pulsar' ? 1.3 : 23;
  for (var k = 0; k < 4000; k++) {
    var t = t0 + k * step;
    var v = St.visual(s, t, GL.STELLAR.LOOP_N, GL.STELLAR.LOOP_S);
    if (v.loops.some(function (L) { return L.flash > 0.4; }) && v.loops.length >= 3) return t;
  }
  return t0;
}

function uniformsFor(s, t) {
  var N = GL.STELLAR.LOOP_N, S = GL.STELLAR.LOOP_S;
  var v = St.visual(s, t, N, S), p = v.p;
  var kind = GL.STELLAR.KIND_NUM[p.kind] || 0;     // the game's own map: a giant draws as a star, a pulsar as a spark
  var P = [], A = [], X = [], ext = 0;
  for (var i = 0; i < N; i++) {
    var L = v.loops[i];
    for (var j = 0; j < S; j++) {
      var pt = L ? (L.pts[j] || L.pts[L.pts.length - 1]) : { x: 0, y: 0, z: 0 };
      P.push(pt.x, pt.y, pt.z);
      if (L) ext = Math.max(ext, Math.hypot(pt.x, pt.y, pt.z));
    }
    if (!L) { A.push(0, 0, 0, 0); X.push(0, 0, 0, 0); continue; }
    var w = (kind === 1 ? 0.035 : 0.017) * (1 + 0.6 * Math.min(2, L.e || 0)) * (L.big ? 1.6 : 1);
    A.push(Math.min(2.2, L.brightness), Math.min(3, L.flash || 0), w, L.pre || 0);
    if (L.plasmoid) { X.push(L.plasmoid.x, L.plasmoid.y, L.plasmoid.z, (kind === 1 ? 0.12 : 0.03) * L.fade); ext = Math.max(ext, Math.hypot(L.plasmoid.x, L.plasmoid.y, L.plasmoid.z)); }
    else X.push(0, 0, 0, 0);
  }
  var pad = kind === 1 ? Math.max(4.5, Math.min(7, ext + 0.6)) : Math.max(3.2, Math.min(4.5, ext + 0.3));
  var c = s.color, n = parseInt(c.slice(1), 16);
  return {
    kind: kind, pad: pad, R: St.drawnRadius(s), core: kind === 1 ? s.radius / St.drawnRadius(s) : 0,
    color: [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255],
    starA: [p.granCells || 0, p.spots || 0, p.activity || 0, kind],
    gain: 0.8 + 0.6 * (p.activity || 0),
    e1: v.e1, e2: v.e2, ax: v.ax, P: P, A: A, X: X, n: Math.min(N, v.loops.length), ext: ext,
    loops: v.loops.length, activity: p.activity
  };
}

var page = function (cfg) {
  return '<!doctype html><html><body style="margin:0;background:#04060c">' +
    '<canvas id="c" width="' + cfg.W + '" height="' + cfg.W + '"></canvas><script>' +
    'var cfg=' + JSON.stringify(cfg) + ';' +
    'var gl=document.getElementById("c").getContext("webgl2",{premultipliedAlpha:false});' +
    'function sh(t,s){var o=gl.createShader(t);gl.shaderSource(o,s);gl.compileShader(o);' +
    'if(!gl.getShaderParameter(o,gl.COMPILE_STATUS)){document.title="ERR "+gl.getShaderInfoLog(o);throw 0;}return o;}' +
    'var p=gl.createProgram();gl.attachShader(p,sh(gl.VERTEX_SHADER,cfg.vert));gl.attachShader(p,sh(gl.FRAGMENT_SHADER,cfg.frag));' +
    'gl.linkProgram(p);if(!gl.getProgramParameter(p,gl.LINK_STATUS)){document.title="LINK "+gl.getProgramInfoLog(p);throw 0;}' +
    'gl.useProgram(p);var b=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,b);' +
    'gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,1,-1,-1,1,1,1]),gl.STATIC_DRAW);' +
    'var l=gl.getAttribLocation(p,"aCorner");gl.enableVertexAttribArray(l);gl.vertexAttribPointer(l,2,gl.FLOAT,false,0,0);' +
    'function U(n){return gl.getUniformLocation(p,n);}' +
    'var u=cfg.u, W=cfg.W, D=cfg.D, f=W*0.5/Math.tan(cfg.fov/2);' +
    'gl.clearColor(0.016,0.024,0.047,1);gl.clear(gl.COLOR_BUFFER_BIT);' +
    'gl.enable(gl.BLEND);gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);' +
    'var rpx=u.R*f/D;' +
    'gl.uniform2f(U("uViewportPx"),W,W);gl.uniform2f(U("uCenterPx"),W/2,W/2);gl.uniform1f(U("uQuadPx"),rpx*u.pad);' +
    'gl.uniform2f(U("uScreenPx"),W/2,W/2);gl.uniform1f(U("uFlen"),f);gl.uniform1f(U("uPad"),u.pad);' +
    'gl.uniform3f(U("uRight"),1,0,0);gl.uniform3f(U("uUp"),0,1,0);gl.uniform3f(U("uFwd"),0,0,-1);' +
    'gl.uniform3fv(U("uColor"),u.color);gl.uniform3f(U("uCenterRel"),0,0,-D);gl.uniform1f(U("uWorldRadius"),u.R);' +
    'gl.uniform1f(U("uNear"),1e-4);gl.uniform1f(U("uInvLogRange"),1/40);gl.uniform1f(U("uSkyVeil"),0);' +
    'gl.uniform4fv(U("uStarA"),u.starA);gl.uniform4f(U("uStarB"),Math.max(1e-4,u.core),cfg.sec,0,u.gain);' +
    'gl.uniform3f(U("uSpinE1"),u.e1.x,u.e1.y,u.e1.z);gl.uniform3f(U("uSpinE2"),u.e2.x,u.e2.y,u.e2.z);gl.uniform3f(U("uSpinA"),u.ax.x,u.ax.y,u.ax.z);' +
    'gl.uniform3fv(U("uLoopP"),u.P);gl.uniform4fv(U("uLoopA"),u.A);gl.uniform4fv(U("uLoopX"),u.X);' +
    'gl.uniform1i(U("uLoopN"),u.n);gl.uniform1f(U("uLoopExt"),u.ext);' +
    'gl.drawArrays(gl.TRIANGLE_STRIP,0,4);document.title="OK";' +
    '</script></body></html>';
};

(async function () {
  var pw = require('playwright');
  var browser = await pw.chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  var ctx = await browser.newContext({ viewport: { width: 640, height: 640 }, deviceScaleFactor: 1 });
  var pg = await ctx.newPage();
  for (var i = 0; i < stars.length; i++) {
    var name = stars[i][0], s = stars[i][1];
    var t = moment(s);
    var u = uniformsFor(s, t);
    /* Framed so the disc is ~130 px across and the loops have room. */
    var fov = 0.5, W = 640;
    var f = W * 0.5 / Math.tan(fov / 2);
    var D = u.R * f / (stars[i][2] || (u.kind === 1 ? 45 : 130));
    await pg.setContent(page({ vert: GL.STELLAR.vert, frag: GL.STELLAR.frag, u: u, W: W, D: D, fov: fov, sec: 120 }));
    await pg.waitForFunction(function () { return document.title !== ''; });
    var title = await pg.title();
    var file = path.join(out, name + '.png');
    await pg.screenshot({ path: file });
    console.log(name.padEnd(11) + ' ' + title + '  activity ' + (u.activity || 0).toFixed(2) +
                '  loops ' + u.loops + '  t ' + t.toFixed(0) + '  -> ' + file);
  }
  await browser.close();
})().catch(function (e) { console.error(e); process.exitCode = 1; });
