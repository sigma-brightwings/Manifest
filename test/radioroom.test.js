/* radioroom.test.js - walk up to the FTL radio and press E (2026-12-21).
 *
 *     node test/radioroom.test.js
 *
 * Astra, 2026-12-21, of the radio room as built: "Keep it there, wire the
 * radio window in next." Plan Task 4 of
 * docs/superpowers/plans/2026-12-19-ftl-radio-room-and-window.md, with the
 * slices since (mail, calls, the reader's fallback rules) wired too.
 * Pinned, through the real main.js booted headless:
 *  - no F-key opens it; E at your own radio does, and it draws cleanly;
 *  - while it is up the keyboard is the radio's: no panel changes, no step;
 *  - the call list of a fresh career is NOT empty: a relay row is listed,
 *    ready or saying why;
 *  - a line typed into a relay call shows its read-as, and sending it gets
 *    an answer;
 *  - the reader footer (rule 9) is drawn;
 *  - review focus 3: it shuts when the walk ends any other way, and a load
 *    leaves it shut; focus 4: another ship's radio refuses in words;
 *    focus 5: a save holds no trace of the window;
 *  - a ringing call drops time warp and holds it, the lamp shows it, and
 *    F4 has the radio's line but opens nothing;
 *  - found in review (2026-12-21): a held E, Esc or Enter is one press, not
 *    a flicker, a menu or a sent line; a click cannot turn the page under
 *    the window; a dimmed row draws its why; slipspace shuts it.
 *
 * TWO BRANCHES WROTE THIS FILE from the same plan, and on 2026-12-21 it
 * became one. From the other (slice 1, merged to master 2026-12-19, its
 * review of 2026-12-20) come: a click on EVERY place the F-key bar was
 * drawn, menu included; E shut by E and held on after that; the first
 * key once the deck is gone being the game's and not a hidden window's;
 * and boarding somebody else's ship for real, by her berth, to try her
 * set. Its "No call signs on file" is gone: with the relays the call list
 * is never empty, so it became "a relay row is listed, ready or saying
 * why", above.
 *
 * Boots the real main.js headless; the harness is fleettab.test.js's.
 */
'use strict';
var fs = require('fs'), path = require('path');
var ROOT = path.resolve(__dirname, '..');

var pass = 0, fail = 0;
function check(n, c, d) {
  if (c) { pass++; console.log('  ok   ' + n + (d ? '   ' + d : '')); }
  else { fail++; console.log('  FAIL  ' + n + (d ? '   ' + d : '')); }
}

var noop = function () {};
var texts = [], spots = [];
var ctx = new Proxy({
  measureText: function (t) { return { width: String(t).length * 6.2 }; },
  fillText: function (t, x, y) {
    texts.push(String(t));
    spots.push({ t: String(t), x: x, y: y, a: typeof this.textAlign === 'string' ? this.textAlign : 'left' });
  },
  createLinearGradient: function () { return { addColorStop: noop }; },
  createRadialGradient: function () { return { addColorStop: noop }; },
  createPattern: function () { return null; },
  getImageData: function () { return { data: [] }; }
}, {
  get: function (o, k) { return k in o ? o[k] : noop; },
  set: function (o, k, v) { o[k] = v; return true; }
});
var listeners = {}, raf = [], clock = 0;
var canvas = {
  width: 1600, height: 900, style: {}, getContext: function () { return ctx; },
  addEventListener: function (n, f) { (listeners[n] = listeners[n] || []).push(f); },
  getBoundingClientRect: function () { return { left: 0, top: 0, width: 1600, height: 900 }; }
};
global.window = global;
global.innerWidth = 1600; global.innerHeight = 900; global.devicePixelRatio = 1;
global.addEventListener = function (n, f) { (listeners[n] = listeners[n] || []).push(f); };
global.performance = { now: function () { return clock; } };
global.location = { hash: '#kawartha' };
global.history = { replaceState: noop };
global.requestAnimationFrame = function (f) { raf.push(f); return raf.length; };
global.document = { readyState: 'complete', getElementById: function () { return canvas; },
                    addEventListener: noop,
                    createElement: function () {
                      return { width: 1, height: 1, style: {}, getContext: function () { return ctx; },
                               addEventListener: noop, toDataURL: function () { return ''; } };
                    } };
