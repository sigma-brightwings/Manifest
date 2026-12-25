/* radiocalls.test.js — who the FTL radio can reach, and what they say.
 *
 *     node test/radiocalls.test.js
 *
 * Spec docs/superpowers/specs/2026-12-19-ftl-radio-design.md sections 3, 5
 * and 6, and the 2026-12-20 amendment. Pinned here, because each would
 * break silently:
 *
 *  - every line in the call list is ready or says why not IN WORDS;
 *  - a relay call costs what was measured, a price asked costs more, and it
 *    never reads out a whole market;
 *  - your own ships answer from wherever they are parked and take the
 *    fleet's own orders from there, and the leg is closed in HER system;
 *  - a captain's call sign is earned; whether they pick up is their opinion
 *    of you, and a refusal names what they remember;
 *  - the powers and the Syndicate answer those they have reason to;
 *  - any hull whose registration you have learned can be written to, the
 *    reply is a letter, and its delay is a pure function of distance;
 *  - the rival: nobody for a trader, ONE for a pirate, over simulated
 *    careers whose rates are stated guesses; they call, the call rings for
 *    a stated real time, rings out into a letter, and never rings in
 *    slipspace;
 *  - the same seed is the same conversation.
 */
'use strict';
var K = require('./radiokit.js');
var Radio = K.Radio, Cap = K.Cap, Fleet = K.Fleet, DAY = K.DAY, check = K.check, section = K.section;
var RNG = global.RNG;

function words(s) { return typeof s === 'string' && /[a-z]{3,}/i.test(s) && s.length >= 8; }
function lastThem(G) {
  var l = Radio.view(G).call.lines.filter(function (x) { return x.who === 'them'; });
  return l.length ? l[l.length - 1].text : '';
}
function openRow(G, kind, test) {
  var row = K.selectRow(G, 'calls', function (r) { return r.kind === kind && (!test || test(r)); });
  return row ? Radio.act(G) : { ok: false, why: 'no such row' };
}

/* ======================================================================== */
section('--- the relay: a fee that is a decision, and one price at a time ---');
(function () {
  Radio._reset();
  var stars = K.busyStars('kawartha', 3), G = K.makeG('kawartha', stars[0]);
  G.charted[stars[1].id] = true; G.charted[stars[2].id] = true;
  Radio.open(G);
  var rows = Radio.rows(G, 'calls').filter(function (r) { return r.kind === 'relay'; });
  check('every inhabited system you know of has a relay line', rows.length === 3, rows.length);
  check('your own system\'s first, at the local fee', rows[0].where === G.here.name && rows[0].fee === Radio.RELAY_HERE);
  var far = rows[1];
  check('a far one costs more, by distance, under the cap',
        far.fee > Radio.RELAY_BASE - 1 && far.fee <= Radio.RELAY_CAP, far.fee);
  /* Doctrine 6: tools/measure-economy.cjs runs 20 64, 2026-12-20 — the
   * best in-system run a new pilot can afford clears a median 4,054 cr. */
  var FIRST_RUN = 4054;
  console.log('       relay fees: here ' + Radio.RELAY_HERE + ' cr, ' + far.where + ' ' + far.fee + ' cr, cap ' + Radio.RELAY_CAP +
              ' cr; a price ' + Radio.PRICE_FEE + ' cr  (a first run clears about ' + FIRST_RUN + ' cr)');
  check('a call is between 1% and 15% of a first run: a decision, not a tax and not free',
        Radio.RELAY_HERE >= FIRST_RUN * 0.01 && Radio.RELAY_CAP <= FIRST_RUN * 0.15);
  check('reading a whole board by radio costs more than a quarter of that run',
        Radio.RELAY_BASE + 24 * Radio.PRICE_FEE > FIRST_RUN * 0.25);

  var before = G.ship.credits;
  check('it opens', openRow(G, 'relay', function (r) { return r.where === far.where; }).ok && Radio.view(G).mode === 'call');
  check('and the fee is taken once, and said', G.ship.credits === before - far.fee &&
        Radio.view(G).call.lines[0].text.indexOf(String(far.fee)) >= 0);
  var r = Radio.say(G, 'what are they paying for fusion cells?');
  check('a price is read as a price, of that good', r.readAs === 'asking the price of fusion cells', r.readAs);
  check('and costs the quote fee', G.ship.credits === before - far.fee - Radio.PRICE_FEE);
  check('the answer names ports and numbers for THAT good only',
        /Fusion cells/.test(r.lines.join(' ')) && !/grain/i.test(r.lines.join(' ')), r.lines.join(' | '));
  var c2 = G.ship.credits;
  r = Radio.say(G, 'how much');
  check('a price with no good named costs nothing and asks which', G.ship.credits === c2 && /what/i.test(r.lines[0]), r.lines[0]);
  r = Radio.say(G, 'what news');
  check('news is free once the carrier is up', G.ship.credits === c2 && r.lines.length >= 1 && words(r.lines[0]));
  r = Radio.say(G, 'purple monkey dishwasher');
  check('what it cannot read it says it did not follow', r.readAs === 'not understood' && /did not follow/.test(r.lines[0]));
  Radio.addNews(function (GG, starId, t, topic) { return topic === 'war' ? ['The Karrow line holds at ' + starId + '.'] : []; });
  r = Radio.say(G, 'how goes the war');
  check('a later slice can make the relay speak (addNews)', /Karrow line holds/.test(r.lines[0]), r.lines[0]);
  r = Radio.say(G, 'goodbye');
  check('goodbye closes the channel', r.end === true && Radio.view(G).call.over === true);
  Radio.key(G, 'Enter');
  check('and Enter returns to the list', Radio.view(G).mode === 'list');

  G.ship.credits = 10;
  var poor = K.selectRow(G, 'calls', function (x) { return x.kind === 'relay' && x.where === far.where; });
  check('short of the fee, the line says so in credits', poor.ready === false && /cr to raise it/.test(poor.why), poor.why);
  check('and Enter on it puts that in the window', Radio.act(G).ok === false && Radio.view(G).note === poor.why);
  G.ship.credits = 20000;

  /* The keyboard path: type, Enter to read it back, Enter to send. */
  openRow(G, 'relay', function (x) { return x.where === G.here.name; });
  K.type(G, 'price of grain');
  check('typing fills the line and sends nothing', Radio.view(G).call.input === 'price of grain' && Radio.view(G).call.readAs === null);
  var n0 = Radio.view(G).call.lines.length;
  Radio.key(G, 'Enter');
  check('Enter shows what it was read as, before anything is sent',
        Radio.view(G).call.readAs === 'asking the price of grain' && Radio.view(G).call.lines.length === n0);
  Radio.key(G, 'Backspace');
  check('editing the line withdraws the reading', Radio.view(G).call.readAs === null);
  Radio.key(G, 'n'); Radio.key(G, 'Enter'); Radio.key(G, 'Enter');
  check('Enter again sends it, and the answer is on the transcript', Radio.view(G).call.lines.length > n0 && Radio.view(G).call.input === '');
  check('E types an e here; it does not shut the window', (Radio.key(G, 'e'), Radio.view(G).call.input === 'e'));
  Radio.key(G, 'Escape'); Radio.key(G, 'Escape');
  check('Esc clears the line, then hangs up', Radio.view(G).mode === 'list' && !!G.radio);
  Radio._reset();
})();

