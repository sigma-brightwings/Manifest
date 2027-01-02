/* radio.js — the FTL radio: its window's rules, its mail, its calls, and the
 * reader that understands what you type into it (2026-12-20).
 *
 * Astra, 2026-12-19, in three messages:
 *   "increase ways for the game to interact or convey information to the
 *    player. Perhaps your ship has an FTL radio which can "call" other
 *    star systems if you have another ship of yours there, and you can
 *    always call a communications/market sat"
 *   "FTL radio should be an instrument you interact with on the top deck,
 *    and it's basically an email inbox and live-chat between your ship and
 *    a rival or other ships."
 *   "make sure it is a reachable room on all models and that the console
 *    opens its own window which you can't really easily get to from the
 *    F 1-F12 menus."
 * And on 2026-12-20:
 *   "This should integrate a basic language model to allow the FTL radio to
 *    let you stay in contact with other captains you have met, other
 *    polities, or even the Syndicate. Any ship with a known ship ID number
 *    as registered with the hull can be sent a message."
 *
 * The design is docs/superpowers/specs/2026-12-19-ftl-radio-design.md (with
 * its "Amended 2026-12-20" section). This file is build-order items 1 (the
 * window's rules only), 2, 3 and 4, and the amendment.
 *
 * So the radio is a place (shipdeck.js RADIO: a room on every hull, a set
 * on its aft wall) and this is the window E opens there. NOTHING ELSE
 * OPENS IT: there is no F-key, no panel number and no hotkey, and that is
 * the design, not an omission - you go to the radio room to use the radio.
 * (What reaches you away from it is a lamp, a chime and a line on F4 that
 * say something is WAITING there: `waiting` below. None of them opens it.)
 *
 * WHY THIS IS NOT IN main.js. It has to be testable under plain node, and
 * four slices land here. So: no DOM, no canvas, no clock of its own. The
 * room is shipdeck.js's, the drawing is main.js's; this file decides what
 * is on the screen (`view`) and what a key does (`key`), and nothing else
 * in the game needs to know how.
 *
 * ===========================================================================
 * INTEGRATION NOTE — for whoever wires this into main.js
 * ===========================================================================
 *
 * WALK-UP (plan Task 4):
 *   Radio.open(G)  -> { ok } | { ok:false, why }   on E at your own ship's
 *                     radio. Refuses in slipspace. May generate up to
 *                     SWEEP_OPEN (3) star systems through systemFor the
 *                     first time after a reload (about 10-30 ms each,
 *                     measured 2026-12-20) so old captains get their names.
 *   Radio.close(G)    when you step away, leave the deck, or enter slipspace.
 *   Radio.key(G, e.key, e) -> true   EVERY keydown while G.radio is set. It
 *                     takes them all. In a call or a message it is a text
 *                     line: printable keys type, Backspace deletes, Enter
 *                     reads then sends, Esc backs out one step.
 *   Radio.view(G)  -> plain data, below. Draw that and nothing else.
 *                     Cheap enough for every frame while the window is up:
 *                     the call list is cached for CACHE_S game seconds.
 *
 * view(G) returns:
 *   { title: 'FTL RADIO', ship, tab: 'inbox'|'calls', sel, mode, note, keys,
 *     inbox: { rows: [{ id, from, place, subject, when, date, unread, open }],
 *              empty: 'No mail', unread: n },
 *     calls: { rows: [{ name, where, ready, why, status, fee, kind, open }],
 *              empty: 'No call signs on file' },
 *     ring:   null | { from, where, left, total }          (seconds, real)
 *     letter: null | { id, from, place, date, when, subject, body: [..],
 *                      choices: [{ id, label, sel }], answered, expired,
 *                      canCall, keys }
 *     call:   null | { name, where, kind, lines: [{ who: 'you'|'them'|'set',
 *                      text }], input, readAs, pending, reader, hints: [..],
 *                      over, keys }
 *     compose: null | { step: 'code'|'text', code, text, to, readAs,
 *                       pending, delay, prompt, keys },
 *     reader: 'reader: <model>' | 'reading by phrase: <why>' }
 *   THE READER'S FALLBACK RULES (2026-12-21, reader.js and
 *   docs/superpowers/specs/2026-12-21-reader-fallback-rules.md) add to
 *   `call` and `compose`:
 *     cut:     null | 'cut at 400 characters'   say it beside the read-as
 *     unsure:  null | { say: 'did not follow', edit,
 *                       choices: [{ label, intent, sel }] }   (0-2 choices)
 *     confirm: null | { ask: 'Read as a THREAT. Send it as a threat?',
 *                       asked }   draw `ask` in red once `asked` is true
 *   and `keys` changes to say so. `reader` is the FOOTER: draw it on every
 *   frame the window is up, dim — it is how a fallback says why (rule 9).
 *   Up/Down pick an offered reading; Enter takes it; Esc edits. A weighty
 *   read the model reached alone takes one more Enter, and says so.
 *   `mode` is 'list', 'letter', 'call' or 'compose'; exactly one of
 *   letter/call/compose is non-null outside 'list'. A row with ready ===
 *   false is drawn dimmed with its `why` under it (doctrine 5).
 *
 * THE SLOW TICK — once a second of REAL time is plenty, never per frame:
 *   Radio.update(G, G.sys, G.t, hooks) -> { posted, ring }
 *   hooks: { now:        real seconds (performance.now() / 1000); without it
 *                        Date.now() is used,
 *            ringSeconds: how long a call rings on THIS hull — the walk
 *                        from seat to radio, measured per hull by the room's
 *                        builder; default RING_S (40),
 *            chime(kind): 'mail' when the unread count grew, 'call' when a
 *                        call starts ringing,
 *            dropWarp():  a call has started ringing — cap time warp the
 *                        way an encounter does,
 *            say(text, secs): optional one-liner on the HUD,
 *            systemFor(star): main.js's cached generator; defaults to
 *                        Fleet.systemFor, which main.js already sets }
 *   Cost, measured 2026-12-20 in test/radiocalls.test.js: with a fleet of
 *   six, forty call signs and three hundred letters, well under a tenth of
 *   a millisecond a call when nothing is due. It allocates only when a
 *   letter is actually posted.
 *
 * ALSO CALL:
 *   on load, after G.fleet/G.sys/G.here are back:  save.js does it
 *                                     (Radio.fillStars) — nothing for main.js.
 *   on a hail, a scan or a target lock of a ship with a captain:
 *       Radio.learn(G, sys, contact, t)   her registration goes in the book.
 *       (Captains you have DEALT with are swept in by update on its own.)
 *   on dropping out of slipspace:  nothing special — the next update posts
 *       whatever came in as letters. Nothing ever rings while G.hyper is set.
 *   on docking / arrival in a system: nothing; update sweeps the system's
 *       captains into the book when G.captains has grown.
 *
 * THE LAMP, THE CHIME AND THE F4 LINE read:
 *   Radio.waiting(G)        -> { mail: n unread, calls: 0|1, from: [names],
 *                                line: 'RADIO  2 letters, 1 call  ·  ...' | null }
 *   Radio.ringing(G, t, now) -> null | { from, where, left, total }
 *   A ringing call is answered at the console: it is the first line of the
 *   call list, and Enter on it picks up.
 *
 * SEAMS FOR LATER SLICES (the wars, the houses):
 *   Radio.post(G, letter)                 the one way into the mail
 *   Radio.mailOrder(G, ship, read, words, t)   an order to one of your own
 *                                         ships, from anywhere in the game:
 *                                         no window needed (ORDERS BY MAIL)
 *   Radio.addNews(fn(G, starId, t, topic) -> lines[])   what a relay says;
 *                                         topic is 'news', 'war', a place or
 *                                         a person's name
 *   Radio.addCalendar(fn(G, t0, t1) -> letters[])   letters from the seed and
 *                                         the calendar, due in (t0, t1]
 *   Radio.addAnswer(kind, fn(G, letter, choiceId, t) -> { ok, why, say })
 *   Radio.addRivalTopic(fn(G, entry, t) -> line | null)
 *   Radio.addSource(kind, fn(G) -> rows[])   plan Task 3's seam, kept
 *   Radio.useWriter(fn)                   a generative writer; unused
 *   Radio.setReplies(0|1|2)               MAIL MODE, a test (2026-12-24)
 * ===========================================================================
 *
 * DOCTRINE. No Math.random(). Every draw is from its own named stream,
 * new RNG('radio|' + seed + '|...'), so nothing here moves a number any
 * other module was relying on. Nothing is added to the save version: three
 * additive fields (G.mail, G.callsigns, G.ftl), defaulted on load.
 *
 * WHAT IS NOT SAVED (slice 1's rule, kept 2026-12-21): `G.radio` is the
 * open window - which tab, which line, the call or letter in front of
 * you, the last refusal - and it is never written to a save (save.js
 * snapshots named fields, and this is not one of them). A call in
 * progress is gone on a reload, as a call is when the line drops; the
 * mail, the book and the set's own state are the three fields above.
 */
