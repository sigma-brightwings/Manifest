/* fullscreen.js - full screen in a browser, and staying there (2026-12-29).
 *
 * The desktop build owns its window (electron/main.js). A browser tab does
 * not, and until now the game never asked for the screen: all there was was
 * the browser's own F11, which in some (Edge and Firefox among them) can slide
 * the tabs and the address bar back down over the game when the mouse touches
 * the top edge. A page that ASKS for full screen gets no tabs at all. So the game
 * asks, and F11 in the game is the game's switch.
 *
 * WHAT TAKES IT AWAY AGAIN, and what a page may do about each:
 *
 *   Esc        The browser's key for leaving, and this game's key for every
 *              menu. Two browsers' answers, and both are asked for:
 *              Chrome and Edge have navigator.keyboard.lock(['Escape']),
 *              called once we are in; Firefox 151 and Safari 26.4 take a
 *              keyboardLock option on the request itself. With either, a tap
 *              of Esc is the game's and HOLDING it leaves. Older Firefox
 *              (the 140 ESR among them) has neither, and one Esc drops it.
 *   F11        Always the browser's while full screen is up. No page may
 *              take it.
 *   A tab switch, a new tab, the file picker, a reload, moving from the
 *   landing page to /play/: all of them end it, and it can only be asked for
 *              again inside a key press or a click (never Esc).
 *
 * So the switch is what the player WANTS, kept apart from what the browser
 * is doing. While it is on and the screen has been taken, the next key or
 * click puts it back, and a line at the top of the picture says so
 * (main.js drawFullScreenNote). Leaving on purpose turns it off: F11, the
 * switch, or holding Esc where a tap is ours. Where a tap is not ours, Esc
 * cannot be told from a player closing a menu, so it is taken for that, and
 * F11 is the way to stay out.
 *
 * It asks only for Esc. Locking every key would take Alt+Tab and the
 * Windows key as well, and nobody should have to work out how to get from a
 * game to the rest of their computer.
 *
 * THE BROWSER'S SHORTCUTS (keep). In full screen Ctrl+W no longer has to
 * close the tab: the browser hands it to the page first. That is crouching
 * and walking forward. In a window it still closes the tab, and nothing can
 * be done about that. Alt+arrows (Left Alt is the cursor, arrows are the
 * nose) and Firefox's quick find on / and ' are kept from the browser
 * always, because both take the keyboard off the ship.
 *
 * A device preference, not a career's, like the render scale: its own key,
 * and the desktop build never reads it.
 *
 * No DOM of its own and no drawing, and everything it touches is handed to
 * make(), so test/fullscreen.test.js can play each browser's part. */