/* ======================================================================== */
section('--- your own ships, wherever they are ---');
(function () {
  Radio._reset();
  var stars = K.busyStars('kawartha', 2), G = K.makeG('kawartha', stars[0]);
  var rec = K.parkedShip(G, 'Ninepin', 0);
  check('a parked ship records which star she is at', rec.star === stars[0].id && rec.starName === stars[0].name);
  rec.thrusterFuel = 16;
  var empty = K.parkedShip(G, 'Hollow', 1, false);
  K.go(G, stars[1]);                               // you are a star away
  Radio.open(G);
  var row = K.selectRow(G, 'calls', function (r) { return r.kind === 'ship' && /Ninepin/.test(r.name); });
  check('she is on the list from another star, with where she lies', row && row.ready && row.where.indexOf(stars[0].name) >= 0, row && row.where);
  var dead = K.selectRow(G, 'calls', function (r) { return r.kind === 'ship' && /Hollow/.test(r.name); });
  check('a ship with nobody aboard says so', dead.ready === false && dead.why === 'nobody aboard to answer the set');
  K.selectRow(G, 'calls', function (r) { return r.kind === 'ship' && /Ninepin/.test(r.name); });
  check('she answers', Radio.act(G).ok && /Ninepin \(Ada Vance\)/.test(lastThem(G)), lastThem(G));

  var home = K.systemFor('kawartha', stars[0]);
  var dest = home.ports.filter(function (p) { return !!p.market && p.id !== rec.port; })[0];
  check('the fleet itself still refuses an order from here', Fleet.canOrder(G, rec, home, dest.id).ok === false);
  var r = Radio.say(G, 'make for ' + dest.name);
  check('the order is read as an order, to that port', r.readAs === 'an order: make for ' + dest.name, r.readAs);
  /* SHE IS A STAR AWAY, SO IT TAKES TIME TO REACH HER (2026-12-24). */
  function lands() {                               // the wire's time passes; her last word
    G.t += Radio.shipLag(G, stars[0]) + 1;
    Fleet.tick(G, G.sys, G.t); Radio.update(G, G.sys, G.t, { now: 0 });
    return lastThem(G);
  }
  check('nothing has moved the instant it is said, and the set says how long', !rec.order && /She has it in \d+ s/.test(r.lines[0]), r.lines[0]);
  var ans = lands();
  check('and by radio she takes it', !!rec.order && rec.order.to === dest.id, ans);
  check('her answer comes back on the call that is still up, not as a letter', /Making for/.test(ans) && !(G.mail || []).some(function (m) { return m.kind === 'reply'; }), ans);
  Radio.say(G, 'make for ' + dest.name); ans = lands();
  check('a second order is refused in the fleet\'s own words', /already under way/.test(ans), ans);
  r = Radio.say(G, 'go to Nowhere Much');
  check('an order with no port she knows asks where', /Name a port/.test(r.lines[0]), r.lines[0]);
  Radio.say(G, 'stand down'); ans = lands();
  check('recall when she is not working is refused in words', /not working/.test(ans), ans);

  /* The leg ends while you are still a star away. */
  var eta = rec.order.t0 + rec.order.cruise;
  G.t = eta + 60;
  var said = Fleet.tick(G, G.sys, G.t);
  check('she arrives on the clock, in HER system', !rec.order && rec.port === dest.id && rec.portFaction === (dest.faction || null),
        rec.portFaction + ' vs ' + dest.faction);
  check('the line is still said', said.some(function (l) { return /alongside at/.test(l); }));
  var L = (G.mail || []).filter(function (m) { return m.kind === 'fleet'; })[0];
  check('and because you were not there to hear it, it is a letter', !!L && /Alongside at/.test(L.subject) && L.t === G.t, L && L.subject);
  check('from her pilot, at her port and star', L && /Ada Vance/.test(L.from) && L.place.indexOf(stars[0].name) >= 0, L && L.from + ' / ' + L.place);

  /* The same arrival with you in the system is said and not written. */
  K.go(G, stars[0]);
  var n = G.mail.length;
  var back = home.ports.filter(function (p) { return !!p.market && p.id !== rec.port; })[0];
  rec.thrusterFuel = 16;
  check('an order in person still works', Fleet.order(G, rec, G.sys, back.id, G.t).ok);
  G.t = rec.order.t0 + rec.order.cruise + 60;
  Fleet.tick(G, G.sys, G.t);
  check('an arrival you were there for is not a letter', !rec.order && G.mail.length === n);

  /* Trouble and a finished job are always written down. */
  Radio.noteFleet(G, rec, 'noHelm', { portName: rec.portName }, G.t);
  Radio.noteFleet(G, rec, 'stoodDown', { portName: rec.portName, loads: 4 }, G.t + 1);
  Radio.noteFleet(G, rec, 'crewLeft', null, G.t + 2);
  Radio.noteFleet(G, rec, 'sold', { owed: 4200 }, G.t + 3);
  check('trouble and a job done are letters wherever you are', G.mail.length === n + 4);
  check('each with a subject and a body in words', G.mail.slice(n).every(function (m) { return words(m.subject) && m.body.length && words(m.body[0]); }));
  check('the same event told twice is one letter', (Radio.noteFleet(G, rec, 'sold', { owed: 4200 }, G.t + 3), G.mail.length === n + 4));

  /* An older save: a ship parked before the star was recorded. */
  var old = K.parkedShip(G, 'Oldtimer', 2);
  delete old.star; delete old.starName;
  check('an old record with no star is placed when her port is in hand', Radio.fillStars(G, G.sys) === 1 && old.star === stars[0].id);
  delete old.star; delete old.starName;
  K.go(G, stars[1]);
  var same = G.sys.byId[old.port];
  check('but never guessed at a star where her port id means another dock',
        Radio.fillStars(G, G.sys) === 0 || (same && same.name === old.portName), same && same.name);
  if (!old.star) {
    var orow = K.selectRow(G, 'calls', function (x) { return x.kind === 'ship' && /Oldtimer/.test(x.name); });
    check('and her line says why she cannot be raised', orow && orow.ready === false && /never logged/.test(orow.why), orow && orow.why);
  }
})();

