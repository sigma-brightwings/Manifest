/* legends.js - the founding story, as people tell it (2026-12-14).
 *
 * Astra, on how the lore should reach the player: "I want these topics to
 * be added to the chat that is overheard, in the bars and on the ship to
 * ship chat screens, because I want ships to be exchanging rumours without
 * me interacting with them."
 *
 * THE STORY (Astra, 2026-12-14). Slipspace was not invented. A long-gone
 * precursor people built it: corridors in a layer under ordinary space,
 * anchored on the gravity wells of stars, which serve as lighthouses. The
 * network is empty. Their wrecks lie on some worlds - AI cores, components,
 * knowledge the Pax Scientifica would give a great deal for.
 *
 *   Lucien Marrow, a drunk, cowardly, slimy billionaire, dived into a star
 *   in a panic and came out at another. History made him a saint; spacers
 *   call him the Lightbringer, and do not mean it kindly.
 *   Barnaby Crane was his co-pilot, and the ship's slave trader.
 *   The first expeditions after him were condemned prisoners, because
 *   nobody knew whether the star would simply vaporise you.
 *   Magistrate Cordelia Vashti signed those warrants.
 *   Wren Okafor was one of the condemned. She came back - with charts, and
 *   with a drive off a precursor wreck that could be reverse-engineered.
 *   The Pax Scientifica (a galactic university) remembers her; almost nobody else does, the way
 *   everybody knows Stalin and few know Trotsky. She is obscured because
 *   the design she brought back, in other hands or made public, would
 *   threaten the powers that hold it: an untracked drive is a stealth
 *   missile.
 *
 * Exception (Astra, later on 2026-12-14): one thread will pay off - a
 * quest line where rumours lead to pieces of Wren's original drive
 * (PLAN.md, "the hunt for Wren's drive"). Not built yet.
 *
 * Guardrail (Astra): not No Man's Sky. No mystic drive that crosses the
 * galaxy on a tonne of hydrogen. So what people SAY here is rumour - some
 * of it contradicts other rumours, and nothing in the game confirms or
 * pays any of it off. That is a decision of Claude's, flagged in the
 * changelog: Astra may want some of it to be findable later.
 *
 * Pure and deterministic: every pick is a hash of who is speaking and
 * when (doctrine 1), no RNG stream is consumed (doctrine 2), nothing is
 * written to G or to saves (doctrine 4). */
