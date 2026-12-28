/* gpucheck.test.js - the desktop build notices when Windows hands it the
 * wrong graphics chip (2026-12-24).
 *
 *     node test/gpucheck.test.js
 *
 * Astra, 2026-12-22: "for the game launcher, can we force the RX 540 to be
 * used?" The game asks (electron/main.js, src/gl.js) and Windows decides,
 * so what the shell can do is look at what it got and say so. Pinned: what
 * counts as the wrong card and, as much, what does not (the old 5420 has
 * only an Intel chip and must never be nagged); the words; the page's
 * question; and main.js itself, run whole against a stand-in for Electron,
 * so the warning is shown when it should be and only then. Whether the
 * real Windows box reads well can only be seen on the Crawler.
 */
'use strict';
var fs = require('fs'), os = require('os'), path = require('path'), vm = require('vm'), Module = require('module');
var EventEmitter = require('events');
var pass = 0, fail = 0;
function check(name, ok, info) {
  if (ok) { pass++; console.log('  ok   ' + name); }
  else { fail++; console.log('  FAIL ' + name + (info !== undefined ? '   ' + info : '')); }
}
var GC = require('../electron/gpu-check.js');

var UHD = 'ANGLE (Intel, Intel(R) UHD Graphics 620 (0x00005917) Direct3D11 vs_5_0 ps_5_0, D3D11)';
var RX = 'ANGLE (AMD, Radeon RX 540 Series (0x0000699F) Direct3D11 vs_5_0 ps_5_0, D3D11)';
var SWIFT = 'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)';
var WARP = 'ANGLE (Microsoft, Microsoft Basic Render Driver (0x0000008C) Direct3D11 vs_5_0 ps_5_0, D3D11)';
var INTEL = { vendorId: 0x8086, deviceId: 0x5917 }, AMD = { vendorId: 0x1002, deviceId: 0x699f },
    NV = { vendorId: 0x10de, deviceId: 1 }, MS = { vendorId: 0x1414, deviceId: 0x8c };

console.log('--- which card, and is it the wrong one ---');
var j = GC.judge(UHD, [INTEL, AMD, MS]);
check('the Crawler on its Intel chip: wrong', j.wrong && j.kind === 'integrated' && j.better === 'AMD Radeon card', JSON.stringify(j));
check('the chip is named without the driver talk', j.name === 'Intel(R) UHD Graphics 620', j.name);
j = GC.judge(RX, [INTEL, AMD, MS]);
check('the Crawler on its RX 540: right', !j.wrong && j.kind === 'card' && j.name === 'Radeon RX 540 Series', JSON.stringify(j));
j = GC.judge(UHD, [INTEL, MS]);
check('the old 5420, Intel only: nothing better, so not wrong', !j.wrong && j.kind === 'integrated' && !j.better, JSON.stringify(j));
check('Intel beside an NVIDIA card: wrong', GC.judge(UHD, [NV, INTEL]).better === 'NVIDIA card');
check('AMD\'s own integrated chip beside an NVIDIA card: wrong',
      GC.judge('ANGLE (AMD, AMD Radeon(TM) Graphics (0x00001638) Direct3D11 vs_5_0 ps_5_0, D3D11)', [AMD, NV]).wrong);
check('and by itself: not wrong', !GC.judge('ANGLE (AMD, AMD Radeon(TM) Graphics (0x00001638) Direct3D11 vs_5_0 ps_5_0, D3D11)', [AMD]).wrong);
check('no list of cards: never accused on a guess', !GC.judge(UHD, null).wrong && !GC.judge(UHD, []).wrong);
check('SwiftShader with a card in the machine: wrong', GC.judge(SWIFT, [INTEL, AMD]).wrong && GC.judge(SWIFT, [INTEL]).kind === 'software');
check('Microsoft\'s software driver too', GC.judge(WARP, [AMD, MS]).kind === 'software' && GC.judge(WARP, [AMD, MS]).wrong);
check('software with no card at all (a virtual machine): nothing to be done, so not wrong', !GC.judge(SWIFT, [MS]).wrong);
[null, undefined, ''].forEach(function (r) {
  var k = GC.judge(r, [INTEL, AMD]);
  check('no answer from the page (' + JSON.stringify(r) + '): unknown, not wrong', k.kind === 'unknown' && !k.wrong && !!GC.line(k));
});
check('a string that is not ANGLE\'s is shown as it is', GC.judge('AMD Radeon RX 6600', [AMD]).name === 'AMD Radeon RX 6600');

