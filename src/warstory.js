/* warstory.js - wars with faces: the pure engine (2026-12-20).
 *
 * Astra, 2026-12-18: "I also want more focus on the self-building stories,
 * the emergence of the game world. Players should be able to get invested
 * in what happens next because they care about the factions, which need to
 * develop enough emotional hook, as well as player involved
 * non-fetch-quests to be able to latch on to people's inbuilt need to
 * organize experience around stories of themselves and others."
 * And on 2026-12-19, offered three shapes: "Wars with faces as well as my
 * own design, some mix of all three."
 *
 * The design is docs/superpowers/specs/2026-12-19-wars-with-faces-design.md.
 * What it found: wars.js fights about two wars a year and only the star
 * chart reads them; houses.js has fifteen families who do nothing; and in
 * nine wars out of ten the two ruling houses were married into each other
 * on the day it began. "The game has been fighting family wars and not
 * saying so." This file says so.
 *
 * EVERYTHING HERE IS WORKED OUT, NEVER STORED (doctrines 1 and 3). A war's
 * beats, its people, the old war before the game began, what a far port
 * has heard and how stale it is: all of it is a function of the seed, the
 * date and the player's own record (G.corruptionLog, G.warDeeds). Nothing
 * ticks. The one thing kept is G.warsHeard - which wars the player has
 * been told about, and how much - because that depends on where they
 * happened to dock.
 *
 * NO DRAW HERE TOUCHES ANYBODY ELSE'S STREAM (doctrine 2). Every roll is
 * hash01 or an RNG with a 'warstory|' prefix; people are named through
 * Houses (kinOf, at, weddings), so a commander in a letter is spelled the
 * way captains.js and npc.js spell that house.
 *
 * NO UI, AND NOTHING PER FRAME. This is the slice-1 engine: beats, cast,
 * tempers' use, creeds, the old war, news with an age, and the words. The
 * dock, talk, journal, recap, chart, lore and radio call into it.
 *
 * ---------------------------------------------------------------------------
 * INTEGRATION NOTE, for whoever wires this in. `gal` is G.galaxy; `t` is
 * G.t. Costs are on the 8650U's order, measured under node here
 * (tools/measure-warstory.cjs cost).
 *
 * FIRST CALL IN A GALAXY pays for Wars.summaries: every star generated
 * once, about 1.5-3 s. wars.js already pays it the first time the star
 * chart opens; whoever calls first pays, and it is cached for the session.
 * Do NOT let that first call land on a frame the player is flying in -
 * warm it behind the loading card or on first dock (Warstory.warm).
 *
 * After that, the story index (index()) is rebuilt only when the history
 * object changes - a new deed, a new bribe, or the clock crossing into a
 * year nobody has asked about yet (the history is stepped a whole year at
 * a time, and two years ahead, for exactly this reason). A rebuild is one
 * history replay, ~10-13 ms measured. The first newsAt in a galaxy also
 * builds the roads (57 ms) and a spread per contested star (10 ms each);
 * warm() pays for the roads too. Everything else is lookups: dockNews and
 * says 0.07 ms, recapLines 0.2 ms, lorePages and letters 0.5 ms.
 *
 * ON DOCKING (once, not while docked):
 *   news = Warstory.newsAt(gal, G, starId, t, { relay: fn|bool })   <1 ms warm
 *   fresh = Warstory.hear(G, news, t)      marks G.warsHeard, returns what was new,
 *                                          each with a dated journal line
 *   line = Warstory.dockLine(gal, G, starId, t)       one string or null
 *   Warstory.dueLetters(gal, G, tLastDock, t, opts)   letters whose date passed
 * ON ARRIVAL IN A SYSTEM: beatAt(gal, G, starId, t) says whether this star
 *   is in a story and which beat ('eve', 'war', ...) - slice 2 hangs prices
 *   and patrols on it. <1 ms.
 * MONTHLY (or on the recap card): upcoming(), truces(), recapLines().
 * TALK (a person, deck or bar or band): says(gal, G, who, t).  <1 ms.
 * STAR CHART, on selecting a star: chartLines(gal, G, starId, t).
 * LORE, when the page opens: lorePages(gal, G, t, heardFn).
 * RADIO, on a call to a system's comms sat: relayLines(gal, G, starId, t) -
 *   that system's own war news as of now, nothing withheld - and hear() the
 *   same list via newsAt(..., { relay: true }).
 * A JOB THAT TOUCHES A WAR: d = Warstory.deed(gal, G, warId, what, opts);
 *   r = Wars.addDeed(G, d); if (!r.ok) show r.why. Then
 *   Wars.standingWith(G, houseId) is who owes whom.
 *
 * Each function's comment gives its own cost.
 * ------------------------------------------------------------------------- */
