/* houses.js - the families behind the powers (2026-12-16).
 *
 * Astra: "add family lines, so that powerful groups are inter-related by
 * surname or naming convention also."
 *
 * A HOUSE is a surname, a power it belongs to, and a line of heads, parent
 * to child. Three to an empire (one rules), one to a minor power, three to
 * the Syndicate, one to a band. Each empire names its people in its own way
 * (WAYS), so a name heard on the band says whose it is before it says who.
 *
 * THEY ARE RELATED, and the marriages follow the map the galaxy already
 * has: rulers marry into rival rulers' houses, an empire's other houses
 * into each other, a minor power into the empire it sits in, a band into
 * the Syndicate it split from, and the Syndicate into the trading families
 * whose names are over the doors of tradingfirm.js's houses. Respectable
 * money has cousins.
 *
 * ON THE CLOCK (doctrines 1 and 3). A line is drawn from the galaxy's seed
 * and who heads it on a date is worked out, never stepped: births, weddings
 * and deaths have dates, and the eldest living child follows. Nothing is
 * stored, and nothing here draws from a stream anybody else uses, so no
 * name, border or captain that existed before moved.
 *
 * Not done, on purpose: houses do not offer work, and successions, feuds
 * and weddings are not stories of their own. That is a later design.
 *
 * (Until 2026-12-20 this line read "houses do not start wars, offer work
 * or remember you. They are who people are, so far, and not yet what they
 * do." Two of the three have moved, and neither moved in here: a house
 * now has a TEMPER below - what it wants, fears and has not forgiven - and
 * warstory.js reads the tempers to say which house wanted each war and
 * which stood to lose by it; and what a house holds for or against the
 * player is on the player's own record, Wars.standingWith. A house still
 * DOES nothing: the wars come from ore and bought law (wars.js) exactly
 * as they did, and the house that "wanted" one is the one it suited.) */
