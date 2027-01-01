/* missions.js — contracts, deadlines, and what the factions think of you.
 *
 * A mission board is a pure function of (port, time window), the same trick
 * the whole universe runs on: the offers at Halden Dock this week are the
 * offers at Halden Dock this week, whether you looked yesterday or not, and
 * two visits in the same window see the same board. Accepting one copies it
 * into the player's contract list, which is real mutable state — the board
 * is procedural, your obligations are yours.
 *
 * Three shapes of work, all of them the game's existing systems wearing a
 * pay grade:
 *
 *   HAUL     freight is loaded aboard; deliver it to a named port in this
 *            system by the deadline.
 *   COURIER  a sealed parcel to another STAR — any port there counts. Pays
 *            like it sounds, because the deadline includes a jump.
 *   DISPOSAL reactor waste nobody wants, to a port that can take it. The
 *            dirty-work premium on top of the waste economy that exists.
 *
 * Failure is real: miss a deadline and the contract fails on its own — the
 * fine comes out of your account and the faction remembers. The cargo stays
 * in your hold, because it is physically there and the universe does not
 * repossess by magic; selling a failed contract's freight is between you
 * and your standing.
 */
(function (global) {
  'use strict';

  var RNG = global.RNG, V = global.V;

  var WINDOW = 2 * 86400;          // seconds per board refresh
  var HAUL_DEADLINE = 3 * 86400;
  var COURIER_DEADLINE = 10 * 86400;
  var STANDING_WIN = { haul: 3, courier: 5, disposal: 4, passage: 4 };
  var STANDING_LOSS = 7;

  /* ---- DAWDLING (2026-11-13) --------------------------------------------
   * Past LATE_FROM of the window you signed for, arriving starts to cost
   * standing, rising to the full figure at the deadline itself. Freight
   * dawdled on cancels what the job earned you; people dawdled on costs
   * nearly what failing would, because they were sitting in a cabin the
   * whole time and they will say so.
   *
   * It is deliberately generous. Most windows are days wide for trips that
   * take hours, so 70% of one is not "a bit slow" - it is a contract you
   * forgot about. A pilot who flies the job when he takes it will never
   * see this, which is the point. */
  var LATE_FROM = 0.70;
  var LATE_FREIGHT = 3, LATE_SOULS = 6;

  /* 0 when the delivery was timely, rising to 1 at the deadline. */
  function dawdle(m, t) {
    if (!m || !(m.took >= 0) || !(m.deadline > m.took)) return 0;
    var used = (t - m.took) / (m.deadline - m.took);
    if (!(used > LATE_FROM)) return 0;
    return Math.max(0, Math.min(1, (used - LATE_FROM) / (1 - LATE_FROM)));
  }

  /* Charge for it, and SAY so - a penalty the player cannot see coming is
   * just a bug with a reason. Returns what it cost, 0 for a timely run. */
  function chargeDawdle(G, m, t, hooks) {
    var f = dawdle(m, t);
    if (!(f > 0)) return 0;
    var souls = (m.souls || 0) > 0;
    var cost = Math.round(f * (souls ? LATE_SOULS : LATE_FREIGHT));
    if (!(cost > 0)) return 0;
    bumpStanding(G, m.faction, -cost);
    var days = Math.floor((t - m.took) / 86400);
    var how = souls
      ? (m.souls === 1 ? 'Your passenger was aboard' : 'Your passengers were aboard') +
        ' ' + (days >= 1 ? days + (days === 1 ? ' day' : ' days') : 'most of the window') +
        ' - they have said so'
      : 'Delivered with the window nearly out';
    if (hooks && hooks.say) hooks.say(how + '  ·  standing -' + cost, 6);
    jot(G, 'mission', how + ' (' + (m.toName || 'destination') + '): standing -' + cost);
    return cost;
  }
  var FINE_FRACTION = 0.5;
  /* WHAT A CARGO CONTRACT PAYS, against what the market pays (2026-11-04).
   * The fees below are flat tables, not prices, so the economy retune
   * (economy.js VALUE_REF) did not touch them — and that was itself a
   * change: a good trade run fell to about a third of what it was (103k ->
   * 31k, median best in-system run on a Talon) and Halloway's first run to
   * about two fifths (3,338 -> 1,265), so a contract kept whole was worth
   * two and a half to three times as much NEXT TO trading as it had been.
   * Measured on forty home systems over three board windows: a haul pays
   * 696 median, a courier parcel 3,309, and a Talon's hold of in-system
   * hauls about 3,500 against a 3,200 cr pilot's first trade run of 1,265.
   * (The same day the hard purse went to 7,000 and that first run back to
   * 2,940 median; the hauls were left at 0.75 — capital-free work stays
   * worth having beside it, and nothing about a contract changed.)
   *
   * 0.75, not the 0.35 that would restore the old ratio, ON PURPOSE. The
   * retune hit the hard start hardest, and capital-free work is what a
   * pilot with no capital lives on: so contracts come down a quarter and
   * stay the stronger option for the first few days, which is the right
   * way round — they fade as your money grows, because a funded hold
   * trading clears ten times a hold of hauls. Passage (it needs a 14,500 cr
   * habitation unit, so it is not starter work) and the navy's licensed
   * fuel haul (priced as a share of the slug's list price) are left alone. */
  var CARGO_PAY = 0.75;

  /* The courier parcel is a commodity the market has never heard of: it can
   * sit in the hold and be jettisoned like anything else, but no port lists
   * it, so it cannot be sold — only delivered or thrown away. */
  function registerParcel() {
    var Eco = global.Economy;
    if (Eco && !Eco.BY_ID.parcel) {
      Eco.BY_ID.parcel = { id: 'parcel', name: 'Sealed courier parcel', base: 0, tier: 0 };
    }
    /* An island's mail (mailOffers), the same kind of unsellable freight. */
    if (Eco && !Eco.BY_ID.mail) {
      Eco.BY_ID.mail = { id: 'mail', name: 'Mail sacks', base: 0, tier: 0 };
    }
  }

  /* ---- what is in the sealed parcel (2026-11-01) --------------------------
   * PLAN.md Phase 10. Until today the parcel was a token: one tonne of
   * nothing so completeAtDock had something to check. Now it has contents,
   * hashed off the contract's id in its own substream ('parcel|<id>'), so
   * it is decided once, owned, and not a die you can reload.
   *
   * Most of it is mundane and specific. Some of it is not, and the board
   * says so honestly but never in words: the fee, the client, the tone and
   * the destination all lean the same way as the odds. That correlation is
   * the mechanic. If a nervous client and a fat fee did not actually mean
   * dirtier parcels, players would learn to ignore both inside an hour.
   *
   * The dirty contents name a real contraband commodity, so customs grades
   * them with the same severity ladder as anything else in a hold. */
  var PARCEL_CLEAN = [
    { id: 'deeds', name: 'Legal instruments under seal' },
    { id: 'samples', name: 'Medical samples in a cold case' },
    { id: 'part', name: 'A machine part nobody would trust to general freight' },
    { id: 'seed', name: 'Seed stock, in numbered vials' },
    { id: 'core', name: 'A data core' },
    { id: 'ashes', name: 'Somebody\u2019s ashes' },
    { id: 'letters', name: 'Letters, a great many of them' },
    { id: 'heirloom', name: 'A family heirloom, insured beyond its worth' }
  ];
  var PARCEL_DIRTY = [
    { id: 'narc', name: 'Narcotics, vacuum-packed', cid: 'narcotics' },
    { id: 'buds', name: 'Gold buds, pressed into bricks', cid: 'goldbuds' },
    { id: 'arms', name: 'Restricted arms, broken down for transit', cid: 'arms' }
  ];
  /* The odds a parcel is dirty. Each term is a fact the player can read
   * off the board before signing:
   *   - the fee's place in the courier band (payPressure): nothing below
   *     the middle, rising steeply to the top. A mid-band fee is clean
   *     very nearly always, which is what keeps this from being a coin flip
   *     that ruins a run with no warning.
   *   - the destination's owner. PLAN.md asked for its crime score, but
   *     reading that means generating the far system, a full generation
   *     per board. Syndicate or pirate ownership is on the star map, is
   *     what MAKES a system lawless (galaxy.js, assignPockets), and costs
   *     nothing.
   *   - the crime of the system you are signing in.
   * Measured with tools/measure-parcels.cjs (8 seeds, ~24,000 courier
   * offers): dirty 14% overall; 1.8% for a fee below the middle of the
   * band, to lawful ground, out of a system at crime 50 or under; 29% in
   * the top quarter of the band; 31% bound for Syndicate or pirate ground;
   * 47% for both at once. */
  var PARCEL_BASE = 0.015;
  var PARCEL_FEE = 0.34;
  var PARCEL_HELD = 0.2;
  var PARCEL_CRIME = 0.1;
  function parcelOdds(offer, f) {
    var p = PARCEL_BASE;
    var pp = payPressure(offer);
    if (pp !== null && pp > 0.5) p += PARCEL_FEE * Math.pow((pp - 0.5) / 0.5, 1.5);
    if (f && f.destHeld) p += PARCEL_HELD;
    if (f && f.crime !== null && f.crime > 50) p += PARCEL_CRIME * (f.crime - 50) / 50;
    return Math.min(0.75, p);
  }
  function parcelContents(offer, f) {
    var r = new RNG('parcel|' + offer.id);
    var dirty = r.next() < parcelOdds(offer, f);
    var c = r.pick(dirty ? PARCEL_DIRTY : PARCEL_CLEAN);
    return { id: c.id, name: c.name, cid: c.cid || null, dirty: dirty };
  }
  /* A courier client or a tone line is SHADY or it is not, and which one
   * the board shows is drawn to agree with the contents more often than
   * not: a dirty parcel comes from a shady voice 7 times in 10, a clean
   * one 1 time in 8. Never certain either way, so the voice is a tell and
   * not an answer. */
  var SHADY_CLIENT = ['A quiet man', 'Someone who did not give a name',
                      'A clerk who kept checking the door'];
  var PROPER_CLIENT = ['A legal office', 'A shipping agent', 'A station registrar',
                       'A woman with a courier bond and no small talk', 'An estate solicitor'];
  var SHADY_TONE = ['No questions, and none expected.', 'Discretion is most of the fee.',
                    'You are being paid to not be curious.'];
  var PROPER_TONE = ['Sealed, and it stays sealed.', 'Hand it over intact and that is that.',
                     'The seal is their word, not yours.'];

  function windowIndex(t) { return Math.floor(t / WINDOW); }

  /* ---- WHAT A LEG IS WORTH (2026-11-12) ----------------------------------
   * Astra: "missions pay far less than a typical cargo run and piracy
   * would be incentivized for this reason ... make the least just under
   * 1000 cr and the average around 1700 - less than a thousand for a
   * mission which can be completed by travelling less than 10,000 km?"
   *
   * WHAT THE MEASUREMENT FOUND, across 4,495 offers off 350 boards: the
   * board was not uniformly cheap. Couriers ran a median of 2,484,
   * passage 2,515, the new short hops 2,989 - and HAULS a median of 528,
   * a fifth of everything else, while being 1,688 of the 4,495 offers.
   * So a board looks cheap because the commonest thing on it is.
   *
   * And the reason was the same bug the short hops had this morning,
   * which I should have seen was general: a haul was priced on TONNAGE
   * ALONE. Six decades of leg length, and the median fee went DOWN:
   *
   *     0-10k km   1930      1-10M km    882
   *     10-100k    1282      10-100M     828
   *     100k-1M     880      100M+       838
   *
   * Three hundred million kilometres paid less than thirty thousand.
   *
   * SO: a call-out fee, the tonnage, and a term in the leg - sublinear,
   * because you would be crossing the system anyway and the cruise drive
   * eats the long ones, so a hundred million km is not worth ten times a
   * ten million km leg. Fitted against every port pair in twenty-six
   * systems to land on her numbers: a floor of 950 and a median of 1,684.
   *
   * THE DISTANCE IS TAKEN AT THE WINDOW'S OPENING, not at the hour you
   * happen to be reading the board. The bodies are moving; a fee that
   * drifted while you looked at it would make the board a thing you
   * cannot come back to, which is the one property it has always had. */
  var LEG_BASE = 680;            // for turning up at all
  var LEG_PER_T = 28;            // for the hold it costs you
  var LEG_DIST = 52;             // per root-hour of the round trip
  var LEG_FLOOR = 950;           // Astra's "just under 1000"
  var LEG_SHORT_KM = 10000;      // ... and the only place allowed below it
  var LEG_SPEED_KM_S = 420;      // a loaded hull, cruising, as a planner

  function legHours(km) {
    if (!(km > 0)) return 2;
    return Math.max(2, (km / LEG_SPEED_KM_S) / 3600 * 2 + 2);
  }

  function legKm(from, to, sys, t) {
    var Sim = global.Sim, V = global.V;
    if (!Sim || !V || !from || !to) return 0;
    /* The window's opening, so the number does not move while you read. */
    var at = t - (t % WINDOW);
    try {
      return V.dist(Sim.bodyPosition(from, sys, at), Sim.bodyPosition(to, sys, at));
    } catch (e) { return 0; }
  }

  /* A fare that is not a short hop still has to be worth untying for. */
  function legFloor(pay, from, to, sys, t) {
    var km = legKm(from, to, sys, t);
    return Math.round(km < LEG_SHORT_KM ? pay : Math.max(LEG_FLOOR, pay));
  }

  function legFee(from, to, sys, t, tonnes, rng, perT) {
    var km = legKm(from, to, sys, t);
    var raw = LEG_BASE + tonnes * (perT === undefined ? LEG_PER_T : perT) +
              LEG_DIST * Math.sqrt(legHours(km));
    raw *= rng ? rng.range(0.92, 1.12) : 1;
    /* Under ten thousand kilometres is the one errand that may pay less
     * than the floor, because it is barely a trip. */
    return Math.round(km < LEG_SHORT_KM ? raw : Math.max(LEG_FLOOR, raw));
  }

  /* Ports in this system that will take waste — the disposal mission needs
   * a legal destination before it can be offered. */
  function wasteTakers(sys, t) {
    var Eco = global.Economy;
    var out = [];
    for (var i = 0; i < (sys.ports || []).length; i++) {
      var p = sys.ports[i];
      if (!p.market) continue;
      var q = Eco.price(p, 'waste', t);
      if (q && q.sell !== null && q.sell >= 0) out.push(p);
    }
    return out;
  }

  /* ---- what the board says ----------------------------------------------
   * Two fields, and the split is the whole discipline:
   *
   *   text  the one line on the board. WHAT the job is. Terse, factual,
   *         capped at TEXT_MAX so a board stays scannable however baroque
   *         later mission types become.
   *   desc  WHO is asking and WHY, read on demand behind a button.
   *
   * The long half is assembled from a pool of fragments joined by rules,
   * and there is exactly one rule that keeps it from producing nonsense:
   *
   *     THE GRAMMAR MAY ONLY COMBINE FRAGMENTS THAT DESCRIBE STATE THE
   *     MISSION ACTUALLY HAS.
   *
   * Every slot is either a real value off the offer — the destination, the
   * commodity, the tonnage, the fee — or connective tissue from a pool
   * where every entry is true of every mission of that type. So the worst
   * case is a sentence that reads a little oddly. A sentence that describes
   * a job the player cannot do is structurally impossible, which is the
   * only failure that would actually matter.
   *
   * Fragments are drawn from the offer's OWN seeded stream, never from the
   * board's rng: a board must read the same when you come back to it, and
   * this must not consume a draw that offer generation was relying on. */
  var TEXT_MAX = 240;

  /* The headline gets a far tighter budget than the cap, because the cap is
   * a safety net and this is the actual readable width. The board clips at
   * roughly eighty characters and the ACTIVE CONTRACTS column at about
   * fifty, so a headline that spends its whole allowance is a headline
   * nobody reads the end of. Decorations are added only while they fit, in
   * priority order, and the CORE is never touched — see `headline`. */
  var HEAD_BUDGET = 64;

  /* ---- the pools ---------------------------------------------------------
   * Connective tissue ONLY. Every entry in every pool is true of EVERY
   * mission of that type, which is what lets the pools grow without the
   * grammar getting cleverer: a bad draw reads oddly and cannot lie.
   *
   * Anything that is NOT true of every mission of its type does not belong
   * here — it belongs in the fact-driven fragments below, which are chosen
   * by reading the world rather than by rolling dice. */
  var CLIENT = {
    haul: ['A factor', 'A shipping agent', 'A warehouse clerk',
           'A consortium buyer', 'A dock supervisor', 'A freight broker',
           'A co-operative steward', 'An outbound loadmaster',
           'A woman running her father’s dock', 'A bonded warehouseman'],
    courier: ['A quiet man', 'A legal office', 'A shipping agent',
              'Someone who did not give a name', 'A station registrar',
              'A woman with a courier bond and no small talk',
              'An estate solicitor', 'A clerk who kept checking the door'],
    disposal: ['The reactor supervisor', 'A waste contractor',
               'The site foreman', 'An environmental officer',
               'A decommissioning crew chief', 'The containment officer'],
    smuggle: ['A man who does not blink', 'A dock hand with a second job',
              'Somebody the harbourmaster has not met',
              'A voice on an unlisted channel']
  };
  var TONE = {
    haul: ['Standard terms.', 'Nothing unusual about it.',
           'Paid on delivery, as always.', 'Routine work, honestly priced.',
           'No surprises in the paperwork, and none expected in the hold.',
           'They have shipped this way for years.'],
    courier: ['No questions, and none expected.', 'Sealed, and it stays sealed.',
              'Discretion is most of the fee.', 'Hand it over intact and that is that.',
              'You are being paid to not be curious.',
              'The seal is their word, not yours.'],
    disposal: ['Licensed disposal only.', 'The paperwork follows the cargo.',
               'Do not be clever about where it ends up.',
               'Somebody checks. Somebody always checks.',
               'It is legal, it is filthy, and it pays like both.'],
    smuggle: ['Nobody signs anything.', 'If it is found, it was never theirs.',
              'The fee is for the risk, not the distance.']
  };
  var PRESSURE = ['They are not in a hurry, but the board clears at the deadline.',
                  'Sooner is better than later.',
                  'The deadline is real; the fine for missing it is realer.',
                  'They have asked twice already.',
                  'Late is the same as never, as far as the fee is concerned.',
                  'The clock started when you read this.'];

  /* Headline verbs, per type. The courier's carry the article because its
   * core is a bare noun phrase ("sealed parcel to the Vega system"). */
  var VERB = {
    haul: ['Run', 'Lift', 'Shift', 'Move', 'Carry'],
    disposal: ['Clear', 'Take', 'Haul off'],
    courier: ['Carry a', 'Run a', 'Hand-carry a'],
    smuggle: ['Move', 'Quietly shift']
  };
  var URGENT = ['Urgent:', 'Priority:', 'Rush:'];

  var DISTANCE_NOTE = ['It is {ly} out, and they know what that costs.',
                       '{ly} of lane, most of it empty.',
                       '{ly} away — the deadline allows for a jump and not much else.'];
  var LAWLESS_NOTE = ['The run goes through space where the law is a suggestion.',
                      'Nobody out that way is very interested in paperwork.',
                      'It is not policed space. Price that in yourself.'];

  /* ---- facts the world already knows -------------------------------------
   * Every field here is read off state the offer or the world ALREADY has,
   * which is what makes the richer prose safe: the grammar still only
   * combines fragments that describe state the mission actually has, and
   * these are simply more of that state than `describe` used to bother with.
   *
   * This is the starport-signage principle applied to prose — the boards
   * advertise what a port genuinely exports, and a contract should describe
   * the job the economy genuinely has.
   *
   * Two field traps, both silent if you get them wrong and both already
   * recorded against the dressing work: the role id lives on
   * `port.market.role`, NOT `port.role`; and economy.js keeps `ROLE_BY_ID`
   * private, so `roleName` off the market is the only lookup available here.
   *
   * `ctx` is optional and every field degrades to null. boardAt hands one
   * over per offer; a caller that does not (arcs.js used not to) still gets
   * a correct, plainer sentence rather than an exception. */
  function factsFor(offer, ctx) {
    ctx = ctx || {};
    var Eco = global.Economy;
    var com = (Eco && Eco.BY_ID) ? Eco.BY_ID[offer.cid] : null;
    var f = {
      commodity: com ? com.name : offer.cid,
      contraband: !!(com && com.contraband),
      roleName: null, role: null, dev: null,
      surface: false, underground: false,
      wantsIt: false, shortThere: false, glutHere: false,
      crime: null, lyAway: null, destHeld: null
    };

    var dst = ctx.toPort;
    if (dst) {
      f.surface = !!dst.surface;
      f.underground = !!dst.underground;
      /* A sea platform (2026-11-02): out on the open water, and the
       * board says so, the way it names a buried bay. */
      f.sea = !!dst.seaPlatform;
      if (dst.market) {
        f.role = dst.market.role || null;
        f.roleName = dst.market.roleName || null;
        f.dev = dst.market.dev;
        var drow = dst.market.rows ? dst.market.rows[offer.cid] : null;
        if (drow) {
          f.wantsIt = !!drow.importer || drow.cons > drow.prod * 1.15;
          f.shortThere = drow.cons > drow.prod * 1.6;
        }
      }
    }
    var src = ctx.fromPort;
    if (src && src.market && src.market.rows) {
      var srow = src.market.rows[offer.cid];
      if (srow) f.glutHere = srow.prod > srow.cons * 1.6;
    }
    if (ctx.sys && ctx.sys.crimeScore !== undefined) f.crime = ctx.sys.crimeScore;
    /* Whose ground the far star is, when it is the Syndicate's or a pirate
     * band's: a true fact on the star map, and one of the parcel's tells. */
    if (ctx.toFac && (ctx.toFac.outlaw || ctx.toFac.parentId === 'outlaw')) f.destHeld = ctx.toFac.name;
    if (ctx.here && ctx.toStar && global.Galaxy && global.Galaxy.distance3) {
      var d = global.Galaxy.distance3(ctx.here, ctx.toStar);
      if (d > 0) f.lyAway = d;
    }
    return f;
  }

  /* The destination, named as specifically as the world allows — and it
   * ALWAYS contains `offer.toName` verbatim, because the suite checks that
   * the prose names the real destination and because that property is the
   * whole reason this grammar is allowed to exist. */
  function placePhrase(offer, f) {
    var name = offer.toName;
    if (offer.type === 'courier') return 'the ' + name;   // toName is "<star> system"
    if (f.underground) return 'the underground bay at ' + name;
    if (f.sea) return 'the sea platform at ' + name;
    /* 'orbital' is the role a port gets when it has no particular role —
     * PORT_ROLES gives it an empty bias list — so naming it says nothing
     * and merely lengthens every second sentence on the board. Every other
     * role is a real fact about what the place does. */
    if (f.roleName && f.role !== 'orbital') {
      return 'the ' + String(f.roleName).toLowerCase() + ' at ' + name;
    }
    return name;
  }

  /* Why this cargo is moving, when the economy has an actual answer. Null
   * when it does not — a sentence is better omitted than invented.
   *
   * `glutHere` is deliberately NOT used for a haul, and the reason is worth
   * writing down because the first draft did use it and it read badly at
   * once. boardAt only offers a haul in a good the origin EXPORTS, so "this
   * dock has more of it than it can use" is true of every haul ever offered
   * — a tautology dressed as insight, printed on two thirds of the board.
   * The same test that keeps a pool entry honest applies here: a fragment
   * that is true of every mission of its type carries no information. A
   * shortage at the far end is not automatic, so that one stays. */
  function reasonPhrase(offer, f) {
    if (offer.type === 'courier') return null;
    if (offer.type === 'passage' && offer.reason) return offer.reason;   // the holiday trade says why
    /* The link buoy's fuel (2026-12-31): the offer says what fails and
     * what that breaks, in a sentence of its own (see the uplink offer in
     * boardAt for why it is here and not only in the headline). */
    if (offer.relayLapse && offer.reason) return offer.reason;
    if (offer.type === 'disposal') {
      return f.role === 'reprocessing'
        ? 'They hold the licence for it, and nobody nearer does.' : null;
    }
    if (offer.type === 'smuggle' && f.glutHere) {
      // Black-market goods are not sourced from an exporter, so a glut here
      // is a real and unusual fact rather than the definition of the job.
      return 'There is more of it on this dock than anyone will admit to.';
    }
    if (f.shortThere) return 'They are running short of it, and the price there shows it.';
    if (f.wantsIt) return 'They buy more of it than they make.';
    return null;
  }

  /* How far up its own pay band this offer sits, 0..1, or null for a type
   * with no band to compare against. This is a REAL tell and it is meant to
   * be one: a fee at the top of the band is the game saying something is
   * unusual about the job without ever lying about what. */
  function payPressure(offer) {
    var lo, hi;
    if (offer.type === 'haul') { lo = offer.tonnes * 28 + 250; hi = offer.tonnes * 55 + 250; }
    else if (offer.type === 'disposal') { lo = offer.tonnes * 60; hi = offer.tonnes * 95; }
    else if (offer.type === 'courier') { lo = 1800; hi = 4800; }
    else return null;
    if (!(hi > lo)) return null;
    return Math.max(0, Math.min(1, (offer.pay - lo) / (hi - lo)));
  }

  /* A short true tail, or nothing. Disposal is excluded because its core
   * already says "reactor waste" and the row is already amber.
   *
   * No '— surplus here' tail, for the same reason `reasonPhrase` refuses
   * the matching sentence: a haul is always sourced from an exporter, so
   * the tail would print on nearly every row and stop meaning anything.
   * A headline decoration has to be worth the width it takes. */
  function headTail(offer, f) {
    if (offer.type === 'disposal' || offer.type === 'courier') return null;
    if (f.shortThere) return '— they are short';
    if (f.underground) return '— underground bay';
    if (f.sea) return '— sea platform';
    return null;
  }

  /* ---- the headline generator --------------------------------------------
   *   [URGENCY] [VERB] <core> [— TAIL]
   *
   * The CORE is supplied by whoever built the offer and is never edited: it
   * carries the tonnage, the commodity and the destination, which are the
   * three things a headline exists to say. Everything else is a decoration
   * that has to earn its place in the budget, and the budget is checked
   * against the assembled string rather than guessed at per fragment.
   *
   * All three draws happen up front, before any of the fit tests, so that
   * adding or reordering a decoration later cannot shift the stream and
   * silently reword every board in the galaxy. */
  function headline(offer, f) {
    var r = new RNG('head|' + offer.id);
    var pool = VERB[offer.type];
    var verb = pool ? r.pick(pool) : null;
    var urgent = r.pick(URGENT);
    var tail = headTail(offer, f);

    var s = offer.core ||
            (offer.tonnes + 't ' + f.commodity + ' to ' + offer.toName);
    if (verb && (verb + ' ' + s).length <= HEAD_BUDGET) s = verb + ' ' + s;
    var p = payPressure(offer);
    if (p !== null && p >= 0.72 && (urgent + ' ' + s).length <= HEAD_BUDGET) {
      s = urgent + ' ' + s;
    }
    if (tail && (s + ' ' + tail).length <= HEAD_BUDGET) s = s + ' ' + tail;
    return s;
  }

  /* The long form. Assembled from sentences rather than one template per
   * type, so a fact that has nothing to say simply contributes nothing. */
  function describe(offer, f) {
    f = f || factsFor(offer, null);
    var r = new RNG('desc|' + offer.id);
    var who = r.pick(CLIENT[offer.type] || CLIENT.haul);
    var tone = r.pick(TONE[offer.type] || TONE.haul);
    var push = r.pick(PRESSURE);
    var far = r.pick(DISTANCE_NOTE);
    var lawless = r.pick(LAWLESS_NOTE);
    var where = placePhrase(offer, f);
    var goods = String(f.commodity || offer.cid).toLowerCase();
    var out = [];

    if (offer.type === 'courier') {
      /* The voice agrees with the contents, more often than not. Its own
       * substream, and AFTER the draws above, so no other line moves. */
      if (offer.contents) {
        var rv = new RNG('parcelvoice|' + offer.id);
        var shady = rv.next() < (offer.contents.dirty ? 0.7 : 0.125);
        who = rv.pick(shady ? SHADY_CLIENT : PROPER_CLIENT);
        tone = rv.pick(shady ? SHADY_TONE : PROPER_TONE);
      }
      out.push(who + ' at ' + offer.fromName +
               ' wants a sealed parcel carried to ' + where + '.');
      if (f.lyAway !== null) out.push(far.replace('{ly}', f.lyAway.toFixed(1) + ' ly'));
      if (f.destHeld) out.push('That is ' + f.destHeld + ' ground.');
    } else if (offer.type === 'disposal') {
      out.push(who + ' at ' + offer.fromName + ' has ' + offer.tonnes +
               ' tonnes of reactor waste to move to ' + where +
               ', and is paying to make it somebody else’s problem.');
    } else if (offer.type === 'smuggle') {
      out.push(who + ' at ' + offer.fromName + ' has ' + offer.tonnes + ' tonnes of ' +
               goods + ' that never went onto a manifest, bound for ' + where + '.');
    } else if (offer.type === 'passage') {
      /* People, not freight: a passage has souls, no tonnes and no cid, so
       * the haul sentence below would read "0 tonnes of null". */
      out.push(who + ' at ' + offer.fromName + ' needs passage for ' +
               offer.souls + (offer.souls === 1 ? ' person' : ' people') +
               ' to ' + where + '.');
    } else if (offer.warLine) {
      /* Wanted here, and nobody has it: the other way round to a haul. */
      out.push(offer.fromName + ' wants ' + offer.tonnes + ' tonnes of ' + goods + ' for the war, and has none to send.');
      if (offer.reason) out.push(offer.reason);
      out.push('Settled at this dock, once they are in your hold.', 'Fee ' + offer.pay + ' cr on arrival.');
      return out.join(' ');
    } else {
      out.push(who + ' at ' + offer.fromName + ' has ' + offer.tonnes + ' tonnes of ' +
               goods + ' bound for ' + where + ' and no hull to put it in.');
    }

    var why = reasonPhrase(offer, f);
    if (why) out.push(why);
    out.push(tone);
    if (f.crime !== null && f.crime >= 62) out.push(lawless);
    if (offer.campaign) out.push('This is faction business, and they will remember how it goes.');
    out.push(push);
    out.push('Fee ' + offer.pay + ' cr on arrival.');
    return out.join(' ');
  }

  /* Applied to every offer as it is built, so no mission type can ship
   * without both fields or with a headline that runs off the board.
   *
   * An offer that arrives with its own `text` keeps it — that is how
   * arcs.js prefixes a chapter hook onto a cast step. Everything else gets
   * a generated headline from its `core`. */
  function finish(offer, ctx) {
    var f = factsFor(offer, ctx);
    /* A board courier's parcel gets its contents here, where the facts
     * that weight them are in hand. A campaign chapter's does not: its
     * parcel belongs to the chain's story, not to this table. */
    if (offer.type === 'courier' && !offer.campaign && offer.contents === undefined) {
      offer.contents = parcelContents(offer, f);
    }
    if (!offer.text) offer.text = headline(offer, f);
    if (offer.text.length > TEXT_MAX) {
      offer.text = offer.text.slice(0, TEXT_MAX - 1) + '…';
    }
    if (!offer.desc) offer.desc = describe(offer, f);
    return offer;
  }

  /* The board. Deterministic in (port, window); the accepted/done sets are
   * the only thing that makes two lookups differ, and they are the
   * player's doing. */
  function boardAt(port, sys, galaxy, here, t, G) {
    if (!port || !port.market) return [];
    var Eco = global.Economy;
    var win = windowIndex(t);
    var rng = new RNG('missions|' + port.id + '|' + win + '|' + sys.seed);
    var offers = [];
    /* Index-aligned with `offers`. Carries the port and system objects the
     * prose reads its facts off, so nothing has to be stashed on the offer
     * itself and no live reference can leak into a signed contract or a
     * save. A branch that forgets to push one degrades to plainer text
     * rather than throwing, which is the right way for this to fail. */
    var ctxs = [];
    var others = (sys.ports || []).filter(function (p) { return p !== port && p.market; });
    var takers = wasteTakers(sys, t);

    var n = rng.int(3, 6);
    for (var i = 0; i < n; i++) {
      var id = 'm|' + port.id + '|' + win + '|' + i;
      var roll = rng.next();

      if (roll < 0.5 && others.length) {
        // HAUL: real freight to a real port, priced by tonnage and haste.
        var dst = rng.pick(others);
        var goods = Object.keys(port.market.rows).filter(function (cid) {
          /* AND NOT MILITARY FUEL. A haul contract HANDS you the freight —
           * accept() adds it to the hold for nothing — so a milfuel haul
           * was a licensed plant giving a stranger tonnes of naval materiel
           * on the word of a mission board, and then a police scan booking
           * that stranger for carrying it. Two wrongs in one offer, and
           * both of them are what the licence exists to prevent.
           *
           * It is also the offer the chain's new prices would have turned
           * into a cheat code: eighteen tonnes of slug is over a hundred
           * thousand credits of cargo against a fee of about a thousand.
           *
           * A LICENSED haul — offered only to somebody the navy already
           * trusts with it — is a good contract and a later one. The
           * blocker is that the board is generated per port and window
           * rather than per career, so "what you are cleared for" is not
           * in scope here yet. */
          return cid !== 'waste' && cid !== Eco.FUEL_ID && !Eco.BY_ID[cid].contraband &&
                 !Eco.BY_ID[cid].milfuel && port.market.rows[cid].exporter;
        });
        if (!goods.length) goods = ['grain'];
        var cid = rng.pick(goods);
        var tonnes = rng.int(4, 18);
        offers.push({
          id: id, type: 'haul', cid: cid, tonnes: tonnes,
          from: port.id, fromName: port.name,
          toPortId: dst.id, toName: dst.name,
          faction: port.faction || null,
          pay: legFee(port, dst, sys, t, tonnes, rng),
          deadline: t - (t % WINDOW) + HAUL_DEADLINE,
          core: tonnes + 't ' + (Eco.BY_ID[cid] ? Eco.BY_ID[cid].name : cid) +
                ' to ' + dst.name
        });
        ctxs.push({ fromPort: port, toPort: dst, sys: sys });
      } else if (roll < 0.78 && galaxy) {
        // COURIER: a parcel to a neighbouring star. Any port there counts.
        var near = galaxy.stars.filter(function (s) {
          if (s === here || !s.factionId) return false;     // nobody's star has no port to deliver to (2026-10-24)
          var d = global.Galaxy.distance3(here, s);
          return d > 0 && d < 9;
        });
        if (!near.length) { i--; n--; continue; }
        var star = rng.pick(near);
        offers.push({
          id: id, type: 'courier', cid: 'parcel', tonnes: 1,
          from: port.id, fromName: port.name,
          toStarId: star.id, toName: star.name + ' system',
          faction: port.faction || null,
          pay: Math.round(rng.range(1800, 4800) * CARGO_PAY),
          deadline: t - (t % WINDOW) + COURIER_DEADLINE,
          core: 'sealed parcel to the ' + star.name + ' system'
        });
        ctxs.push({ fromPort: port, sys: sys, here: here, toStar: star,
                    toFac: galaxy.factionById ? galaxy.factionById[star.factionId] : null });
      } else if (takers.length) {
        // DISPOSAL: their waste, your problem, everyone's premium.
        var tk = rng.pick(takers.filter(function (p) { return p !== port; }));
        if (!tk) continue;
        var wt = rng.int(6, 16);
        offers.push({
          id: id, type: 'disposal', cid: 'waste', tonnes: wt,
          from: port.id, fromName: port.name,
          toPortId: tk.id, toName: tk.name,
          faction: port.faction || null,
          /* Waste pays by the tonne over the odds - nobody wants it -
           * but it is still a leg, and the leg is what it costs you. */
          pay: legFee(port, tk, sys, t, wt, rng, 62),
          deadline: t - (t % WINDOW) + HAUL_DEADLINE,
          core: wt + 't reactor waste to ' + tk.name
        });
        ctxs.push({ fromPort: port, toPort: tk, sys: sys });
      }
    }

    /* PASSAGE, appended in its own pass with its own stream. Deliberately
     * not a fourth branch of the roll above: adding one there would
     * re-deal every board at every port in every seed, and a board is
     * something a player reads and comes back to. Its own rng, run last,
     * is the same discipline the feeders and the heavies are built with. */
    passageOffers(port, sys, galaxy, here, t, offers, ctxs);
    navyOffers(port, sys, t, offers, ctxs);
    /* And the work that depends on what is bolted to the hull: surveys,
     * sweeps, and the short local runs this board never priced properly
     * (fieldwork.js). Last, in its own streams, so nothing above moves. */
    if (global.Fieldwork) global.Fieldwork.offersAt(port, sys, galaxy, here, t, G, offers, ctxs);
    /* And the approach, for a career carrying somebody's position in its
     * log (intel.js). Last again, same reason. */
    if (global.Intel) global.Intel.boardAt(G, galaxy, port, sys, t, offers, ctxs);
    /* And the world's drilling teams (digs.js): supplies and fresh crews
     * for a dig going on in this system. Last, own stream. */
    digOffers(port, sys, here, t, G, offers, ctxs);
    /* And relays about to go dark (comsats.js): RTG fuel wanted. Last. */
    relayOffers(port, sys, here, t, G, offers, ctxs);
    /* And an island's mail, while its relays are dark. Last. */
    mailOffers(port, sys, here, t, G, offers, ctxs);
    /* And a defence platform's RTG fuel, military work (milsats.js). Last. */
    platformOffers(port, sys, here, t, G, offers, ctxs);
    /* And a side at war, for the line it has least left of. Last. */
    warLineOffers(port, sys, here, t, G, offers, ctxs);
    /* And the holiday trade: people going to, round and home from the
     * worlds worth visiting (appeal.js). Last, own stream. */
    touristOffers(port, sys, galaxy, here, t, offers, ctxs);

    /* Every offer gets its headline generated and capped and its long form
     * written, in one place — so a mission type added later cannot ship
     * without both, and nobody has to remember to call this per branch
     * above. The ctx is the one thing a branch has to remember, and
     * forgetting it costs prose detail rather than correctness. */
    for (var f = 0; f < offers.length; f++) finish(offers[f], ctxs[f]);

    // Whatever the player has already taken or finished this window is gone.
    var taken = {};
    return offers.filter(function (o) { return !taken[o.id]; });
  }

  /* ---- passage -----------------------------------------------------------
   * Astra: "passengers as a mission type? Habitation Units that trade cargo
   * space for ability to move people?"
   *
   * A passage contract is a haul whose freight can be disappointed, and
   * every difference from a haul comes out of that one fact:
   *
   *   - it needs BERTHS rather than hold, so a ship that has not given up
   *     part of its hold to a habitation unit cannot take one at all;
   *   - people are picky about who is flying: they will not board a
   *     captain the local flag wants, and they leave if they find out what
   *     is in the hold;
   *   - and they can be hurt. Taking fire with passengers aboard is a
   *     different act from taking fire alone, and the contract knows it.
   *
   * THE OFFERS ARE SHOWN WHETHER OR NOT YOU CAN TAKE THEM. The board is
   * generated per port and window rather than per career — that is the same
   * constraint that still blocks a licensed haul — but here it is an
   * advantage rather than a limitation: seeing passage work you have no
   * berths for is exactly what makes a habitation unit worth buying, and
   * the accept path refuses in words, which this file has always preferred
   * to a row that will not say what is wrong. */
  var PASSAGE_DEADLINE = 4 * 86400;
  var PASSAGE_PER_SOUL_LOCAL = [340, 760];
  var PASSAGE_PER_SOUL_STAR = [1500, 2900];
  var PASSAGE_WHO = ['contract crew', 'a survey team', 'a family', 'pilgrims',
                     'a relief rotation', 'students', 'a medical team',
                     'off-shift miners', 'a trade delegation', 'refugees'];

  function passageOffers(port, sys, galaxy, here, t, offers, ctxs) {
    var win = windowIndex(t);
    var rng = new RNG('passage|' + port.id + '|' + win + '|' + sys.seed);
    /* People go where people are. A port on a settled world is somewhere
     * anyone might be leaving FROM; everywhere else it is a place you go
     * TO for work, which is why the roster below leans on the destination
     * rather than on the origin. */
    var others = (sys.ports || []).filter(function (p) { return p !== port && p.market; });
    var n = rng.int(0, 2);
    for (var i = 0; i < n; i++) {
      var id = 'p|' + port.id + '|' + win + '|' + i;
      var far = galaxy && rng.chance(0.35);
      var who = rng.pick(PASSAGE_WHO);

      if (far) {
        var near = galaxy.stars.filter(function (st) {
          if (st === here || !st.factionId) return false;   // passengers go where there is a port (2026-10-24)
          var d = global.Galaxy.distance3(here, st);
          return d > 0 && d < 9;
        });
        if (!near.length) continue;
        var star = rng.pick(near);
        var soulsF = rng.int(1, 4);
        var perF = Math.round(rng.range(PASSAGE_PER_SOUL_STAR[0], PASSAGE_PER_SOUL_STAR[1]));
        offers.push({
          id: id, type: 'passage', cid: null, tonnes: 0, souls: soulsF,
          from: port.id, fromName: port.name,
          toStarId: star.id, toName: star.name + ' system',
          faction: port.faction || null,
          pay: soulsF * perF,
          deadline: t - (t % WINDOW) + COURIER_DEADLINE,
          core: soulsF + ' aboard — ' + who + ' bound for the ' + star.name + ' system'
        });
        ctxs.push({ fromPort: port, sys: sys, here: here, toStar: star });
        continue;
      }

      if (!others.length) continue;
      var dst = rng.pick(others);
      var souls = rng.int(2, 6);
      var per = Math.round(rng.range(PASSAGE_PER_SOUL_LOCAL[0], PASSAGE_PER_SOUL_LOCAL[1]));
      offers.push({
        id: id, type: 'passage', cid: null, tonnes: 0, souls: souls,
        from: port.id, fromName: port.name,
        toPortId: dst.id, toName: dst.name,
        faction: port.faction || null,
        pay: legFloor(souls * per, port, dst, sys, t),
        deadline: t - (t % WINDOW) + PASSAGE_DEADLINE,
        core: souls + ' aboard — ' + who + ' for ' + dst.name
      });
      ctxs.push({ fromPort: port, toPort: dst, sys: sys });
    }
  }

  /* ---- the holiday trade (worlds worth visiting, slice 2, 2026-11-20) -----
   * Astra, 2026-10-17: "HZ worlds, especially worlds which have nice weather
   * and a good view have more passenger destinations." The agreed shape
   * (claude/worlds-people-and-infrastructure.md): the passage board follows
   * appeal, with
   *
   *   - HOPS: short station <-> ground passages on an appealing world. Low
   *     pay per head, a day to do it, a fresh lot every window;
   *   - INBOUND: people elsewhere in the system booking for its best world,
   *     more of them the better it is;
   *   - GOING HOME: holidaymakers leaving an appealing world for a
   *     neighbouring star. That is the inbound trade from other stars seen
   *     from the end that knows it, because a port cannot judge a world in a
   *     system nobody has generated.
   *
   * All of it is appended after every other stream, from its own seed, so
   * no board that exists today changes by one line. */
  var TOUR_FROM = 0.5;                       // pleasant and better (appeal.js tiers)
  var TOUR_HOP_PER_SOUL = [140, 320];
  var TOUR_HOP_DEADLINE = 86400;
  var TOUR_WHO_HOP = ['day-trippers', 'a tour party', 'sightseers', 'hikers', 'a honeymoon couple',
                      'a school trip', 'spa guests', 'a wedding party'];
  var TOUR_WHO_IN = ['holidaymakers', 'a tour party', 'a honeymoon couple', 'off-shift crew on leave',
                     'a retirement club', 'a wedding party'];
  var TOUR_WHO_HOME = ['holidaymakers going home', 'a tour party heading home', 'sunburnt tourists',
                       'a honeymoon couple, homeward'];
  var appealMemo = typeof WeakMap !== 'undefined' ? new WeakMap() : null;

  /* A port's world, scored once per system (appeal reads the weather, so it
   * is not free) and kept off the system object itself, which tests compare
   * field by field. */
  function appealOfWorld(sys, w) {
    var Ap = global.Appeal;
    if (!Ap || !w) return null;
    var memo = appealMemo ? appealMemo.get(sys) : null;
    if (!memo) { memo = {}; if (appealMemo) appealMemo.set(sys, memo); }
    if (!(w.id in memo)) memo[w.id] = Ap.of(sys, w);
    return memo[w.id];
  }
  /* Only the draws: appeal's reasons also name the drawbacks ("grey skies",
   * "heavy gravity"), and nobody books a holiday for those. */
  var TOUR_DRAWS = /clear skies|giant overhead|big moon|aurorae|never sets/;
  function appealLine(a) {
    var draws = (a && a.why || []).filter(function (s) { return TOUR_DRAWS.test(s); }).slice(0, 2)
      .map(function (s) { return s === 'clear skies' || s === 'aurorae' ? 'the ' + s : s; });
    return draws.length ? 'People come for ' + draws.join(' and ') + '.'
                        : 'People come for the air and the weather.';
  }

  /* A couple is two people, whatever the roll said. */
  function soulsFor(who, n) { return /couple/.test(who) ? 2 : n; }

  function touristOffers(port, sys, galaxy, here, t, offers, ctxs) {
    if (!global.Appeal || !port.market || !port.parentBody) return;
    var win = windowIndex(t);
    var rng = new RNG('tourism|' + port.id + '|' + win + '|' + sys.seed);
    var w = port.parentBody, aHere = appealOfWorld(sys, w);
    var scoreHere = aHere ? aHere.score : 0;
    var all = (sys.ports || []).filter(function (p) { return p !== port && p.market && !p.dug && p.parentBody; });
    var k = 0;
    function idOf() { return 'tr|' + port.id + '|' + win + '|' + (k++); }

    /* HOPS, between the sky and the ground of the same world: the shuttle's
     * trade. A pleasant world posts up to one, a postcard up to two. */
    if (scoreHere >= TOUR_FROM) {
      var sib = all.filter(function (p) { return p.parentBody === w && !!p.surface !== !!port.surface; });
      var nHop = rng.int(0, 1) + (scoreHere >= 0.7 ? 1 : 0);
      for (var i = 0; i < nHop && sib.length; i++) {
        var dst = rng.pick(sib);
        var souls = rng.int(3, 8);
        var per = Math.round(rng.range(TOUR_HOP_PER_SOUL[0], TOUR_HOP_PER_SOUL[1]));
        var who = rng.pick(TOUR_WHO_HOP);
        souls = soulsFor(who, souls);
        offers.push({
          id: idOf(), type: 'passage', cid: null, tonnes: 0, souls: souls, tourist: 'hop',
          from: port.id, fromName: port.name, toPortId: dst.id, toName: dst.name,
          faction: port.faction || null,
          pay: legFloor(souls * per, port, dst, sys, t),
          deadline: t - (t % WINDOW) + TOUR_HOP_DEADLINE,
          reason: appealLine(aHere),
          core: souls + ' aboard — ' + who + ' for ' + dst.name
        });
        ctxs.push({ fromPort: port, toPort: dst, sys: sys });
      }
    }

    /* INBOUND, from any other world in the system to its best one. One
     * chance a window, as likely as the world is appealing. */
    var best = null, bestA = null;
    all.forEach(function (p) {
      if (p.parentBody === w) return;
      var a = appealOfWorld(sys, p.parentBody);
      if (a && a.score >= TOUR_FROM && (!bestA || a.score > bestA.score)) { best = p.parentBody; bestA = a; }
    });
    var roll = rng.next();                       // drawn every window, so the dice never shift
    if (best && roll < 0.6 * bestA.score) {
      var there = all.filter(function (p) { return p.parentBody === best; });
      var dIn = rng.pick(there);
      var sIn = rng.int(2, 6);
      var pIn = Math.round(rng.range(PASSAGE_PER_SOUL_LOCAL[0], PASSAGE_PER_SOUL_LOCAL[1]) * (0.8 + 0.4 * bestA.score));
      var wIn = rng.pick(TOUR_WHO_IN);
      sIn = soulsFor(wIn, sIn);
      offers.push({
        id: idOf(), type: 'passage', cid: null, tonnes: 0, souls: sIn, tourist: 'inbound',
        from: port.id, fromName: port.name, toPortId: dIn.id, toName: dIn.name,
        faction: port.faction || null,
        pay: legFloor(sIn * pIn, port, dIn, sys, t),
        deadline: t - (t % WINDOW) + PASSAGE_DEADLINE,
        reason: appealLine(bestA),
        core: sIn + ' aboard — ' + wIn + ' for ' + dIn.name
      });
      ctxs.push({ fromPort: port, toPort: dIn, sys: sys });
    }

    /* GOING HOME, from an appealing world to a neighbouring star with a
     * port, at the interstellar rate. */
    var rollHome = rng.next();
    if (galaxy && scoreHere >= TOUR_FROM && rollHome < 0.45 * scoreHere) {
      var near = galaxy.stars.filter(function (st) {
        if (st === here || !st.factionId) return false;
        var d = global.Galaxy.distance3(here, st);
        return d > 0 && d < 9;
      });
      if (near.length) {
        var star = rng.pick(near);
        var sH = rng.int(1, 4);
        var pH = Math.round(rng.range(PASSAGE_PER_SOUL_STAR[0], PASSAGE_PER_SOUL_STAR[1]));
        var wH = rng.pick(TOUR_WHO_HOME);
        sH = soulsFor(wH, sH);
        offers.push({
          id: idOf(), type: 'passage', cid: null, tonnes: 0, souls: sH, tourist: 'home',
          from: port.id, fromName: port.name, toStarId: star.id, toName: star.name + ' system',
          faction: port.faction || null,
          pay: sH * pH,
          deadline: t - (t % WINDOW) + COURIER_DEADLINE,
          reason: 'They came for ' + w.name + ', and the holiday is over.',
          core: sH + ' aboard — ' + wH + ', bound for the ' + star.name + ' system'
        });
        ctxs.push({ fromPort: port, sys: sys, here: here, toStar: star });
      }
    }
  }

  /* ---- the world's digs (digs.js, 2026-11-19) ----------------------------
   * Astra, 2026-10-17: drilling teams are mission content - "ferry the crew
   * and gear, protect the dig, deliver supplies" ("3 and 4 are good").
   *
   * A dig has no port of its own until it is through, so its work is
   * routed through its DEPOT: the nearest port on or over the same world,
   * or failing that any port in the system. Both kinds reuse a contract
   * type that already settles at a dock, so nothing new has to be taught
   * to the hold, the berths or the save:
   *   - SUPPLY is a haul of structural alloys to the depot. Each eight
   *     tonnes delivered is a batch, and every batch brings the dig's
   *     opening day forward (Digs.supply).
   *   - A RELIEF CREW is a passage to the depot: fresh drillers, one batch.
   * Offered from any port in the system but the depot itself, while the
   * dig is going. Protecting the dig is not built: there is nothing yet
   * that attacks one. */
  var DIG_BATCH_T = 8;
  function digDepot(sys, dig) {
    /* Not a fleet carrier or naval yard: civilian drillers do not ship
     * through the navy (the first probe found FNS Sovereign as a depot). */
    var Cb = global.Combat;
    var ports = (sys.ports || []).filter(function (p) {
      return p.market && !p.dug && !(Cb && Cb.fleetPort && Cb.fleetPort(p));
    });
    var host = sys.byId[dig.body];
    var on = ports.filter(function (p) { return p.parentBody === host; });
    if (on.length) return on[0];
    var par = host && host.parentBody;
    var over = ports.filter(function (p) { return par && p.parentBody === par; });
    return over[0] || ports[0] || null;
  }
  function digOffers(port, sys, here, t, G, offers, ctxs) {
    var Dg = global.Digs;
    if (!Dg || !here || !port.market) return;
    var digs = Dg.active(G, sys, here.id, t);
    if (!digs.length) return;
    var win = windowIndex(t);
    var rng = new RNG('dig-work|' + port.id + '|' + win + '|' + sys.seed);
    digs.forEach(function (dig, k) {
      var depot = digDepot(sys, dig);
      if (!depot || depot === port) return;
      /* Work posted while there is a fortnight or more to go. */
      if (Dg.doneAt(G, dig) - t < 14 * 86400) return;
      if (rng.chance(0.75)) {
        var tonnes = DIG_BATCH_T * rng.int(1, 3);
        offers.push({
          id: 'dg|' + port.id + '|' + win + '|' + k + '|s', type: 'haul', cid: 'alloys', tonnes: tonnes,
          from: port.id, fromName: port.name,
          toPortId: depot.id, toName: depot.name,
          faction: dig.faction || port.faction || null,
          dig: dig.id, digBody: dig.bodyName,
          /* Shoring for a dig is wanted, not just carried: a quarter over a haul. */
          pay: Math.round(legFee(port, depot, sys, t, tonnes, rng) * 1.25),
          deadline: t - (t % WINDOW) + HAUL_DEADLINE,
          core: tonnes + 't shoring for the dig on ' + dig.bodyName + ', to ' + depot.name
        });
        ctxs.push({ fromPort: port, toPort: depot, sys: sys });
      }
      if (rng.chance(0.4)) {
        var souls = dig.crew;
        var per = Math.round(rng.range(PASSAGE_PER_SOUL_LOCAL[0], PASSAGE_PER_SOUL_LOCAL[1]));
        offers.push({
          id: 'dg|' + port.id + '|' + win + '|' + k + '|c', type: 'passage', cid: null, tonnes: 0, souls: souls,
          from: port.id, fromName: port.name,
          toPortId: depot.id, toName: depot.name,
          faction: dig.faction || port.faction || null,
          dig: dig.id, digBody: dig.bodyName,
          pay: legFloor(souls * per, port, depot, sys, t),
          deadline: t - (t % WINDOW) + PASSAGE_DEADLINE,
          core: souls + ' aboard — a relief crew for the dig on ' + dig.bodyName + ', to ' + depot.name
        });
        ctxs.push({ fromPort: port, toPort: depot, sys: sys });
      }
    });
  }
  /* ---- relays going dark (comsats.js slice 2, 2026-11-20) ----------------
   * A world's relays run on RTGs and the owner's tender is sometimes late.
   * From a month before the fuel runs out until the tender would have come,
   * every port in the system posts the job: RTG FUEL TO THE WORLD'S PORT.
   * You source the fuel yourself - an isotope refinery sells it - which is
   * the point: the contract hands you nothing at the desk (`bring`), and
   * pays for the fuel and the trip. Delivered before the dark date, the
   * relays never go dark; after it, they light again that day. */
  var RELAY_PAY_PER_T = 2.2;     // x RTG fuel's base, per tonne - the fuel and the errand
  function relayOffers(port, sys, here, t, G, offers, ctxs) {
    var Cs = global.Comsats, Eco = global.Economy;
    if (!Cs || !here || !port.market || !Eco || !Eco.BY_ID.rtgfuel) return;
    var seen = {};
    Cs.relaysFor(sys, here.id).forEach(function (rl) {
      if (seen[rl.body]) return;
      seen[rl.body] = true;
      var L = Cs.lapsePosted(G, here.id, rl.body, t);
      if (!L) return;
      var w = sys.byId[rl.body];
      var dest = (sys.ports || []).filter(function (p) { return p.market && p.parentBody === w && !p.dug; })[0];
      if (!dest) return;
      var tonnes = Cs.RTG_LOAD_T;
      var dark = t >= L.from;
      offers.push({
        /* One job, posted at every port: the id is the lapse's, not the
         * port's, so taking it at one desk takes it off all of them. */
        id: 'rt|' + L.key, type: 'haul', cid: 'rtgfuel', tonnes: tonnes, bring: true,
        from: port.id, fromName: port.name,
        toPortId: dest.id, toName: dest.name,
        faction: rl.owner || port.faction || null,
        relayLapse: { key: L.key, from: L.from, to: L.to, body: rl.body, bodyName: rl.bodyName },
        pay: Math.round(tonnes * Eco.BY_ID.rtgfuel.base * RELAY_PAY_PER_T),
        deadline: L.to,
        core: tonnes + 't RTG fuel for the relays over ' + rl.bodyName + ', to ' + dest.name +
              (dark ? ' - they are DARK' : ' - dark in ' + Math.max(1, Math.ceil((L.from - t) / 86400)) + ' days')
      });
      ctxs.push({ fromPort: port, toPort: dest, sys: sys });
    });
    /* THE SYSTEM'S UPLINK (comsats.js): while it is dark the chain between
     * stars breaks here, in two. Its fuel goes to the system's main port -
     * the highport if there is one - and joins the chain again.
     *
     * 2026-12-29, the link buoy: the uplink is now a body, the star's FTL
     * link buoy (generate.js, attachLinkBuoy), and the offer says so: it
     * names the buoy by its star, because a board can list work for more
     * than one system, and it says which chain breaks (the price chain).
     * The rule that picks the main port lives in the generator since that
     * date (Gen.mainPort) and is only read here, so the buoy and its
     * contract cannot name different worlds: the buoy stands over the
     * planet of the very port this load is delivered to.
     * What was wrong before, and for whom: the rule kept here had no test
     * for a classified port, so a black site with a market that came first
     * in sys.ports could be named as the place to bring a civil fuel load.
     * Found at Belolm on seed ontario, where the contract named a
     * classified naval berth (Terminus Downport): a player who took the
     * job was sent to a port the chart does not admit to. It now goes to
     * Lowgate Landing there. The fleet's port was told by Combat.fleetPort;
     * the generator's rule tells it from the same two facts (p.fleet, the
     * carrier role) without asking Combat, so this no longer reads it.
     * With no main port no contract is posted. That was written here on
     * 2026-12-29 as "none measured in a generated system ... as before",
     * and both halves were wrong (the whole-branch review, 2026-12-31).
     * None was measured on kawartha, ontario and manifest only: a
     * restricted star whose every market wears navy or Syndicate livery
     * has all of them classified, and two such were found in nine other
     * seeds (Beta Noynx on tut-3, Unranai on x2). And it is not as
     * before: the old rule had no classified test, so those systems did
     * get the contract, to a classified berth. Now they get none, the
     * buoy stands over the innermost planet (the design's rule where
     * there is no main port), and a lapse there can only be waited out
     * until the tender comes. Whether such a system should name one of
     * its standing classified berths instead is a design question left
     * open; held as it is by linkbuoy.test.js on Beta Noynx.
     *
     * THE LONG FORM SAYS IT WHOLE (2026-12-31, the same review). The
     * headline below runs 76 to about 98 characters and the board's row
     * holds about 60 at 1280 wide and 19 at 760, so its last clause, the
     * one that says the price chain is broken or when the buoy fails,
     * was cut on the page a pilot reads it on at every size. The old
     * line was cut at the same widths, so nothing got worse; the new
     * words simply never arrived. The headline keeps the wording the
     * design fixed, and the same fact is now also a sentence of the long
     * form (`reason`, read by reasonPhrase), which the board and ACTIVE
     * CONTRACTS wrap behind DETAILS at any width and which is carried on
     * a signed contract. Held as drawn by textoverlap.test.js. */
    var U = Cs.lapsePosted(G, here.id, Cs.UPLINK, t);
    if (U && here.factionId) {
      var main = global.Gen && global.Gen.mainPort ? global.Gen.mainPort(sys) : null;
      if (main) {
        var ut = Cs.RTG_LOAD_T, udark = t >= U.from;
        offers.push({
          id: 'rt|' + U.key, type: 'haul', cid: 'rtgfuel', tonnes: ut, bring: true,
          from: port.id, fromName: port.name, toPortId: main.id, toName: main.name,
          faction: main.faction || port.faction || null,
          relayLapse: { key: U.key, from: U.from, to: U.to, body: Cs.UPLINK, bodyName: 'the ' + here.name + ' link buoy' },
          pay: Math.round(ut * Eco.BY_ID.rtgfuel.base * RELAY_PAY_PER_T * 1.5),
          deadline: U.to,
          core: ut + 't RTG fuel for the ' + here.name + ' link buoy, to ' + main.name +
                (udark ? ' - the price chain is BROKEN here' : ' - it fails in ' + Math.max(1, Math.ceil((U.from - t) / 86400)) + ' days'),
          reason: udark ? 'The ' + here.name + ' link buoy is DARK: the price chain is broken here until it is fuelled.'
                        : 'The ' + here.name + ' link buoy runs out of fuel in ' + (function (d) { return d + (d === 1 ? ' day' : ' days'); })(Math.max(1, Math.ceil((U.from - t) / 86400))) +
                          ', and the price chain breaks here when it does.'
        });
        ctxs.push({ fromPort: port, toPort: main, sys: sys });
      }
    }
  }
  /* ---- an island's mail (comsats.js slice 3, 2026-11-20) -----------------
   * Astra: knocking a relay out "turns a station into an island which gets
   * its news by courier." The post goes the same way. While a world's
   * relays are dark (an RTG lapse - an island by geometry alone is over in
   * an hour and posts nothing), its ports stack up sacks for the rest of
   * the system, and every other desk holds the mail for it until a ship is
   * going that way. A sack is a haul of 'mail', which no market lists
   * (like the courier parcel), and pays more the longer the world has been
   * dark: the backlog is bigger and the senders keener. */
  var MAIL_BASE = 700, MAIL_PER_DAY = 90, MAIL_CAP = 6500;
  function mailPay(days, tonnes) {
    return Math.round(Math.min(MAIL_CAP, MAIL_BASE + MAIL_PER_DAY * Math.max(0, days)) * (0.8 + 0.2 * tonnes));
  }
  function mailOffers(port, sys, here, t, G, offers, ctxs) {
    var Cs = global.Comsats, Cb = global.Combat;
    if (!Cs || !Cs.darkSpan || !here || !port.market || port.dug) return;
    var win = windowIndex(t);
    function civil(p) {
      return p.market && !p.dug && !p.playerStation && !(Cb && Cb.fleetPort && Cb.fleetPort(p));
    }
    function spanOf(p) { return p.parentBody ? Cs.darkSpan(G, here.id, p.parentBody.id, t) : null; }
    if (!civil(port)) return;
    var ports = (sys.ports || []).filter(civil);
    var mine = spanOf(port);
    if (mine) {
      /* OUT: this port's own sacks, to the main port still on the wire. */
      var lit = ports.filter(function (p) { return p !== port && !spanOf(p); });
      if (!lit.length) return;
      var dest = lit.filter(function (p) { return p.market.role === 'highport'; })[0] || lit[0];
      var rng = new RNG('mail-out|' + port.id + '|' + win + '|' + sys.seed);
      if (!rng.chance(0.85)) return;
      var tn = rng.int(1, 3), days = (t - mine.from) / 86400;
      offers.push({
        id: 'ml|o|' + port.id + '|' + win, type: 'haul', cid: 'mail', tonnes: tn,
        from: port.id, fromName: port.name, toPortId: dest.id, toName: dest.name,
        faction: port.faction || null, mail: true,
        pay: legFloor(mailPay(days, tn), port, dest, sys, t),
        deadline: t - (t % WINDOW) + HAUL_DEADLINE,
        core: tn + 't of mail off an island, to ' + dest.name + ' - ' + Math.max(1, Math.round(days)) + ' days of it'
      });
      ctxs.push({ fromPort: port, toPort: dest, sys: sys });
      return;
    }
    /* IN: the mail waiting here for each island in the system. One job per
     * island, posted at every desk on the wire (the id is the island's). */
    ports.forEach(function (isl) {
      if (isl === port) return;
      var L = spanOf(isl);
      if (!L) return;
      var r2 = new RNG('mail-in|' + isl.id + '|' + win + '|' + sys.seed);
      if (!r2.chance(0.8)) return;
      var t2 = r2.int(1, 3), d2 = (t - L.from) / 86400;
      offers.push({
        id: 'ml|i|' + isl.id + '|' + win, type: 'haul', cid: 'mail', tonnes: t2,
        from: port.id, fromName: port.name, toPortId: isl.id, toName: isl.name,
        faction: isl.faction || port.faction || null, mail: true,
        pay: legFloor(mailPay(d2, t2), port, isl, sys, t),
        deadline: t - (t % WINDOW) + HAUL_DEADLINE,
        core: t2 + 't of mail for ' + isl.name + ' - its relays are dark'
      });
      ctxs.push({ fromPort: port, toPort: isl, sys: sys });
    });
  }

  /* ---- a defence platform's fuel (milsats.js, 2026-11-20) ----------------
   * The same RTG and the same late tender as a relay, and the same job -
   * bring 4 t of RTG fuel - but it is MILITARY work: posted only at the
   * owner's own desks (its ports, and its navy's), delivered to the port
   * the platform guards, and paid as the navy pays, double a relay. A
   * platform left dark is a platform that does not shoot; who wants that
   * is the other half of the story, and it is why the contract matters. */
  var PLATFORM_PAY_MUL = 2;
  function platformOffers(port, sys, here, t, G, offers, ctxs) {
    var Ms = global.Milsats, Cs = global.Comsats, Eco = global.Economy;
    if (!Ms || !Cs || !here || !port.market || !Eco || !Eco.BY_ID.rtgfuel) return;
    var plats = Ms.platformsFor(sys, here, G && G.galaxy);
    if (!plats.length) return;
    var owner = plats[0].owner;
    if (port.faction !== owner && !(global.Combat && global.Combat.fleetPort && global.Combat.fleetPort(port))) return;
    plats.forEach(function (p) {
      if (Ms.isDead(G, p)) return;
      var L = Cs.lapsePosted(G, here.id, p.id, t);
      if (!L) return;
      var dest = sys.byId[p.port];
      if (!dest) return;
      var tonnes = Cs.RTG_LOAD_T, dark = t >= L.from;
      offers.push({
        id: 'rt|' + L.key, type: 'haul', cid: 'rtgfuel', tonnes: tonnes, bring: true,
        from: port.id, fromName: port.name, toPortId: dest.id, toName: dest.name,
        faction: owner,
        relayLapse: { key: L.key, from: L.from, to: L.to, body: p.id, bodyName: p.name, platform: true },
        pay: Math.round(tonnes * Eco.BY_ID.rtgfuel.base * RELAY_PAY_PER_T * PLATFORM_PAY_MUL),
        deadline: L.to,
        core: tonnes + 't RTG fuel for defence platform ' + p.name + ', to ' + dest.name +
              (dark ? ' - it is DARK and unarmed' : ' - dark in ' + Math.max(1, Math.ceil((L.from - t) / 86400)) + ' days')
      });
      ctxs.push({ fromPort: port, toPort: dest, sys: sys });
    });
  }

  /* ---- a load for a line (supply.js, 2027-01-01) --------------------------
   * A war asks for one hold, whatever ship you fly: the good behind the line
   * that side is shortest of, sized to the hold you have, twenty days to bring
   * it. You source it yourself (`bring`), which is the job. It pays over what
   * the same port gives for it across the counter, and it goes on the line
   * like anything else sold there. A new one every ten days, under
   * all three sets of rules. */
  var WAR_PAY = 1.25, WAR_JOB_D = 10, WAR_JOB_FOR = 20 * 86400;
  function warLineOffers(port, sys, here, t, G, offers, ctxs) {
    var Su = global.Supply, Wf = global.Warfront, Eco = global.Economy;
    if (!Su || !Wf || !Eco || !here || !G || !G.galaxy || !G.ship || !port.market || port.market.blackMarket) return;
    var w = Wf.here(sys, t);
    if (!w || !global.Wars.ready(G.galaxy)) return;
    var full = global.Wars.warsAt(G.galaxy, G, t).filter(function (x) { return x.id === w.id; })[0];
    if (!full || t > full.t1 - 5 * 86400) return;
    var l = Su.shortest(G.galaxy, G, full, w.side, t), def = l && Su.LINES.filter(function (x) { return x.id === l.id; })[0];
    if (!l) return;
    var cid = def.goods.filter(function (c) { return port.market.rows[c] && !port.market.rows[c].exporter; })[0];
    if (!cid) return;
    var tonnes = Math.max(4, Math.min(60, Math.round((G.ship.cargoCap || 0) * 0.6)));
    var q = Eco.priceAt(port, cid, t), days = Math.max(0, Math.round(l.days)), who = Su.nameOf(G.galaxy, w.side);
    offers.push({
      id: 'war|' + w.id + '|' + w.side + '|' + port.id + '|' + Math.floor(t / (WAR_JOB_D * 86400)),
      type: 'haul', cid: cid, tonnes: tonnes, bring: true,
      from: port.id, fromName: port.name, toPortId: port.id, toName: port.name,
      faction: port.faction || null, warLine: l.id,
      pay: Math.round(tonnes * ((q && q.sell) || Eco.BY_ID[cid].base) * WAR_PAY),
      deadline: Math.min(t + WAR_JOB_FOR, full.t1),
      text: 'Bring ' + tonnes + 't ' + Eco.BY_ID[cid].name + ' for the war at ' + full.starName,
      reason: who + ' has ' + (days ? days + (days === 1 ? ' day' : ' days') : 'nothing') + ' left of ' + def.name.toLowerCase() + ' at ' + full.starName +
              '. Bring ' + tonnes + ' t from anywhere.'
    });
    ctxs.push({ fromPort: port, toPort: port, sys: sys });
  }
  function warLoadIn(G, m, sys, t, hooks) {
    var Wf = global.Warfront, r = Wf && Wf.supplied(G.galaxy, G, sys, m.cid, m.tonnes, t), s = Wf && Wf.word(G.galaxy, r);
    if (s && hooks && hooks.say) hooks.say(s, 7);
  }

  function relayDelivered(G, m, t, hooks) {
    var Cs = global.Comsats;
    if (!Cs || !m.relayLapse) return;
    if (!Cs.fixLapse(G, m.relayLapse, t) || !hooks || !hooks.say) return;
    if (m.relayLapse.platform) {
      /* A defence platform's RTG (platformOffers). */
      hooks.say(t < m.relayLapse.from ? m.relayLapse.bodyName + ' is fuelled - it stays armed.'
                                      : m.relayLapse.bodyName + ' is powered again, and armed.', 7);
      return;
    }
    {
      var up = m.relayLapse.body === Cs.UPLINK;
      hooks.say(up ? (t < m.relayLapse.from ? m.relayLapse.bodyName + ' is fuelled - the chain will not break here.'
                                            : m.relayLapse.bodyName + ' is lit again - the two chains are one.')
                   : t < m.relayLapse.from ? 'The relays over ' + m.relayLapse.bodyName + ' are fuelled - they will not go dark.'
                                           : 'The relays over ' + m.relayLapse.bodyName + ' are lit again.', 7);
    }
  }

  /* A dig contract settled: its batches bring the opening day forward. */
  function digDelivered(G, m, t, hooks, sys) {
    var Dg = global.Digs;
    sys = sys || G.sys;
    if (!Dg || !m.dig || !sys) return;
    var star = (G.here && G.here.id) || sys.starId;
    var dig = Dg.planFor(sys, star).filter(function (d) { return d.id === m.dig; })[0];
    if (!dig || Dg.isOpen(G, dig, t)) return;
    var before = Dg.doneAt(G, dig);
    var batches = m.type === 'passage' ? 1 : Math.max(1, Math.round((m.tonnes || 0) / DIG_BATCH_T));
    var after = Dg.supply(G, dig, t, batches);
    var days = Math.round((before - after) / 86400);
    if (days > 0 && hooks && hooks.say) {
      hooks.say('The dig on ' + dig.bodyName + ' is ' + days + ' day' + (days === 1 ? '' : 's') + ' nearer for it.', 6);
    }
  }

  /* ---- the navy's own board ----------------------------------------------
   * Astra: "The navy runs the carrier, and then there are those carrier
   * shipstations, they're basically floating cities." A fleet carrier has
   * been a place you can dock and trade since the day it was sited, and a
   * place with nothing to do at it is a place you visit once.
   *
   * THE LICENSED HAUL LIVES HERE, and this is what unblocks it. The
   * objection was never about the contract, it was about the board: offers
   * are generated per port and window rather than per career, so "what you
   * are cleared for" could not be asked at the point the board is built.
   * A carrier answers that by moving the question rather than solving it —
   * the offer is posted, and the CLEARANCE is checked when you sign, in
   * words, the same way a passage checks berths. Somebody who cannot take
   * it sees what they would be taking if the navy trusted them, which is a
   * better use of the constraint than hiding the row.
   *
   * And it is the one haul in the game that hands you naval materiel, so
   * it is also the one that pays like it. */
  function navyOffers(port, sys, t, offers, ctxs) {
    var Combat = global.Combat, Eco = global.Economy;
    if (!Combat || !Combat.fleetPort || !Combat.fleetPort(port)) return;
    var win = windowIndex(t);
    var rng = new RNG('navy|' + port.id + '|' + win + '|' + sys.seed);
    var others = (sys.ports || []).filter(function (p) { return p !== port && p.market; });
    if (!others.length) return;

    /* A fuel movement between naval facilities. The destination is any
     * port of the carrier's own flag where there is one — the navy does
     * not ship slugs to somebody else's dock — and otherwise anywhere in
     * the system, because a carrier that cannot move its own fuel is not
     * much of a carrier. */
    var mine = others.filter(function (p) { return p.faction === port.faction; });
    var dst = rng.pick(mine.length ? mine : others);
    var tonnes = rng.int(3, 9);
    var per = (Eco && Eco.BY_ID.milfuel) ? Eco.BY_ID.milfuel.base : 6370;
    offers.push({
      id: 'n|' + port.id + '|' + win + '|0', type: 'haul', cid: 'milfuel',
      tonnes: tonnes, licensed: true,
      from: port.id, fromName: port.name,
      toPortId: dst.id, toName: dst.name,
      faction: port.faction || null,
      /* Priced as a share of what is in the hold rather than per tonne off
       * a table: this is the only contract that hands over cargo worth more
       * than a hull, and a flat fee beside that would read as a joke. */
      pay: Math.round(tonnes * per * rng.range(0.10, 0.17)),
      deadline: t - (t % WINDOW) + HAUL_DEADLINE,
      core: tonnes + 't military fuel to ' + dst.name + ' (licensed)'
    });
    ctxs.push({ fromPort: port, toPort: dst, sys: sys });

    /* And a rotation. A carrier is a city that turns over. */
    if (rng.chance(0.6)) {
      var souls = rng.int(2, 6);
      offers.push({
        id: 'n|' + port.id + '|' + win + '|1', type: 'passage', cid: null,
        tonnes: 0, souls: souls, licensed: false,
        from: port.id, fromName: port.name,
        toPortId: dst.id, toName: dst.name,
        faction: port.faction || null,
        pay: legFloor(souls * Math.round(rng.range(600, 1150)), port, dst, sys, t),
        deadline: t - (t % WINDOW) + PASSAGE_DEADLINE,
        core: souls + ' aboard — a crew rotation for ' + dst.name
      });
      ctxs.push({ fromPort: port, toPort: dst, sys: sys });
    }
  }

  /* What stops you signing a licensed haul, in words. The gate is the same
   * standing the contraband table reads, so the contract and the customs
   * officer cannot disagree about whether you are allowed the cargo. */
  function licenceRefusal(G, offer) {
    var Combat = global.Combat;
    if (!offer.licensed || !Combat) return null;
    var need = Combat.MILFUEL_LICENCE_STANDING;
    var have = standing(G, offer.faction);
    if (have >= need) return null;
    return 'the navy licenses this to ' + need + '+ standing — you are at ' +
           Math.round(have);
  }

  /* Will these people get on this ship? Two refusals, and both of them are
   * about the captain rather than the hull.
   *
   * Nobody boards a ship the local flag is hunting, because the thing that
   * happens to a wanted ship happens to everybody aboard it. And nobody
   * boards one with contraband in the hold by that same flag's law — they
   * are not judging you, they are declining to be in the room when it is
   * found. Both read the SAME tables the law reads, so a passenger cannot
   * disagree with the customs officer who would do the searching. */
  function passageRefusal(G, offer) {
    var Combat = global.Combat;
    if (!Combat) return null;
    var seats = Combat.seatsFree(G.ship);
    if (Combat.seatsOf(G.ship) <= 0) {
      return 'no berths — a habitation unit trades hold for people';
    }
    if (offer.souls > seats) {
      return 'needs ' + offer.souls + ' berths, you have ' + seats + ' free';
    }
    var fac = offer.faction;
    if (fac && Combat.wantedHere && Combat.wantedHere(G, fac)) {
      return 'they will not board a ship ' + fac + ' is hunting';
    }
    var dirty = fac && Combat.contrabandAboardFor
      ? Combat.contrabandAboardFor(G, fac) : null;
    if (dirty) {
      return 'they saw the manifest — nobody boards over ' + dirty.name.toLowerCase();
    }
    return null;
  }

  /* AND A PASSAGE RIDING IN A POD IS STILL TAKEN (2026-12-28, the review
   * of Follow me stage 2). When a ship of yours is lost, her passengers'
   * contract is taken off G.missions and rides in her pod's record
   * (takePassages, below) until you bring them aboard or a tender lands
   * them. It was on neither list this looked at, so the board that had
   * offered it listed it again and it could be signed a second time:
   * flown by the review, six passengers under two contracts with one id
   * where there were three people and one contract. The pods are read as
   * what they hold: a save can put anything there. */
  function alreadyHave(G, offerId) {
    var list = G.missions || [];
    for (var i = 0; i < list.length; i++) if (list[i].id === offerId) return true;
    var pods = Array.isArray(G.pods) ? G.pods : [];
    for (var p = 0; p < pods.length; p++) {
      var ps = pods[p] && Array.isArray(pods[p].passages) ? pods[p].passages : [];
      for (var k = 0; k < ps.length; k++) if (ps[k] && ps[k].id === offerId) return true;
    }
    return (G.doneMissions || {})[offerId];
  }

  /* ---- freight you are carrying FOR somebody ----------------------------
   * accept() puts the contract's cargo in your hold for nothing, which is
   * the right feel — a haul is freight handed over at the dock, not a thing
   * you buy — and it left a hole you could drive a freighter through: sell
   * it at the next port and walk away with the whole value of the cargo for
   * a fee of a few hundred credits. Measured on the board as it stands:
   * twelve tonnes of AI cores is 50,400 credits of freight against an 829
   * credit fee, and seven offers in seven hundred were in that bracket.
   *
   * It was a hole before the fuel chain was repriced and it would have been
   * the best trade in the game after, which is what makes it this change's
   * business rather than somebody else's.
   *
   * So contract freight is BONDED: it counts against your hold and it is
   * not yours to sell. Deliberately not the same as "cannot be got rid of"
   * — you can still jettison it, and jettisoning somebody's freight is a
   * breach you chose, with the contract failing the way any undelivered
   * contract fails. What is closed is selling it and keeping the money,
   * which is not a choice, it is an accounting mistake.
   *
   * Counted rather than flagged per tonne: the hold is a bag of tonnages,
   * not a list of crates, so "how much of this commodity is spoken for" is
   * the only question that can honestly be asked of it.
   */
  function bondedTonnes(G, cid) {
    var list = (G && G.missions) || [];
    var n = 0;
    for (var i = 0; i < list.length; i++) {
      /* Freight aboard one of YOUR OTHER SHIPS is bonded there, not here —
       * see loadOnto. Counting it against this hold would refuse you the
       * sale of tonnes you never had. */
      if (list[i] && list[i].cid === cid && !list[i].carrier) n += list[i].tonnes || 0;
    }
    return n;
  }

  /* How much of what you are holding you may actually sell. */
  function sellableTonnes(G, cid, held) {
    return Math.max(0, (held || 0) - bondedTonnes(G, cid));
  }

  /* And which contract is holding it, for a refusal that teaches the rule
   * rather than one that reads as a broken button. */
  function bondHolder(G, cid) {
    var list = (G && G.missions) || [];
    for (var i = 0; i < list.length; i++) {
      if (list[i] && list[i].cid === cid && !list[i].carrier) return list[i];
    }
    return null;
  }

  /* ---- a contract aboard a ship you are not in -------------------------
   * Astra: "set it up so that I can load mission items onto NPC, player
   * owned ships." A haul, a disposal run, a parcel or a passage goes across
   * to a ship of yours on the same clamp, and from then on it is HER
   * contract: the freight is in her hold and off your bond, the people are
   * in her berths, and when a standing order puts her alongside the
   * destination the harbour takes delivery and the fee lands wherever you
   * are. That is what delegating a run is FOR — the alternative, where she
   * sits at the far end holding the freight until you turn up to hand it
   * over yourself, is a longer way of carrying it in your own hold.
   *
   * `carrier` is the record id, and it is the ONE field that says which
   * ship a contract is riding on. Everything that reads a contract asks it:
   * the bond above, the deadline below, the desk you dock at, and the
   * arrival in Fleet.tick.
   */
  function carriedBy(G, recId) {
    var list = (G && G.missions) || [], out = [];
    for (var i = 0; i < list.length; i++) if (list[i] && list[i].carrier === recId) out.push(list[i]);
    return out;
  }

  /* The Trade order's one refusal (fleettrade.js BUSY), with the sentence
   * itself as the fallback for a harness that has not loaded the module. */
  function tradingWhy() {
    var FT = global.FleetTrade;
    return (FT && FT.BUSY) || 'she is trading on your account - stand her down first';
  }

  /* Could this contract go across to her, here, now? The refusals are in
   * words because a greyed row that will not say why reads as a bug. The
   * hold and berth arithmetic is the fleet's (Fleet.capacityOf) — the
   * record has no live ship to read those off. */
  function loadRefusal(G, rec, m, port) {
    var Fleet = global.Fleet;
    if (!Fleet || !rec || !m) return 'no such ship';
    if (rec.order) return 'she is under way';
    /* Trading on your own account (fleettrade.js, 2026-12-28): she sells
     * whatever legal cargo is aboard at each stop and may cast off at her
     * next decision, so a contract's freight is refused in the order's
     * one sentence. */
    if (rec.merchant) return tradingWhy();
    /* ...and she has to be ON it: a ship on your wing or in orbit still
     * names her last port (Fleet.offBerth, 2026-12-23). */
    if (!port || rec.port !== port.id || (global.Fleet && global.Fleet.offBerth && global.Fleet.offBerth(rec))) {
      return 'you have to be on the same clamp as her';
    }
    if (rec.star && G.here && rec.star !== G.here.id) return 'she is at another star';
    if (m.carrier === rec.id) return 'already aboard her';
    if (m.carrier) return 'aboard another of your ships';
    /* A chapter of somebody's story wants the person it was written for.
     * Arcs.onStepComplete casts the next chapter at the dock you are
     * standing on, and a hired pilot is not the one they are talking to. */
    if (m.campaign) return 'they want you to bring this yourself';
    /* IN-SYSTEM ONLY, because that is the only order she can fly. A run
     * whose destination is another star has no timetable she can join. */
    if (!m.toPortId || (m.toStarId && G.here && m.toStarId !== G.here.id)) {
      return 'that run leaves the system, and she cannot jump';
    }
    var cap = Fleet.capacityOf(rec);
    if (m.type === 'passage') {
      var seats = cap.seats - (rec.passengers || 0);
      if (cap.seats <= 0) return 'she has no berths — a habitation unit trades hold for people';
      if ((m.souls || 0) > seats) return 'needs ' + m.souls + ' berths, she has ' + seats + ' free';
      if ((G.ship.passengers || 0) < (m.souls || 0)) return 'they are not aboard you to move';
      /* THEY LOOK AT HER MANIFEST TOO. passageRefusal reads yours; a ship
       * of yours with drums in the hold gets the same answer from the same
       * severity table, or the rule would have a door in it the width of a
       * second hull. */
      var Combat = global.Combat;
      if (Combat && Combat.contrabandSeverity && m.faction) {
        for (var cc in (rec.cargo || {})) {
          if (!(rec.cargo[cc] > 0)) continue;
          if (Combat.contrabandSeverity(G, cc, m.faction) > 0) {
            var Eco = global.Economy, nm = (Eco && Eco.BY_ID[cc] && Eco.BY_ID[cc].name) || cc;
            return 'they saw her manifest — nobody boards over ' + nm.toLowerCase();
          }
        }
      }
    } else {
      var free = cap.cargoCap - cap.holdUsed;
      if ((m.tonnes || 0) > free) return 'needs ' + m.tonnes + 't of hold, she has ' + Math.floor(free) + 't';
      if ((G.ship.cargo[m.cid] || 0) + 1e-9 < (m.tonnes || 0)) return 'the freight is not in your hold to move';
    }
    return null;
  }

  function loadOnto(G, rec, m, port, hooks) {
    var why = loadRefusal(G, rec, m, port);
    if (why) return { ok: false, why: why };
    var Sim = global.Sim;
    if (m.type === 'passage') {
      G.ship.passengers = Math.max(0, (G.ship.passengers || 0) - (m.souls || 0));
      rec.passengers = (rec.passengers || 0) + (m.souls || 0);
    } else {
      G.ship.cargo[m.cid] = (G.ship.cargo[m.cid] || 0) - m.tonnes;
      if (G.ship.cargo[m.cid] <= 1e-9) delete G.ship.cargo[m.cid];
      rec.cargo = rec.cargo || {};
      rec.cargo[m.cid] = (rec.cargo[m.cid] || 0) + m.tonnes;
    }
    m.carrier = rec.id;
    if (Sim) Sim.refreshShip(G.ship);
    if (hooks && hooks.say) {
      hooks.say((m.type === 'passage' ? m.souls + ' passengers' : m.tonnes + 't of ' + m.cid) +
                ' across to the ' + rec.name + ' — her contract now', 5);
    }
    return { ok: true };
  }

  /* Back the other way. The same clamp rule, and your own hold has to have
   * the room — which it may not, since you filled it after she took the
   * freight. */
  function unloadRefusal(G, rec, m, port) {
    var Sim = global.Sim, Combat = global.Combat;
    if (!rec || !m || m.carrier !== rec.id) return 'not aboard her';
    if (rec.order) return 'she is under way';
    /* As loadRefusal: a ship trading on your own account is refused the
     * same way (2026-12-28). She cannot take the order with a contract
     * aboard, so this is the second line of defence. */
    if (rec.merchant) return tradingWhy();
    /* ...and she has to be ON it: a ship on your wing or in orbit still
     * names her last port (Fleet.offBerth, 2026-12-23). */
    if (!port || rec.port !== port.id || (global.Fleet && global.Fleet.offBerth && global.Fleet.offBerth(rec))) {
      return 'you have to be on the same clamp as her';
    }
    if (m.type === 'passage') {
      var seats = Combat ? Combat.seatsFree(G.ship) : 0;
      if ((m.souls || 0) > seats) return 'needs ' + m.souls + ' berths, you have ' + seats + ' free';
    } else {
      var free = G.ship.cargoCap - (Sim ? Sim.cargoMass(G.ship) : 0);
      if ((m.tonnes || 0) > free) return 'need ' + m.tonnes + 't of hold space';
    }
    return null;
  }

  function unloadFrom(G, rec, m, port, hooks) {
    var why = unloadRefusal(G, rec, m, port);
    if (why) return { ok: false, why: why };
    if (m.type === 'passage') {
      rec.passengers = Math.max(0, (rec.passengers || 0) - (m.souls || 0));
      G.ship.passengers = (G.ship.passengers || 0) + (m.souls || 0);
    } else {
      rec.cargo[m.cid] = (rec.cargo[m.cid] || 0) - m.tonnes;
      if (rec.cargo[m.cid] <= 1e-9) delete rec.cargo[m.cid];
      G.ship.cargo[m.cid] = (G.ship.cargo[m.cid] || 0) + m.tonnes;
    }
    m.carrier = null;
    if (global.Sim) global.Sim.refreshShip(G.ship);
    if (hooks && hooks.say) hooks.say('Back aboard you — your contract again', 4);
    return { ok: true };
  }

  /* THE HARBOUR TAKES DELIVERY. Called by Fleet.tick the instant a ship
   * of yours is alongside; `port` is where she is. Settles every contract
   * she is carrying for that port and returns the lines to be read out,
   * because the desk it happens at may be three stars from the player.
   *
   * The same arithmetic completeAtDock uses — the fee, the standing, the
   * late cut on a passage — with the one difference that nothing about
   * the trip was being shot at: a ship on a timetable is not in the
   * encounter system. */
  /* WORKING A FINE OFF (combat.js garnish, 2026-11-18): while you owe a
   * faction, half of each of its contract fees goes to the debt. Every
   * contract payment in this file comes through here, so none can forget
   * to. Returns what you keep; `note` is the line to add to whatever the
   * contract says on completion. */
  function creditFor(G, m, pay) {
    var C = global.Combat;
    var g = C && C.garnish ? C.garnish(G, m.faction, pay) : { kept: pay, took: 0, left: 0 };
    G.ship.credits += g.kept;
    g.note = g.took ? ('  (' + g.took + ' cr to your fine with ' + (m.factionName || factionName(G, m.faction)) + ', ' +
                       (g.left ? g.left + ' cr still owed)' : 'now paid off)')) : '';
    return g;
  }
  function factionName(G, fac) {
    var f = G.galaxy && G.galaxy.factionById ? G.galaxy.factionById[fac] : null;
    return (f && f.name) || 'them';
  }

  /* A partner's ship (favours.js) splits what she earns with her captain. */
  function partnerShare(G, rec, pay) {
    var F = global.Favours;
    return (rec && rec.partner && F && F.partnerCut) ? F.partnerCut(G, rec, pay) : pay;
  }

  function deliverByCarrier(G, rec, port, t) {
    var lines = [], list = G.missions || [];
    for (var i = list.length - 1; i >= 0; i--) {
      var m = list[i];
      if (!m || m.carrier !== rec.id) continue;
      if (!m.toPortId || m.toPortId !== port.id) continue;
      if (m.type === 'passage') {
        rec.passengers = Math.max(0, (rec.passengers || 0) - (m.souls || 0));
        var cut = passageCut({ t: t }, m);
        var gp = creditFor(G, m, partnerShare(G, rec, cut.pay));
        bumpStanding(G, m.faction, cut.standing);
        lines.push(rec.name + ' at ' + port.name + ': ' + cut.text + gp.note);
      } else {
        var held = (rec.cargo && rec.cargo[m.cid]) || 0;
        if (held + 1e-9 < (m.tonnes || 0)) {
          /* She arrived without it — jettisoned, or robbed on the way.
           * The contract sits, as it would for you, until the deadline. */
          lines.push(rec.name + ' is at ' + port.name + ' without the ' + m.cid +
                     ' — the contract stands unmet');
          continue;
        }
        rec.cargo[m.cid] = held - m.tonnes;
        if (rec.cargo[m.cid] <= 1e-9) delete rec.cargo[m.cid];
        var mine = partnerShare(G, rec, m.pay);
        var gm = creditFor(G, m, mine);
        bumpStanding(G, m.faction, STANDING_WIN[m.type] || 3);
        lines.push(rec.name + ' delivered at ' + port.name + ' — ' + m.pay + ' cr' +
                   (mine !== m.pay ? ' (' + mine + ' to you, ' + (m.pay - mine) + ' to ' +
                                     rec.partner.name + ')' : '') + gm.note);
      }
      (G.doneMissions = G.doneMissions || {})[m.id] = true;
      list.splice(i, 1);
    }
    return lines;
  }

  function accept(G, offer, hooks) {
    var Sim = global.Sim;
    if (alreadyHave(G, offer.id)) return { ok: false, why: 'already taken' };

    /* PEOPLE, NOT TONNES. Everything about the refusal is in one function
     * so the board's greyed row and the button that says no give the same
     * reason in the same words. */
    var unlicensed = licenceRefusal(G, offer);
    if (unlicensed) return { ok: false, why: unlicensed };

    if (offer.type === 'passage') {
      var no = passageRefusal(G, offer);
      if (no) return { ok: false, why: no };
      G.ship.passengers = (G.ship.passengers || 0) + offer.souls;
    } else if (offer.type === 'watch' || offer.type === 'walkin') {
      /* The door is the only hard gate, and it is a door you opened by
       * being well thought of (intel.js signRefusal). */
      var shut = global.Intel ? global.Intel.signRefusal(G, offer) : null;
      if (shut) return { ok: false, why: shut };
    } else if (offer.type === 'survey' || offer.type === 'sweep' ||
               offer.type === 'recovery' || offer.type === 'found') {
      /* Nothing goes aboard at signing. The deliverable is a file, or a
       * pod that is still sitting on a world. A prospect contract is NOT
       * here: its tonnage is cargo you go and dig, and the hold check
       * below is the honest one for it - except that nothing is handed
       * over at the desk, so it must not be credited either. */
    } else {
      var free = G.ship.cargoCap - Sim.cargoMass(G.ship);
      /* Goods you bring may be aboard already, and those need no second
       * hold (2027-01-01: a load for a war, or fuel for a dark relay, was
       * refused to the ship that had it with her). */
      if (offer.bring) free += Math.min(offer.tonnes, (G.ship.cargo || {})[offer.cid] || 0);
      if (offer.tonnes > free + 1e-9) {
        return { ok: false, why: 'need ' + offer.tonnes + 't of hold space' };
      }
      /* A prospect contract hands you nothing: you are being paid to go
       * and get it off a world. Every other freight contract is loaded at
       * the desk. */
      /* Nor does a contract that asks you to BRING the goods (a relay's
       * RTG fuel, relayOffers): you source them. */
      if (offer.type !== 'prospect' && !offer.bring) {
        G.ship.cargo[offer.cid] = (G.ship.cargo[offer.cid] || 0) + offer.tonnes;
      }
    }
    Sim.refreshShip(G.ship);
    (G.missions = G.missions || []).push({
      id: offer.id, type: offer.type, cid: offer.cid, tonnes: offer.tonnes,
      souls: offer.souls || 0,
      fromName: offer.fromName, toPortId: offer.toPortId || null,
      toStarId: offer.toStarId || null, toName: offer.toName,
      faction: offer.faction, pay: offer.pay, deadline: offer.deadline,
      /* When YOU signed, which is what the dawdling clock runs from. A
       * contract taken late in its own window is not the same as one taken
       * fresh and then sat on. Absent on contracts signed before
       * 2026-11-13; dawdle() reads that as timely, so old saves are
       * unaffected. */
      took: G.t,
      text: offer.text,
      /* Carried, not regenerated. A contract you signed a week ago has to
       * still say what it said when you signed it. */
      desc: offer.desc || null,
      campaign: offer.campaign || false, factionId: offer.factionId,
      /* WHICH KIND OF CAMPAIGN. A generated faction arc and an authored
       * power chain both ride the `campaign` flag, and only this field
       * tells arcs.js which of the two settled — drop it here and the
       * chain delivers chapter one and then simply stops, which is what
       * happened. */
      power: offer.power || null,
      arcId: offer.arcId, step: offer.step,
      /* A courier's parcel: what is in it, and whether the seal is still
       * somebody else's word. Absent on contracts signed before 2026-11-01
       * and on campaign chapters, which read as clean and unknown. */
      contents: offer.contents || null,
      sealed: offer.type === 'courier' ? true : undefined,
      /* FIELDWORK (fieldwork.js). Absent on every other contract, which
       * is why they are spelled out rather than copied wholesale: a
       * contract is a record, not a view of the offer it came from. */
      /* A dig's supplies or relief crew (digOffers): which dig it feeds. */
      dig: offer.dig || null, digBody: offer.digBody || null,
      /* A relay's RTG fuel (relayOffers): the lapse it fixes, and that the
       * goods were yours to bring. */
      relayLapse: offer.relayLapse || null, warLine: offer.warLine || null, bring: offer.bring || false,
      hop: offer.hop || false, hours: offer.hours || 0,
      dark: offer.dark || false, foundFrom: offer.foundFrom,
      claimKey: offer.claimKey || null,
      fixKey: offer.fixKey || null, siteId: offer.siteId || null,
      siteName: offer.siteName || null, ownerFac: offer.ownerFac || null,
      needStanding: offer.needStanding,
      droneId: offer.droneId || null, owner: offer.owner || null,
      surveyKey: offer.surveyKey || null, bodyId: offer.bodyId || null,
      bodyName: offer.bodyName || null,
      covFrom: offer.covFrom, covWant: offer.covWant,
      starId: offer.starId || null, sweepFrom: offer.sweepFrom,
      nothingPay: offer.nothingPay
    });
    if (global.Fieldwork) global.Fieldwork.onAccept(G, G.missions[G.missions.length - 1]);
    if (global.Intel) global.Intel.onAccept(G, G.missions[G.missions.length - 1]);
    /* A campaign hook (chapter zero of a faction's chain) also opens the
     * chain's own progress record — everything after this rides on it. */
    if (offer.campaign) {
      G.campaigns = G.campaigns || {};
      G.campaigns[offer.factionId] = { arcId: offer.arcId, step: offer.step, status: 'active' };
    }
    if (hooks && hooks.say) hooks.say('Contract signed: ' + offer.text, 4);
    if (hooks && hooks.sound) hooks.sound('click');
    /* Signed at the desk it goes to, with the goods already aboard: settled
     * there and then, not at the next docking. */
    if (offer.warLine && G.ship.docked === offer.toPortId && G.sys && ((G.ship.cargo || {})[offer.cid] || 0) >= offer.tonnes) {
      completeAtDock(G, G.sys.byId[offer.toPortId], G.sys, G.t, hooks);
    }
    return { ok: true };
  }

  /* Called every dock. Completion needs the destination AND the freight —
   * a courier who sold the parcel arrives with nothing to hand over and the
   * contract just sits there until the deadline does its work. */
  /* THEY GET OFF WHERE THEY FIND OUT, not where you were taking them.
   *
   * passageRefusal keeps contraband off the ship at the door, which covers
   * the honest case and none of the interesting one: load the stuff after
   * they are aboard and the check has already happened. So it is asked
   * again at every dock, because a dock is the first place somebody who
   * has changed their mind can act on it. The contract is void, there is no
   * fee, and the flag whose people you did this to remembers.
   *
   * Every dock rather than only the destination, and that asymmetry is the
   * point: a stop on the way is exactly where you would pick up the cargo
   * you did not want them to see. */
  function passengersWalkOff(G, port, hooks) {
    var Combat = global.Combat;
    if (!Combat || !Combat.contrabandAboardFor) return;
    if (!(G.ship.passengers > 0)) return;
    var list = G.missions || [];
    for (var i = list.length - 1; i >= 0; i--) {
      var m = list[i];
      if (m.type !== 'passage') continue;
      var dirty = m.faction ? Combat.contrabandAboardFor(G, m.faction) : null;
      if (!dirty) continue;
      G.ship.passengers = Math.max(0, (G.ship.passengers || 0) - (m.souls || 0));
      bumpStanding(G, m.faction, -STANDING_LOSS);
      (G.doneMissions = G.doneMissions || {})[m.id] = true;
      list.splice(i, 1);
      if (hooks && hooks.say) {
        hooks.say('Your passengers have walked off at ' + port.name +
                  ' — they found the ' + dirty.name.toLowerCase() + '. No fee.', 8);
      }
      if (hooks && hooks.sound) hooks.sound('warn');
    }
    if (global.Sim) global.Sim.refreshShip(G.ship);
  }

  /* The captain's log on the F5 NOTES tab (journal.js), when it is loaded.
   * Required directly under node, where the tests may not have loaded it. */
  function jot(G, kind, text) {
    var J = global.Journal;
    if (!J && typeof require !== 'undefined') { try { J = require('./journal.js'); } catch (e) { J = null; } }
    if (J && G) J.add(G, kind, text);
  }

  /* The contracts fieldwork.js settles on its own terms. Listed rather
   * than guessed at, so adding one there without saying so here fails
   * loudly in a test rather than quietly on a dock. */
  var FIELDWORK_TYPES = { survey: 1, sweep: 1, prospect: 1, recovery: 1, found: 1 };
  /* The three routes out of a classified find (intel.js). Settled there,
   * for the same reason: none of them is freight. */
  var INTEL_TYPES = { watch: 1, walkin: 1 };

  function completeAtDock(G, port, sys, t, hooks) {
    var Sim = global.Sim;
    passengersWalkOff(G, port, hooks);
    var list = G.missions || [];
    for (var i = list.length - 1; i >= 0; i--) {
      var m = list[i];
      var here = (m.toPortId && m.toPortId === port.id) ||
                 (m.toStarId && G.here && m.toStarId === G.here.id);
      if (!here) continue;
      /* HER CONTRACT, NOT YOURS. The freight is in another ship's hold and
       * the harbour settles it when SHE is alongside (deliverByCarrier).
       * Without this, docking here ahead of her nagged "contract needs Xt
       * aboard" about tonnes you deliberately do not have. */
      if (m.carrier) continue;
      /* A sabotage settles when the torpedo lands (onSabotage), not at a dock;
       * a void contact is the road not taken. */
      if (m.type === 'sabotage' || m.choiceVoid) continue;

      /* A passage settles on people rather than on freight, and it can
       * settle badly: somebody who spent the trip locked in a hold with
       * contraband gets off here and is not paying for the privilege. */
      if (m.type === 'passage') {
        var aboard = Math.min(m.souls || 0, G.ship.passengers || 0);
        G.ship.passengers = Math.max(0, (G.ship.passengers || 0) - aboard);
        Sim.refreshShip(G.ship);
        (G.doneMissions = G.doneMissions || {})[m.id] = true;
        list.splice(i, 1);
        if (aboard < (m.souls || 0)) {
          /* Somebody did not arrive. There is no partial payment for that
           * and there should not be. */
          bumpStanding(G, m.faction, -STANDING_LOSS * 2);
          jot(G, 'mission', 'Passage failed at ' + port.name + ': ' + ((m.souls || 0) - aboard) + ' of ' + m.souls + ' did not arrive');
          if (hooks && hooks.say) {
            hooks.say('PASSAGE FAILED — ' + ((m.souls || 0) - aboard) +
                      ' of ' + m.souls + ' did not arrive. No fee.', 8);
          }
          if (hooks && hooks.sound) hooks.sound('warn');
          continue;
        }
        var cut = passageCut(G, m);
        var gc = creditFor(G, m, cut.pay);
        if (global.Tutorial) global.Tutorial.note(G, 'contract', { id: m.id, pay: cut.pay });
        jot(G, 'mission', 'Passage to ' + port.name + ' done: ' + cut.text + gc.note);
        bumpStanding(G, m.faction, cut.standing);
        if (hooks && hooks.say) hooks.say(cut.text + gc.note, 6);
        if (hooks && hooks.sound) hooks.sound(cut.pay > 0 ? 'pay' : 'warn');
        if (m.dig) digDelivered(G, m, t, hooks, sys);
        if (m.campaign && global.Arcs) global.Arcs.onStepComplete(G, m, port, sys, t, hooks);
        continue;
      }

      /* FIELDWORK settles on data, not tonnes (fieldwork.js). It returns
       * false when the work is not done, which leaves the contract on the
       * books exactly as an underfilled hold does. */
      if (global.Intel && INTEL_TYPES[m.type]) {
        if (global.Intel.settle(G, port, sys, t, m, hooks)) {
          (G.doneMissions = G.doneMissions || {})[m.id] = true;
          list.splice(i, 1);
        }
        continue;
      }
      if (global.Fieldwork && FIELDWORK_TYPES[m.type]) {
        if (global.Fieldwork.settle(G, port, sys, t, m, hooks)) {
          (G.doneMissions = G.doneMissions || {})[m.id] = true;
          list.splice(i, 1);
          if (m.campaign && global.Arcs) global.Arcs.onStepComplete(G, m, port, sys, t, hooks);
        }
        continue;
      }

      var held = G.ship.cargo[m.cid] || 0;
      if (held + 1e-9 < m.tonnes) {
        if (hooks && hooks.say) {
          hooks.say('Contract needs ' + m.tonnes + 't of ' + m.cid +
                    ' aboard — you have ' + held.toFixed(0) + 't', 5);
        }
        continue;
      }
      G.ship.cargo[m.cid] = held - m.tonnes;
      if (G.ship.cargo[m.cid] <= 1e-9) delete G.ship.cargo[m.cid];
      Sim.refreshShip(G.ship);
      var gh = creditFor(G, m, m.pay);
      /* Captain Halloway's last lesson is a delivery (tutorial.js). */
      if (global.Tutorial) global.Tutorial.note(G, 'contract', { id: m.id, pay: m.pay });
      chargeDawdle(G, m, t, hooks);
      bumpStanding(G, m.faction, STANDING_WIN[m.type] || 3);
      (G.doneMissions = G.doneMissions || {})[m.id] = true;
      list.splice(i, 1);
      jot(G, 'mission', 'Contract complete at ' + port.name + ': ' + m.tonnes + ' t of ' +
          ((global.Economy && global.Economy.BY_ID && global.Economy.BY_ID[m.cid] && global.Economy.BY_ID[m.cid].name) || m.cid) +
          ', ' + m.pay + ' cr' + gh.note);
      if (hooks && hooks.say) hooks.say('Contract complete — ' + m.pay + ' cr' + gh.note, gh.took ? 7 : 5);
      if (hooks && hooks.sound) hooks.sound('pay');
      if (m.dig) digDelivered(G, m, t, hooks, sys);
      if (m.relayLapse) relayDelivered(G, m, t, hooks);
      if (m.warLine) warLoadIn(G, m, sys, t, hooks);
      /* A campaign chapter settling is what casts the next one — see
       * arcs.js. Ordinary contracts have no `campaign` flag and this is a
       * no-op for them. */
      if (m.campaign && global.Arcs) global.Arcs.onStepComplete(G, m, port, sys, t, hooks);
    }
  }

  /* WHAT THE TRIP WAS LIKE, in credits. The fee is the fee; what varies is
   * how much of it these people are willing to hand over having arrived.
   *
   * Astra picked the three things passengers react to, and two of them land
   * here. Being shot at is recorded while it happens (Combat marks the
   * contract), because the hull damage is long repaired by the time anyone
   * is paying; arriving late is read off the clock. The third — who they
   * are travelling with — is checked at the door in passageRefusal, which
   * is the only place it can be checked honestly, since by the time they
   * are aboard the decision is already made. */
  var ROUGH_TRIP_CUT = 0.45;      // of the fee, for a trip spent under fire
  var LATE_CUT = 0.40;

  function passageCut(G, m) {
    var pay = m.pay, why = [], standing = STANDING_WIN.passage || 4;
    if (m.rough) {
      pay = Math.round(pay * (1 - ROUGH_TRIP_CUT));
      standing -= 3;
      why.push('they were shot at');
    }
    if (G.t !== undefined && m.deadline && G.t > m.deadline) {
      pay = Math.round(pay * (1 - LATE_CUT));
      standing -= 2;
      why.push('you were late');
    }
    var text = why.length
      ? 'Passage ends — ' + pay + ' cr (' + why.join(', ') + ')'
      : 'Passage ends — ' + pay + ' cr, and they say so';
    return { pay: pay, standing: standing, text: text };
  }

  /* THE PASSENGERS WHO WERE IN THE HULL YOU LOST (2026-12-23, wing.js: the
   * pod boards a ship of yours). A contract with no `carrier` rides in
   * G.ship, and once you step into the ship that took your pod G.ship is
   * HER, with her own passengers. Left alone, the dead ship's passage was
   * settled at its port out of her people: it PAID, took her three off,
   * and then her own contract failed for want of them. People are not
   * tonnes. So before you board, every such passage fails here, by the
   * words and the cost a dock gives one whose people did not arrive.
   * Freight is left: the debt stands and any tonnes of the kind will
   * settle it, as they would have in the free Talon. */
  function lostWithHull(G, hooks) {
    var list = G.missions || [], n = 0;
    for (var i = list.length - 1; i >= 0; i--) {
      var m = list[i];
      if (!m || m.carrier || m.type !== 'passage' || m.choiceVoid) continue;
      bumpStanding(G, m.faction, -STANDING_LOSS * 2);
      (G.doneMissions = G.doneMissions || {})[m.id] = true;
      list.splice(i, 1);
      jot(G, 'mission', 'Passage failed: ' + (m.souls || 0) + ' of ' + (m.souls || 0) + ' were lost with the ship');
      if (hooks && hooks.say) hooks.say('PASSAGE FAILED — ' + (m.souls || 0) + ' of ' + (m.souls || 0) + ' were lost with the ship. No fee.', 8);
      n++;
    }
    return n;
  }

  /* THE CONTRACTS A LOST SHIP OF YOURS CARRIED (2026-12-28, Follow me
   * stage 2; shippod.js cast). Her passengers are in her pod, and their
   * passage goes with them: it is taken off your books here and handed
   * back, to ride in the pod's record until you bring them aboard (it
   * comes back with no carrier) or a tender lands them (endQuietly).
   * Freight follows the rule lostWithHull wrote for your own lost hull:
   * the debt stands and passes to you, so its `carrier` is cleared and
   * any tonnes of the kind will settle it. */
  function takePassages(G, recId) {
    var list = (G && G.missions) || [], out = [];
    for (var i = list.length - 1; i >= 0; i--) {
      var m = list[i];
      if (!m || m.carrier !== recId) continue;
      if (m.type === 'passage') { list.splice(i, 1); out.unshift(m); }
      else m.carrier = null;
    }
    return out;
  }

  /* A CONTRACT THAT ENDS WITH NOBODY AT FAULT (2026-12-28). The shape of
   * lostWithHull without its penalty: done, a line in the log, no fee, no
   * fine and no standing either way. For passengers a tender landed alive
   * at a port that was not theirs: they did not arrive, so no fee; you
   * did not lose them, so no penalty. Said only if the caller gives a
   * `say`. */
  function endQuietly(G, m, words, hooks) {
    if (!G || !m) return;
    var list = G.missions || [], i = list.indexOf(m);
    if (i >= 0) list.splice(i, 1);
    (G.doneMissions = G.doneMissions || {})[m.id] = true;
    if (words) jot(G, 'mission', words);
    if (words && hooks && hooks.say) hooks.say(words, 7);
  }

  function update(G, t, hooks) {
    var list = G.missions || [];
    for (var i = list.length - 1; i >= 0; i--) {
      var m = list[i];
      /* The other half of a settled choice: gone quietly. */
      if (m.choiceVoid) { (G.doneMissions = G.doneMissions || {})[m.id] = true; list.splice(i, 1); continue; }
      if (t <= m.deadline) continue;
      /* A LATE PASSAGE IS NOT A LATE PARCEL. Astra chose lateness as one of
       * the three things passengers react to, and the reaction is that they
       * are still aboard being late WITH you — so the contract does not
       * expire out from under them the way a haul's does. It stays live and
       * pays less (see passageCut); what expires here is only the patience
       * of anyone who has now been in your galley for twice as long as they
       * agreed to, which costs standing on a clock. */
      if (m.type === 'passage') {
        if (t <= m.deadline + PASSAGE_DEADLINE) continue;
        /* They get off whichever ship they are on. */
        var carrierRec = m.carrier && global.Fleet ? global.Fleet.byId(G, m.carrier) : null;
        if (carrierRec) carrierRec.passengers = Math.max(0, (carrierRec.passengers || 0) - (m.souls || 0));
        else G.ship.passengers = Math.max(0, (G.ship.passengers || 0) - (m.souls || 0));
        bumpStanding(G, m.faction, -STANDING_LOSS * 2);
        (G.doneMissions = G.doneMissions || {})[m.id] = true;
        list.splice(i, 1);
        if (hooks && hooks.say) {
          hooks.say('PASSAGE ABANDONED: ' + m.souls +
                    ' gave up waiting and got off wherever you last stopped.', 8);
        }
        if (hooks && hooks.sound) hooks.sound('warn');
        if (global.Sim) global.Sim.refreshShip(G.ship);
        continue;
      }
      var fine = Math.round(m.pay * FINE_FRACTION);
      G.ship.credits = Math.max(0, G.ship.credits - fine);
      bumpStanding(G, m.faction, -STANDING_LOSS);
      (G.doneMissions = G.doneMissions || {})[m.id] = true;
      list.splice(i, 1);
      if (hooks && hooks.say) {
        hooks.say('CONTRACT FAILED: ' + m.text + ' — fined ' + fine + ' cr', 7);
      }
      if (hooks && hooks.sound) hooks.sound('warn');
      if (m.campaign && global.Arcs) global.Arcs.onStepFailed(G, m, t, hooks);
    }
  }

  /* ---- standing ---------------------------------------------------------
   * One number per faction, clamped, moved by outcomes and by crime (the
   * combat module calls bumpStanding too). It is reputation, not law — the
   * law is the bounty ledger next door. */
  /* Mark every live passage as a rough trip. Called by Combat the moment
   * the player's hull takes a hit with people aboard — recorded then rather
   * than inferred later, because by the time anybody is paying the hull is
   * long since repaired and there is nothing left to read. */
  function passengersUnderFire(G) {
    var list = G.missions || [];
    var any = false;
    for (var i = 0; i < list.length; i++) {
      if (list[i].type !== 'passage' || list[i].rough) continue;
      list[i].rough = true;
      any = true;
    }
    return any;
  }

  /* A torpedo on a station: any sabotage contract against that port is
   * done, paid where you are, and a chain chapter casts its next one. */
  function onSabotage(G, sys, port, t, hooks) {
    var list = G.missions || [];
    for (var i = list.length - 1; i >= 0; i--) {
      var m = list[i];
      if (m.type !== 'sabotage' || m.toPortId !== port.id) continue;
      var gs = creditFor(G, m, m.pay);
      bumpStanding(G, m.faction, STANDING_WIN.haul || 3);
      (G.doneMissions = G.doneMissions || {})[m.id] = true;
      list.splice(i, 1);
      if (hooks && hooks.say) hooks.say('Contract complete - ' + port.name + ' is closed for a season. ' + m.pay + ' cr' + gs.note, 6);
      if (hooks && hooks.sound) hooks.sound('pay');
      if (m.campaign && global.Arcs) global.Arcs.onStepComplete(G, m, port, sys, t, hooks);
    }
  }

  function standing(G, fac) { return (G.standing || {})[fac] || 0; }

  function bumpStanding(G, fac, delta) {
    if (!fac) return;
    G.standing = G.standing || {};
    /* THE PIRATE MARK (combat.js, Phase 18) is a floor, pinned: a rise is
     * computed and not applied, and nothing else moves it either. */
    if (G.marks && G.marks[fac]) { G.standing[fac] = -100; return; }
    G.standing[fac] = Math.max(-100, Math.min(100, (G.standing[fac] || 0) + delta));
  }

  /* With G and a faction, a pinned mark reads as what it is: MARKED, and
   * how far along the road back you are. */
  /* ---- PATRONAGE: the standing you buy with business (2026-11-10) -------
   *
   * Astra's design: you gain faction level by bringing good trade to that
   * faction, say an increase of 2 for every 100,000 cr in berth fees, fuel,
   * equipment, ships and modules you have bought from its stations.
   *
   * SERVICES, NOT TRADE, and she chose that: berth fees, fuel, repairs,
   * outfitting, hulls. Money that lands in the power's pocket for something
   * it provided. Buying and selling CARGO at their markets is already its
   * own economy with its own feedback, and folding it in here would make
   * standing a second score for the thing the market is already scoring.
   *
   * AND IT IS CAPPED, which she also chose: twenty-five. Spending opens the
   * first doors - ordinary work, the first chain at either power - and
   * stops short of the sequels. A rich trader gets taken seriously; a rich
   * trader does not get handed fleet intelligence's own business because
   * they bought a lot of fuel. The cap is on what SPENDING is worth, not on
   * standing: flying the work still takes you to a hundred.
   *
   * TWO NUMBERS PER POWER, and the second is what makes the cap exact.
   * `spent` is the running total; `given` is how much standing that total
   * has already been worth. Granting the difference means a reload, a
   * refund or a re-entry cannot pay twice, and the cap is a clamp on
   * `given` rather than a thing we have to remember having applied. */
  var PATRON_PER = 100000;          // cr of services per step
  var PATRON_STEP = 2;              // standing per step
  var PATRON_CAP = 25;              // the most that spending alone is ever worth

  /* What a power is owed for: everything that is not cargo. The caller
   * names it so the log can say what the money went on. */
  function patronage(G, port, amount, what) {
    if (!G || !port || !(amount > 0)) return 0;
    amount = Math.round(amount);
    var fac = typeof port === 'string' ? port : port.faction;
    if (!fac) return 0;                       // nobody's berth, nobody's gratitude
    G.patron = G.patron || {};
    var rec = G.patron[fac] || (G.patron[fac] = { spent: 0, given: 0 });
    rec.spent += amount;
    var want = Math.min(PATRON_CAP, Math.floor(rec.spent / PATRON_PER) * PATRON_STEP);
    if (!(want > rec.given)) return 0;
    var gain = want - rec.given;
    rec.given = want;
    /* Through the ordinary gate, so a marked pilot cannot buy their way
     * back and every other rule about standing still applies. */
    bumpStanding(G, fac, gain);
    return gain;
  }

  /* What a power's books say your custom has been worth, for the UI. */
  function patronageOf(G, fac) {
    var rec = G && G.patron && G.patron[fac];
    return rec ? { spent: rec.spent, given: rec.given,
                   toNext: rec.given >= PATRON_CAP ? 0
                         : PATRON_PER - (rec.spent % PATRON_PER),
                   capped: rec.given >= PATRON_CAP } : null;
  }

  function standingLabel(v, G, fac) {
    var mk = G && fac && G.marks && G.marks[fac];
    if (mk) return 'MARKED ' + (mk.kills || 0) + '/' + ((global.Combat && global.Combat.MARK_KILLS) || 12);
    return v <= -40 ? 'HOSTILE' : v <= -10 ? 'cold'
         : v < 10 ? 'neutral' : v < 40 ? 'warm' : 'ALLIED';
  }

  /* ---- the seal ------------------------------------------------------------
   * Courier contracts whose parcels are aboard, in contract order. The hold
   * counts parcels in tonnes and not by name, so after a jettison the first
   * N contracts are taken to be the ones still aboard. */
  function parcelsAboard(G) {
    var n = Math.floor(((G.ship && G.ship.cargo && G.ship.cargo.parcel) || 0) + 1e-9);
    var out = [];
    (G.missions || []).forEach(function (m) {
      if (m.type === 'courier' && m.cid === 'parcel' && !m.carrier && out.length < n) out.push(m);
    });
    return out;
  }
  function sealedParcelsAboard(G) {
    return parcelsAboard(G).filter(function (m) { return m.sealed !== false; });
  }

  /* What you KNOW about a parcel, which is not what is in it. A good
   * scanner (the combat scanner's "the numbers", scan 2 and up) reads a
   * sealed parcel without breaking the seal, and is the first thing a
   * courier pilot has a specific reason to buy. */
  function parcelKnown(G, m) {
    if (!m || m.type !== 'courier') return null;
    var c = m.contents;
    var scan = (global.Combat && global.Combat.scanLevel) ? global.Combat.scanLevel(G.ship) : 0;
    if (!c) return { known: false, line: 'Sealed. ' + (scan >= 2 ? 'Your scanner reads nothing out of the ordinary.' : 'What is in it is their business.') };
    if (scan >= 2) {
      return { known: true, dirty: c.dirty, by: 'scanner',
               line: 'Sealed. Your scanner reads it: ' + c.name.toLowerCase() + '.' };
    }
    return { known: false, line: 'Sealed. What is in it is their business.' };
  }

  /* A customs search found it still sealed (combat.js, resolveScan).
   * Owner's decision, 2026-11-01: seized and fined, and the contract is
   * void, but NO standing hit, because a sealed parcel is not your crime.
   * You did not know; the seal was somebody else's word. */
  function seizeSealedParcel(G, m) {
    var list = G.missions || [];
    var i = list.indexOf(m);
    if (i >= 0) list.splice(i, 1);
    (G.doneMissions = G.doneMissions || {})[m.id] = true;
    if (G.ship.cargo.parcel) {
      G.ship.cargo.parcel = Math.max(0, G.ship.cargo.parcel - (m.tonnes || 1));
      if (G.ship.cargo.parcel <= 1e-9) delete G.ship.cargo.parcel;
    }
    jot(G, 'mission', 'Courier contract to ' + m.toName + ' void: customs seized the sealed parcel (' +
        (m.contents ? m.contents.name.toLowerCase() : 'contents unknown') + ')');
  }

  /* BREAKING THE SEAL. The contract voids: no fee, and a standing hit with
   * the client's flag for the breach. In exchange you know what you are
   * carrying. A dirty parcel becomes the tonne of contraband it always
   * was, so the ordinary hold, jettison and scan rules take it from here
   * and, opened, it IS your crime. A clean one stays aboard as a parcel
   * with nowhere to go. */
  function breakSeal(G, missionId, hooks) {
    var list = G.missions || [];
    var m = null;
    for (var i = 0; i < list.length; i++) if (list[i].id === missionId) { m = list[i]; break; }
    if (!m || m.type !== 'courier') return { ok: false, why: 'no such courier contract' };
    if (parcelsAboard(G).indexOf(m) < 0) return { ok: false, why: 'the parcel is not aboard' };
    var c = m.contents || { name: 'Papers, nothing more', cid: null, dirty: false };
    list.splice(list.indexOf(m), 1);
    (G.doneMissions = G.doneMissions || {})[m.id] = true;
    bumpStanding(G, m.faction, -STANDING_LOSS);
    if (c.cid) {
      G.ship.cargo.parcel = Math.max(0, (G.ship.cargo.parcel || 0) - (m.tonnes || 1));
      if (G.ship.cargo.parcel <= 1e-9) delete G.ship.cargo.parcel;
      G.ship.cargo[c.cid] = (G.ship.cargo[c.cid] || 0) + (m.tonnes || 1);
    }
    if (global.Sim) global.Sim.refreshShip(G.ship);
    var text = 'SEAL BROKEN — ' + c.name + '. The contract to ' + m.toName +
               ' is void, and ' + (m.fromName || 'the client') + ' will hear of it.' +
               (c.cid ? ' It is in your hold now, and it is yours.' : '');
    jot(G, 'mission', 'Broke the seal on a parcel for ' + m.toName + ': ' + c.name.toLowerCase());
    if (hooks && hooks.say) hooks.say(text, 8);
    if (hooks && hooks.sound) hooks.sound('warn');
    return { ok: true, contents: c, text: text };
  }

  /* ---- how far, from where you are now (2026-11-18) ----------------------
   * Astra: "I also want the missions to describe how far away the target
   * is." Read at DRAW time from the ship's position, not written into the
   * prose: planets move, and a distance fixed when the job was posted is
   * wrong by the time you have flown half of it. legKm above stays as it
   * is, because a fee must not wander while you read it; this line should.
   *
   * The time is a straight flip-and-burn at the hull's best acceleration
   * (t = 2*sqrt(d/a)): it ignores gravity and coasting, so it is a floor,
   * and the line says "at full burn" so nobody reads it as a schedule.
   * Null when there is nothing true to say (a survey of a body, a target
   * the save never recorded). */
  var AU_KM = 1.495978707e8;
  function fmtReachKm(km) {
    if (km < 1) return Math.round(km * 1000) + ' m';
    if (km < 1e6) return Math.round(km).toLocaleString('en-US') + ' km';
    if (km < 0.02 * AU_KM) return (km / 1e6).toFixed(2) + ' Mkm';
    return (km / AU_KM).toFixed(km < 10 * AU_KM ? 2 : 1) + ' AU';
  }
  function fmtReachTime(s) {
    if (s < 3600) return Math.max(1, Math.round(s / 60)) + ' min';
    if (s < 48 * 3600) return (s / 3600).toFixed(1) + ' h';
    return (s / 86400).toFixed(1) + ' days';
  }
  function reach(G, m) {
    if (!G || !m || !G.ship) return null;
    var Sim = global.Sim, V = global.V, Gx = global.Galaxy;
    if (m.toStarId && G.here && m.toStarId !== G.here.id) {
      var stars = (G.galaxy && G.galaxy.stars) || [], star = null;
      for (var i = 0; i < stars.length; i++) {
        if (stars[i].id === m.toStarId) { star = stars[i]; break; }
      }
      if (!star || !Gx || !Gx.distance3) return null;
      var ly = Gx.distance3(G.here, star);
      return { ly: ly, km: null, secs: null,
               text: ly.toFixed(1) + ' ly away, in the ' + star.name + ' system' };
    }
    var p = (m.toPortId && G.sys && G.sys.byId) ? G.sys.byId[m.toPortId] : null;
    if (!p) {
      return (m.toStarId && G.here && m.toStarId === G.here.id)
        ? { ly: 0, km: null, secs: null, text: 'in this system: any port will do' } : null;
    }
    if (G.ship.docked === p.id) return { ly: 0, km: 0, secs: 0, text: 'you are docked here' };
    if (!Sim || !V || !G.ship.pos) return null;
    var at;
    try { at = Sim.bodyPosition(p, G.sys, G.t); } catch (e) { return null; }
    if (!at) return null;
    var km = V.dist(G.ship.pos, at);
    /* The time. In the game, main.js answers with the intercept pip's own
     * solve, the faster of cruise and thrusters, as you would actually fly
     * it (global.MissionEta, cached there). The first draft printed a
     * flip-and-burn on thrusters alone - "2.2 days" for an hour's hop the
     * cruise drive does in minutes - which is the wrong number to plan a
     * deadline by. Where there is no main.js (the suites), the burn is
     * still the honest fallback, and says so. */
    var eta = global.MissionEta ? global.MissionEta(p.id) : null;
    if (eta && eta.secs > 0) {
      return { ly: 0, km: km, secs: eta.secs, drive: eta.drive,
               text: fmtReachKm(km) + ' from you, about ' + fmtReachTime(eta.secs) +
                     (eta.drive === 'cruise' ? ' by cruise' : ' on thrusters') };
    }
    if (global.MissionEta) {
      /* Its turn has not come yet (one solve every few frames): the
       * distance alone for a moment, rather than a number we know is wrong. */
      return { ly: 0, km: km, secs: null, text: fmtReachKm(km) + ' from you' };
    }
    var a = G.ship.maxAccel;                       // km/s^2
    var secs = a > 0 ? 2 * Math.sqrt(km / a) : null;
    return { ly: 0, km: km, secs: secs,
             text: fmtReachKm(km) + ' from you' +
                   (secs ? ', about ' + fmtReachTime(secs) + ' at full burn' : '') };
  }

  registerParcel();

  var Missions = {
    reach: reach, creditFor: creditFor,
    WINDOW: WINDOW,
    boardAt: boardAt, accept: accept,
    digDepot: digDepot, digDelivered: digDelivered, DIG_BATCH_T: DIG_BATCH_T,
    relayDelivered: relayDelivered, RELAY_PAY_PER_T: RELAY_PAY_PER_T,
    mailOffers: mailOffers, mailPay: mailPay, MAIL_CAP: MAIL_CAP,
    platformOffers: platformOffers, PLATFORM_PAY_MUL: PLATFORM_PAY_MUL,
    passageRefusal: passageRefusal, passageCut: passageCut,
    licenceRefusal: licenceRefusal,
    passengersUnderFire: passengersUnderFire, passengersWalkOff: passengersWalkOff,
    completeAtDock: completeAtDock, update: update, lostWithHull: lostWithHull,
    takePassages: takePassages, endQuietly: endQuietly,
    standing: standing,
    patronage: patronage,
    dawdle: dawdle, LATE_FROM: LATE_FROM,
    LATE_FREIGHT: LATE_FREIGHT, LATE_SOULS: LATE_SOULS, patronageOf: patronageOf,
    PATRON_PER: PATRON_PER, PATRON_STEP: PATRON_STEP, PATRON_CAP: PATRON_CAP, bumpStanding: bumpStanding, standingLabel: standingLabel,
    alreadyHave: alreadyHave,
    bondedTonnes: bondedTonnes, sellableTonnes: sellableTonnes, onSabotage: onSabotage,
    bondHolder: bondHolder,
    carriedBy: carriedBy, loadRefusal: loadRefusal, loadOnto: loadOnto,
    unloadRefusal: unloadRefusal, unloadFrom: unloadFrom,
    deliverByCarrier: deliverByCarrier,
    LEG_BASE: LEG_BASE, LEG_PER_T: LEG_PER_T, LEG_DIST: LEG_DIST,
    LEG_FLOOR: LEG_FLOOR, LEG_SHORT_KM: LEG_SHORT_KM,
    legFee: legFee, legKm: legKm, legHours: legHours,
    TEXT_MAX: TEXT_MAX, describe: describe, finish: finish,
    parcelOdds: parcelOdds, parcelContents: parcelContents,
    parcelsAboard: parcelsAboard, sealedParcelsAboard: sealedParcelsAboard,
    parcelKnown: parcelKnown, seizeSealedParcel: seizeSealedParcel, breakSeal: breakSeal,
    PARCEL_CLEAN: PARCEL_CLEAN, PARCEL_DIRTY: PARCEL_DIRTY
  };

  global.Missions = Missions;
  if (typeof module !== 'undefined' && module.exports) module.exports = Missions;
})(typeof window !== 'undefined' ? window : globalThis);
