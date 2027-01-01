/* economy.js — what worlds make, what they need, and what it costs.
 *
 * The design problem here is the same one the orbits had: the player can
 * skip a million seconds between two rendered frames, and a market that is
 * a stepped simulation would either have to catch up (slow, and drifting a
 * little further from "true" every jump) or quietly lie.
 *
 * So the market is built the same way the orbits are — as a FUNCTION OF
 * TIME. A port's stock of grain at t is a closed-form expression: its
 * baseline holding, a seasonal wobble, the decaying sawtooth left by every
 * scheduled freighter that has delivered grain there, and whatever the
 * player has personally done to it. Jump a year ahead and the number is
 * exact, not approximated, and it costs a few multiplies to evaluate.
 *
 * On top of that, ports NEAR THE SHIP run a genuine stepped simulation, so
 * the market you are actually standing in reacts continuously rather than
 * snapping between closed-form samples. The two paths are made to agree at
 * the boundary: a port going live is seeded from its analytic value, and a
 * port going dormant folds the difference it accumulated back into the same
 * player-perturbation ledger that trades use. There is exactly one number
 * that carries state across the boundary, and it decays.
 *
 * Prices come from scarcity, not from a table: how full the warehouse is
 * relative to what it can hold, times a structural factor for whether this
 * world is a natural exporter or importer of the thing. That is what makes
 * a trade route findable — a mining world's ore is cheap because it has
 * too much of it, not because a designer typed a low number.
 */