/* ======================================================================== */
section('--- captains: a call sign is earned, and a refusal remembers ---');
(function () {
  Radio._reset();
  var stars = K.busyStars('kawartha', 2), G = K.makeG('kawartha', stars[0]);
  var friend = K.trader(G, 0), stranger = K.trader(G, 1), wronged = K.trader(G, 2), helped = K.trader(G, 3);
  Cap.noteMet(G, G.sys, stranger, G.t);
  for (var i = 0; i < 3; i++) Cap.record(G, G.sys, friend, 'traded', G.t + i * 1000);
  Cap.record(G, G.sys, helped, 'answered', G.t);
  for (i = 0; i < 3; i++) Cap.record(G, G.sys, wronged, 'traded', G.t + i * 1000);
  var up = Radio.update(G, G.sys, G.t, { now: 0 });
  var book = G.callsigns, fk = Cap.keyOf(G, G.sys, friend), sk = Cap.keyOf(G, G.sys, stranger),
      wk = Cap.keyOf(G, G.sys, wronged), hk = Cap.keyOf(G, G.sys, helped);
  check('everyone you have dealt with is in the book, with their registration',
        book[fk] && book[sk] && book[wk] && book[hk] && /^[A-Z]{2}-\d{4}$/.test(book[fk].reg), book[fk] && book[fk].reg);
  check('the book holds the name the captains module gives them', book[fk].name === Cap.profile(G, G.sys, friend).name);
  Radio.open(G);
  var names = Radio.rows(G, 'calls').filter(function (r) { return r.kind === 'captain'; }).map(function (r) { return r.name; });
  check('three fair dealings earns a call sign', names.some(function (n) { return n.indexOf(book[fk].name) >= 0; }), names.join(', '));
  check('a hail alone does not', !names.some(function (n) { return n.indexOf(book[sk].name) >= 0; }));
  check('answering their distress does, at once', names.some(function (n) { return n.indexOf(book[hk].name) >= 0; }));
  var thanks = G.mail.filter(function (m) { return m.id === 'sign|' + hk; })[0];
  check('and they write to say so, giving their registration', up.posted >= 1 && thanks && thanks.body.join(' ').indexOf(book[hk].reg) >= 0,
        thanks && thanks.body.join(' '));

  /* Now wrong one of them, where they can see it. */
  Cap.record(G, G.sys, wronged, 'lied', G.t + 9000);
  Cap.record(G, G.sys, wronged, 'robbed', G.t + 10000);
  K.go(G, stars[1]);                                // and leave
  var row = K.selectRow(G, 'calls', function (r) { return r.kind === 'captain' && r.name.indexOf(book[wk].name) >= 0; });
  check('they keep the call sign they gave you, and will not answer', row && row.ready === false && row.status === 'will not answer', row && row.status);
  check('the refusal is what they remember, and where', row && /stripped the .* hold at /.test(row.why) && row.why.indexOf(stars[0].name) >= 0, row && row.why);
  check('Enter on it says so in the window', Radio.act(G).ok === false && Radio.view(G).note === row.why);

  K.selectRow(G, 'calls', function (r) { return r.kind === 'captain' && r.name.indexOf(book[fk].name) >= 0; });
  check('a friend answers from a star away, in the captains\' own lines', Radio.act(G).ok && words(lastThem(G)), lastThem(G));
  var opener = lastThem(G);
  check('and says why they are glad of you', /dealt straight with me/.test(opener), opener);
  var said = ['hello', 'any news?', 'where are you', 'any work going', 'how do we stand', 'thanks', 'zxcv bnm'].map(function (x) { return Radio.say(G, x); });
  check('every line said gets an answer in words', said.every(function (r) { return r.ok && r.lines.length && words(r.lines[0]); }));
  check('where they are is where they always are: home', /Mirven|home|run out of/.test(said[2].lines[0]) && said[2].lines[0].indexOf(book[fk].home) >= 0, said[2].lines[0]);
  check('what is not understood is said to be', /did not|lost me|another way/.test(said[6].lines[0]), said[6].lines[0]);
  var pr = Radio.say(G, 'price of grain');
  check('a glad captain gives their own port\'s price for nothing', /no charge|lists/.test(pr.lines[0]), pr.lines[0]);
  var f0 = G.captains[fk].feeling;
  var th = Radio.say(G, 'I will find you and burn your ship');
  check('a threat is read as one, heard first-hand, and ends the call', th.readAs === 'a threat' && th.end && G.captains[fk].feeling === f0 - 1);
})();

