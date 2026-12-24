/* radiomail.test.js — the FTL radio's mail: what is written to you, kept.
 *
 *     node test/radiomail.test.js
 *
 * Spec docs/superpowers/specs/2026-12-19-ftl-radio-design.md section 2 and
 * the 2026-12-20 amendment ("mail can be opened, answered and deleted").
 * Pinned here:
 *
 *  - Radio.post is the one way in; a letter is written once (its id is
 *    what stops a calendar letter being written twice), dated, and never
 *    rewritten; reading, answering and deleting are flags laid on it;
 *  - every letter says how old it is;
 *  - the window opens, answers and deletes with keys, and each thing it
 *    will not do it refuses in words;
 *  - it SURVIVES A SAVE, and a save from before the radio loads to an
 *    empty inbox rather than an exception (doctrine 4: no version bump);
 *  - F4's line and the chime know when something is waiting;
 *  - the later slices' seams (addCalendar, addAnswer, addSource) work;
 *  - a letter to your OWN ship answers what it asked, word for word as her
 *    live call would, and an order by letter is refused in words and
 *    moves nothing (2026-12-24).
 *
 * The letters-a-month count over a simulated career is in
 * radiocalls.test.js, beside the career it is measured over.
 */
'use strict';
var K = require('./radiokit.js');
var Radio = K.Radio, Save = K.Save, Cap = K.Cap, DAY = K.DAY, check = K.check, section = K.section;
function words(s) { return typeof s === 'string' && /[a-z]{3,}/i.test(s) && s.length >= 8; }

section('--- one way in, written once, dated ---');
(function () {
  Radio._reset();
  var G = K.makeG('kawartha');
  check('a career with no mail has none, and nothing waiting', Radio.inbox(G).length === 0 && Radio.unread(G) === 0 && Radio.waiting(G).line === null);
  var r = Radio.post(G, { id: 'a', from: 'Halden Depot', place: 'Mirven', subject: 'Berth fees', body: ['Paid to the end of the month.'] });
  check('post writes a letter and hands it back', r.ok && r.letter.id === 'a' && G.mail.length === 1);
  check('dated now when no date is given', r.letter.t === G.t);
  check('the same id again is refused in words, and nothing is written twice',
        Radio.post(G, { id: 'a', from: 'x', subject: 'again' }).why === 'already in the mail' && G.mail.length === 1 && G.mail[0].subject === 'Berth fees');
  check('a letter with no id is refused, and says why an id matters', /needs an id/.test(Radio.post(G, { from: 'x' }).why));
  var body = ['one'], src = { id: 'b', from: 'Y', subject: 'S', body: body, t: G.t - 3 * DAY, choices: [{ id: 'yes', label: 'Yes', fn: function () {} }] };
  Radio.post(G, src);
  body.push('two');
  var L = Radio.letter(G, 'b');
  check('the letter is a copy: the poster cannot rewrite it afterwards', L.body.length === 1);
  check('and holds only what a save can hold', JSON.stringify(L) === JSON.stringify(JSON.parse(JSON.stringify(L))) && L.choices[0].fn === undefined);
  Radio.post(G, { id: 'c', from: 'Z', subject: 'Old', body: 'A single line is a body too.', t: G.t - 70 * DAY });
  check('a string body becomes one paragraph', Radio.letter(G, 'c').body.length === 1);
  var box = Radio.inbox(G);
  check('the inbox is newest first by DATE, whatever order they were posted', box.map(function (x) { return x.id; }).join() === 'a,b,c');
  check('every letter says how old it is', Radio.age(G.t, G.t) === 'just now' && Radio.age(G.t - 5 * 3600, G.t) === '5 hours ago' &&
        Radio.age(G.t - 3 * DAY, G.t) === '3 days ago' && Radio.age(G.t - 70 * DAY, G.t) === '2 months ago' && Radio.age(G.t - DAY, G.t) === '1 day ago');
  check('and carries a date', typeof Radio.fmtDate(G.t) === 'string' && Radio.fmtDate(G.t).length > 3);
  var w = Radio.waiting(G);
  check('three unread: the lamp says how many and from whom', Radio.unread(G) === 3 && w.mail === 3 && /3 letters/.test(w.line) && w.from.indexOf('Halden Depot') >= 0, w.line);
})();