console.log('--- the words ---');
check('Microsoft\'s software driver is not a chip to choose', GC.chips([INTEL, AMD, MS]) === 2 && GC.chips([INTEL, MS]) === 1 && GC.chips(null) === 0);
var n = GC.notice(GC.judge(UHD, [INTEL, AMD]), 'X:\\Manifest\\node_modules\\electron\\dist\\electron.exe');
var all = n.message + '\n' + n.detail;
check('it says which chip, and which card it should be', /Intel\(R\) UHD Graphics 620/.test(all) && /AMD Radeon card/.test(n.message), all);
check('it names the program to look for in the Windows list', all.indexOf('dist\\electron.exe') > 0);
check('it says what to pick, and to start again', /High performance/.test(all) && /starts it again/.test(all));
var s = GC.notice(GC.judge(SWIFT, [INTEL, AMD]), 'M.exe');
check('software drawing gets its own words, about the driver', /without a graphics card/.test(s.message) && /driver/.test(s.detail) && !/High performance/.test(s.detail));
check('the launcher\'s line says right and wrong differently',
      /should/.test(GC.line(GC.judge(UHD, [INTEL, AMD]))) && !/should/.test(GC.line(GC.judge(RX, [INTEL, AMD]))));

console.log('--- the question put to the page ---');
function page(win) { return vm.runInNewContext(GC.PAGE_PROBE, win); }
check('the game\'s own record is used when there is one, and no context is made',
      page({ window: { GLWorld: { adapter: RX } }, document: { createElement: function () { throw new Error('no'); } } }) === RX);
var asked = null, lost = 0;
var fakeGl = { getExtension: function (e) { return e === 'WEBGL_lose_context' ? { loseContext: function () { lost++; } } : { UNMASKED_RENDERER_WEBGL: 7 }; },
               getParameter: function (p) { return p === 7 ? UHD : 'x'; } };
var got = page({ window: {}, document: { createElement: function () { return { getContext: function (k, o) { asked = o; return fakeGl; } }; } } });
check('otherwise it asks, for the fast card as the game does', got === UHD && asked && asked.powerPreference === 'high-performance');
check('and gives the context back', lost === 1);
check('no WebGL at all: null, not a throw', page({ window: {}, document: { createElement: function () { return { getContext: function () { return null; } }; } } }) === null);

/* ---- main.js, whole, against a stand-in Electron ------------------------ */
var MAIN = path.join(__dirname, '..', 'electron', 'main.js');
var tick = function () { return new Promise(function (r) { setTimeout(r, 15); }); };

