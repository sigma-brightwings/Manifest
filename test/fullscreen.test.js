/* fullscreen.test.js - full screen in a browser (2026-12-29).
 *
 *     node test/fullscreen.test.js
 *
 * Each browser's part is played here, as its documentation gives it: what it
 * takes full screen away for, and what it lets a page keep. That is a
 * reading of the rules and not the browsers themselves; src/fullscreen.js's
 * header says what they are. What this holds to:
 *   - the switch holds until the player turns it off: a tab switch, the file
 *     picker, a reload and (where Esc is the browser's) Esc are all undone by
 *     the next key or click;
 *   - F11, and holding Esc where a tap of it is ours, do turn it off;
 *   - it never asks on Esc, on a bare modifier or on the way out to another
 *     window;
 *   - a browser that refuses is asked three times and no more, and gets F11
 *     back;
 *   - the desktop build, and a browser with no full screen, see none of it;
 *   - and in the real game: the title card's row, the Options row, the line
 *     over the picture, and an Options list that fits a small window.
 */
var F = require('../src/fullscreen.js');
var pass = 0, fail = 0;
function check(n, c, d) { if (c) { pass++; console.log('  ok   ' + n + (d ? '   ' + d : '')); } else { fail++; console.log('  FAIL ' + n + (d ? '   ' + d : '')); } }

/* A promise that settles at once, so a test reads top to bottom. */
function done(v) { return { then: function (ok) { if (ok) ok(v); return done(); }, catch: function () { return this; } }; }
function failed(e) { return { then: function (ok, no) { if (no) no(e); return done(); }, catch: function (no) { no(e); return this; } }; }

/* kind: 'chrome' (keyboard.lock), 'firefox' (the option), 'old' (neither). */
function browser(kind, opt) {
  opt = opt || {};
  var B = { now: 1000, timers: [], said: [], asks: 0, listeners: {}, store: opt.store || {}, locked: [], focus: true };
  B.root = { requestFullscreen: function (o) {
    B.asks++;
    if (B.refuse) return failed({ name: 'TypeError' });
    if (kind === 'firefox') { var v = o.keyboardLock; if (opt.badOption && v) return failed({ name: 'NotSupportedError' }); }
    B.doc.fullscreenElement = B.root; B.F.changed();
    return done();
  } };
  B.doc = { documentElement: B.root, fullscreenEnabled: opt.enabled !== false, fullscreenElement: null, hidden: false,
    hasFocus: function () { return B.focus; }, exitFullscreen: function () { B.drop(); return done(); },
    addEventListener: function () {} };
  B.drop = function () { B.doc.fullscreenElement = null; B.F.changed(); };
  B.nav = kind === 'chrome' ? { keyboard: { lock: function (k) { B.locked = k; return opt.noLock ? failed({}) : done(); }, unlock: function () { B.locked = []; } } } : {};
  B.wait = function (ms) { B.now += ms; var t = B.timers; B.timers = []; t.forEach(function (x) { if (x.at <= B.now) x.fn(); else B.timers.push(x); }); };
  B.make = function () {
    B.F = F.make({ doc: B.doc, nav: B.nav, desktop: !!opt.desktop, now: function () { return B.now; },
      win: { matchMedia: function () { return { matches: !!B.own }; } },
      store: { getItem: function (k) { return k in B.store ? B.store[k] : null; }, setItem: function (k, v) { B.store[k] = v; } },
      later: function (fn, ms) { B.timers.push({ at: B.now + ms, fn: fn }); }, tell: function (w) { B.said.push(w); } });
  };
  /* A key as the page gets it: the module first, the game, then the module. */
  B.key = function (k, more) {
    var e = { type: 'keydown', key: k, stopped: false, prevented: false, preventDefault: function () { e.prevented = true; }, stopPropagation: function () { e.stopped = true; } };
    for (var m in more || {}) e[m] = more[m];
    B.F.keyFirst(e); if (!e.stopped) B.F.press(e);
    return e;
  };
  B.click = function (button) { B.F.press({ type: 'mousedown', button: button || 0 }); };
  B.make();
  return B;
}
function on(B) { return B.F.active(); }