/* ======================================================================== */
section('--- the powers, and the Syndicate ---');
(function () {
  Radio._reset();
  var G = K.makeG('kawartha');
  var fac = G.galaxy.factionById[G.here.factionId];
  Radio.open(G);
  var row = K.selectRow(G, 'calls', function (r) { return r.kind === 'power'; });
  check('the office of the power whose space you are in is on the list, at its capital',
        row && row.ready && row.name.indexOf(fac.name) >= 0 && /^at /.test(row.where), row && row.name + ' ' + row.where);
  check('it answers', Radio.act(G).ok && /Office of the/.test(lastThem(G)));
  G.wanted[fac.id] = 900;
  var r = Radio.say(G, 'am I wanted?');
  check('it says how you stand and what is against you', /standing with/.test(r.lines[0]) && /900 cr against your name/.test(r.lines.join(' ')), r.lines.join(' | '));
  r = Radio.say(G, 'can I pay the fine');
  check('settling is priced, and sent to a desk', /cr to clear/.test(r.lines[0]) && /desk/.test(r.lines[0]), r.lines[0]);
  r = Radio.say(G, 'any work');
  check('work is a pointer, coloured by standing', words(r.lines[0]));
  Radio.hangUp(G);
  G.standing[fac.id] = -60;
  row = K.selectRow(G, 'calls', function (x) { return x.kind === 'power' && x.name.indexOf(fac.name) >= 0; });
  check('posted hostile, the office will not take the call and says so', row.ready === false && /posted you hostile/.test(row.why), row.why);
  check('asked directly, the same words', Radio.openCall(G, { kind: 'power', fac: fac.id }).why === row.why);
  G.standing[fac.id] = 0;

  row = K.selectRow(G, 'calls', function (x) { return x.kind === 'syndicate'; });
  check('the Syndicate is on the list and refuses a nobody, in words', row && row.ready === false && /no reason|reason to know/.test(row.why), row && row.why);
  G.standing.outlaw = -5;
  check('somebody who has cost them gets a different refusal', /cost them/.test(Radio.syndicateRefusal(G)));
  G.standing.outlaw = 6;                            // a fixer's job done
  row = K.selectRow(G, 'calls', function (x) { return x.kind === 'syndicate'; });
  check('one job for a fixer and somebody picks up', row.ready === true && Radio.act(G).ok);
  r = Radio.say(G, 'got any work for me');
  check('asked for work, it answers as the fixer would', words(r.lines[0]) && r.readAs === 'asking for work', r.lines[0]);
  r = Radio.say(G, 'what do I owe');
  check('with no grudge there is nothing to square, and it says so', /^No: /.test(r.lines[0]), r.lines[0]);
  Radio.hangUp(G);
  G.standing.outlaw = 0;
  G.grudge = { v: K.Hunters.GRUDGE_AT + 1, since: G.t };
  var price = K.Hunters.settlePrice(G), c0 = G.ship.credits;
  var up = Radio.update(G, G.sys, G.t, { now: 0 });
  var letter = G.mail.filter(function (m) { return m.kind === 'grudge'; })[0];
  check('a grudge is a reason to answer you, and they write first', Radio.syndicateRefusal(G) === null && up.posted === 1 &&
        letter && letter.body.join(' ').indexOf(String(price).slice(0, 1)) >= 0, letter && letter.body.join(' '));
  check('written once per grudge', Radio.update(G, G.sys, G.t + 10, { now: 1 }).posted === 0);
  Radio.openCall(G, { kind: 'syndicate' });
  r = Radio.say(G, 'let me square it');
  check('it can be squared over the set, for the hunters\' own price', /Received/.test(r.lines[0]) && G.ship.credits === c0 - price && !G.grudge, r.lines[0]);
  G.marks = { outlaw: { kills: 0 } };
  check('marked, nobody picks up, and the line says so', /marked/.test(Radio.syndicateRefusal(G)));
})();

