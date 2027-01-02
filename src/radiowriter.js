/* radiowriter.js — the half of the FTL radio that writes like a person
 * (2026-12-24). A TEST, off by default: Options, "FTL radio replies".
 *
 * Astra's design, 2026-12-24: the radio should not read like an old
 * adventure game's parser, and a small model may write the replies. It is an
 * email terminal more than a radio: even FTL is slow over interstellar
 * distances, so an answer takes from a few seconds to a minute or more.
 *
 * So the radio became mail (radio.js, MAIL MODE), and the model writes
 * while the message is under way, which is the one place in the game where
 * a model that needs ten seconds a letter costs the player nothing.
 *
 * WHO SAYS WHAT, and it is the whole design of this file:
 *
 *   THE GAME says every fact. A price, a port, a fee, a refusal, an order
 *   taken: radio.js composes those lines exactly as it always has, and
 *   they are printed word for word.
 *   THE MODEL says what is left: it answers talk the game has no line for
 *   ("do you like flying alone?" used to come back "I did not catch your
 *   meaning"), and it adds a sentence of its own under a letter of facts.
 *
 * Tried first, 2026-12-24: having the model REWORD the game's lines. Three
 * models under 400 MB bent some of a dozen each. "They pay 110 a tonne, and
 * have none to sell" came back as "you have none to sell", and a list of
 * what a port was short of came back with "there is no demand for hydrogen
 * fuel" in it. A check on figures cannot catch either, because the figures
 * were right. The 1.1 GB one in use kept the facts, by handing the lines
 * back nearly as they were or stopping at "Dear friend,": nothing gained. So
 * the model is never handed a fact to say; what it writes is checked for
 * having made one up (`check`), and a letter that fails three times goes
 * out in the game's own words.
 *
 * NOTHING HERE LOADS A MODEL. writermodel.js does, when the option asks for
 * it, and hands over one function (useEngine). With no engine, a slow one or
 * a broken one, `write` resolves to null and the game's lines stand. No
 * DOM, no Math.random(): the seed of a letter is a hash of the career, the
 * correspondent and the letter's number, so the same letter asked twice of
 * the same model is the same letter. (Across a different model, build or
 * machine it need not be. That is why a reply is saved as TEXT the moment
 * it lands and is never written twice.)
 */