(function (global) {
  'use strict';
  var RNG = global.RNG || (typeof require !== 'undefined' ? require('./rng.js') : null);
  var YEAR = 365 * 86400;

  /* None of these is in any other list of surnames in the game: a great
   * name on an ore hauler would mean nothing if it meant nothing. */
  var SURNAMES = ['Karrow', 'Veyne', 'Aldermoor', 'Corvane', 'Tessaly', 'Ravenel', 'Osterholt', 'Marchetane',
    'Hallorane', 'Sarkany', 'Brandesh', 'Ilvane', 'Dusk', 'Penhallow', 'Quillon', 'Strand', 'Amberley', 'Voss',
    'Lazarene', 'Thornquist', 'Carrowmore', 'Eskeland', 'Fenwarden', 'Goldacre', 'Harrowgate', 'Isembard', 'Jessamy',
    'Kestevan', 'Lorimer', 'Mandrake', 'Northcote', 'Orsino', 'Pellegrine', 'Rookwood', 'Silverlode', 'Trevanion',
    'Umberland', 'Valcourt', 'Wexcombe', 'Yarrow'];
  var GIVEN = ['Imre', 'Sabine', 'Tomasz', 'Adaeze', 'Kenji', 'Marisol', 'Oskar', 'Priya', 'Yewande', 'Ines', 'Rafael',
    'Signe', 'Tariq', 'Celeste', 'Joaquin', 'Linnea', 'Mattias', 'Noor', 'Oriel', 'Petra', 'Rosalind', 'Soren', 'Talia',
    'Ulric', 'Vesna', 'Ximena', 'Yusuf', 'Zora', 'Anouk', 'Bastian', 'Dorian', 'Esme', 'Farid', 'Greer', 'Halvard',
    'Ilse', 'Kasimir', 'Leilani', 'Nikolai', 'Aurelio', 'Beatriz', 'Cyprian', 'Delphine', 'Emeric'];
  var BYNAMES = ['Candle', 'Quiet', 'Nine', 'Saint', 'Ledger', 'Glass', 'Uncle', 'Winter', 'Penny', 'Velvet', 'Anchor', 'Crow'];

  /* HOW A POWER NAMES ITS PEOPLE. `n` carries given, surname, the other
   * parent's surname, the parent's given name, the seat and a by-name. */
  var WAYS = {
    vos:    { say: 'given name, vos, house', name: function (n) { return n.given + ' vos ' + n.surname; } },
    both:   { say: 'both parents’ houses', name: function (n) { return n.given + ' ' + n.surname + (n.other ? '-' + n.other : ''); } },
    first:  { say: 'house before given name', name: function (n) { return n.surname + ' ' + n.given; } },
    parent: { say: 'a parent’s name in the middle', name: function (n) { return n.given + ' ' + after(n.parent) + ' ' + n.surname; } },
    seat:   { say: 'the house’s seat at the end', name: function (n) { return n.given + ' ' + n.surname + ' of ' + n.seat; } },
    byname: { say: 'a by-name in the middle', name: function (n) { return n.given + ' “' + n.byname + '” ' + n.surname; } }
  };
  function after(p) { return String(p || 'Imre').replace(/[aeiou]+$/, '') + 'ar'; }

  var CACHE = typeof WeakMap !== 'undefined' ? new WeakMap() : null;
  function book(galaxy) {
    if (!galaxy || !galaxy.factions || !RNG) return null;
    var b = CACHE && CACHE.get(galaxy);
    if (b) return b;
    b = { list: [], byId: {}, lines: {} };
    var rng = new RNG('houses|' + galaxy.seed), names = shuffle(SURNAMES, rng.fork('names'));
    var ways = shuffle(['vos', 'both', 'first', 'parent', 'seat'], rng.fork('ways')), wayOf = {}, e = 0, k = 0;
    function add(f, n, way) {
      for (var i = 0; i < n; i++) {
        var h = { id: 'house-' + f.id + '-' + i, powerId: f.id, power: f.name, surname: names[k++ % names.length], way: way,
                  ruling: i === 0, seat: seatOf(galaxy, f) };
        b.list.push(h); b.byId[h.id] = h;
      }
    }
    galaxy.factions.filter(isEmpire).forEach(function (f) { wayOf[f.id] = ways[e++ % ways.length]; add(f, 3, wayOf[f.id]); });
    galaxy.factions.filter(function (f) { return f.minor; }).forEach(function (f) { add(f, 1, wayOf[f.parentId] || ways[e++ % ways.length]); });
    galaxy.factions.filter(function (f) { return f.outlaw; }).forEach(function (f) { add(f, f.id === 'outlaw' ? 3 : 1, 'byname'); });
    if (CACHE) CACHE.set(galaxy, b);
    return b;
  }
  function isEmpire(f) { return !f.outlaw && !f.minor && !f.parentId; }
  function shuffle(a, rng) {
    a = a.slice();
    for (var i = a.length - 1; i > 0; i--) { var j = rng.int(0, i), x = a[i]; a[i] = a[j]; a[j] = x; }
    return a;
  }
  function seatOf(galaxy, f) {
    var st = galaxy.byId && galaxy.byId[f.capitalId];
    if (!st && galaxy.stars) st = galaxy.stars.filter(function (s) { return s.id === f.capitalId; })[0];
    return (st && st.name) || String(f.name).split(' ')[0];
  }
  function list(galaxy) { var b = book(galaxy); return b ? b.list : []; }

  /* Whose houses a house marries into. */
  function matches(b, h, galaxy) {
    var f = galaxy.factions.filter(function (x) { return x.id === h.powerId; })[0];
    var out = b.list.filter(function (o) {
      if (o.id === h.id) return false;
      var of = galaxy.factions.filter(function (x) { return x.id === o.powerId; })[0];
      if (f.minor) return o.powerId === f.parentId;
      if (f.outlaw) return f.id !== 'outlaw' && o.powerId === 'outlaw';
      return h.ruling ? o.ruling && isEmpire(of) && o.powerId !== h.powerId : o.powerId === h.powerId;
    });
    return out;
  }

  /* ---- the line: one person after another, parent to child --------------
   * Person k+1 is the child of k who would follow. Everybody has dates of
   * their own; who heads the house is the first of the line still alive. */
  var BACK = 170 * YEAR, AHEAD = 260 * YEAR;
  function lineOf(galaxy, b, h) {
    if (b.lines[h.id]) return b.lines[h.id];
    var out = [], born = -BACK, rng0 = new RNG('line|' + galaxy.seed + '|' + h.id), mates = matches(b, h, galaxy);
    born -= rng0.next() * 30 * YEAR;
    var trade = (global.TradingFirm && global.TradingFirm.FAMILIES) || [];
    for (var k = 0; born < AHEAD; k++) {
      var rng = new RNG('line|' + galaxy.seed + '|' + h.id + '|' + k);
      var early = rng.next() < 0.12, span = early ? 34 + rng.next() * 24 : 62 + rng.next() * 32;
      var p = { k: k, born: born, dies: born + span * YEAR, given: rng.pick(GIVEN), byname: rng.pick(BYNAMES) };
      var m = mates.length ? mates[rng.int(0, mates.length - 1)] : null;
      p.mate = m ? { houseId: m.id, surname: m.surname, way: m.way, seat: m.seat }
                 : { houseId: null, surname: trade.length ? rng.pick(trade) : 'Halden', way: null, seat: null };
      p.mate.given = rng.pick(GIVEN); p.mate.byname = rng.pick(BYNAMES); p.mate.parent = rng.pick(GIVEN);
      p.wed = born + (21 + rng.next() * 3) * YEAR;
      var gap = (24 + rng.next() * 14) * YEAR;
      /* Nobody inherits a power at eleven: whoever dies young leaves an heir
       * of age. */
      p.dies = Math.max(p.dies, born + gap + 18.5 * YEAR);
      p.others = [];
      for (var c = rng.int(0, 3); c > 0; c--) p.others.push({ given: rng.pick(GIVEN), byname: rng.pick(BYNAMES), born: born + gap + (1 + rng.next() * 9) * YEAR, lives: 60 + rng.next() * 35 });
      out.push(p);
      born += gap;
    }
    return (b.lines[h.id] = out);
  }
  function ageAt(p, t) { return Math.floor((t - p.born) / YEAR); }
  function named(h, p, parent) {
    return WAYS[h.way].name({ given: p.given, surname: h.surname, other: parent ? parent.mate.surname : null,
                              parent: parent ? parent.given : 'Imre', seat: h.seat, byname: p.byname });
  }

  /* The house on a date: head, spouse, heir, children, and since when. */
  function at(galaxy, houseId, t) {
    var b = book(galaxy), h = b && b.byId[houseId];
    if (!h) return null;
    var L = lineOf(galaxy, b, h), i = 0, since = -Infinity;
    t = t || 0;
    while (i < L.length - 2 && L[i].dies <= t) { since = Math.max(since, L[i].dies); i++; }
    var p = L[i], par = L[i - 1] || null, next = L[i + 1], m = p.mate;
    var mh = m.houseId ? { way: m.way, surname: m.surname, seat: m.seat } : null;
    var mate = t >= p.wed ? { given: m.given, surname: m.surname, houseId: m.houseId,
      name: mh ? WAYS[mh.way].name({ given: m.given, surname: m.surname, other: null, parent: m.parent, seat: m.seat, byname: m.byname }) : m.given + ' ' + m.surname } : null;
    var kids = [next].concat(p.others.map(function (o) { return { given: o.given, byname: o.byname, born: Math.max(o.born, next.born + YEAR), dies: o.born + o.lives * YEAR }; }))
      .filter(function (c) { return c.born <= t && c.dies > t; })
      .map(function (c) { return { name: named(h, c, p), age: ageAt(c, t), born: c.born }; });
    return {
      house: h, since: since,
      head: { id: h.id + '|' + p.k, name: named(h, p, par), given: p.given, age: ageAt(p, t) },
      spouse: mate || { given: m.given, surname: m.surname, houseId: m.houseId, name: m.given + ' ' + m.surname, betrothed: true },
      heir: next.born <= t && next.dies > t ? { id: h.id + '|' + next.k, name: named(h, next, p), age: ageAt(next, t) } : null,
      children: kids
    };
  }

  /* Which houses this one is tied to by marriage now, from either end. */
  function ties(galaxy, houseId, t) {
    var b = book(galaxy), out = [], seen = {};
    if (!b || !b.byId[houseId]) return out;
    var mine = at(galaxy, houseId, t).spouse;
    out.push({ houseId: mine.houseId, surname: mine.surname, who: mine.name, inward: true });
    if (mine.houseId) seen[mine.houseId] = 1;
    b.list.forEach(function (o) {
      if (o.id === houseId || seen[o.id]) return;
      var s = at(galaxy, o.id, t).spouse;
      if (s.houseId === houseId) { out.push({ houseId: o.id, surname: o.surname, who: s.name, inward: false }); seen[o.id] = 1; }
    });
    return out;
  }

  /* IS THIS PERSON SOMEBODY'S COUSIN? `key` is who they are (stable), `rate`
   * how often somebody in their job is. Returns a name in the house's way,
   * with what they are to the head of it, or null. */
  var RELATION = ['cousin', 'younger child', 'sister’s child', 'brother’s child', 'cousin by marriage'];
  function kin(galaxy, powerId, key, t, rate) {
    var b = powerId ? book(galaxy) : null;
    if (!b) return null;
    var rng = new RNG('kin|' + galaxy.seed + '|' + powerId + '|' + key);
    if (rng.next() >= rate) return null;
    var own = b.list.filter(function (h) { return h.powerId === powerId; });
    if (!own.length) return null;
    var h = own[rng.int(0, own.length - 1)], given = rng.pick(GIVEN), now = at(galaxy, h.id, t || 0);
    /* Their own other parent's house, not the present head's spouse's: a
     * name must not change when somebody else marries. */
    var mates = matches(b, h, galaxy), other = mates.length ? rng.fork('other').pick(mates).surname : now.spouse.surname;
    return { houseId: h.id, surname: h.surname, given: given, relation: rng.pick(RELATION), head: now.head.name,
             name: WAYS[h.way].name({ given: given, surname: h.surname, other: other, parent: rng.pick(GIVEN), seat: h.seat, byname: rng.pick(BYNAMES) }) };
  }
  /* How they would put it themselves, naming whoever heads it now. */
  function words(k, galaxy, t) {
    var now = galaxy ? at(galaxy, k.houseId, t) : null;
    return 'Yes, that ' + k.surname + '. ' + (now ? now.head.name : k.head) + ' heads the house; I am a ' + k.relation + '.';
  }

  /* ---- TEMPERS (wars-with-faces design section 2, 2026-12-20) -------------
   * "Factions want nothing. A faction is an id, a name, a colour and a
   * capital." So each house gets a want, a fear and a grudge, from short
   * tables - enough that when a war comes there is a house it suits and a
   * house it costs, and they can be told apart on the dock.
   *
   * `war` on a want is how well a war serves it, +1 to -1: warstory.js
   * calls the house of an attacking empire with the highest the hawk and
   * the one with the lowest the dove. The grudge is against another house
   * the book already has - one of its own power's, or a ruler it could
   * have married - so it is somebody the player can meet.
   *
   * FROM THE HOUSE'S OWN NEW STREAM ('temper|seed|house'). book() and
   * lineOf() are read here and never drawn from, so no surname, marriage
   * or succession moved: test/houses.test.js holds the whole book, every
   * head, spouse, heir and kin, to what the file before this gave. */
  var WANTS = [
    { id: 'mines',   war: 1.0,  say: 'the mines kept full, whoever has to be asked twice' },
    { id: 'border',  war: 0.9,  say: 'the old border back' },
    { id: 'fleet',   war: 0.8,  say: 'a fleet worth the name, and somewhere to send it' },
    { id: 'name',    war: 0.5,  say: 'its name said first' },
    { id: 'seat',    war: 0.3,  say: 'the ruling seat, when it comes free' },
    { id: 'law',     war: -0.2, say: 'the law to mean what it says again' },
    { id: 'matches', war: -0.5, say: 'its children married well, on both sides of the line' },
    { id: 'books',   war: -0.6, say: 'to be left alone with its accounts' },
    { id: 'lanes',   war: -0.9, say: 'the lanes open and the tariffs low' }
  ];
  var FEARS = [
    { id: 'dry',     say: 'the mines running dry in its own lifetime' },
    { id: 'levy',    say: 'a levy on its ships' },
    { id: 'peace',   say: 'a long peace with nothing to show for it' },
    { id: 'blame',   say: 'being the house that lost' },
    { id: 'heir',    say: 'what its heir will do with it' },
    { id: 'debt',    say: 'its creditors comparing notes' },
    { id: 'table',   say: 'the Syndicate at its table' },
    { id: 'others',  say: 'the other houses agreeing for once' }
  ];
  var GRUDGES = [
    { id: 'betrothal', say: 'a betrothal broken in the last week' },
    { id: 'post',      say: 'a governor’s post that went to them instead' },
    { id: 'cargo',     say: 'a cargo seized two generations ago and never paid for' },
    { id: 'son',       say: 'a child sent to serve with them who did not come back' },
    { id: 'inquiry',   say: 'an inquiry that named the wrong house' },
    { id: 'debt',      say: 'a debt they will not admit to' },
    { id: 'ships',     say: 'six ships sold out from under it in a bad year' },
    { id: 'toast',     say: 'a toast nobody has forgotten' }
  ];
  var TEMPERS = typeof WeakMap !== 'undefined' ? new WeakMap() : null;
  /* What a house wants, fears and has not forgiven. Fixed for the house:
   * a temper is the family's, not the present head's. Three draws, cached
   * with the galaxy. */
  function temper(galaxy, houseId) {
    var b = book(galaxy), h = b && b.byId[houseId];
    if (!h) return null;
    var c = TEMPERS && TEMPERS.get(galaxy);
    if (!c && TEMPERS) TEMPERS.set(galaxy, (c = {}));
    if (c && c[houseId]) return c[houseId];
    var rng = new RNG('temper|' + galaxy.seed + '|' + houseId);
    var want = rng.pick(WANTS), fear = rng.pick(FEARS), gr = rng.pick(GRUDGES);
    /* Own power first: three houses in one capital have had the time. */
    var near = b.list.filter(function (o) { return o.id !== h.id && o.powerId === h.powerId; });
    var pool = near.length ? near : matches(b, h, galaxy);
    var against = pool.length ? pool[rng.int(0, pool.length - 1)] : null;
    var out = { want: want, fear: fear,
                grudge: { id: gr.id, say: gr.say, against: against ? against.id : null, againstName: against ? 'House ' + against.surname : null } };
    if (c) c[houseId] = out;
    return out;
  }

  /* SOMEBODY OF THIS HOUSE, by name. kin() above answers "is this officer
   * anybody's cousin?" and picks the house; a war needs the other way
   * round - the hawk's own commander, the defending house's own governor -
   * so this takes the house and always answers. Its own stream ('kinof'),
   * and the name is built exactly as kin() builds one, so a commander met
   * on the band and the same commander in a letter are spelled alike.
   * `t` only decides which head they name; their own name never changes. */
  function kinOf(galaxy, houseId, key, t) {
    var b = book(galaxy), h = b && b.byId[houseId];
    if (!h) return null;
    var rng = new RNG('kinof|' + galaxy.seed + '|' + houseId + '|' + key);
    var given = rng.pick(GIVEN), now = at(galaxy, h.id, t || 0);
    var mates = matches(b, h, galaxy), other = mates.length ? rng.pick(mates).surname : now.spouse.surname;
    return { houseId: h.id, surname: h.surname, given: given, relation: rng.pick(RELATION), head: now.head.name,
             name: WAYS[h.way].name({ given: given, surname: h.surname, other: other, parent: rng.pick(GIVEN), seat: h.seat, byname: rng.pick(BYNAMES) }) };
  }

  /* EVERY WEDDING IN A LINE, oldest first, with its date - which at()
   * never gave, because nothing asked. The old war (warstory.js) asks:
   * "the reason the two rulers were married off to each other" has to be
   * a wedding the family page already shows, not a second one invented
   * beside it. Read only; no draws. */
  function weddings(galaxy, houseId) {
    var b = book(galaxy), h = b && b.byId[houseId];
    if (!h) return [];
    var L = lineOf(galaxy, b, h);
    return L.map(function (p, i) {
      var m = p.mate;
      return { t: p.wed, k: p.k, born: p.born, dies: p.dies, name: named(h, p, L[i - 1] || null), given: p.given,
               mate: { houseId: m.houseId, surname: m.surname, given: m.given,
                       name: m.houseId ? WAYS[m.way].name({ given: m.given, surname: m.surname, other: null, parent: m.parent, seat: m.seat, byname: m.byname }) : m.given + ' ' + m.surname } };
    });
  }
  function byId(galaxy, houseId) { var b = book(galaxy); return (b && b.byId[houseId]) || null; }

  var Houses = { list: list, at: at, ties: ties, kin: kin, words: words, WAYS: WAYS, SURNAMES: SURNAMES,
                 temper: temper, kinOf: kinOf, weddings: weddings, byId: byId, WANTS: WANTS, FEARS: FEARS, GRUDGES: GRUDGES };
  global.Houses = Houses;
  if (typeof module !== 'undefined' && module.exports) module.exports = Houses;
})(typeof window !== 'undefined' ? window : globalThis);