section('--- the window: open, answer, delete ---');
(function () {
  Radio._reset();
  var G = K.makeG('kawartha'), got = [];
  Radio.addAnswer('offer', function (GG, L, choice, t) {
    got.push(L.id + ':' + choice);
    if (choice === 'broke') return { ok: false, why: 'You cannot cover the stake' };
    return { ok: true, say: 'Taken.' };
  });
  Radio.post(G, { id: 'plain', from: 'A Clerk', subject: 'A notice', body: ['Nothing is asked of you.'], t: G.t - 4 * DAY });
  Radio.post(G, { id: 'offer1', kind: 'offer', from: 'House Veyne', place: 'Orysh', subject: 'A commission', body: ['Carry our colours.', 'Answer within the week.'],
                  choices: [{ id: 'yes', label: 'Accept' }, { id: 'broke', label: 'Accept, on credit' }, { id: 'no', label: 'Decline' }], expires: G.t + 7 * DAY, t: G.t - DAY });
  Radio.post(G, { id: 'gone', kind: 'offer', from: 'House Veyne', subject: 'An older offer', body: ['Too late.'],
                  choices: [{ id: 'yes', label: 'Accept' }], expires: G.t - DAY, t: G.t - 9 * DAY });
  Radio.post(G, { id: 'deaf', kind: 'nobody', from: 'Somebody', subject: 'A question', body: ['Well?'], choices: [{ id: 'yes', label: 'Yes' }], t: G.t - 2 * DAY });
  Radio.open(G);
  var v = Radio.view(G);
  check('the inbox lists them newest first with age and an unread mark', v.inbox.rows.length === 4 && v.inbox.rows[0].id === 'offer1' &&
        v.inbox.rows[0].when === '1 day ago' && v.inbox.rows[0].unread === true && v.inbox.unread === 4);
  Radio.key(G, 'Enter');
  v = Radio.view(G);
  check('Enter opens the letter', v.mode === 'letter' && v.letter.subject === 'A commission' && v.letter.body.length === 2 && v.letter.from === 'House Veyne');
  check('opening it reads it', Radio.unread(G) === 3 && Radio.letter(G, 'offer1').read === true);
  check('it shows its choices, the first chosen, and how long the offer stands', v.letter.choices.length === 3 && v.letter.choices[0].sel && /open for 7 days more/.test(v.letter.expires), v.letter.expires);
  Radio.key(G, 'ArrowDown');
  check('the arrows move the choice, not the list', Radio.view(G).letter.choices[1].sel && Radio.view(G).mode === 'letter');
  Radio.key(G, 'Enter');
  check('an answer the other side refuses says why, and the letter stays open to answer', Radio.view(G).note === 'You cannot cover the stake' && !Radio.letter(G, 'offer1').answered);
  Radio.key(G, 'ArrowUp'); Radio.key(G, 'Enter');
  check('an answer taken is recorded on the letter and reaches whoever asked', Radio.letter(G, 'offer1').answered === 'yes' && got.join() === 'offer1:broke,offer1:yes' && Radio.view(G).note === 'Taken.');
  Radio.key(G, 'Enter');
  check('it cannot be answered twice', Radio.view(G).note === 'You have already answered this' && got.length === 2);
  Radio.key(G, 'c');
  check('a letter with nobody to call back says so', Radio.view(G).note === 'There is nobody to call back about this' && Radio.view(G).letter.canCall === false);
  Radio.key(G, 'Escape');
  check('Esc goes back to the list, not out of the radio', Radio.view(G).mode === 'list' && !!G.radio);

  check('an offer whose time has passed is refused with when it ended', /That offer ended 1 day ago/.test(Radio.answer(G, 'gone', 'yes', G.t).why));
  check('a letter nobody listens for any more says so', /Nobody is listening/.test(Radio.answer(G, 'deaf', 'yes', G.t).why));
  check('a letter that asks nothing says so', Radio.answer(G, 'plain', 'yes', G.t).why === 'This letter asks nothing of you');
  check('a choice it never offered is refused the same way', Radio.answer(G, 'offer1', 'maybe', G.t).why === 'This letter asks nothing of you');

  /* Delete, from the list and from the letter. */
  K.selectRow(G, 'inbox', function (r) { return r.id === 'plain'; });
  Radio.key(G, 'Delete');
  check('Delete on the list removes it from the inbox', !Radio.inbox(G).some(function (L) { return L.id === 'plain'; }) && Radio.view(G).inbox.rows.length === 3);
  check('but not from the record: the id still cannot be written twice', G.mail.length === 4 && Radio.post(G, { id: 'plain', from: 'x' }).ok === false);
  check('a deleted letter cannot be opened, answered or deleted again', Radio.remove(G, 'plain').why === 'No such letter' && Radio.answer(G, 'plain', 'x', G.t).why === 'No such letter');
  K.selectRow(G, 'inbox', function (r) { return r.id === 'deaf'; });
  Radio.key(G, 'Enter'); Radio.key(G, 'x');
  check('X in a letter deletes it and returns to the list', Radio.view(G).mode === 'list' && Radio.view(G).inbox.rows.length === 2 && Radio.view(G).sel <= 1);
  check('deleting counts as read', Radio.unread(G) === 1);
  Radio.key(G, 'Delete'); Radio.key(G, 'Delete');
  check('an empty inbox says so', Radio.view(G).inbox.rows.length === 0 && Radio.view(G).inbox.empty === 'No mail');
  check('and Delete on nothing does nothing', Radio.key(G, 'Delete') === true && G.mail.length === 4);

  /* A reply-able letter calls back. */
  var c = K.trader(G, 0);
  for (var i = 0; i < 3; i++) Cap.record(G, G.sys, c, 'traded', G.t + i);
  Radio.update(G, G.sys, G.t, { now: 0 });
  var key = Cap.keyOf(G, G.sys, c);
  Radio.post(G, { id: 'fromcap', from: G.callsigns[key].name, subject: 'A word', body: ['Call me.'], replyTo: { kind: 'captain', key: key } });
  K.selectRow(G, 'inbox', function (r) { return r.id === 'fromcap'; });
  Radio.key(G, 'Enter');
  check('a letter from somebody reachable offers the call', Radio.view(G).letter.canCall === true);
  Radio.key(G, 'C');
  check('C calls them back', Radio.view(G).mode === 'call' && Radio.view(G).call.kind === 'captain');
  Radio.hangUp(G);

  /* Another slice's rows in the same list. */
  Radio.addSource('inbox', function () { return [{ from: 'A later slice', subject: 'Its own row', unread: false, when: 'just now' }]; });
  G.radio._c = null;
  check('addSource rows join the inbox after the mail', Radio.rows(G, 'inbox').some(function (r) { return r.from === 'A later slice'; }));
})();

