/* crew.js — the people aboard, and what having them there is worth.
 *
 * Astra: "Named people with skills", and that larger ships need crew to
 * operate the turrets and other systems, and — the specific one this file is
 * built around — "a good engineer on the ship can slave the turrets to the
 * ship's targeting system, but traverse is half as fast, and fire rate is
 * two thirds of normal."
 *
 * THE POINT OF A CREW IS THAT NOT HAVING ONE COSTS SOMETHING. A roster
 * that only decorates the ship screen is a list of names. So the rule has
 * teeth in one place first, done properly, rather than in five places
 * vaguely: a turret on a hull too big for one pair of hands does not fire
 * unless somebody is on it — and the engineer's workaround is a real
 * workaround, worse than a gunner and far better than nothing.
 *
 * A SMALL HULL IS EXEMPT, and that is not a softening. One seat with
 * everything in reach is the whole design of a Talon; a pilot who can fly
 * it and shoot it is what a single-seat ship IS. The requirement arrives
 * with the second hull class, which is also when a player has the money to
 * answer it.
 *
 * Who is available at a port is a pure function of the port and the hour,
 * like the traffic and the market — a crew hall you can re-roll by walking
 * out and back in is a crew hall nobody believes.
 */
(function (global) {
  'use strict';

  var RNG = global.RNG;

  /* ---- the three things a person can be -------------------------------
   * Three, not ten. Each one has to DO something the game already has, or
   * it is a label on a card. */
  var ROLES = {
    gunner:   { id: 'gunner',   name: 'Gunner',
                what: 'works a turret by hand — full traverse, full rate' },
    engineer: { id: 'engineer', name: 'Engineer',
                what: 'keeps her running; a good one can slave the turrets' },
    pilot:    { id: 'pilot',    name: 'Pilot',
                what: 'can helm her when you are not aboard' }
  };
  var ROLE_IDS = ['gunner', 'engineer', 'pilot'];

  /* Ratings run 1 to 5 and are said out loud, because a number with no
   * words attached is a number the player has to build their own scale
   * for. */
  var RATINGS = ['', 'green', 'steady', 'good', 'excellent', 'exceptional'];
  function ratingWord(n) { return RATINGS[Math.max(1, Math.min(5, n | 0))]; }

  /* "A GOOD engineer" — Astra's word, and this is the line it draws. */
  var SLAVE_RATING = 3;

  /* ---- what short-handed costs ----------------------------------------
   * The two numbers from the brief, named so they cannot be re-derived
   * slightly differently somewhere else. */
  var SLAVED_TRAVERSE = 0.5;        // half as fast
  var SLAVED_RATE = 2 / 3;          // and two thirds the fire rate

  /* ---- names -----------------------------------------------------------
   * Enough syllables that two people on the same deck rarely share a name,
   * and short enough to fit a row. */
  var GIVEN = ['Ama', 'Bren', 'Cal', 'Dova', 'Esk', 'Fen', 'Gret', 'Hale',
               'Ibe', 'Jann', 'Kes', 'Lior', 'Mira', 'Nesh', 'Oren', 'Pell',
               'Quill', 'Rue', 'Sasha', 'Teo', 'Ulla', 'Vann', 'Wren', 'Yara',
               'Zeke', 'Adia', 'Bo', 'Cass', 'Dell', 'Emi', 'Frey', 'Gus'];
  var FAMILY = ['Ardwick', 'Brill', 'Coyle', 'Danner', 'Esterhazy', 'Fallow',
                'Grieve', 'Hoyt', 'Iveson', 'Jarrah', 'Kepner', 'Lund',
                'Macklin', 'Nury', 'Orrell', 'Petrak', 'Quist', 'Rask',
                'Sable', 'Tirrell', 'Ustin', 'Vance', 'Wray', 'Yelland',
                'Zamora', 'Boquet', 'Chen', 'Drayton', 'Okonjo', 'Salt'];

  /* rng.int is inclusive at BOTH ends — int(0, n-1), not int(n). Getting
   * that wrong returned NaN and an empty crew hall at every port in the
   * galaxy, silently, because an empty list is a perfectly ordinary thing
   * for a small port to have. rng.pick says it once and cannot be got
   * wrong twice. */
  function personName(rng) {
    return rng.pick(GIVEN) + ' ' + rng.pick(FAMILY);
  }

  /* ---- WHO TURNS UP WHERE (2026-12-16) --------------------------------
   *
   * Astra: "we need a demographics for persons, job title and what they
   * think a reasonable wage for their skill level is." Until now a mining
   * camp's hall held as many gunners as a naval carrier's (a third of each,
   * measured over 2,321 ports), and pay was a function of skill alone.
   *
   * `share` is engineer, pilot, gunner. The titles are what somebody has
   * DONE; what they do aboard is still one of the three roles, and a title
   * has no effect of its own. */
  function mix(e, p, g, eng, pil, gun) {
    return { share: { engineer: e, pilot: p, gunner: g }, titles: { engineer: eng, pilot: pil, gunner: gun } };
  }
  var WORKS = mix(0.60, 0.25, 0.15, ['plant engineer', 'reactor tech', 'process hand'],
                  ['tanker pilot', 'lighter pilot'], ['plant guard', 'convoy guard']);
  var TOWN = mix(0.30, 0.45, 0.25, ['ship’s engineer', 'dock mechanic', 'life-support tech'],
                 ['shuttle pilot', 'freighter mate', 'liner pilot'], ['escort gunner', 'turret hand', 'port guard']);
  var MIX = {
    mining: mix(0.60, 0.25, 0.15, ['drill hand', 'rock engineer', 'pump fitter'],
                ['ore hauler', 'skiff pilot'], ['site guard', 'claim guard']),
    refinery: WORKS, reprocessing: WORKS, milfuel: WORKS,
    foundry: mix(0.65, 0.25, 0.10, ['furnace hand', 'caster', 'crane fitter'], ['slag hauler', 'lighter pilot'], ['plant guard']),
    powdermill: mix(0.55, 0.30, 0.15, ['powder hand', 'press engineer', 'fuse setter'], ['powder boat pilot', 'lighter pilot'], ['magazine guard', 'convoy guard']),
    partsworks: mix(0.65, 0.25, 0.10, ['machinist', 'toolmaker', 'fitter'], ['courier pilot', 'delivery pilot'], ['plant guard']),
    arsenal: mix(0.40, 0.20, 0.40, ['armourer', 'seeker tech', 'ordnance fitter'], ['ammunition tender pilot', 'ex-navy pilot'], ['ex-navy gunner', 'proving gunner']),
    fab: mix(0.65, 0.25, 0.10, ['clean-room hand', 'process engineer', 'vacuum tech'],
             ['lighter pilot', 'courier pilot'], ['plant guard']),
    shipyard: mix(0.55, 0.35, 0.10, ['fitter', 'drive engineer', 'plate welder'],
                  ['test pilot', 'delivery pilot'], ['proving gunner']),
    agri: mix(0.35, 0.50, 0.15, ['rig mechanic', 'water engineer'],
              ['crop hauler', 'duster pilot'], ['range guard']),
    orbital: TOWN, highport: TOWN,
    carrier: mix(0.25, 0.25, 0.50, ['deck engineer', 'catapult hand'],
                 ['ex-navy pilot', 'tender pilot'], ['ex-navy gunner', 'point-defence hand'])
  };
  function mixFor(port) { return MIX[port && port.market && port.market.role] || TOWN; }

  var DAY = 86400, YEAR = 365 * DAY;
  /* The fewest years at the trade for each skill: nobody is exceptional at
   * twenty. Most never get there; `cap` is what somebody has in them. */
  var NEED = [0, 0, 2, 5, 10, 18];
  var WHY = {
    any: ['contract ended last week', 'between berths', 'wants to see somewhere else',
          'the last captain ran out of money', 'sending money home'],
    mining: ['the seam ran out', 'laid off when the shift was cut', 'tired of living under a rock'],
    shipyard: ['the hull they were building is delivered'],
    carrier: ['mustered out', 'served their term'],
    agri: ['harvest is in']
  };

  /* WHAT THEY THINK THEY ARE WORTH: the trade's usual pay for the skill,
   * times the port, times their own opinion. The port runs 0.88 to 1.08
   * with development; a trade the port is short of (a share of 15% or
   * less) asks a tenth more. The opinion is two coins, so most are near
   * the mark and a few are 15% out. Measured: the mean over 2,321 ports
   * stays within 3% of the usual (hands.test.js), so nobody's running
   * costs jumped when this came in. */
  function askOf(person, port, m, rng) {
    var dev = port.market && typeof port.market.dev === 'number' ? port.market.dev : 0.5;
    var opinion = 0.85 + 0.15 * (rng.next() + rng.next());
    var short = m.share[person.role] <= 0.15 ? 1.10 : 1;
    return Math.max(1, Math.round(usualPay(person.rating) * (0.88 + 0.20 * dev) * opinion * short));
  }

  /* Who somebody is apart from their age and skill: drawn from a stream of
   * their own id. */
  function fillIn(p, port, rng, role) {
    var m = mixFor(port), r = rng.next();
    p.role = role || (r < m.share.engineer ? 'engineer' : r < m.share.engineer + m.share.pilot ? 'pilot' : 'gunner');
    p.title = rng.pick(m.titles[p.role]);
    var world = port.parentBody && port.parentBody.name, far = rng.next(), at = rng.next();
    p.home = far < 0.25 ? farHome(port, at) : (at < 0.5 && world) ? world : (port.name || world || 'here');
    return p;
  }

  /* ---- WORKING LIVES (2026-12-16) -----------------------------------------
   *
   * Astra: "demographics means births and deaths, and new applicants into
   * the job market while the game plays out".
   *
   * So a hall is not a list that gets re-rolled; it is the part of a port's
   * working people who are between jobs today. Every port has a few dozen
   * CHAIRS. A chair is a line of people, one after another: somebody is
   * born, comes to it at 18 to 23, works in contracts with a few weeks'
   * looking between them, and leaves it at 58 to 70, or dies first; then
   * somebody else comes of age and starts, green. Wait two years and the
   * same person comes round again, older and better at it.
   *
   * ON THE CLOCK (doctrine 1 and 3). A chair's line is drawn from the seed,
   * and who is in it on a date is worked out, never stepped: skip five years
   * and the hall is the one you would have lived to see. Nothing is stored
   * but the people you took (`G.handsTaken`), who must not also be there.
   *
   * Chairs start seventy years before day 0, so day 0 finds every age. */
  var BACK = 70 * YEAR;
  var LIVES = {}, LIVES_N = 0;
  function livesOf(key, line, dev, upTo) {
    var id = key + '|' + line + '|' + dev.toFixed(3), L = LIVES[id];
    if (!L) {
      if (++LIVES_N > 4000) { LIVES = {}; LIVES_N = 1; }   // a tool walking the galaxy
      L = LIVES[id] = { gens: [], next: -BACK - new RNG('chair|' + key + '|' + line).next() * 40 * YEAR };
    }
    while (L.next <= upTo) {
      var k = L.gens.length, rng = new RNG('life|' + key + '|' + line + '|' + k);
      var came = 18 + rng.next() * 5, stops = 58 + rng.next() * 12;
      var early = rng.next() < 0.22 - 0.12 * Math.min(1, dev), at = rng.next();
      var years = early ? 0.5 + at * (stops - came - 0.5) : stops - came;
      var g = { k: k, start: L.next, end: L.next + years * YEAR, born: L.next - came * YEAR, early: early,
                contract: (100 + rng.next() * 320) * DAY, looking: (10 + rng.next() * 20) * DAY };
      L.gens.push(g);
      L.next = g.end + rng.next() * YEAR;           // the chair stands empty a while
    }
    return L.gens;
  }
  function chairs(dev) { return Math.round(26 + 28 * Math.max(0, Math.min(1, dev))); }
  function devOf(port) { return port.market && typeof port.market.dev === 'number' ? port.market.dev : 0.25; }

  /* One life at one moment, as a person you could sign. `dev` is the port's
   * own; `skill` is that with what your plants have taught it. */
  function personAt(port, key, line, g, t, dev, skill, wait) {
    var id = key + '|' + line + '|' + g.k, rng = new RNG('hands|' + id);
    var years = Math.floor((t - g.start) / YEAR), spell = Math.floor((t - g.start) / (g.contract + g.looking));
    /* What they have in them: two coins on a low roll, the second rare, so
     * the top of the scale is somebody you go looking for. */
    var name = personName(rng), roll = rng.int(0, 2), c1 = rng.next(), c2 = rng.next();
    var cap = 1 + roll + (c1 < 0.32 + skill * 0.42 ? 1 : 0) + (c2 < 0.09 + skill * 0.12 ? 1 : 0);
    var rating = 1;
    while (rating < cap && rating < 5 && years >= NEED[rating + 1]) rating++;
    /* Nobody is still green after eight years of it, whatever they lack. */
    if (years >= 8 && rating < 2) rating = 2;
    var p = fillIn(make(name, 'engineer', rating, id), port, rng);
    p.born = g.born; p.years = years; p.age = Math.floor((t - g.born) / YEAR);
    var pool = WHY.any.concat((port.market && WHY[port.market.role]) || []);
    p.why = wait > 0 ? 'would leave a contract early for the right ship'
          : spell === 0 ? 'looking for a first berth' : new RNG('why|' + id + '|' + spell).pick(pool);
    p.wage = askOf(p, port, mixFor(port), rng);
    return p;
  }

  /* Who started, retired and died in the year up to `t`, at this port. */
  function lately(port, t) {
    var out = { started: [], retired: [], died: [] };
    if (!port || !port.market || !RNG) return out;
    var key = hallKey(port), dev = devOf(port), n = chairs(dev);
    for (var i = 0; i < n; i++) {
      livesOf(key, i, dev, t).forEach(function (g) {
        if (g.start > t - YEAR && g.start <= t) out.started.push(personAt(port, key, i, g, g.start, dev, dev));
        if (g.end > t - YEAR && g.end <= t) out[g.early ? 'died' : 'retired'].push(personAt(port, key, i, g, g.end, dev, dev));
      });
    }
    return out;
  }

  /* The world behind the port, in people a year. Births fall and lives
   * lengthen as a place develops, as they have everywhere we know of: 33
   * births and 13 deaths per thousand at the bottom, 11 and 9 at the top.
   * `market.pop` is the generator's own, in millions. Trade still reads that
   * figure; this one is for people to read (changelog 2026-12-16). */
  function census(port, t) {
    var dev = Math.max(0, Math.min(1, devOf(port)));
    var b = (33 - 22 * dev) / 1000, d = (13 - 4 * dev) / 1000, g = b - d;
    var pop = ((port.market && port.market.pop) || 0) * 1e6 * Math.pow(1 + g, (t || 0) / YEAR);
    return { pop: Math.round(pop), births: Math.round(pop * b), deaths: Math.round(pop * d), growth: g };
  }

  /* One in four is from another star: one of the dozen nearest, by name,
   * when there is a galaxy to ask. */
  function farHome(port, u) {
    var g = global.Game && global.Game.galaxy, here = global.Game && global.Game.here;
    if (!g || !g.stars || !here || typeof here.x !== 'number') return 'another system';
    if (FAR.star === here.id && FAR.galaxy === g) return FAR.near.length ? FAR.near[Math.floor(u * FAR.near.length)] : 'another system';
    var near = g.stars.filter(function (s) { return s.id !== here.id; }).map(function (s) {
      return { n: s.name, d: Math.hypot(s.x - here.x, s.y - here.y, (s.z || 0) - (here.z || 0)) };
    }).sort(function (a, b) { return a.d - b.d; }).slice(0, 12).map(function (s) { return s.n; });
    FAR = { star: here.id, galaxy: g, near: near };       // the last star asked about: the hall is drawn every frame
    return near.length ? near[Math.floor(u * near.length)] : 'another system';
  }
  var FAR = {};

  /* A COPY OF A PERSON IS THE WHOLE PERSON. outside.js and the rest used to
   * rebuild a hand from id, name, role and rating, which was all there was;
   * somebody picked up out of a suit would have forgotten what you agreed
   * to pay. `out` is where they are, not who they are, so it stays behind. */
  var PERSON = ['id', 'name', 'role', 'rating', 'title', 'years', 'age', 'born', 'home', 'why', 'wage', 'wageMul',
                'knack', 'partner', 'friendOf', 'from',
                /* When and where they signed on with you (sign, 2026-12-28):
                 * a person's, so a copy keeps it through a pod and a hall. */
                'signedT', 'signedAt'];
  /* Somebody a list can show and a desk can sign: a name, one of the
   * roles there are, a rating (2026-12-28). */
  function isPerson(p) {
    return !!p && typeof p === 'object' && typeof p.name === 'string' && typeof p.role === 'string' &&
           Object.prototype.hasOwnProperty.call(ROLES, p.role) && typeof p.rating === 'number' && isFinite(p.rating);
  }
  function carry(p) {
    var out = {};
    PERSON.forEach(function (k) { if (p[k] !== undefined) out[k] = p[k]; });
    return out;
  }

  /* ---- who is going spare at this port today --------------------------- */
  var HALL_WINDOW = 2 * DAY;      // how often a yard's other stock turns over
  var HALL_MIN = 2, HALL_MAX = 6;

  /* WHICH HALL THIS IS (2026-12-16). It was the port's id, and ids are
   * numbered inside a system: every b21 in the galaxy had the same people in
   * it. Measured on kawartha: 27,096 people for hire and 297 different ones,
   * one of them in 676 halls at once. The world the port belongs to tells
   * two systems apart (its radius, which nothing changes); a name would not
   * do, since renaming a station of yours would then re-roll its hall. */
  function hallKey(port) {
    var w = port.parentBody;
    return port.id + (w && w.radius ? '@' + Math.round(w.radius * 1000) : '');
  }

  function forHire(port, t) {
    if (!port || !port.market || !RNG) return [];
    /* Once a day: nobody walks in or out while you are reading the list. */
    t = Math.floor((t || 0) / DAY) * DAY;
    var key = hallKey(port), dev = devOf(port), skill = dev;
    /* Effective, so a system your plants have trained up has better hands
     * in the hall (holdings.js). Only the dock you are at is ever asked. It
     * raises what people have in them, not who they are. */
    var C = global.Combat, Gm = global.Game;
    if (C && C.effectiveDev && Gm) skill = C.effectiveDev(Gm, port);
    var taken = (Gm && Gm.handsTaken) || {}, n = chairs(dev), all = [];
    for (var i = 0; i < n; i++) {
      var gens = livesOf(key, i, dev, t), g = gens[gens.length - 1];
      if (!g || g.end <= t || g.start > t || taken['c|' + key + '|' + i + '|' + g.k]) continue;
      var phase = (t - g.start) % (g.contract + g.looking);
      /* Looking first, then the contract: a working life opens with the
       * search for a first berth. */
      all.push({ line: i, g: g, wait: phase < g.looking ? 0 : g.contract + g.looking - phase });
    }
    /* Whoever is looking; and where that is nearly nobody, whoever is
     * closest to the end of a contract and would leave it early. */
    all.sort(function (a, b) { return a.wait - b.wait || a.line - b.line; });
    var free = all.filter(function (a) { return a.wait === 0; }).length;
    var want = Math.max(HALL_MIN, Math.min(HALL_MAX, free));
    /* AND WHAT THEY HAVE HEARD ABOUT YOU (outside.js, 2026-11-13). Leaving
     * a hand on a beacon is not an offence the law charges, because nobody
     * saw it - it costs you the only thing it can cost you here. A hall is
     * a village: fewer berths on the board, and the good hands stay in
     * their seats, the ones with options being the ones who can afford to
     * be choosy. */
    var Out = global.Outside, hall = Out && Out.hallEffect ? Out.hallEffect(Gm) : null;
    if (hall && hall.fewer) want = Math.max(1, want - hall.fewer);
    /* TWO AT A MINING HEAD, ONE AN ENGINEER, WHATEVER THEY SAY ABOUT YOU.
     * An outpost takes two of your crew, and a mining head is where a miner
     * finds them; a bad name makes them dearer and greener, not absent. */
    var head = port.market.role === 'mining';
    if (head) want = Math.max(2, want);
    var out = [];
    function person(a) {
      var p = personAt(port, key, a.line, a.g, t, dev, skill, a.wait);
      /* The good hands stay in their seats; who is left asks what a hand of
       * THAT skill asks. (The fee is what a bad name makes dearer.) */
      if (hall && p.rating > hall.maxRating) {
        p.wage = Math.max(1, Math.round(p.wage * usualPay(hall.maxRating) / usualPay(p.rating)));
        p.rating = hall.maxRating;
      }
      return p;
    }
    /* PEOPLE A TENDER LANDED HERE (shippod.js, 2026-12-28, Follow me
     * stage 2). The crew of a ship of yours that was lost, brought in from
     * her pod, are at this port looking for a berth, and they head the
     * list: the people themselves, at the wage they had, not a roll of the
     * hall. They do not count against the hall's own number. This takes
     * no G, as it never has: the list is read from the running game, as
     * `handsTaken` is above, and matched on the star as well as the port
     * because a port's id is numbered inside its system (hallKey). Their
     * `handsTaken` mark stays set all the while, so the hall never also
     * offers the generated person they were hired as. */
    var ashore = (Gm && Array.isArray(Gm.ashore)) ? Gm.ashore : [], hereId = Gm && Gm.here ? Gm.here.id : null;
    for (var ai = 0; ai < ashore.length; ai++) {
      var ap = ashore[ai];
      /* ONLY SOMEBODY WHO IS A PERSON (2026-12-28, the review). Any truthy
       * `person` went on the list, and the crew page reads each row's
       * role by name: one landed entry with no role, from a damaged save,
       * threw on every draw of this port's crew page, so nobody could be
       * hired or paid off here. Save.restore drops such an entry; this is
       * the list refusing it too. */
      if (ap && isPerson(ap.person) && ap.port === port.id && ap.star === hereId) out.push(ap.person);
    }
    var landedN = out.length;
    want += landedN;
    for (var j = 0; j < all.length && out.length < want; j++) out.push(person(all[j]));
    if (head && out.length > landedN && !out.some(function (p) { return p.role === 'engineer'; })) {
      for (; j < all.length; j++) {
        var e = person(all[j]);
        if (e.role === 'engineer') { out[out.length - 1] = e; break; }
      }
    }
    return out;
  }

  /* SIGNED IS SIGNED (2026-12-16). The hall's people go on existing, so one
   * of yours has to be kept out of it: while they are yours, and for good if
   * they never come back. Paid off, they go back to looking for work. */
  /* WHEN AND WHERE (2026-12-28, Follow me stage 2). `where` is the port's
   * name, passed by the two desks that sign a hand (screens.js, dialogue.js),
   * and with the clock it is kept on the person: the roll of the lost says
   * how long somebody had been with you, and that cannot be worked out
   * afterwards. A hand signed before this has neither and says so
   * (servedWords). And somebody a tender landed (G.ashore, shippod.js) who
   * signs again is off that port's list. */
  /* EVERY WAY ONTO A CREW GOES THROUGH `join` (2026-12-28, the review of
   * the finished stage). sign() was the only thing that wrote when and
   * where, and three other ways onto a crew pushed the person straight
   * onto the list: a hand poached in conversation (dialogue.js), a friend
   * who joins on a favour, as crew or as the pilot of her own ship
   * (favours.js), and a hand moved between your ships' books
   * (outposts.js, shippod.js). So the roll of the lost, which is how a
   * death is meant to be felt, said "aboard since before the ledger was
   * kept" of somebody who joined last week. Now:
   *
   *   stamp(p, t, where)  writes the two fields and nothing else: for a
   *                       hand who joins a ship that is not the one you
   *                       fly (a partner in her own);
   *   join(G, ship, p, where, opt)  puts `p` on `ship`'s books and stamps
   *                       her, at `opt.t` or the clock. With `opt.keep`
   *                       she is somebody already yours being moved from
   *                       one of your ships' books to another: what she
   *                       has is kept, and if she has nothing none is
   *                       made up, because she did not join today.
   *
   * `where` is a port's name when there is one. A hand who joins in open
   * space has a day and no place, and her line says the days. */
  function stamp(p, t, where) {
    p.signedT = (typeof t === 'number' && isFinite(t)) ? t : 0;
    if (where) p.signedAt = String(where); else delete p.signedAt;
    return p;
  }
  function join(G, ship, p, where, opt) {
    (ship.crew = aboard(ship).slice()).push(p);
    if (!(opt && opt.keep)) stamp(p, opt && typeof opt.t === 'number' ? opt.t : ((G && G.t) || 0), where);
    return p;
  }
  /* `ship` (2027-01-01) is whose books: hers if she is one of yours on this
   * clamp, and the ship you fly when nobody says. */
  function sign(G, p, where, ship) {
    join(G, ship || G.ship, p, where);
    (G.handsTaken = G.handsTaken || {})[p.id] = 1;
    if (Array.isArray(G.ashore)) G.ashore = G.ashore.filter(function (a) { return !(a && a.person && a.person.id === p.id); });
    return p;
  }
  /* How long they have been with you, in words for the roll and the log. */
  function servedWords(p, t) {
    if (!p || typeof p.signedT !== 'number') return 'aboard since before the ledger was kept';
    var days = Math.max(0, Math.floor(((t || 0) - p.signedT) / DAY));
    return days + (days === 1 ? ' day' : ' days') + ' aboard' + (p.signedAt ? ', signed on at ' + p.signedAt : '');
  }
  /* A crew that leaves together - unpaid, or with a ship sold from under
   * them - goes back to looking for work like anybody else. */
  function released(G, list) {
    if (G && G.handsTaken) (list || []).forEach(function (p) { if (p && p.out !== 'outpost') delete G.handsTaken[p.id]; });
  }
  function payOff(G, id, ship) {
    ship = ship || G.ship;
    ship.crew = aboard(ship).filter(function (q) { return q.id !== id; });
    if (G.handsTaken) delete G.handsTaken[id];
  }

  /* ---- A CREW FOR THE SHIP NEXT DOOR (2027-01-01) ------------------------
   * Astra: "make it easier to hire crew onto a ship you have docked but are
   * not piloting". The hall only ever signed people onto the ship you fly,
   * so giving a parked ship a pilot meant taking command of her, hiring,
   * and taking command of the first one back: two hatches, two refusals
   * to get past (modules, a hold too full) and the first ship's own crew
   * left behind each time.
   *
   *   berthed(G)            the ships a hand can walk to from here: yours
   *                         first, then every one of yours on this clamp
   *                         (Fleet.berthedWithYou, the one rule for that);
   *   crewRefusal(G, ship)  why nobody can be signed onto her, or null;
   *   wants(ship, flying)   the posts nobody fills yet, off crewNeeded;
   *   hire(G, p, where, ship, fee)   fee, books and wage clock in one;
   *   moveHand(G, id, from, to)      somebody already yours walks across.
   *
   * `ship` is G.ship or a fleet record: both carry hullId, fit, crew and
   * wagesTo, which is all any of this reads. */
  function shipName(G, ship) {
    var C = global.Combat, h = C && C.HULLS ? C.HULLS[ship.hullId || 'talon'] : null;
    return (ship === G.ship ? ship.shipName : ship.name) || (h ? h.name : 'your ship');
  }
  function berthed(G) {
    var F = global.Fleet, out = G && G.ship ? [G.ship] : [];
    if (!F || !F.berthedWithYou) return out;
    return out.concat(F.list(G).filter(function (r) { return !r.partner && F.berthedWithYou(G, r); }));
  }
  function crewRefusal(G, ship) {
    if (!ship) return 'no such ship';
    if (ship === G.ship) return null;
    var F = global.Fleet, name = 'the ' + shipName(G, ship);
    if (ship.partner) return name + ' is ' + ship.partner.name + '\'s ship, and she picks her own crew';
    if (!F || !F.byId || F.byId(G, ship.id) !== ship) return 'she is not one of yours';
    if (!F.berthedWithYou(G, ship)) return name + ' is not on this clamp with you';
    return null;
  }
  function wants(ship, flying) {
    var need = crewNeeded(ship, flying), have = { pilot: 0, engineer: 0, gunner: 0 }, out = { total: 0 };
    present(ship).forEach(function (p) { if (have[p.role] !== undefined) have[p.role]++; });
    ROLE_IDS.forEach(function (r) { out[r] = Math.max(0, (need[r] || 0) - have[r]); out.total += out[r]; });
    return out;
  }
  function wantsWords(ship, flying) {
    var w = wants(ship, flying), bits = [];
    ['pilot', 'engineer', 'gunner'].forEach(function (r) {
      if (w[r] > 0) bits.push(w[r] === 1 ? (r === 'engineer' ? 'an ' : 'a ') + r : w[r] + ' ' + r + 's');
    });
    return bits.length ? 'wants ' + bits.join(', ') : 'every post is filled';
  }
  /* THE WAGE CLOCK IS THE SHIP'S, NOT THE PERSON'S, and it only moves at a
   * desk (Fleet.settle). Somebody joining a ship whose clock was last moved
   * a week ago would draw that week's back pay on their first day, so it is
   * brought up to date first: an empty ship starts from now, and a crew
   * already aboard is paid the whole days it is owed. If you cannot cover
   * those the clock stays, because that debt is real. */
  function clockUp(G, ship) {
    var t = G.t || 0, F = global.Fleet;
    if (ship.wagesTo == null || !aboard(ship).length) { ship.wagesTo = t; return; }
    if (t - ship.wagesTo < WAGE_DAY || !F || !F.settleWages) return;
    var r = F.settleWages(G, present(ship), ship.wagesTo, t);
    if (!(r.unpaid > 0)) ship.wagesTo = r.paidTo;
  }
  function hire(G, p, where, ship, fee) {
    ship = ship || G.ship;
    var no = crewRefusal(G, ship);
    if (no) return { ok: false, why: no };
    if (!p || (G.handsTaken && G.handsTaken[p.id] && !(G.ashore || []).some(function (a) { return a && a.person && a.person.id === p.id; }))) {
      return { ok: false, why: 'they have signed already' };
    }
    if (fee == null) fee = signingFee(p);
    var purse = G.ship.credits || 0;
    if (purse < fee) return { ok: false, why: p.name + ' wants ' + fee + ' cr to sign; you are ' + Math.ceil(fee - purse) + ' short' };
    /* The fee first: paying the crew already aboard must not spend it. */
    G.ship.credits = purse - fee;
    clockUp(G, ship);
    sign(G, p, where, ship);
    return { ok: true, person: p, fee: fee, ship: shipName(G, ship) };
  }
  function moveHand(G, id, from, to) {
    var p = aboard(from).filter(function (q) { return q && q.id === id; })[0];
    if (!p) return { ok: false, why: 'they are not aboard her' };
    var no = crewRefusal(G, from) || crewRefusal(G, to);
    if (no) return { ok: false, why: no };
    if (from === to) return { ok: false, why: 'they are aboard her already' };
    if (p.out) return { ok: false, why: p.name + ' is not aboard to send' };
    clockUp(G, from); clockUp(G, to);
    from.crew = aboard(from).filter(function (q) { return q !== p; });
    join(G, to, p, null, { keep: true });
    return { ok: true, person: p, ship: shipName(G, to) };
  }

  function make(name, role, rating, id) {
    return {
      id: 'c|' + (id || name),
      name: name,
      role: role,
      rating: Math.max(1, Math.min(5, rating | 0))
    };
  }

  /* What one of them wants. A signing fee up front and a wage that runs
   * while they are aboard — a crew that costs nothing is strictly better
   * than no crew, which makes hiring a decision with only one side. */
  var SIGN_BASE = 900, WAGE_BASE = 42;      // credits, and credits per day
  function signingFee(person) {
    /* And a premium for flying with you, if they have heard (outside.js).
     * A hand who signs anyway wants paying for the risk that you are the
     * sort who burns with somebody unclipped. */
    var Out = global.Outside;
    var hall = Out && Out.hallEffect ? Out.hallEffect(global.Game) : null;
    var mul = hall && hall.feeMul ? hall.feeMul : 1;
    /* Somebody who asks more than the usual wants more to sign, too. */
    var ask = person.wage > 0 ? person.wage / usualPay(person.rating) : 1;
    return Math.round(mul * ask * SIGN_BASE * (0.55 + person.rating * 0.36));
  }
  /* What the trade pays for a skill: the whole of the wage until 2026-12-16,
   * and still the whole of it for anybody signed before then. */
  function usualPay(rating) { return Math.round(WAGE_BASE * (0.6 + rating * 0.34)); }
  function usualWage(person) { return usualPay(person.rating); }
  function dailyWage(person) {
    /* `wageMul` is a deal struck with one person (favours.js): a captain
     * who came aboard as a friend works for less, and a partner flying
     * her own ship draws her half of the profit instead of a wage. */
    var mul = person.wageMul == null ? 1 : person.wageMul;
    return person.wage > 0 ? Math.round(person.wage * mul)
                           : Math.round(WAGE_BASE * (0.6 + person.rating * 0.34) * mul);
  }

  /* ---- the wage actually running ---------------------------------------
   *
   * A wage that is printed on a card and never taken is a decoration, and
   * this file's whole argument is that a crew has to COST something. So the
   * payroll runs on the clock, in whole days, and the remainder is carried
   * rather than rounded away — a captain who docks twice in one afternoon
   * pays for one afternoon, not two.
   *
   * `from` is the moment the roster was last paid up to and `paidTo` is the
   * new one, which ADVANCES EVEN WHEN NOBODY IS ABOARD. Leaving it behind
   * on an empty deck would mean the next hand signed on inherited a month
   * of back pay they were not there for.
   */
  var WAGE_DAY = 86400;
  function payrollDue(crew, from, to) {
    var days = Math.floor(((to - from) || 0) / WAGE_DAY);
    if (!(days > 0)) return { days: 0, cr: 0, paidTo: from };
    var cr = 0, list = crew || [];
    for (var i = 0; i < list.length; i++) cr += dailyWage(list[i]) * days;
    return { days: days, cr: Math.round(cr), paidTo: from + days * WAGE_DAY };
  }

  /* ---- what a ship needs -----------------------------------------------
   *
   * Derived from the hull and the fit rather than tabulated, which is this
   * project's habit and the reason a hull nobody has written yet already
   * has the right answer. */
  function needsCrew(ship) {
    var C = global.Combat;
    if (!C || !C.HULLS) return false;
    var hull = C.HULLS[(ship && ship.hullId) || 'talon'];
    return !!hull && (hull.size === 'M' || hull.size === 'L' || hull.size === 'XL');
  }

  /* ---- HOW MANY HANDS SHE TAKES (2026-10-20) -----------------------------
   * Astra: "we also need to know the number of crew required to operate
   * each one without the player flying it, which is the number of crew
   * needed to run the lasers, the engines and the turrets, plus a pilot's
   * requirement unless the player takes control of it."
   *
   * Derived, like needsCrew, so every hull has an answer:
   *   PILOT     one, unless you are the one flying her.
   *   ENGINES   none on a small hull (the pilot minds them), one on an M,
   *             two on an L, and on an XL three plus one per thousand
   *             tonnes dry — a carrier's engine rooms are a town.
   *   LASERS    the pilot fires the forward pair on a small or medium
   *             hull; every other two hardpoints want a gunner, and on an
   *             L or XL — where the pilot only flies — all of them do. A
   *             capital mount is two gunners on its own.
   *   TURRETS   one gunner each (turretCrewing: a good engineer can stand
   *             in, slower).
   * Counted off what is FITTED when a ship is given, so an empty hardpoint
   * needs nobody; off her default outfit when only a hull id is. */
  function crewNeeded(shipOrHull, playerFlying) {
    var C = global.Combat;
    if (!C || !C.HULLS) return { pilot: 0, engineer: 0, gunner: 0, total: 0 };
    var ship = typeof shipOrHull === 'string' ? null : shipOrHull;
    var hullId = ship ? (ship.hullId || 'talon') : shipOrHull;
    var hull = C.HULLS[hullId];
    if (!hull) return { pilot: 0, engineer: 0, gunner: 0, total: 0 };
    var fitted = [];
    if (ship && C.fittedList) {
      fitted = C.fittedList(ship).map(function (f) { return { type: f.type, item: f.item }; });
    } else if (C.standardProbe && C.fitStock && C.fittedList) {
      var probe = C.standardProbe(hullId);
      C.fitStock(probe);
      fitted = C.fittedList(probe).map(function (f) { return { type: f.type, item: f.item }; });
    }
    var size = hull.size || 'M';
    var guns = 0, capitalGuns = 0, turrets = 0;
    fitted.forEach(function (f) {
      if (f.type === 'capital') capitalGuns++;
      else if (f.item.kind === 'gun') guns++;
      else if (f.item.kind === 'turret') turrets++;
    });
    var pilot = playerFlying ? 0 : 1;
    var engineer = size === 'S' ? 0 : size === 'M' ? 1 : size === 'L' ? 2
                 : 3 + Math.floor((hull.dryMass || 0) / 1000);
    var pilotFires = (size === 'S' || size === 'M') ? 2 : 0;
    var gunner = Math.ceil(Math.max(0, guns - pilotFires) / 2) + capitalGuns * 2 + turrets;
    return { pilot: pilot, engineer: engineer, gunner: gunner, total: pilot + engineer + gunner };
  }

  /* TWO LISTS, ONE ROSTER (2026-11-18). Astra: the roster means who is ON
   * YOUR BOOKS. `aboard` is the books - everyone signed on, including a hand
   * out on the hull (`out: 'hull'`) or floating on a beacon behind you
   * (`out: 'adrift'`), because seeing "adrift, 6h air" on the crew screen is
   * the prompt to go back for them. They still draw a wage: they are still
   * your crew. Every write to s.crew goes through `aboard`, so it must stay
   * the whole list or a hire would quietly drop the hand outside.
   *
   * `present` is who is physically inside the hull - the only list that
   * may stand a watch, work a turret, take the helm or go out an airlock. */
  function aboard(ship) { return (ship && ship.crew) || []; }
  function present(ship) {
    return aboard(ship).filter(function (p) { return p && !p.out; });
  }

  function best(ship, role) {
    var list = present(ship), top = null;
    for (var i = 0; i < list.length; i++) {
      if (list[i].role !== role) continue;
      if (!top || list[i].rating > top.rating) top = list[i];
    }
    return top;
  }

  /* THE ONE THAT MATTERS. How the turret on this ship is being worked, and
   * what that costs. `traverse` and `rate` are multipliers the gunnery
   * code spends; `mode` is what the ship screen says out loud. */
  function turretCrewing(ship) {
    var C = global.Combat;
    var has = !!(ship && ship.turret);
    if (!has) return { turret: false, mode: 'none', traverse: 0, rate: 0 };
    /* You, at a gunnery station with the mount in your hands (main.js,
     * crewstation.js, 2026-12-24). Never saved: a load puts you in the
     * pilot's seat, where the mount is the crew's again. */
    if (ship.turretByHand) {
      return { turret: true, mode: 'hand', traverse: 1, rate: 1, why: 'you are on it' };
    }
    if (!needsCrew(ship)) {
      return { turret: true, mode: 'pilot', traverse: 1, rate: 1,
               why: 'one seat, everything in reach' };
    }
    var g = best(ship, 'gunner');
    if (g) {
      return { turret: true, mode: 'manned', traverse: 1, rate: 1, who: g,
               why: g.name + ' is on it' };
    }
    var e = best(ship, 'engineer');
    if (e && e.rating >= SLAVE_RATING) {
      return { turret: true, mode: 'slaved', traverse: SLAVED_TRAVERSE,
               rate: SLAVED_RATE, who: e,
               why: e.name + ' has it slaved to the targeting system' };
    }
    return { turret: true, mode: 'unmanned', traverse: 0, rate: 0,
             why: 'nobody on the turret' };
  }

  /* ---- WHAT A GUNNER ON THE BRIDGE IS FOR (2026-10-25) -------------------
   * Astra: "gunners act as a stat boost on component heating and energy
   * draw requirements or increased damage/probability of hit for the
   * forward facing guns. They also increase missile targeting accuracy."
   *
   * Asked how the "or" works, she chose BY THE GUNNER: every gunner has a
   * knack, one or the other, and you hire for the one you want.
   *   COOL HAND   the forward guns run cooler and draw less — and the
   *               lower draw counts at the yard, so a good one lets you fit
   *               guns the reactor could not otherwise carry (her choice);
   *   MARKSMAN    they hit harder, and the aiming cone is wider, so a shot
   *               a little off the nose still connects.
   * And every gunner, of either knack, steadies the missiles' seekers.
   *
   * WHO GIVES IT. The turret takes the best gunner aboard (turretCrewing
   * above has always picked that way), so the knacks come from the OTHER
   * gunners — the ones at the bridge's gunnery consoles. One of each knack
   * counts, the best of each. On a small hull the pilot works the turret,
   * so a gunner there is all bridge. Scaled by rating: a green hand gives a
   * fifth of what an exceptional one does.
   *
   * The knack is a pure function of who they are (their id), so it needs no
   * save field and a hand in the hall has the same knack aboard. */
  var KNACKS = {
    cool:     { id: 'cool', name: 'cool hand',
                what: 'runs the forward guns cooler and on less power' },
    marksman: { id: 'marksman', name: 'marksman',
                what: 'lays the forward guns: harder hits, a wider cone' }
  };
  /* At an exceptional rating (5). */
  var GUNNERY_MAX = { heat: 0.30, power: 0.25, dmg: 0.25, cone: 0.8, track: 0.6, slip: 0.5 };

  function knackOf(p) {
    if (!p || p.role !== 'gunner') return null;
    if (p.knack && KNACKS[p.knack]) return p.knack;
    var s = String(p.id || p.name || ''), h = 2166136261 >>> 0;
    for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
    return (h >>> 7) & 1 ? 'cool' : 'marksman';
  }

  function gunnery(ship) {
    var gunners = present(ship).filter(function (p) { return p.role === 'gunner'; });
    gunners.sort(function (a, b) { return (b.rating - a.rating) || (String(a.id) < String(b.id) ? -1 : 1); });
    var mounts = (ship && ship.turret && needsCrew(ship)) ? 1 : 0;
    var bridge = gunners.slice(mounts);
    var cool = null, mark = null;
    bridge.forEach(function (p) {
      var k = knackOf(p);
      if (k === 'cool' && (!cool || p.rating > cool.rating)) cool = p;
      if (k === 'marksman' && (!mark || p.rating > mark.rating)) mark = p;
    });
    var fc = cool ? cool.rating / 5 : 0, fm = mark ? mark.rating / 5 : 0;
    var guide = gunners.length ? gunners[0] : null, fg = guide ? guide.rating / 5 : 0;
    return {
      mounts: gunners.slice(0, mounts), bridge: bridge, cool: cool, mark: mark, guide: guide,
      heatMul: 1 - GUNNERY_MAX.heat * fc, powerMul: 1 - GUNNERY_MAX.power * fc,
      dmgMul: 1 + GUNNERY_MAX.dmg * fm, coneMul: 1 + GUNNERY_MAX.cone * fm,
      trackMul: 1 + GUNNERY_MAX.track * fg, slipMul: 1 - GUNNERY_MAX.slip * fg
    };
  }

  /* Can this ship be given an order? The next slice needs it and the
   * answer belongs with the people, not with the order. */
  function canBeOrdered(rec) {
    return !!(rec && rec.crew && best(rec, 'pilot'));
  }

  /* One line for a roster. */
  function describe(p) {
    var k = knackOf(p);
    return p.name + '  ·  ' + ROLES[p.role].name.toLowerCase() + ', ' +
           ratingWord(p.rating) + (k ? ', ' + KNACKS[k].name : '');
  }

  /* ---- a person in words (2026-12-16) -----------------------------------
   * `card` is who they are and `asking` what they want, kept apart because
   * the roster shows the first and the hall shows both. Somebody signed
   * before people had titles reads exactly as they did. */
  function yearsWord(p) { return p.years === 0 ? 'new to it' : p.years === 1 ? '1 year' : p.years + ' years'; }
  /* Somebody aboard goes on having birthdays. */
  function ageNow(p) {
    var Gm = global.Game;
    return Gm && typeof Gm.t === 'number' && typeof p.born === 'number' ? Math.floor((Gm.t - p.born) / YEAR) : p.age;
  }
  function card(p) {
    if (!p.title) return ROLES[p.role].name + ', ' + ratingWord(p.rating);
    return p.title + ', ' + ageNow(p) + '  ·  ' + ratingWord(p.rating) + ', ' + yearsWord(p);
  }
  function asking(p) {
    var w = dailyWage(p), u = usualWage(p);
    if (!(p.wage > 0)) return w + ' cr/day';
    /* Within a twentieth of the usual is the usual, and not worth the ink. */
    return 'asks ' + w + ' cr/day' + (Math.abs(w / u - 1) > 0.05 ? ' (usual ' + u + ')' : '');
  }
  /* How an ask sits beside the usual, when it is worth saying. */
  function against(p) {
    var u = usualWage(p), r = dailyWage(p) / u;
    return !(p.wage > 0) || Math.abs(r - 1) <= 0.05 ? '' : '  ·  ' + (r > 1 ? 'dear' : 'cheap') + ', the usual is ' + u;
  }
  function about(p) {
    if (!p.title) return null;
    var first = p.years === 0 ? 'This would be my first real berth as ' + aOr(p.title) + '.'
                              : yearsWord(p).charAt(0).toUpperCase() + yearsWord(p).slice(1) + ' as ' + aOr(p.title) + '.';
    return first + ' Home is ' + p.home + '. ' + p.why.charAt(0).toUpperCase() + p.why.slice(1) + '.';
  }
  function aOr(w) { return (/^[aeiou]/i.test(w) ? 'an ' : 'a ') + w; }

  /* ---- HANDS WHO COME WITH THE SHIP (2026-12-16) -------------------------
   * Astra, of the mining start's crew: "those crew must be hired, either with
   * the mining ship itself or at a mining head". A working ship is sold with
   * two people who worked her: an engineer and a pilot, steady or good, who
   * would rather stay with her than go back to the hall. They want what
   * anybody wants, no discount. Two days, at that port, for that ship.
   *
   * `trial` is the demo link's (main.js miningStart), which opens in space
   * with no hall to walk into: they are aboard already, on a day's trial,
   * and leave at the first dock unless you sign them. Aboard is not crew:
   * until they are signed they are on nobody's books, so they found no
   * outposts and draw no pay. */
  var WORKBOATS = { mule: 1, sump: 1, longhaul: 1, tanker: 1, leviathan: 1, trader: 1, bollard: 1, heavytug: 1 };
  var OFFER_LIFE = 2 * 86400;
  function offerWith(hullId, port, key, t, opts) {
    if (!(WORKBOATS[hullId] || (opts && opts.any)) || !RNG || !port) return null;
    var base = 'ship|' + hullId + '|' + hallKey(port) + '|' + key, rng = new RNG('lasthands|' + base);
    var people = ['engineer', 'pilot'].map(function (role, i) {
      var p = fillIn(make(personName(rng), role, rng.int(2, 3), base + '|' + i), port, rng, role);
      p.years = NEED[p.rating] + rng.int(0, 14);
      p.age = 18 + rng.int(0, 5) + p.years;
      p.born = t - p.age * YEAR;
      p.why = 'worked her for her last owner';
      p.wage = askOf(p, port, mixFor(port), rng);
      return p;
    });
    return { people: people, hullId: hullId, hall: hallKey(port), portId: port.id, portName: port.name || 'port',
             until: t + OFFER_LIFE, trial: !!(opts && opts.trial) };
  }
  /* Who of them you could sign now, at `port` (null: not at one). They know
   * THAT ship, so `ship` must be her: the one you fly, or one of yours on
   * the same clamp (2027-01-01), who keeps her last hands' offer while you
   * are aboard another. On trial they are aboard the ship you fly. */
  function offerAt(G, port, t, ship) {
    var o = G && G.crewOffer;
    if (G) ship = ship || G.ship;
    if (!o || !G.ship || (ship.hullId || 'talon') !== o.hullId) return [];
    if (ship !== G.ship && (o.trial || crewRefusal(G, ship))) return [];
    /* By the hall, not the port's number: a b25 is in most systems. */
    if (!o.trial && (!port || hallKey(port) !== o.hall || t > o.until)) return [];
    /* Nor anybody already yours, on this ship or a parked one, nor anybody
     * who died yours: the same sale twice in two days is the same two. */
    var mine = aboard(ship), taken = G.handsTaken || {};
    return o.people.filter(function (p) { return !taken[p.id] && !mine.some(function (q) { return q.id === p.id; }); });
  }
  function signOffer(G, id, t, ship) {
    var port = G.ship && G.ship.docked && G.sys && G.sys.byId ? G.sys.byId[G.ship.docked] : null;
    var open = offerAt(G, port, t, ship), p = open.filter(function (q) { return q.id === id; })[0];
    if (!p) return { ok: false, why: 'they are not looking any more' };
    var fee = signingFee(p);
    if ((G.ship.credits || 0) < fee) {
      return { ok: false, why: p.name + ' wants ' + fee + ' cr to sign; you are ' + Math.ceil(fee - (G.ship.credits || 0)) + ' short' };
    }
    G.ship.credits -= fee;
    clockUp(G, ship || G.ship);
    sign(G, p, null, ship);
    if (open.length === 1) G.crewOffer = null;
    return { ok: true, person: p, fee: fee };
  }

  var Crew = {
    card: card, asking: asking, against: against, about: about,
    WORKBOATS: WORKBOATS, OFFER_LIFE: OFFER_LIFE, offerWith: offerWith, offerAt: offerAt, signOffer: signOffer,
    ROLES: ROLES, ROLE_IDS: ROLE_IDS, ratingWord: ratingWord,
    SLAVE_RATING: SLAVE_RATING,
    SLAVED_TRAVERSE: SLAVED_TRAVERSE, SLAVED_RATE: SLAVED_RATE,
    HALL_WINDOW: HALL_WINDOW,
    forHire: forHire, make: make, personName: personName,
    signingFee: signingFee, dailyWage: dailyWage, usualWage: usualWage,
    MIX: MIX, mixFor: mixFor, carry: carry, isPerson: isPerson, sign: sign, join: join, stamp: stamp, payOff: payOff, released: released,
    berthed: berthed, crewRefusal: crewRefusal, wants: wants, wantsWords: wantsWords, hire: hire, moveHand: moveHand, shipName: shipName,
    lately: lately, census: census, chairs: chairs,
    WAGE_DAY: WAGE_DAY, payrollDue: payrollDue,
    servedWords: servedWords,
    needsCrew: needsCrew, crewNeeded: crewNeeded, aboard: aboard, present: present, best: best,
    turretCrewing: turretCrewing, canBeOrdered: canBeOrdered,
    KNACKS: KNACKS, GUNNERY_MAX: GUNNERY_MAX, knackOf: knackOf, gunnery: gunnery,
    describe: describe
  };

  global.Crew = Crew;
  if (typeof module !== 'undefined' && module.exports) module.exports = Crew;
})(typeof window !== 'undefined' ? window : globalThis);
