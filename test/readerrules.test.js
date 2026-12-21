/* readerrules.test.js — the rules for when the reading model does not work
 * right (2026-12-21).
 *
 *     node test/readerrules.test.js
 *
 * Astra, 2026-12-21: "come up with a set of basic rules for when the
 * embedded model doesn't work right." The rules are
 * docs/superpowers/specs/2026-12-21-reader-fallback-rules.md; the shared
 * machinery is src/reader.js, used by both readers of typed text —
 * Messages (distress calls and hails) and Radio (calls and mail). Pinned:
 *
 *  - THE HELD-OUT PHRASE SETS (test/radio-phrases.json, and Messages' own
 *    test/reader-phrases.json) run through the drafts six ways: the
 *    matcher alone; a fake model that AGREES (an oracle for the radio, so
 *    the model has something to add); and fake models that THROW, HANG
 *    (a promise that never resolves), return NaN or wrong-length vectors,
 *    and return a CONFIDENTLY WRONG intent. In every case the game
 *    answers at once, the read-as is shown, and nothing is acted on that
 *    was not shown;
 *  - each of the twelve rules, by number;
 *  - two failures switch the model off, the footer says so, and a third
 *    message is read by the matcher without the model being asked;
 *  - a weighty intent reached by the model alone asks twice;
 *  - a save round-trips the stored reads, and the consequences are the
 *    same with the model removed.
 *
 * FAKE TIMERS. reader.js takes its setTimeout from Reader.configure, so
 * the 250 ms window and the 2 s timeout are advanced by hand here and
 * nothing really waits. `settle()` lets the promise chains run (one turn
 * of the event loop, after every microtask), which is not a wait for the
 * model: a hanging model is still hanging after it.
 *
 * THE FAKE MODELS ARE NOT LANGUAGE MODELS. Like radioread.test.js's, each
 * is a deterministic function with the real one's shape — texts in, a
 * Promise of unit vectors out — and an axis per intent. What they score
 * means nothing; what the readers DO with what they score is the test.
 */
'use strict';
var K = require('./radiokit.js');
var path = require('path');
var Reader = require(path.join(__dirname, '..', 'src', 'reader.js'));
var M = require(path.join(__dirname, '..', 'src', 'messages.js'));
var Radio = K.Radio, Save = K.Save, Cap = K.Cap, check = K.check, section = K.section;
var radioItems = require('./radio-phrases.json').items;
var msgItems = require('./reader-phrases.json').items;
var DAY = K.DAY;

/* ---- fake timers ---------------------------------------------------------- */
var clock = 0, timers = [], tid = 0;
function fakeTimers() {
  Reader.configure({
    setTimeout: function (f, ms) { var h = { f: f, at: clock + ms, id: ++tid, dead: false }; timers.push(h); return h; },
    clearTimeout: function (h) { if (h) h.dead = true; }
  });
}
function advance(ms) {
  var until = clock + ms;
  for (;;) {
    var due = timers.filter(function (h) { return !h.dead && h.at <= until; })
      .sort(function (a, b) { return (a.at - b.at) || (a.id - b.id); })[0];
    if (!due) break;
    clock = due.at; due.dead = true; due.f();
  }
  clock = until;
  timers = timers.filter(function (h) { return !h.dead; });
}
function settle() { return new Promise(function (r) { setImmediate(r); }); }
function fresh() { Reader._reset(); fakeTimers(); timers = []; Radio._reset(); M.useEmbedder(null, null, null); delete global.__reader; }

/* ---- fake models ----------------------------------------------------------
 * `space` is a list of keys (intents, or slot|value); a vector has one axis
 * per key plus a spare. A prototype sentence lands on its key's axis, so
 * the prototypes always embed properly — these models break MID-SESSION,
 * on the player's lines, which is case D. */
function makeFake(space, protoKey, mode, opts) {
  opts = opts || {};
  var n = space.length + 1, calls = 0;
  function axis(k) { var v = new Array(n).fill(0); v[space.indexOf(k)] = 1; return v; }
  function mix(parts) {
    var v = new Array(n).fill(0), s = 0;
    parts.forEach(function (p) { v[p[0] === '*' ? n - 1 : space.indexOf(p[0])] += p[1]; });
    v.forEach(function (x) { s += x * x; });
    s = Math.sqrt(s);
    return v.map(function (x) { return x / s; });
  }
  var uniform = new Array(n).fill(1 / Math.sqrt(n));
  function vec(text) {
    if (protoKey[text] != null) return axis(protoKey[text]);
    if (mode === 'nan') return new Array(n).fill(NaN);
    if (mode === 'short') return new Array(n + 3).fill(1 / Math.sqrt(n + 3));
    if (mode === 'wrong') return axis(opts.wrong);
    if (mode === 'score') {                          // a chosen score on one key
      var hit = (opts.table || []).filter(function (t) { return t.re.test(text); })[0];
      return hit ? mix(hit.parts) : uniform;
    }
    if (mode === 'agree' && opts.oracle && opts.oracle[text] && space.indexOf(opts.oracle[text]) >= 0) return axis(opts.oracle[text]);
    return uniform;
  }
  var f = function (texts) {
    calls++;
    var allProto = texts.every(function (t) { return protoKey[t] != null; });
    if (!allProto && mode === 'throw') throw new Error('the model fell over');
    if (!allProto && mode === 'reject') return Promise.reject(new Error('the model rejected'));
    if (!allProto && mode === 'hang') return new Promise(function () {});
    var out = texts.map(vec);
    if (opts.delay && !allProto) {
      return new Promise(function (res) { Reader.configure().setTimeout(function () { res(out); }, opts.delay); });
    }
    return Promise.resolve(out);
  };
  f.calls = function () { return calls; };
  return f;
}
var R_SPACE = Object.keys(Radio.PROTOTYPES), R_PROTO = {};
R_SPACE.forEach(function (k) { Radio.PROTOTYPES[k].forEach(function (t) { R_PROTO[t] = k; }); });
var M_SPACE = [], M_PROTO = {};
Object.keys(M.PROTOTYPES).forEach(function (slot) {
  Object.keys(M.PROTOTYPES[slot]).forEach(function (val) {
    M_SPACE.push(slot + '|' + val);
    M.PROTOTYPES[slot][val].forEach(function (t) { M_PROTO[t] = slot + '|' + val; });
  });
});
function radioFake(mode, opts) { return makeFake(R_SPACE, R_PROTO, mode, opts); }
function msgFake(mode, opts) { return makeFake(M_SPACE, M_PROTO, mode, opts); }
async function installRadio(f, name) {
  var protos = await Radio.preparePrototypes(f);
  Radio.useEmbedder(f, protos, name || 'fake-model');
  return protos;
}
async function installMsg(f, name) {
  var protos = await M.preparePrototypes(f);
  M.useEmbedder(f, protos, name || 'fake-model');
  return protos;
}