var store = {};
global.localStorage = {
  getItem: function (k) { return store[k] === undefined ? null : store[k]; },
  setItem: function (k, v) { store[k] = String(v); },
  removeItem: function (k) { delete store[k]; }
};
var errors = [];
var origErr = console.error;
console.error = function () { errors.push([].slice.call(arguments).join(' ')); origErr.apply(console, arguments); };
var html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
var srcs = [];
html.replace(/<script[^>]*src="([^"]+)"/g, function (_, s) { srcs.push(s); return _; });
srcs.filter(function (s) { return !/gl\.js$|npcgl\.js$|embedder\.js$/.test(s); })
    .forEach(function (s) { require(path.join(ROOT, s)); });

var G = global.Game, Radio = global.Radio, Save = global.Save;
function frame() { clock += 16; var f = raf.pop(); raf.length = 0; if (f) f(clock); }
function key(k, repeat) {
  (listeners.keydown || []).forEach(function (fn) {
    fn({ key: k, code: k === ';' ? 'Semicolon' : k, repeat: !!repeat, preventDefault: noop, stopPropagation: noop, target: {} });
  });
}
/* A press of the left button at a point on the canvas. */
function click(x, y) {
  (listeners.mousedown || []).forEach(function (fn) {
    fn({ clientX: x, clientY: y, button: 0, buttons: 1, preventDefault: noop, stopPropagation: noop, target: canvas });
  });
}
function type(s) { for (var i = 0; i < s.length; i++) key(s[i]); }
function has(re) { return texts.some(function (t) { return re.test(t); }); }
function drawn() { texts.length = 0; frame(); return texts.slice(); }

G.newGame('kawartha'); G.tutorial = null; G.title = null; G.menu = null;
G.ship.credits = 100000;                      // a relay call is paid for when it connects
function standUp() { G.walk = null; G.panel = 0; G.viewMode = 'cockpit'; key(';'); frame(); return !!G.walk; }
function atRadio() {
  var it = G.walk.plan.items.filter(function (i) { return i.kind === 'radio'; })[0];
  if (!it) return null;
  G.walk.x = it.x; G.walk.z = it.counter[3] + 0.4; G.walk.yaw = Math.PI; G.walk.pitch = 0;
  frame(); return it;
}

/* ---- no F-key, and E at the set ------------------------------------------ */
console.log('--- walking up to it ---');
['F1', 'F2', 'F3', 'F4', 'F5', 'F6', 'F7', 'F8', 'F9', 'F10', 'F11', 'F12'].forEach(function (f) { key(f); frame(); });
check('no F-key opens the radio', !G.radio);
G.panel = 0;
check('you can stand up', standUp());
var it = atRadio();
/* Where the F-key bar's icons are, before the window is up: they are still
 * drawn under it. */
var barSpots = (G.hotspots || []).map(function (s) { return [s.x + s.w / 2, s.y + s.h / 2]; });
check('standing at it, the thing in front of you is the FTL radio', !!it && G.walk.near === it && it.label === 'FTL radio',
      G.walk.near && G.walk.near.label);
key('e'); var e0 = errors.length; drawn();
check('E opens its window, drawn cleanly', !!G.radio && has(/^FTL RADIO$/) && has(/No mail/) && errors.length === e0,
      errors.slice(e0)[0]);
check('the reader footer is drawn (rule 9)', has(/^(reader: |reading by phrase)/), Radio.view(G).reader);
var x0 = G.walk.x, z0 = G.walk.z, pn = G.panel, warp0 = G.warpIndex;
key('F4'); key('w'); key('1'); key('.'); frame(); frame();
check('while it is up the keyboard is the radio\'s: no panel changes, no warp, and you do not walk off',
      !!G.radio && G.panel === pn && G.warpIndex === warp0 && G.walk.x === x0 && G.walk.z === z0);
/* THE MOUSE AS WELL (2026-12-20, slice 1's review). The window lets the
 * pointer go, and the F-key bar is drawn live beneath it: a click on an
 * icon paged the instrument under the window with the window still up and
 * the keyboard still the radio's. Every place the bar was, menu and all. */
barSpots.forEach(function (q) { click(q[0], q[1]); frame(); });
check('and so is the mouse: a click where the F-key bar is pages nothing under it',
      barSpots.length > 0 && !!G.radio && G.panel === pn && !G.menu, barSpots.length + ' places clicked, panel ' + G.panel);