console.log('--- the switch ---');
['chrome', 'firefox', 'old'].forEach(function (kind) {
  var B = browser(kind);
  check(kind + ': off until asked for', !B.F.wanted() && !on(B) && B.F.note() === null);
  B.key('w'); B.click();
  check(kind + ': playing never asks for it', B.asks === 0);
  var e = B.key('F11');
  check(kind + ': F11 turns it on, and the browser does not see the key', on(B) && e.prevented && e.stopped);
  check(kind + ': it is kept for next time', B.store[F.KEY] === '1');
  check(kind + ': it says how to leave, in a menu line\'s room', B.said.length === 1 && /F11/.test(B.said[0]) && B.said[0].length <= 63, B.said[0]);
  check(kind + ': a tap of Esc is the game\'s only where it can be', B.F.state.held === (kind !== 'old') && /hold/.test(B.said[0]) === (kind !== 'old'));
  B.F.set(false);
  B.wait(1000);
  check(kind + ': switched off, it stays off', !on(B) && !B.F.wanted() && B.store[F.KEY] === '0' && B.F.note() === null);
  B.key('w'); check(kind + ': ...through the next key', !on(B));
});
var C = browser('chrome'); C.key('F11');
check('chrome is asked for Esc and nothing else', C.locked.join() === 'Escape');
var N = browser('chrome', { noLock: true }); N.key('F11');
check('chrome refusing the lock is treated as a browser without one', on(N) && !N.F.state.held && /after Esc/.test(N.said[0]));
var X = browser('firefox', { badOption: true }); X.key('F11');
check('a browser that turns the option down is asked again without it', !on(X)); X.key('w'); check('...on the next key', on(X));

console.log('--- what takes the screen, and what puts it back ---');
['chrome', 'firefox', 'old'].forEach(function (kind) {
  var B = browser(kind); B.key('F11');
  B.doc.hidden = true; B.focus = false; B.drop(); B.wait(F.DECIDE_MS + 1);
  check(kind + ': a tab switch leaves it wanted', B.F.wanted() && !on(B));
  B.doc.hidden = false; B.focus = true;
  check(kind + ': coming back, it says so', /goes back/.test(B.F.note() || ''), B.F.note());
  B.key('Escape'); B.key('Alt'); B.key('Tab', { altKey: true }); B.key('w', { ctrlKey: true }); B.key('w', { repeat: true }); B.click(2);
  check(kind + ': not on Esc, a modifier, a held key or the right button', !on(B));
  B.key('w');
  check(kind + ': the next key goes back in', on(B) && B.F.note() === null);

  B.F.picking(); B.now += 500; B.drop(); B.wait(F.DECIDE_MS + 1);
  check(kind + ': the file picker leaves it wanted', B.F.wanted() && !on(B));
  B.click(); check(kind + ': a click goes back in', on(B));

  var R = browser(kind, { store: B.store });
  check(kind + ': after a reload it is still wanted, and waits for a press', R.F.wanted() && !on(R) && !!R.F.note());
  R.key('Enter'); check(kind + ': ...and that press goes in', on(R));
});
var O = browser('old'); O.key('F11'); O.drop();
O.key('w'); check('old: not while it is still deciding why', !on(O));
O.wait(F.DECIDE_MS + 1); O.key('ArrowDown');
check('old: dropped by Esc, the next key goes back in', on(O) && O.F.wanted());

