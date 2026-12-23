/* probe-launcher.cjs - look at the developer launcher in the real shell
 * (2026-12-19).
 *
 *     node tools/probe-launcher.cjs [outdir]
 *
 * Starts `electron . --launcher` with a scratch profile and a DevTools
 * port, screenshots the launcher, runs the `design` tests from it and
 * waits for them to finish, then presses a designer button and reports the
 * game window's address. Closes the app at the end.
 */
'use strict';
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const ROOT = path.join(__dirname, '..');
const PORT = 9335;
const outdir = path.resolve(process.argv[2] || path.join(ROOT, 'Claude outputs', 'electron'));
fs.mkdirSync(outdir, { recursive: true });
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'launcher-probe-'));
/* PROBE_EXE=<built exe> looks at a built app instead, started with --dev
 * as the "Manifest (dev)" shortcut starts it (2026-12-20). */
const built = process.env.PROBE_EXE;
const exe = built || require('electron');
const child = spawn(exe, (built ? ['--dev'] : ['.']).concat(['--launcher', '--remote-debugging-port=' + PORT]),
                    { cwd: built ? path.dirname(built) : ROOT, stdio: ['ignore', 'pipe', 'pipe'], env: Object.assign({}, process.env, { MANIFEST_PROBE_USERDATA: scratch }) });
const wait = (ms) => new Promise(r => setTimeout(r, ms));

async function connect(match) {
  for (let i = 0; i < 60; i++) {
    try {
      const list = await (await fetch('http://127.0.0.1:' + PORT + '/json')).json();
      const t = list.find(x => x.type === 'page' && match(x.url));
      if (t) {
        const ws = new WebSocket(t.webSocketDebuggerUrl);
        await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
        let id = 0; const pending = {};
        ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && pending[d.id]) { pending[d.id](d); delete pending[d.id]; } };
        const send = (method, params) => new Promise(res => { const n = ++id; pending[n] = res; ws.send(JSON.stringify({ id: n, method, params: params || {} })); });
        return { send, ws, url: t.url };
      }
    } catch (e) { /* not up yet */ }
    await wait(500);
  }
  throw new Error('no page matching');
}
const evalIn = async (c, expr) => (await c.send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true })).result.result.value;

(async () => {
  try {
    const L = await connect(u => /launcher\.html/.test(u));
    await wait(1500);
    const shot = await L.send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(outdir, 'launcher.png'), Buffer.from(shot.result.data, 'base64'));
    console.log('shot launcher.png');
    console.log('folder shown: ' + await evalIn(L, "document.getElementById('folder').textContent"));
    await evalIn(L, "document.getElementById('group').value='design'; document.getElementById('tests').click(); true");
    for (let i = 0; i < 120; i++) {
      const t = await evalIn(L, "document.getElementById('log').textContent");
      if (/-- finished, exit/.test(t)) { console.log('tests: ' + t.trim().split('\n').slice(-3).join(' | ')); break; }
      await wait(1000);
    }
    const shot2 = await L.send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(outdir, 'launcher-tests.png'), Buffer.from(shot2.result.data, 'base64'));
    await evalIn(L, "document.querySelector('[data-design=orbit]').click(); true");
    const G = await connect(u => /^game:\/\//.test(u));
    console.log('game opened at ' + G.url);
    await evalIn(L, "document.getElementById('play').click(); true");
    await wait(1500);
    const list = await (await fetch('http://127.0.0.1:' + PORT + '/json')).json();
    console.log('game windows after Play: ' + list.filter(x => x.type === 'page' && /^game:/.test(x.url)).length + ' (' +
                list.filter(x => /^game:/.test(x.url)).map(x => x.url).join(', ') + ')');
  } catch (e) { console.log('probe failed: ' + e.message); }
  child.kill();
  setTimeout(() => process.exit(0), 500);
})();