key('Tab'); drawn();
var v = Radio.view(G), relays = v.calls.rows.filter(function (r) { return r.kind === 'relay'; });
check('Tab shows the call list', G.radio && G.radio.tab === 'calls');
check('a fresh career\'s call list is not empty: a relay is listed, ready or saying why',
      relays.length > 0 && relays.every(function (r) { return r.ready || (typeof r.why === 'string' && r.why.length > 3); }) &&
      has(/relay/), relays.length + ' relays, first ' + (relays[0] && (relays[0].name + ' ' + (relays[0].why || 'ready'))));
/* Review focus 5. */
check('a save made now holds no trace of the window', JSON.stringify(Save.snapshot(G)).indexOf('"radio"') < 0);
key('Escape'); frame();
check('Esc shuts it and leaves you standing there', !G.radio && !!G.walk && !G.menu);
key('e'); frame(); var upAgain = !!G.radio;
key('e'); frame(); var shutByE = !G.radio;
key('e', true); frame(); key('e', true); frame(); key('e', true); frame();
check('E shuts it too, and held on after that does not open it again', upAgain && shutByE && !G.radio);

/* ---- a relay call, typed into ---------------------------------------------- */
console.log('--- a call to the relay ---');
key('e'); frame(); key('Tab'); frame();
var rows = Radio.view(G).calls.rows, ri = -1;
rows.forEach(function (r, i) { if (ri < 0 && r.kind === 'relay' && r.ready) ri = i; });
check('a relay is ready to call', ri >= 0, ri >= 0 ? rows[ri].name : 'none ready');
if (ri >= 0) {
  for (var k = 0; k < ri; k++) key('ArrowDown');
  key('Enter'); drawn();
  check('Enter on it opens the call, with the relay on the line and a caret to type at',
        G.radio.mode === 'call' && has(/ Go ahead\.$/) && has(/^> ▌$/), G.radio.mode);
  type('What news?'); key('Backspace'); key('?');
  texts.length = 0; frame();
  check('typing goes into the line, Backspace included', G.radio.call.input === 'What news?' && has(/^> What news\?▌$/),
        G.radio.call.input);
  key('Enter'); drawn();
  var cv = Radio.view(G).call;
  check('Enter reads it back first: the read-as is shown, nothing sent yet',
        !!cv.readAs && has(/^read as: /) && !cv.lines.some(function (l) { return l.who === 'you'; }), cv.readAs);
  var n0 = cv.lines.length;
  key('Enter'); drawn();
  cv = Radio.view(G).call;
  var mine = cv.lines.filter(function (l) { return l.who === 'you'; })[0];
  check('Enter again sends it, and the relay answers', !!mine && mine.text === 'What news?' && cv.lines.length > n0 + 1 &&
        cv.lines[cv.lines.length - 1].who === 'them' && cv.input === '', cv.lines.slice(n0).map(function (l) { return l.who + ': ' + l.text; }).join(' | '));
  check('...and the transcript is drawn with what your line was read as', has(/^you: What news\?$/) && has(/^read as: /));
  key('Escape'); frame();
  check('Esc hangs up, back to the list', G.radio && G.radio.mode === 'list');
}
key('Escape'); frame();
check('and Esc again leaves the set', !G.radio);

/* ---- review focus 3: the walk ends some other way ------------------------- */
console.log('--- the walk ends ---');
key('e'); frame();
check('(open again)', !!G.radio);
G.walk = null; frame();
check('it shuts by itself when you are no longer on the deck (sat down)', !G.radio);
/* The same, before a frame has had the chance to shut it: the first key
 * after the deck is gone is the game's, not a window's nobody can see. */
standUp(); atRadio(); key('e'); frame();
var wasUp2 = !!G.radio, p0 = G.panel;
G.walk = null; G.viewMode = 'cockpit'; key('F4');
check('a key pressed once the deck is gone is not swallowed by a window you cannot see',
      wasUp2 && !G.radio && G.panel !== p0, 'panel ' + p0 + ' -> ' + G.panel);
G.panel = 0; frame();
standUp(); atRadio(); key('e'); frame();
var snap = JSON.parse(JSON.stringify(Save.snapshot(G)));
check('(open, and a save taken)', !!G.radio && !snap.radio);
G.newGame(snap.seed || 'kawartha'); Save.restore(G, snap, { enterSystem: G.enterSystem });
G.tutorial = null; G.title = null; G.menu = null;
frame();
check('a load leaves it shut', !G.radio && !G.walk);
standUp(); it = atRadio(); key('e'); frame();
check('(open again)', !!G.radio);
G.hyper = { fake: true };
var inHyper = Radio.open(G);
G.hyper = null;
check('it will not open in slipspace, and says why', !inHyper.ok && /slipspace/.test(inHyper.why), inHyper.why);
key('Escape'); frame();