console.log('--- leaving on purpose ---');
['chrome', 'firefox'].forEach(function (kind) {
  var B = browser(kind); B.key('F11'); B.drop(); B.wait(F.DECIDE_MS + 1);
  check(kind + ': holding Esc, or the browser\'s F11, turns it off', !B.F.wanted() && B.store[F.KEY] === '0' && /off/.test(B.said[1] || ''));
  B.key('w'); B.click(); check(kind + ': ...and it stays off', !on(B));
  B.key('F11'); check(kind + ': F11 puts it back', on(B));
});
var U = browser('old'); U.key('F11'); U.F.keyUp({ key: 'F11' });
U.drop(); U.F.keyUp({ key: 'F11' }); U.wait(F.DECIDE_MS + 1);
check('old: an F11 the browser took is told apart from Esc', !U.F.wanted());
var V = browser('old'); V.key('F11'); V.F.keyUp({ key: 'F11' }); V.drop(); V.wait(F.DECIDE_MS + 1);
V.key('F11'); V.F.keyUp({ key: 'F11' });
check('old: F11 while it is dropped stays out', !V.F.wanted() && !on(V)); V.key('w'); check('...through the next key', !on(V));

console.log('--- a browser that will not ---');
var Z = browser('chrome'); Z.refuse = true; Z.key('F11');
for (var i = 0; i < 20; i++) Z.key('w');
check('it is asked ' + F.GIVE_UP + ' times and no more', Z.asks === F.GIVE_UP, 'asks=' + Z.asks);
check('and says so', /refusing/.test(Z.F.note()) && /refusing/.test(Z.F.words()));
check('F11 is the browser\'s again', !Z.key('F11').prevented);
var D = browser('chrome', { desktop: true, store: (function () { var s = {}; s[F.KEY] = '1'; return s; })() });
check('the desktop build: not offered, not wanted, F11 left alone', !D.F.supported() && !D.F.wanted() && !D.key('F11').prevented && D.asks === 0);
check('...nor any other key', !D.key('/').prevented && !D.key('ArrowLeft', { altKey: true }).prevented);
var I = browser('chrome', { enabled: false });
check('a browser with none to give: not offered, F11 left alone', !I.F.supported() && !I.key('F11').prevented);

console.log('--- the browser\'s own shortcuts ---');
var K = browser('chrome');
check('Alt+arrows never walk the browser back out of the game', K.key('ArrowLeft', { altKey: true }).prevented && K.key('ArrowRight', { altKey: true }).prevented);
check('/ and \' never open the browser\'s search', K.key('/').prevented && K.key("'").prevented);
check('in a window Ctrl is left alone', !K.key('w', { ctrlKey: true }).prevented);
check('the game still gets every one of them', !K.key('/').stopped && !K.key('w', { ctrlKey: true }).stopped);
check('a box in the developer\'s panel is left alone', !K.key('/', { target: { tagName: 'INPUT' } }).prevented);
K.key('F11');
check('in full screen Ctrl+W, T, N and Ctrl+Shift+W do not reach the browser', ['w', 't', 'n'].every(function (k) { return K.key(k, { ctrlKey: true }).prevented; }) && K.key('W', { ctrlKey: true, shiftKey: true }).prevented);
check('nor a tap of Esc, which the game still gets', K.key('Escape').prevented && !K.key('Escape').stopped);
check('the developer tools still open', !K.key('I', { ctrlKey: true, shiftKey: true }).prevented && !K.key('F12').prevented);
var own = browser('firefox'); own.own = true;
check('the browser\'s own full screen is told apart', own.F.browsers() && /tabs/.test(own.F.words()));