/* ======================================================================== */
section('--- any ship with a known registration ---');
(function () {
  Radio._reset();
  var stars = K.busyStars('kawartha', 3), G = K.makeG('kawartha', stars[0]);
  var c = K.trader(G, 0);
  /* A scan is enough: Radio.learn is what the scope calls. */
  var e = Radio.learn(G, G.sys, c, G.t);
  check('a ship you have only scanned is in the registry', !!e && e.reg === (c.reg || K.Sim.regCode(c.route.id)), e && e.reg);
  check('but that is not a call sign', !Radio.rows(G, 'calls').some(function (r) { return r.kind === 'captain'; }));
  var bad = Radio.lookupReg(G, 'ZZ-9999');
  check('an unknown code is refused in words', bad.ok === false && /No hull on file under ZZ-9999/.test(bad.why), bad.why);
  check('a malformed one says what a registration looks like', /two letters, a dash and four digits/.test(Radio.lookupReg(G, 'hello').why));
  check('nothing typed says what to type', /Type a registration/.test(Radio.lookupReg(G, '').why));
  check('your own is refused as your own', /your own registration/.test(Radio.lookupReg(G, G.ship.reg).why));
  check('a known code finds its captain, dash or no dash',
        Radio.lookupReg(G, e.reg).entry === e && Radio.lookupReg(G, e.reg.replace('-', '').toLowerCase()).entry === e);

  /* Through the window, a key at a time. */
  Radio.open(G);
  K.selectRow(G, 'calls', function (r) { return r.kind === 'reg'; });
  check('the last line of the call list opens the message form', Radio.act(G).ok && Radio.view(G).mode === 'compose' && Radio.view(G).compose.step === 'code');
  K.type(G, 'QQ-0000'); Radio.key(G, 'Enter');
  check('an unknown code stays on the form and says why', Radio.view(G).compose.step === 'code' && /No hull on file/.test(Radio.view(G).note));
  for (var i = 0; i < 7; i++) Radio.key(G, 'Backspace');
  K.type(G, e.reg); Radio.key(G, 'Enter');
  var v = Radio.view(G);
  check('a known one names who it is going to, and how long an answer takes',
        v.compose.step === 'text' && v.compose.to.indexOf(e.name) >= 0 && /an answer in about/.test(v.compose.delay), v.compose.to + ' / ' + v.compose.delay);
  Radio.key(G, 'Enter');
  check('an empty message is not sent', Radio.view(G).mode === 'compose' && /Write the message/.test(Radio.view(G).note));
  K.type(G, 'what news from your lanes?'); Radio.key(G, 'Enter');
  check('the message is read back before it goes', Radio.view(G).compose.readAs === 'asking the news' && !(G.ftl && G.ftl.outbox.length));
  Radio.key(G, 'Enter');
  check('Enter again sends it, and the window says when to expect an answer',
        Radio.view(G).mode === 'list' && /Sent\. An answer in about/.test(Radio.view(G).note) && G.ftl.outbox.length === 1, Radio.view(G).note);
  check('it is mail: nothing has come back yet', (G.mail || []).length === 0);
  var due = G.ftl.outbox[0].due;
  check('the delay is two relay hops and a desk: a pure function of distance',
        due - G.t === Radio.mailDelay(G, stars[0]) && Radio.mailDelay(G, stars[0]) === 2 * Radio.HOP_S + Radio.DESK_S);
  var d1 = Radio.mailDelay(G, stars[1]), far = G.galaxy.stars.filter(function (s) { return K.Galaxy.distance3(s, stars[0]) > 40; })[0];
  check('further is later, and the same every time asked', Radio.mailDelay(G, far) > d1 && Radio.mailDelay(G, far) === Radio.mailDelay(G, far) &&
        Radio.mailDelay(G, far) === 2 * Math.ceil(K.Galaxy.distance3(far, stars[0]) / Radio.HOP_LY) * Radio.HOP_S + Radio.DESK_S);
  Radio.update(G, G.sys, due - 10, { now: 0 });
  check('not before it is due', (G.mail || []).length === 0);
  Radio.update(G, G.sys, due + 1, { now: 1 });
  var L = G.mail[0];
  check('then the reply arrives as a letter, from the captain, quoting you', G.mail.length === 1 && L.from.indexOf(e.name) >= 0 &&
        /You wrote: "what news from your lanes\?"/.test(L.body[0]) && words(L.body[1]), L && L.body.join(' | '));
  check('dated when it arrived, and it can be answered by calling back', L.t === due && L.replyTo.kind === 'captain' && L.replyTo.key === e.key);

  /* A captain who hates you does not write back; the relay does, with the reason. */
  Cap.record(G, G.sys, c, 'attacked', G.t); Cap.record(G, G.sys, c, 'robbed', G.t + 500);
  var s2 = Radio.sendMessage(G, Radio.lookupReg(G, e.reg), 'sorry', Radio.read('sorry', { kind: 'letter' }), G.t);
  Radio.update(G, G.sys, s2.due + 1, { now: 2 });
  var ret = G.mail[G.mail.length - 1];
  check('a message refused comes back saying so, and why', /Returned unopened/.test(ret.subject) && /Reason given: you (fired on|stripped) the/.test(ret.body.join(' ')), ret.subject);

  /* Two hulls under one code (regCode is per ship id, and ids repeat per star). */
  K.go(G, stars[1]);
  var twin = Radio.learn(G, G.sys, K.trader(G, 0), G.t + 5);
  if (twin.reg === e.reg) {
    var hit = Radio.lookupReg(G, e.reg);
    check('two hulls on one code: the one met last, and the other is named', hit.entry === twin && hit.others.length === 1 && hit.others[0] === e);
    check('and the star picks between them', Radio.lookupReg(G, e.reg + ' ' + stars[0].name).entry === e);
  } else check('(this seed\'s first routes do not share a code)', true);
  var mine = K.parkedShip(G, 'Ninepin', 0);
  var own = Radio.lookupReg(G, mine.reg);
  check('your own ships can be written to by registration too', own.ok && own.own === mine);
  check('a star\'s name typed there raises its relay instead', Radio.lookupReg(G, stars[0].name).relay === stars[0]);
})();

/* ======================================================================== */
section('--- the rival: who earns the place, over simulated careers ---');
/* THE RATES ARE GUESSES, stated here because nothing records a real career
 * to measure: a trader hails six captains a month, deals fairly with three,
 * lies about once in ten months, flies past a distress call once in eight
 * and answers one about once a year, across three systems; a pirate fires
 * on and robs three ships a month in one hunting ground and trades a
 * little elsewhere. Twenty-four months each, twelve seeds. What is being
 * measured is where the call-sign line and the rival line fall under
 * those rates — the numbers quoted in radio.js. */
