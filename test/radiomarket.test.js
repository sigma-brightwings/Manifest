/* radiomarket.test.js — what the FTL radio can tell you about a market and
 * its lanes (2026-12-23).
 *
 * Astra: "ftl radio needs some more commands like "what is in demand
 * there?" for the most scarce commodity (or what is priced the highest for
 * each incoming unit) and just, more actual details you can get off other
 * ships or stations".
 *
 * So, on real systems out of the generator:
 *  - "what is in demand" is read as such, costs a relay the same as a
 *    price, and answers with the scarcest goods, best port each, ranked by
 *    what the port pays over the good's usual price — and the dearest good
 *    by the tonne on its own line when the list did not name it;
 *  - "what is cheap" is the other side: the goods sold furthest under;
 *  - the lanes (traffic, patrols, pirates, who governs) come free;
 *  - a port asked about by name says what it is, whose flag, what it makes;
 *  - your own ship alongside a port reads you that port's board, free;
 *  - and naming a good beside "demand" is still just its price.
 */
'use strict';
var K = require('./radiokit.js');
var Radio = K.Radio, check = K.check, section = K.section, E = global.Economy;

function lastThem(G, n) {
  var l = Radio.view(G).call.lines.filter(function (x) { return x.who === 'them'; });
  return l.slice(l.length - (n || 1)).map(function (x) { return x.text; });
}
function openRow(G, kind, test) {
  var row = K.selectRow(G, 'calls', function (r) { return r.kind === kind && (!test || test(r)); });
  return row ? Radio.act(G) : { ok: false, why: 'no such row' };
}
function themSince(G, k) {
  return Radio.view(G).call.lines.slice(k).filter(function (x) { return x.who === 'them'; }).map(function (x) { return x.text; });
}

section('--- reading the new questions ---');
(function () {
  var c = { kind: 'relay', places: [{ id: 'p2', name: 'Harrow Station' }], people: [] };
  [['what is in demand there?', 'demand'], ['what sells best', 'demand'], ['what are they short of', 'demand'],
   ['what should I bring', 'demand'], ['what is cheap', 'supply'], ['what do they sell', 'supply'],
   ['any bargains?', 'supply'], ['is it safe there', 'traffic'], ['any pirates about?', 'traffic'],
   ['how busy are the lanes', 'traffic'], ['who runs the place', 'traffic']].forEach(function (p) {
    var r = Radio.read(p[0], c);
    check('"' + p[0] + '" is ' + p[1], r.intent === p[1], r.intent + ' / ' + r.readAs);
  });
  var r = Radio.read('is there demand for grain', c);
  check('a good named beside "demand" is that good\'s price', r.intent === 'price' && r.slots.commodity.id === 'grain', r.readAs);
  r = Radio.read('what is in demand at Harrow Station', c);
  check('a port named narrows it to that port, and says so', r.intent === 'demand' && r.readAs === 'asking what is in demand at Harrow Station', r.readAs);
  check('the old price phrasings did not move', Radio.read('what are they paying for ore', c).intent === 'price' &&
        Radio.read('is water dear at the moment', c).intent === 'price' && Radio.read('what does it sell for there', c).intent === 'price');
  /* FOUND BY REVIEW (2026-12-23): lines that read right before these
   * intents existed and were taken over by their descriptive anchors.
   * Each must read as it did; the new intents give way to any act. */
  [['any work for a pirate hunter', 'captain', 'work'], ['any patrol jobs', 'captain', 'work'],
   ['i need work hunting raiders', 'captain', 'work'], ['any work dodging the police', 'syndicate', 'work'],
   ['is there a warrant out for me with the police', 'power', 'standing'],
   ['does the government have a warrant on me', 'power', 'standing'],
   ['where are you, is it safe there', 'captain', 'where'], ['sorry for the trouble on the lanes', 'captain', 'apologise'],
   ['i offer a truce, the lanes are dangerous enough', 'captain', 'truce'], ['any battle on the lanes', 'relay', 'war'],
   ['is it safe, with the war on', 'relay', 'war'], ['much obliged, that was the best price', 'captain', 'thank'],
   ['thanks, good to know what is cheap', 'relay', 'thank'], ['thanks for the tip on the pirates', 'captain', 'thank'],
   ['grateful for the warning about the raiders', 'captain', 'thank'], ['any rumours of pirates', 'relay', 'news'],
   ['what is water selling for, and is it safe', 'relay', 'price'], ['i am looking for work, the lanes are quiet', 'captain', 'work']
  ].forEach(function (p) {
    var r = Radio.read(p[0], { kind: p[1], places: [], people: [] });
    check('"' + p[0] + '" is still ' + p[2], r.intent === p[2], r.intent);
  });
  /* And phrasings of the new questions the first anchors missed. */
  [['what is priced the highest', 'demand'], ['what are they paying the most for', 'demand'],
   ['what fetches the most', 'demand'], ['what is in short supply', 'demand'], ['what are they low on', 'demand'],
   ['what do they want', 'demand'], ['hello, what is in demand?', 'demand'], ['what do they have too much of', 'supply'],
   ['what do they produce', 'supply'], ['what is low priced', 'supply'], ['no pirates out there?', 'traffic'],
   ['is it not safe there?', 'traffic']].forEach(function (p) {
    var r = Radio.read(p[0], c);
    check('"' + p[0] + '" is ' + p[1], r.intent === p[1], r.intent + ' / ' + r.readAs);
  });
  check('every new intent has prototypes for the model', ['demand', 'supply', 'traffic'].every(function (k) { return (Radio.PROTOTYPES[k] || []).length >= 3; }));
})();

