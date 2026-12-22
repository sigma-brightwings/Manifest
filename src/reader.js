/* reader.js — the rules for when the reading model does not work right
 * (2026-12-21).
 *
 * Astra, 2026-12-21: "come up with a set of basic rules for when the
 * embedded model doesn't work right." The rules are
 * docs/superpowers/specs/2026-12-21-reader-fallback-rules.md; this file is
 * the machinery the two readers of typed text share, so the rules are kept
 * in ONE place and not copied into both:
 *
 *   Messages (messages.js)  distress calls and hails, F4
 *   Radio    (radio.js)     calls and registration mail
 *
 * Both have the same shape — a phrase matcher that always runs, and the
 * sentence-embedding model (embedder.js) that may refine it — and both
 * fail the same ways: the model never loads, has not loaded yet, is slow,
 * breaks mid-session, is unsure, or is confidently wrong. What is here:
 *
 *   guard(embed)   the model behind a timeout, a vector check and two
 *                  strikes (rules 7 and 8)
 *   refine(...)    the 250 ms window in which the model may change what
 *                  is shown, and never after it is sent (rule 7)
 *   line(guard)    which reader is reading and why, in words (rule 9)
 *   junk(text)     empty text refused, a wall of text cut (rule 11)
 *   nearest(...)   the two nearest readings to offer when unsure (rule 5)
 *   needsConfirm   a weighty read the model reached alone asks twice
 *                  (rule 6)
 *   stored(...)    the compact read saved with a sent message (rule 10)
 *
 * PURE AND OPTIONAL. No DOM, no clock of its own (the timers are
 * injectable, so the tests wait for nothing), no random draws. Messages
 * and Radio look it up when they use it, and with no Reader loaded at all
 * — a node test that never requires it — they read exactly as they did
 * before these rules: the matcher, and an unguarded model if one is
 * handed to them. In the game it is always loaded (index.html, before
 * messages.js).
 */
