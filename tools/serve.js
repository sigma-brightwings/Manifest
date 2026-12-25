/* serve.js — a throwaway static server for playtesting.
 *
 *     node tools/serve.js [port] [--lan]
 *
 * The game itself needs no server: index.html runs from the file system,
 * which is the whole point of the plain <script> tags. This exists only so
 * a browser automation harness can drive it, and it sends no-store on
 * everything because a cached src/main.js is a playtest of yesterday's
 * build that looks exactly like a playtest of today's.
 *
 * --lan (2026-12-17) also answers the rest of the home network, so a phone
 * on the same Wi-Fi can open http://<this machine>:8732/?start=arrival.
 * Off unless asked: the default stays loopback-only, because this serves
 * the whole checkout to whoever can reach the port. Windows will ask once
 * whether node may accept connections on private networks.
 */
var http = require('http'), fs = require('fs'), path = require('path');
var Packed = require('../electron/packed.js');
var args = process.argv.slice(2);
var lan = args.indexOf('--lan') >= 0;
var port = parseInt(args.filter(function (a) { return a !== '--lan'; })[0], 10) || 8732;
var root = path.resolve(__dirname, '..');
var TYPES = { '.html': 'text/html', '.js': 'text/javascript',
              '.css': 'text/css', '.json': 'application/json',
              /* The reader model (src/embedder.js): a module script, its
               * WebAssembly runtime — which the browser refuses to stream
               * under any other type — and the weights. */
              '.mjs': 'text/javascript', '.wasm': 'application/wasm',
              '.onnx': 'application/octet-stream' };

http.createServer(function (req, res) {
  var url = req.url.split('?')[0];
  if (url === '/') url = '/index.html';
  var file = path.join(root, url);
  /* With the separator: without it a folder beside this one whose name
   * starts the same (Manifest-old) passed as inside it. */
  if (file !== root && file.indexOf(root + path.sep) !== 0) { res.writeHead(403); res.end(); return; }
  /* Stored packed (tools/pack.cjs): answer for a .gz-only file with its
   * unpacked bytes, exactly as the .exe does (electron/packed.js). */
  var packed = null;
  try { packed = Packed.readPackedSync(file); } catch (e) { res.writeHead(500); res.end('unreadable'); return; }
  if (packed) {
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'text/plain',
                         'Cache-Control': 'no-store, no-cache, must-revalidate' });
    res.end(packed);
    return;
  }
  fs.readFile(file, function (err, data) {
    if (err) { res.writeHead(404); res.end('not found'); return; }
    res.writeHead(200, {
      'Content-Type': TYPES[path.extname(file)] || 'text/plain',
      'Cache-Control': 'no-store, no-cache, must-revalidate'
    });
    res.end(data);
  });
}).listen(port, lan ? '0.0.0.0' : '127.0.0.1', function () {
  console.log('serving ' + root + ' on http://127.0.0.1:' + port);
  if (!lan) return;
  var nets = require('os').networkInterfaces();
  Object.keys(nets).forEach(function (name) {
    nets[name].forEach(function (n) {
      if (n.family === 'IPv4' && !n.internal)
        console.log('  on the network (' + name + '): http://' + n.address + ':' + port + '/?start=arrival');
    });
  });
});