(function (global) {
  'use strict';

  var KEY = 'psg1|fullScreen';
  var DECIDE_MS = 250;      // how long after losing the screen before saying why: a tab switch hides the page a moment later
  var PICKER_MS = 4000;     // a file picker opened this recently is what took it
  var GIVE_UP = 3;          // refusals in a row before we say so and let the browser have F11 back

  var live = null;          // the one the page is using

  /* env: doc, nav, win, store, desktop, now(), later(fn, ms), tell(words) */
  function make(env) {
    var doc = env.doc, nav = env.nav || {};
    var S = { wanted: false, pending: false, deciding: false, held: false, lockSeen: null, refused: 0 };
    var plain = false;               // this browser turned the keyboardLock option down
    var pickerAt = -1e9;
    var f11Down = false, lost = false;

    function root() { return doc && doc.documentElement; }
    function supported() {
      return !env.desktop && !!(doc && doc.fullscreenEnabled && root() && root().requestFullscreen);
    }
    function active() { return !!(doc && doc.fullscreenElement); }
    /* The browser's own full screen (its F11 or its menu), which is the one
     * that still has tabs in it. */
    function browsers() {
      try { return !active() && !!env.win.matchMedia('(display-mode: fullscreen)').matches; } catch (e) { return false; }
    }
    function tell(words) { if (env.tell) env.tell(words); }
    function keep() { try { env.store.setItem(KEY, S.wanted ? '1' : '0'); } catch (e) { /* storage can be absent or refuse */ } }

    function lockEscape() {
      var kb = nav.keyboard;
      if (!kb || !kb.lock) { S.held = false; S.lockSeen = false; return arrived(); }
      var p;
      try { p = kb.lock(['Escape']); } catch (e) { p = null; }
      if (!p || !p.then) { S.held = false; S.lockSeen = false; return arrived(); }
      p.then(function () { S.held = active(); S.lockSeen = true; arrived(); },
             function () { S.held = false; S.lockSeen = false; arrived(); });
    }
    function arrived() {
      if (active()) tell('Full screen on  -  ' + howOut());
    }
    function howOut() {
      /* Short enough for the menu's own note line (63 characters). */
      return S.held ? 'F11, or holding Esc, leaves' : 'F11 leaves; after Esc, any key goes back';
    }

    /* Only from inside a key press or a click; anywhere else a browser says no. */
    function enter() {
      if (!supported() || active() || S.pending) return;
      var asked = false, opts = { navigationUI: 'hide' }, p;
      /* A getter, because it is the only way to learn whether this browser
       * knows the option: one that does not, never reads it. */
      if (!plain) {
        Object.defineProperty(opts, 'keyboardLock', { enumerable: true, get: function () { asked = true; return 'browser'; } });
      }
      S.pending = true;
      try { p = root().requestFullscreen(opts); } catch (e) { p = null; }
      if (!p || !p.then) { S.pending = false; return; }
      p.then(function () {
        S.pending = false; S.refused = 0; lost = false;
        if (!S.wanted) { leave(); return; }          // switched off again before it got here
        if (asked) { S.held = true; S.lockSeen = true; arrived(); } else lockEscape();
      }, function (err) {
        S.pending = false;
        if (asked && err && err.name === 'NotSupportedError') { plain = true; return; }   // the next press asks without it
        S.refused++;
      });
    }
    function leave() {
      if (!active() || !doc.exitFullscreen) return;
      try { var p = doc.exitFullscreen(); if (p && p.catch) p.catch(function () {}); } catch (e) { /* already out */ }
    }

    function set(on) {
      on = !!on && supported();
      S.wanted = on; S.refused = 0; lost = false;
      keep();
      if (on) enter(); else leave();
    }

    /* fullscreenchange. Out, and nobody here asked for it: wait a moment to
     * see whether the page has gone out of sight as well, then decide whose
     * doing it was. */
    function changed() {
      if (active()) { lost = false; return; }
      var had = S.held;
      S.held = false;
      if (nav.keyboard && nav.keyboard.unlock) { try { nav.keyboard.unlock(); } catch (e) { /* nothing held */ } }
      if (!S.wanted || S.deciding) return;
      S.deciding = true;
      lost = true;
      var picker = env.now() - pickerAt < PICKER_MS;
      env.later(function () {
        S.deciding = false;
        if (!S.wanted || active()) return;
        var away = picker || !!doc.hidden || (doc.hasFocus ? !doc.hasFocus() : false);
        if (had && !away) {                          // Esc held, or F11: they meant it
          S.wanted = false; lost = false; keep();
          tell('Full screen off  -  F11 puts it back');
        }
      }, DECIDE_MS);
    }

    /* Before the game sees the key. True if it was this file's. */
    function keyFirst(e) {
      if (env.desktop) return false;
      var k = e.key;
      if (k === 'F11' && !e.ctrlKey && !e.altKey && !e.metaKey && !e.shiftKey) {
        f11Down = true;
        if (!supported() || S.refused >= GIVE_UP) return false;   // then it is the browser's own, tabs and all
        e.preventDefault();
        if (e.stopPropagation) e.stopPropagation();
        if (!e.repeat) set(!S.wanted);
        return true;
      }
      keepKey(e);
      return false;
    }
    /* An F11 that comes up without having gone down here was the browser's,
     * and in a browser that drops us on Esc that is how the two are told
     * apart. */
    function keyUp(e) {
      if (e.key !== 'F11') return;
      if (!f11Down && lost && S.wanted && !active()) {
        S.wanted = false; lost = false; keep();
        tell('Full screen off  -  F11 puts it back');
      }
      f11Down = false;
    }

    function typing(e) { var t = e.target; return !!(t && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName || '')); }
    /* The browser's shortcuts, kept from it. The game still gets the key. */
    function keepKey(e) {
      if (typing(e) || !e.key) return;
      var k = e.key, ctrl = e.ctrlKey || e.metaKey;
      if (e.altKey && !ctrl && /^(ArrowLeft|ArrowRight|Home)$/.test(k)) { e.preventDefault(); return; }
      if (!ctrl && !e.altKey && (k === '/' || k === "'")) { e.preventDefault(); return; }
      if (!active()) return;
      if (k === 'Escape') { e.preventDefault(); return; }        // Safari holds on only if told
      /* The developer tools stay the browser's: Ctrl+Shift+I, J, C and K. */
      if (ctrl && !(e.shiftKey && /^[ijck]$/i.test(k))) e.preventDefault();
    }

    /* After the game has had the press: if the screen is wanted and gone,
     * this is the press that may ask for it. Never on the way out to
     * another window (a bare modifier, or anything held with one). */
    function press(e) {
      if (!S.wanted || active() || S.pending || S.deciding || S.refused >= GIVE_UP || !supported()) return;
      if (e.type === 'mousedown') { if (e.button) return; }
      else if (e.key !== undefined) {
        if (e.repeat || e.ctrlKey || e.altKey || e.metaKey) return;
        if (/^(Escape|F11|F12|Shift|Control|Alt|AltGraph|Meta|CapsLock|NumLock|ScrollLock|PrintScreen|Unidentified|Dead)$/.test(e.key)) return;
      }
      enter();
    }

    /* See api.picking. */
    function picking() { pickerAt = env.now(); }

    /* One line for the switch itself, wherever it is shown. */
    function words() {
      if (S.refused >= GIVE_UP) return 'this browser is refusing it';
      if (active()) return S.held ? 'on  ·  F11 or hold Esc leaves' : 'on  ·  F11 leaves';
      if (S.wanted) return 'on  ·  the next key or click';
      if (browsers()) return 'hides the browser\'s tabs as well';
      return 'off  ·  F11';
    }
    /* What to say across the top of the picture, or null. */
    function note() {
      if (!S.wanted || active() || S.pending || S.deciding || !supported()) return null;
      if (S.refused >= GIVE_UP) return 'This browser is refusing full screen  ·  it can be switched off in Options';
      return 'Any key or click goes back to full screen  ·  F11 stays out';
    }

    function attach() {
      if (env.desktop) return;         // a browser with no full screen still has its shortcuts to be kept from it
      live = this;
      var w = env.win;
      if (doc.addEventListener) doc.addEventListener('fullscreenchange', changed);
      w.addEventListener('keydown', keyFirst, true);
      w.addEventListener('keyup', keyUp, true);
      ['keydown', 'mousedown', 'touchend'].forEach(function (n) { w.addEventListener(n, press); });
    }

    try { S.wanted = supported() && env.store.getItem(KEY) === '1'; } catch (e) { S.wanted = false; }

    return { state: S, supported: supported, active: active, browsers: browsers,
             wanted: function () { return S.wanted; }, set: set, words: words, note: note, howOut: howOut,
             changed: changed, keyFirst: keyFirst, keyUp: keyUp, press: press, picking: picking, attach: attach };
  }

  var api = { KEY: KEY, DECIDE_MS: DECIDE_MS, PICKER_MS: PICKER_MS, GIVE_UP: GIVE_UP, make: make,
    /* The game is about to open the browser's file picker, or save a file,
     * and either can take the screen: that is not the player leaving. */
    picking: function () { if (live) live.picking(); } };
  global.FullScreen = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