(function (global) {
  'use strict';
  var RNG = global.RNG || (typeof require !== 'undefined' ? require('./rng.js') : null);
  var Wars = global.Wars || (typeof require !== 'undefined' ? require('./wars.js') : null);
  var Houses = global.Houses || (typeof require !== 'undefined' ? require('./houses.js') : null);

  var HOUR = 3600, DAY = 86400, YEAR = 365 * DAY, MONTH = YEAR / 12;
  /* The design's beat thresholds, and what they measure to on 24 seeds, 60
   * first wars (tools/measure-warstory.cjs beats). They reproduce:
   *
   *   hunger, 70% of the war line: 5 to 19 months before an empire's first
   *     war, median 9 (design: at least 5, median 9). No empire is hungry
   *     before month 9 (9 to 22, median 15); the first in a galaxy at
   *     month 9 to 12 (design: 9 to 12).
   *   the eve, 85%: 3 to 11 months before, median 5 (design: at least 3,
   *     median 5).
   *   lean, 45% - the design's "quieter first sign", left "to measure":
   *     month 5 to 12, median 9, so about six months before hunger. A
   *     beat of its own since 2026-12-21 (below).
   *
   * ONE NUMBER DID NOT REPRODUCE. The design says no war starts before
   * month 16; on these 24 seeds the earliest first war is month 14 (p10
   * 16, median 25, latest 41). The beats do not depend on it. */
  var HUNGER_AT = 0.70, EVE_AT = 0.85, LEAN_AT = 0.45;
  /* LEAN YEARS ARE A BEAT OF THEIR OWN, the first of six (2026-12-21).
   * The design left "a quieter first sign (lean years, at 40 to 50% of
   * the line)" to be measured, and it was given above as a mood only.
   * Shown the measurement - month 5 to 12, median 9, about six months
   * before hunger - Astra decided: "Earlier 'lean years' stage matches
   * reality." So: lean, hunger, the eve, the war, the fall or the relief,
   * after. It halves the stretch of a career with no live war story at
   * all: measured on 24 seeds, the first lean empire in a galaxy is at
   * month 5 to 7 (median 7) where the first hungry one was at 9 to 12
   * (median 11), and lean runs 3 to 10 months before hunger, median 6
   * (tools/measure-warstory.cjs beats).
   *
   * Lean is what comes before anybody argues: reserve figures no longer
   * posted, short shifts called maintenance. No house has said "war" yet,
   * so nobody names a star and no hawk is quoted wanting one.
   *
   * FOR A LATER WAR lean is the truce's first LEAN_TRUCE_M months. The
   * engine has nothing to measure there - "hunger never lifts", pressure
   * stays over the line - so this is a reading, not a threshold: for a
   * season after a war the empire is spent, the lists are still going up
   * and the yards are full of ships being put back together, and the
   * hawk is quiet whether it won or lost. Then the argument starts again
   * (hunger), and the last three months are the eve. Four of the twelve,
   * so the truce reads four lean, five hungry, three on the eve. */
  var LEAN_TRUCE_M = 4;
  var EVE_M = 3;                  // a later war's eve: the truce's last three months
  var AFTER_M = 12;               // how long "after" is still the talk of the place
  var END_M = 1;                  // the fall, or the relief: the month the news is new
  var HORIZON_M = 24;             // how far ahead the history is stepped for "what is coming"

  function hash01(s) {
    var h = 2166136261 >>> 0;
    for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
    h ^= h >>> 13; h = Math.imul(h, 0x5bd1e995) >>> 0; h ^= h >>> 15;
    return (h >>> 0) / 4294967296;
  }
  function roll(gal, what) { return hash01('warstory|' + gal.seed + '|' + what); }
  function pick(arr, gal, what) { return arr[Math.floor(roll(gal, what) * arr.length) % arr.length]; }

  /* ---- words ---------------------------------------------------------------- */
  var ONES = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve',
              'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
  var TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
  function num(n) {
    n = Math.max(0, Math.round(n));
    if (n < 20) return ONES[n];
    if (n < 100) return TENS[Math.floor(n / 10)] + (n % 10 ? '-' + ONES[n % 10] : '');
    return String(n);
  }
  var ORD = ['', 'first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth', 'eleventh', 'twelfth'];
  function ord(n) { return ORD[n] || n + 'th'; }
  function cap(s) { return s ? s.charAt(0).toUpperCase() + s.slice(1) : s; }
  function plural(n, w) { return num(n) + ' ' + w + (Math.round(n) === 1 ? '' : 's'); }
  /* A span as somebody would say it: days up to three weeks, then weeks,
   * months, years. Never a decimal. */
  function span(dt) {
    var d = Math.abs(dt) / DAY;
    if (d < 1.5) return 'a day';
    if (d < 21) return plural(d, 'day');
    if (d < 75) return plural(d / 7, 'week');
    if (d < 540) return plural(d / 30.4, 'month');
    return plural(d / 365, 'year');
  }
  /* The journal's own date (journal.js fmtEpoch, without the clock), so a
   * letter's date and the page it is filed on agree. */
  function dateWord(t) {
    t = Math.max(0, +t || 0);
    var yr = Math.floor(t / 3.1557e7);
    return 'Y' + yr + ' D' + Math.floor((t - yr * 3.1557e7) / DAY);
  }
  function fill(s, o) { return s.replace(/\{(\w+)\}/g, function (m, k) { return o[k] !== undefined && o[k] !== null ? o[k] : m; }); }

  /* ---- who is who ------------------------------------------------------------ */
  function fac(gal, id) { return (gal.factionById && gal.factionById[id]) || null; }
  function facName(gal, id) { var f = fac(gal, id); return f ? f.name : String(id); }
  function the(gal, id) { var n = facName(gal, id); return /^the /i.test(n) ? n : 'the ' + n; }
  function short(gal, id) { return facName(gal, id).replace(/^The /, '').split(' ')[0]; }
  function starName(gal, id) { var s = gal.byId && gal.byId[id]; return (s && s.name) || String(id); }
  function housesOf(gal, powerId) { return Houses.list(gal).filter(function (h) { return h.powerId === powerId; }); }
  function rulerOf(gal, emp) { return housesOf(gal, emp).filter(function (h) { return h.ruling; })[0] || null; }
  function hs(h) { return 'House ' + h.surname; }

  /* THE HAWK AND THE DOVE of an empire: of its houses, the one a war suits
   * best and the one it costs most (Houses.temper's `war` on the want),
   * ties broken by a hash so two houses that want the same thing are still
   * told apart. Fixed for the empire - "the hawk never stops arguing" - so
   * the player can learn who to expect it from. Cost: three tempers. */
  function roles(gal, emp) {
    var own = housesOf(gal, emp);
    if (own.length < 2) return null;
    var sc = own.map(function (h) {
      return { h: h, w: Houses.temper(gal, h.id).want.war + 0.01 * roll(gal, 'hawk|' + h.id) };
    }).sort(function (a, b) { return b.w - a.w; });
    return { hawk: sc[0].h, dove: sc[sc.length - 1].h, ruling: rulerOf(gal, emp), houses: own };
  }

  /* CREEDS: one sentence of what an empire says it is for. From the word
   * in its own name (generate.js FACTION_STEM) - a Charter and a Mandate
   * do not say the same thing about themselves - with a hash between the
   * two a stem has, and two empires sharing a stem made to differ. No
   * stream is drawn. */
  var CREEDS = {
    Concord:  ['Nobody here was conquered. Everybody here signed.', 'Agreement first; the fleet is for people who will not agree.'],
    Compact:  ['Every contract honoured, to the letter and the day.', 'We keep our word, and we keep a list of who does not.'],
    Union:    ['No world goes short while another has a full hold.', 'One wage, one law, one fleet. The rest is weather.'],
    Empire:   ['Order first. The rest can be argued about afterwards.', 'Somebody has to hold it together, and it has been us for a long time.'],
    Mandate:  ['We did not ask for this. We were asked.', 'The lanes belong to whoever keeps them safe, and that is us.'],
    Charter:  ['It is all written down. Read it.', 'Every port the same rights, and every right paid for.'],
    Order:    ['A place for everyone, and everyone asked to keep to it.', 'We were here first, and we kept the lights on.'],
    Combine:  ['A mine that pays is a world that eats.', 'We do not hold stars. We hold what comes out of them.'],
    Kingdom:  ['One family answers for it. Ask any other power who answers for theirs.', 'What our grandparents built, we keep.'],
    Conclave: ['Nothing is decided in public, and nothing decided is undone.', 'The people who know should be the people who choose.'],
    Council:  ['No one voice decides. It is slower. It has not yet been wrong twice.', 'Every seat was earned, and every seat can be lost.'],
    Accord:   ['Peace is a thing you build, and then have to guard.', 'We ended the last war. We mean to be thanked for it.']
  };
  var CREED_ANY = ['We keep the lanes open and the ports fed.', 'What we hold, we answer for.'];
  function creed(gal, emp) {
    var f = fac(gal, emp);
    if (!f) return null;
    var stem = String(f.name).split(' ').pop(), list = CREEDS[stem] || CREED_ANY;
    var same = (gal.factions || []).filter(function (o) { return !o.parentId && !o.outlaw && String(o.name).split(' ').pop() === stem; });
    var i = Math.floor(roll(gal, 'creed|' + stem) * list.length) + Math.max(0, same.indexOf(f));
    return list[i % list.length];
  }

  /* ---- the story index --------------------------------------------------------
   * One record a war: its beats as dates, and which of the attacker's wars
   * it is. Built once per history object and kept ON it, so it is thrown
   * away exactly when wars.js throws the history away (a new deed or bribe
   * keys a new one). */
  function ahead(t) { return Math.ceil(((t || 0) + HORIZON_M * MONTH) / YEAR) * YEAR; }
  function pressureAt(gal, G, emp, t) {
    var st = Wars.stateAt(gal, G, t)[emp];
    return st ? st.pressure * (1 - Wars.reliefAt(G, emp, t)) : 0;
  }
  /* Cost: nothing when warm. Cold: one Wars.history replay to two years
   * ahead rounded up to a year (9 ms to year twelve), then a month-by-
   * month pressure walk for each empire's FIRST war only (two or three a
   * galaxy, ~40 Wars.stateAt calls each, ~0.1 ms a call). */
  function index(gal, G, t) {
    var h = Wars.history(gal, G || {}, ahead(t));
    if (h._story && h._story.months === h.months) return h._story;
    var ix = { months: h.months, list: [], byId: {}, byEmp: {}, byStar: {}, h: h }, seen = {}, lost = {};
    h.wars.forEach(function (w) {
      var prev = seen[w.att] || null;
      var s = { id: w.id, war: w, att: w.att, def: w.def, star: w.star, starName: w.starName,
                n: prev ? prev.n + 1 : 1, prev: prev, regime: prev ? 'truce' : 'pressure',
                lostBefore: lost[w.att] || 0,
                t0: w.t0, t1: w.t1, afterEnd: w.t1 + AFTER_M * MONTH };
      if (prev) {
        /* "The twelve months of rest are the truce: a peace with an end
         * date that everybody knows and counts down. Hunger never lifts,
         * so the hawk never stops arguing. The eve is the truce's last
         * three months." */
        s.lean = prev.t1;
        s.eve = Math.max(prev.t1, w.t0 - EVE_M * MONTH);
        s.hunger = Math.min(s.eve, prev.t1 + LEAN_TRUCE_M * MONTH);
      } else {
        var m0 = Math.round(w.t0 / MONTH), hm = null, em = null, lm = null;
        for (var m = 1; m <= m0 && (hm === null || em === null); m++) {
          var p = pressureAt(gal, G || {}, w.att, m * MONTH) / Wars.PRESSURE_WAR;
          if (lm === null && p >= LEAN_AT) lm = m;
          if (hm === null && p >= HUNGER_AT) hm = m;
          if (em === null && p >= EVE_AT) em = m;
        }
        if (em === null) em = m0;
        if (hm === null) hm = em;
        s.hunger = Math.min(hm, em) * MONTH; s.eve = em * MONTH;
        s.lean = Math.min(lm === null ? hm : lm, hm, em) * MONTH;
      }
      if (!w.won) lost[w.att] = (lost[w.att] || 0) + 1;
      seen[w.att] = s;
      ix.list.push(s); ix.byId[s.id] = s;
      (ix.byEmp[w.att] = ix.byEmp[w.att] || []).push(s);
      (ix.byStar[w.star] = ix.byStar[w.star] || []).push(s);
    });
    h._story = ix;
    return ix;
  }
  /* Pay for the slow first call somewhere the player is not flying. */
  function warm(gal, G, t) { oldWars(gal); roads(gal); return index(gal, G, t || 0).list.length; }

  /* Which beat a story is in at t: null before anybody is hungry and after
   * it has stopped being talked about. */
  function beatOf(s, t) {
    if (t < s.lean) return null;
    if (t < s.hunger) return 'lean';
    if (t < s.eve) return 'hunger';
    if (t < s.t0) return 'eve';
    if (t < s.t1) return 'war';
    if (t < s.t1 + END_M * MONTH) return s.war.won ? 'fall' : 'relief';
    if (t < s.afterEnd) return 'after';
    return null;
  }
  function spanOf(s, beat) {
    var e = s.t1 + END_M * MONTH;
    return beat === 'lean' ? [s.lean, s.hunger] : beat === 'hunger' ? [s.hunger, s.eve] : beat === 'eve' ? [s.eve, s.t0] : beat === 'war' ? [s.t0, s.t1] :
           beat === 'fall' || beat === 'relief' ? [s.t1, e] : beat === 'after' ? [e, s.afterEnd] : null;
  }
  /* Lean and hunger are talk inside the attacker's empire: no star is
   * named, and they are argued in the capital, not at the border. */
  function quiet(b) { return b === 'lean' || b === 'hunger'; }
  function story(gal, G, warId, t) { return index(gal, G, t).byId[warId] || null; }

  /* An empire with no war in sight still has a mood: how near the line it
   * is. 'quiet' | 'lean' | 'hunger' | 'eve'. One Wars.stateAt. */
  function mood(gal, G, emp, t) {
    var p = pressureAt(gal, G || {}, emp, t) / Wars.PRESSURE_WAR;
    return { pressure: p, mood: p >= EVE_AT ? 'eve' : p >= HUNGER_AT ? 'hunger' : p >= LEAN_AT ? 'lean' : 'quiet' };
  }

  /* WHAT BEAT IS IT, HERE, NOW? `key` is a star id or an empire id.
   *
   * For a star, nearest thing first: a story over THIS star (here: true),
   * else the story its owner is the attacker in, else one its owner is
   * about to be attacked in. For an empire: its own war story, the live
   * one or the next. Returns
   *   { beat, story, war, since, until, here, role: 'star'|'attacker'|'defender',
   *     truce: bool, named: bool }
   * or null. `named` is whether anybody can say WHICH star yet (from the
   * eve on). Cost: lookups; Wars.ownerAt for a star is one pass of the wars. */
  function beatAt(gal, G, key, t) {
    G = G || {};
    var ix = index(gal, G, t), isEmp = !!(fac(gal, key) && !gal.byId[key]);
    function out(s, role, here) {
      var b = beatOf(s, t), sp = spanOf(s, b);
      return { beat: b, story: s, war: s.war, since: sp[0], until: sp[1], here: !!here, role: role,
               truce: s.regime === 'truce' && (quiet(b) || b === 'eve'), named: !quiet(b) };
    }
    /* Two stories can be live at once for one empire: the month a war
     * ends is also the first month of the truce, which is the NEXT war's
     * hunger. The loudest wins - fighting, then the eve, then the news of
     * how it ended, then hunger, then "after" - and of two as loud, the
     * later. (The first cut took the later story outright, and an empire
     * went from war straight to hunger without anybody saying who won.) */
    var LOUD = { war: 5, eve: 4, fall: 3, relief: 3, hunger: 2, lean: 1.5, after: 1 };
    function live(list, ok) {
      var best = null, bl = 0;
      (list || []).forEach(function (s) {
        var b = beatOf(s, t);
        if (!b || (ok && !ok(b))) return;
        if (!best || LOUD[b] > bl || (LOUD[b] === bl && s.t0 >= best.t0)) { best = s; bl = LOUD[b]; }
      });
      return best;
    }
    if (isEmp) {
      var e = live(ix.byEmp[key], function (b) { return b !== 'after'; }) || live(ix.byEmp[key]);
      if (e) return out(e, 'attacker', false);
      var d = live(ix.list.filter(function (s) { return s.def === key; }), function (b) { return !quiet(b) && b !== 'after'; });
      return d ? out(d, 'defender', false) : null;
    }
    var mine = live(ix.byStar[key], function (b) { return !quiet(b); });
    if (mine) return out(mine, 'star', true);
    var own = Wars.ownerAt(gal, G, key, t);
    if (!own) return null;
    var a = live(ix.byEmp[own], function (b) { return b !== 'after'; });
    if (a) return out(a, 'attacker', false);
    var df = live(ix.list.filter(function (s) { return s.def === own; }), function (b) { return b === 'eve' || b === 'war' || b === 'fall' || b === 'relief'; });
    return df ? out(df, 'defender', false) : null;
  }

  /* WHAT IS COMING: the history stepped FORWARD on the player's present
   * record. Every war that has not begun at t and that somebody could
   * already be talking about, soonest first:
   *   { id, story, war, att, def, star, starName, t0, in: seconds, beat,
   *     named, sure, when }
   * `named`: from the eve on, people say which star. `sure`: a later war
   * comes by DATE (the truce's end) and everybody knows the day; an
   * empire's first comes by pressure, and `when` is only as good as
   * "before the season is out". It is still the engine's own answer - the
   * war WILL start then unless the player's record changes - so nothing
   * here should be shown as a date unless `sure`.
   * Cost: lookups. */
  function upcoming(gal, G, t) {
    return index(gal, G, t).list.filter(function (s) { return s.t0 > t && beatOf(s, t); }).map(function (s) {
      var b = beatOf(s, t), dt = s.t0 - t;
      return { id: s.id, story: s, war: s.war, att: s.att, def: s.def, star: s.star, starName: s.starName, t0: s.t0, 'in': dt,
               beat: b, named: b === 'eve', sure: s.regime === 'truce',
               when: s.regime === 'truce' ? 'in ' + span(dt) : roughly(dt) };
    }).sort(function (a, b) { return a.t0 - b.t0; });
  }
  function roughly(dt) {
    var m = dt / MONTH;
    return m < 1.5 ? 'within the month' : m < 3.5 ? 'before the season is out' : m < 7 ? 'inside half a year' : 'within the year';
  }

  /* THE TRUCES: every empire that has fought and is resting.
   *   { empire, since, ends, left: seconds, last: story, next: story|null, eve: bool }
   * `ends` is the day the next war begins where the history already has
   * one (relief and an envoy's delay move it), else the day the rest year
   * runs out. Cost: lookups. */
  function truces(gal, G, t) {
    var ix = index(gal, G, t), out = [];
    Object.keys(ix.byEmp).forEach(function (emp) {
      var list = ix.byEmp[emp], last = null, next = null;
      list.forEach(function (s) { if (s.t1 <= t) last = s; else if (!next && s.t0 > t) next = s; });
      if (!last || list.some(function (s) { return s.t0 <= t && t < s.t1; })) return;
      var ends = next ? next.t0 : last.t1 + (Wars.COOLDOWN_M || 12) * MONTH;
      if (ends <= t) return;   // rested, and nothing in reach to go for
      out.push({ empire: emp, since: last.t1, ends: ends, left: ends - t, last: last, next: next,
                 eve: !!next && t >= next.eve });
    });
    return out.sort(function (a, b) { return a.ends - b.ends; });
  }

  /* ---- the cast (design section 2) ------------------------------------------
   * Worked out per war, never stored.
   *
   *   hawk, dove   houses of the attacker (roles above), with the head
   *                who heads each on the day asked about.
   *   commander    kin of the hawk. "The same person leads that empire's
   *                wars until one is lost, then is replaced" - so the key
   *                is how many wars the empire had lost before this one.
   *   governor     kin of the house that holds the contested star for the
   *                defender: the minor power's own house where the star is
   *                a minor power's, else one of the empire's three, fixed
   *                by the star. A star that has fallen has had a new
   *                governor each time, so the count of falls is in the key.
   *   envoy        where the rulers are in-laws on the day the war begins,
   *                the spouse who came from the other side.
   *
   * IN-LAWS, MEASURED: the two ruling houses were tied by marriage (either
   * end, Houses.ties) on the day the war began in 348 of 390 wars on 24
   * seeds, 89.2%, and every one of those has an envoy by the rule above.
   * The design had 87% of 337. An attacking empire fights 4 to 7 wars in
   * ten years (median 7, as the design) and goes through 2 to 8
   * commanders (median 4). The hawk is the ruling house itself in 23
   * empires of 60; hawk and dove are never the same house.
   *
   * Cost: a dozen Houses lookups, each cached per galaxy. */
  function cast(gal, G, warId, t) {
    var s = typeof warId === 'string' ? story(gal, G, warId, t) : warId;
    if (!s) return null;
    var w = s.war, when = t === undefined || t === null ? w.t0 : t;
    var ra = roles(gal, w.att), rd = roles(gal, w.def);
    if (!ra || !rd) return null;
    function withHead(h) { var a = Houses.at(gal, h.id, when); return { house: h, head: a.head, temper: Houses.temper(gal, h.id) }; }
    var cmd = commanderOf(gal, w.att, s.lostBefore, when);
    var falls = 0;
    index(gal, G, t).list.forEach(function (o) { if (o.star === w.star && o.war.won && o.t1 <= w.t0) falls++; });
    var gh = governorHouse(gal, w.def, w.star);
    var gov = Houses.kinOf(gal, gh.id, 'governor|' + w.star + '|' + falls, when);
    gov.title = 'Governor';
    var c = { story: s, war: w, hawk: withHead(ra.hawk), dove: withHead(ra.dove),
              attRuler: withHead(ra.ruling), defRuler: withHead(rd.ruling),
              commander: cmd, governor: gov, envoy: envoyOf(gal, ra.ruling, rd.ruling, w.t0), inlaws: false };
    c.inlaws = !!c.envoy;
    /* What became of the last one, where this is a new commander's first war. */
    if (s.lostBefore > 0 && s.prev && !s.prev.war.won) c.replaced = fateOf(gal, w.att, s.lostBefore - 1, s.prev, when);
    return c;
  }
  function commanderOf(gal, emp, lostBefore, t) {
    var r = roles(gal, emp);
    var k = Houses.kinOf(gal, r.hawk.id, 'commander|' + lostBefore, t);
    k.title = 'Commander'; k.n = lostBefore + 1;
    return k;
  }
  function governorHouse(gal, def, starId) {
    var st = gal.byId[starId], f = st && fac(gal, st.factionId);
    if (f && f.minor) { var mh = housesOf(gal, f.id)[0]; if (mh) return mh; }
    var own = housesOf(gal, def);
    return own[Math.floor(roll(gal, 'governor|' + starId) * own.length) % own.length];
  }
  /* The spouse who came from the other side, and which court they live at.
   * `home` is the house they were born to - the one about to be attacked,
   * or about to attack. Null where the rulers are not in-laws that day. */
  function envoyOf(gal, attRuler, defRuler, t) {
    var a = Houses.at(gal, attRuler.id, t).spouse, d = Houses.at(gal, defRuler.id, t).spouse;
    if (a && a.houseId === defRuler.id) return { name: a.name, given: a.given, home: defRuler.id, court: attRuler.id, betrothed: !!a.betrothed, title: 'Envoy' };
    if (d && d.houseId === attRuler.id) return { name: d.name, given: d.given, home: attRuler.id, court: defRuler.id, betrothed: !!d.betrothed, title: 'Envoy' };
    return null;
  }
  var FATES = [
    'recalled to {seat} and has not been seen at table since',
    'given a customs post two jumps from anywhere',
    'retired, the house says, at {age}',
    'still commanding, on paper, a squadron that does not sail',
    'did not come back from {star}',
    'gone into trade under the other parent’s name'
  ];
  /* What became of a commander who lost: a line people say. */
  function fateOf(gal, emp, n, lostStory, t) {
    var who = commanderOf(gal, emp, n, t), r = roles(gal, emp);
    var f = pick(FATES, gal, 'fate|' + emp + '|' + n);
    return { who: who, lost: lostStory,
             line: who.name + ', who lost at ' + lostStory.starName + ': ' +
                   fill(f, { seat: r.hawk.seat, star: lostStory.starName, age: num(44 + Math.floor(roll(gal, 'fateage|' + emp + n) * 20)) }) + '.' };
  }

  /* ---- recurring battlegrounds ------------------------------------------------
   * "The same stars are fought over again and again": 5 to 11 distinct
   * stars a galaxy see every war of the first ten years (design; the same
   * 5 to 11 on 24 seeds here, median 8, the busiest star seeing 3 to 7
   * wars, and 203 of 390 wars over a star already fought over; the design
   * had 229 of 409). So a star keeps count: "the third war for Sydorai".
   * The old war counts where it was over the same star - the old war's
   * star is the one the engine would go for first (oldWar below), and in
   * 11 galaxies of 24 the FIRST new war is over an old war's star, so
   * that it is "the second war for" somewhere on the day it starts.
   *
   *   { count, ord, flags, both, wars: [story...], old: oldWar|null, name }
   * count: wars begun over it by t. flags: times it changed hands by t.
   * both: people there have lived under both flags. Cost: lookups. */
  function battleground(gal, G, starId, t) {
    var ix = index(gal, G, t), list = (ix.byStar[starId] || []).filter(function (s) { return s.t0 <= t; });
    var old = oldWars(gal).filter(function (o) { return o.star === starId; })[0] || null;
    var flags = list.filter(function (s) { return s.war.won && s.t1 <= t; }).length;
    var count = list.length + (old ? 1 : 0);
    return { star: starId, count: count, ord: ord(count), flags: flags + (old ? 1 : 0), both: flags > 0 || !!old,
             wars: list, old: old, name: starName(gal, starId) };
  }
  /* What a war is called: "the war for Sydorai", "the third war for Sydorai". */
  function warName(gal, G, s, t) {
    if (typeof s === 'string') s = story(gal, G, s, t);
    var n = 1 + (oldWars(gal).some(function (o) { return o.star === s.star; }) ? 1 : 0);
    index(gal, G, t === undefined ? s.t0 : Math.max(t, s.t0)).byStar[s.star].forEach(function (o) { if (o.t0 < s.t0) n++; });
    return 'the ' + (n > 1 ? ord(n) + ' ' : '') + 'war for ' + s.starName;
  }

  /* ---- the old war (design section 3) ------------------------------------------
   * "The first new war is over a year away, so each pair of rivals gets a
   * seeded last war, some years before the game starts, which ended with
   * today's borders. It changes nothing on the map." And, measured: for
   * the first nine months of every career there is no live war story at
   * all, so "the old war is the whole of the early game. Slice 1 has to
   * treat it as the main course and not as backstory."
   *
   * So it is built from what is already true rather than beside it:
   *
   *   THE STAR is the one the loser's fleet would go for first on day one
   *   (Wars.targetOf: the richest ore of the winner's it can reach). The
   *   old war is why the winner holds it, and when the next war comes it
   *   is very often for the same star - "the second war for Sydorai" on
   *   the first day of it.
   *
   *   THE WEDDING is one the family page already shows. If the two ruling
   *   houses married each other in the forty years before the game began
   *   (Houses.weddings), the war ended a year or two before the latest
   *   such wedding, and that marriage is the settlement. Where they did
   *   not, the war is dated by seed and the peace has no marriage in it,
   *   which people there also have something to say about; a wedding
   *   still to come is a betrothal the settlement made.
   *
   *   THE PEOPLE are kin of the houses, through Houses.kinOf, and the
   *   rulers who signed are whoever headed each house that year.
   *
   * MEASURED (24 seeds, 38 old wars; a galaxy has 1 to 3): ended 3.8 to
   * 40 years before the game, median 19; 34 sealed by a wedding the
   * family page shows (18 of them the present ruler's own), 4 by none;
   * no two over one star; and the loser always had a star in reach.
   *
   * Returns, per pair of rivals:
   *   { id, a, b, winner, loser, star, starName, t0, t1, months, name,
   *     treaty, commander, governor, signed: {winner, loser}, wedding,
   *     cost, grudge, ago(t) }
   * Cost: built once a galaxy (two Wars.targetOf a pair, a few ms), cached. */
  var OLD = typeof WeakMap !== 'undefined' ? new WeakMap() : null;
  var COSTS = [
    'Nobody ever published a figure. The yards at {star} were still pulling hulls out of orbit five years on.',
    'Four thousand dead, most of them in the first month, most of them crews.',
    'Eleven ships and a station ring. The ring is still there, sealed.',
    'More were lost to the blockade than to the guns. {star} remembers which winter.',
    'The lists were read out in {seat} for nine days.',
    'A small war, the histories say. It was not small at {star}.'
  ];
  var OLD_GRUDGE = [
    'the governor opened the docks without a shot, and was paid for it',
    'the relief fleet was ready and was never sent',
    'the settlement was signed over the heads of everyone who had fought',
    'the prisoners came home a year later than the treaty said',
    'the surveys that started it were false, and the people who drew them knew',
    'their own second house voted for the peace'
  ];
  function oldWars(gal) {
    var got = OLD && OLD.get(gal);
    if (got) return got;
    var out = [], emps = (gal.factions || []).filter(function (f) { return !f.parentId && !f.outlaw && !f.minor; });
    for (var i = 0; i < emps.length; i++) for (var j = i + 1; j < emps.length; j++) {
      var a = emps[i].id, b = emps[j].id;
      if (!(gal.rivals && gal.rivals[a] && gal.rivals[a][b])) continue;
      var o = oldWar(gal, a, b, out);
      if (o) out.push(o);
    }
    if (OLD) OLD.set(gal, out);
    return out;
  }
  /* `sofar`: the galaxy's old wars already made. An empire with two rivals
   * has two old wars, and the first draft had the Notar Union take Rhoolm
   * from BOTH its neighbours (kawartha) - each loser's fleet would go for
   * the same star, so each old war was over it - under two treaties both
   * called the Peace of Thalis. A star is lost once, and no two old wars
   * in a galaxy share a name, a treaty or a grievance. */
  function oldWar(gal, a, b, sofar) {
    var key = 'old|' + a + '|' + b, rng = new RNG('warstory|' + gal.seed + '|' + key);
    var flip = rng.next() < 0.5, winner = flip ? a : b, loser = flip ? b : a;
    var skip = {}, used = {};
    (sofar || []).forEach(function (x) { skip[x.star] = 1; used[x.name] = used[x.treaty] = used[x.grudge] = used[x.cost0] = 1; });
    function fresh(list) { var ok = list.filter(function (x) { return !used[x]; }); return rng.pick(ok.length ? ok : list); }
    var tg = Wars.targetOf(gal, loser, winner, 0, skip);
    if (!tg) {
      /* Nothing of the winner's in the loser's reach: then it went the
       * other way, if it can have. */
      var other = Wars.targetOf(gal, winner, loser, 0, skip);
      if (other) { tg = other; var x = winner; winner = loser; loser = x; }
    }
    if (!tg) {
      /* No border within a fleet's reach either way (it happens: two
       * powers that are rivals across open space). The winner's star
       * nearest the loser's capital, then. */
      var cap0 = gal.byId[fac(gal, loser).capitalId], best = null, bd = Infinity;
      Wars.summaries(gal).list.forEach(function (r) {
        if (r.empire !== winner || r.held || skip[r.id]) return;
        var d = Math.pow(r.x - cap0.x, 2) + Math.pow(r.y - cap0.y, 2) + Math.pow(r.z - cap0.z, 2);
        if (d < bd) { bd = d; best = r; }
      });
      tg = best;
    }
    if (!tg) return null;
    var rw = rulerOf(gal, winner), rl = rulerOf(gal, loser), wed = null, promised = null;
    [[rw, rl], [rl, rw]].forEach(function (pr) {
      var head0 = Houses.at(gal, pr[0].id, 0).head.id;
      Houses.weddings(gal, pr[0].id).forEach(function (m) {
        if (m.mate.houseId !== pr[1].id) return;
        var rec = { t: m.t, of: pr[0].id, into: pr[1].id, who: m.name, mate: m.mate.name, ruling: pr[0].id + '|' + m.k === head0 };
        /* Somebody still living on day one, wed two to forty years before
         * it; and of two such, the one who rules now - "the reason the two
         * RULERS were married off" - before an heir's. */
        if (m.t <= -2 * YEAR && m.t >= -40 * YEAR && m.dies > 0) { if (!wed || (rec.ruling && !wed.ruling) || (rec.ruling === wed.ruling && m.t > wed.t)) wed = rec; }
        else if (m.t > -2 * YEAR && m.t < 12 * YEAR) { if (!promised || m.t < promised.t) promised = rec; }
      });
    });
    var t1 = wed ? wed.t - (0.6 + rng.next() * 1.4) * YEAR : -(6 + rng.next() * 22) * YEAR;
    var months = 5 + rng.int(0, 11), t0 = t1 - months * MONTH;
    var star = tg.name, ra = roles(gal, winner), rb = roles(gal, loser);
    var gh = governorHouse(gal, loser, tg.id);
    var NAMES = ['the ' + star + ' War', (sofar || []).some(function (x) { return / Months$/.test(x.name); }) ? 'the ' + star + ' War' : 'the ' + cap(num(months)) + ' Months',
                 'the War of the ' + star + ' Surveys', 'the ' + star + ' Winter'];
    var TREATY = ['the ' + star + ' Settlement', 'the Peace of ' + rw.seat, 'the ' + rl.seat + ' Articles'];
    var o = {
      id: key, old: true, a: a, b: b, winner: winner, loser: loser, att: winner, def: loser,
      star: tg.id, starName: star, t0: t0, t1: t1, months: months,
      name: fresh(NAMES), treaty: fresh(TREATY),
      commander: Houses.kinOf(gal, ra.hawk.id, key + '|commander', t1),
      governor: Houses.kinOf(gal, gh.id, key + '|governor', t1),
      signed: { winner: Houses.at(gal, rw.id, t1).head, loser: Houses.at(gal, rl.id, t1).head },
      houses: { winner: rw, loser: rl, hawk: ra.hawk, held: gh },
      wedding: wed, promised: wed ? null : promised,
      cost0: fresh(COSTS), grudge: fresh(OLD_GRUDGE)
    };
    o.cost = fill(o.cost0, { star: star, seat: rl.seat });
    o.commander.title = 'Commander'; o.governor.title = 'Governor';
    return o;
  }
  /* The old war between two empires, either order, or the one over a star. */
  function oldWarOf(gal, a, b) {
    return oldWars(gal).filter(function (o) {
      return b === undefined ? (o.star === a || o.a === a || o.b === a) : ((o.a === a && o.b === b) || (o.a === b && o.b === a));
    })[0] || null;
  }
  /* WAS THIS PERSON IN IT? `who` is { key, empire, age? }. Somebody of
   * either side old enough to have been eighteen when it ended, at a rate
   * that thins the further back it was; the answer is fixed by their key.
   * Returns { war, side: 'winner'|'loser', where } or null. With no age
   * given the rate alone decides - the caller is saying "somebody about
   * the right age". */
  var POSTS = ['on the {star} blockade', 'loading casualties at {star}', 'in the yards, turning haulers into something with guns',
               'on a picket nobody relieved for five months', 'aboard the flagship, below the waterline of it', 'at {star}, on the dock, the day the flag changed',
               'on a courier, carrying terms back and forth'];
  function veteran(gal, who, t) {
    if (!who || !who.empire) return null;
    var emp = Wars.empireOf(gal, who.empire) || who.empire, got = null;
    oldWars(gal).forEach(function (o) {
      if (got || (o.winner !== emp && o.loser !== emp)) return;
      var since = ((t || 0) - o.t1) / YEAR;
      if (who.age !== undefined && who.age - since < 18) return;
      var rate = who.age !== undefined ? 0.45 : Math.max(0.04, 0.3 - since / 150);
      if (roll(gal, 'vet|' + o.id + '|' + who.key) >= rate) return;
      got = { war: o, side: o.winner === emp ? 'winner' : 'loser',
              where: fill(pick(POSTS, gal, 'post|' + o.id + '|' + who.key), { star: o.starName }) };
    });
    return got;
  }
  /* Is today the day the old war ended, give or take? Ports keep it. */
  /* `starId`: the star the old war was over keeps the day whoever holds
   * it now - Rhoolm changed hands again in kawartha's month 19, and the
   * dock that had kept the day for seventeen years stopped. */
  function anniversary(gal, emp, t, starId) {
    var e = Wars.empireOf(gal, emp) || emp, hit = null;
    oldWars(gal).forEach(function (o) {
      if (o.winner !== e && o.loser !== e && o.star !== starId) return;
      var yrs = (t - o.t1) / YEAR, off = Math.abs(yrs - Math.round(yrs)) * 365;
      if (off <= 2 && Math.round(yrs) > 0) hit = { war: o, years: Math.round(yrs) };
    });
    return hit;
  }

  /* ---- news with an age (design section 4) --------------------------------------
   * "War news rides ships, at the speed rumour already travels, but with
   * no limit on how many stars it crosses: it loses detail with distance
   * and never stops. A far port is talking about last month."
   *
   * THE SAME ROADS AS RUMOUR. rumours.js sends news between each star and
   * its four nearest, at the seven hours a light year a ship flies plus a
   * day's wait for a departure; three hops and it stops. This is that
   * graph and that speed without the stop. The graph is rebuilt here
   * rather than borrowed (rumours.js keeps its own private, and needs V
   * and a live G to load at all) - if LINKS or COURIER_WAIT change there,
   * change them here.
   *
   * IS IT ONE GRAPH? Nearest-four links need not join up, and where they
   * did not, rumour would simply never cross and war news would have to
   * ("never stops"). Measured: on all 24 seeds it IS one piece. The join
   * in roads() - islands tied at their closest pair of stars - is kept
   * as the guard for the seed where it is not, and the test holds "news
   * reaches every star" on twenty.
   *
   * MEASURED, from every contested star to every settled star (24 seeds,
   * 40,962 pairs, tools/measure-warstory.cjs news): the news is 1.4 to 84
   * days old, median 27 (p10 11, p90 53); inside the two empires at war,
   * median 25. Hops 1 to 26, median 8 (p10 3, p90 16). So "a far port is
   * talking about last month" is the MEDIAN port, and a war of two to six
   * months is over at the far end before the far end hears it began.
   * The detail levels are cut on those hops:
   *
   *   3  up to NEAR_HOPS (4): names, odds, the commander. 17% of ports.
   *   2  up to FAR_HOPS (12): which star, which powers, who won. 61%.
   *   1  beyond: that there is fighting, and roughly whose. 21%.
   *
   * By relay, an hour a hop (comsats.js HOP_H) and nothing lost: a wire
   * does not paraphrase. */
  var LINKS = 4, COURIER_WAIT = DAY, RELAY_HOP = HOUR;
  var NEAR_HOPS = 4, FAR_HOPS = 12;
  var ROADS = typeof WeakMap !== 'undefined' ? new WeakMap() : null;
  function d3(a, b) { var dx = a.x - b.x, dy = a.y - b.y, dz = a.z - b.z; return Math.sqrt(dx * dx + dy * dy + dz * dz); }
  /* Cost: once a galaxy, ~500 x 500 distances and a sort a star: 57 ms. */
  function roads(gal) {
    var got = ROADS && ROADS.get(gal);
    if (got) return got;
    var stars = gal.stars.filter(function (s) { return s.exotic !== 'mag'; }), out = {}, pieces = 1;
    stars.forEach(function (a) { out[a.id] = {}; });
    stars.forEach(function (a) {
      stars.filter(function (b) { return b !== a; }).map(function (b) { return { id: b.id, d: d3(a, b) }; })
        .sort(function (x, y) { return x.d - y.d || (x.id < y.id ? -1 : 1); }).slice(0, LINKS)
        .forEach(function (n) { out[a.id][n.id] = n.d; out[n.id][a.id] = n.d; });
    });
    /* Join the islands, nearest pair first, until there is one. */
    for (var guard = 0; guard < 64; guard++) {
      var comp = {}, n = 0;
      stars.forEach(function (s) {
        if (comp[s.id] !== undefined) return;
        var q = [s.id]; comp[s.id] = n;
        while (q.length) { var c = q.pop(); for (var k in out[c]) if (comp[k] === undefined) { comp[k] = n; q.push(k); } }
        n++;
      });
      if (guard === 0) pieces = n;
      if (n <= 1) break;
      var best = null;
      stars.forEach(function (a) {
        if (comp[a.id] !== 0) return;
        stars.forEach(function (b) {
          if (comp[b.id] === 0) return;
          var d = d3(a, b);
          if (!best || d < best.d) best = { a: a.id, b: b.id, d: d };
        });
      });
      out[best.a][best.b] = best.d; out[best.b][best.a] = best.d;
    }
    got = { links: out, pieces: pieces, from: {} };
    if (ROADS) ROADS.set(gal, got);
    return got;
  }
  /* How long news takes from one star to every other, by ship and by wire:
   * { starId: { t: seconds by ship, hops } }. Cost: one Dijkstra over ~500
   * stars the first time an origin is asked for (10 ms, the simple scan);
   * cached. A galaxy has under a dozen contested stars and three capitals. */
  function spread(gal, from) {
    var R = roads(gal);
    if (R.from[from]) return R.from[from];
    var hpl = ((global.Galaxy && global.Galaxy.HOURS_PER_LY) || 7) * HOUR, res = {}, done = {};
    if (!R.links[from]) return (R.from[from] = res);
    res[from] = { t: 0, hops: 0 };
    for (;;) {
      var cur = null, ct = Infinity;
      for (var id in res) if (!done[id] && res[id].t < ct) { ct = res[id].t; cur = id; }
      if (cur === null) break;
      done[cur] = true;
      var nb = R.links[cur];
      for (var nid in nb) {
        if (done[nid]) continue;
        var tt = ct + nb[nid] * hpl + COURIER_WAIT;
        if (!res[nid] || tt < res[nid].t) res[nid] = { t: tt, hops: res[cur].hops + 1 };
      }
    }
    return (R.from[from] = res);
  }
  function relayHops(opts, origin, hops) {
    var r = opts && opts.relay;
    if (typeof r === 'function') r = r(origin);
    if (r === true) return hops;
    return typeof r === 'number' && r >= 0 ? r : null;
  }
  /* WHAT A PORT AT THIS STAR KNOWS, and how old it is. One entry a war
   * anybody there could be talking about, nearest (freshest) first:
   *
   *   { id, story, war, beat, asOf, age, hops, detail, via, stale, here }
   *
   * `beat` is the beat the war was in when the news LEFT - `asOf`, which
   * is `age` seconds ago - so a port a month's sailing away is still
   * talking about the siege a fortnight after the flag changed, and
   * `stale` says so (the beat now is another one). `via` is 'ships' or
   * 'relay'. News of the fighting leaves from the contested star; talk of
   * hunger and truces leaves from the attacker's capital, where it is
   * being argued.
   *
   * opts.relay: true when the player's own com-sat chain reaches every
   * origin; or a function(originStarId) returning true, false, or the
   * chain's own hop count (Comsats.reachFrom gives exactly that map). It
   * is a parameter and not a read of G so that this stays a pure function
   * of what it is handed.
   *
   * Cost: one cached Dijkstra per origin, then a pass over the wars. */
  function newsAt(gal, G, starId, t, opts) {
    var ix = index(gal, G, t), out = [];
    ix.list.forEach(function (s) {
      if (s.lean > t || s.afterEnd + YEAR < t) return;
      var e = knownOf(gal, s, starId, t, opts);
      if (e) out.push(e);
    });
    return out.sort(function (a, b) { return a.age - b.age || (a.id < b.id ? -1 : 1); });
  }
  function knownOf(gal, s, starId, t, opts) {
    function lagFrom(origin) {
      var sp = spread(gal, origin)[starId];
      if (!sp) return null;
      var rh = relayHops(opts, origin, sp.hops);
      return rh !== null ? { lag: rh * RELAY_HOP, hops: sp.hops, via: 'relay' } : { lag: sp.t, hops: sp.hops, via: 'ships' };
    }
    var a = lagFrom(s.star), beat = a ? beatOf(s, t - a.lag) : null, src = a;
    if (!beat || quiet(beat)) {
      var c = lagFrom(fac(gal, s.att).capitalId);
      if (!c) return null;
      var b2 = beatOf(s, t - c.lag);
      if (!b2) return null;
      beat = b2 === 'lean' ? 'lean' : 'hunger'; src = c;
    }
    return { id: s.id, story: s, war: s.war, beat: beat, asOf: t - src.lag, age: src.lag, hops: src.hops, via: src.via,
             detail: src.via === 'relay' || src.hops <= NEAR_HOPS ? 3 : src.hops <= FAR_HOPS ? 2 : 1,
             stale: beat !== beatOf(s, t), here: s.star === starId && !quiet(beat) };
  }

  /* WHAT THE PLAYER HAS HEARD. G.warsHeard[warId] = { t: first told,
   * beat: the furthest beat told of, d: the most detail }. It is saved
   * (save.js) because it cannot be derived: it depends on where the player
   * docked and whom they called. hear() takes a newsAt list (or one
   * entry), marks it, and returns only what was NEW - a war not heard of
   * before, or a beat further along - each with a dated line for the
   * journal: { war, beat, t, text }. Cost: the list. */
  var BEAT_RANK = { lean: 0.5, hunger: 1, eve: 2, war: 3, fall: 4, relief: 4, after: 5 };
  function hear(G, news, t, gal) {
    if (!G || !news) return [];
    if (!news.length && news.id) news = [news];
    var H = G.warsHeard || (G.warsHeard = {}), fresh = [];
    for (var i = 0; i < news.length; i++) {
      var n = news[i], was = H[n.id];
      if (was && BEAT_RANK[was.beat] >= BEAT_RANK[n.beat] && was.d >= n.detail) continue;
      var further = !was || BEAT_RANK[n.beat] > BEAT_RANK[was.beat];
      H[n.id] = { t: was ? was.t : t, beat: further ? n.beat : was.beat, d: Math.max(was ? was.d : 0, n.detail) };
      if (further) fresh.push({ war: n.id, beat: n.beat, t: n.asOf, kind: 'war', text: gal || G.galaxy ? journalLine(gal || G.galaxy, G, n) : null });
    }
    return fresh;
  }
  function heard(G, warId) { return !!(G && G.warsHeard && G.warsHeard[warId]); }
  function heardFn(G, f) { return typeof f === 'function' ? f : f && typeof f === 'object' ? function (id) { return !!f[id]; } : function (id) { return heard(G, id); }; }

  /* ---- the odds in words ----------------------------------------------------------
   * "The dock gives the odds in words ('even money', 'nobody is betting
   * on them') and they move when the player acts." About the attacker.
   * The engine's odds run 0.31 to 0.76 on 24 seeds, median 0.53, p10 0.42,
   * p90 0.67 (the design had 0.26 to 0.80 on its 20). The first cut of
   * these bands was drawn from the plausible-looking ends of that range
   * and measured as: "nobody is betting on them" 0 wars of 390, "a
   * formality" 0, "long odds" 2% - three of seven phrases nobody would
   * ever hear (doctrine 6, again). They are cut now where wars fall, and
   * the two end phrases are the ones only a pilot's own push reaches:
   * Wars.ODDS_CAP is 0.12, so a war at 0.40 that the player spends a
   * season against really does become one nobody is betting on. */
  var ODDS = [
    [0.30, 'nobody is betting on them'],
    [0.40, 'long odds'],
    [0.47, 'against them, though not by much'],
    [0.55, 'even money'],
    [0.63, 'theirs to lose'],
    [0.72, 'the smart money stopped taking it'],
    [2,    'a formality']
  ];
  function oddsWords(p) { for (var i = 0; i < ODDS.length; i++) if (p < ODDS[i][0]) return ODDS[i][1]; return ODDS[ODDS.length - 1][1]; }
  function oddsLine(gal, G, s, t) {
    if (typeof s === 'string') s = story(gal, G, s, t);
    var p = Wars.oddsOf(s.war);
    return cap(short(gal, s.att)) + ' at ' + s.starName + ': ' + oddsWords(p) + '.';
  }

  /* ---- the words -------------------------------------------------------------------
   * Written the way the game already talks (captains.js, rumours.js):
   * short, specific, said by somebody with a reason to say it. "A news
   * ticker" is the design's first anti-goal - "if a war reaches the player
   * as a feed of headlines about strangers, this has failed even if every
   * line is true" - so every line that can name a person names one, and
   * names the same one each time (the cast is a function of the war).
   *
   * Which of two lines is said is a hash of the war and the place, so a
   * port says the same thing all week and two ports do not say it alike. */
  function tokens(gal, G, s, t) {
    var c = cast(gal, G, s, t), w = s.war, env = c.envoy;
    return {
      att: the(gal, w.att), Att: cap(the(gal, w.att)), atts: short(gal, w.att), def: the(gal, w.def), Def: cap(the(gal, w.def)), defs: short(gal, w.def),
      star: s.starName, cmd: c.commander.name, gov: c.governor.name, hawk: hs(c.hawk.house), dove: hs(c.dove.house),
      seat: c.hawk.house.seat, defseat: c.defRuler.house.seat,
      envoy: env ? env.name : null, warname: warName(gal, G, s, t), Warname: cap(warName(gal, G, s, t)),
      left: span(s.t0 - t), Left: cap(span(s.t0 - t)), sincestart: span(t - s.t0), ago: span(t - s.t1),
      odds: oddsWords(Wars.oddsOf(w)), Odds: cap(oddsWords(Wars.oddsOf(w))),
      prevstar: s.prev ? s.prev.starName : null, peace: s.prev ? span(t - s.prev.t1) : null, date0: dateWord(s.t0), date1: dateWord(s.t1),
      n: num(2 + Math.floor(roll(gal, 'n|' + s.id) * 7)), c: c
    };
  }
  function choose(list, gal, what) {
    return list && list.length ? list[Math.floor(roll(gal, 'line|' + what) * list.length) % list.length] : null;
  }
  /* A line, filled and with its first letter up: half the templates open
   * on a name or a number ("{ago} since...") and the first smoke run had
   * docks saying "twenty-two years since the Noame War". */
  function said(tpl, k) { return cap(fill(tpl, k)); }

  var DOCK = {
    here: {
      eve: ['{atts} ships have been counted off {star} twice this month. Berths out are going at three times the fare.',
            'The governor’s office says there is no cause for alarm, which is the first thing it has said all year. {gov} has sent the family inward.'],
      eveT: ['The truce runs out in {left} and {star} is the name everybody says. Berths out are going at three times the fare.',
             '{Left} of truce left. {gov} is counting hulls. The dock is counting berths.'],
      war: ['{star} is under {atts} guns. {cmd} commands, and nothing leaves unsearched. {gov} has not left the station.',
            '{sincestart} of it now. {cmd}’s pickets take one ship in three apart. Medicine is last month’s price, twice.'],
      fall: ['{star} flies {atts} colours as of {ago} ago. Same dock, same faces, new stamps on everything.',
             '{gov} handed over the seals {ago} ago. {cmd} has the governor’s rooms. The customs forms have not been reprinted yet.'],
      relief: ['{Att} pulled back from {star} {ago} ago. {gov} held it. Nobody here is calling it over.',
               'The pickets went home {ago} ago. {gov} is still governor, and the dock is still counting who left.'],
      afterW: ['{Warname} ended {ago} ago. The flag is {atts} now. The people are who they were.',
               '{ago} under {atts} stamps. The old customs men work the same desks in the new coats.'],
      afterL: ['{Warname} ended {ago} ago and {star} is still {defs}. People here keep a bag packed.',
               '{gov} is still governor, {ago} on. The berths out never did go back to the old fare.']
    },
    att: {
      lean: ['The assay office has stopped posting the reserve figures. It used to post them weekly.',
             'Ore is up a little, again. Nobody is saying anything about it yet, which is how you know they have noticed.'],
      leanT: ['{peace} of truce. The yards are full of ships being put back together, and {hawk} has gone quiet.',
              '{peace} since {prevstar}. The lists are still going up at the dock office. Ore costs what it did.'],
      hunger: ['Ore is up again. {hawk} says the answer is across the border, and says it louder every week.',
               'Three smelters on short shifts. {dove} wants to buy ore. {hawk} wants to go and get it.'],
      hungerT: ['{Left} left on the truce. {hawk} counts the days out loud. {dove} would rather nobody counted.',
                'The truce after {prevstar} has {left} to run. Ore is no cheaper than the day it was signed.'],
      eve: ['The fleet is fitting out and nobody says where for. Everybody says {star}.',
            '{cmd} has been given the fleet. {hawk} is pleased. {dove} has moved its ships out of the yards.'],
      eveT: ['The truce ends in {left}. {cmd} has the fleet, and {star} is the word in every bar.',
             '{Left}, then the truce is out. {dove} asked for an extension and was not answered.'],
      war: ['{cmd} has the fleet at {star}. The dock’s word on it: {odds}.',
            'The lists from {star} go up at the dock office at noon. {hawk} reads them out. {dove} pays the pensions.'],
      fall: ['{star} is ours, the dock says. {hawk} is buying. {dove} is asking what it cost.'],
      relief: ['The fleet is home from {star} without it. {cmd} has been recalled, and {hawk} is not at table.']
    },
    def: {
      eve: ['{atts} ore is short and their fleet is fitting out. The talk is {star}.'],
      eveT: ['The {atts} truce ends in {left}, and everybody knows which way their fleet points. {star}.'],
      war: ['{star} is holding, last anyone heard. {gov} governs; {cmd} is outside with the {atts} fleet. {Odds}, they say, and they mean for the other side.'],
      fall: ['{star} is gone. {gov} handed it over {ago} ago. The people who left are coming in by the back lanes.'],
      relief: ['{star} held. {gov} is being called a hero in {defseat}, by people who sent no ships.']
    },
    far3: {
      eve: ['Off a ship from {star}, {age} old: {att} is about to go for it. {cmd} has their fleet.'],
      war: ['Off a ship from {star}, {age} old: {att} has it under blockade. {cmd} commands, {gov} holds. {Odds}.'],
      fall: ['Off a ship from {star}, {age} old: it fell to {att}. {gov} handed it over.'],
      relief: ['Off a ship from {star}, {age} old: {gov} held it. {Att} has pulled back.']
    },
    far2: {
      eve: ['News {age} old: {att} and {def} are squaring up over {star}.'],
      war: ['News {age} old: {att} and {def} are fighting over {star}.'],
      fall: ['News {age} old: {att} took {star} off {def}.'],
      relief: ['News {age} old: {def} held {star} against {att}.']
    },
    far1: {
      eve: ['A long hauler’s crew says the {atts} and the {defs} are at it again, somewhere {age} from here. Nobody has a name for where.'],
      war: ['A long hauler’s crew says the {atts} and the {defs} are at it again, somewhere {age} from here. Nobody has a name for where.'],
      fall: ['Somebody says a star changed hands out {atts} way. Somebody else says it did not. It was {age} ago either way.'],
      relief: ['Somebody says a star changed hands out {atts} way. Somebody else says it did not. It was {age} ago either way.']
    },
    /* The port knows the date the truce ends, and that date has passed,
     * and no ship has come in since. */
    blind: ['The truce will have run out {over} ago, and {star} was the name everybody said. No ship has come in since to say what happened.']
  };

  /* THE DOCK: one line at most, the nearest thing first (design section
   * 4, "the way raid news already arrives"). What a port says is what has
   * REACHED it (newsAt), so the line a month's sailing away is a month
   * behind. Order: a war over this star; the day the old war ended, on
   * the day; this star's own power, attacking or attacked; the freshest
   * news from anywhere else; and where there is nothing live at all -
   * which is every dock for the first nine months of a career - the old
   * war.
   *
   * dockNews returns { text, key, kind, war, beat, news } or null; `key`
   * changes when there is something new to say, so the caller can keep
   * the last key shown and stay quiet until it changes. dockLine is the
   * text alone. opts: { relay } as newsAt; { quiet: fraction } leaves the
   * old-war line out that share of the time, by port and month, so it is
   * not on every dock every day (default 0).
   * Cost: newsAt, then one cast. Well under a millisecond warm. */
  function dockNews(gal, G, starId, t, opts) {
    G = G || {};
    var news = newsAt(gal, G, starId, t, opts), own = Wars.ownerAt(gal, G, starId, t);
    var here = null, mine = null, far = null;
    news.forEach(function (n) {
      if (n.here) { if (!here || n.story.t0 > here.story.t0) here = n; return; }
      if (n.beat === 'after') return;
      if (n.story.att === own || (n.story.def === own && !quiet(n.beat))) {
        if (!mine || BEAT_RANK[n.beat] > BEAT_RANK[mine.beat] || (n.story.att === own && mine.story.att !== own && !quiet(n.beat))) mine = n;
        return;
      }
      if (!quiet(n.beat) && !far) far = n;
    });
    var n = here || mine || far;
    /* One day a year the old war comes before everything but a war on top
     * of the dock itself. */
    if (!n || (!here && own && anniversary(gal, own, t, starId))) return oldDock(gal, G, starId, own, t, opts);
    var s = n.story, k = tokens(gal, G, s, t), set, slot = n.beat, truce = s.regime === 'truce';
    k.age = span(n.age);
    if (n === here) {
      set = DOCK.here;
      if (slot === 'after') slot = s.war.won ? 'afterW' : 'afterL';
    } else if (n === mine) set = s.att === own ? DOCK.att : DOCK.def;
    else set = n.detail >= 3 ? DOCK.far3 : n.detail === 2 ? DOCK.far2 : DOCK.far1;
    if ((slot === 'eve' || quiet(slot)) && truce && set[slot + 'T']) slot += 'T';
    var list = set[slot];
    /* News of the eve that has outlived the eve. */
    if (n.beat === 'eve' && t >= s.t0) {
      if (truce) { list = DOCK.blind; k.over = span(t - s.t0); }
      else { k.left = 'days'; k.Left = 'Days'; }
    }
    if (!list) return oldDock(gal, G, starId, own, t, opts);
    var text = said(choose(list, gal, s.id + '|' + starId + '|' + slot), k);
    if (n === here && n.beat === 'after' && battleground(gal, G, starId, t).flags > 1) text += ' People here have lived under both flags.';
    return { text: text, key: s.id + '|' + n.beat + (list === DOCK.blind ? '|blind' : ''), kind: n === here ? 'here' : n === mine ? 'own' : 'far',
             war: s.id, beat: n.beat, news: n };
  }
  function dockLine(gal, G, starId, t, opts) { var d = dockNews(gal, G, starId, t, opts); return d ? d.text : null; }

  var OLD_DOCK = {
    star: ['{star} flew {losers} colours until {ago} ago. Anyone over {grey} can tell you which bar the garrison drank in.',
           'They still call the lower ring by its {losers} name here. {name} was {ago} ago.'],
    winner: ['{ago} since {name}. The yards here still paint {cmd}’s name on a hull every year.',
             '{treaty} was signed {ago} ago. The {losers} have never agreed that it settled anything.'],
    loser: ['{star} has been {winners} for {ago}. Here they will tell you how: {grudge}.',
            'There is a wall of names by the dock office. {Name}, {ago} ago. Fresh flowers, still.'],
    day: ['{years} years today since {treaty}. Half the dock is drinking to it and the other half is not drinking at all.']
  };
  function oldTokens(gal, o, t) {
    var since = (t || 0) - o.t1;
    return { star: o.starName, winners: short(gal, o.winner), losers: short(gal, o.loser), winner: the(gal, o.winner), loser: the(gal, o.loser),
             Winner: cap(the(gal, o.winner)), Loser: cap(the(gal, o.loser)),
             name: o.name, Name: cap(o.name), treaty: o.treaty, Treaty: cap(o.treaty), cmd: o.commander.name, gov: o.governor.name,
             ago: span(since), grudge: o.grudge, months: num(o.months), grey: num(Math.floor(since / YEAR / 5) * 5 + 20),
             years: num(Math.round(since / YEAR)), cost: o.cost };
  }
  function oldDock(gal, G, starId, own, t, opts) {
    if (!own) return null;
    var day = anniversary(gal, own, t, starId), o = (day && day.war) || oldWarOf(gal, starId) || null;
    /* An empire with two rivals has two old wars: the port talks about
     * the one fought nearer to it, which is a fact of the port. */
    if (!o) {
      var st = gal.byId[starId], bd = Infinity;
      oldWars(gal).forEach(function (x) {
        if (x.winner !== own && x.loser !== own) return;
        var d = d3(st, gal.byId[x.star]);
        if (d < bd) { bd = d; o = x; }
      });
    }
    if (!o) return null;
    var slot = day ? 'day' : o.star === starId ? 'star' : o.winner === own ? 'winner' : 'loser';
    if (!day && opts && opts.quiet && roll(gal, 'quiet|' + starId + '|' + Math.floor(t / MONTH)) < opts.quiet) return null;
    return { text: said(choose(OLD_DOCK[slot], gal, o.id + '|' + starId + '|' + slot), oldTokens(gal, o, t)),
             key: o.id + '|' + slot + (day ? '|' + day.years : ''), kind: 'old', war: o.id, beat: 'old', news: null };
  }

  /* ---- what a person says ---------------------------------------------------------
   * "What somebody says depends on their house, their side and what they
   * stand to lose." `who` is
   *   { key, empire, houseId?, star?, age? }
   * key: who they are, stable (a captain's key, an npc's id). empire: the
   * power they belong to - a minor power or a band is walked up to the
   * empire it sits in. houseId: where they are kin of a house (Houses.kin
   * gives it). star: where they are standing.
   *
   * They talk about the war that has REACHED them (newsAt at who.star; the
   * true state where no star is given - a ruler's own kin on the band
   * would know). No live war anywhere near them: the old war, which is
   * most of what anybody says for the first year.
   * Returns a string, or null for somebody with nothing to say.
   * Cost: as dockNews. */
  var SAY = {
    hawk: {
      lean: ['The reserve figures are a year from being a problem. I intend to say so for a year.'],
      leanT: ['We rest, we refit, and the mines get no deeper while we do it.'],
      hunger: ['We pay {defs} prices for ore that is a week from our own border. I do not see what there is to discuss.',
               'My house has said the same thing for {n} years. The mines are saying it now.'],
      eve: ['{cmd} is ours, and ready. {star} will be a short business.', 'Ask {dove} what their plan was. It was to wait.'],
      war: ['{cmd} will have {star} before the season turns. Then people will remember who said so.'],
      won: ['{star}. We said so. {dove} voted against the estimates and will be at the dinner all the same.'],
      held: ['{cmd} was let down. Somebody told the {defs} what was coming, and I mean to know who.']
    },
    dove: {
      lean: ['Lean years come and go. My grandmother saw two, and no war came of either.'],
      leanT: ['A year of truce. I would like one conversation in it that is not about what happens after.'],
      hunger: ['There is ore to be bought. It costs less than a fleet. I have the figures, if anyone in {seat} would read them.',
               '{hawk} has wanted this since before the mines ran thin. The mines are the excuse.'],
      eve: ['Every hull {hawk} sends to {star} is a hull that is not hauling. We are going to be poorer and call it winning.'],
      war: ['My house has {n} ships tied up in a blockade I voted against. Ask me again when the lists come in.'],
      won: ['We have {star}, and a garrison to pay for, and the {defs} will want it back in a year. Congratulations to everyone.'],
      held: ['I take no pleasure in it. Some. {hawk} will be quieter for a season.']
    },
    inlaw: {
      eve: ['{envoy} is family. That is all I will say on a dock.'],
      war: ['It is hard to explain to an outsider. We will all be at the same weddings afterwards.', '{envoy} has not written since it began. Nobody expected a letter. Everybody looks for one.'],
      won: ['It is done, and {envoy} still sits at the same table. I would not want that chair.'],
      held: ['It is done, and {envoy} still sits at the same table. I would not want that chair.']
    },
    govkin: {
      eve: ['{gov} is my blood, and has been told to hold {star} with what is there. There is not much there.'],
      war: ['{gov} is my blood and is still in that station. Do not tell me the odds.'],
      won: ['{gov} handed over the seals and walked out past their guns. They are calling that surrender in {defseat}.'],
      held: ['{gov} held it. The house will be asked to do it again in a year, with less.']
    },
    here: {
      eve: ['I have a berth on the ninth. If you hear of an earlier one, I never asked.', 'My mother packed for the last one. She has not unpacked.'],
      war: ['They search everything. Twice, if it is medicine.', 'You learn which flag to hang by which ships are in.'],
      won: ['New stamps, new customs men, same rent. The rent has never once noticed.', 'The new governor came down to the dock once. People were polite.'],
      held: ['We held. I am told that is good news. Ask me when the pickets have been gone a year.']
    },
    att: {
      lean: ['Short shifts at the smelter since last season. They are calling it maintenance.'],
      leanT: ['My sister came back from {prevstar}. She does not talk about it, and she has not gone back to the yard.'],
      hunger: ['Ore was dear when I signed on and it is dearer now. Somebody is going to do something stupid about it.'],
      hungerT: ['{Left} of truce. My brother’s yard is building pickets on spec.'],
      eve: ['They will not say {star}, so everybody says {star}.'],
      war: ['{cmd} is {hawk}’s, so it will be done the loud way.'],
      won: ['We won {star}. Ore is the price it was.'],
      held: ['They are calling it a withdrawal. {cmd} is not calling it anything, anywhere anybody can hear.']
    },
    def: {
      eve: ['The {atts} are short of ore and long on ships. You know how that sum comes out.'],
      eveT: ['{Left}, and then it is {star}’s turn.'],
      war: ['{gov} is holding {star}. I would not have said it was in them.'],
      won: ['{star} is gone. The people who lost it are still in their offices.'],
      held: ['{star} held. It will hold until the next truce runs out.']
    },
    out: {
      eve: ['Two customers who are about to stop buying from each other. Somebody will have to carry for both.'],
      war: ['Not my war. My insurance, though.', 'The {atts} and the {defs}, over {star}. I route round it and charge for the detour.'],
      won: ['{star} changed hands. The docking fee did not.'], held: ['{star} did not change hands. A lot of people paid a lot for that.']
    },
    syndicate: {
      eve: ['A war is two navies looking at each other. Nobody is looking at us.'],
      war: ['Blockades make prices. We like prices.'],
      won: ['New customs men at {star}. New men are cheaper than old ones, for a year or so.'], held: ['Nothing changed at {star} except what it costs to get in.']
    }
  };
  function says(gal, G, who, t, opts) {
    G = G || {};
    if (!who) return null;
    var f = fac(gal, who.empire), emp = who.empire ? (Wars.empireOf(gal, who.empire) || who.empire) : null;
    var news = (opts && opts.news) || (who.star !== undefined && who.star !== null ? newsAt(gal, G, who.star, t, opts) :
      index(gal, G, t).list.filter(function (s) { return beatOf(s, t); }).map(function (s) {
        return { id: s.id, story: s, war: s.war, beat: beatOf(s, t), age: 0, detail: 3, here: false }; }));
    var pickN = null, rank = -1;
    news.forEach(function (n) {
      var s = n.story, r = (n.here ? 8 : 0) + (s.att === emp ? 4 : s.def === emp && !quiet(n.beat) ? 3 : quiet(n.beat) || n.beat === 'after' ? -9 : 0) + (BEAT_RANK[n.beat] < 5 ? 1 : 0);
      if (r > rank) { rank = r; pickN = n; }
    });
    if (!pickN || rank < 0) return oldWarSays(gal, who, t);
    var s = pickN.story, k = tokens(gal, G, s, t), c = k.c, role;
    var outlaw = f && (f.outlaw || f.parentId === 'outlaw');
    if (who.houseId && who.houseId === c.hawk.house.id && emp === s.att) role = 'hawk';
    else if (who.houseId && who.houseId === c.dove.house.id && emp === s.att) role = 'dove';
    else if (who.houseId && who.houseId === c.governor.houseId) role = 'govkin';
    else if (who.houseId && c.envoy && (who.houseId === c.envoy.home || who.houseId === c.envoy.court)) role = 'inlaw';
    else if (outlaw) role = 'syndicate';
    else if (pickN.here || who.star === s.star) role = 'here';
    else if (emp === s.att) role = 'att';
    else if (emp === s.def) role = 'def';
    else role = 'out';
    var b = pickN.beat, slot = b === 'fall' ? 'won' : b === 'relief' ? 'held' : b === 'after' ? (s.war.won ? 'won' : 'held') : b;
    var set = SAY[role];
    /* {left} is a count of days only where the day is known: a truce. */
    if ((quiet(slot) || slot === 'eve') && s.regime === 'truce' && set[slot + 'T']) slot += 'T';
    var list = set[slot] || (/^(lean|hunger)/.test(slot) ? null : set.war);
    if (role === 'inlaw' && !list) list = SAY[emp === s.att ? 'att' : 'def'][slot];
    if (!list) return oldWarSays(gal, who, t);
    if (b === 'eve' && t >= s.t0) { k.left = 'any day'; k.Left = 'Any day'; }
    return said(choose(list, gal, s.id + '|' + who.key + '|' + role + slot), k);
  }

  /* THE OLD WAR, from somebody's mouth. "It gives day one its veterans,
   * its lost star, its grudges, and the reason the two rulers were married
   * off to each other." Same `who`. A veteran (veteran() above) says where
   * they were; somebody at the star says what the star remembers; the
   * rest say what their side says. opts.about: 'wedding' or 'cost' asks
   * for that line in particular (a talk menu's second question). */
  var OLD_SAY = {
    vetW: ['I was {where}. {ago} ago. We got {star}, and I got a pension I cannot live on.',
           'I was {where}. People tell it as though {cmd} did it alone.'],
    vetL: ['I was {where}. People who were not there call it {name}. We did not call it anything.',
           'I was {where}, {ago} ago. Ask me about {gov} some other day.'],
    star: ['This dock flew {losers} colours until {ago} ago. My grandmother kept both flags in the same drawer.',
           'I was born {losers} and I will die {winners} and I have never moved house.'],
    winner: ['{Name}? {cmd} took {star} in {months} months and the house has dined on it since.',
             'It was settled {ago} ago. The {losers} have never agreed that it was.'],
    loser: ['{star} was ours until {ago} ago. Ask how it was lost: {grudge}.',
            'They call it {treaty}. We call it what {gov} did.'],
    out: ['Before my time on this run. The {winners} and the {losers} fought over {star}, and the {winners} have it. That is all a carrier needs to know.'],
    syndicate: ['We did well out of that one. Both sides paid on time, which is more than either does in peace.'],
    cmdkin: ['{cmd} is my blood. {star} was the making of this house, and the house has not let anybody forget it.'],
    govkin: ['{gov} was my blood. Whatever you have heard about {star}: four hulls, and no relief. Say that when they tell you the rest.'],
    wed: ['{who} married {mate} to seal it. It has held. So far.', 'A wedding ended it: {who} and {mate}. Ask either house who got the better of that.'],
    unwed: ['Nobody was married off after that one. That is why nobody thinks it is finished.'],
    promised: ['There is a betrothal in the settlement: {who}, to {mate}. It has not happened yet. People watch the date.']
  };
  function oldWarSays(gal, who, t, opts) {
    if (!who) return null;
    var f = fac(gal, who.empire), outlaw = !!(f && (f.outlaw || f.parentId === 'outlaw'));
    var emp = who.empire && !outlaw ? (Wars.empireOf(gal, who.empire) || who.empire) : null, vet = outlaw ? null : veteran(gal, who, t), o = vet ? vet.war : null;
    if (!o && who.star !== undefined && who.star !== null) o = oldWarOf(gal, who.star);
    if (!o) {
      var st = who.star !== undefined && who.star !== null ? gal.byId[who.star] : null, bd = Infinity;
      oldWars(gal).forEach(function (x) {
        if (emp && x.winner !== emp && x.loser !== emp) return;
        var d = st ? d3(st, gal.byId[x.star]) : roll(gal, 'which|' + x.id + '|' + who.key);
        if (d < bd) { bd = d; o = x; }
      });
    }
    if (!o) o = oldWars(gal)[0];
    if (!o) return null;
    var k = oldTokens(gal, o, t), about = opts && opts.about, slot;
    if (about === 'cost') return o.cost;
    if (about === 'wedding' || (!about && !vet && !outlaw && roll(gal, 'wedtalk|' + o.id + '|' + who.key) < 0.2)) {
      var m = o.wedding || o.promised;
      slot = o.wedding ? 'wed' : o.promised ? 'promised' : 'unwed';
      if (m) { k.who = m.who; k.mate = m.mate; }
    } else if (vet) { slot = vet.side === 'winner' ? 'vetW' : 'vetL'; k.where = vet.where; }
    else if (outlaw) slot = 'syndicate';
    else if (who.houseId && who.houseId === o.commander.houseId) slot = 'cmdkin';
    else if (who.houseId && who.houseId === o.governor.houseId) slot = 'govkin';
    else if (who.star === o.star) slot = 'star';
    else slot = emp === o.winner ? 'winner' : emp === o.loser ? 'loser' : 'out';
    return said(choose(OLD_SAY[slot], gal, o.id + '|' + who.key + '|' + slot), k);
  }
  /* A house in one sentence: what it wants, fears and has not forgiven. */
  function temperLine(gal, houseId) {
    var h = Houses.byId(gal, houseId), tp = h && Houses.temper(gal, houseId);
    if (!tp) return null;
    return hs(h) + ' wants ' + tp.want.say + ', fears ' + tp.fear.say +
      (tp.grudge.against ? ', and has not forgiven ' + tp.grudge.againstName + ' ' + tp.grudge.say : '') + '.';
  }

  /* ---- the journal ------------------------------------------------------------------
   * One dated line for a piece of news (a newsAt entry). The date on it is
   * when the thing HAPPENED as far as the teller knew (news.asOf), and a
   * line that came a long way says how old it was. Detail follows the
   * news: a far port's line does not name a commander it never heard of. */
  function journalLine(gal, G, n) {
    var s = n.story, k = tokens(gal, G, s, n.asOf), d = n.detail, text;
    var truce = s.regime === 'truce';
    switch (n.beat) {
      case 'lean': text = truce ? '{Att} is resting after {prevstar}. The truce runs to {date0}.' : 'Lean years in {att}: the cheap ore is running thin, and so far only the smelters have said so.'; break;
      case 'hunger': text = truce ? '{Att}’s truce runs to {date0}. {hawk} wants it to be the last.' : 'Ore is short across {att}. {hawk} is arguing for war; {dove} is arguing for anything else.'; break;
      case 'eve': text = d < 2 ? 'The {atts} and the {defs} are close to war.' :
        '{Att} is preparing to move on {star}, which is {defs}' + (truce ? ', when the truce ends on {date0}.' : '.') + (d >= 3 ? ' {cmd} has the fleet.' : ''); break;
      case 'war': text = d < 2 ? 'War between the {atts} and the {defs}. Nobody could say where.' :
        d < 3 ? '{Att} and {def} are at war over {star}.' : '{Warname} began on {date0}: {att} against {def}. {cmd} commands; {gov} holds the station.'; break;
      case 'fall': case 'relief': case 'after':
        text = d < 2 ? 'The war between the {atts} and the {defs} is over. Accounts differ on who has what.' :
          s.war.won ? '{star} fell to {att} on {date1}.' + (d >= 3 ? ' {gov} handed over the seals to {cmd}.' : '')
                    : '{Def} held {star}. {Att} withdrew on {date1}.' + (d >= 3 ? ' {cmd} has been recalled.' : '');
        break;
      default: return null;
    }
    text = said(text, k);
    if (n.age > 3 * DAY) text += ' (News ' + span(n.age) + ' old' + (n.via === 'relay' ? ', by relay' : '') + '.)';
    return text;
  }
  /* A war's own dated lines as they truly fell, up to t: the eve, the
   * start, the end. For a lore page or a "what happened" view of a war the
   * player has heard all of. [{ t, beat, text }]. */
  function chronicle(gal, G, warId, t) {
    var s = story(gal, G, warId, t), out = [];
    if (!s) return out;
    [['lean', s.lean], ['hunger', s.hunger], ['eve', s.eve], ['war', s.t0], [s.war.won ? 'fall' : 'relief', s.t1]].forEach(function (e) {
      if (e[1] > t || (e[0] === 'hunger' && s.hunger === s.eve) || (e[0] === 'lean' && s.lean === s.hunger)) return;
      out.push({ t: e[1], beat: e[0], text: journalLine(gal, G, { story: s, war: s.war, beat: e[0], asOf: e[1], age: 0, detail: 3 }) });
    });
    return out;
  }

  /* ---- the recap card's forward-looking section --------------------------------------
   * "What is coming and how soon." Only about wars the player has heard
   * of (opts.heard: a function(warId), a set, or by default G.warsHeard),
   * and only as far as they have heard: a truce's end is a date everybody
   * knows, so it is given; what happened after a date that has passed is
   * not, until somebody tells them. With nothing heard at all, one line
   * about the peace the galaxy is living on. Soonest first, opts.max
   * lines (default 4): [{ text, kind, t, war }]. Cost: lookups. */
  function recapLines(gal, G, t, opts) {
    G = G || {};
    var ok = heardFn(G, opts && opts.heard), ix = index(gal, G, t), out = [];
    ix.list.forEach(function (s) {
      if (!ok(s.id) || s.afterEnd < t) return;
      var nb = beatOf(s, t), hb = (G.warsHeard && G.warsHeard[s.id] && G.warsHeard[s.id].beat) || 'after', k;
      if (!nb) return;
      k = tokens(gal, G, s, t);
      var hr = BEAT_RANK[hb];
      if (quiet(nb) || nb === 'eve') {
        if (s.regime === 'truce') out.push({ t: s.t0, kind: 'truce', war: s.id,
          text: fill('{Att}’s truce ends in {left}, on {date0}.' + (nb === 'eve' && hr >= 2 ? ' {star} is expected.' : ''), k) });
        else if (nb === 'eve' && hr >= 2) out.push({ t: s.t0, kind: 'eve', war: s.id,
          text: fill('{Att} is likely to move on {star} ', k) + roughly(s.t0 - t) + '.' });
        else if (nb === 'lean') out.push({ t: s.t0, kind: 'lean', war: s.id, text: fill('Lean years in {att}. Nobody there is talking about war yet.', k) });
        else out.push({ t: s.t0, kind: 'hunger', war: s.id, text: fill('{Att} is short of ore, and {hawk} wants a war for it.', k) });
      } else if (nb === 'war') {
        out.push({ t: s.t1, kind: 'war', war: s.id, text: hr >= 3 ? fill('{Warname}: {sincestart} in. {Odds} for the {atts}.', k)
          : s.regime === 'truce' ? fill('{Att}’s truce ran out {sincestart} ago. You have not heard what followed.', k)
          : fill('{Att} was about to move on {star} when you last heard.', k) });
      } else if (hr >= 4) {
        out.push({ t: s.t1 + (Wars.COOLDOWN_M || 12) * MONTH, kind: 'after', war: s.id,
          text: fill(s.war.won ? '{star} fell to {att} {ago} ago.' : '{Def} held {star} {ago} ago.', k) +
                ' The truce runs to ' + dateWord(s.t1 + (Wars.COOLDOWN_M || 12) * MONTH) + '.' });
      } else if (hr >= 3) {
        out.push({ t: t, kind: 'war', war: s.id, text: fill('{Warname} was still being fought when you last heard.', k) });
      }
    });
    /* A war that is over is said once, by its truce if that is listed. */
    var byAtt = {};
    out.forEach(function (l) { if (l.kind === 'truce') byAtt[ix.byId[l.war].att] = true; });
    out = out.filter(function (l) { return !(l.kind === 'after' && byAtt[ix.byId[l.war].att]); });
    out.sort(function (a, b) { return a.t - b.t; });
    if (!out.length) {
      var o = oldWars(gal)[0];
      if (o) out.push({ t: t, kind: 'old', war: o.id, text: fill('{Treaty} was signed {ago} ago. Nobody you have met expects it to last.', oldTokens(gal, o, t)) });
    }
    return out.slice(0, (opts && opts.max) || 4);
  }

  /* ---- the star chart ---------------------------------------------------------------
   * "The star chart names the people behind the cross it already draws."
   * Lines for one star, most pressing first; [] where there is nothing to
   * name. With opts.heard given, a war the player has not heard of is not
   * named (the cross can still be drawn - the chart has always shown it).
   * Cost: one cast. */
  function chartLines(gal, G, starId, t, opts) {
    G = G || {};
    var out = [], b = beatAt(gal, G, starId, t), ok = opts && opts.heard !== undefined ? heardFn(G, opts.heard) : function () { return true; };
    if (b && b.here && ok(b.story.id)) {
      var s = b.story, k = tokens(gal, G, s, t), c = k.c;
      if (b.beat === 'eve') out.push(fill(b.truce ? 'EXPECTED: {att}, when the truce ends in {left}' : 'EXPECTED: {att}, ' + roughly(s.t0 - t), k));
      else if (b.beat === 'war') out.push(fill('AT WAR: {warname}, {sincestart} in', k));
      else out.push(fill(s.war.won ? 'LAST WAR: fell to {att}, {ago} ago' : 'LAST WAR: held against {att}, {ago} ago', k));
      out.push(c.commander.name + ' commands for ' + hs(c.hawk.house));
      out.push(c.governor.name + (b.beat === 'fall' || (b.beat === 'after' && s.war.won) ? ' was governor' : ' governs') + ' for ' + hs(Houses.byId(gal, c.governor.houseId)));
      if (b.beat === 'eve' || b.beat === 'war') out.push('The odds: ' + k.odds);
      if (c.envoy) out.push(c.envoy.name + ' is married across it');
    }
    var bg = battleground(gal, G, starId, t);
    if (bg.count > 1) out.push('Fought over ' + plural(bg.count, 'time') + '; ' + (bg.flags ? plural(bg.flags, 'change') + ' of flag' : 'never taken'));
    if (bg.old) { var ko = oldTokens(gal, bg.old, t); out.push(fill('{Name}, {ago} ago: taken by {winner}', ko)); }
    return out;
  }

  /* ---- the lore pages ---------------------------------------------------------------
   * "The lore pages add a war only once the player has heard of it." An
   * entry in lore.js's own shape ({ id, name, group, kind, specs, prose,
   * links }), group 'wars'. A live war's page holds only what the player
   * has been told: no outcome until they have heard the outcome, no names
   * from a port that had none. The old wars are common knowledge to
   * anybody who has met either power: opts.known(empireId) says which
   * powers that is (lore.js knownFactions); default all.
   * `heard`: function(warId), a set, or omitted for G.warsHeard.
   * Cost: a cast a page. */
  function lorePage(gal, G, id, t, heardSet) {
    G = G || {};
    var o = oldWars(gal).filter(function (x) { return x.id === id; })[0];
    if (o) {
      var k = oldTokens(gal, o, t), m = o.wedding || o.promised;
      return {
        id: 'war-' + o.id, name: cap(o.name), group: 'wars', kind: 'the last war', swatch: (fac(gal, o.winner) || {}).color, sort: 0,
        specs: [['Between', facName(gal, o.winner) + ' and ' + facName(gal, o.loser)], ['Over', o.starName],
                ['Ended', k.ago + ' ago, after ' + k.months + ' months'], ['Taken by', facName(gal, o.winner)],
                ['Commanded', o.commander.name], ['Governor then', o.governor.name], ['Settled by', cap(o.treaty)]],
        prose: fill('{Winner} took {star} from {loser} in {months} months, and {treaty} left the border where it is today. ', k) +
               'It was signed by ' + o.signed.winner.name + ' and ' + o.signed.loser.name + '. ' + o.cost + ' ' +
               (o.wedding ? m.who + ' married ' + m.mate + ' to seal it, which is how the two ruling houses come to be family. '
                 : o.promised ? 'The settlement promised ' + m.who + ' to ' + m.mate + '; the wedding has not happened yet. '
                 : 'No marriage came of it, and the two ruling houses have been careful about each other since. ') +
               fill('In {loser} they will tell you that {grudge}.', k),
        links: [{ group: 'factions', id: 'fac-' + o.winner, label: facName(gal, o.winner) }, { group: 'factions', id: 'fac-' + o.loser, label: facName(gal, o.loser) },
                { group: 'families', id: o.houses.winner.id, label: hs(o.houses.winner) }, { group: 'families', id: o.houses.loser.id, label: hs(o.houses.loser) }]
      };
    }
    var s = story(gal, G, id, t), ok = heardFn(G, heardSet);
    if (!s || !ok(s.id)) return null;
    var rec = (G.warsHeard && G.warsHeard[s.id]) || { beat: beatOf(s, t) || 'after', d: 3 }, hr = BEAT_RANK[rec.beat] || 1, d = rec.d || 3;
    var kk = tokens(gal, G, s, t), c = kk.c, specs = [['Between', facName(gal, s.att) + ' and ' + facName(gal, s.def)]], prose;
    if (hr >= 2 && d >= 2) specs.push(['Over', s.starName]);
    if (hr >= 3) specs.push(['Began', kk.date0]);
    if (hr >= 4 && d >= 2) { specs.push(['Ended', kk.date1]); specs.push(['Outcome', s.war.won ? 'fell to ' + facName(gal, s.att) : 'held by ' + facName(gal, s.def)]); }
    if (d >= 3) { specs.push(['Wanted by', hs(c.hawk.house)]); specs.push(['Opposed by', hs(c.dove.house)]);
      if (hr >= 2) { specs.push(['Commander', c.commander.name]); specs.push(['Governor', c.governor.name]); }
      if (c.envoy && hr >= 2) specs.push(['Married across it', c.envoy.name]); }
    prose = hr < 2 ? fill(s.regime === 'truce' ? '{Att} is resting under a truce that ends on {date0}. ' : '{Att} is short of ore. ', kk) +
                     (d >= 3 ? fill('{hawk} wants a war for it; {dove} does not. ', kk) : '')
          : d < 2 ? fill('The {atts} and the {defs} went to war. That is as much as reached you.', kk)
          : fill(hr < 3 ? '{Att} is preparing to move on {star}. ' : '{Att} moved on {star}, which was {defs}. ', kk) +
            (hr >= 4 ? fill(s.war.won ? '{star} fell. ' : '{star} held. ', kk) : hr >= 3 ? 'You have not heard how it ended. ' : '') +
            (d >= 3 && c.envoy ? c.envoy.name + ', born to ' + hs(Houses.byId(gal, c.envoy.home)) + ', sits at the other court. ' : '') +
            (d >= 3 && c.replaced && hr >= 2 ? cap(c.replaced.line) + ' ' : '');
    var bg = battleground(gal, G, s.star, t);
    if (hr >= 2 && d >= 2 && bg.count > 1) prose += cap(s.starName) + ' has been fought over ' + plural(bg.count, 'time') + '.';
    var links = [{ group: 'factions', id: 'fac-' + s.att, label: facName(gal, s.att) }, { group: 'factions', id: 'fac-' + s.def, label: facName(gal, s.def) }];
    if (d >= 3) links.push({ group: 'families', id: c.hawk.house.id, label: hs(c.hawk.house) }, { group: 'families', id: c.dove.house.id, label: hs(c.dove.house) });
    return { id: 'war-' + s.id, name: hr >= 2 && d >= 2 ? cap(kk.warname) : 'A war between the ' + kk.atts + ' and the ' + kk.defs,
             group: 'wars', kind: hr >= 4 ? 'war' : hr >= 3 ? 'war, being fought' : 'war, coming', swatch: (fac(gal, s.att) || {}).color, sort: 1,
             specs: specs, prose: prose.trim(), links: links };
  }
  function lorePages(gal, G, t, heardSet, opts) {
    G = G || {};
    var known = (opts && opts.known) || function () { return true; }, ok = heardFn(G, heardSet), out = [];
    oldWars(gal).forEach(function (o) { if (known(o.winner) || known(o.loser)) out.push(lorePage(gal, G, o.id, t)); });
    index(gal, G, t).list.forEach(function (s) { if (s.lean <= t && ok(s.id)) { var p = lorePage(gal, G, s.id, t, heardSet); if (p) out.push(p); } });
    return out;
  }

  /* ---- by radio -----------------------------------------------------------------------
   * "A call to a system's comms sat gives that system's war news as of
   * now" (design section 4; 2026-12-19-ftl-radio-design.md). What the
   * relay at this star would read out: its own war, its own power's, and
   * nothing about anybody else's - a comms sat is not a newspaper. Terse,
   * because it is a wire. Always at least one line. Cost: as dockNews.
   * To mark it heard: hear(G, newsAt(gal, G, starId, t, { relay: true }), t). */
  function relayLines(gal, G, starId, t) {
    G = G || {};
    var own = Wars.ownerAt(gal, G, starId, t), out = [], ix = index(gal, G, t);
    ix.list.forEach(function (s) {
      var b = beatOf(s, t);
      if (!b) return;
      var here = s.star === starId, mine = s.att === own || s.def === own;
      if (!here && !mine) return;
      if (!here && (b === 'after' || (quiet(b) && s.att !== own))) return;
      if (here && quiet(b)) { if (s.att !== own) return; here = false; }
      var k = tokens(gal, G, s, t), line;
      if (here) line = b === 'eve' ? (s.regime === 'truce' ? '{star}: {atts} truce expires {date0}, {left}. Garrison at readiness. Outbound berths oversubscribed.'
                                                         : '{star}: {atts} fleet movements reported. Garrison at readiness. Outbound berths oversubscribed.')
        : b === 'war' ? '{star}: blockaded by {att} since {date0}. {cmd} commanding. {gov} holds the station. All outbound traffic searched.'
        : b === 'fall' ? '{star}: surrendered to {att} on {date1}. {cmd} administers. Prior licences under review.'
        : b === 'relief' ? '{star}: blockade lifted {date1}. {gov} governs. Traffic normal, searches continue.'
        : s.war.won ? '{star}: under {atts} administration since {date1}.' : '{star}: {defs} administration. Last blockade lifted {date1}.';
      else line = b === 'lean' ? (s.regime === 'truce' ? '{Att}: truce in force to {date0}. Fleet refitting.' : '{Att}: smelter quotas reduced. Reserve figures withheld.')
        : b === 'hunger' ? (s.regime === 'truce' ? '{Att}: truce in force to {date0}.' : '{Att}: ore reserves short. No hostilities declared.')
        : b === 'eve' ? (s.regime === 'truce' ? '{Att}: truce expires {date0}. Masters bound for {star} are advised.' : '{Att}: fleet fitting out. Masters bound for {star} are advised.')
        : b === 'war' ? '{Att} and {def}: hostilities at {star} since {date0}. Approach lanes closed to unsearched traffic.'
        : s.war.won ? '{star} taken by {att}, {date1}.' : '{star} held by {def}; {atts} forces withdrawn {date1}.';
      out.push({ t: b === 'war' ? s.t0 : b === 'eve' || quiet(b) ? s.eve : s.t1, here: here, text: said(line, k) });
    });
    out.sort(function (a, b) { return (b.here - a.here) || (b.t - a.t); });
    return out.length ? out.map(function (x) { return x.text; }) : ['No war news on this relay.'];
  }

  /* ---- letters from the cast -------------------------------------------------------------
   * Plain letter objects for the radio's inbox:
   *   { id, t, from, place, subject, body: [paragraph...], kind, to, war, empire, star }
   * `id` is stable (the war's id and what the letter is), so an inbox that
   * keeps the ids it has shown never shows one twice, and a letter never
   * changes once sent - its text is a function of the war, and a war's
   * past is pinned. `to` is 'all' for a circular a power sends to every
   * master on its lists, 'you' for one written because of something on
   * the player's own record (G.warDeeds; design section 7's follow-ups).
   *
   *   quota         lean years before a first war: allocations cut, the
   *                 reserve figures no longer published. From the ruler.
   *   notice        a later war's eve: the power's chancery says the truce
   *                 will not be extended. From the ruling head.
   *   advisory      a first war's eve: the DOVE, telling masters to settle
   *                 accounts at the star - the nearest it can come to
   *                 saying what its own side is about to do.
   *   appeal        the envoy, a few weeks into the eve, where there is one.
   *   declaration   the day it begins. From the commander.
   *   proclamation  a fall. From the commander, in the governor's rooms.
   *   dispatch      a relief. From the governor.
   *   thanks, grievance, word   follow-ups on the player's deeds, from
   *                 the house that owes or the one that does not forgive.
   *
   * letters() is every letter dated at or before t; dueLetters(t0, t1) the
   * ones dated in (t0, t1]. opts.known(empireId): circulars only from
   * powers the player is known to (default: all - but an inbox full of
   * strangers' circulars is the design's first anti-goal, so pass it).
   * Cost: a cast a war that has reached its eve; a few ms cold. */
  function letters(gal, G, t, opts) {
    G = G || {};
    var out = [], known = (opts && opts.known) || function () { return true; };
    index(gal, G, t).list.forEach(function (s) {
      if (s.lean > t || !known(s.att)) return;
      var k = tokens(gal, G, s, s.t0), c = k.c, w = s.war;
      function L(what, when, from, place, subject, body, kind) {
        if (when > t) return;
        out.push({ id: 'war|' + s.id + '|' + what, t: when, from: from, place: place, subject: fill(subject, k),
                   body: body.map(function (p) { return fill(p, k); }), kind: kind, to: 'all', war: s.id, empire: w.att, star: s.star });
      }
      /* Lean years, before a first war only: the one piece of paper the
       * power itself puts out, and it does not use the word. (A later
       * war's lean is the months after the last one, and the letter that
       * ended that war has already said what there is to say.) */
      if (s.regime !== 'truce' && s.lean < s.hunger) L('quota', s.lean, c.attRuler.head.name + ', for ' + the(gal, w.att), c.attRuler.house.seat,
        'Ore allocations, revised',
        ['To all masters and smelters holding papers of {att}.',
         'Allocations of ore at the home ports are reduced by a tenth from this date, as a matter of ordinary management. Published reserve figures are suspended while the method is reviewed.',
         'Masters landing ore from outside will find the assay office open late.'], 'quota');
      if (s.regime === 'truce') L('notice', s.eve, c.attRuler.head.name + ', for ' + the(gal, w.att), c.attRuler.house.seat,
        'Notice: the truce ends {date0}',
        ['To all masters holding papers of {att}.',
         'The truce concluded after {prevstar} ends on {date0}. No extension is under discussion.',
         'From that date, masters trading into {defs} space do so at their own risk and without recourse to this office.'], 'notice');
      else L('advisory', s.eve, c.dove.head.name + ', ' + hs(c.dove.house), c.dove.house.seat,
        'To masters with business at {star}',
        ['{dove} advises masters carrying on its account to settle what they are owed at {star} this season, and not to take cargo for it on credit.',
         'We give no reason, because we are not permitted one.'], 'advisory');
      if (c.envoy) L('appeal', s.eve + (20 + Math.floor(roll(gal, 'appeal|' + s.id) * 20)) * DAY,
        c.envoy.name, Houses.byId(gal, c.envoy.court).seat, 'A private matter',
        ['I was born ' + hs(Houses.byId(gal, c.envoy.home)) + ' and I have sat at ' + hs(Houses.byId(gal, c.envoy.court)) + '’s table since my wedding. Both houses know where to find me. Neither is asking what I think.',
         'I need a ship that is not on either fleet’s lists, and a master who can keep a date. I will say the rest in person.'], 'appeal');
      L('declaration', s.t0, c.commander.name + ', commanding for ' + the(gal, w.att), 'off ' + s.starName,
        '{star} is closed',
        ['By order of {att}: the system of {star} is under blockade from {date0}.',
         'Every vessel entering or leaving will heave to and be searched. Medicine and provisions are cargo like any other and will be treated so.',
         'Masters who carry for the garrison will be remembered.'], 'declaration');
      if (w.won) L('proclamation', s.t1, c.commander.name + ', for ' + the(gal, w.att), s.starName,
        '{star}: new administration',
        ['{gov} surrendered the seals of {star} on {date1}. The port, its people and its debts stand as they were.',
         'Licences, claims and berths granted under {defs} law are honoured for a season and must then be renewed with this office. Those who carried for us will find the fee reflects it. So will those who did not.'], 'proclamation');
      else L('dispatch', s.t1, c.governor.name + ', Governor of ' + s.starName, s.starName,
        '{star} holds',
        ['The {atts} squadron withdrew on {date1}. The station is intact, the docks are open, and searches continue until I say otherwise.',
         'To the masters who ran the line: the office has your names, and they are on the right list.',
         'To the ones who sold berths at ten times the fare: it has yours too.'], 'dispatch');
    });
    ((G.warDeeds) || []).forEach(function (d, i) { deedLetters(gal, G, d, i, t).forEach(function (l) { out.push(l); }); });
    return out.sort(function (a, b) { return a.t - b.t || (a.id < b.id ? -1 : 1); });
  }
  function dueLetters(gal, G, t0, t1, opts) {
    return letters(gal, G, t1, opts).filter(function (l) { return l.t > t0 && l.t <= t1; });
  }
  /* YOUR THREAD, coming back (design section 7): "the family taken out
   * writes from where they landed; the family left behind has a cousin
   * with a ship; the commander who lost because of a survey report knows
   * whose it was." One letter per house a deed names, some weeks on - the
   * weeks seeded by the deed's place in the list, which never changes. */
  var THANKS = {
    'envoy-delivered': ['You carried {envoy} when nobody on either list would. The war is {v} late because of it, and that is {v} of pay my people drew.', 'My house does not forget a date kept.'],
    relief: ['The ore you landed went to smelters that would otherwise have closed. {hawk} has said in public that it only postponed things. We notice they did not say it was unwelcome.', 'Call on us.'],
    report: ['Your survey of {star} was on my table within the week, and it was right. It was used.', 'There is a place at this house’s dock for your ship, whenever.'],
    evacuated: ['We landed nine days after you put us off. All of us. The children ask whether your ship has a name, so tell me, and I will tell them.', 'It is not a debt we can pay. It is one we will keep.'],
    'envoy-sold': ['The route you sold us was good. {envoy} did not arrive, and the fleet sailed on its date.', 'You will find our customs men reasonable.'],
    'envoy-delayed': ['{envoy} arrived after it no longer mattered. We understand that was not an accident, and we are not ungrateful.']
  };
  var GRIEF = {
    'envoy-delivered': ['{v} late. That is what your errand cost this house: crews on full pay in the yards, and the {defs} given {v} to dig in.', 'We know the name of your ship.'],
    relief: ['You landed ore for people who had voted to go without it. Kindly meant, I am sure. It moved a date this house had waited years for.'],
    report: ['A survey of {star} reached the other side before our fleet did. It was yours. {cmd} asked me to tell you that {cmd} knows.'],
    lie: ['We dug where your survey said. I will not waste a line on what was there. This house paid for that report twice: once to you, and once at {star}.', 'Do not dock where our name is over the door.'],
    left: ['You had berths and you sold them to the people who could pay. My cousin was on that dock. I have a ship now, and a good memory.'],
    'envoy-sold': ['You were trusted with {envoy}’s route. {hawk}’s people were waiting on it. We know what they paid, and we know who was paid.'],
    'envoy-delayed': ['{envoy} was a week late to a table that had been cleared. A week. We would like to understand where it went.']
  };
  function deedLetters(gal, G, d, i, t) {
    var out = [];
    if (!d || !d.war || !d.what) return out;
    var s = story(gal, G, d.war, Math.max(t, d.t));
    if (!s) return out;
    var k = tokens(gal, G, s, d.t), c = k.c;
    k.v = d.kind === 'delay' ? plural(d.v, 'month') : d.kind === 'relief' ? Math.round(d.v) + ' tonnes' : '';
    function one(houseId, table, kind, n) {
      var body = table[d.what], h = houseId && Houses.byId(gal, houseId);
      if (!body || !h) return;
      /* A lie is not found out until "the winner starts digging". */
      var when = d.what === 'lie' ? Math.max(d.t, s.t1) + (30 + Math.floor(roll(gal, 'dig|' + i) * 60)) * DAY
                                  : d.t + (25 + Math.floor(roll(gal, 'post|' + i + '|' + n) * 50)) * DAY;
      if (when > t) return;
      var head = Houses.at(gal, h.id, when).head;
      out.push({ id: 'deed|' + i + '|' + d.what + '|' + kind, t: when, from: head.name + ', ' + hs(h), place: h.seat,
                 subject: kind === 'thanks' ? 'From ' + hs(h) : hs(h) + ' to the master of your ship',
                 body: body.map(function (p) { return fill(p, k); }), kind: kind, to: 'you', war: s.id, empire: h.powerId, star: s.star, deed: i });
    }
    [].concat(d.owed || []).forEach(function (hId, n) { one(hId, THANKS, 'thanks', n); });
    [].concat(d.grudge || []).forEach(function (hId, n) { one(hId, GRIEF, 'grievance', n); });
    /* Found out: a lie makes its grudge on the day the letter is dated,
     * not the day it was told, so it is read off `lied` and is not in
     * `grudge` until then (Warstory.deed). */
    if (d.what === 'lie' && d.lied && (s.war.won ? s.att : s.def) === d.side) one(d.lied, GRIEF, 'grievance', 9);
    return out;
  }

  /* The envoy's delay: "a seeded one to three months". Fixed by the war. */
  function envoyDelay(gal, warId) { return 1 + Math.floor(roll(gal, 'envoy|' + warId) * 3); }

  /* BUILD A DEED for Wars.addDeed, with the cast filled in: which house
   * owes the player for it and which holds it against them (design
   * sections 6 and 7). It is NOT added here - the caller decides the act
   * happened. `what`:
   *
   *   'envoy-delivered'  the war starts late (kind 'delay', envoyDelay
   *                      months); the dove owes, the hawk holds it.
   *   'envoy-delayed', 'envoy-sold'   it starts on its date ('deed');
   *                      the hawk owes, the dove holds it.
   *   'report'           opts.side (an empire id of the war): the odds
   *                      move toward it ('odds', opts.v or ODDS_STEP);
   *                      that side's house owes, the other's holds it.
   *   'lie'              as 'report' - "a lie moves the odds the same as
   *                      the truth would have" - but nobody owes, and the
   *                      house lied to (`lied`) finds out if its side wins
   *                      and digs (deedLetters dates that).
   *   'report-both'      moves nothing, pays twice: 'deed', nobody owes.
   *   'relief'           opts.v tonnes ('relief'); the dove owes, the
   *                      hawk holds it.
   *   'evacuated'        opts.who 'kin' (the governor's house owes) or
   *                      'dock' (nobody with a name does). "It does not
   *                      move the war. It is remembered."
   *   'left'             the ones not taken ('deed'): the governor's
   *                      house holds it where opts.who is 'kin'.
   *
   * ODDS_STEP is one report's worth, a third of the cap: "a cap is
   * reachable in one war's length but not in one trip". Not measured
   * against how long a survey takes - there is no survey job yet.
   * Returns the deed, or { refused: why }. */
  var ODDS_STEP = 0.04;
  function deed(gal, G, warId, what, opts) {
    opts = opts || {};
    var t = opts.t !== undefined ? opts.t : ((G && G.t) || 0), s = story(gal, G, warId, t);
    if (!s) return { refused: 'Nobody has heard of that war.' };
    if (t >= s.t1 && what !== 'left' && what !== 'evacuated') return { refused: 'The ' + s.starName + ' war is over. Nothing done now can change how it went.' };
    var c = cast(gal, G, s, t), w = s.war, hawk = c.hawk.house.id, dove = c.dove.house.id, govH = c.governor.houseId;
    var d = { t: t, war: s.id, star: s.star, empire: w.att, what: what, kind: 'deed' };
    function sideHouse(side) { return side === w.att ? hawk : govH; }
    switch (what) {
      case 'envoy-delivered':
        if (t >= s.t0) return { refused: 'The fleet has sailed. There is nothing left for an envoy to put off.' };
        d.kind = 'delay'; d.v = envoyDelay(gal, s.id); d.side = w.def; d.owed = dove; d.grudge = hawk; break;
      case 'envoy-delayed': case 'envoy-sold': d.side = w.att; d.owed = hawk; d.grudge = dove; break;
      case 'report': case 'lie':
        if (opts.side !== w.att && opts.side !== w.def) return { refused: 'A report goes to one side of the war or the other. Say which.' };
        d.kind = 'odds'; d.side = opts.side; d.v = opts.v || ODDS_STEP;
        if (what === 'lie') d.lied = sideHouse(opts.side);
        else { d.owed = sideHouse(opts.side); d.grudge = sideHouse(opts.side === w.att ? w.def : w.att); }
        break;
      case 'report-both': d.side = null; break;
      case 'relief':
        if (!(opts.v > 0)) return { refused: 'Relief is ore on a dock. Say how many tonnes.' };
        d.kind = 'relief'; d.v = opts.v; d.side = w.def; d.owed = dove; d.grudge = hawk; break;
      case 'evacuated': d.side = w.def; d.who = opts.who || 'dock'; if (d.who === 'kin') d.owed = govH; break;
      case 'left': d.side = null; d.who = opts.who || 'dock'; if (d.who === 'kin') d.grudge = govH; break;
      default: return { refused: 'Nobody would know what to call that.' };
    }
    return d;
  }

  var Warstory = {
    YEAR: YEAR, MONTH: MONTH, DAY: DAY, HUNGER_AT: HUNGER_AT, EVE_AT: EVE_AT, LEAN_AT: LEAN_AT, EVE_M: EVE_M,
    AFTER_M: AFTER_M, HORIZON_M: HORIZON_M, LEAN_TRUCE_M: LEAN_TRUCE_M, BEATS: ['lean', 'hunger', 'eve', 'war', 'fall', 'relief', 'after'], NEAR_HOPS: NEAR_HOPS, FAR_HOPS: FAR_HOPS, CREEDS: CREEDS,
    warm: warm, index: index, story: story, beatOf: beatOf, beatAt: beatAt, mood: mood, upcoming: upcoming, truces: truces,
    roles: roles, creed: creed, cast: cast, commanderOf: commanderOf, envoyOf: envoyOf,
    battleground: battleground, warName: warName,
    oldWars: oldWars, oldWarOf: oldWarOf, veteran: veteran, anniversary: anniversary,
    roads: roads, spread: spread, newsAt: newsAt, hear: hear, heard: heard,
    oddsWords: oddsWords, oddsLine: oddsLine, span: span, dateWord: dateWord, num: num, ord: ord,
    dockLine: dockLine, dockNews: dockNews, says: says, oldWarSays: oldWarSays, journalLine: journalLine, chronicle: chronicle,
    recapLines: recapLines, chartLines: chartLines, lorePage: lorePage, lorePages: lorePages, relayLines: relayLines,
    letters: letters, dueLetters: dueLetters, deed: deed, envoyDelay: envoyDelay, temperLine: temperLine, ODDS_STEP: ODDS_STEP,
    _reset: function () { if (typeof WeakMap !== 'undefined') { OLD = new WeakMap(); ROADS = new WeakMap(); } }
  };
  global.Warstory = Warstory;
  if (typeof module !== 'undefined' && module.exports) module.exports = Warstory;
})(typeof window !== 'undefined' ? window : globalThis);