/* ---- review focus 4: another ship's set ------------------------------------ */
console.log('--- her radio ---');
check('(closed)', !G.radio);
G.aboard = { ship: { shipName: 'Dun Cow' }, how: 'tube' };
G.walk.near = it; G.message = '';
G.useNear();
var herSaid = G.message;
G.aboard = null;
check('at another ship\'s radio, E refuses in words and opens nothing', !G.radio && /^Her radio/.test(herSaid), herSaid);

/* ---- a call rings ---------------------------------------------------------- */
console.log('--- a call rings ---');
G.walk = null; G.viewMode = 'cockpit'; G.panel = 0; frame();
G.warpIndex = 3;
var rang = Radio.ring(G, { id: 'radioroom-test', name: 'Capt. Okafor', where: 'at Somewhere', lines: ['Pick up.'] }, G.t, G.radioHooks);
check('a call rings through the game\'s hooks', rang && !!Radio.ringing(G, G.t, clock / 1000));
check('...and drops time warp at once', G.warpIndex === 0, 'warp index ' + G.warpIndex);
G.warpIndex = 3; drawn();
check('...and holds it while it rings, as an encounter does', G.warpIndex === 0, 'warp index ' + G.warpIndex);
var rs = G.radioRingSeconds(), live = Radio.ringing(G, G.t, clock / 1000);
check('it rings for her measured walk from the seat to the set, plus the margin', rs > 20 && rs < 120 && live && live.total === rs,
      rs + ' s on the ' + G.ship.hullId);
check('the lamp shows it, blinking with the seconds left', has(/^RADIO  CALLING  ·  Capt\. Okafor  ·  \d+ s$/),
      texts.filter(function (t) { return /RADIO/.test(t); }).join(' | '));
key('F4'); drawn();
check('F4 has the radio\'s line', has(/^RADIO  1 call/), texts.filter(function (t) { return /RADIO/.test(t); }).join(' | '));
check('...and F4 does not open the radio', !G.radio);
G.panel = 0; frame();
standUp(); atRadio(); drawn();
check('on foot the lamp still shows it, once', texts.filter(function (t) { return /^RADIO  CALLING/.test(t); }).length === 1,
      texts.filter(function (t) { return /RADIO/.test(t); }).join(' | '));
key('e'); key('Tab'); drawn();
check('with the window up the lamp gives way to the banner', !has(/^RADIO  CALLING/));
var first = Radio.view(G).calls.rows[0];
check('at the set the ringing call is the first row of CALLS, and the banner says so',
      first && first.kind === 'ring' && has(/^INCOMING CALL  ·  Capt\. Okafor/), first && first.name);
key('Enter'); drawn();
check('Enter picks up: their words on the line', G.radio.mode === 'call' && has(/^Pick up\.$/) && !Radio.ringing(G, G.t, clock / 1000));
key('Escape'); key('Escape'); frame();

/* ---- the reader's rules on the F4 page too --------------------------------- */
console.log('--- F4 drafts ---');
var M = global.Messages;
G.walk = null; G.viewMode = 'cockpit'; G.panel = 0; frame();
key('F4');
G.msgDraft = M.draft(G, G.sys, G.t, 'distress', '!!!'); drawn();
check('rule 11: punctuation is refused in words, and the reader is named (rule 9)',
      has(/^Nothing to send\.$/) && has(/^reading by phrase/), texts.filter(function (t) { return /send|read/i.test(t); }).slice(0, 4).join(' | '));
G.msgDraft = M.draft(G, G.sys, G.t, 'distress', new Array(60).join('mayday ')); drawn();
check('rule 11: a wall of text is cut, and the draft says so', G.msgDraft.cut && has(/^cut at 400 characters$/));
G.msgDraft = M.draft(G, G.sys, G.t, 'distress', 'we have a problem with the engine thing'); drawn();
check('rule 5: "did not follow", and the reading it came nearest to offered', has(/^Did not follow$/) && has(/^Situation: drive failure$/));
key('ArrowDown'); drawn();
check('...the arrows mark it, from none', G.msgDraft.pick === 0 && has(/^▸ Situation: drive failure$/));
key('Enter'); drawn();
check('...and Enter takes it: read as drive failure, nothing offered any more',
      !G.msgDraft.unsure && G.msgDraft.claims.situation && G.msgDraft.claims.situation.value === 'drive' && !has(/^Did not follow$/));
