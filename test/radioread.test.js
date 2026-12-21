/* radioread.test.js — the FTL radio's reader: text in, a meaning out.
 *
 *     node test/radioread.test.js
 *
 * Astra, 2026-12-19: "This should integrate a basic language model to
 * allow the FTL radio to let you stay in contact." The reader is ONE
 * function, Radio.read, and the game is whole on the phrase matcher alone;
 * the embedding model, when it has loaded, refines a line the matcher
 * could not place. Pinned here:
 *
 *  - HELD-OUT ACCURACY. test/radio-phrases.json holds 108 phrasings
 *    written as a player would type them. The even-indexed half was
 *    looked at while the anchor lists were tuned; the odd half never was,
 *    and its score is the number printed and pinned. Do not "fix" a miss
 *    in the odd half by adding its words to an anchor list — that turns
 *    the measurement into recall. Add a new phrasing to the even half.
 *  - the slots: which good, which port, which person;
 *  - an order is only an order on a call to your own ship;
 *  - "not" turns a line round rather than being ignored;
 *  - the model path, with a FAKE embedder (the real model could not be
 *    fetched in the workspace this was written in — huggingface.co is not
 *    reachable there — so what the real model scores on these prototypes
 *    is UNMEASURED and says so in radio.js): the matcher answers at once,
 *    the model's answer replaces it, a late answer for an abandoned line
 *    is dropped, and a model that is not sure leaves "not understood";
 *  - the writer seam is there, unused, and cannot break a reply.
 */
'use strict';
var K = require('./radiokit.js');
var Radio = K.Radio, check = K.check, section = K.section;
var items = require('./radio-phrases.json').items;

var CTX = { places: [{ id: 'p1', name: 'Ivy Deep' }, { id: 'p2', name: 'Harrow Station' }],
            people: [{ key: 'a', name: 'Sabine Veyne', family: 'Veyne' }, { key: 'b', name: 'Tariq Dusk', family: 'Dusk' }] };
function ctx(kind) { return { kind: kind, places: CTX.places, people: CTX.people }; }
function right(it, r) {
  return r.intent === it.intent &&
    (!it.commodity || (r.slots.commodity && r.slots.commodity.id === it.commodity)) &&
    (!it.place || (r.slots.place && r.slots.place.name === it.place)) &&
    (!it.person || (r.slots.person && r.slots.person.name === it.person));
}

section('--- accuracy on phrasings the anchor lists never saw ---');
(function () {
  var score = { even: [0, 0], odd: [0, 0] }, misses = [];
  items.forEach(function (it, i) {
    var half = i % 2 === 0 ? 'even' : 'odd', r = Radio.read(it.text, ctx(it.kind));
    score[half][1]++;
    if (right(it, r)) score[half][0]++;
    else if (half === 'odd') misses.push('"' + it.text + '" wanted ' + it.intent + ', read as ' + r.intent);
  });
  var pct = function (s) { return (100 * s[0] / s[1]).toFixed(1) + '%'; };
  console.log('       phrase matcher, tuning half:   ' + score.even[0] + '/' + score.even[1] + '  ' + pct(score.even));
  console.log('       phrase matcher, HELD-OUT half: ' + score.odd[0] + '/' + score.odd[1] + '  ' + pct(score.odd));
  misses.forEach(function (m) { console.log('         miss: ' + m); });
  check('there are enough phrasings for the number to mean something', score.odd[1] >= 50);
  /* 49/54 when written (2026-12-20). The floor is set below it on purpose:
   * a held-out set that must score exactly what it scored is a tuning set. */
  check('the held-out half reads at least 85% right', score.odd[0] / score.odd[1] >= 0.85, pct(score.odd));
  check('the tuning half is not worse than the held-out half', score.even[0] / score.even[1] >= score.odd[0] / score.odd[1]);
  check('every item reads to SOMETHING with a read-as line in words', items.every(function (it) {
    var r = Radio.read(it.text, ctx(it.kind)); return typeof r.readAs === 'string' && r.readAs.length > 3;
  }));
  check('a miss is mostly "not understood", which the game answers honestly, rather than the wrong thing done',
        misses.filter(function (m) { return !/read as unknown/.test(m); }).length <= 4, misses.join('; '));
})();

