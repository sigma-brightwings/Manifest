/* radio.js — the FTL radio's window: what is on it and what the keys do.
 *
 * Astra, 2026-12-19, in three messages:
 *   "increase ways for the game to interact or convey information to the
 *    player. Perhaps your ship has an FTL radio which can "call" other
 *    star systems if you have another ship of yours there, and you can
 *    always call a communications/market sat"
 *   "FTL radio should be an instrument you interact with on the top deck,
 *    and it's basically an email inbox and live-chat between your ship and
 *    a rival or other ships."
 *   "make sure it is a reachable room on all models and that the console
 *    opens its own window which you can't really easily get to from the
 *    F 1-F12 menus."
 *
 * So the radio is a place (shipdeck.js RADIO: a room on every hull, a set
 * on its aft wall) and this is the window E opens there. NOTHING ELSE
 * OPENS IT: there is no F-key, no panel number and no hotkey, and that is
 * the design, not an omission - you go to the radio room to use the radio.
 *
 * WHY IT IS NOT IN main.js, where the life-support console's page lives.
 * Two reasons. main.js cannot be loaded under node without a headless
 * boot, and the rules here (what a key does, what a refusal says) want
 * plain tests. And this is the first of five slices: relay calls and your
 * own ships, the inbox's letters, captains and the rival, the wars
 * speaking through it. Each of those is a SOURCE of rows registered here
 * (addSource), so the window grows without this file learning what a
 * captain or a letter is.
 *
 * THIS SLICE IS THE EMPTY WINDOW. An inbox and a call list, both empty,
 * each saying so in words. No source is registered by the game yet.
 *
 * NOTHING HERE IS SAVED. `G.radio` is the open window - which tab, which
 * line, the last refusal - and it is never written to a save (save.js
 * snapshots named fields, and this is not one of them). The mail itself,
 * when slice 3 brings it, is a saved, dated list of its own.
 *
 *   Radio.open(G)        -> { ok: true } | { ok: false, why }
 *   Radio.close(G)
 *   Radio.key(G, key)    -> true      key is KeyboardEvent.key; always taken
 *   Radio.act(G)         -> { ok, why }   Enter on the selected line
 *   Radio.view(G)        -> what the screen draws, and nothing it does not
 *   Radio.addSource(kind, fn)   kind 'inbox' | 'calls', fn(G) -> rows[]
 *
 * A row of the inbox: { from, subject, when, unread, open }.
 * A row of the call list: { name, where, ready, why, open }. A row whose
 * `ready` is false is listed, dimmed, and says `why` when you press Enter
 * on it (doctrine 5: a line that will not open says what is wrong).
 */
(function (global) {
  'use strict';

  var TABS = ['inbox', 'calls'];
  var EMPTY = { inbox: 'No mail', calls: 'No call signs on file' };
  var KEYS = '[Tab] inbox / call    [Enter] open    [Esc] leave';

  var sources = { inbox: [], calls: [] };

  /* Later slices register here. A source that throws must not take the
   * window down with it: its rows are simply not listed that frame. */
  function addSource(kind, fn) {
    if (!sources[kind] || typeof fn !== 'function') return false;
    sources[kind].push(fn);
    return true;
  }
  function _reset() { sources = { inbox: [], calls: [] }; }

  function rowsOf(G, kind) {
    var out = [];
    (sources[kind] || []).forEach(function (fn) {
      var rows = null;
      try { rows = fn(G); } catch (e) { rows = null; }
      if (rows && rows.length) for (var i = 0; i < rows.length; i++) if (rows[i]) out.push(rows[i]);
    });
    return out;
  }

  /* You cannot stand up in slipspace, so this refusal is not reached on
   * foot today; it is here because the design says so in terms ("nothing
   * rings in slipspace") and a later way aboard must not find it missing. */
  function open(G) {
    if (!G) return { ok: false, why: 'No radio' };
    if (G.hyper) return { ok: false, why: 'No carrier in slipspace' };
    G.radio = { tab: 'inbox', sel: 0, note: null };
    return { ok: true };
  }
  function close(G) { if (G) G.radio = null; }

  function act(G) {
    var st = G && G.radio;
    if (!st) return { ok: false, why: 'The radio is not open' };
    var rows = rowsOf(G, st.tab);
    var row = rows[Math.max(0, Math.min(rows.length - 1, st.sel | 0))];
    var r;
    if (!row) r = { ok: false, why: 'Nothing to open' };
    else if (row.ready === false) r = { ok: false, why: row.why || 'No answer' };
    else {
      if (typeof row.open === 'function') row.open(G);
      r = { ok: true };
    }
    /* A row's open() may have shut the window (a call that takes over). */
    if (!r.ok && G.radio) G.radio.note = r.why;
    return r;
  }

  /* Every key is the console's while it is up: the caller returns after
   * this whatever it was, so no F-key changes a panel and no walk key
   * moves you with a window in front of your face. */
  function key(G, k) {
    var st = G && G.radio;
    if (!st) return true;
    st.note = null;
    if (k === 'Escape' || k === 'e' || k === 'E') { close(G); return true; }
    if (k === 'Tab') {
      st.tab = TABS[(TABS.indexOf(st.tab) + 1) % TABS.length];
      st.sel = 0;
      return true;
    }
    if (k === 'ArrowUp' || k === 'ArrowDown') {
      var n = rowsOf(G, st.tab).length;
      st.sel = Math.max(0, Math.min(Math.max(0, n - 1), (st.sel | 0) + (k === 'ArrowDown' ? 1 : -1)));
      return true;
    }
    if (k === 'Enter') { act(G); return true; }
    return true;
  }

  function view(G) {
    var st = (G && G.radio) || { tab: 'inbox', sel: 0, note: null };
    return {
      title: 'FTL RADIO',
      tab: st.tab, sel: st.sel | 0,
      inbox: { rows: rowsOf(G, 'inbox'), empty: EMPTY.inbox },
      calls: { rows: rowsOf(G, 'calls'), empty: EMPTY.calls },
      note: st.note || null,
      keys: KEYS
    };
  }

  var Radio = { open: open, close: close, key: key, act: act, view: view,
                addSource: addSource, _reset: _reset, TABS: TABS };
  global.Radio = Radio;
  if (typeof module !== 'undefined' && module.exports) module.exports = Radio;
})(typeof window !== 'undefined' ? window : globalThis);