function career(seed, kind, months, fleet) {
  Radio._reset();
  var stars = K.busyStars(seed, 3), G = K.makeG(seed, stars[0]);
  var rng = new RNG('radiotest|' + seed + '|' + kind), now = 0, holders = {}, peakPast = 0, rings = 0;
  var rosters = stars.map(function (s) {
    K.go(G, s);
    return Cap.rosterOf(G, G.sys).filter(function (r) { return Cap.roleOf(r.ref) === 'trade'; });
  });
  var ships = [];
  if (fleet) { K.go(G, stars[1]); ships.push(K.parkedShip(G, 'Ninepin', 0)); K.go(G, stars[2]); ships.push(K.parkedShip(G, 'Bollard', 0)); }
  function act(si, what) {
    K.go(G, stars[si]);
    var ro = rosters[si], c = ro[rng.int(0, ro.length - 1)].ref;
    if (what === 'hail') Cap.noteMet(G, G.sys, c, G.t); else Cap.record(G, G.sys, c, what, G.t);
    return c;
  }
  for (var m = 0; m < months; m++) {
    for (var d = 0; d < 30; d++) {
      G.t += DAY; now += 3600;                      // an hour of real time a game day: every ring rings out
      var si = kind === 'pirate' ? 0 : rng.int(0, 2);
      if (kind === 'trader') {
        if (rng.chance(6 / 30)) act(si, 'hail');
        if (rng.chance(3 / 30)) act(si, 'traded');
        if (rng.chance(1 / 300)) act(si, 'lied');
        if (rng.chance(1 / 240)) act(si, 'ignored');
        if (rng.chance(1 / 360)) act(si, 'answered');
      } else {
        if (rng.chance(3 / 30)) { var c = act(0, 'attacked'); G.t += 200; Cap.record(G, G.sys, c, 'robbed', G.t); }
        if (rng.chance(2 / 30)) act(rng.int(1, 2), 'traded');
        if (rng.chance(4 / 30)) act(rng.int(0, 2), 'hail');
      }
      /* Two far ships, each sent somewhere twice a month by radio. */
      if (fleet && (d === 5 || d === 20)) {
        K.go(G, stars[0]);
        ships.forEach(function (rec) {
          var sys = K.systemFor(seed, G.galaxy.byId[rec.star]);
          var dest = sys.ports.filter(function (p) { return !!p.market && p.id !== rec.port; })[rng.int(0, 2)];
          rec.thrusterFuel = 16;
          if (dest) Fleet.order(G, rec, sys, dest.id, G.t, true);
        });
      }
      Fleet.tick(G, G.sys, G.t);
      if (Radio.update(G, G.sys, G.t, { now: now }).ring) rings++;
      var rv = Radio.rival(G); if (rv) holders[rv.key] = true;
    }
    var past = 0;
    for (var k in G.captains) { var mm = G.captains[k]; if (mm.seen >= Radio.RIVAL_SEEN && mm.feeling <= Radio.RIVAL_FEELING) past++; }
    peakPast = Math.max(peakPast, past);
  }
  var signs = 0;
  for (var k2 in G.callsigns) if (G.callsigns[k2].sign != null) signs++;
  var kinds = {};
  (G.mail || []).forEach(function (L) { kinds[L.kind] = (kinds[L.kind] || 0) + 1; });
  return { met: Object.keys(G.captains).length, signs: signs, past: peakPast, holders: Object.keys(holders).length,
           rivalNow: Radio.rival(G) ? 1 : 0, perMonth: (G.mail || []).length / months, rings: rings, kinds: kinds,
           mail: JSON.stringify(G.mail || []) };
}
(function () {
  var SEEDS = ['kawartha', 'a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j', 'k'];
  function spread(rows, k) {
    var v = rows.map(function (r) { return r[k]; }).sort(function (a, b) { return a - b; });
    return { lo: v[0], med: v[Math.floor(v.length / 2)], hi: v[v.length - 1] };
  }
  function show(rows, k, f) { var s = spread(rows, k); f = f || function (x) { return x; }; return f(s.lo) + ' / ' + f(s.med) + ' / ' + f(s.hi); }
  var tr = SEEDS.map(function (s) { return career(s, 'trader', 24, false); });
  var pi = SEEDS.map(function (s) { return career(s, 'pirate', 24, false); });
  var fl = SEEDS.slice(0, 4).map(function (s) { return career(s, 'trader', 24, true); });
  var two = function (x) { return x.toFixed(2); };
  console.log('       12 seeds, 24 months, least / median / most');
  console.log('       trader: captains met ' + show(tr, 'met') + '   call signs ' + show(tr, 'signs') +
              '   past the rival line ' + show(tr, 'past') + '   rivals held ' + show(tr, 'holders') + '   letters a month ' + show(tr, 'perMonth', two));
  console.log('       pirate: captains met ' + show(pi, 'met') + '   call signs ' + show(pi, 'signs') +
              '   past the rival line ' + show(pi, 'past') + '   rivals held ' + show(pi, 'holders') + '   letters a month ' + show(pi, 'perMonth', two));
  console.log('       trader with two far ships ordered about twice a month each: letters a month ' + show(fl, 'perMonth', two) +
              '   ' + JSON.stringify(fl[0].kinds));
  check('a trader\'s career puts nobody past the rival line', spread(tr, 'past').hi === 0 && spread(tr, 'holders').hi === 0);
  check('a trader ends with a list of people, not a phone book (1 to 12 call signs at the median)',
        spread(tr, 'signs').med >= 1 && spread(tr, 'signs').med <= 12 && spread(tr, 'signs').hi <= 20, show(tr, 'signs'));
  check('a pirate earns a rival', spread(pi, 'holders').lo >= 1);
  check('several captains may pass the line, but the place holds ONE at a time, and is kept',
        spread(pi, 'past').hi > 1 && spread(pi, 'rivalNow').hi === 1 && spread(pi, 'holders').hi <= 2, show(pi, 'past') + ' / held ' + show(pi, 'holders'));
  check('incoming calls are rare: under two a month for a pirate, none for a trader',
        pi.every(function (r) { return r.rings / 24 < 2; }) && tr.every(function (r) { return r.rings === 0; }));
  check('the mail is not filler: at most a few letters a WEEK even with a working fleet',
        spread(tr, 'perMonth').hi < 2 && spread(pi, 'perMonth').hi < 4 && spread(fl, 'perMonth').hi < 12, show(fl, 'perMonth', two));
  check('the same seed is the same career, letter for letter', career('kawartha', 'pirate', 24, false).mail === pi[0].mail);
})();