G.msgDraft = null; G.panel = 0; frame();

/* ---- found in review, 2026-12-21 ------------------------------------------- */
console.log('--- review ---');
function keyEv(o) {
  (listeners.keydown || []).forEach(function (fn) {
    fn(Object.assign({ code: o.key, preventDefault: noop, stopPropagation: noop, target: {} }, o));
  });
}
function keyUp(k) { (listeners.keyup || []).forEach(function (fn) { fn({ key: k, code: k, preventDefault: noop }); }); }
/* E held a moment too long flickered the window: its repeat shut it, the
 * next opened it. */
standUp(); atRadio(); key('e'); frame();
var stayed = !!G.radio;
keyEv({ key: 'e', repeat: true }); frame(); stayed = stayed && !!G.radio;
keyEv({ key: 'e', repeat: true }); frame(); stayed = stayed && !!G.radio;
check('E held: its repeat neither shuts the window nor flickers it', stayed);
keyUp('e'); key('e'); frame();
var shut = !G.radio;
keyEv({ key: 'e', repeat: true }); frame();
check('...and E held to leave leaves it shut', shut && !G.radio);
/* Esc held backed out of everything and then opened the menu. */
key('e'); frame(); key('Escape'); keyEv({ key: 'Escape', repeat: true }); keyEv({ key: 'Escape', repeat: true }); frame();
check('Esc held leaves the set and does not go on to open the menu', !G.radio && !G.menu, 'menu ' + !!G.menu);
G.menu = null;
/* Enter held read the line and sent it in one press. */
key('e'); key('Tab'); frame();
rows = Radio.view(G).calls.rows; ri = -1;
rows.forEach(function (r, i) { if (ri < 0 && r.kind === 'relay' && r.ready) ri = i; });
for (k = 0; k < ri; k++) key('ArrowDown');
key('Enter'); frame();
type('Any news?'); key('Enter'); keyEv({ key: 'Enter', repeat: true }); keyEv({ key: 'Enter', repeat: true }); frame();
cv = Radio.view(G).call;
check('Enter held reads the line back and sends nothing: the second Enter is a press of its own',
      cv && !!cv.readAs && !cv.lines.some(function (l) { return l.who === 'you'; }));
while (G.radio) { key('Escape'); frame(); }
/* A click on the icon bar turned the page under the window. */
key('e'); frame();
var pn0 = G.panel, hs = (G.hotspots || []).filter(function (h) { return /COMMS|GALAXY|power/.test(h.hint || ''); });
hs.forEach(function (h) {
  (listeners.mousedown || []).forEach(function (fn) { fn({ clientX: h.x + h.w / 2, clientY: h.y + h.h / 2, button: 0, preventDefault: noop }); });
  (listeners.mouseup || []).forEach(function (fn) { fn({ clientX: h.x + h.w / 2, clientY: h.y + h.h / 2, button: 0, preventDefault: noop }); });
});
frame();
check('a click on the icon bar while the window is up changes nothing under it', hs.length > 0 && G.panel === pn0 && !!G.radio,
      hs.length + ' buttons tried, panel ' + pn0 + ' -> ' + G.panel);
/* Doctrine 5, as drawn and not only as data: a row that cannot be called
 * is dimmed with its why under it. */
var cr0 = G.ship.credits; G.ship.credits = 0;
key('Tab'); drawn();
var offRows = Radio.view(G).calls.rows.filter(function (r) { return r.ready === false; });
check('a row that cannot be called draws its why under it', offRows.length > 0 &&
      offRows.every(function (r) { return has(new RegExp('^' + r.why.slice(0, 16).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))); }),
      offRows.map(function (r) { return r.why; }).join(' | '));
G.ship.credits = cr0;
/* The jump: the window does not ride into the tunnel. */
G.hyper = { fake: true }; frame();
var hyperShut = !G.radio;
G.hyper = null; frame();
check('slipspace shuts the window', hyperShut);

/* ---- it fits a 900 x 600 window ------------------------------------------- */
console.log('--- 900 x 600 ---');
/* The suite is blind to layout, but not to arithmetic: in the smallest
 * window it is drawn for, every line the window writes starts and ends
 * inside its own panel (the stub's monospace is 6.2 px a character, and
 * the window measures with the same stub). Looked at for real in the
 * probe, not here. */
