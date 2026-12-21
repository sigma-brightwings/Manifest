/* serve.js — the station workshop's local server (2026-12-19).
 *
 *     node tools/workshop/serve.js [port]        (npm run workshop:serve)
 *
 * then open http://127.0.0.1:8733/ in a browser. `npm run workshop` is the
 * same server started inside the Electron shell, with a window of its own
 * (electron/workshop.js). Loopback only: it can
 * write into ref/ports and src/ports, so it answers nobody but this
 * machine.
 *
 * Why a server at all, when the game itself needs none: a page cannot
 * write a file, and the workshop has to save a .glb, run the converter on
 * it and run the game's own code on what the converter made. All three are
 * node, and all three are the project's existing tools run unchanged:
 *
 *   GET  /api/models              every model in ref/ports, and whether a port is handed it
 *   GET  /api/model?id=           its .glb (the plain working copy, else the stored .gz)
 *   POST /api/save?id=[&new=1]    write ref/ports/<id>.glb and its .gz
 *   POST /api/check?id=           convert the posted .glb alone (glb2hulls --ports) into a
 *                                 scratch folder, then ask the game what it made of it
 *                                 (gameread.js); nothing in the repo changes
 *   GET  /api/geo?c=              that check's triangles, as the game builds them
 *   POST /api/use?id=             save, convert at the production route grid (ROUTE_N=256),
 *                                 fold into src/ports.js (tools/merge-ports.cjs) and store
 *                                 the geometry's .gz, so the game wears it on its next load
 *
 * Everything else is the checkout served as files, the way tools/serve.js
 * serves it, packed .gz included (electron/packed.js).
 */
'use strict';
var http = require('http'), fs = require('fs'), path = require('path'), zlib = require('zlib'), os = require('os');
var cp = require('child_process');
var Packed = require('../../electron/packed.js');

var ROOT = path.resolve(__dirname, '..', '..');
var PORTS_DIR = path.join(ROOT, 'ref', 'ports');
var SCRATCH = path.join(os.tmpdir(), 'manifest-workshop-' + process.pid);
var port = parseInt(process.argv[2], 10) || 8733;

/* A model id is a filename stem: lower case, digits, dashes, dots. Nothing
 * that can climb out of ref/ports. */
var ID_RE = /^[a-z0-9][a-z0-9._-]{0,79}$/;
function validId(id) { return typeof id === 'string' && ID_RE.test(id) && id.indexOf('..') < 0; }

/* ---- which names a port is handed ------------------------------------- */
var NAMES = null;
function names() {
  if (NAMES) return NAMES;
  try {
    NAMES = JSON.parse(cp.execFileSync(process.execPath, [path.join(__dirname, 'gameread.js'), '--names'],
                                       { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 20, env: childEnv() }));
  } catch (e) { NAMES = { stems: [], prefixes: ['station-', 'city-', 'deep-'], failed: String(e.message || e) }; }
  return NAMES;
}
/* The stem a port would ask for: size, then livery, taken off. */
function handedOut(id, nm) {
  nm = nm || names();
  var stem = id.replace(/-(s|m|l)$/, '').replace(/-(navy|syn)$/, '');
  if (nm.stems.indexOf(stem) >= 0) return 'its name is in the game\'s pattern table (' + stem + ')';
  for (var i = 0; i < nm.prefixes.length; i++) {
    if (stem.indexOf(nm.prefixes[i]) === 0) return 'its name starts ' + nm.prefixes[i] + ', which puts it in a pool ports draw from';
  }
  return null;
}

function listModels() {
  var seen = {}, nm = names();
  fs.readdirSync(PORTS_DIR).forEach(function (f) {
    var m = /^(.*)\.glb(\.gz)?$/i.exec(f);
    if (!m || !validId(m[1])) return;
    var e = seen[m[1]] || (seen[m[1]] = { id: m[1], plain: false, packed: false });
    if (m[2]) e.packed = true; else e.plain = true;
  });
  return Object.keys(seen).sort().map(function (id) {
    var e = seen[id];
    e.handedOut = handedOut(id, nm);
    e.inGame = fs.existsSync(path.join(ROOT, 'src', 'ports', id + '.js')) || fs.existsSync(path.join(ROOT, 'src', 'ports', id + '.js.gz'));
    return e;
  });
}

function readModel(id) {
  var plain = path.join(PORTS_DIR, id + '.glb');
  if (fs.existsSync(plain)) return fs.readFileSync(plain);
  if (fs.existsSync(plain + '.gz')) return zlib.gunzipSync(fs.readFileSync(plain + '.gz'));
  return null;
}
/* The .gz is the tracked copy (tools/pack.cjs), so both are written, and
 * the same way pack writes it: level 9, no mtime, so an unchanged model
 * re-saved changes nothing in git. Git is the backup; there is no .prev. */
function writeModel(id, bytes) {
  var plain = path.join(PORTS_DIR, id + '.glb');
  fs.writeFileSync(plain, bytes);
  fs.writeFileSync(plain + '.gz', zlib.gzipSync(bytes, { level: 9 }));
}
function looksLikeGlb(b) { return b && b.length > 20 && b.toString('ascii', 0, 4) === 'glTF'; }