section('--- slots, context, negation ---');
(function () {
  var r = Radio.read('what are fusion cells going for', ctx('relay'));
  check('which good', r.intent === 'price' && r.slots.commodity.id === 'fusion' && r.readAs === 'asking the price of fusion cells', r.readAs);
  r = Radio.read('how much', ctx('relay'));
  check('a price with no good is still a price, and says no good was named', r.intent === 'price' && !r.slots.commodity, r.readAs);
  r = Radio.read('make for Harrow Station', ctx('ship'));
  check('which port', r.intent === 'order.goto' && r.slots.place.id === 'p2' && r.readAs === 'an order: make for Harrow Station', r.readAs);
  r = Radio.read('make for Harrow Station', ctx('captain'));
  check('an order is only an order to your own ship', r.intent.indexOf('order.') !== 0, r.intent);
  r = Radio.read('any word of Veyne', ctx('captain'));
  check('which person', r.slots.person && r.slots.person.key === 'a', JSON.stringify(r.slots));
  check('a threat is read as one', Radio.read('I am going to kill you', ctx('captain')).intent === 'threaten');
  check('and "not" turns it round', Radio.read('I am not going to kill you', ctx('captain')).intent !== 'threaten');
  check('nothing typed is not understood, not a crash', Radio.read('', ctx('relay')).intent === 'unknown' && Radio.read(null, null).intent === 'unknown');
  check('gibberish is not understood', Radio.read('qwfp zxcv', ctx('relay')).readAs === 'not understood');
  check('the same text and context read the same twice', JSON.stringify(Radio.read('price of grain', ctx('relay'))) === JSON.stringify(Radio.read('price of grain', ctx('relay'))));
  var known = Object.keys(Radio.INTENTS);
  check('every labelled intent is one the reader has', items.every(function (it) { return known.indexOf(it.intent) >= 0 || /^(unknown|person|place)$/.test(it.intent); }));
  check('every intent has prototype sentences for the model', known.every(function (k) { return (Radio.PROTOTYPES[k] || []).length >= 3; }),
        known.filter(function (k) { return (Radio.PROTOTYPES[k] || []).length < 3; }).join(','));
})();

/* A FAKE EMBEDDER. It is not a language model and its accuracy means
 * nothing; it is a deterministic function with the real one's shape
 * (texts -> Promise of unit vectors), which is what the seam needs to be
 * tested. Every prototype sentence gets its intent's axis; a line with the
 * made-up word "glorp" in it gets the NEWS axis and one with "vamoose" the
 * ORDER.RECALL axis (words no anchor list holds, so the matcher cannot
 * place them and the model must); anything else gets a vector that
 * is near nothing. */