async function run(o) {
  var ud = o.userData || fs.mkdtempSync(path.join(os.tmpdir(), 'gpucheck-'));
  var seen = { boxes: [], opened: [], wins: [], ipc: {}, switches: [], reg: [], restarts: 0, quits: 0, exits: 0, envAt: null, full: [] };
  /* A stand-in for reg.exe: one value, as Windows prints and answers it. */
  seen.value = o.value || '';
  function execFile(exe, args, opt, cb) {
    seen.reg.push({ exe: exe, args: args, opt: opt });
    if (o.regDead) return cb(Object.assign(new Error('spawn ENOENT'), { code: 'ENOENT' }));
    var v = args.indexOf('/v'), name = args[v + 1], none = Object.assign(new Error('exit 1'), { code: 1 });
    if (args[0] === 'query') return seen.value ? cb(null, '\r\n' + args[1] + '\r\n    ' + name + '    REG_SZ    ' + seen.value + '\r\n\r\n') : cb(none);
    if (o.regDeaf) return cb(null, '');
    seen.value = args[0] === 'add' ? args[args.indexOf('/d') + 1] : ''; cb(null, '');
  }
  function Win() {
    var w = this; EventEmitter.call(w); seen.wins.push(w);
    w.webContents = new EventEmitter();
    w.webContents.setWindowOpenHandler = function () {}; w.webContents.send = function () {};
    w.webContents.executeJavaScript = function () { return o.pageThrows ? Promise.reject(new Error('gone')) : Promise.resolve(o.renderer); };
    ['show', 'focus', 'loadFile'].forEach(function (k) { w[k] = function () {}; });
    w.loadURL = function (u) { w.url = u; };
    w.isDestroyed = function () { return !!w.dead; };
    w.isVisible = function () { return true; }; w.isMinimized = function () { return false; };
    /* As the real one is on Linux: told it is full screen it believes it,
     * whatever the desktop did, and being told again does nothing. */
    w.says = true; w.big = !o.losesFull; w.isFullScreen = function () { return w.says; };
    w.setFullScreen = function (v) { seen.full.push(v); if (v !== w.says) { w.says = v; w.big = v && !o.neverFull; } };
    w.getBounds = function () { return w.big ? { x: 0, y: 0, width: 1920, height: 1080 } : { x: 240, y: 70, width: 1440, height: 900 }; };
  }
  Object.setPrototypeOf(Win.prototype, EventEmitter.prototype);
  Win.getAllWindows = function () { return seen.wins; };
  var app = new EventEmitter();
  Object.assign(app, { isPackaged: !!o.packaged, getPath: function () { return ud; }, setPath: function () {}, getVersion: function () { return '0'; }, quit: function () { seen.quits++; }, relaunch: function () { seen.restarts++; seen.envAt = Object.assign({}, process.env); }, exit: function () { seen.exits++; },
    commandLine: { appendSwitch: function (x) { seen.switches.push(x); } }, whenReady: function () { return Promise.resolve(); },
    getGPUInfo: function () { return o.noInfo ? Promise.reject(new Error('no')) : Promise.resolve({ gpuDevice: o.devices }); } });
  var fake = { app: app, BrowserWindow: Win, Menu: { setApplicationMenu: function () {} }, net: {},
    session: { defaultSession: { webRequest: { onBeforeRequest: function (f) { seen.filter = f; } },
      setPermissionRequestHandler: function (f) { seen.ask = f; }, setPermissionCheckHandler: function () {} } },
    protocol: { registerSchemesAsPrivileged: function () {}, handle: function () {} },
    shell: { openExternal: function (u) { seen.opened.push(u); return Promise.resolve(); } },
    ipcMain: { handle: function (k, f) { seen.ipc[k] = f; } },
    screen: { getDisplayMatching: function () { return { bounds: { x: 0, y: 0, width: 1920, height: 1080 } }; } },
    dialog: { showMessageBox: function (w, b) { seen.boxes.push(b); return Promise.resolve(o.answer || { response: 1, checkboxChecked: false }); } } };
  var load = Module._load, argv = process.argv, plat = Object.getOwnPropertyDescriptor(process, 'platform'), env = process.env;
  Module._load = function (r) { return r === 'electron' ? fake : r === 'node:child_process' ? { execFile: execFile, spawn: function () {} } : load.apply(this, arguments); };
  process.argv = ['electron', '.'].concat(o.argv || []);
  Object.defineProperty(process, 'platform', { value: o.platform || 'win32' });
  process.env = Object.assign({}, env, { MANIFEST_PROBE_USERDATA: '', MANIFEST_REPORT: '' }, o.env || {});
  var log = console.log; console.log = function () {};
  try {
    delete require.cache[MAIN]; require(MAIN); await tick();
    for (var i = 0; i < (o.loads || 1); i++) { seen.wins[0].webContents.emit('did-finish-load'); await tick(); }
    if (o.then) await o.then(seen);
  } finally {
    console.log = log; Module._load = load; process.argv = argv; process.env = env; Object.defineProperty(process, 'platform', plat);
  }
  seen.userData = ud;
  return seen;
}
var both = [INTEL, AMD, MS], game = ['--no-launcher'];