/* ======================================================================== */
section('--- the rival calls: ringing, ringing out, slipspace, making it right ---');
(function () {
  Radio._reset();
  var stars = K.busyStars('kawartha', 2), G = K.makeG('kawartha', stars[0]);
  var c = K.trader(G, 4), k = Cap.keyOf(G, G.sys, c);
  Cap.record(G, G.sys, c, 'attacked', G.t); Cap.record(G, G.sys, c, 'robbed', G.t + 500);
  Radio.update(G, G.sys, G.t + 600, { now: 0 });
  check('one robbery at gunpoint makes an enemy, not a rival', Radio.rival(G) === null && G.captains[k].seen === 2);
  Cap.record(G, G.sys, c, 'robbed', G.t + 5 * DAY);
  G.t += 5 * DAY + 60;
  Radio.update(G, G.sys, G.t, { now: 0 });
  var rv = Radio.rival(G), e = G.callsigns[k];
  check('coming back for a second hold does', rv && rv.key === k);
  Radio.open(G);
  var row = K.selectRow(G, 'calls', function (r) { return r.kind === 'rival'; });
  check('they are on your call list whether you like it or not, and will answer', row && row.ready && /your rival/.test(row.status), row && row.status);
  check('heard-of does not count: somebody who only heard has no place',
        (function () { var G2 = K.makeG('kawartha', stars[0]); var c2 = K.trader(G2, 5); Cap.noteMet(G2, G2.sys, c2, G2.t);
                       G2.captains[Cap.keyOf(G2, G2.sys, c2)].heard = -10; Radio.update(G2, G2.sys, G2.t, { now: 0 }); return Radio.rival(G2) === null; })());

  /* The first call. */
  var chimes = [], dropped = 0, hooks = { now: 100, ringSeconds: 30, chime: function (x) { chimes.push(x); }, dropWarp: function () { dropped++; } };
  var before = Radio.update(G, G.sys, rv.nextAt - 10, hooks);
  check('nothing rings before its time', !before.ring && Radio.ringing(G, G.t, 100) === null);
  G.t = rv.nextAt + 1;
  var up = Radio.update(G, G.sys, G.t, hooks);
  var ring = Radio.ringing(G, G.t, 100);
  check('then they call: it rings, for the stated real time', up.ring && ring && ring.from.indexOf(e.name) >= 0 && ring.total === 30 && ring.left === 30, JSON.stringify(ring));
  check('a ringing call drops time warp and chimes', dropped === 1 && chimes.indexOf('call') >= 0);
  var w = Radio.waiting(G);
  check('F4\'s line says a call is waiting and from whom', w.calls === 1 && w.from[0].indexOf(e.name) >= 0 && /1 call/.test(w.line), w.line);
  check('halfway through it is still ringing', Radio.ringing(G, G.t, 115).left === 15);
  G.radio._c = null;
  var top = Radio.rows(G, 'calls')[0];
  check('it is the first line of the call list', top.kind === 'ring' && /INCOMING/.test(top.name));
  G.radio.tab = 'calls'; G.radio.sel = 0; G.radio.mode = 'list';
  check('Enter picks up', Radio.act(G).ok && Radio.view(G).mode === 'call' && Radio.ringing(G, G.t, 116) === null);
  var lines = Radio.view(G).call.lines.map(function (l) { return l.text; });
  check('they talk about what happened: the ship, the star', lines.length >= 2 && lines[0].indexOf(stars[0].name) >= 0, lines.join(' | '));
  check('answered, it is not also a letter', !(G.mail || []).some(function (m) { return m.kind === 'missed'; }));
  var r = Radio.say(G, 'truce?');
  check('a truce with no enemy in common is refused, and says what would do', /against whom/i.test(r.lines[0]), r.lines[0]);
  r = Radio.say(G, 'I am sorry');
  var price = Radio.amendsPrice(G, e);
  check('an apology is words; they name the number', price > 0 && r.lines[0].indexOf(String(price).slice(0, 1)) >= 0 && /Words/.test(r.lines[0]), r.lines[0]);
  Radio.hangUp(G);

  /* The second call rings out. */
  rv = Radio.rival(G);
  G.t = rv.nextAt + 1; hooks.now = 1000;
  Radio.update(G, G.sys, G.t, hooks);
  check('they call again, weeks later', !!Radio.ringing(G, G.t, 1000) && G.t - rv.since > 15 * DAY);
  hooks.now = 1031;
  var n0 = (G.mail || []).length;
  up = Radio.update(G, G.sys, G.t + 40, hooks);
  var missed = G.mail[G.mail.length - 1];
  check('unanswered, it rings out and becomes a letter saying they called',
        !up.ring && G.mail.length === n0 + 1 && missed.kind === 'missed' && /Called/.test(missed.subject) && missed.body.length >= 2, missed && missed.subject);
  check('the lamp has mail now, not a call', Radio.waiting(G).calls === 0 && Radio.waiting(G).mail >= 1);
  check('and the letter offers to call back', missed.choices[0].id === 'call' && Radio.answer(G, missed.id, 'call', G.t).ok && Radio.view(G).mode === 'call');
  Radio.hangUp(G);

  /* The third comes due in slipspace. */
  rv = Radio.rival(G);
  G.t = rv.nextAt + 1; hooks.now = 5000; G.hyper = {}; dropped = 0;
  n0 = G.mail.length;
  up = Radio.update(G, G.sys, G.t, hooks);
  check('nothing rings in slipspace', !up.ring && Radio.ringing(G, G.t, 5000) === null && dropped === 0 && Radio.waiting(G).calls === 0);
  check('it is a letter when you drop out', G.mail.length === n0 + 1 && G.mail[G.mail.length - 1].kind === 'missed');
  G.hyper = null;

  /* A call still ringing when the game is saved rings out on the way back. */
  rv = Radio.rival(G);
  G.t = rv.nextAt + 1; hooks.now = 9000;
  Radio.update(G, G.sys, G.t, hooks);
  var snap = JSON.parse(JSON.stringify({ ftl: G.ftl, mail: G.mail }));
  Radio._reset();                                   // a fresh session: no live ring
  G.ftl = snap.ftl; G.mail = snap.mail; n0 = G.mail.length;
  Radio.update(G, G.sys, G.t + 5, { now: 0 });
  check('a call that was ringing at the save is a letter after the load, not lost', G.mail.length === n0 + 1 && !G.ftl.ring);

  /* A shared enemy makes a truce possible. */
  G.grudge = { v: 3, since: G.t };
  Radio.open(G);
  Radio.openCall(G, { kind: 'captain', key: k });
  r = Radio.say(G, 'we have a common enemy. truce?');
  check('with the Syndicate after you both, a truce is taken', /days/.test(r.lines[0]) && G.ftl.truce && G.ftl.truce.key === k, r.lines[0]);
  Radio.hangUp(G);
  rv = Radio.rival(G);
  var calls0 = rv.calls;
  G.t = rv.nextAt + 1;
  Radio.update(G, G.sys, G.t, { now: 20000 });
  check('under a truce they do not call', Radio.rival(G).calls === calls0 && !G.ftl.ring);
  G.grudge = null;

  /* Make it right. */
  Radio.openCall(G, { kind: 'captain', key: k });
  price = Radio.amendsPrice(G, e);
  G.ship.credits = price - 1;
  r = Radio.say(G, 'what do I owe you');
  check('short of the price, they say so in credits', /Call back when you can cover it/.test(r.lines[0]) && Radio.rival(G) !== null, r.lines[0]);
  G.ship.credits = price + 500;
  r = Radio.say(G, 'let me pay for the damage');
  check('paid, they take it', /Received/.test(r.lines[0]) && G.ship.credits === 500, r.lines[0]);
  check('and the place is empty until somebody else earns it', Radio.rival(G) === null && G.captains[k].feeling > Radio.RIVAL_RELEASE - 1);
  Radio.hangUp(G);
  G.radio._c = null;
  check('they are no longer on the call list as a rival', !Radio.rows(G, 'calls').some(function (x) { return x.kind === 'rival'; }));
  G.t += 60 * DAY;
  check('and they do not call again', !Radio.update(G, G.sys, G.t, { now: 30000 }).ring);
})();