(function (global) {
  'use strict';

  /* ---- the numbers, and where each came from -------------------------------
   * WINDOW_MS (rule 7) and MAX_CHARS (rule 11) are the spec's numbers and
   * the spec says plainly they are Claude's, not measured on the Crawler.
   * TIMEOUT_MS is when a call stops being slow and counts as a failure:
   * the model was measured at ~35 ms a message in the real shell on the
   * Crawler (embedder.js, 2026-10-18), so two seconds is some sixty times
   * that — a model that slow has stopped answering, not slowed down. A
   * late answer inside the timeout is not a strike; it is merely too late
   * to change what was shown. NORM_TOL: the runtime normalises its
   * vectors (embedder.js asks it to), and q8 quantisation leaves the norm
   * within a part in a thousand of 1; two percent catches a vector that
   * was never normalised without tripping on rounding. */
  var WINDOW_MS = 250;
  var TIMEOUT_MS = 2000;
  var STRIKES = 2;
  var MAX_CHARS = 400;
  var NORM_TOL = 0.02;

  /* Timers, injectable so the tests use fake ones and nothing really
   * waits (the spec: "use fake timers or injected clocks"). */
  var T = {
    setTimeout: function (f, ms) {
      var h = setTimeout(f, ms);
      /* Under node, a pending timeout must not hold a finished test open. */
      if (h && typeof h.unref === 'function') h.unref();
      return h;
    },
    clearTimeout: function (h) { clearTimeout(h); }
  };
  function configure(opts) {
    if (opts && typeof opts.setTimeout === 'function') T.setTimeout = opts.setTimeout;
    if (opts && typeof opts.clearTimeout === 'function') T.clearTimeout = opts.clearTimeout;
    return T;
  }

  /* ---- rule 8: the model behind a guard --------------------------------------
   * One guard per embed function, kept, so the one model embedder.js
   * hands to both readers is ONE model with one count of strikes: if it
   * breaks reading a distress call, the radio stops asking it too. */
  var GUARDS = [];

  /* vecs, how many texts, the expected length -> null, or why not, in words. */
  function validate(vecs, n, dim) {
    if (!vecs || typeof vecs.length !== 'number') return 'no vectors came back';
    if (n != null && vecs.length !== n) return vecs.length + ' vectors for ' + n + ' texts';
    for (var i = 0; i < vecs.length; i++) {
      var v = vecs[i];
      if (!v || typeof v.length !== 'number' || !v.length) return 'an empty vector';
      if (dim && v.length !== dim) return 'a vector of length ' + v.length + ', not ' + dim;
      var s = 0;
      for (var k = 0; k < v.length; k++) {
        var x = v[k];
        if (typeof x !== 'number' || !isFinite(x)) return 'a vector with ' + x + ' in it';
        s += x * x;
      }
      if (Math.abs(Math.sqrt(s) - 1) > NORM_TOL) return 'a vector that is not normalised (length ' + Math.sqrt(s).toFixed(3) + ')';
    }
    return null;
  }

  /* What embedder.js publishes for the probe and the console. Kept in
   * step when the model is switched off, so `window.__reader` says the
   * stage and the error (rule 8). Under node there is no such object
   * unless a test makes one; then the guard keeps its own. */
  function publish(g) {
    var st = global.__reader;
    if (!st || typeof st !== 'object') return;
    st.stage = 'off: ' + g.why;
    st.error = g.error;
    st.strikes = g.strikes;
  }

  function strike(g, kind, msg) {
    g.strikes++;
    g.error = kind + ': ' + msg;
    g.failures.push(g.error);
    if (g.failures.length > 4) g.failures.shift();
    if (g.strikes >= STRIKES && !g.off) {
      /* TWO STRIKES AND OUT, for the session. It does not retry in a loop:
       * a model that has failed twice will be asked again only by a
       * restart, which reloads it from scratch. */
      g.off = true;
      g.why = 'the model stopped answering';
      publish(g);
      if (typeof console !== 'undefined' && console.warn) {
        console.warn('[reader] ' + g.name + ' switched off after ' + g.strikes + ' failures (' + g.error + '); reading by phrase');
      }
    }
  }

  function guard(embed, opts) {
    if (typeof embed !== 'function') return null;
    for (var i = 0; i < GUARDS.length; i++) {
      if (GUARDS[i].raw === embed) {
        if (opts && opts.dim && !GUARDS[i].dim) GUARDS[i].dim = opts.dim;
        return GUARDS[i];
      }
    }
    var g = { raw: embed, name: (opts && opts.name) || 'model', dim: (opts && opts.dim) || 0,
              strikes: 0, off: false, why: null, error: null, failures: [], calls: 0 };
    /* texts -> Promise of validated vectors. Rejects, and counts a strike,
     * on a throw, a rejection, no answer inside TIMEOUT_MS, or a vector
     * that is not finite, not the right length, or not normalised. Once
     * off it rejects at once without calling the model. */
    g.embed = function (texts) {
      return new Promise(function (resolve, reject) {
        if (g.off) { reject(new Error('the model is off: ' + g.why)); return; }
        g.calls++;
        var done = false, timer = null;
        function finish() { done = true; if (timer != null) T.clearTimeout(timer); }
        timer = T.setTimeout(function () {
          if (done) return;
          done = true;
          strike(g, 'timeout', 'no answer in ' + TIMEOUT_MS + ' ms');
          reject(new Error('the model did not answer in ' + TIMEOUT_MS + ' ms'));
        }, TIMEOUT_MS);
        var p;
        try { p = Promise.resolve(embed(texts)); }
        catch (e) {
          finish();
          strike(g, 'throw', (e && e.message) || String(e));
          reject(e);
          return;
        }
        p.then(function (vecs) {
          if (done) return;
          finish();
          var bad = validate(vecs, texts && texts.length, g.dim);
          if (bad) { strike(g, 'bad vector', bad); reject(new Error(bad)); return; }
          if (!g.dim && vecs.length) g.dim = vecs[0].length;
          resolve(vecs);
        }, function (e) {
          if (done) return;
          finish();
          strike(g, 'throw', (e && e.message) || String(e));
          reject(e || new Error('the model failed'));
        });
      });
    };
    GUARDS.push(g);
    return g;
  }
  function usable(g) { return !!(g && !g.off); }

  /* ---- rule 9: say which reader is reading -----------------------------------
   * `g` is the reader's guard, or null when it has no model. The words
   * for the matcher standing in come from what embedder.js recorded of
   * how far the model got, so "still loading" and "did not load" read
   * differently from "stopped answering". */
  function status(g) {
    if (g && !g.off) return { model: g.name, reading: g.name, why: null, strikes: g.strikes, error: g.error, line: 'reader: ' + g.name };
    var why;
    if (g && g.off) why = g.why;
    else {
      var st = global.__reader;
      var stage = st && typeof st === 'object' ? String(st.stage || '') : '';
      if (!stage) why = 'no model loaded';
      else if (/^failed/.test(stage)) why = 'the model did not load (' + stage.replace(/^failed at /, '') + ')';
      else if (/^off/.test(stage)) why = 'the model stopped answering';
      else if (stage === 'ready') why = 'the model did not take this reader';
      else if (stage === 'no Messages') why = 'the model had nothing to read for';
      else why = 'the model is still loading';
    }
    return { model: null, reading: 'phrase matcher', why: why, strikes: g ? g.strikes : 0,
             error: g ? g.error : null, line: 'reading by phrase: ' + why };
  }
  function line(g) { return status(g).line; }

  /* ---- rule 11: junk is refused in words --------------------------------------
   * text -> { ok, text, cut, note, why }. Empty, or nothing but punctuation
   * and spaces: refused, "Nothing to send." Over MAX_CHARS: cut there, at
   * the last space if there is one near, and the note says it was cut so
   * the read-as line can. Another language, or a pasted log, is not junk
   * by this test: it reads as nothing the game knows, which is rule 5's
   * "did not follow", not a guess. */
  /* "Nothing but punctuation" means no letter or digit in ANY script.
   * It was [A-Za-z0-9] until review, 2026-12-21, which refused
   * "привет, как дела" as "Nothing to send." — contradicting the comment
   * above and the spec (another language is rule 5's "did not follow",
   * not junk), and telling the player their words were nothing. The radio
   * takes any printable key, so this was reachable. Built at run time so
   * an engine without \p{} classes falls back rather than failing to
   * parse the file. */
  var WORDISH;
  try { WORDISH = new RegExp('[\\p{L}\\p{N}]', 'u'); }
  catch (e) { WORDISH = /[A-Za-z0-9\u00c0-\u024f\u0370-\u1fff\u3040-\u9fff\uac00-\ud7af]/; }
  function junk(text) {
    var s = text == null ? '' : String(text);
    if (!WORDISH.test(s)) return { ok: false, text: '', cut: false, note: null, why: 'Nothing to send.' };
    if (s.length <= MAX_CHARS) return { ok: true, text: s, cut: false, note: null, why: null };
    var cut = s.slice(0, MAX_CHARS), sp = cut.lastIndexOf(' ');
    if (sp > MAX_CHARS - 40) cut = cut.slice(0, sp);
    /* NEVER HALF A CHARACTER (review, 2026-12-21). The limit counts
     * UTF-16 code units, so a character outside the basic plane — an
     * emoji, a rare CJK ideograph — straddling 400 with no space near was
     * cut in half: the draft ended in a lone high surrogate, which draws
     * as a replacement box and is saved as one. The half is dropped; the
     * text is one unit shorter than the limit, never longer. */
    var last = cut.charCodeAt(cut.length - 1);
    if (last >= 0xd800 && last <= 0xdbff) cut = cut.slice(0, -1);
    return { ok: true, text: cut, cut: true, note: 'cut at ' + MAX_CHARS + ' characters', why: null };
  }

  /* ---- rule 7: never wait for the model ---------------------------------------
   * `d` is a draft already showing the matcher's read. `isCurrent()` says
   * whether it is still the line on screen (not retyped, not cancelled,
   * not sent). `run()` returns the model's promise; `apply(r)` puts its
   * read on the draft. The model may refine the draft only inside
   * WINDOW_MS and only while it is current and unsent; after that the
   * matcher's read stands and the late answer is dropped. `pending` is
   * true for at most WINDOW_MS. An abandoned draft is left exactly as it
   * was abandoned (Messages' and Radio's earlier rule: a late answer
   * never resurrects a line you dropped). */
  function refine(d, isCurrent, run, apply) {
    var closed = false, timer = null;
    d.pending = true;
    function current() { return !d.sent && (!isCurrent || isCurrent()); }
    timer = T.setTimeout(function () {
      if (closed) return;
      closed = true;
      d.late = true;
      if (current()) d.pending = false;
    }, WINDOW_MS);
    var p;
    try { p = Promise.resolve(run()); } catch (e) { p = Promise.reject(e); }
    return p.then(function (r) {
      if (closed) return false;
      closed = true;
      T.clearTimeout(timer);
      if (!current()) return false;
      apply(r);
      d.pending = false;
      return true;
    }, function () {
      if (closed) return false;
      closed = true;
      T.clearTimeout(timer);
      if (current()) d.pending = false;      // the matcher's read stands
      return false;
    });
  }

  /* ---- rule 5: unsure is said, not guessed ------------------------------------
   * The two nearest readings by the words a reader DOES know, for a line
   * the matcher could not place and the model (if any) was not sure of.
   * `stems` are the line's stemmed words; `entries` are a reader's anchor
   * phrases as { key, toks } (stemmed). A key scores the number of its
   * anchors' content words that appear in the line — a partial anchor,
   * "my drive is acting up" sharing "drive" with "drive failure". Words
   * every sentence has ("you", "what", "the") do not count, or every line
   * would be near everything. `skip` is keys not to offer: an intent the
   * matcher saw DENIED is never offered back as a reading (rule 3). */
  var STOP = {};
  ('a an the and or but of to in on at by for from with as is are was were be been am do does did ' +
   'have has had i me my we us our you your he she it its they them their this that there here ' +
   'what who whom how why when where which will would can could should shall may might must not no ' +
   'any all some so if then than too very just up out now get got go').split(' ').forEach(function (w) { STOP[w] = 1; });
  function content(w) { return w && w.length >= 3 && !STOP[w] && w !== '.'; }
  function nearest(stems, entries, skip, max) {
    var have = {}, score = {}, order = [];
    for (var i = 0; i < stems.length; i++) if (content(stems[i])) have[stems[i]] = 1;
    for (var e = 0; e < entries.length; e++) {
      var en = entries[e];
      if (skip && skip[en.key]) continue;
      var hit = 0;
      for (var k = 0; k < en.toks.length; k++) if (content(en.toks[k]) && have[en.toks[k]]) hit++;
      if (!hit) continue;
      if (score[en.key] == null) { score[en.key] = 0; order.push(en.key); }
      if (hit > score[en.key]) score[en.key] = hit;
    }
    /* Ties keep the reader's own order (its priority), so the same line
     * offers the same two readings every time. */
    var idx = {};
    order.forEach(function (k, n) { idx[k] = n; });
    order.sort(function (a, b) { return (score[b] - score[a]) || (idx[a] - idx[b]); });
    return order.slice(0, max || 2);
  }
  /* The shape both readers put on a draft: a line to say and the choices. */
  function unsure(choices) {
    return { say: 'did not follow', choices: (choices || []).slice(0, 2) };
  }

  /* ---- rule 6: weighty intents need more --------------------------------------
   * A read asks for a second confirmation when it is weighty, came from
   * the model, and no anchor phrase carried it — the exact words were not
   * there, only the model's sense of them. A reading the player CHOSE
   * from rule 5's offer is explicit, and does not ask again. */
  function needsConfirm(rd) {
    return !!(rd && rd.weighty && rd.byModel && !rd.anchored && !rd.chosen);
  }

  /* ---- rule 10: the record keeps the read, not the text -----------------------
   * Small enough to save beside every sent line: the intent, the words
   * it was shown as, who read it, and the slots by id. Everything that
   * follows from a message is worked out from this at send, and nothing
   * is ever read again from the text on load. */
  function stored(rd, extra) {
    if (!rd) return null;
    var out = { intent: rd.intent || null, readAs: rd.readAs || null, by: rd.by || 'phrase matcher' };
    if (rd.slots) {
      out.slots = {
        commodity: rd.slots.commodity ? rd.slots.commodity.id : null,
        place: rd.slots.place ? rd.slots.place.id : null,
        person: rd.slots.person ? (rd.slots.person.key || rd.slots.person.name) : null
      };
    }
    if (rd.chosen) out.chosen = true;
    if (extra) for (var k in extra) out[k] = extra[k];
    return out;
  }

  /* For tests: forget every guard and put the real timers back. */
  function _reset() {
    GUARDS = [];
    T.setTimeout = function (f, ms) { var h = setTimeout(f, ms); if (h && typeof h.unref === 'function') h.unref(); return h; };
    T.clearTimeout = function (h) { clearTimeout(h); };
  }

  var Reader = {
    guard: guard, usable: usable, validate: validate, status: status, line: line,
    junk: junk, refine: refine, nearest: nearest, unsure: unsure, needsConfirm: needsConfirm,
    stored: stored, configure: configure, _reset: _reset,
    WINDOW_MS: WINDOW_MS, TIMEOUT_MS: TIMEOUT_MS, STRIKES: STRIKES, MAX_CHARS: MAX_CHARS, NORM_TOL: NORM_TOL
  };
  global.Reader = Reader;
  if (typeof module !== 'undefined' && module.exports) module.exports = Reader;
})(typeof window !== 'undefined' ? window : globalThis);