(function (global) {
  'use strict';

  /* HOW OFTEN THE BAR TALKS LORE, and it depends on the crowd (Astra,
   * 2026-12-14): "less than fifty percent but more than 20%", and "it
   * should depend on how many people are in the bar". A near-empty bar is
   * mostly quiet talk about the market; a packed one is full of stories.
   * (The chance is per patron; since not everybody says anything, the
   * share of what you HEAR runs higher: about 23% quiet, 44% packed.)
   * The chance a patron tells one runs from LORE_QUIET with QUIET_CROWD or
   * fewer people nearby to LORE_PACKED with PACKED_CROWD or more. Measured
   * share of what you actually overhear is pinned in legends.test.js. */
  var LORE_QUIET = 0.16, LORE_PACKED = 0.33;
  var QUIET_CROWD = 3, PACKED_CROWD = 16;
  /* Patrons arguing with each other (Astra: "patrons arguing with one
   * another over things... or who owes the next round"). Nobody argues in
   * an empty bar; in a packed one, about one pair in three you pass. */
  var ARGUE_PACKED = 0.35, ARGUE_MIN_CROWD = 2;
  var BAND_IN_8 = 1;
  var BAR_IN_8 = 3;   // the old fixed rate, for a caller that gives no crowd

  function crowdF(crowd) {
    if (typeof crowd !== 'number') return 0.5;
    return Math.max(0, Math.min(1, (crowd - QUIET_CROWD) / (PACKED_CROWD - QUIET_CROWD)));
  }
  function loreChance(crowd) {
    if (typeof crowd !== 'number') return BAR_IN_8 / 8;
    return LORE_QUIET + (LORE_PACKED - LORE_QUIET) * crowdF(crowd);
  }
  function argueChance(crowd) {
    if (typeof crowd !== 'number' || crowd < ARGUE_MIN_CROWD) return 0;
    return ARGUE_PACKED * Math.max(0.15, crowdF(crowd));
  }

  /* Each topic: what bar talk sounds like (full sentences, quoted by
   * concourse.js), and what the band sounds like (short, lower case, the
   * way sim.js chatter is written - it is printed after a callsign). */
  var TOPICS = {
    marrow: {
      bar: [
        'Ever been to Last Light? Built at Marrow’s star. Half shrine, half gift shop. They sell Marrow’s whisky and nobody laughs.',
        'Last Light pilgrims drink to the Lightbringer. I drink to the poor sods in his hold.',
        'Marrow was no hero. Drunk as a lord and running from a warrant when he hit that star.',
        'They put up statues to the Lightbringer. My grandmother spat every time she passed one.',
        'Lightbringer. You know who else they called that? Exactly.',
        'Rich men do not dive into stars out of courage. He was scared of a courtroom, not of the sun.',
        'Half the schoolbooks say Marrow planned the plunge. Nobody plans that.'
      ],
      band: [
        'inbound Last Light, pilgrims aboard, mind the gift shop queue',
        'raise a glass to the Lightbringer, the old coward',
        'whoever named a station after Marrow never met a Marrow'
      ]
    },
    crane: {
      bar: [
        'Crane’s Ledger is real. Every name he sold, the price, and where they ended up. Families still pay for pages of it.',
        'Bought a page of Crane’s Ledger once. My great-great-grandmother, it said. Forgery, of course. I kept it anyway.',
        'Ask what was in Marrow’s hold. Ask why Crane was aboard. Nobody likes the answer.',
        'Barnaby Crane kept that ship flying and kept the books on the cargo. The cargo had names.',
        'The first ship through carried people in chains. That is why you never see Crane in the history.',
        'Crane flew it, Marrow got the statue. Story of every ship I ever crewed on.'
      ],
      band: [
        'anybody selling pages of Crane’s Ledger, do not. they are all fakes',
        'hold is clean, nothing of Crane’s in it',
        'heard Crane’s logbook turns up for sale every few years. always a fake'
      ]
    },
    wren: {
      bar: [
        'The record says Wren murdered a magistrate. It does not say what he tried to do to her first. Everybody in that court knew.',
        'Wren had a daughter. Her line says the empires still owe them for the drive. The Okafor Debt, they call it.',
        'Every few years somebody turns up at the Pax with papers saying they are Wren’s heir. The Pax never says no, and never says yes.',
        'Wren Okafor. Say it slow. She is the one who brought the drive back, not Marrow.',
        'They sent her into the star to die and she came back with charts. Charts and a drive.',
        'The Pax lot drink to Wren on the anniversary. Ask one, they go very quiet.',
        'Everybody knows Marrow. Hardly anybody knows Wren. That is not an accident.',
        'My old captain swore Wren’s original drive was never broken up. Swore it on his ship.'
      ],
      band: [
        'fly safe, and fly like the Wren',
        'anybody else hear the Wren’s drive is sitting in a Pax vault somewhere'
      ]
    },
    vashti: {
      bar: [
        'Vashti signed Wren’s warrant herself. Some say she knew exactly what her colleague was, and signed anyway to protect the bench.',
        'They say Vashti pardoned one in every hundred she sent. Quietly. Nobody knows which ones, or why.',
        'If the Vashti Pardons are real, somebody in your family tree walked out of a death cell and never said a word.',
        'Vashti signed them one at a time. Prisoners into the sun, and she called it science.',
        'There is a statue of Cordelia Vashti in a capital somewhere. Pigeons know what to do with it.',
        'A death warrant with a star on it. That is what Vashti handed out.',
        'They say Vashti kept a list of every name she sent through. One came back.'
      ],
      band: [
        'clear of the star, better luck than Vashti’s convicts'
      ]
    },
    precursors: {
      bar: [
        'Nobody built the lanes. We found them. Whoever did is long gone.',
        'Every star is a lighthouse, my teacher said. Somebody had to light them.',
        'Found a wreck once, out past the charts. Older than anything. Nothing living. Sold the coordinates and never went back.',
        'An AI core out of a precursor wreck will buy you a ship. It will also get you hanged.',
        'The Pax pays more for one precursor component than you will make hauling all year.'
      ],
      band: [
        'reading old echoes on the gravimeter here, probably nothing',
        'lane feels rough today. old roads, somebody else’s'
      ]
    },
    lanes: {
      bar: [
        'Fly the Weeping Lane and you might drop out with one more crew than you left with. Nobody remembers signing them on.',
        'The Quiet Fleet: a ship turns up drifting in the lane, crew alive, last month gone from their heads. Lane sickness, the empires say.',
        'The Syndicate loves the Quiet Fleet. Nobody can testify about cargo they do not remember carrying.'
      ],
      band: [
        'not taking the Weeping Lane today, going the long way round',
        'drifter in the lane, crew answering but confused. another Quiet Fleet, maybe'
      ]
    },
    pax: {
      bar: [
        'The Pax knows things it will never print. Ask a Pax fellow about weapons and watch her change the subject.',
        'Half the Pax archive is locked. Not lost. Locked. They decided we cannot be trusted with it.',
        'There is always a Syndicate fixer with a buyer for a Pax data core. Never short of buyers. Short of thieves who come back.',
        'The Pax says it is neutral. Then why does every empire fund a campus?',
        'My cousin cleaned floors at a Pax campus. Said the deepest vault has no door at all.'
      ],
      band: [
        'courier for the Pax inbound, sealed hold, do not ask',
        'heard the Pax archive at the capital got hit again. nothing missing, they say'
      ]
    },
    drive: {
      bar: [
        'The drive they sell you is not the drive Wren brought back. They took the teeth out.',
        'A drive with no beacon is a missile with a cockpit. That is why you will never be sold one.',
        'You think the empires lock up the real design out of greed? Some of it, sure. The rest is fear.',
        'Somebody always claims they have the unlocked drive. Somebody always ends up in the dark.',
        'Faster drive? No. Quieter drive. One nobody can see coming. That is what they are scared of.'
      ],
      band: [
        'beacon on, before anyone asks',
        'saw a ship drop out with no transponder last week. that is how the stories start'
      ]
    }
  };
  var ORDER = ['marrow', 'crane', 'wren', 'vashti', 'precursors', 'drive', 'pax', 'lanes'];

  /* ARGUMENTS: two patrons at it, A then B, sometimes A again. About the
   * story (the rumours contradict each other, so people would), and about
   * the things bars have always argued about. */
  var ARGUMENTS = [
    ['Wren Okafor never existed. The Pax made her up to look good.',
     'My great-grandmother crewed with a woman who flew with Wren. Say that again.'],
    ['Marrow was brave. Drunk, fine. He still went into the star.',
     'He went into the star because the law was behind him. That is not brave, that is cornered.'],
    ['There is no unlocked drive. There never was.',
     'Then why does every empire spend a fortune looking for it?',
     'Because they are idiots. Same as you.'],
    ['Crane was only the pilot. He did not pick the cargo.',
     'He kept the ledger. You do not keep the ledger by accident.'],
    ['Vashti did what had to be done. Somebody had to go first.',
     'Somebody did. Marrow. She did not need to send a thousand more after him.'],
    ['The precursors are not gone. They are just not talking to us.',
     'Then they are rude, and I am still not buying one of their cores.'],
    ['The Pax is right to sit on it. You want every pirate with a planet-cracker?',
     'I want to know what is in there. They do not get to decide what I am allowed to know.'],
    ['Your round.',
     'I bought the last two. You bought one. In March.',
     'March counts.'],
    ['You owe me forty for the berth fee.',
     'Twenty, and you know it.'],
    ['That was my seat.',
     'Has your name on it, does it?'],
    ['My hauler will outrun that bucket of yours any day.',
     'Your hauler could not outrun a tax audit.'],
    ['Who drank my drink?',
     'It was abandoned. Salvage law.',
     'I went to the head!'],
    ['You cheated at cards.',
     'I counted. That is different.'],
    ['Your skipper still owes my skipper for that coupling.',
     'Your skipper broke that coupling.']
  ];
  /* Which story each argument is about (null: just a bar squabble), so the
   * encyclopedia can file what you overheard. Same order as ARGUMENTS. */
  var ARG_TOPIC = ['wren', 'marrow', 'drive', 'crane', 'vashti', 'precursors', 'pax',
                   null, null, null, null, null, null, null];

  /* ---- WHAT YOU HAVE HEARD (2026-12-14) ----------------------------------
   * Astra: anything too long for the encyclopedia card should be "its own
   * page on the encyclopedia that gets built up as you hear rumours". So
   * every lore line has a key, and hearing one - in a bar, an argument or
   * on the band - writes the key into G.heardLore (saved, save.js). The
   * history pages (lore.js) read it back, a line per thing you heard.
   *
   * Keys are topic.kind.index ('wren.bar.2'), so rewording a line keeps
   * the player's progress and reordering one does not lose it silently
   * from anybody but a tester. */
  var KEY_OF = {}, TEXT_OF = {};
  ORDER.forEach(function (t) {
    ['bar', 'band'].forEach(function (kind) {
      TOPICS[t][kind].forEach(function (text, i) {
        var k = t + '.' + kind + '.' + i;
        KEY_OF[text] = k; TEXT_OF[k] = text;
      });
    });
  });
  ARGUMENTS.forEach(function (lines, i) {
    if (!ARG_TOPIC[i]) return;
    var k = ARG_TOPIC[i] + '.argue.' + i;
    KEY_OF[lines[0]] = k;
    TEXT_OF[k] = lines.map(function (l) { return '\u201c' + l + '\u201d'; }).join(' ');
  });

  /* Note that the player heard `text`. True if it was a lore line. */
  function note(G, text) {
    var k = KEY_OF[text];
    if (!G || !k) return false;
    G.heardLore = G.heardLore || {};
    G.heardLore[k] = 1;
    return true;
  }

  /* What the player has heard about `topic`, in the order the topic lists
   * it (bar talk, then the band, then arguments), and how much there is. */
  function heard(G, topic) {
    var got = (G && G.heardLore) || {}, out = [], total = 0;
    ['bar', 'band', 'argue'].forEach(function (kind) {
      Object.keys(TEXT_OF).forEach(function (k) {
        var bits = k.split('.');
        if (bits[0] !== topic || bits[1] !== kind) return;
        total++;
        if (got[k]) out.push(TEXT_OF[k]);
      });
    });
    return { lines: out, total: total };
  }

  function hash(s) {
    var RNG = global.RNG;
    if (RNG && RNG.hashString) return RNG.hashString(s) >>> 0;
    /* FNV-1a, for running without rng.js loaded. */
    var h = 2166136261;
    for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }

  function pickFrom(kind, key) {
    var h = hash('legends|' + kind + '|' + key);
    var topic = TOPICS[ORDER[h % ORDER.length]];
    var list = topic[kind];
    return list[(h >>> 8) % list.length];
  }

  /* A line a person in a bar might say, or null if they have other things
   * on their mind. `key` must be stable for the speaker (a person id);
   * `crowd` is how many people are about (optional). */
  function barLine(key, crowd) {
    if ((hash('legends?|bar|' + key) % 1000) / 1000 >= loreChance(crowd)) return null;
    return pickFrom('bar', key);
  }

  /* Two people arguing, or null. Returns the lines in order, each marked
   * with who says it (0 = the first person, 1 = the second). Keyed on the
   * pair, either way round, so the same two people have the same row. */
  function argument(keyA, keyB, crowd) {
    var pair = keyA < keyB ? keyA + '|' + keyB : keyB + '|' + keyA;
    var h = hash('legends?|argue|' + pair);
    if ((h % 1000) / 1000 >= argueChance(crowd)) return null;
    var lines = ARGUMENTS[(h >>> 10) % ARGUMENTS.length];
    return lines.map(function (text, i) { return { who: i % 2, text: text }; });
  }

  /* A line for the ship-to-ship band, or null. `key` should already carry
   * the chatter window, so a ship changes topic when it changes line. */
  function bandLine(key) {
    if (hash('legends?|band|' + key) % 8 >= BAND_IN_8) return null;
    return pickFrom('band', key);
  }

  function all(kind) {
    var out = [];
    ORDER.forEach(function (k) { out = out.concat(TOPICS[k][kind] || []); });
    return out;
  }

  var Legends = { barLine: barLine, bandLine: bandLine, argument: argument, all: all,
                  note: note, heard: heard, ORDER: ORDER, KEY_OF: KEY_OF,
                  TOPICS: TOPICS, ARGUMENTS: ARGUMENTS,
                  loreChance: loreChance, argueChance: argueChance,
                  BAR_IN_8: BAR_IN_8, BAND_IN_8: BAND_IN_8,
                  QUIET_CROWD: QUIET_CROWD, PACKED_CROWD: PACKED_CROWD };
  global.Legends = Legends;
  if (typeof module !== 'undefined' && module.exports) module.exports = Legends;
})(typeof window !== 'undefined' ? window : globalThis);