section('--- the calendar seam, the lamp, the chime ---');
(function () {
  Radio._reset();
  var G = K.makeG('kawartha'), spans = [], chimes = [];
  var hooks = { now: 0, chime: function (k) { chimes.push(k); } };
  Radio.addCalendar(function (GG, t0, t1) {
    spans.push([t0, t1]);
    var due = 400 * DAY + 5 * DAY;
    return t1 >= due ? [{ id: 'war|declared', t: due, from: 'Thalun Council', subject: 'A state of war', body: ['As of today.'] }] : [];
  });
  var a = Radio.update(G, G.sys, G.t, hooks);
  check('before its date a calendar letter is not written', a.posted === 0 && (G.mail || []).length === 0);
  G.t += 6 * DAY; hooks.now = 10;
  var b = Radio.update(G, G.sys, G.t, hooks);
  check('when the date arrives it is', b.posted === 1 && G.mail[0].t === 405 * DAY);
  check('the source is told the span since it was last asked, so nothing can fall between ticks', spans[1][0] === spans[0][1] && spans[1][1] === G.t);
  check('new mail chimes once', chimes.join() === 'mail');
  G.t += DAY; hooks.now = 20;
  var c = Radio.update(G, G.sys, G.t, hooks);
  check('offered again every tick, it is still one letter and one chime', c.posted === 0 && G.mail.length === 1 && chimes.length === 1);
  check('the lamp line names the sender', /1 letter/.test(Radio.waiting(G).line) && Radio.waiting(G).from[0] === 'Thalun Council', Radio.waiting(G).line);
  Radio.addCalendar(function () { throw new Error('a later slice fell over'); });
  check('a calendar source that throws cannot stop the tick', Radio.update(G, G.sys, G.t + 1, hooks).posted === 0);
  Radio.open(G); Radio.key(G, 'Enter');
  check('read, the lamp goes out', Radio.waiting(G).mail === 0 && Radio.waiting(G).line === null);
})();