/* ---- running the tools ----------------------------------------------------
 * One job at a time: a conversion and a game read are each a few hundred
 * MB, and two checks fired by an impatient double-click must not fight. */
var queue = Promise.resolve();
function serial(fn) { var p = queue.then(fn, fn); queue = p.catch(function () {}); return p; }
/* The tools are node scripts, run by whatever binary is running this file.
 * Under `node tools/workshop/serve.js` that is node. Inside the Electron
 * shell (electron . --workshop, electron/workshop.js) it is Electron's own
 * binary, which handed a script would open a second copy of the app;
 * ELECTRON_RUN_AS_NODE makes it be the node it carries instead. */
function childEnv(extra, inElectron) {
  var env = Object.assign({}, process.env, extra || {});
  if (inElectron === undefined ? !!process.versions.electron : inElectron) env.ELECTRON_RUN_AS_NODE = '1';
  return env;
}
function run(args, env) {
  return new Promise(function (resolve) {
    cp.execFile(process.execPath, args, { cwd: ROOT, env: childEnv(env), maxBuffer: 64 << 20 },
      function (err, stdout, stderr) {
        resolve({ ok: !err, code: err ? (err.code || 1) : 0, out: String(stdout || ''), err: String(stderr || '') });
      });
  });
}
var checkN = 0;
function convert(id, bytes, routeN) {
  var n = ++checkN, dir = path.join(SCRATCH, String(n));
  /* A check is 5-10 MB of scratch; the page only ever asks for the latest
   * few, so older ones go. */
  try { fs.rmSync(path.join(SCRATCH, String(n - 3)), { recursive: true, force: true }); } catch (e) { /* gone already */ }
  fs.mkdirSync(path.join(dir, 'in'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'out'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'in', id + '.glb'), bytes);
  return run([path.join(ROOT, 'tools', 'glb2hulls.js'), path.join(dir, 'in'), path.join(dir, 'out', 'ports.js'), '--ports'],
             routeN ? { ROUTE_N: String(routeN) } : null)
    .then(function (r) { r.n = n; r.dir = dir; return r; });
}
/* Only the lines about this model: the converter's per-model line and the
 * notes and warnings indented under it, not its closing summary. */
function converterLines(out) {
  return out.split(/\r?\n/).filter(function (l) { return l.trim() && !/^wrote |^add <script|^\d+ port\(s\) converted/.test(l); });
}

function check(id, bytes) {
  return convert(id, bytes, null).then(function (c) {
    var res = { ok: c.ok, converter: converterLines(c.out + (c.err ? '\n' + c.err : '')), handedOut: handedOut(id) };
    if (!c.ok) return res;
    return run([path.join(__dirname, 'gameread.js'), path.join(c.dir, 'out'), id, path.join(c.dir, 'read')]).then(function (g) {
      if (!g.ok) { res.ok = false; res.game = (g.out + g.err).trim().split(/\r?\n/); return res; }
      res.read = JSON.parse(fs.readFileSync(path.join(c.dir, 'read.json'), 'utf8'));
      res.geo = '/api/geo?c=' + c.n;
      return res;
    });
  });
}

function use(id, bytes) {
  writeModel(id, bytes);
  return convert(id, bytes, 256).then(function (c) {
    var res = { ok: c.ok, converter: converterLines(c.out + (c.err ? '\n' + c.err : '')), handedOut: handedOut(id) };
    if (!c.ok) return res;
    return run([path.join(ROOT, 'tools', 'merge-ports.cjs'), path.join(c.dir, 'out')]).then(function (m) {
      res.merge = (m.out + m.err).trim();
      if (!m.ok) { res.ok = false; return res; }
      var geo = path.join(ROOT, 'src', 'ports', id + '.js');
      fs.writeFileSync(geo + '.gz', zlib.gzipSync(fs.readFileSync(geo), { level: 9 }));
      return res;
    });
  });
}

/* ---- http ------------------------------------------------------------------ */
function send(res, code, type, body) {
  res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store, no-cache, must-revalidate' });
  res.end(body);
}
function json(res, code, obj) { send(res, code, 'application/json', JSON.stringify(obj)); }
function body(req, limit) {
  return new Promise(function (resolve, reject) {
    var parts = [], size = 0;
    req.on('data', function (d) {
      size += d.length;
      if (size > limit) { reject(new Error('too large')); req.destroy(); return; }
      parts.push(d);
    });
    req.on('end', function () { resolve(Buffer.concat(parts)); });
    req.on('error', reject);
  });
}
var TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
              '.png': 'image/png', '.glb': 'model/gltf-binary' };

function serveFile(req, res, url) {
  var file = path.normalize(path.join(ROOT, decodeURIComponent(url)));
  if (file !== ROOT && file.indexOf(ROOT + path.sep) !== 0) return send(res, 403, 'text/plain', 'outside the checkout');
  var packed = null;
  try { packed = Packed.readPackedSync(file); } catch (e) { return send(res, 500, 'text/plain', 'unreadable'); }
  if (packed) return send(res, 200, TYPES[path.extname(file)] || 'application/octet-stream', packed);
  fs.readFile(file, function (err, data) {
    if (err) return send(res, 404, 'text/plain', 'not found');
    send(res, 200, TYPES[path.extname(file)] || 'application/octet-stream', data);
  });
}