(async function () {
  console.log('--- the shell, start to warning ---');
  var r = await run({ argv: game, renderer: UHD, devices: both });
  check('on the wrong chip, one warning', r.boxes.length === 1, r.boxes.length);
  check('it can be dismissed, and Escape plays on', r.boxes[0] && r.boxes[0].buttons.length === 2 && r.boxes[0].cancelId === 1);
  check('playing on opens nothing', r.opened.length === 0);
  check('the request for the fast card is still made', r.switches.indexOf('force_high_performance_gpu') >= 0);
  check('a released build warns too', (await run({ packaged: true, renderer: UHD, devices: both })).boxes.length === 1);
  /* The shell's offline rule is really in force (electron/offline.js), in a
   * released build and a developer's, not only written down. */
  function asked(s, url) { var c; s.filter({ url: url }, function (a) { c = a.cancel; }); return c; }
  var said = console.error; console.error = function () {};
  var rel = await run({ packaged: true, renderer: RX, devices: both });
  check('a released build refuses an outside address, and this machine', rel.filter && asked(rel, 'https://example.com/') === true && asked(rel, 'http://127.0.0.1:80/') === true);
  check('and still reads its own files', asked(rel, 'game://psg/index.html') === false);
  check('a developer\'s build refuses an outside address too', asked(r, 'https://example.com/') === true && asked(r, 'http://127.0.0.1:80/') === false);
  console.error = said;
  var mic; rel.ask(null, 'media', function (v) { mic = v; });
  check('the microphone and camera are refused', mic === false);
  check('on the RX 540, silence', (await run({ argv: game, renderer: RX, devices: both })).boxes.length === 0);
  check('on an Intel-only laptop, silence', (await run({ argv: game, renderer: UHD, devices: [INTEL, MS] })).boxes.length === 0);
  check('a page loaded again does not warn again', (await run({ argv: game, renderer: UHD, devices: both, loads: 3 })).boxes.length === 1);
  r = await run({ argv: game, renderer: UHD, devices: both, answer: { response: 0, checkboxChecked: false } });
  check('the button names the card, sets it for this program, and starts again',
        r.boxes[0].buttons[0] === 'Use the AMD Radeon card' && r.value === 'GpuPreference=2;' && r.restarts === 1 && r.quits === 1 && !r.opened.length, JSON.stringify([r.boxes[0].buttons, r.value, r.restarts]));
  r = await run({ argv: game, renderer: UHD, devices: both, answer: { response: 1, checkboxChecked: false } });
  check('playing on changes nothing in Windows', r.reg.length === 0 && r.restarts === 0);
  r = await run({ argv: game, renderer: UHD, devices: both, regDead: true, answer: { response: 0, checkboxChecked: false } });
  check('if it cannot be set, Windows\' own page opens', r.opened.join() === 'ms-settings:display-advancedgraphics' && r.restarts === 0, r.opened.join());
  r = await run({ argv: game, renderer: UHD, devices: both, value: 'GpuPreference=2;', answer: { response: 0, checkboxChecked: false } });
  check('set already and Windows took no notice: its page, not a restart for ever', r.opened.length === 1 && r.restarts === 0);
  r = await run({ packaged: true, renderer: UHD, devices: both, env: { PORTABLE_EXECUTABLE_FILE: 'X:\\M.exe' }, answer: { response: 0, checkboxChecked: false } });
  check('the portable build is set, and asks to be started again by hand', r.value === 'GpuPreference=2;' && r.restarts === 0 && r.boxes.length === 2 && /start it again/.test(r.boxes[1].detail));
  r = await run({ argv: game, renderer: UHD, devices: both, answer: { response: 1, checkboxChecked: true } });
  check('told not to say so again, it does not', (await run({ argv: game, renderer: UHD, devices: both, userData: r.userData })).boxes.length === 0);
  check('off Windows, where those steps mean nothing, silence', (await run({ argv: game, renderer: UHD, devices: both, platform: 'linux' })).boxes.length === 0);
  check('a probe is never stopped by a box', (await run({ argv: game, renderer: UHD, devices: both, env: { MANIFEST_PROBE_USERDATA: os.tmpdir() } })).boxes.length === 0);
  check('crawler-play\'s test profile is a person playing, so it is told',
        (await run({ argv: game, renderer: UHD, devices: both, env: { MANIFEST_PROBE_USERDATA: os.tmpdir(), MANIFEST_REPORT: path.join(os.tmpdir(), 'r.json'), MANIFEST_REPORT_DELAY_MS: '1' } })).boxes.length === 1);
  check('a page that will not answer costs nothing', (await run({ argv: game, pageThrows: true, devices: both })).boxes.length === 0);
  check('nor does a missing list of cards', (await run({ argv: game, renderer: UHD, noInfo: true })).boxes.length === 0);

  console.log('--- the launcher ---');
  var a, after;
  r = await run({ renderer: UHD, devices: both, then: async function (x) {
    a = await x.ipc['launcher:gpu'](); x.ipc['launcher:play']({}, { seed: 'k' });
    after = x.wins[1]; after.webContents.emit('did-finish-load'); await tick();
  } });
  check('it says it on its own page', a && a.wrong && /Intel/.test(a.line), JSON.stringify(a));
  check('and Play does not then say it a second time', after && /^game:/.test(after.url) && r.boxes.length === 0, r.boxes.length);
  r = await run({ renderer: RX, devices: both, then: async function (x) { a = await x.ipc['launcher:gpu'](); } });
  check('on the right card it just names it', a && !a.wrong && /RX 540/.test(a.line), JSON.stringify(a));
  r = await run({ renderer: UHD, devices: both, then: async function (x) { await x.ipc['launcher:gpuSettings'](); } });
  check('its button opens the same Windows page', r.opened.join() === 'ms-settings:display-advancedgraphics');

  console.log('--- the launcher\'s choice of card ---');
  var GP = require('../electron/gpu-pref.js');
  check('Windows\' words are read', GP.choiceIn('GpuPreference=2;') === 'fast' && GP.choiceIn('SwapEffectUpgradeEnable=1;GpuPreference=1;') === 'saver' &&
        GP.choiceIn('GpuPreference=0;') === 'auto' && GP.choiceIn('') === 'auto');
  check('what else Windows keeps there is carried across', GP.valueFor('fast', 'SwapEffectUpgradeEnable=1;GpuPreference=1;') === 'SwapEffectUpgradeEnable=1;GpuPreference=2;');
  check('and left behind when the choice goes back to Windows', GP.valueFor('auto', 'SwapEffectUpgradeEnable=1;GpuPreference=2;') === 'SwapEffectUpgradeEnable=1;' && GP.valueFor('auto', 'GpuPreference=2;') === '');
  check('a program in a folder with spaces is read rightly', GP.valueOf('\r\nHKEY_CURRENT_USER\\X\r\n    C:\\A game\\M.exe    REG_SZ    GpuPreference=2;\r\n') === 'GpuPreference=2;');
  var b1, b2, b3, ver;
  r = await run({ renderer: UHD, devices: both, value: 'SwapEffectUpgradeEnable=1;', then: async function (x) {
    a = await x.ipc['launcher:gpu'](); ver = x.ipc['launcher:version']();
    b1 = await x.ipc['launcher:setGpu']({}, 'fast'); b2 = x.value;
    b3 = await x.ipc['launcher:setGpu']({}, 'fast" & calc'); x.ipc['launcher:restart']();
  } });
  check('it opens on what Windows has, and can be changed', a.choice === 'auto' && a.canChoose === true && a.note.indexOf(process.execPath) > 0, JSON.stringify(a));
  check('forcing the powerful card sets it and keeps the rest', b1.ok && b1.restarts && b2 === 'SwapEffectUpgradeEnable=1;GpuPreference=2;', b2);
  check('a choice that is not one is refused, and nothing is written', !b3.ok && r.value === b2, JSON.stringify(b3));
  check('its button starts Manifest again', r.restarts === 1 && r.quits === 1);
  check('only this program\'s own value is ever named, in a list and not a shell line', r.reg.length > 0 && r.reg.every(function (c) {
    return /System32[\\/]reg\.exe$/.test(c.exe) && Array.isArray(c.args) && !c.opt.shell && c.args[1] === GP.KEY && c.args[c.args.indexOf('/v') + 1] === process.execPath; }));
  check('the version is the release\'s own, with its name', ver.label === require('../src/release.js').label() && /^[0-9a-f]{0,7}$/.test(ver.commit), JSON.stringify(ver));
  await run({ renderer: UHD, devices: both, regDeaf: true, then: async function (x) { b1 = await x.ipc['launcher:setGpu']({}, 'fast'); } });
  check('if Windows does not keep it, that is said and not called saved', !b1.ok && /did not keep/.test(b1.why), JSON.stringify(b1));
  await run({ renderer: UHD, devices: [INTEL, MS], then: async function (x) { a = await x.ipc['launcher:gpu'](); } });
  check('one chip: nothing to choose, and it says so', !a.canChoose && /one graphics chip/.test(a.note));
  await run({ renderer: UHD, devices: [INTEL, MS], value: 'GpuPreference=2;', then: async function (x) { a = await x.ipc['launcher:gpu'](); } });
  check('but a choice already made can be taken back', a.canChoose && a.choice === 'fast');
  r = await run({ renderer: UHD, devices: both, platform: 'darwin', then: async function (x) { a = await x.ipc['launcher:gpu'](); b1 = await x.ipc['launcher:setGpu']({}, 'fast'); } });
  check('on neither Windows nor Linux it is switched off, and reg.exe is never run', !a.canChoose && !b1.ok && r.reg.length === 0);

  console.log('--- on Linux ---');
  var GL = require('../electron/gpu-linux.js'), clean = { DRI_PRIME: '', MANIFEST_CARD: '' };
  check('Mesa\'s names are read plainly', GC.judge('ANGLE (AMD, AMD Radeon RX 540 Series (polaris12, LLVM 17.0.6, DRM 3.57, 6.8.0-51-generic), OpenGL 4.6)', [INTEL, AMD]).name === 'AMD Radeon RX 540 Series' &&
        GC.judge('ANGLE (Intel, Mesa Intel(R) UHD Graphics 620 (KBL GT2), OpenGL 4.6)', [INTEL, AMD]).name === 'Intel(R) UHD Graphics 620');
  check('and the Intel chip beside the AMD card is still the wrong one', GC.judge('ANGLE (Intel, Mesa Intel(R) UHD Graphics 620 (KBL GT2), OpenGL 4.6)', [INTEL, AMD]).wrong);
  check('no choice changes nothing', GL.wanted('auto', {}) === null && GL.wanted('__proto__', {}) === null && GL.wanted('1; rm -rf ~', {}) === null);
  check('a card the player asked for themselves is left alone', GL.wanted('fast', { DRI_PRIME: '1' }) === null && GL.wanted('auto', { DRI_PRIME: '1' }) === null);
  r = await run({ renderer: UHD, devices: both, platform: 'linux', env: clean, then: async function (x) {
    a = await x.ipc['launcher:gpu'](); b1 = await x.ipc['launcher:setGpu']({}, 'fast'); b2 = await x.ipc['launcher:setGpu']({}, 'fast; reboot'); } });
  check('the launcher says Linux, says nothing of Windows, and offers the choice', a.system === 'Linux' && a.canChoose && !a.fixable && !/Windows/.test(a.note + a.line), JSON.stringify(a));
  check('the choice is saved, and a made-up one refused', b1.ok && b1.restarts && !b2.ok && r.reg.length === 0 && r.restarts === 0);
  var chosen = r.userData;
  r = await run({ renderer: UHD, devices: both, platform: 'linux', env: clean, userData: chosen });
  check('the next start does itself over once, on the other card', r.restarts === 1 && r.exits === 1 && r.envAt.DRI_PRIME === '1', r.restarts);
  r = await run({ renderer: UHD, devices: both, platform: 'linux', env: { DRI_PRIME: '1', MANIFEST_CARD: 'fast' }, userData: chosen, then: async function (x) {
    x.ipc['launcher:setGpu']({}, 'auto'); x.ipc['launcher:restart'](); } });
  check('and that one does not start another', r.exits === 0);
  check('going back to Linux\'s own choice takes ours out again', r.restarts === 1 && r.envAt.DRI_PRIME === undefined && r.envAt.MANIFEST_CARD === undefined);
  check('Windows never starts over for it', (await run({ renderer: UHD, devices: both, env: clean, userData: chosen })).exits === 0);
  var wait = function (ms) { return new Promise(function (y) { setTimeout(y, ms); }); };
  r = await run({ argv: game, renderer: RX, devices: both, platform: 'linux', env: clean, losesFull: true, then: async function (x) {
    x.wins[0].emit('show'); await wait(480); a = x.wins[0].big; b1 = x.full.length;
    x.wins[0].webContents.emit('before-input-event', { preventDefault: function () {} }, { type: 'keyDown', key: 'F11' });
    x.wins[0].emit('focus'); await wait(480); } });
  check('a window the desktop took out of full screen is put back, though Electron thinks it never left', a === true, r.full.join());
  check('and F11 out of it is left alone', r.full.length === b1 + 1 && !r.wins[0].big, r.full.join());
  r = await run({ argv: game, renderer: RX, devices: both, platform: 'linux', env: clean, losesFull: true, neverFull: true, then: async function (x) { x.wins[0].emit('show'); await wait(2300); } });
  check('a desktop that never gives it is asked three times, not for ever', r.full.length === 6, r.full.length);

  /* The launcher's page, on a stand-in document. */
  var els = {}, opened = 0;
  function el(id) {
    return els[id] = els[id] || { value: '', textContent: '', hidden: true, cls: {}, on: {},
      addEventListener: function (k, f) { this.on[k] = f; },
      classList: { toggle: function (c, v) { els[id].cls[c] = v; } } };
  }
  var set = [], again = 0;
  var L = { version: function () { return Promise.resolve({ label: 'Manifest 9 \u201cName\u201d', commit: 'abc1234' }); },
            setGpu: function (c) { set.push(c); return Promise.resolve(c === 'saver' ? { ok: false, why: 'NO' } : { ok: true, restarts: true }); }, restart: function () { again++; },
            prefs: function () { return Promise.resolve({}); }, onTestLine: function () {}, openGpuSettings: function () { opened++; },
            gpu: function () { return Promise.resolve({ line: 'LINE', wrong: true, fixable: true, program: 'X:\\M.exe', choice: 'auto', canChoose: true, note: 'NOTE', system: 'Linux' }); } };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'electron', 'launcher.js'), 'utf8'),
    { window: { Launcher: L }, document: { getElementById: el, querySelectorAll: function () { return []; } } });
  await tick();
  check('the line is shown, marked, with its button', els.gpuLine.textContent === 'LINE' && els.gpu.cls.wrong === true && els.gpuFix.hidden === false);
  check('the first choice names the system it is on', els.gpuAuto.textContent === 'let Linux choose', els.gpuAuto.textContent);
  els.gpuFix.on.click();
  check('pressing it opens the page and leaves the steps on show', opened === 1 && /X:\\M\.exe.*High performance/.test(els.msg.textContent), els.msg.textContent);
  check('the game\'s version is at the top', els.version.textContent.indexOf('Manifest 9') === 0 && /abc1234/.test(els.version.textContent), els.version.textContent);
  els.gpuChoice.value = 'fast'; els.gpuChoice.on.change(); await tick();
  check('choosing a card saves it and offers the restart', set.join() === 'fast' && els.gpuRestart.hidden === false && /next start/.test(els.msg.textContent));
  els.gpuRestart.on.click(); check('which starts again', again === 1);
  els.gpuChoice.value = 'saver'; els.gpuChoice.on.change(); await tick();
  check('a choice that did not take goes back to the last one, and says why', els.gpuChoice.value === 'fast' && els.msg.textContent === 'NO');
  els.gpuChoice.value = 'auto'; els.gpuChoice.on.change(); await tick();
  check('back where it started: no restart needed', els.gpuRestart.hidden === true && els.msg.textContent === '');
  var html = fs.readFileSync(path.join(__dirname, '..', 'electron', 'launcher.html'), 'utf8');
  check('and every id launcher.js reaches for is on the page', Object.keys(els).every(function (id) { return html.indexOf('id="' + id + '"') > 0; }), Object.keys(els).join());

  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})();