section('--- it survives a save, and an old save loads ---');
(function () {
  Radio._reset();
  var stars = K.busyStars('kawartha', 2), G = K.makeG('kawartha', stars[0]);
  var c = K.trader(G, 0), key = Cap.keyOf(G, G.sys, c);
  for (var i = 0; i < 3; i++) Cap.record(G, G.sys, c, 'traded', G.t + i);
  var rec = K.parkedShip(G, 'Ninepin', 0);
  Radio.update(G, G.sys, G.t, { now: 0 });
  Radio.post(G, { id: 'keep', from: 'House Veyne', place: 'Orysh', subject: 'A commission', body: ['Carry our colours.'], kind: 'offer',
                  choices: [{ id: 'yes', label: 'Accept' }], expires: G.t + 9 * DAY, replyTo: { kind: 'captain', key: key }, data: { n: 3 } });
  Radio.post(G, { id: 'bin', from: 'x', subject: 'binned', body: ['.'] });
  Radio.remove(G, 'bin');
  Radio.sendMessage(G, Radio.lookupReg(G, G.callsigns[key].reg), 'any work?', Radio.read('any work?', {}), G.t);
  Radio.open(G); Radio.key(G, 'Enter');                 // a window is up, with a letter open
  var snap = Save.snapshot(G);
  check('the payload carries the mail, the book and the radio\'s clock', Array.isArray(snap.mail) && snap.mail.length === 2 && !!snap.callsigns[key] && snap.ftl.outbox.length === 1);
  check('and not the open window', snap.radio === undefined);
  var wire = JSON.parse(JSON.stringify(snap));
  var G2 = K.makeG('kawartha', stars[0]);
  G2.radio = { tab: 'inbox', sel: 0 };
  Save.restore(G2, wire, {});
  check('the mail comes back letter for letter', JSON.stringify(G2.mail) === JSON.stringify(G.mail));
  check('with what was read, answered and deleted', Radio.inbox(G2).length === 1 && Radio.letter(G2, 'keep').read === true && Radio.letter(G2, 'bin').deleted === true);
  check('the book and the outbox come back', JSON.stringify(G2.callsigns) === JSON.stringify(G.callsigns) && JSON.stringify(G2.ftl) === JSON.stringify(G.ftl));
  check('the parked ship still knows her star', G2.fleet[0].star === stars[0].id && G2.fleet[0].starName === stars[0].name);
  check('a load closes the window: the radio comes back shut', G2.radio === null);
  var due = G2.ftl.outbox[0].due;
  G2.t = due + 1;
  Radio.update(G2, G2.sys, G2.t, { now: 0 });
  check('a message sent before the save is still answered after the load', Radio.inbox(G2).some(function (L) { return /Re: /.test(L.subject) || L.kind === 'reply'; }));
  check('a letter id from before the save still cannot be written twice', Radio.post(G2, { id: 'keep', from: 'x' }).ok === false);

  /* A save from before any of this existed. */
  var old = JSON.parse(JSON.stringify(snap));
  delete old.mail; delete old.callsigns; delete old.ftl;
  old.fleet.forEach(function (r) { delete r.star; delete r.starName; });
  var G3 = K.makeG('kawartha', stars[0]), threw = null;
  G3.mail = [{ id: 'stale' }]; G3.callsigns = { stale: {} }; G3.ftl = { seq: 9 };
  try { Save.restore(G3, old, {}); } catch (e) { threw = e; }
  check('an old save loads without an exception', threw === null, threw && threw.message);
  check('to an empty inbox and an empty book, not the last career\'s', Array.isArray(G3.mail) && G3.mail.length === 0 && Object.keys(G3.callsigns).length === 0 && !(G3.ftl && G3.ftl.seq === 9));
  check('and a ship parked before stars were recorded is placed on load', G3.fleet[0].star === stars[0].id && G3.fleet[0].starName === stars[0].name, G3.fleet[0].star);
  check('the save version was not bumped for any of it', snap.v === Save.VERSION && typeof snap.v === 'number');
  var tick = null;
  try { tick = Radio.update(G3, G3.sys, G3.t, { now: 0 }); Radio.open(G3); Radio.view(G3); } catch (e2) { threw = e2; }
  check('and the radio runs on it', threw === null && !!tick && Radio.view(G3).calls.rows.length > 0, threw && threw.stack);
  check('the captains it already knew are back in the book after one tick in their system', !!G3.callsigns[key] && G3.callsigns[key].name === G.callsigns[key].name);

  var G4 = K.makeG('kawartha', stars[0]);
  G4.mail = [{ id: 'x' }]; G4.callsigns = { a: {} }; G4.ftl = { seq: 3 }; G4.radio = {};
  if (Save.blank) {
    Save.blank(G4);
    check('a new career starts with no mail, no book and the radio shut', G4.mail.length === 0 && Object.keys(G4.callsigns).length === 0 && !G4.radio && !(G4.ftl && G4.ftl.seq === 3));
  }
})();