(function (global) {
  'use strict';

  /* ---- what the model is told ----------------------------------------------
   * One fixed opening, the same for every letter, so the engine evaluates it
   * once and keeps it (it is most of the prompt, and on a CPU it is the slow
   * part). Everything that differs comes last. The markers are ChatML, which
   * is Qwen's own; the empty <think> block is how Qwen3 is told not to
   * reason aloud, which it otherwise does for longer than the letter. */
  var SYSTEM = 'You write letters for people in a space trading game set far in the future. ' +
    'Write one or two short, plain sentences, the way that person would. Answer what the letter says. ' +
    'Never give a price, a number, a name, a promise or an offer. ' +
    'If there is no letter, write one sentence about your own day.';
  var SHOTS = [
    [{ who: 'Osei Marr, a gruff freighter captain', to: 'a stranger', about: 'you have flown the same lane for years', heard: 'Do you ever get tired of the same run?' },
     'Tired of it? The run pays, and it does not talk back. Fly one lane long enough and you start to see the good in it.'],
    [{ who: 'Lena Dros, a friendly freighter captain', to: 'a friend', about: 'your galley stove is broken', facts: true },
     'We have been eating cold beans since the stove gave out, and the cook has started to enjoy it.'],
    [{ who: 'a clerk at a government office', to: 'a member of the public', heard: 'Why does it take you people so long to answer?' },
     'Every letter is read by a person, and there are not many of us. Yours was read the day it came.'],
    [{ who: 'Idris Vole, a wary freighter captain', to: 'a friend', about: 'you play cards badly', heard: 'My father died last week. I do not know what to do with myself.' },
     'I am sorry. When mine went I flew for a month without speaking to anyone, and I would not do it that way again. Write as often as you like.'],
    [{ who: 'Tamsin Roe, a friendly freighter captain', to: 'someone you have traded with and like', heard: 'My dog is sick and I am sitting up with him tonight.' },
     'Keep him warm and stay where he can see you, that is most of what they want. Tell me in the morning how he is.']
  ];
  function clean(s, max) {
    return String(s == null ? '' : s).replace(/<\|[^|]*\|>|<\/?think>/g, ' ').replace(/["\r\n]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max || 400);
  }
  function ask(o) {
    /* Every token here is read by the CPU while somebody waits, and the
     * instructions are not: they are in SYSTEM, which is read once.
     *
     * UNDER FACTS IT IS NOT SHOWN THE QUESTION. Shown it, and told it had
     * been answered, it answered it again ("I have a few tasks for the
     * crew", printed under the game's "Nothing I can hand you over a
     * radio"; 2026-12-24). It cannot contradict what it has not heard. */
    return 'You: ' + clean(o.who, 120) + (o.about ? '; ' + clean(o.about, 120) : '') + '. Writing to ' + clean(o.to, 80) + '.\n' +
      (o.facts ? 'No letter. One sentence about your own day.' : 'Their letter: "' + clean(o.heard) + '"');
  }
  function turn(role, text) { return '<|im_start|>' + role + '\n' + text + '<|im_end|>\n'; }
  var NOTHINK = '<think>\n\n</think>\n\n';
  var PREFIX = turn('system', SYSTEM) + SHOTS.map(function (s) {
    return turn('user', ask(s[0])) + turn('assistant', NOTHINK + s[1]);
  }).join('');
  function prompt(info) {
    return PREFIX + turn('user', ask(info)) + '<|im_start|>assistant\n' + NOTHINK;
  }

  /* ---- somebody in particular -----------------------------------------------
   * A small model asked to "be a captain" writes the average captain. Given
   * one thing that is true of THIS captain it writes about that, and since
   * the thing is drawn from the seed it is the same in every letter they
   * ever send you. Nothing here is a fact the game keeps: no place, no
   * figure, no other person. */
  var ABOUT = [
    'you keep a cat aboard who hates docking', 'you grow tomatoes under the cabin lights', 'you always lose at cards',
    'you are teaching yourself the fiddle', 'your cabin heater rattles all night', 'you read old novels between ports',
    'you have a bad knee that hates high thrust', 'you mend clocks to pass the time', 'you miss the sound of rain',
    'you write letters home and never send them', 'your cook burns everything', 'you sleep best with the engine running',
    'you paint small pictures of every port', 'you are trying to give up coffee', 'you were a farmer before you flew',
    'you talk to your engine', 'you collect bad jokes', 'your ship leaks air somewhere and you cannot find it',
    'you are afraid of planets, all that sky', 'you bake bread when you cannot sleep'
  ];
  function aboutOf(seed, key) {
    var R = global.RNG;
    return R ? new R('radio|' + (seed || '') + '|writer|about|' + key).pick(ABOUT) : ABOUT[0];
  }
  var FEEL = { furious: 'someone you hate', angry: 'someone you dislike', cold: 'someone you do not trust', neutral: 'a stranger',
               warm: 'someone you have traded with and like', glad: 'a friend', grateful: 'a friend who once came to your rescue' };

  /* ---- what is not let through -----------------------------------------------
   * The model is not trusted, it is checked. Each refusal says why
   * (doctrine 5): `status().last` keeps the reason and the console prints
   * it, or a fallback would look like the radio simply being dull. */
  var MAX_LEN = 320;
  var NUMBERISH = /\d|\b(?:hundred|thousand|million|credits?|tonnes?|per ?cent|percent)\b/i;
  var OFFER = /\b(?:i|we)(?: will|'ll|’ll| can| could| would)(?: \w+)? (?:pay|send|give|lend|sell|buy|bring|deliver|refund|hire|offer|get you|find you|meet you|come (?:and|to)|wait for you)\b|\b(?:for free|free of charge|no charge|on the house|you can have|it is a deal|i promise|i have work|i have a job|i have cargo)\b/i;
  /* Nor a movement: nobody goes anywhere on the model's word. */
  var MOVED = /\b(?:on your (?:wing|tail)|following you|forming up|right behind you|on my way|(?:heading|headed|coming) (?:to|for|toward|towards|your|over)|setting (?:a )?course)\b/i;
  var OFFWORLD = /\b(?:AI|language model|assistant|chatbot|user|prompt|video ?game|this game|player|earth|internet|e-?mail|google|sentence|letter says)\b/i;
  /* A captain's profile has no pronoun, on purpose (radio.js GRIEVANCE). */
  var GENDER = /\b(i(?: am|'m|’m) (?:just |only )?a )(?:man|woman|girl|boy|guy|lady)\b/i;
  var CAPS_OK = { I: 1, FTL: 1, Captain: 1, Capt: 1, Good: 1, God: 1, The: 1 };
  function words(s) { return String(s).toLowerCase().replace(/[^a-z' ]+/g, ' ').split(/\s+/).filter(Boolean); }
  function grams(ws, n) { var o = {}; for (var i = 0; i + n <= ws.length; i++) o[ws.slice(i, i + n).join(' ')] = 1; return o; }
  function share(a, b, n) {
    var ga = grams(words(a), n), gb = grams(words(b), n), k, all = 0, hit = 0;
    for (k in ga) { all++; if (gb[k]) hit++; }
    return all ? hit / all : 0;
  }
  /* raw text -> { ok, text, why }. `info` as for prompt(). */
  function check(raw, info) {
    var s = String(raw == null ? '' : raw).replace(/<\/?think>|<\|[^|]*\|>/g, '').split('\n').filter(function (l) { return l.trim(); })[0] || '';
    s = s.replace(/\s+/g, ' ').replace(/^["“\s]+|["”\s]+$/g, '').replace(/\s*[—–]\s*/g, ', ').trim();
    s = s.replace(GENDER, '$1person');
    /* Cut off mid-sentence by the length limit: keep the sentences that
     * ended. None did, and there is nothing to send. */
    if (!/[.!?]$/.test(s)) { var e = Math.max(s.lastIndexOf('. '), s.lastIndexOf('! '), s.lastIndexOf('? ')); s = e > 0 ? s.slice(0, e + 1) : ''; }
    var sent = s.match(/[^.!?]+[.!?]+/g) || [];
    if (sent.length > 3) { sent = sent.slice(0, 3); s = sent.join('').trim(); }
    /* "The worst office in the galaxy? I have seen worse." The first
     * sentence is their own letter handed back; the second is the answer. */
    if (sent.length > 1) {
      var kept = sent.filter(function (x) { return !(share(x, info && info.heard, 3) > 0.5); });
      if (kept.length && kept.length < sent.length) { sent = kept; s = kept.join('').trim(); }
    }
    function no(why) { return { ok: false, text: s, why: why }; }
    if (words(s).length < 3) return no('nothing to send');
    if (s.length > MAX_LEN) return no('too long');
    if (NUMBERISH.test(s)) return no('a figure the game did not give');
    if (OFFER.test(s)) return no('a promise the game will not keep');
    if (MOVED.test(s)) return no('a movement nobody has ordered');
    if (OFFWORLD.test(s)) return no('not of this world');

    var seen = {};
    for (var i = 0; i < sent.length; i++) { var k = words(sent[i]).join(' '); if (seen[k]) return no('says the same thing twice'); seen[k] = 1; }
    var ws = words(s), g = {}, rep = 0;
    for (i = 0; i + 3 <= ws.length; i++) { var t = ws.slice(i, i + 3).join(' '); if (g[t]) rep++; g[t] = 1; }
    if (rep > 1) return no('says the same thing twice');
    if (share(s, info && info.heard, 3) > 0.4 || (words(info && info.heard).length > 6 && share(info.heard, s, 3) > 0.5)) return no('repeats the letter back');
    for (i = 0; i < SHOTS.length; i++) if (share(s, SHOTS[i][1], 4) > 0.3) return no('copied an example');
    /* A NAME IN THE MIDDLE OF A SENTENCE that is not in the letter, the
     * speaker's own or the game's lines is somebody or somewhere the model
     * made up, and a player would go looking for it. */
    var known = ' ' + [info && info.heard, info && info.who, info && info.about, info && info.names].join(' ').toLowerCase() + ' ';
    for (i = 0; i < sent.length; i++) {
      var ps = sent[i].trim().split(/\s+/);
      for (var j = 1; j < ps.length; j++) {
        var w = ps[j].replace(/^[^A-Za-z]+|[^A-Za-z]+$/g, '').replace(/['’].*$/, '');
        if (/^[A-Z]/.test(w) && !CAPS_OK[w] && known.indexOf(w.toLowerCase()) < 0) return no('a name nobody knows: ' + w);
      }
    }
    return { ok: true, text: s, why: null };
  }

  /* ---- the engine, and what happens when it is not there --------------------
   * engine(prompt, { seed, maxTokens }) -> Promise<string>. One letter at a
   * time, in the order they were asked for: the engine has one context. TRIES
   * seeds, then the game's own words. Two failures of the engine itself (not
   * of a letter) switch it off for the session: reader.js's rule 8. */
  var TRIES = 3, MAX_TOKENS = 60, TIMEOUT_MS = 120000, STRIKES = 2;
  var ENGINE = null, LOADING = null, WANTED = false, STOP = null, NAME = null, STAGE = 'off', STRUCK = 0, LAST = null, STATS = { written: 0, refused: 0, gaveUp: 0, ms: 0 };
  var tail = Promise.resolve();
  function useEngine(fn, name, stop) {
    /* Switched off while it was loading: let go of it and stay off. */
    if (stop && !WANTED) { stop(); fn = null; stop = null; }
    STOP = stop || null;
    ENGINE = typeof fn === 'function' ? fn : null; NAME = ENGINE ? (name || 'model') : null;
    STRUCK = 0; STAGE = ENGINE ? 'ready' : 'off';
  }
  function stage(s) { if (s !== undefined) STAGE = s; return STAGE; }
  function ready() { return !!ENGINE; }
  /* Loading counts as coming: a letter sent in the first minute waits for
   * the model in the queue, and goes in the game's words if it never does. */
  function coming() { return !!(ENGINE || LOADING); }
  function load() {
    WANTED = true;
    if (ENGINE || LOADING) return LOADING || Promise.resolve();
    if (!global.document) return Promise.resolve();
    STAGE = 'starting';
    /* import() and not a script tag: with the option off, nothing of the
     * writer's engine is even read from disk. */
    LOADING = new Promise(function (ok) { ok(import(new URL('src/writermodel.js', document.baseURI).href)); })
      .then(function (m) { return m.start(RadioWriter); })
      .then(function () { LOADING = null; }, function (e) {
        LOADING = null; LAST = (e && e.message) || String(e); STAGE = LAST;
        if (console.warn) console.warn('[radio writer] not running: ' + LAST);
      });
    return LOADING;
  }
  function unload() {
    WANTED = false;
    var stop = STOP; ENGINE = null; NAME = null; STOP = null; STAGE = 'off';
    if (stop) stop();
  }
  function seedOf(s) {
    var h = 2166136261;                                   // FNV-1a, 32 bits
    for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    return (h >>> 0) % 2147483647;
  }
  function timed(p, ms) {
    return new Promise(function (ok, no) {
      var h = setTimeout(function () { no(new Error('no answer in ' + ms / 1000 + ' s')); }, ms);
      if (h && h.unref) h.unref();
      p.then(function (v) { clearTimeout(h); ok(v); }, function (e) { clearTimeout(h); no(e); });
    });
  }
  function clock() { return typeof performance !== 'undefined' ? performance.now() : Date.now(); }
  /* info: { id, who, to, heard, about?, facts?, names? } -> Promise of the
   * text, or null for "the game's own lines". `wanted()` is asked before
   * each try, so a letter that has already gone is not worked on. */
  function write(info, wanted) {
    var run = function () {
      var n = 0, t0 = clock();
      function next() {
        if (!ENGINE || (wanted && !wanted())) return null;
        if (n >= TRIES) { STATS.gaveUp++; return null; }
        var p;
        try { p = Promise.resolve(ENGINE(prompt(info), { seed: seedOf(info.id + '|' + n), maxTokens: MAX_TOKENS })); }
        catch (e) { p = Promise.reject(e); }
        n++;
        return timed(p, TIMEOUT_MS).then(function (raw) {
          STRUCK = 0;
          var c = check(raw, info);
          if (c.ok) { STATS.written++; STATS.ms = clock() - t0; LAST = null; return c.text; }
          STATS.refused++; LAST = c.why;
          if (typeof console !== 'undefined' && console.info && global.document) console.info('[radio writer] refused (' + c.why + '): ' + c.text);
          return next();
        }, function (e) {
          LAST = (e && e.message) || String(e);
          if (++STRUCK >= STRIKES) { ENGINE = null; STAGE = 'failed: ' + LAST; }
          return next();
        });
      }
      return next();
    };
    var begin = function () { return LOADING ? LOADING.then(run, run) : run(); };
    var mine = tail.then(begin, begin);
    tail = mine.then(function () {}, function () {});
    return mine;
  }
  /* One line for the radio's footer: who is writing, and if it is the game,
   * why (reader.js rule 9). */
  function line() {
    if (ENGINE) return 'writer: ' + NAME;
    return 'writer: the game\'s own lines' + (STAGE && STAGE !== 'off' ? '  (' + STAGE + ')' : '');
  }
  function status() { return { ready: ready(), coming: coming(), name: NAME, stage: STAGE, last: LAST, stats: STATS }; }

  var RadioWriter = { prompt: prompt, PREFIX: PREFIX, ABOUT: ABOUT, FEEL: FEEL, aboutOf: aboutOf, check: check, write: write, seedOf: seedOf,
                      useEngine: useEngine, ready: ready, coming: coming, load: load, unload: unload, stage: stage, line: line, status: status, TRIES: TRIES, MAX_TOKENS: MAX_TOKENS };
  global.RadioWriter = RadioWriter;
  if (typeof module !== 'undefined' && module.exports) module.exports = RadioWriter;
})(typeof window !== 'undefined' ? window : globalThis);