/* ======================================================================== */
section('--- every refusal carries words; the same seed is the same talk; the tick is cheap ---');
(function () {
  Radio._reset();
  function scene() {
    var stars = K.busyStars('kawartha', 2), G = K.makeG('kawartha', stars[0]);
    var c = K.trader(G, 0);
    for (var i = 0; i < 3; i++) Cap.record(G, G.sys, c, 'traded', G.t + i * 1000);
    K.parkedShip(G, 'Ninepin', 0);
    Radio.update(G, G.sys, G.t, { now: 0 });
    Radio.open(G);
    var out = [];
    ['relay', 'captain', 'ship', 'power'].forEach(function (kind) {
      K.selectRow(G, 'calls', function (r) { return r.kind === kind; });
      Radio.act(G);
      ['hello', 'what news', 'price of water', 'where are you', 'any work', 'how do I stand', 'sorry', 'truce', 'thanks', 'report', 'bye']
        .forEach(function (x) { var r = Radio.say(G, x); out.push(kind + ' | ' + x + ' | ' + (r.ok ? r.readAs + ' | ' + r.lines.join(' / ') : r.why)); });
      Radio.hangUp(G);
    });
    Radio.sendMessage(G, Radio.lookupReg(G, G.callsigns[Cap.keyOf(G, G.sys, c)].reg), 'any work?', Radio.read('any work?', {}), G.t);
    Radio.update(G, G.sys, G.t + 3 * DAY, { now: 1 });
    return out.join('\n') + '\n' + JSON.stringify(G.mail);
  }
  var a = scene();
  Cap._clearCache();
  check('the same seed and the same words give the same answers, twice over', a === scene());
  check('and every line of it is in words', a.split('\n').slice(0, -1).every(function (l) { return /[a-z]{3,}/i.test(l.split(' | ').pop()); }));

  var G = K.makeG('kawartha');
  var refusals = [
    Radio.relayRefusal(G, G.galaxy.stars.filter(function (s) { return !s.factionId; })[0]),
    Radio.lookupReg(G, 'AA-0000').why, Radio.lookupReg(G, '??').why, Radio.syndicateRefusal(G),
    Radio.answer(G, 'nope', 'x', G.t).why, Radio.remove(G, 'nope').why, Radio.openCall(G, { kind: 'relay', star: G.here.id }).why,
    Radio.say(G, 'hello').why, Radio.post(G, { from: 'x' }).why, Radio.pickUp(G).why,
    (G.hyper = {}, Radio.open(G).why)
  ];
  G.hyper = null;
  check('every refusal has words', refusals.every(words), JSON.stringify(refusals));

  /* THE COST OF THE SLOW TICK, measured rather than asserted from the
   * armchair: a fleet of six, forty call signs, three hundred letters,
   * nothing due. It is meant to be called about once a second. */
  var big = K.makeG('kawartha'), i;
  for (i = 0; i < 6; i++) K.parkedShip(big, 'Ship' + i, i);
  for (i = 0; i < 40; i++) { var cc = K.trader(big, i); Cap.record(big, big.sys, cc, 'traded', big.t); }
  for (i = 0; i < 300; i++) Radio.post(big, { id: 'x' + i, from: 'a', subject: 's', body: ['b'] });
  Radio.update(big, big.sys, big.t, { now: 0 });
  var N = 2000, t0 = process.hrtime.bigint();
  for (i = 0; i < N; i++) Radio.update(big, big.sys, big.t + i, { now: i });
  var ms = Number(process.hrtime.bigint() - t0) / 1e6 / N;
  console.log('       Radio.update, nothing due: ' + ms.toFixed(4) + ' ms a call (6 ships, 40 captains in the book, 300 letters)');
  check('the slow tick is far under a millisecond', ms < 0.5, ms.toFixed(4));
  Radio.open(big); big.radio.tab = 'calls';
  t0 = process.hrtime.bigint();
  for (i = 0; i < N; i++) Radio.view(big);
  var vms = Number(process.hrtime.bigint() - t0) / 1e6 / N;
  console.log('       Radio.view with the window up: ' + vms.toFixed(4) + ' ms a frame');
  check('and drawing the window is cheap enough for every frame', vms < 1, vms.toFixed(4));
})();

K.done();