section('--- a letter to your own ship answers what it asked ---');
(function () {
  /* Until 2026-12-24 every letter to her came back as her report, whatever
   * it asked; a live call answered. The letter is now the call's answer. */
  Radio._reset();
  var stars = K.busyStars('kawartha', 2), G = K.makeG('kawartha', stars[0]);
  var rec = K.parkedShip(G, 'Ninepin', 1);
  K.go(G, stars[1]);
  var target = Radio.lookupReg(G, rec.reg), ctx = Radio.letterContext(G, rec);
  check('her registration finds her as your own', target.ok && target.own === rec);
  function mailed(line) {
    var rd = Radio.read(line, ctx);
    Radio.sendMessage(G, target, line, rd, G.t);
    var o = G.ftl.outbox[G.ftl.outbox.length - 1];
    return { read: rd, body: o.letter.body.slice(1) };
  }
  function live(line) {
    Radio.open(G);
    var row = K.selectRow(G, 'calls', function (r) { return r.kind === 'ship' && /Ninepin/.test(r.name); });
    if (!row || !Radio.act(G).ok) return null;
    var r = Radio.say(G, line);
    G.radio = null;
    return r.lines;
  }
  var elsewhere = K.systemFor('kawartha', stars[0]).ports.filter(function (p) { return p.market && p.id !== rec.port; })[0];
  ['what is in demand', 'what is cheap', 'price of fusion cells', 'is it safe there', 'what news',
   'what is in demand at ' + elsewhere.name].forEach(function (line) {
    var m = mailed(line), l = live(line);
    check('"' + line + '" by letter is what her live call says', !!l && JSON.stringify(m.body) === JSON.stringify(l), m.body.join(' | ') + '  vs  ' + (l && l.join(' | ')));
    check('  and is not her report', m.body.join(' ').indexOf(K.Fleet.report(G, rec, G.t)) < 0, m.body.join(' | '));
  });
  var dm = mailed('what is in demand');
  check('demand by letter reads her own port\'s board, in her voice', /^Ada Vance: "/.test(dm.body[0]) && dm.body[0].indexOf(rec.portName) >= 0, dm.body[0]);

  ['hello', 'report', 'where are you', 'thanks', 'zork the flange'].forEach(function (line) {
    var m = mailed(line);
    check('"' + line + '" by letter is still her report', m.body.length === 1 && m.body[0] === K.Fleet.report(G, rec, G.t), m.read.intent + ': ' + m.body.join(' | '));
  });

  /* ORDERS BY LETTER ARE REFUSED, in words (Astra, 2026-12-24). */
  var port = K.systemFor('kawartha', stars[0]).ports.filter(function (p) { return p.id !== rec.port; })[0];
  var before = JSON.stringify(rec);
  [['make for ' + port.name, 'order.goto'], ['stand down', 'order.recall'], ['hold where you are', 'order.hold']].forEach(function (p) {
    var m = mailed(p[0]);
    check('"' + p[0] + '" is read as an order, not "not understood"', m.read.intent === p[1], m.read.intent + ' / ' + m.read.readAs);
    check('  owes no second confirmation: it moves nothing', !m.read.weighty);
    check('  she refuses it and says why, then reports', /Orders by voice, not by letter/.test(m.body[0]) && /Call us on the set/.test(m.body[0]) &&
          m.body[1] === K.Fleet.report(G, rec, G.t), m.body.join(' | '));
  });
  check('and nothing about her changed', JSON.stringify(rec) === before);

  /* End to end: the letter that lands is the one composed. */
  G.ftl.outbox.length = 0;
  var line = 'what is in demand', want = live(line);
  Radio.sendMessage(G, target, line, Radio.read(line, ctx), G.t);
  var due = G.ftl.outbox[0].due;
  G.t = due + 1;
  Radio.update(G, G.sys, G.t, { now: 0 });
  var got = Radio.inbox(G).filter(function (L) { return L.kind === 'reply' && /Ninepin/.test(L.from); })[0];
  check('delivered, it carries her board', !!got && JSON.stringify(Radio.letter(G, got.id).body.slice(1)) === JSON.stringify(want), got && Radio.letter(G, got.id).body.join(' | '));
})();

K.done();