(function (global) {
  'use strict';

  var DAY = 86400, HOUR = 3600;

  /* Cross-module names, looked up when used: under node the order tests
   * require files in is theirs to choose, and half of these are optional. */
  function RNGc() { return global.RNG; }
  function Cap() { return global.Captains; }
  function Flt() { return global.Fleet; }
  function Eco() { return global.Economy; }
  function Gal() { return global.Galaxy; }
  function Mis() { return global.Missions; }
  function Cmb() { return global.Combat; }
  function Hun() { return global.Hunters; }
  function Fix() { return global.Fixer; }
  function Com() { return global.Comsats; }
  function Rum() { return global.Rumours; }

  /* ---- numbers, and where each came from -----------------------------------
   *
   * THE RELAY FEE (doctrine 6, measured 2026-12-20 with
   * `node tools/measure-economy.cjs runs 20 64`): the best in-system run a
   * new pilot can afford clears a median 4,054 cr (p10 2,325); the best
   * run with unlimited credit clears 33k walked. A call is 60 cr in your
   * own system and 120 cr plus 12 cr a light year elsewhere, capped at
   * 480: three to twelve percent of a first run, so it is a decision on
   * the first day and small change by the tenth. EACH PRICE YOU ASK is 40
   * cr more. Reading one port's whole board (24 goods) that way is over a
   * thousand credits and twenty-four typed questions, which is what keeps
   * the standing feed the com-sat chain's job (the spec's anti-goal: "if
   * the fastest way to use the radio is to read prices off it, it has
   * failed"). */
  var RELAY_HERE = 60, RELAY_BASE = 120, RELAY_PER_LY = 12, RELAY_CAP = 480;
  var PRICE_FEE = 40;
  var RELAY_ROWS = 8;          // nearest known relays listed; any other by name
  /* MAIL DELAY: a pure function of distance. A message rides the relay
   * chain at Astra's hour a hop and 8 ly a hop (comsats.js), there and
   * back, and sits on the far desk for half a day before it is answered. */
  var HOP_LY = 8, HOP_S = HOUR, DESK_S = 12 * HOUR;
  /* A MESSAGE TO ONE OF YOUR OWN SHIPS (2026-12-24). Nobody sits on it at a
   * desk: her crew are at the set. Astra's design: a ship in the same
   * system answers almost at once. To call in ships from out of system to
   * assist you, when you are under attack for example, you want a better
   * radio installed. And of the replies that write themselves, the same day:
   * "a few seconds to a minute or more".
   *
   * So: LINK_S to raise her and LY_S a light year each way, both divided by
   * the set's speed (setOf). On the built-in set that is about 10 s next
   * door (a star's nearest neighbour is a median 5.3 ly off, measured on
   * kawartha) and 80 s right across the map (145 ly). Letters in
   * MAIL MODE, below, go by the same figures. An order is acted on when it ARRIVES, half way through that
   * time; her answer is what takes the other half. */
  var NEAR_S = 2, LINK_S = 7, LY_S = 0.25;
  /* A CALL SIGN. "You have somebody's call sign once you have talked with
   * them on good enough terms, or once they have given it to you as a
   * favour" (the spec). The line is a first-hand feeling of +3 — three
   * fair dealings with the SAME captain (captains.js EVENTS.traded is +1)
   * — or a memory better than a fair trade (kept your word, answered
   * their distress, saved their ship), or a favour they owe you, or
   * flying with you.
   *
   * MEASURED, AND THE ASSUMPTION UNDER IT SAID LOUDLY (doctrine 6). There
   * is no recorded career to count, so test/radiocalls.test.js simulates
   * one on real rosters with rates that are GUESSES: a trader working
   * three systems for two years who hails six captains a month, deals
   * fairly with three, and answers a distress call about once a year. The
   * first line tried was +1 (one fair trade) and that career ended with a
   * median 75 call signs — a phone book, not a list of people you know.
   * At +3 it ends with 1 / 2 / 5 (least, median, most of 12 seeds). If real play turns out to concentrate
   * trade on a few captains far more than the guess, this is the number
   * to look at again. */
  var SIGN_FEELING = 3;
  /* THE RIVAL LINE. The captain with the most against you who has SEEN it:
   * feeling at or below -8, from at least THREE acts they were there for.
   * One robbery at gunpoint is two acts (fired on, then robbed) and makes
   * an enemy; coming back for a second hold makes a rival. Four seen lies
   * would do it too, which a trader essentially never manages against one
   * captain.
   *
   * Measured the same way, 12 seeds, 24 months: the trader's career never
   * puts anybody past the line. A pirate's (three robberies a month in one
   * hunting ground — again a guess) put 47 to 67 captains past the first
   * line tried, which was two acts: every single victim. At three it is
   * those robbed twice: 2 / 10 / 19. Either way the place holds ONE — the worst,
   * then the most often wronged — and it is kept until it is made right,
   * so "five" is impossible by construction; what the line decides is how
   * long the place stays empty and that the one who holds it has earned it. */
  var RIVAL_FEELING = -8, RIVAL_SEEN = 3, RIVAL_RELEASE = -5;
  var RIVAL_FIRST = 2 * DAY, RIVAL_GAP = 20 * DAY, RIVAL_JITTER = 3 * DAY;
  var TRUCE_S = 30 * DAY;
  var AMENDS_PER = 600;        // cr per point of grievance; -10 is 6,000, about a first good run
  var AMENDS_TO = -2;          // where paying leaves them: cold, and no longer counting
  /* How long a call rings, in REAL seconds: the spec's "long enough to
   * walk from the seat to the radio on that hull (to measure, per hull)".
   * The room is another slice's, so the per-hull number arrives through
   * hooks.ringSeconds; this is what is used without it. */
  var RING_S = 40;
  var SWEEP_OPEN = 3;
  var CACHE_S = 5;
  var INPUT_MAX = 140;

  var SOURCES = { inbox: [], calls: [] };
  var NEWS = [], CALENDAR = [], RIVAL_TOPICS = [], ANSWERS = {};
  var WRITER = null;
  var GEN = 0;                 // bumped when what the lists are made of changes
  var LIVE = {};               // ring id -> real second it started; never saved

  function bump(G) { GEN++; if (G && G.radio) G.radio._c = null; }

  /* ---- small things --------------------------------------------------------- */
  function draw(G, tag) {
    var R = RNGc();
    return R ? new R('radio|' + ((G && G.seed) || '') + '|' + tag) : null;
  }
  function pick(G, arr, tag) {
    if (!arr || !arr.length) return null;
    var r = draw(G, tag);
    return r ? r.pick(arr) : arr[0];
  }
  function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }
  function cr(n) { return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ','); }
  function state(G) {
    return G.ftl || (G.ftl = { seq: 0, outbox: [], ring: null, rival: null, truce: null, calAt: null });
  }
  function nowReal(hooks) { return hooks && typeof hooks.now === 'number' ? hooks.now : Date.now() / 1000; }

  /* The game clock as the HUD writes it (journal.js fmtEpoch, main.js). */
  function fmtDate(t) {
    var J = global.Journal;
    if (J && J.fmtEpoch) return J.fmtEpoch(t);
    t = Math.max(0, +t || 0);
    var yr = Math.floor(t / 3.1557e7), d = Math.floor((t - yr * 3.1557e7) / DAY);
    return 'Y' + yr + ' D' + d;
  }
  /* NEWS HAS AN AGE, and so does a letter: every one says how old it is. */
  function age(t, now) {
    var s = Math.max(0, (now || 0) - (t || 0));
    if (s < HOUR) return 'just now';
    if (s < DAY) { var h = Math.floor(s / HOUR); return h + (h === 1 ? ' hour ago' : ' hours ago'); }
    if (s < 60 * DAY) { var d = Math.floor(s / DAY); return d + (d === 1 ? ' day ago' : ' days ago'); }
    if (s < 720 * DAY) return Math.floor(s / (30 * DAY)) + ' months ago';
    return Math.floor(s / (365.25 * DAY)) + ' years ago';
  }
  function span(s) {
    if (s < 90) return Math.max(1, Math.round(s)) + ' s';
    if (s < 90 * 60) return Math.max(1, Math.round(s / 60)) + ' min';
    if (s < 2 * DAY) return Math.round(s / HOUR) + ' hours';
    return Math.round(s / DAY) + ' days';
  }

  function starOf(G, id) {
    var g = G && G.galaxy;
    if (!g || !id) return null;
    if (g.byId && g.byId[id]) return g.byId[id];
    var l = g.stars || [];
    for (var i = 0; i < l.length; i++) if (l[i].id === id) return l[i];
    return null;
  }
  function ly(a, b) {
    if (!a || !b) return 0;
    var Gx = Gal();
    if (Gx && Gx.distance3) return Gx.distance3(a, b);
    return Math.sqrt(Math.pow(a.x - b.x, 2) + Math.pow(a.y - b.y, 2) + Math.pow((a.z || 0) - (b.z || 0), 2));
  }
  function hereId(G) { return (G && G.here && G.here.id) || (G && G.sys && G.sys.starId) || null; }
  /* A system you are not in, through the game's own cache. Only ever on
   * demand — opening a call, sending an order — never to draw a list. */
  function sysAt(G, starId) {
    if (!starId) return null;
    if (G.sys && hereId(G) === starId) return G.sys;
    var fn = Radio.systemFor || (Flt() && Flt().systemFor);
    var st = starOf(G, starId);
    if (!fn || !st) return null;
    var s = null;
    try { s = fn(st); } catch (e) { s = null; }
    if (s && !s.starId) s.starId = starId;
    return s;
  }
  function facOf(G, id) {
    var g = G && G.galaxy;
    if (!g || !id) return null;
    if (g.factionById && g.factionById[id]) return g.factionById[id];
    var l = g.factions || [];
    for (var i = 0; i < l.length; i++) if (l[i].id === id) return l[i];
    return null;
  }
  function youAre(G) {
    var s = (G && G.ship) || {};
    return s.shipName || s.reg || 'stranger';
  }
  function credits(G) { return (G && G.ship && G.ship.credits) || 0; }
  function charge(G, n) { if (G && G.ship) G.ship.credits = (G.ship.credits || 0) - n; }

  /* =========================================================================
   * THE READER — the language model's half (Astra, 2026-12-20)
   * =========================================================================
   * ONE function, `read(text, context)`, the way Messages has one. What is
   * here is the deterministic half: intents, each with anchor phrases,
   * matched lexically with crude stemming and negation, so it runs with no
   * dependency and no model download. The model's half is the same seam
   * Messages uses: PROTOTYPES are sentences that describe each intent,
   * `preparePrototypes(embed)` embeds them once, `useEmbedder` installs the
   * model, and from then on a line the anchors could not place is given to
   * whichever intent's prototypes it sits nearest (embedRead).
   *
   * THE PLAYER IS ALWAYS SHOWN "READ AS" BEFORE ANYTHING IS SENT, which is
   * what makes a miss harmless: you see the miss and retype. And `unknown`
   * is an answer, not an error — whoever is on the other end says honestly
   * that they did not follow.
   *
   * HYBRID, AS MEASURED FOR MESSAGES (tools/bench-reader.mjs, 2026-10-18):
   * the anchors win wherever they matched, because they also fill the SLOTS
   * (which good, which port) exactly; the model fills in only what they
   * missed. NOT MEASURED HERE, and said plainly: the model's weights are
   * not in this checkout and the hub is not reachable from where this was
   * written, so EMBED.tau is Messages' measured 0.44 carried over, not a
   * number tuned for these prototypes. test/radioread.test.js measures the
   * matcher alone on a held-out set and prints the figure; the model's
   * figure wants a run of the same set on the Crawler.
   */
  var INTENTS = {
    greet:     ['hello', 'hi', 'hey', 'greetings', 'good day', 'good morning', 'good evening',
                'anyone there', 'are you there', 'do you read', 'come in', 'calling'],
    news:      ['news', 'what is happening', 'what is going on', 'any word', 'what have you heard',
                'heard anything', 'the latest', 'rumour', 'rumours', 'rumor', 'rumors', 'gossip',
                'dock talk', 'the talk', 'how are things', 'how is it there', 'anything new',
                'what do you hear', 'what is the word', 'tell me what you know', 'people saying',
                'what is new'],
    price:     ['price', 'prices', 'price of', 'cost of', 'how much', 'go for', 'going for',
                'going rate', 'rate for', 'paying for', 'what are they paying', 'selling for',
                'sell for', 'fetch', 'worth', 'market for', 'quote', 'quote me', 'what does it cost'],
    /* WHAT A MARKET IS SHORT OF, AND WHAT IT HAS TOO MUCH OF (Astra,
     * 2026-12-23: "ftl radio needs some more commands like "what is in
     * demand there?" for the most scarce commodity (or what is priced the
     * highest for each incoming unit) and just, more actual details you
     * can get off other ships or stations"). A good NAMED beside these is
     * still a price question - see read(). */
    demand:    ['in demand', 'demand', 'short of', 'shortage', 'shortages', 'scarce', 'scarcity',
                'what do they need', 'what are they short', 'what sells', 'sells best', 'what pays',
                'pays best', 'best price', 'best prices', 'what should i bring', 'what to bring',
                'worth bringing', 'worth hauling', 'what is wanted', 'crying out for', 'hungry for',
                'running low', 'running out', 'what do they import', 'imports', 'top price', 'dearest',
                'short supply', 'low on', 'what do they want', 'what should i haul', 'most expensive'],
    supply:    ['cheap', 'cheapest', 'bargain', 'bargains', 'surplus', 'glut', 'what can i buy',
                'what do they sell', 'what is for sale', 'for sale', 'what to buy', 'what should i buy',
                'overstocked', 'what do they make', 'what do they export', 'exports', 'buy low',
                'load up on', 'what is going cheap', 'too much of', 'what do they produce', 'low priced'],
    traffic:   ['traffic', 'how busy', 'busy', 'pirates', 'pirate', 'raiders', 'raider', 'raids',
                'is it safe', 'how safe', 'safe to', 'dangerous', 'danger', 'patrols', 'patrol',
                'police', 'security', 'what ships', 'who is about', 'the lanes', 'lanes clear',
                'lawless', 'who governs', 'government', 'who runs', 'ships about'],
    war:       ['war', 'the fighting', 'fighting', 'the front', 'battle', 'siege', 'blockade',
                'invasion', 'who is winning', 'the conflict', 'contested', 'the truce holding',
                'whose flag', 'who holds'],
    where:     ['where are you', 'your position', 'your location', 'where is she', 'where have you got to',
                'whereabouts', 'what port are you', 'where are you berthed', 'where do you lie',
                'where are you now'],
    work:      ['work', 'job', 'jobs', 'contract', 'contracts', 'hiring', 'anything for me',
                'need a pilot', 'need a ship', 'got anything', 'employment', 'cargo to move',
                'a run for me', 'looking for a berth', 'something to haul', 'anything hauled'],
    apologise: ['sorry', 'apologise', 'apologize', 'apology', 'my fault', 'forgive', 'forgive me',
                'make amends', 'make it right', 'make this right', 'i regret', 'i was wrong',
                'did you wrong', 'put it right', 'should not have'],
    threaten:  ['kill you', 'i will find you', 'hunt you', 'you are dead', 'dead man', 'watch your back',
                'blow you', 'destroy you', 'gut you', 'you will pay', 'you will regret', 'coming for you',
                'end you', 'burn your ship', 'or else', 'last warning', 'space you'],
    truce:     ['truce', 'peace', 'ceasefire', 'cease fire', 'call it off', 'bury the hatchet',
                'no more trouble', 'let it go', 'end this', 'work together', 'common enemy',
                'same enemy', 'call it even', 'leave each other alone', 'quarrel'],
    thank:     ['thanks', 'thank you', 'grateful', 'appreciate', 'much obliged', 'obliged',
                'i owe you', 'good of you'],
    settle:    ['settle', 'settle up', 'pay you', 'pay what i owe', 'pay my debt', 'pay the fine',
                'pay it off', 'square it', 'square up', 'square things', 'clear my debt', 'clear my name',
                'compensate', 'compensation', 'pay for the damage', 'what do i owe', 'buy my way',
                'pay the bounty', 'pay you back', 'make good'],
    standing:  ['my standing', 'where do i stand', 'how do i stand', 'am i wanted', 'warrant',
                'bounty on me', 'price on my head', 'what do you think of me', 'on good terms',
                'my record', 'are we good', 'anything against me'],
    bye:       ['bye', 'goodbye', 'good bye', 'farewell', 'signing off', 'over and out', 'that is all',
                'thats all', 'end call', 'close channel', 'fair winds', 'i will let you go', 'out for now'],
    /* Orders, heard only by one of your own ships, on a call or by letter. */
    'order.come':   ['come to me', 'come here', 'come over here', 'get over here', 'to my position', 'for my position',
                     'on my position', 'join me', 'join up', 'meet me', 'rendezvous', 'come and help', 'come help',
                     'help me', 'i need help', 'need your help', 'need you here', 'need you with me', 'assist me',
                     'come assist', 'to my aid', 'to my side', 'under attack', 'come to where i am', 'back me up',
                     'reinforce me', 'form up on me', 'come and get me', 'head to me', 'head for me', 'make for me'],
    'order.goto':   ['go to', 'proceed to', 'make for', 'head to', 'head for', 'sail to', 'sail for',
                     'move to', 'take her to', 'set course for', 'shift to', 'get over to', 'run to'],
    'order.recall': ['recall', 'come home', 'stand down', 'stop work', 'return to port', 'knock off',
                     'pack it in', 'call it a day', 'finish up'],
    'order.report': ['report', 'status', 'sitrep', 'how is she', 'what is your status', 'how are you doing',
                     'state of the ship', 'how are things aboard', 'what is in the hold'],
    'order.hold':   ['hold', 'stay put', 'remain', 'hold position', 'sit tight', 'stay where you are',
                     'wait there', 'stay on the clamp']
  };
  /* When two intents match equally, the one earlier here wins: the thing
   * with a consequence beats the pleasantry beside it ("hello, what
   * news?" is a question; "thanks, goodbye" is thanks). */
  var PRIORITY = ['order.come', 'order.goto', 'order.recall', 'order.hold', 'order.report', 'settle', 'apologise',
                  'truce', 'threaten', 'price', 'supply', 'demand', 'war', 'work', 'where',
                  'standing', 'traffic', 'news',
                  'thank', 'greet', 'bye'];

  /* Sentences that DESCRIBE each intent, for the embedding model — written
   * generally and deliberately not copied from test/radio-phrases.json, so
   * a benchmark measures reading and not recall (messages.js says the same
   * of its own). */
  var PROTOTYPES = {
    greet:     ['hello, is anybody there', 'good day to you captain', 'this is my ship calling yours',
                'can you hear me on this channel'],
    news:      ['what is the news from your system', 'tell me what people are talking about there',
                'has anything happened lately that I should know', 'what are the rumours on the docks',
                'how are things where you are'],
    price:     ['what is the price of that cargo at your port', 'how much are they paying for a tonne',
                'what does it sell for there', 'give me a market quote for this commodity',
                'is it expensive or cheap there right now'],
    demand:    ['what is in demand at your port', 'which goods are they short of there',
                'what sells best in that system', 'what should I bring to sell',
                'which cargo pays the highest price there'],
    supply:    ['what is cheap there right now', 'what can I buy at a good price',
                'which goods do they have too much of', 'what do they make and sell there'],
    traffic:   ['is it safe to fly there', 'are there pirates on the lanes',
                'how busy is the traffic in that system', 'how many patrols are out',
                'who runs that system'],
    war:       ['how is the war going', 'who is winning the fighting in that system',
                'is the port under siege or blockade', 'which side holds the system now',
                'is there a battle near you'],
    where:     ['where are you right now', 'what is your current position', 'which port are you docked at',
                'tell me your location'],
    work:      ['do you have any work for me', 'I am looking for a job or a contract',
                'is anyone hiring a ship and a pilot', 'do you need cargo hauled'],
    apologise: ['I am sorry for what I did to you', 'I apologise, it was wrong of me',
                'please forgive me for what happened', 'I want to make amends for the harm I caused'],
    threaten:  ['I am going to kill you', 'I will hunt you down and destroy your ship',
                'you will regret crossing me', 'stay away or I will open fire on you'],
    truce:     ['let us make peace', 'I am offering you a truce', 'we should stop fighting each other',
                'we have the same enemy, let us work together', 'can we put this quarrel behind us'],
    thank:     ['thank you very much', 'I am grateful for your help', 'I appreciate what you did'],
    settle:    ['I want to pay what I owe you', 'how much to settle my debt', 'let me pay the fine and clear my name',
                'I will compensate you for the damage', 'what will it cost to square things between us'],
    standing:  ['how do I stand with you', 'is there a warrant out for me', 'what is my reputation with your people',
                'do you have anything against me', 'am I welcome in your space'],
    bye:       ['goodbye', 'that is all, signing off', 'I will end the call now', 'farewell and fair winds'],
    'order.come':   ['come to where I am', 'fly to my position and stay with me', 'I am being attacked, come and help me',
                     'leave there and join my ship here'],
    'order.goto':   ['fly to that port and dock there', 'take the ship to another station',
                     'set course for the other harbour', 'move her to a different berth'],
    'order.recall': ['stop working and come back to port', 'stand the ship down', 'finish the job and return home'],
    'order.report': ['give me your status report', 'what is the condition of the ship and the hold',
                     'tell me how the ship is doing'],
    'order.hold':   ['stay where you are', 'hold your position and wait', 'do not move from your berth']
  };
  /* Carried over from messages.js (see the note above): unmeasured here.
   *
   * THE FALLBACK RULES' NUMBERS (2026-12-21, reader.js; Astra: "come up
   * with a set of basic rules for when the embedded model doesn't work
   * right"). Every one is Claude's and none is measured, because the
   * model's weights are not in this checkout — they want a run of
   * test/radio-phrases.json on the Crawler before anyone trusts them:
   *   margin  rule 5: the model's top two intents nearer than this and it
   *           is not sure which — "did not follow", both offered;
   *   weighty rule 6: a weighty intent needs tau + this from the model;
   *   near    rule 5: a reading within this under tau is still near
   *           enough to offer as a choice, never to act on. */
  var EMBED = { tau: 0.44, mode: 'hybrid', margin: 0.02, weighty: 0.06, near: 0.1 };

  /* RULE 6: WEIGHTY INTENTS, for the radio — what costs something or
   * cannot be taken back: a threat (a captain's dial moves and the
   * channel closes), settling a debt or making amends (credits leave),
   * accepting terms (a truce is struck for thirty days), and an order
   * that moves or risks one of your ships. Each says itself back in
   * capitals for the second confirmation. */
  var WEIGHTY = {
    threaten: { say: 'a THREAT', ask: 'as a threat' },
    settle: { say: 'an offer to PAY what is owed', ask: 'as an offer to pay' },
    truce: { say: 'accepting a TRUCE', ask: 'as a truce' },
    'order.goto': { say: 'an ORDER to move her', ask: 'as an order to move her' },
    'order.come': { say: 'an ORDER to come to you', ask: 'as an order to come to you' },
    'order.recall': { say: 'an ORDER to stand her down', ask: 'as an order to stand her down' }
  };
  /* WEIGHT THAT DEPENDS ON WHO HEARS IT (review, 2026-12-21). To the
   * Syndicate an apology IS a payment — syndicateReply settles the
   * hunters' price on it, credits leaving — so the model alone reading
   * "an apology" on that line paid a debt on one Enter. Everywhere else
   * an apology costs nothing, and stays light. */
  var WEIGHTY_AT = {
    syndicate: { apologise: { say: 'an apology, which the Syndicate takes as PAYMENT', ask: 'as an offer to pay' } }
  };
  function weightOf(intent, context) {
    var at = context && WEIGHTY_AT[context.kind];
    return (at && at[intent]) || WEIGHTY[intent] || null;
  }
  /* The words for a read already marked weighty, which carries no context. */
  function weightWords(intent) {
    if (WEIGHTY[intent]) return WEIGHTY[intent];
    for (var k in WEIGHTY_AT) if (WEIGHTY_AT[k][intent]) return WEIGHTY_AT[k][intent];
    return { say: 'something that cannot be taken back', ask: 'as it stands' };
  }
  function Rd() { return global.Reader; }

  var NEGATORS = { not: 1, no: 1, never: 1, without: 1, wont: 1 };
  /* Anchors that carry their own negator are not denials of themselves. */
  var NEG_OK = { 'no more trouble': 1, 'should not have': 1 };

  /* The same crude stemmer messages.js uses, so "paying", "pays" and
   * "pay" are one word here as they are there. */
  function stem(w) {
    if (w.length > 4) {
      if (/ing$/.test(w)) w = w.slice(0, -3);
      else if (/ied$/.test(w)) w = w.slice(0, -3) + 'y';
      else if (/ies$/.test(w)) w = w.slice(0, -3) + 'y';
      else if (/ed$/.test(w)) w = w.slice(0, -2);
      else if (/es$/.test(w)) w = w.slice(0, -2);
      else if (/s$/.test(w) && !/ss$/.test(w)) w = w.slice(0, -1);
    }
    if (w.length > 4 && /e$/.test(w)) w = w.slice(0, -1);
    return w;
  }
  function norm(text) {
    return String(text || '').toLowerCase()
      .replace(/won['’]t\b/g, 'will not').replace(/can['’]t\b/g, 'can not')
      .replace(/n['’]t\b/g, ' not').replace(/\bcannot\b/g, 'can not')
      .replace(/['’]s\b/g, ' is').replace(/['’]m\b/g, ' am').replace(/['’]re\b/g, ' are')
      .replace(/['’]ll\b/g, ' will').replace(/['’]ve\b/g, ' have')
      .replace(/\bwhats\b/g, 'what is')
      .replace(/[^a-z0-9\s.!?;,-]/g, ' ');
  }
  function tokens(text) {
    var out = [], parts = norm(text).split(/(\s+|[.!?;,])/);
    for (var i = 0; i < parts.length; i++) {
      var p = parts[i];
      if (!p || /^\s+$/.test(p)) continue;
      if (/^[.!?;,]$/.test(p)) { out.push({ w: '.', s: '.', brk: true }); continue; }
      out.push({ w: p, s: stem(p) });
    }
    return out;
  }
  var _anchors = null;
  function anchors() {
    if (_anchors) return _anchors;
    var list = [];
    for (var intent in INTENTS) {
      INTENTS[intent].forEach(function (phrase) {
        list.push({ intent: intent, phrase: phrase, toks: phrase.split(' ').map(stem) });
      });
    }
    _anchors = list;
    return list;
  }
  /* An anchor's tokens, in order, within a window of its own length plus
   * two — "how much are they paying" still reads, "how ... three sentences
   * later ... much" does not (messages.js findAnchor, same rule). */
  function findAnchor(toks, a) {
    var n = a.toks.length;
    for (var i = 0; i < toks.length; i++) {
      if (toks[i].s !== a.toks[0]) continue;
      var j = i, k = 1;
      while (k < n && j < toks.length - 1 && j - i < n + 2) {
        j++;
        if (toks[j].brk) break;
        if (toks[j].s === a.toks[k]) k++;
      }
      if (k === n) return i;
    }
    return -1;
  }
  function negatedAt(toks, start) {
    for (var b = start - 1; b >= 0 && b >= start - 3; b--) {
      if (toks[b].brk || toks[b].w === 'but') return false;
      if (NEGATORS[toks[b].w]) return true;
    }
    return false;
  }

  /* ---- slots: which good, which place, who -------------------------------- */
  var ALIASES = {
    ores: ['ore', 'metal ore', 'metal ores'], rare: ['rare metals', 'rares'],
    hydrogen: ['hydrogen', 'hydrogen fuel', 'fuel', 'h2'], fissile: ['fissiles', 'fissile', 'uranium'],
    fusion: ['fusion cells', 'fusion'], aicores: ['ai cores', 'ai core', 'cores'],
    genetech: ['gene therapies', 'gene therapy', 'genetech'], luxuries: ['luxury goods', 'luxuries', 'luxury'],
    medical: ['medical supplies', 'medicine', 'medicines', 'meds'], farmmach: ['farm machinery', 'tractors'],
    fish: ['fish', 'aquaculture'], waste: ['waste', 'radioactive waste'],
    milfuel: ['military fuel', 'milfuel', 'military drive fuel'], alloys: ['alloys', 'structural alloys'],
    robotics: ['robotics', 'robots'], computers: ['computers', 'computer'], chemicals: ['chemicals'],
    textiles: ['textiles', 'cloth'], water: ['water'], grain: ['grain'], livestock: ['livestock', 'cattle'],
    chips: ['microchips', 'chips', 'wafers'], timber: ['timber', 'wood'], wine: ['wine'], fruit: ['fruit']
  };
  function commodityIn(text, context) {
    var E = Eco(), n = ' ' + norm(text).replace(/[.!?;,]/g, ' ').replace(/\s+/g, ' ') + ' ';
    var list = (context && context.commodities) || (E && E.COMMODITIES) || [];
    var best = null;
    function tryName(id, name, label) {
      var k = ' ' + String(name).toLowerCase() + ' ';
      var at = n.indexOf(k);
      if (at < 0 && !/s $/.test(k)) at = n.indexOf(k.slice(0, -1) + 's ');
      if (at >= 0 && (!best || name.length > best.len)) best = { id: id, name: label, len: name.length };
    }
    for (var i = 0; i < list.length; i++) {
      var c = list[i];
      tryName(c.id, c.name, c.name);
      (ALIASES[c.id] || []).forEach(function (a) { tryName(c.id, a, c.name); });
    }
    if (!list.length) {
      for (var id in ALIASES) for (var j = 0; j < ALIASES[id].length; j++) tryName(id, ALIASES[id][j], ALIASES[id][0]);
    }
    return best ? { id: best.id, name: best.name } : null;
  }
  /* A name out of a list the caller supplies (a system's ports, the stars
   * you know, the captains in your book). Longest name first, so "Port
   * Ivy Deep" is not read as "Ivy". A person may be named by family alone. */
  function nameIn(text, list, family) {
    if (!list || !list.length) return null;
    var n = ' ' + norm(text).replace(/[.!?;,]/g, ' ').replace(/\s+/g, ' ') + ' ';
    var best = null;
    for (var i = 0; i < list.length; i++) {
      var it = list[i], names = [it.name];
      if (family && it.family) names.push(it.family);
      for (var k = 0; k < names.length; k++) {
        var nm = ' ' + norm(names[k]).replace(/\s+/g, ' ').trim() + ' ';
        if (nm.length < 4) continue;
        if (n.indexOf(nm) >= 0 && (!best || nm.length > best.len)) best = { it: it, len: nm.length };
      }
    }
    return best ? best.it : null;
  }

  var READ_AS = {
    greet: 'a greeting', news: 'asking the news', war: 'asking about the war',
    where: 'asking where they are', work: 'asking for work',
    demand: 'asking what is in demand', supply: 'asking what is going cheap',
    traffic: 'asking about the lanes: traffic, patrols, pirates', apologise: 'an apology',
    threaten: 'a threat', truce: 'offering a truce', thank: 'thanks',
    settle: 'offering to settle what is owed', standing: 'asking how you stand with them',
    bye: 'signing off', unknown: 'not understood',
    'order.come': 'an order: come to where you are now',
    'order.recall': 'an order: stand down and come home', 'order.report': 'asking for her report',
    'order.hold': 'an order: stay where she is'
  };
  function readAs(intent, slots) {
    if ((intent === 'demand' || intent === 'supply') && slots.place && !slots.place.star) return READ_AS[intent] + ' at ' + slots.place.name;
    if (intent === 'price') return 'asking the price of ' + (slots.commodity ? slots.commodity.name.toLowerCase() : 'something — no good named');
    if (intent === 'person') return 'asking about ' + slots.person.name;
    if (intent === 'place') return 'asking about ' + slots.place.name;
    if (intent === 'order.goto') return 'an order: make for ' + (slots.place ? slots.place.name : 'somewhere — no port named');
    return READ_AS[intent] || READ_AS.unknown;
  }
  function allowed(intent, context) {
    if (intent.indexOf('order.') === 0) return !!(context && context.kind === 'ship');
    return true;
  }

  var ASKS = { demand: 1, supply: 1, traffic: 1 };
  /* text, context -> { intent, slots, readAs, score, by }.
   * context: { kind: 'relay'|'ship'|'captain'|'power'|'syndicate'|'letter',
   *            commodities?, places?: [{id,name}], people?: [{key,name,family}] } */
  function read(text, context) {
    var toks = tokens(text), list = anchors();
    var best = {}, denied = {};
    for (var i = 0; i < list.length; i++) {
      var a = list[i];
      if (!allowed(a.intent, context)) continue;
      var at = findAnchor(toks, a);
      if (at < 0) continue;
      /* RULE 3 (2026-12-21): a denial is the matcher's call, and it is
       * remembered, so the model cannot read "I am not going to kill you"
       * back into the threat the anchor list just refused (see embedRead). */
      /* A question about a market or the lanes is still that question with
       * a "no" in it ("no pirates out there?"): only acts can be denied. */
      if (!ASKS[a.intent] && !NEG_OK[a.phrase] && negatedAt(toks, at)) { denied[a.intent] = true; continue; }
      if (!(best[a.intent] >= a.toks.length)) best[a.intent] = a.toks.length;
    }
    /* THE NEW QUESTIONS GIVE WAY (2026-12-23, found by review). Their
     * anchors are descriptive — "the lanes", "is it safe", "best price",
     * "pirates" — and turn up as passing words in lines that are really
     * something else: "thanks for the tip on the pirates", "I offer a
     * truce, the lanes are dangerous enough", "any work for a pirate
     * hunter", "is there a warrant out for me with the police". So when
     * any older intent but a pleasantry is anchored too, it wins, however
     * long the descriptive anchor was. "Hello, what is in demand?" is
     * still a demand question: a greeting is not an act. */
    var other = false;
    for (var ok in best) if (!ASKS[ok] && ok !== 'greet' && ok !== 'bye') { other = true; break; }
    if (other) for (var ak in ASKS) delete best[ak];
    var slots = {
      commodity: commodityIn(text, context),
      place: nameIn(text, context && context.places, false),
      person: nameIn(text, context && context.people, true)
    };
    var intent = 'unknown', top = 0;
    for (var p = 0; p < PRIORITY.length; p++) {
      var s = best[PRIORITY[p]] || 0;
      if (s > top) { top = s; intent = PRIORITY[p]; }
    }
    /* SLOTS SPEAK WHEN THE VERB DOES NOT. "Fusion cells?" to a relay is a
     * price question; a known name with nothing firmer is a question about
     * them; a port named to your own ship is where to go. A pleasantry
     * beside a name ("hello, what of Karanis") does not outvote it. */
    var soft = intent === 'unknown' || intent === 'greet' || intent === 'news' || intent === 'bye';
    if (slots.commodity && soft && intent !== 'bye') intent = 'price';
    /* "Is there demand for grain?" wants grain's price, not a list. */
    else if (slots.commodity && (intent === 'demand' || intent === 'supply')) intent = 'price';
    /* A price with no good named, asked as a superlative, is the list:
     * Astra's own "what is priced the highest", "what pays the most",
     * "what is the lowest price there". */
    if (intent === 'price' && !slots.commodity) {
      var nt = norm(text);
      if (/\b(most|highest|best|top|dearest)\b/.test(nt)) intent = 'demand';
      else if (/\b(low|lowest|cheap|cheapest|least)\b/.test(nt)) intent = 'supply';
    }
    else if (slots.person && soft) intent = 'person';
    else if (slots.place && soft && intent !== 'news') {
      intent = (context && context.kind === 'ship' && intent === 'unknown' && /\b(to|for)\b/.test(norm(text))) ? 'order.goto' : 'place';
    }
    if (intent === 'order.report' && context && context.kind !== 'ship') intent = 'unknown';
    var out = { intent: intent, slots: slots, readAs: readAs(intent, slots), score: top, by: 'phrase matcher',
                anchored: top > 0, weighty: !!weightOf(intent, context) };
    for (var dn in denied) { out.denied = denied; break; }
    /* RULE 5: a line the matcher could not place is offered back as the
     * two readings its words come nearest to, never acted on as either. */
    if (intent === 'unknown') {
      var R5 = Rd();
      if (R5) {
        var stems = toks.map(function (x) { return x.s; });
        var alts = R5.nearest(stems, list.filter(function (a) { return allowed(a.intent, context); })
          .map(function (a) { return { key: a.intent, toks: a.toks }; })
          .sort(function (x, y) { return PRIORITY.indexOf(x.key) - PRIORITY.indexOf(y.key); }), denied, 2);
        if (alts.length) out.alts = alts;
      }
    }
    return out;
  }

  /* ---- the model's half --------------------------------------------------- */
  /* `embed` is what the readers call: the model behind reader.js's guard
   * (a timeout, a vector check, two strikes and out — rules 7 and 8) when
   * Reader is loaded, the bare function when it is not. */
  var MODEL = { embed: null, protos: null, name: null, guard: null };
  function useEmbedder(embed, protos, name) {
    var R = Rd(), dim = protos && protos[0] && protos[0].v ? protos[0].v.length : 0;
    var g = embed && R ? R.guard(embed, { name: name || 'model', dim: dim }) : null;
    MODEL.guard = g;
    MODEL.embed = g ? g.embed : (embed || null);
    MODEL.protos = protos || null;
    MODEL.name = embed ? (name || 'model') : null;
  }
  /* Is the model there to ask? Not when it was never installed, and not
   * once it has struck out (rule 8). */
  function modelLive() { return !!(MODEL.embed && (!MODEL.guard || !MODEL.guard.off)); }
  function readerName() { return modelLive() ? MODEL.name : 'phrase matcher'; }
  /* RULE 9: which reader is reading, and when it is the matcher, why. */
  function readerLine() {
    var R = Rd();
    if (R) return R.line(MODEL.guard);
    return modelLive() ? 'reader: ' + MODEL.name : 'reading by phrase';
  }
  function cosine(a, b) { var s = 0; for (var i = 0; i < a.length; i++) s += a[i] * b[i]; return s; }
  function clauses(text) {
    return String(text || '').split(/[.;!?]+/).map(function (s) { return s.trim(); })
      .filter(function (s) { return s.length > 1; });
  }
  /* Embed every prototype once. `embed(texts)` resolves to normalised
   * vectors; the table this returns is what embedRead needs. */
  function preparePrototypes(embed) {
    var flat = [];
    for (var intent in PROTOTYPES) PROTOTYPES[intent].forEach(function (s) { flat.push({ intent: intent, text: s }); });
    return embed(flat.map(function (f) { return f.text; })).then(function (vecs) {
      for (var i = 0; i < flat.length; i++) flat[i].v = vecs[i];
      return flat;
    });
  }
  /* text -> Promise of what `read` returns. The matcher's answer stands
   * wherever it had one; the model speaks only for a line the matcher
   * called unknown, and only when it is sure (tau). The slots are always
   * the matcher's: the model knows what KIND of thing was said, the lists
   * know WHICH good and WHICH port.
   *
   * THE FALLBACK RULES, 2026-12-21 (reader.js; the spec is
   * docs/superpowers/specs/2026-12-21-reader-fallback-rules.md):
   *  - rule 2: the slots above — a model that cannot find a registration,
   *    a port or a good cannot invent one;
   *  - rule 3: an intent the matcher saw DENIED is never the model's
   *    reading. Before this, "I am not going to kill you" was refused as a
   *    threat by the anchors, handed to the model as unknown, and read
   *    back as a threat, because a small embedding model puts a sentence
   *    and its denial side by side (Messages measured it on bge-base,
   *    2026-10-18). Messages already followed the rule; now this does;
   *  - rule 4: hybrid, the exact word wins (unchanged);
   *  - rule 5: under tau, or the top two within `margin`, is unknown, with
   *    the two nearest offered as `alts`;
   *  - rule 6: a weighty intent needs tau + `weighty`, and one reached
   *    here — by the model, with no anchor — carries `byModel` so the
   *    console asks twice. */
  function embedRead(text, embed, protos, context, opts) {
    opts = opts || EMBED;
    var lex = read(text, context);
    var cl = clauses(text);
    if (!cl.length || !embed || !protos) return Promise.resolve(lex);
    if (opts.mode === 'hybrid' && lex.intent !== 'unknown') return Promise.resolve(lex);
    return embed(cl).then(function (vecs) {
      var per = {};
      for (var c = 0; c < cl.length; c++) {
        for (var p = 0; p < protos.length; p++) {
          var it = protos[p].intent;
          if (!allowed(it, context)) continue;
          if (lex.denied && lex.denied[it]) continue;           // rule 3
          var s = cosine(vecs[c], protos[p].v);
          if (!(per[it] >= s)) per[it] = s;
        }
      }
      var ranked = Object.keys(per).sort(function (x, y) { return (per[y] - per[x]) || (PRIORITY.indexOf(x) - PRIORITY.indexOf(y)); });
      var top = ranked.length ? { s: per[ranked[0]], intent: ranked[0] } : null;
      var second = ranked.length > 1 ? per[ranked[1]] : -1;
      var margin = opts.margin || 0, near = opts.near == null ? 0.1 : opts.near;
      function unsureOf() {
        var alts = ranked.filter(function (k) { return per[k] >= opts.tau - near; }).slice(0, 2);
        var out = {}; for (var k in lex) out[k] = lex[k];
        if (alts.length) out.alts = alts; else if (!out.alts) delete out.alts;
        out.unsureBy = MODEL.name || 'model';
        return out;
      }
      if (!top || top.s < opts.tau) return unsureOf();
      if (opts.mode !== 'hybrid' && lex.intent !== 'unknown' && lex.score >= 2) return lex;
      if (margin && top.s - second < margin) return unsureOf();
      var intent = top.intent;
      if (weightOf(intent, context) && top.s < opts.tau + (opts.weighty || 0)) return unsureOf();
      if (intent === 'order.goto' && !lex.slots.place && lex.intent !== 'unknown') return lex;
      return { intent: intent, slots: lex.slots, readAs: readAs(intent, lex.slots), score: top.s,
               by: MODEL.name || 'model', byModel: true, anchored: false, weighty: !!weightOf(intent, context),
               denied: lex.denied };
    });
  }
  /* A reading for one of rule 5's offered choices: the matcher's slots,
   * the intent the player picked, and marked as their choice. */
  function chosenRead(base, intent) {
    return { intent: intent, slots: base.slots, readAs: readAs(intent, base.slots), score: 0,
             by: 'your choice', chosen: true, anchored: false, weighty: !!WEIGHTY[intent] };
  }
  /* A DRAFT is what you typed and what it was read as, waiting on Enter.
   * The matcher answers at once; with a model installed the draft is held
   * as `pending` for the few milliseconds the model takes and then
   * replaced with its reading — and if you have moved on (typed more,
   * cancelled, hung up) the late answer is dropped rather than bringing
   * back a line you abandoned. Copied from Messages.draft on purpose.
   *
   * 2026-12-21, the fallback rules: junk is refused before there is a
   * draft at all (rule 11; returns null and says why in `holder.why`), a
   * wall of text is cut and the draft says so, the model gets 250 ms and
   * no more (rule 7 — Reader.refine), and an unsure reading carries its
   * two choices (rule 5) with `choice` -1: the game never picks one. */
  function makeDraft(holder, text, context) {
    var J = Rd(), j = J ? J.junk(text) : { ok: true, text: String(text == null ? '' : text), cut: false, note: null };
    if (!j.ok) { holder.draft = null; holder.why = j.why; return null; }
    holder.why = null;
    var d = holder.draft = { text: text, said: j.text, cut: j.cut, note: j.note, read: read(j.text, context),
                             pending: false, reader: 'phrase matcher', choice: -1 };
    if (modelLive()) {
      var embed = MODEL.embed, protos = MODEL.protos;
      var run = function () { return embedRead(j.text, embed, protos, context); };
      var apply = function (r) { d.read = r; d.reader = r.by === 'phrase matcher' && r.unsureBy ? r.unsureBy : r.by; d.choice = -1; };
      /* A reading the player CHOSE is not overwritten (review, 2026-12-21):
       * Up/Down and Enter work while the model is reading, and its answer
       * landing after a choice replaced the player's pick with its own —
       * the game picking for them after all (rule 5). A choice closes the
       * window, as a send does. */
      var live = function () { return holder.draft === d && !(d.read && d.read.chosen); };
      if (J) J.refine(d, live, run, apply);
      else {
        d.pending = true;
        run().then(function (r) {
          if (!live()) return;
          apply(r); d.pending = false;
        }, function () { if (holder.draft === d) d.pending = false; });
      }
    }
    return d;
  }
  /* Rule 5's choices for a draft, as plain data: [{ intent, label }]. */
  function choicesOf(d) {
    if (!d || !d.read || d.read.intent !== 'unknown' || !d.read.alts) return [];
    return d.read.alts.map(function (k) { return { intent: k, label: readAs(k, d.read.slots) }; });
  }
  /* Rule 6: what the second confirmation says, or null if none is owed. */
  function confirmOf(d) {
    /* Without reader.js the same test, inline (review, 2026-12-21): this
     * returned null whenever Reader was missing, so a model installed
     * bare sent a model-alone THREAT on one Enter. Rule 6 is not the
     * guard's to give or take. */
    var J = Rd(), rd = d && d.read;
    var need = J ? J.needsConfirm(rd) : !!(rd && rd.weighty && rd.byModel && !rd.anchored && !rd.chosen);
    if (!d || !need || d.confirmed) return null;
    var w = weightWords(rd.intent);
    return 'Read as ' + w.say + '. Send it ' + w.ask + '?';
  }
  /* Take rule 5's choice n (0 or 1) as the reading of the draft. */
  function choose(holder, n) {
    var d = holder && holder.draft, ch = choicesOf(d);
    if (!ch[n]) return { ok: false, why: 'There is no reading ' + (n + 1) + ' to choose' };
    d.read = chosenRead(d.read, ch[n].intent); d.reader = 'your choice'; d.choice = -1;
    d.pending = false;                   // the choice ends the model's window
    return { ok: true, readAs: d.read.readAs };
  }
  /* A generative writer, if one is ever wanted (the amendment's open
   * question). UNUSED: nothing in the game installs one. `fn(info)` is
   * handed { kind, speaker, intent, slots, band, lines } and may return a
   * string to say instead of the composed lines; anything else, or a
   * throw, and the composed lines stand. It must be synchronous and it
   * must be a pure function of what it is given, or the same seed stops
   * being the same conversation. It is offered captains' and offices'
   * talk only: a relay's prices, a ship's report and the Syndicate's sums
   * are facts and figures, and a reworded figure is a wrong one. */
  function useWriter(fn) { WRITER = typeof fn === 'function' ? fn : null; }
  function written(info, lines) {
    if (!WRITER) return lines;
    try {
      info.lines = lines;
      var w = WRITER(info);
      if (typeof w === 'string' && w) return [w];
    } catch (e) { /* the composed lines stand */ }
    return lines;
  }

  /* =========================================================================
   * THE MAIL
   * =========================================================================
   * A saved, dated, append-only list. A letter is written in at the moment
   * its event happens (or when its date arrives) and is never rewritten:
   * `read`, `deleted` and `answered` are flags laid on it, the way the
   * bribe list works. Deleted letters stay in the list, unseen, because
   * the list is also what stops a calendar letter being written twice.
   */
  function post(G, L) {
    if (!G || !L) return { ok: false, why: 'no letter' };
    if (!L.id) return { ok: false, why: 'a letter needs an id, or it could be written twice' };
    if (!Array.isArray(G.mail)) G.mail = [];
    for (var i = G.mail.length - 1; i >= 0; i--) {
      if (G.mail[i].id === L.id) return { ok: false, why: 'already in the mail', letter: G.mail[i] };
    }
    var body = Array.isArray(L.body) ? L.body.slice() : (L.body ? [String(L.body)] : []);
    var letter = { id: String(L.id), t: L.t != null ? L.t : (G.t || 0), from: L.from || 'Unsigned',
                   place: L.place || '', subject: L.subject || '(no subject)', body: body,
                   kind: L.kind || 'note' };
    if (L.choices && L.choices.length) letter.choices = L.choices.map(function (c) { return { id: c.id, label: c.label }; });
    if (L.expires != null) letter.expires = L.expires;
    if (L.replyTo) letter.replyTo = L.replyTo;
    if (L.data) letter.data = L.data;
    G.mail.push(letter);
    bump(G);
    return { ok: true, letter: letter };
  }
  function letterById(G, id) {
    var m = (G && G.mail) || [];
    for (var i = m.length - 1; i >= 0; i--) if (m[i].id === id) return m[i];
    return null;
  }
  function inboxOf(G) {
    var m = (G && G.mail) || [], out = [];
    for (var i = m.length - 1; i >= 0; i--) if (!m[i].deleted) out.push(m[i]);
    /* Newest first by date; the list is in posting order, which is not
     * always date order (a reply is written when sent and dated when due). */
    out.sort(function (a, b) { return b.t - a.t; });
    return out;
  }
  function unreadOf(G) {
    var m = (G && G.mail) || [], n = 0;
    for (var i = 0; i < m.length; i++) if (!m[i].deleted && !m[i].read) n++;
    return n;
  }
  function remove(G, id) {
    var L = letterById(G, id);
    if (!L || L.deleted) return { ok: false, why: 'No such letter' };
    L.deleted = true; L.read = true;
    bump(G);
    return { ok: true };
  }
  function reachable(G, replyTo) {
    if (!replyTo) return null;
    if (replyTo.kind === 'captain') return (G.callsigns || {})[replyTo.key] ? replyTo : null;
    return replyTo;
  }
  /* Answer a letter with one of the choices it offers. Nothing is typed
   * into a letter (the spec); to say more, call them back. */
  function answer(G, id, choiceId, t) {
    var L = letterById(G, id);
    t = t != null ? t : (G.t || 0);
    if (!L || L.deleted) return { ok: false, why: 'No such letter' };
    var ch = (L.choices || []).filter(function (c) { return c.id === choiceId; })[0];
    if (!ch) return { ok: false, why: 'This letter asks nothing of you' };
    if (L.answered) return { ok: false, why: 'You have already answered this' };
    if (L.expires != null && t > L.expires) {
      return { ok: false, why: 'That offer ended ' + age(L.expires, t) };
    }
    var fn = ANSWERS[L.kind];
    if (!fn) return { ok: false, why: 'Nobody is listening for an answer to this any more' };
    var r = fn(G, L, choiceId, t) || { ok: false, why: 'No answer came back' };
    if (r.ok) { L.answered = choiceId; L.read = true; bump(G); }
    return r;
  }

  /* =========================================================================
   * THE BOOK — call signs and registrations you have learned
   * =========================================================================
   * G.captains already says WHO remembers you, keyed by star and ship. What
   * it cannot say without generating that star's system is what they are
   * called or what registration their hull carries — and a call list that
   * generated a system per line to print a name would be the most expensive
   * list in the game (fleet.js describe() makes the same point about port
   * names). So the first time a captain is in hand — hailed, scanned, or
   * found in G.captains while you are in their system — the few facts a
   * call needs are written down: G.callsigns, additive, saved.
   *
   * REGISTRATIONS ARE NOT UNIQUE ACROSS STARS, and the book is why that is
   * survivable. Sim.regCode stamps a hull from its id, and route ids are
   * per system ('r0' at every star), so the first freighter at every star
   * reads TD-2289. Changing that would re-letter every ship in every save.
   * Instead a code is looked up in YOUR book: it means the hull you met
   * under it, and if you have met two, the read-as line says which one the
   * message is going to and how to name the other.
   */
  function regOf(contact, shipId) {
    var S = global.Sim;
    if (!contact) return null;
    var spec = contact.spec || contact;
    var route = contact.route || (spec && spec.liftedFrom) || null;
    /* The same rule sim.js uses: the code is a function of the ship's id,
     * so a hull never met on the scope still reads what the scope would. */
    return contact.reg || (spec && spec.reg) || (route && route.reg) ||
           (S && S.regCode && shipId ? S.regCode(shipId) : null);
  }
  function learn(G, sys, contact, t) {
    var C = Cap();
    if (!C || !G || !C.hasCaptain(contact)) return null;
    var p = C.profile(G, sys, contact);
    if (!p || !p.key || p.key.indexOf('#') >= 0) return null;
    G.callsigns = G.callsigns || {};
    var e = G.callsigns[p.key];
    if (!e) {
      var sid = p.key.split('/')[0], st = starOf(G, sid);
      var spec = contact.spec || contact, route = contact.route || (spec && spec.liftedFrom) || null;
      e = G.callsigns[p.key] = {
        key: p.key, star: sid, starName: (st && st.name) || (sys && sys.name) || null,
        ship: contact.name || (spec && spec.name) || (route && route.name) || null,
        reg: regOf(contact, p.key.split('/').slice(1).join('/')),
        name: p.name, family: p.family, title: p.title, role: p.role, temper: p.temper,
        values: p.values, faction: p.faction || null, home: p.homeName || null, homeId: p.home || null,
        friend: p.friend || null, rival: p.rival || null, at: t != null ? t : (G.t || 0)
      };
      bump(G);
    }
    return e;
  }
  function memOf(G, key) { return (G.captains || {})[key] || null; }
  /* Every captain in G.captains who is of THIS system and not yet in the
   * book. One roster walk, and only when G.captains has grown. */
  function sweep(G, sys, t) {
    var C = Cap();
    if (!C || !sys || !G.captains) return 0;
    var sid = sys.starId || hereId(G);
    if (!sid) return 0;
    var want = [], pre = sid + '/', book = G.callsigns || {};
    for (var k in G.captains) {
      if (k.indexOf(pre) === 0 && k.indexOf('#') < 0 && !book[k]) want.push(k);
    }
    if (!want.length) return 0;
    var roster = C.rosterOf(G, sys), n = 0;
    for (var i = 0; i < roster.length; i++) {
      if (want.indexOf(roster[i].key) < 0) continue;
      if (learn(G, sys, roster[i].ref, t)) n++;
    }
    return n;
  }
  /* An older save's captains at other stars: named when the console is
   * opened, a few systems at a time, because that is when the names are
   * wanted and a console opening can spare the milliseconds. */
  function sweepFar(G, t, max) {
    if (!G.captains) return 0;
    var stars = {}, book = G.callsigns || {}, done = 0;
    for (var k in G.captains) {
      if (k.indexOf('#') >= 0 || book[k]) continue;
      stars[k.split('/')[0]] = true;
    }
    for (var sid in stars) {
      if (done >= max) break;
      var s = sysAt(G, sid);
      if (!s) continue;
      sweep(G, s, t); done++;
    }
    return done;
  }
  /* What they make of you, by the captains' own rule (Captains.judge):
   * their own eyes first, your public record otherwise. From the book and
   * the memory alone, so a list can ask it without a system in hand. */
  function regard(G, e) {
    var C = Cap(), m = memOf(G, e.key);
    if (!C) return { score: 0, band: 'neutral', m: m, reason: null };
    var j = C.judge(G, { values: e.values, temper: e.temper, faction: e.faction, key: e.key, role: e.role },
                    m, C.recordOf(G, 'self'), {});
    var rs = (j.reasons || []).slice().sort(function (a, b) { return b.w - a.w; });
    return { score: j.score, band: C.bandOf(j.score, m), m: m, reason: rs[0] || null };
  }
  function signOf(G, e, t) {
    if (e.sign != null) return true;
    var C = Cap(), m = memOf(G, e.key);
    if (!m) return false;
    /* A memory better than a fair trade: TRADED_FAIRLY is rank 1. */
    var good = m.tag && C && C.TAGS[m.tag] && C.TAGS[m.tag].good && C.TAGS[m.tag].rank > 1;
    if ((m.feeling || 0) >= SIGN_FEELING || good || (m.debt || 0) > 0 || m.joined) {
      e.sign = t != null ? t : (G.t || 0);
      return true;
    }
    return false;
  }
  var SHORT = { Captain: 'Capt.', Commander: 'Cdr.', Lieutenant: 'Lt.' };
  function styled(e) { return (SHORT[e.title] || e.title || 'Capt.') + ' ' + e.name; }
  function speakerOf(e) { return (e.title || 'Captain') + ' ' + e.family; }

  /* WHY THEY WILL NOT TAKE YOUR CALL, from what they remember — the
   * mockup's "you lied to him at Karanis". No pronoun: a profile has none,
   * and the line reads as well naming the ship. */
  var GRIEVANCE = {
    EXPLOITED_COMPASSION: 'you called for help at {star} and it was bait',
    ATTACKED_ME: 'you fired on the {ship} at {star}',
    ROBBED_ME: 'you stripped the {ship}\'s hold at {star}',
    CAUGHT_IN_DISGUISE: 'you came to {star} under false colours',
    TOOK_MY_CREW: 'you hired a hand off the {ship} at {star}',
    LIED_ABOUT_CARGO: 'you lied about your hold at {star}',
    IGNORED_MY_DISTRESS: 'you flew past the {ship} calling for help at {star}'
  };
  var HEARD_WHY = {
    piracy: 'what the lanes at {star} say you do to freighters', tender: 'you shot a rescue tender',
    wanted: 'there is a warrant on you at {star}', lies: 'your word is no good on the band at {star}',
    pirate_hunter: 'you hunt their kind', standing_bad: 'their people do not trust you',
    heard_bad: 'what a friend at {star} said of you'
  };
  function grievance(e, rg) {
    var m = rg.m, tpl = (m && m.tag && GRIEVANCE[m.tag]) ||
                        (rg.reason && HEARD_WHY[rg.reason.kind]) || 'what is said of you at {star}';
    return tpl.replace(/\{star\}/g, e.starName || 'their home port').replace(/\{ship\}/g, e.ship || 'ship');
  }

  /* =========================================================================
   * THE RIVAL (spec section 5)
   * =========================================================================
   * "The game has captains with rivals and a player without one." The
   * place holds one captain: the one with the most against you who has
   * SEEN it for themselves, past the line. They get your call sign whether
   * you like it or not. Make it right and the place is empty until
   * somebody else earns it.
   */
  function rivalCandidate(G) {
    var book = G.callsigns || {}, best = null;
    for (var k in book) {
      var m = memOf(G, k);
      if (!m || !(m.seen >= RIVAL_SEEN) || !((m.feeling || 0) <= RIVAL_FEELING)) continue;
      if (m.joined) continue;                    // flying with you is not a rivalry
      if (!best || m.feeling < best.m.feeling ||
          (m.feeling === best.m.feeling && (m.seen > best.m.seen ||
           (m.seen === best.m.seen && k < best.key)))) best = { key: k, m: m };
    }
    return best ? best.key : null;
  }
  function rivalOf(G) {
    var s = G.ftl, r = s && s.rival;
    return r && (G.callsigns || {})[r.key] ? r : null;
  }
  function nextRivalCall(G, r) {
    var j = draw(G, 'rival|' + r.key + '|' + r.calls);
    var jit = j ? j.range(-RIVAL_JITTER, RIVAL_JITTER) : 0;
    return r.calls === 0 ? r.since + RIVAL_FIRST + Math.abs(jit) / 3 : (r.last || r.since) + RIVAL_GAP + jit;
  }
  function tendRival(G, t) {
    var s = state(G), r = s.rival;
    if (r) {
      var m = memOf(G, r.key);
      if (!m || !(G.callsigns || {})[r.key] || (m.feeling || 0) >= RIVAL_RELEASE) {
        /* Made right (or forgotten): the place is empty. */
        s.rival = null; s.truce = null; r = null;
        bump(G);
      }
    }
    if (!r) {
      var k = rivalCandidate(G);
      if (k) {
        r = s.rival = { key: k, since: t, calls: 0, last: null };
        r.nextAt = nextRivalCall(G, r);
        bump(G);
      }
    }
    if (s.truce && t > s.truce.until) s.truce = null;
    return r;
  }
  /* Do you and they share an enemy? Only things the game tracks: their own
   * rival among the captains has it in for you too, or the Syndicate has a
   * grudge against you and they are no friend of the Syndicate's. */
  function sharedEnemy(G, e) {
    if (e.rival) {
      var m = memOf(G, e.rival), o = (G.callsigns || {})[e.rival];
      if (m && (m.feeling || 0) <= -3) return { who: o ? styled(o) : 'a captain we both know' };
    }
    var H = Hun();
    if (H && H.grudge && H.grudge(G) > 0 && e.values !== 'pirate') {
      var f = facOf(G, 'outlaw');
      return { who: f ? 'the ' + f.name : 'the Syndicate' };
    }
    return null;
  }
  function amendsPrice(G, e) {
    var m = memOf(G, e.key);
    var f = m ? Math.min(0, m.feeling || 0) : 0;
    return f < AMENDS_TO ? Math.round((AMENDS_TO - f) * AMENDS_PER) : 0;
  }

  var RIVAL_OPEN = {
    ROBBED_ME: ['{you}. I have counted what you took out of the {ship} at {star}. I am still counting.',
                '{you}. The {ship} flew home empty from {star} because of you. I want you to know I think about it.'],
    ATTACKED_ME: ['{you}. I had the plating replaced where you holed the {ship} at {star}. I kept the old sheet.',
                  '{you}. You shot at me at {star}. I have not decided what that is worth yet.'],
    EXPLOITED_COMPASSION: ['{you}. I came when you called at {star}. I will not make that mistake twice, and nor will anyone I talk to.'],
    TOOK_MY_CREW: ['{you}. I am still a hand short since {star}. You know whose doing that is.'],
    any: ['{you}. You know who this is, and you know why I have your call sign.',
          '{you}. This is {me}. We are not finished, you and I.']
  };
  var RIVAL_WARN = ['Stay off the lanes at {star}. That is not advice.',
                    'If I see your hull at {star} again I will not call first.',
                    'Every master on the {star} run has your registration from me. Fly accordingly.'];
  function fillR(G, e, line) {
    return String(line).replace(/\{you\}/g, youAre(G)).replace(/\{me\}/g, speakerOf(e))
      .replace(/\{ship\}/g, e.ship || 'ship').replace(/\{star\}/g, e.starName || 'home');
  }
  /* What a rival says when they call: only things that happened, plus
   * what they have heard — "some of it true" (the spec). The untrue kind
   * is a boast about your troubles when you have none, one call in three,
   * chosen by the seed. */
  function rivalLines(G, e, n, t) {
    var m = memOf(G, e.key) || {}, tag = 'rival|' + e.key + '|' + n;
    var lines = [fillR(G, e, pick(G, RIVAL_OPEN[m.tag] || RIVAL_OPEN.any, tag + '|open'))];
    var C = Cap(), rec = C ? C.recordOf(G, 'self') : {};
    var pool = [];
    if (rec.piracy > 0) pool.push('They say you have taken ' + rec.piracy + (rec.piracy === 1 ? ' prize' : ' prizes') + '. I tell them I was one.');
    if (rec.kills > 0) pool.push('They say ' + rec.kills + (rec.kills === 1 ? ' ship has' : ' ships have') + ' not come home because of you.');
    var owed = 0, w = G.wanted || {};
    for (var f in w) owed += w[f] || 0;
    if (owed > 0) pool.push('There is ' + cr(owed) + ' cr against your name. I have thought about collecting it.');
    var H = Hun();
    if (H && H.grudge && H.grudge(G) > 0) pool.push('The Syndicate is asking after you. I told them which way you went.');
    if ((m.debt || 0) < 0) pool.push('And you still owe me.');
    for (var i = 0; i < RIVAL_TOPICS.length; i++) {
      var x = null;
      try { x = RIVAL_TOPICS[i](G, e, t); } catch (err) { x = null; }
      if (x) pool.push(String(x));
    }
    var d = draw(G, tag + '|talk');
    if (!owed && d && d.chance(1 / 3)) pool.push('I hear there is a price on you at the capital now. I hope it is true.');
    if (pool.length) lines.push(d ? d.pick(pool) : pool[0]);
    var se = sharedEnemy(G, e);
    if (se) lines.push('One thing. ' + se.who + ' wants us both. I will hold off for a while if you will. Say the word.');
    else lines.push(fillR(G, e, pick(G, RIVAL_WARN, tag + '|warn')));
    return lines;
  }

  /* =========================================================================
   * WHO YOU CAN CALL — every line ready, or saying why not in words
   * ========================================================================= */
  function relayFee(G, star) {
    var here = starOf(G, hereId(G));
    if (here && star && here.id === star.id) return RELAY_HERE;
    var d = ly(here, star);
    return Math.min(RELAY_CAP, Math.round((RELAY_BASE + RELAY_PER_LY * d) / 10) * 10);
  }
  function relayRefusal(G, star) {
    if (!star || !star.factionId) return 'no relay there — nobody lives at ' + ((star && star.name) || 'that star');
    var C = Com();
    if (C && C.nodeStar && !C.nodeStar(G, star)) return 'the uplink at ' + star.name + ' is dark';
    var fee = relayFee(G, star);
    if (G.ship && credits(G) < fee) return fee + ' cr to raise it — you have ' + cr(credits(G));
    return null;
  }
  function knownStars(G) {
    var out = {}, k;
    for (k in (G.visited || {})) out[k] = true;
    for (k in (G.charted || {})) out[k] = true;
    if (hereId(G)) out[hereId(G)] = true;
    return out;
  }
  function relayRows(G) {
    var rows = [], here = starOf(G, hereId(G)), known = knownStars(G), must = {};
    if (!G.galaxy) return rows;
    (G.fleet || []).forEach(function (r) { if (r.star) must[r.star] = true; });
    var list = [];
    for (var id in known) {
      var st = starOf(G, id);
      if (!st || !st.factionId) continue;
      list.push({ st: st, d: here ? ly(here, st) : 0, must: !!must[id] || (here && id === here.id) });
    }
    list.sort(function (a, b) { return (b.must - a.must) || (a.d - b.d) || (a.st.id < b.st.id ? -1 : 1); });
    var shown = 0;
    list.forEach(function (x) {
      if (!x.must && shown >= RELAY_ROWS) return;
      if (!x.must) shown++;
      var why = relayRefusal(G, x.st), fee = relayFee(G, x.st);
      rows.push({ kind: 'relay', name: x.st.name + ' relay', where: x.st.name, ready: !why, why: why,
                  status: why ? null : 'ready', fee: fee,
                  open: function (GG) { return openCall(GG, { kind: 'relay', star: x.st.id }); } });
    });
    return rows;
  }
  /* A ship from a save older than Fleet.park's star stamp. A port id in the
   * system in hand is NOT evidence she is here: ids repeat at every star
   * ('p0' is somebody's dock everywhere), which is how the first version of
   * this line raised a stranger's port (caught by radiocalls.test.js,
   * 2026-12-20). fillStars places her when the port's NAME agrees too. */
  var UNPLACED = 'her berth\'s star was never logged — dock where she lies and it will be';
  function unplaced(G, rec) {
    if (rec.star) return false;
    fillStars(G, G.sys);
    return !rec.star;
  }
  /* Where a ship of yours is, in words: the call list, the head of her
   * thread and the head of her letters say the same thing. */
  function shipWhere(G, rec) {
    var F = Flt(), at = rec.portName || 'her berth';
    if (rec.order) at = F && F.onStation && F.onStation(rec) ? 'on station ' + rec.order.meet.name : 'under way for ' + rec.order.toName;
    else if (rec.work) at = 'working ' + rec.work.siteName;
    /* Trading on your own account (fleettrade.js, 2026-12-28): the same
     * words the yard's line gives her (fleet.js describe). */
    else if (rec.merchant) at = 'trading' + (rec.merchant.leg ? ' → ' + rec.merchant.leg.toName : ' at ' + (rec.portName || 'her port'));
    else {
      /* On your wing or in orbit, she is not at her berth (wing.js). */
      var Wg = global.Wing, ww = Wg && Wg.words ? Wg.words(G, rec, null, G.t) : null;
      if (ww && ww.where) at = ww.where;
    }
    return at + (rec.starName ? ', ' + rec.starName : '');
  }
  function shipRows(G) {
    var F = Flt(), rows = [];
    (G.fleet || []).forEach(function (rec) {
      var where = shipWhere(G, rec);
      var why = null;
      if (!(rec.crew || []).length) why = 'nobody aboard to answer the set';
      else if (unplaced(G, rec)) why = UNPLACED;
      var hull = Cmb() && Cmb().HULLS ? Cmb().HULLS[rec.hullId] : null;
      rows.push({ kind: 'ship', id: rec.id, name: (hull ? hull.name + ' ' : '') + '"' + rec.name + '"', where: where,
                  ready: !why, why: why, status: why ? null : (F && F.pilotOf && !F.pilotOf(rec) ? 'will answer — no pilot aboard' : 'will answer'),
                  open: function (GG) { return openCall(GG, { kind: 'ship', id: rec.id }); } });
    });
    return rows;
  }
  function captainRows(G, t) {
    var rows = [], book = G.callsigns || {}, rv = rivalOf(G), s = G.ftl || {};
    var keys = Object.keys(book).sort();
    keys.forEach(function (k) {
      var e = book[k], isRival = !!(rv && rv.key === k);
      if (!isRival && !signOf(G, e, t)) return;
      var rg = regard(G, e), why = null, status = 'will answer';
      if (isRival) status = s.truce && s.truce.key === k ? 'your rival — a truce holds' : 'your rival — will answer';
      else if (rg.band === 'furious' || rg.band === 'angry') why = grievance(e, rg);
      rows.push({ kind: isRival ? 'rival' : 'captain', name: styled(e), where: 'at ' + (e.starName || 'home'),
                  ready: !why, why: why, status: why ? 'will not answer' : status, rival: isRival,
                  open: function (GG) { return openCall(GG, { kind: 'captain', key: k }); } });
    });
    /* The rival first among the captains: they are the one who calls you. */
    rows.sort(function (a, b) { return (b.rival ? 1 : 0) - (a.rival ? 1 : 0); });
    return rows;
  }
  function standingOf(G, fac) {
    var M = Mis();
    return M && M.standing ? M.standing(G, fac) : ((G.standing || {})[fac] || 0);
  }
  function standingWord(G, fac) {
    var v = standingOf(G, fac), M = Mis();
    if (M && M.standingLabel) return M.standingLabel(v, G, fac);
    if (G.marks && G.marks[fac]) return 'MARKED';
    return v <= -40 ? 'HOSTILE' : v <= -10 ? 'cold' : v < 10 ? 'neutral' : v < 40 ? 'warm' : 'ALLIED';
  }
  function powerRefusal(G, f) {
    var w = standingWord(G, f.id);
    if (/^MARKED/.test(w)) return 'the ' + f.name + ' has marked you — its office will not take your call';
    if (w === 'HOSTILE') return 'the ' + f.name + ' has posted you hostile — its office will not take your call';
    return null;
  }
  function powerRows(G) {
    var g = G.galaxy, rows = [];
    if (!g || !g.factions) return rows;
    var known = knownStars(G), seen = {}, any = false;
    for (var id in known) { var st = starOf(G, id); if (st && st.factionId) { seen[st.factionId] = true; any = true; } }
    g.factions.forEach(function (f) {
      if (f.outlaw || !f.capitalId) return;
      /* An office you have never been in the space of is not in your book.
       * (A save with no charts at all lists them all rather than none.) */
      if (any && !seen[f.id] && !(G.standing && G.standing[f.id])) return;
      var cap = starOf(G, f.capitalId), why = powerRefusal(G, f);
      rows.push({ kind: 'power', name: f.name + ' office', where: 'at ' + ((cap && cap.name) || 'its capital'),
                  ready: !why, why: why, status: why ? 'will not answer' : 'will answer — standing ' + standingWord(G, f.id),
                  open: function (GG) { return openCall(GG, { kind: 'power', fac: f.id }); } });
    });
    return rows;
  }
  /* THE SYNDICATE answers those it has reason to answer: somebody who has
   * done its work (a standing above nothing, which is what a fixer's job
   * leaves), somebody in its chain, or somebody it has a grudge against
   * and can be paid by. Everyone else gets a dead channel and is told so. */
  function syndicateRefusal(G) {
    if (G.marks && G.marks.outlaw) return 'you are marked — nobody who works for them will pick up';
    var pw = (G.powers || {}).syndicate, H = Hun();
    if (pw && (pw.status === 'active' || pw.status === 'completed')) return null;
    if (standingOf(G, 'outlaw') > 0) return null;
    if (H && H.grudge && H.grudge(G) > 0) return null;
    if (standingOf(G, 'outlaw') < 0) return 'dead air — you have cost them, and nobody there is curious about you yet';
    return 'dead air — nobody there has a reason to know your name. Do a job for a fixer first';
  }
  function syndicateRows(G) {
    var f = facOf(G, 'outlaw');
    if (!f) return [];
    var why = syndicateRefusal(G);
    return [{ kind: 'syndicate', name: f.name, where: 'no fixed address', ready: !why, why: why,
              status: why ? 'will not answer' : 'somebody will pick up',
              open: function (GG) { return openCall(GG, { kind: 'syndicate' }); } }];
  }
  function ringRow(G) {
    var s = G.ftl, r = s && s.ring;
    if (!r) return [];
    return [{ kind: 'ring', name: 'INCOMING — ' + r.name, where: r.where, ready: true, status: 'ringing',
              open: function (GG) { return pickUp(GG); } }];
  }
  function regRow(G) {
    if (!G.galaxy && !G.ship) return [];
    var n = Object.keys(G.callsigns || {}).length;
    return [{ kind: 'reg', name: 'Send to a registration', where: 'by letter', ready: true,
              status: n ? n + (n === 1 ? ' hull' : ' hulls') + ' on file' : 'none on file yet',
              open: function (GG) { GG.radio.mode = 'compose'; GG.radio.compose = { step: 'code', code: '', text: '', target: null, draft: null }; return { ok: true }; } }];
  }
  function callRows(G) {
    var t = G.t || 0, R = G.radio;
    var key = GEN + '|' + Math.floor(t / CACHE_S) + '|' + ((G.ftl && G.ftl.ring) ? 1 : 0) + '|' + Math.round(credits(G));
    if (R && R._c && R._c.key === key) return R._c.rows;
    var rows = ringRow(G).concat(shipRows(G), captainRows(G, t), powerRows(G), syndicateRows(G), relayRows(G));
    rows = rows.concat(sourceRows(G, 'calls'));
    rows = rows.concat(regRow(G));
    if (R) R._c = { key: key, rows: rows };
    return rows;
  }
  function inboxRows(G) {
    var t = G.t || 0, rows = inboxOf(G).map(function (L) {
      return { id: L.id, from: L.from, place: L.place, subject: L.subject, when: age(L.t, t), date: fmtDate(L.t),
               unread: !L.read, open: function (GG) { return openLetter(GG, L.id); } };
    });
    return rows.concat(sourceRows(G, 'inbox'));
  }
  /* What the registered sources add (addSource). Slice 1's promise, kept
   * when the two radio branches were made one (2026-12-21): a source that
   * throws must not take the window down with it - its rows are simply
   * not listed that frame - and a null row is not a line. */
  function sourceRows(G, kind) {
    var out = [];
    SOURCES[kind].forEach(function (fn) {
      var rows = null;
      try { rows = fn(G); } catch (e) { rows = null; }
      if (rows && rows.length) for (var i = 0; i < rows.length; i++) if (rows[i]) out.push(rows[i]);
    });
    return out;
  }
  function rowsOf(G, tab) { return tab === 'calls' ? callRows(G) : inboxRows(G); }

  /* =========================================================================
   * CALLS — a transcript and a line of text
   * ========================================================================= */
  function them(call, text) { call.lines.push({ who: 'them', text: text }); }
  function setSays(call, text) { call.lines.push({ who: 'set', text: text }); }

  function newsOf(G, starId, t, topic) {
    var out = [];
    for (var i = 0; i < NEWS.length; i++) {
      var l = null;
      try { l = NEWS[i](G, starId, t, topic || 'news'); } catch (e) { l = null; }
      if (l && l.length) out = out.concat(l);
    }
    return out;
  }
  /* What a system's relay has to say without being asked a price: what the
   * later slices add (the wars), then what the game already knows — what
   * is said of you on its docks, whether you are wanted there, and ONE
   * hint of what is dear, in words and not numbers. */
  function relayNews(G, star, sys, t) {
    var lines = newsOf(G, star.id, t, 'news');
    var C = Cmb(), R = Rum(), E = Eco();
    if (C && C.wantedHere && star.factionId && C.wantedHere(G, star.factionId)) {
      lines.push('There is a warrant with your registration on it here.');
    }
    if (R && R.portHeard && sys && G.rumours && G.rumours.length) {
      var n = 0;
      (sys.ports || []).forEach(function (p) { n = Math.max(n, R.portHeard(G, sys, p.id, t, 'self').length); });
      if (n) lines.push('Your name comes up on the docks: ' + n + (n === 1 ? ' story is' : ' stories are') + ' going round about you.');
    }
    if (E && sys) {
      var dear = null;
      (sys.ports || []).forEach(function (p) {
        if (!p.market || !p.market.rows) return;
        for (var cid in p.market.rows) {
          var com = E.BY_ID[cid];
          /* Not what the black market is short of: a public relay does not
           * read that out. */
          if (!com || com.waste || com.contraband || !com.base) continue;
          var q = E.price(p, cid, t);
          if (!q || q.sell == null) continue;
          var ratio = q.sell / com.base;
          if (!dear || ratio > dear.ratio) dear = { ratio: ratio, name: com.name, port: p.name };
        }
      });
      if (dear && dear.ratio > 1.25) lines.push('Dock talk: ' + dear.port + ' is short of ' + dear.name.toLowerCase() + ' and paying for it.');
    }
    if (!lines.length) lines.push('Nothing on the wire worth the fee. Quiet lanes.');
    return lines;
  }
  function priceLines(G, sys, com, t, where) {
    var E = Eco(), best = null, cheap = null;
    if (!E || !sys) return ['No market feed from ' + where + ' just now.'];
    (sys.ports || []).forEach(function (p) {
      if (!p.market || !p.market.rows || !p.market.rows[com.id]) return;
      var q = E.price(p, com.id, t);
      if (!q) return;
      if (q.sell != null && (!best || q.sell > best.v)) best = { v: q.sell, port: p.name };
      if (q.buy != null && (!cheap || q.buy < cheap.v)) cheap = { v: q.buy, port: p.name };
    });
    if (!best && !cheap) return ['Nobody at ' + where + ' lists ' + com.name.toLowerCase() + '.'];
    var out = [];
    if (best) out.push(com.name + ': ' + best.port + ' is paying ' + cr(best.v) + ' cr a tonne.');
    if (cheap) out.push((best ? 'And ' : com.name + ': ') + cheap.port + ' sells it at ' + cr(cheap.v) + '.');
    else out.push('Nobody there is selling it.');
    return out;
  }

  /* ---- what a market is short of, and what it has too much of ----------
   * (2026-12-23, Astra's "what is in demand there?").
   *
   * RANKED BY SCARCITY, QUOTED IN CREDITS. Astra offered two readings: the
   * scarcest good, or the one priced highest per tonne delivered. Ranked by
   * credits alone the answer is the same handful of dear goods everywhere —
   * AI cores pay most at nearly every port that lists them, short or not —
   * so the list is ranked by what a port pays over the good's usual price
   * (sell / base, the same ratio relayNews' dock talk has used since
   * 2026-12-20), and the dearest-by-the-tonne good is said on a line of its
   * own whenever the scarcity list did not already name it. Both readings,
   * then, and the second never crowds out the first.
   *
   * MEASURED, 104 claimed systems over four seeds (2026-12-23): every one
   * has a good paid at least 1.59x its usual price somewhere (median of the
   * top 1.80x, top decile 2.78x), and the cheapest good sold runs 0.42-0.63x.
   * So "nobody is short of anything" never comes up in a settled system and
   * is not written for one; a system with no market says so.
   *
   * One good, one line: its best port. Three goods, so a relay is worth its
   * fee and still is not the whole board (the spec's anti-goal is a free
   * price feed; a paid one with three lines is a tip, not a terminal). */
  /* A good's name mid-sentence: lower case, but "AI cores" keeps its AI. */
  function lc(name) { return String(name).replace(/\b([A-Z])([a-z])/g, function (m, a, b) { return a.toLowerCase() + b; }); }
  function atWhere(w) { return w === 'here' ? 'here' : 'at ' + w; }
  function an(word) { return (/^[aeiou]/i.test(word) ? 'an ' : 'a ') + word; }
  function overUsual(r) {
    var pc = Math.round(Math.abs(r - 1) * 100);
    return r >= 1 ? pc + '% over the usual' : pc + '% under the usual';
  }
  function scan(G, sys, t, opts) {
    var E = Eco(), per = {}, dear = null;
    opts = opts || {};
    (sys && sys.ports || []).forEach(function (p) {
      if (!p.market || !p.market.rows) return;
      if (opts.portId && p.id !== opts.portId) return;
      for (var cid in p.market.rows) {
        var com = E.BY_ID[cid];
        if (!com || com.waste || !com.base) continue;
        if (!!com.contraband !== !!opts.contraband) continue;
        var q = E.price(p, cid, t);
        if (!q) continue;
        var v = opts.supply ? q.buy : q.sell;
        if (v == null) continue;
        var r = v / com.base, cur = per[cid];
        if (!cur || (opts.supply ? r < cur.ratio : r > cur.ratio)) per[cid] = { com: com, port: p, v: v, ratio: r };
        if (!opts.supply && (!dear || v > dear.v)) dear = { com: com, port: p, v: v, ratio: r };
      }
    });
    var rows = [];
    for (var k in per) rows.push(per[k]);
    rows.sort(function (a, b) { return opts.supply ? a.ratio - b.ratio : b.ratio - a.ratio; });
    return { rows: rows, dear: dear };
  }
  function demandLines(G, sys, t, where, opts) {
    opts = opts || {};
    var E = Eco();
    if (!E || !sys) return ['No market feed from ' + where + ' just now.'];
    var sc = scan(G, sys, t, opts), n = opts.n || 3, out = [];
    /* Only what is paid OVER the usual is "short": a single port, or the
     * back rooms, can have nothing that is (found by review: 'Short of'
     * beside '12% under the usual'). */
    var rows = sc.rows.filter(function (r) { return r.ratio > 1; });
    if (!sc.rows.length) return [opts.contraband ? 'Nobody ' + atWhere(where) + ' is buying under the counter.' : 'No market ' + atWhere(where) + ' lists anything to buy.'];
    if (!rows.length) return ['Nobody ' + atWhere(where) + ' is paying over the usual for anything' + (opts.contraband ? ' under the counter' : '') + ' just now.'];
    sc.rows = rows;
    sc.rows.slice(0, n).forEach(function (r, i) {
      out.push((i ? r.com.name : (opts.contraband ? 'Under the counter, ' : 'Short of ') + lc(r.com.name)) + ': ' + r.port.name +
               ' pays ' + cr(r.v) + ' cr a tonne, ' + overUsual(r.ratio) + '.');
    });
    var listed = sc.rows.slice(0, n).some(function (r) { return sc.dear && r.com.id === sc.dear.com.id; });
    if (sc.dear && !listed && !opts.contraband) out.push('Dearest by the tonne: ' + lc(sc.dear.com.name) + ' at ' + sc.dear.port.name + ', ' + cr(sc.dear.v) + ' cr.');
    return out;
  }
  function supplyLines(G, sys, t, where, opts) {
    opts = opts || {};
    var E = Eco();
    if (!E || !sys) return ['No market feed from ' + where + ' just now.'];
    var sc = scan(G, sys, t, { supply: true, portId: opts.portId }), n = opts.n || 3, out = [];
    if (!sc.rows.length) return ['Nobody ' + atWhere(where) + ' has anything to sell.'];
    sc.rows = sc.rows.filter(function (r) { return r.ratio < 1; });
    if (!sc.rows.length) return ['Nothing ' + atWhere(where) + ' is going under the usual price just now.'];
    sc.rows.slice(0, n).forEach(function (r, i) {
      out.push((i ? r.com.name : 'Going cheap: ' + lc(r.com.name)) + ' at ' + r.port.name + ', ' + cr(r.v) +
               ' cr a tonne, ' + overUsual(r.ratio) + '.');
    });
    return out;
  }
  /* THE LANES (2026-12-23): what a captain would want before the jump —
   * how busy, who keeps the law, and how often raiders are heard of. The
   * raid words come from sys.raidOdds, banded on its measured spread over
   * the same 104 systems: 0 at the bottom quarter, median 0.059, 0.09 at the
   * third quartile, 0.134 at the ninth decile, 0.17 at most. Free on a relay:
   * a public relay that sold you the news of pirates would be a strange one. */
  function raidWords(o) {
    return !(o > 0) ? 'No raids on the wire.'
         : o < 0.06 ? 'Raiders are rare here.'
         : o < 0.10 ? 'A raid now and then, mostly on the outer lanes.'
         : 'Raiders work these lanes. Run with your eyes open.';
  }
  function trafficLines(G, sys, star, opts) {
    opts = opts || {};
    var where = (star && star.name) || 'there';
    if (!sys || !(sys.ports || []).length) return ['Nobody holds ' + where + '. No port, no law, no traffic on the wire.'];
    /* sys.patrols is every contact off the timetable — tugs, tenders,
     * meets, the pirates themselves — so only the law is counted as a
     * patrol: generate.js's own test of lawful (found by review: Mirven's
     * "10 patrols" were 7 police, a tug, a pirate and a bent cop). */
    var out = [], tr = sys.traffic || [], pa = (sys.patrols || []).filter(function (c) {
      return !c.outlaw && c.faction && c.faction !== 'outlaw' && (c.kind === 'police' || c.kind === 'navy' || c.kind === 'capital');
    });
    out.push(tr.length + ' ships on the ' + where + ' runs, ' + pa.length + (pa.length === 1 ? ' patrol' : ' patrols') + ' out.');
    var gov = sys.government && sys.government.name, f = facOf(G, (star && star.factionId) || null);
    /* pirateHeld is true of a Syndicate hold too; heldBy tells them apart,
     * as dialogue.js and aggression.js already do. A Syndicate hold keeps
     * its government and may keep a patrol, so neither is denied. */
    if (sys.pirateHeld && sys.heldBy === 'pirate') out.push('Pirates hold ' + where + '. ' + (pa.length ? 'Do not count on the patrol.' : 'No patrol there will come for you.'));
    else {
      if (sys.pirateHeld) out.push('The Syndicate holds ' + where + '. Its collectors take their cut.');
      if (gov) out.push(gov + (f && f.name ? ', under the ' + f.name : '') + '.');
    }
    out.push(raidWords(sys.raidOdds));
    if (!opts.short) {
      var by = {}, top = null;
      tr.forEach(function (r) { if (r.to) by[r.to] = (by[r.to] || 0) + 1; });
      for (var id in by) if (!top || by[id] > by[top]) top = id;
      var tp = top && sys.byId ? sys.byId[top] : null;
      if (tp) out.push('Busiest berth: ' + tp.name + ', ' + by[top] + ' ships running to it.');
    }
    return out;
  }
  /* A PORT, ASKED ABOUT BY NAME (2026-12-23): what the station is, whose
   * flag, and in words — no numbers, so it stays free — what it makes and
   * what it is short of. The rest of "tell me about Harrow" is still the
   * news filed under its name. */
  function portLines(G, sys, port, t) {
    var E = Eco(), out = [], f = facOf(G, port.faction);
    out.push(port.name + ': ' + (port.typeName ? an(port.typeName.toLowerCase()) : 'a port') +
             (f && f.name ? ', ' + f.name + ' flag' : '') + '.');
    if (!E || !port.market || !port.market.rows) { out.push('No market there.'); return out; }
    var makes = [], sc = scan(G, sys, t, { portId: port.id });
    for (var cid in port.market.rows) {
      var com = E.BY_ID[cid], row = port.market.rows[cid];
      if (com && !com.waste && !com.contraband && row.exporter) makes.push(lc(com.name));
    }
    if (makes.length) out.push('Makes and sells ' + makes.slice(0, 4).join(', ') + (makes.length > 4 ? ', and more' : '') + '.');
    var short = sc.rows.filter(function (r) { return r.ratio > 1.25; }).slice(0, 2).map(function (r) { return lc(r.com.name); });
    if (short.length) out.push('Short of ' + short.join(' and ') + '.');
    return out;
  }

  function contextFor(G, call) {
    var ctx = { kind: call.kind, people: [], places: [] }, book = G.callsigns || {};
    for (var k in book) ctx.people.push({ key: k, name: book[k].name, family: book[k].family });
    var sid = call.star, s = sid && (sid === hereId(G) ? G.sys : call.sys);
    if (s) (s.ports || []).forEach(function (p) { ctx.places.push({ id: p.id, name: p.name }); });
    var known = knownStars(G);
    for (var id in known) { var st = starOf(G, id); if (st) ctx.places.push({ id: 'star:' + st.id, name: st.name, star: true }); }
    return ctx;
  }

  /* =========================================================================
   * MAIL MODE (2026-12-24) — a TEST, off by default
   * =========================================================================
   * Astra's design, 2026-12-24: the FTL radio is an email terminal more than
   * a radio. Even FTL is slow over interstellar distances, so an answer takes
   * from a few seconds to a minute or more, and the replies should not read
   * like an old adventure game's parser.
   *
   * REPLIES says how the far end answers (Options, "FTL radio replies"):
   *   0  as it has been: a live call, answered at once
   *   1  MAIL: what you send crosses to them, is read, and is answered by a
   *      letter that crosses back; the game's own lines
   *   2  the same mail, with radiowriter.js writing the human part of it
   * 1 exists so that the delay can be judged apart from the model.
   *
   * WHAT DOES NOT CHANGE, on purpose: replyTo decides the answer when you
   * send, exactly as a live call does (rule 10), so fees, a captain's dial,
   * an order to a ship and a truce all happen at the same moment and by the
   * same code. Only the telling is late. Every answer is a letter in G.mail,
   * so walking away from the set loses nothing, and a save made with a
   * letter on its way delivers it.
   *
   * THE DELAY. Seconds, not the hour a hop the com-sats and registration
   * letters take: this is the test's reading of a few seconds to a minute
   * or more. Measured on kawartha (2026-12-24): stars are 3.9 to 141 ly
   * apart, median 62, and the nearest settled neighbours 5 to 8. At a
   * quarter of a second a light year each way that is about 3 s of crossing
   * to a neighbour, 31 s to a middling star and 70 s right across, and
   * somebody has to read it and type.
   * Under your own star there is no distance to cross. Astra's rule, the
   * same day: inside your own system even the basic radio is near instant.
   * NEAR_S there and back, reading it included.
   * All of it is shipLag's rule (NEAR_S, LINK_S, LY_S, above, and the
   * speed of the set you send on), so a letter to anybody and an order to
   * your own ship take the same time. */
  var REPLIES = 0;
  var WAY_S = 1;                         // of LINK_S, the set's own share, each way; the desk has the rest
  var NOWHERE_LY = 40;                   // "no fixed address"
  var DESK_MIN = 2, DESK_CHAR = 0.05, DESK_JITTER = 4, DESK_RELAY = 1;
  /* A letter whose time has come but whose writer has not finished is held
   * this long, in REAL seconds, and then goes in the game's own words. */
  var HOLD_S = 45;
  var PENDING = {};                      // letter id -> { due: real second it was wanted }; never saved
  function Wr() { return global.RadioWriter; }
  function setReplies(n) {
    REPLIES = n === 1 || n === 2 ? n : 0;
    var W = Wr();
    if (W && W.load) { if (REPLIES === 2) W.load(); else W.unload(); }
    GEN++;
    return REPLIES;
  }
  function near(G, star) {
    var here = starOf(G, hereId(G));
    return !!(here && star && here.id === star.id);
  }
  function oneWay(G, star) {
    if (near(G, star)) return NEAR_S / 4;
    return (WAY_S + LY_S * (star ? ly(starOf(G, hereId(G)), star) : NOWHERE_LY)) / setOf(G.ship).speed;
  }
  /* How long they have it: `text` is the line they are answering, null for
   * one of ordinary length. Your own crews are at the set and a relay is a
   * machine; anybody else reads it and types, so it varies a little. */
  function deskOf(G, star, kind, text, jit) {
    if (near(G, star)) return NEAR_S / 2;
    var d = kind === 'relay' ? DESK_RELAY : kind === 'ship' || text == null ? LINK_S - 2 * WAY_S
          : DESK_MIN + DESK_CHAR * text.length + (jit ? jit.range(0, DESK_JITTER) : 0);
    return d / setOf(G.ship).speed;
  }
  /* There and back, for saying how long an answer takes. */
  function tripOf(G, star, kind) { return 2 * oneWay(G, star) + deskOf(G, star, kind, null); }
  function threadOf(call) { return call.kind + ':' + (call.key || call.id || call.fac || call.star || 'none'); }
  function mailRoute(call) {
    return call.kind === 'captain' ? { kind: 'captain', key: call.key } : call.kind === 'ship' ? { kind: 'ship', id: call.id }
         : call.kind === 'power' ? { kind: 'power', fac: call.fac } : call.kind === 'relay' ? { kind: 'relay', star: call.star } : { kind: call.kind };
  }
  /* Put an answer on its way. o: { text, lines, read, end, subject }. */
  function dispatch(G, call, o) {
    var s = state(G), t = G.t || 0, seq = ++s.seq, th = threadOf(call), id = 'mail|' + th + '|' + seq;
    var to = call.kind === 'syndicate' ? null : starOf(G, call.star), way = oneWay(G, to);
    var jit = draw(G, 'desk|' + th + '|' + seq);
    var desk = deskOf(G, to, call.kind, o.text || '', jit);
    var due = t + way + desk + way;
    /* Two letters to one desk are answered in the order they were sent. */
    s.outbox.forEach(function (e) { if (e.thread === th && e.due + 1 > due) due = e.due + 1; });
    var letter = { id: id, t: due, from: call.name, place: String(call.where || '').replace(/^at /, ''),
                   subject: o.subject || 'Re: ' + (o.text.length > 44 ? o.text.slice(0, 42).replace(/\s+\S*$/, '') + '…' : o.text),
                   body: (o.text ? ['You wrote: "' + o.text + '"'] : []).concat(o.lines), kind: 'reply',
                   replyTo: mailRoute(call), data: { thread: th, ask: o.text || null } };
    var e = { due: due, letter: letter, read: o.read || null, thread: th, t0: t, out: way, back: way, end: !!o.end };
    s.outbox.push(e);
    startWriting(G, e, writingFor(G, call, o.read, o.text, o.lines, id), o.lines);
    return e;
  }
  /* WHAT THE WRITER IS ASKED FOR, or null for nothing. Talk the game has no
   * line for is answered by the writer; under a letter of facts it may add a
   * sentence; and anything that settles, refuses, orders or closes is the
   * game's alone. A relay is a machine and the Syndicate does not chat. */
  var TALK = { unknown: 1, greet: 1, thank: 1 };
  var ASIDE = { news: 1, war: 1, place: 1, person: 1, price: 1, demand: 1, supply: 1, traffic: 1, where: 1, work: 1, 'order.report': 1 };
  function writingFor(G, call, rd, text, lines, id) {
    var W = Wr();
    if (REPLIES !== 2 || !W || !W.coming() || !rd || !text) return null;
    var talk = !!TALK[rd.intent], info = { id: (G.seed || '') + '|' + id, heard: text, facts: !talk }, key = threadOf(call);
    if (!talk && !ASIDE[rd.intent]) return null;
    if (call.kind === 'ship' && talk && tellsHer(text)) return null;
    if (call.kind === 'captain') {
      var e = (G.callsigns || {})[call.key];
      if (!e) return null;
      var band = regard(G, e).band;
      if (!talk && (band === 'furious' || band === 'angry' || band === 'cold')) return null;
      info.who = e.name + ', a ' + (e.temper || 'gruff') + ' ' + (e.role === 'police' ? 'patrol captain' : e.role === 'navy' ? 'navy captain' : e.role === 'pirate' ? 'pirate captain' : 'freighter captain');
      info.to = W.FEEL[band] || W.FEEL.neutral;
    } else if (call.kind === 'power') {
      if (!talk) return null;
      var f = facOf(G, call.fac);
      info.who = 'a clerk at the ' + ((f && f.name) || 'government') + ' office'; info.to = 'a member of the public'; key = null;
    } else if (call.kind === 'ship') {
      var F = Flt(), rec = F && F.byId(G, call.id), p = rec && F.pilotOf ? F.pilotOf(rec) : null;
      if (!p) return null;
      info.who = p.name + ', the pilot of a ship your boss owns'; info.to = 'your boss';
    } else return null;
    /* The thing that is true of them, under facts always, and in talk only
     * when they are being asked about themselves: a captain who answers bad
     * news with their tomatoes is worse than one with no tomatoes. */
    if (key && (!talk || (/\byou\b/i.test(text) && W.seedOf(info.id) % 2 === 0))) info.about = W.aboutOf(G.seed, key);
    info.names = [call.name, call.where, youAre(G)].concat(lines || []).join(' ');
    return info;
  }
  function startWriting(G, e, info, lines) {
    if (!info) return;
    var id = e.letter.id, s = state(G), talk = !info.facts;
    PENDING[id] = { due: null };
    function wanted() { return G.ftl === s && s.outbox.indexOf(e) >= 0; }
    Wr().write(info, wanted).then(function (text) {
      delete PENDING[id];
      if (!text || !wanted()) return;
      var head = e.letter.body.slice(0, e.letter.body.length - lines.length);
      e.letter.body = head.concat(talk ? [text] : lines.concat([text]));
      if (e.letter.data) e.letter.data.written = true;
    }, function () { delete PENDING[id]; });
  }
  /* Is this one still being written, and is there time left to wait? */
  function held(e, hooks) {
    var p = PENDING[e.letter.id];
    if (!p) return false;
    var now = nowReal(hooks);
    if (p.due == null) p.due = now;
    if (now - p.due < HOLD_S) return true;
    delete PENDING[e.letter.id];
    return false;
  }
  /* A letter lands: in the inbox always, and on the open thread if you are
   * sitting at it, where it is read as it arrives. */
  function land(G, e) {
    var r = post(G, e.letter), R = G.radio, call = R && R.mode === 'call' ? R.call : null;
    if (r.ok && e.thread && call && call.thread === e.thread) {
      r.letter.read = true;
      r.letter.body.slice(r.letter.data && r.letter.data.ask ? 1 : 0).forEach(function (l) { them(call, l); });
      if (e.end) { call.over = true; setSays(call, 'They have closed the thread.'); }
    }
    return r.ok;
  }
  /* The thread as it stands when you open it: the last few letters each way. */
  function pastOf(G, th, n) {
    var out = [], m = (G.mail || []).filter(function (L) { return L.data && L.data.thread === th && !L.deleted; }).slice(-n);
    m.forEach(function (L) {
      out.push({ who: 'set', text: age(L.t, G.t || 0) });
      if (L.data.ask) out.push({ who: 'you', text: L.data.ask });
      L.body.slice(L.data.ask ? 1 : 0).forEach(function (l) { out.push({ who: 'them', text: l }); });
      L.read = true;
    });
    ((G.ftl && G.ftl.orders) || []).forEach(function (o) { if (threadOf({ kind: 'ship', id: o.ship }) === th) out.push({ who: 'you', text: o.text }); });
    ((G.ftl && G.ftl.outbox) || []).forEach(function (e) { if (e.thread === th && e.letter.data.ask) out.push({ who: 'you', text: e.letter.data.ask }); });
    return out;
  }
  function makeThread(G, call) {
    var th = call.thread = threadOf(call), st = call.kind === 'syndicate' ? null : starOf(G, call.star);
    var d = st ? ly(starOf(G, hereId(G)), st) : null, opening = [], sets = [];
    call.lines.forEach(function (l) { if (l.who === 'them') opening.push(l.text); else sets.push(l); });
    var trip = tripOf(G, st, call.kind);
    var writes = REPLIES === 2 && Wr() && Wr().coming() && call.kind !== 'relay' && call.kind !== 'syndicate';
    call.lines = pastOf(G, th, 3).concat(sets);
    setSays(call, (d == null ? 'No fixed address.' : d < 0.05 ? 'In this system.' : st.name + ' is ' + d.toFixed(1) + ' light years off.') +
            ' An answer takes about ' + span(trip) + (writes && near(G, st) ? ', once it is written.' : '.'));
    /* A relay's bulletin is what the fee bought, so it is sent for at once.
     * Everybody else waits to be written to. */
    if (call.kind === 'relay') dispatch(G, call, { lines: opening, subject: 'Bulletin' });
    if (writes) call.hints = ['anything you like'].concat(call.hints || []);
  }
  /* What is under way on this thread, as lines a monospace screen can draw:
   * an arrow crossing from YOU to them, and back. */
  function transitOf(G, call) {
    var t = G.t || 0, W = 24, to = String(call.where || call.name).replace(/^at /, '');
    if (call.kind === 'relay') to = call.name;
    function track(f, ch) { var i = clamp(Math.round(f * (W - 1)), 0, W - 1); return new Array(i + 1).join('·') + ch + new Array(W - i).join('·'); }
    /* An order on its way to her is not in the outbox yet: only her answer is. */
    var wire = ((G.ftl && G.ftl.orders) || []).filter(function (o) { return call.kind === 'ship' && o.ship === call.id; })
      .map(function (o) { return { t0: o.sent, out: o.at - o.sent, back: o.due - o.at, due: o.due, thread: call.thread }; });
    return wire.concat((G.ftl && G.ftl.outbox) || []).filter(function (e) { return e.thread && e.thread === call.thread; }).map(function (e) {
      var a = t - e.t0, home = e.due - t;
      if (a < e.out) return { leg: 'out', text: 'YOU ' + track(a / e.out, '▶') + ' ' + to + '   on its way' };
      if (home > e.back) return { leg: 'desk', text: 'YOU ' + track(1, '▪') + ' ' + to + '   being read' };
      if (home > 0) return { leg: 'back', text: 'YOU ' + track(home / e.back, '◀') + ' ' + to + '   answer on its way' };
      /* Next door the crossing is over before the writing is. */
      if (near(G, starOf(G, call.star))) return { leg: 'held', text: 'YOU ' + track(1, '▪') + ' ' + to + '   writing back' };
      return { leg: 'held', text: 'YOU ' + track(0, '◀') + ' ' + to + '   coming in' };
    });
  }

  function openCall(G, spec) {
    var t = G.t || 0, call = null, R = G.radio;
    if (!R) return { ok: false, why: 'The set is off' };
    if (spec.kind === 'relay') {
      var st = starOf(G, spec.star), why = relayRefusal(G, st);
      if (why) return { ok: false, why: why };
      var fee = relayFee(G, st);
      charge(G, fee);
      call = { kind: 'relay', star: st.id, name: st.name + ' relay', where: st.name, lines: [], fee: fee };
      call.sys = sysAt(G, st.id);
      setSays(call, 'Carrier up. ' + fee + ' cr.  Each price asked is ' + PRICE_FEE + ' cr more.');
      var np = call.sys ? (call.sys.ports || []).length : 0;
      them(call, st.name + ' relay' + (np ? ', ' + np + ' ports on the net' : '') + '. Go ahead.');
      relayNews(G, st, call.sys, t).slice(0, 3).forEach(function (l) { them(call, l); });
      call.hints = ['what news', 'what is in demand', 'what is cheap', 'price of fusion cells', 'is it safe', 'goodbye'];
    } else if (spec.kind === 'ship') {
      var F = Flt(), rec = F ? F.byId(G, spec.id) : null;
      if (!rec) return { ok: false, why: 'No such ship on your book' };
      if (!(rec.crew || []).length) return { ok: false, why: 'nobody aboard to answer the set' };
      if (unplaced(G, rec)) return { ok: false, why: UNPLACED };
      call = { kind: 'ship', id: rec.id, star: rec.star || hereId(G), name: '"' + rec.name + '"',
               where: shipWhere(G, rec), lines: [] };
      call.sys = sysAt(G, call.star);
      them(call, F.report(G, rec, t));
      var st2 = starOf(G, call.star);
      if (st2 && st2.id !== hereId(G)) {
        var seen = newsOf(G, st2.id, t, 'news');
        if (seen.length) them(call, 'From here: ' + seen[0]);
      }
      call.hints = ['report', 'come to me', 'make for <port>', 'stand down', 'what news', 'goodbye'];
      if (call.star !== hereId(G)) {
        setSays(call, 'She is at another star: an order takes ' + span(shipLag(G, starOf(G, call.star)) / 2) + ' to reach her on ' + setOf(G.ship).words + '.');
      }
    } else if (spec.kind === 'captain') {
      var e = (G.callsigns || {})[spec.key];
      if (!e) return { ok: false, why: 'No such call sign on file' };
      var rg = regard(G, e), rv = rivalOf(G), isRival = !!(rv && rv.key === e.key);
      if (!isRival && (rg.band === 'furious' || rg.band === 'angry')) return { ok: false, why: grievance(e, rg) };
      call = { kind: 'captain', key: e.key, star: e.star, name: styled(e), where: 'at ' + (e.starName || 'home'),
               lines: [], rival: isRival };
      them(call, captainOpener(G, e, rg, t));
      call.hints = isRival ? ['I am sorry', 'what do I owe you', 'truce', 'goodbye'] : ['what news', 'where are you', 'any work', 'goodbye'];
    } else if (spec.kind === 'power') {
      var f = facOf(G, spec.fac);
      if (!f) return { ok: false, why: 'No such office' };
      var pw = powerRefusal(G, f);
      if (pw) return { ok: false, why: pw };
      var cap = starOf(G, f.capitalId);
      call = { kind: 'power', fac: f.id, star: f.capitalId, name: f.name + ' office', where: 'at ' + ((cap && cap.name) || 'its capital'), lines: [] };
      them(call, 'Office of the ' + f.name + (cap ? ', ' + cap.name : '') + '. ' + powerGreeting(G, f));
      call.hints = ['how do I stand', 'any work', 'what news', 'goodbye'];
    } else if (spec.kind === 'syndicate') {
      var sw = syndicateRefusal(G);
      if (sw) return { ok: false, why: sw };
      var sf = facOf(G, 'outlaw');
      call = { kind: 'syndicate', name: (sf && sf.name) || 'The Syndicate', where: 'no fixed address', lines: [] };
      var H = Hun(), g = H && H.grudge ? H.grudge(G) : 0;
      them(call, g > 0 ? 'You. Somebody upstairs has your name on a slate. Talk.'
                       : pick(G, ['Go ahead. Keep it short and keep names out of it.', 'You have the right number. What is it.'], 'syn|' + Math.floor(t / DAY)));
      call.hints = ['any work', 'who is looking for me', 'what do I owe', 'goodbye'];
    } else return { ok: false, why: 'Nothing to open' };
    call.input = ''; call.draft = null; call.t0 = t;
    if (REPLIES) makeThread(G, call);
    R.mode = 'call'; R.call = call;
    return { ok: true };
  }
  function hangUp(G) {
    var R = G.radio;
    if (!R) return;
    R.call = null; R.mode = 'list'; R._c = null;
  }

  /* ---- what they say ------------------------------------------------------ */
  function captainOpener(G, e, rg, t) {
    var C = Cap();
    var set = (C && C.OPENERS && C.OPENERS[rg.band]) || { any: ['{me} here. Go ahead.'] };
    var pool = (set[e.temper] || []).concat(set.any || []);
    var line = pick(G, pool, 'open|' + e.key + '|' + Math.floor(t / DAY) + '|' + rg.band) || '{me} here.';
    var why = null;
    if (rg.band !== 'neutral' && C && C.REASONS) {
      if (rg.m && rg.m.seen > 0 && rg.m.tag) why = C.REASONS.tag[rg.m.tag];
      else if (rg.reason) why = C.REASONS[rg.reason.kind] || null;
    }
    return fillR(G, e, line) + (why ? ' ' + why : '');
  }
  function good(band) { return band === 'warm' || band === 'glad' || band === 'grateful'; }
  var CAP_SAY = {
    newsCold: ['Ask the relay. It is paid to talk to you.', 'Nothing I would spend breath on.'],
    newsQuiet: ['Quiet on the {star} lanes. The same faces on the same runs.',
                'Nothing you would not hear on the dock at {home}.'],
    where: ['On the run out of {home}, {star}. Where else would I be.',
            'Alongside at {home} most days. You know where to find the {ship}.'],
    workGood: ['Nothing I can hand you over a radio. Come alongside at {home} and ask me properly.',
               'There is always something moving out of {home}. Hail me when you are in {star}.'],
    workCold: ['Not for you.', 'I do not hire voices off the set.'],
    thank: ['Noted.', 'Fair winds, {you}.', 'Any time.'],
    greet: ['Still here. Go ahead.', 'Reading you.'],
    bye: ['{me} out.', 'Fair winds.', 'Out.'],
    unknown: ['Say again? I did not follow that.', 'You have lost me, {you}. Say it plainer.',
              'I did not catch your meaning. Try it another way.'],
    threatBad: ['Logged, with the time and your call sign. Come and try.',
                'I have heard it before from better ships than yours.'],
    priceCold: ['The relay charges less than I would. Ask it.', 'I keep my prices for people I know better than I know you.'],
    standing: { furious: 'You know exactly how we stand.', angry: 'Badly. You know why.', cold: 'I do not think much of you, and I have not decided more than that.',
                neutral: 'We have no quarrel and no history. That is all.', warm: 'Well enough. You have been straight with me.',
                glad: 'You are all right by me, {you}.', grateful: 'I owe you. That does not go away.' }
  };
  function capLine(G, e, key, t, n) { return fillR(G, e, pick(G, CAP_SAY[key], 'say|' + e.key + '|' + key + '|' + Math.floor(t / DAY) + '|' + n)).replace(/\{home\}/g, e.home || 'home'); }

  /* The answer a captain gives, for a live call or (medium 'letter') for
   * the reply that comes back by mail. Deterministic: who they are, what
   * they think of you, what you said. */
  function captainReply(G, e, rd, t, medium, n) {
    var rg = regard(G, e), m = rg.m, lines = [], end = false;
    var rv = rivalOf(G), isRival = !!(rv && rv.key === e.key), s = state(G);
    var price = amendsPrice(G, e);
    switch (rd.intent) {
    case 'greet': lines.push(capLine(G, e, 'greet', t, n)); break;
    case 'news': case 'war': case 'place': case 'person':
      if (!good(rg.band) && rg.band !== 'neutral') { lines.push(capLine(G, e, 'newsCold', t, n)); break; }
      var topic = rd.intent === 'war' ? 'war' : rd.intent === 'place' ? rd.slots.place.name
                : rd.intent === 'person' ? rd.slots.person.name : 'news';
      var heard = newsOf(G, e.star, t, topic);
      if (rd.intent === 'person') {
        var o = rd.slots.person && (G.callsigns || {})[rd.slots.person.key];
        if (o && o.key === e.friend) heard.unshift(styled(o) + ' is a friend of mine. Mind how you speak of them.');
        else if (o && o.key === e.rival) heard.unshift(styled(o) + ' and I do not drink together. Why do you ask?');
        else if (o && o.star === e.star) heard.unshift('I know the ' + (o.ship || 'ship') + '. Works out of ' + (o.home || e.starName) + '.');
        else if (!heard.length) heard.push('Not a name I know.');
      }
      lines.push(heard.length ? heard[0] : capLine(G, e, 'newsQuiet', t, n));
      break;
    case 'price':
      /* A FRIEND'S price is free and it is ONE port's: theirs. Glad or
       * better — three fair dealings, or a rescue — not merely warm, or
       * one trade with each captain on a lane would be a free price feed
       * typed a line at a time (the spec's anti-goal). */
      if (rg.band !== 'glad' && rg.band !== 'grateful') { lines.push(capLine(G, e, 'priceCold', t, n)); break; }
      if (!rd.slots.commodity) { lines.push('The price of what?'); break; }
      var fs = sysAt(G, e.star), hp = fs && e.homeId && fs.byId ? fs.byId[e.homeId] : null, E = Eco();
      var q = hp && hp.market && hp.market.rows && hp.market.rows[rd.slots.commodity.id] && E ? E.price(hp, rd.slots.commodity.id, t) : null;
      if (!q) lines.push('Nobody at ' + (e.home || 'my port') + ' lists ' + rd.slots.commodity.name.toLowerCase() + '.');
      else lines.push('At ' + hp.name + ' this morning: they pay ' + cr(q.sell) + ' a tonne' + (q.buy != null ? ', and sell at ' + cr(q.buy) : ', and have none to sell') + '. For you, no charge.');
      break;
    case 'demand': case 'supply':
      /* The same bar as a price, for the same reason: glad or better tells
       * you the numbers at THEIR port; warm gets the good's name and no
       * number, which is dock talk and not a feed; colder gets the relay. */
      var ds = sysAt(G, e.star), dp = ds && e.homeId && ds.byId ? ds.byId[e.homeId] : null;
      if (!good(rg.band)) { lines.push(capLine(G, e, 'priceCold', t, n)); break; }
      if (!dp) { lines.push('I have no port of my own to read you. Ask the relay.'); break; }
      if (rd.slots.place && !rd.slots.place.star && rd.slots.place.id !== dp.id) {
        lines.push('I know the board at ' + dp.name + ', not at ' + rd.slots.place.name + '. Ask the relay.'); break;
      }
      var dl = (rd.intent === 'demand' ? demandLines : supplyLines)(G, ds, t, dp.name, { portId: dp.id, n: 2 });
      if (rg.band === 'glad' || rg.band === 'grateful') { lines = lines.concat(dl); lines.push('For you, no charge.'); break; }
      var top = scan(G, ds, t, { portId: dp.id, supply: rd.intent === 'supply' }).rows[0];
      if (top && (rd.intent === 'supply' ? top.ratio >= 1 : top.ratio <= 1)) top = null;
      lines.push(!top ? 'Nothing worth the run at ' + dp.name + ' just now.'
               : rd.intent === 'demand' ? dp.name + ' is crying out for ' + lc(top.com.name) + '. I will not put a number on it over the air.'
               : dp.name + ' has ' + lc(top.com.name) + ' going cheap. Ask the board what cheap means.');
      break;
    case 'traffic':
      if (!good(rg.band) && rg.band !== 'neutral') { lines.push(capLine(G, e, 'newsCold', t, n)); break; }
      lines = lines.concat(trafficLines(G, sysAt(G, e.star), starOf(G, e.star), { short: true }));
      break;
    case 'where': lines.push(capLine(G, e, 'where', t, n)); break;
    case 'work': lines.push(capLine(G, e, good(rg.band) ? 'workGood' : 'workCold', t, n)); break;
    case 'standing':
      lines.push(fillR(G, e, CAP_SAY.standing[rg.band] || CAP_SAY.standing.neutral));
      if (price) lines.push('It would take ' + cr(price) + ' cr to make it right. I am not asking; I am telling you the number.');
      break;
    case 'apologise':
      if (!m || (m.feeling || 0) >= 0) lines.push('For what? We are square, {you}.'.replace('{you}', youAre(G)));
      else if (price) lines.push('Words. It cost me more than words. ' + cr(price) + ' cr would be a start.');
      else lines.push('I heard you. We will see whether you mean it.');
      break;
    case 'settle':
      if (!price) { lines.push('You owe me nothing I would take money for.'); break; }
      if (medium === 'letter') { lines.push('If you mean to pay, call me and say so. ' + cr(price) + ' cr.'); break; }
      if (credits(G) < price) { lines.push(cr(price) + ' cr, and you have ' + cr(credits(G)) + '. Call back when you can cover it.'); break; }
      charge(G, price);
      m.feeling = AMENDS_TO;
      if (global.Journal && global.Journal.add) global.Journal.add(G, 'law', 'Made it right with ' + styled(e) + ' for ' + cr(price) + ' cr');
      lines.push('Received. ' + cr(price) + ' cr. I will not pretend to like you, but I am done counting.');
      if (isRival) { tendRival(G, t); lines.push('Lose my call sign, {you}. I will lose yours.'.replace('{you}', youAre(G))); }
      bump(G);
      break;
    case 'truce':
      if (!isRival) { lines.push(m && (m.feeling || 0) < 0 ? 'A truce is for people who are fighting. I am just not speaking to you.' : 'We have no quarrel to call off.'); break; }
      if (medium === 'letter') { lines.push('Say it to my face, on a live channel.'); break; }
      var se = sharedEnemy(G, e);
      if (se) {
        s.truce = { key: e.key, until: t + TRUCE_S };
        lines.push('Until ' + se.who + ' is off both our backs, then. ' + Math.round(TRUCE_S / DAY) + ' days. I will not call and I will not be looking for you.');
        bump(G);
      } else lines.push('A truce against whom? Nobody is after both of us. Pay what it cost me, or stay away.');
      break;
    case 'threaten':
      /* They heard it themselves, from your own set. One step colder —
       * Captains.record wants a system and a contact and this has neither,
       * so the dial is moved here, clamped by the captains' own limit. */
      if (m) m.feeling = clamp((m.feeling || 0) - 1, -((Cap() && Cap().DIAL) || 10), (Cap() && Cap().DIAL) || 10);
      lines.push(capLine(G, e, 'threatBad', t, n));
      end = true; bump(G);
      break;
    case 'thank': lines.push(capLine(G, e, 'thank', t, n)); break;
    case 'bye': lines.push(capLine(G, e, 'bye', t, n)); end = true; break;
    default: lines.push(capLine(G, e, 'unknown', t, n));
    }
    return { lines: written({ kind: 'captain', speaker: speakerOf(e), intent: rd.intent, slots: rd.slots, band: rg.band }, lines), end: end };
  }

  function elsewhere(rd, st) { return !!(rd.slots.place && rd.slots.place.star && st && rd.slots.place.id !== 'star:' + st.id); }
  function relayReply(G, call, rd, t) {
    var st = starOf(G, call.star), lines = [], end = false;
    switch (rd.intent) {
    case 'greet': lines.push(st.name + ' relay. Still here.'); break;
    case 'news': lines = relayNews(G, st, call.sys, t); break;
    case 'war':
      lines = newsOf(G, st.id, t, 'war');
      if (!lines.length) lines.push('No fighting reported at ' + st.name + '.');
      break;
    case 'place': case 'person':
      lines = newsOf(G, st.id, t, rd.intent === 'place' ? rd.slots.place.name : rd.slots.person.name);
      var pp = rd.intent === 'place' && !rd.slots.place.star && call.sys && call.sys.byId ? call.sys.byId[rd.slots.place.id] : null;
      if (pp) lines = portLines(G, call.sys, pp, t).concat(lines);
      if (!lines.length) lines.push('The relay carries traffic, not gossip. Nothing on the wire under that name.');
      break;
    case 'demand': case 'supply':
      /* A relay reads its own system's net. A star named that is not this
       * one is refused BEFORE the fee, with the relay to call instead
       * (found by review: it used to read its own board, charge, and let
       * the player take the answer for the other system's). */
      if (elsewhere(rd, st)) { lines.push('This relay reads the ' + st.name + ' net. Raise the ' + rd.slots.place.name + ' relay for that.'); break; }
      if (G.ship && credits(G) < PRICE_FEE) { lines.push('A market read is ' + PRICE_FEE + ' cr and you have ' + cr(credits(G)) + '.'); break; }
      charge(G, PRICE_FEE);
      var at = rd.slots.place && !rd.slots.place.star ? rd.slots.place : null;
      lines = (rd.intent === 'demand' ? demandLines : supplyLines)(G, call.sys, t, at ? at.name : st.name, { portId: at && at.id });
      lines.push('(' + PRICE_FEE + ' cr)');
      break;
    case 'traffic':
      if (elsewhere(rd, st)) { lines.push('This relay carries ' + st.name + '. Raise the ' + rd.slots.place.name + ' relay for its lanes.'); break; }
      lines = trafficLines(G, call.sys, st);
      break;
    case 'price':
      if (!rd.slots.commodity) { lines.push('The price of what? Name the good.'); break; }
      if (G.ship && credits(G) < PRICE_FEE) { lines.push('A quote is ' + PRICE_FEE + ' cr and you have ' + cr(credits(G)) + '.'); break; }
      charge(G, PRICE_FEE);
      lines = priceLines(G, call.sys, rd.slots.commodity, t, st.name);
      lines.push('(' + PRICE_FEE + ' cr)');
      break;
    case 'where': lines.push('This is the public relay at ' + st.name + '.'); break;
    case 'work':
      var np = call.sys ? (call.sys.ports || []).filter(function (p) { return !!p.market; }).length : 0;
      lines.push('Contracts are read at the dock, not sold over the relay.' + (np ? ' ' + np + ' ports here post a board.' : ''));
      break;
    case 'standing':
      var C = Cmb(), wanted = C && C.wantedHere && st.factionId && C.wantedHere(G, st.factionId);
      lines.push(wanted ? 'There is a warrant with your registration on it here.' : 'Nothing posted against your registration at ' + st.name + '.');
      break;
    case 'thank': lines.push('Relay acknowledges.'); break;
    case 'bye': lines.push('Carrier down.'); end = true; break;
    case 'unknown': lines.push('Relay did not follow. Ask for news, the price of a good, what is in demand, what is cheap, the lanes, or the war.'); break;
    default: lines.push('The relay cannot help with that.');
    }
    return { lines: lines, end: end };
  }

  /* Her lines one to a line, quoted, her name on the first: three market
   * sentences in one quote ran past 230 characters (found by review). */
  function inVoice(who, ls) { return ls.map(function (l, i) { return (i ? '"' : who + ': "') + l + '"'; }); }
  function shipReply(G, call, rd, t) {
    var F = Flt(), rec = F ? F.byId(G, call.id) : null, lines = [], end = false;
    if (!rec) return { lines: ['No carrier. She is not on your book any more.'], end: true };
    var p = F.pilotOf ? F.pilotOf(rec) : null, who = p ? p.name : 'The deck';
    /* AN ORDER TAKES AS LONG TO REACH HER AS ANY OTHER MESSAGE (Astra,
     * 2026-12-24; see LINK_S). Under your own star that is nothing. At
     * another star the line goes out as a mailed order does and lands when
     * it lands; her answer comes back on this call if it is still open and
     * as a letter if not. `landed` is landOrder calling back in with it. */
    if (!call.landed && MOVES[rd.intent] && call.star && call.star !== hereId(G)) {
      var sent = mailOrder(G, rec, rd, call.said || rd.readAs, t, { call: true });
      return sent.ok ? { sent: true, lines: [], set: ['Sent. She has it in ' + span(sent.at - t) + ', and her answer is back in ' + span(sent.due - t) + '.'], end: false }
                     : { sent: true, lines: [], set: ['Not sent: ' + sent.why + '.'], end: false };
    }
    switch (rd.intent) {
    case 'order.report': case 'greet': case 'where': lines.push(F.report(G, rec, t)); break;
    case 'order.goto':
      if (!rd.slots.place || rd.slots.place.star) { lines.push(who + ': "Make for where? Name a port in this system."'); break; }
      /* THE ORDERS THE FLEET ALREADY TAKES, SENT FROM ANYWHERE (the spec).
       * Fleet.order with `remote` set skips only the "she is at another
       * star" refusal; every other refusal is the fleet's own, in its own
       * words. */
      var r = F.order(G, rec, call.sys, rd.slots.place.id, t, true);
      if (!r.ok) lines.push(who + ': "Cannot do it: ' + r.why + '."');
      else lines.push(who + ': "Making for ' + rd.slots.place.name + '. Alongside in ' + F.fmtEta(r.arriveAt - t) + '."');
      bump(G);
      break;
    case 'order.come':
      /* WHERE YOU WERE WHEN YOU SAID IT: a mailed order carries it. */
      var rc = F.come(G, rec, call.sys, rd.meet || F.meetHere(G), t);
      if (!rc.ok) lines.push(who + ': "Cannot do it: ' + rc.why + '."');
      else {
        var jp = rc.plan && rc.plan.jump;
        lines.push(who + ': "Coming to you' + (jp ? ', ' + jp.ly.toFixed(1) + ' ly to ' + jp.toName : '') + '. ' +
                   (rc.order.meet ? 'On station ' + rc.order.meet.name : 'Alongside at ' + rc.order.toName) + ' in ' + F.fmtEta(rc.arriveAt - t) +
                   (jp ? ', with ' + rc.plan.fuelLeft.toFixed(1) + ' t of hydrogen left' : '') + '."');
      }
      bump(G);
      break;
    case 'order.recall':
      if (rec.order && rec.order.kind === 'come') {
        /* Off station, home is the nearest clamp. */
        var near = F.onStation(rec) ? rec.order.meet.near : null, nearName = near && rec.order.meet.nearName;
        var rh = near ? F.order(G, rec, call.sys, near, t, true)
                      : { ok: false, why: F.onStation(rec) ? 'there is no port here to put in at' : 'we are on our way to you, ' + F.fmtEta(F.eta(rec, t)) + ' out' };
        lines.push(who + (rh.ok ? ': "Standing down. Alongside at ' + nearName + ' in ' + F.fmtEta(rh.arriveAt - t) + '."' : ': "Cannot do it: ' + rh.why + '."'));
        bump(G);
        break;
      }
      /* A SHIP TRADING ON YOUR ACCOUNT answers in her own two sentences
       * (2026-12-28, fleettrade.js). Every success used to get the miner's
       * line, which for a trading ship idle at a clamp read "after this
       * run. Home in 1 min" when the order had ended on the spot, and for
       * one on a leg called the port she sells at "home". Whether she was
       * trading is noted before the recall, which takes the order off an
       * idle ship. A working ship's answer is unchanged.
       *
       * Her "alongside in" is FleetTrade.span (2026-12-29), the formatter
       * her row uses, so the answer and the row state one arrival one
       * way; through the fleet's fmtEta it read "108 h" where her row
       * read "4.5 d" (found by a look at the running game). */
      var wasM = !!rec.merchant;
      var rr = F.recall(G, rec, t);
      if (!rr.ok) lines.push(who + ': "Cannot do it: ' + rr.why + '."');
      else if (wasM) {
        lines.push(who + (rr.at <= t ? ': "Standing down. The stake is back with you."'
                                     : ': "Standing down after this run. Alongside in ' + global.FleetTrade.span(rr.at - t) + '."'));
      }
      else lines.push(who + ': "Standing down after this run. Home in ' + F.fmtEta(Math.max(0, rr.at - t)) + '."');
      break;
    case 'order.hold':
      /* HOLD ENDS FOLLOW ME (2026-12-25). Every order refused to a ship on
       * your wing says "tell her to hold first", and by radio that did
       * nothing: she answered "Holding at <her last port>" and went on
       * following. Wing.hold is the one hold there is (wing.js); and a
       * ship in orbit says where she is, which is not her last port. */
      var Wh = global.Wing;
      if (rec.follow && Wh && Wh.hold) {
        var hh = Wh.hold(G, rec, call.sys, t);
        lines.push(who + (hh.ok ? ': "Holding, ' + hh.at + '."' : ': "Cannot do it: ' + hh.why + '."'));
        if (hh.ok) bump(G);
        break;
      }
      if (rec.orbit && !rec.order) { lines.push(who + ': "Holding, ' + (rec.orbit.off ? 'lying off ' : 'in orbit about ') + rec.orbit.name + '."'); break; }
      lines.push(F.onStation && F.onStation(rec) ? who + ': "Holding station ' + rec.order.meet.name + '."'
               : rec.order ? who + ': "We are under way for ' + rec.order.toName + '; I will hold her there."'
                           : who + ': "Holding at ' + (rec.portName || 'the berth') + '."');
      break;
    case 'news': case 'war': case 'place': case 'person':
      var topic = rd.intent === 'war' ? 'war' : rd.intent === 'place' ? rd.slots.place.name
                : rd.intent === 'person' ? rd.slots.person.name : 'news';
      var heard = newsOf(G, call.star, t, topic);
      lines.push(who + ': "' + (heard.length ? heard[0] : 'Nothing to tell from ' + (rec.portName || 'here') + '. Quiet.') + '"');
      break;
    case 'price': case 'demand': case 'supply':
      /* HER BOARD, NOT THE SYSTEM'S (2026-12-23). Until today she would not
       * read prices at all; Astra asked for "more actual details you can
       * get off other ships". She is yours and alongside a port, so she
       * reads you that port's board, free — one port, wherever she is,
       * which is what owning ships in other systems should buy you. Under
       * way she has no board to read. */
      /* AWAY IS AWAY: an order, a trading leg, or a work loop that is not
       * turning round at her port all mean she is not alongside the board
       * (found by review: a ship on a skimming run read "her" port's board
       * from the far side of the system). */
      var Fx = Flt(), wp = rec.work && Fx && Fx.workPhase ? Fx.workPhase(rec.work, t) : '';
      /* ...and so does Follow me or Hold: on your wing or in orbit her last
       * port's board is not in front of her (review, 2026-12-25). */
      var offB = !rec.order && F.offBerth && F.offBerth(rec);
      /* A ship trading on your own account (fleettrade.js, 2026-12-28) is
       * away once she has cast off on her leg; turning round at the clamp
       * before it she still has that port's board in front of her. */
      var Mx = rec.merchant;
      var away = offB ? null : F.onStation && F.onStation(rec) ? 'a port' : rec.order ? rec.order.toName : rec.trade && rec.trade.leg ? rec.trade.leg.toName
               : Mx && Mx.leg && t >= Mx.leg.t0 ? Mx.leg.toName
               : rec.work && !/^turning round/.test(wp) ? rec.work.siteName : null;
      var bp = !away && !offB && rec.port && call.sys && call.sys.byId ? call.sys.byId[rec.port] : null;
      if (!bp) { lines.push(who + ': "' + (away ? 'Under way for ' + away + '. No board till we are alongside.' : 'No board where we lie. Call the relay.') + '"'); break; }
      if (rd.slots.place && !rd.slots.place.star && rd.slots.place.id !== bp.id) {
        lines.push(who + ': "We are alongside ' + bp.name + ', not ' + rd.slots.place.name + '. Call the relay for that board."'); break;
      }
      if (rd.intent === 'price') {
        if (!rd.slots.commodity) { lines.push(who + ': "The price of what?"'); break; }
        var E2 = Eco(), q2 = E2 && bp.market && bp.market.rows && bp.market.rows[rd.slots.commodity.id] ? E2.price(bp, rd.slots.commodity.id, t) : null;
        lines.push(who + ': "' + (!q2 ? bp.name + ' does not list ' + rd.slots.commodity.name.toLowerCase() + '.'
          : 'Board at ' + bp.name + ': they pay ' + cr(q2.sell) + ' cr a tonne' + (q2.buy != null ? ', and sell at ' + cr(q2.buy) + ' cr' : ', and have none to sell') + '.') + '"');
        break;
      }
      lines = lines.concat(inVoice(who, (rd.intent === 'demand' ? demandLines : supplyLines)(G, call.sys, t, bp.name, { portId: bp.id, n: 2 })));
      break;
    case 'traffic': lines = lines.concat(inVoice(who, trafficLines(G, call.sys, starOf(G, call.star), { short: true }))); break;
    case 'thank': lines.push(who + ': "Thank you."'); break;
    case 'bye': lines.push(who + ': "' + rec.name + ' out."'); end = true; break;
    case 'unknown':
      /* Follow me is given on the Fleet tab (wing.js), so she says where. */
      if (global.Wing && FORMUP.test(norm(call.said || '').trim().replace(/[.!?,]+$/, ''))) lines.push(who + ': "I take that order from the Fleet tab, not over the set. F5, FLEET, then Follow me."');
      else if (tellsHer(call.said || '')) lines.push(who + ': "I did not follow that order. Over the set I can come to you, make for a port, stand down or hold."');
      else lines.push(who + ': "Say again? I did not follow."');
      break;
    default: lines.push(who + ': "Not something I can do from here."');
    }
    return { lines: lines, end: end };
  }

  function powerGreeting(G, f) {
    var w = standingWord(G, f.id);
    return w === 'ALLIED' ? 'You are known here, ' + youAre(G) + '. Go ahead.'
         : w === 'warm' ? 'Your registration is on good terms with us. Go ahead.'
         : w === 'cold' ? 'We have your registration. State your business.' : 'Go ahead.';
  }
  function powerReply(G, call, rd, t) {
    var f = facOf(G, call.fac), lines = [], end = false, w = standingWord(G, f.id), C = Cmb();
    var owed = (G.wanted || {})[f.id] || 0, cost = C && C.settleCost ? C.settleCost(G, f.id) : owed;
    var cap = starOf(G, f.capitalId), capName = (cap && cap.name) || 'the capital';
    switch (rd.intent) {
    case 'greet': lines.push(powerGreeting(G, f)); break;
    case 'standing':
      lines.push('Your standing with the ' + f.name + ' is ' + w.toLowerCase() + '.');
      if (owed > 0) lines.push('There is ' + cr(owed) + ' cr against your name.');
      else lines.push('Nothing is posted against you.');
      if (G.workoff && G.workoff[f.id] > 0) lines.push(cr(G.workoff[f.id]) + ' cr is still being worked off.');
      break;
    case 'settle':
      if (!cost) lines.push('You owe this office nothing.');
      else lines.push('It stands at ' + cr(cost) + ' cr to clear. That is done at a desk at any of our ports, not over a set.');
      break;
    case 'news': case 'war': case 'place': case 'person':
      lines = newsOf(G, f.capitalId, t, rd.intent === 'war' ? 'war' : rd.intent === 'place' ? rd.slots.place.name
                    : rd.intent === 'person' ? rd.slots.person.name : 'news');
      if (!lines.length) lines.push(rd.intent === 'war' ? 'This office does not discuss that on an open set.' : 'No notices today.');
      break;
    case 'work':
      lines.push(w === 'ALLIED' || w === 'warm' ? 'For a ship we know there is work that is not on every board. Ask at ' + capName + '.'
               : w === 'cold' ? 'Not for you, not yet. Clear what is against you first.'
               : 'Contracts are posted at our ports. Fly some and we will know your name.');
      break;
    case 'price': case 'demand': case 'supply': lines.push('This is not an exchange. Call a relay.'); break;
    case 'traffic': lines = trafficLines(G, sysAt(G, f.capitalId), cap, { short: true }); break;
    case 'where': lines.push('This office sits at ' + capName + '.'); break;
    case 'apologise': lines.push('An apology is not a payment. ' + (cost ? cr(cost) + ' cr clears it.' : 'Noted, all the same.')); break;
    case 'truce': lines.push('This office does not make truces with ships. Mind your standing and there is nothing to call off.'); break;
    case 'threaten': lines.push('That has been logged against your registration.'); end = true; break;
    case 'thank': lines.push('Noted.'); break;
    case 'bye': lines.push('Office out.'); end = true; break;
    default: lines.push('The clerk did not follow that. Ask how you stand, for work, or for notices.');
    }
    return { lines: written({ kind: 'power', speaker: f.name, intent: rd.intent, slots: rd.slots, band: w }, lines), end: end };
  }
  function syndicateReply(G, call, rd, t) {
    var lines = [], end = false, H = Hun(), Fx = Fix();
    switch (rd.intent) {
    case 'greet': lines.push('Yes. And?'); break;
    case 'work': lines.push(Fx && Fx.wayIn ? Fx.wayIn(G, t) : 'Ask a fixer. Not here.'); break;
    case 'news': case 'person': case 'standing':
      lines.push(Fx && Fx.lookingFor ? Fx.lookingFor(G, t) : 'Nobody is asking after you.');
      break;
    case 'settle': case 'apologise':
      var r = H && H.settle ? H.settle(G, null) : { ok: false, why: 'nobody upstairs is angry with you' };
      lines.push(r.ok ? 'Received. ' + cr(r.price) + ' cr. The slate is wiped. Do not put your name back on it.'
                      : 'No: ' + r.why + '.');
      bump(G);
      break;
    case 'truce': lines.push('We do not do truces. We do prices. Ask what you owe.'); break;
    case 'price': case 'supply': lines.push('We are not a market. Not on this line.'); break;
    case 'demand':
      /* What the relay will not read out: what the back rooms pay for, in
       * the system you are in. The Syndicate knows its own customers. */
      lines = demandLines(G, G.sys, t, (G.here && G.here.name) || 'here', { contraband: true, n: 2 });
      break;
    case 'traffic': lines.push(G.sys && G.sys.pirateHeld ? 'Our friends hold this system. Behave and so will they.' : 'The patrols are not our concern. Where they are not looking is.'); break;
    case 'war': lines.push('Wars are good for business and bad for talking about.'); break;
    case 'where': lines.push('No.'); break;
    case 'threaten': lines.push('That was unwise, and it was recorded.'); end = true; break;
    case 'thank': lines.push('Do not thank us. Pay us.'); break;
    case 'bye': end = true; lines.push('This line was never open.'); break;
    default: lines.push('Say it plainer or do not say it.');
    }
    return { lines: lines, end: end };
  }

  function replyTo(G, call, rd, t) {
    if (call.kind === 'relay') return relayReply(G, call, rd, t);
    if (call.kind === 'ship') return shipReply(G, call, rd, t);
    if (call.kind === 'power') return powerReply(G, call, rd, t);
    if (call.kind === 'syndicate') return syndicateReply(G, call, rd, t);
    var e = (G.callsigns || {})[call.key];
    if (!e) return { lines: ['No carrier.'], end: true };
    return captainReply(G, e, rd, t, 'call', call.lines.length);
  }
  /* RULE 10 (2026-12-21): THE RECORD KEEPS THE READ. Every sent line's
   * confirmed read goes into G.ftl.said — saved whole with the rest of
   * G.ftl, so no save field is added — and everything a line does is
   * worked out from that read at the moment it is sent. A career saved on
   * the Crawler with the model and loaded in a browser without it has the
   * same history, because nothing is ever read again from the text. The
   * last SAID_KEEP lines; older consequences live on where they landed
   * (a captain's dial, the credits, a truce, a letter). */
  var SAID_KEEP = 24;
  function keepSaid(G, entry) {
    var s = state(G);
    if (!Array.isArray(s.said)) s.said = [];
    s.said.push(entry);
    while (s.said.length > SAID_KEEP) s.said.shift();
  }
  function storedRead(d) {
    var J = Rd(), extra = {};
    if (d.confirmed) extra.confirmed = true;
    if (d.cut) extra.cut = true;
    if (J) return J.stored(d.read, extra);
    return { intent: d.read.intent, readAs: d.read.readAs, by: d.read.by };
  }
  /* With somebody there to answer it, a line that is no question the radio
   * knows is not a miss: it is talk. */
  /* AN ORDER SHE DOES NOT TAKE IS NOT TALK (2026-12-28). "Follow me" is an
   * order the Fleet tab gives and the radio does not yet, and the model, told
   * it by letter, would answer "following you now" from a ship that has not
   * moved. So a line to a ship of yours that tells her to do something, and
   * was read as none of the orders she takes, is answered by the game. */
  var WISH = /^(?:take care|stay safe|fly safe|keep (?:well|safe|warm)|get (?:some |well|home safe))/i;
  var FORMUP = /\bfollow (?:me|us|my)\b|\b(?:my|our) wing\b|\bform(?:ation| up)\b|\bescort (?:me|us)\b|\b(?:beside|behind|alongside|with) (?:me|us)$/i;
  var TELLS = /^(?:follow|escort|form|fall|fly|stay|get|take|attack|fire|shoot|kill|hit|engage|destroy|board|land|dock|undock|launch|lift|leave|jump|sell|buy|trade|refuel|load|unload|deliver|collect|bring|fetch|send|give|put|keep|guard|protect|defend|cover|turn|stop|start|begin|wait|dump|jettison|repair|fix|hail|scan|mine|skim|pick|drop|move|break|run|chase|find|search|patrol|orbit|park|hire|pay)\b/i;
  function tellsHer(text) {
    var s = norm(text).trim().replace(/[.!?,]+$/, '').replace(/^(?:(?:please|now|okay|ok|right|hey|captain|and|then|just|can you|could you|would you|will you|i want you to|i need you to|you should)[ ,]+)+/i, '');
    return !WISH.test(s) && (FORMUP.test(s) || TELLS.test(s));
  }
  function isTalk(call, rd) {
    if (call.kind === 'ship' && tellsHer((call.draft && call.draft.said) || call.said || '')) return false;
    return REPLIES === 2 && !!call.thread && rd.intent === 'unknown' && !!Wr() && Wr().coming() &&
      (call.kind === 'captain' || call.kind === 'ship' || call.kind === 'power');
  }
  /* Send the draft: your line goes on the transcript with what it was read
   * as, then theirs. It sends what is SHOWN (rule 1): a draft the model is
   * still reading goes as the matcher read it, and the late answer is
   * dropped (rule 7, `sent`). A weighty read the model reached alone is
   * refused until it has been confirmed (rule 6). */
  function send(G) {
    var R = G.radio, call = R && R.call, t = G.t || 0;
    if (!call || !call.draft) return { ok: false, why: 'Nothing to send' };
    var d = call.draft, ask = confirmOf(d);
    if (ask) return { ok: false, why: ask, confirm: true };
    d.sent = true;
    var rec = storedRead(d);
    call.lines.push({ who: 'you', text: d.said, readAs: (isTalk(call, d.read) ? 'talk' : d.read.readAs) + (d.cut ? ' (cut at the limit)' : ''), read: rec });
    keepSaid(G, { t: t, to: call.name, kind: call.kind, text: d.said, read: rec });
    call.said = d.said;
    var r = replyTo(G, call, d.read, t);
    /* An order to another star is on the wire already (mailOrder): it is
     * carried out when it reaches her and answered then, on this thread. */
    if (REPLIES && call.thread && !r.sent) {
      var e = dispatch(G, call, { text: d.said, lines: r.lines, read: d.read, end: r.end });
      call.draft = null; call.input = '';
      return { ok: true, readAs: d.read.readAs, read: rec, lines: [], mail: true, due: e.due, delay: e.due - t, end: false };
    }
    r.lines.forEach(function (l) { them(call, l); });
    (r.set || []).forEach(function (l) { setSays(call, l); });
    call.draft = null; call.input = '';
    if (r.end) { call.over = true; setSays(call, 'Channel closed.'); }
    return { ok: true, readAs: d.read.readAs, read: rec, lines: r.lines.concat(r.set || []), end: !!r.end };
  }
  /* Rule 6's second Enter, for whoever is not pressing keys (the tests). */
  function confirmDraft(G) {
    var R = G && G.radio, h = R && (R.mode === 'compose' ? R.compose : R.call), d = h && h.draft;
    if (!d) return { ok: false, why: 'Nothing to confirm' };
    if (!confirmOf(d)) return { ok: false, why: 'Nothing about this read needs confirming' };
    d.confirmed = true;
    return { ok: true };
  }
  /* Type a line and send it in one go: what a hint button does, and what
   * the tests use. The read-as step is still taken; it is just not waited at. */
  function sayNow(G, text) {
    var R = G.radio, call = R && R.call;
    if (!call) return { ok: false, why: 'No call is open' };
    if (call.over) return { ok: false, why: 'The channel is closed' };
    call.input = String(text == null ? '' : text).slice(0, INPUT_MAX);
    if (!makeDraft(call, call.input, contextFor(G, call))) return { ok: false, why: call.why };
    return send(G);
  }

  /* ---- a message to a registration (Astra, 2026-12-20) ---------------------
   * "Any ship with a known ship ID number as registered with the hull can
   * be sent a message." It is MAIL: typed, read back, sent, and answered
   * by a letter that arrives later. */
  function mailDelay(G, star) {
    if (REPLIES) return tripOf(G, star);
    var here = starOf(G, hereId(G));
    var hops = Math.max(1, Math.ceil(ly(here, star) / HOP_LY));
    if (here && star && here.id === star.id) hops = 1;
    return 2 * hops * HOP_S / setOf(G.ship).speed + DESK_S;
  }
  /* THE SET YOU ARE SENDING ON. Every hull has the built-in one, which
   * reaches everywhere (Astra: the basic radio keeps its reach); a fitted
   * one (combat.js, kind 'ftlradio') is quicker, the way a bigger drive's
   * class is. `speed` divides the time a message takes. */
  var BUILT_IN = { name: 'Built-in FTL set', words: 'the built-in set', speed: 1, fitted: false };
  function setOf(ship) {
    var C = Cmb(), best = null;
    if (!ship || !ship.fit || !C || !C.fittedList) return BUILT_IN;
    C.fittedList(ship).forEach(function (f) {
      if (f.item.kind === 'ftlradio' && (!best || f.item.speed > best.speed)) best = f.item;
    });
    return best ? { name: best.name, words: 'your ' + best.name, speed: best.speed, fitted: true } : BUILT_IN;
  }
  /* There and back to one of your own ships, in seconds. */
  function shipLag(G, star) {
    var here = starOf(G, hereId(G));
    if (!here || !star || here.id === star.id) return NEAR_S;
    return Math.max(NEAR_S, (LINK_S + 2 * LY_S * ly(here, star)) / setOf(G.ship).speed);
  }
  function lookupReg(G, typed) {
    var s = String(typed || '').trim(), parts = s.split(/\s+/);
    var code = (parts[0] || '').toUpperCase(), rest = parts.slice(1).join(' ').toLowerCase();
    if (!code) return { ok: false, why: 'Type a registration: two letters, a dash, four digits' };
    if (!/^[A-Z]{2}-?\d{4}$/.test(code)) {
      /* Not a registration at all — is it a star whose relay you want? */
      var known = knownStars(G), low = s.toLowerCase();
      for (var id in known) {
        var st = starOf(G, id);
        if (st && st.name && st.name.toLowerCase() === low) return { ok: true, relay: st };
      }
      return { ok: false, why: 'A registration is two letters, a dash and four digits — or name a star you know for its relay' };
    }
    if (code.indexOf('-') < 0) code = code.slice(0, 2) + '-' + code.slice(2);
    if (G.ship && G.ship.reg === code) return { ok: false, why: code + ' is your own registration' };
    var mine = (G.fleet || []).filter(function (r) { return r.reg === code; })[0];
    if (mine) return { ok: true, code: code, own: mine };
    var book = G.callsigns || {}, hits = [];
    for (var k in book) if (book[k].reg === code) hits.push(book[k]);
    if (!hits.length) return { ok: false, why: 'No hull on file under ' + code + ' — you have to have met her, scanned her or been given the code' };
    if (rest) hits = hits.filter(function (e) { return (e.starName || '').toLowerCase() === rest; });
    if (!hits.length) return { ok: false, why: 'No hull on file under ' + code + ' at that star' };
    /* Two hulls under one code (see THE BOOK): the one you met last, and
     * the line says so. */
    hits.sort(function (a, b) { return (b.at - a.at) || (a.key < b.key ? -1 : 1); });
    return { ok: true, code: code, entry: hits[0], others: hits.slice(1) };
  }
  /* HER LETTER ANSWERS WHAT YOU ASKED (2026-12-24). Until today a letter
   * to your own ship always came back as her status report, whatever it
   * asked — "what is in demand" by mail got "Alongside Harrow, all
   * secure", while the same line on a live call read you her port's
   * board (found by the review of the demand/cheap/lanes questions). The
   * answer is now shipReply's own, so the two can never drift apart: her
   * board for price, demand and cheap goods, the lanes where she lies,
   * the news she has heard. It is composed at sending, like every letter
   * (rule 10), from where she is then.
   *
   * AN ORDER BY LETTER IS CARRIED OUT WHEN IT REACHES HER (Astra,
   * 2026-12-24, later the same day: yes to ships taking orders by mail).
   * That morning's rule refused them, because a letter's answer was written
   * when it was sent, so she would have been under way before her answer
   * said so. An order is no longer answered at sending: mailOrder puts it
   * on the wire, landOrder carries it out at the instant it arrives, from
   * where she is THEN, and her answer is written there and starts back.
   *
   * What she cannot answer by letter (a greeting, thanks, a line she did
   * not follow, anything outside ANSWERS_BY_MAIL) is her report, as it
   * always was. */
  var ANSWERS_BY_MAIL = { news: 1, war: 1, place: 1, person: 1, price: 1, demand: 1, supply: 1, traffic: 1 };
  function ownLetterBody(G, rec, rd, t) {
    var F = Flt();
    if (!F) return ['All secure.'];
    var report = F.report(G, rec, t), intent = rd && rd.intent;
    if (!intent || !ANSWERS_BY_MAIL[intent]) return [report];
    var call = { kind: 'ship', id: rec.id, star: rec.star || hereId(G) };
    call.sys = sysAt(G, call.star);
    return shipReply(G, call, rd, t).lines;
  }
  /* What a letter to her is read against: a ship's line, so an order is
   * READ as an order, and her system's ports, so "what is in
   * demand at Harrow" can be told she is alongside somewhere else. */
  function ownLetterContext(G, rec) {
    var call = { kind: 'ship', star: rec.star || hereId(G) };
    call.sys = sysAt(G, call.star);
    var ctx = contextFor(G, call);
    ctx.letter = true;
    return ctx;
  }

  /* ---- ORDERS BY MAIL (2026-12-24) ------------------------------------------
   * Astra's design: you can send messages to your other ships over the FTL
   * radio, and those messages are orders she acts on.
   *
   * Two clocks. `at` is when it reaches her: until then nothing has moved,
   * and she may have finished a run, left, been sold or been taken over by
   * you in the meantime, so it is judged then and by what is true then.
   * `due` is when her answer reaches you. G.ftl.orders holds what is still
   * on the wire: additive, inside the ftl field that is already saved whole.
   *
   * CALLABLE FROM ANYWHERE. This needs no window, no typed line and no
   * reader, so a fleet management room can send one too:
   *   Radio.mailOrder(G, shipIdOrRecord, { intent: 'order.goto', slots: { place: { id, name } } }, words, t)
   *   intents: order.come, order.goto (a port of HER system), order.recall, order.hold
   *   -> { ok, at, due } | { ok: false, why } */
  var MOVES = { 'order.come': 1, 'order.goto': 1, 'order.recall': 1, 'order.hold': 1 };
  function mailOrder(G, ship, rd, words, t, opts) {
    var F = Flt(), rec = typeof ship === 'string' ? (F && F.byId(G, ship)) : ship;
    if (!rec || !F) return { ok: false, why: 'no such ship on your book' };
    if (!rd || !MOVES[rd.intent]) return { ok: false, why: 'that is not an order' };
    if (G.hyper) return { ok: false, why: 'no carrier in slipspace' };
    if (unplaced(G, rec)) return { ok: false, why: UNPLACED };
    t = t != null ? t : (G.t || 0);
    var place = rd.slots && rd.slots.place, meet = null;
    if (rd.intent === 'order.goto' && (!place || place.star)) return { ok: false, why: 'make for where? Name a port in her system' };
    if (rd.intent === 'order.come') {
      meet = F.meetHere(G);
      if (!meet.ok) return { ok: false, why: meet.why };
    }
    var s = state(G), lag = shipLag(G, starOf(G, rec.star || hereId(G)));
    var o = { id: 'ord|' + rec.id + '|' + (++s.seq), ship: rec.id, reg: rec.reg || null, name: rec.name,
              star: rec.star || hereId(G), starName: rec.starName || null,
              intent: rd.intent, readAs: rd.readAs || readAs(rd.intent, { place: place }), place: place ? { id: place.id, name: place.name } : null, meet: meet,
              text: String(words || rd.readAs || ''), sent: t, at: t + lag / 2, due: t + lag };
    if (opts && opts.call) o.call = true;
    if (!Array.isArray(s.orders)) s.orders = [];
    s.orders.push(o);
    return { ok: true, at: o.at, due: o.due, order: o };
  }
  function firstOrder(G) {
    var l = (G && G.ftl && G.ftl.orders) || [], best = -1;
    for (var i = 0; i < l.length; i++) if (best < 0 || l[i].at < l[best].at) best = i;
    return best;
  }
  /* When the next one arrives, or null. Fleet.tick asks every frame. */
  function nextOrderAt(G) { var i = firstOrder(G); return i < 0 ? null : G.ftl.orders[i].at; }
  /* It has reached her: carry it out as of `t`, and start her answer back. */
  function landOrder(G, t) {
    var i = firstOrder(G);
    if (i < 0) return null;
    var s = G.ftl, o = s.orders.splice(i, 1)[0], F = Flt();
    var rec = F ? F.byId(G, o.ship) || (o.reg ? (G.fleet || []).filter(function (r) { return r.reg === o.reg; })[0] : null) : null;
    var from = (o.starName || 'The') + ' relay', where = o.starName || '', body, subject;
    if (!rec || !(rec.crew || []).length) {
      /* Nobody to read it. It comes back and says so: an order that
       * vanished would be indistinguishable from a bug. */
      subject = 'Undelivered: your order to "' + o.name + '"';
      body = [rec ? 'There was nobody aboard "' + o.name + '" to take it.'
              : G.ship && o.reg && G.ship.reg === o.reg ? 'You have her yourself now. The order was set aside.'
              : '"' + o.name + '" is not on your book any more.', 'Nothing has moved on it.'];
    } else {
      var p = F.pilotOf ? F.pilotOf(rec) : null, who = p ? p.name : 'The deck';
      from = who + ', "' + rec.name + '"';
      where = (F.onStation && F.onStation(rec) ? 'on station ' + rec.order.meet.name
             : !rec.order && rec.follow && rec.follow.live ? 'on your wing'
             : !rec.order && rec.orbit ? (rec.orbit.off ? 'lying off ' : 'in orbit about ') + rec.orbit.name
             : rec.portName || 'her berth') + (rec.starName ? ', ' + rec.starName : '');
      if (o.intent === 'order.goto' && rec.star && rec.star !== o.star) {
        body = [who + ': "You named ' + o.place.name + (o.starName ? ' at ' + o.starName : '') + ', and we have left there. Nothing has moved."'];
      } else {
        var call = { kind: 'ship', id: rec.id, star: rec.star || o.star, landed: true };
        call.sys = sysAt(G, call.star);
        body = shipReply(G, call, { intent: o.intent, slots: { place: o.place }, meet: o.meet, readAs: o.readAs }, t).lines;
      }
      subject = 'Re: your order';
    }
    /* In mail (MAIL MODE) her answer is a letter on her thread. */
    var th = REPLIES ? threadOf({ kind: 'ship', id: o.ship }) : null;
    s.outbox.push({ due: o.due, call: o.call ? o.ship : null, lines: body.slice(),
                    thread: th, t0: o.sent, out: o.at - o.sent, back: o.due - o.at,
                    letter: { id: o.id, t: o.due, from: from, place: where, subject: subject,
                              body: ['You wrote: "' + o.text + '"', 'It reached her ' + fmtDate(o.at) + '.'].concat(body),
                              kind: 'reply', replyTo: rec ? { kind: 'ship', id: rec.id } : null,
                              data: th ? { thread: th, ask: o.text } : undefined },
                    read: { intent: o.intent, readAs: o.readAs } });
    bump(G);
    return o;
  }
  /* `rd` is the read the player was shown and confirmed; the reply is
   * composed from it NOW and posted later, so a reload — with or without
   * the model — delivers the same letter (rule 10). The outbox entry keeps
   * the read beside it. */
  function sendMessage(G, target, text, rd, t) {
    var s = state(G), seq = ++s.seq, id, due, letter, r = null;
    if (target.own) {
      var rec = target.own, F = Flt(), st = starOf(G, rec.star || hereId(G));
      if (rd && MOVES[rd.intent]) {
        var mo = mailOrder(G, rec, rd, text, t);
        if (!mo.ok) return mo;
        var Jo = Rd(), kept = Jo ? Jo.stored(rd) : { intent: rd.intent, readAs: rd.readAs, by: rd.by };
        keepSaid(G, { t: t, to: rec.reg || rec.name, kind: 'letter', text: text, read: kept });
        return { ok: true, at: mo.at, due: mo.due, delay: mo.due - t, read: kept, order: mo.order };
      }
      due = t + shipLag(G, st);
      letter = { id: 'reg|' + rec.id + '|' + seq, t: due, from: (F && F.pilotOf && F.pilotOf(rec) ? F.pilotOf(rec).name : 'The deck') + ', "' + rec.name + '"',
                 place: shipWhere(G, rec), subject: 'Re: your message',
                 body: ['You wrote: "' + text + '"'].concat(ownLetterBody(G, rec, rd, t)), kind: 'reply' };
    } else {
      var e = target.entry, st2 = starOf(G, e.star), rg = regard(G, e);
      due = t + mailDelay(G, st2);
      id = 'reg|' + e.key + '|' + seq;
      if (rg.band === 'furious') {
        /* A message that vanished would be indistinguishable from a bug:
         * it comes back, and says why. */
        letter = { id: id, t: due, from: (e.starName || 'The') + ' relay', place: e.starName || '', subject: 'Returned unopened: ' + e.reg,
                   body: ['Your message to ' + styled(e) + ' of the ' + (e.ship || 'ship') + ' was refused at the set.',
                          'Reason given: ' + grievance(e, rg) + '.'], kind: 'reply' };
      } else {
        r = captainReply(G, e, rd, t, 'letter', seq);
        letter = { id: id, t: due, from: styled(e), place: (e.ship ? e.ship + ', ' : '') + (e.starName || ''),
                   subject: 'Re: your message', body: ['You wrote: "' + text + '"'].concat(r.lines),
                   kind: 'reply', replyTo: { kind: 'captain', key: e.key } };
      }
    }
    var J = Rd(), rec = rd ? (J ? J.stored(rd) : { intent: rd.intent, readAs: rd.readAs, by: rd.by }) : null;
    var entry = { due: due, letter: letter, read: rec };
    s.outbox.push(entry);
    if (REPLIES === 2 && r) {
      startWriting(G, entry, writingFor(G, { kind: 'captain', key: e.key, name: styled(e), where: e.starName }, rd, text, r.lines, id), r.lines);
    }
    keepSaid(G, { t: t, to: target.own ? target.own.reg || target.own.name : (target.entry && target.entry.reg), kind: 'letter', text: text, read: rec });
    return { ok: true, due: due, delay: due - t, read: rec };
  }

  /* =========================================================================
   * A CALL COMING IN
   * =========================================================================
   * Rare. It rings for a stated length of real time; unanswered, it becomes
   * a letter saying they called. Nothing rings in slipspace — you cannot
   * stand up there — so a call due then is a letter when you drop out.
   */
  function missedLetter(G, ring, t) {
    return post(G, { id: 'missed|' + ring.id, t: ring.t0, from: ring.name, place: ring.where.replace(/^at /, ''),
                     subject: 'Called — no answer', body: ['They called and the set rang out. What they had to say:'].concat(ring.lines),
                     kind: 'missed', replyTo: ring.replyTo, choices: [{ id: 'call', label: 'Call back' }] });
  }
  function startRing(G, ring, t, hooks) {
    var s = state(G);
    if (s.ring) missedLetter(G, s.ring, t);
    if (G.hyper) { missedLetter(G, ring, t); s.ring = null; return false; }
    s.ring = ring;
    LIVE[ring.id] = { at: nowReal(hooks), total: (hooks && hooks.ringSeconds) || RING_S };
    bump(G);
    if (hooks && hooks.dropWarp) hooks.dropWarp();
    if (hooks && hooks.chime) hooks.chime('call');
    return true;
  }
  /* The seam an incoming call of any kind uses (the rival's, and later the
   * houses'): { id, name, where, lines[], replyTo }. */
  function ring(G, r, t, hooks) {
    if (!r || !r.id) return false;
    return startRing(G, { id: String(r.id), name: r.name || 'Unknown', where: r.where || '', lines: (r.lines || []).slice(),
                          replyTo: r.replyTo || null, t0: t }, t, hooks);
  }
  function ringing(G, t, now) {
    var s = G && G.ftl, r = s && s.ring;
    if (!r || G.hyper) return null;
    var live = LIVE[r.id];
    if (!live) return null;
    var n = typeof now === 'number' ? now : Date.now() / 1000;
    var left = live.total - (n - live.at);
    return left > 0 ? { from: r.name, where: r.where, left: left, total: live.total } : null;
  }
  function pickUp(G) {
    var s = state(G), r = s.ring, R = G.radio;
    if (!r || !R) return { ok: false, why: 'Nobody is calling' };
    s.ring = null; delete LIVE[r.id];
    var call;
    if (r.replyTo && r.replyTo.kind === 'captain' && (G.callsigns || {})[r.replyTo.key]) {
      var e = G.callsigns[r.replyTo.key], rv = rivalOf(G);
      call = { kind: 'captain', key: e.key, star: e.star, name: styled(e), where: 'at ' + (e.starName || 'home'), lines: [],
               rival: !!(rv && rv.key === e.key), hints: ['I am sorry', 'what do I owe you', 'truce', 'goodbye'] };
    } else {
      /* Somebody a later slice put on the line: they say their piece and
       * the rest is by letter. */
      call = { kind: 'voice', name: r.name, where: r.where, lines: [], over: true };
    }
    r.lines.forEach(function (l) { them(call, l); });
    if (call.over) setSays(call, 'Channel closed.');
    else if (REPLIES) call.thread = threadOf(call);
    call.input = ''; call.draft = null; call.t0 = G.t || 0;
    R.mode = 'call'; R.call = call;
    bump(G);
    return { ok: true };
  }

  /* =========================================================================
   * LETTERS FROM YOUR SHIPS — called from fleet.js where the line is said
   * =========================================================================
   * "A ship's arrival or trouble is said once, on the spot, and then
   * forgotten." The sites that say it now also tell the radio. An ARRIVAL
   * is a letter only when you were not there to hear it (another star, or
   * slipspace) — with you in the system it was said to your face, and a
   * letter for every in-system hop is the filler the spec rules out.
   * Trouble and a finished job are always written down.
   */
  function noteFleet(G, rec, what, info, t) {
    if (!G || !rec) return null;
    info = info || {};
    t = t != null ? t : (G.t || 0);
    var F = Flt(), p = F && F.pilotOf ? F.pilotOf(rec) : null;
    var far = !!(G.hyper || (rec.star && hereId(G) && rec.star !== hereId(G)));
    var port = info.portName || rec.portName || 'her berth';
    var place = port + (rec.starName ? ', ' + rec.starName : '');
    var from = (p ? p.name + ', ' : '') + '"' + rec.name + '"', subject, body;
    if (what === 'arrived') {
      if (!far) return null;
      subject = 'Alongside at ' + port;
      body = ['We are secure at ' + port + '.'].concat(info.lines || []);
      if (F && F.report) body.push(F.report(G, rec, t));
    } else if (what === 'stoodDown') {
      subject = 'Stood down at ' + port;
      body = ['The job is done and she is on the clamp at ' + port + '.',
              (info.loads ? info.loads + (info.loads === 1 ? ' load' : ' loads') + ' brought home in all.' : 'Awaiting orders.')];
    } else if (what === 'onStation') {
      if (!far) return null;
      subject = 'On station ' + (info.where || '');
      body = ['We are where you called us to, ' + (info.where || 'at the place you gave') + ', and you are not here.', 'Holding for orders.'];
      place = (info.where || 'on station') + (rec.starName ? ', ' + rec.starName : '');
    } else if (what === 'noHelm') {
      subject = 'Nobody at the helm';
      body = ['There is nobody aboard who can fly her. She comes home after this run and stays there until somebody is hired.'];
      from = 'The deck, "' + rec.name + '"';
    } else if (what === 'crewLeft') {
      subject = 'Her crew have left her';
      body = ['A week without pay. They took their kit and went ashore at ' + port + '.', 'She is on the clamp with nobody aboard.'];
      from = 'The harbour master, ' + port;
    } else if (what === 'sold') {
      subject = 'Sold against her berthing';
      body = ['The ' + rec.name + ' has been sold against ' + cr(info.owed || 0) + ' cr of unpaid berthing.', 'There was nothing left over to return to you.'];
      from = 'The harbour master, ' + port;
    /* THE TRADE ORDER'S FOUR (2026-12-28, fleettrade.js). A ship trading on
     * your own account writes without being asked only for trouble or an
     * ending, and writes wherever she is, as trouble always was: nothing
     * pays (once an order until she next sells, not daily), a run that
     * lost money, the order ended, and the order ended because nobody is
     * left to fly her. That last is the deck's letter, like 'noHelm', but
     * its own kind: a working ship "comes home after this run", and a
     * trading ship ends where she lies with her stake paid back. */
    } else if (what === 'tradeIdle') {
      subject = 'Nothing pays here';
      body = ['Nothing in this system clears our costs from ' + port + ' today.',
              'We are waiting and will look again each day. The berth is ' + cr(info.berth || 0) + ' cr a day.'];
    } else if (what === 'tradeLoss') {
      subject = 'A run lost money';
      body = [String(info.run || ''), 'We will leave that run alone for a week.'];
    } else if (what === 'tradeEnded') {
      subject = 'Stood down at ' + port;
      body = ['The trade order is ended' + (info.why ? ': ' + info.why : '') + '.', String(info.made || ''),
              (info.returned || '0') + ' cr of the stake is back in your account.'];
    } else if (what === 'tradeNoHelm') {
      subject = 'Nobody at the helm';
      body = ['There is nobody aboard who can fly her, so the trade order is ended where she lies.',
              (info.returned || '0') + ' cr of the stake is back in your account.', String(info.aboard || '')];
      from = 'The deck, "' + rec.name + '"';
    } else return null;
    var r = post(G, { id: 'fleet|' + what + '|' + rec.id + '|' + Math.round(t), t: t, from: from, place: place,
                      subject: subject, body: body, kind: 'fleet', replyTo: what === 'sold' ? null : { kind: 'ship', id: rec.id } });
    return r.ok ? r.letter : null;
  }
  /* A parked ship has to know which star it is at (the spec, section 3.2).
   * Fleet.park stamps it now; this fills it in for a ship parked before
   * that, when the answer can be known: her port id exists in THIS system
   * and carries the name her record remembers. Port ids are per system
   * ('b7' is a different dock at every star), so the name has to agree —
   * guessing wrong would send her orders to a stranger's dock. A ship it
   * cannot place stays unplaced and her call row says so. */
  function fillStars(G, sys) {
    var n = 0, here = G && G.here, l = (G && G.fleet) || [];
    sys = sys || (G && G.sys);
    for (var i = 0; i < l.length; i++) {
      var rec = l[i];
      if (rec.star && rec.starName) continue;
      if (rec.star) { var st = starOf(G, rec.star); if (st) { rec.starName = st.name; n++; } continue; }
      if (!here || !sys || !sys.byId) continue;
      var port = sys.byId[rec.port] || (rec.order && sys.byId[rec.order.to]) || (rec.work && sys.byId[rec.work.port]);
      if (!port) continue;
      if (rec.portName && sys.byId[rec.port] && sys.byId[rec.port].name !== rec.portName) continue;
      rec.star = here.id; rec.starName = here.name || null; n++;
    }
    if (n) bump(G);
    return n;
  }

  /* =========================================================================
   * THE SLOW TICK
   * ========================================================================= */
  function update(G, sys, t, hooks) {
    var out = { posted: 0, ring: false };
    if (!G) return out;
    var s = state(G), i;
    /* 1. Ships that do not know their star, while the answer is in hand. */
    var l = G.fleet || [];
    for (i = 0; i < l.length; i++) if (!l[i].star || !l[i].starName) { fillStars(G, sys); break; }
    /* 2. Captains met here, into the book — only when the count has moved. */
    if (G.captains && sys) {
      var nc = 0;
      for (var ck in G.captains) nc++;
      var sig = (sys.starId || hereId(G)) + '|' + nc;
      if (G._radioSwept !== sig) { sweep(G, sys, t); G._radioSwept = sig; }
    }
    /* 3. Call signs earned, and a word from anyone who owes you their ship. */
    var book = G.callsigns || {};
    for (var k in book) {
      var e = book[k];
      if (e.sign != null || !signOf(G, e, t)) continue;
      bump(G);
      var m = memOf(G, k);
      if (m && (m.tag === 'SAVED_MY_SHIP' || m.tag === 'ANSWERED_MY_DISTRESS')) {
        if (post(G, { id: 'sign|' + k, t: t, from: styled(e), place: (e.ship ? e.ship + ', ' : '') + (e.starName || ''),
                      subject: 'My set is open to you',
                      body: ['You came when it counted, ' + youAre(G) + '. I do not forget that.',
                             'The ' + (e.ship || 'ship') + ' is registered ' + (e.reg || 'here') + '. Call when you need something.'],
                      kind: 'thread', replyTo: { kind: 'captain', key: k } }).ok) out.posted++;
      }
    }
    /* 4. Orders that have reached a ship of yours. Fleet.tick lands them on
     * their own instant; this is for a caller that runs no fleet. */
    if (!(Flt() && Flt().tick)) for (var na = nextOrderAt(G); na !== null && na <= t; na = nextOrderAt(G)) landOrder(G, na);
    /*    Replies that have had time to come back. */
    if (s.outbox.length) {
      for (i = 0; i < s.outbox.length; i++) {
        if (s.outbox[i].due > t || held(s.outbox[i], hooks)) continue;
        var ob = s.outbox.splice(i--, 1)[0], open = G.radio && G.radio.mode === 'call' && G.radio.call;
        /* An order given on a call that is still up is answered on it. In
         * mail (REPLIES) it has a thread instead, and is a letter there. */
        if (!ob.thread && ob.call && open && !open.over && open.kind === 'ship' && open.id === ob.call) {
          ob.lines.forEach(function (l) { them(open, l); });
        } else if (land(G, ob)) out.posted++;
      }
    }
    /* 5. Letters from the seed and the calendar, written when their date
     * arrives (the wars and the houses fill this). */
    if (CALENDAR.length) {
      var t0 = s.calAt == null ? t : s.calAt;
      for (i = 0; i < CALENDAR.length; i++) {
        var ls = null;
        try { ls = CALENDAR[i](G, t0, t); } catch (err) { ls = null; }
        (ls || []).forEach(function (L) { if (post(G, L).ok) out.posted++; });
      }
    }
    s.calAt = t;
    /* 6. The Syndicate, when it has a grudge: it writes once per grudge. */
    var H = Hun();
    if (H && H.grudge && G.grudge && G.grudge.v >= (H.GRUDGE_AT || 1) && H.settlePrice) {
      var f = facOf(G, 'outlaw');
      if (post(G, { id: 'grudge|' + Math.round(G.grudge.since || 0), t: t, from: f ? f.name : 'The Syndicate', place: 'no fixed address',
                    subject: 'A matter upstairs',
                    body: ['That was our traffic you touched. Somebody upstairs has your registration.',
                           'It can be squared for ' + cr(H.settlePrice(G)) + ' cr today. The number goes up when you add to it.'],
                    kind: 'grudge', replyTo: { kind: 'syndicate' },
                    choices: [{ id: 'pay', label: 'Pay what they ask' }, { id: 'ignore', label: 'Let them come' }] }).ok) out.posted++;
    }
    /* 7. The rival: who holds the place, and whether it is time they called. */
    var rv = tendRival(G, t);
    if (rv && !(s.truce && s.truce.key === rv.key) && t >= rv.nextAt && !s.ring) {
      var re = G.callsigns[rv.key];
      var rr = { id: 'rival|' + rv.key + '|' + rv.calls, name: styled(re), where: 'at ' + (re.starName || 'home'),
                 lines: rivalLines(G, re, rv.calls, t), replyTo: { kind: 'captain', key: rv.key }, t0: t };
      rv.calls++; rv.last = t; rv.nextAt = nextRivalCall(G, rv);
      if (startRing(G, rr, t, hooks)) out.ring = true; else out.posted++;
    }
    /* 8. A call that rang out, or that a reload or a jump cut off. */
    if (s.ring) {
      var live = LIVE[s.ring.id];
      if (G.hyper || !live || nowReal(hooks) - live.at >= live.total) {
        delete LIVE[s.ring.id];
        if (missedLetter(G, s.ring, t).ok) out.posted++;
        s.ring = null; bump(G);
      } else out.ring = true;
    }
    /* 9. The chime: the unread count grew since anyone last looked. */
    var un = unreadOf(G);
    if (hooks && hooks.chime && G._radioUnread != null && un > G._radioUnread) hooks.chime('mail');
    G._radioUnread = un;
    return out;
  }
  function waiting(G) {
    var out = { mail: 0, calls: 0, from: [], line: null };
    if (!G) return out;
    var r = G.ftl && G.ftl.ring;
    if (r && !G.hyper) { out.calls = 1; out.from.push(r.name); }
    var m = inboxOf(G);
    for (var i = 0; i < m.length; i++) {
      if (m[i].read) continue;
      out.mail++;
      if (out.from.length < 3 && out.from.indexOf(m[i].from) < 0) out.from.push(m[i].from);
    }
    if (out.mail || out.calls) {
      var bits = [];
      if (out.calls) bits.push('1 call');
      if (out.mail) bits.push(out.mail + (out.mail === 1 ? ' letter' : ' letters'));
      out.line = 'RADIO  ' + bits.join(', ') + '  ·  ' + out.from.join(', ');
    }
    return out;
  }

  /* =========================================================================
   * THE WINDOW (plan Task 3, and what the later slices needed of it)
   * ========================================================================= */
  function open(G) {
    if (!G) return { ok: false, why: 'No ship' };
    if (G.hyper) return { ok: false, why: 'No carrier in slipspace' };
    G.radio = { tab: 'inbox', sel: 0, note: null, mode: 'list' };
    if (G.captains && G.galaxy) sweepFar(G, G.t || 0, SWEEP_OPEN);
    return { ok: true };
  }
  function close(G) { if (G) G.radio = null; }
  function refuse(G, why) { if (G.radio) G.radio.note = why; return { ok: false, why: why }; }

  function act(G) {
    var R = G && G.radio;
    if (!R) return { ok: false, why: 'The set is off' };
    var rows = rowsOf(G, R.tab), row = rows[R.sel];
    if (!rows.length || !row) return refuse(G, 'Nothing to open');
    if (row.ready === false) return refuse(G, row.why || 'Not ready');
    if (row.open) {
      var r = row.open(G);
      if (r && r.ok === false) return refuse(G, r.why || 'It would not open');
    }
    return { ok: true };
  }
  function openLetter(G, id) {
    var L = letterById(G, id), R = G.radio;
    if (!L || L.deleted || !R) return { ok: false, why: 'No such letter' };
    L.read = true;
    R.mode = 'letter'; R.letter = id; R.choice = 0;
    return { ok: true };
  }
  function callBack(G, L) {
    var to = reachable(G, L && L.replyTo);
    if (!to) return { ok: false, why: 'There is nobody to call back about this' };
    G.radio.letter = null;
    var r = openCall(G, to.kind === 'captain' ? { kind: 'captain', key: to.key }
                      : to.kind === 'ship' ? { kind: 'ship', id: to.id }
                      : to.kind === 'power' ? { kind: 'power', fac: to.fac }
                      : to.kind === 'relay' ? { kind: 'relay', star: to.star } : { kind: to.kind });
    if (!r.ok) { G.radio.mode = 'list'; }
    return r;
  }
  function clip() { return global.GameClip || (typeof require !== 'undefined' ? require('./clipboard.js') : null); }
  function printable(k) { return typeof k === 'string' && k.length === 1; }

  function keyLetter(G, k, e) {
    var R = G.radio, L = letterById(G, R.letter), r;
    if (!L) { R.mode = 'list'; R.letter = null; return true; }
    var n = (L.choices || []).length;
    if (k === 'Escape' || k === 'Backspace') { R.mode = 'list'; R.letter = null; }
    else if (k === 'ArrowUp') R.choice = Math.max(0, (R.choice || 0) - 1);
    else if (k === 'ArrowDown') R.choice = Math.min(Math.max(0, n - 1), (R.choice || 0) + 1);
    else if (k === 'Delete' || k === 'x' || k === 'X') { remove(G, L.id); R.mode = 'list'; R.letter = null; R.sel = Math.max(0, Math.min(R.sel, inboxRows(G).length - 1)); }
    else if (k === 'c' || k === 'C') { r = callBack(G, L); if (!r.ok) R.note = r.why; }
    else if (k === 'Enter') {
      if (!n) R.note = 'This letter asks nothing of you';
      else {
        r = answer(G, L.id, L.choices[R.choice || 0].id, G.t || 0);
        if (!r.ok) R.note = r.why; else if (r.say) R.note = r.say;
      }
    }
    return true;
  }
  /* The line being typed, with the game's own copy, cut and paste
   * (clipboard.js). Anything that could have changed the line drops the
   * draft, which is a reading of it; copying it does not. */
  function keyText(R, holder, field, k, e) {
    var C = clip(), ev = e || { key: k };
    var changed = C.fieldKey(holder, field, ev, { max: INPUT_MAX });
    if (holder.clipSay) R.note = holder.clipSay;
    if (changed || k === 'Backspace' || (printable(k) && !C.chorded(ev))) holder.draft = null;
  }
  /* The draft's Enter, shared by a call and a letter (2026-12-21, the
   * fallback rules). In order: a changed line is read (junk refused in
   * words, rule 11); an unsure read with a choice highlighted takes that
   * choice (rule 5); a weighty read the model reached alone asks once
   * more, and the next Enter is the yes (rule 6); otherwise it sends.
   * Returns 'read', 'chose', 'asked', 'refused' or 'send'. */
  function draftEnter(R, holder, field, context) {
    var d = holder.draft;
    if (!d || d.text !== holder[field]) {
      if (!makeDraft(holder, holder[field], context)) { R.note = holder.why; return 'refused'; }
      return 'read';
    }
    if (d.choice >= 0) {
      var c = choose(holder, d.choice);
      if (!c.ok) R.note = c.why;
      return 'chose';
    }
    var ask = confirmOf(d);
    if (ask) {
      if (!d.asked) { d.asked = true; R.note = ask; return 'asked'; }
      d.confirmed = true;
    }
    return 'send';
  }
  /* Up and Down walk rule 5's offered readings; past either end is
   * "none" (-1), which is where it starts: the game does not pick. */
  function draftArrow(holder, k) {
    var d = holder.draft, n = choicesOf(d).length;
    if (!n) return false;
    if (k === 'ArrowDown') d.choice = d.choice + 1 >= n ? -1 : d.choice + 1;
    else d.choice = d.choice - 1 < -1 ? n - 1 : d.choice - 1;
    return true;
  }
  function keyCall(G, k, e) {
    var R = G.radio, call = R.call;
    if (!call) { R.mode = 'list'; return true; }
    if (k === 'Escape') {
      if (call.draft) call.draft = null;
      else if (call.input) call.input = '';
      else hangUp(G);
      return true;
    }
    if (call.over) { if (k === 'Enter') hangUp(G); return true; }
    if (k === 'Enter') {
      if (!call.input.trim()) { R.note = 'Nothing to send. Type what you want to say.'; return true; }
      /* Enter reads; Enter again, with the line unchanged, sends. */
      if (draftEnter(R, call, 'input', contextFor(G, call)) === 'send') {
        var r = send(G);
        if (!r.ok) R.note = r.why;
      }
      return true;
    }
    if ((k === 'ArrowUp' || k === 'ArrowDown') && call.draft) { draftArrow(call, k); return true; }
    keyText(R, call, 'input', k, e);
    return true;
  }
  function keyCompose(G, k, e) {
    var R = G.radio, c = R.compose, t = G.t || 0;
    if (!c) { R.mode = 'list'; return true; }
    if (k === 'Escape') {
      if (c.draft) c.draft = null;
      else if (c.step === 'text' && c.direct) { R.compose = null; R.mode = 'list'; }
      else if (c.step === 'text') { c.step = 'code'; c.text = ''; c.target = null; }
      else { R.compose = null; R.mode = 'list'; }
      return true;
    }
    if (c.step === 'code') {
      if (k === 'Enter') {
        var hit = lookupReg(G, c.code);
        if (!hit.ok) { R.note = hit.why; return true; }
        if (hit.relay) {
          R.compose = null; R.mode = 'list';
          var rr = openCall(G, { kind: 'relay', star: hit.relay.id });
          if (!rr.ok) R.note = rr.why;
          return true;
        }
        c.target = hit; c.step = 'text';
        if (hit.others && hit.others.length) {
          R.note = 'Two hulls carry ' + hit.code + '; this is the one at ' + (hit.entry.starName || 'her star') +
                   '. For the other, type ' + hit.code + ' ' + (hit.others[0].starName || '');
        }
        return true;
      }
      keyText(R, c, 'code', k, e);
      return true;
    }
    if (k === 'Enter') {
      if (!c.text.trim()) { R.note = 'Nothing to send. Write the message first.'; return true; }
      var lctx = c.target && c.target.own ? ownLetterContext(G, c.target.own) : { kind: 'letter', people: [], places: [] };
      if (draftEnter(R, c, 'text', lctx) !== 'send') return true;
      c.draft.sent = true;
      var r = sendMessage(G, c.target, c.draft.said, c.draft.read, t);
      if (!r.ok) { c.draft = null; R.note = 'Not sent: ' + r.why; return true; }
      R.compose = null; R.mode = 'list';
      R.note = r.at != null ? 'Order sent. She has it in ' + span(r.at - t) + ', her answer is back in ' + span(r.delay)
                            : 'Sent. An answer in about ' + span(r.delay);
      return true;
    }
    if ((k === 'ArrowUp' || k === 'ArrowDown') && c.draft) { draftArrow(c, k); return true; }
    keyText(R, c, 'text', k, e);
    return true;
  }
  /* M on one of your own ships in the call list: a letter to her, without
   * having to know her registration. */
  function writeTo(G) {
    var R = G.radio, row = callRows(G)[R.sel], F = Flt();
    /* In mail, writing to her is what opening the line does. */
    if (REPLIES && row && row.kind === 'ship') { act(G); return; }
    var rec = row && row.kind === 'ship' && F ? F.byId(G, row.id) : null;
    if (!rec) { R.note = 'M writes to a ship of your own. For any other hull, send to a registration'; return; }
    if (!row.ready) { R.note = row.why; return; }
    R.mode = 'compose';
    R.compose = { step: 'text', code: rec.reg || '', text: '', target: { ok: true, code: rec.reg || null, own: rec }, draft: null, direct: true };
  }
  function key(G, k, e) {
    var R = G && G.radio;
    if (!R) return true;
    R.note = null;
    /* With Ctrl down, C and X are copy and cut to anybody's fingers, and on
     * a letter they were "call her back" and "delete". So Ctrl+C on an open
     * letter copies it, and no other Ctrl key does anything here. */
    if (e && clip().chorded(e) && R.mode !== 'call' && R.mode !== 'compose') {
      var L = R.mode === 'letter' ? letterById(G, R.letter) : null;
      if (L && clip().chord(e) === 'copy') {
        clip().put([L.from + (L.place ? ', ' + L.place : ''), L.subject].concat(L.body || []).join('\n'));
        R.note = 'Letter copied. Ctrl+V in the notes (F5) or in a message puts it there';
      }
      return true;
    }
    if (R.mode === 'call') return keyCall(G, k, e);
    if (R.mode === 'compose') return keyCompose(G, k, e);
    if (R.mode === 'letter') return keyLetter(G, k, e);
    var rows;
    if (k === 'Tab') { R.tab = R.tab === 'inbox' ? 'calls' : 'inbox'; R.sel = 0; }
    else if (k === 'ArrowUp') R.sel = Math.max(0, R.sel - 1);
    else if (k === 'ArrowDown') { rows = rowsOf(G, R.tab); R.sel = Math.max(0, Math.min(rows.length - 1, R.sel + 1)); }
    else if (k === 'Enter') act(G);
    else if (k === 'Escape' || k === 'e' || k === 'E') close(G);
    else if ((k === 'm' || k === 'M') && R.tab === 'calls') writeTo(G);
    else if ((k === 'Delete' || k === 'x' || k === 'X') && R.tab === 'inbox') {
      rows = inboxRows(G);
      if (rows[R.sel] && rows[R.sel].id) { remove(G, rows[R.sel].id); R.sel = Math.max(0, Math.min(R.sel, rows.length - 2)); }
      else R.note = 'Nothing to delete';
    }
    /* Every other key is taken and does nothing: while the window is up
     * the keyboard is the console's (the life-support console's rule). */
    return true;
  }

  var KEYS = {
    list: '[Tab] inbox / call    [Enter] open    [Esc] leave',
    ship: '[Tab] inbox / call    [Enter] call    [M] write to her    [Esc] leave',
    inbox: '[Tab] inbox / call    [Enter] open    [X] delete    [Esc] leave',
    letter: '[Enter] answer    [C] call back    [Ctrl+C] copy    [X] delete    [Esc] back',
    call: '[Enter] read it back, again to send    [Esc] hang up',
    mail: '[Enter] read it back, again to send    [Esc] leave: answers go to the inbox',
    unsure: '[Up/Down] pick a reading    [Enter] take it, or send as it stands    [Esc] edit',
    confirm: '[Enter] yes, send it    [Esc] no, edit it',
    over: '[Enter] close',
    compose: '[Enter] next    [Esc] back'
  };
  /* What a draft adds to the call or letter it belongs to: rule 11's note
   * that it was cut, rule 5's "did not follow" with its two readings, and
   * rule 6's question. Plain data, as the rest of view(). */
  function draftView(out, d) {
    out.cut = d && d.cut ? d.note : null;
    out.unsure = null; out.confirm = null;
    if (!d || d.pending) return;
    var ch = choicesOf(d);
    if (d.read.intent === 'unknown') {
      out.unsure = { say: 'did not follow', choices: ch.map(function (c, i) { return { label: c.label, intent: c.intent, sel: i === d.choice }; }),
                     edit: 'or edit the line' };
      if (ch.length) out.keys = KEYS.unsure;
    }
    var ask = confirmOf(d);
    if (ask) { out.confirm = { ask: ask, asked: !!d.asked }; if (d.asked) out.keys = KEYS.confirm; }
  }
  function view(G) {
    var R = (G && G.radio) || { tab: 'inbox', sel: 0, note: null, mode: 'list' };
    var t = (G && G.t) || 0;
    var inbox = G ? inboxRows(G) : [], calls = G ? callRows(G) : [];
    var s = G && G.ship, hull = s && Cmb() && Cmb().HULLS ? Cmb().HULLS[s.hullId || 'talon'] : null;
    var v = { title: 'FTL RADIO', ship: s ? ((hull ? hull.name + ' ' : '') + (s.shipName ? '"' + s.shipName + '"' : (s.reg || ''))).trim() : '',
              tab: R.tab, sel: R.sel, mode: R.mode || 'list',
              inbox: { rows: inbox, empty: 'No mail', unread: G ? unreadOf(G) : 0 },
              calls: { rows: calls, empty: 'No call signs on file' },
              note: R.note, keys: R.tab === 'inbox' && inbox.length ? KEYS.inbox : KEYS.list,
              ring: G ? ringing(G, t) : null, letter: null, call: null, compose: null,
              /* RULE 9: the footer names the reader, and when the phrase
               * matcher is standing in, why. Always present; draw it. */
              reader: readerLine(), mail: REPLIES > 0 };
    var set = s ? setOf(s) : null;
    if (set && set.fitted) v.ship += '  ·  ' + set.name;
    if (!REPLIES && v.mode === 'list' && R.tab === 'calls' && calls[R.sel] && calls[R.sel].kind === 'ship') v.keys = KEYS.ship;
    if (REPLIES === 2 && Wr()) v.reader += '   ·   ' + Wr().line();
    if (v.mode === 'letter') {
      var L = letterById(G, R.letter);
      if (L) {
        v.letter = { id: L.id, from: L.from, place: L.place, date: fmtDate(L.t), when: age(L.t, t), subject: L.subject,
                     body: L.body.slice(),
                     choices: (L.choices || []).map(function (c, i) { return { id: c.id, label: c.label, sel: i === (R.choice || 0) }; }),
                     answered: L.answered || null, expired: L.expires != null && t > L.expires,
                     expires: L.expires != null ? (t > L.expires ? 'ended ' + age(L.expires, t) : 'open for ' + span(L.expires - t) + ' more') : null,
                     canCall: !!reachable(G, L.replyTo), keys: KEYS.letter };
        v.keys = KEYS.letter;
      } else v.mode = 'list';
    } else if (v.mode === 'call' && R.call) {
      var c = R.call;
      v.call = { name: c.name, where: c.where, kind: c.kind, lines: c.lines, input: c.input || '',
                 readAs: c.draft ? c.draft.read.readAs : null, pending: !!(c.draft && c.draft.pending),
                 reader: c.draft ? c.draft.reader : readerName(), hints: c.over ? [] : (c.hints || []),
                 over: !!c.over, keys: c.over ? KEYS.over : KEYS.call };
      draftView(v.call, c.draft);
      if (c.thread && !c.over) {
        v.call.transit = transitOf(G, c);
        if (v.call.keys === KEYS.call) v.call.keys = KEYS.mail;
        if (c.draft && isTalk(c, c.draft.read)) {
          v.call.readAs = 'talk, to be answered in their own words';
          if (v.call.unsure) v.call.unsure.say = v.call.unsure.choices.length ? 'or did you mean' : 'send it as it stands';
        }
      }
      v.keys = v.call.keys;
    } else if (v.mode === 'compose' && R.compose) {
      var m = R.compose, tg = m.target, to = null, delay = null;
      if (tg && tg.own) { to = '"' + tg.own.name + '", your own' + (tg.own.starName ? ', at ' + tg.own.starName : ''); delay = shipLag(G, starOf(G, tg.own.star || hereId(G))); }
      else if (tg && tg.entry) { to = styled(tg.entry) + ', ' + (tg.entry.ship || 'ship') + ', ' + (tg.entry.starName || ''); delay = mailDelay(G, starOf(G, tg.entry.star)); }
      v.compose = { step: m.step, code: m.code, text: m.text, to: to, own: !!(tg && tg.own),
                    readAs: m.draft ? m.draft.read.readAs : null, pending: !!(m.draft && m.draft.pending),
                    delay: delay == null ? null : tg.own ? 'she has it in ' + span(delay / 2) + ', her answer is back in ' + span(delay) : 'an answer in about ' + span(delay),
                    prompt: m.step === 'code' ? 'Registration (AB-1234), or a star you know for its relay:'
                          : m.draft ? 'Enter again to send, or keep typing'
                          : tg && tg.own ? 'Your message, or an order (come to me, make for <port>, stand down, hold):' : 'Your message:',
                    keys: KEYS.compose };
      draftView(v.compose, m.draft);
      v.keys = v.compose.keys;
    }
    return v;
  }

  /* Says whether it took the source (slice 1's signature): a kind it
   * does not know, or something that is not a function, is a no. */
  function addSource(kind, fn) {
    if (!SOURCES[kind] || typeof fn !== 'function') return false;
    SOURCES[kind].push(fn); bump(null);
    return true;
  }
  function addNews(fn) { if (typeof fn === 'function') NEWS.push(fn); }
  function addCalendar(fn) { if (typeof fn === 'function') CALENDAR.push(fn); }
  function addRivalTopic(fn) { if (typeof fn === 'function') RIVAL_TOPICS.push(fn); }
  function addAnswer(kind, fn) { if (kind && typeof fn === 'function') ANSWERS[kind] = fn; }
  function builtinAnswers() {
    ANSWERS = {};
    ANSWERS.missed = function (G, L) {
      if (!G.radio) return { ok: false, why: 'Answer it at the radio' };
      var r = callBack(G, L);
      return r.ok ? { ok: true } : r;
    };
    ANSWERS.grudge = function (G, L, choice) {
      if (choice === 'ignore') return { ok: true, say: 'You let it stand.' };
      var H = Hun(), r = H && H.settle ? H.settle(G, null) : { ok: false, why: 'nobody upstairs is angry with you' };
      return r.ok ? { ok: true, say: 'Squared for ' + cr(r.price) + ' cr.' } : { ok: false, why: r.why };
    };
  }
  builtinAnswers();
  /* For tests: forgets every source and seam anyone registered. What is
   * built in (your ships, the captains, the powers, the relays) is not a
   * registered source and stays. */
  function _reset() {
    SOURCES = { inbox: [], calls: [] };
    NEWS = []; CALENDAR = []; RIVAL_TOPICS = []; WRITER = null; LIVE = {}; REPLIES = 0; PENDING = {};
    MODEL = { embed: null, protos: null, name: null, guard: null };
    builtinAnswers();
    GEN++;
  }

  var Radio = {
    /* the window */
    open: open, close: close, key: key, act: act, view: view, addSource: addSource, _reset: _reset,
    /* the mail */
    post: post, inbox: inboxOf, unread: unreadOf, letter: letterById, remove: remove, answer: answer,
    age: age, fmtDate: fmtDate,
    /* calls */
    openCall: openCall, say: sayNow, send: send, hangUp: hangUp, pickUp: pickUp, ring: ring,
    relayFee: relayFee, relayRefusal: relayRefusal, syndicateRefusal: syndicateRefusal, powerRefusal: powerRefusal,
    rows: rowsOf,
    /* the book, registrations, the rival */
    learn: learn, sweep: sweep, regard: regard, lookupReg: lookupReg, sendMessage: sendMessage, letterContext: ownLetterContext,
    mailOrder: mailOrder, nextOrderAt: nextOrderAt, landOrder: landOrder, setOf: setOf, shipLag: shipLag,
    mailDelay: mailDelay, rival: rivalOf, rivalCandidate: rivalCandidate, amendsPrice: amendsPrice,
    sharedEnemy: sharedEnemy,
    /* the reader */
    read: read, embedRead: embedRead, useEmbedder: useEmbedder, preparePrototypes: preparePrototypes,
    readerName: readerName, readerLine: readerLine, useWriter: useWriter, INTENTS: INTENTS, PROTOTYPES: PROTOTYPES, EMBED: EMBED,
    WEIGHTY: WEIGHTY, confirm: confirmDraft, choices: function (G) {
      var R = G && G.radio, h = R && (R.mode === 'compose' ? R.compose : R.call);
      return choicesOf(h && h.draft);
    },
    /* A draft on any holder ({}), as the call and the letter make them:
     * for the tests, which run the phrase sets through it. */
    draft: function (holder, text, context) { return makeDraft(holder, text, context); },
    choose: function (G, n) {
      var R = G && G.radio, h = R && (R.mode === 'compose' ? R.compose : R.call);
      return h ? choose(h, n) : { ok: false, why: 'Nothing is being written' };
    }, said: function (G) { return (G && G.ftl && G.ftl.said) || []; },
    /* knowing a call is waiting */
    waiting: waiting, ringing: ringing, update: update,
    /* mail mode (2026-12-24, a test) */
    setReplies: setReplies, replies: function () { return REPLIES; }, HOLD_S: HOLD_S,
    /* seams */
    addNews: addNews, addCalendar: addCalendar, addRivalTopic: addRivalTopic, addAnswer: addAnswer,
    noteFleet: noteFleet, fillStars: fillStars, systemFor: null,
    /* numbers */
    RELAY_HERE: RELAY_HERE, RELAY_BASE: RELAY_BASE, RELAY_PER_LY: RELAY_PER_LY, RELAY_CAP: RELAY_CAP,
    PRICE_FEE: PRICE_FEE, NEAR_S: NEAR_S, LINK_S: LINK_S, LY_S: LY_S, HOP_LY: HOP_LY, HOP_S: HOP_S, DESK_S: DESK_S, SIGN_FEELING: SIGN_FEELING,
    RIVAL_FEELING: RIVAL_FEELING, RIVAL_SEEN: RIVAL_SEEN, RIVAL_RELEASE: RIVAL_RELEASE,
    RIVAL_FIRST: RIVAL_FIRST, RIVAL_GAP: RIVAL_GAP, TRUCE_S: TRUCE_S, AMENDS_PER: AMENDS_PER,
    RING_S: RING_S
  };
  global.Radio = Radio;
  if (typeof module !== 'undefined' && module.exports) module.exports = Radio;
})(typeof window !== 'undefined' ? window : globalThis);