console.log('--- in the game ---');
/* The real main.js, with a page that can go full screen. */
var H = require('./headless-boot.js');
var el = { requestFullscreen: function () { H.fsAsks = (H.fsAsks || 0) + 1; global.document.fullscreenElement = el; H.G.fullScreen.changed(); return done(); } };
global.document.documentElement = el; global.document.fullscreenEnabled = true; global.document.fullscreenElement = null;
global.document.hasFocus = function () { return true; };
global.document.exitFullscreen = function () { global.document.fullscreenElement = null; H.G.fullScreen.changed(); return done(); };
if (H.start) H.start();
var G = H.G;
if (!G.fullScreen) check('the game takes up the switch', false);
else {
  function press(k) { H.key(k); H.frame(16); }
  function shown(re) { return (H.texts || []).some(function (t) { return re.test(t); }); }
  if (!G.title) { G.title = { sel: 0, edit: null, note: null }; }
  H.frame(16);
  check('the title card has the row', shown(/^Full screen$/));
  press('F11');
  check('F11 on the title card', G.fullScreen.active() && G.fullScreen.wanted());
  global.document.fullscreenElement = null; G.fullScreen.state.deciding = false; G.fullScreen.state.wanted = true; H.frame(16);
  check('the line over the picture, on the title card', shown(/goes back to full screen/));
  G.title = null; G.menu = null; H.frame(16);
  check('...and in the seat', shown(/goes back to full screen/));
  G.fullScreen.set(false); H.frame(16);
  check('...and gone when it is not wanted', !shown(/goes back to full screen/));

  var rows = G.optionRows(), at = rows.map(function (r) { return r.label; }).indexOf('Full screen');
  check('Options has it, first under DISPLAY', at > 0 && rows[at - 1].label === 'DISPLAY' && rows[at].key === 'F11');
  rows[at].set(true); check('...and it works from there', G.fullScreen.active()); rows[at].set(false);

  console.log('--- the Options list in a small window ---');
  /* The canvas is what the page is drawn to; resize() reads the window. */
  [1300, 1000, 864, 730, 600, 420].forEach(function (h) {
    global.innerHeight = h; (H.listeners.resize || []).forEach(function (f) { f(); });
    H.boxes = true;
    G.title = null; G.menu = { page: 'options', sel: at, edit: null, note: null };
    var off = 0, unseen = 0, clash = 0, offBar = 0, over = null;
    G.menu.note = G.fullScreen.howOut();
    for (var i = 0; i < rows.length * 2; i++) {
      H.key('ArrowDown'); H.frame(16);
      var row = rows[G.menu.sel];
      var hit = (H.textBoxes || []).filter(function (b) { return b.s.indexOf(row.label) === 0; });
      if (!hit.length) unseen++;
      else if (hit.some(function (b) { return b.y1 > h - 30 - 24 || b.y0 < 30; })) off++;
      var foot = (H.textBoxes || []).filter(function (b) { return /^up\/down moves/.test(b.s); })[0];
      if (foot && hit.some(function (b) { return b.y1 > foot.y0; })) clash++;
      /* The bar is where a click lands: round its own words, and not over the
       * words of the row above. */
      var bar = hit.length && (G.hotspots || []).filter(function (z) { return z.y <= hit[0].y0 + 6 && z.y + z.h >= hit[0].y1 - 2 && z.w > 400; });
      if (hit.length && !bar.length) offBar++;
      /* And nothing on the card is written over anything else on it. */
      var card = (H.textBoxes || []).filter(function (b) { return b.x0 >= 540 && b.x1 <= 1060; });
      for (var p = 0; p < card.length && !over; p++) for (var q = p + 1; q < card.length; q++) {
        var a = card[p], c = card[q];
        if (Math.min(a.x1, c.x1) - Math.max(a.x0, c.x0) > 1 && Math.min(a.y1, c.y1) - Math.max(a.y0, c.y0) > 1) { over = a.s + ' / ' + c.s; break; }
      }
      G.menu.note = 'Full screen on  -  ' + G.fullScreen.howOut();
    }
    check('at ' + h + ' px every row can be reached and seen', !off && !unseen && !clash, 'off ' + off + ', unseen ' + unseen + ', on the footer ' + clash);
    check('...and its bar is on its own words', !offBar, offBar + ' rows');
    check('...and nothing on the card is written over anything else', !over, over || '');
    H.boxes = false;
  });
  G.menu.viewCapture = true; H.key('w'); H.frame(16);
  check('a refused cockpit filter key says why', !!G.menu.note && shown(new RegExp(G.menu.note.slice(0, 20).replace(/[^\w ]/g, '.'))), G.menu.note);
}

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