(function (global) {
  'use strict';

  var RNG = global.RNG || require('./rng.js');

  var DAY = 86400;
  var TAU = Math.PI * 2;

  /* ---- the goods -------------------------------------------------------
   * `tier` is roughly industrial sophistication: tier 0 comes out of soil
   * and water, tier 4 comes out of a fab that took a century to build. A
   * world can only make what its development level supports, which is the
   * whole reason trade exists in this game — nobody can make everything.
   *
   * `base` is credits per tonne at a neutral, half-full market. Radioactive
   * waste is the one negative entry: it is a good with negative value, so
   * every price expression involving it comes out backwards, and that is
   * the point rather than a bug. Loading it PAYS you.
   *
   * `bulk` is how many tonnes of hold one "unit" occupies — everything here
   * is priced and carried by the tonne, so bulk stays 1 and exists only so
   * a future low-density cargo (hydrogen, say, or passengers) has somewhere
   * to say so.
   */
  /* ---- THE FUEL CHAIN, AND THE PRICES IT DICTATES -----------------------
   * Astra's rule, in her words: "10 units of [waste] can be reprocessed
   * into 1 milfuel or 5 fissiles... 5 fissiles are needed to make 1 milfuel
   * at every milfuel factory."
   *
   * Two routes to a slug, meeting in the middle:
   *
   *     10 t waste    --(unlicensed plant)-->  5 t fissiles
   *     10 t waste    --(LICENSED plant)---->  1 t milfuel
   *      5 t fissiles --(milfuel factory)---->  1 t milfuel
   *     10 t waste    --(milfuel factory)---->  1 t milfuel   (2026-09-25)
   *
   * so the two routes agree on the arithmetic and the licence is the only
   * thing deciding which line a plant runs.
   *
   * THE PRICES ARE DERIVED FROM THE RATIO RATHER THAN TYPED BESIDE IT, and
   * that is the fix for the hole this chain shipped with. A slug used to be
   * 1,250 cr against 4,900 cr of feed, so every step of the chain except
   * the last one gained value and the last one threw three quarters of it
   * away. The defence at the time was that nothing simulates a port's
   * profit, so the loss reached nobody — which is true and beside the
   * point. Astra: "fix the ratio so that it is profitable to buy up the
   * radioactive waste and process it into fissiles and then into milfuel
   * slugs." A supply chain that loses money at its last step is not a
   * supply chain, whether or not anybody is charged for it.
   *
   * So a slug is priced as what it takes to make: five tonnes of fissile
   * feed plus the work of enriching them. The margin is the work.
   *
   * Writing it as arithmetic rather than as a number is the part that keeps
   * it true. Change FISSILE_PER_MILFUEL to four and the price follows;
   * change what a fissile is worth and it follows. There is no version of
   * this file where the ratio and the price disagree, which is exactly the
   * state it was in an hour ago.
   *
   * THE ENRICHED TONNE IS WORTH MANY TIMES THE FEED TONNE, and that is not
   * a game-balance choice — it is what enrichment IS. Four tonnes of the
   * five come out as something nobody wants; the fifth leaves as the thing
   * a warship's drive will burn. What balances it is not the price, it is
   * the SHELF: see milfuelShelf below, and the licence gate in combat.js
   * that makes carrying one an offence for anybody the navy has not
   * cleared. Scarce and restricted, not cheap.
   */
  var WASTE_PER_MILFUEL = 10;      // t of waste per slug, at a licensed plant
  var WASTE_PER_FISSILE = 2;       // t of waste per tonne of reclaimed fissile
  var FISSILE_PER_MILFUEL = 5;     // t of fissiles per slug, at a factory
  var FISSILE_BASE = 980;          // cr/t, what you dig up
  /* WHAT THE ENRICHING IS WORTH ON TOP, and it had to go up a long way.
   *
   * Astra: "make the factories more profitable, but also easier on the
   * player?" Those read as opposite asks and are not, because the factory's
   * problem was never its margin — it was that the margin was written at
   * BASE prices and then spent at MARKET ones. Measured across two hundred
   * systems: a factory pays 1.79x base for its feed (it is a desperate
   * importer of the one thing it cannot run without) and sells its product
   * at 0.95x (it is an exporter of it). Five tonnes of feed cost 8,770 and
   * the slug they became fetched 6,052. EVERY factory in the galaxy lost
   * 2,748 credits on every slug it made — a hundred per cent of them, not
   * most.
   *
   * 1.30 was never a margin, then. It was the margin a factory would have
   * had if it could buy at base, which nobody can.
   *
   * 2.20 is the number that survives contact with the market, and it is
   * measured rather than chosen: it is the first value at which NO factory
   * in two hundred systems loses money — 2.10 still left one in eight
   * under water, which is a rule with exceptions rather than a rule. At
   * 2.20 the median factory clears 1,339 credits a slug, about fifteen per
   * cent on its feed, and the worst-placed one in the galaxy clears 377.
   *
   * AND IT IS THE SAME LEVER FOR THE PLAYER, which is why both halves of
   * the ask are one change. Raising the slug's base raises what the factory
   * charges AND what a civilian buyer pays, so the run scales with it —
   * the player's leg pays more in absolute terms while the arithmetic
   * linking ratio to price stays exactly where it was. Nothing about the
   * chain's shape moved; the one number in it that was never true got
   * corrected. */
  var ENRICH_MARGIN = 2.20;
  var FEED_ID = 'fissile';
  var FEED_LOCAL_MAX = 1.18;   // a factory's feed is contracted, not panicked

  /* ---- PRICED BY WHAT A THING IS (2026-09-22) ----------------------------
   * Astra: the farms' produce "should be priced according to their traits."
   * So the two goods that came in with the farms do not carry a typed-in
   * base. They carry TRAITS, and the base is the product of them: a floor
   * for the kind of market the good trades in, times one factor per fact
   * about it. Each factor is the reason a buyer pays more or less:
   *
   *   perishable  x1.45  it spoils: nobody stockpiles it, so every tonne on
   *                      a shelf far from the farm is a tonne somebody flew
   *                      there fast — the carrying is priced in
   *   narcotic    x2.60  demand that does not fall when the price rises
   *   cultivated  x0.80  grown under glass, not synthesised in a plant: the
   *                      making is cheap, which is why the Syndicate farms it
   *   luxury      x2.20  bought by people with money to spare
   *   potency     xN     how much of the effect a tonne carries; 1 is street
   *
   * Checked against the table it joins: narcotics (a synthetic, not
   * perishable) would come out 420 x 2.6 = 1,092 against its listed 980, so
   * the ladder lands where the hand-typed prices already are. Gold buds come
   * out dearer than lab narcotics — perishable and premium outweigh cheap to
   * grow — and fruit sits between grain and aquaculture, because it is food
   * that has to be moved quickly. */
  var TRAIT_FLOOR = { agri: 60, luxury: 160, contraband: 420 };
  var TRAIT_FACTOR = { perishable: 1.45, narcotic: 2.6, cultivated: 0.8, luxury: 2.2 };
  function priceFromTraits(cat, traits) {
    var p = TRAIT_FLOOR[cat] || 60;
    for (var k in TRAIT_FACTOR) if (traits && traits[k]) p *= TRAIT_FACTOR[k];
    if (traits && traits.potency) p *= traits.potency;
    return Math.round(p / 5) * 5;
  }
  var FRUIT_TRAITS = { perishable: true };
  var GOLDBUD_TRAITS = { perishable: true, narcotic: true, cultivated: true, potency: 1.0 };

  var COMMODITIES = [
    { id: 'water',    name: 'Water',            tier: 0, base: 18,   cat: 'raw',
      blurb: "Life support, reaction feedstock, and the one cargo nobody has to be sold on. Cheap wherever there is ice and priceless four days past it." },
    { id: 'grain',    name: 'Grain',            tier: 0, base: 64,   cat: 'agri',
      blurb: "Bulk calories that keep in vacuum. Every habitat eats, and almost none of them grow enough." },
    { id: 'livestock',name: 'Livestock',        tier: 0, base: 128,  cat: 'agri',
      blurb: "Animals, alive, with everything that implies about air, water and the state of the hold on arrival. Pays well because most captains will not take the job." },
    { id: 'timber',   name: 'Timber',           tier: 0, base: 44,   cat: 'agri',
      blurb: "Grown, not milled from rock. Stations buy it for the reason the people in them want it: it is the one surface aboard that was never a machine." },
    { id: 'fish',     name: 'Aquaculture',      tier: 0, base: 96,   cat: 'agri',
      blurb: "Tank-raised protein, flash-frozen in the hold. A farm world with water sells it to every dry rock in reach." },

    { id: 'ores',     name: 'Metal ores',       tier: 1, base: 82,   cat: 'raw',
      blurb: "Crushed rock with metal still in it. Low value by the tonne, which is exactly why it moves in tonnes." },
    { id: 'rare',     name: 'Rare metals',      tier: 1, base: 640,  cat: 'raw',
      blurb: "The platinum group and what sits beside it. Dense, dull, and worth more than the deck it is standing on." },
    { id: 'hydrogen', name: 'Hydrogen fuel',    tier: 1, base: 55,   cat: 'raw', fuel: true,
      blurb: "Jump fuel. A gas giant refinery sells it for pennies and a farming co-op charges what it likes, which is most of what range actually means." },
    { id: 'fissile',  name: 'Fissiles',         tier: 1, base: FISSILE_BASE, cat: 'raw',
      blurb: "Enriched heavy metal in shielded flasks. Every station reactor runs on it, and every customs officer wants to know where yours came from." },

    { id: 'chemicals',name: 'Chemicals',        tier: 2, base: 210,  cat: 'industrial',
      blurb: "Industrial feedstock in drums: solvents, catalysts, the unglamorous middle of every supply chain." },
    { id: 'alloys',   name: 'Structural alloys',tier: 2, base: 265,  cat: 'industrial',
      blurb: "Beams, plate and structural section. What a station is made of, and what one being built eats by the shipload." },
    { id: 'textiles', name: 'Textiles',         tier: 2, base: 190,  cat: 'industrial',
      blurb: "Woven goods and technical fabric. Unexciting, steady, and the cargo that quietly pays a Mule's berth fees." },
    { id: 'farmmach', name: 'Farm machinery',   tier: 2, base: 480,  cat: 'industrial',
      blurb: "Harvesters, pumps and soil plant. An agricultural world buys it, breaks it, and buys it again." },

    { id: 'computers',name: 'Computers',        tier: 3, base: 1150, cat: 'tech',
      blurb: "General-purpose machines. The tier where a hold starts being worth robbing." },
    { id: 'robotics', name: 'Robotics',         tier: 3, base: 1620, cat: 'tech',
      blurb: "Actuators, limbs and the controllers for them. Industry buys it to stop paying people." },
    { id: 'medical',  name: 'Medical supplies', tier: 3, base: 890,  cat: 'tech',
      blurb: "Pharmaceuticals, sterile consumables and field kit. The one high-value cargo a port will wave through at any hour." },
    { id: 'fusion',   name: 'Fusion cells',     tier: 3, base: 1980, cat: 'tech',
      blurb: "Sealed power cells. Dense energy in a box, and the reason a settlement a long way from a star can keep its lights on." },

    { id: 'aicores',  name: 'AI cores',         tier: 4, base: 4200, cat: 'luxury',
      blurb: "Inference hardware, crated and sealed. Nobody will tell you what is on them and the manifest says COMPUTERS." },
    { id: 'genetech', name: 'Gene therapies',   tier: 4, base: 3600, cat: 'luxury',
      blurb: "Therapies in cold storage, licensed per dose. Legal in most places, and the paperwork is the expensive part." },
    { id: 'luxuries', name: 'Luxury goods',     tier: 4, base: 2450, cat: 'luxury',
      blurb: "Whatever the rich on this particular world have decided is scarce. Reliably worth the freight and reliably embarrassing to list." },

    /* Wine. Agricultural in origin and luxury in trade, which is why it sits
     * at tier 2 on a tier-0 input: the value is in the growing and the keeping,
     * not in the grapes. Unlike every other good in this table it is NOT made
     * from planet type or development — a rich industrial world cannot decide
     * to start producing it — so it is the one cargo whose supply is a place
     * rather than a capability. See vineyardAt(). */
    { id: 'wine',     name: 'Wine',             tier: 2, base: 340,  cat: 'luxury',
      blurb: "Fermented, bottled and shipped upright. It travels worse than anything else aboard and sells for it." },

    /* The interesting one. Negative base value: a built-up world will pay
     * to have this taken away, and somewhere with nothing to lose will take
     * it for a smaller fee. The margin between those two numbers is a real
     * trade, and unlike every other cargo it runs from rich worlds to poor
     * ones — which is exactly why it is worth having in the game. */
    { id: 'waste',    name: 'Radioactive waste',tier: 1, base: -310, cat: 'special',
      waste: true,
      blurb: "Spent reactor material nobody wants. You are PAID to take it, which tells you most of what you need to know about where it has to go." },

    /* The other end of that trade, and the reason the waste run stops being
     * a chore nobody wants and becomes a supply chain.
     *
     * Reprocessing plants have always been where waste GOES. A plant sitting
     * close enough to a naval yard to be licensed for it breeds the stuff
     * back up into slugs a military slipspace drive will burn — the drive
     * everyone calls a Chernobyl. So the same cargo a developed world pays
     * 310 cr/t to be rid of comes out the far end of the same building as
     * the most valuable thing in the hold, and the difference is a licence
     * and a navy next door.
     *
     * PRICED OFF THE CHAIN, not typed in: five tonnes of fissile feed plus
     * the enriching. See THE FUEL CHAIN above for why it is arithmetic
     * rather than a number.
     *
     * Tier 3 because it is a manufactured product of a real industry, not a
     * raw fissile: `fissile` is what you dig up, this is what a licensed
     * plant makes out of what everyone else threw away. */
    /* NOT flagged `contraband`, and that is the point: this is a legal
     * commodity, bred at licensed plants and sold openly. It becomes an
     * offence only in the hold of somebody the navy has not licensed to
     * carry it — see contrabandSeverity in combat.js, which reads the same
     * standing gate the Chernobyl drive itself is sold behind. And that
     * gate is what makes the price above safe to state honestly: the best
     * paying cargo in the game is one you are arrested for carrying until
     * the navy likes you. */
    { id: 'milfuel',  name: 'Military drive fuel', tier: 3,
      base: Math.round(FISSILE_BASE * FISSILE_PER_MILFUEL * ENRICH_MARGIN),
      /* shelfMax 24 -> 18 (2026-10-19): twilight worlds settled more of the
       * galaxy, plants made more, and the best single run reached 127,711 cr,
       * past a Peregrine. 18 puts the median run back where it was before them
       * (80,564 cr against 78,780) and the best at 95,783. */
      cat: 'special', milfuel: true, severity: 3, shelfDays: 8, shelfMax: 18,
      blurb: "Military drive fuel in slugs: what a milfuel cruise drive burns to halve a corridor. Dear, watched, and waste left over from every one you use." },

    /* Fruit, off the vines and the orchard rows under a civilian farm's
     * domes — the same farms that make the wine. Appended LAST so no tier or
     * id order anything else reads has moved, and it only ever enters a
     * market through plantFarms, which draws no rng. Perishable, so the
     * shelf is days deep rather than weeks: a farm cannot sit on a harvest. */
    { id: 'fruit',    name: 'Fruit',            tier: 0, base: priceFromTraits('agri', FRUIT_TRAITS),
      cat: 'agri', traits: FRUIT_TRAITS, shelfDays: 3, shelfMax: 90,
      blurb: "Fresh produce on a clock. Gets a premium at the far end if it gets there, and is compost if it does not." },

    /* Microchips (2026-12-25), the part inside every other machine on this
     * board. Appended last for the same reason fruit was: it enters a
     * market only through chipsBought and chipsMade, which draw nothing. Not made by
     * development, like the rest of the tech tier: a world can assemble
     * computers, but the chips come from a place, an orbital fab with no
     * weight in it. The shelf is short and capped because a fab sells its
     * run ahead: 40 t is what is left on the dock for anyone who turns up. */
    { id: 'chips',    name: 'Microchips',       tier: 3, base: 2600, cat: 'tech', shelfDays: 6, shelfMax: 40,
      blurb: "Wafers grown and cut where nothing weighs anything, sealed in dry gas. Every computer, robot and mind on the market starts as a crate of these." }
  ];

  /* ---- THE WORKS (2026-12-26) --------------------------------------------
   * Decided with Astra: ship parts and munitions are made at real works, and
   * a late-game player can own every step of the chain.
   * Four of them, and the microchip fab feeds two:
   *
   *   ore + hydrogen --(foundry)------> structural alloys
   *   chemicals + alloys --(powder mill)--> rocket motors
   *   alloys + rare metals + chips --(parts works)--> ship parts
   *   motors + alloys + chips --(arsenal)--> munitions
   *
   * `feed` is tonnes to the tonne made and `perDay` the tonnes a works of
   * ordinary size makes (worksMade spreads it a quarter either way).
   *
   * PRICED OFF THE RECIPE, NOT TYPED IN: what goes into a tonne, at list,
   * times WORKS_MARGIN. 2.2 is the fuel chain's own multiple (ENRICH_MARGIN)
   * and it was measured again here rather than borrowed: over 180 systems, a
   * works buying at one real port and selling at another loses money in 26 to
   * 37 cases of a hundred at 1.4, 0.6 to 4.6 at 2.0, and 0.1 to 1.6 at 2.2.
   * The foundry makes a good that was already on the board, so it has no
   * price of its own to set: alloys are worth just under three times the ore
   * they are smelted from. */
  var WORKS_MARGIN = 2.2;
  var WORKS = {
    foundry:    { makes: 'alloys',    perDay: 20, feed: { ores: 2, hydrogen: 0.05 }, piped: 'ores' },
    powdermill: { makes: 'motors',    perDay: 8,  feed: { chemicals: 0.8, alloys: 0.2 } },
    partsworks: { makes: 'shipparts', perDay: 6,  feed: { alloys: 0.85, rare: 0.10, chips: 0.05 } },
    arsenal:    { makes: 'munitions', perDay: 4,  feed: { motors: 0.6, alloys: 0.35, chips: 0.05 } }
  };
  function worksPrice(role) {
    var f = WORKS[role].feed, cr = 0;
    for (var id in f) for (var i = 0; i < COMMODITIES.length; i++) if (COMMODITIES[i].id === id) cr += f[id] * COMMODITIES[i].base;
    return Math.round(cr * WORKS_MARGIN / 10) * 10;
  }
  /* Appended last, in the order they are made (the arsenal's price needs the
   * motors'), and they enter a market only through worksMade and worksWanted,
   * which draw nothing. The shelves are short and capped for the chips'
   * reason: a works sells its run ahead, and what is left on the dock is for
   * whoever turns up. */
  COMMODITIES.push({ id: 'motors', name: 'Rocket motors', tier: 2, base: worksPrice('powdermill'), cat: 'industrial', shelfDays: 6, shelfMax: 60,
    blurb: "Solid propellant cast in steel tubes, with the fuses packed separately. Mines take the charges and arsenals take the motors. Everybody else takes a wide berth." });
  COMMODITIES.push({ id: 'shipparts', name: 'Ship parts', tier: 3, base: worksPrice('partsworks'), cat: 'industrial', shelfDays: 8, shelfMax: 60,
    blurb: "Valves, bearings, actuators and the boards that run them, in foam. A yard without them can build you a hull and nothing that moves." });
  COMMODITIES.push({ id: 'munitions', name: 'Munitions', tier: 3, base: worksPrice('arsenal'), cat: 'industrial', shelfDays: 6, shelfMax: 24,
    blurb: "Seekers and rockets by the tonne crate, wholesale. Navies buy them for their magazines. Open one yourself and it fills a rack." });

  var BY_ID = {};
  for (var ci = 0; ci < COMMODITIES.length; ci++) BY_ID[COMMODITIES[ci].id] = COMMODITIES[ci];

  /* ---- contraband -------------------------------------------------------
   * Registered the same way missions.js adds the courier parcel: after the
   * fact, into the same BY_ID table, rather than living in COMMODITIES
   * itself. That keeps every existing tier/order calculation untouched and
   * makes these two goods opt-in per port (see addBlackMarketRows) instead
   * of something every market in the game suddenly produces.
   *
   * These are legally manufactured, dual-use goods — nobody needs a permit
   * to run a chemical plant or a foundry — so the illegality lives entirely
   * in carrying them, not in making or selling them. That is what a police
   * SCAN checks for (see combat.js); crime permissivity decides how often
   * one happens and how hard the law comes down when it finds something. */
  var CONTRABAND = [
    /* `severity` grades the CRIME, not the price. See combat.js
     * CONTRABAND_SEVERITY: somebody's vice, then somebody's war, then naval
     * materiel. Radioactive waste inside a Syndicate hold is worse than any
     * of them and is not on this ladder — it is a flat fine and an
     * expulsion, in wasteCustoms. */
    { id: 'narcotics', name: 'Narcotics',        tier: 2, base: 980,  cat: 'contraband', contraband: true, severity: 1,
      blurb: "Refined, packaged and worth more than the hull around it. Severity one: a fine and a black mark, not a cell, which is exactly what makes so many pilots try it once." },
    { id: 'arms',      name: 'Restricted arms',  tier: 2, base: 1450, cat: 'contraband', contraband: true, severity: 2,
      blurb: "Military small arms and the ammunition for them. Severity two - the step where being scanned stops being expensive and starts being serious." },
    /* GOLD BUDS. Astra: the Syndicate farm "will be growing gold buds, which
     * are a narcotic." Severity 1 because it is a vice, the same rung as
     * narcotics — a search treats them alike. `grown` keeps it out of
     * addBlackMarketRows' loop: it is not something any back room can make,
     * it comes from a farm, and plantFarms is the only place it is stocked
     * at source. Black markets BUY it, which is where the run goes. */
    { id: 'goldbuds',  name: 'Gold buds',        tier: 2, base: priceFromTraits('contraband', GOLDBUD_TRAITS),
      cat: 'contraband', contraband: true, severity: 1, grown: true, traits: GOLDBUD_TRAITS,
      shelfDays: 5, shelfMax: 40,
      blurb: "A cultivated narcotic that has to arrive fresh, which is the whole problem: the fast route is the patrolled one." }
  ];
  var contrabandRegistered = false;
  function registerContraband() {
    if (contrabandRegistered) return;
    for (var i = 0; i < CONTRABAND.length; i++) BY_ID[CONTRABAND[i].id] = CONTRABAND[i];
    contrabandRegistered = true;
  }
  registerContraband();

  /* ---- RTG fuel (2026-11-20, comsats.js slice 2) -------------------------
   * Astra, 2026-11-19: mil-sats and com-sats burn the same fuel, and it is
   * refined out of the mildrive's waste - "it is only the mildrive that
   * uses fuel that produces waste." An isotope refinery buys the waste and
   * sells this. Registered after the fact, like contraband, so no market,
   * tier order or route the generator builds moves: it enters a market only
   * where comsats.js adds it (a reprocessing port's production, at the time
   * the system is handed out). Legal, as fissiles are: nothing on the
   * contraband ladder sits below them, so this does not either. */
  var RTG_FUEL = { id: 'rtgfuel', name: 'RTG fuel', tier: 3, base: 1400, cat: 'special', rtg: true,
                   shelfDays: 10, shelfMax: 24,
                   blurb: "Isotope pellets in shielded cans, bred out of other people's drive waste. What keeps a relay talking and a defence platform awake, years at a time." };
  BY_ID[RTG_FUEL.id] = RTG_FUEL;

  var FUEL_ID = 'hydrogen';
  var SPREAD = 0.09;            // bid/ask gap, fraction of mid price
  var LEDGER_HALFLIFE = 4 * DAY; // how fast a market forgets what you did
  /* ---- HOW FAR A PRICE MAY STRAY, BY WHAT A TONNE IS WORTH (2026-11-04) --
   * Measured on 2026-11-03 across forty home systems, walking a 64 t hold
   * tonne by tonne down both shelves (tools/measure-economy.cjs): the best
   * run between two ports of the same system returned 160% on its outlay,
   * median, and 263% at the top — a run more than doubled your money, and
   * a Tallyman cost about half of one. Astra was asked how far to bring it
   * down and chose "both, milder": narrower spreads, deliveries that move
   * the price harder, dearer big hulls, and longer trips still paying more.
   *
   * WHERE THE SPREAD CAME FROM. A port's mid is base x local x scarcity,
   * and the two factors say the same thing twice: a producer is cheap by
   * structure (local 0.66-0.78 on a major export) AND sits on a full shelf
   * (fill 0.78+, scarcity 0.76 or less), and a hungry importer is dear by
   * structure (1.22+) AND runs near empty (scarcity 1.29+). Multiplied,
   * the best pair in a system was a bid 2.4 to 5 times its ask — for every
   * good alike, a tonne of AI cores the same as a tonne of water.
   *
   * WHICH IS THE WRONG WAY ROUND FOR A DEAR TONNE. What lets a price differ
   * between two places is what it costs to move the thing between them,
   * and that cost is per TONNE: the haul is most of what a tonne of water
   * is worth and nothing much of what a tonne of AI cores is. So a bulk
   * staple's price can wander a long way from list — the gap is the
   * freight — while a dense, valuable good's cannot, because anybody with
   * a hold would close it. Every best run in the 11-03 sweep was high-tech
   * (AI cores, fusion, robotics, luxuries, gene therapies, computers,
   * fissiles) and waste never was, which is what a spread that ignores
   * value density predicts.
   *
   * So the price structure is raised to a power that falls with value:
   *
   *     mid = base x (local x scarcity) ^ k
   *     k   = 1 - VALUE_SLOPE x log10(base / VALUE_REF), within [VALUE_KMIN, 1]
   *
   * At or under VALUE_REF (water, grain, livestock, timber, fish, ores,
   * hydrogen, textiles) nothing moves at all; alloys keep k = 0.95,
   * farm machinery 0.85, fissiles 0.72, robotics 0.64, fusion 0.60,
   * luxuries 0.56, gene therapies 0.50, AI cores 0.47, and military fuel
   * the 0.4 floor. A POWER, not a scale, because it keeps every ordering and every
   * sign: the cheapest port is still the cheapest, a premium is still a
   * premium, only the size of the gap has changed. Waste does not pass
   * through here (wastePrice) and is unchanged.
   *
   * WHY THE STAPLES ARE LEFT ALONE. Their return stays high and does no
   * harm, because the hold caps them — 64 t of fish clears a few thousand
   * credits however wide its spread — and they are what a hard-start Talon
   * can afford a full hold of, which is the hard start's whole living.
   *
   * SWEPT, forty seeds, 64 t, walked: REF 100, 200, 250, 300, 500, 600 and
   * SLOPE 0.3-1.0. With REF over ~450, farm machinery (480) kept its whole
   * spread and was a 160-196% run in two seeds; at SLOPE 0.45 the median
   * best run fell to 37%, low in the 30-60% band asked for. */
  var VALUE_REF = 200, VALUE_SLOPE = 0.4, VALUE_KMIN = 0.4;
  /* The import premium kept by a good another port of the same system
   * exports (see nearSupply). Swept 1, 0.6, 0.5, 0.4, 0.35, 0.3, 0.25, 0.2
   * and 0: at 0.25 the best run next door pays 1.34x the best at home,
   * median, against 1.22x before; 0.2 bought a little more distance and
   * took another tenth off Halloway's first run, 0 left in-system trade a
   * matter of the exporter's discount alone. Applied only over VALUE_REF,
   * for the same reason as the power above: a staple's in-system haul is
   * still a real share of its price. */
  var NEAR_SUPPLY = 0.25;
  /* In one object so a measuring tool can sweep them without a second
   * copy of the formula (tools/measure-economy.cjs reads ECO_* overrides
   * into it before it generates anything). The game never writes it. */
  /* NEAR SUPPLY RAMPS IN, it does not switch on (2026-11-04). The rule was
   * a hard cut at VALUE_REF: chemicals at 210 cr/t kept a quarter of their
   * premium and textiles at 190 kept all of it. The goods just over the
   * line are what a new pilot's purse buys a hold of, and it was the cut,
   * not the rule, that hurt the first run most: the worst tenth of
   * Halloway's openings (p10) cleared 507 cr at a 7,000 purse with the cut
   * and 1,426 with a ramp. So the share kept falls with log value from all
   * of it at VALUE_REF to NEAR_SUPPLY at NEAR_HI: alloys (265) keep 0.83,
   * farm machinery (480) 0.48, rare earths (640) 0.30, and fissiles,
   * computers, robotics and up the full rule as before.
   *
   * SWEPT, tutorial median / p10 at a 7,000 purse, then the best 64 t
   * in-system run's median return (40 seeds): cut 2,735 / 507, 42%; ramp
   * to 500 2,916 / 1,426, 42%; to 700 2,940 / 1,426, 42%; to 1000 2,955 /
   * 1,426, 43%; to 2000 54%; to 5000 62%. The ramp's top stops where the
   * mid game starts to move: past ~1,000 the high-tech lanes the retune
   * narrowed get their premium back. 700, the top of the range that left
   * every mid-game number where it was. */
  var NEAR_HI = 700;
  var TUNE = { ref: VALUE_REF, slope: VALUE_SLOPE, kmin: VALUE_KMIN, nearSupply: NEAR_SUPPLY, nearRef: VALUE_REF, nearHi: NEAR_HI, fabShare: 0.397, worksShare: { foundry: 0.35, powdermill: 0.6, partsworks: 0.5, arsenal: 1 }, chipFull: 0.35, chipFloor: 0.35 };
  /* The share of an import premium a near-supplied good keeps: all of it
   * up to nearRef, NEAR_SUPPLY from nearHi, falling with log value between.
   * nearHi at or under nearRef is the old hard cut. */
  function nearKeep(com) {
    var b = Math.abs(com.base), lo = TUNE.nearRef || 0, hi = Math.max(lo, TUNE.nearHi || 0);
    if (lo && b <= lo) return 1;
    if (!(b < hi)) return TUNE.nearSupply;
    var f = Math.log(b / lo) / Math.log(hi / lo);
    return 1 - f * (1 - TUNE.nearSupply);
  }
  function structureFor(com) {
    /* THE SPECIALS KEEP THEIR OWN RULES, as they do in signature(). Military
     * fuel is rationed by its shelf (shelfMax), not its price, and the
     * chain's arithmetic (ENRICH_MARGIN) was measured against market
     * prices; under the floor exponent its best run fell from 22,565 cr to
     * 5,229 (median, 97 systems), below a waste run — the dearest cargo in
     * the game a worse living than the cheapest. Contraband's spread is
     * the price of the risk of carrying it, which is not a freight cost
     * and is not this rule's to narrow. */
    if (com.milfuel || com.contraband) return 1;
    var b = Math.abs(com.base);
    if (!(TUNE.slope > 0) || !(b > TUNE.ref)) return 1;
    return Math.min(1, Math.max(TUNE.kmin, 1 - TUNE.slope * Math.log(b / TUNE.ref) / Math.LN10));
  }

  /* ---- what a world can make ------------------------------------------
   * Keyed off the planet type the port orbits. These are the things the
   * surface (or the local rock) supplies for free; everything else has to
   * be manufactured, and manufacturing is gated on development below. */
  var NATIVE = {
    terran:   ['grain', 'livestock', 'timber', 'water'],
    ocean:    ['fish', 'water', 'grain'],
    desert:   ['rare', 'ores', 'chemicals'],
    tundra:   ['water', 'ores', 'hydrogen'],
    iceball:  ['water', 'hydrogen'],
    rocky:    ['ores', 'alloys'],
    molten:   ['rare', 'fissile'],
    gasGiant: ['hydrogen', 'chemicals'],
    iceGiant: ['hydrogen', 'water'],
    moon:     ['ores', 'water']
  };

  /* Manufacturing unlocked by development level. A world at 0.3 can bend
   * metal; a world at 0.9 can print a mind. */
  var INDUSTRY = [
    { at: 0.30, goods: ['alloys', 'textiles', 'chemicals'] },
    { at: 0.52, goods: ['farmmach', 'medical', 'computers'] },
    { at: 0.70, goods: ['robotics', 'fusion'] },
    { at: 0.85, goods: ['aicores', 'genetech', 'luxuries'] }
  ];

  /* ---- vineyards --------------------------------------------------------
   * Wine comes from a PLACE, not from a planet type and not from a
   * development level. A world qualifies only if it can already farm — if
   * its NATIVE list grows grain — and then only some of its planetside ports
   * actually have vineyards under their domes.
   *
   * Both answers are derived by HASH, not by drawing from the port's rng.
   * That is deliberate and it is the substream rule taken one step further:
   * a draw would shift every number after it and silently re-roll the market
   * of every port in every existing seed. A hash of the ids consumes nothing,
   * so adding wine leaves every other row in the game bit-for-bit unchanged.
   *
   * VINEYARD_SHARE was SWEPT, not guessed. Across 60 seeds — 754 ports, 418 of
   * them planetside:
   *
   *   share   vineyards        ports stocking wine   systems with any
   *   0.20    11/418  (2.6%)   39/754  (5.2%)        17%
   *   0.30    19/418  (4.5%)   67/754  (8.9%)        30%
   *   0.45    34/418  (8.1%)  116/754 (15.4%)        48%
   *   0.80    58/418 (13.9%)  174/754 (23.1%)        62%
   *   1.00    73/418 (17.5%)  212/754 (28.1%)        70%
   *
   * Note that even at 1.00 only 17.5% of planetside ports qualify — the
   * can-it-farm gate does most of the limiting, and the share only decides how
   * much of the remainder grows grapes rather than something else.
   *
   * 0.30: about a third of systems have wine somewhere and roughly one port in
   * eleven stocks it. That is a cargo you plan a run around. At 0.45 half of
   * all systems have it, which for a luxury is close enough to everywhere that
   * nobody would cross a system for it. */
  var VINEYARD_SHARE = 0.30;

  function canFarm(host) {
    var nat = NATIVE[host && host.type] || [];
    for (var i = 0; i < nat.length; i++) if (nat[i] === 'grain') return true;
    return false;
  }

  /* Does THIS port have a vineyard? Planetside only: the vines are under a
   * dome on the ground, so an orbital station cannot have one however rich
   * the world below it is. */
  /* The key a port's own hashes are taken on: its id, except for a station
   * of yours, which carries its SITE (stations.js siteKey) so the forecast
   * for a site - built under a stand-in id - draws the same demand, wine
   * and shelves as the station founded there (fixed 2026-11-03: once dev
   * passed 0.45 at the stations.test site, the forecast's livestock, fish,
   * textiles and wine came off a different hash from the real one's). A
   * generated port has no siteKey, so every seed's ports hash as before. */
  function marketKey(port) { return port.siteKey || port.id; }
  function vineyardAt(port, host) {
    if (!port || !port.surface || !canFarm(host)) return false;
    var h = RNG.hashString('vineyard|' + (host && host.id) + '|' + marketKey(port));
    return (h % 1000) / 1000 < VINEYARD_SHARE;
  }

  /* Does the WORLD have one anywhere on it? This is what lets the stations
   * overhead stock wine: they are the export point for what is grown below,
   * and a station above a world with no vineyard has nothing to export. */
  function worldHasVineyard(host, sys) {
    if (!canFarm(host)) return false;
    var ports = (sys && sys.ports) || [];
    for (var i = 0; i < ports.length; i++) {
      if (ports[i].parentBody === host && vineyardAt(ports[i], host)) return true;
    }
    return false;
  }

  /* What a settled place burns through regardless of what it makes. */
  var UNIVERSAL_DEMAND = ['water', 'grain'];

  var PORT_ROLES = [
    { id: 'orbital',      name: 'Orbital port',   bias: [] },
    { id: 'highport',     name: 'Highport',       bias: ['luxuries', 'medical', 'computers'] },
    { id: 'refinery',     name: 'Refinery',       bias: ['hydrogen', 'chemicals'] },
    /* '-alloys': a shipyard EATS hull metal (2026-11-02, the market
     * review). It was biased to MAKE alloys, and 99.6% of yards exported
     * the one thing the yard should be hungriest for. The draw is still
     * taken in the same place, so nothing else in the port moves. */
    { id: 'shipyard',     name: 'Shipyard',       bias: ['-alloys', 'robotics'] },
    { id: 'agri',         name: 'Agricultural co-op', bias: ['grain', 'livestock', 'fish'] },
    { id: 'mining',       name: 'Mining head',    bias: ['ores', 'rare', 'fissile'] },
    { id: 'reprocessing', name: 'Reprocessing plant', bias: [], wasteSink: true },
    /* NEVER PICKED BY pickRole, and that is deliberate. A milfuel factory is
     * not something a world grows into; it is something a navy (or, in a
     * hold, a Syndicate) puts there. licenseMilitaryFuel promotes one port
     * per licensed system, downstream of every rng draw, so adding this row
     * changes no seed's generation by itself. */
    { id: 'milfuel',      name: 'Milfuel factory',   bias: [], milfuelPlant: true,
      blurb: "Military drive fuel in slugs: what a milfuel cruise drive burns to halve a corridor. Dear, watched, and waste left over from every one you use." },
    /* A FLEET CARRIER, PARKED. Astra: "the navy runs the carrier, and then
     * there are those carrier shipstations, they're basically floating
     * cities." So this is a port whose building is a warship: it trades
     * like a highport because a city aboard a hull still eats and still
     * buys, and it is sited by the fleet rather than by the economy —
     * see siteFleetCarrier, which runs where a naval garrison already
     * exists and nowhere else. Never picked by pickRole, same as the
     * milfuel factory and for the same reason. */
    { id: 'carrier',      name: 'Fleet carrier',
      bias: ['medical', 'computers', 'alloys'], fleet: true },
    /* A MICROCHIP FAB (2026-12-25). Never picked by pickRole: generate.js
     * attachFab builds one, last, as a station of its own. */
    { id: 'fab',          name: 'Microchip fab', bias: [], chipFab: true },
    /* THE WORKS (2026-12-26, WORKS above). Never picked by pickRole either:
     * generate.js attachWorks builds them, and so does a captain with the
     * right crates (stations.js). `sign` is the board outside. */
    { id: 'foundry',      name: 'Foundry',      bias: [], works: true, sign: 'STRUCTURAL ALLOYS — ORE BOUGHT' },
    { id: 'powdermill',   name: 'Powder mill',  bias: [], works: true, sign: 'ROCKET MOTORS — NO NAKED FLAME' },
    { id: 'partsworks',   name: 'Parts works',  bias: [], works: true, sign: 'SHIP PARTS — TRADE COUNTER' },
    { id: 'arsenal',      name: 'Arsenal',      bias: [], works: true, sign: 'MUNITIONS — LICENSED MAKERS' }
  ];

  var ROLE_BY_ID = {};
  for (var ri = 0; ri < PORT_ROLES.length; ri++) ROLE_BY_ID[PORT_ROLES[ri].id] = PORT_ROLES[ri];

  function clamp(x, lo, hi) { return x < lo ? lo : x > hi ? hi : x; }

  /* MORE OF SOMETHING, MADE HERE, after the market was built (2026-10-31).
   * A station you founded with a second defining crate trades as both
   * (stations.js): the second trade's goods are added to her rows as
   * production, and the row's price factor, fill and exporter flag are
   * recomputed by the same rules buildPortMarket uses. A row she did not
   * have is made with a fill wobble from a stream of its own (port id and
   * good), so nothing else in the economy draws differently. */
  function addProduction(port, cid, tonnesPerDay) {
    var m = port && port.market;
    if (!m || !BY_ID[cid] || !(tonnesPerDay > 0)) return null;
    var row = m.rows[cid];
    if (!row) {
      var RNGc = global.RNG || (typeof require !== 'undefined' ? require('./rng.js') : null);
      var r = new RNGc('addprod|' + port.id + '|' + cid);
      row = m.rows[cid] = { id: cid, prod: 0, cons: 0, cap: 0, local: 1, value: BY_ID[cid].base,
                            amp: r.range(0.03, 0.11), periodS: r.range(9, 40) * DAY, phase: r.angle() };
      if (m.order && m.order.indexOf(cid) < 0) {
        m.order.push(cid);
        m.order.sort(function (a, b) { return (BY_ID[a].tier - BY_ID[b].tier) || (BY_ID[a].base - BY_ID[b].base); });
      }
    }
    row.prod += tonnesPerDay;
    var throughput = Math.max(row.prod, row.cons, 1);
    row.cap = Math.max(row.cap, shelfCapFor(cid, throughput) || Math.round(throughput * 9 + 120));
    var net = row.prod - row.cons;
    var ratio = net / Math.max(row.prod + row.cons, 1e-6);
    row.local = clamp(1 - ratio * 0.34, 0.6, 1.5);
    row.exporter = net > throughput * 0.08;
    row.importer = net < -throughput * 0.08;
    row.base = clamp(0.5 + ratio * 0.34, 0.10, 0.93);
    return row;
  }

  /* ---- how much of a thing a port keeps on the shelf ---------------------
   * Everything ordinary holds a week or two of throughput plus a floor,
   * because a port with nothing on the shelf is a port you cannot trade
   * with and the floor is what stops a tiny outpost from being one.
   *
   * MILFUEL IS NOT ORDINARY. It is made under licence at a rate measured in
   * tonnes per DAY and most of it is spoken for before it is pressed, so a
   * shelf of "a hundred tonnes plus" was the generic floor quietly handing
   * out a warehouse of the most valuable cargo in the game. Measured with
   * the floor in place: 86 t on the shelf and 327,000 credits of profit in
   * one run, against a Peregrine at 120,000 — one trip buying the second-best
   * hull in the game.
   *
   * `shelfDays` says how many days of its own output a port keeps where a
   * buyer can reach it, with no floor under it. That is the lever that
   * makes an expensive slug safe to price honestly: the price says what the
   * thing is worth and the shelf says how much of it exists, which is the
   * right way round. A fat wallet cannot buy what is not there.
   */
  function shelfCapFor(cid, throughput) {
    var com = BY_ID[cid];
    if (com && com.shelfDays) {
      var days = Math.max(2, Math.round(throughput * com.shelfDays));
      /* AND A CEILING ON TOP OF THE RATE, because the rate alone still let
       * the biggest licensed plant in a forty-system sweep sit on 161 t —
       * one 340,000 credit run, which is three Peregrines. What a plant will
       * hand a civilian is not a function of how much it makes; past a
       * point the answer is simply "the rest is spoken for". */
      return com.shelfMax ? Math.min(days, com.shelfMax) : days;
    }
    return null;                     // ordinary: the caller's own rule applies
  }


  /* ---- the settlement chain --------------------------------------------
   * Drake's equation, with the biology thrown away.
   *
   * Drake multiplies a chain of fractions to answer "how many civilisations
   * are there". Most of its terms are about life arising, becoming
   * intelligent and learning to broadcast — and this galaxy has no aliens
   * in it. Every settlement is human, so the filter is economic rather than
   * biological and those terms have nothing to attach to.
   *
   * What is worth stealing is the SHAPE: a named chain of factors, each one
   * a thing you could argue about separately, multiplying out to a headline
   * number. Every term below was already being computed somewhere in this
   * file or in generate.js; naming them buys two things — you can see why
   * a galaxy came out the way it did, and there is a single place to turn
   * when it should feel different.
   *
   *     worlds settled  =  systems
   *                     ×  nHab      habitable worlds per system
   *                     ×  fSettled  of those, the fraction anyone claimed
   *                     ×  fGrown    of those, how far past subsistence
   *                     ×  fHub      of those, the fraction that became hubs
   *
   * PRESSURE is the knob, and it is deliberately the only one. 1.0 is the
   * galaxy this game has always generated; below that is a frontier where
   * ports are small and far apart, above it a settled core with real cities
   * and industry on rocks nobody would otherwise bother with.
   *
   * It works by biasing a roll rather than by moving bounds: u^(1/p) pushes
   * a uniform draw toward the top of its range as p rises and toward the
   * bottom as it falls, monotonically, without ever leaving the range the
   * designer chose. At p = 1 the exponent is 1 and the draw is untouched,
   * which is what makes the default byte-identical to the old generator —
   * the same single rng draw, in the same order, producing the same number. */
  var SETTLEMENT = {
    pressure: 1.0,
    MIN: 0.25,
    MAX: 3.0
  };

  function setPressure(p) {
    SETTLEMENT.pressure = clamp(+p || 1, SETTLEMENT.MIN, SETTLEMENT.MAX);
    return SETTLEMENT.pressure;
  }

  /* One draw, biased. Callers must use this instead of rng.range wherever
   * the result is a SETTLEMENT decision, so the knob reaches all of them. */
  function pressured(rng, lo, hi) {
    var u = rng.range(0, 1);
    var p = SETTLEMENT.pressure;
    if (p !== 1) u = Math.pow(u, 1 / p);
    return lo + (hi - lo) * u;
  }

  /* A yes/no settlement decision, biased the same way. A frontier galaxy
   * says no more often. */
  function pressuredChance(rng, base) {
    var u = rng.range(0, 1);
    var p = SETTLEMENT.pressure;
    if (p !== 1) u = Math.pow(u, p);      // note: p, not 1/p — this is a test
    return u < base;                       // against the threshold, not a draw
  }

  /* ---- development -----------------------------------------------------
   * How built-up is the world this port serves? This one number drives
   * almost everything downstream: what can be manufactured, how much gets
   * consumed, how much radioactive waste piles up, and how expensive the
   * luxuries are. Habitable worlds get a real civilisation; everywhere else
   * gets an outpost whose size depends on whether there is anything worth
   * digging up.
   *
   * This is the chain's `fGrown` term. */
  function developmentOf(planet, rng) {
    var d;
    if (planet.habitable) {
      d = pressured(rng, 0.55, 0.97);
    } else if (planet.type === 'gasGiant' || planet.type === 'iceGiant') {
      d = pressured(rng, 0.18, 0.55);     // fuel skimming, some real industry
    } else if (planet.type === 'molten') {
      d = pressured(rng, 0.05, 0.28);     // nobody lives here on purpose
    } else {
      d = pressured(rng, 0.10, 0.62);
    }
    // A world with moons has somewhere to put the dirty industries.
    if (planet.children && planet.children.length > 2) d += 0.04;
    return clamp(d, 0.02, 0.98);
  }

  /* Population is only ever used as a scale factor on flow rates, so it is
   * quoted in arbitrary "millions" and never shown as a hard fact the game
   * would then have to be consistent about. */
  function populationOf(planet, dev) {
    var sizeFactor = clamp(planet.radius / 6371, 0.15, 3.0);
    return Math.max(0.01, dev * dev * 4200 * sizeFactor);
  }

  /* ---- building a port's market ---------------------------------------- */

  /* The chain's `fHub` term: of the worlds that grew, which ones became
   * somewhere that matters. A highport and a shipyard are the two roles
   * that mark a real hub, so they are the two that answer to pressure. */
  function pickRole(port, host, dev, rng) {
    if (host.habitable && dev > 0.75 && pressuredChance(rng, 0.55)) return 'highport';
    if (host.type === 'gasGiant' || host.type === 'iceGiant') {
      return rng.chance(0.7) ? 'refinery' : 'orbital';
    }
    if (host.habitable && dev > 0.5 && pressuredChance(rng, 0.3)) return 'shipyard';
    if (host.habitable && rng.chance(0.35)) return 'agri';
    if (!host.habitable && dev < 0.3) {
      // Somewhere nobody wants to be is exactly where the waste goes.
      return rng.chance(0.45) ? 'reprocessing' : 'mining';
    }
    if (!host.habitable && rng.chance(0.5)) return 'mining';
    return 'orbital';
  }

  /* Everything a single port trades, as flow rates in tonnes per day plus
   * the warehouse capacity that turns those flows into a stock level. */
  /* How dark a port's sky is, 0..1: starlight at the world it orbits
   * (insolation, Earth = 1), or at that world's planet for a moon. A
   * bright inner world runs on sunlight and tops up; a dark outer moon
   * runs on its reactor. */
  var REACTOR_BURN = 0.02;         // of a port's base flow, in a dark sky
  /* A shipyard's alloy appetite, against the draw the old bias made as
   * production. Large enough that a yard on a world whose industry also
   * makes alloys is still a buyer (2026-11-02). */
  var YARD_APPETITE = 1.8;
  /* A thin top-tier buyer's shelf floor and price ceiling (see the shelf
   * loop in buildPortMarket). */
  var THIN_SHELF = 24;
  var THIN_LOCAL_MAX = 1.12;
  function reactorDark(host) {
    var ins = host && typeof host.insolation === 'number' ? host.insolation
            : host && host.parentBody && typeof host.parentBody.insolation === 'number' ? host.parentBody.insolation : 1;
    return Math.max(0.08, Math.min(1, 1 / (1 + ins)));
  }

  /* ---- A PORT'S SIGNATURE (2026-11-02, the market review) --------------
   * Astra: "all ports should have at least one major and one minor
   * import/export product." Measured, every port already had that — the
   * fault was the other end: half of all ports listed 8+ imports and a
   * third 8+ MAJOR ones, every row a strong price signal, so the board
   * stopped saying what a place IS and nearly any cargo sold nearly
   * anywhere at a premium.
   *
   * So each side keeps a signature. By trade value (net tonnes x base):
   *   the MAJOR export and the MAJOR import keep their full price signal;
   *   the MINOR one (second on each side) keeps MINOR_KEEP of it;
   *   everything else keeps SIGNATURE_SOFT — still traded, still flagged,
   *   still sold where it is made, but priced near list: "trades in", not
   *   "the reason to come here".
   * ESSENTIALS are never softened as an import: food, fissiles for the
   * reactor and hydrogen. Astra: "all ports import food", and a station
   * short of fissiles or fuel should say so in its prices whatever else it
   * is. They keep at least the minor strength.
   *
   * Scales both halves of the structure together — `local` (the price
   * factor) and `base` (where the shelf sits, which drives scarcity) —
   * because softening one alone leaves the other doing all the work. No
   * draws: a pure pass over the rows, so no seed moves except in price. */
  var SIGNATURE_SOFT = 0.4;
  var MINOR_KEEP = 0.75;
  var ESSENTIAL_IMPORT = { grain: 1, livestock: 1, fish: 1, fruit: 1, fissile: 1, hydrogen: 1 };
  function signature(rows) {
    var ex = [], im = [];
    for (var cid in rows) {
      var r = rows[cid], com = BY_ID[cid];
      if (!com || com.waste || com.milfuel || com.contraband) continue;   // specials keep their own rules
      var v = Math.abs(r.prod - r.cons) * Math.abs(com.base);
      if (r.exporter) ex.push({ r: r, v: v }); else if (r.importer) im.push({ r: r, v: v, ess: !!ESSENTIAL_IMPORT[cid] });
    }
    /* THE FLOOR, then: a port short of two on a side promotes the row that
     * leans hardest that way — the best-supplied good it makes, or the
     * worst-supplied one it uses — so every port has a major and a minor
     * in each direction (measured before this: 2.6% had fewer than two
     * exports, 0.2% fewer than two imports). */
    function promote(list, out) {
      if (list.length >= 2) return;
      var best = null, bestK = -1;
      for (var cid in rows) {
        var r = rows[cid], com = BY_ID[cid];
        if (!com || com.waste || com.milfuel || com.contraband || r.exporter || r.importer) continue;
        var k = out ? (r.prod > 0 ? r.prod / (r.cons + 1e-6) : -1) : (r.cons > 0 ? r.cons / (r.prod + 1e-6) : -1);
        if (k > bestK) { bestK = k; best = r; }
      }
      /* A skimmer over a giant is the case that needed more: hydrogen and
       * nothing else, every other row a need. Then the side's minor is the
       * need it comes closest to meeting itself — some alloys or textiles
       * made on the station, sold on though she buys more — flipped. */
      if (!best || bestK < 0) {
        for (var cid2 in rows) {
          var r2 = rows[cid2], com2 = BY_ID[cid2];
          if (!com2 || com2.waste || com2.milfuel || com2.contraband || ESSENTIAL_IMPORT[cid2]) continue;
          if (out ? !(r2.importer && r2.prod > 0) : !(r2.exporter && r2.cons > 0)) continue;
          var k2 = out ? r2.prod / r2.cons : r2.cons / r2.prod;
          if (k2 > bestK) { bestK = k2; best = r2; }
        }
        if (!best) return;
        if (out) best.importer = false; else best.exporter = false;
        for (var j = 0; j < (out ? im : ex).length; j++) {
          if ((out ? im : ex)[j].r === best) { (out ? im : ex).splice(j, 1); break; }
        }
      }
      if (out) best.exporter = true; else best.importer = true;
      list.push({ r: best, v: 0, ess: !out && !!ESSENTIAL_IMPORT[best.id], promoted: true });
    }
    promote(ex, true); promote(im, false);
    function apply(list, out) {
      list.sort(function (a, b) { return b.v - a.v; });
      for (var i = 0; i < list.length; i++) {
        var keep = i === 0 ? 1 : i === 1 ? MINOR_KEEP : SIGNATURE_SOFT;
        if (list[i].ess && keep < MINOR_KEEP) keep = MINOR_KEEP;
        var row = list[i].r;
        row.sig = i === 0 ? 'major' : i === 1 ? 'minor' : list[i].ess ? 'essential' : null;
        if (keep < 1) {
          row.local = 1 + (row.local - 1) * keep;
          row.base = 0.5 + (row.base - 0.5) * keep;
        }
        /* And the signature is held to its word: a major is priced as one,
         * a minor at least as a minor, whatever the tonnage said. Without
         * this, 8.7% of ports had a "major" export priced like a sideline. */
        if (row.sig === 'major' || row.sig === 'minor') {
          var m = row.sig === 'major';
          if (out) {
            row.local = Math.min(row.local, m ? MAJOR_EX_LOCAL : MINOR_EX_LOCAL);
            row.base = Math.max(row.base, m ? 0.78 : 0.64);
          } else {
            row.local = Math.max(row.local, m ? MAJOR_IM_LOCAL : MINOR_IM_LOCAL);
            row.base = Math.min(row.base, m ? 0.22 : 0.36);
          }
        }
      }
    }
    apply(ex, true); apply(im, false);
  }
  /* RUN LAST, over the finished system: the fuel haulage, the giant plants
   * and the licence all rewrite rows after buildPortMarket, and a signature
   * stamped before them was undone (measured: refineries' hydrogen back at
   * 0.79-0.87 and their second export gone). generate.js calls this once
   * at the end of generateSystem, stations.js after building a founded
   * station's market. */
  function applySignatures(sys) {
    var ports = (sys && sys.ports) || [];
    for (var i = 0; i < ports.length; i++) if (ports[i].market) signature(ports[i].market.rows);
    nearSupply(sys);
  }

  /* ---- A SHORTAGE NEXT DOOR IS A SHORT HAUL (2026-11-04) ----------------
   * Astra, choosing how far to bring a run down: keep "longer trips (across
   * systems) paying more than short ones." Measured before this, they
   * barely did: the best run to one of the three nearest claimed stars paid
   * 1.22x the best run inside the home system, median over forty seeds, and
   * in one seed in ten the jump paid LESS once its hydrogen was counted.
   *
   * The reason is that a port's price knew nothing about its neighbours.
   * A colony short of robotics priced the shortage as if the nearest
   * factory were light years off when it was an afternoon's cruise across
   * the same system — and the traffic that system already flies (and the
   * houses, and every other captain with a hold) would have been closing
   * that gap long before you arrived. A shortage of something NOBODY in the
   * system makes is a different shortage: it is served from across a jump,
   * and it is dear because the jump is.
   *
   * So an import worth more than NEAR_HI a tonne that another port of
   * the same system exports keeps only NEAR_SUPPLY of its premium (between
   * VALUE_REF and NEAR_HI, a share ramping down to it: nearKeep) — `local` and the shelf's resting fill both
   * drawn toward neutral, as the signature softens a sideline — and an
   * import the system cannot supply keeps all of it. The in-system lane is
   * still there and still pays; the jump pays more, because it is the only
   * thing that can fill that shelf. Exports are left alone: a cheap
   * producer is cheap whoever is buying, and the haul away from it is the
   * same haul either way.
   *
   * NO DRAWS, a pure pass over the finished system, run once after the
   * signatures (generate.js, the end of generateSystem). A station the
   * player founds (stations.js) gets its signature and not this pass; it
   * is one port and the system round it is already priced. */
  function nearSupply(sys) {
    if (!(TUNE.nearSupply < 1)) return;
    var ports = (sys && sys.ports) || [], made = {};
    for (var i = 0; i < ports.length; i++) {
      var m = ports[i].market;
      if (!m || ports[i].dark) continue;
      for (var cid in m.rows) if (m.rows[cid].exporter) made[cid] = (made[cid] || 0) + 1;
    }
    for (var j = 0; j < ports.length; j++) {
      var mk = ports[j].market;
      if (!mk) continue;
      for (var c2 in mk.rows) {
        var r = mk.rows[c2], com = BY_ID[c2];
        if (!r.importer || !com || com.waste || com.milfuel || com.contraband) continue;
        if (!made[c2]) continue;
        softenNear(r, com);
      }
    }
  }
  function softenNear(r, com) {
    var keep = nearKeep(com);
    if (!(keep < 1)) return;
    r.local = 1 + (r.local - 1) * keep;
    r.base = 0.5 + (r.base - 0.5) * keep;
    r.nearSupply = true;
  }
  /* The same, for one good whose only maker here was built after that pass
   * had run (the microchip fab). `only`: for that one port, when it is the
   * port that came late and not the maker (a sea terminal). */
  function nearSupplyOf(sys, cid, only) {
    (only ? [only] : (sys && sys.ports) || []).forEach(function (p) {
      var r = p.market && p.market.rows[cid];
      if (r && r.importer && !r.nearSupply) softenNear(r, BY_ID[cid]);
    });
  }
  var MAJOR_EX_LOCAL = 0.78, MINOR_EX_LOCAL = 0.88;
  var MAJOR_IM_LOCAL = 1.22, MINOR_IM_LOCAL = 1.12;

  function buildPortMarket(port, host, sys, rng) {
    var dev = host.economy ? host.economy.dev : developmentOf(host, rng);
    var pop = host.economy ? host.economy.pop : populationOf(host, dev);
    /* A station the player founded is the type her crates made it
     * (stations.js); every generated port still draws its role as before,
     * and the draw is still taken so the rng stream is unchanged. */
    var roleId = pickRole(port, host, dev, rng);
    if (port.forceRole && ROLE_BY_ID[port.forceRole]) roleId = port.forceRole;
    var role = ROLE_BY_ID[roleId];

    var rows = {};
    var hashRows = {};                           // rows the 2026-11-02 demand created: shelf off the hash
    var scale = 0.9 + rng.range(0, 0.6);          // this port's share of trade
    var flow = (8 + pop * 0.06) * scale;          // tonnes/day, the base unit

    function ensure(cid) {
      if (!rows[cid]) {
        rows[cid] = { id: cid, prod: 0, cons: 0, cap: 0, local: 1, value: BY_ID[cid].base };
      }
      return rows[cid];
    }

    /* Native production: whatever the rock and the biosphere give you. */
    var native = NATIVE[host.type] || NATIVE.rocky;
    for (var n = 0; n < native.length; n++) {
      var r = ensure(native[n]);
      r.prod += flow * rng.range(0.55, 1.35) * (1 - 0.35 * BY_ID[native[n]].tier * 0.25);
    }

    /* Manufactured production, gated on how developed the world is. */
    for (var s = 0; s < INDUSTRY.length; s++) {
      if (dev < INDUSTRY[s].at) break;
      var headroom = clamp((dev - INDUSTRY[s].at) / 0.2, 0.15, 1);
      for (var g = 0; g < INDUSTRY[s].goods.length; g++) {
        if (!rng.chance(0.72)) continue;
        var rr = ensure(INDUSTRY[s].goods[g]);
        rr.prod += flow * headroom * rng.range(0.18, 0.55);
      }
    }

    /* WINE. The only production in this function that is not a function of
     * planet type, development or role — it is a function of whether there is
     * a vineyard, which is a property of the place.
     *
     * Deliberately NOT drawn from rng: every quantity here comes off `flow`
     * and the port's own hash, so adding wine to the game did not move a
     * single existing number in a single existing seed.
     *
     * A station overhead produces it too, at a fraction of the rate, and only
     * when there is a vineyard on the world below. It is not growing anything
     * — it is the export point, holding what came up the well, which is why
     * the rate is a share of the ground's and not its own. */
    var vineHash = RNG.hashString('vinerate|' + marketKey(port)) % 1000 / 1000;
    if (vineyardAt(port, host)) {
      ensure('wine').prod += flow * (0.16 + vineHash * 0.22);
    } else if (!port.surface && worldHasVineyard(host, sys)) {
      ensure('wine').prod += flow * (0.05 + vineHash * 0.09);
    }
    /* And everyone with money drinks it, wherever it came from — which is
     * what makes carrying it a trade rather than a curiosity. Demand scales
     * on development because wine is a luxury: a frontier rock has other
     * problems. */
    if (dev > 0.35) {
      ensure('wine').cons += flow * dev * (0.05 + (RNG.hashString('winedem|' + marketKey(port)) % 1000) / 1000 * 0.10);
    }

    /* The role tips the scales rather than replacing the above — a refinery
     * orbiting a gas giant still trades everything, it just moves a great
     * deal more hydrogen than the next port over. */
    for (var b = 0; b < role.bias.length; b++) {
      var bid = role.bias[b], eats = bid.charAt(0) === '-';
      var br = ensure(eats ? bid.slice(1) : bid);
      var bq = flow * rng.range(0.4, 1.1);
      if (eats) br.cons += bq * YARD_APPETITE; else br.prod += bq;
    }

    /* Consumption. Everyone eats and drinks; industry eats feedstock; and
     * an agricultural world buys the machinery it cannot build. */
    for (var u = 0; u < UNIVERSAL_DEMAND.length; u++) {
      ensure(UNIVERSAL_DEMAND[u]).cons += flow * rng.range(0.5, 1.0);
    }
    /* Every port burns hydrogen, so every port stocks it. This is a
     * gameplay guarantee as much as a plausible one: jump range comes out
     * of this tank, and a port that could not sell you any would be a place
     * you could arrive at and never leave. Refuelling is expensive at a
     * farming co-op and cheap at a gas-giant refinery — that is the honest
     * difference — but it is never impossible. */
    ensure(FUEL_ID).cons += flow * rng.range(0.35, 0.9);
    if (dev > 0.25) {
      ensure('alloys').cons += flow * dev * rng.range(0.25, 0.6);
      ensure('chemicals').cons += flow * dev * rng.range(0.2, 0.5);
      ensure('ores').cons += flow * dev * rng.range(0.3, 0.8);
    }
    if (dev > 0.5) {
      ensure('rare').cons += flow * dev * rng.range(0.06, 0.2);
      ensure('computers').cons += flow * dev * rng.range(0.05, 0.16);
      ensure('medical').cons += flow * dev * rng.range(0.04, 0.14);
    }
    if (dev > 0.72) {
      ensure('fissile').cons += flow * dev * rng.range(0.02, 0.09);
      ensure('robotics').cons += flow * dev * rng.range(0.03, 0.11);
      ensure('luxuries').cons += flow * dev * rng.range(0.02, 0.08);
    }
    // Agricultural worlds are machinery importers — that is the classic
    // Frontier trade and it should exist in every system that has a farm.
    /* THE FARM TEST ASKS THE WORLD (2026-11-02). It used to ask whether
     * the port had a grain row, and every port has one — grain is in
     * UNIVERSAL_DEMAND, added a few lines up — so every mining head,
     * refinery and dump in the galaxy imported farm machinery (98-100% of
     * them, measured), and the classic run was smeared over everything.
     * Both draws are still taken wherever they were, so a port that is not
     * a farm keeps every later number it had; it just stops buying tractors. */
    var fmQ = flow * rng.range(0.10, 0.30);
    var frQ = dev > 0.4 ? flow * rng.range(0.03, 0.09) : 0;
    if (canFarm(host)) {
      ensure('farmmach').cons += fmQ;
      if (frQ) ensure('robotics').cons += frQ;
    }

    /* ---- WHO BUYS WHAT NOBODY BOUGHT (2026-11-02, the market review) ----
     * Seven goods were made and never consumed anywhere — livestock,
     * timber, fish, textiles, fusion cells, AI cores, gene therapies — so
     * the only place to sell them was back at a producer, and three of the
     * four richest legal cargoes in the table were worthless to haul. Each
     * now has buyers, by who would plausibly want it:
     *
     *   food basket   livestock and fish: anywhere past subsistence
     *                 (dev > 0.45), most at a highport. Grain stays what
     *                 everyone eats; meat and fish are what money eats.
     *   timber        building: developing worlds, 0.2 < dev < 0.65.
     *   textiles      clothing: anywhere with people (dev > 0.2).
     *   fusion cells  drive cores: shipyards and fleet carriers.
     *   AI cores      shipyards and highports, THIN — at the full price
     *                 spread they would be the best legal cargo in the
     *                 game, so a few tonnes fill the need.
     *   gene therapy  seed stock at farms, medicine at highports, thin.
     *   medical       where people get hurt: mining heads and refineries
     *                 (the tech glut — 41% of ports made it, 14% bought).
     *
     * NO RNG. Every amount is the port's own hash, as wine and fruit are,
     * and any row this creates takes its shelf numbers from the hash too
     * (hashRows, below) — so every row a port already had keeps every
     * number it had. */
    var hRow = function (cid) { return (RNG.hashString('demand|' + cid + '|' + marketKey(port)) % 1000) / 1000; };
    var wants = function (cid, q) {
      if (!(q > 0)) return;
      if (!rows[cid]) hashRows[cid] = true;
      ensure(cid).cons += q;
    };
    var rich = roleId === 'highport' || roleId === 'carrier';
    if (dev > 0.45) {
      wants('livestock', flow * dev * (0.10 + 0.18 * hRow('livestock')) * (rich ? 2.2 : 1));
      wants('fish', flow * dev * (0.08 + 0.14 * hRow('fish')) * (rich ? 2.2 : 1));
    }
    if (dev > 0.2 && dev < 0.65) wants('timber', flow * (0.12 + 0.25 * hRow('timber')));
    if (dev > 0.2) wants('textiles', flow * (0.06 + 0.12 * hRow('textiles')));
    if (roleId === 'shipyard' || roleId === 'carrier') {
      wants('fusion', flow * (0.12 + 0.20 * hRow('fusion')));
      wants('aicores', flow * (0.02 + 0.03 * hRow('aicores')));
    }
    if (roleId === 'highport') wants('aicores', flow * (0.015 + 0.02 * hRow('aicores')));
    if (roleId === 'agri' || (canFarm(host) && port.surface)) wants('genetech', flow * (0.02 + 0.03 * hRow('genetech')));
    if (roleId === 'highport') wants('genetech', flow * (0.015 + 0.02 * hRow('genetech')));
    if (roleId === 'mining' || roleId === 'refinery') wants('medical', flow * (0.04 + 0.08 * hRow('medical')));
    /* Computers were the other glut (41% of ports made them, 14.5% bought,
     * after the first pass): the working ports run on them too — survey and
     * assay at a mining head, process control at a refinery or a plant. */
    if (roleId === 'mining' || roleId === 'refinery' || roleId === 'reprocessing') {
      wants('computers', flow * (0.03 + 0.05 * hRow('computers')));
    }
    /* And a yard eats ore as well as alloy where it is still young enough
     * to do its own smelting. */
    if (roleId === 'shipyard' && dev < 0.7) wants('ores', flow * (0.3 + 0.4 * hRow('yardores')));

    /* Radioactive waste. Output scales with the SQUARE of development: a
     * subsistence outpost makes almost none, a fully industrialised world
     * makes an embarrassing amount of it, and that asymmetry is what makes
     * the disposal run worth flying. */
    var wasteRow = ensure('waste'), reclaimed = 0;
    wasteRow.prod += flow * dev * dev * rng.range(0.12, 0.34);
    wasteRow.sink = !!role.wasteSink;
    if (role.wasteSink) {
      var intake = flow * rng.range(1.2, 3.0);       // capacity to absorb it
      wasteRow.cons += intake;
      /* AND IT COMES OUT AGAIN AS SOMETHING. A plant that only ever ate
       * waste was a hole in the ground with a fee attached — the one
       * industry in the game with an input and no product. Reclaimed
       * fissiles are what a reprocessing plant is FOR, at Astra's ratio of
       * ten tonnes in to five out, which also gives the waste run a return
       * leg: you are paid to bring the drums and you can fill the hold
       * again before you leave.
       *
       * A LICENCE SPENDS THIS INTAKE INSTEAD. licenseMilitaryFuel takes the
       * same tonnage back out of here and turns it into slugs, so a plant
       * runs one line or the other rather than both. It has to be written
       * in that direction rather than this one: the licence depends on a
       * naval garrison, which is not decided until long after the market
       * is built. */
      ensure('fissile').prod += intake / WASTE_PER_FISSILE;
      /* Written down as well as added, because the licence has to be able
       * to take back exactly this line and nothing else: a plant on a
       * molten world produces fissiles NATIVELY too, and erasing that
       * along with the reclaim would delete a mine to grant a licence. */
      reclaimed = intake / WASTE_PER_FISSILE;
    }

    /* EVERY STATION RUNS A FISSION REACTOR (decided 2026-10-15, built
     * 2026-10-31): Astra, "the only real way to power something that big
     * far from a star." So every port burns fissiles, and buys them. A
     * port in a bright sky supplements with solar and burns little; one
     * round a red dwarf's outer moon burns the most (reactorDark). No rng
     * draw here, and a port that had no fissile row gets one AFTER every
     * other row, so the draws the shelf loop below takes for the rows that
     * were already there are the ones they always were. */
    var reactor = flow * REACTOR_BURN * reactorDark(host);
    ensure('fissile').cons += reactor;

    /* Turn flows into stock: capacity is a few days of throughput, floored
     * so a tiny port still has something on the shelf. */
    var ids = Object.keys(rows);
    for (var k = 0; k < ids.length; k++) {
      var row = rows[ids[k]];
      var throughput = Math.max(row.prod, row.cons, flow * 0.05);
      /* The draw happens either way, so a commodity with its own shelf rule
       * does not shift every later number in this port's stream. */
      var hr = hashRows[ids[k]] ? function (lo, hi, salt) {
        return lo + (hi - lo) * ((RNG.hashString('shelf|' + salt + '|' + ids[k] + '|' + marketKey(port)) % 1000) / 1000);
      } : null;
      var span = hr ? hr(5, 14, 'span') : rng.range(5, 14);
      /* A THIN BUYER (2026-11-02): a top-tier good this port only wants a
       * little of, newly given demand by the market review. Without this,
       * AI cores and gene therapies measured 2,669 and 2,448 cr/t of
       * margin with an ordinary 120 t shelf behind them — a 64 t hold worth
       * twice the tuned milfuel run. A small shelf fills in a hold's worth,
       * so the price falls as you sell; see THIN_LOCAL_MAX for the rest. */
      var thin = hr && BY_ID[ids[k]].tier >= 4;
      row.cap = shelfCapFor(ids[k], throughput) || Math.round(throughput * span + (thin ? THIN_SHELF : 120));

      var net = row.prod - row.cons;
      /* Structural price factor. A place that makes more than it uses sells
       * cheap; a place that needs more than it makes pays up. This is what
       * a trade route actually IS. */
      var ratio = net / Math.max(row.prod + row.cons, 1e-6);   // -1..+1
      row.local = clamp(1 - ratio * 0.34, 0.6, 1.5);
      if (thin && row.local > THIN_LOCAL_MAX) row.local = THIN_LOCAL_MAX;
      row.exporter = net > throughput * 0.08;
      row.importer = net < -throughput * 0.08;

      /* Baseline fill and its seasonal wobble. Exporters sit on a pile;
       * importers run close to empty and depend on deliveries arriving. */
      row.base = clamp(0.5 + ratio * 0.34, 0.10, 0.93);
      row.amp = hr ? hr(0.03, 0.11, 'amp') : rng.range(0.03, 0.11);
      row.periodS = (hr ? hr(9, 40, 'period') : rng.range(9, 40)) * DAY;
      row.phase = hr ? hr(0, TAU, 'phase') : rng.angle();
    }

    port.market = {
      rows: rows,
      order: ids.slice().sort(function (a, b) {
        return (BY_ID[a].tier - BY_ID[b].tier) || (BY_ID[a].base - BY_ID[b].base);
      }),
      dev: dev, pop: pop, role: roleId, roleName: role.name,
      /* THE FUEL CHAIN'S OWN BOOKKEEPING, kept beside the rows rather than
       * inferred back out of them. `reclaim` is the tonnage of fissiles
       * this port makes out of waste (0 everywhere but a plant), `slugs`
       * what it presses of milfuel, `feed` the fissiles that costs it. The
       * licence pass moves numbers between these three and the rows have to
       * agree with them afterwards, which is exactly the sort of arithmetic
       * that goes quietly wrong when each reader recomputes it. */
      reclaim: reclaimed, slugs: 0, feed: 0,
      /* Tonnes of fissiles a day her reactor burns (above). */
      reactor: reactor,
      inbound: [],       // filled in once traffic routes exist
      ledger: {},        // player-caused perturbation, decays
      live: null,        // stepped near-field state, or null when dormant
      liveT: 0
    };
    return port.market;
  }

  /* ---- licensed reprocessing --------------------------------------------
   * "Reprocessing can be a thing that gets done as close to navy bases as
   * possible and turns into military slipspace drive fuel."
   *
   * WHAT MOVED AND WHAT DID NOT. Reprocessing plants themselves stay
   * exactly where they were — out on the rocks nobody lives on, which is
   * where waste has always gone and is the right answer for a dump. What
   * clusters around the navy is the LICENCE. A plant close enough to a
   * naval yard to be trusted with the process breeds waste back up into
   * drive slugs; every other plant just buries it. So the map does not get
   * redrawn, one industry gets concentrated, and a system that lost its
   * waste sink did not lose it — nobody's disposal run broke.
   *
   * NO RNG DRAWS. Run as a post-pass after the patrols exist (the navy is
   * what it keys off, and the navy is decided last), and derived entirely
   * from hashes and from rows that are already there. That is what makes it
   * additive: every seed that existed before this feature generates the
   * same system it always did, plus this. Same discipline as the vineyards.
   *
   * Supply is deliberately thin. A licensed plant is the ONLY source, and
   * it is gated on a naval garrison — which measures at about one system in
   * six. Running a Chernobyl drive is therefore a logistics problem before
   * it is anything else: the fuel exists in naval space and the places you
   * would most want to arrive fast are not naval space. */
  function navyPresent(sys) {
    var pat = (sys && sys.patrols) || [];
    for (var i = 0; i < pat.length; i++) {
      /* A cutter merely CROSSING a pirate hold licenses nothing. */
      if (pat[i].kind === 'navy' && !pat[i].passing) return true;
    }
    return false;
  }

  /* WHO ELSE CAN LICENSE A PLANT, and it is the obvious other answer.
   *
   * Astra: "Milfuel is manufactured at Navy/Syndicate reprocessing
   * plants." The navy half was already here and the Syndicate half was
   * missing, which left a hole in the fiction the rest of this file had
   * already argued for: the Syndicate's whole racket IS the waste — they
   * ban radioactive cargo in the systems they hold and dump their own in
   * everyone else's back garden — so a hold is the one other place with
   * both the feedstock and nobody to answer to.
   *
   * It could not happen by accident, either. No naval garrison ever spawns
   * in a hold (the `sys.pirateHeld` gate in buildPatrols) and a passing
   * cutter licenses nothing, so before this line a hold bred no slugs at
   * all — the single most lawless place in the galaxy was the one place
   * you could not buy military fuel.
   *
   * NO RNG DRAW, like everything else in this pass: it reads a flag
   * generate.js has already set. That is what keeps the licence additive
   * to every pre-existing seed. */
  function syndicatePresent(sys) {
    if (sys && sys.pirateHeld) return true;
    /* AND WHEREVER THEIR FLAGSHIP IS STANDING. The navy's half of this
     * test has always read the patrol list — a based cutter licenses, a
     * cutter merely crossing does not — and the Syndicate's half read a
     * flag on the system instead, because when it was written the
     * Syndicate had no hulls of its own to look for. It has one now, and a
     * flagship is a great deal more of a presence than a garrison cutter.
     * Reading it here is the mirror the navy test already was. */
    var pat = (sys && sys.patrols) || [];
    for (var i = 0; i < pat.length; i++) {
      if (pat[i].outlaw && pat[i].kind === 'capital') return true;
    }
    return false;
  }

  function licensor(sys) {
    if (navyPresent(sys)) return 'navy';
    if (syndicatePresent(sys)) return 'syndicate';
    return null;
  }

  function licensedFor(port) {
    return !!(port && port.market && port.market.role === 'reprocessing');
  }

  /* ---- siting a milfuel factory ----------------------------------------
   * Astra: "Add milfuel factories as a space station type."
   *
   * One per licensed system at most, and only where there is a port with
   * nothing better to do — the generic `orbital` role, which is the one
   * this generator hands out when a world suggested nothing in particular.
   * Promoting a refinery or a farm would delete an industry to add one; a
   * plain orbital port is the empty slot the galaxy already has.
   *
   * No rng. The port is chosen by a stable rule (best-developed generic
   * port, ties broken by id) so the same seed puts the factory in the same
   * place forever, and a system with no spare port simply has no factory —
   * which is what keeps them rare enough to be worth flying to. */
  function siteMilfuelFactory(sys) {
    var ports = (sys && sys.ports) || [];
    var best = null;
    /* IN ORBIT ONLY (2026-09-25). The factory is a building now — the
     * large navy refinery, a space station — so a port on the ground or
     * under the ice cannot be one; it would have to wear a pad site and
     * call itself a refinery. Twenty-odd factories across three galaxies
     * were on the ground before this line. */
    function inOrbit(p) { return !p.surface && !p.underground; }
    for (var i = 0; i < ports.length; i++) {
      var p = ports[i], m = p.market;
      if (!m || m.role !== 'orbital' || !inOrbit(p)) continue;
      if (!best || m.dev > best.market.dev ||
          (m.dev === best.market.dev && String(p.id) < String(best.id))) best = p;
    }
    /* ---- AND A FALLBACK, because rarity was costing the wrong thing ------
     * Astra: "loosen the licensing requirements."
     *
     * Measured: 32 factories across two hundred systems, one per six, and
     * the run to reach one is long enough that the chain reads as a thing
     * you do occasionally rather than a trade you can work. The gate was
     * three conditions deep — a licensor in system, a reprocessing plant
     * for it to license, AND a spare generic port to convert — and the
     * third was doing most of the excluding while meaning the least.
     *
     * The original rule refused to promote a refinery or a mining head on
     * the grounds that it would delete an industry to add one. That is a
     * good argument against taking an AGRI world or a shipyard, and a poor
     * one here: a refinery and a mining head are the two industries in the
     * game already handling ore and heavy processing, and pressing slugs is
     * what a place like that does with a licence. They are not deleted, they
     * are promoted — which is what the word factory means.
     *
     * Still no rng, and still the same stable rule, so a seed that had a
     * factory has the same factory in the same place. */
    if (!best) {
      for (var j = 0; j < ports.length; j++) {
        var q = ports[j], mq = q.market;
        if (!mq || (mq.role !== 'refinery' && mq.role !== 'mining') || !inOrbit(q)) continue;
        if (!best || mq.dev > best.market.dev ||
            (mq.dev === best.market.dev && String(q.id) < String(best.id))) best = q;
      }
    }
    if (!best) return null;
    best.market.role = 'milfuel';
    best.market.roleName = 'Milfuel factory';
    return best;
  }

  /* ---- where the fleet parks --------------------------------------------
   * A carrier goes where the navy already is. buildPatrols decides that —
   * a garrison needs development, order and a coin — so this reads the
   * answer rather than inventing a second rule that could disagree with
   * it: if there is a naval patrol based here, the fleet has a reason to
   * keep a carrier here too.
   *
   * It converts a port rather than adding a body, which is the same move
   * the milfuel factory makes and for the same reasons: no new rng draw, no
   * change to any seed's generation, and the carrier inherits a market,
   * berths and a docking envelope that already work. What changes is what
   * it IS — the role, the name, and the hull the renderer draws.
   *
   * The best-developed port, because a floating city attaches itself to the
   * busiest place in the system rather than to the quietest.
   */
  function siteFleetCarrier(sys) {
    if (!sys || !sys.patrols) return null;
    var garrison = null;
    for (var i = 0; i < sys.patrols.length; i++) {
      var pt = sys.patrols[i];
      if (pt.kind === 'navy' && !pt.passing) { garrison = pt; break; }
    }
    if (!garrison) return null;

    var ports = sys.ports || [];
    var best = null;
    for (i = 0; i < ports.length; i++) {
      var p = ports[i], m = p.market;
      if (!m || p.surface || p.underground) continue;
      if (m.role === 'milfuel' || m.role === 'reprocessing') continue;
      if (p.faction !== garrison.faction) continue;
      if (!best || m.dev > best.market.dev) best = p;
    }
    if (!best) return null;

    best.market.role = 'carrier';
    best.market.roleName = 'Fleet carrier';
    /* IT TAKES THE FLEET'S NAME. A carrier is a ship and ships have names —
     * and the readout saying "FNS Something" where it used to say "Halden
     * Dock" is the whole difference between a port with a new hull and a
     * warship somebody has been living on. */
    best.fleetName = garrison.name;
    best.name = garrison.name;
    best.fleet = true;
    return best;
  }

  /* ---- microchips -------------------------------------------------------
   * The first of the works that make PARTS (2026-12-25). Until this the
   * tech tier came out of nowhere: a developed world made computers,
   * robotics and AI cores from nothing but being developed. Now the chips
   * in them are a cargo, made in one kind of place and bought in another.
   *
   *   rare metals + chemicals + water --(fab)--> chips
   *   chips --(any port that makes them)--> computers, robotics, AI cores
   *
   * WRITTEN AS TABLES so the next works can join by adding a line: what
   * eats chips is CHIPS_IN, tonnes to the tonne made, and what a fab eats
   * is FAB_FEED. A parts works that wants chips puts its product in
   * CHIPS_IN and nothing else here has to know.
   *
   * WHAT A CHIP IS WORTH: 2,600 cr/t, between a robot (1,620) and an AI
   * core (4,200), because it is denser than the first and is what the
   * second is made out of. A fab's feed is 27% of that at list price; the
   * rest is the fab, the most expensive building in the sky. In what they
   * go into, chips are 11% of a computer's price, 6% of a robot's and 7% of
   * an AI core's, so every maker still clears its margin.
   *
   * SIZED TOGETHER (tools/measure-fabs.cjs, 360 systems). A fab turns out
   * about as much as a farm or a mine does of its best good (FAB_RATE, a
   * share of the port's flow), and between them they make most of what the
   * factories near them use. The first shares tried (0.12, 0.10, 0.35, and
   * a fab at a seventh of this) had the factories eating twenty-four times
   * what was made. */
  var CHIPS_IN = { computers: 0.05, robotics: 0.04, aicores: 0.12, shipparts: WORKS.partsworks.feed.chips, munitions: WORKS.arsenal.feed.chips };
  var FAB_RATE = [0.75, 1.25];
  var FAB_FEED = { rare: 0.5, chemicals: 1.5, water: 4 };

  /* Where a fab is, is generate.js's business (attachFab): it builds one as a
   * station of its own rather than turning an old port into one, so nobody's
   * career wakes up docked in a different building.
   *
   * What it does to the markets is here. `eats` runs over the ports the
   * system already has, before the signatures; `makes` over the fab, once
   * its own market is built. Neither draws. */

  /* Tonnes of chips a day a market's own factories go through. */
  function chipsUsed(m) {
    var need = 0;
    for (var cid in CHIPS_IN) if (m.rows[cid]) need += (m.rows[cid].prod || 0) * CHIPS_IN[cid];
    return need;
  }
  /* A FACTORY SHORT OF CHIPS SLOWS DOWN (Astra's decision, 2026-12-26; until
   * then a shortage only raised the price of the chips). The answer is the
   * share of its full output a port's chip-eating factories are managing at
   * `t`, 1 being all of it.
   *
   * It is read off the port's own chip shelf over the last four days, not
   * off the shelf this minute: a crate landed today is boards tomorrow, so
   * chips sold here cannot be bought back as cheap computers in the same
   * visit. Whatever moves that shelf moves the factory (a freighter that
   * was robbed, cargo bought off her on the way, chips you brought), and
   * nothing is kept: like the shelf, it is a function of the clock and the
   * marks already in the ledger.
   *
   * TUNE.chipFull is how full the shelf has to be for full output: 0.35 is
   * just under where nineteen ports in twenty stand with a fab in the
   * system, so there it takes trouble to slow one, and without a fab the
   * middle factory makes 82% and the worst tenth half (270 systems).
   * TUNE.chipFloor is what is left with none at all: a factory never quite
   * stops, it strips old machines for parts. At 0.35 it has half the goods
   * to sell, a quarter dearer; 0.2 was tried, and moved a trader's best run
   * no further (tools/measure-economy.cjs, ECO_CHIPFULL, ECO_CHIPFLOOR). */
  var CHIP_DAYS = 4;
  /* `bare` (2026-12-29) leaves the market's ledger out and answers from
   * the closed form alone. The ledger is what recent trades did to the
   * chips shelf; it lives on the market object, is written by every trade
   * and by leaving a port's range, and no save keeps it. So an answer that
   * reads it differs after a reload and with where the player has been.
   * The fleet's Trade order (fleettrade.js) must not, and asks bare; every
   * other caller passes nothing and gets what it always got. */
  function chipPace(port, t, bare) { return feedPace(port, 'chips', t, bare); }
  function feedPace(port, feed, t, bare) {
    var m = port && port.market, r = m && m.rows[feed];
    if (!r || !(r.cap > 0) || !(r.cons > 0)) return 1;
    var e = bare ? null : (m.ledger && m.ledger[feed]), sum = 0;
    for (var d = 0; d < CHIP_DAYS; d++) {
      var at = t - (d + 0.5) * DAY;
      sum += clamp(analyticStock(port, feed, at) + (e && at >= e.t0 ? ledgerAt(m, feed, at) : 0), 0, r.cap);
    }
    return paceOf(sum / CHIP_DAYS / r.cap);
  }
  /* AND AN ARSENAL SHORT OF MOTORS SLOWS THE SAME WAY (2026-12-26). Chips and
   * motors are the two feeds only another works makes, so they are the two a
   * war, a pirate or a neighbour can cut off; ore and alloys come from too
   * many places for one empty dock to stop anybody. A good that needs both
   * runs at the pace of whichever is shorter. */
  var SLOWED_BY = { chips: CHIPS_IN, motors: { munitions: WORKS.arsenal.feed.motors } };
  function isPaced(cid) { return !!(CHIPS_IN[cid] || SLOWED_BY.motors[cid]); }
  /* { pace, short }: the share of full output, and the feed it is short of. */
  function outputPace(port, cid, t, bare) {
    var out = { pace: 1, short: null };
    for (var f in SLOWED_BY) {
      if (!SLOWED_BY[f][cid]) continue;
      var p = feedPace(port, f, t, bare);
      if (p < out.pace) { out.pace = p; out.short = f; }
    }
    return out;
  }
  function paceOf(fill) { return TUNE.chipFloor + (1 - TUNE.chipFloor) * clamp(fill / TUNE.chipFull, 0, 1); }

  /* Demand goes to every port that makes something with chips in it, fab in
   * the system or not: a system without one is where the price is. */
  function chipsBought(port) {
    var m = port && port.market, need = m && m.rows ? chipsUsed(m) : 0;
    if (need > 0) addRow(m, 'chips', 0, need);
  }
  function chipsMade(sys, port) {
    var m = port && port.market;
    if (!m || !m.rows) return;
    var u = (RNG.hashString('chiprate|' + (sys.seed || '?') + '|' + port.id) % 1000) / 1000;
    var made = (8 + (m.pop || 0) * 0.06) * (FAB_RATE[0] + u * (FAB_RATE[1] - FAB_RATE[0]));
    addRow(m, 'chips', made, 0);
    for (var f in FAB_FEED) addRow(m, f, 0, made * FAB_FEED[f]);
    m.chipsMade = made;
  }
  /* Bought on contract, not at spot: the milfuel factory's rule, and set
   * last, because the signature would push a major import past it. */
  function feedOnContract(port) {
    var m = port && port.market, w = m && WORKS[m.role], feed = w ? w.feed : FAB_FEED;
    for (var f in feed) if (m && m.rows[f] && m.rows[f].local > FEED_LOCAL_MAX) m.rows[f].local = FEED_LOCAL_MAX;
    if (!w) return;
    /* A works has less between its feed and its price than a fab or a fuel
     * plant, so its contracts are tighter: a standing order at a tenth over
     * list, with the store kept a third full. On spot terms three foundries
     * in four and one powder mill in eight lost money at their own desks
     * (tools/measure-works.cjs, 240 systems). The foundry's ore does better
     * still, because it never boards a ship: it comes down a conveyor from
     * the mine next door at what the mine sells it for. Chips and motors are
     * left to run short, since that is what running short of them means. */
    for (var g in feed) {
      var r = m.rows[g];
      if (!r || SLOWED_BY[g]) continue;
      if (g === w.piped) { r.local = Math.min(r.local, PIPED_LOCAL); r.base = Math.max(r.base, 0.6); r.importer = false; }
      else { r.local = Math.min(r.local, WORKS_FEED_MAX); r.base = Math.max(r.base, 0.35); }
    }
  }
  var WORKS_FEED_MAX = 1.10, PIPED_LOCAL = 0.85;

  /* ---- what the works make, and who wants it ------------------------------
   * worksMade runs over a works once its own market is built, as chipsMade
   * does over a fab, and draws nothing. Its size is its own and not the
   * world's: a powder mill stands over a rock nobody lives on, and a market
   * scaled by that rock's people would make a barrel a week. Chips are left
   * to chipsBought, which adds up everything in the port that uses them. */
  function worksMade(sys, port, share, asRole) {
    var m = port && port.market, role = asRole || (m && m.role), w = m && m.rows && WORKS[role];
    if (!w) return 0;
    var u = (RNG.hashString('worksrate|' + ((sys && sys.seed) || '?') + '|' + marketKey(port)) % 1000) / 1000;
    /* `share`: the part of the line that sells here, where the rest is its
     * owner's (works.js). `asRole`: a line fitted to a station that was
     * something else first; chips come with it then, since chipsBought has
     * already been and gone. */
    var made = w.perDay * (0.75 + 0.5 * u) * (share === undefined ? 1 : share);
    addRow(m, w.makes, made, 0);
    for (var f in w.feed) if (f !== 'chips' || asRole) addRow(m, f, 0, made * w.feed[f]);
    m.worksBy = m.worksBy || {};
    m.worksBy[role] = made;
    return made;
  }
  /* WHO BUYS IT, tonnes a day by what the port is. Mines blast with the
   * charges that come with the motors; yards, big ports and carriers fit
   * parts; carriers, licensed factories and yards fill magazines.
   *
   * RUN AFTER THE SIGNATURES, and that is the point: a row added before them
   * would take the place of a port's major import and move the price of
   * everything it already traded. Added after, no old price anywhere moves
   * by a credit, and these sell at a minor import's terms. */
  var WORKS_WANTED = {
    motors:    { mining: [0.3, 0.8] },
    shipparts: { shipyard: [1.5, 3.0], carrier: [1.0, 2.0], highport: [0.3, 0.8] },
    munitions: { carrier: [1.0, 2.0], milfuel: [0.5, 1.0], shipyard: [0.3, 0.8] }
  };
  function worksWanted(port) {
    var m = port && port.market, n = 0;
    if (!m || !m.rows) return 0;
    for (var cid in WORKS_WANTED) {
      var q = WORKS_WANTED[cid][m.role];
      if (!q || m.rows[cid]) continue;
      var u = (RNG.hashString('workswant|' + cid + '|' + marketKey(port)) % 1000) / 1000;
      var row = addRow(m, cid, 0, q[0] + (q[1] - q[0]) * u);
      row.local = MINOR_IM_LOCAL; row.base = 0.36;
      n++;
    }
    return n;
  }

  function licenseMilitaryFuel(sys) {
    var who = licensor(sys);
    if (!who) return;
    var ports = (sys && sys.ports) || [];
    var i, made = 0;

    for (i = 0; i < ports.length; i++) {
      var port = ports[i];
      if (!licensedFor(port)) continue;
      var mkt = port.market;
      var waste = mkt.rows.waste;
      if (!waste) continue;

      /* Yield is off the plant's own intake, not off its size: what a
       * licensed plant can breed is limited by what it is handed. Ten
       * tonnes of drums to the slug, which is Astra's ratio and now the
       * only one in the file — the old 10-24% hashed efficiency band was a
       * number nobody could state, and stating it is worth more than the
       * variety was.
       *
       * The intake is SPENT, not doubled. buildPortMarket already turned
       * this plant's whole intake into reclaimed fissiles; the licence
       * takes that line back out at the ratio it was added, so the fuel
       * chain's two routes stay mutually exclusive and a licensed plant
       * stops being a fissile exporter. */
      var h = RNG.hashString('licence|' + (sys.seed || '?') + '|' + port.id);
      var intake = waste.cons || 0;
      var prod = Math.max(0.4, intake / WASTE_PER_MILFUEL);
      var fisRow = mkt.rows.fissile;
      if (fisRow && mkt.reclaim) {
        fisRow.prod = Math.max(0, fisRow.prod - mkt.reclaim);
      }
      mkt.reclaim = 0;
      mkt.slugs = prod;
      /* THE NAVY TAKES MOST OF IT, and that is the point rather than a
       * balancing fudge. A licensed plant is not an open wholesaler; it is
       * a supplier under contract, and what reaches the market is the
       * surplus. Without this the plant reads as a pure exporter, which
       * drives `local` to its floor, prices the fuel at half base at every
       * plant in the galaxy, and turns the most valuable cargo in the game
       * into a flat risk-free 3.5x run. The uptake share also varies per
       * plant, so two licensed plants are worth different amounts to fly
       * to — and it works with the shelf cap rather than instead of it: the
       * uptake decides how much is made for sale, the shelf decides how
       * much of it is standing there when you arrive. */
      var uptake = 0.45 + ((h >>> 10) % 1000) / 1000 * 0.35;   // 45-80%
      /* A SYNDICATE PLANT KEEPS LESS BACK. The navy's share is a contract;
       * the Syndicate's is a cut, and a cut is smaller than a requisition —
       * they are selling, which is the point of holding the plant. Ten
       * points off the uptake, so a hold is the better place to buy and
       * the worst place to be caught leaving with it. */
      if (who === 'syndicate') uptake = Math.max(0.2, uptake - 0.10);
      addRow(mkt, 'milfuel', prod, prod * uptake);
      made++;
    }
    /* AND THE OTHER FEEDSTOCK. A factory does not wait for drums: it is
     * handed fissiles and presses slugs out of them, five tonnes to one,
     * which is the same arithmetic the waste route arrives at by way of a
     * reprocessing plant. Sized off the port's own scale rather than off an
     * intake, because unlike a plant it is not limited by what turns up —
     * it is limited by what the navy sends it.
     *
     * The uptake rule applies here too and for the same reason: most of
     * what it presses is spoken for before it is pressed. */
    var factory = siteMilfuelFactory(sys);
    if (factory) {
      var fm = factory.market;
      var hf = RNG.hashString('factory|' + (sys.seed || '?') + '|' + factory.id);
      var scale = 8 + (fm.pop || 0) * 0.06;
      var slugs = Math.max(0.6, scale * (0.05 + (hf % 1000) / 1000 * 0.07));
      var take = 0.45 + ((hf >>> 10) % 1000) / 1000 * 0.35;
      if (who === 'syndicate') take = Math.max(0.2, take - 0.10);
      /* ---- AND IT TAKES DRUMS AS WELL AS ISOTOPES (2026-09-25) -----------
       * Astra: "Milfuel production — they take in radioactive waste or
       * isotopes and produce milfuel. This will be a Navy refinery
       * structure, size L."
       *
       * So the factory runs BOTH lines of the chain at the top of this
       * file side by side: fissiles at five to the slug, and raw waste at
       * ten to the slug, the licensed plant's ratio — the factory IS a
       * licensed plant, it just also skips the reclaim step. A port that
       * takes waste is a waste sink like any reprocessing plant (you pay a
       * fee to unload, see wastePrice), which also puts it on the disposal
       * contracts' list of destinations: the drums you are paid to haul
       * away can be the feed that makes the slugs you buy.
       *
       * Sized off the fissile line, a half to the whole of it again, so the
       * waste line is real feed rather than a rounding error and the
       * factory still reads first as an isotope buyer. Hashed, no draw. */
      var hw = RNG.hashString('factorywaste|' + (sys.seed || '?') + '|' + factory.id);
      var wasteSlugs = slugs * (0.5 + (hw % 1000) / 1000 * 0.5);
      var wasteIn = wasteSlugs * WASTE_PER_MILFUEL;
      var fromFissile = slugs;
      slugs = fromFissile + wasteSlugs;
      addRow(fm, 'milfuel', slugs, slugs * take);
      addRow(fm, 'fissile', 0, fromFissile * FISSILE_PER_MILFUEL);
      addRow(fm, 'waste', 0, wasteIn);
      fm.rows.waste.sink = true;
      /* ---- AND IT BUYS ITS FEED ON A CONTRACT ----------------------------
       * A factory that pays spot prices for the one input it cannot run
       * without is not a factory, it is a speculator — and that is what the
       * market model made of it, because a port that imports something and
       * consumes all of it reads as desperate and prices accordingly.
       *
       * Loosening the licensing made it visible rather than causing it.
       * Promoting refineries and mining heads took the galaxy from
       * thirty-two factories to fifty-six, and five of the new ones lost
       * money on every slug while the rest cleared fifteen per cent — which
       * is not a tuning problem, it is the wrong price mechanism for this
       * one row.
       *
       * So the feed row's STRUCTURAL multiplier is capped and its scarcity
       * term is left alone: a factory that has run its stock down still
       * pays more, day to day, but the floor under it is a contract rather
       * than a panic. Every factory in the galaxy is solvent afterwards
       * rather than most of them.
       *
       * It costs the player a little at this leg and buys back something
       * worth more — the fissile run pays about the same wherever you take
       * it, so it can be planned instead of gambled on. */
      var feed = fm.rows[FEED_ID];
      if (feed && feed.local > FEED_LOCAL_MAX) feed.local = FEED_LOCAL_MAX;
      fm.slugs = slugs;
      fm.feed = fromFissile * FISSILE_PER_MILFUEL;
      /* The drums, booked beside the fissiles so the two lines can be
       * checked against the slugs: feed/5 + wasteFeed/10 = slugs. */
      fm.wasteFeed = wasteIn;
      made++;
    }

    if (!made) return;

    /* Somebody has to burn it. Naval hulls do, and they are serviced at
     * shipyards and highports — so those are where the demand sits, which
     * also means the fuel has somewhere to go besides your hold. */
    for (i = 0; i < ports.length; i++) {
      var p2 = ports[i], r2 = p2.market && p2.market.role;
      if (r2 !== 'shipyard' && r2 !== 'highport') continue;
      var h2 = RNG.hashString('milburn|' + (sys.seed || '?') + '|' + p2.id);
      var burn = 0.8 + (h2 % 1000) / 1000 * 2.2;
      /* A yard holds its own stock and blends its own slugs, so it is not
       * a bottomless buyer at a fixed price either. */
      addRow(p2.market, 'milfuel', burn * (((h2 >>> 10) % 1000) / 1000 * 0.45), burn);
    }
  }

  /* Add production or consumption of a commodity to a market that may not
   * carry it yet, deriving the same shelf/price fields buildPortMarket
   * would have derived — and inserting it into `order` in the same tier
   * position, so the trade screen does not list it in a surprising place. */
  function addRow(mkt, cid, prod, cons) {
    var row = mkt.rows[cid];
    if (!row) {
      row = mkt.rows[cid] = { id: cid, prod: 0, cons: 0, cap: 0, local: 1,
                              value: BY_ID[cid].base };
      mkt.order.push(cid);
      mkt.order.sort(function (a, b) {
        return (BY_ID[a].tier - BY_ID[b].tier) || (BY_ID[a].base - BY_ID[b].base);
      });
    }
    row.prod += prod; row.cons += cons;

    var throughput = Math.max(row.prod, row.cons, 0.5);
    row.cap = shelfCapFor(cid, throughput) || Math.round(throughput * 9 + 120);
    var net = row.prod - row.cons;
    var ratio = net / Math.max(row.prod + row.cons, 1e-6);
    row.local = clamp(1 - ratio * 0.34, 0.6, 1.5);
    row.exporter = net > throughput * 0.08;
    row.importer = net < -throughput * 0.08;
    row.base = clamp(0.5 + ratio * 0.34, 0.10, 0.93);
    /* Fixed wobble rather than a rolled one: this runs outside any rng
     * stream on purpose, and a hash would be a distinction without a
     * difference on a curve nobody reads directly. */
    if (row.amp === undefined) {
      var hp = RNG.hashString('milwave|' + cid + '|' + (row.id || ''));
      row.amp = 0.03 + (hp % 100) / 100 * 0.08;
      row.periodS = (9 + (hp >>> 8) % 31) * DAY;
      row.phase = ((hp >>> 16) % 6283) / 1000;
    }
    return row;
  }

  /* ---- black markets -----------------------------------------------------
   * Called on a MINORITY of already-built ports, from its own substream, well
   * after the legal economy exists — additive, not a rewrite: a port that
   * doesn't get picked is byte-identical to a game without this feature at
   * all, and the legal rows above never learn these two ids exist (no
   * change to NATIVE/INDUSTRY, so no legal freighter, mission board or
   * trade-route score is disturbed). Same prod/cons/cap/local shape as any
   * other row — Eco.price and Eco.stock cannot tell the difference — so the
   * only thing that marks these as different is BY_ID[cid].contraband,
   * which combat.js's scan checks and the ordinary trade UI does not. */
  function addBlackMarketRows(port, rng) {
    registerContraband();
    var flow = 3 + rng.range(0, 7);
    for (var i = 0; i < CONTRABAND.length; i++) {
      /* Grown goods come from farms, not back rooms — and skipping them here
       * rather than drawing for them keeps every black market's stream
       * exactly what it was before they existed. */
      if (CONTRABAND[i].grown) continue;
      var cid = CONTRABAND[i].id;
      var isSource = rng.chance(0.5);
      var prod = isSource ? flow * rng.range(0.3, 1.0) : 0;
      var cons = isSource ? 0 : flow * rng.range(0.2, 0.8);
      var throughput = Math.max(prod, cons, flow * 0.05);
      var net = prod - cons;
      var ratio = net / Math.max(prod + cons, 1e-6);
      var row = {
        id: cid, prod: prod, cons: cons, local: clamp(1 - ratio * 0.34, 0.6, 1.5),
        value: BY_ID[cid].base,
        cap: Math.round(throughput * rng.range(5, 14) + 40),
        exporter: net > throughput * 0.08, importer: net < -throughput * 0.08,
        base: clamp(0.5 + ratio * 0.34, 0.10, 0.93),
        amp: rng.range(0.03, 0.11), periodS: rng.range(9, 40) * DAY, phase: rng.angle()
      };
      port.market.rows[cid] = row;
    }
    port.market.order = Object.keys(port.market.rows).sort(function (a, b) {
      return (BY_ID[a].tier - BY_ID[b].tier) || (BY_ID[a].base - BY_ID[b].base);
    });
    port.market.blackMarket = true;
  }

  /* ---- farms (2026-09-22) -------------------------------------------------
   * Astra: "The Syndicate farm will be growing gold buds, which are a
   * narcotic. The Civilian farm is growing grapes and produces fruit and
   * wine."
   *
   * A CIVILIAN FARM is a port that already had a vineyard — vineyardAt has
   * decided that since the wine went in, and it is a hash, so it cannot
   * disagree with itself. It keeps its wine and now sells the fruit too.
   *
   * A SYNDICATE FARM is a planetside port on a world that can farm, in a
   * system the Syndicate holds — or, more rarely, one corrupt enough that the
   * mafia runs the place without holding it. Never a port that already grows
   * grapes: a vineyard is somebody's, and the farm model shows one crop.
   *
   * WHY THIS RUNS LATE. Whether the Syndicate holds a system is decided in
   * buildGovernment, after the markets exist. So this is a post-pass in the
   * licence's mould: no rng, rows added through addRow, every quantity off a
   * hash of the port. A seed's existing rows are untouched; farms are new
   * rows and a stamped `port.crop` ('grape' | 'gold'), which is what
   * Render.portModelFor reads to put the farm model on the ground. */
  var GOLD_SHARE_HELD = 0.55;       // of farmable planetside ports in a hold
  var GOLD_SHARE_CORRUPT = 0.15;    // ... in a corrupt system nobody holds
  var GOLD_CORRUPTION = 60;
  var FRUIT_BUYER_SHARE = 0.55;

  function hash01(key) { return (RNG.hashString(key) % 1000) / 1000; }

  /* Was this pad rolled as a buried bay? A sea platform (generate.js
   * makeSeaPlatforms) is never underground, but the farm rules read the
   * ROLL, so a port that became a platform trades exactly as it would
   * have: its market is part of its identity (2026-11-02). */
  function buriedPad(port) { return !!(port.underground || port.seaRolledUnderground); }

  function goldFarmAt(port, host, sys) {
    if (!port || !port.surface || buriedPad(port) || !canFarm(host)) return false;
    if (vineyardAt(port, host)) return false;
    var share = (sys && sys.pirateHeld) ? GOLD_SHARE_HELD
              : ((sys && sys.corruption >= GOLD_CORRUPTION) ? GOLD_SHARE_CORRUPT : 0);
    if (!share) return false;
    return hash01('goldbud|' + (host && host.id) + '|' + port.id) < share;
  }

  function plantFarms(sys) {
    var ports = (sys && sys.ports) || [];
    var i, p, m, u;
    for (i = 0; i < ports.length; i++) {
      p = ports[i]; m = p.market;
      if (!m) continue;
      var host = p.parentBody;
      u = hash01('farmrate|' + p.id);
      var flow = 8 + (m.pop || 0) * 0.06;
      if (p.surface && !buriedPad(p) && vineyardAt(p, host)) {
        p.crop = 'grape';
        addRow(m, 'fruit', flow * (0.20 + u * 0.25), 0);
      } else if (goldFarmAt(p, host, sys)) {
        p.crop = 'gold';
        /* Small next to a grain field: this is a crop grown under a dome by
         * people who would rather nobody counted it. */
        addRow(m, 'goldbuds', (4 + u * 8) * (0.6 + (m.dev || 0)), 0);
        m.blackMarket = true;
        m.goldFarm = true;
      }
    }
    for (i = 0; i < ports.length; i++) {
      p = ports[i]; m = p.market;
      if (!m || p.crop) continue;
      /* Every back room in the galaxy buys the buds — the whole point of
       * growing them is that they travel. */
      if (m.blackMarket) addRow(m, 'goldbuds', 0, 1.5 + hash01('budbuy|' + p.id) * 4);
      /* Fruit sells where people eat well and nothing grows. */
      if ((m.dev || 0) > 0.45 && hash01('fruitbuy|' + p.id) < FRUIT_BUYER_SHARE) {
        var fl = 8 + (m.pop || 0) * 0.06;
        addRow(m, 'fruit', 0, fl * m.dev * (0.04 + hash01('fruitdem|' + p.id) * 0.08));
      }
    }
  }

  /* ---- what the plants over a gas giant do (2026-09-24) -------------------
   * Astra: "Navy refinery turns hydrogen and fissiles into milfuel,
   * syndicate refinery does also. Skimmer just gets hydrogen. There should
   * be more skimmers than refineries."
   *
   * Which plant a refinery-role port IS was stamped by generate.js
   * (`port.plant`, a hash — see stampLiveries), and so was whose it is
   * (`port.livery`). This pass makes the market say the same thing the
   * building does. No rng, like every pass after buildGovernment.
   *
   *   skimmer            hydrogen, and only hydrogen: whatever chemistry
   *                      the refinery role had given it is taken back out,
   *                      and the scoop's rate goes up to match
   *   civ refinery       unchanged: hydrogen and chemicals
   *   navy/syn refinery  presses milfuel out of hydrogen and fissiles, on
   *                      the factory's arithmetic (five tonnes of fissile
   *                      to the slug) plus the hydrogen that carries it,
   *                      and most of what it presses is spoken for */
  var SKIMMER_H2_GAIN = 1.35;
  var H2_PER_MILFUEL = 3;

  function runGiantPlants(sys) {
    var ports = (sys && sys.ports) || [];
    var made = 0;
    for (var i = 0; i < ports.length; i++) {
      var p = ports[i], m = p.market;
      if (!m || m.role !== 'refinery' || !p.plant) continue;
      if (p.plant === 'skimmer') {
        var chem = m.rows.chemicals;
        if (chem && chem.prod > 0) {
          /* The row stays (traffic built earlier may still name it); it just
           * stops being made here, so a skimmer is a chemicals buyer or
           * nothing. */
          chem.prod = 0;
          addRow(m, 'chemicals', 0, 0);
        }
        var h2 = m.rows[FUEL_ID];
        if (h2) { h2.prod *= SKIMMER_H2_GAIN; addRow(m, FUEL_ID, 0, 0); }
        continue;
      }
      if (p.livery !== 'navy' && p.livery !== 'syn') continue;
      var hh = RNG.hashString('giantslug|' + (sys.seed || '?') + '|' + p.id);
      var scale = 8 + (m.pop || 0) * 0.06;
      var slugs = Math.max(0.6, scale * (0.05 + (hh % 1000) / 1000 * 0.07));
      var take = 0.45 + ((hh >>> 10) % 1000) / 1000 * 0.35;
      if (p.livery === 'syn') take = Math.max(0.2, take - 0.10);
      /* AND DRUMS, like the factory (Astra, 2026-09-25: "radioactive waste
       * can be reprocessed into isotopes and then milfuel"). The same two
       * lines on the same arithmetic — five of fissile or ten of waste to
       * the slug, the waste line a half to the whole of the fissile one,
       * hashed — so a navy or Syndicate refinery over a giant is a milfuel
       * works in every sense but the building's orbit, and a waste sink
       * you can unload at. The hydrogen that carries the slug is spent on
       * every slug, whichever feed made it. */
      var hw2 = RNG.hashString('giantwaste|' + (sys.seed || '?') + '|' + p.id);
      var fromFis = slugs;
      var fromWaste = slugs * (0.5 + (hw2 % 1000) / 1000 * 0.5);
      slugs = fromFis + fromWaste;
      addRow(m, 'milfuel', slugs, slugs * take);
      addRow(m, 'fissile', 0, fromFis * FISSILE_PER_MILFUEL);
      addRow(m, 'waste', 0, fromWaste * WASTE_PER_MILFUEL);
      m.rows.waste.sink = true;
      addRow(m, FUEL_ID, 0, slugs * H2_PER_MILFUEL);
      /* Its feed is contracted, not bought in a panic — the factory rule. */
      var feed = m.rows[FEED_ID];
      if (feed && feed.local > FEED_LOCAL_MAX) feed.local = FEED_LOCAL_MAX;
      m.slugs = (m.slugs || 0) + slugs;
      m.feed = (m.feed || 0) + fromFis * FISSILE_PER_MILFUEL;
      m.wasteFeed = (m.wasteFeed || 0) + fromWaste * WASTE_PER_MILFUEL;
      p.milfuelPlant = true;
      /* The board was put up before this pass knew what the plant does
       * (buildPortDressing runs earlier), so it is corrected here: signs
       * tell the truth. Text only — the board's size and place were drawn
       * already and do not change. */
      var signs = p.dressing && p.dressing.signs;
      for (var si = 0; signs && si < signs.length; si++) {
        if (signs[si].kind === 'role') { signs[si].text = 'MILFUEL WORKS — WASTE & ISOTOPES ACCEPTED'; break; }
      }
      made++;
    }
    if (!made) return;
    /* Somebody burns it: the same yards and highports licenseMilitaryFuel
     * gives demand to, where it has not already. */
    for (var j = 0; j < ports.length; j++) {
      var q = ports[j], r2 = q.market && q.market.role;
      if ((r2 !== 'shipyard' && r2 !== 'highport') || q.market.rows.milfuel) continue;
      var hb = RNG.hashString('milburn|' + (sys.seed || '?') + '|' + q.id);
      var burn = 0.8 + (hb % 1000) / 1000 * 2.2;
      addRow(q.market, 'milfuel', burn * (((hb >>> 10) % 1000) / 1000 * 0.45), burn);
    }
  }

  /* ---- analytic stock --------------------------------------------------
   * Closed form, valid for any t, past or future, with no state. This is
   * the market's equivalent of Kepler.state(): jump a decade and the answer
   * is exact rather than accumulated. */
  function scheduledDeliveries(mkt, cid, t) {
    var add = 0;
    for (var i = 0; i < mkt.inbound.length; i++) {
      var d = mkt.inbound[i];
      if (d.cid !== cid) continue;
      /* Arrivals happen at t0 + cruise + n*period. Only the last couple
       * still matter — the pile is consumed away with a time constant of
       * roughly one delivery interval — so we sum two terms, not a series. */
      var first = d.t0 + d.cruise;
      var n = Math.floor((t - first) / d.period);
      for (var k = 0; k < 2; k++) {
        var arrival = first + (n - k) * d.period;
        var age = t - arrival;
        if (age < 0) continue;
        /* Robbed on the way in (an off-screen raid): she lands light. */
        var q = d.raidP > 0 && raidedArrival(d, n - k) ? d.qty * (1 - RAID_TAKE) : d.qty;
        add += q * Math.exp(-age / (d.period * 0.55));
      }
    }
    return add;
  }

  /* OFF-SCREEN RAIDS (2026-10-31, aggression.js). Astra: fights near you,
   * and "off-screen as news" everywhere else. Closed form, like the rest of
   * this market: arrival n of a delivery was raided when a hash of her
   * route, her leg and n falls under the system's odds (generate.js
   * attachRaids sets d.raidP and d.raidKey). No state, no save - the same
   * raid every time you ask. */
  var RAID_TAKE = 0.6;
  function raidedArrival(d, n) {
    if (!(d && d.raidP > 0) || n < 0) return false;
    return (RNG.hashString(d.raidKey + '|' + n) % 100000) / 100000 < d.raidP;
  }

  /* DELIVERIES THAT NEVER CAME (2026-10-21). Astra: "buying cargo off a
   * ship means it doesn't have that cargo for the destination. Provides a
   * way to choke a station without killing trade ships." Cargo bought off
   * a ship in flight (shiptrade.js) is entered here, against the port it
   * was bound for, as `{ cid, qty, at, period }`: what that ship would
   * have unloaded, and when. From the moment she arrives it is taken back
   * out on exactly the curve scheduledDeliveries put it in on, so the
   * shortfall lands when she docks and fades as the next ships come in.
   * Keep buying a port's supply off the ships bringing it and the shelf
   * stays empty — nobody has to be shot. */
  function shortfalls(mkt, cid, t) {
    var list = mkt.shorts;
    if (!list || !list.length) return 0;
    var less = 0;
    for (var i = 0; i < list.length; i++) {
      var s = list[i];
      if (s.cid !== cid) continue;
      var age = t - s.at;
      if (age < 0) continue;
      less += s.qty * Math.exp(-age / (s.period * 0.55));
    }
    return less;
  }

  /* ---- WHAT A WAR EATS (2026-12-26) -----------------------------------------
   * Decided with Astra: a war consumes fuel and the goods ships and stations
   * are built from, so those get dearer and scarcer.
   *
   * warfront.js writes the wars that touch a system on its markets; this is
   * what they do there. `take` is the share of the shelf gone to the fleet
   * over the contested star itself, and `bid` how far over the ordinary price
   * the quartermasters go for what is left. The bid is there because a port
   * that only imports a thing has an empty shelf already: taking half of a
   * third of a shelf moves its price by a sixth, which is not a war.
   *
   * The jump fuel is taken lightly and bid up lightly. A pilot who cannot
   * leave a war zone has been stranded, not inconvenienced.
   *
   * It comes on over the first fortnight and takes ninety days to wear off
   * after the last shot, because fleets are rebuilt when a war is over. */
  var WAR_EATS = {
    munitions: { take: 0.70, bid: 0.60 }, motors:  { take: 0.60, bid: 0.45 },
    shipparts: { take: 0.60, bid: 0.50 }, alloys:  { take: 0.50, bid: 0.35 },
    milfuel:   { take: 0.50, bid: 0.25 }, fissile: { take: 0.40, bid: 0.25 },
    chips:     { take: 0.35, bid: 0.20 }, hydrogen: { take: 0.25, bid: 0.20 }
  };
  var WAR_ON = 14 * DAY, WAR_OFF = 90 * DAY;
  /* How hard the wars press on this port at t, 0 to 1. For one good where it
   * is named: a side whose line of it has run dry (supply.js) goes for it
   * half as hard again, up to what the contested star itself feels. */
  function warLevel(port, t, cid) {
    var l = port && port.market && port.market.wars, x = 0;
    if (!l) return 0;
    for (var i = 0; i < l.length; i++) {
      var w = l[i];
      if (t <= w.t0) continue;
      var on = clamp((Math.min(t, w.t1) - w.t0) / WAR_ON, 0, 1);
      if (t > w.t1) on *= clamp(1 - (t - w.t1) / WAR_OFF, 0, 1);
      var near = w.near, iv = cid && w.dry && w.dry[cid];
      if (iv) for (var k = 0; k < iv.length; k++) if (t >= iv[k][0] && t < iv[k][1]) { near = Math.min(1, near * 1.5); break; }
      x = Math.max(x, on * near);
    }
    return x;
  }

  /* `bare`: see chipPace. The one term of the closed form that was not
   * closed is the factories' pace, which reads the unsaved ledger. */
  function analyticStock(port, cid, t, bare) {
    var mkt = port.market;
    var row = mkt.rows[cid];
    if (!row) return 0;
    var lvl = row.base + row.amp * Math.sin(TAU * (t / row.periodS) + row.phase);
    /* The shelf is what was lately made here and what was lately brought.
     * Factories running slow leave the first part of it short, so there is
     * less to buy and it costs more (chipPace). */
    if (isPaced(cid) && row.prod > 0) lvl *= 1 - row.prod / (row.prod + row.cons) * (1 - outputPace(port, cid, t, bare).pace);
    var stock = lvl * row.cap + scheduledDeliveries(mkt, cid, t) - shortfalls(mkt, cid, t);
    if (mkt.wars && WAR_EATS[cid]) stock = clamp(stock, 0, row.cap) * (1 - WAR_EATS[cid].take * warLevel(port, t, cid));
    return clamp(stock, 0, row.cap);
  }

  /* The player's own footprint on this market, decaying toward forgotten.
   * Positive means the player has ADDED stock (sold to them). */
  function ledgerAt(mkt, cid, t) {
    var e = mkt.ledger[cid];
    if (!e) return 0;
    var age = t - e.t0;
    if (age < 0) return e.q;
    var v = e.q * Math.pow(0.5, age / LEDGER_HALFLIFE);
    return Math.abs(v) < 1e-6 ? 0 : v;
  }

  /* The number everything else asks for: how much of this is actually on
   * the shelf right now. Uses the stepped near-field state when this port
   * is live, and the closed form plus the player's ledger when it is not. */
  function stock(port, cid, t) {
    var mkt = port.market;
    var row = mkt.rows[cid];
    if (!row) return 0;
    if (mkt.live && mkt.live[cid] !== undefined) return clamp(mkt.live[cid], 0, row.cap);
    return clamp(analyticStock(port, cid, t) + ledgerAt(mkt, cid, t), 0, row.cap);
  }

  /* ---- prices ----------------------------------------------------------
   * Scarcity does the work. A warehouse at 10% charges a premium; one at
   * 90% is desperate to move it. The structural factor (`local`) says
   * whether this world is a natural source or sink for the good, which is
   * what separates a trade route from noise. */
  function price(port, cid, t) {
    var row = port.market.rows[cid];
    if (!row) return null;
    var q = quote(port, cid, stock(port, cid, t), t);
    /* For the market screen: how fast the factories behind this row run. */
    if (isPaced(cid) && row.prod > 0) { var op = outputPace(port, cid, t); q.pace = op.pace; q.short = op.short; }
    return q;
  }

  /* WHAT THE MARKET SAID AT `t`, asked after the fact (the trade analyser's
   * history, 2026-11-03). price() cannot be asked about the past: a port
   * within LIVE_RANGE answers stock() from its stepped state, which is a
   * NOW and nothing else, so a graph drawn from price(port, cid, t - 10
   * days) at a port you are docked at would be a flat line of today.
   *
   * So this is the closed form at `t` — the same analyticStock every
   * dormant port is priced from, deliveries, raids and shortfalls
   * included, all of them timestamped already — plus the player's own
   * footprint ONLY from the moment it was made. ledgerAt deliberately
   * answers a time before its entry with the full entry (a trade cannot
   * be undone by asking earlier), which is right for "now" and wrong for
   * history: it would show the dent you made this morning on a price
   * three weeks old. The ledger keeps one entry per good, the newest trade
   * folded into the rest, so a second trade's time stands for the first
   * one's too and the older one is forgotten a little early. That is the
   * one approximation here, and it errs toward the market as it was. */
  function priceAt(port, cid, t) {
    var mkt = port.market;
    var row = mkt && mkt.rows[cid];
    if (!row) return null;
    var e = mkt.ledger && mkt.ledger[cid];
    var mine = e && t >= e.t0 ? ledgerAt(mkt, cid, t) : 0;
    return quote(port, cid, clamp(analyticStock(port, cid, t) + mine, 0, row.cap), t);
  }

  /* The quote for a given amount on the shelf. One function, so the
   * present (price) and the past (priceAt) cannot price stock two ways. */
  function quote(port, cid, st, t) {
    var mkt = port.market;
    var row = mkt.rows[cid];
    var com = BY_ID[cid];
    var fill = row.cap > 0 ? clamp(st / row.cap, 0, 1) : 0.5;

    if (com.waste) return wastePrice(port, row, st, fill);

    var scarcity = 0.55 + 0.95 * (1 - fill);
    var shape = row.local * scarcity;
    var kx = structureFor(com);
    if (kx !== 1) shape = Math.pow(shape, kx);
    var mid = com.base * shape;
    var war = mkt.wars && WAR_EATS[cid] ? warLevel(port, t, cid) : 0;
    if (war) mid *= 1 + WAR_EATS[cid].bid * war;

    /* ---- the asymmetry ---------------------------------------------------
     * A PORT SELLS ONLY WHAT IT MAKES. It will buy anything.
     *
     * That is how a real port works and it is what makes a trade route a
     * route rather than a price lookup: you cannot buy computers at a
     * farming co-op merely because there are some in its warehouse — that
     * stock is what the colony is going to eat through, not merchandise.
     * Sourcing becomes a question about geography, which is the question
     * this whole economy exists to ask.
     *
     * Buying is unconditional in the other direction, because a port with
     * a shortage does not care who you are. That is the asymmetry: supply
     * is a fact about a place, demand is a fact about a need.
     *
     * FUEL IS THE EXCEPTION, and it has to be. Measured across 25 seeds,
     * only 20% of ports produce hydrogen while every port stocks and burns
     * it — the strict rule would leave four ports in five unable to sell
     * you fuel and strand a player who did not plan two jumps ahead. A
     * port that imports fuel and resells it is not a loophole, it is what
     * a fuel depot IS. Price still does the honest work here: hydrogen is
     * cheap where it is skimmed and dear where it was carried.
     *
     * Everything else was measured too: 53% of rows are exporters, an
     * average port sells 6.8 of the 12.8 goods it lists, and no port in
     * any sampled system is left with nothing to sell. */
    var sells = row.exporter || cid === FUEL_ID;

    return {
      id: cid, name: com.name, mid: mid,
      // null, not zero: the market screen already reads null as "—" and
      // maxBuyable already refuses to quote against it.
      buy: sells ? mid * (1 + SPREAD / 2) : null,
      sell: mid * (1 - SPREAD / 2),     // what the player is paid per tonne
      stock: st, cap: row.cap, fill: fill,
      exporter: row.exporter, importer: row.importer,
      /* 'major' | 'minor' | 'essential' | null — the port's signature. */
      sig: row.sig || null,
      /* The share of the shelf the war has taken, for the market screen. */
      war: war ? WAR_EATS[cid].take * war : 0,
      tradeable: sells, accepts: true
    };
  }

  /* Waste runs backwards and it is worth being explicit about why rather
   * than letting the sign fall out of a shared formula.
   *
   * At a PRODUCER the stuff is a liability: they pay you to load it, and
   * the more of it they have stacked up the more they will pay. Both of the
   * player's prices are therefore negative — "buying" a tonne credits you.
   *
   * At a SINK you are the one paying, but far less than you were paid, and
   * only a place with a reprocessing plant will take it at all. The gap
   * between the two is the margin, and the catch is geographic: sinks are
   * by construction at the poor, undeveloped end of the system, a long way
   * from the industrial worlds generating the stuff. That is the trade —
   * a good margin in exchange for a bad itinerary. */
  function wastePrice(port, row, st, fill) {
    var magnitude = Math.abs(BY_ID.waste.base);
    if (row.sink) {
      var fee = magnitude * 0.42 * (0.7 + 0.5 * fill);
      return {
        id: 'waste', name: 'Radioactive waste', mid: fee,
        buy: null,                     // a dump does not sell you waste
        sell: -fee,                    // negative: you pay to unload
        stock: st, cap: row.cap, fill: fill,
        tradeable: true, accepts: true, sink: true
      };
    }
    var payout = magnitude * (0.45 + 0.55 * fill);
    return {
      id: 'waste', name: 'Radioactive waste', mid: -payout,
      buy: -payout,                    // negative: taking it pays you
      sell: null,                      // they will not take it back
      stock: st, cap: row.cap, fill: fill,
      tradeable: true, accepts: false, sink: false
    };
  }

  /* Everything this port will talk to you about, in a stable display order. */
  /* ---- is this a price worth acting on? ---------------------------------
   * Astra: "prices that are good compared to the local average have the
   * commodity and its price highlighted in green... prices that are high
   * compared to the local average... in red."
   *
   * THE YARDSTICK IS THE COMMODITY'S BASE PRICE, which is the one number
   * in the economy that means the same thing at every port in the galaxy.
   * That makes green read as "cheap ANYWHERE", not "cheap for around
   * here" — a signal you can carry between systems rather than one that
   * resets every time you dock.
   *
   * THE THRESHOLDS ARE MEASURED, NOT CHOSEN. Straight against base, a
   * ten-per-cent band paints 73% of asks green, because a port only sells
   * what it MAKES and a producer's ask is cheap by construction: across
   * sixty systems the median ask is 0.64x base and the median bid 0.88x.
   * A colour that fires three times in four is decoration. So the
   * cut-offs are that same sample's quartiles — the cheapest and dearest
   * quarter of what a thing costs anywhere — which is what makes a green
   * row mean "this is in the best 25% you will see".
   *
   *   ask   0.50x base or under = worth buying, 0.92x or over = dear
   *   bid   1.62x base or over  = worth selling, 0.54x or under = poor
   *
   * GREEN MEANS ACT, not "low number". Astra's call, and it is the right
   * one: the two columns are read for opposite purposes, so a dear BID is
   * the best thing on the screen and colouring it red for being a big
   * number would be a chart, not an instrument.
   *
   * Waste is left alone. Its prices run backwards on purpose — negative
   * is money toward you — and the market screen already says so in its
   * own colour. */
  /* THE CUT-OFF IS WHERE THE COLOUR STARTS, NOT WHERE IT ARRIVES.
   *
   * Astra: "make it more green the better the deal is, and less green if
   * it's marginal." So each direction is a RAMP rather than a switch, and
   * both ends of it are measured percentiles of the same sixty-system
   * sample: the colour begins at the quartile — the point where a price
   * stops being ordinary — and reaches full strength at the twentieth of
   * prices beyond it. Full green therefore means "this is in the best five
   * per cent you will ever see", which is a claim worth making loudly, and
   * a row that only just qualifies says so by being barely tinted.
   *
   *   ask   begins 0.50x base, full at 0.44x   |  dear begins 0.92x, full at 2.06x
   *   bid   begins 1.62x base, full at 1.81x   |  poor begins 0.54x, full at 0.42x
   *
   * The dear ramp is wide and the cheap ramp narrow because the
   * distribution IS: asks bunch under base and trail a long way above it.
   * Matching the ramps to each other would have been tidier and would have
   * made the wrong half of the screen shout. */
  /* RE-MEASURED 2026-11-02, the same way (sixty systems, quartiles and
   * twentieths), after the market review gave every port a signature: a
   * major and a minor each way, everything else near list price. The
   * distribution tightened toward 1 as it was meant to — asks start being
   * news at 0.73x (was 0.50x), bids at 1.34x (was 1.62x) — and the
   * extremes, the true bargains and the true hunger, are where they were. */
  /* RE-MEASURED 2026-11-04, after the value-density spread and the
   * near-supply pass narrowed the dear end (see VALUE_REF): sixty home
   * systems at t = 10 days, every row of every lit port, quartiles and
   * twentieths of ask/base and bid/base (the sweep is in the CHANGELOG
   * entry). The same method on the tree before the retune gave 0.75 /
   * 0.51 / 1.01 / 1.77 and 1.42 / 1.71 / 0.80 / 0.52 — within a few
   * hundredths of the constants it replaced, so the method is the one they
   * were taken with. What moved is the bid that is news: the top quarter
   * of what a port pays now starts at 1.17x list (was 1.34), because the
   * hungriest importers of dear goods no longer pay 2x for them. The
   * cheap end of the ask moved up for the same reason (0.61, was 0.50). */
  var MARK_BUY_GOOD = 0.79, MARK_BUY_FULL = 0.61;
  var MARK_BUY_BAD = 1.01, MARK_BUY_WORST = 1.77;
  var MARK_SELL_GOOD = 1.17, MARK_SELL_FULL = 1.57;
  var MARK_SELL_BAD = 0.81, MARK_SELL_WORST = 0.60;

  /* Strength in 0..1 for a value that has passed `from` on its way to
   * `to`, either direction. Zero at the threshold, one at full. */
  function ramp(x, from, to) {
    var span = to - from;
    if (!span) return 1;
    return clamp((x - from) / span, 0, 1);
  }

  function priceMark(row) {
    var out = { buy: 0, sell: 0, row: 0 };
    if (!row) return out;
    var com = BY_ID[row.id];
    if (!com || com.waste || !(com.base > 0)) return out;
    if (row.buy !== null && isFinite(row.buy) && row.buy > 0) {
      var b = row.buy / com.base;
      out.buy = b <= MARK_BUY_GOOD ? ramp(b, MARK_BUY_GOOD, MARK_BUY_FULL)
              : b >= MARK_BUY_BAD ? -ramp(b, MARK_BUY_BAD, MARK_BUY_WORST) : 0;
    }
    if (row.sell !== null && isFinite(row.sell) && row.sell > 0) {
      var sv = row.sell / com.base;
      out.sell = sv >= MARK_SELL_GOOD ? ramp(sv, MARK_SELL_GOOD, MARK_SELL_FULL)
               : sv <= MARK_SELL_BAD ? -ramp(sv, MARK_SELL_BAD, MARK_SELL_WORST) : 0;
    }
    /* THE ROW TAKES THE BEST NEWS ON IT, and takes its strength too. A
     * thing can be a good buy and a poor sell at the same port — that is
     * what "cheap here" IS — and the commodity's own name should tell you
     * there is something to do here rather than average the two into
     * nothing. */
    var best = Math.max(out.buy, out.sell);
    out.row = best > 0 ? best : Math.min(out.buy, out.sell);
    return out;
  }

  function priceList(port, t) {
    var out = [];
    for (var i = 0; i < port.market.order.length; i++) {
      var p = price(port, port.market.order[i], t);
      if (p) out.push(p);
    }
    return out;
  }

  /* ---- WHAT YOUR CARGO COST YOU (2026-11-21) ----------------------------
   * Astra: "Trade HUD should show the cargo in your hull, how much you'll
   * make or lose taking it to your destination." Losing needs a cost, and
   * the game never kept one. The design is the one chosen from the
   * 2026-09-08 play report - an average per commodity, moved by buying -
   * kept as the credits paid and the tonnes they paid for, so:
   *   - selling takes its share of both, and the average stands;
   *   - tonnes that cost nothing (mined, scooped, salvaged, the free half
   *     of a hold) are simply the held tonnes the record does not cover;
   *   - contract freight is not yours and never enters it (the callers
   *     count only sellable tonnes);
   *   - a hold that shrank some other way (jettisoned, taken by pirates)
   *     takes its share off when read (costOf), so no hook is needed in
   *     every place cargo can leave.
   * Waste is left out: a port PAYS you to take it, and a negative cost
   * would make every load of it look like the best deal in the sky. */
  function costBuy(ship, cid, tonnes, cr) {
    if (!ship || !(tonnes > 0) || cid === 'waste' || !(cr > 0)) return;
    if (!ship.cargoCost) ship.cargoCost = {};
    var r = ship.cargoCost[cid] || (ship.cargoCost[cid] = { cr: 0, t: 0 });
    r.cr += cr; r.t += tonnes;
  }
  /* `ownBefore`: the sellable tonnes held before this sale. */
  function costSell(ship, cid, qty, ownBefore) {
    var r = ship && ship.cargoCost && ship.cargoCost[cid];
    if (!r || !(qty > 0)) return;
    var left = ownBefore > 0 ? Math.max(0, 1 - qty / ownBefore) : 0;
    r.cr *= left; r.t *= left;
    if (r.t < 1e-6 || r.cr < 0.5) delete ship.cargoCost[cid];
  }
  /* What the `own` sellable tonnes held now cost: { cr, paidT, freeT }. */
  function costOf(ship, cid, own) {
    var r = ship && ship.cargoCost && ship.cargoCost[cid];
    if (!r || !(own > 0)) return { cr: 0, paidT: 0, freeT: Math.max(0, own || 0) };
    var t = Math.min(r.t, own), cr = r.t > 0 ? r.cr * t / r.t : 0;
    return { cr: cr, paidT: t, freeT: own - t };
  }

  /* ---- the player's own trades -----------------------------------------
   * `tonnes` positive means stock leaves the port (the player bought it).
   * Applied to the live stepped state when the port is live, and to the
   * decaying ledger when it is not — the two are made equivalent by
   * goLive/goDormant below, so it does not matter which path a trade takes. */
  function applyTrade(port, cid, tonnes, t) {
    var mkt = port.market;
    var row = mkt.rows[cid];
    if (!row) return;
    if (mkt.live && mkt.live[cid] !== undefined) {
      mkt.live[cid] = clamp(mkt.live[cid] - tonnes, 0, row.cap);
      return;
    }
    var cur = ledgerAt(mkt, cid, t);
    mkt.ledger[cid] = { q: cur - tonnes, t0: t };
  }

  /* ---- A LOT IS PRICED DOWN THE SHELF (2026-11-04) ----------------------
   * Until this, the market terminal charged a lot of any size at the quote
   * on the board: press Home on a 64 t hold and every tonne cost what the
   * first one did, the dent landing only on the NEXT trade. So a delivery
   * did move the price — for whoever came after you. Astra asked for
   * deliveries that move the price harder, and the first, cheapest and
   * most honest way to do that is to let the delivery move its OWN price:
   * a hungry importer pays its hungry price for the first tonnes and less
   * for every tonne after, as its shelf fills under you.
   *
   * Measured on the 11-03 sweep's forty home systems, the board price was
   * worth a third again on the best run (138k against 103k walked, median)
   * — and splitting the lot into single tonnes already got the walked
   * price, so the board price was a reward for pressing one key instead
   * of another. The trading houses always priced this way (tradingfirm.js
   * lotValue); the desk now agrees with them.
   *
   * `side` +1 is a purchase (stock leaves the port), -1 a sale. Priced in
   * LOT_SLICES equal slices, each at the quote for the shelf as the slices
   * before it left it, which is the integral of the curve to within a
   * fraction of a per cent for any hold in the game. `maxCr` cuts a
   * purchase to what the money covers — priced first, committed after, so
   * a lot can never cost more than the wallet holds. Returns { qty, cr,
   * each } (`cr` the whole lot, negative for waste the port pays you to
   * take), or null when the port will not deal in it at all. */
  var LOT_SLICES = 16;
  function lotAt(port, cid, st0, qty, side, t) {
    var row = port.market.rows[cid];
    var n = Math.max(1, Math.min(LOT_SLICES, Math.ceil(qty))), sl = qty / n, st = st0, tot = 0;
    for (var i = 0; i < n; i++) {
      var qo = quote(port, cid, clamp(st, 0, row.cap), t);
      var each = side > 0 ? qo.buy : qo.sell;
      if (each === null || each === undefined) return null;
      tot += each * sl;
      st += side > 0 ? -sl : sl;
    }
    return tot;
  }
  function lotPrice(port, cid, qty, side, t, maxCr) {
    var row = port && port.market && port.market.rows[cid];
    if (!row || !(qty > 0)) return null;
    var st = stock(port, cid, t);
    var cr = lotAt(port, cid, st, qty, side, t);
    if (cr === null) return null;
    if (side > 0 && maxCr !== undefined && cr > maxCr) {
      /* Whole tonnes, largest that fits: the curve is monotone, so halve
       * the gap until it closes. */
      var lo = 0, hi = Math.floor(qty);
      while (hi - lo > 1) {
        var mid = (lo + hi) >> 1, c = lotAt(port, cid, st, mid, side, t);
        if (c !== null && c <= maxCr) lo = mid; else hi = mid;
      }
      qty = lo;
      cr = qty > 0 ? lotAt(port, cid, st, qty, side, t) : 0;
    }
    return { qty: qty, cr: cr, each: qty > 0 ? cr / qty : 0 };
  }

  /* ---- near-field stepped simulation ------------------------------------
   * Within LIVE_RANGE of the ship, a port stops being a formula and starts
   * being a simulation: stock integrates forward continuously, so prices
   * creep while you sit docked watching them rather than jumping between
   * closed-form samples.
   *
   * Two rules keep the two models honest with each other:
   *   - going live SEEDS from the analytic value, so nothing jumps; and
   *   - going dormant folds (live - analytic) into the ledger, so the
   *     divergence you caused survives and then decays, exactly as a trade
   *     does. There is no third source of truth.
   *
   * If a single step is enormous (a big warp jump), integrating it would be
   * both slow and less accurate than the closed form we already have, so we
   * resynchronise to the analytic value instead of pretending. That is the
   * same bargain the time-warp code strikes with the integrator. */
  var LIVE_RANGE = 2.0e6;         // km
  var MAX_LIVE_STEP = 6 * 3600;   // beyond this, trust the closed form

  function goLive(port, t) {
    var mkt = port.market;
    var live = {};
    for (var i = 0; i < mkt.order.length; i++) {
      var cid = mkt.order[i];
      live[cid] = clamp(analyticStock(port, cid, t) + ledgerAt(mkt, cid, t),
                        0, mkt.rows[cid].cap);
    }
    mkt.live = live;
    mkt.liveT = t;
  }

  function goDormant(port, t) {
    var mkt = port.market;
    if (!mkt.live) return;
    for (var i = 0; i < mkt.order.length; i++) {
      var cid = mkt.order[i];
      var delta = mkt.live[cid] - analyticStock(port, cid, t);
      if (Math.abs(delta) > 1e-6) mkt.ledger[cid] = { q: delta, t0: t };
      else delete mkt.ledger[cid];
    }
    mkt.live = null;
  }

  function stepLive(port, t) {
    var mkt = port.market;
    var dt = t - mkt.liveT;
    mkt.liveT = t;
    if (dt <= 0) return;
    if (dt > MAX_LIVE_STEP) {
      // Too big a jump to integrate honestly — take the exact answer, and
      // keep the player's divergence by re-seeding through the ledger.
      goDormant(port, t);
      goLive(port, t);
      return;
    }
    var days = dt / DAY;
    /* Hour by hour the factory answers to the shelf in front of it. */
    var paces = {}, feedId;
    for (feedId in SLOWED_BY) {
      var fr = mkt.rows[feedId];
      paces[feedId] = fr && fr.cons > 0 && fr.cap > 0 ? paceOf(mkt.live[feedId] / fr.cap) : 1;
    }
    for (var i = 0; i < mkt.order.length; i++) {
      var cid = mkt.order[i];
      var row = mkt.rows[cid];
      var pace = 1;
      for (feedId in SLOWED_BY) if (SLOWED_BY[feedId][cid]) pace = Math.min(pace, paces[feedId]);
      var net = (row.prod * pace - row.cons * (paces[cid] === undefined ? 1 : paces[cid])) * days;
      /* Pull gently toward the analytic baseline as well as applying the
       * raw flow. Without this a live port would wander away from its
       * closed form over a long dock and then snap when it went dormant;
       * with it, the simulation is the closed form plus local texture. */
      var target = analyticStock(port, cid, t);
      var cur = mkt.live[cid];
      var pull = (target - cur) * clamp(dt / (2 * DAY), 0, 0.25);
      mkt.live[cid] = clamp(cur + net + pull, 0, row.cap);
    }
  }

  /* Called once a frame with the ship's position. Decides which ports are
   * close enough to be worth simulating and steps them. */
  function update(sys, t, shipPos, bodyPosition) {
    var ports = sys.ports || [];
    for (var i = 0; i < ports.length; i++) {
      var port = ports[i];
      if (!port.market) continue;
      var d = Infinity;
      if (shipPos) {
        var pp = bodyPosition(port, sys, t);
        d = Math.sqrt((pp.x - shipPos.x) * (pp.x - shipPos.x) +
                      (pp.y - shipPos.y) * (pp.y - shipPos.y) +
                      (pp.z - shipPos.z) * (pp.z - shipPos.z));
      }
      if (d <= LIVE_RANGE) {
        if (!port.market.live) goLive(port, t);
        else stepLive(port, t);
      } else if (port.market.live) {
        goDormant(port, t);
      }
    }
  }

  /* ---- helpers for the rest of the game -------------------------------- */

  /* Which ports here are worth flying a given cargo to? Used both to pick
   * NPC freighter routes at generation time and to fill the "best market"
   * line on the trade console. */
  /* ---- what a system is short of, and what it has too much of ------------
   * Astra: "a trade analyzer component which we can buy. The purpose of it
   * is to identify what in a system there are shortages of, and what there
   * is an excess of."
   *
   * NOTHING NEW IS INVENTED HERE. Every port already knows, through
   * price(), whether it is a natural importer or exporter of a good and
   * how full the warehouse is; this is that same answer asked of every
   * port in the system at once and sorted. So the analyser cannot
   * disagree with the market screen at any of the ports it names — it is
   * the same arithmetic, read from orbit instead of from the counter.
   *
   * THE THRESHOLDS ARE MEASURED, NOT CHOSEN, and the first draft got them
   * wrong in the way this project's CLAUDE.md warns about. A third full
   * for a shortage and two thirds for an excess sounded right and flagged
   * forty-eight shortages in an average system — because an importer's
   * warehouse is LOW BY CONSTRUCTION (median fill 0.24 across thirty
   * seeds) and an exporter's is high (median 0.76). A signal that fires on
   * half the rows is the market screen again, unsorted. So the cut-offs
   * are the acute quartiles of that same sample: a SHORTAGE is an importer
   * in the emptiest quarter of importers (fill ≤ 0.16), an EXCESS an
   * exporter in the fullest quarter of exporters (fill ≥ 0.83) — the same
   * "best 25% you will see" rule priceMark uses for its colours.
   *
   * WASTE IS AN EXCESS AT A PRODUCER, and it says so in the same list —
   * a plant that is paying to have drums taken away is exactly what a
   * trader looking for an excess wants to hear about, and disposal is the
   * one run in the game where the cargo pays you at the start.
   *
   * A RUN is a shortage and an excess of the same good under one star,
   * quoted as the margin between the ask at one port and the bid at the
   * other, so the list reads as things to DO rather than facts to know.
   * Pure function of the system and the clock, like everything else the
   * markets say. */
  var SHORT_FILL = 0.16, GLUT_FILL = 0.83;

  /* `opts.accel` (km/s², the caller's own `maxAccel`) turns a run from a
   * margin into a RATE: the flip-and-burn time between the two ports is
   * quoted with it, and runs sort by credits per hour of flying rather
   * than by margin alone — a fat margin across the whole system and a
   * thin one between two docks over one world are different jobs, and
   * the analyser should know which pays your time. The distance is the
   * same nominal-orbit arithmetic the traffic timetable is built from
   * (Gen.commonParent / radiusAbout), so the hours it quotes are the hours
   * a freighter on that run is scheduled for. Without `accel` the list is
   * what it was: margin, sorted by margin. */
  function systemAnalysis(sys, t, opts) {
    var accel = opts && opts.accel > 0 ? opts.accel : 0;
    var Gen = global.Gen;
    var ports = (sys && sys.ports) || [];
    var shortages = [], excesses = [], runs = [];
    var bestAsk = {}, bestBid = {};
    for (var i = 0; i < ports.length; i++) {
      var port = ports[i], mkt = port.market;
      if (!mkt || !mkt.order) continue;
      /* `opts.seenAt(port)`: when this port's figures were last known
       * (an island's, by courier - comsats.js). Absent: live. */
      var seen = opts && opts.seenAt ? opts.seenAt(port) : t, past = seen < t - 1;
      for (var j = 0; j < mkt.order.length; j++) {
        var cid = mkt.order[j], p = past ? priceAt(port, cid, seen) : price(port, cid, t);
        if (!p) continue;
        var com = BY_ID[cid];
        if (com.waste) {
          if (!p.sink && p.fill >= GLUT_FILL) {
            excesses.push({ cid: cid, name: com.name, port: port, fill: p.fill,
                            ask: p.buy, waste: true });
          }
          continue;
        }
        if (p.importer && p.fill <= SHORT_FILL) {
          shortages.push({ cid: cid, name: com.name, port: port, fill: p.fill,
                           bid: p.sell, mark: p.sell / com.base });
        }
        if (p.exporter && p.tradeable && p.fill >= GLUT_FILL) {
          excesses.push({ cid: cid, name: com.name, port: port, fill: p.fill,
                          ask: p.buy, mark: p.buy / com.base });
        }
        /* SCANNER AUDIT 2026-10-17: a run has to start somewhere you can
         * actually load. An exporter with an empty warehouse still quotes
         * an ask, and the analyser was happy to send you there for it. */
        if (p.tradeable && p.buy !== null && p.stock >= 1 &&
            (!bestAsk[cid] || p.buy < bestAsk[cid].ask)) {
          bestAsk[cid] = { port: port, ask: p.buy, fill: p.fill };
        }
        if (p.sell !== null && (!bestBid[cid] || p.sell > bestBid[cid].bid)) {
          bestBid[cid] = { port: port, bid: p.sell, fill: p.fill };
        }
      }
    }
    for (var c in bestAsk) {
      var a = bestAsk[c], b = bestBid[c];
      if (!b || a.port === b.port) continue;
      var margin = b.bid - a.ask;
      if (margin <= 0) continue;
      var run = { cid: c, name: BY_ID[c].name, from: a.port, ask: a.ask,
                  to: b.port, bid: b.bid, margin: margin,
                  ratio: a.ask > 0 ? b.bid / a.ask : 0 };
      if (accel && Gen && Gen.commonParent && Gen.radiusAbout) {
        var parent = Gen.commonParent(a.port, b.port, sys);
        var local = a.port.parentBody === b.port.parentBody;
        var ra = Gen.radiusAbout(a.port, parent, sys), rb = Gen.radiusAbout(b.port, parent, sys);
        var dist = local ? Math.max(Math.abs(ra - rb), (ra + rb) * 0.45)
                         : Math.sqrt(ra * ra + rb * rb);
        run.distance = dist;
        run.hours = Math.max(600, 2 * Math.sqrt(dist / accel)) / 3600;
        run.perHour = margin / run.hours;
      }
      runs.push(run);
    }
    /* Emptiest shortage first, fullest excess first, fattest run first —
     * fattest per hour when the caller told us how fast it flies. */
    shortages.sort(function (x, y) { return x.fill - y.fill; });
    excesses.sort(function (x, y) { return y.fill - x.fill; });
    runs.sort(accel ? function (x, y) { return y.perHour - x.perHour; }
                    : function (x, y) { return y.margin - x.margin; });
    return { shortages: shortages, excesses: excesses, runs: runs };
  }

  function bestBuyers(sys, cid, t, limit) {
    var out = [];
    var ports = sys.ports || [];
    for (var i = 0; i < ports.length; i++) {
      var p = price(ports[i], cid, t);
      if (!p || p.sell === null) continue;
      out.push({ port: ports[i], price: p.sell });
    }
    out.sort(function (a, b) { return b.price - a.price; });
    return out.slice(0, limit || 3);
  }

  function wasteSinks(sys) {
    var out = [];
    var ports = sys.ports || [];
    for (var i = 0; i < ports.length; i++) {
      var row = ports[i].market && ports[i].market.rows.waste;
      if (row && row.sink) out.push(ports[i]);
    }
    return out;
  }

  /* ---- reading the chain back -------------------------------------------
   * Measure a sample of real systems and report the chain's terms as they
   * actually came out. This is the other half of naming them: a knob you
   * cannot read the effect of is a knob you tune by superstition.
   *
   * Takes the generator as an argument rather than requiring it, because
   * generate.js already depends on this file and the cycle would be real. */
  function galaxyProfile(Gen, seeds) {
    var systems = 0, planets = 0, habitable = 0, ports = 0;
    var settledPorts = 0, hubs = 0, devSum = 0;
    for (var i = 0; i < seeds.length; i++) {
      var sys = Gen.generateSystem(seeds[i]);
      systems++;
      var pl = sys.bodies.filter(function (b) { return b.kind === 'planet'; });
      planets += pl.length;
      habitable += pl.filter(function (p) { return p.habitable; }).length;
      var ps = sys.ports || [];
      ports += ps.length;
      for (var j = 0; j < ps.length; j++) {
        var m = ps[j].market;
        if (!m) continue;
        devSum += m.dev;
        if (ps[j].parentBody && ps[j].parentBody.habitable) settledPorts++;
        if (m.role === 'highport' || m.role === 'shipyard') hubs++;
      }
    }
    var r2 = function (x) { return Math.round(x * 100) / 100; };
    return {
      pressure: SETTLEMENT.pressure,
      systems: systems,
      planetsPerSystem: r2(planets / systems),
      nHab: r2(habitable / systems),                    // habitable worlds per system
      portsPerSystem: r2(ports / systems),
      fSettled: r2(ports ? settledPorts / ports : 0),   // ports on habitable worlds
      fGrown: r2(ports ? devSum / ports : 0),           // mean development
      fHub: r2(ports ? hubs / ports : 0),               // highports and shipyards
      hubsPerSystem: r2(hubs / systems)
    };
  }

  var Economy = {
    SETTLEMENT: SETTLEMENT,
    setPressure: setPressure,
    pressured: pressured,
    pressuredChance: pressuredChance,
    galaxyProfile: galaxyProfile,
    DAY: DAY,
    COMMODITIES: COMMODITIES,
    BY_ID: BY_ID,
    FUEL_ID: FUEL_ID,
    SPREAD: SPREAD,
    LIVE_RANGE: LIVE_RANGE,
    LEDGER_HALFLIFE: LEDGER_HALFLIFE, marketKey: marketKey,
    PORT_ROLES: PORT_ROLES,
    NATIVE: NATIVE,
    INDUSTRY: INDUSTRY,
    CONTRABAND: CONTRABAND,
    addBlackMarketRows: addBlackMarketRows,
    plantFarms: plantFarms, goldFarmAt: goldFarmAt, priceFromTraits: priceFromTraits,
    runGiantPlants: runGiantPlants, H2_PER_MILFUEL: H2_PER_MILFUEL,
    developmentOf: developmentOf,
    populationOf: populationOf,
    buildPortMarket: buildPortMarket,
    applySignatures: applySignatures, signature: signature,
    analyticStock: analyticStock,
    shortfalls: shortfalls, raidedArrival: raidedArrival, RAID_TAKE: RAID_TAKE,
    ledgerAt: ledgerAt,
    stock: stock,
    price: price,
    priceAt: priceAt,
    /* The quote for a stated shelf (trading firms, 2026-11-03): the firm
     * prices off the closed form plus its own footprint, and has to ask
     * this the same question price() and priceAt() ask, not a copy of it. */
    quoteStock: quote,
    /* A lot priced down the shelf (the desk, 2026-11-04). */
    lotPrice: lotPrice, LOT_SLICES: LOT_SLICES,
    /* The value-density spread and the near-supply pass (2026-11-04). */
    TUNE: TUNE, structureFor: structureFor, nearSupply: nearSupply,
    VALUE_REF: VALUE_REF, VALUE_SLOPE: VALUE_SLOPE, VALUE_KMIN: VALUE_KMIN, NEAR_SUPPLY: NEAR_SUPPLY, NEAR_HI: NEAR_HI, nearKeep: nearKeep,
    LEDGER_HALFLIFE: LEDGER_HALFLIFE,
    priceList: priceList,
    priceMark: priceMark,
    MARK_BUY_GOOD: MARK_BUY_GOOD, MARK_BUY_BAD: MARK_BUY_BAD,
    MARK_BUY_FULL: MARK_BUY_FULL, MARK_SELL_FULL: MARK_SELL_FULL,
    MARK_SELL_GOOD: MARK_SELL_GOOD, MARK_SELL_BAD: MARK_SELL_BAD,
    applyTrade: applyTrade,
    costBuy: costBuy, costSell: costSell, costOf: costOf,
    goLive: goLive,
    goDormant: goDormant,
    stepLive: stepLive,
    update: update,
    bestBuyers: bestBuyers,
    systemAnalysis: systemAnalysis, SHORT_FILL: SHORT_FILL, GLUT_FILL: GLUT_FILL,
    wasteSinks: wasteSinks,
    licenseMilitaryFuel: licenseMilitaryFuel,
    navyPresent: navyPresent,
    syndicatePresent: syndicatePresent,
    milfuelLicensor: licensor,
    siteFleetCarrier: siteFleetCarrier,
    chipsUsed: chipsUsed, chipPace: chipPace, chipsBought: chipsBought, chipsMade: chipsMade, feedOnContract: feedOnContract,
    CHIPS_IN: CHIPS_IN, FAB_FEED: FAB_FEED, nearSupplyOf: nearSupplyOf,
    WORKS: WORKS, WORKS_MARGIN: WORKS_MARGIN, WORKS_WANTED: WORKS_WANTED, worksMade: worksMade, worksWanted: worksWanted,
    WAR_EATS: WAR_EATS, warLevel: warLevel,
    feedPace: feedPace, outputPace: outputPace,
    /* The chain, exported so the tests can assert the ladder rather than
     * restating the numbers in it — a test that quotes 6,370 fails the day
     * somebody legitimately retunes the margin, which is the opposite of
     * what it is for. */
    WASTE_PER_MILFUEL: WASTE_PER_MILFUEL,
    WASTE_PER_FISSILE: WASTE_PER_FISSILE,
    FISSILE_PER_MILFUEL: FISSILE_PER_MILFUEL,
    REACTOR_BURN: REACTOR_BURN, reactorDark: reactorDark,
    ROLE_BY_ID: ROLE_BY_ID, addProduction: addProduction,
    ENRICH_MARGIN: ENRICH_MARGIN,
    shelfCapFor: shelfCapFor,
    MILFUEL_ID: 'milfuel'
  };

  global.Economy = Economy;
  if (typeof module !== 'undefined' && module.exports) module.exports = Economy;
})(typeof window !== 'undefined' ? window : globalThis);
