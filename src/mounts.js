/* mounts.js - which key and which mouse button fires which missile mount.
 *
 * Astra asked on 2026-12-24 for missiles to fire from the seat instead of
 * from a screen inside a menu, with a key and a mouse button for each mount
 * that the player can change.
 *
 * What was here before was one trigger for every missile aboard: B, the
 * wheel click and the side button all fired whichever rack was ARMED, and
 * Shift+B stepped the arming one rack at a time. So picking a different
 * missile in a fight was two presses and a message to read, and a rock
 * torpedo was five presses on F5.
 *
 * A MOUNT, NOT A TYPE, is what a key is tied to. There are seven kinds of
 * ordnance and at most six racks on any hull (three on anything smaller
 * than a warship), so a key per type would leave a Talon with one live
 * button in seven. A rack holds one type only (combat.js, RACKS, PLURAL),
 * so a key per mount IS a key per type for whatever you are carrying. The
 * number belongs to the rack and stays with it (Combat.mountsOf): the
 * button that fired Hawks never starts firing Ospreys because another rack
 * ran dry.
 *
 * TWO INPUTS EACH, a key and a mouse button, because the Crawler's trackpad
 * has no side buttons and a binding nobody can reach is not a binding. The
 * keys are PgUp, PgDn and End, Delete and Insert: beside the arrow keys
 * that point the nose, unused in flight, and with no neighbour that does
 * something you would regret. `;` was free too until it became the way out
 * of the seat, and it sits against L, which drops your lock.
 *
 * Pure: the table, the words and the refusals. combat.js fires, main.js
 * listens, and the choice is a preference (Save.savePrefs), not a career's.
 * Keys are kept as e.code - the place on the board - so Shift, held for
 * fine thrust, does not turn a mount off. */
