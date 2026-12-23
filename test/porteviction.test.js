/* porteviction.test.js — the stations you left behind are let go (2026-12-22).
 *
 *     node test/porteviction.test.js
 *
 * Astra, on the Crawler: "anything that will speed up the game ... is
 * something we want to do." Every station model ever visited used to stay
 * loaded all session. Now arriving in a system unloads every model none of
 * its ports wear (Render.evictPortModelsExcept, PortGeo.unload), and render.js
 * forgets what it built from them. Coming back is a first visit again: this
 * holds that the model is gone, that it comes back, and that it comes back
 * the same.
 */
global.window = global.window || global;
var V = require('../src/vec3.js');
require('../src/rng.js');
require('../src/economy.js');
var Gen = require('../src/generate.js');
var Sim = require('../src/sim.js');
require('../src/hulls.js');
var Lib = require('../src/ports.js');
var Render = require('../src/render.js');

var pass = 0, fail = 0;
function check(n, c, d) {
  if (c) { pass++; console.log('  ok   ' + n + (d ? '   ' + d : '')); }
  else { fail++; console.log('  FAIL  ' + n + (d ? '   ' + d : '')); }
}
var PG = global.PortGeo;
check('PortGeo can unload and say what it could unload', !!(PG && PG.unload && PG.unloadable));
check('render.js exports the eviction', typeof Render.evictPortModelsExcept === 'function');

/* Two orbital models, lazy in the index until asked for. */
var ids = Object.keys(global.PortLib).filter(function (id) { return global.PortLib[id].lazy && global.PortLib[id].kind === 'orbital'; });
check('the index has lazy orbital models to work with', ids.length >= 2, ids.length + ' of them');
var A = ids[0], B = ids[1];
var a1 = Render.libPort(A), b1 = Render.libPort(B);
check('both load when asked for', !!(a1 && a1.shell && b1 && b1.shell) && PG.loaded(A) && PG.loaded(B));
var bTris = b1.shell.f.length, bVerts = b1.shell.v.length, bRaw = global.PortLib[B].f.length;
var bFirst = b1.shell.v[0].join(), bLast = b1.shell.v[bVerts - 1].join();

console.log('--- arriving where only A is worn ---');
var gone = Render.evictPortModelsExcept([A]);
check('B was let go', gone >= 1 && !PG.loaded(B) && global.PortLib[B].lazy === true, gone + ' unloaded');
check('B\'s triangles are gone from the index', global.PortLib[B].f === undefined && global.PortLib[B].v === undefined);
check('what the index carried for B stays (its anchors and bay)',
      global.PortLib[B].kind === 'orbital');
check('A, worn here, is untouched', PG.loaded(A) && Render.libPort(A) === a1);
check('A is still loaded, and could be let go on a later arrival', PG.unloadable().indexOf(A) >= 0);

console.log('--- coming back to B ---');
var b2 = Render.libPort(B);
check('asked for again, B loads again', !!(b2 && b2.shell) && PG.loaded(B));
check('it is a new build, not the old one held over', b2 !== b1);
check('and it is the same model: triangles, vertices, first and last corner',
      b2.shell.f.length === bTris && b2.shell.v.length === bVerts && global.PortLib[B].f.length === bRaw &&
      b2.shell.v[0].join() === bFirst && b2.shell.v[bVerts - 1].join() === bLast);

console.log('--- a model the index carried whole is never unloaded ---');
var whole = Object.keys(global.PortLib).filter(function (id) { return !global.PortLib[id].lazy && PG.unloadable().indexOf(id) < 0; });
if (whole.length) check('PortGeo.unload declines one', PG.unload(whole[0]) === false && !global.PortLib[whole[0]].lazy);
else check('(every model in this library is lazy, so there is none to try)', true);

console.log('--- the accent cache lets a mesh go ---');
(function () {
  var fs = require('fs'), path = require('path');
  var src = fs.readFileSync(path.join(__dirname, '../src/render.js'), 'utf8');
  check('ACCENT_CACHE is a WeakMap', /var ACCENT_CACHE = \(typeof WeakMap === 'function'\) \? new WeakMap\(\) : null;/.test(src));
  var gsrc = fs.readFileSync(path.join(__dirname, '../src/gl.js'), 'utf8');
  check('gl.js registers every upload to be freed when its mesh is collected',
        /MESH_FREE\.register\(mesh, \{ ctx: gl, vao: vaoM, bufs: bufs \}, mesh\)/.test(gsrc));
  check('and releaseMesh takes it off the register first', /if \(MESH_FREE\) MESH_FREE\.unregister\(mesh\);/.test(gsrc));
})();

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