section('--- a relay: what is in demand, what is cheap, the lanes ---');
(function () {
  Radio._reset();
  var stars = K.busyStars('kawartha', 2), G = K.makeG('kawartha', stars[0]);
  G.charted[stars[1].id] = true;
  Radio.open(G);
  check('the far relay opens', openRow(G, 'relay', function (r) { return r.where === stars[1].name; }).ok);
  var sys = K.systemFor('kawartha', stars[1]);
  var hints = Radio.view(G).call.hints.join(' | ');
  check('the hints offer the new questions', /in demand/.test(hints) && /cheap/.test(hints) && /safe/.test(hints), hints);

  var before = G.ship.credits, k = Radio.view(G).call.lines.length;
  var r = Radio.say(G, 'what is in demand there?');
  var said = themSince(G, k);
  check('demand is read as demand', r.readAs === 'asking what is in demand', r.readAs);
  check('and costs what a price costs', G.ship.credits === before - Radio.PRICE_FEE, before - G.ship.credits);
  /* The truth to check against: every listed good, its best sell ratio. */
  var best = {}, dear = null;
  sys.ports.forEach(function (p) {
    if (!p.market || !p.market.rows) return;
    for (var cid in p.market.rows) {
      var com = E.BY_ID[cid];
      if (!com || com.waste || com.contraband || !com.base) continue;
      var q = E.price(p, cid, G.t);
      if (!q || q.sell == null) continue;
      if (!best[cid] || q.sell / com.base > best[cid].r) best[cid] = { r: q.sell / com.base, port: p.name, name: com.name };
      if (!dear || q.sell > dear.v) dear = { v: q.sell, name: com.name };
    }
  });
  var ranked = Object.keys(best).map(function (k2) { return best[k2]; }).sort(function (a, b) { return b.r - a.r; });
  console.log('       ' + said.join('\n       '));
  check('the first line is the scarcest good in the system, at its best port',
        said[0].toLowerCase().indexOf(ranked[0].name.toLowerCase()) >= 0 && said[0].indexOf(ranked[0].port) >= 0, said[0]);
  check('three goods, in order of scarcity', [0, 1, 2].every(function (i) { return said[i].toLowerCase().indexOf(ranked[i].name.toLowerCase()) >= 0; }));
  check('with credits a tonne and how far over the usual', /\d cr a tonne, \d+% over the usual/.test(said[0]), said[0]);
  var inTop = ranked.slice(0, 3).some(function (x) { return x.name === dear.name; });
  check('the dearest by the tonne is named too, when the list did not name it',
        inTop || said.some(function (l) { return /^Dearest by the tonne: /.test(l) && l.toLowerCase().indexOf(dear.name.toLowerCase()) >= 0; }),
        dear.name + ' / ' + said.join(' | '));
  check('no contraband on a public relay', !said.some(function (l) {
    return E.COMMODITIES.some(function (c) { return c.contraband && l.toLowerCase().indexOf(c.name.toLowerCase()) >= 0; });
  }));

  k = Radio.view(G).call.lines.length; before = G.ship.credits;
  Radio.say(G, 'what is cheap there');
  said = themSince(G, k);
  check('cheap: goods sold under their usual price, and it costs the fee', /^Going cheap: .* cr a tonne, \d+% under the usual\.$/.test(said[0]) &&
        G.ship.credits === before - Radio.PRICE_FEE, said[0]);

  k = Radio.view(G).call.lines.length; before = G.ship.credits;
  Radio.say(G, 'is it safe out there? any pirates');
  said = themSince(G, k);
  console.log('       ' + said.join('\n       '));
  /* Only the law is a patrol: tugs, meets and pirates are in sys.patrols too. */
  var law = sys.patrols.filter(function (p) { return !p.outlaw && p.faction && p.faction !== 'outlaw' && /^(police|navy|capital)$/.test(p.kind); }).length;
  check('there is something besides the law in sys.patrols to leave out', law < sys.patrols.length, law + ' of ' + sys.patrols.length);
  check('the lanes: ships and lawful patrols, counted', said[0] === sys.traffic.length + ' ships on the ' + stars[1].name + ' runs, ' + law + (law === 1 ? ' patrol' : ' patrols') + ' out.', said[0]);
  check('who governs, and how often raiders are heard of', said.some(function (l) { return l.indexOf(sys.government.name) === 0; }) &&
        said.some(function (l) { return /raid/i.test(l); }), said.join(' | '));
  check('the lanes are free', G.ship.credits === before);

  var port = sys.ports.filter(function (p) { return !!p.market; })[0];
  k = Radio.view(G).call.lines.length;
  Radio.say(G, 'tell me about ' + port.name);
  said = themSince(G, k);
  check('a port asked about by name: what it is and whose flag', said[0].indexOf(port.name + ': a ') === 0, said[0]);
  check('and what it makes, in words', said.some(function (l) { return /^Makes and sells /.test(l); }), said.join(' | '));
  k = Radio.view(G).call.lines.length;
  Radio.say(G, 'what is in demand at ' + port.name);
  said = themSince(G, k);
  check('demand at one named port names only that port', said.length >= 1 && said.filter(function (l) { return /cr a tonne/.test(l); })
        .every(function (l) { return l.indexOf(port.name) >= 0; }), said.join(' | '));

  var other = G.galaxy.stars.filter(function (x) { return x.factionId && x.id !== stars[1].id; })[0];
  G.charted[other.id] = true;
  k = Radio.view(G).call.lines.length; before = G.ship.credits;
  Radio.say(G, 'what is in demand at ' + other.name);
  said = themSince(G, k);
  check('another star named: refused before the fee, with the relay to raise', /^This relay reads the .* net\. Raise the /.test(said[0]) && G.ship.credits === before, said[0]);

  G.ship.credits = Radio.PRICE_FEE - 1;
  k = Radio.view(G).call.lines.length;
  Radio.say(G, 'what is in demand');
  check('short of the fee, it says so and charges nothing', /is 40 cr and you have 39/.test(themSince(G, k)[0]) && G.ship.credits === Radio.PRICE_FEE - 1, themSince(G, k)[0]);
})();

