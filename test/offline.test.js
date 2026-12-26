/* offline.test.js - the game reaches nothing but its own files (2026-12-25).
 *
 *     node test/offline.test.js
 *
 * The README tells players so, and this is what keeps it true: the policy
 * the browser enforces, the rule the desktop shell enforces, and a read of
 * every shipped script for an address or a way out that should not be there.
 */
var fs = require('fs'), path = require('path'), crypto = require('crypto');
var ROOT = path.join(__dirname, '..');
var pass = 0, fail = 0;
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  ok   ' + name); }
  else { fail++; console.log('  FAIL ' + name + (detail !== undefined ? '   ' + detail : '')); }
}
function read(f) { return fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/\r\n/g, '\n'); }

/* ---- the page's own policy ---- */
var html = read('index.html');
var m = /http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(html);
check('the game page carries a policy', !!m);
var policy = {};
(m ? m[1] : '').split(';').forEach(function (d) { var w = d.trim().split(/\s+/); policy[w[0]] = w.slice(1); });
check('it comes before the first script', m && html.indexOf('Content-Security-Policy') < html.indexOf('<script'));
check('a page may connect only to where it came from', String(policy['connect-src']) === "'self'", policy['connect-src']);
var allowed = /^('self'|'none'|'unsafe-eval'|'wasm-unsafe-eval'|'unsafe-inline'|data:|blob:|'sha256-[^']+')$/;
Object.keys(policy).forEach(function (k) {
  var odd = policy[k].filter(function (v) { return !allowed.test(v); });
  check(k + ' names no other address', policy[k].length > 0 && !odd.length, odd.join(' '));
});
check('inline scripts are allowed one by one, not all at once', (policy['script-src'] || []).indexOf("'unsafe-inline'") < 0);
(html.match(/<script>[\s\S]*?<\/script>/g) || []).forEach(function (s, i) {
  var h = "'sha256-" + crypto.createHash('sha256').update(s.slice(8, -9)).digest('base64') + "'";
  check('inline script ' + (i + 1) + ' is the one the policy names', (policy['script-src'] || []).indexOf(h) >= 0, 'put ' + h + ' in script-src');
});

/* ---- the shipped scripts ---- */
var WAYS_OUT = /\b(WebSocket|EventSource|sendBeacon|RTCPeerConnection|WebTransport|importScripts|serviceWorker)\b/;
var files = fs.readdirSync(path.join(ROOT, 'src')).filter(function (f) { return /\.js$/.test(f); });
var outs = [], sinks = [], askers = [];
files.forEach(function (f) {
  var t = read('src/' + f);
  if (WAYS_OUT.test(t)) outs.push(f + ': ' + WAYS_OUT.exec(t)[0]);
  if (/\b(fetch\s*\(|XMLHttpRequest\s*\()/.test(t.replace(/prefetch\s*\(/g, ''))) askers.push(f);
  (t.match(/(innerHTML|outerHTML)\s*\+?=(?!=)\s*[^;\n]*|insertAdjacentHTML|document\.write\b/g) || []).forEach(function (s) {
    if (!/=\s*''$/.test(s)) sinks.push(f + ': ' + s);
  });
});
check('no script opens a socket, a beacon or a peer connection', !outs.length, outs.join('; '));
/* writermodel.js (the radio's letter writer, a test, off by default) reads its
 * weights as a file. It may, on one condition: the only address in it is the
 * game's own folder. */
check('only the station loader and the letter writer ask for files', String(askers) === 'ports.js,writermodel.js', askers.join(', '));
var writer = read('src/writermodel.js').replace(/\/\*[\s\S]*?\*\//g, '');
check('the letter writer reads one file, from the game\'s own folder',
  (writer.match(/\bfetch\s*\(/g) || []).length === 1 && /fetch\(new URL\(FILE, base\)\)/.test(writer) &&
  /base = new URL\('\.\.\/', import\.meta\.url\)/.test(writer) && /FILE = 'lang\/writer\/[\w.-]+'/.test(writer) &&
  !/\w+:\/\//.test(writer) && !/loadModelFromUrl|loadModelFromHF/.test(writer));
check('no script writes text into the page as HTML', !sinks.length, sinks.join('; '));
/* The game has a clipboard of its own (src/clipboard.js, 2026-12-25). The
 * developer's panel may put its link on the computer's; nothing reads it. */
var clips = files.filter(function (f) { return /navigator\s*\.\s*clipboard|execCommand|clipboardData/.test(read('src/' + f).replace(/\/\*[\s\S]*?\*\//g, '')); });
check('no script but the developer\'s panel touches the computer\'s clipboard', String(clips) === 'devharness.js', clips.join(', '));
check('and that one only writes to it', !/clipboard\s*\.\s*read/.test(read('src/devharness.js')));
check('the reader model may not be downloaded', /env\.allowRemoteModels = false/.test(read('src/embedder.js')));

/* ---- the desktop shell ---- */
var O = require('../electron/offline.js');
[['game://psg/index.html', true], ['file:///x/src/main.js', true], ['data:text/plain,a', true], ['blob:game://psg/1', true],
 ['https://example.com/', false], ['http://127.0.0.1:8080/', false], ['wss://example.com/', false], ['ftp://example.com/', false], ['nonsense', false]
].forEach(function (c) { check('a player\'s run: ' + c[0] + (c[1] ? ' is read' : ' is refused'), O.mayRequest(c[0], false) === c[1]); });
check('a developer\'s run reaches this machine', O.mayRequest('http://127.0.0.1:8080/', true));
check('and still nowhere else', !O.mayRequest('https://example.com/', true) && !O.mayRequest('http://127.0.0.1.example.com/', true) && !O.mayRequest('http://192.168.0.2/', true));
check('the mouse may be held', O.mayUse('pointerLock', false));
['media', 'geolocation', 'notifications', 'clipboard-read', 'openExternal', 'usb', 'midi'].forEach(function (p) {
  check(p + ' is refused', !O.mayUse(p, false) && !O.mayUse(p, true));
});
var main = read('electron/main.js');
check('the shell puts the rule in force before a window opens', /whenReady\(\)\.then\(\(\) => \{\n  keepOffline\(\);/.test(main));
check('every window keeps the page in its sandbox', !/nodeIntegration: true|contextIsolation: false|sandbox: false|webSecurity: false/.test(main + read('electron/workshop.js')));

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