global.innerWidth = 900; global.innerHeight = 600;
(listeners.resize || []).forEach(function (fn) { fn({}); });
function outside() {
  var i0 = -1;
  spots.forEach(function (s0, i) { if (s0.t === 'FTL RADIO') i0 = i; });
  /* The game's own w and h (canvas pixels over its render scale), which
   * at 900 x 600 need not be 900 and 600 to the pixel. */
  var ps = (global.devicePixelRatio || 1) * (G.renderScale || 1), W = canvas.width / ps, H = canvas.height / ps;
  var pw = Math.min(780, W - 32), ph = Math.min(580, H - 40), px = Math.round((W - pw) / 2), py = Math.round((H - ph) / 2), bad = [];
  if (W > 900 || H > 600) return ['the window is ' + W + ' x ' + H + ', not the small one'];
  if (i0 < 0) return ['no window drawn'];
  spots.slice(i0).forEach(function (s0) {
    var wd = s0.t.length * 6.2, xl = s0.a === 'right' ? s0.x - wd : s0.a === 'center' ? s0.x - wd / 2 : s0.x;
    if (xl < px || xl + wd > px + pw + 0.5 || s0.y < py || s0.y > py + ph) bad.push(JSON.stringify(s0.t.slice(0, 30)) + '@' + Math.round(xl) + ',' + Math.round(s0.y));
  });
  return bad;
}
function shot() { spots.length = 0; texts.length = 0; frame(); return outside(); }
Radio.post(G, { id: 'radioroom-long', t: G.t, from: 'Harbourmaster Quill', place: 'Pilgrim Depot',
                subject: 'A long letter, to see it wrap and the panel hold it',
                body: [new Array(40).join('every word of this is a word that must wrap '), 'And a second paragraph.'],
                choices: [{ id: 'a', label: 'Answer it one way' }, { id: 'b', label: 'Or the other' }] });
standUp(); atRadio(); key('e');
var bad = shot();
check('the list fits the panel', !bad.length, bad.slice(0, 3).join(' '));
key('Enter'); bad = shot();
check('a long letter wraps inside it', G.radio.mode === 'letter' && !bad.length && has(/^▸ Answer it one way$/), bad.slice(0, 3).join(' '));
key('Escape'); key('Tab');
rows = Radio.view(G).calls.rows; ri = -1;
rows.forEach(function (r, i) { if (ri < 0 && r.kind === 'relay' && r.ready) ri = i; });
for (k = 0; k < ri; k++) key('ArrowDown');
key('Enter'); type(new Array(15).join('NOSPACESATALL')); key('Enter'); bad = shot();
check('a call with a line of 140 characters and no space in it: wrapped inside it, cut where the set cuts it', G.radio.mode === 'call' && !bad.length,
      bad.slice(0, 3).join(' '));
/* Esc backs out one step at a time: the read, the line, the call, the set. */
var escs = 0;
while (G.radio && escs < 6) { key('Escape'); escs++; }
frame();
check('Esc backs out one step at a time, and four of them leave the set', !G.radio && escs === 4, escs + ' presses');

/* ---- review focus 4, boarded for real --------------------------------------
 * The faked G.aboard above asks useNear; this asks the whole way a player
 * gets there (slice 1's check): out onto the station deck, up to her
 * berth, E, and then her set. boardAtBerth is behind E at her berth. */
console.log('--- somebody else\'s radio, boarded ---');
G.walk = null; G.panel = 0; G.menu = null; G.startWalk(); frame();
var berths = G.walk ? G.walk.plan.items.filter(function (i) { return i.kind === 'other'; }) : [];
check('there is a ship moored here to board', berths.length > 0);
var hers = berths[0], found = false;
if (hers) {
  for (var dx = -2; dx <= 2.01 && !found; dx += 0.2) for (var dz = -2; dz <= 2.01 && !found; dz += 0.2) {
    G.walk.x = hers.x + dx; G.walk.z = hers.z + dz; G.walk.yaw = Math.atan2(-dx, -dz); frame();
    found = G.walk.near === hers;
  }
  key('e'); frame();
}
check('E at her berth takes you aboard her', !!G.aboard && !!G.walk && !!G.walk.ship);
if (G.aboard) {
  var rit = atRadio();
  check('she has a radio where you came aboard', !!rit && G.walk.near === rit);
  texts.length = 0; key('e'); frame(); frame();
  check('her radio refuses in words, and your window stays shut', !G.radio && has(/Her radio/));
}

check('no errors along the way', errors.length === 0, errors[0]);
console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