section('--- your own ship reads you her own port\'s board ---');
(function () {
  Radio._reset();
  var stars = K.busyStars('kawartha', 2), G = K.makeG('kawartha', stars[0]);
  var rec = K.parkedShip(G, 'Ninepin', 1);
  K.go(G, stars[1]);
  Radio.open(G);
  check('she answers', openRow(G, 'ship', function (r) { return /Ninepin/.test(r.name); }).ok);
  var before = G.ship.credits, k = Radio.view(G).call.lines.length;
  Radio.say(G, 'what is in demand there');
  var said = themSince(G, k);
  console.log('       ' + said.join('\n       '));
  check('demand at HER port, in her voice, free', /^Ada Vance: "(Short of |Nobody at )/.test(said[0]) && said[0].indexOf(rec.portName) >= 0 && G.ship.credits === before, said[0]);
  check('one sentence to a line, each quoted', said.every(function (l) { return /"$/.test(l) && l.length < 160; }), said.join(' | '));
  var elsewhere = K.systemFor('kawartha', stars[0]).ports.filter(function (p) { return p.market && p.id !== rec.port; })[0];
  k = Radio.view(G).call.lines.length;
  Radio.say(G, 'what is in demand at ' + elsewhere.name);
  said = themSince(G, k);
  check('another port named: she says she is not there', /We are alongside .*, not /.test(said[0]), said[0]);
  k = Radio.view(G).call.lines.length;
  Radio.say(G, 'price of fusion cells');
  said = themSince(G, k);
  check('a price off her board, in cr, or that the board does not list it', /Board at .*they pay [\d,]+ cr a tonne|does not list fusion cells/.test(said[0]), said[0]);
  k = Radio.view(G).call.lines.length;
  Radio.say(G, 'any pirates out there');
  said = themSince(G, k);
  check('the lanes where she lies, in her voice', /^Ada Vance: "\d+ ships on the .* runs/.test(said[0]), said[0]);
  rec.order = { toName: 'Somewhere Else' };
  k = Radio.view(G).call.lines.length;
  Radio.say(G, 'what is in demand');
  check('under way: no board to read', /Under way for Somewhere Else\. No board/.test(themSince(G, k)[0]), themSince(G, k)[0]);
  rec.order = null;
})();

K.done();