/* The phrase sets' context, as radioread.test.js gives it. */
var CTX = { places: [{ id: 'p1', name: 'Ivy Deep' }, { id: 'p2', name: 'Harrow Station' }],
            people: [{ key: 'a', name: 'Sabine Veyne', family: 'Veyne' }, { key: 'b', name: 'Tariq Dusk', family: 'Dusk' }] };
function ctx(kind) { return { kind: kind, places: CTX.places, people: CTX.people }; }
function right(it, r) {
  return r.intent === it.intent &&
    (!it.commodity || (r.slots.commodity && r.slots.commodity.id === it.commodity)) &&
    (!it.place || (r.slots.place && r.slots.place.name === it.place)) &&
    (!it.person || (r.slots.person && r.slots.person.name === it.person));
}
function sameSlots(a, b) { return JSON.stringify(a.slots) === JSON.stringify(b.slots); }
var ORACLE = {};
radioItems.forEach(function (it) { ORACLE[it.text] = it.intent; });

(async function () {
  /* =======================================================================
   * THE RADIO'S HELD-OUT SET, SIX WAYS
   * ======================================================================= */
  section('--- the radio phrase set, six ways (rules 1, 2, 3, 4, 7, 8) ---');
  var MODES = ['matcher', 'agree', 'throw', 'hang', 'nan', 'short', 'wrong'];
  var radioScore = {};
  for (var mi = 0; mi < MODES.length; mi++) {
    var mode = MODES[mi];
    fresh();
    var f = null;
    if (mode !== 'matcher') {
      f = radioFake(mode, { oracle: ORACLE, wrong: 'threaten' });
      await installRadio(f, 'fake-' + mode);
    }
    var answered = 0, shownAtOnce = 0, settled = 0, slotsKept = 0, anchoredKept = 0, anchoredN = 0,
        deniedRespected = 0, deniedN = 0, ok = 0, weightyByModel = 0, weightyAsked = 0, maxPending = 0;
    for (var i = 0; i < radioItems.length; i++) {
      var it = radioItems[i], c = ctx(it.kind), lex = Radio.read(it.text, c), h = {};
      var d = Radio.draft(h, it.text, c);
      /* Rule 1 and 7: a read is on the draft the moment it is made. */
      if (d && typeof d.read.readAs === 'string' && d.read.readAs.length > 3) answered++;
      if (d && d.read.intent === lex.intent && d.read.readAs === lex.readAs) shownAtOnce++;
      await settle();
      advance(Reader.WINDOW_MS);
      await settle();
      if (!d.pending) settled++;
      /* A hanging model times out — a strike — after the window has
       * long closed; the read on screen is not touched by it. */
      advance(Reader.TIMEOUT_MS);
      await settle();
      var r = d.read;
      if (sameSlots(r, lex)) slotsKept++;                              // rule 2
      if (lex.intent !== 'unknown') {                                   // rule 4
        anchoredN++;
        if (r.intent === lex.intent && r.readAs === lex.readAs) anchoredKept++;
      }
      if (lex.denied) {                                                 // rule 3
        deniedN++;
        if (!lex.denied[r.intent]) deniedRespected++;
      }
      if (Reader.needsConfirm(r)) {                                     // rule 6
        weightyByModel++;
        var w = Radio.WEIGHTY[r.intent];
        if (w) weightyAsked++;
      }
      if (right(it, r)) ok++;
    }
    radioScore[mode] = ok;
    var N = radioItems.length;
    console.log('       ' + mode + ': ' + ok + '/' + N + ' read right' + (f ? ', model asked ' + f.calls() + ' times' : ''));
    check(mode + ': every line is answered with a read-as in words', answered === N, answered + '/' + N);
    check(mode + ': and the first read shown is the matcher\'s, at once', shownAtOnce === N, shownAtOnce + '/' + N);
    check(mode + ': and nothing is still "reading" once the 250 ms window has passed', settled === N, settled + '/' + N);
    check(mode + ': the slots are always the matcher\'s (rule 2)', slotsKept === N, slotsKept + '/' + N);
    check(mode + ': where an anchor matched, its read stands (rule 4)', anchoredKept === anchoredN, anchoredKept + '/' + anchoredN);
    if (deniedN) check(mode + ': a denied intent is never the read (rule 3)', deniedRespected === deniedN, deniedRespected + '/' + deniedN);
    if (mode === 'throw' || mode === 'hang' || mode === 'nan' || mode === 'short') {
      check(mode + ': the model was asked twice, then never again (rule 8)', f.calls() === 1 + 2, 'calls ' + f.calls());
      check(mode + ': and the reader is the phrase matcher, and the footer says why', Radio.readerName() === 'phrase matcher' &&
            Radio.readerLine() === 'reading by phrase: the model stopped answering', Radio.readerLine());
      check(mode + ': a broken model reads exactly as the matcher alone', ok === radioScore.matcher, ok + ' vs ' + radioScore.matcher);
    }
    if (mode === 'agree') {
      check('agree: a model that knows better than the matcher adds to it, never subtracts', ok >= radioScore.matcher, ok + ' vs ' + radioScore.matcher);
      check('agree: and the model is still reading at the end', Radio.readerName() === 'fake-agree');
    }
    if (mode === 'wrong') {
      check('wrong: a confidently wrong model can only touch what the matcher could not read', anchoredKept === anchoredN);
      check('wrong: every threat it reached alone is a weighty read that asks twice (rule 6)', weightyByModel > 0 && weightyByModel === weightyAsked,
            weightyByModel + ' / ' + weightyAsked);
    }
  }

  /* =======================================================================
   * MESSAGES' HELD-OUT SET, SIX WAYS
   * ======================================================================= */
  section('--- the distress-call phrase set, six ways ---');
  var stars = K.busyStars('kawartha', 2);
  var MMODES = ['matcher', 'agree', 'throw', 'hang', 'nan', 'short', 'wrong'];
  var lexOf = {};
  msgItems.forEach(function (it) { lexOf[it.text] = M.read(it.text); });
  for (var mj = 0; mj < MMODES.length; mj++) {
    var mm = MMODES[mj];
    fresh();
    var G = K.makeG('kawartha', stars[0]);
    var mf = null;
    if (mm !== 'matcher') { mf = msgFake(mm, { wrong: 'cargo|humanitarian' }); await installMsg(mf, 'fake-' + mm); }
    var mAnswered = 0, mAtOnce = 0, mSettled = 0, mKept = 0, mKeptN = 0, mWords = 0, mWordsN = 0,
        mLies = 0, mAsked = 0, mNeg = 0, mNegN = 0;
    for (var k = 0; k < msgItems.length; k++) {
      var txt = msgItems[k].text, lx = lexOf[txt];
      var md = M.draft(G, G.sys, G.t, 'distress', txt, null);
      if (md && md.check && typeof M.describeClaims(md.claims) === 'string') mAnswered++;
      if (JSON.stringify(md.claims) === JSON.stringify(lx)) mAtOnce++;
      await settle(); advance(Reader.WINDOW_MS); await settle();
      if (!md.pending) mSettled++;
      advance(Reader.TIMEOUT_MS); await settle();
      ['cargo', 'situation', 'threat'].forEach(function (slot) {
        if (lx[slot]) {                                                 // rule 4
          mKeptN++;
          if (md.claims[slot] && md.claims[slot].value === lx[slot].value && md.claims[slot].neg === lx[slot].neg) mKept++;
          if (lx[slot].neg) { mNegN++; if (md.claims[slot] && md.claims[slot].neg) mNeg++; }   // rule 3
        } else if (md.claims[slot]) {                                   // rule 2
          mWordsN++;
          if (md.claims[slot].label === M.WORDS[slot][md.claims[slot].value]) mWords++;
        }
      });
      var modelLie = md.check.lies.some(function (l) { return l.slot !== 'distress' && md.claims[l.slot] && md.claims[l.slot].by === 'model'; });
      if (modelLie) { mLies++; if (md.confirm && M.sendRefusal(md)) mAsked++; }
    }
    var MN = msgItems.length;
    check('messages ' + mm + ': every call is answered with a read-as', mAnswered === MN, mAnswered + '/' + MN);
    check('messages ' + mm + ': the first read shown is the matcher\'s, at once', mAtOnce === MN, mAtOnce + '/' + MN);
    check('messages ' + mm + ': nothing is still reading after 250 ms', mSettled === MN, mSettled + '/' + MN);
    check('messages ' + mm + ': every slot the matcher read stands (rule 4)', mKept === mKeptN, mKept + '/' + mKeptN);
    check('messages ' + mm + ': every denial the matcher saw stays a denial (rule 3)', mNeg === mNegN, mNeg + '/' + mNegN);
    check('messages ' + mm + ': a slot the model filled names no goods of its own, only the claim\'s plain words (rule 2)', mWords === mWordsN, mWords + '/' + mWordsN);
    if (mm === 'throw' || mm === 'hang' || mm === 'nan' || mm === 'short') {
      check('messages ' + mm + ': two failures and the model is never asked again (rule 8)', mf.calls() === 1 + 2, 'calls ' + mf.calls());
      check('messages ' + mm + ': and the comms page can say why', M.readerName() === 'phrase matcher' &&
            M.readerLine() === 'reading by phrase: the model stopped answering', M.readerLine());
    }
    if (mm === 'wrong') {
      check('messages wrong: a lie the model alone read in a distress call asks for a second yes (rule 6)', mLies > 0 && mAsked === mLies, mAsked + '/' + mLies);
    }
  }

  /* =======================================================================
   * RULE BY RULE, THROUGH THE WINDOW
   * ======================================================================= */
  function captainG() {
    var GG = K.makeG('kawartha', stars[0]);
    var tr = K.trader(GG, 0), key = Cap.keyOf(GG, GG.sys, tr);
    for (var q = 0; q < 3; q++) Cap.record(GG, GG.sys, tr, 'traded', GG.t + q);
    Radio.update(GG, GG.sys, GG.t, { now: 0 });
    return { G: GG, key: key };
  }
  function openRow(GG, test) { K.selectRow(GG, 'calls', test); return Radio.act(GG); }
  function enter(GG) { Radio.key(GG, 'Enter'); }

  section('--- rule 1: nothing counts until it has been shown ---');
  fresh();
  var slow = radioFake('agree', { oracle: { 'glorp me, relay': 'news' }, delay: 100 });
  await installRadio(slow, 'slow-model');
  var G1 = K.makeG('kawartha', stars[0]);
  Radio.open(G1); openRow(G1, function (r) { return r.kind === 'relay'; });
  K.type(G1, 'glorp me, relay'); enter(G1);
  var v1 = Radio.view(G1).call;
  check('the matcher\'s read is shown the moment Enter is pressed', v1.readAs === 'not understood' && v1.pending === true, v1.readAs);
  var n1 = v1.lines.length;
  enter(G1);                                     // send before the model answers
  v1 = Radio.view(G1).call;
  check('sent while the model was still reading, it goes as it was SHOWN', v1.lines[n1].who === 'you' && v1.lines[n1].read.intent === 'unknown' &&
        v1.lines[n1].read.by === 'phrase matcher', JSON.stringify(v1.lines[n1].read));
  advance(150); await settle();
  v1 = Radio.view(G1).call;
  check('and the model\'s late answer changes nothing after the send (rule 7)', v1.lines[n1].read.intent === 'unknown' && v1.readAs === null);

  section('--- rule 7: never wait for the model; 250 ms and no more ---');
  K.type(G1, 'glorp me, relay'); enter(G1);
  advance(100); await settle();
  v1 = Radio.view(G1).call;
  check('an answer inside the window refines what is shown before the send', v1.readAs === 'asking the news' && v1.pending === false, v1.readAs);
  Radio.key(G1, 'Escape'); Radio.key(G1, 'Escape');
  fresh();
  var late = radioFake('agree', { oracle: { 'glorp me, relay': 'news' }, delay: 400 });
  await installRadio(late, 'late-model');
  Radio.open(G1); openRow(G1, function (r) { return r.kind === 'relay'; });
  K.type(G1, 'glorp me, relay'); enter(G1);
  advance(Reader.WINDOW_MS); await settle();
  v1 = Radio.view(G1).call;
  check('past 250 ms the matcher\'s read stands and is no longer "reading"', v1.readAs === 'not understood' && v1.pending === false, v1.readAs + ' ' + v1.pending);
  advance(200); await settle();
  v1 = Radio.view(G1).call;
  check('and an answer at 400 ms is dropped: what was shown is still shown', v1.readAs === 'not understood');
  check('a late answer is too late, not a failure: the model is still reading', Radio.readerName() === 'late-model');

  section('--- rule 8: two strikes and the model is out for the session ---');
  fresh();
  global.__reader = { stage: 'ready', ms: 0, error: null };
  var hang = radioFake('hang');
  await installRadio(hang, 'hanging-model');
  var G8 = K.makeG('kawartha', stars[0]);
  Radio.open(G8);
  check('while it answers, the footer names the model (rule 9)', Radio.view(G8).reader === 'reader: hanging-model', Radio.view(G8).reader);
  openRow(G8, function (r) { return r.kind === 'relay'; });
  K.type(G8, 'zorp one'); enter(G8);
  advance(Reader.TIMEOUT_MS); await settle();
  check('one failure is not the end of it', Radio.readerName() === 'hanging-model');
  Radio.key(G8, 'Escape'); K.type(G8, ' two'); enter(G8);
  advance(Reader.TIMEOUT_MS); await settle();
  var v8 = Radio.view(G8);
  check('two failures switch it off', Radio.readerName() === 'phrase matcher');
  check('and the footer says so in one plain line', v8.reader === 'reading by phrase: the model stopped answering', v8.reader);
  check('and window.__reader records the stage and the error', /^off/.test(global.__reader.stage) && /timeout/.test(global.__reader.error),
        global.__reader.stage + ' / ' + global.__reader.error);
  var asked = hang.calls();
  Radio.key(G8, 'Escape'); K.type(G8, ' three'); enter(G8);
  v8 = Radio.view(G8).call;
  check('a third message is read by the matcher, at once, without asking the model', hang.calls() === asked && v8.pending === false &&
        v8.readAs === 'not understood', hang.calls() + ' ' + v8.pending);
  /* Both readers share one model: embedder.js hands Messages and the radio
   * the same function, so a model that broke on the radio is not asked by
   * the distress band either. */
  var protosM = await M.preparePrototypes(msgFake('agree'));
  M.useEmbedder(hang, protosM, 'hanging-model');
  check('the same model, installed in Messages, is already off there too', M.readerName() === 'phrase matcher' &&
        M.readerLine() === 'reading by phrase: the model stopped answering', M.readerLine());

  section('--- rule 9: say which reader is reading ---');
  fresh();
  check('no model and nothing loading: it says so', Radio.readerLine() === 'reading by phrase: no model loaded', Radio.readerLine());
  global.__reader = { stage: 'loading model', ms: 900, error: null };
  check('the first seconds after launch: still loading', Radio.readerLine() === 'reading by phrase: the model is still loading', Radio.readerLine());
  check('and Messages gives the comms page the same line', M.readerLine() === Radio.readerLine());
  global.__reader = { stage: 'failed at importing runtime', ms: 30, error: 'x' };
  check('a model that never loaded says where it stopped', Radio.readerLine() === 'reading by phrase: the model did not load (importing runtime)', Radio.readerLine());
  delete global.__reader;
  var G9 = K.makeG('kawartha', stars[0]);
  check('the window\'s view always carries the footer', typeof Radio.view(G9).reader === 'string' && typeof Radio.view(null).reader === 'string');

  section('--- rule 5: unsure is said, not guessed ---');
  fresh();
  var tie = radioFake('score', { table: [
    { re: /zorp/, parts: [['news', 1], ['war', 1]] },                 // a dead heat
    { re: /blat/, parts: [['news', 0.47], ['*', 0.883]] },            // non-weighty, just over tau
    { re: /krall/, parts: [['order.recall', 0.47], ['*', 0.883]] },   // weighty, under tau + 0.06
    { re: /frump/, parts: [['news', 0.38], ['*', 0.925]] }            // under tau, near
  ] });
  var tieProtos = await installRadio(tie, 'tie-model');
  var r5 = await Radio.embedRead('zorp', Reader.guard(tie).embed, tieProtos, ctx('relay'));
  check('two intents in a dead heat is "not understood", with both offered', r5.intent === 'unknown' && r5.alts && r5.alts.length === 2 &&
        r5.alts.indexOf('news') >= 0 && r5.alts.indexOf('war') >= 0, JSON.stringify(r5.alts));
  var rNear = await Radio.embedRead('frump', Reader.guard(tie).embed, tieProtos, ctx('relay'));
  check('under the threshold but near: offered, not acted on', rNear.intent === 'unknown' && rNear.alts && rNear.alts[0] === 'news', JSON.stringify(rNear.alts));
  var rFar = await Radio.embedRead('qwfp', Reader.guard(tie).embed, tieProtos, ctx('relay'));
  check('near nothing at all: "not understood" with nothing offered', rFar.intent === 'unknown' && !rFar.alts, JSON.stringify(rFar.alts));
  var G5 = K.makeG('kawartha', stars[0]);
  Radio.open(G5); openRow(G5, function (r) { return r.kind === 'relay'; });
  K.type(G5, 'zorp'); enter(G5); await settle(); advance(1); await settle();
  var v5 = Radio.view(G5).call;
  check('the console says "did not follow" and offers the two readings', v5.unsure && v5.unsure.say === 'did not follow' &&
        v5.unsure.choices.length === 2 && v5.unsure.choices.every(function (c) { return !c.sel; }), JSON.stringify(v5.unsure));
  check('the keys line says how to pick one', /pick a reading/.test(v5.keys), v5.keys);
  check('and the game has picked neither', v5.readAs === 'not understood');
  Radio.key(G5, 'ArrowDown');
  v5 = Radio.view(G5).call;
  check('Down highlights the first reading', v5.unsure.choices[0].sel === true);
  var picked = v5.unsure.choices[0].label;
  enter(G5);
  v5 = Radio.view(G5).call;
  check('Enter takes it as the read — the player\'s choice, said back', v5.readAs === picked && !v5.unsure, v5.readAs);
  var n5 = v5.lines.length;
  enter(G5);
  v5 = Radio.view(G5).call;
  check('and Enter again sends it, stored as the player\'s choice', v5.lines[n5].read.chosen === true && v5.lines[n5].readAs === picked);
  /* The matcher alone, with words it half knows. */
  fresh();
  var half = Radio.read('I could kill for a drink', ctx('captain'));
  check('with no model, a line that half-matches offers what it half-matched', half.intent === 'unknown' && half.alts && half.alts[0] === 'threaten',
        half.intent + ' ' + JSON.stringify(half.alts));
  var none = Radio.read('qwfp zxcv', ctx('captain'));
  check('and a line of no known words offers nothing (rule 11: it is rule 5\'s "did not follow")', none.intent === 'unknown' && !none.alts);
  var denied = Radio.read('I am not going to kill you', ctx('captain'));
  check('a denied intent is never offered back as a reading', !(denied.alts || []).some(function (a) { return a === 'threaten'; }), JSON.stringify(denied.alts));
  /* Messages: the same data on its draft. */
  var G5m = K.makeG('kawartha', stars[0]);
  var dm = M.draft(G5m, G5m.sys, G5m.t, 'distress', 'our drive is acting up a bit', null);
  check('Messages, matcher alone: a half-read call offers its nearest claims', dm.unsure && dm.unsure.say === 'did not follow' &&
        dm.unsure.choices.length >= 1 && dm.unsure.choices[0].slot === 'situation' && dm.unsure.choices[0].value === 'drive', JSON.stringify(dm.unsure));
  var ch = M.choose(G5m, dm, 0);
  check('and Messages.choose takes it as the claim, the player\'s own', ch.ok && dm.claims.situation.value === 'drive' && dm.claims.situation.by === 'your choice' && !dm.unsure);
  check('a choice the player made asks no second confirmation', !dm.confirm);
  var mtie = msgFake('score', { table: [{ re: /zorp/, parts: [['situation|drive', 1], ['situation|breach', 1]] }] });
  await installMsg(mtie, 'tie-model');
  var dt = M.draft(G5m, G5m.sys, G5m.t, 'distress', 'zorp', null);
  await settle(); advance(1); await settle();
  check('Messages with a model: a dead heat between two claims is offered, not guessed', dt.unsure && dt.unsure.choices.length === 2 &&
        !dt.claims.situation, JSON.stringify(dt.unsure) + ' ' + JSON.stringify(dt.claims.situation));

  section('--- rule 6: weighty intents need more ---');
  var rB = await Radio.embedRead('blat', Reader.guard(tie).embed, tieProtos, ctx('ship'));
  var rK = await Radio.embedRead('krall', Reader.guard(tie).embed, tieProtos, ctx('ship'));
  check('the same score that reads a question as news...', rB.intent === 'news', rB.intent);
  check('...is not enough to read an order to stand a ship down', rK.intent === 'unknown' && rK.alts && rK.alts[0] === 'order.recall', rK.intent + ' ' + JSON.stringify(rK.alts));
  fresh();
  var wrong = radioFake('wrong', { wrong: 'order.recall' });
  await installRadio(wrong, 'wrong-model');
  var G6 = K.makeG('kawartha', stars[0]);
  K.parkedShip(G6, 'Ninepin', 0);
  Radio.open(G6); openRow(G6, function (r) { return r.kind === 'ship' && /Ninepin/.test(r.name); });
  K.type(G6, 'zorp the lot'); enter(G6); await settle(); advance(1); await settle();
  var v6 = Radio.view(G6).call;
  check('the model alone reads an order to stand her down', v6.readAs === 'an order: stand down and come home', v6.readAs);
  var n6 = v6.lines.length;
  enter(G6);
  v6 = Radio.view(G6);
  check('Enter does not send it: it asks, in capitals', v6.call.lines.length === n6 &&
        v6.note === 'Read as an ORDER to stand her down. Send it as an order to stand her down?' && v6.call.confirm && v6.call.confirm.asked, v6.note);
  check('and the keys say what Enter now means', /yes, send it/.test(v6.keys), v6.keys);
  check('Radio.send refuses it unconfirmed, in words', Radio.send(G6).ok === false && /ORDER/.test(Radio.send(G6).why));
  enter(G6);
  v6 = Radio.view(G6).call;
  check('the second Enter sends it, marked confirmed', v6.lines.length > n6 && v6.lines[n6].read.confirmed === true && v6.lines[n6].read.by === 'wrong-model',
        JSON.stringify(v6.lines[n6] && v6.lines[n6].read));
  Radio.hangUp(G6);
  /* An anchor phrase carries its own weight: no second question. */
  openRow(G6, function (r) { return r.kind === 'ship' && /Ninepin/.test(r.name); });
  K.type(G6, 'stand down'); enter(G6); await settle(); advance(1); await settle();
  var n6b = Radio.view(G6).call.lines.length;
  enter(G6);
  check('the same order in the exact words is sent on one Enter', Radio.view(G6).call.lines.length > n6b);
  /* Messages: a distress call carrying a lie the model alone read. */
  fresh();
  var mw = msgFake('wrong', { wrong: 'cargo|humanitarian' });
  await installMsg(mw, 'wrong-model');
  var G6m = K.makeG('kawartha', stars[0]);
  var said6 = [], hooks6 = { say: function (m) { said6.push(m); } };
  var d6 = M.draft(G6m, G6m.sys, G6m.t, 'distress', 'zorp aboard, drive about to explode', null);
  await settle(); advance(1); await settle();
  check('Messages: a lie that rests on the model\'s reading asks a second time', d6.claims.cargo && d6.claims.cargo.by === 'model' && /^Read as a LIE/.test(d6.confirm || ''),
        d6.confirm);
  var b6 = M.sendDistress(G6m, G6m.sys, G6m.t, d6, hooks6);
  check('and is not sent until confirmed — refused in words', b6.ok === false && /Not sent/.test(b6.why) && said6.some(function (s) { return /Not sent/.test(s); }), b6.why);
  M.confirm(d6);
  b6 = M.sendDistress(G6m, G6m.sys, G6m.t, d6, hooks6);
  check('confirmed, it goes, and the broadcast says it was confirmed', b6 && b6.id && b6.confirmed === true && b6.reader === 'wrong-model');
  var d6b = M.draft(G6m, G6m.sys, G6m.t, 'distress', 'Refugees aboard, drive about to explode', null);
  await settle(); advance(1); await settle();
  check('a lie in the player\'s exact words is their own: nothing more is asked', !d6b.confirm);
  /* Found in review, 2026-12-21: the question was asked once, at the
   * draft, of the ship as it was then. The model reads "zorp aboard" as
   * people in the hold, TRUE with passengers aboard, so nothing is asked;
   * the passengers are gone before Send, and the lie went out on the
   * model's word alone, never confirmed. It is asked again at the send. */
  var said6c = [], G6c = K.makeG('kawartha', stars[0]);
  G6c.ship.passengers = 3;
  var d6c = M.draft(G6c, G6c.sys, G6c.t, 'distress', 'zorp aboard, drive about to explode', null);
  await settle(); advance(1); await settle();
  check('(the model read people aboard, true while they are, so nothing was asked)',
        d6c.claims.cargo && d6c.claims.cargo.by === 'model' && !d6c.confirm, JSON.stringify(d6c.claims.cargo) + ' ' + d6c.confirm);
  G6c.ship.passengers = 0;
  var b6c = M.sendDistress(G6c, G6c.sys, G6c.t, d6c, { say: function (m) { said6c.push(m); } });
  check('the truth moving under the draft makes it a model-read lie, and it is not sent unconfirmed',
        b6c && b6c.ok === false && /Not sent\. Read as a LIE: cargo/.test(b6c.why) && !(G6c.broadcasts || []).length, b6c && (b6c.why || b6c.id));
  M.confirm(d6c);
  b6c = M.sendDistress(G6c, G6c.sys, G6c.t, d6c, null);
  check('confirmed then, it goes', b6c && b6c.id && b6c.confirmed === true);
  /* And the other way: confirmed as a lie, then made true, then a lie
   * again — the yes holds for the question it answered, and no other. */
  var G6e = K.makeG('kawartha', stars[0]);
  var d6e = M.draft(G6e, G6e.sys, G6e.t, 'distress', 'zorp aboard, drive about to explode', null);
  await settle(); advance(1); await settle();
  M.confirm(d6e);
  var ask6e = d6e.confirm;
  G6e.ship.passengers = 2;
  check('a lie made true before Send no longer holds the call back on that question',
        M.sendRefusal(d6e, G6e, G6e.sys, G6e.t) === null && d6e.confirm === null, d6e.confirm);
  G6e.ship.passengers = 0;
  check('made the same lie again, the yes given to that same question still stands',
        M.sendRefusal(d6e, G6e, G6e.sys, G6e.t) === null && d6e.confirm === ask6e && d6e.confirmed);
  /* A yes recorded against some other question (as a draft whose lies
   * changed would carry) does not cover the one standing now. */
  d6e.confirmedAsk = 'Read as a LIE: something else. Send it anyway?';
  d6e.confirm = null; d6e.confirmed = false;
  check('a yes to a different question does not cover this one',
        /^Not sent/.test(M.sendRefusal(d6e, G6e, G6e.sys, G6e.t) || '') && !d6e.confirmed);

  section('--- rule 10: the record keeps the read, not the text ---');
  fresh();
  var agree10 = radioFake('agree', { oracle: { 'glorp, what of it': 'news' } });
  await installRadio(agree10, 'fake-model');
  var cg = captainG(), G10 = cg.G;
  var holder = {}, d10 = Radio.draft(holder, 'glorp, what of it', { kind: 'letter', people: [], places: [] });
  await settle(); advance(1); await settle();
  check('(the model read the letter as asking the news)', d10.read.intent === 'news' && d10.read.by === 'fake-model', d10.read.intent);
  var target = Radio.lookupReg(G10, G10.callsigns[cg.key].reg);
  var sm = Radio.sendMessage(G10, target, d10.said, d10.read, G10.t);
  check('the outbox keeps the read beside the letter', G10.ftl.outbox[0].read && G10.ftl.outbox[0].read.intent === 'news' &&
        G10.ftl.outbox[0].read.by === 'fake-model' && sm.read.intent === 'news');
  check('and so does the radio\'s log of what was said', Radio.said(G10).some(function (x) { return x.read && x.read.intent === 'news'; }));
  var body0 = G10.ftl.outbox[0].letter.body.join(' | ');
  var wire = JSON.parse(JSON.stringify(Save.snapshot(G10)));
  check('the stored read is in the save payload', wire.ftl.outbox[0].read.intent === 'news' && wire.ftl.said.length >= 1);
  var G10a = K.makeG('kawartha', stars[0]);
  Save.restore(G10a, JSON.parse(JSON.stringify(wire)), {});
  check('and comes back on load, as it was', JSON.stringify(G10a.ftl.outbox[0].read) === JSON.stringify(G10.ftl.outbox[0].read));
  Radio.useEmbedder(null);                          // a browser without the model
  var due = G10a.ftl.outbox[0].due;
  G10a.t = due + 1; Radio.update(G10a, G10a.sys, G10a.t, { now: 0 });
  var gotA = Radio.inbox(G10a).filter(function (L) { return L.kind === 'reply'; })[0];
  await installRadio(agree10, 'fake-model');       // and the Crawler, with it
  var G10b = K.makeG('kawartha', stars[0]);
  Save.restore(G10b, JSON.parse(JSON.stringify(wire)), {});
  G10b.t = due + 1; Radio.update(G10b, G10b.sys, G10b.t, { now: 0 });
  var gotB = Radio.inbox(G10b).filter(function (L) { return L.kind === 'reply'; })[0];
  check('the answer that arrives without the model is the one composed when it was sent', gotA && gotA.body.join(' | ') === body0,
        gotA && gotA.body.join(' | '));
  check('and the same as the one that arrives with it', gotB && gotA && gotB.body.join(' | ') === gotA.body.join(' | '));
  var asUnknown = Radio.sendMessage(G10, target, d10.said, Radio.read(d10.said, { kind: 'letter' }), G10.t);
  var bodyU = G10.ftl.outbox[G10.ftl.outbox.length - 1].letter.body.join(' | ');
  check('(the stored read decided the answer: the same words read as "not understood" are answered differently)', asUnknown.ok && bodyU !== body0, bodyU);
  /* Messages: a distress call's lie is found on arrival from the stored
   * claims, whatever reader is loaded and whatever the text now says. */
  fresh();
  var mw10 = msgFake('wrong', { wrong: 'cargo|humanitarian' });
  await installMsg(mw10, 'wrong-model');
  var G10m = K.makeG('kawartha', stars[0]);
  var d10m = M.draft(G10m, G10m.sys, G10m.t, 'distress', 'zorp aboard, drive about to explode, please', null);
  await settle(); advance(1); await settle();
  M.confirm(d10m);
  var b10 = M.sendDistress(G10m, G10m.sys, G10m.t, d10m, null);
  check('the broadcast stores what it was read as, by whom, and its lies', b10.readAs === M.describeClaims(d10m.claims) &&
        b10.reader === 'wrong-model' && b10.claims.cargo.by === 'model' && b10.lies.length >= 2, JSON.stringify(b10.lies));
  var wireM = JSON.parse(JSON.stringify(Save.snapshot(G10m)));
  check('and the save carries it', wireM.broadcasts.length === 1 && wireM.broadcasts[0].readAs === b10.readAs && wireM.broadcasts[0].claims.cargo.value === 'humanitarian');
  function arrival(withModel, scramble) {
    var GG = K.makeG('kawartha', stars[0]);
    Save.restore(GG, JSON.parse(JSON.stringify(wireM)), {});
    if (!withModel) M.useEmbedder(null, null, null);
    if (scramble) GG.broadcasts[0].text = 'qwfp zxcv';
    var b = GG.broadcasts[0];
    var last = b.responders.length ? Math.max.apply(null, b.responders.map(function (r) { return r.etaAt; })) : GG.t;
    M.update(GG.sys, GG, last + 1, null);
    return b.responders.map(function (r) { var m = Cap.memory(GG, r.key); return r.key + ':' + r.foundLie + ':' + (m && m.tag); }).join(',');
  }
  var withIt = arrival(true, false);
  var without = arrival(false, true);
  console.log('       responders on arrival: ' + (withIt || '(none in this system)'));
  check('the consequences on arrival are the same with the model removed and the text scrambled', withIt === without, withIt + ' vs ' + without);

  section('--- rule 11: junk is refused in words ---');
  fresh();
  var G11 = K.makeG('kawartha', stars[0]);
  Radio.open(G11); openRow(G11, function (r) { return r.kind === 'relay'; });
  var credits11 = G11.ship.credits;
  var j1 = Radio.say(G11, '?!...');
  check('punctuation only is refused: "Nothing to send."', j1.ok === false && j1.why === 'Nothing to send.', j1.why);
  K.type(G11, '?? !!'); enter(G11);
  check('and at the keys, the note says the same and there is no draft', Radio.view(G11).note === 'Nothing to send.' && Radio.view(G11).call.readAs === null, Radio.view(G11).note);
  var wall = new Array(80).join('what is the news ') + 'end';
  var dw = Radio.draft({}, wall, ctx('relay'));
  check('a wall of text is cut at 400 characters', dw.said.length <= Reader.MAX_CHARS && dw.cut === true && dw.note === 'cut at 400 characters', dw.said.length);
  check('and still read', dw.read.intent === 'news');
  var dmw = M.draft(G11, G11.sys, G11.t, 'distress', wall, null);
  check('Messages cuts it the same way and says so', dmw.cut && dmw.text.length <= Reader.MAX_CHARS && dmw.note === 'cut at 400 characters');
  var dj = M.draft(G11, G11.sys, G11.t, 'message', '...', null);
  var saidJ = [];
  var sj = M.sendMessage(G11, G11.sys, G11.t, {}, dj, { say: function (m) { saidJ.push(m); } });
  check('Messages refuses an empty call in words and sends nothing', dj.refused === 'Nothing to send.' && sj.ok === false && saidJ[0] === 'Nothing to send.');
  check('(none of it cost a credit)', G11.ship.credits === credits11);
  /* Review, 2026-12-21: the junk test was [A-Za-z0-9], so a line in
   * another script was refused as "Nothing to send." The spec puts
   * another language under rule 5 — "did not follow" — not junk. */
  var ru = Radio.draft({}, 'привет, как дела', ctx('relay'));
  check('another script is not junk: it is read, and is "did not follow", not "Nothing to send."',
        ru && ru.read.intent === 'unknown', ru ? ru.read.intent : 'refused');
  check('but symbols alone still are', Reader.junk('¿¡… — ¶').ok === false);

  section('--- rule 12: the cost of a misread is capped ---');
  fresh();
  var G12 = K.makeG('kawartha', stars[0]);
  Radio.open(G12);
  var row12 = K.selectRow(G12, 'calls', function (r) { return r.kind === 'relay' && r.ready; });
  var c0 = G12.ship.credits;
  Radio.act(G12);
  var c1 = G12.ship.credits;
  check('a relay call charges its fee when it connects', c0 - c1 === row12.fee, (c0 - c1) + ' vs ' + row12.fee);
  K.type(G12, 'what the qwfp'); enter(G12);
  Radio.key(G12, 'Backspace'); Radio.key(G12, 'Backspace'); K.type(G12, 'xx'); enter(G12);
  Radio.key(G12, 'Escape'); enter(G12); enter(G12);
  check('reading and rewording a misread costs nothing', G12.ship.credits === c1);
  var s12 = Radio.say(G12, 'qwfp zxcv');
  check('sending a line the relay did not follow costs nothing', s12.ok && G12.ship.credits === c1);
  Radio.say(G12, 'what news');
  check('nor does an ordinary question on a connected call', G12.ship.credits === c1);
  Radio.say(G12, 'price of grain');
  check('a price asked is its own stated fee, on a send the player confirmed', c1 - G12.ship.credits === Radio.PRICE_FEE, c1 - G12.ship.credits);

  section('--- review, 2026-12-21: what the adversarial pass broke ---');
  /* RULE 11, multi-byte. The limit counts UTF-16 units, and a character
   * outside the basic plane straddling 400 with no space near was cut in
   * half, leaving a lone surrogate in the draft and in the save. */
  var astral = new Array(400).join('a') + '\ud83d\ude00 and the rest';
  var ja = Reader.junk(astral), lastA = ja.text.charCodeAt(ja.text.length - 1);
  check('a cut never leaves half a character', ja.cut && !(lastA >= 0xd800 && lastA <= 0xdbff) && ja.text.length <= Reader.MAX_CHARS,
        ja.text.length + ' ' + lastA.toString(16));
  var jb = Reader.junk(new Array(399).join('b') + '\ud83d\ude00' + new Array(20).join('c'));
  check('and a whole one that fits is kept', jb.text.slice(-2) === '\ud83d\ude00', jb.text.length);

  /* RULE 5: a choice made inside the model's window stands. The matcher's
   * "did not follow" rows are there at once; the model answering after a
   * pick used to replace it with its own reading. */
  fresh();
  var slowR = radioFake('agree', { oracle: { 'what happening': 'greet' }, delay: 100 });
  await installRadio(slowR, 'slow-model');
  var Gc = K.makeG('kawartha', stars[0]);
  Radio.open(Gc); openRow(Gc, function (r) { return r.kind === 'relay'; });
  K.type(Gc, 'what happening'); enter(Gc);
  check('(the matcher offers a reading while the model is still at it)', Radio.view(Gc).call.pending === true && Radio.choices(Gc).length > 0,
        JSON.stringify(Radio.choices(Gc)));
  Radio.key(Gc, 'ArrowDown'); enter(Gc);          // take the first offered reading
  var chosenAs = Radio.view(Gc).call.readAs;
  advance(100); await settle();
  var vc = Radio.view(Gc).call;
  check('Radio: the model\'s answer after a choice does not overwrite it', vc.readAs === chosenAs && vc.readAs === 'asking the news', vc.readAs);
  check('and the draft is not left "reading"', vc.pending === false);
  fresh();
  /* The wrong model, answering 100 ms late. */
  var slowM = (function (inner) {
    var f = function (texts) {
      var p = inner(texts);
      if (texts.every(function (t) { return M_PROTO[t] != null; })) return p;
      return p.then(function (v) { return new Promise(function (res) { Reader.configure().setTimeout(function () { res(v); }, 100); }); });
    };
    return f;
  })(msgFake('wrong', { wrong: 'cargo|contraband' }));
  await installMsg(slowM, 'slow-model');
  var Gm = K.makeG('kawartha', stars[0]);
  var dm = M.draft(Gm, Gm.sys, Gm.t, 'message', 'zorp the hold', null);
  await settle();                                 // the model is asked; its answer is 100 ms off
  check('(Messages: the matcher offers readings at once)', dm.pending === true && dm.unsure && dm.unsure.choices.length === 2);
  M.choose(Gm, dm, 0);
  var chosenM = JSON.stringify(dm.claims.cargo);
  advance(100); await settle();
  check('Messages: the model\'s answer after a choice does not overwrite it', JSON.stringify(dm.claims.cargo) === chosenM && dm.claims.cargo.by === 'your choice',
        JSON.stringify(dm.claims.cargo));
  check('and the draft is not left "reading"', dm.pending === false);

  /* RULE 6, in a hail. A scanning captain records a hail's lie, so a lie
   * that rests on the model's reading alone asks first, as a distress
   * call's does. */
  fresh();
  await installMsg(msgFake('wrong', { wrong: 'cargo|contraband' }), 'wrong-model');
  var Gh = K.makeG('kawartha', stars[0]);
  var dh = M.draft(Gh, Gh.sys, Gh.t, 'message', 'zorp the hold', null);
  await settle(); advance(1); await settle();
  check('Messages: a hail whose lie the model alone read asks a second time',
        dh.claims.cargo && dh.claims.cargo.by === 'model' && /^Read as a LIE: cargo/.test(dh.confirm || ''), dh.confirm);
  var saidH = [], sh = M.sendMessage(Gh, Gh.sys, Gh.t, {}, dh, { say: function (m) { saidH.push(m); } });
  check('and is not sent unconfirmed — refused in words', sh && sh.ok === false && /^Not sent/.test(sh.why) && /^Not sent/.test(saidH[0] || ''),
        sh && sh.why);
  var dh2 = M.draft(Gh, Gh.sys, Gh.t, 'message', 'Carrying narcotics', null);
  check('a lie in the player\'s own words asks nothing', dh2.claims.cargo && dh2.claims.cargo.by !== 'model' && !dh2.confirm,
        JSON.stringify(dh2.claims.cargo) + ' ' + dh2.confirm);

  /* RULE 6, where weight depends on the listener: to the Syndicate an
   * apology IS a payment (syndicateReply settles on it). */
  fresh();
  await installRadio(radioFake('wrong', { wrong: 'apologise' }), 'wrong-model');
  var Gs = K.makeG('kawartha', stars[0]);
  Gs.grudge = { v: K.Hunters.GRUDGE_AT + 1, since: Gs.t };
  Radio.update(Gs, Gs.sys, Gs.t, { now: 0 });
  Radio.open(Gs);
  var os = Radio.openCall(Gs, { kind: 'syndicate' });
  check('(a Syndicate line, with a grudge to square)', os.ok, os.why);
  var cs0 = Gs.ship.credits;
  K.type(Gs, 'zorp'); enter(Gs); await settle(); advance(1); await settle();
  var ns = Radio.view(Gs).call.lines.length;
  enter(Gs);
  var vs = Radio.view(Gs);
  check('an apology the model alone read on the Syndicate line asks first: it is a payment there',
        vs.call.lines.length === ns && Gs.ship.credits === cs0 && /PAYMENT/.test(vs.note || ''), vs.note);
  enter(Gs);
  check('and the second Enter pays', Gs.ship.credits < cs0 && !Gs.grudge, Gs.ship.credits + ' ' + cs0);
  var raC = Radio.read('sorry', { kind: 'captain', places: [], people: [] });
  var raS = Radio.read('sorry', { kind: 'syndicate', places: [], people: [] });
  check('an apology to anyone else stays light; to the Syndicate it is weighty',
        raC.intent === 'apologise' && raC.weighty === false && raS.intent === 'apologise' && raS.weighty === true,
        raC.intent + ' ' + raC.weighty + ' / ' + raS.weighty);

  section('--- the readers without reader.js at all ---');
  /* Messages and Radio look Reader up when they use it: with it gone they
   * read as they did before the rules (the matcher; an unguarded model). */
  var saved = global.Reader;
  delete global.Reader;
  Radio._reset(); M.useEmbedder(null, null, null);
  var G0 = K.makeG('kawartha', stars[0]);
  Radio.open(G0); openRow(G0, function (r) { return r.kind === 'relay'; });
  var s0 = Radio.say(G0, 'what news');
  check('the radio still reads and answers', s0.ok && s0.readAs === 'asking the news', s0.why);
  check('and names its reader', Radio.readerLine() === 'reading by phrase');
  var d0 = M.draft(G0, G0.sys, G0.t, 'distress', 'drive failure', null);
  check('Messages still reads', d0.claims.situation && d0.claims.situation.value === 'drive' && !d0.unsure);
  /* Rule 6 is not the guard's to give or take (review, 2026-12-21): a
   * model installed bare, with no reader.js, still asks before a weighty
   * read it reached alone goes out. */
  var bare = radioFake('wrong', { wrong: 'order.recall' });
  Radio.useEmbedder(bare, await Radio.preparePrototypes(bare), 'bare-model');
  var Gb = K.makeG('kawartha', stars[0]);
  K.parkedShip(Gb, 'Ninepin', 0);
  Radio.open(Gb); openRow(Gb, function (r) { return r.kind === 'ship' && /Ninepin/.test(r.name); });
  K.type(Gb, 'zorp the lot'); enter(Gb); await settle(); await settle();
  var nb = Radio.view(Gb).call.lines.length;
  enter(Gb);
  check('a weighty read by a bare model still asks before it is sent', Radio.view(Gb).call.lines.length === nb &&
        /ORDER/.test(Radio.view(Gb).note || ''), Radio.view(Gb).note + ' ' + Radio.view(Gb).call.readAs);
  global.Reader = saved;

  K.done();
})().catch(function (e) { console.log('  FAIL threw: ' + (e && e.stack || e)); process.exit(1); });