(function (global) {
  'use strict';

  var COUNT = 6;                    // the most racks any hull has (Capital, Carrier)

  /* `mouse` is the browser's number for the button; people count from one,
   * so the browser's 1 is the wheel, mouse 3, and 3 and 4 are mouse 4 and 5. */
  function defaults() {
    return [
      { key: 'PageUp',   mouse: 1 },
      { key: 'PageDown', mouse: 3 },
      { key: 'End',      mouse: 4 },
      { key: 'Delete',   mouse: null },
      { key: 'Insert',   mouse: null },
      { key: 'Quote',    mouse: null }
    ];
  }

  /* The buttons a mount can have. Left and right are the two fire groups. */
  var MOUSE_WORDS = { 1: 'Mouse 3', 3: 'Mouse 4', 4: 'Mouse 5' };

  /* WHAT IS ALREADY SPOKEN FOR, by what the key prints, with the words the
   * refusal uses. A mount key is read before the flight controls, so a key
   * taken here would silently stop doing its old job. */
  var TAKEN = {
    'w': 'thrust', 'a': 'thrust', 's': 'thrust', 'd': 'thrust', 'r': 'thrust', 'f': 'thrust',
    'q': 'roll', 'e': 'roll', 'arrowup': 'pitch', 'arrowdown': 'pitch', 'arrowleft': 'yaw', 'arrowright': 'yaw',
    ' ': 'the guns', 'b': 'the armed missile', 'c': 'the camera, and complying', 'g': 'the gear and the grab arms',
    'h': 'help', 'i': 'the intercept assist', 'j': 'the heat sink, and following a wake (Shift+J)', 'k': 'cockpit chrome',
    'l': 'dropping the lock', 'm': 'the NAV card and the survey', 'n': 'the drones',
    'o': 'the decoys and the jammer', ';': 'getting up out of the seat', ':': 'getting up out of the seat', 'p': 'pause', 't': 'the autopilots', 'u': 'undocking and the boarding tube',
    'v': 'the trajectory', 'x': 'cutting thrust', 'y': 'the trade analyser', 'z': 'the cruise drive',
    ',': 'the clock and the throttle', '.': 'the clock and the throttle',
    '<': 'the clock and the set speed', '>': 'the clock and the held throttle',
    '/': 'the control frame', '?': 'flight assist', '[': 'the lock', ']': 'the lock', '{': 'the lock', '}': 'vector assist',
    '\\': 'locking what is ahead', '|': 'locking what is ahead', '`': 'the station cutaway', '~': 'the station cutaway',
    '-': 'zoom and the throttle', '=': 'zoom and the throttle', '+': 'zoom and the throttle', '_': 'zoom and the throttle',
    'tab': 'the camera', 'enter': 'the cockpit and exterior views', 'home': 'centring the view',
    'escape': 'the menu', 'backspace': 'jettisoning a hung rack',
    'shift': 'fine thrust', 'control': 'the browser', 'alt': 'the pointer and free look', 'altgraph': 'free look',
    'meta': 'the desktop', 'contextmenu': 'the browser', 'capslock': 'capitals',
    'dead': 'an accent on this keyboard', 'unidentified': 'something this keyboard will not name'
  };

  function takenBy(e) {
    var k = String((e && e.key) || '').toLowerCase();
    if (/^[0-9]$/.test(k) || /^Digit[0-9]$/.test(e.code || '')) return 'the instrument pages and the power board';
    if (/^f[0-9]+$/.test(k)) return 'the instrument pages';
    /* By its place too: the seat reads it that way (main.js), and on many
     * layouts that key prints a letter. */
    return TAKEN[e && e.code === 'Semicolon' ? ';' : k] || null;
  }

  /* A key event's place on the board. Synthetic events carry no code (the
   * render suite's, and anything dispatched by hand), so the few names that
   * print themselves stand in for it. */
  function codeOf(e) {
    if (!e) return '';
    if (e.code) return e.code;
    var k = String(e.key || '');
    if (/^(PageUp|PageDown|End|Delete|Insert|Pause)$/.test(k)) return k;
    return k === "'" || k === '"' ? 'Quote' : k === ';' || k === ':' ? 'Semicolon' : '';
  }

  var KEY_WORDS = { PageUp: 'PgUp', PageDown: 'PgDn', Delete: 'Del', Insert: 'Ins', Quote: "'", Semicolon: ';' };
  function keyWord(code) {
    if (!code) return '';
    if (KEY_WORDS[code]) return KEY_WORDS[code];
    return String(code).replace(/^Key/, '').replace(/^Numpad/, 'Num ');
  }

  /* The table this player uses: theirs, or the defaults. Anything read off
   * a preference file is checked, never trusted - one bad entry falls back
   * to nothing on that input, not to a crash in the key handler. */
  function clean(raw) {
    var d = defaults(), out = [], seenK = {}, seenM = {};
    for (var i = 0; i < COUNT; i++) {
      var r = raw && raw[i], b = r && typeof r === 'object' ? { key: null, mouse: null } : d[i];
      if (r && typeof r === 'object') {
        if (typeof r.key === 'string' && r.key.length < 24 && r.key !== 'Semicolon') b.key = r.key;   // now the way out of the seat
        if (MOUSE_WORDS[r.mouse]) b.mouse = +r.mouse;
      }
      if (b.key && seenK[b.key]) b.key = null;
      if (b.mouse !== null && seenM[b.mouse]) b.mouse = null;
      if (b.key) seenK[b.key] = true;
      if (b.mouse !== null) seenM[b.mouse] = true;
      out.push(b);
    }
    return out;
  }
  function table(G) {
    if (!G.mountKeys) G.mountKeys = defaults();
    return G.mountKeys;
  }

  /* Which mount does this fire? 1-based, 0 for none. */
  function forKey(G, e) {
    var code = codeOf(e), t = table(G);
    if (code) for (var i = 0; i < t.length; i++) if (t[i].key === code) return i + 1;
    return 0;
  }
  function forMouse(G, button) {
    var t = table(G);
    for (var i = 0; i < t.length; i++) if (t[i].mouse !== null && t[i].mouse === button) return i + 1;
    return 0;
  }

  /* Give mount n this input. A key another mount has is SWAPPED, not
   * refused: with six rows and six keys, moving one onto another is the
   * ordinary way to reorder them. Returns { ok, why }. */
  function put(G, n, slot, value) {
    var t = table(G), me = t[n - 1];
    if (!me) return { ok: false, why: 'no mount ' + n };
    var words = slot === 'key' ? keyWord(value) : MOUSE_WORDS[value], swapped = 0;
    for (var i = 0; i < t.length; i++) {
      if (t[i] !== me && t[i][slot] === value) { t[i][slot] = me[slot]; swapped = i + 1; }
    }
    me[slot] = value;
    return { ok: true, why: 'Mount ' + n + ' fires on ' + words + (swapped ? '  ·  mount ' + swapped + ' took its old one' : '') };
  }
  function bindKey(G, n, e) {
    var code = codeOf(e), used = takenBy(e);
    if (used) return { ok: false, why: 'That key is ' + used + '. Pick another.' };
    /* Punctuation on the number pad answers as the main board's does. */
    if (/^Numpad(Enter|Decimal|Divide|Add|Subtract)$/.test(code)) return { ok: false, why: 'That key is spoken for in flight. Pick another.' };
    if (!code) return { ok: false, why: 'This keyboard does not say which key that was.' };
    /* A mount answers with Shift down too, so the cockpit filter's key
     * (glassview.js) is refused in either spelling. */
    if (G.viewKey && G.viewKey.code === code) return { ok: false, why: 'That key steps the cockpit filters. Pick another.' };
    return put(G, n, 'key', code);
  }
  function bindMouse(G, n, button) {
    if (button === 0) return { ok: false, why: 'The left button is fire group A and looking around.' };
    if (button === 2) return { ok: false, why: 'The right button is fire group B.' };
    if (!MOUSE_WORDS[button]) return { ok: false, why: 'The browser does not pass that button on.' };
    return put(G, n, 'mouse', button);
  }
  function clear(G, n) {
    var me = table(G)[n - 1];
    if (me) { me.key = null; me.mouse = null; }
  }
  function reset(G) { G.mountKeys = defaults(); }

  /* "Mouse 4 or PgDn". The words for a mount, wherever one is named. */
  function words(G, n, sep) {
    var b = table(G)[n - 1];
    if (!b) return '';
    return [b.mouse !== null ? MOUSE_WORDS[b.mouse] : '', keyWord(b.key)].filter(Boolean).join(sep || ' or ');
  }
  /* "M4 PgDn", where there is a thumb's width to say it in. */
  function tag(G, n) { return words(G, n, ' ').replace('Mouse ', 'M'); }

  var api = {
    COUNT: COUNT, MOUSE_WORDS: MOUSE_WORDS, defaults: defaults, clean: clean, table: table,
    forKey: forKey, forMouse: forMouse, bindKey: bindKey, bindMouse: bindMouse,
    clear: clear, reset: reset, words: words, tag: tag, keyWord: keyWord, takenBy: takenBy
  };
  global.Mounts = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