function fake(delayMs) {
  var calls = 0, names = Object.keys(Radio.PROTOTYPES), n = names.length + 1, of = {};
  names.forEach(function (k, i) { Radio.PROTOTYPES[k].forEach(function (t) { of[t] = i; }); });
  function axis(i) { var v = new Array(n).fill(0); v[i] = 1; return v; }
  function vec(text) {
    if (of[text] != null) return axis(of[text]);
    if (/glorp/.test(text)) return axis(names.indexOf('news'));
    if (/vamoose/.test(text)) return axis(names.indexOf('order.recall'));
    return new Array(n).fill(1 / Math.sqrt(n));
  }
  var f = function (texts) {
    calls++;
    return new Promise(function (res) { setTimeout(function () { res(texts.map(vec)); }, delayMs || 0); });
  };
  f.calls = function () { return calls; };
  return f;
}
function wait(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

(async function () {
  section('--- the model seam, with a fake embedder ---');
  Radio._reset();
  check('with no model the reader says what it is', Radio.readerName() === 'phrase matcher');
  var embed = fake(15);
  var protos = await Radio.preparePrototypes(embed);
  var total = Object.keys(Radio.PROTOTYPES).reduce(function (n, k) { return n + Radio.PROTOTYPES[k].length; }, 0);
  check('every prototype is embedded once, in one call', protos.length === total && protos[0].v.length > 0 && embed.calls() === 1);

  var shuffled = 'glorp me, relay';
  var lex = Radio.read(shuffled, ctx('relay'));
  var viaModel = await Radio.embedRead(shuffled, embed, protos, ctx('relay'));
  check('(the matcher cannot place the test line)', lex.intent === 'unknown', lex.intent);
  check('a line the matcher could not place is placed by the model, and says who read it',
        viaModel.intent === 'news' && viaModel.readAs === 'asking the news' && viaModel.by !== 'phrase matcher', viaModel.intent + ' by ' + viaModel.by);
  var n0 = embed.calls();
  var kept = await Radio.embedRead('price of grain', embed, protos, ctx('relay'));
  check('hybrid: the matcher\'s answer stands and the model is never run for it', kept.intent === 'price' && embed.calls() === n0);
  var unsure = await Radio.embedRead('qwfp zxcv', embed, protos, ctx('relay'));
  check('a model that is not sure leaves it not understood', unsure.intent === 'unknown');
  var noOrder = await Radio.embedRead('vamoose', embed, protos, ctx('captain'));
  var anOrder = await Radio.embedRead('vamoose', embed, protos, ctx('ship'));
  check('to your own ship the model can read an order', anOrder.intent === 'order.recall', anOrder.intent);
  check('the model cannot make an order out of a call to a stranger either', noOrder.intent.indexOf('order.') !== 0, noOrder.intent);
  check('tau is the one carried from Messages, and said to be', Radio.EMBED.tau === 0.44 && Radio.EMBED.mode === 'hybrid');

  /* Through the window: matcher at once, model after, late answers dropped. */
  var G = K.makeG('kawartha');
  Radio.useEmbedder(embed, protos, 'fake-axes');
  check('installed, the reader names the model', Radio.readerName() === 'fake-axes');
  Radio.open(G);
  K.selectRow(G, 'calls', function (r) { return r.kind === 'relay'; });
  Radio.act(G);
  K.type(G, shuffled); Radio.key(G, 'Enter');
  var v = Radio.view(G).call;
  check('Enter shows the matcher\'s reading at once, marked as waiting on the model', v.readAs === lex.readAs && v.pending === true, v.readAs + ' ' + v.pending);
  await wait(60);
  v = Radio.view(G).call;
  check('then the model\'s reading replaces it', v.pending === false && v.readAs === viaModel.readAs, v.readAs);
  var lines0 = v.lines.length;
  Radio.key(G, 'Enter');
  v = Radio.view(G).call;
  check('and what is SENT is what was shown', v.lines.length > lines0 && v.lines[lines0].who === 'you' && v.lines[lines0].readAs === viaModel.readAs,
        v.lines.map(function (l) { return l.who + ':' + l.text; }).slice(lines0).join(' | '));

  K.type(G, shuffled); Radio.key(G, 'Enter');          // a draft is pending...
  Radio.key(G, 'Backspace');                            // ...and you move on
  await wait(60);
  v = Radio.view(G).call;
  check('a late answer for a line you abandoned does not come back', v.readAs === null && v.pending === false);
  Radio.key(G, 'Escape'); Radio.key(G, 'Escape');

  var broken = function () { return Promise.reject(new Error('model fell over')); };
  Radio.useEmbedder(broken, protos, 'broken');
  Radio.act(G);
  K.type(G, 'price of grain'); Radio.key(G, 'Enter');
  K.type(G, ''); await wait(10);
  var r1 = Radio.view(G).call;
  check('a model that fails leaves the matcher\'s reading standing', r1.readAs === 'asking the price of grain' && r1.pending === false);
  Radio.useEmbedder(null);
  check('and the model can be taken away again', Radio.readerName() === 'phrase matcher');
  Radio.hangUp(G);

  section('--- the writer seam: there, unused, harmless ---');
  K.selectRow(G, 'calls', function (r) { return r.kind === 'power'; }); Radio.act(G);
  var plain = Radio.say(G, 'hello').lines.slice();
  Radio.useWriter(function (info) { return info.intent === 'greet' ? 'WRITTEN: ' + info.lines[0] : null; });
  var w = Radio.say(G, 'hello');
  check('a writer may reword a reply it is handed', w.lines.length === 1 && w.lines[0] === 'WRITTEN: ' + plain[0], w.lines[0]);
  check('and what it declines stands as composed', !/WRITTEN/.test(Radio.say(G, 'what news').lines[0]));
  Radio.useWriter(function () { throw new Error('writer fell over'); });
  check('a writer that throws cannot break a reply', Radio.say(G, 'hello').lines[0] === plain[0]);
  Radio._reset();
  Radio.open(G); K.selectRow(G, 'calls', function (r) { return r.kind === 'power'; }); Radio.act(G);
  check('_reset takes the writer out', Radio.say(G, 'hello').lines[0] === plain[0]);
  K.done();
})();