/* Loopback is not the whole of "only this machine": any web page open in
 * the same browser can aim a request at 127.0.0.1. Two cheap locks keep a
 * stray page from writing into ref/ports. The Host must be this machine's
 * own name (a DNS-rebinding page arrives under its own hostname), and a
 * POST must carry the .glb content type, which a cross-site page can only
 * send after a CORS preflight that this server never answers. */
var LOCAL_HOST = /^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/i;
function trusted(req) {
  if (!LOCAL_HOST.test(req.headers.host || '')) return false;
  return req.method !== 'POST' || /^model\/gltf-binary\b/i.test(req.headers['content-type'] || '');
}

function handle(req, res) {
  if (!trusted(req)) return send(res, 403, 'text/plain', 'the workshop answers its own page on this machine only');
  var u = new URL(req.url, 'http://127.0.0.1');
  var p = u.pathname, id = u.searchParams.get('id');
  if (p === '/' || p === '/workshop') { res.writeHead(302, { Location: '/tools/workshop/index.html' }); res.end(); return; }
  if (p.indexOf('/api/') !== 0) return serveFile(req, res, p);
  if (p === '/api/models' && req.method === 'GET') return json(res, 200, { models: listModels(), names: names() });
  if (p === '/api/geo' && req.method === 'GET') {
    var c = parseInt(u.searchParams.get('c'), 10), f = path.join(SCRATCH, String(c), 'read.bin');
    if (!(c > 0) || !fs.existsSync(f)) return send(res, 404, 'text/plain', 'no such check');
    return send(res, 200, 'application/octet-stream', fs.readFileSync(f));
  }
  if (!validId(id)) return json(res, 400, { ok: false, error: 'a model name is lower-case letters, digits and dashes, like spine-m or my-dock-m' });
  if (p === '/api/model' && req.method === 'GET') {
    var b = readModel(id);
    return b ? send(res, 200, 'model/gltf-binary', b) : json(res, 404, { ok: false, error: 'no model ' + id + ' in ref/ports' });
  }
  if (req.method !== 'POST') return json(res, 405, { ok: false, error: 'POST that' });
  body(req, 256 << 20).then(function (bytes) {
    if (!looksLikeGlb(bytes)) return json(res, 400, { ok: false, error: 'that is not a .glb' });
    if (p === '/api/save') {
      var exists = !!readModel(id);
      if (u.searchParams.get('new') === '1' && exists) {
        return json(res, 409, { ok: false, error: id + ' is already a model in ref/ports; pick another name, or open it and save over it' });
      }
      writeModel(id, bytes);
      return json(res, 200, { ok: true, id: id, bytes: bytes.length, created: !exists, handedOut: handedOut(id) });
    }
    if (p === '/api/check') return serial(function () { return check(id, bytes); }).then(function (r) { json(res, 200, r); });
    if (p === '/api/use') return serial(function () { return use(id, bytes); }).then(function (r) { json(res, 200, r); });
    json(res, 404, { ok: false, error: 'no such call' });
  }).catch(function (e) { json(res, 500, { ok: false, error: String(e && e.message || e) }); });
}

/* Start answering, on loopback only. Port 0 lets the system pick one,
 * which is what the Electron shell asks for: it opens its own window on
 * whatever comes back, so nothing has to be free or remembered. Resolves
 * to the port. */
var started = null, server = null, tidies = false;
function start(onPort) {
  if (started) return started;
  fs.mkdirSync(SCRATCH, { recursive: true });
  if (!tidies) {
    tidies = true;
    process.on('exit', function () { try { fs.rmSync(SCRATCH, { recursive: true, force: true }); } catch (e) { /* best effort */ } });
  }
  started = new Promise(function (resolve, reject) {
    server = http.createServer(handle);
    /* A port that is taken must not be remembered as the answer: the next
     * ask gets a fresh try, not the same refusal for ever. */
    server.once('error', function (e) { started = null; server = null; reject(e); });
    server.listen(onPort || 0, '127.0.0.1', function () { resolve(server.address().port); });
  });
  return started;
}
/* Stop answering. Nothing in the app needs this (the server lives as long
 * as the process); the test does, or a server left listening would keep
 * it from ever finishing. */
function stop() {
  var s = server;
  started = null; server = null;
  return new Promise(function (resolve) { if (s) s.close(function () { resolve(); }); else resolve(); });
}

if (require.main === module) {
  process.on('SIGINT', function () { process.exit(0); });
  start(port).then(function (p) {
    console.log('station workshop on http://127.0.0.1:' + p + '/   (Ctrl+C to stop)');
  }, function (e) {
    console.error('the station workshop could not start on port ' + port + ': ' + e.message);
    process.exit(1);
  });
}

module.exports = { start: start, stop: stop, childEnv: childEnv, validId: validId, trusted: trusted, handedOut: handedOut, listModels: listModels, converterLines: converterLines, handle: handle };
